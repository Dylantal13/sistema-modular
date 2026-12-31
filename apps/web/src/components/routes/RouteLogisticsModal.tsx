'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  X, Scale, Package, Printer, CheckCircle2, ClipboardList, Tag,
  Loader2, History, AlertTriangle, MapPin, Save, DollarSign, CheckSquare, Square, Lock, UserCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { useRealtime } from '@/context/RealtimeContext';
import { DecimalInput } from '@/components/ui/DecimalInput';

interface LoadSheetItem {
  index: number;
  productId: string | null;
  name: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  subtotal: number;
  isWeighable: boolean;
  sellByPieceVariableWeight: boolean;
  pieceCount: number | null;
  estimatedWeight: number | null;
  actualWeight: number | null;
  maxWeightMarginGrams?: number | null;
  storageLocation: string;
  weighingNotes: string | null;
  weighedByName?: string | null;
  weighedAt?: string | null;
  prepared?: boolean;
  preparedByName?: string | null;
  preparedAt?: string | null;
}

interface ClientCreditSummary {
  creditAccountId: string;
  balance: number;
  creditLimit: number | null;
  lastActivityAt: string;
  recentMovements: Array<{
    id: string;
    type?: string;
    amount: number;
    description?: string | null;
    saleId?: string | null;
    createdAt: string;
  }>;
}

interface LoadSheetOrder {
  id: string;
  orderNumber: number;
  customerName: string | null;
  customerPhone: string | null;
  deliveryAddress: string | null;
  clientId: string | null;
  status: string;
  weighingStatus: string;
  weighedAt: string | null;
  weighedByName: string | null;
  confirmedAt: string | null;
  confirmedByName: string | null;
  weighablesConfirmedAt?: string | null;
  weighablesConfirmedBy?: string | null;
  nonWeighablesConfirmedAt?: string | null;
  nonWeighablesConfirmedBy?: string | null;
  auditHistory: Array<{ at: string; action: string; actor: string; detail: string }>;
  notes: string | null;
  total: number;
  createdAt: string;
  items: LoadSheetItem[];
  hasWeighables?: boolean;
  hasNonWeighables?: boolean;
  weighablesFilled?: boolean;
  nonWeighablesFilled?: boolean;
  weighablesConfirmed?: boolean;
  nonWeighablesConfirmed?: boolean;
  weighablesComplete?: boolean;
  nonWeighablesComplete?: boolean;
  isReadyForRouteSheet?: boolean;
  clientCredit: ClientCreditSummary | null;
}

interface SummaryRow {
  productId: string;
  name: string;
  unit: string;
  storageLocation: string;
  isWeighable: boolean;
  sellByPieceVariableWeight: boolean;
  totalQty: number;
  totalEstimatedWeight: number;
  totalActualWeight: number;
  weighedCount: number;
  orderCount: number;
}

interface LoadSheetPayload {
  route: {
    id: string;
    name: string;
    scheduledDate: string | null;
    assignedName: string | null;
    status: string;
    stops: Array<{
      id: string;
      sortOrder: number;
      label: string;
      address: string;
      phone: string | null;
      orderId: string | null;
      amountToCollect: number | null;
      notes: string | null;
      clientId: string | null;
      clientCredit: ClientCreditSummary | null;
    }>;
  };
  orders: LoadSheetOrder[];
  weighableSummary: SummaryRow[];
  nonWeighableSummary?: SummaryRow[];
  fullSummary: SummaryRow[];
}

interface Props {
  routeId: string;
  routeName: string;
  availableRoutes?: Array<{ id: string; name: string }>;
  onChangeRoute?: (next: { id: string; name: string }) => void;
  initialDateFrom?: string;
  initialDateTo?: string;
  storeName: string;
  isAdmin: boolean;
  initialTab?: 'weigh' | 'full' | 'route';
  onClose: () => void;
  onUpdated?: () => void;
}

const fmtARS = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);

const fmtShortTime = (iso?: string | null) => {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });
  } catch {
    return '';
  }
};

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export default function RouteLogisticsModal({
  routeId,
  routeName,
  availableRoutes,
  onChangeRoute,
  initialDateFrom: _initialDateFrom,
  initialDateTo: _initialDateTo,
  storeName,
  isAdmin,
  initialTab = 'weigh',
  onClose,
  onUpdated,
}: Props) {
  const [tab, setTab] = useState<'weigh' | 'full' | 'verify' | 'route' | 'history'>(initialTab);
  const [data, setData] = useState<LoadSheetPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [weightDrafts, setWeightDrafts] = useState<Record<string, Record<number, string>>>({});
  const [savingOrderId, setSavingOrderId] = useState<string | null>(null);
  const [savingPrepKey, setSavingPrepKey] = useState<string | null>(null);
  const [confirmingVerification, setConfirmingVerification] = useState(false);
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);
  const [expandedOrderSheetId, setExpandedOrderSheetId] = useState<string | null>(null);
  const [historySubTab, setHistorySubTab] = useState<'weigh' | 'full' | 'route'>('weigh');
  const [payingClientId, setPayingClientId] = useState<string | null>(null);
  const [partialPayAmount, setPartialPayAmount] = useState('');
  const [partialPayMethod, setPartialPayMethod] = useState<'CASH' | 'TRANSFER' | 'CARD'>('CASH');
  const [savingPartialPay, setSavingPartialPay] = useState(false);

  // Checkboxes interactivos por ítem/pedido en la Hoja de Ruta (persistidos en el día)
  const checklistStorageKey = useMemo(
    () => `sm_route_checklist_${routeId}_${new Date().toLocaleDateString('en-CA')}`,
    [routeId],
  );
  const [checkedKeys, setCheckedKeys] = useState<Record<string, boolean>>(() => {
    if (typeof window === 'undefined') return {};
    try {
      const raw = localStorage.getItem(`sm_route_checklist_${routeId}_${new Date().toLocaleDateString('en-CA')}`);
      return raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
    } catch {
      return {};
    }
  });

  const persistChecklist = useCallback(
    (next: Record<string, boolean>) => {
      try {
        localStorage.setItem(checklistStorageKey, JSON.stringify(next));
      } catch {
        /* ignore */
      }
    },
    [checklistStorageKey],
  );

  const toggleItemChecked = (order: LoadSheetOrder, it: LoadSheetItem) => {
    if (it.isWeighable && !(it.actualWeight != null && it.actualWeight > 0)) {
      toast.warning(`Primero cargá el peso real de "${it.name}" en la Hoja de Pesables`);
      return;
    }
    const key = `${order.id}:${it.index}`;
    setCheckedKeys((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      persistChecklist(next);
      return next;
    });
  };

  const toggleOrderChecked = (order: LoadSheetOrder) => {
    const hasUnweighed = order.items.some((it) => it.isWeighable && !(it.actualWeight != null && it.actualWeight > 0));
    if (hasUnweighed) {
      toast.warning('No podés controlar este pedido hasta cargar el peso real de todos los productos pesables');
      return;
    }
    const allChecked = order.items.length > 0 && order.items.every((it) => Boolean(checkedKeys[`${order.id}:${it.index}`]));
    setCheckedKeys((prev) => {
      const next = { ...prev };
      for (const it of order.items) {
        next[`${order.id}:${it.index}`] = !allChecked;
      }
      persistChecklist(next);
      return next;
    });
  };

  const handleToggleNonWeighable = async (order: LoadSheetOrder, it: LoadSheetItem) => {
    const key = `${order.id}:${it.index}`;
    const nextPrepared = !Boolean(it.prepared);
    setSavingPrepKey(key);
    // Actualización optimista inmediata
    setData((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        orders: prev.orders.map((o) => {
          if (o.id !== order.id) return o;
          const nextItems = o.items.map((item) =>
            item.index === it.index ? { ...item, prepared: nextPrepared } : item,
          );
          const weighItems = nextItems.filter((x) => x.isWeighable);
          const nonWeighItems = nextItems.filter((x) => !x.isWeighable);
          const weighDone = weighItems.length === 0 || weighItems.every((x) => x.actualWeight != null && x.actualWeight > 0);
          const nonWeighDone = nonWeighItems.length === 0 || nonWeighItems.every((x) => Boolean(x.prepared));
          return {
            ...o,
            items: nextItems,
            weighablesComplete: weighDone,
            nonWeighablesComplete: nonWeighDone,
            isReadyForRouteSheet: nextItems.length > 0 && weighDone && nonWeighDone,
          };
        }),
      };
    });
    try {
      await api.patch(`/routes/${routeId}/orders/${order.id}/prepare-items`, {
        items: [{ index: it.index, prepared: nextPrepared }],
      });
      await load();
      onUpdated?.();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo actualizar el ítem');
      await load();
    } finally {
      setSavingPrepKey(null);
    }
  };

  const orderReadinessList = useMemo(() => {
    const orders = data?.orders ?? [];
    return orders.map((o) => {
      const weighItems = o.items.filter((x) => x.isWeighable);
      const nonWeighItems = o.items.filter((x) => !x.isWeighable);
      const hasWeigh = o.hasWeighables ?? weighItems.length > 0;
      const hasNonWeigh = o.hasNonWeighables ?? nonWeighItems.length > 0;
      const weighFilled = o.weighablesFilled ?? (!hasWeigh || weighItems.every((x) => x.actualWeight != null && x.actualWeight > 0));
      const nonWeighFilled = o.nonWeighablesFilled ?? (!hasNonWeigh || nonWeighItems.every((x) => Boolean(x.prepared)));
      const weighConfirmed = o.weighablesConfirmed ?? (!hasWeigh || Boolean(o.weighablesConfirmedAt));
      const nonWeighConfirmed = o.nonWeighablesConfirmed ?? (!hasNonWeigh || Boolean(o.nonWeighablesConfirmedAt));
      const weighDone = o.weighablesComplete ?? (weighFilled && weighConfirmed);
      const nonWeighDone = o.nonWeighablesComplete ?? (nonWeighFilled && nonWeighConfirmed);
      const ready = o.isReadyForRouteSheet ?? (o.items.length > 0 && weighDone && nonWeighDone);
      return {
        order: o,
        hasWeigh,
        hasNonWeigh,
        weighFilled,
        nonWeighFilled,
        weighConfirmed,
        nonWeighConfirmed,
        weighDone,
        nonWeighDone,
        ready,
      };
    });
  }, [data?.orders]);

  const readyOrdersForRouteCount = useMemo(
    () => orderReadinessList.filter((r) => r.ready).length,
    [orderReadinessList],
  );
  const prepDoneCount = useMemo(
    () => orderReadinessList.filter((r) => r.weighFilled && r.nonWeighFilled).length,
    [orderReadinessList],
  );
  const allPrepDone =
    orderReadinessList.length > 0 && prepDoneCount === orderReadinessList.length;

  const verifiedOrdersCount = useMemo(
    () =>
      (data?.orders ?? []).filter(
        (o) =>
          o.weighingStatus === 'CONFIRMED' ||
          Boolean(o.confirmedAt) ||
          (o.items.length > 0 &&
            o.items.every((it) => {
              const weighOk = !it.isWeighable || (it.actualWeight != null && it.actualWeight > 0);
              return weighOk && Boolean(checkedKeys[`${o.id}:${it.index}`]);
            })),
      ).length,
    [data?.orders, checkedKeys],
  );
  const allVerifiedReadyToConfirm =
    (data?.orders.length ?? 0) > 0 && verifiedOrdersCount === (data?.orders.length ?? 0);

  const allOrdersConfirmedInDb = useMemo(
    () =>
      (data?.orders.length ?? 0) > 0 &&
      (data?.orders ?? []).every((o) => o.weighingStatus === 'CONFIRMED' || Boolean(o.confirmedAt)),
    [data?.orders],
  );
  const allOrdersReadyForRoute = allOrdersConfirmedInDb;

  const closedHistoryOrders = useMemo(
    () => orderReadinessList.filter((r) => r.order.weighingStatus === 'CONFIRMED' || Boolean(r.order.confirmedAt)),
    [orderReadinessList],
  );

  const handleSaveSingleWeight = async (order: LoadSheetOrder, it: LoadSheetItem) => {
    const raw = (weightDrafts[order.id]?.[it.index] ?? '').replace(',', '.').trim();
    const num = parseFloat(raw);
    if (!Number.isFinite(num) || num <= 0) {
      toast.warning('Ingresá un peso real mayor a 0');
      return;
    }
    const key = `${order.id}:${it.index}`;
    setSavingOrderId(key);
    try {
      await api.patch(`/routes/${routeId}/orders/${order.id}/weigh`, {
        items: [{ index: it.index, actualWeight: num }],
      });
      toast.success(`Peso guardado: ${num} ${it.unit} (${it.name})`);
      await load();
      onUpdated?.();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo guardar el peso');
    } finally {
      setSavingOrderId(null);
    }
  };

  const handleConfirmVerification = async () => {
    if (!isAdmin) return;
    if (!allPrepDone) {
      toast.warning('Primero completá todos los productos en Pesables y No Pesables.');
      return;
    }
    if (!allVerifiedReadyToConfirm) {
      toast.warning('Primero marcá como controlados todos los pedidos en Verificación.');
      return;
    }
    setConfirmingVerification(true);
    try {
      await api.post(`/routes/${routeId}/confirm-load`, {});
      toast.success('Verificación confirmada · Hoja de Ruta desbloqueada');
      await load();
      onUpdated?.();
      setTab('route');
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo confirmar la verificación');
    } finally {
      setConfirmingVerification(false);
    }
  };

  const handleRegisterRoutePayment = async (clientId: string, customerName: string) => {
    const amount = parseFloat(partialPayAmount.replace(',', '.'));
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.warning('Ingresá un monto válido mayor a 0');
      return;
    }
    setSavingPartialPay(true);
    try {
      await api.post(`/credit-accounts/${clientId}/payment`, {
        amount,
        method: partialPayMethod,
        notes: `Cobro en ruta "${routeName}"`,
      });
      toast.success(`Pago de ${fmtARS(amount)} registrado para ${customerName}`);
      setPayingClientId(null);
      setPartialPayAmount('');
      await load();
      onUpdated?.();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo registrar el pago');
    } finally {
      setSavingPartialPay(false);
    }
  };

  const buildLoadSheetUrl = useCallback(() => {
    return `/routes/${routeId}/load-sheet`;
  }, [routeId]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data: res } = await api.get<LoadSheetPayload>(buildLoadSheetUrl(), { headers: { 'x-skip-cache': '1' } });
      setData(res);
      const nextDrafts: Record<string, Record<number, string>> = {};
      for (const o of res.orders) {
        nextDrafts[o.id] = {};
        for (const it of o.items) {
          if (it.isWeighable) {
            nextDrafts[o.id][it.index] =
              it.actualWeight != null && it.actualWeight > 0
                ? String(it.actualWeight)
                : '';
          }
        }
      }
      setWeightDrafts(nextDrafts);
    } catch {
      toast.error('No se pudieron cargar las hojas de depósito');
    } finally {
      setLoading(false);
    }
  }, [buildLoadSheetUrl]);

  useEffect(() => {
    load();
  }, [load]);

  useRealtime(['kds:updated', 'menu:updated'], () => {
    const prevOrders = data?.orders ?? [];
    api.get<LoadSheetPayload>(buildLoadSheetUrl(), { headers: { 'x-skip-cache': '1' } })
      .then(({ data: fresh }) => {
        for (const prevOrd of prevOrders) {
          const hadDraft = weightDrafts[prevOrd.id] && Object.keys(weightDrafts[prevOrd.id]).length > 0;
          const stillThere = fresh.orders.find((o) => o.id === prevOrd.id && o.status !== 'CANCELLED');
          if (hadDraft && !stillThere) {
            toast.warning(
              `El administrador canceló el Pedido #${String(prevOrd.orderNumber).padStart(3, '0')} mientras cargabas los pesos.`,
              { duration: 5500 },
            );
          }
        }
        setData(fresh);
      })
      .catch(() => {});
  });

  const groupedNonWeighable = useMemo(() => {
    const source = data?.nonWeighableSummary ?? (data?.fullSummary ?? []).filter((r) => !r.isWeighable);
    const groups = new Map<string, SummaryRow[]>();
    for (const row of source) {
      const arr = groups.get(row.storageLocation) ?? [];
      arr.push(row);
      groups.set(row.storageLocation, arr);
    }
    return Array.from(groups.entries());
  }, [data?.nonWeighableSummary, data?.fullSummary]);

  const groupedWeighable = useMemo(() => {
    const groups = new Map<string, SummaryRow[]>();
    for (const row of data?.weighableSummary ?? []) {
      const arr = groups.get(row.storageLocation) ?? [];
      arr.push(row);
      groups.set(row.storageLocation, arr);
    }
    return Array.from(groups.entries());
  }, [data?.weighableSummary]);

  const handleSaveWeights = async (order: LoadSheetOrder) => {
    const drafts = weightDrafts[order.id] ?? {};
    const itemsPayload: Array<{ index: number; actualWeight: number }> = [];
    for (const it of order.items) {
      if (!it.isWeighable) continue;
      const raw = (drafts[it.index] ?? '').replace(',', '.').trim();
      const num = parseFloat(raw);
      if (Number.isFinite(num) && num > 0) {
        itemsPayload.push({ index: it.index, actualWeight: num });
      }
    }
    if (itemsPayload.length === 0) {
      toast.warning('Ingresá al menos un peso real válido mayor a 0');
      return;
    }
    setSavingOrderId(order.id);
    try {
      await api.patch(`/routes/${routeId}/orders/${order.id}/weigh`, { items: itemsPayload });
      toast.success(`Pesos guardados para Pedido #${String(order.orderNumber).padStart(3, '0')}`);
      await load();
      onUpdated?.();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al guardar los pesos');
    } finally {
      setSavingOrderId(null);
    }
  };

  const printHtml = (title: string, bodyHtml: string, pageCss = 'A4 portrait') => {
    const win = window.open('', '_blank', 'width=900,height=700');
    if (!win) {
      toast.error('Permití ventanas emergentes para imprimir');
      return;
    }
    win.document.write(`<!doctype html><html><head><meta charset="utf-8"/><title>${esc(title)}</title><style>
      body{font-family:system-ui,-apple-system,sans-serif;font-size:12px;color:#111;margin:0;padding:16px;}
      h1{font-size:18px;margin:0 0 4px;} h2{font-size:14px;margin:14px 0 6px;border-bottom:1.5px solid #222;padding-bottom:3px;}
      .meta{color:#444;font-size:11px;margin-bottom:12px;}
      table{width:100%;border-collapse:collapse;margin-bottom:12px;}
      th,td{border:1px solid #ccc;padding:6px 8px;text-align:left;vertical-align:top;}
      th{background:#f3f4f6;font-size:11px;text-transform:uppercase;}
      .num{text-align:right;font-variant-numeric:tabular-nums;}
      .box{border:1.5px dashed #333;padding:10px;margin-bottom:10px;page-break-inside:avoid;}
      .label-card{border:2px solid #000;border-radius:6px;padding:10px 12px;margin-bottom:10px;page-break-inside:avoid;}
      @media print{@page{size:${pageCss};margin:0;}body{padding:12mm;}}
    </style></head><body>${bodyHtml}<script>window.onload=function(){window.print();};</script></body></html>`);
    win.document.close();
  };

  const handlePrintLoadSheet = (onlyWeighable: boolean) => {
    if (!data) return;
    const groups = onlyWeighable ? groupedWeighable : groupedNonWeighable;
    const title = onlyWeighable
      ? `Hoja de Pesables — ${routeName}`
      : `Hoja de No Pesables — ${routeName}`;
    const printedAt = new Date().toLocaleString('es-AR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const sections = groups.map(([loc, rows]) => {
      if (onlyWeighable) {
        const trs = rows
          .map(
            (r) => `<tr>
              <td><strong>${esc(r.name)}</strong>${r.sellByPieceVariableWeight ? ' <small>(por pieza)</small>' : ''}</td>
              <td class="num">${r.totalQty} ${esc(r.sellByPieceVariableWeight ? 'pz' : r.unit)}</td>
              <td class="num">${r.totalEstimatedWeight.toFixed(3)} ${esc(r.unit)}</td>
              <td class="num">${r.totalActualWeight > 0 ? `<strong>${r.totalActualWeight.toFixed(3)} ${esc(r.unit)}</strong>` : '<span style="color:#888">_________</span>'}</td>
            </tr>`,
          )
          .join('');
        return `<h2>Sector: ${esc(loc)}</h2><table><thead><tr><th>Producto</th><th class="num">Cantidad</th><th class="num">Peso Est.</th><th class="num">Peso Real</th></tr></thead><tbody>${trs}</tbody></table>`;
      }
      const trs = rows
        .map(
          (r) => `<tr>
            <td style="text-align:center;width:28px;font-size:14px">☐</td>
            <td><strong>${esc(r.name)}</strong></td>
            <td class="num"><strong>${r.totalQty} ${esc(r.unit)}</strong></td>
            <td class="num">${r.orderCount} pedido/s</td>
          </tr>`,
        )
        .join('');
      return `<h2>Sector: ${esc(loc)}</h2><table><thead><tr><th style="width:28px"></th><th>Producto</th><th class="num">Cantidad</th><th class="num">Pedidos</th></tr></thead><tbody>${trs}</tbody></table>`;
    }).join('');
    printHtml(
      title,
      `<h1>${esc(title)}</h1><div class="meta">${esc(storeName)} · Impreso: ${esc(printedAt)} · Pedidos: ${data.orders.length}</div>${sections || '<p>No hay ítems para mostrar.</p>'}`,
    );
  };

  const handlePrintFullRouteSheet = () => {
    if (!data) return;
    const blocks = data.orders.map((o, orderIdx) => {
      const rows = o.items
        .map((it) => {
          const isChecked = Boolean(checkedKeys[`${o.id}:${it.index}`]);
          return `<tr>
            <td style="text-align:center;width:28px;font-size:14px">${isChecked ? '☑' : '☐'}</td>
            <td>${esc(it.name)} <small style="color:#666">[${esc(it.storageLocation)}]</small></td>
            <td class="num">${it.quantity} ${esc(it.sellByPieceVariableWeight ? 'pz' : it.unit)}</td>
            <td class="num">${it.actualWeight != null ? `<strong>${it.actualWeight} ${esc(it.unit)}</strong>` : it.estimatedWeight != null ? `~${it.estimatedWeight} ${esc(it.unit)}` : '—'}</td>
            <td class="num">${fmtARS(it.subtotal)}</td>
          </tr>`;
        })
        .join('');
      const debtLine = o.clientCredit && o.clientCredit.balance > 0
        ? `<div style="margin-top:6px;padding:6px;background:#fff7ed;border:1px solid #f59e0b;"><strong>Deuda acumulada en Cta. Cte.:</strong> ${fmtARS(o.clientCredit.balance)}</div>`
        : '';
      return `<div class="box">
        <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:6px;">
          <div>
            <strong>${orderIdx + 1}. Pedido #${String(o.orderNumber).padStart(3, '0')} · ${esc(o.customerName || 'Cliente')}</strong>
            <br/><small>Ruta/Zona: ${esc(routeName)} · ${esc(o.deliveryAddress || 'Sin dirección')} ${o.customerPhone ? `· Tel: ${esc(o.customerPhone)}` : ''}</small>
          </div>
          <div style="font-size:15px;font-weight:800;">Total: ${fmtARS(o.total)}</div>
        </div>
        <table><thead><tr><th style="width:28px;text-align:center">OK</th><th>Producto</th><th class="num">Cant.</th><th class="num">Peso</th><th class="num">Subtotal</th></tr></thead><tbody>${rows}</tbody></table>
        ${o.notes ? `<div style="font-size:11px;color:#444;">Obs: ${esc(o.notes)}</div>` : ''}
        ${debtLine}
      </div>`;
    }).join('');
    const grandTotal = data.orders.reduce((s, o) => s + o.total, 0);
    const printedAt = new Date().toLocaleString('es-AR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    printHtml(
      `Hoja de Ruta — ${routeName}`,
      `<h1>Hoja de Ruta — ${esc(routeName)}</h1><div class="meta">${esc(storeName)} · Impreso: <strong>${esc(printedAt)}</strong> · Pedidos: ${data.orders.length} · Repartidor: ${esc(data.route.assignedName || 'Sin asignar')} · Total Ruta: <strong>${fmtARS(grandTotal)}</strong></div>${blocks || '<p>No hay pedidos cargados en esta ruta.</p>'}`,
    );
  };

  const renderOrderLabelHtml = (o: LoadSheetOrder) => `<div class="label-card">
    <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1.5px solid #000;padding-bottom:4px;margin-bottom:6px;">
      <span style="font-size:11px;font-weight:700;text-transform:uppercase;">ZONA / RUTA: ${esc(routeName)}</span>
      <span style="font-size:14px;font-weight:900;">TICKET #${String(o.orderNumber).padStart(3, '0')}</span>
    </div>
    <div style="font-size:18px;font-weight:900;margin-bottom:4px;">${esc(o.customerName || 'Cliente')}</div>
    ${o.deliveryAddress ? `<div style="font-size:12px;margin-bottom:4px;">${esc(o.deliveryAddress)}</div>` : ''}
    <div style="font-size:11px;color:#333;display:flex;justify-content:space-between;">
      <span>Ítems: ${o.items.length} · Total: <strong>${fmtARS(o.total)}</strong></span>
      <span>${new Date(o.createdAt).toLocaleDateString('es-AR')}</span>
    </div>
  </div>`;

  const handlePrintSingleBoxLabel = (o: LoadSheetOrder) => {
    printHtml(`Etiqueta Ticket #${String(o.orderNumber).padStart(3, '0')} — ${routeName}`, renderOrderLabelHtml(o));
  };

  const handlePrintBoxLabels = () => {
    if (!data || data.orders.length === 0) {
      toast.warning('No hay pedidos en esta ruta para generar etiquetas');
      return;
    }
    const cutLine = `<div style="display:flex;align-items:center;gap:6px;margin:10px 0;color:#666;font-size:11px;page-break-inside:avoid;"><span>✂</span><div style="flex:1;border-top:1.5px dashed #555;"></div><span>✂</span></div>`;
    const labels = data.orders.map(renderOrderLabelHtml).join(cutLine);
    printHtml(`Etiquetas de Bandeja / Caja — ${routeName}`, labels);
  };

  return (
    <div className="fixed inset-0 z-[95] bg-black/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4">
      <div className="w-full max-w-4xl h-[90dvh] sm:h-[680px] max-h-[92dvh] bg-navy-light border border-gold/25 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header con selector de Ruta/Zona */}
        <div className="px-4 sm:px-5 py-3 border-b border-gold/15 flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2 py-0.5 rounded-md bg-gold/15 border border-gold/30 text-[10px] font-bold text-gold uppercase shrink-0">
                Hojas de Depósito
              </span>
              {availableRoutes && availableRoutes.length > 1 && onChangeRoute ? (
                <div className="w-44 sm:w-56">
                  <CustomSelect
                    value={routeId}
                    onChange={(nextId) => {
                      const found = availableRoutes.find((r) => r.id === nextId);
                      if (found) onChangeRoute(found);
                    }}
                    options={availableRoutes.map((r) => ({ value: r.id, label: r.name }))}
                    buttonClassName="!py-1 !px-2.5 !text-xs !font-bold !rounded-lg !border-ivory/20"
                  />
                </div>
              ) : (
                <h2 className="text-sm sm:text-base font-bold text-ivory truncate">{routeName}</h2>
              )}
            </div>
            <p className="text-[11px] text-ivory/50 hidden sm:block">
              Hoja de Pesables, Hoja de No Pesables, Hoja de Ruta y etiquetas para bandeja/caja.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-ivory/50 hover:text-ivory hover:bg-white/10 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs en 1 sola fila pareja (5 pasos: Pesables -> No Pesables -> Verificación -> Hoja de Ruta -> Historial) */}
        <div className="px-1.5 sm:px-4 border-b border-ivory/10 grid grid-cols-5 bg-navy/40">
          {([
            { id: 'weigh' as const,   label: 'Pesables',  fullLabel: 'Pesables',     icon: Scale },
            { id: 'full' as const,    label: 'No Pes.',   fullLabel: 'No Pesables',  icon: Package },
            { id: 'verify' as const,  label: 'Verif.',    fullLabel: 'Verificación', icon: CheckSquare },
            { id: 'route' as const,   label: 'Ruta',      fullLabel: 'Hoja de Ruta', icon: ClipboardList },
            { id: 'history' as const, label: 'Hist.',     fullLabel: 'Historial',    icon: History },
          ]).map((t) => {
            const isVerifyTab = t.id === 'verify';
            const isRouteTab = t.id === 'route';
            const isHistoryTab = t.id === 'history';
            const verifyLocked = isVerifyTab && data && data.orders.length > 0 && !allPrepDone;
            const routeLocked = isRouteTab && data && data.orders.length > 0 && !allOrdersReadyForRoute;
            const locked = verifyLocked || routeLocked;
            const Icon = locked ? Lock : t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center justify-center gap-1 px-1 sm:px-2 py-2.5 text-[10px] sm:text-xs font-semibold border-b-2 transition-colors whitespace-nowrap min-w-0 ${
                  active
                    ? 'border-gold text-gold'
                    : locked
                      ? 'border-transparent text-ivory/40 hover:text-ivory/70'
                      : 'border-transparent text-ivory/55 hover:text-ivory'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="sm:hidden truncate">{t.label}</span>
                <span className="hidden sm:inline truncate">{t.fullLabel}</span>
                {isVerifyTab && data && data.orders.length > 0 && (
                  <span
                    className={`hidden md:inline px-1.5 py-0.5 rounded text-[10px] font-bold tabular-nums shrink-0 ${
                      allPrepDone ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/15 text-amber-400'
                    }`}
                  >
                    {prepDoneCount}/{data.orders.length}
                  </span>
                )}
                {isRouteTab && data && data.orders.length > 0 && (
                  <span
                    className={`hidden md:inline px-1.5 py-0.5 rounded text-[10px] font-bold tabular-nums shrink-0 ${
                      allOrdersReadyForRoute ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/15 text-amber-400'
                    }`}
                  >
                    {verifiedOrdersCount}/{data.orders.length}
                  </span>
                )}
                {isHistoryTab && closedHistoryOrders.length > 0 && (
                  <span className="hidden sm:inline px-1.5 py-0.5 rounded text-[10px] font-bold tabular-nums bg-emerald-500/15 text-emerald-400 shrink-0">
                    {closedHistoryOrders.length}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {loading ? (
            <div className="py-16 flex items-center justify-center gap-2 text-ivory/50 text-sm">
              <Loader2 className="w-5 h-5 animate-spin text-gold" /> Cargando pedidos de la ruta...
            </div>
          ) : !data || data.orders.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <Package className="w-8 h-8 text-ivory/25 mx-auto" />
              <p className="text-sm font-semibold text-ivory/70">Todavía no hay pedidos vinculados a esta ruta</p>
              <p className="text-xs text-ivory/45">
                Usá &ldquo;Tomar pedido&rdquo; en las paradas de la ruta o desde Clientes para que aparezcan automáticamente en estas hojas.
              </p>
            </div>
          ) : tab === 'weigh' ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-ivory/60">
                  Cargá el peso real de cada producto pesable. Al completar todo se habilita <strong>Verificación</strong>.
                </p>
                <button
                  type="button"
                  onClick={() => handlePrintLoadSheet(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory"
                >
                  <Printer className="w-3.5 h-3.5 text-gold" /> Imprimir PDF
                </button>
              </div>

              {(() => {
                const flatWeighables = data.orders.flatMap((order) =>
                  order.items
                    .filter((i) => i.isWeighable)
                    .map((it) => ({ order, it })),
                );
                if (flatWeighables.length === 0) {
                  return (
                    <div className="p-6 rounded-xl border border-ivory/10 bg-navy/40 text-center text-xs text-ivory/55">
                      Ninguno de los pedidos de esta ruta contiene productos pesables. Pasá a &ldquo;No Pesables&rdquo;.
                    </div>
                  );
                }
                return (
                  <div className="space-y-2">
                    {flatWeighables.map(({ order, it }) => {
                      const rowKey = `${order.id}:${it.index}`;
                      const draftVal = weightDrafts[order.id]?.[it.index] ?? '';
                      const parsed = parseFloat(draftVal.replace(',', '.'));
                      const maxMarginKg = it.maxWeightMarginGrams && it.maxWeightMarginGrams > 0 ? it.maxWeightMarginGrams / 1000 : null;
                      const estRef = it.estimatedWeight ?? it.quantity;
                      const exceedsCap = Boolean(maxMarginKg && Number.isFinite(parsed) && parsed > estRef + maxMarginKg);
                      const isLocked = Boolean(order.confirmedAt || order.weighingStatus === 'CONFIRMED');
                      const isWeighed = it.actualWeight != null && it.actualWeight > 0;
                      const isBusy = savingOrderId === rowKey;
                      return (
                        <div
                          key={rowKey}
                          className={`rounded-xl border px-3 py-2.5 space-y-2 ${
                            isWeighed
                              ? 'bg-emerald-500/10 border-emerald-500/30'
                              : 'bg-navy/50 border-ivory/15'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <p className="text-xs sm:text-sm font-bold text-ivory truncate">{it.name}</p>
                              <p className="text-[11px] text-ivory/55">
                                Solic.: <strong>{it.sellByPieceVariableWeight ? `${it.pieceCount ?? it.quantity} piezas (cargar peso total en kg)` : `${estRef} ${it.unit}`}</strong>
                                {' · '}Sector: {it.storageLocation}
                              </p>
                            </div>
                            {isWeighed && (
                              <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-bold text-emerald-400 shrink-0 tabular-nums">
                                ✓ {it.actualWeight} {it.unit}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-2">
                            <DecimalInput
                              inputMode="decimal"
                              min="0"
                              step="0.005"
                              disabled={isLocked}
                              value={draftVal}
                              onChange={(e) =>
                                setWeightDrafts((prev) => ({
                                  ...prev,
                                  [order.id]: { ...(prev[order.id] ?? {}), [it.index]: e.target.value },
                                }))
                              }
                              placeholder={it.sellByPieceVariableWeight ? `Peso real de las ${it.pieceCount ?? it.quantity} pz (kg)` : 'Peso real de balanza'}
                              className="flex-1 min-w-0 bg-navy border border-gold/30 focus:border-gold rounded-lg px-2.5 py-1.5 text-xs font-mono text-ivory outline-none disabled:opacity-60"
                            />
                            <span className="text-xs text-ivory/65 font-bold shrink-0">{it.unit}</span>
                            <button
                              type="button"
                              disabled={isBusy || isLocked}
                              onClick={() => void handleSaveSingleWeight(order, it)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-gold hover:bg-gold-light text-navy text-xs font-extrabold disabled:opacity-45 shrink-0"
                            >
                              {isLocked ? (
                                <Lock className="w-3.5 h-3.5" />
                              ) : isBusy ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Save className="w-3.5 h-3.5" />
                              )}
                              <span>{isLocked ? 'Cerrado' : 'Guardar'}</span>
                            </button>
                          </div>

                          {exceedsCap && (
                            <p className="text-[10px] text-amber-300 flex items-center gap-1">
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                              Supera la cota superior (±{it.maxWeightMarginGrams}g). Se cobrará el peso real ingresado.
                            </p>
                          )}
                          {isAdmin && isWeighed && it.weighedByName && (
                            <p className="text-[10px] text-emerald-400 flex items-center gap-1">
                              <UserCheck className="w-3 h-3 shrink-0" />
                              <span>
                                Pesado por <strong>{it.weighedByName}</strong>
                                {it.weighedAt ? ` · ${fmtShortTime(it.weighedAt)}` : ''}
                              </span>
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          ) : tab === 'full' ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-ivory/60">
                  Marcá con el tilde cada artículo por unidad a medida que lo preparás. Al completar todo se habilita <strong>Verificación</strong>.
                </p>
                <button
                  type="button"
                  onClick={() => handlePrintLoadSheet(false)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory"
                >
                  <Printer className="w-3.5 h-3.5 text-gold" /> Imprimir PDF
                </button>
              </div>
              {(() => {
                const flatNonWeighables = data.orders.flatMap((order) =>
                  order.items
                    .filter((i) => !i.isWeighable)
                    .map((it) => ({ order, it })),
                );
                if (flatNonWeighables.length === 0) {
                  return (
                    <div className="p-6 rounded-xl border border-ivory/10 bg-navy/40 text-center text-xs text-ivory/55">
                      Ninguno de los pedidos de esta ruta contiene productos no pesables. Pasá a &ldquo;Pesables&rdquo;.
                    </div>
                  );
                }
                return (
                  <div className="space-y-1.5">
                    {flatNonWeighables.map(({ order, it }) => {
                      const rowKey = `${order.id}:${it.index}`;
                      const checked = Boolean(it.prepared);
                      const isBusy = savingPrepKey === rowKey;
                      const isLocked = Boolean(order.confirmedAt || order.weighingStatus === 'CONFIRMED');
                      return (
                        <label
                          key={rowKey}
                          className={`flex flex-col gap-1 px-3 py-2.5 rounded-xl border transition-colors ${
                            isLocked ? 'cursor-default' : 'cursor-pointer'
                          } ${
                            checked
                              ? 'bg-emerald-500/10 border-emerald-500/30 text-ivory/70'
                              : 'bg-navy/50 border-ivory/15 text-ivory hover:border-gold/35'
                          } ${isBusy ? 'opacity-65' : ''}`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-2.5 min-w-0 text-xs sm:text-sm">
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={isBusy || isLocked}
                                onChange={() => {
                                  if (!isLocked) void handleToggleNonWeighable(order, it);
                                }}
                                className="w-4 h-4 accent-gold rounded shrink-0 disabled:opacity-60"
                              />
                              <span className={`truncate font-semibold ${checked ? 'line-through' : ''}`}>{it.name}</span>
                              <span className="text-[10px] text-ivory/45 shrink-0">[{it.storageLocation}]</span>
                            </span>
                            <span className="text-xs font-bold tabular-nums shrink-0 text-gold">
                              {it.quantity} {it.unit}
                            </span>
                          </div>
                          {isAdmin && checked && it.preparedByName && (
                            <span className="pl-6 text-[10px] text-emerald-400 inline-flex items-center gap-1">
                              <UserCheck className="w-3 h-3 shrink-0" />
                              Preparado por <strong>{it.preparedByName}</strong>
                              {it.preparedAt ? ` · ${fmtShortTime(it.preparedAt)}` : ''}
                            </span>
                          )}
                        </label>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          ) : tab === 'verify' ? (
            !allPrepDone && !isAdmin ? (
              <div className="py-10 px-4 max-w-lg mx-auto text-center space-y-3">
                <div className="w-11 h-11 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center mx-auto">
                  <Lock className="w-5 h-5 text-amber-400" />
                </div>
                <h3 className="text-sm sm:text-base font-bold text-ivory">
                  Verificación bloqueada hasta completar Pesables y No Pesables
                </h3>
                <p className="text-xs text-ivory/65">
                  Faltan completar productos en Pesables o No Pesables ({prepDoneCount} de {data.orders.length} pedidos listos para verificar).
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setTab('weigh')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gold/15 hover:bg-gold/25 border border-gold/40 text-xs font-bold text-gold"
                  >
                    <Scale className="w-3.5 h-3.5" /> Ir a Pesables
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('full')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-bold text-ivory"
                  >
                    <Package className="w-3.5 h-3.5 text-gold" /> Ir a No Pesables
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {!allPrepDone && isAdmin && (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-ivory/80 flex items-center gap-2">
                    <Lock className="w-4 h-4 text-amber-400 shrink-0" />
                    <span>
                      Todavía faltan completar ítems en Pesables o No Pesables ({prepDoneCount}/{data.orders.length} pedidos listos).
                    </span>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-ivory/10">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ivory/70 tabular-nums">
                    <CheckCircle2 className={`w-4 h-4 shrink-0 ${allVerifiedReadyToConfirm ? 'text-emerald-500' : 'text-ivory/40'}`} />
                    {verifiedOrdersCount} de {data.orders.length} pedidos verificados
                  </span>
                  {isAdmin && (
                    <button
                      type="button"
                      disabled={confirmingVerification || !allPrepDone || !allVerifiedReadyToConfirm || allOrdersConfirmedInDb}
                      onClick={() => void handleConfirmVerification()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-navy text-xs font-extrabold disabled:opacity-40 transition-colors"
                    >
                      {confirmingVerification ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      )}
                      {allOrdersConfirmedInDb ? 'Verificación confirmada' : 'Confirmar Verificación y habilitar Hoja de Ruta'}
                    </button>
                  )}
                </div>

                <div className="space-y-3">
                  {data.orders.map((order) => {
                    const isConfirmedDb = order.weighingStatus === 'CONFIRMED' || Boolean(order.confirmedAt);
                    const orderChecked =
                      isConfirmedDb ||
                      (order.items.length > 0 &&
                        order.items.every((it) => {
                          const weighOk = !it.isWeighable || (it.actualWeight != null && it.actualWeight > 0);
                          return weighOk && Boolean(checkedKeys[`${order.id}:${it.index}`]);
                        }));
                    return (
                      <div
                        key={order.id}
                        className={`rounded-2xl border overflow-hidden transition-colors ${
                          orderChecked
                            ? 'border-emerald-500/45 bg-emerald-500/10'
                            : 'border-ivory/20 bg-navy-light'
                        }`}
                      >
                        <div className="px-4 py-3 bg-navy/40 border-b border-ivory/10 flex items-start justify-between gap-3">
                          <div className="flex items-start gap-2.5 min-w-0">
                            <button
                              type="button"
                              disabled={isConfirmedDb}
                              onClick={() => toggleOrderChecked(order)}
                              title={orderChecked ? 'Desmarcar pedido' : 'Marcar pedido verificado'}
                              className="mt-0.5 text-gold hover:scale-105 transition-transform shrink-0 disabled:opacity-60"
                            >
                              {orderChecked ? (
                                <CheckSquare className="w-5 h-5 text-emerald-500" />
                              ) : (
                                <Square className="w-5 h-5 text-ivory/45" />
                              )}
                            </button>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-xs font-extrabold text-gold uppercase">
                                  Pedido #{String(order.orderNumber).padStart(3, '0')}
                                </span>
                                {orderChecked && (
                                  <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-bold text-emerald-400">
                                    Verificado
                                  </span>
                                )}
                              </div>
                              <p className="text-sm font-extrabold text-ivory break-words">{order.customerName || 'Cliente'}</p>
                            </div>
                          </div>
                          <p className="text-base font-extrabold text-ivory tabular-nums shrink-0">{fmtARS(order.total)}</p>
                        </div>

                        <div className="p-3.5 space-y-2">
                          {order.items.map((it) => {
                            const needsWeigh = it.isWeighable && !(it.actualWeight != null && it.actualWeight > 0);
                            const itemDone = isConfirmedDb || (!needsWeigh && Boolean(checkedKeys[`${order.id}:${it.index}`]));
                            const estRef = it.estimatedWeight ?? it.quantity;
                            return (
                              <button
                                key={it.index}
                                type="button"
                                disabled={needsWeigh || isConfirmedDb}
                                onClick={() => toggleItemChecked(order, it)}
                                title={needsWeigh ? 'Primero cargá el peso real en Pesables' : undefined}
                                className={`w-full text-left flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl border transition-colors ${
                                  needsWeigh
                                    ? 'bg-navy/25 border-ivory/10 text-ivory/55 cursor-not-allowed opacity-75'
                                    : itemDone
                                      ? 'bg-emerald-500/10 border-emerald-500/30 text-ivory/70'
                                      : 'bg-navy/35 border-ivory/15 hover:border-ivory/30 text-ivory'
                                }`}
                              >
                                <span className="inline-flex items-start gap-2.5 min-w-0">
                                  {itemDone ? (
                                    <CheckSquare className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                                  ) : (
                                    <Square className="w-4 h-4 text-ivory/40 shrink-0 mt-0.5" />
                                  )}
                                  <span className="flex flex-col gap-1 min-w-0">
                                    <span className="text-xs sm:text-sm font-semibold break-words">
                                      {it.name}
                                    </span>
                                    <span className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                      {it.isWeighable ? (
                                        <>
                                          <span className="px-2 py-0.5 rounded-md bg-white/5 border border-ivory/15 text-ivory/75 font-semibold tabular-nums">
                                            Solicitado: {it.sellByPieceVariableWeight ? `${it.pieceCount ?? it.quantity} pz` : `${estRef} ${it.unit}`}
                                          </span>
                                          {it.actualWeight != null && it.actualWeight > 0 ? (
                                            <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 font-bold tabular-nums">
                                              Pesado: {it.actualWeight} {it.unit}
                                            </span>
                                          ) : (
                                            <span className="px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/30 text-amber-400 font-bold">
                                              Sin pesar
                                            </span>
                                          )}
                                          {isAdmin && it.weighedByName && (
                                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-sky-500/15 border border-sky-500/30 text-[10px] font-semibold text-sky-400">
                                              <UserCheck className="w-3 h-3 shrink-0" />
                                              {it.weighedByName}{it.weighedAt ? ` · ${fmtShortTime(it.weighedAt)}` : ''}
                                            </span>
                                          )}
                                        </>
                                      ) : (
                                        <>
                                          <span className="px-2 py-0.5 rounded-md bg-white/5 border border-ivory/15 text-ivory/75 font-semibold tabular-nums">
                                            Cantidad: {it.quantity} {it.unit}
                                          </span>
                                          {it.prepared ? (
                                            <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 font-bold">
                                              Preparado
                                            </span>
                                          ) : (
                                            <span className="px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/30 text-amber-400 font-bold">
                                              Sin preparar
                                            </span>
                                          )}
                                          {isAdmin && it.prepared && it.preparedByName && (
                                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-sky-500/15 border border-sky-500/30 text-[10px] font-semibold text-sky-400">
                                              <UserCheck className="w-3 h-3 shrink-0" />
                                              {it.preparedByName}{it.preparedAt ? ` · ${fmtShortTime(it.preparedAt)}` : ''}
                                            </span>
                                          )}
                                        </>
                                      )}
                                    </span>
                                  </span>
                                </span>
                                <span className="text-xs sm:text-sm tabular-nums font-extrabold text-ivory shrink-0">
                                  {fmtARS(it.subtotal)}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )
          ) : tab === 'history' ? (
            <div className="space-y-3">
              <p className="text-xs text-ivory/60">
                Historial agrupado por pedido cerrado. Tocá un pedido para ver sus 3 hojas (Pesables, No Pesables y Hoja de Ruta) y qué empleado completó cada campo.
              </p>
              {closedHistoryOrders.length === 0 ? (
                <div className="py-12 px-4 rounded-xl border border-ivory/10 bg-navy/40 text-center space-y-1.5">
                  <History className="w-8 h-8 text-ivory/25 mx-auto" />
                  <p className="text-sm font-semibold text-ivory/75">Todavía no hay pedidos con hojas cerradas</p>
                  <p className="text-xs text-ivory/45">
                    Cuando el Administrador confirme las hojas de Pesables y No Pesables de un pedido, quedará archivado acá con sus 3 hojas.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {closedHistoryOrders.map(({ order, hasWeigh, hasNonWeigh }) => {
                    const isOpen = expandedOrderSheetId === order.id;
                    const weighItems = order.items.filter((i) => i.isWeighable);
                    const nonWeighItems = order.items.filter((i) => !i.isWeighable);
                    return (
                      <div key={order.id} className="rounded-xl border border-ivory/15 bg-navy/50 overflow-hidden">
                        <button
                          type="button"
                          onClick={() => {
                            if (isOpen) {
                              setExpandedOrderSheetId(null);
                            } else {
                              setExpandedOrderSheetId(order.id);
                              setHistorySubTab(hasWeigh ? 'weigh' : hasNonWeigh ? 'full' : 'route');
                            }
                          }}
                          className="w-full text-left px-3.5 py-3 flex flex-wrap items-center justify-between gap-2 hover:bg-white/[4%] transition-colors"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex items-center flex-wrap gap-2">
                              <span className="text-xs font-extrabold text-gold">#{String(order.orderNumber).padStart(3, '0')}</span>
                              <span className="text-sm font-bold text-ivory truncate">{order.customerName || 'Cliente'}</span>
                              <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-bold text-emerald-400">
                                Cerrado
                              </span>
                            </div>
                            <p className="text-[11px] text-ivory/50">
                              {new Date(order.createdAt).toLocaleDateString('es-AR')}
                              {order.confirmedAt ? ` · Confirmado ${fmtShortTime(order.confirmedAt)}` : ''}
                              {order.confirmedByName ? ` por ${order.confirmedByName}` : ''}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="text-sm font-extrabold text-ivory tabular-nums">{fmtARS(order.total)}</p>
                            <p className="text-[10px] font-semibold text-gold">{isOpen ? 'Ocultar hojas' : 'Ver 3 hojas'}</p>
                          </div>
                        </button>

                        {isOpen && (
                          <div className="border-t border-ivory/10 bg-navy-light/40">
                            <div className="grid grid-cols-3 border-b border-ivory/10 bg-navy/40">
                              {([
                                { id: 'weigh' as const, label: 'Pesables', icon: Scale },
                                { id: 'full' as const, label: 'No Pesables', icon: Package },
                                { id: 'route' as const, label: 'Hoja de Ruta', icon: ClipboardList },
                              ]).map((st) => {
                                const SubIcon = st.icon;
                                const activeSub = historySubTab === st.id;
                                return (
                                  <button
                                    key={st.id}
                                    type="button"
                                    onClick={() => setHistorySubTab(st.id)}
                                    className={`inline-flex items-center justify-center gap-1.5 py-2 px-2 text-[11px] font-bold border-b-2 transition-colors ${
                                      activeSub ? 'border-gold text-gold' : 'border-transparent text-ivory/55 hover:text-ivory'
                                    }`}
                                  >
                                    <SubIcon className="w-3 h-3 shrink-0" />
                                    <span className="truncate">{st.label}</span>
                                  </button>
                                );
                              })}
                            </div>

                            <div className="p-3.5 space-y-2.5">
                              {historySubTab === 'weigh' ? (
                                weighItems.length === 0 ? (
                                  <p className="text-xs text-ivory/50 text-center py-3">Este pedido no incluyó productos pesables.</p>
                                ) : (
                                  <div className="space-y-2">
                                    {order.weighablesConfirmedBy && (
                                      <p className="text-[11px] text-emerald-400 font-semibold">
                                        Confirmada por {order.weighablesConfirmedBy}{order.weighablesConfirmedAt ? ` · ${fmtShortTime(order.weighablesConfirmedAt)}` : ''}
                                      </p>
                                    )}
                                    {weighItems.map((it) => (
                                      <div key={it.index} className="rounded-lg bg-navy/50 border border-ivory/10 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                                        <div className="min-w-0">
                                          <p className="text-xs font-semibold text-ivory">{it.name}</p>
                                          <p className="text-[10px] text-ivory/55">
                                            Peso real: <strong className="text-ivory">{it.actualWeight ?? '-'} {it.unit}</strong> · Sector: {it.storageLocation}
                                          </p>
                                          {it.weighedByName && (
                                            <p className="text-[10px] text-sky-400 inline-flex items-center gap-1 mt-0.5">
                                              <UserCheck className="w-3 h-3" /> Pesado por {it.weighedByName}{it.weighedAt ? ` · ${fmtShortTime(it.weighedAt)}` : ''}
                                            </p>
                                          )}
                                        </div>
                                        <span className="text-xs font-bold text-gold tabular-nums">{fmtARS(it.subtotal)}</span>
                                      </div>
                                    ))}
                                  </div>
                                )
                              ) : historySubTab === 'full' ? (
                                nonWeighItems.length === 0 ? (
                                  <p className="text-xs text-ivory/50 text-center py-3">Este pedido no incluyó productos no pesables.</p>
                                ) : (
                                  <div className="space-y-2">
                                    {order.nonWeighablesConfirmedBy && (
                                      <p className="text-[11px] text-emerald-400 font-semibold">
                                        Confirmada por {order.nonWeighablesConfirmedBy}{order.nonWeighablesConfirmedAt ? ` · ${fmtShortTime(order.nonWeighablesConfirmedAt)}` : ''}
                                      </p>
                                    )}
                                    {nonWeighItems.map((it) => (
                                      <div key={it.index} className="rounded-lg bg-navy/50 border border-ivory/10 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                                        <div className="min-w-0">
                                          <p className="text-xs font-semibold text-ivory">{it.quantity} {it.unit} · {it.name}</p>
                                          <p className="text-[10px] text-ivory/55">Sector: {it.storageLocation}</p>
                                          {it.preparedByName && (
                                            <p className="text-[10px] text-sky-400 inline-flex items-center gap-1 mt-0.5">
                                              <UserCheck className="w-3 h-3" /> Preparado por {it.preparedByName}{it.preparedAt ? ` · ${fmtShortTime(it.preparedAt)}` : ''}
                                            </p>
                                          )}
                                        </div>
                                        <span className="text-xs font-bold text-gold tabular-nums">{fmtARS(it.subtotal)}</span>
                                      </div>
                                    ))}
                                  </div>
                                )
                              ) : (
                                <div className="space-y-2.5">
                                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                    <span className="text-ivory/65">{order.deliveryAddress || 'Sin dirección'}</span>
                                    <button
                                      type="button"
                                      onClick={() => handlePrintSingleBoxLabel(order)}
                                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory"
                                    >
                                      <Tag className="w-3.5 h-3.5 text-gold" /> Reimprimir Etiqueta
                                    </button>
                                  </div>
                                  {order.notes && (
                                    <p className="text-xs text-ivory/65 bg-navy/40 border border-ivory/10 rounded-lg px-2.5 py-1.5">
                                      Observaciones: {order.notes}
                                    </p>
                                  )}
                                  <div className="space-y-1.5">
                                    {order.items.map((it) => (
                                      <div key={it.index} className="flex items-center justify-between gap-2 text-xs border-b border-ivory/10 pb-1 last:border-b-0">
                                        <span className="text-ivory/85 truncate">
                                          {it.quantity} {it.sellByPieceVariableWeight ? 'pz' : it.unit} · {it.name}
                                          {it.isWeighable && it.actualWeight != null ? ` (${it.actualWeight} ${it.unit})` : ''}
                                        </span>
                                        <span className="font-bold text-ivory tabular-nums shrink-0">{fmtARS(it.subtotal)}</span>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : !allOrdersReadyForRoute && !isAdmin ? (
            <div className="py-8 px-3 sm:px-6 max-w-xl mx-auto space-y-4">
              <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 sm:p-5 text-center space-y-2">
                <div className="w-11 h-11 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center mx-auto">
                  <Lock className="w-5 h-5 text-amber-400" />
                </div>
                <h3 className="text-sm sm:text-base font-bold text-ivory">
                  Hoja de Ruta bloqueada hasta confirmación del Administrador
                </h3>
                <p className="text-xs text-ivory/65 leading-relaxed">
                  Se desbloquea automáticamente cuando el Administrador confirma las hojas de <strong>Pesables</strong> y <strong>No Pesables</strong> de cada pedido ({readyOrdersForRouteCount} de {data.orders.length} cerrados).
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setTab('weigh')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gold/15 hover:bg-gold/25 border border-gold/40 text-xs font-bold text-gold"
                  >
                    <Scale className="w-3.5 h-3.5" /> Ir a Pesables
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('full')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-bold text-ivory"
                  >
                    <Package className="w-3.5 h-3.5 text-gold" /> Ir a No Pesables
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wide text-ivory/50">Estado por pedido</p>
                {orderReadinessList.map(({ order, hasWeigh, hasNonWeigh, weighDone, nonWeighDone, ready }) => (
                  <div
                    key={order.id}
                    className={`rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 ${
                      ready ? 'bg-emerald-500/10 border-emerald-500/30' : 'bg-navy/50 border-ivory/15'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-ivory truncate">
                        <span className="text-gold">#{String(order.orderNumber).padStart(3, '0')}</span> · {order.customerName || 'Cliente'}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                      {hasWeigh && (
                        <span className={`px-2 py-0.5 rounded-md border ${weighDone ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400' : 'bg-amber-500/15 border-amber-500/30 text-amber-400'}`}>
                          {weighDone ? '✓ Pesables' : 'Falta Pesables'}
                        </span>
                      )}
                      {hasNonWeigh && (
                        <span className={`px-2 py-0.5 rounded-md border ${nonWeighDone ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400' : 'bg-amber-500/15 border-amber-500/30 text-amber-400'}`}>
                          {nonWeighDone ? '✓ No Pesables' : 'Falta No Pesables'}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {!allOrdersReadyForRoute && isAdmin && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-start gap-2 min-w-0">
                    <Lock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-ivory">
                        Vista de administrador · Hoja de Ruta pendiente para empleados ({readyOrdersForRouteCount}/{data.orders.length} completos)
                      </p>
                      <p className="text-[11px] text-ivory/65">
                        Se desbloqueará automáticamente cuando se completen los pesables y no pesables de todos los pedidos.
                      </p>
                    </div>
                  </div>
                </div>
              )}
              {/* Barra compacta y centrada de utilidades (secundaria frente a los pedidos) */}
              {(() => {
                const readyOrdersCount = data.orders.filter(
                  (o) => o.items.length > 0 && o.items.every((it) => Boolean(checkedKeys[`${o.id}:${it.index}`])),
                ).length;
                return (
                  <div className="flex flex-col sm:flex-row items-center justify-between gap-2.5 pb-3 border-b border-ivory/10">
                    <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 w-full sm:w-auto">
                      <button
                        type="button"
                        onClick={handlePrintFullRouteSheet}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-bold text-ivory transition-colors"
                      >
                        <Printer className="w-3.5 h-3.5 text-gold shrink-0" />
                        <span className="truncate">Imprimir PDF</span>
                      </button>
                      <button
                        type="button"
                        onClick={handlePrintBoxLabels}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-bold text-ivory transition-colors"
                      >
                        <Tag className="w-3.5 h-3.5 text-ivory/70 shrink-0" />
                        <span className="truncate">Etiquetas</span>
                      </button>
                    </div>
                    <span className="inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-ivory/65 tabular-nums">
                      <CheckCircle2 className={`w-3.5 h-3.5 shrink-0 ${readyOrdersCount === data.orders.length && data.orders.length > 0 ? 'text-emerald-500' : 'text-ivory/45'}`} />
                      {readyOrdersCount} de {data.orders.length} {data.orders.length === 1 ? 'pedido controlado' : 'pedidos controlados'}
                    </span>
                  </div>
                );
              })()}

              {/* Pedidos destacados como foco principal */}
              <div className="space-y-3">
                {data.orders.map((order) => {
                  const orderChecked = order.items.length > 0 && order.items.every((it) => Boolean(checkedKeys[`${order.id}:${it.index}`]));
                  return (
                    <div
                      key={order.id}
                      className={`rounded-2xl border overflow-hidden transition-colors shadow-sm ${
                        orderChecked
                          ? 'border-emerald-500/45 bg-emerald-500/10'
                          : 'border-ivory/20 bg-navy-light'
                      }`}
                    >
                      {/* Cabecera prominente del pedido */}
                      <div className="px-4 py-3.5 bg-navy/40 border-b border-ivory/10 flex items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <button
                            type="button"
                            onClick={() => toggleOrderChecked(order)}
                            title={orderChecked ? 'Desmarcar pedido' : 'Marcar pedido completo como controlado'}
                            className="mt-0.5 text-gold hover:scale-105 transition-transform shrink-0"
                          >
                            {orderChecked ? (
                              <CheckSquare className="w-5 h-5 text-emerald-500" />
                            ) : (
                              <Square className="w-5 h-5 text-ivory/45" />
                            )}
                          </button>
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-xs font-extrabold text-gold uppercase tracking-wide">
                                Pedido #{String(order.orderNumber).padStart(3, '0')}
                              </span>
                              {orderChecked && (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-bold text-emerald-500">
                                  Controlado
                                </span>
                              )}
                            </div>
                            <p className="text-base font-extrabold text-ivory leading-snug break-words">
                              {order.customerName || 'Cliente'}
                            </p>
                            <p className="text-xs text-ivory/60 break-words">
                              {order.deliveryAddress || 'Sin dirección'}
                            </p>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <p className="text-[10px] font-semibold text-ivory/50 uppercase tracking-wide">Total</p>
                          <p className="text-lg sm:text-xl font-extrabold text-ivory tabular-nums leading-tight">
                            {fmtARS(order.total)}
                          </p>
                        </div>
                      </div>

                      {/* Deuda en cuenta corriente (si corresponde) */}
                      {order.clientCredit && order.clientCredit.balance > 0 && (
                        <div className="px-4 py-2 bg-amber-500/10 border-b border-ivory/10 flex flex-wrap items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-400">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            Debe {fmtARS(order.clientCredit.balance)} en Cta. Cte.
                          </span>
                          {order.clientId && (
                            <button
                              type="button"
                              onClick={() => {
                                setPayingClientId((prev) => (prev === order.clientId ? null : order.clientId));
                                setPartialPayAmount(String(Math.round(order.clientCredit!.balance)));
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-bold text-ivory"
                            >
                              <DollarSign className="w-3.5 h-3.5 text-emerald-500" /> Cobrar / Pago parcial
                            </button>
                          )}
                        </div>
                      )}

                      {order.clientId && payingClientId === order.clientId && order.clientCredit && (
                        <div className="mx-4 mt-3 p-3 rounded-xl bg-navy/50 border border-ivory/15 space-y-2">
                          <p className="text-xs font-bold text-ivory">
                            Registrar entrega parcial o total · Saldo actual: {fmtARS(order.clientCredit.balance)}
                          </p>
                          {order.clientCredit.recentMovements.filter((m) => m.type === 'CHARGE').length > 0 && (
                            <div className="text-[11px] text-ivory/60 space-y-0.5 max-h-20 overflow-y-auto">
                              {order.clientCredit.recentMovements.filter((m) => m.type === 'CHARGE').slice(0, 5).map((m) => (
                                <div key={m.id} className="flex justify-between gap-2">
                                  <span className="truncate">{m.description || 'Ticket impago'} ({new Date(m.createdAt).toLocaleDateString('es-AR')})</span>
                                  <span className="tabular-nums font-semibold text-amber-400 shrink-0">{fmtARS(m.amount)}</span>
                                </div>
                              ))}
                            </div>
                          )}
                          <div className="flex flex-wrap items-center gap-1.5">
                            <DecimalInput
                              inputMode="decimal"
                              min="1"
                              value={partialPayAmount}
                              onChange={(e) => setPartialPayAmount(e.target.value)}
                              placeholder="Monto entregado"
                              className="w-32 bg-navy border border-ivory/20 rounded-lg px-2.5 py-1.5 text-xs text-ivory outline-none"
                            />
                            {(['CASH', 'TRANSFER', 'CARD'] as const).map((pm) => (
                              <button
                                key={pm}
                                type="button"
                                onClick={() => setPartialPayMethod(pm)}
                                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border ${
                                  partialPayMethod === pm ? 'bg-gold text-navy border-gold' : 'bg-navy border-ivory/15 text-ivory/75'
                                }`}
                              >
                                {pm === 'CASH' ? 'Efectivo' : pm === 'TRANSFER' ? 'Transf.' : 'Tarjeta'}
                              </button>
                            ))}
                            <button
                              type="button"
                              disabled={savingPartialPay}
                              onClick={() => handleRegisterRoutePayment(order.clientId!, order.customerName || 'Cliente')}
                              className="px-3 py-1.5 rounded-lg bg-gold hover:bg-gold-light text-navy text-xs font-extrabold disabled:opacity-50"
                            >
                              {savingPartialPay ? '...' : 'Registrar pago'}
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Ítems del pedido */}
                      <div className="p-3.5 sm:px-4 space-y-2">
                        {order.items.map((it) => {
                          const needsWeigh = it.isWeighable && !(it.actualWeight != null && it.actualWeight > 0);
                          const itemDone = !needsWeigh && Boolean(checkedKeys[`${order.id}:${it.index}`]);
                          return (
                            <button
                              key={it.index}
                              type="button"
                              disabled={needsWeigh}
                              onClick={() => toggleItemChecked(order, it)}
                              title={needsWeigh ? 'Primero cargá el peso real en Hoja de Pesables' : undefined}
                              className={`w-full text-left flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl border transition-colors ${
                                needsWeigh
                                  ? 'bg-navy/25 border-ivory/10 text-ivory/55 cursor-not-allowed opacity-75'
                                  : itemDone
                                    ? 'bg-emerald-500/10 border-emerald-500/30 text-ivory/55 line-through'
                                    : 'bg-navy/35 border-ivory/15 hover:border-ivory/30 text-ivory'
                              }`}
                            >
                              <span className="inline-flex items-center gap-2.5 min-w-0">
                                {itemDone ? (
                                  <CheckSquare className="w-4 h-4 text-emerald-500 shrink-0" />
                                ) : (
                                  <Square className="w-4 h-4 text-ivory/40 shrink-0" />
                                )}
                                <span className="flex flex-wrap items-center gap-1.5 min-w-0 text-xs sm:text-sm">
                                  <span className="font-semibold break-words">
                                    {it.quantity} {it.sellByPieceVariableWeight ? 'pz' : it.unit} · {it.name}
                                  </span>
                                  {it.isWeighable && (
                                    it.actualWeight != null ? (
                                      <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-bold text-emerald-500 shrink-0 tabular-nums">
                                        Pesado: {it.actualWeight} {it.unit}
                                      </span>
                                    ) : (
                                      <span className="px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/30 text-[10px] font-bold text-amber-500 shrink-0">
                                        Sin pesar
                                      </span>
                                    )
                                  )}
                                  {!it.isWeighable && (
                                    it.prepared ? (
                                      <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-bold text-emerald-500 shrink-0">
                                        Preparado
                                      </span>
                                    ) : (
                                      <span className="px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/30 text-[10px] font-bold text-amber-500 shrink-0">
                                        Sin preparar
                                      </span>
                                    )
                                  )}
                                  {isAdmin && it.isWeighable && it.weighedByName && (
                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-sky-500/15 border border-sky-500/30 text-[10px] font-semibold text-sky-400 shrink-0">
                                      <UserCheck className="w-3 h-3 shrink-0" />
                                      {it.weighedByName}{it.weighedAt ? ` · ${fmtShortTime(it.weighedAt)}` : ''}
                                    </span>
                                  )}
                                  {isAdmin && !it.isWeighable && it.prepared && it.preparedByName && (
                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-sky-500/15 border border-sky-500/30 text-[10px] font-semibold text-sky-400 shrink-0">
                                      <UserCheck className="w-3 h-3 shrink-0" />
                                      {it.preparedByName}{it.preparedAt ? ` · ${fmtShortTime(it.preparedAt)}` : ''}
                                    </span>
                                  )}
                                </span>
                              </span>
                              <span className="text-xs sm:text-sm tabular-nums font-extrabold text-ivory shrink-0">
                                {fmtARS(it.subtotal)}
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      {/* Pie discreto: Historial trazable + Etiqueta individual */}
                      <div className="px-4 py-2.5 bg-navy/25 border-t border-ivory/10 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          {order.auditHistory.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setExpandedHistoryId((prev) => (prev === order.id ? null : order.id))}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-ivory/60 hover:text-ivory"
                            >
                              <History className="w-3.5 h-3.5" />
                              Historial trazable ({order.auditHistory.length})
                            </button>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handlePrintSingleBoxLabel(order)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/80 hover:text-ivory"
                          title="Imprimir etiqueta de bandeja/caja"
                        >
                          <Tag className="w-3.5 h-3.5 shrink-0" /> Etiqueta
                        </button>
                      </div>

                      {order.auditHistory.length > 0 && expandedHistoryId === order.id && (
                        <div className="px-4 pb-3 pt-1 space-y-1 bg-navy/25 border-t border-ivory/10">
                          {order.auditHistory.map((h, i) => (
                            <p key={i} className="text-[11px] text-ivory/65">
                              <span className="text-ivory/45">{new Date(h.at).toLocaleString('es-AR')}</span> · <strong>{h.actor}</strong>: {h.detail}
                            </p>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
