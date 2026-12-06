'use client';

import { Package, Search, Plus, AlertTriangle, Loader2, X, RefreshCw, Download, Upload, Percent, ChevronLeft, ChevronRight } from 'lucide-react';
import { useState, useEffect, useCallback, useRef } from 'react';
import * as XLSX from 'xlsx';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';

const LOW_STOCK = 8;
const PAGE_SIZE  = 25;

interface ProductsResponse {
  data: Product[];
  meta: { total: number; page: number; limit: number; pages: number };
}

interface Category { id: string; name: string; }
interface Product {
  id: string; name: string; sku: string | null; description: string | null;
  price: string; stock: number; isActive: boolean; isService?: boolean; durationMin?: number | null;
  category: Category;
}

const EMPTY_FORM = { name: '', sku: '', description: '', price: '', stock: '0', categoryId: '', isService: false, durationMin: '' };

const fmt = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);

export default function InventoryPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';

  const [products,   setProducts]   = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [isLoading,  setIsLoading]  = useState(true);
  const [search,     setSearch]     = useState('');
  const [catFilter,  setCatFilter]  = useState('');
  const [page,       setPage]       = useState(1);
  const [total,      setTotal]      = useState(0);
  const [pages,      setPages]      = useState(1);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Modal state ───────────────────────────────────────────────────────
  const [modalOpen,  setModalOpen]  = useState(false);
  const [editTarget, setEditTarget] = useState<Product | null>(null);
  const [form,       setForm]       = useState(EMPTY_FORM);
  const [saving,     setSaving]     = useState(false);
  const [formError,  setFormError]  = useState<string | null>(null);

  // ── Bulk price state ──────────────────────────────────────────────────
  const [bulkOpen,     setBulkOpen]     = useState(false);
  const [bulkCatId,    setBulkCatId]    = useState('');
  const [bulkPct,      setBulkPct]      = useState('10');
  const [bulkOp,       setBulkOp]       = useState<'increase' | 'decrease'>('increase');
  const [bulkField,    setBulkField]    = useState<'price' | 'both'>('price');
  const [bulkSaving,   setBulkSaving]   = useState(false);
  const [bulkResult,   setBulkResult]   = useState<string | null>(null);

  // ── Import/Export state ───────────────────────────────────────────────
  const [importing,    setImporting]    = useState(false);
  const [importResult, setImportResult] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async (p = 1, s = search, cat = catFilter) => {
    setIsLoading(true);
    try {
      const params = new URLSearchParams({ page: String(p), limit: String(PAGE_SIZE) });
      if (s)   params.set('search',   s);
      if (cat) params.set('category', cat);
      const [pRes, cRes] = await Promise.all([
        api.get<ProductsResponse>(`/products?${params}`),
        categories.length ? Promise.resolve({ data: categories }) : api.get<Category[]>('/categories'),
      ]);
      const pr = pRes.data;
      setProducts(pr.data);
      setTotal(pr.meta.total);
      setPages(pr.meta.pages);
      setPage(p);
      if (!categories.length && Array.isArray(cRes.data)) setCategories(cRes.data as Category[]);
    } finally {
      setIsLoading(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { load(1, '', ''); }, [load]);

  const handleSearch = (v: string) => {
    setSearch(v);
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => load(1, v, catFilter), 350);
  };

  const handleCat = (v: string) => {
    setCatFilter(v);
    load(1, search, v);
  };

  const openCreate = () => {
    setEditTarget(null);
    setForm({ ...EMPTY_FORM, categoryId: categories[0]?.id ?? '' });
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (p: Product) => {
    setEditTarget(p);
    setForm({
      name: p.name, sku: p.sku ?? '', description: p.description ?? '',
      price: String(parseFloat(p.price)), stock: String(p.stock), categoryId: p.category.id,
      isService: Boolean(p.isService), durationMin: p.durationMin ? String(p.durationMin) : '',
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleSave = async () => {
    if (!form.name.trim() || !form.categoryId || !form.price) {
      setFormError('Nombre, categoría y precio son obligatorios.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const payload = {
        name:        form.name.trim(),
        sku:         form.sku.trim() || undefined,
        description: form.description.trim() || undefined,
        price:       parseFloat(form.price),
        stock:       form.isService ? 0 : (parseInt(form.stock) || 0),
        categoryId:  form.categoryId,
        isService:   form.isService,
        durationMin: form.isService && form.durationMin ? parseInt(form.durationMin) : null,
      };
      if (editTarget) {
        await api.patch(`/products/${editTarget.id}`, payload);
        toast.success('Producto actualizado');
      } else {
        await api.post('/products', payload);
        toast.success('Producto creado');
      }
      setModalOpen(false);
      await load();
    } catch (err: unknown) {
      setFormError(
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
        'Error al guardar el producto.',
      );
    } finally {
      setSaving(false);
    }
  };

  // ── Export to CSV ─────────────────────────────────────────────────────
  const handleExport = async () => {
    try {
      const token = localStorage.getItem('token');
      const apiBase = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api').replace(/\/+$/, '');
      const res = await fetch(`${apiBase}/products/export`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Error al exportar');
      const blob = await res.blob();
      const url  = URL.createObjectURL(blob);
      const a    = document.createElement('a');
      a.href = url; a.download = 'productos.csv'; a.click();
      URL.revokeObjectURL(url);
      toast.success('Archivo exportado');
    } catch { toast.error('Error al exportar.'); }
  };

  // ── Import from Excel/CSV ─────────────────────────────────────────────
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true); setImportResult(null);
    try {
      const buf    = await file.arrayBuffer();
      const wb     = XLSX.read(buf);
      const ws     = wb.Sheets[wb.SheetNames[0]];
      const rawRows = XLSX.utils.sheet_to_json<Record<string, string | number>>(ws);
      const colMap: Record<string, string> = {
        'SKU': 'sku', 'Nombre': 'name', 'Descripción': 'description',
        'Categoría': 'categoryName', 'Precio Venta': 'price',
        'Precio Costo': 'costPrice', 'Stock': 'stock', 'Stock Mínimo': 'minStock',
        // also accept English column names
        'Name': 'name', 'Category': 'categoryName', 'Price': 'price',
      };
      const rows = rawRows.map((r) => {
        const row: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(r)) { const mapped = colMap[k]; if (mapped) row[mapped] = v; }
        if (!row.name) row.name = r['Nombre'] ?? r['Name'] ?? '';
        if (!row.categoryName) row.categoryName = r['Categoría'] ?? r['Category'] ?? 'General';
        row.price     = Number(row.price)     || 0;
        row.costPrice = row.costPrice ? Number(row.costPrice) : undefined;
        row.stock     = row.stock     != null ? Number(row.stock)    : undefined;
        row.minStock  = row.minStock  != null ? Number(row.minStock) : undefined;
        return row;
      }).filter((r) => r.name && (r.price as number) > 0);

      if (rows.length === 0) { setImportResult('No se encontraron filas válidas.'); setImporting(false); return; }
      const res = await api.post<{ created: number; updated: number }>('/products/import', { rows });
      setImportResult(`✓ ${res.data.created} creados · ${res.data.updated} actualizados`);
      toast.success(`${res.data.created} creados · ${res.data.updated} actualizados`);
      load();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      setImportResult(`Error: ${msg ?? 'Archivo inválido'}`);
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // ── Bulk price update ─────────────────────────────────────────────────
  const handleBulkPrice = async () => {
    if (!bulkCatId || !bulkPct) return;
    setBulkSaving(true); setBulkResult(null);
    try {
      const res = await api.patch<{ updated: number }>('/products/bulk-price', {
        categoryId: bulkCatId,
        percentage: parseFloat(bulkPct),
        operation:  bulkOp,
        field:      bulkField,
      });
      setBulkResult(`✓ ${res.data.updated} productos actualizados`);
      toast.success(`${res.data.updated} precios actualizados`);
      load();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      setBulkResult(`Error: ${msg ?? 'No se pudo aplicar'}`);
    } finally { setBulkSaving(false); }
  };

  const lowStockCount = products.filter((p) => p.stock <= LOW_STOCK).length;

  return (
    <div className="space-y-5 max-w-6xl">

      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 className="text-base font-semibold text-ivory">Inventario</h2>
          <p className="text-sm text-ivory/40">
            {total} productos · {lowStockCount} con stock bajo en esta página
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button onClick={() => load(page, search, catFilter)} className="p-2 text-ivory/30 hover:text-ivory hover:bg-white/5 rounded-xl transition-colors">
            <RefreshCw className="w-4 h-4" />
          </button>
          {isAdmin && (
            <>
              <button onClick={handleExport}
                className="flex items-center gap-1.5 text-xs font-medium text-ivory/60 hover:text-ivory bg-white/5 hover:bg-white/8 border border-gold/10 px-3 py-2 rounded-xl transition-colors">
                <Download className="w-3.5 h-3.5" /> Exportar CSV
              </button>
              <button onClick={() => fileInputRef.current?.click()}
                disabled={importing}
                className="flex items-center gap-1.5 text-xs font-medium text-ivory/60 hover:text-ivory bg-white/5 hover:bg-white/8 border border-gold/10 px-3 py-2 rounded-xl transition-colors disabled:opacity-50">
                {importing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                Importar
              </button>
              <button onClick={() => { setBulkCatId(categories[0]?.id ?? ''); setBulkResult(null); setBulkOpen(true); }}
                className="flex items-center gap-1.5 text-xs font-medium text-ivory/60 hover:text-ivory bg-white/5 hover:bg-white/8 border border-gold/10 px-3 py-2 rounded-xl transition-colors">
                <Percent className="w-3.5 h-3.5" /> Actualizar precios
              </button>
              <button
                onClick={openCreate}
                className="flex items-center gap-2 bg-gold hover:bg-gold-light text-navy text-sm font-bold px-4 py-2 rounded-xl transition-colors shadow-lg shadow-gold/20"
              >
                <Plus className="w-4 h-4" /> Nuevo producto
              </button>
            </>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="flex items-center gap-3 flex-wrap">
        <div className="relative flex-1 min-w-48">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ivory/30 pointer-events-none" />
          <input
            value={search}
            onChange={(e) => handleSearch(e.target.value)}
            placeholder="Buscar por nombre o SKU..."
            className="w-full bg-navy-light border border-gold/15 text-ivory placeholder-ivory/25 text-sm rounded-xl pl-10 pr-4 py-2.5 outline-none focus:border-gold/40 transition-colors"
          />
        </div>
        <div className="flex gap-1.5 flex-wrap">
          <button
            onClick={() => handleCat('')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-all ${catFilter === '' ? 'bg-gold/15 border-gold/35 text-gold' : 'bg-navy-light border-gold/10 text-ivory/40 hover:text-ivory/70'}`}
          >
            Todos
          </button>
          {categories.map((c) => (
            <button
              key={c.id}
              onClick={() => handleCat(c.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-all ${catFilter === c.id ? 'bg-gold/15 border-gold/35 text-gold' : 'bg-navy-light border-gold/10 text-ivory/40 hover:text-ivory/70'}`}
            >
              {c.name}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      <div className="bg-navy-light border border-gold/10 rounded-2xl overflow-hidden">
        {isLoading ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="w-6 h-6 text-gold animate-spin" />
          </div>
        ) : (
          <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gold/10">
                {['SKU', 'Producto', 'Categoría', 'Precio', 'Stock', ''].map((h) => (
                  <th key={h} className="text-left px-5 py-3 text-xs font-medium text-ivory/30 uppercase tracking-wide">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gold/5">
              {products.map((p) => (
                <tr key={p.id} className="hover:bg-white/3 transition-colors group">
                  <td className="px-5 py-3.5 font-mono text-xs text-ivory/30">{p.sku ?? '—'}</td>
                  <td className="px-5 py-3.5">
                    <div className="flex items-center gap-2">
                      <Package className="w-4 h-4 text-ivory/20 flex-shrink-0" />
                      <span className="font-medium text-ivory">{p.name}</span>
                    </div>
                  </td>
                  <td className="px-5 py-3.5">
                    <span className="px-2 py-0.5 bg-white/5 text-ivory/50 text-xs rounded-lg">{p.category.name}</span>
                  </td>
                  <td className="px-5 py-3.5 font-semibold text-gold tabular-nums">{fmt(parseFloat(p.price))}</td>
                  <td className="px-5 py-3.5">
                    {p.isService ? (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-lg text-xs font-semibold bg-purple-500/15 text-purple-300 border border-purple-500/25">
                        Servicio{p.durationMin ? ` · ${p.durationMin}m` : ''}
                      </span>
                    ) : (
                      <div className="flex items-center gap-2">
                        {p.stock <= LOW_STOCK && <AlertTriangle className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />}
                        <span className={`font-semibold ${p.stock === 0 ? 'text-red-400' : p.stock <= LOW_STOCK ? 'text-amber-400' : 'text-green-400'}`}>
                          {p.stock} u.
                        </span>
                      </div>
                    )}
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    {isAdmin && (
                      <button
                        onClick={() => openEdit(p)}
                        className="opacity-0 group-hover:opacity-100 text-xs text-ivory/40 hover:text-gold transition-all"
                      >
                        Editar
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
        {importResult && (
        <div className={`mx-5 my-2 text-xs px-4 py-2 rounded-xl border ${importResult.startsWith('✓') ? 'bg-green-500/10 border-green-500/20 text-green-400' : 'bg-red-500/10 border-red-500/20 text-red-400'}`}>
          {importResult}
        </div>
      )}
      <input ref={fileInputRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={handleFileChange} />

      {!isLoading && products.length === 0 && (
        <p className="text-center text-ivory/30 text-sm py-10">
          {search ? `Sin resultados para "${search}"` : 'Sin productos'}
        </p>
      )}
      </div>

      {/* Pagination */}
      {pages > 1 && (
        <div className="flex items-center justify-between">
          <p className="text-xs text-ivory/30">Página {page} de {pages} · {total} productos en total</p>
          <div className="flex items-center gap-1">
            <button onClick={() => load(page - 1, search, catFilter)} disabled={page <= 1}
              className="flex items-center gap-1 px-3 py-1.5 text-xs text-ivory/40 hover:text-ivory bg-navy-light border border-gold/10 rounded-lg disabled:opacity-30 disabled:cursor-not-allowed transition-colors">
              <ChevronLeft className="w-3.5 h-3.5" /> Anterior
            </button>
            {Array.from({ length: Math.min(pages, 7) }, (_, i) => {
              const p = pages <= 7 ? i + 1 : Math.max(1, page - 3) + i;
              if (p > pages) return null;
              return (
                <button key={p} onClick={() => load(p, search, catFilter)}
                  className={`w-8 h-8 text-xs rounded-lg border transition-colors ${
                    p === page ? 'bg-gold border-gold text-navy font-bold' : 'bg-navy-light border-gold/10 text-ivory/40 hover:text-ivory'
                  }`}>{p}</button>
              );
            })}
            <button onClick={() => load(page + 1, search, catFilter)} disabled={page >= pages}
              className="flex items-center gap-1 px-3 py-1.5 text-xs text-ivory/40 hover:text-ivory bg-navy-light border border-gold/10 rounded-lg disabled:opacity-30 disabled:cursor-not-allowed transition-colors">
              Siguiente <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* ── Bulk price update modal ──────────────────────────────────── */}
      {bulkOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-navy border border-gold/20 rounded-3xl shadow-2xl w-full max-w-sm p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-ivory">Actualización Masiva de Precios</h3>
              <button onClick={() => setBulkOpen(false)} className="p-2 text-ivory/30 hover:text-ivory hover:bg-white/5 rounded-xl"><X className="w-4 h-4" /></button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-xs text-ivory/50 mb-1">Categoría</label>
                <select value={bulkCatId} onChange={(e) => setBulkCatId(e.target.value)}
                  className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory text-sm rounded-xl px-4 py-2.5 outline-none">
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(['increase', 'decrease'] as const).map((op) => (
                  <button key={op} onClick={() => setBulkOp(op)}
                    className={`py-2 rounded-xl text-sm font-medium border transition-colors ${bulkOp === op ? 'bg-gold/15 border-gold/35 text-gold' : 'bg-white/5 border-gold/10 text-ivory/40 hover:text-ivory'}`}>
                    {op === 'increase' ? '▲ Aumentar' : '▼ Reducir'}
                  </button>
                ))}
              </div>
              <div>
                <label className="block text-xs text-ivory/50 mb-1">Porcentaje (%)</label>
                <input type="number" min={0.1} max={1000} step={0.1} value={bulkPct} onChange={(e) => setBulkPct(e.target.value)}
                  className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory text-sm rounded-xl px-4 py-2.5 outline-none" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(['price', 'both'] as const).map((f) => (
                  <button key={f} onClick={() => setBulkField(f)}
                    className={`py-2 rounded-xl text-xs font-medium border transition-colors ${bulkField === f ? 'bg-gold/15 border-gold/35 text-gold' : 'bg-white/5 border-gold/10 text-ivory/40 hover:text-ivory'}`}>
                    {f === 'price' ? 'Solo precio de venta' : 'Venta + Costo'}
                  </button>
                ))}
              </div>
            </div>
            {bulkResult && (
              <p className={`text-xs px-4 py-2 rounded-xl border ${bulkResult.startsWith('✓') ? 'bg-green-500/10 border-green-500/20 text-green-400' : 'bg-red-500/10 border-red-500/20 text-red-400'}`}>{bulkResult}</p>
            )}
            <div className="flex gap-2">
              <button onClick={() => setBulkOpen(false)} className="flex-1 py-2.5 text-sm text-ivory/50 bg-white/5 border border-white/10 rounded-xl">Cerrar</button>
              <button onClick={handleBulkPrice} disabled={bulkSaving || !bulkCatId}
                className="flex-1 flex items-center justify-center gap-2 py-2.5 bg-gold hover:bg-gold-light disabled:opacity-50 text-navy text-sm font-bold rounded-xl">
                {bulkSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Percent className="w-4 h-4" />}
                Aplicar {bulkPct}%
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal create/edit ─────────────────────────────────────────── */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          {/* Backdrop */}
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setModalOpen(false)} />

          {/* Panel */}
          <div className="relative w-full max-w-md bg-navy border border-gold/20 rounded-2xl shadow-2xl shadow-black/60 p-6 space-y-5">
            {/* Header */}
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-ivory">
                {editTarget ? 'Editar producto' : 'Nuevo producto'}
              </h3>
              <button onClick={() => setModalOpen(false)} className="p-1.5 text-ivory/30 hover:text-ivory hover:bg-white/5 rounded-lg transition-colors">
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Form */}
            <div className="space-y-3.5">
              {/* Tipo: Producto físico vs Servicio */}
              <div>
                <label className="block text-xs font-medium text-ivory/50 mb-1.5 uppercase tracking-wide">Tipo de ítem</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, isService: false }))}
                    className={`py-2 rounded-xl text-xs font-semibold border transition-colors ${
                      !form.isService
                        ? 'bg-gold/15 border-gold/40 text-gold'
                        : 'bg-navy-light border-gold/10 text-ivory/50 hover:text-ivory'
                    }`}
                  >
                    Producto físico
                  </button>
                  <button
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, isService: true }))}
                    className={`py-2 rounded-xl text-xs font-semibold border transition-colors ${
                      form.isService
                        ? 'bg-purple-500/15 border-purple-500/40 text-purple-300'
                        : 'bg-navy-light border-gold/10 text-ivory/50 hover:text-ivory'
                    }`}
                  >
                    Servicio (sin stock)
                  </button>
                </div>
              </div>

              {/* Name */}
              <div>
                <label className="block text-xs font-medium text-ivory/50 mb-1.5 uppercase tracking-wide">Nombre *</label>
                <input
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  className="w-full bg-navy-light border border-gold/20 text-ivory placeholder-ivory/20 text-sm rounded-xl px-3.5 py-2.5 outline-none focus:border-gold/50 transition-colors"
                  placeholder="Ej: Caña Shimano Catana 2.70m"
                />
              </div>

              {/* Category + SKU row */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-ivory/50 mb-1.5 uppercase tracking-wide">Categoría *</label>
                  <select
                    value={form.categoryId}
                    onChange={(e) => setForm((f) => ({ ...f, categoryId: e.target.value }))}
                    className="w-full bg-navy-light border border-gold/20 text-ivory text-sm rounded-xl px-3.5 py-2.5 outline-none focus:border-gold/50 transition-colors"
                  >
                    <option value="">Seleccionar...</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-ivory/50 mb-1.5 uppercase tracking-wide">SKU</label>
                  <input
                    value={form.sku}
                    onChange={(e) => setForm((f) => ({ ...f, sku: e.target.value }))}
                    className="w-full bg-navy-light border border-gold/20 text-ivory placeholder-ivory/20 text-sm rounded-xl px-3.5 py-2.5 outline-none focus:border-gold/50 transition-colors"
                    placeholder="CAÑ-001"
                  />
                </div>
              </div>

              {/* Price + Stock row */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-ivory/50 mb-1.5 uppercase tracking-wide">Precio *</label>
                  <div className="relative">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-ivory/30 text-sm pointer-events-none">$</span>
                    <input
                      type="number" min={0}
                      value={form.price}
                      onChange={(e) => setForm((f) => ({ ...f, price: e.target.value }))}
                      className="w-full bg-navy-light border border-gold/20 text-ivory placeholder-ivory/20 text-sm rounded-xl pl-7 pr-3.5 py-2.5 outline-none focus:border-gold/50 transition-colors [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                      placeholder="0"
                    />
                  </div>
                </div>
                {form.isService ? (
                  <div>
                    <label className="block text-xs font-medium text-ivory/50 mb-1.5 uppercase tracking-wide">Duración (min)</label>
                    <input
                      type="number" min={1}
                      value={form.durationMin}
                      onChange={(e) => setForm((f) => ({ ...f, durationMin: e.target.value }))}
                      placeholder="Ej: 45 (opcional)"
                      className="w-full bg-navy-light border border-gold/20 text-ivory placeholder-ivory/25 text-sm rounded-xl px-3.5 py-2.5 outline-none focus:border-gold/50 transition-colors"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-medium text-ivory/50 mb-1.5 uppercase tracking-wide">Stock</label>
                    <input
                      type="number" min={0}
                      value={form.stock}
                      onChange={(e) => setForm((f) => ({ ...f, stock: e.target.value }))}
                      className="w-full bg-navy-light border border-gold/20 text-ivory placeholder-ivory/20 text-sm rounded-xl px-3.5 py-2.5 outline-none focus:border-gold/50 transition-colors [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                    />
                  </div>
                )}
              </div>

              {/* Description */}
              <div>
                <label className="block text-xs font-medium text-ivory/50 mb-1.5 uppercase tracking-wide">Descripción</label>
                <textarea
                  value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                  rows={2}
                  className="w-full bg-navy-light border border-gold/20 text-ivory placeholder-ivory/20 text-sm rounded-xl px-3.5 py-2.5 outline-none focus:border-gold/50 transition-colors resize-none"
                  placeholder="Descripción opcional..."
                />
              </div>
            </div>

            {/* Error */}
            {formError && (
              <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl px-3 py-2">{formError}</p>
            )}

            {/* Actions */}
            <div className="flex gap-3 pt-1">
              <button
                onClick={() => setModalOpen(false)}
                className="flex-1 py-2.5 text-sm font-medium text-ivory/50 hover:text-ivory bg-white/5 hover:bg-white/10 rounded-xl transition-colors"
              >
                Cancelar
              </button>
              <button
                onClick={handleSave}
                disabled={saving}
                className="flex-1 flex items-center justify-center gap-2 py-2.5 text-sm font-bold text-navy bg-gold hover:bg-gold-light disabled:bg-gold/40 disabled:cursor-not-allowed rounded-xl transition-colors shadow-lg shadow-gold/20"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                {saving ? 'Guardando...' : editTarget ? 'Guardar cambios' : 'Crear producto'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
