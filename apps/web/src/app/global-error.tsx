'use client';

import { useEffect } from 'react';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('[Prisma POS GlobalError]', error);
  }, [error]);

  return (
    <html lang="es">
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          backgroundColor: '#090d16',
          color: '#f1f5f9',
          fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '16px',
        }}
      >
        <div
          style={{
            width: '100%',
            maxWidth: '420px',
            backgroundColor: '#0f1624',
            border: '1px solid #1e293b',
            borderRadius: '16px',
            padding: '28px',
            boxShadow: '0 24px 48px rgba(0,0,0,0.45)',
            textAlign: 'center',
          }}
        >
          <div
            style={{
              display: 'inline-block',
              padding: '4px 10px',
              borderRadius: '8px',
              backgroundColor: 'rgba(244,63,94,0.15)',
              border: '1px solid rgba(244,63,94,0.35)',
              color: '#fda4af',
              fontSize: '12px',
              fontWeight: 700,
              marginBottom: '16px',
            }}
          >
            Error 500 · Prisma POS
          </div>
          <h1 style={{ fontSize: '20px', fontWeight: 700, margin: '0 0 8px', color: '#ffffff' }}>
            Algo salió mal al cargar la aplicación
          </h1>
          <p style={{ fontSize: '14px', color: '#cbd5e1', lineHeight: 1.5, margin: '0 0 20px' }}>
            Ocurrió un error inesperado en esta vista. Tus ventas e información siguen guardadas de forma segura.
          </p>
          {error?.digest && (
            <p style={{ fontSize: '11px', color: '#64748b', fontFamily: 'monospace', margin: '0 0 18px' }}>
              Referencia: {error.digest}
            </p>
          )}
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'center' }}>
            <button
              type="button"
              onClick={() => reset()}
              style={{
                flex: 1,
                padding: '10px 16px',
                borderRadius: '12px',
                border: 'none',
                backgroundColor: '#fbbf24',
                color: '#090d16',
                fontWeight: 700,
                fontSize: '14px',
                cursor: 'pointer',
              }}
            >
              Reintentar
            </button>
            <button
              type="button"
              onClick={() => {
                window.location.href = '/dashboard';
              }}
              style={{
                padding: '10px 16px',
                borderRadius: '12px',
                border: '1px solid #334155',
                backgroundColor: '#1e293b',
                color: '#e2e8f0',
                fontWeight: 600,
                fontSize: '14px',
                cursor: 'pointer',
              }}
            >
              Ir al Inicio
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
