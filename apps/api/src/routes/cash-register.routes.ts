import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';

const router = Router();
router.use(authenticate, tenantGuard);

// GET /api/caja/current — Caja actualmente abierta del tenant
router.get('/current', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const register = await prisma.cashRegister.findFirst({
      where: { tenantId, status: 'OPEN' },
      include: {
        openedBy: { select: { name: true } },
        closedBy: { select: { name: true } },
        movements: { orderBy: { createdAt: 'desc' } },
      },
    });

    if (!register) { res.json(null); return; }

    // Real-time sales stats since this register opened (3 queries, not N+1)
    const [salesByMethodRaw, salesCountTotal] = await Promise.all([
      prisma.sale.groupBy({
        by: ['paymentMethod'],
        where: { tenantId, createdAt: { gte: register.openedAt } },
        _sum: { total: true },
        _count: { id: true },
      }),
      prisma.sale.count({ where: { tenantId, createdAt: { gte: register.openedAt } } }),
    ]);

    const salesByMethod: Record<string, { total: number; count: number }> = {
      CASH:     { total: 0, count: 0 },
      CARD:     { total: 0, count: 0 },
      TRANSFER: { total: 0, count: 0 },
    };
    for (const s of salesByMethodRaw) {
      salesByMethod[s.paymentMethod] = {
        total: Number(s._sum.total ?? 0),
        count: s._count.id,
      };
    }

    const movIn       = register.movements.filter((m) => m.type === 'IN').reduce((a, m) => a + Number(m.amount), 0);
    const movOut      = register.movements.filter((m) => m.type === 'OUT').reduce((a, m) => a + Number(m.amount), 0);
    const totalSales  = Object.values(salesByMethod).reduce((a, v) => a + v.total, 0);
    const expectedAmount = Number(register.openingAmount) + salesByMethod.CASH.total + movIn - movOut;

    res.json({
      ...register,
      salesByMethod,
      totalSales,
      totalSalesCount: salesCountTotal,
      expectedAmount,  // override null DB field with computed live value
      movIn,
      movOut,
    });
  } catch (err: unknown) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// GET /api/caja/history — Historial de cajas cerradas
router.get('/history', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const registers = await prisma.cashRegister.findMany({
      where: { tenantId, status: 'CLOSED' },
      include: {
        openedBy: { select: { name: true } },
        closedBy: { select: { name: true } },
      },
      orderBy: { openedAt: 'desc' },
      take: 50,
    });
    res.json(registers);
  } catch (err: unknown) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// POST /api/caja/open — Abrir caja
router.post('/open', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const schema = z.object({
      openingAmount: z.number().min(0),
      notes: z.string().optional(),
    });
    const { openingAmount, notes } = schema.parse(req.body);

    // Solo puede haber una caja abierta por tenant
    const existing = await prisma.cashRegister.findFirst({ where: { tenantId, status: 'OPEN' } });
    if (existing) { res.status(409).json({ error: 'Ya hay una caja abierta.' }); return; }

    const register = await prisma.cashRegister.create({
      data: { tenantId, openedById: userId, openingAmount, notes },
      include: { openedBy: { select: { name: true } }, movements: true },
    });

    await prisma.auditLog.create({
      data: { tenantId, userId, action: 'CREATE', entity: 'CashRegister', entityId: register.id, newValues: { openingAmount, notes } },
    });

    res.status(201).json(register);
  } catch (err: unknown) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// POST /api/caja/:id/close — Cerrar caja (arqueo)
router.post('/:id/close', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const schema = z.object({
      closingAmount: z.number().min(0),
      notes: z.string().optional(),
    });
    const { closingAmount, notes } = schema.parse(req.body);

    const register = await prisma.cashRegister.findFirst({ where: { id: req.params.id, tenantId, status: 'OPEN' } });
    if (!register) { res.status(404).json({ error: 'Caja no encontrada o ya cerrada.' }); return; }

    // Calculate expected: opening + cash sales + manual IN movements - manual OUT movements
    const [cashSales, movements] = await Promise.all([
      prisma.sale.aggregate({
        where: { tenantId, paymentMethod: 'CASH', createdAt: { gte: register.openedAt } },
        _sum: { total: true },
      }),
      prisma.cashMovement.findMany({ where: { cashRegisterId: register.id } }),
    ]);

    const salesTotal  = Number(cashSales._sum.total ?? 0);
    const movIn       = movements.filter((m) => m.type === 'IN').reduce((s, m) => s + Number(m.amount), 0);
    const movOut      = movements.filter((m) => m.type === 'OUT').reduce((s, m) => s + Number(m.amount), 0);
    const expectedAmount = Number(register.openingAmount) + salesTotal + movIn - movOut;
    const difference  = closingAmount - expectedAmount;

    const closed = await prisma.cashRegister.update({
      where: { id: register.id },
      data: { closedById: userId, closingAmount, expectedAmount, difference, notes, status: 'CLOSED', closedAt: new Date() },
      include: {
        openedBy: { select: { name: true } },
        closedBy: { select: { name: true } },
        movements: true,
      },
    });

    await prisma.auditLog.create({
      data: { tenantId, userId, action: 'UPDATE', entity: 'CashRegister', entityId: closed.id, newValues: { closingAmount, expectedAmount, difference, notes } as object },
    });

    res.json(closed);
  } catch (err: unknown) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// GET /api/caja/:id/sales — Todas las ventas realizadas durante ese turno de caja
router.get('/:id/sales', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const register = await prisma.cashRegister.findFirst({
      where: { id: req.params.id, tenantId },
      select: { id: true, openedAt: true, closedAt: true, status: true },
    });
    if (!register) { res.status(404).json({ error: 'Caja no encontrada' }); return; }

    const endAt = register.closedAt ?? new Date();
    const sales = await prisma.sale.findMany({
      where: {
        tenantId,
        createdAt: { gte: register.openedAt, lte: endAt },
      },
      include: {
        user:  { select: { name: true } },
        items: { include: { product: { select: { name: true } } } },
      },
      orderBy: { createdAt: 'desc' },
    });

    const summary = {
      count: sales.length,
      total: sales.reduce((s, v) => s + Number(v.total), 0),
      cash: sales.filter((v) => v.paymentMethod === 'CASH').reduce((s, v) => s + Number(v.total), 0),
      card: sales.filter((v) => v.paymentMethod === 'CARD').reduce((s, v) => s + Number(v.total), 0),
      transfer: sales.filter((v) => v.paymentMethod === 'TRANSFER').reduce((s, v) => s + Number(v.total), 0),
    };

    res.json({ sales, summary });
  } catch (err) {
    console.error('[Caja sales GET]', err);
    res.status(500).json({ error: 'Error al cargar ventas de la caja' });
  }
});

// POST /api/caja/:id/movement — Registrar movimiento manual (entrada/salida)
router.post('/:id/movement', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const schema = z.object({
      type:        z.enum(['IN', 'OUT']),
      amount:      z.number().positive(),
      description: z.string().min(1).trim(),
    });
    const data = schema.parse(req.body);

    const register = await prisma.cashRegister.findFirst({ where: { id: req.params.id, tenantId, status: 'OPEN' } });
    if (!register) { res.status(404).json({ error: 'Caja no encontrada o cerrada.' }); return; }

    const movement = await prisma.cashMovement.create({
      data: { cashRegisterId: register.id, ...data } as any,
    });

    res.status(201).json(movement);
  } catch (err: unknown) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

export default router;
