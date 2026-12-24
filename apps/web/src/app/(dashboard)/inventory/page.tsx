'use client';

import { Package, Search, Plus, AlertTriangle, Loader2, X, RefreshCw, Download, Upload, Percent, ChevronLeft, ChevronRight, ChevronDown, Pencil, Trash2, ShoppingBag, Wrench, Tag, Check, Crop, Layers, Link2 } from 'lucide-react';
import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import dynamic from 'next/dynamic';
import { toast } from 'sonner';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import BarcodeLabelsModal from '@/components/inventory/BarcodeLabelsModal';
import ShrinkageModal from '@/components/inventory/ShrinkageModal';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { resolveDomainLabels } from '@/lib/business-profiles';
import { useUndoRedo } from '@/context/UndoRedoContext';
import { CustomSelect } from '@/components/ui/CustomSelect';
import MediaThumbnail from '@/components/ui/MediaThumbnail';

const ImageCropModal = dynamic(() => import('@/components/ui/ImageCropModal'), { ssr: false });
const BulkPriceModal = dynamic(() => import('@/components/products/BulkPriceModal'), { ssr: false });
const SmartExcelImportModal = dynamic(() => import('@/components/products/SmartExcelImportModal'), { ssr: false });
const PriceListsModal = dynamic(() => import('@/components/inventory/PriceListsModal'), { ssr: false });
const ProductFormModal = dynamic(() => import('@/components/inventory/ProductFormModal'), { ssr: false });
import type { PriceListItem } from '@/components/inventory/PriceListsModal';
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
interface SupplierOption { id: string; name: string; }
interface VariantDraft {
  id?: string;
  name: string;
  attributes?: Record<string, string> | null;
  sku: string;
  barcode: string;
  price: string;
  stock: string;
}
interface Product {
  id: string; name: string; sku: string | null; barcode?: string | null; description: string | null; imageUrl?: string | null;
  price: string; costPrice?: string | null; stock: number; minStock?: number; defaultSupplierId?: string | null; ivaRate?: string | null;
  hasVariants?: boolean;
  variants?: Array<{ id: string; name: string; attributes?: Record<string, string> | null; sku?: string | null; barcode?: string | null; price?: string | null; stock: number; minStock?: number }>;
  priceEntries?: Array<{ priceListId: string; price: string }>;
  isActive: boolean; isService?: boolean; isInternalSupply?: boolean; showInMenu?: boolean; durationMin?: number | null;
  extraCategoryIds?: string[]; menuTags?: string[]; isPromo?: boolean;
  sellByWeight?: boolean; unit?: string; scalePlu?: string | null;
  priceDisplayQty?: string | number | null; priceDisplayUnit?: string | null;
  currency?: 'ARS' | 'USD' | 'EUR' | string; foreignPrice?: string | number | null;
  category: Category | null;
}

const EMPTY_FORM = {
  name: '', sku: '', barcode: '', description: '', imageUrl: '', price: '', costPrice: '', stock: '0', minStock: '0', defaultSupplierId: '', ivaRate: 'IVA_21',
  categoryId: '', extraCategoryIds: [] as string[], menuTags: [] as string[], isPromo: false,
  isService: false, isInternalSupply: false, showInMenu: false, durationMin: '',
  hasVariants: false, variants: [] as VariantDraft[], priceOverrides: {} as Record<string, string>,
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
  const [priceListsModalOpen, setPriceListsModalOpen] = useState(false);
  const [labelsModalOpen, setLabelsModalOpen] = useState(false);
  const [shrinkageModalOpen, setShrinkageModalOpen] = useState(false);
  const [ioMenuOpen, setIoMenuOpen] = useState(false);
  const ioMenuRef = useRef<HTMLDivElement>(null);
  const catScrollRef = useRef<HTMLDivElement>(null);
  const [catCanScrollLeft, setCatCanScrollLeft] = useState(false);
  const [catCanScrollRight, setCatCanScrollRight] = useState(false);

  const updateCatScrollArrows = useCallback(() => {
    const el = catScrollRef.current;
    if (!el) return;
    setCatCanScrollLeft(el.scrollLeft > 4);
    setCatCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    if (!ioMenuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (ioMenuRef.current && !ioMenuRef.current.contains(e.target as Node)) setIoMenuOpen(false);
    };
    const onEsc = (e: KeyboardEvent) => { if (e.key === 'Escape') setIoMenuOpen(false); };
    document.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onEsc);
    };
  }, [ioMenuOpen]);

  useEffect(() => {
    updateCatScrollArrows();
    const el = catScrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(updateCatScrollArrows);
    ro.observe(el);
    return () => ro.disconnect();
  }, [categories.length, updateCatScrollArrows]);

  const scrollCategories = (dir: -1 | 1) => {
    const el = catScrollRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * 240, behavior: 'smooth' });
  };
  const [priceLists, setPriceLists] = useState<PriceListItem[]>([]);
  const [suppliers,  setSuppliers]  = useState<SupplierOption[]>([]);
  const [editTarget, setEditTarget] = useState<Product | null>(null);
  const [form,       setForm]       = useState(EMPTY_FORM);
  const [cropSrc,    setCropSrc]    = useState<string | null>(null);
  const [saving,     setSaving]     = useState(false);

  const loadAuxData = useCallback(async () => {
    try {
      const [plRes, supRes] = await Promise.all([
        api.get<PriceListItem[]>('/price-lists').catch(() => ({ data: [] })),
        isAdmin ? api.get<SupplierOption[]>('/suppliers').catch(() => ({ data: [] })) : Promise.resolve({ data: [] }),
      ]);
      if (Array.isArray(plRes.data)) setPriceLists(plRes.data);
      if (Array.isArray(supRes.data)) setSuppliers(supRes.data);
    } catch { /* silent */ }
  }, [isAdmin]);

  useEffect(() => { loadAuxData(); }, [loadAuxData]);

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
    if (!(await confirmDialog({ title: 'Eliminar categoría', message: `¿Eliminar la categoría "${c.name}"?`, confirmLabel: 'Eliminar' }))) return;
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
    const overrides: Record<string, string> = {};
    (p.priceEntries ?? []).forEach((pe) => { overrides[pe.priceListId] = String(parseFloat(pe.price)); });
    setForm({
      name: p.name, sku: p.sku ?? '', barcode: p.barcode ?? '', description: p.description ?? '', imageUrl: p.imageUrl ?? '',
      price:
        p.currency && p.currency !== 'ARS' && p.foreignPrice !== null && p.foreignPrice !== undefined
          ? String(Number(p.foreignPrice))
          : String(parseFloat(p.price)),
      costPrice: p.costPrice ? String(parseFloat(p.costPrice)) : '', stock: String(p.stock), minStock: String(p.minStock ?? 0), defaultSupplierId: p.defaultSupplierId ?? '', ivaRate: p.ivaRate || 'IVA_21', categoryId: p.category?.id ?? '',
      extraCategoryIds: p.extraCategoryIds ?? [],
      menuTags: p.menuTags ?? [],
      isPromo: Boolean(p.isPromo),
      isService: Boolean(p.isService), isInternalSupply: Boolean(p.isInternalSupply),
      showInMenu: Boolean(p.showInMenu),
      durationMin: p.durationMin ? String(p.durationMin) : '',
      hasVariants: Boolean(p.hasVariants && (p.variants?.length ?? 0) > 0),
      variants: (p.variants ?? []).map((v) => ({
        id: v.id,
        name: v.name,
        attributes: v.attributes ?? null,
        sku: v.sku ?? '',
        barcode: v.barcode ?? '',
        price: v.price ? String(parseFloat(v.price)) : '',
        stock: String(v.stock ?? 0),
      })),
      priceOverrides: overrides,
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
      const cleanVariants = !form.isService && form.hasVariants
        ? form.variants
            .filter((v) => v.name.trim())
            .map((v) => ({
              ...(v.id ? { id: v.id } : {}),
              name: v.name.trim(),
              attributes: v.attributes ?? null,
              sku: v.sku.trim() || null,
              barcode: v.barcode.trim() || null,
              price: v.price.trim() !== '' && Number.isFinite(Number(v.price)) ? Number(v.price) : null,
              stock: Math.max(0, parseInt(v.stock) || 0),
            }))
        : [];
      const cleanOverrides = Object.entries(form.priceOverrides)
        .filter(([, val]) => val.trim() !== '' && Number.isFinite(Number(val)) && Number(val) >= 0)
        .map(([priceListId, val]) => ({ priceListId, price: Number(val) }));

      const payload = {
        name:             form.name.trim(),
        sku:              form.sku.trim() || undefined,
        barcode:          form.barcode.trim() || null,
        ivaRate:          (form.ivaRate || 'IVA_21') as 'IVA_21' | 'IVA_105' | 'IVA_27' | 'IVA_0',
        description:      form.description.trim() || undefined,
        imageUrl:         form.imageUrl.trim() || null,
        price:            form.price ? parseFloat(form.price) : 0,
        currency:         tenant?.multiCurrencyEnabled ? form.currency : 'ARS',
        foreignPrice:     tenant?.multiCurrencyEnabled && form.currency !== 'ARS' && form.price ? parseFloat(form.price) : null,
        ...(form.costPrice !== '' ? { costPrice: parseFloat(form.costPrice) } : {}),
        stock:            form.isService ? 0 : (cleanVariants.length > 0 ? cleanVariants.reduce((a, v) => a + v.stock, 0) : (parseInt(form.stock) || 0)),
        minStock:         form.isService ? 0 : Math.max(0, parseInt(form.minStock) || 0),
        defaultSupplierId: form.isService ? null : (form.defaultSupplierId || null),
        hasVariants:      !form.isService && form.hasVariants && cleanVariants.length > 0,
        variants:         cleanVariants,
        priceOverrides:   cleanOverrides,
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
          <button
            type="button"
            onClick={() => load(page, search, catFilter)}
            title="Actualizar inventario"
            aria-label="Actualizar inventario"
            className="p-2 text-ivory/40 hover:text-ivory hover:bg-white/5 border border-transparent hover:border-ivory/10 rounded-xl transition-colors"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
          {isAdmin && (
            <>
              {/* Botón unificado Importar / Exportar */}
              <div ref={ioMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setIoMenuOpen((v) => !v)}
                  className={`flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl border transition-colors ${
                    ioMenuOpen
                      ? 'bg-gold/15 border-gold/40 text-gold'
                      : 'text-ivory/75 hover:text-ivory bg-white/5 hover:bg-white/10 border-ivory/15'
                  }`}
                >
                  <Upload className="w-3.5 h-3.5 text-gold" />
                  Importar / Exportar
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform ${ioMenuOpen ? 'rotate-180' : ''}`} />
                </button>
                {ioMenuOpen && (
                  <div className="absolute right-0 mt-1.5 w-56 rounded-xl bg-navy-light border border-ivory/15 shadow-2xl p-1.5 z-40">
                    <button
                      type="button"
                      onClick={() => {
                        setIoMenuOpen(false);
                        setImportModalOpen(true);
                      }}
                      className="w-full flex items-start gap-2.5 px-3 py-2 rounded-lg text-left hover:bg-white/10 transition-colors"
                    >
                      <Upload className="w-4 h-4 text-gold shrink-0 mt-0.5" />
                      <div>
                        <p className="text-xs font-bold text-ivory">Importar Excel / CSV</p>
                        <p className="text-[10px] text-ivory/45">Cargar o actualizar productos en lote</p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIoMenuOpen(false);
                        handleExport();
                      }}
                      className="w-full flex items-start gap-2.5 px-3 py-2 rounded-lg text-left hover:bg-white/10 transition-colors"
                    >
                      <Download className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                      <div>
                        <p className="text-xs font-bold text-ivory">Exportar CSV</p>
                        <p className="text-[10px] text-ivory/45">Descargar el inventario actual</p>
                      </div>
                    </button>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => setLabelsModalOpen(true)}
                className="flex items-center gap-1.5 text-xs font-semibold text-ivory/75 hover:text-gold bg-white/5 hover:bg-gold/10 border border-ivory/15 px-3 py-2 rounded-xl transition-colors"
              >
                <Tag className="w-3.5 h-3.5 text-gold" /> Etiquetas
              </button>
              <button
                type="button"
                onClick={() => setShrinkageModalOpen(true)}
                className="flex items-center gap-1.5 text-xs font-semibold text-amber-300/90 hover:text-amber-200 bg-amber-500/10 hover:bg-amber-500/15 border border-amber-500/25 px-3 py-2 rounded-xl transition-colors"
              >
                <AlertTriangle className="w-3.5 h-3.5" /> Mermas
              </button>
              <button
                type="button"
                onClick={() => { reloadCategories(); setCatModalOpen(true); }}
                className="flex items-center gap-1.5 text-xs font-semibold text-ivory/75 hover:text-gold bg-white/5 hover:bg-gold/10 border border-ivory/15 px-3 py-2 rounded-xl transition-colors"
              >
                <Tag className="w-3.5 h-3.5 text-gold" /> Categorías ({categories.length})
              </button>
              <button
                type="button"
                onClick={openCreate}
                className={`flex items-center gap-2 text-xs sm:text-sm font-bold px-4 py-2 rounded-xl transition-colors ${ACTION_BTN.primary}`}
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
      <div className="space-y-2.5">
        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ivory/35 pointer-events-none" />
            <input
              value={search}
              onChange={(e) => handleSearch(e.target.value)}
              placeholder="Buscar por nombre o SKU..."
              className="w-full bg-navy-light border border-ivory/15 text-ivory placeholder-ivory/30 text-sm rounded-xl pl-10 pr-4 py-2.5 outline-none focus:border-gold/50 transition-colors"
            />
          </div>
          {isAdmin && (
            <button
              type="button"
              onClick={() => setBulkOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-navy-light hover:bg-white/10 border border-ivory/15 hover:border-gold/40 text-xs font-semibold text-ivory/80 hover:text-gold transition-colors shrink-0"
              title="Subir o bajar precios por porcentaje (inflación)"
            >
              <Percent className="w-3.5 h-3.5 text-gold" />
              Ajustar precios (%)
            </button>
          )}
        </div>

        {/* Tira de categorías con flechitas de desplazamiento */}
        <div className="relative flex items-center gap-1.5">
          {catCanScrollLeft && (
            <button
              type="button"
              onClick={() => scrollCategories(-1)}
              aria-label="Ver categorías anteriores"
              className="shrink-0 w-7 h-7 rounded-lg bg-navy-light hover:bg-white/10 border border-ivory/15 text-ivory/75 hover:text-gold flex items-center justify-center transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          )}
          <div
            ref={catScrollRef}
            onScroll={updateCatScrollArrows}
            className="flex-1 flex items-center gap-1.5 overflow-x-auto no-scrollbar scroll-smooth py-0.5"
          >
            <button
              type="button"
              onClick={() => handleCat('')}
              className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all ${
                catFilter === ''
                  ? 'bg-gold/15 border-gold/40 text-gold'
                  : 'bg-navy-light border-ivory/10 text-ivory/50 hover:text-ivory/85'
              }`}
            >
              Todos
            </button>
            {categories.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => handleCat(c.id)}
                className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all whitespace-nowrap ${
                  catFilter === c.id
                    ? 'bg-gold/15 border-gold/40 text-gold'
                    : 'bg-navy-light border-ivory/10 text-ivory/50 hover:text-ivory/85'
                }`}
              >
                {c.name}
              </button>
            ))}
          </div>
          {catCanScrollRight && (
            <button
              type="button"
              onClick={() => scrollCategories(1)}
              aria-label="Ver más categorías"
              className="shrink-0 w-7 h-7 rounded-lg bg-navy-light hover:bg-white/10 border border-ivory/15 text-ivory/75 hover:text-gold flex items-center justify-center transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          )}
        </div>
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

      {/* ── Modal create/edit (minimalista en pestañas) ──────────────── */}
      {modalOpen && (
        <ProductFormModal
          editMode={Boolean(editTarget)}
          singularLabel={domainLabels.inventorySingular}
          isGastroSuppliesOnly={isGastroSuppliesOnly}
          isAdmin={isAdmin}
          tenant={tenant}
          form={form}
          setForm={setForm}
          categories={categories}
          suppliers={suppliers}
          priceLists={priceLists}
          availableTags={availableTags}
          newTagInput={newTagInput}
          setNewTagInput={setNewTagInput}
          savingTags={savingTags}
          onAddCustomTag={handleAddCustomTag}
          onRemoveCustomTag={handleRemoveCustomTag}
          onPhotoUpload={handleProductPhotoUpload}
          onOpenCrop={(src) => setCropSrc(src)}
          onOpenCategories={() => { reloadCategories(); setCatModalOpen(true); }}
          onOpenPriceLists={() => setPriceListsModalOpen(true)}
          onDelete={editTarget ? () => setDeleteTarget(editTarget) : undefined}
          onSave={handleSave}
          onClose={() => setModalOpen(false)}
          saving={saving}
          formError={formError}
        />
      )}

      {priceListsModalOpen && (
        <PriceListsModal
          onClose={() => setPriceListsModalOpen(false)}
          onChanged={(next) => setPriceLists(next)}
        />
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
      {labelsModalOpen && (
        <BarcodeLabelsModal
          open={labelsModalOpen}
          products={products}
          tenantName={tenant?.name}
          onClose={() => setLabelsModalOpen(false)}
        />
      )}
      {shrinkageModalOpen && (
        <ShrinkageModal
          open={shrinkageModalOpen}
          products={products}
          onClose={() => setShrinkageModalOpen(false)}
          onSaved={() => load(page, search, catFilter, supplyTab)}
        />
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
