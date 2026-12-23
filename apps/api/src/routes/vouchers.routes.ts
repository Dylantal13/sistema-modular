import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, requireAdmin } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';

const router = Router();
router.use(authenticate, tenantGuard);

export function generateVoucherCode(type: 'RETURN_CREDIT' | 'GIFT_CARD'): string {
  const prefix = type === 'GIFT_CARD' ? 'GIFT' : 'VALE';
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${rand}`;
}

const createVoucherSchema = z.object({
  type:          z.enum(['RETURN_CREDIT', 'GIFT_CARD']).optional().default('GIFT_CARD'),
  amount:        z.number().positive(),
  clientId:      z.string().cuid().nullable().optional(),
  notes:         z.string().max(300).optional(),
  expiresAt:     z.string().datetime().nullable().optional(),
  customCode:    z.string().trim().min(4).max(30).optional(),
  registerInCash: z.boolean().optional().default(false),
});

// GET /api/vouchers — Listar vales y gift cards del comercio
router.get('/', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const status = String(req.query.status ?? '').toUpperCase();
    const search = String(req.query.search ?? '').trim();

    const vouchers = await prisma.storeVoucher.findMany({
      where: {
        tenantId,
        ...(status && ['ACTIVE', 'USED', 'EXPIRED', 'CANCELLED'].includes(status) ? { status } : {}),
        ...(search ? { code: { contains: search, mode: 'insensitive' as const } } : {}),
      },
      include: {
        client: { select: { id: true, name: true, phone: true } },
        redemptions: {
          orderBy: { createdAt: 'desc' },
          take: 5,
          select: { id: true, saleId: true, amount: true, createdAt: true },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 150,
    });

    res.json(vouchers);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al cargar los vales' });
  }
});

// GET /api/vouchers/validate/:code — Validar código y consultar saldo disponible (POS)
router.get('/validate/:code', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const code = String(req.params.code || '').trim().toUpperCase();
    if (!code) {
      res.status(400).json({ error: 'Ingresá un código de vale' });
      return;
    }

    const voucher = await prisma.storeVoucher.findFirst({
      where: { tenantId, code },
      include: { client: { select: { id: true, name: true } } },
    });

    if (!voucher) {
      res.status(404).json({ error: 'No se encontró ningún vale con ese código' });
      return;
    }
    if (voucher.status === 'CANCELLED') {
      res.status(400).json({ error: 'Este vale fue anulado' });
      return;
    }
    if (voucher.status === 'USED' || Number(voucher.balance) <= 0) {
      res.status(400).json({ error: 'Este vale ya fue utilizado por completo' });
      return;
    }
    if (voucher.expiresAt && voucher.expiresAt < new Date()) {
      await prisma.storeVoucher.update({ where: { id: voucher.id }, data: { status: 'EXPIRED' } });
      res.status(400).json({ error: 'Este vale está vencido' });
      return;
    }

    res.json({
      id: voucher.id,
      code: voucher.code,
      type: voucher.type,
      initialAmount: Number(voucher.initialAmount),
      balance: Number(voucher.balance),
      clientName: voucher.client?.name ?? null,
      expiresAt: voucher.expiresAt,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al validar el vale' });
  }
});

// POST /api/vouchers — Emitir nueva Gift Card o Vale manual (solo administradores)
router.post('/', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const data = createVoucherSchema.parse(req.body);

    // Validar que clientId pertenezca al tenant (evita IDOR cross-tenant)
    if (data.clientId) {
      const validClient = await prisma.client.findFirst({
        where: { id: data.clientId, tenantId, deletedAt: null },
        select: { id: true },
      });
      if (!validClient) {
        res.status(404).json({ error: 'Cliente no encontrado en este comercio' });
        return;
      }
    }

    const code = data.customCode ? data.customCode.toUpperCase() : generateVoucherCode(data.type);

    const created = await prisma.$transaction(async (tx) => {
      const voucher = await tx.storeVoucher.create({
        data: {
          tenantId,
          code,
          type: data.type,
          initialAmount: data.amount,
          balance: data.amount,
          clientId: data.clientId || null,
          notes: data.notes?.trim() || null,
          expiresAt: data.expiresAt ? new Date(data.expiresAt) : null,
          createdById: userId,
        },
        include: { client: { select: { id: true, name: true, phone: true } } },
      });

      // Si se vendió una Gift Card en mostrador y se marcó registrar ingreso en caja abierta
      if (data.registerInCash && data.type === 'GIFT_CARD') {
        const openCash = await tx.cashRegister.findFirst({
          where: { tenantId, status: 'OPEN' },
          orderBy: { openedAt: 'desc' },
        });
        if (openCash) {
          await tx.cashMovement.create({
            data: {
              cashRegisterId: openCash.id,
              type: 'IN',
              amount: data.amount,
              description: `Venta Gift Card ${code}`,
            },
          });
        }
      }

      return voucher;
    });

    res.status(201).json(created);
  } catch (err: any) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: 'Datos inválidos', details: err.errors });
      return;
    }
    if (err?.code === 'P2002') {
      res.status(409).json({ error: 'Ya existe un vale con ese código' });
      return;
    }
    console.error(err);
    res.status(500).json({ error: 'Error al emitir el vale' });
  }
});

// PATCH /api/vouchers/:id/cancel — Anular vale activo
router.patch('/:id/cancel', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const existing = await prisma.storeVoucher.findFirst({ where: { id: req.params.id, tenantId } });
    if (!existing) {
      res.status(404).json({ error: 'Vale no encontrado' });
      return;
    }
    const updated = await prisma.storeVoucher.update({
      where: { id: existing.id },
      data: { status: 'CANCELLED', balance: 0 },
    });
    res.json(updated);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al anular el vale' });
  }
});

export default router;
