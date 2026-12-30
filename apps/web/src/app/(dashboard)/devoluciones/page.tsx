'use client';

import { useState, useEffect, useCallback } from 'react';
import { RotateCcw, Plus, Package, Gift, Copy, Check, Ban, Search } from 'lucide-react';
import { toast } from 'sonner';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import api from '@/lib/api';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { DecimalInput } from '@/components/ui/DecimalInput';

const REASONS = [
  { value: 'DEFECTIVE',       label: 'Producto defectuoso',  color: 'text-red-400',    bg: 'bg-red-500/10' },
  { value: 'WRONG_ITEM',      label: 'Producto equivocado',  color: 'text-orange-400', bg: 'bg-orange-500/10' },
  { value: 'CUSTOMER_CHANGE', label: 'Cambio de decisión',   color: 'text-blue-400',   bg: 'bg-blue-500/10' },
  { value: 'OTHER',           label: 'Otro motivo',          color: 'text-ivory/50',   bg: 'bg-white/5' },
];
const reasonMap = Object.fromEntries(REASONS.map((r) => [r.value, r]));
const fmt = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);

interface ReturnItem { productId: string; quantity: number; unitPrice: number; productName?: string; }
interface ReturnRecord {
  id: string; reason: string; refundAmount: string; refundDestination?: string; notes?: string; createdAt: string;
  user: { name: string };
  items: { quantity: number; unitPrice: string; subtotal: string; product: { name: string; sku?: string } }[];
}
interface VoucherRecord {
  id: string;
  code: string;
  type: 'RETURN_CREDIT' | 'GIFT_CARD';
  initialAmount: string;
  balance: string;
  status: 'ACTIVE' | 'USED' | 'EXPIRED' | 'CANCELLED';
  notes?: string | null;
  expiresAt?: string | null;
  createdAt: string;
  client?: { id: string; name: string } | null;
}
interface Product { id: string; name: string; sku?: string; price: string; }

const VOUCHER_STATUS: Record<string, { label: string; cls: string }> = {
  ACTIVE:    { label: 'Activo',  cls: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25' },
  USED:      { label: 'Usado',   cls: 'bg-white/5 text-ivory/45 border-ivory/15' },
  EXPIRED:   { label: 'Vencido', cls: 'bg-amber-500/10 text-amber-300 border-amber-500/25' },
  CANCELLED: { label: 'Anulado', cls: 'bg-red-500/10 text-red-400 border-red-500/25' },
};

export default function DevolucionesPage() {
  const [activeTab,  setActiveTab]  = useState<'returns' | 'vouchers'>('returns');
  const [returns,    setReturns]    = useState<ReturnRecord[]>([]);
  const [vouchers,   setVouchers]   = useState<VoucherRecord[]>([]);
  const [products,   setProducts]   = useState<Product[]>([]);
  const [loading,    setLoading]    = useState(true);
  const [showForm,   setShowForm]   = useState(false);
  const [expanded,   setExpanded]   = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [lastEmittedCode, setLastEmittedCode] = useState<string | null>(null);

  // Form devolución
  const [reason, setReason] = useState('OTHER');
  const [refundDestination, setRefundDestination] = useState<'CASH' | 'VOUCHER'>('CASH');
  const [saleId, setSaleId] = useState('');
  const [notes,  setNotes]  = useState('');
  const [items,  setItems]  = useState<ReturnItem[]>([{ productId: '', quantity: 1, unitPrice: 0 }]);
  const [saving, setSaving] = useState(false);

  // Form Gift Card / Vale manual
  const [showVoucherForm, setShowVoucherForm] = useState(false);
  const [voucherSearch,   setVoucherSearch]   = useState('');
  const [gcAmount,        setGcAmount]        = useState('');
  const [gcNotes,         setGcNotes]         = useState('');
  const [gcDays,          setGcDays]          = useState('90');
  const [gcRegisterCash,  setGcRegisterCash]  = useState(true);
  const [savingGc,        setSavingGc]        = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [r, p, v] = await Promise.all([
        api.get<ReturnRecord[]>('/returns'),
        api.get<Product[]>('/products', { params: { forSale: 'true' } }),
        api.get<VoucherRecord[]>('/vouchers').catch(() => ({ data: [] })),
      ]);
      setReturns(r.data);
      setProducts(p.data);
      if (Array.isArray(v.data)) setVouchers(v.data);
    } catch { toast.error('Error al cargar devoluciones'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const copyCode = (code: string) => {
    navigator.clipboard?.writeText(code).catch(() => {});
    setCopiedCode(code);
    toast.success(`Código ${code} copiado`);
    setTimeout(() => setCopiedCode((c) => (c === code ? null : c)), 2000);
  };

  const addItem = () => setItems((prev) => [...prev, { productId: '', quantity: 1, unitPrice: 0 }]);
  const removeItem = (idx: number) => setItems((prev) => prev.filter((_, i) => i !== idx));
  const updateItem = (idx: number, key: keyof ReturnItem, value: string | number) => {
    setItems((prev) => prev.map((item, i) => {
      if (i !== idx) return item;
      const updated = { ...item, [key]: value };
      if (key === 'productId') {
        const prod = products.find((p) => p.id === value);
        if (prod) updated.unitPrice = Number(prod.price);
      }
      return updated;
    }));
  };

  const handleCreate = async () => {
    const validItems = items.filter((i) => i.productId && i.quantity > 0 && i.unitPrice > 0);
    if (!validItems.length) { toast.error('Agregá al menos un producto'); return; }
    setSaving(true);
    try {
      const { data } = await api.post<ReturnRecord & { emittedVoucher?: { code: string; balance: number } | null }>('/returns', {
        reason,
        refundDestination,
        saleId: saleId || undefined,
        notes: notes || undefined,
        items: validItems,
      });
      if (data.emittedVoucher?.code) {
        setLastEmittedCode(data.emittedVoucher.code);
        toast.success(`Vale emitido: ${data.emittedVoucher.code} (${fmt(data.emittedVoucher.balance)})`);
      } else {
        toast.success('Devolución registrada. Stock repuesto automáticamente.');
      }
      setShowForm(false); setReason('OTHER'); setRefundDestination('CASH'); setSaleId(''); setNotes('');
      setItems([{ productId: '', quantity: 1, unitPrice: 0 }]);
      load();
    } catch (e: unknown) {
      const msg = (e as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'Error al registrar';
      toast.error(msg);
    } finally { setSaving(false); }
  };

  const handleCreateGiftCard = async () => {
    const amount = parseFloat(gcAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error('Ingresá un monto válido');
      return;
    }
    setSavingGc(true);
    try {
      const days = parseInt(gcDays);
      const expiresAt = Number.isFinite(days) && days > 0
        ? new Date(Date.now() + days * 86_400_000).toISOString()
        : null;
      const { data } = await api.post<VoucherRecord>('/vouchers', {
        type: 'GIFT_CARD',
        amount,
        notes: gcNotes.trim() || undefined,
        expiresAt,
        registerInCash: gcRegisterCash,
      });
      setLastEmittedCode(data.code);
      toast.success(`Gift Card emitida: ${data.code}`);
      setShowVoucherForm(false);
      setGcAmount('');
      setGcNotes('');
      load();
    } catch (e: any) {
      toast.error(e?.response?.data?.error || 'Error al emitir Gift Card');
    } finally {
      setSavingGc(false);
    }
  };

  const handleCancelVoucher = async (v: VoucherRecord) => {
    if (!(await confirmDialog({ title: 'Anular vale', message: `¿Anular el vale ${v.code}?`, confirmLabel: 'Anular' }))) return;
    try {
      await api.patch(`/vouchers/${v.id}/cancel`);
      toast.success('Vale anulado');
      load();
    } catch {
      toast.error('No se pudo anular el vale');
    }
  };

  const total = items.reduce((s, i) => s + i.quantity * i.unitPrice, 0);
  const filteredVouchers = vouchers.filter((v) =>
    !voucherSearch.trim() || v.code.toLowerCase().includes(voucherSearch.trim().toLowerCase()) ||
    (v.notes ?? '').toLowerCase().includes(voucherSearch.trim().toLowerCase()),
  );
  const activeVouchersBalance = vouchers
    .filter((v) => v.status === 'ACTIVE')
    .reduce((acc, v) => acc + Number(v.balance || 0), 0);

  return (
    <div className="space-y-5 w-full animate-fade-in">
      {/* Header + Tabs minimalistas */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 className="text-base font-semibold text-ivory flex items-center gap-2">
            <RotateCcw className="w-4 h-4 text-gold" /> Devoluciones y Vales
          </h2>
          <p className="text-xs text-ivory/45 mt-0.5">
            Reponé stock, emití crédito a favor o vendé Gift Cards para usar directo en el POS
          </p>
        </div>
        {activeTab === 'returns' ? (
          <button
            onClick={() => setShowForm((v) => !v)}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-gold text-navy text-xs font-semibold rounded-xl hover:opacity-90 transition-opacity"
          >
            <Plus className="w-4 h-4" /> Nueva devolución
          </button>
        ) : (
          <button
            onClick={() => setShowVoucherForm((v) => !v)}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-gold text-navy text-xs font-semibold rounded-xl hover:opacity-90 transition-opacity"
          >
            <Gift className="w-4 h-4" /> Emitir Gift Card
          </button>
        )}
      </div>

      {/* Barra de pestañas sobria */}
      <div className="flex items-center gap-6 border-b border-ivory/10">
        {([
          { key: 'returns' as const, label: `Devoluciones (${returns.length})` },
          { key: 'vouchers' as const, label: `Vales y Gift Cards (${vouchers.filter((v) => v.status === 'ACTIVE').length} activos)` },
        ]).map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setActiveTab(t.key)}
            className={`pb-2.5 text-xs font-medium border-b-2 transition-colors ${
              activeTab === t.key
                ? 'border-gold text-ivory'
                : 'border-transparent text-ivory/45 hover:text-ivory/80'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Banner discreto si recién se emitió un vale */}
      {lastEmittedCode && (
        <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs">
          <div className="text-emerald-200">
            Código emitido listo para usar en el POS:{' '}
            <span className="font-mono font-bold text-white ml-1">{lastEmittedCode}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => copyCode(lastEmittedCode)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 font-semibold"
            >
              {copiedCode === lastEmittedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              Copiar
            </button>
            <button type="button" onClick={() => setLastEmittedCode(null)} className="text-ivory/40 hover:text-ivory">✕</button>
          </div>
        </div>
      )}

      {activeTab === 'returns' ? (
        <>
          {/* Form devolución */}
          {showForm && (
            <div className="bg-navy-light border border-ivory/15 rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <h3 className="text-sm font-semibold text-ivory">Nueva devolución</h3>
                <div className="inline-flex rounded-xl bg-white/[0.04] border border-ivory/10 p-0.5">
                  <button
                    type="button"
                    onClick={() => setRefundDestination('CASH')}
                    className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
                      refundDestination === 'CASH' ? 'bg-gold text-navy font-semibold' : 'text-ivory/55 hover:text-ivory'
                    }`}
                  >
                    Devolver de caja
                  </button>
                  <button
                    type="button"
                    onClick={() => setRefundDestination('VOUCHER')}
                    className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
                      refundDestination === 'VOUCHER' ? 'bg-gold text-navy font-semibold' : 'text-ivory/55 hover:text-ivory'
                    }`}
                  >
                    Emitir Vale / Crédito a favor
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-ivory/45 mb-1 block">Motivo</label>
                  <CustomSelect
                    value={reason}
                    onChange={setReason}
                    options={REASONS.map((r) => ({ value: r.value, label: r.label }))}
                  />
                </div>
                <div>
                  <label className="text-xs text-ivory/45 mb-1 block">N° Venta original (opcional)</label>
                  <input type="text" value={saleId} onChange={(e) => setSaleId(e.target.value)} placeholder="ID de venta"
                    className="w-full bg-white/5 border border-ivory/15 rounded-xl px-3 py-2 text-sm text-ivory outline-none focus:border-gold/40" />
                </div>
              </div>

              {/* Items */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs text-ivory/45">Productos a devolver</label>
                  <button onClick={addItem} className="text-xs text-gold hover:underline flex items-center gap-1">
                    <Plus className="w-3 h-3" /> Agregar
                  </button>
                </div>
                {items.map((item, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <div className="col-span-5">
                      <CustomSelect
                        value={item.productId}
                        onChange={(val) => updateItem(idx, 'productId', val)}
                        placeholder="Seleccioná producto"
                        searchable={products.length > 5}
                        options={products.map((p) => ({
                          value: p.id,
                          label: p.name,
                          sublabel: p.sku ? `SKU: ${p.sku}` : undefined,
                          badge: fmt(Number(p.price)),
                        }))}
                      />
                    </div>
                    <div className="col-span-2">
                      <input type="number" min={1} value={item.quantity} onChange={(e) => updateItem(idx, 'quantity', parseInt(e.target.value) || 1)}
                        className="w-full bg-white/5 border border-ivory/15 rounded-xl px-3 py-2 text-sm text-ivory tabular-nums outline-none focus:border-gold/40 text-center" />
                    </div>
                    <div className="col-span-3">
                      <DecimalInput value={item.unitPrice} onChange={(e) => updateItem(idx, 'unitPrice', parseFloat(e.target.value) || 0)}
                        className="w-full bg-white/5 border border-ivory/15 rounded-xl px-3 py-2 text-sm text-ivory tabular-nums outline-none focus:border-gold/40" />
                    </div>
                    <div className="col-span-2 text-right text-xs text-ivory/60 tabular-nums">
                      {fmt(item.quantity * item.unitPrice)}
                      {items.length > 1 && (
                        <button onClick={() => removeItem(idx)} className="ml-1.5 text-red-400/60 hover:text-red-400">✕</button>
                      )}
                    </div>
                  </div>
                ))}
                <div className="text-right text-sm font-semibold text-ivory tabular-nums">
                  Total: <span className="text-gold">{fmt(total)}</span>
                  <span className="ml-2 text-[11px] font-normal text-ivory/45">
                    ({refundDestination === 'VOUCHER' ? 'se emite vale sin tocar caja' : 'reintegro de caja'})
                  </span>
                </div>
              </div>

              <div>
                <label className="text-xs text-ivory/45 mb-1 block">Notas</label>
                <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Opcional"
                  className="w-full bg-white/5 border border-ivory/15 rounded-xl px-3 py-2 text-sm text-ivory outline-none focus:border-gold/40" />
              </div>
              <div className="flex gap-2 justify-end">
                <button onClick={() => setShowForm(false)} className="px-4 py-2 text-xs text-ivory/55 hover:text-ivory">Cancelar</button>
                <button onClick={handleCreate} disabled={saving}
                  className="px-4 py-2 bg-gold text-navy text-xs font-semibold rounded-xl hover:opacity-90 disabled:opacity-50">
                  {saving ? 'Procesando…' : refundDestination === 'VOUCHER' ? 'Registrar y emitir vale' : 'Registrar devolución'}
                </button>
              </div>
            </div>
          )}

          {/* Historial devoluciones */}
          <div className="bg-navy-light border border-ivory/10 rounded-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-ivory/10">
              <h3 className="text-xs font-semibold text-ivory/75 uppercase tracking-wide">Historial de devoluciones</h3>
            </div>
            {loading ? (
              <div className="px-5 py-8 text-center text-xs text-ivory/35">Cargando…</div>
            ) : !returns.length ? (
              <div className="px-5 py-10 text-center">
                <Package className="w-7 h-7 text-ivory/15 mx-auto mb-2" />
                <p className="text-xs text-ivory/40">Sin devoluciones registradas</p>
              </div>
            ) : (
              <div className="divide-y divide-ivory/10">
                {returns.map((ret) => {
                  const r = reasonMap[ret.reason];
                  const isOpen = expanded === ret.id;
                  return (
                    <div key={ret.id}>
                      <button onClick={() => setExpanded(isOpen ? null : ret.id)}
                        className="w-full px-5 py-3.5 flex items-center gap-3 hover:bg-white/[0.02] transition-colors text-left">
                        <span className={`px-2 py-0.5 rounded-lg text-[11px] font-medium shrink-0 ${r?.bg ?? ''} ${r?.color ?? ''}`}>
                          {r?.label ?? ret.reason}
                        </span>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm text-ivory truncate">
                            {ret.items.map((i) => i.product.name).join(', ')}
                          </p>
                          <p className="text-[11px] text-ivory/40">
                            {new Date(ret.createdAt).toLocaleString('es-AR')} · {ret.user.name}
                            {ret.refundDestination === 'VOUCHER' && (
                              <span className="ml-2 text-emerald-400 font-medium">· Crédito en Vale</span>
                            )}
                          </p>
                        </div>
                        <span className="text-sm font-semibold text-gold tabular-nums">{fmt(Number(ret.refundAmount))}</span>
                      </button>
                      {isOpen && (
                        <div className="px-5 pb-3.5 pt-1 bg-white/[0.02]">
                          <table className="w-full text-xs">
                            <thead>
                              <tr className="text-ivory/35">
                                <th className="text-left py-1">Producto</th>
                                <th className="text-center py-1">Cant.</th>
                                <th className="text-right py-1">P. Unit</th>
                                <th className="text-right py-1">Subtotal</th>
                              </tr>
                            </thead>
                            <tbody>
                              {ret.items.map((item, i) => (
                                <tr key={i} className="border-t border-ivory/10">
                                  <td className="py-1 text-ivory/75">{item.product.name}</td>
                                  <td className="py-1 text-center text-ivory/50 tabular-nums">{item.quantity}</td>
                                  <td className="py-1 text-right text-ivory/50 tabular-nums">{fmt(Number(item.unitPrice))}</td>
                                  <td className="py-1 text-right text-ivory/75 tabular-nums">{fmt(Number(item.subtotal))}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                          {ret.notes && <p className="text-[11px] text-ivory/40 mt-2">Nota: {ret.notes}</p>}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      ) : (
        /* Pestaña Vales y Gift Cards */
        <div className="space-y-4">
          {showVoucherForm && (
            <div className="bg-navy-light border border-ivory/15 rounded-2xl p-5 space-y-3.5">
              <h3 className="text-sm font-semibold text-ivory">Emitir Gift Card</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-[11px] text-ivory/50 mb-1 block">Monto ($)</label>
                  <DecimalInput
                    min={1}
                    value={gcAmount}
                    onChange={(e) => setGcAmount(e.target.value)}
                    placeholder="Ej: 25000"
                    className="w-full bg-white/5 border border-ivory/15 rounded-xl px-3 py-2 text-sm text-ivory tabular-nums outline-none focus:border-gold/50"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-ivory/50 mb-1 block">Validez (días · 0 = sin venc.)</label>
                  <input
                    type="number"
                    min={0}
                    value={gcDays}
                    onChange={(e) => setGcDays(e.target.value)}
                    className="w-full bg-white/5 border border-ivory/15 rounded-xl px-3 py-2 text-sm text-ivory tabular-nums outline-none focus:border-gold/50"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-ivory/50 mb-1 block">Referencia / Destinatario</label>
                  <input
                    value={gcNotes}
                    onChange={(e) => setGcNotes(e.target.value)}
                    placeholder="Opcional"
                    className="w-full bg-white/5 border border-ivory/15 rounded-xl px-3 py-2 text-sm text-ivory outline-none focus:border-gold/50"
                  />
                </div>
              </div>
              <div className="flex items-center justify-between gap-3 flex-wrap pt-1">
                <label className="inline-flex items-center gap-2 text-xs text-ivory/70 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={gcRegisterCash}
                    onChange={(e) => setGcRegisterCash(e.target.checked)}
                    className="accent-gold"
                  />
                  Registrar ingreso en caja abierta
                </label>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => setShowVoucherForm(false)} className="px-3.5 py-2 text-xs text-ivory/55 hover:text-ivory">
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={savingGc}
                    onClick={handleCreateGiftCard}
                    className="px-4 py-2 rounded-xl bg-gold text-navy text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                  >
                    {savingGc ? 'Emitiendo…' : 'Emitir Gift Card'}
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="relative flex-1 min-w-[220px] max-w-xs">
              <Search className="w-3.5 h-3.5 text-ivory/35 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={voucherSearch}
                onChange={(e) => setVoucherSearch(e.target.value)}
                placeholder="Buscar por código..."
                className="w-full bg-navy-light border border-ivory/15 rounded-xl pl-8 pr-3 py-1.5 text-xs text-ivory placeholder-ivory/30 outline-none focus:border-gold/50"
              />
            </div>
            <p className="text-xs text-ivory/50 tabular-nums">
              Saldo vigente circulante: <span className="font-semibold text-ivory">{fmt(activeVouchersBalance)}</span>
            </p>
          </div>

          <div className="bg-navy-light border border-ivory/10 rounded-2xl overflow-hidden">
            {filteredVouchers.length === 0 ? (
              <div className="py-10 text-center text-xs text-ivory/40">
                No hay vales ni Gift Cards emitidos todavía.
              </div>
            ) : (
              <div className="divide-y divide-ivory/10">
                {filteredVouchers.map((v) => {
                  const st = VOUCHER_STATUS[v.status] ?? VOUCHER_STATUS.ACTIVE;
                  return (
                    <div key={v.id} className="px-5 py-3 flex items-center justify-between gap-3 flex-wrap">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-sm font-semibold text-ivory">{v.code}</span>
                          <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full border ${st.cls}`}>
                            {st.label}
                          </span>
                          <span className="text-[10px] text-ivory/45">
                            {v.type === 'GIFT_CARD' ? 'Gift Card' : 'Vale de cambio'}
                          </span>
                        </div>
                        <p className="text-[11px] text-ivory/40 mt-0.5">
                          Emitido {new Date(v.createdAt).toLocaleDateString('es-AR')}
                          {v.expiresAt ? ` · Vence ${new Date(v.expiresAt).toLocaleDateString('es-AR')}` : ''}
                          {v.notes ? ` · ${v.notes}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <div className="text-right tabular-nums">
                          <p className="text-sm font-semibold text-gold">{fmt(Number(v.balance))}</p>
                          {Number(v.balance) !== Number(v.initialAmount) && (
                            <p className="text-[10px] text-ivory/40">de {fmt(Number(v.initialAmount))}</p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => copyCode(v.code)}
                          className="p-1.5 text-ivory/45 hover:text-ivory rounded-lg hover:bg-white/5"
                          title="Copiar código"
                        >
                          {copiedCode === v.code ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                        </button>
                        {v.status === 'ACTIVE' && (
                          <button
                            type="button"
                            onClick={() => handleCancelVoucher(v)}
                            className="p-1.5 text-ivory/40 hover:text-red-400 rounded-lg hover:bg-red-500/10"
                            title="Anular vale"
                          >
                            <Ban className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
