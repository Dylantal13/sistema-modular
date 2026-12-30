---
description: Reglas permanentes del repositorio Sistema Modular (actualización automática de CHANGELOG.md en cada push y buenas prácticas de deploy).
---

# Reglas del Workspace — Sistema Modular

## 1. Actualización automática de `CHANGELOG.md` en cada push (OBLIGATORIO)
- **Siempre que realices un `git push` (o prepares un commit para pushear)**, debés actualizar automáticamente `CHANGELOG.md` en la raíz del proyecto **sin que el usuario tenga que pedírtelo**.
- Incluí la actualización de `CHANGELOG.md` dentro del mismo commit (o en un commit inmediato si el push ya tenía hash confirmado) siguiendo este formato:
  - Agrupar bajo el encabezado de la fecha del día (`## YYYY-MM-DD`, más reciente arriba).
  - Por cada push/commit, agregar una entrada con:
    - `### \`<hash o título>\` (HH:MM) — <Resumen claro>`
    - Viñetas concisas explicando **qué se cambió, por qué y cómo afecta al flujo del negocio**.
    - Lista de **Archivos** modificados.
  - Si un cambio modifica alguna decisión de arquitectura importante (caché, rutas, DB, tema/colores, permisos, deploy), actualizar también la sección **"Arquitectura clave vigente"** al principio de `CHANGELOG.md` para que cualquier nuevo chat tenga el contexto exacto al instante.

## 2. Verificación y limpieza antes de pushear
- Correr siempre `npx tsc --noEmit` en `apps/web` y/o `apps/api` según qué partes se hayan modificado antes de commitear y pushear.
- **Nunca** commitear `apps/web/tsconfig.tsbuildinfo`, archivos `.env` ni secretos. En Windows PowerShell 5.1, limpiar con `git checkout -- apps/web/tsconfig.tsbuildinfo 2>$null` antes del `git add`.
- Recordar que la shell local es Windows PowerShell 5.1: no usar `&&` ni `||` (usar `;` y verificar `$LASTEXITCODE`), y entrecomillar rutas con `(dashboard)` o `[slug]`.

## 3. Aislamiento de estilos, Modo Claro y arquitectura (OBLIGATORIO)
- **Nunca** escribir variables CSS personalizadas del comercio (`--color-gold*`) sobre `:root` / `document.documentElement`; siempre aplicarlas únicamente sobre `#tenant-dashboard-root` para no afectar landing, login, registro, carta pública ni platform.
- Respetar el motor centralizado de colores (`apps/web/src/lib/color-system.ts`) y verificar contraste legible en ambos temas (Claro y Oscuro), incluidos los estados `:hover` y `:active`.
- **Reglas estrictas para Modo Claro (`html.light` en `apps/web/src/app/globals.css`):**
  1. **Usar SOLO opacidades soportadas por `globals.css`:** para fondos semánticos usar siempre `/10` o `/15` (ej. `bg-sky-500/15`, `bg-emerald-500/15`, `bg-indigo-500/15`, `bg-amber-500/15`, `bg-violet-500/15`, `bg-gold/10`, `bg-gold/15`). **Nunca** inventar opacidades intermedias como `/8`, `/12` o `/18` porque en `html.light` quedan transparentes sobre fondo blanco.
  2. **Botones secundarios (`Cancelar`, acciones neutras):** siempre incluir borde explícito (`border border-ivory/15`) junto a `bg-white/5 hover:bg-white/10`; nunca dejar un botón `bg-white/5` sin borde porque se pierde sobre tarjetas blancas.
  3. **Tarjetas KPI y cards con esquinas `rounded-2xl`:** usar bordes parejos de `1px` (`border border-ivory/15`). **Nunca** combinar `border-2` + `border-l-4` sobre `rounded-2xl` porque deforma las esquinas izquierdas y rompe la estética en Modo Claro.
  4. **Bloques de pasos/formularios neutros:** no usar `bg-amber-500/10` / naranja chillón para cajas de formulario normales (reservar ámbar solo para advertencias reales); preferir `bg-gold/10 border-gold/25` o `bg-navy/50 border-ivory/15`.
  5. **Inputs y autocompletado:** usar siempre `autoComplete` correcto (`current-password`, `new-password`, `off`) para que el navegador no rellene campos equivocados ni pinte fondos ajenos al tema.

## 4. Controles estilizados (OBLIGATORIO — nunca `<select>` ni `<input type="date">` nativos)
- **Listas desplegables:** **nunca** usar elementos HTML nativos `<select>` / `<option>` en `apps/web` (ni en el panel del comercio, ni en modales, ni en `/platform`, ni en páginas públicas), porque el popup nativo del navegador rompe el diseño del sitio. Usar siempre `CustomSelect` (o `CustomMultiSelect`) desde `@/components/ui/CustomSelect`.
- **Calendarios / selectores de fecha:** **nunca** usar `<input type="date">` ni `<input type="month">` nativos en pantallas nuevas o modificadas (el popup nativo de Chrome sale en inglés y con estilo ajeno al tema). Usar siempre `CustomDatePicker` desde `@/components/ui/CustomDatePicker` (portal en `#tenant-dashboard-root`, español argentino, soporte Modo Claro/Oscuro).
- **Cuadros de texto / buscadores / inputs:** estilizar siempre con los tokens del tema (`bg-navy` o `bg-navy-light`, `border border-ivory/15 focus:border-gold rounded-xl text-ivory`, usando `MarqueeInput` cuando el placeholder es largo) y respetar `autoComplete` + contraste en ambos temas.
- Al revisar o crear cualquier pantalla/modal con selectores, confirmar con `git grep -n "<select\b" apps/web/src` que no queden `<select>` nativos.

## 5. Textos largos en campos, pestañas, tarjetas y placeholders (OBLIGATORIO — desplazamiento suave)
- **Cuando un texto de una sola línea no entra en su contenedor** (pestañas, chips, badges, botones compactos, opciones de tarjetas, etiquetas o **placeholders de inputs / buscadores** en mobile), **no dejarlo cortado con `truncate` / `...` si impide leerlo**.
- Usar el componente reutilizable `MarqueeText` desde `@/components/ui/MarqueeText` (`<MarqueeText text="..." />`) para textos y etiquetas, y **`MarqueeInput`** desde `@/components/ui/MarqueeText` para buscadores e inputs con placeholders largos: ambos miden automáticamente si el texto desborda y aplican la animación de desplazamiento suave (`.sm-marquee-active`) solo cuando hace falta.
- En contenedores flex/grid que envuelvan textos largos o `MarqueeText`, incluir siempre `min-w-0` para evitar desbordes horizontales en mobile.
- En modales con pestañas (formularios multi-paso), usar altura fija estable (`h-[90dvh] sm:h-[680px] max-h-[92dvh]`) con cuerpo scrolleable (`flex-1 overflow-y-auto`) para que el modal no salte ni cambie de tamaño al cambiar de pestaña.

## 6. Verificación punta a punta, estados visuales y efectos colaterales (OBLIGATORIO)
Antes de dar por terminado cualquier cambio, verificar siempre sin que el usuario tenga que pedirlo:
1. **Punta a punta (Frontend → API → Zod/BD):** seguir el payload real hasta el endpoint que lo recibe (validaciones Zod, middlewares, permisos por rol, migraciones o defaults en BD) para asegurar que la funcionalidad realmente guarde y funcione de extremo a extremo.
2. **Todos los estados visuales:** revisar cómo queda el layout tanto en estado activo como desactivado/vacío (que no queden columnas fantasma ni botones flotando solos), en **mobile y desktop**, y en **Modo Claro y Modo Oscuro** (switches apagados visibles con `bg-ivory/20 border-ivory/25` y bolita blanca, pills con borde `border-ivory/15`, textos con contraste).
3. **Efectos colaterales en otros módulos:** buscar con `git grep` todos los lugares que consumen el mismo dato o regla de negocio (ej. Tienda Pública, Pedidos, Empleados, Planes Personalizados, SuperAdmin) para actualizarlos en conjunto y no dejar funcionalidades a medias.
