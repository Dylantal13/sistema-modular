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

## 3. Aislamiento de estilos y arquitectura
- **Nunca** escribir variables CSS personalizadas del comercio (`--color-gold*`) sobre `:root` / `document.documentElement`; siempre aplicarlas únicamente sobre `#tenant-dashboard-root` para no afectar landing, login, registro, carta pública ni platform.
- Respetar el motor centralizado de colores (`apps/web/src/lib/color-system.ts`) y verificar contraste legible en ambos temas (Claro y Oscuro), incluidos los estados `:hover` y `:active`.

## 4. Listas desplegables (OBLIGATORIO — nunca `<select>` nativo)
- **Nunca** usar elementos HTML nativos `<select>` / `<option>` en `apps/web` (ni en el panel del comercio, ni en modales, ni en `/platform`, ni en páginas públicas), porque el popup nativo del navegador rompe el diseño del sitio.
- Usar siempre `CustomSelect` (o `CustomMultiSelect` para selección múltiple) desde `@/components/ui/CustomSelect`, pasando `options: SelectOption[]`, `value`, `onChange` y `buttonClassName` si necesitás ajustar padding/tamaño/ancho compacto.
- Al revisar o crear cualquier pantalla/modal con selectores, confirmar con `git grep -n "<select\b" apps/web/src` que no queden `<select>` nativos.

## 5. Textos largos en campos, pestañas, tarjetas y placeholders (OBLIGATORIO — desplazamiento suave)
- **Cuando un texto de una sola línea no entra en su contenedor** (pestañas, chips, badges, botones compactos, opciones de tarjetas, etiquetas o **placeholders de inputs / buscadores** en mobile), **no dejarlo cortado con `truncate` / `...` si impide leerlo**.
- Usar el componente reutilizable `MarqueeText` desde `@/components/ui/MarqueeText` (`<MarqueeText text="..." />`) para textos y etiquetas, y **`MarqueeInput`** desde `@/components/ui/MarqueeText` para buscadores e inputs con placeholders largos: ambos miden automáticamente si el texto desborda y aplican la animación de desplazamiento suave (`.sm-marquee-active`) solo cuando hace falta.
- En contenedores flex/grid que envuelvan textos largos o `MarqueeText`, incluir siempre `min-w-0` para evitar desbordes horizontales en mobile.
- En modales con pestañas (formularios multi-paso), usar altura fija estable (`h-[90dvh] sm:h-[680px] max-h-[92dvh]`) con cuerpo scrolleable (`flex-1 overflow-y-auto`) para que el modal no salte ni cambie de tamaño al cambiar de pestaña.
