import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import { requirePermission } from '../lib/permissions';
import { realtimeBus } from '../lib/realtime';

const router = Router();
router.use(authenticate, tenantGuard);

/** Helper: agrega pagos mixtos/individuales en los buckets de caja */
function aggregateRegisterPayments(
  sales: Array<{
    paymentMethod: string;
    total: unknown;
    payments?: Array<{ method: string; amount: unknown }>;
  }>,
) {
  const salesByMethod: Record<string, { total: number; count: number }> = {
    CASH:           { total: 0, count: 0 },
    CARD:           { total: 0, count: 0 },
    TRANSFER:       { total: 0, count: 0 },
    CREDIT_ACCOUNT: { total: 0, count: 0 },
    VOUCHER:        { total: 0, count: 0 },
  };

  for (const sale of sales) {
    const splits = sale.payments ?? [];
    if (splits.length > 0) {
      const seenBuckets = new Set<string>();
      for (const sp of splits) {
        const amt = Number(sp.amount ?? 0);
        let bucket = 'TRANSFER';
        if (sp.method === 'CASH') bucket = 'CASH';
        else if (sp.method === 'DEBIT' || sp.method === 'CREDIT' || sp.method === 'CARD') bucket = 'CARD';
        else if (sp.method === 'CREDIT_ACCOUNT') bucket = 'CREDIT_ACCOUNT';
        else if (sp.method === 'VOUCHER') bucket = 'VOUCHER';
        salesByMethod[bucket].total = Math.round((salesByMethod[bucket].total + amt) * 100) / 100;
        if (!seenBuckets.has(bucket)) {
          salesByMethod[bucket].count += 1;
          seenBuckets.add(bucket);
        }
      }
    } else {
      const bucket = salesByMethod[sale.paymentMethod] ? sale.paymentMethod : 'TRANSFER';
      salesByMethod[bucket].total = Math.round((salesByMethod[bucket].total + Number(sale.total ?? 0)) * 100) / 100;
      salesByMethod[bucket].count += 1;
    }
  }

  return salesByMethod;
}

async function enrichRegister(tenantId: string, register: any, openCount: number) {
  // si es la única caja abierta, también incluimos ventas legacy con cashRegisterId = null desde openedAt.
  const saleWhere =
    openCount <= 1
      ? {
          tenantId,
          deletedAt: null,
          OR: [
            { cashRegisterId: register.id },
            { cashRegisterId: null, createdAt: { gte: register.openedAt } },
          ],
        }
      : { tenantId, deletedAt: null, cashRegisterId: register.id };

  const sales = await prisma.sale.findMany({
    where: saleWhere,
    select: {
      paymentMethod: true,
      total: true,
      payments: { select: { method: true, amount: true } },
    },
  });

  const salesByMethod = aggregateRegisterPayments(sales);
  const salesCountTotal = sales.length;

  const movIn = register.movements.filter((m: any) => m.type === 'IN').reduce((a: number, m: any) => a + Number(m.amount), 0);
  const movOut = register.movements.filter((m: any) => m.type === 'OUT').reduce((a: number, m: any) => a + Number(m.amount), 0);
  const totalSales = Math.round(Object.values(salesByMethod).reduce((a, v) => a + v.total, 0) * 100) / 100;
  const expectedAmount = Math.round((Number(register.openingAmount) + salesByMethod.CASH.total + movIn - movOut) * 100) / 100;

  return {
    ...register,
    salesByMethod,
    totalSales,
    totalSalesCount: salesCountTotal,
    expectedAmount,
    movIn,
    movOut,
  };
}

// ── TERMINALES DE CAJA (Caja 1, Caja 2, Barra, etc.) ────────────────────────

// GET /api/caja/terminals — Lista puestos de caja (crea "Caja 1" por defecto si no hay)
router.get('/terminals', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    let terminals = await prisma.cashTerminal.findMany({
      where: { tenantId, isActive: true },
      orderBy: { createdAt: 'asc' },
    });
    if (terminals.length === 0) {
      const created = await prisma.cashTerminal.create({
        data: { tenantId, name: 'Caja 1', code: 'C1' },
      });
      terminals = [created];
    }
    res.json(terminals);
  } catch (err) {
    console.error('[Caja terminals GET]', err);
    res.status(500).json({ error: 'Error al cargar terminales de caja' });
  }
});

// POST /api/caja/terminals — Crear nuevo puesto de caja (Caja 2, Barra, etc.)
router.post('/terminals', requirePermission('manage_cash'), async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const { name, code } = z.object({
      name: z.string().trim().min(1).max(40),
      code: z.string().trim().max(12).optional(),
    }).parse(req.body);

    const terminal = await prisma.cashTerminal.upsert({
      where: { tenantId_name: { tenantId, name } },
      update: { isActive: true, ...(code ? { code } : {}) },
      create: { tenantId, name, code: code || name.slice(0, 3).toUpperCase() },
    });
    realtimeBus.publish(tenantId, 'cash:updated', { entityId: terminal.id });
    res.status(201).json(terminal);
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Nombre inválido' }); return; }
    console.error('[Caja terminals POST]', err);
    res.status(500).json({ error: 'Error al crear terminal de caja' });
  }
});

// DELETE /api/caja/terminals/:id — Desactivar puesto de caja
router.delete('/terminals/:id', requirePermission('manage_cash'), async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const open = await prisma.cashRegister.findFirst({
      where: { tenantId, terminalId: req.params.id, status: 'OPEN' },
    });
    if (open) {
      res.status(409).json({ error: 'Cerrá el turno abierto en esta caja antes de eliminarla' });
      return;
    }
    await prisma.cashTerminal.updateMany({
      where: { id: req.params.id, tenantId },
      data: { isActive: false },
    });
    res.json({ ok: true });
  } catch (err) {
    console.error('[Caja terminals DELETE]', err);
    res.status(500).json({ error: 'Error al desactivar terminal' });
  }
});

// ── MULTI-CAJA CONCURRENTE ──────────────────────────────────────────────────

// GET /api/caja/open-list — Todas las cajas abiertas en simultáneo + consolidado
router.get('/open-list', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const openRegisters = await prisma.cashRegister.findMany({
      where: { tenantId, status: 'OPEN' },
      include: {
        terminal: { select: { id: true, name: true, code: true } },
        openedBy: { select: { id: true, name: true } },
        closedBy: { select: { id: true, name: true } },
        movements: { orderBy: { createdAt: 'desc' } },
      },
      orderBy: { openedAt: 'asc' },
    });

    const enriched = await Promise.all(
      openRegisters.map((r) => enrichRegister(tenantId, r, openRegisters.length)),
    );

    const consolidated = enriched.reduce(
      (acc, r) => ({
        openCount: acc.openCount + 1,
        openingAmount: acc.openingAmount + Number(r.openingAmount),
        cashSales: acc.cashSales + r.salesByMethod.CASH.total,
        cardSales: acc.cardSales + r.salesByMethod.CARD.total,
        transferSales: acc.transferSales + r.salesByMethod.TRANSFER.total,
        totalSales: acc.totalSales + r.totalSales,
        totalSalesCount: acc.totalSalesCount + r.totalSalesCount,
        movIn: acc.movIn + r.movIn,
        movOut: acc.movOut + r.movOut,
        expectedAmount: acc.expectedAmount + r.expectedAmount,
      }),
      {
        openCount: 0,
        openingAmount: 0,
        cashSales: 0,
        cardSales: 0,
        transferSales: 0,
        totalSales: 0,
        totalSalesCount: 0,
        movIn: 0,
        movOut: 0,
        expectedAmount: 0,
      },
    );

    res.json({ registers: enriched, consolidated });
  } catch (err) {
    console.error('[Caja open-list GET]', err);
    res.status(500).json({ error: 'Error al cargar cajas abiertas' });
  }
});

// GET /api/caja/current — Caja abierta (compatible hacia atrás; acepta ?registerId= o ?terminalId=)
router.get('/current', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const registerId = typeof req.query.registerId === 'string' ? req.query.registerId : undefined;
    const terminalId = typeof req.query.terminalId === 'string' ? req.query.terminalId : undefined;

    const [openCount, register] = await Promise.all([
      prisma.cashRegister.count({ where: { tenantId, status: 'OPEN' } }),
      prisma.cashRegister.findFirst({
        where: {
          tenantId,
          status: 'OPEN',
          ...(registerId ? { id: registerId } : {}),
          ...(terminalId ? { terminalId } : {}),
        },
        include: {
          terminal: { select: { id: true, name: true, code: true } },
          openedBy: { select: { name: true } },
          closedBy: { select: { name: true } },
          movements: { orderBy: { createdAt: 'desc' } },
        },
        orderBy: { openedAt: 'asc' },
      }),
    ]);

    if (!register) { res.json(null); return; }
    const enriched = await enrichRegister(tenantId, register, openCount);
    res.json(enriched);
  } catch (err: unknown) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// GET /api/caja/history — Historial de cajas cerradas (con trazabilidad de quién cerró y desglose por cajero)
router.get('/history', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const registers = await prisma.cashRegister.findMany({
      where: { tenantId, status: 'CLOSED' },
      include: {
        terminal: { select: { id: true, name: true, code: true } },
        openedBy: { select: { name: true, role: true } },
        closedBy: { select: { name: true, role: true } },
      },
      orderBy: { openedAt: 'desc' },
      take: 60,
    });

    const registerIds = registers.map((r) => r.id);
    const salesByRegister = registerIds.length > 0
      ? await prisma.sale.findMany({
          where: {
            tenantId,
            deletedAt: null,
            cashRegisterId: { in: registerIds },
          },
          select: {
            cashRegisterId: true,
            total: true,
            createdAt: true,
            user: { select: { id: true, name: true, role: true } },
          },
          orderBy: { createdAt: 'desc' },
        })
      : [];

    const byReg = new Map<string, {
      lastActiveCashier: { name: string; role: string } | null;
      byUser: Map<string, { name: string; role: string; count: number; total: number }>;
    }>();

    for (const s of salesByRegister) {
      if (!s.cashRegisterId || !s.user) continue;
      let entry = byReg.get(s.cashRegisterId);
      if (!entry) {
        entry = { lastActiveCashier: { name: s.user.name, role: s.user.role }, byUser: new Map() };
        byReg.set(s.cashRegisterId, entry);
      }
      const prev = entry.byUser.get(s.user.id);
      if (prev) {
        prev.count += 1;
        prev.total += Number(s.total);
      } else {
        entry.byUser.set(s.user.id, {
          name: s.user.name,
          role: s.user.role,
          count: 1,
          total: Number(s.total),
        });
      }
    }

    const enriched = registers.map((r) => {
      const stats = byReg.get(r.id);
      const isAutoClosed = !r.closedById;
      return {
        ...r,
        isAutoClosed,
        lastActiveCashier: stats?.lastActiveCashier ?? null,
        cashierSummary: stats ? Array.from(stats.byUser.values()).sort((a, b) => b.total - a.total) : [],
      };
    });

    res.json(enriched);
  } catch (err: unknown) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// POST /api/caja/open — Abrir una caja (soporta múltiples cajas abiertas en simultáneo por terminal)
router.post('/open', requirePermission('manage_cash'), async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const schema = z.object({
      openingAmount: z.number().min(0),
      terminalId: z.string().optional(),
      terminalName: z.string().trim().max(40).optional(),
      notes: z.string().optional(),
    });
    const { openingAmount, terminalId, terminalName, notes } = schema.parse(req.body);

    let resolvedTerminalId: string | null = null;
    let resolvedTerminalName = terminalName || 'Caja 1';

    if (terminalId) {
      const term = await prisma.cashTerminal.findFirst({ where: { id: terminalId, tenantId, isActive: true } });
      if (!term) { res.status(404).json({ error: 'Terminal de caja no encontrada' }); return; }
      resolvedTerminalId = term.id;
      resolvedTerminalName = term.name;
    } else {
      const defaultTerm = await prisma.cashTerminal.upsert({
        where: { tenantId_name: { tenantId, name: resolvedTerminalName } },
        update: { isActive: true },
        create: { tenantId, name: resolvedTerminalName, code: resolvedTerminalName.slice(0, 3).toUpperCase() },
      });
      resolvedTerminalId = defaultTerm.id;
      resolvedTerminalName = defaultTerm.name;
    }

    // Lock transaccional por (tenantId, terminalId) para impedir doble apertura simultánea
    const register = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`cash_open:${tenantId}:${resolvedTerminalId}`}))`;
      const existing = await tx.cashRegister.findFirst({
        where: { tenantId, terminalId: resolvedTerminalId, status: 'OPEN' },
        select: { id: true },
      });
      if (existing) {
        return null;
      }
      return tx.cashRegister.create({
        data: {
          tenantId,
          terminalId: resolvedTerminalId,
          terminalName: resolvedTerminalName,
          openedById: userId,
          openingAmount,
          notes,
        },
        include: {
          terminal: { select: { id: true, name: true, code: true } },
          openedBy: { select: { name: true } },
          movements: true,
        },
      });
    });

    if (!register) {
      res.status(409).json({ error: `La caja "${resolvedTerminalName}" ya tiene un turno abierto.` });
      return;
    }

    await prisma.auditLog.create({
      data: {
        tenantId,
        userId,
        action: 'CREATE',
        entity: 'CashRegister',
        entityId: register.id,
        newValues: { openingAmount, terminalName: resolvedTerminalName, notes },
      },
    });

    realtimeBus.publish(tenantId, 'cash:updated', { entityId: register.id, actorId: userId });
    res.status(201).json(register);
  } catch (err: unknown) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// POST /api/caja/:id/close — Cerrar caja (arqueo individual por caja)
router.post('/:id/close', requirePermission('manage_cash'), async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const schema = z.object({
      closingAmount: z.number().min(0),
      notes: z.string().optional(),
    });
    const { closingAmount, notes } = schema.parse(req.body);

    const register = await prisma.cashRegister.findFirst({
      where: { id: req.params.id, tenantId, status: 'OPEN' },
    });
    if (!register) { res.status(404).json({ error: 'Caja no encontrada o ya cerrada.' }); return; }

    const openCount = await prisma.cashRegister.count({ where: { tenantId, status: 'OPEN' } });
    const saleWhere =
      openCount <= 1
        ? {
            tenantId,
            deletedAt: null,
            OR: [
              { cashRegisterId: register.id },
              { cashRegisterId: null, createdAt: { gte: register.openedAt } },
            ],
          }
        : { tenantId, deletedAt: null, cashRegisterId: register.id };

    const [shiftSales, movements] = await Promise.all([
      prisma.sale.findMany({
        where: saleWhere,
        select: {
          paymentMethod: true,
          total: true,
          payments: { select: { method: true, amount: true } },
        },
      }),
      prisma.cashMovement.findMany({ where: { cashRegisterId: register.id } }),
    ]);

    const aggClose = aggregateRegisterPayments(shiftSales);
    const salesTotal = aggClose.CASH.total;
    const movIn = movements.filter((m) => m.type === 'IN').reduce((s, m) => s + Number(m.amount), 0);
    const movOut = movements.filter((m) => m.type === 'OUT').reduce((s, m) => s + Number(m.amount), 0);
    const expectedAmount = Math.round((Number(register.openingAmount) + salesTotal + movIn - movOut) * 100) / 100;
    const difference = Math.round((closingAmount - expectedAmount) * 100) / 100;

    const closed = await prisma.$transaction(async (tx) => {
      const claim = await tx.cashRegister.updateMany({
        where: { id: register.id, tenantId, status: 'OPEN' },
        data: { closedById: userId, closingAmount, expectedAmount, difference, notes, status: 'CLOSED', closedAt: new Date() },
      });
      if (claim.count === 0) return null;
      return tx.cashRegister.findUnique({
        where: { id: register.id },
        include: {
          terminal: { select: { id: true, name: true, code: true } },
          openedBy: { select: { name: true } },
          closedBy: { select: { name: true } },
          movements: true,
        },
      });
    });
    if (!closed) {
      res.status(409).json({ error: 'Esta caja ya fue cerrada concurrentemente.' });
      return;
    }

    await prisma.auditLog.create({
      data: {
        tenantId,
        userId,
        action: 'UPDATE',
        entity: 'CashRegister',
        entityId: closed.id,
        newValues: { closingAmount, expectedAmount, difference, terminalName: register.terminalName, notes } as object,
      },
    });

    realtimeBus.publish(tenantId, 'cash:updated', { entityId: closed.id, actorId: userId });
    res.json(closed);
  } catch (err: unknown) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// GET /api/caja/:id/sales — Todas las ventas realizadas en este turno de caja
router.get('/:id/sales', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const register = await prisma.cashRegister.findFirst({
      where: { id: req.params.id, tenantId },
      select: { id: true, openedAt: true, closedAt: true, status: true },
    });
    if (!register) { res.status(404).json({ error: 'Caja no encontrada' }); return; }

    const endAt = register.closedAt ?? new Date();
    const linkedCount = await prisma.sale.count({ where: { tenantId, cashRegisterId: register.id, deletedAt: null } });

    const sales = await prisma.sale.findMany({
      where:
        linkedCount > 0
          ? { tenantId, deletedAt: null, cashRegisterId: register.id }
          : { tenantId, deletedAt: null, cashRegisterId: null, createdAt: { gte: register.openedAt, lte: endAt } },
      include: {
        user:  { select: { name: true } },
        items: { include: { product: { select: { name: true } } } },
        payments: { select: { method: true, amount: true, installments: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    const agg = aggregateRegisterPayments(sales);
    const summary = {
      count: sales.length,
      total: sales.reduce((s, v) => s + Number(v.total), 0),
      cash: agg.CASH.total,
      card: agg.CARD.total,
      transfer: agg.TRANSFER.total,
      creditAccount: agg.CREDIT_ACCOUNT.total,
    };

    res.json({ sales, summary });
  } catch (err) {
    console.error('[Caja sales GET]', err);
    res.status(500).json({ error: 'Error al cargar ventas de la caja' });
  }
});

// POST /api/caja/:id/movement — Registrar movimiento manual (entrada/salida)
router.post('/:id/movement', requirePermission('manage_cash'), async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const schema = z.object({
      type:        z.enum(['IN', 'OUT']),
      amount:      z.number().positive(),
      description: z.string().min(1).trim(),
    });
    const data = schema.parse(req.body);

    const register = await prisma.cashRegister.findFirst({ where: { id: req.params.id, tenantId, status: 'OPEN' } });
    if (!register) { res.status(404).json({ error: 'Caja no encontrada o cerrada.' }); return; }

    const movement = await prisma.cashMovement.create({
      data: {
        cashRegisterId: register.id,
        type: data.type,
        amount: data.amount,
        description: data.description,
      },
    });

    await prisma.auditLog.create({
      data: {
        tenantId,
        userId,
        action: 'CREATE',
        entity: 'CashMovement',
        entityId: movement.id,
        newValues: { cashRegisterId: register.id, type: data.type, amount: data.amount, description: data.description },
        ipAddress: req.ip,
      },
    });

    realtimeBus.publish(tenantId, 'cash:updated', { entityId: register.id, actorId: userId });
    res.status(201).json(movement);
  } catch (err: unknown) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// POST /api/caja/drawer-opened — Registra apertura manual del cajón de dinero en AuditLog
router.post('/drawer-opened', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.slice(0, 120) : 'Apertura manual desde POS/Caja';
    await prisma.auditLog.create({
      data: {
        tenantId,
        userId,
        action: 'OPEN_DRAWER',
        entity: 'CashRegister',
        newValues: { reason, at: new Date().toISOString() },
      },
    });
    res.json({ ok: true });
  } catch (err) {
    console.error('[Caja drawer-opened]', err);
    res.status(500).json({ error: 'Error al registrar apertura de cajón' });
  }
});

export default router;
