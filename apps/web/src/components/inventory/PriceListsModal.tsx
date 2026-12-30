'use client';

import { confirmDialog } from '@/components/ui/ConfirmDialog';

import { useEffect, useState } from 'react';
import { Layers, Plus, Trash2, X, Loader2, Check, FileSpreadsheet } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { DecimalInput } from '@/components/ui/DecimalInput';

export interface PriceListItem {
  id: string;
  name: string;
  type: 'PERCENTAGE' | 'FIXED';
  adjustmentPct: string | number;
  baseSource?: 'PRICE' | 'COST';
  autoPaymentMethod?: 'CASH' | 'TRANSFER' | 'CARD' | null;
  publicVisibility?: 'INTERNAL' | 'PRIMARY' | 'SECONDARY';
  isDefault: boolean;
  isActive: boolean;
  _count?: { productPrices: number; clients: number };
}

interface Props {
  onClose: () => void;
  onChanged?: (lists: PriceListItem[]) => void;
  onExportClick?: () => void;
}

const PAYMENT_LABEL: Record<string, string> = {
  CASH: 'Efectivo',
  TRANSFER: 'Transferencia',
  CARD: 'Tarjeta',
};

export default function PriceListsModal({ onClose, onChanged, onExportClick }: Props) {
  const [lists, setLists] = useState<PriceListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [name, setName] = useState('');
  const [adjustmentPct, setAdjustmentPct] = useState('0');
  const [baseSource, setBaseSource] = useState<'PRICE' | 'COST'>('PRICE');
  const [autoPaymentMethod, setAutoPaymentMethod] = useState<'' | 'CASH' | 'TRANSFER' | 'CARD'>('');
  const [publicVisibility, setPublicVisibility] = useState<'INTERNAL' | 'PRIMARY' | 'SECONDARY'>('INTERNAL');

  const load = async () => {
    setLoading(true);
    try {
      const { data } = await api.get<PriceListItem[]>('/price-lists');
      const arr = Array.isArray(data) ? data : [];
      setLists(arr);
      onChanged?.(arr);
    } catch {
      toast.error('No se pudieron cargar las listas de precios');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = name.trim();
    if (!clean) return;
    setSaving(true);
    try {
      await api.post('/price-lists', {
        name: clean,
        type: 'PERCENTAGE',
        adjustmentPct: parseFloat(adjustmentPct) || 0,
        baseSource,
        autoPaymentMethod: autoPaymentMethod || null,
        publicVisibility,
      });
      setName('');
      setAdjustmentPct('0');
      setBaseSource('PRICE');
      setAutoPaymentMethod('');
      setPublicVisibility('INTERNAL');
      toast.success(`Lista "${clean}" creada`);
      await load();
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Error al crear la lista');
    } finally {
      setSaving(false);
    }
  };

  const handleSetDefault = async (item: PriceListItem) => {
    try {
      await api.patch(`/price-lists/${item.id}`, { isDefault: !item.isDefault });
      await load();
    } catch {
      toast.error('No se pudo actualizar la lista');
    }
  };

  const handleChangeVisibility = async (item: PriceListItem, next: 'INTERNAL' | 'PRIMARY' | 'SECONDARY') => {
    try {
      await api.patch(`/price-lists/${item.id}`, { publicVisibility: next });
      await load();
    } catch {
      toast.error('No se pudo actualizar la visibilidad');
    }
  };

  const handleToggleBaseSource = async (item: PriceListItem) => {
    const next = item.baseSource === 'COST' ? 'PRICE' : 'COST';
    try {
      await api.patch(`/price-lists/${item.id}`, { baseSource: next });
      toast.success(`"${item.name}" ahora calcula sobre ${next === 'COST' ? 'Costo' : 'Precio de venta'}`);
      await load();
    } catch {
      toast.error('No se pudo actualizar la base de cálculo');
    }
  };

  const handleDelete = async (item: PriceListItem) => {
    if (!(await confirmDialog({ title: 'Eliminar lista de precios', message: `¿Eliminar la lista "${item.name}"?`, confirmLabel: 'Eliminar' }))) return;
    try {
      await api.delete(`/price-lists/${item.id}`);
      toast.success('Lista eliminada');
      await load();
    } catch {
      toast.error('No se pudo eliminar la lista');
    }
  };

  return (
    <div className="fixed inset-0 z-[95] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <div className="bg-navy border border-ivory/15 rounded-2xl shadow-2xl w-full max-w-lg max-h-[88vh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-ivory/10 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-ivory flex items-center gap-2">
              <Layers className="w-4 h-4 text-gold" /> Listas de precios
            </h3>
            <p className="text-[11px] text-ivory/45 mt-0.5">
              Creá listas por porcentaje (ej. Efectivo -10%, Mayorista -20%) o definí precios puntuales por producto.
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 text-ivory/40 hover:text-ivory rounded-lg">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleCreate} className="p-4 border-b border-ivory/10 space-y-2.5 bg-white/[0.02]">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej: Efectivo, Mayorista, Tarjeta..."
              maxLength={60}
              className="sm:col-span-6 bg-navy-light border border-ivory/15 focus:border-gold/50 rounded-xl px-3 py-2 text-xs text-ivory placeholder-ivory/30 outline-none"
            />
            <div className="sm:col-span-3 relative">
              <DecimalInput
                step="0.5"
                value={adjustmentPct}
                onChange={(e) => setAdjustmentPct(e.target.value)}
                placeholder="0"
                title="Porcentaje sobre el precio base (negativo = descuento, positivo = recargo)"
                className="w-full bg-navy-light border border-ivory/15 focus:border-gold/50 rounded-xl pl-3 pr-7 py-2 text-xs text-ivory tabular-nums outline-none"
              />
              <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-ivory/40">%</span>
            </div>
            <CustomSelect
              value={autoPaymentMethod}
              onChange={(v) => setAutoPaymentMethod(v as '' | 'CASH' | 'TRANSFER' | 'CARD')}
              options={[
                { value: '', label: 'Manual' },
                { value: 'CASH', label: 'Auto: Efectivo' },
                { value: 'TRANSFER', label: 'Auto: Transf.' },
                { value: 'CARD', label: 'Auto: Tarjeta' },
              ]}
              className="sm:col-span-3"
              buttonClassName="!py-2 !px-2.5 !text-xs !rounded-xl !border-ivory/15"
            />
          </div>
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 flex-wrap">
              <CustomSelect
                value={baseSource}
                onChange={(v) => setBaseSource(v as 'PRICE' | 'COST')}
                options={[
                  { value: 'PRICE', label: 'Sobre precio de venta' },
                  { value: 'COST', label: 'Sobre costo' },
                ]}
                className="min-w-[165px]"
                buttonClassName="!py-1.5 !px-2.5 !text-[11px] !rounded-xl !border-ivory/15"
              />
              <CustomSelect
                value={publicVisibility}
                onChange={(v) => setPublicVisibility(v as 'INTERNAL' | 'PRIMARY' | 'SECONDARY')}
                options={[
                  { value: 'INTERNAL', label: 'Solo interno (POS)' },
                  { value: 'SECONDARY', label: 'Visible en web pública' },
                  { value: 'PRIMARY', label: 'Precio principal en web' },
                ]}
                className="min-w-[170px]"
                buttonClassName="!py-1.5 !px-2.5 !text-[11px] !rounded-xl !border-ivory/15"
              />
            </div>
            <button
              type="submit"
              disabled={saving || !name.trim()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-gold text-navy text-xs font-bold hover:opacity-90 disabled:opacity-40 transition-opacity shrink-0"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
              Agregar
            </button>
          </div>
        </form>

        <div className="flex-1 overflow-y-auto divide-y divide-ivory/10">
          {loading ? (
            <div className="py-10 flex items-center justify-center text-ivory/40 text-xs gap-2">
              <Loader2 className="w-4 h-4 animate-spin" /> Cargando listas...
            </div>
          ) : lists.length === 0 ? (
            <div className="py-10 text-center text-xs text-ivory/40 px-6">
              Todavía no creaste listas de precios. Todos los productos usan su precio base.
            </div>
          ) : (
            lists.map((l) => {
              const pct = Number(l.adjustmentPct || 0);
              return (
                <div key={l.id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-medium text-ivory truncate">{l.name}</span>
                      <span className={`text-[11px] font-semibold tabular-nums px-2 py-0.5 rounded-full border ${
                        pct < 0
                          ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
                          : pct > 0
                            ? 'bg-amber-500/10 border-amber-500/25 text-amber-300'
                            : 'bg-white/5 border-ivory/15 text-ivory/55'
                      }`}>
                        {pct > 0 ? `+${pct}%` : pct < 0 ? `${pct}%` : 'Precio base'}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleToggleBaseSource(l)}
                        title="Clic para alternar entre sobre Precio de venta y sobre Costo"
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border transition-colors ${
                          l.baseSource === 'COST'
                            ? 'bg-sky-500/15 border-sky-400/35 text-sky-300'
                            : 'bg-white/5 border-ivory/15 text-ivory/60 hover:text-ivory'
                        }`}
                      >
                        {l.baseSource === 'COST' ? 's/ Costo' : 's/ Precio'}
                      </button>
                      {l.autoPaymentMethod && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/5 border border-ivory/10 text-ivory/55">
                          Auto: {PAYMENT_LABEL[l.autoPaymentMethod] || l.autoPaymentMethod}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-ivory/40 mt-0.5">
                      {l._count?.productPrices ?? 0} precios puntuales · {l._count?.clients ?? 0} clientes asignados
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
                    <CustomSelect
                      value={l.publicVisibility || 'INTERNAL'}
                      onChange={(v) => handleChangeVisibility(l, v as 'INTERNAL' | 'PRIMARY' | 'SECONDARY')}
                      options={[
                        { value: 'INTERNAL', label: 'Solo POS' },
                        { value: 'SECONDARY', label: 'Web pública' },
                        { value: 'PRIMARY', label: 'Principal web' },
                      ]}
                      className="min-w-[125px]"
                      buttonClassName="!py-1 !px-2 !text-[11px] !rounded-lg !border-ivory/15"
                    />
                    <button
                      type="button"
                      onClick={() => handleSetDefault(l)}
                      title={l.isDefault ? 'Quitar como predeterminada' : 'Marcar como predeterminada en POS'}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                        l.isDefault
                          ? 'bg-gold/15 border-gold/40 text-gold'
                          : 'bg-white/5 border-ivory/10 text-ivory/50 hover:text-ivory'
                      }`}
                    >
                      {l.isDefault && <Check className="w-3 h-3" />}
                      {l.isDefault ? 'Por defecto' : 'Usar por defecto'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(l)}
                      className="p-1.5 text-ivory/40 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors"
                      title="Eliminar lista"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
        {onExportClick && (
          <div className="px-5 py-3.5 border-t border-ivory/10 bg-white/[0.02] flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-ivory/45">
              Exportá 1 o varias listas en columnas lado a lado (Excel o PDF).
            </p>
            <button
              type="button"
              onClick={onExportClick}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-bold transition-colors shrink-0"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Exportar listas de precios
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
