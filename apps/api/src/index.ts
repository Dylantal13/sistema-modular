import { config as dotenvConfig } from 'dotenv';
import { resolve } from 'path';
dotenvConfig({ path: resolve(__dirname, '../../../.env') });
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import rateLimit from 'express-rate-limit';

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
import returnRoutes from './routes/returns.routes';
import tenantRoutes from './routes/tenants.routes';
import afipConfigRoutes from './routes/afip-config.routes';
import { prisma } from './lib/prisma';

// ── Global error handlers (prevent silent crashes in production) ─────────────
process.on('uncaughtException', (err) => {
  console.error('💥 [UNCAUGHT EXCEPTION]', err);
  process.exit(1);
});
process.on('unhandledRejection', (reason) => {
  console.error('💥 [UNHANDLED REJECTION]', reason);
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
const PORT = process.env.API_PORT ?? 4000;

// Trust one hop of reverse proxy (needed for correct req.ip behind Nginx/Cloudflare)
app.set('trust proxy', 1);

// ── Middleware ─────────────────────────────────────────────────────────────
app.use(helmet());
app.use(cors({
  origin: process.env.NODE_ENV === 'production'
    ? process.env.ALLOWED_ORIGIN
    : true,   // development: mirrors the request origin (allows all)
  credentials: true,
}));
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));
app.use(express.json({ limit: '2mb' }));

// Global rate limiter — 200 req/min per IP
app.use(rateLimit({
  windowMs: 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiadas solicitudes. Intentá de nuevo en un momento.' },
}));

// ── Health check ───────────────────────────────────────────────────────────
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// ── Routes ─────────────────────────────────────────────────────────────────
app.use('/api/auth',       authRoutes);
app.use('/api/products',   productRoutes);
app.use('/api/sales',      saleRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/stats',      statsRoutes);
app.use('/api/audit',      auditRoutes);
app.use('/api/billing',    billingRoutes);
app.use('/api/users',      userRoutes);
app.use('/api/suppliers',  supplierRoutes);
app.use('/api/caja',       cashRoutes);
app.use('/api/purchases',  purchaseRoutes);
app.use('/api/expenses',   expenseRoutes);
app.use('/api/quotes',     quoteRoutes);
app.use('/api/returns',    returnRoutes);
app.use('/api/tenants',    tenantRoutes);
app.use('/api/afip',       afipConfigRoutes);

// ── 404 handler ────────────────────────────────────────────────────────────
app.use((_req, res) => {
  res.status(404).json({ error: 'Ruta no encontrada' });
});

// ── Start ───────────────────────────────────────────────────────────────────
async function start() {
  try {
    await prisma.$connect();
    app.listen(PORT, () => {
      console.log(`🚀 API corriendo en http://localhost:${PORT}`);
      console.log(`   Health → http://localhost:${PORT}/health`);
    });
  } catch (err) {
    console.error('❌ Error al conectar a la base de datos:', err);
    process.exit(1);
  }
}

start();
