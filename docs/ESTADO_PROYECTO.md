# Estado del Proyecto — Prisma POS (Memoria Viva)

> Documento de contexto rápido (<150 líneas) para cualquier agente o desarrollador al abrir un nuevo chat.  
> **Última actualización:** 2026-12-23 · **Auditoría base:** `docs/AUDITORIA_ACTUAL.md`

---

## 1. Negocio, Perfil y Monetización
- **Producto:** **Prisma POS** (SaaS B2B multi-tenant para PyMEs y comercios argentinos — Gastronomía y Comercio/Servicios).
- **Perfil de negocio:** **Perfil B — POS Multi-Tenant con Facturación Electrónica ARCA / AFIP**, multi-caja, control de stock/recetas, Carta QR / Tienda Online, Reservas, Fidelización (puntos), CRM/Cuenta Corriente, Compras OCR, WhatsApp (Baileys) y Franquicias.
- **Monetización:** Suscripción mensual/anual en ARS (0% comisión por venta): `MENU_ONLY` ($8.000), `BASIC` ($25.000), `PLUS` ($50.000), `PRO` ($80.000) y `CUSTOM` modular (`apps/api/src/lib/plan-catalog.ts`). Alta/renovación actual por transferencia bancaria + revisión en `/platform/billing`.

---

## 2. Stack Real, DB, Auth y Despliegue
- **Monorepo:** npm workspaces (`apps/web`, `apps/api`, `packages/database`).
- **Frontend (`apps/web`):** Next.js 16.5 (`output: 'standalone'`, App Router), React 19.3, Tailwind CSS 3.4, TanStack React Query 5, Axios, Dexie 4 (IndexedDB offline v2 con `tenantId`), `@serwist/next` (PWA), `qrcode` (QR ARCA local), Sonner, Recharts, Framer Motion.
- **Backend (`apps/api`):** Node.js 20, Express 4.19, TypeScript 5.4, Prisma 5.22, Zod 3.23, `jsonwebtoken` (`HS256`), `bcryptjs`, `helmet`, `express-rate-limit`, `@afipsdk/afip.js`, `@whiskeysockets/baileys`, `tesseract.js`, `sharp`, `nodemailer`.
- **Base de Datos:** PostgreSQL 16 + Prisma ORM (`packages/database/prisma/schema.prisma`). Montos monetarios 100% en `Decimal` (cero `Float`). Aislamiento lógico multi-tenant por `tenantId`.
- **Autenticación:**
  - Comercio: JWT `HS256` en cookie `HttpOnly` `sm_session` (+ soporte Bearer), validación `isActive` (usuario y tenant) con caché TTL 15s e `invalidateAuthCache()` en logout/cambio de clave.
  - SuperAdmin (`/platform`): JWT `HS256` en cookie `HttpOnly` `sm_platform_session` (`withCredentials: true` en `platformApi.ts`).
  - SSE (`/api/realtime/events`): solo cookie `HttpOnly` o `Authorization` header (prohibido token en query string).
- **Deploy:** Docker multi-stage (`Dockerfile.api`, `Dockerfile.web`, ambos con `npm ci` + `USER node`), `docker-compose.prod.yml` en **Dokploy** (`dokploy-network` externa, Postgres en red interna, Cloudflare Tunnel). **Instancia única de API** (requerido por SSE en memoria, crons y sesiones Baileys).

---

## 3. Decisiones Arquitectónicas Cerradas (NO deshacer)
1. **Aislamiento de estilos (`AGENTS.md`):** Nunca escribir variables `--color-gold*` ni `html.light` sobre `:root` en páginas públicas/login/platform; el tema personalizado del comercio vive **solo** en `#tenant-dashboard-root`.
2. **Seguridad Fail-Closed:** `tenantGuard`, `checkFeature`, CORS en producción y `verifyMpWebhookSignature` (en prod) son **fail-closed**. Nunca confiar en `tenantId` del cliente ni en `priceDelta`/`unitPrice` enviados desde el frontend.
3. **Antifraude POS y AFIP:**
   - `POST /api/sales` exige `apply_discount` si `EMPLOYEE` aplica descuento/precio manual y bloquea totales negativos.
   - `DELETE /api/sales/:id` exige `void_item`, bloquea ventas con CAE emitido (`409`) o pertenecientes a cajas `CLOSED` (`409`), y usa `updateMany(deletedAt: null)` atómico.
   - `POST /api/billing/emit/:saleId` bloquea doble emisión (`409`), valida CUIT Módulo 11 y usa fecha `America/Argentina/Buenos_Aires`.
   - Código QR ARCA (RG 4892) se genera **100% localmente** en SVG y PDF vectorial (`ticket-printer.ts`, `billing/page.tsx`) — prohibido enviar datos fiscales a `api.qrserver.com`.
4. **Concurrencia:** Stock (`menu-stock.ts`, `recipe-stock.ts`), puntos (`loyalty.routes.ts`) y cola AFIP (`billing-queue.service.ts`) usan `updateMany` condicional atómico.
5. **Reportes:** Toda query en `stats.routes.ts` y `financial.routes.ts` filtra `deletedAt: null`.
6. **Express + Infra:** `index.ts` exporta `{ app }` sin arrancar servidor al importarse en tests, tiene error handler JSON global, `/health` con `SELECT 1`, y graceful shutdown (`SIGTERM`/`SIGINT`). Compresión Gzip es asíncrona (`zlib.gzip`).
7. **Reglas de repo (`AGENTS.md`):** Actualizar `CHANGELOG.md` en cada push; correr `tsc --noEmit` en API y Web; nunca commitear `apps/web/tsconfig.tsbuildinfo` ni `.env`.

---

## 4. Estado Actual de Seguridad, Tests y Comandos
- **Última auditoría (2026-12-23, post-Franquicias V2 / Vales / Billeteras / IVA Digital):** **0 CRÍTICOS abiertos** (**96% Demo / 87% Producción**). Canje de vales, stock en transferencias y pagos a proveedores usan concurrencia optimista/atómica; `switch-branch` soporta `homeTenantId`; Libro IVA Digital excluye anuladas y prorratea descuentos; OAuth `state` firmado con HMAC-SHA256.
- **Tests automatizados:** **15/15 en verde** (6 unitarios en `apps/api/src/__tests__/critical.test.ts` + 9 E2E reales contra PostgreSQL 16 en `integration.e2e.test.ts` cubriendo auth, aislamiento multi-tenant, RBAC, inputs maliciosos y los 5 flujos de Perfil B).
- **CI:** `.github/workflows/ci.yml` ejecuta `prisma generate`, `tsc` (API+Web), `build` (API+Web) y tests unitarios.

### Comandos obligatorios antes de deploy
```powershell
npm run db:generate                                # Regenerar Prisma Client tras cambios de schema
npx tsc --noEmit -p apps/api/tsconfig.json         # Typecheck API (0 errores)
npx tsc --noEmit -p apps/web/tsconfig.json         # Typecheck Web (0 errores)
npm run test:integration                           # 15/15 tests (levanta/detiene Postgres efímero solo)
npm run build                                      # Build producción API + Next.js standalone
```

---

## 5. Backlog Corto de Próximos Pasos (Horizonte 2/3)
1. **Pagos mixtos y Cuenta Corriente en POS (`POS-05`):** tabla `SalePayment` (migración Prisma) para combinar efectivo + tarjeta/transferencia + fiado.
2. **Supply Chain (`SEC-13`):** ejecutar `npm audit fix` controlado, actualizar `axios`/`sharp` y reemplazar `xlsx` por `exceljs`.
3. **Migración DB menor:** agregar `acceptedTermsAt`/`acceptedPrivacyAt` (`LEG-02`), índice único parcial para caja `OPEN` (`DB-03`), `Decimal(12,3)` para pesables/insumos (`POS-07`) e índices compuestos (`DB-05`).
4. **Performance y SEO storefront:** migrar `<img>` públicos a `next/image` (`PERF-02`), wrappers server-side con `generateMetadata` para `/carta/[slug]`, `/tienda/[slug]`, `/reservas/[slug]` (`UX-01`) y optimización `GROUP BY` en reportes (`DB-04`).
5. **Producto:** Mercado Pago Suscripciones recurrentes (`NEG-01`), exportación integral *"Mi Negocio en 1 clic"* + anonimización ARCO (`NEG-03`) y activación gradual de `strictNullChecks: true` en API (`ARCH-01`).
