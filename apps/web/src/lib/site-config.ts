/**
 * Configuración centralizada de dominio y marca pública de Prisma POS.
 * Para migrar de dominio en el futuro, solo cambiá la variable de entorno
 * `NEXT_PUBLIC_SITE_URL` (o el fallback de abajo) y se actualiza todo el sitio.
 */
export const SITE_NAME = 'Prisma POS';

export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL || 'https://pos.crmprisma.com.ar'
).replace(/\/+$/, '');

export const SITE_DOMAIN = SITE_URL.replace(/^https?:\/\//, '');
