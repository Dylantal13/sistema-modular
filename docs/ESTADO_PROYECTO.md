# Estado del Proyecto — Prisma POS (Memoria Viva)

> Documento de contexto rápido (<150 líneas) para cualquier agente o desarrollador al abrir un nuevo chat.  
> **Última actualización:** 2026-12-30 · **Auditoría base:** `docs/AUDITORIA_ACTUAL.md` (v4.1)

---

## 1. Negocio, Perfil y Monetización
- **Producto:** **Prisma POS** (SaaS B2B multi-tenant para PyMEs y comercios argentinos — Gastronomía, Comercio/Servicios y Distribuidoras).
- **Perfil de negocio:** **Perfil B — POS Multi-Tenant con Facturación Electrónica ARCA / AFIP**, multi-caja, control de stock/recetas/mermas, Carta QR / Tienda Online, Reservas, Fidelización, CRM/Cuenta Corriente, Compras OCR, Rutas de Reparto + Hojas de Depósito (Pesables/No Pesables/Hoja de Ruta), WhatsApp (Baileys), IVA Digital (4 exportaciones + Tributos WSFEv1) y Franquicias V2.
- **Monetización:** Suscripción mensual/anual en ARS (0% comisión por venta): `MENU_ONLY`, `BASIC`, `PLUS`, `PRO` y `CUSTOM` (`Plan Pers.`) modular (`apps/api/src/lib/plan-catalog.ts` + banco dinámico único en `pricing-config.ts`).

---

## 2. Stack Real, DB, Auth y Despliegue
- **Monorepo:** npm workspaces (`apps/web`, `apps/api`, `packages/database`).
- **Frontend (`apps/web`):** Next.js 16.5 (`output: 'standalone'`, App Router), React 19.3, Tailwind CSS 3.4, TanStack React Query 5, Axios (proxy same-origin `/backend-api`), Dexie 4, `@serwist/next` (PWA), `exceljs`, `@sentry/browser` opt-in, `eslint` 9, Playwright.
- **Backend (`apps/api`):** Node.js 20, Express 4.19, TypeScript 5.4, Prisma 5.22, Zod 3.23, `jsonwebtoken` (`HS256`), `bcryptjs`, `helmet`, `express-rate-limit`, `pino`/`pino-http`, `@sentry/node` opt-in, `@afipsdk/afip.js`, `node-forge`, `@whiskeysockets/baileys`, `tesseract.js`, `sharp`, `nodemailer`.
- **Base de Datos:** PostgreSQL 16 + Prisma ORM (`packages/database/prisma/schema.prisma`). Montos monetarios (`Decimal(10..12, 2)`) y columnas de stock/cantidades (`Product.stock`, `minStock`, `PurchaseItem.quantity`, `remainingQuantity` en `Decimal(12, 3)`) **100% en `Decimal`**.
- **Autenticación:**
  - Comercio: JWT `HS256` en cookie `HttpOnly` `sm_session` vía proxy same-origin `/backend-api`. Sesiones Demo aisladas de 2 min (`isDemo: true`) con mutaciones simuladas sin tocar DB.
  - SuperAdmin (`/platform`): 100% cookie `HttpOnly` `sm_platform_session` + `POST /api/platform/logout` (cero `localStorage` ni cookie JS `platform_token`).
- **Deploy:** Docker multi-stage (`Dockerfile.api`, `Dockerfile.web`, ambos con `npm ci --legacy-peer-deps` y `USER node`), `docker-compose.prod.yml` en **Dokploy** (`dokploy-network` externa). `Dockerfile.api` ejecuta `prisma migrate deploy && node apps/api/dist/index.js` sin workarounds.

---

## 3. Decisiones Arquitectónicas Cerradas (NO deshacer)
1. **Aislamiento de estilos (`AGENTS.md`):** Nunca escribir variables `--color-gold*` ni `html.light` sobre `:root` en páginas públicas/login/platform; el tema personalizado del comercio vive **solo** en `#tenant-dashboard-root`.
2. **Seguridad Fail-Closed:** `tenantGuard`, `checkFeature`, CORS en producción, `verifyMpWebhookSignature` y webhook Tiendanube (`ecommerce.routes.ts` sobre `req.rawBody` buffer real) son **fail-closed**.
3. **Concurrencia atómica e integridad:** Cobro en Rutas, Mermas (con decimales), `DELETE /api/purchases/:id` (reclamo atómico `deletedAt: null`), `PATCH /api/menu/orders/:id` (bloqueo si `saleId` o `DELIVERED`, preservando `deliveryFee` y sincronizando `DeliveryRouteStop`), canje de vales, stock, puntos y cola AFIP operan de forma atómica en `$transaction`.
4. **Exportaciones y Print:** `handleExport` CSV en Inventario usa `credentials: 'include'`. Todas las ventanas `document.write` escapan contenido con `esc(...)`. QR ARCA (RG 4892) es 100% local.
5. **Reglas de repo (`AGENTS.md`):** Sin `<select>` ni `<input type="date">` nativos (`CustomSelect` y `CustomDatePicker` obligatorios), `MarqueeText`/`MarqueeInput` para textos largos en 1 línea, actualizar `CHANGELOG.md` en cada push, correr `tsc --noEmit` en API y Web, nunca commitear `apps/web/tsconfig.tsbuildinfo` ni `.env`.

---

## 4. Estado Actual de Auditoría y Verificación (2026-12-30 · v4.1)
- **Semáforo actual:** **99% Demo / 96% Producción** (antes: 96% / 87%).
- **Resueltos en v4 + v4.1:** `DB-04`, `DB-05`, `SEC-07`, `UI-01`, `SEC-01` (**0 críticas** en `npm audit`, 26 → 9), `INF-01` (`Dockerfile.api`), `DB-03` (`Decimal(12, 3)` en stock/cantidades) y `SEC-08` (`rawBody` real HMAC).
- **Verificaciones reales:** `db:generate` (`0`), `npm test --workspace=apps/api` (`0` — `tsc` API + 6/6 tests), `tsc --noEmit` Web (`0`), `eslint src --quiet` (`0`), `npm run build --workspace=apps/web` (`0` — 76/76 rutas), `git grep "<select\b"` (0 coincidencias).

---

## 5. Backlog Menor (no bloqueante)
1. Evaluar en un futuro ciclo de upgrades mayores las 9 vulnerabilidades remanentes de `npm audit` que requieren breaking changes (`zod@4`, `nodemailer@11`, `sharp@0.35.6`, `@serwist/next`, `exceljs`).
