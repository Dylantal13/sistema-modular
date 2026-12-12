'use client';

import { useState, useMemo } from 'react';
import {
  X, Plus, Minus, ChefHat, Receipt, DollarSign, ArrowLeftRight,
  Link2, Unlink, Trash2, Users, Search, CheckCircle2, CalendarClock,
  Banknote, CreditCard, Loader2, Split, ShoppingCart,
} from 'lucide-react';
import Link from 'next/link';
import { toast } from 'sonner';
import { clsx } from 'clsx';
import api from '@/lib/api';
import { CustomSelect } from '@/components/ui/CustomSelect';
import type { RestaurantTableDTO } from './FloorMapCanvas';

interface ProductOption {
  id: string;
  name: string;
  price: string;
  category?: { id: string; name: string };
}

interface WaiterOption {
  id: string;
  name: string;
  role: string;
}

interface CashRegisterOption {
  id: string;
  terminalName?: string;
}

interface TableSessionDrawerProps {
  table: RestaurantTableDTO;
  allTables: RestaurantTableDTO[];
  waiters: WaiterOption[];
  products: ProductOption[];
  openRegisters: CashRegisterOption[];
  onClose: () => void;
  onRefresh: () => Promise<void>;
}

const fmtARS = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);

export default function TableSessionDrawer({
  table,
  allTables,
  waiters,
  products,
  openRegisters,
  onClose,
  onRefresh,
}: TableSessionDrawerProps) {
  const session = table.activeSession;
  const [busy, setBusy] = useState(false);

  // Abrir mesa / reservar
  const [guestsCount, setGuestsCount] = useState(table.capacity || 2);
  const [selectedWaiterId, setSelectedWaiterId] = useState(waiters[0]?.id ?? '');
  const [reserveName, setReserveName] = useState(table.reservedFor ?? '');

  // Agregar productos
  const [panelTab, setPanelTab] = useState<'comanda' | 'agregar' | 'acciones' | 'cobrar'>('comanda');
  const [search, setSearch] = useState('');
  const [itemNote, setItemNote] = useState('');

  // Transferir / Unir
  const [transferWaiterId, setTransferWaiterId] = useState(session?.waiterId ?? '');
  const [transferTableId, setTransferTableId] = useState('');
  const [mergeTableId, setMergeTableId] = useState('');

  // Cobro / División de cuenta
  const [payMethod, setPayMethod] = useState<'CASH' | 'CARD' | 'TRANSFER'>('CASH');
  const [cashRegisterId, setCashRegisterId] = useState(openRegisters[0]?.id ?? '');
  const [discount, setDiscount] = useState('');
  const [splitMode, setSplitMode] = useState<'FULL' | 'ITEMS' | 'EQUAL'>('FULL');
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);
  const [equalParts, setEqualParts] = useState(2);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return products.slice(0, 40);
    return products.filter((p) => p.name.toLowerCase().includes(q) || p.category?.name.toLowerCase().includes(q)).slice(0, 40);
  }, [products, search]);

  const draftItems = useMemo(
    () => (session?.items ?? []).filter((i) => i.kdsStatus === 'DRAFT'),
    [session],
  );
  const sentItems = useMemo(
    () => (session?.items ?? []).filter((i) => i.kdsStatus !== 'DRAFT' && i.kdsStatus !== 'VOIDED'),
    [session],
  );
  const unpaidItems = useMemo(
    () => (session?.items ?? []).filter((i) => !i.isPaid && i.kdsStatus !== 'VOIDED'),
    [session],
  );

  const handleOpenTable = async () => {
    setBusy(true);
    try {
      await api.post(`/tables/${table.id}/open`, { guestsCount, waiterId: selectedWaiterId || undefined });
      toast.success(`Mesa ${table.number} abierta`);
      await onRefresh();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al abrir mesa');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleReserve = async () => {
    setBusy(true);
    try {
      const nextStatus = table.status === 'RESERVED' ? 'FREE' : 'RESERVED';
      await api.patch(`/tables/${table.id}`, {
        status: nextStatus,
        reservedFor: nextStatus === 'RESERVED' ? (reserveName.trim() || 'Reserva') : null,
        reservedAt: nextStatus === 'RESERVED' ? new Date().toISOString() : null,
        version: table.version,
      });
      toast.success(nextStatus === 'RESERVED' ? `Mesa ${table.number} reservada` : 'Reserva liberada');
      await onRefresh();
      onClose();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al actualizar reserva');
    } finally {
      setBusy(false);
    }
  };

  const handleAddProduct = async (prod: ProductOption) => {
    if (!session) return;
    setBusy(true);
    try {
      await api.post(`/tables/sessions/${session.id}/items`, {
        items: [{ productId: prod.id, quantity: 1, notes: itemNote.trim() || undefined }],
      });
      setItemNote('');
      toast.success(`+1 ${prod.name}`);
      await onRefresh();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al agregar producto');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateQty = async (itemId: string, nextQty: number) => {
    if (!session) return;
    setBusy(true);
    try {
      if (nextQty <= 0) {
        await api.patch(`/tables/sessions/${session.id}/items/${itemId}`, { voidItem: true });
        toast.success('Ítem anulado');
      } else {
        await api.patch(`/tables/sessions/${session.id}/items/${itemId}`, { quantity: nextQty });
      }
      await onRefresh();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo modificar el ítem');
    } finally {
      setBusy(false);
    }
  };

  const handleSendKds = async () => {
    if (!session) return;
    setBusy(true);
    try {
      const { data } = await api.post(`/tables/sessions/${session.id}/send-kds`);
      toast.success(`Marcha #${data.batchNumber} enviada a cocina (${data.sentItems} ítems)`);
      await onRefresh();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al enviar al KDS');
    } finally {
      setBusy(false);
    }
  };

  const handleRequestBill = async () => {
    if (!session) return;
    setBusy(true);
    try {
      const { data } = await api.post(`/tables/sessions/${session.id}/request-bill`);
      toast.success(data.status === 'WAITING_BILL' ? 'Mesa marcada: Esperando cuenta' : 'Mesa vuelta a Ocupada');
      await onRefresh();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al cambiar estado');
    } finally {
      setBusy(false);
    }
  };

  const handleTransfer = async () => {
    if (!session) return;
    setBusy(true);
    try {
      await api.post(`/tables/sessions/${session.id}/transfer`, {
        waiterId: transferWaiterId || undefined,
        targetTableId: transferTableId || undefined,
      });
      toast.success('Mesa transferida');
      await onRefresh();
      if (transferTableId) onClose();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al transferir');
    } finally {
      setBusy(false);
    }
  };

  const handleMerge = async (action: 'MERGE' | 'UNMERGE', secId: string) => {
    if (!session || !secId) return;
    setBusy(true);
    try {
      await api.post(`/tables/sessions/${session.id}/merge`, { secondaryTableId: secId, action });
      toast.success(action === 'MERGE' ? 'Mesas unidas' : 'Mesa separada');
      setMergeTableId('');
      await onRefresh();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al unir/separar mesas');
    } finally {
      setBusy(false);
    }
  };

  const chargePreview = useMemo(() => {
    if (!session) return 0;
    const disc = Math.max(0, Number(discount) || 0);
    if (splitMode === 'ITEMS') {
      const sum = unpaidItems
        .filter((i) => selectedItemIds.includes(i.id))
        .reduce((s, i) => s + Number(i.unitPrice) * i.quantity, 0);
      return Math.max(0, sum - disc);
    }
    if (splitMode === 'EQUAL') {
      return Math.max(0, Math.round(session.remainingAmount / Math.max(2, equalParts)) - disc);
    }
    return Math.max(0, session.remainingAmount - disc);
  }, [session, discount, splitMode, selectedItemIds, unpaidItems, equalParts]);

  const handleCheckout = async () => {
    if (!session) return;
    if (splitMode === 'ITEMS' && selectedItemIds.length === 0) {
      toast.error('Seleccioná al menos un ítem para cobrar');
      return;
    }
    setBusy(true);
    try {
      const payload: Record<string, unknown> = {
        paymentMethod: payMethod,
        cashRegisterId: cashRegisterId || undefined,
        discount: Math.max(0, Number(discount) || 0),
        closeSession: splitMode === 'FULL',
      };
      if (splitMode === 'ITEMS') {
        payload.itemIds = selectedItemIds;
        payload.closeSession = selectedItemIds.length === unpaidItems.length;
      } else if (splitMode === 'EQUAL') {
        payload.customAmount = Math.round(session.remainingAmount / Math.max(2, equalParts));
        payload.closeSession = false;
        payload.notes = `Mesa ${table.number} (1/${equalParts} partes iguales)`;
      }

      const { data } = await api.post(`/tables/sessions/${session.id}/checkout`, payload);
      toast.success(data.closed ? `Mesa ${table.number} cobrada y liberada` : `Cobro parcial registrado (${fmtARS(Number(data.sale.total))})`);
      setSelectedItemIds([]);
      setDiscount('');
      await onRefresh();
      if (data.closed) onClose();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al cobrar mesa');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-sm">
      <div className="w-full max-w-xl bg-navy border-l border-gold/20 h-full flex flex-col shadow-2xl">
        {/* Header */}
        <div className="px-5 py-4 border-b border-ivory/10 flex items-center justify-between gap-3 bg-navy-light">
          <div>
            <h3 className="text-lg font-extrabold text-ivory flex items-center gap-2">
              Mesa {table.number}
              {table.label && <span className="text-xs font-normal text-ivory/50">· {table.label}</span>}
            </h3>
            <p className="text-xs text-ivory/55">
              {session
                ? `Abierta · ${session.guestsCount} comensales · Mozo: ${session.waiter?.name ?? 'Sin asignar'}`
                : table.status === 'RESERVED'
                  ? `Reservada para ${table.reservedFor || 'Cliente'}`
                  : `Libre · Capacidad ${table.capacity} personas`}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href={`/pos?tableId=${table.id}`}
              className="min-h-[40px] px-3 rounded-xl bg-gold/15 hover:bg-gold/25 border border-gold/30 text-gold text-xs font-bold inline-flex items-center gap-1.5"
            >
              <ShoppingCart className="w-3.5 h-3.5" /> Abrir en POS
            </Link>
            <button onClick={onClose} className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-white/5 hover:bg-white/10 text-ivory/70">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Si la mesa está LIBRE o RESERVADA: pantalla rápida de apertura / reserva */}
        {!session ? (
          <div className="p-6 space-y-6 overflow-y-auto flex-1">
            <div className="rounded-2xl bg-navy-light border border-gold/15 p-5 space-y-4">
              <h4 className="text-sm font-bold text-gold">Abrir mesa ahora</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-ivory/60 mb-1.5">Comensales</label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setGuestsCount((g) => Math.max(1, g - 1))}
                      className="min-w-[48px] min-h-[48px] rounded-xl bg-white/10 text-ivory font-bold flex items-center justify-center"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <span className="flex-1 text-center text-lg font-extrabold text-ivory">{guestsCount}</span>
                    <button
                      type="button"
                      onClick={() => setGuestsCount((g) => g + 1)}
                      className="min-w-[48px] min-h-[48px] rounded-xl bg-white/10 text-ivory font-bold flex items-center justify-center"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-xs text-ivory/60 mb-1.5">Mozo asignado</label>
                  <CustomSelect
                    value={selectedWaiterId}
                    onChange={setSelectedWaiterId}
                    options={waiters.map((w) => ({ value: w.id, label: w.name }))}
                    placeholder="Seleccionar mozo"
                    buttonClassName="min-h-[48px] bg-navy border-ivory/15"
                  />
                </div>
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={handleOpenTable}
                className="w-full min-h-[52px] rounded-xl bg-gold hover:bg-gold-light text-navy font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg shadow-gold/20 disabled:opacity-50"
              >
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Users className="w-4 h-4" />}
                Abrir Mesa {table.number}
              </button>
            </div>

            <div className="rounded-2xl bg-navy-light border border-ivory/10 p-5 space-y-3">
              <h4 className="text-sm font-bold text-sky-300 flex items-center gap-2">
                <CalendarClock className="w-4 h-4" /> Reserva
              </h4>
              <input
                value={reserveName}
                onChange={(e) => setReserveName(e.target.value)}
                placeholder="Nombre del cliente / hora (ej: Familia López 21:00)"
                className="w-full min-h-[48px] bg-white/5 border border-ivory/15 rounded-xl px-3.5 text-sm text-ivory placeholder-ivory/30 outline-none focus:border-sky-400"
              />
              <button
                type="button"
                disabled={busy}
                onClick={handleToggleReserve}
                className="w-full min-h-[48px] rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-300 font-bold text-sm"
              >
                {table.status === 'RESERVED' ? 'Quitar reserva (marcar Libre)' : 'Marcar como Reservada'}
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Tabs táctiles (48px+) */}
            <div className="grid grid-cols-4 gap-1 p-2 bg-navy-light border-b border-ivory/10">
              {([
                { id: 'comanda',  label: `Comanda (${session.items.length})` },
                { id: 'agregar',  label: '+ Pedir' },
                { id: 'acciones', label: 'Mesa' },
                { id: 'cobrar',   label: 'Cobrar' },
              ] as const).map((t) => (
                <button
                  key={t.id}
                  onClick={() => setPanelTab(t.id)}
                  className={clsx(
                    'min-h-[44px] rounded-xl text-xs font-bold transition-all',
                    panelTab === t.id ? 'bg-gold text-navy shadow' : 'bg-white/5 text-ivory/65 hover:text-ivory',
                  )}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* Contenido del tab */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {panelTab === 'comanda' && (
                <>
                  {/* Ítems NUEVOS (sin enviar a cocina) */}
                  <div className="rounded-2xl bg-amber-500/8 border border-amber-500/30 p-4 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold uppercase tracking-wider text-amber-300">
                        Nuevos sin enviar a cocina ({draftItems.length})
                      </span>
                      {draftItems.length > 0 && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={handleSendKds}
                          className="min-h-[44px] px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-navy font-extrabold text-xs inline-flex items-center gap-1.5 shadow"
                        >
                          <ChefHat className="w-4 h-4" /> Enviar Marcha al KDS
                        </button>
                      )}
                    </div>

                    {draftItems.length === 0 ? (
                      <p className="text-xs text-ivory/45 py-2">No hay ítems pendientes. Tocá “+ Pedir” para agregar productos.</p>
                    ) : (
                      draftItems.map((it) => (
                        <div key={it.id} className="flex items-center justify-between gap-2 bg-navy/80 rounded-xl px-3 py-2.5 border border-amber-500/20">
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-bold text-ivory truncate">{it.name}</p>
                            {it.notes && <p className="text-[11px] text-amber-300">Nota: {it.notes}</p>}
                            <p className="text-xs text-ivory/55 tabular-nums">{fmtARS(Number(it.unitPrice) * it.quantity)}</p>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              onClick={() => handleUpdateQty(it.id, it.quantity - 1)}
                              className="min-w-[40px] min-h-[40px] rounded-lg bg-white/10 text-ivory flex items-center justify-center"
                            >
                              {it.quantity === 1 ? <Trash2 className="w-3.5 h-3.5 text-red-400" /> : <Minus className="w-3.5 h-3.5" />}
                            </button>
                            <span className="w-7 text-center text-sm font-extrabold text-ivory">{it.quantity}</span>
                            <button
                              onClick={() => handleUpdateQty(it.id, it.quantity + 1)}
                              className="min-w-[40px] min-h-[40px] rounded-lg bg-white/10 text-ivory flex items-center justify-center"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  {/* Ítems YA ENVIADOS al KDS */}
                  <div className="rounded-2xl bg-navy-light border border-ivory/10 p-4 space-y-2.5">
                    <span className="text-xs font-extrabold uppercase tracking-wider text-ivory/60">
                      Enviados a cocina / KDS ({sentItems.length})
                    </span>
                    {sentItems.length === 0 ? (
                      <p className="text-xs text-ivory/40 py-2">Todavía no se enviaron marchas a cocina.</p>
                    ) : (
                      sentItems.map((it) => (
                        <div key={it.id} className="flex items-center justify-between gap-2 bg-white/5 rounded-xl px-3 py-2.5">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold">
                                Marcha #{it.courseBatch}
                              </span>
                              {it.isPaid && (
                                <span className="px-1.5 py-0.5 rounded bg-gold/20 text-gold text-[10px] font-bold">Pagado</span>
                              )}
                            </div>
                            <p className="text-sm font-semibold text-ivory mt-0.5">
                              {it.quantity}× {it.name}
                            </p>
                            {it.notes && <p className="text-[11px] text-amber-300">{it.notes}</p>}
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-ivory/80 tabular-nums">{fmtARS(Number(it.unitPrice) * it.quantity)}</span>
                            {!it.isPaid && (
                              <button
                                onClick={() => handleUpdateQty(it.id, 0)}
                                title="Anular ítem"
                                className="min-w-[36px] min-h-[36px] rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-400 flex items-center justify-center"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </>
              )}

              {panelTab === 'agregar' && (
                <div className="space-y-3">
                  <div className="relative">
                    <Search className="w-4 h-4 text-ivory/40 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Buscar plato o bebida..."
                      className="w-full min-h-[48px] bg-navy-light border border-ivory/15 rounded-xl pl-10 pr-4 text-sm text-ivory outline-none focus:border-gold"
                    />
                  </div>
                  <input
                    value={itemNote}
                    onChange={(e) => setItemNote(e.target.value)}
                    placeholder="Nota opcional para el próximo plato (ej: sin sal, punto medio)"
                    className="w-full min-h-[44px] bg-white/5 border border-ivory/10 rounded-xl px-3.5 text-xs text-ivory outline-none focus:border-gold"
                  />
                  <div className="grid grid-cols-2 gap-2.5">
                    {filteredProducts.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        disabled={busy}
                        onClick={() => handleAddProduct(p)}
                        className="min-h-[64px] text-left rounded-xl bg-navy-light hover:bg-white/10 border border-ivory/10 hover:border-gold/40 p-3 transition-all active:scale-[0.98]"
                      >
                        <p className="text-xs font-bold text-ivory line-clamp-2">{p.name}</p>
                        <p className="text-xs font-extrabold text-gold mt-1 tabular-nums">{fmtARS(Number(p.price))}</p>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {panelTab === 'acciones' && (
                <div className="space-y-4">
                  {/* Pedir cuenta */}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleRequestBill}
                    className={clsx(
                      'w-full min-h-[52px] rounded-xl font-bold text-sm flex items-center justify-center gap-2 border',
                      table.status === 'WAITING_BILL'
                        ? 'bg-rose-500 text-white border-rose-400'
                        : 'bg-rose-500/15 text-rose-300 border-rose-500/35 hover:bg-rose-500/25',
                    )}
                  >
                    <Receipt className="w-4 h-4" />
                    {table.status === 'WAITING_BILL' ? 'Quitar estado "Esperando cuenta"' : 'Marcar "Esperando cuenta"'}
                  </button>

                  {/* Transferir mozo / mover mesa */}
                  <div className="rounded-2xl bg-navy-light border border-ivory/10 p-4 space-y-3">
                    <h4 className="text-xs font-bold text-gold uppercase tracking-wider flex items-center gap-1.5">
                      <ArrowLeftRight className="w-3.5 h-3.5" /> Transferir mozo o cambiar de mesa
                    </h4>
                    <CustomSelect
                      value={transferWaiterId}
                      onChange={setTransferWaiterId}
                      options={[
                        { value: '', label: 'Mantener mozo actual' },
                        ...waiters.map((w) => ({ value: w.id, label: w.name })),
                      ]}
                      buttonClassName="min-h-[44px] bg-navy border-ivory/15 text-xs"
                    />
                    <CustomSelect
                      value={transferTableId}
                      onChange={setTransferTableId}
                      options={[
                        { value: '', label: `Mantener en Mesa ${table.number}` },
                        ...allTables
                          .filter((t) => t.status === 'FREE' && t.id !== table.id)
                          .map((t) => ({ value: t.id, label: `Mover a Mesa ${t.number}` })),
                      ]}
                      buttonClassName="min-h-[44px] bg-navy border-ivory/15 text-xs"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleTransfer}
                      className="w-full min-h-[44px] rounded-xl bg-white/10 hover:bg-white/15 text-ivory font-bold text-xs"
                    >
                      Aplicar transferencia
                    </button>
                  </div>

                  {/* Unir / separar mesas */}
                  <div className="rounded-2xl bg-navy-light border border-ivory/10 p-4 space-y-3">
                    <h4 className="text-xs font-bold text-gold uppercase tracking-wider flex items-center gap-1.5">
                      <Link2 className="w-3.5 h-3.5" /> Unir / Separar mesas
                    </h4>
                    {session.mergedTableIds.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {session.mergedTableIds.map((mId) => {
                          const mt = allTables.find((x) => x.id === mId);
                          return (
                            <span key={mId} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-gold/15 text-gold text-xs font-bold">
                              Mesa {mt?.number ?? mId.slice(-4)}
                              <button onClick={() => handleMerge('UNMERGE', mId)} title="Separar">
                                <Unlink className="w-3 h-3 text-red-400" />
                              </button>
                            </span>
                          );
                        })}
                      </div>
                    )}
                    <div className="flex flex-col sm:flex-row gap-2">
                      <CustomSelect
                        value={mergeTableId}
                        onChange={setMergeTableId}
                        placeholder="Seleccionar mesa para unir..."
                        className="flex-1"
                        buttonClassName="min-h-[44px] bg-navy border-ivory/15 text-xs"
                        options={allTables
                          .filter((t) => t.id !== table.id && !session.mergedTableIds.includes(t.id))
                          .map((t) => ({
                            value: t.id,
                            label: `Mesa ${t.number} (${t.status === 'FREE' ? 'Libre' : 'Ocupada'})`,
                          }))}
                      />
                      <button
                        type="button"
                        disabled={!mergeTableId || busy}
                        onClick={() => handleMerge('MERGE', mergeTableId)}
                        className="px-4 min-h-[44px] rounded-xl bg-gold text-navy font-bold text-xs disabled:opacity-40 flex-shrink-0"
                      >
                        Unir
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {panelTab === 'cobrar' && (
                <div className="space-y-4">
                  {/* Modo de cobro / división */}
                  <div className="grid grid-cols-3 gap-2">
                    {([
                      { id: 'FULL',  label: 'Total' },
                      { id: 'ITEMS', label: 'Por ítems' },
                      { id: 'EQUAL', label: 'Partes iguales' },
                    ] as const).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setSplitMode(m.id)}
                        className={clsx(
                          'min-h-[44px] rounded-xl text-xs font-bold border flex items-center justify-center gap-1',
                          splitMode === m.id ? 'bg-gold/15 border-gold text-gold' : 'bg-white/5 border-ivory/10 text-ivory/60',
                        )}
                      >
                        <Split className="w-3.5 h-3.5" /> {m.label}
                      </button>
                    ))}
                  </div>

                  {splitMode === 'ITEMS' && (
                    <div className="space-y-1.5 rounded-xl bg-navy-light border border-ivory/10 p-3 max-h-48 overflow-y-auto">
                      {unpaidItems.map((it) => {
                        const checked = selectedItemIds.includes(it.id);
                        return (
                          <label key={it.id} className="flex items-center justify-between gap-2 p-2 rounded-lg hover:bg-white/5 cursor-pointer text-xs">
                            <span className="flex items-center gap-2 text-ivory">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) =>
                                  setSelectedItemIds((prev) =>
                                    e.target.checked ? [...prev, it.id] : prev.filter((x) => x !== it.id),
                                  )
                                }
                                className="accent-gold w-4 h-4"
                              />
                              {it.quantity}× {it.name}
                            </span>
                            <span className="font-bold text-gold tabular-nums">{fmtARS(Number(it.unitPrice) * it.quantity)}</span>
                          </label>
                        );
                      })}
                    </div>
                  )}

                  {splitMode === 'EQUAL' && (
                    <div className="flex items-center justify-between rounded-xl bg-navy-light border border-ivory/10 p-3">
                      <span className="text-xs text-ivory/70">Dividir saldo en cuántas personas:</span>
                      <div className="flex items-center gap-2">
                        <button onClick={() => setEqualParts((p) => Math.max(2, p - 1))} className="w-9 h-9 rounded-lg bg-white/10 text-ivory font-bold">-</button>
                        <span className="w-6 text-center font-extrabold text-ivory">{equalParts}</span>
                        <button onClick={() => setEqualParts((p) => Math.min(20, p + 1))} className="w-9 h-9 rounded-lg bg-white/10 text-ivory font-bold">+</button>
                      </div>
                    </div>
                  )}

                  {/* Medio de pago */}
                  <div className="grid grid-cols-3 gap-2">
                    {([
                      { id: 'CASH',     label: 'Efectivo',      icon: Banknote },
                      { id: 'CARD',     label: 'Tarjeta',       icon: CreditCard },
                      { id: 'TRANSFER', label: 'Transferencia', icon: ArrowLeftRight },
                    ] as const).map((pm) => (
                      <button
                        key={pm.id}
                        type="button"
                        onClick={() => setPayMethod(pm.id)}
                        className={clsx(
                          'min-h-[52px] rounded-xl text-xs font-bold border flex flex-col items-center justify-center gap-1',
                          payMethod === pm.id ? 'bg-gold text-navy border-gold' : 'bg-navy-light border-ivory/10 text-ivory/70',
                        )}
                      >
                        <pm.icon className="w-4 h-4" />
                        {pm.label}
                      </button>
                    ))}
                  </div>

                  {/* Caja destino (Multi-Caja) + descuento */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-ivory/50 mb-1">Caja destino</label>
                      <CustomSelect
                        value={cashRegisterId}
                        onChange={setCashRegisterId}
                        placeholder="Sin caja abierta"
                        buttonClassName="min-h-[44px] bg-navy-light border-ivory/15 text-xs"
                        options={openRegisters.map((r) => ({
                          value: r.id,
                          label: r.terminalName || 'Caja Principal',
                        }))}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-ivory/50 mb-1">Descuento ($)</label>
                      <input
                        type="number"
                        min={0}
                        value={discount}
                        onChange={(e) => setDiscount(e.target.value)}
                        placeholder="0"
                        className="w-full min-h-[44px] bg-navy-light border border-ivory/15 rounded-xl px-3 text-xs text-ivory outline-none focus:border-gold"
                      />
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleCheckout}
                    className="w-full min-h-[56px] rounded-2xl bg-gold hover:bg-gold-light text-navy font-extrabold text-base flex items-center justify-center gap-2 shadow-xl shadow-gold/20 disabled:opacity-50"
                  >
                    {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : <CheckCircle2 className="w-5 h-5" />}
                    Cobrar {fmtARS(chargePreview)}
                  </button>
                </div>
              )}
            </div>

            {/* Footer resumen */}
            <div className="px-5 py-3.5 border-t border-ivory/10 bg-navy-light flex items-center justify-between">
              <div>
                <p className="text-[11px] text-ivory/50">Total mesa · Pagado: {fmtARS(session.paidAmount)}</p>
                <p className="text-xl font-extrabold text-gold tabular-nums">{fmtARS(session.remainingAmount)}</p>
              </div>
              {panelTab !== 'cobrar' && (
                <button
                  type="button"
                  onClick={() => setPanelTab('cobrar')}
                  className="min-h-[48px] px-5 rounded-xl bg-gold hover:bg-gold-light text-navy font-extrabold text-sm inline-flex items-center gap-1.5"
                >
                  <DollarSign className="w-4 h-4" /> Ir a Cobrar
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
