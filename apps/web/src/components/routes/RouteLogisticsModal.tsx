'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  X, Scale, Package, Printer, CheckCircle2, ClipboardList, Tag,
  Loader2, History, AlertTriangle, Save, CheckSquare, Square, Lock, UserCheck,
  Upload, FileText, Trash2, Archive, XCircle, DollarSign, ChevronDown,
} from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { useRealtime } from '@/context/RealtimeContext';
import { DecimalInput } from '@/components/ui/DecimalInput';
import { MarqueeText } from '@/components/ui/MarqueeText';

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
  avgPurchasePieceWeight?: number | null;
  stockWeightKg?: number | null;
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

interface DriverCollectionReport {
  mode: 'FULL' | 'PARTIAL' | 'CREDIT_ACCOUNT' | 'UNCOLLECTED';
  method?: 'CASH' | 'TRANSFER' | 'CARD' | 'OTHER' | null;
  amount?: number | null;
  notes?: string | null;
  reportedById?: string;
  reportedByName?: string;
  reportedAt?: string;
}

interface DepositBatchSummary {
  id: string;
  batchNumber: number;
  routeId: string;
  routeName: string;
  assignedUserId?: string | null;
  assignedName?: string | null;
  depositUserNames?: Array<{ id: string; name: string }>;
  status: 'OPEN' | 'DISPATCHED' | 'CLOSED' | 'CANCELLED';
  orderCount: number;
  cancelledCount?: number;
  orderSummaries?: Array<{
    id: string;
    orderNumber: number;
    customerName: string;
    status: string;
  }>;
  reportedCount: number;
  deliveredCount: number;
  paidCount: number;
  createdAt: string;
  createdByName?: string | null;
  confirmedAt?: string | null;
  confirmedByName?: string | null;
  closedAt?: string | null;
  closedByName?: string | null;
  hasCompletedSheet: boolean;
  completedSheetName?: string | null;
  completedSheetMime?: string | null;
  completedSheetUploadedBy?: string | null;
  completedSheetUploadedAt?: string | null;
  myRoles: { isAdmin: boolean; isDriver: boolean; isDeposit: boolean };
}

interface UnassignedRouteGroup {
  routeId: string;
  routeName: string;
  pendingCount: number;
  orderNumbers: number[];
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
  cancelledAt?: string | null;
  cancelledByName?: string | null;
  cancelReason?: string | null;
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
  depositBatchId?: string | null;
  driverCollectionReport?: DriverCollectionReport | null;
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
  batch?: {
    id: string;
    batchNumber: number;
    status: 'OPEN' | 'DISPATCHED' | 'CLOSED' | 'CANCELLED';
    createdAt: string;
    createdByName?: string | null;
    confirmedAt?: string | null;
    confirmedByName?: string | null;
    closedAt?: string | null;
    closedByName?: string | null;
    hasCompletedSheet: boolean;
    completedSheetName?: string | null;
    completedSheetMime?: string | null;
    completedSheetUploadedBy?: string | null;
    completedSheetUploadedAt?: string | null;
  } | null;
  myRoles?: { isAdmin: boolean; isDriver: boolean; isDeposit: boolean };
  orders: LoadSheetOrder[];
  cancelledOrders?: LoadSheetOrder[];
  weighableSummary: SummaryRow[];
  nonWeighableSummary?: SummaryRow[];
  fullSummary: SummaryRow[];
}

interface Props {
  routeId?: string;
  routeName?: string;
  initialBatchId?: string;
  availableRoutes?: Array<{ id: string; name: string }>;
  onChangeRoute?: (next: { id: string; name: string }) => void;
  initialDateFrom?: string;
  initialDateTo?: string;
  storeName: string;
  isAdmin: boolean;
  initialTab?: 'weigh' | 'full' | 'route';
  embedded?: boolean;
  onClose?: () => void;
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
  routeId: initialRouteId,
  routeName: initialRouteName,
  initialBatchId,
  availableRoutes: _availableRoutes,
  onChangeRoute: _onChangeRoute,
  initialDateFrom: _initialDateFrom,
  initialDateTo: _initialDateTo,
  storeName,
  isAdmin,
  initialTab = 'weigh',
  embedded = false,
  onClose,
  onUpdated,
}: Props) {
  const [batches, setBatches] = useState<DepositBatchSummary[]>([]);
  const [unassignedByRoute, setUnassignedByRoute] = useState<UnassignedRouteGroup[]>([]);
  const [selectedBatchId, setSelectedBatchId] = useState<string>('');
  const [loadingBatches, setLoadingBatches] = useState(true);
  const [generatingRouteId, setGeneratingRouteId] = useState<string | null>(null);
  const [closingBatch, setClosingBatch] = useState(false);
  const [cancellingBatch, setCancellingBatch] = useState(false);
  const [openReportOrderId, setOpenReportOrderId] = useState<string | null>(null);
  const [ordersPopoverOpen, setOrdersPopoverOpen] = useState(false);
  const ordersPopoverRef = useRef<HTMLDivElement | null>(null);
  const [uploadingSheet, setUploadingSheet] = useState(false);
  const [viewingSheet, setViewingSheet] = useState<{ url: string; name: string; mime: string; uploadedBy?: string | null; uploadedAt?: string | null } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [driverDrafts, setDriverDrafts] = useState<Record<string, {
    mode: 'FULL' | 'PARTIAL' | 'CREDIT_ACCOUNT' | 'UNCOLLECTED';
    method: 'CASH' | 'TRANSFER' | 'CARD';
    amount: string;
    notes: string;
  }>>({});
  const [savingDriverOrderId, setSavingDriverOrderId] = useState<string | null>(null);

  const [tab, setTab] = useState<'weigh' | 'full' | 'verify' | 'route' | 'history'>(initialTab);
  const [data, setData] = useState<LoadSheetPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [weightDrafts, setWeightDrafts] = useState<Record<string, Record<number, string>>>({});
  const [weightParts, setWeightParts] = useState<Record<string, number[]>>({});
  const [savingOrderId, setSavingOrderId] = useState<string | null>(null);
  const [savingPrepKey, setSavingPrepKey] = useState<string | null>(null);
  const [confirmingVerification, setConfirmingVerification] = useState(false);
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);
  const [expandedOrderSheetId, setExpandedOrderSheetId] = useState<string | null>(null);
  const [historySubTab, setHistorySubTab] = useState<'weigh' | 'full' | 'route'>('weigh');

  const activeBatches = useMemo(
    () => batches.filter((b) => b.status === 'OPEN' || b.status === 'DISPATCHED'),
    [batches],
  );
  const closedBatches = useMemo(
    () => batches.filter((b) => b.status === 'CLOSED' || b.status === 'CANCELLED'),
    [batches],
  );
  const selectedBatch = useMemo(
    () => batches.find((b) => b.id === selectedBatchId) ?? activeBatches[0] ?? closedBatches[0] ?? null,
    [batches, activeBatches, closedBatches, selectedBatchId],
  );
  const routeId = selectedBatch?.routeId ?? initialRouteId ?? '';
  const routeName = selectedBatch?.routeName ?? initialRouteName ?? 'Depósito';

  const loadBatches = useCallback(async (preferredBatchId?: string, silent = false) => {
    if (!silent) setLoadingBatches(true);
    try {
      const { data: res } = await api.get<{ batches: DepositBatchSummary[]; unassignedByRoute: UnassignedRouteGroup[] }>(
        '/routes/deposit-batches',
        { headers: { 'x-no-cache': '1' } },
      );
      const list = Array.isArray(res.batches) ? res.batches : [];
      const unassigned = Array.isArray(res.unassignedByRoute) ? res.unassignedByRoute : [];
      setBatches(list);
      setUnassignedByRoute(unassigned);
      const activeList = list.filter((b) => b.status === 'OPEN' || b.status === 'DISPATCHED');
      setSelectedBatchId((prev) => {
        if (preferredBatchId && list.some((b) => b.id === preferredBatchId)) return preferredBatchId;
        if (prev && list.some((b) => b.id === prev)) return prev;
        if (initialBatchId && list.some((b) => b.id === initialBatchId)) return initialBatchId;
        if (initialRouteId) {
          const match = activeList.find((b) => b.routeId === initialRouteId);
          if (match) return match.id;
        }
        return activeList[0]?.id ?? list[0]?.id ?? '';
      });
    } catch {
      if (!silent) toast.error('No se pudieron cargar las hojas de depósito');
    } finally {
      if (!silent) setLoadingBatches(false);
    }
  }, [initialRouteId, initialBatchId]);

  useEffect(() => {
    void loadBatches(initialBatchId);
  }, [loadBatches, initialBatchId]);

  // Cerrar popover de pedidos incluidos al hacer click afuera
  useEffect(() => {
    if (!ordersPopoverOpen) return;
    const onDown = (e: MouseEvent) => {
      if (ordersPopoverRef.current && !ordersPopoverRef.current.contains(e.target as Node)) {
        setOrdersPopoverOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [ordersPopoverOpen]);

  // Ajustar pestaña visible automáticamente según rol del usuario y estado de la hoja seleccionada
  useEffect(() => {
    if (!selectedBatch) return;
    if (selectedBatch.status === 'CANCELLED' && isAdmin) {
      setTab('history');
      return;
    }
    if (isAdmin) return;
    if (selectedBatch.status === 'DISPATCHED') {
      setTab('route');
    } else if (selectedBatch.status === 'OPEN' && tab !== 'weigh' && tab !== 'full') {
      setTab('weigh');
    }
  }, [selectedBatch, isAdmin, tab]);

  // Checkboxes interactivos por ítem/pedido en Verificación / Hoja de Ruta
  const checklistStorageKey = useMemo(
    () => `sm_route_checklist_${selectedBatch?.id || routeId}_${new Date().toLocaleDateString('en-CA')}`,
    [selectedBatch?.id, routeId],
  );
  const [checkedKeys, setCheckedKeys] = useState<Record<string, boolean>>({});
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const raw = localStorage.getItem(checklistStorageKey);
      setCheckedKeys(raw ? (JSON.parse(raw) as Record<string, boolean>) : {});
    } catch {
      setCheckedKeys({});
    }
  }, [checklistStorageKey]);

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

  const handleAddWeightPart = (order: LoadSheetOrder, it: LoadSheetItem) => {
    const rowKey = `${order.id}:${it.index}`;
    const raw = (weightDrafts[order.id]?.[it.index] ?? '').replace(',', '.').trim();
    const num = parseFloat(raw);
    if (!Number.isFinite(num) || num <= 0) {
      toast.warning('Ingresá el peso de la pieza antes de tocar + Sumar');
      return;
    }
    const clean = Math.round(num * 1000) / 1000;
    setWeightParts((prev) => ({ ...prev, [rowKey]: [...(prev[rowKey] ?? []), clean] }));
    setWeightDrafts((prev) => ({
      ...prev,
      [order.id]: { ...(prev[order.id] ?? {}), [it.index]: '' },
    }));
  };

  const handleRemoveWeightPart = (rowKey: string, idxToRemove: number) => {
    setWeightParts((prev) => ({
      ...prev,
      [rowKey]: (prev[rowKey] ?? []).filter((_, i) => i !== idxToRemove),
    }));
  };

  const handleSaveSingleWeight = async (order: LoadSheetOrder, it: LoadSheetItem) => {
    const key = `${order.id}:${it.index}`;
    const parts = weightParts[key] ?? [];
    const raw = (weightDrafts[order.id]?.[it.index] ?? '').replace(',', '.').trim();
    const parsedInput = parseFloat(raw);
    const inputVal = Number.isFinite(parsedInput) && parsedInput > 0 ? parsedInput : 0;
    const totalParts = parts.reduce((acc, v) => acc + v, 0);
    const num = Math.round((totalParts + inputVal) * 1000) / 1000;
    if (!Number.isFinite(num) || num <= 0) {
      toast.warning('Ingresá un peso real mayor a 0');
      return;
    }
    setSavingOrderId(key);
    try {
      await api.patch(`/routes/${routeId}/orders/${order.id}/weigh`, {
        items: [{ index: it.index, actualWeight: num }],
      });
      setWeightParts((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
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

  const handleGenerateBatch = async (targetRouteId: string, targetRouteName: string) => {
    if (!isAdmin) return;
    setGeneratingRouteId(targetRouteId);
    try {
      const { data: created } = await api.post<{ id: string; batchNumber: number; orderCount: number }>(
        `/routes/${targetRouteId}/deposit-batches`,
        {},
      );
      toast.success(`Hoja #${created.batchNumber} generada para ${targetRouteName} (${created.orderCount} pedidos)`);
      await loadBatches(created.id);
      setTab('weigh');
      onUpdated?.();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo generar la hoja de depósito');
    } finally {
      setGeneratingRouteId(null);
    }
  };

  const handleCloseBatch = async () => {
    if (!isAdmin || !selectedBatch) return;
    setClosingBatch(true);
    try {
      await api.post(`/routes/deposit-batches/${selectedBatch.id}/close`, {});
      toast.success(`Hoja #${selectedBatch.batchNumber} cerrada y archivada en Historial`);
      await loadBatches();
      onUpdated?.();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo cerrar la hoja');
    } finally {
      setClosingBatch(false);
    }
  };

  const handleCancelBatch = async () => {
    if (!isAdmin || !selectedBatch || selectedBatch.status === 'CANCELLED') return;
    const ok1 = await confirmDialog({
      title: `Cancelar Hoja #${selectedBatch.batchNumber}`,
      message: `¿Querés cancelar la Hoja #${selectedBatch.batchNumber} (${selectedBatch.routeName})? Se marcarán como cancelados los ${selectedBatch.orderCount} pedido(s) incluidos, se repondrá el stock y quedará registrada en Historial.`,
      confirmLabel: 'Continuar',
    });
    if (!ok1) return;
    const ok2 = await confirmDialog({
      title: 'Confirmación final',
      message: `Última confirmación: la Hoja #${selectedBatch.batchNumber} pasará a estado Cancelada (sin repetir nunca los números de pedido) y desaparecerá de las hojas activas de los empleados. ¿Confirmás?`,
      confirmLabel: 'Sí, cancelar hoja',
    });
    if (!ok2) return;
    setCancellingBatch(true);
    try {
      await api.delete(`/routes/deposit-batches/${selectedBatch.id}/cancel`);
      toast.success(`Hoja #${selectedBatch.batchNumber} marcada como cancelada y archivada en Historial`);
      await loadBatches(selectedBatch.id, true);
      setTab('history');
      onUpdated?.();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo cancelar la hoja');
    } finally {
      setCancellingBatch(false);
    }
  };

  const handleUploadCompletedSheet = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedBatch) return;
    if (file.size > 6 * 1024 * 1024) {
      toast.error('El archivo supera el máximo de 6 MB');
      return;
    }
    setUploadingSheet(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ''));
        reader.onerror = () => reject(new Error('No se pudo leer el archivo'));
        reader.readAsDataURL(file);
      });
      await api.post(`/routes/deposit-batches/${selectedBatch.id}/completed-sheet`, {
        dataUrl,
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
      });
      toast.success(`Hoja completada "${file.name}" adjuntada a Hoja #${selectedBatch.batchNumber}`);
      await Promise.all([loadBatches(selectedBatch.id), load()]);
      onUpdated?.();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo subir la hoja completada');
    } finally {
      setUploadingSheet(false);
    }
  };

  const handleViewCompletedSheet = async (batchIdToOpen: string) => {
    try {
      const { data: res } = await api.get<{ url: string; name: string; mime: string; uploadedBy?: string; uploadedAt?: string }>(
        `/routes/deposit-batches/${batchIdToOpen}/completed-sheet`,
        { headers: { 'x-no-cache': '1' } },
      );
      setViewingSheet(res);
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo abrir la hoja adjunta');
    }
  };

  const handleDeleteCompletedSheet = async (batchIdToDelete: string) => {
    try {
      await api.delete(`/routes/deposit-batches/${batchIdToDelete}/completed-sheet`);
      toast.success('Hoja adjunta eliminada');
      await Promise.all([loadBatches(selectedBatch?.id), load()]);
      onUpdated?.();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo eliminar la hoja adjunta');
    }
  };

  const handleSaveDriverReport = async (order: LoadSheetOrder) => {
    if (!selectedBatch) return;
    const draft = driverDrafts[order.id] ?? {
      mode: order.driverCollectionReport?.mode ?? 'FULL',
      method: (order.driverCollectionReport?.method as 'CASH' | 'TRANSFER' | 'CARD') ?? 'CASH',
      amount: order.driverCollectionReport?.amount ? String(order.driverCollectionReport.amount) : '',
      notes: order.driverCollectionReport?.notes ?? '',
    };
    const parsedAmount = parseFloat(draft.amount.replace(',', '.'));
    if (draft.mode === 'PARTIAL' && (!(parsedAmount > 0) || parsedAmount >= order.total)) {
      toast.warning(`Ingresá un monto parcial mayor a $0 y menor a ${fmtARS(order.total)}`);
      return;
    }
    setSavingDriverOrderId(order.id);
    try {
      await api.patch(`/routes/deposit-batches/${selectedBatch.id}/orders/${order.id}/driver-report`, {
        mode: draft.mode,
        method: draft.mode === 'FULL' || draft.mode === 'PARTIAL' ? draft.method : null,
        amount: draft.mode === 'PARTIAL' ? parsedAmount : null,
        notes: draft.notes.trim() || null,
      });
      toast.success(`Informe de cobranza guardado para Pedido #${String(order.orderNumber).padStart(3, '0')}`);
      await load();
      onUpdated?.();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo guardar el informe de cobranza');
    } finally {
      setSavingDriverOrderId(null);
    }
  };

  const handleConfirmVerification = async () => {
    if (!isAdmin || !routeId) return;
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
      toast.success('Verificación confirmada · Hoja de Ruta habilitada para el repartidor');
      await Promise.all([loadBatches(selectedBatch?.id), load()]);
      onUpdated?.();
      setTab('route');
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo confirmar la verificación');
    } finally {
      setConfirmingVerification(false);
    }
  };

  const buildLoadSheetUrl = useCallback(() => {
    if (!routeId) return '';
    return selectedBatch?.id
      ? `/routes/${routeId}/load-sheet?batchId=${encodeURIComponent(selectedBatch.id)}`
      : `/routes/${routeId}/load-sheet`;
  }, [routeId, selectedBatch?.id]);

  const load = useCallback(async (silent = false) => {
    const url = buildLoadSheetUrl();
    if (!url || !selectedBatch?.id) {
      setData(null);
      setLoading(false);
      return;
    }
    if (!silent) setLoading(true);
    try {
      const { data: res } = await api.get<LoadSheetPayload>(url, { headers: { 'x-no-cache': '1' } });
      setData(res);
      const nextDrafts: Record<string, Record<number, string>> = {};
      const nextDriver: Record<string, { mode: 'FULL' | 'PARTIAL' | 'CREDIT_ACCOUNT' | 'UNCOLLECTED'; method: 'CASH' | 'TRANSFER' | 'CARD'; amount: string; notes: string }> = {};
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
        nextDriver[o.id] = {
          mode: o.driverCollectionReport?.mode ?? 'FULL',
          method: (o.driverCollectionReport?.method === 'TRANSFER' || o.driverCollectionReport?.method === 'CARD' ? o.driverCollectionReport.method : 'CASH'),
          amount: o.driverCollectionReport?.amount ? String(o.driverCollectionReport.amount) : '',
          notes: o.driverCollectionReport?.notes ?? '',
        };
      }
      setWeightDrafts(nextDrafts);
      setDriverDrafts(nextDriver);
    } catch {
      if (!silent) toast.error('No se pudieron cargar las hojas de depósito');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [buildLoadSheetUrl, selectedBatch?.id]);

  useEffect(() => {
    void load();
  }, [load]);

  useRealtime(['kds:updated', 'menu:updated'], () => {
    void loadBatches(selectedBatch?.id, true);
    void load(true);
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
    const batchTag = selectedBatch ? `Hoja #${selectedBatch.batchNumber} — ` : '';
    const title = onlyWeighable
      ? `Hoja de Pesables — ${batchTag}${routeName}`
      : `Hoja de No Pesables — ${batchTag}${routeName}`;
    const printedAt = new Date().toLocaleString('es-AR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });

    // Discriminar siempre por (pedido, producto) sin sumar cantidades entre pedidos distintos,
    // agrupado visualmente por sector y ordenado por número de pedido ascendente.
    const sortedOrders = [...data.orders].sort((a, b) => a.orderNumber - b.orderNumber);
    const bySector = new Map<string, Array<{ order: LoadSheetOrder; it: LoadSheetItem }>>();
    for (const order of sortedOrders) {
      for (const it of order.items) {
        if (onlyWeighable ? !it.isWeighable : it.isWeighable) continue;
        const loc = it.storageLocation || 'General';
        const list = bySector.get(loc) ?? [];
        list.push({ order, it });
        bySector.set(loc, list);
      }
    }
    const sectorEntries = Array.from(bySector.entries()).sort(([a], [b]) => a.localeCompare(b, 'es'));

    const sections = sectorEntries.map(([loc, entries]) => {
      if (onlyWeighable) {
        const trs = entries
          .map(({ order, it }) => {
            const clientLabel = (order.customerName || '').trim() || 'Sin cliente';
            const reqQty = it.sellByPieceVariableWeight ? `${it.pieceCount ?? it.quantity} pz` : `${it.quantity} ${it.unit}`;
            return `<tr>
              <td style="white-space:nowrap"><strong>Pedido N° ${String(order.orderNumber).padStart(3, '0')}</strong><br/><small style="color:#444">${esc(clientLabel)}</small></td>
              <td><strong>${esc(it.name)}</strong>${it.sellByPieceVariableWeight ? ' <small>(por pieza)</small>' : ''}</td>
              <td class="num"><strong>${esc(reqQty)}</strong></td>
              <td class="num">${it.actualWeight != null && it.actualWeight > 0 ? `<strong>${it.actualWeight.toFixed(3)} ${esc(it.unit)}</strong>` : '<span style="color:#888">_________</span>'}</td>
            </tr>`;
          })
          .join('');
        return `<h2>Sector: ${esc(loc)}</h2><table><thead><tr><th>Pedido / Cliente</th><th>Producto</th><th class="num">Solicitado</th><th class="num">Peso Real (kg)</th></tr></thead><tbody>${trs}</tbody></table>`;
      }
      const trs = entries
        .map(({ order, it }) => {
          const clientLabel = (order.customerName || '').trim() || 'Sin cliente';
          return `<tr>
            <td style="text-align:center;width:28px;font-size:14px">${it.prepared ? '☑' : '☐'}</td>
            <td style="white-space:nowrap"><strong>Pedido N° ${String(order.orderNumber).padStart(3, '0')}</strong><br/><small style="color:#444">${esc(clientLabel)}</small></td>
            <td><strong>${esc(it.name)}</strong></td>
            <td class="num"><strong>${it.quantity} ${esc(it.unit)}</strong></td>
          </tr>`;
        })
        .join('');
      return `<h2>Sector: ${esc(loc)}</h2><table><thead><tr><th style="width:28px;text-align:center">OK</th><th>Pedido / Cliente</th><th>Producto</th><th class="num">Cantidad</th></tr></thead><tbody>${trs}</tbody></table>`;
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
        <div style="margin-top:8px;padding:7px 8px;border:1px solid #999;border-radius:4px;font-size:11px;background:#fafafa;">
          <strong>Cobranza (completar en entrega):</strong>
          &nbsp; ☐ Efectivo &nbsp; ☐ Transferencia &nbsp; ☐ Parcial: $__________ &nbsp; ☐ Cta. Cte. &nbsp; ☐ Sin cobrar
          <div style="margin-top:5px;">Obs. / Firma receptor: ___________________________________________________________</div>
        </div>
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
    const batchTag = selectedBatch ? `Hoja #${selectedBatch.batchNumber} — ` : '';
    printHtml(
      `Hoja de Ruta — ${batchTag}${routeName}`,
      `<h1>Hoja de Ruta — ${esc(batchTag + routeName)}</h1><div class="meta">${esc(storeName)} · Impreso: <strong>${esc(printedAt)}</strong> · Pedidos: ${data.orders.length} · Repartidor: ${esc(data.route.assignedName || 'Sin asignar')} · Total Ruta: <strong>${fmtARS(grandTotal)}</strong></div>${blocks || '<p>No hay pedidos cargados en esta hoja.</p>'}`,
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

  const visibleTabs = useMemo(() => {
    const allTabs = [
      { id: 'weigh' as const,   label: 'Pesables',  fullLabel: 'Pesables',     icon: Scale },
      { id: 'full' as const,    label: 'No Pes.',   fullLabel: 'No Pesables',  icon: Package },
      { id: 'verify' as const,  label: 'Verif.',    fullLabel: 'Verificación', icon: CheckSquare },
      { id: 'route' as const,   label: 'Ruta',      fullLabel: 'Hoja de Ruta', icon: ClipboardList },
      { id: 'history' as const, label: 'Hist.',     fullLabel: 'Historial',    icon: History },
    ];
    if (isAdmin) return allTabs;
    if (selectedBatch?.status === 'DISPATCHED') {
      return allTabs.filter((t) => t.id === 'route');
    }
    return allTabs.filter((t) => t.id === 'weigh' || t.id === 'full');
  }, [isAdmin, selectedBatch?.status]);

  const batchSelectorOptions = useMemo(() => {
    const list = isAdmin ? [...activeBatches, ...closedBatches] : activeBatches;
    return list.map((b) => ({
      value: b.id,
      label: `Hoja #${b.batchNumber} · ${b.routeName} (${
        b.status === 'OPEN'
          ? 'En depósito'
          : b.status === 'DISPATCHED'
            ? 'En reparto'
            : b.status === 'CANCELLED'
              ? 'Cancelada'
              : 'Cerrada'
      } · ${b.orderCount})`,
    }));
  }, [isAdmin, activeBatches, closedBatches]);

  const content = (
    <>
    <div
      className={
        embedded
          ? 'w-full max-w-4xl mx-auto bg-navy-light border border-ivory/15 rounded-2xl shadow-lg flex flex-col overflow-hidden min-h-[70dvh]'
          : 'w-full max-w-4xl h-[90dvh] sm:h-[680px] max-h-[92dvh] bg-navy-light border border-gold/25 rounded-2xl shadow-2xl flex flex-col overflow-hidden'
      }
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,.pdf"
        className="hidden"
        onChange={handleUploadCompletedSheet}
      />

      {/* Header con selector de Hoja #N activa */}
      <div className="px-4 sm:px-5 py-3 border-b border-gold/15 flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            {selectedBatch ? (
              <div
                ref={ordersPopoverRef}
                className="relative shrink-0"
                onMouseEnter={() => setOrdersPopoverOpen(true)}
                onMouseLeave={() => setOrdersPopoverOpen(false)}
              >
                <button
                  type="button"
                  onClick={() => setOrdersPopoverOpen((v) => !v)}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase transition-colors ${
                    selectedBatch.status === 'CANCELLED'
                      ? 'bg-red-500/15 border-red-500/35 text-red-400'
                      : 'bg-gold/15 hover:bg-gold/25 border-gold/30 text-gold'
                  }`}
                  title="Ver pedidos incluidos en esta hoja"
                >
                  <span>Hoja #{selectedBatch.batchNumber}</span>
                  <ChevronDown className={`w-3 h-3 transition-transform ${ordersPopoverOpen ? 'rotate-180' : ''}`} />
                </button>
                {ordersPopoverOpen && (
                  <div className="absolute left-0 top-full pt-1.5 z-50 w-64 sm:w-72">
                    <div className="rounded-xl bg-navy-light border border-ivory/20 shadow-xl p-2.5 space-y-1.5">
                      <p className="text-[10px] font-extrabold uppercase tracking-wider text-ivory/55 px-1">
                        Pedidos en Hoja #{selectedBatch.batchNumber} ({selectedBatch.orderSummaries?.length ?? selectedBatch.orderCount})
                      </p>
                      {(selectedBatch.orderSummaries ?? []).length === 0 ? (
                        <p className="text-[11px] text-ivory/50 px-1 py-1">Sin pedidos vinculados.</p>
                      ) : (
                        <div className="max-h-56 overflow-y-auto divide-y divide-ivory/10">
                          {(selectedBatch.orderSummaries ?? []).map((os) => {
                            const isCancelled = os.status === 'CANCELLED';
                            return (
                              <div
                                key={os.id}
                                className="flex items-center justify-between gap-2 px-1 py-1.5 text-[11px]"
                              >
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span className={`font-extrabold tabular-nums shrink-0 ${isCancelled ? 'text-red-400 line-through' : 'text-gold'}`}>
                                    Pedido N° {String(os.orderNumber).padStart(3, '0')}
                                  </span>
                                  <span className={`truncate font-semibold ${isCancelled ? 'text-ivory/45 line-through' : 'text-ivory'}`}>
                                    {os.customerName}
                                  </span>
                                </div>
                                {isCancelled && (
                                  <span className="px-1.5 py-0.5 rounded bg-red-500/15 border border-red-500/30 text-[9px] font-bold text-red-400 shrink-0">
                                    Cancelado
                                  </span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <span className="px-2 py-0.5 rounded-md bg-gold/15 border border-gold/30 text-[10px] font-bold text-gold uppercase shrink-0">
                Hojas de Depósito
              </span>
            )}
            {batchSelectorOptions.length > 0 ? (
              <div className="w-full sm:w-80 min-w-0">
                <CustomSelect
                  value={selectedBatch?.id ?? ''}
                  onChange={(nextId) => setSelectedBatchId(nextId)}
                  options={batchSelectorOptions}
                  buttonClassName="!py-1.5 !px-2.5 !text-xs !font-bold !rounded-lg !border-ivory/20"
                />
              </div>
            ) : (
              <h2 className="text-sm sm:text-base font-bold text-ivory truncate">{routeName}</h2>
            )}
          </div>
          {selectedBatch && (
            <p className="text-[11px] text-ivory/55">
              Ruta: <strong className="text-ivory/80">{selectedBatch.routeName}</strong>
              {selectedBatch.assignedName ? ` · Repartidor: ${selectedBatch.assignedName}` : ''}
              {selectedBatch.status === 'OPEN'
                ? ' · En preparación'
                : selectedBatch.status === 'DISPATCHED'
                  ? ' · Confirmada (en reparto)'
                  : selectedBatch.status === 'CANCELLED'
                    ? ' · Cancelada (Historial)'
                    : ' · Cerrada (Historial)'}
            </p>
          )}
        </div>
        {!embedded && onClose && (
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-ivory/50 hover:text-ivory hover:bg-white/10 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Bloque centrado Admin: pedidos en cola por ruta/zona listos para generar hoja */}
      {isAdmin && unassignedByRoute.length > 0 && (
        <div className="px-4 sm:px-5 py-3.5 bg-gold/10 border-b border-gold/25">
          <div className="flex flex-wrap items-center justify-center gap-3">
            {unassignedByRoute.map((grp) => (
              <div
                key={grp.routeId}
                className="flex flex-col sm:flex-row items-center gap-2.5 sm:gap-4 px-4 py-2.5 rounded-2xl bg-navy-light border border-gold/30 shadow-sm text-center sm:text-left"
              >
                <div>
                  <p className="text-base sm:text-lg font-extrabold text-ivory leading-tight tabular-nums">
                    {grp.pendingCount} {grp.pendingCount === 1 ? 'pedido en cola' : 'pedidos en cola'}
                  </p>
                  <p className="text-xs font-semibold text-gold">{grp.routeName}</p>
                </div>
                <button
                  type="button"
                  disabled={generatingRouteId === grp.routeId}
                  onClick={() => void handleGenerateBatch(grp.routeId, grp.routeName)}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs sm:text-sm font-extrabold shadow-sm transition-colors disabled:opacity-50 whitespace-nowrap"
                >
                  {generatingRouteId === grp.routeId ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <ClipboardList className="w-4 h-4 shrink-0" />
                  )}
                  <span>Generar hoja</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tabs adaptadas al rol (Admin: 5 · Depósito: 2 · Repartidor: 1) */}
      {visibleTabs.length > 1 && (
        <div
          className={`px-1.5 sm:px-4 border-b border-ivory/10 grid bg-navy/40 ${
            visibleTabs.length === 5 ? 'grid-cols-5' : visibleTabs.length === 2 ? 'grid-cols-2' : 'grid-cols-1'
          }`}
        >
          {visibleTabs.map((t) => {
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
                {isHistoryTab && closedBatches.length > 0 && (
                  <span className="hidden sm:inline px-1.5 py-0.5 rounded text-[10px] font-bold tabular-nums bg-emerald-500/15 text-emerald-400 shrink-0">
                    {closedBatches.length}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
        {loadingBatches || loading ? (
          <div className="py-16 flex items-center justify-center gap-2 text-ivory/50 text-sm">
            <Loader2 className="w-5 h-5 animate-spin text-gold" /> Cargando hojas de depósito...
          </div>
        ) : !selectedBatch || !data || (data.orders.length === 0 && (data.cancelledOrders?.length ?? 0) === 0) ? (
          <div className="py-12 text-center space-y-2 max-w-md mx-auto">
            <Package className="w-8 h-8 text-ivory/25 mx-auto" />
            <p className="text-sm font-semibold text-ivory/75">
              {isAdmin
                ? 'No hay hojas de depósito activas todavía'
                : 'No tenés hojas activas asignadas en este momento'}
            </p>
            <p className="text-xs text-ivory/50">
              {isAdmin
                ? unassignedByRoute.length > 0
                  ? 'Tocá "Generar hoja" arriba para crear la primera hoja numerada con los pedidos en cola.'
                  : 'Cargá pedidos en tus rutas y luego generá una hoja de depósito para habilitarla al equipo.'
                : 'Cuando el administrador genere o confirme una hoja en tus rutas asignadas, va a aparecer acá automáticamente.'}
            </p>
          </div>
        ) : tab === 'weigh' ? (
            <div className="max-w-[780px] mx-auto rounded-xl border border-ivory/20 bg-navy shadow-sm overflow-hidden">
              {/* Encabezado compacto estilo hoja A4 */}
              <div className="px-3 py-2 border-b border-ivory/15 bg-navy-light/60 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[11px] font-extrabold uppercase tracking-wide text-ivory">
                      Hoja de Pesables{selectedBatch ? ` · #${selectedBatch.batchNumber}` : ''}
                    </span>
                    <span className="text-[10px] text-ivory/55">
                      {routeName} · {new Date().toLocaleDateString('es-AR')}
                    </span>
                  </div>
                  <p className="text-[10px] text-ivory/50">
                    Cargá el peso total o sumá pieza por pieza (+ Sumar). Formato A4.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handlePrintLoadSheet(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-[11px] font-semibold text-ivory shrink-0"
                >
                  <Printer className="w-3 h-3 text-gold" /> Imprimir A4
                </button>
              </div>

              {(() => {
                const flatWeighables = [...data.orders]
                  .sort((a, b) => a.orderNumber - b.orderNumber)
                  .flatMap((order) =>
                    order.items
                      .filter((i) => i.isWeighable)
                      .map((it) => ({ order, it })),
                  );
                if (flatWeighables.length === 0) {
                  return (
                    <div className="p-5 text-center text-xs text-ivory/55">
                      Ninguno de los pedidos de esta hoja contiene productos pesables. Pasá a &ldquo;No Pesables&rdquo;.
                    </div>
                  );
                }
                return (
                  <div className="divide-y divide-ivory/10">
                    {/* Cabecera de columnas (desktop/tablet) */}
                    <div className="hidden sm:grid sm:grid-cols-[1fr_84px_260px] gap-2 px-3 py-1.5 bg-white/[0.03] text-[10px] font-bold uppercase tracking-wider text-ivory/50">
                      <span>Pedido / Cliente · Producto</span>
                      <span className="text-right">Solicitado</span>
                      <span className="text-right">Peso real (kg)</span>
                    </div>

                    {flatWeighables.map(({ order, it }) => {
                      const rowKey = `${order.id}:${it.index}`;
                      const clientLabel = (order.customerName || '').trim() || 'Sin cliente';
                      const draftVal = weightDrafts[order.id]?.[it.index] ?? '';
                      const parts = weightParts[rowKey] ?? [];
                      const partsSum = Math.round(parts.reduce((a, b) => a + b, 0) * 1000) / 1000;
                      const parsed = parseFloat(draftVal.replace(',', '.'));
                      const effectiveTotal = Math.round((partsSum + (Number.isFinite(parsed) && parsed > 0 ? parsed : 0)) * 1000) / 1000;
                      const maxMarginKg = it.maxWeightMarginGrams && it.maxWeightMarginGrams > 0 ? it.maxWeightMarginGrams / 1000 : null;
                      const estRef = it.estimatedWeight ?? it.quantity;
                      const exceedsCap = Boolean(maxMarginKg && effectiveTotal > 0 && effectiveTotal > estRef + maxMarginKg);
                      const isLocked = Boolean(order.confirmedAt || order.weighingStatus === 'CONFIRMED');
                      const isWeighed = it.actualWeight != null && it.actualWeight > 0;
                      const isBusy = savingOrderId === rowKey;
                      const requestedPieces = it.pieceCount ?? it.quantity;
                      return (
                        <div
                          key={rowKey}
                          className={`px-3 py-2 space-y-1 transition-colors ${
                            isWeighed ? 'bg-emerald-500/10' : 'hover:bg-white/[0.02]'
                          }`}
                        >
                          <div className="grid grid-cols-1 sm:grid-cols-[1fr_84px_260px] items-center gap-1.5 sm:gap-2">
                            <div className="min-w-0 flex items-start justify-between sm:block gap-2">
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="px-1.5 py-0.5 rounded bg-gold/15 border border-gold/30 text-[10px] font-extrabold text-gold tabular-nums shrink-0">
                                    Pedido N° {String(order.orderNumber).padStart(3, '0')}
                                  </span>
                                  <span className="text-[11px] font-bold text-ivory/80 truncate">
                                    {clientLabel}
                                  </span>
                                </div>
                                <div className="min-w-0">
                                  <span className="text-xs font-semibold text-ivory leading-tight break-words">
                                    {it.name}
                                  </span>
                                  <span className="ml-1.5 text-[10px] text-ivory/45">[{it.storageLocation}]</span>
                                </div>
                              </div>
                              <span className="sm:hidden text-[11px] font-bold text-gold tabular-nums shrink-0 mt-0.5">
                                {it.sellByPieceVariableWeight ? `${requestedPieces} pz` : `${estRef} ${it.unit}`}
                              </span>
                            </div>

                            <div className="hidden sm:block text-right text-[11px] font-bold text-gold tabular-nums">
                              {it.sellByPieceVariableWeight ? `${requestedPieces} pz` : `${estRef} ${it.unit}`}
                            </div>

                            <div className="flex items-center justify-end gap-1">
                              {isWeighed && (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-bold text-emerald-400 shrink-0 tabular-nums">
                                  ✓ {it.actualWeight}
                                </span>
                              )}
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
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' && !isLocked) {
                                    e.preventDefault();
                                    if (it.sellByPieceVariableWeight && requestedPieces > 1 && parts.length > 0) {
                                      handleAddWeightPart(order, it);
                                    } else {
                                      void handleSaveSingleWeight(order, it);
                                    }
                                  }
                                }}
                                placeholder={parts.length > 0 ? `P${parts.length + 1} (${it.unit})` : `${it.unit}`}
                                className="w-20 sm:w-24 bg-navy-light border border-ivory/20 focus:border-gold rounded-md px-2 py-1 text-[11px] font-mono text-ivory text-right outline-none disabled:opacity-60"
                              />
                              {it.sellByPieceVariableWeight && !isLocked && (
                                <button
                                  type="button"
                                  onClick={() => handleAddWeightPart(order, it)}
                                  title="Sumar el peso de esta pieza al acumulado"
                                  className="px-2 py-1 rounded-md bg-white/5 hover:bg-white/10 border border-ivory/15 text-[10px] font-bold text-ivory shrink-0"
                                >
                                  + Sumar
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={isBusy || isLocked}
                                onClick={() => void handleSaveSingleWeight(order, it)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-gold hover:bg-gold-light text-navy text-[10px] font-extrabold disabled:opacity-45 shrink-0"
                              >
                                {isLocked ? (
                                  <Lock className="w-3 h-3" />
                                ) : isBusy ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <Save className="w-3 h-3" />
                                )}
                                <span>{isLocked ? 'OK' : 'Guardar'}</span>
                              </button>
                            </div>
                          </div>

                          {(() => {
                            if (!it.sellByPieceVariableWeight || !it.avgPurchasePieceWeight || it.avgPurchasePieceWeight <= 0) return null;
                            const partsTotal = parts.reduce((a, b) => a + b, 0);
                            const inputNum = parseFloat(draftVal.replace(',', '.'));
                            const candidateWeight =
                              partsTotal + (Number.isFinite(inputNum) && inputNum > 0 ? inputNum : 0) ||
                              (it.actualWeight ?? 0);
                            if (!(candidateWeight > 0)) return null;
                            const expectedKg = it.avgPurchasePieceWeight * requestedPieces;
                            const dev = Math.abs(candidateWeight - expectedKg) / expectedKg;
                            if (dev <= 0.3) return null;
                            return (
                              <div className="mt-1 px-2 py-1 rounded-md bg-amber-500/10 border border-amber-500/30 text-[10px] font-semibold text-amber-400 flex items-center gap-1.5">
                                <AlertTriangle className="w-3 h-3 shrink-0" />
                                <span>
                                  Verificá el peso: promedio comprado ~{it.avgPurchasePieceWeight.toFixed(2)} kg/pz
                                  {' '}(esperado ~{expectedKg.toFixed(2)} kg para {requestedPieces} pz).
                                </span>
                              </div>
                            );
                          })()}

                          {parts.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1 pl-0.5">
                              {parts.map((w, pIdx) => (
                                <span
                                  key={pIdx}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-gold/15 border border-gold/30 text-[10px] font-bold text-gold tabular-nums"
                                >
                                  <span>P{pIdx + 1}: {w}</span>
                                  {!isLocked && (
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveWeightPart(rowKey, pIdx)}
                                      className="text-gold/75 hover:text-red-400"
                                      title="Quitar esta pesada"
                                    >
                                      <X className="w-2.5 h-2.5" />
                                    </button>
                                  )}
                                </span>
                              ))}
                              <span className="text-[10px] font-extrabold text-ivory tabular-nums ml-1">
                                = {effectiveTotal} {it.unit}
                              </span>
                            </div>
                          )}

                          {exceedsCap && (
                            <p className="text-[10px] text-amber-300 flex items-center gap-1">
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                              Supera cota (±{it.maxWeightMarginGrams}g). Se cobrará el peso real.
                            </p>
                          )}
                          {isAdmin && isWeighed && it.weighedByName && (
                            <p className="text-[10px] text-emerald-400 flex items-center gap-1">
                              <UserCheck className="w-2.5 h-2.5 shrink-0" />
                              <span>
                                {it.weighedByName}{it.weighedAt ? ` · ${fmtShortTime(it.weighedAt)}` : ''}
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
            <div className="max-w-[780px] mx-auto rounded-xl border border-ivory/20 bg-navy shadow-sm overflow-hidden">
              {/* Encabezado compacto estilo hoja A4 */}
              <div className="px-3 py-2 border-b border-ivory/15 bg-navy-light/60 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[11px] font-extrabold uppercase tracking-wide text-ivory">
                      Hoja de No Pesables{selectedBatch ? ` · #${selectedBatch.batchNumber}` : ''}
                    </span>
                    <span className="text-[10px] text-ivory/55">
                      {routeName} · {new Date().toLocaleDateString('es-AR')}
                    </span>
                  </div>
                  <p className="text-[10px] text-ivory/50">
                    Tildá cada renglón a medida que preparás los artículos. Formato A4.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handlePrintLoadSheet(false)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-[11px] font-semibold text-ivory shrink-0"
                >
                  <Printer className="w-3 h-3 text-gold" /> Imprimir A4
                </button>
              </div>
              {(() => {
                const flatNonWeighables = [...data.orders]
                  .sort((a, b) => a.orderNumber - b.orderNumber)
                  .flatMap((order) =>
                    order.items
                      .filter((i) => !i.isWeighable)
                      .map((it) => ({ order, it })),
                  );
                if (flatNonWeighables.length === 0) {
                  return (
                    <div className="p-5 text-center text-xs text-ivory/55">
                      Ninguno de los pedidos de esta hoja contiene productos no pesables. Pasá a &ldquo;Pesables&rdquo;.
                    </div>
                  );
                }
                return (
                  <div className="divide-y divide-ivory/10">
                    <div className="grid grid-cols-[26px_1fr_72px] gap-2 px-3 py-1.5 bg-white/[0.03] text-[10px] font-bold uppercase tracking-wider text-ivory/50">
                      <span className="text-center">OK</span>
                      <span>Pedido / Cliente · Producto</span>
                      <span className="text-right">Cant.</span>
                    </div>
                    {flatNonWeighables.map(({ order, it }) => {
                      const rowKey = `${order.id}:${it.index}`;
                      const clientLabel = (order.customerName || '').trim() || 'Sin cliente';
                      const checked = Boolean(it.prepared);
                      const isBusy = savingPrepKey === rowKey;
                      const isLocked = Boolean(order.confirmedAt || order.weighingStatus === 'CONFIRMED');
                      return (
                        <label
                          key={rowKey}
                          className={`block px-3 py-2 transition-colors ${
                            isLocked ? 'cursor-default' : 'cursor-pointer'
                          } ${
                            checked
                              ? 'bg-emerald-500/10 text-ivory/65'
                              : 'hover:bg-white/[0.03] text-ivory'
                          } ${isBusy ? 'opacity-65' : ''}`}
                        >
                          <div className="grid grid-cols-[26px_1fr_72px] items-start gap-2">
                            <span className="flex justify-center pt-0.5">
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={isBusy || isLocked}
                                onChange={() => {
                                  if (!isLocked) void handleToggleNonWeighable(order, it);
                                }}
                                className="w-3.5 h-3.5 accent-gold rounded shrink-0 disabled:opacity-60"
                              />
                            </span>
                            <span className="min-w-0 space-y-0.5">
                              <span className="flex items-center gap-1.5 flex-wrap">
                                <span className="px-1.5 py-0.5 rounded bg-gold/15 border border-gold/30 text-[10px] font-extrabold text-gold tabular-nums shrink-0">
                                  Pedido N° {String(order.orderNumber).padStart(3, '0')}
                                </span>
                                <span className="text-[11px] font-bold text-ivory/80 truncate">
                                  {clientLabel}
                                </span>
                              </span>
                              <span className="block text-xs leading-tight">
                                <span className={`font-semibold break-words ${checked ? 'line-through' : ''}`}>{it.name}</span>
                                <span className="ml-1.5 text-[10px] text-ivory/45">[{it.storageLocation}]</span>
                                {isAdmin && checked && it.preparedByName && (
                                  <span className="ml-2 text-[10px] text-emerald-400 inline-flex items-center gap-0.5">
                                    <UserCheck className="w-2.5 h-2.5 shrink-0" />
                                    {it.preparedByName}{it.preparedAt ? ` · ${fmtShortTime(it.preparedAt)}` : ''}
                                  </span>
                                )}
                              </span>
                            </span>
                            <span className="text-right text-[11px] font-bold tabular-nums text-gold pt-0.5">
                              {it.quantity} {it.unit}
                            </span>
                          </div>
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
              <div className="max-w-[780px] mx-auto rounded-xl border border-ivory/20 bg-navy shadow-sm overflow-hidden">
                {/* Encabezado compacto estilo hoja A4 */}
                <div className="px-3 py-2 border-b border-ivory/15 bg-navy-light/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[11px] font-extrabold uppercase tracking-wide text-ivory">
                        Hoja de Verificación{selectedBatch ? ` · #${selectedBatch.batchNumber}` : ''}
                      </span>
                      <span className="text-[10px] text-ivory/55">
                        {routeName} · {verifiedOrdersCount}/{data.orders.length} verificados
                      </span>
                    </div>
                  </div>
                  {isAdmin && (
                    <button
                      type="button"
                      disabled={confirmingVerification || !allPrepDone || !allVerifiedReadyToConfirm || allOrdersConfirmedInDb}
                      onClick={() => void handleConfirmVerification()}
                      className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-navy text-[11px] font-extrabold disabled:opacity-40 transition-colors shrink-0"
                    >
                      {confirmingVerification ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      )}
                      <span>{allOrdersConfirmedInDb ? 'Verificación confirmada' : 'Confirmar y habilitar Hoja de Ruta'}</span>
                    </button>
                  )}
                </div>

                {!allPrepDone && isAdmin && (
                  <div className="px-3 py-2 border-b border-amber-500/25 bg-amber-500/10 text-[11px] text-ivory/80 flex items-center gap-2">
                    <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span>
                      Faltan completar ítems en Pesables o No Pesables ({prepDoneCount}/{data.orders.length} pedidos listos).
                    </span>
                  </div>
                )}

                <div className="divide-y divide-ivory/15">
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
                      <div key={order.id} className={orderChecked ? 'bg-emerald-500/[0.06]' : ''}>
                        {/* Banda destacada de pedido */}
                        <div className="px-3 py-2.5 bg-white/[0.04] border-b border-ivory/10 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <button
                              type="button"
                              disabled={isConfirmedDb}
                              onClick={() => toggleOrderChecked(order)}
                              title={orderChecked ? 'Desmarcar pedido' : 'Marcar pedido verificado'}
                              className="text-gold hover:scale-105 transition-transform shrink-0 disabled:opacity-60"
                            >
                              {orderChecked ? (
                                <CheckSquare className="w-4 h-4 text-emerald-500" />
                              ) : (
                                <Square className="w-4 h-4 text-ivory/45" />
                              )}
                            </button>
                            <div className="min-w-0 flex items-center gap-1.5 flex-wrap">
                              <span className="px-2 py-0.5 rounded-md bg-gold/15 border border-gold/30 text-[11px] font-extrabold text-gold tabular-nums shrink-0">
                                Pedido N° {String(order.orderNumber).padStart(3, '0')}
                              </span>
                              <span className="text-sm font-extrabold text-ivory truncate">{order.customerName || 'Cliente'}</span>
                              {orderChecked && (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-[9px] font-bold text-emerald-400">
                                  Verificado
                                </span>
                              )}
                            </div>
                          </div>
                          <span className="text-sm font-black text-ivory tabular-nums shrink-0">{fmtARS(order.total)}</span>
                        </div>

                        {/* Productos tabeados (indentados) respecto del pedido */}
                        <div className="ml-5 sm:ml-7 border-l-2 border-gold/30 divide-y divide-ivory/10">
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
                                className={`w-full text-left flex items-center justify-between gap-2 pl-3 pr-3 py-2 transition-colors ${
                                  needsWeigh
                                    ? 'text-ivory/45 cursor-not-allowed opacity-75'
                                    : itemDone
                                      ? 'bg-emerald-500/10 text-ivory/70'
                                      : 'hover:bg-white/[0.03] text-ivory'
                                }`}
                              >
                                <span className="flex-1 inline-flex items-start gap-2 min-w-0">
                                  {itemDone ? (
                                    <CheckSquare className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                                  ) : (
                                    <Square className="w-3.5 h-3.5 text-ivory/40 shrink-0 mt-0.5" />
                                  )}
                                  <span className="flex-1 min-w-0 space-y-1">
                                    <MarqueeText
                                      text={it.name}
                                      className="block font-bold text-xs sm:text-[13px] leading-snug"
                                    />
                                    <span className="flex flex-wrap items-center gap-1.5">
                                      <span className="text-[11px] text-ivory/65 tabular-nums whitespace-nowrap shrink-0">
                                        {it.isWeighable
                                          ? `Solic.: ${it.sellByPieceVariableWeight ? `${it.pieceCount ?? it.quantity} pz` : `${estRef} ${it.unit}`}`
                                          : `${it.quantity} ${it.unit}`}
                                      </span>
                                      {it.isWeighable ? (
                                        it.actualWeight != null && it.actualWeight > 0 ? (
                                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-[10px] text-emerald-400 font-bold tabular-nums whitespace-nowrap shrink-0">
                                            Pesado: {it.actualWeight} {it.unit}
                                          </span>
                                        ) : (
                                          <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-[10px] text-amber-400 font-bold whitespace-nowrap shrink-0">
                                            Sin pesar
                                          </span>
                                        )
                                      ) : it.prepared ? (
                                        <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-[10px] text-emerald-400 font-bold whitespace-nowrap shrink-0">
                                          OK
                                        </span>
                                      ) : (
                                        <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-[10px] text-amber-400 font-bold whitespace-nowrap shrink-0">
                                          Pendiente
                                        </span>
                                      )}
                                      {isAdmin && it.isWeighable && it.weighedByName && (
                                        <span className="text-[10px] text-sky-400 inline-flex items-center gap-0.5 whitespace-nowrap shrink-0">
                                          <UserCheck className="w-2.5 h-2.5 shrink-0" />
                                          {it.weighedByName}{it.weighedAt ? ` · ${fmtShortTime(it.weighedAt)}` : ''}
                                        </span>
                                      )}
                                      {isAdmin && !it.isWeighable && it.prepared && it.preparedByName && (
                                        <span className="text-[10px] text-sky-400 inline-flex items-center gap-0.5 whitespace-nowrap shrink-0">
                                          <UserCheck className="w-2.5 h-2.5 shrink-0" />
                                          {it.preparedByName}{it.preparedAt ? ` · ${fmtShortTime(it.preparedAt)}` : ''}
                                        </span>
                                      )}
                                    </span>
                                  </span>
                                </span>
                                <span className="text-xs sm:text-[13px] tabular-nums font-bold text-ivory shrink-0">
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
              {selectedBatch?.status === 'CANCELLED' && (
                <div className="rounded-xl border border-red-500/35 bg-red-500/10 px-3.5 py-2.5 flex items-start gap-2.5 text-xs">
                  <XCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="font-bold text-red-400">
                      Hoja #{selectedBatch.batchNumber} cancelada
                    </p>
                    <p className="text-[11px] text-ivory/65">
                      {selectedBatch.closedByName ? `Cancelada por ${selectedBatch.closedByName}` : 'Cancelada'}
                      {selectedBatch.closedAt ? ` · ${new Date(selectedBatch.closedAt).toLocaleString('es-AR')}` : ''}
                      {' · El stock fue repuesto y los números de pedido quedan reservados.'}
                    </p>
                  </div>
                </div>
              )}

              {isAdmin && closedBatches.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-ivory/50">
                    Hojas archivadas y canceladas ({closedBatches.length})
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {closedBatches.map((cb) => {
                      const isSel = selectedBatch?.id === cb.id;
                      const isCanc = cb.status === 'CANCELLED';
                      return (
                        <button
                          key={cb.id}
                          type="button"
                          onClick={() => setSelectedBatchId(cb.id)}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold transition-colors ${
                            isSel
                              ? isCanc
                                ? 'bg-red-500/15 border-red-500/45 text-red-400'
                                : 'bg-gold/15 border-gold text-gold'
                              : 'bg-white/5 hover:bg-white/10 border-ivory/15 text-ivory/75'
                          }`}
                        >
                          <span>Hoja #{cb.batchNumber} · {cb.routeName}</span>
                          <span
                            className={`px-1.5 py-0.2 rounded text-[9px] font-extrabold ${
                              isCanc
                                ? 'bg-red-500/15 text-red-400'
                                : 'bg-emerald-500/15 text-emerald-400'
                            }`}
                          >
                            {isCanc ? 'Cancelada' : 'Cerrada'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <p className="text-xs text-ivory/60">
                Historial agrupado por pedido cerrado o cancelado. Tocá un pedido para ver el detalle y la trazabilidad.
              </p>

              {closedHistoryOrders.length === 0 && (data.cancelledOrders?.length ?? 0) === 0 ? (
                <div className="py-12 px-4 rounded-xl border border-ivory/10 bg-navy/40 text-center space-y-1.5">
                  <History className="w-8 h-8 text-ivory/25 mx-auto" />
                  <p className="text-sm font-semibold text-ivory/75">Todavía no hay pedidos cerrados ni cancelados en esta hoja</p>
                  <p className="text-xs text-ivory/45">
                    Cuando el Administrador confirme una hoja o se cancele un pedido, quedará archivado acá con su trazabilidad.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {(data.cancelledOrders ?? []).map((order) => {
                    const isOpen = expandedOrderSheetId === order.id;
                    return (
                      <div key={order.id} className="rounded-xl border border-red-500/30 bg-red-500/10 overflow-hidden">
                        <button
                          type="button"
                          onClick={() => setExpandedOrderSheetId(isOpen ? null : order.id)}
                          className="w-full text-left px-3.5 py-3 flex flex-wrap items-center justify-between gap-2 hover:bg-white/[4%] transition-colors"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex items-center flex-wrap gap-2">
                              <span className="text-xs font-extrabold text-red-400 line-through">
                                Pedido N° {String(order.orderNumber).padStart(3, '0')}
                              </span>
                              <span className="text-sm font-bold text-ivory truncate">
                                {order.customerName || 'Cliente'}
                              </span>
                              <span className="px-2 py-0.5 rounded-full bg-red-500/15 border border-red-500/35 text-[10px] font-bold text-red-400">
                                Cancelado
                              </span>
                            </div>
                            <p className="text-[11px] text-ivory/60">
                              {order.cancelledAt ? new Date(order.cancelledAt).toLocaleString('es-AR') : new Date(order.createdAt).toLocaleDateString('es-AR')}
                              {order.cancelledByName ? ` · por ${order.cancelledByName}` : ''}
                              {order.cancelReason ? ` · Motivo: ${order.cancelReason}` : ''}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="text-sm font-extrabold text-ivory/60 line-through tabular-nums">{fmtARS(order.total)}</p>
                            <p className="text-[10px] font-semibold text-red-400">{isOpen ? 'Ocultar detalle' : 'Ver detalle'}</p>
                          </div>
                        </button>
                        {isOpen && (
                          <div className="border-t border-red-500/20 bg-navy-light/50 p-3 space-y-1.5">
                            {order.items.map((it) => (
                              <div key={it.index} className="flex items-center justify-between gap-2 text-xs text-ivory/75">
                                <span className="truncate">
                                  {it.quantity} {it.sellByPieceVariableWeight ? 'pz' : it.unit} · {it.name}
                                </span>
                                <span className="tabular-nums font-semibold shrink-0">{fmtARS(it.subtotal)}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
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
                              <span className="text-xs font-extrabold text-gold">Pedido N° {String(order.orderNumber).padStart(3, '0')}</span>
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
            <div className="max-w-[780px] mx-auto rounded-xl border border-ivory/20 bg-navy shadow-sm overflow-hidden">
              {/* Encabezado compacto estilo hoja A4 */}
              <div className="px-3 py-2 border-b border-ivory/15 bg-navy-light/60 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[11px] font-extrabold uppercase tracking-wide text-ivory">
                      Hoja de Ruta{selectedBatch ? ` · #${selectedBatch.batchNumber}` : ''}
                    </span>
                    <span className="text-[10px] text-ivory/55">
                      {routeName} · {new Date().toLocaleDateString('es-AR')}
                    </span>
                  </div>
                </div>
                <span className="text-[11px] font-extrabold text-gold tabular-nums">
                  Total: {fmtARS(data.orders.reduce((s, o) => s + o.total, 0))}
                </span>
              </div>

              {!allOrdersReadyForRoute && isAdmin && (
                <div className="px-3 py-2 border-b border-amber-500/25 bg-amber-500/10 text-[11px] text-ivory/80 flex items-center gap-2">
                  <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>
                    Pendiente para empleados ({readyOrdersForRouteCount}/{data.orders.length} completos). Confirmá en Verificación para habilitarla.
                  </span>
                </div>
              )}

              {/* Barra centrada y responsive de acciones de Hoja de Ruta */}
              {(() => {
                const batchMeta = data.batch ?? selectedBatch;
                const hasSheet = Boolean(batchMeta?.hasCompletedSheet);
                return (
                  <div className="px-3 py-2.5 border-b border-ivory/10 bg-white/[0.02] space-y-2">
                    <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center sm:justify-center gap-1.5">
                      <button
                        type="button"
                        onClick={handlePrintFullRouteSheet}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-[11px] font-bold text-ivory transition-colors"
                      >
                        <Printer className="w-3.5 h-3.5 text-gold shrink-0" />
                        <span>Imprimir A4</span>
                      </button>
                      <button
                        type="button"
                        onClick={handlePrintBoxLabels}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-[11px] font-bold text-ivory transition-colors"
                      >
                        <Tag className="w-3.5 h-3.5 text-ivory/70 shrink-0" />
                        <span>Etiquetas</span>
                      </button>
                      {selectedBatch && (
                        <button
                          type="button"
                          disabled={uploadingSheet}
                          onClick={() => fileInputRef.current?.click()}
                          className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-gold/15 hover:bg-gold/25 border border-gold/35 text-[11px] font-bold text-gold transition-colors disabled:opacity-50"
                        >
                          {uploadingSheet ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5 shrink-0" />}
                          <span>{hasSheet ? 'Cambiar hoja' : 'Subir hoja'}</span>
                        </button>
                      )}
                      {isAdmin && selectedBatch && selectedBatch.status !== 'CLOSED' && (
                        <button
                          type="button"
                          disabled={closingBatch}
                          onClick={() => void handleCloseBatch()}
                          className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-[11px] font-bold text-ivory/80 hover:text-ivory disabled:opacity-50"
                        >
                          {closingBatch ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Archive className="w-3.5 h-3.5 text-gold shrink-0" />}
                          <span>Cerrar hoja</span>
                        </button>
                      )}
                      {isAdmin && selectedBatch && selectedBatch.status !== 'CANCELLED' && (
                        <button
                          type="button"
                          disabled={cancellingBatch}
                          onClick={() => void handleCancelBatch()}
                          className="col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/15 border border-red-500/30 text-[11px] font-bold text-red-400 transition-colors disabled:opacity-50"
                          title="Cancela esta hoja y sus pedidos, reponiendo stock y archivándola en Historial (requiere doble confirmación)"
                        >
                          {cancellingBatch ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <XCircle className="w-3.5 h-3.5 shrink-0" />}
                          <span>Cancelar hoja</span>
                        </button>
                      )}
                    </div>

                    {hasSheet && selectedBatch && (
                      <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <FileText className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          <span className="font-bold text-ivory truncate">{batchMeta?.completedSheetName || 'Hoja completada'}</span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleViewCompletedSheet(selectedBatch.id)}
                            className="px-2 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-[10px] font-bold text-emerald-400"
                          >
                            Ver hoja
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteCompletedSheet(selectedBatch.id)}
                            title="Quitar archivo adjunto"
                            className="p-1 rounded bg-white/5 hover:bg-red-500/15 border border-ivory/15 text-ivory/60 hover:text-red-400"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Pedidos en formato compacto estilo hoja A4 */}
              <div className="divide-y divide-ivory/15">
                {data.orders.map((order) => {
                  const orderChecked = order.items.length > 0 && order.items.every((it) => Boolean(checkedKeys[`${order.id}:${it.index}`]));
                  return (
                    <div key={order.id} className={orderChecked ? 'bg-emerald-500/[0.06]' : ''}>
                      {/* Banda destacada del pedido (nivel principal) */}
                      <div className="px-3 py-2.5 bg-white/[0.04] border-b border-ivory/10 flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2 min-w-0">
                          <button
                            type="button"
                            onClick={() => toggleOrderChecked(order)}
                            title={orderChecked ? 'Desmarcar pedido' : 'Marcar pedido controlado'}
                            className="mt-0.5 text-gold hover:scale-105 transition-transform shrink-0"
                          >
                            {orderChecked ? (
                              <CheckSquare className="w-4 h-4 text-emerald-500" />
                            ) : (
                              <Square className="w-4 h-4 text-ivory/45" />
                            )}
                          </button>
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="px-2 py-0.5 rounded-md bg-gold/15 border border-gold/30 text-[11px] font-extrabold text-gold tabular-nums shrink-0">
                                Pedido N° {String(order.orderNumber).padStart(3, '0')}
                              </span>
                              <span className="text-sm sm:text-base font-extrabold text-ivory break-words">
                                {order.customerName || 'Cliente'}
                              </span>
                              {orderChecked && (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-[9px] font-bold text-emerald-400">
                                  OK
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-ivory/60 break-words">
                              {order.deliveryAddress || 'Sin dirección'}
                            </p>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <p className="text-sm sm:text-base font-black text-ivory tabular-nums leading-tight">
                            {fmtARS(order.total)}
                          </p>
                        </div>
                      </div>

                      {/* Deuda en cuenta corriente (informativa) */}
                      {order.clientCredit && order.clientCredit.balance > 0 && (
                        <div className="px-3 py-1 bg-amber-500/10 border-b border-ivory/10 text-[10px] font-bold text-amber-400 flex items-center gap-1.5">
                          <AlertTriangle className="w-3 h-3 shrink-0" />
                          <span>Saldo en Cta. Cte.: {fmtARS(order.clientCredit.balance)}</span>
                        </div>
                      )}

                      {/* Productos tabeados (indentados con línea guía respecto del pedido) */}
                      <div className="ml-5 sm:ml-7 border-l-2 border-gold/30 divide-y divide-ivory/10">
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
                              className={`w-full text-left flex items-center justify-between gap-2 pl-3 pr-3 py-2 transition-colors ${
                                needsWeigh
                                  ? 'text-ivory/45 cursor-not-allowed opacity-75'
                                  : itemDone
                                    ? 'bg-emerald-500/10 text-ivory/55 line-through'
                                    : 'hover:bg-white/[0.03] text-ivory'
                              }`}
                            >
                              <span className="flex-1 inline-flex items-start gap-2 min-w-0">
                                {itemDone ? (
                                  <CheckSquare className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                                ) : (
                                  <Square className="w-3.5 h-3.5 text-ivory/40 shrink-0 mt-0.5" />
                                )}
                                <span className="flex-1 min-w-0 space-y-1">
                                  <MarqueeText
                                    text={`${it.quantity} ${it.sellByPieceVariableWeight ? 'pz' : it.unit} · ${it.name}`}
                                    className="block font-bold text-xs sm:text-[13px] leading-snug"
                                  />
                                  {(it.isWeighable || (isAdmin && (it.weighedByName || (it.prepared && it.preparedByName)))) && (
                                    <span className="flex flex-wrap items-center gap-1.5">
                                      {it.isWeighable && (
                                        it.actualWeight != null ? (
                                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-bold text-emerald-400 tabular-nums whitespace-nowrap shrink-0">
                                            {it.actualWeight} {it.unit}
                                          </span>
                                        ) : (
                                          <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-[10px] font-bold text-amber-400 whitespace-nowrap shrink-0">
                                            Sin pesar
                                          </span>
                                        )
                                      )}
                                      {isAdmin && it.isWeighable && it.weighedByName && (
                                        <span className="text-[10px] text-sky-400 inline-flex items-center gap-0.5 whitespace-nowrap shrink-0">
                                          <UserCheck className="w-2.5 h-2.5 shrink-0" />
                                          {it.weighedByName}
                                        </span>
                                      )}
                                      {isAdmin && !it.isWeighable && it.prepared && it.preparedByName && (
                                        <span className="text-[10px] text-sky-400 inline-flex items-center gap-0.5 whitespace-nowrap shrink-0">
                                          <UserCheck className="w-2.5 h-2.5 shrink-0" />
                                          {it.preparedByName}
                                        </span>
                                      )}
                                    </span>
                                  )}
                                </span>
                              </span>
                              <span className="text-xs sm:text-[13px] tabular-nums font-bold text-ivory shrink-0">
                                {fmtARS(it.subtotal)}
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      {/* Pie compacto: Informar cobro (plegable) + Historial + Etiqueta */}
                      <div className="px-3 py-1.5 bg-navy-light/30 border-t border-ivory/10 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center flex-wrap gap-2">
                          {selectedBatch && (
                            <button
                              type="button"
                              onClick={() => setOpenReportOrderId((prev) => (prev === order.id ? null : order.id))}
                              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[10px] font-bold transition-colors ${
                                order.driverCollectionReport
                                  ? 'bg-sky-500/15 border-sky-500/35 text-sky-400'
                                  : openReportOrderId === order.id
                                    ? 'bg-gold text-navy border-gold'
                                    : 'bg-gold/15 hover:bg-gold/25 border-gold/35 text-gold'
                              }`}
                            >
                              <DollarSign className="w-3 h-3 shrink-0" />
                              {order.driverCollectionReport ? (
                                <span>
                                  Informado:{' '}
                                  {order.driverCollectionReport.mode === 'FULL'
                                    ? (order.driverCollectionReport.method === 'TRANSFER' ? 'Transf.' : order.driverCollectionReport.method === 'CARD' ? 'Tarjeta' : 'Efectivo')
                                    : order.driverCollectionReport.mode === 'PARTIAL'
                                      ? `Parcial ${order.driverCollectionReport.amount ? fmtARS(order.driverCollectionReport.amount) : ''}`
                                      : order.driverCollectionReport.mode === 'CREDIT_ACCOUNT'
                                        ? 'Cta. Cte.'
                                        : 'Sin cobrar'}
                                </span>
                              ) : (
                                <span>{openReportOrderId === order.id ? 'Ocultar cobro' : 'Informar cobro'}</span>
                              )}
                            </button>
                          )}
                          {order.auditHistory.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setExpandedHistoryId((prev) => (prev === order.id ? null : order.id))}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-ivory/55 hover:text-ivory"
                            >
                              <History className="w-3 h-3" />
                              Historial ({order.auditHistory.length})
                            </button>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handlePrintSingleBoxLabel(order)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white/5 hover:bg-white/10 border border-ivory/15 text-[10px] font-semibold text-ivory/80 hover:text-ivory"
                          title="Imprimir etiqueta de bandeja/caja"
                        >
                          <Tag className="w-3 h-3 shrink-0" /> Etiqueta
                        </button>
                      </div>

                      {/* Formulario plegable de cobranza del repartidor (solo se abre al tocar "Informar cobro") */}
                      {selectedBatch && openReportOrderId === order.id && (
                        <div className="px-3 py-2.5 bg-white/[0.02] border-t border-ivory/10 space-y-2">
                          <p className="text-[10px] font-bold uppercase tracking-wide text-ivory/60">
                            Informe de cobranza para el Admin (opcional)
                          </p>
                          {(() => {
                            const draft = driverDrafts[order.id] ?? {
                              mode: 'FULL' as const,
                              method: 'CASH' as const,
                              amount: '',
                              notes: '',
                            };
                            const setDraft = (patch: Partial<typeof draft>) =>
                              setDriverDrafts((prev) => ({ ...prev, [order.id]: { ...draft, ...patch } }));
                            return (
                              <div className="space-y-1.5">
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1">
                                  {([
                                    { key: 'FULL' as const, label: 'Pago completo' },
                                    { key: 'PARTIAL' as const, label: 'Pago parcial' },
                                    { key: 'CREDIT_ACCOUNT' as const, label: 'Cta. corriente' },
                                    { key: 'UNCOLLECTED' as const, label: 'Sin cobrar' },
                                  ]).map((opt) => (
                                    <button
                                      key={opt.key}
                                      type="button"
                                      onClick={() => setDraft({ mode: opt.key })}
                                      className={`px-2 py-1 rounded-md text-[10px] font-bold border transition-colors text-center ${
                                        draft.mode === opt.key
                                          ? 'bg-gold text-navy border-gold'
                                          : 'bg-navy-light border-ivory/15 text-ivory/75 hover:border-ivory/30'
                                      }`}
                                    >
                                      {opt.label}
                                    </button>
                                  ))}
                                </div>

                                {(draft.mode === 'FULL' || draft.mode === 'PARTIAL') && (
                                  <div className="flex flex-wrap items-center justify-center sm:justify-start gap-1">
                                    {([
                                      { key: 'CASH' as const, label: 'Efectivo' },
                                      { key: 'TRANSFER' as const, label: 'Transferencia' },
                                      { key: 'CARD' as const, label: 'Tarjeta' },
                                    ]).map((m) => (
                                      <button
                                        key={m.key}
                                        type="button"
                                        onClick={() => setDraft({ method: m.key })}
                                        className={`px-2 py-1 rounded-md text-[10px] font-semibold border ${
                                          draft.method === m.key
                                            ? 'bg-gold/15 border-gold text-gold'
                                            : 'bg-navy-light border-ivory/15 text-ivory/70'
                                        }`}
                                      >
                                        {m.label}
                                      </button>
                                    ))}
                                    {draft.mode === 'PARTIAL' && (
                                      <DecimalInput
                                        inputMode="decimal"
                                        min="1"
                                        value={draft.amount}
                                        onChange={(e) => setDraft({ amount: e.target.value })}
                                        placeholder="Monto"
                                        className="w-24 bg-navy-light border border-ivory/20 focus:border-gold rounded-md px-2 py-1 text-[11px] text-ivory outline-none"
                                      />
                                    )}
                                  </div>
                                )}

                                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-1.5">
                                  <input
                                    type="text"
                                    value={draft.notes}
                                    onChange={(e) => setDraft({ notes: e.target.value })}
                                    placeholder="Observación opcional..."
                                    className="flex-1 min-w-0 bg-navy-light border border-ivory/15 focus:border-gold rounded-md px-2 py-1 text-[11px] text-ivory outline-none"
                                  />
                                  <button
                                    type="button"
                                    disabled={savingDriverOrderId === order.id}
                                    onClick={async () => {
                                      await handleSaveDriverReport(order);
                                      setOpenReportOrderId(null);
                                    }}
                                    className="inline-flex items-center justify-center gap-1 px-2.5 py-1 rounded-md bg-gold hover:bg-gold-light text-navy text-[11px] font-extrabold disabled:opacity-50 shrink-0"
                                  >
                                    {savingDriverOrderId === order.id ? (
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                    ) : (
                                      <Save className="w-3 h-3" />
                                    )}
                                    <span>Guardar</span>
                                  </button>
                                </div>
                              </div>
                            );
                          })()}
                        </div>
                      )}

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

      {/* Modal visor de hoja de ruta completada adjunta (imagen o PDF) */}
      {viewingSheet && (
        <div
          className="fixed inset-0 z-[110] bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
          onClick={() => setViewingSheet(null)}
        >
          <div
            className="w-full max-w-3xl max-h-[90dvh] rounded-2xl bg-navy-light border border-ivory/20 shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-ivory/10 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-bold text-ivory truncate">{viewingSheet.name}</p>
                {viewingSheet.uploadedBy && (
                  <p className="text-[11px] text-ivory/55">
                    Subida por {viewingSheet.uploadedBy}
                    {viewingSheet.uploadedAt ? ` · ${new Date(viewingSheet.uploadedAt).toLocaleString('es-AR')}` : ''}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={viewingSheet.url}
                  download={viewingSheet.name}
                  className="px-3 py-1.5 rounded-lg bg-gold text-navy text-xs font-extrabold"
                >
                  Descargar
                </a>
                <button
                  type="button"
                  onClick={() => setViewingSheet(null)}
                  className="p-1.5 rounded-lg text-ivory/60 hover:text-ivory hover:bg-white/10"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto p-4 bg-navy/60 flex items-center justify-center">
              {viewingSheet.mime.startsWith('image/') ? (
                <img src={viewingSheet.url} alt={viewingSheet.name} className="max-w-full max-h-[75dvh] rounded-lg object-contain" />
              ) : (
                <iframe src={viewingSheet.url} title={viewingSheet.name} className="w-full h-[75dvh] rounded-lg bg-white" />
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );

  return embedded ? (
    content
  ) : (
    <div className="fixed inset-0 z-[95] bg-black/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4">
      {content}
    </div>
  );
}
