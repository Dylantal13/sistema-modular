import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import { checkFeature } from '../middleware/feature.middleware';

const router = Router();
router.use(authenticate, tenantGuard);
router.use(checkFeature('hasPaymentGateway'));

// POST /api/payments/create-preference — crear preferencia de pago (MercadoPago mock)
const preferenceSchema = z.object({
  amount: z.number().positive(),
  description: z.string().optional(),
  saleId: z.string().optional(),
  creditAccountId: z.string().optional(),
});

router.post('/create-preference', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const body = preferenceSchema.parse(req.body);

    // En producción conectaría con MercadoPago SDK
    // Por ahora simulamos
    const transaction = await prisma.paymentTransaction.create({
      data: {
        tenantId,
        amount: body.amount,
        gateway: 'mercadopago',
        status: 'pending',
        externalId: `sim_${Date.now()}`,
        saleId: body.saleId || null,
        creditAccountId: body.creditAccountId || null,
        metadata: { simulated: true, description: body.description },
      } as any,
    });

    res.json({
      transaction,
      paymentLink: `https://mercadopago.com.ar/simulado/${transaction.externalId}`,
    });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error(err); res.status(500).json({ error: 'Error interno' });
  }
});

// GET /api/payments/transactions — historial de transacciones
router.get('/transactions', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limit = 20;

    const [transactions, total] = await Promise.all([
      prisma.paymentTransaction.findMany({
        where: { tenantId },
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      prisma.paymentTransaction.count({ where: { tenantId } }),
    ]);

    res.json({ transactions, total, page, limit, totalPages: Math.ceil(total / limit) });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Error interno' }); }
});

// POST /api/payments/webhook — webhook de MercadoPago
const webhookSchema = z.object({
  type: z.string().min(1),
  data: z.object({
    id: z.string().min(1),
  }).optional(),
});

router.post('/webhook', async (req: Request, res: Response) => {
  try {
    const { type, data } = webhookSchema.parse(req.body);

    if (type === 'payment' && data?.id) {
      await prisma.paymentTransaction.updateMany({
        where: { externalId: String(data.id) },
        data: { status: 'approved', metadata: { ...req.body } as any } as any,
      });
    }

    res.json({ ok: true });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos', details: err.errors }); return; }
    console.error(err); res.status(500).json({ error: 'Error interno' });
  }
});

export default router;
