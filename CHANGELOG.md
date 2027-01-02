# Changelog & Registro de Cambios — Prisma POS / Sistema Modular (`pos.crmprisma.com.ar`)

Documento vivo con el detalle de **cada push por día**, pensado para dar contexto inmediato al abrir un nuevo chat en Antigravity.  
> Mantenido automáticamente por la regla definida en `AGENTS.md` en cada push.

---

## Tecnologías incluidas en este software

- **Monorepo y Lenguaje:** npm Workspaces (`apps/web`, `apps/api`, `packages/database`), **TypeScript 5.4**, **Node.js**.
- **Frontend & WebApp (PWA — `apps/web`):**
  - **Next.js 16.5** (App Router, `middleware.ts`, `manifest.ts`) + **React 19.3**.
  - **Tailwind CSS 3.4** + **PostCSS / Autoprefixer** + **clsx** + **tailwind-merge**.
  - **PWA & Offline:** **@serwist/next 9.5** (Service Worker, precaching y fallback `/offline`) + **Dexie 4.4** (`IndexedDB` local) + Web App Manifest completo (`Prisma POS`).
  - **Estado, datos y tiempo real:** **TanStack React Query 5**, **Axios**, **Server-Sent Events (SSE)** con cookies `HttpOnly` y **BroadcastChannel** (Visor Cliente).
  - **UI, gráficos y utilidades:** **Lucide React** (íconos), **Framer Motion 12** (animaciones), **Recharts** (gráficos), **Sonner** (notificaciones), **React Dropzone** (carga de archivos), **ExcelJS** (importación/exportación Excel `.xlsx`/`.csv` y Libros IVA vía `apps/web/src/lib/excel-io.ts`), **ESLint 9** y **Playwright** (smoke E2E).
- **Backend & API (`apps/api`):**
  - **Express 4.19** + **TypeScript estricto** (`strictNullChecks` + `noImplicitAny`) + **Zod** (validación de esquemas).
  - **Observabilidad:** **Pino** + **pino-http** (logs JSON estructurados con redacción de secretos, `requestId` y `tenantId`) y **Sentry / GlitchTip opt-in** (`@sentry/node` + `@sentry/browser`, activo solo si `SENTRY_DSN` / `NEXT_PUBLIC_SENTRY_DSN` están definidos).
  - **Seguridad y autenticación:** **Helmet**, **CORS** (fail-closed en producción), **express-rate-limit**, **JSON Web Tokens (`jsonwebtoken`)** en cookie `HttpOnly` y **bcryptjs** (contraseñas y PINs de empleados).
  - **Integraciones de negocio:** **@afipsdk/afip.js** (Facturación electrónica ARCA / AFIP), **@whiskeysockets/baileys** (WhatsApp), **Nodemailer** (emails transaccionales), **Mercado Pago Point / QR**, **dolarapi.com** / **Bluelytics** (cotizaciones USD/EUR).
  - **Procesamiento de imágenes y OCR:** **Sharp** y **Tesseract.js**.
- **Base de Datos (`packages/database`):**
  - **PostgreSQL** + **Prisma ORM 5.13** con migraciones versionadas idempotentes y aislamiento multi-tenant por `tenantId`.
- **Hardware de Mostrador (APIs Web):**
  - **WebUSB** (impresión ESC/POS y apertura de cajón de dinero) y **Web Serial** (balanzas de peso y lectores).
- **Infraestructura, Testing y Deploy:**
  - **Docker** (`Dockerfile.web`, `Dockerfile.api`, `docker-compose.prod.yml`), **Dokploy** y **Cloudflare Tunnel** (`pos.crmprisma.com.ar` / `api-pos.crmprisma.com.ar`).
  - **Puppeteer** (capturas y automatización) y **Firebase SDK** (utilidades auxiliares en raíz).

---

## Arquitectura clave vigente (resumen rápido para nuevos chats)

- **Stack:** Monorepo Next.js 16 (`apps/web`) + Express/TypeScript (`apps/api`) + Prisma/PostgreSQL (`packages/database`). Deploy automático por Dokploy en `pos.crmprisma.com.ar`.
- **WebApp / PWA instalable (`Prisma POS`):** Manifest completo en `apps/web/src/app/manifest.ts` (`short_name: "Prisma POS"`, íconos estándar 72–512 px + `maskable` 192/512 px sobre `#090d16`, accesos directos POS/Pedidos/Caja/Inventario y capturas para instalación enriquecida), `PwaContext.tsx` + `PwaInstallButton.tsx` (instalación nativa en Android/Chrome/Edge + guía paso a paso para iOS Safari + aviso controlado de nuevas versiones vía `SKIP_WAITING`), Service Worker `apps/web/src/sw.ts` con Serwist (`NetworkOnly` estricto para `/api/` multi-tenant y fallback `/offline`) y `OfflineBanner.tsx` con aviso recomendado de operar con un solo equipo ante cortes de red.
- **Navegación 0 ms (Keep-Alive SPA + Preload):** `DashboardShell.tsx` (ahora compartido también por `/dashboard` dentro de `(dashboard)/dashboard/page.tsx`) mantiene montados los 15 módulos operativos principales (`/pos`, `/pedidos`, `/mesas`, `/carta`, `/caja`, `/ventas`, `/inventory`, `/clientes`, `/promociones`, `/categories`, `/billing`, `/stats`, `/employees`, `/live`, `/settings`) vía `apps/web/src/lib/keep-alive-registry.ts`, con pre-carga de chunks en `requestIdleCallback`, warm-up de `GET` en RAM, pre-montado silencioso de los 2 módulos principales y preload al `onMouseEnter`/`onFocus` en Sidebar e Inicio.
- **Caché GET en RAM + Proxy Same-Origin (`/backend-api`) + SSE + Sesión `HttpOnly`:** `apps/web/src/lib/api.ts` cachea `GET` JSON por 30 s (SWR) y deduplica requests en vuelo. En navegador, `apps/web/src/lib/api-base.ts` enruta REST y SSE por `/backend-api/*` (rewrite de Next.js hacia `http://prisma-pos-api:4000/api/*` vía alias privado en Docker para evitar colisiones DNS con otros proyectos en `dokploy-network`), convirtiendo `sm_session` y `sm_platform_session` en cookies first-party `SameSite=Lax` 100% compatibles con **Brave Shields**, **Safari ITP** y **Firefox Strict** sin preflights CORS (manteniendo fallback `SameSite=None` para requests cross-origin). CORS es fail-closed en producción (`ALLOWED_ORIGIN` + `WEB_URL`) y CSP omite `'unsafe-eval'` en producción.
- **Tema global Claro/Oscuro (Índigo POS) + aislamiento por comercio:** Todo el sitio arranca en **Modo Claro** (`#F8FAFC` / `#FFFFFF` + acento Índigo `#4F46E5`) con selector global persistente en `localStorage` (landing, login, registro, platform y panel); el **Modo Oscuro** usa **Índigo Eléctrico (`#6366F1` / `#818CF8`)** en lugar de dorado. El color personalizado de cada comercio (`--color-gold*` en `#tenant-dashboard-root`) sigue aislado únicamente dentro del panel autenticado (`isTenantAccentAllowed`), y las webs públicas con tema propio (`/carta/[slug]`, `/tienda/[slug]`, `/reservas/[slug]`, `/visor-cliente`) quedan aisladas. Los 3 portales (`CustomSelect`, `PinSwitchModal`, `VirtualKeyboard`) montan dentro de `#tenant-dashboard-root` (fallback `document.body`).
- **Sistema de colores y Light Mode (WCAG AA+):** `apps/web/src/lib/color-system.ts` centraliza `TONE_PALETTE` (10 tonos determinísticos), `KPI_STYLE` y `ACTION_BTN` (`primary` índigo, `pos` índigo, `orders` naranja, `remito` slate, `internal` sky, `arca` emerald, `danger` rose, `amber`, `violet`).
- **Reglas globales críticas en `globals.css`:** `.fixed.inset-0 { margin: 0 !important; }` evita el desfase de 24 px en modales dentro de contenedores `space-y-*`; y las reglas `:hover` / `.group:hover` / `:active` en `html.light` garantizan contraste alto (nunca texto claro sobre fondo claro).
- **Hardware de mostrador y operativa opt-in (`Tenant` + `BusinessSetupWizard`):** Cajón de dinero físico (pulso ESC/POS WebUSB + auditoría `OPEN_DRAWER`), Pantalla Cliente (`/visor-cliente` vía `BroadcastChannel`), venta por peso fraccionado + balanzas EAN-13 (`20xxxxx`/`21xxxxx`) / Web Serial, modificadores con precio (`Product.modifierGroups`), recetas/escandallos (`RecipeIngredient` con política configurable `allowNegativeRecipeStock`), sectores de comanda y cobro QR dinámico / Mercado Pago Point. Todos arrancan apagados por defecto para mantener la UI limpia.

---

## 2027-01-02

### `test(api): alinear SEG-04 con HTTP 400 INVALID_CURRENT_PASSWORD en PATCH /api/auth/profile` (04:58) — Suite E2E 19/19 en verde en GitHub Actions
- **Tests E2E (`apps/api/src/__tests__/integration.e2e.test.ts`):** actualizado el caso `SEG-04` para esperar `400` + `code: 'INVALID_CURRENT_PASSWORD'` cuando la contraseña actual es incorrecta en `PATCH /api/auth/profile` (comportamiento introducido en Oleada 1 para evitar que el interceptor 401 cierre la sesión del usuario).
- **Archivos:** `apps/api/src/__tests__/integration.e2e.test.ts`, `CHANGELOG.md`.

### `fix(ux,billing,cash,inventory,suppliers): Oleada 4 auditoría de casos borde — confirmaciones suaves en Caja/Inventario, CUIT Módulo 11 en UI y limpieza en Proveedores/Listas de Precios` (04:55) — Protección ante errores operativos y limpieza de referencias
- **Listas de Precios (`apps/api/src/routes/price-lists.routes.ts`):** `DELETE /api/price-lists/:id` limpia en transacción las referencias huérfanas en Clientes (`defaultPriceListId`), Rutas y Paradas (`priceListId` / `priceListName`) antes de eliminar la lista.
- **Pagos a Proveedores (`apps/api/src/routes/suppliers.routes.ts`):** `POST /api/suppliers/:id/payments` devuelve `400` claro si se tilda `deductFromCash` en efectivo sin caja abierta (en vez de ignorarlo silenciosamente) y devuelve `overpaymentAmount` si el monto supera la deuda pendiente.
- **Confirmaciones suaves en UI (`apps/web/src/app/(dashboard)/caja/page.tsx`, `apps/web/src/components/inventory/ProductFormModal.tsx`, `apps/web/src/app/(dashboard)/billing/page.tsx`):**
  - **Caja:** confirmación explícita antes de cerrar turno si el efectivo esperado es negativo o si hay mesas abiertas en Salón, y antes de registrar una salida de caja que dejaría el saldo esperado negativo.
  - **Inventario:** confirmación explícita antes de guardar un producto cuyo precio de venta es inferior al costo.
  - **Facturación ARCA:** validación de CUIT argentino (Módulo 11) directo en el navegador antes de enviar Factura A o receptor con CUIT.
- **Archivos:** `apps/api/src/routes/price-lists.routes.ts`, `apps/api/src/routes/suppliers.routes.ts`, `apps/web/src/app/(dashboard)/caja/page.tsx`, `apps/web/src/components/inventory/ProductFormModal.tsx`, `apps/web/src/app/(dashboard)/billing/page.tsx`, `CHANGELOG.md`.

### `fix(orders,routes,clients): Oleada 3 auditoría de casos borde — roles y FKs multi-tenant, máquina de estados en Pedidos/Depósito y locks atómicos` (04:49) — Blindaje completo de Pedidos, Rutas y Clientes
- **Clientes y Pedidos directos (`apps/api/src/routes/clients.routes.ts`):**
  - Validación de existencia de todos los productos, enteros obligatorios en productos por unidad, `pg_advisory_xact_lock` en `orderNumber` y `CreditAccount`, respeto estricto de política de stock negativo por proveedor (`deductProductStockTx`), validación multi-tenant de `defaultPriceListId`, y bloqueo (`409`) al eliminar clientes con deuda en Cuenta Corriente o pedidos abiertos/impagos.
- **Pedidos y Menú (`apps/api/src/routes/menu.routes.ts`):**
  - `requireAdmin` en endpoints de modificación de catálogo (`/items*`, `/categories*`, `/sort-mode`), bloqueo de reapertura de pedidos `CANCELLED`, bloqueo de cancelación sin Nota de Crédito si la venta tiene CAE ARCA, reversión de `CreditAccount` y `stockWeightKg` al cancelar pedidos, bloqueo de edición en pedidos `CONFIRMED`/`DISPATCHED` con reconciliación atómica de stock al editar, bloqueo de borrado de pedidos activos (`409`), y locks atómicos `pg_advisory_xact_lock` en `/collect` y `/convert-sale`.
- **Rutas y Depósito (`apps/api/src/routes/routes.routes.ts`):**
  - Validación de roles (`isAdmin`/`isDeposit`/`isDriver`) y FKs multi-tenant (`assignedUserId`, `depositUserIds`, `priceListId`), bloqueo de `weigh`, `prepare-items` y `driver-report` sobre pedidos cancelados/cobrados o lotes cerrados/cancelados, validación de monto parcial (`0 < amount < total`), validación de `$0` y enteros en `presale`, `pg_advisory_xact_lock` en generación de `deposit-batches`, validación completa de pesables/no pesables en `confirm-load` con filtro por `batchId`, y bloqueo (`409`) al eliminar rutas con hojas de depósito activas.
- **Nuevo/Editar Pedido UI (`apps/web/src/components/clients/ClientQuickOrderModal.tsx`):** preservación de precios históricos al abrir edición sin sobreescritura automática al cargar listas, redondeo entero en productos no pesables y fórmula estimada de piezas pesables alineada con el backend.
- **Archivos:** `apps/api/src/routes/clients.routes.ts`, `apps/api/src/routes/menu.routes.ts`, `apps/api/src/routes/routes.routes.ts`, `apps/web/src/components/clients/ClientQuickOrderModal.tsx`, `CHANGELOG.md`.

### `fix(pos,cash,returns,sync,purchases,inventory): Oleada 2 auditoría de casos borde — blindaje de Ventas/POS, Caja atómica, Devoluciones, Sync Offline, Recetas, Compras e Inventario` (04:38) — Integridad de stock, caja y transacciones
- **Ventas/POS (`apps/api/src/routes/sales.routes.ts`):**
  - Exigido permiso `apply_discount` si un empleado aplica `surchargeAmount < 0`, reducida tolerancia de pagos mixtos a `\$0.05`, incluido `deliveryFee` en el total al enviar a Pedidos, lock atómico `pg_advisory_xact_lock` en `CreditAccount.balance` y numeración de pedidos/turnos (en zona horaria ART `-03:00`), endurecido `/pending-order` (`hasPOS`, existencia de productos y control de precios), y protegida `DELETE /api/sales/:id` contra ventas con devoluciones o emisión ARCA activa (revirtiendo también Cuenta Corriente, cola ARCA pendiente e insumos de recetas).
- **Caja (`apps/api/src/routes/cash-register.routes.ts`):** locks atómicos en `POST /open` (`pg_advisory_xact_lock` por terminal) y cierre condicional `status: 'OPEN'` en `POST /:id/close` para evitar doble apertura/cierre concurrente.
- **Devoluciones (`apps/api/src/routes/returns.routes.ts`):** agrupación de ítems repetidos `(productId, variantId)` antes de validar tope, validación de pertenencia de variante, lock por `saleId` contra sobre-devolución concurrente, prorrateo de descuentos de la venta original y cálculo de efectivo real en pagos mixtos para el movimiento `OUT` de caja.
- **Sync Offline (`apps/api/src/routes/sync.routes.ts`):** verificación de `hasPOS` y permiso `apply_discount`, exigencia de caja `status: 'OPEN'`, verificación de ARCA activo/verificado y `total > 0` antes de encolar, y mapeo de `P2002` a `duplicate`.
- **Recetas y Stock (`apps/api/src/lib/recipe-stock.ts`, `apps/api/src/lib/menu-stock.ts`):** reemplazo de `Math.ceil` por redondeo a 3 decimales, filtro `deletedAt: null` en ingredientes, nueva función `restoreRecipeIngredientsTx`, `{ increment }` atómico en `menuStock`, filtro `purchase.deletedAt: null` y marcado `isDepleted: true` en lotes FEFO agotados.
- **Compras e Inventario (`apps/api/src/routes/purchases.routes.ts`, `apps/api/src/routes/products.routes.ts`):**
  - En Compras: soporte completo de `weightKg` y `stockWeightKg` en `PATCH`/`DELETE`, actualización de costo solo si `effectiveCost > 0`, validación de `dueDate`/`expiryDate` y bloqueo de borrado si tiene `SupplierPayment` vinculado (`409`).
  - En Inventario: normalización de SKU/barcode vacío a `null` + `P2002` → `409`, validación de FKs multi-tenant (`categoryId`, `defaultSupplierId`), detección DFS de ciclos multi-salto en recetas, tope de rebaja al `99%` + `$transaction` en `bulk-price`, y `requireAdmin` en `GET /export`.
- **Archivos:** `apps/api/src/routes/sales.routes.ts`, `apps/api/src/routes/cash-register.routes.ts`, `apps/api/src/routes/returns.routes.ts`, `apps/api/src/routes/sync.routes.ts`, `apps/api/src/lib/recipe-stock.ts`, `apps/api/src/lib/menu-stock.ts`, `apps/api/src/routes/purchases.routes.ts`, `apps/api/src/routes/products.routes.ts`, `CHANGELOG.md`.

### `fix(security,billing,auth): Oleada 1 auditoría de casos borde — Portal Proveedores público, blindaje ARCA/AFIP, revocación persistente de JWT y filtro desplegable en Facturación` (04:26) — Seguridad, idempotencia fiscal y UX de Facturación
- **Portal público de Proveedores (`apps/api/src/index.ts`, `apps/api/src/routes/suppliers.routes.ts`):** desbloqueado el acceso sin login a `/api/suppliers/public/*` manteniendo `authenticate` + `requireEmployeeModule('__ADMIN_ONLY__')` en rutas privadas; agregado rate-limiting específico, comparación `timingSafeEqual` de PIN con soporte de header `x-supplier-pin`, verificación de proveedor/tenant activos y validación de rango de fechas (`400` en fechas inválidas o invertidas).
- **Auth & Sesiones (`packages/database/prisma/schema.prisma`, migración `20270102042500_user_token_revoked_before`, `apps/api/src/middleware/auth.ts`, `apps/api/src/routes/auth.routes.ts`):**
  - Nueva columna persistente `User.tokenRevokedBefore` para revocar JWTs emitidos antes de un cambio/reset de contraseña incluso tras reinicios del contenedor.
  - `change-password` y `PATCH /profile` devuelven `400` (`INVALID_CURRENT_PASSWORD`) en contraseña actual incorrecta (evitando que el interceptor cierre la sesión).
  - `pin-login` filtra `deletedAt: null`; `PATCH /tenant` valida data URLs de `logoUrl`/`menuBannerUrl` y coherencia de horarios `businessHours` (`00:00`–`23:59`, apertura < cierre).
- **Facturación ARCA/AFIP (`apps/api/src/routes/billing.routes.ts`, `apps/api/src/services/billing-queue.service.ts`):**
  - Lock atómico anti doble-CAE concurrente (`invoiceStatus: 'EMITTING'`), distinción entre errores transitorios de red (`202` encolado con `tributos`) y rechazos fiscales permanentes (`400`), bloqueo de doble Nota de Crédito por venta (`409`), filtrado `deletedAt: null`, `requireAdmin` en emisión/NC/remito/manual/WhatsApp, validaciones completas en `manual-invoice` (`hasBilling`, `verifiedAt`, RI vs Monotributo y actualización de `sale.cae`), zona horaria `-03:00` y códigos RG 4597 reales (`003`/`008`/`013` y tipo doc `80`/`96`/`99`).
- **Facturación UI (`apps/web/src/app/(dashboard)/billing/page.tsx`):**
  - Filtros de `Historial de ventas` agrupados en un `CustomSelect` compacto; cuando todas las ventas están facturadas (`unbilledCount === 0`), se ocultan la barra de selección masiva, los checkboxes por fila y la opción `Sin comprobante`.
  - Manejo limpio de HTTP `202` (`queued: true`), bloqueo anti doble clic en `+ NC`, reseteo de domicilio en modal ARCA y cálculo real de IVA por alícuota en impresión A4.
- **Archivos:** `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20270102042500_user_token_revoked_before/migration.sql`, `apps/api/src/index.ts`, `apps/api/src/middleware/auth.ts`, `apps/api/src/routes/auth.routes.ts`, `apps/api/src/routes/suppliers.routes.ts`, `apps/api/src/routes/billing.routes.ts`, `apps/api/src/services/billing-queue.service.ts`, `apps/web/src/app/(dashboard)/billing/page.tsx`, `CHANGELOG.md`.

### `fix(pedidos,deposito): al cancelar un pedido, quitarlo de su Hoja de Depósito (y cancelar la hoja automáticamente si era el único pedido)` (04:07) — Sincronización automática entre cancelación de pedidos y hojas de depósito
- **API (`apps/api/src/routes/menu.routes.ts`):** al cancelar un pedido (`status = 'CANCELLED'`), se eliminan sus paradas pendientes de reparto y se revisa su `depositBatchId`:
  - Si la hoja tiene otros pedidos activos, se desvincula el pedido cancelado (`depositBatchId = null`) para sacarlo de las hojas de depósito activas.
  - Si era el único pedido activo de esa hoja, la `DepositBatch` se marca automáticamente como **`CANCELLED`** (pasa a Historial y desaparece de las hojas activas de los empleados).
- **Archivos:** `apps/api/src/routes/menu.routes.ts`, `CHANGELOG.md`.

### `style(proveedores): tarjetas individuales separadas y barra de acciones limpia en mobile y desktop` (04:05) — Proveedores bien diferenciados y sin botones apilados
- **Proveedores (`apps/web/src/app/(dashboard)/proveedores/page.tsx`):** reemplazado el contenedor único con `divide-y` por tarjetas individuales separadas (`grid grid-cols-1 lg:grid-cols-2 gap-3`, `rounded-2xl border border-ivory/15 shadow-sm`), con **Editar** y **Eliminar** compactos en la esquina superior derecha y una fila limpia abajo para **Cta. Cte.**, **Historial**, **Portal Link** y **WhatsApp**.
- **Archivos:** `apps/web/src/app/(dashboard)/proveedores/page.tsx`, `CHANGELOG.md`.

### `feat(inventario,deposito,pedidos): formulario de Producto ordenado con gestor de ubicaciones (renombrar/reemplazo masivo), Hoja de Ruta simplificada, Etiquetas en Pesables/No Pesables/Verificación y Nuevo Pedido full-viewport` (04:00) — Flujo de Inventario y Depósito más rápido y limpio
- **Nuevo Pedido (`apps/web/src/components/clients/ClientQuickOrderModal.tsx`):** ocupa el 100% del viewport en mobile y tablets (`h-[100dvh] rounded-none p-0`), manteniendo modal centrado en escritorio (`lg+`).
- **Crear/Editar Producto y Ubicaciones (`apps/api/src/routes/products.routes.ts`, `apps/web/src/components/inventory/StorageLocationsModal.tsx`, `apps/web/src/components/inventory/ProductFormModal.tsx`, `apps/web/src/app/(dashboard)/settings/page.tsx`):**
  - Movidos **Proveedor habitual** y **Ubicación en local / depósito** a la pestaña **Básico**.
  - Eliminada la tarjeta de Ubicaciones de Configuración y centralizada la gestión (**agregar, renombrar sincronizando productos y eliminar con aviso de productos afectados + reemplazo masivo**) en el botón **`Gestionar`** dentro de Inventario.
  - Eliminados el campo **Otros impuestos** y el switch heredado **Pieza pesable** en la pestaña **Precio**; **"Balanza y exhibición por kg"** quedó como desplegable opcional cerrado por defecto abajo del todo (incluyendo la cota máxima para `Pieza`).
- **Hoja de Ruta y Etiquetas (`apps/web/src/components/routes/RouteLogisticsModal.tsx`):**
  - **Etiquetas** ahora está disponible en **Hoja de Pesables**, **Hoja de No Pesables** (visible para empleados de depósito) y **Verificación** (lote completo e individual por pedido).
  - **Hoja de Ruta** simplificada: solo **`Imprimir A4`** + **`Importar hoja`**, una **`✕` chica** arriba a la derecha para cancelar la hoja (solo Admin, doble confirmación) y tarjetas de pedido más limpias sin `Historial` ni `Etiqueta`.
- **Archivos:** `apps/api/src/routes/products.routes.ts`, `apps/web/src/components/inventory/StorageLocationsModal.tsx`, `apps/web/src/components/inventory/ProductFormModal.tsx`, `apps/web/src/app/(dashboard)/settings/page.tsx`, `apps/web/src/components/routes/RouteLogisticsModal.tsx`, `apps/web/src/components/clients/ClientQuickOrderModal.tsx`, `CHANGELOG.md`.

### `feat(proveedores,pos,deposito): venta con stock negativo configurable por proveedor (reemplaza Operaciones) y discriminación por pedido/cliente en Pesables y No Pesables` (03:40) — Control de stock por proveedor y trazabilidad por pedido en depósito
- **Stock negativo por proveedor:**
  - **BD (`packages/database/prisma/schema.prisma`, migración `20270102033500_supplier_allow_negative_stock`):** agregado `Supplier.allowNegativeStock Boolean @default(false)`.
  - **API (`apps/api/src/routes/suppliers.routes.ts`, `apps/api/src/routes/products.routes.ts`, `apps/api/src/lib/menu-stock.ts`, `apps/api/src/lib/recipe-stock.ts`, `apps/api/src/routes/sales.routes.ts`):** `deductProductStockTx` y `deductRecipeIngredientsTx` validan cada producto/insumo contra `defaultSupplier.allowNegativeStock` (si no tiene proveedor, es `false` por defecto; carritos mixtos se validan por ítem).
  - **UI (`apps/web/src/components/suppliers/QuickSupplierModal.tsx`, `apps/web/src/app/(dashboard)/proveedores/page.tsx`, `apps/web/src/components/settings/HardwareOperationsCard.tsx`, `apps/web/src/components/onboarding/BusinessSetupWizard.tsx`, `apps/web/src/app/(dashboard)/pos/page.tsx`):** agregado switch **"Vender en negativo / No vender en negativo"** en creación/edición de proveedor + badge en listado; eliminada la configuración global de Operaciones; POS habilita agregar productos con stock `<= 0` cuyo proveedor lo permita.
- **Discriminación por pedido en Pesables y No Pesables:**
  - **UI e impresión A4 (`apps/web/src/components/routes/RouteLogisticsModal.tsx`, `apps/web/src/app/(dashboard)/pedidos/page.tsx`):** tanto en pantalla como en las hojas A4 impresas (reales y ejemplos), cada fila se discrimina por `(pedido, producto)` sin sumar cantidades entre pedidos distintos, mostrando **`Pedido N° XXX`** y **nombre del cliente** (fallback `"Sin cliente"`), ordenado por número de pedido ascendente.
- **Archivos:** `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20270102033500_supplier_allow_negative_stock/migration.sql`, `apps/api/src/routes/suppliers.routes.ts`, `apps/api/src/routes/products.routes.ts`, `apps/api/src/lib/menu-stock.ts`, `apps/api/src/lib/recipe-stock.ts`, `apps/api/src/routes/sales.routes.ts`, `apps/web/src/components/suppliers/QuickSupplierModal.tsx`, `apps/web/src/app/(dashboard)/proveedores/page.tsx`, `apps/web/src/components/settings/HardwareOperationsCard.tsx`, `apps/web/src/components/onboarding/BusinessSetupWizard.tsx`, `apps/web/src/app/(dashboard)/pos/page.tsx`, `apps/web/src/components/routes/RouteLogisticsModal.tsx`, `apps/web/src/app/(dashboard)/pedidos/page.tsx`, `CHANGELOG.md`.

## 2027-01-01

### `feat(pedidos/rutas): opción Costo por defecto en selector de precios de Nuevo Pedido` (17:51) — Consistencia con Costo/kg directo en Piezas y clientes sin lista asignada
- **Nuevo Pedido (`apps/web/src/components/clients/ClientQuickOrderModal.tsx`):**
  - Reemplazada la primera opción `Precio base` del desplegable de listas de precios por **`Costo`** (usando `costPrice`, sea por unidad o por kg), seguida por todas las listas de precios cargadas.
  - Cuando el cliente seleccionado no tiene `defaultPriceListId`, selecciona **`Costo`** automáticamente por defecto.
  - Unificado el cálculo de listas con base en Costo (`baseSource === 'COST'`) para que también tomen el nuevo `costPrice` (`/kg`) en productos vendidos por Pieza.
- **Archivos:** `apps/web/src/components/clients/ClientQuickOrderModal.tsx`, `CHANGELOG.md`.

### `feat(inventario,compras,deposito): Costo/kg directo en Piezas, peso comprado opcional con total auto/manual en Compras y doble verificación de peso en Hoja de Pesables` (17:22) — Control real de peso y costos para distribuidoras
- **Base de Datos (`packages/database/prisma/schema.prisma`, migración `20270101172000_purchase_item_weight_and_product_weight`):**
  - Agregados `PurchaseItem.weightKg` (peso total comprado en kg, opcional) y `Product.stockWeightKg` (seguimiento de kg comprados vs. kg pesados/despachados en cámara).
- **Inventario (`apps/web/src/components/inventory/ProductFormModal.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`):**
  - Para productos en **`Pieza`**, eliminados los campos deshabilitados de Margen % y Precio de venta; queda únicamente un campo limpio y editable rápido de **`Costo por kg`** sincronizado con Listas de Precios (y la tarjeta muestra `Costo /kg`).
- **Compras a Proveedores (`apps/api/src/routes/purchases.routes.ts`, `apps/web/src/app/(dashboard)/compras/page.tsx`):**
  - Para productos en **`Pieza`**, se agregan **Peso total kg *(opcional)***, **Costo / kg ($)** y **Total compra ($)** (calcula automáticamente `peso × costo/kg`, o si cargás el total manual calcula `costo/kg` si hay peso o guarda el total manual si no sabés el peso).
  - Al guardar una compra con peso, acumula `stockWeightKg`, calcula el promedio real comprado (`kg/pz`) para doble verificación y actualiza el `Costo / kg` en Inventario y Listas de Precios.
- **Depósito — Hoja de Pesables (`apps/api/src/routes/routes.routes.ts`, `apps/web/src/components/routes/RouteLogisticsModal.tsx`):**
  - Al pesar piezas en Hoja de Pesables, descuenta los kg reales de `Product.stockWeightKg` (si está activo) y muestra una **alerta visual de doble verificación** (no bloqueante) si el peso ingresado se desvía más de ±30% respecto del promedio real comprado.
- **Archivos:** `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20270101172000_purchase_item_weight_and_product_weight/migration.sql`, `apps/api/src/routes/purchases.routes.ts`, `apps/api/src/routes/routes.routes.ts`, `apps/web/src/components/inventory/ProductFormModal.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/app/(dashboard)/compras/page.tsx`, `apps/web/src/components/routes/RouteLogisticsModal.tsx`, `CHANGELOG.md`.

### `fix(landing,inventory): quitar query string en next/image (error build Next 16) y agregar MarqueeText a títulos de productos en Inventario` (16:56) — Fix deploy Next 16 y títulos largos legibles
- **Landing (`apps/web/src/components/landing/ScreenshotsShowcase.tsx`):** eliminado `?v=2` de las rutas `src` de `next/image` (Next.js 16 rechaza query strings locales no declarados en `images.localPatterns` durante el prerender de `/`).
- **Inventario (`apps/web/src/app/(dashboard)/inventory/page.tsx`):** aplicado `MarqueeText` al título de cada producto (tanto en tarjetas mobile como en tabla desktop) para que textos largos se desplacen suavemente en lugar de cortarse.
- **Archivos:** `apps/web/src/components/landing/ScreenshotsShowcase.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `CHANGELOG.md`.

### `feat(landing,theme): paleta Índigo oficial unificada al iniciar sesión, visor de capturas adaptado a Modo Claro/Oscuro y 7 capturas nuevas del software` (16:45) — Landing y panel 100% unificados
- **Paleta oficial unificada (`apps/web/src/components/layout/DashboardShell.tsx`, `apps/web/src/lib/theme-accent.ts`, `apps/web/src/app/(dashboard)/settings/page.tsx`, `apps/web/src/app/offline/page.tsx`, `apps/web/src/app/tienda/[slug]/page.tsx`, `apps/web/src/components/landing/RoiCalculator.tsx`):**
  - Eliminado el override heredado de `tenant.themeAccentColor` en `DashboardShell` y el import sobrante de `ThemeColorsCard` en Configuración para que todos los comercios usen la paleta oficial de Prisma POS (Índigo `#4F46E5` en Claro e Índigo Eléctrico `#6366F1` en Oscuro).
  - Actualizado `DEFAULT_THEME_ACCENT` y fallbacks viejos de dorado (`#f5ba46` / `#efba34`) a Índigo (`#6366f1`).
- **Visor de capturas y nuevas fotos (`apps/web/src/components/landing/ScreenshotsShowcase.tsx`, `apps/web/public/screenshots/*.png`):**
  - Reemplazados los fondos oscuros hardcodeados de la barra superior, botón **`Ampliar`**, marco y lightbox por tokens del tema (`bg-navy-light`, `bg-navy`, `border-ivory/15`, `text-ivory`) para contraste nítido en Claro y Oscuro.
  - Reemplazadas las 7 capturas de `public/screenshots/` con capturas frescas en Modo Claro tomadas de las cuentas demo (Panel Principal, Punto de Venta, Carta Digital QR, Mesas y Salón, Inventario, Turnos y **Facturación ARCA**).
- **Archivos:** `apps/web/src/components/layout/DashboardShell.tsx`, `apps/web/src/lib/theme-accent.ts`, `apps/web/src/app/(dashboard)/settings/page.tsx`, `apps/web/src/app/offline/page.tsx`, `apps/web/src/app/tienda/[slug]/page.tsx`, `apps/web/src/components/landing/RoiCalculator.tsx`, `apps/web/src/components/landing/ScreenshotsShowcase.tsx`, `apps/web/public/screenshots/*.png`, `CHANGELOG.md`.

### `feat(ui,theme): botón global de Pantalla Completa (PC/tablets), Modo Claro global con selector persistente e Índigo Eléctrico en Modo Oscuro` (16:30) — Identidad unificada POS y pantalla completa global
- **Pantalla completa (`apps/web/src/components/ui/FullscreenToggleButton.tsx`):** nuevo componente reutilizable conectado a la Fullscreen API (`Maximize2`/`Minimize2`, sincronizado con `fullscreenchange`), visible **solo en PC y tablets** (`hidden md:inline-flex` + exclusión por puntero táctil/lado menor `< 600px` para nunca aparecer en teléfonos). Agregado a [Topbar.tsx](file:///d:/Github/sistema-modular/apps/web/src/components/layout/Topbar.tsx), [platform/layout.tsx](file:///d:/Github/sistema-modular/apps/web/src/app/platform/layout.tsx), [page.tsx](file:///d:/Github/sistema-modular/apps/web/src/app/page.tsx) y [login/page.tsx](file:///d:/Github/sistema-modular/apps/web/src/app/login/page.tsx).
- **Tema global Claro/Oscuro e Índigo en Modo Oscuro (`apps/web/src/app/globals.css`, `apps/web/src/lib/theme-scope.ts`, `apps/web/src/context/ThemeContext.tsx`, `apps/web/src/app/layout.tsx`):**
  - Modo Claro habilitado por defecto en todo el sitio (landing, login, páginas públicas, platform y panel) y persistente al iniciar sesión, manteniendo aisladas las webs propias de comercios (`/carta/[slug]`, `/tienda/[slug]`, `/reservas/[slug]`) y el color personalizado de cada comercio (`isTenantAccentAllowed`).
  - Reemplazado el acento dorado de Modo Oscuro por **Índigo Eléctrico (`#6366F1` / `#818CF8`)** con texto blanco legible en botones primarios en ambos temas.
- **Landing y Login (`apps/web/src/app/page.tsx`, `apps/web/src/app/login/page.tsx`):** reemplazados fondos oscuros hardcodeados (`#080c14`, `#0e1422`, `#090d16`) por tokens semánticos del tema y agregado selector global Claro/Oscuro (`☀️ / 🌙`).
- **Archivos:** `apps/web/src/components/ui/FullscreenToggleButton.tsx`, `apps/web/src/components/layout/Topbar.tsx`, `apps/web/src/app/platform/layout.tsx`, `apps/web/src/app/globals.css`, `apps/web/src/lib/theme-scope.ts`, `apps/web/src/context/ThemeContext.tsx`, `apps/web/src/app/layout.tsx`, `apps/web/src/app/page.tsx`, `apps/web/src/app/login/page.tsx`, `CHANGELOG.md`.

### `style(billing): quitar doble contenedor en "Emitir comprobante..." al enfocar una venta` (16:11) — Selector limpio sin doble borde
- **Facturación ARCA (`apps/web/src/app/(dashboard)/billing/page.tsx`):** eliminado el `ring-2` con `p-1` del contenedor externo de `Emitir comprobante...` cuando la venta viene enfocada desde Pedidos (`focusedSaleId`), aplicando el resalte directamente sobre el borde/fondo del propio `CustomSelect`.
- **Archivos:** `apps/web/src/app/(dashboard)/billing/page.tsx`, `CHANGELOG.md`.

### `style(billing): ocultar tarjetas KPI en mobile para ir directo al Historial de ventas` (16:05) — Vista mobile de Facturación ARCA más limpia
- **Facturación ARCA (`apps/web/src/app/(dashboard)/billing/page.tsx`):** ocultadas en mobile (`hidden md:grid md:grid-cols-3`) las 3 tarjetas KPI (`Facturadas`, `Sin facturar`, `Total página`), dejándolas visibles solo en escritorio.
- **Archivos:** `apps/web/src/app/(dashboard)/billing/page.tsx`, `CHANGELOG.md`.

### `fix(pwa): eliminar recarga automática sorpresa del Service Worker y mostrar aviso discreto "Actualizar"` (15:58) — Sin interrupciones tras nuevos deploys
- **Service Worker (`apps/web/src/sw.ts`):** cambiado `skipWaiting` a `false` para que las nuevas versiones queden en espera hasta que el usuario confirme (vía `SKIP_WAITING`), evitando recargas inesperadas en medio del trabajo.
- **PWA Context (`apps/web/src/context/PwaContext.tsx`):** eliminado el `window.location.reload()` automático en `controllerchange`; cuando se detecta una nueva versión instalada, muestra un toast discreto **"Hay una nueva versión disponible"** con botón **"Actualizar"** y solo recarga cuando el usuario lo toca.
- **Archivos:** `apps/web/src/sw.ts`, `apps/web/src/context/PwaContext.tsx`, `CHANGELOG.md`.

### `style(deposito): desplazamiento suave MarqueeText y badges sin corte en productos de Hoja de Ruta y Verificación` (15:50) — Textos largos legibles sin partir badges
- **Hojas de Depósito (`apps/web/src/components/routes/RouteLogisticsModal.tsx`):**
  - Aplicado `MarqueeText` al nombre de cada producto en **Hoja de Ruta** y **Verificación** (si no entra en mobile se desplaza suavemente en vez de cortarse).
  - Separados los badges de peso (`15 kg`, `Sin pesar`, `OK`) y empleado en una segunda fila con `whitespace-nowrap` para que nunca se partan en dos renglones.
- **Archivos:** `apps/web/src/components/routes/RouteLogisticsModal.tsx`, `CHANGELOG.md`.

### `style(deposito): jerarquía visual con "Pedido N°" y productos tabeados con línea guía en Hoja de Ruta y Verificación` (15:40) — Lectura clara en mobile
- **Hojas de Depósito (`apps/web/src/components/routes/RouteLogisticsModal.tsx`):**
  - Reemplazado `#001` por badge destacado **`Pedido N° 001`** (evita confusiones con `Hoja #N`), con cliente y total de mayor peso visual.
  - Indentados ("tabeados") los productos respecto del encabezado del pedido con línea guía vertical (`ml-5 sm:ml-7 border-l-2 border-gold/30`) y tipografía más legible en **Hoja de Ruta** y **Verificación**.
- **Archivos:** `apps/web/src/components/routes/RouteLogisticsModal.tsx`, `CHANGELOG.md`.

### `feat(deposito,pedidos,rutas): popover hover/tap de pedidos en Hoja #N, soft-cancel en Historial (sin repetir números), acceso directo desde Pedidos y botón Depósito unificado` (15:35) — Trazabilidad completa sin repetir números y apertura instantánea
- **API (`apps/api/src/routes/routes.routes.ts`):**
  - `GET /api/routes/deposit-batches`: incluye `orderSummaries` (`#Pedido`, cliente y estado) por hoja, soporta hojas `CANCELLED` en el historial de Admin y detecta hojas cuyos pedidos fueron todos cancelados individualmente.
  - `DELETE /api/routes/deposit-batches/:batchId/cancel`: cambiado a **soft-cancel (Opción A)** — bloquea si hay pedidos ya cobrados, repone el stock, marca pedidos y hoja como `CANCELLED` (con actor, fecha y motivo) y limpia paradas pendientes para que **nunca se repita ningún número de pedido ni de hoja**.
  - `GET /api/routes/:id/load-sheet`: devuelve `cancelledOrders` separado de `orders` para mostrar los cancelados en Historial sin trabar las hojas operativas activas.
- **Hojas de Depósito (`apps/web/src/components/routes/RouteLogisticsModal.tsx`):**
  - Agregada flechita con menú desplegable **hover/tap** en **`HOJA #N ▾`** mostrando los pedidos vinculados (`#001 · Cliente`, y etiqueta `Cancelado` si corresponde).
  - En **Historial**, muestra hojas archivadas y canceladas, banner de hoja cancelada y tarjetas rojas **`Cancelado`** con trazabilidad (quién, cuándo, motivo y detalle de ítems).
  - Agregado modo silencioso (`silent`) en `loadBatches` y `load` para que los refrescos en tiempo real no blanqueen ni parpadeen el modal.
- **Pedidos y Rutas (`apps/web/src/app/(dashboard)/pedidos/page.tsx`, `apps/web/src/app/(dashboard)/rutas/page.tsx`):**
  - Hacer clic en **`Hoja #N`** dentro de una tarjeta de Pedido abre Depósito directo en esa hoja (`initialBatchId`).
  - Unificado el color del botón **`Depósito`** en Rutas con el botón primario sólido (`bg-gold text-navy`) de Pedidos.
  - Importación directa de `RouteLogisticsModal` (sin carga lazy bloqueante) para eliminar el parpadeo/sensación de recarga al abrir Depósito desde Rutas.
- **Archivos:** `apps/api/src/routes/routes.routes.ts`, `apps/web/src/components/routes/RouteLogisticsModal.tsx`, `apps/web/src/app/(dashboard)/pedidos/page.tsx`, `apps/web/src/app/(dashboard)/rutas/page.tsx`, `CHANGELOG.md`.

### `feat(deposito,pedidos): Hoja de Ruta limpia con cobranza plegable, botón "Cancelar hoja" (doble confirmación + reposición de stock) y tarjetas de Pedidos más compactas` (15:12) — Lectura rápida y cancelación completa de hojas
- **API (`apps/api/src/routes/routes.routes.ts`):** nuevo endpoint `DELETE /api/routes/deposit-batches/:batchId/cancel` (solo Admin) que repone el stock de los pedidos no cobrados de la hoja, elimina las paradas vinculadas, los pedidos y el `DepositBatch` del historial.
- **Hoja de Ruta (`apps/web/src/components/routes/RouteLogisticsModal.tsx`):**
  - Plegado por defecto el formulario de cobranza del repartidor detrás del botón compacto **`Informar cobro`** (o badge `Informado: ...` cuando ya fue cargado) para que la hoja se lea de un vistazo.
  - Agregado el botón **`Cancelar hoja`** (solo Admin, con doble confirmación secuencial).
- **Pedidos (`apps/web/src/app/(dashboard)/pedidos/page.tsx`):** compactadas las tarjetas (`p-3`, `space-y-1.5`, total + botones `Entregado`, `Cobrar` y menú en una sola fila sin saltos de línea en mobile).
- **Archivos:** `apps/api/src/routes/routes.routes.ts`, `apps/web/src/components/routes/RouteLogisticsModal.tsx`, `apps/web/src/app/(dashboard)/pedidos/page.tsx`, `CHANGELOG.md`.

### `style(deposito,pedidos): formato compacto estilo hoja A4 en Verificación y Hoja de Ruta, botones centrados y tarjetas de Pedidos más limpias` (03:52) — Unificación visual A4 y tarjetas livianas
- **Hojas de Depósito (`apps/web/src/components/routes/RouteLogisticsModal.tsx`):**
  - Unificadas **Verificación** y **Hoja de Ruta** en el mismo formato compacto estilo **hoja A4 completable** que Pesables y No Pesables (letra chica, renglones finos con líneas divisorias y encabezado limpio).
  - Centrados y hechos 100% responsivos los botones de acción en **Hoja de Ruta** (`Imprimir A4`, `Etiquetas`, `Subir hoja`, `Cerrar hoja`) en grilla 2×2 en mobile y centrados en desktop.
- **Pedidos (`apps/web/src/app/(dashboard)/pedidos/page.tsx`):**
  - Alivianadas las tarjetas de pedidos: fila 1 con `#Pedido` + Cliente + tiempo, fila 2 con 1 solo badge de estado principal + metadatos discretos de ruta/hoja/pago en texto limpio, y botón `Facturar ARCA` visible solo cuando el pedido ya está cobrado.
- **Archivos:** `apps/web/src/components/routes/RouteLogisticsModal.tsx`, `apps/web/src/app/(dashboard)/pedidos/page.tsx`, `CHANGELOG.md`.

## 2026-12-31

### `style(billing): centrar texto del botón Herramientas manteniendo la flecha a la derecha` (16:05) — Alineación óptica del botón Herramientas
- **Facturación (`apps/web/src/app/(dashboard)/billing/page.tsx`):** centrado el texto `Herramientas` dentro del botón (`justify-center px-8`) manteniendo la flecha `ChevronDown` fijada a la derecha (`absolute right-3`).
- **Archivos:** `apps/web/src/app/(dashboard)/billing/page.tsx`, `CHANGELOG.md`.

### `style(deposito): quitar columna "Pedidos" de la impresión A4 de Hoja de No Pesables` (15:56) — Tabla A4 más limpia (`OK | Producto | Cantidad`)
- **Depósito y Pedidos (`apps/web/src/components/routes/RouteLogisticsModal.tsx`, `apps/web/src/app/(dashboard)/pedidos/page.tsx`):** eliminada la columna `Pedidos` en la impresión A4 de **Hoja de No Pesables** (tanto real como ejemplo), dejando solo `OK | Producto | Cantidad`.
- **Archivos:** `apps/web/src/components/routes/RouteLogisticsModal.tsx`, `apps/web/src/app/(dashboard)/pedidos/page.tsx`, `CHANGELOG.md`.

### `feat(proveedores,pwa): bloquear zoom en web/webapp, historial de ventas y confirmación interna en Portal de Proveedores + botón Regenerar link` (15:58) — Portal de Proveedores interactivo y PWA sin zoom accidental
- **Bloqueo de zoom (`apps/web/src/app/layout.tsx`, `apps/web/src/app/globals.css`):** configurado `maximumScale: 1, userScalable: false` en `viewport` y `touch-action: manipulation` en `html, body`.
- **Portal de Proveedores (`packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20261231155500_purchase_supplier_confirmed_at/migration.sql`, `apps/api/src/routes/suppliers.routes.ts`, `apps/web/src/app/proveedor/[token]/page.tsx`):**
  - Nueva pestaña **Historial de ventas** en el link público del proveedor mostrando todas las ventas que le hizo al negocio en el período (fecha, ítems, total, estado de pago).
  - Botón **Confirmar / Confirmada** (`POST /api/suppliers/public/:token/purchases/:purchaseId/confirm`) para control interno exclusivo del proveedor (persiste en `purchases.supplierConfirmedAt` sin alterar nada en el panel de Proveedores/Compras).
- **Regenerar link (`apps/web/src/app/(dashboard)/proveedores/page.tsx`):** nuevo botón **"Regenerar link"** con confirmación junto a *Copiar Portal* que rota el token (`rotateToken: true`), invalida el link anterior y copia el nuevo al portapapeles.
- **Archivos:** `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20261231155500_purchase_supplier_confirmed_at/migration.sql`, `apps/api/src/routes/suppliers.routes.ts`, `apps/web/src/app/proveedor/[token]/page.tsx`, `apps/web/src/app/(dashboard)/proveedores/page.tsx`, `apps/web/src/app/layout.tsx`, `apps/web/src/app/globals.css`, `CHANGELOG.md`.

### `feat(billing,pedidos): centralizar emisión en Facturación ARCA, bloqueo anti-duplicado y flujo Facturando... -> Ver factura` (15:30) — Emisión fiscal única y segura
- **Pedidos (`apps/web/src/app/(dashboard)/pedidos/page.tsx`):** el botón en cada pedido ahora es un acceso directo **"Facturar en ARCA"** hacia `/billing?saleId=...` (deshabilitado hasta cobrar el pedido), evitando emitir comprobantes fiscales fuera del módulo de Facturación.
- **Facturación ARCA (`apps/web/src/app/(dashboard)/billing/page.tsx`):**
  - Bloqueo estricto anti-duplicado en frontend (además del `409` en backend): una venta que ya posee CAE no vuelve a ofrecer emisión de Factura ARCA.
  - Estado explícito **`Facturando...`** (con spinner y botones bloqueados en fila y modal) mientras ARCA procesa, pasando automáticamente al botón directo **`Ver factura`** apenas se obtiene el CAE.
- **Archivos:** `apps/web/src/app/(dashboard)/pedidos/page.tsx`, `apps/web/src/app/(dashboard)/billing/page.tsx`, `CHANGELOG.md`.

### `feat(pedidos): agregar Hoja de Pesables y Hoja de No Pesables de ejemplo (A4) en el desplegable de tamaño de hoja` (15:23) — Vista previa A4 de las 3 hojas sin crear pedidos
- **Pedidos (`apps/web/src/app/(dashboard)/pedidos/page.tsx`):** sumados los botones **"Hoja de Pesables (ejemplo)"** y **"Hoja de No Pesables (ejemplo)"** junto a **"Hoja de Ruta (ejemplo)"** bajo la sección *Modelos A4 de ejemplo* en el desplegable de tamaño de hoja.
- **Archivos:** `apps/web/src/app/(dashboard)/pedidos/page.tsx`, `CHANGELOG.md`.

### `fix(ui,pdf): proforma PDF centrada sin cortes, pestañas Pedidos con MarqueeText, botones centrados en Pedidos/Proveedores y acceso a Listas de Precios en Clientes` (15:20) — Pulido visual mobile y PDF
- **Proforma PDF (`apps/web/src/lib/ticket-printer.ts`):** agregado `pushCenteredWrapped` en `buildInvoicePdfBlob` para envolver y centrar automáticamente títulos/subtítulos largos al ancho real del papel (`58mm`/`80mm`/`A4`) sin cortarse, y corregido el pie de Proforma (`Documento no valido como factura` en lugar de `Comprobante Autorizado ARCA / AFIP`).
- **Pedidos (`apps/web/src/app/(dashboard)/pedidos/page.tsx`):** agregado `min-w-0 overflow-hidden` + `MarqueeText` en las 3 pestañas (`Pendientes`, `Pendientes de cobro`, `Finalizados`) para evitar desbordes y centrados los botones del header en mobile.
- **Proveedores (`apps/web/src/app/(dashboard)/proveedores/page.tsx`):** centrados (`justify-center`) los botones de acción en mobile en cada tarjeta de proveedor.
- **Clientes (`apps/web/src/app/(dashboard)/clientes/page.tsx`):** agregado enlace directo **"Ver listas de precios →"** debajo del aviso de clientes sin lista de precios asignada (navegando directo a Inventario → Lista de Precios).
- **Archivos:** `apps/web/src/lib/ticket-printer.ts`, `apps/web/src/app/(dashboard)/pedidos/page.tsx`, `apps/web/src/app/(dashboard)/proveedores/page.tsx`, `apps/web/src/app/(dashboard)/clientes/page.tsx`, `CHANGELOG.md`.

### `style(deposito): vista compacta estilo hoja A4 completable en Pesables y No Pesables (impresión siempre A4)` (14:30) — Planilla A4 compacta en Depósito
- **Hojas de Depósito (`apps/web/src/components/routes/RouteLogisticsModal.tsx`):**
  - Rediseñadas **Pesables** y **No Pesables** como planillas compactas centradas estilo **hoja A4 completable** (letra más chica, renglones finos con columnas `Producto / Sector`, `Solicitado` y `Peso real` / `OK` + `Cant.`, conservando `+ Sumar` pieza por pieza y `Guardar` en línea).
  - Reforzado el formato **A4** en los encabezados e impresión de Pesables, No Pesables y Hoja de Ruta (`Imprimir A4`), independiente de la configuración de tickets (`80mm`/`58mm`).
- **Archivos:** `apps/web/src/components/routes/RouteLogisticsModal.tsx`, `CHANGELOG.md`.

### `fix(pedidos): usar unidad (u) en lugar de cj/pack en la Hoja de Ruta de ejemplo` (14:02) — Unidades consistentes en el modelo de ejemplo
- **Pedidos (`apps/web/src/app/(dashboard)/pedidos/page.tsx`):** corregidas las unidades de ejemplo en la Hoja de Ruta de muestra (`1 cj` y `2 pack` → `1 u` y `2 u`).
- **Archivos:** `apps/web/src/app/(dashboard)/pedidos/page.tsx`, `CHANGELOG.md`.

### `feat(pedidos): mostrar precio /kg y total "A definir al pesar" en piezas sin pesar + Hoja de Ruta de ejemplo en desplegable de hoja` (13:38) — Montos claros antes de pesar y modelo de Hoja de Ruta
- **Pedidos (`apps/web/src/app/(dashboard)/pedidos/page.tsx`):**
  - Para piezas pesables todavía sin pesar en Depósito, cada ítem muestra **`X pz <Producto> · $ precio/kg (sin pesar)`** (el precio `/kg` de la lista del cliente, sin multiplicarlo por piezas) y el total muestra **`A definir al pesar`** (o **`Total estimado`** con no pesables + `+ pesables`), bloqueando **Cobrar** y **Prefactura / ARCA** hasta cargar el peso real.
  - Agregado el botón **"Hoja de Ruta (ejemplo)"** al final del menú desplegable de tamaño de hoja (`80mm 2x`), que abre una vista previa/PDF modelo completa con 4 pedidos, varios productos pesables y no pesables, saldos de Cta. Cte. y casilleros de cobranza manual.
- **Archivos:** `apps/web/src/app/(dashboard)/pedidos/page.tsx`, `CHANGELOG.md`.

### `style(deposito,pedidos): rediseñar bloque de pedidos en cola centrado ("Generar hoja") y dar peso visual primario al botón Depósito` (13:27) — Jerarquía visual clara en Depósito y Pedidos
- **Hojas de Depósito (`apps/web/src/components/routes/RouteLogisticsModal.tsx`):** simplificado y centrado el bloque superior de pedidos en cola por ruta (sin ícono de estrellas), destacando en grande **`X pedido(s) en cola`** + nombre de la ruta y el botón sólido **`Generar hoja`**.
- **Pedidos (`apps/web/src/app/(dashboard)/pedidos/page.tsx`):** promovido el botón **Depósito** a botón primario sólido (`bg-gold text-navy font-extrabold shadow-sm`, ancho completo en mobile) con badge numérico de pedidos en cola pendientes de hoja.
- **Archivos:** `apps/web/src/components/routes/RouteLogisticsModal.tsx`, `apps/web/src/app/(dashboard)/pedidos/page.tsx`, `CHANGELOG.md`.

### `feat(clientes): Ver más / Ver todos en una sola lista, recordar última lista de precios y asignación masiva a clientes sin lista` (13:22) — Alta y gestión ágil de clientes
- **API Clientes (`apps/api/src/routes/clients.routes.ts`):**
  - Ampliado el límite de `GET /api/clients` de `50` a `500` y agregado `unassignedPriceListCount` en la respuesta.
  - Nuevo endpoint `POST /api/clients/bulk-assign-price-list` (solo Admin) para asignar una lista de precios habitual a todos los clientes activos que aún no tienen lista asignada.
- **Clientes y Modal de Alta (`apps/web/src/app/(dashboard)/clientes/page.tsx`, `apps/web/src/components/clients/ClientFormModal.tsx`):**
  - Reemplazada la paginación `< >` por `Mostrando X de Y clientes` con botones **Ver más** y **Ver todos** en la misma vista.
  - Recordado automático en `localStorage` de la última Lista de Precios habitual elegida al crear clientes.
  - Barra rápida en Clientes para asignar en 1 clic una lista de precios a todos los clientes que todavía no tienen una asignada.
- **Archivos:** `apps/api/src/routes/clients.routes.ts`, `apps/web/src/app/(dashboard)/clientes/page.tsx`, `apps/web/src/components/clients/ClientFormModal.tsx`, `CHANGELOG.md`.

### `chore(db): migración para eliminar ventas en $0 sin CAE y sus intentos fallidos en cola ARCA` (13:05) — Limpieza definitiva de ventas $0 previas
- **Migración SQL (`packages/database/prisma/migrations/20261231130500_cleanup_zero_total_sales/migration.sql`):** elimina automáticamente al desplegar todas las ventas en `$0` sin CAE (`sales.total <= 0 AND cae IS NULL`), junto con sus registros relacionados en `billing_queue_items`, `sale_documents`, `sale_payments`, `sale_items` y pedidos `$0` asociados.
- **Archivos:** `packages/database/prisma/migrations/20261231130500_cleanup_zero_total_sales/migration.sql`, `CHANGELOG.md`.

### `fix(ui): detectar desbordes leves (> 0.5px) y carga de fuentes en MarqueeText` (12:57) — Desplazamiento suave también cuando se corta por pocos píxeles
- **MarqueeText (`apps/web/src/components/ui/MarqueeText.tsx`):** bajado el umbral de activación de `> 3px` a `> 0.5px` comparando `getBoundingClientRect()` y `scrollWidth`, observando también `inner` y `document.fonts.ready` para que textos apenas cortados (como *"Todos los proveedores"*) se desplacen lateralmente de forma fluida.
- **Archivos:** `apps/web/src/components/ui/MarqueeText.tsx`, `CHANGELOG.md`.

### `fix(billing,inventario): banner ARCA con MarqueeText + ID de pedido/venta, bloqueo de facturación en $0 y unidad Pieza única` (12:55) — Anti-errores ARCA y UI mobile prolija
- **Alerta ARCA (`apps/api/src/services/health-alerts.service.ts`, `apps/web/src/components/layout/OperationalHealthBanner.tsx`):** el banner superior ahora incluye el `#Pedido` / `#Venta` afectado y el motivo real del fallo ARCA, y usa `MarqueeText` para desplazarse suavemente en mobile sin cortarse en `...`.
- **Bloqueo de facturación en `$0` (`apps/api/src/routes/billing.routes.ts`, `apps/web/src/app/(dashboard)/billing/page.tsx`):** impide emitir Factura ARCA o Factura Interna sobre ventas con `total <= 0` (backend `400` + opción deshabilitada en frontend) y ajusta las pestañas mobile de Facturación para que no se corte `Config.`.
- **Inventario (`apps/web/src/components/inventory/ProductFormModal.tsx`):** eliminada la opción duplicada `Pieza (pz)` del selector de unidad, dejando una única opción **`Pieza`**.
- **Archivos:** `apps/api/src/services/health-alerts.service.ts`, `apps/web/src/components/layout/OperationalHealthBanner.tsx`, `apps/api/src/routes/billing.routes.ts`, `apps/web/src/app/(dashboard)/billing/page.tsx`, `apps/web/src/components/inventory/ProductFormModal.tsx`, `CHANGELOG.md`.

### `feat(deposito,pedidos,inventario): venta directa por piezas pesables con sumador pieza por pieza en Hoja de Pesables y sin peso aproximado` (12:15) — Flujo real de piezas pesables
- **Inventario (`apps/web/src/components/inventory/ProductFormModal.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/api/src/routes/products.routes.ts`):** renombrada la opción a **"Pieza pesable (precio /kg)"** y eliminado el campo/validación de peso aproximado por pieza (el stock se descuenta siempre en piezas exactas).
- **Nuevo Pedido (`apps/web/src/components/clients/ClientQuickOrderModal.tsx`):** eliminado el selector `Piezas | Kg` (siempre se pide en piezas) y el bloqueo de peso aproximado; se mantiene el bloqueo y acceso directo a Lista de Precios cuando el precio `/kg` es `$0`.
- **Hoja de Pesables (`apps/web/src/components/routes/RouteLogisticsModal.tsx`):** muestra `Solic.: X piezas` y permite cargar el peso total directo (todas juntas) o ir sumando pieza por pieza con el botón **`+ Sumar`** (mostrando chips `P1`, `P2`, ... y el total acumulado antes de guardar).
- **Archivos:** `apps/web/src/components/inventory/ProductFormModal.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/api/src/routes/products.routes.ts`, `apps/web/src/components/clients/ClientQuickOrderModal.tsx`, `apps/web/src/components/routes/RouteLogisticsModal.tsx`, `CHANGELOG.md`.

### `feat(pedidos,inventario): bloquear piezas pesables sin peso aprox. en Nuevo Pedido con acceso directo a Editar Producto` (02:30) — Guía directa al campo de peso aproximado
- **Nuevo Pedido (`apps/web/src/components/clients/ClientQuickOrderModal.tsx`):** bloquea agregar productos de tipo *Pieza pesable (`/kg`)* que no tengan cargado el peso aproximado por pieza y muestra el botón **"Cargá el peso aprox. por pieza"** (junto al de costo por kg si también falta el precio), conservando el borrador del pedido.
- **Inventario (`apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/components/inventory/ProductFormModal.tsx`):** al llegar con `?editProduct=<id>&focusField=estimatedPieceWeight` (y respaldo en `sessionStorage`), abre automáticamente el modal de **Editar Producto** enfocando y resaltando el campo **Peso aproximado por pieza (kg)**.
- **Archivos:** `apps/web/src/components/clients/ClientQuickOrderModal.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/components/inventory/ProductFormModal.tsx`, `CHANGELOG.md`.

### `feat(inventario,pedidos): peso aprox. por pieza obligatorio en piezas pesables y descuento exacto de stock en piezas al crear pedidos` (02:23) — Stock consistente en piezas pesables
- **Inventario (`apps/web/src/components/inventory/ProductFormModal.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/api/src/routes/products.routes.ts`):**
  - El campo **"Peso aproximado por pieza (kg) *"** ahora aparece visible y obligatorio (frontend + backend) siempre que un producto es de tipo **Pieza (se vende por kg)**.
- **Pedidos y Stock (`apps/api/src/routes/clients.routes.ts`, `apps/api/src/routes/menu.routes.ts`):**
  - Al crear un pedido (`POST /clients/:id/direct-order`), el stock se descuenta automáticamente en ese momento (`stockDeducted: true`): en **piezas exactas** si se pidió por piezas (`pz`), o en **`kg / pesoAproxPorPieza`** si se pidió por kilo (`kg`), guardando `stockDeductionQty` para reponer exactamente la misma cantidad si se cancela y evitando descontar kilos como si fueran piezas al cobrar.
- **Archivos:** `apps/web/src/components/inventory/ProductFormModal.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/api/src/routes/products.routes.ts`, `apps/api/src/routes/clients.routes.ts`, `apps/api/src/routes/menu.routes.ts`, `CHANGELOG.md`.

### `feat(pedidos): permitir al administrador eliminar pedidos finalizados/cancelados` (02:16) — Eliminación de pedidos finalizados desde Acciones
- **API (`apps/api/src/routes/menu.routes.ts`):** nuevo endpoint `DELETE /api/menu/orders/:id` (solo Admin) que elimina el pedido y sus paradas vinculadas en `delivery_route_stops`.
- **Pedidos (`apps/web/src/app/(dashboard)/pedidos/page.tsx`):** nueva opción **"Eliminar pedido"** dentro del menú **Acciones** en pedidos entregados/finalizados o cancelados con diálogo de confirmación.
- **Archivos:** `apps/api/src/routes/menu.routes.ts`, `apps/web/src/app/(dashboard)/pedidos/page.tsx`, `CHANGELOG.md`.

### `fix(pedidos): corregir cobro / envío a Cuenta Corriente con pesos decimales o stock insuficiente y quitar leyenda "Solo Administrador"` (02:13) — Cobro de pedidos sin errores
- **API Pedidos (`apps/api/src/routes/menu.routes.ts` — `POST /orders/:id/collect`):**
  - Corrige la creación de `SaleItem` guardando `quantity` entero y `weightQuantity` decimal para productos pesados (ej. `2.9 kg`), valida que los `productId` existan en BD y pasa `allowNegativeForOffline: true` a `deductProductStockTx` para que el cobro/envío a Cuenta Corriente de un pedido ya entregado nunca se trabe por stock insuficiente.
- **Modal de Cobro (`apps/web/src/components/routes/RouteCollectModal.tsx`):** eliminada la leyenda `· Solo Administrador` del subtítulo.
- **Archivos:** `apps/api/src/routes/menu.routes.ts`, `apps/web/src/components/routes/RouteCollectModal.tsx`, `CHANGELOG.md`.

### `fix(inventario): garantizar apertura directa en pestaña Lista de Precios al navegar desde Nuevo Pedido` (02:06) — Navegación confiable a Lista de Precios
- **Inventario y Nuevo Pedido (`apps/web/src/components/clients/ClientQuickOrderModal.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`):** guarda el intent de navegación en `sessionStorage` además de la URL (`?tab=price-lists&focusProduct=...`) y habilita también `FRANCHISE_ADMIN` en `isAdmin` para que siempre abra directamente la pestaña **Lista de Precios** y enfoque el producto.
- **Archivos:** `apps/web/src/components/clients/ClientQuickOrderModal.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `CHANGELOG.md`.

### `feat(pedidos,inventario): bloquear productos sin precio en Nuevo Pedido con acceso directo a Lista de Precios` (01:55) — Guía directa para cargar costo por kg y lista de precios
- **Nuevo Pedido (`apps/web/src/components/clients/ClientQuickOrderModal.tsx`):** los productos con precio `$0` ya no se pueden agregar al carrito y muestran un botón directo **"Cargá su costo por kg"** (o **"Cargá su precio"**) que redirige a Lista de Precios conservando el borrador del pedido. Para empleados muestra un aviso no interactivo.
- **Lista de Precios (`apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/components/inventory/PriceListsSheetView.tsx`):** soporta `?tab=price-lists&focusProduct=<id>`, hace scroll centrado al producto, activa automáticamente el campo de costo/precio por kg con foco y muestra un banner guía indicando también cargar/crear una lista de precios.
- **Archivos:** `apps/web/src/components/clients/ClientQuickOrderModal.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/components/inventory/PriceListsSheetView.tsx`, `CHANGELOG.md`.

### `fix(pedidos): numeración correlativa única por comercio (sin reiniciar a #1 cada día) y renumeración de duplicados` (01:35) — Fin de números de pedido repetidos
- **API (`apps/api/src/routes/clients.routes.ts`, `apps/api/src/routes/menu.routes.ts`, `apps/api/src/routes/routes.routes.ts`, `apps/api/src/routes/sales.routes.ts`):** eliminado el reinicio diario (`startOfDay` / `today`) al calcular `orderNumber`, de modo que cada pedido nuevo recibe siempre un número correlativo único por comercio (`#1`, `#2`, `#3`...) sin repetirse entre días distintos.
- **Migración SQL (`packages/database/prisma/migrations/20261231013500_unique_correlative_order_numbers/migration.sql`):** renumera cronológicamente los pedidos de comercios que tenían números duplicados.
- **Archivos:** `apps/api/src/routes/clients.routes.ts`, `apps/api/src/routes/menu.routes.ts`, `apps/api/src/routes/routes.routes.ts`, `apps/api/src/routes/sales.routes.ts`, `packages/database/prisma/migrations/20261231013500_unique_correlative_order_numbers/migration.sql`, `CHANGELOG.md`.

### `fix(pedidos): impedir cargar pedidos con monto $0 y limpiar pedidos $0 existentes` (01:07) — Bloqueo de pedidos en $0 y limpieza en BD
- **API y Frontend (`apps/api/src/routes/clients.routes.ts`, `apps/web/src/components/clients/ClientQuickOrderModal.tsx`):** impide crear o guardar pedidos con `total <= 0`, deshabilitando el botón con aviso claro cuando el total es `$0` y validando también en backend (`400`).
- **Migración SQL (`packages/database/prisma/migrations/20261231011000_cleanup_zero_total_orders/migration.sql`):** elimina automáticamente al desplegar los pedidos existentes con `total <= 0` sin venta asociada (`saleId IS NULL`) y sus paradas vinculadas.
- **Archivos:** `packages/database/prisma/migrations/20261231011000_cleanup_zero_total_orders/migration.sql`, `apps/api/src/routes/clients.routes.ts`, `apps/web/src/components/clients/ClientQuickOrderModal.tsx`, `CHANGELOG.md`.

### `fix(clients): corregir error 500 en filtro por ruta/zona (Client no tiene relación deliveryRouteStops)` (00:56) — Filtro por zona operativo al 100%
- **API Clientes (`apps/api/src/routes/clients.routes.ts`):** `where.deliveryRouteStops` sobre `prisma.client` causaba error 500 en tiempo de ejecución porque `DeliveryRouteStop` referencia `clientId` sin relación en `Client`. Ahora consulta los `clientId` en `deliveryRouteStop` y filtra `Client` por `id: { in / notIn }` combinado con la etiqueta `Ruta: <nombre>`.
- **Archivos:** `apps/api/src/routes/clients.routes.ts`, `CHANGELOG.md`.

### `feat(clientes): filtro de zonas/rutas en mobile como chips de selección rápida` (00:40) — Selección en 1 toque en celular
- **Clientes (`apps/web/src/app/(dashboard)/clientes/page.tsx`):** en mobile (`< sm`), el filtro por ruta/zona ahora se muestra como chips horizontales scrolleables de selección rápida (`Todas`, `Sin ruta` y cada zona) en lugar de desplegable; en desktop se mantiene `CustomSelect`.
- **Archivos:** `apps/web/src/app/(dashboard)/clientes/page.tsx`, `CHANGELOG.md`.

### `feat(deposito,rutas,pedidos,clientes): Lotes numerados de Hojas de Depósito, roles por ruta, vista simplificada para empleados, hoja de ruta imprimible/adjuntable y fix filtro de zonas` (00:35) — Flujo completo por lotes sin mezclar pedidos
- **Base de datos y migración (`packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20261231003000_deposit_batches_and_route_roles/migration.sql`):**
  - Nuevo modelo `DepositBatch` (`batchNumber` correlativo `#1`, `#2`..., estado `OPEN` | `DISPATCHED` | `CLOSED`, y archivo adjunto opcional `completedSheetUrl` / `completedSheetName` / `completedSheetMime`).
  - Nuevos campos `depositUserIds` y `depositUserNames` en `DeliveryRoute` para asignar **Repartidor** (1) y **Depósito** (1 o más) por ruta/zona.
  - Nuevos campos `depositBatchId` y `driverCollectionReport` (informe no definitivo de cobranza) en `MenuOrder`.
- **API de Depósito y Pedidos (`apps/api/src/routes/routes.routes.ts`, `apps/api/src/routes/menu.routes.ts`):**
  - Nuevos endpoints: `GET /api/routes/deposit-batches` (filtrado por rol en cada ruta + cola de pedidos nuevos sin hoja para Admin), `POST /api/routes/:id/deposit-batches` (**Generar hoja de depósito** sin mezclar pedidos viejos con nuevos), `POST /api/routes/deposit-batches/:batchId/close`, `GET/POST/DELETE /api/routes/deposit-batches/:batchId/completed-sheet` y `PATCH /api/routes/deposit-batches/:batchId/orders/:orderId/driver-report`.
  - Al confirmar Verificación, la hoja pasa automáticamente a `DISPATCHED` (desaparece para Depósito y se habilita Hoja de Ruta para el Repartidor); al entregarse y cobrarse todos sus pedidos, se cierra automáticamente en `CLOSED`.
- **UI de Rutas, Depósito y Pedidos (`apps/web/src/components/routes/RouteLogisticsModal.tsx`, `apps/web/src/app/(dashboard)/pedidos/page.tsx`, `apps/web/src/components/routes/RouteCollectModal.tsx`, `apps/web/src/app/(dashboard)/rutas/page.tsx`, `apps/web/src/components/routes/CreateRouteModal.tsx`):**
  - Selector de **Repartidor** y **Depósito** al crear/editar rutas.
  - Vista simplificada y responsive en `/pedidos` para Empleados: muestra directamente las hojas activas centradas en pantalla para intercambiar entre grupos de hojas según su rol.
  - Hoja de Ruta con PDF descargable/imprimible preparado para completar a mano en papel, informe digital opcional de cobranza por pedido (que precarga el modal **Cobrar** del Admin en `/pedidos`) y botón opcional **Subir hoja completada** (foto/PDF) visible desde Hoja de Ruta y Pedidos.
- **Fix filtro por zonas/rutas en Clientes (`apps/api/src/routes/clients.routes.ts`, `apps/web/src/app/(dashboard)/clientes/page.tsx`):**
  - Filtra consistentemente tanto por `deliveryRouteStops` como por etiqueta `Ruta: <nombre>` (sin colisionar con el buscador `search`) y refresca con `x-no-cache: 1`.
- **Archivos:** `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20261231003000_deposit_batches_and_route_roles/migration.sql`, `apps/api/src/routes/routes.routes.ts`, `apps/api/src/routes/menu.routes.ts`, `apps/api/src/routes/clients.routes.ts`, `apps/web/src/components/routes/RouteLogisticsModal.tsx`, `apps/web/src/components/routes/RouteCollectModal.tsx`, `apps/web/src/components/routes/CreateRouteModal.tsx`, `apps/web/src/app/(dashboard)/pedidos/page.tsx`, `apps/web/src/app/(dashboard)/rutas/page.tsx`, `apps/web/src/app/(dashboard)/clientes/page.tsx`, `CHANGELOG.md`.

## 2026-12-30

### `feat(pedidos,deposito): Modificar Pedido abre el modal completo precargado y Pesables arranca vacío para piezas` (23:25) — Edición completa de pedidos y peso real limpio en Pesables
- **Modificar Pedido (`apps/web/src/components/clients/ClientQuickOrderModal.tsx`, `apps/web/src/app/(dashboard)/pedidos/page.tsx`):** al tocar *Modificar pedido* ahora se abre el modal completo de **Nuevo Pedido** precargado con los productos y observaciones del pedido (permitiendo agregar/quitar productos, cambiar cantidades/unidades y guardar con `PATCH /menu/orders/:id`), reemplazando el minicuadro anterior.
- **Hoja de Pesables (`apps/web/src/components/routes/RouteLogisticsModal.tsx`):** los productos pesables sin pesar ahora arrancan con el campo de peso **vacío** (sin pre-llenar la cantidad de piezas como si fueran kg) y con etiqueta explícita `Solic.: X piezas (cargar peso total en kg)`.
- **Archivos:** `apps/web/src/components/routes/RouteLogisticsModal.tsx`, `apps/web/src/components/clients/ClientQuickOrderModal.tsx`, `apps/web/src/app/(dashboard)/pedidos/page.tsx`, `CHANGELOG.md`.

### `feat(deposito): 5 pestañas en Depósito (Pesables/No Pesables planos, Verificación Admin con Solicitado+Pesado y Hoja de Ruta)` (23:06) — Nuevo flujo simplificado de Depósito
- **Hojas de Depósito (`apps/web/src/components/routes/RouteLogisticsModal.tsx`):**
  - **Pesables** y **No Pesables** simplificados a listas planas sin agrupar por pedido ni botones de confirmación intermedios.
  - Nueva pestaña **Verificación** (se desbloquea al completar Pesables y No Pesables), donde el Administrador revisa cada pedido viendo **Solicitado** y **Pesado** en artículos pesables (más empleado/hora) y confirma todo de una sola vez (**Confirmar Verificación**), desbloqueando la **Hoja de Ruta**.
- **Archivos:** `apps/web/src/components/routes/RouteLogisticsModal.tsx`, `CHANGELOG.md`.

### `fix(deposito): impedir confirmar/tildar en Hoja de Ruta artículos pesables sin peso real` (22:53) — Bloqueo de ítems "Sin pesar"
- **Hojas de Depósito (`apps/web/src/components/routes/RouteLogisticsModal.tsx`):** deshabilitado el tilde individual (`toggleItemChecked`) y el tilde completo de pedido (`toggleOrderChecked`) en la **Hoja de Ruta** cuando un producto pesable todavía no tiene cargado su peso real (`Sin pesar`).
- **Archivos:** `apps/web/src/components/routes/RouteLogisticsModal.tsx`, `CHANGELOG.md`.

### `39d7108` (22:51) — Agregar línea de troquelado (`✂`) entre etiquetas de bandeja/caja en Depósito
- **Hojas de Depósito (`apps/web/src/components/routes/RouteLogisticsModal.tsx`):** agregada línea punteada de troquelado (`✂ - - - - - ✂`) con margen entre etiquetas en `handlePrintBoxLabels` para facilitar el corte manual.
- **Archivos:** `apps/web/src/components/routes/RouteLogisticsModal.tsx`, `CHANGELOG.md`.

### `fix(pedidos,rutas): stock en pz al pedir por kg, unidad + ruta en Pedidos y Depósito solo con rutas pendientes` (22:40) — Pulido operativo en Pedidos, Nuevo Pedido y Hojas de Depósito
- **Nuevo Pedido (`apps/web/src/components/clients/ClientQuickOrderModal.tsx`):** en productos *Pieza pesable (/kg)*, el stock mostrado ahora permanece siempre en `pz` (`Stock: X pz · se vende /kg`) aunque se seleccione pedir en `Kg`.
- **Pedidos (`apps/web/src/app/(dashboard)/pedidos/page.tsx`):**
  - Agregado badge con el nombre de la **Ruta** en cada pedido vinculado a una ruta.
  - Mostrada la **unidad de medida** (`pz`, `kg`, `u`, + peso real si fue pesado) en cada chip de producto, con `flex-wrap max-w-full break-words` para envolver prolijamente en varios renglones cuando hay muchos ítems.
  - El botón **Depósito** y el selector de rutas dentro de **Hojas de Depósito** ahora muestran únicamente las **rutas que tienen pedidos pendientes**.
- **Archivos:** `apps/web/src/components/clients/ClientQuickOrderModal.tsx`, `apps/web/src/app/(dashboard)/pedidos/page.tsx`, `CHANGELOG.md`.

### `feat(clientes,rutas): borrador automático con botón Limpiar en Nuevo Cliente y Nuevo Pedido` (22:22) — Persistencia local de borradores
- **Helper centralizado (`apps/web/src/lib/draft-storage.ts`):** guarda automáticamente en `localStorage` los borradores de nuevo cliente y de nuevo pedido por cliente/comercio, limpiándolos al guardar o al pulsar **Limpiar**.
- **Nuevo Cliente (`apps/web/src/components/clients/ClientFormModal.tsx` y `apps/web/src/app/(dashboard)/clientes/page.tsx`):** restaura el borrador al reabrir, muestra **"Borrador · Nuevo cliente"** + botón **Limpiar** dentro del modal y actualiza el botón principal a **Borrador cliente** cuando hay datos pendientes.
- **Nuevo Pedido (`apps/web/src/components/clients/ClientQuickOrderModal.tsx`, `apps/web/src/app/(dashboard)/clientes/page.tsx` y `apps/web/src/app/(dashboard)/rutas/page.tsx`):** restaura productos, cantidades y observaciones por cliente, cambia el título a **"Borrador · [Cliente]"** con botón **Limpiar**, y muestra **Borrador** en lugar de **+ Pedido** en Rutas y Clientes cuando existe un pedido a medias.
- **Archivos:** `apps/web/src/lib/draft-storage.ts`, `apps/web/src/components/clients/ClientFormModal.tsx`, `apps/web/src/components/clients/ClientQuickOrderModal.tsx`, `apps/web/src/app/(dashboard)/clientes/page.tsx`, `apps/web/src/app/(dashboard)/rutas/page.tsx`, `CHANGELOG.md`.

### `fix(rutas,clientes): quitar sufijo "(Plantilla)" y campo "Lista de precios sugerida" al crear rutas` (22:14) — Limpieza en selector y creación de rutas
- **Clientes (`apps/web/src/components/clients/ClientFormModal.tsx`):** eliminado el sufijo `(Plantilla)` en las opciones de rutas.
- **Rutas (`apps/web/src/app/(dashboard)/rutas/page.tsx`):** quitado el selector `Lista de precios sugerida (opcional)` del modal de crear/editar ruta.
- **Archivos:** `apps/web/src/components/clients/ClientFormModal.tsx`, `apps/web/src/app/(dashboard)/rutas/page.tsx`, `CHANGELOG.md`.

### `feat(billing): agregar opción "Probar Proforma" en Herramientas de Facturación ARCA` (22:08) — Muestra PDF de Proforma en tamaño exacto
- **Facturación ARCA (`apps/web/src/app/(dashboard)/billing/page.tsx`):** agregada la opción **"Probar Proforma"** dentro del menú **Herramientas**, generando un PDF de muestra en el tamaño de papel configurado (`58mm`, `80mm` o `A4`) sin validez fiscal.
- **Archivos:** `apps/web/src/app/(dashboard)/billing/page.tsx`, `CHANGELOG.md`.

### `fix(pedidos): quitar subtítulo técnico del modal Historial de Facturas y Proformas` (22:04) — Copy más limpio en modal de Documentos
- **Historial de Documentos (`apps/web/src/components/orders/OrderDocumentsHistoryModal.tsx`):** eliminado el subtítulo técnico sobre carpeta local y espacio en servidor.
- **Archivos:** `apps/web/src/components/orders/OrderDocumentsHistoryModal.tsx`, `CHANGELOG.md`.

### `feat(rutas,pedidos,billing): Rutas solo clientes, Pedidos con Pendientes de cobro + Cobrar, y Facturación ARCA en lote` (21:50) — Separación limpia Rutas vs Pedidos y emisión masiva ARCA
- **Rutas (`/rutas`, `apps/web/src/app/(dashboard)/rutas/page.tsx`):** simplificada para mostrar únicamente los **clientes asignados** a cada ruta (con acceso directo a `+ Pedido`, WhatsApp, quitar de ruta y acceso a **Depósito**), moviendo la gestión de entregas y cobros a **Pedidos**.
- **Pedidos (`/pedidos`, `apps/api/src/routes/menu.routes.ts`, `apps/web/src/app/(dashboard)/pedidos/page.tsx`, `apps/web/src/components/routes/RouteCollectModal.tsx`):**
  - Agregado el 2° filtro **Pendientes de cobro** (pedidos ya entregados sin cobro registrado), quedando 3 pestañas claras: **Pendientes**, **Pendientes de cobro** y **Finalizados** (solo cuando tiene **Entregado + Cobrado**).
  - Nuevo endpoint `POST /api/menu/orders/:id/collect` (solo Admin) y botón **Cobrar** directo en Pedidos con el modal unificado (*Pago completo*, *Pago parcial + Cta. Cte.* o *Cuenta Corriente* total).
- **Facturación ARCA en lote (`apps/web/src/app/(dashboard)/billing/page.tsx`):** agregadas casillas en ventas sin facturar, botón **"Seleccionar todos los sin facturar"** y modal **"Facturación ARCA en lote"** para completar/revisar los datos fiscales de cada venta y emitirlas todas juntas en secuencia.
- **Archivos:** `apps/api/src/routes/menu.routes.ts`, `apps/web/src/components/routes/RouteCollectModal.tsx`, `apps/web/src/app/(dashboard)/rutas/page.tsx`, `apps/web/src/app/(dashboard)/pedidos/page.tsx`, `apps/web/src/app/(dashboard)/billing/page.tsx`, `CHANGELOG.md`.

### `feat(rutas,billing): cobro en rutas exclusivo del Admin (completo/parcial/cta cte) y muestra PDF 80mm exacta` (20:15) — Control de cobro en rutas y comprobante de muestra PDF
- **Rutas de Reparto (`apps/api/src/routes/routes.routes.ts`, `apps/web/src/app/(dashboard)/rutas/page.tsx`, `apps/web/src/components/routes/RouteCollectModal.tsx`):**
  - Restringido el registro de cobros (`POST /api/routes/:id/stops/:stopId/collect` y botón `Cobrar` en UI) exclusivamente al **Administrador** (los repartidores ya no pueden marcar pagos).
  - Simplificado `RouteCollectModal` a 3 modalidades directas: **Pago completo** (medios habilitados sin Cta. Cte.), **Pago parcial** (monto entregado + medio habilitado y resto automático a Cta. Cte.) y **Cuenta Corriente** (total directo a Cta. Cte.).
- **Comprobante de muestra ARCA (`apps/web/src/app/(dashboard)/billing/page.tsx`):** la muestra ahora genera y abre directamente el **PDF real en el ancho exacto configurado (`58mm`, `80mm` o `A4`)** con `buildInvoicePdfBlob`, evitando que el cuadro de impresión de Chrome lo fuerce a A4.
- **Archivos:** `apps/api/src/routes/routes.routes.ts`, `apps/web/src/app/(dashboard)/rutas/page.tsx`, `apps/web/src/components/routes/RouteCollectModal.tsx`, `apps/web/src/app/(dashboard)/billing/page.tsx`, `CHANGELOG.md`.

### `feat(billing,pedidos): ID y cliente en Facturación ARCA, clic directo al pedido, adaptación RI/Monotributo y Vista previa antes de emitir` (19:46) — Facturación ARCA inteligente, trazable y con previsualización
- **API Facturación (`apps/api/src/routes/billing.routes.ts`):**
  - `GET /api/billing/sales` ahora incluye `linkedOrder` (`id`, `orderNumber`, `status`) por cada venta (100% retrocompatible con ventas antiguas/POS) y devuelve `afipMeta.taxCondition` del comercio.
  - `POST /api/billing/emit/:saleId` valida compatibilidad fiscal del emisor (Responsable Inscripto solo `AFIP_A`/`AFIP_B`; Monotributo/Exento solo `AFIP_C`).
- **Facturación ARCA (`apps/web/src/app/(dashboard)/billing/page.tsx`):**
  - En tabla desktop y tarjetas mobile se muestran siempre el **ID de venta** (`#...`), badge **`Pedido #N`** (si proviene de un pedido) y el **Cliente**. Al hacer clic en la fila/tarjeta (excluyendo *Emitir comprobante* y botones de documentos) navega directo al pedido (`/pedidos?orderId=...`) o al historial de ventas (`/ventas?saleId=...`).
  - El modal **Emitir Factura ARCA** adapta automáticamente tipos de comprobante y condiciones de IVA (RG 5616) según si el comercio es Responsable Inscripto (`Factura A/B`) o Monotributista (`Factura C`), evitando combinaciones que ARCA rechaza.
  - Agregado botón **"Vista previa antes de emitir"** que muestra una previsualización completa del comprobante sin enviarlo a ARCA, con botón **"Volver a editar datos"** para corregir y volver a previsualizar libremente.
- **Pedidos (`apps/web/src/app/(dashboard)/pedidos/page.tsx`):** lee `?orderId=` para abrir automáticamente la pestaña correcta (*Pendientes* o *Finalizados*), scrollear hasta el pedido y destacarlo; además filtra los botones de tipo de factura ARCA según la condición fiscal del comercio.
- **Archivos:** `apps/api/src/routes/billing.routes.ts`, `apps/web/src/app/(dashboard)/billing/page.tsx`, `apps/web/src/app/(dashboard)/pedidos/page.tsx`, `CHANGELOG.md`.

### `feat(pedidos): simplificar estados a Pendientes y Finalizados con botón Finalizar habilitado tras Hoja de Ruta` (19:35) — Vista de Pedidos sin pasos intermedios
- **Pedidos (`apps/web/src/app/(dashboard)/pedidos/page.tsx`):** simplificada la vista de comercio a solo **2 pestañas** (`Pendientes` y `Finalizados`), eliminando estados intermedios (`Armando`, `Listos`, `Nuevos`, etc.) y botones manuales intermedios. El **Administrador** cuenta con el botón **"Finalizar"**, que se habilita automáticamente una vez emitida/confirmada la Hoja de Ruta que incluye ese pedido (mostrando también el badge `Hoja de Ruta emitida`).
- **Tutoriales (`apps/web/src/context/TourContext.tsx`):** actualizado el tutorial de `/pedidos` para reflejar los dos estados (`Pendientes` y `Finalizados`).
- **Archivos:** `apps/web/src/app/(dashboard)/pedidos/page.tsx`, `apps/web/src/context/TourContext.tsx`, `CHANGELOG.md`.

### `fix(inventory,tours): carga fresca con reintento en Listas de Precios y actualización integral de tutoriales` (18:36) — Planilla confiable en Listas de Precios y guías `?` al día
- **Listas de Precios (`apps/web/src/components/inventory/PriceListsSheetView.tsx`):** la planilla ahora solicita datos frescos con `x-no-cache: 1` (evitando ver productos faltantes por caché RAM de 30 s tras crearlos), agrega 1 reintento automático silencioso ante microcortes y muestra una tarjeta de error con botón **"Reintentar"** en vez del mensaje engañoso *"Todavía no hay productos en Inventario"*.
- **Tutoriales del sitio (`apps/web/src/context/TourContext.tsx`):** actualizados el tour de bienvenida y todas las guías por módulo (`?`), sumando las guías nuevas de **Rutas y Hojas de Depósito** (`/rutas`) y **Tienda Online** (`/ecommerce`), y reflejando todas las funciones vigentes (piezas pesables `/kg`, planilla de listas de precios, confirmación de hojas solo Admin, historial por pedido, Prefactura/ARCA, impresión en lote, carpetas locales PC vs celular, decimales en iPhone y filtro de clientes por ruta).
- **Archivos:** `apps/web/src/components/inventory/PriceListsSheetView.tsx`, `apps/web/src/context/TourContext.tsx`, `CHANGELOG.md`.

### `feat(tienda,ecommerce): botón único destacado de guardado global y rediseño del modal de detalle de producto` (18:29) — UX unificada en configuración de Tienda Online y ficha pública
- **Configuración de Tienda Online (`apps/web/src/app/(dashboard)/ecommerce/page.tsx`):** unificados todos los cambios (Modo solo lectura, Lista de precios del sitio web, Envíos/Retiro y Diseño) bajo un único botón prominente **"Guardar configuración"** fijo al pie (`sticky bottom-3`), responsive a ancho completo en mobile, eliminando los botones separados por pestaña.
- **Ficha de producto en Tienda Online (`apps/web/src/app/tienda/[slug]/page.tsx`):** rediseñado el modal al hacer clic en un producto con imagen en contenedor limpio con respiro (`object-contain`, sin recortes), botón de cierre flotante consistente en mobile/desktop, jerarquía tipográfica clara (categoría pill, precio protagonista con `/kg` si es pesable, badge de disponibilidad y descripción solo si fue cargada).
- **Archivos:** `apps/web/src/app/(dashboard)/ecommerce/page.tsx`, `apps/web/src/app/tienda/[slug]/page.tsx`, `CHANGELOG.md`.

### `fix(deposito,tienda): quitar filtro temporal en Hojas de Depósito, quitar "~1 kg/pieza" por defecto y priorizar precio /kg de lista` (18:23) — Limpieza en Hojas de Depósito y precios pesables en Tienda
- **Hojas de Depósito (`apps/web/src/components/routes/RouteLogisticsModal.tsx`):** eliminado el filtro temporal (`Desde`, `Hasta`, `Hoy`, `Todo`) para mostrar directamente las hojas activas e historial por pedido de la ruta.
- **Productos pesables y Tienda Online (`apps/web/src/components/inventory/ProductFormModal.tsx`, `apps/web/src/app/tienda/[slug]/page.tsx`, `apps/api/src/routes/menu.routes.ts`):**
  - Eliminado el `estimatedPieceWeight: '1'` silencioso por defecto al elegir *Pieza pesable (/kg)* y quitado el texto `(~1 kg/pieza)` del cartelito en Tienda Online.
  - En `resolvePrimaryWebPrice`, para productos `sellByPieceVariableWeight` ahora se prioriza `override.price` cargado en la Lista de Precios web para evitar mostrar `$ 0` cuando el producto no tiene precio base propio.
- **Archivos:** `apps/web/src/components/routes/RouteLogisticsModal.tsx`, `apps/web/src/components/inventory/ProductFormModal.tsx`, `apps/web/src/app/tienda/[slug]/page.tsx`, `apps/api/src/routes/menu.routes.ts`, `CHANGELOG.md`.

### `fix(tienda): quitar badge "Catálogo informativo" del header en modo solo lectura` (18:13) — Header más limpio en Tienda Online
- **Tienda pública (`apps/web/src/app/tienda/[slug]/page.tsx`):** eliminado el chip `"Catálogo informativo"` del encabezado superior cuando la tienda está en modo solo lectura para mantener una cabecera limpia.
- **Archivos:** `apps/web/src/app/tienda/[slug]/page.tsx`, `CHANGELOG.md`.

### `fix(tienda): ocultar switch Tienda/Turnos si el plan no tiene Turnos activo` (18:12) — Verificación de `subscription.hasAppointments` en Tienda pública
- **API Tienda pública (`apps/api/src/routes/menu.routes.ts`):** `hasBooking` ahora exige también `tenant.subscription?.hasAppointments === true` (además de no estar en `disabledModules`), evitando que aparezca el switch `Tienda | Turnos` cuando el comercio no tiene habilitado el módulo de Turnos en su plan.
- **Archivos:** `apps/api/src/routes/menu.routes.ts`, `CHANGELOG.md`.

### `feat(tienda,rutas,pedidos,ui): decimales iOS, solo lectura, hojas de depósito con confirmación Admin, Prefactura/ARCA y sync local PC` (17:50) — Mejoras operativas integrales en Tienda Online, Clientes, Rutas y Pedidos
- **Tienda Online (`apps/web/src/app/tienda/[slug]/page.tsx`, `apps/api/src/routes/menu.routes.ts`, `apps/api/src/routes/auth.routes.ts`, `apps/web/src/app/(dashboard)/ecommerce/page.tsx`):**
  - Corregido el cartelito de peso variable en tarjetas (formato `±{marginG}g`, `Máximo a pagar` consistente sin doble aplicación de la lista web principal y texto negro legible en Modo Claro).
  - Arreglado el toggle **Modo solo lectura (Catálogo sin carrito)**: `canOrderOnline` ahora incluye `hasEcommerce` en planes personalizados, y `PATCH /auth/tenant` hace merge seguro de `deliveryConfig` aceptando `null` en campos opcionales sin pisar configuración fiscal.
- **Compatibilidad decimal iPhone/iOS (`apps/web/src/components/ui/DecimalInput.tsx` + 45 pantallas):**
  - Creado componente reutilizable `DecimalInput` (`type="text"` + `inputMode="decimal"`) y helper `parseDecimal` que acepta coma `,` y punto `.` nativamente en iOS/Android/PC y entrega el valor normalizado con `.`; migrados 107 inputs decimales en todo el sistema.
- **Clientes y Rutas (`apps/api/src/routes/clients.routes.ts`, `apps/web/src/app/(dashboard)/clientes/page.tsx`, `apps/web/src/app/(dashboard)/rutas/page.tsx`, `apps/web/src/components/clients/ClientQuickOrderModal.tsx`):**
  - Agregado filtro por **Ruta / Zona** (incluyendo *Sin ruta asignada*) en `GET /api/clients` y en Clientes con `CustomSelect` responsive.
  - Reemplazado el ícono de balanza por portapapeles (`ClipboardList`) con etiqueta siempre visible **"Depósito"** y contraste `bg-gold/15 border-gold/40 text-gold` en Rutas y Pedidos.
  - Al tocar un cliente en **Rutas** (en Pedidos o Historial) se abre directamente `ClientQuickOrderModal`; si el cliente ya tiene una ruta asignada se oculta el selector de ruta, se respeta su ruta en BD, se crea la parada vinculada automáticamente y se mejoró el campo de observaciones (`textarea`).
- **Hojas de Depósito con confirmación Admin, Historial por pedido y avance automático (`apps/api/src/routes/routes.routes.ts`, `apps/web/src/components/routes/RouteLogisticsModal.tsx`):**
  - Trazabilidad por empleado en cada campo (`PATCH /:id/orders/:orderId/weigh` y nuevo `PATCH /:id/orders/:orderId/prepare-items`) + avance automático de estado (`PENDING → PREPARING → READY`).
  - Nuevo `POST /api/routes/:id/confirm-sheet` exclusivo del Administrador para confirmar y cerrar **Hoja de Pesables** y **Hoja de No Pesables** (bloqueando ediciones posteriores); al confirmar ambas hojas aplicables de un pedido se desbloquea la **Hoja de Ruta**.
  - Nueva pestaña **Historial** agrupada por pedido cerrado permitiendo ver sus 3 hojas y qué empleado/Admin completó y confirmó cada paso.
- **Prefactura / Factura ARCA, impresión masiva y carpetas locales por dispositivo (`apps/api/src/routes/menu.routes.ts`, `apps/web/src/lib/ticket-printer.ts`, `apps/web/src/components/settings/TicketFolderHealthBanner.tsx`, `apps/web/src/components/orders/OrderDocumentsHistoryModal.tsx`, `apps/web/src/app/(dashboard)/pedidos/page.tsx`):**
  - En Pedidos, el Admin puede confirmar pedidos emitiendo **Prefactura / Proforma** (guardada en `proformas/`) o **Factura ARCA** (guardada en `facturas/`), e imprimir 1 o varios seleccionados juntos en lote.
  - Detección automática **PC vs Teléfono**: los móviles no muestran alertas de carpeta local y dejan los documentos en cola liviana (`GET /api/menu/orders/documents-sync`, 0 MB en servidor) para que al conectar desde la PC con carpeta habilitada se sincronicen solos en `facturas/` y `proformas/`, visibles desde el nuevo modal **Historial de Documentos**.
- **Archivos:** `apps/api/src/routes/auth.routes.ts`, `apps/api/src/routes/clients.routes.ts`, `apps/api/src/routes/menu.routes.ts`, `apps/api/src/routes/routes.routes.ts`, `apps/web/src/components/ui/DecimalInput.tsx`, `apps/web/src/components/orders/OrderDocumentsHistoryModal.tsx`, `apps/web/src/components/clients/ClientQuickOrderModal.tsx`, `apps/web/src/components/routes/RouteLogisticsModal.tsx`, `apps/web/src/components/settings/TicketFolderHealthBanner.tsx`, `apps/web/src/lib/ticket-printer.ts`, `apps/web/src/app/tienda/[slug]/page.tsx`, `apps/web/src/app/(dashboard)/ecommerce/page.tsx`, `apps/web/src/app/(dashboard)/clientes/page.tsx`, `apps/web/src/app/(dashboard)/rutas/page.tsx`, `apps/web/src/app/(dashboard)/pedidos/page.tsx` (+ 42 archivos migrados a `DecimalInput`), `CHANGELOG.md`.

### `fix(ui/mobile): pedidos header compacto y pestañas simétricas en Nueva Orden de Compra` (07:25) — Pulido visual mobile en Pedidos y Compras
- **Pedidos (`apps/web/src/app/(dashboard)/pedidos/page.tsx`):** el botón **Hojas de Depósito** ahora muestra solo el ícono `Scale` (`w-9 h-9`, `title`/`aria-label="Hojas de Depósito"`) y se removió el botón manual de actualizar (`RefreshCw`) de la cabecera para evitar el desfasaje horizontal en mobile.
- **Nueva Orden de Compra (`apps/web/src/app/(dashboard)/compras/page.tsx`):** barra de pestañas convertida a `grid grid-cols-3 gap-2 sm:flex sm:items-center sm:gap-6` con etiquetas cortas en mobile (`1. Datos`, `2. Productos (N)`, `3. Costos`) para lograr márgenes izquierdo y derecho idénticos sin recortar `3. Costos`.
- **Archivos:** `apps/web/src/app/(dashboard)/pedidos/page.tsx`, `apps/web/src/app/(dashboard)/compras/page.tsx`, `CHANGELOG.md`.

### `fix(tests): convertir Decimal a Number en aserciones de stock E2E` (01:22) — Corrección de suite CI (`test:integration`)
- **Tests E2E (`apps/api/src/__tests__/integration.e2e.test.ts`):** convertidas a `Number(...)` las 3 aserciones de `Product.stock` en `FLUJO-02` y `FLUJO-04`, ya que tras migrar `Product.stock` de `Float` a `Decimal(12,3)` Prisma devuelve instancias `Decimal` que fallaban contra `assert.equal(..., 3)` / `assert.equal(..., 2)`.
- **Archivos:** `apps/api/src/__tests__/integration.e2e.test.ts`, `CHANGELOG.md`.

### `fix(deploy): tablas reales en migración decimal stock y optimización Dockerfile.api` (01:18) — Corrección de fallo de arranque en Dokploy (`api` unhealthy)
- **Migración Prisma (`packages/database/prisma/migrations/20261230004000_stock_quantity_decimal/migration.sql`):** corregidos los nombres de tabla de `"Product"` / `"PurchaseItem"` a los nombres reales en PostgreSQL (`"products"` y `"purchase_items"`, definidos por `@@map`), que hacían fallar `prisma migrate deploy` con `relation "Product" does not exist` y dejaban el contenedor `api` en estado `unhealthy`.
- **Recuperación automática + build rápido (`Dockerfile.api`):**
  - Agregado `npx prisma migrate resolve --rolled-back 20261230004000_stock_quantity_decimal ... 2>/dev/null || true` antes de `prisma migrate deploy` para destrabar automáticamente la migración fallida en producción (`P3009`).
  - Reemplazado `chown -R node:node /app` (que tardaba ~9.5 min por copiar todo `node_modules` en una nueva capa Docker) por `--chown=node:node` en los `COPY` propios y `chown` únicamente sobre `/app/apps/api/whatsapp_sessions`.
- **Archivos:** `packages/database/prisma/migrations/20261230004000_stock_quantity_decimal/migration.sql`, `Dockerfile.api`, `CHANGELOG.md`.

### `security/fix(audit-v4)` (00:49) — Auditoría integral v4.1: blindaje pedidos/compras, SuperAdmin `HttpOnly`, stock `Decimal(12,3)`, `rawBody` HMAC, `Dockerfile.api` limpio y `npm audit fix` (0 críticas)
- **Integridad de dinero y stock (`apps/api/src/routes/menu.routes.ts`, `apps/api/src/routes/purchases.routes.ts`):**
  - `PATCH /api/menu/orders/:id` (`DB-04`): bloquea con `409 Conflict` la modificación de pedidos ya cobrados (`saleId != null`) o entregados (`DELIVERED`), preserva `deliveryFee` al recalcular `nextTotal` y sincroniza `DeliveryRouteStop.amountToCollect` dentro de `$transaction`.
  - `DELETE /api/purchases/:id` y `PATCH /api/purchases/:id` (`DB-05`): reclamo atómico `updateMany({ deletedAt: null })` dentro de `$transaction` para impedir doble reversión de stock ante requests concurrentes; validación explícita `400` de `productId` y lectura intra-transacción en `PATCH`.
- **Precisión de Stock en DB (`packages/database/prisma/schema.prisma`, migración `20261230004000_stock_quantity_decimal`, `apps/api/src/**`):**
  - (`DB-03`): migradas `Product.stock`, `Product.minStock`, `PurchaseItem.quantity` y `PurchaseItem.remainingQuantity` de `Float` a `Decimal(12, 3)` de forma no destructiva (`USING ROUND(...::numeric, 3)`), adaptando las lecturas numéricas en API.
- **Seguridad y Supply Chain (`apps/api/src/index.ts`, `apps/api/src/routes/ecommerce.routes.ts`, `apps/api/src/routes/platform.routes.ts`, `apps/web/src/middleware.ts`, `apps/web/src/context/PlatformAuthContext.tsx`, `package-lock.json`):**
  - (`SEC-07`): agregado `POST /api/platform/logout`, `middleware.ts` validando `sm_platform_session` y eliminada toda persistencia JS de `platform_token`.
  - (`SEC-08`): capturado `req.rawBody` (`Buffer`) en `express.json({ verify })` y usado en `verifyTiendanubeHmac`.
  - (`SEC-01`): `npm audit fix --legacy-peer-deps` bajó de 26 vulnerabilidades (1 crítica) a **0 críticas** (9 remanentes solo major/breaking).
- **Infraestructura y UX (`Dockerfile.api`, `apps/web/src/app/(dashboard)/rutas/page.tsx`):**
  - (`INF-01`): removido el workaround temporal `prisma migrate resolve --rolled-back` de `Dockerfile.api`.
  - (`UI-01`): centrado correctamente `MarqueeInput` (lupa y placeholder) en Rutas.
- **Documentación y verificación:** Actualizados `docs/AUDITORIA_ACTUAL.md` y `docs/ESTADO_PROYECTO.md`. Verificados en verde: `db:generate` (`0`), `npm test --workspace=apps/api` (`0`, 6/6), `tsc --noEmit` Web (`0`), `eslint src --quiet` (`0`) y `npm run build --workspace=apps/web` (`0`, 76/76 rutas).
- **Archivos:** `CHANGELOG.md`, `Dockerfile.api`, `package-lock.json`, `docs/AUDITORIA_ACTUAL.md`, `docs/ESTADO_PROYECTO.md`, `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20261230004000_stock_quantity_decimal/migration.sql`, `apps/api/src/index.ts`, `apps/api/src/lib/franchise-network.ts`, `apps/api/src/lib/menu-stock.ts`, `apps/api/src/lib/recipe-stock.ts`, `apps/api/src/routes/auto-purchases.routes.ts`, `apps/api/src/routes/ecommerce.routes.ts`, `apps/api/src/routes/franchise.routes.ts`, `apps/api/src/routes/menu.routes.ts`, `apps/api/src/routes/platform.routes.ts`, `apps/api/src/routes/products.routes.ts`, `apps/api/src/routes/purchases.routes.ts`, `apps/api/src/services/ecommerce-channels.service.ts`, `apps/web/src/middleware.ts`, `apps/web/src/context/PlatformAuthContext.tsx`, `apps/web/src/app/(dashboard)/rutas/page.tsx`.

### `fix(platform-tenant-hooks-order)` (00:14) — Fix `react-hooks/rules-of-hooks` en ficha de cliente SuperAdmin (`CI lint`)
- **SuperAdmin → Ficha de cliente (`apps/web/src/app/platform/tenants/[id]/page.tsx`):**
  - Movido `useMemo` de `liveCustomTotal` antes de los `return` tempranos (`if (loading)` / `if (error || !tenant)`) para cumplir `react-hooks/rules-of-hooks` y dejar `eslint src --quiet` y `tsc --noEmit` en 0 errores.
- **Archivos:** `CHANGELOG.md`, `apps/web/src/app/platform/tenants/[id]/page.tsx`.

## 2026-12-29

### `fix(route-sheet-responsive-and-order-hierarchy)` (23:54) — Hoja de Ruta responsive, acciones centradas y mayor peso visual en los pedidos
- **Hojas de Depósito → Hoja de Ruta (`apps/web/src/components/routes/RouteLogisticsModal.tsx`):**
  - Reordenado el filtro de fechas (`Desde` / `Hasta` en grilla 2 columnas en mobile para que no se corte el año, con `Hoy` y `Todo` centrados).
  - Compactada y centrada la barra superior de utilidades (`Imprimir PDF`, `Etiquetas` y contador de pedidos controlados en estilo sobrio) para que no compita visualmente con los pedidos.
  - Elevado el protagonismo visual de cada tarjeta de pedido: cabecera clara con `#Pedido`, nombre del cliente destacado y total grande a la derecha (`tabular-nums`), ítems con mayor legibilidad y pie discreto para `Historial trazable` y `Etiqueta`.
- **Archivos:** `CHANGELOG.md`, `apps/web/src/components/routes/RouteLogisticsModal.tsx`.

### `fix(routes-minimal-light-mode-ui)` (23:38) — Simplificación de Rutas de Reparto (un solo botón Nueva ruta, vista compacta y paleta sobria en Modo Claro)
- **Eliminación de botón duplicado y ruido visual (`apps/web/src/app/(dashboard)/rutas/page.tsx`):**
  - Se dejó un único botón **`+ Nueva ruta`** en el header (se quitó el duplicado `+ Agregar ruta` de la barra de pestañas).
  - Se simplificó el panel de la ruta activa: cabecera limpia con el nombre de la ruta (ej. `Posadas`) y acciones discretas, seguida directamente por las pestañas **`Pedidos (N)`** e **`Historial (N)`** con estilo minimalista de borde inferior y buscador compacto.
  - Se eliminaron las 4 tarjetas KPI grandes y los fondos/botones pastel de múltiples colores que recargaban el Modo Claro, manteniendo una paleta neutra y sobria coherente en ambos temas.
- **Archivos:** `CHANGELOG.md`, `apps/web/src/app/(dashboard)/rutas/page.tsx`.

### `fix(routes-users-endpoint-and-responsive-tabs)` (23:23) — Corrección 404 `/employees` → `/users` y rediseño responsive de Rutas con pestañas por ruta y KPIs
- **Corrección de error 404 en producción (`apps/web/src/app/(dashboard)/rutas/page.tsx`):**
  - Reemplazada la llamada `GET /employees` (inexistente en la API) por `GET /users` al cargar el catálogo de repartidores para administradores, eliminando el `404 (Not Found)` en consola al abrir Rutas de Reparto.
- **Rutas de Reparto: pestañas por cada ruta, mejor peso visual y 100% responsive (`apps/web/src/app/(dashboard)/rutas/page.tsx`, `apps/web/src/components/routes/CreateRouteModal.tsx`):**
  - Barra de pestañas dedicada (`role="tablist"`) con una pestaña por cada ruta agregada, `MarqueeText` para nombres largos sin cortes, badge de pendientes con color de estado y acceso rápido `+ Agregar ruta`.
  - Nueva jerarquía visual con cabecera de ruta diferenciada, tira de 4 KPIs operativos con `tabular-nums` (**A cobrar**, **Pendientes**, **Clientes**, **Entregadas**), tarjetas de cliente numeradas con total destacado y acciones adaptativas en mobile/desktop sin desbordes horizontales.
  - Ajustada opacidad `bg-gold/12` → `bg-gold/15` en `CreateRouteModal.tsx` para compatibilidad con Modo Claro.
- **Archivos:** `CHANGELOG.md`, `apps/web/src/app/(dashboard)/rutas/page.tsx`, `apps/web/src/components/routes/CreateRouteModal.tsx`.

### `feat(unified-module-bank-and-routes-history)` (22:47) — Banco único de módulos en todo SuperAdmin (con suma automática en Plan Pers.) y Rutas con edición, jerarquía visual e Historial de entregas
- **Banco único de módulos en todo SuperAdmin (`pricing-config.ts`, `plan-catalog.ts`, `platform/tenants/[id]/page.tsx`, `platform/tenants/page.tsx`, `platform/plans/page.tsx`):**
  - Eliminados los arrays hardcodeados duplicados (`ALL_MODULES`, `DYNAMIC_MODULE_FLAGS`, `BASE_MODULE_EXTRAS`); todas las pantallas (Landing, `/precios`, Configuración → Plan, `/platform/pricing`, `/platform/plans`, alta y ficha de cliente) consumen el **mismo banco dinámico único** (`DEFAULT_MODULE_CATALOG` → `getDynamicCustomModules(livePricing)`).
  - En la ficha del cliente (`/platform/tenants/[id]`), al seleccionar **Plan Pers. (`CUSTOM`)**, cada módulo muestra su precio (`+$X`), etiqueta `Gastro`/`Comercio` y **suma automáticamente en vivo** el precio mensual (`Base + módulos`).
  - Actualizada la descripción del módulo **Rutas de Reparto y Preventa** sin referencias viejas a Google Maps.
- **Rutas con edición de zona, jerarquía visual clara e Historial de entregas (`rutas/page.tsx`):**
  - Eliminados los filtros temporales (`Hoy` / `Todos` / `Desde` / `Hasta`) de la vista principal de Rutas.
  - Agregadas 2 pestañas claras dentro de cada ruta: **`Pendientes (N)`** (clientes con entregas pendientes agrupados) e **`Historial (M)`** (entregas completadas ordenadas por fecha/hora de entrega con opción de revertir a pendiente).
  - Agregado botón y modal **Editar ruta** (`PATCH /api/routes/:id`) para modificar nombre, repartidor asignado, lista de precios o notas, junto a una cabecera destacada de ruta (`bg-gold/10 border-gold/25`) claramente diferenciada de las tarjetas compactas de cada cliente.
- **Archivos:** `CHANGELOG.md`, `apps/api/src/lib/pricing-config.ts`, `apps/web/src/lib/plan-catalog.ts`, `apps/web/src/app/platform/plans/page.tsx`, `apps/web/src/app/platform/tenants/page.tsx`, `apps/web/src/app/platform/tenants/[id]/page.tsx`, `apps/web/src/app/(dashboard)/rutas/page.tsx`.

### `feat(demo-2min-offline-autosync-ecommerce-and-routes-redesign)` (22:22) — Modo Demo 2 min aislado, Hardware/Impresión Modo Claro + Cajón en Plan Pers., Auto-sync Offline, Envíos y Retiro punta a punta y Rutas simplificadas sin mapas
- **Modo Demo de 2 minutos 100% aislado (`auth.ts`, `auth.routes.ts`, `AuthContext.tsx`, `DashboardShell.tsx`, `login/page.tsx`):**
  - Eliminado el 3er usuario demo (`RETAIL_PLUS` / Franquicias); quedan únicamente las 2 demos (**Gastronomía** y **Comercio y Servicios**).
  - JWT y cookie demo emitidos con vencimiento estricto de **2 minutos** (`isDemo: true`), barra con cuenta regresiva en vivo y expulsión automática a `/login?demoExpired=1`.
  - Middleware de autenticación simula respuestas `200 OK` en mutaciones **exclusivamente cuando `isDemo === true`** (sin escribir en PostgreSQL ni tocar jamás usuarios reales) y al cambiar de módulo se desmonta la pantalla y limpia la caché para borrar cambios temporales.
- **Impresión, Hardware en Modo Claro y Cajón de dinero en Plan Personalizado (`PrintingSettingsCard.tsx`, `HardwareOperationsCard.tsx`):**
  - Habilitado **Cajón de dinero físico** para comercios con POS, Caja, Pedidos o **Plan Personalizado (`CUSTOM`)**.
  - Corregido contraste, bordes (`border-ivory/15`) y switches apagados visibles en Modo Claro (`bg-ivory/20 border-ivory/25` con bolita blanca).
- **Modo sin conexión con sincronización automática (`sync-manager.ts`, `OfflineDeviceCard.tsx`, `DashboardShell.tsx`):**
  - Agregado `syncManager.startAutoSync()` para usuarios reales (al iniciar sesión, cada 5 minutos con pestaña visible y al recuperar conexión `online`), actualizando *"Última copia local"* en vivo.
- **Envíos y Retiro punta a punta (`auth.routes.ts`, `ecommerce/page.tsx`, `tienda/[slug]/page.tsx`):**
  - Eliminado `.min(1)` en `deliveryModes` de `PATCH /api/auth/tenant` para permitir guardar con Retiro y Envío ambos desactivados (`deliveryModes: []`) sin error 400.
  - Eliminada la columna derecha vacía en `ecommerce/page.tsx` cuando no hay correo automatizado, ubicando **`Guardar configuración`** en un pie limpio y corrigiendo switches/pills en Modo Claro.
  - Actualizada Tienda Pública (`/tienda/[slug]`) para respetar `pickupEnabled: false` + `deliveryEnabled: false` sin volver a mostrar ambas opciones por fallback.
- **Rutas simplificadas sin mapas (`rutas/page.tsx`, `routes.routes.ts`):**
  - Eliminados el mapa embebido de Google Maps (desktop y mobile), botones de Maps/Optimizar y la separación *Plantillas vs Rutas del día*.
  - Vista directa por **rutas fijas** con **clientes agrupados y sus pedidos**, peso real (`X kg`), WhatsApp, filtro temporal (`Hoy` / `Todos` / `Desde - Hasta`), buscador, acceso a **Hojas de Depósito**, **Entregado**, **Cobrar** y **+ Pedido** en tiempo real.
- **Reglas permanentes (`AGENTS.md`):**
  - Agregada la regla **6. Verificación punta a punta, estados visuales y efectos colaterales (OBLIGATORIO)**.
- **Archivos:** `AGENTS.md`, `CHANGELOG.md`, `apps/api/src/middleware/auth.ts`, `apps/api/src/routes/auth.routes.ts`, `apps/api/src/routes/routes.routes.ts`, `apps/web/src/app/(dashboard)/ecommerce/page.tsx`, `apps/web/src/app/(dashboard)/rutas/page.tsx`, `apps/web/src/app/login/page.tsx`, `apps/web/src/app/tienda/[slug]/page.tsx`, `apps/web/src/components/layout/DashboardShell.tsx`, `apps/web/src/components/settings/HardwareOperationsCard.tsx`, `apps/web/src/components/settings/OfflineDeviceCard.tsx`, `apps/web/src/components/settings/PrintingSettingsCard.tsx`, `apps/web/src/context/AuthContext.tsx`, `apps/web/src/lib/sync-manager.ts`.

### `feat(ux-mobile-tickets-logo-and-dynamic-plans)` (21:10) — Control de Stock en Herramientas, Hojas de Depósito por fecha, mobile UX (Pedidos, Listas de Precios, Proveedores, Compras), Logo centralizado, Tickets térmicos en Pedidos y Planes dinámicos (`Plan Pers.`) en SuperAdmin
- **Inventario (`inventory/page.tsx`, `StockControlView.tsx`):**
  - Movido **Control de Stock** a un modal accesible desde **`Herramientas ▾` → `Control de stock`** (dejando solo 2 pestañas: *Productos* y *Listas de Precios*).
  - Agregado toggle **`pz / kg`** para piezas pesables y alertas visuales de alto contraste ante cualquier diferencia entre stock de software y stock real.
- **Listas de Precios mobile (`PriceListsSheetView.tsx`):**
  - Simplificada la barra superior a 1 sola fila (`Buscador` + botón colapsable **`Filtros`** + **`Acciones ▾`**).
  - Eliminado el bloque gigante de listas sobre las tarjetas en mobile y movida la gestión al modal **`Gestionar listas (N)`** desde `Acciones ▾`.
- **Pedidos, Ecommerce y Hojas de Depósito (`ecommerce/page.tsx`, `pedidos/page.tsx`, `ClientQuickOrderModal.tsx`, `clients.routes.ts`, `RouteLogisticsModal.tsx`, `routes.routes.ts`):**
  - Permitido desactivar **ambos** modos (Retiro en local y Envío a domicilio) en Tienda Online para comercios que operan por Rutas, ocultando filtros/etiquetas/acciones de envío o retiro cuando están apagados según `tenant.deliveryConfig`.
  - Filtros de Pedidos colapsados en botón **`Filtros (N)`** al lado del buscador.
  - **Hoja de No Pesables** simplificada a lista interactiva con checkboxes por pedido y botón PDF.
  - Filtro de fechas (`Desde` / `Hasta` / `Hoy` / `Todo`) en `GET /api/routes/:id/load-sheet?from=...&to=...` y en `RouteLogisticsModal`, con impresión/PDF en 24h (`Impreso: DD/MM/AAAA, HH:MM`) y `@page { margin: 0 }` sin encabezados del navegador.
- **Tickets e impresora térmica unificados en Pedidos (`ticket-printer.ts`, `pedidos/page.tsx`):**
  - Agregado selector compacto de tamaño de hoja (`58mm` / `80mm` / `A4`) en la barra de Pedidos (disponible para admin y empleados), persistiendo el último tamaño elegido por dispositivo e indicando copias (`2×`) y térmica USB conectada.
  - Agregados `printTicketWebUsb` (ESC/POS directo 58mm/80mm con 1 o 2 copias) y `printTicketSmart` (impresión directa WebUSB si hay térmica vinculada o diálogo de Chrome formateado automáticamente).
- **Logo centralizado y Portal de Proveedores (`settings/page.tsx`, `ecommerce/page.tsx`, `proveedor/[token]/page.tsx`, `suppliers.routes.ts`):**
  - Movida la carga/edición del **Logo del comercio** a *Configuración → Mi Negocio* (con acceso directo desde Diseño de Tienda Online).
  - Mostrado el logo del comercio en el encabezado y pantalla de PIN del **Portal de Proveedores**.
- **Responsividad mobile en Proveedores y Compras (`proveedores/page.tsx`, `compras/page.tsx`):**
  - Reestructuradas las filas de Proveedores en diseño vertical mobile (`flex-col md:flex-row`) y KPIs en 1 columna para eliminar superposición de botones sobre el texto.
  - Mejorados encabezado, filtros `Desde`/`Hasta` (2 columnas), tarjeta de orden y grilla de acciones 2×2 en Compras mobile.
- **SuperAdmin: `Plan Pers.`, módulos dinámicos por plan y Rubro (`platform.routes.ts`, `pricing-config.ts`, `plan-catalog.ts`, `Sidebar.tsx`, `settings/page.tsx`, `platform/plans/page.tsx`, `platform/tenants/page.tsx`, `platform/tenants/[id]/page.tsx`, `platform/dashboard/page.tsx`):**
  - Corregido el alta sin plan fijo en SuperAdmin para asignar siempre **`CUSTOM` (`Plan Pers.`)** en lugar de forzar `PRO`/`ENTERPRISE` por cantidad de módulos; badges y aclaraciones actualizadas a **`PLAN PERS.`** en Sidebar, Configuración y SuperAdmin.
  - Agregado editor dinámico de módulos por plan (`PUT /api/platform/plans/:planKey/modules`) en `/platform/plans` con opción de sincronizar clientes existentes (actualizando solo flags de acceso sin borrar datos).
  - Agregado selector de **Rubro / Perfil Operativo** (`Comercio / Servicios` vs `Gastronómico`) en la ficha del cliente (`/platform/tenants/[id]`) también para planes personalizados.
- **Archivos:** `CHANGELOG.md`, `apps/api/src/lib/plan-catalog.ts`, `apps/api/src/lib/pricing-config.ts`, `apps/api/src/routes/clients.routes.ts`, `apps/api/src/routes/platform.routes.ts`, `apps/api/src/routes/routes.routes.ts`, `apps/api/src/routes/suppliers.routes.ts`, `apps/web/src/app/(dashboard)/compras/page.tsx`, `apps/web/src/app/(dashboard)/ecommerce/page.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/app/(dashboard)/pedidos/page.tsx`, `apps/web/src/app/(dashboard)/proveedores/page.tsx`, `apps/web/src/app/(dashboard)/settings/page.tsx`, `apps/web/src/app/platform/dashboard/page.tsx`, `apps/web/src/app/platform/plans/page.tsx`, `apps/web/src/app/platform/tenants/[id]/page.tsx`, `apps/web/src/app/platform/tenants/page.tsx`, `apps/web/src/app/proveedor/[token]/page.tsx`, `apps/web/src/components/clients/ClientQuickOrderModal.tsx`, `apps/web/src/components/inventory/PriceListsSheetView.tsx`, `apps/web/src/components/inventory/StockControlView.tsx`, `apps/web/src/components/layout/Sidebar.tsx`, `apps/web/src/components/routes/RouteLogisticsModal.tsx`, `apps/web/src/lib/plan-catalog.ts`, `apps/web/src/lib/ticket-printer.ts`.

### `feat(stock-control-tool-and-route-weighed-badge)` (19:14) — Herramienta Control de Stock en Inventario y badge de peso real en Hoja de Ruta
- **Control de Stock en Inventario (`StockControlView.tsx`, `inventory/page.tsx`):**
  - Agregada nueva pestaña **`Control de Stock`** junto a *Productos* y *Listas de Precios*.
  - Muestra **Producto**, **Categoría**, **Stock software**, campo editable **Stock real** y **Diferencia** en vivo (`OK`, `+N`, `-N`), con buscador, filtro por categoría, filtro *Solo con diferencia*, impresión en PDF (con fecha y hora 24h) y botón **Aplicar ajustes** con confirmación para actualizar el inventario masivamente.
- **Hoja de Ruta (`RouteLogisticsModal.tsx`):**
  - Cada ítem pesable en **Hoja de Ruta** muestra ahora un badge claro **`Pesado: X kg`** (con el peso real cargado en **Hoja de Pesables**) o **`Sin pesar`** si todavía falta pesarlo.
- **Archivos:** `CHANGELOG.md`, `apps/web/src/components/inventory/StockControlView.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/components/routes/RouteLogisticsModal.tsx`.

### `feat(pedidos-responsive-tickets-sync-edit-and-sheets-ux)` (19:08) — Pedidos responsive, Tickets sincronizados por estado, edición/cancelación en vivo, Hojas de Depósito con selector de ruta y unidad `Piezas / Kg`
- **Pedidos 100% responsive y acciones ordenadas (`pedidos/page.tsx`):**
  - Header limpio con **`Hojas de Depósito`** + **`Acciones ▾`** + **`↻`**, ocultando controles de Envío si envío a domicilio está desactivado.
  - Filtro temporal unificado con Compras (**`Desde` / `Hasta`** con `CustomDatePicker`), buscador con `MarqueeInput` y tabs de estado sin barra de scroll gris.
  - Tarjetas de pedido con acción principal + menú **`Acciones ▾`** (en portal) sin botones colgados en mobile.
- **Tickets sincronizados con Configuración → Tickets y estado del pedido (`pedidos/page.tsx`):**
  - Reimpresión libre cuantas veces sea necesario con aviso cuando el PDF ya está guardado en la carpeta.
  - El ticket siempre incluye el **último estado real** y los **pesos/totales finales actualizados**; el PDF guardado en carpeta se actualiza automáticamente al cambiar el estado o modificar el pedido, y se **elimina** automáticamente al cancelar.
- **Modificar pedido con confirmación + alerta en vivo de cancelación (`menu.routes.ts`, `pedidos/page.tsx`, `RouteLogisticsModal.tsx`):**
  - Nuevo endpoint **`PATCH /api/menu/orders/:id`** y modal **Modificar Pedido** con confirmación.
  - Si el administrador cancela un pedido mientras un empleado lo está editando o cargando pesos en **Hoja de Pesables**, se cierra automáticamente y aparece una alerta temporal avisando la cancelación.
- **Hojas de Depósito responsive + selector de Ruta/Zona + unidad `Piezas / Kg` (`RouteLogisticsModal.tsx`, `ClientQuickOrderModal.tsx`, `clients.routes.ts`, `routes.routes.ts`, `rutas/page.tsx`):**
  - Selector `CustomSelect` de **Ruta / Zona** directamente en la cabecera de **Hojas de Depósito**, tabs en 1 fila pareja (`Pesables` · `No Pesables` · `Hoja de Ruta`) y tarjetas mobile ordenadas con aviso si el peso real supera `maxWeightMarginGrams` (cobrando el peso real ingresado).
  - Selector **`Piezas / Kg`** en Nuevo Pedido para productos `Pieza pesable (/kg)`.
- **Archivos:** `CHANGELOG.md`, `apps/api/src/routes/menu.routes.ts`, `apps/api/src/routes/clients.routes.ts`, `apps/api/src/routes/routes.routes.ts`, `apps/web/src/app/(dashboard)/pedidos/page.tsx`, `apps/web/src/app/(dashboard)/rutas/page.tsx`, `apps/web/src/components/routes/RouteLogisticsModal.tsx`, `apps/web/src/components/clients/ClientQuickOrderModal.tsx`.

### `style(iva-digital-centered-compact-controls)` (18:36) — Controles compactos y centrados en IVA Digital sin alterar el tamaño del modal
- **Contabilidad → IVA Digital (`IvaDigitalExportModal.tsx`):**
  - Mantenido intacto el tamaño fijo del modal padre (`Contabilidad`) para evitar saltos entre pestañas, centrando el contenido en una columna equilibrada (`max-w-lg mx-auto`) con el switcher **IVA Ventas / IVA Compras** y los botones de exportación (`.txt`, Excel, Email/App) ajustados al contenido y centrados.
- **Archivos:** `CHANGELOG.md`, `apps/web/src/components/billing/IvaDigitalExportModal.tsx`.

### `feat(deposit-sheets-split-quick-order-ux-and-employee-orders)` (18:35) — Hoja de Pesables y No Pesables, acceso de empleados a Pedidos con Rutas, mejoras en Nuevo Pedido y modal de Nueva Lista
- **Hojas de Depósito separadas (`RouteLogisticsModal.tsx`, `routes.routes.ts`, `pedidos/page.tsx`, `rutas/page.tsx`, `permissions.ts`, `employees/page.tsx`, `HrPayrollPanel.tsx`, `settings/page.tsx`, `ProductFormModal.tsx`):**
  - Renombradas y separadas en **Hoja de Pesables** (solo pesables con carga de pesos reales en app + PDF sin precios), **Hoja de No Pesables** (solo artículos por unidad con checklist interactivo en app + PDF sin precios) y **Hoja de Ruta y Etiquetas** (incluye todo con subtotal por producto y total por cliente).
  - `GET /api/routes/:id/load-sheet` devuelve ahora `nonWeighableSummary` separado de `weighableSummary`.
- **Acceso automático de Empleados a Pedidos cuando Rutas está activo (`Sidebar.tsx`, `DashboardShell.tsx`, `dashboard/page.tsx`, `SimplifiedShell.tsx`):**
  - Si el módulo **Rutas** está activo, los empleados acceden automáticamente a **Pedidos** para actualizar estados y operar las **Hojas de Depósito** (sin ver costos ni listas de precios).
- **Nuevo Pedido desde Cliente y Pedidos en tiempo real (`ClientQuickOrderModal.tsx`, `clients.routes.ts`, `api.ts`, `pedidos/page.tsx`, `ClientHistoryDrawer.tsx`):**
  - Tarjetas de producto en Nuevo Pedido ahora muestran **foto**, **marca/categoría**, **proveedor**, stock, precio, suma `+1` al tocar **y** control `− [cantidad editable] +` para escribir cualquier cantidad directo.
  - Respetado `tenant.deliveryModes` en `ClientQuickOrderModal` y `POST /api/clients/:id/direct-order` (nunca fuerza `Envío a domicilio` si está desactivado).
  - Emitido evento SSE `kds:updated`, invalidada caché `/menu` al mutar `/clients` y recarga sin caché al abrir `/pedidos` para aparición instantánea; quitado el prefijo *"Carta QR"* en el historial del cliente.
- **Modal de Nueva Lista de Precios (`PriceListsSheetView.tsx`):**
  - Reemplazado el formulario inline arriba de la tabla por un modal centrado limpio.
- **Archivos:** `CHANGELOG.md`, `apps/api/src/lib/permissions.ts`, `apps/api/src/routes/clients.routes.ts`, `apps/api/src/routes/routes.routes.ts`, `apps/web/src/lib/api.ts`, `apps/web/src/components/inventory/PriceListsSheetView.tsx`, `apps/web/src/components/inventory/ProductFormModal.tsx`, `apps/web/src/components/clients/ClientQuickOrderModal.tsx`, `apps/web/src/components/clients/ClientHistoryDrawer.tsx`, `apps/web/src/components/routes/RouteLogisticsModal.tsx`, `apps/web/src/components/layout/Sidebar.tsx`, `apps/web/src/components/layout/DashboardShell.tsx`, `apps/web/src/components/simplified/SimplifiedShell.tsx`, `apps/web/src/components/hr/HrPayrollPanel.tsx`, `apps/web/src/app/(dashboard)/dashboard/page.tsx`, `apps/web/src/app/(dashboard)/pedidos/page.tsx`, `apps/web/src/app/(dashboard)/rutas/page.tsx`, `apps/web/src/app/(dashboard)/employees/page.tsx`, `apps/web/src/app/(dashboard)/settings/page.tsx`.

### `feat(compras-edit-delete-filters-supplier-link-and-cost-alert)` (18:01) — Edición y eliminación de Compras, filtros por proveedor/fecha, link desde Proveedores y aviso de variación de costo
- **Backend Compras (`purchases.routes.ts`):**
  - Agregados **`PATCH /api/purchases/:id`** (edición atómica de orden de compra revirtiendo stock previo y aplicando el nuevo stock/costo real) y **`DELETE /api/purchases/:id`** (soft-delete con reversión automática de stock en Inventario y auditoría).
- **Frontend Compras (`compras/page.tsx`):**
  - Agregados botones **Editar** y **Eliminar** en cada compra desplegada, más layout responsivo corregido (barra de acciones fuera del scroll horizontal, tabla desktop con padding uniforme y tarjetas compactas en mobile).
  - Agregada barra de **filtros por Proveedor** (con soporte de `?supplierId=` desde URL) y rango de **Fecha (`Desde` / `Hasta`)**.
  - Agregado **aviso en vivo de variación de costo** (`Costo anterior → Nuevo (+X% / -X%)`) al cargar o editar un ítem en la orden de compra, con recordatorio para revisar el **Precio base `/kg`** en productos `Pieza (se vende por kg)`.
- **Proveedores (`proveedores/page.tsx`):**
  - Hacer clic en un proveedor abre directamente **Compras** filtrado por ese proveedor (`/compras?supplierId=<id>`).
- **Archivos:** `CHANGELOG.md`, `apps/api/src/routes/purchases.routes.ts`, `apps/web/src/app/(dashboard)/compras/page.tsx`, `apps/web/src/app/(dashboard)/proveedores/page.tsx`.

### `feat(price-lists-centered-print-modal-and-hide-internal-meta)` (17:45) — Planilla centrada con toggle de proveedor, modal de impresión configurable y ocultamiento de listas en Tienda Online y Empleados
- **Planilla de Listas de Precios (`PriceListsSheetView.tsx`):**
  - La planilla desktop ahora se adapta al ancho del contenido (`md:w-fit md:max-w-full md:mx-auto`) y queda siempre centrada.
  - Agregado checkbox persistido **`Ocultar proveedor`** (guardado en `localStorage`) para ocultar la columna de proveedor en la planilla y en tarjetas mobile.
  - Nuevo modal **Imprimir / Guardar PDF** para elegir si imprimir **todas las listas juntas** o **una lista específica**, más checkbox persistido **`Mostrar nombre de la lista`**. La impresión nunca incluye proveedor ni porcentajes de margen, y el envío por WhatsApp tampoco expone el nombre interno de la lista.
- **Tienda Online (`PublicPriceBlock.tsx`):**
  - Eliminado el badge y las filas con nombres de listas de precios: en la web pública se muestran únicamente los precios finales.
- **Rutas (`rutas/page.tsx`):**
  - Ocultada la referencia `· Lista: ...` para empleados (`isAdmin`), manteniendo Hojas de Carga sin precios y Hojas de Ruta solo con totales por producto y por cliente.
- **Archivos:** `CHANGELOG.md`, `apps/web/src/components/inventory/PriceListsSheetView.tsx`, `apps/web/src/components/public/PublicPriceBlock.tsx`, `apps/web/src/app/(dashboard)/rutas/page.tsx`.

### `fix(price-lists-print-no-browser-header)` (17:25) — Eliminado encabezado duplicado del navegador al imprimir Listas de Precios
- **Impresión / PDF (`PriceListsSheetView.tsx`, `ExportPriceListsModal.tsx`):**
  - Configurado `@page { margin: 0 }` con `body { padding: 12mm }` en `@media print` para suprimir el encabezado/pie nativo de Chrome (`12/29/26, 5:21 PM`, título duplicado y `about:blank`), dejando únicamente el encabezado propio con `Impreso: DD/MM/AAAA HH:MM` en formato 24h (`hour12: false`).
- **Archivos:** `CHANGELOG.md`, `apps/web/src/components/inventory/PriceListsSheetView.tsx`, `apps/web/src/components/inventory/ExportPriceListsModal.tsx`.

### `feat(price-lists-compact-actions-menu)` (17:25) — Menú desplegable "Acciones" por columna en Listas de Precios (mobile y desktop)
- **Planilla de Listas de Precios (`PriceListsSheetView.tsx`):**
  - Reemplazados los 5 botones sueltos de cada lista por un único botón **`Acciones ▾`** compacto (tanto en columnas desktop como en chips mobile), reduciendo el ancho mínimo de cada columna de `200px` a `135px` y evitando misclicks en mobile.
  - El menú desplegable se monta en portal sobre `#tenant-dashboard-root` (para no recortarse con el scroll horizontal de la planilla) con opciones claras y legibles: **Editar nombre / margen**, **Imprimir / PDF**, **Enviar por WhatsApp**, **Usar en Tienda Online** y **Eliminar lista**.
- **Archivos:** `CHANGELOG.md`, `apps/web/src/components/inventory/PriceListsSheetView.tsx`.

### `feat(piece-kg-base-price-pdf-timestamp-and-modules-audit)` (17:10) — Precio base `/kg` para piezas pesables en Listas de Precios, fecha/hora en PDF y auditoría de módulos (`Pedidos` y `Estadísticas`)
- **Precio base `/kg` exclusivo para `Pieza (se vende por kg)` (`sellByPieceVariableWeight`):**
  - En la planilla de **Listas de Precios** (`PriceListsSheetView.tsx`), los productos `Pieza (se vende por kg)` muestran y editan en la columna **Costo / Base** su **Precio base `/kg`** (`price`, sin tocar el `costPrice` por pieza de Inventario y Compras). Mientras esté vacío, muestra **`Completar /kg`** y las columnas de márgenes muestran **`—`** en lugar de calcular sobre el costo por pieza.
  - Blindado el cálculo de listas con `baseSource: 'COST'` en todo el sistema (`menu.routes.ts`, `price-lists.routes.ts`, `sales.routes.ts`, `pos/page.tsx`, `rutas/page.tsx`, `QuickProformaModal.tsx`, `ClientQuickOrderModal.tsx`) para que nunca aplique márgenes sobre `costPrice` por pieza en productos `sellByPieceVariableWeight`.
- **Fecha y hora de impresión en PDF / Impresión de Listas de Precios:**
  - Agregado **`Impreso: DD/MM/AAAA HH:MM`** en el encabezado de impresión/PDF en `PriceListsSheetView.tsx` y `ExportPriceListsModal.tsx`.
- **Auditoría y corrección de módulos (`Pedidos` y `Estadísticas`):**
  - Unificada la visibilidad de `/pedidos` (en Retail/Distribuidora se habilita con `hasOnlineOrders || hasEcommerce` sin exigir `hasMenu`) y `/stats` (`hasStats || hasFinancialReports`) en `Sidebar.tsx`, `dashboard/page.tsx` y `SimplifiedShell.tsx`, más accesos rápidos de **Tienda Online** y **Rutas** en Inicio.
  - Corregidas las dependencias de módulos en `settings/page.tsx` (`mod:pedidos` depende de `hasMenu` solo en Gastronomía/Híbrido y de `hasEcommerce` en Retail).
  - Ícono por defecto de `mod:pedidos` adaptado al rubro (`ClipboardList` en Retail/Servicios en lugar de `ChefHat`) y descripción dinámica sin mencionar POS cuando el plan no incluye POS (`OrderMonitorIcon.tsx`, `module-icons.ts`, `module-registry.ts`, `ecommerce/page.tsx`, `BusinessSetupWizard.tsx`).
- **Archivos:** `CHANGELOG.md`, `apps/api/src/routes/menu.routes.ts`, `apps/api/src/routes/price-lists.routes.ts`, `apps/api/src/routes/sales.routes.ts`, `apps/web/src/components/inventory/PriceListsSheetView.tsx`, `apps/web/src/components/inventory/ExportPriceListsModal.tsx`, `apps/web/src/app/(dashboard)/pos/page.tsx`, `apps/web/src/app/(dashboard)/rutas/page.tsx`, `apps/web/src/components/billing/QuickProformaModal.tsx`, `apps/web/src/components/clients/ClientQuickOrderModal.tsx`, `apps/web/src/components/ui/OrderMonitorIcon.tsx`, `apps/web/src/lib/module-icons.ts`, `apps/web/src/lib/module-registry.ts`, `apps/web/src/components/layout/Sidebar.tsx`, `apps/web/src/app/(dashboard)/dashboard/page.tsx`, `apps/web/src/components/simplified/SimplifiedShell.tsx`, `apps/web/src/app/(dashboard)/settings/page.tsx`, `apps/web/src/app/(dashboard)/ecommerce/page.tsx`, `apps/web/src/components/onboarding/BusinessSetupWizard.tsx`.

### `feat(offline-redesign-and-price-list-edit)` (16:40) — Rediseño autocontenido de `/offline` y edición + botones más grandes en Listas de Precios
- **Pantalla Sin conexión (`/offline/page.tsx`):**
  - Rediseñada con estilos 100% autocontenidos (`<style>` inline, cero dependencia de Tailwind externo) para que se vea siempre impecable incluso cuando el navegador carga la página sin caché CSS.
  - Incluye fondo oscuro Prisma POS, logo proporcionado, pill de estado, tarjeta destacada de recomendación multi-equipo y botones amplios de **Reintentar conexión** y **Volver**.
- **Planilla de Listas de Precios (`PriceListsSheetView.tsx`):**
  - Agregado botón **Editar (lápiz)** + modal para editar **nombre**, **margen (%)** y **base de cálculo** (`PATCH /price-lists/:id`) de cualquier lista existente, tanto en desktop como en mobile.
  - Agrandados todos los botones de acción de cada columna de lista (`Editar`, `Imprimir/PDF`, `WhatsApp`, `Tienda Online`, `Eliminar`) a `32×32 px` con íconos `16px` y bordes explícitos compatibles con Modo Claro y Oscuro.
- **Archivos:** `CHANGELOG.md`, `apps/web/src/app/offline/page.tsx`, `apps/web/src/components/inventory/PriceListsSheetView.tsx`.

### `feat(compras-product-category-and-inventory-modal)` (16:30) — Categoría en Orden de Compra, lista vacía inicial y alta con modal de Inventario (solo Básico, stock inicial 0)
- **Nueva Orden de Compra (`compras/page.tsx`):**
  - Cada producto elegido en **2. Productos** (y en el desplegable del buscador) muestra ahora su **categoría** junto al nombre y unidad.
  - Eliminado el formulario inline de "Producto nuevo": la orden arranca vacía con estado vacío claro hasta elegir del inventario o tocar **`+ Producto nuevo`**.
  - Al tocar **`+ Producto nuevo`** (o escanear un código inexistente), se abre el modal de registro de Inventario (`ProductFormModal` en `quickPurchaseMode`) por encima de la orden de compra, crea el producto con **stock inicial `0`** y **solo `Stock mínimo` configurable**, y lo suma automáticamente como línea a la orden.
- **Modal de Producto (`ProductFormModal.tsx`):**
  - Agregada prop `quickPurchaseMode`: oculta las pestañas **Precios y Reposición** y **Variantes** (solo muestra **Básico**), oculta el campo **Stock** (solo muestra **Stock mínimo**), oculta **Servicio** y **Vencimiento inicial**, y muestra directamente el botón **Crear**.
- **Archivos:** `CHANGELOG.md`, `apps/web/src/components/inventory/ProductFormModal.tsx`, `apps/web/src/app/(dashboard)/compras/page.tsx`.

### `fix(piece-kg-cost-per-piece-and-disable-sale-price)` (16:08) — Costo por pieza (`/pz`) y bloqueo de Precio de venta en productos Pieza pesable (`/kg`)
- **Modal de Producto (`ProductFormModal.tsx`):**
  - Para productos configurados como **Pieza pesable (`/kg`)** (`sellByPieceVariableWeight`), el campo de costo ahora muestra explícitamente **`Costo por pieza`** con sufijo **`/pz`** (ya no `/ kg`).
  - Desactivados los campos **Margen de ganancia** y **Precio de venta / kg** (limpiando el precio base al activar Pieza pesable) con el aviso claro *"Se vende por kg: cargá el precio en Listas de Precios"*, evitando confusiones entre el costo por pieza y el precio de venta por kg.
  - Ocultados el aviso de cálculo automático sobre costo y el cálculo en vivo de ganancia neta cuando es pieza pesable (ya que costo es `/pz` y venta `/kg`).
- **Inventario (`inventory/page.tsx`) y Planilla de Listas de Precios (`PriceListsSheetView.tsx`):**
  - Separada la unidad de costo (`costUnit = 'pz'`) de la unidad de precio de venta (`priceUnit = 'kg'`) para productos `sellByPieceVariableWeight` tanto en la tabla desktop y tarjetas mobile de Inventario como en la columna Costo de Listas de Precios.
  - Permitido guardar un producto `Pieza pesable` aunque `Precio de venta` esté desactivado/vacío.
- **Archivos:** `CHANGELOG.md`, `apps/web/src/components/inventory/ProductFormModal.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/components/inventory/PriceListsSheetView.tsx`.

### `fix(inventory-cost-price-columns-and-piece-switch)` (15:53) — Columnas separadas Costo y Precio en Inventario, fix del switch Pieza (/pz) y placeholder responsivo
- **Tabla de Inventario desktop (`inventory/page.tsx`):**
  - Separada la columna única en dos columnas explícitas **`COSTO`** y **`PRECIO`**: cuando el producto no tiene precio base cargado (`price = 0`), muestra **`Desde listas`** en `PRECIO` y el valor real en `COSTO` (sin contradicciones).
- **Modal de Producto (`ProductFormModal.tsx`):**
  - Corregido el switch **Pieza (se vende por kg)**: al apagarlo ahora actualiza `unit = 'pz'`, `sellByWeight = false` y `sellByPieceVariableWeight = false` (antes dejaba `unit = 'kg'` trabado).
  - Mostrada la unidad activa (`/ pz`, `/ kg`, etc.) tanto en **Costo unitario** como en **Precio de venta**, y acortado el placeholder a **`Desde listas`** para evitar solapamientos en mobile y desktop.
- **Archivos:** `CHANGELOG.md`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/components/inventory/ProductFormModal.tsx`.

### `fix(inventory-price-cost-fallback-duplicate-badges-unit-labels)` (15:40) — Fix de autocompletado de precio con costo, badges duplicados en desktop, etiquetas cortas de unidad y campo duplicado de cota
- **Precio de venta vacío no copia el Costo (`inventory/page.tsx`, `ProductFormModal.tsx`):**
  - Al guardar un producto solo con Costo y Precio de venta vacío, se guarda `price = 0` (ya no sobreescribe `price` con `costPrice`), y al abrir **Editar producto** el campo queda vacío (`Opcional · desde Listas`) hasta que se cargue un precio manual o desde Listas de Precios.
- **Limpieza visual en Inventario (`inventory/page.tsx`, `ProductFormModal.tsx`, `weight-display.ts`):**
  - Eliminados los badges duplicados de ubicación y proveedor en la columna **STOCK** de la tabla desktop (quedan únicamente debajo del nombre en **PRODUCTO**).
  - Acortadas las etiquetas del selector de unidad a **`Pieza (/pz)`** y **`Pieza pesable (/kg)`** para que se lean completas sin recortarse.
  - Quitado el campo duplicado `Cota máxima superior en Tienda Online (g)` de la pestaña **Básico** (permanece una sola vez en **Precios y Reposición**).
- **Archivos:** `CHANGELOG.md`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/components/inventory/ProductFormModal.tsx`, `apps/web/src/lib/weight-display.ts`.

### `feat(light-mode-audit-billing-tabs-inventory-pieces-price-lists-mobile)` (15:21) — Auditoría global de Modo Claro, Contabilidad con 2 pestañas, unidad Pieza (`pz`) en todo el circuito, Listas de Precios mobile y Proveedores con Condición Fiscal
- **Facturación ARCA y Contabilidad (`AccountantPackModal.tsx`, `IvaDigitalExportModal.tsx`, `billing/page.tsx`, `FiscalPositionPanel.tsx`):**
  - Modal **Contabilidad** unificado con **2 pestañas** (`IVA Digital` primero y embebido directo sin segundo modal, y `Reportes y Excel` segundo), recordando en `localStorage` (`sm_billing_accounting_tab`) la última pestaña abierta por el usuario.
  - Mejorada la responsividad mobile de **Comprobantes** (chips de filtro en grilla de 2 columnas con bordes nítidos en Modo Claro) y **Posición Fiscal** (filas limpias para período y botones de Libro IVA Ventas/Compras).
- **Ajuste global de Modo Claro según `AGENTS.md` (`globals.css`, `color-system.ts`, `live`, `pedidos`, `promociones`, `stats`):**
  - Extendidas las reglas semánticas de `html.light` para cubrir también opacidades `/8`, `/12`, `/18` y `/[0.08]`, más red de seguridad de borde `1px solid #cbd5e1` en botones/links `bg-white/5` y `bg-white/10` sin borde explícito.
  - Eliminado el patrón `border-2 + border-l-4` sobre `rounded-2xl` en todas las tarjetas KPI del sitio (incluyendo `KPI_STYLE` en `color-system.ts`), quedando bordes parejos de `1px`.
- **Unidad Pieza (`pz`) y fix de stock Pieza peso variable (`products.routes.ts`, `purchases.routes.ts`, `weight-display.ts`, `inventory/page.tsx`, `ProductFormModal.tsx`, `compras/page.tsx`):**
  - Agregada la unidad entera oficial `pz` (**Pieza — precio por pieza**) en API (productos y compras) y Web, separada de **Pieza peso variable (precio /kg)**.
  - Corregido el bug en Inventario y Compras donde un producto cargado como pieza mostraba el stock en `kg`: ahora siempre muestra **`pz`** (y en la tarjeta de Inventario aclara explícitamente **`Costo`** vs **Precio de venta**, más el badge `Pieza · /kg` cuando corresponde).
  - Quitada la opción **Armar Proforma / Factura** del menú **Herramientas** de Inventario.
- **Listas de Precios mobile y sincronización con Editar Producto (`PriceListsSheetView.tsx`, `ProductFormModal.tsx`):**
  - Nueva vista mobile (`< md`) en **tarjetas por producto** sin scroll horizontal trabado, con edición inline de **Costo** y de cada **Lista de Precios**.
  - Al editar un precio en la lista principal/por defecto (o única lista), sincroniza automáticamente `product.price` y refresca Inventario; agregado aclaratorio `(Podés configurarlo en tu lista de precios)` debajo de **Precio de venta** en `ProductFormModal.tsx`.
- **Proveedores (`QuickSupplierModal.tsx`):**
  - Reemplazado el campo `Contacto` por **`Condición fiscal`** con `CustomSelect` (`Responsable Inscripto`, `Monotributista`, `Exento`, `Consumidor Final`, `Sin especificar`).
- **Archivos:** `CHANGELOG.md`, `apps/api/src/routes/products.routes.ts`, `apps/api/src/routes/purchases.routes.ts`, `apps/web/src/app/(dashboard)/billing/page.tsx`, `apps/web/src/app/(dashboard)/compras/page.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/app/(dashboard)/live/page.tsx`, `apps/web/src/app/(dashboard)/pedidos/page.tsx`, `apps/web/src/app/(dashboard)/promociones/page.tsx`, `apps/web/src/app/(dashboard)/stats/page.tsx`, `apps/web/src/app/globals.css`, `apps/web/src/components/billing/AccountantPackModal.tsx`, `apps/web/src/components/billing/FiscalPositionPanel.tsx`, `apps/web/src/components/billing/IvaDigitalExportModal.tsx`, `apps/web/src/components/inventory/PriceListsSheetView.tsx`, `apps/web/src/components/inventory/ProductFormModal.tsx`, `apps/web/src/components/suppliers/QuickSupplierModal.tsx`, `apps/web/src/lib/color-system.ts`, `apps/web/src/lib/weight-display.ts`.

### `feat(custom-date-picker-full-migration-and-routes-users-fix)` (14:28) — Calendario estilizado `CustomDatePicker` en todo el sistema (0 inputs de fecha nativos), reglas de controles estilizados en `AGENTS.md` y fix de `/users` en Rutas
- **Nuevo calendario estilizado `CustomDatePicker` (`CustomDatePicker.tsx`):**
  - Portal renderizado dentro de `#tenant-dashboard-root` (hereda acento del comercio y Modo Claro/Oscuro), 100% en español argentino (*Enero–Diciembre*, *Lu–Do*, *Hoy*, *Limpiar*), auto-posicionamiento sin recortes dentro de modales.
  - Migrados **todos** los `<input type="date">` y `<input type="month">` de `apps/web/src` (20 pantallas y modales: Facturación/IVA Digital/Contabilidad/Fiscal, Rutas, Compras/Scan, Pedidos, Cotizaciones, Vencimientos, Productos, Proveedores, Gastos, Abonos, Promociones, Auditoría, RRHH, Franquicias y Platform) quedando **0 inputs de fecha nativos**.
- **Reglas permanentes en `AGENTS.md`:**
  - Ampliada la sección 4 para prohibir también `<input type="date">` / `<input type="month">` nativos y exigir controles estilizados (`CustomSelect`, `CustomDatePicker`, `MarqueeInput`).
- **Fix 404 en Rutas (`rutas/page.tsx`):**
  - Corregida la consulta de responsables/choferes de `/employees` (404) a `/users`, ejecutada únicamente para `ADMIN` / `FRANCHISE_ADMIN`.
- **Archivos:** `AGENTS.md`, `CHANGELOG.md`, `apps/web/src/components/ui/CustomDatePicker.tsx`, `apps/web/src/app/(dashboard)/abonos/page.tsx`, `apps/web/src/app/(dashboard)/audit/page.tsx`, `apps/web/src/app/(dashboard)/compras/page.tsx`, `apps/web/src/app/(dashboard)/compras/scan/page.tsx`, `apps/web/src/app/(dashboard)/cotizaciones/page.tsx`, `apps/web/src/app/(dashboard)/expiry/page.tsx`, `apps/web/src/app/(dashboard)/franquicias/page.tsx`, `apps/web/src/app/(dashboard)/gastos/page.tsx`, `apps/web/src/app/(dashboard)/pedidos/page.tsx`, `apps/web/src/app/(dashboard)/promociones/page.tsx`, `apps/web/src/app/(dashboard)/rutas/page.tsx`, `apps/web/src/app/platform/tenants/[id]/page.tsx`, `apps/web/src/app/proveedor/[token]/page.tsx`, `apps/web/src/components/billing/AccountantPackModal.tsx`, `apps/web/src/components/billing/FiscalPositionPanel.tsx`, `apps/web/src/components/billing/IvaDigitalExportModal.tsx`, `apps/web/src/components/hr/HrPayrollPanel.tsx`, `apps/web/src/components/inventory/ProductFormModal.tsx`, `apps/web/src/components/routes/CreateRouteModal.tsx`, `apps/web/src/components/suppliers/SupplierAccountModal.tsx`.

### `security/fix(audit-v3)` (14:20) — Auditoría integral post-pull (`6a68daf`), blindaje de cobro en Rutas, Mermas decimales atómicas, webhook Tiendanube fail-closed y fix de exportación CSV
- **Integridad financiera y concurrencia (`routes.routes.ts`, `shrinkage.routes.ts`):**
  - Cerrada race condition de doble cobro en `POST /api/routes/:id/stops/:stopId/collect`: reclamo atómico de la parada (`status: { not: 'COMPLETED' }`) y del pedido (`saleId: null`) dentro de `$transaction`, e incremento atómico (`{ increment }`) con guarda de límite en `CreditAccount`.
  - Validado aislamiento multi-tenant de `clientId`, `orderId` y `priceListId` en `POST /api/routes/:id/stops`.
  - Corregido `POST /api/shrinkage`: preserva cantidades decimales (productos pesables ya no se redondean a `1`), decrementa stock de forma atómica y exige `requireEmployeeModule('mod:inventory')`.
- **Seguridad y fixes (`ecommerce.routes.ts`, `inventory/page.tsx`, `AccountantPackModal.tsx`, `next.config.mjs`, `auth.routes.ts`, `platformApi.ts`):**
  - Webhook Tiendanube (`POST /api/ecommerce/tn/webhook`) ahora es **fail-closed** (`401` si falta o falla la firma HMAC en producción / con `TN_CLIENT_SECRET`).
  - Corregida exportación CSV de Inventario (`handleExport`): eliminada lectura rota de `localStorage.getItem('token')` (`Authorization: Bearer null` → `401`) y reemplazada por `credentials: 'include'` contra cookie `HttpOnly` `sm_session`.
  - Escapados `fromDate` y `toDate` en `document.write` de `AccountantPackModal.tsx`, removido `https://api.qrserver.com` de `connect-src` en `next.config.mjs`, corregido edge case `user.tenantId` en `PATCH /api/auth/profile` (`switch-branch`) y eliminado código legacy `platform_token` en `platformApi.ts`.
- **Documentación y verificación:** Actualizados `docs/AUDITORIA_ACTUAL.md`, `docs/ESTADO_PROYECTO.md` y `CHANGELOG.md`. Verificados en verde: `db:generate`, `tsc` (API+Web), `eslint` (0 errores), `npm test` (6/6) y `npm run build`.
- **Archivos:** `apps/api/src/routes/routes.routes.ts`, `apps/api/src/routes/shrinkage.routes.ts`, `apps/api/src/routes/ecommerce.routes.ts`, `apps/api/src/routes/auth.routes.ts`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/components/billing/AccountantPackModal.tsx`, `apps/web/next.config.mjs`, `apps/web/src/lib/platformApi.ts`, `docs/AUDITORIA_ACTUAL.md`, `docs/ESTADO_PROYECTO.md`, `CHANGELOG.md`.

### `feat(client-route-assign-billing-contabilidad-proforma-light-rules)` (14:16) — Asignación de ruta/zona desde Clientes, separación de Contabilidad/Factura Manual/Proforma, submenú de hojas en Herramientas, visibilidad condicional en IVA Digital y reglas de Modo Claro
- **Clientes con Ruta / Zona asignada y creación inline (`CreateRouteModal.tsx`, `ClientFormModal.tsx`):**
  - Nuevo componente reutilizable `CreateRouteModal` idéntico al modal de `/rutas`.
  - En *Nuevo / Editar Cliente* (cuando el módulo Rutas está activo), nuevo selector **Ruta / Zona asignada** con botón **`+ Nueva ruta`** (o **`Crear primera ruta / zona`** si aún no hay rutas) que crea la ruta sin perder el formulario y agrega automáticamente al cliente como parada (`POST /api/routes/:routeId/stops`).
- **Facturación ARCA — Contabilidad, Factura Manual, Proforma y Herramientas (`billing/page.tsx`, `AccountantPackModal.tsx`, `QuickProformaModal.tsx`):**
  - Renombrado *Paquete Contador* → **Contabilidad** y unificado el acceso a **IVA Digital** dentro de Contabilidad.
  - Eliminadas las pestañas cruzadas: **Factura Manual** abre únicamente Factura Manual ARCA, **Contabilidad** abre únicamente los reportes/IVA Digital, y **Proforma** abre únicamente el armador de Proforma / Presupuesto.
  - **Herramientas** ahora tiene una **sublista desplegable propia para Tamaño de hoja (`80mm` / `58mm` / `A4`)** separada de *Probar Factura + QR* y *Probar Remito*.
- **IVA Digital y Modo Claro (`IvaDigitalExportModal.tsx`, `AGENTS.md`):**
  - Los botones **Rentas** y **Percepción IVA** en IVA Digital ahora se muestran únicamente cuando **Responsable Inscripto + Agente de Percepción** está activado con alícuota correspondiente, y muestran el nombre real de la provincia (ej. *ATM Misiones*) desde que se abre el modal.
  - Corregidos los fondos `/12` → `/15` para contraste nítido en Modo Claro y documentadas las reglas obligatorias de Modo Claro en `AGENTS.md`.
- **Archivos:** `AGENTS.md`, `CHANGELOG.md`, `apps/web/src/app/(dashboard)/billing/page.tsx`, `apps/web/src/components/billing/AccountantPackModal.tsx`, `apps/web/src/components/billing/IvaDigitalExportModal.tsx`, `apps/web/src/components/billing/QuickProformaModal.tsx`, `apps/web/src/components/clients/ClientFormModal.tsx`, `apps/web/src/components/routes/CreateRouteModal.tsx`.

### `feat(routes-direct-collect-employee-guards-dashboard-kpi-cards)` (13:48) — Cobro directo en Hojas de Ruta con medios de pago aceptados, permisos estrictos de empleados y rediseño limpio de tarjetas de Inicio
- **Cobro directo en Hojas de Ruta (`routes.routes.ts`, `RouteCollectModal.tsx`, `rutas/page.tsx`):**
  - Nuevo endpoint `POST /api/routes/:id/stops/:stopId/collect` (disponible para `ADMIN` y `EMPLOYEE`) y botón **Cobrar** en cada parada pendiente.
  - Respeta estrictamente `tenant.disabledPaymentMethods` tanto en el modal como en la validación del servidor (Efectivo, Transferencia, Tarjeta, Cuenta Corriente si la parada tiene cliente), con soporte de pago simple o mixto.
  - Crea la `Sale` real + `SalePayment` + cargo en `CreditAccount` si corresponde, vincula `MenuOrder.saleId`, marca la parada `COMPLETED` y el pedido `DELIVERED`, y actualiza en vivo el resumen de **Recaudación de la ruta** por medio de pago.
- **Permisos estrictos para Empleados en Rutas (`routes.routes.ts`, `rutas/page.tsx`):**
  - Los empleados (`EMPLOYEE`) solo ven los pedidos/paradas, navegan con Maps, descargan la **Hoja de Carga / Hoja de Ruta** y cobran/completan entregas.
  - Bloqueados en UI y con `403` en el backend para empleados: **Preventas** (`POST /:id/stops/:stopId/presale`), crear/clonar/eliminar rutas, agregar/quitar/reordenar paradas y optimizar recorridos.
- **Tarjetas KPI de Inicio (`dashboard/page.tsx`):**
  - Reemplazado `border-2 border-l-4` por borde limpio de `1px` parejo (`border-ivory/15`) con altura alineada en las 4 tarjetas en Modo Claro y Oscuro.
- **Archivos:** `apps/api/src/routes/routes.routes.ts`, `apps/web/src/app/(dashboard)/dashboard/page.tsx`, `apps/web/src/app/(dashboard)/rutas/page.tsx`, `apps/web/src/components/routes/RouteCollectModal.tsx`, `CHANGELOG.md`.

### `feat(iva-digital-4-exports-wsfe-tributos-province-billing-ux)` (12:56) — IVA Digital completo (Detalles, Alícuotas, Rentas ATM Misiones, Percepción IVA), Tributos WSFEv1 en ARCA, Provincia + Alícuotas por CUIT, envío por Email/WhatsApp y responsividad de Facturación
- **IVA Digital 4 exportaciones + rango Desde/Hasta + envío Email/WhatsApp (`iva-digital.service.ts`, `IvaDigitalExportModal.tsx`, `billing.routes.ts`, `whatsapp.service.ts`):**
  - Período flexible **Desde / Hasta** (con atajos *Mes actual* / *Mes anterior*) sobre comprobantes legales.
  - 4 botones `.txt` oficiales + Excel multi-hoja: **Detalles RG 4597** (`266 chars/línea` con percepciones IIBB/IVA y cuadre exacto al centavo), **Alícuotas RG 4597** (`62 chars/línea`), **Rentas Misiones ATM SR-311** (CSV de 11 columnas con referencia a factura original en Notas de Crédito) y **Percepción IVA SICORE RG 2233**.
  - Envío directo por **Email / App** (`navigator.share` nativo con adjuntos reales en celular + fallback descarga/`mailto:` en PC) y **WhatsApp a 1 o más contactos** (`POST /api/billing/iva-digital/send-whatsapp` vía `sendWhatsAppDocument`).
  - Lee `cuit` y `puntoVenta` directo desde `AfipConfig` y fuerza 20 ceros en `docNro` para Consumidor Final (`docTipo = 99`).
- **Emisión ARCA WSFEv1 con `Tributos` + auditoría contable de Notas de Crédito (`afip.service.ts`, `billing.routes.ts`):**
  - Soporte oficial de `<ar:ImpTrib>` y `<ar:Tributos>` (`Id: 2` Percepción IIBB / `Id: 1` Percepción IVA) en `POST /api/billing/emit` y `POST /api/billing/credit-note` para Responsables Inscriptos marcados como Agente de Percepción.
  - Unificada la fuente de verdad en **Posición Fiscal, Tope Monotributo 12m, Paquete Contador e IVA Digital** sobre `SaleDocument` para que cada Nota de Crédito reste exactamente en su fecha de emisión.
- **Provincia / Jurisdicción + Agente de Percepción + Alícuotas diferenciales por CUIT (`argentina-provinces.ts`, `settings/page.tsx`, `FiscalPositionPanel.tsx`, `auth.routes.ts`, `AuthContext.tsx`):**
  - Selector de las 24 provincias argentinas + *Convenio Multilateral* en **Mi comercio** y **Configuración Fiscal**.
  - Switch opt-in **Agente de Percepción (IIBB / IVA)** (solo RI) con extra opcional (desmarcado por defecto) de **Alícuotas provinciales según CUIT** (ej. exentos `0%` o alícuota diferencial).
- **Facturación ARCA — Responsividad y selector de hoja en Herramientas (`billing/page.tsx`):**
  - Movido el selector de tamaño de hoja (`80mm` / `58mm` / `A4`) dentro de **Herramientas** (cabecera 2×2 limpia en mobile) y pestañas horizontales scrolleables sin cortes de texto.
- **Archivos:** `apps/api/src/routes/auth.routes.ts`, `apps/api/src/routes/billing.routes.ts`, `apps/api/src/services/afip.service.ts`, `apps/api/src/services/iva-digital.service.ts`, `apps/api/src/services/whatsapp.service.ts`, `apps/web/src/app/(dashboard)/billing/page.tsx`, `apps/web/src/app/(dashboard)/settings/page.tsx`, `apps/web/src/components/billing/FiscalPositionPanel.tsx`, `apps/web/src/components/billing/IvaDigitalExportModal.tsx`, `apps/web/src/context/AuthContext.tsx`, `apps/web/src/lib/argentina-provinces.ts`, `CHANGELOG.md`.

### `feat(store-no-wa-gate-readonly-crm-bubble-fiscal-invoiced-only)` (12:06) — Tienda Online sin WhatsApp obligatorio, modo solo lectura, registro automático de clientes, burbuja WhatsApp, separación fiscal solo sobre facturado y fixes de Configuración/CI
- **Tienda Online sin WhatsApp obligatorio (`ecommerce/page.tsx`, `settings/page.tsx`, `auth.routes.ts`, `menu.routes.ts`):**
  - Eliminado el bloqueo obligatorio de WhatsApp para habilitar, configurar o usar la Tienda Online; los pedidos entran directo al panel de **Pedidos** y los avisos por WhatsApp pasan a ser 100% opcionales.
- **Modo solo lectura (Catálogo sin carrito) en Tienda Online (`ecommerce/page.tsx`, `tienda/[slug]/page.tsx`, `menu.routes.ts`, `auth.routes.ts`, `AuthContext.tsx`):**
  - Nuevo switch en **Tienda Online** guardado en `deliveryConfig.catalogOnly`: al activarse mantiene visibles precios y stock (*Disponible / Agotado*), oculta botones de agregar, carrito y checkout (muestra *Catálogo informativo*), y el backend bloquea `POST /orders` con `403`.
- **Checkout igual a Clientes + alta/búsqueda automática en CRM + burbuja WhatsApp (`tienda/[slug]/page.tsx`, `menu.routes.ts`, `loyalty.service.ts`):**
  - El formulario de pedido de `/tienda/[slug]` pide los mismos 5 campos de Clientes (**Nombre \***, **Email**, **Documento DNI/CUIT \***, **Teléfono/WhatsApp \*** y **Dirección**).
  - Al confirmar el pedido, `findOrCreateClientByPhoneTx` busca en `Client` del comercio por DNI/CUIT, teléfono o email: reutiliza el cliente completando datos vacíos o lo registra automáticamente si es nuevo.
  - Nueva burbuja flotante de WhatsApp abajo a la derecha en `/tienda/[slug]`, visible **únicamente** si el comercio activó y configuró un número en *Avisos de pedidos por WhatsApp*.
- **Separación estricta Fiscal vs. Operativo (`billing.routes.ts`, `FiscalPositionPanel.tsx`, `compras/page.tsx`, `ProductFormModal.tsx`):**
  - **Posición Fiscal, Libros IVA y Tope Monotributo 12m** ahora computan únicamente **comprobantes facturados** (`AFIP_A`, `AFIP_B`, `AFIP_C`, `MANUAL` o con `CAE`, restando Notas de Crédito `NC_A`/`NC_B`/`NC_C`) y **compras con factura fiscal** (`FA`/`FB`/`FC`, generando IVA Crédito solo con `FA` o `ivaAmount` explícito). Ventas sin facturar, remitos y tickets internos quedan fuera.
  - En **Compras**, el selector de comprobante arranca en *Sin factura (no fiscal)* y distingue *Factura A (IVA Crédito)*, *Factura B/C (fiscal)* y *Remito (no fiscal)*.
  - En **Productos**, el cálculo de margen ya no descuenta automáticamente el `% de IIBB`.
- **Fixes en Mi Comercio / Mi Cuenta y test CI (`settings/page.tsx`, `integration.e2e.test.ts`):**
  - El texto de ayuda del **Slug / URL** se adapta al rubro (`GASTRONOMY` → Carta Digital QR `/carta/...`, `HYBRID` → ambos, `RETAIL`/resto → Tienda Online `/tienda/...`).
  - Los `useEffect` de `user` y `tenant` ya no sobrescriben `profileForm` ni `storeForm` mientras el usuario está editando al cambiar de pestaña del navegador.
  - Actualizado el test E2E `SEG-04` para validar cambio de email sin contraseña (`400`) y con contraseña incorrecta (`401`).
- **Archivos:** `apps/api/src/__tests__/integration.e2e.test.ts`, `apps/api/src/routes/auth.routes.ts`, `apps/api/src/routes/billing.routes.ts`, `apps/api/src/routes/menu.routes.ts`, `apps/api/src/services/loyalty.service.ts`, `apps/web/src/app/(dashboard)/compras/page.tsx`, `apps/web/src/app/(dashboard)/ecommerce/page.tsx`, `apps/web/src/app/(dashboard)/settings/page.tsx`, `apps/web/src/app/tienda/[slug]/page.tsx`, `apps/web/src/components/billing/FiscalPositionPanel.tsx`, `apps/web/src/components/inventory/ProductFormModal.tsx`, `apps/web/src/context/AuthContext.tsx`, `CHANGELOG.md`.

### `fix(account-email-direct-edit-and-light-mode-colors)` (11:36) — Cambio directo de email en Mi Cuenta (sin código de verificación) y mejora de colores/autofill en Modo Claro
- **Cambio de email sin código de verificación (`auth.routes.ts`, `settings/page.tsx`):**
  - Eliminado el botón *Enviar código*, el campo de código de 6 dígitos y el endpoint `POST /api/auth/profile/request-email-code`.
  - `PATCH /api/auth/profile` ahora actualiza el correo directamente validando la contraseña actual y unicidad por comercio (`tenantId_email`).
- **Colores y legibilidad en Modo Claro (`settings/page.tsx`, `globals.css`):**
  - Reemplazado el recuadro naranja/ámbar del paso 1 (*Ingresá tu contraseña actual*) por una tarjeta integrada al acento del tema (`bg-gold/10 border-gold/25`), evitando el choque visual en Modo Claro.
  - Agregados estilos `:-webkit-autofill` para Modo Oscuro y Modo Claro (eliminando el fondo celeste del autocompletado del navegador) y atributos `autoComplete` (`current-password` / `new-password`) para que Chrome no autocomplete *Nueva contraseña*.
  - Reforzado el borde y fondo de los botones secundarios (`Cancelar` y `bg-white/5` → `#f1f5f9`) y suavizado el tinte de alertas ámbar (`bg-amber-500/10`) en Modo Claro.
- **Archivos:** `apps/api/src/routes/auth.routes.ts`, `apps/web/src/app/(dashboard)/settings/page.tsx`, `apps/web/src/app/globals.css`, `CHANGELOG.md`.

### `feat(unify-stats-finance-mobile-ux-expiry-redesign-supplier-filters)` (04:08) — Unificación de Estadísticas y Finanzas, rediseño de Vencimientos con carga directa, Proveedor en Inventario/Listas de Precios, Plan Personalizado con suma automática y pulido integral mobile
- **Unificación de *Finanzas* + *Estadísticas* en un único módulo (*Estadísticas y Finanzas*):**
  - Integrado `FinancialReportsPanel` (Ganancias y Pérdidas, Márgenes y Flujo de Caja) como 5.ª pestaña (**Finanzas**) dentro de `/stats` con barra de pestañas scrolleable y flechitas `< >` en mobile; `/financiero` redirige automáticamente a `/stats?tab=finanzas`.
  - Unificado en `Sidebar.tsx`, `module-registry.ts`, `plan-catalog.ts` y `pricing-config.ts`: incluido desde **Plan Plus ($40.000/mes)** y como un único módulo de **$4.000/mes** en **Plan Personalizado**.
- **Vencimientos rediseñado y carga rápida (`expiry.routes.ts`, `expiry/page.tsx`, `ProductFormModal.tsx`, `inventory/page.tsx`):**
  - Nuevo endpoint `POST /api/expiry/batches` y botón **`+ Cargar vencimiento`** en `/expiry` para registrar lotes/vencimientos de cualquier producto sin pasar obligatoriamente por una compra.
  - Rediseño limpio de `/expiry` (resumen compacto en una fila, selector de ventana temporal, tarjetas mobile y tabla en escritorio).
  - Campo opcional **`Vencimiento inicial`** al crear un producto nuevo en Inventario cuando el módulo de Vencimientos está activo.
- **Proveedor en Inventario y Listas de Precios (`inventory/page.tsx`, `PriceListsSheetView.tsx`):**
  - Filtro de **Proveedor** en Inventario (junto con Ubicación y Tipo) agrupado en mobile dentro de un botón colapsable **`Filtros (N)`** con chips removibles para evitar superposiciones (en escritorio se mantiene inline), y badge del proveedor visible en cada producto.
  - Nueva columna y filtro de **Proveedor** en la planilla de *Listas de Precios* (incluida en PDF y Excel), con barra superior compacta en mobile (**Buscador** + menú desplegable **`Acciones ▾`**).
- **Superadmin — Suma automática en Plan Personalizado (`platform/tenants/page.tsx`):**
  - Al crear un cliente en modo *Personalizado*, marcar o desmarcar módulos actualiza automáticamente la **Cuota mensual (ARS)** en vivo (`Base + suma de módulos`) mostrando el precio unitario de cada módulo.
- **Fixes y pulido mobile (`compras/page.tsx`, `settings/page.tsx`, `proveedores/page.tsx`, `employees/page.tsx`, `CustomSelect.tsx`):**
  - En *Compras*, clickear *Nueva compra* ya no abre automáticamente *Nuevo proveedor* aunque no haya proveedores cargados.
  - En *Mi Comercio y Apariencia*, pestañas `Mi comercio | Mi cuenta` centradas en `grid-cols-2` y botones de edición a ancho completo en mobile.
  - En *Operación y Cobros*, reemplazadas las 4 tarjetas apiladas por una barra de pestañas horizontal con flechas `< >` en mobile.
  - En *Proveedores*, encabezado apilado con botones parejos en mobile (`grid-cols-2`); en *Equipo y Empleados*, vista de tarjetas mobile (`sm:hidden`) para evitar tablas cortadas.
  - `CustomSelect` ahora usa `MarqueeText` (con `ResizeObserver`) para que textos largos en listas desplegables (Auditoría, filtros, etc.) se desplacen suavemente.
- **Archivos:** `apps/api/src/lib/pricing-config.ts`, `apps/api/src/routes/expiry.routes.ts`, `apps/web/src/app/(dashboard)/compras/page.tsx`, `apps/web/src/app/(dashboard)/employees/page.tsx`, `apps/web/src/app/(dashboard)/expiry/page.tsx`, `apps/web/src/app/(dashboard)/financiero/page.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/app/(dashboard)/proveedores/page.tsx`, `apps/web/src/app/(dashboard)/settings/page.tsx`, `apps/web/src/app/(dashboard)/stats/page.tsx`, `apps/web/src/app/platform/tenants/page.tsx`, `apps/web/src/components/inventory/PriceListsSheetView.tsx`, `apps/web/src/components/inventory/ProductFormModal.tsx`, `apps/web/src/components/layout/Sidebar.tsx`, `apps/web/src/components/stats/FinancialReportsPanel.tsx`, `apps/web/src/components/ui/CustomSelect.tsx`, `apps/web/src/lib/module-registry.ts`, `apps/web/src/lib/plan-catalog.ts`, `CHANGELOG.md`.

### `feat(excel-price-lists-matrix-unified-suppliers-purchase-pieces-invoice-units)` (03:13) — Planilla estilo Excel en Listas de Precios con Marca y Costo editable, Compras con productos del inventario en piezas/unidades, unidad de medida en Facturas, Proveedores unificado en 1 viewport y pulido Modo Claro
- **Listas de Precios tipo Excel (`PriceListsSheetView.tsx`):**
  - Muestra siempre por defecto la planilla completa con **Producto | Marca / Categoría | Costo / unidad** (editable directo en la celda, resaltando los que están sin costo para completar) + **columnas dinámicas por cada lista de precios** con su margen y edición puntual en celda.
  - Botones directos de **Imprimir / PDF** (auto-adaptado a A4 vertical u horizontal según cantidad de columnas), **Excel (.xlsx)**, **WhatsApp** por columna, **Usar en Tienda Online** e **Importar Excel**.
- **Nueva Orden de Compra (`compras/page.tsx`):**
  - El buscador con `MarqueeInput` despliega los productos del inventario al hacer foco (priorizando los del proveedor elegido) mostrando stock y unidad real.
  - Si un producto está en **Piezas (`sellByPieceVariableWeight`)**, muestra claramente **`Cantidad (piezas)`** y **`Costo / pieza ($)`** con badge explícito, respetando el flujo mayorista.
- **Facturas y Proformas con unidad de medida (`billing.routes.ts`, `billing/page.tsx`, `QuickProformaModal.tsx`):**
  - Cada renglón del comprobante/factura/remito/proforma imprime la unidad real del producto (`pza/pzas`, `kg`, `u`).
- **Formulario único de Proveedor en 1 viewport (`QuickSupplierModal.tsx`, `proveedores/page.tsx`):**
  - Unificado el alta y edición de proveedores en un único modal compacto de 2 columnas (7 campos) compartido por **Proveedores**, **Compras** e **Inventario**, sin scroll.
- **Modo Claro (`globals.css`):** reforzados bordes y superficies secundarias (`border-ivory/10–15`, `bg-white/5`) dentro de modales en Modo Claro.
- **Archivos:** `apps/api/src/routes/billing.routes.ts`, `apps/web/src/app/(dashboard)/billing/page.tsx`, `apps/web/src/app/(dashboard)/compras/page.tsx`, `apps/web/src/app/(dashboard)/proveedores/page.tsx`, `apps/web/src/app/globals.css`, `apps/web/src/components/billing/QuickProformaModal.tsx`, `apps/web/src/components/inventory/PriceListsSheetView.tsx`, `apps/web/src/components/suppliers/QuickSupplierModal.tsx`, `CHANGELOG.md`.

### `feat(price-list-excel-import-product-form-piece-ux-light-switches)` (02:54) — Importar Excel en Listas de Precios (vinculado a Inventario), simplificación de Pieza/kg y Precios en Producto, contraste de switches en Modo Claro y alineación de Módulos en Configuración
- **Importador inteligente de Excel en *Listas de Precios* (`price-lists.routes.ts`, `PriceListsSheetView.tsx`, `inventory/page.tsx`):**
  - Nuevo endpoint `POST /api/price-lists/:id/import` y botón **Importar Excel** con plantilla descargable y vista previa dentro de la pestaña *Listas de Precios*: crea automáticamente los productos nuevos en Inventario (detectando `pieza / kg / u` o usando el modo por defecto elegido) y actualiza los existentes sin duplicar.
  - Eliminado el acceso repetido *Listas de precios* del desplegable *Importar / Exportar*.
- **Formulario de Producto más limpio (`ProductFormModal.tsx`):**
  - Unidad reordenada a **Kilogramo (kg) → Pieza (se vende por kg) → Unidad (u)** (y resto abajo).
  - Eliminados el texto largo de modo dual y el campo *Peso promedio por pieza*, dejando solo **Cota máxima superior en Tienda Online (g)**.
  - **Stock mínimo** ahora refleja dinámicamente la unidad elegida (`piezas / u.`, `kg`, `u.`).
  - En *Precios y Reposición* se quitaron los asteriscos `*` de obligatorio y se reemplazó el párrafo largo por un botón **`ⓘ`** que explica el cálculo automático desde Costo + Lista de Precios.
- **Modo Claro, Configuración y accesibilidad (`globals.css`, `module-registry.ts`, `MarqueeText.tsx`):**
  - Switches apagados (`rounded-full bg-white/10–20`) ahora tienen track `#cbd5e1` y perilla blanca con sombra en Modo Claro para verse siempre nítidos.
  - Alineado `module-registry.ts` en **Configuración → Módulos** moviendo **Clientes** y **Facturación ARCA** a *Operación / Ventas* y **Abonos** a *Finanzas y Facturación*.
  - `MarqueeInput` genera `id`/`name` automáticos vía `useId()` eliminando avisos informativos en Chrome DevTools.
- **Archivos:** `apps/api/src/routes/price-lists.routes.ts`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/app/globals.css`, `apps/web/src/components/inventory/PriceListsSheetView.tsx`, `apps/web/src/components/inventory/ProductFormModal.tsx`, `apps/web/src/components/ui/MarqueeText.tsx`, `apps/web/src/lib/module-registry.ts`, `CHANGELOG.md`.

### `feat(stats-tabs-pdf-reports-debtors-marquee-input-sidebar-ops)` (02:29) — Estadísticas en pestañas con Reportes PDF vectoriales, Deudores por Ruta, Top Productos filtrables, Clientes/ARCA en Operación y `MarqueeInput` para placeholders
- **Estadísticas en 4 pestañas + Reportes PDF con gráficos SVG (`stats/page.tsx`, `stats-report-pdf.ts`, `stats.routes.ts`):**
  - Organizado `/stats` en 4 pestañas limpias (**Resumen**, **Productos**, **Rentabilidad**, **Deudores**).
  - Nuevos endpoints `GET /api/stats/top-products-filtered` (ranking filtrable por **Período 7/30/90 días**, **Ruta/Zona**, **Categoría/Marca** y **Proveedor**) y `GET /api/stats/debtors` (resumen de Cuenta Corriente filtrable por **Ruta/Zona**, con opción *"Sin ruta asignada"* y acceso directo a la ficha 360° para cobrar).
  - Botón **Exportar PDF** con selector de secciones (*Reporte completo* o *Solo pestaña actual*) que genera un A4 profesional con **gráficos SVG vectoriales puros** (evolución de ingresos 7 días, Top 10 horizontal por facturación, rentabilidad por zona/ruta y tablas con totalizadores).
- **Menú lateral y Clientes (`Sidebar.tsx`, `clientes/page.tsx`, `cuenta-corriente/page.tsx`):**
  - **Clientes** y **Facturación ARCA** movidos a **Operación** junto a *Pedidos* y *Rutas*; eliminado *Cta. Corriente* suelto del menú (`/cuenta-corriente` redirige a `/stats#deudores`; el estado individual de Cuenta Corriente se ve y cobra al clickear cualquier cliente en su ficha 360°).
  - Botones del encabezado de Clientes en grilla pareja mobile (`grid-cols-2`).
- **`MarqueeInput` y Regla #5 en `AGENTS.md` (`AGENTS.md`, `MarqueeText.tsx`, `clientes/page.tsx`, `inventory/page.tsx`, `pos/page.tsx`):**
  - Nuevo componente reutilizable `MarqueeInput` que desplaza suavemente los placeholders largos cuando no entran en mobile; aplicado en Clientes, Inventario y POS y documentado como regla permanente en `AGENTS.md`.
- **Archivos:** `AGENTS.md`, `apps/api/src/routes/stats.routes.ts`, `apps/web/src/app/(dashboard)/clientes/page.tsx`, `apps/web/src/app/(dashboard)/cuenta-corriente/page.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/app/(dashboard)/pos/page.tsx`, `apps/web/src/app/(dashboard)/stats/page.tsx`, `apps/web/src/components/layout/Sidebar.tsx`, `apps/web/src/components/ui/MarqueeText.tsx`, `apps/web/src/lib/stats-report-pdf.ts`, `CHANGELOG.md`.

### `feat(arca-status-card-franchise-unlink-inventory-supplies-modal)` (02:14) — Tarjeta de estado y edición retrocompatible de ARCA, desvinculación instantánea de franquicias y modal de insumos internos en Inventario
- **Facturación ARCA en Configuración (`settings/page.tsx`, `afip.service.ts`):** cuando ARCA ya está configurado muestra una tarjeta limpia de estado (*Conectado y verificado* con fecha, CUIT, Punto de Venta, Certificado cargado + días restantes y Clave encriptada) con acciones directas (`Probar conexión ARCA`, `Editar configuración`, `Eliminar`). Al editar conserva automáticamente el certificado y la clave guardados si se dejan vacíos (100% retrocompatible). `Probar conexión ARCA` ahora consulta también Factura A además de B y C.
- **Desvinculación completa e instantánea de franquicias (`franchise.routes.ts`, `api.ts`, `franquicias/page.tsx`, `inventory/page.tsx`):** al desvincular una sucursal se invalida la caché GET en RAM (`/products`, `/categories`, `/menu`, `/sales`, `/stats`, `/franchise`), se emite `tenant:updated` en SSE, y `/inventory` exige `Boolean(tenant?.franchiseId)` y recarga automáticamente sus productos propios limpiando el filtro de origen por tienda.
- **Modal *Configuración de inventario* — Insumos internos (`inventory/page.tsx`, `ProductFormModal.tsx`):** nuevo acceso en **Herramientas → Configuración de inventario** con switch **Administrar insumos internos** (`mod:internal_supplies`). Al desactivarlo se oculta el filtro *Todos / Venta / Insumos* en Inventario y la opción *Insumo interno* al crear productos.
- **Archivos:** `apps/api/src/routes/franchise.routes.ts`, `apps/api/src/services/afip.service.ts`, `apps/web/src/app/(dashboard)/franquicias/page.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/app/(dashboard)/settings/page.tsx`, `apps/web/src/components/inventory/ProductFormModal.tsx`, `apps/web/src/lib/api.ts`, `CHANGELOG.md`.

### `feat(rbac-optional-hr-min-6-users-ui-polish)` (01:53) — Permisos operativos actualizados, switch opcional de Control de Personal/RRHH, mínimo 6 usuarios en Plan Personalizado y pulido visual
- **Permisos operativos RBAC actualizados (`permissions.ts`, `employees/page.tsx`, `HrPayrollPanel.tsx`):** sumados `manage_orders` (*Pedidos y Hojas de Carga*), `manage_routes` (*Rutas y entregas*), `manage_clients` (*Clientes y Cta. Corriente*), `manage_billing` (*Facturación ARCA / Proformas*), `manage_purchases` (*Compras y proveedores*), `manage_appointments` (*Turnos y agenda*) y `manage_online_store` (*Tienda Online / Carta*), filtrados según los módulos activos del comercio y persistidos directo en `POST/PATCH /api/users`.
- **Switch opcional *Control de personal y RRHH* (`settings/page.tsx`, `employees/page.tsx`, `Topbar.tsx`):** nuevo toggle en **Configuración → Módulos de tu plan** (`mod:hr_management`) para ocultar pestañas de *Fichajes*, *Liquidación y Aportes*, la columna salarial del alta de empleado y el botón *Fichar* de la barra superior cuando el comercio solo quiere crear empleados con PIN y permisos operativos.
- **Límite mínimo de 6 usuarios en Plan Personalizado / `hasHR` (`users.routes.ts`, `platform.routes.ts`):** garantizado mínimo `maxUsers = 6` para `CUSTOM`, `PLUS` y comercios con `hasHR` (y `999` para `PRO`/`ENTERPRISE`/Franquicias), corrigiendo comercios existentes que habían quedado trabados en límite `1`.
- **Pulido visual (`PriceListsSheetView.tsx`, `globals.css`):** eliminado el botón duplicado `+ Nueva lista` cuando no hay listas creadas, y reemplazado el `outline` con `outline-offset` global por un anillo `:focus-visible` limpio sin doble borde en pestañas y botones.
- **Archivos:** `apps/api/src/lib/permissions.ts`, `apps/api/src/routes/platform.routes.ts`, `apps/api/src/routes/users.routes.ts`, `apps/web/src/app/(dashboard)/employees/page.tsx`, `apps/web/src/app/(dashboard)/settings/page.tsx`, `apps/web/src/app/globals.css`, `apps/web/src/components/hr/HrPayrollPanel.tsx`, `apps/web/src/components/inventory/PriceListsSheetView.tsx`, `apps/web/src/components/layout/Topbar.tsx`, `CHANGELOG.md`.

### `fix(pwa-session-resilience-light-mode-contrast-inventory-tabs)` (01:38) — Resiliencia de sesión/cookies PWA tras deploys, motor completo de contraste en Modo Claro y pestañas centradas en Inventario
- **Recarga silenciosa de cookies y sesión PWA sin deslogueo (`auth.routes.ts`, `AuthContext.tsx`, `PwaContext.tsx`, `DashboardShell.tsx`, `api.ts`):**
  - `GET /api/auth/me` ahora re-emite la cookie `HttpOnly` `sm_session` en cada revalidación válida para renovar expiración y atributos tras deploys.
  - `AuthContext` persiste el snapshot de sesión también en `localStorage`, intenta siempre `/auth/me` en rutas protegidas aunque falte `sm_logged_in`, solo cierra sesión ante `401`/`403` confirmados (nunca ante `502/503/504` o cortes transitorios de Dokploy, reintentando con backoff `1.5s → 3.5s → 7s`) y revalida en silencio al volver a la WebApp (`visibilitychange` / `online`).
  - `PwaContext` escucha `controllerchange` del Service Worker para refrescar `/backend-api/auth/me` y recargar los chunks nuevos sin desloguear; `DashboardShell` y `api.ts` usan `window.location.replace('/login?logged_out=1')` cuando la sesión realmente expiró, eliminando el cuelgue en *"Redirigiendo al inicio de sesión..."*.
- **Motor de contraste en Modo Claro (`globals.css`):** ampliadas las reglas de `html.light` a todas las variantes `-100` y cualquier modificador de opacidad (`/60`–`/95`) de toda la paleta (`sky`, `cyan`, `blue`, `indigo`, `emerald`, `green`, `amber`, `yellow`, `orange`, `rose`, `pink`, `red`, `purple`, `violet`, `teal` y `slate/gray/zinc`), resolviendo el texto invisible en el banner de Rutas y avisos de todo el sistema.
- **Pestañas centradas en Inventario mobile (`inventory/page.tsx`):** `Productos` / `Listas de Precios` en grilla centrada `grid-cols-2` y selector `Todos | Venta | Insumos` en `grid-cols-3` de ancho completo en mobile.
- **Archivos:** `apps/api/src/routes/auth.routes.ts`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/app/globals.css`, `apps/web/src/components/layout/DashboardShell.tsx`, `apps/web/src/context/AuthContext.tsx`, `apps/web/src/context/PwaContext.tsx`, `apps/web/src/lib/api.ts`, `CHANGELOG.md`.

### `fix(pos-mobile-filters-stack)` (01:20) — Separar categorías y selector de proveedor en POS mobile
- **Filtros de POS en mobile (`pos/page.tsx`):** apilados en 2 filas limpias en pantallas chicas (`flex-col sm:flex-row`) para que la tira de categorías ocupe el 100% del ancho sin superponerse con la flecha `>` ni aplastarse contra el selector *Todos los proveedores*.
- **Archivos:** `apps/web/src/app/(dashboard)/pos/page.tsx`, `CHANGELOG.md`.

### `feat(theme-curated-palettes-remove-custom-panel-colors)` (01:17) — Retirar selector libre de colores del panel y aplicar paletas curadas (Índigo en Modo Claro, Dorado en Modo Oscuro)
- **Paleta curada en Modo Claro (`globals.css`):** reemplazado el acento ámbar/marrón por **Índigo nítido (`#4F46E5` / `#4338CA` / `#6366F1`, contraste ≥ 6.2:1 sobre blanco)** sobre fondo `#F8FAFC`, alineando pestañas, sidebar, badges y botones con `+ Nuevo producto` sin choques visuales.
- **Sin colores libres en el panel (`theme-accent.ts`, `settings/page.tsx`):** retirado `ThemeColorsCard` de Configuración (*Mi Comercio y Apariencia*) y limpiados automáticamente los overrides legacy de `--color-gold*` y `sm_theme_accent_v1` para que todos los usuarios vean la paleta curada de inmediato (el color de marca sigue disponible exclusivamente en **Tienda Online / Carta QR**).
- **Archivos:** `apps/web/src/app/globals.css`, `apps/web/src/lib/theme-accent.ts`, `apps/web/src/app/(dashboard)/settings/page.tsx`, `CHANGELOG.md`.

### `feat(ux-mobile-price-lists-logistics-native-keyboard-superadmin)` (00:31) — Megapaquete de 29 mejoras UX/mobile, Listas de Precios tipo planilla, Hojas de Carga/Ruta dinámicas, Teclado Nativo, Modo Claro por defecto y Superadmin dinámico
- **Regla global `MarqueeText` + altura fija en modales (`AGENTS.md`, `MarqueeText.tsx`):** nuevo componente memoizado `MarqueeText` para desplazamiento suave cuando un texto no entra en su contenedor (aplicado en POS, Tienda Online, Facturación, Personal, Clientes y Listas de Precios) y altura fija estable (`h-[90dvh] sm:h-[680px]`) en modales con pestañas (`Nueva Orden de Compra`, `Producto`, `Nuevo Pedido`, `Factura Manual`, `Logística de Ruta`).
- **Teclado nativo del sistema (`DashboardShell.tsx`, `pos/page.tsx`, `RouteLogisticsModal.tsx`, `AccountantPackModal.tsx`, `PriceListsSheetView.tsx`):** eliminados `<VirtualKeyboard />` y `<TouchNumpad />` propios + el `onFocus={select()}` que disparaba el menú de selección de Android; diferenciados todos los campos con `inputMode="numeric"` (cantidades enteras) e `inputMode="decimal"` (precios, pesos, montos y márgenes).
- **POS, Ventas, Turnos, Abonos, Personal y Tienda Online mobile (`pos/page.tsx`, `ventas/page.tsx`, `turnos/page.tsx`, `abonos/page.tsx`, `employees/page.tsx`, `ecommerce/page.tsx`):**
  - Corregido el desborde horizontal del Ticket de Venta en POS mobile y rediseñada la pestaña **Cobrar** con jerarquía clara (Total + Desc./Vuelto/Promos → Medios de pago parejos con Mixto/Cuotas → ARCA/Proforma → CTA full-width `Cobrar`).
  - Modal de Ticket en Historial de Ventas en filas compactas mobile; **Abonos** en tarjetas mobile; **Turnos y Agenda** compactado a 1 viewport con grilla 2×2 de botones; **Personal y RRHH** unificado en 1 solo módulo (`Sidebar.tsx`, `module-registry.ts`) con 3 pestañas parejas en mobile.
  - Ocultada temporalmente la pestaña *Integraciones* en Tienda Online y agregado switch en **Configuración → Integraciones** para activar/desactivar **Correo automatizado (Zippin / Envíopack)**.
- **Flujo unificado de Listas de Precios, Clientes, Inventario y Proveedores (`PriceListsSheetView.tsx`, `inventory/page.tsx`, `price-lists.routes.ts`, `ProductFormModal.tsx`, `rutas/page.tsx`, `ClientFormModal.tsx`, `ClientQuickOrderModal.tsx`, `clients.routes.ts`, `QuickSupplierModal.tsx`, `compras/page.tsx`):**
  - Nueva pestaña **Listas de Precios** en Inventario tipo planilla (`Producto | Costo | Margen | Precio / kg o u.`) con edición rápida en la fila (`PATCH /api/price-lists/:id/entry`), botón 1-clic *"Usar en Tienda Web"* y exportación en **PDF**, **WhatsApp** y **Excel**; quitado de *Editar producto* y de *Rutas*.
  - Cada cliente permite asignar su **Lista de precios habitual** (`defaultPriceListId`), auto-aplicada al abrir **Nuevo Pedido** (ahora en 2 pestañas *1. Productos* y *2. Enviar a Pedidos*, sin *Venta Directa*).
  - **Ubicación en depósito** siempre visible al crear/editar producto (con filtro y badge en Inventario) y últimos valores por defecto recordados al cargar un nuevo producto.
  - Nuevo Proveedor movido a un **modal superpuesto** (`QuickSupplierModal`) con campo **Dirección (opc.)**.
- **Hojas de Carga en Pedidos, Hojas de Ruta dinámicas y Empleados (`pedidos/page.tsx`, `RouteLogisticsModal.tsx`):** acceso directo a **Hoja de Carga (Depósito)** desde `/pedidos` para Admin y Empleados; eliminado el paso de *Confirmación del Admin* (PDF descargable en todo momento); botón **Etiqueta / Ticket** pedido por pedido; **checkboxes interactivos** en Hoja de Ruta y PDF discriminado pedido por pedido.
- **Facturación ARCA, Configuración, Franquicias, Tema Claro y Superadmin (`billing/page.tsx`, `AccountantPackModal.tsx`, `settings/page.tsx`, `franquicias/page.tsx`, `products.routes.ts`, `ActingBranchBanner.tsx`, `ThemeContext.tsx`, `layout.tsx`, `AuthContext.tsx`, `platform/tenants/page.tsx`, `platform.routes.ts`):**
  - Selector rápido de formato de hoja (**Térmica 80mm / 58mm / A4**) en Facturación con memoria del último elegido, y renglones etiquetados en Factura Manual mobile.
  - *Colores del sistema* y *Horarios de atención* (con switch ON/OFF) aplanados a 1 sola caja dentro de *Información del comercio*; *Mi cuenta* exclusiva de datos personales con desbloqueo obligatorio por **Contraseña actual** arriba de todo.
  - Al desactivar `mod:franquicias`, se oculta y desvincula todo rastro de red/sucursales en backend y frontend; mejorado el espaciado del encabezado de Franquicias.
  - **Modo Claro por defecto** dentro del panel autenticado recordando siempre la última preferencia del usuario, y guard `/login?logged_out=1` en `AuthContext`.
  - Modal **Dar de alta Nuevo Cliente** en Superadmin actualizado dinámicamente con Rubro, Dirección, carga automática de módulos/precio por plan y toggles 1 a 1 de los 20 módulos.
- **Archivos:** `AGENTS.md`, `apps/api/src/routes/clients.routes.ts`, `apps/api/src/routes/platform.routes.ts`, `apps/api/src/routes/price-lists.routes.ts`, `apps/api/src/routes/products.routes.ts`, `apps/web/src/app/(dashboard)/abonos/page.tsx`, `apps/web/src/app/(dashboard)/billing/page.tsx`, `apps/web/src/app/(dashboard)/compras/page.tsx`, `apps/web/src/app/(dashboard)/ecommerce/page.tsx`, `apps/web/src/app/(dashboard)/employees/page.tsx`, `apps/web/src/app/(dashboard)/franquicias/page.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/app/(dashboard)/pedidos/page.tsx`, `apps/web/src/app/(dashboard)/pos/page.tsx`, `apps/web/src/app/(dashboard)/rutas/page.tsx`, `apps/web/src/app/(dashboard)/settings/page.tsx`, `apps/web/src/app/(dashboard)/turnos/page.tsx`, `apps/web/src/app/(dashboard)/ventas/page.tsx`, `apps/web/src/app/layout.tsx`, `apps/web/src/app/platform/tenants/page.tsx`, `apps/web/src/components/billing/AccountantPackModal.tsx`, `apps/web/src/components/clients/ClientFormModal.tsx`, `apps/web/src/components/clients/ClientQuickOrderModal.tsx`, `apps/web/src/components/inventory/PriceListsSheetView.tsx`, `apps/web/src/components/inventory/ProductFormModal.tsx`, `apps/web/src/components/layout/ActingBranchBanner.tsx`, `apps/web/src/components/layout/DashboardShell.tsx`, `apps/web/src/components/layout/Sidebar.tsx`, `apps/web/src/components/routes/RouteLogisticsModal.tsx`, `apps/web/src/components/suppliers/QuickSupplierModal.tsx`, `apps/web/src/components/ui/MarqueeText.tsx`, `apps/web/src/context/AuthContext.tsx`, `apps/web/src/context/ThemeContext.tsx`, `apps/web/src/lib/module-registry.ts`, `CHANGELOG.md`.

## 2026-12-28

### `fix(mobile-logout-black-screen)` (22:46) — Corregir pantalla negra al cerrar sesión en versión mobile
- **Race condition en `logout()` (`AuthContext.tsx`):** `api.post('/auth/logout')` se ejecutaba sin esperar antes de `window.location.href = '/login'`, por lo que en redes móviles se cancelaba la petición antes de borrar la cookie `HttpOnly` `sm_session` y el middleware rebotaba de vuelta al dashboard mientras `DashboardShell` devolvía `null` (pantalla negra). Ahora `logout()` espera el borrado de sesión (con timeout máximo de 1,5 s), borra cookies con `SameSite=Lax; Secure; max-age=0` y navega con `window.location.replace('/login?logged_out=1')`.
- **Respaldo en middleware y shell (`middleware.ts`, `DashboardShell.tsx`, `Sidebar.tsx`):** `/login?logged_out=1` limpia explícitamente las cookies `sm_logged_in`, `sm_session` y `auth_token` en la respuesta del middleware y nunca rebota al dashboard; `DashboardShell` muestra un spinner limpio en lugar de `null` durante la redirección y el botón de salir cierra el cajón mobile antes de cerrar sesión.
- **Archivos:** `apps/web/src/context/AuthContext.tsx`, `apps/web/src/middleware.ts`, `apps/web/src/components/layout/DashboardShell.tsx`, `apps/web/src/components/layout/Sidebar.tsx`, `CHANGELOG.md`.

### `fix(billing-header-tabs-hierarchy)` (19:55) — Separar barra de pestañas y ordenar acciones en Facturación e Impuestos
- **Jerarquía visual limpia (`billing/page.tsx`):** separadas las 3 pestañas principales (*Comprobantes y ARCA*, *Posición Fiscal e Impuestos*, *Configuración Fiscal*) en una barra de pestañas dedicada con subrayado activo (`border-b-2`), evitando que se mezclen o envuelvan con los botones de acción.
- **Acciones agrupadas en el encabezado:** dejados los 3 accesos principales (*Proforma*, *Factura Manual*, *Paquete Contador*) + menú compacto **Herramientas...** (`Probar Factura + QR`, `Probar Remito`, `Libro IVA Digital .txt / Excel`), eliminando el botón duplicado de Libro IVA y el botón redundante de recargar.
- **Archivos:** `apps/web/src/app/(dashboard)/billing/page.tsx`, `CHANGELOG.md`.

### `feat(billing-manual-multi-select-proforma-dropdown-whatsapp)` (19:45) — Sumar movimientos con motivo "Varios" en Factura Manual, desplegable unificado con Proforma en Facturación ARCA y envío directo por WhatsApp
- **Factura Manual con selector de últimos movimientos (`AccountantPackModal.tsx`):** nuevo panel **"Sumar desde últimos movimientos"** que permite tildar varias ventas recientes, acumula el monto en vivo y ofrece la opción **"Usar motivo 'Varios' con el total sumado en un solo renglón"** (o desglosar cada movimiento), además del campo **WhatsApp (opcional)** y botón **"Emitir y WhatsApp"**.
- **Desplegable unificado + Proforma en Facturación ARCA (`billing/page.tsx`, `QuickProformaModal.tsx`):** reemplazados los 3 botones sueltos (`Remito`, `Fact. int.`, `Factura ARCA`) por una lista desplegable `CustomSelect` (**"Emitir comprobante..."**) en vista mobile y escritorio con las 4 opciones (**Factura ARCA A/B/C**, **Proforma / Presupuesto**, **Remito** y **Factura Interna**), más acceso directo **Proforma** en la barra superior.
- **Envío directo por WhatsApp al emitir cualquier comprobante (`billing/page.tsx`, `QuickProformaModal.tsx`, `AccountantPackModal.tsx`):** agregada la acción **WhatsApp** en los modales de **Factura ARCA**, **Remito**, **Factura Interna**, **Proforma** y **Factura Manual** (envía el PDF vía WhatsApp vinculado o abre WhatsApp directo con el detalle si no está vinculado). También se corrigió un bug donde *"Solo emitir"* en Factura ARCA abría igualmente la ventana de impresión.
- **Archivos:** `apps/web/src/components/billing/AccountantPackModal.tsx`, `apps/web/src/components/billing/QuickProformaModal.tsx`, `apps/web/src/app/(dashboard)/billing/page.tsx`, `CHANGELOG.md`.

### `fix(sidebar-employees-hr-tab-switch)` (19:38) — Corregir estado activo y cambio instantáneo entre Personal y Usuarios y Nómina y RRHH en el Sidebar
- **Sincronización con Keep-Alive (`Sidebar.tsx`, `employees/page.tsx`):** al hacer clic en **Personal y Usuarios** o **Nómina y RRHH**, ahora solo se resalta el ítem activo y se cambia de pestaña (`team` ↔ `attendance`) al instante vía evento `sm:employees-tab` aunque `/employees` esté montado en Keep-Alive.
- **Archivos:** `apps/web/src/components/layout/Sidebar.tsx`, `apps/web/src/app/(dashboard)/employees/page.tsx`, `CHANGELOG.md`.

### `fix(print-responsive-paper-size)` (19:35) — Adaptar impresión de Tickets y Facturas ARCA al 100% del ancho de la hoja real (58mm, 80mm y A4)
- **CSS `@media print` adaptable (`ticket-printer.ts`, `billing/page.tsx`):** reemplazado el `width: 72mm` fijo que dejaba el comprobante angosto sobre hojas A4 o desalineado en térmicas; ahora usa `box-sizing: border-box` y `width: 100%; max-width: 100%` en `@media print` con `@page` adaptado a 58mm, 80mm o A4.
- **Archivos:** `apps/web/src/lib/ticket-printer.ts`, `apps/web/src/app/(dashboard)/billing/page.tsx`, `CHANGELOG.md`.

### `feat(ux-settings-6-cards-arca-1click-proforma-supplier-filters)` (19:22) — Reordenar Configuración en 6 tarjetas, ARCA real + generador `.key`/`.csr` 1-clic + guardado parcial, Proformas desde POS/Inventario, Pedidos desde Clientes + alerta sin ruta, Unidad dual pieza/kg y filtro por proveedor
- **Configuración simplificada a 6 tarjetas (`settings/page.tsx`, `offline-device.ts`):** eliminadas *Rubro*, *Dispositivos vinculados* y los switches de teclado táctil y multi-offline (ahora todos los dispositivos operan offline por defecto). **Operación y Cobros** organiza sus opciones en **4 pestañas limpias** con ninguna seleccionada al entrar (*Operativa*, *Depósito y Morosidad*, *Medios de Pago y Billeteras*, *Precios y Cuotas*). *Mi Comercio y Apariencia* agrupa Colores y Horarios opcionales en acordeones.
- **Facturación ARCA completa + Contabilidad por archivo (`billing.routes.ts`, `afip-config.routes.ts`, `billing/page.tsx`, `AccountantPackModal.tsx`, `ArcaSetupTutorial.tsx`):**
  - `POST /api/billing/manual-invoice` conectado al flujo real `emitirComprobante()` de ARCA (CAE oficial, vencimiento, QR RG 4892 y cola automática) con múltiples renglones, alícuotas IVA por ítem, Concepto ARCA, Condición IVA RG 5616, Tipo Doc y Domicilio.
  - Mismos campos fiscales completos en **Emitir Factura ARCA normal**, **Factura Interna** y **Remito**, con botones directos **"Emitir e imprimir"** y botones **"Probar Factura + QR"** y **"Probar Remito"** (sin emitir ante ARCA).
  - Descarga individual `.xlsx` / `.txt` de cada documento contable + botón **"Imprimir resumen"**.
  - Generador en **1 clic de Clave Privada (`.key`) y Pedido (`.csr`)** (`POST /api/billing/afip-config/generate-csr`, sin OpenSSL) y **guardado parcial (borrador)** de configuración ARCA conservando archivos previos.
- **Proformas desde POS e Inventario y módulos alineados (`QuickProformaModal.tsx`, `Sidebar.tsx`, `module-registry.ts`, `employees/page.tsx`, `pos/page.tsx`, `inventory/page.tsx`):** eliminado *Presupuestos* del menú lateral y reemplazado por **"Proforma / Factura"** directo desde POS e Inventario; separados **Personal y Usuarios** y **Nómina y RRHH** 1 a 1 en el sidebar.
- **Flujo Clientes, Rutas, Unidad Dual y Proveedor (`clientes/page.tsx`, `clients.routes.ts`, `ClientQuickOrderModal.tsx`, `rutas/page.tsx`, `pedidos/page.tsx`, `ProductFormModal.tsx`, `products.routes.ts`):**
  - Pedidos creados únicamente desde **Clientes** (botón 1-clic `+ Pedido` en cada fila, sin cobro, con chips de categoría y navegación `↑`/`↓`+`Enter`); quitado *"Tomar pedido"* de Rutas.
  - Cartel de ruta asignada en cada cliente y **resaltado amarillo `Sin ruta`** para clientes sin ruta.
  - Nueva unidad visible directo en Básico: **`Pieza / Unidad (Stock en u. · Venta por kg)`** (stock en piezas, precio y listas de precios por kg).
  - Filtro por **Proveedor** (`?supplierId`) en **Inventario** y **POS**.
- **Archivos:** `apps/api/src/routes/afip-config.routes.ts`, `apps/api/src/routes/billing.routes.ts`, `apps/api/src/routes/clients.routes.ts`, `apps/api/src/routes/products.routes.ts`, `apps/web/src/app/(dashboard)/billing/page.tsx`, `apps/web/src/app/(dashboard)/clientes/page.tsx`, `apps/web/src/app/(dashboard)/employees/page.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/app/(dashboard)/pedidos/page.tsx`, `apps/web/src/app/(dashboard)/pos/page.tsx`, `apps/web/src/app/(dashboard)/rutas/page.tsx`, `apps/web/src/app/(dashboard)/settings/page.tsx`, `apps/web/src/components/billing/AccountantPackModal.tsx`, `apps/web/src/components/billing/QuickProformaModal.tsx`, `apps/web/src/components/clients/ClientQuickOrderModal.tsx`, `apps/web/src/components/inventory/ProductFormModal.tsx`, `apps/web/src/components/layout/Sidebar.tsx`, `apps/web/src/components/settings/ArcaSetupTutorial.tsx`, `apps/web/src/lib/module-registry.ts`, `apps/web/src/lib/offline-device.ts`, `CHANGELOG.md`.

### `fix(clients-loyalty-decouple-switches-unified-save)` (18:25) — Desacoplar Seguimiento de Clientes del Programa de Puntos con switches ON/OFF claros y guardado único
- **Guardado unificado (`HardwareOperationsCard.tsx`, `LoyaltySettingsCard.tsx`):** eliminado el botón duplicado `"Guardar configuración"` cuando el Programa de Puntos está dentro del modal de Clientes; ahora **"Guardar y cerrar"** persiste ambos estados (Seguimiento de clientes + Programa de Puntos/Reglas) en una sola acción vía `forwardRef`.
- **Switches visuales claros ON/OFF:** tanto **Seguimiento de clientes** como **Programa de Puntos y Recompensas** ahora usan switches reales (`Activado` / `Desactivado`); cuando Puntos está apagado se colapsa toda la configuración de reglas y premios.
- **UI limpia sin Puntos (`clientes/page.tsx`, `ClientHistoryDrawer.tsx`):** cuando el Programa de Puntos está desactivado, se ocultan la columna/badges de puntos, el botón *"Configurar Puntos"*, la tarjeta de saldo y el ajuste manual de puntos, dejando visible solo CRM, Cuenta Corriente, Ventas directas e historial de compras/pedidos.
- **Archivos:** `apps/web/src/components/settings/LoyaltySettingsCard.tsx`, `apps/web/src/components/settings/HardwareOperationsCard.tsx`, `apps/web/src/app/(dashboard)/clientes/page.tsx`, `apps/web/src/components/clients/ClientHistoryDrawer.tsx`, `CHANGELOG.md`.

### `feat(blocks-1-5-distributor-enterprise-pack)` (17:45) — Pack integral configurable (iOS/Safari, Tickets dobles, Pagos/POS ocultable, Pesables duales, Hojas de Carga/Ruta, Clientes 360°, Contabilidad, Portal Proveedor y Multi-Offline)
- **Bloque 1 (iOS/Safari y Configuración Base):**
  - Corregido `VirtualKeyboard.tsx` para iOS/Safari: eliminado el bloqueo `readOnly = true`, desactivado auto-reemplazo por defecto en iOS/Safari, agregado guard táctil y restauración garantizada de `inputmode` + switch en *Ajustes*.
  - Agregada impresión doble de tickets (`Tenant.ticketCopies: 1 | 2`: Original Cliente + Duplicado Comercio) en `ticket-printer.ts` y `PrintingSettingsCard.tsx`.
  - Agregados switches para activar/desactivar medios de pago (`Tenant.disabledPaymentMethods`), toggle **"Modo sin mostrador (ocultar POS)"** y **Perfiles rápidos de acceso para empleados** (*Cajero, Depósito, Repartidor, Encargado*) + acceso opcional a Rutas/Cta. Cte./Compras.
- **Bloque 2 (Inventario, Pesables Duales y Tienda Online):**
  - Agregadas **Ubicaciones de depósito opt-in** (`Tenant.storageLocations`, `Product.storageLocation`, preset *Secos · Cámara · Camión*).
  - Agregado modo dual **"Por pieza — peso variable"** (`Product.sellByPieceVariableWeight`, `estimatedPieceWeight`, `maxWeightMarginGrams`).
  - En `tienda/[slug]/page.tsx`, los productos pesables muestran aviso de *"Precio aproximado según peso real"* y cota superior *"Máximo estimado (+Xg): $Y"*.
- **Bloque 3 (Logística Cero Papel — Depósito, Pedidos y Rutas):**
  - Filtros temporales (`Hoy`, `7 días`, `30 días`, rango) y filtro por **Ruta / Zona** en `GET /api/menu/orders` y `pedidos/page.tsx`.
  - Nuevo `RouteLogisticsModal.tsx` + endpoints `GET /routes/:id/load-sheet`, `PATCH /routes/:id/orders/:orderId/weigh` y `POST /routes/:id/confirm-load`: **Hoja de Carga solo pesables interactiva** (carga peso real y recalcula monto en vivo), **Hoja de Carga completa por ubicación**, **Confirmación Admin**, **Hoja de Ruta completa**, **Etiquetas de bandeja/caja** e **Historial trazable**.
- **Bloque 4 (Clientes 360°, Venta Directa sin POS, Cuenta Corriente y Morosidad):**
  - Integrada **Cuenta Corriente**, alertas automáticas de morosidad (`Tenant.creditAlertDays`, `Tenant.creditAlertMaxAmount`), historial de tickets y **pagos parciales** directamente en `ClientHistoryDrawer.tsx` y en `RouteLogisticsModal.tsx`.
  - Nuevo compositor `ClientQuickOrderModal.tsx` + `POST /api/clients/:id/direct-order` para crear Pedidos o Ventas Directas + **Proforma** desde Clientes sin entrar al POS.
- **Bloque 5 (Contabilidad, Portal Proveedor, Rentabilidad y Multi-Offline):**
  - Nuevo `AccountantPackModal.tsx` + `POST /api/billing/manual-invoice` (facturación libre independiente sin stock) y `GET /api/billing/accountant-pack` (**Libro IVA Ventas/Compras, IIBB, Medios de Pago, Cuadro de Resultados, Excel multi-hoja y TXT Libro IVA Digital RG 4597**).
  - Nuevo **Portal en vivo para Proveedores** (`/proveedor/[token]`, público en `middleware.ts`, PIN opcional, filtros de fecha, exportación CSV, retiros al costo + columna **"Vendido en el período"**) activable desde `proveedores/page.tsx`.
  - Agregado `GET /api/stats/profitability` y tarjetas de **Ganancia neta por producto** y **Rentabilidad por zona/ruta** en `stats/page.tsx`.
  - Agregado toggle opt-in **"Múltiples dispositivos offline en simultáneo"** (`Tenant.multiOfflineEnabled`) respetado por `evaluateOfflinePermission`.
- **Migración:** `packages/database/prisma/migrations/20261228170500_distributor_enterprise_pack/migration.sql` (100% idempotente y retrocompatible).

### `fix(docker-dns-unique-api-alias)` (12:58) — Corregir colisión DNS de `api` en `dokploy-network` usando alias privado `prisma-pos-api`
- **Causa raíz confirmada en producción:** tanto Prisma POS como otro proyecto en el mismo servidor Dokploy (`trama-api`) tenían un servicio llamado `api` conectado a la red externa compartida `dokploy-network`. Al resolver `http://api:4000/api` desde el proxy `/backend-api` de `web`, Docker DNS redirigía el tráfico al otro contenedor (`trama-api`), devolviendo 404 y pantalla en blanco al entrar a las demos/panel.
- **Fix definitivo (`docker-compose.prod.yml`):** agregado alias DNS exclusivo `prisma-pos-api` en la red privada `default` del servicio `api` y actualizado `INTERNAL_API_URL` (`build.args` y `environment` de `web`) a `http://prisma-pos-api:4000/api`, eliminando de raíz cualquier colisión con otros proyectos de Dokploy.
- **Cookies `SameSite=Lax` (`auth.routes.ts`, `platform.routes.ts`):** agregado reconocimiento del host interno `prisma-pos-api` para garantizar cookies first-party `SameSite=Lax` vía `/backend-api`.
- **Archivos:** `docker-compose.prod.yml`, `apps/api/src/routes/auth.routes.ts`, `apps/api/src/routes/platform.routes.ts`, `CHANGELOG.md`.

### `fix(pre-demo-public-routes-samesite-internal-proxy)` (12:42) — Habilitar `/tienda`, `/reservas` y `/visor-cliente` públicos en middleware, `SameSite=Lax` garantizado vía proxy Docker y storefronts same-origin
- **Rutas públicas en middleware (`apps/web/src/middleware.ts`):** agregados `/tienda/[slug]`, `/reservas/[slug]` y `/visor-cliente` a `isPublic` para que visitantes sin sesión puedan abrir la Tienda Online, Reservas o Visor Cliente sin ser redirigidos a `/login`.
- **Cookie `SameSite=Lax` garantizada en proxy interno Docker (`auth.routes.ts`, `platform.routes.ts`):** reconocido el host interno `api:4000` / `localhost` / `127.0.0.1` proveniente del proxy `/backend-api` de Next.js para emitir siempre cookies first-party `SameSite=Lax` en Brave Shields y Safari ITP.
- **Storefronts 100% same-origin (`carta/[slug]/page.tsx`, `tienda/[slug]/page.tsx`, `reservas/[slug]/page.tsx`, `pedido-rapido/[token]/page.tsx`):** en navegador ahora usan `/backend-api` para evitar bloqueos cross-origin en Brave.
- **Archivos:** `apps/web/src/middleware.ts`, `apps/api/src/routes/auth.routes.ts`, `apps/api/src/routes/platform.routes.ts`, `apps/web/src/app/carta/[slug]/page.tsx`, `apps/web/src/app/tienda/[slug]/page.tsx`, `apps/web/src/app/reservas/[slug]/page.tsx`, `apps/web/src/app/pedido-rapido/[token]/page.tsx`, `CHANGELOG.md`.

### `fix(middleware-allow-backend-api)` (12:35) — Excluir `/backend-api/*` de `middleware.ts` para destrabar login, demos y endpoints públicos same-origin
- **Causa raíz (`apps/web/src/middleware.ts`):** `/backend-api` no figuraba en `ALWAYS_ALLOWED` ni en la exclusión de `config.matcher`, por lo que Next.js redirigía `POST /backend-api/auth/demo-login` y `POST /backend-api/auth/login` hacia `/login` antes de llegar al proxy de la API.
- **Fix aplicado:** agregado `'/backend-api'` a `ALWAYS_ALLOWED` y excluido `backend-api/` en `config.matcher`.
- **Archivos:** `apps/web/src/middleware.ts`, `CHANGELOG.md`.

### `fix(sw-bypass-api-no-response)` (12:27) — Evitar que el Service Worker intercepte APIs/orígenes externos y eliminar errores `FetchEvent` / `no-response`
- **Service Worker (`apps/web/src/sw.ts`):** envuelto `defaultCache` en `safeDefaultCache` para retornar `false` en cualquier request de distinto origen (`url.origin !== self.location.origin`), `/api/` o `/backend-api/`. Así las llamadas a la API pasan directo al navegador sin que Serwist `NetworkOnly` dispare `The FetchEvent ... resulted in a network error response` ni `Uncaught (in promise) no-response` cuando la red o un deploy devuelve error.
- **Archivos:** `apps/web/src/sw.ts`, `CHANGELOG.md`.

### `fix(brave-safari-same-origin-api-proxy-samesite-lax)` (12:15) — Compatibilidad total con Brave Shields, Safari ITP y Firefox Strict vía proxy same-origin `/backend-api` y cookies `SameSite=Lax`
- **Causa raíz en Brave:** las llamadas cross-origin desde `pos.crmprisma.com.ar` hacia `api-pos.crmprisma.com.ar` con cookies `SameSite=None` eran bloqueadas por Brave Shields (cookies de terceros).
- **Proxy same-origin en Next.js (`next.config.mjs`, `Dockerfile.web`, `docker-compose.prod.yml`):** agregado rewrite `/backend-api/:path*` hacia `http://api:4000/api/:path*` en red interna de Docker (fallback automático a `NEXT_PUBLIC_API_URL` en otros entornos), eliminando preflights CORS y habilitando `frame-src` para Google Maps y `geolocation=(self)` en `Permissions-Policy`.
- **Cliente same-origin (`api-base.ts`, `api.ts`, `platformApi.ts`, `RealtimeContext.tsx`, `plan-catalog.ts`, `page.tsx`, `BankTransferModal.tsx`, `inventory/page.tsx`, `sw.ts`):** las llamadas del navegador (REST + SSE) usan `/backend-api` en el mismo origen y Serwist marca `/backend-api/` como `NetworkOnly`.
- **Cookies first-party `SameSite=Lax` (`auth.routes.ts`, `platform.routes.ts`):** `sm_session` y `sm_platform_session` se emiten con `SameSite=Lax` cuando el request entra same-origin (con fallback `SameSite=None` retrocompatible para llamadas cross-origin).
- **Archivos:** `apps/web/src/lib/api-base.ts`, `apps/web/next.config.mjs`, `Dockerfile.web`, `docker-compose.prod.yml`, `apps/web/src/lib/api.ts`, `apps/web/src/lib/platformApi.ts`, `apps/web/src/context/RealtimeContext.tsx`, `apps/web/src/lib/plan-catalog.ts`, `apps/web/src/app/page.tsx`, `apps/web/src/components/billing/BankTransferModal.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/sw.ts`, `apps/api/src/routes/auth.routes.ts`, `apps/api/src/routes/platform.routes.ts`, `CHANGELOG.md`.

### `perf(api-db-web-lite-products-fefo-index-expiry-ocr-debounce)` (11:43) — Optimización integral de rendimiento (índice FEFO, `/products?lite=true`, OCR sin Base64, cron sin N+1 y debounce de borradores)
- **Índice compuesto FEFO/FIFO (`schema.prisma`, `20261228114500_purchase_item_fefo_index`):** agregado índice idempotente `purchase_items(productId, isDepleted, expiryDate)` para acelerar el descuento automático FEFO en ventas POS y el desglose de lotes en Inventario.
- **Payloads livianos en API (`products.routes.ts`, `ocr.routes.ts`, `rutas/page.tsx`, `cotizaciones/page.tsx`):** agregado `GET /api/products?lite=true` (omite `imageUrl` Base64, descripción, modificadores y lotes; usado ahora por Rutas/Preventa y Presupuestos para reducir ~80–95% el payload) y excluido `imageBase64`/`rawOcrText` del listado `GET /api/ocr/history`.
- **Cron de vencimientos sin N+1 (`expiry-cron.ts`):** reemplazadas las 4 ventanas solapadas + N+1 `findFirst`/`create` por 3 queries agrupadas (`findMany` 60d + existentes + `createMany`), filtrando únicamente comercios con `hasExpiry: true`.
- **Frontend más fluido (`pos/page.tsx`, `rutas/page.tsx`):** debounce de `250 ms` + flush inmediato en `beforeunload` para los borradores en `localStorage`, memoización de `filteredPresaleProducts` y conteo en 1 pasada de pestañas de Rutas.
- **Archivos:** `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20261228114500_purchase_item_fefo_index/migration.sql`, `apps/api/src/routes/products.routes.ts`, `apps/api/src/routes/ocr.routes.ts`, `apps/api/src/services/expiry-cron.ts`, `apps/web/src/app/(dashboard)/rutas/page.tsx`, `apps/web/src/app/(dashboard)/cotizaciones/page.tsx`, `apps/web/src/app/(dashboard)/pos/page.tsx`, `CHANGELOG.md`.

### `feat(product-list-margin-pct-persistent-pos-route-drafts)` (11:25) — Porcentaje puntual por producto/lista (`ProductPrice.marginPct`), borradores persistentes en POS y Preventa (Rutas) y responsividad móvil de paradas
- **Porcentaje puntual por producto por lista (`schema.prisma`, `20261228113000_product_price_margin_pct`, `products.routes.ts`, `sales.routes.ts`, `menu.routes.ts`, `ProductFormModal.tsx`, `inventory/page.tsx`, `pos/page.tsx`, `rutas/page.tsx`):**
  - Agregada columna idempotente `product_prices.marginPct` (`DECIMAL(6,2)`).
  - En *Inventario → Precios*, cada lista ahora permite cargar **`% puntual`** (calculado en vivo sobre Costo o Precio según `baseSource` de la lista) **o** **`$ fijo`**, respetado de forma unificada en **POS**, **Tienda Online**, **API de ventas** y **Rutas (Preventa)**.
- **Borrador persistente completo en POS (`pos/page.tsx`):** auto-guardado en `localStorage` aislado por comercio (`sm_pos_draft:${tenantId}`) de carrito, cliente, recompensa/puntos, lista de precios, descuento, medio de pago, notas, efectivo recibido, promociones, vales, datos ARCA, despacho/envío y mesa; se restaura automáticamente al volver o reabrir la pestaña y se limpia al concretar o vaciar la venta.
- **Borrador persistente en Preventa + responsividad móvil de paradas (`rutas/page.tsx`):** auto-guardado por parada (`sm_route_presale_drafts:${tenantId}`) con indicador **`Seguir pedido (N)`** en la tarjeta cuando hay una preventa a medias; ocultados *Subir/Bajar* en paradas únicas y alineados *WhatsApp* + *Tomar pedido* en grilla simétrica de 2 columnas en móvil.
- **Archivos:** `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20261228113000_product_price_margin_pct/migration.sql`, `apps/api/src/routes/products.routes.ts`, `apps/api/src/routes/sales.routes.ts`, `apps/api/src/routes/menu.routes.ts`, `apps/web/src/components/inventory/ProductFormModal.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/app/(dashboard)/pos/page.tsx`, `apps/web/src/app/(dashboard)/rutas/page.tsx`, `CHANGELOG.md`.

### `feat(rutas-presale-minipos-1viewport)` (10:53) — Rediseño del modal de Preventa en Rutas estilo Mini-POS en 1 viewport (2 cols en PC/tablet + 2 pestañas en móvil)
- **Layout 1 viewport sin desbordes (`rutas/page.tsx`):**
  - Cabecera compacta con cliente, selector de **Lista de precios** inline y botón de ayuda **`?`** desplegable (evitando ocupar altura fija en cada apertura).
  - **Escritorio / Tablet (`md+`, `max-w-4xl`):** 2 columnas fijas lado a lado — **Catálogo** (izquierda, con buscador, stock y etiqueta de tienda si es producto de red) y **Pedido actual** (derecha, con stepper rápido `− 1 +`, precio unitario editable, observaciones, total y botones *Cobrar en POS* / *Crear Pedido*).
  - **Móvil (`< md`):** 2 pestañas limpias (**`Catálogo`** | **`Pedido (N)`**) con barra inferior rápida *Ver pedido* y total en vivo.
- **Archivos:** `apps/web/src/app/(dashboard)/rutas/page.tsx`, `CHANGELOG.md`.

### `fix(rutas-presale-modal-responsive-pricelists-zindex)` (10:41) — Modal de Preventa responsive con explicación en Rutas y fix de `z-index` en `PriceListsModal`
- **Modal de Preventa / Tomar pedido (`rutas/page.tsx`):** agregado badge `PREVENTA`, recuadro breve explicando *Crear Pedido* vs *Cobrar en POS*, eliminación del botón duplicado de crear lista, grilla scrolleable de productos (`1` col móvil / `2` cols escritorio), bottom-sheet móvil (`max-h-[92dvh]`), etiquetas `Cant.`/`Precio unit.` en móvil y botones finales simétricos.
- **Fix de superposición de modales (`PriceListsModal.tsx`, `ExportPriceListsModal.tsx`):** subidos a `z-[95]` y `z-[96]` respectivamente para que al abrir *Crear lista de precios* desde el modal de Preventa (`z-[85]`) aparezca siempre por encima y nunca quede oculto detrás del backdrop.
- **Archivos:** `apps/web/src/app/(dashboard)/rutas/page.tsx`, `apps/web/src/components/inventory/PriceListsModal.tsx`, `apps/web/src/components/inventory/ExportPriceListsModal.tsx`, `CHANGELOG.md`.

### `feat(landing-modules-sticky-custom-plan-no-empty-cell)` (10:17) — Módulos actualizados en landing, eliminación de huecos grises y barra sticky con total en vivo en Plan Personalizado
- **Módulos explicativos actualizados (`page.tsx`, `landing-feature-search.ts`):** sumados *Rutas de Reparto y Preventa (con Google Maps)* y *Listas de Precios Dinámicas (s/ Precio o s/ Costo)* en `#modulos` y en el buscador inteligente de funciones; actualizadas las descripciones de POS (pagos mixtos + modo offline), Lotes FEFO/FIFO, Presupuestos Proforma, ARCA offline + Libro IVA + guía paso a paso, Fidelización, Tienda Online y Multi-Sucursal/Franquicias (red dinámica en vivo).
- **Cero bloques grises vacíos (`page.tsx`):** en la grilla `gap-px` de `#modulos`, cuando una pestaña tiene cantidad impar de tarjetas, la última ocupa automáticamente 2 columnas (`md:col-span-2`).
- **Total en vivo sticky en Plan Personalizado (`CustomPlanBuilder.tsx`, `page.tsx`):** agregada barra flotante `sticky bottom-3` con total estimado en tiempo real (`Base + N módulos`), tip de ahorro, WhatsApp y CTA *Contratar* mientras se scrollea; migrado `overflow-x-hidden` → `overflow-x-clip` en el root de la landing para soporte nativo de `position: sticky`.
- **Archivos:** `apps/web/src/app/page.tsx`, `apps/web/src/lib/landing-feature-search.ts`, `apps/web/src/components/billing/CustomPlanBuilder.tsx`, `CHANGELOG.md`.

## 2026-12-27

### `feat(arca-setup-tutorial-file-upload)` (22:22) — Tutorial paso a paso para configurar ARCA (ex AFIP) y carga directa de archivos `.crt` / `.key`
- **Guía desplegable paso a paso (`ArcaSetupTutorial.tsx`):** agregado tutorial integrado en *Configuración → Facturación ARCA* con los 5 pasos para operar en producción (alta de Punto de Venta Web Services, comandos OpenSSL copiables precargados con el CUIT/nombre del comercio, descarga del Certificado X.509 `.crt`, autorización obligatoria de `wsfe` en Administrador de Relaciones y prueba de conexión).
- **Carga directa de archivos PEM (`settings/page.tsx`):** agregados botones *Subir archivo `.crt` / `.pem`* y *Subir archivo `.key` / `.pem`* para leer y cargar automáticamente el contenido de los archivos sin abrirlos manualmente.
- **Archivos:** `apps/web/src/components/settings/ArcaSetupTutorial.tsx`, `apps/web/src/app/(dashboard)/settings/page.tsx`, `CHANGELOG.md`.

### `fix(inventory-mobile-header-buttons-dropdown)` (21:40) — Limpieza del header de Inventario en móvil (sin botón recargar, grilla simétrica y dropdown `Herramientas` alineado)
- **Header de Inventario (`inventory/page.tsx`):** eliminado el botón de recargar (`RefreshCw`), reordenados los botones en móvil (`Herramientas` + `Importar / Exportar` en 2 columnas parejas y `+ Nuevo producto` a ancho completo) y corregida la alineación del menú desplegable de `Herramientas` (`left-0 sm:left-auto sm:right-0`) para que no se pegue ni se corte contra el borde izquierdo en teléfonos.
- **Archivos:** `apps/web/src/app/(dashboard)/inventory/page.tsx`, `CHANGELOG.md`.

### `feat(rutas-collapsible-stops-tablet-xl-cards)` (21:23) — Paradas desplegables en móvil en Rutas y tarjetas responsivas hasta `xl` (tablets/laptops chicas) en Inventario y Franquicias
- **Paradas desplegables en móvil (`rutas/page.tsx`):** en pantallas `< sm` las paradas de una ruta arrancan minimizadas mostrando solo nombre, monto/badge, dirección en 1 línea y flechita; al tocar una parada se despliegan sus acciones y controles (editar dirección, notas, subir/bajar/quitar, WhatsApp, Tomar pedido, Ir/Mapa y Completada). En `sm+` permanecen siempre visibles.
- **Breakpoint `xl` para tablas anchas (`inventory/page.tsx`, `franquicias/page.tsx`):** en tablets y laptops chicas (`768px–1279px` con Sidebar abierto), las tablas de 6–7 columnas se reemplazaron por tarjetas compactas (en Inventario, grilla de 2 columnas en `sm–lg` y 1 columna en móvil), reservando la tabla completa para `xl+` (`1280px+`).
- **Archivos:** `apps/web/src/app/(dashboard)/rutas/page.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/app/(dashboard)/franquicias/page.tsx`, `CHANGELOG.md`.

### `feat(inventory-mobile-compact-cards-store-arrows)` (21:09) — Tarjetas móviles compactas individuales y flechitas `<`/`>` en filtro de Tiendas en Inventario
- **Flechitas `<` / `>` en filtro de Tiendas (`inventory/page.tsx`):** reemplazada la barra de scroll visible en la tira de tiendas por `no-scrollbar` + botones `<` / `>` automáticos (mismo patrón que la tira de categorías).
- **Tarjetas móviles individuales y compactas (`inventory/page.tsx`):** cada producto pasa a renderizarse como tarjeta separada (`space-y-2`, borde propio) en 2 filas compactas (~50% menos altura), con foto + nombre/SKU/categoría y precio/stock en la fila 1, y origen/lotes/red + acciones en la fila 2.
- **Archivos:** `apps/web/src/app/(dashboard)/inventory/page.tsx`, `CHANGELOG.md`.

### `feat(rutas-0ms-optimistic-mobile-cards-inventory-franchise-sales-expenses)` (20:54) — UI optimista 0 ms en Rutas + vistas móviles en tarjetas para Inventario, Franquicias, Ventas y Gastos
- **Rutas sin latencia (`rutas/page.tsx`, `routes.routes.ts`):** aplicadas actualizaciones optimistas (0 ms con rollback automático si falla la red) al eliminar paradas, cambiar estado de ruta, iniciar ruta, marcar/reabrir paradas, renombrar ruta, cambiar lista de precios, editar dirección inline y eliminar ruta. En backend, `DELETE /api/routes/:id/stops/:stopId` pasó a 1 sola query atómica (`deleteMany`) y la sincronización de dirección hacia `Client` a fire-and-forget.
- **Inventario móvil en tarjetas (`inventory/page.tsx`):** agregada vista móvil en tarjetas (`md:hidden`) con foto, nombre, badge de origen (`Propio` / tienda vinculada), SKU, categoría, precio, stock, total de red, botón de lotes y acciones (`Foto`, `Editar`, `Eliminar` / `En vivo`), manteniendo la tabla en escritorio (`hidden md:block`); barra de filtro por tienda con scroll horizontal limpio y paginación responsiva.
- **Franquicias móvil en tarjetas (`franquicias/page.tsx`):** agregadas tarjetas móviles (`md:hidden`) para *Sucursales* (con badge `Central`/`SUC-02` sin cortes de línea y botón *Entrar a operar*) y *Liquidación de Regalías*, más KPIs compactos sin desbordes.
- **Ventas y Gastos móviles en tarjetas (`ventas/page.tsx`, `gastos/page.tsx`):** agregadas tarjetas móviles (`md:hidden`) para evitar scroll horizontal en teléfonos en ambas pantallas operativas.
- **Archivos:** `apps/web/src/app/(dashboard)/rutas/page.tsx`, `apps/api/src/routes/routes.routes.ts`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/app/(dashboard)/franquicias/page.tsx`, `apps/web/src/app/(dashboard)/ventas/page.tsx`, `apps/web/src/app/(dashboard)/gastos/page.tsx`, `CHANGELOG.md`.

### `feat(rutas-inline-rename-pricelist-end-node-mobile)` (20:35) — Renombrado inline de rutas, cambio de lista de precios en vivo, cierre `Fin del recorrido` y mejoras de responsividad móvil
- **Renombrado inline (`rutas/page.tsx`):** doble clic en el título de la ruta en cualquier estado (o clic/toque directo cuando está desplegada) abre edición inline con guardado vía `PATCH /api/routes/:id` (`Enter` / blur) y cancelación con `Esc`.
- **Lista de precios editable en vivo (`rutas/page.tsx`):** selector `CustomSelect` directo en la barra de controles de cada ruta para cambiar entre *Precio base* y cualquier lista de precios del comercio (más botón rápido *Ver precios* o *+ Crear lista de precios*).
- **Nodo de cierre `Fin del recorrido` (`rutas/page.tsx`):** la línea vertical del timeline ahora cierra exactamente en el pin final (sin sobresalir), muestra el resumen de paradas completadas + regreso al local, pasa a verde al completar el 100% e incluye botón *Finalizar ruta* cuando está *En curso*.
- **Responsividad móvil (`rutas/page.tsx`):** pestañas superiores en grilla simétrica de 3 columnas, barra de controles sin espacios vacíos, acciones principales en grilla de 2 columnas y botón *Completada* a ancho completo en móvil.
- **Archivos:** `apps/web/src/app/(dashboard)/rutas/page.tsx`, `CHANGELOG.md`.

### `fix(plan-catalog-has-routes)` (20:22) — Incluir `hasRoutes` en `PLAN_CATALOG` (`PRO: true`) y destrabar `FLUJO-08` en CI
- **Bug real detectado por `FLUJO-08` (`apps/api/src/lib/plan-catalog.ts`):** `PLAN_CATALOG.PRO.features` no incluía `hasRoutes: true`, provocando que cuentas/demos creadas desde `PLAN_CATALOG.PRO` recibieran `403 Módulo no disponible en tu plan` al acceder a `/api/routes`. Agregado `hasRoutes` a `PlanTierDefinition`, `BASIC`/`PLUS` (`false`) y `PRO` (`true`).
- **Archivos:** `apps/api/src/lib/plan-catalog.ts`, `CHANGELOG.md`.

### `fix(api-logger-pino-http-ci)` (18:59) — Reemplazar `pino-http` por middleware HTTP directo sobre `pino` y destrabar CI (`integration.e2e.test`)
- **Causa raíz del fallo en CI (`apps/api/src/lib/logger.ts`):** `pino-http` fallaba en runtime con `TypeError: logger[stringifySym] is not a function` por incompatibilidad de símbolos internos con `pino@10` al procesar `customProps` en `res.on('finish')`, disparando `uncaughtException` y terminando el proceso de `integration.e2e.test.js` con `exitCode: 1`.
- **Fix aplicado (`apps/api/src/lib/logger.ts`, `apps/api/src/index.ts`):** reemplazado `pino-http` por un middleware Express liviano directo sobre `pino` (mismos campos estructurados `requestId`, `tenantId`, `userId`, `role`, método, URL, `statusCode` y `durationMs`, omitiendo `/health`) y agregado `console.error` visible en `NODE_ENV === 'test'` dentro de `uncaughtException`/`unhandledRejection` para que CI nunca oculte trazas de error.
- **Archivos:** `apps/api/src/lib/logger.ts`, `apps/api/src/index.ts`, `CHANGELOG.md`.

### `feat(quality-observability-exceljs-strict-ts-routes-collapsed)` (18:51) — Rutas minimizadas por defecto, TypeScript estricto en API, migración `xlsx`→`exceljs`, ESLint en CI, tests ampliados (API + Playwright) y observabilidad (Pino + Sentry/GlitchTip opt-in)
- **Rutas minimizadas por defecto (`rutas/page.tsx`):** al cargar el listado de rutas, `selectedId` permanece en `null` para mostrar todas las hojas de ruta colapsadas hasta que el usuario despliegue una (o cree/use plantilla o abra desde notificación).
- **TypeScript estricto en API (`apps/api/tsconfig.json`, `auth.ts`, `tenant.middleware.ts`, `billing.routes.ts`, `menu.routes.ts`):** activados `strictNullChecks: true` y `noImplicitAny: true`, reforzado el guard de `tenantId` en `tenantGuard` y corregidos 2 posibles crashes por `null` en emisión de notas de crédito (`origDoc.invoiceNumber ?? 0`) y credenciales MP QR.
- **Migración completa `xlsx` → `exceljs` + `axios` actualizado (`excel-io.ts` y 7 pantallas/modales):** eliminado `xlsx` (vulnerable sin parche) y centralizada toda lectura/escritura `.xlsx` y `.csv` en `apps/web/src/lib/excel-io.ts` con lazy-load dinámico.
- **ESLint en Web y CI (`apps/web/eslint.config.mjs`, `.github/workflows/ci.yml`):** incorporado ESLint 9 con `eslint-config-next/core-web-vitals` y paso automático `Lint Web (ESLint)` en GitHub Actions.
- **Tests ampliados (`integration.e2e.test.ts`, `playwright.config.ts`, `e2e/smoke.spec.ts`):** agregados `FLUJO-06` (pagos mixtos `SalePayment` + Cuenta Corriente), `FLUJO-07` (compras con lotes + descuento automático FEFO) y `FLUJO-08` (lista de precios `baseSource: COST` + rutas de reparto), más configuración y smoke tests Playwright en `apps/web`.
- **Observabilidad 100% opt-in (`apps/api/src/lib/logger.ts`, `apps/api/src/lib/sentry.ts`, `apps/web/src/lib/sentry.ts`, `index.ts`, `providers.tsx`, `global-error.tsx`, `(dashboard)/error.tsx`, `.env.example`, `docker-compose.prod.yml`, `Dockerfile.web`):** logs JSON estructurados con Pino (redacción automática de tokens/cookies/claves/certificados, `requestId` y `tenantId`) e integración opcional con Sentry Cloud / GlitchTip self-hosted sin impacto si los DSN no están configurados.
- **Archivos:** `apps/web/src/app/(dashboard)/rutas/page.tsx`, `apps/api/tsconfig.json`, `apps/api/src/middleware/auth.ts`, `apps/api/src/middleware/tenant.middleware.ts`, `apps/api/src/routes/billing.routes.ts`, `apps/api/src/routes/menu.routes.ts`, `apps/api/src/lib/logger.ts`, `apps/api/src/lib/sentry.ts`, `apps/api/src/index.ts`, `apps/api/src/__tests__/integration.e2e.test.ts`, `apps/api/package.json`, `apps/web/src/lib/excel-io.ts`, `apps/web/src/lib/sentry.ts`, `apps/web/src/components/providers.tsx`, `apps/web/src/app/global-error.tsx`, `apps/web/src/app/(dashboard)/error.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/components/billing/FiscalPositionPanel.tsx`, `apps/web/src/components/billing/IvaDigitalExportModal.tsx`, `apps/web/src/components/inventory/ExportPriceListsModal.tsx`, `apps/web/src/components/settings/TenantBackupCard.tsx`, `apps/web/src/components/ui/EntityExcelImportModal.tsx`, `apps/web/src/lib/smart-excel-import.ts`, `apps/web/eslint.config.mjs`, `apps/web/playwright.config.ts`, `apps/web/e2e/smoke.spec.ts`, `apps/web/package.json`, `.github/workflows/ci.yml`, `.env.example`, `docker-compose.prod.yml`, `Dockerfile.web`, `package-lock.json`, `CHANGELOG.md`.

### `feat(offline-queue-drawer-billing-filter-ci-select-guard)` (18:02) — Visor de cola offline, aviso ARCA post-sync con filtro rápido, ventas offline en `/ventas` y guardia de `<select>` en CI
- **Visor de cola offline (`ConnectivityIndicator.tsx`, `sync-manager.ts`):** la pastilla superior ahora es interactiva y abre un modal con el detalle de las ventas/facturas guardadas en IndexedDB (`OFF-...`, fecha, método, unidades, total, badge *"Pendiente ARCA"*, estado de sincronización, errores y botón *"Sincronizar ahora"* / descarte seguro de fallidas).
- **Cierre del ciclo ARCA post-offline (`sync-manager.ts`, `ConnectivityIndicator.tsx`, `billing/page.tsx`):** al sincronizar ventas offline que tenían factura solicitada, se dispara `sm:offline-arca-synced` y aparece un toast con acción directa **"Ir a Facturación"** (`/billing?filter=pending-arca`). En `/billing` se sumaron filtros rápidos (*Todos*, *Facturadas*, *Pendientes ARCA*, *Sin comprobante*).
- **Ventas offline visibles en `/ventas` (`ventas/page.tsx`):** muestra arriba del historial las ventas locales pendientes en IndexedDB con etiquetas *"Offline · Pendiente"* y *"Pendiente ARCA"*, más botón de sincronización directa al recuperar señal.
- **Guardia anti-`<select>` nativo en CI (`.github/workflows/ci.yml`):** paso automático `Forbid native <select> elements in Web` que falla el workflow si se introduce cualquier `<select>` nativo en `apps/web/src`.
- **Archivos:** `.github/workflows/ci.yml`, `apps/web/src/lib/sync-manager.ts`, `apps/web/src/components/layout/ConnectivityIndicator.tsx`, `apps/web/src/app/(dashboard)/billing/page.tsx`, `apps/web/src/app/(dashboard)/ventas/page.tsx`, `CHANGELOG.md`.

### `ci(actions-node24)` (17:46) — Actualizar `actions/checkout` y `actions/setup-node` a `v6` en GitHub Actions
- **Sin warning de Node.js 20 deprecado (`.github/workflows/ci.yml`):** actualizados `actions/checkout@v4` y `actions/setup-node@v4` a `@v6` (runtime nativo Node.js 24) manteniendo `node-version: 20` para el build y los tests del proyecto.
- **Archivos:** `.github/workflows/ci.yml`, `CHANGELOG.md`.

### `feat(ui-custom-select-ci-fix)` (17:41) — Migración global de `<select>` nativos a `CustomSelect`, regla permanente en `AGENTS.md` y fix de CI en `FLUJO-03`
- **Cero `<select>` nativos en todo el sitio (56 selectores en 29 archivos):** reemplazados todos los `<select>` HTML nativos por `CustomSelect` (`@/components/ui/CustomSelect`) en el panel del comercio (`ecommerce`, `pos`, `abonos`, `audit`, `carta`, `compras/scan`, `cuenta-corriente`, `gastos`, `pedidos`, `promociones`), modales y componentes (`PriceListsModal`, `ProductFormModal`, `ExportPriceListsModal`, `BarcodeLabelsModal`, `BusinessSetupWizard`, `PosClientLoyaltyBox`, `PosDivideBillModal`, `PosSplitPaymentModal`, `BulkPriceModal`, `RecipeModifiersEditor`, `PricingRulesCard`, `SupplierAccountModal`, `EntityExcelImportModal`), `/platform` (`logs`, `tenants`, `tenants/[id]`) y páginas públicas (`carta/[slug]`, `tienda/[slug]`, `reservas/[slug]`). Verificado con `git grep -n "<select\b" apps/web/src` (0 coincidencias).
- **Regla permanente en `AGENTS.md`:** agregada Sección 4 prohibiendo `<select>` / `<option>` nativos y exigiendo `CustomSelect` / `CustomMultiSelect` en todos los chats futuros.
- **Fix de CI (`apps/api/src/routes/billing.routes.ts`):** los endpoints `/emit/:saleId` y `/credit-note/:documentId` ahora permiten simulación únicamente cuando `process.env.NODE_ENV === 'test'`, destrabando `FLUJO-03` en GitHub Actions sin relajar la validación obligatoria `ARCA_NOT_VERIFIED` en producción y desarrollo.
- **Archivos:** `AGENTS.md`, `apps/api/src/routes/billing.routes.ts`, 29 archivos en `apps/web/src/` (panel, modales, platform y páginas públicas), `CHANGELOG.md`.

### `feat(offline-arca-banners-toasts)` (11:42) — Facturación ARCA offline imprimible, estado "Pendiente de facturar", banners cerrables y silencio de errores de carga sin red
- **Facturación ARCA offline con impresión en el acto (`pos/page.tsx`, `ticket-printer.ts`, `sync-manager.ts`):** permite solicitar/emitir factura A/B/C estando sin conexión (tanto con facturación automática como desde el panel post-venta), adjuntando el intent `billing` a la venta pendiente en IndexedDB (`db.pendingSales`) para envío automático a ARCA al volver internet. Genera un comprobante provisorio imprimible en 58mm/80mm/A4 y PDF con leyenda destacada *"PENDIENTE DE FACTURAR EN ARCA — COMPROBANTE PROVISORIO (SIN CAE)"*.
- **Indicadores de "Pendiente de facturar en ARCA" (`useConnectivityStatus.ts`, `ConnectivityIndicator.tsx`, `pos/page.tsx`, `billing/page.tsx`):** el hook de conectividad ahora consulta en tiempo real las ventas y facturas offline pendientes en IndexedDB (`pendingSales` / `pendingInvoices`), mostrando carteles y badges claros de *"Pendiente de facturar en ARCA"* en el POS, en la barra superior y en el módulo de Facturación (incluyendo ventas con `invoiceStatus === 'PENDING'`).
- **Banners sin conexión unificados y cerrables (`OfflineBanner.tsx`, `pos/page.tsx`):** `OfflineBanner` se oculta en `/pos` para evitar el doble banner apilado y ambos carteles incorporan botón cerrar (`×`) con reinicio automático si la red vuelve y cae nuevamente.
- **Sin spam de toasts offline (`offline-toast-guard.ts`, `providers.tsx`):** guardia global sobre `toast.error` que suprime automáticamente mensajes repetitivos de carga fallida (`"Error al cargar..."`, `"No se pudo cargar..."`, `"Network Error"`) cuando `!navigator.onLine`, conservando alertas por acciones manuales que requieren red (ej. QR Mercado Pago).
- **Archivos:** `apps/web/src/lib/offline-toast-guard.ts`, `apps/web/src/components/providers.tsx`, `apps/web/src/components/pwa/OfflineBanner.tsx`, `apps/web/src/components/layout/ConnectivityIndicator.tsx`, `apps/web/src/hooks/useConnectivityStatus.ts`, `apps/web/src/lib/sync-manager.ts`, `apps/web/src/lib/ticket-printer.ts`, `apps/web/src/app/(dashboard)/pos/page.tsx`, `apps/web/src/app/(dashboard)/billing/page.tsx`, `CHANGELOG.md`.

### `feat(barcode-purchases-inventory-smart-scan)` (02:39) — Campo Código de barras en Compras y escaneo global inteligente en Inventario y Compras (con sobreescritura directa en el campo)
- **Compras (`compras/page.tsx`):** agregados campos **SKU** y **Código de barras** en *Producto nuevo* dentro de una orden de compra (`newProduct.barcode`), búsqueda por código de barras en el selector de productos y escaneo global dentro del modal (si el producto ya existe suma `+1` a la orden; si es nuevo crea la línea con el código precargado).
- **Inventario (`inventory/page.tsx`, `ProductFormModal.tsx`):** agregado listener global de código de barras en Inventario que abre directamente el producto escaneado para editarlo (o abre *Nuevo producto* con el código precargado si no existe).
- **Sobreescritura segura en campos de código de barras:** los inputs de `Código de barras` (en Inventario y Compras) llevan `data-barcode-field="true"`, seleccionan su contenido al hacer foco y bloquean `Enter`, permitiendo escanear adentro del campo para sobreescribir el código sin disparar navegación ni enviar el formulario.
- **Archivos:** `apps/web/src/components/inventory/ProductFormModal.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/app/(dashboard)/compras/page.tsx`, `CHANGELOG.md`.

### `feat(pos-global-barcode-scanner)` (02:27) — Lector de códigos de barras profesional en POS (escucha global, `barcode`/variantes y feedback sonoro)
- **Escucha global sin foco (`pos/page.tsx`):** el POS detecta ráfagas rápidas de pistolas lectoras USB/Bluetooth (< 80 ms entre teclas + `Enter`) aunque el cursor no esté en el buscador, sumando `+1` unidad si el producto ya está en el carrito o agregando la nueva línea al instante.
- **Búsqueda completa por `barcode`, `variant.barcode`, `sku` y balanza EAN-13:** agregado `barcode` a `Product`, al filtro del buscador y al procesador unificado `handleBarcodeScan` (si el código corresponde a una variante, la agrega directo sin abrir el selector).
- **Feedback sonoro y visual:** beep corto con Web Audio API + toast discreto (`+1 Producto (×2)`), y beep grave + aviso si el código no existe o el producto está agotado.
- **Archivos:** `apps/web/src/app/(dashboard)/pos/page.tsx`, `CHANGELOG.md`.

### `fix(categories-tags-instant-delete)` (02:12) — Eliminación instantánea de categorías y etiquetas sin duplicados ni reapariciones
- **Categorías propias por defecto (`categories.routes.ts`):** `GET /api/categories` vuelve a devolver por defecto solo las categorías propias del comercio (evitando duplicados y categorías ajenas de otra tienda en *Nuevo/Editar producto* que fallaban con 404 y reaparecían); `?includeNetwork=true` queda disponible deduplicado por nombre para vistas de red. `auditLog` en `DELETE /api/categories/:id` pasa a fire-and-forget para eliminar el delay.
- **Etiquetas sin reaparición al borrar la última (`product-tags.ts`, `inventory/page.tsx`):** agregado marcador interno `EMPTY_TAGS_SENTINEL` para que, cuando el usuario elimina todas sus etiquetas, no vuelvan a reaparecer las sugeridas por defecto, junto con invalidación inmediata de caché GET en `/categories` (`invalidateApiCache`).
- **Archivos:** `apps/api/src/routes/categories.routes.ts`, `apps/web/src/lib/product-tags.ts`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `CHANGELOG.md`.

### `feat(fefo-lots-purchases-margin-default-cost-list)` (01:52) — Trazabilidad automática de lotes FEFO/FIFO (Compras→Inventario→POS), recálculo de margen en Compras y modo inteligente de Lista por defecto sobre Costo
- **Descuento automático de lotes FEFO/FIFO (`menu-stock.ts`, `sales.routes.ts`):** al registrar una venta en el POS, `deductPurchaseLotsFefoTx` descuenta automáticamente `PurchaseItem.remainingQuantity` ordenando primero por fecha de vencimiento más próxima (FEFO) y luego por compra más antigua (FIFO), sin requerir pasos manuales del cajero y sin afectar productos sin lotes.
- **Desglose de lotes activos en Inventario (`products.routes.ts`, `inventory/page.tsx`):** `GET /api/products` adjunta `activeLots` en 1 sola query agrupada (sin N+1). Los productos con lotes activos muestran un badge interactivo **`N lote(s)`** que abre el desglose con nº de lote, cantidad restante, vencimiento (con alerta visual si vence pronto o venció), costo real del lote y fecha de compra.
- **Recálculo opcional de precio de venta manteniendo margen en Compras (`purchases.routes.ts`, `compras/page.tsx`):** agregado checkbox opcional *"Recalcular automáticamente el precio de venta manteniendo el margen actual"* (`recalculateSalePriceByMargin`) al cargar una compra para actualizar precios manuales cuando sube el costo del proveedor.
- **Modo inteligente de Lista por defecto sobre Costo (`ProductFormModal.tsx`):** si el comercio tiene una Lista de Precios marcada *Por defecto* con base `Sobre Costo`, el modal de producto muestra el precio calculado en vivo e indica que basta con cargar el Costo (dejando Precio de venta como ajuste manual opcional).
- **Archivos:** `apps/api/src/lib/menu-stock.ts`, `apps/api/src/routes/sales.routes.ts`, `apps/api/src/routes/products.routes.ts`, `apps/api/src/routes/purchases.routes.ts`, `apps/web/src/app/(dashboard)/compras/page.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/components/inventory/ProductFormModal.tsx`, `CHANGELOG.md`.

### `perf(site-optimization-cost-margin-price-lists-web)` (00:15) — Optimización integral de rendimiento (Frontend + API), orden Costo→Margen→Precio, Listas sobre Costo/Precio y Lista de Precios para Tienda Online
- **Optimización Frontend (`smart-excel-import.ts`, `SmartExcelImportModal.tsx`, `ScreenshotsShowcase.tsx`, `DashboardShell.tsx`, `app/page.tsx`, `pos/page.tsx`):**
  - Lazy-load dinámico de `xlsx` on-click (**-280 KB** del bundle inicial de Inventario/Carta).
  - Reemplazado `<img>` por `next/image` (AVIF/WebP + `sizes` + `lazy`) en el showcase de capturas de la landing (**-75% peso**) y `dynamic()` para `BankTransferModal`, `CustomPlanBuilder` y `ScreenshotsShowcase`.
  - Reducido pool Keep-Alive de `10` a `5` módulos en `DashboardShell` para disminuir consumo de RAM en tablets/PCs de mostrador manteniendo `/pos` y `/pedidos` instantáneos.
  - Lazy-load (`dynamic()`) de los 6 modales pesados del POS (`VariantPickerModal`, `WalletQrPickerModal`, `PosSplitPaymentModal`, `PosDivideBillModal`, `BranchStockLookupModal`, `ClientFormModal`) + render incremental en la grilla de productos (tandas de 80 + *"Mostrar más productos"*).
- **Optimización Backend (`products.routes.ts`, `franchise.routes.ts`, `menu.routes.ts`, `plans.routes.ts`):**
  - Subido el tope de `GET /api/products?forSale=true` de `200` a `1500` y acotado `enrichNetworkStock` únicamente a los SKUs/nombres devueltos.
  - Eliminado N+1 en `GET /api/franchise/overview` (5 `groupBy` agrupados en paralelo en lugar de `5×N` queries) y en `POST /api/menu/public/:slug/orders` (1 query batch en vez de loop por ítem).
  - Micro-caché + `Cache-Control` en `/api/plans/public` (30 s) y `/api/menu/public/:slug` (15 s).
- **Inventario — Orden Costo → Margen → Precio y regla de solo costo (`ProductFormModal.tsx`, `inventory/page.tsx`):**
  - Reordenados los campos a **1° Costo unitario → 2° Margen de ganancia (%) → 3° Precio de venta**.
  - Si se carga solo Costo (dejando vacío margen y precio), se guarda y muestra el Costo como precio en todo el sistema (incluido el sitio web); si se carga Margen o Precio de venta, se muestra el Precio de venta.
- **Listas de Precios sobre Costo o sobre Precio + Asociación a Tienda Online (`schema.prisma`, `20261227001000_price_list_base_source`, `price-lists.routes.ts`, `PriceListsModal.tsx`, `ExportPriceListsModal.tsx`, `ecommerce/page.tsx`, `menu.routes.ts`, `sales.routes.ts`):**
  - Agregado `PriceList.baseSource` (`PRICE` | `COST`) seleccionable al crear/editar listas (con toggle rápido `s/ Costo` / `s/ Precio`) y al exportar listas de precios (con `onlyOwn=true` para no mezclar stock ajeno).
  - Nuevo selector **Lista de precios del sitio web** en **Tienda Online (`/ecommerce`)** (`PATCH /api/price-lists/web-default`) que aplica automáticamente la lista elegida (override o `%` sobre Costo/Precio) en `/tienda/[slug]` y al calcular pedidos públicos.
- **Archivos:** `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20261227001000_price_list_base_source/migration.sql`, `apps/api/src/routes/price-lists.routes.ts`, `apps/api/src/routes/franchise.routes.ts`, `apps/api/src/routes/plans.routes.ts`, `apps/api/src/routes/products.routes.ts`, `apps/api/src/routes/menu.routes.ts`, `apps/api/src/routes/sales.routes.ts`, `apps/web/src/lib/smart-excel-import.ts`, `apps/web/src/components/products/SmartExcelImportModal.tsx`, `apps/web/src/components/landing/ScreenshotsShowcase.tsx`, `apps/web/src/components/layout/DashboardShell.tsx`, `apps/web/src/app/page.tsx`, `apps/web/src/app/(dashboard)/pos/page.tsx`, `apps/web/src/components/inventory/ProductFormModal.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/components/inventory/PriceListsModal.tsx`, `apps/web/src/components/inventory/ExportPriceListsModal.tsx`, `apps/web/src/app/(dashboard)/ecommerce/page.tsx`, `CHANGELOG.md`.

## 2026-12-26

### `feat(franchise-policies-movements-pos-alerts-online-shared)` (21:40) — 5 políticas configurables de red, Movimientos unificados (transferencias + ventas cruzadas + confirmación), avisos de stock en POS, Pedidos con inventario compartido y Tienda Online transparente
- **Schema + Migración idempotente (`20261226220000_franchise_policies_movements_shared_orders`):**
  - 5 flags configurables en `Franchise`: `shareInventoryBetweenStores`, `allowCrossBranchPosSales`, `allowBranchStockTransfers`, `requireTransferConfirmation` y `shareInventoryInOnlineStore`.
  - `StockTransfer` unificado con `type` (`TRANSFER` | `CROSS_SALE`), `status` (`COMPLETED` | `IN_TRANSIT` | `CANCELLED`), `sourceProductId`, `amount`, `saleId`, `confirmedByName` y `confirmedAt`.
  - `MenuOrder` ampliado con `requiresSharedInventory` y `sharedInventoryDetails` (JSON con productos faltantes y tienda vinculada de origen).
- **Políticas configurables y Movimientos unificados (`franchise.routes.ts`, `franquicias/page.tsx`, `auth.routes.ts`, `AuthContext.tsx`):**
  - Panel de 5 switches en **Franquicias → Políticas** con propagación en tiempo real vía SSE y sesión (`tenant.franchisePolicies`).
  - Pestaña **Movimientos** (para central y también accesible para sucursales aprobadas) con KPIs rápidos, filtros (`Todos`, `Transferencias`, `Ventas cruzadas`, `En tránsito`), transferencias entre cualquier par de tiendas (directas o con confirmación `En tránsito → Confirmar recepción / Cancelar`) y registro automático de **Ventas cruzadas** al cobrar stock ajeno en POS.
- **POS inteligente + Pedidos con inventario compartido (`products.routes.ts`, `sales.routes.ts`, `pos/page.tsx`, `pedidos/page.tsx`, `inventory/page.tsx`, `compras/page.tsx`):**
  - `GET /api/products` calcula `networkTotalStock` y `networkBreakdown` (mostrando `Total red` en Inventario) y soporta `onlyOwn=true` (aplicado en Compras para aislar reposiciones propias).
  - En el POS, si falta stock local pero hay en otra tienda vinculada, el producto sigue disponible (`En red: X u.` / `Pedir en red`) y aparece un aviso claro en el carrito con botón **`Enviar a Pedidos`**. Si la central desactivó la venta cruzada directa, bloquea el cobro directo y guía al cajero a Pedidos.
  - En **Pedidos**, los pedidos que usan stock de otra tienda (desde POS o Tienda Online) muestran el badge **`Requiere inventario compartido`** con el detalle exacto de cuántas unidades traer y desde qué tienda vinculada, más acceso directo a **Mover stock →**.
- **Tienda Online 100% transparente (`menu.routes.ts`):** si la central activa `shareInventoryInOnlineStore`, `/tienda/[slug]` fusiona productos iguales (SKU/nombre) sumando el stock en un único ítem sin mostrar etiquetas ni nombres de depósitos al cliente, y al ingresar el pedido marca automáticamente `requiresSharedInventory` para el equipo interno en Pedidos.
- **Archivos:** `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20261226220000_franchise_policies_movements_shared_orders/migration.sql`, `apps/api/src/lib/franchise-network.ts`, `apps/api/src/routes/franchise.routes.ts`, `apps/api/src/routes/products.routes.ts`, `apps/api/src/routes/sales.routes.ts`, `apps/api/src/routes/menu.routes.ts`, `apps/api/src/routes/auth.routes.ts`, `apps/web/src/context/AuthContext.tsx`, `apps/web/src/app/(dashboard)/franquicias/page.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/app/(dashboard)/pos/page.tsx`, `apps/web/src/app/(dashboard)/pedidos/page.tsx`, `apps/web/src/app/(dashboard)/compras/page.tsx`, `CHANGELOG.md`.

### `feat(franchise-live-bidirectional-inventory-2min-approval)` (20:52) — Inventario compartido 100% dinámico bidireccional, etiquetas por tienda, código de 16 caracteres (2 min / 1 uso) y aprobación obligatoria
- **Inventario 100% dinámico en vivo sin copias (`franchise-network.ts`, `products.routes.ts`, `categories.routes.ts`, `sales.routes.ts`, `menu-stock.ts`):** eliminada la duplicación estática de productos y todos los botones de sincronización manual. Todas las tiendas aprobadas de una red consultan en vivo sus propios productos más los de las demás tiendas conectadas, con **stock y precios en tiempo real**: al vender desde el POS o editar en Inventario, el stock se descuenta/actualiza directamente sobre el producto real y se propaga por SSE a toda la red. Al desvincular una tienda, el inventario de la otra desaparece al instante sin dejar copias ocultas ni archivadas.
- **Migración idempotente + limpieza de copias heredadas (`20261226210000_franchise_dynamic_network_approval`):** agrega `franchises.inviteCodeExpiresAt` y `tenants.franchiseJoinStatus` (`DEFAULT 'APPROVED'` para no romper tiendas ya vinculadas en producción) y limpia las copias viejas con `masterProductId IS NOT NULL`.
- **Etiquetas por nombre de tienda (`inventory/page.tsx`, `pos/page.tsx`):** reemplazado el nombre de franquicia por el **nombre exacto de la tienda dueña del producto** (`product.tenant.name`) en Inventario (con filtro dinámico por cada tienda conectada y modo solo-lectura sobre productos ajenos) y en las tarjetas del POS.
- **Código seguro de 2 minutos + aprobación obligatoria (`franchise.routes.ts`, `franquicias/page.tsx`, `auth.routes.ts`, `AuthContext.tsx`):** código criptográfico de 16 caracteres (`XXXX-XXXX-XXXX-XXXX`), vencimiento estricto de 2 minutos con cuenta regresiva en vivo, 1 solo uso (se quema al solicitarse) y rate-limit contra fuerza bruta. Las tiendas ingresan en estado `PENDING` hasta que la central toque **Aprobar ingreso** o **Rechazar**.
- **Archivos:** `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20261226210000_franchise_dynamic_network_approval/migration.sql`, `apps/api/src/lib/franchise-network.ts`, `apps/api/src/lib/menu-stock.ts`, `apps/api/src/routes/franchise.routes.ts`, `apps/api/src/routes/products.routes.ts`, `apps/api/src/routes/categories.routes.ts`, `apps/api/src/routes/sales.routes.ts`, `apps/api/src/routes/auth.routes.ts`, `apps/web/src/context/AuthContext.tsx`, `apps/web/src/app/(dashboard)/franquicias/page.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/app/(dashboard)/pos/page.tsx`, `CHANGELOG.md`.

### `fix(franchise-auto-sync-catalog)` (20:30) — Sincronización automática de catálogo al vincular sucursal + botón "Traer catálogo" en sucursales
- **Auto-sync al vincularse (`franchise.routes.ts`):** `POST /api/franchise/join` ahora sincroniza automáticamente el catálogo activo del local central hacia la sucursal recién vinculada (copiando fotos, costos y SKU con protección anti-colisión `@@unique([tenantId, sku])`).
- **Pull de catálogo desde sucursales (`franchise.routes.ts`, `franquicias/page.tsx`, `inventory/page.tsx`):** `POST /api/franchise/catalog/sync` ahora también puede ser invocado por una sucursal vinculada para traer los productos de su central en 1 clic, con botón **`Traer catálogo de <Central>`** visible directamente en Inventario y en la tarjeta de Sucursal vinculada en Franquicias.
- **Archivos:** `apps/api/src/routes/franchise.routes.ts`, `apps/web/src/app/(dashboard)/franquicias/page.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `CHANGELOG.md`.

### `feat(franchise-dynamic-name-origin-badges)` (20:17) — Renombrado dinámico de red central y etiquetas de origen en Inventario y POS
- **Renombrado dinámico de la central (`franquicias/page.tsx`):** reemplazado el texto fijo *"Casa Matriz"* por el nombre dinámico elegido por el dueño de la red, con botón **Renombrar** inline en el encabezado y campo editable en **Políticas y Código** (`PATCH /api/franchise/settings` + refresh inmediato de sesión).
- **Propagación de `franchiseName` en sesión (`auth.routes.ts`, `AuthContext.tsx`):** `/api/auth/login`, `/api/auth/pin-login` y `/api/auth/me` ahora incluyen `tenant.franchiseName` para que todos los módulos muestren el nombre personalizado sin llamadas extra.
- **Etiquetas de origen en Inventario y POS (`inventory/page.tsx`, `pos/page.tsx`):** cuando el comercio tiene productos sincronizados de una red, tanto las filas de Inventario (junto con el filtro rápido **Origen**) como las tarjetas del POS muestran el nombre dinámico de la red (con candado si el precio está bloqueado) vs **Propio**, sin agregar ruido visual a comercios independientes.
- **Archivos:** `apps/api/src/routes/auth.routes.ts`, `apps/web/src/context/AuthContext.tsx`, `apps/web/src/app/(dashboard)/franquicias/page.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/app/(dashboard)/pos/page.tsx`, `CHANGELOG.md`.

### `feat(module-bank-franchise-branch-fix-demo-media)` (19:45) — Banco único de módulos (Asistente + Configuración), fix de sucursal Plan Plus en Franquicias y fotos/SKUs en demos
- **Banco único de módulos (`module-registry.ts`, `BusinessSetupWizard.tsx`, `settings/page.tsx`):** creada fuente única `MODULE_BANK` que alimenta dinámicamente tanto el Asistente Inicial como *Configuración → Módulos visibles* (incluyendo Rutas, Franquicias, Presupuestos, etc. sin listas duplicadas).
- **Fix crítico de sucursal vinculada en Franquicias (`middleware/auth.ts`, `franquicias/page.tsx`):** `requireFranchiseAdmin` ahora permite a cualquier Admin de sucursal vinculada (Plan Plus/Basic) consultar `/api/franchise/overview` y desvincularse, mientras las acciones corporativas siguen protegidas por `isHeadquarters`. Sumado feedback de error inline en el formulario de vinculación.
- **Inventario demo enriquecido con SKUs, costos y fotos (`auth.routes.ts`):** cargados SKUs, costos e imágenes reales en los productos demo de *Comercio & Servicios* y *Sucursal Norte (Plan Plus)* (con backfill automático de fotos faltantes en el próximo ingreso demo) para probar la sincronización de catálogo entre Casa Matriz y sucursal.
- **Archivos:** `apps/web/src/lib/module-registry.ts`, `apps/web/src/components/onboarding/BusinessSetupWizard.tsx`, `apps/web/src/app/(dashboard)/settings/page.tsx`, `apps/api/src/middleware/auth.ts`, `apps/web/src/app/(dashboard)/franquicias/page.tsx`, `apps/api/src/routes/auth.routes.ts`, `CHANGELOG.md`.

### `feat(demo-franchise-branch-plus)` (19:20) — Agregar 3er comercio demo (`Sucursal Norte`, Plan Plus) para probar Franquicias
- Agregado perfil demo `RETAIL_PLUS` (`demo-sucursal-plus` / `demo@sucursalplus.local` / `demo1234`, Plan **Plus**) en `POST /api/auth/demo-login`, `AuthContext.tsx` y botón en `/login` para vincular y probar el flujo completo de **Franquicias** junto con la demo de Comercio (Plan Pro).
- **Archivos:** `apps/api/src/routes/auth.routes.ts`, `apps/web/src/context/AuthContext.tsx`, `apps/web/src/app/login/page.tsx`, `CHANGELOG.md`.

### `fix(pos-pending-order-modal)` (15:45) — Corregir `deliveryFee: 0` en pedidos sin cobrar y simplificar interfaz de Despacho en POS a modal difuminado
- **Fix backend (`sales.routes.ts`):** `MenuOrder.deliveryFee` es `Decimal` no-nullable (`@default(0)`), por lo que pasar `null` en Retiro en local provocaba error al crear el pedido sin cobrar. Corregido a `0` en `POST /api/sales/pending-order` y `POST /api/sales`.
- **UX limpia en POS (`pos/page.tsx`):** reemplazado el bloque desplegable con checkboxes dentro del panel de cobro por un botón compacto **`Enviar a Pedidos / Despacho`** que abre un modal difuminado limpio con 2 acciones claras: **`Enviar sin cobrar (cobrar al entregar)`** o **`Marcar para despacho y cobrar ahora en POS`**.
- **Archivos:** `apps/api/src/routes/sales.routes.ts`, `apps/web/src/app/(dashboard)/pos/page.tsx`, `CHANGELOG.md`.

### `feat(rutas-accordion-receipt-pos-cod-pricelists-unified)` (15:20) — Rutas desplegables full-width, Remito/Factura WA 1-clic, POS a Pedidos sin cobrar y Listas de Precios / Costos unificados
- **Rutas desplegables a ancho completo (`rutas/page.tsx`):** eliminada la columna lateral izquierda; pestañas `Activas / Plantillas / Historial` arriba y cada ruta funciona como fila desplegable (acordeón minimizable) aprovechando el 100% del ancho para el timeline y Google Maps.
- **Sincronización backend de dirección Rutas → Clientes (`routes.routes.ts`):** al cargar o editar la dirección de una parada vinculada a un cliente, el backend actualiza automáticamente `Client.address` tanto para Admin como para empleados/choferes.
- **Remito / Factura por WhatsApp en 1 clic desde Rutas (`routes.routes.ts`, `rutas/page.tsx`):** `GET /api/routes` enriquece cada parada con el pedido y comprobante emitido (`Factura A/B/C`, `Remito` o `Factura Interna`), mostrando un botón compacto **`Factura WA` / `Remito WA`** listo para enviar el comprobante al cliente en 1 toque.
- **POS → Pedidos sin cobrar (`sales.routes.ts`, `pos/page.tsx`):** nuevo endpoint `POST /api/sales/pending-order` y opción **`Cobrar al entregar (sin cobrar ahora)`** dentro del toggle de despacho del POS para crear pedidos contra entrega sin registrar movimiento de Caja todavía.
- **Inventario — Listas de Precios unificadas + Planilla de costos limpia (`PriceListsModal.tsx`, `inventory/page.tsx`):** `PriceListsModal` incorpora el botón **`Exportar listas de precios`** (1 o varias listas en columnas lado a lado en Excel/PDF) como único punto de entrada, y **`Planilla de costos`** en *Importar / Exportar* ahora es una sola opción limpia que abre el selector de formato (**Excel (.xlsx)** o **PDF**).
- **Archivos:** `apps/api/src/routes/routes.routes.ts`, `apps/api/src/routes/sales.routes.ts`, `apps/web/src/app/(dashboard)/pos/page.tsx`, `apps/web/src/app/(dashboard)/rutas/page.tsx`, `apps/web/src/components/inventory/PriceListsModal.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `CHANGELOG.md`.

### `fix(rutas-timeline-spacing)` (14:55) — Separar burbujas numeradas del timeline respecto a las tarjetas de paradas
- Ajustado el padding del timeline (`pl-10` con pines en `-left-[40px]` / `-left-[38px]`) en `apps/web/src/app/(dashboard)/rutas/page.tsx` para dejar 16 px de aire entre las burbujas y los contenedores de cada parada.
- **Archivos:** `apps/web/src/app/(dashboard)/rutas/page.tsx`, `CHANGELOG.md`.

### `feat(rutas-unified-timeline-pwa-notifications)` (14:50) — Hoja de Ruta unificada con timeline vertical, mapa lateral fijo y notificaciones en barra para Android + iOS PWA
- **Hoja de Ruta unificada (`rutas/page.tsx`):**
  - Reemplazadas las cajas apiladas y filtros duplicados por **un solo contenedor unificado**: cabecera compacta con progreso + **línea vertical de recorrido** (`Salida → 1 → 2 → 3`) a la izquierda + **Google Maps embebido fijo** de la parada seleccionada a la derecha en escritorio (y modal limpio en celular).
  - En **cualquier parada** se puede marcar completada o tocar **`Tomar pedido`** (con la lista de precios de la ruta), sin divisiones rígidas.
- **Ruta en curso + Notificaciones en barra (Android e iOS PWA — `sw.ts`, `rutas/page.tsx`):**
  - Botón **`Iniciar ruta`** + barra fija de **Próxima parada** (1 toque: *Ir en Maps*, *Tomar pedido*, *Completada*).
  - Al iniciar la ruta, el Service Worker dispara la notificación en la barra del celular con la parada actual (en Android incluye botón **`✓ Completada`** directo en la cortina; en iOS PWA instalada al tocarla abre directo la parada). Al completar cada parada la notificación se actualiza automáticamente con la siguiente.
  - Aviso visible cuando la WebApp no está instalada en pantalla de inicio (con botón directo de instalación en Android y guía de instalación en iPhone/iPad).
- **Archivos:** `apps/web/src/sw.ts`, `apps/web/src/app/(dashboard)/rutas/page.tsx`, `CHANGELOG.md`.

### `feat(rutas-preventa-bloques-vk-mobile)` (14:25) — Rutas en bloques (Entregas / Preventa / A cobrar), Preventa inline, validación de direcciones, sin estrellitas y teclado propio en Android/iOS
- **Teclado virtual sin bug visual y reemplazo en Android/iOS (`VirtualKeyboard.tsx`):** eliminado el botoncito flotante superpuesto dentro de los inputs; en dispositivos Android (`inputmode="none"`) e iOS (`readOnly` al enfocar) se reemplaza directamente el teclado nativo por nuestro teclado propio (numérico estricto en números, QWERTY en texto, con toggle opcional *Teclado propio: ON/OFF*).
- **Rutas en bloques claros + Preventa real inline (`rutas/page.tsx`, `routes.routes.ts`):**
  - 3 bloques de resumen en la cabecera (**Entregas**, **Preventa / Visitas** y **A cobrar en ruta**) + pestañas para filtrar el recorrido por bloque.
  - Modal **Preventa** dentro de la propia ruta (`POST /api/routes/:id/stops/:stopId/presale`): precarga cliente, dirección y lista de precios de la ruta, permite armar el pedido con productos de inventario y **Crear Pedido** directo en `/pedidos` (marcando la parada Visitada) o **Cobrar ahora en POS**.
  - Validación obligatoria de direcciones reales antes de optimizar (en UI y API), botón inline **Cargar / Editar dirección** en cada parada (sincronizado con la ficha del Cliente) y prompt de dirección al agregar clientes sin domicilio.
  - Reemplazado el ícono de estrellitas (`Sparkles`) de *Optimizar ruta* por `Compass`.
- **Listas de precios y proveedores sin desplegables vacíos (`rutas/page.tsx`, `ProductFormModal.tsx`, `ExportPriceListsModal.tsx`):** retirada la palabra *(dinámica)* y agregados accesos directos **`+ Crear lista de precios`**, **`+ Cargar empleado`** y **`+ Cargar primer proveedor`** cuando aún no hay registros cargados.
- **Archivos:** `apps/web/src/components/ui/VirtualKeyboard.tsx`, `apps/api/src/routes/routes.routes.ts`, `apps/web/src/app/(dashboard)/rutas/page.tsx`, `apps/web/src/components/inventory/ProductFormModal.tsx`, `apps/web/src/components/inventory/ExportPriceListsModal.tsx`, `CHANGELOG.md`.

### `fix(routes-plan-auth-settings-pricing)` (13:26) — Habilitar `hasRoutes` en `/auth/me`, Configuración de módulos y Plan Personalizado sumando exactamente \$80.000
- **Desbloqueo en Plan Pro (`auth.routes.ts`, `platform.routes.ts`):** agregado `hasRoutes: true` en los `select` de `subscription` de `/login`, `/pin-login`, `/me`, demo seed y gestión de planes de Superadmin (antes quedaba `undefined` en el cliente aunque el comercio tuviera Plan Pro).
- **Módulos activables/desactivables en Configuración (`settings/page.tsx`):** agregado **Rutas de Reparto y Preventa** (`hasRoutes`) en *Operación / Ventas* para que cada comercio pueda encenderlo o apagarlo desde Configuración.
- **Banco de módulos del Plan Personalizado sumando exacto \$80.000 (`pricing-config.ts`, `plan-catalog.ts`):** incorporado `hasRoutes` (\$3.000) en `DEFAULT_PRICING.modules` y `CUSTOM_MODULE_OPTIONS` y rebalanceados los 21 módulos para que `\$8.000 base + \$72.000 módulos = \$80.000/mes` exactos.
- **Archivos:** `apps/api/src/routes/auth.routes.ts`, `apps/api/src/routes/platform.routes.ts`, `apps/web/src/app/(dashboard)/settings/page.tsx`, `apps/api/src/lib/pricing-config.ts`, `apps/web/src/lib/plan-catalog.ts`, `CHANGELOG.md`.

### `fix(migrations)` (13:15) — Corregir columna `"name"` en migración `delivery_routes_module` y destrabar deploy en Dokploy
- **Causa raíz del fallo de arranque de `api` en Dokploy:** la migración `20261226130000_delivery_routes_module` filtraba `plans` por `"code" = 'PRO'`, cuando la tabla `plans` usa la columna `"name"`.
- **Fix aplicado (`migration.sql`, `Dockerfile.api`):**
  - Reemplazado por `WHERE UPPER("name") LIKE '%PRO%'`.
  - Agregado `prisma migrate resolve --rolled-back 20261226130000_delivery_routes_module ... || true` previo a `prisma migrate deploy` en `Dockerfile.api` para destrabar automáticamente el estado `P3009` sin intervención manual en Postgres.
- **Archivos:** `packages/database/prisma/migrations/20261226130000_delivery_routes_module/migration.sql`, `Dockerfile.api`, `CHANGELOG.md`.

### `feat(rutas-listas-dinamicas-pos-dispatch-vk-numeric)` (13:05) — Módulo Rutas (optimización + Google Maps embebido), Listas de Precios dinámicas guardadas, POS→Pedidos en Comercios y teclado numérico estricto
- **Teclado numérico estricto (`VirtualKeyboard.tsx`):** preservado el `inputmode` original en `data-vk-orig-inputmode` al suprimir el teclado de Android y ocultado el botón `ABC` en campos numéricos (`type="number"`, `tel`, `inputMode="numeric" | "decimal"`), garantizando que los campos numéricos muestren **únicamente** el teclado numérico del sistema.
- **POS → Pedidos / Despacho para Comercios (`pos/page.tsx`, `sales.routes.ts`):** en comercios e híbridos con Pedidos/Tienda Online activo, agregado toggle opcional **`Enviar a Pedidos / Despacho`** (apagado por defecto para mostrador; se activa automáticamente si el ticket viene de un Presupuesto con envío), permitiendo elegir *Retiro en local* o *Envío a domicilio* con dirección y costo de envío enviados a `MenuOrder`.
- **Listas de Precios guardadas y dinámicas (`ExportPriceListsModal.tsx`, `inventory/page.tsx`):** unificada la exportación de listas de precios con las `PriceList` guardadas en la base de datos del comercio (botón **`Guardar en el comercio`**, chips para elegir 1 o varias listas guardadas lado a lado, cálculo dinámico en vivo ante cualquier cambio de precio en Inventario, y reemplazo de `<select>` nativos por `CustomSelect`).
- **Nuevo Módulo Rutas (`hasRoutes` — `schema.prisma`, `migrations/20261226130000_delivery_routes_module`, `routes.routes.ts`, `rutas/page.tsx`, `pricing-config.ts`, `plan.service.ts`, `Sidebar.tsx`):**
  - Modelos `DeliveryRoute` y `DeliveryRouteStop` con migración SQL idempotente y alta en Plan Pro + Plan Personalizado (`hasRoutes`).
  - Hojas de ruta del día y **plantillas reutilizables** (*Usar hoy*), asignación de responsable/chofer y **Lista de precios dinámica** consultable en vivo desde la ruta.
  - Carga de paradas desde **Pedidos pendientes**, **Clientes registrados** (Visita/Preventa o Entrega) o dirección manual; al marcar una entrega como completada se sincroniza automáticamente el Pedido a *Entregado*.
  - **Optimizador gratuito de recorrido (`POST /api/routes/:id/optimize`):** geocodifica direcciones con OpenStreetMap Nominatim (cacheadas en DB) y ordena las paradas con Nearest Neighbor + 2-opt TSP para minimizar kilómetros, más reordenamiento manual.
  - **Google Maps embebido (`<iframe>`) por parada** dentro de la pantalla + botones **`Ir (GPS)`**, **`Abrir ruta en Google Maps`** (multi-parada en orden óptimo) y **WhatsApp** 1-clic.
- **Archivos:** `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20261226130000_delivery_routes_module/migration.sql`, `apps/api/src/routes/routes.routes.ts`, `apps/api/src/routes/sales.routes.ts`, `apps/api/src/index.ts`, `apps/api/src/services/plan.service.ts`, `apps/api/src/lib/pricing-config.ts`, `apps/web/src/app/(dashboard)/rutas/page.tsx`, `apps/web/src/app/(dashboard)/pos/page.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/components/inventory/ExportPriceListsModal.tsx`, `apps/web/src/components/ui/VirtualKeyboard.tsx`, `apps/web/src/components/layout/Sidebar.tsx`, `apps/web/src/lib/module-icons.ts`, `apps/web/src/context/AuthContext.tsx`, `CHANGELOG.md`.

### `feat(presupuestos-proforma-pos-arca-whatsapp)` (12:15) — Rediseño completo y responsive de Presupuestos (envíos, PDF Proforma, WhatsApp, Enviar al POS) + WhatsApp en 1 clic en Facturación ARCA
- **Presupuestos unificados y rediseñados (`cotizaciones/page.tsx`, `quotes.routes.ts`):**
  - Unificada toda la terminología de *Cotizaciones* a **Presupuestos** (`+ Nuevo presupuesto`, `Sin presupuestos creados`, etc.).
  - Selector de cliente guardado (`CustomSelect` buscable) que autocompleta nombre, teléfono, email y dirección de envío.
  - Buscador rápido de inventario para sumar múltiples productos en 1 clic con contador claro (`Productos (N)`), cantidades y precios editables, **Costo y detalle de envío/flete** (`shippingCost`, `shippingNotes` persistidos sin migración destructiva), descuento y fecha de validez.
  - Generador de **PDF / Proforma** (*Presupuesto — Documento no válido como factura*), envío rápido del resumen por **WhatsApp**, y diseño 100% responsive en mobile, tablet y escritorio.
- **Presupuestos → Enviar directo al POS (`cotizaciones/page.tsx`, `pos/page.tsx`):**
  - Botón **`Enviar al POS`** en cada presupuesto: marca el presupuesto como Aceptado, carga todos los ítems, precios, descuento, referencia de envío y cliente vinculado directamente en el carrito del POS (compatible con Keep-Alive SPA vía `sessionStorage` + evento `sm-load-quote-to-pos`).
- **Facturación ARCA — Envío rápido por WhatsApp en 1 clic (`billing/page.tsx`):**
  - Cuando una venta facturada está vinculada a un cliente con teléfono válido, muestra un botón verde **`WhatsApp`** directo (tanto en tarjetas mobile/tablet como en tabla desktop) que envía el PDF generado al instante sin abrir modales intermedios.
- **Archivos:** `apps/api/src/routes/quotes.routes.ts`, `apps/web/src/app/(dashboard)/cotizaciones/page.tsx`, `apps/web/src/app/(dashboard)/pos/page.tsx`, `apps/web/src/app/(dashboard)/billing/page.tsx`, `CHANGELOG.md`.

### `feat(compras-inventario-drafts-lightbox-theme)` (11:10) — Color del comercio en Compras, CustomSelect de proveedores, visor de fotos en Inventario y borradores automáticos
- **Compras — Botones con el color configurado del comercio (`compras/page.tsx`):** `+ Nueva Compra`, `Siguiente: Productos →` y `Registrar compra` pasaron de índigo fijo (`ACTION_BTN.primary`) al color de acento configurable por el local (`bg-gold` / `--color-gold`).
- **Compras — Selectores estilizados + acceso directo sin proveedores (`compras/page.tsx`):** reemplazados los `<select>` nativos (proveedor, comprobante, estado de pago, categoría, unidad y modo de prorrateo) por `CustomSelect`. Si el comercio todavía no tiene proveedores cargados, se muestra un botón directo para cargar el primero en vez de un desplegable vacío.
- **Inventario — Miniaturas más grandes + visor rápido de foto (`inventory/page.tsx`):** miniaturas ampliadas (`w-16`), botón **`Foto`** en cada producto con imagen y clic directo sobre la miniatura para abrir un lightbox con fondo difuminado, botón **`← Volver`** / `×` y cierre por `Esc` o clic afuera.
- **Borradores automáticos al cerrar por accidente (`compras/page.tsx`, `inventory/page.tsx`):** tanto en *Nueva Orden de Compra* como en *Nuevo Producto*, cerrar el modal con datos cargados guarda automáticamente un **borrador local** por comercio con banner de **`Continuar borrador` / `Completar borrador`** y **`Descartar`**. Los borradores de productos nunca aparecen en POS, Tienda Online ni Carta QR hasta completar los campos obligatorios y guardar.
- **Archivos:** `apps/web/src/app/(dashboard)/compras/page.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `CHANGELOG.md`.

### `feat(ux-batch-landing-inventory-suppliers-purchases-clients-returns)` (10:51) — 6 mejoras operativas y de interfaz en Landing, Inventario, Proveedores, Compras, Clientes/POS y Devoluciones
- **Landing — Capturas en un viewport (`ScreenshotsShowcase.tsx`):** se redujo el contenedor a `max-w-4xl`, se acotó la altura de la captura principal en escritorio (`sm:max-h-[56vh]`) y se compactaron márgenes/miniaturas para evitar scroll innecesario.
- **Inventario — Planilla de costos en Excel y PDF (`inventory/page.tsx`):** agregado generador PDF (`handleDownloadCostSheetPdf`) y botones lado a lado **Excel (.xlsx)** y **PDF** dentro del menú *Importar / Exportar* para planilla de costos.
- **Proveedores — Acceso directo a WhatsApp (`proveedores/page.tsx`):** agregado botón verde **WhatsApp** (`wa.me/549...`) en cada proveedor con teléfono cargado para escribirle en 1 clic.
- **Compras — Modal por pestañas + Copiar / Repetir (`compras/page.tsx`):** *Nueva Orden de Compra* dividida en 3 pestañas (`Datos y Comprobante`, `Productos`, `Costos extra` con vista previa de prorrateo), más acciones **`Copiar y editar`** y **`Repetir exacta`** en el historial de compras.
- **Clientes + POS — Dirección y modal difuminado compartido (`ClientFormModal.tsx`, `clientes/page.tsx`, `pos/page.tsx`, `PosClientLoyaltyBox.tsx`, `loyalty.routes.ts`):**
  - Nuevo modal único con fondo difuminado (`backdrop-blur-sm bg-black/65`) que agrega campo **Dirección** (`address`) y se reutiliza de forma idéntica al crear cliente en `/clientes` y al tocar `+ Cliente` en el POS (sin ensuciar ni comprimir la pantalla de cobro).
  - La búsqueda/cambio de cliente en el POS también se abre en un modal difuminado, y `/api/loyalty/clients/quick` acepta `address` y teléfono opcional.
- **Devoluciones y Vales — Ancho completo (`devoluciones/page.tsx`):** eliminado `max-w-5xl` por `w-full` para aprovechar todo el viewport.
- **Archivos:** `apps/web/src/components/landing/ScreenshotsShowcase.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/app/(dashboard)/proveedores/page.tsx`, `apps/web/src/app/(dashboard)/compras/page.tsx`, `apps/web/src/components/clients/ClientFormModal.tsx`, `apps/web/src/app/(dashboard)/clientes/page.tsx`, `apps/web/src/components/pos/PosClientLoyaltyBox.tsx`, `apps/web/src/app/(dashboard)/pos/page.tsx`, `apps/api/src/routes/loyalty.routes.ts`, `apps/web/src/app/(dashboard)/devoluciones/page.tsx`, `CHANGELOG.md`.

### `feat(gastronomy-hybrid-inventory)` (10:26) — Inventario híbrido (Productos de Venta + Insumos) en Gastronomía sin afectar locales clásicos con Carta QR
- **Guardia segura `isGastroSuppliesOnlyTenant` (`apps/api/src/routes/products.routes.ts`, `apps/web/src/app/(dashboard)/inventory/page.tsx`):**
  - Los locales gastronómicos clásicos (`businessProfile === 'GASTRONOMY'` con todo en Carta Pública QR y sin Tienda Online activa ni `posCatalogSource === 'BOTH'`) conservan **100% intacto** su comportamiento actual (POS lee `MENU`, Inventario solo Insumos Internos).
  - Si un local gastronómico habilita explícitamente **Tienda Online (`hasEcommerce` sin deshabilitar)** o catálogo combinado **`BOTH`**, Inventario destraba las pestañas **Todos / Venta / Insumos** y el POS combina productos de Inventario + platos de Carta QR en el mismo ticket.
- **Archivos:** `apps/api/src/routes/products.routes.ts`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `CHANGELOG.md`.

---

## 2026-12-25

### `feat(custom-plan-audience-hybrid)` (23:10) — Segmentación por rubro en Plan Personalizado + toggle para negocios híbridos y Pedidos incluidos con Tienda Online
- **Separación Gastronomía vs Comercio/Servicios + modo híbrido (`pricing-config.ts`, `plan-catalog.ts`, `CustomPlanBuilder.tsx`, `page.tsx`):**
  - Etiquetado de `audience` en los módulos del catálogo (`GASTRONOMY`: Pedidos/KDS y Mesas; `RETAIL`: Turnos, Presupuestos y Tienda Online; resto `BOTH`).
  - Al contratar **Tienda Online (E-commerce)** en Plan Personalizado, se habilita automáticamente `hasOnlineOrders` (*Pedidos de Tienda*).
  - En `CustomPlanBuilder`: filtra por la pestaña activa del Landing (en Comercio oculta Carta QR, Mesas y Cocina KDS), y agrega el botón **`Ver todos (negocio híbrido)`** para locales mixtos (ej. canchas + bar, vinoteca + mesas, panadería + café).
- **Archivos:** `apps/api/src/lib/pricing-config.ts`, `apps/web/src/lib/plan-catalog.ts`, `apps/web/src/components/billing/CustomPlanBuilder.tsx`, `apps/web/src/app/page.tsx`, `CHANGELOG.md`.

### `fix(custom-plan-20-modules)` (23:03) — Plan Personalizado con 20 módulos exclusivos sumando exactamente \$80.000/mes
- **Catálogo de módulos depurado (`apps/api/src/lib/pricing-config.ts`, `apps/web/src/lib/plan-catalog.ts`):**
  - Retiradas las features que ya forman parte de la base o de POS (`hasMenu`, `hasReturns`, `hasStats`, `hasMobileApp`, `hasNotifications`) dejando **20 módulos exclusivos** reales.
  - Rebalanceados los precios por defecto de los 20 módulos para que `\$8.000 base + \$72.000 módulos = \$80.000/mes` (coincidiendo exacto con el Plan Pro, y 100% editables desde el Superadmin).
- **Archivos:** `apps/api/src/lib/pricing-config.ts`, `apps/web/src/lib/plan-catalog.ts`, `CHANGELOG.md`.

### `fix(custom-plan)` (22:00) — Quitar Códigos de Barras/Balanzas/Etiquetas como módulo pago separado (incluido con POS)
- Retirado `hasBarcodeScanner` de `DEFAULT_MODULE_CATALOG` (`pricing-config.ts`) y `CUSTOM_MODULE_OPTIONS` (`plan-catalog.ts`): viene incluido automáticamente al activar **Punto de Venta (POS) + Inventario**.
- **Archivos:** `apps/api/src/lib/pricing-config.ts`, `apps/web/src/lib/plan-catalog.ts`, `CHANGELOG.md`.

### `feat(custom-plan-dynamic-modules)` (21:55) — Catálogo de módulos 100% dinámico en Plan Personalizado (API → Landing + Plataforma)
- **Fuente única de verdad en API (`apps/api/src/lib/pricing-config.ts`):**
  - Definido `DEFAULT_MODULE_CATALOG` con los **26 módulos completos** del sistema (sumados `hasMenu`, `hasBarcodeScanner`, `hasReturns`, `hasStats` y `hasMobileApp` que faltaban en el configurador).
  - `mergePlatformPricing` ahora preserva automáticamente cualquier módulo nuevo guardado en DB y expone `moduleCatalog` en el endpoint público de precios.
- **Plan Personalizado y Precios de Plataforma dinámicos (`plan-catalog.ts`, `CustomPlanBuilder.tsx`, `platform/pricing/page.tsx`):**
  - Agregado `getDynamicCustomModules(pricing)` que construye la lista y los grupos dinámicamente desde `pricing.moduleCatalog` y `pricing.modules`, por lo que cualquier módulo agregado en el futuro aparece automáticamente sin tocar el frontend.
  - Sumado buscador rápido dentro de `CustomPlanBuilder` para filtrar entre todos los módulos.
- **Archivos:** `apps/api/src/lib/pricing-config.ts`, `apps/web/src/lib/plan-catalog.ts`, `apps/web/src/components/billing/CustomPlanBuilder.tsx`, `apps/web/src/app/platform/pricing/page.tsx`, `CHANGELOG.md`.

### `feat(landing-smart-search)` (21:40) — Motor semántico de búsqueda de features con stop-words, sinónimos argentinos, fuzzy/typos y sugerencia de rubro
- **Motor de búsqueda inteligente (`apps/web/src/lib/landing-feature-search.ts`, `apps/web/src/app/page.tsx`):**
  - Filtrado de stop-words en español para entender frases naturales (*"puedo vender por kilo?"*, *"se puede fiar?"*, *"sirve para peluquería?"*, *"hace boletas de AFIP?"*).
  - Tolerancia a errores de tipeo con distancia de Levenshtein (*"watsap"*, *"wasap"*, *"balansa"*, *"facturasion"*, *"stok"*, *"tiket"*).
  - Catálogo semántico con sinónimos cotidianos y rubros argentinos, mostrando el nombre exacto de las funciones encontradas y sugiriendo cambiar de pestaña en 1 clic si la función pertenece al otro rubro.
- **Archivos:** `apps/web/src/lib/landing-feature-search.ts`, `apps/web/src/app/page.tsx`, `CHANGELOG.md`.

### `feat/ux(landing-pricing-top-search)` (21:34) — Planes arriba debajo del Hero + buscador inteligente de features con sinónimos
- **Landing Page (`apps/web/src/app/page.tsx`):**
  - Movida la sección **Planes (`#planes`)** inmediatamente debajo de la presentación principal y capturas del software (antes de *Módulos integrados*, *FAQ* y *CTA final*) para destacar la propuesta de precio desde el primer scroll.
  - Agregado **buscador inteligente de funcionalidades** con sugerencias rápidas por rubro y sinónimos cotidianos (ej. *fiado* → Cuenta Corriente, *AFIP* → ARCA, *kilo/peso* → Balanzas, *Excel* → Planilla de costos / Listas de precios): resalta con badge **`✓ Incluido`** los planes que contienen la función, marca los ítems coincidentes, indica desde qué plan y precio está disponible, y ofrece consulta directa a **Helm Devs** si busca algo a medida.
- **Archivos:** `apps/web/src/app/page.tsx`, `CHANGELOG.md`.

### `feat/ux(landing-pricing-tabs-helm)` (21:30) — Pestañas de rubro en Planes del Landing (Restaurantes/Bares vs Comercio/Servicios) y disponibilidad a medida de Helm Devs
- **Catálogo de planes segmentado (`apps/web/src/lib/plan-catalog.ts`):**
  - `buildPlanTiers(pricing, audience)` ahora diferencia textos y prestaciones para **`GASTRONOMY`** (Menú QR, Inicial, Plus, Pro) y **`RETAIL`** (Inicial, Plus, Pro enfocados en inventario, balanzas, listas de precios Excel/PDF, compras con costos reales, ARCA, tienda online y turnos).
- **Landing Page (`apps/web/src/app/page.tsx`):**
  - Agregadas pestañas **`Restaurantes y Bares`** y **`Comercio y Servicios`** en `#precios` con grilla balanceada (`4` columnas en Gastronomía, `3` en Comercio/Servicios).
  - Agregado bloque visible en Planes y mención en el CTA final aclarando que el equipo de **Helm Devs** siempre está disponible para desarrollar cambios o funciones específicas a medida, con acceso directo a WhatsApp.
- **Archivos:** `apps/web/src/lib/plan-catalog.ts`, `apps/web/src/app/page.tsx`, `CHANGELOG.md`.

### `feat/ux(product-pricing-fiscal-arca-wizard)` (21:25) — Reorganización de Precios/Impuestos en Productos, Configuración Fiscal clara, bloqueo de ARCA sin confirmar y Asistente Inicial obligatorio con ARCA
- **Nuevo/Editar producto (`ProductFormModal.tsx`):**
  - Retirados *Precio* y *Costo* de la pestaña *Básico* (dejando identidad, stock, categorías y etiquetas súper limpios).
  - Unificada la pestaña **Precios y Reposición**: **Precio de venta** (único obligatorio si no querés cargar costo ni impuestos), **Costo** (opc.), **Margen deseado (%)** (calcula precio automáticamente), **IVA incluido** (en Responsable Inscripto) + **Otros impuestos/tasas (%)**, **Ganancia neta real en vivo ($ y %)**, **Proveedor habitual** y **Listas de precios**. En alta nueva, botón *Siguiente: Precio →* si aún no cargaste precio.
- **Configuración Fiscal y Posición Fiscal (`FiscalPositionPanel.tsx`):**
  - Aclaración de **Monotributo Unificado (`0%` IIBB)**, traducción de `Sobre Bruto / Sobre Neto` a **`Sobre total vendido` / `Sobre neto (sin IVA)`** (oculto en Monotributo) y nota orientativa en *Posición Fiscal*.
- **Bloqueo de emisión ARCA sin confirmar (`schema.prisma`, `afip-config.routes.ts`, `billing.routes.ts`, `billing/page.tsx`):**
  - Migración `20261225212000_afip_verified_at` (`AfipConfig.verifiedAt` se registra al aprobar `POST /api/afip/test` y se limpia al modificar credenciales).
  - `POST /api/billing/emit` y `/credit-note` bloquean con HTTP 400 si ARCA no está configurado y confirmado (cero emisiones simuladas accidentales).
  - En *Facturación ARCA*: banner con acceso directo a `/settings?section=integrations` y botón `Factura ARCA` deshabilitado hasta confirmar la conexión (Remito y Fact. interna siguen activos).
- **Asistente Inicial obligatorio + paso ARCA (`BusinessSetupWizard.tsx`):**
  - Integrado paso dedicado **Facturación ARCA** (CUIT, Punto de Venta, `.crt`/`.key`, botón *Guardar y confirmar ARCA* o avanzar y configurar después).
  - En la **primera apertura del negocio** (`!isManualReplay`), bloqueado el botón *Omitir/Cerrar* para recorrer todas las pestañas paso a paso hasta *Guardar y comenzar*.
- **Archivos:** `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20261225212000_afip_verified_at/migration.sql`, `apps/api/src/routes/afip-config.routes.ts`, `apps/api/src/routes/billing.routes.ts`, `apps/web/src/app/(dashboard)/billing/page.tsx`, `apps/web/src/components/billing/FiscalPositionPanel.tsx`, `apps/web/src/components/inventory/ProductFormModal.tsx`, `apps/web/src/components/onboarding/BusinessSetupWizard.tsx`, `CHANGELOG.md`.

### `fix/ux(inventory-tags-cats-img2mb)` (20:36) — Botón `×` visible en categorías y etiquetas de Nuevo Producto + compresión de imágenes con límite de 2 MB
- **Nuevo/Editar producto (`ProductFormModal.tsx`, `inventory/page.tsx`):**
  - Botón `×` ahora **siempre visible** en las píldoras de etiquetas (antes oculto hasta hover) y agregado botón `×` para eliminar categorías directo desde la píldora (igual que en Carta Digital QR), limpiando también la selección del formulario al eliminar.
- **Compresión y límite de 2 MB en fotos (`image-compress.ts`, `inventory/page.tsx`, `compras/page.tsx`):**
  - Agregado parámetro `maxBytes` a `compressImageFile` y aplicada compresión previa con límite estricto de **2 MB** por foto al subir imágenes de productos en Inventario y Compras.
- **Archivos:** `apps/web/src/components/inventory/ProductFormModal.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/app/(dashboard)/compras/page.tsx`, `apps/web/src/lib/image-compress.ts`, `CHANGELOG.md`.

### `fix/ux(product-modal-viewport)` (20:27) — Modal de Nuevo/Editar Producto optimizado para entrar completo sin scroll en escritorio
- **Modal de producto (`apps/web/src/components/inventory/ProductFormModal.tsx`):**
  - Ampliado a `max-w-3xl`, integrada la **Unidad de medida** en la misma fila de `SKU` / `Código de barras` (ahorrando una fila entera), compactados el espaciado vertical y la fila de *Descripción + Destacar en promociones* para que todo el formulario entre en un solo viewport de escritorio sin scrollear.
- **Archivos:** `apps/web/src/components/inventory/ProductFormModal.tsx`, `CHANGELOG.md`.

### `fix(weighing-scale-gate)` (19:56) — Ocultar completamente unidades de medida, peso y balanzas cuando está desactivado en Configuración
- **Respeto estricto de `tenant.weighingScaleEnabled` (`ProductFormModal.tsx`, `inventory/page.tsx`, `compras/page.tsx`, `pos/page.tsx`):**
  - Cuando *Venta por peso / unidades de medida y balanzas* está apagado en Configuración, desaparecen por completo el selector de unidad de medida, la sección de balanza/PLU, el botón *Conectar balanza USB* en `Herramientas ▾`, el listener automático HID/Serial en Inventario, la columna *Unidad* en *Nueva Orden de Compra* y los sufijos `/kg` o modal de peso en POS.
- **Archivos:** `apps/web/src/components/inventory/ProductFormModal.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/app/(dashboard)/compras/page.tsx`, `apps/web/src/app/(dashboard)/pos/page.tsx`, `CHANGELOG.md`.

### `feat/arca-direct-wa-purchases` (11:45) — ARCA directo (WSAA + WSFEv1), envío de facturas/remitos por WhatsApp, fix tablet ARCA y Compras con factura adjunta + proveedor inline
- **ARCA 100% directo sin terceros (`apps/api/src/services/afip.service.ts`):**
  - Reemplazada la dependencia de proxy `@afipsdk/afip.js` por cliente SOAP directo contra **WSAA** (firma CMS/PKCS#7 en memoria con `node-forge` + caché de token ~11 h por CUIT/entorno) y **WSFEv1** oficial de ARCA (`FECompUltimoAutorizado` + `FECAESolicitar` en Homologación y Producción).
  - Mantiene soporte completo para Factura A/B/C, Notas de Crédito A/B/C (`CbtesAsoc`), alícuotas IVA `21% / 10,5% / 27% / 0%`, RG ARCA 5616 (`CondicionIVAReceptorId`), QR oficial (RG 4892) y modo simulación sin certificados.
- **Envío de Facturas y Remitos por WhatsApp (`billing.routes.ts`, `billing/page.tsx`):**
  - Nuevo endpoint `POST /api/billing/send-whatsapp/:docId` que envía el PDF del comprobante desde la sesión de WhatsApp propia del comercio (Baileys `sendWhatsAppPdf`) y devuelve fallback `wa.me` si todavía no vinculó WhatsApp.
  - Botón verde **WhatsApp** en cada comprobante emitido (ARCA, NC, Remito, Factura interna) con modal que pre-carga automáticamente el teléfono del cliente si está asociado a la venta.
- **Facturación ARCA en tablets (`billing/page.tsx`):**
  - Movido el breakpoint de tabla vs tarjetas de `lg:` (`1024px`) a `xl:` (`1280px`) para evitar el corte del botón `Factura ARCA` en tablets con Sidebar abierto.
- **Compras mejoradas (`compras/page.tsx`, `purchases.routes.ts`, `schema.prisma`):**
  - Migración `20261225113500_purchase_invoice_attachment` (`Purchase.invoiceFileUrl`, `invoiceFileName`) para adjuntar imagen o PDF de la factura del proveedor y verla/descargarla desde el historial.
  - Alta inline de **Proveedor** desplegable dentro de *Nueva Orden de Compra* (automática si aún no hay proveedores cargados, o mediante `+ Nuevo`).
  - Etiqueta de botón simplificada a **`+ Producto nuevo`**.
- **Archivos:** `apps/api/package.json`, `apps/api/src/services/afip.service.ts`, `apps/api/src/routes/billing.routes.ts`, `apps/api/src/routes/purchases.routes.ts`, `apps/web/src/app/(dashboard)/billing/page.tsx`, `apps/web/src/app/(dashboard)/compras/page.tsx`, `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20261225113500_purchase_invoice_attachment/migration.sql`, `CHANGELOG.md`.

### `feat/ux(arca-inventory-scale-purchases-pos)` (11:15) — Rediseño de Facturación ARCA, Inventario simplificado con balanzas/unidades/listas de precios, Compras con costo real y POS táctil mejorado
- **Facturación ARCA responsiva (`apps/web/src/app/(dashboard)/billing/page.tsx`):**
  - Vista de **tarjetas responsivas** en `< lg` (sin scroll horizontal) y tabla compacta en 5 columnas en escritorio (`lg+`) con los 3 botones (`Remito`, `Fact. int.`, `Factura ARCA` / `Nueva ARCA`) en una sola fila horizontal.
  - Corregido el filtro de comprobantes ARCA para incluir `AFIP_A` y ajustado el label de CUIT/DNI según el tipo de factura en el modal de emisión.
- **Inventario simplificado + Unidades de medida + Balanzas a full + Listas de Precios (`inventory/page.tsx`, `ProductFormModal.tsx`, `ExportPriceListsModal.tsx`, `scale-parser.ts`, `weight-display.ts`, `products.routes.ts`):**
  - Migrados `Product.stock` y `Product.minStock` a `Float` (`DOUBLE PRECISION`) en `schema.prisma` (`20261225104000_product_decimal_stock`) para soportar stock decimal en `kg`, `g`, `lt`, `ml`, `m`, `cm` manteniendo enteros en `u`.
  - Selector de **Unidad de medida** siempre visible en *Básico* del producto; el precio se muestra por la unidad elegida (`$ X / kg`) en Inventario y POS, y las unidades (`u`) operan como unidad estándar.
  - **Soporte a full de balanzas en Inventario:** listener automático USB HID / etiquetas EAN-13 (`20...`) + conexión en vivo Web Serial (`Balanza`). Al detectar un peso en Inventario, abre automáticamente el alta de producto nuevo con el peso cargado y foco en Nombre (o actualiza el peso si el modal ya está abierto).
  - **Header simplificado:** agrupados *Categorías*, *Mermas*, *Etiquetas*, *Ajustar precios (%)* y *Balanza* bajo **`Herramientas ▾`**; buscadory filtro de tipo unificados en una sola fila.
  - **Planilla de costos (`.xlsx`)** y **Exportador de Listas de Precios (`ExportPriceListsModal.tsx`)** con márgenes configurables lado a lado (sobre Costo o Precio actual), redondeo comercial, modo cliente/interno y descarga en **Excel (`.xlsx`) y PDF**.
- **Compras conectadas al Inventario (`compras/page.tsx`, `purchases.routes.ts`, `schema.prisma`):**
  - Migración `20261225111000_purchases_landed_cost_lot_decimal`: `Purchase.purchaseDate`, `extraCosts`, `extraCostsNotes`, `extraCostsSplitMode`, `PurchaseItem.unit`, `effectiveUnitCost`, `lotNumber` y `quantity`/`remainingQuantity` decimales.
  - En *Nueva Compra*: múltiples productos (existentes o **alta rápida de producto nuevo al vuelo**), foto por producto, unidad de medida, cantidad decimal, lote y vencimiento opcionales, fecha de compra editable y **costos extra (envío/flete)** prorrateados automáticamente al costo real unitario en Inventario.
- **POS y Teclado Virtual híbrido Android (`pos/page.tsx`, `VirtualKeyboard.tsx`):**
  - Cantidad editable tipeando números directo en el carrito del POS además de `-` y `+`, y apertura automática del modal de peso para cualquier producto con unidad fraccionada.
  - `VirtualKeyboard` en modo híbrido Android (Opción B): bloquea el teclado nativo de Android (`inputmode="none"`) y abre nuestro teclado automáticamente en campos numéricos; en campos de texto habilita el disparador en todos los inputs y agrega el toggle persistente **`Solo propio: ON/OFF`** para tablets/mostradores Android.
- **Archivos:** `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20261225104000_product_decimal_stock/migration.sql`, `packages/database/prisma/migrations/20261225111000_purchases_landed_cost_lot_decimal/migration.sql`, `apps/api/src/routes/products.routes.ts`, `apps/api/src/routes/purchases.routes.ts`, `apps/web/src/app/(dashboard)/billing/page.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/app/(dashboard)/compras/page.tsx`, `apps/web/src/app/(dashboard)/pos/page.tsx`, `apps/web/src/components/inventory/ProductFormModal.tsx`, `apps/web/src/components/inventory/ExportPriceListsModal.tsx`, `apps/web/src/components/ui/VirtualKeyboard.tsx`, `apps/web/src/lib/scale-parser.ts`, `apps/web/src/lib/weight-display.ts`, `CHANGELOG.md`.

---

## 2026-12-24

### `fix(csp)` (17:37) — Permitir `static.cloudflareinsights.com` en `connect-src` para el fetch del Service Worker
- **CSP (`apps/web/next.config.mjs`):** agregado `https://static.cloudflareinsights.com` a `connectSources` (`connect-src`) para que el `fetch()` interceptado por `sw.js` sobre el beacon de Cloudflare Analytics no genere errores de CSP en consola.
- **Archivos:** `apps/web/next.config.mjs`, `CHANGELOG.md`.

### `fix/responsive(clients-billing-wizard)` (17:04) — Portal en Asistente de configuración y responsividad en Clientes y Facturación ARCA
- **Asistente de configuración inicial (`apps/web/src/components/onboarding/BusinessSetupWizard.tsx`):**
  - Renderizado vía `createPortal` en `#tenant-dashboard-root` (fallback `document.body`) con `z-[9990]`, resolviendo la superposición del Sidebar sobre el modal del asistente.
- **Facturación ARCA (`apps/web/src/app/(dashboard)/billing/page.tsx`):**
  - Pestañas con `flex-wrap` (sin corte ni scrollbar horizontal) y tarjetas KPI (`Facturadas`, `Sin facturar`, `Total página`) en `grid-cols-1 sm:grid-cols-2 lg:grid-cols-3` con `min-w-0` y `truncate` para que el total nunca desborde la tarjeta.
- **Clientes (`apps/web/src/app/(dashboard)/clientes/page.tsx`):**
  - Vista de tarjetas responsivas en `< lg` (mobile y tablets con Sidebar abierto) mostrando nombre, código/documento, contacto, puntos, cuenta corriente, estado y acciones sin scroll horizontal; mantiene la tabla completa en `lg+`.
- **Limpieza de consola / errores 404 y CSP (`keep-alive-registry.ts`, `next.config.mjs`, `pos/page.tsx`):**
  - Corregido warm-up de Mesas de `/tables` (404) a `/tables/board` en `keep-alive-registry.ts`.
  - Habilitado `https://static.cloudflareinsights.com` (`script-src`) y `https://cloudflareinsights.com` (`connect-src`) en CSP de `next.config.mjs`.
  - Validado formato de `product.imageUrl` (`http(s)://`, `/` o `data:image/`) antes de renderizar `<img>` en el POS para evitar 404 por URLs inválidas.
- **Archivos:** `apps/web/src/components/onboarding/BusinessSetupWizard.tsx`, `apps/web/src/app/(dashboard)/billing/page.tsx`, `apps/web/src/app/(dashboard)/clientes/page.tsx`, `apps/web/src/lib/keep-alive-registry.ts`, `apps/web/next.config.mjs`, `apps/web/src/app/(dashboard)/pos/page.tsx`, `CHANGELOG.md`.

### `fix/responsive(carta-pos-mesas)` (16:58) — Corrección de responsividad en tablets y ventanas medianas en Carta Digital QR, POS y Mesas
- **POS (`apps/web/src/app/(dashboard)/pos/page.tsx`):**
  - Movido el breakpoint del split 2-columnas de `md:` (768 px) a `lg:` (1024 px) con anchos fluidos (`lg:w-[360px] xl:w-[420px] 2xl:w-[480px]`) para evitar que el panel de Ticket aplaste el catálogo a ~170 px en tablets (~850 px) con Sidebar abierto.
  - Grilla de productos cambiada a `grid-cols-[repeat(auto-fill,minmax(168px,1fr))]` y barra superior con `flex-wrap`, evitando cards colapsadas y botones superpuestos sobre el Ticket; el botón flotante mobile/tablet de Ticket ahora también aparece cuando hay una mesa activa.
- **Carta Digital QR (`apps/web/src/app/(dashboard)/carta/page.tsx`):**
  - Agregado `flex-wrap` a los tabs y a la barra de filtros (`min-w-[200px]` en buscador y `whitespace-nowrap` en `Personalizado` / `Más barato → caro`), evitando que el buscador se achique a 40 px o se corte *Importar*.
- **Mesas (`apps/web/src/app/(dashboard)/mesas/page.tsx`):**
  - KPIs de estado (`Libres`, `Ocupadas`, `Esperando cuenta`, `Reservadas`) pasados a `grid-cols-2 xl:grid-cols-4` con `min-w-0`, `truncate` y `shrink-0` en el contador para evitar que los números se salgan del borde en tablets.
- **Archivos:** `apps/web/src/app/(dashboard)/pos/page.tsx`, `apps/web/src/app/(dashboard)/carta/page.tsx`, `apps/web/src/app/(dashboard)/mesas/page.tsx`, `CHANGELOG.md`.

### `feat/fix(inventory-shrinkage-retail-orders)` (14:52) — Mermas con pestañas/historial, Inventario pulido, fix `/pedidos` en Comercio y WhatsApp automático de tracking
- **Modal de Mermas renovado (`apps/web/src/components/inventory/ShrinkageModal.tsx`):**
  - Dividido en 2 pestañas: **Agregar merma** (usando `CustomSelect` con buscador para Producto/Insumo y `CustomSelect` para Motivo) e **Historial de mermas** (`GET /api/shrinkage` con filtro `7`/`30`/`90 días`, costo total perdido y detalle de cada registro).
  - Soporte explícito para unidades de medida (`kg`, `m`, `lt`, `u`, etc.) con cantidades decimales (`step="any"`) y vista previa del stock resultante.
- **Inventario más limpio y navegable (`apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/app/globals.css`):**
  - Eliminado el botón viejo de *Listas*, unificados *Exportar CSV* e *Importar Excel* en un único botón desplegable **`Importar / Exportar ▾`**, separado *Ajustar precios (%)* junto al buscador, y agregadas **flechitas (`‹` / `›`)** con scroll suave y utilidad `.no-scrollbar` para navegar categorías sin cortes.
- **Fix crítico `/pedidos` en Comercio y Servicios (`DashboardShell.tsx`, `pos/page.tsx`, `Sidebar.tsx`):**
  - Corregida la guarda que exigía `hasMenu` (*Carta Digital QR*) para montar `/pedidos`, lo que dejaba la pantalla vacía en Comercio/Servicios. Ahora en `RETAIL` depende de `!disabledModules.includes('mod:pedidos')` + `hasEcommerce || hasOnlineOrders` (tanto en el shell, como en el botón rápido del POS y el contador del Sidebar).
- **WhatsApp automático al cargar seguimiento (`apps/api/src/routes/menu.routes.ts`, `apps/web/src/app/(dashboard)/pedidos/page.tsx`):**
  - `PATCH /api/menu/orders/:id/shipping` ahora envía automáticamente un mensaje de WhatsApp al cliente con el correo, código de seguimiento, link directo de tracking y dirección de destino cuando se carga o actualiza un `trackingNumber`.
- **Archivos:** `apps/web/src/components/inventory/ShrinkageModal.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/app/globals.css`, `apps/web/src/components/layout/DashboardShell.tsx`, `apps/web/src/components/layout/Sidebar.tsx`, `apps/web/src/app/(dashboard)/pos/page.tsx`, `apps/web/src/app/(dashboard)/pedidos/page.tsx`, `apps/api/src/routes/menu.routes.ts`, `CHANGELOG.md`.

### `feat/ux(wizard-plans-navbar-cancel)` (12:30) — Asistente completo con Impresora/Pagos, Planes comerciales claros, Navbar auto-hide, inputs sin flechas y Cancelación integral de pedidos
- **Inputs numéricos limpios (`apps/web/src/app/globals.css`):**
  - Ocultados globalmente los spinners/flechas nativas de `input[type="number"]` (`::-webkit-inner-spin-button`, `::-webkit-outer-spin-button`, `appearance: textfield`) para evitar superposición con el ícono del teclado numérico táctil (Precios Mayoristas y todo el sistema).
- **Planes del Landing y `/precios` con foco comercial real (`apps/web/src/lib/plan-catalog.ts`):**
  - Reescritos los textos y bullets de `Menú QR`, `Inicial`, `Plus` y `Pro` en español argentino claro, reflejando los módulos reales de cada tier y eliminando jerga técnica, rutas internas (`/visor-cliente`, `(4:3)`, `DD-MM-YYYY`) y duplicados entre Plus y Pro.
- **Navbar del Landing con auto-ocultado inteligente (`apps/web/src/app/page.tsx`):**
  - El navbar permanece fijo arriba, se oculta suavemente (`-translate-y-full`) al scrollear hacia abajo y vuelve a aparecer al instante al scrollear hacia arriba o al llegar al tope.
- **Asistente de configuración inicial renovado (`BusinessSetupWizard.tsx`):**
  - Eliminado el bloque redundante de *Rubro específico* en el paso 2.
  - Renombrados los toggles de caja a **`Apertura automática de caja`** y **`Cierre automático de caja`** (sin abreviar "auto").
  - Nuevo paso dedicado **Impresora y Tickets** con conexión directa de impresora térmica USB (WebUSB), listado de impresoras vinculadas, botón **Imprimir prueba**, tamaño de papel (`80mm`/`58mm`/`A4`), pie de ticket, impresión automática al cobrar y guardado PDF en carpeta.
  - Nuevo paso opcional **Medios de Pago y Precios** con reglas rápidas sin signo menos (`Descuento | Sin ajuste | Recargo`) para Efectivo/Crédito y switch de Precios Mayoristas en Tienda Online (Comercio/Servicios).
- **Cancelación integral de pedidos E-commerce / Carta QR (`menu.routes.ts`, `pedidos/page.tsx`):**
  - Al cancelar un pedido que ya tenía cobro registrado (`saleId`), el backend anula atómicamente la venta asociada (`deletedAt`), repone el stock y notifica en tiempo real a Ventas y Caja (`sale:created`, `cash:updated`).
  - En `/pedidos`, el modal de confirmación avisa explícitamente cuando el pedido ya tiene cobro registrado (recordando gestionar el reintegro si fue por Mercado Pago/transferencia) y `buildOrderTicket` respeta `order.status === 'CANCELLED'` al reimprimir tickets desde la pestaña Cancelados.
- **Archivos:** `apps/web/src/app/globals.css`, `apps/web/src/lib/plan-catalog.ts`, `apps/web/src/app/page.tsx`, `apps/web/src/components/onboarding/BusinessSetupWizard.tsx`, `apps/api/src/routes/menu.routes.ts`, `apps/web/src/app/(dashboard)/pedidos/page.tsx`, `CHANGELOG.md`.

### `feat/ux(module-icons-wholesale-discount)` (10:58) — Banco centralizado de íconos de módulos en toda la app y columna de Descuento % en Precios Mayoristas
- **Fuente única de verdad para íconos de módulos (`apps/web/src/lib/module-icons.ts`):**
  - Creado `MODULE_ICONS` y `getModuleIcon(moduleKey, orderMonitorIcon)` para eliminar íconos hardcodeados o desfasados entre pantallas.
  - Conectados al banco compartido: **Panel lateral** (`Sidebar.tsx`), **Configuración → Módulos y Empleados** (`settings/page.tsx`, corrigiendo los 10 desajustes: Mesas, POS, Pedidos dinámico, Vencimientos, ARCA, Alertas, Personal, RRHH, Franquicias y Auditoría), **Asistente de configuración inicial** (`BusinessSetupWizard.tsx`, con íconos en cada módulo + bullets y toggles actualizados), **Inicio** (`dashboard/page.tsx`), **Topbar** (`Topbar.tsx`), y accesos cruzados en **POS**, **Pedidos**, **Carta Digital**, **Mesas** y **Tienda Online**.
- **Precios Mayoristas con Precio actual y cálculo de descuento en vivo (`PricingRulesCard.tsx`):**
  - Renombrada la columna de referencia a **Precio actual** y agregada la columna **Descuento** al lado de **Precio mayorista ($)** que calcula el porcentaje de descuento en tiempo real mientras se escribe (badge verde `-X%`, aviso ámbar `+X%` si supera el precio actual, o `—` si está vacío).
- **Archivos:** `apps/web/src/lib/module-icons.ts`, `apps/web/src/components/layout/Sidebar.tsx`, `apps/web/src/components/layout/Topbar.tsx`, `apps/web/src/components/onboarding/BusinessSetupWizard.tsx`, `apps/web/src/components/settings/PricingRulesCard.tsx`, `apps/web/src/app/(dashboard)/settings/page.tsx`, `apps/web/src/app/(dashboard)/dashboard/page.tsx`, `apps/web/src/app/(dashboard)/pos/page.tsx`, `apps/web/src/app/(dashboard)/pedidos/page.tsx`, `apps/web/src/app/(dashboard)/carta/page.tsx`, `apps/web/src/app/(dashboard)/mesas/page.tsx`, `apps/web/src/app/(dashboard)/ecommerce/page.tsx`, `CHANGELOG.md`.

### `feat/gastronomy(tables-divide-cash)` (00:40) — Caja con pagos mixtos/fiado, Pre-cuenta imprimible en Mesas y Dividir cuenta (solo Gastronomía)
- **Arqueo de Caja real con pagos mixtos y fiado (`apps/api/src/routes/cash-register.routes.ts`):**
  - Agregado helper `aggregateRegisterPayments` que desglosa `SalePayment` en sus buckets reales (`CASH`, `CARD`, `TRANSFER`, `CREDIT_ACCOUNT`, `VOUCHER`) manteniendo 100% de compatibilidad con ventas legacy sin `SalePayment`.
  - `expectedAmount` (efectivo esperado en cajón al cierre y en tiempo real) suma **únicamente** la porción real en `CASH`, sin inflar el efectivo con partes abonadas en tarjeta, QR, transferencia o fiado.
- **Mesas con pre-cuenta imprimible y cobro completo en POS (`TableSessionDrawer.tsx`, `tables.routes.ts`, `pos/page.tsx`):**
  - Nuevo botón **`Imprimir pre-cuenta`** en el drawer de Mesa (`/mesas`) para imprimir un comprobante de pre-cuenta limpio (escapado contra XSS) con detalle de consumos, total y saldo restante antes del cobro.
  - Al tocar **`Cobrar en POS`** desde `/mesas`, el POS abre directamente en la pestaña **`Cobrar`** con la mesa seleccionada y muestra todos los consumos ya cargados en la mesa tanto en la vista `Ticket` como en `Cobrar`.
  - `POST /api/tables/sessions/:sessionId/checkout` ahora soporta `payments[]` (pagos mixtos, cuotas, QR y `CREDIT_ACCOUNT` / fiado con movimiento en cuenta corriente) y `tipAmount`, persistiendo los `SalePayment` correspondientes.
- **Dividir cuenta separado y exclusivo de Gastronomía (`PosDivideBillModal.tsx`, `pos/page.tsx`):**
  - Nuevo modal dedicado **`Dividir cuenta`** visible **únicamente** cuando `tenant.businessProfile === 'GASTRONOMY'` (nunca en Comercio/Servicios), separado de **`Mixto / Cuotas`**, para dividir un ticket o mesa en partes iguales entre `2..12` personas eligiendo el medio de pago de cada persona y propina opcional.
- **Archivos:** `apps/api/src/routes/cash-register.routes.ts`, `apps/api/src/routes/tables.routes.ts`, `apps/web/src/components/pos/PosDivideBillModal.tsx`, `apps/web/src/components/tables/TableSessionDrawer.tsx`, `apps/web/src/app/(dashboard)/pos/page.tsx`, `CHANGELOG.md`.

### `feat/ux(wholesale-split-sales)` (00:18) — Precios Mayoristas por producto (cantidad/peso mínimo), Reglas sin signo menos y Desglose de Pagos Mixtos/Fiado en Ventas
- **Precios Mayoristas por producto (`schema.prisma`, `20261224001000_wholesale_pricing_per_product`, `products.routes.ts`, `sales.routes.ts`, `menu.routes.ts`, `PricingRulesCard.tsx`, `pos/page.tsx`, `tienda/[slug]/page.tsx`):**
  - Nuevos campos aditivos `Product.wholesalePrice`, `Product.wholesaleMinQty` y `Tenant.showWholesaleInStore`.
  - Sección **Precios Mayoristas** en *Configuración → Precios, Cuotas y Recargos* (visible únicamente en Comercio/Servicios, nunca en Gastronomía ni Carta QR) con switch **Mostrar en Tienda Online**, buscador de productos, edición inline por unidad/peso y aplicación en bloque por categoría (`PATCH /api/products/wholesale-bulk`).
  - Aplicación automática en POS y Tienda Online (validada también server-side) al alcanzar la cantidad o peso mínimo del producto (`peso >= minQty` o `unidades >= minQty`).
- **Reglas por Medio de Pago sin signo menos (`PricingRulesCard.tsx`):**
  - Reemplazado el input con signo por selector **`Descuento` | `Sin ajuste` | `Recargo`** + porcentaje positivo (100% compatible con teclado numérico táctil) y eliminado el selector redundante de listas automáticas.
- **Pagos Mixtos y Fiado visibles en Historial de Ventas (`sales.routes.ts`, `ventas/page.tsx`, `PosSplitPaymentModal.tsx`):**
  - `GET /api/sales` ahora incluye `payments[]`; `/ventas` muestra badge **`Pago Mixto`** (con resumen ej. `Efectivo + Fiado / Cta. Cte.`), etiqueta **`Fiado / Cta. Cte.`** / cuotas y el **Desglose de cobro** completo (más propina) dentro del modal de ticket.
- **Archivos:** `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20261224001000_wholesale_pricing_per_product/migration.sql`, `apps/api/src/routes/products.routes.ts`, `apps/api/src/routes/auth.routes.ts`, `apps/api/src/routes/sales.routes.ts`, `apps/api/src/routes/menu.routes.ts`, `apps/web/src/context/AuthContext.tsx`, `apps/web/src/components/settings/PricingRulesCard.tsx`, `apps/web/src/components/pos/PosSplitPaymentModal.tsx`, `apps/web/src/app/(dashboard)/pos/page.tsx`, `apps/web/src/app/(dashboard)/settings/page.tsx`, `apps/web/src/app/(dashboard)/ventas/page.tsx`, `apps/web/src/app/tienda/[slug]/page.tsx`, `CHANGELOG.md`.

## 2026-12-23

### `fix/ux(pos-carta-settings)` (23:45) — Pulido UX: Fiado y Mixto/Cuotas en pestaña Cobrar del POS, Modal Nuevo Plato minimalista, Buscador en Configuración, Billeteras MP y colores POS/Pedidos
- **POS (`pos/page.tsx`):** agregado botón directo **Fiado / Cta. Cte.** en los medios de pago y botón **Mixto / Cuotas** junto a *Cobrar* en el panel de pestañas `Ticket | Cobrar`, con modales `PosSplitPaymentModal` y `BranchStockLookupModal` montados globalmente.
- **Carta Digital QR (`carta/page.tsx`):** corregida alineación vertical entre *Nombre del plato* y *Precio* (`ARS | USD | EUR`) y rediseñado el modal *Nuevo plato* en 3 pestañas minimalistas (*Básico*, *Stock y Peso*, *Adicionales y Receta*).
- **Configuración (`settings/page.tsx`, `WalletsCard.tsx`):** agregado buscador inteligente por palabras clave y sinónimos sobre las tarjetas de Configuración; ocultado el botón *"Iniciar sesión en Mercado Pago"* cuando ya hay cuenta conectada (`Cuenta conectada ✓`) y removido el email duplicado en subtítulo.
- **Colores y Tutoriales (`color-system.ts`, `TourContext.tsx`):** vinculados `ACTION_BTN.pos` y `ACTION_BTN.orders` al color de acento del comercio (`bg-gold text-navy`) y actualizados los tutoriales guiados de `/pos`, `/inventory`, `/mesas`, `/pedidos`, `/billing`, `/cuenta-corriente`, `/devoluciones` y `/settings`.
- **Archivos:** `apps/web/src/app/(dashboard)/pos/page.tsx`, `apps/web/src/app/(dashboard)/carta/page.tsx`, `apps/web/src/app/(dashboard)/settings/page.tsx`, `apps/web/src/components/settings/WalletsCard.tsx`, `apps/web/src/lib/color-system.ts`, `apps/web/src/context/TourContext.tsx`, `CHANGELOG.md`.

### `feat/security(audit-v3)` (17:48) — Blindaje Multi-Tenant P0, Estándares UX/UI, Performance/Infra, WhatsApp Pedidos y Bloques 1–4 de Producto
- **Seguridad y Multi-Tenant (0 hallazgos P0 abiertos):**
  - Cerrado IDOR cross-tenant en `POST /api/credit-accounts` y `POST /:clientId/charge` (`credit-accounts.routes.ts`, con `checkFeature('hasCreditAccount')` y nuevo test E2E `SEC-IDOR` en `integration.e2e.test.ts`).
  - Completado `tenantGuard` en `POST /api/shipping/orders/:id/create-shipment` (+ `requireEmployeeModule('mod:pedidos')`) y en `PATCH /api/auth/tenant` + `POST /api/auth/tenant/sync-currency`.
  - Cifrado AES-256-GCM retrocompatible para credenciales Zippin/Envíopack en `shipping.routes.ts`; `publicClaimLimiter` en `PATCH /api/menu/public/claim/:token/status`; cookie `sm_platform_session` habilitada también en alias `/api/admin`; `checkFeature(...)` estandarizado en 7 routers (`quotes`, `expenses`, `returns`, `auto-purchases`, `purchases`, `suppliers`, `expiry`).
  - Consentimiento legal en DB (`20261223163000_tenant_legal_consent`: `Tenant.acceptedTermsAt` y `acceptedPrivacyAt`).
- **Interfaces UX/UI y Estándares (`helm-ops`):**
  - Creada fuente única de navegación `apps/web/src/lib/navigation-meta.ts` (alinea Sidebar y Topbar: `/ecommerce` → *Tienda Online*, `/dashboard` → *Inicio*, fallback *Prisma POS*), eliminados anglicismos visibles (*Login*, *KDS*, *Dashboard*, *Logs*) y menciones residuales de *Sistema Modular*.
  - Eliminado el 100% de `alert()` y `confirm()` nativos (0 ocurrencias en `apps/web/src`) mediante `ConfirmDialog.tsx` accesible (portaled en `#tenant-dashboard-root`) y `sonner` (incluyendo `/carta/[slug]`); endurecido `MotionModal.tsx` con `role="dialog"`, `aria-modal` y `Escape`.
  - Blindado `/visor-cliente` en Modo Oscuro (`theme-scope.ts` + `layout.tsx`), corregido layout mobile en `ventas/page.tsx`, sumados 8 presets rápidos de rubro en `BusinessSetupWizard.tsx`, y redirigido `/pagos` → `/settings?section=wallets`.
- **Performance, Infraestructura y Fix WhatsApp Pedidos:**
  - Caché TTL 20 s con invalidación explícita en `billing-status.ts`, `plan.service.ts` y `employee-module.middleware.ts` (evita 2–3 queries por request), y catálogo `plan-catalog.ts` unificado con `pricing-config.ts`.
  - Trazabilidad `X-Request-Id` y alertas críticas en `uncaughtException`/`unhandledRejection` (`index.ts`), rotación de logs + límites RAM + pool DB en `docker-compose.prod.yml`, backups off-site `rclone` + respaldo `whatsapp_sessions` en `scripts/backup-postgres.sh`, y CI con servicio `postgres:16-alpine` corriendo E2E completos (`.github/workflows/ci.yml`).
  - Corregidos 4 bugs reales en notificaciones WhatsApp de pedidos (`whatsapp.service.ts`, `menu.routes.ts`): limpieza de `0` y `15` argentinos tras `+54`/`549`, espera de 5 s + reintento en reconexión de socket, inclusión de `businessProfile` en `/public/claim` y retorno de estado `whatsappNotification`.
- **Nuevas Funcionalidades (Bloques 1–4, migración idempotente `20261223170000_blocks_1_2_3_core_features`):**
  - **Precios, Cuotas y Pagos Mixtos:** centro unificado `PricingRulesCard.tsx` (`/settings?section=pricing-rules`, `/api/pricing-rules`) + `PosSplitPaymentModal.tsx` en `/pos` (Efectivo, Débito, Crédito en cuotas con recargo o sin interés, Transferencia, QR, Cuenta Corriente atómica y Propina digital fuera de lo fiscal).
  - **Alerta vencimiento certificado ARCA X.509** (`health-alerts.service.ts`, `afip-config.routes.ts`), **Impresión masiva de etiquetas Code128 SVG** A4/Térmica (`barcode-svg.ts`, `BarcodeLabelsModal.tsx` en `/inventory`), **Stock en otras sucursales desde POS** (`GET /api/franchise/stock-lookup`, `BranchStockLookupModal.tsx`), **Control de Mermas** (`/api/shrinkage`, `ShrinkageModal.tsx`), **Recordatorios WhatsApp 24h de Turnos** (`appointment-reminder-cron.ts`), **Ficha Técnica Cliente** (`/api/clients/:id/notes`), **Hub Delivery** (`/api/menu/webhooks/delivery/:provider`) y **OAuth + Webhooks + Sync real de Tiendanube y Mercado Libre con envíos** (`ecommerce-channels.service.ts`, con botones deshabilitados como *Próximamente* en UI junto a wallets no-MP hasta activar credenciales).
- **Archivos:** `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20261223163000_tenant_legal_consent/migration.sql`, `packages/database/prisma/migrations/20261223170000_blocks_1_2_3_core_features/migration.sql`, `apps/api/src/**`, `apps/web/src/**`, `docker-compose.prod.yml`, `.env.example`, `.github/workflows/ci.yml`, `scripts/backup-postgres.sh`, `pdfs/Auditoria_y_Mapa_Funcionalidades_Prisma_POS.pdf`, `CHANGELOG.md`.

### `security/perf(audit-v2)` (09:05) — Auditoría y Blindaje de Módulos Nuevos (Vales, Franquicias V2, IVA Digital, Billeteras, Proveedores y Reposición)
- **Security:**
  - Cerrada race condition de doble gasto en canje de vales/gift-cards (`sales.routes.ts`: optimistic concurrency + `{ decrement }` atómico).
  - Protegido `POST /api/vouchers` con `requireAdmin` y validación multi-tenant de `clientId` (cierra emisión libre por empleados e IDOR cross-tenant).
  - Cerrados IDORs cross-tenant en `defaultSupplierId` (`auto-purchases.routes.ts`) y `purchaseId` + race condition en imputación de pagos a proveedores (`suppliers.routes.ts`).
  - Firmado parámetro OAuth `state` con HMAC-SHA256 en billeteras no-MP (`wallets.routes.ts`), agregado `tenantGuard` en `notifications.routes.ts` y `umask 077` en `scripts/backup-postgres.sh`.
  - Cerrado XSS en `document.write` de `printArcaDoc` y `buildDocWindow` (`billing/page.tsx`).
- **Fixed:**
  - Corregido `switch-branch` de Franquicias V2 en `middleware/auth.ts` usando `homeTenantId ?? tenantId` (evita `401` tras 15 s y `403` que atrapaba al admin HQ) y lock atómico de stock en transferencias entre sucursales (`franchise.routes.ts`).
  - Corregido Libro IVA Digital (`iva-digital.service.ts`) para excluir ventas anuladas (`deletedAt: null`) y prorratear alícuotas IVA en ventas con descuentos/vales.
  - Corregido loop de refetch que borraba ediciones al cambiar proveedor en `pedidos-auto/page.tsx`, limpieza de `appliedVoucher` en `pos/page.tsx` (`startNewSale`) y manejo de errores (`catch`) en `compras/page.tsx`.
  - Corregido contraste WCAG AA en `WalletQrPickerModal.tsx` y agregado guard de ruta `/franquicias` en `DashboardShell.tsx`.
- **Perf & DB:**
  - Eliminado N+1 en `auto-purchases.routes.ts` (`saleItem.groupBy`), lazy-loading (`next/dynamic`) de `FiscalPositionPanel` e `IvaDigitalExportModal` en `/billing` (evita cargar `xlsx` ~500 KB al entrar), `document.hidden` en `OperationalHealthBanner.tsx`, `loadCatalog(true)` silencioso en POS y 2 índices compuestos aditivos (`20261223090000_perf_supplier_ap_indexes`).
- **Archivos:** `apps/api/src/middleware/auth.ts`, `apps/api/src/routes/sales.routes.ts`, `apps/api/src/routes/vouchers.routes.ts`, `apps/api/src/routes/franchise.routes.ts`, `apps/api/src/routes/auto-purchases.routes.ts`, `apps/api/src/routes/suppliers.routes.ts`, `apps/api/src/routes/wallets.routes.ts`, `apps/api/src/routes/notifications.routes.ts`, `apps/api/src/services/iva-digital.service.ts`, `apps/api/scripts/run-integration-tests.mjs`, `apps/web/src/app/(dashboard)/billing/page.tsx`, `apps/web/src/app/(dashboard)/pedidos-auto/page.tsx`, `apps/web/src/app/(dashboard)/pos/page.tsx`, `apps/web/src/app/(dashboard)/compras/page.tsx`, `apps/web/src/components/layout/OperationalHealthBanner.tsx`, `apps/web/src/components/layout/DashboardShell.tsx`, `apps/web/src/components/pos/WalletQrPickerModal.tsx`, `scripts/backup-postgres.sh`, `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20261223090000_perf_supplier_ap_indexes/migration.sql`, `docs/AUDITORIA_ACTUAL.md`, `docs/ESTADO_PROYECTO.md`, `CHANGELOG.md`.

## 2026-12-22

### `fix(settings/modules)` (22:16) — Habilitar activar/desactivar Franquicias en Configuración → Módulos y alinear todos los módulos del Sidebar
- **Franquicias configurable en todos los planes (`Sidebar.tsx`, `settings/page.tsx`):** agregado `moduleKey: 'mod:franquicias'` en el Sidebar (oculto en `MENU_ONLY` y con retrocompatibilidad con `hasFranchise`) y habilitado el toggle en *Configuración → Módulos de tu plan* para que cualquier comercio pueda mostrar u ocultar `/franquicias` al instante.
- **Limpieza del catálogo de módulos:** removida la entrada duplicada de E-commerce en Gastronomía y actualizada la etiqueta de `hasPaymentGateway` a *Billeteras y Cobros Digitales*.
- **Archivos:** `apps/web/src/components/layout/Sidebar.tsx`, `apps/web/src/app/(dashboard)/settings/page.tsx`, `CHANGELOG.md`.

### `feat(carta/horarios)` (14:35) — Clarificar switch "Recibir pedidos fuera de horario" en Horarios y Caja + aviso al cliente en Carta Pública
- **Horarios y Caja (`BusinessHoursCard.tsx`):** renombrado el switch de Carta Pública a **"Recibir pedidos fuera de horario"** (en lugar de *"Limitar pedidos en Carta Pública"*), con descripción explícita de ambos estados y manteniendo el corte anticipado cuando está desactivado.
- **Carta Pública (`/carta/[slug]`):** cuando el local está fuera de horario pero tiene habilitado recibir pedidos, muestra un aviso limpio en la carta, antes de confirmar el carrito y en la pantalla de **¡Pedido recibido!** indicando que el pedido será tratado cuando el local abra (incluyendo próxima apertura).
- **Archivos:** `apps/web/src/components/settings/BusinessHoursCard.tsx`, `apps/web/src/app/carta/[slug]/page.tsx`, `CHANGELOG.md`.

### `feat(pos/wallets)` (11:05) — Selector multi-billetera en POS cuando hay 2 o más wallets activas
- **POS adaptado a múltiples billeteras (`pos/page.tsx`, `WalletQrPickerModal.tsx`):** el POS consulta `/api/wallets` y si hay 2 o más billeteras activas habilitadas en POS cambia el botón `QR MP` a **`QR`** abriendo un selector minimalista para elegir con qué billetera cobrar (Mercado Pago abre el QR dinámico real; Transferencia Bancaria muestra Alias/CBU copiable; las demás muestran la cuenta activa y confirmación de cobro).
- **Archivos:** `apps/web/src/components/pos/WalletQrPickerModal.tsx`, `apps/web/src/app/(dashboard)/pos/page.tsx`, `CHANGELOG.md`.

### `fix(wallets/mp)` (10:57) — Conectar módulo Billeteras al flujo OAuth real de Mercado Pago (`/api/payments/mp/oauth/callback`)
- **Integración real:** `POST /api/wallets/MERCADO_PAGO/connect-link` ahora delega en `buildMpAuthorizeUrl` (HMAC firmado), y `/api/payments/mp/oauth/callback` registra/activa automáticamente la cuenta en `WalletAccount` y redirige a `/settings?section=wallets&mp_connected=1`.
- **Archivos:** `apps/api/src/routes/wallets.routes.ts`, `apps/api/src/routes/payments.routes.ts`, `CHANGELOG.md`.

### `refactor(wallets/settings)` (10:39) — Mover módulo Billeteras dentro de Configuración (sin tocar el menú lateral ni los planes)
- **Ubicación unificada:** `Billeteras y Medios de Pago` pasó a ser una sección propia dentro de **Configuración → Plan e Integraciones** (`/settings?section=wallets`, `WalletsCard.tsx`), disponible automáticamente para los planes Inicial, Plus, Pro y Personalizado (oculto únicamente en `MENU_ONLY`, que no tiene pagos), removiendo la entrada del menú lateral.
- **Archivos:** `apps/web/src/components/settings/WalletsCard.tsx`, `apps/web/src/app/(dashboard)/settings/page.tsx`, `apps/web/src/app/(dashboard)/pagos/page.tsx`, `apps/web/src/components/layout/Sidebar.tsx`, `apps/api/src/routes/wallets.routes.ts`, `CHANGELOG.md`.

### `feat(wallets)` (10:33) — Módulo centralizado de Billeteras multi-cuenta y limpieza de toggles de pago dispersos
- **Módulo Billeteras (`/pagos` en el menú lateral):**
  - Migración idempotente `20261222120000_wallet_accounts_module`: modelo `WalletAccount` con soporte multi-cuenta por proveedor y regla de **una sola cuenta activa por billetera** (`PATCH /api/wallets/:id/activate`), credenciales cifradas AES-256-GCM (`encryptSecret`) y sincronización automática con POS/Tienda para Mercado Pago.
  - Preparados los 6 proveedores con botón de inicio de sesión OAuth (`POST /api/wallets/:provider/connect-link`) y alta manual de múltiples cuentas: **Mercado Pago**, **Nave / MODO**, **Ualá Bis**, **Getnet**, **Payway** y **Transferencia Bancaria** (Alias/CBU), con toggles por canal (*POS* y *Web / Tienda*).
- **Limpieza centralizada de medios de pago:** eliminados los toggles dispersos de Mercado Pago / pagos online de Tienda Online (`/ecommerce`, renombrada pestaña a *Envíos y Retiro*), `DeliveryConfigCard`, `HardwareOperationsCard` y `BusinessSetupWizard`.
- **Archivos:** `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20261222120000_wallet_accounts_module/migration.sql`, `apps/api/src/index.ts`, `apps/api/src/routes/wallets.routes.ts`, `apps/web/src/app/(dashboard)/pagos/page.tsx`, `apps/web/src/components/layout/Sidebar.tsx`, `apps/web/src/app/(dashboard)/ecommerce/page.tsx`, `apps/web/src/components/settings/DeliveryConfigCard.tsx`, `apps/web/src/components/settings/HardwareOperationsCard.tsx`, `apps/web/src/components/onboarding/BusinessSetupWizard.tsx`, `CHANGELOG.md`.

### `style(ui)` (10:18) — Eliminación completa del ícono de estrellitas (`Sparkles`) en todo el frontend
- **Limpieza visual "anti-IA":** Removidas las 14 apariciones del ícono `Sparkles` en todo `apps/web/src` (etiqueta *Destacado* en Inventario y Carta QR, generador de variantes, registro, visor cliente, modales de pago/planes, configuración, landing y platform), reemplazándolas por íconos sobrios (`Tag`, `Plus`, `SlidersHorizontal`, `CheckCircle2`, `Layers`, `Droplets`).
- **Archivos:** `apps/web/src/components/ui/ProductTagBadge.tsx`, `apps/web/src/app/(dashboard)/carta/page.tsx`, `apps/web/src/app/(dashboard)/settings/page.tsx`, `apps/web/src/app/carta/[slug]/page.tsx`, `apps/web/src/app/platform/tenants/page.tsx`, `apps/web/src/app/signup/page.tsx`, `apps/web/src/app/visor-cliente/page.tsx`, `apps/web/src/components/billing/BankTransferModal.tsx`, `apps/web/src/components/billing/CustomPlanBuilder.tsx`, `apps/web/src/components/inventory/ProductVariantsEditor.tsx`, `apps/web/src/components/landing/HeroTypewriter.tsx`, `apps/web/src/components/landing/PosByRubro.tsx`, `apps/web/src/components/pos/PosAdvancedModals.tsx`, `apps/web/src/components/settings/HardwareOperationsCard.tsx`, `CHANGELOG.md`.

### `fix(alerts/whatsapp)` (10:06) — Corregir falso positivo de "WhatsApp desconectado" en el banner operativo
- **Causa:** `health-alerts.service.ts` consultaba `whatsappSession.status !== 'CONNECTED'` (mayúsculas, tabla DB), mientras Baileys guarda el estado en vivo en minúsculas (`'connected'`) en `getWhatsAppStatus(tenantId)`.
- **Solución:** `getTenantOperationalAlerts` ahora consulta el estado real en vivo vía `getWhatsAppStatus(tenantId)` (solo alerta si `status === 'disconnected'`) y el enlace del banner lleva directo a `/settings?section=integrations`.
- **Archivos:** `apps/api/src/services/health-alerts.service.ts`, `CHANGELOG.md`.

### `feat(public-prices/import/backup)` (10:02) — Listas de precios en webs públicas, Plantillas Excel actualizadas, Importar Clientes/Proveedores y Respaldo completo del local
- **Listas de precios visibles en webs públicas (`/tienda/[slug]`, `/carta/[slug]`, `/reservas/[slug]`):**
  - Migración idempotente `20261222110000_price_list_public_visibility`: campo `PriceList.publicVisibility` (`INTERNAL` | `PRIMARY` | `SECONDARY`).
  - Selector de visibilidad por lista en `PriceListsModal.tsx` (*Solo POS*, *Web pública*, *Principal web*); `PublicPriceBlock.tsx` y `public-price-lists.ts` muestran el precio protagonista y todas las listas públicas habilitadas en Tienda Online, Carta Digital QR y Reservas.
- **Plantillas Excel e importador inteligente de Inventario actualizados:**
  - `smart-excel-import.ts`, `SmartExcelImportModal.tsx` y `POST /api/products/import` incorporan **Código de barras**, **Alícuota IVA (%)**, **Proveedor habitual** (matcheo automático por nombre) y **Variantes** (`Nombre:Stock | ...`).
- **Importación Excel de Clientes y Proveedores con anti-duplicados:**
  - Nuevos endpoints `POST /api/clients/import` y `POST /api/suppliers/import` con detección de duplicados (teléfono/DNI en clientes, CUIT/nombre en proveedores) y modo *Omitir* o *Actualizar*.
  - Componente reutilizable minimalista `EntityExcelImportModal.tsx` con descarga de plantilla modelo conectado en `/clientes` y `/proveedores`.
- **Respaldo completo de datos del local en Configuración (`/settings`):**
  - Endpoint `GET /api/tenants/export-backup` (solo `ADMIN`, filtrado por `tenantId`, sin contraseñas/PINs/claves/tokens, con rate-limit y registro en `AuditLog`).
  - Tarjeta `TenantBackupCard.tsx` en *Configuración → Comercio y Mi Cuenta* con **Descargar todo en Excel (`.xlsx` multi-hoja)** y **Respaldo técnico (`.json`)**.
- **Archivos:** `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20261222110000_price_list_public_visibility/migration.sql`, `apps/api/src/routes/price-lists.routes.ts`, `apps/api/src/routes/menu.routes.ts`, `apps/api/src/routes/public-booking.routes.ts`, `apps/api/src/routes/products.routes.ts`, `apps/api/src/routes/clients.routes.ts`, `apps/api/src/routes/suppliers.routes.ts`, `apps/api/src/routes/tenants.routes.ts`, `apps/web/src/lib/public-price-lists.ts`, `apps/web/src/lib/smart-excel-import.ts`, `apps/web/src/components/inventory/PriceListsModal.tsx`, `apps/web/src/components/public/PublicPriceBlock.tsx`, `apps/web/src/components/products/SmartExcelImportModal.tsx`, `apps/web/src/components/ui/EntityExcelImportModal.tsx`, `apps/web/src/components/settings/TenantBackupCard.tsx`, `apps/web/src/app/tienda/[slug]/page.tsx`, `apps/web/src/app/carta/[slug]/page.tsx`, `apps/web/src/app/reservas/[slug]/page.tsx`, `apps/web/src/app/(dashboard)/clientes/page.tsx`, `apps/web/src/app/(dashboard)/proveedores/page.tsx`, `apps/web/src/app/(dashboard)/settings/page.tsx`, `CHANGELOG.md`.

### `feat(inventory/pos/billing/suppliers)` (09:38) — Modal Producto minimalista, Variantes, Listas de Precios, Vales/Gift Cards, Cta. Cte. Proveedores, Libro IVA Digital (.txt/Excel) y Alertas Proactivas
- **Rediseño minimalista de Nuevo/Editar Producto y Servicio (`/inventory`):** extraído a `ProductFormModal.tsx` con switcher único (`Producto | Servicio | Insumo interno`), 3 pestañas limpias (*Básico*, *Precios y Reposición*, *Variantes*), grilla balanceada sin huecos, cálculo de margen `%` en vivo, código de barras, alícuota IVA, proveedor habitual y etiquetas sobrias con `×` solo en hover.
- **Variantes reales (Talle/Color/Modelo) y Listas de Precios múltiples:**
  - Migración idempotente `20261222100000_variants_pricelists_vouchers_supplier_ap` (`ProductVariant`, `PriceList`, `ProductPrice`, `SupplierPayment`, `StoreVoucher`, `VoucherRedemption` + campos aditivos).
  - Generador rápido de matriz en `ProductVariantsEditor.tsx`, gestor `PriceListsModal.tsx` (`/api/price-lists`), selector `VariantPickerModal.tsx` en POS, cálculo server-side antifraude y descuento/reposición atómica de stock por variante en `sales.routes.ts`.
- **Vales de cambio, Crédito a favor y Gift Cards:**
  - Endpoints `/api/vouchers` (emisión, consulta, validación de saldo y anulación) + opción en `/devoluciones` para reintegrar de caja o emitir Vale automáticamente, pestaña *Vales y Gift Cards* para emitir Gift Cards con ingreso opcional en caja, y aplicación desde el POS (`+ Vale`) con reintegro automático al anular venta.
- **Cuenta corriente de Proveedores y Libro IVA Digital (`.txt` ARCA RG 4597 + Excel `.xlsx`):**
  - `GET /api/suppliers/:id/account` y `POST /api/suppliers/:id/payments` con imputación FIFO, cheques/medios de pago y descuento opcional de caja (`SupplierAccountModal.tsx`), CUIT en proveedores y condición de pago/comprobante en `/compras`.
  - Servicio `iva-digital.service.ts` + `GET /api/billing/iva-digital` + `IvaDigitalExportModal.tsx` en `/billing` para exportar Ventas y Compras por mes en `.txt` oficial ARCA y en planilla Excel `.xlsx` con hojas *Comprobantes* y *Alícuotas*.
- **Alertas proactivas, Backup automático y `Permissions-Policy`:**
  - `health-alerts.service.ts` + `GET /api/notifications/health-alerts` + `OperationalHealthBanner.tsx` en `DashboardShell.tsx` (avisa ante WhatsApp desconectado, cola ARCA con error o facturas de proveedor vencidas, y notifica errores 500 a `ALERT_WEBHOOK_URL`), script `scripts/backup-postgres.sh` (cron diario con verificación y retención 14 días) y `display-capture=(self)` en `next.config.mjs`.
- **Archivos:** `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20261222100000_variants_pricelists_vouchers_supplier_ap/migration.sql`, `apps/api/src/index.ts`, `apps/api/src/routes/products.routes.ts`, `apps/api/src/routes/price-lists.routes.ts`, `apps/api/src/routes/vouchers.routes.ts`, `apps/api/src/routes/sales.routes.ts`, `apps/api/src/routes/returns.routes.ts`, `apps/api/src/routes/suppliers.routes.ts`, `apps/api/src/routes/purchases.routes.ts`, `apps/api/src/routes/billing.routes.ts`, `apps/api/src/routes/notifications.routes.ts`, `apps/api/src/services/iva-digital.service.ts`, `apps/api/src/services/health-alerts.service.ts`, `apps/web/next.config.mjs`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/app/(dashboard)/pos/page.tsx`, `apps/web/src/app/(dashboard)/devoluciones/page.tsx`, `apps/web/src/app/(dashboard)/proveedores/page.tsx`, `apps/web/src/app/(dashboard)/compras/page.tsx`, `apps/web/src/app/(dashboard)/billing/page.tsx`, `apps/web/src/components/inventory/ProductFormModal.tsx`, `apps/web/src/components/inventory/ProductVariantsEditor.tsx`, `apps/web/src/components/inventory/PriceListsModal.tsx`, `apps/web/src/components/pos/VariantPickerModal.tsx`, `apps/web/src/components/suppliers/SupplierAccountModal.tsx`, `apps/web/src/components/billing/IvaDigitalExportModal.tsx`, `apps/web/src/components/layout/OperationalHealthBanner.tsx`, `apps/web/src/components/layout/DashboardShell.tsx`, `scripts/backup-postgres.sh`, `CHANGELOG.md`.

### `style(pedidos/ui)` (08:56) — Notificaciones en `bottom-right` con `×` + tarjetas KDS más limpias para cocina
- **Notificaciones globales (`layout.tsx`):** `<Toaster />` movido a `bottom-right` con `closeButton` habilitado para cerrar cualquier notificación al instante sin tapar controles superiores. Corregido también el mensaje `(undefined ítems)` en `TableSessionDrawer.tsx`.
- **Pedidos / KDS (`pedidos/page.tsx`):** En columnas `Pendientes` y `En preparación` se ocultan `Imprimir`, `PDF` y precios para priorizar la lectura rápida de platos, cantidades (destacadas) y notas de cocina; `Imprimir`, `PDF` y `Total` aparecen únicamente en `Listos para entregar`.
- **Archivos:** `apps/web/src/app/layout.tsx`, `apps/web/src/components/tables/TableSessionDrawer.tsx`, `apps/web/src/app/(dashboard)/pedidos/page.tsx`, `CHANGELOG.md`.

### `feat(mesas/pos)` (08:42) — Panel de Mesas ultra minimalista (2 pestañas) conectado al POS y regreso automático al mapa
- **Panel de Mesa (`TableSessionDrawer`) simplificado:** Reducido de 4 a **2 pestañas minimalistas** (*Comanda* y *Mesa*), eliminando el mini-POS y el cobro duplicado dentro del drawer. Desde el footer se accede en 1 clic a **"+ Agregar platos"** o **"Cobrar en POS"** (con todos los métodos de pago del POS, incluyendo Mercado Pago, Cliente/Puntos, ARCA y Ticket).
- **Flujo POS → Mesas con KDS opcional:** Al llegar al POS desde `/mesas`, se detecta la mesa automáticamente incluso con Keep-Alive, `handleSendCartToTable` solo dispara al KDS si el módulo Pedidos (`mod:pedidos`) está activo (permitiendo operar con comanda en papel), y tanto al cargar platos como al cobrar la mesa devuelve automáticamente al mapa de **Mesas** (`/mesas`).
- **Archivos:** `apps/web/src/components/tables/TableSessionDrawer.tsx`, `apps/web/src/app/(dashboard)/pos/page.tsx`, `CHANGELOG.md`.

### `feat(reposicion/employees)` (08:32) — Reposición funcional con stock mínimo, proveedores y WhatsApp + Empleados minimalista
- **Reposición de Stock (`/pedidos-auto`) e Inventario:**
  - Migración `20261222083000_product_default_supplier`: campo opcional `Product.defaultSupplierId` vinculado a `Supplier`.
  - Campo **Stock mínimo** expuesto directamente en el modal de crear/editar producto en `/inventory`.
  - Nuevos endpoints `GET /api/auto-purchases/overview` y `PATCH /api/auto-purchases/min-stock` (permite fijar umbral global rápido para productos sin mínimo configurado) y generación real de órdenes de compra (`POST /api/auto-purchases/generate`) vinculadas al proveedor seleccionado (eliminado el `supplierId: 'placeholder'`).
  - Rediseño completo de `/pedidos-auto` con selector real de proveedor, filtro por proveedor habitual, edición en línea de cantidades/costos, botón **"Pedir por WhatsApp"** con lista armada y registro directo de compra en `/compras`.
- **Equipo y Nómina (`/employees`) minimalista:**
  - Eliminada la corona (`Crown`) y la pill dorada del administrador principal (reemplazada por fila sobria con badge neutro `Titular`).
  - Pestañas cambiadas a barra minimalista con línea inferior dorada, KPIs compactados en una franja única con divisores finos (sin bordes de colores ni cajas de íconos) y header más limpio.
- **Archivos:** `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20261222083000_product_default_supplier/migration.sql`, `apps/api/src/routes/products.routes.ts`, `apps/api/src/routes/auto-purchases.routes.ts`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/app/(dashboard)/pedidos-auto/page.tsx`, `apps/web/src/app/(dashboard)/employees/page.tsx`, `CHANGELOG.md`.

### `feat(franchise/landing)` (08:15) — Rediseño completo de Franquicias / Multi-Sucursal (3 fases) + mejoras mobile en Landing
- **Franquicias / Multi-Sucursal (Base + Vinculación + Bloqueo real de precios):**
  - Migración `20261222010000_franchise_v2_complete`: `Franchise.mode` (`MULTI_BRANCH` | `FRANCHISE`), `Franchise.inviteCode`, `RoyaltySettlement` y `StockTransfer`.
  - **Suscripción propia por sucursal (locales ilimitados):** eliminado el alta gratuita de cuentas PRO; Casa Matriz (Plan Pro / `hasFranchise`) genera código `HQ-XXXXXX` y cualquier local con plan Inicial, Plus o Pro activo puede vincularse desde `/franquicias` (`POST /api/franchise/join`) o desvincularse sin perder datos.
  - **Bloqueo real de precios:** `PATCH /api/products/:id` y `PATCH /api/products/bulk-price` devuelven `403` si Casa Matriz bloquea precios de productos sincronizados. `POST /api/franchise/catalog/sync` sincroniza Inventario y Carta Digital QR y notifica por SSE.
- **Franquicias — Context Switcher, Regalías y Transferencias de Stock:**
  - Cambio rápido de sucursal en 1 clic desde Casa Matriz (`POST /api/franchise/switch-branch` + `ActingBranchBanner` para volver a HQ sin cerrar sesión).
  - Liquidación mensual de regalías (`GET /api/franchise/royalties`, `POST /api/franchise/royalties/settle`) en modo Franquicia.
  - Transferencias de stock entre sucursales (`GET/POST /api/franchise/transfers`) con descuento en origen, ingreso en destino e historial de remitos internos.
- **Landing mobile:** Hero más compacto con CTAs lado a lado (`grid-cols-2`), menú mobile limpiado y `ScreenshotsShowcase` con barra horizontal de 1 sola fila, marco sobrio sin semáforo macOS y miniaturas ocultas en mobile.
- **Archivos:** `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20261222010000_franchise_v2_complete/migration.sql`, `apps/api/src/middleware/auth.ts`, `apps/api/src/middleware/tenant.middleware.ts`, `apps/api/src/routes/auth.routes.ts`, `apps/api/src/routes/franchise.routes.ts`, `apps/api/src/routes/products.routes.ts`, `apps/web/src/context/AuthContext.tsx`, `apps/web/src/components/layout/ActingBranchBanner.tsx`, `apps/web/src/components/layout/DashboardShell.tsx`, `apps/web/src/components/layout/Sidebar.tsx`, `apps/web/src/app/(dashboard)/franquicias/page.tsx`, `apps/web/src/app/page.tsx`, `apps/web/src/components/landing/ScreenshotsShowcase.tsx`, `CHANGELOG.md`.

### `perf(navigation/api)` (06:40) — Navegación instantánea SWR, Prefetch JS+Datos, Code Splitting e Índices Compuestos
- **Caché SWR e invalidación selectiva (`apps/web/src/lib/api.ts`):** estrategia Stale-While-Revalidate (30 s fresco + 5 min SWR con revalidación silenciosa en segundo plano) e invalidación por dominio (`invalidateApiCacheForMutation`) para evitar borrar la caché de módulos no relacionados tras cada operación.
- **Prefetch JS + datos y Keep-Alive ampliado (`keep-alive-registry.ts`, `Sidebar.tsx`, `DashboardShell.tsx`):** `preloadModuleRoute` precarga chunk JS + endpoints principales al pasar el mouse/foco por el menú lateral; pool Keep-Alive ampliado a 10 módulos incorporando `/reportes`, `/financiero` y `/devoluciones`.
- **Code splitting real y 0 spinners al volver (`DashboardShell.tsx`, `inventory/page.tsx`, `clientes/page.tsx`, `caja/page.tsx`, `ventas/page.tsx`, `stats/page.tsx`, `reportes/page.tsx`, `pos/page.tsx`):** `next/dynamic` en 9 modales/overlays pesados, `await import('xlsx')` bajo demanda, `keepPreviousData` (`hasLoadedRef`) en vistas de operación y reportes, debounce de 150 ms en búsqueda de `/clientes`, `useDeferredValue` en POS/Ventas y eliminación del doble `loadCatalog` al montar POS.
- **Backend y PostgreSQL (`sales.routes.ts`, `stats.routes.ts`, `cash-register.routes.ts`, `schema.prisma`, migración `20261222064500_perf_composite_indexes`):** `select` liviano en `GET /api/sales` (excluye `imageUrl` base64 en listados), paralelización con `Promise.all` en `/api/stats/overview` y `/api/caja/current`, y 3 índices compuestos aditivos en `products`, `cash_movements` y `clients`.
- **Archivos:** `apps/web/src/lib/api.ts`, `apps/web/src/lib/keep-alive-registry.ts`, `apps/web/src/components/layout/Sidebar.tsx`, `apps/web/src/components/layout/DashboardShell.tsx`, `apps/web/src/app/(dashboard)/pos/page.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/app/(dashboard)/clientes/page.tsx`, `apps/web/src/app/(dashboard)/caja/page.tsx`, `apps/web/src/app/(dashboard)/ventas/page.tsx`, `apps/web/src/app/(dashboard)/stats/page.tsx`, `apps/web/src/app/(dashboard)/reportes/page.tsx`, `apps/api/src/routes/sales.routes.ts`, `apps/api/src/routes/stats.routes.ts`, `apps/api/src/routes/cash-register.routes.ts`, `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20261222064500_perf_composite_indexes/migration.sql`, `CHANGELOG.md`.

### `security/audit` (05:40) — Auditoría Integral MODO A+B, Blindaje AppSec/AFIP/POS y Suite E2E contra PostgreSQL
- **Security:**
  - Cerrado **Account Takeover** en `POST /api/auth/forgot-password` (eliminado envío de link de reset a `contactPhone` del body y almacenamiento de `rawToken` en `passwordResetRequest.resetUrl`).
  - Cerrado bypass de verificación de email en `PATCH /api/auth/profile` y eliminado log de OTP en claro; exigido `requireAdmin` en `/api/ocr/*` y `POST /api/auth/submit-payment-proof`; bloqueado auto-upgrade inmediato en `POST /api/auth/upgrade-plan`.
  - Blindado `/api/franchise/*` con `checkFeature('hasFranchise')`, verificación de `isHeadquarters` en `requireFranchiseAdmin` y creación de sucursales en `pending_review`.
  - Endurecidos `authenticate` (`algorithms: ['HS256']`, check `isActive` con caché TTL 15s + revocación inmediata en logout/cambio de clave), `tenantGuard` y `checkFeature` (**fail-closed**), `sm_platform_session` en cookie `HttpOnly` + `withCredentials`, eliminación de `req.query.token` en SSE, cifrado AES-256-GCM en `ecommerceConfig.apiKey`, clave derivada cacheada en `crypto.ts`, webhook Mercado Pago **fail-closed** en producción con validación de `transaction_amount`, y validación MIME + magic bytes anti-Stored XSS (`upload-validation.ts`).
  - Escapado HTML en ventanas de impresión de facturas y tickets (`billing/page.tsx`, `ventas/page.tsx`).
- **Fixed:**
  - **POS y antifraude:** exigidos `apply_discount` y `void_item` en `sales.routes.ts` y `returns.routes.ts`; recálculo server-side de modificadores en POS y Carta QR (`menu.routes.ts`) bloqueando `priceDelta` negativos y totales < 0; bloqueo de anulación de ventas con CAE o caja cerrada; devoluciones validadas contra venta original con egreso `OUT` en caja abierta y `AuditLog`.
  - **AFIP/ARCA:** idempotencia `409` anti-doble CAE en `billing.routes.ts`, validación Módulo 11 de CUIT, claim atómico + recuperación de ítems `processing` en `billing-queue.service.ts`, fecha fiscal en zona horaria `America/Argentina/Buenos_Aires`, auto-facturación POS según `taxCondition` (`AFIP_B` RI / `AFIP_C` Monotributo), generación **100% local** de Código QR oficial (RG AFIP 4892) en PDF vectorial y HTML (eliminado `api.qrserver.com`), y soporte `NC_A`/`NC_B`/`NC_C`.
  - **Concurrencia y reportes:** `updateMany` condicional atómico en stock (`menu-stock.ts`, `recipe-stock.ts`), puntos (`loyalty.routes.ts`) y anulaciones (`sales.routes.ts`); agregado `deletedAt: null` en todos los KPIs, P&L, Márgenes y Cashflow (`stats.routes.ts`, `financial.routes.ts`); corregido crash `p.category?.name` en export CSV; corregida aprobación de Plan `CUSTOM` en `platform.routes.ts`.
  - **Mostrador y Offline:** `idempotencyKey` persistente por carrito + fallback automático offline ante `ERR_NETWORK`, `tenantId` en Dexie v2 (`offline-db.ts`), y `Enter` en buscador POS para lectores EAN-13.
- **Added:**
  - Suite automatizada de **15 tests reales** (`apps/api/src/__tests__/critical.test.ts` + `integration.e2e.test.ts`) con runner autocontenido (`npm run test:integration`) sobre PostgreSQL 16 efímero validando seguridad, aislamiento multi-tenant, RBAC y los 5 flujos críticos de Perfil B.
  - SEO técnico y cumplimiento legal argentino: `robots.ts`, `sitemap.ts`, `metadataBase`/OG, `noindex` en `/(dashboard)`, `generateStaticParams`/`generateMetadata` en `/pos/[rubro]`, textos conformes a **Ley 25.326 (AAIP/ARCO)** y **Ley 24.240 (Botón de Arrepentimiento y Baja)**, checkbox obligatorio de consentimiento en registro, y Error Boundaries `global-error.tsx` + `(dashboard)/error.tsx`.
  - Pipeline CI `.github/workflows/ci.yml` y endpoint liviano `/api/health` en Next.js.
- **Changed:**
  - Compresión Gzip migrada a asíncrona (`zlib.gzip` en `compression.ts`), graceful shutdown (`SIGTERM`/`SIGINT`) + `SELECT 1` en `/health` + error handler JSON global en `index.ts`, `Dockerfile.api`/`Dockerfile.web` con `npm ci` + `USER node`, `QueryClient` instanciado con `useState`, removidas dependencias huérfanas (`firebase`, `react-hot-toast`), y accesibilidad (`role="dialog"`, `Escape`, `prefers-reduced-motion`).
- **Archivos:** `apps/api/src/**`, `apps/web/src/**`, `Dockerfile.api`, `Dockerfile.web`, `docker-compose.prod.yml`, `.github/workflows/ci.yml`, `package.json`, `docs/AUDITORIA_ACTUAL.md`, `docs/ESTADO_PROYECTO.md`, `CHANGELOG.md`.

### `style(reservas)` (00:25) — Capas mate suaves y mejor contraste visual en `/reservas/[slug]`
- **Qué se cambió:** En la página pública de turnos (`/reservas/[slug]`), se bajó el brillo del blanco puro usando un fondo gris mate descansado (`#eceff4`), tarjeta central `#fcfcfd` con sombra limpia, columna lateral diferenciada (`#f3f5f8`), días y horarios disponibles en `#eef2f6` con borde definido, y uso más sobrio del color del comercio (íconos secundarios y badge en gris pizarra).
- **Archivos:** `apps/web/src/app/reservas/[slug]/page.tsx`, `CHANGELOG.md`.

### `style(ecommerce)` (00:20) — Separación en pestañas de Retiro en local y Envío a domicilio
- **Qué se cambió:** En Tienda Online (`/ecommerce`), se separó la configuración de **Retiro en local** y **Envío a domicilio** en 2 subpestañas independientes con indicador `Activo / Inactivo` y switch propio en cada una, evitando que se mezclen las indicaciones de retiro con las tarifas, cobertura y zonas de envío.
- **Archivos:** `apps/web/src/app/(dashboard)/ecommerce/page.tsx`, `CHANGELOG.md`.

---

## 2026-12-21

### `style(wizard)` (23:51) — Tabla de horarios del asistente alineada en 1 columna
- **Qué se cambió:** En el paso de Horarios de `BusinessSetupWizard`, se reemplazó la grilla irregular de 2 columnas (que estiraba días vecinos con horario cortado y dejaba Domingo colgado) por una tabla limpia de 1 columna con divisores finos donde 1° y 2° turno conviven en la misma fila horizontal, manteniendo todo dentro de 1 viewport.
- **Archivos:** `apps/web/src/components/onboarding/BusinessSetupWizard.tsx`, `CHANGELOG.md`.

### `feat(landing/wizard)` (23:39) — Paquete de mejoras: Landing compacto, FAQ por categorías, marca Prisma POS, Inicio limpio y Asistente rediseñado
- **Landing — Planes en 1 viewport y WhatsApp circular:** Compactada la sección `#planes` (encabezado en una sola fila con toggle Mensual/Anual, tarjetas más ajustadas y barra de Plan Personalizado en una línea) y reemplazado el botón flotante largo por una bolita circular verde de WhatsApp (`#25D366`).
- **Landing — FAQ por categorías y aclaración Inicial vs Plus:** Implementadas 12 preguntas frecuentes reales divididas en 4 pestañas (*Contratación · Facturación ARCA · Equipos y Offline · Soporte y Datos*) y aclarado en `plan-catalog.ts` que Plan Inicial incluye Carta Digital QR, Pedidos Online y Monitor de Cocina (KDS), eliminando la duplicación en Plus.
- **Marca Prisma POS e Inicio limpio:** Actualizado `BrandLogo` y `<title>` por defecto de `Sistema Modular` a **Prisma POS**, y eliminado el banner redundante del asistente de configuración en Inicio (`/dashboard`).
- **Asistente de configuración (`BusinessSetupWizard`) rediseñado:** Simplificado a 7 pasos minimalistas en 1 viewport cada uno, unificado a 2 perfiles (**Restaurante / Gastronomía** y **Comercio y Servicios**) con pasos de Operativa, Horarios y Módulos/Hardware adaptados al rubro (sin menciones a Carta Pública en Comercio/Servicios), paleta de color estilizada única sin pills predefinidos, selector de tema Claro/Oscuro y botón **"Guardar y comenzar"** respetando el color de acento elegido (`bg-gold text-navy`).
- **Archivos:** `apps/web/src/app/page.tsx`, `apps/web/src/lib/plan-catalog.ts`, `apps/web/src/components/ui/BrandLogo.tsx`, `apps/web/src/app/layout.tsx`, `apps/web/src/app/(dashboard)/dashboard/page.tsx`, `apps/web/src/components/onboarding/BusinessSetupWizard.tsx`, `CHANGELOG.md`.

### `feat(mesas)` (19:11) — Arrastre rápido de mesas manteniendo `Ctrl` sin entrar a modo edición
- **Qué se cambió:** En el mapa de mesas de Gastronomía (`FloorMapCanvas`), ahora se puede mover cualquier mesa de lugar directamente manteniendo `Ctrl` (o `Cmd` en Mac) y arrastrando, sin necesidad de activar *"Editar mapa"*.
- **Comodidad y prevención de errores:** Mientras se mantiene `Ctrl`, el cursor cambia a `grab` con un borde sutil en las mesas; al soltar tras arrastrar no se abre accidentalmente la comanda, y si se suelta `Ctrl` a mitad del movimiento el arrastre continúa normalmente hasta soltar el botón del mouse. Se agregó un aviso discreto en el pie del mapa.
- **Archivos:** `apps/web/src/components/tables/FloorMapCanvas.tsx`, `CHANGELOG.md`.

### `style(landing/login)` (18:58) — Rediseño futurista minimalista "anti-IA" en `/login` y landing `/`
- **Login unificado y sobrio (`apps/web/src/app/login/page.tsx`, `PwaInstallButton.tsx`):** Reemplazadas las dos cajas separadas con degradados/glows dorados y pills en mayúsculas (*"DEMO EN VIVO · SIN REGISTRO"*) por una sola tarjeta arquitectónica dividida al medio sobre una grilla fina de 1 px (`#080c14`), tabs con línea inferior, filas limpias sin cajas alrededor de íconos, botón *Instalar Prisma POS* en neutro para no competir con el CTA principal y eliminación del botón duplicado de planes.
- **Landing `/` futurista minimalista (`apps/web/src/app/page.tsx`):** Eliminados los glows difusos (`blur-[120px]` / `blur-3xl`), textos con degradado y tarjetas con íconos encerrados en cajas doradas; reemplazados por grilla sutil en Hero, tabs con línea inferior y grilla 1 px hairline en Módulos, tarjetas de planes planas y sobrias, acordeón editorial con líneas finas en FAQ, CTA final limpio y marca actualizada a **Prisma POS** en footer y link de WhatsApp.
- **Archivos:** `apps/web/src/app/login/page.tsx`, `apps/web/src/components/pwa/PwaInstallButton.tsx`, `apps/web/src/app/page.tsx`, `CHANGELOG.md`.

### `feat(ecommerce/coverage)` (16:45) — Zona o ciudad específica de cobertura de envíos visible en Tienda Online y checkout
- **Cobertura de envíos configurable (`auth.routes.ts`, `AuthContext.tsx`, `ecommerce/page.tsx`, `tienda/[slug]/page.tsx`):** Agregado campo `deliveryConfig.coverageArea` en `/ecommerce → Envíos y Pagos` (ej. *"Solo Rosario y alrededores"*, *"CABA y Zona Norte"*) que se muestra visiblemente tanto en la barra superior de la Tienda Online como dentro del formulario de Dirección de entrega en el checkout.
- **Archivos:** `apps/api/src/routes/auth.routes.ts`, `apps/web/src/context/AuthContext.tsx`, `apps/web/src/app/(dashboard)/ecommerce/page.tsx`, `apps/web/src/app/tienda/[slug]/page.tsx`, `CHANGELOG.md`.

### `style(ecommerce)` (16:36) — Rediseño minimalista en 2 columnas de Envíos y Pagos con indicadores visuales inequívocos
- **Mayor claridad y 1-viewport en `/ecommerce → Envíos y Pagos` (`apps/web/src/app/(dashboard)/ecommerce/page.tsx`):** Reorganizado en 2 columnas (Izquierda: Retiro, Envío, tarifas y zonas; Derecha: Correo automatizado Zippin/Envíopack, QR Mercado Pago y Guardar), con círculos con tilde (`✓`) en cada tarjeta seleccionable para saber al instante qué está activo, y ocultando *Gratis desde (\$)* cuando ya está elegido **Envío gratis**.
- **Archivos:** `apps/web/src/app/(dashboard)/ecommerce/page.tsx`, `CHANGELOG.md`.

### `refactor(settings)` (16:33) — Unificar Perfiles Operativos en Configuración a solo 2: Gastronomía y Comercio/Servicios
- **Rubro y Perfil Operativo (`apps/web/src/app/(dashboard)/settings/page.tsx`):** Eliminada la tarjeta separada de *Servicios* dejando únicamente **Restaurante / Gastronómico** y **Comercio y Servicios** en 2 columnas, además de corregir el subtítulo de *Modalidades de entrega* para que mencione **Tienda Online** (y no Carta Digital QR) en Comercio y Servicios.
- **Archivos:** `apps/web/src/app/(dashboard)/settings/page.tsx`, `CHANGELOG.md`.

### `fix(public/select)` (16:22) — Contraste de desplegables `<select>` en `/tienda/[slug]` y `/reservas/[slug]`
- **Fix visual en selects de webs públicas (`globals.css`, `tienda/[slug]/page.tsx`, `reservas/[slug]/page.tsx`):** Agregada clase `.public-light-surface` que aplica `color-scheme: light`, fondo blanco y texto `#0f172a` en `<select>` y `<option>` dentro de las webs públicas claras, evitando que la regla global oscura pintara texto blanco sobre fondo claro en el selector de característica de teléfono y zonas.
- **Archivos:** `apps/web/src/app/globals.css`, `apps/web/src/app/tienda/[slug]/page.tsx`, `apps/web/src/app/reservas/[slug]/page.tsx`, `CHANGELOG.md`.

### `feat(ecommerce/loyalty)` (16:12) — Desbloqueo único de WhatsApp (sobrevive desconexiones), registro automático por DNI + Teléfono y portal "Mis pedidos" con puntos
- **Desbloqueo permanente de WhatsApp (`schema.prisma`, `20261221161000_tenant_whatsapp_ever_connected/migration.sql`, `whatsapp.service.ts`, `auth.routes.ts`, `public-booking.routes.ts`, `menu.routes.ts`, `ecommerce/page.tsx`, `settings/page.tsx`):**
  - Nuevo flag persistente `Tenant.whatsappEverConnected` + helper `isStoreWhatsappUnlocked()` que desbloquea la Tienda Online **una sola vez** al conectar el QR de WhatsApp (en vivo o por sesión guardada) o al activar avisos de pedidos. Si WhatsApp se desconecta temporalmente más adelante, la Tienda Online sigue accesible y operativa sin volver a bloquearse.
- **Registro automático de clientes + Puntos de fidelidad en `/tienda/[slug]` (`loyalty.service.ts`, `menu.routes.ts`, `tienda/[slug]/page.tsx`):**
  - El checkout de la Tienda Online ahora solicita **Nombre completo**, **DNI** y **Teléfono / WhatsApp** con lista desplegable de característica del país (`AR +54`, `UY +598`, `CL +56`, `PY +595`, `BR +55`, `BO +591`, `PE +51`, `MX +52`, `ES +34`, `US +1`).
  - `findOrCreateClientByPhoneTx` busca o crea automáticamente la cuenta del cliente en **Clientes (CRM)** guardando DNI y teléfono, vinculando el pedido y acreditando puntos de fidelidad automáticamente si el comercio tiene el programa activo.
- **Portal *"Mis pedidos"* en `/tienda/[slug]` (`POST /api/menu/public/:slug/my-orders`, `tienda/[slug]/page.tsx`):**
  - Botón **Mis pedidos** en la cabecera de la tienda donde el comprador ingresa con su **DNI** y **Teléfono** (con desplegable de característica). Si alguno no coincide, muestra *"No se encontró a nadie con esos datos"*. Si coinciden, muestra sus **puntos de fidelidad acumulados** y el historial de pedidos con estado en tiempo real y link de seguimiento de envío.
- **Archivos:** `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20261221161000_tenant_whatsapp_ever_connected/migration.sql`, `apps/api/src/services/whatsapp.service.ts`, `apps/api/src/services/loyalty.service.ts`, `apps/api/src/routes/auth.routes.ts`, `apps/api/src/routes/public-booking.routes.ts`, `apps/api/src/routes/menu.routes.ts`, `apps/web/src/context/AuthContext.tsx`, `apps/web/src/app/(dashboard)/ecommerce/page.tsx`, `apps/web/src/app/(dashboard)/settings/page.tsx`, `apps/web/src/app/tienda/[slug]/page.tsx`, `CHANGELOG.md`.

### `style(reservas)` (15:26) — Fondo claro limpio en `/reservas/[slug]`
- **Estética clara uniforme (`apps/web/src/app/reservas/[slug]/page.tsx`):** Reemplazado el fondo oscuro exterior `#090d16` por un fondo claro limpio (`bg-slate-50`) con tarjeta blanca de borde suave y footer de alto contraste con enlace en color de acento hacia **Prisma POS**.
- **Archivos:** `apps/web/src/app/reservas/[slug]/page.tsx`, `CHANGELOG.md`.

### `style(horarios)` (15:19) — Rediseño visual de Feriados y fechas especiales en tarjetas de 3 columnas con mini-calendario y filtro de fechas pasadas
- **UI más limpia en `BusinessHoursCard.tsx`:** Ocultados por defecto los feriados que ya pasaron (con botón discreto *Ver pasados*), tarjetas compactas en grilla de 3 columnas con **mini-calendario visual** (mes + día), badge de estado (`Cerrado` en rojo / horario especial en esmeralda), botones explícitos de **Editar** y **Eliminar**, y selector segmentado `Cerrado | Horario especial` en la barra de alta rápida.
- **Archivos:** `apps/web/src/components/settings/BusinessHoursCard.tsx`, `CHANGELOG.md`.

### `style(public)` (15:15) — Remover toggle de modo oscuro en `/reservas/[slug]` y `/tienda/[slug]`
- **Estética unificada y limpia (`apps/web/src/app/reservas/[slug]/page.tsx`, `apps/web/src/app/tienda/[slug]/page.tsx`):** Eliminado el botón de cambio a modo oscuro en ambas webs públicas para mantener siempre el diseño claro de alto contraste (en `/reservas/[slug]`, tarjeta blanca protagonista sobre fondo `#090d16`; en `/tienda/[slug]`, tienda e-commerce clara).
- **Archivos:** `apps/web/src/app/reservas/[slug]/page.tsx`, `apps/web/src/app/tienda/[slug]/page.tsx`, `CHANGELOG.md`.

### `style(reservas)` (15:06) — Web de turnos sin navbar superior, centrada sobre fondo oscuro
- **Enfoque minimalista en `/reservas/[slug]` (`apps/web/src/app/reservas/[slug]/page.tsx`):** Eliminada la barra superior completa para dejar únicamente la tarjeta protagonista centrada sobre un fondo oscuro `#090d16` con resplandor ambiental sutil; el logo del negocio vive ahora dentro del panel izquierdo y el toggle sol/luna (+ acceso a Tienda cuando corresponde) queda integrado discretamente en la cabecera del paso activo.
- **Archivos:** `apps/web/src/app/reservas/[slug]/page.tsx`, `CHANGELOG.md`.

### `feat(horarios/feriados)` (15:02) — Feriados nacionales argentinos preconfigurados (cerrados por defecto) y editables por comercio
- **Feriados argentinos por defecto (`apps/api/src/lib/argentine-holidays.ts`, `apps/web/src/lib/argentine-holidays.ts`):** Preconfigurados los 9 feriados nacionales fijos de Argentina (*Año Nuevo*, *Día de la Memoria*, *Día de Malvinas*, *Día del Trabajador*, *Revolución de Mayo*, *Día de la Bandera*, *Día de la Independencia*, *Inmaculada Concepción* y *Navidad*) para el año en curso y el siguiente, cerrados por defecto para cualquier comercio nuevo o existente mientras `specialHours` sea `null`.
- **Edición y restauración en 1 clic (`BusinessHoursCard.tsx`, `public-booking.routes.ts`, `appointments.routes.ts`, `turnos/page.tsx`):** En *Configuración → Horarios y Caja → Feriados y fechas especiales*, los feriados aparecen precargados; tocar cualquiera lo carga en el formulario para abrirlo con horario especial, se puede eliminar si el local abre normal, y hay un botón **Restaurar feriados AR**. En cuanto el comercio guarda su lista, su configuración personalizada prevalece siempre.
- **Archivos:** `apps/api/src/lib/argentine-holidays.ts`, `apps/web/src/lib/argentine-holidays.ts`, `apps/api/src/routes/public-booking.routes.ts`, `apps/api/src/routes/appointments.routes.ts`, `apps/web/src/components/settings/BusinessHoursCard.tsx`, `apps/web/src/app/(dashboard)/turnos/page.tsx`, `CHANGELOG.md`.

### `fix(horarios/turnos)` (14:53) — DatePicker en portal sin recorte y validación dinámica de feriados/horarios especiales al agendar turnos
- **Fix visual en `SpanishDatePicker.tsx`:** El calendario desplegable ahora se monta mediante `createPortal` en `#tenant-dashboard-root` con `position: fixed` y posicionamiento inteligente (hacia abajo o hacia arriba según espacio disponible), evitando que contenedores `overflow-hidden` como *Horarios y Caja* recorten el calendario.
- **Validación dinámica de feriados y horarios especiales al agendar turnos (`appointments.routes.ts`, `turnos/page.tsx`):**
  - `POST /api/appointments/appointments` y `PUT /api/appointments/appointments/:id` validan automáticamente `specialHours` (y `businessHours`) en hora Argentina: bloquean turnos en feriados cerrados y horarios fuera de la franja especial configurada.
  - En `/turnos`, el modal *Agendar nuevo turno* muestra un aviso inmediato si la fecha elegida es feriado cerrado (deshabilitando el botón de guardado) o si tiene horario especial.
- **Archivos:** `apps/web/src/components/ui/SpanishDatePicker.tsx`, `apps/api/src/routes/appointments.routes.ts`, `apps/web/src/app/(dashboard)/turnos/page.tsx`, `CHANGELOG.md`.

### `feat(horarios/reservas)` (14:46) — Feriados y horarios especiales por fecha puntual + manejo de reintento en `/reservas/[slug]`
- **Feriados y fechas puntuales (`schema.prisma`, `20261221144500_tenant_special_hours/migration.sql`, `auth.routes.ts`, `public-booking.routes.ts`, `BusinessHoursCard.tsx`, `AuthContext.tsx`):**
  - Nuevo campo `Tenant.specialHours` (array de fechas `YYYY-MM-DD` con motivo opcional, flag `closed` o `shifts` especiales) que tiene prioridad sobre el horario semanal en la disponibilidad y validación de turnos.
  - Nueva pestaña **Feriados y fechas especiales** en *Configuración → Horarios y Caja* (`BusinessHoursCard.tsx`) con `SpanishDatePicker` para marcar feriados cerrados o definir horarios especiales para un día puntual en 1 viewport.
- **Calendario y reintento en `/reservas/[slug]` (`apps/web/src/app/reservas/[slug]/page.tsx`):**
  - El calendario respeta automáticamente los feriados cerrados y horarios especiales configurados.
  - Si falla una consulta a `/availability` (ej. durante un reinicio/deploy), ahora muestra un aviso claro con botón **Reintentar** en lugar de informar erróneamente *"No quedan turnos disponibles"*.
- **Archivos:** `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20261221144500_tenant_special_hours/migration.sql`, `apps/api/src/routes/auth.routes.ts`, `apps/api/src/routes/public-booking.routes.ts`, `apps/web/src/context/AuthContext.tsx`, `apps/web/src/components/settings/BusinessHoursCard.tsx`, `apps/web/src/app/reservas/[slug]/page.tsx`, `CHANGELOG.md`.

### `fix(reservas/tienda)` (14:38) — Horarios llenos desaparecen automáticamente y footer con alto contraste y link directo a Prisma POS
- **Disponibilidad dinámica limpia (`apps/web/src/app/reservas/[slug]/page.tsx`):** Los horarios que ya alcanzaron el cupo de `maxConcurrentBookings` o que ya pasaron en el día ahora desaparecen directamente de la grilla Mañana/Tarde (en lugar de quedar tachados), mostrando solo turnos realmente disponibles.
- **Footer con alto contraste (`apps/web/src/app/reservas/[slug]/page.tsx`, `apps/web/src/app/tienda/[slug]/page.tsx`):** Mejorado el contraste del texto y del enlace subrayado en color de acento hacia `SITE_URL` (`Prisma POS`) en Modo Claro y Oscuro.
- **Archivos:** `apps/web/src/app/reservas/[slug]/page.tsx`, `apps/web/src/app/tienda/[slug]/page.tsx`, `CHANGELOG.md`.

### `fix(ecommerce/booking)` (14:34) — Ocultar Tienda en `/reservas/[slug]` y bloquear `/tienda/[slug]` si no tiene avisos por WhatsApp configurados
- **Consistencia pública del requisito de WhatsApp (`apps/api/src/routes/public-booking.routes.ts`, `apps/api/src/routes/menu.routes.ts`):**
  - En `GET /api/public-booking/:slug`, `hasOnlineStore` ahora exige `orderNotifyWhatsappEnabled && orderNotifyWhatsappPhones.length > 0` (sin exponer los números internos), ocultando el switcher **Tienda | Turnos** en `/reservas/[slug]` cuando el comercio aún no configuró WhatsApp.
  - En `GET /api/menu/public/:slug` y `POST /api/menu/public/:slug/orders`, los comercios no gastronómicos sin `hasEcommerce` activo o sin avisos por WhatsApp configurados devuelven `404`/`403` para que `/tienda/[slug]` tampoco sea accesible por enlace directo.
- **Archivos:** `apps/api/src/routes/public-booking.routes.ts`, `apps/api/src/routes/menu.routes.ts`, `CHANGELOG.md`.

### `fix(turnos)` (14:32) — Ocultar selector de Profesional cuando hay un solo usuario cargado
- **Modal de turnos más limpio (`apps/web/src/app/(dashboard)/turnos/page.tsx`):** El campo *Profesional (opcional)* solo se muestra cuando el comercio tiene más de 1 usuario/empleado (`employees.length > 1`); si hay un solo usuario, desaparece y la fila de *Hora inicio + Duración* ocupa el ancho completo sin dejar huecos.
- **Archivos:** `apps/web/src/app/(dashboard)/turnos/page.tsx`, `CHANGELOG.md`.

### `fix(demo)` (14:31) — Demo Comercio & Servicios siempre en Plan PRO tras cada deploy (sin revertir a PLUS)
- **Fix de regresión en reinicios (`apps/api/src/services/demo-seed.service.ts`):** Actualizado `demo-ferreteria` en `DEMOS` de `tier: 'PLUS'` / `"Ferretería El Tornillo"` a `tier: 'PRO'` / `"Comercio & Servicios Demo"` con `disabledModules: ['hasTables', 'hasMenu']`, evitando que `syncExistingVerticalDemos()` al iniciar la API volviera a bajar la demo a Plan Plus o apagara Turnos/Pedidos. Además renombra el usuario residual `"Admin Ferretería El Tornillo"` a `"Admin Comercio & Servicios"` y deja de pisar `menuSubtitle` en cada arranque.
- **Archivos:** `apps/api/src/services/demo-seed.service.ts`, `CHANGELOG.md`.

### `feat(ecommerce/shipping/reservas)` (14:22) — Zippin/Envíopack, avisos WhatsApp obligatorios para Tienda Online, rediseño /reservas/[slug], personalización de tienda y dominio centralizado
- **Correos automatizados (Zippin / Envíopack) + seguimiento (`schema.prisma`, `20261221140000_cleanup_old_demo_and_tracking/migration.sql`, `shipping-provider.service.ts`, `shipping.routes.ts`, `index.ts`):**
  - Nuevo `Tenant.shippingProviderConfig` y campos `shippingCarrier`, `shippingServiceName`, `trackingNumber`, `shippingExternalId` y `shippingLabelUrl` en `MenuOrder`.
  - Endpoints `/api/shipping/config` (GET/PATCH), `/api/shipping/test` (POST), `/api/shipping/public/:slug/quote` (cotización en vivo por Código Postal en `/tienda/[slug]`) y `/api/shipping/orders/:id/create-shipment` (generación de envío, guía y etiqueta PDF en 1 clic desde `/pedidos`).
  - Además, en `/pedidos` se sumó carga manual de correo + N° de guía con link oficial de rastreo (Correo Argentino, Andreani, OCA, Vía Cargo) y envío por WhatsApp en 1 clic.
- **Avisos WhatsApp adaptados a Tienda Online y requisito obligatorio (`menu.routes.ts`, `auth.routes.ts`, `ecommerce/page.tsx`, `settings/page.tsx`):**
  - Al recibir un pedido en Tienda Online, el comprador recibe confirmación automática por WhatsApp y los cambios de estado en `/pedidos` envían mensajes de e-commerce (*armando pedido*, *despachado con correo + código de seguimiento + link*, *listo para retirar*).
  - Bloqueo obligatorio en frontend (`/ecommerce` y `/settings`) y backend (`PATCH /auth/tenant`): no se puede activar ni configurar la Tienda Online hasta activar primero los avisos de pedidos por WhatsApp con al menos un número.
- **Personalización completa de Tienda Online y Envíos locales (`ecommerce/page.tsx`, `tienda/[slug]/page.tsx`, `image-compress.ts`, `AuthContext.tsx`):**
  - Pestaña *Diseño* en `/ecommerce` con subida real de **Logo** y **Banner** desde el dispositivo, selector de **color principal propio** (presets + libre + reset), bienvenida, título de destacados y **mini vista previa en vivo** en 1 viewport.
  - Pestaña *Envíos y Pagos* con toggles de **Retiro en local** (con indicaciones) y **Envío a domicilio**, **zonas configurables** (nombre, tarifa y demora propia) y checkout en `/tienda/[slug]` con **Localidad/Ciudad** y **Código Postal**.
- **Rediseño premium de `/reservas/[slug]` y modal *Configurar agenda* (`reservas/[slug]/page.tsx`, `BookingConfigCard.tsx`, `turnos/page.tsx`):**
  - Web de reservas en tarjeta dividida de 2 columnas en 1 viewport (identidad + resumen en vivo a la izquierda; pasos en línea, calendario limpio y horarios Mañana/Tarde a la derecha), **Modo Claro por defecto** con contraste WCAG AA+ (`#4f46e5` por defecto) y sin tijera fija.
  - Modal *Configurar agenda* minimalista con subida real de foto de portada desde el dispositivo.
- **Dominio centralizado, footers con link y limpieza de demo (`site-config.ts`, `forgot-password/page.tsx`, `signup/page.tsx`, `ScreenshotsShowcase.tsx`, `migration.sql`):**
  - Creado `apps/web/src/lib/site-config.ts` (`NEXT_PUBLIC_SITE_URL`) para migrar de dominio cambiando 1 sola variable; footers de Tienda y Reservas ahora enlazan a **Prisma POS**; la migración renombra la demo residual *"Ferretería El Tornillo"* a *"Comercio & Servicios Demo"*.
- **Archivos:** `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20261221140000_cleanup_old_demo_and_tracking/migration.sql`, `apps/api/src/index.ts`, `apps/api/src/routes/auth.routes.ts`, `apps/api/src/routes/menu.routes.ts`, `apps/api/src/routes/shipping.routes.ts`, `apps/api/src/services/shipping-provider.service.ts`, `apps/web/src/lib/site-config.ts`, `apps/web/src/lib/image-compress.ts`, `apps/web/src/context/AuthContext.tsx`, `apps/web/src/components/settings/BookingConfigCard.tsx`, `apps/web/src/components/landing/ScreenshotsShowcase.tsx`, `apps/web/src/app/forgot-password/page.tsx`, `apps/web/src/app/signup/page.tsx`, `apps/web/src/app/(dashboard)/turnos/page.tsx`, `apps/web/src/app/(dashboard)/settings/page.tsx`, `apps/web/src/app/(dashboard)/ecommerce/page.tsx`, `apps/web/src/app/(dashboard)/pedidos/page.tsx`, `apps/web/src/app/tienda/[slug]/page.tsx`, `apps/web/src/app/reservas/[slug]/page.tsx`, `CHANGELOG.md`.

### `feat(ux/turnos/pedidos)` (12:40) — Topbar limpio, enlaces directos en Sidebar, DatePicker en español, servicios opcionales en Turnos y Pedidos de Tienda para Comercio/Servicios
- **Topbar sin redundancias + enlaces directos desde Sidebar (`Topbar.tsx`, `Sidebar.tsx`, `settings/page.tsx`):** Eliminados del Topbar el nombre del local, el badge de Plan y el pill del usuario/rol (quedan exclusivamente en la barra lateral izquierda). El badge del plan en el Sidebar abre directamente la sección **Plan** (`/settings?section=plan`) y el bloque del usuario en la esquina inferior izquierda abre **Mi cuenta** (`/settings?section=account`), funcionando de forma confiable incluso con `/settings` ya montado en Keep-Alive SPA (vía query params + evento custom `prisma:settings-section`).
- **Calendario en español (`SpanishDatePicker.tsx`):** Reemplazado el `<input type="date">` nativo del navegador en `/turnos` por un selector de fecha propio de Prisma POS en español (`Lun..Dom`, meses en español, botón `Hoy`), eliminando calendarios en inglés y respetando el sistema de diseño.
- **Servicios opcionales en Agenda y Turnos (`schema.prisma`, migración `20261221122000_appointment_optional_service`, `service-sync.ts`, `auth.routes.ts`, `appointments.routes.ts`, `public-booking.routes.ts`, `BookingConfigCard.tsx`, `turnos/page.tsx`, `reservas/[slug]/page.tsx`):**
  - `Appointment.serviceId` ahora es opcional/nullable (`ON DELETE SET NULL`).
  - Nueva casilla **Incluir servicios** en `BookingConfigCard` (desactivada por defecto). Cuando está desactivada, `/reservas/[slug]` simplifica el flujo a **3 pestañas** (`1. Fecha → 2. Horario → 3. Tus datos`) sin bloquear si no hay servicios creados; cuando está activada, mantiene el flujo de **4 pestañas** con multi-selección tentativa.
  - En `/turnos`, el modal *Agendar nuevo turno* muestra por defecto un formulario simple (Cliente, Fecha con `SpanishDatePicker`, Horario, Duración, Profesional, Notas) y un checkbox **Incluir servicio** que, al tildarlo, despliega una grilla buscable únicamente con los ítems activos de **Inventario** marcados como Servicio (`ensureInventoryServicesSynced` desactiva servicios huérfanos y se eliminaron los servicios demo falsos).
- **Vista dedicada *Pedidos de Tienda* para Comercio y Servicios (`apps/web/src/app/(dashboard)/pedidos/page.tsx`):** Gastronomía conserva su tablero KDS de 3 columnas, mientras que Comercio/Servicios ahora tiene una pantalla administrativa propia con pestañas por estado (`Activos`, `Nuevos`, `Armando`, `Listos / En camino`, `Entregados`, `Cancelados`, `Todos`), buscador instantáneo, filtro `Envío / Retiro`, accesos directos a **Abrir Tienda**, **Envíos** (`/ecommerce`) e **Ir al POS**, link a WhatsApp y Google Maps, y acciones en 1 clic (sin textos ni botones de cocina/carta).
- **Archivos:** `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20261221122000_appointment_optional_service/migration.sql`, `apps/api/src/lib/service-sync.ts`, `apps/api/src/routes/auth.routes.ts`, `apps/api/src/routes/appointments.routes.ts`, `apps/api/src/routes/public-booking.routes.ts`, `apps/web/src/context/AuthContext.tsx`, `apps/web/src/components/layout/Topbar.tsx`, `apps/web/src/components/layout/Sidebar.tsx`, `apps/web/src/app/(dashboard)/settings/page.tsx`, `apps/web/src/components/settings/BookingConfigCard.tsx`, `apps/web/src/components/ui/SpanishDatePicker.tsx`, `apps/web/src/app/(dashboard)/turnos/page.tsx`, `apps/web/src/app/reservas/[slug]/page.tsx`, `apps/web/src/app/(dashboard)/pedidos/page.tsx`, `CHANGELOG.md`.

### `refactor(ux/minimal)` (00:25) — Paquete integral de minimalismo y 1-viewport: /ecommerce en pestañas, Agenda editable a mano, POS sin solapamiento, /turnos e Inventario compactos
- **Tienda Online `/ecommerce` minimalista en 1 viewport (`apps/web/src/app/(dashboard)/ecommerce/page.tsx`, `settings/page.tsx`):** Reemplazadas las 3 cajas apiladas y botones duplicados por un solo contenedor con **3 pestañas (`Envíos y Pagos` | `Diseño` | `Integraciones`)**, removiendo además los bloques duplicados de *Envíos* y *Agenda* en *Configuración → Rubro y Perfil Operativo* para Comercio/Servicios.
- **Agenda simplificada y editable a mano (`BookingConfigCard.tsx`, `auth.routes.ts`, `public-booking.routes.ts`, `tienda/[slug]/page.tsx`, `reservas/[slug]/page.tsx`):** *Cada cuánto son los turnos* pasa a input numérico libre (`5` a `180` min) con `data-vk-inline="true"`, *Turnos simultáneos por horario* sin texto entre paréntesis, removidos *Tema de la web pública* y *Color de acento* (heredan automáticamente el color del sistema `themeAccentColor` y las webs públicas mantienen su propio toggle sol/luna).
- **POS más limpio y navegable (`apps/web/src/app/(dashboard)/pos/page.tsx`):** Etiquetas de categoría en tarjetas forzadas a **1 sola línea** (`truncate whitespace-nowrap`) con espacio reservado (`pr-7`) para que el badge de cantidad en carrito nunca se superponga; barra de categorías con flechas `<` / `>` y desplazamiento horizontal con la rueda del mouse.
- **`/turnos` y modal *Nuevo producto* en 1 viewport (`turnos/page.tsx`, `inventory/page.tsx`):** Celdas del calendario mensual y panel *Agenda del día* compactados para entrar en 1 viewport; en el modal de Inventario se compactó el bloque de Foto, se movió Descripción a la columna derecha y se cambió *"arriba de la Carta"* por *"Destacar en Promociones / Tienda Online"* para Comercio/Servicios.
- **Archivos:** `apps/api/src/routes/auth.routes.ts`, `apps/api/src/routes/public-booking.routes.ts`, `apps/web/src/components/settings/BookingConfigCard.tsx`, `apps/web/src/app/(dashboard)/settings/page.tsx`, `apps/web/src/app/(dashboard)/ecommerce/page.tsx`, `apps/web/src/app/(dashboard)/pos/page.tsx`, `apps/web/src/app/(dashboard)/turnos/page.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/app/tienda/[slug]/page.tsx`, `apps/web/src/app/reservas/[slug]/page.tsx`, `CHANGELOG.md`.

## 2026-12-20

### `style(storefront/contrast)` (23:59) — Paleta vibrante (índigo por defecto) y contraste automático WCAG AA+ en Modo Claro de `/tienda/[slug]`
- **Contraste automático y colores llamativos (`apps/web/src/app/tienda/[slug]/page.tsx`):** Reemplazado el fallback oscuro (`#111827`) por índigo eléctrico (`#4f46e5`) en Modo Claro, calculando dinámicamente texto blanco (`#ffffff`) u oscuro (`#0f172a`) vía `isHexDark(accentHex)` sobre botones, carrito, pestaña activa y categoría seleccionada (eliminando el texto oscuro sobre fondo oscuro).
- **Placeholders luminosos sin foto:** Reemplazado el fondo gris plomo en productos sin imagen por un degradado suave (`from-slate-100 via-indigo-50/60 to-sky-50/70`) con ícono nítido y badge `-X% OFF` en esmeralda vibrante.
- **Archivos:** `apps/web/src/app/tienda/[slug]/page.tsx`, `CHANGELOG.md`.

### `fix(turnos/hours)` (23:58) — Modal funcional en "Configurar agenda" de `/turnos` y remoción de menciones a "Carta Pública" en Horarios y Caja para Comercio/Servicios
- **Configurar agenda directo en `/turnos` (`apps/web/src/app/(dashboard)/turnos/page.tsx`):** El botón **"Configurar agenda"** ahora abre un modal directo con `BookingConfigCard` (intervalo de turnos, capacidad simultánea y estética de `/reservas/[slug]`) sin tener que salir de la agenda.
- **Horarios y Caja sin menciones a Carta Pública fuera de Gastronomía (`settings/page.tsx`, `BusinessHoursCard.tsx`):** Para Comercio y Servicios la sección se titula **"Horarios y Caja"**, se actualiza la descripción a caja automática y agenda de turnos, y se oculta el switch *"Limitar pedidos en Carta Pública"*.
- **Archivos:** `apps/web/src/app/(dashboard)/turnos/page.tsx`, `apps/web/src/app/(dashboard)/settings/page.tsx`, `apps/web/src/components/settings/BusinessHoursCard.tsx`, `CHANGELOG.md`.

### `feat(storefront)` (23:52) — Nueva Tienda Online de E-commerce tradicional minimalista en `/tienda/[slug]` y personalización visual en `/ecommerce`
- **Tienda Online dedicada (`apps/web/src/app/tienda/[slug]/page.tsx`):** Reemplazado el alias de Carta QR por una tienda de e-commerce tradicional minimalista que arranca en **Modo Claro por defecto** (con switch Claro/Oscuro), header sticky con buscador y carrito, barra automática de beneficios (envío gratis desde `$X`, retiro, Mercado Pago, WhatsApp), sidebar de categorías + filtros (*Solo en stock*, *En oferta*) y orden (*Destacados*, *Menor/Mayor precio*, *A–Z*), grilla vertical de productos (`2` a `4` cols), ficha de producto en 2 columnas (1 viewport), slide-over carrito con barra de envío gratis y checkout con dirección estructurada + **QR Mercado Pago** / **Coordinar WhatsApp**.
- **Personalización directa en `/ecommerce` (`apps/web/src/app/(dashboard)/ecommerce/page.tsx`):** Sumado el bloque **Apariencia de tu Tienda Online** (descripción de bienvenida, URL de banner y color de marca) junto al configurador de envíos para gestionar toda la tienda en una sola pantalla.
- **Archivos:** `apps/web/src/app/tienda/[slug]/page.tsx`, `apps/web/src/app/(dashboard)/ecommerce/page.tsx`, `CHANGELOG.md`.

### `feat(sidebar/ecommerce)` (23:40) — Mostrar Tienda Online en Operación del menú lateral y convertir /ecommerce en el panel de Tienda Online + Envíos
- **Acceso directo en Operación (`Sidebar.tsx`):** Agregado el ítem **Tienda Online** (`/ecommerce`, flag `hasEcommerce`) dentro del grupo **Operación** del menú lateral para negocios de Comercio y Servicios (oculto en Gastronomía).
- **Panel de Tienda Online (`apps/web/src/app/(dashboard)/ecommerce/page.tsx`):** Renovada la vista `/ecommerce` con accesos rápidos a **Abrir tienda (`/tienda/[slug]`)**, **Copiar link**, **Ver pedidos**, el configurador completo de envíos/zonas/QR Mercado Pago (`DeliveryConfigCard`) y las integraciones externas opcionales (Tiendanube / Mercado Libre) colapsadas debajo.
- **Archivos:** `apps/web/src/components/layout/Sidebar.tsx`, `apps/web/src/app/(dashboard)/ecommerce/page.tsx`, `CHANGELOG.md`.

### `style(pedidos/settings)` (23:38) — Cambiar ícono de Pedidos de gorro de chef a bolsa/paquete en Comercio y Servicios
- **Ícono acorde al rubro (`settings/page.tsx`, `pedidos/page.tsx`):** Reemplazado `ChefHat` por `ShoppingBag` en *Configuración → Módulos activos* y por `Package` en el KPI/columna *"Armando pedido"* de `/pedidos` para negocios de Comercio y Servicios.
- **Archivos:** `apps/web/src/app/(dashboard)/settings/page.tsx`, `apps/web/src/app/(dashboard)/pedidos/page.tsx`, `CHANGELOG.md`.

### `feat(commerce-services)` (23:30) — Unificación de Comercio y Servicios, sincronización dinámica de Servicios con Inventario, personalización/capacidad de Turnos y 2 demos unificadas
- **Unificación Comercio + Servicios (`login/page.tsx`, `signup/page.tsx`, `Sidebar.tsx`, `dashboard/page.tsx`, `settings/page.tsx`, `auth.routes.ts`):**
  - Reducidas las demos en `/login` y rubros en `/signup` a **2 mundos claros**: **Gastronomía** y **Comercio y Servicios** (demo unificada con productos físicos + servicios + Tienda Online + Turnos activos).
  - En *Configuración → Módulos activos*, **Tienda Online** y **Turnos y Agenda** pasaron al bloque **Operación / Ventas** para que cualquier comercio o negocio de servicios active libremente uno o ambos.
- **Sincronización automática Inventario ↔ Turnos (`apps/api/src/lib/service-sync.ts`, `products.routes.ts`, `appointments.routes.ts`, `public-booking.routes.ts`):** Crear, editar o eliminar un ítem marcado como **Servicio** en Inventario actualiza automáticamente la tabla `Service` usada por `/turnos` y `/reservas/[slug]`.
- **Configuración de intervalo, capacidad simultánea y estética de Web de Reservas (`schema.prisma`, `20261220233000_tenant_booking_config/migration.sql`, `BookingConfigCard.tsx`, `public-booking.routes.ts`, `turnos/page.tsx`):** Nuevo `Tenant.bookingConfig` (`slotIntervalMin`: 15/20/30/45/60 min y `maxConcurrentBookings`: turnos simultáneos por horario) + panel dedicado para personalizar subtítulo, banner, tema Claro/Oscuro y color de acento de `/reservas/[slug]`.
- **Web pública unificada y modal Inventario en 1 viewport (`reservas/[slug]/page.tsx`, `carta/[slug]/page.tsx`, `inventory/page.tsx`):** Switcher **`Tienda` | `Reservar turno`** cuando ambos canales están activos; grilla de horarios compactada en 6 columnas en `/reservas/[slug]`; modal de Inventario compactado en 1 viewport, sin campo SKU cuando está marcado **Servicio** y texto de insumos internos corregido.
- **Archivos:** `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20261220233000_tenant_booking_config/migration.sql`, `apps/api/src/lib/service-sync.ts`, `apps/api/src/routes/products.routes.ts`, `apps/api/src/routes/appointments.routes.ts`, `apps/api/src/routes/public-booking.routes.ts`, `apps/api/src/routes/menu.routes.ts`, `apps/api/src/routes/auth.routes.ts`, `apps/web/src/context/AuthContext.tsx`, `apps/web/src/components/settings/BookingConfigCard.tsx`, `apps/web/src/components/layout/Sidebar.tsx`, `apps/web/src/app/login/page.tsx`, `apps/web/src/app/signup/page.tsx`, `apps/web/src/app/(dashboard)/dashboard/page.tsx`, `apps/web/src/app/(dashboard)/settings/page.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/app/(dashboard)/turnos/page.tsx`, `apps/web/src/app/reservas/[slug]/page.tsx`, `apps/web/src/app/carta/[slug]/page.tsx`, `CHANGELOG.md`.

### `feat(booking/tabs)` (23:05) — Web de turnos `/reservas/[slug]` con pestañas progresivas (multi-servicio tentativo), avisos WhatsApp y Tienda Online exclusiva para Comercio
- **Pestañas progresivas que se van desbloqueando (`apps/web/src/app/reservas/[slug]/page.tsx`):** Flujo en 4 pestañas que entran en 1 viewport: **1. Servicios** (multi-selección tentativa con duración y precio total + profesional opcional) → **2. Fecha** (calendario mensual sincronizado a `businessHours`) → **3. Horario** (franjas calculadas según la duración acumulada) → **4. Tus datos** (nombre, selector de país + WhatsApp y confirmación).
- **Mismo sistema de avisos por WhatsApp que Gastronomía (`public-booking.routes.ts`, `appointments.routes.ts`):** Al solicitar un turno se notifica por WhatsApp al negocio y al cliente; al confirmar, completar o cancelar desde `/turnos`, se envía automáticamente el aviso correspondiente al WhatsApp del cliente.
- **Tienda Online exclusiva para Comercio (`carta/[slug]/page.tsx`, `settings/page.tsx`):** Si se abre `/tienda/[slug]` o `/carta/[slug]` para un negocio de Servicios, redirige automáticamente a `/reservas/[slug]`, y en Configuración se oculta el bloque de Envíos/Tienda Online para Servicios.
- **Archivos:** `apps/api/src/routes/public-booking.routes.ts`, `apps/api/src/routes/appointments.routes.ts`, `apps/web/src/app/reservas/[slug]/page.tsx`, `apps/web/src/app/carta/[slug]/page.tsx`, `apps/web/src/app/(dashboard)/settings/page.tsx`, `CHANGELOG.md`.

### `feat(turnos/ux)` (22:55) — Restringir módulo Turnos solo a Servicios y rediseñar /turnos con calendario mensual minimalista en 1 viewport
- **Turnos exclusivo para Servicios (`Sidebar.tsx`, `dashboard/page.tsx`, `settings/page.tsx`):** Ocultado el módulo **Turnos (`hasAppointments`)** del menú lateral, del Inicio y de *Configuración → Módulos activos* para comercios y gastronomía (también ocultado `/carta` del menú lateral fuera de Gastronomía/Híbrido).
- **Calendario mensual minimalista en 1 viewport (`apps/web/src/app/(dashboard)/turnos/page.tsx`):** Reemplazada la grilla horaria larga por un diseño de 2 columnas que entra completo en 1 viewport: a la izquierda el calendario mensual minimalista (`LUN`–`DOM`, días redondeados con badge circular en hoy, contador y puntitos de color por servicio) y a la derecha el panel **Agenda del día** al tocar cualquier fecha con los turnos agendados, acciones rápidas (*Confirmar*, *Completar*, *Cancelar*, *Editar*) y botón **+ Agendar**.
- **Archivos:** `apps/web/src/components/layout/Sidebar.tsx`, `apps/web/src/app/(dashboard)/dashboard/page.tsx`, `apps/web/src/app/(dashboard)/settings/page.tsx`, `apps/web/src/app/(dashboard)/turnos/page.tsx`, `CHANGELOG.md`.

### `feat(auth/demo)` (22:47) — Actualizar todas las cuentas demo al Plan PRO total con 100% de módulos habilitados
- **Plan PRO total garantizado en `/demo-login` (`apps/api/src/routes/auth.routes.ts`):** Cada ingreso demo ejecuta `subscription.upsert` activando `PLAN_CATALOG.PRO` con todos los flags de funcionalidades en `true` (`hasPOS`, `hasBilling`, `hasCRM`, `hasAppointments`, `hasOnlineOrders`, `hasTables`, `hasHR`, `hasFranchise`, `hasWhatsapp`, `hasPaymentGateway`, etc.), `isActive: true`, `isBlocked: false` y `accountStatus: 'ACTIVE'`. Además, si la demo de **Servicios** no tiene servicios creados en la agenda, siembra 3 servicios de ejemplo para probar `/turnos` y `/reservas/demo-servicios` al instante.
- **Archivos:** `apps/api/src/routes/auth.routes.ts`, `CHANGELOG.md`.

### `fix(settings/modules)` (22:33) — Ocultar Carta Digital QR y Mesas en Módulos activos para Comercio y Servicios
- **Módulos filtrados por rubro (`apps/web/src/app/(dashboard)/settings/page.tsx`):** En negocios `RETAIL` (Comercio) y `SERVICES` (Servicios) se ocultan **Carta Digital QR (`hasMenu`)** y **Mesas (`hasTables`)** del listado de módulos activables; en `SERVICES` también se oculta **Pedidos** y en `RETAIL` **Pedidos** muestra descripción de Tienda Online.
- **Archivos:** `apps/web/src/app/(dashboard)/settings/page.tsx`, `CHANGELOG.md`.

### `feat(booking/services)` (21:40) — Fase 2: Web pública de Servicios (`/reservas/[slug]`) con calendario interactivo sincronizado a horarios del negocio
- **API pública de reservas y disponibilidad (`apps/api/src/routes/public-booking.routes.ts`, `apps/api/src/index.ts`):**
  - `GET /api/public-booking/:slug`: devuelve branding del negocio, servicios activos, profesionales y `businessHours` normalizados.
  - `GET /api/public-booking/:slug/availability`: calcula franjas horarias disponibles en hora Argentina (`-03:00`) respetando los turnos de apertura/cierre del día (`businessHours`), la duración del servicio y la capacidad de profesionales sin solapamientos.
  - `POST /api/public-booking/:slug/book`: valida disponibilidad en servidor, vincula o crea cliente en CRM, guarda el turno directo en `/turnos` (`Appointment`) y avisa por WhatsApp si está activo.
- **Web pública interactiva (`apps/web/src/app/reservas/[slug]/page.tsx`, `theme-scope.ts`, `layout.tsx`):** Interfaz adaptable (claro/oscuro + color de marca del negocio) en 2 columnas con selector de servicio, profesional opcional, calendario mensual que bloquea días cerrados/pasados según `businessHours`, grilla de horarios en vivo y pantalla de confirmación con botón a WhatsApp.
- **Accesos directos (`turnos/page.tsx`, `settings/page.tsx`):** Botones *"Copiar link reservas"* y *"Web de reservas"* (`/reservas/[slug]`) en el encabezado de `/turnos` y en *Configuración → Rubro y Perfil Operativo* para negocios de Servicios.
- **Archivos:** `apps/api/src/routes/public-booking.routes.ts`, `apps/api/src/index.ts`, `apps/web/src/app/reservas/[slug]/page.tsx`, `apps/web/src/lib/theme-scope.ts`, `apps/web/src/app/layout.tsx`, `apps/web/src/app/(dashboard)/turnos/page.tsx`, `apps/web/src/app/(dashboard)/settings/page.tsx`, `CHANGELOG.md`.

### `fix(settings/wizard)` (21:30) — Ocultar Modificadores, Recetas/Escandallos y Sectores de comanda en Comercio y Servicios
- **Funciones del POS filtradas por rubro (`HardwareOperationsCard.tsx`, `BusinessSetupWizard.tsx`):** En perfiles `RETAIL` (Comercio) y `SERVICES` (Servicios) se ocultan las tarjetas y pasos de **Modificadores y adicionales**, **Recetas / Escandallos** y **Sectores de comanda** (y **Peso fraccionado / Balanzas** en Servicios), dejándolos visibles únicamente para **Gastronomía** e **Híbrido**.
- **Archivos:** `apps/web/src/components/settings/HardwareOperationsCard.tsx`, `apps/web/src/components/onboarding/BusinessSetupWizard.tsx`, `CHANGELOG.md`.

### `feat(store/delivery/inventory)` (21:25) — Fase 1: Tienda Online para Comercio (`/tienda/[slug]`), Envíos a domicilio con dirección estructurada + QR Mercado Pago y fix visual en Inventario
- **Fix visual en Inventario (`apps/web/src/app/(dashboard)/inventory/page.tsx`):** Agregado `whitespace-nowrap` en columnas SKU, Tipo, Categoría, Precio, Stock y Acciones para que códigos (`HER-002`) y cantidades (`6 u.`) nunca se partan en dos líneas.
- **Base de datos y API de Envíos + Tienda Online (`schema.prisma`, `20261220213000_delivery_config_and_online_store/migration.sql`, `auth.routes.ts`, `menu.routes.ts`):**
  - Agregado `Tenant.deliveryConfig` (JSON: modalidad `FREE | FIXED | COORDINATE`, costo fijo, envío gratis desde `$X`, pedido mínimo, demora estimada, zonas con tarifa propia, WhatsApp de pedidos y switch de QR Mercado Pago online).
  - Agregados `deliveryFee`, `deliveryZone`, `deliveryNotes`, `paymentMethod` y `mpOrderId` en `MenuOrder`.
  - Para comercios (`RETAIL`), `GET /api/menu/public/:slug` y `POST /api/menu/public/:slug/orders` publican el catálogo activo de Inventario directamente y calculan automáticamente el costo de envío (o envío gratis).
  - Generación de **QR dinámico Mercado Pago** directo al confirmar pedidos online (`POST /api/menu/public/:slug/orders` + `GET /api/menu/public/:slug/orders/:orderId/mp-status`) vinculado a `PaymentTransaction` para acreditación automática por webhook.
- **Configuración de Envíos (`DeliveryConfigCard.tsx`, `settings/page.tsx`):** Nueva tarjeta en *Rubro y Perfil Operativo* con enlace directo a `/tienda/[slug]` o `/carta/[slug]`, configuración de costos/zonas/demora y pago QR MP online.
- **Checkout con Dirección Estructurada + QR MP (`carta/[slug]/page.tsx`, `tienda/[slug]/page.tsx`, `pedidos/page.tsx`):** Formulario de envío con Calle y altura, Piso/Depto, Zona/Barrio, Entre calles/Referencia, barra de envío gratis, desglose Subtotal + Envío = Total, selector **QR Mercado Pago** vs **Coordinar WhatsApp**, modal QR en vivo y vista enriquecida en `/pedidos` con enlace **"Ver en Maps →"** y columna **"Armando pedido"** para Comercio.
- **Archivos:** `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20261220213000_delivery_config_and_online_store/migration.sql`, `apps/api/src/routes/auth.routes.ts`, `apps/api/src/routes/menu.routes.ts`, `apps/web/src/context/AuthContext.tsx`, `apps/web/src/lib/theme-scope.ts`, `apps/web/src/app/layout.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/components/settings/DeliveryConfigCard.tsx`, `apps/web/src/app/(dashboard)/settings/page.tsx`, `apps/web/src/app/tienda/[slug]/page.tsx`, `apps/web/src/app/carta/[slug]/page.tsx`, `apps/web/src/app/(dashboard)/pedidos/page.tsx`, `CHANGELOG.md`.

### `refactor(pricing/login)` (19:39) — Eliminar `/pricing` duplicado (redirige a `/#planes` en la Landing) y quitar ícono de estrellita en `/login`
- **Única fuente de precios en la Landing (`pricing/page.tsx`, `page.tsx`, `login/page.tsx`, `signup/page.tsx`):** Reemplazada la pantalla duplicada `/pricing` por una redirección directa a `/#planes`, actualizados todos los botones de planes para apuntar a `#planes` / `/#planes` y agregado `scroll-mt-20` en la sección `#planes` para que el título quede centrado debajo del header.
- **Limpieza visual en `/login` (`login/page.tsx`):** Eliminado el ícono `Sparkles` del badge *"Demo en vivo · Sin registro"*.
- **Archivos:** `apps/web/src/app/pricing/page.tsx`, `apps/web/src/app/page.tsx`, `apps/web/src/app/login/page.tsx`, `apps/web/src/app/signup/page.tsx`, `CHANGELOG.md`.

### `feat(ux/theme/auth)` (19:30) — Modo Claro exclusivo para el panel del comercio, switches directos en POS Settings, Asistente actualizado y nuevo flujo Landing → Demos (/login) → Planes (/pricing)
- **Aislamiento de Modo Claro (`theme-scope.ts`, `ThemeContext.tsx`, `layout.tsx`, `page.tsx`):** El tema Claro elegido por cada usuario solo se aplica dentro de su panel autenticado; la Landing (`/`), `/login`, `/signup`, `/pricing`, `/pos/[rubro]`, `/platform/*` y páginas públicas/de error permanecen siempre en Modo Oscuro (removiendo además el botón de cambio de tema de la navbar de la Landing).
- **Funciones del POS y Carta más limpias (`HardwareOperationsCard.tsx`):** Eliminado el encabezado duplicado y el botón redundante *"Abrir en Asistente"* dentro de *Funciones del POS y Carta*; **Modificadores y adicionales** y **Peso fraccionado y Balanzas** pasan a tener switch directo en la tarjeta (sin abrir submenú para activar/desactivar, conservando acceso *"Probar etiqueta"* cuando balanzas está activo) y aviso claro de que desactivar funciones nunca borra datos guardados.
- **Asistente de configuración actualizado (`BusinessSetupWizard.tsx`):** Incorporados **Precios en USD / EUR** (con selector en Carta Pública), descripción actualizada de **QR dinámico / Mercado Pago (1 clic)** y opción para designar el dispositivo actual como **Equipo Principal sin conexión** desde *Equipo y Tickets*.
- **Flujo de conversión enfocado en Demos y Planes (`page.tsx`, `login/page.tsx`, `pricing/page.tsx`, `signup/page.tsx`):** Eliminado *"Empezar gratis"* de la Landing (reemplazado por **`Probar demo en vivo`** → `/login` y **`Ver planes`** → `/pricing`); rediseñado `/login` en 2 columnas (1 viewport) destacando las 3 demos en 1 clic (**Gastronomía**, **Comercio**, **Servicios**) y acceso directo **`Elegir mi plan y contratar`** → `/pricing`; `/signup` redirige a `/pricing` si se abre sin `?plan=` y compacta el Paso 1 en 2 columnas (1 viewport) con los 3 rubros unificados.
- **Archivos:** `apps/web/src/lib/theme-scope.ts`, `apps/web/src/context/ThemeContext.tsx`, `apps/web/src/app/layout.tsx`, `apps/web/src/components/settings/HardwareOperationsCard.tsx`, `apps/web/src/components/onboarding/BusinessSetupWizard.tsx`, `apps/web/src/app/page.tsx`, `apps/web/src/app/login/page.tsx`, `apps/web/src/app/pricing/page.tsx`, `apps/web/src/app/signup/page.tsx`, `CHANGELOG.md`.

### `style(settings/hours)` (18:11) — Compactar Horarios, Caja y Carta Pública para que entren los 7 días y Guardar en 1 viewport
- **Diseño de alta densidad (`BusinessHoursCard.tsx`):** Subido el botón **Guardar horarios** al encabezado, compactados los 3 switches superiores y unificada cada fila de día en 1 sola línea (`Día` + `09:00 – 21:00` + botones `+ Tramo` / `Copiar` en la misma fila), reduciendo el alto total para que los 7 días entren en un solo viewport sin scrollear.
- **Archivos:** `apps/web/src/components/settings/BusinessHoursCard.tsx`, `CHANGELOG.md`.

### `style(pos/client)` (17:54) — Destacar visualmente el acceso a "Agregar cliente / Sumar puntos" y cliente seleccionado en Cobrar (POS)
- **Mayor jerarquía y fácil acceso (`apps/web/src/app/(dashboard)/pos/page.tsx`):** Reemplazada la fila plana apagada por una tarjeta clickeable destacada (`bg-gold/10 border-gold/40`) con ícono, texto claro **"Agregar cliente / Sumar puntos"** y botón sólido **`+ Cliente`**; al asociar un cliente se muestra en tarjeta verde destacada (`bg-emerald-500/10 border-emerald-500/40`) con inicial, nombre, puntos acumulados y acceso rápido a *Cambiar* / quitar.
- **Archivos:** `apps/web/src/app/(dashboard)/pos/page.tsx`, `CHANGELOG.md`.

### `fix(pos/ticket-mp)` (17:50) — Mostrar "Mercado Pago" como medio de pago en el ticket y comprobante cuando se cobra por QR MP
- **Ticket y comprobante (`apps/web/src/app/(dashboard)/pos/page.tsx`):** Al aprobarse un cobro en `PosMpQrModal`, `handleProcessSale` recibe `paymentMethodOverride: 'TRANSFER'` (evitando race condition de estado) y `paymentMethodLabel: 'Mercado Pago'`, imprimiendo **`Mercado Pago`** en tickets térmicos, PDF, compartir por WhatsApp y agregando `Cobro QR Mercado Pago` en las notas del historial de ventas.
- **Archivos:** `apps/web/src/app/(dashboard)/pos/page.tsx`, `CHANGELOG.md`.

### `style(carta-publica)` (17:42) — Modal de detalle de plato en 2 columnas (imagen a la izquierda, opciones + botón fijo a la derecha)
- **Entra completo en 1 viewport (`apps/web/src/app/carta/[slug]/page.tsx`):** En escritorio/tablet (`md:flex-row`, `md:max-w-3xl`) la foto queda a la izquierda (`md:w-[44%]`) y los detalles, modificadores y aclaraciones a la derecha con footer fijo de Cantidad + **Agregar**. En mobile la imagen se compacta (`h-44` con foto / `h-24` sin foto) manteniendo siempre el botón **Agregar** visible sin cortarse.
- **Archivos:** `apps/web/src/app/carta/[slug]/page.tsx`, `CHANGELOG.md`.

### `fix(modifiers/vk)` (17:39) — Evitar superposición de calculadora flotante sobre el precio extra en Modificadores
- **Sin solapamiento (`RecipeModifiersEditor.tsx`):** Agregado `data-vk-inline="true"` y simplificado el placeholder a `0` en el campo de precio extra (`+$`) para que el botón flotante de `VirtualKeyboard` no tape los números al enfocar el input.
- **Archivos:** `apps/web/src/components/products/RecipeModifiersEditor.tsx`, `CHANGELOG.md`.

### `feat(pricing)` (17:40) — Rebalanceo de precios de módulos del Plan Personalizado (total completo \$100.000/mes frente a Plan Pro \$80.000/mes)
- **Nuevos precios proporcionados (`apps/api/src/lib/pricing-config.ts`, `apps/web/src/lib/plan-catalog.ts`, `20261220174000_update_custom_module_prices_100k/migration.sql`):** Ajustados los 21 módulos del Plan Personalizado (entre \$2.500 y \$8.000 c/u) para que la suma completa + base (\$8.000) totalice exactamente **\$100.000/mes** (en lugar de \$237.000/mes), manteniendo un ahorro claro del 20% al optar por el Plan Pro (\$80.000/mes). Incluye migración idempotente sobre `platform_billing_config.pricingJson` para aplicarlo automáticamente en producción.
- **Archivos:** `apps/api/src/lib/pricing-config.ts`, `apps/web/src/lib/plan-catalog.ts`, `packages/database/prisma/migrations/20261220174000_update_custom_module_prices_100k/migration.sql`, `CHANGELOG.md`.

### `style(settings/pos)` (17:32) — Compactar grilla de Funciones del POS y Carta (`xl:grid-cols-4`) para que entren las 7 tarjetas en 1 viewport
- **Ajuste de densidad (`HardwareOperationsCard.tsx`):** Pasada la grilla de tarjetitas a 4 columnas en escritorio (`xl:grid-cols-4`, 2 filas: 4 + 3) con altura compacta (`min-h-[132px]`, `p-3.5`, `gap-2.5`) para que todas las tarjetas quepan en un solo viewport sin scrollear.
- **Archivos:** `apps/web/src/components/settings/HardwareOperationsCard.tsx`, `CHANGELOG.md`.

### `feat(settings/pos/modifiers)` (17:26) — Seguimiento de clientes unificado con Puntos en POS Settings, Ticket POS 100% limpio y Modificadores autoexplicativos
- **Seguimiento de clientes + Puntos unificados (`HardwareOperationsCard.tsx`, `settings/page.tsx`):** Agregada la tarjetita **`Seguimiento de clientes`** dentro de *Funciones del POS y Carta*; al desactivarla oculta el módulo **Clientes** (`hasCRM`) y la asociación de clientes en el POS sin borrar datos, y al activarla muestra directamente adentro del modal (`max-w-3xl`) toda la configuración de **Puntos y Recompensas** (`LoyaltySettingsCard`). Removida la sección separada *Puntos y Recompensas* del menú principal de *Configuración* (redirigiendo `#puntos` directo ahí).
- **Pestaña `Ticket` 100% limpia en POS (`apps/web/src/app/(dashboard)/pos/page.tsx`):** Movidos los bloques **Cliente / Puntos** (oculto si Seguimiento de clientes está desactivado) y **Mostrador / Mesa** a la pestaña **`Cobrar`**, dejando la pestaña **`Ticket`** dedicada exclusivamente a la lista de productos y al acceso directo **`Ir a Cobrar`**.
- **Modificadores y adicionales más claros (`RecipeModifiersEditor.tsx`):** Agregado texto explicativo claro, atajos en 1 clic (`+ Extras`, `+ Guarnición`, `+ Tamaño`, `+ Punto de cocción`), etiquetas humanas (**Obligatorio** / **Permitir varios** con resumen dinámico) y columnas de opciones y precio extra (`+$`).
- **Archivos:** `apps/web/src/components/settings/HardwareOperationsCard.tsx`, `apps/web/src/app/(dashboard)/settings/page.tsx`, `apps/web/src/app/(dashboard)/pos/page.tsx`, `apps/web/src/components/products/RecipeModifiersEditor.tsx`, `CHANGELOG.md`.

### `fix(carta/modifiers)` (17:19) — Fix de desborde del selector `ARS/USD/EUR` en Nuevo Plato y edición clara de precio extra (`+$`) en Modificadores
- **Sin desborde en Precio + Moneda (`apps/web/src/app/(dashboard)/carta/page.tsx`):** Rebalanceada la fila a `sm:grid-cols-12` (`7` Nombre / `5` Precio) con `flex-wrap` y `min-w-0` para que el selector `ARS | USD | EUR` nunca invada la columna derecha.
- **Edición cómoda de precio extra en modificadores (`RecipeModifiersEditor.tsx`):** Agregado encabezado `Precio extra (+$)`, prefijo visual `+$`, campo vacío (`placeholder="0 (gratis)"`) en lugar del `0` fijo que dificultaba tipear importes y alineación `tabular-nums`.
- **Archivos:** `apps/web/src/app/(dashboard)/carta/page.tsx`, `apps/web/src/components/products/RecipeModifiersEditor.tsx`, `CHANGELOG.md`.

### `fix(payments/mp-pos)` (17:16) — Fix `404: Point of sale not found` al crear Caja POS en Mercado Pago sin Store previo
- **Creación de Caja POS resiliente (`apps/api/src/lib/mercadopago.ts`):** Evitado enviar `external_store_id` inexistente en `POST /pos` cuando el Store no pudo crearse (permitiendo crear la caja en Mercado Pago de forma directa), ajustada la ciudad del Store a `Capital Federal` / `Capital Federal` y propagación del error real de `POST /pos` si Mercado Pago rechaza la creación.
- **Archivos:** `apps/api/src/lib/mercadopago.ts`, `CHANGELOG.md`.

### `feat(pos/ux)` (17:12) — Panel derecho del POS simplificado en 2 pestañas (`Ticket` | `Cobrar`), Cliente compacto y remoción de chips `DESC:`
- **Dos pestañas limpias (`apps/web/src/app/(dashboard)/pos/page.tsx`):** Separado el panel derecho del POS en **`Ticket`** (lista de productos a altura completa + botón directo **`Ir a Cobrar · $ X →`** con atajo `F2` y `Esc` para volver) y **`Cobrar`** (total grande, promos activas, vuelto/descuento, medios de pago Efectivo/Tarjeta/Transferencia/QR MP y ARCA). Al cobrar o limpiar vuelve automáticamente a `Ticket`.
- **Cliente / Puntos compacto (Opción B):** Colapsado en 1 sola fila (`+ Asociar` o cliente seleccionado con sus puntos) que despliega `PosClientLoyaltyBox` solo al tocarla.
- **Sin fila redundante de descuentos rápidos:** Eliminada la barra `DESC: -5% -10% -15% -20% $ otro ×` para limpiar la interfaz y evitar descuentos accidentales.
- **Archivos:** `apps/web/src/app/(dashboard)/pos/page.tsx`, `CHANGELOG.md`.

### `fix(payments/mp-qr)` (17:00) — Auto-reparación de Sucursal/Caja Mercado Pago (ubicación válida AR) y mensaje de error detallado en modal QR
- **Ubicación válida en Argentina y reutilización de Store/POS (`apps/api/src/lib/mercadopago.ts`, `payments.routes.ts`):** Corregido `location` al crear la Sucursal en Mercado Pago (`state_name: 'Capital Federal'`, `city_name: 'Palermo'`, evitando rechazo 400 de Mercado Pago), reutilización automática de sucursales/cajas existentes del vendedor y auto-reparación automática si el cobro QR devuelve 404/400 (sin necesidad de desconectar y reconectar la cuenta).
- **Diagnóstico claro en el POS (`PosAdvancedModals.tsx`):** `PosMpQrModal` ahora muestra el motivo exacto devuelto por Mercado Pago/API si falla la generación del QR.
- **Archivos:** `apps/api/src/lib/mercadopago.ts`, `apps/api/src/routes/payments.routes.ts`, `apps/web/src/components/pos/PosAdvancedModals.tsx`, `CHANGELOG.md`.

### `fix(pwa/sw)` (16:55) — Eliminar cartel repetitivo de "Nueva versión disponible" al presionar F5
- **Activación silenciosa del Service Worker (`apps/web/src/sw.ts`, `apps/web/src/context/PwaContext.tsx`):** Cambiado `skipWaiting: true` en Serwist para que las nuevas versiones se activen sin quedar bloqueadas en `waiting` entre recargas F5, y eliminado el toast repetitivo de actualización en `PwaContext.tsx` (promoviendo silenciosamente cualquier SW previo en espera sin forzar recargas).
- **Archivos:** `apps/web/src/sw.ts`, `apps/web/src/context/PwaContext.tsx`, `CHANGELOG.md`.

### `style(settings/pos)` (16:54) — Grilla simétrica de tarjetitas clickeables con modal de configuración en Funciones del POS y Carta
- **Cero espacios vacíos y altura uniforme (`HardwareOperationsCard.tsx`):** Reemplazadas las cajas expandibles de altura desigual en *Funciones del POS y Carta* por una grilla pareja de 6 tarjetitas (`grid-cols-1 sm:grid-cols-2 lg:grid-cols-3`, `min-h-[156px]`) con ícono, badge de estado (*Activo* / *Conectado* / *Inactivo* / *Plan*), resumen corto y botón **Configurar →**. Al hacer clic se abre un modal centrado exclusivo para esa función con guardado directo (*Guardar y cerrar*).
- **Archivos:** `apps/web/src/components/settings/HardwareOperationsCard.tsx`, `CHANGELOG.md`.

### `feat(pos/mp-qr)` (16:52) — Botón directo `QR MP` en el panel de medios de pago del Ticket de Venta (POS)
- **Acceso visible al cobro con Mercado Pago (`apps/web/src/app/(dashboard)/pos/page.tsx`):** Agregado el botón **`QR MP`** directamente junto a *Efectivo*, *Tarjeta* y *Transferencia* (tanto en modo escritorio como en modo Tablet) cuando `mpPointEnabled` está activo, abriendo al instante el modal de QR dinámico de Mercado Pago con validación de conectividad.
- **Archivos:** `apps/web/src/app/(dashboard)/pos/page.tsx`, `CHANGELOG.md`.

### `fix(db/deploy)` (16:41) — Fix de nombre de tabla `"tenants"` en migraciones nuevas y resolución automática P3009 en `Dockerfile.api`
- **Migraciones SQL (`20261220153500_tenant_offline_primary_device`, `20261220161500_tenant_mp_oauth_qr`):** Corregido `ALTER TABLE "Tenant"` por `ALTER TABLE "tenants"` (coincidiendo con `@@map("tenants")` en `schema.prisma`).
- **Auto-resolución en deploy (`Dockerfile.api`):** Agregado `prisma migrate resolve --rolled-back` para ambas migraciones antes de `prisma migrate deploy` para destrabar el estado `P3009` en Dokploy automáticamente.
- **Archivos:** `packages/database/prisma/migrations/20261220153500_tenant_offline_primary_device/migration.sql`, `packages/database/prisma/migrations/20261220161500_tenant_mp_oauth_qr/migration.sql`, `Dockerfile.api`, `CHANGELOG.md`.

### `feat(ui/errors)` (16:31) — Pantallas personalizadas de error 404, 403, 401, 500 y Global Error con identidad Prisma POS
- **Componente unificado (`ErrorStatusView.tsx`):** Diseño sobrio de alto contraste con logo oficial de `Prisma POS`, código HTTP (`tabular-nums`), copy en español argentino, sugerencia accionable y botones de navegación (*Ir al Inicio*, *Iniciar sesión*, *Reintentar*, *Volver*).
- **Cobertura completa Next.js (`not-found.tsx`, `error.tsx`, `global-error.tsx`, `forbidden.tsx`, `unauthorized.tsx`, `403/page.tsx`, `401/page.tsx`, `ErrorBoundary.tsx`, `middleware.ts`):** Reemplazadas todas las pantallas de error por defecto de Next.js (incluido el fallback crítico raíz `global-error.tsx` y `ErrorBoundary` sin exponer mensajes técnicos internos en producción) y habilitadas rutas públicas `/403` y `/401` en `middleware.ts`.
- **Archivos:** `apps/web/src/components/ui/ErrorStatusView.tsx`, `apps/web/src/app/not-found.tsx`, `apps/web/src/app/error.tsx`, `apps/web/src/app/global-error.tsx`, `apps/web/src/app/forbidden.tsx`, `apps/web/src/app/unauthorized.tsx`, `apps/web/src/app/403/page.tsx`, `apps/web/src/app/401/page.tsx`, `apps/web/src/components/ErrorBoundary.tsx`, `apps/web/src/middleware.ts`, `CHANGELOG.md`.

### `feat(payments/mp-oauth-qr)` (16:17) — Integración real de Mercado Pago QR Dinámico con OAuth en 1 clic, auto-creación de Sucursal/Caja y Webhook verificado
- **Modelo y migración (`schema.prisma`, `20261220161500_tenant_mp_oauth_qr/migration.sql`):** Agregados en `Tenant` los campos `mpUserId`, `mpAccessTokenEnc`, `mpRefreshTokenEnc` (tokens cifrados AES-256-GCM con `API_SECRET_KEY`), `mpTokenExpiresAt`, `mpConnectedAt` y `mpAccountEmail` mediante migración idempotente `ADD COLUMN IF NOT EXISTS`.
- **Servicio Mercado Pago (`apps/api/src/lib/mercadopago.ts`, `docker-compose.prod.yml`):** Flujo OAuth completo con `state` firmado por HMAC, intercambio de código y renovación automática de `refresh_token`, creación automática de Sucursal (`Store`) y Caja (`POS`) en la cuenta del comercio sin configuración manual, generación de QR dinámico oficial interoperable (`/instore/orders/qr/seller/collectors/.../qrs`) y verificación de firma HMAC + consulta real de pagos/órdenes en Webhook. Agregadas variables `API_PUBLIC_URL`, `MP_CLIENT_ID`, `MP_CLIENT_SECRET` y `MP_WEBHOOK_SECRET` en `docker-compose.prod.yml`.
- **Endpoints (`apps/api/src/routes/payments.routes.ts`):** Movidas las rutas públicas `/mp/oauth/callback` y `/webhook` antes del middleware JWT; agregados `GET /api/payments/mp/status`, `GET /api/payments/mp/oauth/url` y `POST /api/payments/mp/disconnect`; `POST /api/payments/point-qr` genera QR real si el comercio conectó su cuenta por OAuth (manteniendo fallback sandbox solo si aún no está conectado).
- **UI en Configuración y POS (`HardwareOperationsCard.tsx`, `PosAdvancedModals.tsx`):** Botón **"Conectar con Mercado Pago"** en 1 clic con estado de conexión, cuenta vinculada, Sucursal/Caja automáticas y desconexión; agregado `x-no-cache: 1` en el polling del modal `PosMpQrModal` para confirmar el pago aprobado por Webhook sin demoras de caché.
- **Archivos:** `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20261220161500_tenant_mp_oauth_qr/migration.sql`, `apps/api/src/lib/mercadopago.ts`, `apps/api/src/routes/payments.routes.ts`, `docker-compose.prod.yml`, `apps/web/src/components/settings/HardwareOperationsCard.tsx`, `apps/web/src/components/pos/PosAdvancedModals.tsx`, `CHANGELOG.md`.

### `feat(pwa-offline/platform-perf)` (15:42) — Fase 2 Offline (Equipo Principal + Modo Emergencia en POS) y Panel de Análisis de Rendimiento en Super Admin
- **Modelo y migración (`schema.prisma`, `20261220153500_tenant_offline_primary_device/migration.sql`, `auth.routes.ts`, `AuthContext.tsx`):** Agregados `offlinePrimaryDeviceId` y `offlinePrimaryDeviceName` en `Tenant` (migración idempotente `ADD COLUMN IF NOT EXISTS`) expuestos en `/login`, `/pin-login`, `/me` y editables vía `PATCH /auth/tenant`.
- **Equipo Principal sin conexión + Modo Emergencia (`offline-device.ts`, `OfflineDeviceCard.tsx`, `HardwareOperationsCard.tsx`, `pos/page.tsx`):** Identificador estable por equipo en `localStorage` (`sm_device_id`), tarjeta en *Configuración → Hardware e Impresión* mostrando el estado del catálogo guardado en `IndexedDB` (cantidad de productos, fecha de última copia, ventas pendientes y botón *"Sincronizar ahora"*) más asignación de **Equipo Principal sin conexión**. En el POS, si se corta internet, solo el Equipo Principal puede cobrar por defecto; los demás equipos muestran un aviso claro y un botón **"Activar Modo Emergencia"** (con confirmación explícita y auto-limpieza al recuperar internet) para casos de corte de luz en celular/tablet. Al volver la conexión aparece un botón rápido para sincronizar las ventas pendientes.
- **Telemetría de rendimiento del backend (`perf-monitor.ts`, `realtime.ts`, `compression.ts`, `index.ts`, `platform.routes.ts`):** Nuevo `PerformanceMonitor` liviano en memoria (ring buffer de 200 requests, latencia promedio/P95/máxima por ruta normalizada, errores 2xx/4xx/5xx, uso de CPU y memoria RSS/Heap, ahorro de tráfico Gzip y muestreo rodante cada 30 s) + `realtimeBus.getActiveStats()` para conexiones SSE en vivo + endpoints Super Admin `GET /api/platform/performance` (incluye ping real a PostgreSQL, tamaño de DB y conteos globales) y `POST /api/platform/performance/reset`.
- **Panel Super Admin `/platform/performance` (`platform/layout.tsx`, `platform/performance/page.tsx`):** Nueva vista **"Rendimiento"** en el menú del Super Admin con semáforo de salud (*Óptimo* / *Atención* / *Crítico*), alertas automáticas, 6 KPIs en vivo (`tabular-nums`), gráficos Recharts de evolución de Memoria (RSS/Heap) y Latencia/Tráfico, tabla filtrable de rutas más lentas (P95) y más consultadas, volumen global de PostgreSQL, auto-actualización cada 10 s y reinicio de contadores.
- **Archivos:** `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20261220153500_tenant_offline_primary_device/migration.sql`, `apps/api/src/routes/auth.routes.ts`, `apps/api/src/lib/perf-monitor.ts`, `apps/api/src/lib/realtime.ts`, `apps/api/src/middleware/compression.ts`, `apps/api/src/index.ts`, `apps/api/src/routes/platform.routes.ts`, `apps/web/src/context/AuthContext.tsx`, `apps/web/src/lib/offline-device.ts`, `apps/web/src/components/settings/OfflineDeviceCard.tsx`, `apps/web/src/components/settings/HardwareOperationsCard.tsx`, `apps/web/src/app/(dashboard)/pos/page.tsx`, `apps/web/src/app/platform/layout.tsx`, `apps/web/src/app/platform/performance/page.tsx`, `CHANGELOG.md`.

### `perf(web/api/docker)` (15:31) — Optimización integral de recursos (Next.js standalone, Docker liviano, Gzip nativo en API, LRU Keep-Alive/caché y SSE eficiente)
- **Imagen Docker Web liviana (`next.config.mjs`, `Dockerfile.web`):** Activado `output: 'standalone'` con `outputFileTracingRoot` en Next.js 16 y actualizado `Dockerfile.web` para ejecutar `node apps/web/server.js` sin copiar el `node_modules` completo del monorepo (elimina dependencias pesadas del backend/dev como Puppeteer, Baileys, Sharp y Tesseract del contenedor web). Agregado soporte `images: { formats: ['image/avif', 'image/webp'], minimumCacheTTL: 86400 }`, `optimizePackageImports` ampliado (`lucide-react`, `framer-motion`, `recharts`, `sonner`, `@tanstack/react-query`) y encabezados `Cache-Control` para `/icons/*`, `/screenshots/*`, `/manifest.webmanifest` y logos.
- **Compresión Gzip nativa en API (`apps/api/src/middleware/compression.ts`, `apps/api/src/index.ts`):** Agregado middleware liviano con `node:zlib` que comprime respuestas JSON/texto ≥ 1 KB (`level: 6`, reduciendo ~65–85% el ancho de banda en catálogos, ventas, carta pública y estadísticas), excluyendo streams SSE (`text/event-stream`), `HEAD`, `204/304` y respuestas ya comprimidas.
- **Control estricto de RAM en cliente (`DashboardShell.tsx`, `api.ts`):** Reemplazado el pool Keep-Alive sin límite por una política **LRU acotada** (máximo **6 módulos** recientes en modo normal priorizando conservar `/pos`, y **2 módulos** en Modo Rendimiento), evitando que sesiones largas acumulen 15 pantallas en memoria; agregado tope **LRU de 120 entradas** con purga automática de vencidas en la caché GET de `api.ts`.
- **Reconexión SSE inteligente (`RealtimeContext.tsx`):** Reemplazado el reintento fijo cada 4 s por backoff exponencial con jitter (`3s → 6s → 12s → 24s → máx 30s`), pausa automática sin internet (reconexión inmediata al evento `online`) y pausa tras 60 s en pestaña oculta (`visibilitychange`) con reconexión instantánea al volver, reduciendo batería y conexiones abiertas en el servidor.
- **Compilación TypeScript más rápida (`apps/web/tsconfig.json`, `apps/api/tsconfig.json`, `.gitignore`):** Acotado `include` de `apps/web` a `src/**/*.ts(x)` excluyendo `public`, `.next/standalone` y `.next/static`; activado `incremental: true` y desactivado `declaration` en `apps/api`; agregado `*.tsbuildinfo` a `.gitignore`.
- **Archivos:** `apps/web/next.config.mjs`, `Dockerfile.web`, `apps/web/src/components/layout/DashboardShell.tsx`, `apps/web/src/lib/api.ts`, `apps/web/src/context/RealtimeContext.tsx`, `apps/api/src/middleware/compression.ts`, `apps/api/src/index.ts`, `apps/web/public/sw.js`, `apps/web/tsconfig.json`, `apps/api/tsconfig.json`, `.gitignore`, `CHANGELOG.md`.

### `feat(pwa)` (15:02) — Soporte WebApp (PWA) completo para `Prisma POS` con logo, íconos maskable, instalación y pantalla sin conexión
- **Set completo de íconos y favicons (`public/icons/`, `apple-touch-icon.png`):** Generados todos los tamaños estándar (`72`, `96`, `128`, `144`, `152`, `192`, `384`, `512` px) sobre el fondo oscuro de marca `#090d16`, versiones `maskable` dedicadas (`192` y `512` px) con zona segura del 64% para Android Adaptive Icons sin recortar el logo, `apple-touch-icon.png` (180 px) y favicons transparentes (`16` y `32` px).
- **Manifest completo y soporte standalone (`manifest.ts`, `layout.tsx`, `globals.css`, `middleware.ts`):** Renombrado a `Prisma POS` (`Prisma POS — Sistema Modular`), unificados `theme_color` y `background_color` a `#090d16`, agregados `shortcuts` (Punto de Venta, Pedidos, Control de Caja, Inventario) y `screenshots` para diálogo de instalación enriquecido, `viewportFit: 'cover'` + `safe-area-inset` en `@media (display-mode: standalone)` y acceso público permanente a `/offline` y `/screenshots` en `middleware.ts`.
- **Service Worker limpio y pantalla `/offline` (`sw.ts`, `next.config.mjs`, `offline/page.tsx`):** Eliminados listeners duplicados en `sw.ts`, configurado Serwist con `NetworkOnly` estricto para rutas `/api/` (seguridad multi-tenant), precaching explícito de `/offline` con fallback de navegación, recarga automática al recuperar internet y aviso claro recomendando operar con un solo equipo cuando hay cortes de red.
- **Experiencia de instalación y actualizaciones (`PwaContext.tsx`, `PwaInstallButton.tsx`, `OfflineBanner.tsx`, `providers.tsx`, `Sidebar.tsx`, `DashboardShell.tsx`, `login/page.tsx`, `ConnectivityIndicator.tsx`):** Botón **"Instalar Prisma POS"** en Sidebar y Login (prompt nativo `beforeinstallprompt` en Android/Chrome/Edge + modal guiado de 3 pasos para iPhone/iPad en Safari), toast controlado para aplicar nuevas versiones del Service Worker sin interrumpir cobros en curso y barra `OfflineBanner` dentro del panel con la recomendación de equipo único ante cortes de conexión.
- **Archivos:** `apps/web/public/icons/*`, `apps/web/public/apple-touch-icon.png`, `apps/web/src/app/manifest.ts`, `apps/web/src/app/layout.tsx`, `apps/web/src/app/globals.css`, `apps/web/src/middleware.ts`, `apps/web/src/sw.ts`, `apps/web/next.config.mjs`, `apps/web/src/app/offline/page.tsx`, `apps/web/src/context/PwaContext.tsx`, `apps/web/src/components/pwa/PwaInstallButton.tsx`, `apps/web/src/components/pwa/OfflineBanner.tsx`, `apps/web/src/components/providers.tsx`, `apps/web/src/components/layout/Sidebar.tsx`, `apps/web/src/components/layout/DashboardShell.tsx`, `apps/web/src/components/layout/ConnectivityIndicator.tsx`, `apps/web/src/app/login/page.tsx`, `CHANGELOG.md`.

---

## 2026-12-19

### `feat(perf)` (01:55) — Modo Rendimiento / PC Antigua (Windows 7, Chrome 109, poca RAM) con auto-detección y control por equipo
- **Motor de detección y CSS liviano (`perf-mode.ts`, `globals.css`, `apps/web/package.json`):** Detecta automáticamente Windows 7/8, Chrome ≤ 109, Firefox ≤ 115 ESR, ≤ 4 GB de RAM o ≤ 2 núcleos de CPU y activa `html.low-perf` (desactiva `backdrop-filter: blur`, sombras pesadas, animaciones y transiciones). Agregado `browserslist` (`chrome >= 109`, `firefox >= 115`) para asegurar compatibilidad de compilación en navegadores legacy.
- **Reducción de RAM en Keep-Alive (`DashboardShell.tsx`):** En Modo Rendimiento limita el pool Keep-Alive a máximo **2 módulos en memoria** (actual + anterior) y omite el pre-montado y warm-up agresivo en segundo plano.
- **Control por dispositivo (`HardwareOperationsCard.tsx`):** Agregada la tarjeta **Modo Rendimiento / PC Antigua (este equipo)** en *Configuración → Hardware e Impresión* (`Automático` / `Activado` / `Normal`, persistido en `localStorage` de cada PC).
- **Archivos:** `apps/web/src/lib/perf-mode.ts`, `apps/web/src/app/globals.css`, `apps/web/package.json`, `apps/web/src/components/layout/DashboardShell.tsx`, `apps/web/src/components/settings/HardwareOperationsCard.tsx`, `CHANGELOG.md`.

### `feat(ui)` (01:50) — Animación marquee automática para textos largos en listas desplegables (`CustomSelect`)
- **Texto deslizante solo cuando desborda (`CustomSelect.tsx`, `globals.css`):** Agregado `ScrollingLabel` con animación CSS suave ida y vuelta (`sm-marquee-bounce`) que se activa automáticamente únicamente cuando una opción o valor seleccionado supera el ancho del selector, permitiendo leer el texto completo sin cortar palabras.
- **Archivos:** `apps/web/src/components/ui/CustomSelect.tsx`, `apps/web/src/app/globals.css`, `CHANGELOG.md`.

### `feat(hr/attendance)` (01:45) — Reloj Fichador por PIN en barra superior, fichaje manual y claridad en Comisión y Propinas
- **API de fichaje por PIN y carga manual (`hr.routes.ts`):** Agregados `POST /api/hr/attendance/pin-punch` (verifica el PIN de 4 dígitos con `bcryptjs` y registra Entrada o Salida automática con cálculo de horas normales y extras, accesible desde mostrador sin permiso Admin) y `POST /api/hr/attendance/manual` (para cargar o corregir turnos olvidados con fecha/hora exacta).
- **Reloj Fichador global (`PinClockModal.tsx`, `Topbar.tsx`):** Agregado botón compacto **Fichar** en la barra superior (al lado de *Cambiar cajero*) que abre el modal táctil/teclado de PIN con selector rápido de descanso (`Sin desc.`, `30`, `45`, `60 min`) y confirmación instantánea.
- **Asistencia mejorada y extras claros (`HrPayrollPanel.tsx`, `employees/page.tsx`):** En *Asistencia y Fichajes* se muestra tiempo en turno en vivo (`En turno hace Xh Ym`), acumulado de horas, acceso al Reloj Fichador y formulario de carga manual; en el modal de empleado se reemplazaron los campos sueltos por el bloque explicado **Extras variables (opcional)** con *Comisión sobre ventas (%)* y *Participación en propinas* (solo en Gastronomía, con selector humano `No participa` / `Media parte` / `Parte completa` / `Parte y media`).
- **Archivos:** `apps/api/src/routes/hr.routes.ts`, `apps/web/src/components/hr/PinClockModal.tsx`, `apps/web/src/components/layout/Topbar.tsx`, `apps/web/src/components/hr/HrPayrollPanel.tsx`, `apps/web/src/app/(dashboard)/employees/page.tsx`, `CHANGELOG.md`.

### `feat(billing/fiscal)` (01:35) — Administración Fiscal e Impuestos en Facturación (Posición IVA, IIBB, Monotributo, Tasas y Libro IVA)
- **Modelo y migración (`schema.prisma`, `20261219013000_tenant_fiscal_config/migration.sql`):** Agregados campos fiscales en `Tenant` (`taxCondition`, `defaultIvaRate`, `iibbRate`, `monotributoCategory`, `monotributoAnnualCap`, `monotributoMonthlyFee`, `customBusinessTaxes`) mediante migración segura `ADD COLUMN IF NOT EXISTS`.
- **API Fiscal (`billing.routes.ts`):** Agregados `GET /api/billing/fiscal-config`, `PUT /api/billing/fiscal-config` y `GET /api/billing/fiscal-summary?from=&to=` con desglose automático de Neto Gravado e IVA Débito por alícuota (`21%`, `10,5%`, `27%`, `0%`) sobre precios finales (IVA incluido), IVA Crédito Fiscal estimado sobre compras, Posición Neta de IVA (A pagar / Saldo a favor), Ingresos Brutos (IIBB), tasas locales personalizadas, monitor de facturación acumulada 12 meses para Monotributistas y detalle para Libro IVA Ventas/Compras.
- **UI Unificada en `/billing` (`billing/page.tsx`, `FiscalPositionPanel.tsx`):** Reorganizada Facturación en 3 pestañas limpias (**Comprobantes y ARCA**, **Posición Fiscal e Impuestos** y **Configuración Fiscal**) con exportación directa a Excel (`.xlsx`) de **Libro IVA Ventas** y **Libro IVA Compras**.
- **Archivos:** `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20261219013000_tenant_fiscal_config/migration.sql`, `apps/api/src/routes/billing.routes.ts`, `apps/web/src/components/billing/FiscalPositionPanel.tsx`, `apps/web/src/app/(dashboard)/billing/page.tsx`, `CHANGELOG.md`.

### `feat(hr/employees)` (01:20) — Unificación de Empleados, Salarios y Aportes (Generales, Exento o Particulares) con simulador en vivo
- **Modelo y migración (`schema.prisma`, `20261219011500_employee_tax_regime/migration.sql`):** Agregados `taxRegime` (`GENERAL` | `EXEMPT` | `CUSTOM`) y `customTaxRules` (`JSONB`) en `EmployeeProfile` (migración idempotente `ADD COLUMN IF NOT EXISTS`).
- **API de liquidación (`hr.routes.ts`):** `PUT /api/hr/profiles/:userId` persiste régimen y reglas particulares por empleado, y `POST /api/hr/payroll/calculate` aplica automáticamente reglas generales, exención (`0%`) o reglas particulares según la configuración de cada empleado.
- **Pantalla unificada `/employees` (`employees/page.tsx`, `HrPayrollPanel.tsx`):** Eliminado el bloque separado inferior; todo vive ahora en 3 pestañas limpias arriba (**Equipo y Sueldos**, **Asistencia y Fichajes**, **Liquidación y Aportes**). La tabla muestra rol, condición laboral, salario y régimen de aportes en un vistazo, y el modal unificado **Crear/Editar Empleado** integra credenciales, permisos RBAC, condición laboral, sueldo, aportes generales/exento/particulares y **simulador en vivo** (*Bruto → Retenciones → Neto en mano → Costo empresa*). Las reglas generales quedan ordenadas en un panel colapsable dentro de *Liquidación y Aportes*.
- **Archivos:** `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20261219011500_employee_tax_regime/migration.sql`, `apps/api/src/routes/hr.routes.ts`, `apps/web/src/app/(dashboard)/employees/page.tsx`, `apps/web/src/components/hr/HrPayrollPanel.tsx`, `CHANGELOG.md`.

### `fix(mobile/carta/sidebar)` (00:45) — Carta Digital QR mobile-first (solo modo lista compacto) y fix del Sidebar superpuesto en mobile
- **Fix del Sidebar mobile (`Sidebar.tsx`):** Eliminado el conflicto Tailwind `relative` vs `fixed` en el `<aside>` que hacía que al abrir el menú lateral en mobile empujara el Topbar y dejara el botón hamburguesa montado sobre los íconos superiores; agregado botón `×` de cierre dentro del Sidebar en mobile.
- **Carta Digital QR limpia en mobile (`carta/page.tsx`):** En pantallas `< sm` se ocultan los controles de escritorio (selector de orden y toggle Tarjetas/Lista), los 3 tabs quedan en 1 sola fila compacta, `Importar` y `Precios (%)` en 2 columnas juntas y los platos se muestran **siempre en modo lista compacto** (sin tarjetas ni scroll horizontal).
- **Archivos:** `apps/web/src/components/layout/Sidebar.tsx`, `apps/web/src/app/(dashboard)/carta/page.tsx`, `CHANGELOG.md`.

### `style(currency)` (00:38) — Fix visual de label Precio + selector de moneda y remoción de banner de referencia en Carta Pública
- **Alineación en 1 línea (`carta/page.tsx`, `inventory/page.tsx`):** Simplificado el label a `Precio *` / `Precio / kg *` con `whitespace-nowrap` para evitar el quiebre en 3 líneas junto al selector `ARS | USD | EUR`.
- **Carta Pública más limpia (`carta/[slug]/page.tsx`):** Eliminado el cartel de referencia de cotización debajo de la barra de búsqueda al cambiar de moneda.
- **Archivos:** `apps/web/src/app/(dashboard)/carta/page.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/app/carta/[slug]/page.tsx`, `CHANGELOG.md`.

### `fix(currency)` (00:35) — Cron horario automático, Euro Blue Venta y fix al presionar "Actualizar cotización ahora"
- **Euro Blue Venta (`currency-rates.ts`):** En modos `BLUE_VENTA` y `MEP_VENTA`, el Euro ahora toma **Euro Blue Venta** desde `api.bluelytics.com.ar/v2/latest` (`blue_euro.value_sell`) con fallback por paridad real `(eurOficial / usdOficial) * usdBlue`, en lugar del Euro Oficial.
- **Sincronización automática cada 1 hora (`currency-rates.ts`, `index.ts`):** Agregado `runHourlyCurrencySync()` (corre a los 20s del arranque y cada 60 min) para actualizar USD/EUR y recalcular precios en ARS automáticamente sin intervención manual.
- **Fix de estado al sincronizar (`HardwareOperationsCard.tsx`):** Al tocar *"Actualizar cotización ahora"* se persisten primero los switches/selecciones actuales (`multiCurrencyEnabled`, `usdRateMode`, `currencyRoundTo`, `publicCurrencySwitcher`) antes de refrescar la sesión, evitando que se desmarque el checkbox.
- **Archivos:** `apps/api/src/lib/currency-rates.ts`, `apps/api/src/index.ts`, `apps/web/src/components/settings/HardwareOperationsCard.tsx`, `CHANGELOG.md`.

### `feat(currency)` (00:25) — Precios en USD/EUR con cotización automática (Dólar Blue Venta) y selector ARS/USD/EUR en Carta Pública
- **Base de datos y migración (`schema.prisma`, `20261219002000_multi_currency_pricing/migration.sql`):** Agregados campos opt-in en `Tenant` (`multiCurrencyEnabled`, `usdRateMode`, `usdRateValue`, `eurRateValue`, `currencyRoundTo`, `currencyRateUpdatedAt`, `publicCurrencySwitcher`) y en `Product` (`currency`, `foreignPrice`) mediante migración idempotente (`ADD COLUMN IF NOT EXISTS`).
- **Servicio de cotizaciones (`currency-rates.ts`, `auth.routes.ts`, `products.routes.ts`, `menu.routes.ts`):** Consulta automática a `dolarapi.com` (Dólar Blue Venta por defecto, Oficial Venta, MEP o Manual + Euro) con caché en RAM de 30 min, respaldo en DB y recálculo automático de todos los productos en moneda extranjera (`POST /api/auth/tenant/sync-currency`). POS, Caja, Facturación y Reportes siguen operando en ARS sin fricción.
- **Configuración, Inventario, Carta QR e Importador Excel (`HardwareOperationsCard.tsx`, `AuthContext.tsx`, `inventory/page.tsx`, `carta/page.tsx`, `smart-excel-import.ts`, `SmartExcelImportModal.tsx`):** Bloque configurable en *Funciones del POS y Carta* (fuente de cotización, redondeo en ARS, botón actualizar ahora y switch para Carta Pública); selector `ARS | USD | EUR` con preview en pesos al crear/editar; importación automática de filas `USD`/`EUR` desde Excel cuando la función está activa.
- **Selector de moneda para turistas en Carta Pública (`carta/[slug]/page.tsx`):** Botonera `ARS | USD | EUR` en la barra superior de `/carta/[slug]` (persistida en `localStorage`) que convierte en vivo todos los precios de la carta, promos, modificadores y carrito con leyenda de cotización de referencia.
- **Archivos:** `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20261219002000_multi_currency_pricing/migration.sql`, `apps/api/src/lib/currency-rates.ts`, `apps/api/src/routes/auth.routes.ts`, `apps/api/src/routes/products.routes.ts`, `apps/api/src/routes/menu.routes.ts`, `apps/web/src/context/AuthContext.tsx`, `apps/web/src/components/settings/HardwareOperationsCard.tsx`, `apps/web/src/lib/smart-excel-import.ts`, `apps/web/src/components/products/SmartExcelImportModal.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/app/(dashboard)/carta/page.tsx`, `apps/web/src/app/carta/[slug]/page.tsx`, `CHANGELOG.md`.

---

## 2026-12-18

### `fix(import)` (00:05) — Hardening del motor heurístico de importación Excel ante planillas complejas/caóticas
- **Detección de encabezados por puntaje (`smart-excel-import.ts`):** Reemplazado el primer match simple por `scoreHeaderRow()` sobre las primeras 15 filas (penalizando filas `NOTA:` y párrafos largos > 55 chars), eliminando falsos positivos y omitiendo columnas 100% vacías.
- **Parser estricto de precios y stock (`smart-excel-import.ts`):** `parseSmartNumber()` ahora evita parsear texto descriptivo como precio (`Pava 1.7L`, `Licuadora 600W`), soporta `$ 68.500,00`, `USD 35.90` (con aviso), `42.300 c/IVA`, `2x1 $22.000`, `15 unid.`, `aprox 10`, `Sin stock`/`S/D`, rechaza precios negativos (`-1500`) y normaliza stock negativo (`-3 → 0`) con advertencia.
- **Normalización y deduplicación (`smart-excel-import.ts`, `SmartExcelImportModal.tsx`):** Preserva ceros a la izquierda en SKU (`00101`), unifica categorías case-insensitive (`Hogar`/`hogar`/`HOGAR`), hereda el rubro de filas separadoras (`>>> RUBRO: ... <<<`) cuando la categoría viene vacía, limpia saltos de línea `\n`, omite filas `TOTAL FILAS:` / `FIN DE LISTA` y detecta filas o SKUs duplicados desmarcando copias exactas.
- **Archivos:** `apps/web/src/lib/smart-excel-import.ts`, `apps/web/src/components/products/SmartExcelImportModal.tsx`, `CHANGELOG.md`.

### `style(import)` (23:55) — Limpieza de ícono decorativo en modal de Importación Excel
- **Modal de Importación (`SmartExcelImportModal.tsx`):** Quitados los íconos decorativos `Sparkles` del aviso informativo y encabezados internos para dejar solo texto limpio y sobrio.
- **Archivos:** `apps/web/src/components/products/SmartExcelImportModal.tsx`, `CHANGELOG.md`.

### `feat(carta/theme)` (23:25) — Colores personalizados del comercio reflejados automáticamente en Carta Pública (con contraste Claro/Oscuro)
- **API pública (`menu.routes.ts`):** `GET /api/menu/public/:slug` ahora devuelve `themeAccentColor` del comercio.
- **Variables CSS aisladas (`theme-accent.ts`, `carta/[slug]/page.tsx`):** Agregada la función pura `computeThemeAccentCssVars(hex, isLight)` que aplica `--color-gold`, `--color-gold-light` y `--color-gold-dark` (con ajuste automático de contraste WCAG AA+ en Modo Claro) directamente sobre el contenedor raíz de Carta Pública sin tocar `:root`, reflejando en botones, precios, filtros y carrito el color elegido en *Configuración → Colores del sistema*.
- **Archivos:** `apps/api/src/routes/menu.routes.ts`, `apps/web/src/lib/theme-accent.ts`, `apps/web/src/app/carta/[slug]/page.tsx`, `CHANGELOG.md`.

### `feat(import/carta/pos)` (23:20) — Vista Lista en Carta QR, Importador Inteligente de Excel/CSV (Carta + Inventario) y teclado numérico unificado junto a Vuelto/Descuento en POS
- **Vista Lista en Carta Digital QR (`carta/page.tsx`):** Agregado selector `[ Tarjetas | Lista ]` (persistido en `localStorage.carta_view_mode`) con tabla compacta de platos (foto, categorías/etiquetas, precio con unidad de exhibición, disponibilidad/stock y acciones rápidas).
- **Motor heurístico + Modal de Importación Excel/CSV (`smart-excel-import.ts`, `SmartExcelImportModal.tsx`):** Detecta automáticamente encabezados en cualquier fila, mapea columnas por sinónimos y contenido (precios argentinos `$ 12.500,50`, categorías repetidas, SKUs, descripciones, stock), reconoce filas separadoras de categoría e incluso listas en 1 sola columna (`"Milanesa $13.800"`), con vista previa editable, mapeo manual con `CustomSelect` y plantilla `.xlsx` descargable.
- **Endpoints de importación (`menu.routes.ts`, `products.routes.ts`, `carta/page.tsx`, `inventory/page.tsx`):** Nuevo `POST /api/menu/items/import` para Carta Digital QR y mejora de `POST /api/products/import` (soporta costo/precio `$0` para insumos de Gastronomía y fuerza `isInternalSupply: true` en perfil `GASTRONOMY`). Botón **Importar** disponible en ambos módulos.
- **Teclado numérico unificado en POS (`pos/page.tsx`):** Eliminados los botones redundantes de calculadora dentro del panel superior y colocado un único botón de teclado numérico (`VirtualKeyboard` arrastrable) justo al lado de **Vuelto / Descuento**, que apunta por defecto a **Recibido ($)** en Efectivo (o a Descuento si ese campo estaba enfocado).
- **Archivos:** `apps/web/src/lib/smart-excel-import.ts`, `apps/web/src/components/products/SmartExcelImportModal.tsx`, `apps/api/src/routes/menu.routes.ts`, `apps/api/src/routes/products.routes.ts`, `apps/web/src/app/(dashboard)/carta/page.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/app/(dashboard)/pos/page.tsx`, `CHANGELOG.md`.

### `feat(pos/keyboard)` (21:50) — Atajo numérico directo a Efectivo/Vuelto en POS y navegación fluida con `Tab`
- **Cálculo instantáneo de vuelto por teclado (`pos/page.tsx`):** Con productos en el carrito y medio de pago en **Efectivo**, presionar cualquier dígito (`0`–`9`, tanto del teclado numérico `Numpad` como de la fila superior `Digit`) fuera de otro input abre automáticamente el campo **Recibido ($)**, lo enfoca y carga el dígito para calcular el vuelto en vivo sin cambiar accidentalmente de medio de pago.
- **Confirmación controlada y atajos rápidos (`pos/page.tsx`):** Presionar `Enter` dentro de **Recibido ($)** no cobra automáticamente, sino que mueve el foco al botón **Cobrar** para confirmar con total seguridad; `Escape` limpia el campo y `/` enfoca el buscador de productos.
- **Navegación fluida con `Tab` (`pos/page.tsx`, `globals.css`):** Botones auxiliares secundarios (íconos de teclado virtual y limpiar `×`) excluidos del orden de tabulación (`tabIndex={-1}`) y anillo `:focus-visible` reforzado (`0.85`) incluyendo enlaces y tarjetas `[role="button"]`.
- **Archivos:** `apps/web/src/app/(dashboard)/pos/page.tsx`, `apps/web/src/app/globals.css`, `CHANGELOG.md`.

### `feat(pos/notifications/settings)` (19:35) — Descuentos en 1 click en POS, renovación integral de Notificaciones y limpieza de duplicado en Hardware
- **Descuentos y promos en 1 click en el POS (`pos/page.tsx`):** Agregada barra siempre visible sobre el Total cuando hay ítems en el carrito con chips de 1 toque para las promociones activas (`handlePromosChange`), porcentajes rápidos (`-5%`, `-10%`, `-15%`, `-20%`), botón `$ otro` con foco automático en el campo manual y botón `×` de limpieza rápida (también corregido el doble conteo visual `discountAmount + promosDiscountTotal` en el badge del Total).
- **Renovación moderna de Notificaciones (`notifications.routes.ts`, `notificaciones/page.tsx`):** Reemplazados los `<select>` nativos por `CustomSelect` con búsqueda/badges, sumados 9 eventos modernos (stock bajo, insumo de receta agotado, nuevo pedido Carta QR, lotes por vencer, abono/cuota vencida, caja sin cerrar, diferencia en arqueo, apertura manual de cajón ESC/POS y resumen diario), campo WhatsApp destino, switch Activar/Pausar (`PATCH /notifications/rules/:id`), botón Probar envío y panel **Alertas en vivo** conectado a Inventario, Vencimientos, Pedidos y Caja.
- **Sin duplicado en Configuración (`HardwareOperationsCard.tsx`):** `Venta por peso fraccionado (kg/gr) y Balanzas` queda exclusivamente en **Funciones del POS y Carta**, limpiando el duplicado de **Hardware e Impresión** (*Periféricos de Mostrador: Cajón y Visor Cliente*).
- **Archivos:** `apps/web/src/components/settings/HardwareOperationsCard.tsx`, `apps/web/src/app/(dashboard)/pos/page.tsx`, `apps/api/src/routes/notifications.routes.ts`, `apps/web/src/app/(dashboard)/notificaciones/page.tsx`, `CHANGELOG.md`.

### `feat(carta/weight)` (18:45) — Exhibición configurable de precio por fracción/unidad en Carta (ej: cargar en kg y mostrar por 100g)
- **Modelo y migración (`schema.prisma`, `20261218184000_product_price_display_unit/migration.sql`):** Agregados campos opcionales `priceDisplayQty` (`DECIMAL(10,3)`) y `priceDisplayUnit` (`TEXT`) en `Product` (migración idempotente `ADD COLUMN IF NOT EXISTS`). El precio base en `kg`/`lt`/`m` sigue siendo la única fuente de verdad para balanzas, stock, recetas y aumentos masivos por porcentaje.
- **API (`menu.routes.ts`, `products.routes.ts`):** Validación y persistencia de `priceDisplayQty` y `priceDisplayUnit` en creación/edición de platos y productos, y exposición en `GET /api/menu/public/:slug` y `GET /api/menu/items`.
- **Motor de conversión (`apps/web/src/lib/weight-display.ts`):** Conversión automática dentro de cada familia (`g↔kg`, `ml↔lt`, `cm↔m`), cálculo exacto del precio exhibido y generación de botones rápidos de peso en Carta Pública (múltiplos de la fracción configurada).
- **UI Admin y Carta Pública (`carta/page.tsx`, `inventory/page.tsx`, `carta/[slug]/page.tsx`):** En el bloque *Venta por peso / fracción* ahora hay campo numérico + selector de unidad compatible (*"Mostrar precio en Carta por"*) con **vista previa calculada en vivo**; en Carta Pública las tarjetas y el modal muestran el precio convertido (ej: `\$2.800 / 100g`) con referencia sutil al precio base (`\$28.000 / kg`).
- **Archivos:** `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20261218184000_product_price_display_unit/migration.sql`, `apps/api/src/routes/menu.routes.ts`, `apps/api/src/routes/products.routes.ts`, `apps/web/src/lib/weight-display.ts`, `apps/web/src/app/(dashboard)/carta/page.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/app/carta/[slug]/page.tsx`, `CHANGELOG.md`.

### `style(login)` (15:46) — Accesos directos a demos en Login alineados a los 3 tipos de negocio
- **Login (`apps/web/src/app/login/page.tsx`):** Eliminado el acceso a la demo *Híbrido* y ajustada la grilla a 3 columnas (`sm:grid-cols-3`) con los 3 rubros vigentes: **Restaurante** (`Carta QR + Mesas`), **Comercio** (`Stock + POS`) y **Servicios** (`Turnos + Abonos`).
- **Archivos:** `apps/web/src/app/login/page.tsx`, `CHANGELOG.md`.

### `feat(profiles/gastro)` (15:45) — Separación estricta Gastronomía (Carta QR vs Insumos) y simplificación a 3 tipos de negocio
- **Carta Pública exclusiva de Carta QR en Gastronomía (`menu.routes.ts`):** En `GET /api/menu/public/:slug` y `POST /api/menu/public/:slug/orders`, los negocios con perfil `GASTRONOMY` muestran y aceptan pedidos únicamente de ítems `scope: 'MENU'` (nunca mezclan artículos de Inventario).
- **Inventario 100% Insumos en Gastronomía (`products.routes.ts`, `inventory/page.tsx`, `auth.routes.ts`):** Desaparece "Productos de Venta" (pestañas, columna Tipo, toggle Venta/Insumo y checkbox "Publicar en Carta Digital QR") cuando el perfil es `GASTRONOMY`; el backend y la UI fuerzan `isInternalSupply: true` y muestran la columna `Costo` para Compras y Recetas/Escandallos. Seed de `Bistró Demo` actualizado con bebidas en `MENU` e insumos internos reales en `INVENTORY`.
- **3 tipos de negocio claros en Configuración y Asistente Inicial (`settings/page.tsx`, `BusinessSetupWizard.tsx`, `business-profiles.ts`):** Eliminado "Personalizado/Híbrido" y la grilla de 9 presets; ahora tanto Configuración (*Rubro y Perfil Operativo*) como el Asistente Inicial presentan 3 perfiles directos: **Restaurante / Gastronómico**, **Comercio / Retail** y **Servicios**.
- **Archivos:** `apps/api/src/routes/menu.routes.ts`, `apps/api/src/routes/products.routes.ts`, `apps/api/src/routes/auth.routes.ts`, `apps/api/src/lib/business-profiles.ts`, `apps/web/src/lib/business-profiles.ts`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/app/(dashboard)/settings/page.tsx`, `apps/web/src/components/onboarding/BusinessSetupWizard.tsx`, `CHANGELOG.md`.

### `style(settings)` (15:25) — Grilla uniforme simple en Configuración con tarjetas identificadas por color
- **Hub limpio en 4 columnas (`settings/page.tsx`):** Restaurada la grilla uniforme de tarjetas cuadradas sin encabezados intermedios (entra cómoda en 1 viewport), manteniendo el color distintivo por categoría (índigo Operación/POS, esmeralda Hardware/Equipos, ámbar Negocio/Apariencia, violeta Plan/Integraciones) y la separación **Hardware e Impresión** vs **Funciones del POS y Carta**.
- **Archivos:** `apps/web/src/app/(dashboard)/settings/page.tsx`, `CHANGELOG.md`.

### `style(settings)` (15:19) — Hub de Configuración compacto en 3 filas balanceadas (cabe en 1 viewport sin scroll)
- **Layout sin scroll en desktop (`settings/page.tsx`):** Reordenados los 4 grupos en 3 filas aprovechando el 100% del ancho: Fila 1 **Operación del POS y Catálogo** (4 cols), Fila 2 **Hardware e Impresión** + **Plan e Integraciones** lado a lado (`lg:grid-cols-2`), y Fila 3 **Tu Negocio y Apariencia** (3 cols al 100% del ancho), con paddings compactos (`p-3.5`).
- **Archivos:** `apps/web/src/app/(dashboard)/settings/page.tsx`, `CHANGELOG.md`.

### `feat(settings/ux)` (15:01) — Reorganización visual de Configuración en 4 bloques y separación limpia de "Hardware e Impresión" vs "Funciones del POS y Carta"
- **Separación Hardware vs POS (`HardwareOperationsCard.tsx`, `settings/page.tsx`):** Agregado `mode="hardware" | "pos"` para separar lo físico (*Impresoras/Tickets*, *Cajón ESC/POS*, *Pantalla Cliente* y *Balanza*) dentro de **Hardware e Impresión**, de la lógica de venta (*Venta por peso*, *Modificadores*, *Recetas/Escandallos*, *Sectores de comanda* y *Cobro QR/Point*) dentro de **Funciones del POS y Carta**.
- **Jerarquía visual en 4 grupos con color por categoría (`settings/page.tsx`):** Reemplazada la grilla plana uniforme por 4 secciones claramente diferenciadas con encabezados, subtítulos y acentos semánticos: **1. Operación del POS y Catálogo** (índigo), **2. Hardware e Impresión** (esmeralda), **3. Tu Negocio y Apariencia** (ámbar) y **4. Plan e Integraciones** (violeta).
- **Archivos:** `apps/web/src/components/settings/HardwareOperationsCard.tsx`, `apps/web/src/app/(dashboard)/settings/page.tsx`, `CHANGELOG.md`.

### `style(settings)` (14:56) — Aprovechamiento completo del viewport en todos los apartados de Configuración
- **Contenedor full-width (`settings/page.tsx`):** Eliminado `max-w-5xl` al abrir cualquier sección de Configuración para ocupar el 100% del ancho disponible en pantallas desktop/widescreen.
- **Grillas horizontales responsivas (`BusinessHoursCard.tsx`, `ThemeColorsCard.tsx`, `HardwareOperationsCard.tsx`):** En *Horarios, Caja y Carta Pública* los 3 switches pasan a 3 columnas (`xl:grid-cols-3`) y los 7 días a 2 columnas (`xl:grid-cols-2`); en *Colores* el selector y la muestra en vivo quedan lado a lado (`lg:grid-cols-2`); y en *Hardware y Funciones POS* las tarjetas se distribuyen en 2 columnas (`xl:grid-cols-2`).
- **Archivos:** `apps/web/src/app/(dashboard)/settings/page.tsx`, `apps/web/src/components/settings/BusinessHoursCard.tsx`, `apps/web/src/components/settings/ThemeColorsCard.tsx`, `apps/web/src/components/settings/HardwareOperationsCard.tsx`, `CHANGELOG.md`.

### `feat(recipes/settings)` (13:04) — Tarjeta dedicada "Hardware y Funciones POS" en Configuración, auto-activación de Inventario con Recetas y circuito completo Compras → Costo → Escandallos
- **Tarjeta propia en Configuración (`settings/page.tsx`):** Separada la tarjeta **"Hardware y Funciones POS"** en la grilla principal de Configuración (con badge contador de funciones activas), dejando *"Impresión y Tickets"* limpio y enfocado únicamente en impresoras y PDFs.
- **Auto-habilitación de Inventario con Recetas (`auth.routes.ts`, `HardwareOperationsCard.tsx`):** Al activar `recipesEnabled`, se quita automáticamente `'mod:inventory'` de `disabledModules` (si estaba oculto) para que el negocio siempre tenga disponible Inventario/Insumos.
- **Escandallos dinámicos desde la creación del plato + conversión de unidades (`RecipeModifiersEditor.tsx`, `carta/page.tsx`):** Ahora se pueden agregar insumos al crear un plato nuevo (sin tener que guardar primero), con selector inteligente `g`/`kg`, `ml`/`lt` o unidades según el insumo, costo en vivo por línea, margen total en \$ y % y alerta si el precio queda por debajo del costo.
- **Campo Costo en Inventario + recálculo automático desde Compras (`inventory/page.tsx`, `recipe-stock.ts`, `purchases.routes.ts`, `products.routes.ts`):** Agregado `Costo ($ / unidad o kg)` en el formulario de Inventario y recálculo automático `recalculateRecipeCostsForIngredientsTx` del `costPrice` de todos los platos afectados cada vez que cambia el costo de un insumo en Compras o Inventario.
- **Archivos:** `apps/api/src/lib/recipe-stock.ts`, `apps/api/src/routes/auth.routes.ts`, `apps/api/src/routes/purchases.routes.ts`, `apps/api/src/routes/products.routes.ts`, `apps/web/src/app/(dashboard)/settings/page.tsx`, `apps/web/src/components/settings/HardwareOperationsCard.tsx`, `apps/web/src/components/products/RecipeModifiersEditor.tsx`, `apps/web/src/app/(dashboard)/carta/page.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `CHANGELOG.md`.

### `fix(db)` (12:01) — Fix de nombre de tabla en migración `update_pro_plan_price_80k` (`platform_billing_config`) y auto-resolve en `Dockerfile.api`
- **Fix de migración SQL (`20261218145000_update_pro_plan_price_80k/migration.sql`):** Corregido el nombre de tabla `"platform_billing_configs"` → `"platform_billing_config"` (singular según `@@map("platform_billing_config")`) con chequeo defensivo `to_regclass(...)`.
- **Recuperación automática en Dokploy (`Dockerfile.api`):** Agregado `prisma migrate resolve --rolled-back 20261218145000_update_pro_plan_price_80k || true` antes de `prisma migrate deploy` para destrabar automáticamente el deploy si quedó marcada como fallida.
- **Verificación:** `npm run build --workspace=apps/api` y `next build` (58/58 rutas en `apps/web`) compilados con 0 errores.
- **Archivos:** `packages/database/prisma/migrations/20261218145000_update_pro_plan_price_80k/migration.sql`, `Dockerfile.api`, `CHANGELOG.md`.

### `feat(catalog/tags)` (11:54) — Etiquetas de advertencia protegidas con ícono propio, precio dinámico por unidad de peso y limpieza del Asistente Inicial
- **7 etiquetas protegidas no eliminables con ícono/color propio (`product-tags.ts`, `color-system.ts`, `ProductTagBadge.tsx`):** `Sin TACC` (`WheatOff`), `Vegano` (`Leaf`), `Vegetariano` (`Sprout`), `Sin Lactosa` (`MilkOff`), `Sin Azúcar` (`HeartPulse`), `Picante` (`Flame`) y `Con Alérgenos` (`AlertTriangle`) quedan fijas sin botón `×` (igual que la categoría `Promociones`) y se muestran con su indicador distintivo en Carta Digital QR, Carta Pública, POS e Inventario.
- **Precio dinámico por unidad de medida (`carta/page.tsx`, `inventory/page.tsx`):** Al tildar *"Venta por peso / fracción"*, el campo de precio actualiza automáticamente su etiqueta (`Precio ($ / kg) *`, `Precio ($ / g) *`, `Precio ($ / lt) *`, `Precio ($ / m) *`) y muestra el sufijo `/unidad` dentro del campo.
- **Limpieza del Asistente Inicial (`BusinessSetupWizard.tsx`):** Removido el bloque de configuración de etiquetas del paso Apariencia; las etiquetas ahora se gestionan directamente desde Crear/Editar plato o producto.
- **Archivos:** `apps/web/src/lib/product-tags.ts`, `apps/web/src/lib/color-system.ts`, `apps/web/src/components/ui/ProductTagBadge.tsx`, `apps/web/src/components/onboarding/BusinessSetupWizard.tsx`, `apps/web/src/app/(dashboard)/carta/page.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/app/(dashboard)/pos/page.tsx`, `apps/web/src/app/carta/[slug]/page.tsx`, `CHANGELOG.md`.

### `feat(plans/carta)` (11:48) — Gating por plan de funciones de Hardware/Recetas/QR, Plan Pro a \$80.000 sincronizado con SuperAdmin, Landing actualizado y selector Claro/Oscuro del cliente en Carta Pública
- **Gating por plan en backend y UI (`auth.routes.ts`, `payments.routes.ts`, `HardwareOperationsCard.tsx`, `BusinessSetupWizard.tsx`):**
  - *Menú QR:* venta por peso (`kg`/`g`/`lt`) en carta + selector Claro/Oscuro del cliente.
  - *Plan Inicial (Básico):* Cajón de dinero físico (ESC/POS) + Venta por peso y balanzas (`kg`/`g`/`lt`/`m`, EAN-13 y Web Serial).
  - *Plan Plus:* Pantalla Cliente (`/visor-cliente`), Modificadores con precio, Recetas/Escandallos y Sectores de comanda.
  - *Plan Pro:* Cobro con QR dinámico / Mercado Pago Point en mostrador.
- **Plan Pro a \$80.000/mes (\$64.000/mes anual) y sync en SuperAdmin (`plan-catalog.ts`, `pricing-config.ts`, `20261218145000_update_pro_plan_price_80k/migration.sql`):** Actualizados los defaults en API y Web + migración SQL idempotente que sincroniza `plans` y `platform_billing_configs.pricingJson` para que el SuperAdmin, el Landing y `/pricing` reflejen \$80.000 dinámicamente (manteniéndolo editable desde SuperAdmin).
- **Landing Page actualizado (`apps/web/src/app/page.tsx`, `apps/web/src/lib/plan-catalog.ts`):** Tarjetas de planes y catálogo de módulos actualizados con Cajón ESC/POS, Balanzas/Peso, Pantalla Cliente, Modificadores, Recetas/Escandallos y Cobro QR dinámico.
- **Selector Claro/Oscuro del cliente en Carta Pública (`carta/[slug]/page.tsx`, `carta/page.tsx`, `BusinessSetupWizard.tsx`):** Quitado el selector *"Tema de la Carta Pública"* del panel del comercio y del Asistente Inicial; ahora cada cliente elige Claro/Oscuro directo en la barra sticky de la Carta Pública (persistido en `localStorage.carta_public_theme`).
- **Archivos:** `apps/api/src/lib/plan-catalog.ts`, `apps/api/src/lib/pricing-config.ts`, `apps/api/src/routes/auth.routes.ts`, `apps/api/src/routes/payments.routes.ts`, `packages/database/prisma/migrations/20261218145000_update_pro_plan_price_80k/migration.sql`, `apps/web/src/lib/plan-catalog.ts`, `apps/web/src/app/page.tsx`, `apps/web/src/app/carta/[slug]/page.tsx`, `apps/web/src/app/(dashboard)/carta/page.tsx`, `apps/web/src/components/settings/HardwareOperationsCard.tsx`, `apps/web/src/components/onboarding/BusinessSetupWizard.tsx`, `CHANGELOG.md`.

### `feat(carta)` (11:33) — Venta por peso (`kg`/`g`/`lt`) y modificadores con precio en Carta Pública y gestor de Carta Digital QR
- **Gestor de Carta Digital QR (`carta/page.tsx`):** Agregado el bloque opt-in *"Venta por peso / fracción"* (`sellByWeight`, `unit`, `scalePlu`) en el modal de platos cuando el comercio tiene `weighingScaleEnabled`, y sufijo `/ kg` (o unidad) en las tarjetas.
- **Carta Pública (`carta/[slug]/page.tsx`):** Los productos por peso muestran `/ kg` en las tarjetas y, al abrir el plato, permiten elegir peso con botones rápidos (`100 g`, `250 g`, `500 g`, `1 kg`) o campo numérico libre con cálculo en vivo del precio. También se integró el selector de modificadores/adicionales con precio (`modifierGroups`).
- **Pedidos públicos (`menu.routes.ts`):** `POST /api/menu/public/:slug/orders` ahora acepta `weightQuantity` decimal y `selectedModifiers`, calculando el subtotal exacto y enviando el peso y los adicionales al monitor de Pedidos/KDS.
- **Archivos:** `apps/api/src/routes/menu.routes.ts`, `apps/web/src/app/(dashboard)/carta/page.tsx`, `apps/web/src/app/carta/[slug]/page.tsx`, `CHANGELOG.md`.

### `feat(hardware/recipes)` (11:27) — Suite opt-in de Hardware de Mostrador, Recetas/Escandallos, Modificadores, Balanzas, Visor Cliente, QR/Point y Asistente Inicial renovado
- **Base de datos y migración aditiva (`schema.prisma`, `20261218141500_hardware_recipes_modifiers/migration.sql`):** Agregados flags opt-in en `Tenant` (`cashDrawerEnabled`, `cashDrawerAutoOpen`, `customerDisplayEnabled`, `weighingScaleEnabled`, `modifiersEnabled`, `recipesEnabled`, `allowNegativeRecipeStock`, `kitchenSectorsConfig`, `mpPointEnabled`, `mpPosId`, `mpStoreId`), campos de peso/balanza y modificadores en `Product` (`sellByWeight`, `unit`, `scalePlu`, `modifierGroups`), `weightQuantity` y `selectedModifiers` en `SaleItem`, y la tabla `RecipeIngredient`.
- **Asistente Inicial con cuadro de bienvenida e implicancias (`BusinessSetupWizard.tsx`, `dashboard/page.tsx`, `HardwareOperationsCard.tsx`):** Al loguear por primera vez se muestra el cuadro de bienvenida (*"¡Bienvenido! Ahora te ayudaremos a configurar todo en tu negocio"*), un nuevo paso **Hardware y Operativa** con explicaciones claras de **"Qué implica en tu negocio"** por cada ajuste (incluyendo la política configurable de stock negativo en recetas), acceso rápido cerrable en Inicio con `initialStep` y tarjeta unificada de **Hardware y Operativa** en Configuración con botones de prueba en vivo.
- **Cajón de dinero ESC/POS + Pantalla Cliente (`/visor-cliente`) (`ticket-printer.ts`, `cash-register.routes.ts`, `customer-display.ts`, `visor-cliente/page.tsx`):** Pulso ESC/POS (`0x1B 0x70 0x00 0x19 0xFA`) por WebUSB con apertura automática en efectivo y log `OPEN_DRAWER` en `AuditLog`; segunda pantalla sincronizada en tiempo real por `BroadcastChannel` con detalle del ticket, total grande y QR de cobro.
- **Balanzas / Peso fraccionado, Modificadores, Recetas/Escandallos y QR dinámico/Point (`scale-parser.ts`, `recipe-stock.ts`, `RecipeModifiersEditor.tsx`, `PosAdvancedModals.tsx`, `pos/page.tsx`, `carta/page.tsx`, `inventory/page.tsx`, `products.routes.ts`, `menu.routes.ts`, `sales.routes.ts`, `payments.routes.ts`):** Modal de peso (`kg`/`gr` o `$` + Web Serial), lectura automática de etiquetas EAN-13 `20xxxxx`/`21xxxxx`, selector y editor de modificadores con precio, editor de recetas con cálculo de costo/margen y descuento atómico de insumos al vender, y cobro con QR dinámico / Point (con simulador sandbox).
- **Archivos:** `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20261218141500_hardware_recipes_modifiers/migration.sql`, `apps/api/src/lib/recipe-stock.ts`, `apps/api/src/routes/auth.routes.ts`, `apps/api/src/routes/cash-register.routes.ts`, `apps/api/src/routes/menu.routes.ts`, `apps/api/src/routes/payments.routes.ts`, `apps/api/src/routes/products.routes.ts`, `apps/api/src/routes/sales.routes.ts`, `apps/web/src/context/AuthContext.tsx`, `apps/web/src/lib/ticket-printer.ts`, `apps/web/src/lib/scale-parser.ts`, `apps/web/src/lib/customer-display.ts`, `apps/web/src/app/visor-cliente/page.tsx`, `apps/web/src/components/onboarding/BusinessSetupWizard.tsx`, `apps/web/src/components/settings/HardwareOperationsCard.tsx`, `apps/web/src/components/products/RecipeModifiersEditor.tsx`, `apps/web/src/components/pos/PosAdvancedModals.tsx`, `apps/web/src/app/(dashboard)/dashboard/page.tsx`, `apps/web/src/app/(dashboard)/settings/page.tsx`, `apps/web/src/app/(dashboard)/pos/page.tsx`, `apps/web/src/app/(dashboard)/carta/page.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `CHANGELOG.md`.

### `feat(perf/security)` (11:01) — Arranque instantáneo de módulos (preload + warm-up + `/dashboard` unificado) y hardening integral de seguridad
- **Unificación de `/dashboard` en `(dashboard)` (`(dashboard)/dashboard/page.tsx`):** Movido `app/dashboard/page.tsx` dentro del route group `(dashboard)` para compartir el mismo `DashboardShell` sin desmontar Sidebar, Topbar ni el pool Keep-Alive al navegar desde/hacia Inicio.
- **Pre-carga en idle, warm-up de API y preload al hover (`keep-alive-registry.ts`, `DashboardShell.tsx`, `Sidebar.tsx`):** Al iniciar sesión, se pre-descargan en `requestIdleCallback` los chunks JS de los módulos activos, se pre-calientan sus `GET` principales en la caché RAM de `api.ts` y se pre-montan silenciosamente hasta los 2 módulos operativos principales (`/pos`, `/carta` o `/pedidos`), sumando preload al `onMouseEnter`/`onFocus` en Sidebar e Inicio y fallback visual en `dynamic()`.
- **Sesión `HttpOnly` pura + hidratación optimista (`AuthContext.tsx`, `RealtimeContext.tsx`, `middleware.ts`, `api.ts`, `login/page.tsx`, `BankTransferModal.tsx`, `tenants.routes.ts`):** Eliminado el JWT de `localStorage`, `document.cookie` (`auth_token`) y query strings de SSE (`?token=`). La sesión viaja únicamente en la cookie `HttpOnly` `sm_session` (incluyendo `POST /tenants/signup`), con indicador booleano `sm_logged_in=1` para redirects del middleware y snapshot optimista en `sessionStorage` para evitar la pantalla `"Cargando sesión..."` al recargar.
- **Hardening de CORS, CSP y Rate Limiting (`apps/api/src/index.ts`, `next.config.mjs`, `auth.routes.ts`, `menu.routes.ts`):** CORS ahora es fail-closed en producción (combina `ALLOWED_ORIGIN` + `WEB_URL`), CSP elimina `'unsafe-eval'` y activa `upgrade-insecure-requests` en producción, y se agregaron rate limiters estrictos en `POST /auth/reset-password`, `/auth/change-password`, `/auth/profile/request-email-code`, `/auth/demo-login` y `POST /menu/public/:slug/orders` (15/15 min).
- **Archivos:** `apps/web/src/lib/keep-alive-registry.ts`, `apps/web/src/app/(dashboard)/dashboard/page.tsx`, `apps/web/src/components/layout/DashboardShell.tsx`, `apps/web/src/components/layout/Sidebar.tsx`, `apps/web/src/context/AuthContext.tsx`, `apps/web/src/context/RealtimeContext.tsx`, `apps/web/src/lib/api.ts`, `apps/web/src/middleware.ts`, `apps/web/src/app/login/page.tsx`, `apps/web/src/components/billing/BankTransferModal.tsx`, `apps/web/next.config.mjs`, `apps/api/src/index.ts`, `apps/api/src/routes/auth.routes.ts`, `apps/api/src/routes/menu.routes.ts`, `apps/api/src/routes/tenants.routes.ts`, `CHANGELOG.md`.

---

## 2026-12-17

### `feat(dashboard/perf)` (16:40) — Accesos rápidos dinámicos por módulos activos + eliminación instantánea (0 ms) de categorías y etiquetas
- **Accesos rápidos dinámicos en Inicio (`dashboard/page.tsx`):** Los accesos rápidos, el botón CTA `Nueva Venta (POS)` y el bloque `Inventario reciente` ahora evalúan exactamente la misma lógica de módulos activos que el `Sidebar` (`subscription`, `tenant.disabledModules`, `isMenuOnly`, `operatesWithTables` y permisos de empleados en `employeeAllowedModules`), evitando mostrar accesos a módulos desactivados (como Inventario en comercios solo Carta/POS). También se corrigió el parseo paginado `{ data: [...] }` en `products-preview`.
- **Eliminación/creación instantánea (0 ms) de etiquetas y categorías (`AuthContext.tsx`, `carta/page.tsx`, `inventory/page.tsx`):** Agregado `patchTenantLocal` en `AuthContext` para aplicar actualizaciones optimistas en memoria sin esperar el segundo round-trip `GET /auth/me` (`refreshSession`), y actualización optimista con rollback automático al eliminar categorías (eliminando también la doble recarga `loadAll(true)` + SSE).
- **Optimización SQL en borrado de categorías (`menu.routes.ts`, `categories.routes.ts`):** Agrupada la desasignación de productos simples en un único `prisma.product.updateMany` dentro de la transacción en lugar de `N` `update` individuales.
- **Archivos:** `apps/web/src/app/dashboard/page.tsx`, `apps/web/src/context/AuthContext.tsx`, `apps/web/src/app/(dashboard)/carta/page.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/api/src/routes/menu.routes.ts`, `apps/api/src/routes/categories.routes.ts`, `CHANGELOG.md`.

### `feat(carta)` (15:50) — Etiquetas y categorías completas en tarjetas (Carta, POS y Carta Pública) + filtro único en Carta Pública
- **Tarjetas con categorías y etiquetas (`carta/page.tsx`, `pos/page.tsx`, `carta/[slug]/page.tsx`):** Las tarjetas de Carta Digital QR, POS y Carta Pública (promociones, grilla principal y modal de detalle) ahora muestran la categoría principal, las categorías adicionales (`extraCategoryIds`) y todas las etiquetas (`menuTags`) usando los badges determinísticos de `color-system.ts`. También se sumaron `extraCategoryIds` al filtro/conteo del gestor y `menuTags` a la búsqueda.
- **Filtro único en Carta Pública (`carta/[slug]/page.tsx`):** Se reemplazó la selección múltiple con lógica `AND` por un filtro de selección única (mutuamente excluyente entre **Toda la carta**, **Promociones** y cada categoría); volver a tocar el filtro activo regresa a **Toda la carta**.
- **Archivos:** `apps/web/src/app/(dashboard)/carta/page.tsx`, `apps/web/src/app/(dashboard)/pos/page.tsx`, `apps/web/src/app/carta/[slug]/page.tsx`, `CHANGELOG.md`.

### `feat(catalog)` (00:32) — Categoría opcional en productos/platos y borrado libre de categorías (`ON DELETE SET NULL`)
- **Base de datos (`schema.prisma`, migración SQL):** `Product.categoryId` pasó a ser nullable (`String?`) con relación `onDelete: SetNull`, permitiendo platos/productos sin categoría.
- **Borrado sin bloqueos (`menu.routes.ts`, `categories.routes.ts`):** Eliminar una categoría con platos/productos asignados ya no devuelve `409`; si el ítem tiene otra categoría en `extraCategoryIds` la promueve a principal y, si no, queda simplemente sin categoría (`categoryId = null`).
- **Categoría opcional y blindaje null-safe en todo el frontend:** Quitada la obligatoriedad de categoría en Carta (`carta/page.tsx`) e Inventario (`inventory/page.tsx` y `products.routes.ts`) y protegidos los accesos `category?.name` / `category?.id` en Carta Pública, POS, Compras, Vencimientos, Reportes, Dashboard, Notificaciones y Franquicias.
- **Archivos:** `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20261217032000_make_product_category_optional/migration.sql`, `apps/api/src/routes/menu.routes.ts`, `apps/api/src/routes/categories.routes.ts`, `apps/api/src/routes/products.routes.ts`, `apps/api/src/routes/franchise.routes.ts`, `apps/web/src/app/(dashboard)/carta/page.tsx`, `apps/web/src/app/carta/[slug]/page.tsx`, `apps/web/src/app/(dashboard)/pos/page.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/app/(dashboard)/compras/page.tsx`, `apps/web/src/app/(dashboard)/expiry/page.tsx`, `apps/web/src/app/(dashboard)/reportes/page.tsx`, `apps/web/src/app/dashboard/page.tsx`, `apps/web/src/components/layout/NotificationsDropdown.tsx`, `CHANGELOG.md`.

### `b349861` (00:09) — Categorías arrastrables para ordenar la Carta + eliminación con `×` en chips
- **Reordenamiento drag-and-drop de categorías (`carta/page.tsx`):** Las tarjetas/pills de categorías en Carta Digital QR ahora son arrastrables (salvo `Todas`, fija al inicio) y se eliminó el subtítulo inferior para dejar una interfaz minimalista. Al reordenar, el listado de platos y la Carta Pública actualizan su orden al instante.
- **Orden reflejado en Carta Pública (`carta/[slug]/page.tsx`, `menu.routes.ts`):** Las pestañas de categorías se muestran de izquierda a derecha y los productos de izquierda a derecha y de arriba hacia abajo respetando `Category.sortOrder`.
- **Persistencia en DB y API (`schema.prisma`, migración SQL, `menu.routes.ts`):** Agregado `Category.sortOrder Int @default(0)` con migración segura (`ADD COLUMN IF NOT EXISTS`) y endpoint `PATCH /api/menu/categories/reorder`.
- **Eliminación rápida de categorías con `×` (`carta/page.tsx`, `menu.routes.ts`):** Cada categoría del comercio dentro de `Categorías *` en el modal Crear/Editar plato ahora muestra botón `×` igual que Etiquetas (manteniendo `Promociones` protegida sin `×`), respaldado por `DELETE /api/menu/categories/:id` con limpieza de `extraCategoryIds` y aviso si tiene platos activos asignados.
- **Archivos:** `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20261217030500_add_category_sort_order/migration.sql`, `apps/api/src/routes/menu.routes.ts`, `apps/web/src/app/(dashboard)/carta/page.tsx`, `apps/web/src/app/carta/[slug]/page.tsx`, `CHANGELOG.md`.

---

## 2026-12-16

### `docs/rules` (23:43) — Creación de `CHANGELOG.md` y regla automática permanente `AGENTS.md`
- Creado `CHANGELOG.md` en la raíz con el historial completo de pushes del día y la guía de arquitectura vigente para handoff entre chats de Antigravity.
- Creado `AGENTS.md` con la regla permanente para actualizar `CHANGELOG.md` automáticamente en cada push, verificar `tsc --noEmit`, limpiar `tsconfig.tsbuildinfo` y mantener el aislamiento de colores en `#tenant-dashboard-root`.
- **Archivos:** `CHANGELOG.md`, `AGENTS.md`.

### `f69e9a2` (23:35) — Teclados arrastrables, Pedidos automático en POS, cierre de Descuentos y chip Promociones neutro
- **Teclados arrastrables:** El teclado digital global (texto QWERTY y numérico) y el teclado táctil modal de efectivo en POS (Modo Tablet) ahora se pueden arrastrar con mouse o táctil desde la barra superior (con límites de viewport y doble clic para centrar).
- **POS sin toggle "A Pedidos":** Si el módulo de Pedidos está habilitado para el comercio (`pedidosEnabled`), se oculta el recuadro interactivo `"A Pedidos"` / `"Agregar a Pedidos"` en Desktop y Tablet y queda siempre activo por defecto en la venta (`sendToOrders: pedidosEnabled && !selectedTable`).
- **Cierre automático de Descuentos:** `CustomMultiSelect` suma la prop `closeOnSelect`; activada en el selector de Descuentos del POS (Desktop y Tablet) para cerrar la lista al marcar/desmarcar y no tapar los botones rápidos (`Exacto`, `+1k`, `+5k`, `+10k`).
- **Chip "Promociones" neutro:** En el modal Crear/Editar plato, se quitó el ícono `✨` y el estilo ámbar especial del chip **Promociones**, dejándolo con el mismo estilo neutro estándar del resto de categorías.
- **Archivos:** `apps/web/src/components/ui/VirtualKeyboard.tsx`, `apps/web/src/components/ui/CustomSelect.tsx`, `apps/web/src/app/(dashboard)/pos/page.tsx`, `apps/web/src/app/(dashboard)/carta/page.tsx`.

### `25bff66` (22:33) — Arquitectura Keep-Alive 0 ms, caché GET en RAM, aislamiento DOM de colores y teclado alineado
- **Keep-Alive SPA (`DashboardShell.tsx`):** Eliminado `AnimatePresence mode="wait"` (320 ms de delay artificial) y agregado pool Keep-Alive bajo demanda para los 15 módulos operativos principales.
- **Caché GET + deduplicación (`api.ts`, `RealtimeContext.tsx`, `AuthContext.tsx`):** Caché en RAM de 15 s con deduplicación en vuelo e invalidación automática en mutaciones, SSE y logout. Fix de token `sessionStorage` en `RealtimeContext`.
- **Aislamiento físico de colores del comercio (`theme-accent.ts`, `DashboardShell.tsx`, `ThemeContext.tsx`, `layout.tsx`):** Las variables `--color-gold*` personalizadas del comercio solo se aplican sobre `#tenant-dashboard-root`, dejando `:root` intacto con `#f5ba46` para landing, login, registro, carta pública y platform. Portales (`CustomSelect`, `PinSwitchModal`, `VirtualKeyboard`) apuntan a `#tenant-dashboard-root`.
- **Teclado digital inline (`VirtualKeyboard.tsx`):** El botón disparador ahora se posiciona adentro del campo alineado a la derecha y centrado verticalmente; en mobile (`< 768 px`) se oculta en campos de texto y se mantiene solo en campos numéricos.
- **Archivos:** `apps/web/src/components/layout/DashboardShell.tsx`, `apps/web/src/lib/api.ts`, `apps/web/src/context/RealtimeContext.tsx`, `apps/web/src/context/AuthContext.tsx`, `apps/web/src/lib/theme-accent.ts`, `apps/web/src/context/ThemeContext.tsx`, `apps/web/src/app/layout.tsx`, `apps/web/src/components/ui/CustomSelect.tsx`, `apps/web/src/components/layout/PinSwitchModal.tsx`, `apps/web/src/components/ui/VirtualKeyboard.tsx`.

### `8d0d7a7` (22:19) — Categoría obligatoria sin preselección y unificación de Promociones/Recomendados
- **Sin categoría preseleccionada + obligatoria:** Al crear un plato en Carta Digital QR no viene ninguna categoría marcada por defecto y es obligatorio elegir al menos una (o escribir una nueva), validado tanto en frontend como en `POST /api/menu/items`.
- **Unificación Promociones/Recomendados:** Se eliminaron los 2 checkboxes separados (`Marcar como Promociones` y `Mostrar en Recomendados`) y se unificaron en una única categoría del sistema no eliminable dentro de `Categorías *`. En Carta Pública (`/carta/[slug]`) se unificó en una sola sección superior (sin duplicar carrusel de Recomendados ni filtro en barra de categorías) y en `DELETE /api/categories/:id` se bloqueó su eliminación.
- **Archivos:** `apps/web/src/app/(dashboard)/carta/page.tsx`, `apps/web/src/app/carta/[slug]/page.tsx`, `apps/api/src/routes/menu.routes.ts`, `apps/api/src/routes/categories.routes.ts`.

### `98d7844` (22:13) — Primer ajuste de alcance de tema/colores al DashboardShell
- Primera iteración para evitar que el tema y color del comercio afecten rutas públicas (luego simplificado y optimizado a nivel DOM con `#tenant-dashboard-root` en `25bff66`).
- **Archivos:** `apps/web/src/app/layout.tsx`, `apps/web/src/components/layout/DashboardShell.tsx`, `apps/web/src/context/ThemeContext.tsx`, `apps/web/src/lib/theme-accent.ts`.

### `8ece5cf` (15:44) — Contraste en `:hover`/`:active`, unificación de botones Pedidos y dock inferior del POS
- **Fix de `:hover` en Light Mode (`globals.css`):** Eliminado `!important` en tintes base `.bg-gold/10..20` y agregadas reglas explícitas de `:hover` / `.group:hover` / `:active` para evitar texto blanco sobre fondo claro (especialmente `+ Agregar otro` / `+ Agregar al ticket` en tarjetas del POS).
- **Unificación de botones (`color-system.ts`):** Agregado `ACTION_BTN.primary` (índigo limpio, reemplazando el verde oscuro pesado en `+ Agregar Plato`, `+ Nuevo producto` y `+ Nueva Mesa`) y unificado `ACTION_BTN.orders` (naranja) en POS, Carta Digital QR y Mesas.
- **Dock inferior del POS (`pos/page.tsx`):** Mejorado contraste de medios de pago, `Vuelto / Descuento`, alerta `Caja cerrada` + botón sólido `Abrir Caja`, toggles y `Enviar KDS / Mesa`.
- **Archivos:** `apps/web/src/app/globals.css`, `apps/web/src/lib/color-system.ts`, `apps/web/src/lib/theme-accent.ts`, `apps/web/src/app/(dashboard)/pos/page.tsx`, `apps/web/src/app/(dashboard)/carta/page.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/app/(dashboard)/mesas/page.tsx`.

### `bfd913f` (15:38) — Fix global de franja clara en modales y modales anchos en 2 columnas sin scroll
- **Fix global de franja clara superior:** Agregado `.fixed.inset-0 { margin: 0 !important; }` en `globals.css` (evita el `margin-top: 24px` heredado de `space-y-6`) y bajado `Topbar.tsx` de `z-[50]` a `z-30`. También corregido ícono fantasma de `VirtualKeyboard` al scrollear modales.
- **Modales anchos sin scroll en desktop:** Rediseñados en 2 columnas (`max-w-4xl` / `max-w-3xl`) los modales de Crear/Editar plato (`carta`), Crear/Editar producto (`inventory`) y Crear/Editar descuento (`promociones`).
- **Archivos:** `apps/web/src/app/globals.css`, `apps/web/src/components/layout/Topbar.tsx`, `apps/web/src/components/ui/VirtualKeyboard.tsx`, `apps/web/src/app/(dashboard)/carta/page.tsx`, `apps/web/src/app/(dashboard)/inventory/page.tsx`, `apps/web/src/app/(dashboard)/promociones/page.tsx`.

### `e121d31` (15:23) — Revisión integral de Modo Claro en todo el sitio (21 archivos)
- Refactor exhaustivo de contraste, botones de acción (`Abrir POS`, `Remito`, `Fact. interna`, `Factura ARCA`), KPIs, badges, gráficos y tablas en modo claro en todos los módulos restantes: Topbar, Billing, Ventas, Financiero, Stats, Employees, Notifications, Expiry, Pedidos, Mesas, Caja, Live, Dashboard, Abonos, Audit, Clientes, Cuenta Corriente y Reportes.
- **Archivos:** 21 archivos en `apps/web/src/` (`globals.css`, `color-system.ts`, `theme-accent.ts`, `Topbar.tsx`, `dashboard/page.tsx` y 16 páginas de `(dashboard)`).

### `3290083` (15:04) — Eliminación del campo "Nota de la venta" en el POS
- Quitado el campo opcional `"Nota de la venta (opcional)..."` del panel de opciones de cobro en el POS.
- **Archivos:** `apps/web/src/app/(dashboard)/pos/page.tsx`.

### `7f9ee46` (15:03) — Motor dinámico de colores (WCAG AA+) y `MediaThumbnail` estandarizado
- Creado `apps/web/src/lib/color-system.ts` con paleta determinística de 10 tonos para categorías, etiquetas y estados.
- Creado `apps/web/src/components/ui/MediaThumbnail.tsx` para unificar fotos y placeholders sin imagen en POS, Carta, Inventario, Categorías y Carta Pública.
- **Archivos:** `color-system.ts`, `MediaThumbnail.tsx`, `globals.css`, `pos`, `carta`, `inventory`, `categories`, `carta/[slug]`.

### `7eab9d1` (14:55) — Fix de ícono duplicado en VirtualKeyboard
- Oculta el botón flotante al hacer `focusout` y evita duplicar el botón en inputs del POS que ya tienen disparador inline (`data-vk-inline="true"`).
- **Archivos:** `apps/web/src/components/ui/VirtualKeyboard.tsx`, `apps/web/src/app/(dashboard)/pos/page.tsx`.

### `6a8fa72` (14:53) — Codificación cromática de alto contraste en Mesas, Pedidos, POS y Descuentos
- Botón `Pedidos` naranja en POS, 4 estados bien diferenciados en Mesas (Libre verde, Ocupada índigo, Esperando cuenta rojo/coral, Reservada celeste), encabezados con color en tablero de Pedidos y recuperación de color en tarjetas de Descuentos.
- **Archivos:** `mesas/page.tsx`, `FloorMapCanvas.tsx`, `pedidos/page.tsx`, `pos/page.tsx`, `promociones/page.tsx`, `globals.css`.

### `c867d22` (14:43) — Auditoría base de Modo Claro (WCAG AA+)
- Jerarquía de superficies (`#F1F5F9` fondo base vs `#FFFFFF` tarjetas con borde `#CBD5E1`), auto-contraste en `theme-accent.ts`, paleta semántica completa en `globals.css` y gráficos Recharts adaptados al tema claro/oscuro.
- **Archivos:** `globals.css`, `theme-accent.ts`, `ThemeContext.tsx`, `dashboard/page.tsx`, `stats/page.tsx`, `FloorMapCanvas.tsx`.

### `41a6529` (14:39) — Actualización dinámica en vivo de fotos y catálogo en POS
- `products.routes.ts` publica `menu:updated` al editar productos y `pos/page.tsx` refresca catálogo silenciosamente al recibir `menu:updated` o volver a `/pos`.
- **Archivos:** `apps/api/src/routes/products.routes.ts`, `apps/web/src/app/(dashboard)/pos/page.tsx`.

### `bafb6dc` (14:34) — Teclado digital global en pantalla (numérico con `,` y QWERTY español)
- Creado `VirtualKeyboard.tsx` montado en `DashboardShell.tsx` para todos los campos editables (con soporte decimal por coma `,` en numéricos y funcionamiento en pantalla completa).
- **Archivos:** `VirtualKeyboard.tsx`, `DashboardShell.tsx`, `pos/page.tsx`.

### `76008d2` (14:28) — Reglas y premios de Puntos en acordeones múltiples
- Refactor de `LoyaltySettingsCard.tsx` para soportar múltiples reglas de acumulación y premios en listas desplegables tipo acordeón, cargando catálogos de Carta e Inventario.
- **Archivos:** `apps/web/src/components/settings/LoyaltySettingsCard.tsx`.

### `dd871cd` (14:22) — Eliminado resize manual del Sidebar
- Quitado el tirador arrastrable del borde del Sidebar para no interferir con la barra de scroll.
- **Archivos:** `apps/web/src/components/layout/Sidebar.tsx`.

### `a69b0b9` (14:18) — Rediseño de Configuración y POS, categorías múltiples (AND), etiquetas por rubro, sección Promociones y tema de Carta Pública
- Hub de Configuración en 3–4 columnas sin scroll; panel Ticket de Venta del POS rediseñado en 3 zonas fijas; categorías múltiples (`extraCategoryIds`) con filtro **AND** en Carta Pública; etiquetas editables adaptadas al rubro (`product-tags.ts`, `customProductTags`); sección superior `Promociones` (`isPromo`, `menuPromoTitle`, oculta si está vacía); tema Claro/Oscuro configurable en Carta Pública (`menuTheme`); actualización del `BusinessSetupWizard` y migración Prisma.
- **Archivos:** `schema.prisma`, migración SQL, `auth.routes.ts`, `menu.routes.ts`, `products.routes.ts`, `product-tags.ts`, `carta`, `inventory`, `pos`, `settings`, `carta/[slug]`, `BusinessSetupWizard`, `AuthContext`, `globals.css`.
