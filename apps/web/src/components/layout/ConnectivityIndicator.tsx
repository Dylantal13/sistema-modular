'use client';

import { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { Wifi, WifiOff, X, RefreshCw, Clock, AlertCircle, Trash2, Receipt } from 'lucide-react';
import { toast } from 'sonner';
import { useConnectivityStatus } from '@/hooks/useConnectivityStatus';
import { useAuth } from '@/context/AuthContext';
import { syncManager } from '@/lib/sync-manager';
import type { PendingSale } from '@/lib/offline-db';
import { confirmDialog } from '@/components/ui/ConfirmDialog';

const PM_LABELS: Record<string, string> = {
  CASH: 'Efectivo',
  CARD: 'Tarjeta',
  TRANSFER: 'Transferencia',
};

const fmtARS = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);

export default function ConnectivityIndicator() {
  const router = useRouter();
  const { tenant } = useAuth();
  const { isOnline, pendingSales, pendingInvoices } = useConnectivityStatus();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<PendingSale[]>([]);
  const [syncing, setSyncing] = useState(false);

  const loadItems = useCallback(() => {
    syncManager
      .listPendingSales(tenant?.id)
      .then(setItems)
      .catch(() => setItems([]));
  }, [tenant?.id]);

  // Escuchar cuando vuelven a sincronizarse ventas offline con factura ARCA para ofrecer acceso directo
  useEffect(() => {
    const onArcaSynced = (ev: Event) => {
      const detail = (ev as CustomEvent<{ billedCount?: number; salesCount?: number }>).detail;
      const billed = detail?.billedCount ?? 0;
      if (billed <= 0) return;
      toast.success(
        `${billed} factura(s) offline enviada(s) a ARCA para generar CAE y QR oficial.`,
        {
          duration: 8000,
          action: {
            label: 'Ir a Facturación',
            onClick: () => router.push('/billing?filter=pending-arca'),
          },
        },
      );
    };
    window.addEventListener('sm:offline-arca-synced', onArcaSynced);
    return () => window.removeEventListener('sm:offline-arca-synced', onArcaSynced);
  }, [router]);

  useEffect(() => {
    if (!open) return;
    loadItems();
    const onChanged = () => loadItems();
    window.addEventListener('sm:offline-pending-changed', onChanged);
    return () => window.removeEventListener('sm:offline-pending-changed', onChanged);
  }, [open, loadItems]);

  if (isOnline && pendingSales === 0) return null;

  const title = isOnline
    ? `Conectado. ${pendingSales} venta(s) pendiente(s) de sincronización${pendingInvoices > 0 ? ` (${pendingInvoices} pendiente(s) de facturar en ARCA)` : ''}. Tocá para ver la cola.`
    : pendingInvoices > 0
      ? `Sin conexión a internet · ${pendingInvoices} factura(s) pendiente(s) de envío a ARCA. Tocá para ver la cola.`
      : 'Sin conexión a internet. Tocá para ver la cola local.';

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium transition-colors cursor-pointer ${
          isOnline
            ? 'bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border border-amber-500/25'
            : 'bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/25'
        }`}
        title={title}
      >
        {isOnline ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
        {isOnline
          ? `${pendingSales} pendiente(s)`
          : pendingInvoices > 0
            ? `Sin conexión · ${pendingInvoices} fact. pend.`
            : pendingSales > 0
              ? `Sin conexión · ${pendingSales} pend.`
              : 'Sin conexión'}
      </button>

      {open && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-[9998] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-navy-light border border-gold/25 shadow-2xl overflow-hidden flex flex-col max-h-[82vh]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-ivory/10 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className={`p-2 rounded-xl ${isOnline ? 'bg-emerald-500/15 text-emerald-400' : 'bg-red-500/15 text-red-400'}`}>
                  {isOnline ? <Wifi className="w-4 h-4" /> : <WifiOff className="w-4 h-4" />}
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-ivory truncate">Cola local sin conexión</h3>
                  <p className="text-xs text-ivory/50">
                    {isOnline ? 'Conectado a internet' : 'Sin conexión · guardado en este equipo'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Cerrar cola offline"
                className="p-1.5 rounded-lg text-ivory/50 hover:text-ivory hover:bg-white/10 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
              {items.length === 0 ? (
                <div className="py-10 text-center space-y-2">
                  <Receipt className="w-8 h-8 text-ivory/25 mx-auto" />
                  <p className="text-sm text-ivory/60 font-medium">No hay ventas pendientes en este equipo</p>
                  <p className="text-xs text-ivory/40">
                    {isOnline
                      ? 'Todo está sincronizado con el servidor.'
                      : 'Las ventas y facturas que registres sin internet aparecerán acá hasta que vuelva la conexión.'}
                  </p>
                </div>
              ) : (
                items.map((sale) => (
                  <div
                    key={sale.localId ?? sale.idempotencyKey}
                    className="rounded-xl bg-navy/70 border border-ivory/10 p-3 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-xs font-bold text-ivory">
                          {sale.provisionalNumber || `LOCAL-${sale.localId}`}
                        </span>
                        <span className="text-[11px] text-ivory/45">
                          {new Date(sale.createdAt).toLocaleString('es-AR', {
                            day: '2-digit',
                            month: '2-digit',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <span className="text-sm font-extrabold text-gold tabular-nums">
                        {fmtARS(sale.total)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 flex-wrap text-[11px]">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="px-2 py-0.5 rounded-md bg-white/5 border border-ivory/10 text-ivory/75">
                          {PM_LABELS[sale.paymentMethod] ?? sale.paymentMethod}
                        </span>
                        <span className="text-ivory/50">
                          {sale.items.reduce((acc, i) => acc + i.quantity, 0)} u.
                        </span>
                        {sale.billing && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/35 text-amber-300 font-semibold">
                            <Clock className="w-3 h-3" />
                            Pendiente ARCA ({sale.billing.invoiceType.replace('AFIP_', 'Fact. ')})
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        {sale.syncStatus === 'failed' ? (
                          <span className="inline-flex items-center gap-1 text-red-400 font-semibold">
                            <AlertCircle className="w-3 h-3" /> Error
                          </span>
                        ) : sale.syncStatus === 'syncing' ? (
                          <span className="text-sky-300 font-semibold">Sincronizando…</span>
                        ) : (
                          <span className="text-amber-300/80">En cola</span>
                        )}
                        {sale.localId != null && sale.syncStatus === 'failed' && (
                          <button
                            type="button"
                            onClick={async () => {
                              const ok = await confirmDialog({
                                title: 'Descartar venta fallida',
                                message: `¿Querés eliminar "${sale.provisionalNumber || sale.localId}" de la cola local? Solo hacelo si ya la cargaste manualmente.`,
                                confirmLabel: 'Descartar',
                                variant: 'danger',
                              });
                              if (ok) {
                                await syncManager.deletePendingSale(sale.localId!);
                                loadItems();
                              }
                            }}
                            title="Descartar de la cola local"
                            className="p-1 rounded-md text-red-400/75 hover:text-red-300 hover:bg-red-500/15 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {sale.errorMessage && (
                      <p className="text-[11px] text-red-300/90 bg-red-500/10 border border-red-500/25 rounded-lg px-2.5 py-1">
                        {sale.errorMessage}
                      </p>
                    )}
                  </div>
                ))
              )}
            </div>

            {/* Footer */}
            <div className="px-5 py-3.5 border-t border-ivory/10 flex items-center justify-between gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  router.push('/billing?filter=pending-arca');
                }}
                className="text-xs font-semibold text-gold hover:text-gold-light transition-colors"
              >
                Ver Facturación →
              </button>
              <div className="flex items-center gap-2">
                {isOnline && items.length > 0 && (
                  <button
                    type="button"
                    disabled={syncing}
                    onClick={async () => {
                      setSyncing(true);
                      try {
                        await syncManager.syncPendingSales();
                        loadItems();
                      } finally {
                        setSyncing(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs disabled:opacity-60 transition-colors"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                    {syncing ? 'Sincronizando…' : 'Sincronizar ahora'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="px-3.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-ivory text-xs font-semibold transition-colors"
                >
                  Cerrar
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.getElementById('tenant-dashboard-root') ?? document.body,
      )}
    </>
  );
}
