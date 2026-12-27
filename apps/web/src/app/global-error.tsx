'use client';

import { useEffect } from 'react';
import { captureWebException } from '@/lib/sentry';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    captureWebException(error, { boundary: 'GlobalError', digest: error?.digest });
  }, [error]);
  return (
    <html lang="es">
      <body style={{ background: '#0a0d14', color: '#f8fafc', fontFamily: 'sans-serif', display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', padding: 24 }}>
        <div style={{ maxWidth: 420, textAlign: 'center', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 16, padding: 24 }}>
          <h1 style={{ fontSize: 20, fontWeight: 700, marginBottom: 8 }}>Algo salió mal</h1>
          <p style={{ fontSize: 13, opacity: 0.75, marginBottom: 16 }}>
            Ocurrió un error inesperado al cargar la aplicación.
          </p>
          <button
            type="button"
            onClick={reset}
            style={{ background: '#c9a227', color: '#0a0d14', fontWeight: 700, border: 'none', borderRadius: 10, padding: '10px 18px', cursor: 'pointer' }}
          >
            Recargar pantalla
          </button>
        </div>
      </body>
    </html>
  );
}
