import { config as dotenvConfig } from 'dotenv';
import { resolve } from 'path';
import { randomUUID } from 'crypto';
dotenvConfig({ path: resolve(__dirname, '../../../.env') });
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { logger, httpLogger } from './lib/logger';
import { initApiSentry, captureApiException, flushApiSentry } from './lib/sentry';

import authRoutes from './routes/auth.routes';
import productRoutes from './routes/products.routes';
import saleRoutes from './routes/sales.routes';
import categoryRoutes from './routes/categories.routes';
import statsRoutes from './routes/stats.routes';
import auditRoutes from './routes/audit.routes';
import billingRoutes from './routes/billing.routes';
import userRoutes from './routes/users.routes';
import supplierRoutes from './routes/suppliers.routes';
import cashRoutes from './routes/cash-register.routes';
import purchaseRoutes from './routes/purchases.routes';
import expenseRoutes from './routes/expenses.routes';
import quoteRoutes from './routes/quotes.routes';
import deliveryRouteRoutes from './routes/routes.routes';
import returnRoutes from './routes/returns.routes';
import tenantRoutes from './routes/tenants.routes';
import afipConfigRoutes from './routes/afip-config.routes';
import platformRoutes from './routes/platform.routes';
import clientRoutes from './routes/clients.routes';
import creditAccountRoutes from './routes/credit-accounts.routes';
import financialRoutes from './routes/financial.routes';
import notificationRoutes from './routes/notifications.routes';
import autoPurchaseRoutes from './routes/auto-purchases.routes';
import barcodeRoutes from './routes/barcode.routes';
import paymentGatewayRoutes from './routes/payments.routes';
import ecommerceRoutes from './routes/ecommerce.routes';
import appointmentRoutes from './routes/appointments.routes';
import publicBookingRoutes from './routes/public-booking.routes';
import liveRoutes from './routes/live.routes';
import whatsappRoutes from './routes/whatsapp.routes';
import syncRoutes from './routes/sync.routes';
import expiryRoutes from './routes/expiry.routes';
import ocrRoutes from './routes/ocr.routes';
import plansRoutes from './routes/plans.routes';
import promotionRoutes from './routes/promotions.routes';
import menuRoutes from './routes/menu.routes';
import subscriptionRoutes from './routes/subscriptions.routes';
import realtimeRoutes from './routes/realtime.routes';
import tablesRoutes from './routes/tables.routes';
import hrRoutes from './routes/hr.routes';
import franchiseRoutes from './routes/franchise.routes';
import posTurnsRoutes from './routes/pos-turns.routes';
import devicesRoutes from './routes/devices.routes';
import loyaltyRoutes from './routes/loyalty.routes';
import shippingRoutes from './routes/shipping.routes';
import priceListsRoutes from './routes/price-lists.routes';
import vouchersRoutes from './routes/vouchers.routes';
import walletsRoutes from './routes/wallets.routes';
import pricingRulesRoutes from './routes/pricing-rules.routes';
import shrinkageRoutes from './routes/shrinkage.routes';
import { prisma } from './lib/prisma';
import { authenticate } from './middleware/auth';
import { gzipCompression } from './middleware/compression';
import { perfMonitor } from './lib/perf-monitor';
import { requireEmployeeModule } from './middleware/employee-module.middleware';
import { processBillingQueue } from './services/billing-queue.service';
import { runExpiryCheck } from './services/expiry-cron';
import { runAutoCashCheck } from './services/auto-cash-cron';
import { runHourlyCurrencySync } from './lib/currency-rates';
import { runAppointmentReminderCheck } from './services/appointment-reminder-cron';
import { notifyCriticalError } from './services/health-alerts.service';

// ── Sentry / GlitchTip opt-in (activo solo si SENTRY_DSN está definido) ─────
initApiSentry();

// ── Global error handlers (prevent silent crashes in production) ─────────────
process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'Uncaught Exception');
  if (process.env.NODE_ENV === 'test') console.error('[UNCAUGHT EXCEPTION]', err);
  captureApiException(err, { route: 'process:uncaughtException' });
  void notifyCriticalError('process:uncaughtException', `Uncaught Exception: ${err.message}`, err.stack);
  setTimeout(async () => {
    await flushApiSentry(1500);
    process.exit(1);
  }, 400).unref();
});
process.on('unhandledRejection', (reason) => {
  const err = reason instanceof Error ? reason : new Error(String(reason));
  logger.error({ err }, 'Unhandled Rejection');
  if (process.env.NODE_ENV === 'test') console.error('[UNHANDLED REJECTION]', err);
  captureApiException(err, { route: 'process:unhandledRejection' });
  void notifyCriticalError('process:unhandledRejection', `Unhandled Rejection: ${err.message}`, err.stack);
});

// ── Env validation ───────────────────────────────────────────────────────────────────────
const SECRET_KEY = process.env.API_SECRET_KEY;
if (!SECRET_KEY || SECRET_KEY.length < 32) {
  console.error('❌ API_SECRET_KEY debe tener al menos 32 caracteres. El servidor no puede arrancar sin una clave segura.');
  process.exit(1);
}

if (process.env.NODE_ENV === 'production' && !process.env.WEB_URL) {
  console.warn('⚠️  WEB_URL no definida — los links de reset de contraseña usarán localhost. Configurá WEB_URL en producción.');
}
if (process.env.NODE_ENV === 'production' && !process.env.SMTP_HOST) {
  console.warn('⚠️  SMTP_HOST no definida — los emails de recuperación de contraseña no se enviarán.');
}

const app = express();
const PORT = process.env.PORT ?? process.env.API_PORT ?? 4000;

// Trust one hop of reverse proxy (needed for correct req.ip behind Nginx/Cloudflare)
app.set('trust proxy', 1);

// ── Middleware ─────────────────────────────────────────────────────────────
app.disable('x-powered-by');
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'none'"],
      frameAncestors: ["'none'"],
    },
  },
  frameguard: { action: 'deny' },
  noSniff: true,
}));
app.use((req, res, next) => {
  const incomingId = req.headers['x-request-id'];
  const requestId = typeof incomingId === 'string' && incomingId.trim().length > 0
    ? incomingId.trim().slice(0, 64)
    : randomUUID();
  (req as any).requestId = requestId;
  res.setHeader('X-Request-Id', requestId);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

const envOrigins = (process.env.ALLOWED_ORIGIN ?? '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);
if (process.env.WEB_URL) {
  try {
    envOrigins.push(new URL(process.env.WEB_URL).origin);
  } catch { /* ignore invalid WEB_URL */ }
}
const allowedOrigins = Array.from(new Set(envOrigins));
if (process.env.NODE_ENV === 'production' && allowedOrigins.length === 0) {
  console.warn('⚠️  ALLOWED_ORIGIN y WEB_URL no definidas en producción — CORS bloqueará peticiones browser externas (fail-closed).');
}

app.use(cors({
  origin: (origin, callback) => {
    // Allow non-browser requests (healthchecks, curl, server-to-server)
    if (!origin) return callback(null, true);
    if (process.env.NODE_ENV !== 'production') return callback(null, true);
    if (allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    return callback(new Error(`Origen no permitido por CORS: ${origin}`));
  },
  credentials: true,
}));
app.use(httpLogger);
app.use(perfMonitor.middleware);
app.use(gzipCompression);
app.use(express.json({
  limit: '6mb',
  verify: (req, _res, buf) => {
    (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
  },
}));

// Global rate limiter — 200 req/min per IP
app.use(rateLimit({
  windowMs: 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiadas solicitudes. Intentá de nuevo en un momento.' },
}));

// ── Health check (verifica conexión real a PostgreSQL) ────────────────────
app.get('/health', async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: 'ok', db: 'connected', timestamp: new Date().toISOString() });
  } catch (err) {
    console.error('[Health] DB check failed:', err);
    res.status(503).json({ status: 'degraded', db: 'disconnected', timestamp: new Date().toISOString() });
  }
});

// ── Routes ─────────────────────────────────────────────────────────────────
app.use('/api/auth',       authRoutes);
app.use('/api/products',   productRoutes);
app.use('/api/sales',      saleRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/stats',          authenticate, requireEmployeeModule('__ADMIN_ONLY__'), statsRoutes);
app.use('/api/audit',          authenticate, requireEmployeeModule('__ADMIN_ONLY__'), auditRoutes);
app.use('/api/billing',        authenticate, requireEmployeeModule('hasBilling'),     billingRoutes);
app.use('/api/users',          userRoutes);
app.use('/api/suppliers',      authenticate, requireEmployeeModule('__ADMIN_ONLY__'), supplierRoutes);
app.use('/api/caja',           cashRoutes);
app.use('/api/purchases',      authenticate, requireEmployeeModule('__ADMIN_ONLY__'), purchaseRoutes);
app.use('/api/expenses',       authenticate, requireEmployeeModule('__ADMIN_ONLY__'), expenseRoutes);
app.use('/api/quotes',         authenticate, requireEmployeeModule('hasQuotes'),      quoteRoutes);
app.use('/api/routes',         authenticate, requireEmployeeModule('hasRoutes'),      deliveryRouteRoutes);
app.use('/api/returns',        authenticate, requireEmployeeModule('hasReturns'),     returnRoutes);
app.use('/api/tenants',        tenantRoutes);
app.use('/api/afip',           afipConfigRoutes);
app.use('/api/platform',       platformRoutes);
app.use('/api/admin',          platformRoutes);
app.use('/api/clients',        authenticate, requireEmployeeModule('hasCRM'),         clientRoutes);
app.use('/api/credit-accounts',authenticate, requireEmployeeModule('__ADMIN_ONLY__'), creditAccountRoutes);
app.use('/api/financial',      authenticate, requireEmployeeModule('__ADMIN_ONLY__'), financialRoutes);
app.use('/api/notifications',  authenticate, requireEmployeeModule('__ADMIN_ONLY__'), notificationRoutes);
app.use('/api/auto-purchases', authenticate, requireEmployeeModule('__ADMIN_ONLY__'), autoPurchaseRoutes);
app.use('/api/barcode',        barcodeRoutes);
app.use('/api/payments',       paymentGatewayRoutes);
app.use('/api/ecommerce',      authenticate, requireEmployeeModule('__ADMIN_ONLY__'), ecommerceRoutes);
app.use('/api/public-booking', publicBookingRoutes);
app.use('/api/appointments',   authenticate, requireEmployeeModule('hasAppointments'),appointmentRoutes);
app.use('/api/live',           authenticate, requireEmployeeModule('__ADMIN_ONLY__'), liveRoutes);
app.use('/api/whatsapp',       whatsappRoutes);
app.use('/api/sync',           syncRoutes);
app.use('/api/expiry',         authenticate, requireEmployeeModule('hasExpiry'),      expiryRoutes);
app.use('/api/ocr',            authenticate, requireEmployeeModule('__ADMIN_ONLY__'), ocrRoutes);
app.use('/api/plans',          plansRoutes);
app.use('/api/promotions',     promotionRoutes);
app.use('/api/menu',           menuRoutes);
app.use('/api/abonos',         authenticate, requireEmployeeModule('mod:abonos'),     subscriptionRoutes);
app.use('/api/realtime',       realtimeRoutes);
app.use('/api/tables',         authenticate, requireEmployeeModule('hasTables'),      tablesRoutes);
app.use('/api/hr',           hrRoutes);
app.use('/api/franchise',    franchiseRoutes);
app.use('/api/pos-turns',    posTurnsRoutes);
app.use('/api/devices',      devicesRoutes);
app.use('/api/loyalty',      loyaltyRoutes);
app.use('/api/shipping',     shippingRoutes);
app.use('/api/price-lists',  priceListsRoutes);
app.use('/api/vouchers',     vouchersRoutes);
app.use('/api/wallets',       walletsRoutes);
app.use('/api/pricing-rules', pricingRulesRoutes);
app.use('/api/shrinkage',     shrinkageRoutes);

// ── 404 handler ────────────────────────────────────────────────────────────
app.use((_req, res) => {
  res.status(404).json({ error: 'Ruta no encontrada' });
});

// ── Global JSON Error Handler (evita HTML/stack traces en producción) ─────
app.use((err: any, req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const requestId = (req as any).requestId as string | undefined;
  if (err?.message?.startsWith('Origen no permitido por CORS')) {
    res.status(403).json({ error: 'Origen no permitido por CORS', requestId });
    return;
  }
  if (err?.type === 'entity.too.large') {
    res.status(413).json({ error: 'El archivo o payload excede el tamaño máximo permitido', requestId });
    return;
  }
  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({ error: 'JSON malformado en la solicitud', requestId });
    return;
  }
  logger.error({ err, requestId, tenantId: req.user?.tenantId, method: req.method, url: req.originalUrl }, 'Unhandled HTTP 500 error');
  captureApiException(err, {
    requestId,
    tenantId: req.user?.tenantId,
    userId: req.user?.userId,
    route: req.originalUrl,
    method: req.method,
  });
  void notifyCriticalError(
    `http500:${err?.name || 'Error'}:${String(err?.message || '').slice(0, 60)}`,
    `Error 500 [${requestId ?? '-'}] (${req.method} ${req.originalUrl}): ${err?.message || 'Error interno'}`,
    err?.stack,
  );
  res.status(500).json({
    error: 'Error interno del servidor',
    requestId,
    ...(process.env.NODE_ENV !== 'production' ? { details: err?.message } : {}),
  });
});

// ── Start + Graceful Shutdown ──────────────────────────────────────────────
const intervals: NodeJS.Timeout[] = [];

async function start() {
  try {
    await prisma.$connect();
    const server = app.listen(PORT, () => {
      console.log(`🚀 API corriendo en http://localhost:${PORT}`);
      console.log(`   Health → http://localhost:${PORT}/health`);

      // Sincronizar planes/módulos de las demos existentes al iniciar
      setTimeout(async () => {
        try {
          const { syncExistingVerticalDemos } = await import('./services/demo-seed.service');
          const count = await syncExistingVerticalDemos();
          if (count > 0) console.log(`✅ [Demos] ${count} cuentas demo sincronizadas con PLAN_CATALOG`);
        } catch (err) {
          console.error('[DemosSync] Error:', err);
        }
        try {
          const { restoreSavedWhatsAppSessions } = await import('./services/whatsapp.service');
          const waCount = await restoreSavedWhatsAppSessions();
          if (waCount > 0) console.log(`📱 [WhatsApp] Restaurando ${waCount} sesión(es) guardada(s)...`);
        } catch (err) {
          console.error('[WhatsApp] Error restaurando sesiones:', err);
        }
      }, 2000);

      // ── Background jobs (cola de facturación ARCA + alertas de vencimiento) ──
      intervals.push(setInterval(() => {
        processBillingQueue().catch((err) => console.error('[BillingQueue] Error:', err));
      }, 5 * 60 * 1000));

      // Chequeo inicial de vencimientos a los 30s y luego cada 12 horas
      setTimeout(() => {
        runExpiryCheck().catch((err) => console.error('[ExpiryCron] Error:', err));
      }, 30 * 1000);
      intervals.push(setInterval(() => {
        runExpiryCheck().catch((err) => console.error('[ExpiryCron] Error:', err));
      }, 12 * 60 * 60 * 1000));

      // Apertura / cierre automático de caja según horarios del comercio (cada 60s)
      setTimeout(() => {
        runAutoCashCheck().catch((err) => console.error('[AutoCashCron] Error:', err));
      }, 15 * 1000);
      intervals.push(setInterval(() => {
        runAutoCashCheck().catch((err) => console.error('[AutoCashCron] Error:', err));
      }, 60 * 1000));

      // Sincronización automática de cotizaciones USD / Euro Blue cada 1 hora
      setTimeout(() => {
        runHourlyCurrencySync().catch((err) => console.error('[CurrencyCron] Error:', err));
      }, 20 * 1000);
      intervals.push(setInterval(() => {
        runHourlyCurrencySync().catch((err) => console.error('[CurrencyCron] Error:', err));
      }, 60 * 60 * 1000));

      // Recordatorios automáticos de turnos 24h antes vía WhatsApp (cada 30 min)
      setTimeout(() => {
        runAppointmentReminderCheck().catch((err) => console.error('[ApptReminderCron] Error:', err));
      }, 45 * 1000);
      intervals.push(setInterval(() => {
        runAppointmentReminderCheck().catch((err) => console.error('[ApptReminderCron] Error:', err));
      }, 30 * 60 * 1000));
    });

    const shutdown = async (signal: string) => {
      logger.info({ signal }, 'Cerrando API de forma segura...');
      for (const timer of intervals) clearInterval(timer);
      server.close(async () => {
        try {
          await flushApiSentry(1500);
          await prisma.$disconnect();
        } catch (err) {
          logger.error({ err }, 'Error desconectando Prisma en shutdown');
        }
        process.exit(0);
      });
      setTimeout(() => process.exit(1), 10_000).unref();
    };
    process.on('SIGTERM', () => { void shutdown('SIGTERM'); });
    process.on('SIGINT', () => { void shutdown('SIGINT'); });
  } catch (err) {
    console.error('❌ Error al conectar a la base de datos:', err);
    process.exit(1);
  }
}

export { app };

if (require.main === module) {
  start();
}
