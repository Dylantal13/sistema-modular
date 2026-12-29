# Estado del Proyecto — Prisma POS (Memoria Viva)

> Documento de contexto rápido (<150 líneas) para cualquier agente o desarrollador al abrir un nuevo chat.  
> **Última actualización:** 2026-12-29 · **Auditoría base:** `docs/AUDITORIA_ACTUAL.md`

---

## 1. Negocio, Perfil y Monetización
- **Producto:** **Prisma POS** (SaaS B2B multi-tenant para PyMEs y comercios argentinos — Gastronomía, Comercio/Servicios y Distribuidoras).
- **Perfil de negocio:** **Perfil B — POS Multi-Tenant con Facturación Electrónica ARCA / AFIP**, multi-caja, control de stock/recetas/mermas, Carta QR / Tienda Online, Reservas, Fidelización, CRM/Cuenta Corriente, Compras OCR, Hojas de Ruta, WhatsApp (Baileys), IVA Digital (4 exportaciones + Tributos WSFEv1) y Franquicias V2.
- **Monetización:** Suscripción mensual/anual en ARS (0% comisión por venta): `MENU_ONLY`, `BASIC`, `PLUS`, `PRO` y `CUSTOM` modular (`apps/api/src/lib/plan-catalog.ts`).

---

## 2. Stack Real, DB, Auth y Despliegue
- **Monorepo:** npm workspaces (`apps/web`, `apps/api`, `packages/database`).
- **Frontend (`apps/web`):** Next.js 16.5 (`output: 'standalone'`, App Router), React 19.3, Tailwind CSS 3.4, TanStack React Query 5, Axios (proxy same-origin `/backend-api`), Dexie 4, `@serwist/next` (PWA), `exceljs`, `@sentry/browser` opt-in, `eslint` 9, Playwright.
- **Backend (`apps/api`):** Node.js 20, Express 4.19, TypeScript 5.4, Prisma 5.22, Zod 3.23, `jsonwebtoken` (`HS256`), `bcryptjs`, `helmet`, `express-rate-limit`, `pino`/`pino-http`, `@sentry/node` opt-in, `@afipsdk/afip.js`, `node-forge`, `@whiskeysockets/baileys`, `tesseract.js`, `sharp`, `nodemailer`.
- **Base de Datos:** PostgreSQL 16 + Prisma ORM (`packages/database/prisma/schema.prisma`). Montos monetarios **100% en `Decimal`** (cero `Float` monetarios; 4 campos de stock/cantidad siguen en `Float`).
- **Autenticación:**
  - Comercio: JWT `HS256` en cookie `HttpOnly` `sm_session` vía proxy same-origin `/backend-api` (evita bloqueos CORS/ITP).
  - SuperAdmin (`/platform`): JWT `HS256` en cookie `HttpOnly` `sm_platform_session` (`platformApi.ts` ya sin `localStorage` legacy).
- **Deploy:** Docker multi-stage (`Dockerfile.api`, `Dockerfile.web`, ambos con `npm ci --legacy-peer-deps` y `USER node`), `docker-compose.prod.yml` en **Dokploy** (`dokploy-network` externa). **Instancia única de API**.

---

## 3. Decisiones Arquitectónicas Cerradas (NO deshacer)
1. **Aislamiento de estilos (`AGENTS.md`):** Nunca escribir variables `--color-gold*` ni `html.light` sobre `:root` en páginas públicas/login/platform; el tema personalizado del comercio vive **solo** en `#tenant-dashboard-root`.
2. **Seguridad Fail-Closed:** `tenantGuard`, `checkFeature`, CORS en producción, `verifyMpWebhookSignature` y webhook Tiendanube (`ecommerce.routes.ts`) son **fail-closed**.
3. **Concurrencia atómica:** Cobro en Rutas (`POST /api/routes/:id/stops/:stopId/collect`), Mermas (`POST /api/shrinkage` preservando decimales), canje de vales, stock, puntos y cola AFIP usan `updateMany` condicional atómico / `{ increment | decrement }`.
4. **Exportaciones y Print:** `handleExport` CSV en Inventario usa `credentials: 'include'` (nunca `localStorage`). Todas las ventanas `document.write` escapan contenido con `esc(...)`. QR ARCA (RG 4892) es 100% local (sin `api.qrserver.com` en CSP).
5. **Reglas de repo (`AGENTS.md`):** Sin `<select>` nativos (`CustomSelect` obligatorio), `MarqueeText`/`MarqueeInput` para textos largos en 1 línea, actualizar `CHANGELOG.md` en cada push, correr `tsc --noEmit` en API y Web, nunca commitear `apps/web/tsconfig.tsbuildinfo` ni `.env`.

---

## 4. Estado Actual de Auditoría y Verificación (2026-12-29)
- **Semáforo actual:** **97% Demo / 88% Producción** (antes: 91% / 82%).
- **Corregidos en esta pasada:** `DB-01`, `SEC-02`, `BUG-01`, `DB-02`, `SEC-03`, `SEC-04`, `SEC-05`, `BUG-02`, `SEC-06`, `DEV-01`.
- **Verificaciones reales:** `db:generate` (`0`), `tsc` API (`0`), `tsc` Web (`0`), `eslint` Web (`0` — 0 errores, 55 warnings), `npm test` (`0` — 6/6), `npm run build` (`0`), `git grep "<select\b"` (0 coincidencias).

---

## 5. Pendientes Prioritarios
1. **`SEC-01` (CRÍTICO — Supply Chain):** `npm audit --omit=dev` reporta 26 vulnerabilidades (1 crítica `proxy-addr`, 15 altas, 10 moderadas). Actualizar en rama dedicada sin `--force` ciego.
2. **`INF-01` (MEDIO):** Remover el workaround `prisma migrate resolve --rolled-back 20261226130000_delivery_routes_module` de `Dockerfile.api:48` tras confirmar migración aplicada en Dokploy.
3. **`DB-03` (MEDIO):** Migrar 4 columnas `Float` de stock/cantidad (`Product.stock`, `minStock`, `PurchaseItem.quantity`, `remainingQuantity`) a `Decimal(12, 3)`.
4. **Raw body HMAC Tiendanube:** Verificar firma sobre el buffer raw en lugar de `JSON.stringify(req.body)` en `ecommerce.routes.ts`.
5. **Cleanup menor:** Remover lectura legacy de `platform_token` en `PlatformAuthContext.tsx:44` y reducir warnings de `<img>` en ESLint.
