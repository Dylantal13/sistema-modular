'use client';

import { confirmDialog } from '@/components/ui/ConfirmDialog';

import { useState, useMemo } from 'react';
import {
  X, Plus, ChefHat, Receipt, ArrowLeftRight,
  Link2, Unlink, Trash2, Users, CalendarClock,
  Loader2, ShoppingCart, DollarSign, Printer,
} from 'lucide-react';
import Link from 'next/link';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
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
  onClose,
  onRefresh,
}: TableSessionDrawerProps) {
  const { tenant, subscription } = useAuth();
  const session = table.activeSession;
  const [busy, setBusy] = useState(false);

  const kdsEnabled = Boolean(
    subscription?.hasOnlineOrders &&
    !(tenant?.disabledModules ?? []).includes('mod:pedidos'),
  );

  // Abrir mesa / reservar
  const [guestsCount, setGuestsCount] = useState(table.capacity || 2);
  const [selectedWaiterId, setSelectedWaiterId] = useState(waiters[0]?.id ?? '');
  const [reserveName, setReserveName] = useState(table.reservedFor ?? '');

  // Solo 2 pestañas ultra minimalistas: Comanda | Mesa
  const [panelTab, setPanelTab] = useState<'comanda' | 'mesa'>('comanda');

  // Transferir / Unir
  const [transferWaiterId, setTransferWaiterId] = useState(session?.waiterId ?? '');
  const [transferTableId, setTransferTableId] = useState('');
  const [mergeTableId, setMergeTableId] = useState('');

  const draftItems = useMemo(
    () => (session?.items ?? []).filter((i) => i.kdsStatus === 'DRAFT'),
    [session],
  );
  const activeItems = useMemo(
    () => (session?.items ?? []).filter((i) => i.kdsStatus !== 'VOIDED'),
    [session],
  );

  const handleOpenTable = async () => {
    setBusy(true);
    try {
      await api.post(`/tables/${table.id}/open`, {
        guestsCount: Math.max(1, Number(guestsCount) || 1),
        waiterId: selectedWaiterId || null,
      });
      toast.success(`Mesa ${table.number} abierta`);
      await onRefresh();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo abrir la mesa');
    } finally {
      setBusy(false);
    }
  };

  const handleReserve = async (clear = false) => {
    setBusy(true);
    try {
      await api.post(`/tables/${table.id}/reserve`, {
        reservedFor: clear ? null : reserveName.trim() || 'Reserva',
      });
      toast.success(clear ? 'Reserva liberada' : `Mesa ${table.number} reservada`);
      await onRefresh();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al actualizar reserva');
    } finally {
      setBusy(false);
    }
  };

  const handleVoidItem = async (itemId: string, name: string) => {
    if (!session) return;
    if (!(await confirmDialog({ title: 'Anular ítem de comanda', message: `¿Anular "${name}" de la comanda?`, confirmLabel: 'Anular' }))) return;
    setBusy(true);
    try {
      await api.patch(`/tables/sessions/${session.id}/items/${itemId}`, { voidItem: true });
      toast.success('Ítem anulado');
      await onRefresh();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo anular');
    } finally {
      setBusy(false);
    }
  };

  const handleSendKds = async () => {
    if (!session) return;
    setBusy(true);
    try {
      const { data } = await api.post<{ sentCount?: number; sent?: number }>(`/tables/sessions/${session.id}/send-kds`);
      const count = data?.sentCount ?? data?.sent ?? draftItems.length;
      toast.success(`Comanda enviada a Cocina (${count} ${count === 1 ? 'ítem' : 'ítems'})`);
      await onRefresh();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al enviar a cocina');
    } finally {
      setBusy(false);
    }
  };

  const handleRequestBill = async () => {
    if (!session) return;
    setBusy(true);
    try {
      await api.post(`/tables/sessions/${session.id}/request-bill`);
      toast.success(`Mesa ${table.number} marcada como "Pide cuenta"`);
      await onRefresh();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al solicitar cuenta');
    } finally {
      setBusy(false);
    }
  };

  const handleTransfer = async () => {
    if (!session) return;
    setBusy(true);
    try {
      await api.post(`/tables/sessions/${session.id}/transfer`, {
        targetTableId: transferTableId || undefined,
        waiterId: transferWaiterId || null,
      });
      toast.success('Mesa actualizada');
      if (transferTableId) onClose();
      await onRefresh();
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

  const freeTables = allTables.filter((t) => t.id !== table.id && t.status === 'FREE');

  const handlePrintPreBill = () => {
    if (!session || activeItems.length === 0) {
      toast.error('No hay consumos cargados para imprimir pre-cuenta');
      return;
    }
    const esc = (s: string) =>
      String(s ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    const nowStr = new Date().toLocaleString('es-AR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
    const rowsHtml = activeItems
      .map((item) => {
        const sub = Number(item.unitPrice) * item.quantity;
        return `
          <tr>
            <td style="padding:3px 0;">${item.quantity}x ${esc(item.name)}</td>
            <td style="padding:3px 0; text-align:right; white-space:nowrap;">${esc(fmtARS(sub))}</td>
          </tr>
        `;
      })
      .join('');

    const html = `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <title>Pre-cuenta Mesa ${esc(table.number)}</title>
  <style>
    body { font-family: 'Courier New', monospace; width: 72mm; margin: 0 auto; padding: 8px; color: #111; font-size: 12px; }
    h1 { font-size: 15px; margin: 0 0 4px; text-align: center; text-transform: uppercase; }
    .meta { text-align: center; font-size: 11px; margin-bottom: 8px; color: #333; }
    .hr { border-top: 1px dashed #333; margin: 8px 0; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    .tot { display: flex; justify-content: space-between; font-weight: bold; font-size: 15px; margin-top: 4px; }
    .sub { display: flex; justify-content: space-between; font-size: 11px; margin-top: 2px; }
    .foot { text-align: center; font-size: 10px; margin-top: 12px; color: #444; }
    @media print { body { width: 100%; margin: 0; } }
  </style>
</head>
<body>
  <h1>${esc(tenant?.name || 'Local')}</h1>
  <div class="meta">
    <strong>PRE-CUENTA · MESA ${esc(table.number)}</strong><br/>
    ${esc(nowStr)}${session.waiter?.name ? `<br/>Atendió: ${esc(session.waiter.name)}` : ''}
  </div>
  <div class="hr"></div>
  <table>${rowsHtml}</table>
  <div class="hr"></div>
  ${session.paidAmount > 0 ? `<div class="sub"><span>Total consumos</span><span>${esc(fmtARS(session.totalAmount))}</span></div><div class="sub"><span>Ya abonado</span><span>-${esc(fmtARS(session.paidAmount))}</span></div>` : ''}
  <div class="tot"><span>TOTAL A PAGAR</span><span>${esc(fmtARS(session.remainingAmount))}</span></div>
  <div class="hr"></div>
  <div class="foot">PRE-CUENTA · No válido como comprobante fiscal<br/>¡Gracias por su visita!</div>
  <script>window.onload = function(){ window.print(); };</script>
</body>
</html>`;

    const win = window.open('', '_blank', 'width=360,height=600');
    if (!win) {
      toast.error('El navegador bloqueó la ventana de impresión. Permití pop-ups para imprimir la pre-cuenta.');
      return;
    }
    win.document.open();
    win.document.write(html);
    win.document.close();
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs">
      <div className="w-full max-w-md bg-navy-light border-l border-ivory/15 h-full flex flex-col shadow-2xl">
        {/* Header sobrio */}
        <div className="px-5 py-4 border-b border-ivory/10 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-base font-extrabold text-ivory flex items-center gap-2">
              Mesa {table.number}
              {table.label && <span className="text-xs font-normal text-ivory/45">· {table.label}</span>}
            </h3>
            <p className="text-[11px] text-ivory/50 truncate">
              {session
                ? `${session.status === 'WAITING_BILL' ? 'Pide cuenta' : 'Abierta'} · ${session.guestsCount} comensal(es)${session.waiter ? ` · ${session.waiter.name}` : ''}`
                : table.status === 'RESERVED'
                  ? `Reservada para ${table.reservedFor || 'Cliente'}`
                  : `Libre · Capacidad ${table.capacity} personas`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-ivory/65 hover:text-ivory transition-colors"
            aria-label="Cerrar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Estado: Mesa LIBRE o RESERVADA */}
        {!session ? (
          <div className="p-5 space-y-5 overflow-y-auto flex-1">
            <div className="rounded-2xl bg-navy/60 border border-ivory/10 p-4 space-y-3.5">
              <h4 className="text-xs font-bold uppercase tracking-wider text-ivory/65 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-gold" /> Abrir mesa
              </h4>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-ivory/55 mb-1">Comensales</label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={guestsCount}
                    onChange={(e) => setGuestsCount(Number(e.target.value))}
                    className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-2 text-sm text-ivory font-bold outline-none tabular-nums"
                  />
                </div>
                {waiters.length > 0 && (
                  <div>
                    <label className="block text-[11px] text-ivory/55 mb-1">Mozo</label>
                    <CustomSelect
                      value={selectedWaiterId}
                      onChange={setSelectedWaiterId}
                      buttonClassName="py-2 text-xs bg-navy border-ivory/15"
                      options={[
                        { value: '', label: 'Sin asignar' },
                        ...waiters.map((w) => ({ value: w.id, label: w.name })),
                      ]}
                    />
                  </div>
                )}
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={handleOpenTable}
                className="w-full py-2.5 rounded-xl bg-gold hover:bg-gold-light text-navy font-bold text-xs inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
              >
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                Abrir Mesa {table.number}
              </button>
            </div>

            {/* Reservar */}
            <div className="rounded-2xl bg-navy/40 border border-ivory/10 p-4 space-y-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-ivory/60 flex items-center gap-1.5">
                <CalendarClock className="w-3.5 h-3.5 text-sky-400" /> Reserva
              </h4>
              <input
                type="text"
                value={reserveName}
                onChange={(e) => setReserveName(e.target.value)}
                placeholder="Nombre de la reserva (ej: Familia Pérez 21hs)"
                className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-2 text-xs text-ivory outline-none"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleReserve(false)}
                  className="flex-1 py-2 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-300 font-bold text-xs transition-colors"
                >
                  {table.status === 'RESERVED' ? 'Actualizar reserva' : 'Marcar reservada'}
                </button>
                {table.status === 'RESERVED' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleReserve(true)}
                    className="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory/70 text-xs font-semibold"
                  >
                    Liberar
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : (
          /* Estado: Mesa ABIERTA (solo 2 pestañas: Comanda | Mesa) */
          <>
            <div className="px-5 pt-2 border-b border-ivory/10 flex items-center gap-6">
              {([
                { id: 'comanda' as const, label: `Comanda (${activeItems.length})` },
                { id: 'mesa' as const, label: 'Mesa' },
              ]).map((t) => {
                const active = panelTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setPanelTab(t.id)}
                    className={`relative pb-2.5 text-xs font-bold transition-colors ${
                      active ? 'text-ivory' : 'text-ivory/45 hover:text-ivory/80'
                    }`}
                  >
                    {t.label}
                    {active && <span className="absolute left-0 right-0 bottom-0 h-[2px] bg-gold" />}
                  </button>
                );
              })}
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {panelTab === 'comanda' && (
                <>
                  {activeItems.length === 0 ? (
                    <div className="py-12 text-center space-y-3">
                      <ShoppingCart className="w-8 h-8 text-ivory/20 mx-auto" />
                      <div>
                        <p className="text-sm font-semibold text-ivory/70">Sin productos cargados</p>
                        <p className="text-xs text-ivory/40 mt-0.5">
                          Agregá platos y bebidas desde el POS con toda la carta.
                        </p>
                      </div>
                      <Link
                        href={`/pos?tableId=${table.id}&from=mesas`}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy font-bold text-xs transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" /> Agregar platos en POS
                      </Link>
                    </div>
                  ) : (
                    <>
                      <div className="rounded-xl bg-navy/50 border border-ivory/10 divide-y divide-ivory/8">
                        {activeItems.map((it) => (
                          <div key={it.id} className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-ivory truncate">
                                <span className="text-gold mr-1.5">{it.quantity}×</span>
                                {it.name}
                              </p>
                              <div className="flex items-center gap-2 mt-0.5">
                                <span className="text-[10px] text-ivory/45">
                                  {it.isPaid
                                    ? 'Pagado'
                                    : it.kdsStatus === 'DRAFT'
                                      ? kdsEnabled ? 'Sin enviar a cocina' : 'Cargado'
                                      : it.kdsStatus === 'READY'
                                        ? 'Listo'
                                        : 'En cocina'}
                                </span>
                                {it.notes && (
                                  <span className="text-[10px] text-amber-300/80 truncate">· {it.notes}</span>
                                )}
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="text-xs font-bold text-ivory tabular-nums">
                                {fmtARS(Number(it.unitPrice) * it.quantity)}
                              </span>
                              {!it.isPaid && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleVoidItem(it.id, it.name)}
                                  title="Anular ítem"
                                  className="p-1 rounded-lg text-ivory/35 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>

                      {/* Acciones secundarias discretas */}
                      <div className="flex flex-wrap gap-2">
                        {kdsEnabled && draftItems.length > 0 && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={handleSendKds}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-300 text-xs font-bold transition-colors"
                          >
                            <ChefHat className="w-3.5 h-3.5" /> Enviar pendientes ({draftItems.length})
                          </button>
                        )}
                        {session.status !== 'WAITING_BILL' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={handleRequestBill}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/10 text-ivory/75 text-xs font-semibold transition-colors"
                          >
                            <Receipt className="w-3.5 h-3.5" /> Marcar pide cuenta
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </>
              )}

              {panelTab === 'mesa' && (
                <div className="space-y-4">
                  {/* Cambiar mozo o mover mesa */}
                  <div className="rounded-xl bg-navy/50 border border-ivory/10 p-4 space-y-3">
                    <p className="text-xs font-bold text-ivory flex items-center gap-1.5">
                      <ArrowLeftRight className="w-3.5 h-3.5 text-gold" /> Mozo y cambio de mesa
                    </p>
                    {waiters.length > 0 && (
                      <div>
                        <label className="block text-[11px] text-ivory/50 mb-1">Mozo asignado</label>
                        <CustomSelect
                          value={transferWaiterId}
                          onChange={setTransferWaiterId}
                          buttonClassName="py-2 text-xs bg-navy border-ivory/15"
                          options={[
                            { value: '', label: 'Sin asignar' },
                            ...waiters.map((w) => ({ value: w.id, label: w.name })),
                          ]}
                        />
                      </div>
                    )}
                    <div>
                      <label className="block text-[11px] text-ivory/50 mb-1">Mover cuenta a otra mesa libre</label>
                      <CustomSelect
                        value={transferTableId}
                        onChange={setTransferTableId}
                        placeholder="Mantener en esta mesa"
                        buttonClassName="py-2 text-xs bg-navy border-ivory/15"
                        options={[
                          { value: '', label: 'Mantener en esta mesa' },
                          ...freeTables.map((t) => ({ value: t.id, label: `Mesa ${t.number}${t.label ? ` (${t.label})` : ''}` })),
                        ]}
                      />
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleTransfer}
                      className="w-full py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory text-xs font-bold transition-colors"
                    >
                      Aplicar cambios
                    </button>
                  </div>

                  {/* Unir / separar mesas */}
                  <div className="rounded-xl bg-navy/50 border border-ivory/10 p-4 space-y-3">
                    <p className="text-xs font-bold text-ivory flex items-center gap-1.5">
                      <Link2 className="w-3.5 h-3.5 text-gold" /> Unir mesas
                    </p>
                    {session.mergedTableIds.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {session.mergedTableIds.map((mId) => {
                          const mt = allTables.find((x) => x.id === mId);
                          return (
                            <span
                              key={mId}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-gold/15 border border-gold/30 text-xs font-bold text-gold"
                            >
                              Mesa {mt?.number ?? '?'}
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleMerge('UNMERGE', mId)}
                                title="Separar mesa"
                              >
                                <Unlink className="w-3 h-3 hover:text-rose-300" />
                              </button>
                            </span>
                          );
                        })}
                      </div>
                    )}
                    <div className="flex gap-2">
                      <div className="flex-1">
                        <CustomSelect
                          value={mergeTableId}
                          onChange={setMergeTableId}
                          placeholder="Elegir mesa libre..."
                          buttonClassName="py-2 text-xs bg-navy border-ivory/15"
                          options={freeTables.map((t) => ({
                            value: t.id,
                            label: `Mesa ${t.number}`,
                          }))}
                        />
                      </div>
                      <button
                        type="button"
                        disabled={!mergeTableId || busy}
                        onClick={() => handleMerge('MERGE', mergeTableId)}
                        className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory text-xs font-bold disabled:opacity-40"
                      >
                        Unir
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Footer protagonista: Total + Agregar platos (POS) + Cobrar en POS */}
            <div className="p-4 border-t border-ivory/10 bg-navy/70 space-y-3">
              <div className="flex items-baseline justify-between">
                <span className="text-xs text-ivory/55">
                  Total mesa{session.paidAmount > 0 ? ` · Pagado: ${fmtARS(session.paidAmount)}` : ''}
                </span>
                <span className="text-xl font-extrabold text-gold tabular-nums">
                  {fmtARS(session.remainingAmount)}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handlePrintPreBill}
                  disabled={activeItems.length === 0}
                  className="col-span-2 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory font-bold text-xs transition-colors disabled:opacity-35"
                >
                  <Printer className="w-3.5 h-3.5 text-gold" /> Imprimir pre-cuenta
                </button>
                <Link
                  href={`/pos?tableId=${table.id}&from=mesas`}
                  className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory font-bold text-xs transition-colors"
                >
                  <Plus className="w-4 h-4 text-gold" /> Agregar platos
                </Link>
                <Link
                  href={`/pos?tableId=${table.id}&from=mesas&action=checkout`}
                  className={`inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl font-bold text-xs transition-colors ${
                    activeItems.length > 0
                      ? 'bg-gold hover:bg-gold-light text-navy'
                      : 'bg-white/5 text-ivory/35 pointer-events-none border border-ivory/10'
                  }`}
                >
                  <DollarSign className="w-4 h-4" /> Cobrar en POS
                </Link>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
