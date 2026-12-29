'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

/**
 * Cuenta Corriente fue integrada como segunda pestaña dentro de Clientes (/clientes?tab=cuenta-corriente).
 * Mantenemos esta ruta como redirección limpia para no romper accesos directos previos.
 */
export default function CreditAccountRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace('/stats#deudores');
  }, [router]);

  return (
    <div className="py-16 flex items-center justify-center">
      <div className="w-6 h-6 border-2 border-gold border-t-transparent rounded-full animate-spin" />
    </div>
  );
}
