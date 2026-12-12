'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  Percent, Plus, Trash2, Loader2, Tag, Calendar,
  Sparkles, CheckCircle2, PauseCircle, X, Search, Pencil,
} from 'lucide-react';
import { toast } from 'sonner';
import { clsx } from 'clsx';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';

interface Promotion {
  id: string;
  name: string;
  description: string | null;
  type: 'PERCENTAGE' | 'FIXED';
  value: string;
  scope: 'ALL' | 'CATEGORY' | 'PRODUCTS';
  categoryId: string | null;
  productIds: string[];
  paymentMethod: 'CASH' | 'CARD' | 'TRANSFER' | null;
  minPurchase: string | null;
  startsAt: string | null;
  endsAt: string | null;
  isActive: boolean;
}

interface Category { id: string; name: string }
interface Product  { id: string; name: string; price: string }

const PAYMENT_LABELS: Record<string, string> = {
  CASH: 'Solo Efectivo',
  CARD: 'Solo Tarjeta',
  TRANSFER: 'Solo Transferencia',
};

const fmtARS = (n: number | string) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(Number(n));

export default function PromocionesPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';

  const [promos, setPromos] = useState<Promotion[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingPromo, setEditingPromo] = useState<Promotion | null>(null);
  const [saving, setSaving] = useState(false);
  const [prodSearch, setProdSearch] = useState('');

  const [form, setForm] = useState({
    name: '',
    description: '',
    type: 'PERCENTAGE' as 'PERCENTAGE' | 'FIXED',
    value: '15',
    scope: 'ALL' as 'ALL' | 'CATEGORY' | 'PRODUCTS',
    categoryId: '',
    productIds: [] as string[],
    paymentMethod: '' as '' | 'CASH' | 'CARD' | 'TRANSFER',
    minPurchase: '',
    startsAt: '',
    endsAt: '',
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [pRes, cRes, prodRes] = await Promise.all([
        api.get<Promotion[]>('/promotions'),
        api.get<Category[]>('/categories'),
        api.get<{ data: Product[] }>('/products?limit=200'),
      ]);
      setPromos(pRes.data);
      setCategories(cRes.data);
      setProducts(prodRes.data.data ?? []);
    } catch {
      toast.error('Error al cargar promociones');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const openPreset = (preset?: { name: string; description: string; value: string; paymentMethod?: '' | 'CASH' | 'CARD' | 'TRANSFER'; scope?: 'ALL' | 'CATEGORY' | 'PRODUCTS' }) => {
    setEditingPromo(null);
    setForm({
      name: preset?.name ?? '',
      description: preset?.description ?? '',
      type: 'PERCENTAGE',
      value: preset?.value ?? '15',
      scope: preset?.scope ?? 'ALL',
      categoryId: categories[0]?.id ?? '',
      productIds: [],
      paymentMethod: preset?.paymentMethod ?? '',
      minPurchase: '',
      startsAt: '',
      endsAt: '',
    });
    setProdSearch('');
    setModalOpen(true);
  };

  const openEdit = (p: Promotion) => {
    setEditingPromo(p);
    setForm({
      name: p.name,
      description: p.description ?? '',
      type: p.type,
      value: String(Number(p.value)),
      scope: p.scope,
      categoryId: p.categoryId ?? categories[0]?.id ?? '',
      productIds: p.productIds ?? [],
      paymentMethod: p.paymentMethod ?? '',
      minPurchase: p.minPurchase && Number(p.minPurchase) > 0 ? String(Number(p.minPurchase)) : '',
      startsAt: p.startsAt ? p.startsAt.slice(0, 10) : '',
      endsAt: p.endsAt ? p.endsAt.slice(0, 10) : '',
    });
    setProdSearch('');
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) { toast.error('Ingresá un nombre para la promoción'); return; }
    const val = parseFloat(form.value);
    if (!val || val <= 0) { toast.error('Ingresá un valor de descuento válido'); return; }
    if (form.scope === 'PRODUCTS' && form.productIds.length === 0) {
      toast.error('Seleccioná al menos un producto');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        description: form.description.trim() || null,
        type: form.type,
        value: val,
        scope: form.scope,
        categoryId: form.scope === 'CATEGORY' ? form.categoryId : null,
        productIds: form.scope === 'PRODUCTS' ? form.productIds : [],
        paymentMethod: form.paymentMethod || null,
        minPurchase: form.minPurchase ? parseFloat(form.minPurchase) : null,
        startsAt: form.startsAt ? new Date(form.startsAt).toISOString() : null,
        endsAt: form.endsAt ? new Date(`${form.endsAt}T23:59:59`).toISOString() : null,
      };
      if (editingPromo) {
        await api.patch(`/promotions/${editingPromo.id}`, payload);
        toast.success('Promoción actualizada');
      } else {
        await api.post('/promotions', payload);
        toast.success('Promoción creada — ya está disponible en el POS');
      }
      setModalOpen(false);
      setEditingPromo(null);
      load();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'Error al guardar';
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (promo: Promotion) => {
    try {
      await api.patch(`/promotions/${promo.id}`, { isActive: !promo.isActive });
      toast.success(promo.isActive ? 'Promoción pausada' : 'Promoción activada');
      load();
    } catch {
      toast.error('Error al cambiar estado');
    }
  };

  const handleDelete = async (promo: Promotion) => {
    if (!confirm(`¿Eliminar la promoción "${promo.name}"?`)) return;
    try {
      await api.delete(`/promotions/${promo.id}`);
      toast.success('Promoción eliminada');
      load();
    } catch {
      toast.error('Error al eliminar');
    }
  };

  const toggleProduct = (id: string) => {
    setForm((f) => ({
      ...f,
      productIds: f.productIds.includes(id)
        ? f.productIds.filter((p) => p !== id)
        : [...f.productIds, id],
    }));
  };

  const filteredProducts = products.filter((p) =>
    p.name.toLowerCase().includes(prodSearch.toLowerCase()),
  );

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-ivory flex items-center gap-2">
            <Percent className="w-5 h-5 text-gold" />
            Promociones y Descuentos
          </h2>
          <p className="text-sm text-ivory/60 mt-0.5">
            Creá campañas (Navidad, efectivo, categorías o productos) y aplicalas en 1 clic desde el Punto de Venta.
          </p>
        </div>
        {isAdmin && (
          <button
            onClick={() => openPreset()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-gold hover:bg-gold-light text-navy font-bold text-sm shadow-lg shadow-gold/20 transition-all active:scale-95"
          >
            <Plus className="w-4 h-4" />
            Nueva Promoción
          </button>
        )}
      </div>

      {/* Quick templates for easy 1-click setup */}
      {isAdmin && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {[
            { name: 'Promoción Navidad', description: 'Descuento especial en toda la tienda', value: '15', scope: 'ALL' as const },
            { name: 'Descuento Efectivo', description: '10% OFF abonando en efectivo', value: '10', paymentMethod: 'CASH' as const, scope: 'ALL' as const },
            { name: 'Liquidación Categoría', description: '20% OFF en categoría seleccionada', value: '20', scope: 'CATEGORY' as const },
          ].map((preset) => (
            <button
              key={preset.name}
              onClick={() => openPreset(preset)}
              className="text-left p-4 rounded-2xl bg-navy-light border border-ivory/10 hover:border-gold/40 transition-all group"
            >
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs font-bold text-gold flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5" /> Plantilla rápida
                </span>
                <span className="text-xs font-bold text-ivory/60 group-hover:text-gold">+{preset.value}%</span>
              </div>
              <p className="text-sm font-semibold text-ivory">{preset.name}</p>
              <p className="text-xs text-ivory/50 mt-0.5">{preset.description}</p>
            </button>
          ))}
        </div>
      )}

      {/* List */}
      {loading ? (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="w-6 h-6 animate-spin text-gold" />
        </div>
      ) : promos.length === 0 ? (
        <div className="rounded-2xl bg-navy-light border border-ivory/10 p-10 text-center">
          <Percent className="w-10 h-10 text-gold/40 mx-auto mb-3" />
          <h3 className="text-base font-semibold text-ivory">Todavía no tenés promociones</h3>
          <p className="text-sm text-ivory/50 mt-1 max-w-md mx-auto">
            Usá una plantilla rápida arriba o tocá &quot;Nueva Promoción&quot; para aplicar descuentos automáticos en el POS.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {promos.map((p) => {
            const catName = categories.find((c) => c.id === p.categoryId)?.name;
            const scopeLabel =
              p.scope === 'ALL' ? 'Toda la tienda'
              : p.scope === 'CATEGORY' ? `Categoría: ${catName ?? 'Seleccionada'}`
              : `${p.productIds.length} producto(s)`;

            return (
              <div
                key={p.id}
                className={clsx(
                  'rounded-2xl bg-navy-light border p-5 flex flex-col justify-between gap-4 transition-all',
                  p.isActive ? 'border-gold/25' : 'border-ivory/10 opacity-70',
                )}
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-base font-bold text-ivory">{p.name}</h3>
                        <span className={clsx(
                          'text-[10px] font-bold uppercase px-2 py-0.5 rounded-full',
                          p.isActive
                            ? 'bg-emerald-500/15 text-emerald-500 border border-emerald-500/25'
                            : 'bg-ivory/10 text-ivory/50',
                        )}>
                          {p.isActive ? 'Activa' : 'Pausada'}
                        </span>
                      </div>
                      {p.description && <p className="text-xs text-ivory/55 mt-1">{p.description}</p>}
                    </div>
                    <div className="px-3 py-1.5 rounded-xl bg-gold/15 border border-gold/30 text-gold font-extrabold text-sm flex-shrink-0">
                      {p.type === 'PERCENTAGE' ? `${Number(p.value)}% OFF` : `-${fmtARS(p.value)}`}
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-2 text-xs text-ivory/60">
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/5">
                      <Tag className="w-3 h-3 text-gold" /> {scopeLabel}
                    </span>
                    {p.paymentMethod && (
                      <span className="px-2.5 py-1 rounded-lg bg-white/5">{PAYMENT_LABELS[p.paymentMethod]}</span>
                    )}
                    {p.minPurchase && Number(p.minPurchase) > 0 && (
                      <span className="px-2.5 py-1 rounded-lg bg-white/5">Mín. {fmtARS(p.minPurchase)}</span>
                    )}
                    {(p.startsAt || p.endsAt) && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/5">
                        <Calendar className="w-3 h-3 text-gold" />
                        {p.startsAt ? new Date(p.startsAt).toLocaleDateString('es-AR') : 'Hoy'} →{' '}
                        {p.endsAt ? new Date(p.endsAt).toLocaleDateString('es-AR') : 'Sin límite'}
                      </span>
                    )}
                  </div>
                </div>

                {isAdmin && (
                  <div className="flex items-center justify-between pt-3 border-t border-ivory/10 gap-2">
                    <div className="flex items-center gap-4">
                      <button
                        onClick={() => handleToggle(p)}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-ivory/70 hover:text-gold transition-colors"
                      >
                        {p.isActive ? <PauseCircle className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4 text-emerald-500" />}
                        {p.isActive ? 'Pausar' : 'Activar'}
                      </button>
                      <button
                        onClick={() => openEdit(p)}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-ivory/70 hover:text-gold transition-colors"
                      >
                        <Pencil className="w-3.5 h-3.5" /> Editar
                      </button>
                    </div>
                    <button
                      onClick={() => handleDelete(p)}
                      className="inline-flex items-center gap-1 text-xs text-red-400 hover:text-red-300 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Eliminar
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Create Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm">
          <form
            onSubmit={handleSave}
            className="bg-navy-light border border-ivory/15 rounded-3xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-ivory">
                {editingPromo ? 'Editar Promoción' : 'Nueva Promoción'}
              </h3>
              <button type="button" onClick={() => { setModalOpen(false); setEditingPromo(null); }} className="p-2 text-ivory/50 hover:text-ivory rounded-xl">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-ivory/70 mb-1">Nombre de la promoción *</label>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="ej: Promoción Navidad 15% OFF"
                  className="w-full bg-white/5 border border-ivory/15 rounded-xl px-3.5 py-2.5 text-sm text-ivory outline-none focus:border-gold"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-ivory/70 mb-1">Descripción (opcional)</label>
                <input
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="ej: Válido para compras en el local"
                  className="w-full bg-white/5 border border-ivory/15 rounded-xl px-3.5 py-2.5 text-sm text-ivory outline-none focus:border-gold"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-ivory/70 mb-1">Tipo de descuento</label>
                  <select
                    value={form.type}
                    onChange={(e) => setForm({ ...form, type: e.target.value as 'PERCENTAGE' | 'FIXED' })}
                    className="w-full bg-navy border border-ivory/15 rounded-xl px-3 py-2.5 text-sm text-ivory outline-none focus:border-gold"
                  >
                    <option value="PERCENTAGE">Porcentaje (%)</option>
                    <option value="FIXED">Monto fijo ($)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-ivory/70 mb-1">
                    {form.type === 'PERCENTAGE' ? 'Porcentaje (%)' : 'Descuento ($)'} *
                  </label>
                  <input
                    type="number"
                    min="1"
                    max={form.type === 'PERCENTAGE' ? '100' : undefined}
                    required
                    value={form.value}
                    onChange={(e) => setForm({ ...form, value: e.target.value })}
                    className="w-full bg-white/5 border border-ivory/15 rounded-xl px-3.5 py-2.5 text-sm text-ivory outline-none focus:border-gold"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-ivory/70 mb-1">¿A qué productos aplica?</label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { v: 'ALL', l: 'Toda la tienda' },
                    { v: 'CATEGORY', l: 'Una categoría' },
                    { v: 'PRODUCTS', l: 'Productos elegidos' },
                  ].map((opt) => (
                    <button
                      type="button"
                      key={opt.v}
                      onClick={() => setForm({ ...form, scope: opt.v as 'ALL' | 'CATEGORY' | 'PRODUCTS' })}
                      className={clsx(
                        'py-2 px-2 rounded-xl text-xs font-semibold border transition-colors',
                        form.scope === opt.v
                          ? 'bg-gold text-navy border-gold'
                          : 'bg-white/5 text-ivory/70 border-ivory/10 hover:border-gold/40',
                      )}
                    >
                      {opt.l}
                    </button>
                  ))}
                </div>
              </div>

              {form.scope === 'CATEGORY' && (
                <div>
                  <label className="block text-xs font-semibold text-ivory/70 mb-1">Categoría</label>
                  <select
                    value={form.categoryId}
                    onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
                    className="w-full bg-navy border border-ivory/15 rounded-xl px-3 py-2.5 text-sm text-ivory outline-none focus:border-gold"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
              )}

              {form.scope === 'PRODUCTS' && (
                <div className="space-y-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-ivory/40 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      value={prodSearch}
                      onChange={(e) => setProdSearch(e.target.value)}
                      placeholder="Buscar producto..."
                      className="w-full bg-white/5 border border-ivory/15 rounded-xl pl-8 pr-3 py-2 text-xs text-ivory outline-none focus:border-gold"
                    />
                  </div>
                  <div className="max-h-36 overflow-y-auto rounded-xl border border-ivory/10 p-2 space-y-1">
                    {filteredProducts.map((p) => {
                      const checked = form.productIds.includes(p.id);
                      return (
                        <label
                          key={p.id}
                          className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg hover:bg-white/5 cursor-pointer text-xs"
                        >
                          <span className="flex items-center gap-2 text-ivory">
                            <input type="checkbox" checked={checked} onChange={() => toggleProduct(p.id)} className="accent-gold" />
                            {p.name}
                          </span>
                          <span className="text-ivory/50">{fmtARS(p.price)}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-ivory/70 mb-1">Medio de pago (opcional)</label>
                  <select
                    value={form.paymentMethod}
                    onChange={(e) => setForm({ ...form, paymentMethod: e.target.value as '' | 'CASH' | 'CARD' | 'TRANSFER' })}
                    className="w-full bg-navy border border-ivory/15 rounded-xl px-3 py-2.5 text-sm text-ivory outline-none focus:border-gold"
                  >
                    <option value="">Todos los medios</option>
                    <option value="CASH">Solo Efectivo</option>
                    <option value="CARD">Solo Tarjeta</option>
                    <option value="TRANSFER">Solo Transferencia</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-ivory/70 mb-1">Compra mínima ($)</label>
                  <input
                    type="number"
                    min="0"
                    value={form.minPurchase}
                    onChange={(e) => setForm({ ...form, minPurchase: e.target.value })}
                    placeholder="Sin mínimo"
                    className="w-full bg-white/5 border border-ivory/15 rounded-xl px-3.5 py-2.5 text-sm text-ivory outline-none focus:border-gold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-ivory/70 mb-1">Desde (opcional)</label>
                  <input
                    type="date"
                    value={form.startsAt}
                    onChange={(e) => setForm({ ...form, startsAt: e.target.value })}
                    className="w-full bg-white/5 border border-ivory/15 rounded-xl px-3 py-2 text-sm text-ivory outline-none focus:border-gold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-ivory/70 mb-1">Hasta (opcional)</label>
                  <input
                    type="date"
                    value={form.endsAt}
                    onChange={(e) => setForm({ ...form, endsAt: e.target.value })}
                    className="w-full bg-white/5 border border-ivory/15 rounded-xl px-3 py-2 text-sm text-ivory outline-none focus:border-gold"
                  />
                </div>
              </div>
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="flex-1 py-2.5 rounded-xl bg-white/5 border border-ivory/10 text-sm font-medium text-ivory/70 hover:text-ivory"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-gold hover:bg-gold-light text-navy font-bold text-sm disabled:opacity-50"
              >
                {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                Guardar Promoción
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
