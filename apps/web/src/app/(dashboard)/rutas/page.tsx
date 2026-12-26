'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  Route as RouteIcon, Plus, MapPin, Navigation, Compass, CheckCircle2, Clock,
  Trash2, Copy, ArrowUp, ArrowDown, MessageCircle, ShoppingBag,
  Users, Layers, X, Loader2, ExternalLink, Map as MapIcon, ShoppingCart, Package,
  Bookmark, AlertTriangle, Pencil, Check, Search, DollarSign,
} from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { confirmDialog } from '@/components/ui/ConfirmDialog';

const PriceListsModal = dynamic(() => import('@/components/inventory/PriceListsModal'), { ssr: false });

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
  stock?: number;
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

const STOP_STATUS = {
  PENDING:   { label: 'Pendiente',   cls: 'bg-white/5 text-ivory/65 border-ivory/15' },
  COMPLETED: { label: 'Completada',  cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35' },
  SKIPPED:   { label: 'Reprogramar', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/35' },
  FAILED:    { label: 'No atendió',  cls: 'bg-rose-500/15 text-rose-300 border-rose-500/35' },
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

function buildWhatsAppStopUrl(stop: RouteStop, tenantName: string): string | null {
  const digits = (stop.phone ?? '').replace(/\D/g, '');
  if (digits.length < 6) return null;
  const waNum = digits.startsWith('54') ? digits : `549${digits.replace(/^0+/, '')}`;
  const msg = stop.stopType === 'DELIVERY'
    ? `¡Hola ${stop.label}! Te escribimos de *${tenantName}* para avisarte que estamos en camino con tu pedido${hasValidAddress(stop.address) ? ` hacia ${stop.address}` : ''}.`
    : `¡Hola ${stop.label}! Te escribimos de *${tenantName}*, estamos pasando por tu zona para visitarte.`;
  return `https://wa.me/${waNum}?text=${encodeURIComponent(msg)}`;
}

export default function RutasPage() {
  const router = useRouter();
  const { subscription, tenant } = useAuth();

  const [routes, setRoutes] = useState<DeliveryRoute[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filterTab, setFilterTab] = useState<'active' | 'templates' | 'completed'>('active');
  const [stopViewTab, setStopViewTab] = useState<'all' | 'DELIVERY' | 'VISIT'>('all');
  const [loading, setLoading] = useState(true);

  // Aux data
  const [employees, setEmployees] = useState<EmployeeOpt[]>([]);
  const [priceLists, setPriceLists] = useState<PriceListOpt[]>([]);
  const [clients, setClients] = useState<ClientOpt[]>([]);
  const [pendingOrders, setPendingOrders] = useState<PendingOrder[]>([]);
  const [products, setProducts] = useState<ProductOpt[]>([]);

  // Create route modal + PriceListsModal shortcut
  const [createOpen, setCreateOpen] = useState(false);
  const [priceListsModalOpen, setPriceListsModalOpen] = useState(false);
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
  const [pendingClientPrompt, setPendingClientPrompt] = useState<{ cli: ClientOpt; stopType: 'DELIVERY' | 'VISIT'; address: string } | null>(null);
  const [manualLabel, setManualLabel] = useState('');
  const [manualAddress, setManualAddress] = useState('');
  const [manualPhone, setManualPhone] = useState('');
  const [manualType, setManualType] = useState<'DELIVERY' | 'VISIT'>('DELIVERY');
  const [manualAmount, setManualAmount] = useState('');
  const [manualNotes, setManualNotes] = useState('');
  const [addingStops, setAddingStops] = useState(false);

  // Inline address editor on a stop
  const [editingAddrStopId, setEditingAddrStopId] = useState<string | null>(null);
  const [editingAddrValue, setEditingAddrValue] = useState('');
  const [savingAddr, setSavingAddr] = useState(false);

  // Optimizer + Embedded Google Maps + Price List preview
  const [optimizing, setOptimizing] = useState(false);
  const [lastOptimizedKm, setLastOptimizedKm] = useState<number | null>(null);
  const [mapStop, setMapStop] = useState<RouteStop | null>(null);
  const [priceListPreviewId, setPriceListPreviewId] = useState<string | null>(null);
  const [priceListSearch, setPriceListSearch] = useState('');

  // Modal de Preventa (tomar pedido dentro de la propia ruta)
  const [presaleStop, setPresaleStop] = useState<RouteStop | null>(null);
  const [presalePriceListId, setPresalePriceListId] = useState('');
  const [presaleQuery, setPresaleQuery] = useState('');
  const [presaleCart, setPresaleCart] = useState<PresaleCartItem[]>([]);
  const [presaleNotes, setPresaleNotes] = useState('');
  const [savingPresale, setSavingPresale] = useState(false);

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

  const deliveryStops = useMemo(
    () => selectedRoute?.stops.filter((s) => s.stopType === 'DELIVERY') ?? [],
    [selectedRoute],
  );
  const visitStops = useMemo(
    () => selectedRoute?.stops.filter((s) => s.stopType === 'VISIT') ?? [],
    [selectedRoute],
  );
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

  const visibleStops = useMemo(() => {
    if (!selectedRoute) return [];
    if (stopViewTab === 'all') return selectedRoute.stops;
    return selectedRoute.stops.filter((s) => s.stopType === stopViewTab);
  }, [selectedRoute, stopViewTab]);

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
          address: o.deliveryAddress?.trim() || 'Sin dirección cargada',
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

  const submitClientStop = async (cli: ClientOpt, stopType: 'DELIVERY' | 'VISIT', address: string) => {
    if (!selectedRoute) return;
    setAddingStops(true);
    try {
      const cleanAddr = address.trim();
      // Si el cliente no tenía dirección y el usuario la cargó ahora, guardarla también en su ficha de Cliente
      if (!hasValidAddress(cli.address) && hasValidAddress(cleanAddr)) {
        api.put(`/clients/${cli.id}`, { address: cleanAddr }).catch(() => {});
        setClients((prev) => prev.map((c) => (c.id === cli.id ? { ...c, address: cleanAddr } : c)));
      }
      const { data } = await api.post<DeliveryRoute>(`/routes/${selectedRoute.id}/stops`, {
        stops: [{
          stopType,
          clientId: cli.id,
          label: cli.name,
          address: cleanAddr,
          phone: cli.phone || null,
        }],
      });
      setRoutes((prev) => prev.map((r) => (r.id === selectedRoute.id ? data : r)));
      setPendingClientPrompt(null);
      toast.success(`"${cli.name}" agregado como ${stopType === 'DELIVERY' ? 'Entrega' : 'Preventa'}`);
    } catch {
      toast.error('No se pudo agregar el cliente');
    } finally {
      setAddingStops(false);
    }
  };

  const handleAddClientClick = (cli: ClientOpt, stopType: 'DELIVERY' | 'VISIT') => {
    if (!hasValidAddress(cli.address)) {
      setPendingClientPrompt({ cli, stopType, address: '' });
      return;
    }
    submitClientStop(cli, stopType, cli.address!);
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

  const handleSaveInlineAddress = async (stop: RouteStop) => {
    if (!selectedRoute) return;
    const clean = editingAddrValue.trim();
    if (!hasValidAddress(clean)) {
      toast.error('Ingresá una dirección válida (calle, altura y localidad)');
      return;
    }
    setSavingAddr(true);
    try {
      const { data } = await api.patch<RouteStop>(`/routes/${selectedRoute.id}/stops/${stop.id}`, {
        address: clean,
      });
      if (stop.clientId) {
        api.put(`/clients/${stop.clientId}`, { address: clean }).catch(() => {});
        setClients((prev) => prev.map((c) => (c.id === stop.clientId ? { ...c, address: clean } : c)));
      }
      setRoutes((prev) =>
        prev.map((r) =>
          r.id === selectedRoute.id
            ? { ...r, stops: r.stops.map((s) => (s.id === stop.id ? data : s)) }
            : r,
        ),
      );
      setEditingAddrStopId(null);
      toast.success('Dirección actualizada');
    } catch {
      toast.error('No se pudo guardar la dirección');
    } finally {
      setSavingAddr(false);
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
    if (missingAddressStops.length > 0) {
      toast.error(
        `Falta cargar la dirección de: ${missingAddressStops.map((s) => s.label).join(', ')}`,
      );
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
          `Se ubicaron ${data.optimizedCount} paradas (~${data.estimatedKm} km). ${data.unresolvedCount} dirección(es) no se encontraron en el mapa: revisá calle, altura y localidad.`,
        );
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

  // ── Preventa dentro de la parada ──────────────────────────────────────────
  const openPresaleModal = (stop: RouteStop) => {
    setPresaleStop(stop);
    setPresalePriceListId(stop.priceListId || selectedRoute?.priceListId || '');
    setPresaleQuery('');
    setPresaleCart([]);
    setPresaleNotes('');
  };

  const activePresalePct = useMemo(() => {
    const pl = priceLists.find((p) => p.id === presalePriceListId);
    return pl ? Number(pl.adjustmentPct || 0) : 0;
  }, [priceLists, presalePriceListId]);

  const computePresalePrice = useCallback(
    (basePrice: number) => Math.max(0, Math.round(basePrice * (1 + activePresalePct / 100))),
    [activePresalePct],
  );

  // Recalcular precios del carrito de preventa si el vendedor cambia de lista de precios
  useEffect(() => {
    if (!presaleStop || presaleCart.length === 0) return;
    setPresaleCart((prev) =>
      prev.map((item) => {
        const prod = products.find((p) => p.id === item.productId);
        if (!prod) return item;
        return { ...item, unitPrice: computePresalePrice(Number(prod.price) || 0) };
      }),
    );
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presalePriceListId]);

  const addProductToPresale = (prod: ProductOpt) => {
    const unitPrice = computePresalePrice(Number(prod.price) || 0);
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
      setPresaleStop(null);
      toast.success(`Pedido #${String(data.order.orderNumber).padStart(3, '0')} creado y parada marcada como Visitada`);
    } catch (err: unknown) {
      toast.error(
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
        'No se pudo crear el pedido de preventa',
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
      notes: presaleNotes.trim() || `Preventa en ruta (${selectedRoute?.name ?? ''})`,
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
        const calcPrice = Math.max(0, Math.round(base * (1 + pct / 100)));
        return { ...p, calcPrice };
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
              Organizá entregas y preventas por bloques, optimizá el recorrido y navegá con Google Maps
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
                    onClick={() => { setSelectedId(r.id); setMapStop(null); setLastOptimizedKm(null); setStopViewTab('all'); }}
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

        {/* Columna derecha: Detalle de ruta + Bloques Entregas/Preventa + Paradas */}
        <div className="lg:col-span-8 space-y-4">
          {!selectedRoute ? (
            <div className="bg-navy-light border border-ivory/10 rounded-2xl p-10 text-center space-y-3">
              <RouteIcon className="w-10 h-10 text-ivory/15 mx-auto" />
              <p className="text-sm text-ivory/50">Seleccioná o creá una ruta para empezar a cargar paradas</p>
            </div>
          ) : (
            <>
              {/* Cabecera + 3 bloques de resumen */}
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

                {/* 3 Bloques claros: Entregas | Preventa / Visitas | A cobrar */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setStopViewTab(stopViewTab === 'DELIVERY' ? 'all' : 'DELIVERY')}
                    className={`text-left rounded-xl p-3 border transition-colors ${
                      stopViewTab === 'DELIVERY'
                        ? 'bg-sky-500/15 border-sky-400/60'
                        : 'bg-navy/55 border-ivory/10 hover:border-sky-400/35'
                    }`}
                  >
                    <p className="text-[10px] font-bold uppercase tracking-wider text-sky-300 flex items-center gap-1">
                      <ShoppingBag className="w-3 h-3" /> Entregas
                    </p>
                    <p className="text-lg font-extrabold text-ivory tabular-nums mt-0.5">
                      {deliveryStops.filter((s) => s.status === 'COMPLETED').length} / {deliveryStops.length}
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setStopViewTab(stopViewTab === 'VISIT' ? 'all' : 'VISIT')}
                    className={`text-left rounded-xl p-3 border transition-colors ${
                      stopViewTab === 'VISIT'
                        ? 'bg-violet-500/15 border-violet-400/60'
                        : 'bg-navy/55 border-ivory/10 hover:border-violet-400/35'
                    }`}
                  >
                    <p className="text-[10px] font-bold uppercase tracking-wider text-violet-300 flex items-center gap-1">
                      <ShoppingCart className="w-3 h-3" /> Preventa / Visitas
                    </p>
                    <p className="text-lg font-extrabold text-ivory tabular-nums mt-0.5">
                      {visitStops.filter((s) => s.status === 'COMPLETED').length} / {visitStops.length}
                    </p>
                  </button>

                  <div className="rounded-xl p-3 border bg-navy/55 border-ivory/10">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1">
                      <DollarSign className="w-3 h-3" /> A cobrar en ruta
                    </p>
                    <p className="text-lg font-extrabold text-gold tabular-nums mt-0.5">
                      {fmtARS(totalToCollect)}
                    </p>
                  </div>
                </div>

                {/* Barra de progreso */}
                {totalStops > 0 && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-ivory/55 tabular-nums">
                      <span>Progreso general: {completedStops} de {totalStops} paradas ({progressPct}%)</span>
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

                {/* Alerta si hay paradas sin dirección real */}
                {missingAddressStops.length > 0 && (
                  <div className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/35 text-xs text-amber-200">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold">
                        Hay {missingAddressStops.length} parada{missingAddressStops.length !== 1 ? 's' : ''} sin dirección cargada.
                      </p>
                      <p className="text-[11px] text-amber-200/75 mt-0.5">
                        Tocá <strong>Editar dirección</strong> en {missingAddressStops.map((s) => s.label).join(', ')} para poder optimizar el recorrido y abrir Google Maps.
                      </p>
                    </div>
                  </div>
                )}

                {/* Botonera principal: + Agregar paradas | Optimizar ruta | Abrir en Google Maps */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => { setPendingClientPrompt(null); setAddStopTab(pendingOrders.length > 0 ? 'orders' : 'clients'); setAddStopOpen(true); }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-bold transition-colors"
                  >
                    <Plus className="w-4 h-4" /> Agregar paradas
                  </button>

                  <button
                    type="button"
                    onClick={handleOptimizeRoute}
                    disabled={optimizing || totalStops < 2 || missingAddressStops.length > 0}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-300 text-xs font-bold transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                    title={
                      missingAddressStops.length > 0
                        ? 'Cargá la dirección de todas las paradas antes de optimizar'
                        : 'Calcula automáticamente el orden geográfico más corto entre todas las paradas'
                    }
                  >
                    {optimizing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Compass className="w-3.5 h-3.5" />}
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

              {/* Pestañas de bloque: Recorrido completo | Entregas | Preventa / Visitas */}
              {totalStops > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {([
                    { id: 'all' as const, label: `Recorrido completo (${totalStops})` },
                    { id: 'DELIVERY' as const, label: `Entregas (${deliveryStops.length})` },
                    { id: 'VISIT' as const, label: `Preventa / Visitas (${visitStops.length})` },
                  ]).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setStopViewTab(t.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                        stopViewTab === t.id
                          ? 'bg-gold/15 border-gold/45 text-gold'
                          : 'bg-navy-light border-ivory/10 text-ivory/55 hover:text-ivory'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              )}

              {/* Google Maps embebido cuando el usuario toca "Mapa" en una parada */}
              {mapStop && hasValidAddress(mapStop.address) && (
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
                {visibleStops.length === 0 ? (
                  <div className="bg-navy-light border border-dashed border-ivory/15 rounded-2xl p-8 text-center space-y-2">
                    <MapPin className="w-8 h-8 text-ivory/20 mx-auto" />
                    <p className="text-sm text-ivory/45">
                      {totalStops === 0 ? 'Esta ruta todavía no tiene paradas' : 'Sin paradas en este bloque'}
                    </p>
                    {totalStops === 0 && (
                      <p className="text-xs text-ivory/30">
                        Importá pedidos pendientes, sumá clientes de tu cartera o cargá direcciones manuales.
                      </p>
                    )}
                  </div>
                ) : (
                  visibleStops.map((stop) => {
                    const globalIdx = selectedRoute.stops.findIndex((s) => s.id === stop.id);
                    const stCfg = STOP_STATUS[stop.status] ?? STOP_STATUS.PENDING;
                    const waUrl = buildWhatsAppStopUrl(stop, tenant?.name ?? 'Mi Comercio');
                    const isDone = stop.status === 'COMPLETED';
                    const addrOk = hasValidAddress(stop.address);
                    const isEditingAddr = editingAddrStopId === stop.id;

                    return (
                      <div
                        key={stop.id}
                        className={`bg-navy-light border rounded-2xl p-3.5 sm:p-4 transition-colors space-y-3 ${
                          !addrOk
                            ? 'border-amber-500/40'
                            : isDone
                              ? 'border-emerald-500/25 opacity-80'
                              : 'border-ivory/10 hover:border-gold/30'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-3 min-w-0 flex-1">
                            <div className={`w-7 h-7 rounded-xl flex items-center justify-center text-xs font-extrabold shrink-0 tabular-nums ${
                              isDone
                                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                : 'bg-gold/15 text-gold border border-gold/35'
                            }`}>
                              {globalIdx + 1}
                            </div>
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <p className={`text-sm font-bold leading-snug ${isDone ? 'line-through text-ivory/55' : 'text-ivory'}`}>
                                  {stop.label}
                                </p>
                                <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                                  stop.stopType === 'DELIVERY'
                                    ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                                    : 'bg-violet-500/15 text-violet-300 border-violet-500/30'
                                }`}>
                                  {stop.stopType === 'DELIVERY' ? 'Entrega' : 'Preventa / Visita'}
                                </span>
                                <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${stCfg.cls}`}>
                                  {stCfg.label}
                                </span>
                              </div>

                              {/* Dirección o editor inline */}
                              {isEditingAddr ? (
                                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                  <input
                                    value={editingAddrValue}
                                    onChange={(e) => setEditingAddrValue(e.target.value)}
                                    onKeyDown={(e) => { if (e.key === 'Enter') handleSaveInlineAddress(stop); }}
                                    placeholder="Ej: Av. Rivadavia 4500, CABA"
                                    autoFocus
                                    className="flex-1 min-w-[200px] px-2.5 py-1.5 bg-navy border border-gold/50 rounded-lg text-xs text-ivory outline-none"
                                  />
                                  <button
                                    type="button"
                                    disabled={savingAddr}
                                    onClick={() => handleSaveInlineAddress(stop)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-gold text-navy text-xs font-bold disabled:opacity-50"
                                  >
                                    <Check className="w-3.5 h-3.5" /> Guardar
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingAddrStopId(null)}
                                    className="px-2 py-1.5 rounded-lg bg-white/5 text-ivory/60 text-xs"
                                  >
                                    Cancelar
                                  </button>
                                </div>
                              ) : (
                                <div className="flex items-center gap-2 flex-wrap">
                                  <p className={`text-xs flex items-center gap-1.5 ${addrOk ? 'text-ivory/65' : 'text-amber-300 font-semibold'}`}>
                                    <MapPin className="w-3.5 h-3.5 shrink-0" />
                                    <span>{addrOk ? stop.address : 'Sin dirección cargada'}</span>
                                  </p>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingAddrStopId(stop.id);
                                      setEditingAddrValue(addrOk ? stop.address : '');
                                    }}
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border transition-colors ${
                                      addrOk
                                        ? 'bg-white/5 text-ivory/50 hover:text-gold border-ivory/10'
                                        : 'bg-amber-500/20 text-amber-200 border-amber-500/45 hover:bg-amber-500/30'
                                    }`}
                                  >
                                    <Pencil className="w-2.5 h-2.5" />
                                    {addrOk ? 'Editar' : 'Cargar dirección'}
                                  </button>
                                </div>
                              )}

                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-ivory/45">
                                {stop.phone && <span>Tel: {stop.phone}</span>}
                                {Number(stop.amountToCollect ?? 0) > 0 && (
                                  <span className="text-amber-300 font-bold tabular-nums">
                                    Cobrar: {fmtARS(stop.amountToCollect!)}
                                  </span>
                                )}
                                {stop.notes && <span className="italic text-ivory/60">“{stop.notes}”</span>}
                              </div>
                            </div>
                          </div>

                          {/* Reordenar arriba/abajo + quitar */}
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleMoveStop(stop.id, -1)}
                              disabled={globalIdx === 0}
                              className="p-1.5 rounded-lg text-ivory/40 hover:text-ivory hover:bg-white/5 disabled:opacity-20"
                              title="Subir parada"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMoveStop(stop.id, 1)}
                              disabled={globalIdx === selectedRoute.stops.length - 1}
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
                            {addrOk && (
                              <>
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
                              </>
                            )}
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
                                onClick={() => openPresaleModal(stop)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-gold hover:bg-gold-light text-navy text-[11px] font-bold transition-colors"
                              >
                                <ShoppingCart className="w-3 h-3" /> Tomar pedido (Preventa)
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
                        “{pendingClientPrompt.cli.name}” no tiene dirección cargada. Ingresala para agregarlo a la ruta (se guarda también en su ficha de Cliente):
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
                          onClick={() => submitClientStop(pendingClientPrompt.cli, pendingClientPrompt.stopType, pendingClientPrompt.address)}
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
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={addingStops}
                              onClick={() => handleAddClientClick(c, 'VISIT')}
                              className="px-2.5 py-1 rounded-lg bg-violet-500/15 hover:bg-violet-500/25 border border-violet-500/35 text-violet-300 text-[11px] font-bold"
                            >
                              + Preventa
                            </button>
                            <button
                              type="button"
                              disabled={addingStops}
                              onClick={() => handleAddClientClick(c, 'DELIVERY')}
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
                          { value: 'VISIT', label: 'Preventa / Visita' },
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

      {/* Modal: Preventa en ruta (tomar pedido sin salir de Rutas) */}
      {presaleStop && (
        <div
          className="fixed inset-0 z-[85] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
          onClick={() => setPresaleStop(null)}
        >
          <div
            className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl bg-navy-light border border-gold/30 shadow-2xl overflow-hidden animate-scale-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-ivory/10 flex items-center justify-between gap-3 bg-navy/60">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-ivory flex items-center gap-2 truncate">
                  <ShoppingCart className="w-4 h-4 text-gold shrink-0" />
                  Preventa · {presaleStop.label}
                </h3>
                <p className="text-xs text-ivory/50 truncate mt-0.5">
                  {hasValidAddress(presaleStop.address) ? presaleStop.address : 'Sin dirección cargada'}
                  {presaleStop.phone ? ` · ${presaleStop.phone}` : ''}
                </p>
              </div>
              <button type="button" onClick={() => setPresaleStop(null)} className="p-1.5 text-ivory/45 hover:text-ivory">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {/* Lista de precios aplicada */}
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="flex-1 min-w-[200px]">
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
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-gold/12 hover:bg-gold/20 border border-gold/40 text-gold text-xs font-bold"
                    >
                      <Plus className="w-3.5 h-3.5" /> Crear lista de precios
                    </button>
                  ) : (
                    <CustomSelect
                      value={presalePriceListId}
                      onChange={setPresalePriceListId}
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
              </div>

              {/* Buscador de productos */}
              <div className="space-y-2">
                <div className="relative">
                  <Search className="w-4 h-4 text-ivory/35 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    value={presaleQuery}
                    onChange={(e) => setPresaleQuery(e.target.value)}
                    placeholder="Buscar producto por nombre o SKU para sumar al pedido..."
                    className="w-full pl-9 pr-3 py-2 bg-navy border border-gold/25 focus:border-gold rounded-xl text-xs text-ivory outline-none"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {products
                    .filter((p) => {
                      const q = presaleQuery.trim().toLowerCase();
                      if (!q) return true;
                      return p.name.toLowerCase().includes(q) || (p.sku ?? '').toLowerCase().includes(q);
                    })
                    .slice(0, 8)
                    .map((p) => {
                      const unitPrice = computePresalePrice(Number(p.price) || 0);
                      const inCart = presaleCart.find((i) => i.productId === p.id);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => addProductToPresale(p)}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs border transition-colors ${
                            inCart
                              ? 'bg-gold/15 border-gold/45 text-gold font-semibold'
                              : 'bg-white/5 hover:bg-gold/10 border-ivory/10 text-ivory/80'
                          }`}
                        >
                          <Plus className="w-3 h-3 shrink-0" />
                          <span className="truncate max-w-[160px]">{p.name}</span>
                          <span className="text-[11px] text-ivory/55 tabular-nums">{fmtARS(unitPrice)}</span>
                          {inCart && (
                            <span className="px-1.5 rounded bg-gold text-navy text-[10px] font-extrabold tabular-nums">
                              ×{inCart.quantity}
                            </span>
                          )}
                        </button>
                      );
                    })}
                </div>
              </div>

              {/* Carrito de preventa */}
              {presaleCart.length === 0 ? (
                <div className="py-6 text-center text-xs text-ivory/40 border border-dashed border-ivory/10 rounded-xl">
                  Tocá los productos de arriba para armar el pedido de preventa.
                </div>
              ) : (
                <div className="space-y-2">
                  {presaleCart.map((it, idx) => (
                    <div key={it.productId} className="grid grid-cols-12 gap-2 items-center bg-navy/70 border border-ivory/10 rounded-xl p-2.5">
                      <div className="col-span-12 sm:col-span-5 min-w-0">
                        <p className="text-xs font-semibold text-ivory truncate">{it.name}</p>
                      </div>
                      <div className="col-span-4 sm:col-span-2">
                        <input
                          type="number"
                          min={1}
                          value={it.quantity}
                          onChange={(e) => {
                            const q = Math.max(1, parseInt(e.target.value) || 1);
                            setPresaleCart((prev) => prev.map((x, i) => (i === idx ? { ...x, quantity: q } : x)));
                          }}
                          className="w-full bg-navy-light border border-ivory/15 rounded-lg px-2 py-1 text-xs text-center tabular-nums text-ivory outline-none"
                        />
                      </div>
                      <div className="col-span-5 sm:col-span-3">
                        <input
                          type="number"
                          min={0}
                          step="any"
                          value={it.unitPrice}
                          onChange={(e) => {
                            const pr = Math.max(0, parseFloat(e.target.value) || 0);
                            setPresaleCart((prev) => prev.map((x, i) => (i === idx ? { ...x, unitPrice: pr } : x)));
                          }}
                          className="w-full bg-navy-light border border-ivory/15 rounded-lg px-2 py-1 text-xs tabular-nums text-ivory outline-none"
                        />
                      </div>
                      <div className="col-span-3 sm:col-span-2 flex items-center justify-end gap-1.5">
                        <span className="text-xs font-bold text-gold tabular-nums">{fmtARS(it.quantity * it.unitPrice)}</span>
                        <button
                          type="button"
                          onClick={() => setPresaleCart((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-1 text-ivory/35 hover:text-red-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div>
                <label className="block text-[11px] text-ivory/55 mb-1">Observaciones del pedido (opcional)</label>
                <input
                  value={presaleNotes}
                  onChange={(e) => setPresaleNotes(e.target.value)}
                  placeholder="Ej: Entregar mañana por la mañana..."
                  className="w-full px-3 py-2 bg-navy border border-ivory/15 focus:border-gold rounded-xl text-xs text-ivory outline-none"
                />
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-ivory/10 flex flex-wrap items-center justify-between gap-3 bg-navy/50">
              <div className="tabular-nums">
                <p className="text-[11px] text-ivory/45">{presaleCart.length} producto{presaleCart.length !== 1 ? 's' : ''}</p>
                <p className="text-base font-bold text-gold">Total: {fmtARS(presaleTotal)}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={presaleCart.length === 0}
                  onClick={handleSendPresaleToPos}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-bold text-ivory disabled:opacity-40"
                >
                  <ShoppingCart className="w-3.5 h-3.5 text-gold" />
                  Cobrar ahora en POS
                </button>
                <button
                  type="button"
                  disabled={savingPresale || presaleCart.length === 0}
                  onClick={handleSavePresaleAsOrder}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-bold disabled:opacity-40"
                >
                  <Check className="w-4 h-4" />
                  {savingPresale ? 'Creando...' : 'Crear Pedido'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Vista rápida de Lista de Precios de la ruta */}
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
                  <span className="text-sm font-bold text-gold tabular-nums shrink-0">
                    {fmtARS(p.calcPrice)}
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
