'use client';

import { useState, useEffect } from 'react';
import { X, Scale, QrCode, CheckCircle2, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { isWebSerialSupported, readScaleWeightWebSerial } from '@/lib/scale-parser';
import type { ModifierGroup } from '@/components/products/RecipeModifiersEditor';
import { DecimalInput } from '@/components/ui/DecimalInput';

const fmt = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);

/* ── 1. Modal de Peso Fraccionado / Balanza ── */
interface WeightModalProps {
  productName: string;
  pricePerUnit: number;
  unit: string;
  initialWeight?: number;
  onCancel: () => void;
  onConfirm: (weightQty: number) => void;
}

export function PosWeightModal({
  productName,
  pricePerUnit,
  unit,
  initialWeight,
  onCancel,
  onConfirm,
}: WeightModalProps) {
  const [weightStr, setWeightStr] = useState(initialWeight ? String(initialWeight) : '0.250');
  const [amountStr, setAmountStr] = useState(
    initialWeight ? String(Math.round(initialWeight * pricePerUnit)) : String(Math.round(0.25 * pricePerUnit)),
  );
  const [readingScale, setReadingScale] = useState(false);

  const handleWeightChange = (val: string) => {
    setWeightStr(val);
    const w = parseFloat(val.replace(',', '.'));
    if (!Number.isNaN(w) && w >= 0) {
      setAmountStr(String(Math.round(w * pricePerUnit)));
    }
  };

  const handleAmountChange = (val: string) => {
    setAmountStr(val);
    const a = parseFloat(val.replace(',', '.'));
    if (!Number.isNaN(a) && a >= 0 && pricePerUnit > 0) {
      setWeightStr((a / pricePerUnit).toFixed(3));
    }
  };

  const handleReadScale = async () => {
    setReadingScale(true);
    try {
      const kg = await readScaleWeightWebSerial();
      handleWeightChange(String(kg));
      toast.success(`Peso leído de balanza: ${kg} ${unit}`);
    } catch (err: any) {
      toast.error(err?.message || 'No se pudo leer la balanza');
    } finally {
      setReadingScale(false);
    }
  };

  const wNum = parseFloat(weightStr.replace(',', '.'));
  const valid = !Number.isNaN(wNum) && wNum > 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-md bg-navy-light border border-gold/25 rounded-3xl p-6 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-gold flex items-center gap-1.5">
              <Scale className="w-3.5 h-3.5" /> Venta por peso ({unit})
            </p>
            <h3 className="text-base font-extrabold text-ivory mt-0.5">{productName}</h3>
            <p className="text-xs text-ivory/55">{fmt(pricePerUnit)} por {unit}</p>
          </div>
          <button type="button" onClick={onCancel} className="p-2 rounded-xl hover:bg-white/10 text-ivory/60">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-ivory/75 mb-1">Cantidad ({unit})</label>
            <DecimalInput
              step="0.005"
              min="0.001"
              value={weightStr}
              onChange={(e) => handleWeightChange(e.target.value)}
              className="w-full bg-navy border border-ivory/20 focus:border-gold rounded-xl px-3.5 py-2.5 text-base font-bold text-ivory tabular-nums outline-none"
              autoFocus
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-ivory/75 mb-1">O por importe ($)</label>
            <DecimalInput
              min="1"
              value={amountStr}
              onChange={(e) => handleAmountChange(e.target.value)}
              className="w-full bg-navy border border-ivory/20 focus:border-gold rounded-xl px-3.5 py-2.5 text-base font-bold text-gold tabular-nums outline-none"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {[0.1, 0.25, 0.5, 1].map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => handleWeightChange(String(preset))}
              className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-gold/15 border border-ivory/15 hover:border-gold/40 text-xs font-bold text-ivory"
            >
              {preset < 1 ? `${preset * 1000} g` : `1 ${unit}`}
            </button>
          ))}
          {isWebSerialSupported() && (
            <button
              type="button"
              disabled={readingScale}
              onClick={handleReadScale}
              className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-xs font-bold text-amber-300"
            >
              {readingScale ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Scale className="w-3.5 h-3.5" />}
              Leer balanza
            </button>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-ivory/10">
          <button type="button" onClick={onCancel} className="px-4 py-2 rounded-xl bg-white/5 text-xs font-semibold text-ivory/70">
            Cancelar
          </button>
          <button
            type="button"
            disabled={!valid}
            onClick={() => valid && onConfirm(wNum)}
            className="px-5 py-2.5 rounded-xl bg-gold hover:bg-gold-light text-navy font-extrabold text-sm disabled:opacity-40"
          >
            Agregar · {valid ? fmt(wNum * pricePerUnit) : '$0'}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ── 2. Modal de Modificadores con Precio ── */
export interface SelectedModifier {
  groupName: string;
  optionName: string;
  priceDelta: number;
}

interface ModifierPickerModalProps {
  productName: string;
  basePrice: number;
  groups: ModifierGroup[];
  onCancel: () => void;
  onConfirm: (selected: SelectedModifier[]) => void;
}

export function PosModifierPickerModal({
  productName,
  basePrice,
  groups,
  onCancel,
  onConfirm,
}: ModifierPickerModalProps) {
  const [chosen, setChosen] = useState<Record<string, string[]>>({});

  const toggle = (grp: ModifierGroup, optId: string) => {
    setChosen((prev) => {
      const current = prev[grp.id] ?? [];
      if (grp.multiSelect) {
        return {
          ...prev,
          [grp.id]: current.includes(optId) ? current.filter((x) => x !== optId) : [...current, optId],
        };
      }
      return { ...prev, [grp.id]: current.includes(optId) ? [] : [optId] };
    });
  };

  const selectedList: SelectedModifier[] = [];
  for (const g of groups) {
    const ids = chosen[g.id] ?? [];
    for (const o of g.options) {
      if (ids.includes(o.id) && o.name.trim()) {
        selectedList.push({ groupName: g.name, optionName: o.name, priceDelta: Number(o.priceDelta) || 0 });
      }
    }
  }

  const missingRequired = groups.some((g) => g.required && (chosen[g.id]?.length ?? 0) === 0);
  const finalPrice = basePrice + selectedList.reduce((s, m) => s + m.priceDelta, 0);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-md bg-navy-light border border-gold/25 rounded-3xl p-6 space-y-4 shadow-2xl max-h-[88vh] flex flex-col">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-extrabold text-ivory">{productName}</h3>
            <p className="text-xs text-ivory/55">Elegí los adicionales u opciones</p>
          </div>
          <button type="button" onClick={onCancel} className="p-2 rounded-xl hover:bg-white/10 text-ivory/60">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-y-auto space-y-4 flex-1">
          {groups.map((grp) => (
            <div key={grp.id} className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-ivory">{grp.name}</p>
                {grp.required && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300">
                    Obligatorio
                  </span>
                )}
              </div>
              <div className="grid grid-cols-1 gap-1.5">
                {grp.options.filter((o) => o.name.trim()).map((opt) => {
                  const active = (chosen[grp.id] ?? []).includes(opt.id);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => toggle(grp, opt.id)}
                      className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-xs font-semibold transition-colors ${
                        active
                          ? 'bg-gold/15 border-gold text-ivory'
                          : 'bg-navy border-ivory/10 text-ivory/75 hover:border-ivory/30'
                      }`}
                    >
                      <span>{opt.name}</span>
                      <span className="tabular-nums font-bold text-gold">
                        {opt.priceDelta > 0 ? `+${fmt(opt.priceDelta)}` : 'Sin cargo'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-ivory/10">
          <button type="button" onClick={onCancel} className="px-4 py-2 rounded-xl bg-white/5 text-xs font-semibold text-ivory/70">
            Cancelar
          </button>
          <button
            type="button"
            disabled={missingRequired}
            onClick={() => onConfirm(selectedList)}
            className="px-5 py-2.5 rounded-xl bg-gold hover:bg-gold-light text-navy font-extrabold text-sm disabled:opacity-40"
          >
            Agregar · {fmt(finalPrice)}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ── 3. Modal de Cobro QR Dinámico / Mercado Pago Point ── */
interface MpQrCheckoutModalProps {
  amount: number;
  onQrGenerated?: (qrData: string) => void;
  onCancel: () => void;
  onApproved: () => void;
}

export function PosMpQrModal({ amount, onQrGenerated, onCancel, onApproved }: MpQrCheckoutModalProps) {
  const [txId, setTxId] = useState<string | null>(null);
  const [qrData, setQrData] = useState<string | null>(null);
  const [sandbox, setSandbox] = useState(true);
  const [status, setStatus] = useState<'loading' | 'pending' | 'approved' | 'error'>('loading');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [simulating, setSimulating] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setErrorMsg(null);
    api
      .post<{ id: string; qrData: string; sandbox: boolean }>('/payments/point-qr', { amount })
      .then((r) => {
        if (cancelled) return;
        setTxId(r.data.id);
        setQrData(r.data.qrData);
        setSandbox(r.data.sandbox);
        setStatus('pending');
        onQrGenerated?.(r.data.qrData);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          const msg =
            (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
            'No se pudo generar el QR de cobro.';
          setErrorMsg(msg);
          setStatus('error');
        }
      });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [amount]);

  useEffect(() => {
    if (!txId || status !== 'pending') return;
    const t = setInterval(async () => {
      try {
        const res = await api.get<{ status: string }>(`/payments/${txId}/status`, {
          headers: { 'x-no-cache': '1' },
        });
        if (res.data.status === 'approved') {
          setStatus('approved');
          setTimeout(() => onApproved(), 700);
        }
      } catch {}
    }, 2500);
    return () => clearInterval(t);
  }, [txId, status, onApproved]);

  const handleSimulate = async () => {
    if (!txId) return;
    setSimulating(true);
    try {
      await api.post(`/payments/${txId}/simulate-approve`);
      setStatus('approved');
      toast.success('Cobro QR aprobado');
      setTimeout(() => onApproved(), 600);
    } catch {
      toast.error('No se pudo aprobar el cobro de prueba');
    } finally {
      setSimulating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-sm bg-navy-light border border-cyan-500/35 rounded-3xl p-6 text-center space-y-4 shadow-2xl">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-cyan-400 uppercase tracking-wider">
            <QrCode className="w-4 h-4" /> Cobro QR / Point
          </span>
          <button type="button" onClick={onCancel} className="p-1.5 rounded-lg hover:bg-white/10 text-ivory/60">
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-3xl font-black text-gold tabular-nums">{fmt(amount)}</p>

        {status === 'loading' && (
          <div className="py-10 flex justify-center"><Loader2 className="w-8 h-8 animate-spin text-cyan-400" /></div>
        )}
        {status === 'error' && (
          <div className="py-4 space-y-2">
            <p className="text-xs font-semibold text-red-400">No se pudo generar el QR de cobro.</p>
            {errorMsg && errorMsg !== 'No se pudo generar el QR de cobro.' && (
              <p className="text-[11px] text-red-300/80 bg-red-500/10 border border-red-500/25 rounded-xl px-3 py-2 break-words">
                {errorMsg}
              </p>
            )}
          </div>
        )}
        {status === 'approved' && (
          <div className="py-8 space-y-2">
            <CheckCircle2 className="w-12 h-12 text-emerald-400 mx-auto" />
            <p className="text-sm font-bold text-emerald-300">¡Pago acreditado! Registrando venta…</p>
          </div>
        )}
        {status === 'pending' && qrData && (
          <div className="space-y-3">
            <div className="bg-white p-3 rounded-2xl inline-block shadow-lg">
              <img
                src={`https://api.qrserver.com/v1/create-qr-code/?size=200x200&margin=8&data=${encodeURIComponent(qrData)}`}
                alt="QR Mercado Pago"
                width={190}
                height={190}
                className="block"
              />
            </div>
            <p className="text-xs text-ivory/65">Esperando confirmación automática del pago…</p>
            {sandbox && (
              <button
                type="button"
                disabled={simulating}
                onClick={handleSimulate}
                className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold disabled:opacity-50"
              >
                {simulating ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                Simular pago aprobado (prueba local)
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
