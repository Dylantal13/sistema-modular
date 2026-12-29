'use client';

import { useState, useEffect, useCallback, useRef, useDeferredValue, useMemo } from 'react';
import { Receipt, Search, X, Printer, RefreshCw, ChevronLeft, ChevronRight, WifiOff, Clock } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { useConnectivityStatus } from '@/hooks/useConnectivityStatus';
import { syncManager } from '@/lib/sync-manager';
import type { PendingSale } from '@/lib/offline-db';

interface SaleItem {
  id: string;
  quantity: number;
  unitPrice: string;
  subtotal: string;
  product: { name: string; sku: string | null };
}

interface BillingQueueSummary {
  id: string;
  status: string; // pending | processing | completed | failed
  docType: string;
  retryCount: number;
  lastError: string | null;
  nextRetryAt: string | null;
  completedAt: string | null;
}

interface SalePaymentDetail {
  id: string;
  method: string;
  amount: string;
  installments: number;
  surchargePct: string;
  surchargeAmount: string;
  walletProvider?: string | null;
}

interface Sale {
  id: string;
  total: string;
  discount: string;
  paymentMethod: 'CASH' | 'CARD' | 'TRANSFER';
  isMixedPayment?: boolean;
  tipAmount?: string;
  payments?: SalePaymentDetail[];
  notes: string | null;
  cae?: string | null;
  invoiceNumber?: number | null;
  invoiceStatus?: string | null;
  docType?: string | null;
  billingQueueItems?: BillingQueueSummary[];
  createdAt: string;
  user: { name: string; email: string };
  items: SaleItem[];
}

function getFiscalBadge(sale: Sale): { label: string; cls: string; detail?: string } | null {
  const q = sale.billingQueueItems?.[0];
  if (sale.cae || sale.invoiceStatus === 'ISSUED') {
    return {
      label: sale.docType ? `${sale.docType.replace('AFIP_', 'Fact. ')} · CAE` : 'Autorizado con CAE',
      cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
      detail: sale.cae ? `CAE: ${sale.cae}${sale.invoiceNumber ? ` · N° ${sale.invoiceNumber}` : ''}` : undefined,
    };
  }
  if (q) {
    if (q.status === 'processing' || (q.status === 'pending' && q.retryCount > 0)) {
      return {
        label: `Reintentando (${q.retryCount})`,
        cls: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
        detail: q.lastError ?? 'Procesando emisión en cola ARCA',
      };
    }
    if (q.status === 'pending') {
      return {
        label: 'Pendiente CAE',
        cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
        detail: 'Encolado en BillingQueueItem para emisión automática',
      };
    }
    if (q.status === 'failed') {
      return {
        label: 'Rechazado ARCA',
        cls: 'bg-red-500/15 text-red-300 border-red-500/30',
        detail: q.lastError ?? 'Rechazado por validación fiscal',
      };
    }
  }
  if (sale.invoiceStatus === 'ERROR') {
    return {
      label: 'Error fiscal',
      cls: 'bg-red-500/15 text-red-300 border-red-500/30',
      detail: 'Error al emitir comprobante',
    };
  }
  if (sale.invoiceStatus === 'PENDING') {
    return {
      label: 'Pendiente CAE',
      cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    };
  }
  return null;
}

interface SalesResponse {
  data: Sale[];
  meta: { total: number; page: number; limit: number; pages: number };
}

const PM_LABEL: Record<string, string> = {
  CASH: 'Efectivo',
  CARD: 'Tarjeta',
  DEBIT: 'Débito',
  CREDIT: 'Crédito',
  TRANSFER: 'Transferencia',
  QR: 'QR / Billetera',
  CREDIT_ACCOUNT: 'Fiado / Cta. Cte.',
  VOUCHER: 'Vale / Gift Card',
  MIXED: 'Pago Mixto',
};
const PM_COLOR: Record<string, string> = {
  CASH:           'bg-green-500/10 text-green-400 border-green-500/20',
  CARD:           'bg-blue-500/10 text-blue-400 border-blue-500/20',
  DEBIT:          'bg-blue-500/10 text-blue-400 border-blue-500/20',
  CREDIT:         'bg-indigo-500/10 text-indigo-300 border-indigo-500/25',
  TRANSFER:       'bg-purple-500/10 text-purple-400 border-purple-500/20',
  QR:             'bg-cyan-500/10 text-cyan-300 border-cyan-500/25',
  CREDIT_ACCOUNT: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
  VOUCHER:        'bg-emerald-500/10 text-emerald-300 border-emerald-500/25',
  MIXED:          'bg-gold/15 text-gold border-gold/35',
};

function getSalePaymentBadge(s: Sale): { key: string; label: string; sub?: string } {
  const pays = s.payments ?? [];
  if (s.isMixedPayment || pays.length > 1) {
    const sub = pays
      .map((p) => `${PM_LABEL[p.method] ?? p.method}${p.installments > 1 ? ` ${p.installments}c` : ''}`)
      .join(' + ');
    return { key: 'MIXED', label: 'Pago Mixto', sub };
  }
  if (pays.length === 1) {
    const p = pays[0];
    const base = PM_LABEL[p.method] ?? PM_LABEL[s.paymentMethod] ?? p.method;
    return {
      key: p.method,
      label: p.installments > 1 ? `${base} (${p.installments}c)` : base,
    };
  }
  return { key: s.paymentMethod, label: PM_LABEL[s.paymentMethod] ?? s.paymentMethod };
}

const fmt = (n: string | number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 2 }).format(Number(n));

const fmtDate = (d: string) =>
  new Date(d).toLocaleString('es-AR', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });

function printTicket(sale: Sale, tenantName: string) {
  const w = window.open('', '_blank', 'width=420,height=650');
  if (!w) { toast.error('Habilitá las ventanas emergentes para imprimir el ticket.'); return; }

  const esc = (s: string) =>
    String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const itemRows = sale.items.map((it) => `
    <tr>
      <td style="padding:4px 0;border-bottom:1px dashed #ddd;">${esc(it.product.name)}${it.product.sku ? `<br><small style="color:#999">${esc(it.product.sku)}</small>` : ''}</td>
      <td style="text-align:center;padding:4px 8px;border-bottom:1px dashed #ddd;">${it.quantity}</td>
      <td style="text-align:right;padding:4px 0;border-bottom:1px dashed #ddd;">${fmt(it.unitPrice)}</td>
      <td style="text-align:right;padding:4px 0;border-bottom:1px dashed #ddd;font-weight:600">${fmt(it.subtotal)}</td>
    </tr>`).join('');

  w.document.write(`<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <title>Ticket ${sale.id.slice(-8).toUpperCase()}</title>
  <style>
    * { margin:0; padding:0; box-sizing:border-box; }
    body { font-family: 'Courier New', monospace; font-size:13px; color:#111; background:#fff; padding:24px; max-width:380px; margin:0 auto; }
    .center { text-align:center; }
    .divider { border:none; border-top:1px dashed #aaa; margin:10px 0; }
    .divider-solid { border:none; border-top:2px solid #111; margin:10px 0; }
    h1 { font-size:18px; font-weight:800; letter-spacing:1px; }
    .label { color:#666; font-size:11px; text-transform:uppercase; }
    table { width:100%; border-collapse:collapse; font-size:12px; }
    th { text-align:left; font-size:10px; text-transform:uppercase; color:#666; padding:4px 0; border-bottom:2px solid #111; }
    th:last-child { text-align:right; }
    th:nth-child(2) { text-align:center; }
    th:nth-child(3) { text-align:right; }
    .total-row td { padding:6px 0; font-size:15px; font-weight:800; }
    .footer { text-align:center; margin-top:16px; font-size:10px; color:#888; }
    @media print {
      body { padding:8px; }
      button { display:none !important; }
    }
  </style>
</head>
<body>
  <div class="center">
    <h1>${esc(tenantName.toUpperCase())}</h1>
    <p class="label">Ticket de Venta</p>
  </div>
  <hr class="divider-solid">
  <p><span class="label">N°:</span> ${esc(sale.id.slice(-8).toUpperCase())}</p>
  <p><span class="label">Fecha:</span> ${esc(fmtDate(sale.createdAt))}</p>
  <p><span class="label">Cajero:</span> ${esc(sale.user.name)}</p>
  <p><span class="label">Pago:</span> ${esc(PM_LABEL[sale.paymentMethod])}</p>
  <hr class="divider">
  <table>
    <thead>
      <tr>
        <th>Producto</th>
        <th style="text-align:center">Cant.</th>
        <th style="text-align:right">Precio</th>
        <th style="text-align:right">Subtotal</th>
      </tr>
    </thead>
    <tbody>${itemRows}</tbody>
  </table>
  <hr class="divider">
  ${Number(sale.discount) > 0 ? `<table><tr><td class="label">Descuento</td><td style="text-align:right;color:#c00">- ${fmt(sale.discount)}</td></tr></table>` : ''}
  <table>
    <tr class="total-row">
      <td>TOTAL</td>
      <td style="text-align:right">${fmt(sale.total)}</td>
    </tr>
  </table>
  ${sale.notes ? `<hr class="divider"><p class="label">Notas: <span style="color:#333;font-style:italic">${sale.notes}</span></p>` : ''}
  <hr class="divider-solid">
  <div class="footer">
    <p>¡Gracias por su compra!</p>
    <p style="margin-top:4px">Prisma POS</p>
  </div>
  <script>window.onload = function(){ window.print(); };</script>
</body>
</html>`);
  w.document.close();
}

export default function VentasPage() {
  const { tenant, subscription } = useAuth();
  const showCashier = Boolean(subscription?.hasHR);
  const { isOnline } = useConnectivityStatus();

  const [sales,     setSales]     = useState<Sale[]>([]);
  const [offlineSales, setOfflineSales] = useState<PendingSale[]>([]);
  const [syncingOffline, setSyncingOffline] = useState(false);
  const [meta,      setMeta]      = useState({ total: 0, page: 1, pages: 1 });
  const [isLoading, setIsLoading] = useState(true);
  const [search,    setSearch]    = useState('');
  const [page,      setPage]      = useState(1);
  const [ticket,    setTicket]    = useState<Sale | null>(null);

  const loadOfflineSales = useCallback(() => {
    syncManager
      .listPendingSales(tenant?.id)
      .then(setOfflineSales)
      .catch(() => setOfflineSales([]));
  }, [tenant?.id]);

  useEffect(() => {
    loadOfflineSales();
    const onChanged = () => loadOfflineSales();
    window.addEventListener('sm:offline-pending-changed', onChanged);
    return () => window.removeEventListener('sm:offline-pending-changed', onChanged);
  }, [loadOfflineSales]);

  const hasLoadedRef = useRef(false);
  const load = useCallback(async (p = 1) => {
    if (!hasLoadedRef.current) setIsLoading(true);
    try {
      const res = await api.get<SalesResponse>(`/sales?page=${p}&limit=20`);
      setSales(res.data.data);
      setMeta({ total: res.data.meta.total, page: res.data.meta.page, pages: res.data.meta.pages });
      hasLoadedRef.current = true;
    } catch {
      // En modo offline se muestran las ventas locales guardadas en IndexedDB sin romper la vista
    } finally { setIsLoading(false); }
  }, []);

  useEffect(() => { load(page); }, [load, page]);

  const deferredSearch = useDeferredValue(search);
  const filtered = useMemo(() => {
    const q = deferredSearch.toLowerCase();
    return q
      ? sales.filter((s) =>
          s.id.toLowerCase().includes(q) ||
          s.user.name.toLowerCase().includes(q) ||
          PM_LABEL[s.paymentMethod].toLowerCase().includes(q) ||
          s.items.some((i) => i.product.name.toLowerCase().includes(q)),
        )
      : sales;
  }, [sales, deferredSearch]);

  return (
    <div className="h-full flex flex-col p-3 sm:p-6 gap-3 sm:gap-4">

      {/* ── Header ── */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 bg-gold/10 border border-gold/20 rounded-2xl flex items-center justify-center flex-shrink-0">
            <Receipt className="w-5 h-5 text-gold" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-ivory truncate">Historial de Ventas</h2>
            <p className="text-xs text-ivory/40">{meta.total} ventas registradas</p>
          </div>
        </div>
        <button
          onClick={() => load(page)}
          aria-label="Actualizar ventas"
          className="p-2 text-ivory/30 hover:text-ivory hover:bg-white/5 rounded-xl transition-colors flex-shrink-0"
        >
          <RefreshCw className="w-4 h-4" />
        </button>
      </div>

      {/* ── Search ── */}
      <div className="relative w-full sm:max-w-xs">
        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ivory/30 pointer-events-none" />
        <input value={search} onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar por cajero, método o producto..."
          className="w-full bg-navy-light border border-gold/15 text-ivory placeholder-ivory/25 text-sm rounded-xl pl-10 pr-4 py-2 outline-none focus:border-gold/40 transition-colors" />
      </div>

      {/* ── Ventas locales guardadas sin conexión ── */}
      {offlineSales.length > 0 && (
        <div className="rounded-2xl bg-amber-500/10 border border-amber-500/35 p-3.5 sm:p-4 space-y-2.5 flex-shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-amber-300">
              <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
              <span>Ventas guardadas sin conexión en este equipo ({offlineSales.length})</span>
            </div>
            {isOnline && (
              <button
                type="button"
                disabled={syncingOffline}
                onClick={async () => {
                  setSyncingOffline(true);
                  try {
                    await syncManager.syncPendingSales();
                    loadOfflineSales();
                    await load(page);
                  } finally {
                    setSyncingOffline(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs disabled:opacity-60 transition-colors"
              >
                <RefreshCw className={`w-3 h-3 ${syncingOffline ? 'animate-spin' : ''}`} />
                {syncingOffline ? 'Sincronizando…' : 'Sincronizar ahora'}
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {offlineSales.map((os) => (
              <div
                key={os.localId ?? os.idempotencyKey}
                className="rounded-xl bg-navy/75 border border-amber-500/25 px-3 py-2 flex items-center justify-between gap-2"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-mono text-xs font-bold text-ivory">
                      {os.provisionalNumber || `LOCAL-${os.localId}`}
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-semibold">
                      Offline · Pendiente
                    </span>
                    {os.billing && (
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 text-[10px] font-semibold">
                        <Clock className="w-2.5 h-2.5" /> Pendiente ARCA
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-ivory/50 truncate">
                    {fmtDate(os.createdAt)} · {PM_LABEL[os.paymentMethod] ?? os.paymentMethod} · {os.items.reduce((a, i) => a + i.quantity, 0)} u.
                  </p>
                </div>
                <span className="text-sm font-extrabold text-gold tabular-nums shrink-0">
                  {fmt(os.total)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Table ── */}
      <div className="flex-1 bg-navy-light border border-gold/10 rounded-2xl overflow-hidden flex flex-col">
        {isLoading ? (
          <div className="flex items-center justify-center flex-1">
            <div className="w-6 h-6 border-2 border-gold/30 border-t-gold rounded-full animate-spin" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center flex-1 gap-3 text-ivory/25">
            <Receipt className="w-10 h-10" />
            <p className="text-sm">No se encontraron ventas</p>
          </div>
        ) : (
          <>
            {/* Vista móvil en tarjetas (0 scroll horizontal) */}
            <div className="md:hidden divide-y divide-gold/10">
              {filtered.map((s) => {
                const fiscal = getFiscalBadge(s);
                const pm = getSalePaymentBadge(s);
                return (
                  <div key={`mob-${s.id}`} className="p-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold text-ivory/70">#{s.id.slice(-8).toUpperCase()}</span>
                          <span className="text-[11px] text-ivory/45">{fmtDate(s.createdAt)}</span>
                        </div>
                        {showCashier && (
                          <p className="text-xs text-ivory/65 mt-0.5 truncate">Cajero: {s.user.name}</p>
                        )}
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-base font-extrabold text-gold tabular-nums">{fmt(s.total)}</p>
                        {Number(s.discount) > 0 && (
                          <p className="text-[10px] text-red-400 tabular-nums">Desc: - {fmt(s.discount)}</p>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-ivory/8">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`inline-flex px-2 py-0.5 text-[11px] font-medium rounded-lg border whitespace-nowrap ${PM_COLOR[pm.key] ?? PM_COLOR.CASH}`}>
                          {pm.label}
                        </span>
                        {fiscal ? (
                          <span title={fiscal.detail} className={`inline-flex px-2 py-0.5 text-[10px] font-semibold rounded-lg border whitespace-nowrap ${fiscal.cls}`}>
                            {fiscal.label}
                          </span>
                        ) : (
                          <span className="inline-flex px-2 py-0.5 text-[10px] font-bold rounded-lg bg-amber-500/15 border border-amber-500/35 text-amber-400">
                            Sin factura
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setTicket(s)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-500/15 hover:bg-indigo-600 text-indigo-300 hover:text-white border border-indigo-500/35 text-xs font-bold transition-all"
                      >
                        <Receipt className="w-3.5 h-3.5" /> Ver ticket
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Vista escritorio en tabla */}
            <div className="hidden md:block overflow-auto flex-1">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gold/10">
                    {['Nro.', 'Fecha', ...(showCashier ? ['Cajero'] : []), 'Método', 'Estado ARCA', 'Descuento', 'Total', ''].map((h) => (
                      <th key={h} className="text-left px-5 py-3 text-xs font-semibold text-ivory/40 uppercase tracking-wider whitespace-nowrap">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gold/5">
                  {filtered.map((s) => {
                    const fiscal = getFiscalBadge(s);
                    return (
                    <tr key={s.id} className="hover:bg-white/3 transition-colors group">
                      <td className="px-5 py-3.5 font-mono text-xs text-ivory/50">{s.id.slice(-8).toUpperCase()}</td>
                      <td className="px-5 py-3.5 text-ivory/70 whitespace-nowrap text-xs">{fmtDate(s.createdAt)}</td>
                      {showCashier && <td className="px-5 py-3.5 text-ivory font-medium">{s.user.name}</td>}
                      <td className="px-5 py-3.5">
                        {(() => {
                          const pm = getSalePaymentBadge(s);
                          return (
                            <div className="space-y-0.5">
                              <span className={`inline-flex px-2 py-0.5 text-xs font-medium rounded-lg border whitespace-nowrap ${PM_COLOR[pm.key] ?? PM_COLOR.CASH}`}>
                                {pm.label}
                              </span>
                              {pm.sub && (
                                <p className="text-[10px] text-ivory/45 leading-tight max-w-[180px] truncate" title={pm.sub}>
                                  {pm.sub}
                                </p>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                      <td className="px-5 py-3.5">
                        {fiscal ? (
                          <span title={fiscal.detail} className={`inline-flex px-2 py-0.5 text-[11px] font-semibold rounded-lg border whitespace-nowrap ${fiscal.cls}`}>
                            {fiscal.label}
                          </span>
                        ) : (
                          <span className="inline-flex px-2 py-0.5 text-[11px] font-bold rounded-lg bg-amber-500/15 border border-amber-500/35 text-amber-400">
                            Sin factura
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-ivory/50 tabular-nums text-sm">
                        {Number(s.discount) > 0 ? <span className="text-red-400">- {fmt(s.discount)}</span> : '—'}
                      </td>
                      <td className="px-5 py-3.5 font-bold text-gold tabular-nums">{fmt(s.total)}</td>
                      <td className="px-5 py-3.5">
                        <button
                          onClick={() => setTicket(s)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-500/15 hover:bg-indigo-600 text-indigo-300 hover:text-white border border-indigo-500/35 text-xs font-bold transition-all"
                        >
                          <Receipt className="w-3.5 h-3.5" /> Ver ticket
                        </button>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            {meta.pages > 1 && (
              <div className="flex items-center justify-between px-5 py-3 border-t border-gold/10">
                <span className="text-xs text-ivory/40">Página {meta.page} de {meta.pages}</span>
                <div className="flex gap-1">
                  <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1}
                    className="p-1.5 text-ivory/40 hover:text-ivory disabled:opacity-30 rounded-lg hover:bg-white/5 transition-colors">
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button onClick={() => setPage((p) => Math.min(meta.pages, p + 1))} disabled={page === meta.pages}
                    className="p-1.5 text-ivory/40 hover:text-ivory disabled:opacity-30 rounded-lg hover:bg-white/5 transition-colors">
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* ── Ticket modal ── */}
      {ticket && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="bg-navy border border-gold/20 rounded-3xl shadow-2xl w-full max-w-md p-6 space-y-4 max-h-[90vh] overflow-y-auto">

            {/* Header */}
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-ivory">Ticket #{ticket.id.slice(-8).toUpperCase()}</h3>
                <p className="text-xs text-ivory/40">{fmtDate(ticket.createdAt)}</p>
              </div>
              <button onClick={() => setTicket(null)} className="p-2 text-ivory/30 hover:text-ivory hover:bg-white/5 rounded-xl">
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Meta */}
            <div className="grid grid-cols-2 gap-2">
              {showCashier && (
                <div className="bg-white/5 rounded-xl px-4 py-3">
                  <p className="text-xs text-ivory/40 mb-0.5">Cajero</p>
                  <p className="text-sm font-medium text-ivory">{ticket.user.name}</p>
                </div>
              )}
              <div className="bg-white/5 rounded-xl px-4 py-3">
                <p className="text-xs text-ivory/40 mb-0.5">Método de pago</p>
                {(() => {
                  const pm = getSalePaymentBadge(ticket);
                  return (
                    <span className={`inline-flex px-2 py-0.5 text-xs font-medium rounded-lg border ${PM_COLOR[pm.key] ?? PM_COLOR.CASH}`}>
                      {pm.label}
                    </span>
                  );
                })()}
              </div>
            </div>

            {/* Desglose de pagos mixtos / cuotas / fiado */}
            {ticket.payments && ticket.payments.length > 0 && (
              <div className="bg-navy-light border border-gold/10 rounded-2xl px-4 py-3 space-y-1.5">
                <p className="text-[11px] font-semibold text-ivory/50 uppercase tracking-wider">
                  Desglose de cobro
                </p>
                {ticket.payments.map((p) => (
                  <div key={p.id} className="flex items-center justify-between text-xs">
                    <span className="text-ivory/80">
                      {PM_LABEL[p.method] ?? p.method}
                      {p.installments > 1 ? ` (${p.installments} cuotas)` : ''}
                      {Number(p.surchargePct) !== 0
                        ? ` · ${Number(p.surchargePct) > 0 ? `+${Number(p.surchargePct)}%` : `${Number(p.surchargePct)}%`}`
                        : ''}
                    </span>
                    <span className="font-semibold text-ivory tabular-nums">{fmt(p.amount)}</span>
                  </div>
                ))}
                {Number(ticket.tipAmount ?? 0) > 0 && (
                  <div className="flex items-center justify-between text-xs pt-1 border-t border-ivory/10 text-emerald-300">
                    <span>Propina (fuera de facturación)</span>
                    <span className="font-semibold tabular-nums">{fmt(ticket.tipAmount!)}</span>
                  </div>
                )}
              </div>
            )}

            {/* Items */}
            <div className="bg-navy-light border border-gold/10 rounded-2xl overflow-hidden">
              <div className="px-4 py-2.5 border-b border-gold/10">
                <p className="text-xs font-semibold text-ivory/50 uppercase tracking-wider">
                  {ticket.items.length} producto{ticket.items.length !== 1 ? 's' : ''}
                </p>
              </div>
              {/* Vista mobile compacta sin scroll horizontal */}
              <div className="sm:hidden divide-y divide-gold/10">
                {ticket.items.map((it) => (
                  <div key={it.id} className="px-3.5 py-2.5 flex items-start justify-between gap-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-ivory leading-snug">{it.product.name}</p>
                      <p className="text-[11px] text-ivory/45 tabular-nums mt-0.5">
                        {it.quantity} × {fmt(it.unitPrice)}
                        {it.product.sku ? <span className="font-mono text-ivory/30 ml-1.5">· {it.product.sku}</span> : null}
                      </p>
                    </div>
                    <span className="text-xs font-bold text-ivory tabular-nums shrink-0 pt-0.5">
                      {fmt(it.subtotal)}
                    </span>
                  </div>
                ))}
              </div>
              {/* Vista escritorio en tabla */}
              <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gold/5">
                    <th className="text-left px-4 py-2 text-xs text-ivory/30">Producto</th>
                    <th className="text-center px-2 py-2 text-xs text-ivory/30">Cant.</th>
                    <th className="text-right px-2 py-2 text-xs text-ivory/30">Precio</th>
                    <th className="text-right px-4 py-2 text-xs text-ivory/30">Subtotal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gold/5">
                  {ticket.items.map((it) => (
                    <tr key={it.id}>
                      <td className="px-4 py-2.5">
                        <p className="text-ivory text-sm">{it.product.name}</p>
                        {it.product.sku && <p className="text-xs font-mono text-ivory/30">{it.product.sku}</p>}
                      </td>
                      <td className="px-2 py-2.5 text-center text-ivory/60 tabular-nums">{it.quantity}</td>
                      <td className="px-2 py-2.5 text-right text-ivory/60 tabular-nums text-xs">{fmt(it.unitPrice)}</td>
                      <td className="px-4 py-2.5 text-right font-semibold text-ivory tabular-nums">{fmt(it.subtotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </div>

            {/* Totals */}
            <div className="space-y-1.5">
              {Number(ticket.discount) > 0 && (
                <div className="flex justify-between text-sm text-ivory/60">
                  <span>Descuento</span>
                  <span className="text-red-400 tabular-nums">- {fmt(ticket.discount)}</span>
                </div>
              )}
              <div className="flex justify-between items-center pt-1 border-t border-gold/10">
                <span className="text-base font-bold text-ivory">Total</span>
                <span className="text-xl font-bold text-gold tabular-nums">{fmt(ticket.total)}</span>
              </div>
            </div>

            {ticket.notes && (
              <div className="bg-white/3 border border-gold/10 rounded-xl px-4 py-2.5 text-xs text-ivory/50 italic">
                {ticket.notes}
              </div>
            )}

            {(() => {
              const fiscal = getFiscalBadge(ticket);
              if (!fiscal) return null;
              return (
                <div className={`rounded-xl px-4 py-2.5 border text-xs ${fiscal.cls}`}>
                  <p className="font-bold">Estado Fiscal ARCA: {fiscal.label}</p>
                  {fiscal.detail && <p className="opacity-80 mt-0.5">{fiscal.detail}</p>}
                </div>
              );
            })()}

            {/* Actions */}
            <div className="flex gap-2 pt-1">
              <button onClick={() => setTicket(null)}
                className="flex-1 py-2.5 text-sm text-ivory/50 bg-white/5 border border-white/10 rounded-xl hover:text-ivory transition-colors">
                Cerrar
              </button>
              <button
                onClick={() => printTicket(ticket, tenant?.name ?? 'Mi Comercio')}
                className="flex-1 flex items-center justify-center gap-2 py-2.5 bg-gold hover:bg-gold-light text-navy text-sm font-bold rounded-xl transition-colors"
              >
                <Printer className="w-4 h-4" /> Imprimir / PDF
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
