import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { realtimeBus } from '../lib/realtime';
import { getApprovedNetworkTenantIds, publishNetworkRealtime, normalizeProductMatchKey } from '../lib/franchise-network';
import { recalculateRecipeCostsForIngredientsTx } from '../lib/recipe-stock';
import { syncInventoryProductToService } from '../lib/service-sync';
import { convertForeignToArs, syncTenantCurrencyRates, type SupportedCurrency } from '../lib/currency-rates';
import { authenticate, requireAdmin } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';

const router = Router();

router.use(authenticate, tenantGuard);

/**
 * Un tenant Gastronómico clásico (todo en Carta QR) mantiene Inventario solo para Insumos Internos.
 * Si activa explícitamente Tienda Online (no deshabilitada) o posCatalogSource === 'BOTH', opera en modo híbrido
 * permitiendo también Productos de Venta en Inventario + Carta QR en el mismo POS.
 */
function isGastroSuppliesOnlyTenant(
  tenant: {
    businessProfile?: string | null;
    posCatalogSource?: string | null;
    disabledModules?: string[] | null;
    subscription?: { hasEcommerce?: boolean | null } | null;
  } | null,
): boolean {
  if (tenant?.businessProfile !== 'GASTRONOMY') return false;
  const hasExplicitBoth = tenant.posCatalogSource === 'BOTH';
  const hasActiveEcommerce =
    Boolean(tenant.subscription?.hasEcommerce) &&
    !(tenant.disabledModules ?? []).includes('hasEcommerce');
  return !hasExplicitBoth && !hasActiveEcommerce;
}

const variantInputSchema = z.object({
  id:         z.string().cuid().optional(),
  name:       z.string().trim().min(1).max(120),
  attributes: z.record(z.string()).nullable().optional(),
  sku:        z.string().trim().max(60).nullable().optional(),
  barcode:    z.string().trim().max(60).nullable().optional(),
  price:      z.number().nonnegative().nullable().optional(),
  costPrice:  z.number().nonnegative().nullable().optional(),
  stock:      z.number().int().min(0).default(0),
  minStock:   z.number().int().min(0).optional().default(0),
});

const priceOverrideInputSchema = z.object({
  priceListId: z.string().cuid(),
  price:       z.number().nonnegative().optional().default(0),
  marginPct:   z.number().min(-99).max(1000).nullable().optional(),
});

const productSchema = z.object({
  categoryId:       z.string().cuid().nullable().optional(),
  extraCategoryIds: z.array(z.string()).max(12).optional(),
  name:             z.string().min(1),
  description:      z.string().optional(),
  sku:              z.string().optional(),
  barcode:          z.string().trim().max(60).nullable().optional(),
  ivaRate:          z.enum(['IVA_21', 'IVA_105', 'IVA_27', 'IVA_0']).nullable().optional(),
  price:            z.number().nonnegative(),
  costPrice:        z.number().nonnegative().optional(),
  stock:            z.number().min(0).optional(),
  minStock:         z.number().min(0).optional(),
  defaultSupplierId: z.string().cuid().nullable().optional(),
  hasVariants:      z.boolean().optional(),
  variants:         z.array(variantInputSchema).max(150).optional(),
  priceOverrides:   z.array(priceOverrideInputSchema).max(30).optional(),
  isService:        z.boolean().optional(),
  isInternalSupply: z.boolean().optional(),
  showInMenu:       z.boolean().optional(),
  isPromo:          z.boolean().optional(),
  featured:         z.boolean().optional(),
  menuTags:         z.array(z.string().trim().max(30)).max(15).optional(),
  durationMin:      z.number().int().positive().nullable().optional(),
  imageUrl:         z.string().max(4_000_000).nullable().optional(),
  sellByWeight:     z.boolean().optional(),
  unit:             z.enum(['u', 'pz', 'kg', 'g', 'lt', 'ml', 'm', 'cm']).optional(),
  scalePlu:         z.string().trim().max(12).nullable().optional(),
  sellByPieceVariableWeight: z.boolean().optional(),
  estimatedPieceWeight:      z.number().positive().max(10000).nullable().optional(),
  maxWeightMarginGrams:      z.number().int().min(0).max(50000).nullable().optional(),
  storageLocation:           z.string().trim().max(40).nullable().optional(),
  priceDisplayQty:  z.number().positive().max(100000).nullable().optional(),
  priceDisplayUnit: z.enum(['u', 'kg', 'g', 'lt', 'ml', 'm', 'cm']).nullable().optional(),
  wholesalePrice:   z.number().nonnegative().nullable().optional(),
  wholesaleMinQty:  z.number().positive().max(100000).nullable().optional(),
  currency:         z.enum(['ARS', 'USD', 'EUR']).optional(),
  foreignPrice:     z.number().nonnegative().nullable().optional(),
  modifierGroups:   z.any().nullable().optional(),
});

// PATCH /api/products/wholesale-bulk — Configurar precio mayorista por producto o en bloque por categoría
const wholesaleBulkSchema = z.object({
  productId:       z.string().cuid().optional(),
  categoryId:      z.string().cuid().optional(),
  wholesaleMinQty: z.number().positive().max(100000).nullable().optional(),
  wholesalePrice:  z.number().nonnegative().nullable().optional(),
  discountPct:     z.number().min(0).max(99).optional(),
});

router.patch('/wholesale-bulk', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const data = wholesaleBulkSchema.parse(req.body);

    if (data.productId) {
      const existing = await prisma.product.findFirst({
        where: { id: data.productId, tenantId, deletedAt: null },
        select: { id: true },
      });
      if (!existing) { res.status(404).json({ error: 'Producto no encontrado' }); return; }

      const clear = !data.wholesaleMinQty || data.wholesalePrice === null || data.wholesalePrice === undefined;
      const updated = await prisma.product.update({
        where: { id: existing.id },
        data: {
          wholesaleMinQty: clear ? null : data.wholesaleMinQty,
          wholesalePrice:  clear ? null : data.wholesalePrice,
        },
        select: { id: true, name: true, price: true, unit: true, sellByWeight: true, wholesalePrice: true, wholesaleMinQty: true },
      });
      res.json({ ok: true, product: updated });
      return;
    }

    if (data.categoryId && data.wholesaleMinQty && data.discountPct !== undefined) {
      const targets = await prisma.product.findMany({
        where: { tenantId, categoryId: data.categoryId, deletedAt: null, isActive: true },
        select: { id: true, price: true },
      });
      await prisma.$transaction(
        targets.map((p) => {
          const calc = Math.max(0, Math.round(Number(p.price) * (1 - data.discountPct! / 100) * 100) / 100);
          return prisma.product.update({
            where: { id: p.id },
            data: { wholesaleMinQty: data.wholesaleMinQty, wholesalePrice: calc },
          });
        }),
      );
      res.json({ ok: true, updatedCount: targets.length });
      return;
    }

    res.status(400).json({ error: 'Indicá un producto o una categoría con mínimo y % de descuento' });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: err.errors[0]?.message ?? 'Datos inválidos' }); return; }
    console.error('[Products wholesale-bulk PATCH]', err);
    res.status(500).json({ error: 'Error al guardar precios mayoristas' });
  }
});

// GET /api/products/export — Must be before /:id to avoid collision
router.get('/export', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const products = await prisma.product.findMany({
      where: { tenantId, scope: 'INVENTORY', isActive: true, deletedAt: null },
      include: { category: { select: { name: true } } },
      orderBy: { name: 'asc' },
    });

    const headers = ['SKU', 'Nombre', 'Descripción', 'Categoría', 'Precio Venta', 'Precio Costo', 'Stock', 'Stock Mínimo'];
    const rows = products.map((p) => [
      p.sku ?? '',
      p.name,
      p.description ?? '',
      p.category?.name ?? 'Sin categoría',
      Number(p.price).toFixed(2),
      p.costPrice ? Number(p.costPrice).toFixed(2) : '',
      p.stock,
      p.minStock,
    ]);

    const csv = [headers, ...rows]
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\r\n');

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="productos.csv"');
    res.send('\uFEFF' + csv);
  } catch (err: unknown) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// GET /api/products — Listar productos del tenant (con paginación + filtros server-side)
router.get('/', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const search   = String(req.query.search   ?? '').trim();
    const category = String(req.query.category ?? '').trim();
    const page     = Math.max(1, Number(req.query.page  ?? 1));
    const forSale = String(req.query.forSale ?? '').toLowerCase() === 'true';
    const maxLimit = forSale ? 1500 : 200;
    const limit    = req.query.limit ? Math.min(maxLimit, Math.max(1, Number(req.query.limit))) : undefined; // undefined = no limit
    const orderBy  = String(req.query.orderBy ?? 'name') as 'name' | 'updatedAt';

    const typeFilter = String(req.query.type ?? '').toUpperCase();
    const supplyFilter = String(req.query.supplyFilter ?? '').toUpperCase(); // ALL | SALE | INTERNAL
    const onlyOwn = String(req.query.onlyOwn ?? '').toLowerCase() === 'true';

    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: {
        posCatalogSource: true,
        businessProfile: true,
        disabledModules: true,
        subscription: { select: { hasEcommerce: true } },
      },
    });
    const isGastroSuppliesOnly = isGastroSuppliesOnlyTenant(tenant);
    const isGastroHybrid = tenant?.businessProfile === 'GASTRONOMY' && !isGastroSuppliesOnly;

    // Cuando forSale=true (POS), respetamos el posCatalogSource configurado del comercio (INVENTORY | MENU | BOTH)
    let scopeFilter: Record<string, unknown> = { scope: 'INVENTORY' };
    if (forSale) {
      // En Gastronomía clásica el POS muestra solo Menú QR; en Gastronomía híbrida combina Menú QR + Productos de Venta
      const source = isGastroSuppliesOnly
        ? 'MENU'
        : isGastroHybrid
          ? 'BOTH'
          : (tenant?.posCatalogSource ?? 'INVENTORY');
      if (source === 'MENU') {
        scopeFilter = { scope: 'MENU' };
      } else if (source === 'BOTH') {
        scopeFilter = {
          OR: [
            { scope: 'MENU' },
            { scope: 'INVENTORY', isInternalSupply: false },
          ],
        };
      } else {
        scopeFilter = { scope: 'INVENTORY', isInternalSupply: false };
      }
    }

    const andFilters: Record<string, unknown>[] = [];
    if (search) {
      andFilters.push({
        OR: [
          { name: { contains: search, mode: 'insensitive' as const } },
          { sku: { contains: search, mode: 'insensitive' as const } },
          { barcode: { contains: search, mode: 'insensitive' as const } },
          { variants: { some: { isActive: true, OR: [{ barcode: { contains: search, mode: 'insensitive' as const } }, { sku: { contains: search, mode: 'insensitive' as const } }] } } },
        ],
      });
    }
    if (category) {
      andFilters.push({ OR: [{ categoryId: category }, { extraCategoryIds: { has: category } }] });
    }
    const supplierId = typeof req.query.supplierId === 'string' && req.query.supplierId.trim()
      ? req.query.supplierId.trim()
      : undefined;
    if (supplierId) {
      andFilters.push({ defaultSupplierId: supplierId });
    }

    const franchiseDisabled = (tenant?.disabledModules ?? []).includes('mod:franquicias');
    const networkCtx = onlyOwn || franchiseDisabled
      ? { tenantIds: [tenantId], allPeerTenantIds: [tenantId], franchiseId: null }
      : await getApprovedNetworkTenantIds(tenantId);
    const networkTenantIds = networkCtx.tenantIds;

    const where: Record<string, unknown> = {
      tenantId: networkTenantIds.length > 1 ? { in: networkTenantIds } : tenantId,
      isActive: true,
      deletedAt: null,
      ...scopeFilter,
      ...(andFilters.length > 0 ? { AND: andFilters } : {}),
      ...(typeFilter === 'SERVICE' ? { isService: true } : typeFilter === 'PRODUCT' ? { isService: false } : {}),
      // En Gastronomía clásica, Inventario es exclusivamente para Insumos / Materias Primas
      ...(!forSale && isGastroSuppliesOnly
        ? { isInternalSupply: true }
        : !forSale && supplyFilter === 'SALE'
          ? { isInternalSupply: false }
          : !forSale && supplyFilter === 'INTERNAL'
            ? { isInternalSupply: true }
            : {}),
    };

    const productInclude = {
      category: true,
      defaultSupplier: { select: { id: true, name: true, allowNegativeStock: true } },
      tenant: { select: { id: true, name: true, branchCode: true, isHeadquarters: true } },
      variants: { where: { isActive: true }, orderBy: { createdAt: 'asc' as const } },
      priceEntries: { select: { priceListId: true, price: true, marginPct: true } },
    };

    const enrichNetworkStock = async <T extends { id: string; tenantId: string; name: string; sku: string | null; stock: any; isService?: boolean }>(
      rows: T[],
    ) => {
      if (networkTenantIds.length <= 1 || rows.length === 0) return rows;
      // Acotar la consulta únicamente a los SKUs y nombres presentes en los productos devueltos
      const skus = Array.from(new Set(rows.map((r) => r.sku).filter((s): s is string => Boolean(s))));
      const names = Array.from(new Set(rows.map((r) => r.name)));
      const peerProducts = await prisma.product.findMany({
        where: {
          tenantId: { in: networkTenantIds },
          isActive: true,
          deletedAt: null,
          isService: false,
          OR: [
            ...(skus.length > 0 ? [{ sku: { in: skus } }] : []),
            { name: { in: names, mode: 'insensitive' } },
          ],
        },
        select: { id: true, tenantId: true, name: true, sku: true, stock: true, tenant: { select: { name: true } } },
      });
      const byKey = new Map<string, Array<{ productId: string; tenantId: string; tenantName: string; stock: number }>>();
      for (const pp of peerProducts) {
        const key = normalizeProductMatchKey(pp.name, pp.sku);
        const arr = byKey.get(key) ?? [];
        arr.push({ productId: pp.id, tenantId: pp.tenantId, tenantName: pp.tenant?.name ?? 'Tienda', stock: Number(pp.stock) });
        byKey.set(key, arr);
      }
      return rows.map((row) => {
        if (row.isService) return row;
        const key = normalizeProductMatchKey(row.name, row.sku);
        const matches = byKey.get(key) ?? [];
        const totalStock = matches.reduce((sum, m) => sum + Math.max(0, m.stock), 0);
        const distinctTenants = new Set(matches.map((m) => m.tenantId));
        return {
          ...row,
          networkTotalStock: distinctTenants.size > 1 ? totalStock : row.stock,
          networkBreakdown: distinctTenants.size > 1 ? matches : [],
        };
      });
    };

    const enrichActiveLots = async <T extends { id: string }>(rows: T[]) => {
      if (forSale || rows.length === 0) return rows;
      const ids = rows.map((r) => r.id);
      const openLots = await prisma.purchaseItem.findMany({
        where: {
          productId: { in: ids },
          remainingQuantity: { gt: 0 },
          OR: [{ lotNumber: { not: null } }, { expiryDate: { not: null } }],
        },
        select: {
          id: true,
          productId: true,
          lotNumber: true,
          expiryDate: true,
          remainingQuantity: true,
          effectiveUnitCost: true,
          unitCost: true,
          unit: true,
          purchase: { select: { purchaseDate: true, createdAt: true } },
        },
      });
      if (openLots.length === 0) return rows;

      const byProd = new Map<string, Array<{
        id: string;
        lotNumber: string | null;
        expiryDate: string | null;
        remainingQuantity: number;
        effectiveUnitCost: number;
        unit: string;
        purchaseDate: string;
      }>>();
      for (const l of openLots) {
        const arr = byProd.get(l.productId) ?? [];
        arr.push({
          id: l.id,
          lotNumber: l.lotNumber,
          expiryDate: l.expiryDate ? l.expiryDate.toISOString() : null,
          remainingQuantity: Number(l.remainingQuantity ?? 0),
          effectiveUnitCost: Number(l.effectiveUnitCost ?? l.unitCost ?? 0),
          unit: l.unit || 'u',
          purchaseDate: (l.purchase?.purchaseDate ?? l.purchase?.createdAt ?? new Date()).toISOString(),
        });
        byProd.set(l.productId, arr);
      }
      for (const arr of byProd.values()) {
        arr.sort((a, b) => {
          const ea = a.expiryDate ? new Date(a.expiryDate).getTime() : Number.POSITIVE_INFINITY;
          const eb = b.expiryDate ? new Date(b.expiryDate).getTime() : Number.POSITIVE_INFINITY;
          if (ea !== eb) return ea - eb;
          return new Date(a.purchaseDate).getTime() - new Date(b.purchaseDate).getTime();
        });
      }
      return rows.map((r) => ({
        ...r,
        activeLots: byProd.get(r.id) ?? [],
      }));
    };

    if (req.query.lite === 'true') {
      // Modo liviano para selectores (Rutas/Preventa, Presupuestos): omite imageUrl Base64, descripción y lotes
      const liteProducts = await prisma.product.findMany({
        where,
        orderBy: { [orderBy]: 'asc' },
        take: limit ? Math.min(limit, 1500) : 1500,
        select: {
          id: true,
          name: true,
          sku: true,
          barcode: true,
          categoryId: true,
          category: { select: { id: true, name: true } },
          defaultSupplierId: true,
          defaultSupplier: { select: { id: true, name: true, allowNegativeStock: true } },
          price: true,
          costPrice: true,
          unit: true,
          sellByWeight: true,
          sellByPieceVariableWeight: true,
          estimatedPieceWeight: true,
          maxWeightMarginGrams: true,
          storageLocation: true,
          stock: true,
          isService: true,
          isInternalSupply: true,
          tenantId: true,
          tenant: { select: { id: true, name: true, branchCode: true, isHeadquarters: true } },
          priceEntries: { select: { priceListId: true, price: true, marginPct: true } },
        },
      });
      res.json(liteProducts);
      return;
    }

    if (!limit) {
      // Legacy: return array (backward compatible for dashboard preview)
      const products = await prisma.product.findMany({ where, include: productInclude, orderBy: { [orderBy]: 'asc' } });
      res.json(await enrichActiveLots(await enrichNetworkStock(products))); return;
    }

    const [total, products] = await prisma.$transaction([
      prisma.product.count({ where }),
      prisma.product.findMany({
        where,
        include:  productInclude,
        orderBy:  { [orderBy]: orderBy === 'updatedAt' ? 'desc' : 'asc' },
        skip:     (page - 1) * limit,
        take:     limit,
      }),
    ]);

    res.json({ data: await enrichActiveLots(await enrichNetworkStock(products)), meta: { total, page, limit, pages: Math.ceil(total / limit) } });
  } catch (err) {
    console.error(err); res.status(500).json({ error: 'Error interno' });
  }
});

// ── Gestión de Ubicaciones en local / depósito (desde Inventario) ──────────
// GET /api/products/storage-locations/usage
router.get('/storage-locations/usage', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const [tenant, grouped] = await Promise.all([
      prisma.tenant.findUnique({ where: { id: tenantId }, select: { storageLocations: true } }),
      prisma.product.groupBy({
        by: ['storageLocation'],
        where: { tenantId, deletedAt: null, storageLocation: { not: null } },
        _count: { id: true },
      }),
    ]);
    const counts: Record<string, number> = {};
    for (const g of grouped) {
      const name = (g.storageLocation ?? '').trim();
      if (name) counts[name] = (counts[name] ?? 0) + g._count.id;
    }
    const base = Array.isArray(tenant?.storageLocations) ? tenant.storageLocations.map((s) => s.trim()).filter(Boolean) : [];
    const locations = Array.from(new Set([...base, ...Object.keys(counts)]));
    res.json({ locations, counts });
  } catch (err) {
    console.error('[GET /api/products/storage-locations/usage]', err);
    res.status(500).json({ error: 'No se pudieron cargar las ubicaciones' });
  }
});

// POST /api/products/storage-locations/add
router.post('/storage-locations/add', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const parsed = z.object({ name: z.string().trim().min(1).max(40) }).parse(req.body);
    const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { storageLocations: true } });
    const current = Array.isArray(tenant?.storageLocations) ? tenant.storageLocations : [];
    const next = Array.from(new Set([...current.map((s) => s.trim()).filter(Boolean), parsed.name]));
    await prisma.tenant.update({ where: { id: tenantId }, data: { storageLocations: next } });
    res.json({ locations: next });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Nombre de ubicación inválido' }); return; }
    console.error('[POST /api/products/storage-locations/add]', err);
    res.status(500).json({ error: 'No se pudo agregar la ubicación' });
  }
});

// POST /api/products/storage-locations/rename
router.post('/storage-locations/rename', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const parsed = z.object({
      from: z.string().trim().min(1).max(40),
      to: z.string().trim().min(1).max(40),
    }).parse(req.body);

    const next = await prisma.$transaction(async (tx) => {
      const tenant = await tx.tenant.findUnique({ where: { id: tenantId }, select: { storageLocations: true } });
      const current = Array.isArray(tenant?.storageLocations) ? tenant.storageLocations : [];
      const mapped = current.map((s) => (s.trim() === parsed.from ? parsed.to : s.trim())).filter(Boolean);
      if (!mapped.includes(parsed.to)) mapped.push(parsed.to);
      const uniqueNext = Array.from(new Set(mapped));
      await tx.tenant.update({ where: { id: tenantId }, data: { storageLocations: uniqueNext } });
      await tx.product.updateMany({
        where: { tenantId, deletedAt: null, storageLocation: parsed.from },
        data: { storageLocation: parsed.to },
      });
      return uniqueNext;
    });
    res.json({ locations: next });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos de renombre inválidos' }); return; }
    console.error('[POST /api/products/storage-locations/rename]', err);
    res.status(500).json({ error: 'No se pudo renombrar la ubicación' });
  }
});

// POST /api/products/storage-locations/delete
router.post('/storage-locations/delete', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const parsed = z.object({
      location: z.string().trim().min(1).max(40),
      replacement: z.string().trim().max(40).nullable().optional(),
    }).parse(req.body);

    const replacementClean = parsed.replacement && parsed.replacement.trim() && parsed.replacement.trim() !== parsed.location
      ? parsed.replacement.trim()
      : null;

    const result = await prisma.$transaction(async (tx) => {
      const tenant = await tx.tenant.findUnique({ where: { id: tenantId }, select: { storageLocations: true } });
      const current = Array.isArray(tenant?.storageLocations) ? tenant.storageLocations : [];
      const filtered = current.map((s) => s.trim()).filter((s) => Boolean(s) && s !== parsed.location);
      if (replacementClean && !filtered.includes(replacementClean)) filtered.push(replacementClean);
      const uniqueNext = Array.from(new Set(filtered));
      await tx.tenant.update({ where: { id: tenantId }, data: { storageLocations: uniqueNext } });
      const updated = await tx.product.updateMany({
        where: { tenantId, deletedAt: null, storageLocation: parsed.location },
        data: { storageLocation: replacementClean },
      });
      return { locations: uniqueNext, updatedProducts: updated.count };
    });
    res.json(result);
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error('[POST /api/products/storage-locations/delete]', err);
    res.status(500).json({ error: 'No se pudo eliminar la ubicación' });
  }
});

// GET /api/products/:id
router.get('/:id', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const product = await prisma.product.findFirst({
      where: { id: req.params.id, tenantId },
      include: {
        category: true,
        variants: { where: { isActive: true }, orderBy: { createdAt: 'asc' } },
        priceEntries: { select: { priceListId: true, price: true, marginPct: true } },
      },
    });
    if (!product) { res.status(404).json({ error: 'Producto no encontrado' }); return; }
    res.json(product);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// POST /api/products/import — Must be before /:id
router.post('/import', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const rowSchema = z.object({
      name:         z.string().min(1),
      categoryName: z.string().min(1),
      sku:          z.string().optional(),
      barcode:      z.string().max(60).optional(),
      price:        z.number().nonnegative(),
      currency:     z.enum(['ARS', 'USD', 'EUR']).optional(),
      foreignPrice: z.number().nonnegative().nullable().optional(),
      costPrice:    z.number().nonnegative().optional(),
      stock:        z.number().int().min(0).optional(),
      minStock:     z.number().int().min(0).optional(),
      ivaRate:      z.enum(['IVA_21', 'IVA_105', 'IVA_27', 'IVA_0']).optional(),
      supplierName: z.string().max(120).optional(),
      variants:     z.array(z.object({ name: z.string().min(1).max(120), stock: z.number().int().min(0).default(0) })).max(100).optional(),
      description:  z.string().optional(),
    });
    const { rows } = z.object({ rows: z.array(rowSchema).min(1).max(500) }).parse(req.body);

    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: {
        businessProfile: true,
        posCatalogSource: true,
        disabledModules: true,
        subscription: { select: { hasEcommerce: true } },
        multiCurrencyEnabled: true,
        usdRateValue: true,
        eurRateValue: true,
        currencyRoundTo: true,
      },
    });
    const isGastro = isGastroSuppliesOnlyTenant(tenant);
    let usdRate = tenant?.usdRateValue ? Number(tenant.usdRateValue) : null;
    let eurRate = tenant?.eurRateValue ? Number(tenant.eurRateValue) : null;
    if (tenant?.multiCurrencyEnabled && rows.some((r) => r.currency && r.currency !== 'ARS') && !usdRate) {
      const synced = await syncTenantCurrencyRates(tenantId, { forceFetch: false, recalculateProducts: false });
      usdRate = synced.usdRate;
      eurRate = synced.eurRate;
    }

    const catNames = [...new Set(rows.map((r) => r.categoryName))];
    await Promise.all(
      catNames.map((name) =>
        prisma.category.upsert({
          where:  { tenantId_name_scope: { tenantId, name, scope: 'INVENTORY' } },
          create: { tenantId, name, scope: 'INVENTORY' },
          update: {},
        }),
      ),
    );
    const [cats, existingSuppliers] = await Promise.all([
      prisma.category.findMany({ where: { tenantId, scope: 'INVENTORY', name: { in: catNames } } }),
      prisma.supplier.findMany({ where: { tenantId, isActive: true, deletedAt: null }, select: { id: true, name: true } }),
    ]);
    const catMap = new Map(cats.map((c) => [c.name, c.id]));
    const supplierMap = new Map(existingSuppliers.map((s) => [s.name.trim().toLowerCase(), s.id]));

    let created = 0; let updated = 0;
    for (const row of rows) {
      const categoryId = catMap.get(row.categoryName);
      if (!categoryId) continue;
      const existing = row.sku
        ? await prisma.product.findFirst({ where: { tenantId, scope: 'INVENTORY', sku: row.sku } })
        : await prisma.product.findFirst({ where: { tenantId, scope: 'INVENTORY', name: { equals: row.name, mode: 'insensitive' }, deletedAt: null } });
      const rowCurrency = (tenant?.multiCurrencyEnabled && row.currency ? row.currency : 'ARS') as SupportedCurrency;
      const rowForeign = rowCurrency !== 'ARS' ? (row.foreignPrice ?? row.price) : null;
      const convertedPrice =
        rowCurrency !== 'ARS' && rowForeign !== null
          ? (convertForeignToArs(rowForeign, rowCurrency, usdRate, eurRate, tenant?.currencyRoundTo ?? 100) ?? row.price)
          : row.price;
      const resolvedSupplierId = row.supplierName
        ? (supplierMap.get(row.supplierName.trim().toLowerCase()) ?? null)
        : undefined;
      const hasRowVariants = Boolean(row.variants && row.variants.length > 0);
      const effectiveStock = hasRowVariants
        ? row.variants!.reduce((a, v) => a + v.stock, 0)
        : row.stock;

      if (existing) {
        await prisma.product.update({
          where: { id: existing.id },
          data: {
            name: row.name,
            ...(row.barcode !== undefined ? { barcode: row.barcode } : {}),
            ...(row.ivaRate !== undefined ? { ivaRate: row.ivaRate } : {}),
            ...(resolvedSupplierId !== undefined ? { defaultSupplierId: resolvedSupplierId } : {}),
            ...(hasRowVariants ? { hasVariants: true } : {}),
            price: convertedPrice,
            currency: rowCurrency,
            foreignPrice: rowForeign,
            costPrice: row.costPrice,
            stock: effectiveStock,
            minStock: row.minStock,
            description: row.description,
            categoryId,
            isActive: true,
            ...(isGastro ? { isInternalSupply: true, showInMenu: false } : {}),
          },
        });
        if (hasRowVariants && row.variants) {
          for (const v of row.variants) {
            const existVar = await prisma.productVariant.findFirst({
              where: { tenantId, productId: existing.id, name: { equals: v.name, mode: 'insensitive' } },
            });
            if (existVar) {
              await prisma.productVariant.update({ where: { id: existVar.id }, data: { stock: v.stock, isActive: true } });
            } else {
              await prisma.productVariant.create({ data: { tenantId, productId: existing.id, name: v.name, stock: v.stock } });
            }
          }
        }
        updated++;
      } else {
        const createdProd = await prisma.product.create({
          data: {
            tenantId,
            scope: 'INVENTORY',
            categoryId,
            name: row.name,
            sku: row.sku,
            barcode: row.barcode || null,
            ivaRate: row.ivaRate || null,
            defaultSupplierId: resolvedSupplierId ?? null,
            hasVariants: hasRowVariants,
            price: convertedPrice,
            currency: rowCurrency,
            foreignPrice: rowForeign,
            costPrice: row.costPrice,
            stock: effectiveStock ?? 0,
            minStock: row.minStock ?? 0,
            description: row.description,
            isInternalSupply: isGastro,
            showInMenu: false,
          },
        });
        if (hasRowVariants && row.variants) {
          await prisma.productVariant.createMany({
            data: row.variants.map((v) => ({ tenantId, productId: createdProd.id, name: v.name, stock: v.stock })),
          });
        }
        created++;
      }
    }
    await prisma.auditLog.create({ data: { tenantId, userId, action: 'CREATE', entity: 'Product', entityId: tenantId, newValues: { bulk_import: true, created, updated } as object } });
    void publishNetworkRealtime(tenantId, 'menu:updated', tenantId);
    res.json({ created, updated });
  } catch (err: unknown) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos', details: err.errors }); return; }
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// POST /api/products
router.post('/', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const data = productSchema.parse(req.body);
    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: {
        businessProfile: true,
        posCatalogSource: true,
        disabledModules: true,
        subscription: { select: { hasEcommerce: true } },
        multiCurrencyEnabled: true,
        usdRateValue: true,
        eurRateValue: true,
        currencyRoundTo: true,
      },
    });
    const isGastro = isGastroSuppliesOnlyTenant(tenant);
    const nextCurrency = (data.currency ?? 'ARS') as SupportedCurrency;
    let resolvedPrice = data.price;
    const resolvedForeignPrice = nextCurrency !== 'ARS' ? (data.foreignPrice ?? data.price) : null;
    if (nextCurrency !== 'ARS' && resolvedForeignPrice !== null) {
      let usdRate = tenant?.usdRateValue ? Number(tenant.usdRateValue) : null;
      let eurRate = tenant?.eurRateValue ? Number(tenant.eurRateValue) : null;
      if (!usdRate) {
        const synced = await syncTenantCurrencyRates(tenantId, { forceFetch: false, recalculateProducts: false });
        usdRate = synced.usdRate;
        eurRate = synced.eurRate;
      }
      const ars = convertForeignToArs(resolvedForeignPrice, nextCurrency, usdRate, eurRate, tenant?.currencyRoundTo ?? 100);
      if (ars !== null) resolvedPrice = ars;
    }
    const { variants: rawVariants, priceOverrides: rawPriceOverrides, ...productFields } = data;
    const normalizedSku = productFields.sku?.trim() || null;
    const normalizedBarcode = productFields.barcode?.trim() || null;

    // Validar FKs multi-tenant (categorías y proveedor)
    if (productFields.categoryId) {
      const cat = await prisma.category.findFirst({ where: { id: productFields.categoryId, tenantId }, select: { id: true } });
      if (!cat) { res.status(400).json({ error: 'La categoría seleccionada no pertenece a este comercio' }); return; }
    }
    if (productFields.defaultSupplierId) {
      const sup = await prisma.supplier.findFirst({ where: { id: productFields.defaultSupplierId, tenantId, deletedAt: null }, select: { id: true } });
      if (!sup) { res.status(400).json({ error: 'El proveedor seleccionado no pertenece a este comercio' }); return; }
    }

    const useVariants = Boolean(!data.isService && data.hasVariants && rawVariants && rawVariants.length > 0);
    const totalVariantStock = useVariants
      ? rawVariants!.reduce((acc, v) => acc + Math.max(0, v.stock ?? 0), 0)
      : (data.isService ? 0 : (data.stock ?? 0));

    const product = await prisma.$transaction(async (tx) => {
      const created = await tx.product.create({
        data: {
          ...productFields,
          sku: normalizedSku,
          barcode: normalizedBarcode,
          extraCategoryIds: Array.from(new Set((data.extraCategoryIds ?? []).filter((id) => id && id !== data.categoryId))),
          tenantId,
          scope: 'INVENTORY',
          isInternalSupply: isGastro ? true : Boolean(data.isInternalSupply),
          showInMenu: isGastro ? false : Boolean(data.showInMenu),
          hasVariants: useVariants,
          price: resolvedPrice,
          currency: nextCurrency,
          foreignPrice: resolvedForeignPrice,
          stock: totalVariantStock,
          minStock: data.isService ? 0 : (data.minStock ?? 0),
        } as any,
      });

      if (useVariants && rawVariants) {
        await tx.productVariant.createMany({
          data: rawVariants.map((v) => ({
            tenantId,
            productId: created.id,
            name: v.name,
            attributes: (v.attributes ?? undefined) as any,
            sku: v.sku || null,
            barcode: v.barcode || null,
            price: v.price ?? null,
            costPrice: v.costPrice ?? null,
            stock: Math.max(0, v.stock ?? 0),
            minStock: Math.max(0, v.minStock ?? 0),
          })),
        });
      }

      if (rawPriceOverrides && rawPriceOverrides.length > 0) {
        const validLists = await tx.priceList.findMany({
          where: { tenantId, id: { in: rawPriceOverrides.map((o) => o.priceListId) } },
          select: { id: true },
        });
        const validSet = new Set(validLists.map((l) => l.id));
        const rows = rawPriceOverrides.filter((o) => validSet.has(o.priceListId));
        if (rows.length > 0) {
          await tx.productPrice.createMany({
            data: rows.map((o) => ({
              tenantId,
              productId: created.id,
              priceListId: o.priceListId,
              price: o.price ?? 0,
              marginPct: o.marginPct ?? null,
            })),
          });
        }
      }

      return tx.product.findUniqueOrThrow({
        where: { id: created.id },
        include: {
          category: true,
          variants: { where: { isActive: true }, orderBy: { createdAt: 'asc' } },
          priceEntries: { select: { priceListId: true, price: true, marginPct: true } },
        },
      });
    });
    if (product.isService) {
      await syncInventoryProductToService(tenantId, product).catch(() => {});
    }
    await prisma.auditLog.create({
      data: {
        tenantId,
        userId,
        action: 'CREATE',
        entity: 'Product',
        entityId: product.id,
        newValues: product as object,
      },
    });
    void publishNetworkRealtime(tenantId, 'menu:updated', product.id);
    res.status(201).json(product);
  } catch (err: unknown) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: 'Datos inválidos', details: err.errors });
      return;
    }
    if ((err as any)?.code === 'P2002') {
      res.status(409).json({ error: 'Ya existe un producto con ese SKU o código de barras en tu catálogo' });
      return;
    }
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// PATCH /api/products/bulk-price — Must be before /:id (soporta todos los productos o una categoría + redondeo)
router.patch('/bulk-price', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const schema = z.object({
      categoryId: z.string().optional().nullable(),
      scope:      z.enum(['ALL', 'MENU', 'INVENTORY']).optional().default('ALL'),
      percentage: z.number().positive().max(1000),
      operation:  z.enum(['increase', 'decrease']),
      field:      z.enum(['price', 'both']).default('price'),
      roundTo:    z.enum(['none', '10', '50', '100']).optional().default('none'),
    });
    const { categoryId, scope, percentage, operation, field, roundTo } = schema.parse(req.body);
    if (operation === 'decrease' && percentage >= 100) {
      res.status(400).json({ error: 'La rebaja porcentual no puede ser igual o superior al 100% (máximo 99%)' });
      return;
    }

    const tenantFranchise = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: {
        isHeadquarters: true,
        franchise: { select: { allowBranchPriceOverride: true } },
      },
    });
    const branchPricesLocked = Boolean(
      tenantFranchise?.franchise &&
      !tenantFranchise.isHeadquarters &&
      !tenantFranchise.franchise.allowBranchPriceOverride,
    );

    const whereClause: Record<string, unknown> = { tenantId, isActive: true };
    if (branchPricesLocked) {
      whereClause.priceLockedByHq = false;
    }
    if (categoryId && categoryId !== 'ALL') {
      whereClause.categoryId = categoryId;
    }
    if (scope === 'MENU') {
      whereClause.showInMenu = true;
    } else if (scope === 'INVENTORY') {
      whereClause.isInternalSupply = false;
    }

    const products = await prisma.product.findMany({
      where: whereClause,
      select: { id: true, price: true, costPrice: true },
    });
    if (products.length === 0) {
      res.status(branchPricesLocked ? 403 : 404).json({
        error: branchPricesLocked
          ? 'Los precios del catálogo están bloqueados por Casa Matriz'
          : 'No hay productos activos para actualizar con ese filtro',
      });
      return;
    }

    const multiplier = operation === 'increase' ? 1 + percentage / 100 : Math.max(0, 1 - percentage / 100);
    const roundStep = roundTo === 'none' ? 0 : Number(roundTo);
    const applyRound = (val: number) => {
      const clamped = Math.max(0, val);
      if (roundStep > 0) return Math.round(clamped / roundStep) * roundStep;
      return Math.round(clamped * 100) / 100;
    };

    await prisma.$transaction(
      products.map((p) => {
        const newPrice = applyRound(Number(p.price) * multiplier);
        const newCostPrice =
          p.costPrice && field === 'both'
            ? applyRound(Number(p.costPrice) * multiplier)
            : undefined;
        return prisma.product.update({
          where: { id: p.id },
          data: {
            price: newPrice,
            ...(newCostPrice != null ? { costPrice: newCostPrice } : {}),
          },
        });
      }),
    );

    await prisma.auditLog.create({
      data: {
        tenantId,
        userId,
        action: 'UPDATE',
        entity: 'Product',
        entityId: categoryId && categoryId !== 'ALL' ? categoryId : 'ALL',
        newValues: {
          bulk: true,
          scope,
          categoryId: categoryId || 'ALL',
          percentage,
          operation,
          field,
          roundTo,
          affectedCount: products.length,
        } as object,
      },
    });

    void publishNetworkRealtime(tenantId, 'menu:updated', tenantId);
    res.json({ updated: products.length });
  } catch (err: unknown) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// PATCH /api/products/:id
router.patch('/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const existing = await prisma.product.findFirst({ where: { id: req.params.id, tenantId } });
    if (!existing) {
      res.status(404).json({ error: 'Producto no encontrado' });
      return;
    }
    const data = productSchema.partial().parse(req.body);
    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: {
        businessProfile: true,
        posCatalogSource: true,
        disabledModules: true,
        subscription: { select: { hasEcommerce: true } },
        usdRateValue: true,
        eurRateValue: true,
        currencyRoundTo: true,
        isHeadquarters: true,
        franchise: { select: { allowBranchPriceOverride: true } },
      },
    });
    const branchPriceLocked = Boolean(
      existing.priceLockedByHq &&
      tenant?.franchise &&
      !tenant.isHeadquarters &&
      !tenant.franchise.allowBranchPriceOverride,
    );
    if (
      branchPriceLocked &&
      data.price !== undefined &&
      Number(data.price) !== Number(existing.price)
    ) {
      res.status(403).json({
        error: 'El precio de este producto está bloqueado por Casa Matriz',
      });
      return;
    }
    const isGastroInventory = isGastroSuppliesOnlyTenant(tenant) && existing.scope === 'INVENTORY';
    const nextCatId = data.categoryId ?? existing.categoryId;
    const nextCurrency = (data.currency ?? existing.currency ?? 'ARS') as SupportedCurrency;
    let computedPricePatch: { price?: number; currency?: string; foreignPrice?: number | null } = {};
    if (data.currency !== undefined || data.foreignPrice !== undefined) {
      if (nextCurrency === 'ARS') {
        computedPricePatch = { currency: 'ARS', foreignPrice: null };
      } else {
        const fPrice = data.foreignPrice ?? (existing.foreignPrice ? Number(existing.foreignPrice) : data.price ?? Number(existing.price));
        const ars = convertForeignToArs(
          fPrice,
          nextCurrency,
          tenant?.usdRateValue ? Number(tenant.usdRateValue) : null,
          tenant?.eurRateValue ? Number(tenant.eurRateValue) : null,
          tenant?.currencyRoundTo ?? 100,
        );
        computedPricePatch = {
          currency: nextCurrency,
          foreignPrice: fPrice,
          ...(ars !== null ? { price: ars } : {}),
        };
      }
    }
    const { variants: rawVariants, priceOverrides: rawPriceOverrides, ...productFields } = data;
    if (productFields.categoryId) {
      const cat = await prisma.category.findFirst({ where: { id: productFields.categoryId, tenantId }, select: { id: true } });
      if (!cat) { res.status(400).json({ error: 'La categoría seleccionada no pertenece a este comercio' }); return; }
    }
    if (productFields.defaultSupplierId) {
      const sup = await prisma.supplier.findFirst({ where: { id: productFields.defaultSupplierId, tenantId, deletedAt: null }, select: { id: true } });
      if (!sup) { res.status(400).json({ error: 'El proveedor seleccionado no pertenece a este comercio' }); return; }
    }
    const nextIsService = data.isService ?? existing.isService;
    const nextHasVariants = nextIsService
      ? false
      : (data.hasVariants !== undefined ? data.hasVariants : existing.hasVariants);
    const totalVariantStock =
      nextHasVariants && rawVariants !== undefined
        ? rawVariants.reduce((acc, v) => acc + Math.max(0, v.stock ?? 0), 0)
        : undefined;

    const cleanData = {
      ...productFields,
      ...(productFields.sku !== undefined ? { sku: productFields.sku?.trim() || null } : {}),
      ...(productFields.barcode !== undefined ? { barcode: productFields.barcode?.trim() || null } : {}),
      ...computedPricePatch,
      ...(data.hasVariants !== undefined || nextIsService ? { hasVariants: nextHasVariants } : {}),
      ...(totalVariantStock !== undefined ? { stock: totalVariantStock } : {}),
      ...(isGastroInventory ? { isInternalSupply: true, showInMenu: false } : {}),
      ...(data.extraCategoryIds !== undefined
        ? { extraCategoryIds: Array.from(new Set(data.extraCategoryIds.filter((id) => id && id !== nextCatId))) }
        : {}),
    };

    const updated = await prisma.$transaction(async (tx) => {
      await tx.product.update({ where: { id: req.params.id }, data: cleanData });

      if (rawVariants !== undefined) {
        if (!nextHasVariants) {
          await tx.productVariant.updateMany({
            where: { tenantId, productId: req.params.id },
            data: { isActive: false },
          });
        } else {
          const keepIds = rawVariants.map((v) => v.id).filter((id): id is string => Boolean(id));
          await tx.productVariant.updateMany({
            where: {
              tenantId,
              productId: req.params.id,
              ...(keepIds.length > 0 ? { id: { notIn: keepIds } } : {}),
            },
            data: { isActive: false },
          });
          for (const v of rawVariants) {
            if (v.id) {
              await tx.productVariant.updateMany({
                where: { id: v.id, tenantId, productId: req.params.id },
                data: {
                  name: v.name,
                  attributes: (v.attributes ?? undefined) as any,
                  sku: v.sku || null,
                  barcode: v.barcode || null,
                  price: v.price ?? null,
                  costPrice: v.costPrice ?? null,
                  stock: Math.max(0, v.stock ?? 0),
                  minStock: Math.max(0, v.minStock ?? 0),
                  isActive: true,
                },
              });
            } else {
              await tx.productVariant.create({
                data: {
                  tenantId,
                  productId: req.params.id,
                  name: v.name,
                  attributes: (v.attributes ?? undefined) as any,
                  sku: v.sku || null,
                  barcode: v.barcode || null,
                  price: v.price ?? null,
                  costPrice: v.costPrice ?? null,
                  stock: Math.max(0, v.stock ?? 0),
                  minStock: Math.max(0, v.minStock ?? 0),
                },
              });
            }
          }
        }
      }

      if (rawPriceOverrides !== undefined) {
        await tx.productPrice.deleteMany({ where: { tenantId, productId: req.params.id } });
        if (rawPriceOverrides.length > 0) {
          const validLists = await tx.priceList.findMany({
            where: { tenantId, id: { in: rawPriceOverrides.map((o) => o.priceListId) } },
            select: { id: true },
          });
          const validSet = new Set(validLists.map((l) => l.id));
          const rows = rawPriceOverrides.filter((o) => validSet.has(o.priceListId));
          if (rows.length > 0) {
            await tx.productPrice.createMany({
              data: rows.map((o) => ({
                tenantId,
                productId: req.params.id,
                priceListId: o.priceListId,
                price: o.price ?? 0,
                marginPct: o.marginPct ?? null,
              })),
            });
          }
        }
      }

      return tx.product.findUniqueOrThrow({
        where: { id: req.params.id },
        include: {
          category: true,
          variants: { where: { isActive: true }, orderBy: { createdAt: 'asc' } },
          priceEntries: { select: { priceListId: true, price: true, marginPct: true } },
        },
      });
    });
    if (updated.isService || existing.isService) {
      await syncInventoryProductToService(tenantId, updated, existing.name).catch(() => {});
    }
    if (data.costPrice !== undefined) {
      await recalculateRecipeCostsForIngredientsTx(prisma, tenantId, [updated.id]).catch(() => {});
    }
    await prisma.auditLog.create({
      data: {
        tenantId,
        userId,
        action: 'UPDATE',
        entity: 'Product',
        entityId: updated.id,
        oldValues: existing as object,
        newValues: updated as object,
      },
    });
    void publishNetworkRealtime(tenantId, 'menu:updated', updated.id);
    res.json(updated);
  } catch (err: unknown) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: 'Datos inválidos', details: err.errors });
      return;
    }
    if ((err as any)?.code === 'P2002') {
      res.status(409).json({ error: 'Ya existe otro producto con ese SKU o código de barras en tu catálogo' });
      return;
    }
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// DELETE /api/products/:id — Soft delete
router.delete('/:id', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const existing = await prisma.product.findFirst({ where: { id: req.params.id, tenantId } });
    if (!existing) { res.status(404).json({ error: 'Producto no encontrado' }); return; }
    await prisma.product.update({ where: { id: req.params.id }, data: { isActive: false, deletedAt: new Date() } });
    if (existing.isService) {
      await syncInventoryProductToService(tenantId, { ...existing, isActive: false, deletedAt: new Date() }, existing.name).catch(() => {});
    }
    await prisma.auditLog.create({
      data: {
        tenantId,
        userId,
        action: 'DELETE',
        entity: 'Product',
        entityId: req.params.id,
        oldValues: existing as object,
      },
    });
    res.status(204).send();
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// POST /api/products/:id/restore — Restaurar producto eliminado (Undo)
router.post('/:id/restore', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const existing = await prisma.product.findFirst({ where: { id: req.params.id, tenantId } });
    if (!existing) { res.status(404).json({ error: 'Producto no encontrado' }); return; }
    const restored = await prisma.product.update({
      where: { id: req.params.id },
      data: { isActive: true, deletedAt: null },
      include: { category: true },
    });
    await prisma.auditLog.create({
      data: { tenantId, userId, action: 'RESTORE', entity: 'Product', entityId: restored.id },
    });
    res.json(restored);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// GET /api/products/:id/recipe — Obtener receta / escandallo + costo y margen
router.get('/:id/recipe', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const product = await prisma.product.findFirst({
      where: { id: req.params.id, tenantId, deletedAt: null },
      select: { id: true, name: true, price: true },
    });
    if (!product) { res.status(404).json({ error: 'Producto no encontrado' }); return; }

    const ingredients = await prisma.recipeIngredient.findMany({
      where: { tenantId, productId: product.id },
      include: {
        ingredient: {
          select: { id: true, name: true, costPrice: true, price: true, stock: true, minStock: true, unit: true, isInternalSupply: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    const totalCost = ingredients.reduce(
      (sum, row) => sum + Number(row.quantity) * Number(row.ingredient.costPrice ?? row.ingredient.price ?? 0),
      0,
    );
    const salePrice = Number(product.price);
    const marginAmount = salePrice - totalCost;
    const marginPct = salePrice > 0 ? Math.round((marginAmount / salePrice) * 1000) / 10 : 0;

    res.json({
      productId: product.id,
      ingredients: ingredients.map((r) => ({
        id: r.id,
        ingredientId: r.ingredientId,
        quantity: Number(r.quantity),
        unit: r.unit,
        ingredient: r.ingredient,
      })),
      totalCost: Math.round(totalCost * 100) / 100,
      salePrice,
      marginAmount: Math.round(marginAmount * 100) / 100,
      marginPct,
    });
  } catch (err) {
    console.error('[Product recipe GET]', err);
    res.status(500).json({ error: 'Error al obtener receta' });
  }
});

// PUT /api/products/:id/recipe — Guardar receta / escandallo completo de un producto
const recipeSaveSchema = z.object({
  ingredients: z.array(z.object({
    ingredientId: z.string().cuid(),
    quantity: z.number().positive(),
    unit: z.string().trim().max(12).optional().default('u'),
  })).max(50),
});

router.put('/:id/recipe', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const product = await prisma.product.findFirst({
      where: { id: req.params.id, tenantId, deletedAt: null },
      select: { id: true, price: true },
    });
    if (!product) { res.status(404).json({ error: 'Producto no encontrado' }); return; }

    const { ingredients } = recipeSaveSchema.parse(req.body);
    if (ingredients.some((i) => i.ingredientId === product.id)) {
      res.status(400).json({ error: 'Un producto no puede ser insumo de sí mismo' });
      return;
    }
    const validIngredients = ingredients;
    const ingIds = Array.from(new Set(validIngredients.map((i) => i.ingredientId)));
    if (ingIds.length > 0) {
      const found = await prisma.product.findMany({
        where: { id: { in: ingIds }, tenantId, deletedAt: null },
        select: { id: true, costPrice: true, price: true },
      });
      if (found.length !== ingIds.length) {
        res.status(400).json({ error: 'Uno o más insumos no existen en tu catálogo' });
        return;
      }

      // Detección de ciclos multi-salto (A -> B -> C -> A)
      const existingEdges = await prisma.recipeIngredient.findMany({
        where: { tenantId, productId: { not: product.id } },
        select: { productId: true, ingredientId: true },
      });
      const adj = new Map<string, string[]>();
      for (const e of existingEdges) {
        const list = adj.get(e.productId) ?? [];
        list.push(e.ingredientId);
        adj.set(e.productId, list);
      }
      adj.set(product.id, ingIds);
      const visited = new Set<string>();
      const stack = [...ingIds];
      while (stack.length > 0) {
        const curr = stack.pop()!;
        if (curr === product.id) {
          res.status(400).json({ error: 'No se puede guardar la receta porque genera una referencia circular entre productos.' });
          return;
        }
        if (visited.has(curr)) continue;
        visited.add(curr);
        for (const nxt of adj.get(curr) ?? []) stack.push(nxt);
      }
      const totalCost = validIngredients.reduce((s, item) => {
        const ref = found.find((f) => f.id === item.ingredientId);
        return s + item.quantity * Number(ref?.costPrice ?? ref?.price ?? 0);
      }, 0);

      await prisma.$transaction([
        prisma.recipeIngredient.deleteMany({ where: { tenantId, productId: product.id } }),
        prisma.recipeIngredient.createMany({
          data: validIngredients.map((i) => ({
            tenantId,
            productId: product.id,
            ingredientId: i.ingredientId,
            quantity: i.quantity,
            unit: i.unit || 'u',
          })),
        }),
        prisma.product.update({
          where: { id: product.id },
          data: { costPrice: Math.round(totalCost * 100) / 100 },
        }),
      ]);
    } else {
      await prisma.recipeIngredient.deleteMany({ where: { tenantId, productId: product.id } });
    }

    res.json({ ok: true });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos de receta inválidos' }); return; }
    console.error('[Product recipe PUT]', err);
    res.status(500).json({ error: 'Error al guardar receta' });
  }
});

export default router;
