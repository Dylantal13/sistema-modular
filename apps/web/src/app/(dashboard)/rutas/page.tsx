'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import dynamic from 'next/dynamic';
import {
  Route as RouteIcon, Plus, MapPin, CheckCircle2, Clock, Trash2,
  ArrowUp, ArrowDown, MessageCircle, ShoppingBag, Users, X, Loader2,
  Search, FileText, Banknote, Scale, Package, RefreshCw, Pencil, History,
} from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { useRealtime } from '@/context/RealtimeContext';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { MarqueeInput, MarqueeText } from '@/components/ui/MarqueeText';
import { confirmDialog } from '@/components/ui/ConfirmDialog';

const RouteLogisticsModal = dynamic(() => import('@/components/routes/RouteLogisticsModal'), { ssr: false });
const RouteCollectModal = dynamic(() => import('@/components/routes/RouteCollectModal'), { ssr: false });
const ClientQuickOrderModal = dynamic(() => import('@/components/clients/ClientQuickOrderModal'), { ssr: false });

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
  amountToCollect?: string | number | null;
  notes?: string | null;
  completedAt?: string | null;
  createdAt?: string | null;
  orderMeta?: {
    orderNumber: number;
    status?: string;
    createdAt?: string;
    total: number;
    items: Array<{
      name: string;
      quantity: number;
      subtotal: number;
      actualWeightKg?: number | null;
      unit?: string | null;
    }>;
    saleId: string | null;
    paymentMethod?: string | null;
    payments?: Array<{ method: string; amount: number }>;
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
  notes?: string | null;
  createdAt: string;
  stops: RouteStop[];
}

interface PendingOrder {
  id: string;
  orderNumber: number;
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
  defaultPriceListId?: string | null;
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

interface GroupedClient {
  key: string;
  clientId: string | null;
  name: string;
  phone: string | null;
  address: string;
  stops: RouteStop[];
  totalAmount: number;
  pendingCount: number;
}

const fmtARS = (n: number | string) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(Number(n || 0));

function buildWhatsappHref(phone?: string | null): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 6) return null;
  const waNum = digits.startsWith('54') ? digits : `549${digits.replace(/^0+/, '')}`;
  return `https://wa.me/${waNum}`;
}

export default function RutasPage() {
  const { user, tenant, subscription } = useAuth();
  const isAdmin = user?.role === 'ADMIN';

  const [routes, setRoutes] = useState<DeliveryRoute[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Pestaña activa (Pendientes vs Historial de entregas) + buscador
  const [routeViewTab, setRouteViewTab] = useState<'pending' | 'history'>('pending');
  const [search, setSearch] = useState('');

  // Catálogos auxiliares
  const [employees, setEmployees] = useState<EmployeeOpt[]>([]);
  const [priceLists, setPriceLists] = useState<PriceListOpt[]>([]);
  const [clients, setClients] = useState<ClientOpt[]>([]);
  const [pendingOrders, setPendingOrders] = useState<PendingOrder[]>([]);

  // Modal crear / editar ruta
  const [routeModalOpen, setRouteModalOpen] = useState(false);
  const [editingRoute, setEditingRoute] = useState<DeliveryRoute | null>(null);
  const [newName, setNewName] = useState('');
  const [newAssignedId, setNewAssignedId] = useState('');
  const [newPriceListId, setNewPriceListId] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [savingRoute, setSavingRoute] = useState(false);

  const [addStopOpen, setAddStopOpen] = useState(false);
  const [addStopTab, setAddStopTab] = useState<'orders' | 'clients'>('orders');
  const [addSearch, setAddSearch] = useState('');
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [addingStops, setAddingStops] = useState(false);

  const [logisticsOpen, setLogisticsOpen] = useState(false);
  const [collectStop, setCollectStop] = useState<RouteStop | null>(null);
  const [quickOrderClient, setQuickOrderClient] = useState<{
    id: string;
    name: string;
    phone?: string | null;
    address?: string | null;
    defaultPriceListId?: string | null;
  } | null>(null);

  const [busyStopId, setBusyStopId] = useState<string | null>(null);

  const loadRoutes = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const { data } = await api.get<DeliveryRoute[]>('/routes', { headers: { 'x-no-cache': '1' } });
      const list = Array.isArray(data) ? data : [];
      setRoutes(list);
      setSelectedId((prev) => {
        if (prev && list.some((r) => r.id === prev)) return prev;
        return list[0]?.id ?? null;
      });
    } catch {
      if (!silent) toast.error('No se pudieron cargar las rutas');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const loadAuxData = useCallback(async () => {
    const [empRes, plRes, cliRes] = await Promise.all([
      isAdmin ? api.get('/users').catch(() => ({ data: [] })) : Promise.resolve({ data: [] }),
      api.get('/price-lists').catch(() => ({ data: [] })),
      api.get('/clients', { params: { limit: 500 } }).catch(() => ({ data: [] })),
    ]);
    const empArr = Array.isArray(empRes.data) ? empRes.data : (empRes.data?.data ?? []);
    setEmployees(empArr.map((e: { id: string; name: string }) => ({ id: e.id, name: e.name })));
    const plArr = Array.isArray(plRes.data) ? plRes.data : [];
    setPriceLists(plArr);
    const cliArr = Array.isArray(cliRes.data) ? cliRes.data : (cliRes.data?.data ?? []);
    setClients(cliArr);
  }, [isAdmin]);

  const loadPendingOrders = useCallback(async () => {
    try {
      const { data } = await api.get<PendingOrder[]>('/routes/pending-orders', { headers: { 'x-no-cache': '1' } });
      setPendingOrders(Array.isArray(data) ? data : []);
    } catch {
      setPendingOrders([]);
    }
  }, []);

  useEffect(() => {
    if (!subscription?.hasRoutes) {
      setLoading(false);
      return;
    }
    void loadRoutes();
    void loadAuxData();
  }, [subscription?.hasRoutes, loadRoutes, loadAuxData]);

  useRealtime(['kds:updated', 'menu:updated', 'sale:created'], () => {
    void loadRoutes(true);
  });

  const selectedRoute = useMemo(
    () => routes.find((r) => r.id === selectedId) ?? routes[0] ?? null,
    [routes, selectedId],
  );

  // Separar entregas pendientes (agrupadas por cliente) e historial de entregas completadas
  const {
    groupedPendingClients,
    historyStops,
    pendingTotalCount,
    pendingClientsCount,
    pendingTotalAmount,
    historyTotalCount,
  } = useMemo(() => {
    if (!selectedRoute) {
      return {
        groupedPendingClients: [] as GroupedClient[],
        historyStops: [] as RouteStop[],
        pendingTotalCount: 0,
        pendingClientsCount: 0,
        pendingTotalAmount: 0,
        historyTotalCount: 0,
      };
    }
    const q = search.trim().toLowerCase();
    const matchesSearch = (s: RouteStop) => {
      if (!q) return true;
      const inLabel = s.label.toLowerCase().includes(q);
      const inAddr = (s.address || '').toLowerCase().includes(q);
      const inPhone = (s.phone || '').toLowerCase().includes(q);
      const inOrderNum = s.orderMeta?.orderNumber != null && String(s.orderMeta.orderNumber).includes(q);
      const inItems = (s.orderMeta?.items ?? []).some((it) => it.name.toLowerCase().includes(q));
      return inLabel || inAddr || inPhone || inOrderNum || inItems;
    };

    const nonCancelled = selectedRoute.stops.filter((s) => s.orderMeta?.status !== 'CANCELLED');
    const allPending = nonCancelled.filter((s) => s.status !== 'COMPLETED');
    const allCompleted = nonCancelled.filter((s) => s.status === 'COMPLETED');

    const pendingFiltered = allPending.filter(matchesSearch);
    const historyFiltered = allCompleted
      .filter(matchesSearch)
      .sort((a, b) => {
        const ta = a.completedAt ? new Date(a.completedAt).getTime() : 0;
        const tb = b.completedAt ? new Date(b.completedAt).getTime() : 0;
        return tb - ta;
      });

    const allPendingClientKeys = new Set<string>();
    for (const stop of allPending) {
      allPendingClientKeys.add(
        stop.clientId ? `cli:${stop.clientId}` : `lbl:${stop.label.trim().toLowerCase()}`,
      );
    }

    const map = new Map<string, GroupedClient>();
    for (const stop of pendingFiltered) {
      const key = stop.clientId
        ? `cli:${stop.clientId}`
        : `lbl:${stop.label.trim().toLowerCase()}`;
      const existing = map.get(key);
      const stopAmount = Number(stop.orderMeta?.total ?? stop.amountToCollect ?? 0);
      if (existing) {
        existing.stops.push(stop);
        existing.totalAmount += stopAmount;
        existing.pendingCount += 1;
        if (!existing.phone && stop.phone) existing.phone = stop.phone;
        if ((!existing.address || existing.address === 'Sin dirección') && stop.address) existing.address = stop.address;
      } else {
        map.set(key, {
          key,
          clientId: stop.clientId ?? null,
          name: stop.label,
          phone: stop.phone ?? null,
          address: stop.address || '',
          stops: [stop],
          totalAmount: stopAmount,
          pendingCount: 1,
        });
      }
    }

    const groups = Array.from(map.values());
    const pendingAmt = allPending.reduce((acc, s) => acc + Number(s.orderMeta?.total ?? s.amountToCollect ?? 0), 0);

    return {
      groupedPendingClients: groups,
      historyStops: historyFiltered,
      pendingTotalCount: allPending.length,
      pendingClientsCount: allPendingClientKeys.size,
      pendingTotalAmount: pendingAmt,
      historyTotalCount: allCompleted.length,
    };
  }, [selectedRoute, search]);

  const openCreateRoute = () => {
    setEditingRoute(null);
    setNewName('');
    setNewAssignedId('');
    setNewPriceListId('');
    setNewNotes('');
    setRouteModalOpen(true);
  };

  const openEditRoute = (route: DeliveryRoute) => {
    setEditingRoute(route);
    setNewName(route.name);
    setNewAssignedId(route.assignedUserId ?? '');
    setNewPriceListId(route.priceListId ?? '');
    setNewNotes(route.notes ?? '');
    setRouteModalOpen(true);
  };

  const handleSaveRoute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setSavingRoute(true);
    try {
      const emp = employees.find((x) => x.id === newAssignedId);
      const pl = priceLists.find((x) => x.id === newPriceListId);
      const payload = {
        name: newName.trim(),
        isTemplate: true,
        assignedUserId: newAssignedId || null,
        assignedName: emp?.name || null,
        priceListId: newPriceListId || null,
        priceListName: pl?.name || null,
        notes: newNotes.trim() || null,
      };
      if (editingRoute) {
        await api.patch(`/routes/${editingRoute.id}`, payload);
        toast.success(`Ruta "${payload.name}" actualizada`);
        await loadRoutes(true);
      } else {
        const { data } = await api.post<DeliveryRoute>('/routes', payload);
        setRoutes((prev) => [data, ...prev]);
        setSelectedId(data.id);
        toast.success(`Ruta "${data.name}" creada`);
      }
      setRouteModalOpen(false);
      setEditingRoute(null);
    } catch (err: unknown) {
      toast.error((err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'No se pudo guardar la ruta');
    } finally {
      setSavingRoute(false);
    }
  };

  const handleDeleteRoute = async (route: DeliveryRoute) => {
    const ok = await confirmDialog({
      title: 'Eliminar ruta',
      message: `¿Querés eliminar "${route.name}"? Los pedidos del comercio no se borran, solo se elimina esta agrupación de ruta.`,
      confirmLabel: 'Eliminar ruta',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await api.delete(`/routes/${route.id}`);
      const next = routes.filter((r) => r.id !== route.id);
      setRoutes(next);
      setSelectedId(next[0]?.id ?? null);
      toast.success('Ruta eliminada');
    } catch {
      toast.error('No se pudo eliminar la ruta');
    }
  };

  const handleToggleStopDelivered = async (stop: RouteStop) => {
    if (!selectedRoute) return;
    const nextStatus = stop.status === 'COMPLETED' ? 'PENDING' : 'COMPLETED';
    setBusyStopId(stop.id);
    try {
      await api.patch(`/routes/${selectedRoute.id}/stops/${stop.id}`, { status: nextStatus });
      toast.success(nextStatus === 'COMPLETED' ? 'Pedido marcado como entregado' : 'Pedido vuelto a pendiente');
      await loadRoutes(true);
    } catch {
      toast.error('No se pudo actualizar el estado');
    } finally {
      setBusyStopId(null);
    }
  };

  const handleRemoveStop = async (stop: RouteStop) => {
    if (!selectedRoute) return;
    const ok = await confirmDialog({
      title: 'Quitar de la ruta',
      message: `¿Quitás "${stop.label}" de "${selectedRoute.name}"? El pedido sigue existiendo en Pedidos.`,
      confirmLabel: 'Quitar',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await api.delete(`/routes/${selectedRoute.id}/stops/${stop.id}`);
      toast.success('Quitado de la ruta');
      await loadRoutes(true);
    } catch {
      toast.error('No se pudo quitar de la ruta');
    }
  };

  const handleMoveStop = async (stopId: string, dir: -1 | 1) => {
    if (!selectedRoute) return;
    const ordered = [...selectedRoute.stops];
    const idx = ordered.findIndex((s) => s.id === stopId);
    const targetIdx = idx + dir;
    if (idx < 0 || targetIdx < 0 || targetIdx >= ordered.length) return;
    const [moved] = ordered.splice(idx, 1);
    ordered.splice(targetIdx, 0, moved);
    const orderedStopIds = ordered.map((s) => s.id);
    setRoutes((prev) =>
      prev.map((r) => (r.id === selectedRoute.id ? { ...r, stops: ordered } : r)),
    );
    try {
      await api.patch(`/routes/${selectedRoute.id}/reorder`, { orderedStopIds });
    } catch {
      await loadRoutes(true);
    }
  };

  const openAddStopModal = () => {
    setAddSearch('');
    setSelectedOrderIds([]);
    setAddStopTab('orders');
    setAddStopOpen(true);
    void loadPendingOrders();
  };

  const handleAddSelectedOrders = async () => {
    if (!selectedRoute || selectedOrderIds.length === 0) return;
    setAddingStops(true);
    try {
      const chosen = pendingOrders.filter((o) => selectedOrderIds.includes(o.id));
      await api.post(`/routes/${selectedRoute.id}/stops`, {
        stops: chosen.map((o) => ({
          stopType: 'DELIVERY',
          orderId: o.id,
          label: o.customerName?.trim() || `Pedido #${String(o.orderNumber).padStart(3, '0')}`,
          address: o.deliveryAddress?.trim() || 'Sin dirección',
          phone: o.customerPhone || null,
          amountToCollect: Number(o.total || 0),
          notes: o.deliveryNotes || null,
        })),
      });
      toast.success(`${chosen.length} pedido(s) sumados a "${selectedRoute.name}"`);
      setAddStopOpen(false);
      await loadRoutes(true);
    } catch {
      toast.error('No se pudieron agregar los pedidos');
    } finally {
      setAddingStops(false);
    }
  };

  const handleAddClientStop = async (cli: ClientOpt) => {
    if (!selectedRoute) return;
    setAddingStops(true);
    try {
      await api.post(`/routes/${selectedRoute.id}/stops`, {
        stops: [{
          stopType: 'VISIT',
          clientId: cli.id,
          label: cli.name,
          address: cli.address?.trim() || 'Sin dirección',
          phone: cli.phone || null,
        }],
      });
      toast.success(`${cli.name} sumado a "${selectedRoute.name}"`);
      setAddStopOpen(false);
      await loadRoutes(true);
    } catch {
      toast.error('No se pudo sumar el cliente');
    } finally {
      setAddingStops(false);
    }
  };

  if (!subscription?.hasRoutes) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="text-center max-w-sm space-y-3">
          <RouteIcon className="w-12 h-12 text-ivory/25 mx-auto" />
          <h2 className="text-base font-bold text-ivory">Módulo de Rutas</h2>
          <p className="text-xs text-ivory/55">
            Agrupá tus clientes y pedidos por zona fija de reparto con Hojas de Depósito y cobro directo. Activá este módulo desde tu Plan.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 min-w-0 max-w-full overflow-x-hidden">
      {/* ── Header Principal ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-gold/15 border border-gold/30 flex items-center justify-center shrink-0">
            <RouteIcon className="w-5 h-5 text-gold" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-ivory truncate">
                Rutas de Reparto
              </h1>
              {!loading && routes.length > 0 && (
                <span className="px-2 py-0.5 rounded-lg bg-white/5 border border-ivory/15 text-[11px] font-bold text-ivory/70 tabular-nums shrink-0">
                  {routes.length} {routes.length === 1 ? 'ruta' : 'rutas'}
                </span>
              )}
            </div>
            <p className="text-xs text-ivory/55 mt-0.5">
              Organizá tus zonas de entrega, seguí cada pedido y cobrá en reparto.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
          {isAdmin && (
            <button
              type="button"
              onClick={openCreateRoute}
              className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold transition-colors shadow-sm"
            >
              <Plus className="w-4 h-4 shrink-0" /> Nueva ruta
            </button>
          )}
          <button
            type="button"
            onClick={() => loadRoutes(true)}
            title="Actualizar rutas"
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/80 hover:text-gold transition-colors shrink-0"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Actualizar</span>
          </button>
        </div>
      </div>

      {loading ? (
        <div className="rounded-2xl bg-navy-light border border-ivory/15 py-16 flex items-center justify-center gap-2 text-xs text-ivory/55">
          <Loader2 className="w-5 h-5 animate-spin text-gold" /> Cargando rutas...
        </div>
      ) : routes.length === 0 ? (
        <div className="rounded-2xl bg-navy-light border border-ivory/15 py-14 px-4 text-center space-y-3">
          <div className="w-14 h-14 rounded-2xl bg-gold/10 border border-gold/25 flex items-center justify-center mx-auto">
            <RouteIcon className="w-7 h-7 text-gold/70" />
          </div>
          <p className="text-base font-extrabold text-ivory">Todavía no creaste rutas fijas</p>
          <p className="text-xs text-ivory/55 max-w-md mx-auto">
            Creá tus zonas habituales (ej. <strong>Zona Norte</strong>, <strong>Centro</strong>, <strong>Martes y Jueves</strong>) para ver los pedidos agrupados por cliente.
          </p>
          {isAdmin && (
            <button
              type="button"
              onClick={openCreateRoute}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold"
            >
              <Plus className="w-4 h-4" /> Crear primera ruta
            </button>
          )}
        </div>
      ) : (
        <>
          {/* ── Barra de Pestañas: una pestaña por cada ruta agregada ── */}
          <div className="rounded-2xl bg-navy-light border border-ivory/15 p-1.5 min-w-0">
            <div
              role="tablist"
              aria-label="Rutas de reparto"
              className="flex items-stretch gap-1.5 overflow-x-auto no-scrollbar"
            >
              {routes.map((r) => {
                const active = selectedRoute?.id === r.id;
                const nonCancelledStops = r.stops.filter((s) => s.orderMeta?.status !== 'CANCELLED');
                const pendingCount = nonCancelledStops.filter((s) => s.status !== 'COMPLETED').length;
                const hasStops = nonCancelledStops.length > 0;
                return (
                  <button
                    key={r.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setSelectedId(r.id);
                      setRouteViewTab('pending');
                    }}
                    className={`group relative inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl border text-xs font-bold transition-all shrink-0 max-w-[230px] sm:max-w-[260px] ${
                      active
                        ? 'bg-gold text-navy border-gold shadow-sm'
                        : 'bg-navy/40 border-ivory/10 text-ivory/80 hover:bg-white/5 hover:border-gold/35 hover:text-ivory'
                    }`}
                  >
                    <RouteIcon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-navy' : 'text-gold/80'}`} />
                    <MarqueeText
                      text={r.name}
                      className="max-w-[130px] sm:max-w-[165px] text-left"
                    />
                    <span
                      className={`px-1.5 py-0.5 rounded-md text-[10px] font-extrabold tabular-nums shrink-0 ${
                        active
                          ? 'bg-navy/20 text-navy'
                          : pendingCount > 0
                            ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                            : hasStops
                              ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                              : 'bg-white/10 text-ivory/65'
                      }`}
                    >
                      {pendingCount}
                    </span>
                  </button>
                );
              })}

              {isAdmin && (
                <button
                  type="button"
                  onClick={openCreateRoute}
                  title="Agregar nueva ruta"
                  className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-dashed border-ivory/20 hover:border-gold/50 bg-transparent hover:bg-gold/10 text-xs font-bold text-ivory/65 hover:text-gold whitespace-nowrap transition-colors shrink-0"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span>Agregar ruta</span>
                </button>
              )}
            </div>
          </div>

          {selectedRoute && (
            <div role="tabpanel" className="space-y-4 min-w-0">
              {/* ── Panel de Resumen y Control de la Ruta Seleccionada ── */}
              <div className="rounded-2xl bg-navy-light border border-ivory/15 overflow-hidden">
                {/* Franja superior: Identidad de la ruta + Acciones */}
                <div className="p-4 sm:p-5 bg-gold/10 border-b border-ivory/15 flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-lg sm:text-xl font-extrabold text-ivory leading-tight break-words">
                        {selectedRoute.name}
                      </h2>
                      {selectedRoute.assignedName && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-sky-500/15 border border-sky-500/30 text-[11px] font-semibold text-sky-300">
                          <Users className="w-3 h-3 shrink-0" /> {selectedRoute.assignedName}
                        </span>
                      )}
                      {selectedRoute.priceListName && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-indigo-500/15 border border-indigo-500/30 text-[11px] font-semibold text-indigo-300">
                          Lista: {selectedRoute.priceListName}
                        </span>
                      )}
                    </div>
                    {selectedRoute.notes && (
                      <p className="text-xs text-ivory/65 flex items-center gap-1.5">
                        <FileText className="w-3.5 h-3.5 text-gold/75 shrink-0" />
                        <span className="break-words">{selectedRoute.notes}</span>
                      </p>
                    )}
                  </div>

                  {/* Acciones operativas de la ruta */}
                  <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setLogisticsOpen(true)}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-xs font-bold text-amber-300 transition-colors"
                    >
                      <Scale className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">Hojas de Depósito</span>
                    </button>
                    {isAdmin && (
                      <>
                        <button
                          type="button"
                          onClick={openAddStopModal}
                          className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-gold/15 hover:bg-gold/25 border border-gold/35 text-xs font-bold text-gold transition-colors"
                        >
                          <Plus className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">Sumar pedido</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditRoute(selectedRoute)}
                          title="Editar nombre, repartidor o notas de esta ruta"
                          className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/85 hover:text-gold transition-colors"
                        >
                          <Pencil className="w-3.5 h-3.5 text-gold shrink-0" /> Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteRoute(selectedRoute)}
                          title="Eliminar ruta"
                          className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-red-500/10 hover:bg-red-500/15 border border-red-500/25 text-xs font-semibold text-red-400 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5 shrink-0" />
                          <span className="sm:hidden">Eliminar</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Tira de KPIs operativos (peso visual alto y escaneo instantáneo) */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 p-3.5 sm:p-4 bg-navy/40 border-b border-ivory/10">
                  <div className="rounded-xl bg-navy-light border border-ivory/15 px-3.5 py-2.5 min-w-0">
                    <p className="text-[11px] font-semibold text-ivory/55 uppercase tracking-wide">A cobrar</p>
                    <p className="text-lg sm:text-xl font-extrabold text-gold tabular-nums mt-0.5 truncate">
                      {fmtARS(pendingTotalAmount)}
                    </p>
                  </div>
                  <div className="rounded-xl bg-navy-light border border-ivory/15 px-3.5 py-2.5 min-w-0">
                    <p className="text-[11px] font-semibold text-ivory/55 uppercase tracking-wide">Pendientes</p>
                    <p className="text-lg sm:text-xl font-extrabold text-ivory tabular-nums mt-0.5">
                      {pendingTotalCount}
                    </p>
                  </div>
                  <div className="rounded-xl bg-navy-light border border-ivory/15 px-3.5 py-2.5 min-w-0">
                    <p className="text-[11px] font-semibold text-ivory/55 uppercase tracking-wide">Clientes</p>
                    <p className="text-lg sm:text-xl font-extrabold text-ivory tabular-nums mt-0.5">
                      {pendingClientsCount}
                    </p>
                  </div>
                  <div className="rounded-xl bg-navy-light border border-ivory/15 px-3.5 py-2.5 min-w-0">
                    <p className="text-[11px] font-semibold text-ivory/55 uppercase tracking-wide">Entregadas</p>
                    <p className="text-lg sm:text-xl font-extrabold text-emerald-400 tabular-nums mt-0.5">
                      {historyTotalCount}
                    </p>
                  </div>
                </div>

                {/* Sub-pestañas (Pendientes / Historial) + Buscador */}
                <div className="p-3.5 sm:px-4 flex flex-col sm:flex-row sm:items-center gap-2.5">
                  <div className="grid grid-cols-2 sm:inline-flex gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setRouteViewTab('pending')}
                      className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-bold transition-colors ${
                        routeViewTab === 'pending'
                          ? 'bg-gold text-navy border-gold'
                          : 'bg-navy/50 border-ivory/15 text-ivory/80 hover:border-gold/35'
                      }`}
                    >
                      <Clock className="w-3.5 h-3.5 shrink-0" />
                      <span>Pendientes</span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold tabular-nums ${
                          routeViewTab === 'pending' ? 'bg-navy/20 text-navy' : 'bg-white/10 text-ivory/75'
                        }`}
                      >
                        {pendingTotalCount}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setRouteViewTab('history')}
                      className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-bold transition-colors ${
                        routeViewTab === 'history'
                          ? 'bg-gold text-navy border-gold'
                          : 'bg-navy/50 border-ivory/15 text-ivory/80 hover:border-gold/35'
                      }`}
                    >
                      <History className="w-3.5 h-3.5 shrink-0" />
                      <span>Historial</span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold tabular-nums ${
                          routeViewTab === 'history' ? 'bg-navy/20 text-navy' : 'bg-white/10 text-ivory/75'
                        }`}
                      >
                        {historyTotalCount}
                      </span>
                    </button>
                  </div>

                  <MarqueeInput
                    wrapperClassName="flex-1 min-w-0"
                    leftIcon={<Search className="w-3.5 h-3.5 text-ivory/40" />}
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Buscar cliente, teléfono, #pedido o producto..."
                    className="py-2 bg-navy border border-ivory/15 focus:border-gold rounded-xl text-xs text-ivory outline-none"
                  />
                </div>
              </div>

              {/* ── Pestaña 1: Entregas Pendientes agrupadas por Cliente ── */}
              {routeViewTab === 'pending' ? (
                groupedPendingClients.length === 0 ? (
                  <div className="rounded-2xl bg-navy-light border border-ivory/15 py-12 px-4 text-center space-y-2.5">
                    <CheckCircle2 className="w-9 h-9 text-emerald-400/70 mx-auto" />
                    <p className="text-sm font-bold text-ivory/90">
                      {search ? 'No hay entregas pendientes para esa búsqueda' : 'No hay entregas pendientes en esta ruta'}
                    </p>
                    <p className="text-xs text-ivory/55 max-w-sm mx-auto">
                      Cuando cargues pedidos para clientes de esta zona van a aparecer agrupados acá.
                    </p>
                    {isAdmin && !search && (
                      <button
                        type="button"
                        onClick={openAddStopModal}
                        className="mt-1 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gold/15 hover:bg-gold/25 border border-gold/35 text-xs font-bold text-gold transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" /> Sumar pedido o cliente
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {groupedPendingClients.map((group, groupIdx) => {
                      const waHref = buildWhatsappHref(group.phone);
                      const cliMatch = group.clientId ? clients.find((c) => c.id === group.clientId) : null;
                      return (
                        <div
                          key={group.key}
                          className="rounded-2xl bg-navy-light border border-ivory/15 overflow-hidden"
                        >
                          {/* Cabecera del cliente con fuerte jerarquía visual y layout 100% responsive */}
                          <div className="px-4 py-3.5 bg-navy/55 border-b border-ivory/15 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="flex items-start gap-3 min-w-0">
                              <span className="w-8 h-8 rounded-xl bg-gold/15 border border-gold/30 text-gold text-xs font-extrabold tabular-nums flex items-center justify-center shrink-0 mt-0.5">
                                {groupIdx + 1}
                              </span>
                              <div className="min-w-0 space-y-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <h3 className="text-sm sm:text-base font-extrabold text-ivory break-words">
                                    {group.name}
                                  </h3>
                                  <span className="px-2 py-0.5 rounded-md bg-gold/15 border border-gold/25 text-gold text-[10px] font-extrabold shrink-0">
                                    {group.stops.length} {group.stops.length === 1 ? 'pedido' : 'pedidos'}
                                  </span>
                                </div>
                                {((group.address && group.address !== 'Sin dirección') || group.phone) && (
                                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ivory/60">
                                    {group.address && group.address !== 'Sin dirección' && (
                                      <span className="inline-flex items-center gap-1 break-words">
                                        <MapPin className="w-3.5 h-3.5 text-gold/75 shrink-0" />
                                        <span>{group.address}</span>
                                      </span>
                                    )}
                                    {group.phone && (
                                      waHref ? (
                                        <a
                                          href={waHref}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="inline-flex items-center gap-1 text-emerald-400 hover:underline font-semibold"
                                        >
                                          <MessageCircle className="w-3.5 h-3.5 shrink-0" /> {group.phone}
                                        </a>
                                      ) : (
                                        <span>{group.phone}</span>
                                      )
                                    )}
                                  </div>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center justify-between sm:justify-end gap-2.5 pt-2 sm:pt-0 border-t sm:border-t-0 border-ivory/10 shrink-0">
                              <div className="sm:text-right">
                                <p className="text-[10px] font-semibold text-ivory/50 uppercase tracking-wide">Total cliente</p>
                                <p className="text-base sm:text-lg font-extrabold text-gold tabular-nums leading-tight">
                                  {fmtARS(group.totalAmount)}
                                </p>
                              </div>
                              {cliMatch && (
                                <button
                                  type="button"
                                  onClick={() => setQuickOrderClient(cliMatch)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory hover:text-gold transition-colors shrink-0"
                                >
                                  <Plus className="w-3.5 h-3.5 text-gold" /> Pedido
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Pedidos pendientes de este cliente */}
                          <div className="divide-y divide-ivory/10">
                            {group.stops.map((stop) => {
                              const isPaid = Boolean(stop.orderMeta?.saleId);
                              const amount = Number(stop.orderMeta?.total ?? stop.amountToCollect ?? 0);
                              const stopIndex = selectedRoute.stops.findIndex((s) => s.id === stop.id);
                              const canCollect = !isPaid && amount > 0;

                              return (
                                <div key={stop.id} className="p-3.5 sm:px-4 space-y-3">
                                  <div className="flex items-center justify-between gap-2 flex-wrap">
                                    <div className="flex items-center gap-2 flex-wrap min-w-0">
                                      {stop.orderMeta?.orderNumber != null ? (
                                        <span className="inline-flex items-center gap-1 text-xs font-extrabold text-gold">
                                          <Package className="w-3.5 h-3.5 shrink-0" />
                                          Pedido #{String(stop.orderMeta.orderNumber).padStart(3, '0')}
                                        </span>
                                      ) : (
                                        <span className="text-xs font-bold text-ivory/80">Visita / Entrega</span>
                                      )}
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border bg-amber-500/15 border-amber-500/30 text-amber-300 text-[10px] font-bold">
                                        <Clock className="w-3 h-3" /> Pendiente
                                      </span>
                                      {isPaid && (
                                        <span className="px-2 py-0.5 rounded-md bg-sky-500/15 border border-sky-500/30 text-sky-300 text-[10px] font-bold">
                                          Cobrado
                                        </span>
                                      )}
                                    </div>
                                    <span className="text-sm sm:text-base font-extrabold text-ivory tabular-nums">
                                      {fmtARS(amount)}
                                    </span>
                                  </div>

                                  {stop.orderMeta && stop.orderMeta.items.length > 0 && (
                                    <div className="flex flex-wrap gap-1.5">
                                      {stop.orderMeta.items.map((it, idx) => (
                                        <span
                                          key={idx}
                                          className="inline-flex items-center flex-wrap gap-x-1.5 gap-y-0.5 max-w-full px-2.5 py-1 rounded-lg bg-navy/60 border border-ivory/15 text-xs text-ivory/85"
                                        >
                                          <span className="font-extrabold text-gold tabular-nums">{it.quantity}×</span>
                                          <span className="break-words">{it.name}</span>
                                          {it.actualWeightKg != null && it.actualWeightKg > 0 && (
                                            <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 text-[10px] font-bold tabular-nums">
                                              {it.actualWeightKg} kg
                                            </span>
                                          )}
                                          <span className="text-ivory/50 tabular-nums">{fmtARS(it.subtotal)}</span>
                                        </span>
                                      ))}
                                    </div>
                                  )}

                                  {stop.notes && (
                                    <p className="text-xs text-ivory/60 italic flex items-start gap-1.5 bg-navy/40 border border-ivory/10 rounded-xl px-3 py-2">
                                      <FileText className="w-3.5 h-3.5 shrink-0 mt-0.5 text-ivory/45" />
                                      <span className="break-words">{stop.notes}</span>
                                    </p>
                                  )}

                                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-ivory/10">
                                    <div className={`grid gap-2 ${canCollect ? 'grid-cols-2' : 'grid-cols-1'} sm:flex sm:items-center`}>
                                      <button
                                        type="button"
                                        disabled={busyStopId === stop.id}
                                        onClick={() => handleToggleStopDelivered(stop)}
                                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-500/35 text-emerald-300 text-xs font-bold transition-colors disabled:opacity-50"
                                      >
                                        {busyStopId === stop.id ? (
                                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                        ) : (
                                          <CheckCircle2 className="w-3.5 h-3.5" />
                                        )}
                                        Entregado
                                      </button>

                                      {canCollect && (
                                        <button
                                          type="button"
                                          onClick={() => setCollectStop(stop)}
                                          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold transition-colors"
                                        >
                                          <Banknote className="w-3.5 h-3.5" /> Cobrar
                                        </button>
                                      )}
                                    </div>

                                    <div className="flex items-center justify-end gap-1.5">
                                      <button
                                        type="button"
                                        disabled={stopIndex <= 0}
                                        onClick={() => handleMoveStop(stop.id, -1)}
                                        title="Subir orden"
                                        className="p-2 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory/70 disabled:opacity-30"
                                      >
                                        <ArrowUp className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={stopIndex >= selectedRoute.stops.length - 1}
                                        onClick={() => handleMoveStop(stop.id, 1)}
                                        title="Bajar orden"
                                        className="p-2 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory/70 disabled:opacity-30"
                                      >
                                        <ArrowDown className="w-3.5 h-3.5" />
                                      </button>
                                      {isAdmin && (
                                        <button
                                          type="button"
                                          onClick={() => handleRemoveStop(stop)}
                                          title="Quitar de la ruta"
                                          className="p-2 rounded-lg bg-red-500/10 hover:bg-red-500/15 border border-red-500/25 text-red-400"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )
              ) : (
                /* ── Pestaña 2: Historial de entregas completadas ── */
                historyStops.length === 0 ? (
                  <div className="rounded-2xl bg-navy-light border border-ivory/15 py-12 px-4 text-center space-y-2">
                    <History className="w-9 h-9 text-ivory/25 mx-auto" />
                    <p className="text-sm font-bold text-ivory/85">
                      {search ? 'No hay entregas en el historial para esa búsqueda' : 'Todavía no hay entregas completadas en esta ruta'}
                    </p>
                    <p className="text-xs text-ivory/55 max-w-sm mx-auto">
                      A medida que marques pedidos como <strong>Entregado</strong> van a quedar registrados acá.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {historyStops.map((stop) => {
                      const amount = Number(stop.orderMeta?.total ?? stop.amountToCollect ?? 0);
                      const isPaid = Boolean(stop.orderMeta?.saleId);
                      return (
                        <div
                          key={stop.id}
                          className="rounded-2xl bg-navy-light border border-ivory/15 p-4 space-y-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 flex-wrap min-w-0">
                              <span className="text-sm font-extrabold text-ivory break-words">{stop.label}</span>
                              {stop.orderMeta?.orderNumber != null && (
                                <span className="text-xs font-extrabold text-gold">
                                  #{String(stop.orderMeta.orderNumber).padStart(3, '0')}
                                </span>
                              )}
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-[10px] font-bold">
                                <CheckCircle2 className="w-3 h-3" /> Entregado
                              </span>
                              {isPaid && (
                                <span className="px-2 py-0.5 rounded-md bg-sky-500/15 border border-sky-500/30 text-sky-300 text-[10px] font-bold">
                                  Cobrado
                                </span>
                              )}
                            </div>
                            <span className="text-sm sm:text-base font-extrabold text-ivory tabular-nums">{fmtARS(amount)}</span>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ivory/55">
                            {stop.completedAt && (
                              <span>
                                Entregado: {new Date(stop.completedAt).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })}
                              </span>
                            )}
                            {stop.address && stop.address !== 'Sin dirección' && (
                              <span className="inline-flex items-center gap-1 break-words">
                                <MapPin className="w-3 h-3 shrink-0 text-gold/70" /> {stop.address}
                              </span>
                            )}
                          </div>

                          {stop.orderMeta && stop.orderMeta.items.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                              {stop.orderMeta.items.map((it, idx) => (
                                <span
                                  key={idx}
                                  className="inline-flex items-center flex-wrap gap-1 max-w-full px-2.5 py-1 rounded-lg bg-navy/60 border border-ivory/15 text-xs text-ivory/80"
                                >
                                  <span className="font-bold text-gold tabular-nums">{it.quantity}×</span>
                                  <span className="break-words">{it.name}</span>
                                  {it.actualWeightKg != null && it.actualWeightKg > 0 && (
                                    <span className="text-emerald-400 font-semibold tabular-nums">({it.actualWeightKg} kg)</span>
                                  )}
                                </span>
                              ))}
                            </div>
                          )}

                          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-ivory/10">
                            {!isPaid && amount > 0 && (
                              <button
                                type="button"
                                onClick={() => setCollectStop(stop)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold"
                              >
                                <Banknote className="w-3.5 h-3.5" /> Cobrar
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={busyStopId === stop.id}
                              onClick={() => handleToggleStopDelivered(stop)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/80"
                            >
                              Volver a pendiente
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )
              )}
            </div>
          )}
        </>
      )}

      {/* ── Modal: Crear o Editar Ruta Fija ── */}
      {routeModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/70 backdrop-blur-sm">
          <form
            onSubmit={handleSaveRoute}
            className="w-full max-w-md max-h-[92dvh] overflow-y-auto rounded-2xl bg-navy border border-ivory/15 shadow-2xl p-4 sm:p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-ivory truncate">
                {editingRoute ? `Editar ruta — ${editingRoute.name}` : 'Nueva ruta / zona fija'}
              </h3>
              <button
                type="button"
                onClick={() => { setRouteModalOpen(false); setEditingRoute(null); }}
                className="p-1.5 rounded-lg text-ivory/50 hover:text-ivory hover:bg-white/5 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-ivory/75 mb-1">Nombre de la ruta *</label>
                <input
                  required
                  autoFocus
                  autoComplete="off"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Ej: Zona Norte, Centro, Martes y Jueves..."
                  className="w-full px-3 py-2 rounded-xl bg-navy-light border border-ivory/15 focus:border-gold text-sm text-ivory outline-none"
                />
              </div>

              {employees.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-ivory/75 mb-1">Repartidor asignado (opcional)</label>
                  <CustomSelect
                    value={newAssignedId}
                    onChange={setNewAssignedId}
                    options={[
                      { value: '', label: 'Sin asignar' },
                      ...employees.map((e) => ({ value: e.id, label: e.name })),
                    ]}
                    buttonClassName="!py-2 !px-3 !text-xs !rounded-xl !border-ivory/15"
                  />
                </div>
              )}

              {priceLists.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-ivory/75 mb-1">Lista de precios sugerida (opcional)</label>
                  <CustomSelect
                    value={newPriceListId}
                    onChange={setNewPriceListId}
                    options={[
                      { value: '', label: 'Precio base' },
                      ...priceLists.map((pl) => ({ value: pl.id, label: pl.name })),
                    ]}
                    buttonClassName="!py-2 !px-3 !text-xs !rounded-xl !border-ivory/15"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-ivory/75 mb-1">Notas (opcional)</label>
                <input
                  autoComplete="off"
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  placeholder="Ej: Sale a las 08:30 hs..."
                  className="w-full px-3 py-2 rounded-xl bg-navy-light border border-ivory/15 focus:border-gold text-sm text-ivory outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-ivory/10">
              <button
                type="button"
                onClick={() => { setRouteModalOpen(false); setEditingRoute(null); }}
                className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/75"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingRoute || !newName.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold disabled:opacity-50"
              >
                {savingRoute ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : editingRoute ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                {editingRoute ? 'Guardar cambios' : 'Crear ruta'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ── Modal: Sumar Pedido o Cliente a la Ruta ── */}
      {addStopOpen && selectedRoute && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/70 backdrop-blur-sm">
          <div className="w-full max-w-lg h-[86dvh] sm:h-[580px] max-h-[92dvh] flex flex-col rounded-2xl bg-navy border border-ivory/15 shadow-2xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-ivory/10 flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-ivory truncate">Sumar a “{selectedRoute.name}”</h3>
                <p className="text-[11px] text-ivory/55">Elegí pedidos pendientes o clientes para agrupar en esta ruta.</p>
              </div>
              <button
                type="button"
                onClick={() => setAddStopOpen(false)}
                className="p-1.5 rounded-lg text-ivory/50 hover:text-ivory hover:bg-white/5 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-4 sm:px-5 pt-2.5 grid grid-cols-2 gap-1.5 border-b border-ivory/10 shrink-0">
              <button
                type="button"
                onClick={() => setAddStopTab('orders')}
                className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-bold border-b-2 transition-colors min-w-0 ${
                  addStopTab === 'orders' ? 'border-gold text-gold' : 'border-transparent text-ivory/55 hover:text-ivory'
                }`}
              >
                <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Pedidos ({pendingOrders.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setAddStopTab('clients')}
                className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-bold border-b-2 transition-colors min-w-0 ${
                  addStopTab === 'clients' ? 'border-gold text-gold' : 'border-transparent text-ivory/55 hover:text-ivory'
                }`}
              >
                <Users className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Clientes ({clients.length})</span>
              </button>
            </div>

            <div className="px-4 sm:px-5 pt-3 shrink-0">
              <MarqueeInput
                leftIcon={<Search className="w-3.5 h-3.5 text-ivory/40" />}
                value={addSearch}
                onChange={(e) => setAddSearch(e.target.value)}
                placeholder={addStopTab === 'orders' ? 'Buscar pedido por cliente o número...' : 'Buscar cliente por nombre o teléfono...'}
                className="py-2 bg-navy-light border border-ivory/15 focus:border-gold rounded-xl text-xs text-ivory outline-none"
              />
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-2">
              {addStopTab === 'orders' ? (
                (() => {
                  const q = addSearch.trim().toLowerCase();
                  const existingOrderIds = new Set(selectedRoute.stops.map((s) => s.orderId).filter(Boolean));
                  const list = pendingOrders.filter((o) => {
                    if (existingOrderIds.has(o.id)) return false;
                    if (!q) return true;
                    return (
                      (o.customerName || '').toLowerCase().includes(q) ||
                      String(o.orderNumber).includes(q) ||
                      (o.deliveryAddress || '').toLowerCase().includes(q)
                    );
                  });
                  if (list.length === 0) {
                    return <p className="text-xs text-ivory/50 text-center py-8">No hay pedidos pendientes para agregar.</p>;
                  }
                  return list.map((o) => {
                    const checked = selectedOrderIds.includes(o.id);
                    return (
                      <label
                        key={o.id}
                        className={`flex items-center justify-between gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${
                          checked ? 'bg-gold/15 border-gold/40' : 'bg-navy-light border-ivory/15 hover:border-ivory/30'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedOrderIds((prev) =>
                                prev.includes(o.id) ? prev.filter((id) => id !== o.id) : [...prev, o.id],
                              )
                            }
                            className="accent-gold rounded shrink-0"
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-ivory truncate">
                              #{String(o.orderNumber).padStart(3, '0')} · {o.customerName || 'Cliente'}
                            </p>
                            {o.deliveryAddress && (
                              <p className="text-[11px] text-ivory/55 truncate">{o.deliveryAddress}</p>
                            )}
                          </div>
                        </div>
                        <span className="text-xs font-extrabold text-gold tabular-nums shrink-0">{fmtARS(o.total)}</span>
                      </label>
                    );
                  });
                })()
              ) : (
                (() => {
                  const q = addSearch.trim().toLowerCase();
                  const list = clients.filter(
                    (c) => !q || c.name.toLowerCase().includes(q) || (c.phone || '').includes(q),
                  );
                  if (list.length === 0) {
                    return <p className="text-xs text-ivory/50 text-center py-8">No se encontraron clientes.</p>;
                  }
                  return list.slice(0, 60).map((c) => (
                    <div
                      key={c.id}
                      className="flex items-center justify-between gap-2 p-3 rounded-xl bg-navy-light border border-ivory/15"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-ivory truncate">{c.name}</p>
                        <p className="text-[11px] text-ivory/55 truncate">
                          {[c.phone, c.address].filter(Boolean).join(' · ') || 'Sin datos extra'}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={addingStops}
                        onClick={() => handleAddClientStop(c)}
                        className="px-2.5 py-1.5 rounded-lg bg-gold/15 hover:bg-gold/25 border border-gold/30 text-xs font-bold text-gold shrink-0"
                      >
                        + Sumar
                      </button>
                    </div>
                  ));
                })()
              )}
            </div>

            <div className="px-5 py-3 border-t border-ivory/10 flex items-center justify-end gap-2 shrink-0 bg-navy-light/50">
              <button
                type="button"
                onClick={() => setAddStopOpen(false)}
                className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/75"
              >
                Cerrar
              </button>
              {addStopTab === 'orders' && (
                <button
                  type="button"
                  disabled={addingStops || selectedOrderIds.length === 0}
                  onClick={handleAddSelectedOrders}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold disabled:opacity-50"
                >
                  {addingStops ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                  Sumar seleccionados ({selectedOrderIds.length})
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── Modal: Hojas de Depósito (Pesables, No Pesables, Hoja de Ruta) ── */}
      {logisticsOpen && selectedRoute && (
        <RouteLogisticsModal
          routeId={selectedRoute.id}
          routeName={selectedRoute.name}
          availableRoutes={routes.map((r) => ({ id: r.id, name: r.name }))}
          onChangeRoute={(next) => setSelectedId(next.id)}
          storeName={tenant?.name ?? 'Mi Comercio'}
          isAdmin={isAdmin}
          onClose={() => setLogisticsOpen(false)}
          onUpdated={() => { void loadRoutes(true); }}
        />
      )}

      {/* ── Modal: Cobrar pedido en Ruta ── */}
      {collectStop && selectedRoute && (
        <RouteCollectModal
          routeId={selectedRoute.id}
          stop={collectStop}
          disabledPaymentMethods={tenant?.disabledPaymentMethods ?? []}
          onClose={() => setCollectStop(null)}
          onCollected={() => {
            setCollectStop(null);
            void loadRoutes(true);
          }}
        />
      )}

      {/* ── Modal: Nuevo Pedido rápido para un cliente de la Ruta ── */}
      {quickOrderClient && (
        <ClientQuickOrderModal
          client={quickOrderClient}
          defaultMode="ORDER"
          onClose={() => setQuickOrderClient(null)}
          onSuccess={() => {
            setQuickOrderClient(null);
            void loadRoutes(true);
          }}
        />
      )}
    </div>
  );
}
