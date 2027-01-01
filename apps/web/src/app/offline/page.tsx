'use client';

import { useEffect, useState } from 'react';
import { WifiOff, RefreshCw, ArrowLeft, AlertTriangle, CheckCircle2 } from 'lucide-react';

export default function OfflinePage() {
  const [isOnline, setIsOnline] = useState(false);
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    const updateStatus = () => {
      const online = typeof navigator !== 'undefined' ? navigator.onLine : false;
      setIsOnline(online);
      if (online) {
        setTimeout(() => {
          window.location.replace('/dashboard');
        }, 800);
      }
    };

    updateStatus();
    window.addEventListener('online', updateStatus);
    window.addEventListener('offline', updateStatus);
    return () => {
      window.removeEventListener('online', updateStatus);
      window.removeEventListener('offline', updateStatus);
    };
  }, []);

  const handleRetry = () => {
    setRetrying(true);
    window.location.reload();
  };

  return (
    <main className="offline-shell">
      <style>{`
        .offline-shell {
          min-height: 100dvh;
          width: 100%;
          box-sizing: border-box;
          margin: 0;
          padding: 24px 16px;
          display: flex;
          align-items: center;
          justify-content: center;
          font-family: 'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
          color: #f1f5f9;
          background:
            radial-gradient(680px 380px at 50% -10%, rgba(245, 186, 70, 0.14), transparent 65%),
            radial-gradient(520px 320px at 85% 110%, rgba(56, 189, 248, 0.10), transparent 60%),
            #090d16;
          -webkit-font-smoothing: antialiased;
        }
        .offline-card {
          width: 100%;
          max-width: 440px;
          box-sizing: border-box;
          border-radius: 24px;
          border: 1px solid rgba(255, 255, 255, 0.10);
          background: linear-gradient(180deg, rgba(17, 24, 39, 0.96) 0%, rgba(12, 18, 30, 0.98) 100%);
          box-shadow: 0 24px 64px rgba(0, 0, 0, 0.55), 0 0 0 1px rgba(245, 186, 70, 0.06);
          padding: 32px 28px;
          display: flex;
          flex-direction: column;
          gap: 20px;
        }
        .offline-brand {
          display: flex;
          flex-direction: column;
          align-items: center;
          text-align: center;
          gap: 12px;
        }
        .offline-logo-box {
          width: 68px;
          height: 68px;
          border-radius: 18px;
          background: #090d16;
          border: 1px solid rgba(255, 255, 255, 0.12);
          box-shadow: 0 10px 24px rgba(0, 0, 0, 0.45);
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 10px;
          box-sizing: border-box;
        }
        .offline-logo {
          width: 100%;
          height: 100%;
          object-fit: contain;
          border-radius: 10px;
          display: block;
        }
        .offline-eyebrow {
          margin: 0;
          font-size: 11px;
          font-weight: 700;
          letter-spacing: 0.14em;
          text-transform: uppercase;
          color: #818cf8;
        }
        .offline-status-pill {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 5px 12px;
          border-radius: 999px;
          font-size: 12px;
          font-weight: 600;
          border: 1px solid rgba(244, 63, 94, 0.35);
          background: rgba(244, 63, 94, 0.12);
          color: #fda4af;
        }
        .offline-status-pill.is-online {
          border-color: rgba(16, 185, 129, 0.35);
          background: rgba(16, 185, 129, 0.12);
          color: #6ee7b7;
        }
        .offline-title {
          margin: 0;
          font-size: 22px;
          line-height: 1.25;
          font-weight: 800;
          color: #ffffff;
          letter-spacing: -0.01em;
        }
        .offline-desc {
          margin: 0;
          font-size: 14px;
          line-height: 1.6;
          color: #cbd5e1;
          text-align: center;
        }
        .offline-tip {
          border-radius: 16px;
          border: 1px solid rgba(99, 102, 241, 0.35);
          background: rgba(99, 102, 241, 0.12);
          padding: 14px 16px;
          display: flex;
          align-items: flex-start;
          gap: 12px;
        }
        .offline-tip-icon {
          width: 20px;
          height: 20px;
          color: #818cf8;
          flex-shrink: 0;
          margin-top: 2px;
        }
        .offline-tip-body {
          display: flex;
          flex-direction: column;
          gap: 4px;
          font-size: 12.5px;
          line-height: 1.5;
          color: rgba(254, 243, 199, 0.88);
        }
        .offline-tip-title {
          margin: 0;
          font-weight: 700;
          color: #a5b4fc;
          font-size: 13px;
        }
        .offline-tip-text {
          margin: 0;
        }
        .offline-actions {
          display: flex;
          flex-direction: row;
          gap: 10px;
          margin-top: 4px;
        }
        .offline-btn-primary {
          flex: 1;
          height: 44px;
          border-radius: 12px;
          border: none;
          background: #6366f1;
          color: #ffffff;
          font-size: 14px;
          font-weight: 700;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          padding: 0 16px;
          transition: background-color 0.15s ease, transform 0.1s ease, opacity 0.15s ease;
        }
        .offline-btn-primary:hover:not(:disabled) {
          background: #fbca65;
        }
        .offline-btn-primary:active:not(:disabled) {
          transform: scale(0.99);
        }
        .offline-btn-primary:disabled {
          opacity: 0.65;
          cursor: wait;
        }
        .offline-btn-secondary {
          height: 44px;
          border-radius: 12px;
          border: 1px solid rgba(255, 255, 255, 0.16);
          background: rgba(255, 255, 255, 0.05);
          color: #e2e8f0;
          font-size: 14px;
          font-weight: 600;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          padding: 0 16px;
          transition: background-color 0.15s ease, border-color 0.15s ease;
        }
        .offline-btn-secondary:hover {
          background: rgba(255, 255, 255, 0.10);
          border-color: rgba(255, 255, 255, 0.25);
        }
        @keyframes offline-spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        .offline-spin {
          animation: offline-spin 1s linear infinite;
        }
        @media (max-width: 480px) {
          .offline-card {
            padding: 26px 20px;
          }
          .offline-actions {
            flex-direction: column;
          }
        }
      `}</style>

      <section className="offline-card" aria-live="polite">
        <div className="offline-brand">
          <div className="offline-logo-box">
            <img
              src="/icons/icon-192.png"
              alt="Prisma POS"
              className="offline-logo"
            />
          </div>

          <p className="offline-eyebrow">Prisma POS</p>

          <span className={`offline-status-pill ${isOnline ? 'is-online' : ''}`}>
            {isOnline ? (
              <>
                <CheckCircle2 width={14} height={14} />
                Conexión recuperada
              </>
            ) : (
              <>
                <WifiOff width={14} height={14} />
                Sin conexión
              </>
            )}
          </span>

          <h1 className="offline-title">
            {isOnline ? 'Volviste a estar en línea' : 'Sin conexión a internet'}
          </h1>
        </div>

        <p className="offline-desc">
          {isOnline
            ? 'Ya restablecimos la conexión con el servidor. Redirigiendo a tu panel automáticamente…'
            : 'No pudimos conectar con el servidor de Prisma POS. Verificá tu red Wi-Fi o datos móviles e intentá nuevamente.'}
        </p>

        {!isOnline && (
          <div className="offline-tip">
            <AlertTriangle className="offline-tip-icon" />
            <div className="offline-tip-body">
              <p className="offline-tip-title">Recomendación para comercios con varios equipos</p>
              <p className="offline-tip-text">
                Cuando hay cortes de internet, se recomienda que{' '}
                <strong style={{ color: '#ffffff' }}>solo un equipo (PC, tablet o celular)</strong>{' '}
                opere a la vez para evitar errores de sincronización o diferencias de stock.
              </p>
            </div>
          </div>
        )}

        <div className="offline-actions">
          <button
            type="button"
            onClick={handleRetry}
            disabled={retrying}
            className="offline-btn-primary"
          >
            <RefreshCw width={16} height={16} className={retrying ? 'offline-spin' : ''} />
            {retrying ? 'Reintentando…' : 'Reintentar conexión'}
          </button>
          <button
            type="button"
            onClick={() => window.history.back()}
            className="offline-btn-secondary"
          >
            <ArrowLeft width={16} height={16} />
            Volver
          </button>
        </div>
      </section>
    </main>
  );
}
