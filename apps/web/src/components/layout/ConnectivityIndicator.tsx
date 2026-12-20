'use client';

import { useConnectivityStatus } from '@/hooks/useConnectivityStatus';
import { Wifi, WifiOff } from 'lucide-react';

export default function ConnectivityIndicator() {
  const { isOnline, pendingSales } = useConnectivityStatus();

  if (isOnline && pendingSales === 0) return null;

  return (
    <div
      className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium ${
        isOnline
          ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
          : 'bg-red-500/10 text-red-400 border border-red-500/20'
      }`}
      title={isOnline ? `Conectado. ${pendingSales} venta(s) pendientes de sincronización` : 'Sin conexión a internet'}
    >
      {isOnline ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
      {isOnline ? `${pendingSales} pendiente(s)` : 'Sin conexión'}
    </div>
  );
}
