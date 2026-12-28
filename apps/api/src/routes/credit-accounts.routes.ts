import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, requireAdmin } from '../middleware/auth';
import { requireEmployeeModule } from '../middleware/employee-module.middleware';
import { tenantGuard } from '../middleware/tenant.middleware';
import { checkFeature } from '../middleware/feature.middleware';

const router = Router();
router.use(authenticate, tenantGuard);
router.use(checkFeature('hasCreditAccount'));

// GET /api/credit-accounts — listar cuentas corrientes con saldo
router.get('/', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limit = 20;
    const search = (req.query.search as string) || '';

    const where: any = { tenantId };
    if (search) {
      where.client = { name: { contains: search, mode: 'insensitive' } };
    }

    const [accounts, total] = await Promise.all([
      prisma.creditAccount.findMany({
        where,
        skip: (page - 1) * limit, take: limit,
        orderBy: { updatedAt: 'desc' },
        include: { client: { select: { id: true, name: true, email: true, phone: true } } },
      }),
      prisma.creditAccount.count({ where }),
    ]);

    res.json({ accounts, total, page, limit, totalPages: Math.ceil(total / limit) });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Error interno' }); }
});

// GET /api/credit-accounts/:id — movimientos de cuenta
router.get('/:id', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const account = await prisma.creditAccount.findFirst({
      where: { id: req.params.id, tenantId },
      include: {
        client: { select: { id: true, name: true, email: true } },
        movements: { take: 50, orderBy: { createdAt: 'desc' } },
      },
    });
    if (!account) { res.status(404).json({ error: 'Cuenta no encontrada' }); return; }
    res.json(account);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Error interno' }); }
});

// POST /api/credit-accounts — crear cuenta para un cliente
const createAccountSchema = z.object({
  clientId: z.string().min(1),
  limit: z.number().min(0).default(0),
});

router.post('/', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const { clientId, limit } = createAccountSchema.parse(req.body);
    const client = await prisma.client.findFirst({
      where: { id: clientId, tenantId, deletedAt: null },
      select: { id: true },
    });
    if (!client) { res.status(404).json({ error: 'Cliente no encontrado' }); return; }

    const existing = await prisma.creditAccount.findUnique({ where: { clientId } });
    if (existing) { res.status(400).json({ error: 'El cliente ya tiene cuenta corriente' }); return; }

    const account = await prisma.creditAccount.create({
      data: { tenantId, clientId, limit } as any,
    });
    res.status(201).json(account);
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error(err); res.status(500).json({ error: 'Error interno' });
  }
});

// POST /api/credit-accounts/:clientId/charge — registrar cargo (venta a crédito)
const chargeSchema = z.object({
  amount: z.number().positive(),
  saleId: z.string().optional(),
  description: z.string().optional(),
});

router.post('/:clientId/charge', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const { clientId } = req.params;
    const { amount, saleId, description } = chargeSchema.parse(req.body);

    const movement = await prisma.$transaction(async (tx) => {
      const client = await tx.client.findFirst({ where: { id: clientId, tenantId, deletedAt: null }, select: { id: true } });
      if (!client) throw new Error('CLIENTE_NO_ENCONTRADO');

      if (saleId) {
        const sale = await tx.sale.findFirst({ where: { id: saleId, tenantId, deletedAt: null }, select: { id: true } });
        if (!sale) throw new Error('VENTA_NO_ENCONTRADA');
      }

      const account = await tx.creditAccount.findFirst({ where: { clientId, tenantId } });
      if (!account) throw new Error('CUENTA_NO_ENCONTRADA');

      const newBalance = Number(account.balance) + amount;
      if (Number(account.limit) > 0 && newBalance > Number(account.limit)) {
        throw new Error('EXCEDE_LIMITE');
      }

      await tx.creditAccount.update({ where: { id: account.id }, data: { balance: newBalance } as any });

      return tx.creditMovement.create({
        data: { creditAccountId: account.id, type: 'CHARGE', amount, description, saleId } as any,
      });
    });

    res.status(201).json(movement);
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    if (err instanceof Error && err.message === 'CLIENTE_NO_ENCONTRADO') { res.status(404).json({ error: 'Cliente no encontrado' }); return; }
    if (err instanceof Error && err.message === 'VENTA_NO_ENCONTRADA') { res.status(404).json({ error: 'Venta no encontrada' }); return; }
    if (err instanceof Error && err.message === 'CUENTA_NO_ENCONTRADA') { res.status(404).json({ error: 'Cuenta no encontrada' }); return; }
    if (err instanceof Error && err.message === 'EXCEDE_LIMITE') { res.status(400).json({ error: 'Excede el límite de crédito' }); return; }
    console.error(err); res.status(500).json({ error: 'Error interno' });
  }
});

// POST /api/credit-accounts/:clientId/payment — registrar pago
const paymentSchema = z.object({
  amount: z.number().positive(),
  method: z.string().default('CASH'),
  reference: z.string().optional(),
  notes: z.string().optional(),
});

router.post('/:clientId/payment', requireEmployeeModule('hasCreditAccount'), async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const { clientId } = req.params;
    const { amount, method, reference, notes } = paymentSchema.parse(req.body);

    const result = await prisma.$transaction(async (tx) => {
      const client = await tx.client.findFirst({ where: { id: clientId, tenantId } });
      if (!client) throw new Error('CLIENTE_NO_ENCONTRADO');

      const account = await tx.creditAccount.findFirst({ where: { clientId, tenantId } });
      if (!account) throw new Error('CUENTA_NO_ENCONTRADA');

      const newBalance = Math.max(0, Number(account.balance) - amount);

      await tx.creditAccount.update({ where: { id: account.id }, data: { balance: newBalance } as any });

      const movement = await tx.creditMovement.create({
        data: { creditAccountId: account.id, type: 'PAYMENT', amount, description: notes || 'Pago recibido' } as any,
      });

      await tx.payment.create({
        data: { tenantId, clientId, userId, amount, method, reference, notes } as any,
      });

      return { newBalance, movement };
    });

    res.json({ ok: true, newBalance: result.newBalance });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    if (err instanceof Error && err.message === 'CLIENTE_NO_ENCONTRADO') { res.status(404).json({ error: 'Cliente no encontrado' }); return; }
    if (err instanceof Error && err.message === 'CUENTA_NO_ENCONTRADA') { res.status(404).json({ error: 'Cuenta no encontrada' }); return; }
    console.error(err); res.status(500).json({ error: 'Error interno' });
  }
});

export default router;
