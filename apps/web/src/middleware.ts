import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

/** Rutas que NO requieren autenticación */
const PUBLIC_PATHS = [
  '/login',
  '/signup',
  '/forgot-password',
  '/reset-password',
  '/pos-por-rubro',
  '/pricing',
  '/contacto',
  '/sobre-nosotros',
  '/terminos',
  '/privacidad',
];

/** Rutas de plataforma que no requieren autenticación */
const PUBLIC_PLATFORM_PATHS = ['/platform/login'];

/** Rutas que SIEMPRE son accesibles (assets, PWA, etc.) */
const ALWAYS_ALLOWED = ['/_next', '/favicon.ico', '/api', '/backend-api', '/icons', '/screenshots', '/manifest.webmanifest', '/sw.js', '/offline', '/403', '/401'];
const STATIC_ASSET_RE = /\.(png|jpe?g|gif|webp|svg|ico|js|css|json|webmanifest|woff2?|ttf|map)$/i;

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Permitir siempre los recursos estáticos y la API
  if (ALWAYS_ALLOWED.some((p) => pathname.startsWith(p)) || STATIC_ASSET_RE.test(pathname)) {
    return NextResponse.next();
  }

  // ── Rutas de plataforma (Super Admin) ──────────────────────────────────
  if (pathname.startsWith('/platform')) {
    // Login de plataforma es público
    if (PUBLIC_PLATFORM_PATHS.some((p) => pathname.startsWith(p))) {
      return NextResponse.next();
    }

    const platformToken =
      request.cookies.get('sm_platform_session')?.value ||
      request.cookies.get('platform_token')?.value;
    if (!platformToken) {
      const loginUrl = new URL('/platform/login', request.url);
      return NextResponse.redirect(loginUrl);
    }
    return NextResponse.next();
  }

  // ── Rutas de tenant (comercios) ────────────────────────────────────────
  const hasSession = Boolean(
    request.cookies.get('sm_logged_in')?.value ||
    request.cookies.get('sm_session')?.value ||
    request.cookies.get('auth_token')?.value,
  );

  // Raíz: autenticado → dashboard, anónimo → landing page (no redirigir)
  if (pathname === '/') {
    if (hasSession) return NextResponse.redirect(new URL('/dashboard', request.url));
    return NextResponse.next(); // muestra landing page
  }

  // Si viene de cerrar sesión (?logged_out=1), nunca rebotar al dashboard y asegurar borrado de cookies
  if (pathname === '/login' && request.nextUrl.searchParams.get('logged_out') === '1') {
    const res = NextResponse.next();
    res.cookies.delete('sm_logged_in');
    res.cookies.delete('sm_session');
    res.cookies.delete('auth_token');
    return res;
  }

  // Si ya está autenticado y va al login → dashboard
  if (pathname === '/login' && hasSession) {
    return NextResponse.redirect(new URL('/dashboard', request.url));
  }

  // Rutas protegidas: requieren sesión (/pos/<rubro>, /carta/<slug>, /tienda/<slug>, /reservas/<slug>, /visor-cliente y /pedido-rapido/<token> son públicas)
  const isRubroMarketing = pathname.startsWith('/pos/') && pathname.length > 5;
  const isPublicCarta    = pathname.startsWith('/carta/') && pathname.length > 7;
  const isPublicTienda   = pathname.startsWith('/tienda/') && pathname.length > 8;
  const isPublicReservas = pathname.startsWith('/reservas/') && pathname.length > 10;
  const isPublicClaim    = pathname.startsWith('/pedido-rapido/') && pathname.length > 15;
  const isPublicProveedor = pathname.startsWith('/proveedor/') && pathname.length > 11;
  const isPublicVisor    = pathname === '/visor-cliente' || pathname.startsWith('/visor-cliente/');
  const isPublic =
    isRubroMarketing ||
    isPublicCarta ||
    isPublicProveedor ||
    isPublicTienda ||
    isPublicReservas ||
    isPublicClaim ||
    isPublicVisor ||
    PUBLIC_PATHS.some((p) => pathname.startsWith(p));
  if (!isPublic && !hasSession) {
    const loginUrl = new URL('/login', request.url);
    loginUrl.searchParams.set('from', pathname);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|backend-api/|favicon\\.ico|icons/|.*\\.(?:png|jpg|jpeg|gif|webp|svg|ico|webmanifest)$).*)'],
};
