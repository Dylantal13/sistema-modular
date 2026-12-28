/**
 * Resuelve la URL base de la API.
 *
 * En el navegador usa el proxy same-origin `/backend-api` (rewrite de Next.js),
 * lo que convierte las cookies `HttpOnly` (`sm_session` / `sm_platform_session`)
 * en cookies 100% first-party (`SameSite=Lax`). Esto evita que Brave Shields,
 * Safari ITP o Firefox Strict bloqueen la sesión o las conexiones SSE, y elimina
 * los preflights CORS en cada mutación.
 */
export function getApiBaseUrl(): string {
  if (typeof window !== 'undefined') {
    return '/backend-api';
  }
  return (
    process.env.INTERNAL_API_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:4000/api'
  ).replace(/\/+$/, '');
}
