'use client';

import { useState, useEffect, useMemo } from 'react';
import { X, Search, Plus, Minus, Trash2, Printer, FileText, Loader2, CheckCircle2, MessageCircle } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { CustomSelect } from '@/components/ui/CustomSelect';

export interface ProformaInitialItem {
  productId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  unit?: string;
}

interface LiteProduct {
  id: string;
  name: string;
  sku?: string | null;
  price: string | number;
  costPrice?: string | number | null;
  unit?: string;
  priceEntries?: Array<{ priceListId: string; price: string | number; marginPct?: string | number | null }>;
}

interface PriceListOption {
  id: string;
  name: string;
  adjustmentPct: string | number;
  baseSource?: 'PRICE' | 'COST';
}

interface Props {
  initialItems?: ProformaInitialItem[];
  initialClientName?: string;
  initialClientDoc?: string;
  initialClientPhone?: string;
  onClose: () => void;
  onSaved?: () => void;
}

const fmtARS = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export default function QuickProformaModal({
  initialItems = [],
  initialClientName = '',
  initialClientDoc = '',
  initialClientPhone = '',
  onClose,
  onSaved,
}: Props) {
  const { tenant } = useAuth();
  const [products, setProducts] = useState<LiteProduct[]>([]);
  const [priceLists, setPriceLists] = useState<PriceListOption[]>([]);
  const [loading, setLoading] = useState(initialItems.length === 0);
  const [search, setSearch] = useState('');
  const [priceListId, setPriceListId] = useState('');
  const [items, setItems] = useState<ProformaInitialItem[]>(initialItems);
  const [clientName, setClientName] = useState(initialClientName);
  const [clientDoc, setClientDoc] = useState(initialClientDoc);
  const [clientPhone, setClientPhone] = useState(initialClientPhone);
  const [validDays, setValidDays] = useState('7');
  const [notes, setNotes] = useState('');
  const [docType, setDocType] = useState<'PROFORMA' | 'AFIP_C' | 'AFIP_B' | 'AFIP_A' | 'REMITO'>('PROFORMA');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    Promise.all([
      api.get<LiteProduct[]>('/products?lite=true&forSale=true').catch(() => ({ data: [] })),
      api.get<PriceListOption[]>('/price-lists').catch(() => ({ data: [] })),
    ])
      .then(([pRes, plRes]) => {
        setProducts(Array.isArray(pRes.data) ? pRes.data : []);
        setPriceLists(Array.isArray(plRes.data) ? plRes.data : []);
      })
      .finally(() => setLoading(false));
  }, []);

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

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? products.filter((p) => p.name.toLowerCase().includes(q) || (p.sku ?? '').toLowerCase().includes(q))
      : products;
    return list.slice(0, 35);
  }, [products, search]);

  const addProduct = (p: LiteProduct) => {
    const unitPrice = resolvePrice(p, priceListId);
    setItems((prev) => {
      const idx = prev.findIndex((i) => i.productId === p.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = { ...copy[idx], quantity: copy[idx].quantity + 1 };
        return copy;
      }
      return [...prev, { productId: p.id, name: p.name, quantity: 1, unitPrice, unit: (p as { sellByPieceVariableWeight?: boolean }).sellByPieceVariableWeight ? 'pza' : (p.unit || 'u') }];
    });
  };

  const total = useMemo(
    () => items.reduce((acc, it) => acc + it.quantity * it.unitPrice, 0),
    [items],
  );

  const printDocument = (title: string, docNumber: string) => {
    const win = window.open('', '_blank', 'width=840,height=740');
    if (!win) return;
    const rows = items
      .map(
        (it) => `<tr>
          <td>${esc(it.name)}</td>
          <td style="text-align:right">${it.quantity} ${esc(it.unit || 'u')}</td>
          <td style="text-align:right">${fmtARS(it.unitPrice)}</td>
          <td style="text-align:right"><strong>${fmtARS(it.quantity * it.unitPrice)}</strong></td>
        </tr>`,
      )
      .join('');
    const days = Math.max(1, parseInt(validDays, 10) || 7);
    const validUntil = new Date(Date.now() + days * 86_400_000).toLocaleDateString('es-AR');

    win.document.write(`<!doctype html><html><head><meta charset="utf-8"/><title>${esc(title)} ${esc(docNumber)}</title><style>
      body{font-family:system-ui,-apple-system,sans-serif;font-size:12px;color:#111;padding:24px;max-width:780px;margin:0 auto;}
      .head{display:flex;justify-content:space-between;border-bottom:2px solid #111;padding-bottom:10px;margin-bottom:14px;}
      h1{font-size:20px;margin:0;}
      table{width:100%;border-collapse:collapse;margin:14px 0;}
      th,td{border:1px solid #d1d5db;padding:7px 9px;} th{background:#f3f4f6;text-align:left;}
      .tot{font-size:18px;font-weight:900;text-align:right;margin-top:10px;}
    </style></head><body>
      <div class="head">
        <div>
          <h1>${esc(tenant?.name || 'Comercio')}</h1>
          <div>${esc(tenant?.address || '')}${tenant?.phone ? ` · Tel: ${esc(tenant.phone)}` : ''}</div>
        </div>
        <div style="text-align:right">
          <div style="font-size:15px;font-weight:900;">${esc(title)}</div>
          <div>N° ${esc(docNumber)}</div>
          <div>Fecha: ${new Date().toLocaleDateString('es-AR')}</div>
          ${docType === 'PROFORMA' ? `<div>Válido hasta: ${validUntil}</div>` : ''}
        </div>
      </div>
      <div><strong>Cliente:</strong> ${esc(clientName.trim() || 'Consumidor Final')}${clientDoc.trim() ? ` · CUIT/DNI: ${esc(clientDoc.trim())}` : ''}${clientPhone.trim() ? ` · Tel: ${esc(clientPhone.trim())}` : ''}</div>
      <table><thead><tr><th>Producto</th><th style="text-align:right">Cantidad</th><th style="text-align:right">Unitario</th><th style="text-align:right">Subtotal</th></tr></thead><tbody>${rows}</tbody></table>
      ${notes.trim() ? `<div><strong>Observaciones:</strong> ${esc(notes.trim())}</div>` : ''}
      <div class="tot">TOTAL: ${fmtARS(total)}</div>
      <div style="margin-top:20px;font-size:10px;color:#555;text-align:center;">${docType === 'PROFORMA' ? 'Presupuesto / Proforma — Documento no válido como factura fiscal' : 'Comprobante registrado en Prisma POS'}</div>
      <script>window.onload=function(){window.print();};</script>
    </body></html>`);
    win.document.close();
  };

  const openWhatsAppProforma = (title: string, docNumber: string) => {
    const days = Math.max(1, parseInt(validDays, 10) || 7);
    const validUntil = new Date(Date.now() + days * 86_400_000).toLocaleDateString('es-AR');
    const itemsText = items
      .slice(0, 12)
      .map((it) => `• ${it.quantity} ${it.unit || 'u'} ${it.name} — ${fmtARS(it.quantity * it.unitPrice)}`)
      .join('\n');
    const msg = [
      `*${tenant?.name || 'Comercio'}*`,
      `${title} N° ${docNumber}`,
      clientName.trim() ? `Cliente: ${clientName.trim()}` : null,
      docType === 'PROFORMA' ? `Válido hasta: ${validUntil}` : null,
      itemsText ? `\n${itemsText}` : null,
      `\nTotal: *${fmtARS(total)}*`,
      notes.trim() ? `Obs: ${notes.trim()}` : null,
    ].filter(Boolean).join('\n');
    const digits = clientPhone.replace(/\D/g, '');
    const waUrl = digits.length >= 6
      ? `https://wa.me/${digits.startsWith('54') ? digits : `549${digits}`}?text=${encodeURIComponent(msg)}`
      : `https://wa.me/?text=${encodeURIComponent(msg)}`;
    window.open(waUrl, '_blank', 'noopener,noreferrer');
  };

  const handleSave = async (postAction: 'none' | 'print' | 'whatsapp') => {
    if (items.length === 0) {
      toast.warning('Agregá al menos un producto');
      return;
    }
    setSaving(true);
    try {
      if (docType === 'PROFORMA') {
        const days = Math.max(1, parseInt(validDays, 10) || 7);
        const validUntil = new Date(Date.now() + days * 86_400_000).toISOString();
        const { data } = await api.post<{ id?: string; quoteNumber?: number }>('/quotes', {
          clientName: clientName.trim() || 'Consumidor Final',
          clientPhone: clientPhone.trim() || undefined,
          validUntil,
          notes: notes.trim() || undefined,
          items: items.map((it) => ({
            productId: it.productId,
            description: it.name,
            quantity: it.quantity,
            unitPrice: it.unitPrice,
          })),
        }).catch(async () => {
          // Fallback a comprobante interno si hasQuotes no está en el plan
          const res = await api.post<{ document?: { invoiceNumber?: number } }>('/billing/manual-invoice', {
            docType: 'INTERNAL',
            recipientName: clientName.trim() || 'Consumidor Final',
            recipientDoc: clientDoc.trim() || null,
            concept: items.map((i) => `${i.quantity}x ${i.name}`).join(', ').slice(0, 230),
            amount: total,
            notes: notes.trim() || 'Proforma / Presupuesto',
          });
          return { data: { id: undefined as string | undefined, quoteNumber: res.data?.document?.invoiceNumber ?? 1 } };
        });
        const ref = String(data?.quoteNumber ?? data?.id?.slice(-6) ?? '001').padStart(4, '0');
        toast.success(`Proforma / Presupuesto #${ref} guardado`);
        if (postAction === 'print') printDocument('PRESUPUESTO / PROFORMA', ref);
        else if (postAction === 'whatsapp') openWhatsAppProforma('PRESUPUESTO / PROFORMA', ref);
      } else {
        const { data } = await api.post<{ document?: { invoiceNumber?: number; puntoVenta?: number } }>(
          '/billing/manual-invoice',
          {
            docType,
            recipientName: clientName.trim() || 'Consumidor Final',
            recipientDoc: clientDoc.trim() || null,
            concept: items.map((i) => `${i.quantity}x ${i.name}`).join(', ').slice(0, 230),
            amount: total,
            notes: notes.trim() || null,
          },
        );
        const pv = String(data?.document?.puntoVenta ?? 1).padStart(4, '0');
        const nro = String(data?.document?.invoiceNumber ?? 1).padStart(8, '0');
        toast.success(`Comprobante ${docType.replace('_', ' ')} ${pv}-${nro} emitido y guardado en Facturación`);
        if (postAction === 'print') printDocument(docType.replace('_', ' '), `${pv}-${nro}`);
        else if (postAction === 'whatsapp') openWhatsAppProforma(docType.replace('_', ' '), `${pv}-${nro}`);
      }
      onSaved?.();
      onClose();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo guardar el documento');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4">
      <div className="w-full max-w-4xl max-h-[92vh] bg-navy-light border border-gold/25 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-gold/15 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <FileText className="w-4 h-4 text-gold shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-ivory truncate">Armar Proforma o Factura directa</h2>
              <p className="text-[11px] text-ivory/50">Guardá un presupuesto como Proforma imprimible o emitilo directamente como Factura.</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-ivory/50 hover:text-ivory hover:bg-white/10">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-hidden grid grid-cols-1 md:grid-cols-12">
          {/* Izquierda: Catálogo para agregar productos */}
          <div className="md:col-span-6 p-4 border-b md:border-b-0 md:border-r border-ivory/10 flex flex-col gap-3 overflow-hidden">
            <div className="flex flex-wrap gap-2">
              <div className="relative flex-1 min-w-[160px]">
                <Search className="w-3.5 h-3.5 text-ivory/40 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Agregar producto por nombre o SKU..."
                  className="w-full pl-8 pr-3 py-2 bg-navy border border-ivory/15 focus:border-gold rounded-xl text-xs text-ivory outline-none"
                />
              </div>
              {priceLists.length > 0 && (
                <div className="min-w-[140px]">
                  <CustomSelect
                    value={priceListId}
                    onChange={setPriceListId}
                    options={[
                      { value: '', label: 'Precio base' },
                      ...priceLists.map((pl) => ({ value: pl.id, label: pl.name })),
                    ]}
                    buttonClassName="!py-2 !px-2.5 !text-xs !rounded-xl !border-ivory/15"
                  />
                </div>
              )}
            </div>
            <div className="flex-1 overflow-y-auto space-y-1.5 pr-1">
              {loading ? (
                <div className="py-10 flex items-center justify-center gap-2 text-xs text-ivory/50">
                  <Loader2 className="w-4 h-4 animate-spin text-gold" /> Cargando catálogo...
                </div>
              ) : (
                filteredProducts.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => addProduct(p)}
                    className="w-full text-left px-3 py-2 rounded-xl bg-navy/60 hover:bg-gold/10 border border-ivory/10 hover:border-gold/35 flex items-center justify-between gap-2 transition-colors"
                  >
                    <span className="text-xs font-semibold text-ivory truncate">{p.name}</span>
                    <span className="text-xs font-bold text-gold tabular-nums shrink-0">{fmtARS(resolvePrice(p, priceListId))}</span>
                  </button>
                ))
              )}
            </div>
          </div>

          {/* Derecha: Datos y detalle */}
          <div className="md:col-span-6 p-4 flex flex-col gap-3 overflow-y-auto bg-navy/30">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <CustomSelect
                value={docType}
                onChange={(v) => setDocType(v as typeof docType)}
                options={[
                  { value: 'PROFORMA', label: 'Guardar como Proforma / Presupuesto' },
                  { value: 'AFIP_C', label: 'Emitir Factura C' },
                  { value: 'AFIP_B', label: 'Emitir Factura B' },
                  { value: 'AFIP_A', label: 'Emitir Factura A' },
                  { value: 'REMITO', label: 'Emitir Remito' },
                ]}
                buttonClassName="!py-2 !px-3 !text-xs !rounded-xl !border-ivory/15"
              />
              {docType === 'PROFORMA' && (
                <input
                  type="number"
                  min="1"
                  max="90"
                  value={validDays}
                  onChange={(e) => setValidDays(e.target.value)}
                  placeholder="Validez (días)"
                  className="bg-navy border border-ivory/15 rounded-xl px-3 py-2 text-xs text-ivory outline-none"
                />
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                placeholder="Cliente / Razón Social"
                className="bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-2 text-xs text-ivory outline-none"
              />
              <input
                value={clientDoc}
                onChange={(e) => setClientDoc(e.target.value)}
                placeholder="CUIT / DNI (opcional)"
                className="bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-2 text-xs text-ivory outline-none"
              />
              <input
                type="tel"
                value={clientPhone}
                onChange={(e) => setClientPhone(e.target.value)}
                placeholder="WhatsApp (opcional)"
                className="bg-navy border border-ivory/15 focus:border-emerald-400 rounded-xl px-3 py-2 text-xs text-ivory outline-none"
              />
            </div>

            <div className="flex-1 min-h-[120px] space-y-1.5 overflow-y-auto">
              {items.length === 0 ? (
                <div className="h-full flex items-center justify-center text-xs text-ivory/40 border border-dashed border-ivory/15 rounded-xl p-4 text-center">
                  Elegí productos a la izquierda para armar la Proforma o Factura
                </div>
              ) : (
                items.map((it) => (
                  <div key={it.productId} className="flex items-center justify-between gap-2 bg-navy border border-ivory/10 rounded-xl px-2.5 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-ivory truncate">{it.name}</p>
                      <p className="text-[10px] text-ivory/45 tabular-nums">{fmtARS(it.unitPrice)} c/u</p>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          setItems((prev) =>
                            prev.map((x) => (x.productId === it.productId ? { ...x, quantity: x.quantity - 1 } : x)).filter((x) => x.quantity > 0),
                          )
                        }
                        className="w-6 h-6 rounded-lg bg-white/5 hover:bg-white/10 flex items-center justify-center text-ivory"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="w-7 text-center text-xs font-bold text-ivory tabular-nums">{it.quantity}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setItems((prev) =>
                            prev.map((x) => (x.productId === it.productId ? { ...x, quantity: x.quantity + 1 } : x)),
                          )
                        }
                        className="w-6 h-6 rounded-lg bg-white/5 hover:bg-white/10 flex items-center justify-center text-ivory"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setItems((prev) => prev.filter((x) => x.productId !== it.productId))}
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
              placeholder="Observaciones / condiciones de pago..."
              className="w-full bg-navy border border-ivory/15 rounded-xl px-3 py-1.5 text-xs text-ivory outline-none"
            />

            <div className="pt-2 border-t border-ivory/10 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-ivory/60">Total</span>
                <span className="text-lg font-extrabold text-gold tabular-nums">{fmtARS(total)}</span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  disabled={saving || items.length === 0}
                  onClick={() => handleSave('none')}
                  className="inline-flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-ivory disabled:opacity-40"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" /> Guardar
                </button>
                <button
                  type="button"
                  disabled={saving || items.length === 0}
                  onClick={() => handleSave('whatsapp')}
                  className="inline-flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-40"
                >
                  {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" /> : <MessageCircle className="w-3.5 h-3.5 shrink-0" />}
                  WhatsApp
                </button>
                <button
                  type="button"
                  disabled={saving || items.length === 0}
                  onClick={() => handleSave('print')}
                  className="inline-flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold disabled:opacity-40"
                >
                  {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" /> : <Printer className="w-3.5 h-3.5 shrink-0" />}
                  Imprimir
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
