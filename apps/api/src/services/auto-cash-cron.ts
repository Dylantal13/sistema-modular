import { Prisma } from '@sistema-modular/database/generated/client';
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
const DISPLAY_ORDER: DayKey[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const DAY_LABELS: Record<DayKey, string> = {
  mon: 'Lunes',
  tue: 'Martes',
  wed: 'Miércoles',
  thu: 'Jueves',
  fri: 'Viernes',
  sat: 'Sábado',
  sun: 'Domingo',
};

export interface PublicScheduleDay {
  dayKey: DayKey;
  label: string;
  enabled: boolean;
  open: string | null;
  close: string | null;
  orderClose: string | null;
  isToday: boolean;
}

export interface PublicMenuScheduleStatus {
  enforced: boolean;
  hasSchedule: boolean;
  isOpen: boolean;
  acceptingOrders: boolean;
  reason: 'OPEN' | 'CUTOFF' | 'CLOSED';
  cutoffMinutes: number;
  todayHours: { open: string; close: string; orderClose: string } | null;
  nextOpenLabel: string | null;
  days: PublicScheduleDay[];
}

function parseMinutes(hhmm: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

function formatMinutes(totalMin: number): string {
  const norm = ((totalMin % 1440) + 1440) % 1440;
  const h = Math.floor(norm / 60);
  const m = norm % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function getShiftWindow(cfg: DayHoursConfig | undefined, cutoffMinutes: number): {
  openMin: number;
  closeMin: number;
  duration: number;
  orderDuration: number;
  orderClose: string;
} | null {
  if (!cfg?.enabled) return null;
  const openMin = parseMinutes(cfg.open);
  const closeMin = parseMinutes(cfg.close);
  if (openMin === null || closeMin === null || openMin === closeMin) return null;
  const duration = closeMin > openMin ? closeMin - openMin : 1440 - openMin + closeMin;
  const safeCutoff = Math.max(0, Math.min(cutoffMinutes, duration));
  const orderDuration = Math.max(0, duration - safeCutoff);
  return {
    openMin,
    closeMin,
    duration,
    orderDuration,
    orderClose: formatMinutes(openMin + orderDuration),
  };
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
 * Evalúa el estado de horarios de funcionamiento para la Carta Pública,
 * incluyendo el corte anticipado de pedidos (`cutoffMinutes` antes del cierre).
 */
export function evaluatePublicMenuSchedule(
  hours: BusinessHoursMap | null | undefined,
  menuHoursEnabled: boolean,
  cutoffMinutes = 0,
  now = new Date(),
): PublicMenuScheduleStatus {
  const safeCutoff = Math.max(0, Math.min(240, Math.floor(Number(cutoffMinutes) || 0)));
  const { dayIdx, minutes } = getArgentinaNowParts(now);
  const todayKey = DAY_KEYS[dayIdx];
  const prevKey = DAY_KEYS[(dayIdx + 6) % 7];

  const days: PublicScheduleDay[] = DISPLAY_ORDER.map((dk) => {
    const cfg = hours && typeof hours === 'object' ? hours[dk] : undefined;
    const win = getShiftWindow(cfg, safeCutoff);
    return {
      dayKey: dk,
      label: DAY_LABELS[dk],
      enabled: Boolean(win),
      open: win && cfg ? cfg.open : null,
      close: win && cfg ? cfg.close : null,
      orderClose: win ? win.orderClose : null,
      isToday: dk === todayKey,
    };
  });

  const hasSchedule = days.some((d) => d.enabled);
  const enforced = Boolean(menuHoursEnabled && hasSchedule);

  const todayCfg = hours && typeof hours === 'object' ? hours[todayKey] : undefined;
  const todayWin = getShiftWindow(todayCfg, safeCutoff);
  const todayHours =
    todayWin && todayCfg
      ? { open: todayCfg.open, close: todayCfg.close, orderClose: todayWin.orderClose }
      : null;

  if (!hasSchedule) {
    return {
      enforced: false,
      hasSchedule: false,
      isOpen: true,
      acceptingOrders: true,
      reason: 'OPEN',
      cutoffMinutes: safeCutoff,
      todayHours: null,
      nextOpenLabel: null,
      days,
    };
  }

  let inOpenWindow = false;
  let inOrderWindow = false;

  // 1. Chequear turno de hoy
  if (todayWin) {
    if (todayWin.closeMin > todayWin.openMin) {
      if (minutes >= todayWin.openMin && minutes < todayWin.closeMin) {
        inOpenWindow = true;
        const elapsed = minutes - todayWin.openMin;
        if (elapsed < todayWin.orderDuration) inOrderWindow = true;
      }
    } else {
      // Turno nocturno que empieza hoy y termina mañana
      if (minutes >= todayWin.openMin) {
        inOpenWindow = true;
        const elapsed = minutes - todayWin.openMin;
        if (elapsed < todayWin.orderDuration) inOrderWindow = true;
      }
    }
  }

  // 2. Chequear tramo post-medianoche del turno de ayer
  if (!inOpenWindow) {
    const prevCfg = hours && typeof hours === 'object' ? hours[prevKey] : undefined;
    const prevWin = getShiftWindow(prevCfg, safeCutoff);
    if (prevWin && prevWin.closeMin < prevWin.openMin && minutes < prevWin.closeMin) {
      inOpenWindow = true;
      const elapsed = 1440 - prevWin.openMin + minutes;
      if (elapsed < prevWin.orderDuration) inOrderWindow = true;
    }
  }

  // Calcular próxima apertura para mostrar en el mensaje de cerrado
  let nextOpenLabel: string | null = null;
  if (!inOrderWindow) {
    if (todayWin && todayCfg && minutes < todayWin.openMin) {
      nextOpenLabel = `Hoy a las ${todayCfg.open}`;
    } else {
      for (let offset = 1; offset <= 7; offset++) {
        const dk = DAY_KEYS[(dayIdx + offset) % 7];
        const cfg = hours && typeof hours === 'object' ? hours[dk] : undefined;
        const win = getShiftWindow(cfg, safeCutoff);
        if (win && cfg) {
          nextOpenLabel = offset === 1 ? `Mañana a las ${cfg.open}` : `${DAY_LABELS[dk]} a las ${cfg.open}`;
          break;
        }
      }
    }
  }

  const reason: 'OPEN' | 'CUTOFF' | 'CLOSED' = inOrderWindow
    ? 'OPEN'
    : inOpenWindow
      ? 'CUTOFF'
      : 'CLOSED';

  return {
    enforced,
    hasSchedule,
    isOpen: enforced ? inOpenWindow : true,
    acceptingOrders: enforced ? inOrderWindow : true,
    reason: enforced ? reason : 'OPEN',
    cutoffMinutes: safeCutoff,
    todayHours,
    nextOpenLabel,
    days,
  };
}

/**
 * Revisa comercios con `autoCashEnabled = true` y abre o cierra automáticamente
 * su caja según los días y horarios configurados (hora Argentina).
 */
export async function runAutoCashCheck(): Promise<void> {
  const tenants = await prisma.tenant.findMany({
    where: {
      isActive: true,
      OR: [
        { autoCashEnabled: true },
        { autoCashOpenEnabled: true },
        { autoCashCloseEnabled: true },
      ],
      businessHours: { not: Prisma.JsonNull },
      subscription: { hasCashRegister: true, isBlocked: false },
    },
    select: {
      id: true,
      name: true,
      autoCashEnabled: true,
      autoCashOpenEnabled: true,
      autoCashCloseEnabled: true,
      businessHours: true,
      disabledModules: true,
    },
  });

  const now = new Date();

  for (const tenant of tenants) {
    if ((tenant.disabledModules ?? []).includes('hasCashRegister')) continue;
    const hours = tenant.businessHours as BusinessHoursMap | null;
    const shouldBeOpen = isWithinBusinessHours(hours, now);

    // Compatibilidad hacia atrás: si tenía solo autoCashEnabled=true y ambos nuevos en false, aplicamos ambos
    const legacyBoth = tenant.autoCashEnabled && !tenant.autoCashOpenEnabled && !tenant.autoCashCloseEnabled;
    const canAutoOpen = tenant.autoCashOpenEnabled || legacyBoth;
    const canAutoClose = tenant.autoCashCloseEnabled || legacyBoth;

    const openRegisters = await prisma.cashRegister.findMany({
      where: { tenantId: tenant.id, status: 'OPEN' },
      include: { movements: true },
    });

    if (canAutoOpen && shouldBeOpen && openRegisters.length === 0) {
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
    } else if (canAutoClose && !shouldBeOpen && openRegisters.length > 0) {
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
