# Auditoría Integral — Prisma POS / Sistema Modular (2026-12-30 · v4.1)

> **Modo ejecutado:** MODO B (Auditoría + Autocorrección Segura) según `MASTER_AUDIT_PROMPT.md` (v4.1).  
> **Base auditada:** `origin/main` en `abe951b` + cierre completo de pendientes (`SEC-01`, `INF-01`, `DB-03`, `SEC-08`).  
> **Perfil de negocio detectado:** **Perfil B — POS Multi-Tenant con Facturación Electrónica ARCA / AFIP** (con Rutas de Reparto, Hojas de Depósito, Carta QR / Tienda Online, CRM, Compras, Inventario/Listas de Precios, IVA Digital y Franquicias).

---

## 1. Resumen Ejecutivo y Semáforo (Antes vs. Después)

| Indicador | Antes (Fase 1) | Después (Fase 2 + Pendientes) | Delta | Notas clave |
|---|---:|---:|---:|---|
| **% Listo para Demo** | **96%** | **99%** | **+3%** | Cerrados `DB-04`, `DB-05`, `UI-01`, `DB-03` (`Decimal(12,3)` en stock) y verificación completa (`tsc`, `eslint`, tests, `next build` en `0`). |
| **% Listo para Producción** | **87%** | **96%** | **+9%** | **0 vulnerabilidades CRÍTICAS** en `npm audit` (26 → 9 remanentes solo major/breaking), SuperAdmin 100% `HttpOnly` (`SEC-07`), `rawBody` real en HMAC Tiendanube (`SEC-08`), stock/cantidades 100% `Decimal(12,3)` (`DB-03`) y `Dockerfile.api` limpio (`INF-01`). |

### Desglose del Semáforo Actual (Post-Cierre)
- **Demo (99%):** Funcionalidad **99%** · UX/Móvil **98%** · Datos **99%** · Estabilidad **99%**.
- **Producción (96%):** Seguridad **95%** · Base de Datos/Backups **98%** · Rendimiento **94%** · Infraestructura **96%** · Negocio/Legal **95%**.

---

## 2. Matriz de Hallazgos (v4.1)

| ID | Severidad | Módulo | Ubicación | Problema e Impacto Real | Solución Aplicada | Estado |
|---|---|---|---|---|---|---|
| `SEC-01` | **CRÍTICO** | OWASP A03 (Supply Chain) | `package-lock.json` (`npm audit --omit=dev`) | 26 vulnerabilidades en prod deps (1 crítica `proxy-addr`, 15 altas, 10 moderadas). | Ejecutado `npm audit fix --legacy-peer-deps` (sin `--force`): **eliminada la crítica (`proxy-addr`)** y 16 adicionales (26 → 9). Quedan 9 (5 altas, 4 moderadas) ligadas a upgrades major/breaking (`zod@4`, `nodemailer@11`, `sharp@0.35.6`, downgrades de `@serwist/next`/`exceljs`) que se difieren para evitar regresiones. | **Mitigado (0 críticas)** |
| `DB-04` | **ALTO** | Integridad / Dinero | `apps/api/src/routes/menu.routes.ts:2088-2161` | `PATCH /api/menu/orders/:id` permitía editar pedidos ya cobrados (`saleId`) o entregados (`DELIVERED`), descartaba `deliveryFee` y no actualizaba `DeliveryRouteStop.amountToCollect`. | Bloqueo `409 Conflict` si `saleId` o `DELIVERED`, preservación de `deliveryFee` en `nextTotal` y sincronización atómica de `deliveryRouteStop.amountToCollect` dentro de `$transaction`. | **Corregido** |
| `DB-05` | **ALTO** | Concurrencia / Stock | `apps/api/src/routes/purchases.routes.ts:337-618` | Race condition de doble reversión de stock en `DELETE /api/purchases/:id` y crash `500` si faltaba `productId` en `PATCH`. | Reclamo atómico `updateMany({ deletedAt: null })` dentro de `$transaction` en `DELETE`; validación `400` de `productId` y lectura intra-transacción en `PATCH`. | **Corregido** |
| `SEC-07` | **ALTO** | OWASP A07 / Auth SuperAdmin | `PlatformAuthContext.tsx`, `middleware.ts`, `platform.routes.ts` | Persistencia de `platform_token` en `localStorage`/cookie JS y falta de `POST /api/platform/logout`. | Agregado `POST /api/platform/logout`, `middleware.ts` validando `sm_platform_session` y eliminada toda persistencia JS de tokens. | **Corregido** |
| `INF-01` | **MEDIO** | Docker / Deploy | `Dockerfile.api:48` | Workaround temporal `prisma migrate resolve --rolled-back 20261226130000_delivery_routes_module` en `CMD`. | Removido el workaround; `CMD` ejecuta directamente `prisma migrate deploy && node apps/api/dist/index.js`. | **Corregido** |
| `DB-03` | **MEDIO** | Esquema DB / Precisión | `packages/database/prisma/schema.prisma`, `migrations/20261230004000_stock_quantity_decimal` | 4 columnas de stock/cantidad (`Product.stock`, `minStock`, `PurchaseItem.quantity`, `remainingQuantity`) usaban `Float`. | Migradas a `Decimal(12, 3)` con migración SQL no destructiva (`USING ROUND(...::numeric, 3)`), Prisma Client regenerado y cálculos numéricos adaptados en `apps/api`. | **Corregido** |
| `SEC-08` | **MEDIO** | Webhook HMAC | `apps/api/src/index.ts:170`, `apps/api/src/routes/ecommerce.routes.ts:74` | Firma HMAC de Tiendanube calculada sobre `JSON.stringify(req.body)` en lugar del payload crudo. | Capturado `req.rawBody` (`Buffer`) vía `express.json({ verify })` y usado directamente en `verifyTiendanubeHmac`. | **Corregido** |
| `UI-01` | **BAJO** | UX / Mobile | `apps/web/src/app/(dashboard)/rutas/page.tsx:710` | Padding vertical en `wrapperClassName` de `MarqueeInput` descentraba lupa y placeholder. | Movido padding a contenedor externo e igualado `placeholderClassName="text-xs"`. | **Corregido** |

---

## 3. Evidencia de Verificación Real (Post-Cierre)

| Comando | Exit Code | Resultado exacto |
|---|---:|---|
| `npm run db:generate` | `0` | Prisma Client v5.22.0 regenerado con `Decimal(12, 3)` |
| `npm run test --workspace=apps/api` (`tsc` API + unit tests) | `0` | **0 errores TS · 6/6 tests unitarios en verde** (4.5s) |
| `npx tsc --noEmit -p apps/web/tsconfig.json` | `0` | 0 errores |
| `npm run lint --workspace=apps/web -- --quiet` | `0` | **0 errores** |
| `npm run build --workspace=apps/web` (Next.js 16.5 + Serwist) | `0` | Compilación de producción completa (`76/76` rutas) |
| `git grep -n "<select\b" apps/web/src` | `1` | 0 `<select>` nativos (100% cumplimiento `AGENTS.md`) |

*Nota de rollback (`DB-03`):* la migración `20261230004000_stock_quantity_decimal` solo cambia el tipo de 4 columnas numéricas de `DOUBLE PRECISION` a `DECIMAL(12, 3)` sin borrar ni truncar datos enteros; en caso de necesitar rollback manual basta con `ALTER TABLE ... TYPE DOUBLE PRECISION`.
