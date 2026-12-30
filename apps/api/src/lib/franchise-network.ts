import { prisma } from './prisma';
import { realtimeBus } from './realtime';

export interface FranchiseNetworkPolicies {
  shareInventoryBetweenStores: boolean;
  allowCrossBranchPosSales: boolean;
  allowBranchStockTransfers: boolean;
  requireTransferConfirmation: boolean;
  shareInventoryInOnlineStore: boolean;
}

export const DEFAULT_NETWORK_POLICIES: FranchiseNetworkPolicies = {
  shareInventoryBetweenStores: true,
  allowCrossBranchPosSales: true,
  allowBranchStockTransfers: false,
  requireTransferConfirmation: false,
  shareInventoryInOnlineStore: false,
};

export interface SharedInventoryDetailItem {
  productId: string;
  productName: string;
  missingQty: number;
  sourceTenantId: string;
  sourceTenantName: string;
  availableInSource: number;
}

export interface NetworkContextResult {
  /** Tenant IDs visibles en Inventario/POS (respeta `shareInventoryBetweenStores`) */
  tenantIds: string[];
  /** Todos los tenant IDs aprobados en la red (independiente de si comparten inventario) */
  allPeerTenantIds: string[];
  franchiseId: string | null;
  isHeadquarters: boolean;
  policies: FranchiseNetworkPolicies;
}

/**
 * Devuelve los tenantIds activos y APROBADOS de la red + las políticas configurables por la central.
 * Si el comercio no pertenece a una red o su solicitud sigue PENDING, devuelve solo `[tenantId]`.
 */
export async function getApprovedNetworkTenantIds(
  tenantId: string,
): Promise<NetworkContextResult> {
  const current = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: {
      id: true,
      franchiseId: true,
      isHeadquarters: true,
      franchiseJoinStatus: true,
      franchise: {
        select: {
          id: true,
          isActive: true,
          shareInventoryBetweenStores: true,
          allowCrossBranchPosSales: true,
          allowBranchStockTransfers: true,
          requireTransferConfirmation: true,
          shareInventoryInOnlineStore: true,
        },
      },
    },
  });

  if (
    !current?.franchiseId ||
    !current.franchise?.isActive ||
    current.franchiseJoinStatus !== 'APPROVED'
  ) {
    return {
      tenantIds: [tenantId],
      allPeerTenantIds: [tenantId],
      franchiseId: null,
      isHeadquarters: false,
      policies: { ...DEFAULT_NETWORK_POLICIES },
    };
  }

  const policies: FranchiseNetworkPolicies = {
    shareInventoryBetweenStores: current.franchise.shareInventoryBetweenStores,
    allowCrossBranchPosSales: current.franchise.allowCrossBranchPosSales,
    allowBranchStockTransfers: current.franchise.allowBranchStockTransfers,
    requireTransferConfirmation: current.franchise.requireTransferConfirmation,
    shareInventoryInOnlineStore: current.franchise.shareInventoryInOnlineStore,
  };

  const peers = await prisma.tenant.findMany({
    where: {
      franchiseId: current.franchiseId,
      franchiseJoinStatus: 'APPROVED',
      isActive: true,
    },
    select: { id: true },
  });

  const allIds = peers.map((p) => p.id);
  if (!allIds.includes(tenantId)) allIds.push(tenantId);

  return {
    tenantIds: policies.shareInventoryBetweenStores ? allIds : [tenantId],
    allPeerTenantIds: allIds,
    franchiseId: current.franchiseId,
    isHeadquarters: current.isHeadquarters,
    policies,
  };
}

/**
 * Emite un evento SSE en tiempo real a todas las tiendas aprobadas de la red
 * para mantener Inventario, POS, Pedidos y stock sincronizados al instante.
 */
export async function publishNetworkRealtime(
  tenantId: string,
  event: 'menu:updated' | 'sale:created' | 'kds:updated',
  entityId?: string,
): Promise<void> {
  try {
    const { allPeerTenantIds } = await getApprovedNetworkTenantIds(tenantId);
    for (const tid of allPeerTenantIds) {
      realtimeBus.publish(tid, event, { entityId: entityId ?? tenantId });
    }
  } catch {
    realtimeBus.publish(tenantId, event, { entityId: entityId ?? tenantId });
  }
}

export function normalizeProductMatchKey(name: string, sku?: string | null): string {
  const cleanSku = sku?.trim().toLowerCase();
  if (cleanSku) return `sku:${cleanSku}`;
  return `name:${name.trim().toLowerCase().replace(/\s+/g, ' ')}`;
}

/**
 * Detecta si los ítems de un pedido (desde POS o Tienda Online) requieren stock
 * de otra tienda vinculada en la red.
 */
export async function detectSharedInventoryNeeds(
  tenantId: string,
  items: Array<{ productId?: string | null; quantity: number; name?: string }>,
): Promise<{
  requiresSharedInventory: boolean;
  sharedInventoryDetails: SharedInventoryDetailItem[];
}> {
  const ctx = await getApprovedNetworkTenantIds(tenantId);
  if (ctx.allPeerTenantIds.length <= 1) {
    return { requiresSharedInventory: false, sharedInventoryDetails: [] };
  }

  const productIds = Array.from(
    new Set(items.map((i) => i.productId).filter((id): id is string => Boolean(id))),
  );
  if (productIds.length === 0) {
    return { requiresSharedInventory: false, sharedInventoryDetails: [] };
  }

  const dbProducts = await prisma.product.findMany({
    where: { id: { in: productIds }, tenantId: { in: ctx.allPeerTenantIds }, deletedAt: null },
    select: {
      id: true,
      tenantId: true,
      name: true,
      sku: true,
      stock: true,
      isService: true,
      tenant: { select: { id: true, name: true } },
    },
  });
  const byId = new Map(dbProducts.map((p) => [p.id, p]));

  const details: SharedInventoryDetailItem[] = [];
  const otherTenantIds = ctx.allPeerTenantIds.filter((id) => id !== tenantId);

  for (const it of items) {
    if (!it.productId || it.quantity <= 0) continue;
    const prod = byId.get(it.productId);
    if (!prod || prod.isService) continue;

    // Caso 1: el producto elegido pertenece directamente a otra tienda vinculada
    if (prod.tenantId !== tenantId) {
      details.push({
        productId: prod.id,
        productName: prod.name,
        missingQty: it.quantity,
        sourceTenantId: prod.tenantId,
        sourceTenantName: prod.tenant?.name ?? 'Tienda vinculada',
        availableInSource: Number(prod.stock),
      });
      continue;
    }

    // Caso 2: el producto es local, pero la cantidad pedida supera el stock físico local
    const localStock = Math.max(0, Number(prod.stock));
    if (it.quantity > localStock && otherTenantIds.length > 0) {
      const missingQty = Math.round((it.quantity - localStock) * 1000) / 1000;
      const peers = await prisma.product.findMany({
        where: {
          tenantId: { in: otherTenantIds },
          isActive: true,
          deletedAt: null,
          stock: { gt: 0 },
          OR: [
            ...(prod.sku ? [{ sku: prod.sku }] : []),
            { name: { equals: prod.name, mode: 'insensitive' } },
          ],
        },
        select: {
          id: true,
          tenantId: true,
          stock: true,
          tenant: { select: { name: true } },
        },
        orderBy: { stock: 'desc' },
      });

      let remaining = missingQty;
      for (const peer of peers) {
        if (remaining <= 0) break;
        const peerStock = Number(peer.stock);
        const take = Math.min(remaining, peerStock);
        details.push({
          productId: peer.id,
          productName: prod.name,
          missingQty: take,
          sourceTenantId: peer.tenantId,
          sourceTenantName: peer.tenant?.name ?? 'Tienda vinculada',
          availableInSource: peerStock,
        });
        remaining = Math.round((remaining - take) * 1000) / 1000;
      }
    }
  }

  return {
    requiresSharedInventory: details.length > 0,
    sharedInventoryDetails: details,
  };
}
