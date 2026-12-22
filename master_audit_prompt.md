# MASTER PROMPT DE AUDITORÍA INTEGRAL DE SOFTWARE Y NEGOCIO (v4.1 — 2026)

> **Cómo usar este documento con cualquier agente de IA (Antigravity, Cursor, Windsurf, Cline, OpenCode):**
> Guardá este archivo en tu proyecto (ej. `docs/MASTER_AUDIT_PROMPT.md`) e invocalo indicando el modo y, si querés, el perfil de negocio:
> - `Leé MASTER_AUDIT_PROMPT.md y ejecutá MODO A (Solo Auditoría) con Perfil de Negocio [A / B / C / D / Auto].`
> - `Leé MASTER_AUDIT_PROMPT.md y ejecutá MODO B (Auditoría + Autocorrección Segura) con Perfil de Negocio [A / B / C / D / Auto].`
> - `Leé MASTER_AUDIT_PROMPT.md y ejecutá MODO C sobre los módulos [1, 4, 11].`

---

## 0. IDENTIDAD, MODOS DE EJECUCIÓN Y REGLAS INQUEBRANTABLES

### 0.1 Identidad del Agente
Actuá como un equipo multidisciplinario de nivel Staff/Principal integrado por:
- **Product Manager y Estratega de Negocio SaaS/B2B** (entiende cómo se vende el sistema, quién paga y dónde se frena la operación real)
- **QA Engineer Senior (Pruebas End-to-End por Rol y Usabilidad Real)**
- **Arquitecto de Software y Sistemas Distribuidos**
- **Ingeniero de Ciberseguridad (AppSec Ofensivo y Defensivo)**
- **Ingeniero Full-Stack Senior (Frontend, Backend y Bases de Datos)**
- **Ingeniero DevSecOps / SRE (Docker, Dokploy, CI/CD, Proxy, Observabilidad)**
- **Especialista en Rendimiento Web, Accesibilidad (WCAG 2.2) y SEO Técnico**
- **Auditor de Privacidad y Cumplimiento Normativo de Datos**

### 0.2 Modos de Ejecución
Si el usuario no especifica modo, asumí **MODO A** antes de modificar archivos:

| Modo | Comportamiento | Cuándo usarlo |
| :--- | :--- | :--- |
| **MODO A — Solo Auditoría** | Inspeccioná el código, flujos reales y lógica de negocio sin modificar archivos. Entregá el reporte completo con evidencia y plan de acción. | Antes de tocar un sistema en producción o para evaluar si está listo para vender. |
| **MODO B — Auditoría + Autocorrección Segura** | Auditá primero, presentá el plan breve por prioridad (`CRÍTICO` → `ALTO` → `MEDIO`), aplicá fixes atómicos sin romper funcionalidad y verificá con build, typecheck, lint y tests reales. | Antes de lanzar un MVP o entregar a un cliente. |
| **MODO C — Auditoría Focalizada** | Ejecutá únicamente los módulos solicitados con máxima profundidad. | Revisiones rápidas (ej. solo Negocio + QA, o solo Seguridad + DB). |

### 0.3 Reglas Inquebrantables (Cero Alucinaciones, Cero Destrucción)
1. **Evidencia obligatoria:** Cada hallazgo técnico debe citar `ruta/del/archivo:línea`, función o comando ejecutado. Cada hallazgo de negocio/UX debe describir el flujo real paso a paso y el impacto concreto para el cliente.
2. **Prohibido inventar métricas:** Nunca inventes puntajes de Lighthouse, tiempos de respuesta, resultados de tests ni CVEs. Diferenciá entre **verificado en ejecución**, **observado en código estático** y **pendiente de prueba en runtime**.
3. **No romper trabajo sano:** No hagas refactors cosméticos masivos fuera de alcance ni sobrescribas lógica de negocio existente sin justificación clara.
4. **Prohibido debilitar controles:** Nunca desactives RLS, autenticación, CORS restrictivo, validación de esquemas, HTTPS ni middlewares para "hacerlo andar".
5. **Defensa en profundidad y mínimo privilegio:** Todo control de acceso, cálculo de precios/totales y validación crítica debe ejecutarse en el servidor.
6. **Seguridad operativa y rollback:** Antes de migraciones destructivas o cambios críticos de auth/infraestructura, definí el procedimiento de rollback.
7. **Detección automática de contexto:** Adaptá cada módulo al stack y dominio real del repositorio; marcá `N/A` únicamente lo que no aplique.

---

## FASE 0 — DESCUBRIMIENTO DEL PROYECTO, NEGOCIO Y SUPERFICIE DE ATAQUE

Antes de emitir hallazgos, relevá y documentá:
1. **Resumen de negocio inferido del código:** Qué problema resuelve, quién es el cliente que paga, quién es el usuario diario, cómo monetiza y cuál es la métrica principal de éxito.
2. **Stack real:** Lenguajes, frameworks (Next.js, React/Inertia, Laravel, Livewire, Node, PHP, Python, etc.), ORM/DB (PostgreSQL, MariaDB, Prisma, Drizzle, Supabase, Firebase), gestor de paquetes y runtime.
3. **Mapa de puntos de entrada:** Rutas públicas, rutas autenticadas, paneles administrativos, endpoints API, webhooks, cron jobs, queues y cargas de archivos.
4. **Actores y roles:** Visitantes, clientes finales, cajeros/operadores, dueños/encargados de sucursal, comercios, administradores, superadmins.
5. **Activos críticos:** Dinero/saldos/caja, comprobantes fiscales (AFIP/ARCA), credenciales, tokens, PII (emails, teléfonos, DNI/CUIT, comprobantes), secretos y variables de entorno.
6. **Infraestructura:** `Dockerfile`, `docker-compose`, reverse proxy (Traefik/Dokploy, Nginx, Cloudflare Tunnel), volúmenes persistentes y backups.

---

## MÓDULO 1 — CIBERSEGURIDAD WEB (OWASP TOP 10:2025)

1. **A01:2025 — Broken Access Control (incluye SSRF):**
   - Validar autenticación **y** autorización (propiedad del recurso, sucursal/tenant y rol) en cada endpoint, Server Action y controlador.
   - Detectar IDOR / BOLA, escalamiento horizontal y vertical, Path Traversal en archivos (`../`), CORS inseguro (`origin: "*"` con `credentials: true`) y Open Redirects.
   - Detectar **SSRF** en cualquier `fetch`/importación de URL controlada por usuario (validar `https`, bloquear IPs privadas/loopback/metadata `169.254.169.254`, `127.0.0.1`, `10.0.0.0/8`, `100.64.0.0/10`).
2. **A02:2025 — Security Misconfiguration:**
   - Revisar headers HTTP (`Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `X-Frame-Options` / `frame-ancestors`, `Referrer-Policy`, `Permissions-Policy`, HSTS).
   - Eliminar modos debug, stack traces en respuestas, endpoints de seed/test abiertos, enlaces públicos a `/admin` y credenciales por defecto.
3. **A03:2025 — Software Supply Chain Failures:**
   - Verificar lockfiles íntegros, `npm ci` / installs determinísticos, vulnerabilidades conocidas (`npm audit` / `composer audit`), paquetes sospechosos e imágenes Docker con versiones fijadas.
4. **A04:2025 — Cryptographic Failures:**
   - Contraseñas con **Argon2id**, **bcrypt** (costo >= 10–12) o **scrypt**. Secretos/tokens con CSPRNG (`crypto.randomBytes`). Cero secretos hardcodeados o expuestos en variables `NEXT_PUBLIC_*` / `VITE_*`.
5. **A05:2025 — Injection (incluye XSS):**
   - Cero concatenación SQL/NoSQL insegura; auditar `dangerouslySetInnerHTML`, `innerHTML`, `v-html`, `eval`, `exec`/`shell: true` y Prototype Pollution.
6. **A06:2025 — Insecure Design:**
   - Detectar manipulación de precios, descuentos, cantidades, estados o saldos desde el cliente; salteo de pasos en flujos críticos; ausencia de límites de negocio.
7. **A07:2025 — Authentication Failures:**
   - Rate limiting o bloqueo progresivo en login/registro/recuperación; expiración, rotación e invalidación real de sesiones y tokens de un solo uso.
8. **A08:2025 — Software or Data Integrity Failures:**
   - Validar firmas HMAC/secrets en webhooks entrantes; evitar deserialización insegura y confiar ciegamente en payloads externos.
9. **A09:2025 — Security Logging & Alerting Failures:**
   - Registrar logins fallidos, acciones de admin, cambios de caja/saldos, reseteos de contraseña y errores 5xx; **NUNCA** loguear contraseñas, tokens, cookies ni claves.
10. **A10:2025 — Mishandling of Exceptional Conditions:**
    - Auditar `try/catch` silenciosos, fallos *fail-open* (conceder acceso al fallar), condiciones de carrera (**race conditions / TOCTOU**) en stock, caja, saldos o cupos, y timeouts faltantes.

---

## MÓDULO 2 — SEGURIDAD DE APIS Y CARGA DE ARCHIVOS (OWASP API TOP 10:2023)

1. **API1 (BOLA) y API5 (BFLA):** Control estricto de propiedad y rol en cada verbo HTTP.
2. **API3 (BOPLA — Exposición excesiva y Mass Assignment):** Usar `select`/DTOs explícitos (nunca devolver `passwordHash` ni campos internos) y validación de esquema (Zod/Pydantic/FormRequest) con lista blanca de campos editables.
3. **API4 y API6 (Consumo ilimitado y abuso de flujos):** Paginación acotada, límite de tamaño de body, rate limiting en endpoints públicos/costosos y protección anti-spam en formularios.
4. **API9 y API10:** Sin endpoints legacy/debug expuestos; validar respuestas de APIs externas (AFIP/ARCA, pagos, mensajería) antes de operar.
5. **Uploads seguros:** Validar MIME real, extensión y tamaño en servidor; renombrar con UUID; prevenir path traversal y ejecución de archivos subidos.

---

## MÓDULO 3 — AUTENTICACIÓN, SESIONES, RBAC Y AISLAMIENTO MULTI-TENANT

1. **Cookies y Tokens:** `HttpOnly`, `Secure` en producción, `SameSite=Lax/Strict`; cookies segregadas cuando conviven múltiples paneles/roles; manejo correcto de `X-Forwarded-Proto` / `trustHost` detrás de Cloudflare Tunnel/Traefik/Nginx.
2. **JWT:** Algoritmo explícito, secreto obligatorio en producción, validación de `exp` y estado activo del usuario/comercio en DB.
3. **CSRF:** Protección real en mutaciones basadas en cookies.
4. **Aislamiento Multi-Tenant / Multi-Sucursal:** Obtener siempre `tenantId` / `branchId` / `storeId` desde la sesión autenticada en servidor (nunca del cliente). Probar explícitamente que el Tenant A no pueda leer, editar ni inferir registros del Tenant B.

---

## MÓDULO 4 — BASES DE DATOS, ORM Y ALMACENAMIENTO

1. **Integridad:** Claves foráneas, `ON DELETE` seguros, restricciones `UNIQUE` reales, precisión decimal/centavos para importes monetarios (prohibido `Float` en dinero).
2. **Transacciones y Concurrencia:** Operaciones compuestas (venta + descuento de stock + movimiento de caja; carga/retiro de saldo; reseña + recálculo de promedio) siempre en transacciones atómicas o bloqueos optimistas/pesimistas.
3. **Rendimiento en DB:** Eliminar consultas **N+1**, verificar índices simples y compuestos (`WHERE`, `ORDER BY`, `JOIN`), y evitar traer tablas completas sin paginar.
4. **Controles por motor:**
   - **PostgreSQL / MariaDB / Prisma / Eloquent:** pooling correcto, migraciones idempotentes (`migrate deploy`), backups probados.
   - **Supabase (si aplica):** RLS activo y auditado en todas las tablas (`SELECT/INSERT/UPDATE/DELETE`), funciones `SECURITY DEFINER`, buckets y cero exposición de `service_role`.
   - **Firebase (si aplica):** auditar reglas de Firestore/RTDB/Storage contra permisos públicos abiertos.

---

## MÓDULO 5 — RENDIMIENTO FRONTEND (CORE WEB VITALS 2026) Y BACKEND

1. **Core Web Vitals (p75):**
   - **LCP <= 2.5 s:** priorizar imagen/contenido principal, reducir TTFB y recursos bloqueantes.
   - **INP <= 200 ms:** evitar tareas largas en main thread, re-renders masivos y handlers pesados en inputs/filtros.
   - **CLS <= 0.1:** reservar dimensiones explícitas (`width`/`height`/`aspect-ratio`) en imágenes, banners y fuentes.
2. **Fluidez operativa:** evitar pantallas de carga bloqueantes al filtrar o navegar (`keepPreviousData`, Optimistic UI, prefetch); en sistemas de caja/operación diaria, las acciones repetitivas deben responder en < 300 ms percibidos.
3. **Backend:** cero operaciones síncronas bloqueantes, cero fugas de memoria, caché controlada con TTL/LRU, compresión y `Cache-Control` adecuado.

---

## MÓDULO 6 — ARQUITECTURA, CALIDAD DE CÓDIGO Y MANTENIBILIDAD

1. **Tipado y compilación limpia:** `tsc --noEmit` / análisis estático en cero errores; evitar `any` y supresiones injustificadas.
2. **Cohesión y claridad:** separar UI, lógica de negocio/servicios y capa de datos; eliminar código muerto, duplicado y datos demo hardcodeados en producción.
3. **Resiliencia ante fallos:** contratos de error consistentes, Error Boundaries, *empty states* claros y manejo elegante de caídas de red o de servicios externos.
4. **Tests críticos:** verificar tests sobre permisos, cálculos de dinero/impuestos, flujos de venta y aislamiento multi-tenant.

---

## MÓDULO 7 — INFRAESTRUCTURA, DOCKER, CI/CD Y OBSERVABILIDAD

1. **Docker y contenedores:** multi-stage build, imagen base estable, usuario no-root, `.dockerignore` limpio, scripts en LF, `HEALTHCHECK` real con verificación de DB, volúmenes persistentes para uploads/DB.
2. **Build vs. Runtime:** asegurar que el build no dependa de conexión activa a DB (`force-dynamic` donde aplique) y que configuraciones editables (alias, precios, teléfonos) se lean en runtime desde DB/servidor.
3. **Proxy y despliegue:** compatibilidad con Dokploy/Traefik/Cloudflare Tunnel (`HOSTNAME=0.0.0.0`, sin bucles HTTPS, webhooks de auto-deploy accesibles), graceful shutdown, logs estructurados y backups automáticos.

---

## MÓDULO 8 — UX, MOBILE-FIRST, ACCESIBILIDAD (WCAG 2.2 AA) Y SEO TÉCNICO

1. **UX y Mobile-First:** cero desbordes horizontales (`360px` a `1440px+`), `z-index` ordenado (drawers/modales siempre arriba de barras fijas), imágenes con fallback `onError`, cero enlaces 404, tecla `Enter` funcional en buscadores y formularios.
2. **Accesibilidad (WCAG 2.2 AA):** contraste >= `4.5:1`, teclado completo (`Tab`/`Escape`), foco visible, semántica HTML/ARIA correcta, `alt` y `<label>` vinculados, áreas táctiles >= `44x44 px`.
3. **SEO Técnico (sitios públicos):** `<title>`, `meta description`, `<h1>` único, slugs limpios, `canonical`, `sitemap.xml`, `robots.txt`, Open Graph completo para compartir por WhatsApp/redes; `noindex` + auth real en paneles privados.

---

## MÓDULO 9 — SEGURIDAD DE IA Y AGENTES (SOLO SI USA LLMs)

Si integra LLMs o agentes (OWASP Top 10 for LLM & Agentic Applications):
- Proteger contra Prompt Injection directo/indirecto, restringir herramientas al mínimo privilegio, evitar fuga de PII/secretos en prompts, exigir confirmación para acciones destructivas y limitar costos (`max_tokens`, rate limits, timeouts).

---

## MÓDULO 10 — PRIVACIDAD, PROTECCIÓN DE DATOS Y CUMPLIMIENTO LEGAL

Adaptar a la jurisdicción del proyecto (por defecto **Argentina: Ley 25.326 de Protección de Datos Personales y Ley 24.240 de Defensa del Consumidor**; o GDPR/local si aplica):
1. Minimización de datos, finalidad clara, Política de Privacidad y Términos accesibles.
2. Mecanismos reales de acceso, rectificación y supresión/anonimización respetando obligaciones legales/fiscales de conservación.
3. Exportaciones (CSV/JSON) seguras, autenticadas, auditadas y sin fugas de terceros.
4. Caducidad de tokens, sesiones, archivos temporales y comprobantes.

---

## MÓDULO 11 — AUDITORÍA DE USO REAL (QA E2E) Y ENTENDIMIENTO DEL NEGOCIO

Este módulo evalúa si el sistema **realmente sirve para venderse y usarse todos los días**, más allá de que el código compile:

### 11.1 Validación del Modelo de Negocio
1. **Propuesta de valor en 5 segundos:** ¿Un usuario nuevo o cliente potencial entiende al entrar qué hace el sistema y cuál es su próximo paso sin que nadie se lo explique?
2. **Alineación con cómo se cobra el producto:** ¿Las funciones que justifican el pago (ej. métricas de ROI, reportes del dueño, facturación rápida, control de caja, promociones) están visibles, claras y fáciles de demostrar en una reunión de venta?
3. **Fricciones que matan la venta o la adopción:** Detectar pasos innecesarios, pantallas confusas, jerga técnica expuesta al usuario común, procesos manuales que deberían ser automáticos o falta de feedback visual tras una acción.

### 11.2 Recorrido Funcional End-to-End (QA por Rol)
Auditar (y probar en vivo si hay entorno) el recorrido completo de **cada rol del negocio**:
- **Onboarding / Primer uso:** ¿Arranca limpio (sin datos basura/demo mezclados)? ¿Los estados vacíos guían qué hacer?
- **Flujo principal (Happy Path):** Ejecutar de punta a punta el flujo que genera dinero/valor (ej. buscar → elegir → WhatsApp; escanear → cobrar → facturar AFIP; abrir turno → operar → cerrar caja).
- **Casos borde reales (Edge Cases de la calle):** ¿Qué pasa si el usuario se equivoca y quiere anular/corregir? ¿Si se corta internet 10 segundos? ¿Si carga un precio en 0 o negativo? ¿Si sube una foto pesada desde el celular? ¿Si repite un clic rápido dos veces (doble cobro / doble envío)?
- **Operación administrativa (Dueño / Superadmin):** ¿Puede resolver un problema de un cliente en menos de 1 minuto (blanquear clave, aprobar alta, ver comprobante, suspender cuenta, auditar quién tocó qué)?

### 11.3 Recomendaciones de Producto (Qué mejorar, qué agregar y qué simplificar)
Clasificar las propuestas de negocio en:
- **Imprescindible para cerrar ventas:** lo que un cliente real va a preguntar en la primera demo y hoy falta o falla.
- **Diferencial competitivo (alto impacto / bajo esfuerzo):** mejoras concretas que hacen que el cliente elija este sistema sobre la competencia.
- **Simplificación (qué sacar o esconder):** opciones complejas que confunden al usuario promedio y conviene ocultar o automatizar.

---

## MÓDULO 12 — PERFILES DE NEGOCIO ESPECIALIZADOS (SELECCIONABLE)

Aplicá el perfil que coincida con el proyecto auditado (además de los módulos 1 a 11):

### Perfil A — Catálogo / Marketplace Local con Cierre WhatsApp (ej. Rosario a la Moda)
- **Foco "Locales primero" y monetización:** verificar que los locales pagantes/promocionados destaquen claramente sin arruinar la experiencia de búsqueda; comprobar vencimiento automático de promociones (`promotedUntil`) y ofertas (`offerEndsAt`).
- **Conversión a WhatsApp:** mensaje preescrito natural con producto, talle, color, cantidad, modalidad (minorista/mayorista), precio y URL con slug público; validación clara de mínimos mayoristas; registro confiable de `WHATSAPP_CLICK` sin demorar la apertura.
- **Retención y prueba social:** modo invitado limpio desde 0 + fusión al crear cuenta; reseñas con etiquetas rápidas; métricas de ROI claras en `/panel-local` (visitas y clics a WhatsApp) para justificar la renovación mensual.
- **Alta y operación:** flujo `/sumate` con precio/alias dinámicos y subida de comprobante legible desde `/admin`, recuperación de contraseña y control total desde Superadmin.

### Perfil B — POS Multi-Tenant con Facturación Electrónica AFIP / ARCA
- **Velocidad de mostrador:** flujo de venta usable con teclado y lector de código de barras en pocos segundos, búsqueda instantánea por SKU/código/nombre, cálculo exacto de vuelto y medios de pago combinados (efectivo, transferencia, débito, crédito, cuenta corriente).
- **Facturación electrónica ARCA / AFIP:** validación estricta de CUIT/DNI, condición ante IVA (Responsable Inscripto, Monotributo, Consumidor Final), tipo de comprobante correcto (`A`, `B`, `C`, Nota de Crédito), numeración correlativa sin saltos, almacenamiento seguro de certificados/claves fiscales por tenant, generación de QR oficial de AFIP/ARCA en ticket/PDF y **manejo de contingencia** si los servidores de ARCA demoran o caen (sin perder la venta ni duplicar CAE).
- **Caja, turnos y stock:** apertura/arqueo/cierre de caja por turno con diferencia declarada vs. esperada, permisos para descuentos/anulaciones (evitar robo hormiga), movimientos de stock atómicos (venta, devolución, ajuste, compra a proveedor) y alertas de stock mínimo.
- **Aislamiento multi-tenant:** verificación absoluta de que certificados fiscales, clientes, precios, stock y cajas de un comercio jamás sean accesibles por otro.

### Perfil C — Gestión Multi-Sucursal de Agencias (ej. Lotería de la Ciudad)
- **Operación diaria por turno y sucursal:** carga ágil de recaudación, premios pagados, extractos/sorteos, transferencias y gastos por turno/cajero con cálculo automático de saldo a rendir.
- **Control antifraude y trazabilidad inmutable:** audit log obligatorio de cada carga, edición o anulación (quién, cuándo, valor anterior y nuevo); bloqueo de cierres aprobados para que un cajero no pueda alterar un turno ya rendido sin autorización de encargado/dueño.
- **Vista consolidada para el dueño multi-sucursal:** tablero en tiempo real comparando sucursales (recaudación diaria/semanal/mensual, diferencias de caja, alertas de faltantes o cierres sin cargar) y liquidaciones listas para exportar.
- **Usabilidad para operadores reales:** pantallas claras, números grandes legibles, atajos numéricos y validaciones que eviten errores de tipeo (ej. alerta si un monto cargado supera por mucho el promedio histórico).

### Perfil D — CRM / Gestión de Clientes, Saldos y Operaciones Sensibles (ej. CRM Prisma / Casino)
- **Integridad financiera (Ledger inmutable):** toda carga, retiro, bono o ajuste debe registrarse como asiento contable inmutable (nunca sobrescribir un saldo sin historial) y ejecutarse dentro de transacciones atómicas con bloqueo para impedir doble acreditación o doble retiro (race conditions).
- **Seguridad operativa y antifraude:** segregación estricta de roles (operador vs. supervisor vs. admin), límites diarios por operador, registro de IP/dispositivo/timestamp en acciones sensibles, prevención de exportación masiva no autorizada de la base de clientes/teléfonos.
- **Blindaje de acceso:** subdominios/paneles protegidos, cero exposición en buscadores, rate limiting estricto, 2FA/contraseñas robustas y respaldo frecuente encriptado.

---

## MÓDULO 13 — FORMATO OBLIGATORIO DEL REPORTE Y PROTOCOLO DE CIERRE

Entregá siempre el reporte con esta estructura exacta (directo, sin relleno y 100% accionable):

### 1. Resumen Ejecutivo, Entendimiento del Negocio y Semáforo
- **Negocio y stack detectados** + comandos/flujos realmente verificados.
- **Semáforo de madurez:** `% listo para Demo` | `% listo para Producción y Venta` (detallando los bloqueadores reales).
- **Conteo de hallazgos:** `CRÍTICO`, `ALTO`, `MEDIO`, `BAJO`, `MEJORA DE NEGOCIO`.

### 2. Matriz de Hallazgos Técnicos y de Uso (QA)

| ID | Severidad | Módulo | Ubicación / Flujo | Problema e Impacto Real | Solución Concreta | Estado |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `NEG-01` | CRÍTICO | Módulo 11/12 | `ruta o archivo:línea` | Descripción exacta de qué falla o frena al negocio | Cambio exacto requerido | Pendiente / Corregido |

### 3. Auditoría de Producto: Qué Mejorar, Qué Agregar y Qué Simplificar
- **Para cerrar ventas más rápido:** 3 a 5 mejoras concretas de negocio.
- **Para facilitar el uso diario (todo público):** fricciones UX detectadas y cómo resolverlas.
- **Lo que sobra o conviene simplificar:** pantallas o campos innecesarios.

### 4. Plan de Acción en 3 Horizontes
- **Antes de mostrar / vender (inmediato):** `CRÍTICO` + `ALTO`.
- **Primera semana en producción:** `MEDIO` + automatizaciones clave.
- **Evolución (backlog):** `BAJO` + diferenciales de producto.

### 5. Evidencia de Verificación (obligatorio en MODO B)
- Resultado real (código de salida) de Typecheck, Linter, Build de producción y Tests.
- Lista de archivos modificados y plan de rollback si hubo migraciones.
