'use client';

import { useState, useMemo } from 'react';
import { X, Banknote, CreditCard, ArrowLeftRight, BookOpen, Plus, Trash2, Loader2, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { DecimalInput } from '@/components/ui/DecimalInput';

type PayMethod = 'CASH' | 'TRANSFER' | 'CARD' | 'CREDIT_ACCOUNT';

interface PaymentRow {
  id: string;
  method: PayMethod;
  amount: string;
  reference: string;
}

export interface RouteCollectStop {
  id: string;
  label: string;
  clientId?: string | null;
  amountToCollect?: string | number | null;
  orderMeta?: {
    orderNumber: number;
    total: number;
    items: Array<{ name: string; quantity: number; subtotal: number }>;
    saleId: string | null;
  } | null;
}

interface Props {
  routeId: string;
  stop: RouteCollectStop;
  disabledPaymentMethods: string[];
  onClose: () => void;
  onCollected: () => void;
}

const ALL_METHODS: Array<{ key: PayMethod; label: string; icon: typeof Banknote }> = [
  { key: 'CASH',           label: 'Efectivo',         icon: Banknote },
  { key: 'TRANSFER',       label: 'Transferencia',    icon: ArrowLeftRight },
  { key: 'CARD',           label: 'Tarjeta',          icon: CreditCard },
  { key: 'CREDIT_ACCOUNT', label: 'Cuenta Corriente', icon: BookOpen },
];

const fmtARS = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 2 }).format(n);

export default function RouteCollectModal({
  routeId,
  stop,
  disabledPaymentMethods,
  onClose,
  onCollected,
}: Props) {
  const total = Math.round(Number(stop.orderMeta?.total ?? stop.amountToCollect ?? 0) * 100) / 100;

  const availableMethods = useMemo(() => {
    const disabled = new Set(disabledPaymentMethods ?? []);
    return ALL_METHODS.filter((m) => {
      if (disabled.has(m.key)) return false;
      if (m.key === 'CREDIT_ACCOUNT' && !stop.clientId) return false;
      return true;
    });
  }, [disabledPaymentMethods, stop.clientId]);

  const defaultMethod: PayMethod = availableMethods[0]?.key ?? 'CASH';
  const [rows, setRows] = useState<PaymentRow[]>([
    { id: 'p-1', method: defaultMethod, amount: String(total), reference: '' },
  ]);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const sumPaid = useMemo(
    () => Math.round(rows.reduce((acc, r) => acc + (parseFloat(r.amount) || 0), 0) * 100) / 100,
    [rows],
  );
  const remaining = Math.round((total - sumPaid) * 100) / 100;

  const handleAddSplit = () => {
    if (rows.length >= 4 || availableMethods.length < 2) return;
    const used = new Set(rows.map((r) => r.method));
    const nextMethod = availableMethods.find((m) => !used.has(m.key))?.key ?? availableMethods[0].key;
    setRows((prev) => [
      ...prev,
      { id: `p-${Date.now().toString(36)}`, method: nextMethod, amount: remaining > 0 ? String(remaining) : '', reference: '' },
    ]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (availableMethods.length === 0) {
      toast.error('No hay medios de pago habilitados en Configuración');
      return;
    }
    const cleanPayments = rows
      .map((r) => ({
        method: r.method,
        amount: Math.round((parseFloat(r.amount) || 0) * 100) / 100,
        reference: r.reference.trim() || undefined,
      }))
      .filter((p) => p.amount > 0);

    if (cleanPayments.length === 0) {
      toast.error('Ingresá un monto válido para cobrar');
      return;
    }
    if (Math.abs(remaining) > 0.05) {
      toast.error(`El total ingresado (${fmtARS(sumPaid)}) debe coincidir con ${fmtARS(total)}`);
      return;
    }

    setSubmitting(true);
    try {
      await api.post(`/routes/${routeId}/stops/${stop.id}/collect`, {
        payments: cleanPayments,
        notes: notes.trim() || null,
      });
      toast.success(`Cobro registrado (${fmtARS(total)}) y entrega completada`);
      onCollected();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo registrar el cobro');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center p-3 sm:p-4 bg-black/70 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-navy-light border border-ivory/15 shadow-2xl overflow-hidden max-h-[92dvh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-ivory/10 flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-ivory truncate">Cobrar entrega · {stop.label}</h3>
            <p className="text-[11px] text-ivory/50 mt-0.5">
              {stop.orderMeta ? `Pedido #${stop.orderMeta.orderNumber}` : 'Cobro directo en ruta'} · Solo medios aceptados por el comercio
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 text-ivory/50 hover:text-ivory rounded-lg">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto flex-1">
          {/* Resumen de monto */}
          <div className="rounded-xl bg-gold/10 border border-gold/25 px-4 py-3 flex items-center justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold text-gold uppercase tracking-wide">Total a cobrar</p>
              {stop.orderMeta && stop.orderMeta.items.length > 0 && (
                <p className="text-[11px] text-ivory/60 mt-0.5">
                  {stop.orderMeta.items.length} ítem(s) en el pedido
                </p>
              )}
            </div>
            <p className="text-2xl font-extrabold text-ivory tabular-nums">{fmtARS(total)}</p>
          </div>

          {availableMethods.length === 0 ? (
            <p className="text-xs text-rose-400 text-center py-4">
              No hay medios de pago habilitados. Activá al menos uno en Configuración → Operación y Cobros.
            </p>
          ) : (
            <div className="space-y-3">
              {rows.map((row, idx) => (
                <div key={row.id} className="rounded-xl bg-navy/50 border border-ivory/10 p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-ivory/65">
                      {rows.length > 1 ? `Pago #${idx + 1}` : 'Medio de pago'}
                    </span>
                    {rows.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setRows((prev) => prev.filter((r) => r.id !== row.id))}
                        className="p-1 text-ivory/45 hover:text-red-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    {availableMethods.map((m) => {
                      const Icon = m.icon;
                      const active = row.method === m.key;
                      return (
                        <button
                          key={m.key}
                          type="button"
                          onClick={() =>
                            setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, method: m.key } : r)))
                          }
                          className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl border text-xs font-semibold transition-colors ${
                            active
                              ? 'bg-gold text-navy border-gold shadow-xs'
                              : 'bg-navy border-ivory/15 text-ivory/75 hover:border-gold/40'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{m.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] text-ivory/50 mb-1">Monto ($)</label>
                      <DecimalInput
                        step="0.01"
                        min="0.01"
                        required
                        value={row.amount}
                        onChange={(e) =>
                          setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, amount: e.target.value } : r)))
                        }
                        className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-lg px-2.5 py-1.5 text-sm font-bold tabular-nums text-ivory outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-ivory/50 mb-1">Referencia (opcional)</label>
                      <input
                        value={row.reference}
                        onChange={(e) =>
                          setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, reference: e.target.value } : r)))
                        }
                        placeholder="N° comp. / alias"
                        className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-lg px-2.5 py-1.5 text-xs text-ivory outline-none"
                      />
                    </div>
                  </div>
                </div>
              ))}

              {availableMethods.length > 1 && rows.length < 4 && (
                <button
                  type="button"
                  onClick={handleAddSplit}
                  className="w-full py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-dashed border-ivory/20 text-xs font-semibold text-ivory/75 inline-flex items-center justify-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" /> Dividir en pago mixto
                </button>
              )}

              {Math.abs(remaining) > 0.05 && (
                <p className="text-xs font-semibold text-amber-400 text-center">
                  {remaining > 0 ? `Faltan ${fmtARS(remaining)} para completar el total` : `Sobran ${fmtARS(Math.abs(remaining))}`}
                </p>
              )}

              <div>
                <label className="block text-[11px] text-ivory/55 mb-1">Observación (opcional)</label>
                <input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Ej: Recibió encargado del local"
                  className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-2 text-xs text-ivory outline-none"
                />
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-ivory/10">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/75"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting || availableMethods.length === 0 || Math.abs(remaining) > 0.05}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold disabled:opacity-40"
            >
              {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
              Confirmar cobro y entregar
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
