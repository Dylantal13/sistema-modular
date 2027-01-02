'use client';

import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { usePathname } from 'next/navigation';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  ChefHat, RefreshCw, CheckCircle2, Bell, DollarSign, XCircle, Loader2,
  Maximize2, Minimize2, Clock, UtensilsCrossed, ShoppingCart, Printer, FileDown, AlertTriangle, X, Package,
  Search, Truck, Store, ExternalLink, MapPin, MessageCircle, Building2, ClipboardList, ChevronDown, Pencil, Trash2, SlidersHorizontal, FileText,
} from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { CustomDatePicker } from '@/components/ui/CustomDatePicker';
import { MarqueeInput, MarqueeText } from '@/components/ui/MarqueeText';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { useAuth } from '@/context/AuthContext';
import { useRealtime } from '@/context/RealtimeContext';
import { getOrderMonitorIcon, getOrderMonitorLabel } from '@/components/ui/OrderMonitorIcon';
import { MODULE_ICONS } from '@/lib/module-icons';
import { ACTION_BTN } from '@/lib/color-system';
import { CustomSelect } from '@/components/ui/CustomSelect';
import TicketFolderHealthBanner from '@/components/settings/TicketFolderHealthBanner';

import RouteLogisticsModal from '@/components/routes/RouteLogisticsModal';
const OrderDocumentsHistoryModal = dynamic(() => import('@/components/orders/OrderDocumentsHistoryModal'), { ssr: false });
const RouteCollectModal = dynamic(() => import('@/components/routes/RouteCollectModal'), { ssr: false });
const ClientQuickOrderModal = dynamic(() => import('@/components/clients/ClientQuickOrderModal'), { ssr: false });
import {
  resolveTicketSettings,
  printTicketSmart,
  saveDevicePaperSizeOverride,
  getConnectedPrinters,
  saveTicketPdfToFolder,
  deleteTicketPdfFromFolder,
  getLocalTicketTrack,
  openBrowserPrintInvoice,
  openBrowserPrintBatchDocuments,
  saveInvoicePdfToFolder,
  saveProformaPdfToFolder,
  type PrintableInvoiceData,
  type PrintableTicketData,
  type TicketPaperSize,
} from '@/lib/ticket-printer';
import { DecimalInput } from '@/components/ui/DecimalInput';

interface MenuOrderItem {
  productId: string;
  name: string;
  quantity: number;
  unit?: string;
  sellByPieceVariableWeight?: boolean;
  actualWeight?: number | null;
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
  clientId?: string | null;
  deliveryAddress?: string | null;
  deliveryFee?: string | number | null;
  deliveryZone?: string | null;
  routeId?: string | null;
  routeName?: string | null;
  depositBatchId?: string | null;
  depositBatch?: {
    id: string;
    batchNumber: number;
    status: string;
    hasCompletedSheet?: boolean;
    completedSheetName?: string | null;
    completedSheetUploadedBy?: string | null;
    completedSheetUploadedAt?: string | null;
  } | null;
  driverCollectionReport?: {
    mode: 'FULL' | 'PARTIAL' | 'CREDIT_ACCOUNT' | 'UNCOLLECTED';
    method?: 'CASH' | 'TRANSFER' | 'CARD' | 'OTHER' | null;
    amount?: number | null;
    notes?: string | null;
    reportedById?: string;
    reportedByName?: string;
    reportedAt?: string;
  } | null;
  weighingStatus?: string | null;
  confirmedAt?: string | null;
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
  const pathname = usePathname();
  const { subscription, tenant, user } = useAuth();
  const isGastro = tenant?.businessProfile === 'GASTRONOMY';
  const delCfg = tenant?.deliveryConfig as { deliveryEnabled?: boolean; pickupEnabled?: boolean } | null | undefined;
  const deliveryEnabled = typeof delCfg?.deliveryEnabled === 'boolean'
    ? delCfg.deliveryEnabled
    : (Array.isArray(tenant?.deliveryModes) && tenant!.deliveryModes.includes('DELIVERY'));
  const pickupEnabled = typeof delCfg?.pickupEnabled === 'boolean'
    ? delCfg.pickupEnabled
    : (Array.isArray(tenant?.deliveryModes) && tenant!.deliveryModes.includes('TAKEAWAY'));
  const showModeFilter = deliveryEnabled && pickupEnabled;
  const [filtersOpen, setFiltersOpen] = useState(false);
  const MonitorIcon = getOrderMonitorIcon(tenant?.orderMonitorIcon, tenant?.businessProfile);
  const monitorTitle = getOrderMonitorLabel(tenant?.orderMonitorIcon, tenant?.businessProfile);
  const posEnabled = Boolean(subscription?.hasPOS && !(tenant?.disabledModules ?? []).includes('hasPOS'));
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const [paperMenuOpen, setPaperMenuOpen] = useState(false);
  const [ticketPaperSize, setTicketPaperSize] = useState<TicketPaperSize>('80mm');
  const [thermalPrinterName, setThermalPrinterName] = useState<string | null>(null);

  useEffect(() => {
    setTicketPaperSize(resolveTicketSettings(tenant).paperSize);
  }, [tenant]);

  useEffect(() => {
    getConnectedPrinters()
      .then((list) => setThermalPrinterName(list[0]?.name ?? null))
      .catch(() => setThermalPrinterName(null));
  }, []);

  const handleSelectPaperSize = (size: TicketPaperSize) => {
    saveDevicePaperSizeOverride(size);
    setTicketPaperSize(size);
    setPaperMenuOpen(false);
    toast.success(`Tamaño de ticket guardado: ${size}`);
  };
  const [orderActionMenu, setOrderActionMenu] = useState<{ order: MenuOrder; top: number; left: number } | null>(null);
  const [editingOrder, setEditingOrder] = useState<MenuOrder | null>(null);
  const [editItemsDraft, setEditItemsDraft] = useState<Array<{
    productId?: string | null;
    name: string;
    quantity: string;
    unitPrice: number;
    unit?: string;
    sellByWeight?: boolean;
    sellByPieceVariableWeight?: boolean;
    pieceCount?: number | null;
    estimatedWeight?: number | null;
    actualWeight?: number | null;
    storageLocation?: string | null;
  }>>([]);
  const [editNotesDraft, setEditNotesDraft] = useState('');
  const [savingOrderEdit, setSavingOrderEdit] = useState(false);
  const [orders, setOrders] = useState<MenuOrder[]>([]);
  const [menuItems, setMenuItems] = useState<QuickMenuItem[]>([]);
  const [showStockBar, setShowStockBar] = useState(false);
  const [loading, setLoading] = useState(true);
  const [chargingId, setChargingId] = useState<string | null>(null);
  // Filtros para vista de administración de Pedidos de Tienda (Comercio / Servicios)
  const [storeStatusFilter, setStoreStatusFilter] = useState<'PENDING' | 'UNPAID' | 'FINISHED'>('PENDING');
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

  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [routeFilter, setRouteFilter] = useState('');
  const [availableRoutes, setAvailableRoutes] = useState<Array<{ id: string; name: string }>>([]);
  const [logisticsRoute, setLogisticsRoute] = useState<{ id: string; name: string; batchId?: string } | null>(null);
  const [docsHistoryOpen, setDocsHistoryOpen] = useState(false);
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [docConfirmOrder, setDocConfirmOrder] = useState<MenuOrder | null>(null);
  const [docArcaType, setDocArcaType] = useState<'AFIP_B' | 'AFIP_A' | 'AFIP_C'>('AFIP_B');
  const [docConfirmBusy, setDocConfirmBusy] = useState(false);
  const [collectOrder, setCollectOrder] = useState<MenuOrder | null>(null);
  const [viewingBatchSheet, setViewingBatchSheet] = useState<{ url: string; name: string; mime: string; uploadedBy?: string | null; uploadedAt?: string | null } | null>(null);

  const handleOpenBatchSheet = async (batchId: string) => {
    try {
      const { data: res } = await api.get<{ url: string; name: string; mime: string; uploadedBy?: string; uploadedAt?: string }>(
        `/routes/deposit-batches/${batchId}/completed-sheet`,
        { headers: { 'x-no-cache': '1' } },
      );
      setViewingBatchSheet(res);
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo abrir la hoja adjunta');
    }
  };
  const [focusedOrderId, setFocusedOrderId] = useState<string | null>(null);
  const isAdminUser = user?.role === 'ADMIN' || user?.role === 'FRANCHISE_ADMIN';
  const tenantTaxCond = (tenant as { taxCondition?: string | null } | null)?.taxCondition ?? null;
  const allowedOrderArcaTypes: Array<'AFIP_B' | 'AFIP_A' | 'AFIP_C'> =
    tenantTaxCond === 'RESPONSABLE_INSCRIPTO'
      ? ['AFIP_B', 'AFIP_A']
      : tenantTaxCond === 'MONOTRIBUTO' || tenantTaxCond === 'EXENTO'
        ? ['AFIP_C']
        : ['AFIP_B', 'AFIP_A', 'AFIP_C'];

  useEffect(() => {
    if (!allowedOrderArcaTypes.includes(docArcaType)) {
      setDocArcaType(allowedOrderArcaTypes[0]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantTaxCond]);

  // Enfocar pedido específico al navegar desde Facturación ARCA (?orderId=...)
  useEffect(() => {
    if (typeof window === 'undefined' || orders.length === 0) return;
    const targetId = new URLSearchParams(window.location.search).get('orderId');
    if (!targetId) return;
    const match = orders.find((o) => o.id === targetId);
    if (!match) return;
    setStoreStatusFilter(
      match.status === 'DELIVERED' ? (match.saleId ? 'FINISHED' : 'UNPAID') : 'PENDING',
    );
    setFocusedOrderId(match.id);
    setTimeout(() => {
      document.getElementById(`order-card-${match.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 120);
  }, [orders]);
  const editingOrderRef = useRef<MenuOrder | null>(null);
  editingOrderRef.current = editingOrder;

  const toggleSelectOrder = (id: string) => {
    setSelectedOrderIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const buildProformaData = (order: MenuOrder): PrintableInvoiceData => ({
    documentId: `proforma-${order.id}`,
    invoiceType: 'PROFORMA',
    docNumber: `PF-${String(order.orderNumber).padStart(4, '0')}`,
    storeName: tenant?.name ?? 'Comercio',
    storeAddress: tenant?.address ?? null,
    storePhone: tenant?.phone ?? null,
    dateLabel: new Date(order.createdAt).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }),
    createdAt: order.createdAt,
    recipientName: order.customerName || 'Consumidor Final',
    recipientDoc: null,
    paymentMethodLabel: order.paymentMethod || 'A convenir',
    items: (order.items ?? []).map((it) => ({
      name: it.name,
      qty: Number(it.quantity ?? 1),
      unitPrice: Number(it.unitPrice ?? 0),
      subtotal: Number(it.subtotal ?? 0),
    })),
    total: Number(order.total ?? 0),
    cae: null,
    caeExpiry: null,
    afipQrUrl: null,
  });

  const handleConfirmOrderDocument = async (order: MenuOrder, mode: 'PROFORMA' | 'ARCA') => {
    setDocConfirmBusy(true);
    try {
      const { data } = await api.post<{
        mode: 'PROFORMA' | 'ARCA';
        saleId?: string | null;
        recipientName?: string | null;
        recipientDoc?: string | null;
        document: PrintableInvoiceData;
      }>(`/menu/orders/${order.id}/confirm-document`, { mode });

      const settings = resolveTicketSettings(tenant);

      if (mode === 'PROFORMA') {
        openBrowserPrintInvoice(data.document, settings);
        const saved = await saveProformaPdfToFolder(data.document, settings, { skipDownloadFallback: true });
        toast.success(
          saved.ok && saved.mode === 'folder'
            ? `Prefactura ${data.document.docNumber} generada y guardada en ${saved.relativePath}`
            : `Prefactura ${data.document.docNumber} generada (se sincronizará en tu PC)`,
        );
      } else {
        if (!data.saleId) {
          toast.error('No se pudo vincular la venta para facturar en ARCA');
          return;
        }
        const emitRes = await api.post<{
          document?: {
            id: string;
            docType: string;
            puntoVenta?: number;
            invoiceNumber?: number;
            cae?: string | null;
            caeExpiry?: string | null;
            afipQrUrl?: string | null;
            netAmount?: number | null;
            ivaAmount?: number | null;
            total?: number;
          };
        }>(`/billing/emit/${data.saleId}`, {
          invoiceType: docArcaType,
          recipientName: data.recipientName || 'Consumidor Final',
          ...(data.recipientDoc ? { recipientDoc: data.recipientDoc } : {}),
        });
        const emitted = emitRes.data?.document;
        if (emitted) {
          const pv = String(emitted.puntoVenta ?? 1).padStart(4, '0');
          const num = String(emitted.invoiceNumber ?? 0).padStart(8, '0');
          const invDoc: PrintableInvoiceData = {
            ...data.document,
            documentId: emitted.id,
            invoiceType: emitted.docType || docArcaType,
            docNumber: `${pv}-${num}`,
            netAmount: emitted.netAmount ?? null,
            ivaAmount: emitted.ivaAmount ?? null,
            total: Number(emitted.total ?? data.document.total),
            cae: emitted.cae ?? null,
            caeExpiry: emitted.caeExpiry ? new Date(emitted.caeExpiry).toLocaleDateString('es-AR') : null,
            afipQrUrl: emitted.afipQrUrl ?? null,
          };
          openBrowserPrintInvoice(invDoc, settings);
          const saved = await saveInvoicePdfToFolder(invDoc, settings, { skipDownloadFallback: true });
          toast.success(
            saved.ok && saved.mode === 'folder'
              ? `Factura ARCA ${invDoc.docNumber} emitida y guardada en ${saved.relativePath}`
              : `Factura ARCA ${invDoc.docNumber} emitida${invDoc.cae ? ` · CAE ${invDoc.cae}` : ''}`,
          );
        } else {
          toast.success('Factura ARCA enviada correctamente');
        }
      }
      setDocConfirmOrder(null);
      await loadOrders(true);
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo emitir el comprobante');
    } finally {
      setDocConfirmBusy(false);
    }
  };

  const handlePrintSelectedBatch = async () => {
    const selected = filteredStoreOrders.filter((o) => selectedOrderIds.includes(o.id) && o.status !== 'CANCELLED');
    if (selected.length === 0) return;
    const settings = resolveTicketSettings(tenant);
    const docs = selected.map((o) => buildProformaData(o));
    const opened = openBrowserPrintBatchDocuments(docs, settings);
    if (!opened) {
      toast.error('Habilitá las ventanas emergentes para imprimir el lote');
      return;
    }
    let savedToFolder = 0;
    for (const d of docs) {
      const r = await saveProformaPdfToFolder(d, settings, { skipDownloadFallback: true });
      if (r.ok && r.mode === 'folder' && !r.skippedDuplicate) savedToFolder++;
    }
    toast.success(
      savedToFolder > 0
        ? `Imprimiendo ${docs.length} comprobante(s) · ${savedToFolder} guardado(s) en /proformas`
        : `Imprimiendo ${docs.length} comprobante(s) juntos`,
    );
  };

  const openOrderActionMenu = (order: MenuOrder, e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (orderActionMenu?.order.id === order.id) {
      setOrderActionMenu(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const menuWidth = 224;
    const menuHeight = 250;
    const left = Math.max(12, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 12));
    const top = Math.max(12, Math.min(rect.bottom + 6, window.innerHeight - menuHeight - 12));
    setOrderActionMenu({ order, top, left });
  };

  useEffect(() => {
    if (!orderActionMenu) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOrderActionMenu(null); };
    const onResize = () => setOrderActionMenu(null);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
    };
  }, [orderActionMenu]);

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
      if (dateFrom) params.set('from', dateFrom);
      if (dateTo) params.set('to', dateTo);
      const qs = params.toString();
      const [ordRes, menuRes] = await Promise.all([
        api.get<MenuOrder[]>(`/menu/orders${qs ? `?${qs}` : ''}`, { headers: { 'x-skip-cache': '1' } }),
        api.get<{ items: QuickMenuItem[] }>('/menu/items').catch(() => ({ data: { items: [] } })),
      ]);
      const rawOrders = Array.isArray(ordRes.data) ? ordRes.data : [];
      const sorted = sortOrdersDesc(rawOrders);
      setOrders(sorted);
      setMenuItems(Array.isArray(menuRes.data?.items) ? menuRes.data.items : []);

      // Si un operario estaba editando un pedido que acaba de ser cancelado por el administrador, cerrar y avisar
      const currentlyEditing = editingOrderRef.current;
      if (currentlyEditing) {
        const fresh = sorted.find((o) => o.id === currentlyEditing.id);
        if (!fresh || fresh.status === 'CANCELLED') {
          setEditingOrder(null);
          toast.warning(
            `El administrador canceló el Pedido #${String(currentlyEditing.orderNumber).padStart(3, '0')} mientras lo editabas.`,
            { duration: 5500 },
          );
        }
      }
    } catch {
      if (!silent) toast.error('Error al cargar los pedidos');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [dateFrom, dateTo, routeFilter]);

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

  useEffect(() => {
    if (pathname === '/pedidos') {
      loadOrders(true);
    }
  }, [pathname, loadOrders]);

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

  const ORDER_STATUS_LABEL: Record<MenuOrder['status'], string> = {
    PENDING: 'Nuevo',
    PREPARING: 'Armando',
    READY: 'Listo / En camino',
    DELIVERED: 'Entregado',
    CANCELLED: 'Cancelado',
  };

  const syncSavedOrderPdfInFolder = async (updatedOrder: MenuOrder) => {
    const cfg = resolveTicketSettings(tenant);
    if (!isOrderPdfSaved(updatedOrder) && !cfg.autoSavePdf) return;
    await deleteTicketPdfFromFolder({
      pdfFileName: updatedOrder.ticketPdfFileName ?? getLocalTicketTrack(updatedOrder.id).pdfFileName,
      orderNumber: updatedOrder.orderNumber,
      ticketNumber: `PED-${String(updatedOrder.orderNumber).padStart(3, '0')}`,
      createdAt: updatedOrder.createdAt,
    }).catch(() => {});
    const res = await saveTicketPdfToFolder(buildOrderTicket(updatedOrder), cfg, { allowDuplicate: true }).catch(() => null);
    if (res?.ok && res.mode === 'folder') {
      api.patch(`/menu/orders/${updatedOrder.id}/ticket-meta`, { pdfSaved: true, pdfFileName: res.relativePath }).catch(() => {});
    }
  };

  const updateStatus = async (id: string, status: MenuOrder['status']) => {
    try {
      const { data: updated } = await api.patch<MenuOrder>(`/menu/orders/${id}/status`, { status });
      const target = orders.find((o) => o.id === id);
      if (target && status !== 'CANCELLED') {
        await syncSavedOrderPdfInFolder({ ...target, ...(updated || {}), status });
      }
      await loadOrders(true);
    } catch {
      toast.error('No se pudo actualizar el estado del pedido');
    }
  };

  const openEditOrderModal = (order: MenuOrder) => {
    setEditingOrder(order);
    setEditNotesDraft(order.notes ?? '');
    setEditItemsDraft(
      order.items.map((it: any) => ({
        productId: it.productId ?? null,
        name: it.name,
        quantity: String(it.quantity),
        unitPrice: Number(it.unitPrice),
        unit: it.unit,
        sellByWeight: Boolean(it.sellByWeight),
        sellByPieceVariableWeight: Boolean(it.sellByPieceVariableWeight),
        pieceCount: it.pieceCount ?? null,
        estimatedWeight: it.estimatedWeight ?? null,
        actualWeight: it.actualWeight ?? null,
        storageLocation: it.storageLocation ?? null,
      })),
    );
  };

  const handleSaveOrderEdit = async () => {
    if (!editingOrder) return;
    const cleanItems = editItemsDraft
      .map((it) => ({
        ...it,
        quantity: parseFloat(it.quantity.replace(',', '.')),
      }))
      .filter((it) => Number.isFinite(it.quantity) && it.quantity > 0);
    if (cleanItems.length === 0) {
      toast.warning('El pedido debe tener al menos un producto con cantidad mayor a 0');
      return;
    }
    const ok = await confirmDialog({
      title: `Modificar Pedido #${String(editingOrder.orderNumber).padStart(3, '0')}`,
      message: '¿Confirmás guardar las modificaciones en este pedido? Todos los operarios verán el cambio al instante.',
      confirmLabel: 'Confirmar modificación',
    });
    if (!ok) return;
    setSavingOrderEdit(true);
    try {
      const { data: updated } = await api.patch<MenuOrder>(`/menu/orders/${editingOrder.id}`, {
        notes: editNotesDraft.trim() || null,
        items: cleanItems,
      });
      await syncSavedOrderPdfInFolder({ ...editingOrder, ...updated });
      setEditingOrder(null);
      toast.success(`Pedido #${String(editingOrder.orderNumber).padStart(3, '0')} modificado`);
      await loadOrders(true);
    } catch (err: any) {
      const msg = err?.response?.data?.error ?? 'No se pudo modificar el pedido';
      if (err?.response?.status === 409) {
        setEditingOrder(null);
        toast.warning('El administrador canceló este pedido mientras lo editabas.', { duration: 5500 });
        await loadOrders(true);
      } else {
        toast.error(msg);
      }
    } finally {
      setSavingOrderEdit(false);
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
    dateLabel: new Date(order.createdAt).toLocaleString('es-AR', {
      day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
    }),
    createdAt: order.createdAt,
    paymentMethodLabel: `${ORDER_STATUS_LABEL[order.status]} · ${opts?.paidLabel ?? (order.saleId ? 'Pagado en POS' : 'Pago pendiente')}`,
    items: order.items.map((it: any) => ({
      name: it.actualWeight != null ? `${it.name} (${it.actualWeight} ${it.unit || 'kg'})` : it.name,
      qty: it.actualWeight != null ? 1 : it.quantity,
      unitPrice: it.actualWeight != null ? Number(it.subtotal) : Number(it.unitPrice),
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
    const res = await printTicketSmart(buildOrderTicket(order, { isReprint }), cfg);
    if (!res.ok) {
      toast.error('Habilitá las ventanas emergentes para imprimir el ticket');
      return;
    }
    if (res.mode === 'thermal') {
      toast.success(
        `Ticket #${String(order.orderNumber).padStart(3, '0')} enviado a impresora térmica (${cfg.paperSize}${cfg.copies === 2 ? ' · 2 copias' : ''})`,
      );
    }
    setOrders((prev) =>
      prev.map((o) => (o.id === order.id ? { ...o, ticketPrintCount: (o.ticketPrintCount ?? 0) + 1 } : o)),
    );
    api.patch(`/menu/orders/${order.id}/ticket-meta`, { printed: true }).catch(() => {});
  };

  const handlePrintOrderClick = (order: MenuOrder) => {
    const count = getOrderPrintCount(order);
    if (isOrderPdfSaved(order)) {
      toast.info(`El ticket del Pedido #${String(order.orderNumber).padStart(3, '0')} ya está guardado en la carpeta (estado: ${ORDER_STATUS_LABEL[order.status]})`);
    }
    executePrintOrder(order, count > 0);
  };

  const handleSaveOrderPdf = async (order: MenuOrder) => {
    const alreadySaved = isOrderPdfSaved(order);
    const cfg = resolveTicketSettings(tenant);
    if (alreadySaved) {
      await deleteTicketPdfFromFolder({
        pdfFileName: order.ticketPdfFileName ?? getLocalTicketTrack(order.id).pdfFileName,
        orderNumber: order.orderNumber,
        ticketNumber: `PED-${String(order.orderNumber).padStart(3, '0')}`,
        createdAt: order.createdAt,
      }).catch(() => {});
    }
    const res = await saveTicketPdfToFolder(buildOrderTicket(order), cfg, { allowDuplicate: true });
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
      if (alreadySaved) {
        toast.info(`El ticket ya estaba guardado en la carpeta — actualizado con estado "${ORDER_STATUS_LABEL[order.status]}"`);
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

      // Eliminar PDF de la carpeta si existía para no dejar pedidos cancelados
      await deleteTicketPdfFromFolder({
        pdfFileName: order.ticketPdfFileName ?? getLocalTicketTrack(order.id).pdfFileName,
        orderNumber: order.orderNumber,
        ticketNumber: `PED-${String(order.orderNumber).padStart(3, '0')}`,
        createdAt: order.createdAt,
      }).catch(() => {});

      toast.success(`Pedido #${order.orderNumber} cancelado y quitado de la carpeta de tickets`);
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
  const unpaidDeliveredOrders = deliveredOrders.filter((o) => !o.saleId);
  const finishedOrders = deliveredOrders.filter((o) => Boolean(o.saleId));
  const cancelledOrders = orders.filter((o) => o.status === 'CANCELLED');
  const activeStoreOrdersCount = pendingOrders.length + preparingOrders.length + readyOrders.length;

  // Rutas que actualmente tienen pedidos pendientes (para el selector de Hojas de Depósito)
  const routesWithPendingOrders = useMemo(() => {
    const pendingByRouteId = new Map<string, string>();
    for (const o of orders) {
      if (o.status === 'DELIVERED' || o.status === 'CANCELLED') continue;
      if (!o.routeId) continue;
      const fromList = availableRoutes.find((r) => r.id === o.routeId)?.name;
      pendingByRouteId.set(o.routeId, fromList || o.routeName || 'Ruta');
    }
    return Array.from(pendingByRouteId.entries()).map(([id, name]) => ({ id, name }));
  }, [orders, availableRoutes]);

  const filteredStoreOrders = useMemo(() => {
    const q = storeSearch.trim().toLowerCase();
    return orders.filter((o) => {
      if (storeStatusFilter === 'PENDING') {
        if (o.status !== 'PENDING' && o.status !== 'PREPARING' && o.status !== 'READY') return false;
      } else if (storeStatusFilter === 'UNPAID') {
        if (o.status !== 'DELIVERED' || Boolean(o.saleId)) return false;
      } else {
        if (o.status !== 'DELIVERED' || !o.saleId) return false;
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
    PENDING:   { label: 'Pendiente',  cls: 'bg-amber-500/15 text-amber-300 border-amber-500/35' },
    PREPARING: { label: 'Pendiente',  cls: 'bg-amber-500/15 text-amber-300 border-amber-500/35' },
    READY:     { label: 'Pendiente',  cls: 'bg-amber-500/15 text-amber-300 border-amber-500/35' },
    DELIVERED: { label: 'Finalizado', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35' },
    CANCELLED: { label: 'Cancelado',  cls: 'bg-red-500/15 text-red-300 border-red-500/30' },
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

  const handlePreviewSampleWeighablesSheet = () => {
    setPaperMenuOpen(false);
    const store = (tenant?.name ?? 'Mi Comercio').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const printedAt = new Date().toLocaleString('es-AR', {
      day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
    });
    const rows = [
      { order: 'Pedido N° 014', client: 'Despensa La Esquina', name: 'Cremoso Tradicional Paulina', qty: '2 pz', actual: '8.350 kg' },
      { order: 'Pedido N° 014', client: 'Despensa La Esquina', name: 'Barra Tybo La Paulina', qty: '1 pz', actual: '_________' },
      { order: 'Pedido N° 015', client: 'Almacén Don Carlos', name: 'Cremoso Tradicional Paulina', qty: '1 pz', actual: '4.200 kg' },
      { order: 'Pedido N° 015', client: 'Almacén Don Carlos', name: 'Jamón Cocido Natural', qty: '2 pz', actual: '7.600 kg' },
      { order: 'Pedido N° 016', client: 'Autoservicio El Sol', name: 'Queso Sardo Estacionado', qty: '3 pz', actual: '_________' },
      { order: 'Pedido N° 017', client: 'Sin cliente', name: 'Salame Milán', qty: '2 pz', actual: '_________' },
    ].map((r) => `<tr>
      <td style="white-space:nowrap"><strong>${r.order}</strong><br/><small style="color:#444">${r.client}</small></td>
      <td><strong>${r.name}</strong> <small>(por pieza)</small></td>
      <td class="num"><strong>${r.qty}</strong></td>
      <td class="num">${r.actual.includes('_') ? `<span style="color:#888">${r.actual}</span>` : `<strong>${r.actual}</strong>`}</td>
    </tr>`).join('');
    const win = window.open('', '_blank', 'width=900,height=720');
    if (!win) { toast.error('Permití ventanas emergentes para ver la vista previa'); return; }
    win.document.write(`<!doctype html><html><head><meta charset="utf-8"/><title>Hoja de Pesables de Ejemplo — ${store}</title><style>
      body{font-family:system-ui,-apple-system,sans-serif;font-size:12px;color:#111;margin:0;padding:16px;}
      h1{font-size:18px;margin:0 0 4px;} h2{font-size:13px;margin:12px 0 6px;border-bottom:1.5px solid #222;padding-bottom:3px;}
      .meta{color:#444;font-size:11px;margin-bottom:12px;}
      table{width:100%;border-collapse:collapse;margin-bottom:12px;}
      th,td{border:1px solid #ccc;padding:6px 8px;text-align:left;vertical-align:top;}
      th{background:#f3f4f6;font-size:11px;text-transform:uppercase;}
      .num{text-align:right;font-variant-numeric:tabular-nums;}
      .sample-bar{background:#fef3c7;border:1px solid #f59e0b;padding:6px 10px;margin-bottom:12px;font-size:11px;font-weight:700;color:#92400e;border-radius:6px;}
      @media print{@page{size:A4 portrait;margin:0;}body{padding:12mm;}.sample-bar{display:none;}}
    </style></head><body>
      <div class="sample-bar">MODELO DE EJEMPLO (A4) — Así se imprime una Hoja de Pesables para depósito.</div>
      <h1>Hoja de Pesables — Hoja #1 — Oberá Nelson (Ejemplo)</h1>
      <div class="meta">${store} · Impreso: <strong>${printedAt}</strong> · Pedidos: 4</div>
      <h2>Sector: Cámara</h2>
      <table><thead><tr><th>Pedido / Cliente</th><th>Producto</th><th class="num">Solicitado</th><th class="num">Peso Real (kg)</th></tr></thead><tbody>${rows}</tbody></table>
      <script>window.onload=function(){window.print();};</script>
    </body></html>`);
    win.document.close();
  };

  const handlePreviewSampleNonWeighablesSheet = () => {
    setPaperMenuOpen(false);
    const store = (tenant?.name ?? 'Mi Comercio').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const printedAt = new Date().toLocaleString('es-AR', {
      day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
    });
    const makeTable = (sector: string, items: Array<{ order: string; client: string; name: string; qty: string }>) =>
      `<h2>Sector: ${sector}</h2><table><thead><tr><th style="width:28px;text-align:center">OK</th><th>Pedido / Cliente</th><th>Producto</th><th class="num">Cantidad</th></tr></thead><tbody>${items.map((r) => `<tr>
        <td style="text-align:center;font-size:14px">☐</td>
        <td style="white-space:nowrap"><strong>${r.order}</strong><br/><small style="color:#444">${r.client}</small></td>
        <td><strong>${r.name}</strong></td>
        <td class="num"><strong>${r.qty}</strong></td>
      </tr>`).join('')}</tbody></table>`;
    const body =
      makeTable('Cámara', [
        { order: 'Pedido N° 014', client: 'Despensa La Esquina', name: 'Manteca 200g x Caja (12 u)', qty: '1 u' },
        { order: 'Pedido N° 015', client: 'Almacén Don Carlos', name: 'Yogur Bebible 1L (pack x6)', qty: '2 u' },
      ]) +
      makeTable('Secos', [
        { order: 'Pedido N° 014', client: 'Despensa La Esquina', name: 'Dulce de Leche x 400g', qty: '4 u' },
        { order: 'Pedido N° 016', client: 'Autoservicio El Sol', name: 'Dulce de Leche x 400g', qty: '2 u' },
        { order: 'Pedido N° 017', client: 'Sin cliente', name: 'Aceitunas Verdes x 2 kg', qty: '2 u' },
      ]);
    const win = window.open('', '_blank', 'width=900,height=720');
    if (!win) { toast.error('Permití ventanas emergentes para ver la vista previa'); return; }
    win.document.write(`<!doctype html><html><head><meta charset="utf-8"/><title>Hoja de No Pesables de Ejemplo — ${store}</title><style>
      body{font-family:system-ui,-apple-system,sans-serif;font-size:12px;color:#111;margin:0;padding:16px;}
      h1{font-size:18px;margin:0 0 4px;} h2{font-size:13px;margin:12px 0 6px;border-bottom:1.5px solid #222;padding-bottom:3px;}
      .meta{color:#444;font-size:11px;margin-bottom:12px;}
      table{width:100%;border-collapse:collapse;margin-bottom:12px;}
      th,td{border:1px solid #ccc;padding:6px 8px;text-align:left;vertical-align:top;}
      th{background:#f3f4f6;font-size:11px;text-transform:uppercase;}
      .num{text-align:right;font-variant-numeric:tabular-nums;}
      .sample-bar{background:#fef3c7;border:1px solid #f59e0b;padding:6px 10px;margin-bottom:12px;font-size:11px;font-weight:700;color:#92400e;border-radius:6px;}
      @media print{@page{size:A4 portrait;margin:0;}body{padding:12mm;}.sample-bar{display:none;}}
    </style></head><body>
      <div class="sample-bar">MODELO DE EJEMPLO (A4) — Así se imprime una Hoja de No Pesables para depósito.</div>
      <h1>Hoja de No Pesables — Hoja #1 — Oberá Nelson (Ejemplo)</h1>
      <div class="meta">${store} · Impreso: <strong>${printedAt}</strong> · Pedidos: 4</div>
      ${body}
      <script>window.onload=function(){window.print();};</script>
    </body></html>`);
    win.document.close();
  };

  const handlePreviewSampleRouteSheet = () => {
    setPaperMenuOpen(false);
    const store = (tenant?.name ?? 'Mi Comercio').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const printedAt = new Date().toLocaleString('es-AR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const sampleOrders = [
      {
        num: '014',
        client: 'Despensa La Esquina',
        address: 'Av. San Martín 1420, Oberá',
        phone: '3755-481290',
        notes: 'Entregar por puerta lateral antes de las 12 hs',
        debt: 18500,
        items: [
          { name: 'Cremoso Tradicional Paulina', loc: 'Cámara', qty: '2 pz', weight: '8.35 kg', sub: '$ 45.090' },
          { name: 'Barra Tybo La Paulina', loc: 'Cámara', qty: '1 pz', weight: '3.90 kg', sub: '$ 26.520' },
          { name: 'Dulce de Leche x 400g', loc: 'Secos', qty: '6 u', weight: '—', sub: '$ 14.400' },
        ],
        total: '$ 86.010',
      },
      {
        num: '015',
        client: 'Autoservicio Don Pedro',
        address: 'Calle Sarmiento 580, Oberá',
        phone: '3755-612044',
        notes: '',
        debt: 0,
        items: [
          { name: 'Jamón Cocido Natural', loc: 'Cámara', qty: '2 pz', weight: '7.60 kg', sub: '$ 53.200' },
          { name: 'Queso Sardo Estacionado', loc: 'Cámara', qty: '3 pz', weight: '9.15 kg', sub: '$ 73.200' },
          { name: 'Manteca 200g x Caja (12 u)', loc: 'Cámara', qty: '1 u', weight: '—', sub: '$ 28.800' },
          { name: 'Aceitunas Verdes x 2 kg', loc: 'Secos', qty: '2 u', weight: '—', sub: '$ 15.600' },
        ],
        total: '$ 170.800',
      },
      {
        num: '016',
        client: 'Fiambrería El Trébol',
        address: 'Ruta 14 Km 872, Oberá',
        phone: '3755-550112',
        notes: 'Poner los de fecha corta aparte',
        debt: 42000,
        items: [
          { name: 'Mortadela Bocha', loc: 'Cámara', qty: '2 pz', weight: '6.40 kg', sub: '$ 24.320' },
          { name: 'Salame Milán', loc: 'Cámara', qty: '2 pz', weight: '4.10 kg', sub: '$ 32.800' },
        ],
        total: '$ 57.120',
      },
      {
        num: '017',
        client: 'Kiosco y Almacén Norte',
        address: 'Av. Libertad 310, Oberá',
        phone: '3755-409981',
        notes: '',
        debt: 0,
        items: [
          { name: 'Cremoso Tradicional Paulina', loc: 'Cámara', qty: '1 pz', weight: '4.20 kg', sub: '$ 22.680' },
          { name: 'Yogur Bebible 1L (pack x6)', loc: 'Cámara', qty: '2 u', weight: '—', sub: '$ 19.200' },
        ],
        total: '$ 41.880',
      },
    ];
    const blocks = sampleOrders.map((o, idx) => {
      const rows = o.items.map((it) => `<tr>
        <td style="text-align:center;width:28px;font-size:14px">☐</td>
        <td>${it.name} <small style="color:#666">[${it.loc}]</small></td>
        <td class="num">${it.qty}</td>
        <td class="num"><strong>${it.weight}</strong></td>
        <td class="num">${it.sub}</td>
      </tr>`).join('');
      const debtLine = o.debt > 0
        ? `<div style="margin-top:6px;padding:6px;background:#fff7ed;border:1px solid #f59e0b;"><strong>Deuda acumulada en Cta. Cte.:</strong> ${fmtARS(o.debt)}</div>`
        : '';
      return `<div class="box">
        <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:6px;">
          <div>
            <strong>${idx + 1}. Pedido #${o.num} · ${o.client}</strong>
            <br/><small>Ruta/Zona: Oberá Nelson (EJEMPLO) · ${o.address} · Tel: ${o.phone}</small>
          </div>
          <div style="font-size:15px;font-weight:800;">Total: ${o.total}</div>
        </div>
        <table><thead><tr><th style="width:28px;text-align:center">OK</th><th>Producto</th><th class="num">Cant.</th><th class="num">Peso</th><th class="num">Subtotal</th></tr></thead><tbody>${rows}</tbody></table>
        ${o.notes ? `<div style="font-size:11px;color:#444;">Obs: ${o.notes}</div>` : ''}
        ${debtLine}
        <div style="margin-top:8px;padding:7px 8px;border:1px solid #999;border-radius:4px;font-size:11px;background:#fafafa;">
          <strong>Cobranza (completar en entrega):</strong>
          &nbsp; ☐ Efectivo &nbsp; ☐ Transferencia &nbsp; ☐ Parcial: $__________ &nbsp; ☐ Cta. Cte. &nbsp; ☐ Sin cobrar
          <div style="margin-top:5px;">Obs. / Firma receptor: ___________________________________________________________</div>
        </div>
      </div>`;
    }).join('');
    const win = window.open('', '_blank', 'width=900,height=720');
    if (!win) {
      toast.error('Permití ventanas emergentes para ver la vista previa');
      return;
    }
    win.document.write(`<!doctype html><html><head><meta charset="utf-8"/><title>Hoja de Ruta de Ejemplo — ${store}</title><style>
      body{font-family:system-ui,-apple-system,sans-serif;font-size:12px;color:#111;margin:0;padding:16px;}
      h1{font-size:18px;margin:0 0 4px;}
      .meta{color:#444;font-size:11px;margin-bottom:12px;}
      table{width:100%;border-collapse:collapse;margin-bottom:10px;}
      th,td{border:1px solid #ccc;padding:5px 8px;text-align:left;vertical-align:top;}
      th{background:#f3f4f6;font-size:11px;text-transform:uppercase;}
      .num{text-align:right;font-variant-numeric:tabular-nums;}
      .box{border:1.5px dashed #333;padding:10px;margin-bottom:10px;page-break-inside:avoid;}
      .sample-bar{background:#fef3c7;border:1px solid #f59e0b;padding:6px 10px;margin-bottom:12px;font-size:11px;font-weight:700;color:#92400e;border-radius:6px;}
      @media print{@page{size:A4 portrait;margin:0;}body{padding:12mm;}.sample-bar{display:none;}}
    </style></head><body>
      <div class="sample-bar">MODELO DE EJEMPLO — Así se imprime una Hoja de Ruta completa con pedidos, pesos reales y casillero de cobranza manual.</div>
      <h1>Hoja de Ruta — Hoja #1 — Oberá Nelson (Ejemplo)</h1>
      <div class="meta">${store} · Impreso: <strong>${printedAt}</strong> · Pedidos: 4 · Repartidor: Nelson · Total Ruta: <strong>$ 355.810</strong></div>
      ${blocks}
      <script>window.onload=function(){window.print();};</script>
    </body></html>`);
    win.document.close();
  };

  // Vista simplificada y 100% responsive para Empleados (Depósito / Repartidor):
  // Solo muestra las Hojas activas centradas en pantalla para intercambiar entre grupos de hojas.
  if (!isAdminUser && !isGastro) {
    return (
      <div className="space-y-4 bg-navy min-h-full py-1">
        <RouteLogisticsModal
          embedded
          storeName={tenant?.name ?? 'Comercio'}
          isAdmin={false}
          onUpdated={() => void loadOrders(true)}
        />
      </div>
    );
  }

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
          {/* Header responsive */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold text-ivory flex items-center gap-2">
                <Package className="w-5 h-5 text-gold" />
                Pedidos
              </h2>
              <p className="text-xs text-ivory/55 mt-0.5">
                {deliveryEnabled
                  ? 'Administrá pedidos online, envíos y retiros en local desde un solo lugar.'
                  : 'Administrá pedidos, preparación y hojas de depósito desde un solo lugar.'}
              </p>
            </div>

            <div className="flex items-center justify-center sm:justify-end flex-wrap gap-2 w-full sm:w-auto">
              {(routesWithPendingOrders.length > 0 || availableRoutes.length > 0) && (() => {
                const queuedForDepositCount = orders.filter(
                  (o) =>
                    Boolean(o.routeId) &&
                    !o.depositBatchId &&
                    o.status !== 'DELIVERED' &&
                    o.status !== 'CANCELLED',
                ).length;
                return (
                  <button
                    type="button"
                    onClick={() => {
                      const target =
                        routesWithPendingOrders.find((r) => r.id === routeFilter) ??
                        routesWithPendingOrders[0] ??
                        availableRoutes[0];
                      if (target) setLogisticsRoute(target);
                    }}
                    title="Hojas de Depósito"
                    aria-label="Hojas de Depósito"
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 sm:py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs sm:text-sm font-extrabold shadow-sm transition-colors shrink-0"
                  >
                    <ClipboardList className="w-4 h-4 shrink-0" />
                    <span>Depósito</span>
                    {queuedForDepositCount > 0 && (
                      <span className="px-1.5 py-0.5 rounded-full bg-navy/20 text-navy text-[11px] font-black leading-none tabular-nums">
                        {queuedForDepositCount}
                      </span>
                    )}
                  </button>
                );
              })()}

              <button
                type="button"
                onClick={() => setDocsHistoryOpen(true)}
                title="Historial de Facturas y Proformas"
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory transition-colors shrink-0"
              >
                <FileText className="w-3.5 h-3.5 text-gold shrink-0" />
                <span>Documentos</span>
              </button>

              {(tenant?.slug || deliveryEnabled || posEnabled) && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setHeaderMenuOpen((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory transition-colors"
                  >
                    <span>Acciones</span>
                    <ChevronDown className={`w-3.5 h-3.5 transition-transform ${headerMenuOpen ? 'rotate-180' : ''}`} />
                  </button>
                  {headerMenuOpen && (
                    <>
                      <div className="fixed inset-0 z-30" onClick={() => setHeaderMenuOpen(false)} />
                      <div className="absolute right-0 mt-1.5 w-48 rounded-xl bg-navy-light border border-ivory/15 shadow-2xl p-1.5 z-40 space-y-0.5">
                        {tenant?.slug && (
                          <a
                            href={`/tienda/${tenant.slug}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => setHeaderMenuOpen(false)}
                            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-bold text-gold hover:bg-white/10"
                          >
                            <ExternalLink className="w-3.5 h-3.5 shrink-0" /> Abrir Tienda
                          </a>
                        )}
                        {deliveryEnabled && (
                          <Link
                            href="/ecommerce"
                            onClick={() => setHeaderMenuOpen(false)}
                            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-ivory hover:bg-white/10"
                          >
                            <Truck className="w-3.5 h-3.5 text-gold shrink-0" /> Configurar Envíos
                          </Link>
                        )}
                        {posEnabled && (
                          <Link
                            href="/pos"
                            onClick={() => setHeaderMenuOpen(false)}
                            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-ivory hover:bg-white/10"
                          >
                            <ShoppingCart className="w-3.5 h-3.5 text-gold shrink-0" /> Ir al POS
                          </Link>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* Selector chiquito de tamaño de hoja para tickets (guarda el último elegido en este dispositivo) */}
              <div className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => { setPaperMenuOpen((v) => !v); setHeaderMenuOpen(false); }}
                  title={
                    thermalPrinterName
                      ? `Tamaño de ticket (${ticketPaperSize}) · Térmica conectada: ${thermalPrinterName} · ${resolveTicketSettings(tenant).copies === 2 ? '2 copias' : '1 copia'}`
                      : `Tamaño de ticket (${ticketPaperSize}) · ${resolveTicketSettings(tenant).copies === 2 ? '2 copias' : '1 copia'}`
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-bold text-ivory/85 hover:text-gold transition-colors"
                >
                  <Printer className="w-3.5 h-3.5 text-gold shrink-0" />
                  <span>{ticketPaperSize}</span>
                  {resolveTicketSettings(tenant).copies === 2 && (
                    <span className="px-1 py-0.2 rounded bg-gold/15 text-gold text-[10px] font-extrabold leading-tight">2×</span>
                  )}
                  {thermalPrinterName && (
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" title={`Térmica USB: ${thermalPrinterName}`} />
                  )}
                  <ChevronDown className={`w-3 h-3 text-ivory/50 transition-transform ${paperMenuOpen ? 'rotate-180' : ''}`} />
                </button>
                {paperMenuOpen && (
                  <>
                    <div className="fixed inset-0 z-30" onClick={() => setPaperMenuOpen(false)} />
                    <div className="absolute right-0 mt-1.5 w-52 rounded-xl bg-navy-light border border-ivory/15 shadow-2xl p-1.5 z-40 space-y-0.5">
                      <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-ivory/45">
                        Tamaño de hoja (ticket)
                      </div>
                      {([
                        { id: '58mm' as const, label: '58mm — Térmica chica' },
                        { id: '80mm' as const, label: '80mm — Térmica estándar' },
                        { id: 'A4' as const, label: 'A4 — Impresora común' },
                      ]).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => handleSelectPaperSize(opt.id)}
                          className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left text-xs font-semibold transition-colors ${
                            ticketPaperSize === opt.id
                              ? 'bg-gold/15 text-gold'
                              : 'text-ivory/80 hover:bg-white/10'
                          }`}
                        >
                          <span>{opt.label}</span>
                          {ticketPaperSize === opt.id && <CheckCircle2 className="w-3.5 h-3.5 text-gold shrink-0" />}
                        </button>
                      ))}
                      <div className="mt-1 pt-1.5 px-2.5 pb-1 border-t border-ivory/10 text-[10px] text-ivory/50 space-y-0.5">
                        <p>Copias: <strong className="text-ivory/80">{resolveTicketSettings(tenant).copies === 2 ? '2 (Cliente + Comercio)' : '1 (Estándar)'}</strong></p>
                        <p>
                          Térmica USB:{' '}
                          <strong className={thermalPrinterName ? 'text-emerald-400' : 'text-ivory/65'}>
                            {thermalPrinterName ? thermalPrinterName : 'Vía Chrome'}
                          </strong>
                        </p>
                      </div>
                      <div className="mt-1 pt-1 border-t border-ivory/10 space-y-0.5">
                        <div className="px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-ivory/45">
                          Modelos A4 de ejemplo
                        </div>
                        <button
                          type="button"
                          onClick={handlePreviewSampleWeighablesSheet}
                          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-xs font-semibold text-ivory/85 hover:text-gold hover:bg-gold/10 transition-colors"
                        >
                          <ClipboardList className="w-3.5 h-3.5 text-gold shrink-0" />
                          <span>Hoja de Pesables (ejemplo)</span>
                        </button>
                        <button
                          type="button"
                          onClick={handlePreviewSampleNonWeighablesSheet}
                          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-xs font-semibold text-ivory/85 hover:text-gold hover:bg-gold/10 transition-colors"
                        >
                          <Package className="w-3.5 h-3.5 text-gold shrink-0" />
                          <span>Hoja de No Pesables (ejemplo)</span>
                        </button>
                        <button
                          type="button"
                          onClick={handlePreviewSampleRouteSheet}
                          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-xs font-bold text-gold hover:bg-gold/10 transition-colors"
                        >
                          <ClipboardList className="w-3.5 h-3.5 shrink-0" />
                          <span>Hoja de Ruta (ejemplo)</span>
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Barra simplificada: Tabs de estado + Buscador + botón Filtros colapsable */}
          {(() => {
            const activeFiltersCount =
              (dateFrom ? 1 : 0) +
              (dateTo ? 1 : 0) +
              (routeFilter ? 1 : 0) +
              (showModeFilter && storeModeFilter !== 'ALL' ? 1 : 0);
            return (
              <div className="rounded-2xl bg-navy-light border border-ivory/10 p-3 space-y-2.5">
                <div className="grid grid-cols-3 sm:flex sm:items-center gap-1.5">
                  {(
                    [
                      { id: 'PENDING',  label: 'Pendientes',          count: activeStoreOrdersCount },
                      { id: 'UNPAID',   label: 'Pendientes de cobro', count: unpaidDeliveredOrders.length },
                      { id: 'FINISHED', label: 'Finalizados',         count: finishedOrders.length },
                    ] as const
                  ).map((tab) => {
                    const active = storeStatusFilter === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setStoreStatusFilter(tab.id)}
                        className={`inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap border transition-colors min-w-0 overflow-hidden ${
                          active
                            ? 'bg-gold text-navy border-gold'
                            : 'bg-white/[0.03] border-ivory/10 text-ivory/70 hover:text-ivory hover:border-ivory/25'
                        }`}
                      >
                        <MarqueeText text={tab.label} className="min-w-0" />
                        <span
                          className={`px-1.5 py-0.5 rounded-md text-[10px] font-extrabold tabular-nums shrink-0 ${
                            active ? 'bg-navy/20 text-navy' : 'bg-white/10 text-ivory/75'
                          }`}
                        >
                          {tab.count}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-2">
                  <MarqueeInput
                    wrapperClassName="flex-1 min-w-0"
                    leftIcon={<Search className="w-3.5 h-3.5 text-ivory/40" />}
                    value={storeSearch}
                    onChange={(e) => setStoreSearch(e.target.value)}
                    placeholder="Buscar por #pedido, cliente, WhatsApp o producto..."
                    className="py-2 bg-navy border border-ivory/15 focus:border-gold/50 rounded-xl text-xs text-ivory outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setFiltersOpen((v) => !v)}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold shrink-0 transition-colors ${
                      filtersOpen || activeFiltersCount > 0
                        ? 'bg-gold/15 border-gold/40 text-gold'
                        : 'bg-white/5 hover:bg-white/10 border-ivory/15 text-ivory/80'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>Filtros{activeFiltersCount > 0 ? ` (${activeFiltersCount})` : ''}</span>
                  </button>
                </div>

                {filtersOpen && (
                  <div className="pt-2 border-t border-ivory/10 flex flex-wrap items-center gap-2">
                    <div className="flex-1 min-w-[130px] sm:flex-none sm:w-36">
                      <CustomDatePicker
                        value={dateFrom}
                        onChange={setDateFrom}
                        allowClear
                        placeholder="Desde"
                        buttonClassName="!py-1.5 !px-2.5 !rounded-xl !bg-navy"
                      />
                    </div>
                    <div className="flex-1 min-w-[130px] sm:flex-none sm:w-36">
                      <CustomDatePicker
                        value={dateTo}
                        onChange={setDateTo}
                        allowClear
                        placeholder="Hasta"
                        buttonClassName="!py-1.5 !px-2.5 !rounded-xl !bg-navy"
                      />
                    </div>
                    {subscription?.hasRoutes && availableRoutes.length > 0 && (
                      <div className="w-full sm:w-48">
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
                    {showModeFilter && (
                      <div className="inline-flex items-center gap-1 bg-navy border border-ivory/15 rounded-xl p-1 shrink-0">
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
                    )}
                    {activeFiltersCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setDateFrom('');
                          setDateTo('');
                          setRouteFilter('');
                          setStoreModeFilter('ALL');
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/75"
                      >
                        <X className="w-3.5 h-3.5" /> Limpiar
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })()}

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
                  : storeStatusFilter === 'PENDING'
                    ? 'No hay pedidos pendientes en este momento'
                    : storeStatusFilter === 'UNPAID'
                      ? 'No hay pedidos entregados pendientes de cobro'
                      : 'No hay pedidos finalizados todavía'}
              </p>
              <p className="text-xs text-ivory/45 max-w-md mx-auto">
                Cuando un cliente compre desde tu Tienda Online o cargues un pedido, aparecerá acá en tiempo real para armarlo, despacharlo y cobrarlo.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {isAdminUser && filteredStoreOrders.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-navy-light border border-ivory/15">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-ivory/80 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={
                        filteredStoreOrders.length > 0 &&
                        filteredStoreOrders.every((o) => selectedOrderIds.includes(o.id))
                      }
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedOrderIds(filteredStoreOrders.map((o) => o.id));
                        } else {
                          setSelectedOrderIds([]);
                        }
                      }}
                      className="w-4 h-4 accent-gold rounded"
                    />
                    <span>
                      {selectedOrderIds.length > 0
                        ? `${selectedOrderIds.length} pedido(s) seleccionado(s)`
                        : 'Seleccionar pedidos para imprimir juntos'}
                    </span>
                  </label>
                  {selectedOrderIds.length > 0 && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handlePrintSelectedBatch()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gold hover:bg-gold-light text-navy text-xs font-extrabold"
                      >
                        <Printer className="w-3.5 h-3.5" /> Imprimir todos ({selectedOrderIds.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedOrderIds([])}
                        className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/75"
                      >
                        Limpiar
                      </button>
                    </div>
                  )}
                </div>
              )}
              {filteredStoreOrders.map((order) => {
                const stMeta = STORE_STATUS_BADGE[order.status] ?? STORE_STATUS_BADGE.PENDING;
                const isDelivery = order.orderType === 'DELIVERY';
                const isSelected = selectedOrderIds.includes(order.id);
                return (
                  <div
                    id={`order-card-${order.id}`}
                    key={order.id}
                    className={`rounded-2xl bg-navy-light border p-3 transition-colors ${
                      focusedOrderId === order.id
                        ? 'border-gold ring-2 ring-gold/50 bg-gold/10'
                        : isSelected
                          ? 'border-gold/55 bg-gold/10'
                          : 'border-ivory/12 hover:border-gold/35'
                    }`}
                  >
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
                      {/* Izquierda: Identidad limpia y compacta */}
                      <div className="flex-1 min-w-0 space-y-1.5">
                        {/* Fila 1: Checkbox + #Pedido + Cliente + Tiempo */}
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            {isAdminUser && (
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={() => toggleSelectOrder(order.id)}
                                aria-label={`Seleccionar pedido #${order.orderNumber}`}
                                className="w-4 h-4 accent-gold rounded shrink-0 cursor-pointer"
                              />
                            )}
                            <span className="text-sm font-extrabold text-gold tabular-nums shrink-0">
                              #{order.orderNumber}
                            </span>
                            <span className="text-sm font-bold text-ivory truncate">
                              {order.customerName || 'Cliente'}
                            </span>
                          </div>
                          <span className="inline-flex items-center gap-1 text-[11px] text-ivory/45 shrink-0">
                            <Clock className="w-3 h-3" /> {minsAgo(order.createdAt)}
                          </span>
                        </div>

                        {/* Fila 2: 1 solo estado principal + metadatos discretos en texto */}
                        {(() => {
                          const routeLabel = order.routeName || (order.routeId ? availableRoutes.find((r) => r.id === order.routeId)?.name : null);
                          const routeReady = order.status !== 'DELIVERED' && order.status !== 'CANCELLED' && Boolean(order.confirmedAt || order.weighingStatus === 'CONFIRMED');
                          const mainBadge =
                            order.status === 'DELIVERED' && !order.saleId
                              ? { label: 'Entregado · Falta cobrar', cls: 'bg-sky-500/15 text-sky-400 border-sky-500/35' }
                              : routeReady
                                ? { label: 'Hoja de Ruta lista', cls: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/35' }
                                : stMeta;
                          return (
                            <div className="flex items-center gap-x-2.5 gap-y-1 flex-wrap text-[11px]">
                              <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${mainBadge.cls}`}>
                                {mainBadge.label}
                              </span>
                              {routeLabel && (
                                <span className="inline-flex items-center gap-1 text-ivory/65 font-semibold">
                                  <MapPin className="w-3 h-3 text-sky-400 shrink-0" />
                                  {routeLabel}
                                  {order.depositBatch && (
                                    <>
                                      <span>·</span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setLogisticsRoute({
                                            id: order.routeId || availableRoutes[0]?.id || '',
                                            name: routeLabel,
                                            batchId: order.depositBatch!.id,
                                          })
                                        }
                                        className="text-gold font-bold hover:underline"
                                        title={`Abrir Hoja #${order.depositBatch.batchNumber} en Depósito`}
                                      >
                                        Hoja #{order.depositBatch.batchNumber}
                                      </button>
                                    </>
                                  )}
                                </span>
                              )}
                              {!routeLabel && order.depositBatch && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setLogisticsRoute({
                                      id: order.routeId || availableRoutes[0]?.id || '',
                                      name: 'Depósito',
                                      batchId: order.depositBatch!.id,
                                    })
                                  }
                                  className="text-gold font-bold hover:underline"
                                  title={`Abrir Hoja #${order.depositBatch.batchNumber} en Depósito`}
                                >
                                  Hoja #{order.depositBatch.batchNumber}
                                </button>
                              )}
                              <span className={`font-semibold ${order.saleId ? 'text-emerald-400' : 'text-amber-400'}`}>
                                {order.saleId ? '· Cobrado' : '· Pago pendiente'}
                              </span>
                              {order.driverCollectionReport && !order.saleId && (
                                <span className="px-1.5 py-0.5 rounded bg-indigo-500/15 border border-indigo-500/30 text-[10px] font-bold text-indigo-300">
                                  Informado:{' '}
                                  {order.driverCollectionReport.mode === 'FULL'
                                    ? (order.driverCollectionReport.method === 'TRANSFER' ? 'Transf.' : order.driverCollectionReport.method === 'CARD' ? 'Tarjeta' : 'Efectivo')
                                    : order.driverCollectionReport.mode === 'PARTIAL'
                                      ? `Parcial ${order.driverCollectionReport.amount ? fmtARS(order.driverCollectionReport.amount) : ''}`
                                      : order.driverCollectionReport.mode === 'CREDIT_ACCOUNT'
                                        ? 'Cta. Cte.'
                                        : 'Sin cobrar'}
                                </span>
                              )}
                              {order.depositBatch?.hasCompletedSheet && (
                                <button
                                  type="button"
                                  onClick={() => void handleOpenBatchSheet(order.depositBatch!.id)}
                                  className="inline-flex items-center gap-1 text-emerald-400 font-bold hover:underline"
                                >
                                  <FileText className="w-3 h-3 shrink-0" /> Ver hoja adjunta
                                </button>
                              )}
                            </div>
                          );
                        })()}

                        {/* Contacto y dirección (solo si hay) */}
                        {(order.customerPhone || order.deliveryAddress) && (
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-ivory/65">
                            {order.customerPhone && (
                              <a
                                href={`https://wa.me/${order.customerPhone.replace(/\D/g, '')}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-emerald-400 hover:underline font-medium"
                              >
                                <MessageCircle className="w-3 h-3" />
                                {order.customerPhone}
                              </a>
                            )}
                            {order.deliveryAddress && (
                              <span className="inline-flex items-center gap-1">
                                <MapPin className="w-3 h-3 text-ivory/45 flex-shrink-0" />
                                <span>
                                  {order.deliveryAddress}
                                  {order.deliveryZone ? ` (${order.deliveryZone})` : ''}
                                </span>
                                <a
                                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([order.deliveryAddress, order.deliveryZone].filter(Boolean).join(', '))}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-gold font-bold hover:underline ml-0.5"
                                >
                                  Maps →
                                </a>
                              </span>
                            )}
                          </div>
                        )}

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

                        {/* Productos del pedido (wrap limpio en múltiples renglones + unidad de medida) */}
                        <div className="flex flex-wrap gap-1.5 pt-1 min-w-0">
                          {order.items.map((item, idx) => {
                            const unitLbl = item.sellByPieceVariableWeight ? 'pz' : (item.unit || 'u');
                            const isUnweighedPiece =
                              Boolean(item.sellByPieceVariableWeight) &&
                              !(item.actualWeight != null && item.actualWeight > 0);
                            return (
                              <span
                                key={idx}
                                className="inline-flex items-center flex-wrap gap-x-1.5 gap-y-0.5 max-w-full px-2.5 py-1 rounded-lg bg-navy/80 border border-ivory/10 text-xs text-ivory/90"
                              >
                                <strong className="text-gold tabular-nums shrink-0">
                                  {item.quantity} {unitLbl}
                                </strong>
                                <span className="break-words">{item.name}</span>
                                {item.actualWeight != null && item.actualWeight > 0 ? (
                                  <>
                                    <span className="text-[11px] text-emerald-400 font-semibold tabular-nums shrink-0">
                                      ({item.actualWeight} kg)
                                    </span>
                                    <span className="text-ivory/45 tabular-nums shrink-0">{fmtARS(item.subtotal)}</span>
                                  </>
                                ) : isUnweighedPiece ? (
                                  <>
                                    <span className="text-ivory/55 tabular-nums shrink-0">
                                      · {fmtARS(item.unitPrice)}/kg
                                    </span>
                                    <span className="px-1.5 py-0.2 rounded bg-amber-500/15 border border-amber-500/30 text-[10px] font-bold text-amber-400 shrink-0">
                                      sin pesar
                                    </span>
                                  </>
                                ) : (
                                  <span className="text-ivory/45 tabular-nums shrink-0">{fmtARS(item.subtotal)}</span>
                                )}
                              </span>
                            );
                          })}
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

                      {/* Derecha: Total + Acción principal + Menú Acciones (sin botones huérfanos en mobile) */}
                      {(() => {
                        const hasUnweighedPieces = order.items.some(
                          (it) => Boolean(it.sellByPieceVariableWeight) && !(it.actualWeight != null && it.actualWeight > 0),
                        );
                        const nonWeighTotal = order.items.reduce((acc, it) => {
                          const unweighed = Boolean(it.sellByPieceVariableWeight) && !(it.actualWeight != null && it.actualWeight > 0);
                          return unweighed ? acc : acc + Number(it.subtotal || 0);
                        }, 0);
                        return (
                      <div className="flex flex-col gap-1.5 pt-2 lg:pt-0 border-t lg:border-t-0 border-ivory/10 lg:min-w-[220px] flex-shrink-0">
                        <div className="flex items-center justify-between lg:justify-end gap-2">
                          <div className="text-left lg:text-right shrink-0">
                            <p className="text-[9px] uppercase tracking-wider text-ivory/45 font-semibold leading-none">
                              {hasUnweighedPieces ? 'Estimado' : 'Total'}
                            </p>
                            {hasUnweighedPieces ? (
                              nonWeighTotal > 0 ? (
                                <p className="text-xs font-extrabold text-amber-400 tabular-nums leading-tight mt-0.5">
                                  {fmtARS(nonWeighTotal)} <span className="text-[10px] font-bold">+ pesables</span>
                                </p>
                              ) : (
                                <p className="text-[11px] font-extrabold text-amber-400 leading-tight mt-0.5">
                                  A definir al pesar
                                </p>
                              )
                            ) : (
                              <p className="text-base font-extrabold text-gold tabular-nums leading-tight mt-0.5">
                                {fmtARS(order.total)}
                              </p>
                            )}
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            {isAdminUser && order.status !== 'DELIVERED' && order.status !== 'CANCELLED' && (() => {
                              const routeSheetIssued = Boolean(order.confirmedAt || order.weighingStatus === 'CONFIRMED');
                              const canDeliver = !order.routeId || routeSheetIssued;
                              return (
                                <button
                                  type="button"
                                  disabled={!canDeliver}
                                  onClick={() => updateStatus(order.id, 'DELIVERED')}
                                  title={
                                    canDeliver
                                      ? 'Marcar como Entregado (pasará a Finalizados cuando también esté cobrado)'
                                      : 'Se habilita una vez emitida la Hoja de Ruta que incluye este pedido'
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-400 text-[11px] font-bold transition-colors disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                                >
                                  <CheckCircle2 className="w-3 h-3 shrink-0" />
                                  <span>Entregado</span>
                                </button>
                              );
                            })()}

                            {isAdminUser && !order.saleId && order.status !== 'CANCELLED' && Number(order.total) > 0 && (
                              <button
                                type="button"
                                disabled={hasUnweighedPieces}
                                onClick={() => setCollectOrder(order)}
                                title={
                                  hasUnweighedPieces
                                    ? 'Falta cargar el peso real de las piezas en Depósito antes de cobrar'
                                    : 'Registrar pago completo, pago parcial o enviar a Cuenta Corriente'
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-gold hover:bg-gold-light text-navy text-[11px] font-extrabold transition-colors disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                              >
                                <DollarSign className="w-3 h-3 shrink-0" />
                                <span>Cobrar</span>
                              </button>
                            )}

                            {isAdminUser && order.status !== 'CANCELLED' && order.saleId && (
                              <Link
                                href={`/billing?saleId=${encodeURIComponent(order.saleId)}`}
                                title="Ir a Facturación ARCA para emitir o ver el comprobante de este pedido"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-gold/15 hover:bg-gold/25 border border-gold/40 text-[11px] font-bold text-gold transition-colors whitespace-nowrap"
                              >
                                <FileText className="w-3 h-3 shrink-0" />
                                <span>ARCA</span>
                              </Link>
                            )}

                            <button
                              type="button"
                              onClick={(e) => openOrderActionMenu(order, e)}
                              className="inline-flex items-center gap-0.5 px-2 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-[11px] font-semibold text-ivory/80 hover:text-gold transition-colors whitespace-nowrap"
                            >
                              <span className="hidden sm:inline">Acciones</span>
                              <ChevronDown className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                        );
                      })()}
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

      {/* KPI bar con codificación cromática limpia */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-2xl bg-navy-light border border-ivory/15 p-4 flex items-center justify-between shadow-sm">
          <div>
            <p className="text-xs font-bold text-amber-400 uppercase tracking-wide">Nuevos</p>
            <p className="text-2xl font-extrabold text-ivory tabular-nums mt-0.5">{pendingOrders.length}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center shadow-sm shrink-0">
            <Bell className="w-5 h-5" />
          </div>
        </div>
        <div className="rounded-2xl bg-navy-light border border-ivory/15 p-4 flex items-center justify-between shadow-sm">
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
        <div className="rounded-2xl bg-navy-light border border-ivory/15 p-4 flex items-center justify-between shadow-sm">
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
      {/* Portal menú Acciones por tarjeta de pedido */}
      {orderActionMenu && typeof document !== 'undefined' && createPortal(
        <>
          <div className="fixed inset-0 z-[65]" onClick={() => setOrderActionMenu(null)} />
          <div
            style={{ top: orderActionMenu.top, left: orderActionMenu.left }}
            className="fixed z-[66] w-[224px] rounded-xl bg-navy-light border border-ivory/15 shadow-2xl p-1.5 space-y-0.5"
          >
            <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-ivory/45 truncate">
              Pedido #{String(orderActionMenu.order.orderNumber).padStart(3, '0')} · {ORDER_STATUS_LABEL[orderActionMenu.order.status]}
            </div>
            {orderActionMenu.order.status !== 'CANCELLED' && orderActionMenu.order.status !== 'DELIVERED' && (
              <button
                type="button"
                onClick={() => {
                  const target = orderActionMenu.order;
                  setOrderActionMenu(null);
                  openEditOrderModal(target);
                }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left text-xs font-semibold text-ivory hover:bg-white/10 transition-colors"
              >
                <Pencil className="w-3.5 h-3.5 text-gold shrink-0" />
                Modificar pedido
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                const target = orderActionMenu.order;
                setOrderActionMenu(null);
                handlePrintOrderClick(target);
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left text-xs font-semibold text-ivory hover:bg-white/10 transition-colors"
            >
              <Printer className="w-3.5 h-3.5 text-ivory/75 shrink-0" />
              Imprimir ticket
            </button>
            <button
              type="button"
              onClick={() => {
                const target = orderActionMenu.order;
                setOrderActionMenu(null);
                handleSaveOrderPdf(target);
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left text-xs font-semibold text-ivory hover:bg-white/10 transition-colors"
            >
              <FileDown className="w-3.5 h-3.5 text-gold shrink-0" />
              {isOrderPdfSaved(orderActionMenu.order) ? 'Actualizar PDF en carpeta' : 'Guardar PDF en carpeta'}
            </button>
            {deliveryEnabled && orderActionMenu.order.orderType === 'DELIVERY' && orderActionMenu.order.status !== 'CANCELLED' && (
              <>
                {shippingProvider !== 'NONE' && !orderActionMenu.order.shippingExternalId && (
                  <button
                    type="button"
                    disabled={dispatchingId === orderActionMenu.order.id}
                    onClick={() => {
                      const target = orderActionMenu.order;
                      setOrderActionMenu(null);
                      handleAutoDispatch(target);
                    }}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left text-xs font-semibold text-gold hover:bg-gold/10 transition-colors"
                  >
                    <Truck className="w-3.5 h-3.5 shrink-0" />
                    Despachar {shippingProvider === 'ZIPPIN' ? 'Zippin' : 'Envíopack'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const target = orderActionMenu.order;
                    setOrderActionMenu(null);
                    openTrackingModal(target);
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left text-xs font-semibold text-sky-300 hover:bg-sky-500/15 transition-colors"
                >
                  <Truck className="w-3.5 h-3.5 shrink-0" />
                  {orderActionMenu.order.trackingNumber ? 'Ver seguimiento' : 'Cargar guía'}
                </button>
              </>
            )}
            {orderActionMenu.order.status !== 'DELIVERED' && orderActionMenu.order.status !== 'CANCELLED' && (
              <>
                <div className="my-1 border-t border-ivory/10" />
                <button
                  type="button"
                  onClick={() => {
                    const target = orderActionMenu.order;
                    setOrderActionMenu(null);
                    setCancelReason('');
                    setCancelConfirmOrder(target);
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left text-xs font-semibold text-red-400 hover:bg-red-500/15 transition-colors"
                >
                  <XCircle className="w-3.5 h-3.5 shrink-0" />
                  Cancelar pedido
                </button>
              </>
            )}
            {isAdminUser && (orderActionMenu.order.status === 'DELIVERED' || orderActionMenu.order.status === 'CANCELLED') && (
              <>
                <div className="my-1 border-t border-ivory/10" />
                <button
                  type="button"
                  onClick={async () => {
                    const target = orderActionMenu.order;
                    setOrderActionMenu(null);
                    const ok = await confirmDialog({
                      title: `Eliminar Pedido #${target.orderNumber}`,
                      message: `¿Querés eliminar definitivamente el Pedido #${target.orderNumber} (${target.customerName || 'Cliente'}) de la lista de pedidos?`,
                      confirmLabel: 'Eliminar',
                    });
                    if (!ok) return;
                    try {
                      await api.delete(`/menu/orders/${target.id}`);
                      toast.success(`Pedido #${target.orderNumber} eliminado`);
                      await loadOrders(true);
                    } catch (err: any) {
                      toast.error(err?.response?.data?.error ?? 'No se pudo eliminar el pedido');
                    }
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left text-xs font-semibold text-red-400 hover:bg-red-500/15 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5 shrink-0" />
                  Eliminar pedido
                </button>
              </>
            )}
          </div>
        </>,
        document.getElementById('tenant-dashboard-root') ?? document.body,
      )}

      {/* Modal Modificar Pedido — abre el modal completo de Nuevo Pedido precargado */}
      {editingOrder && (
        <ClientQuickOrderModal
          client={{
            id: editingOrder.clientId || editingOrder.id,
            name: editingOrder.customerName || `Pedido #${editingOrder.orderNumber}`,
            phone: editingOrder.customerPhone ?? null,
            address: editingOrder.deliveryAddress ?? null,
          }}
          lockedRoute={
            editingOrder.routeId
              ? {
                  id: editingOrder.routeId,
                  name: editingOrder.routeName || availableRoutes.find((r) => r.id === editingOrder.routeId)?.name || 'Ruta',
                }
              : null
          }
          editingOrder={{
            id: editingOrder.id,
            orderNumber: editingOrder.orderNumber,
            notes: editingOrder.notes ?? null,
            items: editingOrder.items.map((it) => ({
              productId: it.productId,
              name: it.name,
              quantity: Number(it.quantity),
              unitPrice: Number(it.unitPrice),
              unit: it.unit,
              sellByPieceVariableWeight: it.sellByPieceVariableWeight,
            })),
          }}
          onClose={() => setEditingOrder(null)}
          onSuccess={() => {
            setEditingOrder(null);
            void loadOrders(true);
          }}
        />
      )}

      {logisticsRoute && (
        <RouteLogisticsModal
          routeId={logisticsRoute.id}
          routeName={logisticsRoute.name}
          initialBatchId={logisticsRoute.batchId}
          availableRoutes={routesWithPendingOrders}
          onChangeRoute={(next) => setLogisticsRoute(next)}
          initialDateFrom={dateFrom}
          initialDateTo={dateTo}
          storeName={tenant?.name ?? 'Comercio'}
          isAdmin={isAdminUser}
          initialTab="weigh"
          onClose={() => setLogisticsRoute(null)}
          onUpdated={() => loadOrders(true)}
        />
      )}

      {docsHistoryOpen && (
        <OrderDocumentsHistoryModal onClose={() => setDocsHistoryOpen(false)} />
      )}

      {collectOrder && (
        <RouteCollectModal
          orderId={collectOrder.id}
          stop={{
            id: collectOrder.id,
            label: collectOrder.customerName || `Pedido #${collectOrder.orderNumber}`,
            clientId: collectOrder.clientId ?? null,
            amountToCollect: collectOrder.total,
            orderMeta: {
              orderNumber: collectOrder.orderNumber,
              total: Number(collectOrder.total),
              items: collectOrder.items.map((it) => ({
                name: it.name,
                quantity: Number(it.quantity),
                subtotal: Number(it.subtotal),
              })),
              saleId: collectOrder.saleId ?? null,
            },
          }}
          disabledPaymentMethods={tenant?.disabledPaymentMethods ?? []}
          driverReport={collectOrder.driverCollectionReport ?? null}
          onClose={() => setCollectOrder(null)}
          onCollected={() => {
            setCollectOrder(null);
            void loadOrders(true);
          }}
        />
      )}

      {viewingBatchSheet && (
        <div
          className="fixed inset-0 z-[110] bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
          onClick={() => setViewingBatchSheet(null)}
        >
          <div
            className="w-full max-w-3xl max-h-[90dvh] rounded-2xl bg-navy-light border border-ivory/20 shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-ivory/10 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-bold text-ivory truncate">{viewingBatchSheet.name}</p>
                {viewingBatchSheet.uploadedBy && (
                  <p className="text-[11px] text-ivory/55">
                    Subida por {viewingBatchSheet.uploadedBy}
                    {viewingBatchSheet.uploadedAt ? ` · ${new Date(viewingBatchSheet.uploadedAt).toLocaleString('es-AR')}` : ''}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={viewingBatchSheet.url}
                  download={viewingBatchSheet.name}
                  className="px-3 py-1.5 rounded-lg bg-gold text-navy text-xs font-extrabold"
                >
                  Descargar
                </a>
                <button
                  type="button"
                  onClick={() => setViewingBatchSheet(null)}
                  className="p-1.5 rounded-lg text-ivory/60 hover:text-ivory hover:bg-white/10"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto p-4 bg-navy/60 flex items-center justify-center">
              {viewingBatchSheet.mime.startsWith('image/') ? (
                <img src={viewingBatchSheet.url} alt={viewingBatchSheet.name} className="max-w-full max-h-[75dvh] rounded-lg object-contain" />
              ) : (
                <iframe src={viewingBatchSheet.url} title={viewingBatchSheet.name} className="w-full h-[75dvh] rounded-lg bg-white" />
              )}
            </div>
          </div>
        </div>
      )}

      {docConfirmOrder && (
        <div className="fixed inset-0 z-[105] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <div className="w-full max-w-md rounded-2xl bg-navy-light border border-gold/25 shadow-2xl p-4 sm:p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-bold text-ivory">
                  Confirmar Pedido #{docConfirmOrder.orderNumber}
                </h3>
                <p className="text-xs text-ivory/55 truncate">
                  {docConfirmOrder.customerName || 'Consumidor Final'} · {fmtARS(docConfirmOrder.total)}
                </p>
              </div>
              <button
                type="button"
                disabled={docConfirmBusy}
                onClick={() => setDocConfirmOrder(null)}
                className="p-1.5 rounded-lg text-ivory/50 hover:text-ivory hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                disabled={docConfirmBusy}
                onClick={() => void handleConfirmOrderDocument(docConfirmOrder, 'PROFORMA')}
                className="w-full text-left p-3.5 rounded-xl bg-navy/60 hover:bg-navy border border-ivory/15 hover:border-gold/45 transition-colors space-y-1 disabled:opacity-50"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-ivory flex items-center gap-1.5">
                    <FileText className="w-4 h-4 text-gold" /> Emitir Prefactura / Proforma (sin ARCA)
                  </span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-sky-500/15 text-sky-400">
                    /proformas
                  </span>
                </div>
                <p className="text-[11px] text-ivory/55">
                  Confirma el pedido, imprime el comprobante no fiscal y guarda el PDF en tu carpeta local.
                </p>
              </button>

              {subscription?.hasBilling && (
                <div className="p-3.5 rounded-xl bg-navy/60 border border-ivory/15 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-ivory flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" /> Facturar en ARCA (Oficial con CAE)
                    </span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-400">
                      /facturas
                    </span>
                  </div>
                  <div className={`grid gap-1.5 ${allowedOrderArcaTypes.length === 1 ? 'grid-cols-1' : allowedOrderArcaTypes.length === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}>
                    {allowedOrderArcaTypes.map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setDocArcaType(t)}
                        className={`py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                          docArcaType === t
                            ? 'bg-gold text-navy border-gold'
                            : 'bg-white/5 border-ivory/15 text-ivory/75 hover:text-ivory'
                        }`}
                      >
                        {t.replace('AFIP_', 'Factura ')}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    disabled={docConfirmBusy}
                    onClick={() => void handleConfirmOrderDocument(docConfirmOrder, 'ARCA')}
                    className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold disabled:opacity-50"
                  >
                    {docConfirmBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Printer className="w-3.5 h-3.5" />}
                    Confirmar y Emitir {docArcaType.replace('AFIP_', 'Factura ')}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
