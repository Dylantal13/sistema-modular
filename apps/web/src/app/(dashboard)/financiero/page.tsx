'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

/**
 * Finanzas fue unificado con Estadísticas (/stats?tab=finanzas).
 * Mantenemos esta ruta como redirección limpia para no romper accesos previos.
 */
export default function FinancialRedirectPage() {
  const router = useRouter();
  useEffect(() => {
    router.replace('/stats?tab=finanzas');
  }, [router]);

  return (
    <div className="py-16 flex items-center justify-center">
      <div className="w-6 h-6 border-2 border-gold border-t-transparent rounded-full animate-spin" />
    </div>
  );
}
