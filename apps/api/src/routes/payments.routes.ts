import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import { checkFeature } from '../middleware/feature.middleware';

const router = Router();
router.use(authenticate, tenantGuard);

// POST /api/payments/point-qr — Crear orden de cobro QR dinámico / Point en mostrador
const pointQrSchema = z.object({
  amount: z.number().positive(),
  description: z.string().max(140).optional(),
  saleId: z.string().optional(),
});

router.post('/point-qr', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const sub = await prisma.subscription.findUnique({
      where: { tenantId },
      select: { plan: true, hasPaymentGateway: true },
    });
    const isProOrGateway = Boolean(sub?.hasPaymentGateway || String(sub?.plan ?? '').toUpperCase() === 'PRO');
    if (!isProOrGateway) {
      res.status(403).json({ error: 'El cobro con QR dinámico / Mercado Pago Point está disponible en el Plan Pro.' });
      return;
    }
    const body = pointQrSchema.parse(req.body);
    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { name: true, mpPointEnabled: true, mpPosId: true, mpStoreId: true },
    });
    const externalId = `mp_qr_${Date.now()}_${Math.floor(Math.random() * 9000 + 1000)}`;
    const qrPayload = `https://www.mercadopago.com.ar/checkout/v1/redirect?pref_id=${externalId}&amount=${body.amount.toFixed(2)}`;

    const transaction = await prisma.paymentTransaction.create({
      data: {
        tenantId,
        amount: body.amount,
        gateway: 'mercadopago_point_qr',
        status: 'pending',
        externalId,
        saleId: body.saleId || null,
        metadata: {
          mode: tenant?.mpPosId ? 'point_qr' : 'sandbox_qr',
          posId: tenant?.mpPosId ?? null,
          storeId: tenant?.mpStoreId ?? null,
          description: body.description ?? `Cobro ${tenant?.name ?? 'POS'}`,
          qrData: qrPayload,
        },
      } as any,
    });

    res.status(201).json({
      id: transaction.id,
      externalId: transaction.externalId,
      status: transaction.status,
      amount: Number(transaction.amount),
      qrData: qrPayload,
      sandbox: !tenant?.mpPosId,
    });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Monto inválido' }); return; }
    console.error('[Payments point-qr]', err);
    res.status(500).json({ error: 'Error al generar cobro QR / Point' });
  }
});

// GET /api/payments/:id/status — Consultar estado de un cobro QR / Point
router.get('/:id/status', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const tx = await prisma.paymentTransaction.findFirst({
      where: { id: req.params.id, tenantId },
      select: { id: true, status: true, amount: true, externalId: true, updatedAt: true },
    });
    if (!tx) { res.status(404).json({ error: 'Transacción no encontrada' }); return; }
    res.json(tx);
  } catch (err) {
    console.error('[Payments status]', err);
    res.status(500).json({ error: 'Error al consultar estado de cobro' });
  }
});

// POST /api/payments/:id/simulate-approve — Aprobación de prueba (sandbox/localhost)
router.post('/:id/simulate-approve', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const existing = await prisma.paymentTransaction.findFirst({
      where: { id: req.params.id, tenantId },
    });
    if (!existing) { res.status(404).json({ error: 'Transacción no encontrada' }); return; }
    const updated = await prisma.paymentTransaction.update({
      where: { id: existing.id },
      data: { status: 'approved' },
      select: { id: true, status: true, amount: true, externalId: true },
    });
    res.json(updated);
  } catch (err) {
    console.error('[Payments simulate-approve]', err);
    res.status(500).json({ error: 'Error al aprobar cobro de prueba' });
  }
});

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
