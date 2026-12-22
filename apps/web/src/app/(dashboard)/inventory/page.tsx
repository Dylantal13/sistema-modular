'use client';

import { Package, Search, Plus, AlertTriangle, Loader2, X, RefreshCw, Download, Upload, Percent, ChevronLeft, ChevronRight, Pencil, Trash2, ShoppingBag, Wrench, Tag, Check, Crop } from 'lucide-react';
import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import dynamic from 'next/dynamic';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { resolveDomainLabels } from '@/lib/business-profiles';
import { useUndoRedo } from '@/context/UndoRedoContext';
import { CustomSelect } from '@/components/ui/CustomSelect';
import MediaThumbnail from '@/components/ui/MediaThumbnail';

const ImageCropModal = dynamic(() => import('@/components/ui/ImageCropModal'), { ssr: false });
const BulkPriceModal = dynamic(() => import('@/components/products/BulkPriceModal'), { ssr: false });
const SmartExcelImportModal = dynamic(() => import('@/components/products/SmartExcelImportModal'), { ssr: false });
import { getTenantProductTags, isProtectedSystemTag } from '@/lib/product-tags';
import { TagIcon } from '@/components/ui/ProductTagBadge';
import { getCategoryBadgeClasses, ACTION_BTN } from '@/lib/color-system';
import {
  computeDisplayPrice,
  getCompatibleDisplayUnits,
  getDefaultDisplayUnitForBase,
  type DisplayWeightUnit,
} from '@/lib/weight-display';

const LOW_STOCK = 8;
const PAGE_SIZE  = 25;

interface ProductsResponse {
  data: Product[];
  meta: { total: number; page: number; limit: number; pages: number };
}

interface Category { id: string; name: string; _count?: { products: number }; }
interface Product {
  id: string; name: string; sku: string | null; description: string | null; imageUrl?: string | null;
  price: string; costPrice?: string | null; stock: number; minStock?: number; defaultSupplierId?: string | null; isActive: boolean; isService?: boolean; isInternalSupply?: boolean; showInMenu?: boolean; durationMin?: number | null;
  extraCategoryIds?: string[]; menuTags?: string[]; isPromo?: boolean;
  sellByWeight?: boolean; unit?: string; scalePlu?: string | null;
  priceDisplayQty?: string | number | null; priceDisplayUnit?: string | null;
  currency?: 'ARS' | 'USD' | 'EUR' | string; foreignPrice?: string | number | null;
  category: Category | null;
}

const EMPTY_FORM = {
  name: '', sku: '', description: '', imageUrl: '', price: '', costPrice: '', stock: '0', minStock: '0', defaultSupplierId: '',
  categoryId: '', extraCategoryIds: [] as string[], menuTags: [] as string[], isPromo: false,
  isService: false, isInternalSupply: false, showInMenu: false, durationMin: '',
  sellByWeight: false, unit: 'u', scalePlu: '',
  priceDisplayQty: '', priceDisplayUnit: 'g' as DisplayWeightUnit,
  currency: 'ARS' as 'ARS' | 'USD' | 'EUR',
};

const fmt = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);

export default function InventoryPage() {
  const { user, tenant, patchTenantLocal } = useAuth();
  const { pushAction } = useUndoRedo();
  const isAdmin = user?.role === 'ADMIN';
  const domainLabels = resolveDomainLabels(tenant?.businessPreset, tenant?.businessProfile);
  const availableTags = useMemo(
    () => getTenantProductTags(tenant?.customProductTags, tenant?.businessProfile),
    [tenant?.customProductTags, tenant?.businessProfile],
  );
  const [newTagInput, setNewTagInput] = useState('');
  const [savingTags, setSavingTags] = useState(false);

  const handleAddCustomTag = async () => {
    const clean = newTagInput.trim();
    if (!clean || clean.length > 30) return;
    if (availableTags.some((t) => t.toLowerCase() === clean.toLowerCase())) {
      setNewTagInput('');
      return;
    }
    const prevTags = availableTags;
    const next = [...prevTags, clean];
    // Actualización optimista inmediata (0 ms)
    patchTenantLocal({ customProductTags: next });
    setForm((f) => ({ ...f, menuTags: f.menuTags.includes(clean) ? f.menuTags : [...f.menuTags, clean] }));
    setNewTagInput('');
    setSavingTags(true);
    try {
      await api.patch('/auth/tenant', { customProductTags: next });
    } catch {
      patchTenantLocal({ customProductTags: prevTags });
      setForm((f) => ({ ...f, menuTags: f.menuTags.filter((t) => t !== clean) }));
      toast.error('No se pudo agregar la etiqueta');
    } finally {
      setSavingTags(false);
    }
  };

  const handleRemoveCustomTag = async (tagToRemove: string) => {
    if (isProtectedSystemTag(tagToRemove)) return;
    const prevTags = availableTags;
    const next = prevTags.filter((t) => t !== tagToRemove);
    const wasSelected = form.menuTags.includes(tagToRemove);
    // Actualización optimista inmediata (0 ms)
    patchTenantLocal({ customProductTags: next });
    if (wasSelected) {
      setForm((f) => ({ ...f, menuTags: f.menuTags.filter((t) => t !== tagToRemove) }));
    }
    try {
      await api.patch('/auth/tenant', { customProductTags: next });
    } catch {
      patchTenantLocal({ customProductTags: prevTags });
      if (wasSelected) {
        setForm((f) => ({ ...f, menuTags: f.menuTags.includes(tagToRemove) ? f.menuTags : [...f.menuTags, tagToRemove] }));
      }
      toast.error('No se pudo quitar la etiqueta');
    }
  };

  const isGastroSuppliesOnly = tenant?.businessProfile === 'GASTRONOMY';
  const [products,   setProducts]   = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [isLoading,  setIsLoading]  = useState(true);
  const [search,     setSearch]     = useState('');
  const [catFilter,  setCatFilter]  = useState('');
  const [supplyTab,  setSupplyTab]  = useState<'ALL' | 'SALE' | 'INTERNAL'>(isGastroSuppliesOnly ? 'INTERNAL' : 'ALL');
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const [deleting,     setDeleting]     = useState(false);
  const [page,       setPage]       = useState(1);
  const [total,      setTotal]      = useState(0);
  const [pages,      setPages]      = useState(1);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Modal state ───────────────────────────────────────────────────────
  const [modalOpen,  setModalOpen]  = useState(false);
  const [editTarget, setEditTarget] = useState<Product | null>(null);
  const [form,       setForm]       = useState(EMPTY_FORM);
  const [cropSrc,    setCropSrc]    = useState<string | null>(null);
  const [saving,     setSaving]     = useState(false);

  const handleProductPhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error('Seleccioná un archivo de imagen (JPG, PNG, WebP)');
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => toast.error('No se pudo leer la imagen');
    reader.onload = () => setCropSrc(String(reader.result));
    reader.readAsDataURL(file);
  };
  const [formError,  setFormError]  = useState<string | null>(null);

  // ── Bulk price state ──────────────────────────────────────────────────
  const [bulkOpen,     setBulkOpen]     = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [bulkCatId,    setBulkCatId]    = useState('');
  const [bulkPct,      setBulkPct]      = useState('10');
  const [bulkOp,       setBulkOp]       = useState<'increase' | 'decrease'>('increase');
  const [bulkField,    setBulkField]    = useState<'price' | 'both'>('price');
  const [bulkSaving,   setBulkSaving]   = useState(false);
  const [bulkResult,   setBulkResult]   = useState<string | null>(null);

  // ── Categories manager integrated inside Inventory (#04) ──────────────
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [newCatName,   setNewCatName]   = useState('');
  const [catSaving,    setCatSaving]    = useState(false);
  const [editCatId,    setEditCatId]    = useState<string | null>(null);
  const [editCatName,  setEditCatName]  = useState('');

  const reloadCategories = async (): Promise<Category[]> => {
    const { data } = await api.get<Category[]>('/categories');
    const list = Array.isArray(data) ? data : [];
    setCategories(list);
    return list;
  };

  const handleCreateCategory = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const clean = newCatName.trim();
    if (!clean) return;
    setCatSaving(true);
    try {
      const { data: created } = await api.post<Category>('/categories', { name: clean });
      setNewCatName('');
      await reloadCategories();
      if (modalOpen) {
        setForm((f) => ({ ...f, categoryId: created.id }));
      }
      toast.success(`Categoría "${created.name}" creada`);
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Error al crear la categoría');
    } finally {
      setCatSaving(false);
    }
  };

  const handleRenameCategory = async (id: string) => {
    const clean = editCatName.trim();
    if (!clean) return;
    setCatSaving(true);
    try {
      await api.patch(`/categories/${id}`, { name: clean });
      setEditCatId(null);
      await reloadCategories();
      toast.success('Categoría actualizada');
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Error al renombrar');
    } finally {
      setCatSaving(false);
    }
  };

  const handleDeleteCategory = async (c: Category) => {
    if (!confirm(`¿Eliminar la categoría "${c.name}"?`)) return;
    const prevCategories = categories;
    const prevCatFilter = catFilter;
    // Actualización optimista inmediata (0 ms)
    setCategories((prev) => prev.filter((item) => item.id !== c.id));
    if (catFilter === c.id) handleCat('');
    try {
      await api.delete(`/categories/${c.id}`);
      toast.success('Categoría eliminada');
    } catch (err: any) {
      setCategories(prevCategories);
      if (prevCatFilter === c.id) handleCat(prevCatFilter);
      toast.error(err?.response?.data?.error || 'No se pudo eliminar la categoría');
    }
  };

  // ── Import/Export state ───────────────────────────────────────────────
  const [importing,    setImporting]    = useState(false);
  const [importResult, setImportResult] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async (p = 1, s = search, cat = catFilter, supply = supplyTab) => {
    setIsLoading(true);
    try {
      const params = new URLSearchParams({ page: String(p), limit: String(PAGE_SIZE) });
      if (s)   params.set('search',   s);
      if (cat) params.set('category', cat);
      if (supply !== 'ALL') params.set('supplyFilter', supply);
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

  useEffect(() => { load(1, '', '', 'ALL'); }, [load]);

  const handleSearch = (v: string) => {
    setSearch(v);
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => load(1, v, catFilter, supplyTab), 350);
  };

  const handleCat = (v: string) => {
    setCatFilter(v);
    load(1, search, v, supplyTab);
  };

  const handleSupplyTab = (tab: 'ALL' | 'SALE' | 'INTERNAL') => {
    setSupplyTab(tab);
    load(1, search, catFilter, tab);
  };

  const openCreate = () => {
    setEditTarget(null);
    setForm({
      ...EMPTY_FORM,
      categoryId: categories[0]?.id ?? '',
      isService: isGastroSuppliesOnly ? false : domainLabels.serviceCatalogMode,
      isInternalSupply: isGastroSuppliesOnly,
      showInMenu: false,
    });
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (p: Product) => {
    setEditTarget(p);
    setForm({
      name: p.name, sku: p.sku ?? '', description: p.description ?? '', imageUrl: p.imageUrl ?? '',
      price:
        p.currency && p.currency !== 'ARS' && p.foreignPrice !== null && p.foreignPrice !== undefined
          ? String(Number(p.foreignPrice))
          : String(parseFloat(p.price)),
      costPrice: p.costPrice ? String(parseFloat(p.costPrice)) : '', stock: String(p.stock), minStock: String(p.minStock ?? 0), defaultSupplierId: p.defaultSupplierId ?? '', categoryId: p.category?.id ?? '',
      extraCategoryIds: p.extraCategoryIds ?? [],
      menuTags: p.menuTags ?? [],
      isPromo: Boolean(p.isPromo),
      isService: Boolean(p.isService), isInternalSupply: Boolean(p.isInternalSupply),
      showInMenu: Boolean(p.showInMenu),
      durationMin: p.durationMin ? String(p.durationMin) : '',
      sellByWeight: Boolean(p.sellByWeight),
      unit: p.unit || 'u',
      scalePlu: p.scalePlu ?? '',
      priceDisplayQty: p.priceDisplayQty !== null && p.priceDisplayQty !== undefined ? String(Number(p.priceDisplayQty)) : '',
      priceDisplayUnit: (p.priceDisplayUnit || getDefaultDisplayUnitForBase(p.unit || 'kg')) as DisplayWeightUnit,
      currency: (p.currency === 'USD' || p.currency === 'EUR' ? p.currency : 'ARS') as 'ARS' | 'USD' | 'EUR',
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleDeleteProduct = async (product: Product) => {
    setDeleting(true);
    try {
      await api.delete(`/products/${product.id}`);
      toast.success(`"${product.name}" eliminado`);
      setDeleteTarget(null);
      setModalOpen(false);
      await load(page, search, catFilter, supplyTab);
      pushAction({
        label: `Eliminar producto "${product.name}"`,
        undo: async () => {
          await api.post(`/products/${product.id}/restore`);
          await load(page, search, catFilter, supplyTab);
        },
        redo: async () => {
          await api.delete(`/products/${product.id}`);
          await load(page, search, catFilter, supplyTab);
        },
      });
    } catch (err: unknown) {
      toast.error((err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'Error al eliminar el producto');
    } finally {
      setDeleting(false);
    }
  };

  const handleSave = async () => {
    const effectiveInternal = isGastroSuppliesOnly ? true : form.isInternalSupply;
    if (!form.name.trim() || (!effectiveInternal && !form.price)) {
      setFormError(effectiveInternal ? 'El nombre es obligatorio.' : 'Nombre y precio son obligatorios.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const payload = {
        name:             form.name.trim(),
        sku:              form.sku.trim() || undefined,
        description:      form.description.trim() || undefined,
        imageUrl:         form.imageUrl.trim() || null,
        price:            form.price ? parseFloat(form.price) : 0,
        currency:         tenant?.multiCurrencyEnabled ? form.currency : 'ARS',
        foreignPrice:     tenant?.multiCurrencyEnabled && form.currency !== 'ARS' && form.price ? parseFloat(form.price) : null,
        ...(form.costPrice !== '' ? { costPrice: parseFloat(form.costPrice) } : {}),
        stock:            form.isService ? 0 : (parseInt(form.stock) || 0),
        minStock:         form.isService ? 0 : Math.max(0, parseInt(form.minStock) || 0),
        defaultSupplierId: form.isService ? null : (form.defaultSupplierId || null),
        categoryId:       form.categoryId || null,
        extraCategoryIds: form.extraCategoryIds,
        menuTags:         form.menuTags,
        isPromo:          form.isPromo,
        isService:        isGastroSuppliesOnly ? false : form.isService,
        isInternalSupply: effectiveInternal,
        showInMenu:       !effectiveInternal && form.showInMenu,
        durationMin:      form.isService && form.durationMin ? parseInt(form.durationMin) : null,
        sellByWeight:     Boolean(form.sellByWeight),
        unit:             (form.unit || 'u') as 'u' | 'kg' | 'g' | 'lt' | 'm',
        scalePlu:         form.scalePlu.trim() || null,
        priceDisplayQty:
          form.sellByWeight && form.priceDisplayQty.trim() !== '' && Number(form.priceDisplayQty) > 0
            ? Number(form.priceDisplayQty)
            : null,
        priceDisplayUnit:
          form.sellByWeight && form.priceDisplayQty.trim() !== '' && Number(form.priceDisplayQty) > 0
            ? form.priceDisplayUnit
            : null,
      };
      if (editTarget) {
        const prevSnapshot = {
          name: editTarget.name,
          sku: editTarget.sku ?? undefined,
          description: editTarget.description ?? undefined,
          price: parseFloat(editTarget.price),
          stock: editTarget.stock,
          categoryId: editTarget.category?.id ?? null,
          isService: Boolean(editTarget.isService),
          isInternalSupply: Boolean(editTarget.isInternalSupply),
          durationMin: editTarget.durationMin ?? null,
        };
        const targetId = editTarget.id;
        await api.patch(`/products/${targetId}`, payload);
        toast.success('Producto actualizado');
        pushAction({
          label: `Editar "${payload.name}"`,
          undo: async () => {
            await api.patch(`/products/${targetId}`, prevSnapshot);
            await load(page, search, catFilter, supplyTab);
          },
          redo: async () => {
            await api.patch(`/products/${targetId}`, payload);
            await load(page, search, catFilter, supplyTab);
          },
        });
      } else {
        await api.post('/products', payload);
        toast.success('Producto creado');
      }
      setModalOpen(false);
      await load(page, search, catFilter, supplyTab);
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
      const [buf, XLSX] = await Promise.all([file.arrayBuffer(), import('xlsx')]);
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
          <h2 className="text-base font-semibold text-ivory">
            {isGastroSuppliesOnly ? 'Insumos y Materias Primas' : domainLabels.inventoryLabel}
          </h2>
          <p className="text-sm text-ivory/40">
            {isGastroSuppliesOnly
              ? `${total} insumos internos · ${lowStockCount} con stock bajo (los productos de venta van en Carta Digital QR)`
              : domainLabels.serviceCatalogMode
                ? `${total} servicios y artículos del local · Listos para cobrar en POS y Turnos`
                : `${total} productos · ${lowStockCount} con stock bajo en esta página`}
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
              <button onClick={() => setImportModalOpen(true)}
                className="flex items-center gap-1.5 text-xs font-medium text-ivory/60 hover:text-ivory bg-white/5 hover:bg-white/8 border border-gold/10 px-3 py-2 rounded-xl transition-colors">
                <Upload className="w-3.5 h-3.5" />
                Importar Excel
              </button>
              <button onClick={() => { reloadCategories(); setCatModalOpen(true); }}
                className="flex items-center gap-1.5 text-xs font-medium text-ivory/75 hover:text-gold bg-white/5 hover:bg-gold/10 border border-gold/15 px-3 py-2 rounded-xl transition-colors">
                <Tag className="w-3.5 h-3.5 text-gold" /> Categorías ({categories.length})
              </button>
              <button
                onClick={openCreate}
                className={`flex items-center gap-2 text-sm font-bold px-4 py-2 rounded-xl transition-colors ${ACTION_BTN.primary}`}
              >
                <Plus className="w-4 h-4" /> Nuevo {isGastroSuppliesOnly ? 'insumo' : domainLabels.inventorySingular.toLowerCase()}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Tabs: Productos de Venta vs Insumos Internos (oculto en Gastronomía, donde todo Inventario es solo Insumos) */}
      {!isGastroSuppliesOnly && (
        <div data-tour="inventory-tabs" className="flex flex-wrap items-center gap-2">
          {[
            { key: 'ALL' as const,      label: domainLabels.serviceCatalogMode ? 'Todos (Servicios + Productos)' : 'Todos los artículos', icon: Package },
            { key: 'SALE' as const,     label: domainLabels.serviceCatalogMode ? 'Servicios y Venta al Público' : 'Productos de Venta',  icon: ShoppingBag },
            { key: 'INTERNAL' as const, label: 'Insumos de Uso Interno / Mantenimiento', icon: Wrench },
          ].map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => handleSupplyTab(key)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-all ${
                supplyTab === key
                  ? key === 'INTERNAL'
                    ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                    : 'bg-gold/15 border-gold/40 text-gold'
                  : 'bg-navy-light border-ivory/10 text-ivory/55 hover:text-ivory'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </button>
          ))}
        </div>
      )}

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
        {isAdmin && (
          <button
            type="button"
            onClick={() => setBulkOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-navy-light hover:bg-white/10 border border-ivory/15 hover:border-gold/35 text-xs font-semibold text-ivory/75 hover:text-gold transition-colors shrink-0"
            title="Subir o bajar precios por porcentaje (inflación)"
          >
            <Percent className="w-3.5 h-3.5" />
            Ajustar precios (%)
          </button>
        )}
      </div>

      {/* Table */}
      <div data-tour="inventory-table" className="bg-navy-light border border-gold/10 rounded-2xl overflow-hidden">
        {isLoading ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="w-6 h-6 text-gold animate-spin" />
          </div>
        ) : (
          <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gold/10">
                {(isGastroSuppliesOnly
                  ? ['SKU', 'Insumo', 'Categoría', 'Costo', 'Stock', 'Acciones']
                  : ['SKU', 'Producto', 'Tipo', 'Categoría', 'Precio', 'Stock', 'Acciones']
                ).map((h) => (
                  <th key={h} className={`px-4 py-3 text-xs font-medium text-ivory/35 uppercase tracking-wide whitespace-nowrap ${h === 'Acciones' ? 'text-right' : 'text-left'}`}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gold/5">
              {products.map((p) => (
                <tr key={p.id} className="hover:bg-white/3 transition-colors group">
                  <td className="px-4 py-3.5 font-mono text-xs text-ivory/40 whitespace-nowrap">{p.sku ?? '—'}</td>
                  <td className="px-4 py-3.5 min-w-[200px]">
                    <div className="flex items-center gap-2.5">
                      <MediaThumbnail
                        src={p.imageUrl}
                        alt={p.name}
                        kind="product"
                        aspect="4/3"
                        className="w-12 rounded-lg flex-shrink-0"
                        iconClassName="w-4 h-4"
                      />
                      <span className="font-semibold text-ivory leading-snug">{p.name}</span>
                    </div>
                  </td>
                  {!isGastroSuppliesOnly && (
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      {p.isInternalSupply ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/25 whitespace-nowrap">
                          <Wrench className="w-3 h-3 flex-shrink-0" /> Insumo Interno
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/25 whitespace-nowrap">
                          <ShoppingBag className="w-3 h-3 flex-shrink-0" /> Venta
                        </span>
                      )}
                    </td>
                  )}
                  <td className="px-4 py-3.5 whitespace-nowrap">
                    {p.category ? (
                      <span className={`inline-flex items-center px-2.5 py-0.5 text-xs font-bold rounded-lg border whitespace-nowrap ${getCategoryBadgeClasses(p.category.name)}`}>
                        {p.category.name}
                      </span>
                    ) : (
                      <span className="text-xs text-ivory/35 whitespace-nowrap">Sin categoría</span>
                    )}
                  </td>
                  <td className="px-4 py-3.5 font-semibold text-gold tabular-nums whitespace-nowrap">
                    {isGastroSuppliesOnly
                      ? (p.costPrice ? fmt(parseFloat(p.costPrice)) : '—')
                      : (
                        <div>
                          <span>{fmt(parseFloat(p.price))}</span>
                          {p.currency && p.currency !== 'ARS' && p.foreignPrice != null && (
                            <span className="block text-[10px] font-semibold text-emerald-400">
                              {p.currency} {Number(p.foreignPrice).toLocaleString('es-AR', { maximumFractionDigits: 2 })}
                            </span>
                          )}
                        </div>
                      )}
                  </td>
                  <td className="px-4 py-3.5 whitespace-nowrap">
                    {p.isService ? (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-lg text-xs font-semibold bg-purple-500/15 text-purple-300 border border-purple-500/25 whitespace-nowrap">
                        Servicio{p.durationMin ? ` · ${p.durationMin}m` : ''}
                      </span>
                    ) : (
                      <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                        {p.stock <= LOW_STOCK && <AlertTriangle className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />}
                        <span className={`font-semibold tabular-nums ${p.stock === 0 ? 'text-red-400' : p.stock <= LOW_STOCK ? 'text-amber-400' : 'text-green-400'}`}>
                          {p.stock} u.
                        </span>
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3.5 text-right whitespace-nowrap">
                    {isAdmin && (
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => openEdit(p)}
                          title="Editar producto"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-ivory/70 hover:text-gold bg-white/5 hover:bg-gold/10 border border-ivory/10 hover:border-gold/30 transition-colors"
                        >
                          <Pencil className="w-3.5 h-3.5" /> Editar
                        </button>
                        <button
                          onClick={() => setDeleteTarget(p)}
                          title="Eliminar producto"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-red-400/80 hover:text-red-300 bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Eliminar
                        </button>
                      </div>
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

      {/* ── Bulk price update modal (Inflación / Porcentaje) ─────────── */}
      {bulkOpen && (
        <BulkPriceModal
          scope="ALL"
          categories={categories}
          onClose={() => setBulkOpen(false)}
          onSuccess={() => load(page, search, catFilter)}
        />
      )}

      {/* ── Modal create/edit ─────────────────────────────────────────── */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          {/* Backdrop */}
          <div className="absolute inset-0 bg-black/65 backdrop-blur-sm" onClick={() => setModalOpen(false)} />

          {/* Panel ancho en 2 columnas compacto en 1 viewport */}
          <div className="relative w-full max-w-4xl max-h-[94vh] overflow-y-auto bg-navy border border-gold/20 rounded-3xl shadow-2xl shadow-black/60 p-4 sm:p-5 space-y-3.5">
            {/* Header */}
            <div className="flex items-center justify-between gap-3 pb-2.5 border-b border-ivory/10">
              <div>
                <h3 className="text-base font-bold text-ivory leading-tight">
                  {editTarget ? `Editar ${form.isService ? 'servicio' : domainLabels.inventorySingular.toLowerCase()}` : `Nuevo ${form.isService ? 'servicio' : domainLabels.inventorySingular.toLowerCase()}`}
                </h3>
                <p className="text-[11px] text-ivory/50 mt-0.5">
                  {form.isService
                    ? 'Configurá nombre, duración, precio y categoría. Se sincroniza automáticamente con Turnos.'
                    : 'Configurá los datos comerciales, precio, stock, categorías y etiquetas del ítem.'}
                </p>
              </div>
              <button onClick={() => setModalOpen(false)} className="p-1.5 text-ivory/40 hover:text-ivory hover:bg-white/5 rounded-xl transition-colors flex-shrink-0">
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Form en 2 columnas */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
              {/* ── COLUMNA IZQUIERDA: Tipo, Foto, Nombre/SKU, Precio/Stock y Descripción ── */}
              <div className="space-y-3">
                {/* Tipo: Producto físico vs Servicio */}
                <div>
                  <label className="block text-xs font-medium text-ivory/60 mb-1.5 uppercase tracking-wide">Tipo de ítem</label>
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

                {/* Foto compacta del producto / servicio con recortador 4:3 */}
                <div className="rounded-2xl bg-white/[0.03] border border-ivory/10 p-2.5 space-y-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-16 aspect-[4/3] rounded-xl bg-navy-light border border-ivory/15 overflow-hidden flex items-center justify-center flex-shrink-0">
                      {form.imageUrl ? (
                        <img src={form.imageUrl} alt="Vista previa" className="w-full h-full object-cover" />
                      ) : (
                        <Package className="w-5 h-5 text-ivory/25" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-gold/15 hover:bg-gold/25 border border-gold/30 text-[11px] font-semibold text-gold cursor-pointer transition-colors">
                          <Upload className="w-3 h-3" /> Subir y recortar
                          <input type="file" accept="image/*" onChange={handleProductPhotoUpload} className="hidden" />
                        </label>
                        {form.imageUrl && (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setCropSrc(form.imageUrl)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-[11px] font-semibold text-ivory/80"
                            >
                              <Crop className="w-3 h-3 text-gold" /> Recortar
                            </button>
                            <button
                              type="button"
                              onClick={() => setForm((f) => ({ ...f, imageUrl: '' }))}
                              className="p-1 rounded-lg bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 text-red-400"
                              title="Quitar foto"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        )}
                      </div>
                      <input
                        value={form.imageUrl.startsWith('data:') ? '' : form.imageUrl}
                        onChange={(e) => setForm((f) => ({ ...f, imageUrl: e.target.value }))}
                        placeholder="O pegá una URL de imagen (https://...)"
                        className="w-full bg-navy-light border border-gold/15 text-ivory placeholder-ivory/25 text-[11px] leading-normal rounded-lg px-2.5 py-1.5 outline-none focus:border-gold/50"
                      />
                    </div>
                  </div>
                </div>

                {/* Name + SKU (SKU oculto cuando es Servicio) */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className={form.isService ? 'sm:col-span-3' : 'sm:col-span-2'}>
                    <label className="block text-xs font-medium text-ivory/60 mb-1 uppercase tracking-wide">Nombre *</label>
                    <input
                      value={form.name}
                      onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                      className="w-full bg-navy-light border border-gold/20 text-ivory placeholder-ivory/20 text-sm rounded-xl px-3.5 py-2 outline-none focus:border-gold/50 transition-colors"
                      placeholder={form.isService ? 'Ej: Corte + Lavado / Service técnico' : 'Ej: Amoladora Angular 115mm'}
                    />
                  </div>
                  {!form.isService && (
                    <div>
                      <label className="block text-xs font-medium text-ivory/60 mb-1 uppercase tracking-wide">SKU <span className="text-ivory/30 normal-case">(opc.)</span></label>
                      <input
                        value={form.sku}
                        onChange={(e) => setForm((f) => ({ ...f, sku: e.target.value }))}
                        className="w-full bg-navy-light border border-gold/20 text-ivory placeholder-ivory/20 text-sm rounded-xl px-3 py-2 outline-none focus:border-gold/50 transition-colors"
                        placeholder="PROD-001"
                      />
                    </div>
                  )}
                </div>

                {/* Price + Cost + Stock row */}
                <div className={`grid grid-cols-1 ${isGastroSuppliesOnly ? 'sm:grid-cols-2' : 'sm:grid-cols-3'} gap-3`}>
                  {!isGastroSuppliesOnly && (
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="block text-xs font-medium text-ivory/60 uppercase tracking-wide whitespace-nowrap">
                        {form.sellByWeight
                          ? `Precio / ${form.unit || 'kg'} *`
                          : 'Precio *'}
                      </label>
                      {tenant?.multiCurrencyEnabled && (
                        <div className="inline-flex rounded-lg bg-navy border border-ivory/15 p-0.5 shrink-0">
                          {(['ARS', 'USD', 'EUR'] as const).map((cur) => (
                            <button
                              key={cur}
                              type="button"
                              onClick={() => setForm((f) => ({ ...f, currency: cur }))}
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold transition-colors ${
                                form.currency === cur ? 'bg-gold text-navy' : 'text-ivory/55 hover:text-ivory'
                              }`}
                            >
                              {cur}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="relative">
                      <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-ivory/30 text-sm pointer-events-none">
                        {form.currency === 'EUR' ? '€' : '$'}
                      </span>
                      <input
                        type="number" min={0} step="any"
                        value={form.price}
                        onChange={(e) => setForm((f) => ({ ...f, price: e.target.value }))}
                        className={`w-full bg-navy-light border border-gold/20 text-ivory placeholder-ivory/20 text-sm rounded-xl pl-7 py-2 outline-none focus:border-gold/50 transition-colors [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${
                          form.sellByWeight ? 'pr-12' : 'pr-3.5'
                        }`}
                        placeholder="0"
                      />
                      {form.sellByWeight && (
                        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-bold text-gold">
                          /{form.unit || 'kg'}
                        </span>
                      )}
                    </div>
                    {tenant?.multiCurrencyEnabled && form.currency !== 'ARS' && Number(form.price) > 0 && (() => {
                      const rate = form.currency === 'USD' ? Number(tenant.usdRateValue || 0) : Number(tenant.eurRateValue || 0);
                      if (!rate) return null;
                      const roundTo = tenant.currencyRoundTo ?? 100;
                      const raw = Number(form.price) * rate;
                      const estArs = roundTo > 0 ? Math.round(raw / roundTo) * roundTo : Math.round(raw * 100) / 100;
                      return (
                        <p className="text-[10px] text-emerald-400 font-semibold mt-1 tabular-nums">
                          ≈ {fmt(estArs)} ARS
                        </p>
                      );
                    })()}
                  </div>
                  )}
                  <div>
                    <label className="block text-xs font-medium text-ivory/60 mb-1 uppercase tracking-wide">
                      {form.sellByWeight ? `Costo ($ / ${form.unit || 'kg'})` : 'Costo ($)'}
                    </label>
                    <div className="relative">
                      <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-ivory/30 text-sm pointer-events-none">$</span>
                      <input
                        type="number" min={0}
                        value={form.costPrice}
                        onChange={(e) => setForm((f) => ({ ...f, costPrice: e.target.value }))}
                        className={`w-full bg-navy-light border border-gold/20 text-ivory placeholder-ivory/20 text-sm rounded-xl pl-7 py-2 outline-none focus:border-gold/50 transition-colors [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${
                          form.sellByWeight ? 'pr-12' : 'pr-3.5'
                        }`}
                        placeholder="Opcional"
                        title="Se actualiza automáticamente al registrar Compras y se usa para calcular el costo de Recetas/Escandallos"
                      />
                      {form.sellByWeight && (
                        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-bold text-ivory/50">
                          /{form.unit || 'kg'}
                        </span>
                      )}
                    </div>
                  </div>
                  {form.isService ? (
                    <div>
                      <label className="block text-xs font-medium text-ivory/60 mb-1 uppercase tracking-wide">Duración (min)</label>
                      <input
                        type="number" min={1}
                        value={form.durationMin}
                        onChange={(e) => setForm((f) => ({ ...f, durationMin: e.target.value }))}
                        placeholder="Ej: 45 (opcional)"
                        className="w-full bg-navy-light border border-gold/20 text-ivory placeholder-ivory/25 text-sm rounded-xl px-3.5 py-2 outline-none focus:border-gold/50 transition-colors"
                      />
                    </div>
                  ) : (
                    <>
                      <div>
                        <label className="block text-xs font-medium text-ivory/60 mb-1 uppercase tracking-wide">Stock</label>
                        <input
                          type="number" min={0}
                          value={form.stock}
                          onChange={(e) => setForm((f) => ({ ...f, stock: e.target.value }))}
                          className="w-full bg-navy-light border border-gold/20 text-ivory placeholder-ivory/20 text-sm rounded-xl px-3.5 py-2 outline-none focus:border-gold/50 transition-colors [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-ivory/60 mb-1 uppercase tracking-wide" title="Avisa cuando el stock baja de este valor y sugiere reposición">
                          Stock mínimo
                        </label>
                        <input
                          type="number" min={0}
                          value={form.minStock}
                          onChange={(e) => setForm((f) => ({ ...f, minStock: e.target.value }))}
                          placeholder="0 = sin alerta"
                          className="w-full bg-navy-light border border-gold/20 text-ivory placeholder-ivory/25 text-sm rounded-xl px-3.5 py-2 outline-none focus:border-gold/50 transition-colors [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                        />
                      </div>
                    </>
                  )}
                </div>

              </div>

              {/* ── COLUMNA DERECHA: Clasificación comercial, Categorías, Etiquetas y Descripción ── */}
              <div className="space-y-3">
                {/* Destino: Producto de Venta vs Insumo Interno (en Gastronomía siempre es Insumo Interno) */}
                {!isGastroSuppliesOnly ? (
                  <div>
                    <label className="block text-xs font-medium text-ivory/60 mb-1.5 uppercase tracking-wide">Clasificación comercial</label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setForm((f) => ({ ...f, isInternalSupply: false }))}
                        className={`py-2 px-2.5 rounded-xl text-xs font-semibold border transition-colors flex items-center justify-center gap-1.5 ${
                          !form.isInternalSupply
                            ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                            : 'bg-navy-light border-gold/10 text-ivory/50 hover:text-ivory'
                        }`}
                      >
                        <ShoppingBag className="w-3.5 h-3.5" /> Producto de Venta
                      </button>
                      <button
                        type="button"
                        onClick={() => setForm((f) => ({ ...f, isInternalSupply: true }))}
                        className={`py-2 px-2.5 rounded-xl text-xs font-semibold border transition-colors flex items-center justify-center gap-1.5 ${
                          form.isInternalSupply
                            ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                            : 'bg-navy-light border-gold/10 text-ivory/50 hover:text-ivory'
                        }`}
                      >
                        <Wrench className="w-3.5 h-3.5" /> Insumo Interno
                      </button>
                    </div>
                    {form.isInternalSupply ? (
                      <p className="text-[11px] text-amber-300/80 mt-2 bg-amber-500/10 border border-amber-500/25 rounded-xl px-3 py-2">
                        {isGastroSuppliesOnly
                          ? 'Los insumos internos (ingredientes, descartables, limpieza) se ocultan en POS, Carta Digital y Devoluciones.'
                          : 'Los insumos internos (limpieza, papelería, descartables, herramientas) se ocultan automáticamente en POS, Tienda Online y Reservas.'}
                      </p>
                    ) : form.isService ? (
                      <p className="text-[11px] text-purple-300/90 mt-2 bg-purple-500/10 border border-purple-500/25 rounded-xl px-3 py-2">
                        Este servicio se sincroniza automáticamente con tu <strong>Agenda de Turnos</strong> y tu <strong>Web de Reservas</strong>.
                      </p>
                    ) : isGastroSuppliesOnly ? (
                      <label className="mt-2.5 flex items-start gap-2.5 p-2.5 rounded-xl bg-white/5 border border-ivory/10 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={form.showInMenu}
                          onChange={(e) => setForm((f) => ({ ...f, showInMenu: e.target.checked }))}
                          className="accent-gold mt-0.5 w-4 h-4 flex-shrink-0"
                        />
                        <span className="text-xs text-ivory/80 leading-snug">
                          <strong className="text-ivory">Publicar en Carta Digital QR</strong>
                          <span className="block text-[11px] text-ivory/45">
                            Ideal para bebidas o envasados: se oculta automáticamente de la carta pública si el stock llega a 0.
                          </span>
                        </span>
                      </label>
                    ) : (
                      <p className="text-[11px] text-emerald-300/85 mt-2 bg-emerald-500/10 border border-emerald-500/25 rounded-xl px-3 py-2">
                        Visible automáticamente en el <strong>POS</strong> y en tu <strong>Tienda Online</strong> mientras tenga stock.
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-3.5 py-2.5 text-[11px] text-amber-200/90 leading-relaxed">
                    <strong className="text-amber-200">Insumo interno de cocina / depósito.</strong> Se usa para Compras a proveedores y Recetas/Escandallos. No aparece en el POS ni en la Carta Pública.
                  </div>
                )}

                {/* Categorías múltiples */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-medium text-ivory/60 uppercase tracking-wide">
                      Categorías <span className="normal-case font-normal text-ivory/40">(opcional · una o varias)</span>
                    </label>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => { reloadCategories(); setCatModalOpen(true); }}
                        className="text-[11px] font-semibold text-gold hover:underline"
                      >
                        + Nueva
                      </button>
                    )}
                  </div>
                  {categories.length === 0 ? (
                    <button
                      type="button"
                      onClick={() => setCatModalOpen(true)}
                      className="w-full py-2.5 px-3 rounded-xl bg-gold/15 hover:bg-gold/25 border border-gold/35 text-gold text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" /> Crear primera categoría
                    </button>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {categories.map((c) => {
                        const isPrimary = form.categoryId === c.id;
                        const isExtra = form.extraCategoryIds.includes(c.id);
                        const selected = isPrimary || isExtra;
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => {
                              setForm((f) => {
                                if (selected) {
                                  if (isPrimary) {
                                    const [nextPrimary, ...rest] = f.extraCategoryIds;
                                    return { ...f, categoryId: nextPrimary ?? '', extraCategoryIds: rest };
                                  }
                                  return { ...f, extraCategoryIds: f.extraCategoryIds.filter((id) => id !== c.id) };
                                }
                                if (!f.categoryId) return { ...f, categoryId: c.id };
                                return { ...f, extraCategoryIds: [...f.extraCategoryIds, c.id] };
                              });
                            }}
                            className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                              selected
                                ? 'bg-gold text-navy border-gold'
                                : 'bg-white/5 text-ivory/65 border-ivory/15 hover:border-gold/40'
                            }`}
                          >
                            {c.name}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Etiquetas editables por rubro + Promoción */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-xs font-medium text-ivory/60 uppercase tracking-wide">Etiquetas</label>
                    <div className="flex items-center gap-1">
                      <input
                        value={newTagInput}
                        onChange={(e) => setNewTagInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddCustomTag();
                          }
                        }}
                        maxLength={30}
                        placeholder="Nueva etiqueta..."
                        className="w-36 bg-white/5 border border-ivory/15 focus:border-gold rounded-lg px-2.5 py-1 text-[11px] text-ivory outline-none"
                      />
                      <button
                        type="button"
                        disabled={savingTags || !newTagInput.trim()}
                        onClick={handleAddCustomTag}
                        className="px-2.5 py-1 rounded-lg bg-gold/15 hover:bg-gold/25 border border-gold/30 text-[11px] font-bold text-gold disabled:opacity-40"
                      >
                        + Agregar
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {availableTags.map((tag) => {
                      const active = form.menuTags.includes(tag);
                      const isProtected = isProtectedSystemTag(tag);
                      return (
                        <span
                          key={tag}
                          title={isProtected ? 'Etiqueta de advertencia del sistema (no eliminable)' : undefined}
                          className={`inline-flex items-center gap-1 py-1 rounded-full text-xs font-semibold border transition-colors ${
                            isProtected ? 'px-2.5' : 'pl-3 pr-1.5'
                          } ${
                            active ? 'bg-gold text-navy border-gold' : 'bg-white/5 text-ivory/70 border-ivory/15 hover:border-gold/40'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setForm((f) => ({
                                ...f,
                                menuTags: active ? f.menuTags.filter((t) => t !== tag) : [...f.menuTags, tag],
                              }))
                            }
                            className="inline-flex items-center gap-1"
                          >
                            <TagIcon tag={tag} className="w-3 h-3 shrink-0" />
                            {tag}
                          </button>
                          {!isProtected && (
                            <button
                              type="button"
                              onClick={() => handleRemoveCustomTag(tag)}
                              title={`Eliminar etiqueta "${tag}"`}
                              className="p-0.5 rounded-full hover:bg-black/20 opacity-60 hover:opacity-100"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </span>
                      );
                    })}
                  </div>
                  {tenant?.weighingScaleEnabled && !form.isInternalSupply && (
                    <div className="rounded-xl bg-navy/60 border border-amber-500/25 p-3 space-y-2.5">
                      <label className="flex items-center justify-between gap-2 text-xs font-bold text-ivory cursor-pointer">
                        <span>Venta por peso / fracción (balanza)</span>
                        <input
                          type="checkbox"
                          checked={form.sellByWeight}
                          onChange={(e) =>
                            setForm((f) => ({
                              ...f,
                              sellByWeight: e.target.checked,
                              unit: e.target.checked && f.unit === 'u' ? 'kg' : f.unit,
                            }))
                          }
                          className="w-4 h-4 accent-gold cursor-pointer"
                        />
                      </label>
                      {form.sellByWeight && (
                        <div className="space-y-2.5 pt-1 border-t border-ivory/10">
                          <div className="grid grid-cols-2 gap-2.5">
                            <div>
                              <label className="block text-[11px] text-ivory/65 mb-1">Unidad base</label>
                              <select
                                value={form.unit}
                                onChange={(e) => {
                                  const nextUnit = e.target.value;
                                  const compat = getCompatibleDisplayUnits(nextUnit);
                                  setForm((f) => ({
                                    ...f,
                                    unit: nextUnit,
                                    priceDisplayUnit: compat.some((c) => c.value === f.priceDisplayUnit)
                                      ? f.priceDisplayUnit
                                      : getDefaultDisplayUnitForBase(nextUnit),
                                  }));
                                }}
                                className="w-full bg-navy border border-ivory/15 rounded-lg px-2.5 py-1.5 text-xs text-ivory outline-none"
                              >
                                <option value="kg">Kilogramo (kg)</option>
                                <option value="g">Gramo (g)</option>
                                <option value="lt">Litro (lt)</option>
                                <option value="m">Metro (m)</option>
                              </select>
                            </div>
                            <div>
                              <label className="block text-[11px] text-ivory/65 mb-1">PLU balanza (5 dígitos)</label>
                              <input
                                value={form.scalePlu}
                                onChange={(e) => setForm((f) => ({ ...f, scalePlu: e.target.value.replace(/\D/g, '').slice(0, 5) }))}
                                placeholder="Ej: 00123"
                                className="w-full bg-navy border border-ivory/15 rounded-lg px-2.5 py-1.5 text-xs font-mono text-ivory outline-none focus:border-gold"
                              />
                            </div>
                          </div>

                          <div className="rounded-lg bg-white/[0.03] border border-ivory/10 p-2 space-y-1.5">
                            <label className="block text-[11px] font-semibold text-ivory/75">
                              Mostrar precio en Carta por <span className="font-normal text-ivory/40">(opcional · ej: 100 g)</span>
                            </label>
                            <div className="grid grid-cols-2 gap-2">
                              <input
                                type="number"
                                min="0"
                                step="any"
                                value={form.priceDisplayQty}
                                onChange={(e) => setForm((f) => ({ ...f, priceDisplayQty: e.target.value }))}
                                placeholder="Ej: 100"
                                className="w-full bg-navy border border-ivory/15 rounded-lg px-2.5 py-1.5 text-xs text-ivory placeholder-ivory/30 outline-none focus:border-gold [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                              />
                              <select
                                value={form.priceDisplayUnit}
                                onChange={(e) => setForm((f) => ({ ...f, priceDisplayUnit: e.target.value as DisplayWeightUnit }))}
                                className="w-full bg-navy border border-ivory/15 rounded-lg px-2.5 py-1.5 text-xs text-ivory outline-none focus:border-gold"
                              >
                                {getCompatibleDisplayUnits(form.unit).map((opt) => (
                                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                                ))}
                              </select>
                            </div>
                            {(() => {
                              const basePriceNum = parseFloat(form.price);
                              if (!Number.isFinite(basePriceNum) || basePriceNum <= 0) return null;
                              const preview = computeDisplayPrice(
                                basePriceNum,
                                form.unit,
                                form.priceDisplayQty,
                                form.priceDisplayUnit,
                              );
                              return (
                                <div className="flex items-center justify-between gap-2 text-[11px] px-2 py-1 rounded-md bg-gold/10 border border-gold/25">
                                  <span className="text-ivory/75">Vista previa en Carta:</span>
                                  <span className="font-extrabold text-gold tabular-nums">
                                    {fmt(preview.displayPrice)} / {preview.unitLabel}
                                  </span>
                                </div>
                              );
                            })()}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {!form.isInternalSupply && (
                    <label className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-xs cursor-pointer transition-colors ${
                      form.isPromo
                        ? 'bg-gold/15 border-gold/45 text-gold font-bold'
                        : 'bg-white/[0.03] border-ivory/10 text-ivory/80 hover:border-gold/30'
                    }`}>
                      <input
                        type="checkbox"
                        checked={form.isPromo}
                        onChange={(e) => setForm((f) => ({ ...f, isPromo: e.target.checked }))}
                        className="accent-gold"
                      />
                      <span>
                        {isGastroSuppliesOnly
                          ? <>Marcar como <b>{tenant?.menuPromoTitle || 'Promoción'}</b> (arriba de la Carta)</>
                          : <>Destacar en <b>Promociones / Tienda Online</b></>}
                      </span>
                    </label>
                  )}
                </div>

                {/* Descripción compacta en columna derecha para balancear ambos lados en 1 viewport */}
                <div>
                  <label className="block text-xs font-medium text-ivory/60 mb-1 uppercase tracking-wide">Descripción</label>
                  <textarea
                    value={form.description}
                    onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                    rows={2}
                    className="w-full bg-navy-light border border-gold/20 text-ivory placeholder-ivory/20 text-xs rounded-xl px-3 py-2 outline-none focus:border-gold/50 transition-colors resize-none"
                    placeholder="Descripción opcional..."
                  />
                </div>
              </div>
            </div>

            {/* Error */}
            {formError && (
              <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl px-3 py-2">{formError}</p>
            )}

            {/* Actions */}
            <div className="flex items-center justify-between gap-2.5 pt-3.5 border-t border-ivory/10">
              <div>
                {editTarget && (
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(editTarget)}
                    className="px-3.5 py-2.5 text-sm font-semibold text-red-400 hover:text-red-300 bg-red-500/10 hover:bg-red-500/20 border border-red-500/25 rounded-xl transition-colors inline-flex items-center gap-1.5"
                  >
                    <Trash2 className="w-4 h-4" /> Eliminar
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2.5">
                <button
                  onClick={() => setModalOpen(false)}
                  className="px-5 py-2.5 text-sm font-medium text-ivory/70 hover:text-ivory bg-white/5 hover:bg-white/10 border border-ivory/15 rounded-xl transition-colors"
                >
                  Cancelar
                </button>
                <button
                  onClick={handleSave}
                  disabled={saving}
                  className={`flex items-center justify-center gap-2 px-6 py-2.5 text-sm font-bold disabled:opacity-50 disabled:cursor-not-allowed rounded-xl transition-colors ${ACTION_BTN.primary}`}
                >
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                  {saving ? 'Guardando...' : editTarget ? 'Guardar cambios' : 'Crear producto'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Confirmación de eliminación de producto (#02) ─────────────── */}
      {/* ── Modal Gestión de Categorías integrado en Inventario (#04) ── */}
      {catModalOpen && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="bg-navy-light border border-gold/25 rounded-2xl shadow-2xl w-full max-w-md max-h-[85vh] flex flex-col overflow-hidden animate-scale-in">
            <div className="px-5 py-4 border-b border-gold/10 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Tag className="w-4 h-4 text-gold" />
                <h3 className="text-sm font-bold text-ivory">Categorías de Inventario</h3>
              </div>
              <button type="button" onClick={() => setCatModalOpen(false)} className="p-1 text-ivory/40 hover:text-ivory">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateCategory} className="p-4 border-b border-gold/10 flex gap-2">
              <input
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                placeholder="Ej: Bebidas, Limpieza, Accesorios..."
                className="flex-1 bg-navy border border-gold/20 focus:border-gold/50 rounded-xl px-3 py-2 text-sm text-ivory placeholder-ivory/30 outline-none"
              />
              <button
                type="submit"
                disabled={catSaving || !newCatName.trim()}
                className="px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-bold disabled:opacity-40 inline-flex items-center gap-1"
              >
                {catSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                Crear
              </button>
            </form>

            <div className="flex-1 overflow-y-auto p-4 space-y-2">
              {categories.length === 0 ? (
                <p className="text-xs text-ivory/45 text-center py-6">
                  Todavía no hay categorías. Creá la primera arriba para organizar tus productos.
                </p>
              ) : (
                categories.map((c) => (
                  <div key={c.id} className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-navy border border-ivory/10">
                    {editCatId === c.id ? (
                      <div className="flex-1 flex items-center gap-1.5">
                        <input
                          value={editCatName}
                          onChange={(e) => setEditCatName(e.target.value)}
                          onKeyDown={(e) => { if (e.key === 'Enter') handleRenameCategory(c.id); }}
                          className="flex-1 bg-white/5 border border-gold/30 rounded-lg px-2 py-1 text-xs text-ivory outline-none"
                          autoFocus
                        />
                        <button type="button" onClick={() => handleRenameCategory(c.id)} className="p-1 text-emerald-400 hover:bg-emerald-500/15 rounded-lg">
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button type="button" onClick={() => setEditCatId(null)} className="p-1 text-ivory/40 hover:text-ivory rounded-lg">
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-ivory truncate">{c.name}</p>
                          {c._count && (
                            <p className="text-[11px] text-ivory/40">{c._count.products} producto(s)</p>
                          )}
                        </div>
                        <div className="flex items-center gap-1 flex-shrink-0">
                          <button
                            type="button"
                            onClick={() => { setEditCatId(c.id); setEditCatName(c.name); }}
                            className="p-1.5 text-ivory/45 hover:text-gold hover:bg-white/5 rounded-lg"
                            title="Renombrar"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteCategory(c)}
                            className="p-1.5 text-ivory/45 hover:text-red-400 hover:bg-red-500/10 rounded-lg"
                            title="Eliminar"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="bg-navy-light border border-red-500/30 rounded-2xl shadow-2xl w-full max-w-sm p-6 space-y-4 animate-scale-in">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-500/15 border border-red-500/30 flex items-center justify-center text-red-400">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-ivory">Eliminar producto</h3>
                <p className="text-xs text-ivory/50">Esta acción se puede deshacer con Ctrl+Z</p>
              </div>
            </div>
            <p className="text-sm text-ivory/75">
              ¿Seguro que querés eliminar <strong className="text-ivory">{deleteTarget.name}</strong> del inventario?
            </p>
            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="flex-1 py-2.5 text-sm text-ivory/60 hover:text-ivory bg-white/5 border border-white/10 rounded-xl"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => handleDeleteProduct(deleteTarget)}
                className="flex-1 py-2.5 text-sm font-bold text-white bg-red-600 hover:bg-red-500 disabled:opacity-50 rounded-xl inline-flex items-center justify-center gap-1.5"
              >
                {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                Eliminar
              </button>
            </div>
          </div>
        </div>
      )}
      {importModalOpen && (
        <SmartExcelImportModal
          mode="INVENTORY"
          allowZeroPrice={isGastroSuppliesOnly}
          multiCurrencyEnabled={Boolean(tenant?.multiCurrencyEnabled)}
          onClose={() => setImportModalOpen(false)}
          onImported={() => load(1, search, catFilter, supplyTab)}
        />
      )}
      {cropSrc && (
        <ImageCropModal
          imageSrc={cropSrc}
          aspectRatio={4 / 3}
          outputWidth={800}
          outputHeight={600}
          title="Recortar foto del producto"
          recommendedLabel="800 × 600 px (4:3)"
          onCancel={() => setCropSrc(null)}
          onConfirm={(croppedDataUrl) => {
            setForm((f) => ({ ...f, imageUrl: croppedDataUrl }));
            setCropSrc(null);
            toast.success('Foto recortada y lista');
          }}
        />
      )}

    </div>
  );
}
