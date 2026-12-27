'use client';

import { useState, useEffect, useCallback } from 'react';
import { DollarSign, Plus, Trash2, TrendingDown, Calendar, Filter } from 'lucide-react';
import { toast } from 'sonner';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { CustomSelect } from '@/components/ui/CustomSelect';
import api from '@/lib/api';

const CATEGORIES = [
  { value: 'RENT',        label: 'Alquiler',       color: 'text-red-400',    bg: 'bg-red-500/10' },
  { value: 'UTILITIES',   label: 'Servicios',       color: 'text-orange-400', bg: 'bg-orange-500/10' },
  { value: 'SALARIES',    label: 'Sueldos',         color: 'text-purple-400', bg: 'bg-purple-500/10' },
  { value: 'SUPPLIES',    label: 'Insumos',         color: 'text-blue-400',   bg: 'bg-blue-500/10' },
  { value: 'MAINTENANCE', label: 'Mantenimiento',   color: 'text-yellow-400', bg: 'bg-yellow-500/10' },
  { value: 'MARKETING',   label: 'Marketing',       color: 'text-pink-400',   bg: 'bg-pink-500/10' },
  { value: 'OTHER',       label: 'Otro',            color: 'text-ivory/50',   bg: 'bg-white/5' },
];

const catMap = Object.fromEntries(CATEGORIES.map((c) => [c.value, c]));

const fmt = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);

interface Expense {
  id: string; category: string; description: string; amount: string;
  date: string; notes?: string; user: { name: string };
}
interface ExpenseData {
  expenses: Expense[];
  total: number;
  byCategory: { category: string; label: string; amount: number }[];
}

const today = new Date().toISOString().split('T')[0];
const firstOfMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().split('T')[0];

export default function GastosPage() {
  const [data,    setData]    = useState<ExpenseData | null>(null);
  const [loading, setLoading] = useState(true);
  const [from,    setFrom]    = useState(firstOfMonth);
  const [to,      setTo]      = useState(today);
  const [showForm, setShowForm] = useState(false);

  const [form, setForm] = useState({
    category: 'OTHER', description: '', amount: '', date: today, notes: '',
  });
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await api.get<ExpenseData>(`/expenses?from=${from}&to=${to}`);
      setData(r.data);
    } catch { toast.error('Error al cargar gastos'); }
    finally { setLoading(false); }
  }, [from, to]);

  useEffect(() => { load(); }, [load]);

  const handleCreate = async () => {
    if (!form.description || !form.amount) { toast.error('Completá descripción y monto'); return; }
    setSaving(true);
    try {
      await api.post('/expenses', {
        category: form.category, description: form.description,
        amount: parseFloat(form.amount), date: form.date, notes: form.notes || undefined,
      });
      toast.success('Gasto registrado');
      setForm({ category: 'OTHER', description: '', amount: '', date: today, notes: '' });
      setShowForm(false);
      load();
    } catch { toast.error('Error al registrar gasto'); }
    finally { setSaving(false); }
  };

  const handleDelete = async (id: string) => {
    if (!(await confirmDialog({ title: 'Eliminar gasto', message: '¿Eliminar este gasto?', confirmLabel: 'Eliminar' }))) return;
    try {
      await api.delete(`/expenses/${id}`);
      toast.success('Gasto eliminado');
      load();
    } catch { toast.error('Error al eliminar'); }
  };

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold text-ivory flex items-center gap-2">
            <DollarSign className="w-4 h-4 text-gold" /> Gastos Operativos
          </h2>
          <p className="text-xs text-ivory/40 mt-0.5">Registrá y analizá los costos del negocio</p>
        </div>
        <button onClick={() => setShowForm((v) => !v)}
          className="flex items-center gap-2 px-3.5 py-2 bg-gold text-navy text-sm font-semibold rounded-xl hover:bg-gold-light transition-colors shadow-lg shadow-gold/15">
          <Plus className="w-4 h-4" /> Nuevo gasto
        </button>
      </div>

      {/* Date filter */}
      <div className="flex items-center gap-3 bg-navy-light border border-gold/10 rounded-xl px-4 py-3">
        <Filter className="w-3.5 h-3.5 text-gold/50" />
        <span className="text-xs text-ivory/40">Período:</span>
        <input type="date" value={from} onChange={(e) => setFrom(e.target.value)}
          className="bg-white/5 border border-gold/10 rounded-lg px-2 py-1 text-xs text-ivory outline-none focus:border-gold/30" />
        <span className="text-xs text-ivory/30">→</span>
        <input type="date" value={to} onChange={(e) => setTo(e.target.value)}
          className="bg-white/5 border border-gold/10 rounded-lg px-2 py-1 text-xs text-ivory outline-none focus:border-gold/30" />
      </div>

      {/* New expense form */}
      {showForm && (
        <div className="bg-navy-light border border-gold/10 rounded-2xl p-5 space-y-4 animate-fade-in">
          <h3 className="text-sm font-semibold text-ivory">Registrar gasto</h3>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-ivory/40 mb-1 block">Categoría</label>
              <CustomSelect
                value={form.category}
                onChange={(val) => setForm((f) => ({ ...f, category: val }))}
                options={CATEGORIES.map((c) => ({ value: c.value, label: c.label }))}
                buttonClassName="!py-2 !px-3"
              />
            </div>
            <div>
              <label className="text-xs text-ivory/40 mb-1 block">Fecha</label>
              <input type="date" value={form.date} onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
                className="w-full bg-white/5 border border-gold/15 rounded-xl px-3 py-2 text-sm text-ivory outline-none focus:border-gold/40" />
            </div>
            <div>
              <label className="text-xs text-ivory/40 mb-1 block">Descripción *</label>
              <input type="text" value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                placeholder="Ej: Alquiler local marzo"
                className="w-full bg-white/5 border border-gold/15 rounded-xl px-3 py-2 text-sm text-ivory outline-none focus:border-gold/40" />
            </div>
            <div>
              <label className="text-xs text-ivory/40 mb-1 block">Monto (ARS) *</label>
              <input type="number" value={form.amount} onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
                placeholder="0"
                className="w-full bg-white/5 border border-gold/15 rounded-xl px-3 py-2 text-sm text-ivory outline-none focus:border-gold/40" />
            </div>
          </div>
          <div>
            <label className="text-xs text-ivory/40 mb-1 block">Notas</label>
            <input type="text" value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder="Opcional"
              className="w-full bg-white/5 border border-gold/15 rounded-xl px-3 py-2 text-sm text-ivory outline-none focus:border-gold/40" />
          </div>
          <div className="flex gap-2 justify-end">
            <button onClick={() => setShowForm(false)} className="px-4 py-2 text-sm text-ivory/50 hover:text-ivory">Cancelar</button>
            <button onClick={handleCreate} disabled={saving}
              className="px-4 py-2 bg-gold text-navy text-sm font-semibold rounded-xl hover:bg-gold-light disabled:opacity-50 transition-colors">
              {saving ? 'Guardando…' : 'Guardar'}
            </button>
          </div>
        </div>
      )}

      {/* Summary cards */}
      {data && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-navy-light border border-gold/10 rounded-2xl p-4 sm:col-span-1">
            <p className="text-xs text-ivory/40">Total del período</p>
            <p className="text-2xl font-bold text-red-400 mt-1">{fmt(data.total)}</p>
            <p className="text-xs text-ivory/30 mt-1">{data.expenses.length} registros</p>
          </div>
          <div className="bg-navy-light border border-gold/10 rounded-2xl p-4 sm:col-span-2">
            <p className="text-xs text-ivory/40 mb-3">Por categoría</p>
            <div className="space-y-2">
              {data.byCategory.sort((a, b) => b.amount - a.amount).slice(0, 4).map((c) => {
                const cat = catMap[c.category];
                const pct = data.total > 0 ? (c.amount / data.total) * 100 : 0;
                return (
                  <div key={c.category}>
                    <div className="flex justify-between text-xs mb-0.5">
                      <span className={cat?.color ?? 'text-ivory/50'}>{c.label}</span>
                      <span className="text-ivory/60">{fmt(c.amount)} <span className="text-ivory/30">({pct.toFixed(0)}%)</span></span>
                    </div>
                    <div className="h-1.5 bg-white/5 rounded-full overflow-hidden">
                      <div className={`h-full rounded-full ${cat?.bg ?? 'bg-white/10'} opacity-80`} style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Table */}
      <div className="bg-navy-light border border-gold/10 rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-gold/10 flex items-center gap-2">
          <TrendingDown className="w-3.5 h-3.5 text-gold/50" />
          <h3 className="text-sm font-semibold text-ivory">Detalle de gastos</h3>
        </div>
        {loading ? (
          <div className="px-5 py-8 text-center text-sm text-ivory/30">Cargando…</div>
        ) : !data?.expenses.length ? (
          <div className="px-5 py-8 text-center text-sm text-ivory/30">Sin gastos en el período</div>
        ) : (
          <>
          {/* Vista móvil en tarjetas */}
          <div className="md:hidden divide-y divide-gold/10">
            {data.expenses.map((e) => {
              const cat = catMap[e.category];
              return (
                <div key={`mob-${e.id}`} className="p-3.5 flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`px-2 py-0.5 rounded-lg text-[11px] font-medium ${cat?.bg ?? ''} ${cat?.color ?? ''}`}>
                        {cat?.label ?? e.category}
                      </span>
                      <span className="text-[11px] text-ivory/45">{new Date(e.date).toLocaleDateString('es-AR')}</span>
                    </div>
                    <p className="text-sm font-medium text-ivory/90 break-words">{e.description}</p>
                    <p className="text-[11px] text-ivory/40">Por: {e.user.name}</p>
                  </div>
                  <div className="flex flex-col items-end gap-2 shrink-0">
                    <span className="text-sm font-bold text-red-400 tabular-nums">{fmt(Number(e.amount))}</span>
                    <button
                      type="button"
                      onClick={() => handleDelete(e.id)}
                      className="p-1.5 rounded-lg bg-red-500/10 text-red-400 hover:bg-red-500/20 transition-colors"
                      title="Eliminar gasto"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Vista escritorio en tabla */}
          <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gold/5">
                <th className="px-5 py-2.5 text-left text-xs font-semibold text-ivory/30">Fecha</th>
                <th className="px-3 py-2.5 text-left text-xs font-semibold text-ivory/30">Categoría</th>
                <th className="px-3 py-2.5 text-left text-xs font-semibold text-ivory/30">Descripción</th>
                <th className="px-3 py-2.5 text-right text-xs font-semibold text-ivory/30">Monto</th>
                <th className="px-3 py-2.5 text-left text-xs font-semibold text-ivory/30">Registrado por</th>
                <th className="px-3 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {data.expenses.map((e) => {
                const cat = catMap[e.category];
                return (
                  <tr key={e.id} className="border-b border-gold/5 hover:bg-white/3 transition-colors">
                    <td className="px-5 py-3 text-xs text-ivory/50">
                      {new Date(e.date).toLocaleDateString('es-AR')}
                    </td>
                    <td className="px-3 py-3">
                      <span className={`px-2 py-0.5 rounded-lg text-xs font-medium ${cat?.bg ?? ''} ${cat?.color ?? ''}`}>
                        {cat?.label ?? e.category}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-ivory/80">{e.description}</td>
                    <td className="px-3 py-3 text-right font-semibold text-red-400">{fmt(Number(e.amount))}</td>
                    <td className="px-3 py-3 text-xs text-ivory/40">{e.user.name}</td>
                    <td className="px-3 py-3 text-right">
                      <button onClick={() => handleDelete(e.id)} className="p-1 text-ivory/20 hover:text-red-400 transition-colors">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
          </>
        )}
      </div>
    </div>
  );
}
