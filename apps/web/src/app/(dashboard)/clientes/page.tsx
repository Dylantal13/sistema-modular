'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import dynamic from 'next/dynamic';
import { motion } from 'framer-motion';
import { UserRound, Search, Plus, MapPin, Pencil, Trash2, Loader2, Award, Gift, History, Upload, ShoppingBag, Route as RouteIcon, AlertTriangle, Layers, CheckCircle2 } from 'lucide-react';
import Link from 'next/link';
import api from '@/lib/api';
import { toast } from 'sonner';
import { useAuth } from '@/context/AuthContext';
import { useUndoRedo } from '@/context/UndoRedoContext';
import EntityExcelImportModal from '@/components/ui/EntityExcelImportModal';
import ClientFormModal from '@/components/clients/ClientFormModal';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { MarqueeInput, MarqueeText } from '@/components/ui/MarqueeText';
import { hasNewClientDraft, hasQuickOrderDraft } from '@/lib/draft-storage';

const ClientHistoryDrawer = dynamic(() => import('@/components/clients/ClientHistoryDrawer'), { ssr: false });
const ClientQuickOrderModal = dynamic(() => import('@/components/clients/ClientQuickOrderModal'), { ssr: false });

interface Client {
  id: string;
  customerCode?: string | null;
  name: string;
  email: string | null;
  phone: string | null;
  document: string | null;
  address?: string | null;
  tags: string | null;
  pointsBalance?: number;
  source?: string;
  isActive: boolean;
  creditAccount: { id: string; limit: number; balance: number; isActive: boolean } | null;
  routes?: Array<{ id: string; name: string }>;
}

export default function ClientsPage() {
  const { subscription, tenant, user } = useAuth();
  const isAdmin = user?.role === 'ADMIN' || user?.role === 'FRANCHISE_ADMIN';
  const routesEnabled = Boolean(subscription?.hasRoutes && !(tenant?.disabledModules ?? []).includes('hasRoutes'));
  const { pushAction } = useUndoRedo();
  const [clients, setClients] = useState<Client[]>([]);
  const [total, setTotal] = useState(0);
  const [unassignedPriceListCount, setUnassignedPriceListCount] = useState(0);
  const [priceLists, setPriceLists] = useState<Array<{ id: string; name: string; adjustmentPct: string | number }>>([]);
  const [bulkPriceListId, setBulkPriceListId] = useState('');
  const [applyingBulkList, setApplyingBulkList] = useState(false);
  const [visibleLimit, setVisibleLimit] = useState(20);
  const [loadingMore, setLoadingMore] = useState(false);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [routeFilter, setRouteFilter] = useState('');
  const [availableRoutes, setAvailableRoutes] = useState<Array<{ id: string; name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const hasLoadedRef = useRef(false);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Client | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Client | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [historyClientId, setHistoryClientId] = useState<string | null>(null);
  const [quickOrderClient, setQuickOrderClient] = useState<Client | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [, setDraftTick] = useState(0);

  useEffect(() => {
    const bump = () => setDraftTick((n) => n + 1);
    window.addEventListener('sm-drafts-changed', bump);
    return () => window.removeEventListener('sm-drafts-changed', bump);
  }, []);
  const [loyaltyMeta, setLoyaltyMeta] = useState<{ isEnabled: boolean; pointsLabel: string; minRewardCost: number | null }>({
    isEnabled: false,
    pointsLabel: 'Puntos',
    minRewardCost: null,
  });

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 150);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    if (!routesEnabled) {
      setAvailableRoutes([]);
      setRouteFilter('');
      return;
    }
    api.get('/routes')
      .then((res) => {
        const list = Array.isArray(res.data?.routes) ? res.data.routes : Array.isArray(res.data) ? res.data : [];
        setAvailableRoutes(
          list
            .filter((r: any) => r && r.id && r.name)
            .map((r: any) => ({ id: String(r.id), name: String(r.name) })),
        );
      })
      .catch(() => {});
  }, [routesEnabled]);

  useEffect(() => {
    if (!isAdmin) return;
    api.get<Array<{ id: string; name: string; adjustmentPct: string | number }>>('/price-lists')
      .then(({ data }) => {
        if (Array.isArray(data)) {
          setPriceLists(data);
          if (data.length > 0) setBulkPriceListId((prev) => prev || data[0].id);
        }
      })
      .catch(() => {});
  }, [isAdmin]);

  const fetchClients = useCallback(async (customLimit?: number) => {
    const reqLimit = customLimit ?? visibleLimit;
    if (!hasLoadedRef.current) setLoading(true);
    else if (customLimit && customLimit > visibleLimit) setLoadingMore(true);
    try {
      const params = new URLSearchParams({ page: '1', limit: String(reqLimit) });
      if (debouncedSearch) params.set('search', debouncedSearch);
      if (routeFilter) params.set('routeId', routeFilter);
      const { data } = await api.get(`/clients?${params}`, { headers: { 'x-no-cache': '1' } });
      setClients(data.clients);
      setTotal(data.total);
      if (typeof data.unassignedPriceListCount === 'number') {
        setUnassignedPriceListCount(data.unassignedPriceListCount);
      }
      if (data.loyalty) setLoyaltyMeta(data.loyalty);
      hasLoadedRef.current = true;
    } catch { toast.error('Error al cargar clientes'); }
    finally { setLoading(false); setLoadingMore(false); }
  }, [visibleLimit, debouncedSearch, routeFilter]);

  useEffect(() => { fetchClients(); }, [fetchClients]);

  const handleBulkAssignPriceList = async () => {
    if (!bulkPriceListId) {
      toast.warning('Elegí una lista de precios');
      return;
    }
    setApplyingBulkList(true);
    try {
      const { data } = await api.post<{ updated: number; priceListName: string }>('/clients/bulk-assign-price-list', {
        priceListId: bulkPriceListId,
      });
      toast.success(`Lista "${data.priceListName}" aplicada a ${data.updated} ${data.updated === 1 ? 'cliente' : 'clientes'} sin lista`);
      await fetchClients();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo aplicar la lista de precios');
    } finally {
      setApplyingBulkList(false);
    }
  };

  const openEdit = (c: Client) => {
    setEditing(c);
    setShowForm(true);
  };

  const handleDeleteClient = async (client: Client) => {
    setDeleting(true);
    try {
      const { data } = await api.delete<{ message?: string }>(`/clients/${client.id}`);
      toast.success(data?.message ?? `Cliente "${client.name}" eliminado`);
      setDeleteTarget(null);
      if (editing?.id === client.id) { setShowForm(false); setEditing(null); }
      await fetchClients();
      pushAction({
        label: `Eliminar cliente "${client.name}"`,
        undo: async () => {
          await api.post(`/clients/${client.id}/restore`);
          await fetchClients();
        },
        redo: async () => {
          await api.delete(`/clients/${client.id}`);
          await fetchClients();
        },
      });
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Error al eliminar el cliente');
    } finally {
      setDeleting(false);
    }
  };

  const hasMoreClients = clients.length < total;

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-ivory">Clientes</h1>
          <p className="text-sm text-ivory/40">{total} clientes registrados</p>
        </div>
        <div className="w-full sm:w-auto grid grid-cols-2 sm:flex sm:items-center gap-2">
          {loyaltyMeta.isEnabled && (
            <Link
              href="/settings#puntos"
              className="col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 sm:py-2 rounded-xl bg-white/5 hover:bg-gold/15 border border-ivory/15 hover:border-gold/35 text-xs font-semibold text-ivory/75 hover:text-gold transition-colors min-w-0"
            >
              <Award className="w-3.5 h-3.5 text-gold shrink-0" />
              <MarqueeText text={`Configurar ${loyaltyMeta.pointsLabel}`} />
            </Link>
          )}
          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 sm:py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/75 hover:text-ivory transition-colors min-w-0"
          >
            <Upload className="w-3.5 h-3.5 text-gold shrink-0" />
            <MarqueeText text="Importar Excel" />
          </button>
          <button
            type="button"
            onClick={() => { setEditing(null); setShowForm(true); }}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 sm:py-2 bg-gold/90 hover:bg-gold text-navy font-semibold text-xs sm:text-sm rounded-xl transition-colors min-w-0"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <MarqueeText text={hasNewClientDraft(tenant?.id) ? 'Borrador cliente' : 'Nuevo cliente'} />
          </button>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
        <div className="flex-1 min-w-0">
          <MarqueeInput
            value={search}
            onChange={(e) => { setSearch(e.target.value); setVisibleLimit(20); }}
            leftIcon={<Search className="w-4 h-4 text-ivory/30" />}
            placeholder="Buscar por nombre, código, teléfono, email o documento..."
            className="py-2.5 bg-navy-light border border-gold/15 rounded-xl text-sm text-ivory focus:outline-none focus:border-gold/50"
          />
        </div>
        {routesEnabled && (
          <>
            {/* Mobile: pills de selección rápida con 1 toque */}
            <div className="sm:hidden flex items-center gap-1.5 overflow-x-auto pb-1 -mx-1 px-1 no-scrollbar">
              {([
                { value: '', label: 'Todas' },
                { value: 'UNASSIGNED', label: 'Sin ruta' },
                ...availableRoutes.map((r) => ({ value: r.id, label: r.name })),
              ]).map((opt) => {
                const active = routeFilter === opt.value;
                return (
                  <button
                    key={opt.value || 'ALL'}
                    type="button"
                    onClick={() => { setRouteFilter(opt.value); setVisibleLimit(20); }}
                    className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-gold text-navy border-gold font-bold'
                        : 'bg-navy-light border-ivory/15 text-ivory/75 hover:border-gold/35'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {/* Desktop: selector desplegable */}
            <div className="hidden sm:block sm:w-64 shrink-0">
              <CustomSelect
                value={routeFilter}
                onChange={(v) => { setRouteFilter(v); setVisibleLimit(20); }}
                options={[
                  { value: '', label: 'Todas las rutas / zonas' },
                  { value: 'UNASSIGNED', label: 'Sin ruta asignada' },
                  ...availableRoutes.map((r) => ({ value: r.id, label: r.name })),
                ]}
                buttonClassName="!py-2.5 !px-3 !text-sm !rounded-xl !bg-navy-light !border-gold/15"
              />
            </div>
          </>
        )}
      </div>

      {/* Asignación rápida de Lista de Precios a todos los clientes sin lista */}
      {isAdmin && unassignedPriceListCount > 0 && priceLists.length > 0 && (
        <div className="rounded-xl bg-gold/10 border border-gold/25 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <Layers className="w-4 h-4 text-gold shrink-0" />
            <div className="min-w-0 space-y-0.5">
              <p className="text-xs font-semibold text-ivory">
                Hay <strong className="text-gold">{unassignedPriceListCount}</strong> {unassignedPriceListCount === 1 ? 'cliente sin lista de precios' : 'clientes sin lista de precios'}. Asigná una a todos de una vez:
              </p>
              <Link
                href="/inventory?tab=price-lists"
                onClick={() => {
                  try {
                    sessionStorage.setItem(
                      'sm_inventory_nav_intent',
                      JSON.stringify({ tab: 'price-lists', at: Date.now() }),
                    );
                  } catch {
                    /* ignore */
                  }
                }}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-gold hover:underline"
              >
                Ver listas de precios →
              </Link>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <div className="w-48 sm:w-52">
              <CustomSelect
                value={bulkPriceListId}
                onChange={setBulkPriceListId}
                options={priceLists.map((pl) => {
                  const pct = Number(pl.adjustmentPct || 0);
                  const pctTag = pct > 0 ? ` (+${pct}%)` : pct < 0 ? ` (${pct}%)` : '';
                  return { value: pl.id, label: `${pl.name}${pctTag}` };
                })}
                buttonClassName="!py-1.5 !px-2.5 !text-xs !rounded-lg !border-ivory/20"
              />
            </div>
            <button
              type="button"
              disabled={applyingBulkList || !bulkPriceListId}
              onClick={() => void handleBulkAssignPriceList()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gold hover:bg-gold-light text-navy text-xs font-extrabold disabled:opacity-50 whitespace-nowrap"
            >
              {applyingBulkList ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
              <span>Aplicar a todos</span>
            </button>
          </div>
        </div>
      )}

      {showForm && (
        <ClientFormModal
          mode="clients"
          editing={editing}
          onClose={() => { setShowForm(false); setEditing(null); }}
          onSaved={() => {
            setShowForm(false);
            setEditing(null);
            fetchClients();
          }}
          onRequestDelete={(target) => {
            const full = clients.find((item) => item.id === target.id) ?? editing;
            if (full) {
              setShowForm(false);
              setEditing(null);
              setDeleteTarget(full);
            }
          }}
        />
      )}

      <div className="bg-navy-light border border-gold/10 rounded-xl overflow-hidden">
        {/* Vista tarjetas para mobile y tablet (< lg) — sin scroll horizontal ni columnas cortadas */}
        <div className="lg:hidden divide-y divide-gold/10">
          {loading ? (
            <div className="px-5 py-10 flex justify-center">
              <div className="w-6 h-6 border-2 border-gold border-t-transparent rounded-full animate-spin" />
            </div>
          ) : clients.length === 0 ? (
            <div className="px-5 py-8 text-center text-ivory/35 text-sm">No se encontraron clientes</div>
          ) : clients.map((c) => {
            const pts = c.pointsBalance ?? 0;
            const canRedeem = loyaltyMeta.isEnabled && loyaltyMeta.minRewardCost !== null && pts >= loyaltyMeta.minRewardCost;
            const clientRoutes = c.routes ?? [];
            const missingRoute = routesEnabled && clientRoutes.length === 0;
            return (
              <div
                key={c.id}
                onClick={() => setHistoryClientId(c.id)}
                className={`p-4 space-y-3 transition-colors cursor-pointer ${
                  missingRoute
                    ? 'bg-amber-500/[0.08] hover:bg-amber-500/[0.13] border-l-4 border-l-amber-400'
                    : 'hover:bg-white/[4%]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 bg-gold/10 border border-gold/15 rounded-lg flex items-center justify-center shrink-0">
                      <UserRound className="w-4 h-4 text-gold/70" />
                    </div>
                    <div className="min-w-0">
                      <p className="font-semibold text-ivory text-sm truncate">{c.name}</p>
                      <p className="text-[11px] font-mono text-ivory/40 truncate">
                        {[c.customerCode, c.document].filter(Boolean).join(' · ') || 'Sin documento'}
                      </p>
                    </div>
                  </div>
                  <span className={`shrink-0 inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                    c.isActive
                      ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40'
                      : 'bg-rose-500/15 text-rose-400 border-rose-500/40'
                  }`}>
                    {c.isActive ? 'Activo' : 'Inactivo'}
                  </span>
                </div>

                {(c.email || c.phone || c.address) && (
                  <div className="text-xs text-ivory/60 space-y-0.5 break-all">
                    {c.email && <p>{c.email}</p>}
                    {c.phone && <p className="text-ivory/45">{c.phone}</p>}
                    {c.address && (
                      <p className="text-ivory/45 inline-flex items-center gap-1 break-words">
                        <MapPin className="w-3 h-3 text-gold/60 shrink-0" />
                        <span>{c.address}</span>
                      </p>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-ivory/10">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {loyaltyMeta.isEnabled && (
                      <span className={`px-2 py-0.5 text-[11px] font-bold rounded-lg border tabular-nums ${
                        pts > 0 ? 'bg-gold/12 text-gold border-gold/30' : 'bg-white/5 text-ivory/45 border-ivory/10'
                      }`}>
                        {loyaltyMeta.pointsLabel}: {pts}
                      </span>
                    )}
                    {canRedeem && (
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-bold text-emerald-300">
                        <Gift className="w-3 h-3" /> Canje
                      </span>
                    )}
                    {routesEnabled && (
                      clientRoutes.length > 0 ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-lg border bg-sky-500/15 text-sky-300 border-sky-500/30">
                          <RouteIcon className="w-3 h-3" /> {clientRoutes.map((r) => r.name).join(', ')}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold rounded-lg border bg-amber-500/20 text-amber-300 border-amber-400/50">
                          <AlertTriangle className="w-3 h-3" /> Sin ruta
                        </span>
                      )
                    )}
                    {c.creditAccount && (
                      <span className={`px-2 py-0.5 text-[11px] font-semibold rounded-lg border tabular-nums ${
                        Number(c.creditAccount.balance) > 0
                          ? 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                          : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                      }`}>
                        Cta. Cte.: ${Number(c.creditAccount.balance).toLocaleString('es-AR')}
                      </span>
                    )}
                  </div>

                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); setQuickOrderClient(c); }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-gold hover:bg-gold-light text-navy text-xs font-extrabold transition-colors"
                      title="Cargar pedido directo para este cliente"
                    >
                      <ShoppingBag className="w-3.5 h-3.5" /> {hasQuickOrderDraft(tenant?.id, c.id) ? 'Borrador' : '+ Pedido'}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); setHistoryClientId(c.id); }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-500/15 hover:bg-indigo-600 border border-indigo-500/35 text-indigo-300 hover:text-white text-xs font-bold transition-colors"
                    >
                      <History className="w-3.5 h-3.5" /> Ficha
                    </button>
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); openEdit(c); }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500 border border-amber-500/35 text-amber-300 hover:text-white text-xs font-bold transition-colors"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); setDeleteTarget(c); }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-600 border border-rose-500/35 text-rose-300 hover:text-white text-xs font-bold transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Vista tabla completa para desktop (lg+) */}
        <div className="hidden lg:block overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-gold/5">
              <th className="text-left px-5 py-3 text-ivory/40 font-medium text-xs">Nombre</th>
              <th className="text-left px-5 py-3 text-ivory/40 font-medium text-xs">Contacto</th>
              <th className="text-left px-5 py-3 text-ivory/40 font-medium text-xs">Documento</th>
              {routesEnabled && (
                <th className="text-left px-5 py-3 text-ivory/40 font-medium text-xs">Ruta</th>
              )}
              {loyaltyMeta.isEnabled && (
                <th className="text-left px-5 py-3 text-ivory/40 font-medium text-xs">{loyaltyMeta.pointsLabel}</th>
              )}
              <th className="text-left px-5 py-3 text-ivory/40 font-medium text-xs">Cta. Cte.</th>
              <th className="text-left px-5 py-3 text-ivory/40 font-medium text-xs">Estado</th>
              <th className="text-right px-5 py-3 text-ivory/40 font-medium text-xs">Acciones</th>
            </tr></thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={7} className="px-5 py-8 text-center">
                  <div className="w-6 h-6 border-2 border-gold border-t-transparent rounded-full animate-spin mx-auto" />
                </td></tr>
              ) : clients.length === 0 ? (
                <tr><td colSpan={7} className="px-5 py-8 text-center text-ivory/30 text-sm">No se encontraron clientes</td></tr>
              ) : clients.map((c) => {
                const pts = c.pointsBalance ?? 0;
                const canRedeem = loyaltyMeta.isEnabled && loyaltyMeta.minRewardCost !== null && pts >= loyaltyMeta.minRewardCost;
                const clientRoutes = c.routes ?? [];
                const missingRoute = routesEnabled && clientRoutes.length === 0;
                return (
                <tr
                  key={c.id}
                  className={`group border-b border-gold/5 transition-colors cursor-pointer ${
                    missingRoute
                      ? 'bg-amber-500/[0.08] hover:bg-amber-500/[0.14]'
                      : 'hover:bg-white/[4%]'
                  }`}
                  onClick={() => setHistoryClientId(c.id)}
                >
                  <td className="px-5 py-3">
                    <div className="flex items-center gap-2.5">
                      <div className="w-7 h-7 bg-gold/10 border border-gold/15 rounded-lg flex items-center justify-center shrink-0">
                        <UserRound className="w-3.5 h-3.5 text-gold/70" />
                      </div>
                      <div className="min-w-0">
                        <p className="font-medium text-ivory/90 group-hover:text-gold transition-colors truncate">{c.name}</p>
                        {c.customerCode && (
                          <p className="text-[10px] font-mono text-ivory/35">{c.customerCode}</p>
                        )}
                      </div>
                    </div>
                  </td>
                  <td className="px-5 py-3">
                    <p className="text-ivory/60 text-xs">{c.email || '—'}</p>
                    <p className="text-ivory/35 text-xs">{c.phone || '—'}</p>
                    {c.address && (
                      <p className="text-ivory/40 text-[11px] flex items-center gap-1 mt-0.5 truncate max-w-[220px]" title={c.address}>
                        <MapPin className="w-3 h-3 text-gold/60 shrink-0" />
                        <span className="truncate">{c.address}</span>
                      </p>
                    )}
                  </td>
                  <td className="px-5 py-3 text-ivory/45 text-xs">{c.document || '—'}</td>
                  {routesEnabled && (
                    <td className="px-5 py-3">
                      {clientRoutes.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {clientRoutes.map((r) => (
                            <span
                              key={r.id}
                              className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-lg border bg-sky-500/15 text-sky-300 border-sky-500/30"
                            >
                              <RouteIcon className="w-3 h-3 shrink-0" />
                              {r.name}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] font-bold rounded-lg border bg-amber-500/20 text-amber-300 border-amber-400/50">
                          <AlertTriangle className="w-3 h-3 shrink-0" /> Sin ruta
                        </span>
                      )}
                    </td>
                  )}
                  {loyaltyMeta.isEnabled && (
                    <td className="px-5 py-3">
                      <div className="inline-flex items-center gap-1.5">
                        <span className={`px-2 py-0.5 text-xs font-bold rounded-lg border tabular-nums ${
                          pts > 0
                            ? 'bg-gold/12 text-gold border-gold/30'
                            : 'bg-white/5 text-ivory/40 border-ivory/10'
                        }`}>
                          {pts}
                        </span>
                        {canRedeem && (
                          <span
                            title="Tiene recompensa disponible para canjear"
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-bold text-emerald-300"
                          >
                            <Gift className="w-3 h-3" />
                          </span>
                        )}
                      </div>
                    </td>
                  )}
                  <td className="px-5 py-3">
                    {c.creditAccount ? (
                      <span className={`px-2 py-0.5 text-xs rounded border ${Number(c.creditAccount.balance) > 0 ? 'bg-amber-500/20 text-amber-300 border-amber-500/30' : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'}`}>
                        ${Number(c.creditAccount.balance).toLocaleString('es-AR')}
                      </span>
                    ) : <span className="text-ivory/25 text-xs">—</span>}
                  </td>
                  <td className="px-5 py-3">
                    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                      c.isActive
                        ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40'
                        : 'bg-rose-500/15 text-rose-400 border-rose-500/40'
                    }`}>
                      {c.isActive ? 'Activo' : 'Inactivo'}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-right">
                    <div className="inline-flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); setQuickOrderClient(c); }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-gold hover:bg-gold-light text-navy text-xs font-extrabold transition-colors"
                        title="Cargar pedido directo para este cliente (sin cobrar)"
                      >
                        <ShoppingBag className="w-3.5 h-3.5" />
                        <span>{hasQuickOrderDraft(tenant?.id, c.id) ? 'Borrador' : '+ Pedido'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); setHistoryClientId(c.id); }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-500/15 hover:bg-indigo-600 border border-indigo-500/35 text-indigo-300 hover:text-white text-xs font-bold transition-colors"
                        title="Ver ficha 360°, Cuenta Corriente e historial"
                      >
                        <History className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Ver ficha</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); openEdit(c); }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500 border border-amber-500/35 text-amber-300 hover:text-white text-xs font-bold transition-colors"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Editar</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); setDeleteTarget(c); }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-600 border border-rose-500/35 text-rose-300 hover:text-white text-xs font-bold transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Eliminar</span>
                      </button>
                    </div>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {total > 0 && (
          <div className="px-4 sm:px-5 py-3 border-t border-ivory/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <span className="text-xs text-ivory/55 tabular-nums">
              Mostrando <strong className="text-ivory">{clients.length}</strong> de <strong className="text-ivory">{total}</strong> {total === 1 ? 'cliente' : 'clientes'}
            </span>
            {hasMoreClients && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={() => {
                    const next = Math.min(total, visibleLimit + 30);
                    setVisibleLimit(next);
                  }}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-bold text-ivory disabled:opacity-50 transition-colors"
                >
                  {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin text-gold" />}
                  Ver más
                </button>
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={() => setVisibleLimit(Math.min(500, Math.max(total, visibleLimit)))}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-gold/15 hover:bg-gold/25 border border-gold/35 text-xs font-bold text-gold disabled:opacity-50 transition-colors"
                >
                  Ver todos ({total})
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Confirmación de eliminación con resguardo de historial (#14) */}
      {deleteTarget && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="bg-navy-light border border-red-500/30 rounded-2xl shadow-2xl w-full max-w-md p-6 space-y-4 animate-scale-in">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-500/15 border border-red-500/30 flex items-center justify-center text-red-400">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-ivory">Eliminar cliente</h3>
                <p className="text-xs text-ivory/50">Baja lógica con resguardo de historial</p>
              </div>
            </div>
            <p className="text-sm text-ivory/75 leading-relaxed">
              ¿Seguro que querés eliminar a <strong className="text-ivory">{deleteTarget.name}</strong>?
              <span className="block mt-2 text-xs text-ivory/55 bg-white/5 border border-ivory/10 rounded-xl px-3 py-2">
                Si este cliente posee ventas, turnos, cuenta corriente o abonos asociados, su historial permanecerá resguardado intacto. Podés deshacer con Ctrl+Z.
              </span>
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
                onClick={() => handleDeleteClient(deleteTarget)}
                className="flex-1 py-2.5 text-sm font-bold text-white bg-red-600 hover:bg-red-500 disabled:opacity-50 rounded-xl inline-flex items-center justify-center gap-1.5"
              >
                {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                Confirmar eliminación
              </button>
            </div>
          </div>
        </div>
      )}
      {quickOrderClient && (
        <ClientQuickOrderModal
          client={quickOrderClient}
          defaultMode="ORDER"
          onClose={() => setQuickOrderClient(null)}
          onSuccess={() => fetchClients()}
        />
      )}

      {historyClientId && (
        <ClientHistoryDrawer
          clientId={historyClientId}
          onClose={() => setHistoryClientId(null)}
          onPointsChanged={fetchClients}
        />
      )}
      {importOpen && (
        <EntityExcelImportModal
          kind="clients"
          onClose={() => setImportOpen(false)}
          onImported={() => fetchClients()}
        />
      )}
    </motion.div>
  );
}
