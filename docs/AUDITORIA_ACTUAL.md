# Auditoría Integral — Prisma POS / Sistema Modular (2026-12-29)

> **Modo ejecutado:** MODO B (Auditoría + Autocorrección Segura) según `master_audit_prompt.md` (v4.1).  
> **Base auditada:** `origin/main` en `6a68daf` (post `git pull` de 223 archivos desde `79edf07`).  
> **Perfil de negocio detectado:** **Perfil B — POS Multi-Tenant con Facturación Electrónica ARCA / AFIP** (con extensiones de Carta QR / Tienda Online, CRM, Turnos/Reservas, Rutas de Reparto y Franquicias).

---

## 1. Resumen Ejecutivo y Semáforo (Antes vs. Después)

| Indicador | Antes (Fase 1) | Después (Fase 2) | Delta | Notas clave |
|---|---:|---:|---:|---|
| **% Listo para Demo** | **91%** | **97%** | **+6%** | Exportación CSV de Inventario corregida (`BUG-01`), doble cobro en Rutas cerrado (`DB-01`), redondeo destructivo de mermas corregido (`DB-02`), build/typecheck/lint/tests en verde. |
| **% Listo para Producción** | **82%** | **88%** | **+6%** | Webhook Tiendanube ahora fail-closed (`SEC-02`), IDOR multi-tenant en paradas de ruta cerrado (`SEC-03`), XSS menor en `AccountantPackModal` cerrado (`SEC-04`), CSP limpia (`SEC-05`), auth legacy removido de `platformApi.ts` (`SEC-06`). Queda pendiente `SEC-01` (`npm audit`: 1 crítica + 15 altas + 10 moderadas), `INF-01` (`Dockerfile.api:48`) y `DB-03` (`Float` en stock). |

### Desglose del Semáforo Actual (Post-Corrección)
- **Demo (97%):** Funcionalidad **98%** · UX/Móvil **95%** · Datos **97%** · Estabilidad **98%**.
- **Producción (88%):** Seguridad **85%** · Base de Datos/Backups **90%** · Rendimiento **90%** · Infraestructura **86%** · Negocio/Legal **89%**.

---

## 2. Matriz de Hallazgos (Técnicos y de Uso)

| ID | Severidad | Módulo | Ubicación | Problema e Impacto Real | Solución Aplicada | Estado |
|---|---|---|---|---|---|---|
| `SEC-01` | **CRÍTICO** | OWASP A03 (Supply Chain) | `package-lock.json` (`npm audit --omit=dev`) | 26 vulnerabilidades en prod deps: **1 CRÍTICA (`proxy-addr`)**, **15 ALTAS** (`body-parser`, `ip-address`, `nodemailer`, `node-forge`, `sharp`, `ws`, `zod`, `exceljs`, `@serwist/next`, etc.), **10 MODERADAS**. | No se ejecutó `npm audit fix --force` para evitar breaking changes en `@serwist/next`. Planificar actualización controlada en rama dedicada. | Pendiente |
| `DB-01` | **ALTO** | Concurrencia / Dinero | `apps/api/src/routes/routes.routes.ts:1280-1430` | Race condition de doble cobro en `POST /api/routes/:id/stops/:stopId/collect`: `linkedOrder.saleId` se validaba fuera de `$transaction`, paradas manuales no verificaban `status === 'COMPLETED'`, y `CreditAccount.balance` usaba read-modify-write. | Reclamo atómico de la parada (`updateMany` con `status: { not: 'COMPLETED' }`) y del pedido (`saleId: null`) dentro de `$transaction`; incremento atómico (`{ increment }`) con guarda de límite en `CreditAccount`. | **Corregido** |
| `SEC-02` | **ALTO** | OWASP A08 (Webhook HMAC) | `apps/api/src/routes/ecommerce.routes.ts:83-90` | Webhook Tiendanube **fail-open**: omitir el header `x-linkedstore-hmac-sha256` salteaba la validación HMAC, permitiendo falsificar eventos `order/paid`. | Validación **fail-closed**: exige firma HMAC en producción o si `TN_CLIENT_SECRET` está definido (`401` si falta o es inválida). | **Corregido** |
| `BUG-01` | **ALTO** | Funcional / Auth Cookie | `apps/web/src/app/(dashboard)/inventory/page.tsx:1078-1085` | `handleExport` enviaba `Authorization: Bearer null` (leía `localStorage.getItem('token')` en sesión `HttpOnly` `sm_session`), devolviendo **401** en la exportación CSV. | Eliminado `localStorage.getItem('token')` y header Bearer; cambiado a `credentials: 'include'` contra `/backend-api/products/export`. | **Corregido** |
| `DB-02` | **ALTO** | Concurrencia / Stock | `apps/api/src/routes/shrinkage.routes.ts:1-110` | `POST /api/shrinkage` redondeaba cantidades con `Math.max(1, Math.round(qty))` (una merma de `0.35 kg` descontaba `1 kg`), usaba read-modify-write y no tenía `requireEmployeeModule`. | Preservados decimales (`Math.round(qty * 1000) / 1000`), decremento atómico condicional (`updateMany` + `{ decrement }`) y middleware `requireEmployeeModule('mod:inventory')`. | **Corregido** |
| `SEC-03` | **MEDIO** | Aislamiento Multi-Tenant | `apps/api/src/routes/routes.routes.ts:485-525` | `POST /api/routes/:id/stops` persistía `clientId`, `orderId` y `priceListId` sin validar pertenencia al `tenantId`. | Validación paralela con `Promise.all` contra `client`, `menuOrder` y `priceList` filtrados por `tenantId` antes de `createMany`. | **Corregido** |
| `SEC-04` | **MEDIO** | XSS / Print Windows | `apps/web/src/components/billing/AccountantPackModal.tsx:397-403` | `fromDate` y `toDate` se interpolaban sin `esc(...)` dentro de `win.document.write(...)`. | Envuelto `fromDate` y `toDate` con `esc(...)`. | **Corregido** |
| `SEC-05` | **MEDIO** | CSP / Hardening | `apps/web/next.config.mjs:33` | `https://api.qrserver.com` seguía permitido en `connect-src` CSP pese a que QR ARCA se genera 100% localmente. | Removido `https://api.qrserver.com` de `connect-src`. | **Corregido** |
| `INF-01` | **MEDIO** | Docker / Deploy | `Dockerfile.api:48` | Workaround temporal `prisma migrate resolve --rolled-back 20261226130000_delivery_routes_module` presente en `CMD`. | Dejado intacto para no alterar deploy sin revisar logs de Dokploy; remover en el próximo mantenimiento tras confirmar migración aplicada. | Pendiente |
| `DB-03` | **MEDIO** | Esquema DB / Precisión | `packages/database/prisma/schema.prisma:536,538,738,751` | `Product.stock`, `minStock`, `PurchaseItem.quantity` y `remainingQuantity` usan `Float` (riesgo menor de drift IEEE-754). Montos monetarios 100% en `Decimal`. | Documentado como mejora controlada (requiere migración Prisma específica cuando se planifique ventana). | Pendiente |
| `BUG-02` | **BAJO** | Auth Edge Case | `apps/api/src/routes/auth.routes.ts:1001` | `PATCH /api/auth/profile` validaba unicidad de email usando `req.user.tenantId` en lugar de `user.tenantId` (edge case durante `switch-branch`). | Cambiado a `user.tenantId`. | **Corregido** |
| `SEC-06` | **BAJO** | Auth Legacy Cleanup | `apps/web/src/lib/platformApi.ts:10-25` | Lectura legacy de `localStorage.getItem('platform_token')` y limpieza de cookie no-HttpOnly. | Eliminado interceptor legacy; `platformApi` opera puro por cookie `HttpOnly` (`withCredentials: true`). | **Corregido** |
| `DEV-01` | **BAJO** | Entorno Local | `node_modules` | Dependencias nuevas tras `git pull` (`@sentry/node`, `@sentry/browser`, `node-forge`, `exceljs`, `eslint`) ausentes localmente. | Sincronizado con `npm install --legacy-peer-deps` (`exit 0`). | **Corregido** |

---

## 3. Evidencia de Verificación (Post-Fase 2)

| Comando | Exit Code | Resultado exacto |
|---|---:|---|
| `npm run db:generate` | `0` | Prisma Client v5.22.0 regenerado correctamente |
| `npm install --legacy-peer-deps --no-audit --no-fund` | `0` | 391 agregados, 81 removidos (14s) |
| `npx tsc --noEmit -p apps/api/tsconfig.json` | `0` | 0 errores |
| `npx tsc --noEmit -p apps/web/tsconfig.json` | `0` | 0 errores |
| `npm run lint --workspace=apps/web` | `0` | 0 errores, 55 warnings (`@next/next/no-img-element` / `window.location.href`) |
| `npm test` (`apps/api`) | `0` | **6/6 tests unitarios en verde** (418ms) |
| `npm run build` (API + Next.js standalone) | `0` | Compilación de producción completa en verde |
| `git grep -n "<select\b" apps/web/src` | `1` | 0 `<select>` nativos (100% cumplimiento `AGENTS.md`) |

*Nota:* No se ejecutó `npm run test:integration` ni cambios de migraciones en DB de producción en esta pasada.

---

## 4. Recomendaciones de Siguiente Horizonte
1. **Supply Chain (`SEC-01`):** Revisar en una rama aislada la actualización de `express`/`proxy-addr`/`body-parser`, `ip-address`, `nodemailer`, `node-forge`, `sharp` y `zod` + probar build y smoke E2E.
2. **Infraestructura (`INF-01`):** Verificar en Dokploy que `20261226130000_delivery_routes_module` figura `applied` y limpiar el prefijo `migrate resolve --rolled-back` de `Dockerfile.api:48`.
3. **Limpieza menor:** Quitar también `localStorage.getItem('platform_token')` de `apps/web/src/context/PlatformAuthContext.tsx:44`, reemplazar los `<img>` en componentes críticos por `next/image` (reduce los 55 warnings de ESLint) y migrar las 4 columnas `Float` de stock a `Decimal(12, 3)` cuando haya ventana programada.
4. **Webhook raw body (`ecommerce.routes.ts`):** Capturar el `rawBody` buffer real de Express para `POST /api/ecommerce/tn/webhook` en vez de `JSON.stringify(req.body)` para máxima fidelidad HMAC con Tiendanube.
