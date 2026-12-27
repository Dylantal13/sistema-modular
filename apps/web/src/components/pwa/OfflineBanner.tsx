'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { WifiOff, X } from 'lucide-react';
import { toast } from 'sonner';
import { useConnectivityStatus } from '@/hooks/useConnectivityStatus';

export default function OfflineBanner() {
  const pathname = usePathname();
  const { isOnline } = useConnectivityStatus();
  const wasOfflineRef = useRef(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (!isOnline) {
      wasOfflineRef.current = true;
    } else if (wasOfflineRef.current) {
      wasOfflineRef.current = false;
      setDismissed(false);
      toast.success('Conexión a internet recuperada');
    }
  }, [isOnline]);

  // En /pos se muestra el banner específico del equipo offline para evitar carteles duplicados
  if (isOnline || dismissed || pathname === '/pos') return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex-shrink-0 bg-amber-500/15 border-b border-amber-500/30 px-3 sm:px-4 py-2 flex items-center justify-between gap-2 text-xs text-amber-200"
    >
      <div className="flex items-center justify-center gap-2 flex-1 min-w-0">
        <WifiOff className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />
        <p className="leading-snug">
          <strong className="font-semibold text-amber-300">Sin conexión a internet.</strong>{' '}
          Se recomienda mantener solo un equipo activo hasta recuperar la señal para evitar errores de sincronización.
        </p>
      </div>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label="Cerrar aviso sin conexión"
        title="Cerrar aviso"
        className="p-1 rounded-md text-amber-300/75 hover:text-amber-100 hover:bg-amber-400/15 transition-colors flex-shrink-0"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
