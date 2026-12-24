'use client';

import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  UtensilsCrossed, QrCode, RefreshCw, CheckCircle2, ChefHat,
  Bell, DollarSign, ExternalLink, Copy, Download, XCircle, Loader2,
  Plus, Pencil, Trash2, Upload, Maximize2, Minimize2, Clock, X, Info, Settings, ArrowRight, ArrowLeft,
  Palette, MapPin, Phone, Image as ImageIcon, Save, Crop, Search, ArrowUpDown, GripVertical, Percent, Tag, LayoutGrid, List,
} from 'lucide-react';
import Link from 'next/link';
import { toast } from 'sonner';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { clsx } from 'clsx';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { useRealtime } from '@/context/RealtimeContext';
import { CustomSelect } from '@/components/ui/CustomSelect';
import ImageCropModal from '@/components/ui/ImageCropModal';
import BulkPriceModal from '@/components/products/BulkPriceModal';
import SmartExcelImportModal from '@/components/products/SmartExcelImportModal';
import RecipeModifiersEditor, {
  type ModifierGroup,
  type RecipeDraftRow,
  convertRecipeAmountToBase,
} from '@/components/products/RecipeModifiersEditor';
import MediaThumbnail from '@/components/ui/MediaThumbnail';
import { getTenantProductTags, isProtectedSystemTag } from '@/lib/product-tags';
import { ProductTagBadge, TagIcon } from '@/components/ui/ProductTagBadge';
import { getCategoryBadgeClasses, getTagBadgeClasses, ACTION_BTN } from '@/lib/color-system';
import { MODULE_ICONS, getModuleIcon } from '@/lib/module-icons';
import {
  computeDisplayPrice,
  getCompatibleDisplayUnits,
  getDefaultDisplayUnitForBase,
  type DisplayWeightUnit,
} from '@/lib/weight-display';

interface MenuOrderItem {
  productId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
  notes?: string;
}

interface MenuOrder {
  id: string;
  orderNumber: number;
  tableNumber: string | null;
  customerName: string | null;
  orderType: 'TABLE' | 'TAKEAWAY' | 'DELIVERY';
  status: 'PENDING' | 'PREPARING' | 'READY' | 'DELIVERED' | 'CANCELLED';
  items: MenuOrderItem[];
  total: string;
  notes: string | null;
  saleId: string | null;
  createdAt: string;
}

interface MenuItem {
  id: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  menuTags: string[];
  extraCategoryIds?: string[];
  isPromo?: boolean;
  featured: boolean;
  price: string;
  isActive: boolean;
  isAvailable: boolean;
  trackMenuStock: boolean;
  menuStock: number | null;
  menuLowStockThreshold: number | null;
  allowNegativeMenuStock: boolean;
  sellByWeight?: boolean;
  unit?: string;
  scalePlu?: string | null;
  priceDisplayQty?: string | number | null;
  priceDisplayUnit?: string | null;
  currency?: 'ARS' | 'USD' | 'EUR' | string;
  foreignPrice?: string | number | null;
  modifierGroups?: ModifierGroup[] | null;
  categoryId: string | null;
  category: { id: string; name: string } | null;
}

interface Category { id: string; name: string }

const AVAILABLE_TAGS = ['Destacado', 'Veggie', 'Sin TACC', 'Picante'];

const ACCENT_PRESETS = [
  { label: 'Dorado',    value: '#efba34' },
  { label: 'Esmeralda', value: '#10b981' },
  { label: 'Terracota', value: '#f97316' },
  { label: 'Rubí',      value: '#ef4444' },
  { label: 'Cielo',     value: '#38bdf8' },
  { label: 'Violeta',   value: '#a855f7' },
];

async function compressBannerFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer la imagen'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Imagen inválida'));
      img.onload = () => {
        const maxW = 1400;
        let { width, height } = img;
        if (width > maxW) {
          height = Math.round((height * maxW) / width);
          width = maxW;
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) { reject(new Error('Canvas error')); return; }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

const fmtARS = (n: number | string) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(Number(n));

function minsAgo(iso: string) {
  const diff = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (diff < 1) return 'ahora';
  if (diff < 60) return `hace ${diff} min`;
  const hrs = Math.floor(diff / 60);
  const remMin = diff % 60;
  if (hrs < 24) return remMin > 0 ? `hace ${hrs}h ${remMin}m` : `hace ${hrs}h`;
  const days = Math.floor(hrs / 24);
  const remHrs = hrs % 24;
  return remHrs > 0 ? `hace ${days}d ${remHrs}h` : `hace ${days}d`;
}

/** Comprime una imagen local en el navegador a JPEG 640px liviano (data URL) */
async function compressImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer la imagen'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Imagen inválida'));
      img.onload = () => {
        const maxDim = 640;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width > height) { height = Math.round((height * maxDim) / width); width = maxDim; }
          else { width = Math.round((width * maxDim) / height); height = maxDim; }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) { reject(new Error('Canvas error')); return; }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.8));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export default function CartaAdminPage() {
  const { tenant, subscription, user, refreshSession, patchTenantLocal } = useAuth();
  const [tab, setTab] = useState<'kds' | 'menu' | 'qr' | 'design'>('menu');
  const operatesWithTables = tenant?.operatesWithTables !== false;

  // Personalizar Carta Pública
  const [menuBannerUrl, setMenuBannerUrl] = useState(tenant?.menuBannerUrl ?? '');
  const [menuSubtitle, setMenuSubtitle] = useState(tenant?.menuSubtitle ?? '');
  const [menuAccentColor, setMenuAccentColor] = useState(tenant?.menuAccentColor ?? '#efba34');
  const [menuPromoTitle, setMenuPromoTitle] = useState(tenant?.menuPromoTitle ?? 'Promociones');
  const [savingDesign, setSavingDesign] = useState(false);
  const [cropTarget, setCropTarget] = useState<{ src: string; kind: 'dish' | 'banner' } | null>(null);
  const [bulkPriceOpen, setBulkPriceOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>(() => {
    if (typeof window === 'undefined') return 'grid';
    try {
      return localStorage.getItem('carta_view_mode') === 'list' ? 'list' : 'grid';
    } catch {
      return 'grid';
    }
  });
  const handleSetViewMode = (next: 'grid' | 'list') => {
    setViewMode(next);
    try { localStorage.setItem('carta_view_mode', next); } catch {}
  };
  const [newTagInput, setNewTagInput] = useState('');
  const [savingTags, setSavingTags] = useState(false);

  const availableTags = useMemo(
    () => getTenantProductTags(tenant?.customProductTags, tenant?.businessProfile, true),
    [tenant?.customProductTags, tenant?.businessProfile],
  );

  useEffect(() => {
    if (tenant) {
      setMenuBannerUrl(tenant.menuBannerUrl ?? '');
      setMenuSubtitle(tenant.menuSubtitle ?? '');
      setMenuAccentColor(tenant.menuAccentColor ?? '#efba34');
      setMenuPromoTitle(tenant.menuPromoTitle ?? 'Promociones');
    }
  }, [tenant]);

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
    setDishForm((f) => ({ ...f, menuTags: f.menuTags.includes(clean) ? f.menuTags : [...f.menuTags, clean] }));
    setNewTagInput('');
    setSavingTags(true);
    try {
      await api.patch('/auth/tenant', { customProductTags: next });
    } catch {
      patchTenantLocal({ customProductTags: prevTags });
      setDishForm((f) => ({ ...f, menuTags: f.menuTags.filter((t) => t !== clean) }));
      toast.error('No se pudo agregar la etiqueta');
    } finally {
      setSavingTags(false);
    }
  };

  const handleRemoveCustomTag = async (tagToRemove: string) => {
    if (isProtectedSystemTag(tagToRemove)) return;
    const prevTags = availableTags;
    const next = prevTags.filter((t) => t !== tagToRemove);
    const wasSelected = dishForm.menuTags.includes(tagToRemove);
    // Actualización optimista inmediata (0 ms)
    patchTenantLocal({ customProductTags: next });
    if (wasSelected) {
      setDishForm((f) => ({ ...f, menuTags: f.menuTags.filter((t) => t !== tagToRemove) }));
    }
    try {
      await api.patch('/auth/tenant', { customProductTags: next });
    } catch {
      patchTenantLocal({ customProductTags: prevTags });
      if (wasSelected) {
        setDishForm((f) => ({ ...f, menuTags: f.menuTags.includes(tagToRemove) ? f.menuTags : [...f.menuTags, tagToRemove] }));
      }
      toast.error('No se pudo quitar la etiqueta');
    }
  };

  const handleBannerUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error('Seleccioná un archivo de imagen (JPG, PNG, WebP)');
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => toast.error('No se pudo leer la imagen');
    reader.onload = () => setCropTarget({ src: String(reader.result), kind: 'banner' });
    reader.readAsDataURL(file);
  };

  const handleSaveDesign = async () => {
    setSavingDesign(true);
    try {
      await api.patch('/auth/tenant', {
        menuBannerUrl: menuBannerUrl.trim() || null,
        menuSubtitle: menuSubtitle.trim() || null,
        menuAccentColor: menuAccentColor || '#efba34',
        menuPromoTitle: menuPromoTitle.trim() || 'Promociones',
      });
      await refreshSession();
      toast.success('Personalización de la Carta Pública guardada');
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al guardar la personalización');
    } finally {
      setSavingDesign(false);
    }
  };
  const [orders, setOrders] = useState<MenuOrder[]>([]);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [sortMode, setSortMode] = useState<'CUSTOM' | 'PRICE_ASC'>('CUSTOM');
  const [savingOrder, setSavingOrder] = useState(false);
  const [menuSearch, setMenuSearch] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [dragItemId, setDragItemId] = useState<string | null>(null);
  const [dragOverItemId, setDragOverItemId] = useState<string | null>(null);
  const [dragCatId, setDragCatId] = useState<string | null>(null);
  const [dragOverCatId, setDragOverCatId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tableCount, setTableCount] = useState(10);
  const [chargingId, setChargingId] = useState<string | null>(null);
  const [origin, setOrigin] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const kdsRef = useRef<HTMLDivElement>(null);

  // Dish modal
  const [dishModal, setDishModal] = useState<MenuItem | 'new' | null>(null);
  const [dishTab, setDishTab] = useState<'basic' | 'options' | 'extras'>('basic');
  useEffect(() => {
    if (dishModal) setDishTab('basic');
  }, [dishModal]);
  const [savingDish, setSavingDish] = useState(false);
  const [dishForm, setDishForm] = useState({
    name: '',
    description: '',
    price: '',
    categoryId: '',
    extraCategoryIds: [] as string[],
    newCategoryName: '',
    imageUrl: '',
    menuTags: [] as string[],
    isPromo: false,
    featured: false,
    isActive: true,
    isAvailable: true,
    trackMenuStock: false,
    menuStock: '20',
    menuLowStockThreshold: '5',
    allowNegativeMenuStock: false,
    sellByWeight: false,
    unit: 'u' as 'u' | 'kg' | 'g' | 'lt' | 'm',
    scalePlu: '',
    priceDisplayQty: '',
    priceDisplayUnit: 'g' as DisplayWeightUnit,
    currency: 'ARS' as 'ARS' | 'USD' | 'EUR',
    modifierGroups: [] as ModifierGroup[],
    recipeRows: [] as RecipeDraftRow[],
  });

  useEffect(() => {
    setOrigin(window.location.origin);
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const loadAll = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [ordRes, menuRes] = await Promise.all([
        api.get<MenuOrder[]>('/menu/orders'),
        api.get<{ categories: Category[]; items: MenuItem[]; sortMode?: 'CUSTOM' | 'PRICE_ASC' }>('/menu/items'),
      ]);
      setOrders(ordRes.data);
      setCategories(menuRes.data.categories ?? []);
      setItems(menuRes.data.items ?? []);
      if (menuRes.data.sortMode) setSortMode(menuRes.data.sortMode);
    } catch {
      if (!silent) toast.error('Error al cargar Carta Digital');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
    const t = setInterval(() => loadAll(true), 8000);
    return () => clearInterval(t);
  }, [loadAll]);

  useRealtime(['menu:updated', 'kds:updated', 'sale:created'], () => {
    loadAll(true);
  });

  const handleChangeSortMode = async (mode: 'CUSTOM' | 'PRICE_ASC') => {
    if (mode === sortMode) return;
    setSavingOrder(true);
    try {
      await api.patch('/menu/sort-mode', { sortMode: mode });
      setSortMode(mode);
      await loadAll(true);
      toast.success(
        mode === 'PRICE_ASC'
          ? 'Orden automático activado: de más barato a más caro por categoría'
          : 'Orden personalizado activado: arrastrá o usá las flechas para ordenar',
      );
    } catch {
      toast.error('Error al cambiar el modo de orden');
    } finally {
      setSavingOrder(false);
    }
  };

  const persistReorder = async (nextItems: MenuItem[]) => {
    setItems(nextItems);
    setSortMode('CUSTOM');
    setSavingOrder(true);
    try {
      await api.patch('/menu/items/reorder', { orderedIds: nextItems.map((i) => i.id) });
    } catch {
      toast.error('Error al guardar el orden personalizado');
      loadAll(true);
    } finally {
      setSavingOrder(false);
    }
  };

  const handleDropOnItem = async (targetId: string) => {
    if (!dragItemId || dragItemId === targetId) {
      setDragItemId(null);
      setDragOverItemId(null);
      return;
    }
    const fromIdx = items.findIndex((i) => i.id === dragItemId);
    const toIdx = items.findIndex((i) => i.id === targetId);
    setDragItemId(null);
    setDragOverItemId(null);
    if (fromIdx === -1 || toIdx === -1) return;
    const next = [...items];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    await persistReorder(next);
    toast.success('Orden actualizado en tu Carta Digital');
  };

  const handleDeleteMenuCategory = async (cat: Category) => {
    const prevCategories = categories;
    const prevItems = items;
    const prevDishForm = dishForm;
    const prevSelectedCat = selectedCategoryId;

    // Actualización optimista inmediata (0 ms)
    const remainingCats = prevCategories.filter((c) => c.id !== cat.id);
    setCategories(remainingCats);
    setItems((prev) =>
      prev.map((it) => {
        const nextExtras = (it.extraCategoryIds ?? []).filter((id) => id !== cat.id);
        if (it.categoryId === cat.id) {
          const [promotedId, ...rest] = nextExtras;
          const promotedCat = promotedId ? remainingCats.find((c) => c.id === promotedId) ?? null : null;
          return { ...it, categoryId: promotedId ?? null, category: promotedCat, extraCategoryIds: rest };
        }
        return nextExtras.length !== (it.extraCategoryIds ?? []).length
          ? { ...it, extraCategoryIds: nextExtras }
          : it;
      }),
    );
    setDishForm((f) => {
      const nextExtras = f.extraCategoryIds.filter((id) => id !== cat.id);
      if (f.categoryId === cat.id) {
        const [nextPrimary, ...rest] = nextExtras;
        return { ...f, categoryId: nextPrimary ?? '', extraCategoryIds: rest };
      }
      return { ...f, extraCategoryIds: nextExtras };
    });
    if (selectedCategoryId === cat.id) setSelectedCategoryId('all');

    try {
      await api.delete(`/menu/categories/${cat.id}`);
      toast.success(`Categoría "${cat.name}" eliminada`);
    } catch (err: unknown) {
      setCategories(prevCategories);
      setItems(prevItems);
      setDishForm(prevDishForm);
      setSelectedCategoryId(prevSelectedCat);
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'No se pudo eliminar la categoría';
      toast.error(msg);
    }
  };

  const handleDropOnCategory = async (targetCatId: string) => {
    if (!dragCatId || dragCatId === targetCatId) {
      setDragCatId(null);
      setDragOverCatId(null);
      return;
    }
    const fromIdx = categories.findIndex((c) => c.id === dragCatId);
    const toIdx = categories.findIndex((c) => c.id === targetCatId);
    setDragCatId(null);
    setDragOverCatId(null);
    if (fromIdx === -1 || toIdx === -1) return;
    const next = [...categories];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    setCategories(next);
    try {
      await api.patch('/menu/categories/reorder', { orderedIds: next.map((c) => c.id) });
      toast.success('Orden de categorías actualizado');
    } catch {
      toast.error('Error al guardar el orden de categorías');
      loadAll(true);
    }
  };

  const moveVisibleItem = async (itemId: string, direction: -1 | 1, visibleList: MenuItem[]) => {
    const vIdx = visibleList.findIndex((i) => i.id === itemId);
    const targetVIdx = vIdx + direction;
    if (vIdx === -1 || targetVIdx < 0 || targetVIdx >= visibleList.length) return;
    const targetId = visibleList[targetVIdx].id;
    const fromIdx = items.findIndex((i) => i.id === itemId);
    const toIdx = items.findIndex((i) => i.id === targetId);
    if (fromIdx === -1 || toIdx === -1) return;
    const next = [...items];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    await persistReorder(next);
  };

  const [downloadingQr, setDownloadingQr] = useState(false);

  const handleDownloadQr = async (targetUrl: string, fileName: string) => {
    setDownloadingQr(true);
    const qrApiUrl = `https://api.qrserver.com/v1/create-qr-code/?size=800x800&margin=28&format=png&data=${encodeURIComponent(targetUrl)}`;
    try {
      const res = await fetch(qrApiUrl);
      if (!res.ok) throw new Error('No se pudo generar el QR');
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(objectUrl);
      toast.success('QR descargado correctamente');
    } catch {
      window.open(qrApiUrl, '_blank', 'noopener,noreferrer');
      toast.info('Abrimos el QR en una nueva pestaña para guardarlo');
    } finally {
      setDownloadingQr(false);
    }
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      kdsRef.current?.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  };

  const updateStatus = async (id: string, status: MenuOrder['status']) => {
    try {
      await api.patch(`/menu/orders/${id}/status`, { status });
      loadAll(true);
    } catch {
      toast.error('Error al actualizar estado');
    }
  };

  const handleChargeOrder = async (order: MenuOrder, paymentMethod: 'CASH' | 'CARD' | 'TRANSFER') => {
    setChargingId(order.id);
    try {
      await api.post(`/menu/orders/${order.id}/convert-sale`, { paymentMethod });
      toast.success(`Pedido #${order.orderNumber} cobrado y registrado en Ventas/Caja`);
      loadAll(true);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'Error al cobrar';
      toast.error(msg);
    } finally {
      setChargingId(null);
    }
  };

  const openNewDish = () => {
    setDishForm({
      name: '', description: '', price: '',
      categoryId: '',
      extraCategoryIds: [],
      newCategoryName: '', imageUrl: '',
      menuTags: [], isPromo: false, featured: false, isActive: true,
      isAvailable: true, trackMenuStock: false,
      menuStock: '20', menuLowStockThreshold: '5', allowNegativeMenuStock: false,
      sellByWeight: false, unit: 'u', scalePlu: '',
      priceDisplayQty: '', priceDisplayUnit: 'g',
      currency: 'ARS',
      modifierGroups: [],
      recipeRows: [],
    });
    setDishModal('new');
  };

  const openEditDish = (item: MenuItem) => {
    const promoNorm = (menuPromoTitle || 'Promociones').trim().toLowerCase();
    const isPromoOnlyPrimary = item.category?.name?.trim().toLowerCase() === promoNorm;
    setDishForm({
      name: item.name,
      description: item.description ?? '',
      price:
        item.currency && item.currency !== 'ARS' && item.foreignPrice !== null && item.foreignPrice !== undefined
          ? String(Number(item.foreignPrice))
          : String(Number(item.price)),
      categoryId: isPromoOnlyPrimary ? '' : (item.categoryId ?? ''),
      extraCategoryIds: (item.extraCategoryIds ?? []).filter((id) => {
        const cat = categories.find((c) => c.id === id);
        return cat ? cat.name.trim().toLowerCase() !== promoNorm : true;
      }),
      newCategoryName: '',
      imageUrl: item.imageUrl ?? '',
      menuTags: item.menuTags ?? [],
      isPromo: Boolean(item.isPromo || item.featured || isPromoOnlyPrimary),
      featured: false,
      isActive: item.isActive,
      isAvailable: item.isAvailable ?? true,
      trackMenuStock: Boolean(item.trackMenuStock),
      menuStock: item.menuStock !== null && item.menuStock !== undefined ? String(item.menuStock) : '20',
      menuLowStockThreshold: item.menuLowStockThreshold !== null && item.menuLowStockThreshold !== undefined ? String(item.menuLowStockThreshold) : '5',
      allowNegativeMenuStock: Boolean(item.allowNegativeMenuStock),
      sellByWeight: Boolean(item.sellByWeight),
      unit: (item.unit || 'u') as 'u' | 'kg' | 'g' | 'lt' | 'm',
      scalePlu: item.scalePlu ?? '',
      priceDisplayQty: item.priceDisplayQty !== null && item.priceDisplayQty !== undefined ? String(Number(item.priceDisplayQty)) : '',
      priceDisplayUnit: (item.priceDisplayUnit || getDefaultDisplayUnitForBase(item.unit || 'kg')) as DisplayWeightUnit,
      currency: (item.currency === 'USD' || item.currency === 'EUR' ? item.currency : 'ARS') as 'ARS' | 'USD' | 'EUR',
      modifierGroups: Array.isArray(item.modifierGroups) ? item.modifierGroups : [],
      recipeRows: [],
    });
    setDishModal(item);
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error('Seleccioná un archivo de imagen (JPG, PNG, WebP)');
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => toast.error('No se pudo leer la foto');
    reader.onload = () => setCropTarget({ src: String(reader.result), kind: 'dish' });
    reader.readAsDataURL(file);
  };

  const handleSaveDish = async (e: React.FormEvent) => {
    e.preventDefault();
    const priceNum = parseFloat(dishForm.price);
    if (!dishForm.name.trim() || isNaN(priceNum) || priceNum < 0) {
      toast.error('Completá nombre y precio válido');
      return;
    }
    setSavingDish(true);
    try {
      const payload = {
        name: dishForm.name.trim(),
        description: dishForm.description.trim() || null,
        price: priceNum,
        currency: tenant?.multiCurrencyEnabled ? dishForm.currency : 'ARS',
        foreignPrice: tenant?.multiCurrencyEnabled && dishForm.currency !== 'ARS' ? priceNum : null,
        categoryId: dishForm.newCategoryName.trim() ? undefined : (dishForm.categoryId || null),
        extraCategoryIds: dishForm.extraCategoryIds,
        newCategoryName: dishForm.newCategoryName.trim() || undefined,
        imageUrl: dishForm.imageUrl.trim() || null,
        menuTags: dishForm.menuTags,
        isPromo: dishForm.isPromo,
        featured: false,
        isActive: dishForm.isActive,
        isAvailable: dishForm.isAvailable,
        trackMenuStock: dishForm.trackMenuStock,
        menuStock: dishForm.trackMenuStock ? Math.max(0, parseInt(dishForm.menuStock, 10) || 0) : null,
        menuLowStockThreshold: dishForm.trackMenuStock ? Math.max(0, parseInt(dishForm.menuLowStockThreshold, 10) || 0) : null,
        allowNegativeMenuStock: dishForm.trackMenuStock ? dishForm.allowNegativeMenuStock : false,
        sellByWeight: Boolean(dishForm.sellByWeight),
        unit: dishForm.unit || 'u',
        scalePlu: dishForm.scalePlu.trim() || null,
        priceDisplayQty:
          dishForm.sellByWeight && dishForm.priceDisplayQty.trim() !== '' && Number(dishForm.priceDisplayQty) > 0
            ? Number(dishForm.priceDisplayQty)
            : null,
        priceDisplayUnit:
          dishForm.sellByWeight && dishForm.priceDisplayQty.trim() !== '' && Number(dishForm.priceDisplayQty) > 0
            ? dishForm.priceDisplayUnit
            : null,
        ...(tenant?.modifiersEnabled ? { modifierGroups: dishForm.modifierGroups } : {}),
      };
      let savedProductId: string | null = null;
      if (dishModal === 'new') {
        const res = await api.post<{ id: string }>('/menu/items', payload);
        savedProductId = res.data?.id ?? null;
        toast.success('Plato agregado a la Carta');
      } else if (dishModal) {
        await api.patch(`/menu/items/${dishModal.id}`, payload);
        savedProductId = dishModal.id;
        toast.success('Plato actualizado');
      }
      if (tenant?.recipesEnabled && savedProductId) {
        const cleanIngredients = dishForm.recipeRows
          .filter((r) => r.ingredientId && (parseFloat(r.amount.replace(',', '.')) || 0) > 0)
          .map((r) => {
            const rawAmt = parseFloat(r.amount.replace(',', '.'));
            const baseUnit = r.baseUnit || (r.inputUnit === 'g' ? 'kg' : r.inputUnit === 'ml' ? 'lt' : r.inputUnit);
            const qty = convertRecipeAmountToBase(rawAmt, r.inputUnit, baseUnit);
            return { ingredientId: r.ingredientId, quantity: Math.round(qty * 1000) / 1000, unit: baseUnit };
          });
        if (cleanIngredients.length > 0 || dishModal !== 'new') {
          await api.put(`/products/${savedProductId}/recipe`, { ingredients: cleanIngredients }).catch(() => {});
        }
      }
      setDishModal(null);
      loadAll(true);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'Error al guardar plato';
      toast.error(msg);
    } finally {
      setSavingDish(false);
    }
  };

  const toggleDishAvailable = async (item: MenuItem) => {
    const nextAvail = !(item.isAvailable ?? true);
    try {
      await api.patch(`/menu/items/${item.id}`, { isAvailable: nextAvail });
      toast.success(nextAvail ? `"${item.name}" disponible en la Carta` : `"${item.name}" marcado como Agotado hoy`);
      loadAll(true);
    } catch {
      toast.error('Error al cambiar disponibilidad');
    }
  };

  const adjustMenuStock = async (item: MenuItem, delta: number) => {
    const current = item.menuStock ?? 0;
    const next = Math.max(0, current + delta);
    try {
      await api.patch(`/menu/items/${item.id}`, { menuStock: next });
      loadAll(true);
    } catch {
      toast.error('Error al ajustar stock');
    }
  };

  const deleteDish = async (item: MenuItem) => {
    if (!(await confirmDialog({ title: 'Eliminar de la Carta', message: `¿Eliminar "${item.name}" de la Carta?`, confirmLabel: 'Eliminar' }))) return;
    try {
      await api.delete(`/menu/items/${item.id}`);
      toast.success('Plato eliminado');
      loadAll(true);
    } catch {
      toast.error('Error al eliminar');
    }
  };

  const baseCartaUrl = tenant?.slug ? `${origin}/carta/${tenant.slug}` : '';
  const pendingOrders = orders.filter((o) => o.status === 'PENDING');
  const preparingOrders = orders.filter((o) => o.status === 'PREPARING');
  const readyOrders = orders.filter((o) => o.status === 'READY');

  const renderOrderCard = (order: MenuOrder) => (
    <div
      key={order.id}
      className={clsx(
        'rounded-2xl bg-navy-light border p-4 space-y-3 shadow-sm transition-all',
        order.status === 'PENDING' && 'border-amber-500/45',
        order.status === 'PREPARING' && 'border-blue-500/40',
        order.status === 'READY' && 'border-emerald-500/40',
      )}
    >
      {/* Cabecera grande legible desde pantalla de cocina */}
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-lg font-extrabold text-ivory">#{order.orderNumber}</span>
            {order.tableNumber ? (
              <span className="px-2.5 py-0.5 rounded-lg bg-gold text-navy text-xs font-extrabold">
                MESA {order.tableNumber}
              </span>
            ) : (
              <span className="px-2.5 py-0.5 rounded-lg bg-white/10 text-ivory text-xs font-bold">
                {order.orderType === 'TAKEAWAY' ? 'RETIRO' : 'DELIVERY'}
              </span>
            )}
          </div>
          <p className="text-xs text-ivory/55 mt-1 flex items-center gap-1.5">
            <Clock className="w-3 h-3 text-gold" />
            {minsAgo(order.createdAt)}
            {order.customerName ? ` · ${order.customerName}` : ''}
          </p>
        </div>
        <span className="text-base font-extrabold text-gold tabular-nums">{fmtARS(order.total)}</span>
      </div>

      {/* Platos + peticiones por plato */}
      <div className="space-y-2 border-y border-ivory/10 py-3">
        {order.items.map((it, idx) => (
          <div key={idx} className="space-y-0.5">
            <div className="flex justify-between text-sm">
              <span className="font-bold text-ivory">
                <span className="text-gold mr-1.5">{it.quantity}×</span>{it.name}
              </span>
              <span className="text-xs text-ivory/55 tabular-nums">{fmtARS(it.subtotal)}</span>
            </div>
            {it.notes && (
              <p className="text-xs font-semibold text-amber-400 bg-amber-500/12 border border-amber-500/25 rounded-lg px-2.5 py-1">
                ⚠ {it.notes}
              </p>
            )}
          </div>
        ))}
      </div>

      {order.notes && (
        <p className="text-xs text-amber-400 bg-amber-500/10 rounded-xl px-3 py-2">
          Nota general: {order.notes}
        </p>
      )}

      {/* Acciones */}
      <div className="space-y-2">
        {order.status === 'PENDING' && (
          <div className="flex gap-2">
            <button
              onClick={() => updateStatus(order.id, 'PREPARING')}
              className="flex-1 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
            >
              <ChefHat className="w-4 h-4" /> Empezar a preparar
            </button>
            <button
              onClick={() => updateStatus(order.id, 'CANCELLED')}
              className="px-3 py-2.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-400 text-xs"
              title="Cancelar"
            >
              <XCircle className="w-4 h-4" />
            </button>
          </div>
        )}

        {order.status === 'PREPARING' && (
          <button
            onClick={() => updateStatus(order.id, 'READY')}
            className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
          >
            <CheckCircle2 className="w-4 h-4" /> Marcar Listo para entregar
          </button>
        )}

        {order.status === 'READY' && (
          subscription?.hasPOS && !(tenant?.disabledModules ?? []).includes('hasPOS') ? (
            <div className="space-y-1.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-ivory/50 text-center">Cobrar y registrar venta</p>
              <div className="grid grid-cols-3 gap-1.5">
                {([
                  { m: 'CASH', l: 'Efectivo' },
                  { m: 'CARD', l: 'Tarjeta' },
                  { m: 'TRANSFER', l: 'Transf.' },
                ] as const).map((pm) => (
                  <button
                    key={pm.m}
                    disabled={chargingId === order.id}
                    onClick={() => handleChargeOrder(order, pm.m)}
                    className="py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold inline-flex items-center justify-center gap-1 disabled:opacity-50"
                  >
                    <DollarSign className="w-3.5 h-3.5" /> {pm.l}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <button
              onClick={() => updateStatus(order.id, 'DELIVERED')}
              className="w-full py-2.5 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
            >
              <CheckCircle2 className="w-4 h-4" /> Marcar Entregado
            </button>
          )
        )}
      </div>
    </div>
  );

  return (
    <div ref={kdsRef} className={clsx('max-w-7xl mx-auto space-y-6', isFullscreen && 'p-6 bg-navy min-h-screen overflow-y-auto')}>
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-ivory flex items-center gap-2">
            {(() => { const MenuIcon = MODULE_ICONS.hasMenu; return <MenuIcon className="w-5 h-5 text-gold" />; })()}
            Carta Digital QR
          </h2>
          <p className="text-sm text-ivory/60 mt-0.5">
            Gestioná tu catálogo de platos con fotos y generá los códigos QR de tu comercio.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {(() => {
            const OrdersIcon = getModuleIcon('mod:pedidos', tenant?.orderMonitorIcon);
            return (
              <Link
                href="/pedidos"
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-extrabold transition-all ${ACTION_BTN.orders}`}
              >
                <OrdersIcon className="w-4 h-4" />
                Pedidos
                {pendingOrders.length > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-white text-orange-700 text-[10px] font-extrabold">
                    {pendingOrders.length}
                  </span>
                )}
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            );
          })()}
          {baseCartaUrl && (
            <a
              href={baseCartaUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-navy-light hover:bg-white/10 border border-ivory/20 hover:border-gold/45 text-xs font-semibold text-ivory transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5 text-gold" /> Ver Carta Pública
            </a>
          )}
          {tab === 'kds' && (
            <button
              onClick={toggleFullscreen}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory"
              title="Modo pantalla grande para cocina"
            >
              {isFullscreen ? <Minimize2 className="w-3.5 h-3.5 text-gold" /> : <Maximize2 className="w-3.5 h-3.5 text-gold" />}
              {isFullscreen ? 'Salir' : 'Pantalla grande'}
            </button>
          )}
          <button
            onClick={() => loadAll()}
            className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory/70 hover:text-gold"
            title="Actualizar"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Tabs compactos */}
      <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
        <button
          onClick={() => setTab('menu')}
          className={clsx(
            'inline-flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-1.5 sm:py-2 rounded-xl text-xs sm:text-sm font-semibold border transition-all whitespace-nowrap shrink-0',
            tab === 'menu' ? 'bg-gold/15 text-gold border-gold/35' : 'bg-navy-light text-ivory/60 border-ivory/10 hover:text-ivory',
          )}
        >
          <UtensilsCrossed className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          <span className="sm:hidden">Platos ({items.length})</span>
          <span className="hidden sm:inline">Platos y Fotos ({items.length})</span>
        </button>
        <button
          onClick={() => setTab('qr')}
          className={clsx(
            'inline-flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-1.5 sm:py-2 rounded-xl text-xs sm:text-sm font-semibold border transition-all whitespace-nowrap shrink-0',
            tab === 'qr' ? 'bg-gold/15 text-gold border-gold/35' : 'bg-navy-light text-ivory/60 border-ivory/10 hover:text-ivory',
          )}
        >
          <QrCode className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          <span className="sm:hidden">Código QR</span>
          <span className="hidden sm:inline">Código QR de la Carta</span>
        </button>
        {user?.role === 'ADMIN' && (
          <button
            onClick={() => setTab('design')}
            className={clsx(
              'inline-flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-1.5 sm:py-2 rounded-xl text-xs sm:text-sm font-semibold border transition-all whitespace-nowrap shrink-0',
              tab === 'design' ? 'bg-gold/15 text-gold border-gold/35' : 'bg-navy-light text-ivory/60 border-ivory/10 hover:text-ivory',
            )}
          >
            <Palette className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            <span className="sm:hidden">Personalizar</span>
            <span className="hidden sm:inline">Personalizar Carta Pública</span>
          </button>
        )}
      </div>

      {/* ═══ TAB 1: MONITOR KANBAN (KDS) ═══ */}
      {tab === 'kds' && (
        loading ? (
          <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-gold" /></div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
            {/* Columna 1: Nuevos */}
            <div className="rounded-2xl bg-white/3 border border-amber-500/20 p-4 space-y-3 min-h-[320px]">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-extrabold text-amber-400 uppercase tracking-wider">Nuevos ({pendingOrders.length})</h3>
              </div>
              {pendingOrders.length === 0 ? (
                <p className="text-xs text-ivory/40 text-center py-10">Sin pedidos nuevos</p>
              ) : pendingOrders.map(renderOrderCard)}
            </div>

            {/* Columna 2: En preparación */}
            <div className="rounded-2xl bg-white/3 border border-blue-500/20 p-4 space-y-3 min-h-[320px]">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-extrabold text-blue-400 uppercase tracking-wider">En preparación ({preparingOrders.length})</h3>
              </div>
              {preparingOrders.length === 0 ? (
                <p className="text-xs text-ivory/40 text-center py-10">Nada en cocina ahora</p>
              ) : preparingOrders.map(renderOrderCard)}
            </div>

            {/* Columna 3: Listos */}
            <div className="rounded-2xl bg-white/3 border border-emerald-500/20 p-4 space-y-3 min-h-[320px]">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-extrabold text-emerald-400 uppercase tracking-wider">Listos ({readyOrders.length})</h3>
              </div>
              {readyOrders.length === 0 ? (
                <p className="text-xs text-ivory/40 text-center py-10">Sin pedidos listos</p>
              ) : readyOrders.map(renderOrderCard)}
            </div>
          </div>
        )
      )}

      {/* ═══ TAB 2: GESTOR DE PLATOS Y FOTOS ═══ */}
      {tab === 'menu' && (() => {
        const q = menuSearch.trim().toLowerCase();
        const catRankMap = new Map(categories.map((c, idx) => [c.id, idx]));
        const filteredItems = items
          .filter((item) => {
            if (
              selectedCategoryId !== 'all' &&
              item.categoryId !== selectedCategoryId &&
              !(item.extraCategoryIds ?? []).includes(selectedCategoryId)
            ) return false;
            if (!q) return true;
            return (
              item.name.toLowerCase().includes(q) ||
              (item.description?.toLowerCase().includes(q) ?? false) ||
              (item.category?.name.toLowerCase().includes(q) ?? false) ||
              (item.menuTags ?? []).some((t) => t.toLowerCase().includes(q))
            );
          })
          .sort((a, b) => {
            if (selectedCategoryId !== 'all') return 0;
            const ra = (a.categoryId ? catRankMap.get(a.categoryId) : undefined) ?? Number.MAX_SAFE_INTEGER;
            const rb = (b.categoryId ? catRankMap.get(b.categoryId) : undefined) ?? Number.MAX_SAFE_INTEGER;
            return ra - rb;
          });
        const canReorder = sortMode === 'CUSTOM' && !q;

        return (
        <div className="space-y-4">
          {/* Fila superior: buscador + selector de orden + agregar plato */}
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
              <div className="relative flex-1 min-w-[200px] sm:max-w-xs">
                <Search className="w-4 h-4 text-ivory/40 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={menuSearch}
                  onChange={(e) => setMenuSearch(e.target.value)}
                  placeholder="Buscar por nombre o descripción..."
                  className="w-full pl-9 pr-8 py-2 rounded-xl bg-navy-light border border-ivory/15 focus:border-gold/50 text-xs text-ivory placeholder:text-ivory/35 outline-none transition-colors"
                />
                {menuSearch && (
                  <button
                    type="button"
                    onClick={() => setMenuSearch('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ivory/40 hover:text-ivory"
                    title="Limpiar búsqueda"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Selector de modo de orden: solo en desktop/tablet para no saturar mobile */}
              <div className="hidden sm:inline-flex items-center p-1 rounded-xl bg-navy-light border border-ivory/15 shrink-0">
                <button
                  type="button"
                  disabled={savingOrder}
                  onClick={() => handleChangeSortMode('CUSTOM')}
                  className={clsx(
                    'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all disabled:opacity-50 whitespace-nowrap',
                    sortMode === 'CUSTOM'
                      ? 'bg-gold text-navy shadow-sm'
                      : 'text-ivory/65 hover:text-ivory',
                  )}
                >
                  <GripVertical className="w-3.5 h-3.5 shrink-0" />
                  Personalizado
                </button>
                <button
                  type="button"
                  disabled={savingOrder}
                  onClick={() => handleChangeSortMode('PRICE_ASC')}
                  className={clsx(
                    'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all disabled:opacity-50 whitespace-nowrap',
                    sortMode === 'PRICE_ASC'
                      ? 'bg-gold text-navy shadow-sm'
                      : 'text-ivory/65 hover:text-ivory',
                  )}
                >
                  <ArrowUpDown className="w-3.5 h-3.5 shrink-0" />
                  Más barato → caro
                </button>
              </div>

              {/* Toggle Tarjetas / Lista (oculto en mobile: mobile usa siempre Lista) */}
              <div className="hidden sm:inline-flex items-center p-1 rounded-xl bg-navy-light border border-ivory/15 shrink-0">
                <button
                  type="button"
                  onClick={() => handleSetViewMode('grid')}
                  title="Vista en tarjetas"
                  className={clsx(
                    'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all',
                    viewMode === 'grid' ? 'bg-gold text-navy shadow-sm' : 'text-ivory/65 hover:text-ivory',
                  )}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Tarjetas</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSetViewMode('list')}
                  title="Vista en lista"
                  className={clsx(
                    'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all',
                    viewMode === 'list' ? 'bg-gold text-navy shadow-sm' : 'text-ivory/65 hover:text-ivory',
                  )}
                >
                  <List className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Lista</span>
                </button>
              </div>

              {user?.role === 'ADMIN' && (
                <div className="grid grid-cols-2 sm:flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setImportModalOpen(true)}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-navy-light hover:bg-white/10 border border-ivory/15 hover:border-gold/35 text-xs font-semibold text-ivory/75 hover:text-gold transition-colors shrink-0"
                    title="Importar platos desde Excel o CSV"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Importar
                  </button>
                  <button
                    type="button"
                    onClick={() => setBulkPriceOpen(true)}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-navy-light hover:bg-white/10 border border-ivory/15 hover:border-gold/35 text-xs font-semibold text-ivory/75 hover:text-gold transition-colors shrink-0"
                    title="Subir o bajar precios por porcentaje (inflación)"
                  >
                    <Percent className="w-3.5 h-3.5" />
                    <span className="sm:hidden">Precios (%)</span>
                    <span className="hidden sm:inline">Ajustar precios (%)</span>
                  </button>
                </div>
              )}
            </div>

            <button
              onClick={openNewDish}
              className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl font-bold text-sm transition-all flex-shrink-0 ${ACTION_BTN.primary}`}
            >
              <Plus className="w-4 h-4" /> Agregar Plato
            </button>
          </div>

          {/* Filtros de categorías arrastrables (definen el orden en la Carta Pública) */}
          {categories.length > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setSelectedCategoryId('all')}
                className={clsx(
                  'px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all',
                  selectedCategoryId === 'all'
                    ? 'bg-gold/15 border-gold/40 text-gold'
                    : 'bg-navy-light border-ivory/10 text-ivory/60 hover:text-ivory hover:border-ivory/25',
                )}
              >
                Todas ({items.length})
              </button>
              {categories.map((cat) => {
                const count = items.filter(
                  (i) => i.categoryId === cat.id || (i.extraCategoryIds ?? []).includes(cat.id),
                ).length;
                if (count === 0) return null;
                const isDraggingThis = dragCatId === cat.id;
                const isDropTarget = dragOverCatId === cat.id && dragCatId && dragCatId !== cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    draggable
                    onDragStart={(e) => {
                      setDragCatId(cat.id);
                      e.dataTransfer.effectAllowed = 'move';
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      if (dragOverCatId !== cat.id) setDragOverCatId(cat.id);
                    }}
                    onDragLeave={() => {
                      if (dragOverCatId === cat.id) setDragOverCatId(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      handleDropOnCategory(cat.id);
                    }}
                    onDragEnd={() => {
                      setDragCatId(null);
                      setDragOverCatId(null);
                    }}
                    onClick={() => setSelectedCategoryId(cat.id)}
                    title="Arrastrá para reordenar cómo aparece en la Carta"
                    className={clsx(
                      'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-grab active:cursor-grabbing select-none',
                      selectedCategoryId === cat.id
                        ? 'bg-gold/15 border-gold/40 text-gold'
                        : 'bg-navy-light border-ivory/10 text-ivory/60 hover:text-ivory hover:border-ivory/25',
                      isDraggingThis && 'opacity-45 scale-95',
                      isDropTarget && 'ring-2 ring-gold/60 border-gold',
                    )}
                  >
                    <GripVertical className="w-3 h-3 opacity-45 shrink-0" />
                    {cat.name} ({count})
                  </button>
                );
              })}
            </div>
          )}

          {filteredItems.length === 0 ? (
            <div className="rounded-2xl bg-navy-light/60 border border-ivory/10 p-10 text-center text-sm text-ivory/45">
              {items.length === 0
                ? 'Todavía no cargaste productos en tu Carta Digital.'
                : 'No se encontraron productos con ese filtro o búsqueda.'}
            </div>
          ) : (
            <>
            {/* Vista Mobile: SIEMPRE lista compacta y limpia (sin tarjetas) */}
            <div className="sm:hidden bg-navy-light border border-ivory/10 rounded-2xl divide-y divide-ivory/10 overflow-hidden">
              {filteredItems.map((item) => {
                const isOutOfStock = !item.isAvailable || (item.trackMenuStock && (item.menuStock ?? 0) <= 0 && !item.allowNegativeMenuStock);
                const dp = item.sellByWeight
                  ? computeDisplayPrice(item.price, item.unit, item.priceDisplayQty, item.priceDisplayUnit)
                  : null;
                return (
                  <div
                    key={item.id}
                    className={clsx('px-3 py-2.5 flex items-center justify-between gap-2.5', isOutOfStock && 'opacity-60')}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1" onClick={() => openEditDish(item)}>
                      <MediaThumbnail
                        src={item.imageUrl}
                        alt={item.name}
                        kind="dish"
                        aspect="4/3"
                        dimmed={isOutOfStock}
                        className="w-11 rounded-lg shrink-0"
                        iconClassName="w-4 h-4"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-ivory truncate">{item.name}</p>
                        <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                          <span className="text-xs font-extrabold text-gold tabular-nums">
                            {fmtARS(dp ? dp.displayPrice : item.price)}
                            {item.sellByWeight && <span className="text-[10px] text-ivory/50">/{dp ? dp.unitLabel : (item.unit || 'kg')}</span>}
                          </span>
                          {item.category && (
                            <span className="text-[10px] text-ivory/45 truncate max-w-[90px]">· {item.category.name}</span>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => toggleDishAvailable(item)}
                        className={clsx(
                          'px-2 py-1 rounded-lg text-[10px] font-bold border',
                          !isOutOfStock
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                            : 'bg-red-500/15 text-red-300 border-red-500/30',
                        )}
                      >
                        {!isOutOfStock ? 'Disp.' : 'Agot.'}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditDish(item)}
                        aria-label="Editar plato"
                        className="p-1.5 rounded-lg bg-white/5 border border-ivory/10 text-ivory/75 hover:text-gold"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteDish(item)}
                        aria-label="Eliminar plato"
                        className="p-1.5 rounded-lg bg-red-500/10 border border-red-500/20 text-red-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Vista Tablet/Desktop: respeta el toggle Lista / Tarjetas */}
            <div className="hidden sm:block">
            {viewMode === 'list' ? (
            <div className="bg-navy-light border border-ivory/10 rounded-2xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-ivory/10">
                      <th className="px-4 py-3 text-left text-xs font-medium text-ivory/40 uppercase tracking-wide">Plato</th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-ivory/40 uppercase tracking-wide">Categorías y Etiquetas</th>
                      <th className="px-4 py-3 text-right text-xs font-medium text-ivory/40 uppercase tracking-wide">Precio</th>
                      <th className="px-4 py-3 text-center text-xs font-medium text-ivory/40 uppercase tracking-wide">Estado / Stock</th>
                      <th className="px-4 py-3 text-right text-xs font-medium text-ivory/40 uppercase tracking-wide">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ivory/5">
                    {filteredItems.map((item) => {
                      const isOutOfStock = !item.isAvailable || (item.trackMenuStock && (item.menuStock ?? 0) <= 0 && !item.allowNegativeMenuStock);
                      const dp = item.sellByWeight
                        ? computeDisplayPrice(item.price, item.unit, item.priceDisplayQty, item.priceDisplayUnit)
                        : null;
                      const extraCats = (item.extraCategoryIds ?? [])
                        .map((id) => categories.find((c) => c.id === id))
                        .filter((c): c is Category => Boolean(c && c.id !== item.categoryId));
                      const allCats = [
                        ...(item.category ? [item.category] : []),
                        ...extraCats,
                      ];
                      return (
                        <tr key={item.id} className={clsx('hover:bg-white/[0.02] transition-colors', isOutOfStock && 'opacity-65')}>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <MediaThumbnail
                                src={item.imageUrl}
                                alt={item.name}
                                kind="dish"
                                aspect="4/3"
                                dimmed={isOutOfStock}
                                className="w-12 rounded-lg shrink-0"
                                iconClassName="w-4 h-4"
                              />
                              <div className="min-w-0">
                                <p className="font-bold text-ivory truncate max-w-[240px]">{item.name}</p>
                                {item.description && (
                                  <p className="text-[11px] text-ivory/45 truncate max-w-[260px]">{item.description}</p>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-1 flex-wrap max-w-[260px]">
                              {allCats.map((c) => (
                                <span
                                  key={c.id}
                                  className={clsx('px-2 py-0.5 rounded-md text-[10px] font-bold border', getCategoryBadgeClasses(c.name))}
                                >
                                  {c.name}
                                </span>
                              ))}
                              {(item.menuTags ?? []).map((tag) => (
                                <ProductTagBadge key={tag} tag={tag} size="xs" />
                              ))}
                              {allCats.length === 0 && (item.menuTags ?? []).length === 0 && (
                                <span className="text-xs text-ivory/35">—</span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <span className="font-extrabold text-gold tabular-nums">
                              {fmtARS(dp ? dp.displayPrice : item.price)}
                              {item.sellByWeight && (
                                <span className="text-[11px] font-semibold text-ivory/55 ml-1">
                                  / {dp ? dp.unitLabel : (item.unit || 'kg')}
                                </span>
                              )}
                            </span>
                            {dp?.isCustomDisplay && (
                              <span className="block text-[10px] text-ivory/40 tabular-nums">
                                Base: {fmtARS(item.price)} / {dp.baseUnitLabel}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-center whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => toggleDishAvailable(item)}
                              className={clsx(
                                'px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors',
                                !isOutOfStock
                                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/25'
                                  : 'bg-red-500/15 text-red-300 border-red-500/30 hover:bg-red-500/25',
                              )}
                            >
                              {!isOutOfStock
                                ? item.trackMenuStock
                                  ? `Disp. (${item.menuStock ?? 0} u.)`
                                  : 'Disponible'
                                : 'Agotado'}
                            </button>
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openEditDish(item)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-ivory/75 hover:text-gold bg-white/5 hover:bg-gold/10 border border-ivory/10 hover:border-gold/30 transition-colors"
                              >
                                <Pencil className="w-3.5 h-3.5" /> Editar
                              </button>
                              <button
                                type="button"
                                onClick={() => deleteDish(item)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-red-400/80 hover:text-red-300 bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredItems.map((item, visibleIdx) => {
              const isOutOfStock = !item.isAvailable || (item.trackMenuStock && (item.menuStock ?? 0) <= 0 && !item.allowNegativeMenuStock);
              const isLowStock = item.trackMenuStock && !isOutOfStock && (item.menuStock ?? 0) <= (item.menuLowStockThreshold ?? 5);
              const isDragging = dragItemId === item.id;
              const isDragOver = dragOverItemId === item.id && dragItemId !== item.id;
              return (
              <div
                key={item.id}
                draggable={canReorder}
                onDragStart={() => canReorder && setDragItemId(item.id)}
                onDragOver={(e) => {
                  if (!canReorder) return;
                  e.preventDefault();
                  if (dragOverItemId !== item.id) setDragOverItemId(item.id);
                }}
                onDrop={(e) => {
                  if (!canReorder) return;
                  e.preventDefault();
                  handleDropOnItem(item.id);
                }}
                onDragEnd={() => {
                  setDragItemId(null);
                  setDragOverItemId(null);
                }}
                className={clsx(
                  'rounded-2xl bg-navy-light border overflow-hidden flex flex-col justify-between transition-all',
                  canReorder && 'cursor-grab active:cursor-grabbing',
                  isDragging && 'opacity-45 scale-[0.98]',
                  isDragOver && 'ring-2 ring-gold border-gold',
                  !isDragOver && (!isOutOfStock ? 'border-ivory/10' : 'border-red-500/30 opacity-75'),
                )}
              >
                <div>
                  <MediaThumbnail
                    src={item.imageUrl}
                    alt={item.name}
                    kind="dish"
                    aspect="4/3"
                    dimmed={isOutOfStock}
                    className="w-full rounded-none border-0 border-b border-ivory/10"
                    iconClassName="w-8 h-8"
                  >
                    <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5 flex-wrap">
                      {item.isPromo && (
                        <span className="px-2.5 py-0.5 rounded-full bg-orange-500 text-white text-[10px] font-extrabold shadow">
                          {menuPromoTitle || 'Promoción'}
                        </span>
                      )}
                      {item.featured && (
                        <span className="px-2.5 py-0.5 rounded-full bg-gold text-navy text-[10px] font-extrabold inline-flex items-center gap-1 shadow">
                          Destacado
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={!isOutOfStock}
                      onClick={() => toggleDishAvailable(item)}
                      title={isOutOfStock ? 'Clic para volver a habilitar en Carta y POS' : 'Clic para marcar como Agotado'}
                      className={clsx(
                        'absolute top-2.5 right-2.5 z-10 inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-lg text-[11px] font-semibold border transition-all cursor-pointer shadow-md',
                        isOutOfStock
                          ? 'bg-navy-light text-red-400 border-red-500/50'
                          : 'bg-navy-light text-ivory border-ivory/20 hover:border-red-500/40 hover:text-red-400',
                      )}
                    >
                      <span>{isOutOfStock ? 'Agotado' : 'Disponible'}</span>
                      <span
                        className={clsx(
                          'relative inline-flex h-4 w-7 items-center rounded-full transition-colors flex-shrink-0',
                          isOutOfStock ? 'bg-red-500/80' : 'bg-emerald-500',
                        )}
                      >
                        <span
                          className={clsx(
                            'inline-block h-3 w-3 transform rounded-full bg-white shadow transition-transform',
                            isOutOfStock ? 'translate-x-0.5' : 'translate-x-3.5',
                          )}
                        />
                      </span>
                    </button>
                  </MediaThumbnail>

                  <div className="p-4">
                    {(() => {
                      const extraCats = (item.extraCategoryIds ?? [])
                        .filter((cid) => cid !== item.categoryId)
                        .map((cid) => categories.find((c) => c.id === cid))
                        .filter((c): c is Category => Boolean(c));
                      const tags = item.menuTags ?? [];
                      const hasMeta = Boolean(item.category) || extraCats.length > 0 || tags.length > 0 || item.trackMenuStock;
                      if (!hasMeta) return null;
                      return (
                        <div className="flex items-start justify-between gap-2 mb-1.5">
                          <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                            {item.category && (
                              <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold border ${getCategoryBadgeClasses(item.category.name)}`}>
                                {item.category.name}
                              </span>
                            )}
                            {extraCats.map((cat) => (
                              <span
                                key={cat.id}
                                className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold border ${getCategoryBadgeClasses(cat.name)}`}
                              >
                                {cat.name}
                              </span>
                            ))}
                            {tags.map((tag) => (
                              <ProductTagBadge key={tag} tag={tag} size="sm" />
                            ))}
                          </div>
                          {item.trackMenuStock && (
                            <span className={clsx(
                              'text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0',
                              isOutOfStock
                                ? 'bg-red-500/20 text-red-300'
                                : isLowStock
                                  ? 'bg-amber-500/20 text-amber-300'
                                  : 'bg-emerald-500/15 text-emerald-300',
                            )}>
                              {isOutOfStock ? 'Sin stock' : isLowStock ? `Bajo: ${item.menuStock ?? 0} u.` : `Stock: ${item.menuStock ?? 0} u.`}
                            </span>
                          )}
                        </div>
                      );
                    })()}
                    <h3 className="text-sm font-bold text-ivory mt-0.5">{item.name}</h3>
                    {item.description && <p className="text-xs text-ivory/55 mt-1 line-clamp-2">{item.description}</p>}
                    <div className="flex items-center justify-between gap-2 mt-2">
                      {(() => {
                        const dp = item.sellByWeight
                          ? computeDisplayPrice(item.price, item.unit, item.priceDisplayQty, item.priceDisplayUnit)
                          : null;
                        return (
                          <div>
                            <p className="text-base font-extrabold text-gold tabular-nums">
                              {fmtARS(dp ? dp.displayPrice : item.price)}
                              {item.sellByWeight && (
                                <span className="text-[11px] font-semibold text-ivory/55 ml-1">
                                  / {dp ? dp.unitLabel : (item.unit || 'kg')}
                                </span>
                              )}
                            </p>
                            {dp?.isCustomDisplay && (
                              <p className="text-[10px] text-ivory/40 tabular-nums">
                                Base: {fmtARS(item.price)} / {dp.baseUnitLabel}
                              </p>
                            )}
                            {item.currency && item.currency !== 'ARS' && item.foreignPrice != null && (
                              <p className="text-[10px] font-semibold text-emerald-400 tabular-nums">
                                {item.currency} {Number(item.foreignPrice).toLocaleString('es-AR', { maximumFractionDigits: 2 })}
                              </p>
                            )}
                          </div>
                        );
                      })()}
                      {item.trackMenuStock && (
                        <div className="inline-flex items-center gap-1 bg-white/5 border border-ivory/15 rounded-lg p-0.5">
                          <button
                            type="button"
                            onClick={() => adjustMenuStock(item, -1)}
                            className="w-6 h-6 rounded-md hover:bg-white/10 text-ivory text-xs font-bold"
                            title="Restar 1 unidad"
                          >
                            −
                          </button>
                          <span className="min-w-[28px] text-center text-xs font-bold text-ivory tabular-nums">
                            {item.menuStock ?? 0}
                          </span>
                          <button
                            type="button"
                            onClick={() => adjustMenuStock(item, 1)}
                            className="w-6 h-6 rounded-md hover:bg-white/10 text-ivory text-xs font-bold"
                            title="Sumar 1 unidad"
                          >
                            +
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <div className="px-4 py-3 border-t border-ivory/10 flex items-center justify-between gap-2">
                  <button
                    onClick={() => openEditDish(item)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-ivory/75 hover:text-gold"
                  >
                    <Pencil className="w-3.5 h-3.5" /> Editar
                  </button>

                  {canReorder && (
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        disabled={savingOrder || visibleIdx === 0}
                        onClick={() => moveVisibleItem(item.id, -1, filteredItems)}
                        title="Mover antes"
                        className="p-1.5 rounded-lg bg-white/5 hover:bg-gold/15 border border-ivory/10 hover:border-gold/30 text-ivory/70 hover:text-gold disabled:opacity-25 disabled:cursor-not-allowed transition-colors"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={savingOrder || visibleIdx === filteredItems.length - 1}
                        onClick={() => moveVisibleItem(item.id, 1, filteredItems)}
                        title="Mover después"
                        className="p-1.5 rounded-lg bg-white/5 hover:bg-gold/15 border border-ivory/10 hover:border-gold/30 text-ivory/70 hover:text-gold disabled:opacity-25 disabled:cursor-not-allowed transition-colors"
                      >
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  <button
                    onClick={() => deleteDish(item)}
                    className="inline-flex items-center gap-1 text-xs text-red-400 hover:text-red-300"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Eliminar
                  </button>
                </div>
              </div>
              );
            })}
          </div>
            )}
            </div>
            </>
          )}
        </div>
        );
      })()}

      {/* ═══ TAB 3: CÓDIGO QR DE LA CARTA ═══ */}
      {tab === 'qr' && baseCartaUrl && (
        <div className="space-y-5 max-w-3xl">
          <div className="rounded-2xl bg-navy-light border border-ivory/10 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <h3 className="text-sm font-bold text-ivory">Link de tu Carta Digital</h3>
              <p className="text-xs text-gold font-mono break-all">{baseCartaUrl}</p>
            </div>
            <div className="flex items-center gap-2 flex-shrink-0 flex-wrap">
              <button
                type="button"
                onClick={() => { navigator.clipboard.writeText(baseCartaUrl); toast.success('Link copiado'); }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory"
              >
                <Copy className="w-3.5 h-3.5" /> Copiar link
              </button>
              <button
                type="button"
                disabled={downloadingQr}
                onClick={() => handleDownloadQr(baseCartaUrl, `qr-${tenant?.slug || 'carta'}.png`)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-bold disabled:opacity-50 transition-colors"
              >
                {downloadingQr ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                Descargar QR
              </button>
            </div>
          </div>

          <div className="rounded-2xl bg-navy-light border border-ivory/10 p-6 flex flex-col sm:flex-row items-center gap-6">
            <div className="bg-white p-3.5 rounded-2xl flex-shrink-0 shadow-lg">
              <img
                src={`https://api.qrserver.com/v1/create-qr-code/?size=260x260&margin=12&data=${encodeURIComponent(baseCartaUrl)}`}
                alt={`QR ${tenant?.name ?? 'Carta Digital'}`}
                width={200}
                height={200}
                className="block"
              />
            </div>
            <div className="space-y-3 text-center sm:text-left">
              <div>
                <h4 className="text-base font-bold text-ivory">QR de {tenant?.name ?? 'tu Carta Digital'}</h4>
                <p className="text-xs text-ivory/60 max-w-md leading-relaxed mt-1">
                  Descargá la imagen en alta calidad para imprimirla y pegarla en tus mesas, mostrador o vidriera. El código es único para tu negocio y se actualiza automáticamente cada vez que modificás tu carta.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={downloadingQr}
                  onClick={() => handleDownloadQr(baseCartaUrl, `qr-${tenant?.slug || 'carta'}.png`)}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold disabled:opacity-50 transition-colors"
                >
                  {downloadingQr ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                  Descargar QR (PNG)
                </button>
                <a
                  href={baseCartaUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-gold" /> Abrir Carta Pública
                </a>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ═══ TAB 4: PERSONALIZAR CARTA PÚBLICA ═══ */}
      {tab === 'design' && user?.role === 'ADMIN' && (
        <div className="bg-navy-light border border-gold/15 rounded-2xl overflow-hidden max-w-3xl">
          <div className="px-5 py-4 border-b border-gold/10 flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <Palette className="w-4 h-4 text-gold" />
              <div>
                <h3 className="text-sm font-semibold text-ivory">Personalizar Carta Pública</h3>
                <p className="text-[11px] text-ivory/45">
                  Foto de portada del local, subtítulo y color de acento visibles para tus clientes.
                </p>
              </div>
            </div>
            {baseCartaUrl && (
              <a
                href={baseCartaUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs text-gold hover:underline inline-flex items-center gap-1"
              >
                Ver Carta Pública <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>

          <div className="p-5 space-y-5">
            {/* Vista previa en vivo del encabezado */}
            <div className="rounded-xl border border-ivory/15 overflow-hidden bg-navy">
              <div className="relative overflow-hidden bg-gradient-to-br from-navy-light via-navy to-navy-muted">
                {menuBannerUrl ? (
                  <>
                    <img src={menuBannerUrl} alt="Portada" className="absolute inset-0 w-full h-full object-cover" />
                    <div className="absolute inset-0 bg-gradient-to-t from-navy via-navy/75 to-navy/35" />
                  </>
                ) : (
                  <div className="pointer-events-none absolute -top-24 right-0 w-72 h-72 rounded-full bg-gold/15 blur-[90px]" />
                )}
                <div className={`relative px-5 ${menuBannerUrl ? 'pt-16 pb-5' : 'pt-6 pb-5'}`}>
                  <h4 className="text-xl font-extrabold text-ivory drop-shadow">{tenant?.name ?? 'Tu Comercio'}</h4>
                  {menuSubtitle && <p className="text-xs text-ivory/80 mt-1 max-w-lg">{menuSubtitle}</p>}
                  <div className="flex items-center gap-4 text-xs text-ivory/75 mt-2 flex-wrap">
                    {tenant?.address && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5" style={{ color: menuAccentColor }} /> {tenant.address}
                      </span>
                    )}
                    {tenant?.phone && (
                      <span className="inline-flex items-center gap-1">
                        <Phone className="w-3.5 h-3.5" style={{ color: menuAccentColor }} /> {tenant.phone}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Foto de fondo */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <label className="block text-xs font-semibold text-ivory/75">Foto de portada / fondo del comercio</label>
                <span className="px-2 py-0.5 rounded-md bg-gold/12 border border-gold/25 text-gold text-[10px] font-semibold">
                  Recomendado: 1200 × 400 px (3:1)
                </span>
              </div>
              <p className="text-[11px] text-ivory/45">
                Al subir una foto se abre el recortador con la proporción exacta del banner superior de tu Carta Pública.
              </p>
              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-gold/15 hover:bg-gold/25 border border-gold/30 text-xs font-semibold text-gold cursor-pointer transition-colors">
                  <Upload className="w-3.5 h-3.5" /> Subir foto desde PC / celular
                  <input type="file" accept="image/*" onChange={handleBannerUpload} className="hidden" />
                </label>
                {menuBannerUrl && (
                  <button
                    type="button"
                    onClick={() => setMenuBannerUrl('')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 text-xs font-semibold text-red-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Quitar foto
                  </button>
                )}
              </div>
              <input
                value={menuBannerUrl.startsWith('data:') ? '' : menuBannerUrl}
                onChange={(e) => setMenuBannerUrl(e.target.value)}
                placeholder="O pegá una URL de imagen (https://...)"
                className="w-full bg-white/5 border border-ivory/15 rounded-xl px-3.5 py-2 text-xs text-ivory placeholder:text-ivory/30 outline-none focus:border-gold"
              />
            </div>

            {/* Subtítulo / horario */}
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-ivory/75">Subtítulo / horario del local (opcional)</label>
              <input
                value={menuSubtitle}
                onChange={(e) => setMenuSubtitle(e.target.value)}
                maxLength={180}
                placeholder="Ej: Cocina artesanal · Abierto de martes a domingo de 19 a 00 hs"
                className="w-full bg-white/5 border border-ivory/15 rounded-xl px-3.5 py-2.5 text-sm text-ivory placeholder:text-ivory/30 outline-none focus:border-gold"
              />
            </div>

            {/* Color de acento */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-ivory/75">Color de acento</label>
              <div className="flex flex-wrap items-center gap-3 p-3 rounded-2xl bg-navy border border-ivory/15">
                <label
                  className="relative flex items-center gap-3 cursor-pointer group flex-1 min-w-[200px]"
                  title="Elegir color de acento"
                >
                  <span
                    className="w-11 h-11 rounded-xl border-2 border-white/20 group-hover:border-gold/70 shadow-inner flex-shrink-0 transition-all"
                    style={{ backgroundColor: menuAccentColor }}
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-ivory group-hover:text-gold transition-colors">
                      Elegir color de tu marca
                    </p>
                    <p className="text-[11px] text-ivory/45">
                      Tocá el recuadro para abrir el selector cromático
                    </p>
                  </div>
                  <input
                    type="color"
                    value={/^#[0-9a-fA-F]{6}$/.test(menuAccentColor) ? menuAccentColor : '#efba34'}
                    onChange={(e) => setMenuAccentColor(e.target.value)}
                    className="sr-only"
                  />
                </label>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={menuAccentColor}
                    onChange={(e) => setMenuAccentColor(e.target.value)}
                    maxLength={7}
                    placeholder="#efba34"
                    className="w-24 bg-white/5 border border-ivory/15 focus:border-gold rounded-xl px-3 py-2 text-xs font-mono font-bold text-ivory uppercase text-center outline-none"
                  />
                  {menuAccentColor.toLowerCase() !== '#efba34' && (
                    <button
                      type="button"
                      onClick={() => setMenuAccentColor('#efba34')}
                      className="px-2.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/10 text-[11px] font-semibold text-ivory/65 hover:text-ivory transition-colors"
                    >
                      Restablecer
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Título de Promociones */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-ivory/75">Título de la sección Promociones</label>
              <input
                value={menuPromoTitle}
                onChange={(e) => setMenuPromoTitle(e.target.value)}
                maxLength={40}
                placeholder="Promociones"
                className="w-full bg-white/5 border border-ivory/15 rounded-xl px-3.5 py-2.5 text-sm text-ivory placeholder:text-ivory/30 outline-none focus:border-gold"
              />
              <p className="text-[10px] text-ivory/45">
                Solo aparece arriba de la Carta cuando tenés al menos 1 producto marcado como Promoción. El modo claro/oscuro ahora lo elige cada cliente directo en la Carta Pública.
              </p>
            </div>

            <div className="flex justify-end pt-2 border-t border-ivory/10">
              <button
                type="button"
                disabled={savingDesign}
                onClick={handleSaveDesign}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gold hover:bg-gold-light text-navy font-bold text-sm disabled:opacity-50 transition-colors"
              >
                {savingDesign ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                Guardar personalización
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ═══ TAB 4: PERSONALIZAR CARTA PÚBLICA ═══ */}
      {/* ═══ MODAL CREAR / EDITAR PLATO ═══ */}
      {dishModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDishModal(null);
          }}
        >
          <form
            onSubmit={handleSaveDish}
            className="bg-navy-light border border-ivory/15 rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden"
          >
            {/* Header minimalista */}
            <div className="px-5 py-3.5 border-b border-ivory/10 flex items-center justify-between gap-3 shrink-0">
              <div>
                <h3 className="text-sm sm:text-base font-bold text-ivory leading-tight">
                  {dishModal === 'new' ? 'Nuevo plato en la Carta' : 'Editar plato'}
                </h3>
                <p className="text-[11px] text-ivory/45 mt-0.5">
                  Visible en tu Carta Digital QR y Punto de Venta.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDishModal(null)}
                className="p-1.5 text-ivory/50 hover:text-ivory hover:bg-white/5 rounded-xl transition-colors flex-shrink-0"
                aria-label="Cerrar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Pestañas minimalistas */}
            <div className="px-5 border-b border-ivory/10 flex items-center gap-5 shrink-0">
              {([
                { key: 'basic' as const, label: 'Básico' },
                { key: 'options' as const, label: 'Stock y Peso' },
                ...((tenant?.modifiersEnabled || tenant?.recipesEnabled)
                  ? [{ key: 'extras' as const, label: 'Adicionales y Receta' }]
                  : []),
              ]).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setDishTab(tab.key)}
                  className={clsx(
                    'py-2.5 text-xs font-semibold border-b-2 -mb-px transition-colors',
                    dishTab === tab.key
                      ? 'border-gold text-gold'
                      : 'border-transparent text-ivory/50 hover:text-ivory',
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {dishTab === 'basic' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-start">
                  {/* Columna izquierda: Foto compacta + Nombre/Precio alineados + Descripción */}
                  <div className="space-y-3.5">
                    <div className="flex items-center gap-3 p-2.5 rounded-xl bg-white/[0.03] border border-ivory/10">
                      <div className="w-20 aspect-[4/3] rounded-xl bg-navy-muted border border-ivory/15 overflow-hidden flex items-center justify-center flex-shrink-0">
                        {dishForm.imageUrl ? (
                          <img src={dishForm.imageUrl} alt="Preview" className="w-full h-full object-cover" />
                        ) : (
                          <UtensilsCrossed className="w-5 h-5 text-ivory/25" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-[11px] font-semibold text-ivory cursor-pointer transition-colors">
                            <Upload className="w-3 h-3 text-gold" /> Subir foto
                            <input type="file" accept="image/*" onChange={handlePhotoUpload} className="hidden" />
                          </label>
                          {dishForm.imageUrl && (
                            <>
                              <button
                                type="button"
                                onClick={() => setCropTarget({ src: dishForm.imageUrl, kind: 'dish' })}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-[11px] text-ivory/75"
                                title="Recortar"
                              >
                                <Crop className="w-3 h-3 text-gold" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDishForm((f) => ({ ...f, imageUrl: '' }))}
                                className="p-1 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-400"
                                title="Quitar foto"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </>
                          )}
                        </div>
                        <input
                          value={dishForm.imageUrl.startsWith('data:') ? '' : dishForm.imageUrl}
                          onChange={(e) => setDishForm({ ...dishForm, imageUrl: e.target.value })}
                          placeholder="O pegá URL de imagen (4:3)"
                          className="w-full bg-navy/60 border border-ivory/10 rounded-lg px-2.5 py-1 text-[11px] text-ivory outline-none focus:border-gold"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                      <div className="sm:col-span-7 min-w-0">
                        <div className="h-6 flex items-center mb-1">
                          <label className="block text-xs font-semibold text-ivory/75">Nombre del plato *</label>
                        </div>
                        <input
                          required
                          value={dishForm.name}
                          onChange={(e) => setDishForm({ ...dishForm, name: e.target.value })}
                          placeholder="ej: Hamburguesa Doble Cheddar"
                          className="w-full h-10 bg-white/5 border border-ivory/15 rounded-xl px-3 text-sm text-ivory outline-none focus:border-gold"
                        />
                      </div>
                      <div className="sm:col-span-5 min-w-0">
                        <div className="h-6 flex items-center justify-between gap-1.5 mb-1">
                          <label className="block text-xs font-semibold text-ivory/75 whitespace-nowrap">
                            {dishForm.sellByWeight
                              ? `Precio / ${dishForm.unit || 'kg'} *`
                              : tenant?.multiCurrencyEnabled
                                ? 'Precio *'
                                : 'Precio ($) *'}
                          </label>
                          {tenant?.multiCurrencyEnabled && (
                            <div className="inline-flex rounded-lg bg-navy border border-ivory/15 p-0.5 shrink-0">
                              {(['ARS', 'USD', 'EUR'] as const).map((cur) => (
                                <button
                                  key={cur}
                                  type="button"
                                  onClick={() => setDishForm((f) => ({ ...f, currency: cur }))}
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold leading-none transition-colors ${
                                    dishForm.currency === cur ? 'bg-gold text-navy' : 'text-ivory/55 hover:text-ivory'
                                  }`}
                                >
                                  {cur}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                        <div className="relative">
                          <input
                            type="number" min="0" step="any" required
                            value={dishForm.price}
                            onChange={(e) => setDishForm({ ...dishForm, price: e.target.value })}
                            placeholder={dishForm.currency !== 'ARS' ? 'ej: 12.50' : dishForm.sellByWeight ? 'ej: 40000' : '9500'}
                            className={`w-full h-10 bg-white/5 border border-ivory/15 rounded-xl text-sm text-ivory tabular-nums outline-none focus:border-gold ${
                              dishForm.sellByWeight ? 'pl-3 pr-11' : 'px-3'
                            }`}
                          />
                          {dishForm.sellByWeight && (
                            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-bold text-gold">
                              /{dishForm.unit || 'kg'}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    {tenant?.multiCurrencyEnabled && dishForm.currency !== 'ARS' && Number(dishForm.price) > 0 && (() => {
                      const rate = dishForm.currency === 'USD' ? Number(tenant.usdRateValue || 0) : Number(tenant.eurRateValue || 0);
                      if (!rate) return null;
                      const roundTo = tenant.currencyRoundTo ?? 100;
                      const raw = Number(dishForm.price) * rate;
                      const estArs = roundTo > 0 ? Math.round(raw / roundTo) * roundTo : Math.round(raw * 100) / 100;
                      return (
                        <p className="text-[11px] text-emerald-400 font-semibold -mt-1.5 tabular-nums">
                          ≈ {fmtARS(estArs)} ARS (1 {dishForm.currency} = {fmtARS(rate)})
                        </p>
                      );
                    })()}

                <div>
                  <label className="block text-xs font-semibold text-ivory/75 mb-1">Descripción breve</label>
                  <textarea
                    rows={3}
                    value={dishForm.description}
                    onChange={(e) => setDishForm({ ...dishForm, description: e.target.value })}
                    placeholder="ej: Medallón 180g, cheddar fundido, panceta crocante y papas fritas..."
                    className="w-full bg-white/5 border border-ivory/15 rounded-xl px-3.5 py-2 text-sm text-ivory outline-none focus:border-gold resize-none"
                  />
                </div>
              </div>

              {/* Columna derecha: Categorías + Etiquetas + Destacados + Stock */}
              <div className="space-y-4">

            {/* Categorías múltiples (incluye categoría fija no eliminable Promociones y Recomendados) */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-xs font-semibold text-ivory/75">
                  Categorías <span className="font-normal text-ivory/45">(opcional · podés elegir una o varias)</span>
                </label>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {/* Categoría especial unificada y no eliminable: Promociones / Recomendados */}
                <button
                  type="button"
                  onClick={() => setDishForm((f) => ({ ...f, isPromo: !f.isPromo, featured: false }))}
                  title="Categoría del sistema no eliminable: muestra el plato destacado arriba de la Carta"
                  className={clsx(
                    'px-3 py-1 rounded-full text-xs font-semibold border transition-colors',
                    dishForm.isPromo
                      ? 'bg-gold text-navy border-gold'
                      : 'bg-white/5 text-ivory/65 border-ivory/15 hover:border-gold/40',
                  )}
                >
                  {menuPromoTitle || 'Promociones'}
                </button>

                {categories
                  .filter((c) => c.name.trim().toLowerCase() !== (menuPromoTitle || 'Promociones').trim().toLowerCase())
                  .map((c) => {
                    const isPrimary = dishForm.categoryId === c.id;
                    const isExtra = dishForm.extraCategoryIds.includes(c.id);
                    const selected = isPrimary || isExtra;
                    return (
                      <span
                        key={c.id}
                        className={clsx(
                          'inline-flex items-center gap-1 pl-3 pr-1.5 py-1 rounded-full text-xs font-semibold border transition-colors',
                          selected
                            ? 'bg-gold text-navy border-gold'
                            : 'bg-white/5 text-ivory/65 border-ivory/15 hover:border-gold/40',
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setDishForm((f) => {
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
                        >
                          {c.name}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteMenuCategory(c)}
                          title={`Eliminar categoría "${c.name}"`}
                          className="p-0.5 rounded-full hover:bg-black/20 opacity-60 hover:opacity-100"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    );
                  })}
              </div>
              <input
                value={dishForm.newCategoryName}
                onChange={(e) => setDishForm({ ...dishForm, newCategoryName: e.target.value })}
                placeholder="+ O escribir nombre de nueva categoría (ej: Hamburguesas)"
                className="w-full bg-white/5 border border-ivory/15 rounded-xl px-3.5 py-2 text-xs text-ivory outline-none focus:border-gold"
              />
            </div>

            {/* Etiquetas editables por rubro */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-xs font-semibold text-ivory/75">Etiquetas</label>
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
                    className="w-32 bg-white/5 border border-ivory/15 focus:border-gold rounded-lg px-2 py-1 text-[11px] text-ivory outline-none"
                  />
                  <button
                    type="button"
                    disabled={savingTags || !newTagInput.trim()}
                    onClick={handleAddCustomTag}
                    className="px-2 py-1 rounded-lg bg-gold/15 hover:bg-gold/25 border border-gold/30 text-[11px] font-bold text-gold disabled:opacity-40"
                  >
                    + Agregar
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {availableTags.map((tag) => {
                  const active = dishForm.menuTags.includes(tag);
                  const isProtected = isProtectedSystemTag(tag);
                  return (
                    <span
                      key={tag}
                      title={isProtected ? 'Etiqueta de advertencia del sistema (no eliminable)' : undefined}
                      className={clsx(
                        'inline-flex items-center gap-1 py-1 rounded-full text-xs font-semibold border transition-colors',
                        isProtected ? 'px-2.5' : 'pl-3 pr-1.5',
                        active ? 'bg-gold text-navy border-gold' : 'bg-white/5 text-ivory/70 border-ivory/15 hover:border-gold/40',
                      )}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setDishForm((f) => ({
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
            </div>
              </div>
                </div>
              )}

            {dishTab === 'options' && (
              <div className="space-y-3.5">
            {/* Venta por peso / balanza (solo si está habilitada en Hardware) */}
            {tenant?.weighingScaleEnabled && (
              <div className="rounded-2xl bg-white/[0.03] border border-amber-500/25 p-3.5 space-y-2.5">
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <div>
                    <p className="text-xs font-bold text-ivory">Venta por peso / fracción (kg, g, lt)</p>
                    <p className="text-[11px] text-ivory/50">En Carta Pública y POS el cliente elige cuánto peso quiere.</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={dishForm.sellByWeight}
                    onChange={(e) =>
                      setDishForm((f) => ({
                        ...f,
                        sellByWeight: e.target.checked,
                        unit: e.target.checked && f.unit === 'u' ? 'kg' : f.unit,
                      }))
                    }
                    className="w-4 h-4 accent-gold cursor-pointer"
                  />
                </label>
                {dishForm.sellByWeight && (
                  <div className="space-y-3 pt-1.5 border-t border-ivory/10">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-ivory/70 mb-1">Unidad base</label>
                        <select
                          value={dishForm.unit}
                          onChange={(e) => {
                            const nextUnit = e.target.value as 'u' | 'kg' | 'g' | 'lt' | 'm';
                            const compat = getCompatibleDisplayUnits(nextUnit);
                            setDishForm((f) => ({
                              ...f,
                              unit: nextUnit,
                              priceDisplayUnit: compat.some((c) => c.value === f.priceDisplayUnit)
                                ? f.priceDisplayUnit
                                : getDefaultDisplayUnitForBase(nextUnit),
                            }));
                          }}
                          className="w-full bg-navy border border-ivory/15 rounded-xl px-3 py-1.5 text-xs text-ivory outline-none"
                        >
                          <option value="kg">Kilogramo (kg)</option>
                          <option value="g">Gramo (g)</option>
                          <option value="lt">Litro (lt)</option>
                          <option value="m">Metro (m)</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-ivory/70 mb-1">PLU balanza (5 dígitos)</label>
                        <input
                          value={dishForm.scalePlu}
                          onChange={(e) => setDishForm((f) => ({ ...f, scalePlu: e.target.value.replace(/\D/g, '').slice(0, 5) }))}
                          placeholder="Ej: 00123"
                          className="w-full bg-white/5 border border-ivory/15 rounded-xl px-3 py-1.5 text-xs font-mono text-ivory outline-none focus:border-gold"
                        />
                      </div>
                    </div>

                    {/* Mostrar precio en Carta por otra fracción/unidad (ej: 100g cuando se carga en kg) */}
                    <div className="rounded-xl bg-navy/60 border border-ivory/10 p-2.5 space-y-2">
                      <label className="block text-[11px] font-semibold text-ivory/75">
                        Mostrar precio en Carta por <span className="font-normal text-ivory/40">(opcional · ej: 100 g)</span>
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={dishForm.priceDisplayQty}
                          onChange={(e) => setDishForm((f) => ({ ...f, priceDisplayQty: e.target.value }))}
                          placeholder="Ej: 100 (vacío = normal)"
                          className="w-full bg-white/5 border border-ivory/15 rounded-lg px-2.5 py-1.5 text-xs text-ivory placeholder-ivory/30 outline-none focus:border-gold [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                        />
                        <select
                          value={dishForm.priceDisplayUnit}
                          onChange={(e) => setDishForm((f) => ({ ...f, priceDisplayUnit: e.target.value as DisplayWeightUnit }))}
                          className="w-full bg-navy border border-ivory/15 rounded-lg px-2.5 py-1.5 text-xs text-ivory outline-none focus:border-gold"
                        >
                          {getCompatibleDisplayUnits(dishForm.unit).map((opt) => (
                            <option key={opt.value} value={opt.value}>{opt.label}</option>
                          ))}
                        </select>
                      </div>
                      {(() => {
                        const basePriceNum = parseFloat(dishForm.price);
                        if (!Number.isFinite(basePriceNum) || basePriceNum <= 0) return null;
                        const preview = computeDisplayPrice(
                          basePriceNum,
                          dishForm.unit,
                          dishForm.priceDisplayQty,
                          dishForm.priceDisplayUnit,
                        );
                        return (
                          <div className="flex items-center justify-between gap-2 text-[11px] px-2.5 py-1.5 rounded-lg bg-gold/10 border border-gold/25">
                            <span className="text-ivory/75">Vista previa en Carta:</span>
                            <span className="font-extrabold text-gold tabular-nums">
                              {fmtARS(preview.displayPrice)} / {preview.unitLabel}
                            </span>
                          </div>
                        );
                      })()}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Control de disponibilidad y Stock Numérico en Carta */}
            <div className="rounded-2xl bg-white/[0.03] border border-ivory/10 p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold text-ivory">Control de Stock Numérico en Carta</p>
                  <p className="text-[11px] text-ivory/50">Ideal para bebidas, postres envasados o porciones limitadas sin activar Inventario.</p>
                </div>
                <input
                  type="checkbox"
                  checked={dishForm.trackMenuStock}
                  onChange={(e) => setDishForm({ ...dishForm, trackMenuStock: e.target.checked })}
                  className="w-4 h-4 accent-gold cursor-pointer"
                />
              </div>

              {dishForm.trackMenuStock && (
                <div className="space-y-2.5 pt-1 border-t border-ivory/10">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-ivory/70 mb-1">Stock disponible (unidades)</label>
                      <input
                        type="number"
                        min="0"
                        value={dishForm.menuStock}
                        onChange={(e) => setDishForm({ ...dishForm, menuStock: e.target.value })}
                        className="w-full bg-white/5 border border-ivory/15 rounded-xl px-3 py-1.5 text-sm text-ivory outline-none focus:border-gold"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-ivory/70 mb-1">Alerta de stock bajo</label>
                      <input
                        type="number"
                        min="0"
                        value={dishForm.menuLowStockThreshold}
                        onChange={(e) => setDishForm({ ...dishForm, menuLowStockThreshold: e.target.value })}
                        className="w-full bg-white/5 border border-ivory/15 rounded-xl px-3 py-1.5 text-sm text-ivory outline-none focus:border-gold"
                      />
                    </div>
                  </div>
                  <label className="inline-flex items-center gap-2 text-[11px] text-ivory/75 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={dishForm.allowNegativeMenuStock}
                      onChange={(e) => setDishForm({ ...dishForm, allowNegativeMenuStock: e.target.checked })}
                      className="accent-gold"
                    />
                    Permitir vender en negativo (si está desmarcado, se pausa automáticamente al llegar a 0)
                  </label>
                </div>
              )}
            </div>
              </div>
            )}

            {dishTab === 'extras' && (
              <RecipeModifiersEditor
                productId={dishModal && dishModal !== 'new' ? dishModal.id : null}
                salePrice={parseFloat(dishForm.price) || 0}
                modifiersEnabled={Boolean(tenant?.modifiersEnabled)}
                recipesEnabled={Boolean(tenant?.recipesEnabled)}
                modifierGroups={dishForm.modifierGroups}
                onChangeModifiers={(groups) => setDishForm((f) => ({ ...f, modifierGroups: groups }))}
                recipeRows={dishForm.recipeRows}
                onChangeRecipeRows={(rows) => setDishForm((f) => ({ ...f, recipeRows: rows }))}
              />
            )}
            </div>

            <div className="px-5 py-3.5 border-t border-ivory/10 bg-navy/40 flex items-center justify-end gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setDishModal(null)}
                className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/75 transition-colors"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingDish}
                className="inline-flex items-center justify-center gap-2 px-5 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy font-bold text-xs disabled:opacity-50 transition-colors"
              >
                {savingDish && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Guardar Plato
              </button>
            </div>
          </form>
        </div>
      )}
      {/* Modal de recorte de foto (producto 4:3 o portada 3:1) */}
      {cropTarget && (
        <ImageCropModal
          imageSrc={cropTarget.src}
          aspectRatio={cropTarget.kind === 'dish' ? 4 / 3 : 3 / 1}
          outputWidth={cropTarget.kind === 'dish' ? 800 : 1200}
          outputHeight={cropTarget.kind === 'dish' ? 600 : 400}
          title={cropTarget.kind === 'dish' ? 'Recortar foto del producto' : 'Recortar foto de portada'}
          recommendedLabel={cropTarget.kind === 'dish' ? '800 × 600 px (4:3)' : '1200 × 400 px (3:1)'}
          onCancel={() => setCropTarget(null)}
          onConfirm={(croppedDataUrl) => {
            if (cropTarget.kind === 'dish') {
              setDishForm((f) => ({ ...f, imageUrl: croppedDataUrl }));
              toast.success('Foto recortada y lista');
            } else {
              setMenuBannerUrl(croppedDataUrl);
              toast.success('Portada recortada. Guardá los cambios para publicarla.');
            }
            setCropTarget(null);
          }}
        />
      )}
      {importModalOpen && (
        <SmartExcelImportModal
          mode="MENU"
          multiCurrencyEnabled={Boolean(tenant?.multiCurrencyEnabled)}
          onClose={() => setImportModalOpen(false)}
          onImported={() => loadAll(true)}
        />
      )}

      {bulkPriceOpen && (
        <BulkPriceModal
          scope="MENU"
          categories={categories}
          onClose={() => setBulkPriceOpen(false)}
          onSuccess={loadAll}
        />
      )}
    </div>
  );
}
