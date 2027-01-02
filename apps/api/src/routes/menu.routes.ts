import { Router, Request, Response } from 'express';
import { randomBytes, randomUUID } from 'crypto';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, requireAdmin } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import { sendWhatsAppMessage, isStoreWhatsappUnlocked } from '../services/whatsapp.service';
import { realtimeBus } from '../lib/realtime';
import { getApprovedNetworkTenantIds, normalizeProductMatchKey, detectSharedInventoryNeeds } from '../lib/franchise-network';
import { deductProductStockTx, restoreProductStockTx, StockValidationError } from '../lib/menu-stock';
import {
  findOrCreateClientByPhoneTx,
  awardLoyaltyForMenuOrderTx,
  reverseLoyaltyForMenuOrderTx,
} from '../services/loyalty.service';
import { evaluatePublicMenuSchedule, type BusinessHoursMap } from '../services/auto-cash-cron';
import { convertForeignToArs, syncTenantCurrencyRates, type SupportedCurrency } from '../lib/currency-rates';
import { getValidTenantMpCredentials, createMpDynamicQrOrder } from '../lib/mercadopago';

interface DeliveryConfigShape {
  feeMode?: 'FREE' | 'FIXED' | 'COORDINATE';
  fixedFee?: number;
  freeAbove?: number | null;
  minOrder?: number | null;
  estimatedTime?: string;
  whatsappNumber?: string;
  allowMpOnline?: boolean;
  zones?: Array<{ id: string; name: string; fee: number }>;
}

const router = Router();

const publicClaimLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiadas consultas. Intentá de nuevo en un momento.' },
});

function resolveServerModifierDelta(
  modifierGroups: unknown,
  selectedModifiers?: Array<{ groupName?: string; optionName?: string; priceDelta?: number }>
): number {
  if (!selectedModifiers || selectedModifiers.length === 0) return 0;
  const groups = Array.isArray(modifierGroups) ? modifierGroups : [];
  let delta = 0;
  for (const sel of selectedModifiers) {
    const optName = String(sel.optionName || '').trim().toLowerCase();
    if (!optName) continue;
    let matchedPrice = 0;
    for (const g of groups as Array<{ name?: string; options?: Array<{ name?: string; priceDelta?: number; price?: number }> }>) {
      if (sel.groupName && g.name && g.name.trim().toLowerCase() !== sel.groupName.trim().toLowerCase()) continue;
      const opt = Array.isArray(g.options)
        ? g.options.find((o) => String(o.name || '').trim().toLowerCase() === optName)
        : undefined;
      if (opt) {
        const raw = Number(opt.priceDelta ?? opt.price ?? 0);
        matchedPrice = Number.isFinite(raw) ? Math.max(0, raw) : 0;
        break;
      }
    }
    delta += matchedPrice;
  }
  return delta;
}

// ═══════════════════════════════════════════════════════════════════════════
// RUTAS PÚBLICAS — Carta Digital / Menú QR (sin login)
// ═══════════════════════════════════════════════════════════════════════════

// GET /api/menu/public/:slug — Catálogo público del comercio para la Carta QR
router.get('/public/:slug', async (req: Request, res: Response) => {
  try {
    const tenant = await prisma.tenant.findUnique({
      where: { slug: req.params.slug },
      select: {
        id: true, name: true, slug: true, address: true, phone: true, logoUrl: true, isActive: true,
        businessProfile: true,
        showWholesaleInStore: true,
        disabledModules: true,
        operatesWithTables: true, deliveryModes: true, deliveryConfig: true, menuBannerUrl: true, menuSubtitle: true,
        menuAccentColor: true, themeAccentColor: true, menuTheme: true, menuPromoTitle: true, customProductTags: true,
        menuSortMode: true, menuHoursEnabled: true, menuOrderCutoffMinutes: true,
        multiCurrencyEnabled: true, publicCurrencySwitcher: true, usdRateMode: true, usdRateValue: true, eurRateValue: true,
        mpPointEnabled: true, mpAccessTokenEnc: true,
        orderNotifyWhatsappEnabled: true, orderNotifyWhatsappPhones: true, whatsappEverConnected: true,
        businessHours: true,
        subscription: { select: { plan: true, hasOnlineOrders: true, hasEcommerce: true, hasAppointments: true } },
      },
    });
    if (!tenant || !tenant.isActive) {
      res.status(404).json({ error: 'Carta no encontrada' });
      return;
    }

    // Para Tienda Online (Comercio / Servicios), exigir que tenga el módulo activo
    if (tenant.businessProfile !== 'GASTRONOMY') {
      const storeEnabled = !(tenant.disabledModules ?? []).includes('hasEcommerce');
      if (!storeEnabled) {
        res.status(404).json({ error: 'Esta tienda online todavía no está habilitada.' });
        return;
      }
    }

    // Si el selector público de moneda está activo y aún no hay cotización en caché, sincronizarla al vuelo
    if (tenant.publicCurrencySwitcher && !tenant.usdRateValue) {
      const synced = await syncTenantCurrencyRates(tenant.id, { forceFetch: false, recalculateProducts: false }).catch(() => null);
      if (synced?.usdRate) (tenant as any).usdRateValue = synced.usdRate;
      if (synced?.eurRate) (tenant as any).eurRateValue = synced.eurRate;
    }

    const now = new Date();
    const productOrderBy =
      tenant.menuSortMode === 'PRICE_ASC'
        ? [{ price: 'asc' as const }, { name: 'asc' as const }]
        : [{ menuSortOrder: 'asc' as const }, { name: 'asc' as const }];

    const publicScopeFilter =
      tenant.businessProfile === 'GASTRONOMY'
        ? { scope: 'MENU' as const }
        : tenant.businessProfile === 'RETAIL'
          ? { isService: false, OR: [{ scope: 'INVENTORY' as const }, { scope: 'MENU' as const }] }
          : {
              isService: false,
              OR: [
                { scope: 'MENU' as const },
                { scope: 'INVENTORY' as const, showInMenu: true },
              ],
            };

    const networkCtx = await getApprovedNetworkTenantIds(tenant.id);
    const includeSharedOnline =
      networkCtx.allPeerTenantIds.length > 1 &&
      networkCtx.policies.shareInventoryInOnlineStore &&
      tenant.businessProfile !== 'GASTRONOMY';
    const onlineTenantScope = includeSharedOnline ? { in: networkCtx.allPeerTenantIds } : tenant.id;

    const [rawProducts, promotions, publicPriceLists] = await Promise.all([
      // En Gastronomía muestra únicamente platos/bebidas de Carta Digital QR (scope=MENU).
      // (Los agotados se devuelven igualmente para mostrarse grisados con badge "Agotado")
      prisma.product.findMany({
        where: {
          tenantId: onlineTenantScope,
          isActive: true,
          isInternalSupply: false,
          deletedAt: null,
          ...publicScopeFilter,
        },
        orderBy: productOrderBy,
        select: {
          id: true,
          tenantId: true,
          sku: true,
          name: true,
          description: true,
          imageUrl: true,
          menuTags: true,
          extraCategoryIds: true,
          isPromo: true,
          featured: true,
          price: true,
          costPrice: true,
          stock: true,
          scope: true,
          isService: true,
          isAvailable: true,
          menuSortOrder: true,
          trackMenuStock: true,
          menuStock: true,
          menuLowStockThreshold: true,
          allowNegativeMenuStock: true,
          sellByWeight: true,
          unit: true,
          scalePlu: true,
          sellByPieceVariableWeight: true,
          estimatedPieceWeight: true,
          maxWeightMarginGrams: true,
          storageLocation: true,
          priceDisplayQty: true,
          priceDisplayUnit: true,
          wholesalePrice: true,
          wholesaleMinQty: true,
          currency: true,
          foreignPrice: true,
          modifierGroups: true,
          priceEntries: { select: { priceListId: true, price: true, marginPct: true } },
          categoryId: true,
          category: { select: { id: true, name: true, sortOrder: true } },
        },
      }),
      prisma.promotion.findMany({
        where: {
          tenantId: tenant.id,
          isActive: true,
          AND: [
            { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
            { OR: [{ endsAt: null }, { endsAt: { gte: now } }] },
          ],
        },
        select: { id: true, name: true, description: true, type: true, value: true, scope: true, categoryId: true, productIds: true, paymentMethod: true, minPurchase: true },
      }),
      prisma.priceList.findMany({
        where: { tenantId: tenant.id, isActive: true, publicVisibility: { in: ['PRIMARY', 'SECONDARY'] } },
        orderBy: [{ publicVisibility: 'asc' }, { name: 'asc' }],
        select: { id: true, name: true, type: true, adjustmentPct: true, baseSource: true, publicVisibility: true, autoPaymentMethod: true },
      }),
    ]);

    // Si comparte stock en Tienda Online, fusionar productos iguales (mismo SKU o nombre) sumando stock
    // de forma 100% transparente para el cliente (sin mostrar etiquetas ni nombres de otras sucursales)
    const products = (() => {
      if (!includeSharedOnline) return rawProducts;
      const merged = new Map<string, Omit<(typeof rawProducts)[number], 'stock'> & { stock: number }>();
      // Primero procesar los propios para priorizar su id, precio e imagen local
      const sortedRaw = [...rawProducts].sort((a, b) =>
        a.tenantId === tenant.id ? -1 : b.tenantId === tenant.id ? 1 : 0,
      );
      for (const p of sortedRaw) {
        const key = normalizeProductMatchKey(p.name, p.sku);
        const existing = merged.get(key);
        if (!existing) {
          merged.set(key, { ...p, stock: Number(p.stock) });
        } else {
          merged.set(key, {
            ...existing,
            stock: Math.max(0, existing.stock) + Math.max(0, Number(p.stock)),
          });
        }
      }
      return Array.from(merged.values());
    })();

    // Categorías presentes en los productos visibles de la carta (principales + adicionales), ordenadas por sortOrder
    const catMap = new Map<string, { id: string; name: string; sortOrder: number }>();
    const missingExtraIds = new Set<string>();
    for (const p of products) {
      if (p.category && !catMap.has(p.category.id)) {
        catMap.set(p.category.id, p.category);
      }
      for (const ecId of p.extraCategoryIds ?? []) {
        if (ecId && !catMap.has(ecId)) missingExtraIds.add(ecId);
      }
    }
    if (missingExtraIds.size > 0) {
      const extraCats = await prisma.category.findMany({
        where: { tenantId: tenant.id, id: { in: Array.from(missingExtraIds) } },
        select: { id: true, name: true, sortOrder: true },
      });
      for (const c of extraCats) {
        catMap.set(c.id, c);
      }
    }
    const categories = Array.from(catMap.values()).sort(
      (a, b) => (a.sortOrder - b.sortOrder) || a.name.localeCompare(b.name),
    );
    const catRank = new Map(categories.map((c, idx) => [c.id, idx]));
    const orderedProducts = [...products].sort((a, b) => {
      const ra = (a.categoryId ? catRank.get(a.categoryId) : undefined) ?? Number.MAX_SAFE_INTEGER;
      const rb = (b.categoryId ? catRank.get(b.categoryId) : undefined) ?? Number.MAX_SAFE_INTEGER;
      return ra - rb;
    });

    const schedule = evaluatePublicMenuSchedule(
      tenant.businessHours as BusinessHoursMap | null,
      tenant.menuHoursEnabled,
      tenant.menuOrderCutoffMinutes,
      now,
    );

    const storeReadOnly = Boolean((tenant.deliveryConfig as { catalogOnly?: boolean } | null)?.catalogOnly);
    const canOrderOnline =
      !storeReadOnly &&
      Boolean(
        tenant.subscription?.hasOnlineOrders ||
        tenant.subscription?.hasEcommerce ||
        tenant.subscription?.plan === 'BASIC' ||
        tenant.subscription?.plan === 'PLUS' ||
        tenant.subscription?.plan === 'PRO',
      );

    // Burbuja de WhatsApp pública: solo visible si configuró al menos un número en Avisos de pedidos por WhatsApp
    const notifyPhones = Array.isArray(tenant.orderNotifyWhatsappPhones) ? tenant.orderNotifyWhatsappPhones : [];
    const firstNotifyDigits = tenant.orderNotifyWhatsappEnabled && notifyPhones.length > 0
      ? String(notifyPhones[0] ?? '').replace(/\D/g, '')
      : '';
    const whatsappBubblePhone = firstNotifyDigits.length >= 8 ? firstNotifyDigits : null;

    const {
      mpAccessTokenEnc: _mpTok,
      disabledModules: _disabledMods,
      orderNotifyWhatsappEnabled: _waEn,
      orderNotifyWhatsappPhones: _waPh,
      whatsappEverConnected: _waEv,
      ...publicTenant
    } = tenant;
    const hasBooking = Boolean(
      tenant.businessProfile !== 'GASTRONOMY' &&
      tenant.subscription?.hasAppointments &&
      !(_disabledMods ?? []).includes('hasAppointments'),
    );
    const allowPublicWholesale = tenant.businessProfile !== 'GASTRONOMY' && Boolean(tenant.showWholesaleInStore);
    const primaryWebList = publicPriceLists.find((l) => l.publicVisibility === 'PRIMARY') ?? null;

    const resolvePrimaryWebPrice = (p: (typeof orderedProducts)[number]) => {
      if (!primaryWebList) return p.price;
      const override = p.priceEntries?.find((pe) => pe.priceListId === primaryWebList.id);
      // Para piezas pesables (/kg), el precio se carga directamente en la Lista de Precios: priorizar override.price
      if (override && p.sellByPieceVariableWeight && Number(override.price) > 0) {
        return String(Math.round(Number(override.price)));
      }
      const useCost = !p.sellByPieceVariableWeight && primaryWebList.baseSource === 'COST' && p.costPrice != null && Number(p.costPrice) > 0;
      const base = useCost ? Number(p.costPrice) : Number(p.price);
      if (override && override.marginPct !== null && override.marginPct !== undefined && base > 0) {
        return String(Math.max(0, Math.round(base * (1 + Number(override.marginPct) / 100))));
      }
      if (override && Number(override.price) > 0) return String(Math.round(Number(override.price)));
      if (primaryWebList.type === 'PERCENTAGE') {
        const pct = Number(primaryWebList.adjustmentPct ?? 0);
        return String(Math.max(0, Math.round(base * (1 + pct / 100))));
      }
      return p.price;
    };

    const publicProducts = orderedProducts.map((p) => {
      const { costPrice: _hiddenCost, ...safeProd } = p;
      return {
        ...safeProd,
        price: resolvePrimaryWebPrice(p),
        ...(allowPublicWholesale ? {} : { wholesalePrice: null, wholesaleMinQty: null }),
      };
    });

    res.setHeader('Cache-Control', 'public, max-age=15, stale-while-revalidate=60');
    res.json({
      tenant: {
        ...publicTenant,
        mpConnected: Boolean(_mpTok),
        hasBooking,
        whatsappBubblePhone,
      },
      categories,
      products: publicProducts,
      promotions,
      publicPriceLists,
      schedule,
      canOrderOnline,
      catalogOnly: storeReadOnly,
    });
  } catch (err) {
    console.error('[Menu public GET]', err);
    res.status(500).json({ error: 'Error al cargar la carta' });
  }
});

const publicOrderSchema = z.object({
  tableNumber:     z.string().trim().max(30).optional().nullable(),
  customerName:    z.string().trim().min(2, 'Ingresá tu nombre para hacer el pedido').max(80),
  customerDni:     z.string().trim().max(20).optional().nullable(),
  customerEmail:   z.string().trim().email('Ingresá un email válido').max(120).optional().nullable().or(z.literal('')),
  customerPhone:   z.string().trim().max(30).optional().nullable(),
  deliveryAddress: z.string().trim().max(260).optional().nullable(),
  deliveryZone:    z.string().trim().max(80).optional().nullable(),
  deliveryNotes:   z.string().trim().max(240).optional().nullable(),
  shippingCarrier:     z.string().trim().max(60).optional().nullable(),
  shippingServiceName: z.string().trim().max(80).optional().nullable(),
  shippingQuotePrice:  z.number().min(0).max(1_000_000).optional().nullable(),
  paymentMethod:   z.enum(['WHATSAPP', 'MERCADOPAGO', 'CASH', 'TRANSFER']).optional().nullable(),
  orderType:       z.enum(['TABLE', 'TAKEAWAY', 'DELIVERY']).default('TABLE'),
  notes:           z.string().trim().max(400).optional().nullable(),
  items: z.array(z.object({
    productId:      z.string().min(1),
    quantity:       z.number().int().min(1).max(99),
    weightQuantity: z.number().positive().max(1000).optional(),
    selectedModifiers: z.array(z.object({
      groupName:  z.string().max(60),
      optionName: z.string().max(60),
      priceDelta: z.number(),
    })).max(20).optional(),
    notes:          z.string().trim().max(150).optional(),
  })).min(1, 'Agregá al menos un producto'),
});

function buildCarrierTrackUrl(carrier: string | null | undefined, code: string | null | undefined): string | null {
  if (!carrier || !code?.trim()) return null;
  const c = carrier.toLowerCase();
  const q = encodeURIComponent(code.trim());
  if (c.includes('correo argentino')) return `https://www.correoargentino.com.ar/formularios/e-commerce?id=${q}`;
  if (c.includes('andreani')) return `https://www.andreani.com/#!/informacionEnvio/${q}`;
  if (c.includes('oca')) return `https://www.oca.com.ar/Busquedas/Envios?numeroEnvio=${q}`;
  if (c.includes('via cargo') || c.includes('vía cargo')) return `https://www.viacargo.com.ar/tracking?guia=${q}`;
  return null;
}

/**
 * Envía un aviso automático por WhatsApp al cliente cuando cambia el estado de su pedido
 * (solo si el cliente dejó su WhatsApp y el comercio tiene el bot conectado).
 */
async function notifyCustomerOrderStatus(
  tenant: { id: string; name: string; address?: string | null; businessProfile?: string | null },
  order: {
    orderNumber: number;
    orderType: string;
    tableNumber?: string | null;
    customerPhone?: string | null;
    deliveryAddress?: string | null;
    shippingCarrier?: string | null;
    trackingNumber?: string | null;
  },
  nextStatus: string,
): Promise<{ attempted: boolean; sent: boolean; error?: string }> {
  const digits = (order.customerPhone ?? '').replace(/\D/g, '');
  if (digits.length < 8) return { attempted: false, sent: false };
  const isStore = tenant.businessProfile && tenant.businessProfile !== 'GASTRONOMY';

  let msg = '';
  if (nextStatus === 'PREPARING') {
    msg = isStore
      ? `📦 *¡Estamos armando tu pedido #${order.orderNumber}!* — ${tenant.name}\nTe avisamos por acá apenas esté listo o despachado.`
      : `👨‍🍳 *¡Tu pedido #${order.orderNumber} está en preparación!* — ${tenant.name}\nTe avisamos por acá apenas esté listo.`;
  } else if (nextStatus === 'READY') {
    if (order.orderType === 'DELIVERY') {
      if (isStore) {
        const trackUrl = buildCarrierTrackUrl(order.shippingCarrier, order.trackingNumber);
        msg =
          `🚚 *¡Tu pedido #${order.orderNumber} ya fue despachado!* — ${tenant.name}` +
          (order.shippingCarrier ? `\n📮 Correo: ${order.shippingCarrier}` : '') +
          (order.trackingNumber ? `\n🔎 Código de seguimiento: ${order.trackingNumber}` : '') +
          (trackUrl ? `\n🔗 Seguilo acá: ${trackUrl}` : '') +
          (order.deliveryAddress ? `\n📍 Destino: ${order.deliveryAddress}` : '');
      } else {
        msg =
          `🛵 *¡Tu pedido #${order.orderNumber} ya está LISTO y salió en camino!* — ${tenant.name}` +
          (order.deliveryAddress ? `\n📍 Destino: ${order.deliveryAddress}` : '');
      }
    } else if (order.orderType === 'TAKEAWAY') {
      msg =
        `✅ *¡Tu pedido #${order.orderNumber} ya está LISTO para retirar!* — ${tenant.name}` +
        (tenant.address ? `\n📍 Te esperamos en ${tenant.address}` : '');
    } else {
      msg =
        `🍽️ *¡Tu pedido #${order.orderNumber} ya está LISTO!* — ${tenant.name}\n` +
        `Enseguida te lo acercamos${order.tableNumber ? ` a la Mesa ${order.tableNumber}` : ''}.`;
    }
  } else if (nextStatus === 'DELIVERED') {
    msg = isStore
      ? `🎉 *¡Pedido #${order.orderNumber} entregado!* — Gracias por tu compra en ${tenant.name}.`
      : `🎉 *Pedido #${order.orderNumber} entregado* — ¡Gracias por elegir ${tenant.name}!`;
  } else if (nextStatus === 'CANCELLED') {
    msg = `❌ *Tu pedido #${order.orderNumber} en ${tenant.name} fue cancelado.*\nSi tenés alguna duda, escribinos por este medio.`;
  }

  if (!msg) return { attempted: false, sent: false };
  try {
    const res = await sendWhatsAppMessage(tenant.id, digits, msg);
    if (!res.success) {
      console.warn(`[Menu WA] No se pudo avisar al cliente ${digits} (pedido #${order.orderNumber}, estado ${nextStatus}): ${res.error}`);
      return { attempted: true, sent: false, error: res.error };
    }
    return { attempted: true, sent: true };
  } catch (err) {
    console.warn(`[Menu WA] Error enviando aviso a ${digits}:`, err);
    return { attempted: true, sent: false, error: err instanceof Error ? err.message : 'Error de envío' };
  }
}

const publicOrderLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiados pedidos desde esta conexión. Esperá unos minutos e intentá nuevamente.' },
});

// POST /api/menu/public/:slug/orders — Enviar pedido desde la Carta QR
router.post('/public/:slug/orders', publicOrderLimiter, async (req: Request, res: Response) => {
  try {
    const tenant = await prisma.tenant.findUnique({
      where: { slug: req.params.slug },
      select: {
        id: true,
        name: true,
        isActive: true,
        operatesWithTables: true,
        deliveryModes: true,
        deliveryConfig: true,
        mpPointEnabled: true,
        mpAccessTokenEnc: true,
        orderNotifyWhatsappEnabled: true,
        orderNotifyWhatsappPhones: true,
        whatsappEverConnected: true,
        menuHoursEnabled: true,
        menuOrderCutoffMinutes: true,
        businessHours: true,
        businessProfile: true,
        showWholesaleInStore: true,
        subscription: { select: { plan: true, hasOnlineOrders: true, hasEcommerce: true, hasAppointments: true } },
      },
    });
    if (!tenant || !tenant.isActive) {
      res.status(404).json({ error: 'Comercio no encontrado' });
      return;
    }

    const storeReadOnly = Boolean((tenant.deliveryConfig as { catalogOnly?: boolean } | null)?.catalogOnly);
    if (storeReadOnly) {
      res.status(403).json({
        error: 'Esta tienda está en modo solo lectura (catálogo informativo) y no admite pedidos online.',
        code: 'ONLINE_ORDERS_DISABLED',
      });
      return;
    }

    const canOrderOnline = Boolean(
      tenant.subscription?.hasOnlineOrders ||
      tenant.subscription?.hasEcommerce ||
      tenant.subscription?.plan === 'BASIC' ||
      tenant.subscription?.plan === 'PLUS' ||
      tenant.subscription?.plan === 'PRO',
    );
    if (!canOrderOnline) {
      res.status(403).json({
        error: 'Esta carta digital es solo informativa y no admite pedidos online.',
        code: 'ONLINE_ORDERS_DISABLED',
      });
      return;
    }

    const schedule = evaluatePublicMenuSchedule(
      tenant.businessHours as BusinessHoursMap | null,
      tenant.menuHoursEnabled,
      tenant.menuOrderCutoffMinutes,
    );
    if (schedule.enforced && !schedule.acceptingOrders) {
      const msg =
        schedule.reason === 'CUTOFF'
          ? `Ya finalizó el horario de recepción de pedidos por hoy (se aceptan hasta ${schedule.cutoffMinutes} min antes del cierre).`
          : `El local se encuentra cerrado en este momento.${schedule.nextOpenLabel ? ` Próxima apertura: ${schedule.nextOpenLabel}.` : ''}`;
      res.status(400).json({ error: msg, code: 'OUTSIDE_BUSINESS_HOURS' });
      return;
    }

    const body = publicOrderSchema.parse(req.body);
    const allowedModes = (tenant.deliveryModes && tenant.deliveryModes.length > 0
      ? tenant.deliveryModes
      : ['TABLE', 'TAKEAWAY', 'DELIVERY']
    ).filter((m) => (tenant.operatesWithTables ? true : m !== 'TABLE'));

    if (!allowedModes.includes(body.orderType)) {
      res.status(400).json({ error: 'La modalidad de entrega seleccionada no está habilitada para este comercio' });
      return;
    }
    if (body.orderType === 'TAKEAWAY' || body.orderType === 'DELIVERY') {
      const phoneDigits = (body.customerPhone ?? '').replace(/\D/g, '');
      if (phoneDigits.length < 8) {
        res.status(400).json({ error: 'Ingresá tu número de WhatsApp válido (mínimo 8 dígitos) para avisarte cuando esté listo' });
        return;
      }
    }
    if (body.orderType === 'DELIVERY' && !body.deliveryAddress?.trim()) {
      res.status(400).json({ error: 'Ingresá la dirección de entrega para el delivery' });
      return;
    }
    const productIds = [...new Set(body.items.map((i) => i.productId))];
    const orderScopeFilter =
      tenant.businessProfile === 'GASTRONOMY'
        ? { scope: 'MENU' as const }
        : tenant.businessProfile === 'RETAIL'
          ? { OR: [{ scope: 'INVENTORY' as const }, { scope: 'MENU' as const }] }
          : { OR: [{ scope: 'MENU' as const }, { scope: 'INVENTORY' as const, showInMenu: true }] };

    const orderNetworkCtx = await getApprovedNetworkTenantIds(tenant.id);
    const allowSharedOnlineOrder =
      orderNetworkCtx.allPeerTenantIds.length > 1 &&
      orderNetworkCtx.policies.shareInventoryInOnlineStore &&
      tenant.businessProfile !== 'GASTRONOMY';

    const [dbProducts, primaryWebList] = await Promise.all([
      prisma.product.findMany({
        where: {
          tenantId: allowSharedOnlineOrder ? { in: orderNetworkCtx.allPeerTenantIds } : tenant.id,
          id: { in: productIds },
          isActive: true,
          deletedAt: null,
          ...orderScopeFilter,
        },
        select: {
          id: true, tenantId: true, sku: true, name: true, price: true, costPrice: true, scope: true, isService: true, stock: true, categoryId: true,
          isAvailable: true, trackMenuStock: true, menuStock: true, allowNegativeMenuStock: true,
          sellByWeight: true, sellByPieceVariableWeight: true, unit: true, modifierGroups: true,
          priceEntries: { select: { priceListId: true, price: true, marginPct: true } },
        },
      }),
      prisma.priceList.findFirst({
        where: { tenantId: tenant.id, isActive: true, publicVisibility: 'PRIMARY' },
        select: { id: true, type: true, adjustmentPct: true, baseSource: true },
      }),
    ]);
    const prodMap = new Map(dbProducts.map((p) => [p.id, p]));

    // Si la tienda online usa stock compartido, calcular stock combinado en red en 1 sola query (sin N+1)
    const combinedStockByProductId = new Map<string, number>();
    if (allowSharedOnlineOrder) {
      const invProducts = dbProducts.filter((p) => !p.isService && p.scope === 'INVENTORY');
      if (invProducts.length > 0) {
        const skus = Array.from(new Set(invProducts.map((p) => p.sku).filter((s): s is string => Boolean(s))));
        const names = Array.from(new Set(invProducts.map((p) => p.name)));
        const allPeers = await prisma.product.findMany({
          where: {
            tenantId: { in: orderNetworkCtx.allPeerTenantIds },
            isActive: true,
            deletedAt: null,
            OR: [
              ...(skus.length > 0 ? [{ sku: { in: skus } }] : []),
              { name: { in: names, mode: 'insensitive' } },
            ],
          },
          select: { name: true, sku: true, stock: true },
        });
        const stockByKey = new Map<string, number>();
        for (const r of allPeers) {
          const k = normalizeProductMatchKey(r.name, r.sku);
          stockByKey.set(k, (stockByKey.get(k) ?? 0) + Math.max(0, Number(r.stock)));
        }
        for (const p of invProducts) {
          const k = normalizeProductMatchKey(p.name, p.sku);
          combinedStockByProductId.set(p.id, stockByKey.get(k) ?? Math.max(0, Number(p.stock)));
        }
      }
    }

    // Cargar promociones automáticas vigentes (porcentuales sin restricción de pago ni compra mínima)
    const nowPromo = new Date();
    const activeAutoPromos = await prisma.promotion.findMany({
      where: {
        tenantId: tenant.id,
        isActive: true,
        type: 'PERCENTAGE',
        paymentMethod: null,
        OR: [{ minPurchase: null }, { minPurchase: { lte: 0 } }],
        AND: [
          { OR: [{ startsAt: null }, { startsAt: { lte: nowPromo } }] },
          { OR: [{ endsAt: null }, { endsAt: { gte: nowPromo } }] },
        ],
      },
      select: { id: true, name: true, value: true, scope: true, categoryId: true, productIds: true },
    });

    const getBestPctForProduct = (prod: { id: string; categoryId: string | null }): number => {
      let best = 0;
      for (const pr of activeAutoPromos) {
        const applies =
          pr.scope === 'ALL' ||
          (pr.scope === 'CATEGORY' && Boolean(prod.categoryId) && pr.categoryId === prod.categoryId) ||
          (pr.scope === 'PRODUCTS' && pr.productIds.includes(prod.id));
        if (applies) {
          const v = Number(pr.value);
          if (v > best && v <= 100) best = v;
        }
      }
      return best;
    };

    const orderItems: Array<{ productId: string; name: string; quantity: number; unitPrice: number; subtotal: number; notes?: string }> = [];
    let total = 0;

    for (const item of body.items) {
      const prod = prodMap.get(item.productId);
      if (!prod) {
        res.status(400).json({ error: 'Uno de los productos ya no está disponible' });
        return;
      }
      if (prod.scope === 'MENU') {
        if (!prod.isAvailable) {
          res.status(400).json({ error: `"${prod.name}" está agotado hoy` });
          return;
        }
        if (prod.trackMenuStock && !prod.allowNegativeMenuStock && (prod.menuStock ?? 0) < item.quantity) {
          res.status(400).json({ error: `Sin stock suficiente de "${prod.name}" (disponible: ${prod.menuStock ?? 0})` });
          return;
        }
      } else if (prod.scope === 'INVENTORY' && !prod.isService) {
        const availableStock = allowSharedOnlineOrder
          ? (combinedStockByProductId.get(prod.id) ?? Number(prod.stock))
          : Number(prod.stock);
        if (availableStock < item.quantity) {
          res.status(400).json({ error: `Sin stock suficiente de "${prod.name}"` });
          return;
        }
      }
      const allowWholesale = tenant.businessProfile !== 'GASTRONOMY' && Boolean(tenant.showWholesaleInStore);
      const wQty = prod.sellByWeight && item.weightQuantity ? item.weightQuantity : null;
      const effectiveQty = wQty ? wQty * item.quantity : item.quantity;
      const wPrice = (prod as any).wholesalePrice !== null && (prod as any).wholesalePrice !== undefined
        ? Number((prod as any).wholesalePrice)
        : null;
      const wMin = (prod as any).wholesaleMinQty !== null && (prod as any).wholesaleMinQty !== undefined
        ? Number((prod as any).wholesaleMinQty)
        : null;
      let listResolvedPrice = Number(prod.price);
      if (primaryWebList) {
        const override = prod.priceEntries?.find((pe) => pe.priceListId === primaryWebList.id);
        const useCost = !prod.sellByPieceVariableWeight && primaryWebList.baseSource === 'COST' && prod.costPrice != null && Number(prod.costPrice) > 0;
        const base = useCost ? Number(prod.costPrice) : Number(prod.price);
        if (override && override.marginPct !== null && override.marginPct !== undefined) {
          listResolvedPrice = Math.max(0, Math.round(base * (1 + Number(override.marginPct) / 100)));
        } else if (override && Number(override.price) > 0) {
          listResolvedPrice = Number(override.price);
        } else if (primaryWebList.type === 'PERCENTAGE') {
          listResolvedPrice = Math.max(0, Math.round(base * (1 + Number(primaryWebList.adjustmentPct ?? 0) / 100)));
        }
      }
      const basePrice =
        allowWholesale && wPrice !== null && wMin !== null && wMin > 0 && effectiveQty >= wMin
          ? wPrice
          : listResolvedPrice;
      const pct = getBestPctForProduct(prod);
      const promoUnitPrice = pct > 0 ? Math.round(basePrice * (1 - pct / 100)) : basePrice;
      const modDelta = resolveServerModifierDelta(prod.modifierGroups, item.selectedModifiers);
      const unitPrice = Math.max(0, promoUnitPrice + modDelta);
      const subtotal = wQty ? Math.round(unitPrice * wQty * item.quantity) : unitPrice * item.quantity;
      const modNote = item.selectedModifiers && item.selectedModifiers.length > 0
        ? item.selectedModifiers.map((m) => m.optionName).join(', ')
        : '';
      const combinedNotes = [modNote, item.notes?.trim()].filter(Boolean).join(' · ') || undefined;
      const displayName = wQty ? `${prod.name} (${wQty} ${prod.unit || 'kg'})` : prod.name;
      total += subtotal;
      orderItems.push({
        productId: prod.id,
        name: displayName,
        quantity: item.quantity,
        unitPrice: wQty ? Math.round(unitPrice * wQty) : unitPrice,
        subtotal,
        ...(combinedNotes ? { notes: combinedNotes } : {}),
      });
    }

    // Cálculo de envío a domicilio según deliveryConfig del comercio
    const dCfg = (tenant.deliveryConfig ?? null) as DeliveryConfigShape | null;
    let deliveryFee = 0;
    const subtotalBeforeDelivery = total;
    if (body.orderType === 'DELIVERY' && dCfg) {
      if (dCfg.minOrder && dCfg.minOrder > 0 && subtotalBeforeDelivery < dCfg.minOrder) {
        const minFmt = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(dCfg.minOrder);
        res.status(400).json({ error: `El monto mínimo para envío a domicilio es ${minFmt}` });
        return;
      }
      if (dCfg.freeAbove && dCfg.freeAbove > 0 && subtotalBeforeDelivery >= dCfg.freeAbove) {
        deliveryFee = 0;
      } else if (body.deliveryZone && Array.isArray(dCfg.zones) && dCfg.zones.length > 0) {
        const matchedZone = dCfg.zones.find((z) => z.name.toLowerCase() === body.deliveryZone!.trim().toLowerCase());
        deliveryFee = matchedZone ? Math.max(0, Number(matchedZone.fee || 0)) : (dCfg.feeMode === 'FIXED' ? Math.max(0, Number(dCfg.fixedFee || 0)) : 0);
      } else if (dCfg.feeMode === 'FIXED') {
        deliveryFee = Math.max(0, Number(dCfg.fixedFee || 0));
      } else if (body.shippingCarrier && body.shippingQuotePrice != null && body.shippingQuotePrice > 0) {
        deliveryFee = Math.round(Number(body.shippingQuotePrice));
      }
    }
    total = subtotalBeforeDelivery + deliveryFee;

    // Número correlativo de pedido del día
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayCount = await prisma.menuOrder.count({
      where: { tenantId: tenant.id, createdAt: { gte: today } },
    });

    const claimToken = randomBytes(32).toString('hex');

    // Si el pedido QR corresponde a una mesa registrada en Gestión de Mesas, la vinculamos automáticamente
    let matchedTableId: string | null = null;
    let matchedSessionId: string | null = null;
    if (body.orderType === 'TABLE' && body.tableNumber) {
      const tbl = await prisma.restaurantTable.findFirst({
        where: { tenantId: tenant.id, number: body.tableNumber, isActive: true },
        select: { id: true },
      });
      if (tbl) {
        matchedTableId = tbl.id;
        let session = await prisma.tableSession.findFirst({
          where: { tableId: tbl.id, status: { in: ['OPEN', 'WAITING_BILL'] } },
          select: { id: true },
        });
        if (!session) {
          session = await prisma.tableSession.create({
            data: { tenantId: tenant.id, tableId: tbl.id, status: 'OPEN', guestsCount: 2, notes: body.customerName ? `QR: ${body.customerName}` : 'Pedido desde Carta QR' },
            select: { id: true },
          });
          await prisma.restaurantTable.update({
            where: { id: tbl.id },
            data: { status: 'OCCUPIED', version: { increment: 1 } },
          });
        }
        matchedSessionId = session.id;
      }
    }

    const onlineSharedNeeds = allowSharedOnlineOrder
      ? await detectSharedInventoryNeeds(
          tenant.id,
          orderItems.map((i) => ({ productId: i.productId, quantity: i.quantity, name: i.name })),
        )
      : { requiresSharedInventory: false, sharedInventoryDetails: [] };

    const order = await prisma.$transaction(async (tx) => {
      // Descontar atómicamente stock disponible (en pedidos con inventario compartido descontamos solo lo disponible localmente;
      // el faltante queda marcado internamente en `requiresSharedInventory` para traer de la otra tienda)
      const itemsToDeduct = orderItems
        .map((i) => {
          const p = prodMap.get(i.productId);
          if (!p) return null;
          if (onlineSharedNeeds.requiresSharedInventory) {
            if (p.tenantId !== tenant.id) return null;
            const localAvail = Math.max(0, Number(p.stock));
            const qty = Math.min(i.quantity, localAvail);
            return qty > 0 ? { productId: i.productId, quantity: qty } : null;
          }
          return { productId: i.productId, quantity: i.quantity };
        })
        .filter((x): x is { productId: string; quantity: number } => Boolean(x));

      await deductProductStockTx(
        tx,
        tenant.id,
        itemsToDeduct,
      );

      const [lastOrder, lastTurn] = await Promise.all([
        tx.menuOrder.findFirst({
          where: { tenantId: tenant.id },
          orderBy: { orderNumber: 'desc' },
          select: { orderNumber: true },
        }),
        tx.sale.findFirst({
          where: { tenantId: tenant.id, turnNumber: { not: null } },
          orderBy: { turnNumber: 'desc' },
          select: { turnNumber: true },
        }),
      ]);
      const nextOrderNumber = Math.max(lastOrder?.orderNumber ?? 0, lastTurn?.turnNumber ?? 0) + 1;

      // Vincular o crear cliente automáticamente en CRM por DNI / teléfono / email (origen QR_MENU)
      const linkedClient =
        body.customerPhone || body.customerDni || body.customerEmail
          ? await findOrCreateClientByPhoneTx(tx, tenant.id, {
              name: body.customerName,
              phone: body.customerPhone,
              document: body.customerDni,
              email: body.customerEmail || null,
              address: body.deliveryAddress || null,
              source: 'QR_MENU',
            })
          : null;

      const created = await tx.menuOrder.create({
        data: {
          tenantId:        tenant.id,
          orderNumber:     nextOrderNumber,
          tableNumber:     body.tableNumber || null,
          tableId:         matchedTableId,
          tableSessionId:  matchedSessionId,
          clientId:        linkedClient?.id ?? null,
          customerName:    body.customerName || null,
          requiresSharedInventory: onlineSharedNeeds.requiresSharedInventory,
          sharedInventoryDetails: onlineSharedNeeds.requiresSharedInventory
            ? (onlineSharedNeeds.sharedInventoryDetails as any)
            : undefined,
          customerPhone:   body.customerPhone || null,
          deliveryAddress: body.deliveryAddress || null,
          deliveryFee,
          deliveryZone:        body.deliveryZone || null,
          deliveryNotes:       body.deliveryNotes || null,
          shippingCarrier:     body.shippingCarrier || null,
          shippingServiceName: body.shippingServiceName || null,
          paymentMethod:       body.paymentMethod || 'WHATSAPP',
          orderType:       body.orderType,
          status:          'PENDING',
          items:           orderItems as any,
          total,
          notes:           body.notes || null,
          stockDeducted:   true,
          claimToken,
        },
      });

      if (matchedSessionId) {
        await tx.tableOrderItem.createMany({
          data: orderItems.map((it) => ({
            sessionId: matchedSessionId!,
            productId: it.productId,
            name: it.name,
            unitPrice: it.unitPrice,
            quantity: it.quantity,
            notes: it.notes ?? null,
            courseBatch: 1,
            kdsStatus: 'SENT',
            menuOrderId: created.id,
            stockDeducted: true,
            sentAt: new Date(),
          })),
        });
      }

      return created;
    });

    if (matchedSessionId) {
      realtimeBus.publish(tenant.id, 'table:updated', { entityId: matchedTableId ?? undefined });
    }
    realtimeBus.publish(tenant.id, 'kds:updated', { entityId: order.id });
    realtimeBus.publish(tenant.id, 'menu:updated', { entityId: order.id });

    // Notificación automática vía bot de WhatsApp a TODOS los números configurados (fire-and-forget)
    if (tenant.orderNotifyWhatsappEnabled && tenant.orderNotifyWhatsappPhones.length > 0) {
      const modeLabel =
        order.orderType === 'TABLE'
          ? `Mesa ${order.tableNumber || 'S/N'}`
          : order.orderType === 'DELIVERY'
            ? 'Delivery'
            : 'Retiro en local';
      const itemsText = orderItems
        .map((i) => `• ${i.quantity}x ${i.name}${i.notes ? ` (${i.notes})` : ''}`)
        .join('\n');
      const totalFormatted = new Intl.NumberFormat('es-AR', {
        style: 'currency',
        currency: 'ARS',
        maximumFractionDigits: 0,
      }).format(total);
      const baseWeb = (process.env.WEB_URL ?? 'https://pos.crmprisma.com.ar').replace(/\/$/, '');
      const claimUrl = `${baseWeb}/pedido-rapido/${claimToken}`;
      const waMsg =
        `🛎️ *Nuevo Pedido #${order.orderNumber}* — ${tenant.name}\n` +
        `📍 *Modalidad:* ${modeLabel}\n` +
        (order.customerName ? `👤 *Cliente:* ${order.customerName}\n` : '') +
        (order.customerPhone ? `📱 *WhatsApp cliente:* ${order.customerPhone}\n` : '') +
        (order.deliveryAddress ? `🏠 *Dirección:* ${order.deliveryAddress}\n` : '') +
        (order.deliveryZone ? `🗺️ *Zona/Barrio:* ${order.deliveryZone}\n` : '') +
        (order.deliveryNotes ? `📌 *Referencia:* ${order.deliveryNotes}\n` : '') +
        (deliveryFee > 0 ? `🚚 *Envío:* ${new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(deliveryFee)}\n` : '') +
        (order.paymentMethod ? `💳 *Pago:* ${order.paymentMethod === 'MERCADOPAGO' ? 'QR Mercado Pago' : 'A coordinar por WhatsApp'}\n` : '') +
        `\n*Detalle:*\n${itemsText}\n` +
        (order.notes ? `\n📝 *Nota:* ${order.notes}\n` : '') +
        `\n💰 *Total:* ${totalFormatted}\n\n` +
        `✋ *Tomar este pedido (evita duplicados):*\n${claimUrl}`;

      Promise.allSettled(
        tenant.orderNotifyWhatsappPhones.map((phone) => sendWhatsAppMessage(tenant.id, phone, waMsg)),
      ).catch(() => {});
    }

    // Confirmación automática al comprador por WhatsApp para Tienda Online (Comercio / Servicios)
    if (tenant.businessProfile !== 'GASTRONOMY' && order.customerPhone) {
      const custDigits = order.customerPhone.replace(/\D/g, '');
      if (custDigits.length >= 8) {
        const itemsSummary = orderItems.map((i) => `• ${i.quantity}x ${i.name}`).join('\n');
        const totalFmt = new Intl.NumberFormat('es-AR', {
          style: 'currency',
          currency: 'ARS',
          maximumFractionDigits: 0,
        }).format(total);
        const deliveryLine =
          order.orderType === 'DELIVERY'
            ? `🚚 *Envío:* ${order.shippingCarrier ? `${order.shippingCarrier}${order.shippingServiceName ? ` (${order.shippingServiceName})` : ''}` : 'A domicilio'}${order.deliveryAddress ? `\n📍 *Dirección:* ${order.deliveryAddress}` : ''}`
            : `🏪 *Entrega:* Retiro en local`;
        const confirmMsg =
          `✅ *¡Recibimos tu pedido #${order.orderNumber}!* — ${tenant.name}\n\n` +
          `${itemsSummary}\n\n` +
          `${deliveryLine}\n` +
          `💰 *Total:* ${totalFmt}\n\n` +
          `Te vamos a avisar por este WhatsApp cuando estemos armando y despachando tu compra.`;
        sendWhatsAppMessage(tenant.id, custDigits, confirmMsg).catch(() => {});
      }
    }

    // Si el cliente eligió pagar con QR Mercado Pago y el comercio tiene MP conectado, generamos el QR dinámico
    let mpQr: { qrData: string; inStoreOrderId: string; externalReference: string; amount: number; error?: string } | null = null;
    if (body.paymentMethod === 'MERCADOPAGO' && tenant.mpAccessTokenEnc && total > 0) {
      try {
        const creds = await getValidTenantMpCredentials(tenant.id);
        if (!creds) {
          throw new Error('Credenciales de Mercado Pago no disponibles o desconectadas');
        }
        const externalReference = `online-order:${order.id}`;
        const qr = await createMpDynamicQrOrder({
          accessToken: creds.accessToken,
          mpUserId: creds.mpUserId,
          externalPosId: creds.externalPosId,
          externalReference,
          title: `Pedido #${order.orderNumber} — ${tenant.name}`,
          description: orderItems.map((i) => `${i.quantity}x ${i.name}`).join(', ').slice(0, 120),
          amount: total,
        });
        await prisma.paymentTransaction.create({
          data: {
            tenantId: tenant.id,
            amount: total,
            gateway: 'mercadopago_point_qr',
            status: 'pending',
            externalId: externalReference,
            metadata: {
              mode: 'mp_dynamic_qr_online',
              sandbox: false,
              orderId: order.id,
              orderNumber: order.orderNumber,
              inStoreOrderId: qr.inStoreOrderId || null,
              qrData: qr.qrData,
            },
          } as any,
        }).catch(() => {});
        await prisma.menuOrder.update({
          where: { id: order.id },
          data: { mpOrderId: externalReference },
        }).catch(() => {});
        mpQr = { qrData: qr.qrData, inStoreOrderId: qr.inStoreOrderId, externalReference, amount: total };
      } catch (mpErr) {
        console.warn('[Menu public order MP QR]', mpErr);
        mpQr = {
          qrData: '',
          inStoreOrderId: '',
          externalReference: `online-order:${order.id}`,
          amount: total,
          error: mpErr instanceof Error ? mpErr.message : 'No se pudo generar el QR de Mercado Pago. Podés coordinar por WhatsApp.',
        };
      }
    }

    res.status(201).json({ ...order, mpQr });
  } catch (err) {
    if (err instanceof StockValidationError) {
      res.status(400).json({ error: err.message });
      return;
    }
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0]?.message ?? 'Datos inválidos' });
      return;
    }
    console.error('[Menu public order POST]', err);
    res.status(500).json({ error: 'Error al enviar el pedido' });
  }
});

// GET /api/menu/public/:slug/orders/:orderId/mp-status — Consultar estado de pago QR MP del pedido online
router.get('/public/:slug/orders/:orderId/mp-status', async (req: Request, res: Response) => {
  try {
    const tenant = await prisma.tenant.findUnique({
      where: { slug: req.params.slug },
      select: { id: true },
    });
    if (!tenant) {
      res.status(404).json({ error: 'Comercio no encontrado' });
      return;
    }
    const externalReference = `online-order:${req.params.orderId}`;
    const tx = await prisma.paymentTransaction.findFirst({
      where: { tenantId: tenant.id, externalId: externalReference },
      select: { status: true, updatedAt: true },
    });
    if (!tx) {
      res.json({ status: 'PENDING' });
      return;
    }
    res.json({ status: tx.status.toUpperCase(), paidAt: tx.status === 'approved' ? tx.updatedAt : null });
  } catch (err) {
    console.error('[Menu public order MP status]', err);
    res.status(500).json({ error: 'Error consultando estado de pago' });
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// RUTAS PÚBLICAS POR TOKEN — Tomar pedido en 1 toque desde WhatsApp (multi-empleado)
// ═══════════════════════════════════════════════════════════════════════════

// GET /api/menu/public/track/:token — Seguimiento en vivo del pedido para el cliente
router.get('/public/track/:token', publicClaimLimiter, async (req: Request, res: Response) => {
  try {
    const order = await prisma.menuOrder.findUnique({
      where: { claimToken: req.params.token },
      include: { tenant: { select: { name: true, slug: true, phone: true, address: true } } },
    });
    if (!order) {
      res.status(404).json({ error: 'Pedido no encontrado' });
      return;
    }
    res.json({
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      orderType: order.orderType,
      tableNumber: order.tableNumber,
      customerName: order.customerName,
      deliveryAddress: order.deliveryAddress,
      items: order.items,
      total: Number(order.total),
      notes: order.notes,
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
      tenant: order.tenant,
    });
  } catch (err) {
    console.error('[Menu track GET]', err);
    res.status(500).json({ error: 'Error al consultar el estado del pedido' });
  }
});

// GET /api/menu/public/claim/:token — Ver estado y detalle del pedido
router.get('/public/claim/:token', publicClaimLimiter, async (req: Request, res: Response) => {
  try {
    const order = await prisma.menuOrder.findUnique({
      where: { claimToken: req.params.token },
      include: { tenant: { select: { name: true, slug: true } } },
    });
    if (!order) {
      res.status(404).json({ error: 'Pedido no encontrado o enlace vencido' });
      return;
    }
    res.json({
      id: order.id,
      orderNumber: order.orderNumber,
      tableNumber: order.tableNumber,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      deliveryAddress: order.deliveryAddress,
      orderType: order.orderType,
      status: order.status,
      items: order.items,
      total: Number(order.total),
      notes: order.notes,
      claimedByName: order.claimedByName,
      claimedAt: order.claimedAt,
      createdAt: order.createdAt,
      tenantName: order.tenant.name,
    });
  } catch (err) {
    console.error('[Menu claim GET]', err);
    res.status(500).json({ error: 'Error al consultar el pedido' });
  }
});

// POST /api/menu/public/claim/:token — Tomar pedido atómicamente y avisar al resto por WhatsApp
router.post('/public/claim/:token', publicClaimLimiter, async (req: Request, res: Response) => {
  try {
    const { employeeName } = z.object({
      employeeName: z.string().trim().min(2, 'Ingresá tu nombre para tomar el pedido').max(60),
    }).parse(req.body);

    const existing = await prisma.menuOrder.findUnique({
      where: { claimToken: req.params.token },
      include: {
        tenant: {
          select: { id: true, name: true, address: true, businessProfile: true, orderNotifyWhatsappEnabled: true, orderNotifyWhatsappPhones: true },
        },
      },
    });
    if (!existing) {
      res.status(404).json({ error: 'Pedido no encontrado' });
      return;
    }

    // Actualización atómica: solo 1 empleado puede tomar el pedido aunque 2 toquen al mismo tiempo
    const result = await prisma.menuOrder.updateMany({
      where: { id: existing.id, claimedAt: null, status: 'PENDING' },
      data: {
        claimedByName: employeeName,
        claimedAt: new Date(),
        status: 'PREPARING',
      },
    });

    if (result.count === 0) {
      const fresh = await prisma.menuOrder.findUnique({ where: { id: existing.id } });
      res.status(409).json({
        error: fresh?.claimedByName
          ? `Este pedido ya fue tomado por ${fresh.claimedByName}`
          : 'Este pedido ya está en curso o finalizado',
        claimedByName: fresh?.claimedByName ?? null,
        status: fresh?.status ?? existing.status,
      });
      return;
    }

    // Avisar por WhatsApp a TODOS los números configurados que el pedido ya fue tomado
    if (existing.tenant.orderNotifyWhatsappEnabled && existing.tenant.orderNotifyWhatsappPhones.length > 0) {
      const modeLabel =
        existing.orderType === 'TABLE'
          ? `Mesa ${existing.tableNumber || 'S/N'}`
          : existing.orderType === 'DELIVERY'
            ? 'Delivery'
            : 'Retiro';
      const notice =
        `✅ *Pedido #${existing.orderNumber} (${modeLabel}) TOMADO por ${employeeName}*\n` +
        `Ya está en preparación — el resto del equipo no hace falta prepararlo.`;
      Promise.allSettled(
        existing.tenant.orderNotifyWhatsappPhones.map((phone) => sendWhatsAppMessage(existing.tenant.id, phone, notice)),
      ).catch(() => {});
    }

    // Avisar al cliente por WhatsApp que su pedido ya está en preparación
    notifyCustomerOrderStatus(existing.tenant, existing, 'PREPARING');
    realtimeBus.publish(existing.tenant.id, 'kds:updated', { entityId: existing.id });

    res.json({ ok: true, claimedByName: employeeName, status: 'PREPARING' });
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0]?.message ?? 'Nombre inválido' });
      return;
    }
    console.error('[Menu claim POST]', err);
    res.status(500).json({ error: 'Error al tomar el pedido' });
  }
});

// PATCH /api/menu/public/claim/:token/status — Marcar Listo o Entregado desde el celular
router.patch('/public/claim/:token/status', publicClaimLimiter, async (req: Request, res: Response) => {
  try {
    const { status } = z.object({
      status: z.enum(['READY', 'DELIVERED']),
    }).parse(req.body);

    const existing = await prisma.menuOrder.findUnique({
      where: { claimToken: req.params.token },
      include: {
        tenant: {
          select: { id: true, name: true, address: true, businessProfile: true, orderNotifyWhatsappEnabled: true, orderNotifyWhatsappPhones: true },
        },
      },
    });
    if (!existing) {
      res.status(404).json({ error: 'Pedido no encontrado' });
      return;
    }

    const updated = await prisma.menuOrder.update({
      where: { id: existing.id },
      data: { status },
    });

    if (status === 'READY' && existing.tenant.orderNotifyWhatsappEnabled && existing.tenant.orderNotifyWhatsappPhones.length > 0) {
      const readyMsg = `🍽️ *Pedido #${existing.orderNumber} LISTO*${existing.claimedByName ? ` (preparado por ${existing.claimedByName})` : ''} — Listo para entregar.`;
      Promise.allSettled(
        existing.tenant.orderNotifyWhatsappPhones.map((phone) => sendWhatsAppMessage(existing.tenant.id, phone, readyMsg)),
      ).catch(() => {});
    }

    // Avisar al cliente por WhatsApp cuando pasa a Listo o Entregado
    notifyCustomerOrderStatus(existing.tenant, existing, status);
    realtimeBus.publish(existing.tenant.id, 'kds:updated', { entityId: existing.id });

    res.json({ ok: true, status: updated.status });
  } catch (err) {
    console.error('[Menu claim status PATCH]', err);
    res.status(500).json({ error: 'Error al actualizar estado' });
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// RUTAS PRIVADAS — Panel del local / cocina / mostrador
// ═══════════════════════════════════════════════════════════════════════════

// POST /api/menu/public/:slug/my-orders — Consultar pedidos y puntos del cliente con DNI + Teléfono
const myOrdersLookupLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiados intentos. Esperá unos minutos e intentá nuevamente.' },
});

router.post('/public/:slug/my-orders', myOrdersLookupLimiter, async (req: Request, res: Response) => {
  try {
    const parsed = z.object({
      dni: z.string().trim().min(6, 'Ingresá tu DNI').max(20),
      phone: z.string().trim().min(8, 'Ingresá tu teléfono').max(30),
    }).safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0]?.message ?? 'Ingresá DNI y teléfono válidos' });
      return;
    }

    const cleanDni = parsed.data.dni.replace(/\D/g, '');
    const cleanPhone = parsed.data.phone.replace(/\D/g, '');
    if (cleanDni.length < 6 || cleanPhone.length < 8) {
      res.status(400).json({ error: 'Ingresá un DNI y número de teléfono válidos.' });
      return;
    }

    const tenant = await prisma.tenant.findFirst({
      where: { slug: req.params.slug, isActive: true },
      select: {
        id: true,
        loyaltyProgram: { select: { isEnabled: true, pointsLabel: true } },
      },
    });
    if (!tenant) {
      res.status(404).json({ error: 'Tienda no encontrada' });
      return;
    }

    const phoneTail = cleanPhone.slice(-8);
    const candidates = await prisma.client.findMany({
      where: {
        tenantId: tenant.id,
        deletedAt: null,
        document: { not: null },
      },
      select: {
        id: true,
        name: true,
        document: true,
        phone: true,
        phoneNormalized: true,
        pointsBalance: true,
      },
    });

    const matched = candidates.find((c) => {
      const cDni = (c.document ?? '').replace(/\D/g, '');
      const cPhone = (c.phoneNormalized || c.phone || '').replace(/\D/g, '');
      if (!cDni || !cPhone) return false;
      const dniMatches = cDni === cleanDni;
      const phoneMatches = cPhone === cleanPhone || cPhone.endsWith(phoneTail) || cleanPhone.endsWith(cPhone.slice(-8));
      return dniMatches && phoneMatches;
    });

    if (!matched) {
      res.status(404).json({ error: 'No se encontró a nadie con esos datos. Verificá tu DNI y número de teléfono.' });
      return;
    }

    const orders = await prisma.menuOrder.findMany({
      where: { tenantId: tenant.id, clientId: matched.id },
      orderBy: { createdAt: 'desc' },
      take: 30,
      select: {
        id: true,
        orderNumber: true,
        status: true,
        orderType: true,
        deliveryAddress: true,
        deliveryZone: true,
        deliveryFee: true,
        shippingCarrier: true,
        shippingServiceName: true,
        trackingNumber: true,
        paymentMethod: true,
        items: true,
        total: true,
        pointsEarned: true,
        createdAt: true,
      },
    });

    res.json({
      client: {
        id: matched.id,
        name: matched.name,
        document: matched.document,
        phone: matched.phone,
        pointsBalance: matched.pointsBalance ?? 0,
        loyaltyEnabled: Boolean(tenant.loyaltyProgram?.isEnabled),
        pointsLabel: tenant.loyaltyProgram?.pointsLabel || 'Puntos',
      },
      orders,
    });
  } catch (err) {
    console.error('[Public MyOrders POST]', err);
    res.status(500).json({ error: 'Error al consultar tus pedidos' });
  }
});

router.use(authenticate, tenantGuard);

// POST /api/menu/whatsapp-test — Enviar notificación de prueba al/los números configurados
router.post('/whatsapp-test', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { name: true, orderNotifyWhatsappPhones: true },
    });
    if (!tenant || tenant.orderNotifyWhatsappPhones.length === 0) {
      res.status(400).json({ error: 'Configurá al menos un número de WhatsApp primero' });
      return;
    }
    const msg = `✅ *Prueba de Bot de Pedidos* — ${tenant.name}\nLas notificaciones automáticas de nuevos pedidos están activas.`;
    const results = await Promise.all(
      tenant.orderNotifyWhatsappPhones.map(async (phone) => ({
        phone,
        ...(await sendWhatsAppMessage(tenantId, phone, msg)),
      })),
    );
    const failed = results.filter((r) => !r.success);
    if (failed.length === results.length) {
      res.status(400).json({ error: failed[0]?.error || 'WhatsApp no está conectado. Vinculá tu QR primero.' });
      return;
    }
    res.json({ ok: true, sent: results.length - failed.length, total: results.length });
  } catch (err) {
    console.error('[Menu whatsapp-test]', err);
    res.status(500).json({ error: 'Error al enviar mensaje de prueba' });
  }
});

// ── Gestión de Platos / Menú (funciona incluso si contrató SOLO la Carta) ───

const menuItemSchema = z.object({
  name:                   z.string().trim().min(2, 'Nombre requerido'),
  description:            z.string().trim().max(500).optional().nullable(),
  price:                  z.number().nonnegative('Precio inválido'),
  categoryId:             z.string().nullable().optional(),
  extraCategoryIds:       z.array(z.string()).max(12).optional().default([]),
  newCategoryName:        z.string().trim().min(2).max(60).optional(),
  imageUrl:               z.string().max(1_500_000).optional().nullable(),
  menuTags:               z.array(z.string().trim().max(30)).optional().default([]),
  isPromo:                z.boolean().optional().default(false),
  featured:               z.boolean().optional().default(false),
  isActive:               z.boolean().optional().default(true),
  isAvailable:            z.boolean().optional().default(true),
  trackMenuStock:         z.boolean().optional().default(false),
  menuStock:              z.number().int().nullable().optional(),
  menuLowStockThreshold:  z.number().int().min(0).nullable().optional(),
  allowNegativeMenuStock: z.boolean().optional().default(false),
  sellByWeight:           z.boolean().optional().default(false),
  unit:                   z.enum(['u', 'kg', 'g', 'lt', 'm']).optional().default('u'),
  scalePlu:               z.string().trim().max(12).nullable().optional(),
  priceDisplayQty:        z.number().positive().max(100000).nullable().optional(),
  priceDisplayUnit:       z.enum(['u', 'kg', 'g', 'lt', 'ml', 'm', 'cm']).nullable().optional(),
  currency:               z.enum(['ARS', 'USD', 'EUR']).optional().default('ARS'),
  foreignPrice:           z.number().nonnegative().nullable().optional(),
  modifierGroups:         z.any().nullable().optional(),
});

// GET /api/menu/items — Listar categorías y platos del menú
router.get('/items', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const tenantCfg = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { menuSortMode: true },
    });
    const sortMode = tenantCfg?.menuSortMode === 'PRICE_ASC' ? 'PRICE_ASC' : 'CUSTOM';
    const orderBy =
      sortMode === 'PRICE_ASC'
        ? [{ price: 'asc' as const }, { name: 'asc' as const }]
        : [{ menuSortOrder: 'asc' as const }, { name: 'asc' as const }];

    const [categories, items] = await Promise.all([
      prisma.category.findMany({
        where: { tenantId, scope: 'MENU' },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        select: { id: true, name: true, sortOrder: true },
      }),
      prisma.product.findMany({
        where: { tenantId, scope: 'MENU', deletedAt: null },
        orderBy,
        select: {
          id: true, name: true, description: true, imageUrl: true,
          menuTags: true, extraCategoryIds: true, isPromo: true, featured: true, price: true, isActive: true,
          isAvailable: true, menuSortOrder: true, trackMenuStock: true, menuStock: true,
          menuLowStockThreshold: true, allowNegativeMenuStock: true,
          sellByWeight: true, unit: true, scalePlu: true, priceDisplayQty: true, priceDisplayUnit: true, currency: true, foreignPrice: true, modifierGroups: true,
          categoryId: true, category: { select: { id: true, name: true, sortOrder: true } },
        },
      }),
    ]);
    res.json({ categories, items, sortMode });
  } catch (err) {
    console.error('[Menu items GET]', err);
    res.status(500).json({ error: 'Error al cargar el menú' });
  }
});

// PATCH /api/menu/sort-mode — Cambiar modo de orden de la Carta (CUSTOM | PRICE_ASC)
router.patch('/sort-mode', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const { sortMode } = z.object({
      sortMode: z.enum(['CUSTOM', 'PRICE_ASC']),
    }).parse(req.body);

    await prisma.tenant.update({
      where: { id: tenantId },
      data: { menuSortMode: sortMode },
    });
    realtimeBus.publish(tenantId, 'menu:updated');
    res.json({ ok: true, sortMode });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Modo de orden inválido' }); return; }
    console.error('[Menu sort-mode PATCH]', err);
    res.status(500).json({ error: 'Error al actualizar el orden de la carta' });
  }
});

// PATCH /api/menu/items/reorder — Guardar orden personalizado de productos en la Carta
router.patch('/items/reorder', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const { orderedIds } = z.object({
      orderedIds: z.array(z.string().min(1)).min(1),
    }).parse(req.body);

    await prisma.$transaction([
      ...orderedIds.map((id, idx) =>
        prisma.product.updateMany({
          where: { id, tenantId, scope: 'MENU', deletedAt: null },
          data: { menuSortOrder: idx },
        }),
      ),
      prisma.tenant.update({
        where: { id: tenantId },
        data: { menuSortMode: 'CUSTOM' },
      }),
    ]);

    realtimeBus.publish(tenantId, 'menu:updated');
    res.json({ ok: true, sortMode: 'CUSTOM' });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Lista de orden inválida' }); return; }
    console.error('[Menu items reorder PATCH]', err);
    res.status(500).json({ error: 'Error al guardar el orden personalizado' });
  }
});

// PATCH /api/menu/categories/reorder — Guardar orden de categorías en la Carta
router.patch('/categories/reorder', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const { orderedIds } = z.object({
      orderedIds: z.array(z.string().min(1)).min(1).max(200),
    }).parse(req.body);

    await prisma.$transaction(
      orderedIds.map((id, idx) =>
        prisma.category.updateMany({
          where: { id, tenantId, scope: 'MENU' },
          data: { sortOrder: idx },
        }),
      ),
    );

    realtimeBus.publish(tenantId, 'menu:updated');
    res.json({ ok: true });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Lista de categorías inválida' }); return; }
    console.error('[Menu categories reorder PATCH]', err);
    res.status(500).json({ error: 'Error al guardar el orden de categorías' });
  }
});

// DELETE /api/menu/categories/:id — Eliminar categoría de Carta Digital (los platos quedan sin categoría o promueven su categoría adicional)
router.delete('/categories/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const catId = req.params.id;
    const existing = await prisma.category.findFirst({
      where: { id: catId, tenantId, scope: 'MENU' },
      select: { id: true, name: true },
    });
    if (!existing) {
      res.status(404).json({ error: 'Categoría no encontrada' });
      return;
    }

    const tenantRow = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { menuPromoTitle: true },
    });
    const norm = existing.name.trim().toLowerCase();
    const promoNorm = (tenantRow?.menuPromoTitle?.trim() || 'Promociones').toLowerCase();
    if (norm === 'promociones' || norm === 'recomendados' || norm === promoNorm) {
      res.status(400).json({ error: 'La categoría Promociones es del sistema y no se puede eliminar.' });
      return;
    }

    const affectedProducts = await prisma.product.findMany({
      where: {
        tenantId,
        OR: [{ categoryId: catId }, { extraCategoryIds: { has: catId } }],
      },
      select: { id: true, categoryId: true, extraCategoryIds: true },
    });

    const simpleIds: string[] = [];
    const complexUpdates = [];
    for (const p of affectedProducts) {
      const nextExtras = (p.extraCategoryIds ?? []).filter((id) => id !== catId);
      if (p.categoryId === catId && nextExtras.length === 0 && (p.extraCategoryIds ?? []).length === 0) {
        simpleIds.push(p.id);
      } else if (p.categoryId === catId) {
        const [promoted, ...restExtras] = nextExtras;
        complexUpdates.push(
          prisma.product.update({
            where: { id: p.id },
            data: { categoryId: promoted ?? null, extraCategoryIds: restExtras },
          }),
        );
      } else {
        complexUpdates.push(
          prisma.product.update({
            where: { id: p.id },
            data: { extraCategoryIds: nextExtras },
          }),
        );
      }
    }

    await prisma.$transaction([
      ...(simpleIds.length > 0
        ? [prisma.product.updateMany({ where: { id: { in: simpleIds } }, data: { categoryId: null } })]
        : []),
      ...complexUpdates,
      prisma.category.delete({ where: { id: catId } }),
    ]);

    realtimeBus.publish(tenantId, 'menu:updated');
    res.status(204).send();
  } catch (err) {
    console.error('[Menu categories DELETE]', err);
    res.status(500).json({ error: 'Error al eliminar categoría' });
  }
});

// POST /api/menu/items — Crear plato en la Carta (categoría opcional)
router.post('/items', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const data = menuItemSchema.parse(req.body);

    let categoryId: string | null = data.categoryId || null;
    if (data.newCategoryName) {
      const cat = await prisma.category.upsert({
        where: { tenantId_name_scope: { tenantId, name: data.newCategoryName, scope: 'MENU' } },
        update: {},
        create: { tenantId, name: data.newCategoryName, scope: 'MENU' },
      });
      categoryId = cat.id;
    }

    const dishCurrency = (data.currency ?? 'ARS') as SupportedCurrency;
    let resolvedDishPrice = data.price;
    const resolvedDishForeign = dishCurrency !== 'ARS' ? (data.foreignPrice ?? data.price) : null;
    if (dishCurrency !== 'ARS' && resolvedDishForeign !== null) {
      const tRates = await prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { usdRateValue: true, eurRateValue: true, currencyRoundTo: true },
      });
      let usdRate = tRates?.usdRateValue ? Number(tRates.usdRateValue) : null;
      let eurRate = tRates?.eurRateValue ? Number(tRates.eurRateValue) : null;
      if (!usdRate) {
        const synced = await syncTenantCurrencyRates(tenantId, { forceFetch: false, recalculateProducts: false });
        usdRate = synced.usdRate;
        eurRate = synced.eurRate;
      }
      const ars = convertForeignToArs(resolvedDishForeign, dishCurrency, usdRate, eurRate, tRates?.currencyRoundTo ?? 100);
      if (ars !== null) resolvedDishPrice = ars;
    }

    const item = await prisma.product.create({
      data: {
        tenantId,
        categoryId,
        scope:                  'MENU',
        isService:              true,
        name:                   data.name,
        description:            data.description || null,
        imageUrl:               data.imageUrl || null,
        menuTags:               data.menuTags,
        extraCategoryIds:       Array.from(new Set((data.extraCategoryIds ?? []).filter((id) => id && id !== categoryId))),
        isPromo:                data.isPromo,
        featured:               data.featured,
        price:                  resolvedDishPrice,
        stock:                  999,
        isActive:               data.isActive,
        isAvailable:            data.isAvailable,
        trackMenuStock:         data.trackMenuStock,
        menuStock:              data.trackMenuStock ? (data.menuStock ?? 0) : null,
        menuLowStockThreshold:  data.trackMenuStock ? (data.menuLowStockThreshold ?? 5) : null,
        allowNegativeMenuStock: data.allowNegativeMenuStock,
        sellByWeight:           data.sellByWeight ?? false,
        unit:                   data.unit ?? 'u',
        scalePlu:               data.scalePlu || null,
        priceDisplayQty:        data.sellByWeight && data.priceDisplayQty ? data.priceDisplayQty : null,
        priceDisplayUnit:       data.sellByWeight && data.priceDisplayQty && data.priceDisplayUnit ? data.priceDisplayUnit : null,
        currency:               dishCurrency,
        foreignPrice:           resolvedDishForeign,
        ...(data.modifierGroups !== undefined ? { modifierGroups: data.modifierGroups as any } : {}),
      },
      include: { category: { select: { id: true, name: true } } },
    });

    realtimeBus.publish(tenantId, 'menu:updated', { entityId: item.id });
    res.status(201).json(item);
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0]?.message ?? 'Datos inválidos' });
      return;
    }
    console.error('[Menu items POST]', err);
    res.status(500).json({ error: 'Error al crear plato' });
  }
});

// POST /api/menu/items/import — Importación masiva inteligente de platos para Carta Digital QR
router.post('/items/import', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const rowSchema = z.object({
      name: z.string().trim().min(1).max(160),
      price: z.number().nonnegative(),
      currency: z.enum(['ARS', 'USD', 'EUR']).optional(),
      foreignPrice: z.number().nonnegative().nullable().optional(),
      categoryName: z.string().trim().max(80).optional(),
      description: z.string().trim().max(500).optional(),
      menuTags: z.array(z.string().trim().max(30)).max(10).optional(),
      menuStock: z.number().int().min(0).optional(),
    });
    const { rows } = z.object({ rows: z.array(rowSchema).min(1).max(500) }).parse(req.body);

    const catNames = [...new Set(rows.map((r) => r.categoryName?.trim()).filter((c): c is string => Boolean(c)))];
    if (catNames.length > 0) {
      await Promise.all(
        catNames.map((name) =>
          prisma.category.upsert({
            where: { tenantId_name_scope: { tenantId, name, scope: 'MENU' } },
            create: { tenantId, name, scope: 'MENU' },
            update: {},
          }),
        ),
      );
    }
    const cats = catNames.length > 0
      ? await prisma.category.findMany({ where: { tenantId, scope: 'MENU', name: { in: catNames } } })
      : [];
    const catMap = new Map(cats.map((c) => [c.name, c.id]));

    const existingDishes = await prisma.product.findMany({
      where: { tenantId, scope: 'MENU', deletedAt: null },
      select: { id: true, name: true },
    });
    const existingByName = new Map(existingDishes.map((d) => [d.name.trim().toLowerCase(), d.id]));

    const tCurrency = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { multiCurrencyEnabled: true, usdRateValue: true, eurRateValue: true, currencyRoundTo: true },
    });
    let impUsdRate = tCurrency?.usdRateValue ? Number(tCurrency.usdRateValue) : null;
    let impEurRate = tCurrency?.eurRateValue ? Number(tCurrency.eurRateValue) : null;
    if (tCurrency?.multiCurrencyEnabled && rows.some((r) => r.currency && r.currency !== 'ARS') && !impUsdRate) {
      const synced = await syncTenantCurrencyRates(tenantId, { forceFetch: false, recalculateProducts: false });
      impUsdRate = synced.usdRate;
      impEurRate = synced.eurRate;
    }

    let created = 0;
    let updated = 0;
    for (const row of rows) {
      const categoryId = row.categoryName ? (catMap.get(row.categoryName.trim()) ?? null) : null;
      const key = row.name.trim().toLowerCase();
      const existingId = existingByName.get(key);
      const trackStock = row.menuStock !== undefined;
      const rowCurr = (tCurrency?.multiCurrencyEnabled && row.currency ? row.currency : 'ARS') as SupportedCurrency;
      const rowForeign = rowCurr !== 'ARS' ? (row.foreignPrice ?? row.price) : null;
      const rowArsPrice =
        rowCurr !== 'ARS' && rowForeign !== null
          ? (convertForeignToArs(rowForeign, rowCurr, impUsdRate, impEurRate, tCurrency?.currencyRoundTo ?? 100) ?? row.price)
          : row.price;

      if (existingId) {
        await prisma.product.update({
          where: { id: existingId },
          data: {
            price: rowArsPrice,
            currency: rowCurr,
            foreignPrice: rowForeign,
            ...(categoryId !== null ? { categoryId } : {}),
            ...(row.description !== undefined ? { description: row.description } : {}),
            ...(row.menuTags && row.menuTags.length > 0 ? { menuTags: row.menuTags } : {}),
            ...(trackStock ? { trackMenuStock: true, menuStock: row.menuStock } : {}),
            isActive: true,
          },
        });
        updated++;
      } else {
        const createdItem = await prisma.product.create({
          data: {
            tenantId,
            scope: 'MENU',
            name: row.name.trim(),
            price: rowArsPrice,
            currency: rowCurr,
            foreignPrice: rowForeign,
            categoryId,
            description: row.description || null,
            menuTags: row.menuTags ?? [],
            trackMenuStock: trackStock,
            menuStock: trackStock ? row.menuStock! : null,
            menuLowStockThreshold: trackStock ? 5 : null,
            isActive: true,
            isAvailable: true,
            showInMenu: true,
          },
        });
        existingByName.set(key, createdItem.id);
        created++;
      }
    }

    realtimeBus.publish(tenantId, 'menu:updated', { entityId: tenantId });
    res.json({ created, updated });
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0]?.message ?? 'Datos inválidos' });
      return;
    }
    console.error('[Menu items import POST]', err);
    res.status(500).json({ error: 'Error al importar la carta' });
  }
});

// PATCH /api/menu/items/:id — Editar plato / foto / disponibilidad
router.patch('/items/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const existing = await prisma.product.findFirst({ where: { id: req.params.id, tenantId, scope: 'MENU', deletedAt: null } });
    if (!existing) { res.status(404).json({ error: 'Plato no encontrado' }); return; }

    const data = menuItemSchema.partial().parse(req.body);
    let categoryId = data.categoryId;
    if (data.newCategoryName) {
      const cat = await prisma.category.upsert({
        where: { tenantId_name_scope: { tenantId, name: data.newCategoryName, scope: 'MENU' } },
        update: {},
        create: { tenantId, name: data.newCategoryName, scope: 'MENU' },
      });
      categoryId = cat.id;
    }

    const nextTrack = data.trackMenuStock ?? existing.trackMenuStock;
    const nextMenuStock = data.menuStock !== undefined ? data.menuStock : existing.menuStock;
    const nextAllowNeg = data.allowNegativeMenuStock ?? existing.allowNegativeMenuStock;

    // Si recargan stock > 0 a un plato que estaba pausado por agotarse, reactivarlo si no se indicó explícitamente isAvailable
    let resolvedIsAvailable = data.isAvailable;
    if (
      resolvedIsAvailable === undefined &&
      nextTrack &&
      data.menuStock !== undefined &&
      data.menuStock !== null
    ) {
      if (data.menuStock <= 0 && !nextAllowNeg) {
        resolvedIsAvailable = false;
      } else if (data.menuStock > 0 && !existing.isAvailable && (existing.menuStock ?? 0) <= 0) {
        resolvedIsAvailable = true;
      }
    }

    let patchPriceOverride: number | undefined;
    const nextCurrency = (data.currency ?? existing.currency ?? 'ARS') as SupportedCurrency;
    if (data.currency !== undefined || data.foreignPrice !== undefined) {
      if (nextCurrency !== 'ARS') {
        const fPrice = data.foreignPrice ?? (existing.foreignPrice ? Number(existing.foreignPrice) : data.price ?? Number(existing.price));
        const tRates = await prisma.tenant.findUnique({
          where: { id: tenantId },
          select: { usdRateValue: true, eurRateValue: true, currencyRoundTo: true },
        });
        const ars = convertForeignToArs(
          fPrice,
          nextCurrency,
          tRates?.usdRateValue ? Number(tRates.usdRateValue) : null,
          tRates?.eurRateValue ? Number(tRates.eurRateValue) : null,
          tRates?.currencyRoundTo ?? 100,
        );
        if (ars !== null) patchPriceOverride = ars;
      }
    }

    const updated = await prisma.product.update({
      where: { id: existing.id },
      data: {
        ...(data.name !== undefined && { name: data.name }),
        ...(data.description !== undefined && { description: data.description || null }),
        ...(data.imageUrl !== undefined && { imageUrl: data.imageUrl || null }),
        ...(data.menuTags !== undefined && { menuTags: data.menuTags }),
        ...(data.extraCategoryIds !== undefined && {
          extraCategoryIds: Array.from(
            new Set(data.extraCategoryIds.filter((id) => id && id !== (categoryId ?? existing.categoryId))),
          ),
        }),
        ...(data.isPromo !== undefined && { isPromo: data.isPromo }),
        ...(data.featured !== undefined && { featured: data.featured }),
        ...(patchPriceOverride !== undefined ? { price: patchPriceOverride } : data.price !== undefined ? { price: data.price } : {}),
        ...(data.isActive !== undefined && { isActive: data.isActive }),
        ...(resolvedIsAvailable !== undefined && { isAvailable: resolvedIsAvailable }),
        ...(data.trackMenuStock !== undefined && { trackMenuStock: data.trackMenuStock }),
        ...(data.menuStock !== undefined && { menuStock: nextTrack ? nextMenuStock : null }),
        ...(data.menuLowStockThreshold !== undefined && { menuLowStockThreshold: nextTrack ? data.menuLowStockThreshold : null }),
        ...(data.allowNegativeMenuStock !== undefined && { allowNegativeMenuStock: data.allowNegativeMenuStock }),
        ...(data.sellByWeight !== undefined && { sellByWeight: data.sellByWeight }),
        ...(data.unit !== undefined && { unit: data.unit }),
        ...(data.scalePlu !== undefined && { scalePlu: data.scalePlu || null }),
        ...(data.priceDisplayQty !== undefined && { priceDisplayQty: data.priceDisplayQty ?? null }),
        ...(data.priceDisplayUnit !== undefined && { priceDisplayUnit: data.priceDisplayUnit ?? null }),
        ...(data.currency !== undefined && { currency: data.currency }),
        ...(data.foreignPrice !== undefined && { foreignPrice: data.currency === 'ARS' ? null : data.foreignPrice }),
        ...(data.currency === 'ARS' && { foreignPrice: null }),
        ...(data.sellByWeight === false && { priceDisplayQty: null, priceDisplayUnit: null }),
        ...(data.modifierGroups !== undefined && { modifierGroups: data.modifierGroups as any }),
        ...(categoryId !== undefined && { categoryId }),
      },
      include: { category: { select: { id: true, name: true } } },
    });

    realtimeBus.publish(tenantId, 'menu:updated', { entityId: updated.id });
    res.json(updated);
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.errors[0]?.message ?? 'Datos inválidos' });
      return;
    }
    console.error('[Menu items PATCH]', err);
    res.status(500).json({ error: 'Error al actualizar plato' });
  }
});

// DELETE /api/menu/items/:id — Eliminar plato de la Carta
router.delete('/items/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    await prisma.product.updateMany({
      where: { id: req.params.id, tenantId },
      data: { deletedAt: new Date(), isActive: false },
    });
    res.json({ ok: true });
  } catch (err) {
    console.error('[Menu items DELETE]', err);
    res.status(500).json({ error: 'Error al eliminar plato' });
  }
});

// GET /api/menu/orders — Listar pedidos de la Carta Digital
router.get('/orders', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const routeId = typeof req.query.routeId === 'string' && req.query.routeId.trim() ? req.query.routeId.trim() : undefined;
    const weighingStatus = typeof req.query.weighingStatus === 'string' && req.query.weighingStatus.trim() ? req.query.weighingStatus.trim() : undefined;
    const fromRaw = typeof req.query.from === 'string' && req.query.from.trim() ? req.query.from.trim() : undefined;
    const toRaw = typeof req.query.to === 'string' && req.query.to.trim() ? req.query.to.trim() : undefined;

    const where: any = { tenantId };
    if (status && status !== 'ALL') where.status = status;
    if (routeId) where.routeId = routeId;
    if (weighingStatus && weighingStatus !== 'ALL') where.weighingStatus = weighingStatus;
    if (fromRaw || toRaw) {
      where.createdAt = {};
      if (fromRaw) {
        const dFrom = new Date(fromRaw.length === 10 ? `${fromRaw}T00:00:00.000-03:00` : fromRaw);
        if (!isNaN(dFrom.getTime())) where.createdAt.gte = dFrom;
      }
      if (toRaw) {
        const dTo = new Date(toRaw.length === 10 ? `${toRaw}T23:59:59.999-03:00` : toRaw);
        if (!isNaN(dTo.getTime())) where.createdAt.lte = dTo;
      }
    }

    const orders = await prisma.menuOrder.findMany({
      where,
      include: {
        depositBatch: {
          select: {
            id: true,
            batchNumber: true,
            status: true,
            completedSheetName: true,
            completedSheetUploadedBy: true,
            completedSheetUploadedAt: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 250,
    });
    res.json(orders.map((o) => ({
      ...o,
      depositBatch: o.depositBatch
        ? {
            ...o.depositBatch,
            hasCompletedSheet: Boolean(o.depositBatch.completedSheetName),
          }
        : null,
    })));
  } catch (err) {
    console.error('[Menu orders GET]', err);
    res.status(500).json({ error: 'Error al cargar pedidos' });
  }
});

// GET /api/menu/orders/documents-sync — Metadatos livianos de Facturas ARCA y Proformas para sincronizar carpeta local en PC (0 MB en servidor)
router.get('/orders/documents-sync', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const sinceRaw = typeof req.query.since === 'string' ? req.query.since : '';
    const parsedSince = sinceRaw ? new Date(sinceRaw) : null;
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const cutoff = parsedSince && !Number.isNaN(parsedSince.getTime()) && parsedSince > thirtyDaysAgo
      ? parsedSince
      : thirtyDaysAgo;

    const [tenant, afipCfg, confirmedOrders, saleDocs] = await Promise.all([
      prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { name: true, address: true, phone: true },
      }),
      prisma.afipConfig.findUnique({
        where: { tenantId },
        select: { cuit: true, puntoVenta: true },
      }),
      prisma.menuOrder.findMany({
        where: {
          tenantId,
          status: { not: 'CANCELLED' },
          confirmedAt: { gte: cutoff },
        },
        orderBy: { confirmedAt: 'desc' },
        take: 120,
      }),
      prisma.saleDocument.findMany({
        where: {
          tenantId,
          docType: { in: ['AFIP_A', 'AFIP_B', 'AFIP_C', 'CREDIT_NOTE_A', 'CREDIT_NOTE_B', 'CREDIT_NOTE_C'] },
          createdAt: { gte: cutoff },
        },
        include: {
          sale: {
            include: {
              items: { include: { product: { select: { name: true } } } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 120,
      }),
    ]);

    const pmLabel = (pm?: string | null) => {
      switch (pm) {
        case 'CASH': return 'Efectivo';
        case 'CARD': return 'Tarjeta';
        case 'TRANSFER': return 'Transferencia';
        case 'MERCADOPAGO': return 'Mercado Pago';
        case 'CREDIT_ACCOUNT': return 'Cuenta Corriente';
        default: return 'A convenir';
      }
    };

    const proformaDocs = confirmedOrders.map((o) => {
      const rawItems = Array.isArray(o.items) ? (o.items as Array<Record<string, any>>) : [];
      const createdRef = o.confirmedAt ?? o.createdAt;
      return {
        documentId: `proforma-${o.id}`,
        orderId: o.id,
        invoiceType: 'PROFORMA',
        docNumber: `PF-${String(o.orderNumber).padStart(4, '0')}`,
        storeName: tenant?.name ?? 'Comercio',
        storeAddress: tenant?.address ?? null,
        storePhone: tenant?.phone ?? null,
        emitterCuit: afipCfg?.cuit ?? null,
        puntoVenta: afipCfg?.puntoVenta ?? null,
        dateLabel: createdRef.toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }),
        createdAt: createdRef.toISOString(),
        recipientName: o.customerName || 'Consumidor Final',
        recipientDoc: null,
        paymentMethodLabel: pmLabel(o.paymentMethod),
        items: rawItems.map((it) => ({
          name: String(it.name ?? 'Producto'),
          qty: Number(it.actualWeight ?? it.quantity ?? 1),
          unitPrice: Number(it.unitPrice ?? 0),
          subtotal: Number(it.subtotal ?? 0),
        })),
        total: Number(o.total),
        cae: null,
        caeExpiry: null,
        afipQrUrl: null,
      };
    });

    const invoiceDocs = saleDocs.map((d) => {
      const pv = String(afipCfg?.puntoVenta ?? 1).padStart(4, '0');
      const num = String(d.invoiceNumber ?? 0).padStart(8, '0');
      const saleItems = d.sale?.items ?? [];
      return {
        documentId: d.id,
        saleId: d.saleId,
        invoiceType: d.docType,
        docNumber: `${pv}-${num}`,
        storeName: tenant?.name ?? 'Comercio',
        storeAddress: tenant?.address ?? null,
        storePhone: tenant?.phone ?? null,
        emitterCuit: afipCfg?.cuit ?? null,
        puntoVenta: afipCfg?.puntoVenta ?? null,
        dateLabel: d.createdAt.toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }),
        createdAt: d.createdAt.toISOString(),
        recipientName: d.recipientName || d.sale?.recipientName || 'Consumidor Final',
        recipientDoc: d.recipientDoc || d.sale?.recipientDoc || null,
        paymentMethodLabel: pmLabel(d.sale?.paymentMethod),
        items: saleItems.map((it) => ({
          name: it.product?.name ?? 'Producto',
          qty: Number(it.quantity),
          unitPrice: Number(it.unitPrice),
          subtotal: Number(it.subtotal),
        })),
        netAmount: null,
        ivaAmount: null,
        total: Number(d.sale?.total ?? 0),
        cae: d.cae ?? null,
        caeExpiry: d.caeExpiry ? d.caeExpiry.toLocaleDateString('es-AR') : null,
        afipQrUrl: null,
      };
    });

    const documents = [...invoiceDocs, ...proformaDocs].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );

    res.json({ documents });
  } catch (err) {
    console.error('[GET /api/menu/orders/documents-sync]', err);
    res.status(500).json({ error: 'Error al consultar documentos para sincronizar' });
  }
});

// POST /api/menu/orders/:id/confirm-document — Admin confirma pedido para generar Prefactura (sin ARCA) o preparar venta para Factura ARCA
router.post('/orders/:id/confirm-document', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId, role } = req.user!;
    if (role !== 'ADMIN' && role !== 'FRANCHISE_ADMIN') {
      res.status(403).json({ error: 'Solo el administrador puede confirmar y emitir documentos de pedidos' });
      return;
    }

    const parsed = z.object({
      mode: z.enum(['PROFORMA', 'ARCA']).default('PROFORMA'),
    }).parse(req.body);

    const [order, actor, tenant, afipCfg] = await Promise.all([
      prisma.menuOrder.findFirst({ where: { id: req.params.id, tenantId } }),
      prisma.user.findUnique({ where: { id: userId }, select: { name: true } }),
      prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true, address: true, phone: true } }),
      prisma.afipConfig.findUnique({ where: { tenantId }, select: { cuit: true, puntoVenta: true } }),
    ]);
    if (!order) { res.status(404).json({ error: 'Pedido no encontrado' }); return; }
    if (order.status === 'CANCELLED') { res.status(400).json({ error: 'No se puede confirmar un pedido cancelado' }); return; }

    const now = new Date();
    const actorName = actor?.name ?? 'Administrador';
    const rawItems = Array.isArray(order.items) ? (order.items as Array<Record<string, any>>) : [];
    const prevHistory = Array.isArray(order.auditHistory) ? (order.auditHistory as Array<Record<string, any>>) : [];

    let saleId = order.saleId;
    if (parsed.mode === 'ARCA' && !saleId) {
      const validItems = rawItems.filter((it) => typeof it.productId === 'string' && it.productId.length > 0);
      const salePm: 'CASH' | 'CARD' | 'TRANSFER' =
        order.paymentMethod === 'CARD'
          ? 'CARD'
          : order.paymentMethod === 'TRANSFER' || order.paymentMethod === 'MERCADOPAGO'
            ? 'TRANSFER'
            : 'CASH';
      const createdSale = await prisma.sale.create({
        data: {
          tenantId,
          userId,
          clientId: order.clientId || null,
          recipientName: order.customerName || 'Consumidor Final',
          paymentMethod: salePm,
          total: Number(order.total),
          notes: `Pedido #${String(order.orderNumber).padStart(3, '0')}${order.notes ? ` · ${order.notes}` : ''}`,
          ...(validItems.length > 0
            ? {
                items: {
                  create: validItems.map((it) => ({
                    productId: String(it.productId),
                    quantity: Number(it.actualWeight ?? it.quantity ?? 1),
                    unitPrice: Number(it.unitPrice ?? 0),
                    subtotal: Number(it.subtotal ?? 0),
                  })),
                },
              }
            : {}),
        },
        select: { id: true },
      });
      saleId = createdSale.id;
    }

    const nextStatus =
      order.status === 'PENDING' || order.status === 'PREPARING' ? 'READY' : order.status;

    const updatedOrder = await prisma.menuOrder.update({
      where: { id: order.id },
      data: {
        status: nextStatus,
        weighingStatus: 'CONFIRMED',
        confirmedAt: order.confirmedAt ?? now,
        confirmedByName: order.confirmedByName ?? actorName,
        ...(saleId ? { saleId } : {}),
        auditHistory: [
          ...prevHistory,
          {
            at: now.toISOString(),
            action: parsed.mode === 'ARCA' ? 'ARCA_CONFIRMED' : 'PROFORMA_ISSUED',
            actor: actorName,
            detail: parsed.mode === 'ARCA'
              ? 'Pedido confirmado para Facturación ARCA'
              : `Prefactura PF-${String(order.orderNumber).padStart(4, '0')} generada`,
          },
        ] as any,
      },
    });

    let recipientDoc: string | null = null;
    if (order.clientId) {
      const cli = await prisma.client.findFirst({
        where: { id: order.clientId, tenantId },
        select: { document: true },
      });
      recipientDoc = cli?.document ?? null;
    }

    realtimeBus.publish(tenantId, 'kds:updated', { entityId: order.id, actorId: userId });

    const proformaDoc = {
      documentId: `proforma-${order.id}`,
      orderId: order.id,
      invoiceType: 'PROFORMA',
      docNumber: `PF-${String(order.orderNumber).padStart(4, '0')}`,
      storeName: tenant?.name ?? 'Comercio',
      storeAddress: tenant?.address ?? null,
      storePhone: tenant?.phone ?? null,
      emitterCuit: afipCfg?.cuit ?? null,
      puntoVenta: afipCfg?.puntoVenta ?? null,
      dateLabel: now.toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }),
      createdAt: now.toISOString(),
      recipientName: order.customerName || 'Consumidor Final',
      recipientDoc,
      paymentMethodLabel: order.paymentMethod || 'A convenir',
      items: rawItems.map((it) => ({
        name: String(it.name ?? 'Producto'),
        qty: Number(it.actualWeight ?? it.quantity ?? 1),
        unitPrice: Number(it.unitPrice ?? 0),
        subtotal: Number(it.subtotal ?? 0),
      })),
      total: Number(updatedOrder.total),
      cae: null,
      caeExpiry: null,
      afipQrUrl: null,
    };

    res.json({
      mode: parsed.mode,
      saleId,
      recipientName: order.customerName || 'Consumidor Final',
      recipientDoc,
      document: proformaDoc,
    });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error('[POST /api/menu/orders/:id/confirm-document]', err);
    res.status(500).json({ error: 'No se pudo confirmar el documento del pedido' });
  }
});

// PATCH /api/menu/orders/:id/status — Cambiar estado del pedido
router.patch('/orders/:id/status', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const { status, cancelReason } = z.object({
      status: z.enum(['PENDING', 'PREPARING', 'READY', 'DELIVERED', 'CANCELLED']),
      cancelReason: z.string().trim().max(240).optional().nullable(),
    }).parse(req.body);

    const existing = await prisma.menuOrder.findFirst({
      where: { id: req.params.id, tenantId },
      include: { tenant: { select: { id: true, name: true, address: true, businessProfile: true } } },
    });
    if (!existing) { res.status(404).json({ error: 'Pedido no encontrado' }); return; }

    // Bloquear reapertura de un pedido ya cancelado
    if (existing.status === 'CANCELLED' && status !== 'CANCELLED') {
      res.status(409).json({ error: 'Un pedido cancelado no puede reabrirse. Creá un pedido nuevo.' });
      return;
    }
    // Solo Admin puede cancelar un pedido
    if (status === 'CANCELLED' && req.user?.role !== 'ADMIN' && req.user?.role !== 'FRANCHISE_ADMIN') {
      res.status(403).json({ error: 'Solo el administrador puede cancelar pedidos.' });
      return;
    }
    // Si tiene venta facturada en ARCA, impedir cancelación directa sin Nota de Crédito
    if (status === 'CANCELLED' && existing.saleId) {
      const linkedSaleCheck = await prisma.sale.findFirst({
        where: { id: existing.saleId, tenantId, deletedAt: null },
        select: { cae: true, invoiceStatus: true },
      });
      if (linkedSaleCheck?.cae || linkedSaleCheck?.invoiceStatus === 'ISSUED') {
        res.status(409).json({
          error: 'Este pedido ya tiene una Factura ARCA emitida. Emití primero una Nota de Crédito desde Facturación.',
        });
        return;
      }
    }

    let cancelledByName: string | undefined;
    if (status === 'CANCELLED') {
      const actor = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
      cancelledByName = actor?.name || 'Operador';
    }

    const txResult = await prisma.$transaction(async (tx) => {
      let saleCancelled = false;
      let affectedCashRegisterId: string | null = null;

      if (status === 'CANCELLED' && existing.status !== 'CANCELLED') {
        // Si el pedido ya tenía una venta cobrada asociada, anularla (soft-delete) para que no quede viva en Caja/Ventas
        if (existing.saleId) {
          const linkedSale = await tx.sale.findFirst({
            where: { id: existing.saleId, tenantId, deletedAt: null },
            select: { id: true, cashRegisterId: true, notes: true },
          });
          if (linkedSale) {
            affectedCashRegisterId = linkedSale.cashRegisterId;
            await tx.sale.update({
              where: { id: linkedSale.id },
              data: {
                deletedAt: new Date(),
                notes: `${linkedSale.notes ? `${linkedSale.notes} · ` : ''}Anulada por cancelación de Pedido #${existing.orderNumber}${cancelReason?.trim() ? ` (${cancelReason.trim()})` : ''}`.slice(0, 480),
              },
            });
            // Revertir cargos en Cuenta Corriente asociados a esta venta
            const creditCharges = await tx.creditMovement.findMany({
              where: { saleId: linkedSale.id, type: 'CHARGE' },
              select: { creditAccountId: true, amount: true },
            });
            for (const ch of creditCharges) {
              await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`credit_acc:${ch.creditAccountId}`}))`;
              await tx.creditAccount.update({
                where: { id: ch.creditAccountId },
                data: { balance: { decrement: ch.amount } },
              });
              await tx.creditMovement.create({
                data: {
                  creditAccountId: ch.creditAccountId,
                  type: 'PAYMENT',
                  amount: ch.amount,
                  saleId: linkedSale.id,
                  description: `Reversión por cancelación de Pedido #${existing.orderNumber}`,
                } as any,
              });
            }
            saleCancelled = true;
          }
        }

        // Reponer stock (y stockWeightKg en piezas pesadas) atómicamente si el pedido ya había descontado stock
        if (existing.stockDeducted) {
          const orderItems = (existing.items as Array<{ productId?: string; quantity?: number; pieceCount?: number | null; stockDeductionQty?: number | null; actualWeight?: number | null; sellByPieceVariableWeight?: boolean }>) || [];
          await restoreProductStockTx(
            tx,
            tenantId,
            orderItems
              .filter((it) => typeof it.productId === 'string' && it.productId.length > 0)
              .map((it) => ({
                productId: String(it.productId),
                quantity: Number(it.stockDeductionQty ?? it.pieceCount ?? it.quantity ?? 0),
              })),
          );
          for (const it of orderItems) {
            if (it.productId && it.sellByPieceVariableWeight && it.actualWeight != null && Number(it.actualWeight) > 0) {
              await tx.product.updateMany({
                where: { id: String(it.productId), tenantId, stockWeightKg: { not: null } },
                data: { stockWeightKg: { increment: Math.round(Number(it.actualWeight) * 1000) / 1000 } },
              });
            }
          }
        }
      }

      let shouldDetachBatch = false;
      let shouldCancelBatch = false;
      if (status === 'CANCELLED' && existing.depositBatchId) {
        const remainingActive = await tx.menuOrder.count({
          where: {
            tenantId,
            depositBatchId: existing.depositBatchId,
            id: { not: existing.id },
            status: { not: 'CANCELLED' },
          },
        });
        if (remainingActive === 0) {
          shouldCancelBatch = true;
        } else {
          shouldDetachBatch = true;
        }
      }

      const updatedRow = await tx.menuOrder.update({
        where: { id: existing.id },
        data: {
          status,
          ...(status === 'CANCELLED' && existing.stockDeducted ? { stockDeducted: false } : {}),
          ...(shouldDetachBatch ? { depositBatchId: null } : {}),
          ...(status === 'CANCELLED'
            ? {
                cancelledByName,
                cancelReason: cancelReason?.trim() || null,
                cancelledAt: new Date(),
              }
            : {}),
        },
      });

      if (status === 'DELIVERED') {
        await awardLoyaltyForMenuOrderTx(tx, { tenantId, menuOrderId: existing.id, createdById: userId });
        if (existing.depositBatchId) {
          const siblings = await tx.menuOrder.findMany({
            where: { tenantId, depositBatchId: existing.depositBatchId, status: { not: 'CANCELLED' } },
            select: { id: true, status: true, saleId: true },
          });
          if (siblings.length > 0 && siblings.every((s) => (s.id === existing.id ? true : s.status === 'DELIVERED') && Boolean(s.saleId))) {
            await tx.depositBatch.updateMany({
              where: { id: existing.depositBatchId, tenantId, status: { not: 'CLOSED' } },
              data: { status: 'CLOSED', closedAt: new Date(), closedByName: 'Cierre automático' },
            });
          }
        }
      } else if (status === 'CANCELLED') {
        await tx.deliveryRouteStop.deleteMany({
          where: { tenantId, orderId: existing.id },
        });
        if (shouldCancelBatch && existing.depositBatchId) {
          await tx.depositBatch.updateMany({
            where: { id: existing.depositBatchId, tenantId, status: { not: 'CANCELLED' } },
            data: {
              status: 'CANCELLED',
              closedAt: new Date(),
              closedByName: cancelledByName ?? 'Administrador',
            },
          });
        }
        await reverseLoyaltyForMenuOrderTx(tx, {
          tenantId,
          menuOrderId: existing.id,
          createdById: userId,
          reason: cancelReason?.trim() || undefined,
        });
      }

      return { updatedRow, saleCancelled, affectedCashRegisterId };
    });

    const updated = txResult.updatedRow;

    let whatsappNotification: { attempted: boolean; sent: boolean; error?: string } = { attempted: false, sent: false };
    if (existing.status !== status) {
      whatsappNotification = await Promise.race([
        notifyCustomerOrderStatus(existing.tenant, existing, status),
        new Promise<{ attempted: boolean; sent: boolean; error?: string }>((resolve) =>
          setTimeout(() => resolve({ attempted: true, sent: false, error: 'Tiempo de espera agotado enviando WhatsApp' }), 6500),
        ),
      ]);
    }
    realtimeBus.publish(tenantId, 'kds:updated', {
      entityId: updated.id,
      actorId: userId,
    });
    if (status === 'CANCELLED') {
      realtimeBus.publish(tenantId, 'menu:updated', { entityId: updated.id, actorId: userId });
      if (txResult.saleCancelled && existing.saleId) {
        realtimeBus.publish(tenantId, 'sale:created', { entityId: existing.saleId, actorId: userId });
        if (txResult.affectedCashRegisterId) {
          realtimeBus.publish(tenantId, 'cash:updated', { entityId: txResult.affectedCashRegisterId, actorId: userId });
        }
      }
    }
    res.json({ ...updated, saleCancelled: txResult.saleCancelled, whatsappNotification });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Estado inválido' }); return; }
    console.error('[Menu status PATCH]', err);
    res.status(500).json({ error: 'Error al actualizar pedido' });
  }
});

// PATCH /api/menu/orders/:id — Modificar cantidades/ítems y notas de un pedido activo
router.patch('/orders/:id', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId, role } = req.user!;
    if (role !== 'ADMIN' && role !== 'FRANCHISE_ADMIN') {
      res.status(403).json({ error: 'Solo el administrador puede modificar un pedido.' });
      return;
    }
    const existing = await prisma.menuOrder.findFirst({
      where: { id: req.params.id, tenantId },
    });
    if (!existing) { res.status(404).json({ error: 'Pedido no encontrado' }); return; }
    if (existing.status === 'CANCELLED') {
      res.status(409).json({ error: 'Este pedido ya fue cancelado y no se puede modificar' });
      return;
    }
    if (existing.saleId || existing.status === 'DELIVERED') {
      res.status(409).json({ error: 'Este pedido ya fue cobrado o entregado y no se puede modificar' });
      return;
    }
    if (existing.weighingStatus === 'CONFIRMED' || existing.weighingStatus === 'DISPATCHED') {
      res.status(409).json({ error: 'Este pedido ya fue confirmado/despachado en Depósito y no se puede modificar' });
      return;
    }

    const body = z.object({
      notes: z.string().trim().max(400).optional().nullable(),
      items: z.array(z.object({
        productId: z.string().optional().nullable(),
        name: z.string().trim().min(1),
        quantity: z.number().positive(),
        unitPrice: z.number().nonnegative(),
        unit: z.string().optional(),
        sellByWeight: z.boolean().optional(),
        sellByPieceVariableWeight: z.boolean().optional(),
        pieceCount: z.number().nullable().optional(),
        estimatedWeight: z.number().nullable().optional(),
        actualWeight: z.number().nullable().optional(),
        storageLocation: z.string().nullable().optional(),
      })).min(1),
    }).parse(req.body);

    const actor = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
    const nextItems = body.items.map((it) => {
      const effectiveQty = it.actualWeight != null && it.actualWeight > 0
        ? it.actualWeight
        : (it.sellByPieceVariableWeight && it.estimatedWeight != null && it.estimatedWeight > 0 ? it.estimatedWeight : it.quantity);
      return {
        ...it,
        subtotal: Math.round(effectiveQty * it.unitPrice * 100) / 100,
      };
    });
    const itemsSum = nextItems.reduce((acc, it) => acc + it.subtotal, 0);
    const deliveryFee = Number(existing.deliveryFee ?? 0);
    const nextTotal = Math.round((itemsSum + deliveryFee) * 100) / 100;
    if (!(nextTotal > 0)) {
      res.status(400).json({ error: 'El total del pedido modificado debe ser mayor a $0' });
      return;
    }
    const prevAudit = Array.isArray(existing.auditHistory) ? (existing.auditHistory as Array<Record<string, unknown>>) : [];

    const updated = await prisma.$transaction(async (tx) => {
      if (existing.stockDeducted) {
        const oldItems = (existing.items as Array<{ productId?: string; quantity?: number; pieceCount?: number | null; stockDeductionQty?: number | null }>) || [];
        await restoreProductStockTx(
          tx,
          tenantId,
          oldItems
            .filter((it) => typeof it.productId === 'string' && it.productId.length > 0)
            .map((it) => ({
              productId: String(it.productId),
              quantity: Number(it.stockDeductionQty ?? it.pieceCount ?? it.quantity ?? 0),
            })),
        );
        await deductProductStockTx(
          tx,
          tenantId,
          nextItems
            .filter((it) => typeof it.productId === 'string' && it.productId.length > 0)
            .map((it) => ({
              productId: String(it.productId),
              quantity: Number(it.pieceCount ?? it.quantity ?? 0),
            })),
        );
      }

      const row = await tx.menuOrder.update({
        where: { id: existing.id },
        data: {
          items: nextItems,
          total: nextTotal,
          ...(body.notes !== undefined ? { notes: body.notes || null } : {}),
          auditHistory: [
            ...prevAudit,
            {
              at: new Date().toISOString(),
              action: 'MODIFIED',
              actor: actor?.name ?? 'Operador',
              detail: `Pedido modificado (${nextItems.length} ítem/s · Total $${nextTotal})`,
            },
          ] as any,
        },
      });
      await tx.deliveryRouteStop.updateMany({
        where: { tenantId, orderId: existing.id, status: { not: 'COMPLETED' } },
        data: { amountToCollect: nextTotal },
      });
      return row;
    });

    realtimeBus.publish(tenantId, 'kds:updated', { entityId: updated.id, actorId: userId });
    res.json({ ...updated, total: Number(updated.total) });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos de pedido inválidos' }); return; }
    console.error('[Menu order PATCH]', err);
    res.status(500).json({ error: 'Error al modificar pedido' });
  }
});

// PATCH /api/menu/orders/:id/shipping — Guardar correo y código de seguimiento del envío
router.patch('/orders/:id/shipping', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const body = z.object({
      shippingCarrier: z.string().trim().max(60).nullable().optional(),
      trackingNumber: z.string().trim().max(120).nullable().optional(),
    }).parse(req.body);

    const existing = await prisma.menuOrder.findFirst({
      where: { id: req.params.id, tenantId },
      include: { tenant: { select: { id: true, name: true } } },
    });
    if (!existing) { res.status(404).json({ error: 'Pedido no encontrado' }); return; }

    const nextCarrier = body.shippingCarrier?.trim() || null;
    const nextTracking = body.trackingNumber?.trim() || null;
    const trackingChanged = Boolean(nextTracking && nextTracking !== existing.trackingNumber);

    const updated = await prisma.menuOrder.update({
      where: { id: existing.id },
      data: {
        shippingCarrier: nextCarrier,
        trackingNumber: nextTracking,
      },
    });
    realtimeBus.publish(tenantId, 'kds:updated', { entityId: updated.id });

    // Si se cargó o actualizó un código de seguimiento, avisar automáticamente por WhatsApp al cliente
    let whatsappNotification: { attempted: boolean; sent: boolean; error?: string } = { attempted: false, sent: false };
    const digits = (existing.customerPhone ?? '').replace(/\D/g, '');
    if (trackingChanged && digits.length >= 8) {
      const trackUrl = buildCarrierTrackUrl(nextCarrier, nextTracking);
      const msg =
        `📦 *Código de seguimiento de tu pedido #${existing.orderNumber}* — ${existing.tenant.name}` +
        (nextCarrier ? `\n📮 Correo: ${nextCarrier}` : '') +
        `\n🔎 Código: ${nextTracking}` +
        (trackUrl ? `\n🔗 Seguilo acá: ${trackUrl}` : '') +
        (existing.deliveryAddress ? `\n📍 Destino: ${existing.deliveryAddress}` : '');

      whatsappNotification = await Promise.race([
        sendWhatsAppMessage(tenantId, digits, msg)
          .then((r) => (r.success ? { attempted: true, sent: true } : { attempted: true, sent: false, error: r.error }))
          .catch((e) => ({ attempted: true, sent: false, error: e instanceof Error ? e.message : 'Error de envío' })),
        new Promise<{ attempted: boolean; sent: boolean; error?: string }>((resolve) =>
          setTimeout(() => resolve({ attempted: true, sent: false, error: 'Tiempo de espera agotado enviando WhatsApp' }), 6500),
        ),
      ]);
    }

    res.json({ ...updated, whatsappNotification });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos de seguimiento inválidos' }); return; }
    console.error('[Menu shipping PATCH]', err);
    res.status(500).json({ error: 'Error al guardar el seguimiento' });
  }
});

// PATCH /api/menu/orders/:id/ticket-meta — Sincronizar impresiones y guardado PDF entre puestos
router.patch('/orders/:id/ticket-meta', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const body = z.object({
      printed: z.boolean().optional(),
      pdfSaved: z.boolean().optional(),
      pdfFileName: z.string().trim().max(200).optional().nullable(),
    }).parse(req.body);

    const existing = await prisma.menuOrder.findFirst({
      where: { id: req.params.id, tenantId },
      select: { id: true },
    });
    if (!existing) { res.status(404).json({ error: 'Pedido no encontrado' }); return; }

    const updated = await prisma.menuOrder.update({
      where: { id: existing.id },
      data: {
        ...(body.printed ? { ticketPrintCount: { increment: 1 }, ticketPrintedAt: new Date() } : {}),
        ...(body.pdfSaved !== undefined ? { ticketPdfSaved: body.pdfSaved } : {}),
        ...(body.pdfFileName !== undefined ? { ticketPdfFileName: body.pdfFileName } : {}),
      },
    });

    realtimeBus.publish(tenantId, 'kds:updated', { entityId: updated.id });
    res.json(updated);
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error('[Menu ticket-meta PATCH]', err);
    res.status(500).json({ error: 'Error al actualizar estado de ticket' });
  }
});

// POST /api/menu/orders/:id/collect — Admin cobra un pedido desde Pedidos (Pago completo, Pago parcial + Cta. Cte. o Cuenta Corriente total)
router.post('/orders/:id/collect', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId, role } = req.user!;
    if (role !== 'ADMIN' && role !== 'FRANCHISE_ADMIN') {
      res.status(403).json({ error: 'Solo el administrador puede registrar cobros de pedidos' });
      return;
    }

    const parsed = z.object({
      payments: z.array(z.object({
        method: z.enum(['CASH', 'CARD', 'TRANSFER', 'CREDIT_ACCOUNT']),
        amount: z.number().positive('El monto debe ser mayor a 0'),
        reference: z.string().trim().max(120).optional().nullable(),
      })).min(1).max(4),
      notes: z.string().trim().max(300).optional().nullable(),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0]?.message ?? 'Datos de cobro inválidos' });
      return;
    }

    const { payments, notes } = parsed.data;
    const [order, tenant] = await Promise.all([
      prisma.menuOrder.findFirst({ where: { id: req.params.id, tenantId } }),
      prisma.tenant.findUnique({ where: { id: tenantId }, select: { disabledPaymentMethods: true } }),
    ]);
    if (!order) { res.status(404).json({ error: 'Pedido no encontrado' }); return; }
    if (order.status === 'CANCELLED') { res.status(400).json({ error: 'No se puede cobrar un pedido cancelado' }); return; }
    if (order.saleId) { res.status(400).json({ error: 'Este pedido ya fue cobrado' }); return; }

    const disabledSet = new Set(tenant?.disabledPaymentMethods ?? []);
    for (const p of payments) {
      if (disabledSet.has(p.method)) {
        res.status(400).json({ error: `El medio de pago "${p.method}" está desactivado en Configuración` });
        return;
      }
    }

    const total = Math.round(Number(order.total) * 100) / 100;
    const sumPayments = Math.round(payments.reduce((acc, p) => acc + p.amount, 0) * 100) / 100;
    if (total > 0 && Math.abs(sumPayments - total) > 0.05) {
      res.status(400).json({ error: `La suma de los pagos ($${sumPayments}) debe coincidir con el total ($${total})` });
      return;
    }

    const hasCredit = payments.some((p) => p.method === 'CREDIT_ACCOUNT');
    if (hasCredit && !order.clientId) {
      res.status(400).json({ error: 'Para enviar a Cuenta Corriente el pedido debe tener un cliente vinculado' });
      return;
    }

    const rawItems = Array.isArray(order.items) ? (order.items as Array<Record<string, any>>) : [];
    const candidateItems = rawItems.filter((it) => typeof it.productId === 'string' && it.productId.length > 0);
    const existingProducts = candidateItems.length > 0
      ? await prisma.product.findMany({
          where: { id: { in: Array.from(new Set(candidateItems.map((it) => String(it.productId)))) }, tenantId },
          select: { id: true },
        })
      : [];
    const existingProdIds = new Set(existingProducts.map((p) => p.id));
    const validItems = candidateItems.filter((it) => existingProdIds.has(String(it.productId)));
    const primaryDirect = payments.find((p) => p.method !== 'CREDIT_ACCOUNT');
    const salePm: 'CASH' | 'CARD' | 'TRANSFER' =
      primaryDirect?.method === 'CARD'
        ? 'CARD'
        : primaryDirect?.method === 'TRANSFER'
          ? 'TRANSFER'
          : 'CASH';

    const sale = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`order_collect:${tenantId}:${order.id}`}))`;
      const freshOrder = await tx.menuOrder.findFirst({
        where: { id: order.id, tenantId },
        select: { id: true, saleId: true, status: true },
      });
      if (!freshOrder || freshOrder.status === 'CANCELLED') {
        throw new Error('ORDER_CANCELLED');
      }
      if (freshOrder.saleId) {
        throw new Error('ORDER_ALREADY_COLLECTED');
      }

      const createdSale = await tx.sale.create({
        data: {
          tenantId,
          userId,
          clientId: order.clientId || null,
          recipientName: order.customerName || 'Consumidor Final',
          total: sumPayments,
          discount: 0,
          paymentMethod: salePm,
          notes: `Pedido #${String(order.orderNumber).padStart(3, '0')}${order.customerName ? ` · ${order.customerName}` : ''}${notes ? ` · ${notes}` : ''}`,
          ...(validItems.length > 0
            ? {
                items: {
                  create: validItems.map((it) => {
                    const rawQty = Number(it.actualWeight ?? it.quantity ?? 1);
                    const safeRaw = Number.isFinite(rawQty) && rawQty > 0 ? rawQty : 1;
                    const isDecimal = it.actualWeight != null || !Number.isInteger(safeRaw);
                    return {
                      productId: String(it.productId),
                      quantity: Math.max(1, Math.round(safeRaw)),
                      ...(isDecimal ? { weightQuantity: Math.round(safeRaw * 1000) / 1000 } : {}),
                      unitPrice: Number(it.unitPrice ?? 0),
                      subtotal: Number(it.subtotal ?? 0),
                    };
                  }),
                },
              }
            : {}),
          payments: {
            create: payments.map((p) => ({
              tenantId,
              method: p.method,
              amount: p.amount,
              reference: p.reference ?? null,
            })),
          },
        },
      });

      if (!order.stockDeducted && validItems.length > 0) {
        await deductProductStockTx(
          tx,
          tenantId,
          validItems.map((it) => ({
            productId: String(it.productId),
            quantity: Number(it.stockDeductionQty ?? it.pieceCount ?? it.quantity ?? 1),
          })),
          { allowNegativeForOffline: true },
        );
      }

      // Registrar deuda en Cuenta Corriente (total o saldo restante de pago parcial)
      const creditTotal = Math.round(
        payments.filter((p) => p.method === 'CREDIT_ACCOUNT').reduce((acc, p) => acc + p.amount, 0) * 100,
      ) / 100;
      if (creditTotal > 0 && order.clientId) {
        const account = await tx.creditAccount.upsert({
          where: { clientId: order.clientId },
          update: { balance: { increment: creditTotal } },
          create: { tenantId, clientId: order.clientId, balance: creditTotal },
        });
        await tx.creditMovement.create({
          data: {
            creditAccountId: account.id,
            type: 'CHARGE',
            amount: creditTotal,
            saleId: createdSale.id,
            description: `Pedido #${String(order.orderNumber).padStart(3, '0')}${notes ? ` · ${notes}` : ''}`,
          } as any,
        });
      }

      // Vincular venta al pedido sin alterar su estado de entrega (si ya estaba DELIVERED pasa a Finalizado automáticamente)
      await tx.menuOrder.update({
        where: { id: order.id },
        data: {
          saleId: createdSale.id,
          stockDeducted: true,
          paymentMethod: hasCredit && !primaryDirect ? 'CREDIT_ACCOUNT' : salePm,
        },
      });

      if (order.depositBatchId && order.status === 'DELIVERED') {
        const siblings = await tx.menuOrder.findMany({
          where: { tenantId, depositBatchId: order.depositBatchId, status: { not: 'CANCELLED' } },
          select: { id: true, status: true, saleId: true },
        });
        if (siblings.length > 0 && siblings.every((s) => s.status === 'DELIVERED' && (s.id === order.id ? true : Boolean(s.saleId)))) {
          await tx.depositBatch.updateMany({
            where: { id: order.depositBatchId, tenantId, status: { not: 'CLOSED' } },
            data: { status: 'CLOSED', closedAt: new Date(), closedByName: 'Cierre automático' },
          });
        }
      }

      return createdSale;
    });

    realtimeBus.publish(tenantId, 'kds:updated', { entityId: order.id, actorId: userId });
    res.status(201).json({ sale: { ...sale, total: Number(sale.total) } });
  } catch (err) {
    if (err instanceof Error && err.message === 'ORDER_ALREADY_COLLECTED') {
      res.status(409).json({ error: 'Este pedido ya fue cobrado concurrentemente' });
      return;
    }
    if (err instanceof Error && err.message === 'ORDER_CANCELLED') {
      res.status(409).json({ error: 'No se puede cobrar un pedido cancelado' });
      return;
    }
    console.error('[POST /api/menu/orders/:id/collect]', err);
    res.status(500).json({ error: 'No se pudo registrar el cobro del pedido' });
  }
});

// DELETE /api/menu/orders/:id — Eliminar un pedido finalizado/cancelado (solo Admin)
router.delete('/orders/:id', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId, role } = req.user!;
    if (role !== 'ADMIN' && role !== 'FRANCHISE_ADMIN') {
      res.status(403).json({ error: 'Solo los administradores pueden eliminar pedidos.' });
      return;
    }
    const order = await prisma.menuOrder.findFirst({
      where: { id: req.params.id, tenantId },
      select: { id: true, orderNumber: true, status: true, saleId: true },
    });
    if (!order) { res.status(404).json({ error: 'Pedido no encontrado' }); return; }
    const isDeletable = order.status === 'CANCELLED' || (order.status === 'DELIVERED' && Boolean(order.saleId));
    if (!isDeletable) {
      res.status(409).json({
        error: 'Solo se pueden eliminar pedidos cancelados o finalizados (entregados y cobrados). Cancelá el pedido primero.',
      });
      return;
    }

    await prisma.$transaction(async (tx) => {
      await tx.deliveryRouteStop.deleteMany({
        where: { tenantId, orderId: order.id },
      });
      await tx.menuOrder.delete({
        where: { id: order.id },
      });
    });

    realtimeBus.publish(tenantId, 'kds:updated', { entityId: order.id, actorId: userId });
    res.json({ ok: true });
  } catch (err) {
    console.error('[DELETE /api/menu/orders/:id]', err);
    res.status(500).json({ error: 'No se pudo eliminar el pedido' });
  }
});

// POST /api/menu/orders/:id/convert-sale — Cobrar pedido: crea Venta real, descuenta stock y suma en Caja
router.post('/orders/:id/convert-sale', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const { paymentMethod } = z.object({
      paymentMethod: z.enum(['CASH', 'CARD', 'TRANSFER']).default('CASH'),
    }).parse(req.body);

    const order = await prisma.menuOrder.findFirst({ where: { id: req.params.id, tenantId } });
    if (!order) { res.status(404).json({ error: 'Pedido no encontrado' }); return; }
    if (order.status === 'CANCELLED') { res.status(409).json({ error: 'No se puede cobrar un pedido cancelado' }); return; }
    if (order.saleId) { res.status(409).json({ error: 'Este pedido ya fue cobrado y registrado como venta' }); return; }

    const items = (order.items as Array<{ productId: string; quantity: number; unitPrice: number; subtotal: number }>) || [];
    if (items.length === 0) { res.status(400).json({ error: 'El pedido no tiene productos' }); return; }

    const sale = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`order_collect:${tenantId}:${order.id}`}))`;
      const freshOrder = await tx.menuOrder.findFirst({
        where: { id: order.id, tenantId },
        select: { saleId: true, status: true },
      });
      if (!freshOrder || freshOrder.status === 'CANCELLED') {
        throw new Error('ORDER_CANCELLED');
      }
      if (freshOrder.saleId) {
        throw new Error('ORDER_ALREADY_COLLECTED');
      }

      const createdSale = await tx.sale.create({
        data: {
          tenantId,
          userId,
          clientId:      order.clientId || null,
          total:         order.total,
          discount:      0,
          paymentMethod,
          notes:         `Carta QR #${order.orderNumber}${order.tableNumber ? ` · Mesa ${order.tableNumber}` : ''}${order.customerName ? ` · ${order.customerName}` : ''}`,
          items: {
            create: items.map((i) => ({
              productId: i.productId,
              quantity:  i.quantity,
              unitPrice: i.unitPrice,
              subtotal:  i.subtotal,
            })),
          },
        },
      });

      // Descontar stock solo si el pedido no lo había descontado al crearse
      if (!order.stockDeducted) {
        await deductProductStockTx(
          tx,
          tenantId,
          items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
        );
      }

      await tx.menuOrder.update({
        where: { id: order.id },
        data: { status: 'DELIVERED', saleId: createdSale.id, stockDeducted: true },
      });

      // Acreditar puntos de fidelidad si corresponde (idempotente)
      const { pointsEarned } = await awardLoyaltyForMenuOrderTx(tx, {
        tenantId,
        menuOrderId: order.id,
        createdById: userId,
      });
      if (pointsEarned > 0) {
        await tx.sale.update({
          where: { id: createdSale.id },
          data: { pointsEarned },
        });
      }

      return createdSale;
    });

    res.status(201).json({ ok: true, saleId: sale.id, orderId: order.id });
  } catch (err) {
    if (err instanceof Error && err.message === 'ORDER_ALREADY_COLLECTED') { res.status(409).json({ error: 'Este pedido ya fue cobrado concurrentemente' }); return; }
    if (err instanceof Error && err.message === 'ORDER_CANCELLED') { res.status(409).json({ error: 'No se puede cobrar un pedido cancelado' }); return; }
    if (err instanceof StockValidationError) { res.status(400).json({ error: err.message }); return; }
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error('[Menu convert-sale]', err);
    res.status(500).json({ error: 'Error al cobrar el pedido' });
  }
});

// ── POST /api/menu/webhooks/delivery/:provider — Hub Delivery (PedidosYa / Rappi) ──
const deliveryWebhookSchema = z.object({
  tenantSlug: z.string().trim().min(1),
  externalOrderId: z.string().trim().min(1).max(80),
  customerName: z.string().trim().min(1).max(100),
  customerPhone: z.string().trim().max(40).optional(),
  deliveryAddress: z.string().trim().max(240).optional(),
  total: z.number().nonnegative(),
  notes: z.string().trim().max(400).optional(),
  items: z.array(z.object({
    name: z.string().trim().min(1).max(120),
    quantity: z.number().int().positive(),
    unitPrice: z.number().nonnegative(),
  })).min(1),
});

router.post('/webhooks/delivery/:provider', async (req: Request, res: Response) => {
  try {
    const provider = String(req.params.provider || '').toLowerCase();
    if (provider !== 'pedidosya' && provider !== 'rappi') {
      res.status(400).json({ error: 'Proveedor no soportado (pedidosya | rappi)' });
      return;
    }

    const expectedSecret = (process.env.DELIVERY_HUB_WEBHOOK_SECRET || '').trim();
    const receivedSecret = String(req.headers['x-delivery-secret'] || '').trim();
    if (!expectedSecret || receivedSecret !== expectedSecret) {
      res.status(401).json({ error: 'Firma o secreto de webhook inválido' });
      return;
    }

    const data = deliveryWebhookSchema.parse(req.body);
    const tenant = await prisma.tenant.findFirst({
      where: { slug: data.tenantSlug, isActive: true },
      select: { id: true },
    });
    if (!tenant) { res.status(404).json({ error: 'Comercio no encontrado' }); return; }

    const lastOrder = await prisma.menuOrder.findFirst({
      where: { tenantId: tenant.id },
      orderBy: { orderNumber: 'desc' },
      select: { orderNumber: true },
    });
    const orderNumber = (lastOrder?.orderNumber ?? 0) + 1;
    const providerLabel = provider === 'pedidosya' ? 'PedidosYa' : 'Rappi';

    const created = await prisma.menuOrder.create({
      data: {
        tenantId: tenant.id,
        orderNumber,
        orderType: 'DELIVERY',
        customerName: data.customerName,
        customerPhone: data.customerPhone || null,
        deliveryAddress: data.deliveryAddress || null,
        status: 'PENDING',
        items: data.items.map((it) => ({
          name: it.name,
          quantity: it.quantity,
          unitPrice: it.unitPrice,
          subtotal: Math.round(it.quantity * it.unitPrice * 100) / 100,
        })),
        total: data.total,
        notes: `[${providerLabel} #${data.externalOrderId}]${data.notes ? ` · ${data.notes}` : ''}`,
      },
    });

    realtimeBus.publish(tenant.id, 'kds:updated', { entityId: created.id });
    res.status(201).json({ ok: true, id: created.id, orderNumber });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Payload inválido' }); return; }
    console.error('[DeliveryHub Webhook]', err);
    res.status(500).json({ error: 'Error procesando pedido de delivery' });
  }
});

export default router;
