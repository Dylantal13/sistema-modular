'use client';

import { useConnectivityStatus } from '@/hooks/useConnectivityStatus';
import { Wifi, WifiOff } from 'lucide-react';

export default function ConnectivityIndicator() {
  const { isOnline, pendingSales, pendingInvoices } = useConnectivityStatus();

  if (isOnline && pendingSales === 0) return null;

  const title = isOnline
    ? `Conectado. ${pendingSales} venta(s) pendiente(s) de sincronización${pendingInvoices > 0 ? ` (${pendingInvoices} pendiente(s) de facturar en ARCA)` : ''}`
    : pendingInvoices > 0
      ? `Sin conexión a internet · ${pendingInvoices} factura(s) pendiente(s) de envío a ARCA`
      : 'Sin conexión a internet';

  return (
    <div
      className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium ${
        isOnline
          ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
          : 'bg-red-500/10 text-red-400 border border-red-500/20'
      }`}
      title={title}
    >
      {isOnline ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
      {isOnline
        ? `${pendingSales} pendiente(s)`
        : pendingInvoices > 0
          ? `Sin conexión · ${pendingInvoices} fact. pend.`
          : 'Sin conexión'}
    </div>
  );
}
