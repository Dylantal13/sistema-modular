'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  Route as RouteIcon, Plus, MapPin, Navigation, Compass, CheckCircle2, Clock,
  Trash2, Copy, ArrowUp, ArrowDown, MessageCircle, ShoppingBag,
  Users, Layers, X, Loader2, ExternalLink, Map as MapIcon, ShoppingCart, Package,
  Bookmark, AlertTriangle, Pencil, Check, Search, Play, Bell, Smartphone,
  ChevronDown, ChevronUp, FileText, Flag, HelpCircle, Minus, Building2, ArrowRight,
} from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { usePwa } from '@/context/PwaContext';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { confirmDialog } from '@/components/ui/ConfirmDialog';

const PriceListsModal = dynamic(() => import('@/components/inventory/PriceListsModal'), { ssr: false });
const RouteLogisticsModal = dynamic(() => import('@/components/routes/RouteLogisticsModal'), { ssr: false });

interface RouteStop {
  id: string;
  sortOrder: number;
  stopType: 'DELIVERY' | 'VISIT';
  status: 'PENDING' | 'COMPLETED' | 'SKIPPED' | 'FAILED';
  clientId?: string | null;
  orderId?: string | null;
  priceListId?: string | null;
  priceListName?: string | null;
  label: string;
  address: string;
  phone?: string | null;
  lat?: number | null;
  lng?: number | null;
  amountToCollect?: string | number | null;
  notes?: string | null;
  completedAt?: string | null;
  orderMeta?: {
    orderNumber: number;
    total: number;
    items: Array<{ name: string; quantity: number; subtotal: number }>;
    saleId: string | null;
    document: { id: string; docType: string; invoiceNumber: number | null; cae: string | null } | null;
  } | null;
}

interface DeliveryRoute {
  id: string;
  name: string;
  scheduledDate?: string | null;
  isTemplate: boolean;
  status: 'PLANNED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
  assignedUserId?: string | null;
  assignedName?: string | null;
  priceListId?: string | null;
  priceListName?: string | null;
  originAddress?: string | null;
  notes?: string | null;
  createdAt: string;
  stops: RouteStop[];
}

interface PendingOrder {
  id: string;
  orderNumber: number;
  orderType: string;
  status: string;
  customerName: string | null;
  customerPhone: string | null;
  deliveryAddress: string | null;
  deliveryNotes: string | null;
  total: string;
  saleId: string | null;
}

interface ClientOpt {
  id: string;
  name: string;
  phone: string | null;
  address?: string | null;
}

interface EmployeeOpt {
  id: string;
  name: string;
}

interface PriceListOpt {
  id: string;
  name: string;
  type?: string;
  adjustmentPct: string | number;
  baseSource?: 'PRICE' | 'COST';
}

interface ProductOpt {
  id: string;
  name: string;
  sku?: string | null;
  price: string;
  costPrice?: string | null;
  unit?: string;
  stock?: number;
  tenantId?: string;
  tenant?: { name: string } | null;
  priceEntries?: Array<{ priceListId: string; price: string; marginPct?: string | number | null }>;
}

interface PresaleCartItem {
  productId: string;
  name: string;
  sku?: string | null;
  quantity: number;
  unitPrice: number;
}

const ROUTE_STATUS = {
  PLANNED:     { label: 'Planificada', cls: 'bg-sky-500/15 text-sky-300 border-sky-500/35' },
  IN_PROGRESS: { label: 'En curso',    cls: 'bg-amber-500/15 text-amber-300 border-amber-500/35' },
  COMPLETED:   { label: 'Completada',  cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35' },
  CANCELLED:   { label: 'Cancelada',   cls: 'bg-rose-500/15 text-rose-300 border-rose-500/35' },
};

const fmtARS = (n: number | string) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(Number(n || 0));

function hasValidAddress(address?: string | null): boolean {
  const clean = (address ?? '').trim();
  if (clean.length < 5) return false;
  return !/^sin direcci/i.test(clean) && !/^retiro \/ direcci/i.test(clean);
}

function buildGoogleMapsStopUrl(address: string, lat?: number | null, lng?: number | null): string {
  const dest = lat != null && lng != null ? `${lat},${lng}` : address;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(dest)}&travelmode=driving`;
}

function buildGoogleMapsFullRouteUrl(stops: RouteStop[], originAddress?: string | null): string | null {
  const valid = stops.filter((s) => hasValidAddress(s.address));
  const activeStops = valid.filter((s) => s.status !== 'COMPLETED');
  const list = activeStops.length > 0 ? activeStops : valid;
  if (list.length === 0) return null;

  const toPoint = (s: RouteStop) => (s.lat != null && s.lng != null ? `${s.lat},${s.lng}` : s.address);
  const chunk = list.slice(0, 10);
  const destination = toPoint(chunk[chunk.length - 1]);
  const waypoints = chunk.slice(0, -1).map(toPoint);

  const params = new URLSearchParams({ api: '1', destination, travelmode: 'driving' });
  if (originAddress?.trim()) params.set('origin', originAddress.trim());
  if (waypoints.length > 0) params.set('waypoints', waypoints.join('|'));
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

function buildGoogleMapsEmbedUrl(address: string, lat?: number | null, lng?: number | null): string {
  const q = lat != null && lng != null ? `${lat},${lng}` : address;
  return `https://maps.google.com/maps?q=${encodeURIComponent(q)}&t=&z=16&ie=UTF8&iwloc=&output=embed`;
}

function buildWhatsAppStopUrl(stop: RouteStop, tenantName: string): { url: string; label: string; isReceipt: boolean } | null {
  const digits = (stop.phone ?? '').replace(/\D/g, '');
  if (digits.length < 6) return null;
  const waNum = digits.startsWith('54') ? digits : `549${digits.replace(/^0+/, '')}`;

  if (stop.orderMeta) {
    const doc = stop.orderMeta.document;
    const docNames: Record<string, string> = {
      AFIP_A: 'Factura A', AFIP_B: 'Factura B', AFIP_C: 'Factura C',
      REMITO: 'Remito', MANUAL: 'Factura Interna',
    };
    const docTitle = doc
      ? `${docNames[doc.docType] ?? doc.docType} #${String(doc.invoiceNumber ?? 0).padStart(6, '0')}`
      : `Remito de Entrega · Pedido #${String(stop.orderMeta.orderNumber).padStart(3, '0')}`;
    const itemsText = stop.orderMeta.items
      .slice(0, 12)
      .map((it) => `• ${it.quantity}× ${it.name} — ${fmtARS(it.subtotal)}`)
      .join('\n');
    const lines = [
      `*${tenantName}*`,
      `*${docTitle}*`,
      doc?.cae ? `CAE: ${doc.cae}` : null,
      `Cliente: ${stop.label}`,
      hasValidAddress(stop.address) ? `Dirección: ${stop.address}` : null,
      itemsText ? `\n${itemsText}` : null,
      `\n*Total: ${fmtARS(stop.orderMeta.total)}*`,
      Number(stop.amountToCollect ?? 0) > 0 ? `Saldo a abonar contra entrega: ${fmtARS(stop.amountToCollect!)}` : null,
      '\n¡Gracias por tu compra!',
    ].filter(Boolean).join('\n');

    return {
      url: `https://wa.me/${waNum}?text=${encodeURIComponent(lines)}`,
      label: doc ? 'Factura WA' : 'Remito WA',
      isReceipt: true,
    };
  }

  const msg = `¡Hola ${stop.label}! Te escribimos de *${tenantName}*, estamos pasando por tu zona${hasValidAddress(stop.address) ? ` (${stop.address})` : ''}.`;
  return {
    url: `https://wa.me/${waNum}?text=${encodeURIComponent(msg)}`,
    label: 'WhatsApp',
    isReceipt: false,
  };
}

async function sendRouteBarNotification(route: DeliveryRoute, stop: RouteStop | null, stopNumber: number, isIOS: boolean) {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;

  const title = stop
    ? `Parada ${stopNumber}/${route.stops.length} · ${stop.label}`
    : `Ruta completada · ${route.name}`;
  const body = stop
    ? `${hasValidAddress(stop.address) ? stop.address : 'Sin dirección'}${Number(stop.amountToCollect ?? 0) > 0 ? ` · Cobrar ${fmtARS(stop.amountToCollect!)}` : ''}`
    : 'Todas las paradas de la ruta fueron completadas.';

  const baseOpts: NotificationOptions & { actions?: Array<{ action: string; title: string }>; renotify?: boolean } = {
    body,
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: `prisma-route-${route.id}`,
    renotify: true,
    requireInteraction: Boolean(stop),
    data: {
      kind: 'route-stop',
      routeId: route.id,
      stopId: stop?.id ?? '',
    },
  };

  if (stop && !isIOS) {
    baseOpts.actions = [
      { action: 'complete-stop', title: '✓ Completada' },
      { action: 'open', title: 'Abrir ruta' },
    ];
  }

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.ready;
      try {
        await reg.showNotification(title, baseOpts);
        return true;
      } catch {
        // Fallback si el navegador no soporta `actions` (ej. iOS Safari)
        const { actions: _omit, ...iosSafe } = baseOpts;
        await reg.showNotification(title, iosSafe);
        return true;
      }
    }
    new Notification(title, { body, tag: baseOpts.tag });
    return true;
  } catch {
    return false;
  }
}

export default function RutasPage() {
  const router = useRouter();
  const { subscription, tenant, user } = useAuth();
  const { isInstalled, isIOS, promptInstall, setShowIosGuide } = usePwa();

  const [routes, setRoutes] = useState<DeliveryRoute[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [focusedStopId, setFocusedStopId] = useState<string | null>(null);
  const [expandedStopId, setExpandedStopId] = useState<string | null>(null);
  const [mobileMapOpen, setMobileMapOpen] = useState(false);
  const [filterTab, setFilterTab] = useState<'active' | 'templates' | 'completed'>('active');
  const [loading, setLoading] = useState(true);
  const [dismissPwaBanner, setDismissPwaBanner] = useState(false);

  // Aux data
  const [employees, setEmployees] = useState<EmployeeOpt[]>([]);
  const [priceLists, setPriceLists] = useState<PriceListOpt[]>([]);
  const [clients, setClients] = useState<ClientOpt[]>([]);
  const [pendingOrders, setPendingOrders] = useState<PendingOrder[]>([]);
  const [products, setProducts] = useState<ProductOpt[]>([]);

  // Create route modal + PriceListsModal shortcut
  const [createOpen, setCreateOpen] = useState(false);
  const [priceListsModalOpen, setPriceListsModalOpen] = useState(false);
  const [logisticsModalOpen, setLogisticsModalOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDate, setNewDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [newIsTemplate, setNewIsTemplate] = useState(false);
  const [newAssignedId, setNewAssignedId] = useState('');
  const [newPriceListId, setNewPriceListId] = useState('');
  const [newOrigin, setNewOrigin] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [savingRoute, setSavingRoute] = useState(false);

  // Add stops modal
  const [addStopOpen, setAddStopOpen] = useState(false);
  const [addStopTab, setAddStopTab] = useState<'orders' | 'clients' | 'manual'>('orders');
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [clientSearch, setClientSearch] = useState('');
  const [pendingClientPrompt, setPendingClientPrompt] = useState<{ cli: ClientOpt; address: string } | null>(null);
  const [manualLabel, setManualLabel] = useState('');
  const [manualAddress, setManualAddress] = useState('');
  const [manualPhone, setManualPhone] = useState('');
  const [manualAmount, setManualAmount] = useState('');
  const [manualNotes, setManualNotes] = useState('');
  const [addingStops, setAddingStops] = useState(false);

  // Inline address editor on a stop
  const [editingAddrStopId, setEditingAddrStopId] = useState<string | null>(null);
  const [editingAddrValue, setEditingAddrValue] = useState('');
  const [savingAddr, setSavingAddr] = useState(false);

  // Inline route name editor
  const [editingNameRouteId, setEditingNameRouteId] = useState<string | null>(null);
  const [editingNameValue, setEditingNameValue] = useState('');
  const [savingRouteName, setSavingRouteName] = useState(false);

  // Optimizer + Price List preview
  const [optimizing, setOptimizing] = useState(false);
  const [lastOptimizedKm, setLastOptimizedKm] = useState<number | null>(null);
  const [priceListPreviewId, setPriceListPreviewId] = useState<string | null>(null);
  const [priceListSearch, setPriceListSearch] = useState('');

  // Modal de Preventa (tomar pedido en cualquier parada) + borradores persistentes en localStorage
  const [presaleStop, setPresaleStop] = useState<RouteStop | null>(null);
  const [presalePriceListId, setPresalePriceListId] = useState('');
  const [presaleQuery, setPresaleQuery] = useState('');
  const [presaleCart, setPresaleCart] = useState<PresaleCartItem[]>([]);
  const [presaleNotes, setPresaleNotes] = useState('');
  const [savingPresale, setSavingPresale] = useState(false);
  const [presaleMobileTab, setPresaleMobileTab] = useState<'catalog' | 'cart'>('catalog');
  const [presaleHelpOpen, setPresaleHelpOpen] = useState(false);
  const [presaleDrafts, setPresaleDrafts] = useState<
    Record<string, { cart: PresaleCartItem[]; priceListId: string; notes: string; updatedAt: number }>
  >({});

  const presaleDraftStorageKey = tenant?.id ? `sm_route_presale_drafts:${tenant.id}` : null;

  useEffect(() => {
    if (!presaleDraftStorageKey || typeof window === 'undefined') return;
    try {
      const raw = window.localStorage.getItem(presaleDraftStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') setPresaleDrafts(parsed);
      }
    } catch { /* ignore corrupt draft */ }
  }, [presaleDraftStorageKey]);

  const persistPresaleDrafts = useCallback(
    (next: Record<string, { cart: PresaleCartItem[]; priceListId: string; notes: string; updatedAt: number }>) => {
      setPresaleDrafts(next);
      if (!presaleDraftStorageKey || typeof window === 'undefined') return;
      try {
        if (Object.keys(next).length === 0) window.localStorage.removeItem(presaleDraftStorageKey);
        else window.localStorage.setItem(presaleDraftStorageKey, JSON.stringify(next));
      } catch { /* ignore quota */ }
    },
    [presaleDraftStorageKey],
  );

  const clearStopDraft = useCallback(
    (stopId: string) => {
      setPresaleDrafts((prev) => {
        if (!(stopId in prev)) return prev;
        const copy = { ...prev };
        delete copy[stopId];
        if (presaleDraftStorageKey && typeof window !== 'undefined') {
          try {
            if (Object.keys(copy).length === 0) window.localStorage.removeItem(presaleDraftStorageKey);
            else window.localStorage.setItem(presaleDraftStorageKey, JSON.stringify(copy));
          } catch { /* ignore */ }
        }
        return copy;
      });
    },
    [presaleDraftStorageKey],
  );

  const routesRef = useRef<DeliveryRoute[]>([]);
  routesRef.current = routes;

  const loadAll = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [rRes, eRes, plRes, cRes, oRes, prRes] = await Promise.all([
        api.get<DeliveryRoute[]>('/routes'),
        api.get<EmployeeOpt[]>('/employees').catch(() => ({ data: [] })),
        api.get<PriceListOpt[]>('/price-lists').catch(() => ({ data: [] })),
        api.get<{ clients?: ClientOpt[] }>('/clients?limit=100').catch(() => ({ data: { clients: [] } })),
        api.get<PendingOrder[]>('/routes/pending-orders').catch(() => ({ data: [] })),
        api.get<ProductOpt[]>('/products?lite=true').catch(() => ({ data: [] })),
      ]);
      const list = Array.isArray(rRes.data) ? rRes.data : [];
      setRoutes(list);
      setEmployees(Array.isArray(eRes.data) ? eRes.data : []);
      setPriceLists(Array.isArray(plRes.data) ? plRes.data : []);
      setClients(Array.isArray(cRes.data?.clients) ? cRes.data.clients : []);
      setPendingOrders(Array.isArray(oRes.data) ? oRes.data : []);
      setProducts(Array.isArray(prRes.data) ? prRes.data : []);
      setSelectedId((prev) => (prev && list.some((r) => r.id === prev) ? prev : null));
    } catch {
      toast.error('No se pudieron cargar las rutas');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadAll(); }, [loadAll]);

  const filteredRoutes = useMemo(() => {
    return routes.filter((r) => {
      if (filterTab === 'templates') return r.isTemplate;
      if (filterTab === 'completed') return !r.isTemplate && (r.status === 'COMPLETED' || r.status === 'CANCELLED');
      return !r.isTemplate && r.status !== 'COMPLETED' && r.status !== 'CANCELLED';
    });
  }, [routes, filterTab]);

  const selectedRoute = useMemo(
    () => (selectedId ? routes.find((r) => r.id === selectedId) ?? null : null),
    [routes, selectedId],
  );

  const nextPendingStop = useMemo(
    () => selectedRoute?.stops.find((s) => s.status !== 'COMPLETED') ?? null,
    [selectedRoute],
  );

  const focusedStop = useMemo(() => {
    if (!selectedRoute) return null;
    if (focusedStopId) {
      const found = selectedRoute.stops.find((s) => s.id === focusedStopId);
      if (found) return found;
    }
    return nextPendingStop ?? selectedRoute.stops[0] ?? null;
  }, [selectedRoute, focusedStopId, nextPendingStop]);

  const missingAddressStops = useMemo(
    () => selectedRoute?.stops.filter((s) => !hasValidAddress(s.address)) ?? [],
    [selectedRoute],
  );

  const totalToCollect = useMemo(
    () =>
      (selectedRoute?.stops ?? [])
        .filter((s) => s.status !== 'COMPLETED')
        .reduce((acc, s) => acc + Number(s.amountToCollect ?? 0), 0),
    [selectedRoute],
  );

  const handleStopStatusByIds = useCallback(async (routeId: string, stopId: string, status: RouteStop['status']) => {
    const prevRoutes = routesRef.current;
    let updatedRouteSnapshot: DeliveryRoute | null = null;
    let targetStop: RouteStop | null = null;

    // Actualización optimista 0 ms
    setRoutes((prev) =>
      prev.map((r) => {
        if (r.id !== routeId) return r;
        const nextStops = r.stops.map((s) => {
          if (s.id !== stopId) return s;
          targetStop = s;
          return { ...s, status, completedAt: status === 'COMPLETED' ? new Date().toISOString() : null };
        });
        updatedRouteSnapshot = { ...r, stops: nextStops };
        return updatedRouteSnapshot;
      }),
    );

    // Si la ruta está EN CURSO, actualizar la notificación y el foco al instante
    const snap = updatedRouteSnapshot as DeliveryRoute | null;
    const stopSnap = targetStop as RouteStop | null;
    if (status === 'COMPLETED' && stopSnap?.orderId) {
      toast.success('Parada completada y Pedido marcado como Entregado');
    }
    if (snap && snap.status === 'IN_PROGRESS') {
      const nextPendingIdx = snap.stops.findIndex((s) => s.status !== 'COMPLETED');
      if (nextPendingIdx >= 0) {
        const nextStop = snap.stops[nextPendingIdx];
        setFocusedStopId(nextStop.id);
        sendRouteBarNotification(snap, nextStop, nextPendingIdx + 1, isIOS);
      } else {
        setRoutes((prev) => prev.map((r) => (r.id === routeId ? { ...r, status: 'COMPLETED' } : r)));
        api.patch(`/routes/${routeId}`, { status: 'COMPLETED' }).catch(() => {});
        sendRouteBarNotification(snap, null, snap.stops.length, isIOS);
        toast.success('¡Todas las paradas completadas! Ruta finalizada.');
      }
    }

    try {
      const { data } = await api.patch<RouteStop>(`/routes/${routeId}/stops/${stopId}`, { status });
      setRoutes((prev) =>
        prev.map((r) =>
          r.id === routeId
            ? { ...r, stops: r.stops.map((s) => (s.id === stopId ? { ...s, ...data } : s)) }
            : r,
        ),
      );
    } catch {
      setRoutes(prevRoutes);
      toast.error('No se pudo actualizar la parada');
    }
  }, [isIOS]);

  // Escuchar acciones desde la barra de notificaciones (Service Worker: Android action / iOS tap)
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const onSwMessage = (event: MessageEvent) => {
      const msg = event.data;
      if (!msg?.type) return;
      if (msg.type === 'ROUTE_COMPLETE_STOP' && msg.routeId && msg.stopId) {
        handleStopStatusByIds(msg.routeId, msg.stopId, 'COMPLETED');
      } else if (msg.type === 'ROUTE_FOCUS_STOP' && msg.routeId) {
        setSelectedId(msg.routeId);
        if (msg.stopId) setFocusedStopId(msg.stopId);
      }
    };
    navigator.serviceWorker.addEventListener('message', onSwMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onSwMessage);
  }, [handleStopStatusByIds]);

  // Leer deep-link si la PWA se abrió desde una notificación cerrada
  useEffect(() => {
    if (typeof window === 'undefined' || routes.length === 0) return;
    const sp = new URLSearchParams(window.location.search);
    const rId = sp.get('routeId');
    const sId = sp.get('stopId');
    const completeStopId = sp.get('completeStop');
    if (rId && routes.some((r) => r.id === rId)) {
      setSelectedId(rId);
      if (sId) setFocusedStopId(sId);
      if (completeStopId) {
        handleStopStatusByIds(rId, completeStopId, 'COMPLETED');
      }
      window.history.replaceState({}, '', '/rutas');
    }
  }, [routes, handleStopStatusByIds]);

  const handleStartRoute = async () => {
    if (!selectedRoute) return;
    if (selectedRoute.stops.length === 0) {
      toast.error('Agregá al menos una parada antes de iniciar la ruta');
      return;
    }

    // Cambiar estado a IN_PROGRESS de forma optimista (0 ms)
    let activeRoute = selectedRoute;
    if (selectedRoute.status !== 'IN_PROGRESS') {
      const prevRoutes = routesRef.current;
      activeRoute = { ...selectedRoute, status: 'IN_PROGRESS' };
      setRoutes((prev) => prev.map((r) => (r.id === selectedRoute.id ? activeRoute : r)));
      api.patch<DeliveryRoute>(`/routes/${selectedRoute.id}`, { status: 'IN_PROGRESS' }).catch(() => {
        setRoutes(prevRoutes);
        toast.error('No se pudo iniciar la ruta');
      });
    }

    const firstPendingIdx = activeRoute.stops.findIndex((s) => s.status !== 'COMPLETED');
    const firstPending = firstPendingIdx >= 0 ? activeRoute.stops[firstPendingIdx] : null;
    if (firstPending) setFocusedStopId(firstPending.id);

    // Notificación en la barra del celular (requiere PWA instalada en iOS)
    if (isIOS && !isInstalled) {
      setShowIosGuide(true);
      toast.info('Ruta iniciada. Para recibir las notificaciones en la barra de tu iPhone, instalá la WebApp en Pantalla de inicio.');
      return;
    }

    if (typeof window !== 'undefined' && 'Notification' in window) {
      let perm = Notification.permission;
      if (perm === 'default') {
        try { perm = await Notification.requestPermission(); } catch { perm = 'denied'; }
      }
      if (perm === 'granted' && firstPending) {
        const sent = await sendRouteBarNotification(activeRoute, firstPending, firstPendingIdx + 1, isIOS);
        if (sent) {
          toast.success(
            isIOS
              ? 'Ruta iniciada · Notificación activa en la barra de tu iPhone'
              : 'Ruta iniciada · Podés marcar paradas directo desde la barra de notificaciones',
          );
          return;
        }
      } else if (perm === 'denied') {
        toast.info('Ruta iniciada (habilitá notificaciones en el navegador para ver las paradas en la barra del celular).');
        return;
      }
    }

    toast.success('Ruta iniciada');
  };

  const openCreateModal = () => {
    setNewName('');
    setNewDate(new Date().toISOString().slice(0, 10));
    setNewIsTemplate(filterTab === 'templates');
    setNewAssignedId('');
    setNewPriceListId(priceLists[0]?.id ?? '');
    setNewOrigin(tenant?.address ?? '');
    setNewNotes('');
    setCreateOpen(true);
  };

  const handleCreateRoute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) {
      toast.error('Ingresá un nombre para la ruta');
      return;
    }
    setSavingRoute(true);
    try {
      const emp = employees.find((u) => u.id === newAssignedId);
      const pl = priceLists.find((p) => p.id === newPriceListId);
      const { data } = await api.post<DeliveryRoute>('/routes', {
        name: newName.trim(),
        scheduledDate: newIsTemplate ? null : (newDate || null),
        isTemplate: newIsTemplate,
        assignedUserId: emp?.id ?? null,
        assignedName: emp?.name ?? null,
        priceListId: pl?.id ?? null,
        priceListName: pl?.name ?? null,
        originAddress: newOrigin.trim() || null,
        notes: newNotes.trim() || null,
      });
      setRoutes((prev) => [data, ...prev]);
      setSelectedId(data.id);
      setFilterTab(data.isTemplate ? 'templates' : 'active');
      setCreateOpen(false);
      toast.success(data.isTemplate ? 'Plantilla de ruta creada' : 'Ruta creada — ya podés sumar paradas');
    } catch {
      toast.error('No se pudo crear la ruta');
    } finally {
      setSavingRoute(false);
    }
  };

  const handleCloneRoute = async (route: DeliveryRoute) => {
    try {
      const { data } = await api.post<DeliveryRoute>(`/routes/${route.id}/clone`);
      setRoutes((prev) => [data, ...prev]);
      setFilterTab('active');
      setSelectedId(data.id);
      toast.success(`Ruta "${data.name}" creada para hoy`);
    } catch {
      toast.error('No se pudo duplicar la ruta');
    }
  };

  const handleUpdateRouteStatus = async (routeId: string, status: DeliveryRoute['status']) => {
    const prevRoutes = routesRef.current;
    // Optimistic 0 ms
    setRoutes((prev) => prev.map((r) => (r.id === routeId ? { ...r, status } : r)));
    try {
      await api.patch<DeliveryRoute>(`/routes/${routeId}`, { status });
    } catch {
      setRoutes(prevRoutes);
      toast.error('No se pudo actualizar el estado');
    }
  };

  const startEditingRouteName = (route: DeliveryRoute) => {
    setEditingNameRouteId(route.id);
    setEditingNameValue(route.name);
  };

  const handleSaveRouteName = async (route: DeliveryRoute) => {
    const trimmed = editingNameValue.trim();
    setEditingNameRouteId(null);
    if (!trimmed || trimmed === route.name) return;
    const prevRoutes = routesRef.current;
    // Optimistic 0 ms
    setRoutes((prev) => prev.map((r) => (r.id === route.id ? { ...r, name: trimmed } : r)));
    setSavingRouteName(true);
    try {
      await api.patch<DeliveryRoute>(`/routes/${route.id}`, { name: trimmed });
    } catch {
      setRoutes(prevRoutes);
      toast.error('No se pudo actualizar el nombre');
    } finally {
      setSavingRouteName(false);
    }
  };

  const handleUpdateRoutePriceList = async (routeId: string, priceListId: string) => {
    const chosen = priceLists.find((pl) => pl.id === priceListId) ?? null;
    const prevRoutes = routesRef.current;
    // Optimistic 0 ms
    setRoutes((prev) =>
      prev.map((r) =>
        r.id === routeId
          ? { ...r, priceListId: chosen ? chosen.id : null, priceListName: chosen ? chosen.name : null }
          : r,
      ),
    );
    try {
      await api.patch<DeliveryRoute>(`/routes/${routeId}`, {
        priceListId: chosen ? chosen.id : null,
        priceListName: chosen ? chosen.name : null,
      });
    } catch {
      setRoutes(prevRoutes);
      toast.error('No se pudo actualizar la lista de precios');
    }
  };

  const handleDeleteRoute = async (route: DeliveryRoute) => {
    const ok = await confirmDialog({
      title: 'Eliminar ruta',
      message: `¿Querés eliminar "${route.name}" y sus ${route.stops.length} paradas?`,
      confirmLabel: 'Eliminar',
      variant: 'danger',
    });
    if (!ok) return;
    const prevRoutes = routesRef.current;
    const prevSelected = selectedId;
    // Optimistic 0 ms
    setRoutes((prev) => prev.filter((r) => r.id !== route.id));
    if (selectedId === route.id) setSelectedId(null);
    toast.success('Ruta eliminada');
    try {
      await api.delete(`/routes/${route.id}`);
    } catch {
      setRoutes(prevRoutes);
      setSelectedId(prevSelected);
      toast.error('No se pudo eliminar la ruta');
    }
  };

  const handleAddSelectedOrders = async () => {
    if (!selectedRoute || selectedOrderIds.length === 0) return;
    setAddingStops(true);
    try {
      const chosen = pendingOrders.filter((o) => selectedOrderIds.includes(o.id));
      const { data } = await api.post<DeliveryRoute>(`/routes/${selectedRoute.id}/stops`, {
        stops: chosen.map((o) => ({
          stopType: 'DELIVERY',
          orderId: o.id,
          label: `${o.customerName || 'Cliente'} (Pedido #${String(o.orderNumber).padStart(3, '0')})`,
          address: o.deliveryAddress?.trim() || 'Sin dirección cargada',
          phone: o.customerPhone || null,
          amountToCollect: o.saleId ? null : Number(o.total),
          notes: o.deliveryNotes || null,
        })),
      });
      setRoutes((prev) => prev.map((r) => (r.id === selectedRoute.id ? data : r)));
      setSelectedOrderIds([]);
      setAddStopOpen(false);
      toast.success(`${chosen.length} pedido${chosen.length !== 1 ? 's' : ''} agregado${chosen.length !== 1 ? 's' : ''} al recorrido`);
    } catch {
      toast.error('No se pudieron importar los pedidos');
    } finally {
      setAddingStops(false);
    }
  };

  const submitClientStop = async (cli: ClientOpt, address: string) => {
    if (!selectedRoute) return;
    setAddingStops(true);
    try {
      const cleanAddr = address.trim();
      if (!hasValidAddress(cli.address) && hasValidAddress(cleanAddr)) {
        api.put(`/clients/${cli.id}`, { address: cleanAddr }).catch(() => {});
        setClients((prev) => prev.map((c) => (c.id === cli.id ? { ...c, address: cleanAddr } : c)));
      }
      const { data } = await api.post<DeliveryRoute>(`/routes/${selectedRoute.id}/stops`, {
        stops: [{
          stopType: 'VISIT',
          clientId: cli.id,
          label: cli.name,
          address: cleanAddr,
          phone: cli.phone || null,
        }],
      });
      setRoutes((prev) => prev.map((r) => (r.id === selectedRoute.id ? data : r)));
      setPendingClientPrompt(null);
      toast.success(`"${cli.name}" sumado al recorrido`);
    } catch {
      toast.error('No se pudo agregar el cliente');
    } finally {
      setAddingStops(false);
    }
  };

  const handleAddClientClick = (cli: ClientOpt) => {
    if (!hasValidAddress(cli.address)) {
      setPendingClientPrompt({ cli, address: '' });
      return;
    }
    submitClientStop(cli, cli.address!);
  };

  const handleAddManualStop = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRoute || !manualLabel.trim() || !hasValidAddress(manualAddress)) {
      toast.error('Completá el nombre y una dirección válida (calle, altura y localidad)');
      return;
    }
    setAddingStops(true);
    try {
      const { data } = await api.post<DeliveryRoute>(`/routes/${selectedRoute.id}/stops`, {
        stops: [{
          stopType: parseFloat(manualAmount) > 0 ? 'DELIVERY' : 'VISIT',
          label: manualLabel.trim(),
          address: manualAddress.trim(),
          phone: manualPhone.trim() || null,
          amountToCollect: parseFloat(manualAmount) > 0 ? parseFloat(manualAmount) : null,
          notes: manualNotes.trim() || null,
        }],
      });
      setRoutes((prev) => prev.map((r) => (r.id === selectedRoute.id ? data : r)));
      setManualLabel('');
      setManualAddress('');
      setManualPhone('');
      setManualAmount('');
      setManualNotes('');
      setAddStopOpen(false);
      toast.success('Parada agregada al recorrido');
    } catch {
      toast.error('No se pudo agregar la parada');
    } finally {
      setAddingStops(false);
    }
  };

  const handleSaveInlineAddress = async (stop: RouteStop) => {
    if (!selectedRoute) return;
    const clean = editingAddrValue.trim();
    if (!hasValidAddress(clean)) {
      toast.error('Ingresá una dirección válida (calle, altura y localidad)');
      return;
    }
    const routeId = selectedRoute.id;
    const prevRoutes = routesRef.current;
    // Optimistic 0 ms
    setRoutes((prev) =>
      prev.map((r) =>
        r.id === routeId
          ? { ...r, stops: r.stops.map((s) => (s.id === stop.id ? { ...s, address: clean, lat: null, lng: null } : s)) }
          : r,
      ),
    );
    if (stop.clientId) {
      setClients((prev) => prev.map((c) => (c.id === stop.clientId ? { ...c, address: clean } : c)));
    }
    setEditingAddrStopId(null);
    setFocusedStopId(stop.id);
    setSavingAddr(true);
    try {
      const { data } = await api.patch<RouteStop>(`/routes/${routeId}/stops/${stop.id}`, {
        address: clean,
      });
      setRoutes((prev) =>
        prev.map((r) =>
          r.id === routeId
            ? { ...r, stops: r.stops.map((s) => (s.id === stop.id ? { ...s, ...data } : s)) }
            : r,
        ),
      );
      toast.success('Dirección actualizada');
    } catch {
      setRoutes(prevRoutes);
      toast.error('No se pudo guardar la dirección');
    } finally {
      setSavingAddr(false);
    }
  };

  const handleMoveStop = async (stopId: string, dir: -1 | 1) => {
    if (!selectedRoute) return;
    const idx = selectedRoute.stops.findIndex((s) => s.id === stopId);
    const nextIdx = idx + dir;
    if (idx < 0 || nextIdx < 0 || nextIdx >= selectedRoute.stops.length) return;
    const reordered = [...selectedRoute.stops];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(nextIdx, 0, moved);
    setRoutes((prev) =>
      prev.map((r) => (r.id === selectedRoute.id ? { ...r, stops: reordered } : r)),
    );
    try {
      await api.patch(`/routes/${selectedRoute.id}/reorder`, {
        stopIds: reordered.map((s) => s.id),
      });
    } catch {
      loadAll(true);
    }
  };

  const handleDeleteStop = async (stopId: string) => {
    if (!selectedRoute) return;
    const routeId = selectedRoute.id;
    const prevRoutes = routesRef.current;
    // Optimistic 0 ms
    setRoutes((prev) =>
      prev.map((r) =>
        r.id === routeId
          ? { ...r, stops: r.stops.filter((s) => s.id !== stopId) }
          : r,
      ),
    );
    try {
      await api.delete(`/routes/${routeId}/stops/${stopId}`);
    } catch {
      setRoutes(prevRoutes);
      toast.error('No se pudo quitar la parada');
    }
  };

  const handleOptimizeRoute = async () => {
    if (!selectedRoute || selectedRoute.stops.length < 2) {
      toast.info('Agregá al menos 2 paradas para optimizar el recorrido');
      return;
    }
    if (missingAddressStops.length > 0) {
      toast.error(`Falta cargar la dirección de: ${missingAddressStops.map((s) => s.label).join(', ')}`);
      return;
    }
    setOptimizing(true);
    try {
      let originCoords: { originLat?: number; originLng?: number } = {};
      if (typeof navigator !== 'undefined' && navigator.geolocation) {
        try {
          const pos = await new Promise<GeolocationPosition>((resolve, reject) =>
            navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 3000 }),
          );
          originCoords = { originLat: pos.coords.latitude, originLng: pos.coords.longitude };
        } catch { /* fallback a dirección de origen */ }
      }

      const { data } = await api.post<{
        route: DeliveryRoute;
        optimizedCount: number;
        unresolvedCount: number;
        estimatedKm: number;
      }>(`/routes/${selectedRoute.id}/optimize`, {
        ...originCoords,
        originAddress: selectedRoute.originAddress || tenant?.address || undefined,
      });

      setRoutes((prev) => prev.map((r) => (r.id === selectedRoute.id ? data.route : r)));
      setLastOptimizedKm(data.estimatedKm);
      if (data.unresolvedCount > 0) {
        toast.info(`Se ubicaron ${data.optimizedCount} paradas (~${data.estimatedKm} km). ${data.unresolvedCount} dirección(es) no se encontraron: revisá calle, altura y localidad.`);
      } else {
        toast.success(`Ruta optimizada en el orden más corto (~${data.estimatedKm} km estimados)`);
      }
    } catch (err: unknown) {
      toast.error(
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
        'No se pudo optimizar la ruta',
      );
    } finally {
      setOptimizing(false);
    }
  };

  // ── Preventa en cualquier parada (con borrador persistente por parada) ──
  const openPresaleModal = (stop: RouteStop) => {
    const saved = presaleDrafts[stop.id];
    setPresaleStop(stop);
    setPresaleQuery('');
    setPresaleMobileTab('catalog');
    setPresaleHelpOpen(false);
    if (saved && (saved.cart.length > 0 || saved.notes.trim().length > 0)) {
      setPresalePriceListId(saved.priceListId || stop.priceListId || selectedRoute?.priceListId || '');
      setPresaleCart(saved.cart);
      setPresaleNotes(saved.notes);
    } else {
      setPresalePriceListId(stop.priceListId || selectedRoute?.priceListId || '');
      setPresaleCart([]);
      setPresaleNotes('');
    }
  };

  // Auto-guardar borrador en localStorage con debounce (250ms) para no frenar el tipeo
  useEffect(() => {
    if (!presaleStop) return;
    const stopId = presaleStop.id;
    const timer = window.setTimeout(() => {
      if (presaleCart.length === 0 && presaleNotes.trim() === '') {
        clearStopDraft(stopId);
        return;
      }
      persistPresaleDrafts({
        ...presaleDrafts,
        [stopId]: {
          cart: presaleCart,
          priceListId: presalePriceListId,
          notes: presaleNotes,
          updatedAt: Date.now(),
        },
      });
    }, 250);
    return () => window.clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presaleStop?.id, presaleCart, presalePriceListId, presaleNotes]);

  const filteredPresaleProducts = useMemo(() => {
    const q = presaleQuery.trim().toLowerCase();
    return products
      .filter((p) => !q || p.name.toLowerCase().includes(q) || (p.sku ?? '').toLowerCase().includes(q))
      .slice(0, 40);
  }, [products, presaleQuery]);

  const routeTabCounts = useMemo(() => {
    let active = 0;
    let templates = 0;
    let completed = 0;
    for (const r of routes) {
      if (r.isTemplate) templates++;
      else if (r.status === 'COMPLETED' || r.status === 'CANCELLED') completed++;
      else active++;
    }
    return { active, templates, completed };
  }, [routes]);

  const activePresaleList = useMemo(
    () => priceLists.find((p) => p.id === presalePriceListId) ?? null,
    [priceLists, presalePriceListId],
  );

  const computePriceForList = useCallback((prod: ProductOpt, pl: PriceListOpt | null) => {
    const rawPrice = Number(prod.price) || 0;
    if (!pl) return rawPrice;
    const useCost = pl.baseSource === 'COST' && prod.costPrice != null && Number(prod.costPrice) > 0;
    const base = useCost ? Number(prod.costPrice) : rawPrice;
    const ov = prod.priceEntries?.find((pe) => pe.priceListId === pl.id);
    if (ov && ov.marginPct !== null && ov.marginPct !== undefined && String(ov.marginPct).trim() !== '') {
      return Math.max(0, Math.round(base * (1 + Number(ov.marginPct) / 100)));
    }
    if (ov && Number(ov.price) > 0) {
      return Math.max(0, Math.round(Number(ov.price)));
    }
    const pct = Number(pl.adjustmentPct || 0);
    return Math.max(0, Math.round(base * (1 + pct / 100)));
  }, []);

  const computePresalePrice = useCallback(
    (prod: ProductOpt) => computePriceForList(prod, activePresaleList),
    [activePresaleList, computePriceForList],
  );

  useEffect(() => {
    if (!presaleStop || presaleCart.length === 0) return;
    setPresaleCart((prev) =>
      prev.map((item) => {
        const prod = products.find((p) => p.id === item.productId);
        if (!prod) return item;
        return { ...item, unitPrice: computePresalePrice(prod) };
      }),
    );
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presalePriceListId]);

  const addProductToPresale = (prod: ProductOpt) => {
    const unitPrice = computePresalePrice(prod);
    setPresaleCart((prev) => {
      const idx = prev.findIndex((i) => i.productId === prod.id);
      if (idx >= 0) {
        return prev.map((it, i) => (i === idx ? { ...it, quantity: it.quantity + 1 } : it));
      }
      return [...prev, { productId: prod.id, name: prod.name, sku: prod.sku, quantity: 1, unitPrice }];
    });
    setPresaleQuery('');
  };

  const presaleTotal = presaleCart.reduce((s, i) => s + i.quantity * i.unitPrice, 0);

  const handleSavePresaleAsOrder = async () => {
    if (!selectedRoute || !presaleStop || presaleCart.length === 0) return;
    setSavingPresale(true);
    try {
      const { data } = await api.post<{ order: { orderNumber: number }; stop: RouteStop }>(
        `/routes/${selectedRoute.id}/stops/${presaleStop.id}/presale`,
        {
          items: presaleCart.map((i) => ({
            productId: i.productId,
            quantity: i.quantity,
            unitPrice: i.unitPrice,
          })),
          notes: presaleNotes.trim() || undefined,
        },
      );
      setRoutes((prev) =>
        prev.map((r) =>
          r.id === selectedRoute.id
            ? { ...r, stops: r.stops.map((s) => (s.id === presaleStop.id ? data.stop : s)) }
            : r,
        ),
      );
      clearStopDraft(presaleStop.id);
      setPresaleStop(null);
      toast.success(`Pedido #${String(data.order.orderNumber).padStart(3, '0')} creado y parada completada`);
    } catch (err: unknown) {
      toast.error(
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
        'No se pudo crear el pedido',
      );
    } finally {
      setSavingPresale(false);
    }
  };

  const handleSendPresaleToPos = () => {
    if (!presaleStop || presaleCart.length === 0) return;
    const payload = {
      quoteId: `RUTA-${presaleStop.id.slice(-6)}`,
      clientName: presaleStop.label,
      clientPhone: presaleStop.phone ?? null,
      discount: 0,
      shippingCost: 0,
      shippingNotes: hasValidAddress(presaleStop.address) ? presaleStop.address : '',
      notes: presaleNotes.trim() || `Pedido en ruta (${selectedRoute?.name ?? ''})`,
      items: presaleCart.map((i) => ({
        productId: i.productId,
        name: i.name,
        quantity: i.quantity,
        unitPrice: i.unitPrice,
      })),
    };
    try {
      sessionStorage.setItem('sm_pos_pending_quote', JSON.stringify(payload));
      window.dispatchEvent(new CustomEvent('sm-load-quote-to-pos'));
    } catch { /* noop */ }
    clearStopDraft(presaleStop.id);
    setPresaleStop(null);
    toast.success(`Pedido de ${presaleStop.label} enviado al POS`);
    router.push('/pos');
  };

  const previewPriceList = useMemo(
    () => priceLists.find((p) => p.id === priceListPreviewId) ?? null,
    [priceLists, priceListPreviewId],
  );

  const previewProducts = useMemo(() => {
    if (!previewPriceList) return [];
    const pct = Number(previewPriceList.adjustmentPct || 0);
    const q = priceListSearch.trim().toLowerCase();
    return products
      .filter((p) => !q || p.name.toLowerCase().includes(q) || (p.sku ?? '').toLowerCase().includes(q))
      .slice(0, 60)
      .map((p) => {
        const base = Number(p.price) || 0;
        return { ...p, calcPrice: Math.max(0, Math.round(base * (1 + pct / 100))) };
      });
  }, [previewPriceList, products, priceListSearch]);

  if (!subscription?.hasRoutes) {
    return (
      <div className="flex items-center justify-center min-h-[60vh] p-6">
        <div className="text-center max-w-sm space-y-3 bg-navy-light border border-gold/20 rounded-2xl p-6">
          <RouteIcon className="w-10 h-10 text-gold mx-auto" />
          <h2 className="text-base font-bold text-ivory">Módulo de Rutas</h2>
          <p className="text-xs text-ivory/55 leading-relaxed">
            Organizá repartos, visitas a locales con listas de precios y optimización de recorrido con Google Maps. Activá este módulo desde tu Plan.
          </p>
        </div>
      </div>
    );
  }

  const completedStops = selectedRoute?.stops.filter((s) => s.status === 'COMPLETED').length ?? 0;
  const totalStops = selectedRoute?.stops.length ?? 0;
  const progressPct = totalStops > 0 ? Math.round((completedStops / totalStops) * 100) : 0;
  const fullMapsUrl = selectedRoute
    ? buildGoogleMapsFullRouteUrl(selectedRoute.stops, selectedRoute.originAddress || tenant?.address)
    : null;

  return (
    <div className="w-full space-y-4 animate-fade-in">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 bg-gold/10 border border-gold/20 rounded-2xl flex items-center justify-center shrink-0">
            <RouteIcon className="w-5 h-5 text-gold" />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg font-bold text-ivory leading-tight">Rutas</h1>
            <p className="text-xs text-ivory/45 mt-0.5">
              Hoja de recorrido unificada: entregas, toma de pedidos en calle y Google Maps
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-sm font-bold transition-colors shadow-sm shrink-0"
        >
          <Plus className="w-4 h-4" /> Nueva ruta
        </button>
      </div>

      {/* Aviso de WebApp instalada para notificaciones en barra (iOS y Android) */}
      {!isInstalled && !dismissPwaBanner && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-2xl bg-sky-500/10 border border-sky-500/30 text-xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <Smartphone className="w-4 h-4 text-sky-300 shrink-0" />
            <p className="text-sky-100/90 leading-snug">
              <strong>Usá las notificaciones en la barra del celular:</strong> para marcar entregas desde la barra de notificaciones{isIOS ? ' en tu iPhone/iPad' : ''}, instalá la WebApp en tu pantalla de inicio.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (isIOS) setShowIosGuide(true);
                else promptInstall();
              }}
              className="px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-navy font-bold text-[11px] transition-colors"
            >
              {isIOS ? 'Cómo instalar en iPhone' : 'Instalar WebApp'}
            </button>
            <button
              type="button"
              onClick={() => setDismissPwaBanner(true)}
              className="p-1 text-sky-200/60 hover:text-sky-100"
              aria-label="Ocultar aviso"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Pestañas superiores a ancho completo */}
      <div className="grid grid-cols-3 sm:inline-flex items-center gap-2 w-full sm:w-auto">
        {([
          { id: 'active' as const,    label: `Activas (${routeTabCounts.active})` },
          { id: 'templates' as const, label: `Plantillas (${routeTabCounts.templates})` },
          { id: 'completed' as const, label: `Historial (${routeTabCounts.completed})` },
        ]).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setFilterTab(t.id)}
            className={`px-2.5 sm:px-3.5 py-2 rounded-xl text-[11px] sm:text-xs font-bold border transition-colors text-center truncate ${
              filterTab === t.id
                ? 'bg-gold text-navy border-gold'
                : 'bg-navy-light text-ivory/65 border-ivory/10 hover:text-ivory hover:border-ivory/25'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Lista desplegable de Rutas a 100% de ancho (acordeón minimizable) */}
      {loading ? (
        <div className="py-14 flex justify-center bg-navy-light border border-ivory/10 rounded-2xl">
          <Loader2 className="w-6 h-6 text-gold animate-spin" />
        </div>
      ) : filteredRoutes.length === 0 ? (
        <div className="px-5 py-12 text-center space-y-2.5 bg-navy-light border border-ivory/10 rounded-2xl">
          <RouteIcon className="w-9 h-9 text-ivory/15 mx-auto" />
          <p className="text-sm text-ivory/45">
            {filterTab === 'templates' ? 'Sin plantillas guardadas' : 'Sin rutas en esta sección'}
          </p>
          <button type="button" onClick={openCreateModal} className="text-xs font-bold text-gold hover:underline">
            + Crear {filterTab === 'templates' ? 'primera plantilla' : 'primera ruta'}
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredRoutes.map((routeRow) => {
            const isExpanded = selectedRoute?.id === routeRow.id;
            const rowDone = routeRow.stops.filter((s) => s.status === 'COMPLETED').length;
            const rowTotal = routeRow.stops.length;
            const rowPct = rowTotal > 0 ? Math.round((rowDone / rowTotal) * 100) : 0;
            const rowCollect = routeRow.stops
              .filter((s) => s.status !== 'COMPLETED')
              .reduce((acc, s) => acc + Number(s.amountToCollect ?? 0), 0);
            const st = ROUTE_STATUS[routeRow.status] ?? ROUTE_STATUS.PLANNED;

            return (
              <div
                key={routeRow.id}
                className={`bg-navy-light border rounded-2xl overflow-hidden transition-colors shadow-sm ${
                  isExpanded ? 'border-gold/35 shadow-lg' : 'border-ivory/10 hover:border-ivory/25'
                }`}
              >
                {/* Fila desplegable (clic para abrir o minimizar; doble clic / toque en nombre para renombrar) */}
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    if (editingNameRouteId === routeRow.id) return;
                    if (isExpanded) {
                      setSelectedId(null);
                    } else {
                      setSelectedId(routeRow.id);
                      setFocusedStopId(null);
                      setLastOptimizedKm(null);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (editingNameRouteId === routeRow.id) return;
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      if (isExpanded) {
                        setSelectedId(null);
                      } else {
                        setSelectedId(routeRow.id);
                        setFocusedStopId(null);
                        setLastOptimizedKm(null);
                      }
                    }
                  }}
                  className="w-full px-3.5 sm:px-5 py-3.5 flex items-center justify-between gap-2.5 sm:gap-3 text-left hover:bg-white/[0.02] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                    <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                      isExpanded ? 'bg-gold/15 border-gold/40 text-gold' : 'bg-white/5 border-ivory/10 text-ivory/55'
                    }`}>
                      {routeRow.isTemplate ? <Bookmark className="w-4 h-4" /> : <RouteIcon className="w-4 h-4" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                        {editingNameRouteId === routeRow.id ? (
                          <div className="flex items-center gap-1.5 flex-1 min-w-[180px] max-w-sm" onClick={(e) => e.stopPropagation()}>
                            <input
                              value={editingNameValue}
                              onChange={(e) => setEditingNameValue(e.target.value)}
                              onKeyDown={(e) => {
                                e.stopPropagation();
                                if (e.key === 'Enter') handleSaveRouteName(routeRow);
                                if (e.key === 'Escape') setEditingNameRouteId(null);
                              }}
                              onBlur={() => handleSaveRouteName(routeRow)}
                              disabled={savingRouteName}
                              autoFocus
                              maxLength={120}
                              className="flex-1 min-w-0 px-2.5 py-1 bg-navy border border-gold/60 rounded-lg text-sm font-bold text-ivory outline-none"
                            />
                            <button
                              type="button"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => handleSaveRouteName(routeRow)}
                              disabled={savingRouteName}
                              className="p-1 rounded-lg bg-gold text-navy hover:bg-gold-light"
                              title="Guardar nombre"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => setEditingNameRouteId(null)}
                              className="p-1 rounded-lg bg-white/10 text-ivory/70 hover:text-ivory"
                              title="Cancelar"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <h2
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              startEditingRouteName(routeRow);
                            }}
                            onClick={(e) => {
                              if (isExpanded) {
                                e.stopPropagation();
                                startEditingRouteName(routeRow);
                              }
                            }}
                            title={isExpanded ? 'Tocá para editar el nombre' : 'Doble clic para editar el nombre'}
                            className={`group/rname inline-flex items-center gap-1.5 text-sm sm:text-base font-bold text-ivory truncate max-w-full rounded-md transition-colors ${
                              isExpanded ? 'hover:text-gold cursor-text px-1 -mx-1 hover:bg-white/5' : ''
                            }`}
                          >
                            <span className="truncate">{routeRow.name}</span>
                            {isExpanded && (
                              <Pencil className="w-3 h-3 shrink-0 text-ivory/40 group-hover/rname:text-gold transition-colors" />
                            )}
                          </h2>
                        )}
                        <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${st.cls}`}>
                          {routeRow.isTemplate ? 'Plantilla' : st.label}
                        </span>
                        <span className="text-xs font-semibold text-gold tabular-nums">
                          {rowDone}/{rowTotal} ({rowPct}%)
                        </span>
                        {rowCollect > 0 && (
                          <span className="px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/35 text-[11px] font-bold text-amber-300 tabular-nums">
                            A cobrar: {fmtARS(rowCollect)}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-ivory/45 truncate mt-0.5">
                        {routeRow.scheduledDate ? new Date(routeRow.scheduledDate).toLocaleDateString('es-AR') : 'Sin fecha'}
                        {routeRow.assignedName ? ` · ${routeRow.assignedName}` : ''}
                        {routeRow.priceListName ? ` · Lista: ${routeRow.priceListName}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 text-ivory/45">
                    <span className="hidden sm:inline text-[11px] font-medium">
                      {isExpanded ? 'Minimizar' : 'Ver recorrido'}
                    </span>
                    {isExpanded ? <ChevronUp className="w-4 h-4 text-gold" /> : <ChevronDown className="w-4 h-4" />}
                  </div>
                </div>

                {/* Contenido desplegado de la Hoja de Ruta */}
                {isExpanded && selectedRoute && (
                  <div className="border-t border-ivory/10">
                    {/* Barra de controles de la ruta */}
                    <div className="px-3.5 sm:px-5 py-3.5 border-b border-ivory/10 bg-navy/45 space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                        {/* Selector de Lista de Precios editable + acceso rápido a precios */}
                        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                          {priceLists.length > 0 ? (
                            <div className="flex items-center gap-1.5 flex-1 sm:flex-none min-w-0">
                              <div className="w-full sm:w-52">
                                <CustomSelect
                                  value={selectedRoute.priceListId ?? ''}
                                  onChange={(val) => handleUpdateRoutePriceList(selectedRoute.id, val)}
                                  options={[
                                    { value: '', label: 'Lista: Precio base' },
                                    ...priceLists.map((pl) => ({
                                      value: pl.id,
                                      label: `Lista: ${pl.name}`,
                                    })),
                                  ]}
                                  buttonClassName="!py-1.5 !px-2.5 !text-xs !rounded-xl"
                                />
                              </div>
                              {selectedRoute.priceListId && (
                                <button
                                  type="button"
                                  onClick={() => { setPriceListSearch(''); setPriceListPreviewId(selectedRoute.priceListId!); }}
                                  title="Consultar precios de esta lista"
                                  className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-gold/12 border border-gold/35 text-gold text-xs font-semibold hover:bg-gold/20"
                                >
                                  <Layers className="w-3.5 h-3.5" />
                                  <span className="hidden sm:inline">Ver precios</span>
                                </button>
                              )}
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setPriceListsModalOpen(true)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/70 hover:text-gold"
                            >
                              <Layers className="w-3.5 h-3.5" /> + Crear lista de precios
                            </button>
                          )}
                          {lastOptimizedKm !== null && (
                            <span className="text-xs font-semibold text-emerald-300 tabular-nums">
                              ~{lastOptimizedKm} km
                            </span>
                          )}
                        </div>

                        {/* Estado + Usar hoy + Eliminar */}
                        <div className="flex items-center gap-1.5 w-full sm:w-auto">
                          {!selectedRoute.isTemplate && (
                            <div className="flex-1 sm:flex-none sm:w-32">
                              <CustomSelect
                                value={selectedRoute.status}
                                onChange={(val) => handleUpdateRouteStatus(selectedRoute.id, val as DeliveryRoute['status'])}
                                options={Object.entries(ROUTE_STATUS).map(([k, v]) => ({ value: k, label: v.label }))}
                                buttonClassName="!py-1.5 !px-2.5 !text-xs !rounded-xl"
                              />
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={() => handleCloneRoute(selectedRoute)}
                            title="Copiar esta ruta para hoy"
                            className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/80 hover:text-gold shrink-0"
                          >
                            <Copy className="w-3.5 h-3.5" /> Usar hoy
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteRoute(selectedRoute)}
                            className="p-2 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/25 text-red-400 shrink-0"
                            title="Eliminar ruta"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                {/* Progreso fino integrado */}
                <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                  <div className="h-full bg-gold rounded-full transition-all duration-300" style={{ width: `${progressPct}%` }} />
                </div>

                {/* Acciones de la ruta */}
                <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
                  {!selectedRoute.isTemplate && totalStops > 0 && nextPendingStop && (
                    <button
                      type="button"
                      onClick={handleStartRoute}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-colors shadow-sm"
                    >
                      {selectedRoute.status === 'IN_PROGRESS' ? (
                        <><Bell className="w-3.5 h-3.5" /> Notificar</>
                      ) : (
                        <><Play className="w-3.5 h-3.5" /> Iniciar ruta</>
                      )}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => { setPendingClientPrompt(null); setAddStopTab(pendingOrders.length > 0 ? 'orders' : 'clients'); setAddStopOpen(true); }}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-bold transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" /> Agregar parada
                  </button>

                  <button
                    type="button"
                    onClick={handleOptimizeRoute}
                    disabled={optimizing || totalStops < 2 || missingAddressStops.length > 0}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-300 text-xs font-bold transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                    title={
                      missingAddressStops.length > 0
                        ? 'Cargá la dirección de todas las paradas antes de optimizar'
                        : 'Ordena las paradas en el recorrido geográfico más corto'
                    }
                  >
                    {optimizing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Compass className="w-3.5 h-3.5" />}
                    Optimizar
                  </button>

                  <button
                    type="button"
                    onClick={() => setLogisticsModalOpen(true)}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-xs font-bold transition-colors"
                    title="Hojas de carga, pesaje real en depósito, Hoja de Ruta y etiquetas de caja"
                  >
                    <Package className="w-3.5 h-3.5" />
                    <span>Depósito / Hojas</span>
                  </button>

                  {fullMapsUrl && (
                    <a
                      href={fullMapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory/85 hover:text-gold text-xs font-semibold transition-colors"
                    >
                      <Navigation className="w-3.5 h-3.5 text-emerald-400" />
                      <span className="truncate">Google Maps</span>
                      <ExternalLink className="w-3 h-3 opacity-60 shrink-0" />
                    </a>
                  )}
                </div>

                {/* Alerta compacta si faltan direcciones */}
                {missingAddressStops.length > 0 && (
                  <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/35 text-[11px] text-amber-200">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span>
                      Falta dirección en <strong>{missingAddressStops.map((s) => s.label).join(', ')}</strong> — cargala en la parada para optimizar y abrir Google Maps.
                    </span>
                  </div>
                )}
              </div>

              {/* Barra "En curso" de 1 toque (cuando la ruta está iniciada y hay próxima parada) */}
              {selectedRoute.status === 'IN_PROGRESS' && nextPendingStop && (
                <div className="px-4 sm:px-5 py-3 bg-emerald-500/12 border-b border-emerald-500/30 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-300">
                      Próxima parada · #{selectedRoute.stops.findIndex((s) => s.id === nextPendingStop.id) + 1} de {totalStops}
                    </p>
                    <p className="text-sm font-bold text-ivory truncate">{nextPendingStop.label}</p>
                    <p className="text-xs text-ivory/65 truncate">
                      {hasValidAddress(nextPendingStop.address) ? nextPendingStop.address : 'Sin dirección cargada'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {hasValidAddress(nextPendingStop.address) && (
                      <a
                        href={buildGoogleMapsStopUrl(nextPendingStop.address, nextPendingStop.lat, nextPendingStop.lng)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-navy text-xs font-extrabold"
                      >
                        <Navigation className="w-3.5 h-3.5" /> Ir en Maps
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => openPresaleModal(nextPendingStop)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold"
                    >
                      <ShoppingCart className="w-3.5 h-3.5" /> Tomar pedido
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStopStatusByIds(selectedRoute.id, nextPendingStop.id, 'COMPLETED')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold"
                    >
                      <CheckCircle2 className="w-4 h-4" /> Completada
                    </button>
                  </div>
                </div>
              )}

              {/* Cuerpo unificado: Timeline izquierda + Google Maps fijo a la derecha (en lg+) */}
              <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-ivory/10">
                {/* Timeline de recorrido continuo */}
                <div className="lg:col-span-7 p-4 sm:p-5">
                  {selectedRoute.stops.length === 0 ? (
                    <div className="py-12 text-center space-y-2">
                      <MapPin className="w-8 h-8 text-ivory/20 mx-auto" />
                      <p className="text-sm text-ivory/50">Esta ruta todavía no tiene paradas</p>
                      <p className="text-xs text-ivory/35">
                        Sumá pedidos pendientes o clientes para armar tu recorrido.
                      </p>
                    </div>
                  ) : (
                    <div className="relative pl-9 sm:pl-10 space-y-0">
                      {/* Línea vertical continua del recorrido (de Salida a Fin sin sobresalir) */}
                      <div className="absolute left-[11px] top-3 bottom-5 w-0.5 bg-gradient-to-b from-gold/55 via-ivory/15 to-emerald-500/40" />

                      {/* Punto de salida */}
                      <div className="relative pb-4">
                        <span className="absolute -left-[34px] sm:-left-[38px] top-0.5 w-5 h-5 rounded-full bg-gold/20 border-2 border-gold flex items-center justify-center">
                          <span className="w-1.5 h-1.5 rounded-full bg-gold" />
                        </span>
                        <p className="text-[11px] font-bold uppercase tracking-wider text-gold/85">Salida</p>
                        <p className="text-xs text-ivory/60 truncate">
                          {selectedRoute.originAddress || tenant?.address || tenant?.name || 'Tu local'}
                        </p>
                      </div>

                      {/* Paradas secuenciales */}
                      {selectedRoute.stops.map((stop, idx) => {
                        const isDone = stop.status === 'COMPLETED';
                        const isFocused = focusedStop?.id === stop.id;
                        const addrOk = hasValidAddress(stop.address);
                        const isEditingAddr = editingAddrStopId === stop.id;
                        const isStopExpanded = expandedStopId === stop.id || isEditingAddr;
                        const waUrl = buildWhatsAppStopUrl(stop, tenant?.name ?? 'Mi Comercio');

                        return (
                          <div key={stop.id} className="relative pb-2.5 sm:pb-3">
                            {/* Pin numerado sobre la línea */}
                            <button
                              type="button"
                              onClick={() => {
                                setFocusedStopId(stop.id);
                                setExpandedStopId((prev) => (prev === stop.id ? null : stop.id));
                                if (addrOk) setMobileMapOpen(true);
                              }}
                              className={`absolute -left-[36px] sm:-left-[40px] top-2.5 w-6 h-6 rounded-full text-[11px] font-extrabold flex items-center justify-center tabular-nums border-2 transition-colors ${
                                isDone
                                  ? 'bg-emerald-500 border-emerald-400 text-navy'
                                  : isFocused
                                    ? 'bg-gold border-gold text-navy shadow-sm'
                                    : 'bg-navy border-ivory/30 text-ivory/80 hover:border-gold'
                              }`}
                            >
                              {isDone ? '✓' : idx + 1}
                            </button>

                            <div
                              onClick={() => {
                                setFocusedStopId(stop.id);
                                setExpandedStopId((prev) => (prev === stop.id ? null : stop.id));
                              }}
                              className={`rounded-xl p-2.5 sm:p-3 border transition-colors cursor-pointer space-y-2 ${
                                isFocused
                                  ? 'bg-white/[0.045] border-gold/45'
                                  : !addrOk
                                    ? 'bg-amber-500/[0.04] border-amber-500/35'
                                    : isDone
                                      ? 'bg-white/[0.015] border-ivory/8 opacity-70'
                                      : 'bg-white/[0.02] border-ivory/10 hover:border-ivory/25'
                              }`}
                            >
                              {/* Cabecera siempre visible (en móvil toca para desplegar/minimizar) */}
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                                    <p className={`text-[13px] sm:text-sm font-bold leading-snug ${isDone ? 'line-through text-ivory/50' : 'text-ivory'}`}>
                                      {stop.label}
                                    </p>
                                    {stop.orderId && (
                                      <span className="px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-500/30 text-[10px] font-bold text-sky-300">
                                        Con pedido
                                      </span>
                                    )}
                                    {Number(stop.amountToCollect ?? 0) > 0 && !isDone && (
                                      <span className="text-[11px] font-bold text-amber-300 tabular-nums">
                                        {fmtARS(stop.amountToCollect!)}
                                      </span>
                                    )}
                                  </div>

                                  {!isEditingAddr && (
                                    <div className="flex items-center gap-2 flex-wrap mt-0.5">
                                      <p className={`text-xs truncate max-w-full ${addrOk ? 'text-ivory/60' : 'text-amber-300 font-semibold'}`}>
                                        {addrOk ? stop.address : 'Sin dirección cargada'}
                                      </p>
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setExpandedStopId(stop.id);
                                          setEditingAddrStopId(stop.id);
                                          setEditingAddrValue(addrOk ? stop.address : '');
                                        }}
                                        className={`${isStopExpanded ? 'inline-flex' : 'hidden sm:inline-flex'} items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                                          addrOk
                                            ? 'bg-white/5 text-ivory/45 hover:text-gold border-ivory/10'
                                            : 'bg-amber-500/20 text-amber-200 border-amber-500/45'
                                        }`}
                                      >
                                        <Pencil className="w-2.5 h-2.5" />
                                        {addrOk ? 'Editar' : 'Cargar dirección'}
                                      </button>
                                    </div>
                                  )}
                                </div>

                                {/* Indicador desplegable en móvil */}
                                <span className="sm:hidden p-1 text-ivory/45 shrink-0">
                                  {isStopExpanded ? <ChevronUp className="w-4 h-4 text-gold" /> : <ChevronDown className="w-4 h-4" />}
                                </span>

                                {/* Orden / quitar en escritorio */}
                                <div className="hidden sm:flex items-center gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                                  <button
                                    type="button"
                                    onClick={() => handleMoveStop(stop.id, -1)}
                                    disabled={idx === 0}
                                    className="p-1 text-ivory/35 hover:text-ivory disabled:opacity-20"
                                    title="Subir"
                                  >
                                    <ArrowUp className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleMoveStop(stop.id, 1)}
                                    disabled={idx === selectedRoute.stops.length - 1}
                                    className="p-1 text-ivory/35 hover:text-ivory disabled:opacity-20"
                                    title="Bajar"
                                  >
                                    <ArrowDown className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteStop(stop.id)}
                                    className="p-1 text-ivory/35 hover:text-red-400"
                                    title="Quitar"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>

                              {/* Cuerpo desplegable en móvil (siempre visible en sm+) */}
                              <div className={isStopExpanded ? 'space-y-2' : 'hidden sm:block sm:space-y-2'} onClick={(e) => e.stopPropagation()}>
                                {isEditingAddr && (
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <input
                                      value={editingAddrValue}
                                      onChange={(e) => setEditingAddrValue(e.target.value)}
                                      onKeyDown={(e) => { if (e.key === 'Enter') handleSaveInlineAddress(stop); }}
                                      placeholder="Ej: Av. Rivadavia 4500, CABA"
                                      autoFocus
                                      className="flex-1 min-w-[180px] px-2.5 py-1 bg-navy border border-gold/50 rounded-lg text-xs text-ivory outline-none"
                                    />
                                    <button
                                      type="button"
                                      disabled={savingAddr}
                                      onClick={() => handleSaveInlineAddress(stop)}
                                      className="px-2.5 py-1 rounded-lg bg-gold text-navy text-xs font-bold"
                                    >
                                      Guardar
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingAddrStopId(null)}
                                      className="px-2 py-1 rounded-lg bg-white/5 text-ivory/60 text-xs"
                                    >
                                      Cancelar
                                    </button>
                                  </div>
                                )}

                                {stop.notes && (
                                  <p className="text-[11px] text-ivory/45 italic truncate">“{stop.notes}”</p>
                                )}

                                {/* Orden / quitar compacto en móvil */}
                                <div className="flex sm:hidden items-center justify-between gap-2 pt-1.5 border-t border-ivory/8">
                                  {selectedRoute.stops.length > 1 ? (
                                    <div className="flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() => handleMoveStop(stop.id, -1)}
                                        disabled={idx === 0}
                                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/5 text-ivory/75 text-[11px] disabled:opacity-30"
                                      >
                                        <ArrowUp className="w-3 h-3" /> Subir
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleMoveStop(stop.id, 1)}
                                        disabled={idx === selectedRoute.stops.length - 1}
                                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/5 text-ivory/75 text-[11px] disabled:opacity-30"
                                      >
                                        <ArrowDown className="w-3 h-3" /> Bajar
                                      </button>
                                    </div>
                                  ) : (
                                    <span className="text-[10px] text-ivory/40">Parada única</span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteStop(stop.id)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-500/10 text-red-400 text-[11px] font-semibold"
                                  >
                                    <Trash2 className="w-3 h-3" /> Quitar
                                  </button>
                                </div>

                                {/* Acciones compactas responsivas */}
                                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pt-2 border-t border-ivory/8">
                                <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5 w-full sm:w-auto">
                                  {addrOk && (
                                    <a
                                      href={buildGoogleMapsStopUrl(stop.address, stop.lat, stop.lng)}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center justify-center gap-1 px-2 py-1.5 sm:py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-300 text-[11px] font-semibold"
                                    >
                                      <Navigation className="w-3 h-3" /> Ir
                                    </a>
                                  )}
                                  {addrOk && (
                                    <button
                                      type="button"
                                      onClick={() => { setFocusedStopId(stop.id); setMobileMapOpen(true); }}
                                      className="lg:hidden inline-flex items-center justify-center gap-1 px-2 py-1.5 sm:py-1 rounded-lg bg-white/5 border border-ivory/15 text-ivory/75 text-[11px] font-semibold"
                                    >
                                      <MapIcon className="w-3 h-3" /> Mapa
                                    </button>
                                  )}
                                  {waUrl && (
                                    <a
                                      href={waUrl.url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      title={waUrl.isReceipt ? 'Enviar remito / factura por WhatsApp en 1 clic' : 'Escribir por WhatsApp'}
                                      className="inline-flex items-center justify-center gap-1 px-2 py-1.5 sm:py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-[11px] font-semibold"
                                    >
                                      {waUrl.isReceipt ? <FileText className="w-3 h-3" /> : <MessageCircle className="w-3 h-3" />}
                                      {waUrl.label}
                                    </a>
                                  )}
                                  {(() => {
                                    const draftUnits = (presaleDrafts[stop.id]?.cart ?? []).reduce((s, i) => s + i.quantity, 0);
                                    return (
                                      <button
                                        type="button"
                                        onClick={() => openPresaleModal(stop)}
                                        className={`inline-flex items-center justify-center gap-1 px-2.5 py-1.5 sm:py-1 rounded-lg border text-[11px] font-bold ${
                                          draftUnits > 0
                                            ? 'bg-amber-500/20 hover:bg-amber-500/30 border-amber-400/55 text-amber-200'
                                            : 'bg-gold/15 hover:bg-gold/25 border-gold/40 text-gold'
                                        }`}
                                      >
                                        <ShoppingCart className="w-3 h-3 shrink-0" />
                                        <span className="truncate">
                                          {draftUnits > 0 ? `Seguir pedido (${draftUnits})` : 'Tomar pedido'}
                                        </span>
                                      </button>
                                    );
                                  })()}
                                </div>

                                {!isDone ? (
                                  <button
                                    type="button"
                                    onClick={() => handleStopStatusByIds(selectedRoute.id, stop.id, 'COMPLETED')}
                                    className="w-full sm:w-auto inline-flex items-center justify-center gap-1 px-3 py-1.5 sm:py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold"
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5" /> Completada
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => handleStopStatusByIds(selectedRoute.id, stop.id, 'PENDING')}
                                    className="w-full sm:w-auto inline-flex items-center justify-center gap-1 px-2.5 py-1.5 sm:py-1 rounded-lg bg-white/5 text-ivory/60 hover:text-ivory text-[11px] font-semibold"
                                  >
                                    <Clock className="w-3 h-3" /> Reabrir
                                  </button>
                                )}
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })}

                      {/* Punto de cierre: Fin del recorrido */}
                      {(() => {
                        const allDone = totalStops > 0 && rowDone === totalStops;
                        return (
                          <div className="relative pt-1">
                            <span
                              className={`absolute -left-[34px] sm:-left-[38px] top-1.5 w-5 h-5 rounded-full border-2 flex items-center justify-center ${
                                allDone
                                  ? 'bg-emerald-500 border-emerald-400 text-navy'
                                  : 'bg-navy border-ivory/35 text-ivory/70'
                              }`}
                            >
                              {allDone ? <Check className="w-3 h-3 stroke-[3]" /> : <Flag className="w-2.5 h-2.5" />}
                            </span>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="min-w-0">
                                <p className={`text-[11px] font-bold uppercase tracking-wider ${allDone ? 'text-emerald-400' : 'text-ivory/65'}`}>
                                  Fin del recorrido
                                </p>
                                <p className="text-xs text-ivory/50 truncate">
                                  {allDone
                                    ? `Todas las paradas completadas (${rowDone}/${totalStops})`
                                    : `${rowDone} de ${totalStops} parada${totalStops !== 1 ? 's' : ''} completada${totalStops !== 1 ? 's' : ''}`}
                                  {(selectedRoute.originAddress || tenant?.address) ? ` · Regreso: ${selectedRoute.originAddress || tenant?.address}` : ''}
                                </p>
                              </div>
                              {!selectedRoute.isTemplate && selectedRoute.status === 'IN_PROGRESS' && (
                                <button
                                  type="button"
                                  onClick={() => handleUpdateRouteStatus(selectedRoute.id, 'COMPLETED')}
                                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 text-[11px] font-bold"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" /> Finalizar ruta
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  )}
                </div>

                {/* Panel derecho fijo (lg+): Google Maps embebido de la parada enfocada */}
                <div className="hidden lg:flex lg:col-span-5 flex-col bg-navy/35 min-h-[420px]">
                  {focusedStop && hasValidAddress(focusedStop.address) ? (
                    <>
                      <div className="px-4 py-3 border-b border-ivory/10 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-ivory truncate">{focusedStop.label}</p>
                          <p className="text-[11px] text-ivory/50 truncate">{focusedStop.address}</p>
                        </div>
                        <a
                          href={buildGoogleMapsStopUrl(focusedStop.address, focusedStop.lat, focusedStop.lng)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[11px] font-bold hover:bg-emerald-500/30"
                        >
                          <Navigation className="w-3 h-3" /> Navegar
                        </a>
                      </div>
                      <iframe
                        key={focusedStop.id + focusedStop.address}
                        title={`Mapa ${focusedStop.label}`}
                        src={buildGoogleMapsEmbedUrl(focusedStop.address, focusedStop.lat, focusedStop.lng)}
                        className="w-full flex-1 min-h-[380px] border-0 bg-navy"
                        loading="lazy"
                        referrerPolicy="no-referrer-when-downgrade"
                      />
                    </>
                  ) : (
                    <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-2 text-ivory/35">
                      <MapIcon className="w-9 h-9 opacity-40" />
                      <p className="text-xs font-medium">
                        {focusedStop
                          ? `Cargá la dirección de "${focusedStop.label}" para ver el mapa acá`
                          : 'Seleccioná una parada para ver su ubicación en Google Maps'}
                      </p>
                    </div>
                  )}
                </div>
              </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Modal de mapa en mobile (cuando toca "Mapa" en una parada desde celular) */}
      {mobileMapOpen && focusedStop && hasValidAddress(focusedStop.address) && (
        <div
          className="lg:hidden fixed inset-0 z-[85] flex items-center justify-center p-3 bg-black/75 backdrop-blur-sm"
          onClick={() => setMobileMapOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-navy-light border border-gold/30 overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-ivory/10 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-bold text-ivory truncate">{focusedStop.label}</p>
                <p className="text-[11px] text-ivory/50 truncate">{focusedStop.address}</p>
              </div>
              <button type="button" onClick={() => setMobileMapOpen(false)} className="p-1 text-ivory/50 hover:text-ivory">
                <X className="w-4 h-4" />
              </button>
            </div>
            <iframe
              title={`Mapa ${focusedStop.label}`}
              src={buildGoogleMapsEmbedUrl(focusedStop.address, focusedStop.lat, focusedStop.lng)}
              className="w-full h-80 border-0 bg-navy"
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
            />
          </div>
        </div>
      )}

      {/* Modal: Nueva Ruta / Plantilla */}
      {createOpen && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm"
          onClick={() => setCreateOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-navy-light border border-gold/25 shadow-2xl overflow-hidden animate-scale-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-ivory/10 flex items-center justify-between">
              <h3 className="text-base font-bold text-ivory">Nueva ruta</h3>
              <button type="button" onClick={() => setCreateOpen(false)} className="p-1 text-ivory/45 hover:text-ivory">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateRoute} className="p-5 space-y-3.5">
              <div>
                <label className="block text-[11px] font-semibold text-ivory/60 mb-1">Nombre de la ruta *</label>
                <input
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Ej: Ruta Martes — Zona Norte"
                  required
                  autoFocus
                  className="w-full px-3 py-2 bg-navy border border-ivory/15 focus:border-gold rounded-xl text-sm text-ivory outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-ivory/60 mb-1">Fecha programada</label>
                  <input
                    type="date"
                    value={newDate}
                    disabled={newIsTemplate}
                    onChange={(e) => setNewDate(e.target.value)}
                    className="w-full px-3 py-2 bg-navy border border-ivory/15 focus:border-gold rounded-xl text-sm text-ivory outline-none disabled:opacity-40"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] font-semibold text-ivory/60">Responsable / Chofer</label>
                    <Link href="/employees" className="text-[10px] font-semibold text-gold hover:underline">
                      + Empleados
                    </Link>
                  </div>
                  {employees.length === 0 ? (
                    <Link
                      href="/employees"
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-gold/12 hover:bg-gold/20 border border-gold/40 text-gold text-xs font-bold transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" /> Cargar empleado
                    </Link>
                  ) : (
                    <CustomSelect
                      value={newAssignedId}
                      onChange={setNewAssignedId}
                      allowClear
                      placeholder="Sin asignar"
                      options={employees.map((u) => ({ value: u.id, label: u.name }))}
                      buttonClassName="!py-2 !text-xs !rounded-xl"
                    />
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] font-semibold text-ivory/60">Lista de precios</label>
                    <button
                      type="button"
                      onClick={() => setPriceListsModalOpen(true)}
                      className="text-[10px] font-semibold text-gold hover:underline"
                    >
                      + Crear lista
                    </button>
                  </div>
                  {priceLists.length === 0 ? (
                    <button
                      type="button"
                      onClick={() => setPriceListsModalOpen(true)}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-gold/12 hover:bg-gold/20 border border-gold/40 text-gold text-xs font-bold transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" /> Crear lista de precios
                    </button>
                  ) : (
                    <CustomSelect
                      value={newPriceListId}
                      onChange={setNewPriceListId}
                      allowClear
                      placeholder="Precio estándar"
                      options={priceLists.map((pl) => ({
                        value: pl.id,
                        label: `${pl.name} (${Number(pl.adjustmentPct) >= 0 ? `+${pl.adjustmentPct}%` : `${pl.adjustmentPct}%`})`,
                      }))}
                      buttonClassName="!py-2 !text-xs !rounded-xl"
                    />
                  )}
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-ivory/60 mb-1">Dirección de salida</label>
                  <input
                    value={newOrigin}
                    onChange={(e) => setNewOrigin(e.target.value)}
                    placeholder="Dirección del local / depósito"
                    className="w-full px-3 py-2 bg-navy border border-ivory/15 focus:border-gold rounded-xl text-xs text-ivory outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-ivory/60 mb-1">Notas (opcional)</label>
                <input
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  placeholder="Ej: Salir antes de las 9 hs..."
                  className="w-full px-3 py-2 bg-navy border border-ivory/15 focus:border-gold rounded-xl text-xs text-ivory outline-none"
                />
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-ivory/75 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={newIsTemplate}
                  onChange={(e) => setNewIsTemplate(e.target.checked)}
                  className="accent-gold rounded"
                />
                Guardar como plantilla reutilizable
              </label>

              <div className="flex justify-end gap-2 pt-2 border-t border-ivory/10">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 rounded-xl bg-white/5 text-xs font-semibold text-ivory/70 hover:text-ivory"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingRoute}
                  className="px-5 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-bold disabled:opacity-50"
                >
                  {savingRoute ? 'Creando...' : 'Crear ruta'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Agregar Paradas (Pedidos | Clientes | Dirección manual) */}
      {addStopOpen && selectedRoute && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm"
          onClick={() => setAddStopOpen(false)}
        >
          <div
            className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-2xl bg-navy-light border border-gold/25 shadow-2xl overflow-hidden animate-scale-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 pt-4 pb-3 border-b border-ivory/10 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-ivory">Agregar paradas a “{selectedRoute.name}”</h3>
                <button type="button" onClick={() => setAddStopOpen(false)} className="p-1 text-ivory/45 hover:text-ivory">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-4">
                {([
                  { id: 'orders' as const,  label: `Pedidos pendientes (${pendingOrders.length})`, icon: ShoppingBag },
                  { id: 'clients' as const, label: `Clientes (${clients.length})`, icon: Users },
                  { id: 'manual' as const,  label: 'Dirección manual', icon: MapPin },
                ]).map((t) => {
                  const Icon = t.icon;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => { setPendingClientPrompt(null); setAddStopTab(t.id); }}
                      className={`pb-1.5 text-xs font-semibold border-b-2 inline-flex items-center gap-1.5 transition-colors ${
                        addStopTab === t.id ? 'border-gold text-ivory' : 'border-transparent text-ivory/45 hover:text-ivory/80'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" /> {t.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-3">
              {addStopTab === 'orders' && (
                <>
                  {pendingOrders.length === 0 ? (
                    <p className="text-center text-xs text-ivory/45 py-8">No hay pedidos pendientes de entrega ahora.</p>
                  ) : (
                    <div className="space-y-2">
                      {pendingOrders.map((o) => {
                        const checked = selectedOrderIds.includes(o.id);
                        return (
                          <label
                            key={o.id}
                            className={`flex items-start justify-between gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${
                              checked ? 'bg-gold/10 border-gold/45' : 'bg-navy/60 border-ivory/10 hover:border-ivory/25'
                            }`}
                          >
                            <div className="flex items-start gap-2.5 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setSelectedOrderIds((prev) =>
                                    prev.includes(o.id) ? prev.filter((id) => id !== o.id) : [...prev, o.id],
                                  )
                                }
                                className="mt-0.5 accent-gold rounded"
                              />
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-ivory">
                                  Pedido #{String(o.orderNumber).padStart(3, '0')} · {o.customerName || 'Cliente'}
                                </p>
                                <p className="text-[11px] text-ivory/55 truncate">
                                  {o.deliveryAddress || 'Sin dirección especificada'}
                                </p>
                              </div>
                            </div>
                            <span className="text-xs font-bold text-gold tabular-nums shrink-0">{fmtARS(o.total)}</span>
                          </label>
                        );
                      })}
                      <div className="flex justify-end pt-2">
                        <button
                          type="button"
                          disabled={addingStops || selectedOrderIds.length === 0}
                          onClick={handleAddSelectedOrders}
                          className="px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-bold disabled:opacity-45"
                        >
                          {addingStops ? 'Agregando...' : `Importar ${selectedOrderIds.length} pedido(s)`}
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}

              {addStopTab === 'clients' && (
                <div className="space-y-3">
                  {pendingClientPrompt && (
                    <div className="rounded-xl border border-amber-500/45 bg-amber-500/10 p-3.5 space-y-2.5">
                      <p className="text-xs font-bold text-amber-200">
                        “{pendingClientPrompt.cli.name}” no tiene dirección cargada. Ingresala para sumarlo al recorrido (se guarda también en Clientes):
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          value={pendingClientPrompt.address}
                          onChange={(e) => setPendingClientPrompt({ ...pendingClientPrompt, address: e.target.value })}
                          placeholder="Ej: Av. San Martín 1420, Córdoba"
                          autoFocus
                          className="flex-1 min-w-[200px] px-3 py-2 bg-navy border border-gold/40 rounded-xl text-xs text-ivory outline-none"
                        />
                        <button
                          type="button"
                          disabled={addingStops || !hasValidAddress(pendingClientPrompt.address)}
                          onClick={() => submitClientStop(pendingClientPrompt.cli, pendingClientPrompt.address)}
                          className="px-3.5 py-2 rounded-xl bg-gold text-navy text-xs font-bold disabled:opacity-45"
                        >
                          Guardar y agregar
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingClientPrompt(null)}
                          className="px-3 py-2 rounded-xl bg-white/5 text-ivory/65 text-xs"
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  )}

                  <input
                    value={clientSearch}
                    onChange={(e) => setClientSearch(e.target.value)}
                    placeholder="Buscar cliente por nombre, dirección o teléfono..."
                    className="w-full px-3 py-2 bg-navy border border-ivory/15 focus:border-gold rounded-xl text-xs text-ivory outline-none"
                  />
                  <div className="space-y-2 max-h-72 overflow-y-auto">
                    {clients
                      .filter((c) => {
                        const q = clientSearch.trim().toLowerCase();
                        if (!q) return true;
                        return (
                          c.name.toLowerCase().includes(q) ||
                          (c.address ?? '').toLowerCase().includes(q) ||
                          (c.phone ?? '').toLowerCase().includes(q)
                        );
                      })
                      .slice(0, 30)
                      .map((c) => (
                        <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-navy/60 border border-ivory/10">
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-ivory truncate">{c.name}</p>
                            <p className={`text-[11px] truncate ${hasValidAddress(c.address) ? 'text-ivory/50' : 'text-amber-300/80'}`}>
                              {hasValidAddress(c.address) ? c.address : 'Sin dirección cargada'} {c.phone ? `· ${c.phone}` : ''}
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={addingStops}
                            onClick={() => handleAddClientClick(c)}
                            className="px-3 py-1.5 rounded-lg bg-gold hover:bg-gold-light text-navy text-xs font-bold shrink-0"
                          >
                            + Sumar parada
                          </button>
                        </div>
                      ))}
                  </div>
                </div>
              )}

              {addStopTab === 'manual' && (
                <form onSubmit={handleAddManualStop} className="space-y-3">
                  <div>
                    <label className="block text-[11px] text-ivory/55 mb-1">Local / Cliente *</label>
                    <input
                      value={manualLabel}
                      onChange={(e) => setManualLabel(e.target.value)}
                      placeholder="Ej: Kiosco Don Pedro"
                      required
                      className="w-full px-3 py-2 bg-navy border border-ivory/15 focus:border-gold rounded-xl text-xs text-ivory outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-ivory/55 mb-1">Dirección completa (calle, altura y localidad) *</label>
                    <input
                      value={manualAddress}
                      onChange={(e) => setManualAddress(e.target.value)}
                      placeholder="Ej: Av. Rivadavia 4500, CABA"
                      required
                      className="w-full px-3 py-2 bg-navy border border-ivory/15 focus:border-gold rounded-xl text-xs text-ivory outline-none"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-ivory/55 mb-1">Teléfono / WhatsApp</label>
                      <input
                        value={manualPhone}
                        onChange={(e) => setManualPhone(e.target.value)}
                        placeholder="11 5555-1234"
                        className="w-full px-3 py-2 bg-navy border border-ivory/15 focus:border-gold rounded-xl text-xs text-ivory outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-ivory/55 mb-1">Monto a cobrar ($ opc.)</label>
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={manualAmount}
                        onChange={(e) => setManualAmount(e.target.value)}
                        placeholder="0"
                        className="w-full px-3 py-2 bg-navy border border-ivory/15 focus:border-gold rounded-xl text-xs tabular-nums text-ivory outline-none"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] text-ivory/55 mb-1">Notas (horario, timbre, etc.)</label>
                    <input
                      value={manualNotes}
                      onChange={(e) => setManualNotes(e.target.value)}
                      placeholder="Ej: Recibe hasta las 12 hs"
                      className="w-full px-3 py-2 bg-navy border border-ivory/15 focus:border-gold rounded-xl text-xs text-ivory outline-none"
                    />
                  </div>
                  <div className="flex justify-end pt-2">
                    <button
                      type="submit"
                      disabled={addingStops}
                      className="px-5 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-bold disabled:opacity-45"
                    >
                      {addingStops ? 'Agregando...' : 'Agregar parada'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Preventa / Mini-POS en 1 viewport (2 cols en PC/tablet, 2 pestañas en móvil) */}
      {presaleStop && (
        <div
          className="fixed inset-0 z-[85] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/70 backdrop-blur-sm"
          onClick={() => { setPresaleStop(null); setPresaleHelpOpen(false); }}
        >
          <div
            className="w-full sm:max-w-4xl h-[92dvh] sm:h-[82vh] sm:max-h-[680px] flex flex-col rounded-t-2xl sm:rounded-2xl bg-navy-light border border-gold/30 shadow-2xl overflow-hidden animate-scale-in"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Cabecera compacta: Cliente + Lista de precios inline + botón ayuda (?) + cerrar */}
            <div className="px-4 sm:px-5 py-3 border-b border-ivory/10 bg-navy/70 shrink-0 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="px-1.5 py-0.5 rounded bg-gold/15 border border-gold/35 text-[10px] font-extrabold uppercase tracking-wider text-gold shrink-0">
                      Preventa
                    </span>
                    <h3 className="text-sm sm:text-base font-bold text-ivory truncate">
                      {presaleStop.label}
                    </h3>
                  </div>
                  <p className="text-[11px] text-ivory/50 truncate mt-0.5">
                    {hasValidAddress(presaleStop.address) ? presaleStop.address : 'Sin dirección cargada'}
                    {presaleStop.phone ? ` · ${presaleStop.phone}` : ''}
                  </p>
                </div>

                {/* Lista de precios inline en escritorio + ayuda + cerrar */}
                <div className="flex items-center gap-1.5 shrink-0">
                  <div className="hidden md:flex items-center gap-1.5">
                    {priceLists.length === 0 ? (
                      <button
                        type="button"
                        onClick={() => setPriceListsModalOpen(true)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-gold/15 border border-ivory/15 hover:border-gold/40 text-ivory/75 hover:text-gold text-[11px] font-semibold transition-colors whitespace-nowrap"
                      >
                        <Layers className="w-3.5 h-3.5 text-gold" /> + Lista de precios
                      </button>
                    ) : (
                      <div className="w-48">
                        <CustomSelect
                          value={presalePriceListId}
                          onChange={setPresalePriceListId}
                          allowClear
                          placeholder="Precio estándar"
                          options={priceLists.map((pl) => ({
                            value: pl.id,
                            label: `${pl.name} (${Number(pl.adjustmentPct) >= 0 ? `+${pl.adjustmentPct}%` : `${pl.adjustmentPct}%`})`,
                          }))}
                          buttonClassName="!py-1.5 !px-2.5 !text-xs !rounded-xl"
                        />
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setPresaleHelpOpen((v) => !v)}
                    title="¿Cómo funciona la preventa?"
                    className={`p-1.5 rounded-lg border transition-colors ${
                      presaleHelpOpen
                        ? 'bg-sky-500/20 border-sky-400/50 text-sky-300'
                        : 'bg-white/5 border-ivory/10 text-ivory/55 hover:text-sky-300'
                    }`}
                  >
                    <HelpCircle className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => { setPresaleStop(null); setPresaleHelpOpen(false); }}
                    className="p-1.5 rounded-lg text-ivory/45 hover:text-ivory hover:bg-white/5"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Lista de precios compacta en móvil/tablet chica */}
              <div className="md:hidden">
                {priceLists.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => setPriceListsModalOpen(true)}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-gold/15 border border-ivory/15 text-ivory/75 hover:text-gold text-[11px] font-semibold"
                  >
                    <Layers className="w-3.5 h-3.5 text-gold" /> + Crear lista de precios (opcional · hoy usa precio base)
                  </button>
                ) : (
                  <CustomSelect
                    value={presalePriceListId}
                    onChange={setPresalePriceListId}
                    allowClear
                    placeholder="Lista: Precio estándar"
                    options={priceLists.map((pl) => ({
                      value: pl.id,
                      label: `Lista: ${pl.name} (${Number(pl.adjustmentPct) >= 0 ? `+${pl.adjustmentPct}%` : `${pl.adjustmentPct}%`})`,
                    }))}
                    buttonClassName="!py-1.5 !px-2.5 !text-xs !rounded-xl"
                  />
                )}
              </div>

              {/* Explicación desplegable al tocar (?) */}
              {presaleHelpOpen && (
                <div className="rounded-xl bg-sky-500/10 border border-sky-500/30 px-3 py-2 text-[11px] text-ivory/80 leading-relaxed">
                  <strong className="text-sky-300">Preventa:</strong> levantá el pedido con los precios de la lista elegida.
                  {' '}<strong className="text-ivory">Crear Pedido</strong> lo manda a <em>Pedidos</em> para preparar y entregar luego (sin cobrar todavía) y marca la visita completada.
                  {' '}<strong className="text-ivory">Cobrar en POS</strong> lo pasa directo a caja para cobrar y facturar ahora.
                </div>
              )}

              {/* Pestañas móviles: Catálogo | Pedido (N) */}
              <div className="grid grid-cols-2 gap-1.5 md:hidden pt-0.5">
                <button
                  type="button"
                  onClick={() => setPresaleMobileTab('catalog')}
                  className={`py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                    presaleMobileTab === 'catalog'
                      ? 'bg-gold text-navy border-gold'
                      : 'bg-white/5 text-ivory/65 border-ivory/10'
                  }`}
                >
                  Catálogo
                </button>
                <button
                  type="button"
                  onClick={() => setPresaleMobileTab('cart')}
                  className={`py-1.5 rounded-lg text-xs font-bold border transition-colors flex items-center justify-center gap-1.5 ${
                    presaleMobileTab === 'cart'
                      ? 'bg-gold text-navy border-gold'
                      : 'bg-white/5 text-ivory/65 border-ivory/10'
                  }`}
                >
                  <ShoppingCart className="w-3.5 h-3.5" />
                  Pedido ({presaleCart.reduce((s, i) => s + i.quantity, 0)})
                </button>
              </div>
            </div>

            {/* Cuerpo principal: 2 columnas fijas en md+ (cero scroll del modal entero) */}
            <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-12 md:divide-x divide-ivory/10 overflow-hidden">
              {/* Columna Izquierda: Catálogo (siempre visible en md+, o pestaña 'catalog' en móvil) */}
              <div className={`md:col-span-7 flex flex-col min-h-0 p-3.5 sm:p-4 gap-2.5 ${presaleMobileTab === 'catalog' ? 'flex' : 'hidden md:flex'}`}>
                <div className="relative shrink-0">
                  <Search className="w-4 h-4 text-ivory/35 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    value={presaleQuery}
                    onChange={(e) => setPresaleQuery(e.target.value)}
                    placeholder="Buscar producto por nombre o SKU..."
                    className="w-full pl-9 pr-3 py-2 bg-navy border border-gold/25 focus:border-gold rounded-xl text-xs text-ivory outline-none"
                  />
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto pr-0.5 space-y-1.5">
                  {filteredPresaleProducts.length === 0 ? (
                    <div className="py-10 text-center text-xs text-ivory/40">
                      No se encontraron productos para “{presaleQuery}”.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {filteredPresaleProducts.map((p) => {
                          const unitPrice = computePresalePrice(p);
                          const inCart = presaleCart.find((i) => i.productId === p.id);
                          const isExternal = Boolean(p.tenantId && tenant?.id && p.tenantId !== tenant.id);
                          return (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => addProductToPresale(p)}
                              className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left border transition-colors ${
                                inCart
                                  ? 'bg-gold/15 border-gold/50 text-gold'
                                  : 'bg-navy/60 hover:bg-gold/10 border-ivory/10 text-ivory'
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <p className="text-xs font-semibold truncate leading-tight">{p.name}</p>
                                <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                                  {p.sku && <span className="text-[10px] text-ivory/40 font-mono">{p.sku}</span>}
                                  {typeof p.stock === 'number' && (
                                    <span className={`text-[10px] font-semibold tabular-nums ${p.stock <= 0 ? 'text-red-400' : 'text-emerald-400/80'}`}>
                                      Stock: {p.stock}
                                    </span>
                                  )}
                                  {isExternal && p.tenant?.name && (
                                    <span className="inline-flex items-center gap-0.5 px-1 rounded bg-sky-500/15 text-sky-300 text-[9px] font-bold max-w-[110px] truncate">
                                      <Building2 className="w-2.5 h-2.5 shrink-0" />
                                      <span className="truncate">{p.tenant.name}</span>
                                    </span>
                                  )}
                                </div>
                              </div>
                              <div className="flex flex-col items-end gap-0.5 shrink-0">
                                <span className="text-xs font-extrabold text-gold tabular-nums">{fmtARS(unitPrice)}</span>
                                {inCart ? (
                                  <span className="px-1.5 py-0.5 rounded bg-gold text-navy text-[10px] font-extrabold tabular-nums">
                                    ×{inCart.quantity}
                                  </span>
                                ) : (
                                  <span className="text-[10px] text-ivory/40 inline-flex items-center gap-0.5">
                                    <Plus className="w-2.5 h-2.5" /> Sumar
                                  </span>
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                  )}
                </div>
              </div>

              {/* Columna Derecha: Pedido actual + Observaciones + Total/Botones */}
              <div className={`md:col-span-5 flex flex-col min-h-0 bg-navy/35 ${presaleMobileTab === 'cart' ? 'flex' : 'hidden md:flex'}`}>
                <div className="px-3.5 sm:px-4 py-2.5 border-b border-ivory/10 hidden md:flex items-center justify-between shrink-0">
                  <span className="text-xs font-bold text-ivory flex items-center gap-1.5">
                    <ShoppingCart className="w-3.5 h-3.5 text-gold" />
                    Pedido ({presaleCart.reduce((s, i) => s + i.quantity, 0)} u.)
                  </span>
                  {presaleCart.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setPresaleCart([])}
                      className="text-[10px] text-ivory/45 hover:text-red-400"
                    >
                      Vaciar
                    </button>
                  )}
                </div>

                {/* Lista de ítems del carrito */}
                <div className="flex-1 min-h-0 overflow-y-auto p-3.5 sm:p-4 space-y-2">
                  {presaleCart.length === 0 ? (
                    <div className="h-full min-h-[120px] flex flex-col items-center justify-center text-center px-4 text-xs text-ivory/40 border border-dashed border-ivory/10 rounded-xl">
                      <ShoppingCart className="w-6 h-6 text-ivory/20 mb-1.5" />
                      <p>Tocá los productos {presaleMobileTab === 'cart' ? 'en Catálogo' : 'de la izquierda'} para armar el pedido.</p>
                    </div>
                  ) : (
                    presaleCart.map((it, idx) => (
                      <div key={it.productId} className="bg-navy/80 border border-ivory/10 rounded-xl p-2.5 space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-xs font-semibold text-ivory leading-snug line-clamp-1">{it.name}</p>
                          <button
                            type="button"
                            onClick={() => setPresaleCart((prev) => prev.filter((_, i) => i !== idx))}
                            className="p-0.5 text-ivory/35 hover:text-red-400 shrink-0"
                            title="Quitar"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          {/* Stepper rápido - / qty / + */}
                          <div className="inline-flex items-center rounded-lg border border-ivory/15 bg-navy-light overflow-hidden">
                            <button
                              type="button"
                              onClick={() =>
                                setPresaleCart((prev) =>
                                  it.quantity <= 1
                                    ? prev.filter((_, i) => i !== idx)
                                    : prev.map((x, i) => (i === idx ? { ...x, quantity: x.quantity - 1 } : x)),
                                )
                              }
                              className="px-2 py-1 text-ivory/70 hover:bg-white/10"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <input
                              type="number"
                              min={1}
                              value={it.quantity}
                              onChange={(e) => {
                                const q = Math.max(1, parseInt(e.target.value) || 1);
                                setPresaleCart((prev) => prev.map((x, i) => (i === idx ? { ...x, quantity: q } : x)));
                              }}
                              className="w-9 bg-transparent text-xs font-bold text-center tabular-nums text-ivory outline-none"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setPresaleCart((prev) =>
                                  prev.map((x, i) => (i === idx ? { ...x, quantity: x.quantity + 1 } : x)),
                                )
                              }
                              className="px-2 py-1 text-ivory/70 hover:bg-white/10"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>

                          {/* Precio unitario editable + subtotal */}
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] text-ivory/40">$</span>
                            <input
                              type="number"
                              min={0}
                              step="any"
                              value={it.unitPrice}
                              onChange={(e) => {
                                const pr = Math.max(0, parseFloat(e.target.value) || 0);
                                setPresaleCart((prev) => prev.map((x, i) => (i === idx ? { ...x, unitPrice: pr } : x)));
                              }}
                              className="w-20 bg-navy-light border border-ivory/15 rounded-lg px-2 py-1 text-xs tabular-nums text-ivory text-right outline-none"
                              title="Precio unitario"
                            />
                            <span className="text-xs font-extrabold text-gold tabular-nums min-w-[68px] text-right">
                              {fmtARS(it.quantity * it.unitPrice)}
                            </span>
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {/* Observaciones + Total + Acciones fijos al pie de la columna derecha */}
                <div className="p-3.5 sm:p-4 border-t border-ivory/10 bg-navy/70 space-y-2.5 shrink-0">
                  <input
                    value={presaleNotes}
                    onChange={(e) => setPresaleNotes(e.target.value)}
                    placeholder="Observaciones (ej: Entregar mañana a la mañana)..."
                    className="w-full px-3 py-1.5 bg-navy border border-ivory/15 focus:border-gold rounded-xl text-xs text-ivory outline-none"
                  />
                  <div className="flex items-baseline justify-between tabular-nums">
                    <span className="text-xs text-ivory/50">
                      {presaleCart.length} ítem{presaleCart.length !== 1 ? 's' : ''}
                    </span>
                    <span className="text-lg font-extrabold text-gold">
                      Total: {fmtARS(presaleTotal)}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={presaleCart.length === 0}
                      onClick={handleSendPresaleToPos}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-bold text-ivory disabled:opacity-40"
                    >
                      <ShoppingCart className="w-3.5 h-3.5 text-gold shrink-0" />
                      <span className="truncate">Cobrar en POS</span>
                    </button>
                    <button
                      type="button"
                      disabled={savingPresale || presaleCart.length === 0}
                      onClick={handleSavePresaleAsOrder}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold disabled:opacity-40"
                    >
                      <Check className="w-4 h-4 shrink-0" />
                      <span>{savingPresale ? 'Creando...' : 'Crear Pedido'}</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Barra inferior rápida solo en móvil cuando estás en la pestaña Catálogo */}
            {presaleMobileTab === 'catalog' && (
              <div className="md:hidden px-4 py-2.5 border-t border-ivory/10 bg-navy/80 flex items-center justify-between gap-3 shrink-0">
                <div className="tabular-nums">
                  <p className="text-[10px] text-ivory/50">
                    {presaleCart.reduce((s, i) => s + i.quantity, 0)} unidad{presaleCart.reduce((s, i) => s + i.quantity, 0) !== 1 ? 'es' : ''}
                  </p>
                  <p className="text-sm font-extrabold text-gold">{fmtARS(presaleTotal)}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setPresaleMobileTab('cart')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold"
                >
                  Ver pedido ({presaleCart.length}) <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal: Vista rápida de Lista de Precios */}
      {previewPriceList && (
        <div
          className="fixed inset-0 z-[85] flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm"
          onClick={() => setPriceListPreviewId(null)}
        >
          <div
            className="w-full max-w-xl max-h-[85vh] flex flex-col rounded-2xl bg-navy-light border border-gold/25 shadow-2xl overflow-hidden animate-scale-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-ivory/10 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-ivory flex items-center gap-2">
                  <Layers className="w-4 h-4 text-gold" />
                  Lista: {previewPriceList.name}
                </h3>
                <p className="text-[11px] text-ivory/50 mt-0.5">
                  Precios actualizados desde Inventario ({Number(previewPriceList.adjustmentPct) >= 0 ? `+${previewPriceList.adjustmentPct}%` : `${previewPriceList.adjustmentPct}%`})
                </p>
              </div>
              <button type="button" onClick={() => setPriceListPreviewId(null)} className="p-1 text-ivory/45 hover:text-ivory">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 border-b border-ivory/10">
              <input
                value={priceListSearch}
                onChange={(e) => setPriceListSearch(e.target.value)}
                placeholder="Buscar producto o SKU..."
                className="w-full px-3 py-2 bg-navy border border-ivory/15 focus:border-gold rounded-xl text-xs text-ivory outline-none"
              />
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-ivory/8">
              {previewProducts.map((p) => (
                <div key={p.id} className="px-5 py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-ivory truncate">{p.name}</p>
                    {p.sku && <p className="text-[10px] font-mono text-ivory/35">{p.sku}</p>}
                  </div>
                  <span className="text-sm font-bold text-gold tabular-nums shrink-0">{fmtARS(p.calcPrice)}</span>
                </div>
              ))}
              {previewProducts.length === 0 && (
                <div className="py-8 text-center text-xs text-ivory/40 flex flex-col items-center gap-2">
                  <Package className="w-6 h-6 text-ivory/20" />
                  Sin productos encontrados
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal de Depósito: Hojas de Carga, Pesaje Real, Hoja de Ruta y Etiquetas */}
      {logisticsModalOpen && selectedRoute && (
        <RouteLogisticsModal
          routeId={selectedRoute.id}
          routeName={selectedRoute.name}
          storeName={tenant?.name ?? 'Comercio'}
          isAdmin={user?.role === 'ADMIN' || user?.role === 'FRANCHISE_ADMIN'}
          onClose={() => setLogisticsModalOpen(false)}
          onUpdated={() => {
            loadAll(true);
          }}
        />
      )}

      {/* Modal rápido para crear Listas de Precios sin salir de Rutas */}
      {priceListsModalOpen && (
        <PriceListsModal
          onClose={() => setPriceListsModalOpen(false)}
          onChanged={(next) => {
            setPriceLists(next);
            if (!newPriceListId && next[0]) setNewPriceListId(next[0].id);
            if (presaleStop && !presalePriceListId && next[0]) setPresalePriceListId(next[0].id);
          }}
        />
      )}
    </div>
  );
}
