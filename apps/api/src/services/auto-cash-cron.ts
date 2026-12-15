import { Prisma } from '@sistema-modular/database/generated/client';
import { prisma } from '../lib/prisma';
import { realtimeBus } from '../lib/realtime';

export type DayKey = 'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat';

export interface ShiftRange {
  open: string;  // "HH:MM"
  close: string; // "HH:MM"
}

export interface DayHoursConfig {
  enabled: boolean;
  open?: string;   // Formato legacy (1 solo tramo)
  close?: string;  // Formato legacy (1 solo tramo)
  shifts?: ShiftRange[];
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

export interface PublicScheduleShift {
  open: string;
  close: string;
  orderClose: string;
}

export interface PublicScheduleDay {
  dayKey: DayKey;
  label: string;
  enabled: boolean;
  open: string | null;
  close: string | null;
  orderClose: string | null;
  shifts: PublicScheduleShift[];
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
  todayShifts: PublicScheduleShift[];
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

function formatArgentinaHHMM(date: Date): string {
  const fmt = new Intl.DateTimeFormat('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return fmt.format(date);
}

interface ShiftWindow {
  open: string;
  close: string;
  openMin: number;
  closeMin: number;
  duration: number;
  orderDuration: number;
  orderClose: string;
}

function getDayShifts(cfg: DayHoursConfig | undefined): ShiftRange[] {
  if (!cfg?.enabled) return [];
  if (Array.isArray(cfg.shifts) && cfg.shifts.length > 0) {
    return cfg.shifts.filter((s) => {
      if (!s || typeof s.open !== 'string' || typeof s.close !== 'string') return false;
      const o = parseMinutes(s.open);
      const c = parseMinutes(s.close);
      return o !== null && c !== null && o !== c;
    });
  }
  if (typeof cfg.open === 'string' && typeof cfg.close === 'string') {
    const o = parseMinutes(cfg.open);
    const c = parseMinutes(cfg.close);
    if (o !== null && c !== null && o !== c) {
      return [{ open: cfg.open, close: cfg.close }];
    }
  }
  return [];
}

function getShiftWindow(shift: ShiftRange, cutoffMinutes: number): ShiftWindow | null {
  const openMin = parseMinutes(shift.open);
  const closeMin = parseMinutes(shift.close);
  if (openMin === null || closeMin === null || openMin === closeMin) return null;
  const duration = closeMin > openMin ? closeMin - openMin : 1440 - openMin + closeMin;
  const safeCutoff = Math.max(0, Math.min(cutoffMinutes, duration));
  const orderDuration = Math.max(0, duration - safeCutoff);
  return {
    open: shift.open,
    close: shift.close,
    openMin,
    closeMin,
    duration,
    orderDuration,
    orderClose: formatMinutes(openMin + orderDuration),
  };
}

function getDayWindows(cfg: DayHoursConfig | undefined, cutoffMinutes: number): ShiftWindow[] {
  return getDayShifts(cfg)
    .map((s) => getShiftWindow(s, cutoffMinutes))
    .filter((w): w is ShiftWindow => w !== null)
    .sort((a, b) => a.openMin - b.openMin);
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
 * Devuelve el intervalo activo actual (con timestamp de inicio aproximado) si el comercio está
 * dentro de algún tramo de horario de funcionamiento. Soporta múltiples intervalos por día
 * (horarios cortados) y tramos nocturnos que cruzan la medianoche.
 */
export function getActiveBusinessShift(
  hours: BusinessHoursMap | null | undefined,
  now = new Date(),
): { open: string; close: string; startedAtMs: number } | null {
  if (!hours || typeof hours !== 'object') return null;
  const { dayIdx, minutes } = getArgentinaNowParts(now);

  const todayKey = DAY_KEYS[dayIdx];
  const prevKey = DAY_KEYS[(dayIdx + 6) % 7];

  const todayWindows = getDayWindows(hours[todayKey], 0);
  for (const w of todayWindows) {
    if (w.closeMin > w.openMin) {
      if (minutes >= w.openMin && minutes < w.closeMin) {
        const elapsedMin = minutes - w.openMin;
        return { open: w.open, close: w.close, startedAtMs: now.getTime() - elapsedMin * 60_000 };
      }
    } else if (minutes >= w.openMin) {
      // Turno nocturno que empieza hoy y cruza medianoche
      const elapsedMin = minutes - w.openMin;
      return { open: w.open, close: w.close, startedAtMs: now.getTime() - elapsedMin * 60_000 };
    }
  }

  // Verificar si estamos en el tramo post-medianoche de algún intervalo de ayer
  const prevWindows = getDayWindows(hours[prevKey], 0);
  for (const w of prevWindows) {
    if (w.closeMin < w.openMin && minutes < w.closeMin) {
      const elapsedMin = 1440 - w.openMin + minutes;
      return { open: w.open, close: w.close, startedAtMs: now.getTime() - elapsedMin * 60_000 };
    }
  }

  return null;
}

/**
 * Determina si el comercio está actualmente dentro de su horario de funcionamiento.
 */
export function isWithinBusinessHours(hours: BusinessHoursMap | null | undefined, now = new Date()): boolean {
  return Boolean(getActiveBusinessShift(hours, now));
}

/**
 * Evalúa el estado de horarios de funcionamiento para la Carta Pública,
 * soportando múltiples intervalos por día y corte anticipado en cada cierre.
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
    const wins = getDayWindows(cfg, safeCutoff);
    const shifts: PublicScheduleShift[] = wins.map((w) => ({
      open: w.open,
      close: w.close,
      orderClose: w.orderClose,
    }));
    const first = shifts[0] ?? null;
    return {
      dayKey: dk,
      label: DAY_LABELS[dk],
      enabled: shifts.length > 0,
      open: first ? first.open : null,
      close: first ? first.close : null,
      orderClose: first ? first.orderClose : null,
      shifts,
      isToday: dk === todayKey,
    };
  });

  const hasSchedule = days.some((d) => d.enabled);
  const enforced = Boolean(menuHoursEnabled && hasSchedule);

  const todayCfg = hours && typeof hours === 'object' ? hours[todayKey] : undefined;
  const todayWindows = getDayWindows(todayCfg, safeCutoff);
  const todayShifts: PublicScheduleShift[] = todayWindows.map((w) => ({
    open: w.open,
    close: w.close,
    orderClose: w.orderClose,
  }));

  if (!hasSchedule) {
    return {
      enforced: false,
      hasSchedule: false,
      isOpen: true,
      acceptingOrders: true,
      reason: 'OPEN',
      cutoffMinutes: safeCutoff,
      todayHours: null,
      todayShifts: [],
      nextOpenLabel: null,
      days,
    };
  }

  let inOpenWindow = false;
  let inOrderWindow = false;
  let activeWindow: ShiftWindow | null = null;

  // 1. Chequear todos los intervalos de hoy
  for (const w of todayWindows) {
    if (w.closeMin > w.openMin) {
      if (minutes >= w.openMin && minutes < w.closeMin) {
        inOpenWindow = true;
        activeWindow = w;
        const elapsed = minutes - w.openMin;
        if (elapsed < w.orderDuration) inOrderWindow = true;
        break;
      }
    } else if (minutes >= w.openMin) {
      inOpenWindow = true;
      activeWindow = w;
      const elapsed = minutes - w.openMin;
      if (elapsed < w.orderDuration) inOrderWindow = true;
      break;
    }
  }

  // 2. Chequear tramo post-medianoche de algún intervalo de ayer
  if (!inOpenWindow) {
    const prevCfg = hours && typeof hours === 'object' ? hours[prevKey] : undefined;
    const prevWindows = getDayWindows(prevCfg, safeCutoff);
    for (const w of prevWindows) {
      if (w.closeMin < w.openMin && minutes < w.closeMin) {
        inOpenWindow = true;
        activeWindow = w;
        const elapsed = 1440 - w.openMin + minutes;
        if (elapsed < w.orderDuration) inOrderWindow = true;
        break;
      }
    }
  }

  // Calcular próxima apertura (incluyendo un siguiente intervalo hoy)
  let nextOpenLabel: string | null = null;
  if (!inOrderWindow) {
    const nextToday = todayWindows.find((w) => w.openMin > minutes);
    if (nextToday) {
      nextOpenLabel = `Hoy a las ${nextToday.open}`;
    } else {
      for (let offset = 1; offset <= 7; offset++) {
        const dk = DAY_KEYS[(dayIdx + offset) % 7];
        const cfg = hours && typeof hours === 'object' ? hours[dk] : undefined;
        const wins = getDayWindows(cfg, safeCutoff);
        if (wins.length > 0) {
          nextOpenLabel = offset === 1 ? `Mañana a las ${wins[0].open}` : `${DAY_LABELS[dk]} a las ${wins[0].open}`;
          break;
        }
      }
    }
  }

  const fallbackToday = activeWindow ?? todayWindows.find((w) => w.openMin > minutes) ?? todayWindows[0] ?? null;
  const todayHours = fallbackToday
    ? { open: fallbackToday.open, close: fallbackToday.close, orderClose: fallbackToday.orderClose }
    : null;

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
    todayShifts,
    nextOpenLabel,
    days,
  };
}

async function autoCloseRegister(
  tenantId: string,
  reg: { id: string; openedAt: Date; openingAmount: Prisma.Decimal; notes: string | null; movements: Array<{ type: string; amount: Prisma.Decimal }> },
  now: Date,
): Promise<void> {
  const cashSalesAgg = await prisma.sale.aggregate({
    where: {
      tenantId,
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
  const openTimeLabel = formatArgentinaHHMM(reg.openedAt);
  const closeTimeLabel = formatArgentinaHHMM(now);
  const closeNote = `Cierre automático (${openTimeLabel} – ${closeTimeLabel})`;

  await prisma.cashRegister.update({
    where: { id: reg.id },
    data: {
      status: 'CLOSED',
      closedAt: now,
      closingAmount: expectedAmount,
      expectedAmount,
      difference: 0,
      notes: reg.notes ? `${reg.notes} · ${closeNote}` : closeNote,
    },
  });

  realtimeBus.publish(tenantId, 'cash:updated', { entityId: reg.id });
}

/**
 * Revisa comercios con apertura/cierre automático y abre o cierra N cajas por día
 * según los N intervalos configurados (hora Argentina).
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
    const activeShift = getActiveBusinessShift(hours, now);
    const shouldBeOpen = Boolean(activeShift);

    // Compatibilidad hacia atrás: si tenía solo autoCashEnabled=true y ambos nuevos en false, aplicamos ambos
    const legacyBoth = tenant.autoCashEnabled && !tenant.autoCashOpenEnabled && !tenant.autoCashCloseEnabled;
    const canAutoOpen = tenant.autoCashOpenEnabled || legacyBoth;
    const canAutoClose = tenant.autoCashCloseEnabled || legacyBoth;

    let openRegisters = await prisma.cashRegister.findMany({
      where: { tenantId: tenant.id, status: 'OPEN' },
      include: { movements: true },
    });

    // Si estamos en un nuevo intervalo y hay una caja abierta de un intervalo anterior (ej. intervalos contiguos), cerrarla primero
    if (canAutoClose && activeShift && openRegisters.length > 0) {
      const staleRegisters = openRegisters.filter(
        (r) => r.openedAt.getTime() < activeShift.startedAtMs - 60_000,
      );
      if (staleRegisters.length > 0) {
        for (const reg of staleRegisters) {
          await autoCloseRegister(tenant.id, reg, now);
        }
        openRegisters = openRegisters.filter(
          (r) => !staleRegisters.some((s) => s.id === r.id),
        );
        console.log(`[AutoCash] ${staleRegisters.length} caja(s) de intervalo anterior cerrada(s) para ${tenant.name}`);
      }
    }

    if (canAutoOpen && shouldBeOpen && activeShift && openRegisters.length === 0) {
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
          notes: `Apertura automática · Turno ${activeShift.open}–${activeShift.close}`,
        },
        select: { id: true },
      });

      realtimeBus.publish(tenant.id, 'cash:updated', { entityId: created.id });
      console.log(`[AutoCash] Caja abierta automáticamente (${activeShift.open}–${activeShift.close}) para ${tenant.name}`);
    } else if (canAutoClose && !shouldBeOpen && openRegisters.length > 0) {
      for (const reg of openRegisters) {
        await autoCloseRegister(tenant.id, reg, now);
      }
      console.log(`[AutoCash] ${openRegisters.length} caja(s) cerrada(s) automáticamente para ${tenant.name}`);
    }
  }
}
