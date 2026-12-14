import { Prisma } from '@sistema-modular/database';
import { prisma } from '../lib/prisma';
import { realtimeBus } from '../lib/realtime';

export type DayKey = 'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat';

export interface DayHoursConfig {
  enabled: boolean;
  open: string;  // "HH:MM"
  close: string; // "HH:MM"
}

export type BusinessHoursMap = Partial<Record<DayKey, DayHoursConfig>>;

const DAY_KEYS: DayKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

function parseMinutes(hhmm: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

/** Obtiene día de semana (0=Dom..6=Sáb) y minutos del día en zona horaria Argentina */
function getArgentinaNowParts(now = new Date()): { dayIdx: number; minutes: number } {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Argentina/Buenos_Aires',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = fmt.formatToParts(now);
  const wd = parts.find((p) => p.type === 'weekday')?.value ?? 'Mon';
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0') % 24;
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');

  const wdMap: Record<string, number> = {
    Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6,
  };
  return {
    dayIdx: wdMap[wd] ?? 1,
    minutes: hour * 60 + minute,
  };
}

/**
 * Determina si el comercio está actualmente dentro de su horario de funcionamiento,
 * soportando tanto horarios diurnos (ej. 09:00-21:00) como nocturnos (ej. 19:00-02:00).
 */
export function isWithinBusinessHours(hours: BusinessHoursMap | null | undefined, now = new Date()): boolean {
  if (!hours || typeof hours !== 'object') return false;
  const { dayIdx, minutes } = getArgentinaNowParts(now);

  const todayKey = DAY_KEYS[dayIdx];
  const prevKey = DAY_KEYS[(dayIdx + 6) % 7];

  const todayCfg = hours[todayKey];
  if (todayCfg?.enabled) {
    const openMin = parseMinutes(todayCfg.open);
    const closeMin = parseMinutes(todayCfg.close);
    if (openMin !== null && closeMin !== null && openMin !== closeMin) {
      if (closeMin > openMin) {
        if (minutes >= openMin && minutes < closeMin) return true;
      } else {
        // Horario nocturno que cruza medianoche (ej. 19:00 a 02:00)
        if (minutes >= openMin) return true;
      }
    }
  }

  // Verificar si estamos en el tramo post-medianoche del horario de ayer
  const prevCfg = hours[prevKey];
  if (prevCfg?.enabled) {
    const openMin = parseMinutes(prevCfg.open);
    const closeMin = parseMinutes(prevCfg.close);
    if (openMin !== null && closeMin !== null && closeMin < openMin) {
      if (minutes < closeMin) return true;
    }
  }

  return false;
}

/**
 * Revisa comercios con `autoCashEnabled = true` y abre o cierra automáticamente
 * su caja según los días y horarios configurados (hora Argentina).
 */
export async function runAutoCashCheck(): Promise<void> {
  const tenants = await prisma.tenant.findMany({
    where: {
      isActive: true,
      autoCashEnabled: true,
      businessHours: { not: Prisma.JsonNull },
      subscription: { hasCashRegister: true, isBlocked: false },
    },
    select: {
      id: true,
      name: true,
      businessHours: true,
      disabledModules: true,
    },
  });

  const now = new Date();

  for (const tenant of tenants) {
    if ((tenant.disabledModules ?? []).includes('hasCashRegister')) continue;
    const hours = tenant.businessHours as BusinessHoursMap | null;
    const shouldBeOpen = isWithinBusinessHours(hours, now);

    const openRegisters = await prisma.cashRegister.findMany({
      where: { tenantId: tenant.id, status: 'OPEN' },
      include: { movements: true },
    });

    if (shouldBeOpen && openRegisters.length === 0) {
      // Abrir caja automáticamente usando el usuario admin principal del comercio
      const admin = await prisma.user.findFirst({
        where: { tenantId: tenant.id, role: 'ADMIN', isActive: true, deletedAt: null },
        orderBy: { createdAt: 'asc' },
        select: { id: true },
      });
      if (!admin) continue;

      const created = await prisma.cashRegister.create({
        data: {
          tenantId: tenant.id,
          openedById: admin.id,
          openingAmount: 0,
          status: 'OPEN',
          notes: 'Apertura automática por horario del negocio',
        },
        select: { id: true },
      });

      realtimeBus.publish(tenant.id, 'cash:updated', { entityId: created.id });
      console.log(`[AutoCash] Caja abierta automáticamente para ${tenant.name}`);
    } else if (!shouldBeOpen && openRegisters.length > 0) {
      // Cerrar cajas abiertas al finalizar el horario de funcionamiento
      for (const reg of openRegisters) {
        const cashSalesAgg = await prisma.sale.aggregate({
          where: {
            tenantId: tenant.id,
            paymentMethod: 'CASH',
            deletedAt: null,
            createdAt: { gte: reg.openedAt },
            OR: [{ cashRegisterId: reg.id }, { cashRegisterId: null }],
          },
          _sum: { total: true },
        });
        const cashSales = Number(cashSalesAgg._sum.total ?? 0);
        const movIn = reg.movements
          .filter((m) => m.type === 'IN')
          .reduce((acc, m) => acc + Number(m.amount), 0);
        const movOut = reg.movements
          .filter((m) => m.type === 'OUT')
          .reduce((acc, m) => acc + Number(m.amount), 0);

        const expectedAmount = Number(reg.openingAmount) + cashSales + movIn - movOut;

        await prisma.cashRegister.update({
          where: { id: reg.id },
          data: {
            status: 'CLOSED',
            closedAt: now,
            closingAmount: expectedAmount,
            expectedAmount,
            difference: 0,
            notes: reg.notes
              ? `${reg.notes} · Cierre automático por horario`
              : 'Cierre automático por horario del negocio',
          },
        });

        realtimeBus.publish(tenant.id, 'cash:updated', { entityId: reg.id });
      }
      console.log(`[AutoCash] ${openRegisters.length} caja(s) cerrada(s) automáticamente para ${tenant.name}`);
    }
  }
}
