import { prisma } from './prisma';
import { realtimeBus } from './realtime';

/**
 * Devuelve todos los tenantIds activos y APROBADOS que comparten red (Franchise) con `tenantId`.
 * Si el comercio no pertenece a una red o su solicitud sigue PENDING, devuelve solo `[tenantId]`.
 */
export async function getApprovedNetworkTenantIds(
  tenantId: string,
): Promise<{ tenantIds: string[]; franchiseId: string | null }> {
  const current = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { id: true, franchiseId: true, franchiseJoinStatus: true },
  });

  if (!current?.franchiseId || current.franchiseJoinStatus !== 'APPROVED') {
    return { tenantIds: [tenantId], franchiseId: null };
  }

  const peers = await prisma.tenant.findMany({
    where: {
      franchiseId: current.franchiseId,
      franchiseJoinStatus: 'APPROVED',
      isActive: true,
    },
    select: { id: true },
  });

  const ids = peers.map((p) => p.id);
  if (!ids.includes(tenantId)) ids.push(tenantId);

  return { tenantIds: ids, franchiseId: current.franchiseId };
}

/**
 * Emite un evento SSE en tiempo real a todas las tiendas aprobadas de la red
 * para mantener Inventario, POS y stock sincronizados al instante sin botones manuales.
 */
export async function publishNetworkRealtime(
  tenantId: string,
  event: 'menu:updated' | 'sale:created' | 'kds:updated',
  entityId?: string,
): Promise<void> {
  try {
    const { tenantIds } = await getApprovedNetworkTenantIds(tenantId);
    for (const tid of tenantIds) {
      realtimeBus.publish(tid, event, { entityId: entityId ?? tenantId });
    }
  } catch {
    realtimeBus.publish(tenantId, event, { entityId: entityId ?? tenantId });
  }
}
