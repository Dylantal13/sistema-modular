'use client';

import { toast } from 'sonner';

const GUARD_SYMBOL = Symbol.for('sm.offlineToastGuardInstalled');

/**
 * Patrones de toasts de error de carga automática que resultan redundantes
 * cuando el equipo está sin conexión a internet.
 * Los mensajes por acciones manuales que requieren internet (ej. QR Mercado Pago,
 * bloqueos de equipo, validaciones de formulario) siguen mostrándose normalmente.
 */
const OFFLINE_NOISE_PATTERNS = [
  /^(error al cargar|no se pudo cargar|no se pudieron cargar|error al obtener|no se pudo obtener|no se pudieron obtener)/i,
  /^(network error|failed to fetch|error de red|error de conexi[oó]n)/i,
  /(verific[aá] la conexi[oó]n|sin respuesta del servidor)/i,
];

function isOfflineLoadNoise(message: unknown): boolean {
  if (typeof message !== 'string') return false;
  const trimmed = message.trim();
  return OFFLINE_NOISE_PATTERNS.some((re) => re.test(trimmed));
}

export function installOfflineToastGuard(): void {
  if (typeof window === 'undefined') return;
  const target = toast as unknown as Record<PropertyKey, unknown>;
  if (target[GUARD_SYMBOL]) return;

  try {
    const originalError = toast.error.bind(toast);
    (toast as unknown as { error: typeof toast.error }).error = ((message, data) => {
      if (typeof navigator !== 'undefined' && !navigator.onLine && isOfflineLoadNoise(message)) {
        return '';
      }
      return originalError(message, data);
    }) as typeof toast.error;
    target[GUARD_SYMBOL] = true;
  } catch {
    // Si la exportación de sonner fuera no-escribible en algún entorno, ignorar sin romper
  }
}
