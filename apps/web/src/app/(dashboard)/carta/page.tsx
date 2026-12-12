'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import {
  UtensilsCrossed, QrCode, RefreshCw, CheckCircle2, ChefHat,
  Bell, DollarSign, ExternalLink, Copy, Printer, XCircle, Loader2,
  Plus, Pencil, Trash2, Upload, Maximize2, Minimize2, Sparkles, Clock, X, Info, Settings, ArrowRight,
} from 'lucide-react';
import Link from 'next/link';
import { toast } from 'sonner';
import { clsx } from 'clsx';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { useRealtime } from '@/context/RealtimeContext';
import { CustomSelect } from '@/components/ui/CustomSelect';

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
  featured: boolean;
  price: string;
  isActive: boolean;
  isAvailable: boolean;
  trackMenuStock: boolean;
  menuStock: number | null;
  menuLowStockThreshold: number | null;
  allowNegativeMenuStock: boolean;
  categoryId: string;
  category: { id: string; name: string };
}

interface Category { id: string; name: string }

const AVAILABLE_TAGS = ['Destacado', 'Veggie', 'Sin TACC', 'Picante'];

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
  const { tenant, subscription } = useAuth();
  const [tab, setTab] = useState<'kds' | 'menu' | 'qr'>('menu');
  const operatesWithTables = tenant?.operatesWithTables !== false;
  const [orders, setOrders] = useState<MenuOrder[]>([]);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [tableCount, setTableCount] = useState(10);
  const [chargingId, setChargingId] = useState<string | null>(null);
  const [origin, setOrigin] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const kdsRef = useRef<HTMLDivElement>(null);

  // Dish modal
  const [dishModal, setDishModal] = useState<MenuItem | 'new' | null>(null);
  const [savingDish, setSavingDish] = useState(false);
  const [dishForm, setDishForm] = useState({
    name: '',
    description: '',
    price: '',
    categoryId: '',
    newCategoryName: '',
    imageUrl: '',
    menuTags: [] as string[],
    featured: false,
    isActive: true,
    isAvailable: true,
    trackMenuStock: false,
    menuStock: '20',
    menuLowStockThreshold: '5',
    allowNegativeMenuStock: false,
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
        api.get<{ categories: Category[]; items: MenuItem[] }>('/menu/items'),
      ]);
      setOrders(ordRes.data);
      setCategories(menuRes.data.categories ?? []);
      setItems(menuRes.data.items ?? []);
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
      categoryId: categories[0]?.id ?? '',
      newCategoryName: '', imageUrl: '',
      menuTags: [], featured: false, isActive: true,
      isAvailable: true, trackMenuStock: false,
      menuStock: '20', menuLowStockThreshold: '5', allowNegativeMenuStock: false,
    });
    setDishModal('new');
  };

  const openEditDish = (item: MenuItem) => {
    setDishForm({
      name: item.name,
      description: item.description ?? '',
      price: String(Number(item.price)),
      categoryId: item.categoryId,
      newCategoryName: '',
      imageUrl: item.imageUrl ?? '',
      menuTags: item.menuTags ?? [],
      featured: item.featured,
      isActive: item.isActive,
      isAvailable: item.isAvailable ?? true,
      trackMenuStock: Boolean(item.trackMenuStock),
      menuStock: item.menuStock !== null && item.menuStock !== undefined ? String(item.menuStock) : '20',
      menuLowStockThreshold: item.menuLowStockThreshold !== null && item.menuLowStockThreshold !== undefined ? String(item.menuLowStockThreshold) : '5',
      allowNegativeMenuStock: Boolean(item.allowNegativeMenuStock),
    });
    setDishModal(item);
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file);
      setDishForm((f) => ({ ...f, imageUrl: dataUrl }));
      toast.success('Foto cargada');
    } catch {
      toast.error('No se pudo procesar la foto');
    }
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
        categoryId: dishForm.newCategoryName.trim() ? undefined : (dishForm.categoryId || undefined),
        newCategoryName: dishForm.newCategoryName.trim() || undefined,
        imageUrl: dishForm.imageUrl.trim() || null,
        menuTags: dishForm.menuTags,
        featured: dishForm.featured,
        isActive: dishForm.isActive,
        isAvailable: dishForm.isAvailable,
        trackMenuStock: dishForm.trackMenuStock,
        menuStock: dishForm.trackMenuStock ? Math.max(0, parseInt(dishForm.menuStock, 10) || 0) : null,
        menuLowStockThreshold: dishForm.trackMenuStock ? Math.max(0, parseInt(dishForm.menuLowStockThreshold, 10) || 0) : null,
        allowNegativeMenuStock: dishForm.trackMenuStock ? dishForm.allowNegativeMenuStock : false,
      };
      if (dishModal === 'new') {
        await api.post('/menu/items', payload);
        toast.success('Plato agregado a la Carta');
      } else if (dishModal) {
        await api.patch(`/menu/items/${dishModal.id}`, payload);
        toast.success('Plato actualizado');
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
    if (!confirm(`¿Eliminar "${item.name}" de la Carta?`)) return;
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
            <UtensilsCrossed className="w-5 h-5 text-gold" />
            Carta Digital QR
          </h2>
          <p className="text-sm text-ivory/60 mt-0.5">
            Gestioná tu catálogo de platos con fotos y generá los códigos QR de tu comercio.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Link
            href="/pedidos"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold shadow-md shadow-gold/20 transition-all"
          >
            <ChefHat className="w-4 h-4" />
            Monitor de Pedidos
            {pendingOrders.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-navy text-gold text-[10px] font-extrabold">
                {pendingOrders.length}
              </span>
            )}
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
          {baseCartaUrl && (
            <a
              href={baseCartaUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory"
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

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => setTab('menu')}
          className={clsx(
            'inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold border transition-all',
            tab === 'menu' ? 'bg-gold/15 text-gold border-gold/35' : 'bg-navy-light text-ivory/60 border-ivory/10 hover:text-ivory',
          )}
        >
          <UtensilsCrossed className="w-4 h-4" />
          Platos y Fotos ({items.length})
        </button>
        <button
          onClick={() => setTab('qr')}
          className={clsx(
            'inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold border transition-all',
            tab === 'qr' ? 'bg-gold/15 text-gold border-gold/35' : 'bg-navy-light text-ivory/60 border-ivory/10 hover:text-ivory',
          )}
        >
          <QrCode className="w-4 h-4" />
          {operatesWithTables ? 'Códigos QR de Mesas' : 'Código QR de la Carta'}
        </button>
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
      {tab === 'menu' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-xs text-ivory/60">
              Cargá fotos, descripciones, etiquetas y prendé o apagá platos si se agotan.
            </p>
            <button
              onClick={openNewDish}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gold hover:bg-gold-light text-navy font-bold text-sm shadow-lg shadow-gold/20"
            >
              <Plus className="w-4 h-4" /> Agregar Plato
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {items.map((item) => {
              const isOutOfStock = !item.isAvailable || (item.trackMenuStock && (item.menuStock ?? 0) <= 0 && !item.allowNegativeMenuStock);
              const isLowStock = item.trackMenuStock && !isOutOfStock && (item.menuStock ?? 0) <= (item.menuLowStockThreshold ?? 5);
              return (
              <div
                key={item.id}
                className={clsx(
                  'rounded-2xl bg-navy-light border overflow-hidden flex flex-col justify-between transition-all',
                  !isOutOfStock ? 'border-ivory/10' : 'border-red-500/30 opacity-75',
                )}
              >
                <div>
                  <div className="relative h-36 bg-navy-muted">
                    {item.imageUrl ? (
                      <img src={item.imageUrl} alt={item.name} className={clsx('w-full h-full object-cover', isOutOfStock && 'grayscale')} />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <UtensilsCrossed className="w-8 h-8 text-gold/25" />
                      </div>
                    )}
                    {item.featured && (
                      <span className="absolute top-2.5 left-2.5 px-2.5 py-0.5 rounded-full bg-gold text-navy text-[10px] font-extrabold inline-flex items-center gap-1">
                        <Sparkles className="w-3 h-3" /> Destacado
                      </span>
                    )}
                    <button
                      onClick={() => toggleDishAvailable(item)}
                      title="Toque rápido para pausar o reactivar en Carta, POS y KDS"
                      className={clsx(
                        'absolute top-2.5 right-2.5 px-2.5 py-1 rounded-full text-[10px] font-bold shadow transition-colors',
                        !isOutOfStock ? 'bg-emerald-600 hover:bg-emerald-500 text-white' : 'bg-red-600 hover:bg-red-500 text-white',
                      )}
                    >
                      {!isOutOfStock ? 'Disponible' : 'Agotado'}
                    </button>
                  </div>

                  <div className="p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-gold/80">{item.category.name}</span>
                      {item.trackMenuStock && (
                        <span className={clsx(
                          'text-[10px] font-bold px-2 py-0.5 rounded-full',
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
                    <h3 className="text-sm font-bold text-ivory mt-0.5">{item.name}</h3>
                    {item.description && <p className="text-xs text-ivory/55 mt-1 line-clamp-2">{item.description}</p>}
                    <div className="flex items-center justify-between gap-2 mt-2">
                      <p className="text-base font-extrabold text-gold tabular-nums">{fmtARS(item.price)}</p>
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

                <div className="px-4 py-3 border-t border-ivory/10 flex items-center justify-between">
                  <button
                    onClick={() => openEditDish(item)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-ivory/75 hover:text-gold"
                  >
                    <Pencil className="w-3.5 h-3.5" /> Editar
                  </button>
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
        </div>
      )}

      {/* ═══ TAB 3: CÓDIGOS QR POR MESA / CARTA (#04 y #07) ═══ */}
      {tab === 'qr' && baseCartaUrl && (
        <div className="space-y-5">
          {/* Explicación y contexto claro */}
          <div className="rounded-2xl bg-gold/10 border border-gold/25 p-4 flex items-start gap-3">
            <Info className="w-5 h-5 text-gold flex-shrink-0 mt-0.5" />
            <div className="space-y-1 text-xs text-ivory/80 leading-relaxed">
              <p className="font-bold text-gold">
                {operatesWithTables ? '¿Cómo funcionan los Códigos QR de Mesas?' : 'Código QR de tu Carta Digital (Sin mesas)'}
              </p>
              {operatesWithTables ? (
                <p>
                  Cada código QR contiene un enlace único con el parámetro <code className="px-1.5 py-0.5 rounded bg-navy/70 text-gold">?mesa=N</code>.
                  Cuando un cliente escanea el QR desde el salón, el sistema autocompleta automáticamente su número de mesa al enviar el pedido.
                  Elegí la cantidad de mesas, imprimilos y colocalos en cada mesa del local.
                </p>
              ) : (
                <p>
                  Tu comercio tiene desactivada la modalidad <strong>En mesa</strong> (configurado solo para Retiro / Delivery).
                  Podés compartir o imprimir este QR general en mostrador, vidriera o folletos para que tus clientes hagan pedidos directamente desde su celular.
                </p>
              )}
            </div>
          </div>

          <div className="rounded-2xl bg-navy-light border border-ivory/10 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-ivory">Link de tu Carta Digital</h3>
              <p className="text-xs text-gold font-mono break-all">{baseCartaUrl}</p>
            </div>
            <div className="flex items-center gap-2 flex-shrink-0 flex-wrap">
              {operatesWithTables && (
                <>
                  <label className="text-xs text-ivory/60">Cantidad de mesas:</label>
                  <input
                    type="number" min={1} max={40} value={tableCount}
                    onChange={(e) => setTableCount(Math.max(1, Math.min(40, Number(e.target.value) || 1)))}
                    className="w-16 bg-white/5 border border-ivory/15 rounded-xl px-2.5 py-1.5 text-sm text-ivory text-center"
                  />
                </>
              )}
              <button
                onClick={() => { navigator.clipboard.writeText(baseCartaUrl); toast.success('Link copiado'); }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory"
              >
                <Copy className="w-3.5 h-3.5" /> Copiar
              </button>
              <button
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-gold text-navy text-xs font-bold"
              >
                <Printer className="w-3.5 h-3.5" /> {operatesWithTables ? 'Imprimir QRs' : 'Imprimir QR'}
              </button>
            </div>
          </div>

          {operatesWithTables ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
              {Array.from({ length: tableCount }, (_, idx) => idx + 1).map((mesa) => {
                const url = `${baseCartaUrl}?mesa=${mesa}`;
                const qrSrc = `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(url)}`;
                return (
                  <div key={mesa} className="rounded-2xl bg-navy-light border border-ivory/10 p-4 flex flex-col items-center text-center gap-2.5">
                    <span className="text-xs font-extrabold uppercase tracking-wider text-gold">Mesa {mesa}</span>
                    <div className="bg-white p-2.5 rounded-xl">
                      <img src={qrSrc} alt={`QR Mesa ${mesa}`} width={140} height={140} className="block" />
                    </div>
                    <p className="text-[11px] text-ivory/55">{tenant?.name}</p>
                    <p className="text-[10px] text-ivory/35 font-mono">?mesa={mesa}</p>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="rounded-2xl bg-navy-light border border-ivory/10 p-6 flex flex-col sm:flex-row items-center gap-6">
              <div className="bg-white p-3 rounded-2xl flex-shrink-0">
                <img
                  src={`https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(baseCartaUrl)}`}
                  alt="QR Carta Digital"
                  width={180}
                  height={180}
                  className="block"
                />
              </div>
              <div className="space-y-2 text-center sm:text-left">
                <h4 className="text-base font-bold text-ivory">QR General de Pedidos</h4>
                <p className="text-xs text-ivory/60 max-w-md leading-relaxed">
                  Al escanear este código, tus clientes accederán directamente a la carta con las modalidades de entrega activas de tu comercio.
                </p>
                <Link
                  href="/settings"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-gold hover:underline pt-1"
                >
                  <Settings className="w-3.5 h-3.5" /> Configurar modalidades de entrega o activar mesas
                </Link>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ═══ TAB 4: PERSONALIZAR CARTA PÚBLICA ═══ */}
      {/* ═══ MODAL CREAR / EDITAR PLATO ═══ */}
      {dishModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <form
            onSubmit={handleSaveDish}
            className="bg-navy-light border border-ivory/15 rounded-3xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-ivory">
                {dishModal === 'new' ? 'Nuevo plato en la Carta' : 'Editar plato'}
              </h3>
              <button type="button" onClick={() => setDishModal(null)} className="p-2 text-ivory/50 hover:text-ivory rounded-xl">
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Foto del plato */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-ivory/70">Foto del plato</label>
              <div className="flex items-center gap-3">
                <div className="w-20 h-20 rounded-2xl bg-navy-muted border border-ivory/15 overflow-hidden flex items-center justify-center flex-shrink-0">
                  {dishForm.imageUrl ? (
                    <img src={dishForm.imageUrl} alt="Preview" className="w-full h-full object-cover" />
                  ) : (
                    <UtensilsCrossed className="w-7 h-7 text-ivory/25" />
                  )}
                </div>
                <div className="flex-1 space-y-2">
                  <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory cursor-pointer">
                    <Upload className="w-3.5 h-3.5 text-gold" /> Subir foto desde celular/PC
                    <input type="file" accept="image/*" onChange={handlePhotoUpload} className="hidden" />
                  </label>
                  <input
                    value={dishForm.imageUrl.startsWith('data:') ? '' : dishForm.imageUrl}
                    onChange={(e) => setDishForm({ ...dishForm, imageUrl: e.target.value })}
                    placeholder="O pegá una URL de imagen (https://...)"
                    className="w-full bg-white/5 border border-ivory/15 rounded-xl px-3 py-1.5 text-xs text-ivory outline-none focus:border-gold"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label className="block text-xs font-semibold text-ivory/70 mb-1">Nombre del plato *</label>
                <input
                  required
                  value={dishForm.name}
                  onChange={(e) => setDishForm({ ...dishForm, name: e.target.value })}
                  placeholder="ej: Hamburguesa Doble Cheddar"
                  className="w-full bg-white/5 border border-ivory/15 rounded-xl px-3.5 py-2 text-sm text-ivory outline-none focus:border-gold"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-ivory/70 mb-1">Precio ($) *</label>
                <input
                  type="number" min="0" required
                  value={dishForm.price}
                  onChange={(e) => setDishForm({ ...dishForm, price: e.target.value })}
                  placeholder="9500"
                  className="w-full bg-white/5 border border-ivory/15 rounded-xl px-3 py-2 text-sm text-ivory outline-none focus:border-gold"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-ivory/70 mb-1">Descripción breve</label>
              <textarea
                rows={2}
                value={dishForm.description}
                onChange={(e) => setDishForm({ ...dishForm, description: e.target.value })}
                placeholder="ej: Medallón 180g, cheddar fundido, panceta crocante y papas fritas..."
                className="w-full bg-white/5 border border-ivory/15 rounded-xl px-3.5 py-2 text-sm text-ivory outline-none focus:border-gold resize-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-ivory/70 mb-1">Sección / Categoría</label>
                <CustomSelect
                  value={dishForm.categoryId}
                  onChange={(val) => setDishForm({ ...dishForm, categoryId: val })}
                  options={categories.map((c) => ({ value: c.id, label: c.name }))}
                  placeholder="Elegir sección..."
                  emptyText="Sin secciones aún — creá una al lado"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-ivory/70 mb-1">O crear nueva sección</label>
                <input
                  value={dishForm.newCategoryName}
                  onChange={(e) => setDishForm({ ...dishForm, newCategoryName: e.target.value })}
                  placeholder="ej: Hamburguesas"
                  className="w-full bg-white/5 border border-ivory/15 rounded-xl px-3 py-2 text-sm text-ivory outline-none focus:border-gold"
                />
              </div>
            </div>

            {/* Etiquetas + Destacado */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-ivory/70">Etiquetas</label>
              <div className="flex flex-wrap gap-2">
                {AVAILABLE_TAGS.map((tag) => {
                  const active = dishForm.menuTags.includes(tag);
                  return (
                    <button
                      type="button"
                      key={tag}
                      onClick={() =>
                        setDishForm((f) => ({
                          ...f,
                          menuTags: active ? f.menuTags.filter((t) => t !== tag) : [...f.menuTags, tag],
                        }))
                      }
                      className={clsx(
                        'px-3 py-1 rounded-full text-xs font-semibold border transition-colors',
                        active ? 'bg-gold text-navy border-gold' : 'bg-white/5 text-ivory/65 border-ivory/15',
                      )}
                    >
                      {tag}
                    </button>
                  );
                })}
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-ivory/80 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={dishForm.featured}
                  onChange={(e) => setDishForm({ ...dishForm, featured: e.target.checked })}
                  className="accent-gold"
                />
                Mostrar en el carrusel de <b>Recomendados</b> arriba de la Carta
              </label>
            </div>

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

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDishModal(null)}
                className="flex-1 py-2.5 rounded-xl bg-white/5 border border-ivory/10 text-sm text-ivory/70"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingDish}
                className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-gold hover:bg-gold-light text-navy font-bold text-sm disabled:opacity-50"
              >
                {savingDish && <Loader2 className="w-4 h-4 animate-spin" />}
                Guardar Plato
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
