import { prisma } from './prisma';

export const GRACE_PERIOD_DAYS = 3;
export const GRACE_PERIOD_MS = GRACE_PERIOD_DAYS * 24 * 60 * 60 * 1000;

export type AccountBillingStatus = 'ACTIVE' | 'GRACE' | 'BLOCKED';

export interface EvaluatedBillingStatus {
  accountStatus: AccountBillingStatus;
  isBlocked: boolean;
  paymentDueDate: string | null;
  graceEndsAt: string | null;
  graceRemainingMs: number | null;
  overdueDays: number;
}

/**
 * Evalúa el estado de vencimiento de una suscripción con período de gracia de 3 días:
 *  - ACTIVE: sin fecha de vencimiento o fecha actual < paymentDueDate (y no bloqueada manualmente)
 *  - GRACE:  fecha actual >= paymentDueDate y han pasado < 3 días (y no bloqueada manualmente)
 *  - BLOCKED: han pasado >= 3 días desde paymentDueDate o isBlocked === true
 */
export function evaluateBillingStatus(sub: {
  paymentDueDate?: Date | string | null;
  isBlocked?: boolean | null;
  accountStatus?: string | null;
} | null | undefined): EvaluatedBillingStatus {
  if (!sub) {
    return {
      accountStatus: 'ACTIVE',
      isBlocked: false,
      paymentDueDate: null,
      graceEndsAt: null,
      graceRemainingMs: null,
      overdueDays: 0,
    };
  }

  const due = sub.paymentDueDate ? new Date(sub.paymentDueDate) : null;
  const dueIso = due ? due.toISOString() : null;

  if (sub.isBlocked || sub.accountStatus === 'BLOCKED') {
    const now = Date.now();
    const overdueDays = due ? Math.max(0, Math.floor((now - due.getTime()) / 86_400_000)) : 0;
    return {
      accountStatus: 'BLOCKED',
      isBlocked: true,
      paymentDueDate: dueIso,
      graceEndsAt: due ? new Date(due.getTime() + GRACE_PERIOD_MS).toISOString() : null,
      graceRemainingMs: 0,
      overdueDays,
    };
  }

  if (!due) {
    return {
      accountStatus: 'ACTIVE',
      isBlocked: false,
      paymentDueDate: null,
      graceEndsAt: null,
      graceRemainingMs: null,
      overdueDays: 0,
    };
  }

  const now = Date.now();
  const elapsedMs = now - due.getTime();
  const graceEndsAt = new Date(due.getTime() + GRACE_PERIOD_MS).toISOString();

  if (elapsedMs < 0) {
    return {
      accountStatus: 'ACTIVE',
      isBlocked: false,
      paymentDueDate: dueIso,
      graceEndsAt,
      graceRemainingMs: null,
      overdueDays: 0,
    };
  }

  if (elapsedMs < GRACE_PERIOD_MS) {
    return {
      accountStatus: 'GRACE',
      isBlocked: false,
      paymentDueDate: dueIso,
      graceEndsAt,
      graceRemainingMs: GRACE_PERIOD_MS - elapsedMs,
      overdueDays: Math.floor(elapsedMs / 86_400_000),
    };
  }

  return {
    accountStatus: 'BLOCKED',
    isBlocked: true,
    paymentDueDate: dueIso,
    graceEndsAt,
    graceRemainingMs: 0,
    overdueDays: Math.floor(elapsedMs / 86_400_000),
  };
}

const BILLING_CACHE_TTL_MS = 20_000;
const billingStatusCache = new Map<string, { value: EvaluatedBillingStatus; expiresAt: number }>();

export function invalidateBillingStatusCache(tenantId?: string): void {
  if (tenantId) {
    billingStatusCache.delete(tenantId);
  } else {
    billingStatusCache.clear();
  }
}

/**
 * Evalúa y persiste el cambio a BLOCKED / GRACE en DB si corresponde (sin eliminar datos).
 * Cachea el resultado en memoria durante 20 s (salvo en NODE_ENV=test) para evitar 1 query por request.
 */
export async function syncAndGetTenantBillingStatus(tenantId: string): Promise<EvaluatedBillingStatus> {
  const now = Date.now();
  if (process.env.NODE_ENV !== 'test') {
    const cached = billingStatusCache.get(tenantId);
    if (cached && cached.expiresAt > now) {
      return cached.value;
    }
  }

  const sub = await prisma.subscription.findUnique({
    where: { tenantId },
    select: { id: true, paymentDueDate: true, isBlocked: true, accountStatus: true },
  });
  const evaluated = evaluateBillingStatus(sub);

  if (sub && (sub.accountStatus !== evaluated.accountStatus || sub.isBlocked !== evaluated.isBlocked)) {
    await prisma.subscription.update({
      where: { id: sub.id },
      data: {
        accountStatus: evaluated.accountStatus,
        isBlocked: evaluated.isBlocked,
        ...(evaluated.isBlocked ? { paymentStatus: 'overdue' } : {}),
      },
    }).catch(() => {});
  }

  if (process.env.NODE_ENV !== 'test') {
    billingStatusCache.set(tenantId, { value: evaluated, expiresAt: now + BILLING_CACHE_TTL_MS });
  }

  return evaluated;
}
