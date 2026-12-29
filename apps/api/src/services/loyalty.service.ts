import { Prisma } from '@sistema-modular/database/generated/client';
import { prisma } from '../lib/prisma';

type TxClient = Prisma.TransactionClient;

export interface LoyaltyCartItem {
  productId: string;
  categoryId?: string | null;
  quantity: number;
  unitPrice: number;
}

/**
 * Normaliza un teléfono a solo dígitos en formato canónico (compatible con WhatsApp AR 549...).
 */
export function normalizePhone(raw?: string | null): string | null {
  if (!raw) return null;
  let digits = raw.replace(/\D/g, '');
  if (digits.length < 6) return null;
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('0') && digits.length >= 10 && digits.length <= 13) {
    digits = digits.slice(1);
  }
  // Quitar "15" intermedio típico de Argentina
  if (!digits.startsWith('54') && digits.length === 12) {
    if (digits.startsWith('1115')) digits = '11' + digits.slice(4);
    else if (digits.slice(3, 5) === '15') digits = digits.slice(0, 3) + digits.slice(5);
    else if (digits.slice(4, 6) === '15') digits = digits.slice(0, 4) + digits.slice(6);
  }
  if (digits.length === 10) return `549${digits}`;
  if (digits.startsWith('54') && !digits.startsWith('549') && digits.length === 12) {
    return `549${digits.slice(2)}`;
  }
  return digits;
}

/**
 * Genera el próximo código secuencial de cliente para un comercio (ej: CLI-0001).
 */
export async function generateNextCustomerCodeTx(tx: TxClient, tenantId: string): Promise<string> {
  const count = await tx.client.count({ where: { tenantId } });
  let seq = count + 1;
  for (let i = 0; i < 10; i++) {
    const code = `CLI-${String(seq).padStart(4, '0')}`;
    const exists = await tx.client.findFirst({
      where: { tenantId, customerCode: code },
      select: { id: true },
    });
    if (!exists) return code;
    seq += 1;
  }
  return `CLI-${Date.now().toString().slice(-5)}`;
}

/**
 * Busca un cliente por teléfono normalizado dentro del comercio o lo crea automáticamente.
 * Si ya existe y el nombre nuevo es claramente más completo, lo actualiza sin duplicar.
 */
export async function findOrCreateClientByPhoneTx(
  tx: TxClient,
  tenantId: string,
  input: {
    name?: string | null;
    phone?: string | null;
    document?: string | null;
    email?: string | null;
    address?: string | null;
    source: 'POS' | 'QR_MENU' | 'MANUAL';
  },
) {
  const phoneNorm = normalizePhone(input.phone);
  const cleanDoc = (input.document ?? '').replace(/\D/g, '').trim();
  const cleanEmail = (input.email ?? '').trim().toLowerCase();
  const cleanAddress = (input.address ?? '').trim();
  if (!phoneNorm && !cleanDoc && !cleanEmail) return null;

  const tail10 = phoneNorm && phoneNorm.length >= 10 ? phoneNorm.slice(-10) : phoneNorm;

  const orConditions: any[] = [];
  if (cleanDoc.length >= 6) {
    orConditions.push({ document: cleanDoc });
  }
  if (phoneNorm) {
    orConditions.push({ phoneNormalized: phoneNorm });
    if (tail10) orConditions.push({ phoneNormalized: { endsWith: tail10 } });
  }
  if (cleanEmail && cleanEmail.includes('@')) {
    orConditions.push({ email: { equals: cleanEmail, mode: 'insensitive' } });
  }

  const existing = await tx.client.findFirst({
    where: {
      tenantId,
      deletedAt: null,
      OR: orConditions,
    },
  });

  const cleanName = (input.name ?? '').trim();

  if (existing) {
    const currentName = (existing.name ?? '').trim();
    const shouldUpdateName =
      cleanName.length >= 2 &&
      (currentName.length === 0 ||
        currentName.toLowerCase() === 'cliente' ||
        (cleanName.length > currentName.length + 3 && cleanName.toLowerCase().includes(currentName.toLowerCase())));
    const shouldUpdateDoc = cleanDoc.length >= 6 && !existing.document;
    const shouldUpdateEmail = Boolean(cleanEmail && cleanEmail.includes('@') && !existing.email);
    const shouldUpdateAddress = Boolean(cleanAddress.length >= 3 && !existing.address);

    if (
      shouldUpdateName ||
      shouldUpdateDoc ||
      shouldUpdateEmail ||
      shouldUpdateAddress ||
      (phoneNorm && !existing.phoneNormalized) ||
      !existing.customerCode
    ) {
      const customerCode = existing.customerCode ?? (await generateNextCustomerCodeTx(tx, tenantId));
      return tx.client.update({
        where: { id: existing.id },
        data: {
          ...(shouldUpdateName ? { name: cleanName } : {}),
          ...(shouldUpdateDoc ? { document: cleanDoc } : {}),
          ...(shouldUpdateEmail ? { email: cleanEmail } : {}),
          ...(shouldUpdateAddress ? { address: cleanAddress } : {}),
          ...(phoneNorm ? { phoneNormalized: phoneNorm } : {}),
          ...(!existing.phone && input.phone ? { phone: input.phone.trim() } : {}),
          customerCode,
        },
      });
    }
    return existing;
  }

  const customerCode = await generateNextCustomerCodeTx(tx, tenantId);
  return tx.client.create({
    data: {
      tenantId,
      customerCode,
      name: cleanName.length >= 2 ? cleanName : `Cliente ${(phoneNorm || cleanDoc || 'WEB').slice(-4)}`,
      document: cleanDoc.length >= 6 ? cleanDoc : null,
      email: cleanEmail && cleanEmail.includes('@') ? cleanEmail : null,
      address: cleanAddress.length >= 3 ? cleanAddress : null,
      phone: input.phone?.trim() || (phoneNorm ? `+${phoneNorm}` : null),
      phoneNormalized: phoneNorm || null,
      source: input.source,
      isActive: true,
    },
  });
}

export async function getTenantLoyaltyConfig(tenantId: string) {
  const [program, rules, rewards] = await Promise.all([
    prisma.loyaltyProgram.findUnique({ where: { tenantId } }),
    prisma.loyaltyItemRule.findMany({
      where: { tenantId, isActive: true },
      orderBy: { createdAt: 'asc' },
    }),
    prisma.loyaltyReward.findMany({
      where: { tenantId, isActive: true },
      orderBy: [{ pointsCost: 'asc' }, { createdAt: 'asc' }],
    }),
  ]);

  return {
    program: program ?? {
      id: null,
      tenantId,
      isEnabled: false,
      pointsLabel: 'Puntos',
      earnMode: 'AMOUNT',
      pointsPerAmount: 1,
      amountPerPoint: 1000,
      roundingMode: 'FLOOR',
      awardOnQrMenu: true,
    },
    rules,
    rewards: rewards.map((r) => ({
      ...r,
      discountValue: r.discountValue != null ? Number(r.discountValue) : null,
    })),
  };
}

/**
 * Evalúa si una recompensa se puede aplicar al carrito y calcula el descuento en $.
 */
export function evaluateRewardDiscount(
  reward: {
    id: string;
    name: string;
    pointsCost: number;
    rewardType: string;
    productId: string | null;
    categoryId: string | null;
    discountValue: number | Prisma.Decimal | null;
  },
  items: LoyaltyCartItem[],
  subtotal: number,
): { applicable: boolean; discountAmount: number; bonifiedProductId: string | null; reason?: string } {
  if (subtotal <= 0 || items.length === 0) {
    return { applicable: false, discountAmount: 0, bonifiedProductId: null, reason: 'El ticket no tiene productos' };
  }

  if (reward.rewardType === 'FREE_ITEM') {
    const matching = items.filter((it) => {
      if (reward.productId) return it.productId === reward.productId;
      if (reward.categoryId) return it.categoryId === reward.categoryId;
      return true;
    });
    if (matching.length === 0) {
      return {
        applicable: false,
        discountAmount: 0,
        bonifiedProductId: null,
        reason: 'Agregá al ticket el producto/categoría incluido en el premio',
      };
    }
    // Bonifica 1 unidad del ítem elegible (el de mayor precio dentro de los elegibles, o el más barato? Usualmente 1 unidad del más económico o el primero)
    const sorted = [...matching].sort((a, b) => a.unitPrice - b.unitPrice);
    const chosen = sorted[0];
    const discountAmount = Math.min(subtotal, Math.max(0, chosen.unitPrice));
    return { applicable: true, discountAmount, bonifiedProductId: chosen.productId };
  }

  if (reward.rewardType === 'DISCOUNT_FIXED') {
    const val = Number(reward.discountValue ?? 0);
    if (val <= 0) return { applicable: false, discountAmount: 0, bonifiedProductId: null, reason: 'Monto de premio inválido' };
    return { applicable: true, discountAmount: Math.min(subtotal, val), bonifiedProductId: null };
  }

  if (reward.rewardType === 'DISCOUNT_PERCENT') {
    const pct = Math.min(100, Math.max(0, Number(reward.discountValue ?? 0)));
    if (pct <= 0) return { applicable: false, discountAmount: 0, bonifiedProductId: null, reason: 'Porcentaje inválido' };
    const discountAmount = Math.round(((subtotal * pct) / 100) * 100) / 100;
    return { applicable: true, discountAmount: Math.min(subtotal, discountAmount), bonifiedProductId: null };
  }

  return { applicable: false, discountAmount: 0, bonifiedProductId: null };
}

/**
 * Calcula los puntos a acreditar según el programa y reglas de ítems del comercio.
 * Nunca suma puntos sobre la unidad bonificada ni sobre el importe descontado.
 */
export function computeEarnPoints(
  program: {
    isEnabled: boolean;
    earnMode: string;
    pointsPerAmount: number;
    amountPerPoint: number | Prisma.Decimal;
    roundingMode: string;
  },
  rules: Array<{
    targetType: string;
    productId: string | null;
    categoryId: string | null;
    pointsPerUnit: number;
    isActive?: boolean;
  }>,
  items: LoyaltyCartItem[],
  netPaidAmount: number,
  bonifiedProductId?: string | null,
): number {
  if (!program.isEnabled) return 0;

  let totalPoints = 0;
  const roundFn = program.roundingMode === 'ROUND' ? Math.round : Math.floor;

  // 1. Acumulación por monto gastado (sobre el neto pagado, excluyendo bonificaciones)
  if (program.earnMode === 'AMOUNT' || program.earnMode === 'BOTH') {
    const amtStep = Number(program.amountPerPoint);
    const ptsPerStep = Number(program.pointsPerAmount);
    if (amtStep > 0 && ptsPerStep > 0 && netPaidAmount > 0) {
      totalPoints += Math.max(0, roundFn((netPaidAmount / amtStep) * ptsPerStep));
    }
  }

  // 2. Acumulación por unidades de productos / categorías configuradas
  if (program.earnMode === 'ITEMS' || program.earnMode === 'BOTH') {
    const activeRules = rules.filter((r) => r.isActive !== false && r.pointsPerUnit > 0);
    let freeUnitDeducted = false;

    for (const item of items) {
      let billableQty = item.quantity;
      if (bonifiedProductId && !freeUnitDeducted && item.productId === bonifiedProductId && billableQty > 0) {
        billableQty -= 1;
        freeUnitDeducted = true;
      }
      if (billableQty <= 0) continue;

      // Priorizar regla específica de producto sobre regla de categoría
      const productRule = activeRules.find((r) => r.targetType === 'PRODUCT' && r.productId === item.productId);
      const categoryRule = !productRule
        ? activeRules.find((r) => r.targetType === 'CATEGORY' && r.categoryId && r.categoryId === item.categoryId)
        : undefined;
      const matched = productRule ?? categoryRule;
      if (matched) {
        totalPoints += billableQty * matched.pointsPerUnit;
      }
    }
  }

  return Math.max(0, Math.floor(totalPoints));
}

/**
 * Aplica canje voluntario (si se solicitó) y acreditación de puntos en una Venta POS (atómico e idempotente).
 */
export async function applyLoyaltyForSaleTx(
  tx: TxClient,
  params: {
    tenantId: string;
    clientId: string;
    saleId: string;
    orderRef: string;
    items: LoyaltyCartItem[];
    subtotal: number;
    manualDiscount: number;
    redeemRewardId?: string | null;
    createdById?: string | null;
  },
): Promise<{
  pointsEarned: number;
  pointsRedeemed: number;
  rewardDiscount: number;
  rewardAppliedName: string | null;
  newBalance: number;
}> {
  const [program, rules, client] = await Promise.all([
    tx.loyaltyProgram.findUnique({ where: { tenantId: params.tenantId } }),
    tx.loyaltyItemRule.findMany({ where: { tenantId: params.tenantId, isActive: true } }),
    tx.client.findFirst({ where: { id: params.clientId, tenantId: params.tenantId, deletedAt: null } }),
  ]);

  if (!client || !program || !program.isEnabled) {
    return {
      pointsEarned: 0,
      pointsRedeemed: 0,
      rewardDiscount: 0,
      rewardAppliedName: null,
      newBalance: client?.pointsBalance ?? 0,
    };
  }

  let currentBalance = client.pointsBalance;
  let pointsRedeemed = 0;
  let rewardDiscount = 0;
  let rewardAppliedName: string | null = null;
  let bonifiedProductId: string | null = null;

  // 1. Canje voluntario (solo si el cajero/cliente seleccionó una recompensa explícitamente)
  if (params.redeemRewardId) {
    const existingRedeem = await tx.pointLedger.findFirst({
      where: { tenantId: params.tenantId, saleId: params.saleId, type: 'REDEEM' },
    });
    if (!existingRedeem) {
      const reward = await tx.loyaltyReward.findFirst({
        where: { id: params.redeemRewardId, tenantId: params.tenantId, isActive: true },
      });
      if (!reward) {
        throw new Error('La recompensa seleccionada no está activa');
      }
      if (currentBalance < reward.pointsCost) {
        throw new Error(`Saldo insuficiente: el cliente tiene ${currentBalance} pts y necesita ${reward.pointsCost} pts`);
      }
      const evalRes = evaluateRewardDiscount(reward, params.items, params.subtotal);
      if (!evalRes.applicable) {
        throw new Error(evalRes.reason || 'La recompensa no aplica a los productos del ticket');
      }

      pointsRedeemed = reward.pointsCost;
      rewardDiscount = evalRes.discountAmount;
      rewardAppliedName = reward.name;
      bonifiedProductId = evalRes.bonifiedProductId;
      currentBalance -= pointsRedeemed;

      await tx.pointLedger.create({
        data: {
          tenantId: params.tenantId,
          clientId: client.id,
          saleId: params.saleId,
          orderRef: params.orderRef,
          source: 'POS',
          type: 'REDEEM',
          pointsDelta: -pointsRedeemed,
          balanceAfter: currentBalance,
          description: `Canje: ${reward.name}`,
          createdById: params.createdById ?? null,
        },
      });
    }
  }

  // 2. Acumulación de puntos (sobre neto efectivamente pagado, sin sumar por ítems bonificados)
  const existingEarn = await tx.pointLedger.findFirst({
    where: { tenantId: params.tenantId, saleId: params.saleId, type: 'EARN' },
  });

  let pointsEarned = 0;
  if (!existingEarn) {
    const netPaidAmount = Math.max(0, params.subtotal - params.manualDiscount - rewardDiscount);
    pointsEarned = computeEarnPoints(program, rules, params.items, netPaidAmount, bonifiedProductId);

    if (pointsEarned > 0) {
      currentBalance += pointsEarned;
      await tx.pointLedger.create({
        data: {
          tenantId: params.tenantId,
          clientId: client.id,
          saleId: params.saleId,
          orderRef: params.orderRef,
          source: 'POS',
          type: 'EARN',
          pointsDelta: pointsEarned,
          balanceAfter: currentBalance,
          description: `Compra en POS (${params.orderRef})`,
          createdById: params.createdById ?? null,
        },
      });
    }
  }

  if (currentBalance !== client.pointsBalance) {
    await tx.client.update({
      where: { id: client.id },
      data: { pointsBalance: currentBalance },
    });
  }

  return {
    pointsEarned,
    pointsRedeemed,
    rewardDiscount,
    rewardAppliedName,
    newBalance: currentBalance,
  };
}

/**
 * Revierte atómicamente los puntos ganados/canjeados al anular una venta POS (idempotente).
 */
export async function reverseLoyaltyForSaleTx(
  tx: TxClient,
  params: { tenantId: string; saleId: string; createdById?: string | null; reason?: string },
) {
  const existingReversal = await tx.pointLedger.findFirst({
    where: { tenantId: params.tenantId, saleId: params.saleId, type: 'REVERSAL' },
  });
  if (existingReversal) return;

  const entries = await tx.pointLedger.findMany({
    where: { tenantId: params.tenantId, saleId: params.saleId, type: { in: ['EARN', 'REDEEM'] } },
  });
  if (entries.length === 0) return;

  const clientId = entries[0].clientId;
  const netDelta = entries.reduce((acc, e) => acc + e.pointsDelta, 0);
  const reverseDelta = -netDelta;
  if (reverseDelta === 0) return;

  const client = await tx.client.findUnique({ where: { id: clientId } });
  if (!client) return;

  const newBalance = Math.max(0, client.pointsBalance + reverseDelta);
  await tx.client.update({ where: { id: client.id }, data: { pointsBalance: newBalance } });

  await tx.pointLedger.create({
    data: {
      tenantId: params.tenantId,
      clientId: client.id,
      saleId: params.saleId,
      orderRef: entries[0].orderRef,
      source: 'POS',
      type: 'REVERSAL',
      pointsDelta: reverseDelta,
      balanceAfter: newBalance,
      description: params.reason || `Reversión por anulación (${entries[0].orderRef ?? params.saleId.slice(-6)})`,
      createdById: params.createdById ?? null,
    },
  });
}

/**
 * Acredita puntos automáticamente cuando un pedido de Carta Digital QR pasa a Confirmado/Pagado/Entregado.
 * Es idempotente: no duplica si ya se acreditó por este pedido o por una venta POS vinculada.
 */
export async function awardLoyaltyForMenuOrderTx(
  tx: TxClient,
  params: { tenantId: string; menuOrderId: string; createdById?: string | null },
): Promise<{ pointsEarned: number }> {
  const order = await tx.menuOrder.findFirst({
    where: { id: params.menuOrderId, tenantId: params.tenantId },
  });
  if (!order || !order.clientId || order.pointsAwarded) return { pointsEarned: 0 };

  // Si ya hay una entrada EARN para este pedido o para su venta POS vinculada, no duplicar
  const alreadyAwarded = await tx.pointLedger.findFirst({
    where: {
      tenantId: params.tenantId,
      type: 'EARN',
      OR: [
        { menuOrderId: order.id },
        ...(order.saleId ? [{ saleId: order.saleId }] : []),
      ],
    },
  });
  if (alreadyAwarded) {
    await tx.menuOrder.update({ where: { id: order.id }, data: { pointsAwarded: true } });
    return { pointsEarned: 0 };
  }

  const [program, rules, client] = await Promise.all([
    tx.loyaltyProgram.findUnique({ where: { tenantId: params.tenantId } }),
    tx.loyaltyItemRule.findMany({ where: { tenantId: params.tenantId, isActive: true } }),
    tx.client.findFirst({ where: { id: order.clientId, tenantId: params.tenantId, deletedAt: null } }),
  ]);

  if (!client || !program || !program.isEnabled || !program.awardOnQrMenu) {
    return { pointsEarned: 0 };
  }

  const rawItems = (Array.isArray(order.items) ? order.items : []) as Array<{
    productId?: string;
    quantity?: number;
    unitPrice?: number;
  }>;
  const productIds = rawItems.map((i) => i.productId).filter((x): x is string => Boolean(x));
  const dbProducts = productIds.length > 0
    ? await tx.product.findMany({
        where: { tenantId: params.tenantId, id: { in: productIds } },
        select: { id: true, categoryId: true },
      })
    : [];
  const catByProd = new Map(dbProducts.map((p) => [p.id, p.categoryId]));

  const cartItems: LoyaltyCartItem[] = rawItems
    .filter((i) => i.productId && (i.quantity ?? 0) > 0)
    .map((i) => ({
      productId: i.productId!,
      categoryId: catByProd.get(i.productId!) ?? null,
      quantity: Number(i.quantity ?? 1),
      unitPrice: Number(i.unitPrice ?? 0),
    }));

  const pointsEarned = computeEarnPoints(program, rules, cartItems, Number(order.total), null);

  if (pointsEarned > 0) {
    const newBalance = client.pointsBalance + pointsEarned;
    await tx.client.update({ where: { id: client.id }, data: { pointsBalance: newBalance } });
    await tx.pointLedger.create({
      data: {
        tenantId: params.tenantId,
        clientId: client.id,
        menuOrderId: order.id,
        saleId: order.saleId ?? null,
        orderRef: `Pedido QR #${String(order.orderNumber).padStart(3, '0')}`,
        source: 'QR_MENU',
        type: 'EARN',
        pointsDelta: pointsEarned,
        balanceAfter: newBalance,
        description: `Pedido Carta QR #${String(order.orderNumber).padStart(3, '0')}`,
        createdById: params.createdById ?? null,
      },
    });
  }

  await tx.menuOrder.update({
    where: { id: order.id },
    data: { pointsEarned, pointsAwarded: true },
  });

  return { pointsEarned };
}

/**
 * Revierte puntos de un pedido QR si se cancela luego de haber sido acreditado.
 */
export async function reverseLoyaltyForMenuOrderTx(
  tx: TxClient,
  params: { tenantId: string; menuOrderId: string; createdById?: string | null; reason?: string },
) {
  const existingReversal = await tx.pointLedger.findFirst({
    where: { tenantId: params.tenantId, menuOrderId: params.menuOrderId, type: 'REVERSAL' },
  });
  if (existingReversal) return;

  const earnEntry = await tx.pointLedger.findFirst({
    where: { tenantId: params.tenantId, menuOrderId: params.menuOrderId, type: 'EARN' },
  });
  if (!earnEntry || earnEntry.pointsDelta <= 0) return;

  const client = await tx.client.findUnique({ where: { id: earnEntry.clientId } });
  if (!client) return;

  const newBalance = Math.max(0, client.pointsBalance - earnEntry.pointsDelta);
  await tx.client.update({ where: { id: client.id }, data: { pointsBalance: newBalance } });

  await tx.pointLedger.create({
    data: {
      tenantId: params.tenantId,
      clientId: client.id,
      menuOrderId: params.menuOrderId,
      orderRef: earnEntry.orderRef,
      source: 'QR_MENU',
      type: 'REVERSAL',
      pointsDelta: -earnEntry.pointsDelta,
      balanceAfter: newBalance,
      description: params.reason || `Reversión por cancelación (${earnEntry.orderRef ?? 'Pedido QR'})`,
      createdById: params.createdById ?? null,
    },
  });

  await tx.menuOrder.update({
    where: { id: params.menuOrderId },
    data: { pointsAwarded: false, pointsEarned: 0 },
  });
}
