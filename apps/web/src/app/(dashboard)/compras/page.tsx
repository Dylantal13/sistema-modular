'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { usePathname } from 'next/navigation';
import {
  ShoppingBag, Plus, ChevronDown, ChevronUp, X, Check, Pencil,
  Trash2, Package, Camera, Truck, Calendar, Layers, FileText, Upload, Building2, Copy, RotateCw,
} from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { CustomDatePicker } from '@/components/ui/CustomDatePicker';
import { useAuth } from '@/context/AuthContext';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { compressImageFile } from '@/lib/image-compress';
import { PRODUCT_UNIT_OPTIONS, formatStockWithUnit, type BaseWeightUnit } from '@/lib/weight-display';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { MarqueeInput } from '@/components/ui/MarqueeText';
import QuickSupplierModal from '@/components/suppliers/QuickSupplierModal';
import ProductFormModal, { type ProductFormState } from '@/components/inventory/ProductFormModal';
import { getTenantProductTags } from '@/lib/product-tags';
import { DecimalInput } from '@/components/ui/DecimalInput';

interface Supplier { id: string; name: string; }
interface Category { id: string; name: string; }
interface Product {
  id: string;
  name: string;
  sku: string | null;
  barcode?: string | null;
  price: string;
  costPrice: string | null;
  unit?: string;
  sellByPieceVariableWeight?: boolean;
  defaultSupplierId?: string | null;
  stock?: number;
  imageUrl?: string | null;
  category: { id: string; name: string } | null;
}

interface PurchaseItemDraft {
  key: string;
  isNew: boolean;
  productId?: string;
  name: string;
  sku: string;
  barcode: string;
  categoryId: string;
  categoryName?: string;
  unit: BaseWeightUnit;
  sellByPieceVariableWeight?: boolean;
  quantity: string;
  weightKg?: string;
  unitCost: string;
  manualTotal?: string;
  salePrice: string;
  lotNumber: string;
  expiryDate: string;
  imageUrl: string;
}

interface PurchaseItem {
  id: string;
  quantity: number;
  unit?: string;
  weightKg?: string | number | null;
  unitCost: string;
  effectiveUnitCost?: string | null;
  subtotal: string;
  lotNumber?: string | null;
  expiryDate?: string | null;
  product: { id: string; name: string; sku: string | null; imageUrl?: string | null; unit?: string; sellByPieceVariableWeight?: boolean };
}

interface Purchase {
  id: string;
  total: string;
  purchaseDate?: string;
  extraCosts?: string | number;
  extraCostsNotes?: string | null;
  extraCostsSplitMode?: string;
  invoiceType?: string | null;
  invoiceNumber?: string | null;
  invoiceFileUrl?: string | null;
  invoiceFileName?: string | null;
  paymentStatus?: 'PAID' | 'PARTIAL' | 'UNPAID';
  paidAmount?: string | number | null;
  dueDate?: string | null;
  notes: string | null;
  createdAt: string;
  supplier: { id: string; name: string };
  user: { name: string };
  items: PurchaseItem[];
}

interface SavedPurchaseDraft {
  savedAt: string;
  purchaseTab: 'info' | 'items' | 'extras';
  supplierId: string;
  purchaseDate: string;
  notes: string;
  items: PurchaseItemDraft[];
  updateCost: boolean;
  extraCosts: string;
  extraCostsNotes: string;
  extraCostsSplitMode: 'PROPORTIONAL' | 'PER_UNIT';
  invoiceType: '' | 'FA' | 'FB' | 'FC' | 'REMITO';
  invoiceNumber: string;
  invoiceFileUrl: string;
  invoiceFileName: string;
  paymentStatus: 'PAID' | 'PARTIAL' | 'UNPAID';
  paidAmount: string;
  dueDate: string;
}

const fmt = (n: number | string) =>
  `$${Number(n || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const todayIso = () => new Date().toISOString().slice(0, 10);

const EMPTY_NEW_PRODUCT_FORM: ProductFormState = {
  name: '',
  sku: '',
  barcode: '',
  description: '',
  imageUrl: '',
  price: '',
  costPrice: '',
  stock: '0',
  minStock: '0',
  defaultSupplierId: '',
  ivaRate: 'IVA_21',
  categoryId: '',
  extraCategoryIds: [],
  menuTags: [],
  isPromo: false,
  isService: false,
  isInternalSupply: false,
  showInMenu: true,
  durationMin: '',
  hasVariants: false,
  variants: [],
  priceOverrides: {},
  priceOverrideMargins: {},
  sellByWeight: false,
  unit: 'u',
  scalePlu: '',
  sellByPieceVariableWeight: false,
  estimatedPieceWeight: '',
  maxWeightMarginGrams: '',
  storageLocation: '',
  initialExpiryDate: '',
  priceDisplayQty: '',
  priceDisplayUnit: 'kg',
  currency: 'ARS',
};

export default function ComprasPage() {
  const pathname = usePathname();
  const { subscription, tenant, user } = useAuth();
  const scaleEnabled = Boolean(tenant?.weighingScaleEnabled);
  const isAdmin = user?.role === 'ADMIN' || user?.role === 'FRANCHISE_ADMIN';

  const [purchases,  setPurchases]  = useState<Purchase[]>([]);
  const [suppliers,  setSuppliers]  = useState<Supplier[]>([]);
  const [products,   setProducts]   = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [isLoading,  setIsLoading]  = useState(true);
  const [expanded,   setExpanded]   = useState<string | null>(null);

  // ── Filtros de historial de compras (Proveedor + Fecha desde/hasta) ───────
  const [filterSupplierId, setFilterSupplierId] = useState('');
  const [filterDateFrom,   setFilterDateFrom]   = useState('');
  const [filterDateTo,     setFilterDateTo]     = useState('');

  useEffect(() => {
    if (typeof window === 'undefined' || pathname !== '/compras') return;
    const params = new URLSearchParams(window.location.search);
    const sup = params.get('supplierId');
    if (sup !== null) {
      setFilterSupplierId(sup);
    }
  }, [pathname]);

  const filteredPurchases = useMemo(() => {
    return purchases.filter((p) => {
      if (filterSupplierId && p.supplier.id !== filterSupplierId) return false;
      const d = (p.purchaseDate || p.createdAt).slice(0, 10);
      if (filterDateFrom && d < filterDateFrom) return false;
      if (filterDateTo && d > filterDateTo) return false;
      return true;
    });
  }, [purchases, filterSupplierId, filterDateFrom, filterDateTo]);

  const hasActiveFilters = Boolean(filterSupplierId || filterDateFrom || filterDateTo);

  // ── New / Edit purchase modal ─────────────────────────────────────────────
  const [modal,               setModal]               = useState(false);
  const [editingPurchaseId,   setEditingPurchaseId]   = useState<string | null>(null);
  const [deletingId,          setDeletingId]          = useState<string | null>(null);
  const [purchaseTab,         setPurchaseTab]         = useState<'info' | 'items' | 'extras'>('info');
  const [repeatingId,         setRepeatingId]         = useState<string | null>(null);
  const [supplierId,          setSupplierId]          = useState('');
  const [purchaseDate,        setPurchaseDate]        = useState(todayIso());
  const [notes,               setNotes]               = useState('');
  const [items,               setItems]               = useState<PurchaseItemDraft[]>([]);
  const [updateCost,          setUpdateCost]          = useState(true);
  const [recalcSalePrice,     setRecalcSalePrice]     = useState(false);
  const [extraCosts,          setExtraCosts]          = useState('');
  const [extraCostsNotes,     setExtraCostsNotes]     = useState('');
  const [extraCostsSplitMode, setExtraCostsSplitMode] = useState<'PROPORTIONAL' | 'PER_UNIT'>('PROPORTIONAL');
  const [invoiceType,         setInvoiceType]         = useState<'' | 'FA' | 'FB' | 'FC' | 'REMITO'>('');
  const [invoiceNumber,       setInvoiceNumber]       = useState('');
  const [invoiceFileUrl,      setInvoiceFileUrl]      = useState('');
  const [invoiceFileName,     setInvoiceFileName]     = useState('');
  const [paymentStatus,       setPaymentStatus]       = useState<'PAID' | 'PARTIAL' | 'UNPAID'>('PAID');
  const [paidAmount,          setPaidAmount]          = useState('');
  const [dueDate,             setDueDate]             = useState('');
  const [saving,              setSaving]              = useState(false);
  const [formError,           setFormError]           = useState<string | null>(null);
  const [productSearch,       setProductSearch]       = useState('');

  // ── Modal de registro de producto de Inventario (solo pestaña Básico) ────
  const [newProductModalOpen, setNewProductModalOpen] = useState(false);
  const [newProductForm,      setNewProductForm]      = useState<ProductFormState>(EMPTY_NEW_PRODUCT_FORM);
  const [savingNewProduct,    setSavingNewProduct]    = useState(false);
  const [newProductError,     setNewProductError]     = useState<string | null>(null);
  const [newTagInput,         setNewTagInput]         = useState('');
  const [localCustomTags,     setLocalCustomTags]     = useState<string[]>([]);
  const [quickCatModalOpen,   setQuickCatModalOpen]   = useState(false);
  const [quickCatName,        setQuickCatName]        = useState('');
  const [savingQuickCat,      setSavingQuickCat]      = useState(false);

  const availableTags = useMemo(() => {
    const base = getTenantProductTags(tenant?.customProductTags, tenant?.businessProfile);
    return Array.from(new Set([...base, ...localCustomTags]));
  }, [tenant?.customProductTags, tenant?.businessProfile, localCustomTags]);

  // ── Borrador automático al cerrar por accidente ──────────────────────────
  const draftStorageKey = `sm_purchase_draft_${tenant?.id ?? 'default'}`;
  const [savedDraft, setSavedDraft] = useState<SavedPurchaseDraft | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(draftStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as SavedPurchaseDraft;
        if (parsed && typeof parsed === 'object') setSavedDraft(parsed);
      }
    } catch { /* noop */ }
  }, [draftStorageKey]);

  const clearPurchaseDraft = useCallback(() => {
    setSavedDraft(null);
    try { localStorage.removeItem(draftStorageKey); } catch { /* noop */ }
  }, [draftStorageKey]);

  const hasDraftData = () =>
    items.length > 0 ||
    notes.trim().length > 0 ||
    extraCosts.trim().length > 0 ||
    extraCostsNotes.trim().length > 0 ||
    invoiceNumber.trim().length > 0 ||
    invoiceFileUrl.length > 0;

  const closeModalWithAutoDraft = useCallback(() => {
    if (!editingPurchaseId && hasDraftData()) {
      const draft: SavedPurchaseDraft = {
        savedAt: new Date().toISOString(),
        purchaseTab,
        supplierId,
        purchaseDate,
        notes,
        items,
        updateCost,
        extraCosts,
        extraCostsNotes,
        extraCostsSplitMode,
        invoiceType,
        invoiceNumber,
        invoiceFileUrl,
        invoiceFileName,
        paymentStatus,
        paidAmount,
        dueDate,
      };
      setSavedDraft(draft);
      try { localStorage.setItem(draftStorageKey, JSON.stringify(draft)); } catch { /* noop */ }
      toast.info('Orden guardada como borrador');
    }
    setModal(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    draftStorageKey, purchaseTab, supplierId, purchaseDate, notes, items,
    updateCost, extraCosts, extraCostsNotes, extraCostsSplitMode,
    invoiceType, invoiceNumber, invoiceFileUrl, invoiceFileName,
    paymentStatus, paidAmount, dueDate, editingPurchaseId,
  ]);

  useEffect(() => {
    if (!modal || newProductModalOpen || quickCatModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeModalWithAutoDraft();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modal, newProductModalOpen, quickCatModalOpen, closeModalWithAutoDraft]);

  const resumePurchaseDraft = () => {
    if (!savedDraft) return;
    setPurchaseTab(savedDraft.purchaseTab || 'info');
    setSupplierId(savedDraft.supplierId || suppliers[0]?.id || '');
    setShowNewSupplier(suppliers.length === 0);
    setPurchaseDate(savedDraft.purchaseDate || todayIso());
    setNotes(savedDraft.notes || '');
    setItems(Array.isArray(savedDraft.items) ? savedDraft.items.filter((it) => !it.isNew && it.productId) : []);
    setUpdateCost(savedDraft.updateCost ?? true);
    setExtraCosts(savedDraft.extraCosts || '');
    setExtraCostsNotes(savedDraft.extraCostsNotes || '');
    setExtraCostsSplitMode(savedDraft.extraCostsSplitMode === 'PER_UNIT' ? 'PER_UNIT' : 'PROPORTIONAL');
    setInvoiceType(savedDraft.invoiceType || '');
    setInvoiceNumber(savedDraft.invoiceNumber || '');
    setInvoiceFileUrl(savedDraft.invoiceFileUrl || '');
    setInvoiceFileName(savedDraft.invoiceFileName || '');
    setPaymentStatus(savedDraft.paymentStatus || 'PAID');
    setPaidAmount(savedDraft.paidAmount || '');
    setDueDate(savedDraft.dueDate || '');
    setFormError(null);
    setProductSearch('');
    setModal(true);
  };

  // ── Alta rápida de proveedor inline ──────────────────────────────────────
  const [showNewSupplier, setShowNewSupplier] = useState(false);
  const [newSupName,      setNewSupName]      = useState('');
  const [newSupCuit,      setNewSupCuit]      = useState('');
  const [newSupPhone,     setNewSupPhone]     = useState('');
  const [newSupEmail,     setNewSupEmail]     = useState('');
  const [savingSup,       setSavingSup]       = useState(false);

  const load = useCallback(async (silent = false) => {
    if (!silent) setIsLoading(true);
    try {
      const [pRes, sRes, prRes, cRes] = await Promise.all([
        api.get<Purchase[]>('/purchases'),
        api.get<Supplier[]>('/suppliers'),
        api.get<Product[]>('/products', { params: { onlyOwn: 'true' } }),
        api.get<Category[]>('/categories').catch(() => ({ data: [] })),
      ]);
      setPurchases(Array.isArray(pRes.data) ? pRes.data : []);
      setSuppliers(Array.isArray(sRes.data) ? sRes.data : []);
      setProducts(Array.isArray(prRes.data) ? prRes.data : []);
      setCategories(Array.isArray(cRes.data) ? cRes.data : []);
    } catch {
      toast.error('No se pudieron cargar las compras');
    } finally { setIsLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const openModal = () => {
    setEditingPurchaseId(null);
    setPurchaseTab('info');
    setSupplierId(suppliers[0]?.id ?? '');
    setShowNewSupplier(false);
    setNewSupName('');
    setNewSupCuit('');
    setNewSupPhone('');
    setNewSupEmail('');
    setPurchaseDate(todayIso());
    setNotes('');
    setItems([]);
    setExtraCosts('');
    setExtraCostsNotes('');
    setExtraCostsSplitMode('PROPORTIONAL');
    setFormError(null);
    setProductSearch('');
    setInvoiceNumber('');
    setInvoiceFileUrl('');
    setInvoiceFileName('');
    setPaymentStatus('PAID');
    setPaidAmount('');
    setDueDate('');
    setModal(true);
  };

  const handleEditPurchase = (p: Purchase) => {
    setEditingPurchaseId(p.id);
    setSupplierId(p.supplier.id || suppliers[0]?.id || '');
    setShowNewSupplier(false);
    setPurchaseDate((p.purchaseDate || p.createdAt).slice(0, 10));
    setNotes(p.notes ?? '');
    setExtraCosts(Number(p.extraCosts ?? 0) > 0 ? String(Number(p.extraCosts)) : '');
    setExtraCostsNotes(p.extraCostsNotes ?? '');
    setExtraCostsSplitMode(p.extraCostsSplitMode === 'PER_UNIT' ? 'PER_UNIT' : 'PROPORTIONAL');
    setInvoiceType((p.invoiceType === 'FA' || p.invoiceType === 'FB' || p.invoiceType === 'FC' || p.invoiceType === 'REMITO') ? p.invoiceType : '');
    setInvoiceNumber(p.invoiceNumber ?? '');
    setInvoiceFileUrl(p.invoiceFileUrl ?? '');
    setInvoiceFileName(p.invoiceFileName ?? '');
    setPaymentStatus(p.paymentStatus === 'PARTIAL' || p.paymentStatus === 'UNPAID' ? p.paymentStatus : 'PAID');
    setPaidAmount(p.paidAmount != null && Number(p.paidAmount) > 0 ? String(Number(p.paidAmount)) : '');
    setDueDate(p.dueDate ? p.dueDate.slice(0, 10) : '');
    setItems(
      p.items.map((it, idx) => {
        const prod = products.find((pr) => pr.id === it.product.id);
        return {
          key: `ed_${it.product.id}_${idx}`,
          isNew: false,
          productId: it.product.id,
          name: it.product.name,
          sku: it.product.sku ?? '',
          barcode: prod?.barcode ?? '',
          categoryId: prod?.category?.id ?? '',
          categoryName: prod?.category?.name ?? '',
          unit: ((it.unit || it.product.unit || 'u') as BaseWeightUnit),
          sellByPieceVariableWeight: Boolean(it.product.sellByPieceVariableWeight ?? prod?.sellByPieceVariableWeight),
          quantity: String(it.quantity),
          unitCost: String(parseFloat(it.unitCost)),
          salePrice: '',
          lotNumber: it.lotNumber ?? '',
          expiryDate: it.expiryDate ? it.expiryDate.slice(0, 10) : '',
          imageUrl: it.product.imageUrl ?? '',
        };
      }),
    );
    setFormError(null);
    setProductSearch('');
    setPurchaseTab('items');
    setModal(true);
  };

  const handleDeletePurchase = async (p: Purchase) => {
    const ok = await confirmDialog({
      title: 'Eliminar orden de compra',
      message: `¿Eliminás la compra a "${p.supplier.name}" (${fmt(p.total)})? También se descontará el stock que había ingresado al Inventario.`,
      confirmLabel: 'Eliminar compra',
      variant: 'danger',
    });
    if (!ok) return;
    setDeletingId(p.id);
    try {
      await api.delete(`/purchases/${p.id}`);
      setPurchases((prev) => prev.filter((row) => row.id !== p.id));
      if (expanded === p.id) setExpanded(null);
      toast.success('Compra eliminada y stock revertido en Inventario');
      load(true);
    } catch (err: unknown) {
      toast.error(
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
        'No se pudo eliminar la orden de compra',
      );
    } finally {
      setDeletingId(null);
    }
  };

  const handleCopyAndEdit = (p: Purchase) => {
    setEditingPurchaseId(null);
    setSupplierId(p.supplier.id || suppliers[0]?.id || '');
    setShowNewSupplier(false);
    setPurchaseDate(todayIso());
    setNotes(p.notes ?? '');
    setExtraCosts(Number(p.extraCosts ?? 0) > 0 ? String(Number(p.extraCosts)) : '');
    setExtraCostsNotes(p.extraCostsNotes ?? '');
    setExtraCostsSplitMode(p.extraCostsSplitMode === 'PER_UNIT' ? 'PER_UNIT' : 'PROPORTIONAL');
    setInvoiceType((p.invoiceType === 'FA' || p.invoiceType === 'FB' || p.invoiceType === 'FC' || p.invoiceType === 'REMITO') ? p.invoiceType : '');
    setInvoiceNumber('');
    setInvoiceFileUrl('');
    setInvoiceFileName('');
    setPaymentStatus('PAID');
    setPaidAmount('');
    setDueDate('');
    setItems(
      p.items.map((it, idx) => {
        const prod = products.find((pr) => pr.id === it.product.id);
        return {
          key: `cp_${it.product.id}_${idx}`,
          isNew: false,
          productId: it.product.id,
          name: it.product.name,
          sku: it.product.sku ?? '',
          barcode: prod?.barcode ?? '',
          categoryId: prod?.category?.id ?? '',
          categoryName: prod?.category?.name ?? '',
          unit: ((it.unit || it.product.unit || 'u') as BaseWeightUnit),
          sellByPieceVariableWeight: Boolean(it.product.sellByPieceVariableWeight ?? prod?.sellByPieceVariableWeight),
          quantity: String(it.quantity),
          unitCost: String(parseFloat(it.unitCost)),
          salePrice: '',
          lotNumber: it.lotNumber ?? '',
          expiryDate: it.expiryDate ? it.expiryDate.slice(0, 10) : '',
          imageUrl: it.product.imageUrl ?? '',
        };
      }),
    );
    setFormError(null);
    setProductSearch('');
    setPurchaseTab('items');
    setModal(true);
    toast.info(`Orden de ${p.supplier.name} copiada — editá lo que necesites y guardá`);
  };

  const handleRepeatExact = async (p: Purchase) => {
    const ok = await confirmDialog({
      title: 'Repetir orden de compra',
      message: `¿Registrar exactamente la misma compra a "${p.supplier.name}" (${p.items.length} productos · ${fmt(p.total)}) con fecha de hoy?`,
      confirmLabel: 'Repetir orden',
    });
    if (!ok) return;
    setRepeatingId(p.id);
    try {
      await api.post('/purchases', {
        supplierId: p.supplier.id,
        purchaseDate: new Date().toISOString(),
        notes: p.notes || undefined,
        extraCosts: Number(p.extraCosts ?? 0),
        extraCostsNotes: p.extraCostsNotes || undefined,
        extraCostsSplitMode: p.extraCostsSplitMode === 'PER_UNIT' ? 'PER_UNIT' : 'PROPORTIONAL',
        invoiceType: (p.invoiceType === 'FA' || p.invoiceType === 'FB' || p.invoiceType === 'FC' || p.invoiceType === 'REMITO') ? p.invoiceType : undefined,
        paymentStatus: 'PAID',
        updateCostPrice: true,
        items: p.items.map((it) => ({
          productId: it.product.id,
          unit: ((it.unit || it.product.unit || 'u') as BaseWeightUnit),
          quantity: Number(it.quantity),
          unitCost: parseFloat(it.unitCost),
          lotNumber: it.lotNumber || undefined,
        })),
      });
      toast.success(`Orden repetida y stock actualizado (${p.supplier.name})`);
      load(true);
    } catch (err: unknown) {
      toast.error(
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
        'No se pudo repetir la orden de compra',
      );
    } finally {
      setRepeatingId(null);
    }
  };

  const handleCreateInlineSupplier = async () => {
    const cleanName = newSupName.trim();
    if (!cleanName) {
      toast.error('Ingresá el nombre del proveedor');
      return;
    }
    setSavingSup(true);
    try {
      const { data: created } = await api.post<Supplier>('/suppliers', {
        name: cleanName,
        cuit: newSupCuit.trim() || undefined,
        phone: newSupPhone.trim() || undefined,
        email: newSupEmail.trim() || undefined,
      });
      setSuppliers((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)));
      setSupplierId(created.id);
      setShowNewSupplier(false);
      setNewSupName('');
      setNewSupCuit('');
      setNewSupPhone('');
      setNewSupEmail('');
      toast.success(`Proveedor "${created.name}" creado y seleccionado`);
    } catch (err: unknown) {
      toast.error(
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
        'No se pudo crear el proveedor',
      );
    } finally {
      setSavingSup(false);
    }
  };

  const handleInvoiceFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    const isImg = file.type.startsWith('image/');
    if (!isPdf && !isImg) {
      toast.error('Subí una imagen (JPG, PNG, WebP) o un archivo PDF');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error('El archivo no puede superar los 5 MB');
      return;
    }
    try {
      if (isImg) {
        const dataUrl = await compressImageFile(file, { maxWidth: 1600, maxHeight: 1600, quality: 0.84 });
        setInvoiceFileUrl(dataUrl);
        setInvoiceFileName(file.name);
      } else {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = () => reject(new Error('No se pudo leer el PDF'));
          reader.onload = () => resolve(String(reader.result));
          reader.readAsDataURL(file);
        });
        setInvoiceFileUrl(dataUrl);
        setInvoiceFileName(file.name);
      }
      toast.success(`Factura adjuntada: ${file.name}`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'No se pudo adjuntar el archivo');
    }
  };

  const addExistingItem = (p: Product) => {
    const existingIdx = items.findIndex((i) => !i.isNew && i.productId === p.id);
    if (existingIdx !== -1) {
      setItems((prev) =>
        prev.map((it, i) =>
          i === existingIdx
            ? { ...it, quantity: String((parseFloat(it.quantity) || 0) + 1) }
            : it,
        ),
      );
      setProductSearch('');
      return;
    }
    setItems((prev) => [
      ...prev,
      {
        key: `ex_${p.id}`,
        isNew: false,
        productId: p.id,
        name: p.name,
        sku: p.sku ?? '',
        barcode: p.barcode ?? '',
        categoryId: p.category?.id ?? '',
        categoryName: p.category?.name ?? '',
        unit: ((p.unit || 'u') as BaseWeightUnit),
        sellByPieceVariableWeight: Boolean(p.sellByPieceVariableWeight),
        quantity: '1',
        unitCost: p.costPrice ? String(parseFloat(p.costPrice)) : (parseFloat(p.price) > 0 ? String(parseFloat(p.price)) : ''),
        salePrice: String(parseFloat(p.price)),
        lotNumber: '',
        expiryDate: '',
        imageUrl: p.imageUrl ?? '',
      },
    ]);
    setProductSearch('');
    setProductDropdownOpen(false);
  };

  const openNewProductModal = (prefill: { name?: string; barcode?: string } = {}) => {
    setNewProductForm({
      ...EMPTY_NEW_PRODUCT_FORM,
      name: prefill.name ?? (prefill.barcode ? '' : productSearch.trim()),
      barcode: prefill.barcode ?? '',
      defaultSupplierId: supplierId || '',
    });
    setNewProductError(null);
    setNewTagInput('');
    setProductDropdownOpen(false);
    setNewProductModalOpen(true);
  };

  const handleNewProductPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file, {
        maxWidth: 800,
        maxHeight: 600,
        quality: 0.8,
        maxBytes: 2 * 1024 * 1024,
      });
      setNewProductForm((f) => ({ ...f, imageUrl: dataUrl }));
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'No se pudo procesar la foto');
    }
  };

  const handleCreateQuickCategory = async () => {
    const clean = quickCatName.trim();
    if (!clean) return;
    setSavingQuickCat(true);
    try {
      const { data: created } = await api.post<Category>('/categories', { name: clean });
      setCategories((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name, 'es')));
      setNewProductForm((f) => (!f.categoryId ? { ...f, categoryId: created.id } : { ...f, extraCategoryIds: [...f.extraCategoryIds, created.id] }));
      setQuickCatName('');
      setQuickCatModalOpen(false);
      toast.success(`Categoría "${created.name}" creada`);
    } catch (err: unknown) {
      toast.error(
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
        'No se pudo crear la categoría',
      );
    } finally {
      setSavingQuickCat(false);
    }
  };

  const handleSaveNewProduct = async () => {
    if (!newProductForm.name.trim()) {
      setNewProductError('El nombre es obligatorio.');
      return;
    }
    setSavingNewProduct(true);
    setNewProductError(null);
    try {
      const unit = (newProductForm.unit || 'u') as BaseWeightUnit;
      const isFractional = unit !== 'u' && unit !== 'pz';
      const parsedMinStock = isFractional
        ? Math.max(0, Math.round((parseFloat(newProductForm.minStock) || 0) * 1000) / 1000)
        : Math.max(0, parseInt(newProductForm.minStock) || 0);
      const effectiveInternal = Boolean(newProductForm.isInternalSupply);

      const { data: created } = await api.post<Product>('/products', {
        name: newProductForm.name.trim(),
        sku: newProductForm.sku.trim() || undefined,
        barcode: newProductForm.barcode.trim() || null,
        description: newProductForm.description.trim() || undefined,
        imageUrl: newProductForm.imageUrl.trim() || null,
        price: 0,
        stock: 0,
        minStock: parsedMinStock,
        defaultSupplierId: supplierId || null,
        categoryId: newProductForm.categoryId || null,
        extraCategoryIds: newProductForm.extraCategoryIds,
        menuTags: newProductForm.menuTags,
        isPromo: newProductForm.isPromo,
        isService: false,
        isInternalSupply: effectiveInternal,
        showInMenu: !effectiveInternal,
        sellByWeight: isFractional,
        unit,
        sellByPieceVariableWeight: isFractional && Boolean(newProductForm.sellByPieceVariableWeight),
        estimatedPieceWeight:
          isFractional && newProductForm.sellByPieceVariableWeight && newProductForm.estimatedPieceWeight.trim() !== '' && Number(newProductForm.estimatedPieceWeight) > 0
            ? Number(newProductForm.estimatedPieceWeight)
            : null,
      });

      const resolvedCat =
        created.category ??
        (newProductForm.categoryId
          ? categories.find((c) => c.id === newProductForm.categoryId) ?? null
          : null);
      const hydratedProduct: Product = {
        ...created,
        category: resolvedCat,
        unit: created.unit ?? unit,
        sellByPieceVariableWeight: created.sellByPieceVariableWeight ?? (isFractional && Boolean(newProductForm.sellByPieceVariableWeight)),
      };

      setProducts((prev) => [hydratedProduct, ...prev.filter((p) => p.id !== hydratedProduct.id)]);
      addExistingItem(hydratedProduct);
      setNewProductModalOpen(false);
      toast.success(`"${hydratedProduct.name}" creado en Inventario (stock 0) y agregado a la compra`);
    } catch (err: unknown) {
      setNewProductError(
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
        'No se pudo crear el producto.',
      );
    } finally {
      setSavingNewProduct(false);
    }
  };

  const handlePurchaseBarcodeScan = (rawCode: string) => {
    const code = rawCode.trim();
    if (!code) return;
    const norm = code.toLowerCase();
    const match = products.find(
      (p) =>
        (p.barcode?.trim().toLowerCase() === norm) ||
        (p.sku?.trim().toLowerCase() === norm),
    );
    if (match) {
      addExistingItem(match);
      toast.success(`+1 ${match.name} agregado a la compra`);
    } else {
      openNewProductModal({ barcode: code });
      toast.info(`Código "${code}" nuevo · crealo en Inventario para sumarlo a la compra`);
    }
  };

  // Escáner global dentro del modal de Nueva Compra (salvo cuando el cursor está en un campo de código de barras o input)
  const purchaseScanBufRef = useRef('');
  const purchaseScanLastRef = useRef(0);
  useEffect(() => {
    if (!modal || newProductModalOpen || quickCatModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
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
        purchaseScanBufRef.current = '';
        return;
      }
      const now = Date.now();
      if (now - purchaseScanLastRef.current > 80) purchaseScanBufRef.current = '';
      purchaseScanLastRef.current = now;
      if (e.key === 'Enter') {
        const scanned = purchaseScanBufRef.current.trim();
        purchaseScanBufRef.current = '';
        if (scanned.length >= 4) {
          e.preventDefault();
          setPurchaseTab('items');
          handlePurchaseBarcodeScan(scanned);
        }
        return;
      }
      if (e.key.length === 1) purchaseScanBufRef.current += e.key;
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modal, newProductModalOpen, quickCatModalOpen, products, items]);

  const updateItemField = <K extends keyof PurchaseItemDraft>(idx: number, field: K, val: PurchaseItemDraft[K]) =>
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, [field]: val } : it)));

  const removeItem = (idx: number) =>
    setItems((prev) => prev.filter((_, i) => i !== idx));

  const handleItemPhoto = async (idx: number, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file, {
        maxWidth: 800,
        maxHeight: 600,
        quality: 0.8,
        maxBytes: 2 * 1024 * 1024,
      });
      updateItemField(idx, 'imageUrl', dataUrl);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'No se pudo procesar la foto');
    }
  };

  // Helper de subtotal por línea (soporta Pieza con peso kg opcional y/o total manual)
  const computeLineSubtotal = useCallback((it: PurchaseItemDraft): number => {
    const q = parseFloat(it.quantity) || 0;
    const c = parseFloat(it.unitCost) || 0;
    if (it.sellByPieceVariableWeight) {
      const w = parseFloat(it.weightKg || '') || 0;
      const mt = parseFloat(it.manualTotal || '') || 0;
      if (w > 0 && c > 0) return Math.round(w * c * 100) / 100;
      if (mt > 0) return Math.round(mt * 100) / 100;
      return Math.round(q * c * 100) / 100;
    }
    return Math.round(q * c * 100) / 100;
  }, []);

  // Cálculo en vivo de subtotales y costo real unitario con prorrateo de costos extra
  const { itemsSubtotal, extraCostsNum, grandTotal, effectiveCostsByKey } = useMemo(() => {
    let sub = 0;
    let totalQty = 0;
    for (const it of items) {
      const q = parseFloat(it.quantity) || 0;
      sub += computeLineSubtotal(it);
      totalQty += q;
    }
    const extra = Math.max(0, parseFloat(extraCosts) || 0);
    const map: Record<string, number> = {};
    for (const it of items) {
      const q = parseFloat(it.quantity) || 0;
      const w = parseFloat(it.weightKg || '') || 0;
      const c = parseFloat(it.unitCost) || 0;
      const lineSub = computeLineSubtotal(it);
      const denom = it.sellByPieceVariableWeight && w > 0 ? w : q;
      let eff = c;
      if (extra > 0 && denom > 0) {
        if (extraCostsSplitMode === 'PROPORTIONAL' && sub > 0) {
          const share = lineSub / sub;
          eff = Math.round((c + (extra * share) / denom) * 100) / 100;
        } else if (totalQty > 0) {
          const share = q / totalQty;
          eff = Math.round((c + (extra * share) / denom) * 100) / 100;
        }
      }
      map[it.key] = eff;
    }
    return {
      itemsSubtotal: Math.round(sub * 100) / 100,
      extraCostsNum: Math.round(extra * 100) / 100,
      grandTotal: Math.round((sub + extra) * 100) / 100,
      effectiveCostsByKey: map,
    };
  }, [items, extraCosts, extraCostsSplitMode, computeLineSubtotal]);

  const handleSubmit = async () => {
    if (!supplierId || items.length === 0) {
      setFormError('Seleccioná un proveedor y agregá al menos un producto.');
      return;
    }
    for (const it of items) {
      const q = parseFloat(it.quantity);
      const c = parseFloat(it.unitCost);
      const mt = parseFloat(it.manualTotal || '');
      if (it.isNew && !it.name.trim()) {
        setFormError('Completá el nombre de todos los productos nuevos.');
        return;
      }
      if (!Number.isFinite(q) || q <= 0) {
        setFormError(`Indicá una cantidad mayor a 0 para "${it.name || 'el producto'}".`);
        return;
      }
      if (it.sellByPieceVariableWeight) {
        const hasValidCost = Number.isFinite(c) && c >= 0;
        const hasValidManual = Number.isFinite(mt) && mt > 0;
        if (!hasValidCost && !hasValidManual) {
          setFormError(`Indicá el costo/kg o el total de compra para "${it.name || 'el producto'}".`);
          return;
        }
      } else if (!Number.isFinite(c) || c < 0) {
        setFormError(`Indicá un costo válido para "${it.name || 'el producto'}".`);
        return;
      }
    }

    setSaving(true);
    setFormError(null);
    try {
      const requestPayload = {
        supplierId,
        purchaseDate: purchaseDate ? new Date(`${purchaseDate}T12:00:00`).toISOString() : undefined,
        notes: notes.trim() || undefined,
        extraCosts: extraCostsNum,
        extraCostsNotes: extraCostsNotes.trim() || undefined,
        extraCostsSplitMode,
        items: items.map((i) => {
          const w = parseFloat(i.weightKg || '');
          const lineSub = computeLineSubtotal(i);
          const parsedCost = parseFloat(i.unitCost);
          return {
            ...(i.isNew
              ? {
                  newProduct: {
                    name: i.name.trim(),
                    sku: i.sku.trim() || undefined,
                    barcode: i.barcode.trim() || undefined,
                    categoryId: i.categoryId || null,
                    unit: i.unit,
                    salePrice: i.salePrice.trim() !== '' ? (parseFloat(i.salePrice) || 0) : undefined,
                    imageUrl: i.imageUrl || null,
                  },
                }
              : {
                  productId: i.productId,
                  imageUrl: i.imageUrl || undefined,
                }),
            unit: i.unit,
            quantity: parseFloat(i.quantity),
            ...(i.sellByPieceVariableWeight && Number.isFinite(w) && w > 0 ? { weightKg: w } : {}),
            unitCost: Number.isFinite(parsedCost) && parsedCost >= 0 ? parsedCost : 0,
            ...(i.sellByPieceVariableWeight && lineSub > 0 ? { lineTotal: lineSub } : {}),
            lotNumber: i.lotNumber.trim() || undefined,
            expiryDate: i.expiryDate ? new Date(`${i.expiryDate}T12:00:00`).toISOString() : undefined,
          };
        }),
        updateCostPrice: updateCost,
        recalculateSalePriceByMargin: recalcSalePrice,
        invoiceType: invoiceType || undefined,
        invoiceNumber: invoiceNumber.trim() || undefined,
        invoiceFileUrl: invoiceFileUrl || null,
        invoiceFileName: invoiceFileName || null,
        paymentStatus,
        paidAmount: paymentStatus === 'PARTIAL' ? (parseFloat(paidAmount) || 0) : undefined,
        dueDate: paymentStatus !== 'PAID' && dueDate ? dueDate : undefined,
      };
      if (editingPurchaseId) {
        await api.patch(`/purchases/${editingPurchaseId}`, requestPayload);
        setModal(false);
        setEditingPurchaseId(null);
        toast.success('Compra actualizada y stock/costos recalculados en Inventario');
      } else {
        await api.post('/purchases', requestPayload);
        setModal(false);
        clearPurchaseDraft();
        toast.success('Compra registrada y stock/costos actualizados en Inventario');
      }
      load();
    } catch (err: unknown) {
      setFormError(
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
        'Error al registrar compra.',
      );
    } finally {
      setSaving(false);
    }
  };

  const [productDropdownOpen, setProductDropdownOpen] = useState(false);

  const filteredProducts = products
    .filter((p) => {
      const q = productSearch.trim().toLowerCase();
      const matchesQ = !q ||
        p.name.toLowerCase().includes(q) ||
        (p.sku?.toLowerCase().includes(q) ?? false) ||
        (p.barcode?.toLowerCase().includes(q) ?? false);
      return matchesQ && !items.some((i) => !i.isNew && i.productId === p.id);
    })
    .sort((a, b) => {
      const aMatch = supplierId && a.defaultSupplierId === supplierId ? 0 : 1;
      const bMatch = supplierId && b.defaultSupplierId === supplierId ? 0 : 1;
      if (aMatch !== bMatch) return aMatch - bMatch;
      return a.name.localeCompare(b.name, 'es');
    })
    .slice(0, 15);

  if (!subscription?.hasSuppliers) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center max-w-xs space-y-3">
          <ShoppingBag className="w-12 h-12 text-ivory/20 mx-auto" />
          <p className="text-ivory/40 text-sm">El módulo de Compras no está habilitado en tu plan.</p>
        </div>
      </div>
    );
  }

  const fmtDate = (d: string) =>
    new Date(d).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' });

  return (
    <div className="h-full flex flex-col p-4 sm:p-6 gap-5">
      {/* ── Header ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 bg-gold/10 border border-gold/20 rounded-2xl flex items-center justify-center shrink-0">
            <ShoppingBag className="w-5 h-5 text-gold" />
          </div>
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-ivory truncate">Compras</h2>
            <p className="text-xs text-ivory/45">{purchases.length} órdenes registradas · Actualizan stock y costo real en Inventario</p>
          </div>
        </div>
        <button
          type="button"
          onClick={openModal}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 text-sm font-bold px-4 py-2.5 sm:py-2 rounded-xl bg-gold hover:bg-gold-light text-navy transition-colors shadow-sm shrink-0"
        >
          <Plus className="w-4 h-4" /> Nueva Compra
        </button>
      </div>

      {/* ── Borrador pendiente (si se cerró la orden sin terminar) ── */}
      {savedDraft && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-amber-500/10 border border-amber-500/35">
          <div className="flex items-center gap-3 min-w-0">
            <span className="px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-500/40 text-[10px] font-bold uppercase tracking-wider text-amber-300 shrink-0">
              Borrador
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-ivory truncate">
                Orden de compra sin terminar
                {savedDraft.supplierId && suppliers.find((s) => s.id === savedDraft.supplierId)
                  ? ` · ${suppliers.find((s) => s.id === savedDraft.supplierId)?.name}`
                  : ''}
              </p>
              <p className="text-[11px] text-ivory/55 truncate">
                {savedDraft.items.length} producto{savedDraft.items.length !== 1 ? 's' : ''}
                {savedDraft.invoiceNumber ? ` · Comp. ${savedDraft.invoiceNumber}` : ''}
                {' · '}Guardado automáticamente al cerrar
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={resumePurchaseDraft}
              className="px-3 py-1.5 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-bold transition-colors"
            >
              Continuar borrador
            </button>
            <button
              type="button"
              onClick={clearPurchaseDraft}
              className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-red-500/15 border border-ivory/15 hover:border-red-500/35 text-xs font-semibold text-ivory/65 hover:text-red-300 transition-colors"
            >
              Descartar
            </button>
          </div>
        </div>
      )}

      {/* ── Filtros: Proveedor y Fecha ── */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2">
        <div className="w-full sm:w-64">
          <CustomSelect
            value={filterSupplierId}
            onChange={setFilterSupplierId}
            searchable={suppliers.length > 5}
            options={[
              { value: '', label: 'Todos los proveedores' },
              ...suppliers.map((s) => ({ value: s.id, label: s.name })),
            ]}
            buttonClassName="!py-2 !px-3 !text-xs !rounded-xl !border-ivory/15"
          />
        </div>
        <div className="grid grid-cols-2 sm:flex sm:items-center gap-2">
          <div className="sm:w-40 min-w-0">
            <CustomDatePicker
              value={filterDateFrom}
              onChange={setFilterDateFrom}
              allowClear
              placeholder="Desde"
              buttonClassName="!py-2 !px-3 !rounded-xl !bg-navy-light"
            />
          </div>
          <div className="sm:w-40 min-w-0">
            <CustomDatePicker
              value={filterDateTo}
              onChange={setFilterDateTo}
              allowClear
              placeholder="Hasta"
              buttonClassName="!py-2 !px-3 !rounded-xl !bg-navy-light"
            />
          </div>
        </div>
        {hasActiveFilters && (
          <button
            type="button"
            onClick={() => {
              setFilterSupplierId('');
              setFilterDateFrom('');
              setFilterDateTo('');
            }}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/75 hover:text-ivory transition-colors"
          >
            <X className="w-3.5 h-3.5" /> Limpiar ({filteredPurchases.length}/{purchases.length})
          </button>
        )}
      </div>

      {/* ── List ── */}
      <div className="flex-1 overflow-y-auto space-y-2.5">
        {isLoading ? (
          <div className="flex items-center justify-center h-48">
            <div className="w-6 h-6 border-2 border-gold/30 border-t-gold rounded-full animate-spin" />
          </div>
        ) : filteredPurchases.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-48 gap-3 text-ivory/25">
            <ShoppingBag className="w-10 h-10" />
            <p className="text-sm">
              {hasActiveFilters ? 'No hay compras para los filtros seleccionados' : 'No hay compras registradas'}
            </p>
            {hasActiveFilters ? (
              <button
                type="button"
                onClick={() => {
                  setFilterSupplierId('');
                  setFilterDateFrom('');
                  setFilterDateTo('');
                }}
                className="text-xs text-gold hover:underline"
              >
                Ver todas las compras
              </button>
            ) : (
              <button type="button" onClick={openModal} className="text-xs text-gold hover:underline">
                Registrar primera compra
              </button>
            )}
          </div>
        ) : (
          filteredPurchases.map((p) => {
            const extraVal = Number(p.extraCosts ?? 0);
            const displayDate = p.purchaseDate || p.createdAt;
            return (
              <div key={p.id} className="bg-navy-light border border-ivory/15 rounded-2xl overflow-hidden">
                <button
                  type="button"
                  className="w-full flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-3 px-4 sm:px-5 py-3.5 hover:bg-white/5 transition-colors text-left"
                  onClick={() => setExpanded(expanded === p.id ? null : p.id)}
                >
                  <div className="flex items-start sm:items-center justify-between gap-3 min-w-0 flex-1">
                    <div className="flex items-center gap-3 text-left min-w-0 flex-1">
                      <div className="w-8 h-8 bg-gold/10 rounded-xl flex items-center justify-center shrink-0">
                        <ShoppingBag className="w-4 h-4 text-gold" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-ivory truncate">{p.supplier.name}</p>
                        <p className="text-xs text-ivory/45 flex items-center gap-1.5 flex-wrap">
                          <span className="inline-flex items-center gap-1">
                            <Calendar className="w-3 h-3 text-ivory/35 shrink-0" />
                            {fmtDate(displayDate)}
                          </span>
                          <span>·</span>
                          <span className="truncate">{p.user.name}</span>
                          {p.invoiceNumber && <span>· {p.invoiceType || 'Comp.'} {p.invoiceNumber}</span>}
                        </p>
                      </div>
                    </div>
                    <span className="sm:hidden text-ivory/45 pt-1 shrink-0">
                      {expanded === p.id ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </span>
                    <div className="hidden sm:flex items-center gap-2 ml-2 shrink-0">
                      <span className="text-[11px] bg-white/5 border border-ivory/15 text-ivory/70 px-2 py-0.5 rounded-lg">
                        {p.items.length} producto{p.items.length !== 1 ? 's' : ''}
                      </span>
                      {extraVal > 0 && (
                        <span className="inline-flex items-center gap-1 text-[11px] bg-sky-500/15 border border-sky-500/30 text-sky-300 px-2 py-0.5 rounded-lg">
                          <Truck className="w-3 h-3" /> +{fmt(extraVal)}
                        </span>
                      )}
                      {p.notes && <span className="text-xs text-ivory/35 italic truncate max-w-48">{p.notes}</span>}
                    </div>
                  </div>
                  <div className="flex items-center justify-between sm:justify-end gap-2 sm:gap-3 pt-2 border-t border-ivory/10 sm:pt-0 sm:border-t-0 shrink-0">
                    <div className="flex sm:hidden items-center gap-1.5 flex-wrap">
                      <span className="text-[11px] bg-white/5 border border-ivory/15 text-ivory/70 px-2 py-0.5 rounded-lg">
                        {p.items.length} prod.
                      </span>
                      {extraVal > 0 && (
                        <span className="inline-flex items-center gap-1 text-[11px] bg-sky-500/15 border border-sky-500/30 text-sky-300 px-2 py-0.5 rounded-lg">
                          <Truck className="w-3 h-3" /> +{fmt(extraVal)}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2.5 ml-auto sm:ml-0">
                      <span className="text-base font-bold text-gold tabular-nums">{fmt(p.total)}</span>
                      <span className="hidden sm:inline-flex text-ivory/40">
                        {expanded === p.id ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      </span>
                    </div>
                  </div>
                </button>

                {expanded === p.id && (
                  <div className="border-t border-ivory/10 px-4 sm:px-5 py-3.5 space-y-3">
                    {/* Acciones rápidas: grilla 2x2 prolija en mobile, fila derecha en desktop */}
                    <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center sm:justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => handleEditPurchase(p)}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 rounded-xl sm:rounded-lg bg-gold/15 hover:bg-gold/25 border border-gold/35 text-xs font-semibold text-gold transition-colors"
                      >
                        <Pencil className="w-3.5 h-3.5 shrink-0" /> Editar
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCopyAndEdit(p)}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 rounded-xl sm:rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/85 hover:text-gold transition-colors"
                      >
                        <Copy className="w-3.5 h-3.5 text-gold shrink-0" /> Copiar y editar
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRepeatExact(p)}
                        disabled={repeatingId === p.id}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 rounded-xl sm:rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-xs font-semibold text-emerald-300 transition-colors disabled:opacity-50"
                      >
                        <RotateCw className={`w-3.5 h-3.5 shrink-0 ${repeatingId === p.id ? 'animate-spin' : ''}`} />
                        {repeatingId === p.id ? 'Repitiendo...' : 'Repetir exacta'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeletePurchase(p)}
                        disabled={deletingId === p.id}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 rounded-xl sm:rounded-lg bg-red-500/10 hover:bg-red-500/15 border border-red-500/30 text-xs font-semibold text-red-400 transition-colors disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5 shrink-0" />
                        {deletingId === p.id ? 'Eliminando...' : 'Eliminar'}
                      </button>
                    </div>
                    {p.invoiceFileUrl && (
                      <div className="flex items-center justify-between gap-2 text-xs bg-white/[0.03] border border-ivory/15 rounded-xl px-3 py-2">
                        <span className="inline-flex items-center gap-1.5 text-ivory/80 truncate">
                          <FileText className="w-3.5 h-3.5 text-gold shrink-0" />
                          Factura adjunta: <strong className="truncate">{p.invoiceFileName || 'Comprobante'}</strong>
                        </span>
                        <a
                          href={p.invoiceFileUrl}
                          download={p.invoiceFileName || `factura-compra-${p.id.slice(-6)}`}
                          target="_blank"
                          rel="noreferrer"
                          className="shrink-0 px-2.5 py-1 rounded-lg bg-gold/15 hover:bg-gold/25 border border-gold/40 text-[11px] font-semibold text-gold transition-colors"
                        >
                          Ver / Descargar
                        </a>
                      </div>
                    )}
                    {extraVal > 0 && (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs bg-sky-500/10 border border-sky-500/25 rounded-xl px-3 py-2 text-sky-200">
                        <span className="inline-flex items-center gap-1.5">
                          <Truck className="w-3.5 h-3.5 text-sky-400" />
                          Costos extra: <strong>{fmt(extraVal)}</strong>
                          {p.extraCostsNotes ? ` (${p.extraCostsNotes})` : ''}
                        </span>
                        <span className="text-[11px] text-sky-300/75">
                          Prorrateo: {p.extraCostsSplitMode === 'PER_UNIT' ? 'por cantidad' : 'proporcional al monto'}
                        </span>
                      </div>
                    )}

                    {/* Vista Mobile (< sm): tarjetas compactas sin corte horizontal */}
                    <div className="sm:hidden space-y-2">
                      {p.items.map((it) => {
                        const u = it.product.sellByPieceVariableWeight ? 'pz' : (it.unit || it.product.unit || 'u');
                        return (
                          <div key={it.id} className="rounded-xl border border-ivory/10 bg-white/[0.02] p-3 space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                {it.product.imageUrl ? (
                                  <img src={it.product.imageUrl} alt={it.product.name} className="w-8 h-8 rounded-lg object-cover border border-ivory/15 shrink-0" />
                                ) : (
                                  <div className="w-8 h-8 rounded-lg bg-white/5 border border-ivory/10 flex items-center justify-center shrink-0">
                                    <Package className="w-3.5 h-3.5 text-ivory/30" />
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <p className="text-xs font-semibold text-ivory truncate">{it.product.name}</p>
                                  <p className="text-[11px] text-ivory/55 tabular-nums">
                                    {formatStockWithUnit(it.quantity, u)} × {fmt(it.unitCost)}{u !== 'u' ? ` /${u}` : ''}
                                  </p>
                                </div>
                              </div>
                              <span className="text-xs font-bold text-ivory tabular-nums shrink-0">{fmt(it.subtotal)}</span>
                            </div>
                            {(it.lotNumber || it.expiryDate) && (
                              <p className="text-[10px] text-ivory/50">
                                {it.lotNumber && <span className="font-mono">Lote {it.lotNumber}</span>}
                                {it.lotNumber && it.expiryDate && ' · '}
                                {it.expiryDate && <span>Vto. {fmtDate(it.expiryDate)}</span>}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* Vista Desktop (sm+): tabla con scroll propio y padding uniforme */}
                    <div className="hidden sm:block overflow-x-auto rounded-xl border border-ivory/10">
                      <table className="w-full text-xs sm:text-sm border-collapse">
                        <thead>
                          <tr className="text-[11px] text-ivory/45 uppercase border-b border-ivory/10 bg-white/[0.02]">
                            <th className="text-left px-3 py-2.5">Producto</th>
                            <th className="text-center px-3 py-2.5">Cantidad</th>
                            <th className="text-left px-3 py-2.5">Lote / Vto.</th>
                            <th className="text-right px-3 py-2.5">Costo base</th>
                            {extraVal > 0 && <th className="text-right px-3 py-2.5">Costo real</th>}
                            <th className="text-right px-3 py-2.5">Subtotal</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-ivory/5">
                          {p.items.map((it) => {
                            const u = it.product.sellByPieceVariableWeight ? 'pz' : (it.unit || it.product.unit || 'u');
                            return (
                              <tr key={it.id}>
                                <td className="px-3 py-2.5">
                                  <div className="flex items-center gap-2.5">
                                    {it.product.imageUrl ? (
                                      <img src={it.product.imageUrl} alt={it.product.name} className="w-8 h-8 rounded-lg object-cover border border-ivory/15 shrink-0" />
                                    ) : (
                                      <div className="w-8 h-8 rounded-lg bg-white/5 border border-ivory/10 flex items-center justify-center shrink-0">
                                        <Package className="w-3.5 h-3.5 text-ivory/30" />
                                      </div>
                                    )}
                                    <div>
                                      <p className="text-ivory font-medium">{it.product.name}</p>
                                      {it.product.sku && <p className="text-[10px] text-ivory/35 font-mono">{it.product.sku}</p>}
                                    </div>
                                  </div>
                                </td>
                                <td className="px-3 py-2.5 text-center text-ivory/75 tabular-nums whitespace-nowrap">
                                  {formatStockWithUnit(it.quantity, u)}
                                </td>
                                <td className="px-3 py-2.5 text-xs text-ivory/55 whitespace-nowrap">
                                  {it.lotNumber && <span className="font-mono text-ivory/75">Lote {it.lotNumber}</span>}
                                  {it.lotNumber && it.expiryDate && ' · '}
                                  {it.expiryDate && <span>Vto. {fmtDate(it.expiryDate)}</span>}
                                  {!it.lotNumber && !it.expiryDate && <span className="text-ivory/25">—</span>}
                                </td>
                                <td className="px-3 py-2.5 text-right text-ivory/70 tabular-nums whitespace-nowrap">
                                  {fmt(it.unitCost)}{u !== 'u' ? ` /${u}` : ''}
                                </td>
                                {extraVal > 0 && (
                                  <td className="px-3 py-2.5 text-right font-semibold text-emerald-400 tabular-nums whitespace-nowrap">
                                    {fmt(it.effectiveUnitCost ?? it.unitCost)}{u !== 'u' ? ` /${u}` : ''}
                                  </td>
                                )}
                                <td className="px-3 py-2.5 text-right font-semibold text-ivory tabular-nums whitespace-nowrap">
                                  {fmt(it.subtotal)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* ── New purchase modal ── */}
      {modal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/65 backdrop-blur-sm"
          onClick={closeModalWithAutoDraft}
        >
          <div
            className="bg-navy border border-ivory/15 rounded-2xl shadow-2xl w-full max-w-4xl h-[90dvh] sm:h-[680px] max-h-[92dvh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header + 3 Pestañas */}
            <div className="px-5 pt-4 pb-3 border-b border-ivory/10 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-ivory">
                    {editingPurchaseId ? 'Editar Orden de Compra' : 'Nueva Orden de Compra'}
                  </h3>
                  <p className="text-xs text-ivory/45 mt-0.5">
                    {editingPurchaseId
                      ? 'Al guardar, se ajusta automáticamente el stock y el costo en Inventario.'
                      : 'Cargá datos del proveedor, productos y costos extra en pestañas ordenadas.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closeModalWithAutoDraft}
                  className="p-1.5 text-ivory/40 hover:text-ivory hover:bg-white/5 rounded-xl"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-3 gap-2 sm:flex sm:items-center sm:gap-6">
                {([
                  { id: 'info' as const,   label: '1. Datos y Comprobante', shortLabel: '1. Datos' },
                  { id: 'items' as const,  label: `2. Productos (${items.length})`, shortLabel: `2. Productos (${items.length})` },
                  { id: 'extras' as const, label: extraCostsNum > 0 ? `3. Costos extra (${fmt(extraCostsNum)})` : '3. Costos extra', shortLabel: extraCostsNum > 0 ? `3. Costos (${fmt(extraCostsNum)})` : '3. Costos' },
                ]).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setPurchaseTab(t.id)}
                    className={`pb-1.5 text-xs font-semibold border-b-2 transition-colors text-center sm:text-left whitespace-nowrap ${
                      purchaseTab === t.id
                        ? 'border-gold text-ivory'
                        : 'border-transparent text-ivory/45 hover:text-ivory/80'
                    }`}
                  >
                    <span className="sm:hidden">{t.shortLabel}</span>
                    <span className="hidden sm:inline">{t.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
              {purchaseTab === 'info' && (<>
              {/* Fila 1: Proveedor (+ alta inline) + Fecha de compra + Notas */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] font-medium text-ivory/55">Proveedor *</label>
                    {suppliers.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowNewSupplier(true)}
                        className="text-[11px] font-semibold text-gold hover:underline"
                      >
                        + Nuevo
                      </button>
                    )}
                  </div>
                  {suppliers.length === 0 ? (
                    <button
                      type="button"
                      onClick={() => setShowNewSupplier(true)}
                      className="w-full inline-flex items-center justify-center gap-1.5 bg-gold/15 hover:bg-gold/25 border border-gold/45 text-gold text-xs font-bold rounded-xl px-3 py-2.5 transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Cargar primer proveedor
                    </button>
                  ) : (
                    <CustomSelect
                      value={supplierId}
                      onChange={setSupplierId}
                      searchable={suppliers.length > 5}
                      searchPlaceholder="Buscar proveedor..."
                      placeholder="Elegí un proveedor..."
                      options={suppliers.map((s) => ({ value: s.id, label: s.name }))}
                      buttonClassName="!py-2.5 !text-xs !rounded-xl"
                    />
                  )}
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-ivory/55 mb-1">Fecha de compra *</label>
                  <CustomDatePicker
                    value={purchaseDate}
                    onChange={setPurchaseDate}
                    buttonClassName="!py-2.5 !bg-navy-light"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-ivory/55 mb-1">Notas <span className="text-ivory/30">(opc.)</span></label>
                  <input
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Observaciones..."
                    className="w-full bg-navy-light border border-ivory/15 focus:border-gold/50 text-ivory placeholder-ivory/25 text-xs rounded-xl px-3 py-2.5 outline-none"
                  />
                </div>
              </div>

              {/* Fila 2: Comprobante + Adjunto factura (imagen o PDF) + Pago */}
              <div className="space-y-2.5 bg-white/[0.02] border border-ivory/10 rounded-xl p-3">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div>
                    <label className="block text-[10px] text-ivory/50 mb-1">Comprobante</label>
                    <CustomSelect
                      value={invoiceType}
                      onChange={(val) => setInvoiceType(val as '' | 'FA' | 'FB' | 'FC' | 'REMITO')}
                      options={[
                        { value: '', label: 'Sin factura (no fiscal)' },
                        { value: 'FA', label: 'Factura A (IVA Crédito)' },
                        { value: 'FB', label: 'Factura B (fiscal)' },
                        { value: 'FC', label: 'Factura C (fiscal)' },
                        { value: 'REMITO', label: 'Remito (no fiscal)' },
                      ]}
                      buttonClassName="!py-1.5 !px-2.5 !text-xs !rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-ivory/50 mb-1">N° Comprobante</label>
                    <input
                      value={invoiceNumber}
                      onChange={(e) => setInvoiceNumber(e.target.value)}
                      placeholder="0001-00012345"
                      className="w-full bg-navy-light border border-ivory/15 rounded-lg px-2.5 py-1.5 text-xs font-mono text-ivory placeholder-ivory/25 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-ivory/50 mb-1">Estado de pago</label>
                    <CustomSelect
                      value={paymentStatus}
                      onChange={(val) => setPaymentStatus(val as 'PAID' | 'PARTIAL' | 'UNPAID')}
                      options={[
                        { value: 'PAID', label: 'Pagada' },
                        { value: 'PARTIAL', label: 'Pago parcial' },
                        { value: 'UNPAID', label: 'Cuenta corriente' },
                      ]}
                      buttonClassName="!py-1.5 !px-2.5 !text-xs !rounded-lg"
                    />
                  </div>
                  {paymentStatus === 'PARTIAL' ? (
                    <div>
                      <label className="block text-[10px] text-ivory/50 mb-1">Monto abonado ($)</label>
                      <DecimalInput
                        min={0}
                        step="any"
                        value={paidAmount}
                        onChange={(e) => setPaidAmount(e.target.value)}
                        placeholder="0"
                        className="w-full bg-navy-light border border-ivory/15 rounded-lg px-2.5 py-1.5 text-xs tabular-nums text-ivory outline-none"
                      />
                    </div>
                  ) : paymentStatus === 'UNPAID' ? (
                    <div>
                      <label className="block text-[10px] text-ivory/50 mb-1">Vencimiento pago</label>
                      <CustomDatePicker
                        value={dueDate}
                        onChange={setDueDate}
                        allowClear
                        buttonClassName="!py-1.5 !px-2.5 !rounded-lg !bg-navy-light"
                      />
                    </div>
                  ) : (
                    <div className="flex items-end pb-1">
                      <span className="text-[11px] text-emerald-400/80">Cancelada al contado</span>
                    </div>
                  )}
                </div>

                {/* Adjuntar factura (imagen o PDF) */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-ivory/10">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileText className="w-3.5 h-3.5 text-gold shrink-0" />
                    {invoiceFileUrl ? (
                      <span className="text-xs text-ivory/85 truncate">
                        Factura adjunta: <strong>{invoiceFileName}</strong>
                      </span>
                    ) : (
                      <span className="text-xs text-ivory/50">Adjuntar factura del proveedor (imagen o PDF, opc.)</span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {invoiceFileUrl && (
                      <button
                        type="button"
                        onClick={() => { setInvoiceFileUrl(''); setInvoiceFileName(''); }}
                        className="px-2 py-1 rounded-lg text-[11px] text-red-400 hover:bg-red-500/10 transition-colors"
                      >
                        Quitar
                      </button>
                    )}
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/85 cursor-pointer transition-colors">
                      <Upload className="w-3.5 h-3.5 text-gold" />
                      {invoiceFileUrl ? 'Cambiar archivo' : 'Subir factura'}
                      <input
                        type="file"
                        accept="image/*,application/pdf,.pdf"
                        onChange={handleInvoiceFileUpload}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>
              </div>
              </>)}

              {purchaseTab === 'items' && (<>
              {/* Buscador + Botón "+ Producto nuevo" */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-ivory">Productos de la compra ({items.length})</label>
                  <button
                    type="button"
                    onClick={() => openNewProductModal()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gold/15 hover:bg-gold/25 border border-gold/40 text-xs font-semibold text-gold transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" /> Producto nuevo
                  </button>
                </div>

                <div className="relative">
                  <MarqueeInput
                    value={productSearch}
                    onFocus={() => setProductDropdownOpen(true)}
                    onBlur={() => setTimeout(() => setProductDropdownOpen(false), 180)}
                    onChange={(e) => { setProductSearch(e.target.value); setProductDropdownOpen(true); }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && productSearch.trim()) {
                        e.preventDefault();
                        handlePurchaseBarcodeScan(productSearch);
                      }
                    }}
                    placeholder="Elegir producto del inventario o escanear código de barras..."
                    className="bg-navy-light border border-ivory/15 focus:border-gold/50 text-ivory text-xs rounded-xl py-2.5 outline-none"
                  />
                  {(productDropdownOpen || productSearch.trim().length > 0) && (
                    <div className="absolute left-0 right-0 top-full mt-1 bg-navy-light border border-ivory/20 rounded-xl shadow-2xl z-30 overflow-hidden divide-y divide-ivory/10 max-h-60 overflow-y-auto">
                      {filteredProducts.map((p) => {
                        const unitBadge = p.sellByPieceVariableWeight ? 'Pieza (se vende por kg)' : (p.unit || 'u');
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => addExistingItem(p)}
                            className="w-full flex items-center justify-between gap-3 px-3.5 py-2 text-left hover:bg-white/10 transition-colors"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              {p.imageUrl ? (
                                <img src={p.imageUrl} alt={p.name} className="w-7 h-7 rounded-md object-cover shrink-0" />
                              ) : (
                                <Package className="w-4 h-4 text-ivory/30 shrink-0" />
                              )}
                              <div className="min-w-0">
                                <p className="text-xs font-medium text-ivory truncate">{p.name}</p>
                                <p className="text-[10px] text-ivory/50 truncate">
                                  {p.category?.name ? `${p.category.name} · ` : ''}{p.sku ? `${p.sku} · ` : ''}{unitBadge}
                                  {p.stock != null ? ` · Stock: ${p.stock} ${p.sellByPieceVariableWeight ? 'pzas' : (p.unit || 'u')}` : ''}
                                </p>
                              </div>
                            </div>
                            <span className="text-xs text-gold font-semibold tabular-nums shrink-0">
                              {p.costPrice ? `Costo ${fmt(p.costPrice)}` : fmt(p.price)}
                            </span>
                          </button>
                        );
                      })}
                      {productSearch.trim().length > 0 && (
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => openNewProductModal({ name: productSearch.trim() })}
                          className="w-full flex items-center gap-2 px-3.5 py-2.5 text-left text-xs font-semibold text-gold hover:bg-gold/10 transition-colors"
                        >
                          <Plus className="w-3.5 h-3.5" /> Crear producto nuevo &ldquo;{productSearch.trim()}&rdquo;
                        </button>
                      )}
                      {filteredProducts.length === 0 && productSearch.trim().length === 0 && (
                        <p className="px-3.5 py-3 text-xs text-ivory/45 text-center">
                          No hay más productos en inventario. Tocá &ldquo;+ Producto nuevo&rdquo; para cargar uno.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Lista de ítems agregados */}
              {items.length === 0 ? (
                <div className="rounded-xl border border-dashed border-ivory/15 bg-white/[0.015] px-4 py-8 text-center space-y-1">
                  <p className="text-xs font-medium text-ivory/65">Todavía no agregaste productos a esta orden.</p>
                  <p className="text-[11px] text-ivory/45">
                    Buscá un producto del inventario arriba o tocá <strong className="text-gold">+ Producto nuevo</strong> para registrarlo.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {items.map((it, idx) => {
                    const q = parseFloat(it.quantity) || 0;
                    const w = parseFloat(it.weightKg || '') || 0;
                    const c = parseFloat(it.unitCost) || 0;
                    const lineSub = computeLineSubtotal(it);
                    const effCost = effectiveCostsByKey[it.key] ?? c;
                    const isFractional = it.unit !== 'u' && it.unit !== 'pz';
                    const catName =
                      it.categoryName ||
                      categories.find((cat) => cat.id === it.categoryId)?.name ||
                      products.find((p) => p.id === it.productId)?.category?.name ||
                      null;

                    return (
                      <div key={it.key} className="rounded-xl border border-ivory/15 bg-white/[0.025] p-3 space-y-2.5">
                        {/* Cabecera de la línea: Foto + Nombre/Categoría/Unidad + Quitar */}
                        <div className="flex items-start gap-3">
                          <label className="relative w-12 h-12 rounded-xl bg-navy-light border border-ivory/15 hover:border-gold/50 overflow-hidden flex items-center justify-center cursor-pointer shrink-0 group" title="Subir o cambiar foto del producto">
                            {it.imageUrl ? (
                              <img src={it.imageUrl} alt={it.name || 'Foto'} className="w-full h-full object-cover" />
                            ) : (
                              <Camera className="w-4 h-4 text-ivory/35 group-hover:text-gold transition-colors" />
                            )}
                            <input
                              type="file"
                              accept="image/*"
                              onChange={(e) => handleItemPhoto(idx, e)}
                              className="hidden"
                            />
                          </label>

                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="text-xs font-semibold text-ivory">{it.name}</p>
                              {it.sku && <span className="text-[10px] font-mono text-ivory/40">{it.sku}</span>}
                              {catName && (
                                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-white/5 border border-ivory/15 text-ivory/75">
                                  {catName}
                                </span>
                              )}
                              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-gold/10 border border-gold/25 text-gold">
                                {it.sellByPieceVariableWeight ? 'Pieza (se compra en piezas)' : `Unidad: ${it.unit}`}
                              </span>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => removeItem(idx)}
                            className="p-1.5 text-ivory/35 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors shrink-0"
                            title="Quitar producto"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        {/* Campos: para Pieza (Cantidad, Peso kg opc., Costo/kg, Total auto/manual) + Lote/Venc. */}
                        {it.sellByPieceVariableWeight ? (
                          <div className="space-y-2">
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                              <div>
                                <label className="block text-[10px] text-ivory/50 mb-0.5">Cantidad (piezas)</label>
                                <DecimalInput
                                  min={0}
                                  allowDecimals={false}
                                  inputMode="numeric"
                                  value={it.quantity}
                                  onChange={(e) => updateItemField(idx, 'quantity', e.target.value)}
                                  className="w-full bg-navy-light border border-ivory/15 focus:border-gold rounded-lg px-2.5 py-1.5 text-xs tabular-nums text-ivory outline-none"
                                />
                              </div>

                              <div>
                                <label className="block text-[10px] text-ivory/50 mb-0.5">Peso total kg (opc.)</label>
                                <DecimalInput
                                  min={0}
                                  step="any"
                                  inputMode="decimal"
                                  value={it.weightKg ?? ''}
                                  onChange={(e) => {
                                    const nextW = e.target.value;
                                    const parsedW = parseFloat(nextW);
                                    const parsedMt = parseFloat(it.manualTotal || '');
                                    const parsedC = parseFloat(it.unitCost);
                                    setItems((prev) =>
                                      prev.map((row, i) => {
                                        if (i !== idx) return row;
                                        if (Number.isFinite(parsedW) && parsedW > 0) {
                                          if (Number.isFinite(parsedC) && parsedC > 0) {
                                            return { ...row, weightKg: nextW, manualTotal: '' };
                                          }
                                          if (Number.isFinite(parsedMt) && parsedMt > 0) {
                                            return {
                                              ...row,
                                              weightKg: nextW,
                                              unitCost: String(Math.round((parsedMt / parsedW) * 100) / 100),
                                            };
                                          }
                                        }
                                        return { ...row, weightKg: nextW };
                                      }),
                                    );
                                  }}
                                  placeholder="Ej: 78.5"
                                  className="w-full bg-navy-light border border-ivory/15 focus:border-gold rounded-lg px-2.5 py-1.5 text-xs tabular-nums text-ivory outline-none"
                                />
                              </div>

                              <div>
                                <label className="block text-[10px] text-ivory/50 mb-0.5">Costo / kg ($)</label>
                                <DecimalInput
                                  min={0}
                                  step="any"
                                  inputMode="decimal"
                                  value={it.unitCost}
                                  onChange={(e) => {
                                    const nextC = e.target.value;
                                    setItems((prev) =>
                                      prev.map((row, i) =>
                                        i === idx
                                          ? { ...row, unitCost: nextC, ...(parseFloat(row.weightKg || '') > 0 ? { manualTotal: '' } : {}) }
                                          : row,
                                      ),
                                    );
                                  }}
                                  placeholder="0"
                                  className="w-full bg-navy-light border border-ivory/15 focus:border-gold rounded-lg px-2.5 py-1.5 text-xs tabular-nums text-ivory outline-none"
                                />
                              </div>

                              <div>
                                <label className="block text-[10px] text-ivory/50 mb-0.5">
                                  Total compra ($) {w > 0 && c > 0 ? '· auto' : '· manual'}
                                </label>
                                <DecimalInput
                                  min={0}
                                  step="any"
                                  inputMode="decimal"
                                  value={w > 0 && c > 0 ? String(Math.round(w * c * 100) / 100) : (it.manualTotal ?? '')}
                                  onChange={(e) => {
                                    const nextMt = e.target.value;
                                    const parsedMt = parseFloat(nextMt);
                                    setItems((prev) =>
                                      prev.map((row, i) => {
                                        if (i !== idx) return row;
                                        const rowW = parseFloat(row.weightKg || '');
                                        if (Number.isFinite(rowW) && rowW > 0 && Number.isFinite(parsedMt) && parsedMt > 0) {
                                          return {
                                            ...row,
                                            manualTotal: nextMt,
                                            unitCost: String(Math.round((parsedMt / rowW) * 100) / 100),
                                          };
                                        }
                                        return { ...row, manualTotal: nextMt };
                                      }),
                                    );
                                  }}
                                  placeholder="Total factura"
                                  className="w-full bg-navy-light border border-gold/30 focus:border-gold rounded-lg px-2.5 py-1.5 text-xs font-bold tabular-nums text-ivory outline-none"
                                />
                              </div>
                            </div>

                            {w > 0 && q > 0 && (
                              <div className="px-2.5 py-1 rounded-lg bg-sky-500/10 border border-sky-500/25 text-[11px] text-sky-400 font-medium tabular-nums">
                                Promedio comprado: <strong>~{(w / q).toFixed(2)} kg/pz</strong> · Habilita doble verificación de peso en Depósito
                              </div>
                            )}

                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <label className="block text-[10px] text-ivory/45 mb-0.5">Lote (opc.)</label>
                                <input
                                  value={it.lotNumber}
                                  onChange={(e) => updateItemField(idx, 'lotNumber', e.target.value)}
                                  placeholder="Ej: L-2409"
                                  className="w-full bg-navy-light border border-ivory/15 rounded-lg px-2.5 py-1.5 text-xs font-mono text-ivory placeholder-ivory/25 outline-none"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] text-ivory/45 mb-0.5">Vencimiento (opc.)</label>
                                <CustomDatePicker
                                  value={it.expiryDate}
                                  onChange={(v) => updateItemField(idx, 'expiryDate', v)}
                                  allowClear
                                  placeholder="Sin venc."
                                  buttonClassName="!py-1.5 !px-2 !rounded-lg !bg-navy-light"
                                />
                              </div>
                            </div>
                          </div>
                        ) : (
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          <div>
                            <label className="block text-[10px] text-ivory/45 mb-0.5">
                              {scaleEnabled ? `Cantidad (${it.unit})` : 'Cantidad'}
                            </label>
                            <DecimalInput
                              min={0}
                              allowDecimals={Boolean(scaleEnabled && isFractional)}
                              inputMode={!isFractional ? 'numeric' : 'decimal'}
                              value={it.quantity}
                              onChange={(e) => updateItemField(idx, 'quantity', e.target.value)}
                              className="w-full bg-navy-light border border-ivory/15 focus:border-gold/50 rounded-lg px-2.5 py-1.5 text-xs tabular-nums text-ivory outline-none"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] text-ivory/45 mb-0.5">
                              {scaleEnabled && isFractional ? `Costo / ${it.unit} ($)` : 'Costo unit. ($)'}
                            </label>
                            <DecimalInput
                              min={0}
                              step="any"
                              inputMode="decimal"
                              value={it.unitCost}
                              onChange={(e) => updateItemField(idx, 'unitCost', e.target.value)}
                              placeholder="0"
                              className="w-full bg-navy-light border border-ivory/15 focus:border-gold/50 rounded-lg px-2.5 py-1.5 text-xs tabular-nums text-ivory outline-none"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] text-ivory/45 mb-0.5">Lote (opc.)</label>
                            <input
                              value={it.lotNumber}
                              onChange={(e) => updateItemField(idx, 'lotNumber', e.target.value)}
                              placeholder="Ej: L-2409"
                              className="w-full bg-navy-light border border-ivory/15 rounded-lg px-2.5 py-1.5 text-xs font-mono text-ivory placeholder-ivory/25 outline-none"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] text-ivory/45 mb-0.5">Vencimiento (opc.)</label>
                            <CustomDatePicker
                              value={it.expiryDate}
                              onChange={(v) => updateItemField(idx, 'expiryDate', v)}
                              allowClear
                              placeholder="Sin venc."
                              buttonClassName="!py-1.5 !px-2 !rounded-lg !bg-navy-light"
                            />
                          </div>
                        </div>
                        )}

                        {/* Aviso en vivo si cambió el costo respecto al costo actual en Inventario */}
                        {(() => {
                          const catalogProd = it.productId ? products.find((pr) => pr.id === it.productId) : null;
                          const prevCost = catalogProd?.costPrice != null && catalogProd.costPrice !== ''
                            ? parseFloat(catalogProd.costPrice)
                            : 0;
                          if (!prevCost || prevCost <= 0 || c <= 0 || Math.abs(c - prevCost) < 0.01) return null;
                          const diffPct = Math.round(((c - prevCost) / prevCost) * 1000) / 10;
                          const isUp = c > prevCost;
                          return (
                            <div
                              className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium tabular-nums ${
                                isUp
                                  ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                                  : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                              }`}
                            >
                              Costo anterior: <strong>{fmt(prevCost)}</strong> → Nuevo: <strong>{fmt(c)}</strong>{' '}
                              ({diffPct > 0 ? `+${diffPct}%` : `${diffPct}%`})
                              {it.sellByPieceVariableWeight && (
                                <span className="opacity-85"> · Recordá revisar el Precio base /kg en Listas de Precios</span>
                              )}
                            </div>
                          );
                        })()}

                        {/* Pie de línea: Subtotal + Costo real prorrateado */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-ivory/10 text-[11px]">
                          <span className="text-ivory/50 tabular-nums">
                            Subtotal: <strong className="text-ivory">{fmt(lineSub)}</strong>
                          </span>
                          {extraCostsNum > 0 && (
                            <span className="text-emerald-400 tabular-nums font-medium">
                              Costo real puesto en local: <strong>{fmt(effCost)} / {it.sellByPieceVariableWeight ? 'kg' : it.unit}</strong>
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              </>)}

              {purchaseTab === 'extras' && (<>
              {/* Costos extra (Envío / Flete / Otros gastos) */}
              <div className="rounded-xl border border-sky-500/25 bg-sky-500/[0.06] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-ivory flex items-center gap-1.5">
                    <Truck className="w-3.5 h-3.5 text-sky-400" />
                    Costos extra de la compra (envío, flete, embalaje)
                  </span>
                  <span className="text-[10px] text-ivory/45">Se prorratea en el costo real</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[10px] text-ivory/50 mb-1">Monto extra ($)</label>
                    <DecimalInput
                      min={0}
                      step="any"
                      value={extraCosts}
                      onChange={(e) => setExtraCosts(e.target.value)}
                      placeholder="0"
                      className="w-full bg-navy-light border border-ivory/15 focus:border-sky-400/60 rounded-lg px-3 py-1.5 text-xs tabular-nums text-ivory outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-ivory/50 mb-1">Detalle (opcional)</label>
                    <input
                      value={extraCostsNotes}
                      onChange={(e) => setExtraCostsNotes(e.target.value)}
                      placeholder="Ej: Flete + Embalaje"
                      className="w-full bg-navy-light border border-ivory/15 rounded-lg px-3 py-1.5 text-xs text-ivory placeholder-ivory/25 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-ivory/50 mb-1">Cómo prorratear</label>
                    <CustomSelect
                      value={extraCostsSplitMode}
                      onChange={(val) => setExtraCostsSplitMode(val as 'PROPORTIONAL' | 'PER_UNIT')}
                      options={[
                        { value: 'PROPORTIONAL', label: 'Proporcional al monto' },
                        { value: 'PER_UNIT', label: 'Por cantidad / unidad' },
                      ]}
                      buttonClassName="!py-1.5 !px-2.5 !text-xs !rounded-lg"
                    />
                  </div>
                </div>
              </div>

              {/* Checkboxes actualizar costo y margen */}
              <div className="space-y-2">
                <label className="flex items-center gap-2 text-xs text-ivory/75 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={updateCost}
                    onChange={(e) => setUpdateCost(e.target.checked)}
                    className="accent-gold rounded"
                  />
                  Actualizar el costo unitario en Inventario con el costo real de esta compra
                </label>
                <label className="flex items-center gap-2 text-xs text-ivory/75 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={recalcSalePrice}
                    onChange={(e) => setRecalcSalePrice(e.target.checked)}
                    className="accent-gold rounded"
                  />
                  Recalcular automáticamente el precio de venta manteniendo el margen actual de cada producto
                </label>
              </div>

              {items.length > 0 && extraCostsNum > 0 && (
                <div className="rounded-xl border border-ivory/10 bg-white/[0.02] p-3 space-y-1.5">
                  <p className="text-[11px] font-semibold text-ivory/65">Vista previa de costo real por producto:</p>
                  {items.map((it) => (
                    <div key={it.key} className="flex items-center justify-between text-xs">
                      <span className="text-ivory/80 truncate pr-2">{it.name || 'Producto nuevo'}</span>
                      <span className="font-semibold text-emerald-400 tabular-nums shrink-0">
                        {fmt(effectiveCostsByKey[it.key] ?? (parseFloat(it.unitCost) || 0))} / {it.unit}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              </>)}

              {formError && (
                <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/25 rounded-xl px-3.5 py-2">
                  {formError}
                </p>
              )}
            </div>

            {/* Modal Footer */}
            <div className="px-5 py-3.5 border-t border-ivory/10 flex flex-wrap items-center justify-between gap-3 bg-white/[0.01]">
              <div className="text-xs space-y-0.5 tabular-nums">
                <p className="text-ivory/50">
                  Mercadería: <span className="text-ivory/80 font-medium">{fmt(itemsSubtotal)}</span>
                  {extraCostsNum > 0 && <> · Extra: <span className="text-sky-300 font-medium">{fmt(extraCostsNum)}</span></>}
                </p>
                <p className="text-sm font-bold text-gold">Total orden: {fmt(grandTotal)}</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={closeModalWithAutoDraft}
                  className="px-4 py-2 text-xs font-medium text-ivory/65 hover:text-ivory bg-white/5 hover:bg-white/10 border border-ivory/15 rounded-xl transition-colors"
                >
                  Cancelar
                </button>
                {purchaseTab === 'info' && items.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => setPurchaseTab('items')}
                    className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-bold rounded-xl bg-gold hover:bg-gold-light text-navy transition-colors"
                  >
                    Siguiente: Productos →
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleSubmit}
                    disabled={saving || items.length === 0}
                    className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-bold rounded-xl bg-gold hover:bg-gold-light text-navy transition-colors disabled:opacity-45"
                  >
                    <Check className="w-4 h-4" />
                    {saving ? 'Guardando...' : editingPurchaseId ? 'Guardar cambios' : 'Registrar compra'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
      {showNewSupplier && (
        <QuickSupplierModal
          onClose={() => setShowNewSupplier(false)}
          onCreated={(sup) => {
            setSuppliers((prev) => [...prev, { id: sup.id, name: sup.name }].sort((a, b) => a.name.localeCompare(b.name)));
            setSupplierId(sup.id);
          }}
        />
      )}
      {newProductModalOpen && (
        <ProductFormModal
          editMode={false}
          quickPurchaseMode
          singularLabel="Producto"
          isGastroSuppliesOnly={false}
          isAdmin={isAdmin}
          tenant={tenant}
          form={newProductForm}
          setForm={setNewProductForm}
          categories={categories}
          suppliers={suppliers}
          priceLists={[]}
          availableTags={availableTags}
          newTagInput={newTagInput}
          setNewTagInput={setNewTagInput}
          savingTags={false}
          onAddCustomTag={() => {
            const clean = newTagInput.trim();
            if (!clean) return;
            setLocalCustomTags((prev) => (prev.includes(clean) ? prev : [...prev, clean]));
            setNewProductForm((f) => ({
              ...f,
              menuTags: f.menuTags.includes(clean) ? f.menuTags : [...f.menuTags, clean],
            }));
            setNewTagInput('');
          }}
          onRemoveCustomTag={(tag) => {
            setLocalCustomTags((prev) => prev.filter((t) => t !== tag));
            setNewProductForm((f) => ({ ...f, menuTags: f.menuTags.filter((t) => t !== tag) }));
          }}
          onPhotoUpload={handleNewProductPhotoUpload}
          onOpenCrop={() => {}}
          onOpenCategories={() => setQuickCatModalOpen(true)}
          onOpenPriceLists={() => {}}
          onSave={handleSaveNewProduct}
          onClose={() => setNewProductModalOpen(false)}
          saving={savingNewProduct}
          formError={newProductError}
          autoFocusName
        />
      )}
      {quickCatModalOpen && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/65 backdrop-blur-sm" onClick={() => setQuickCatModalOpen(false)} />
          <div className="relative w-full max-w-sm bg-navy border border-ivory/15 rounded-2xl p-5 shadow-2xl space-y-3.5">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold text-ivory">Nueva categoría</h4>
              <button
                type="button"
                onClick={() => setQuickCatModalOpen(false)}
                className="p-1 text-ivory/40 hover:text-ivory rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              autoFocus
              value={quickCatName}
              onChange={(e) => setQuickCatName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleCreateQuickCategory();
                }
              }}
              placeholder="Ej: Fiambres, Lácteos, Bebidas..."
              className="w-full bg-navy-light border border-ivory/15 focus:border-gold/50 text-ivory placeholder-ivory/30 text-sm rounded-xl px-3 py-2 outline-none"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setQuickCatModalOpen(false)}
                className="px-3.5 py-1.5 text-xs font-medium text-ivory/65 hover:text-ivory bg-white/5 hover:bg-white/10 border border-ivory/15 rounded-xl transition-colors"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={savingQuickCat || !quickCatName.trim()}
                onClick={handleCreateQuickCategory}
                className="px-4 py-1.5 text-xs font-bold rounded-xl bg-gold hover:bg-gold-light text-navy transition-colors disabled:opacity-45"
              >
                {savingQuickCat ? 'Creando...' : 'Crear'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
