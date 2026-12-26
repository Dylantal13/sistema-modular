import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import { checkFeature } from '../middleware/feature.middleware';

const router = Router();
router.use(authenticate, tenantGuard);
router.use(checkFeature('hasQuotes'));

const SHIPPING_TAG_RE = /^\[\[SHIPPING:([0-9.]+)\|([^\]]*)\]\]\n?/;

function encodeQuoteNotes(shippingCost: number, shippingNotes?: string, rawNotes?: string): string | null {
  const cleanNotes = (rawNotes ?? '').trim();
  const cleanShipNotes = (shippingNotes ?? '').replace(/[\[\]|]/g, '').trim();
  if (shippingCost > 0 || cleanShipNotes) {
    const header = `[[SHIPPING:${shippingCost}|${cleanShipNotes}]]`;
    return cleanNotes ? `${header}\n${cleanNotes}` : header;
  }
  return cleanNotes || null;
}

function decodeQuoteNotes(notes?: string | null): { shippingCost: number; shippingNotes: string; cleanNotes: string } {
  if (!notes) return { shippingCost: 0, shippingNotes: '', cleanNotes: '' };
  const match = notes.match(SHIPPING_TAG_RE);
  if (!match) return { shippingCost: 0, shippingNotes: '', cleanNotes: notes };
  const shippingCost = Number(match[1]) || 0;
  const shippingNotes = (match[2] ?? '').trim();
  const cleanNotes = notes.slice(match[0].length).trim();
  return { shippingCost, shippingNotes, cleanNotes };
}

function enrichQuote<T extends { notes?: string | null }>(q: T) {
  const { shippingCost, shippingNotes, cleanNotes } = decodeQuoteNotes(q.notes);
  return { ...q, shippingCost, shippingNotes, cleanNotes };
}

const itemSchema = z.object({
  productId: z.string().cuid(),
  quantity:  z.number().int().positive(),
  unitPrice: z.number().positive(),
});

const createSchema = z.object({
  clientName:    z.string().min(1).trim(),
  clientEmail:   z.string().email().optional().or(z.literal('')),
  clientPhone:   z.string().optional(),
  discount:      z.number().min(0).default(0),
  shippingCost:  z.number().min(0).default(0),
  shippingNotes: z.string().trim().max(160).optional(),
  notes:         z.string().optional(),
  validUntil:    z.string().optional(),
  items:         z.array(itemSchema).min(1),
});

const updateStatusSchema = z.object({
  status: z.enum(['DRAFT','SENT','ACCEPTED','REJECTED','EXPIRED']),
});

// GET /api/quotes
router.get('/', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;

    const quotes = await prisma.quote.findMany({
      where: { tenantId, deletedAt: null },
      include: {
        user:  { select: { name: true } },
        items: {
          include: {
            product: { select: { id: true, name: true, sku: true, unit: true, stock: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    res.json(quotes.map(enrichQuote));
  } catch (err) { console.error(err); res.status(500).json({ error: 'Error interno' }); }
});

// POST /api/quotes
router.post('/', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;

    const data = createSchema.parse(req.body);

    const productIds = data.items.map((i) => i.productId);
    const products = await prisma.product.findMany({
      where: { id: { in: productIds }, tenantId, deletedAt: null },
    });
    if (products.length !== new Set(productIds).size) {
      res.status(400).json({ error: 'Uno o más productos no pertenecen a este comercio' });
      return;
    }

    const subtotals = data.items.map((i) => i.quantity * i.unitPrice);
    const subtotalSum = subtotals.reduce((a, b) => a + b, 0);
    const total = Math.max(0, subtotalSum + data.shippingCost - data.discount);
    const encodedNotes = encodeQuoteNotes(data.shippingCost, data.shippingNotes, data.notes);

    const quote = await prisma.quote.create({
      data: {
        tenantId, userId,
        clientName:  data.clientName,
        clientEmail: data.clientEmail || null,
        clientPhone: data.clientPhone || null,
        discount:    data.discount,
        total,
        notes:       encodedNotes,
        validUntil:  data.validUntil ? new Date(data.validUntil) : null,
        items: {
          create: data.items.map((item, idx) => ({
            productId: item.productId,
            quantity:  item.quantity,
            unitPrice: item.unitPrice,
            subtotal:  subtotals[idx],
          })),
        },
      },
      include: {
        user:  { select: { name: true } },
        items: {
          include: {
            product: { select: { id: true, name: true, sku: true, unit: true, stock: true } },
          },
        },
      },
    });
    res.status(201).json(enrichQuote(quote));
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos', details: err.errors }); return; }
    console.error(err); res.status(500).json({ error: 'Error interno' });
  }
});

// PATCH /api/quotes/:id/status
router.patch('/:id/status', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const existing = await prisma.quote.findFirst({ where: { id: req.params.id, tenantId, deletedAt: null } });
    if (!existing) { res.status(404).json({ error: 'Presupuesto no encontrado' }); return; }
    const { status } = updateStatusSchema.parse(req.body);
    const updated = await prisma.quote.update({
      where: { id: req.params.id },
      data: { status },
    });
    res.json(enrichQuote(updated));
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error(err); res.status(500).json({ error: 'Error interno' });
  }
});

// DELETE /api/quotes/:id — Soft delete
router.delete('/:id', async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const existing = await prisma.quote.findFirst({ where: { id: req.params.id, tenantId, deletedAt: null } });
    if (!existing) { res.status(404).json({ error: 'Presupuesto no encontrado' }); return; }
    await prisma.quote.update({ where: { id: req.params.id }, data: { deletedAt: new Date() } });
    await prisma.auditLog.create({
      data: { tenantId, userId, action: 'DELETE', entity: 'Quote', entityId: req.params.id, oldValues: { clientName: existing.clientName, total: Number(existing.total) } as object },
    });
    res.json({ message: 'Presupuesto eliminado' });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Error interno' }); }
});

export default router;
