import { Router, Request, Response } from 'express';
import { prisma } from '../lib/prisma';

const router = Router();

router.get('/public', async (_req: Request, res: Response) => {
  try {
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
    res.json(plans);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

export default router;
