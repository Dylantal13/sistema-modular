import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { randomUUID } from 'crypto';
import rateLimit from 'express-rate-limit';
import { getWhatsAppStatus, isStoreWhatsappUnlocked } from '../services/whatsapp.service';
import { prisma } from '../lib/prisma';
import { authenticate, requireAdmin, invalidateAuthCache } from '../middleware/auth';
import { tenantGuard } from '../middleware/tenant.middleware';
import { invalidateEmployeeModulesCache } from '../middleware/employee-module.middleware';
import { validateDataUrlUpload } from '../lib/upload-validation';
import { resolvePlanTier, PLAN_CATALOG } from '../lib/plan-catalog';
import { BUSINESS_PROFILES, BusinessProfileKey, resolveBusinessPreset } from '../lib/business-profiles';
import { notifyTelegramEvent } from '../lib/telegram';
import { evaluateBillingStatus, syncAndGetTenantBillingStatus } from '../lib/billing-status';
import { realtimeBus } from '../lib/realtime';
import { runAutoCashCheck } from '../services/auto-cash-cron';
import { syncTenantCurrencyRates } from '../lib/currency-rates';
import {
  getPlatformPricing,
  calculatePlanPrice,
  buildSubscriptionFlagsForPlan,
  resolveCustomModulesWithDeps,
} from '../lib/pricing-config';

const router = Router();

function resolveCookieSameSite(req?: Request): 'lax' | 'none' {
  if (process.env.NODE_ENV !== 'production') return 'lax';
  const rawHost = (req?.headers?.host || '').toLowerCase();
  // Tráfico interno desde el proxy same-origin de Next.js (/backend-api -> http://prisma-pos-api:4000)
  if (
    rawHost.startsWith('prisma-pos-api') ||
    rawHost.startsWith('api:') ||
    rawHost === 'api' ||
    rawHost.startsWith('localhost') ||
    rawHost.startsWith('127.0.0.1')
  ) {
    return 'lax';
  }
  const origin = req?.headers?.origin;
  if (!origin) return 'lax';
  const forwardedHost = (req?.headers?.['x-forwarded-host'] as string | undefined) || rawHost;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const reqHost = forwardedHost.split(',')[0].trim().toLowerCase();
    // Same-origin (vía /backend-api proxy): usar 'lax' para 100% compatibilidad con Brave Shields y Safari ITP
    if (originHost && reqHost && originHost === reqHost) return 'lax';
  } catch { /* ignore */ }
  return 'none';
}

function setSessionCookie(res: Response, token: string, rememberMe = true) {
  const isProd = process.env.NODE_ENV === 'production';
  const sameSite = resolveCookieSameSite(res.req);
  res.cookie('sm_session', token, {
    httpOnly: true,
    secure: isProd,
    sameSite,
    path: '/',
    ...(rememberMe ? { maxAge: 30 * 24 * 60 * 60 * 1000 } : {}),
  });
}

// POST /api/auth/logout — Limpia la cookie HttpOnly de sesión e invalida el JWT previo
router.post('/logout', (req: Request, res: Response) => {
  const authHeader = req.headers.authorization;
  const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.split(' ')[1] : null;
  const cookieHeader = req.headers.cookie ?? '';
  const match = cookieHeader.match(/(?:^|;\s*)sm_session=([^;]+)/);
  const token = bearerToken || (match ? decodeURIComponent(match[1]) : null);
  if (token) {
    try {
      const payload = jwt.verify(token, process.env.API_SECRET_KEY as string, { algorithms: ['HS256'] }) as { userId?: string };
      if (payload?.userId) invalidateAuthCache({ userId: payload.userId, markRevokedNow: true });
    } catch { /* token ya expirado o inválido */ }
  }
  const isProd = process.env.NODE_ENV === 'production';
  const sameSite = resolveCookieSameSite(req);
  res.clearCookie('sm_session', {
    httpOnly: true,
    secure: isProd,
    sameSite,
    path: '/',
  });
  res.json({ ok: true });
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  tenantSlug: z.string().min(1),
  rememberMe: z.boolean().optional().default(true),
});

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiados intentos de login. Intenta de nuevo en 15 minutos.' },
});

const forgotLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiadas solicitudes de recuperación. Intenta en 15 minutos.' },
});

const sensitiveAuthLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiadas solicitudes. Intentá de nuevo en 15 minutos.' },
});

// POST /api/auth/login
router.post('/login', loginLimiter, async (req: Request, res: Response) => {
  try {
    const { email, password, tenantSlug, rememberMe } = loginSchema.parse(req.body);

    const tenant = await prisma.tenant.findUnique({
      where: { slug: tenantSlug },
      select: {
        id: true, name: true, slug: true, isActive: true, address: true, phone: true,
        disabledModules: true, employeeAllowedModules: true, operatesWithTables: true, deliveryModes: true, deliveryConfig: true, bookingConfig: true,
        businessProfile: true, businessPreset: true, posCatalogSource: true, posTurnEnabled: true, orderMonitorIcon: true,
        menuBannerUrl: true, menuSubtitle: true, menuAccentColor: true, menuTheme: true, menuPromoTitle: true, customProductTags: true, themeAccentColor: true,
        ticketPaperSize: true, ticketFooterText: true, ticketAutoSavePdf: true, ticketCopies: true, disabledPaymentMethods: true, storageLocations: true, creditAlertDays: true, creditAlertMaxAmount: true, multiOfflineEnabled: true,
        cashDrawerEnabled: true, cashDrawerAutoOpen: true, customerDisplayEnabled: true,
        weighingScaleEnabled: true, modifiersEnabled: true, recipesEnabled: true,
        allowNegativeRecipeStock: true, kitchenSectorsConfig: true,
        mpPointEnabled: true, mpPosId: true, mpStoreId: true,
        offlinePrimaryDeviceId: true, offlinePrimaryDeviceName: true,
        multiCurrencyEnabled: true, usdRateMode: true, usdRateValue: true, eurRateValue: true,
        currencyRoundTo: true, currencyRateUpdatedAt: true, publicCurrencySwitcher: true,
        autoCashEnabled: true, autoCashOpenEnabled: true, autoCashCloseEnabled: true, menuHoursEnabled: true, menuOrderCutoffMinutes: true, businessHours: true, onboardingCompleted: true,
        orderNotifyWhatsappEnabled: true, orderNotifyWhatsappPhones: true,
        franchiseId: true, branchCode: true, isHeadquarters: true, franchiseJoinStatus: true,
        franchise: {
          select: {
            name: true,
            shareInventoryBetweenStores: true,
            allowCrossBranchPosSales: true,
            allowBranchStockTransfers: true,
            requireTransferConfirmation: true,
            shareInventoryInOnlineStore: true,
          },
        },
        plan: { select: { id: true, name: true } },
        subscription: {
          select: {
            plan: true, hasPOS: true, hasBilling: true, hasStats: true, hasCashRegister: true,
            hasSuppliers: true, hasExpenses: true, hasQuotes: true, hasReturns: true,
            hasCRM: true, hasCreditAccount: true, hasFinancialReports: true, hasAutoPurchases: true,
            hasNotifications: true, hasBarcodeScanner: true, hasPaymentGateway: true, hasEcommerce: true, hasRoutes: true,
            hasAppointments: true, hasMobileApp: true, hasLiveDashboard: true, hasWhatsapp: true,
            hasExpiry: true, hasMenu: true, hasOnlineOrders: true, hasTables: true, hasHR: true, hasFranchise: true,
            isActive: true, planId: true, paymentStatus: true, paymentDueDate: true, accountStatus: true, isBlocked: true,
          },
        },
      },
    });
    if (!tenant || !tenant.isActive) {
      res.status(404).json({ error: 'Comercio no encontrado' });
      return;
    }

    const user = await prisma.user.findUnique({
      where: { tenantId_email: { tenantId: tenant.id, email } },
    });
    if (!user || !user.isActive) {
      res.status(401).json({ error: 'Credenciales inválidas' });
      return;
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      res.status(401).json({ error: 'Credenciales inválidas' });
      return;
    }

    const token = jwt.sign(
      { userId: user.id, tenantId: tenant.id, role: user.role, ...(user.franchiseId || tenant.franchiseId ? { franchiseId: user.franchiseId ?? tenant.franchiseId } : {}) },
      process.env.API_SECRET_KEY as string,
      { expiresIn: rememberMe ? '30d' : '8h' },
    );

    // Registrar LOGIN en auditoría sin bloquear la respuesta al cliente
    prisma.auditLog.create({
      data: {
        tenantId: tenant.id,
        userId: user.id,
        action: 'LOGIN',
        entity: 'User',
        entityId: user.id,
        ipAddress: req.ip,
      },
    }).catch(() => {});

    const subscription = tenant.subscription;
    const planName = subscription ? resolvePlanTier(subscription.plan).name : null;
    const billingStatus = await syncAndGetTenantBillingStatus(tenant.id);

    setSessionCookie(res, token, rememberMe);
    res.json({
      token,
      user: { id: user.id, name: user.name, email: user.email, role: user.role, hideOnboardingTour: user.hideOnboardingTour, avatarUrl: user.avatarUrl, permissions: user.permissions, uiMode: user.uiMode, franchiseId: user.franchiseId },
      tenant: { id: tenant.id, name: tenant.name, slug: tenant.slug, address: tenant.address, phone: tenant.phone, disabledModules: tenant.disabledModules, employeeAllowedModules: tenant.employeeAllowedModules, operatesWithTables: tenant.operatesWithTables, deliveryModes: tenant.deliveryModes, deliveryConfig: tenant.deliveryConfig, bookingConfig: tenant.bookingConfig, businessProfile: tenant.businessProfile, businessPreset: tenant.businessPreset, posCatalogSource: tenant.posCatalogSource, posTurnEnabled: tenant.posTurnEnabled, orderMonitorIcon: tenant.orderMonitorIcon, menuBannerUrl: tenant.menuBannerUrl, menuSubtitle: tenant.menuSubtitle, menuAccentColor: tenant.menuAccentColor, menuTheme: tenant.menuTheme, menuPromoTitle: tenant.menuPromoTitle, customProductTags: tenant.customProductTags, themeAccentColor: tenant.themeAccentColor, ticketPaperSize: tenant.ticketPaperSize, ticketFooterText: tenant.ticketFooterText, ticketAutoSavePdf: tenant.ticketAutoSavePdf, ticketCopies: tenant.ticketCopies, disabledPaymentMethods: tenant.disabledPaymentMethods, storageLocations: tenant.storageLocations, creditAlertDays: tenant.creditAlertDays, creditAlertMaxAmount: tenant.creditAlertMaxAmount != null ? Number(tenant.creditAlertMaxAmount) : null, multiOfflineEnabled: tenant.multiOfflineEnabled, cashDrawerEnabled: tenant.cashDrawerEnabled, cashDrawerAutoOpen: tenant.cashDrawerAutoOpen, customerDisplayEnabled: tenant.customerDisplayEnabled, weighingScaleEnabled: tenant.weighingScaleEnabled, modifiersEnabled: tenant.modifiersEnabled, recipesEnabled: tenant.recipesEnabled, allowNegativeRecipeStock: tenant.allowNegativeRecipeStock, kitchenSectorsConfig: tenant.kitchenSectorsConfig, mpPointEnabled: tenant.mpPointEnabled, mpPosId: tenant.mpPosId, mpStoreId: tenant.mpStoreId, offlinePrimaryDeviceId: tenant.offlinePrimaryDeviceId, offlinePrimaryDeviceName: tenant.offlinePrimaryDeviceName, autoCashEnabled: tenant.autoCashEnabled, autoCashOpenEnabled: tenant.autoCashOpenEnabled, autoCashCloseEnabled: tenant.autoCashCloseEnabled, menuHoursEnabled: tenant.menuHoursEnabled, menuOrderCutoffMinutes: tenant.menuOrderCutoffMinutes, businessHours: tenant.businessHours, onboardingCompleted: tenant.onboardingCompleted, orderNotifyWhatsappEnabled: tenant.orderNotifyWhatsappEnabled, orderNotifyWhatsappPhones: tenant.orderNotifyWhatsappPhones, franchiseId: tenant.franchiseId, franchiseName: tenant.franchise?.name ?? null, franchiseJoinStatus: tenant.franchiseJoinStatus, franchisePolicies: tenant.franchise ? { shareInventoryBetweenStores: tenant.franchise.shareInventoryBetweenStores, allowCrossBranchPosSales: tenant.franchise.allowCrossBranchPosSales, allowBranchStockTransfers: tenant.franchise.allowBranchStockTransfers, requireTransferConfirmation: tenant.franchise.requireTransferConfirmation, shareInventoryInOnlineStore: tenant.franchise.shareInventoryInOnlineStore } : null, branchCode: tenant.branchCode, isHeadquarters: tenant.isHeadquarters },
      subscription: subscription ? { ...subscription, hasOnlineOrders: Boolean(subscription.hasOnlineOrders || subscription.plan === 'BASIC' || subscription.plan === 'PLUS' || subscription.plan === 'PRO'), hasCRM: Boolean(subscription.hasCRM || subscription.plan === 'BASIC' || subscription.plan === 'PLUS' || subscription.plan === 'PRO'), planName, billingStatus } : null,
    });
  } catch (err: unknown) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: 'Datos inválidos', details: err.errors });
      return;
    }
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// POST /api/auth/pin-login — Acceso rápido con PIN (solo POS / empleados)
router.post('/pin-login', loginLimiter, async (req: Request, res: Response) => {
  try {
    const { pin, tenantSlug } = z.object({
      pin:        z.string().length(4).regex(/^\d{4}$/),
      tenantSlug: z.string().min(1),
    }).parse(req.body);

    const tenant = await prisma.tenant.findUnique({ where: { slug: tenantSlug }, include: { franchise: { select: { name: true } } } });
    if (!tenant || !tenant.isActive) {
      res.status(404).json({ error: 'Comercio no encontrado' }); return;
    }

    // Buscamos todos los usuarios activos del tenant que tengan PIN
    const users = await prisma.user.findMany({
      where: { tenantId: tenant.id, isActive: true, pin: { not: null } },
    });

    let matched: typeof users[0] | null = null;
    for (const u of users) {
      if (u.pin && await bcrypt.compare(pin, u.pin)) { matched = u; break; }
    }

    if (!matched) { res.status(401).json({ error: 'PIN incorrecto' }); return; }

    const token = jwt.sign(
      { userId: matched.id, tenantId: tenant.id, role: matched.role, franchiseId: matched.franchiseId ?? undefined },
      process.env.API_SECRET_KEY as string,
      { expiresIn: '8h', algorithm: 'HS256' },
    );

    const subscription = await prisma.subscription.findUnique({
      where: { tenantId: tenant.id },
      select: { plan: true, hasPOS: true, hasBilling: true, hasStats: true, hasCashRegister: true, hasSuppliers: true, hasExpenses: true, hasQuotes: true, hasReturns: true, hasCRM: true, hasCreditAccount: true, hasFinancialReports: true, hasAutoPurchases: true, hasNotifications: true, hasBarcodeScanner: true, hasPaymentGateway: true, hasEcommerce: true, hasRoutes: true, hasAppointments: true, hasMobileApp: true, hasLiveDashboard: true, hasWhatsapp: true, hasExpiry: true, hasMenu: true, hasOnlineOrders: true, hasTables: true, hasHR: true, hasFranchise: true, isActive: true, planId: true },
    });
    const planName2 = subscription ? resolvePlanTier(subscription.plan).name : null;

    setSessionCookie(res, token, false);
    res.json({
      token,
      user:   { id: matched.id, name: matched.name, email: matched.email, role: matched.role, hideOnboardingTour: matched.hideOnboardingTour, avatarUrl: matched.avatarUrl, permissions: matched.permissions, uiMode: matched.uiMode, franchiseId: matched.franchiseId },
      tenant: { id: tenant.id, name: tenant.name, slug: tenant.slug, address: tenant.address, phone: tenant.phone, disabledModules: tenant.disabledModules, employeeAllowedModules: tenant.employeeAllowedModules, operatesWithTables: tenant.operatesWithTables, deliveryModes: tenant.deliveryModes, deliveryConfig: tenant.deliveryConfig, bookingConfig: tenant.bookingConfig, businessProfile: tenant.businessProfile, businessPreset: tenant.businessPreset, posCatalogSource: tenant.posCatalogSource, posTurnEnabled: tenant.posTurnEnabled, orderMonitorIcon: tenant.orderMonitorIcon, menuBannerUrl: tenant.menuBannerUrl, menuSubtitle: tenant.menuSubtitle, menuAccentColor: tenant.menuAccentColor, menuTheme: tenant.menuTheme, menuPromoTitle: tenant.menuPromoTitle, customProductTags: tenant.customProductTags, themeAccentColor: tenant.themeAccentColor, ticketPaperSize: tenant.ticketPaperSize, ticketFooterText: tenant.ticketFooterText, ticketAutoSavePdf: tenant.ticketAutoSavePdf, ticketCopies: tenant.ticketCopies, disabledPaymentMethods: tenant.disabledPaymentMethods, storageLocations: tenant.storageLocations, creditAlertDays: tenant.creditAlertDays, creditAlertMaxAmount: tenant.creditAlertMaxAmount != null ? Number(tenant.creditAlertMaxAmount) : null, multiOfflineEnabled: tenant.multiOfflineEnabled, cashDrawerEnabled: tenant.cashDrawerEnabled, cashDrawerAutoOpen: tenant.cashDrawerAutoOpen, customerDisplayEnabled: tenant.customerDisplayEnabled, weighingScaleEnabled: tenant.weighingScaleEnabled, modifiersEnabled: tenant.modifiersEnabled, recipesEnabled: tenant.recipesEnabled, allowNegativeRecipeStock: tenant.allowNegativeRecipeStock, kitchenSectorsConfig: tenant.kitchenSectorsConfig, mpPointEnabled: tenant.mpPointEnabled, mpPosId: tenant.mpPosId, mpStoreId: tenant.mpStoreId, offlinePrimaryDeviceId: tenant.offlinePrimaryDeviceId, offlinePrimaryDeviceName: tenant.offlinePrimaryDeviceName, autoCashEnabled: tenant.autoCashEnabled, autoCashOpenEnabled: tenant.autoCashOpenEnabled, autoCashCloseEnabled: tenant.autoCashCloseEnabled, menuHoursEnabled: tenant.menuHoursEnabled, menuOrderCutoffMinutes: tenant.menuOrderCutoffMinutes, businessHours: tenant.businessHours, onboardingCompleted: tenant.onboardingCompleted, franchiseId: tenant.franchiseId, franchiseName: tenant.franchise?.name ?? null, branchCode: tenant.branchCode, isHeadquarters: tenant.isHeadquarters },
      subscription: subscription ? { ...subscription, hasOnlineOrders: Boolean(subscription.hasOnlineOrders || subscription.plan === 'BASIC' || subscription.plan === 'PLUS' || subscription.plan === 'PRO'), hasCRM: Boolean(subscription.hasCRM || subscription.plan === 'BASIC' || subscription.plan === 'PLUS' || subscription.plan === 'PRO'), planName: planName2 } : null,
    });
  } catch (err: unknown) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// POST /api/auth/change-password — Cambia contraseña del usuario autenticado
router.post('/change-password', authenticate, sensitiveAuthLimiter, async (req: Request, res: Response) => {
  try {
    const { userId, tenantId } = req.user!;
    const { currentPassword, newPassword } = z.object({
      currentPassword: z.string().min(1),
      newPassword:     z.string().min(6),
    }).parse(req.body);

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) { res.status(404).json({ error: 'Usuario no encontrado' }); return; }

    const valid = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!valid) { res.status(401).json({ error: 'Contraseña actual incorrecta' }); return; }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    await prisma.user.update({ where: { id: userId }, data: { passwordHash } });
    invalidateAuthCache({ userId, markRevokedNow: true });
    await prisma.auditLog.create({
      data: { tenantId, userId, action: 'UPDATE', entity: 'User', entityId: userId, newValues: { passwordChanged: true } },
    });
    res.json({ message: 'Contraseña actualizada' });
  } catch (err: unknown) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// GET /api/auth/me — Devuelve el usuario y suscripción actuales desde el token
router.get('/me', authenticate, async (req: Request, res: Response) => {
  try {
    const { userId, tenantId } = req.user!;

    const [user, tenant, subscription] = await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, name: true, email: true, role: true, isActive: true, hideOnboardingTour: true, avatarUrl: true, permissions: true, uiMode: true, franchiseId: true },
      }),
      prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { id: true, name: true, slug: true, isActive: true, address: true, phone: true, logoUrl: true, disabledModules: true, employeeAllowedModules: true, operatesWithTables: true, deliveryModes: true, deliveryConfig: true, bookingConfig: true, businessProfile: true, businessPreset: true, posCatalogSource: true, posTurnEnabled: true, orderMonitorIcon: true, menuBannerUrl: true, menuSubtitle: true, menuAccentColor: true, menuTheme: true, menuPromoTitle: true, customProductTags: true, themeAccentColor: true, ticketPaperSize: true, ticketFooterText: true, ticketAutoSavePdf: true, ticketCopies: true, disabledPaymentMethods: true, storageLocations: true, creditAlertDays: true, creditAlertMaxAmount: true, multiOfflineEnabled: true, cashDrawerEnabled: true, cashDrawerAutoOpen: true, customerDisplayEnabled: true, weighingScaleEnabled: true, modifiersEnabled: true, recipesEnabled: true, allowNegativeRecipeStock: true, kitchenSectorsConfig: true, mpPointEnabled: true, mpPosId: true, mpStoreId: true, offlinePrimaryDeviceId: true, offlinePrimaryDeviceName: true, multiCurrencyEnabled: true, usdRateMode: true, usdRateValue: true, eurRateValue: true, currencyRoundTo: true, currencyRateUpdatedAt: true, publicCurrencySwitcher: true, autoCashEnabled: true, autoCashOpenEnabled: true, autoCashCloseEnabled: true, menuHoursEnabled: true, menuOrderCutoffMinutes: true, businessHours: true, specialHours: true, onboardingCompleted: true, orderNotifyWhatsappEnabled: true, orderNotifyWhatsappPhones: true, whatsappEverConnected: true, showWholesaleInStore: true, franchiseId: true, branchCode: true, isHeadquarters: true, franchiseJoinStatus: true, franchise: { select: { name: true, shareInventoryBetweenStores: true, allowCrossBranchPosSales: true, allowBranchStockTransfers: true, requireTransferConfirmation: true, shareInventoryInOnlineStore: true } } },
      }),
      prisma.subscription.findUnique({
        where: { tenantId },
        select: { plan: true, hasPOS: true, hasBilling: true, hasStats: true, hasCashRegister: true, hasSuppliers: true, hasExpenses: true, hasQuotes: true, hasReturns: true, hasCRM: true, hasCreditAccount: true, hasFinancialReports: true, hasAutoPurchases: true, hasNotifications: true, hasBarcodeScanner: true, hasPaymentGateway: true, hasEcommerce: true, hasRoutes: true, hasAppointments: true, hasMobileApp: true, hasLiveDashboard: true, hasWhatsapp: true, hasExpiry: true, hasMenu: true, hasOnlineOrders: true, hasTables: true, hasHR: true, hasFranchise: true, isActive: true, planId: true, paymentStatus: true, price: true, paymentDueDate: true, accountStatus: true, isBlocked: true },
      }),
    ]);

    if (!user || !tenant) {
      res.status(404).json({ error: 'Usuario o comercio no encontrado' });
      return;
    }
    if (!user.isActive || !tenant.isActive) {
      res.status(401).json({ error: 'Cuenta desactivada' });
      return;
    }

    const planName = subscription ? resolvePlanTier(subscription.plan).name : null;

    const billingStatus = await syncAndGetTenantBillingStatus(tenant.id);

    // Si WhatsApp ya está vinculado (en vivo o por sesión guardada) y todavía no tenía el flag persistido, persistirlo 1 sola vez
    const unlockedNow = isStoreWhatsappUnlocked(tenant.id, tenant);
    if (unlockedNow && !tenant.whatsappEverConnected) {
      prisma.tenant
        .update({ where: { id: tenant.id }, data: { whatsappEverConnected: true } })
        .catch(() => {});
    }

    let actingFromHq: { hqTenantId: string; hqName: string } | null = null;
    if (req.user?.homeTenantId && req.user.homeTenantId !== tenant.id) {
      const hq = await prisma.tenant.findUnique({
        where: { id: req.user.homeTenantId },
        select: { id: true, name: true },
      });
      if (hq) {
        actingFromHq = { hqTenantId: hq.id, hqName: hq.name };
      }
    }

    // Refrescar la cookie HttpOnly sm_session en cada /auth/me válido (renueva expiración y atributos tras updates)
    const rawCookieHeader = req.headers.cookie ?? '';
    const sessionMatch = rawCookieHeader.match(/(?:^|;\s*)sm_session=([^;]+)/);
    if (sessionMatch?.[1]) {
      setSessionCookie(res, decodeURIComponent(sessionMatch[1]), true);
    }

    const { franchise: tenantFranchise, ...tenantBase } = tenant;
    res.json({
      user,
      tenant: {
        ...tenantBase,
        franchiseName: tenantFranchise?.name ?? null,
        franchisePolicies: tenantFranchise
          ? {
              shareInventoryBetweenStores: tenantFranchise.shareInventoryBetweenStores,
              allowCrossBranchPosSales: tenantFranchise.allowCrossBranchPosSales,
              allowBranchStockTransfers: tenantFranchise.allowBranchStockTransfers,
              requireTransferConfirmation: tenantFranchise.requireTransferConfirmation,
              shareInventoryInOnlineStore: tenantFranchise.shareInventoryInOnlineStore,
            }
          : null,
        whatsappEverConnected: Boolean(tenant.whatsappEverConnected || unlockedNow),
      },
      subscription: subscription ? { ...subscription, hasOnlineOrders: Boolean(subscription.hasOnlineOrders || subscription.plan === 'BASIC' || subscription.plan === 'PLUS' || subscription.plan === 'PRO'), hasCRM: Boolean(subscription.hasCRM || subscription.plan === 'BASIC' || subscription.plan === 'PLUS' || subscription.plan === 'PRO'), planName, billingStatus } : null,
      actingFromHq,
    });
  } catch (err: unknown) {
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// PATCH /api/auth/tenant — Editar datos del comercio y módulos activos del negocio (ADMIN)
const updateTenantSelfSchema = z.object({
  name: z.string().trim().min(2, 'El nombre debe tener al menos 2 caracteres').max(120).optional(),
  slug: z.string().trim().min(2).max(80).regex(/^[a-z0-9-]+$/, 'El slug solo puede contener minúsculas, números y guiones').optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  address: z.string().trim().max(200).nullable().optional(),
  disabledModules: z.array(z.string()).optional(),
  employeeAllowedModules: z.array(z.string()).optional(),
  operatesWithTables: z.boolean().optional(),
  deliveryModes: z.array(z.enum(['TABLE', 'TAKEAWAY', 'DELIVERY'])).min(1, 'Debe haber al menos una modalidad activa').optional(),
  businessProfile: z.enum(['RETAIL', 'GASTRONOMY', 'SERVICES', 'HYBRID']).optional(),
  businessPreset: z.string().trim().max(60).nullable().optional(),
  applyPreset: z.boolean().optional(),
  posCatalogSource: z.enum(['INVENTORY', 'MENU', 'BOTH']).optional(),
  posTurnEnabled: z.boolean().optional(),
  orderMonitorIcon: z.enum(['chef', 'package', 'clipboard', 'bell', 'truck', 'bag']).optional(),
  applyProfileDefaults: z.boolean().optional(),
  logoUrl: z.string().max(1_500_000, 'El logo es demasiado pesado').nullable().optional(),
  menuBannerUrl: z.string().max(4_000_000, 'La imagen de portada es demasiado pesada').nullable().optional(),
  menuSubtitle: z.string().trim().max(180).nullable().optional(),
  menuAccentColor: z.string().trim().max(20).nullable().optional(),
  menuTheme: z.enum(['DARK', 'LIGHT']).optional(),
  menuPromoTitle: z.string().trim().min(1).max(40).optional(),
  customProductTags: z.array(z.string().trim().min(1).max(30)).max(25).optional(),
  themeAccentColor: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/).nullable().optional(),
  ticketPaperSize: z.enum(['58mm', '80mm', 'A4']).optional(),
  ticketFooterText: z.string().trim().max(160).nullable().optional(),
  ticketAutoSavePdf: z.boolean().optional(),
  ticketCopies: z.number().int().min(1).max(2).optional(),
  disabledPaymentMethods: z.array(z.enum(['CASH', 'CARD', 'TRANSFER', 'CREDIT_ACCOUNT'])).max(4).optional(),
  storageLocations: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  creditAlertDays: z.number().int().min(1).max(365).nullable().optional(),
  creditAlertMaxAmount: z.number().min(0).max(1_000_000_000).nullable().optional(),
  multiOfflineEnabled: z.boolean().optional(),
  cashDrawerEnabled: z.boolean().optional(),
  cashDrawerAutoOpen: z.boolean().optional(),
  customerDisplayEnabled: z.boolean().optional(),
  weighingScaleEnabled: z.boolean().optional(),
  modifiersEnabled: z.boolean().optional(),
  recipesEnabled: z.boolean().optional(),
  allowNegativeRecipeStock: z.boolean().optional(),
  kitchenSectorsConfig: z.array(z.object({
    id: z.string().min(1).max(40),
    name: z.string().trim().min(1).max(40),
    categoryIds: z.array(z.string()).default([]),
    autoPrint: z.boolean().optional().default(false),
  })).max(8).nullable().optional(),
  mpPointEnabled: z.boolean().optional(),
  mpPosId: z.string().trim().max(80).nullable().optional(),
  mpStoreId: z.string().trim().max(80).nullable().optional(),
  offlinePrimaryDeviceId: z.string().trim().max(100).nullable().optional(),
  offlinePrimaryDeviceName: z.string().trim().max(80).nullable().optional(),
  multiCurrencyEnabled: z.boolean().optional(),
  usdRateMode: z.enum(['BLUE_VENTA', 'OFICIAL_VENTA', 'MEP_VENTA', 'MANUAL']).optional(),
  usdRateValue: z.number().positive().max(1_000_000).nullable().optional(),
  eurRateValue: z.number().positive().max(1_000_000).nullable().optional(),
  currencyRoundTo: z.number().int().min(0).max(5000).optional(),
  publicCurrencySwitcher: z.boolean().optional(),
  autoCashEnabled: z.boolean().optional(),
  autoCashOpenEnabled: z.boolean().optional(),
  autoCashCloseEnabled: z.boolean().optional(),
  menuHoursEnabled: z.boolean().optional(),
  menuOrderCutoffMinutes: z.number().int().min(0).max(240).optional(),
  businessHours: z
    .record(
      z.enum(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']),
      z.object({
        enabled: z.boolean(),
        open: z.string().regex(/^\d{2}:\d{2}$/).optional(),
        close: z.string().regex(/^\d{2}:\d{2}$/).optional(),
        shifts: z
          .array(
            z.object({
              open: z.string().regex(/^\d{2}:\d{2}$/),
              close: z.string().regex(/^\d{2}:\d{2}$/),
            }),
          )
          .min(1)
          .max(6)
          .optional(),
      }),
    )
    .nullable()
    .optional(),
  specialHours: z
    .array(
      z.object({
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        label: z.string().trim().max(60).optional(),
        closed: z.boolean(),
        shifts: z
          .array(
            z.object({
              open: z.string().regex(/^\d{2}:\d{2}$/),
              close: z.string().regex(/^\d{2}:\d{2}$/),
            }),
          )
          .max(6)
          .default([]),
      }),
    )
    .max(60)
    .nullable()
    .optional(),
  orderNotifyWhatsappEnabled: z.boolean().optional(),
  orderNotifyWhatsappPhones: z.array(z.string().trim().min(6).max(25)).max(10).optional(),
  deliveryConfig: z.object({
    pickupEnabled: z.boolean().optional(),
    pickupInstructions: z.string().trim().max(180).optional(),
    deliveryEnabled: z.boolean().optional(),
    coverageArea: z.string().trim().max(140).optional(),
    feeMode: z.enum(['FREE', 'FIXED', 'COORDINATE']).optional(),
    fixedFee: z.number().min(0).max(1_000_000).optional(),
    freeAbove: z.number().min(0).max(100_000_000).nullable().optional(),
    minOrder: z.number().min(0).max(100_000_000).nullable().optional(),
    estimatedTime: z.string().trim().max(60).optional(),
    whatsappNumber: z.string().trim().max(30).optional(),
    allowMpOnline: z.boolean().optional(),
    zones: z.array(z.object({
      id: z.string().min(1).max(40),
      name: z.string().trim().min(1).max(60),
      fee: z.number().min(0).max(1_000_000),
      estimatedTime: z.string().trim().max(40).optional(),
    })).max(20).optional(),
  }).nullable().optional(),
  bookingConfig: z.object({
    slotIntervalMin: z.number().int().min(5).max(180).optional(),
    maxConcurrentBookings: z.number().int().min(1).max(50).optional(),
    includeServices: z.boolean().optional(),
  }).nullable().optional(),
  onboardingCompleted: z.boolean().optional(),
  showWholesaleInStore: z.boolean().optional(),
});

router.patch('/tenant', authenticate, tenantGuard, requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const parsed = updateTenantSelfSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0]?.message ?? 'Datos inválidos' });
      return;
    }

    const d = parsed.data;
    const subForGate = await prisma.subscription.findUnique({
      where: { tenantId },
      select: { plan: true, hasPOS: true, hasPaymentGateway: true },
    });
    const planNorm = String(subForGate?.plan ?? 'BASIC').toUpperCase();
    const tierRank =
      planNorm === 'PRO' || planNorm === 'PREMIUM' || planNorm === 'ENTERPRISE'
        ? 3
        : planNorm === 'PLUS' || planNorm === 'CUSTOM' || planNorm === 'PROFESIONAL'
          ? 2
          : planNorm === 'MENU_ONLY'
            ? 0
            : 1;

    if (d.cashDrawerEnabled === true && !subForGate?.hasPOS) {
      res.status(403).json({ error: 'El cajón de dinero físico requiere un plan con Punto de Venta (Plan Inicial o superior).' });
      return;
    }
    if (
      (d.customerDisplayEnabled === true ||
        d.modifiersEnabled === true ||
        d.recipesEnabled === true ||
        (Array.isArray(d.kitchenSectorsConfig) && d.kitchenSectorsConfig.length > 0)) &&
      tierRank < 2
    ) {
      res.status(403).json({ error: 'Pantalla Cliente, Modificadores, Recetas/Escandallos y Sectores de comanda están disponibles desde el Plan Plus.' });
      return;
    }
    if (d.mpPointEnabled === true && !subForGate?.hasPaymentGateway && tierRank < 3) {
      res.status(403).json({ error: 'El cobro con QR dinámico / Mercado Pago Point está disponible en el Plan Pro.' });
      return;
    }

    if (d.slug) {
      const existing = await prisma.tenant.findFirst({
        where: { slug: d.slug, id: { not: tenantId } },
        select: { id: true },
      });
      if (existing) {
        res.status(409).json({ error: `El slug "${d.slug}" ya está en uso por otro comercio` });
        return;
      }
    }

    const currentTenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: {
        businessProfile: true,
        posCatalogSource: true,
        disabledModules: true,
        autoCashOpenEnabled: true,
        autoCashCloseEnabled: true,
        orderNotifyWhatsappEnabled: true,
        orderNotifyWhatsappPhones: true,
        whatsappEverConnected: true,
      },
    });

    const presetObj = d.businessPreset && d.applyPreset
      ? resolveBusinessPreset(d.businessPreset)
      : null;

    const profilePreset = !presetObj && d.businessProfile && d.applyProfileDefaults
      ? BUSINESS_PROFILES[d.businessProfile as BusinessProfileKey]
      : null;

    const resolvedBusinessProfile = presetObj
      ? presetObj.profile
      : d.businessProfile;
    const resolvedDisabledModules = presetObj
      ? presetObj.disabledModules
      : profilePreset
        ? profilePreset.defaultDisabledModules
        : d.disabledModules;
    const resolvedOperatesWithTables = presetObj
      ? presetObj.operatesWithTables
      : profilePreset
        ? profilePreset.operatesWithTables
        : d.operatesWithTables;
    let resolvedPosCatalogSource = presetObj
      ? presetObj.posCatalogSource
      : profilePreset
        ? profilePreset.posCatalogSource
        : d.posCatalogSource;
    const resolvedPosTurnEnabled = presetObj
      ? presetObj.posTurnEnabled
      : profilePreset
        ? profilePreset.posTurnEnabled
        : d.posTurnEnabled;
    const resolvedOrderMonitorIcon = presetObj
      ? presetObj.orderMonitorIcon
      : profilePreset
        ? profilePreset.orderMonitorIcon
        : d.orderMonitorIcon;

    // En GASTRONOMY el POS siempre usa solo el Menú QR; habilitar Inventario/Insumos no cambia el POS
    const effectiveProfile = resolvedBusinessProfile ?? currentTenant?.businessProfile ?? 'RETAIL';
    if (effectiveProfile === 'GASTRONOMY') {
      resolvedPosCatalogSource = 'MENU';
    }

    let nextDeliveryModes = presetObj ? presetObj.deliveryModes : d.deliveryModes;
    if (resolvedOperatesWithTables === false && nextDeliveryModes) {
      nextDeliveryModes = nextDeliveryModes.filter((m) => m !== 'TABLE');
      if (nextDeliveryModes.length === 0) nextDeliveryModes = ['TAKEAWAY'];
    }

    const nextAutoCashOpen = d.autoCashOpenEnabled ?? (d.autoCashEnabled !== undefined ? d.autoCashEnabled : currentTenant?.autoCashOpenEnabled ?? false);
    const nextAutoCashClose = d.autoCashCloseEnabled ?? (d.autoCashEnabled !== undefined ? d.autoCashEnabled : currentTenant?.autoCashCloseEnabled ?? false);
    const nextAutoCashEnabled = Boolean(nextAutoCashOpen || nextAutoCashClose);
    const autoCashTouched = d.autoCashEnabled !== undefined || d.autoCashOpenEnabled !== undefined || d.autoCashCloseEnabled !== undefined;

    // Si se activan Recetas / Escandallos, habilitar Inventario automáticamente para cargar insumos y costos
    let finalDisabledModules = resolvedDisabledModules;
    if (d.recipesEnabled === true) {
      const baseDisabled = finalDisabledModules ?? currentTenant?.disabledModules ?? [];
      if (baseDisabled.includes('mod:inventory')) {
        finalDisabledModules = baseDisabled.filter((m) => m !== 'mod:inventory');
      }
    }

    // Requisito obligatorio (una sola vez): para activar Tienda Online (hasEcommerce) en Comercio/Servicios,
    // el comercio debe haber vinculado WhatsApp o activado los avisos al menos una vez.
    const wasEcommerceDisabled = (currentTenant?.disabledModules ?? []).includes('hasEcommerce');
    const willEnableEcommerce =
      finalDisabledModules !== undefined &&
      wasEcommerceDisabled &&
      !finalDisabledModules.includes('hasEcommerce');
    const nextWaEnabled = d.orderNotifyWhatsappEnabled ?? currentTenant?.orderNotifyWhatsappEnabled ?? false;
    const nextWaPhones = d.orderNotifyWhatsappPhones ?? currentTenant?.orderNotifyWhatsappPhones ?? [];
    const waUnlockedNow = isStoreWhatsappUnlocked(tenantId, {
      whatsappEverConnected: currentTenant?.whatsappEverConnected,
      orderNotifyWhatsappEnabled: nextWaEnabled,
      orderNotifyWhatsappPhones: nextWaPhones,
    });
    if (willEnableEcommerce && effectiveProfile !== 'GASTRONOMY' && !waUnlockedNow) {
      res.status(400).json({
        error: 'Para activar la Tienda Online primero vinculá tu WhatsApp (por QR o avisos de pedidos) en Configuración → Integraciones.',
      });
      return;
    }

    const updated = await prisma.tenant.update({
      where: { id: tenantId },
      data: {
        ...(d.name !== undefined ? { name: d.name } : {}),
        ...(d.slug !== undefined ? { slug: d.slug } : {}),
        ...(d.phone !== undefined ? { phone: d.phone || null } : {}),
        ...(d.address !== undefined ? { address: d.address || null } : {}),
        ...(finalDisabledModules !== undefined ? { disabledModules: finalDisabledModules } : {}),
        ...(d.employeeAllowedModules !== undefined ? { employeeAllowedModules: d.employeeAllowedModules } : {}),
        ...(resolvedOperatesWithTables !== undefined ? { operatesWithTables: resolvedOperatesWithTables } : {}),
        ...(nextDeliveryModes !== undefined ? { deliveryModes: nextDeliveryModes } : {}),
        ...(resolvedBusinessProfile !== undefined ? { businessProfile: resolvedBusinessProfile } : {}),
        ...(d.businessPreset !== undefined ? { businessPreset: d.businessPreset } : {}),
        ...(resolvedPosCatalogSource !== undefined ? { posCatalogSource: resolvedPosCatalogSource } : {}),
        ...(resolvedPosTurnEnabled !== undefined ? { posTurnEnabled: resolvedPosTurnEnabled } : {}),
        ...(resolvedOrderMonitorIcon !== undefined ? { orderMonitorIcon: resolvedOrderMonitorIcon } : {}),
        ...(d.logoUrl !== undefined ? { logoUrl: d.logoUrl || null } : {}),
        ...(d.menuBannerUrl !== undefined ? { menuBannerUrl: d.menuBannerUrl || null } : {}),
        ...(d.menuSubtitle !== undefined ? { menuSubtitle: d.menuSubtitle || null } : {}),
        ...(d.menuAccentColor !== undefined ? { menuAccentColor: d.menuAccentColor || null } : {}),
        ...(d.menuTheme !== undefined ? { menuTheme: d.menuTheme } : {}),
        ...(d.menuPromoTitle !== undefined ? { menuPromoTitle: d.menuPromoTitle } : {}),
        ...(d.customProductTags !== undefined ? { customProductTags: Array.from(new Set(d.customProductTags.map((t) => t.trim()).filter(Boolean))) } : {}),
        ...(d.themeAccentColor !== undefined ? { themeAccentColor: d.themeAccentColor || null } : {}),
        ...(d.ticketPaperSize !== undefined ? { ticketPaperSize: d.ticketPaperSize } : {}),
        ...(d.ticketFooterText !== undefined ? { ticketFooterText: d.ticketFooterText || null } : {}),
        ...(d.ticketAutoSavePdf !== undefined ? { ticketAutoSavePdf: d.ticketAutoSavePdf } : {}),
        ...(d.ticketCopies !== undefined ? { ticketCopies: d.ticketCopies } : {}),
        ...(d.disabledPaymentMethods !== undefined ? { disabledPaymentMethods: Array.from(new Set(d.disabledPaymentMethods)) } : {}),
        ...(d.storageLocations !== undefined ? { storageLocations: Array.from(new Set(d.storageLocations.map((s) => s.trim()).filter(Boolean))) } : {}),
        ...(d.creditAlertDays !== undefined ? { creditAlertDays: d.creditAlertDays } : {}),
        ...(d.creditAlertMaxAmount !== undefined ? { creditAlertMaxAmount: d.creditAlertMaxAmount } : {}),
        ...(d.multiOfflineEnabled !== undefined ? { multiOfflineEnabled: d.multiOfflineEnabled } : {}),
        ...(d.cashDrawerEnabled !== undefined ? { cashDrawerEnabled: d.cashDrawerEnabled } : {}),
        ...(d.cashDrawerAutoOpen !== undefined ? { cashDrawerAutoOpen: d.cashDrawerAutoOpen } : {}),
        ...(d.customerDisplayEnabled !== undefined ? { customerDisplayEnabled: d.customerDisplayEnabled } : {}),
        ...(d.weighingScaleEnabled !== undefined ? { weighingScaleEnabled: d.weighingScaleEnabled } : {}),
        ...(d.modifiersEnabled !== undefined ? { modifiersEnabled: d.modifiersEnabled } : {}),
        ...(d.recipesEnabled !== undefined ? { recipesEnabled: d.recipesEnabled } : {}),
        ...(d.allowNegativeRecipeStock !== undefined ? { allowNegativeRecipeStock: d.allowNegativeRecipeStock } : {}),
        ...(d.kitchenSectorsConfig !== undefined ? { kitchenSectorsConfig: d.kitchenSectorsConfig as any } : {}),
        ...(d.mpPointEnabled !== undefined ? { mpPointEnabled: d.mpPointEnabled } : {}),
        ...(d.mpPosId !== undefined ? { mpPosId: d.mpPosId || null } : {}),
        ...(d.mpStoreId !== undefined ? { mpStoreId: d.mpStoreId || null } : {}),
        ...(d.offlinePrimaryDeviceId !== undefined ? { offlinePrimaryDeviceId: d.offlinePrimaryDeviceId || null } : {}),
        ...(d.offlinePrimaryDeviceName !== undefined ? { offlinePrimaryDeviceName: d.offlinePrimaryDeviceName || null } : {}),
        ...(d.multiCurrencyEnabled !== undefined ? { multiCurrencyEnabled: d.multiCurrencyEnabled } : {}),
        ...(d.usdRateMode !== undefined ? { usdRateMode: d.usdRateMode } : {}),
        ...(d.usdRateValue !== undefined ? { usdRateValue: d.usdRateValue } : {}),
        ...(d.eurRateValue !== undefined ? { eurRateValue: d.eurRateValue } : {}),
        ...(d.currencyRoundTo !== undefined ? { currencyRoundTo: d.currencyRoundTo } : {}),
        ...(d.publicCurrencySwitcher !== undefined ? { publicCurrencySwitcher: d.publicCurrencySwitcher } : {}),
        ...(d.usdRateValue !== undefined || d.eurRateValue !== undefined ? { currencyRateUpdatedAt: new Date() } : {}),
        ...(autoCashTouched ? { autoCashEnabled: nextAutoCashEnabled, autoCashOpenEnabled: nextAutoCashOpen, autoCashCloseEnabled: nextAutoCashClose } : {}),
        ...(d.menuHoursEnabled !== undefined ? { menuHoursEnabled: d.menuHoursEnabled } : {}),
        ...(d.menuOrderCutoffMinutes !== undefined ? { menuOrderCutoffMinutes: d.menuOrderCutoffMinutes } : {}),
        ...(d.businessHours !== undefined ? { businessHours: d.businessHours as any } : {}),
        ...(d.specialHours !== undefined ? { specialHours: d.specialHours as any } : {}),
        ...(d.orderNotifyWhatsappEnabled !== undefined ? { orderNotifyWhatsappEnabled: d.orderNotifyWhatsappEnabled } : {}),
        ...(d.orderNotifyWhatsappPhones !== undefined ? { orderNotifyWhatsappPhones: d.orderNotifyWhatsappPhones.map((p) => p.replace(/\D/g, '')).filter(Boolean) } : {}),
        ...(waUnlockedNow && !currentTenant?.whatsappEverConnected ? { whatsappEverConnected: true } : {}),
        ...(d.deliveryConfig !== undefined ? { deliveryConfig: d.deliveryConfig as any } : {}),
        ...(d.bookingConfig !== undefined ? { bookingConfig: d.bookingConfig as any } : {}),
        ...(d.onboardingCompleted !== undefined ? { onboardingCompleted: d.onboardingCompleted } : {}),
        ...(d.showWholesaleInStore !== undefined ? { showWholesaleInStore: d.showWholesaleInStore } : {}),
      },
      select: { id: true, name: true, slug: true, address: true, phone: true, logoUrl: true, disabledModules: true, employeeAllowedModules: true, operatesWithTables: true, deliveryModes: true, deliveryConfig: true, bookingConfig: true, businessProfile: true, businessPreset: true, posCatalogSource: true, posTurnEnabled: true, orderMonitorIcon: true, menuBannerUrl: true, menuSubtitle: true, menuAccentColor: true, menuTheme: true, menuPromoTitle: true, customProductTags: true, themeAccentColor: true, ticketPaperSize: true, ticketFooterText: true, ticketAutoSavePdf: true, ticketCopies: true, disabledPaymentMethods: true, storageLocations: true, creditAlertDays: true, creditAlertMaxAmount: true, multiOfflineEnabled: true, cashDrawerEnabled: true, cashDrawerAutoOpen: true, customerDisplayEnabled: true, weighingScaleEnabled: true, modifiersEnabled: true, recipesEnabled: true, allowNegativeRecipeStock: true, kitchenSectorsConfig: true, mpPointEnabled: true, mpPosId: true, mpStoreId: true, offlinePrimaryDeviceId: true, offlinePrimaryDeviceName: true, multiCurrencyEnabled: true, usdRateMode: true, usdRateValue: true, eurRateValue: true, currencyRoundTo: true, currencyRateUpdatedAt: true, publicCurrencySwitcher: true, autoCashEnabled: true, autoCashOpenEnabled: true, autoCashCloseEnabled: true, menuHoursEnabled: true, menuOrderCutoffMinutes: true, businessHours: true, specialHours: true, onboardingCompleted: true, orderNotifyWhatsappEnabled: true, orderNotifyWhatsappPhones: true, whatsappEverConnected: true, showWholesaleInStore: true },
    });

    const currencyTouched =
      d.multiCurrencyEnabled === true ||
      d.publicCurrencySwitcher === true ||
      d.usdRateMode !== undefined ||
      d.usdRateValue !== undefined ||
      d.eurRateValue !== undefined ||
      d.currencyRoundTo !== undefined;

    if (currencyTouched) {
      await syncTenantCurrencyRates(tenantId, {
        forceFetch: d.usdRateMode !== undefined && d.usdRateMode !== 'MANUAL',
        recalculateProducts: true,
      }).catch((err) => console.error('[CurrencySync]', err));
    }

    await prisma.auditLog.create({
      data: {
        tenantId,
        userId,
        action: 'UPDATE',
        entity: 'Tenant',
        entityId: tenantId,
        newValues: d as object,
        ipAddress: req.ip,
      },
    });

    realtimeBus.publish(tenantId, 'tenant:updated', { actorId: userId });

    if (autoCashTouched || d.businessHours !== undefined) {
      runAutoCashCheck().catch((err) => console.error('[AutoCashCheck]', err));
    }

    res.json({ tenant: updated });
    if (d.employeeAllowedModules !== undefined) {
      invalidateEmployeeModulesCache(tenantId);
    }
  } catch (err: unknown) {
    console.error(err);
    res.status(500).json({ error: 'Error al actualizar el comercio' });
  }
});

// POST /api/auth/tenant/sync-currency — Sincroniza cotización Blue/Oficial/MEP + EUR y recalcula productos en USD/EUR
router.post('/tenant/sync-currency', authenticate, tenantGuard, requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const result = await syncTenantCurrencyRates(tenantId, {
      forceFetch: true,
      recalculateProducts: true,
    });
    res.json(result);
  } catch (err) {
    console.error('[CurrencySync POST]', err);
    res.status(500).json({ error: 'No se pudo actualizar la cotización en este momento' });
  }
});

// ── POST /api/auth/forgot-password ─────────────────────────────────────────
const forgotSchema = z.object({
  email:        z.string().email(),
  tenantSlug:   z.string().min(1),
  contactPhone: z.string().trim().max(30).optional().nullable(),
  notes:        z.string().trim().max(300).optional().nullable(),
});

router.post('/forgot-password', forgotLimiter, async (req: Request, res: Response) => {
  try {
    const { email, tenantSlug, contactPhone, notes } = forgotSchema.parse(req.body);
    const ticketCode = `SUP-${Math.floor(1000 + Math.random() * 9000)}`;
    const tenant = await prisma.tenant.findUnique({
      where: { slug: tenantSlug },
      select: { id: true, name: true, slug: true, phone: true },
    });

    const user = tenant
      ? await prisma.user.findUnique({
          where: { tenantId_email: { tenantId: tenant.id, email } },
        })
      : null;

    let resetUrl: string | null = null;
    let rawToken: string | null = null;

    if (tenant && user && user.isActive) {
      rawToken = randomUUID();
      const expiry = new Date(Date.now() + 60 * 60 * 1000); // 1 hora
      const hashedToken = await bcrypt.hash(rawToken, 10);

      await prisma.user.update({
        where: { id: user.id },
        data:  { resetToken: hashedToken, resetTokenExpiry: expiry },
      });

      const baseWeb = (process.env.WEB_URL ?? 'https://pos.crmprisma.com.ar').replace(/\/$/, '');
      resetUrl = `${baseWeb}/reset-password?token=${rawToken}&slug=${tenantSlug}`;

      // Envío automático únicamente al email registrado del usuario (nunca a contactPhone del body)
      import('../services/email.service')
        .then(({ sendPasswordResetEmail }) => sendPasswordResetEmail(email, resetUrl!, tenant.name))
        .catch(() => {});
    }

    // Registrar ticket en SuperAdmin (/platform/support) SIN persistir el rawToken en texto plano
    await prisma.passwordResetRequest.create({
      data: {
        ticketCode,
        tenantId: tenant?.id ?? null,
        tenantSlug,
        tenantName: tenant?.name ?? null,
        userId: user?.id ?? null,
        userEmail: email,
        userName: user?.name ?? null,
        contactPhone: contactPhone?.trim() || tenant?.phone || null,
        status: resetUrl ? 'AUTO_SENT' : 'PENDING',
        resetUrl: null,
        notes: notes?.trim() || null,
      },
    });

    // Avisar al WhatsApp de Soporte del SuperAdmin
    const supportNumber = (process.env.SUPPORT_WHATSAPP_NUMBER ?? '5491178149813').replace(/\D/g, '');
    if (supportNumber.length >= 8 && tenant) {
      const adminAlert =
        `🔐 *Solicitud de Recuperación (${ticketCode})*\n` +
        `🏪 *Comercio:* ${tenant.name} (${tenant.slug})\n` +
        `📧 *Usuario:* ${email}\n` +
        (contactPhone ? `📱 *WhatsApp cliente:* ${contactPhone}\n` : '') +
        `⚡ *Estado:* ${resetUrl ? 'Enlace generado y auto-enviado' : 'Requiere revisión manual'}`;
      import('../services/whatsapp.service')
        .then(({ sendWhatsAppMessage }) => sendWhatsAppMessage(tenant.id, supportNumber, adminAlert))
        .catch(() => {});
    }

    res.json({
      ok: true,
      ticketCode,
      supportWhatsapp: supportNumber || null,
      ...(process.env.NODE_ENV !== 'production' && resetUrl ? { _dev_token: rawToken, _dev_url: resetUrl } : {}),
    });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error(err); res.status(500).json({ error: 'Error interno' });
  }
});

// ── POST /api/auth/reset-password ────────────────────────────────────────
const resetSchema = z.object({
  token:       z.string().uuid(),
  tenantSlug:  z.string().min(1),
  newPassword: z.string().min(8),
});

router.post('/reset-password', forgotLimiter, async (req: Request, res: Response) => {
  try {
    const { token, tenantSlug, newPassword } = resetSchema.parse(req.body);
    const tenant = await prisma.tenant.findUnique({ where: { slug: tenantSlug }, include: { franchise: { select: { name: true } } } });
    if (!tenant) { res.status(400).json({ error: 'Token inválido o expirado' }); return; }

    const usersWithTokens = await prisma.user.findMany({
      where: {
        tenantId:          tenant.id,
        resetTokenExpiry:  { gt: new Date() },
        resetToken:        { not: null },
        isActive:          true,
        deletedAt:         null,
      },
    });

    let matchedUser: typeof usersWithTokens[0] | null = null;
    for (const u of usersWithTokens) {
      if (u.resetToken && await bcrypt.compare(token, u.resetToken)) {
        matchedUser = u;
        break;
      }
    }

    if (!matchedUser) { res.status(400).json({ error: 'Token inválido o expirado' }); return; }

    const passwordHash = await bcrypt.hash(newPassword, 12);
    await prisma.user.update({
      where: { id: matchedUser.id },
      data:  { passwordHash, resetToken: null, resetTokenExpiry: null },
    });

    await prisma.auditLog.create({
      data: {
        tenantId: tenant.id,
        userId: matchedUser.id,
        action: 'UPDATE',
        entity: 'User',
        entityId: matchedUser.id,
        newValues: { passwordReset: true },
      },
    });

    await prisma.passwordResetRequest.updateMany({
      where: { tenantId: tenant.id, userEmail: matchedUser.email, status: { in: ['PENDING', 'AUTO_SENT'] } },
      data: { status: 'COMPLETED', resolvedAt: new Date() },
    });

    res.json({ ok: true });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Datos inválidos' }); return; }
    console.error(err); res.status(500).json({ error: 'Error interno' });
  }
});

// ── POST /api/auth/profile/request-email-code — Código de verificación para cambio de email ──
router.post('/profile/request-email-code', authenticate, sensitiveAuthLimiter, async (req: Request, res: Response) => {
  try {
    const { userId, tenantId } = req.user!;
    const { newEmail, currentPassword } = z.object({
      newEmail: z.string().email('Ingresá un email válido').toLowerCase().trim(),
      currentPassword: z.string().min(1, 'Ingresá tu contraseña actual'),
    }).parse(req.body);

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) { res.status(404).json({ error: 'Usuario no encontrado' }); return; }

    const valid = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!valid) { res.status(401).json({ error: 'Contraseña actual incorrecta' }); return; }

    if (newEmail === user.email) {
      res.status(400).json({ error: 'El nuevo email es igual al actual' });
      return;
    }

    const exists = await prisma.user.findUnique({
      where: { tenantId_email: { tenantId, email: newEmail } },
    });
    if (exists) {
      res.status(409).json({ error: 'Ya existe otro usuario con ese email en este comercio' });
      return;
    }

    const code = String(Math.floor(100000 + Math.random() * 900000));
    const codeHash = await bcrypt.hash(code, 8);
    const expiry = new Date(Date.now() + 15 * 60 * 1000);

    await prisma.user.update({
      where: { id: userId },
      data: {
        emailChangeCode: codeHash,
        emailChangePending: newEmail,
        emailChangeExpiry: expiry,
      },
    });

    if (process.env.NODE_ENV !== 'production') {
      console.log(`[PROFILE][DEV] Código de verificación para cambio de email (${newEmail}): ${code}`);
    }

    res.json({
      ok: true,
      message: `Código de verificación enviado a ${newEmail}`,
      ...(process.env.NODE_ENV !== 'production' ? { _dev_code: code } : {}),
    });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: err.errors[0]?.message ?? 'Datos inválidos' }); return; }
    console.error(err); res.status(500).json({ error: 'Error al generar código de verificación' });
  }
});

// ── PATCH /api/auth/profile — Editar perfil, credenciales y preferencias del usuario ──
const updateProfileSchema = z.object({
  name: z.string().trim().min(2, 'El nombre debe tener al menos 2 caracteres').max(80).optional(),
  email: z.string().email('Email inválido').toLowerCase().trim().optional(),
  newPassword: z.string().min(6, 'La contraseña debe tener al menos 6 caracteres').optional(),
  pin: z.string().length(4, 'El PIN debe tener 4 dígitos').regex(/^\d{4}$/, 'El PIN debe ser numérico').nullable().optional(),
  avatarUrl: z.string().max(600000, 'La imagen es demasiado pesada').nullable().optional(),
  currentPassword: z.string().optional(),
  emailVerificationCode: z.string().trim().optional(),
  hideOnboardingTour: z.boolean().optional(),
  uiMode: z.enum(['STANDARD', 'TABLET', 'SIMPLIFIED']).optional(),
});

router.patch('/profile', authenticate, async (req: Request, res: Response) => {
  try {
    const { userId, tenantId } = req.user!;
    const parsed = updateProfileSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0]?.message ?? 'Datos inválidos' });
      return;
    }
    const d = parsed.data;

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) { res.status(404).json({ error: 'Usuario no encontrado' }); return; }

    const isSensitiveChange =
      d.name !== undefined ||
      d.email !== undefined ||
      d.newPassword !== undefined ||
      d.pin !== undefined;

    if (isSensitiveChange) {
      if (!d.currentPassword) {
        res.status(400).json({ error: 'Debés ingresar tu contraseña actual para confirmar cambios en tu cuenta' });
        return;
      }
      const valid = await bcrypt.compare(d.currentPassword, user.passwordHash);
      if (!valid) {
        res.status(401).json({ error: 'Contraseña actual incorrecta' });
        return;
      }
    }

    const updateData: Record<string, unknown> = {};
    if (d.hideOnboardingTour !== undefined) updateData.hideOnboardingTour = d.hideOnboardingTour;
    if (d.avatarUrl !== undefined) {
      if (d.avatarUrl) {
        const v = validateDataUrlUpload(d.avatarUrl, 'image', 600 * 1024);
        if (!v.ok) { res.status(400).json({ error: v.error }); return; }
      }
      updateData.avatarUrl = d.avatarUrl;
    }
    if (d.uiMode !== undefined) updateData.uiMode = d.uiMode;
    if (d.name !== undefined) updateData.name = d.name;

    if (d.email !== undefined && d.email !== user.email) {
      const exists = await prisma.user.findUnique({
        where: { tenantId_email: { tenantId, email: d.email } },
      });
      if (exists && exists.id !== userId) {
        res.status(409).json({ error: 'Ya existe otro usuario con ese email en este comercio' });
        return;
      }
      // Obligar verificación por código para cualquier cambio de email (sin bypass)
      if (!user.emailChangeCode || user.emailChangePending !== d.email) {
        res.status(400).json({ error: 'Primero solicitá un código de verificación para el nuevo correo electrónico' });
        return;
      }
      if (!d.emailVerificationCode) {
        res.status(400).json({ error: 'Ingresá el código de verificación enviado al nuevo correo' });
        return;
      }
      if (!user.emailChangeExpiry || user.emailChangeExpiry < new Date()) {
        res.status(400).json({ error: 'El código de verificación expiró. Solicitá uno nuevo.' });
        return;
      }
      const codeOk = await bcrypt.compare(d.emailVerificationCode, user.emailChangeCode);
      if (!codeOk) {
        res.status(400).json({ error: 'Código de verificación incorrecto' });
        return;
      }
      updateData.email = d.email;
      updateData.emailChangeCode = null;
      updateData.emailChangePending = null;
      updateData.emailChangeExpiry = null;
    }

    if (d.newPassword) {
      updateData.passwordHash = await bcrypt.hash(d.newPassword, 10);
      invalidateAuthCache({ userId, markRevokedNow: true });
    }
    if (d.pin !== undefined) {
      updateData.pin = d.pin ? await bcrypt.hash(d.pin, 10) : null;
    }

    const updated = await prisma.user.update({
      where: { id: userId },
      data: updateData,
      select: { id: true, name: true, email: true, role: true, isActive: true, hideOnboardingTour: true, avatarUrl: true, permissions: true, uiMode: true },
    });

    if (isSensitiveChange) {
      await prisma.auditLog.create({
        data: {
          tenantId,
          userId,
          action: 'UPDATE',
          entity: 'User',
          entityId: userId,
          newValues: {
            ...(d.name !== undefined ? { name: d.name } : {}),
            ...(d.email !== undefined ? { email: d.email } : {}),
            ...(d.newPassword ? { passwordChanged: true } : {}),
            ...(d.pin !== undefined ? { pinUpdated: true } : {}),
          },
          ipAddress: req.ip,
        },
      });
    }

    res.json({ user: updated });
  } catch (err) {
    console.error('[Profile PATCH]', err);
    res.status(500).json({ error: 'Error al actualizar el perfil' });
  }
});

// ── POST /api/auth/upgrade-plan — Upgradear plan mediante transferencia bancaria + comprobante ──
const upgradePlanSchema = z.object({
  targetPlan:      z.enum(['MENU_ONLY', 'BASIC', 'PLUS', 'PRO', 'CUSTOM']),
  billingCycle:    z.enum(['MONTHLY', 'ANNUAL']).default('MONTHLY'),
  customModules:   z.array(z.string()).optional().default([]),
  receiptDataUrl:  z.string().min(20, 'Subí el comprobante de transferencia').max(5_000_000, 'El comprobante supera el tamaño máximo (4MB)'),
  receiptFileName: z.string().max(180).optional(),
  notes:           z.string().max(300).optional(),
});

const PLAN_DISPLAY_NAMES: Record<string, string> = {
  MENU_ONLY: 'Menú QR',
  BASIC: 'Inicial',
  PLUS: 'Profesional (Plus)',
  PRO: 'Empresarial (Pro)',
  CUSTOM: 'Personalizado',
};

router.post('/upgrade-plan', authenticate, requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    const parsed = upgradePlanSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0]?.message ?? 'Datos inválidos' });
      return;
    }
    const d = parsed.data;
    const receiptCheck = validateDataUrlUpload(d.receiptDataUrl, 'image_or_pdf', 4 * 1024 * 1024);
    if (!receiptCheck.ok) {
      res.status(400).json({ error: receiptCheck.error });
      return;
    }
    const pricing = await getPlatformPricing();
    const resolvedMods = d.targetPlan === 'CUSTOM' ? resolveCustomModulesWithDeps(d.customModules) : [];
    const amount = calculatePlanPrice(pricing, d.targetPlan, d.billingCycle, resolvedMods);

    // No activar módulos pagos antes de aprobación del comprobante (evita auto-upgrade sin pago)
    const [proof, updatedSub] = await prisma.$transaction([
      prisma.subscriptionTransferProof.create({
        data: {
          tenantId,
          targetPlan: d.targetPlan,
          customModules: resolvedMods,
          billingCycle: d.billingCycle,
          amount,
          receiptDataUrl: d.receiptDataUrl,
          receiptFileName: d.receiptFileName || 'comprobante',
          type: 'UPGRADE',
          status: 'PENDING',
          notes: d.notes || null,
        },
      }),
      prisma.subscription.update({
        where: { tenantId },
        data: {
          paymentStatus: 'pending_review',
        },
      }),
    ]);

    await prisma.auditLog.create({
      data: {
        tenantId,
        userId,
        action: 'UPGRADE_PLAN',
        entity: 'Subscription',
        entityId: updatedSub.id,
        newValues: { targetPlan: d.targetPlan, customModules: resolvedMods, billingCycle: d.billingCycle, amount, proofId: proof.id },
        ipAddress: req.ip,
      },
    });

    const [tenantInfo, actorInfo] = await Promise.all([
      prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true, slug: true } }),
      prisma.user.findUnique({ where: { id: userId }, select: { name: true, email: true } }),
    ]);

    notifyTelegramEvent({
      title: '💸 Nuevo Comprobante de Pago (Upgrade / Renovación)',
      lines: [
        { label: 'Comercio', value: `${tenantInfo?.name ?? tenantId} (/${tenantInfo?.slug ?? ''})` },
        { label: 'Usuario', value: `${actorInfo?.name ?? 'Admin'} <${actorInfo?.email ?? ''}>` },
        { label: 'Plan', value: `${PLAN_DISPLAY_NAMES[d.targetPlan] ?? d.targetPlan} (${d.billingCycle === 'ANNUAL' ? 'Anual' : 'Mensual'})` },
        ...(resolvedMods.length > 0 ? [{ label: 'Módulos', value: resolvedMods.join(', ') }] : []),
        { label: 'Monto', value: `$${Number(amount).toLocaleString('es-AR')}` },
      ],
      adminPath: '/platform/billing',
      attachmentDataUrl: d.receiptDataUrl,
      attachmentFileName: d.receiptFileName || 'comprobante',
    });

    const planLabel = PLAN_DISPLAY_NAMES[d.targetPlan] ?? d.targetPlan;
    res.status(201).json({
      ok: true,
      proofId: proof.id,
      subscription: { ...updatedSub, planName: planLabel, billingStatus: evaluateBillingStatus(updatedSub) },
      message: `Recibimos tu comprobante para ${planLabel}. Lo revisaremos a la brevedad para habilitar tu nuevo plan.`,
    });
  } catch (err) {
    console.error('[Upgrade Plan POST]', err);
    res.status(500).json({ error: 'Error al procesar el cambio de plan' });
  }
});

// ── GET /api/auth/transfer-proofs — Historial de comprobantes enviados por el comercio ──
router.get('/transfer-proofs', authenticate, requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId } = req.user!;
    const proofs = await prisma.subscriptionTransferProof.findMany({
      where: { tenantId },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: {
        id: true,
        targetPlan: true,
        billingCycle: true,
        amount: true,
        receiptFileName: true,
        type: true,
        status: true,
        createdAt: true,
      },
    });
    res.json(proofs.map((p) => ({ ...p, amount: Number(p.amount) })));
  } catch (err) {
    console.error('[Transfer Proofs GET]', err);
    res.status(500).json({ error: 'Error al cargar comprobantes' });
  }
});

// ── POST /api/auth/submit-payment-proof — Subir comprobante de regularización/renovación (disponible en mora o bloqueado) ──
router.post('/submit-payment-proof', authenticate, requireAdmin, async (req: Request, res: Response) => {
  try {
    const { tenantId, userId } = req.user!;
    if (!tenantId) { res.status(400).json({ error: 'Comercio no identificado' }); return; }

    const parsed = upgradePlanSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0]?.message ?? 'Datos inválidos' });
      return;
    }
    const d = parsed.data;
    const receiptCheck = validateDataUrlUpload(d.receiptDataUrl, 'image_or_pdf', 4 * 1024 * 1024);
    if (!receiptCheck.ok) {
      res.status(400).json({ error: receiptCheck.error });
      return;
    }
    const tier = resolvePlanTier(d.targetPlan);
    const amount = d.billingCycle === 'ANNUAL' ? tier.annualPrice * 12 : tier.monthlyPrice;

    const [proof, tenantInfo, actorInfo] = await Promise.all([
      prisma.subscriptionTransferProof.create({
        data: {
          tenantId,
          targetPlan: tier.key,
          billingCycle: d.billingCycle,
          amount,
          receiptDataUrl: d.receiptDataUrl,
          receiptFileName: d.receiptFileName || 'comprobante',
          type: 'RENEWAL',
          status: 'PENDING',
          notes: d.notes || 'Regularización / renovación de cuenta',
        },
      }),
      prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true, slug: true } }),
      prisma.user.findUnique({ where: { id: userId }, select: { name: true, email: true } }),
    ]);

    await prisma.subscription.updateMany({
      where: { tenantId },
      data: { paymentStatus: 'pending_review' },
    });

    notifyTelegramEvent({
      title: '🧾 Comprobante de Regularización / Renovación',
      lines: [
        { label: 'Comercio', value: `${tenantInfo?.name ?? tenantId} (/${tenantInfo?.slug ?? ''})` },
        { label: 'Usuario', value: `${actorInfo?.name ?? 'Usuario'} <${actorInfo?.email ?? ''}>` },
        { label: 'Plan', value: `${tier.name} (${d.billingCycle === 'ANNUAL' ? 'Anual' : 'Mensual'})` },
        { label: 'Monto', value: `$${Number(amount).toLocaleString('es-AR')}` },
      ],
      adminPath: '/platform/billing',
      attachmentDataUrl: d.receiptDataUrl,
      attachmentFileName: d.receiptFileName || 'comprobante',
    });

    res.status(201).json({
      ok: true,
      proofId: proof.id,
      message: 'Comprobante enviado correctamente. El administrador verificará tu pago a la brevedad.',
    });
  } catch (err) {
    console.error('[Submit Payment Proof POST]', err);
    res.status(500).json({ error: 'Error al enviar el comprobante' });
  }
});

// ── POST /api/auth/demo-login — Acceso instantáneo a negocios demo por rubro ──
const DEMO_SPECS: Record<BusinessProfileKey | 'RETAIL_PLUS', {
  slug: string;
  name: string;
  email: string;
  address: string;
  items: Array<{ name: string; sku?: string; category: string; scope: 'MENU' | 'INVENTORY'; price: number; costPrice?: number; stock: number; imageUrl?: string; isService?: boolean; isInternalSupply?: boolean; showInMenu?: boolean }>;
}> = {
  GASTRONOMY: {
    slug: 'demo-gastro',
    name: 'Bistró Demo',
    email: 'demo@bistro.local',
    address: 'Av. Santa Fe 1420, CABA',
    items: [
      { name: 'Hamburguesa Doble Cheddar', category: 'Platos Principales', scope: 'MENU', price: 11500, stock: 0 },
      { name: 'Milanesa Napolitana con Fritas', category: 'Platos Principales', scope: 'MENU', price: 13800, stock: 0 },
      { name: 'Empanadas de Carne (x3)', category: 'Entradas', scope: 'MENU', price: 5400, stock: 0 },
      { name: 'Coca-Cola 500ml', category: 'Bebidas', scope: 'MENU', price: 2800, stock: 0 },
      { name: 'Cerveza Artesanal IPA 473ml', category: 'Bebidas', scope: 'MENU', price: 4200, stock: 0 },
      { name: 'Carne Vacuna Picada Especial (kg)', category: 'Insumos Cocina', scope: 'INVENTORY', price: 0, stock: 18, isInternalSupply: true },
      { name: 'Pan de Papa Artesanal (u.)', category: 'Insumos Cocina', scope: 'INVENTORY', price: 0, stock: 60, isInternalSupply: true },
    ],
  },
  RETAIL: {
    slug: 'demo-ferreteria',
    name: 'Comercio & Servicios Demo',
    email: 'demo@ferreteria.local',
    address: 'Av. Rivadavia 5210, CABA',
    items: [
      { name: 'Martillo Carpintero 500g', sku: 'MAN-003', category: 'Herramientas Manuales', scope: 'INVENTORY', price: 12500, costPrice: 7200, stock: 18, imageUrl: 'https://images.unsplash.com/photo-1586864387967-d02ef85d93e8?auto=format&fit=crop&w=600&q=80' },
      { name: 'Juego Destornilladores x6', sku: 'MAN-001', category: 'Herramientas Manuales', scope: 'INVENTORY', price: 16900, costPrice: 9800, stock: 12, imageUrl: 'https://images.unsplash.com/photo-1530124566582-a618bc2615dc?auto=format&fit=crop&w=600&q=80' },
      { name: 'Pintura Látex Interior 4L', sku: 'PIN-002', category: 'Pinturería', scope: 'INVENTORY', price: 28500, costPrice: 17500, stock: 9, imageUrl: 'https://images.unsplash.com/photo-1562259949-e8e7689d7828?auto=format&fit=crop&w=600&q=80' },
      { name: 'Cinta Métrica 5m', sku: 'MED-001', category: 'Medición', scope: 'INVENTORY', price: 4800, costPrice: 2600, stock: 25, imageUrl: 'https://images.unsplash.com/photo-1504917595217-d4dc5ebe6122?auto=format&fit=crop&w=600&q=80' },
      { name: 'Taladro Percutor 650W 13mm', sku: 'HER-001', category: 'Herramientas Eléctricas', scope: 'INVENTORY', price: 89500, costPrice: 58000, stock: 10, imageUrl: 'https://images.unsplash.com/photo-1504148455328-c376907d081c?auto=format&fit=crop&w=600&q=80' },
      { name: 'Amoladora Angular 115mm 850W', sku: 'HER-002', category: 'Herramientas Eléctricas', scope: 'INVENTORY', price: 76000, costPrice: 49000, stock: 7, imageUrl: 'https://images.unsplash.com/photo-1572981779307-38b8cabb2407?auto=format&fit=crop&w=600&q=80' },
    ],
  },
  SERVICES: {
    slug: 'demo-servicios',
    name: 'Estudio Demo',
    email: 'demo@estudio.local',
    address: 'Palermo Soho 840, CABA',
    items: [
      { name: 'Corte + Lavado', category: 'Servicios', scope: 'INVENTORY', price: 14000, stock: 0, isService: true },
      { name: 'Coloración Completa', category: 'Servicios', scope: 'INVENTORY', price: 32000, stock: 0, isService: true },
      { name: 'Shampoo Nutritivo 300ml', category: 'Productos', scope: 'INVENTORY', price: 9500, stock: 15 },
    ],
  },
  HYBRID: {
    slug: 'demo-hibrido',
    name: 'Café & Tienda Demo',
    email: 'demo@hibrido.local',
    address: 'Belgrano 2110, CABA',
    items: [
      { name: 'Flat White Especialidad', category: 'Cafetería', scope: 'MENU', price: 4200, stock: 0 },
      { name: 'Croissant de Manteca', category: 'Pastelería', scope: 'MENU', price: 3100, stock: 0 },
      { name: 'Café en Grano Colombia 250g', category: 'Tienda', scope: 'INVENTORY', price: 14500, stock: 20, showInMenu: true },
      { name: 'Taza Cerámica Artesanal', category: 'Tienda', scope: 'INVENTORY', price: 11200, stock: 10 },
    ],
  },
  RETAIL_PLUS: {
    slug: 'demo-sucursal-plus',
    name: 'Sucursal Norte (Demo Plus)',
    email: 'demo@sucursalplus.local',
    address: 'Av. Cabildo 3150, CABA',
    items: [
      { name: 'Taladro Percutor 650W 13mm', sku: 'HER-001', category: 'Herramientas Eléctricas', scope: 'INVENTORY', price: 89500, costPrice: 58000, stock: 8, imageUrl: 'https://images.unsplash.com/photo-1504148455328-c376907d081c?auto=format&fit=crop&w=600&q=80' },
      { name: 'Juego Destornilladores x6', sku: 'MAN-001', category: 'Herramientas Manuales', scope: 'INVENTORY', price: 16900, costPrice: 9800, stock: 15, imageUrl: 'https://images.unsplash.com/photo-1530124566582-a618bc2615dc?auto=format&fit=crop&w=600&q=80' },
      { name: 'Pintura Látex Interior 4L', sku: 'PIN-002', category: 'Pinturería', scope: 'INVENTORY', price: 28500, costPrice: 17500, stock: 12, imageUrl: 'https://images.unsplash.com/photo-1562259949-e8e7689d7828?auto=format&fit=crop&w=600&q=80' },
      { name: 'Cinta Métrica 5m', sku: 'MED-001', category: 'Medición', scope: 'INVENTORY', price: 4800, costPrice: 2600, stock: 30, imageUrl: 'https://images.unsplash.com/photo-1504917595217-d4dc5ebe6122?auto=format&fit=crop&w=600&q=80' },
      { name: 'Amoladora Angular 115mm 850W', sku: 'HER-002', category: 'Herramientas Eléctricas', scope: 'INVENTORY', price: 76000, costPrice: 49000, stock: 5, imageUrl: 'https://images.unsplash.com/photo-1572981779307-38b8cabb2407?auto=format&fit=crop&w=600&q=80' },
      { name: 'Martillo Carpintero 500g', sku: 'MAN-003', category: 'Herramientas Manuales', scope: 'INVENTORY', price: 12500, costPrice: 7200, stock: 14, imageUrl: 'https://images.unsplash.com/photo-1586864387967-d02ef85d93e8?auto=format&fit=crop&w=600&q=80' },
    ],
  },
};

router.post('/demo-login', sensitiveAuthLimiter, async (req: Request, res: Response) => {
  try {
    const { profile } = z.object({
      profile: z.enum(['GASTRONOMY', 'RETAIL', 'SERVICES', 'HYBRID', 'RETAIL_PLUS']),
    }).parse(req.body);

    const spec = DEMO_SPECS[profile];
    const baseProfileKey = profile === 'RETAIL_PLUS' ? 'RETAIL' : profile;
    const isPlusDemo = profile === 'RETAIL_PLUS';
    const preset = BUSINESS_PROFILES[baseProfileKey];
    const proTier = PLAN_CATALOG.PRO;
    const plusTier = PLAN_CATALOG.PLUS;

    let tenant = await prisma.tenant.findUnique({ where: { slug: spec.slug } });

    if (!tenant) {
      const passwordHash = await bcrypt.hash('demo1234', 10);
      tenant = await prisma.$transaction(async (tx) => {
        const t = await tx.tenant.create({
          data: {
            name: spec.name,
            slug: spec.slug,
            email: spec.email,
            address: spec.address,
            businessProfile: preset.key,
            posCatalogSource: preset.posCatalogSource,
            operatesWithTables: preset.operatesWithTables,
            posTurnEnabled: preset.posTurnEnabled,
            orderMonitorIcon: preset.orderMonitorIcon,
            disabledModules: preset.defaultDisabledModules,
          },
        });
        await tx.subscription.create({
          data: {
            tenantId: t.id,
            plan: proTier.enumValue,
            ...proTier.features,
            isActive: true,
            paymentStatus: 'paid',
          },
        });
        await tx.user.create({
          data: {
            tenantId: t.id,
            name: `Admin ${preset.shortLabel}`,
            email: spec.email,
            passwordHash,
            role: 'ADMIN',
            hideOnboardingTour: true,
          },
        });

        // Seed productos / platos de ejemplo
        for (const it of spec.items) {
          const cat = await tx.category.upsert({
            where: { tenantId_name_scope: { tenantId: t.id, name: it.category, scope: it.scope } },
            update: {},
            create: { tenantId: t.id, name: it.category, scope: it.scope },
          });
          await tx.product.create({
            data: {
              tenantId: t.id,
              categoryId: cat.id,
              name: it.name,
              sku: it.sku ?? null,
              scope: it.scope,
              price: it.price,
              costPrice: it.costPrice ?? null,
              stock: it.stock,
              imageUrl: it.imageUrl ?? null,
              isService: Boolean(it.isService),
              isInternalSupply: Boolean(it.isInternalSupply),
              showInMenu: Boolean(it.showInMenu),
            },
          });
        }
        return t;
      });
    } else {
      // Asegurar que el demo conserve su configuración de perfil
      tenant = await prisma.tenant.update({
        where: { id: tenant.id },
        data: {
          businessProfile: preset.key,
          posCatalogSource: preset.posCatalogSource,
          operatesWithTables: preset.operatesWithTables,
          posTurnEnabled: preset.posTurnEnabled,
          orderMonitorIcon: preset.orderMonitorIcon,
          disabledModules: preset.defaultDisabledModules,
          onboardingCompleted: true,
        },
      });
    }

    const user = await prisma.user.findFirst({
      where: { tenantId: tenant.id, role: 'ADMIN', isActive: true, deletedAt: null },
    });
    if (!user) { res.status(500).json({ error: 'Usuario demo no disponible' }); return; }

    // Garantizar Plan PRO en demos principales o Plan PLUS en Sucursal Norte (para probar Franquicias)
    const demoSubData = isPlusDemo
      ? {
          plan: plusTier.enumValue,
          ...plusTier.features,
          hasFranchise: false,
          isActive: true,
          isBlocked: false,
          paymentStatus: 'paid',
          accountStatus: 'ACTIVE',
        }
      : {
          plan: proTier.enumValue,
          ...proTier.features,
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
          hasRoutes: true,
          hasAppointments: true,
          hasMobileApp: true,
          hasLiveDashboard: true,
          hasWhatsapp: true,
          hasExpiry: true,
          hasMenu: true,
          hasOnlineOrders: true,
          hasTables: true,
          hasHR: true,
          hasFranchise: true,
          isActive: true,
          isBlocked: false,
          paymentStatus: 'paid',
          accountStatus: 'ACTIVE',
        };

    const subscription = await prisma.subscription.upsert({
      where: { tenantId: tenant.id },
      update: demoSubData,
      create: { tenantId: tenant.id, ...demoSubData },
    });

    if (profile === 'RETAIL' || profile === 'RETAIL_PLUS') {
      // Habilitar Turnos + Tienda Online en la demo unificada Comercio y Servicios
      const cleanDisabled = (tenant.disabledModules ?? []).filter(
        (m) => m !== 'hasAppointments' && m !== 'hasEcommerce',
      );
      if (cleanDisabled.length !== (tenant.disabledModules ?? []).length) {
        tenant = await prisma.tenant.update({
          where: { id: tenant.id },
          data: { disabledModules: cleanDisabled },
        });
      }
      // Completar fotos y SKUs en productos demo existentes que aún no tenían imagen
      for (const it of spec.items) {
        if (!it.imageUrl) continue;
        await prisma.product.updateMany({
          where: { tenantId: tenant.id, name: it.name, imageUrl: null, deletedAt: null },
          data: {
            imageUrl: it.imageUrl,
            ...(it.sku ? { sku: it.sku } : {}),
            ...(it.costPrice ? { costPrice: it.costPrice } : {}),
          },
        }).catch(() => {});
      }
    }
    const token = jwt.sign(
      { userId: user.id, tenantId: tenant.id, role: user.role },
      process.env.API_SECRET_KEY as string,
      { expiresIn: '8h' },
    );

    setSessionCookie(res, token, true);
    res.json({
      token,
      user: { id: user.id, name: user.name, email: user.email, role: user.role, hideOnboardingTour: user.hideOnboardingTour, avatarUrl: user.avatarUrl, permissions: user.permissions, uiMode: user.uiMode, franchiseId: user.franchiseId },
      tenant: {
        id: tenant.id, name: tenant.name, slug: tenant.slug, address: tenant.address, phone: tenant.phone,
        disabledModules: tenant.disabledModules, operatesWithTables: tenant.operatesWithTables,
        deliveryModes: tenant.deliveryModes, businessProfile: tenant.businessProfile,
        posCatalogSource: tenant.posCatalogSource, posTurnEnabled: tenant.posTurnEnabled,
        orderMonitorIcon: tenant.orderMonitorIcon, menuBannerUrl: tenant.menuBannerUrl,
        menuSubtitle: tenant.menuSubtitle, menuAccentColor: tenant.menuAccentColor,
        onboardingCompleted: true,
      },
      subscription: subscription ? { ...subscription, hasOnlineOrders: true, planName: isPlusDemo ? 'Plus' : 'Pro' } : null,
    });
  } catch (err) {
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'Rubro demo inválido' }); return; }
    console.error('[Demo Login POST]', err);
    res.status(500).json({ error: 'Error al iniciar sesión demo' });
  }
});

export default router;
