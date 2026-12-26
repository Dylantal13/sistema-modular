'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import {
  Route as RouteIcon, Plus, MapPin, Navigation, Sparkles, CheckCircle2, Clock,
  XCircle, Trash2, Copy, ArrowUp, ArrowDown, MessageCircle, ShoppingBag,
  Users, Layers, X, Loader2, ExternalLink, Map as MapIcon, ShoppingCart, Package,
  Bookmark, AlertTriangle,
} from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { confirmDialog } from '@/components/ui/ConfirmDialog';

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
  adjustmentPct: string | number;
}

interface ProductOpt {
  id: string;
  name: string;
  sku?: string | null;
  price: string;
  unit?: string;
}

const ROUTE_STATUS = {
  PLANNED:     { label: 'Planificada', cls: 'bg-sky-500/15 text-sky-300 border-sky-500/35' },
  IN_PROGRESS: { label: 'En curso',    cls: 'bg-amber-500/15 text-amber-300 border-amber-500/35' },
  COMPLETED:   { label: 'Completada',  cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35' },
  CANCELLED:   { label: 'Cancelada',   cls: 'bg-rose-500/15 text-rose-300 border-rose-500/35' },
};

const STOP_STATUS = {
  PENDING:   { label: 'Pendiente',  cls: 'bg-white/5 text-ivory/65 border-ivory/15' },
  COMPLETED: { label: 'Completada', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35' },
  SKIPPED:   { label: 'Reprogramar',cls: 'bg-amber-500/15 text-amber-300 border-amber-500/35' },
  FAILED:    { label: 'No atendió', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/35' },
};

const fmtARS = (n: number | string) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(Number(n || 0));

function buildGoogleMapsStopUrl(address: string, lat?: number | null, lng?: number | null): string {
  const dest = lat != null && lng != null ? `${lat},${lng}` : address;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(dest)}&travelmode=driving`;
}

function buildGoogleMapsFullRouteUrl(stops: RouteStop[], originAddress?: string | null): string | null {
  const activeStops = stops.filter((s) => s.status !== 'COMPLETED');
  const list = activeStops.length > 0 ? activeStops : stops;
  if (list.length === 0) return null;

  const toPoint = (s: RouteStop) => (s.lat != null && s.lng != null ? `${s.lat},${s.lng}` : s.address);
  // Google Maps URL admite hasta 9 waypoints + 1 destino (10 paradas por tramo)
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

function buildWhatsAppStopUrl(stop: RouteStop, tenantName: string): string | null {
  const digits = (stop.phone ?? '').replace(/\D/g, '');
  if (digits.length < 6) return null;
  const waNum = digits.startsWith('54') ? digits : `549${digits.replace(/^0+/, '')}`;
  const msg = stop.stopType === 'DELIVERY'
    ? `¡Hola ${stop.label}! Te escribimos de *${tenantName}* para avisarte que estamos en camino con tu pedido hacia ${stop.address}.`
    : `¡Hola ${stop.label}! Te escribimos de *${tenantName}*, estamos pasando por tu zona para visitarte.`;
  return `https://wa.me/${waNum}?text=${encodeURIComponent(msg)}`;
}

export default function RutasPage() {
  const router = useRouter();
  const { subscription, tenant } = useAuth();

  const [routes, setRoutes] = useState<DeliveryRoute[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filterTab, setFilterTab] = useState<'active' | 'templates' | 'completed'>('active');
  const [loading, setLoading] = useState(true);

  // Aux data
  const [employees, setEmployees] = useState<EmployeeOpt[]>([]);
  const [priceLists, setPriceLists] = useState<PriceListOpt[]>([]);
  const [clients, setClients] = useState<ClientOpt[]>([]);
  const [pendingOrders, setPendingOrders] = useState<PendingOrder[]>([]);
  const [products, setProducts] = useState<ProductOpt[]>([]);

  // Create route modal
  const [createOpen, setCreateOpen] = useState(false);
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
  const [manualLabel, setManualLabel] = useState('');
  const [manualAddress, setManualAddress] = useState('');
  const [manualPhone, setManualPhone] = useState('');
  const [manualType, setManualType] = useState<'DELIVERY' | 'VISIT'>('DELIVERY');
  const [manualAmount, setManualAmount] = useState('');
  const [manualNotes, setManualNotes] = useState('');
  const [addingStops, setAddingStops] = useState(false);

  // Optimizer + Embedded Google Maps + Dynamic Price List preview
  const [optimizing, setOptimizing] = useState(false);
  const [lastOptimizedKm, setLastOptimizedKm] = useState<number | null>(null);
  const [mapStop, setMapStop] = useState<RouteStop | null>(null);
  const [priceListPreviewId, setPriceListPreviewId] = useState<string | null>(null);
  const [priceListSearch, setPriceListSearch] = useState('');

  const loadAll = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [rRes, eRes, plRes, cRes, oRes, prRes] = await Promise.all([
        api.get<DeliveryRoute[]>('/routes'),
        api.get<EmployeeOpt[]>('/employees').catch(() => ({ data: [] })),
        api.get<PriceListOpt[]>('/price-lists').catch(() => ({ data: [] })),
        api.get<{ clients?: ClientOpt[] }>('/clients?limit=100').catch(() => ({ data: { clients: [] } })),
        api.get<PendingOrder[]>('/routes/pending-orders').catch(() => ({ data: [] })),
        api.get<ProductOpt[]>('/products').catch(() => ({ data: [] })),
      ]);
      const list = Array.isArray(rRes.data) ? rRes.data : [];
      setRoutes(list);
      setEmployees(Array.isArray(eRes.data) ? eRes.data : []);
      setPriceLists(Array.isArray(plRes.data) ? plRes.data : []);
      setClients(Array.isArray(cRes.data?.clients) ? cRes.data.clients : []);
      setPendingOrders(Array.isArray(oRes.data) ? oRes.data : []);
      setProducts(Array.isArray(prRes.data) ? prRes.data : []);
      setSelectedId((prev) => (prev && list.some((r) => r.id === prev) ? prev : (list[0]?.id ?? null)));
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
    () => routes.find((r) => r.id === selectedId) ?? filteredRoutes[0] ?? null,
    [routes, selectedId, filteredRoutes],
  );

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
    try {
      const { data } = await api.patch<DeliveryRoute>(`/routes/${routeId}`, { status });
      setRoutes((prev) => prev.map((r) => (r.id === routeId ? data : r)));
      toast.success('Estado de ruta actualizado');
    } catch {
      toast.error('No se pudo actualizar el estado');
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
    try {
      await api.delete(`/routes/${route.id}`);
      setRoutes((prev) => prev.filter((r) => r.id !== route.id));
      if (selectedId === route.id) setSelectedId(null);
      toast.success('Ruta eliminada');
    } catch {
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
          address: o.deliveryAddress?.trim() || 'Retiro / Dirección a confirmar',
          phone: o.customerPhone || null,
          amountToCollect: o.saleId ? null : Number(o.total),
          notes: o.deliveryNotes || null,
        })),
      });
      setRoutes((prev) => prev.map((r) => (r.id === selectedRoute.id ? data : r)));
      setSelectedOrderIds([]);
      setAddStopOpen(false);
      toast.success(`${chosen.length} pedido${chosen.length !== 1 ? 's' : ''} agregado${chosen.length !== 1 ? 's' : ''} a la ruta`);
    } catch {
      toast.error('No se pudieron importar los pedidos');
    } finally {
      setAddingStops(false);
    }
  };

  const handleAddClientStop = async (cli: ClientOpt, stopType: 'DELIVERY' | 'VISIT') => {
    if (!selectedRoute) return;
    setAddingStops(true);
    try {
      const { data } = await api.post<DeliveryRoute>(`/routes/${selectedRoute.id}/stops`, {
        stops: [{
          stopType,
          clientId: cli.id,
          label: cli.name,
          address: cli.address?.trim() || 'Sin dirección cargada (editar parada)',
          phone: cli.phone || null,
        }],
      });
      setRoutes((prev) => prev.map((r) => (r.id === selectedRoute.id ? data : r)));
      toast.success(`"${cli.name}" agregado a la ruta`);
    } catch {
      toast.error('No se pudo agregar el cliente');
    } finally {
      setAddingStops(false);
    }
  };

  const handleAddManualStop = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRoute || !manualLabel.trim() || !manualAddress.trim()) {
      toast.error('Completá el nombre y la dirección de la parada');
      return;
    }
    setAddingStops(true);
    try {
      const { data } = await api.post<DeliveryRoute>(`/routes/${selectedRoute.id}/stops`, {
        stops: [{
          stopType: manualType,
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
      toast.success('Parada agregada');
    } catch {
      toast.error('No se pudo agregar la parada');
    } finally {
      setAddingStops(false);
    }
  };

  const handleStopStatus = async (stop: RouteStop, status: RouteStop['status']) => {
    if (!selectedRoute) return;
    try {
      const { data } = await api.patch<RouteStop>(`/routes/${selectedRoute.id}/stops/${stop.id}`, { status });
      setRoutes((prev) =>
        prev.map((r) =>
          r.id === selectedRoute.id
            ? { ...r, stops: r.stops.map((s) => (s.id === stop.id ? data : s)) }
            : r,
        ),
      );
      if (status === 'COMPLETED' && stop.orderId) {
        toast.success('Parada entregada y Pedido marcado como Entregado automáticamente');
      }
    } catch {
      toast.error('No se pudo actualizar la parada');
    }
  };

  const handleMoveStop = async (idx: number, dir: -1 | 1) => {
    if (!selectedRoute) return;
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= selectedRoute.stops.length) return;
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
    try {
      await api.delete(`/routes/${selectedRoute.id}/stops/${stopId}`);
      setRoutes((prev) =>
        prev.map((r) =>
          r.id === selectedRoute.id
            ? { ...r, stops: r.stops.filter((s) => s.id !== stopId) }
            : r,
        ),
      );
      if (mapStop?.id === stopId) setMapStop(null);
    } catch {
      toast.error('No se pudo quitar la parada');
    }
  };

  const handleOptimizeRoute = async () => {
    if (!selectedRoute || selectedRoute.stops.length < 2) {
      toast.info('Agregá al menos 2 paradas para optimizar el recorrido');
      return;
    }
    setOptimizing(true);
    try {
      // Intentar obtener GPS actual del dispositivo (rápido, timeout 3s)
      let originCoords: { originLat?: number; originLng?: number } = {};
      if (typeof navigator !== 'undefined' && navigator.geolocation) {
        try {
          const pos = await new Promise<GeolocationPosition>((resolve, reject) =>
            navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 3000 }),
          );
          originCoords = { originLat: pos.coords.latitude, originLng: pos.coords.longitude };
        } catch { /* fallback a dirección de origen del local */ }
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
        toast.info(
          `Ruta optimizada (${data.optimizedCount} paradas · ~${data.estimatedKm} km). ${data.unresolvedCount} dirección(es) no se pudieron ubicar: revisá que incluyan calle, altura y localidad.`,
        );
      } else {
        toast.success(`Ruta optimizada en el orden más corto (~${data.estimatedKm} km estimados)`);
      }
    } catch {
      toast.error('No se pudo optimizar la ruta');
    } finally {
      setOptimizing(false);
    }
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
        const dynamicPrice = Math.max(0, Math.round(base * (1 + pct / 100)));
        return { ...p, dynamicPrice };
      });
  }, [previewPriceList, products, priceListSearch]);

  if (!subscription?.hasRoutes) {
    return (
      <div className="flex items-center justify-center min-h-[60vh] p-6">
        <div className="text-center max-w-sm space-y-3 bg-navy-light border border-gold/20 rounded-2xl p-6">
          <RouteIcon className="w-10 h-10 text-gold mx-auto" />
          <h2 className="text-base font-bold text-ivory">Módulo de Rutas</h2>
          <p className="text-xs text-ivory/55 leading-relaxed">
            Organizá repartos, visitas a locales con listas de precios dinámicas y optimización de recorrido con Google Maps. Activá este módulo desde tu Plan.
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
    <div className="w-full space-y-5 animate-fade-in">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 bg-gold/10 border border-gold/20 rounded-2xl flex items-center justify-center shrink-0">
            <RouteIcon className="w-5 h-5 text-gold" />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg font-bold text-ivory leading-tight">Rutas de Reparto y Preventa</h1>
            <p className="text-xs text-ivory/45 mt-0.5">
              Armá recorridos con pedidos y clientes, optimizá el orden más corto y navegá con Google Maps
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

      {/* Layout 2 columnas responsive */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Columna izquierda: Listado de rutas */}
        <div className="lg:col-span-4 bg-navy-light border border-ivory/10 rounded-2xl overflow-hidden">
          <div className="p-2.5 border-b border-ivory/10 grid grid-cols-3 gap-1">
            {([
              { id: 'active' as const, label: 'Activas' },
              { id: 'templates' as const, label: 'Plantillas' },
              { id: 'completed' as const, label: 'Historial' },
            ]).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setFilterTab(t.id)}
                className={`py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  filterTab === t.id
                    ? 'bg-gold text-navy'
                    : 'text-ivory/60 hover:text-ivory hover:bg-white/5'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {loading ? (
            <div className="py-12 flex justify-center">
              <Loader2 className="w-6 h-6 text-gold animate-spin" />
            </div>
          ) : filteredRoutes.length === 0 ? (
            <div className="px-4 py-10 text-center space-y-2">
              <RouteIcon className="w-8 h-8 text-ivory/15 mx-auto" />
              <p className="text-xs text-ivory/45">
                {filterTab === 'templates' ? 'Sin plantillas guardadas' : 'Sin rutas en esta sección'}
              </p>
              <button
                type="button"
                onClick={openCreateModal}
                className="text-xs font-semibold text-gold hover:underline"
              >
                + Crear {filterTab === 'templates' ? 'plantilla' : 'primera ruta'}
              </button>
            </div>
          ) : (
            <div className="divide-y divide-ivory/8 max-h-[68vh] overflow-y-auto">
              {filteredRoutes.map((r) => {
                const isSelected = selectedRoute?.id === r.id;
                const done = r.stops.filter((s) => s.status === 'COMPLETED').length;
                const st = ROUTE_STATUS[r.status] ?? ROUTE_STATUS.PLANNED;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => { setSelectedId(r.id); setMapStop(null); setLastOptimizedKm(null); }}
                    className={`w-full text-left px-4 py-3 transition-colors space-y-1.5 ${
                      isSelected ? 'bg-gold/10 border-l-2 border-l-gold' : 'hover:bg-white/[0.025]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-bold text-ivory truncate flex items-center gap-1.5">
                        {r.isTemplate && <Bookmark className="w-3.5 h-3.5 text-gold shrink-0" />}
                        <span className="truncate">{r.name}</span>
                      </p>
                      <span className={`shrink-0 px-2 py-0.5 rounded-md text-[10px] font-bold border ${st.cls}`}>
                        {r.isTemplate ? 'Plantilla' : st.label}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-ivory/50">
                      <span>{done}/{r.stops.length} paradas</span>
                      {r.assignedName && <span>· {r.assignedName}</span>}
                      {r.priceListName && <span className="text-gold/80">· {r.priceListName}</span>}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Columna derecha: Detalle de ruta + Paradas + Google Maps */}
        <div className="lg:col-span-8 space-y-4">
          {!selectedRoute ? (
            <div className="bg-navy-light border border-ivory/10 rounded-2xl p-10 text-center space-y-3">
              <RouteIcon className="w-10 h-10 text-ivory/15 mx-auto" />
              <p className="text-sm text-ivory/50">Seleccioná o creá una ruta para empezar a cargar paradas</p>
            </div>
          ) : (
            <>
              {/* Cabecera de la ruta seleccionada */}
              <div className="bg-navy-light border border-ivory/10 rounded-2xl p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-base font-bold text-ivory">{selectedRoute.name}</h2>
                      {selectedRoute.isTemplate && (
                        <span className="px-2 py-0.5 rounded-md bg-gold/15 border border-gold/35 text-[10px] font-bold text-gold">
                          Plantilla reutilizable
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-ivory/55">
                      {selectedRoute.assignedName && (
                        <span className="inline-flex items-center gap-1">
                          <Users className="w-3.5 h-3.5 text-gold/70" /> {selectedRoute.assignedName}
                        </span>
                      )}
                      {selectedRoute.scheduledDate && (
                        <span>· {new Date(selectedRoute.scheduledDate).toLocaleDateString('es-AR')}</span>
                      )}
                      {selectedRoute.priceListName && selectedRoute.priceListId && (
                        <button
                          type="button"
                          onClick={() => { setPriceListSearch(''); setPriceListPreviewId(selectedRoute.priceListId!); }}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-gold/12 border border-gold/35 text-gold font-semibold hover:bg-gold/20 transition-colors"
                        >
                          <Layers className="w-3 h-3" /> {selectedRoute.priceListName} (ver precios)
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {!selectedRoute.isTemplate && (
                      <div className="w-36">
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
                      title="Crear una ruta nueva para hoy copiando estas paradas"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/80 hover:text-gold transition-colors"
                    >
                      <Copy className="w-3.5 h-3.5" /> Usar hoy
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteRoute(selectedRoute)}
                      className="p-2 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/25 text-red-400 transition-colors"
                      title="Eliminar ruta"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Barra de progreso */}
                {totalStops > 0 && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-ivory/55 tabular-nums">
                      <span>Progreso: {completedStops} de {totalStops} paradas ({progressPct}%)</span>
                      {lastOptimizedKm !== null && (
                        <span className="text-emerald-300 font-semibold">
                          Recorrido optimizado: ~{lastOptimizedKm} km
                        </span>
                      )}
                    </div>
                    <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full bg-gold rounded-full transition-all duration-300"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                  </div>
                )}

                {/* Botonera principal: + Agregar paradas | Optimizar ruta | Abrir en Google Maps */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => { setAddStopTab(pendingOrders.length > 0 ? 'orders' : 'clients'); setAddStopOpen(true); }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-bold transition-colors"
                  >
                    <Plus className="w-4 h-4" /> Agregar paradas
                  </button>

                  <button
                    type="button"
                    onClick={handleOptimizeRoute}
                    disabled={optimizing || totalStops < 2}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-300 text-xs font-bold transition-colors disabled:opacity-40"
                    title="Calcula automáticamente el orden geográfico más corto entre todas las paradas"
                  >
                    {optimizing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                    {optimizing ? 'Optimizando...' : 'Optimizar ruta'}
                  </button>

                  {fullMapsUrl && (
                    <a
                      href={fullMapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-xs font-bold transition-colors"
                    >
                      <Navigation className="w-3.5 h-3.5" />
                      Abrir ruta en Google Maps
                      <ExternalLink className="w-3 h-3 opacity-70" />
                    </a>
                  )}
                </div>
              </div>

              {/* Google Maps embebido cuando el usuario toca "Mapa" en una parada */}
              {mapStop && (
                <div className="bg-navy-light border border-gold/30 rounded-2xl overflow-hidden shadow-lg">
                  <div className="px-4 py-2.5 border-b border-ivory/10 flex items-center justify-between gap-2 bg-navy/60">
                    <div className="flex items-center gap-2 min-w-0">
                      <MapIcon className="w-4 h-4 text-gold shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-ivory truncate">{mapStop.label}</p>
                        <p className="text-[11px] text-ivory/50 truncate">{mapStop.address}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <a
                        href={buildGoogleMapsStopUrl(mapStop.address, mapStop.lat, mapStop.lng)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[11px] font-bold hover:bg-emerald-500/30"
                      >
                        <Navigation className="w-3 h-3" /> Navegar
                      </a>
                      <button
                        type="button"
                        onClick={() => setMapStop(null)}
                        className="p-1 rounded-lg text-ivory/50 hover:text-ivory hover:bg-white/10"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  <iframe
                    title={`Mapa ${mapStop.label}`}
                    src={buildGoogleMapsEmbedUrl(mapStop.address, mapStop.lat, mapStop.lng)}
                    className="w-full h-64 sm:h-80 border-0 bg-navy"
                    loading="lazy"
                    referrerPolicy="no-referrer-when-downgrade"
                  />
                </div>
              )}

              {/* Lista de Paradas */}
              <div className="space-y-2.5">
                {selectedRoute.stops.length === 0 ? (
                  <div className="bg-navy-light border border-dashed border-ivory/15 rounded-2xl p-8 text-center space-y-2">
                    <MapPin className="w-8 h-8 text-ivory/20 mx-auto" />
                    <p className="text-sm text-ivory/45">Esta ruta todavía no tiene paradas</p>
                    <p className="text-xs text-ivory/30">
                      Importá pedidos pendientes, sumá clientes de tu cartera o cargá direcciones manuales.
                    </p>
                  </div>
                ) : (
                  selectedRoute.stops.map((stop, idx) => {
                    const stCfg = STOP_STATUS[stop.status] ?? STOP_STATUS.PENDING;
                    const waUrl = buildWhatsAppStopUrl(stop, tenant?.name ?? 'Mi Comercio');
                    const isDone = stop.status === 'COMPLETED';
                    return (
                      <div
                        key={stop.id}
                        className={`bg-navy-light border rounded-2xl p-3.5 sm:p-4 transition-colors space-y-3 ${
                          isDone ? 'border-emerald-500/25 opacity-80' : 'border-ivory/10 hover:border-gold/30'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-3 min-w-0">
                            <div className={`w-7 h-7 rounded-xl flex items-center justify-center text-xs font-extrabold shrink-0 tabular-nums ${
                              isDone
                                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                : 'bg-gold/15 text-gold border border-gold/35'
                            }`}>
                              {idx + 1}
                            </div>
                            <div className="min-w-0 space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <p className={`text-sm font-bold leading-snug ${isDone ? 'line-through text-ivory/55' : 'text-ivory'}`}>
                                  {stop.label}
                                </p>
                                <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                                  stop.stopType === 'DELIVERY'
                                    ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                                    : 'bg-violet-500/15 text-violet-300 border-violet-500/30'
                                }`}>
                                  {stop.stopType === 'DELIVERY' ? 'Entrega' : 'Visita / Preventa'}
                                </span>
                                <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${stCfg.cls}`}>
                                  {stCfg.label}
                                </span>
                              </div>
                              <p className="text-xs text-ivory/65 flex items-center gap-1.5">
                                <MapPin className="w-3.5 h-3.5 text-gold/70 shrink-0" />
                                <span>{stop.address}</span>
                              </p>
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-ivory/45">
                                {stop.phone && <span>Tel: {stop.phone}</span>}
                                {Number(stop.amountToCollect ?? 0) > 0 && (
                                  <span className="text-amber-300 font-bold tabular-nums">
                                    Cobrar contra entrega: {fmtARS(stop.amountToCollect!)}
                                  </span>
                                )}
                                {stop.notes && <span className="italic">“{stop.notes}”</span>}
                              </div>
                            </div>
                          </div>

                          {/* Reordenar arriba/abajo + quitar */}
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleMoveStop(idx, -1)}
                              disabled={idx === 0}
                              className="p-1.5 rounded-lg text-ivory/40 hover:text-ivory hover:bg-white/5 disabled:opacity-20"
                              title="Subir parada"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMoveStop(idx, 1)}
                              disabled={idx === selectedRoute.stops.length - 1}
                              className="p-1.5 rounded-lg text-ivory/40 hover:text-ivory hover:bg-white/5 disabled:opacity-20"
                              title="Bajar parada"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteStop(stop.id)}
                              className="p-1.5 rounded-lg text-ivory/35 hover:text-red-400 hover:bg-red-500/10"
                              title="Quitar parada"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Acciones rápidas de la parada */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-ivory/8">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setMapStop(mapStop?.id === stop.id ? null : stop)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                                mapStop?.id === stop.id
                                  ? 'bg-gold text-navy border-gold'
                                  : 'bg-white/5 hover:bg-white/10 text-ivory/80 border-ivory/15'
                              }`}
                            >
                              <MapIcon className="w-3 h-3" /> Mapa
                            </button>
                            <a
                              href={buildGoogleMapsStopUrl(stop.address, stop.lat, stop.lng)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-300 text-[11px] font-semibold transition-colors"
                            >
                              <Navigation className="w-3 h-3" /> Ir (GPS)
                            </a>
                            {waUrl && (
                              <a
                                href={waUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-[11px] font-semibold transition-colors"
                              >
                                <MessageCircle className="w-3 h-3" /> WhatsApp
                              </a>
                            )}
                            {stop.stopType === 'VISIT' && (
                              <button
                                type="button"
                                onClick={() => router.push('/pos')}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-gold/15 hover:bg-gold/25 border border-gold/35 text-gold text-[11px] font-semibold transition-colors"
                              >
                                <ShoppingCart className="w-3 h-3" /> Tomar pedido (POS)
                              </button>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5">
                            {!isDone ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleStopStatus(stop, 'FAILED')}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-300 text-[11px] font-semibold transition-colors"
                                >
                                  <AlertTriangle className="w-3 h-3" /> No atendió
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleStopStatus(stop, 'COMPLETED')}
                                  className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold transition-colors"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  {stop.stopType === 'DELIVERY' ? 'Entregado' : 'Visitado'}
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleStopStatus(stop, 'PENDING')}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory/65 text-[11px] font-semibold"
                              >
                                <Clock className="w-3 h-3" /> Volver a pendiente
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </>
          )}
        </div>
      </div>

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
                  <label className="block text-[11px] font-semibold text-ivory/60 mb-1">Responsable / Chofer</label>
                  <CustomSelect
                    value={newAssignedId}
                    onChange={setNewAssignedId}
                    allowClear
                    placeholder="Sin asignar"
                    options={employees.map((u) => ({ value: u.id, label: u.name }))}
                    buttonClassName="!py-2 !text-xs !rounded-xl"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-ivory/60 mb-1">Lista de precios (dinámica)</label>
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
                Guardar como plantilla reutilizable (para repetir todas las semanas)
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

      {/* Modal: Agregar Paradas (Pedidos | Clientes | Manual) */}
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
              <div className="flex items-center gap-4">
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
                      onClick={() => setAddStopTab(t.id)}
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
                            <p className="text-[11px] text-ivory/50 truncate">
                              {c.address || 'Sin dirección'} {c.phone ? `· ${c.phone}` : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={addingStops}
                              onClick={() => handleAddClientStop(c, 'VISIT')}
                              className="px-2.5 py-1 rounded-lg bg-violet-500/15 hover:bg-violet-500/25 border border-violet-500/35 text-violet-300 text-[11px] font-bold"
                            >
                              + Visita
                            </button>
                            <button
                              type="button"
                              disabled={addingStops}
                              onClick={() => handleAddClientStop(c, 'DELIVERY')}
                              className="px-2.5 py-1 rounded-lg bg-gold hover:bg-gold-light text-navy text-[11px] font-bold"
                            >
                              + Entrega
                            </button>
                          </div>
                        </div>
                      ))}
                  </div>
                </div>
              )}

              {addStopTab === 'manual' && (
                <form onSubmit={handleAddManualStop} className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                      <label className="block text-[11px] text-ivory/55 mb-1">Tipo de parada</label>
                      <CustomSelect
                        value={manualType}
                        onChange={(v) => setManualType(v as 'DELIVERY' | 'VISIT')}
                        options={[
                          { value: 'DELIVERY', label: 'Entrega de pedido' },
                          { value: 'VISIT', label: 'Visita / Preventa' },
                        ]}
                        buttonClassName="!py-2 !text-xs !rounded-xl"
                      />
                    </div>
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

      {/* Modal: Vista rápida de Lista de Precios dinámica de la ruta */}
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
                  Precios calculados dinámicamente desde Inventario ({Number(previewPriceList.adjustmentPct) >= 0 ? `+${previewPriceList.adjustmentPct}%` : `${previewPriceList.adjustmentPct}%`})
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
                  <span className="text-sm font-bold text-gold tabular-nums shrink-0">
                    {fmtARS(p.dynamicPrice)}
                  </span>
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
    </div>
  );
}
