import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import { checkFeature } from '../middleware/feature.middleware';

const router = Router();
router.use(authenticate, tenantGuard);

const assignSchema = z.object({
  productId: z.string().cuid(),
  barcode: z.string().min(1).max(50),
});

router.get('/lookup/:code', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;

    const sub = await prisma.subscription.findUnique({ where: { tenantId } });
    if (!sub?.hasBarcodeScanner) { res.status(403).json({ error: 'Módulo no habilitado' }); return; }

    const code = req.params.code;
    if (!code || code.length > 50) { res.status(400).json({ error: 'Código inválido' }); return; }

    const product = await prisma.product.findFirst({
      where: {
        tenantId,
        isActive: true,
        deletedAt: null,
        OR: [{ barcode: code }, { sku: code }],
      },
      select: {
        id: true, name: true, sku: true, barcode: true,
        price: true, stock: true, minStock: true,
        category: { select: { id: true, name: true } },
      },
    });

    if (!product) { res.status(404).json({ error: 'Producto no encontrado', code }); return; }
    res.json(product);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Error interno' }); }
});

router.put('/assign', async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const parsed = assignSchema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: 'Datos inválidos', details: parsed.error.flatten() }); return; }

    const { productId, barcode } = parsed.data;

    const result = await prisma.product.updateMany({
      where: { id: productId, tenantId },
      data: { barcode },
    });

    if (result.count === 0) { res.status(404).json({ error: 'Producto no encontrado' }); return; }
    res.json({ ok: true });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Error interno' }); }
});

export default router;
