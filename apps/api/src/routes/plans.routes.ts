import { Router, Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { getPlatformPricing } from '../lib/pricing-config';

const router = Router();

let publicPlansCache: { data: unknown; expiresAt: number } | null = null;
const PUBLIC_PLANS_TTL_MS = 30_000;

router.get('/public', async (_req: Request, res: Response) => {
  try {
    if (publicPlansCache && publicPlansCache.expiresAt > Date.now()) {
      res.setHeader('Cache-Control', 'public, max-age=30, stale-while-revalidate=120');
      res.json(publicPlansCache.data);
      return;
    }
    const plans = await prisma.plan.findMany({
      where: { isActive: true },
      orderBy: { sortOrder: 'asc' },
      select: {
        id: true,
        name: true,
        description: true,
        monthlyPrice: true,
        annualPrice: true,
        maxUsers: true,
        hasPOS: true,
        hasBilling: true,
        hasStats: true,
        hasCashRegister: true,
        hasSuppliers: true,
        hasExpenses: true,
        hasQuotes: true,
        hasReturns: true,
        hasCRM: true,
        hasCreditAccount: true,
        hasFinancialReports: true,
        hasAutoPurchases: true,
        hasNotifications: true,
        hasBarcodeScanner: true,
        hasPaymentGateway: true,
        hasEcommerce: true,
        hasAppointments: true,
        hasMobileApp: true,
        hasLiveDashboard: true,
        hasWhatsapp: true,
        hasExpiry: true,
      },
    });
    publicPlansCache = { data: plans, expiresAt: Date.now() + PUBLIC_PLANS_TTL_MS };
    res.setHeader('Cache-Control', 'public, max-age=30, stale-while-revalidate=120');
    res.json(plans);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

// GET /api/plans/billing-config — Datos públicos de transferencia bancaria (Alias, Titular, Banco, CBU, Instrucciones)
router.get('/billing-config', async (_req: Request, res: Response) => {
  try {
    let cfg = await prisma.platformBillingConfig.findUnique({ where: { id: 'default' } });
    if (!cfg) {
      cfg = await prisma.platformBillingConfig.create({
        data: {
          id: 'default',
          alias: 'helmdevs',
          holder: 'Thiago Manuel Molina',
          bank: 'Brubank',
          cbu: '1430001713051574620015',
          instructions: 'Realizá la transferencia al alias indicado y subí el comprobante (imagen o PDF) para obtener acceso inmediato.',
        },
      });
    }
    res.json(cfg);
  } catch (err) {
    console.error('[Plans billing-config GET]', err);
    res.json({
      alias: 'helmdevs',
      holder: 'Thiago Manuel Molina',
      bank: 'Brubank',
      cbu: '1430001713051574620015',
      instructions: 'Realizá la transferencia al alias indicado y subí el comprobante (imagen o PDF) para obtener acceso inmediato.',
    });
  }
});

// GET /api/plans/pricing — Precios vigentes editables (4 planes fijos + base y módulos Personalizado)
router.get('/pricing', async (_req: Request, res: Response) => {
  try {
    const pricing = await getPlatformPricing();
    res.json(pricing);
  } catch (err) {
    console.error('[Plans pricing GET]', err);
    res.status(500).json({ error: 'Error al cargar precios' });
  }
});

export default router;
