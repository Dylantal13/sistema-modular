# Changelog & Registro de Cambios — Sistema Modular (`pos.crmprisma.com.ar`)

Documento vivo con el detalle de **cada push por día**, pensado para dar contexto inmediato al abrir un nuevo chat en Antigravity.  
> Mantenido automáticamente por la regla definida en `AGENTS.md` en cada push.

---

## Arquitectura clave vigente (resumen rápido para nuevos chats)

- **Stack:** Monorepo Next.js 16 (`apps/web`) + Express/TypeScript (`apps/api`) + Prisma/PostgreSQL (`packages/database`). Deploy automático por Dokploy en `pos.crmprisma.com.ar`.
- **Navegación 0 ms (Keep-Alive SPA + Preload):** `DashboardShell.tsx` (ahora compartido también por `/dashboard` dentro de `(dashboard)/dashboard/page.tsx`) mantiene montados los 15 módulos operativos principales (`/pos`, `/pedidos`, `/mesas`, `/carta`, `/caja`, `/ventas`, `/inventory`, `/clientes`, `/promociones`, `/categories`, `/billing`, `/stats`, `/employees`, `/live`, `/settings`) vía `apps/web/src/lib/keep-alive-registry.ts`, con pre-carga de chunks en `requestIdleCallback`, warm-up de `GET` en RAM, pre-montado silencioso de los 2 módulos principales y preload al `onMouseEnter`/`onFocus` en Sidebar e Inicio.
- **Caché GET en RAM + SSE + Sesión `HttpOnly`:** `apps/web/src/lib/api.ts` cachea `GET` JSON por 15 s y deduplica requests en vuelo. La sesión autentica vía cookie `HttpOnly` `sm_session` (tanto API como SSE `EventSource` con `withCredentials: true`, sin JWT en `localStorage`, `document.cookie` ni URLs), con indicador booleano `sm_logged_in=1` para `middleware.ts` e hidratación optimista desde `sessionStorage` para recargas instantáneas. CORS es fail-closed en producción (`ALLOWED_ORIGIN` + `WEB_URL`) y CSP omite `'unsafe-eval'` en producción.
- **Aislamiento de colores por comercio:** `:root` (`<html>`) conserva siempre el `#f5ba46` original de marca para landing, login, registro, precios, carta pública y platform. El color personalizado del comercio (`--color-gold*`) se escribe **únicamente** en `#tenant-dashboard-root` (`theme-accent.ts` + `DashboardShell.tsx`). Los 3 portales (`CustomSelect`, `PinSwitchModal`, `VirtualKeyboard`) montan dentro de `#tenant-dashboard-root` (fallback `document.body`).
- **Sistema de colores y Light Mode (WCAG AA+):** `apps/web/src/lib/color-system.ts` centraliza `TONE_PALETTE` (10 tonos determinísticos), `KPI_STYLE` y `ACTION_BTN` (`primary` índigo, `pos` índigo, `orders` naranja, `remito` slate, `internal` sky, `arca` emerald, `danger` rose, `amber`, `violet`).
- **Reglas globales críticas en `globals.css`:** `.fixed.inset-0 { margin: 0 !important; }` evita el desfase de 24 px en modales dentro de contenedores `space-y-*`; y las reglas `:hover` / `.group:hover` / `:active` en `html.light` garantizan contraste alto (nunca texto claro sobre fondo claro).
- **Hardware de mostrador y operativa opt-in (`Tenant` + `BusinessSetupWizard`):** Cajón de dinero físico (pulso ESC/POS WebUSB + auditoría `OPEN_DRAWER`), Pantalla Cliente (`/visor-cliente` vía `BroadcastChannel`), venta por peso fraccionado + balanzas EAN-13 (`20xxxxx`/`21xxxxx`) / Web Serial, modificadores con precio (`Product.modifierGroups`), recetas/escandallos (`RecipeIngredient` con política configurable `allowNegativeRecipeStock`), sectores de comanda y cobro QR dinámico / Mercado Pago Point. Todos arrancan apagados por defecto para mantener la UI limpia.

---

## 2026-12-19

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
