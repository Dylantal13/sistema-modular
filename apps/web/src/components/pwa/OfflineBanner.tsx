'use client';

import { useEffect, useRef } from 'react';
import { WifiOff } from 'lucide-react';
import { toast } from 'sonner';
import { useConnectivityStatus } from '@/hooks/useConnectivityStatus';

export default function OfflineBanner() {
  const { isOnline } = useConnectivityStatus();
  const wasOfflineRef = useRef(false);

  useEffect(() => {
    if (!isOnline) {
      wasOfflineRef.current = true;
    } else if (wasOfflineRef.current) {
      wasOfflineRef.current = false;
      toast.success('Conexión a internet recuperada');
    }
  }, [isOnline]);

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex-shrink-0 bg-amber-500/15 border-b border-amber-500/30 px-3 sm:px-4 py-2 flex items-center justify-center gap-2 text-xs text-amber-200"
    >
      <WifiOff className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />
      <p className="leading-snug">
        <strong className="font-semibold text-amber-300">Sin conexión a internet.</strong>{' '}
        Se recomienda mantener solo un equipo activo hasta recuperar la señal para evitar errores de sincronización.
      </p>
    </div>
  );
}
