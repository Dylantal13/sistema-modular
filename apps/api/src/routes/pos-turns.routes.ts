import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import { realtimeBus } from '../lib/realtime';

const router = Router();
router.use(authenticate, tenantGuard);

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

// GET /api/pos-turns/today — Cola de turnos del día del POS
router.get('/today', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const today = startOfToday();

    const turns = await prisma.sale.findMany({
      where: {
        tenantId,
        deletedAt: null,
        createdAt: { gte: today },
        turnNumber: { not: null },
      },
      select: {
        id: true,
        turnNumber: true,
        turnStatus: true,
        total: true,
        paymentMethod: true,
        notes: true,
        createdAt: true,
        user: { select: { name: true } },
        items: { select: { quantity: true, product: { select: { name: true } } } },
      },
      orderBy: { turnNumber: 'asc' },
    });

    const called = turns.filter((t) => t.turnStatus === 'CALLED');
    const waiting = turns.filter((t) => t.turnStatus === 'WAITING');
    const completed = turns.filter((t) => t.turnStatus === 'COMPLETED');
    const maxTurn = turns.reduce((m, t) => Math.max(m, t.turnNumber ?? 0), 0);

    res.json({
      currentCalled: called[called.length - 1] ?? null,
      called,
      waiting,
      completedCount: completed.length,
      nextTurnNumber: maxTurn + 1,
    });
  } catch (err) {
    console.error('[POS Turns GET]', err);
    res.status(500).json({ error: 'Error al cargar turnos del día' });
  }
});

// POST /api/pos-turns/next — Completa el turno actual en llamado y llama al siguiente en espera
router.post('/next', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const today = startOfToday();

    const result = await prisma.$transaction(async (tx) => {
      // Marcar los actualmente CALLED como COMPLETED
      await tx.sale.updateMany({
        where: { tenantId, deletedAt: null, createdAt: { gte: today }, turnStatus: 'CALLED' },
        data: { turnStatus: 'COMPLETED' },
      });

      // Buscar el primer WAITING del día
      const nextWaiting = await tx.sale.findFirst({
        where: { tenantId, deletedAt: null, createdAt: { gte: today }, turnStatus: 'WAITING', turnNumber: { not: null } },
        orderBy: { turnNumber: 'asc' },
        select: { id: true, turnNumber: true },
      });

      if (!nextWaiting) return { called: null };

      const updated = await tx.sale.update({
        where: { id: nextWaiting.id },
        data: { turnStatus: 'CALLED' },
        select: { id: true, turnNumber: true, turnStatus: true },
      });
      return { called: updated };
    });

    realtimeBus.publish(tenantId, 'kds:updated', { actorId: userId, meta: { turnCalled: result.called?.turnNumber ?? null } });
    res.json(result);
  } catch (err) {
    console.error('[POS Turns next POST]', err);
    res.status(500).json({ error: 'Error al avanzar turno' });
  }
});

// PATCH /api/pos-turns/:saleId — Cambiar estado puntual de un turno (WAITING | CALLED | COMPLETED)
router.patch('/:saleId', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const { turnStatus } = z.object({
      turnStatus: z.enum(['WAITING', 'CALLED', 'COMPLETED']),
    }).parse(req.body);

    const sale = await prisma.sale.findFirst({
      where: { id: req.params.saleId, tenantId, deletedAt: null, turnNumber: { not: null } },
    });
    if (!sale) { res.status(404).json({ error: 'Turno no encontrado' }); return; }

    const updated = await prisma.sale.update({
      where: { id: sale.id },
      data: { turnStatus },
      select: { id: true, turnNumber: true, turnStatus: true },
    });

    realtimeBus.publish(tenantId, 'kds:updated', { entityId: sale.id, actorId: userId });
    res.json(updated);
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Estado de turno inválido' }); return; }
    console.error('[POS Turns PATCH]', err);
    res.status(500).json({ error: 'Error al actualizar turno' });
  }
});

export default router;
