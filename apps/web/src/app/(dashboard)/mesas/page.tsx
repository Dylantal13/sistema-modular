'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import {
  LayoutGrid, Plus, Pencil, Check, RefreshCw,
  Trash2, Radio, X, Loader2,
} from 'lucide-react';
import { getOrderMonitorLabel } from '@/components/ui/OrderMonitorIcon';
import { MODULE_ICONS, getModuleIcon } from '@/lib/module-icons';
import { toast } from 'sonner';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { clsx } from 'clsx';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { useRealtime } from '@/context/RealtimeContext';
import FloorMapCanvas, { type RestaurantTableDTO } from '@/components/tables/FloorMapCanvas';
import TableSessionDrawer from '@/components/tables/TableSessionDrawer';
import { ACTION_BTN } from '@/lib/color-system';

interface FloorZoneDTO {
  id: string;
  name: string;
  sortOrder: number;
}

interface WaiterDTO {
  id: string;
  name: string;
  role: string;
}

interface ProductDTO {
  id: string;
  name: string;
  price: string;
  category?: { id: string; name: string };
}

export default function MesasPage() {
  const { tenant, subscription } = useAuth();
  const [zones, setZones] = useState<FloorZoneDTO[]>([]);
  const [tables, setTables] = useState<RestaurantTableDTO[]>([]);
  const [waiters, setWaiters] = useState<WaiterDTO[]>([]);
  const [products, setProducts] = useState<ProductDTO[]>([]);
  const [openRegisters, setOpenRegisters] = useState<Array<{ id: string; terminalName?: string }>>([]);
  const [activeZoneId, setActiveZoneId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [editMode, setEditMode] = useState(false);

  // Selected table (either for session drawer or edit modal)
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);
  const [editTableModal, setEditTableModal] = useState<RestaurantTableDTO | 'new' | null>(null);
  const [tableForm, setTableForm] = useState({
    number: '',
    label: '',
    capacity: 4,
    shape: 'SQUARE' as 'SQUARE' | 'ROUND' | 'RECT',
  });
  const [newZoneName, setNewZoneName] = useState('');
  const [addingZone, setAddingZone] = useState(false);
  const [savingTable, setSavingTable] = useState(false);

  const loadBoard = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [boardRes, prodRes, cashRes] = await Promise.all([
        api.get<{ zones: FloorZoneDTO[]; tables: RestaurantTableDTO[]; waiters: WaiterDTO[] }>('/tables/board'),
        api.get('/products', { params: { limit: 500, forSale: 'true' } }).catch(() => ({ data: [] })),
        api.get<{ registers: Array<{ id: string; terminalName?: string }> }>('/caja/open-list').catch(() => ({ data: { registers: [] } })),
      ]);
      const z = boardRes.data.zones ?? [];
      setZones(z);
      setTables(boardRes.data.tables ?? []);
      setWaiters(boardRes.data.waiters ?? []);
      const prods = Array.isArray(prodRes.data) ? prodRes.data : prodRes.data?.data ?? [];
      setProducts(prods);
      setOpenRegisters(cashRes.data?.registers ?? []);
      setActiveZoneId((prev) => (prev && z.some((x) => x.id === prev) ? prev : z[0]?.id ?? ''));
    } catch (err: any) {
      if (!silent) toast.error(err?.response?.data?.error ?? 'Error al cargar Gestión de Mesas');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBoard();
  }, [loadBoard]);

  // Sincronización multi-dispositivo en tiempo real vía SSE
  const { connected } = useRealtime(['table:updated', 'session:updated', 'kds:updated', 'sale:created'], () => {
    loadBoard(true);
  });

  const zoneTables = useMemo(
    () => tables.filter((t) => t.zoneId === activeZoneId),
    [tables, activeZoneId],
  );

  const selectedTable = useMemo(
    () => tables.find((t) => t.id === selectedTableId) ?? null,
    [tables, selectedTableId],
  );

  const stats = useMemo(() => {
    const free = tables.filter((t) => t.status === 'FREE').length;
    const occupied = tables.filter((t) => t.status === 'OCCUPIED').length;
    const waiting = tables.filter((t) => t.status === 'WAITING_BILL').length;
    const reserved = tables.filter((t) => t.status === 'RESERVED').length;
    return { free, occupied, waiting, reserved };
  }, [tables]);

  const handleMoveOrResize = async (
    t: RestaurantTableDTO,
    patch: { posX: number; posY: number; width: number; height: number },
  ) => {
    // Actualización optimista inmediata
    setTables((prev) => prev.map((x) => (x.id === t.id ? { ...x, ...patch } : x)));
    try {
      await api.patch(`/tables/${t.id}`, { ...patch, version: t.version });
      loadBoard(true);
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Conflicto de edición, recargando mapa');
      loadBoard(true);
    }
  };

  const handleSelectTable = (t: RestaurantTableDTO) => {
    if (editMode) {
      setTableForm({
        number: t.number,
        label: t.label ?? '',
        capacity: t.capacity,
        shape: t.shape,
      });
      setEditTableModal(t);
    } else {
      setSelectedTableId(t.id);
    }
  };

  const handleSaveTableModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tableForm.number.trim() || !activeZoneId) return;
    setSavingTable(true);
    try {
      if (editTableModal === 'new') {
        await api.post('/tables', {
          zoneId: activeZoneId,
          number: tableForm.number.trim(),
          label: tableForm.label.trim() || null,
          capacity: Number(tableForm.capacity) || 4,
          shape: tableForm.shape,
          posX: 48 + (zoneTables.length % 5) * 128,
          posY: 48 + Math.floor(zoneTables.length / 5) * 128,
          width: tableForm.shape === 'RECT' ? 148 : 104,
          height: 104,
        });
        toast.success(`Mesa ${tableForm.number} creada`);
      } else if (editTableModal) {
        await api.patch(`/tables/${editTableModal.id}`, {
          number: tableForm.number.trim(),
          label: tableForm.label.trim() || null,
          capacity: Number(tableForm.capacity) || 4,
          shape: tableForm.shape,
          version: editTableModal.version,
        });
        toast.success('Mesa actualizada');
      }
      setEditTableModal(null);
      loadBoard(true);
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al guardar mesa');
    } finally {
      setSavingTable(false);
    }
  };

  const handleDeleteTable = async (t: RestaurantTableDTO) => {
    if (!(await confirmDialog({ title: 'Eliminar mesa', message: `¿Eliminar Mesa ${t.number}?`, confirmLabel: 'Eliminar' }))) return;
    try {
      await api.delete(`/tables/${t.id}`);
      toast.success('Mesa eliminada');
      setEditTableModal(null);
      loadBoard(true);
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo eliminar la mesa');
    }
  };

  const handleAddZone = async () => {
    if (!newZoneName.trim()) return;
    try {
      const { data } = await api.post<FloorZoneDTO>('/tables/zones', { name: newZoneName.trim() });
      setNewZoneName('');
      setAddingZone(false);
      setActiveZoneId(data.id);
      toast.success(`Sector "${data.name}" creado`);
      loadBoard(true);
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al crear sector');
    }
  };

  if (subscription && subscription.hasTables === false) {
    return (
      <div className="max-w-xl mx-auto py-16 text-center space-y-3">
        <LayoutGrid className="w-10 h-10 text-gold mx-auto" />
        <h2 className="text-xl font-bold text-ivory">Módulo Gestión de Mesas no habilitado</h2>
        <p className="text-sm text-ivory/55">Activá este módulo desde Configuración o actualizá tu plan para operar salones y comandas.</p>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-ivory flex items-center gap-2.5">
            <LayoutGrid className="w-5 h-5 text-gold" />
            Gestión de Mesas
            <span
              className={clsx(
                'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border',
                connected
                  ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                  : 'bg-white/5 border-ivory/15 text-ivory/45',
              )}
            >
              <Radio className="w-2.5 h-2.5" />
              {connected ? 'En vivo' : 'Reconectando'}
            </span>
          </h2>
          <p className="text-xs text-ivory/55 mt-0.5">
            Mapa visual por salón, comandas con marchas a Cocina, división de cuentas y cobro conectado al POS y Caja.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {(() => {
            const OrdersIcon = getModuleIcon('mod:pedidos', tenant?.orderMonitorIcon);
            const PosIcon = MODULE_ICONS.hasPOS;
            const ordersLabel = getOrderMonitorLabel(tenant?.orderMonitorIcon, tenant?.businessProfile);
            return (
              <>
                <Link
                  href="/pedidos"
                  className={`min-h-[44px] inline-flex items-center gap-1.5 px-3.5 rounded-xl text-xs font-bold transition-all ${ACTION_BTN.orders}`}
                >
                  <OrdersIcon className="w-4 h-4" /> {ordersLabel}
                </Link>
                <Link
                  href="/pos"
                  className={`min-h-[44px] inline-flex items-center gap-1.5 px-3.5 rounded-xl text-xs font-bold transition-all ${ACTION_BTN.pos}`}
                >
                  <PosIcon className="w-4 h-4" /> POS
                </Link>
              </>
            );
          })()}
          <button
            type="button"
            onClick={() => setEditMode((v) => !v)}
            className={clsx(
              'min-h-[44px] inline-flex items-center gap-1.5 px-4 rounded-xl text-xs font-bold border transition-all',
              editMode
                ? 'bg-gold text-navy border-gold shadow-lg shadow-gold/20'
                : 'bg-navy-light text-ivory/80 border-ivory/15 hover:border-gold/40',
            )}
          >
            {editMode ? <Check className="w-4 h-4" /> : <Pencil className="w-4 h-4 text-gold" />}
            {editMode ? 'Terminar edición' : 'Editar mapa'}
          </button>
          <button
            type="button"
            onClick={() => {
              setTableForm({ number: String(tables.length + 1), label: '', capacity: 4, shape: 'SQUARE' });
              setEditTableModal('new');
            }}
            className={`min-h-[44px] inline-flex items-center gap-1.5 px-4 rounded-xl font-extrabold text-xs transition-all ${ACTION_BTN.primary}`}
          >
            <Plus className="w-4 h-4" /> Nueva Mesa
          </button>
          <button
            type="button"
            onClick={() => loadBoard()}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory/70"
            title="Actualizar"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Leyenda de estados + KPIs rápidos con codificación cromática de alto contraste */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-2.5 sm:gap-3">
        <div className="rounded-xl bg-emerald-500/15 border-2 border-emerald-500/50 px-3 py-2.5 flex items-center justify-between gap-2 shadow-sm min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0" />
            <span className="text-xs font-bold text-emerald-300 truncate">Libres</span>
          </div>
          <span className="px-2.5 py-0.5 rounded-lg bg-emerald-600 text-white text-sm font-extrabold tabular-nums shrink-0">
            {stats.free}
          </span>
        </div>
        <div className="rounded-xl bg-indigo-500/15 border-2 border-indigo-500/55 px-3 py-2.5 flex items-center justify-between gap-2 shadow-sm min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2.5 h-2.5 rounded-full bg-indigo-500 shrink-0" />
            <span className="text-xs font-bold text-indigo-300 truncate">Ocupadas</span>
          </div>
          <span className="px-2.5 py-0.5 rounded-lg bg-indigo-600 text-white text-sm font-extrabold tabular-nums shrink-0">
            {stats.occupied}
          </span>
        </div>
        <div className="rounded-xl bg-rose-500/15 border-2 border-rose-500/55 px-3 py-2.5 flex items-center justify-between gap-2 shadow-sm min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-500 shrink-0" />
            <span className="text-xs font-bold text-rose-300 truncate">Esperando cuenta</span>
          </div>
          <span className="px-2.5 py-0.5 rounded-lg bg-rose-600 text-white text-sm font-extrabold tabular-nums shrink-0">
            {stats.waiting}
          </span>
        </div>
        <div className="rounded-xl bg-sky-500/15 border-2 border-sky-500/50 px-3 py-2.5 flex items-center justify-between gap-2 shadow-sm min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2.5 h-2.5 rounded-full bg-sky-500 shrink-0" />
            <span className="text-xs font-bold text-sky-300 truncate">Reservadas</span>
          </div>
          <span className="px-2.5 py-0.5 rounded-lg bg-sky-600 text-white text-sm font-extrabold tabular-nums shrink-0">
            {stats.reserved}
          </span>
        </div>
      </div>

      {/* Selector de salones/sectores */}
      <div className="flex items-center gap-2 flex-wrap">
        {zones.map((z) => (
          <button
            key={z.id}
            onClick={() => setActiveZoneId(z.id)}
            className={clsx(
              'min-h-[44px] px-4 rounded-xl text-xs font-bold border transition-all',
              activeZoneId === z.id
                ? 'bg-gold/15 border-gold/45 text-gold'
                : 'bg-navy-light border-ivory/10 text-ivory/65 hover:text-ivory',
            )}
          >
            {z.name} ({tables.filter((t) => t.zoneId === z.id).length})
          </button>
        ))}

        {addingZone ? (
          <div className="flex items-center gap-1.5">
            <input
              value={newZoneName}
              onChange={(e) => setNewZoneName(e.target.value)}
              placeholder="Ej: Patio, Barra..."
              className="min-h-[44px] bg-navy-light border border-gold/30 rounded-xl px-3 text-xs text-ivory outline-none"
            />
            <button onClick={handleAddZone} className="min-h-[44px] px-3 rounded-xl bg-gold text-navy font-bold text-xs">
              Crear
            </button>
            <button onClick={() => setAddingZone(false)} className="min-h-[44px] px-2 text-ivory/50">
              <X className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <button
            onClick={() => setAddingZone(true)}
            className="min-h-[44px] px-3.5 rounded-xl bg-white/5 hover:bg-white/10 border border-dashed border-ivory/20 text-xs font-semibold text-ivory/65 inline-flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" /> Nuevo sector
          </button>
        )}
      </div>

      {editMode && (
        <div className="rounded-xl bg-gold/10 border border-gold/30 px-4 py-2.5 text-xs text-gold">
          <strong>Modo edición activo:</strong> Arrastrá las mesas para ubicarlas, usá la esquina inferior derecha para redimensionarlas, o tocá <strong>Edit</strong> en cualquier mesa para cambiar su número, forma o capacidad.
        </div>
      )}

      {/* Mapa Visual */}
      {loading ? (
        <div className="flex justify-center py-20">
          <Loader2 className="w-7 h-7 animate-spin text-gold" />
        </div>
      ) : (
        <FloorMapCanvas
          tables={zoneTables}
          editMode={editMode}
          onSelectTable={handleSelectTable}
          onMoveOrResize={handleMoveOrResize}
        />
      )}

      {/* Drawer de operación de mesa */}
      {selectedTable && !editMode && (
        <TableSessionDrawer
          table={selectedTable}
          allTables={tables}
          waiters={waiters}
          products={products}
          openRegisters={openRegisters}
          onClose={() => setSelectedTableId(null)}
          onRefresh={() => loadBoard(true)}
        />
      )}

      {/* Modal crear/editar mesa */}
      {editTableModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <form
            onSubmit={handleSaveTableModal}
            className="bg-navy-light border border-gold/20 rounded-3xl w-full max-w-md p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-ivory">
                {editTableModal === 'new' ? 'Nueva Mesa' : `Editar Mesa ${editTableModal.number}`}
              </h3>
              <button type="button" onClick={() => setEditTableModal(null)} className="p-2 text-ivory/50 hover:text-ivory">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-ivory/60 mb-1">Número / Código *</label>
                <input
                  required
                  value={tableForm.number}
                  onChange={(e) => setTableForm({ ...tableForm, number: e.target.value })}
                  placeholder="Ej: 1, B1, P2"
                  className="w-full min-h-[44px] bg-white/5 border border-ivory/15 rounded-xl px-3 text-sm text-ivory outline-none focus:border-gold"
                />
              </div>
              <div>
                <label className="block text-xs text-ivory/60 mb-1">Capacidad</label>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={tableForm.capacity}
                  onChange={(e) => setTableForm({ ...tableForm, capacity: Number(e.target.value) })}
                  className="w-full min-h-[44px] bg-white/5 border border-ivory/15 rounded-xl px-3 text-sm text-ivory outline-none focus:border-gold"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-ivory/60 mb-1">Etiqueta (opcional)</label>
              <input
                value={tableForm.label}
                onChange={(e) => setTableForm({ ...tableForm, label: e.target.value })}
                placeholder="Ej: Ventana, VIP, Barra"
                className="w-full min-h-[44px] bg-white/5 border border-ivory/15 rounded-xl px-3 text-sm text-ivory outline-none focus:border-gold"
              />
            </div>

            <div>
              <label className="block text-xs text-ivory/60 mb-1">Forma</label>
              <div className="grid grid-cols-3 gap-2">
                {(['SQUARE', 'ROUND', 'RECT'] as const).map((sh) => (
                  <button
                    key={sh}
                    type="button"
                    onClick={() => setTableForm({ ...tableForm, shape: sh })}
                    className={clsx(
                      'min-h-[44px] rounded-xl text-xs font-bold border',
                      tableForm.shape === sh ? 'bg-gold/15 border-gold text-gold' : 'bg-white/5 border-ivory/10 text-ivory/60',
                    )}
                  >
                    {sh === 'SQUARE' ? 'Cuadrada' : sh === 'ROUND' ? 'Redonda' : 'Rectangular'}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-2">
              {editTableModal !== 'new' && (
                <button
                  type="button"
                  onClick={() => handleDeleteTable(editTableModal)}
                  className="min-h-[44px] px-3.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-400 text-xs font-bold inline-flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Eliminar
                </button>
              )}
              <div className="flex gap-2 ml-auto">
                <button type="button" onClick={() => setEditTableModal(null)} className="min-h-[44px] px-4 rounded-xl bg-white/5 text-ivory/70 text-xs font-semibold">
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingTable}
                  className="min-h-[44px] px-5 rounded-xl bg-gold hover:bg-gold-light text-navy font-extrabold text-xs disabled:opacity-50"
                >
                  {savingTable ? 'Guardando...' : 'Guardar'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
