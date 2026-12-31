'use client';

import { Package, Search, Plus, AlertTriangle, Loader2, X, RefreshCw, Download, Upload, Percent, ChevronLeft, ChevronRight, ChevronDown, Pencil, Trash2, ShoppingBag, Wrench, Tag, Check, Crop, Layers, Link2, Scale, FileSpreadsheet, SlidersHorizontal, Eye, ArrowLeft, Building2, Lock } from 'lucide-react';
import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import dynamic from 'next/dynamic';
import { toast } from 'sonner';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import BarcodeLabelsModal from '@/components/inventory/BarcodeLabelsModal';
import ShrinkageModal from '@/components/inventory/ShrinkageModal';
import api, { invalidateApiCache } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { resolveDomainLabels } from '@/lib/business-profiles';
import { useUndoRedo } from '@/context/UndoRedoContext';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { MarqueeInput } from '@/components/ui/MarqueeText';
import MediaThumbnail from '@/components/ui/MediaThumbnail';
import { compressImageFile } from '@/lib/image-compress';

const ImageCropModal = dynamic(() => import('@/components/ui/ImageCropModal'), { ssr: false });
const BulkPriceModal = dynamic(() => import('@/components/products/BulkPriceModal'), { ssr: false });
const SmartExcelImportModal = dynamic(() => import('@/components/products/SmartExcelImportModal'), { ssr: false });
const PriceListsModal = dynamic(() => import('@/components/inventory/PriceListsModal'), { ssr: false });
const QuickProformaModal = dynamic(() => import('@/components/billing/QuickProformaModal'), { ssr: false });
const ProductFormModal = dynamic(() => import('@/components/inventory/ProductFormModal'), { ssr: false });
const PriceListsSheetView = dynamic(() => import('@/components/inventory/PriceListsSheetView'), { ssr: false });
const StockControlView = dynamic(() => import('@/components/inventory/StockControlView'), { ssr: false });
const ExportPriceListsModal = dynamic(() => import('@/components/inventory/ExportPriceListsModal'), { ssr: false });
import type { PriceListItem } from '@/components/inventory/PriceListsModal';
import { getTenantProductTags, isProtectedSystemTag, EMPTY_TAGS_SENTINEL } from '@/lib/product-tags';
import { TagIcon } from '@/components/ui/ProductTagBadge';
import { getCategoryBadgeClasses, ACTION_BTN } from '@/lib/color-system';
import {
  computeDisplayPrice,
  formatStockWithUnit,
  getCompatibleDisplayUnits,
  getDefaultDisplayUnitForBase,
  type DisplayWeightUnit,
} from '@/lib/weight-display';
import {
  connectLiveScaleWebSerial,
  isWebSerialSupported,
  parseScaleTextInput,
  readScaleWeightWebSerial,
  type DetectedScaleReading,
  type LiveScaleHandle,
} from '@/lib/scale-parser';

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
  priceEntries?: Array<{ priceListId: string; price: string; marginPct?: string | number | null }>;
  isActive: boolean; isService?: boolean; isInternalSupply?: boolean; showInMenu?: boolean; durationMin?: number | null;
  extraCategoryIds?: string[]; menuTags?: string[]; isPromo?: boolean;
  sellByWeight?: boolean; unit?: string; scalePlu?: string | null;
  sellByPieceVariableWeight?: boolean; estimatedPieceWeight?: string | number | null;
  maxWeightMarginGrams?: number | null; storageLocation?: string | null;
  priceDisplayQty?: string | number | null; priceDisplayUnit?: string | null;
  currency?: 'ARS' | 'USD' | 'EUR' | string; foreignPrice?: string | number | null;
  tenantId?: string;
  tenant?: { id: string; name: string; branchCode?: string | null; isHeadquarters?: boolean } | null;
  networkTotalStock?: number;
  networkBreakdown?: Array<{ productId: string; tenantId: string; tenantName: string; stock: number }>;
  activeLots?: Array<{
    id: string;
    lotNumber: string | null;
    expiryDate: string | null;
    remainingQuantity: number;
    effectiveUnitCost: number;
    unit: string;
    purchaseDate: string;
  }>;
  masterProductId?: string | null; priceLockedByHq?: boolean;
  category: Category | null;
}

const EMPTY_FORM = {
  name: '', sku: '', barcode: '', description: '', imageUrl: '', price: '', costPrice: '', stock: '0', minStock: '0', defaultSupplierId: '', ivaRate: 'IVA_21',
  categoryId: '', extraCategoryIds: [] as string[], menuTags: [] as string[], isPromo: false,
  isService: false, isInternalSupply: false, showInMenu: false, durationMin: '',
  hasVariants: false, variants: [] as VariantDraft[], priceOverrides: {} as Record<string, string>, priceOverrideMargins: {} as Record<string, string>,
  sellByWeight: false, unit: 'u', scalePlu: '',
  sellByPieceVariableWeight: false, estimatedPieceWeight: '', maxWeightMarginGrams: '', storageLocation: '',
  initialExpiryDate: '',
  priceDisplayQty: '', priceDisplayUnit: 'g' as DisplayWeightUnit,
  currency: 'ARS' as 'ARS' | 'USD' | 'EUR',
};

const fmt = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);

export default function InventoryPage() {
  const { user, tenant, subscription, patchTenantLocal } = useAuth();
  const { pushAction } = useUndoRedo();
  const isAdmin = user?.role === 'ADMIN' || user?.role === 'FRANCHISE_ADMIN';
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
    const persistedNext = next.length > 0 ? next : [EMPTY_TAGS_SENTINEL];
    const wasSelected = form.menuTags.includes(tagToRemove);
    // Actualización optimista inmediata (0 ms)
    patchTenantLocal({ customProductTags: persistedNext });
    if (wasSelected) {
      setForm((f) => ({ ...f, menuTags: f.menuTags.filter((t) => t !== tagToRemove) }));
    }
    try {
      await api.patch('/auth/tenant', { customProductTags: persistedNext });
    } catch {
      patchTenantLocal({ customProductTags: prevTags });
      if (wasSelected) {
        setForm((f) => ({ ...f, menuTags: f.menuTags.includes(tagToRemove) ? f.menuTags : [...f.menuTags, tagToRemove] }));
      }
      toast.error('No se pudo quitar la etiqueta');
    }
  };

  const isGastroHybrid =
    tenant?.businessProfile === 'GASTRONOMY' &&
    (tenant?.posCatalogSource === 'BOTH' ||
      (Boolean(subscription?.hasEcommerce) && !(tenant?.disabledModules ?? []).includes('hasEcommerce')));
  const isGastroSuppliesOnly = tenant?.businessProfile === 'GASTRONOMY' && !isGastroHybrid;
  const franchiseEnabled = Boolean(tenant?.franchiseId) && !(tenant?.disabledModules ?? []).includes('mod:franquicias');
  const internalSuppliesEnabled = isGastroSuppliesOnly || !(tenant?.disabledModules ?? []).includes('mod:internal_supplies');
  const scaleEnabled = Boolean(tenant?.weighingScaleEnabled);
  const [invConfigOpen, setInvConfigOpen] = useState(false);
  const [savingInvConfig, setSavingInvConfig] = useState(false);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [products,   setProducts]   = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [isLoading,  setIsLoading]  = useState(true);
  const [search,     setSearch]     = useState('');
  const [catFilter,  setCatFilter]  = useState('');
  const [supplierFilter, setSupplierFilter] = useState('');
  const [locationFilter, setLocationFilter] = useState('');
  const [inventorySection, setInventorySection] = useState<'products' | 'price-lists'>('products');
  const [focusPriceListProductId, setFocusPriceListProductId] = useState<string | undefined>(undefined);
  const [pendingEditProductId, setPendingEditProductId] = useState<string | null>(null);
  const [focusProductField, setFocusProductField] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (typeof window === 'undefined' || !isAdmin || isGastroSuppliesOnly) return;
    let targetTab: string | null = null;
    let focusProd: string | null = null;
    let editProd: string | null = null;
    let focusFld: string | null = null;
    const sp = new URLSearchParams(window.location.search);
    targetTab = sp.get('tab');
    focusProd = sp.get('focusProduct');
    editProd = sp.get('editProduct');
    focusFld = sp.get('focusField');
    try {
      const rawIntent = sessionStorage.getItem('sm_inventory_nav_intent');
      if (rawIntent) {
        const parsed = JSON.parse(rawIntent) as {
          tab?: string;
          focusProduct?: string;
          editProduct?: string;
          focusField?: string;
          at?: number;
        };
        if (parsed.at && Date.now() - parsed.at < 30_000) {
          if (!targetTab && parsed.tab) targetTab = parsed.tab;
          if (!focusProd && parsed.focusProduct) focusProd = parsed.focusProduct;
          if (!editProd && parsed.editProduct) editProd = parsed.editProduct;
          if (!focusFld && parsed.focusField) focusFld = parsed.focusField;
        }
        sessionStorage.removeItem('sm_inventory_nav_intent');
      }
    } catch {
      /* ignore */
    }
    if (editProd) {
      setInventorySection('products');
      setPendingEditProductId(editProd);
      setFocusProductField(focusFld || undefined);
    } else if (targetTab === 'price-lists' || focusProd) {
      setInventorySection('price-lists');
      if (focusProd) setFocusPriceListProductId(focusProd);
    }
  }, [isAdmin, isGastroSuppliesOnly]);

  // Abrir automáticamente el modal de edición cuando viene desde "Cargá el peso aprox. por pieza"
  useEffect(() => {
    if (!pendingEditProductId || isLoading) return;
    const inPage = products.find((p) => p.id === pendingEditProductId);
    if (inPage) {
      setPendingEditProductId(null);
      openEdit(inPage);
      return;
    }
    const targetId = pendingEditProductId;
    setPendingEditProductId(null);
    api.get<Product>(`/products/${targetId}`, { headers: { 'x-no-cache': '1' } })
      .then(({ data }) => {
        if (data?.id) openEdit(data);
      })
      .catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingEditProductId, isLoading, products]);
  const [stockControlOpen, setStockControlOpen] = useState(false);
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
  const [proformaModalOpen, setProformaModalOpen] = useState(false);
  const [shrinkageModalOpen, setShrinkageModalOpen] = useState(false);
  const [exportListsOpen, setExportListsOpen] = useState(false);
  const [costExportModalOpen, setCostExportModalOpen] = useState(false);
  const [ioMenuOpen, setIoMenuOpen] = useState(false);
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false);
  const ioMenuRef = useRef<HTMLDivElement>(null);
  const toolsMenuRef = useRef<HTMLDivElement>(null);
  const catScrollRef = useRef<HTMLDivElement>(null);
  const [catCanScrollLeft, setCatCanScrollLeft] = useState(false);
  const [catCanScrollRight, setCatCanScrollRight] = useState(false);
  const storeScrollRef = useRef<HTMLDivElement>(null);
  const [storeCanScrollLeft, setStoreCanScrollLeft] = useState(false);
  const [storeCanScrollRight, setStoreCanScrollRight] = useState(false);

  const updateCatScrollArrows = useCallback(() => {
    const el = catScrollRef.current;
    if (!el) return;
    setCatCanScrollLeft(el.scrollLeft > 4);
    setCatCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  const updateStoreScrollArrows = useCallback(() => {
    const el = storeScrollRef.current;
    if (!el) return;
    setStoreCanScrollLeft(el.scrollLeft > 4);
    setStoreCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    if (!ioMenuOpen && !toolsMenuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (ioMenuRef.current && !ioMenuRef.current.contains(e.target as Node)) setIoMenuOpen(false);
      if (toolsMenuRef.current && !toolsMenuRef.current.contains(e.target as Node)) setToolsMenuOpen(false);
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setIoMenuOpen(false); setToolsMenuOpen(false); }
    };
    document.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onEsc);
    };
  }, [ioMenuOpen, toolsMenuOpen]);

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

  useEffect(() => {
    updateStoreScrollArrows();
    const el = storeScrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(updateStoreScrollArrows);
    ro.observe(el);
    return () => ro.disconnect();
  }, [products.length, updateStoreScrollArrows]);

  const scrollStores = (dir: -1 | 1) => {
    const el = storeScrollRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * 220, behavior: 'smooth' });
  };
  const [priceLists, setPriceLists] = useState<PriceListItem[]>([]);
  const [suppliers,  setSuppliers]  = useState<SupplierOption[]>([]);
  const [photoPreview, setPhotoPreview] = useState<{ url: string; name: string } | null>(null);
  const [originFilter, setOriginFilter] = useState<string>('ALL');
  const [lotsModalProduct, setLotsModalProduct] = useState<Product | null>(null);

  // ── Borrador automático de producto nuevo (solo local, no visible en tienda/POS) ──
  const productDraftKey = `sm_product_draft_${tenant?.id ?? 'default'}`;
  const [productDraft, setProductDraft] = useState<{ savedAt: string; form: typeof EMPTY_FORM } | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(productDraftKey);
      if (raw) {
        const parsed = JSON.parse(raw) as { savedAt: string; form: typeof EMPTY_FORM };
        if (parsed?.form) setProductDraft(parsed);
      }
    } catch { /* noop */ }
  }, [productDraftKey]);

  const clearProductDraft = useCallback(() => {
    setProductDraft(null);
    try { localStorage.removeItem(productDraftKey); } catch { /* noop */ }
  }, [productDraftKey]);

  useEffect(() => {
    if (!photoPreview) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPhotoPreview(null);
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [photoPreview]);
  const [editTarget, setEditTarget] = useState<Product | null>(null);
  const [form,       setForm]       = useState(EMPTY_FORM);
  const [cropSrc,    setCropSrc]    = useState<string | null>(null);
  const [saving,     setSaving]     = useState(false);

  const closeProductModalWithAutoDraft = useCallback(() => {
    if (!editTarget) {
      const hasAnyData = Boolean(
        form.name.trim() ||
        form.sku.trim() ||
        form.barcode.trim() ||
        form.imageUrl.trim() ||
        form.price.trim() ||
        form.costPrice.trim() ||
        form.description.trim(),
      );
      if (hasAnyData) {
        const draft = { savedAt: new Date().toISOString(), form };
        setProductDraft(draft);
        try { localStorage.setItem(productDraftKey, JSON.stringify(draft)); } catch { /* noop */ }
        toast.info('Producto guardado como borrador (no visible en tienda ni POS hasta completarlo)');
      }
    }
    setModalOpen(false);
    setScaleNotice(null);
    setAutoFocusName(false);
  }, [editTarget, form, productDraftKey]);

  const resumeProductDraft = () => {
    if (!productDraft) return;
    setEditTarget(null);
    setForm({ ...EMPTY_FORM, ...productDraft.form });
    setFormError(null);
    setScaleNotice(null);
    setAutoFocusName(true);
    setModalOpen(true);
  };

  // ── Soporte a full para balanzas (Web Serial + USB HID / EAN-13) ──────
  const containerRef = useRef<HTMLDivElement>(null);
  const [scaleConnected, setScaleConnected] = useState(false);
  const [scaleLiveKg, setScaleLiveKg] = useState<number | null>(null);
  const [scaleNotice, setScaleNotice] = useState<string | null>(null);
  const [autoFocusName, setAutoFocusName] = useState(false);
  const [readingScale, setReadingScale] = useState(false);
  const [exportingCosts, setExportingCosts] = useState(false);
  const liveScaleRef = useRef<LiveScaleHandle | null>(null);
  const modalOpenRef = useRef(modalOpen);
  modalOpenRef.current = modalOpen;
  const categoriesRef = useRef(categories);
  categoriesRef.current = categories;
  const scaleLiveKgRef = useRef(scaleLiveKg);
  scaleLiveKgRef.current = scaleLiveKg;

  const handleScaleDetected = useCallback((reading: DetectedScaleReading) => {
    if (!isAdmin || !scaleEnabled) return;
    const weightVal = reading.weight;
    if (!Number.isFinite(weightVal) || weightVal <= 0) return;

    const unit = reading.unit || 'kg';
    const weightStr = String(weightVal);
    const formattedWeight = weightVal.toLocaleString('es-AR', { maximumFractionDigits: 3 });

    if (!modalOpenRef.current) {
      // Sin modal abierto: crea automáticamente un producto nuevo con el peso pre-cargado
      setEditTarget(null);
      setForm({
        ...EMPTY_FORM,
        categoryId: categoriesRef.current[0]?.id ?? '',
        isService: false,
        isInternalSupply: isGastroSuppliesOnly,
        showInMenu: false,
        unit,
        sellByWeight: true,
        stock: weightStr,
        scalePlu: reading.plu ?? '',
        priceDisplayUnit: getDefaultDisplayUnitForBase(unit),
      });
      setFormError(null);
      setScaleNotice(`Peso detectado de balanza: ${formattedWeight} ${unit} — completá nombre y precio`);
      setAutoFocusName(true);
      setModalOpen(true);
      toast.success(`Balanza detectada (${formattedWeight} ${unit}) · Nuevo producto listo para completar`);
    } else {
      // Modal ya abierto: actualiza el campo de stock/peso automáticamente
      setForm((f) => {
        const nextUnit = f.unit === 'u' ? unit : f.unit;
        return {
          ...f,
          unit: nextUnit,
          sellByWeight: true,
          stock: weightStr,
          scalePlu: reading.plu || f.scalePlu,
        };
      });
      setScaleNotice(`Peso actualizado desde balanza: ${formattedWeight} ${unit}`);
      toast.success(`Peso cargado desde balanza: ${formattedWeight} ${unit}`);
    }
  }, [isAdmin, isGastroSuppliesOnly]);

  // Listener global de balanza USB HID / Keyboard Wedge / lector de etiquetas EAN-13 (solo cuando está habilitada y Inventario está visible)
  useEffect(() => {
    if (!isAdmin || !scaleEnabled) return;
    let buffer = '';
    let lastKeyAt = 0;
    let flushTimer: ReturnType<typeof setTimeout> | null = null;

    const tryFlush = () => {
      const raw = buffer.trim();
      buffer = '';
      if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
      if (raw.length < 4) return;
      const reading = parseScaleTextInput(raw);
      if (reading && reading.weight > 0) {
        handleScaleDetected(reading);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      // Ignorar si la vista Keep-Alive de Inventario está oculta en segundo plano
      if (!containerRef.current || containerRef.current.offsetParent === null) return;
      if (e.ctrlKey || e.altKey || e.metaKey) return;

      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      const isTypingField = tag === 'input' || tag === 'textarea' || tag === 'select' || Boolean(target?.isContentEditable);
      if (isTypingField) return;

      const now = Date.now();
      if (now - lastKeyAt > 180) {
        buffer = '';
      }
      lastKeyAt = now;

      if (e.key === 'Enter') {
        if (buffer.length >= 4) {
          e.preventDefault();
          tryFlush();
        }
        return;
      }

      if (e.key.length === 1) {
        buffer += e.key;
        if (flushTimer) clearTimeout(flushTimer);
        flushTimer = setTimeout(() => {
          // Algunas balanzas HID no envían Enter al final
          tryFlush();
        }, 220);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (flushTimer) clearTimeout(flushTimer);
    };
  }, [isAdmin, scaleEnabled, handleScaleDetected]);

  // Desconectar balanza Web Serial al desmontar
  useEffect(() => {
    return () => {
      void liveScaleRef.current?.disconnect();
    };
  }, []);

  const handleToggleScaleConnection = async () => {
    if (scaleConnected && liveScaleRef.current) {
      await liveScaleRef.current.disconnect();
      liveScaleRef.current = null;
      setScaleConnected(false);
      setScaleLiveKg(null);
      toast.info('Balanza desconectada');
      return;
    }
    if (!isWebSerialSupported()) {
      toast.info('Tu navegador no soporta conexión serial directa (usá Chrome o Edge). Si tu balanza emula teclado o imprime etiquetas EAN-13, ya se detecta automáticamente.');
      return;
    }
    try {
      const handle = await connectLiveScaleWebSerial({
        requestNewPort: true,
        onLiveWeight: (kg) => setScaleLiveKg(kg),
        onStableWeight: (kg) => {
          if (!containerRef.current || containerRef.current.offsetParent === null) return;
          handleScaleDetected({
            raw: String(kg),
            source: 'WEB_SERIAL',
            weight: kg,
            unit: 'kg',
          });
        },
        onDisconnect: (reason) => {
          liveScaleRef.current = null;
          setScaleConnected(false);
          setScaleLiveKg(null);
          if (reason) toast.warning(`Balanza desconectada: ${reason}`);
        },
      });
      liveScaleRef.current = handle;
      setScaleConnected(true);
      toast.success('Balanza conectada · Al pesar un producto se abrirá automáticamente el alta con el peso cargado');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'No se pudo conectar la balanza';
      if (!/No port selected|cancel/i.test(msg)) {
        toast.error(msg);
      }
    }
  };

  const handleReadScaleInsideModal = async () => {
    if (scaleConnected && scaleLiveKgRef.current && scaleLiveKgRef.current > 0) {
      handleScaleDetected({
        raw: String(scaleLiveKgRef.current),
        source: 'WEB_SERIAL',
        weight: scaleLiveKgRef.current,
        unit: 'kg',
      });
      return;
    }
    if (!isWebSerialSupported()) {
      toast.info('Conectá una balanza USB en Chrome/Edge, o enviá el peso desde tu balanza modo teclado.');
      return;
    }
    setReadingScale(true);
    try {
      const kg = await readScaleWeightWebSerial();
      handleScaleDetected({
        raw: String(kg),
        source: 'WEB_SERIAL',
        weight: kg,
        unit: 'kg',
      });
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'No se pudo leer el peso de la balanza');
    } finally {
      setReadingScale(false);
    }
  };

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

  const handleProductPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, {
        maxWidth: 1200,
        maxHeight: 900,
        quality: 0.8,
        maxBytes: 2 * 1024 * 1024,
      });
      setCropSrc(compressed);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'No se pudo procesar la imagen');
    }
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
    setForm((f) => ({
      ...f,
      categoryId: f.categoryId === c.id ? (f.extraCategoryIds[0] ?? '') : f.categoryId,
      extraCategoryIds: f.extraCategoryIds.filter((id) => id !== c.id),
    }));
    if (catFilter === c.id) handleCat('');
    try {
      await api.delete(`/categories/${c.id}`);
      invalidateApiCache('/categories');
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

  const load = useCallback(async (p = 1, s = search, cat = catFilter, supply = supplyTab, sup = supplierFilter) => {
    setIsLoading(true);
    try {
      const params = new URLSearchParams({ page: String(p), limit: String(PAGE_SIZE) });
      if (s)   params.set('search',   s);
      if (cat) params.set('category', cat);
      if (sup) params.set('supplierId', sup);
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

  const prevFranchiseKeyRef = useRef<string>(`${tenant?.franchiseId ?? ''}:${franchiseEnabled ? '1' : '0'}`);
  useEffect(() => {
    const nextKey = `${tenant?.franchiseId ?? ''}:${franchiseEnabled ? '1' : '0'}`;
    if (prevFranchiseKeyRef.current !== nextKey) {
      prevFranchiseKeyRef.current = nextKey;
      setOriginFilter('ALL');
      load(1, search, catFilter, supplyTab, supplierFilter);
    }
  }, [tenant?.franchiseId, franchiseEnabled, load, search, catFilter, supplyTab, supplierFilter]);

  const handleSearch = (v: string) => {
    setSearch(v);
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => load(1, v, catFilter, supplyTab, supplierFilter), 350);
  };

  const handleCat = (v: string) => {
    setCatFilter(v);
    load(1, search, v, supplyTab, supplierFilter);
  };

  const handleSupplierFilter = (v: string) => {
    setSupplierFilter(v);
    load(1, search, catFilter, supplyTab, v);
  };

  const handleSupplyTab = (tab: 'ALL' | 'SALE' | 'INTERNAL') => {
    setSupplyTab(tab);
    load(1, search, catFilter, tab, supplierFilter);
  };

  const openCreate = () => {
    setEditTarget(null);
    setScaleNotice(null);
    setAutoFocusName(false);
    let savedDefaults: Partial<typeof EMPTY_FORM> = {};
    try {
      const raw = localStorage.getItem('sm_last_product_defaults_v1');
      if (raw) savedDefaults = JSON.parse(raw) as Partial<typeof EMPTY_FORM>;
    } catch { /* ignore */ }
    setForm({
      ...EMPTY_FORM,
      unit: savedDefaults.unit || 'u',
      sellByWeight: Boolean(savedDefaults.sellByWeight),
      sellByPieceVariableWeight: Boolean(savedDefaults.sellByPieceVariableWeight),
      storageLocation: savedDefaults.storageLocation || '',
      defaultSupplierId: savedDefaults.defaultSupplierId || '',
      categoryId:
        (savedDefaults.categoryId && categories.some((c) => c.id === savedDefaults.categoryId))
          ? savedDefaults.categoryId
          : (categories[0]?.id ?? ''),
      isService: isGastroSuppliesOnly ? false : (savedDefaults.isService ?? domainLabels.serviceCatalogMode),
      isInternalSupply: isGastroSuppliesOnly,
      showInMenu: false,
    });
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (p: Product) => {
    setEditTarget(p);
    setScaleNotice(null);
    setAutoFocusName(false);
    const overrides: Record<string, string> = {};
    const overrideMargins: Record<string, string> = {};
    (p.priceEntries ?? []).forEach((pe) => {
      if (pe.marginPct !== null && pe.marginPct !== undefined && String(pe.marginPct).trim() !== '') {
        overrideMargins[pe.priceListId] = String(Number(pe.marginPct));
      } else if (Number(pe.price) > 0) {
        overrides[pe.priceListId] = String(parseFloat(pe.price));
      }
    });
    setForm({
      name: p.name, sku: p.sku ?? '', barcode: p.barcode ?? '', description: p.description ?? '', imageUrl: p.imageUrl ?? '',
      price:
        p.currency && p.currency !== 'ARS' && p.foreignPrice !== null && p.foreignPrice !== undefined
          ? (Number(p.foreignPrice) > 0 ? String(Number(p.foreignPrice)) : '')
          : (parseFloat(p.price) > 0 ? String(parseFloat(p.price)) : ''),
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
      priceOverrideMargins: overrideMargins,
      sellByWeight: Boolean(p.sellByWeight),
      unit: p.unit || 'u',
      scalePlu: p.scalePlu ?? '',
      sellByPieceVariableWeight: Boolean(p.sellByPieceVariableWeight),
      estimatedPieceWeight: p.estimatedPieceWeight !== null && p.estimatedPieceWeight !== undefined ? String(Number(p.estimatedPieceWeight)) : '',
      maxWeightMarginGrams: p.maxWeightMarginGrams !== null && p.maxWeightMarginGrams !== undefined ? String(p.maxWeightMarginGrams) : '',
      storageLocation: p.storageLocation ?? '',
      initialExpiryDate: '',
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

  // Escáner global de código de barras en Inventario:
  // - Si NO estás en un campo de texto/código de barras y escaneás, te lleva directo al producto (o abre Nuevo producto con el código cargado).
  // - Si estás parado dentro del campo "Código de barras", el lector sobreescribe ese campo normalmente.
  const invScanBufRef = useRef('');
  const invScanLastRef = useRef(0);
  useEffect(() => {
    const onInvScanKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (
        target?.dataset?.barcodeField === 'true' ||
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        target?.isContentEditable
      ) {
        invScanBufRef.current = '';
        return;
      }

      const now = Date.now();
      if (now - invScanLastRef.current > 80) {
        invScanBufRef.current = '';
      }
      invScanLastRef.current = now;

      if (e.key === 'Enter') {
        const scanned = invScanBufRef.current.trim();
        invScanBufRef.current = '';
        if (scanned.length >= 4) {
          e.preventDefault();
          const norm = scanned.toLowerCase();
          const localMatch = products.find(
            (p) =>
              (p.barcode?.trim().toLowerCase() === norm) ||
              (p.sku?.trim().toLowerCase() === norm),
          );
          if (localMatch) {
            if (localMatch.tenantId && tenant?.id && localMatch.tenantId !== tenant.id) {
              toast.info(`"${localMatch.name}" pertenece a ${localMatch.tenant?.name || 'otra tienda'} (solo lectura)`);
              return;
            }
            openEdit(localMatch);
            toast.success(`Producto encontrado: ${localMatch.name}`);
            return;
          }
          // Si no estaba en la página actual, consultar en el servidor
          api
            .get<ProductsResponse | Product[]>('/products', { params: { search: scanned, limit: 10, onlyOwn: 'true' } })
            .then(({ data }) => {
              const rows = Array.isArray(data) ? data : (data?.data ?? []);
              const exact = rows.find(
                (p) =>
                  (p.barcode?.trim().toLowerCase() === norm) ||
                  (p.sku?.trim().toLowerCase() === norm),
              );
              if (exact) {
                openEdit(exact);
                toast.success(`Producto encontrado: ${exact.name}`);
              } else {
                openCreate();
                setForm((prev) => ({ ...prev, barcode: scanned }));
                toast.info(`Código "${scanned}" no encontrado · podés darlo de alta ahora`);
              }
            })
            .catch(() => {
              openCreate();
              setForm((prev) => ({ ...prev, barcode: scanned }));
            });
        }
        return;
      }

      if (e.key.length === 1) {
        invScanBufRef.current += e.key;
      }
    };
    window.addEventListener('keydown', onInvScanKeyDown);
    return () => window.removeEventListener('keydown', onInvScanKeyDown);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [products, tenant?.id]);

  const handleSave = async () => {
    const effectiveInternal = isGastroSuppliesOnly ? true : form.isInternalSupply;
    const isWeighablePiece = Boolean(form.sellByPieceVariableWeight);
    const hasPrice = !isWeighablePiece && form.price.trim() !== '' && Number.isFinite(parseFloat(form.price));
    const hasCost = form.costPrice.trim() !== '' && Number.isFinite(parseFloat(form.costPrice));
    if (!form.name.trim() || (!effectiveInternal && !isWeighablePiece && !hasPrice && !hasCost)) {
      setFormError(effectiveInternal ? 'El nombre es obligatorio.' : 'Nombre y al menos Costo o Precio de venta son obligatorios.');
      return;
    }
    if (isWeighablePiece) {
      const estW = parseFloat(form.estimatedPieceWeight.replace(',', '.'));
      if (!Number.isFinite(estW) || estW <= 0) {
        setFormError('Para productos de tipo "Pieza (se vende por kg)" es obligatorio cargar el Peso aproximado por pieza (kg).');
        return;
      }
    }
    const resolvedPrice = hasPrice ? parseFloat(form.price) : 0;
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
      const allOverrideListIds = new Set([
        ...Object.keys(form.priceOverrides),
        ...Object.keys(form.priceOverrideMargins ?? {}),
      ]);
      const cleanOverrides: Array<{ priceListId: string; price: number; marginPct?: number | null }> = [];
      for (const priceListId of allOverrideListIds) {
        const marginRaw = (form.priceOverrideMargins?.[priceListId] ?? '').trim();
        const priceRaw = (form.priceOverrides[priceListId] ?? '').trim();
        if (marginRaw !== '' && Number.isFinite(Number(marginRaw))) {
          cleanOverrides.push({ priceListId, price: 0, marginPct: Number(marginRaw) });
        } else if (priceRaw !== '' && Number.isFinite(Number(priceRaw)) && Number(priceRaw) >= 0) {
          cleanOverrides.push({ priceListId, price: Number(priceRaw), marginPct: null });
        }
      }

      const unit = (form.unit || 'u') as 'u' | 'pz' | 'kg' | 'g' | 'lt' | 'ml' | 'm' | 'cm';
      const isFractional = unit !== 'u' && unit !== 'pz';
      const parsedStock = isFractional
        ? Math.max(0, Math.round((parseFloat(form.stock) || 0) * 1000) / 1000)
        : Math.max(0, parseInt(form.stock) || 0);
      const parsedMinStock = isFractional
        ? Math.max(0, Math.round((parseFloat(form.minStock) || 0) * 1000) / 1000)
        : Math.max(0, parseInt(form.minStock) || 0);

      const payload = {
        name:             form.name.trim(),
        sku:              form.sku.trim() || undefined,
        barcode:          form.barcode.trim() || null,
        ivaRate:          (form.ivaRate || 'IVA_21') as 'IVA_21' | 'IVA_105' | 'IVA_27' | 'IVA_0',
        description:      form.description.trim() || undefined,
        imageUrl:         form.imageUrl.trim() || null,
        price:            resolvedPrice,
        currency:         tenant?.multiCurrencyEnabled ? form.currency : 'ARS',
        foreignPrice:     tenant?.multiCurrencyEnabled && form.currency !== 'ARS' && resolvedPrice > 0 ? resolvedPrice : null,
        ...(form.costPrice !== '' ? { costPrice: parseFloat(form.costPrice) } : {}),
        stock:            form.isService ? 0 : (cleanVariants.length > 0 ? cleanVariants.reduce((a, v) => a + v.stock, 0) : parsedStock),
        minStock:         form.isService ? 0 : parsedMinStock,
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
        sellByWeight:     isFractional,
        unit,
        scalePlu:         isFractional ? (form.scalePlu.trim() || null) : null,
        sellByPieceVariableWeight: isFractional && Boolean(form.sellByPieceVariableWeight),
        estimatedPieceWeight:
          isFractional && form.sellByPieceVariableWeight && form.estimatedPieceWeight.trim() !== '' && Number(form.estimatedPieceWeight) > 0
            ? Number(form.estimatedPieceWeight)
            : null,
        maxWeightMarginGrams:
          isFractional && form.maxWeightMarginGrams.trim() !== '' && Number(form.maxWeightMarginGrams) > 0
            ? Math.round(Number(form.maxWeightMarginGrams))
            : null,
        storageLocation: form.storageLocation.trim() || null,
        priceDisplayQty:
          isFractional && form.priceDisplayQty.trim() !== '' && Number(form.priceDisplayQty) > 0
            ? Number(form.priceDisplayQty)
            : null,
        priceDisplayUnit:
          isFractional && form.priceDisplayQty.trim() !== '' && Number(form.priceDisplayQty) > 0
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
        const createdRes = await api.post<{ id?: string }>('/products', payload);
        if (createdRes.data?.id && form.initialExpiryDate?.trim() && subscription?.hasExpiry) {
          await api.post('/expiry/batches', {
            productId: createdRes.data.id,
            expiryDate: form.initialExpiryDate.trim(),
            quantity: parsedStock > 0 ? parsedStock : 1,
            supplierId: form.defaultSupplierId || undefined,
          }).catch(() => {});
        }
        try {
          localStorage.setItem(
            'sm_last_product_defaults_v1',
            JSON.stringify({
              unit,
              sellByWeight: isFractional,
              sellByPieceVariableWeight: isFractional && Boolean(form.sellByPieceVariableWeight),
              storageLocation: form.storageLocation.trim(),
              defaultSupplierId: form.defaultSupplierId || '',
              categoryId: form.categoryId || '',
              isService: isGastroSuppliesOnly ? false : form.isService,
            }),
          );
        } catch { /* ignore */ }
        clearProductDraft();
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
      const apiBase = typeof window !== 'undefined' ? '/backend-api' : (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api').replace(/\/+$/, '');
      const res = await fetch(`${apiBase}/products/export`, {
        credentials: 'include',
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

  // ── Descargar Planilla de Costos (.xlsx) de TODOS los productos ───────
  const handleDownloadCostSheet = async () => {
    setExportingCosts(true);
    try {
      const [{ data: allProducts }, { exportSheetsToExcel }] = await Promise.all([
        api.get<Product[]>('/products'),
        import('@/lib/excel-io'),
      ]);
      const list = Array.isArray(allProducts) ? allProducts : [];
      if (list.length === 0) {
        toast.info('No hay productos para exportar en la planilla de costos.');
        return;
      }
      const supplierById = new Map(suppliers.map((s) => [s.id, s.name]));

      let totalValCost = 0;
      let totalValSale = 0;
      const rows = list.map((p) => {
        const unit = p.unit || 'u';
        const stock = Number(p.stock ?? 0);
        const minStock = Number(p.minStock ?? 0);
        const cost = p.costPrice != null && p.costPrice !== '' ? Number(p.costPrice) : 0;
        const price = Number(p.price ?? 0);
        const profitUnit = cost > 0 ? Math.round((price - cost) * 100) / 100 : null;
        const marginPct = cost > 0 ? Math.round(((price - cost) / cost) * 10000) / 100 : null;
        const valCost = Math.round(stock * cost * 100) / 100;
        const valSale = Math.round(stock * price * 100) / 100;
        totalValCost += valCost;
        totalValSale += valSale;

        return {
          Nombre: p.name,
          SKU: p.sku ?? '',
          'Código de barras': p.barcode ?? '',
          Categoría: p.category?.name ?? 'Sin categoría',
          Proveedor: p.defaultSupplierId ? (supplierById.get(p.defaultSupplierId) ?? '') : '',
          Tipo: p.isInternalSupply ? 'Insumo interno' : p.isService ? 'Servicio' : 'Venta',
          Unidad: unit,
          Stock: stock,
          'Stock mínimo': minStock,
          'Costo unitario ($)': cost > 0 ? cost : '',
          'Precio venta ($)': price,
          'Ganancia unitaria ($)': profitUnit ?? '',
          'Margen (%)': marginPct ?? '',
          'Valorización al costo ($)': valCost,
          'Valorización a venta ($)': valSale,
        };
      });

      const globalMarginPct = totalValCost > 0
        ? Math.round(((totalValSale - totalValCost) / totalValCost) * 10000) / 100
        : '';

      rows.push({
        Nombre: `TOTAL (${list.length} productos)`,
        SKU: '',
        'Código de barras': '',
        Categoría: '',
        Proveedor: '',
        Tipo: '',
        Unidad: '',
        Stock: 0,
        'Stock mínimo': 0,
        'Costo unitario ($)': '',
        'Precio venta ($)': 0,
        'Ganancia unitaria ($)': Math.round((totalValSale - totalValCost) * 100) / 100,
        'Margen (%)': globalMarginPct,
        'Valorización al costo ($)': Math.round(totalValCost * 100) / 100,
        'Valorización a venta ($)': Math.round(totalValSale * 100) / 100,
      });

      const today = new Date().toISOString().slice(0, 10);
      await exportSheetsToExcel(
        [{
          name: 'Planilla de Costos',
          rows,
          colWidths: [30, 14, 16, 18, 20, 14, 8, 10, 12, 16, 16, 18, 12, 22, 22],
        }],
        `planilla-costos-${today}.xlsx`,
      );
      toast.success(`Planilla de costos descargada (${list.length} productos)`);
    } catch {
      toast.error('No se pudo generar la planilla de costos.');
    } finally {
      setExportingCosts(false);
    }
  };

  // ── Descargar Planilla de Costos en PDF (todos los productos) ─────────
  const handleDownloadCostSheetPdf = async () => {
    setExportingCosts(true);
    try {
      const { data: allProducts } = await api.get<Product[]>('/products');
      const list = Array.isArray(allProducts) ? allProducts : [];
      if (list.length === 0) {
        toast.info('No hay productos para exportar en la planilla de costos.');
        return;
      }
      const w = window.open('', '_blank', 'width=1020,height=1100');
      if (!w) {
        toast.error('Habilitá las ventanas emergentes para generar el PDF.');
        return;
      }
      const esc = (s: string) =>
        String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      const fmtNum = (n: number) =>
        `$${n.toLocaleString('es-AR', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

      let totalValCost = 0;
      let totalValSale = 0;
      const rowsHtml = list.map((p) => {
        const unit = scaleEnabled ? (p.unit || 'u') : (p.unit === 'pz' ? 'pz' : 'u');
        const stockUnit = p.sellByPieceVariableWeight ? 'pz' : unit;
        const stock = Number(p.stock ?? 0);
        const cost = p.costPrice != null && p.costPrice !== '' ? Number(p.costPrice) : 0;
        const price = Number(p.price ?? 0);
        const marginPct = cost > 0 ? Math.round(((price - cost) / cost) * 1000) / 10 : null;
        const valCost = Math.round(stock * cost * 100) / 100;
        const valSale = Math.round(stock * price * 100) / 100;
        totalValCost += valCost;
        totalValSale += valSale;
        return `<tr>
          <td><strong>${esc(p.name)}</strong>${p.sku ? `<div style="font-size:9px;color:#777;font-family:monospace">${esc(p.sku)}</div>` : ''}</td>
          <td style="color:#555">${esc(p.category?.name ?? '—')}</td>
          <td style="text-align:right;font-family:monospace">${esc(formatStockWithUnit(stock, stockUnit))}</td>
          <td style="text-align:right;font-family:monospace">${cost > 0 ? fmtNum(cost) : '—'}</td>
          <td style="text-align:right;font-family:monospace;font-weight:600">${fmtNum(price)}</td>
          <td style="text-align:right;font-family:monospace;color:${marginPct !== null && marginPct >= 0 ? '#047857' : '#b91c1c'}">${marginPct !== null ? `${marginPct >= 0 ? '+' : ''}${marginPct}%` : '—'}</td>
          <td style="text-align:right;font-family:monospace">${fmtNum(valCost)}</td>
          <td style="text-align:right;font-family:monospace;font-weight:700">${fmtNum(valSale)}</td>
        </tr>`;
      }).join('');

      const todayLabel = new Intl.DateTimeFormat('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date());
      const globalMargin = totalValCost > 0 ? Math.round(((totalValSale - totalValCost) / totalValCost) * 1000) / 10 : null;

      w.document.write(`<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8">
<title>Planilla de Costos - ${esc(tenant?.name ?? 'Mi Comercio')}</title>
<style>
*{margin:0;padding:0;box-sizing:border-box}
body{font-family:Arial,Helvetica,sans-serif;font-size:10.5px;color:#111;background:#fff;padding:22px;max-width:297mm;margin:0 auto}
.hdr{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #111;padding-bottom:10px;margin-bottom:14px}
.brand{font-size:17px;font-weight:900}
.sub{font-size:11px;color:#555;margin-top:2px}
.meta{text-align:right;font-size:10px;color:#444;line-height:1.5}
table{width:100%;border-collapse:collapse}
th{padding:6px 7px;font-size:9.5px;text-transform:uppercase;background:#f4f4f6;border-bottom:2px solid #222;text-align:left}
td{padding:5px 7px;border-bottom:1px solid #e5e7eb;vertical-align:middle}
tr:nth-child(even) td{background:#fafafa}
.totals td{background:#f1f5f9 !important;border-top:2px solid #111;font-weight:800;padding:8px 7px}
@media print{@page{size:landscape;margin:10mm}body{padding:0}}
</style></head><body>
<div class="hdr">
  <div>
    <div class="brand">${esc((tenant?.name ?? 'MI COMERCIO').toUpperCase())}</div>
    <div class="sub">Planilla de Costos, Márgenes y Valorización de Inventario</div>
  </div>
  <div class="meta">
    <div><strong>Fecha:</strong> ${todayLabel}</div>
    <div>${list.length} productos activos</div>
  </div>
</div>
<table>
  <thead><tr>
    <th>Producto</th><th>Categoría</th><th style="text-align:right">Stock</th>
    <th style="text-align:right">Costo</th><th style="text-align:right">Precio</th>
    <th style="text-align:right">Margen</th><th style="text-align:right">Val. Costo</th><th style="text-align:right">Val. Venta</th>
  </tr></thead>
  <tbody>
    ${rowsHtml}
    <tr class="totals">
      <td colspan="5">TOTALES (${list.length} productos)</td>
      <td style="text-align:right;font-family:monospace">${globalMargin !== null ? `+${globalMargin}%` : '—'}</td>
      <td style="text-align:right;font-family:monospace">${fmtNum(totalValCost)}</td>
      <td style="text-align:right;font-family:monospace">${fmtNum(totalValSale)}</td>
    </tr>
  </tbody>
</table>
<script>window.onload=function(){window.print();};<\/script>
</body></html>`);
      w.document.close();
    } catch {
      toast.error('No se pudo generar el PDF de costos.');
    } finally {
      setExportingCosts(false);
    }
  };

  // ── Import from Excel/CSV ─────────────────────────────────────────────
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true); setImportResult(null);
    try {
      const [buf, { readSpreadsheetObjects }] = await Promise.all([file.arrayBuffer(), import('@/lib/excel-io')]);
      const rawRows = await readSpreadsheetObjects(buf);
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
    <div ref={containerRef} className="space-y-5 max-w-6xl">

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
        <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 w-full sm:w-auto">
          {/* Indicador en vivo si la balanza está conectada */}
          {isAdmin && scaleEnabled && !isGastroSuppliesOnly && scaleConnected && (
            <button
              type="button"
              onClick={handleToggleScaleConnection}
              title="Balanza conectada (clic para desconectar)"
              className="col-span-2 sm:col-span-1 flex items-center justify-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl border bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/20 transition-colors"
            >
              <Scale className="w-3.5 h-3.5 shrink-0" />
              <span className="tabular-nums">
                {(scaleLiveKg ?? 0).toLocaleString('es-AR', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} kg
              </span>
            </button>
          )}

          {isAdmin && (
            <>
              {/* 1. Herramientas unificadas (Categorías, Mermas, Etiquetas, Ajustar precios %, Balanza) */}
              <div ref={toolsMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => { setToolsMenuOpen((v) => !v); setIoMenuOpen(false); }}
                  className={`w-full sm:w-auto flex items-center justify-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl border transition-colors ${
                    toolsMenuOpen
                      ? 'bg-gold/15 border-gold/40 text-gold'
                      : 'text-ivory/75 hover:text-ivory bg-white/5 hover:bg-white/10 border-ivory/15'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-gold shrink-0" />
                  <span className="truncate">Herramientas</span>
                  <ChevronDown className={`w-3.5 h-3.5 shrink-0 transition-transform ${toolsMenuOpen ? 'rotate-180' : ''}`} />
                </button>
                {toolsMenuOpen && (
                  <div className="absolute left-0 sm:left-auto sm:right-0 mt-1.5 w-60 max-w-[calc(100vw-2rem)] rounded-xl bg-navy-light border border-ivory/15 shadow-2xl p-1.5 z-40 space-y-0.5">
                    <button
                      type="button"
                      onClick={() => { setToolsMenuOpen(false); reloadCategories(); setCatModalOpen(true); }}
                      className="w-full flex items-start gap-2.5 px-3 py-2 rounded-lg text-left hover:bg-white/10 transition-colors"
                    >
                      <Tag className="w-4 h-4 text-gold shrink-0 mt-0.5" />
                      <div>
                        <p className="text-xs font-bold text-ivory">Categorías ({categories.length})</p>
                        <p className="text-[10px] text-ivory/45">Crear, renombrar o eliminar rubros</p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => { setToolsMenuOpen(false); setBulkOpen(true); }}
                      className="w-full flex items-start gap-2.5 px-3 py-2 rounded-lg text-left hover:bg-white/10 transition-colors"
                    >
                      <Percent className="w-4 h-4 text-gold shrink-0 mt-0.5" />
                      <div>
                        <p className="text-xs font-bold text-ivory">Ajustar precios (%)</p>
                        <p className="text-[10px] text-ivory/45">Subir o bajar precios en bloque</p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => { setToolsMenuOpen(false); setStockControlOpen(true); }}
                      className="w-full flex items-start gap-2.5 px-3 py-2 rounded-lg text-left hover:bg-white/10 transition-colors"
                    >
                      <SlidersHorizontal className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                      <div>
                        <p className="text-xs font-bold text-ivory">Control de stock</p>
                        <p className="text-[10px] text-ivory/45">Conteo real, diferencias y ajustes</p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => { setToolsMenuOpen(false); setShrinkageModalOpen(true); }}
                      className="w-full flex items-start gap-2.5 px-3 py-2 rounded-lg text-left hover:bg-white/10 transition-colors"
                    >
                      <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                      <div>
                        <p className="text-xs font-bold text-ivory">Mermas y roturas</p>
                        <p className="text-[10px] text-ivory/45">Registrar pérdidas e historial</p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => { setToolsMenuOpen(false); setLabelsModalOpen(true); }}
                      className="w-full flex items-start gap-2.5 px-3 py-2 rounded-lg text-left hover:bg-white/10 transition-colors"
                    >
                      <Tag className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                      <div>
                        <p className="text-xs font-bold text-ivory">Imprimir etiquetas</p>
                        <p className="text-[10px] text-ivory/45">Códigos de barras y góndola</p>
                      </div>
                    </button>
                    {isAdmin && !isGastroSuppliesOnly && (
                      <button
                        type="button"
                        onClick={() => { setToolsMenuOpen(false); setInvConfigOpen(true); }}
                        className="w-full flex items-start gap-2.5 px-3 py-2 rounded-lg text-left hover:bg-white/10 transition-colors border-t border-ivory/10 mt-1 pt-2.5"
                      >
                        <SlidersHorizontal className="w-4 h-4 text-gold shrink-0 mt-0.5" />
                        <div>
                          <p className="text-xs font-bold text-ivory">Configuración de inventario</p>
                          <p className="text-[10px] text-ivory/45">Insumos internos y filtros visibles</p>
                        </div>
                      </button>
                    )}
                    {scaleEnabled && !isGastroSuppliesOnly && (
                      <button
                        type="button"
                        onClick={() => { setToolsMenuOpen(false); handleToggleScaleConnection(); }}
                        className="w-full flex items-start gap-2.5 px-3 py-2 rounded-lg text-left hover:bg-white/10 transition-colors"
                      >
                        <Scale className={`w-4 h-4 shrink-0 mt-0.5 ${scaleConnected ? 'text-emerald-400' : 'text-ivory/60'}`} />
                        <div>
                          <p className="text-xs font-bold text-ivory">
                            {scaleConnected ? 'Desconectar balanza' : 'Conectar balanza USB'}
                          </p>
                          <p className="text-[10px] text-ivory/45">
                            Balanzas teclado y EAN-13 siempre activas
                          </p>
                        </div>
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* 2. Importar / Exportar (Listas de precios Excel/PDF, Planilla de costos, Importar, CSV) */}
              <div ref={ioMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => { setIoMenuOpen((v) => !v); setToolsMenuOpen(false); }}
                  className={`w-full sm:w-auto flex items-center justify-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl border transition-colors ${
                    ioMenuOpen
                      ? 'bg-gold/15 border-gold/40 text-gold'
                      : 'text-ivory/75 hover:text-ivory bg-white/5 hover:bg-white/10 border-ivory/15'
                  }`}
                >
                  <Upload className="w-3.5 h-3.5 text-gold shrink-0" />
                  <span className="truncate">Importar / Exportar</span>
                  <ChevronDown className={`w-3.5 h-3.5 shrink-0 transition-transform ${ioMenuOpen ? 'rotate-180' : ''}`} />
                </button>
                {ioMenuOpen && (
                  <div className="absolute right-0 mt-1.5 w-64 max-w-[calc(100vw-2rem)] rounded-xl bg-navy-light border border-ivory/15 shadow-2xl p-1.5 z-40 space-y-0.5">
                    <button
                      type="button"
                      onClick={() => { setIoMenuOpen(false); setCostExportModalOpen(true); }}
                      disabled={exportingCosts}
                      className="w-full flex items-start gap-2.5 px-3 py-2 rounded-lg text-left hover:bg-white/10 transition-colors disabled:opacity-50"
                    >
                      <FileSpreadsheet className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                      <div>
                        <p className="text-xs font-bold text-ivory">Planilla de costos</p>
                        <p className="text-[10px] text-ivory/45">Costos, márgenes y valorización total</p>
                      </div>
                    </button>
                    <div className="my-1 border-t border-ivory/10" />
                    <button
                      type="button"
                      onClick={() => { setIoMenuOpen(false); setImportModalOpen(true); }}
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
                      onClick={() => { setIoMenuOpen(false); handleExport(); }}
                      className="w-full flex items-start gap-2.5 px-3 py-2 rounded-lg text-left hover:bg-white/10 transition-colors"
                    >
                      <Download className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                      <div>
                        <p className="text-xs font-bold text-ivory">Exportar CSV simple</p>
                        <p className="text-[10px] text-ivory/45">Respaldo plano del inventario</p>
                      </div>
                    </button>
                  </div>
                )}
              </div>

              {/* 3. Acción principal */}
              <button
                type="button"
                onClick={openCreate}
                className={`col-span-2 sm:col-span-1 w-full sm:w-auto flex items-center justify-center gap-2 text-xs sm:text-sm font-bold px-4 py-2 rounded-xl transition-colors ${ACTION_BTN.primary}`}
              >
                <Plus className="w-4 h-4" /> Nuevo {isGastroSuppliesOnly ? 'insumo' : domainLabels.inventorySingular.toLowerCase()}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Pestañas principales de Inventario: Productos | Listas de Precios */}
      {isAdmin && !isGastroSuppliesOnly && (
        <div className="border-b border-ivory/10 grid grid-cols-2 sm:flex sm:items-center gap-1">
          <button
            type="button"
            onClick={() => setInventorySection('products')}
            className={`inline-flex items-center justify-center gap-2 px-3 sm:px-4 py-2 text-xs sm:text-sm font-bold border-b-2 -mb-px rounded-t-xl transition-colors ${
              inventorySection === 'products'
                ? 'border-gold text-gold bg-gold/[0.08]'
                : 'border-transparent text-ivory/55 hover:text-ivory'
            }`}
          >
            <Package className="w-4 h-4 shrink-0" /> Productos
          </button>
          <button
            type="button"
            onClick={() => setInventorySection('price-lists')}
            className={`inline-flex items-center justify-center gap-2 px-3 sm:px-4 py-2 text-xs sm:text-sm font-bold border-b-2 -mb-px rounded-t-xl transition-colors ${
              inventorySection === 'price-lists'
                ? 'border-gold text-gold bg-gold/[0.08]'
                : 'border-transparent text-ivory/55 hover:text-ivory'
            }`}
          >
            <Layers className="w-4 h-4 shrink-0" /> Listas de Precios
          </button>
        </div>
      )}

      {inventorySection === 'price-lists' && isAdmin && !isGastroSuppliesOnly ? (
        <PriceListsSheetView
          focusProductId={focusPriceListProductId}
          onProductsChanged={() => load(page, search, catFilter, supplyTab)}
        />
      ) : (<>
      {/* Filters unificados en 1 barra + panel colapsable Filtros en mobile + tira de categorías */}
      <div className="space-y-2.5">
        {(() => {
          const locSet = new Set<string>();
          (tenant?.storageLocations ?? []).forEach((l: string) => { if (l?.trim()) locSet.add(l.trim()); });
          products.forEach((p) => { if (p.storageLocation?.trim()) locSet.add(p.storageLocation.trim()); });
          const allLocs = Array.from(locSet).sort((a, b) => a.localeCompare(b, 'es'));
          const activeFilterCount =
            (supplierFilter ? 1 : 0) +
            (locationFilter ? 1 : 0) +
            (!isGastroSuppliesOnly && internalSuppliesEnabled && supplyTab !== 'ALL' ? 1 : 0);
          const hasAnyFilterOption =
            suppliers.length > 0 || allLocs.length > 0 || (!isGastroSuppliesOnly && internalSuppliesEnabled);

          return (
            <>
              <div className="flex items-center gap-2">
                <MarqueeInput
                  wrapperClassName="flex-1 min-w-0"
                  leftIcon={<Search className="w-4 h-4 text-ivory/35" />}
                  value={search}
                  onChange={(e) => handleSearch(e.target.value)}
                  placeholder="Buscar por nombre, SKU o código de barras..."
                  className="bg-navy-light border border-ivory/15 text-ivory text-sm rounded-xl py-2 outline-none focus:border-gold/50 transition-colors"
                />

                {/* Botón compacto Filtros solo en mobile (< sm) */}
                {hasAnyFilterOption && (
                  <button
                    type="button"
                    onClick={() => setMobileFiltersOpen((v) => !v)}
                    className={`sm:hidden inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold shrink-0 transition-colors ${
                      mobileFiltersOpen || activeFilterCount > 0
                        ? 'bg-gold/15 border-gold/45 text-gold'
                        : 'bg-navy-light border-ivory/15 text-ivory/75'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>Filtros{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}</span>
                  </button>
                )}

                {/* Controles inline en escritorio (sm+) */}
                <div className="hidden sm:flex items-center gap-2 shrink-0">
                  {suppliers.length > 0 && (
                    <div className="w-44">
                      <CustomSelect
                        value={supplierFilter}
                        onChange={handleSupplierFilter}
                        options={[
                          { value: '', label: 'Todos los proveedores' },
                          ...suppliers.map((s) => ({ value: s.id, label: s.name })),
                        ]}
                        buttonClassName="!py-2 !px-3 !text-xs !rounded-xl !border-ivory/15"
                      />
                    </div>
                  )}
                  {allLocs.length > 0 && (
                    <div className="w-40">
                      <CustomSelect
                        value={locationFilter}
                        onChange={setLocationFilter}
                        options={[
                          { value: '', label: 'Todas las ubicaciones' },
                          ...allLocs.map((loc) => ({ value: loc, label: loc })),
                        ]}
                        buttonClassName="!py-2 !px-3 !text-xs !rounded-xl !border-ivory/15"
                      />
                    </div>
                  )}
                  {!isGastroSuppliesOnly && internalSuppliesEnabled && (
                    <div data-tour="inventory-tabs" className="inline-flex rounded-xl bg-navy-light border border-ivory/15 p-0.5 shrink-0">
                      {[
                        { key: 'ALL' as const,      label: 'Todos' },
                        { key: 'SALE' as const,     label: 'Venta' },
                        { key: 'INTERNAL' as const, label: 'Insumos' },
                      ].map(({ key, label }) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => handleSupplyTab(key)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold text-center transition-colors ${
                            supplyTab === key
                              ? key === 'INTERNAL'
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-gold text-navy'
                              : 'text-ivory/55 hover:text-ivory'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Panel colapsable de filtros en mobile */}
              {mobileFiltersOpen && hasAnyFilterOption && (
                <div className="sm:hidden rounded-xl bg-navy-light border border-ivory/15 p-3 space-y-2.5">
                  {suppliers.length > 0 && (
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-ivory/50 mb-1">Proveedor</label>
                      <CustomSelect
                        value={supplierFilter}
                        onChange={handleSupplierFilter}
                        options={[
                          { value: '', label: 'Todos los proveedores' },
                          ...suppliers.map((s) => ({ value: s.id, label: s.name })),
                        ]}
                        buttonClassName="!py-2 !px-3 !text-xs !rounded-xl !border-ivory/15"
                      />
                    </div>
                  )}
                  {allLocs.length > 0 && (
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-ivory/50 mb-1">Ubicación en depósito</label>
                      <CustomSelect
                        value={locationFilter}
                        onChange={setLocationFilter}
                        options={[
                          { value: '', label: 'Todas las ubicaciones' },
                          ...allLocs.map((loc) => ({ value: loc, label: loc })),
                        ]}
                        buttonClassName="!py-2 !px-3 !text-xs !rounded-xl !border-ivory/15"
                      />
                    </div>
                  )}
                  {!isGastroSuppliesOnly && internalSuppliesEnabled && (
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-ivory/50 mb-1">Tipo</label>
                      <div className="grid grid-cols-3 rounded-xl bg-navy border border-ivory/15 p-0.5">
                        {[
                          { key: 'ALL' as const,      label: 'Todos' },
                          { key: 'SALE' as const,     label: 'Venta' },
                          { key: 'INTERNAL' as const, label: 'Insumos' },
                        ].map(({ key, label }) => (
                          <button
                            key={key}
                            type="button"
                            onClick={() => handleSupplyTab(key)}
                            className={`py-1.5 rounded-lg text-xs font-semibold text-center transition-colors ${
                              supplyTab === key
                                ? key === 'INTERNAL'
                                  ? 'bg-amber-500/20 text-amber-300'
                                  : 'bg-gold text-navy'
                                : 'text-ivory/55'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {activeFilterCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        handleSupplierFilter('');
                        setLocationFilter('');
                        if (supplyTab !== 'ALL') handleSupplyTab('ALL');
                      }}
                      className="w-full py-1.5 rounded-lg text-xs font-semibold text-red-400 hover:bg-red-500/10"
                    >
                      Limpiar filtros
                    </button>
                  )}
                </div>
              )}

              {/* Chips removibles en mobile cuando hay filtros activos con el panel cerrado */}
              {!mobileFiltersOpen && activeFilterCount > 0 && (
                <div className="sm:hidden flex items-center gap-1.5 flex-wrap">
                  {supplierFilter && (
                    <button
                      type="button"
                      onClick={() => handleSupplierFilter('')}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-gold/15 border border-gold/35 text-[11px] font-semibold text-gold"
                    >
                      Prov: {suppliers.find((s) => s.id === supplierFilter)?.name ?? 'Seleccionado'} <X className="w-3 h-3" />
                    </button>
                  )}
                  {locationFilter && (
                    <button
                      type="button"
                      onClick={() => setLocationFilter('')}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-gold/15 border border-gold/35 text-[11px] font-semibold text-gold"
                    >
                      Ubic: {locationFilter} <X className="w-3 h-3" />
                    </button>
                  )}
                  {supplyTab !== 'ALL' && (
                    <button
                      type="button"
                      onClick={() => handleSupplyTab('ALL')}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-gold/15 border border-gold/35 text-[11px] font-semibold text-gold"
                    >
                      {supplyTab === 'INTERNAL' ? 'Insumos' : 'Venta'} <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              )}
            </>
          );
        })()}

        {/* Tira de categorías con flechitas de desplazamiento */}
        <div className="relative flex items-center gap-1.5 min-w-0">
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

      {/* Filtro rápido de origen 100% dinámico por tienda (solo si Franquicias está activo) */}
      {franchiseEnabled && (() => {
        const myTenantId = tenant?.id;
        const externalStoresMap = new Map<string, { id: string; name: string; count: number }>();
        let ownCount = 0;
        for (const item of products) {
          if (item.tenantId && myTenantId && item.tenantId !== myTenantId) {
            const storeName = item.tenant?.name?.trim() || 'Otra tienda';
            const prev = externalStoresMap.get(item.tenantId);
            if (prev) prev.count += 1;
            else externalStoresMap.set(item.tenantId, { id: item.tenantId, name: storeName, count: 1 });
          } else {
            ownCount += 1;
          }
        }
        const externalStores = Array.from(externalStoresMap.values()).sort((a, b) => a.name.localeCompare(b.name));
        if (externalStores.length === 0 && originFilter === 'ALL') return null;

        return (
          <div className="relative flex items-center gap-1.5">
            <span className="text-[11px] font-semibold text-ivory/45 inline-flex items-center gap-1 shrink-0 whitespace-nowrap">
              <Building2 className="w-3.5 h-3.5 text-sky-400" /> Tienda:
            </span>
            {storeCanScrollLeft && (
              <button
                type="button"
                onClick={() => scrollStores(-1)}
                aria-label="Ver tiendas anteriores"
                className="shrink-0 w-7 h-7 rounded-lg bg-navy-light hover:bg-white/10 border border-ivory/15 text-ivory/75 hover:text-gold flex items-center justify-center transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            )}
            <div
              ref={storeScrollRef}
              onScroll={updateStoreScrollArrows}
              className="flex-1 flex items-center gap-1.5 overflow-x-auto no-scrollbar scroll-smooth py-0.5"
            >
              <button
                type="button"
                onClick={() => setOriginFilter('ALL')}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors shrink-0 whitespace-nowrap ${
                  originFilter === 'ALL'
                    ? 'bg-sky-500/20 border-sky-400/60 text-sky-200'
                    : 'bg-navy-light border-ivory/10 text-ivory/55 hover:text-ivory'
                }`}
              >
                Todos ({products.length})
              </button>
              <button
                type="button"
                onClick={() => setOriginFilter('LOCAL')}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors shrink-0 whitespace-nowrap ${
                  originFilter === 'LOCAL'
                    ? 'bg-sky-500/20 border-sky-400/60 text-sky-200'
                    : 'bg-navy-light border-ivory/10 text-ivory/55 hover:text-ivory'
                }`}
              >
                Propios ({ownCount})
              </button>
              {externalStores.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setOriginFilter(st.id)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors shrink-0 whitespace-nowrap ${
                    originFilter === st.id
                      ? 'bg-sky-500/20 border-sky-400/60 text-sky-200'
                      : 'bg-navy-light border-ivory/10 text-ivory/55 hover:text-ivory'
                  }`}
                >
                  {st.name} ({st.count})
                </button>
              ))}
            </div>
            {storeCanScrollRight && (
              <button
                type="button"
                onClick={() => scrollStores(1)}
                aria-label="Ver más tiendas"
                className="shrink-0 w-7 h-7 rounded-lg bg-navy-light hover:bg-white/10 border border-ivory/15 text-ivory/75 hover:text-gold flex items-center justify-center transition-colors"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            )}
          </div>
        );
      })()}

      {/* Borrador de producto nuevo (solo visible en Inventario, nunca en POS/Tienda) */}
      {productDraft && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-amber-500/10 border border-amber-500/35">
          <div className="flex items-center gap-3 min-w-0">
            {productDraft.form.imageUrl ? (
              <img
                src={productDraft.form.imageUrl}
                alt={productDraft.form.name || 'Borrador'}
                className="w-11 h-11 rounded-xl object-cover border border-amber-500/40 shrink-0"
              />
            ) : (
              <div className="w-11 h-11 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
                <Package className="w-5 h-5 text-amber-300" />
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-500/40 text-[10px] font-bold uppercase tracking-wider text-amber-300">
                  Borrador
                </span>
                <p className="text-xs font-bold text-ivory truncate">
                  {productDraft.form.name.trim() || 'Producto sin nombre'}
                </p>
              </div>
              <p className="text-[11px] text-ivory/55 truncate mt-0.5">
                No publicado en Tienda Online ni POS hasta completar los campos obligatorios y guardar.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={resumeProductDraft}
              className="px-3 py-1.5 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-bold transition-colors"
            >
              Completar borrador
            </button>
            <button
              type="button"
              onClick={clearProductDraft}
              className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-red-500/15 border border-ivory/15 hover:border-red-500/35 text-xs font-semibold text-ivory/65 hover:text-red-300 transition-colors"
            >
              Descartar
            </button>
          </div>
        </div>
      )}

      {/* Lista responsiva: Tarjetas individuales compactas (<xl: 1 col móvil, 2 cols tablet) + Tabla completa en escritorio (xl+) */}
      <div data-tour="inventory-table" className="xl:bg-navy-light xl:border xl:border-gold/10 xl:rounded-2xl xl:overflow-hidden">
        {isLoading ? (
          <div className="flex items-center justify-center py-16 bg-navy-light border border-gold/10 rounded-2xl xl:border-0 xl:rounded-none">
            <Loader2 className="w-6 h-6 text-gold animate-spin" />
          </div>
        ) : (
          <>
          {/* Vista móvil / tablet: tarjetas individuales compactas (1 col móvil, 2 cols en tablet/laptop chica) */}
          <div className="xl:hidden grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {(() => {
              const myTenantId = tenant?.id;
              const hasAnyExternal = products.some((item) => Boolean(item.tenantId && myTenantId && item.tenantId !== myTenantId));
              const filteredByOrigin = (originFilter === 'ALL'
                ? products
                : originFilter === 'LOCAL'
                  ? products.filter((item) => !item.tenantId || !myTenantId || item.tenantId === myTenantId)
                  : products.filter((item) => item.tenantId === originFilter)
              ).filter((item) =>
                (!locationFilter || (item.storageLocation ?? '').trim() === locationFilter) &&
                (!supplierFilter || item.defaultSupplierId === supplierFilter),
              );

              return filteredByOrigin.map((p) => {
                const isExternal = Boolean(p.tenantId && myTenantId && p.tenantId !== myTenantId);
                const ownerStoreName = p.tenant?.name?.trim() || 'Otra tienda';
                const lowThreshold = p.minStock && p.minStock > 0 ? p.minStock : LOW_STOCK;
                const supplierName = p.defaultSupplierId ? suppliers.find((s) => s.id === p.defaultSupplierId)?.name : null;

                return (
                  <div
                    key={`mob-${p.id}`}
                    className="bg-navy-light border border-ivory/15 rounded-xl px-3 py-2.5 space-y-2 shadow-sm"
                  >
                    {/* Fila 1: foto + nombre/meta a la izquierda | precio + stock a la derecha */}
                    <div className="flex items-center gap-2.5">
                      {p.imageUrl ? (
                        <button
                          type="button"
                          onClick={() => setPhotoPreview({ url: p.imageUrl!, name: p.name })}
                          className="shrink-0 rounded-lg overflow-hidden focus:outline-none focus:ring-2 focus:ring-gold"
                        >
                          <MediaThumbnail
                            src={p.imageUrl}
                            alt={p.name}
                            kind="product"
                            aspect="4/3"
                            className="w-11 rounded-lg"
                            iconClassName="w-4 h-4"
                          />
                        </button>
                      ) : (
                        <MediaThumbnail
                          src={p.imageUrl}
                          alt={p.name}
                          kind="product"
                          aspect="4/3"
                          className="w-11 rounded-lg shrink-0"
                          iconClassName="w-4 h-4"
                        />
                      )}

                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-bold text-ivory leading-tight truncate">{p.name}</p>
                        <p className="text-[11px] text-ivory/45 truncate mt-0.5">
                          {[p.sku, p.category?.name, p.isInternalSupply ? 'Insumo' : null].filter(Boolean).join(' · ') || 'Sin categoría'}
                        </p>
                      </div>

                      {(() => {
                        const costVal = p.costPrice != null && p.costPrice !== '' ? parseFloat(p.costPrice) : 0;
                        const priceVal = parseFloat(p.price) || 0;
                        const isCostOnly = isGastroSuppliesOnly || (costVal > 0 && (priceVal <= 0 || Math.abs(priceVal - costVal) < 0.01));
                        const costUnit = p.sellByPieceVariableWeight
                          ? 'pz'
                          : (p.unit === 'pz' ? 'pz' : (scaleEnabled && p.unit && p.unit !== 'u' ? p.unit : null));
                        const priceUnit = p.sellByPieceVariableWeight
                          ? 'kg'
                          : (p.unit === 'pz' ? 'pz' : (scaleEnabled && p.unit && p.unit !== 'u' ? p.unit : null));
                        const stockUnit = p.sellByPieceVariableWeight
                          ? 'pz'
                          : (p.unit === 'pz' ? 'pz' : (scaleEnabled ? (p.unit || 'u') : 'u'));
                        return (
                          <div className="text-right shrink-0">
                            {isCostOnly ? (
                              <div className="flex flex-col items-end">
                                <span className="text-[9px] font-bold uppercase tracking-wider text-ivory/50 leading-none mb-0.5">
                                  Costo
                                </span>
                                <p className="text-sm font-extrabold text-gold tabular-nums leading-tight">
                                  {costVal > 0 ? fmt(costVal) : '—'}
                                  {costUnit && (
                                    <span className="text-[10px] font-medium text-ivory/50">/{costUnit}</span>
                                  )}
                                </p>
                              </div>
                            ) : (
                              <div className="flex flex-col items-end">
                                <p className="text-sm font-extrabold text-gold tabular-nums leading-tight">
                                  {fmt(priceVal)}
                                  {priceUnit && (
                                    <span className="text-[10px] font-medium text-ivory/50">/{priceUnit}</span>
                                  )}
                                </p>
                                {costVal > 0 && (
                                  <span className="text-[10px] font-medium text-ivory/50 tabular-nums leading-tight">
                                    Costo {fmt(costVal)}{costUnit ? `/${costUnit}` : ''}
                                  </span>
                                )}
                              </div>
                            )}
                            {p.isService ? (
                              <span className="text-[10px] font-semibold text-purple-300">
                                Servicio{p.durationMin ? ` · ${p.durationMin}m` : ''}
                              </span>
                            ) : (
                              <span className={`inline-flex items-center gap-0.5 text-[11px] font-bold tabular-nums mt-0.5 ${p.stock === 0 ? 'text-red-400' : p.stock <= lowThreshold ? 'text-amber-400' : 'text-green-400'}`}>
                                {p.stock <= lowThreshold && <AlertTriangle className="w-3 h-3 text-amber-400" />}
                                {formatStockWithUnit(p.stock, stockUnit)}
                              </span>
                            )}
                          </div>
                        );
                      })()}
                    </div>

                    {/* Fila 2 compacta: origen/lotes/red a la izquierda | acciones a la derecha */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                        {p.sellByPieceVariableWeight && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-gold/10 border border-gold/25 text-[10px] font-semibold text-gold">
                            Pieza · /kg
                          </span>
                        )}
                        {isExternal ? (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-500/35 text-[10px] font-bold text-sky-300 max-w-[170px]">
                            <Building2 className="w-2.5 h-2.5 shrink-0" />
                            <span className="truncate">{ownerStoreName}</span>
                          </span>
                        ) : hasAnyExternal ? (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-white/5 border border-ivory/15 text-[10px] font-semibold text-ivory/55">
                            Propio
                          </span>
                        ) : null}
                        {franchiseEnabled && typeof p.networkTotalStock === 'number' && p.networkBreakdown && p.networkBreakdown.length > 1 && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-sky-500/10 border border-sky-500/25 text-[10px] font-semibold text-sky-300 tabular-nums">
                            Red: {formatStockWithUnit(p.networkTotalStock, p.sellByPieceVariableWeight ? 'pz' : (p.unit === 'pz' ? 'pz' : (scaleEnabled ? p.unit : 'u')))}
                          </span>
                        )}
                        {p.storageLocation && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-gold/10 border border-gold/25 text-[10px] font-semibold text-gold">
                            {p.storageLocation}
                          </span>
                        )}
                        {supplierName && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-white/5 border border-ivory/15 text-[10px] font-medium text-ivory/70 max-w-[140px] truncate">
                            {supplierName}
                          </span>
                        )}
                        {Array.isArray(p.activeLots) && p.activeLots.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setLotsModalProduct(p)}
                            className="inline-flex items-center px-1.5 py-0.5 rounded bg-amber-500/10 border border-amber-500/30 text-[10px] font-bold text-amber-300"
                          >
                            {p.activeLots.length} {p.activeLots.length === 1 ? 'lote' : 'lotes'}
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {isAdmin && !isExternal && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEdit(p)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-ivory/80 bg-white/5 border border-ivory/10"
                            >
                              <Pencil className="w-3 h-3" /> Editar
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(p)}
                              aria-label="Eliminar producto"
                              className="p-1.5 rounded-lg text-red-400 bg-red-500/10 border border-red-500/20"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                        {isExternal && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium text-sky-300/80 bg-sky-500/10 border border-sky-500/20">
                            <Lock className="w-2.5 h-2.5" /> En vivo
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              });
            })()}
          </div>

          {/* Vista escritorio en tabla (xl+) */}
          <div className="hidden xl:block overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gold/10">
                {(isGastroSuppliesOnly
                  ? ['SKU', 'Insumo', 'Categoría', 'Costo', 'Stock', 'Acciones']
                  : ['SKU', 'Producto', 'Tipo', 'Categoría', 'Costo', 'Precio', 'Stock', 'Acciones']
                ).map((h) => (
                  <th key={h} className={`px-4 py-3 text-xs font-medium text-ivory/35 uppercase tracking-wide whitespace-nowrap ${h === 'Acciones' ? 'text-right' : 'text-left'}`}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gold/5">
              {(() => {
                const myTenantId = tenant?.id;
                const hasAnyExternal = products.some((item) => Boolean(item.tenantId && myTenantId && item.tenantId !== myTenantId));
                const filteredByOrigin = (originFilter === 'ALL'
                  ? products
                  : originFilter === 'LOCAL'
                    ? products.filter((item) => !item.tenantId || !myTenantId || item.tenantId === myTenantId)
                    : products.filter((item) => item.tenantId === originFilter)
                ).filter((item) =>
                  (!locationFilter || (item.storageLocation ?? '').trim() === locationFilter) &&
                  (!supplierFilter || item.defaultSupplierId === supplierFilter),
                );
                return filteredByOrigin.map((p) => {
                  const isExternal = Boolean(p.tenantId && myTenantId && p.tenantId !== myTenantId);
                  const ownerStoreName = p.tenant?.name?.trim() || 'Otra tienda';
                  const supplierName = p.defaultSupplierId ? suppliers.find((s) => s.id === p.defaultSupplierId)?.name : null;
                  return (
                <tr key={p.id} className="hover:bg-white/3 transition-colors group">
                  <td className="px-4 py-3.5 font-mono text-xs text-ivory/40 whitespace-nowrap">{p.sku ?? '—'}</td>
                  <td className="px-4 py-3.5 min-w-[220px]">
                    <div className="flex items-center gap-3">
                      {p.imageUrl ? (
                        <button
                          type="button"
                          onClick={() => setPhotoPreview({ url: p.imageUrl!, name: p.name })}
                          title="Ver foto en grande"
                          className="relative group/img shrink-0 rounded-xl overflow-hidden focus:outline-none focus:ring-2 focus:ring-gold"
                        >
                          <MediaThumbnail
                            src={p.imageUrl}
                            alt={p.name}
                            kind="product"
                            aspect="4/3"
                            className="w-16 rounded-xl flex-shrink-0"
                            iconClassName="w-5 h-5"
                          />
                          <span className="absolute inset-0 bg-black/50 opacity-0 group-hover/img:opacity-100 transition-opacity flex items-center justify-center">
                            <Eye className="w-4 h-4 text-white" />
                          </span>
                        </button>
                      ) : (
                        <MediaThumbnail
                          src={p.imageUrl}
                          alt={p.name}
                          kind="product"
                          aspect="4/3"
                          className="w-16 rounded-xl flex-shrink-0"
                          iconClassName="w-5 h-5"
                        />
                      )}
                      <div className="min-w-0">
                        <span className="font-semibold text-ivory leading-snug block">{p.name}</span>
                        {p.storageLocation && (
                          <span className="mt-1 mr-1 inline-flex items-center px-1.5 py-0.5 rounded-md bg-gold/10 border border-gold/25 text-[10px] font-semibold text-gold">
                            {p.storageLocation}
                          </span>
                        )}
                        {supplierName && (
                          <span className="mt-1 mr-1 inline-flex items-center px-1.5 py-0.5 rounded-md bg-white/5 border border-ivory/15 text-[10px] font-medium text-ivory/70">
                            {supplierName}
                          </span>
                        )}
                        {isExternal ? (
                          <span
                            title={`Stock en vivo de ${ownerStoreName}`}
                            className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-sky-500/15 border border-sky-500/35 text-[10px] font-bold text-sky-300"
                          >
                            <Building2 className="w-2.5 h-2.5 shrink-0" />
                            {ownerStoreName}
                          </span>
                        ) : hasAnyExternal ? (
                          <span className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-white/5 border border-ivory/15 text-[10px] font-semibold text-ivory/55">
                            Propio
                          </span>
                        ) : null}
                      </div>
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
                  {(() => {
                    const costVal = p.costPrice != null && p.costPrice !== '' ? parseFloat(p.costPrice) : 0;
                    const priceVal = parseFloat(p.price) || 0;
                    const costUnit = p.sellByPieceVariableWeight
                      ? 'pz'
                      : (p.unit === 'pz' ? 'pz' : (scaleEnabled && p.unit && p.unit !== 'u' ? p.unit : null));
                    const priceUnit = p.sellByPieceVariableWeight
                      ? 'kg'
                      : (p.unit === 'pz' ? 'pz' : (scaleEnabled && p.unit && p.unit !== 'u' ? p.unit : null));
                    if (isGastroSuppliesOnly) {
                      return (
                        <td className="px-4 py-3.5 font-semibold text-gold tabular-nums whitespace-nowrap">
                          {costVal > 0 ? (
                            <span>
                              {fmt(costVal)}
                              {costUnit && <span className="text-[11px] font-medium text-ivory/45"> / {costUnit}</span>}
                            </span>
                          ) : '—'}
                        </td>
                      );
                    }
                    return (
                      <>
                        <td className="px-4 py-3.5 font-semibold text-ivory/80 tabular-nums whitespace-nowrap">
                          {costVal > 0 ? (
                            <span>
                              {fmt(costVal)}
                              {costUnit && <span className="text-[11px] font-medium text-ivory/45"> / {costUnit}</span>}
                            </span>
                          ) : (
                            <span className="text-ivory/35 font-normal">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3.5 font-semibold text-gold tabular-nums whitespace-nowrap">
                          {priceVal > 0 ? (
                            <div>
                              <span>
                                {fmt(priceVal)}
                                {priceUnit && <span className="text-[11px] font-medium text-ivory/50"> / {priceUnit}</span>}
                              </span>
                              {p.currency && p.currency !== 'ARS' && p.foreignPrice != null && (
                                <span className="block text-[10px] font-semibold text-emerald-400">
                                  {p.currency} {Number(p.foreignPrice).toLocaleString('es-AR', { maximumFractionDigits: 2 })}
                                  {priceUnit ? ` / ${priceUnit}` : ''}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-white/5 border border-ivory/15 text-[11px] font-medium text-ivory/55">
                              Desde listas
                            </span>
                          )}
                        </td>
                      </>
                    );
                  })()}
                  <td className="px-4 py-3.5 whitespace-nowrap">
                    {p.isService ? (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-lg text-xs font-semibold bg-purple-500/15 text-purple-300 border border-purple-500/25 whitespace-nowrap">
                        Servicio{p.durationMin ? ` · ${p.durationMin}m` : ''}
                      </span>
                    ) : (
                      <div className="flex flex-col items-start gap-0.5 whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                          {p.stock <= (p.minStock && p.minStock > 0 ? p.minStock : LOW_STOCK) && <AlertTriangle className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />}
                          <span className={`font-semibold tabular-nums ${p.stock === 0 ? 'text-red-400' : p.stock <= (p.minStock && p.minStock > 0 ? p.minStock : LOW_STOCK) ? 'text-amber-400' : 'text-green-400'}`}>
                            {formatStockWithUnit(p.stock, p.sellByPieceVariableWeight ? 'pz' : (p.unit === 'pz' ? 'pz' : (scaleEnabled ? p.unit : 'u')))}
                          </span>
                        </div>
                        {franchiseEnabled && typeof p.networkTotalStock === 'number' && p.networkBreakdown && p.networkBreakdown.length > 1 && (
                          <span
                            title={p.networkBreakdown.map((b) => `${b.tenantName}: ${b.stock}`).join(' · ')}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-500/10 border border-sky-500/25 text-[10px] font-semibold text-sky-300 tabular-nums"
                          >
                            Total red: {formatStockWithUnit(p.networkTotalStock, p.sellByPieceVariableWeight ? 'pz' : (p.unit === 'pz' ? 'pz' : (scaleEnabled ? p.unit : 'u')))}
                          </span>
                        )}
                        {Array.isArray(p.activeLots) && p.activeLots.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setLotsModalProduct(p)}
                            title="Ver desglose de lotes activos (descuento automático FEFO/FIFO en POS)"
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-[10px] font-bold text-amber-300 transition-colors"
                          >
                            {p.activeLots.length} {p.activeLots.length === 1 ? 'lote' : 'lotes'}
                          </button>
                        )}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3.5 text-right whitespace-nowrap">
                    <div className="inline-flex items-center justify-end gap-1.5">
                      {p.imageUrl && (
                        <button
                          type="button"
                          onClick={() => setPhotoPreview({ url: p.imageUrl!, name: p.name })}
                          title="Ver foto en grande"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-ivory/75 hover:text-gold bg-white/5 hover:bg-gold/10 border border-ivory/10 hover:border-gold/30 transition-colors"
                        >
                          <Eye className="w-3.5 h-3.5" /> Foto
                        </button>
                      )}
                      {isAdmin && !isExternal && (
                        <>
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
                        </>
                      )}
                      {isExternal && (
                        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-sky-300/80 bg-sky-500/10 border border-sky-500/20">
                          <Lock className="w-3 h-3" /> En vivo
                        </span>
                      )}
                    </div>
                  </td>
                </tr>
                  );
                });
              })()}
            </tbody>
          </table>
          </div>
          </>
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
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <p className="text-xs text-ivory/30">Página {page} de {pages} · {total} productos en total</p>
          <div className="flex items-center gap-1 flex-wrap">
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
      </>)}

      {/* ── Bulk price update modal (Inflación / Porcentaje) ─────────── */}
      {bulkOpen && (
        <BulkPriceModal
          scope="ALL"
          categories={categories}
          onClose={() => setBulkOpen(false)}
          onSuccess={() => load(page, search, catFilter)}
        />
      )}

      {/* ── Control de Stock (modal desde Herramientas ▾) ─────────────── */}
      {stockControlOpen && (
        <StockControlView
          onClose={() => setStockControlOpen(false)}
          onStockUpdated={() => load(page, search, catFilter, supplyTab)}
        />
      )}

      {/* ── Exportador de Listas de Precios (Excel / PDF) ────────────── */}
      {exportListsOpen && (
        <ExportPriceListsModal
          tenantName={tenant?.name ?? 'Mi Comercio'}
          categories={categories}
          priceLists={priceLists}
          onPriceListsChanged={(next) => setPriceLists(next)}
          onClose={() => setExportListsOpen(false)}
        />
      )}

      {/* ── Modal create/edit (minimalista en pestañas) ──────────────── */}
      {modalOpen && (
        <ProductFormModal
          editMode={Boolean(editTarget)}
          hasExpiry={Boolean(subscription?.hasExpiry)}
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
          onDeleteCategory={isAdmin ? handleDeleteCategory : undefined}
          onOpenPriceLists={() => setPriceListsModalOpen(true)}
          onDelete={editTarget ? () => setDeleteTarget(editTarget) : undefined}
          onSave={handleSave}
          onClose={() => {
            setFocusProductField(undefined);
            closeProductModalWithAutoDraft();
          }}
          saving={saving}
          formError={formError}
          scaleNotice={scaleEnabled ? scaleNotice : null}
          autoFocusName={autoFocusName && !focusProductField}
          focusField={focusProductField}
          onReadScaleNow={scaleEnabled ? handleReadScaleInsideModal : undefined}
          readingScale={readingScale}
        />
      )}

      {priceListsModalOpen && (
        <PriceListsModal
          onClose={() => setPriceListsModalOpen(false)}
          onChanged={(next) => setPriceLists(next)}
          onExportClick={() => {
            setPriceListsModalOpen(false);
            setExportListsOpen(true);
          }}
        />
      )}

      {/* Modal limpio para elegir formato de Planilla de Costos (Excel o PDF) */}
      {costExportModalOpen && (
        <div
          className="fixed inset-0 z-[85] flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm"
          onClick={() => setCostExportModalOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-navy-light border border-gold/25 shadow-2xl p-5 space-y-4 animate-scale-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-ivory flex items-center gap-2">
                  <FileSpreadsheet className="w-4 h-4 text-sky-400" />
                  Planilla de costos
                </h3>
                <p className="text-xs text-ivory/50 mt-0.5">
                  Elegí en qué formato querés descargar el reporte de costos, márgenes y valorización.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCostExportModalOpen(false)}
                className="p-1 text-ivory/45 hover:text-ivory"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={exportingCosts}
                onClick={() => {
                  setCostExportModalOpen(false);
                  handleDownloadCostSheet();
                }}
                className="flex flex-col items-center gap-1.5 py-4 px-3 rounded-xl bg-emerald-500/12 hover:bg-emerald-500/20 border border-emerald-500/35 text-emerald-300 font-bold text-xs transition-colors disabled:opacity-50"
              >
                <FileSpreadsheet className="w-5 h-5" />
                Excel (.xlsx)
              </button>
              <button
                type="button"
                disabled={exportingCosts}
                onClick={() => {
                  setCostExportModalOpen(false);
                  handleDownloadCostSheetPdf();
                }}
                className="flex flex-col items-center gap-1.5 py-4 px-3 rounded-xl bg-rose-500/12 hover:bg-rose-500/20 border border-rose-500/35 text-rose-300 font-bold text-xs transition-colors disabled:opacity-50"
              >
                <Download className="w-5 h-5" />
                PDF
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal desglose de lotes activos (FEFO/FIFO) */}
      {lotsModalProduct && (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
          onClick={() => setLotsModalProduct(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-navy-light border border-ivory/15 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-ivory/10 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-ivory truncate">Lotes activos · {lotsModalProduct.name}</h3>
                <p className="text-[11px] text-ivory/50 mt-0.5">
                  En el POS se descuentan automáticamente por vencimiento más próximo (FEFO) o compra más antigua (FIFO).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLotsModalProduct(null)}
                className="p-1.5 rounded-lg text-ivory/45 hover:text-ivory hover:bg-white/5 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 max-h-[60vh] overflow-y-auto divide-y divide-ivory/10">
              {(lotsModalProduct.activeLots ?? []).map((lot) => {
                const daysToExpiry = lot.expiryDate
                  ? Math.ceil((new Date(lot.expiryDate).getTime() - Date.now()) / 86_400_000)
                  : null;
                const isExpired = daysToExpiry !== null && daysToExpiry <= 0;
                const isSoon = daysToExpiry !== null && daysToExpiry > 0 && daysToExpiry <= 15;
                return (
                  <div key={lot.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-ivory font-mono">
                          {lot.lotNumber || 'Sin nº de lote'}
                        </span>
                        {lot.expiryDate && (
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                              isExpired
                                ? 'bg-red-500/15 border-red-500/35 text-red-300'
                                : isSoon
                                  ? 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                                  : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
                            }`}
                          >
                            {isExpired
                              ? `Vencido (${new Date(lot.expiryDate).toLocaleDateString('es-AR')})`
                              : `Vence ${new Date(lot.expiryDate).toLocaleDateString('es-AR')}`}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-ivory/45 mt-0.5 tabular-nums">
                        Compra: {new Date(lot.purchaseDate).toLocaleDateString('es-AR')} · Costo lote: {fmt(lot.effectiveUnitCost)}
                      </p>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg bg-white/5 border border-ivory/10 font-bold text-gold tabular-nums">
                      {formatStockWithUnit(lot.remainingQuantity, scaleEnabled ? lot.unit : 'u')}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Visor rápido de foto de producto (lightbox con flecha para cerrar rápido) */}
      {photoPreview && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
          onClick={() => setPhotoPreview(null)}
        >
          <div
            className="relative max-w-3xl w-full flex flex-col items-center gap-3 animate-scale-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-full flex items-center justify-between gap-3 px-4 py-2.5 rounded-2xl bg-navy/90 border border-ivory/15 shadow-lg">
              <button
                type="button"
                onClick={() => setPhotoPreview(null)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-gold hover:text-navy text-xs font-bold text-ivory transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
                Volver
              </button>
              <p className="text-sm font-bold text-ivory truncate text-center flex-1">
                {photoPreview.name}
              </p>
              <button
                type="button"
                onClick={() => setPhotoPreview(null)}
                aria-label="Cerrar foto"
                className="p-1.5 rounded-xl text-ivory/60 hover:text-ivory hover:bg-white/10 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={photoPreview.url}
              alt={photoPreview.name}
              className="max-h-[78vh] max-w-full object-contain rounded-2xl border border-ivory/15 shadow-2xl bg-navy"
            />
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

      {invConfigOpen && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="bg-navy-light border border-gold/25 rounded-2xl shadow-2xl w-full max-w-md p-5 space-y-4 animate-scale-in">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-gold/15 border border-gold/30 flex items-center justify-center text-gold">
                  <SlidersHorizontal className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-ivory">Configuración de inventario</h3>
                  <p className="text-[11px] text-ivory/50">Personalizá qué opciones y filtros ves en esta pantalla</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInvConfigOpen(false)}
                className="p-1.5 text-ivory/45 hover:text-ivory rounded-lg hover:bg-white/5"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl border border-ivory/15 bg-navy/60 p-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-bold text-ivory">Administrar insumos internos</p>
                <p className="text-[11px] text-ivory/50 mt-0.5 leading-snug">
                  Activá esto si comprás materia prima o insumos de uso interno que no se venden al público. Si está desactivado, se oculta el filtro &ldquo;Todos / Venta / Insumos&rdquo; y la opción al crear productos.
                </p>
              </div>
              <button
                type="button"
                disabled={savingInvConfig}
                onClick={async () => {
                  setSavingInvConfig(true);
                  try {
                    const current = tenant?.disabledModules ?? [];
                    const isCurrentlyOff = current.includes('mod:internal_supplies');
                    const next = isCurrentlyOff
                      ? current.filter((m) => m !== 'mod:internal_supplies')
                      : [...new Set([...current, 'mod:internal_supplies'])];
                    await api.patch('/auth/tenant', { disabledModules: next });
                    patchTenantLocal({ disabledModules: next });
                    if (!isCurrentlyOff && supplyTab !== 'ALL') {
                      setSupplyTab('ALL');
                      load(1, search, catFilter, 'ALL', supplierFilter);
                    }
                    toast.success(
                      isCurrentlyOff
                        ? 'Administración de insumos internos activada'
                        : 'Insumos internos ocultados del inventario',
                    );
                  } catch {
                    toast.error('No se pudo guardar la configuración');
                  } finally {
                    setSavingInvConfig(false);
                  }
                }}
                aria-label="Alternar administración de insumos internos"
                className={`relative w-11 h-6 rounded-full transition-colors flex-shrink-0 ${
                  internalSuppliesEnabled ? 'bg-gold' : 'bg-white/15'
                } disabled:opacity-50`}
              >
                <span
                  className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-navy shadow transition-transform ${
                    internalSuppliesEnabled ? 'translate-x-5' : ''
                  }`}
                />
              </button>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setInvConfigOpen(false)}
                className="px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-bold transition-colors"
              >
                Listo
              </button>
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
      {proformaModalOpen && (
        <QuickProformaModal onClose={() => setProformaModalOpen(false)} />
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
