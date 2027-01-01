/**
 * Controla en qué rutas aplica el tema global Claro/Oscuro (por defecto Modo Claro en todo el sitio)
 * y en qué rutas aplica el color personalizado del comercio (`#tenant-dashboard-root`).
 *
 * Las webs públicas con tema propio del comercio (`/carta/[slug]`, `/tienda/[slug]`,
 * `/reservas/[slug]`, `/pos/[slug]`, `/pedido-rapido/...`, `/visor-cliente`) quedan aisladas
 * para no interferir con sus propios estilos.
 */
const STANDALONE_THEMED_PREFIXES = [
  '/carta/',
  '/tienda/',
  '/reservas/',
  '/pos/',
  '/pedido-rapido/',
];

const PUBLIC_MARKETING_OR_AUTH_PATHS = new Set([
  '/',
  '/login',
  '/signup',
  '/forgot-password',
  '/reset-password',
  '/pricing',
  '/pos-por-rubro',
  '/contacto',
  '/sobre-nosotros',
  '/terminos',
  '/privacidad',
  '/offline',
  '/401',
  '/403',
]);

/**
 * Devuelve `true` si la ruta participa del tema global Claro/Oscuro (persistente en localStorage).
 */
export function isTenantLightModeAllowed(pathname: string | null | undefined): boolean {
  if (!pathname) return true;
  if (pathname === '/visor-cliente') return false;
  for (const prefix of STANDALONE_THEMED_PREFIXES) {
    if (pathname.startsWith(prefix) && pathname.length > prefix.length) return false;
  }
  return true;
}

/**
 * Devuelve `true` solo dentro del panel autenticado del comercio (para que el color personalizado
 * del comercio `--color-gold*` nunca afecte el landing, login, registro ni platform).
 */
export function isTenantAccentAllowed(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  if (!isTenantLightModeAllowed(pathname)) return false;
  if (PUBLIC_MARKETING_OR_AUTH_PATHS.has(pathname)) return false;
  if (pathname.startsWith('/platform')) return false;
  return true;
}
