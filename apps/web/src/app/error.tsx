'use client';

import { useEffect } from 'react';
import ErrorStatusView from '@/components/ui/ErrorStatusView';

export default function AppErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('[Prisma POS Error]', error);
  }, [error]);

  return (
    <ErrorStatusView
      code={500}
      title="Ocurrió un problema inesperado"
      description="No pudimos cargar esta pantalla en este momento. Tus datos están seguros."
      hint="Tocá Reintentar para recargar la vista. Si el problema persiste, volvé al inicio o cerrá y abrí la aplicación."
      referenceId={error?.digest}
      primaryAction={{ label: 'Reintentar', onClick: () => reset(), icon: 'retry' }}
    />
  );
}
