'use client';

import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  ChefHat, RefreshCw, CheckCircle2, Bell, DollarSign, XCircle, Loader2,
  Maximize2, Minimize2, Clock, UtensilsCrossed, ShoppingCart, Printer, FileDown, AlertTriangle, X, Package,
  Search, Truck, Store, ExternalLink, MapPin, MessageCircle, Building2, Scale,
} from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { useRealtime } from '@/context/RealtimeContext';
import { getOrderMonitorIcon, getOrderMonitorLabel } from '@/components/ui/OrderMonitorIcon';
import { MODULE_ICONS } from '@/lib/module-icons';
import { ACTION_BTN } from '@/lib/color-system';
import { CustomSelect } from '@/components/ui/CustomSelect';
import TicketFolderHealthBanner from '@/components/settings/TicketFolderHealthBanner';

const RouteLogisticsModal = dynamic(() => import('@/components/routes/RouteLogisticsModal'), { ssr: false });
import {
  resolveTicketSettings,
  openBrowserPrintTicket,
  saveTicketPdfToFolder,
  deleteTicketPdfFromFolder,
  getLocalTicketTrack,
  type PrintableTicketData,
} from '@/lib/ticket-printer';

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
  customerPhone?: string | null;
  deliveryAddress?: string | null;
  deliveryFee?: string | number | null;
  deliveryZone?: string | null;
  routeId?: string | null;
  routeName?: string | null;
  weighingStatus?: string | null;
  deliveryNotes?: string | null;
  shippingCarrier?: string | null;
  shippingServiceName?: string | null;
  trackingNumber?: string | null;
  shippingExternalId?: string | null;
  shippingLabelUrl?: string | null;
  paymentMethod?: string | null;
  orderType: 'TABLE' | 'TAKEAWAY' | 'DELIVERY';
  status: 'PENDING' | 'PREPARING' | 'READY' | 'DELIVERED' | 'CANCELLED';
  items: MenuOrderItem[];
  total: string;
  notes: string | null;
  saleId: string | null;
  ticketPrintCount?: number;
  ticketPrintedAt?: string | null;
  ticketPdfSaved?: boolean;
  ticketPdfFileName?: string | null;
  cancelledByName?: string | null;
  cancelReason?: string | null;
  cancelledAt?: string | null;
  requiresSharedInventory?: boolean;
  sharedInventoryDetails?: Array<{
    productId: string;
    productName: string;
    missingQty: number;
    sourceTenantId: string;
    sourceTenantName: string;
    availableInSource: number;
  }> | null;
  createdAt: string;
}

const CANCEL_REASONS = ['Cliente canceló', 'Error de carga', 'Sin stock', 'Demora excesiva'];

const SHIPPING_CARRIERS: Array<{ id: string; label: string; trackUrl?: (code: string) => string }> = [
  { id: 'Correo Argentino', label: 'Correo Argentino', trackUrl: (c) => `https://www.correoargentino.com.ar/formularios/e-commerce?id=${encodeURIComponent(c)}` },
  { id: 'Andreani', label: 'Andreani', trackUrl: (c) => `https://www.andreani.com/#!/informacionEnvio/${encodeURIComponent(c)}` },
  { id: 'OCA', label: 'OCA', trackUrl: (c) => `https://www.oca.com.ar/Busquedas/Envios?numeroEnvio=${encodeURIComponent(c)}` },
  { id: 'Via Cargo', label: 'Vía Cargo', trackUrl: (c) => `https://www.viacargo.com.ar/tracking?guia=${encodeURIComponent(c)}` },
  { id: 'Moto / Cadetería', label: 'Moto / Cadetería propia' },
  { id: 'Otro', label: 'Otro transporte' },
];

function buildTrackingUrl(carrier: string | null | undefined, code: string | null | undefined): string | null {
  if (!carrier || !code?.trim()) return null;
  const found = SHIPPING_CARRIERS.find((c) => c.id === carrier);
  return found?.trackUrl ? found.trackUrl(code.trim()) : null;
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

interface QuickMenuItem {
  id: string;
  name: string;
  isAvailable: boolean;
  trackMenuStock: boolean;
  menuStock: number | null;
  menuLowStockThreshold: number | null;
  allowNegativeMenuStock: boolean;
  category?: { name: string };
}

export default function MonitorPedidosPage() {
  const { subscription, tenant, user } = useAuth();
  const isGastro = tenant?.businessProfile === 'GASTRONOMY';
  const MonitorIcon = getOrderMonitorIcon(tenant?.orderMonitorIcon);
  const monitorTitle = getOrderMonitorLabel(tenant?.orderMonitorIcon, tenant?.businessProfile);
  const posEnabled = Boolean(subscription?.hasPOS && !(tenant?.disabledModules ?? []).includes('hasPOS'));
  const [orders, setOrders] = useState<MenuOrder[]>([]);
  const [menuItems, setMenuItems] = useState<QuickMenuItem[]>([]);
  const [showStockBar, setShowStockBar] = useState(false);
  const [loading, setLoading] = useState(true);
  const [chargingId, setChargingId] = useState<string | null>(null);
  // Filtros para vista de administración de Pedidos de Tienda (Comercio / Servicios)
  const [storeStatusFilter, setStoreStatusFilter] = useState<'ACTIVE' | 'PENDING' | 'PREPARING' | 'READY' | 'DELIVERED' | 'CANCELLED' | 'ALL'>('ACTIVE');
  const [storeModeFilter, setStoreModeFilter] = useState<'ALL' | 'DELIVERY' | 'TAKEAWAY'>('ALL');
  const [storeSearch, setStoreSearch] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(
    () => typeof document !== 'undefined' && Boolean(document.fullscreenElement),
  );
  const [reprintConfirmOrder, setReprintConfirmOrder] = useState<MenuOrder | null>(null);
  const [cancelConfirmOrder, setCancelConfirmOrder] = useState<MenuOrder | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);
  // Modal seguimiento de envío (correo + código tracking) y despacho Zippin/Envíopack
  const [trackingOrder, setTrackingOrder] = useState<MenuOrder | null>(null);
  const [trackingCarrier, setTrackingCarrier] = useState('Correo Argentino');
  const [trackingCode, setTrackingCode] = useState('');
  const [savingTracking, setSavingTracking] = useState(false);
  const [shippingProvider, setShippingProvider] = useState<'NONE' | 'ZIPPIN' | 'ENVIOPACK'>('NONE');
  const [dispatchingId, setDispatchingId] = useState<string | null>(null);

  useEffect(() => {
    if (isGastro) return;
    api.get('/shipping/config')
      .then((res) => setShippingProvider(res.data?.provider || 'NONE'))
      .catch(() => {});
  }, [isGastro]);

  const handleAutoDispatch = async (order: MenuOrder) => {
    setDispatchingId(order.id);
    try {
      const { data } = await api.post(`/shipping/orders/${order.id}/create-shipment`, {});
      toast.success(`Envío generado en ${shippingProvider === 'ZIPPIN' ? 'Zippin' : 'Envíopack'}`);
      await loadOrders(true);
      if (data?.order?.shippingLabelUrl) {
        window.open(data.order.shippingLabelUrl, '_blank', 'noopener,noreferrer');
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'No se pudo generar el envío automático');
    } finally {
      setDispatchingId(null);
    }
  };

  const openTrackingModal = (order: MenuOrder) => {
    setTrackingOrder(order);
    setTrackingCarrier(order.shippingCarrier || 'Correo Argentino');
    setTrackingCode(order.trackingNumber || '');
  };

  const handleSaveTracking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trackingOrder) return;
    setSavingTracking(true);
    try {
      const { data } = await api.patch<{ whatsappNotification?: { attempted?: boolean; sent?: boolean; error?: string } }>(
        `/menu/orders/${trackingOrder.id}/shipping`,
        {
          shippingCarrier: trackingCarrier.trim() || null,
          trackingNumber: trackingCode.trim() || null,
        },
      );
      if (data?.whatsappNotification?.sent) {
        toast.success('Seguimiento guardado y enviado por WhatsApp al cliente');
      } else {
        toast.success('Datos de seguimiento guardados');
      }
      setTrackingOrder(null);
      await loadOrders(true);
    } catch {
      toast.error('No se pudo guardar el seguimiento');
    } finally {
      setSavingTracking(false);
    }
  };

  const kdsRef = useRef<HTMLDivElement>(null);

  const sortOrdersDesc = (list: MenuOrder[]) =>
    [...list].sort((a, b) => {
      const timeDiff = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      if (timeDiff !== 0) return timeDiff;
      return b.orderNumber - a.orderNumber;
    });

  const [datePreset, setDatePreset] = useState<'ALL' | 'TODAY' | '7D' | '30D' | 'CUSTOM'>('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [routeFilter, setRouteFilter] = useState('');
  const [availableRoutes, setAvailableRoutes] = useState<Array<{ id: string; name: string }>>([]);
  const [logisticsRoute, setLogisticsRoute] = useState<{ id: string; name: string } | null>(null);

  useEffect(() => {
    if (!subscription?.hasRoutes) return;
    api.get<Array<{ id: string; name: string }>>('/routes')
      .then(({ data }) => {
        if (Array.isArray(data)) {
          setAvailableRoutes(data.map((r) => ({ id: r.id, name: r.name })));
        }
      })
      .catch(() => {});
  }, [subscription?.hasRoutes]);

  const loadOrders = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const params = new URLSearchParams();
      if (routeFilter) params.set('routeId', routeFilter);
      const todayIso = new Date().toLocaleDateString('en-CA');
      if (datePreset === 'TODAY') {
        params.set('from', todayIso);
        params.set('to', todayIso);
      } else if (datePreset === '7D') {
        const d = new Date();
        d.setDate(d.getDate() - 6);
        params.set('from', d.toLocaleDateString('en-CA'));
        params.set('to', todayIso);
      } else if (datePreset === '30D') {
        const d = new Date();
        d.setDate(d.getDate() - 29);
        params.set('from', d.toLocaleDateString('en-CA'));
        params.set('to', todayIso);
      } else if (datePreset === 'CUSTOM') {
        if (dateFrom) params.set('from', dateFrom);
        if (dateTo) params.set('to', dateTo);
      }
      const qs = params.toString();
      const [ordRes, menuRes] = await Promise.all([
        api.get<MenuOrder[]>(`/menu/orders${qs ? `?${qs}` : ''}`),
        api.get<{ items: QuickMenuItem[] }>('/menu/items').catch(() => ({ data: { items: [] } })),
      ]);
      const rawOrders = Array.isArray(ordRes.data) ? ordRes.data : [];
      setOrders(sortOrdersDesc(rawOrders));
      setMenuItems(Array.isArray(menuRes.data?.items) ? menuRes.data.items : []);
    } catch {
      if (!silent) toast.error('Error al cargar los pedidos');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [datePreset, dateFrom, dateTo, routeFilter]);

  const toggleQuickAvailable = async (item: QuickMenuItem) => {
    const next = !item.isAvailable;
    try {
      await api.patch(`/menu/items/${item.id}`, { isAvailable: next });
      setMenuItems((prev) => prev.map((m) => (m.id === item.id ? { ...m, isAvailable: next } : m)));
      toast.success(next ? `"${item.name}" disponible` : `"${item.name}" marcado Agotado hoy`);
    } catch {
      toast.error('No se pudo actualizar disponibilidad');
    }
  };

  useEffect(() => {
    loadOrders();
    const interval = setInterval(() => loadOrders(true), 10000);
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    onFs();
    document.addEventListener('fullscreenchange', onFs);
    return () => {
      clearInterval(interval);
      document.removeEventListener('fullscreenchange', onFs);
    };
  }, [loadOrders]);

  useRealtime(['kds:updated', 'table:updated', 'menu:updated'], () => {
    loadOrders(true);
  });

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      /* ignore */
    }
  };

  const updateStatus = async (id: string, status: MenuOrder['status']) => {
    try {
      await api.patch(`/menu/orders/${id}/status`, { status });
      await loadOrders(true);
    } catch {
      toast.error('No se pudo actualizar el estado del pedido');
    }
  };

  const getOrderPrintCount = (order: MenuOrder): number => {
    const local = getLocalTicketTrack(order.id);
    return Math.max(order.ticketPrintCount ?? 0, local.printCount);
  };

  const isOrderPdfSaved = (order: MenuOrder): boolean => {
    if (order.ticketPdfSaved) return true;
    return getLocalTicketTrack(order.id).pdfSaved;
  };

  const buildOrderTicket = (
    order: MenuOrder,
    opts?: {
      paidLabel?: string;
      isReprint?: boolean;
      isCancelled?: boolean;
      cancelledByName?: string | null;
      cancelReason?: string | null;
    },
  ): PrintableTicketData => ({
    trackingKey: order.id,
    storeName: tenant?.name ?? 'Comprobante de Pedido',
    storeAddress: tenant?.address ?? null,
    storePhone: tenant?.phone ?? null,
    ticketNumber: `PED-${String(order.orderNumber).padStart(3, '0')}`,
    orderNumber: order.orderNumber,
    customerName: order.customerName ?? (order.tableNumber ? `Mesa ${order.tableNumber}` : null),
    dateLabel: new Date(order.createdAt).toLocaleString('es-AR'),
    createdAt: order.createdAt,
    paymentMethodLabel: opts?.paidLabel ?? (order.saleId ? 'Pagado en POS' : 'Pago pendiente'),
    items: order.items.map((it) => ({
      name: it.name,
      qty: it.quantity,
      unitPrice: Number(it.unitPrice),
      subtotal: Number(it.subtotal),
    })),
    total: Number(order.total),
    isReprint: opts?.isReprint,
    isCancelled: opts?.isCancelled ?? order.status === 'CANCELLED',
    cancelledByName: opts?.cancelledByName ?? order.cancelledByName ?? null,
    cancelReason: opts?.cancelReason ?? order.cancelReason ?? null,
    cancelledAtLabel:
      (opts?.isCancelled ?? order.status === 'CANCELLED')
        ? (order.cancelledAt ? new Date(order.cancelledAt).toLocaleString('es-AR') : new Date().toLocaleString('es-AR'))
        : null,
  });

  const executePrintOrder = async (order: MenuOrder, isReprint: boolean) => {
    const cfg = resolveTicketSettings(tenant);
    const ok = openBrowserPrintTicket(buildOrderTicket(order, { isReprint }), cfg);
    if (!ok) {
      toast.error('Habilitá las ventanas emergentes para imprimir el ticket');
      return;
    }
    setOrders((prev) =>
      prev.map((o) => (o.id === order.id ? { ...o, ticketPrintCount: (o.ticketPrintCount ?? 0) + 1 } : o)),
    );
    api.patch(`/menu/orders/${order.id}/ticket-meta`, { printed: true }).catch(() => {});
  };

  const handlePrintOrderClick = (order: MenuOrder) => {
    const count = getOrderPrintCount(order);
    if (count > 0) {
      setReprintConfirmOrder(order);
      return;
    }
    executePrintOrder(order, false);
  };

  const handleSaveOrderPdf = async (order: MenuOrder) => {
    if (isOrderPdfSaved(order)) return;
    const cfg = resolveTicketSettings(tenant);
    const res = await saveTicketPdfToFolder(buildOrderTicket(order), cfg);
    if (res.ok) {
      setOrders((prev) =>
        prev.map((o) =>
          o.id === order.id
            ? { ...o, ticketPdfSaved: true, ticketPdfFileName: res.relativePath }
            : o,
        ),
      );
      api
        .patch(`/menu/orders/${order.id}/ticket-meta`, { pdfSaved: true, pdfFileName: res.relativePath })
        .catch(() => {});
      if (res.skippedDuplicate) {
        toast.info('El PDF de este pedido ya estaba guardado en la carpeta');
      } else {
        toast.success(
          res.mode === 'folder'
            ? `PDF guardado en /${cfg.folderName}/${res.relativePath}`
            : `PDF descargado: ${res.fileName}`,
        );
      }
    } else {
      toast.error(res.error ?? 'Error al guardar el PDF del pedido');
    }
  };

  const handleConfirmCancelOrder = async () => {
    if (!cancelConfirmOrder) return;
    const order = cancelConfirmOrder;
    const reason = cancelReason.trim() || null;
    setCancelling(true);
    try {
      await api.patch(`/menu/orders/${order.id}/status`, {
        status: 'CANCELLED',
        cancelReason: reason,
      });

      const cfg = resolveTicketSettings(tenant);
      // 1. Eliminar PDF original si existía en la carpeta
      await deleteTicketPdfFromFolder({
        pdfFileName: order.ticketPdfFileName ?? getLocalTicketTrack(order.id).pdfFileName,
        orderNumber: order.orderNumber,
        ticketNumber: `PED-${String(order.orderNumber).padStart(3, '0')}`,
        createdAt: order.createdAt,
      });

      // 2. Construir ticket de CANCELADO conservando el resumen y quién lo hizo
      const cancelledTicket = buildOrderTicket(order, {
        isCancelled: true,
        cancelledByName: user?.name ?? 'Operador',
        cancelReason: reason,
      });

      // 3. Guardar automáticamente en silencio el nuevo PDF cancelado (cancelado-pedido-XXX.pdf) sin abrir cuadro de impresión
      const pdfRes = await saveTicketPdfToFolder(cancelledTicket, cfg, { allowDuplicate: true }).catch(() => null);

      if (pdfRes?.ok && pdfRes.mode === 'folder') {
        toast.success(`Pedido #${order.orderNumber} cancelado · PDF guardado en /${cfg.folderName}/${pdfRes.relativePath}`);
      } else if (pdfRes?.ok) {
        toast.success(`Pedido #${order.orderNumber} cancelado · PDF descargado (${pdfRes.fileName})`);
      } else {
        toast.success(`Pedido #${order.orderNumber} cancelado`);
      }
      setCancelConfirmOrder(null);
      setCancelReason('');
      await loadOrders(true);
    } catch {
      toast.error('No se pudo cancelar el pedido');
    } finally {
      setCancelling(false);
    }
  };

  const convertToSale = async (order: MenuOrder, paymentMethod: 'CASH' | 'CARD' | 'TRANSFER') => {
    setChargingId(order.id);
    try {
      await api.post(`/menu/orders/${order.id}/convert-sale`, { paymentMethod });
      toast.success(`Pedido #${order.orderNumber} cobrado y registrado en ventas`);
      const cfg = resolveTicketSettings(tenant);
      if (cfg.autoSavePdf && !isOrderPdfSaved(order)) {
        const payLabel = paymentMethod === 'CASH' ? 'Efectivo' : paymentMethod === 'CARD' ? 'Tarjeta' : 'Transferencia';
        saveTicketPdfToFolder(buildOrderTicket(order, { paidLabel: payLabel }), cfg)
          .then((res) => {
            if (res.ok) {
              api
                .patch(`/menu/orders/${order.id}/ticket-meta`, { pdfSaved: true, pdfFileName: res.relativePath })
                .catch(() => {});
            }
          })
          .catch(() => {});
      }
      await loadOrders(true);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'Error al cobrar el pedido';
      toast.error(msg);
    } finally {
      setChargingId(null);
    }
  };

  const pendingOrders = orders.filter((o) => o.status === 'PENDING');
  const preparingOrders = orders.filter((o) => o.status === 'PREPARING');
  const readyOrders = orders.filter((o) => o.status === 'READY');
  const deliveredOrders = orders.filter((o) => o.status === 'DELIVERED');
  const cancelledOrders = orders.filter((o) => o.status === 'CANCELLED');
  const activeStoreOrdersCount = pendingOrders.length + preparingOrders.length + readyOrders.length;

  const filteredStoreOrders = useMemo(() => {
    const q = storeSearch.trim().toLowerCase();
    return orders.filter((o) => {
      if (storeStatusFilter === 'ACTIVE') {
        if (o.status !== 'PENDING' && o.status !== 'PREPARING' && o.status !== 'READY') return false;
      } else if (storeStatusFilter !== 'ALL' && o.status !== storeStatusFilter) {
        return false;
      }
      if (storeModeFilter === 'DELIVERY' && o.orderType !== 'DELIVERY') return false;
      if (storeModeFilter === 'TAKEAWAY' && o.orderType === 'DELIVERY') return false;
      if (q) {
        const hay = [
          `#${o.orderNumber}`,
          String(o.orderNumber),
          o.customerName ?? '',
          o.customerPhone ?? '',
          o.deliveryAddress ?? '',
          o.deliveryZone ?? '',
          ...o.items.map((i) => i.name),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [orders, storeStatusFilter, storeModeFilter, storeSearch]);

  const STORE_STATUS_BADGE: Record<MenuOrder['status'], { label: string; cls: string }> = {
    PENDING:   { label: 'Nuevo',              cls: 'bg-amber-500/15 text-amber-300 border-amber-500/35' },
    PREPARING: { label: 'Armando',            cls: 'bg-blue-500/15 text-blue-300 border-blue-500/35' },
    READY:     { label: 'Listo / En camino',  cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35' },
    DELIVERED: { label: 'Entregado',          cls: 'bg-white/10 text-ivory/75 border-ivory/20' },
    CANCELLED: { label: 'Cancelado',          cls: 'bg-red-500/15 text-red-300 border-red-500/30' },
  };

  const renderOrderCard = (order: MenuOrder) => (
    <div
      key={order.id}
      className="rounded-2xl bg-navy-light border border-ivory/15 p-4 space-y-3 shadow-lg"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-extrabold text-gold">#{order.orderNumber}</span>
            {order.orderType === 'TABLE' && order.tableNumber ? (
              <span className="px-2 py-0.5 rounded-lg bg-gold/15 border border-gold/30 text-[11px] font-bold text-gold">
                MESA {order.tableNumber}
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded-lg bg-sky-500/15 border border-sky-500/30 text-[11px] font-bold text-sky-400">
                {order.orderType === 'DELIVERY' ? 'DELIVERY' : 'RETIRO'}
              </span>
            )}
            {order.saleId ? (
              <span className="px-2 py-0.5 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-[11px] font-bold text-emerald-300">
                ✓ Pagado en POS
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded-lg bg-amber-500/15 border border-amber-500/35 text-[11px] font-bold text-amber-300">
                Pago pendiente
              </span>
            )}
            {order.paymentMethod === 'MERCADOPAGO' && (
              <span className="px-2 py-0.5 rounded-lg bg-sky-500/15 border border-sky-500/35 text-[11px] font-bold text-sky-300">
                QR Mercado Pago
              </span>
            )}
          </div>
          {order.customerName && (
            <p className="text-xs text-ivory/70 mt-1">{order.customerName}</p>
          )}
          {order.customerPhone && (
            <a
              href={`https://wa.me/${order.customerPhone.replace(/\D/g, '')}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-block text-[11px] text-emerald-400 hover:underline mt-0.5"
            >
              WhatsApp: {order.customerPhone}
            </a>
          )}
          {order.deliveryAddress && (
            <div className="mt-1 space-y-0.5">
              <div className="flex items-center gap-2 flex-wrap">
                <p className="text-[11px] text-sky-300 font-medium">
                  {order.deliveryAddress}{order.deliveryZone ? ` (${order.deliveryZone})` : ''}
                </p>
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([order.deliveryAddress, order.deliveryZone].filter(Boolean).join(', '))}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[10px] font-bold text-gold hover:underline"
                >
                  Ver en Maps →
                </a>
              </div>
              {order.deliveryNotes && (
                <p className="text-[11px] text-ivory/60">Ref: {order.deliveryNotes}</p>
              )}
            </div>
          )}
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] text-ivory/45 flex-shrink-0">
          <Clock className="w-3 h-3" /> {minsAgo(order.createdAt)}
        </span>
      </div>

      <div className="space-y-1.5 border-y border-ivory/10 py-2.5">
        {order.items.map((item, idx) => (
          <div key={idx} className={order.status === 'READY' ? 'text-xs' : 'text-[13px]'}>
            <div className="flex justify-between items-baseline gap-2">
              <span className="text-ivory font-semibold leading-snug">
                <span className="text-gold font-extrabold mr-1.5 tabular-nums">{item.quantity}×</span>
                {item.name}
              </span>
              {order.status === 'READY' && (
                <span className="text-ivory/60 tabular-nums shrink-0">{fmtARS(item.subtotal)}</span>
              )}
            </div>
            {item.notes && (
              <p className="text-[11px] text-amber-300 mt-0.5 pl-5 font-medium">“{item.notes}”</p>
            )}
          </div>
        ))}
        {order.status === 'READY' && Number(order.deliveryFee || 0) > 0 && (
          <div className="flex justify-between gap-2 text-xs pt-1 border-t border-ivory/5 text-sky-300">
            <span>Envío a domicilio{order.deliveryZone ? ` (${order.deliveryZone})` : ''}</span>
            <span className="tabular-nums font-semibold">{fmtARS(order.deliveryFee!)}</span>
          </div>
        )}
      </div>

      {order.requiresSharedInventory && (
        <div className="rounded-xl bg-sky-500/15 border border-sky-400/40 px-2.5 py-2 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-sky-200">
              <Building2 className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              Requiere inventario compartido
            </span>
            <Link
              href="/franquicias"
              className="text-[10px] font-bold text-gold hover:underline shrink-0"
            >
              Mover stock →
            </Link>
          </div>
          {Array.isArray(order.sharedInventoryDetails) && order.sharedInventoryDetails.length > 0 && (
            <ul className="space-y-0.5 text-[11px] text-sky-100/85">
              {order.sharedInventoryDetails.map((d, i) => (
                <li key={`${d.productId}-${i}`}>
                  • Traer <strong className="tabular-nums">{d.missingQty} u.</strong> de <strong>{d.productName}</strong> desde <strong className="text-sky-200">{d.sourceTenantName}</strong>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {order.notes && (
        <p className="text-[11px] text-amber-300/90 bg-amber-500/10 border border-amber-500/20 rounded-xl px-2.5 py-1.5">
          Nota: {order.notes}
        </p>
      )}

      {/* Imprimir, PDF y Total solo en Listos para entregar (no molestan la lectura en cocina) */}
      {order.status === 'READY' && (
        <div className="flex items-center justify-between pt-0.5 gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handlePrintOrderClick(order)}
              title={
                getOrderPrintCount(order) > 0
                  ? `Ya impreso ${getOrderPrintCount(order)} vez/veces · Clic para reimprimir`
                  : 'Imprimir ticket de este pedido en la impresora conectada'
              }
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-gold/15 border border-ivory/15 hover:border-gold/35 text-[11px] font-semibold text-ivory/75 hover:text-gold transition-colors"
            >
              <Printer className="w-3 h-3" /> Imprimir
            </button>
            {!isOrderPdfSaved(order) && (
              <button
                type="button"
                onClick={() => handleSaveOrderPdf(order)}
                title="Guardar ticket en PDF"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-[11px] font-semibold text-ivory/70 hover:text-ivory transition-colors"
              >
                <FileDown className="w-3 h-3 text-gold" /> PDF
              </button>
            )}
          </div>
          <div className="text-right">
            <span className="text-[11px] text-ivory/45 mr-1.5">Total</span>
            <span className="text-sm font-extrabold text-gold tabular-nums">{fmtARS(order.total)}</span>
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-1.5 pt-1">
        {order.status === 'PENDING' && (
          <button
            onClick={() => updateStatus(order.id, 'PREPARING')}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-blue-500/15 hover:bg-blue-500/25 border border-blue-500/30 text-blue-300 text-xs font-bold transition-colors"
          >
            <ChefHat className="w-3.5 h-3.5" /> Preparar
          </button>
        )}
        {order.status === 'PREPARING' && (
          <button
            onClick={() => updateStatus(order.id, 'READY')}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-xs font-bold transition-colors"
          >
            <CheckCircle2 className="w-3.5 h-3.5" /> Marcar Listo
          </button>
        )}
        {order.status === 'READY' && (
          <>
            {posEnabled && !order.saleId ? (
              <button
                disabled={chargingId === order.id}
                onClick={() => convertToSale(order, 'CASH')}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-bold transition-colors disabled:opacity-50"
              >
                {chargingId === order.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <DollarSign className="w-3.5 h-3.5" />}
                Cobrar y Entregar
              </button>
            ) : (
              <button
                onClick={() => updateStatus(order.id, 'DELIVERED')}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-bold transition-colors"
              >
                <CheckCircle2 className="w-3.5 h-3.5" /> Entregado
              </button>
            )}
          </>
        )}
        <button
          onClick={() => {
            setCancelReason('');
            setCancelConfirmOrder(order);
          }}
          className="p-2 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 text-red-400 transition-colors"
          title="Cancelar pedido"
        >
          <XCircle className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );

  return (
    <div
      ref={kdsRef}
      className={
        isFullscreen
          ? 'fixed inset-0 z-50 bg-navy overflow-y-auto p-5 sm:p-8 space-y-5'
          : 'space-y-5 bg-navy min-h-full'
      }
    >
      <TicketFolderHealthBanner />
      {!isGastro ? (
        /* ════════════════════════════════════════════════════════════════════
           VISTA DEDICADA: ADMINISTRACIÓN DE PEDIDOS DE TIENDA (COMERCIO / SERVICIOS)
           ════════════════════════════════════════════════════════════════════ */
        <div className="space-y-4">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold text-ivory flex items-center gap-2">
                <Package className="w-5 h-5 text-gold" />
                Pedidos de Tienda
              </h2>
              <p className="text-xs text-ivory/55 mt-0.5">
                Administrá pedidos online, envíos a domicilio y retiros en local desde un solo lugar.
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {availableRoutes.length > 0 && (
                availableRoutes.length === 1 || routeFilter ? (
                  <button
                    type="button"
                    onClick={() => {
                      const target = availableRoutes.find((r) => r.id === routeFilter) ?? availableRoutes[0];
                      if (target) setLogisticsRoute(target);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-xs font-bold text-amber-300 transition-colors"
                  >
                    <Scale className="w-3.5 h-3.5" /> Hoja de Carga (Depósito)
                  </button>
                ) : (
                  <div className="w-48">
                    <CustomSelect
                      value=""
                      placeholder="Hoja de Carga..."
                      onChange={(rid) => {
                        const target = availableRoutes.find((r) => r.id === rid);
                        if (target) setLogisticsRoute(target);
                      }}
                      options={availableRoutes.map((r) => ({ value: r.id, label: `Carga: ${r.name}` }))}
                      buttonClassName="!py-2 !px-3 !text-xs !font-bold !rounded-xl !border-amber-500/40 !bg-amber-500/15 !text-amber-300"
                    />
                  </div>
                )
              )}
              {tenant?.slug && (
                <a
                  href={`/tienda/${tenant.slug}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-gold/15 hover:bg-gold/25 border border-gold/35 text-xs font-bold text-gold transition-colors"
                >
                  Abrir Tienda <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
              <Link
                href="/ecommerce"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory transition-colors"
              >
                <Truck className="w-3.5 h-3.5 text-gold" /> Envíos
              </Link>
              {posEnabled && (() => {
                const PosIcon = MODULE_ICONS.hasPOS;
                return (
                  <Link
                    href="/pos"
                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-all ${ACTION_BTN.pos}`}
                  >
                    <PosIcon className="w-3.5 h-3.5" /> Ir al POS
                  </Link>
                );
              })()}
              <button
                type="button"
                onClick={() => loadOrders()}
                className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory/70 hover:text-gold transition-colors"
                title="Actualizar pedidos"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Barra unificada: Tabs de estado + Buscador + Filtro Envío/Retiro */}
          <div className="rounded-2xl bg-navy-light border border-ivory/10 p-3 space-y-2.5">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {(
                [
                  { id: 'ACTIVE',    label: 'Activos',           count: activeStoreOrdersCount },
                  { id: 'PENDING',   label: 'Nuevos',            count: pendingOrders.length },
                  { id: 'PREPARING', label: 'Armando',           count: preparingOrders.length },
                  { id: 'READY',     label: 'Listos / En camino', count: readyOrders.length },
                  { id: 'DELIVERED', label: 'Entregados',        count: deliveredOrders.length },
                  { id: 'CANCELLED', label: 'Cancelados',        count: cancelledOrders.length },
                  { id: 'ALL',       label: 'Todos',             count: orders.length },
                ] as const
              ).map((tab) => {
                const active = storeStatusFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setStoreStatusFilter(tab.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap border transition-colors ${
                      active
                        ? 'bg-gold text-navy border-gold'
                        : 'bg-white/[0.03] border-ivory/10 text-ivory/70 hover:text-ivory hover:border-ivory/25'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded-md text-[10px] font-extrabold tabular-nums ${
                        active ? 'bg-navy/20 text-navy' : 'bg-white/10 text-ivory/75'
                      }`}
                    >
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-ivory/40 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={storeSearch}
                  onChange={(e) => setStoreSearch(e.target.value)}
                  placeholder="Buscar por #pedido, cliente, WhatsApp, dirección o producto..."
                  className="w-full pl-8 pr-3 py-2 bg-navy border border-ivory/15 focus:border-gold/50 rounded-xl text-xs text-ivory placeholder:text-ivory/35 outline-none"
                />
              </div>
              <div className="inline-flex items-center gap-1 bg-navy border border-ivory/15 rounded-xl p-1 flex-shrink-0">
                {(
                  [
                    { id: 'ALL',      label: 'Todos' },
                    { id: 'DELIVERY', label: 'Envío' },
                    { id: 'TAKEAWAY', label: 'Retiro' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setStoreModeFilter(m.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                      storeModeFilter === m.id
                        ? 'bg-gold text-navy'
                        : 'text-ivory/60 hover:text-ivory'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Filtros temporales + Filtro por Zona / Ruta */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <div className="inline-flex items-center gap-1 bg-navy border border-ivory/15 rounded-xl p-1">
                {([
                  { id: 'ALL' as const, label: 'Todo' },
                  { id: 'TODAY' as const, label: 'Hoy' },
                  { id: '7D' as const, label: '7 días' },
                  { id: '30D' as const, label: '30 días' },
                  { id: 'CUSTOM' as const, label: 'Rango' },
                ]).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setDatePreset(p.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                      datePreset === p.id ? 'bg-gold text-navy' : 'text-ivory/60 hover:text-ivory'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              {datePreset === 'CUSTOM' && (
                <div className="flex items-center gap-1.5">
                  <input
                    type="date"
                    value={dateFrom}
                    onChange={(e) => setDateFrom(e.target.value)}
                    className="bg-navy border border-ivory/15 rounded-xl px-2.5 py-1.5 text-xs text-ivory outline-none"
                  />
                  <span className="text-xs text-ivory/40">a</span>
                  <input
                    type="date"
                    value={dateTo}
                    onChange={(e) => setDateTo(e.target.value)}
                    className="bg-navy border border-ivory/15 rounded-xl px-2.5 py-1.5 text-xs text-ivory outline-none"
                  />
                </div>
              )}
              {subscription?.hasRoutes && availableRoutes.length > 0 && (
                <div className="min-w-[190px]">
                  <CustomSelect
                    value={routeFilter}
                    onChange={setRouteFilter}
                    options={[
                      { value: '', label: 'Todas las rutas / zonas' },
                      ...availableRoutes.map((r) => ({ value: r.id, label: r.name })),
                    ]}
                    buttonClassName="!py-1.5 !px-3 !text-xs !rounded-xl !border-ivory/15"
                  />
                </div>
              )}
            </div>
          </div>

          {/* Listado limpio de pedidos */}
          {loading ? (
            <div className="flex justify-center py-16">
              <Loader2 className="w-6 h-6 animate-spin text-gold" />
            </div>
          ) : filteredStoreOrders.length === 0 ? (
            <div className="rounded-2xl bg-navy-light border border-ivory/10 py-14 px-6 text-center space-y-2.5">
              <div className="w-12 h-12 rounded-2xl bg-white/5 border border-ivory/10 flex items-center justify-center mx-auto text-ivory/35">
                <Package className="w-6 h-6" />
              </div>
              <p className="text-sm font-bold text-ivory/80">
                {storeSearch.trim()
                  ? 'No encontramos pedidos con ese filtro'
                  : storeStatusFilter === 'ACTIVE'
                    ? 'No hay pedidos activos en este momento'
                    : 'No hay pedidos en esta categoría'}
              </p>
              <p className="text-xs text-ivory/45 max-w-md mx-auto">
                Cuando un cliente compre desde tu Tienda Online o cargues un pedido, aparecerá acá en tiempo real para armarlo, despacharlo y cobrarlo.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredStoreOrders.map((order) => {
                const stMeta = STORE_STATUS_BADGE[order.status] ?? STORE_STATUS_BADGE.PENDING;
                const isDelivery = order.orderType === 'DELIVERY';
                return (
                  <div
                    key={order.id}
                    className="rounded-2xl bg-navy-light border border-ivory/12 hover:border-gold/35 p-4 transition-colors"
                  >
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                      {/* Izquierda: Identidad + Cliente + Entrega + Ítems */}
                      <div className="flex-1 min-w-0 space-y-2.5">
                        {/* Fila de badges */}
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-extrabold text-gold tabular-nums">
                            #{order.orderNumber}
                          </span>
                          <span className={`px-2 py-0.5 rounded-lg border text-[11px] font-bold ${stMeta.cls}`}>
                            {stMeta.label}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[11px] font-bold ${
                              isDelivery
                                ? 'bg-sky-500/15 border-sky-500/30 text-sky-300'
                                : 'bg-white/5 border-ivory/15 text-ivory/75'
                            }`}
                          >
                            {isDelivery ? <Truck className="w-3 h-3" /> : <Store className="w-3 h-3" />}
                            {isDelivery ? 'Envío a domicilio' : 'Retiro en local'}
                          </span>
                          {order.saleId ? (
                            <span className="px-2 py-0.5 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-[11px] font-bold text-emerald-300">
                              ✓ Cobrado
                            </span>
                          ) : order.paymentMethod === 'MERCADOPAGO' ? (
                            <span className="px-2 py-0.5 rounded-lg bg-sky-500/15 border border-sky-500/35 text-[11px] font-bold text-sky-300">
                              QR Mercado Pago
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-lg bg-amber-500/15 border border-amber-500/30 text-[11px] font-bold text-amber-300">
                              Pago pendiente
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1 text-[11px] text-ivory/45 ml-auto lg:ml-0">
                            <Clock className="w-3 h-3" /> {minsAgo(order.createdAt)}
                          </span>
                        </div>

                        {/* Cliente y dirección */}
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                          {order.customerName && (
                            <span className="font-semibold text-ivory">{order.customerName}</span>
                          )}
                          {order.customerPhone && (
                            <a
                              href={`https://wa.me/${order.customerPhone.replace(/\D/g, '')}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-emerald-400 hover:underline font-medium"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              {order.customerPhone}
                            </a>
                          )}
                          {order.deliveryAddress && (
                            <span className="inline-flex items-center gap-1.5 text-sky-300">
                              <MapPin className="w-3.5 h-3.5 flex-shrink-0" />
                              <span>
                                {order.deliveryAddress}
                                {order.deliveryZone ? ` (${order.deliveryZone})` : ''}
                              </span>
                              <a
                                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([order.deliveryAddress, order.deliveryZone].filter(Boolean).join(', '))}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[11px] font-bold text-gold hover:underline"
                              >
                                Ver en Maps →
                              </a>
                            </span>
                          )}
                        </div>

                        {order.deliveryNotes && (
                          <p className="text-[11px] text-ivory/55">Referencia envío: {order.deliveryNotes}</p>
                        )}

                        {/* Seguimiento de envío si fue cargado */}
                        {(order.shippingCarrier || order.trackingNumber) && (
                          <div className="flex flex-wrap items-center gap-2 text-[11px] bg-sky-500/10 border border-sky-500/25 rounded-xl px-2.5 py-1.5 w-fit">
                            <Truck className="w-3.5 h-3.5 text-sky-400" />
                            <span className="font-bold text-sky-300">
                              {order.shippingCarrier || 'Envío'}
                              {order.shippingServiceName ? ` (${order.shippingServiceName})` : ''}
                            </span>
                            {order.trackingNumber && (
                              <span className="font-mono text-ivory/90">{order.trackingNumber}</span>
                            )}
                            {order.shippingLabelUrl && (
                              <a
                                href={order.shippingLabelUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-gold font-bold hover:underline"
                              >
                                <FileDown className="w-3 h-3" /> Etiqueta PDF
                              </a>
                            )}
                            {buildTrackingUrl(order.shippingCarrier, order.trackingNumber) && (
                              <a
                                href={buildTrackingUrl(order.shippingCarrier, order.trackingNumber)!}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-gold font-bold hover:underline"
                              >
                                Rastrear →
                              </a>
                            )}
                            {order.customerPhone && (
                              <a
                                href={`https://wa.me/${order.customerPhone.replace(/\D/g, '')}?text=${encodeURIComponent(
                                  `Hola ${order.customerName || ''}! Tu pedido #${order.orderNumber} de ${tenant?.name || 'nuestra tienda'} ya fue despachado por ${order.shippingCarrier || 'correo'}.${order.trackingNumber ? ` Código de seguimiento: ${order.trackingNumber}.` : ''}${buildTrackingUrl(order.shippingCarrier, order.trackingNumber) ? ` Podés seguirlo acá: ${buildTrackingUrl(order.shippingCarrier, order.trackingNumber)}` : ''}`,
                                )}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-emerald-400 font-bold hover:underline"
                              >
                                <MessageCircle className="w-3 h-3" /> Enviar por WhatsApp
                              </a>
                            )}
                          </div>
                        )}

                        {/* Productos del pedido */}
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {order.items.map((item, idx) => (
                            <span
                              key={idx}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-navy/80 border border-ivory/10 text-xs text-ivory/90"
                            >
                              <strong className="text-gold">{item.quantity}×</strong>
                              <span>{item.name}</span>
                              <span className="text-ivory/45 tabular-nums">{fmtARS(item.subtotal)}</span>
                            </span>
                          ))}
                          {Number(order.deliveryFee || 0) > 0 && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500/10 border border-sky-500/25 text-xs text-sky-300">
                              Envío: <strong className="tabular-nums">{fmtARS(order.deliveryFee!)}</strong>
                            </span>
                          )}
                        </div>

                        {order.requiresSharedInventory && (
        <div className="rounded-xl bg-sky-500/15 border border-sky-400/40 px-2.5 py-2 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-sky-200">
              <Building2 className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              Requiere inventario compartido
            </span>
            <Link
              href="/franquicias"
              className="text-[10px] font-bold text-gold hover:underline shrink-0"
            >
              Mover stock →
            </Link>
          </div>
          {Array.isArray(order.sharedInventoryDetails) && order.sharedInventoryDetails.length > 0 && (
            <ul className="space-y-0.5 text-[11px] text-sky-100/85">
              {order.sharedInventoryDetails.map((d, i) => (
                <li key={`${d.productId}-${i}`}>
                  • Traer <strong className="tabular-nums">{d.missingQty} u.</strong> de <strong>{d.productName}</strong> desde <strong className="text-sky-200">{d.sourceTenantName}</strong>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {order.notes && (
                          <p className="text-[11px] text-amber-300/90 bg-amber-500/10 border border-amber-500/20 rounded-xl px-2.5 py-1.5 inline-block">
                            Nota: {order.notes}
                          </p>
                        )}
                      </div>

                      {/* Derecha: Total + Acciones rápidas */}
                      <div className="flex flex-row lg:flex-col items-center lg:items-end justify-between gap-2.5 pt-2.5 lg:pt-0 border-t lg:border-t-0 border-ivory/10 lg:min-w-[210px] flex-shrink-0">
                        <div className="text-left lg:text-right">
                          <p className="text-[10px] uppercase tracking-wider text-ivory/45 font-semibold">Total</p>
                          <p className="text-lg font-extrabold text-gold tabular-nums leading-tight">
                            {fmtARS(order.total)}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 flex-wrap justify-end">
                          {order.status === 'PENDING' && (
                            <button
                              type="button"
                              onClick={() => updateStatus(order.id, 'PREPARING')}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-500/15 hover:bg-blue-500/25 border border-blue-500/30 text-blue-300 text-xs font-bold transition-colors"
                            >
                              <Package className="w-3.5 h-3.5" /> Armar
                            </button>
                          )}
                          {order.status === 'PREPARING' && (
                            <button
                              type="button"
                              onClick={() => updateStatus(order.id, 'READY')}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-xs font-bold transition-colors"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" /> {isDelivery ? 'Despachar' : 'Listo'}
                            </button>
                          )}
                          {order.status === 'READY' && (
                            posEnabled && !order.saleId ? (
                              <button
                                type="button"
                                disabled={chargingId === order.id}
                                onClick={() => convertToSale(order, 'CASH')}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-bold transition-colors disabled:opacity-50"
                              >
                                {chargingId === order.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <DollarSign className="w-3.5 h-3.5" />}
                                Cobrar y Entregar
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => updateStatus(order.id, 'DELIVERED')}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-bold transition-colors"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" /> Entregado
                              </button>
                            )
                          )}

                          {isDelivery && order.status !== 'CANCELLED' && shippingProvider !== 'NONE' && !order.shippingExternalId && (
                            <button
                              type="button"
                              disabled={dispatchingId === order.id}
                              onClick={() => handleAutoDispatch(order)}
                              title={`Crear envío y etiqueta PDF en ${shippingProvider === 'ZIPPIN' ? 'Zippin' : 'Envíopack'}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-gold/15 hover:bg-gold/25 border border-gold/35 text-gold text-[11px] font-bold transition-colors disabled:opacity-50"
                            >
                              {dispatchingId === order.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Truck className="w-3.5 h-3.5" />}
                              Despachar {shippingProvider === 'ZIPPIN' ? 'Zippin' : 'Envíopack'}
                            </button>
                          )}
                          {isDelivery && order.status !== 'CANCELLED' && (
                            <button
                              type="button"
                              onClick={() => openTrackingModal(order)}
                              title="Cargar correo y N° de seguimiento"
                              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/25 text-sky-300 text-[11px] font-bold transition-colors"
                            >
                              <Truck className="w-3.5 h-3.5" /> {order.trackingNumber ? 'Seguimiento' : 'Cargar guía'}
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => handlePrintOrderClick(order)}
                            title="Imprimir ticket"
                            className="p-1.5 rounded-lg bg-white/5 hover:bg-gold/15 border border-ivory/15 text-ivory/75 hover:text-gold transition-colors"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                          {!isOrderPdfSaved(order) && (
                            <button
                              type="button"
                              onClick={() => handleSaveOrderPdf(order)}
                              title="Guardar PDF"
                              className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory/70 hover:text-ivory transition-colors"
                            >
                              <FileDown className="w-3.5 h-3.5 text-gold" />
                            </button>
                          )}
                          {order.status !== 'DELIVERED' && order.status !== 'CANCELLED' && (
                            <button
                              type="button"
                              onClick={() => {
                                setCancelReason('');
                                setCancelConfirmOrder(order);
                              }}
                              title="Cancelar pedido"
                              className="p-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 border border-red-500/25 text-red-400 transition-colors"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <>
      {/* Header (Gastronomía / KDS) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-ivory flex items-center gap-2">
            <MonitorIcon className="w-5 h-5 text-gold" />
            {monitorTitle}
          </h2>
          <p className="text-sm text-ivory/60 mt-0.5">
            Gestión operativa diaria de pedidos en tiempo real, adaptada al rubro de tu comercio.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {menuItems.length > 0 && (
            <button
              onClick={() => setShowStockBar((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-semibold transition-colors ${
                showStockBar
                  ? 'bg-gold text-navy border-gold'
                  : 'bg-white/5 hover:bg-white/10 border-ivory/15 text-ivory'
              }`}
            >
              <UtensilsCrossed className="w-3.5 h-3.5" />
              Disponibilidad ({menuItems.filter((m) => !m.isAvailable || (m.trackMenuStock && (m.menuStock ?? 0) <= 0 && !m.allowNegativeMenuStock)).length} agot.)
            </button>
          )}
          {(() => {
            const MenuIcon = MODULE_ICONS.hasMenu;
            const PosIcon = MODULE_ICONS.hasPOS;
            return (
              <>
                <Link
                  href="/carta"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory"
                >
                  <MenuIcon className="w-3.5 h-3.5 text-gold" /> Editar Carta y QRs
                </Link>
                {posEnabled && (
                  <Link
                    href="/pos"
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${ACTION_BTN.pos}`}
                  >
                    <PosIcon className="w-3.5 h-3.5" /> Ir al POS
                  </Link>
                )}
              </>
            );
          })()}
          <button
            onClick={toggleFullscreen}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory"
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5 text-gold" /> : <Maximize2 className="w-3.5 h-3.5 text-gold" />}
            {isFullscreen ? 'Salir' : 'Pantalla grande'}
          </button>
          <button
            onClick={() => loadOrders()}
            className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory/70 hover:text-gold"
            title="Actualizar pedidos"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Panel rápido de disponibilidad en vivo para cocina/KDS */}
      {showStockBar && menuItems.length > 0 && (
        <div className="rounded-2xl bg-navy-light border border-gold/25 p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold text-gold uppercase tracking-wider">
              Control rápido en vivo — Toque 1 vez para pausar / reactivar en Carta y POS
            </p>
            <span className="text-[11px] text-ivory/50">{menuItems.length} ítems</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {menuItems.map((m) => {
              const soldOut = !m.isAvailable || (m.trackMenuStock && (m.menuStock ?? 0) <= 0 && !m.allowNegativeMenuStock);
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => toggleQuickAvailable(m)}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-all ${
                    soldOut
                      ? 'bg-red-500/15 border-red-500/35 text-red-300 line-through'
                      : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/20'
                  }`}
                >
                  <span>{m.name}</span>
                  {m.trackMenuStock && (
                    <span className="px-1.5 py-0.5 rounded bg-black/25 text-[10px] font-bold no-underline">
                      {m.menuStock ?? 0} u.
                    </span>
                  )}
                  <span className={`text-[10px] font-extrabold uppercase ${soldOut ? 'text-red-400' : 'text-emerald-400'}`}>
                    {soldOut ? 'Agotado' : 'OK'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* KPI bar con codificación cromática firme */}
      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-2xl bg-navy-light border-2 border-amber-500/45 border-l-4 border-l-amber-500 p-4 flex items-center justify-between shadow-sm">
          <div>
            <p className="text-xs font-bold text-amber-400 uppercase tracking-wide">Nuevos</p>
            <p className="text-2xl font-extrabold text-ivory tabular-nums mt-0.5">{pendingOrders.length}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center shadow-sm shrink-0">
            <Bell className="w-5 h-5" />
          </div>
        </div>
        <div className="rounded-2xl bg-navy-light border-2 border-blue-500/45 border-l-4 border-l-blue-600 p-4 flex items-center justify-between shadow-sm">
          <div>
            <p className="text-xs font-bold text-blue-400 uppercase tracking-wide">
              {tenant?.businessProfile === 'RETAIL' ? 'Armando pedido' : 'En preparación'}
            </p>
            <p className="text-2xl font-extrabold text-ivory tabular-nums mt-0.5">{preparingOrders.length}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-sm shrink-0">
            {tenant?.businessProfile === 'RETAIL' || tenant?.businessProfile === 'SERVICES' ? <Package className="w-5 h-5" /> : <ChefHat className="w-5 h-5" />}
          </div>
        </div>
        <div className="rounded-2xl bg-navy-light border-2 border-emerald-500/45 border-l-4 border-l-emerald-600 p-4 flex items-center justify-between shadow-sm">
          <div>
            <p className="text-xs font-bold text-emerald-400 uppercase tracking-wide">Listos para entregar</p>
            <p className="text-2xl font-extrabold text-ivory tabular-nums mt-0.5">{readyOrders.length}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-sm shrink-0">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="w-6 h-6 animate-spin text-gold" />
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Nuevos */}
          <div className="rounded-2xl bg-navy-light border-2 border-amber-500/35 overflow-hidden flex flex-col">
            <div className="px-4 py-3 bg-amber-500/15 border-b border-amber-500/30 flex items-center justify-between gap-2">
              <h3 className="text-xs font-extrabold text-amber-400 uppercase tracking-wider flex items-center gap-2">
                <Bell className="w-4 h-4" />
                Nuevos
              </h3>
              <span className="px-2.5 py-0.5 rounded-full bg-amber-500 text-white text-xs font-extrabold tabular-nums">
                {pendingOrders.length}
              </span>
            </div>
            <div className="p-3.5 space-y-3 flex-1">
              {pendingOrders.length === 0 ? (
                <p className="text-xs text-ivory/50 text-center py-10">Sin pedidos nuevos</p>
              ) : (
                pendingOrders.map(renderOrderCard)
              )}
            </div>
          </div>

          {/* En preparación / Armando pedido */}
          <div className="rounded-2xl bg-navy-light border-2 border-blue-500/35 overflow-hidden flex flex-col">
            <div className="px-4 py-3 bg-blue-500/15 border-b border-blue-500/30 flex items-center justify-between gap-2">
              <h3 className="text-xs font-extrabold text-blue-400 uppercase tracking-wider flex items-center gap-2">
                {tenant?.businessProfile === 'RETAIL' || tenant?.businessProfile === 'SERVICES' ? <Package className="w-4 h-4" /> : <ChefHat className="w-4 h-4" />}
                {tenant?.businessProfile === 'RETAIL' ? 'Armando pedido' : 'En preparación'}
              </h3>
              <span className="px-2.5 py-0.5 rounded-full bg-blue-600 text-white text-xs font-extrabold tabular-nums">
                {preparingOrders.length}
              </span>
            </div>
            <div className="p-3.5 space-y-3 flex-1">
              {preparingOrders.length === 0 ? (
                <p className="text-xs text-ivory/50 text-center py-10">Nada en cocina</p>
              ) : (
                preparingOrders.map(renderOrderCard)
              )}
            </div>
          </div>

          {/* Listos */}
          <div className="rounded-2xl bg-navy-light border-2 border-emerald-500/35 overflow-hidden flex flex-col">
            <div className="px-4 py-3 bg-emerald-500/15 border-b border-emerald-500/30 flex items-center justify-between gap-2">
              <h3 className="text-xs font-extrabold text-emerald-400 uppercase tracking-wider flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4" />
                Listos para entregar
              </h3>
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-600 text-white text-xs font-extrabold tabular-nums">
                {readyOrders.length}
              </span>
            </div>
            <div className="p-3.5 space-y-3 flex-1">
              {readyOrders.length === 0 ? (
                <p className="text-xs text-ivory/50 text-center py-10">Sin pedidos listos</p>
              ) : (
                readyOrders.map(renderOrderCard)
              )}
            </div>
          </div>
        </div>
      )}
        </>
      )}

      {/* ── Modal de seguimiento de envío (Correo + N° de guía) ── */}
      {trackingOrder && (
        <div
          onClick={() => setTrackingOrder(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveTracking}
            className="w-full max-w-md rounded-2xl bg-navy-light border border-gold/25 p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-ivory flex items-center gap-2">
                  <Truck className="w-4 h-4 text-gold" /> Seguimiento del pedido #{trackingOrder.orderNumber}
                </h3>
                <p className="text-[11px] text-ivory/55 mt-0.5">
                  Cargá el correo y número de guía para compartírselo al cliente por WhatsApp en 1 clic.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTrackingOrder(null)}
                className="p-1 rounded-lg text-ivory/45 hover:text-ivory"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-ivory/70 mb-1">Correo / Transporte</label>
                <CustomSelect
                  value={trackingCarrier}
                  onChange={setTrackingCarrier}
                  options={SHIPPING_CARRIERS.map((c) => ({ value: c.id, label: c.label }))}
                  buttonClassName="!py-2 !px-3 !text-xs !bg-navy"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-ivory/70 mb-1">N° de seguimiento / guía</label>
                <input
                  type="text"
                  value={trackingCode}
                  onChange={(e) => setTrackingCode(e.target.value)}
                  placeholder="Ej: 0000123456789AR"
                  className="w-full px-3 py-2 bg-navy border border-ivory/15 focus:border-gold/50 rounded-xl text-xs font-mono text-ivory outline-none"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setTrackingOrder(null)}
                className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/75"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingTracking}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light disabled:opacity-50 text-navy text-xs font-bold"
              >
                {savingTracking && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Guardar seguimiento
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ── Modal de confirmación: Ticket ya impreso ── */}
      {reprintConfirmOrder && (
        <div
          onClick={() => setReprintConfirmOrder(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-navy-light border border-amber-400/35 p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-400/30 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5 text-amber-400" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-ivory">Este ticket ya fue impreso</h3>
                  <p className="text-xs text-ivory/65 mt-1">
                    El pedido <span className="font-bold text-gold">#{reprintConfirmOrder.orderNumber}</span> ya se imprimió{' '}
                    <span className="font-bold text-ivory">{getOrderPrintCount(reprintConfirmOrder)}</span>{' '}
                    {getOrderPrintCount(reprintConfirmOrder) === 1 ? 'vez' : 'veces'}. Si continuás, saldrá marcado como{' '}
                    <span className="font-semibold text-amber-300">COPIA / REIMPRESIÓN</span>.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReprintConfirmOrder(null)}
                className="text-ivory/40 hover:text-ivory"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-ivory/10">
              <button
                type="button"
                onClick={() => setReprintConfirmOrder(null)}
                className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-semibold text-ivory/75"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = reprintConfirmOrder;
                  setReprintConfirmOrder(null);
                  executePrintOrder(target, true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold"
              >
                <Printer className="w-3.5 h-3.5" /> Imprimir copia
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal de confirmación: Cancelar pedido ── */}
      {cancelConfirmOrder && (
        <div
          onClick={() => !cancelling && setCancelConfirmOrder(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-navy-light border border-red-500/35 p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-red-500/15 border border-red-500/30 flex items-center justify-center shrink-0">
                  <XCircle className="w-5 h-5 text-red-400" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-ivory">
                    ¿Cancelar Pedido #{cancelConfirmOrder.orderNumber}?
                  </h3>
                  <p className="text-xs text-ivory/65 mt-1">
                    {cancelConfirmOrder.customerName ? `${cancelConfirmOrder.customerName} · ` : ''}
                    Total <span className="font-bold text-gold">{fmtARS(cancelConfirmOrder.total)}</span>. Se eliminará el PDF original (si existía) y se guardará automáticamente un PDF marcado como{' '}
                    <span className="font-bold text-red-300">CANCELADO</span>.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={cancelling}
                onClick={() => setCancelConfirmOrder(null)}
                className="text-ivory/40 hover:text-ivory disabled:opacity-40"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {Boolean(cancelConfirmOrder.saleId) && (
              <div className="rounded-xl bg-amber-500/12 border border-amber-500/35 px-3.5 py-2.5 text-[11px] text-amber-200 leading-relaxed">
                <strong>Pedido con cobro registrado:</strong> al cancelarlo se anulará automáticamente la venta en Caja/Ventas y se repondrá el stock. Si el cliente abonó por Mercado Pago o transferencia, recordá gestionar el reintegro del dinero desde tu cuenta.
              </div>
            )}

            <div className="space-y-2">
              <label className="block text-[11px] font-semibold text-ivory/60">
                Motivo de cancelación (opcional)
              </label>
              <div className="flex flex-wrap gap-1.5">
                {CANCEL_REASONS.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setCancelReason(r)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                      cancelReason === r
                        ? 'bg-red-500/20 border-red-400/50 text-red-200'
                        : 'bg-white/5 border-ivory/10 text-ivory/65 hover:text-ivory'
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>
              <input
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Escribí otro motivo..."
                className="w-full bg-navy border border-ivory/15 focus:border-red-400 rounded-xl px-3 py-2 text-xs text-ivory placeholder-ivory/35 outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-ivory/10">
              <button
                type="button"
                disabled={cancelling}
                onClick={() => setCancelConfirmOrder(null)}
                className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-semibold text-ivory/75 disabled:opacity-40"
              >
                Volver
              </button>
              <button
                type="button"
                disabled={cancelling}
                onClick={handleConfirmCancelOrder}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-extrabold disabled:opacity-50"
              >
                {cancelling ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <XCircle className="w-3.5 h-3.5" />}
                Confirmar cancelación
              </button>
            </div>
          </div>
        </div>
      )}
      {logisticsRoute && (
        <RouteLogisticsModal
          routeId={logisticsRoute.id}
          routeName={logisticsRoute.name}
          storeName={tenant?.name ?? 'Comercio'}
          isAdmin={user?.role === 'ADMIN'}
          initialTab="weigh"
          onClose={() => setLogisticsRoute(null)}
          onUpdated={() => loadOrders(true)}
        />
      )}
    </div>
  );
}
