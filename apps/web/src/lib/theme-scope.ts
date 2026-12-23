/**
 * Rutas públicas / plataforma / carta pública donde el tema del sitio debe permanecer SIEMPRE
 * en Modo Oscuro (o manejar su propio tema independiente como Carta Pública `/carta/[slug]`).
 * El Modo Claro elegido por el usuario aplica exclusivamente dentro del panel del comercio.
 */
const DARK_ONLY_EXACT_PATHS = new Set([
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
  '/visor-cliente',
  '/401',
  '/403',
]);

export function isTenantLightModeAllowed(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  if (DARK_ONLY_EXACT_PATHS.has(pathname)) return false;
  if (pathname.startsWith('/platform')) return false;
  if (pathname.startsWith('/carta/') && pathname.length > 7) return false;
  if (pathname.startsWith('/tienda/') && pathname.length > 8) return false;
  if (pathname.startsWith('/reservas/') && pathname.length > 10) return false;
  if (pathname.startsWith('/pos/') && pathname.length > 5) return false;
  if (pathname.startsWith('/pedido-rapido/')) return false;
  return true;
}
