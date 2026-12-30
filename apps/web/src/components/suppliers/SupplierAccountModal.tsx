'use client';

import { useEffect, useState } from 'react';
import { X, Wallet, Plus, Loader2, CheckCircle2, Clock } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { CustomDatePicker } from '@/components/ui/CustomDatePicker';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { DecimalInput } from '@/components/ui/DecimalInput';

interface AccountData {
  supplier: { id: string; name: string; cuit?: string | null };
  summary: { totalPurchased: number; totalPaid: number; balanceOwed: number };
  purchases: Array<{
    id: string;
    total: string;
    paidAmount: string;
    paymentStatus: string;
    invoiceNumber?: string | null;
    invoiceType?: string | null;
    dueDate?: string | null;
    notes?: string | null;
    createdAt: string;
  }>;
  payments: Array<{
    id: string;
    amount: string;
    method: string;
    checkNumber?: string | null;
    checkDueDate?: string | null;
    notes?: string | null;
    createdAt: string;
  }>;
}

interface Props {
  supplierId: string;
  onClose: () => void;
  onUpdated?: () => void;
}

const fmt = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);

const METHOD_LABEL: Record<string, string> = {
  CASH: 'Efectivo',
  TRANSFER: 'Transferencia',
  CARD: 'Tarjeta',
  CHECK: 'Cheque',
};

export default function SupplierAccountModal({ supplierId, onClose, onUpdated }: Props) {
  const [data, setData] = useState<AccountData | null>(null);
  const [loading, setLoading] = useState(true);
  const [showPay, setShowPay] = useState(false);

  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<'TRANSFER' | 'CASH' | 'CARD' | 'CHECK'>('TRANSFER');
  const [checkNumber, setCheckNumber] = useState('');
  const [checkDueDate, setCheckDueDate] = useState('');
  const [notes, setNotes] = useState('');
  const [deductFromCash, setDeductFromCash] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.get<AccountData>(`/suppliers/${supplierId}/account`);
      setData(res.data);
      if (res.data.summary.balanceOwed > 0 && !amount) {
        setAmount(String(res.data.summary.balanceOwed));
      }
    } catch {
      toast.error('No se pudo cargar la cuenta corriente');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [supplierId]); // eslint-disable-line react-hooks/exhaustive-deps

  const handlePay = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = parseFloat(amount);
    if (!Number.isFinite(num) || num <= 0) {
      toast.error('Ingresá un monto válido');
      return;
    }
    setSaving(true);
    try {
      await api.post(`/suppliers/${supplierId}/payments`, {
        amount: num,
        method,
        checkNumber: method === 'CHECK' && checkNumber.trim() ? checkNumber.trim() : undefined,
        checkDueDate: method === 'CHECK' && checkDueDate ? checkDueDate : undefined,
        notes: notes.trim() || undefined,
        deductFromCash: method === 'CASH' ? deductFromCash : false,
      });
      toast.success('Pago registrado correctamente');
      setShowPay(false);
      setAmount('');
      setCheckNumber('');
      setCheckDueDate('');
      setNotes('');
      await load();
      onUpdated?.();
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Error al registrar el pago');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <div className="bg-navy border border-ivory/15 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-ivory/10 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-ivory flex items-center gap-2">
              <Wallet className="w-4 h-4 text-gold" />
              Cuenta corriente · {data?.supplier.name ?? 'Proveedor'}
            </h3>
            {data?.supplier.cuit && (
              <p className="text-[11px] text-ivory/45 mt-0.5 font-mono">CUIT {data.supplier.cuit}</p>
            )}
          </div>
          <button type="button" onClick={onClose} className="p-1.5 text-ivory/40 hover:text-ivory rounded-lg">
            <X className="w-4 h-4" />
          </button>
        </div>

        {loading || !data ? (
          <div className="py-16 flex items-center justify-center gap-2 text-xs text-ivory/45">
            <Loader2 className="w-4 h-4 animate-spin" /> Cargando extracto...
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {/* Resumen en franja limpia */}
            <div className="grid grid-cols-3 divide-x divide-ivory/10 rounded-xl border border-ivory/10 bg-white/[0.02]">
              <div className="p-3">
                <p className="text-[10px] uppercase tracking-wide text-ivory/45">Comprado</p>
                <p className="text-sm font-semibold text-ivory tabular-nums mt-0.5">{fmt(data.summary.totalPurchased)}</p>
              </div>
              <div className="p-3">
                <p className="text-[10px] uppercase tracking-wide text-ivory/45">Abonado</p>
                <p className="text-sm font-semibold text-emerald-400 tabular-nums mt-0.5">{fmt(data.summary.totalPaid)}</p>
              </div>
              <div className="p-3 flex items-center justify-between gap-2">
                <div>
                  <p className="text-[10px] uppercase tracking-wide text-ivory/45">Saldo adeudado</p>
                  <p className={`text-sm font-bold tabular-nums mt-0.5 ${data.summary.balanceOwed > 0 ? 'text-amber-300' : 'text-ivory/60'}`}>
                    {fmt(data.summary.balanceOwed)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPay((v) => !v)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-gold text-navy text-[11px] font-semibold hover:opacity-90 shrink-0"
                >
                  <Plus className="w-3 h-3" /> Pagar
                </button>
              </div>
            </div>

            {/* Formulario rápido de pago */}
            {showPay && (
              <form onSubmit={handlePay} className="rounded-xl border border-ivory/15 bg-white/[0.03] p-4 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] text-ivory/50 mb-1">Monto a pagar ($)</label>
                    <DecimalInput
                      min={1}
                      step="any"
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      required
                      className="w-full bg-navy-light border border-ivory/15 focus:border-gold/50 rounded-xl px-3 py-2 text-xs text-ivory tabular-nums outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-ivory/50 mb-1">Medio de pago</label>
                    <CustomSelect
                      value={method}
                      onChange={(v) => setMethod(v as 'TRANSFER' | 'CASH' | 'CARD' | 'CHECK')}
                      options={[
                        { value: 'TRANSFER', label: 'Transferencia' },
                        { value: 'CASH', label: 'Efectivo' },
                        { value: 'CHECK', label: 'Cheque' },
                        { value: 'CARD', label: 'Tarjeta' },
                      ]}
                      buttonClassName="!py-2 !px-3 !text-xs !rounded-xl !border-ivory/15"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-ivory/50 mb-1">Referencia / Nota</label>
                    <input
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Ej: Factura 0001-0042"
                      className="w-full bg-navy-light border border-ivory/15 focus:border-gold/50 rounded-xl px-3 py-2 text-xs text-ivory outline-none"
                    />
                  </div>
                </div>
                {method === 'CHECK' && (
                  <div className="grid grid-cols-2 gap-2.5">
                    <input
                      value={checkNumber}
                      onChange={(e) => setCheckNumber(e.target.value)}
                      placeholder="N° de cheque"
                      className="bg-navy-light border border-ivory/15 rounded-xl px-3 py-1.5 text-xs text-ivory outline-none"
                    />
                    <CustomDatePicker
                      value={checkDueDate}
                      onChange={setCheckDueDate}
                      allowClear
                      placeholder="Vto. cheque"
                      buttonClassName="!py-1.5 !bg-navy-light"
                    />
                  </div>
                )}
                <div className="flex items-center justify-between gap-2 pt-1">
                  {method === 'CASH' ? (
                    <label className="inline-flex items-center gap-2 text-xs text-ivory/70 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={deductFromCash}
                        onChange={(e) => setDeductFromCash(e.target.checked)}
                        className="accent-gold"
                      />
                      Descontar egreso de caja abierta
                    </label>
                  ) : <span />}
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={() => setShowPay(false)} className="px-3 py-1.5 text-xs text-ivory/55 hover:text-ivory">
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={saving}
                      className="px-4 py-1.5 rounded-xl bg-gold text-navy text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                    >
                      {saving ? 'Guardando...' : 'Registrar pago'}
                    </button>
                  </div>
                </div>
              </form>
            )}

            {/* Compras */}
            <div className="space-y-2">
              <h4 className="text-[11px] font-semibold uppercase tracking-wide text-ivory/45">Compras registradas</h4>
              {data.purchases.length === 0 ? (
                <p className="text-xs text-ivory/40 py-4 text-center">Sin compras registradas con este proveedor.</p>
              ) : (
                <div className="rounded-xl border border-ivory/10 divide-y divide-ivory/10">
                  {data.purchases.map((p) => {
                    const owed = Math.max(0, Number(p.total) - Number(p.paidAmount || 0));
                    return (
                      <div key={p.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-ivory">
                              {p.invoiceNumber ? `${p.invoiceType || 'Comp.'} ${p.invoiceNumber}` : `Compra #${p.id.slice(-6)}`}
                            </span>
                            {p.paymentStatus === 'PAID' ? (
                              <span className="inline-flex items-center gap-1 text-[10px] text-emerald-400">
                                <CheckCircle2 className="w-3 h-3" /> Pagada
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[10px] text-amber-300">
                                <Clock className="w-3 h-3" /> {p.paymentStatus === 'PARTIAL' ? 'Parcial' : 'Pendiente'}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-ivory/40 mt-0.5">
                            {new Date(p.createdAt).toLocaleDateString('es-AR')}
                            {p.dueDate ? ` · Vence ${new Date(p.dueDate).toLocaleDateString('es-AR')}` : ''}
                          </p>
                        </div>
                        <div className="text-right tabular-nums shrink-0">
                          <p className="font-semibold text-ivory">{fmt(Number(p.total))}</p>
                          {owed > 0 && (
                            <p className="text-[10px] text-amber-300">Resta {fmt(owed)}</p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Pagos */}
            {data.payments.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-[11px] font-semibold uppercase tracking-wide text-ivory/45">Pagos registrados</h4>
                <div className="rounded-xl border border-ivory/10 divide-y divide-ivory/10">
                  {data.payments.map((pay) => (
                    <div key={pay.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs">
                      <div>
                        <p className="text-ivory font-medium">
                          {METHOD_LABEL[pay.method] || pay.method}
                          {pay.checkNumber ? ` · Ch. #${pay.checkNumber}` : ''}
                        </p>
                        <p className="text-[11px] text-ivory/40">
                          {new Date(pay.createdAt).toLocaleDateString('es-AR')}
                          {pay.notes ? ` · ${pay.notes}` : ''}
                        </p>
                      </div>
                      <span className="font-semibold text-emerald-400 tabular-nums">-{fmt(Number(pay.amount))}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
