'use client';

import { useState, useEffect, useMemo } from 'react';
import { X, Search, Plus, Minus, ShoppingBag, Printer, Loader2, CheckCircle2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { openBrowserPrintTicket, resolveTicketSettings } from '@/lib/ticket-printer';

interface LiteProduct {
  id: string;
  name: string;
  sku?: string | null;
  categoryId?: string | null;
  category?: { id: string; name: string } | null;
  price: string | number;
  costPrice?: string | number | null;
  unit?: string;
  stock: number;
  sellByWeight?: boolean;
  sellByPieceVariableWeight?: boolean;
  estimatedPieceWeight?: string | number | null;
  priceEntries?: Array<{ priceListId: string; price: string | number; marginPct?: string | number | null }>;
}

interface PriceListOption {
  id: string;
  name: string;
  adjustmentPct: string | number;
  baseSource?: 'PRICE' | 'COST';
}

interface CartRow {
  product: LiteProduct;
  quantity: number;
  unitPrice: number;
}

interface Props {
  client?: {
    id: string;
    name: string;
    phone?: string | null;
    document?: string | null;
    address?: string | null;
  } | null;
  defaultMode?: 'ORDER' | 'SALE';
  onClose: () => void;
  onSuccess?: () => void;
}

const fmtARS = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export default function ClientQuickOrderModal({ client, defaultMode = 'ORDER', onClose, onSuccess }: Props) {
  const { tenant, subscription } = useAuth();
  const [clientsList, setClientsList] = useState<Array<{ id: string; name: string; phone?: string | null; document?: string | null; address?: string | null }>>([]);
  const [selectedClientId, setSelectedClientId] = useState<string>(client?.id ?? '');
  const [products, setProducts] = useState<LiteProduct[]>([]);
  const [priceLists, setPriceLists] = useState<PriceListOption[]>([]);
  const [routes, setRoutes] = useState<Array<{ id: string; name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('ALL');
  const [highlightedIdx, setHighlightedIdx] = useState(0);
  const [priceListId, setPriceListId] = useState('');
  const [routeId, setRouteId] = useState('');
  const [mode, setMode] = useState<'ORDER' | 'SALE'>(defaultMode);
  const [paymentMethod, setPaymentMethod] = useState<'CASH' | 'CARD' | 'TRANSFER' | 'CREDIT_ACCOUNT'>('CASH');
  const [paidAmount, setPaidAmount] = useState('');
  const [notes, setNotes] = useState('');
  const [cart, setCart] = useState<CartRow[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const activeClient = useMemo(
    () => client ?? clientsList.find((c) => c.id === selectedClientId) ?? null,
    [client, clientsList, selectedClientId],
  );

  const disabledPM = useMemo(() => new Set(tenant?.disabledPaymentMethods ?? []), [tenant?.disabledPaymentMethods]);

  useEffect(() => {
    Promise.all([
      api.get<LiteProduct[]>('/products?lite=true&forSale=true'),
      api.get<PriceListOption[]>('/price-lists').catch(() => ({ data: [] })),
      subscription?.hasRoutes ? api.get<Array<{ id: string; name: string }>>('/routes').catch(() => ({ data: [] })) : Promise.resolve({ data: [] }),
      !client ? api.get<{ clients?: Array<{ id: string; name: string; phone?: string | null; document?: string | null; address?: string | null }> }>('/clients?limit=50').catch(() => ({ data: { clients: [] } })) : Promise.resolve({ data: { clients: [] } }),
    ])
      .then(([pRes, plRes, rRes, cRes]) => {
        setProducts(Array.isArray(pRes.data) ? pRes.data : []);
        setPriceLists(Array.isArray(plRes.data) ? plRes.data : []);
        setRoutes(Array.isArray(rRes.data) ? rRes.data.map((r) => ({ id: r.id, name: r.name })) : []);
        const clist = Array.isArray(cRes.data?.clients) ? cRes.data.clients : [];
        if (clist.length > 0) {
          setClientsList(clist);
          setSelectedClientId((prev) => prev || clist[0].id);
        }
      })
      .catch(() => toast.error('No se pudo cargar el catálogo'))
      .finally(() => setLoading(false));
  }, [subscription?.hasRoutes, client]);

  const resolvePrice = (p: LiteProduct, plId: string): number => {
    const basePrice = Number(p.price) || 0;
    if (!plId) return basePrice;
    const pl = priceLists.find((l) => l.id === plId);
    if (!pl) return basePrice;
    const entry = p.priceEntries?.find((e) => e.priceListId === plId);
    const baseForPct = pl.baseSource === 'COST' && Number(p.costPrice) > 0 ? Number(p.costPrice) : basePrice;
    if (entry && entry.marginPct !== null && entry.marginPct !== undefined && String(entry.marginPct) !== '') {
      return Math.round(baseForPct * (1 + Number(entry.marginPct) / 100));
    }
    if (entry && Number(entry.price) > 0) return Number(entry.price);
    return Math.round(baseForPct * (1 + Number(pl.adjustmentPct || 0) / 100));
  };

  useEffect(() => {
    setCart((prev) =>
      prev.map((row) => ({
        ...row,
        unitPrice: resolvePrice(row.product, priceListId),
      })),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [priceListId, priceLists]);

  const categoryOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of products) {
      if (p.category?.id && p.category?.name) map.set(p.category.id, p.category.name);
    }
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1], 'es'));
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = products.filter((p) => {
      if (activeCategory !== 'ALL' && p.category?.id !== activeCategory && p.categoryId !== activeCategory) return false;
      if (!q) return true;
      return p.name.toLowerCase().includes(q) || (p.sku ?? '').toLowerCase().includes(q);
    });
    return list.slice(0, 80);
  }, [products, search, activeCategory]);

  useEffect(() => {
    setHighlightedIdx(0);
  }, [search, activeCategory]);

  const addProduct = (p: LiteProduct) => {
    const unitPrice = resolvePrice(p, priceListId);
    setCart((prev) => {
      const idx = prev.findIndex((r) => r.product.id === p.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = { ...copy[idx], quantity: copy[idx].quantity + 1 };
        return copy;
      }
      return [...prev, { product: p, quantity: 1, unitPrice }];
    });
  };

  const total = useMemo(
    () => cart.reduce((acc, r) => acc + r.quantity * r.unitPrice, 0),
    [cart],
  );

  const printProforma = (docTitle: string, docRef: string) => {
    if (!activeClient) return;
    const win = window.open('', '_blank', 'width=820,height=720');
    if (!win) return;
    const rows = cart
      .map(
        (r) => `<tr>
          <td>${esc(r.product.name)}</td>
          <td style="text-align:right">${r.quantity} ${esc(r.product.unit || 'u')}</td>
          <td style="text-align:right">${fmtARS(r.unitPrice)}</td>
          <td style="text-align:right"><strong>${fmtARS(r.quantity * r.unitPrice)}</strong></td>
        </tr>`,
      )
      .join('');
    win.document.write(`<!doctype html><html><head><meta charset="utf-8"/><title>${esc(docTitle)} - ${esc(activeClient.name)}</title><style>
      body{font-family:system-ui,sans-serif;font-size:12px;color:#111;padding:24px;max-width:760px;margin:0 auto;}
      h1{font-size:20px;margin:0;} .head{display:flex;justify-content:space-between;border-bottom:2px solid #111;padding-bottom:10px;margin-bottom:14px;}
      table{width:100%;border-collapse:collapse;margin:14px 0;} th,td{border:1px solid #d1d5db;padding:7px 9px;} th{background:#f3f4f6;text-align:left;}
      .tot{font-size:18px;font-weight:900;text-align:right;margin-top:10px;}
    </style></head><body>
      <div class="head">
        <div><h1>${esc(tenant?.name || 'Comercio')}</h1><div>${esc(tenant?.address || '')} ${tenant?.phone ? `· Tel: ${esc(tenant.phone)}` : ''}</div></div>
        <div style="text-align:right"><strong>${esc(docTitle)}</strong><div>Ref: ${esc(docRef)}</div><div>${new Date().toLocaleString('es-AR')}</div></div>
      </div>
      <div><strong>Cliente:</strong> ${esc(activeClient.name)} ${activeClient.document ? `· DNI/CUIT: ${esc(activeClient.document)}` : ''}</div>
      ${activeClient.address ? `<div><strong>Dirección:</strong> ${esc(activeClient.address)}</div>` : ''}
      <table><thead><tr><th>Producto</th><th style="text-align:right">Cantidad</th><th style="text-align:right">Unitario</th><th style="text-align:right">Subtotal</th></tr></thead><tbody>${rows}</tbody></table>
      ${notes ? `<div><strong>Observaciones:</strong> ${esc(notes)}</div>` : ''}
      <div class="tot">TOTAL: ${fmtARS(total)}</div>
      <div style="margin-top:20px;font-size:10px;color:#555;text-align:center;">Documento Proforma / Remito Interno</div>
      <script>window.onload=function(){window.print();};</script>
    </body></html>`);
    win.document.close();
  };

  const handleSubmit = async (alsoPrintProforma: boolean) => {
    if (!activeClient) {
      toast.warning('Seleccioná un cliente antes de continuar');
      return;
    }
    if (cart.length === 0) {
      toast.warning('Agregá al menos un producto');
      return;
    }
    setSubmitting(true);
    try {
      const { data } = await api.post(`/clients/${activeClient.id}/direct-order`, {
        mode,
        paymentMethod,
        paidAmount: paymentMethod === 'CREDIT_ACCOUNT' ? Number(paidAmount || 0) : undefined,
        routeId: routeId || null,
        notes: notes.trim() || null,
        items: cart.map((r) => ({
          productId: r.product.id,
          quantity: r.quantity,
          unitPrice: r.unitPrice,
        })),
      });
      if (mode === 'ORDER') {
        const num = String(data.order?.orderNumber ?? '').padStart(3, '0');
        toast.success(`Pedido #${num} enviado a Pedidos (sin cobro)`);
        if (alsoPrintProforma) printProforma('PROFORMA DE PEDIDO', `#${num}`);
      } else {
        const ref = String(data.sale?.id ?? '').slice(-8).toUpperCase();
        toast.success(
          data.pendingCredit > 0
            ? `Venta registrada · Saldo a Cta. Cte.: ${fmtARS(data.pendingCredit)}`
            : 'Venta directa registrada correctamente',
        );
        if (alsoPrintProforma) {
          printProforma('PROFORMA / COMPROBANTE DE VENTA', `#${ref}`);
        } else {
          openBrowserPrintTicket(
            {
              storeName: tenant?.name ?? 'Comercio',
              storeAddress: tenant?.address ?? null,
              storePhone: tenant?.phone ?? null,
              ticketNumber: ref,
              customerName: activeClient.name,
              dateLabel: new Date().toLocaleString('es-AR'),
              paymentMethodLabel: paymentMethod === 'CREDIT_ACCOUNT' ? 'Cuenta Corriente' : paymentMethod === 'TRANSFER' ? 'Transferencia' : paymentMethod === 'CARD' ? 'Tarjeta' : 'Efectivo',
              items: cart.map((r) => ({ name: r.product.name, qty: r.quantity, unitPrice: r.unitPrice, subtotal: r.quantity * r.unitPrice })),
              total,
            },
            resolveTicketSettings(tenant),
          );
        }
      }
      onSuccess?.();
      onClose();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo registrar la operación');
    } finally {
      setSubmitting(false);
    }
  };

  const pmOptions = ([
    { value: 'CASH' as const, label: 'Efectivo' },
    { value: 'TRANSFER' as const, label: 'Transferencia' },
    { value: 'CARD' as const, label: 'Tarjeta' },
    ...(subscription?.hasCreditAccount ? [{ value: 'CREDIT_ACCOUNT' as const, label: 'Cta. Corriente' }] : []),
  ]).filter((o) => !disabledPM.has(o.value));

  return (
    <div className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4">
      <div className="w-full max-w-4xl max-h-[92vh] bg-navy-light border border-gold/25 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-gold/15 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <ShoppingBag className="w-4 h-4 text-gold shrink-0" />
              <h2 className="text-sm sm:text-base font-bold text-ivory truncate">
                {mode === 'ORDER' ? 'Nuevo Pedido (sin cobro)' : 'Venta Directa'}
                {activeClient ? ` · ${activeClient.name}` : ''}
              </h2>
            </div>
            <p className="text-[11px] text-ivory/50">
              {mode === 'ORDER'
                ? 'Cargá los productos y envialo directo a Pedidos / Depósito para armar y cobrar al entregar.'
                : 'Cerrá la venta al contado o Cuenta Corriente y descargá la proforma al instante.'}
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-ivory/50 hover:text-ivory hover:bg-white/10">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-hidden grid grid-cols-1 md:grid-cols-12">
          {/* Izquierda: Catálogo */}
          <div className="md:col-span-7 p-4 border-b md:border-b-0 md:border-r border-ivory/10 flex flex-col gap-3 overflow-hidden">
            <div className="flex flex-wrap gap-2">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-3.5 h-3.5 text-ivory/40 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (filteredProducts.length === 0) return;
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      setHighlightedIdx((prev) => Math.min(filteredProducts.length - 1, prev + 1));
                    } else if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      setHighlightedIdx((prev) => Math.max(0, prev - 1));
                    } else if (e.key === 'Enter') {
                      e.preventDefault();
                      const target = filteredProducts[highlightedIdx] ?? filteredProducts[0];
                      if (target) addProduct(target);
                    }
                  }}
                  autoFocus
                  placeholder="Buscar producto o SKU (↑↓ + Enter para agregar)..."
                  className="w-full pl-8 pr-3 py-2 bg-navy border border-ivory/15 focus:border-gold rounded-xl text-xs text-ivory outline-none"
                />
              </div>
              {priceLists.length > 0 && (
                <div className="min-w-[160px]">
                  <CustomSelect
                    value={priceListId}
                    onChange={setPriceListId}
                    options={[
                      { value: '', label: 'Precio base' },
                      ...priceLists.map((pl) => ({ value: pl.id, label: pl.name })),
                    ]}
                    buttonClassName="!py-2 !px-3 !text-xs !rounded-xl !border-ivory/15"
                  />
                </div>
              )}
            </div>

            {categoryOptions.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                <button
                  type="button"
                  onClick={() => setActiveCategory('ALL')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap border transition-colors ${
                    activeCategory === 'ALL'
                      ? 'bg-gold text-navy border-gold'
                      : 'bg-navy border-ivory/15 text-ivory/65 hover:text-ivory'
                  }`}
                >
                  Todas
                </button>
                {categoryOptions.map(([cid, cname]) => (
                  <button
                    key={cid}
                    type="button"
                    onClick={() => setActiveCategory(cid)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap border transition-colors ${
                      activeCategory === cid
                        ? 'bg-gold text-navy border-gold'
                        : 'bg-navy border-ivory/15 text-ivory/65 hover:text-ivory'
                    }`}
                  >
                    {cname}
                  </button>
                ))}
              </div>
            )}

            <div className="flex-1 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2 content-start pr-1">
              {loading ? (
                <div className="col-span-full py-12 flex items-center justify-center gap-2 text-xs text-ivory/50">
                  <Loader2 className="w-4 h-4 animate-spin text-gold" /> Cargando productos...
                </div>
              ) : (
                filteredProducts.map((p, idx) => {
                  const pr = resolvePrice(p, priceListId);
                  const isHighlighted = idx === highlightedIdx;
                  const inCartQty = cart.find((c) => c.product.id === p.id)?.quantity ?? 0;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onMouseEnter={() => setHighlightedIdx(idx)}
                      onClick={() => addProduct(p)}
                      className={`text-left p-2.5 rounded-xl border transition-colors flex items-center justify-between gap-2 ${
                        isHighlighted
                          ? 'bg-gold/15 border-gold/60'
                          : 'bg-navy/60 hover:bg-gold/10 border-ivory/10 hover:border-gold/35'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-ivory truncate">
                          {p.name}
                          {inCartQty > 0 && (
                            <span className="ml-1.5 px-1.5 py-0.5 rounded bg-gold text-navy text-[10px] font-extrabold tabular-nums">
                              ×{inCartQty}
                            </span>
                          )}
                        </p>
                        <p className="text-[10px] text-ivory/45">
                          Stock: {p.stock} {p.sellByPieceVariableWeight ? 'pz' : (p.unit || 'u')}
                          {p.sellByPieceVariableWeight ? ' · $/kg' : ''}
                        </p>
                      </div>
                      <span className="text-xs font-bold text-gold tabular-nums shrink-0">{fmtARS(pr)}</span>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Derecha: Pedido / Venta */}
          <div className="md:col-span-5 p-4 flex flex-col gap-3 overflow-y-auto bg-navy/30">
            {!client && (
              <div>
                <label className="block text-[11px] font-semibold text-ivory/65 mb-1">Cliente</label>
                <CustomSelect
                  value={selectedClientId}
                  onChange={setSelectedClientId}
                  options={
                    clientsList.length > 0
                      ? clientsList.map((c) => ({ value: c.id, label: c.name }))
                      : [{ value: '', label: 'Sin clientes cargados' }]
                  }
                  buttonClassName="!py-2 !px-3 !text-xs !rounded-xl !border-ivory/15"
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-1.5 bg-navy p-1 rounded-xl border border-ivory/10">
              <button
                type="button"
                onClick={() => setMode('ORDER')}
                className={`py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  mode === 'ORDER' ? 'bg-gold text-navy' : 'text-ivory/60 hover:text-ivory'
                }`}
              >
                Pedido (sin cobro)
              </button>
              <button
                type="button"
                onClick={() => setMode('SALE')}
                className={`py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  mode === 'SALE' ? 'bg-gold text-navy' : 'text-ivory/60 hover:text-ivory'
                }`}
              >
                Venta Directa
              </button>
            </div>

            {mode === 'ORDER' && routes.length > 0 && (
              <CustomSelect
                value={routeId}
                onChange={setRouteId}
                options={[
                  { value: '', label: 'Sin ruta asignada' },
                  ...routes.map((r) => ({ value: r.id, label: `Ruta: ${r.name}` })),
                ]}
                buttonClassName="!py-2 !px-3 !text-xs !rounded-xl !border-ivory/15"
              />
            )}

            {mode === 'SALE' && (
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-1.5">
                  {pmOptions.map((o) => (
                    <button
                      key={o.value}
                      type="button"
                      onClick={() => setPaymentMethod(o.value)}
                      className={`py-1.5 px-2 rounded-lg text-[11px] font-bold border transition-colors ${
                        paymentMethod === o.value
                          ? 'bg-gold/15 border-gold text-gold'
                          : 'bg-navy border-ivory/15 text-ivory/65'
                      }`}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
                {paymentMethod === 'CREDIT_ACCOUNT' && (
                  <input
                    type="number"
                    min="0"
                    value={paidAmount}
                    onChange={(e) => setPaidAmount(e.target.value)}
                    placeholder="Entrega parcial hoy ($0 = todo a Cta. Cte.)"
                    className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-1.5 text-xs text-ivory outline-none"
                  />
                )}
              </div>
            )}

            <div className="flex-1 min-h-[120px] space-y-1.5 overflow-y-auto">
              {cart.length === 0 ? (
                <div className="h-full flex items-center justify-center text-xs text-ivory/40 border border-dashed border-ivory/15 rounded-xl p-4 text-center">
                  Tocá productos de la izquierda para armar la operación
                </div>
              ) : (
                cart.map((row) => (
                  <div key={row.product.id} className="flex items-center justify-between gap-2 bg-navy border border-ivory/10 rounded-xl px-2.5 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-ivory truncate">{row.product.name}</p>
                      <p className="text-[10px] text-ivory/45 tabular-nums">{fmtARS(row.unitPrice)} c/u</p>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          setCart((prev) =>
                            prev
                              .map((r) => (r.product.id === row.product.id ? { ...r, quantity: r.quantity - 1 } : r))
                              .filter((r) => r.quantity > 0),
                          )
                        }
                        className="w-6 h-6 rounded-lg bg-white/5 hover:bg-white/10 flex items-center justify-center text-ivory"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="w-7 text-center text-xs font-bold text-ivory tabular-nums">{row.quantity}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setCart((prev) =>
                            prev.map((r) => (r.product.id === row.product.id ? { ...r, quantity: r.quantity + 1 } : r)),
                          )
                        }
                        className="w-6 h-6 rounded-lg bg-white/5 hover:bg-white/10 flex items-center justify-center text-ivory"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setCart((prev) => prev.filter((r) => r.product.id !== row.product.id))}
                        className="p-1 text-ivory/40 hover:text-red-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Observaciones (opcional)..."
              className="w-full bg-navy border border-ivory/15 rounded-xl px-3 py-1.5 text-xs text-ivory outline-none"
            />

            <div className="pt-2 border-t border-ivory/10 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-ivory/60">Total</span>
                <span className="text-lg font-extrabold text-gold tabular-nums">{fmtARS(total)}</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={submitting || cart.length === 0}
                  onClick={() => handleSubmit(true)}
                  className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-ivory disabled:opacity-40"
                >
                  <Printer className="w-3.5 h-3.5 text-gold" /> Guardar + Proforma
                </button>
                <button
                  type="button"
                  disabled={submitting || cart.length === 0}
                  onClick={() => handleSubmit(false)}
                  className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold disabled:opacity-40"
                >
                  {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                  {mode === 'ORDER' ? 'Enviar a Pedidos' : 'Confirmar Venta'}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
