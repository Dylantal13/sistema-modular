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
    <main className="min-h-screen bg-[#090d16] text-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-[#0f1624] p-6 sm:p-8 shadow-2xl space-y-6">
        {/* Marca */}
        <div className="flex flex-col items-center text-center gap-3">
          <div className="w-16 h-16 rounded-2xl bg-[#090d16] border border-slate-800 flex items-center justify-center p-2.5 shadow-lg">
            <img
              src="/icons/icon-192.png"
              alt="Prisma POS"
              className="w-full h-full object-contain rounded-xl"
            />
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-amber-400/90">
              Prisma POS
            </p>
            <h1 className="text-xl font-bold text-white mt-1 flex items-center justify-center gap-2">
              {isOnline ? (
                <>
                  <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                  Conexión recuperada
                </>
              ) : (
                <>
                  <WifiOff className="w-5 h-5 text-rose-400" />
                  Sin conexión a internet
                </>
              )}
            </h1>
          </div>
        </div>

        {/* Explicación */}
        <p className="text-sm text-slate-300 text-center leading-relaxed">
          {isOnline
            ? 'Ya volviste a estar conectado. Redirigiendo a tu panel automáticamente…'
            : 'No pudimos conectar con el servidor de Prisma POS. Verificá tu red Wi-Fi o datos móviles e intentá nuevamente.'}
        </p>

        {/* Recomendación multi-equipo pedida */}
        {!isOnline && (
          <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-3.5 flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-400 flex-shrink-0 mt-0.5" />
            <div className="text-xs text-amber-100/90 leading-relaxed space-y-1">
              <p className="font-semibold text-amber-300">
                Recomendación para comercios con varios equipos
              </p>
              <p>
                Cuando hay cortes de internet, se recomienda que{' '}
                <strong className="text-white">solo un equipo (PC, tablet o celular)</strong>{' '}
                opere a la vez para evitar errores de sincronización o diferencias de stock.
              </p>
            </div>
          </div>
        )}

        {/* Acciones */}
        <div className="flex flex-col sm:flex-row gap-2.5">
          <button
            type="button"
            onClick={handleRetry}
            disabled={retrying}
            className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-semibold text-sm transition-colors disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 ${retrying ? 'animate-spin' : ''}`} />
            {retrying ? 'Reintentando…' : 'Reintentar conexión'}
          </button>
          <button
            type="button"
            onClick={() => window.history.back()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-700 bg-slate-800/60 hover:bg-slate-800 text-slate-200 font-medium text-sm transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Volver
          </button>
        </div>
      </div>
    </main>
  );
}
