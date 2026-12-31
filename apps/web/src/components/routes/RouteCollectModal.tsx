'use client';

import { useState, useMemo } from 'react';
import { X, Banknote, CreditCard, ArrowLeftRight, BookOpen, Loader2, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { DecimalInput } from '@/components/ui/DecimalInput';

type DirectPayMethod = 'CASH' | 'TRANSFER' | 'CARD';
type CollectMode = 'FULL' | 'PARTIAL' | 'CREDIT';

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

export interface DriverCollectionReport {
  mode: 'FULL' | 'PARTIAL' | 'CREDIT_ACCOUNT' | 'UNCOLLECTED';
  method?: 'CASH' | 'TRANSFER' | 'CARD' | 'OTHER' | null;
  amount?: number | null;
  notes?: string | null;
  reportedById?: string;
  reportedByName?: string;
  reportedAt?: string;
}

interface Props {
  routeId?: string;
  orderId?: string;
  stop: RouteCollectStop;
  disabledPaymentMethods: string[];
  driverReport?: DriverCollectionReport | null;
  onClose: () => void;
  onCollected: () => void;
}

const DIRECT_METHODS: Array<{ key: DirectPayMethod; label: string; icon: typeof Banknote }> = [
  { key: 'CASH',     label: 'Efectivo',      icon: Banknote },
  { key: 'TRANSFER', label: 'Transferencia', icon: ArrowLeftRight },
  { key: 'CARD',     label: 'Tarjeta',       icon: CreditCard },
];

const fmtARS = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 2 }).format(n);

export default function RouteCollectModal({
  routeId,
  orderId,
  stop,
  disabledPaymentMethods,
  driverReport,
  onClose,
  onCollected,
}: Props) {
  const total = Math.round(Number(stop.orderMeta?.total ?? stop.amountToCollect ?? 0) * 100) / 100;
  const disabledSet = useMemo(() => new Set(disabledPaymentMethods ?? []), [disabledPaymentMethods]);

  const directMethods = useMemo(
    () => DIRECT_METHODS.filter((m) => !disabledSet.has(m.key)),
    [disabledSet],
  );
  const canUseCredit = Boolean(stop.clientId) && !disabledSet.has('CREDIT_ACCOUNT');

  const initialMode: CollectMode =
    driverReport?.mode === 'CREDIT_ACCOUNT' && canUseCredit
      ? 'CREDIT'
      : driverReport?.mode === 'PARTIAL' && canUseCredit
        ? 'PARTIAL'
        : 'FULL';
  const initialMethod: DirectPayMethod =
    driverReport?.method && directMethods.some((m) => m.key === driverReport.method)
      ? (driverReport.method as DirectPayMethod)
      : (directMethods[0]?.key ?? 'CASH');

  const [mode, setMode] = useState<CollectMode>(initialMode);
  const [method, setMethod] = useState<DirectPayMethod>(initialMethod);
  const [partialAmount, setPartialAmount] = useState(
    driverReport?.mode === 'PARTIAL' && driverReport.amount ? String(driverReport.amount) : '',
  );
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState(driverReport?.notes ?? '');
  const [submitting, setSubmitting] = useState(false);

  const parsedPartial = Math.round((parseFloat(partialAmount) || 0) * 100) / 100;
  const creditRemainder = Math.max(0, Math.round((total - parsedPartial) * 100) / 100);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    let payments: Array<{ method: DirectPayMethod | 'CREDIT_ACCOUNT'; amount: number; reference?: string }> = [];

    if (mode === 'CREDIT') {
      if (!canUseCredit) {
        toast.error('Este cliente no tiene Cuenta Corriente habilitada');
        return;
      }
      payments = [{ method: 'CREDIT_ACCOUNT', amount: total }];
    } else if (mode === 'FULL') {
      if (directMethods.length === 0) {
        toast.error('No hay medios de pago habilitados en Configuración');
        return;
      }
      payments = [{ method, amount: total, reference: reference.trim() || undefined }];
    } else {
      if (!canUseCredit) {
        toast.error('El pago parcial requiere que el cliente tenga Cuenta Corriente habilitada');
        return;
      }
      if (directMethods.length === 0) {
        toast.error('No hay medios de pago habilitados en Configuración');
        return;
      }
      if (!(parsedPartial > 0) || parsedPartial >= total) {
        toast.error(`Ingresá un monto parcial mayor a $0 y menor a ${fmtARS(total)}`);
        return;
      }
      payments = [
        { method, amount: parsedPartial, reference: reference.trim() || undefined },
        { method: 'CREDIT_ACCOUNT', amount: creditRemainder },
      ];
    }

    setSubmitting(true);
    try {
      const endpoint = orderId
        ? `/menu/orders/${orderId}/collect`
        : `/routes/${routeId}/stops/${stop.id}/collect`;
      await api.post(endpoint, {
        payments,
        notes: notes.trim() || null,
      });
      toast.success(
        mode === 'CREDIT'
          ? `Enviado a Cuenta Corriente (${fmtARS(total)})`
          : mode === 'PARTIAL'
            ? `Pago parcial registrado (${fmtARS(parsedPartial)}) · Resto a Cta. Cte. (${fmtARS(creditRemainder)})`
            : `Pago completo registrado (${fmtARS(total)})`,
      );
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
            <h3 className="text-sm font-bold text-ivory truncate">Registrar pago · {stop.label}</h3>
            <p className="text-[11px] text-ivory/50 mt-0.5">
              {stop.orderMeta ? `Pedido #${stop.orderMeta.orderNumber}` : 'Entrega en ruta'} · Solo Administrador
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 text-ivory/50 hover:text-ivory rounded-lg">
            <X className="w-4 h-4" />
          </button>
        </div>
        {driverReport && (
          <div className="px-5 py-2.5 bg-sky-500/10 border-b border-sky-500/25 text-xs text-ivory/85">
            <span className="font-bold text-sky-400">Informado por {driverReport.reportedByName || 'Repartidor'}:</span>{' '}
            {driverReport.mode === 'FULL'
              ? `Pago completo (${driverReport.method === 'TRANSFER' ? 'Transferencia' : driverReport.method === 'CARD' ? 'Tarjeta' : 'Efectivo'})`
              : driverReport.mode === 'PARTIAL'
                ? `Pago parcial ${driverReport.amount ? fmtARS(driverReport.amount) : ''} (${driverReport.method === 'TRANSFER' ? 'Transferencia' : driverReport.method === 'CARD' ? 'Tarjeta' : 'Efectivo'}) + Cta. Cte.`
                : driverReport.mode === 'CREDIT_ACCOUNT'
                  ? 'Cuenta corriente'
                  : 'Sin cobrar / No entregado'}
            {driverReport.notes ? ` · "${driverReport.notes}"` : ''}
          </div>
        )}

        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto flex-1">
          {/* Resumen de monto */}
          <div className="rounded-xl bg-gold/10 border border-gold/25 px-4 py-3 flex items-center justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold text-gold uppercase tracking-wide">Total del pedido</p>
              {stop.orderMeta && stop.orderMeta.items.length > 0 && (
                <p className="text-[11px] text-ivory/60 mt-0.5">
                  {stop.orderMeta.items.length} ítem(s)
                </p>
              )}
            </div>
            <p className="text-2xl font-extrabold text-ivory tabular-nums">{fmtARS(total)}</p>
          </div>

          {/* Selector de modalidad: Pago completo | Pago parcial | Cuenta Corriente */}
          <div className="grid grid-cols-3 gap-1.5">
            {([
              { id: 'FULL' as const, label: 'Pago completo', disabled: directMethods.length === 0 },
              { id: 'PARTIAL' as const, label: 'Pago parcial', disabled: !canUseCredit || directMethods.length === 0 },
              { id: 'CREDIT' as const, label: 'Cta. Corriente', disabled: !canUseCredit },
            ]).map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={opt.disabled}
                onClick={() => setMode(opt.id)}
                className={`py-2 px-2 rounded-xl border text-xs font-bold transition-colors disabled:opacity-35 ${
                  mode === opt.id
                    ? 'bg-gold text-navy border-gold'
                    : 'bg-navy/50 border-ivory/15 text-ivory/75 hover:border-gold/40'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {mode === 'CREDIT' ? (
            <div className="rounded-xl bg-navy/50 border border-ivory/15 p-3.5 flex items-start gap-2.5">
              <BookOpen className="w-4 h-4 text-gold shrink-0 mt-0.5" />
              <div className="text-xs text-ivory/80 space-y-0.5">
                <p className="font-bold text-ivory">Mandar todo a Cuenta Corriente</p>
                <p className="text-[11px] text-ivory/55">
                  Se cargará el total de <strong>{fmtARS(total)}</strong> al saldo de Cuenta Corriente de {stop.label}.
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-3 rounded-xl bg-navy/50 border border-ivory/10 p-3.5">
              <div>
                <label className="block text-[11px] font-semibold text-ivory/65 mb-1.5">Medio de pago</label>
                <div className={`grid gap-1.5 ${directMethods.length === 1 ? 'grid-cols-1' : directMethods.length === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}>
                  {directMethods.map((m) => {
                    const Icon = m.icon;
                    const active = method === m.key;
                    return (
                      <button
                        key={m.key}
                        type="button"
                        onClick={() => setMethod(m.key)}
                        className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl border text-xs font-semibold transition-colors ${
                          active
                            ? 'bg-gold text-navy border-gold'
                            : 'bg-navy border-ivory/15 text-ivory/75 hover:border-gold/40'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{m.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {mode === 'PARTIAL' && (
                <div className="space-y-1.5">
                  <label className="block text-[11px] font-semibold text-ivory/65">Monto entregado ($)</label>
                  <DecimalInput
                    step="0.01"
                    min="0.01"
                    required
                    value={partialAmount}
                    onChange={(e) => setPartialAmount(e.target.value)}
                    placeholder="Ej: 15000"
                    className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-2 text-sm font-bold tabular-nums text-ivory outline-none"
                  />
                  {parsedPartial > 0 && parsedPartial < total && (
                    <p className="text-[11px] text-amber-400 font-semibold">
                      Resto a Cuenta Corriente: <span className="tabular-nums">{fmtARS(creditRemainder)}</span>
                    </p>
                  )}
                </div>
              )}

              <div>
                <label className="block text-[11px] text-ivory/55 mb-1">Referencia / comprobante (opcional)</label>
                <input
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  placeholder="N° transferencia / alias"
                  className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-1.5 text-xs text-ivory outline-none"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-[11px] text-ivory/55 mb-1">Observación (opcional)</label>
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ej: Pagó al entregar"
              className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-2 text-xs text-ivory outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-ivory/10">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/80"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold disabled:opacity-45"
            >
              {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
              {mode === 'CREDIT' ? 'Enviar a Cta. Cte.' : 'Confirmar pago'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
