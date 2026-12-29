'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  Building2, RefreshCw, Percent, Lock, Unlock, Store,
  DollarSign, TrendingUp, Layers, X, Loader2, Copy, Check,
  Link2, Unlink, KeyRound, ExternalLink, ShieldCheck,
  LogIn, ArrowLeftRight, Send, CheckCircle2, Pencil, Clock, UserCheck, XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import api, { invalidateApiCache } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { CustomSelect } from '@/components/ui/CustomSelect';

interface FranchiseDTO {
  id: string;
  name: string;
  slug: string;
  mode: 'MULTI_BRANCH' | 'FRANCHISE';
  inviteCode: string | null;
  inviteCodeExpiresAt?: string | null;
  royaltyPercent: string;
  allowBranchPriceOverride: boolean;
  allowBranchStockOverride: boolean;
  shareInventoryBetweenStores?: boolean;
  allowCrossBranchPosSales?: boolean;
  allowBranchStockTransfers?: boolean;
  requireTransferConfirmation?: boolean;
  shareInventoryInOnlineStore?: boolean;
}

interface PendingRequestDTO {
  id: string;
  name: string;
  slug: string;
  branchCode: string | null;
  address: string | null;
  phone: string | null;
  subscriptionPlan: string | null;
  requestedAt: string;
}

interface ConnectedStoreDTO {
  id: string;
  name: string;
  branchCode: string | null;
  isHeadquarters: boolean;
  address: string | null;
}

interface BranchMetricDTO {
  id: string;
  name: string;
  slug: string;
  branchCode: string | null;
  isHeadquarters: boolean;
  address: string | null;
  isActive: boolean;
  subscriptionPlan: string | null;
  subscriptionActive: boolean;
  revenue: number;
  salesCount: number;
  expenses: number;
  netResult: number;
  royaltyDue: number;
  openRegisters: number;
  activeUsers: number;
  productsCount: number;
}

interface FranchiseTotalsDTO {
  branchCount: number;
  revenue: number;
  salesCount: number;
  expenses: number;
  netResult: number;
  totalRoyalties: number;
  openRegisters: number;
}

interface RoyaltyRowDTO {
  branchTenantId: string;
  branchName: string;
  branchCode: string | null;
  period: string;
  salesCount: number;
  revenue: number;
  liveRevenue: number;
  royaltyPercent: number;
  amount: number;
  status: 'PENDING' | 'PAID';
  paidAt: string | null;
  notes: string | null;
}

interface TransferProductDTO {
  id: string;
  tenantId?: string;
  name: string;
  sku: string | null;
  stock: number;
  unit: string | null;
}

interface StockTransferDTO {
  id: string;
  fromTenantId: string;
  toTenantId: string;
  fromTenantName: string;
  toTenantName: string;
  type?: 'TRANSFER' | 'CROSS_SALE' | string;
  status?: 'COMPLETED' | 'IN_TRANSIT' | 'CANCELLED' | string;
  productName: string;
  sku: string | null;
  quantity: number;
  amount?: number | null;
  notes: string | null;
  createdByName: string;
  confirmedByName?: string | null;
  confirmedAt?: string | null;
  createdAt: string;
}

interface MovementsSummaryDTO {
  totalTransfers: number;
  inTransitCount: number;
  crossSalesCount: number;
  crossSalesUnits: number;
  crossSalesAmount: number;
}

const fmtARS = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);

export default function FranquiciasPage() {
  const { tenant, subscription, refreshSession } = useAuth();
  const [franchise, setFranchise] = useState<FranchiseDTO | null>(null);
  const [isHeadquarters, setIsHeadquarters] = useState(false);
  const [joinStatus, setJoinStatus] = useState<'PENDING' | 'APPROVED' | null>(null);
  const [hqName, setHqName] = useState<string | null>(null);
  const [myBranchCode, setMyBranchCode] = useState<string | null>(null);
  const [branches, setBranches] = useState<BranchMetricDTO[]>([]);
  const [pendingRequests, setPendingRequests] = useState<PendingRequestDTO[]>([]);
  const [connectedStores, setConnectedStores] = useState<ConnectedStoreDTO[]>([]);
  const [processingRequestId, setProcessingRequestId] = useState<string | null>(null);
  const [codeSecondsLeft, setCodeSecondsLeft] = useState(0);
  const [totals, setTotals] = useState<FranchiseTotalsDTO | null>(null);
  const [days, setDays] = useState(30);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'branches' | 'royalties' | 'transfers' | 'policies'>('branches');
  const [switchingId, setSwitchingId] = useState<string | null>(null);

  // Fase 2: Liquidación mensual de regalías
  const [royaltyPeriod, setRoyaltyPeriod] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
  const [royaltyRows, setRoyaltyRows] = useState<RoyaltyRowDTO[]>([]);
  const [loadingRoyalties, setLoadingRoyalties] = useState(false);
  const [settlingId, setSettlingId] = useState<string | null>(null);

  // Fase 3: Movimientos de stock (Transferencias + Ventas cruzadas)
  const [transferBranches, setTransferBranches] = useState<ConnectedStoreDTO[]>([]);
  const [transferProducts, setTransferProducts] = useState<TransferProductDTO[]>([]);
  const [transfers, setTransfers] = useState<StockTransferDTO[]>([]);
  const [movementsSummary, setMovementsSummary] = useState<MovementsSummaryDTO>({
    totalTransfers: 0,
    inTransitCount: 0,
    crossSalesCount: 0,
    crossSalesUnits: 0,
    crossSalesAmount: 0,
  });
  const [movementFilter, setMovementFilter] = useState<'ALL' | 'TRANSFER' | 'CROSS_SALE' | 'IN_TRANSIT'>('ALL');
  const [canCreateTransfer, setCanCreateTransfer] = useState(false);
  const [handlingTransferId, setHandlingTransferId] = useState<string | null>(null);
  const [loadingTransfers, setLoadingTransfers] = useState(false);
  const [sendingTransfer, setSendingTransfer] = useState(false);
  const [transferForm, setTransferForm] = useState({
    fromTenantId: '',
    toTenantId: '',
    productId: '',
    quantity: '1',
    notes: '',
  });

  // Setup HQ form
  const [hqForm, setHqForm] = useState({
    name: tenant?.name ?? '',
    mode: 'MULTI_BRANCH' as 'MULTI_BRANCH' | 'FRANCHISE',
    royaltyPercent: '5',
    allowBranchPriceOverride: false,
  });
  const [creatingHq, setCreatingHq] = useState(false);

  // Join existing HQ form
  const [joinCode, setJoinCode] = useState('');
  const [joinBranchCode, setJoinBranchCode] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);

  // Invite modal & copy
  const [inviteModal, setInviteModal] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [regenerating, setRegenerating] = useState(false);

  // Policies edit
  const [nameDraft, setNameDraft] = useState('');
  const [editingHeaderName, setEditingHeaderName] = useState(false);
  const [royaltyDraft, setRoyaltyDraft] = useState('5');
  const [savingPolicy, setSavingPolicy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get<{
        franchise: FranchiseDTO | null;
        isHeadquarters: boolean;
        joinStatus?: 'PENDING' | 'APPROVED' | null;
        hqName?: string | null;
        branchCode?: string | null;
        branches: BranchMetricDTO[];
        pendingRequests?: PendingRequestDTO[];
        connectedStores?: ConnectedStoreDTO[];
        totals: FranchiseTotalsDTO | null;
      }>('/franchise/overview', { params: { days } });
      setFranchise(data.franchise);
      setIsHeadquarters(Boolean(data.isHeadquarters));
      setJoinStatus(data.joinStatus ?? null);
      setHqName(data.hqName ?? null);
      setMyBranchCode(data.branchCode ?? null);
      setBranches(data.branches ?? []);
      setPendingRequests(data.pendingRequests ?? []);
      setConnectedStores(data.connectedStores ?? []);
      setTotals(data.totals ?? null);
      if (data.franchise) {
        setNameDraft(data.franchise.name ?? '');
        setRoyaltyDraft(String(Number(data.franchise.royaltyPercent ?? 0)));
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al cargar panel multi-sucursal');
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => {
    load();
  }, [load]);

  // Cuenta regresiva en vivo para el código efímero de 2 minutos
  useEffect(() => {
    const expiresAt = franchise?.inviteCodeExpiresAt;
    if (!franchise?.inviteCode || !expiresAt) {
      setCodeSecondsLeft(0);
      return;
    }
    const calc = () => Math.max(0, Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 1000));
    setCodeSecondsLeft(calc());
    const id = window.setInterval(() => {
      const next = calc();
      setCodeSecondsLeft(next);
      if (next <= 0) {
        setFranchise((prev) => (prev ? { ...prev, inviteCode: null, inviteCodeExpiresAt: null } : prev));
        window.clearInterval(id);
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [franchise?.inviteCode, franchise?.inviteCodeExpiresAt]);

  const loadRoyalties = useCallback(async (period: string) => {
    setLoadingRoyalties(true);
    try {
      const { data } = await api.get<{ items: RoyaltyRowDTO[] }>('/franchise/royalties', { params: { period } });
      setRoyaltyRows(data.items ?? []);
    } catch {
      toast.error('Error al cargar liquidaciones de regalías');
    } finally {
      setLoadingRoyalties(false);
    }
  }, []);

  const loadTransfers = useCallback(async () => {
    setLoadingTransfers(true);
    try {
      const { data } = await api.get<{
        branches?: ConnectedStoreDTO[];
        products: TransferProductDTO[];
        transfers: StockTransferDTO[];
        summary?: MovementsSummaryDTO;
        canCreateTransfer?: boolean;
      }>('/franchise/transfers');
      setTransferBranches(data.branches ?? []);
      setTransferProducts(data.products ?? []);
      setTransfers(data.transfers ?? []);
      if (data.summary) setMovementsSummary(data.summary);
      setCanCreateTransfer(Boolean(data.canCreateTransfer));
      setTransferForm((prev) => ({
        ...prev,
        fromTenantId: prev.fromTenantId || tenant?.id || data.branches?.[0]?.id || '',
      }));
    } catch {
      toast.error('Error al cargar movimientos de stock');
    } finally {
      setLoadingTransfers(false);
    }
  }, [tenant?.id]);

  useEffect(() => {
    if (!franchise) return;
    if (isHeadquarters) {
      if (activeTab === 'royalties') loadRoyalties(royaltyPeriod);
      if (activeTab === 'transfers') loadTransfers();
    } else if (joinStatus === 'APPROVED') {
      loadTransfers();
    }
  }, [activeTab, royaltyPeriod, franchise, isHeadquarters, joinStatus, loadRoyalties, loadTransfers]);

  const handleSwitchBranch = async (branchId: string) => {
    setSwitchingId(branchId);
    try {
      await api.post('/franchise/switch-branch', { branchId });
      try { sessionStorage.removeItem('sm_session_snapshot_v1'); } catch {}
      window.location.href = '/dashboard';
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo ingresar a la sucursal');
      setSwitchingId(null);
    }
  };

  const handleToggleRoyaltyStatus = async (row: RoyaltyRowDTO) => {
    const nextStatus = row.status === 'PAID' ? 'PENDING' : 'PAID';
    setSettlingId(row.branchTenantId);
    try {
      await api.post('/franchise/royalties/settle', {
        branchTenantId: row.branchTenantId,
        period: row.period,
        revenue: row.liveRevenue,
        amount: row.amount,
        status: nextStatus,
      });
      toast.success(nextStatus === 'PAID' ? `Regalía de ${row.branchName} marcada como pagada` : 'Regalía marcada como pendiente');
      loadRoyalties(royaltyPeriod);
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo actualizar la liquidación');
    } finally {
      setSettlingId(null);
    }
  };

  const handleCreateTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    const fromId = transferForm.fromTenantId || tenant?.id;
    if (!fromId || !transferForm.toTenantId || !transferForm.productId) return;
    const qty = Math.floor(Number(transferForm.quantity) || 0);
    if (qty <= 0) {
      toast.error('Ingresá una cantidad mayor a 0');
      return;
    }
    setSendingTransfer(true);
    try {
      const { data } = await api.post<{ status?: string }>('/franchise/transfers', {
        fromTenantId: fromId,
        toTenantId: transferForm.toTenantId,
        productId: transferForm.productId,
        quantity: qty,
        notes: transferForm.notes.trim() || undefined,
      });
      toast.success(
        data?.status === 'IN_TRANSIT'
          ? 'Envío registrado en tránsito · aguardando confirmación de recepción'
          : 'Movimiento de stock aplicado al instante',
      );
      setTransferForm((f) => ({ ...f, productId: '', quantity: '1', notes: '' }));
      loadTransfers();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo transferir el stock');
    } finally {
      setSendingTransfer(false);
    }
  };

  const handleConfirmTransfer = async (transferId: string) => {
    setHandlingTransferId(transferId);
    try {
      await api.post(`/franchise/transfers/${transferId}/confirm`);
      toast.success('Recepción confirmada · stock acreditado en destino');
      loadTransfers();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo confirmar la recepción');
    } finally {
      setHandlingTransferId(null);
    }
  };

  const handleCancelTransfer = async (transferId: string) => {
    const ok = await confirmDialog({
      title: 'Cancelar envío en tránsito',
      message: '¿Cancelar este envío y devolver las unidades a la tienda de origen?',
      confirmLabel: 'Cancelar y devolver stock',
      variant: 'danger',
    });
    if (!ok) return;
    setHandlingTransferId(transferId);
    try {
      await api.post(`/franchise/transfers/${transferId}/cancel`);
      toast.success('Envío cancelado · stock devuelto al origen');
      loadTransfers();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo cancelar el envío');
    } finally {
      setHandlingTransferId(null);
    }
  };

  const handleCreateHQ = async (e: React.FormEvent) => {
    e.preventDefault();
    if (hqForm.name.trim().length < 2) return;
    setCreatingHq(true);
    try {
      await api.post('/franchise/create', {
        name: hqForm.name.trim(),
        mode: hqForm.mode,
        royaltyPercent: hqForm.mode === 'FRANCHISE' ? Number(hqForm.royaltyPercent) || 0 : 0,
        allowBranchPriceOverride: hqForm.allowBranchPriceOverride,
        allowBranchStockOverride: true,
      });
      toast.success('Red central activada correctamente');
      await refreshSession().catch(() => {});
      load();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al activar la red central');
    } finally {
      setCreatingHq(false);
    }
  };

  const handleJoinHQ = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    setJoining(true);
    setJoinError(null);
    try {
      const { data } = await api.post<{ franchiseName: string; branchCode: string; status?: string }>('/franchise/join', {
        inviteCode: joinCode.trim().toUpperCase(),
        branchCode: joinBranchCode.trim() || undefined,
      });
      toast.success(
        `Solicitud enviada a "${data.franchiseName}". Esperá que el administrador apruebe tu ingreso.`,
      );
      setJoinCode('');
      setJoinBranchCode('');
      await refreshSession().catch(() => {});
      await load();
    } catch (err: any) {
      const msg = err?.response?.data?.error ?? 'No se pudo vincular con ese código';
      setJoinError(msg);
      toast.error(msg);
    } finally {
      setJoining(false);
    }
  };

  const handleCopyInvite = async () => {
    if (!franchise?.inviteCode) return;
    try {
      await navigator.clipboard.writeText(franchise.inviteCode);
      setCopiedCode(true);
      toast.success('Código copiado');
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      toast.error('No se pudo copiar');
    }
  };

  const handleRegenerateCode = async () => {
    setRegenerating(true);
    try {
      const { data } = await api.post<{ inviteCode: string; inviteCodeExpiresAt: string }>('/franchise/invite-code/regenerate');
      setFranchise((prev) =>
        prev ? { ...prev, inviteCode: data.inviteCode, inviteCodeExpiresAt: data.inviteCodeExpiresAt } : prev,
      );
      toast.success('Código generado · válido por 2 minutos (1 solo uso)');
    } catch {
      toast.error('No se pudo generar el código');
    } finally {
      setRegenerating(false);
    }
  };

  const handleApproveRequest = async (branchId: string, branchName: string) => {
    setProcessingRequestId(branchId);
    try {
      await api.post(`/franchise/requests/${branchId}/approve`);
      toast.success(`"${branchName}" aprobada · el inventario compartido ya está activo en vivo`);
      await load();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo aprobar la solicitud');
    } finally {
      setProcessingRequestId(null);
    }
  };

  const handleRejectRequest = async (branchId: string, branchName: string, isSelfCancel = false) => {
    const ok = await confirmDialog({
      title: isSelfCancel ? 'Cancelar solicitud' : 'Rechazar solicitud',
      message: isSelfCancel
        ? '¿Querés cancelar tu solicitud de vinculación pendiente?'
        : `¿Rechazar el ingreso de "${branchName}" a la red?`,
      confirmLabel: isSelfCancel ? 'Cancelar solicitud' : 'Rechazar',
      variant: 'danger',
    });
    if (!ok) return;
    setProcessingRequestId(branchId);
    try {
      await api.post(`/franchise/requests/${branchId}/reject`);
      toast.success(isSelfCancel ? 'Solicitud cancelada' : `Solicitud de "${branchName}" rechazada`);
      await refreshSession().catch(() => {});
      await load();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo rechazar la solicitud');
    } finally {
      setProcessingRequestId(null);
    }
  };

  const handleUpdateSettings = async (patch: Record<string, unknown>) => {
    setSavingPolicy(true);
    try {
      const { data } = await api.patch<FranchiseDTO>('/franchise/settings', patch);
      setFranchise(data);
      await refreshSession().catch(() => {});
      if (typeof patch.name === 'string') {
        setNameDraft(data.name);
        setEditingHeaderName(false);
        toast.success(`Nombre actualizado a "${data.name}"`);
      } else {
        toast.success('Política actualizada en tiempo real');
      }
      load();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo actualizar');
    } finally {
      setSavingPolicy(false);
    }
  };

  const formatCountdown = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const handleUnlinkBranch = async (branchId: string, branchName: string) => {
    if (!(await confirmDialog({ title: 'Desvincular sucursal', message: `¿Desvincular "${branchName}" de la red? Sus datos y ventas se conservan intactos.`, confirmLabel: 'Desvincular' }))) return;
    try {
      await api.delete(`/franchise/branches/${branchId}`);
      invalidateApiCache();
      toast.success(`"${branchName}" desvinculada`);
      await refreshSession().catch(() => {});
      load();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo desvincular');
    }
  };

  const canCreateHq = Boolean(subscription?.hasFranchise);
  const isFranchiseMode = franchise?.mode === 'FRANCHISE';

  return (
    <div className="max-w-6xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 pb-1">
        <div className="space-y-2 min-w-0">
          {franchise && isHeadquarters && editingHeaderName ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (nameDraft.trim().length < 2) {
                  toast.error('El nombre debe tener al menos 2 caracteres');
                  return;
                }
                handleUpdateSettings({ name: nameDraft.trim() });
              }}
              className="flex flex-wrap items-center gap-2"
            >
              <Building2 className="w-5 h-5 text-gold shrink-0" />
              <input
                autoFocus
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                maxLength={100}
                placeholder="Ej: Depósito Central"
                className="bg-navy border border-gold/60 rounded-xl px-3 py-1.5 text-sm font-bold text-ivory outline-none min-w-[220px]"
              />
              <button
                type="submit"
                disabled={savingPolicy || nameDraft.trim().length < 2}
                className="px-3 py-1.5 rounded-lg bg-gold hover:bg-gold-light text-navy font-bold text-xs disabled:opacity-50"
              >
                {savingPolicy ? 'Guardando...' : 'Guardar'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setNameDraft(franchise.name);
                  setEditingHeaderName(false);
                }}
                className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory/70 text-xs"
              >
                Cancelar
              </button>
            </form>
          ) : (
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-lg sm:text-xl font-bold text-ivory flex items-center gap-2 leading-snug">
                <Building2 className="w-5 h-5 text-gold shrink-0" />
                <span>
                  {franchise
                    ? isHeadquarters
                      ? `${franchise.name} — ${isFranchiseMode ? 'Red de Franquicias' : 'Mis Sucursales'}`
                      : `${franchise.name} — Sucursal vinculada`
                    : 'Multi-Sucursal y Franquicias'}
                </span>
              </h2>
              {franchise && isHeadquarters && (
                <button
                  type="button"
                  onClick={() => {
                    setNameDraft(franchise.name);
                    setEditingHeaderName(true);
                  }}
                  title="Renombrar red / central"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-[11px] font-semibold text-ivory/75 hover:text-ivory transition-colors"
                >
                  <Pencil className="w-3 h-3 text-gold" /> Renombrar
                </button>
              )}
            </div>
          )}
          <p className="text-xs text-ivory/55 leading-relaxed max-w-2xl">
            {franchise && isHeadquarters
              ? `Cada sucursal opera con su propia suscripción independiente y reporta en tiempo real a ${franchise.name}.`
              : 'Administrá varias sucursales propias o una red de franquicias con catálogo sincronizado y reportes consolidados.'}
          </p>
        </div>

        {franchise && isHeadquarters && (
          <div className="flex items-center gap-2 flex-wrap shrink-0 pt-0.5">
            <CustomSelect
              value={String(days)}
              onChange={(v) => setDays(Number(v))}
              className="w-36"
              buttonClassName="py-2 text-xs bg-navy-light border-ivory/15"
              options={[
                { value: '7', label: 'Últimos 7 días' },
                { value: '30', label: 'Últimos 30 días' },
                { value: '90', label: 'Últimos 90 días' },
              ]}
            />
            <button
              type="button"
              onClick={() => setInviteModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy font-bold text-xs transition-colors"
            >
              <Link2 className="w-3.5 h-3.5" /> Vincular sucursal
            </button>
          </div>
        )}
      </div>

      {loading ? (
        <div className="flex justify-center py-20">
          <Loader2 className="w-7 h-7 animate-spin text-gold" />
        </div>
      ) : !franchise ? (
        /* ── ONBOARDING DUAL: Activar Casa Matriz (solo Pro) o Unirse con Código (todos los planes) ── */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Izquierda: Activar Casa Matriz (solo si tiene Plan Pro / hasFranchise) */}
          {canCreateHq ? (
            <form
              onSubmit={handleCreateHQ}
              className="lg:col-span-7 rounded-2xl bg-navy-light border border-ivory/10 p-5 space-y-4"
            >
              <div>
                <h3 className="text-sm font-bold text-ivory">Crear red / local central</h3>
                <p className="text-xs text-ivory/50 mt-0.5">
                  Vinculá locales ilimitados con su propia suscripción y controlá toda tu red desde acá.
                </p>
              </div>

              {/* Selector de modo */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {([
                  {
                    id: 'MULTI_BRANCH' as const,
                    title: 'Sucursales propias',
                    desc: 'Mismo dueño, varios locales. Sin regalías.',
                  },
                  {
                    id: 'FRANCHISE' as const,
                    title: 'Red de Franquicias',
                    desc: 'Franquiciados independientes con cálculo de regalías.',
                  },
                ]).map((m) => {
                  const active = hqForm.mode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setHqForm((f) => ({ ...f, mode: m.id }))}
                      className={`text-left p-3.5 rounded-xl border transition-all ${
                        active
                          ? 'bg-gold/10 border-gold text-ivory'
                          : 'bg-navy/50 border-ivory/10 text-ivory/65 hover:border-ivory/25'
                      }`}
                    >
                      <p className="text-xs font-bold">{m.title}</p>
                      <p className="text-[11px] opacity-65 mt-0.5">{m.desc}</p>
                    </button>
                  );
                })}
              </div>

              <div className={`grid grid-cols-1 ${hqForm.mode === 'FRANCHISE' ? 'sm:grid-cols-3' : ''} gap-3`}>
                <div className={hqForm.mode === 'FRANCHISE' ? 'sm:col-span-2' : ''}>
                  <label className="block text-[11px] font-semibold text-ivory/65 mb-1">Nombre de tu central o red *</label>
                  <input
                    required
                    value={hqForm.name}
                    onChange={(e) => setHqForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder="Ej: Depósito Central, Ferretería Centro..."
                    className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3.5 py-2 text-sm text-ivory outline-none"
                  />
                </div>
                {hqForm.mode === 'FRANCHISE' && (
                  <div>
                    <label className="block text-[11px] font-semibold text-ivory/65 mb-1">Regalías (%)</label>
                    <input
                      type="number"
                      min="0"
                      max="50"
                      step="0.5"
                      value={hqForm.royaltyPercent}
                      onChange={(e) => setHqForm((f) => ({ ...f, royaltyPercent: e.target.value }))}
                      className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-2 text-sm text-ivory outline-none tabular-nums"
                    />
                  </div>
                )}
              </div>

              <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-navy/50 border border-ivory/10 cursor-pointer">
                <div>
                  <p className="text-xs font-semibold text-ivory">Bloquear precios en sucursales</p>
                  <p className="text-[11px] text-ivory/50">
                    Si está activo, solo el local central ({hqForm.name.trim() || 'tu red'}) puede cambiar los precios del catálogo sincronizado.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={!hqForm.allowBranchPriceOverride}
                  onChange={(e) => setHqForm((f) => ({ ...f, allowBranchPriceOverride: !e.target.checked }))}
                  className="w-4 h-4 accent-gold cursor-pointer shrink-0"
                />
              </label>

              <button
                type="submit"
                disabled={creatingHq}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-gold hover:bg-gold-light text-navy font-bold text-xs disabled:opacity-50 transition-colors"
              >
                {creatingHq ? <Loader2 className="w-4 h-4 animate-spin" /> : <Building2 className="w-4 h-4" />}
                Activar red central
              </button>
            </form>
          ) : (
            <div className="lg:col-span-7 rounded-2xl bg-navy-light border border-ivory/10 p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-ivory flex items-center gap-2">
                  <Lock className="w-4 h-4 text-gold" />
                  Crear red / local central
                </h3>
                <span className="px-2 py-0.5 rounded-md bg-gold/15 text-gold text-[10px] font-bold uppercase tracking-wider">
                  Plan Pro
                </span>
              </div>
              <p className="text-xs text-ivory/55 leading-relaxed">
                Para crear una red multi-sucursal, consolidar ventas de múltiples locales, sincronizar catálogo, transferir stock y liquidar regalías necesitás el <strong>Plan Pro</strong> (o el módulo Multi-Sucursal en Plan Personalizado).
              </p>
              <p className="text-xs text-ivory/50">
                Si este local es una <strong>sucursal</strong> de una red que ya tiene Plan Pro, podés vincularlo directamente con el código de invitación desde el panel de la derecha sin cambiar tu plan actual.
              </p>
              <a
                href="/settings?tab=plan"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy font-bold text-xs transition-colors"
              >
                Ver Plan Pro <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          )}

          {/* Derecha: Vincular este comercio a una Casa Matriz existente */}
          <form
            onSubmit={handleJoinHQ}
            className="lg:col-span-5 rounded-2xl bg-navy-light border border-ivory/10 p-5 space-y-4"
          >
            <div>
              <h3 className="text-sm font-bold text-ivory flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-gold" />
                Unirme a una red existente
              </h3>
              <p className="text-xs text-ivory/50 mt-0.5">
                Si este local es una sucursal, pegá el código de invitación que te dio el local central.
              </p>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-semibold text-ivory/65 mb-1">Código de invitación *</label>
                <input
                  required
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="Ej: K7M9-P4X2-R8W3-T6N5"
                  className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3.5 py-2 text-sm text-ivory font-mono uppercase outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-ivory/65 mb-1">
                  Código de sucursal <span className="text-ivory/35">(opcional)</span>
                </label>
                <input
                  value={joinBranchCode}
                  onChange={(e) => setJoinBranchCode(e.target.value.toUpperCase())}
                  placeholder="Ej: SUC-02, PALERMO"
                  className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3.5 py-2 text-sm text-ivory font-mono uppercase outline-none"
                />
              </div>
            </div>

            {joinError && (
              <div className="px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-500/35 text-xs text-rose-300 font-medium">
                {joinError}
              </div>
            )}

            <button
              type="submit"
              disabled={joining || !joinCode.trim()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory font-semibold text-xs disabled:opacity-40 transition-colors"
            >
              {joining ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4 text-gold" />}
              Vincular este local
            </button>

            <p className="text-[11px] text-ivory/40 leading-relaxed">
              Tu local mantiene su propia suscripción, usuarios, caja y facturación ARCA independientes.
            </p>
          </form>
        </div>
      ) : !isHeadquarters && joinStatus === 'PENDING' ? (
        /* ── VISTA PARA SUCURSAL ESPERANDO APROBACIÓN DE LA CENTRAL ── */
        <div className="max-w-xl rounded-2xl bg-navy-light border border-amber-500/35 p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 text-[11px] font-bold">
                <Clock className="w-3.5 h-3.5" /> Esperando aprobación
              </span>
              <h3 className="text-base font-bold text-ivory mt-2">Solicitud enviada a {franchise.name}</h3>
              <p className="text-xs text-ivory/60 mt-1 leading-relaxed">
                El administrador de <strong className="text-ivory">{hqName}</strong> debe aprobar el ingreso de tu local desde su panel de Franquicias. Apenas lo apruebe, el inventario compartido aparecerá automáticamente en vivo.
              </p>
            </div>
          </div>

          <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => load()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory text-xs font-semibold transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5 text-gold" /> Verificar estado
            </button>
            <button
              type="button"
              disabled={processingRequestId === tenant?.id}
              onClick={() => tenant?.id && handleRejectRequest(tenant.id, tenant.name, true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-300 text-xs font-semibold transition-colors"
            >
              <XCircle className="w-3.5 h-3.5" /> Cancelar solicitud
            </button>
          </div>
        </div>
      ) : !isHeadquarters ? (
        /* ── VISTA PARA SUCURSAL VINCULADA Y APROBADA (no HQ) ── */
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <div className="lg:col-span-5 rounded-2xl bg-navy-light border border-ivory/10 p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 text-[11px] font-bold">
                    <ShieldCheck className="w-3.5 h-3.5" /> Conectada a {franchise.name}
                  </span>
                  <h3 className="text-base font-bold text-ivory mt-2">{franchise.name}</h3>
                  <p className="text-xs text-ivory/55 mt-0.5">
                    Local central: <strong className="text-ivory">{hqName}</strong>
                    {myBranchCode && (
                      <>
                        {' · '}Código: <span className="font-mono text-gold">{myBranchCode}</span>
                      </>
                    )}
                  </p>
                </div>
              </div>

              <div className="rounded-xl bg-navy/60 border border-ivory/10 divide-y divide-ivory/10 text-xs">
                <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <span className="text-ivory/55">Inventario compartido</span>
                  <span className={`font-semibold inline-flex items-center gap-1.5 ${franchise.shareInventoryBetweenStores !== false ? 'text-emerald-300' : 'text-ivory/50'}`}>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {franchise.shareInventoryBetweenStores !== false ? 'Activo en tiempo real' : 'Desactivado'}
                  </span>
                </div>
                <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <span className="text-ivory/55">Venta cruzada en POS</span>
                  <span className={`font-semibold ${franchise.allowCrossBranchPosSales !== false ? 'text-emerald-300' : 'text-amber-300'}`}>
                    {franchise.allowCrossBranchPosSales !== false ? 'Permitida' : 'Solo vía Pedidos'}
                  </span>
                </div>
                {connectedStores.length > 0 && (
                  <div className="px-3.5 py-2.5 space-y-1.5">
                    <span className="text-ivory/55 block">Tiendas conectadas ({connectedStores.length})</span>
                    <div className="flex flex-wrap gap-1.5">
                      {connectedStores.map((st) => (
                        <span
                          key={st.id}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/5 border border-ivory/10 text-[11px] font-semibold text-ivory"
                        >
                          <Store className="w-3 h-3 text-gold" />
                          {st.name}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {franchise.mode === 'FRANCHISE' && (
                  <div className="px-3.5 py-2.5 flex items-center justify-between">
                    <span className="text-ivory/55">Regalías configuradas</span>
                    <span className="font-bold text-gold">{Number(franchise.royaltyPercent)}% sobre ventas</span>
                  </div>
                )}
              </div>

              <div className="pt-1 flex justify-end">
                <button
                  type="button"
                  onClick={() => tenant?.id && handleUnlinkBranch(tenant.id, tenant.name)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-300 text-xs font-semibold transition-colors"
                >
                  <Unlink className="w-3.5 h-3.5" /> Desvincular este local
                </button>
              </div>
            </div>

            {/* Movimientos de esta sucursal (confirmar recepciones + solicitar/mover stock si está habilitado) */}
            <div className="lg:col-span-7 rounded-2xl bg-navy-light border border-ivory/10 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-ivory flex items-center gap-2">
                  <ArrowLeftRight className="w-4 h-4 text-gold" /> Movimientos de stock
                </h3>
                {movementsSummary.inTransitCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 text-[11px] font-bold">
                    {movementsSummary.inTransitCount} envío(s) en tránsito
                  </span>
                )}
              </div>

              {canCreateTransfer && transferBranches.length >= 2 && (
                <form
                  onSubmit={handleCreateTransfer}
                  className="rounded-xl bg-navy/50 border border-ivory/10 p-3.5 space-y-2.5"
                >
                  <p className="text-xs font-bold text-ivory">Mover stock desde / hacia este local</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <CustomSelect
                      value={transferForm.fromTenantId}
                      onChange={(v) => setTransferForm((f) => ({ ...f, fromTenantId: v, productId: '', toTenantId: v === tenant?.id ? '' : (tenant?.id ?? '') }))}
                      placeholder="Tienda origen..."
                      buttonClassName="py-2 text-xs bg-navy border-ivory/15"
                      options={transferBranches.map((b) => ({ value: b.id, label: b.name }))}
                    />
                    <CustomSelect
                      value={transferForm.toTenantId}
                      onChange={(v) => setTransferForm((f) => ({ ...f, toTenantId: v }))}
                      placeholder="Tienda destino..."
                      buttonClassName="py-2 text-xs bg-navy border-ivory/15"
                      options={transferBranches
                        .filter((b) => b.id !== transferForm.fromTenantId && (transferForm.fromTenantId === tenant?.id || b.id === tenant?.id))
                        .map((b) => ({ value: b.id, label: b.name }))}
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <div className="sm:col-span-7">
                      <CustomSelect
                        value={transferForm.productId}
                        onChange={(v) => setTransferForm((f) => ({ ...f, productId: v }))}
                        placeholder="Producto disponible en origen..."
                        buttonClassName="py-2 text-xs bg-navy border-ivory/15"
                        options={transferProducts
                          .filter((p) => !transferForm.fromTenantId || p.tenantId === transferForm.fromTenantId)
                          .map((p) => ({ value: p.id, label: `${p.name} (Stock: ${p.stock})` }))}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <input
                        type="number"
                        min="1"
                        required
                        value={transferForm.quantity}
                        onChange={(e) => setTransferForm((f) => ({ ...f, quantity: e.target.value }))}
                        className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-2.5 py-2 text-xs text-ivory tabular-nums outline-none"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <button
                        type="submit"
                        disabled={sendingTransfer || !transferForm.fromTenantId || !transferForm.toTenantId || !transferForm.productId}
                        className="w-full py-2 rounded-xl bg-gold hover:bg-gold-light text-navy font-bold text-xs disabled:opacity-45"
                      >
                        {sendingTransfer ? '...' : 'Mover'}
                      </button>
                    </div>
                  </div>
                </form>
              )}

              {loadingTransfers ? (
                <div className="flex justify-center py-8">
                  <Loader2 className="w-5 h-5 animate-spin text-gold" />
                </div>
              ) : transfers.length === 0 ? (
                <p className="text-xs text-ivory/45 text-center py-6">
                  Todavía no hay transferencias ni ventas cruzadas registradas para tu local.
                </p>
              ) : (
                <div className="rounded-xl border border-ivory/10 divide-y divide-ivory/8 max-h-[340px] overflow-y-auto">
                  {transfers.map((t) => {
                    const isCross = t.type === 'CROSS_SALE';
                    const isInTransit = t.status === 'IN_TRANSIT';
                    const isReceiver = t.toTenantId === tenant?.id;
                    return (
                      <div key={t.id} className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                isCross
                                  ? 'bg-sky-500/15 text-sky-300'
                                  : isInTransit
                                    ? 'bg-amber-500/15 text-amber-300'
                                    : 'bg-emerald-500/15 text-emerald-300'
                              }`}
                            >
                              {isCross ? 'Venta cruzada' : isInTransit ? 'En tránsito' : 'Completada'}
                            </span>
                            <span className="font-bold text-ivory truncate">{t.productName}</span>
                            <span className="text-gold font-extrabold tabular-nums">×{t.quantity}</span>
                          </div>
                          <p className="text-[11px] text-ivory/55 mt-0.5 truncate">
                            {isCross
                              ? `${t.toTenantName} vendió stock de ${t.fromTenantName}`
                              : `${t.fromTenantName} → ${t.toTenantName}`}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {isInTransit && isReceiver && (
                            <button
                              type="button"
                              disabled={handlingTransferId === t.id}
                              onClick={() => handleConfirmTransfer(t.id)}
                              className="px-2.5 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-navy font-bold text-[10px]"
                            >
                              Confirmar recepción
                            </button>
                          )}
                          <span className="text-[10px] text-ivory/40 tabular-nums">
                            {new Date(t.createdAt).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' })}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* ── PANEL CORPORATIVO CENTRAL (HQ) ── */
        <>
          {/* Solicitudes pendientes de aprobación */}
          {pendingRequests.length > 0 && (
            <div className="rounded-2xl bg-amber-500/10 border border-amber-500/35 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-amber-200 flex items-center gap-2">
                  <UserCheck className="w-4 h-4 text-amber-400" />
                  Solicitudes pendientes de aprobación ({pendingRequests.length})
                </h3>
                <span className="text-[11px] text-amber-200/70">
                  Ninguna tienda ve tu inventario hasta que la apruebes
                </span>
              </div>
              <div className="divide-y divide-amber-500/15 rounded-xl bg-navy/60 border border-amber-500/20">
                {pendingRequests.map((req) => (
                  <div key={req.id} className="p-3.5 flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-ivory">{req.name}</span>
                        {req.branchCode && (
                          <span className="px-1.5 py-0.5 rounded bg-white/5 text-ivory/65 font-mono text-[10px]">
                            {req.branchCode}
                          </span>
                        )}
                        {req.subscriptionPlan && (
                          <span className="px-1.5 py-0.5 rounded bg-gold/15 text-gold text-[10px] font-bold">
                            Plan {req.subscriptionPlan}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-ivory/50 mt-0.5">
                        {[req.address, req.phone].filter(Boolean).join(' · ') || `Slug: ${req.slug}`}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={processingRequestId === req.id}
                        onClick={() => handleRejectRequest(req.id, req.name, false)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-300 text-xs font-semibold disabled:opacity-50"
                      >
                        <XCircle className="w-3.5 h-3.5" /> Rechazar
                      </button>
                      <button
                        type="button"
                        disabled={processingRequestId === req.id}
                        onClick={() => handleApproveRequest(req.id, req.name)}
                        className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-navy text-xs font-bold disabled:opacity-50"
                      >
                        {processingRequestId === req.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        )}
                        Aprobar ingreso
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
          {/* KPIs consolidados */}
          {totals && (
            <div className={`grid grid-cols-2 ${isFranchiseMode ? 'lg:grid-cols-5' : 'lg:grid-cols-4'} gap-2.5 sm:gap-3`}>
              <div className="rounded-2xl bg-navy-light border border-ivory/10 p-3 sm:p-4">
                <p className="text-[11px] text-ivory/50 flex items-center gap-1.5">
                  <Store className="w-3.5 h-3.5 text-gold shrink-0" /> <span className="truncate">Locales en red</span>
                </p>
                <p className="text-xl sm:text-2xl font-extrabold text-ivory mt-1 tabular-nums">{totals.branchCount}</p>
                <p className="text-[11px] text-emerald-400 mt-0.5 truncate">{totals.openRegisters} caja(s) abierta(s) hoy</p>
              </div>
              <div className="rounded-2xl bg-navy-light border border-ivory/10 p-3 sm:p-4">
                <p className="text-[11px] text-ivory/50 flex items-center gap-1.5">
                  <DollarSign className="w-3.5 h-3.5 text-gold shrink-0" /> <span className="truncate">Facturación ({days}d)</span>
                </p>
                <p className="text-lg sm:text-2xl font-extrabold text-ivory mt-1 tabular-nums truncate">{fmtARS(totals.revenue)}</p>
                <p className="text-[11px] text-ivory/45 mt-0.5">{totals.salesCount} tickets</p>
              </div>
              <div className="rounded-2xl bg-navy-light border border-ivory/10 p-3 sm:p-4">
                <p className="text-[11px] text-ivory/50 flex items-center gap-1.5">
                  <TrendingUp className="w-3.5 h-3.5 text-emerald-400 shrink-0" /> <span className="truncate">Resultado neto</span>
                </p>
                <p className={`text-lg sm:text-2xl font-extrabold mt-1 tabular-nums truncate ${totals.netResult >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {fmtARS(totals.netResult)}
                </p>
                <p className="text-[11px] text-ivory/45 mt-0.5 truncate">Gastos: {fmtARS(totals.expenses)}</p>
              </div>
              <div className="rounded-2xl bg-navy-light border border-ivory/10 p-3 sm:p-4">
                <p className="text-[11px] text-ivory/50 flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-gold" /> Código de vinculación
                </p>
                {franchise.inviteCode && codeSecondsLeft > 0 ? (
                  <>
                    <div className="flex items-center gap-1.5 mt-1.5">
                      <span className="text-xs font-extrabold font-mono text-gold tracking-wide truncate">
                        {franchise.inviteCode}
                      </span>
                      <button
                        type="button"
                        onClick={handleCopyInvite}
                        title="Copiar código"
                        className="p-1 rounded-md bg-white/5 hover:bg-white/10 text-ivory/70 hover:text-ivory shrink-0"
                      >
                        {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                    <p className="text-[11px] text-amber-300 font-semibold mt-0.5 tabular-nums flex items-center gap-1">
                      <Clock className="w-3 h-3" /> Vence en {formatCountdown(codeSecondsLeft)} · 1 uso
                    </p>
                  </>
                ) : (
                  <div className="mt-2">
                    <button
                      type="button"
                      disabled={regenerating}
                      onClick={handleRegenerateCode}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-gold/15 hover:bg-gold/25 border border-gold/35 text-gold text-[11px] font-bold"
                    >
                      {regenerating ? <Loader2 className="w-3 h-3 animate-spin" /> : <KeyRound className="w-3 h-3" />}
                      Generar (2 min)
                    </button>
                    <p className="text-[10px] text-ivory/40 mt-1">1 solo uso · requiere aprobación</p>
                  </div>
                )}
              </div>
              {isFranchiseMode && (
                <div className="rounded-2xl bg-navy-light border border-gold/25 p-4">
                  <p className="text-[11px] text-ivory/50 flex items-center gap-1.5">
                    <Percent className="w-3.5 h-3.5 text-gold" /> Regalías ({Number(franchise.royaltyPercent)}%)
                  </p>
                  <p className="text-2xl font-extrabold text-gold mt-1 tabular-nums">{fmtARS(totals.totalRoyalties)}</p>
                  <p className="text-[11px] text-ivory/45 mt-0.5">Últimos {days} días</p>
                </div>
              )}
            </div>
          )}

          {/* Contenedor con pestañas */}
          <div className="rounded-2xl bg-navy-light border border-ivory/10 overflow-hidden">
            <div className="px-4 pt-2 border-b border-ivory/10 flex items-center gap-5 overflow-x-auto">
              {([
                { id: 'branches' as const, label: `Sucursales (${branches.length})`, show: true },
                { id: 'transfers' as const, label: `Movimientos${movementsSummary.inTransitCount > 0 ? ` (${movementsSummary.inTransitCount})` : ''}`, show: true },
                { id: 'royalties' as const, label: 'Liquidación de Regalías', show: isFranchiseMode },
                { id: 'policies' as const, label: 'Políticas y Código', show: true },
              ].filter((t) => t.show)).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`pb-2.5 text-xs font-bold border-b-2 whitespace-nowrap transition-colors ${
                    activeTab === t.id
                      ? 'border-gold text-gold'
                      : 'border-transparent text-ivory/50 hover:text-ivory'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {activeTab === 'branches' && (
              <>
                {/* Vista móvil / tablet en tarjetas (0 scroll horizontal) */}
                <div className="xl:hidden divide-y divide-ivory/10">
                  {branches.map((b) => (
                    <div key={`mob-${b.id}`} className="p-3.5 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-sm font-bold text-ivory">{b.name}</span>
                            {b.isHeadquarters ? (
                              <span className="px-1.5 py-0.5 rounded bg-gold/15 text-gold text-[10px] font-bold whitespace-nowrap">Central</span>
                            ) : b.branchCode ? (
                              <span className="px-1.5 py-0.5 rounded bg-white/5 text-ivory/65 font-mono text-[10px] whitespace-nowrap">
                                {b.branchCode}
                              </span>
                            ) : null}
                          </div>
                          {b.address && <p className="text-[11px] text-ivory/45 truncate mt-0.5">{b.address}</p>}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap ${
                              b.subscriptionActive ? 'bg-emerald-500/15 text-emerald-400' : 'bg-rose-500/15 text-rose-400'
                            }`}
                          >
                            {b.subscriptionActive ? b.subscriptionPlan || 'Activa' : 'Inactiva'}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap ${
                              b.openRegisters > 0 ? 'bg-emerald-500/15 text-emerald-400' : 'bg-white/5 text-ivory/45'
                            }`}
                          >
                            {b.openRegisters > 0 ? `${b.openRegisters} abierta` : 'Cerrada'}
                          </span>
                        </div>
                      </div>

                      <div className={`grid ${isFranchiseMode ? 'grid-cols-3' : 'grid-cols-2'} gap-2 pt-2 border-t border-ivory/8`}>
                        <div>
                          <p className="text-[10px] text-ivory/45">Ventas ({days}d)</p>
                          <p className="text-sm font-bold text-ivory tabular-nums">{fmtARS(b.revenue)}</p>
                          <p className="text-[10px] text-ivory/40">{b.salesCount} tkt</p>
                        </div>
                        <div>
                          <p className="text-[10px] text-ivory/45">Resultado</p>
                          <p className={`text-sm font-bold tabular-nums ${b.netResult >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                            {fmtARS(b.netResult)}
                          </p>
                        </div>
                        {isFranchiseMode && (
                          <div>
                            <p className="text-[10px] text-ivory/45">Regalías</p>
                            <p className="text-sm font-bold text-gold tabular-nums">
                              {b.isHeadquarters ? '—' : fmtARS(b.royaltyDue)}
                            </p>
                          </div>
                        )}
                      </div>

                      {!b.isHeadquarters && (
                        <div className="flex items-center justify-end gap-2 pt-1">
                          <button
                            type="button"
                            disabled={switchingId === b.id}
                            onClick={() => handleSwitchBranch(b.id)}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-gold/15 hover:bg-gold/25 border border-gold/30 text-gold text-xs font-bold disabled:opacity-50"
                          >
                            {switchingId === b.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <LogIn className="w-3.5 h-3.5" />}
                            Entrar a operar
                          </button>
                          <button
                            type="button"
                            onClick={() => handleUnlinkBranch(b.id, b.name)}
                            title="Desvincular sucursal"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-rose-500/15 text-ivory/60 hover:text-rose-300 text-xs"
                          >
                            <Unlink className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                {/* Vista escritorio en tabla (xl+) */}
                <div className="hidden xl:block overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-ivory/10 text-ivory/45 text-left">
                      <th className="px-4 py-3 font-semibold">Sucursal</th>
                      <th className="px-3 py-3 font-semibold">Suscripción</th>
                      <th className="px-3 py-3 font-semibold text-center">Cajas</th>
                      <th className="px-3 py-3 font-semibold text-right">Ventas ({days}d)</th>
                      <th className="px-3 py-3 font-semibold text-right">Resultado</th>
                      {isFranchiseMode && <th className="px-3 py-3 font-semibold text-right">Regalías</th>}
                      <th className="px-4 py-3 font-semibold text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ivory/8">
                    {branches.map((b) => (
                      <tr key={b.id} className="hover:bg-white/[0.02]">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-ivory">{b.name}</span>
                            {b.isHeadquarters ? (
                              <span className="px-1.5 py-0.5 rounded bg-gold/15 text-gold text-[10px] font-bold whitespace-nowrap">Central</span>
                            ) : b.branchCode ? (
                              <span className="px-1.5 py-0.5 rounded bg-white/5 text-ivory/60 font-mono text-[10px] whitespace-nowrap">
                                {b.branchCode}
                              </span>
                            ) : null}
                          </div>
                          {b.address && <p className="text-[11px] text-ivory/40 truncate max-w-xs">{b.address}</p>}
                        </td>
                        <td className="px-3 py-3">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              b.subscriptionActive
                                ? 'bg-emerald-500/15 text-emerald-400'
                                : 'bg-rose-500/15 text-rose-400'
                            }`}
                          >
                            {b.subscriptionActive ? b.subscriptionPlan || 'Activa' : 'Inactiva'}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-center">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              b.openRegisters > 0 ? 'bg-emerald-500/15 text-emerald-400' : 'bg-white/5 text-ivory/40'
                            }`}
                          >
                            {b.openRegisters > 0 ? `${b.openRegisters} abierta` : 'Cerrada'}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-right font-bold text-ivory tabular-nums">
                          {fmtARS(b.revenue)}
                          <span className="block text-[10px] font-normal text-ivory/40">{b.salesCount} tkt</span>
                        </td>
                        <td className={`px-3 py-3 text-right font-semibold tabular-nums ${b.netResult >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {fmtARS(b.netResult)}
                        </td>
                        {isFranchiseMode && (
                          <td className="px-3 py-3 text-right font-bold text-gold tabular-nums">
                            {b.isHeadquarters ? '—' : fmtARS(b.royaltyDue)}
                          </td>
                        )}
                        <td className="px-4 py-3 text-right">
                          {!b.isHeadquarters && (
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                disabled={switchingId === b.id}
                                onClick={() => handleSwitchBranch(b.id)}
                                title="Entrar a operar esta sucursal en 1 clic"
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-gold/15 hover:bg-gold/25 border border-gold/30 text-gold text-[11px] font-bold transition-colors disabled:opacity-50"
                              >
                                {switchingId === b.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <LogIn className="w-3 h-3" />}
                                Entrar
                              </button>
                              <button
                                type="button"
                                onClick={() => handleUnlinkBranch(b.id, b.name)}
                                title="Desvincular sucursal"
                                className="p-1.5 rounded-lg bg-white/5 hover:bg-rose-500/15 text-ivory/50 hover:text-rose-300 transition-colors"
                              >
                                <Unlink className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              </>
            )}

            {activeTab === 'royalties' && isFranchiseMode && (
              <div className="p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-bold text-ivory">Liquidación mensual de regalías ({Number(franchise.royaltyPercent)}%)</p>
                    <p className="text-[11px] text-ivory/50">Controlá qué sucursales ya abonaron las regalías del mes seleccionado.</p>
                  </div>
                  <div className="w-44">
                    <CustomSelect
                      value={royaltyPeriod}
                      onChange={setRoyaltyPeriod}
                      options={Array.from({ length: 18 }, (_, i) => {
                        const d = new Date();
                        d.setDate(1);
                        d.setMonth(d.getMonth() - i);
                        const val = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
                        const lbl = d.toLocaleDateString('es-AR', { month: 'long', year: 'numeric' });
                        return { value: val, label: lbl.charAt(0).toUpperCase() + lbl.slice(1) };
                      })}
                      buttonClassName="!py-1.5 !px-3 !text-xs !rounded-xl"
                    />
                  </div>
                </div>

                {loadingRoyalties ? (
                  <div className="flex justify-center py-10">
                    <Loader2 className="w-5 h-5 animate-spin text-gold" />
                  </div>
                ) : royaltyRows.length === 0 ? (
                  <p className="text-xs text-ivory/45 text-center py-8">
                    Todavía no hay sucursales vinculadas para liquidar regalías.
                  </p>
                ) : (
                  <div className="rounded-xl border border-ivory/10 overflow-hidden">
                    <div className="md:hidden divide-y divide-ivory/10">
                      {royaltyRows.map((r) => (
                        <div key={`mob-${r.branchTenantId}`} className="p-3.5 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="font-bold text-xs text-ivory truncate">{r.branchName}</span>
                              {r.branchCode && (
                                <span className="px-1.5 py-0.5 rounded bg-white/5 text-ivory/55 font-mono text-[10px] whitespace-nowrap">
                                  {r.branchCode}
                                </span>
                              )}
                            </div>
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${r.status === 'PAID' ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/15 text-amber-300'}`}>
                              {r.status === 'PAID' ? 'Pagada' : 'Pendiente'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-xs pt-1 border-t border-ivory/8">
                            <div>
                              <span className="text-[10px] text-ivory/45 block">Ventas del mes ({r.salesCount})</span>
                              <span className="font-semibold text-ivory/80 tabular-nums">{fmtARS(r.liveRevenue)}</span>
                            </div>
                            <div className="text-right">
                              <span className="text-[10px] text-ivory/45 block">Regalía</span>
                              <span className="font-extrabold text-gold tabular-nums">{fmtARS(r.amount)}</span>
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={settlingId === r.branchTenantId}
                            onClick={() => handleToggleRoyaltyStatus(r)}
                            className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors disabled:opacity-50 ${
                              r.status === 'PAID'
                                ? 'bg-white/5 text-ivory/70 border border-ivory/15'
                                : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                            }`}
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {r.status === 'PAID' ? 'Pasar a pendiente' : 'Marcar pagada'}
                          </button>
                        </div>
                      ))}
                    </div>
                    <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-ivory/10 bg-navy/50 text-ivory/45 text-left">
                          <th className="px-3.5 py-2.5 font-semibold">Sucursal</th>
                          <th className="px-3 py-2.5 font-semibold text-right">Ventas del mes</th>
                          <th className="px-3 py-2.5 font-semibold text-right">Regalía</th>
                          <th className="px-3 py-2.5 font-semibold text-center">Estado</th>
                          <th className="px-3.5 py-2.5 font-semibold text-right">Acción</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-ivory/8">
                        {royaltyRows.map((r) => (
                          <tr key={r.branchTenantId} className="hover:bg-white/[0.02]">
                            <td className="px-3.5 py-2.5 font-bold text-ivory">
                              {r.branchName}
                              {r.branchCode && (
                                <span className="ml-2 px-1.5 py-0.5 rounded bg-white/5 text-ivory/55 font-mono text-[10px]">
                                  {r.branchCode}
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums text-ivory/80">
                              {fmtARS(r.liveRevenue)}
                              <span className="block text-[10px] text-ivory/40">{r.salesCount} ventas</span>
                            </td>
                            <td className="px-3 py-2.5 text-right font-extrabold text-gold tabular-nums">
                              {fmtARS(r.amount)}
                            </td>
                            <td className="px-3 py-2.5 text-center">
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                  r.status === 'PAID'
                                    ? 'bg-emerald-500/15 text-emerald-400'
                                    : 'bg-amber-500/15 text-amber-300'
                                }`}
                              >
                                {r.status === 'PAID' ? 'Pagada' : 'Pendiente'}
                              </span>
                            </td>
                            <td className="px-3.5 py-2.5 text-right">
                              <button
                                type="button"
                                disabled={settlingId === r.branchTenantId}
                                onClick={() => handleToggleRoyaltyStatus(r)}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors disabled:opacity-50 ${
                                  r.status === 'PAID'
                                    ? 'bg-white/5 hover:bg-white/10 text-ivory/70 border border-ivory/15'
                                    : 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30'
                                }`}
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                {r.status === 'PAID' ? 'Pasar a pendiente' : 'Marcar pagada'}
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    </div>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'transfers' && (
              <div className="p-4 space-y-4">
                {/* Resumen rápido de movimientos */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="rounded-xl bg-navy/60 border border-ivory/10 p-3">
                    <p className="text-[11px] text-ivory/50">Transferencias</p>
                    <p className="text-lg font-extrabold text-ivory tabular-nums mt-0.5">{movementsSummary.totalTransfers}</p>
                  </div>
                  <div className="rounded-xl bg-navy/60 border border-amber-500/25 p-3">
                    <p className="text-[11px] text-amber-200/75">En tránsito</p>
                    <p className="text-lg font-extrabold text-amber-300 tabular-nums mt-0.5">{movementsSummary.inTransitCount}</p>
                  </div>
                  <div className="rounded-xl bg-navy/60 border border-sky-500/25 p-3">
                    <p className="text-[11px] text-sky-200/75">Ventas cruzadas</p>
                    <p className="text-lg font-extrabold text-sky-300 tabular-nums mt-0.5">
                      {movementsSummary.crossSalesCount}{' '}
                      <span className="text-xs font-semibold text-ivory/50">({movementsSummary.crossSalesUnits} u.)</span>
                    </p>
                  </div>
                  <div className="rounded-xl bg-navy/60 border border-emerald-500/25 p-3">
                    <p className="text-[11px] text-emerald-200/75">Monto cruzado</p>
                    <p className="text-lg font-extrabold text-emerald-300 tabular-nums mt-0.5">{fmtARS(movementsSummary.crossSalesAmount)}</p>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                  {/* Formulario de movimiento entre cualquier par de tiendas */}
                  <form
                    onSubmit={handleCreateTransfer}
                    className="lg:col-span-5 rounded-xl bg-navy/50 border border-ivory/10 p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-ivory flex items-center gap-1.5">
                        <ArrowLeftRight className="w-3.5 h-3.5 text-gold" /> Mover stock entre tiendas
                      </p>
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-white/5 text-ivory/60">
                        {franchise.requireTransferConfirmation ? 'Con confirmación' : 'Directa'}
                      </span>
                    </div>
                    {transferBranches.length < 2 ? (
                      <p className="text-xs text-ivory/45 py-4">
                        Vinculá al menos una sucursal aprobada para mover stock entre tiendas.
                      </p>
                    ) : (
                      <>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[11px] text-ivory/55 mb-1">Tienda origen *</label>
                            <CustomSelect
                              value={transferForm.fromTenantId}
                              onChange={(v) => setTransferForm((f) => ({ ...f, fromTenantId: v, productId: '', toTenantId: f.toTenantId === v ? '' : f.toTenantId }))}
                              placeholder="Elegir origen..."
                              buttonClassName="py-2 text-xs bg-navy border-ivory/15"
                              options={transferBranches.map((b) => ({
                                value: b.id,
                                label: b.name,
                              }))}
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-ivory/55 mb-1">Tienda destino *</label>
                            <CustomSelect
                              value={transferForm.toTenantId}
                              onChange={(v) => setTransferForm((f) => ({ ...f, toTenantId: v }))}
                              placeholder="Elegir destino..."
                              buttonClassName="py-2 text-xs bg-navy border-ivory/15"
                              options={transferBranches
                                .filter((b) => b.id !== transferForm.fromTenantId)
                                .map((b) => ({
                                  value: b.id,
                                  label: b.name,
                                }))}
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block text-[11px] text-ivory/55 mb-1">Producto disponible en origen *</label>
                          <CustomSelect
                            value={transferForm.productId}
                            onChange={(v) => setTransferForm((f) => ({ ...f, productId: v }))}
                            placeholder="Elegir producto..."
                            buttonClassName="py-2 text-xs bg-navy border-ivory/15"
                            options={transferProducts
                              .filter((p) => !transferForm.fromTenantId || p.tenantId === transferForm.fromTenantId)
                              .map((p) => ({
                                value: p.id,
                                label: `${p.name} (Stock: ${p.stock})`,
                              }))}
                          />
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                          <div>
                            <label className="block text-[11px] text-ivory/55 mb-1">Cantidad *</label>
                            <input
                              type="number"
                              min="1"
                              required
                              value={transferForm.quantity}
                              onChange={(e) => setTransferForm((f) => ({ ...f, quantity: e.target.value }))}
                              className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-1.5 text-xs text-ivory tabular-nums outline-none"
                            />
                          </div>
                          <div className="col-span-2">
                            <label className="block text-[11px] text-ivory/55 mb-1">Nota / Remito (opcional)</label>
                            <input
                              type="text"
                              value={transferForm.notes}
                              onChange={(e) => setTransferForm((f) => ({ ...f, notes: e.target.value }))}
                              placeholder="Ej: Reposición semanal"
                              className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-1.5 text-xs text-ivory outline-none"
                            />
                          </div>
                        </div>
                        <button
                          type="submit"
                          disabled={sendingTransfer || !transferForm.fromTenantId || !transferForm.toTenantId || !transferForm.productId}
                          className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy font-bold text-xs disabled:opacity-45 transition-colors"
                        >
                          {sendingTransfer ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                          {franchise.requireTransferConfirmation ? 'Despachar (En tránsito)' : 'Transferir stock ahora'}
                        </button>
                      </>
                    )}
                  </form>

                  {/* Historial unificado de movimientos */}
                  <div className="lg:col-span-7 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-bold text-ivory">Historial de movimientos</p>
                      <div className="flex flex-wrap items-center gap-1">
                        {([
                          { id: 'ALL' as const, label: 'Todos' },
                          { id: 'TRANSFER' as const, label: 'Transferencias' },
                          { id: 'CROSS_SALE' as const, label: 'Ventas cruzadas' },
                          { id: 'IN_TRANSIT' as const, label: 'En tránsito' },
                        ]).map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => setMovementFilter(f.id)}
                            className={`px-2 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                              movementFilter === f.id
                                ? 'bg-gold/15 border-gold text-gold'
                                : 'bg-navy/50 border-ivory/10 text-ivory/55 hover:text-ivory'
                            }`}
                          >
                            {f.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {loadingTransfers ? (
                      <div className="flex justify-center py-10">
                        <Loader2 className="w-5 h-5 animate-spin text-gold" />
                      </div>
                    ) : (() => {
                      const filteredMovements = transfers.filter((t) => {
                        if (movementFilter === 'ALL') return true;
                        if (movementFilter === 'IN_TRANSIT') return t.status === 'IN_TRANSIT';
                        if (movementFilter === 'CROSS_SALE') return t.type === 'CROSS_SALE';
                        return t.type !== 'CROSS_SALE';
                      });
                      if (filteredMovements.length === 0) {
                        return (
                          <div className="rounded-xl bg-navy/40 border border-ivory/10 p-6 text-center text-xs text-ivory/45">
                            No hay movimientos registrados para este filtro todavía.
                          </div>
                        );
                      }
                      return (
                        <div className="rounded-xl border border-ivory/10 divide-y divide-ivory/8 max-h-[380px] overflow-y-auto">
                          {filteredMovements.map((t) => {
                            const isCross = t.type === 'CROSS_SALE';
                            const isInTransit = t.status === 'IN_TRANSIT';
                            const isCancelled = t.status === 'CANCELLED';
                            return (
                              <div key={t.id} className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span
                                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                        isCross
                                          ? 'bg-sky-500/15 text-sky-300'
                                          : isInTransit
                                            ? 'bg-amber-500/15 text-amber-300'
                                            : isCancelled
                                              ? 'bg-rose-500/15 text-rose-300'
                                              : 'bg-emerald-500/15 text-emerald-300'
                                      }`}
                                    >
                                      {isCross ? 'Venta cruzada' : isInTransit ? 'En tránsito' : isCancelled ? 'Cancelada' : 'Transferencia'}
                                    </span>
                                    <span className="font-bold text-ivory truncate">{t.productName}</span>
                                    <span className="text-gold font-extrabold tabular-nums">×{t.quantity}</span>
                                    {typeof t.amount === 'number' && t.amount > 0 && (
                                      <span className="text-emerald-300 font-bold tabular-nums">{fmtARS(t.amount)}</span>
                                    )}
                                  </div>
                                  <p className="text-[11px] text-ivory/55 mt-0.5 truncate">
                                    {isCross
                                      ? `${t.toTenantName} vendió stock de ${t.fromTenantName}`
                                      : `${t.fromTenantName} → ${t.toTenantName}`}
                                    {t.notes ? ` · ${t.notes}` : ''}
                                  </p>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  {isInTransit && (
                                    <>
                                      <button
                                        type="button"
                                        disabled={handlingTransferId === t.id}
                                        onClick={() => handleConfirmTransfer(t.id)}
                                        className="px-2 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-navy font-bold text-[10px] disabled:opacity-50"
                                      >
                                        Confirmar recepción
                                      </button>
                                      <button
                                        type="button"
                                        disabled={handlingTransferId === t.id}
                                        onClick={() => handleCancelTransfer(t.id)}
                                        className="px-2 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 font-semibold text-[10px] disabled:opacity-50"
                                      >
                                        Cancelar
                                      </button>
                                    </>
                                  )}
                                  <span className="text-[10px] text-ivory/40 tabular-nums">
                                    {new Date(t.createdAt).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      );
                    })()}
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'policies' && (
              <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Nombre de la red / central (ocupa todo el ancho) */}
                <div className="md:col-span-2 p-4 rounded-xl bg-navy/50 border border-ivory/10 space-y-2">
                  <div>
                    <p className="text-xs font-bold text-ivory">Nombre de tu central o red</p>
                    <p className="text-[11px] text-ivory/50 mt-0.5">
                      Identifica a tu red en el panel de Franquicias y solicitudes de ingreso. En Inventario y POS cada producto muestra el nombre de su tienda dueña.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <input
                      value={nameDraft}
                      onChange={(e) => setNameDraft(e.target.value)}
                      maxLength={100}
                      placeholder="Ej: Depósito Central, Ferretería Centro..."
                      className="flex-1 min-w-[220px] bg-navy border border-ivory/15 focus:border-gold rounded-lg px-3 py-1.5 text-xs text-ivory outline-none"
                    />
                    <button
                      type="button"
                      disabled={savingPolicy || nameDraft.trim().length < 2 || nameDraft.trim() === franchise.name}
                      onClick={() => handleUpdateSettings({ name: nameDraft.trim() })}
                      className="px-3.5 py-1.5 rounded-lg bg-gold hover:bg-gold-light text-navy font-bold text-xs disabled:opacity-45"
                    >
                      Guardar nombre
                    </button>
                  </div>
                </div>

                {/* 5 Políticas configurables de inventario compartido y movimientos */}
                <div className="md:col-span-2 p-4 rounded-xl bg-navy/50 border border-ivory/10 space-y-3">
                  <div>
                    <p className="text-xs font-bold text-ivory">Reglas de inventario compartido y movimientos</p>
                    <p className="text-[11px] text-ivory/50 mt-0.5">
                      Configurá cómo interactúan las tiendas conectadas. Cada cambio aplica en tiempo real en toda la red.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {([
                      {
                        key: 'shareInventoryBetweenStores' as const,
                        title: 'Compartir inventario entre tiendas',
                        desc: 'Las tiendas aprobadas ven en vivo los productos y stock real de las demás.',
                        value: franchise.shareInventoryBetweenStores !== false,
                      },
                      {
                        key: 'allowCrossBranchPosSales' as const,
                        title: 'Permitir vender stock de otra tienda en POS',
                        desc: 'Si está activo, cobra directo y registra Venta Cruzada; si no, lo manda a Pedidos.',
                        value: franchise.allowCrossBranchPosSales !== false,
                      },
                      {
                        key: 'allowBranchStockTransfers' as const,
                        title: 'Permitir que sucursales muevan stock',
                        desc: 'Habilita a las tiendas vinculadas a iniciar transferencias desde/hacia su local.',
                        value: Boolean(franchise.allowBranchStockTransfers),
                      },
                      {
                        key: 'requireTransferConfirmation' as const,
                        title: 'Confirmar recepción en transferencias',
                        desc: 'Los envíos quedan "En tránsito" hasta que el destino confirme la llegada.',
                        value: Boolean(franchise.requireTransferConfirmation),
                      },
                      {
                        key: 'shareInventoryInOnlineStore' as const,
                        title: 'Incluir stock compartido en Tienda Online',
                        desc: 'Transparente para el cliente (suma stock); en Pedidos avisa qué traer de otra tienda.',
                        value: Boolean(franchise.shareInventoryInOnlineStore),
                      },
                    ]).map((pol) => (
                      <div
                        key={pol.key}
                        className="flex items-center justify-between gap-3 p-3 rounded-xl bg-navy border border-ivory/10"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-ivory">{pol.title}</p>
                          <p className="text-[11px] text-ivory/50 mt-0.5 leading-snug">{pol.desc}</p>
                        </div>
                        <button
                          type="button"
                          disabled={savingPolicy}
                          onClick={() => handleUpdateSettings({ [pol.key]: !pol.value })}
                          className={`px-3 py-1.5 rounded-lg text-[11px] font-bold shrink-0 border transition-colors ${
                            pol.value
                              ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                              : 'bg-white/5 border-ivory/15 text-ivory/55 hover:text-ivory'
                          }`}
                        >
                          {pol.value ? 'Activo' : 'Desactivado'}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Modo operativo y regalías */}
                <div className="space-y-3 p-4 rounded-xl bg-navy/50 border border-ivory/10">
                  <p className="text-xs font-bold text-ivory">Modo de la red</p>
                  <div className="grid grid-cols-2 gap-2">
                    {([
                      { id: 'MULTI_BRANCH' as const, label: 'Sucursales propias' },
                      { id: 'FRANCHISE' as const, label: 'Red de Franquicias' },
                    ]).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        disabled={savingPolicy}
                        onClick={() => handleUpdateSettings({ mode: m.id })}
                        className={`py-2 px-3 rounded-lg border text-xs font-semibold transition-colors ${
                          franchise.mode === m.id
                            ? 'bg-gold/15 border-gold text-gold'
                            : 'bg-navy border-ivory/15 text-ivory/60 hover:text-ivory'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  {isFranchiseMode && (
                    <div className="pt-2 flex items-end gap-2">
                      <div className="flex-1">
                        <label className="block text-[11px] text-ivory/55 mb-1">Regalías sobre facturación (%)</label>
                        <input
                          type="number"
                          min="0"
                          max="50"
                          step="0.5"
                          value={royaltyDraft}
                          onChange={(e) => setRoyaltyDraft(e.target.value)}
                          className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-lg px-3 py-1.5 text-xs text-ivory tabular-nums outline-none"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={savingPolicy}
                        onClick={() => handleUpdateSettings({ royaltyPercent: Number(royaltyDraft) || 0 })}
                        className="px-3.5 py-1.5 rounded-lg bg-gold hover:bg-gold-light text-navy font-bold text-xs"
                      >
                        Guardar
                      </button>
                    </div>
                  )}
                </div>

                {/* Control de precios y código */}
                <div className="space-y-3 p-4 rounded-xl bg-navy/50 border border-ivory/10">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold text-ivory flex items-center gap-1.5">
                        {franchise.allowBranchPriceOverride ? (
                          <Unlock className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Lock className="w-3.5 h-3.5 text-gold" />
                        )}
                        Precios del catálogo sincronizado
                      </p>
                      <p className="text-[11px] text-ivory/50 mt-0.5">
                        {franchise.allowBranchPriceOverride
                          ? 'Las sucursales pueden ajustar sus precios localmente.'
                          : `Bloqueados: solo ${franchise.name} puede modificar precios.`}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={savingPolicy}
                      onClick={() => handleUpdateSettings({ allowBranchPriceOverride: !franchise.allowBranchPriceOverride })}
                      className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-[11px] font-semibold text-ivory shrink-0"
                    >
                      {franchise.allowBranchPriceOverride ? 'Bloquear' : 'Permitir'}
                    </button>
                  </div>

                  <div className="pt-3 border-t border-ivory/10 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-[11px] text-ivory/50">Código temporal de vinculación (2 min · 1 solo uso)</p>
                      {franchise.inviteCode && codeSecondsLeft > 0 ? (
                        <p className="text-sm font-extrabold font-mono text-gold">
                          {franchise.inviteCode}{' '}
                          <span className="text-[11px] font-semibold text-amber-300 tabular-nums">
                            ({formatCountdown(codeSecondsLeft)})
                          </span>
                        </p>
                      ) : (
                        <p className="text-xs text-ivory/40">Sin código activo — generá uno cuando sumes un local</p>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      {franchise.inviteCode && codeSecondsLeft > 0 && (
                        <button
                          type="button"
                          onClick={handleCopyInvite}
                          className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-[11px] text-ivory"
                        >
                          Copiar
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={regenerating}
                        onClick={handleRegenerateCode}
                        className="px-2.5 py-1.5 rounded-lg bg-gold hover:bg-gold-light text-navy font-bold text-[11px]"
                      >
                        {regenerating ? 'Generando...' : 'Generar código'}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {/* Modal: Vincular nueva sucursal con código */}
      {inviteModal && franchise && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-navy-light border border-ivory/15 p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-ivory flex items-center gap-2">
                <Link2 className="w-4 h-4 text-gold" /> Vincular una sucursal
              </h3>
              <button
                type="button"
                onClick={() => setInviteModal(false)}
                className="p-1 rounded-lg text-ivory/50 hover:text-ivory"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-ivory/60 leading-relaxed">
              Generá un código de seguridad de <strong>16 caracteres</strong> (válido por <strong>2 minutos</strong> y <strong>1 solo uso</strong>). Cuando la otra tienda lo ingrese, te aparecerá una solicitud para que apruebes su ingreso.
            </p>

            {franchise.inviteCode && codeSecondsLeft > 0 ? (
              <div className="rounded-xl bg-navy border border-gold/30 p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-base sm:text-lg font-extrabold font-mono text-gold tracking-wider">
                    {franchise.inviteCode}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyInvite}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gold hover:bg-gold-light text-navy font-bold text-xs shrink-0"
                  >
                    {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedCode ? 'Copiado' : 'Copiar'}
                  </button>
                </div>
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-amber-300 font-semibold tabular-nums flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" /> Expira en {formatCountdown(codeSecondsLeft)}
                  </span>
                  <button
                    type="button"
                    disabled={regenerating}
                    onClick={handleRegenerateCode}
                    className="text-ivory/60 hover:text-ivory underline"
                  >
                    Generar otro
                  </button>
                </div>
              </div>
            ) : (
              <div className="rounded-xl bg-navy border border-ivory/15 p-4 text-center space-y-2.5">
                <p className="text-xs text-ivory/55">
                  No hay un código activo en este momento.
                </p>
                <button
                  type="button"
                  disabled={regenerating}
                  onClick={handleRegenerateCode}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy font-bold text-xs disabled:opacity-50"
                >
                  {regenerating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <KeyRound className="w-3.5 h-3.5" />}
                  Generar código de vinculación (2 min)
                </button>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-ivory/10 text-xs">
              <span className="text-ivory/50">¿El local todavía no tiene cuenta?</span>
              <a
                href="/#planes"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-gold hover:underline"
              >
                Contratar plan <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
