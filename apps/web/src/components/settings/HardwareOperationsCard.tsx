'use client';

import { confirmDialog } from '@/components/ui/ConfirmDialog';

import { useState, useEffect, useRef } from 'react';
import {
  Wallet, Monitor, Scale, Plus, ChefHat, QrCode, Printer,
  Save, Loader2, ExternalLink, Trash2, CheckCircle2, Info, DollarSign, RefreshCw, Globe, Gauge, X, ChevronRight, SlidersHorizontal, Users,
} from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { normalizePlanKey, PLAN_TIER_RANK } from '@/lib/plan-catalog';
import { openCashDrawerWebUsb } from '@/lib/ticket-printer';
import { parseScaleBarcode } from '@/lib/scale-parser';
import OfflineDeviceCard from './OfflineDeviceCard';
import LoyaltySettingsCard, { type LoyaltySettingsCardHandle } from './LoyaltySettingsCard';
import {
  detectLegacyDevice,
  getPerfModePreference,
  setPerfModePreference,
  type PerfModePreference,
} from '@/lib/perf-mode';

interface KitchenSector {
  id: string;
  name: string;
  categoryIds: string[];
  autoPrint?: boolean;
}

interface HardwareOperationsCardProps {
  mode?: 'hardware' | 'pos' | 'all';
  onOpenWizard?: () => void;
}

export default function HardwareOperationsCard({ mode = 'all', onOpenWizard }: HardwareOperationsCardProps) {
  const showHardware = mode === 'hardware' || mode === 'all';
  const showPos = mode === 'pos' || mode === 'all';
  const { tenant, subscription, refreshSession } = useAuth();
  const tierRank = PLAN_TIER_RANK[normalizePlanKey(subscription?.plan)];
  const canCashDrawer = Boolean(
    subscription?.hasPOS ||
    subscription?.hasCashRegister ||
    subscription?.hasOnlineOrders ||
    subscription?.plan === 'CUSTOM',
  );
  const canPlusOps = tierRank >= 2;
  const canMpPoint = Boolean(subscription?.hasPaymentGateway || tierRank >= 3);

  const [cashDrawerEnabled, setCashDrawerEnabled] = useState(Boolean(tenant?.cashDrawerEnabled));
  const [cashDrawerAutoOpen, setCashDrawerAutoOpen] = useState(tenant?.cashDrawerAutoOpen !== false);
  const [customerDisplayEnabled, setCustomerDisplayEnabled] = useState(Boolean(tenant?.customerDisplayEnabled));
  const [weighingScaleEnabled, setWeighingScaleEnabled] = useState(Boolean(tenant?.weighingScaleEnabled));
  const [modifiersEnabled, setModifiersEnabled] = useState(Boolean(tenant?.modifiersEnabled));
  const [recipesEnabled, setRecipesEnabled] = useState(Boolean(tenant?.recipesEnabled));
  const [allowNegativeRecipeStock, setAllowNegativeRecipeStock] = useState(tenant?.allowNegativeRecipeStock !== false);
  const [mpPointEnabled, setMpPointEnabled] = useState(Boolean(tenant?.mpPointEnabled));
  const [mpPosId, setMpPosId] = useState(tenant?.mpPosId ?? '');
  const [mpStoreId, setMpStoreId] = useState(tenant?.mpStoreId ?? '');
  const [mpStatus, setMpStatus] = useState<{
    oauthConfigured: boolean;
    connected: boolean;
    mpAccountEmail: string | null;
    mpUserId: string | null;
    mpStoreId: string | null;
    mpPosId: string | null;
  } | null>(null);
  const [mpConnecting, setMpConnecting] = useState(false);
  const [mpDisconnecting, setMpDisconnecting] = useState(false);
  const canClientTracking = Boolean(subscription?.hasCRM);
  const [clientTrackingEnabled, setClientTrackingEnabled] = useState(
    Boolean(subscription?.hasCRM && !(tenant?.disabledModules ?? []).includes('hasCRM')),
  );
  const [activePosModal, setActivePosModal] = useState<
    'scale' | 'modifiers' | 'recipes' | 'mp' | 'sectors' | 'currency' | 'clients' | null
  >(null);
  const [multiCurrencyEnabled, setMultiCurrencyEnabled] = useState(Boolean(tenant?.multiCurrencyEnabled));
  const [usdRateMode, setUsdRateMode] = useState<'BLUE_VENTA' | 'OFICIAL_VENTA' | 'MEP_VENTA' | 'MANUAL'>(
    (tenant?.usdRateMode as any) || 'BLUE_VENTA',
  );
  const [usdRateInput, setUsdRateInput] = useState(tenant?.usdRateValue ? String(Number(tenant.usdRateValue)) : '');
  const [eurRateInput, setEurRateInput] = useState(tenant?.eurRateValue ? String(Number(tenant.eurRateValue)) : '');
  const [currencyRoundTo, setCurrencyRoundTo] = useState<number>(tenant?.currencyRoundTo ?? 100);
  const [publicCurrencySwitcher, setPublicCurrencySwitcher] = useState(Boolean(tenant?.publicCurrencySwitcher));
  const [syncingCurrency, setSyncingCurrency] = useState(false);
  const [sectors, setSectors] = useState<KitchenSector[]>(
    Array.isArray(tenant?.kitchenSectorsConfig) ? tenant.kitchenSectorsConfig : [],
  );
  const [newSectorName, setNewSectorName] = useState('');
  const [testBarcode, setTestBarcode] = useState('2000123002504');
  const loyaltyRef = useRef<LoyaltySettingsCardHandle | null>(null);
  const [saving, setSaving] = useState(false);
  const [togglingKey, setTogglingKey] = useState<string | null>(null);
  const [testingDrawer, setTestingDrawer] = useState(false);
  const [perfPref, setPerfPref] = useState<PerfModePreference>(() => getPerfModePreference());
  const legacyInfo = detectLegacyDevice();

  useEffect(() => {
    if (!tenant) return;
    setCashDrawerEnabled(Boolean(tenant.cashDrawerEnabled));
    setCashDrawerAutoOpen(tenant.cashDrawerAutoOpen !== false);
    setCustomerDisplayEnabled(Boolean(tenant.customerDisplayEnabled));
    setWeighingScaleEnabled(Boolean(tenant.weighingScaleEnabled));
    setModifiersEnabled(Boolean(tenant.modifiersEnabled));
    setRecipesEnabled(Boolean(tenant.recipesEnabled));
    setAllowNegativeRecipeStock(tenant.allowNegativeRecipeStock !== false);
    setMpPointEnabled(Boolean(tenant.mpPointEnabled));
    setMpPosId(tenant.mpPosId ?? '');
    setMpStoreId(tenant.mpStoreId ?? '');
    setMultiCurrencyEnabled(Boolean(tenant.multiCurrencyEnabled));
    setUsdRateMode((tenant.usdRateMode as any) || 'BLUE_VENTA');
    setUsdRateInput(tenant.usdRateValue ? String(Number(tenant.usdRateValue)) : '');
    setEurRateInput(tenant.eurRateValue ? String(Number(tenant.eurRateValue)) : '');
    setCurrencyRoundTo(tenant.currencyRoundTo ?? 100);
    setPublicCurrencySwitcher(Boolean(tenant.publicCurrencySwitcher));
    setSectors(Array.isArray(tenant.kitchenSectorsConfig) ? tenant.kitchenSectorsConfig : []);
    setClientTrackingEnabled(Boolean(subscription?.hasCRM && !(tenant.disabledModules ?? []).includes('hasCRM')));
  }, [tenant, subscription?.hasCRM]);

  useEffect(() => {
    if (!showPos) return;
    api
      .get<{
        oauthConfigured: boolean;
        connected: boolean;
        mpAccountEmail: string | null;
        mpUserId: string | null;
        mpStoreId: string | null;
        mpPosId: string | null;
      }>('/payments/mp/status', { headers: { 'x-no-cache': '1' } })
      .then((r) => setMpStatus(r.data))
      .catch(() => {});

    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (window.location.hash === '#puntos') {
        setActivePosModal('clients');
      }
      if (params.get('mp_connected') === '1') {
        toast.success('Cuenta de Mercado Pago conectada correctamente para cobros con QR');
        setActivePosModal('mp');
        refreshSession().catch(() => {});
        params.delete('mp_connected');
        const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}${window.location.hash}`;
        window.history.replaceState({}, '', nextUrl);
      } else if (params.get('mp_error')) {
        toast.error('No se pudo completar la conexión con Mercado Pago. Intentá nuevamente.');
        params.delete('mp_error');
        const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}${window.location.hash}`;
        window.history.replaceState({}, '', nextUrl);
      }
    }
  }, [showPos, refreshSession]);

  const handleConnectMp = async () => {
    setMpConnecting(true);
    try {
      const { data } = await api.get<{ url: string }>('/payments/mp/oauth/url');
      if (data?.url) {
        window.location.href = data.url;
      }
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        'No se pudo iniciar la conexión con Mercado Pago';
      toast.error(msg);
      setMpConnecting(false);
    }
  };

  const handleDisconnectMp = async () => {
    if (!(await confirmDialog({ title: 'Desconectar Mercado Pago', message: '¿Desconectar la cuenta de Mercado Pago de este comercio?', confirmLabel: 'Desconectar' }))) return;
    setMpDisconnecting(true);
    try {
      await api.post('/payments/mp/disconnect');
      setMpStatus((prev) => (prev ? { ...prev, connected: false, mpAccountEmail: null, mpUserId: null } : prev));
      await refreshSession();
      toast.success('Mercado Pago desconectado');
    } catch {
      toast.error('No se pudo desconectar Mercado Pago');
    } finally {
      setMpDisconnecting(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const currentDisabled = Array.isArray(tenant?.disabledModules) ? [...tenant.disabledModules] : [];
      const nextDisabled = clientTrackingEnabled
        ? currentDisabled.filter((m) => m !== 'hasCRM')
        : Array.from(new Set([...currentDisabled, 'hasCRM']));

      await api.patch('/auth/tenant', {
        ...(showHardware && canCashDrawer ? { cashDrawerEnabled, cashDrawerAutoOpen } : {}),
        ...(showHardware && canPlusOps ? { customerDisplayEnabled } : {}),
        ...(showHardware || showPos ? { weighingScaleEnabled } : {}),
        ...(showPos && canPlusOps ? {
          modifiersEnabled,
          recipesEnabled,
          allowNegativeRecipeStock,
          kitchenSectorsConfig: sectors,
        } : {}),
        ...(showPos && canMpPoint ? {
          mpPointEnabled,
          mpPosId: mpPosId.trim() || null,
          mpStoreId: mpStoreId.trim() || null,
        } : {}),
        ...(showPos && canClientTracking ? {
          disabledModules: nextDisabled,
        } : {}),
        ...(showPos ? {
          multiCurrencyEnabled,
          usdRateMode,
          ...(usdRateMode === 'MANUAL' && Number(usdRateInput) > 0 ? { usdRateValue: Number(usdRateInput) } : {}),
          ...(usdRateMode === 'MANUAL' && Number(eurRateInput) > 0 ? { eurRateValue: Number(eurRateInput) } : {}),
          currencyRoundTo,
          publicCurrencySwitcher,
        } : {}),
      });
      await refreshSession();
      toast.success(
        showPos && recipesEnabled && (tenant?.disabledModules ?? []).includes('mod:inventory')
          ? 'Configuración guardada · Activamos Inventario automáticamente para cargar tus insumos'
          : mode === 'hardware'
            ? 'Configuración de Hardware guardada'
            : 'Funciones del POS y Carta guardadas',
      );
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al guardar configuración');
    } finally {
      setSaving(false);
    }
  };

  const handleTestDrawer = async () => {
    setTestingDrawer(true);
    try {
      const res = await openCashDrawerWebUsb();
      if (res.ok) {
        api.post('/caja/drawer-opened', { reason: 'Prueba desde Configuración → Hardware' }).catch(() => {});
        toast.success(res.message);
      } else {
        toast.info(res.message);
      }
    } finally {
      setTestingDrawer(false);
    }
  };

  const handleSyncCurrencyNow = async () => {
    setSyncingCurrency(true);
    try {
      // Persistimos primero los toggles/selecciones actuales para que refreshSession() no los pise
      await api.patch('/auth/tenant', {
        multiCurrencyEnabled,
        usdRateMode,
        currencyRoundTo,
        publicCurrencySwitcher,
      });
      const { data } = await api.post<{
        usdRate: number | null;
        eurRate: number | null;
        updatedProducts: number;
      }>('/auth/tenant/sync-currency');
      await refreshSession();
      toast.success(
        `Cotización actualizada${data.usdRate ? ` · USD $${data.usdRate.toLocaleString('es-AR')}` : ''}${data.eurRate ? ` · EUR $${data.eurRate.toLocaleString('es-AR')}` : ''}${data.updatedProducts > 0 ? ` (${data.updatedProducts} precios recalculados)` : ''}`,
      );
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo actualizar la cotización');
    } finally {
      setSyncingCurrency(false);
    }
  };

  const addSector = () => {
    const clean = newSectorName.trim();
    if (!clean) return;
    setSectors((prev) => [
      ...prev,
      { id: `sec_${Date.now()}`, name: clean, categoryIds: [], autoPrint: false },
    ]);
    setNewSectorName('');
  };

  const parsedTest = parseScaleBarcode(testBarcode);

  const handleDirectToggle = async (
    field: 'weighingScaleEnabled' | 'modifiersEnabled',
    next: boolean,
    label: string,
  ) => {
    setTogglingKey(field);
    if (field === 'weighingScaleEnabled') setWeighingScaleEnabled(next);
    else setModifiersEnabled(next);

    try {
      await api.patch('/auth/tenant', { [field]: next });
      await refreshSession();
      toast.success(
        next
          ? `${label} activado`
          : `${label} desactivado (tus datos previos siguen guardados)`,
      );
    } catch (err: any) {
      if (field === 'weighingScaleEnabled') setWeighingScaleEnabled(!next);
      else setModifiersEnabled(!next);
      toast.error(err?.response?.data?.error ?? `No se pudo actualizar ${label}`);
    } finally {
      setTogglingKey(null);
    }
  };

  return (
    <div className={mode === 'pos' ? 'space-y-3' : 'bg-navy-light border border-gold/15 rounded-2xl overflow-hidden'}>
      {mode !== 'pos' && (
        <div className="px-5 py-4 border-b border-gold/10 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-ivory flex items-center gap-2">
              <Printer className="w-4 h-4 text-gold" />
              {mode === 'hardware'
                ? 'Periféricos de Mostrador (Cajón y Visor Cliente)'
                : 'Hardware de Mostrador y Operativa Avanzada'}
            </h3>
            <p className="text-xs text-ivory/50 mt-0.5">
              {mode === 'hardware'
                ? 'Activá solo el equipamiento físico que conectás a esta PC o mostrador.'
                : 'Todo es opcional y queda oculto si está desactivado para mantener tu POS limpio y veloz.'}
            </p>
          </div>
          {onOpenWizard && (
            <button
              type="button"
              onClick={onOpenWizard}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gold/15 hover:bg-gold/25 border border-gold/30 text-xs font-bold text-gold transition-colors"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" /> Abrir en Asistente
            </button>
          )}
        </div>
      )}

      <div className={mode === 'pos' ? 'space-y-3' : 'p-5 space-y-5'}>
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
        {/* 1. Cajón de dinero */}
        {showHardware && (
        <div className="rounded-2xl bg-navy/50 border border-ivory/15 p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <Wallet className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-sm font-bold text-ivory flex items-center gap-2 flex-wrap">
                  Cajón de dinero físico (ESC/POS por RJ11)
                  {!canCashDrawer && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-500/15 text-sky-300 border border-sky-500/30">Plan Inicial+</span>
                  )}
                </p>
                <p className="text-xs text-ivory/60 mt-0.5">
                  Conectado atrás de tu impresora térmica USB. Habilita el botón <strong>Abrir cajón</strong> en POS y Caja con registro en auditoría.
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={canCashDrawer && cashDrawerEnabled}
              disabled={!canCashDrawer}
              onClick={() => setCashDrawerEnabled((v) => !v)}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors mt-0.5 disabled:opacity-40 disabled:cursor-not-allowed ${
                canCashDrawer && cashDrawerEnabled
                  ? 'bg-gold border-gold'
                  : 'bg-ivory/20 border-ivory/25'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                  canCashDrawer && cashDrawerEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
          {cashDrawerEnabled && (
            <div className="pl-6 pt-2.5 border-t border-ivory/15 flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-xs text-ivory/80 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cashDrawerAutoOpen}
                  onChange={(e) => setCashDrawerAutoOpen(e.target.checked)}
                  className="accent-gold"
                />
                Abrir automáticamente al cobrar en Efectivo
              </label>
              <button
                type="button"
                disabled={testingDrawer}
                onClick={handleTestDrawer}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory"
              >
                {testingDrawer ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wallet className="w-3.5 h-3.5 text-emerald-400" />}
                Probar apertura de cajón
              </button>
            </div>
          )}
        </div>
        )}

        {/* 2. Pantalla cliente */}
        {showHardware && (
        <div className="rounded-2xl bg-navy/50 border border-ivory/15 p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <Monitor className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-sm font-bold text-ivory flex items-center gap-2 flex-wrap">
                  Pantalla Cliente (/visor-cliente)
                  {!canPlusOps && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-gold/15 text-gold border border-gold/35">Plan Plus+</span>
                  )}
                </p>
                <p className="text-xs text-ivory/60 mt-0.5">
                  Muestra el detalle del ticket en tiempo real, total grande y QR de cobro en un segundo monitor o tablet de mostrador.
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={canPlusOps && customerDisplayEnabled}
              disabled={!canPlusOps}
              onClick={() => setCustomerDisplayEnabled((v) => !v)}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors mt-0.5 disabled:opacity-40 disabled:cursor-not-allowed ${
                canPlusOps && customerDisplayEnabled
                  ? 'bg-gold border-gold'
                  : 'bg-ivory/20 border-ivory/25'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                  canPlusOps && customerDisplayEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
          {customerDisplayEnabled && (
            <div className="pl-6 pt-2.5 border-t border-ivory/10 flex items-center justify-between gap-2">
              <span className="text-xs text-ivory/60">Abrí esta ventana y arrastrala al monitor que mira el cliente.</span>
              <button
                type="button"
                onClick={() => window.open('/visor-cliente', 'visor_cliente', 'noopener,noreferrer')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-xs font-bold text-sky-300"
              >
                <ExternalLink className="w-3.5 h-3.5" /> Abrir visor cliente
              </button>
            </div>
          )}
        </div>
        )}

        {/* 2b. Modo Rendimiento / PC Antigua (solo para esta PC, guardado en localStorage) */}
        {showHardware && (
        <div className="rounded-2xl bg-navy/60 border border-ivory/10 p-4 space-y-3 xl:col-span-2">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <Gauge className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-bold text-ivory">Modo Rendimiento / PC Antigua (este equipo)</p>
                <p className="text-xs text-ivory/55 mt-0.5">
                  Pensado para PCs de caja con Windows 7, Chrome 109, 2–4 GB de RAM o procesadores viejos: desactiva desenfoques (blur), sombras pesadas, animaciones y limita los módulos en RAM para que el POS responda instantáneo.
                </p>
              </div>
            </div>
            <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold border shrink-0 ${
              legacyInfo.isLegacy
                ? 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                : 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
            }`}>
              {legacyInfo.isLegacy
                ? `Equipo liviano detectado (${legacyInfo.reasons.join(', ')})`
                : 'Equipo moderno detectado'}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pl-6">
            {([
              { key: 'auto',   label: 'Automático', desc: 'Se activa solo si detecta PC antigua' },
              { key: 'low',    label: 'Activado (Máxima velocidad)', desc: 'Sin blur ni animaciones · mínimo uso de RAM' },
              { key: 'normal', label: 'Normal (Efectos completos)', desc: 'Animaciones y transparencias activas' },
            ] as const).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => {
                  setPerfPref(opt.key);
                  setPerfModePreference(opt.key);
                  toast.success(
                    opt.key === 'low'
                      ? 'Modo Rendimiento activado en esta PC'
                      : opt.key === 'normal'
                        ? 'Modo visual normal activado en esta PC'
                        : 'Modo Rendimiento en Automático',
                  );
                }}
                className={`text-left px-3 py-2 rounded-xl border transition-all ${
                  perfPref === opt.key
                    ? 'bg-gold/15 border-gold text-ivory'
                    : 'bg-navy border-ivory/10 text-ivory/65 hover:text-ivory'
                }`}
              >
                <p className="text-xs font-bold">{opt.label}</p>
                <p className="text-[10px] text-ivory/45 mt-0.5">{opt.desc}</p>
              </button>
            ))}
          </div>
        </div>
        )}

        {/* 3..8. Grilla uniforme y compacta de tarjetitas clickeables (entra en 1 viewport) */}
        {showPos && (
          <div className="xl:col-span-2 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
            {[
              {
                key: 'scale' as const,
                title: 'Peso fraccionado y Balanzas',
                desc: 'Vendé por kg/gr/lt, calculá por importe y leé etiquetas EAN-13 o balanzas USB/Serial.',
                icon: Scale,
                iconCls: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
                active: weighingScaleEnabled,
                lockedLabel: null as string | null,
                statusLabel: weighingScaleEnabled ? 'Activo' : 'Inactivo',
                meta: weighingScaleEnabled ? 'EAN-13 · USB / Serial' : 'Tocá para activar',
              },
              {
                key: 'modifiers' as const,
                title: 'Modificadores y adicionales',
                desc: 'Grupos de opciones por plato (guarniciones, tamaños y extras con costo) en Carta y POS.',
                icon: Plus,
                iconCls: 'bg-violet-500/15 text-violet-400 border-violet-500/30',
                active: canPlusOps && modifiersEnabled,
                lockedLabel: !canPlusOps ? 'Plan Plus+' : null,
                statusLabel: !canPlusOps ? 'Plan Plus+' : modifiersEnabled ? 'Activo' : 'Inactivo',
                meta: modifiersEnabled ? 'Opciones habilitadas' : 'Tocá para configurar',
              },
              {
                key: 'recipes' as const,
                title: 'Recetas / Escandallos',
                desc: 'Vinculá platos con insumos para calcular costo real y descontar stock al vender.',
                icon: ChefHat,
                iconCls: 'bg-orange-500/15 text-orange-400 border-orange-500/30',
                active: canPlusOps && recipesEnabled,
                lockedLabel: !canPlusOps ? 'Plan Plus+' : null,
                statusLabel: !canPlusOps ? 'Plan Plus+' : recipesEnabled ? 'Activo' : 'Inactivo',
                meta: recipesEnabled
                  ? allowNegativeRecipeStock
                    ? 'Permite stock negativo'
                    : 'Bloquea sin insumo'
                  : 'Tocá para configurar',
              },
              {
                key: 'sectors' as const,
                title: 'Sectores de comanda',
                desc: 'Separá comandas e impresión por sector (Cocina, Barra, Parrilla, Cafetería).',
                icon: Printer,
                iconCls: 'bg-sky-500/15 text-sky-400 border-sky-500/30',
                active: sectors.length > 0,
                lockedLabel: null,
                statusLabel: sectors.length > 0 ? `${sectors.length} sector${sectors.length === 1 ? '' : 'es'}` : 'Opcional',
                meta:
                  sectors.length > 0
                    ? sectors.slice(0, 3).map((s) => s.name).join(' · ')
                    : 'Sin sectores creados',
              },
              {
                key: 'currency' as const,
                title: 'Precios en USD / EUR',
                desc: 'Cargá precios en moneda extranjera con conversión automática y selector en Carta Pública.',
                icon: DollarSign,
                iconCls: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
                active: multiCurrencyEnabled || publicCurrencySwitcher,
                lockedLabel: null,
                statusLabel: multiCurrencyEnabled ? 'Activo' : publicCurrencySwitcher ? 'Solo Carta' : 'Inactivo',
                meta: multiCurrencyEnabled
                  ? `${usdRateMode === 'BLUE_VENTA' ? 'Blue Venta' : usdRateMode === 'OFICIAL_VENTA' ? 'Oficial' : usdRateMode === 'MEP_VENTA' ? 'MEP' : 'Manual'}${currencyRoundTo ? ` · Red. $${currencyRoundTo}` : ''}`
                  : 'Cotización automática horaria',
              },
              {
                key: 'clients' as const,
                title: 'Seguimiento de clientes',
                desc: 'Activá el módulo de Clientes, asociación al cobrar en POS y programa de Puntos y Recompensas.',
                icon: Users,
                iconCls: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
                active: canClientTracking && clientTrackingEnabled,
                lockedLabel: !canClientTracking ? 'Plan Básico+' : null,
                statusLabel: !canClientTracking ? 'Plan Básico+' : clientTrackingEnabled ? 'Activo' : 'Desactivado',
                meta: clientTrackingEnabled
                  ? 'Clientes + Puntos y Recompensas'
                  : 'Oculto en POS y menú lateral',
              },
            ].filter((card) => {
              const profile = tenant?.businessProfile ?? 'RETAIL';
              const isGastroOrHybrid = profile === 'GASTRONOMY' || profile === 'HYBRID';
              if (!isGastroOrHybrid && (card.key === 'modifiers' || card.key === 'recipes' || card.key === 'sectors')) {
                return false;
              }
              if (profile === 'SERVICES' && card.key === 'scale') {
                return false;
              }
              return true;
            }).map((card) => {
              const CardIcon = card.icon;
              const isDirectSwitch = card.key === 'modifiers' || card.key === 'scale';
              const directField = card.key === 'scale' ? 'weighingScaleEnabled' : 'modifiersEnabled';
              const directDisabled =
                togglingKey === directField || (card.key === 'modifiers' && !canPlusOps);

              if (isDirectSwitch) {
                return (
                  <div
                    key={card.key}
                    className={`rounded-2xl border p-3.5 flex flex-col justify-between gap-2.5 transition-all h-full min-h-[132px] ${
                      card.active
                        ? 'bg-navy/80 border-gold/35 shadow-sm'
                        : 'bg-navy/50 border-ivory/10'
                    }`}
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className={`w-8 h-8 rounded-xl border flex items-center justify-center flex-shrink-0 ${card.iconCls}`}>
                          <CardIcon className="w-4 h-4" />
                        </div>
                        {card.lockedLabel ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold border bg-purple-500/15 text-purple-300 border-purple-500/35 whitespace-nowrap">
                            {card.lockedLabel}
                          </span>
                        ) : (
                          <button
                            type="button"
                            role="switch"
                            aria-checked={card.active}
                            aria-label={`Activar o desactivar ${card.title}`}
                            disabled={directDisabled}
                            onClick={() => void handleDirectToggle(directField, !card.active, card.title)}
                            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
                              card.active ? 'bg-gold' : 'bg-white/20'
                            }`}
                          >
                            <span
                              className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                                card.active ? 'translate-x-[18px]' : 'translate-x-1'
                              }`}
                            />
                          </button>
                        )}
                      </div>
                      <div>
                        <p className="text-[13px] font-bold text-ivory leading-snug">
                          {card.title}
                        </p>
                        <p className="text-[11px] text-ivory/55 mt-0.5 line-clamp-2 leading-snug">
                          {card.desc}
                        </p>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-ivory/10 flex items-center justify-between gap-2 text-[11px]">
                      <span className={card.active ? 'text-emerald-300 font-semibold' : 'text-ivory/45'}>
                        {card.lockedLabel ? 'Disponible en Plan Plus+' : card.active ? 'Activo' : 'Desactivado'}
                      </span>
                      {card.key === 'scale' && card.active && (
                        <button
                          type="button"
                          onClick={() => setActivePosModal('scale')}
                          className="inline-flex items-center gap-0.5 font-bold text-gold hover:underline flex-shrink-0"
                        >
                          Probar etiqueta
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              }

              return (
                <button
                  key={card.key}
                  type="button"
                  onClick={() => setActivePosModal(card.key)}
                  className={`group text-left rounded-2xl border p-3.5 flex flex-col justify-between gap-2.5 transition-all h-full min-h-[132px] ${
                    card.active
                      ? 'bg-navy/80 border-gold/35 hover:border-gold/70 shadow-sm'
                      : 'bg-navy/50 border-ivory/10 hover:border-ivory/25 hover:bg-navy/70'
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className={`w-8 h-8 rounded-xl border flex items-center justify-center flex-shrink-0 ${card.iconCls}`}>
                        <CardIcon className="w-4 h-4" />
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border whitespace-nowrap ${
                          card.lockedLabel
                            ? 'bg-purple-500/15 text-purple-300 border-purple-500/35'
                            : card.statusLabel === 'Conectado'
                              ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/35'
                              : card.active
                                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                                : 'bg-white/5 text-ivory/50 border-ivory/15'
                        }`}
                      >
                        {card.statusLabel}
                      </span>
                    </div>
                    <div>
                      <p className="text-[13px] font-bold text-ivory group-hover:text-gold transition-colors leading-snug">
                        {card.title}
                      </p>
                      <p className="text-[11px] text-ivory/55 mt-0.5 line-clamp-2 leading-snug">
                        {card.desc}
                      </p>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-ivory/10 flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-ivory/55 truncate">{card.meta}</span>
                    <span className="inline-flex items-center gap-0.5 font-bold text-gold group-hover:translate-x-0.5 transition-transform flex-shrink-0">
                      Configurar
                      <ChevronRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </button>
              );
            })}
            <p className="col-span-full text-[11px] text-ivory/45 pt-1">
              Desactivar cualquier función solo la oculta del sistema: tus productos, modificadores, recetas, clientes y cuenta de Mercado Pago nunca se borran.
            </p>
          </div>
        )}

        {/* Modal enfocado de configuración por tarjeta (evita deformar la grilla) */}
        {showPos && activePosModal && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
            onClick={() => setActivePosModal(null)}
            role="dialog"
            aria-modal="true"
          >
            <div
              className={`w-full rounded-2xl border border-ivory/15 bg-navy-light p-5 sm:p-6 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto ${
                activePosModal === 'clients' ? 'max-w-3xl' : 'max-w-xl'
              }`}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3 pb-3 border-b border-ivory/10">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-gold/15 border border-gold/30 flex items-center justify-center text-gold flex-shrink-0">
                    <SlidersHorizontal className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-ivory">
                      {activePosModal === 'scale' && 'Venta por peso fraccionado y Balanzas'}
                      {activePosModal === 'modifiers' && 'Modificadores y adicionales con precio'}
                      {activePosModal === 'recipes' && 'Recetas / Escandallos (descuento de insumos)'}
                      {activePosModal === 'mp' && 'Cobro con QR dinámico / Mercado Pago'}
                      {activePosModal === 'sectors' && 'Sectores de comanda (Cocina / Barra)'}
                      {activePosModal === 'currency' && 'Precios en USD / EUR y Carta Pública'}
                      {activePosModal === 'clients' && 'Seguimiento de clientes y Puntos'}
                    </h3>
                    <p className="text-xs text-ivory/55">
                      Activá o ajustá esta función y guardá los cambios al finalizar.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActivePosModal(null)}
                  aria-label="Cerrar"
                  className="p-1.5 rounded-lg text-ivory/50 hover:text-ivory hover:bg-white/10 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Contenido según la tarjeta elegida */}
              {activePosModal === 'scale' && (
                <div className="space-y-4">
                  <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-navy/70 border border-ivory/10 cursor-pointer">
                    <div>
                      <p className="text-sm font-bold text-ivory">Habilitar venta por peso y balanzas</p>
                      <p className="text-xs text-ivory/55 mt-0.5">
                        Permite vender por kg/gr/lt, calcular por importe y leer etiquetas EAN-13 (<code>20xxxxx</code> / <code>21xxxxx</code>).
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={weighingScaleEnabled}
                      onChange={(e) => setWeighingScaleEnabled(e.target.checked)}
                      className="w-4 h-4 accent-gold cursor-pointer flex-shrink-0"
                    />
                  </label>

                  {weighingScaleEnabled && (
                    <div className="p-3.5 rounded-xl bg-navy/50 border border-ivory/10 space-y-2.5">
                      <p className="text-xs font-semibold text-ivory/80">
                        Probador rápido de etiqueta EAN-13 (Systel / Kretz):
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          value={testBarcode}
                          onChange={(e) => setTestBarcode(e.target.value)}
                          placeholder="2000123002504"
                          className="w-44 bg-navy border border-ivory/15 rounded-xl px-3 py-1.5 text-xs font-mono text-ivory outline-none focus:border-gold"
                        />
                        {parsedTest ? (
                          <span className="inline-flex items-center gap-1.5 text-xs text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-1 rounded-lg">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            PLU: <strong>{parsedTest.plu}</strong> · {parsedTest.mode === 'WEIGHT' ? `${parsedTest.weightKg} kg` : `$${parsedTest.totalPrice}`}
                          </span>
                        ) : (
                          <span className="text-xs text-ivory/45">Ingresá 13 dígitos comenzando con 20 (peso) o 21 (importe)</span>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {activePosModal === 'modifiers' && (
                <div className="space-y-3">
                  <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-navy/70 border border-ivory/10 cursor-pointer">
                    <div>
                      <p className="text-sm font-bold text-ivory flex items-center gap-2">
                        Habilitar modificadores con precio
                        {!canPlusOps && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-gold/15 text-gold border border-gold/35">Plan Plus+</span>
                        )}
                      </p>
                      <p className="text-xs text-ivory/55 mt-0.5">
                        Sumá grupos de opciones por plato (guarniciones, puntos de cocción, tamaños y extras con costo adicional) tanto en POS como en Carta Digital QR.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      disabled={!canPlusOps}
                      checked={canPlusOps && modifiersEnabled}
                      onChange={(e) => setModifiersEnabled(e.target.checked)}
                      className="w-4 h-4 accent-gold cursor-pointer flex-shrink-0 disabled:opacity-40"
                    />
                  </label>
                </div>
              )}

              {activePosModal === 'recipes' && (
                <div className="space-y-4">
                  <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-navy/70 border border-ivory/10 cursor-pointer">
                    <div>
                      <p className="text-sm font-bold text-ivory flex items-center gap-2">
                        Habilitar Recetas / Escandallos
                        {!canPlusOps && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-gold/15 text-gold border border-gold/35">Plan Plus+</span>
                        )}
                      </p>
                      <p className="text-xs text-ivory/55 mt-0.5">
                        Vinculá platos con insumos del Inventario para calcular costo real y descontar stock automáticamente al vender.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      disabled={!canPlusOps}
                      checked={canPlusOps && recipesEnabled}
                      onChange={(e) => setRecipesEnabled(e.target.checked)}
                      className="w-4 h-4 accent-gold cursor-pointer flex-shrink-0 disabled:opacity-40"
                    />
                  </label>

                  {canPlusOps && recipesEnabled && (
                    <div className="space-y-2.5">
                      <p className="text-xs font-bold text-ivory/80 flex items-center gap-1.5">
                        <Info className="w-3.5 h-3.5 text-gold" /> Política cuando falta stock de un insumo:
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          onClick={() => setAllowNegativeRecipeStock(true)}
                          className={`text-left p-3 rounded-xl border text-xs transition-colors ${
                            allowNegativeRecipeStock ? 'bg-gold/15 border-gold text-ivory' : 'bg-navy border-ivory/10 text-ivory/60'
                          }`}
                        >
                          <p className="font-bold">Permitir vender en negativo (Recomendado)</p>
                          <p className="text-[11px] opacity-75 mt-0.5">No frena la caja en hora pico; descuenta el insumo y dispara alerta.</p>
                        </button>
                        <button
                          type="button"
                          onClick={() => setAllowNegativeRecipeStock(false)}
                          className={`text-left p-3 rounded-xl border text-xs transition-colors ${
                            !allowNegativeRecipeStock ? 'bg-gold/15 border-gold text-ivory' : 'bg-navy border-ivory/10 text-ivory/60'
                          }`}
                        >
                          <p className="font-bold">Bloquear venta si falta insumo</p>
                          <p className="text-[11px] opacity-75 mt-0.5">Control estricto: impide cobrar si un ingrediente llega a 0.</p>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {activePosModal === 'mp' && (
                <div className="space-y-4">
                  <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-navy/70 border border-ivory/10 cursor-pointer">
                    <div>
                      <p className="text-sm font-bold text-ivory flex items-center gap-2">
                        Activar botón QR Mercado Pago en el POS
                        {!canMpPoint && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-500/15 text-purple-300 border border-purple-500/35">Plan Pro</span>
                        )}
                      </p>
                      <p className="text-xs text-ivory/55 mt-0.5">
                        Genera un QR con el monto exacto en el Ticket de Venta y el Visor Cliente.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      disabled={!canMpPoint}
                      checked={canMpPoint && mpPointEnabled}
                      onChange={(e) => setMpPointEnabled(e.target.checked)}
                      className="w-4 h-4 accent-gold cursor-pointer flex-shrink-0 disabled:opacity-40"
                    />
                  </label>

                  {canMpPoint && mpPointEnabled && (
                    <div className="space-y-3">
                      <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/5 p-3.5 flex flex-wrap items-center justify-between gap-3">
                        <div className="text-xs min-w-0">
                          {mpStatus?.connected ? (
                            <>
                              <p className="font-bold text-emerald-300 flex items-center gap-1.5">
                                <CheckCircle2 className="w-3.5 h-3.5 flex-shrink-0" />
                                Mercado Pago conectado {mpStatus.mpAccountEmail ? `(${mpStatus.mpAccountEmail})` : ''}
                              </p>
                              <p className="text-[11px] text-ivory/55 mt-0.5">
                                Sucursal: <strong className="text-ivory/80">{mpStatus.mpStoreId || mpStoreId || 'Automática'}</strong> · Caja QR: <strong className="text-ivory/80">{mpStatus.mpPosId || mpPosId || 'Automática'}</strong>
                              </p>
                            </>
                          ) : (
                            <>
                              <p className="font-semibold text-ivory">
                                Vinculá tu cuenta de Mercado Pago en 1 clic
                              </p>
                              <p className="text-[11px] text-ivory/55 mt-0.5">
                                {mpStatus?.oauthConfigured === false
                                  ? 'El servidor todavía no tiene cargadas las claves MP_CLIENT_ID y MP_CLIENT_SECRET (funciona en modo prueba local).'
                                  : 'Prisma POS crea automáticamente tu sucursal y caja QR para cobrar con el monto exacto.'}
                              </p>
                            </>
                          )}
                        </div>

                        {mpStatus?.connected ? (
                          <button
                            type="button"
                            disabled={mpDisconnecting}
                            onClick={handleDisconnectMp}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-xs font-bold disabled:opacity-50 transition-colors"
                          >
                            {mpDisconnecting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                            Desconectar
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={mpConnecting || mpStatus?.oauthConfigured === false}
                            onClick={handleConnectMp}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs disabled:opacity-50 transition-colors"
                          >
                            {mpConnecting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ExternalLink className="w-3.5 h-3.5" />}
                            Conectar con Mercado Pago
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-semibold text-ivory/70 mb-1">External POS ID (opcional / automático)</label>
                          <input
                            value={mpPosId}
                            onChange={(e) => setMpPosId(e.target.value)}
                            placeholder="Se completa solo al conectar"
                            className="w-full bg-navy border border-ivory/15 rounded-xl px-3 py-2 text-xs text-ivory outline-none focus:border-gold"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-ivory/70 mb-1">Store ID (opcional / automático)</label>
                          <input
                            value={mpStoreId}
                            onChange={(e) => setMpStoreId(e.target.value)}
                            placeholder="Se completa solo al conectar"
                            className="w-full bg-navy border border-ivory/15 rounded-xl px-3 py-2 text-xs text-ivory outline-none focus:border-gold"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {activePosModal === 'sectors' && (
                <div className="space-y-3">
                  <p className="text-xs text-ivory/65">
                    Creá sectores para separar comandas e impresiones (ej: Cocina, Barra, Parrilla, Cafetería).
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {sectors.length === 0 ? (
                      <span className="text-xs text-ivory/40">Todavía no creaste sectores.</span>
                    ) : (
                      sectors.map((s) => (
                        <span
                          key={s.id}
                          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/5 border border-ivory/15 text-xs font-semibold text-ivory"
                        >
                          {s.name}
                          <button
                            type="button"
                            onClick={() => setSectors((prev) => prev.filter((x) => x.id !== s.id))}
                            className="text-ivory/45 hover:text-red-400"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </span>
                      ))
                    )}
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    <input
                      value={newSectorName}
                      onChange={(e) => setNewSectorName(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addSector(); } }}
                      placeholder="Ej: Cocina, Barra, Parrilla..."
                      className="flex-1 bg-navy border border-ivory/15 rounded-xl px-3 py-2 text-xs text-ivory outline-none focus:border-gold"
                    />
                    <button
                      type="button"
                      onClick={addSector}
                      className="px-3.5 py-2 rounded-xl bg-gold/15 hover:bg-gold/25 border border-gold/30 text-xs font-bold text-gold whitespace-nowrap"
                    >
                      + Agregar
                    </button>
                  </div>
                </div>
              )}

              {activePosModal === 'currency' && (
                <div className="space-y-4">
                  <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-navy/70 border border-ivory/10 cursor-pointer">
                    <div>
                      <p className="text-sm font-bold text-ivory">Habilitar precios en USD / EUR</p>
                      <p className="text-xs text-ivory/55 mt-0.5">
                        Cargá productos en moneda extranjera con conversión automática a ARS según cotización del día.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={multiCurrencyEnabled}
                      onChange={(e) => setMultiCurrencyEnabled(e.target.checked)}
                      className="w-4 h-4 accent-gold cursor-pointer flex-shrink-0"
                    />
                  </label>

                  {(multiCurrencyEnabled || publicCurrencySwitcher) && (
                    <div className="space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-semibold text-ivory/70 mb-1">Fuente de cotización USD</label>
                          <CustomSelect
                            value={usdRateMode}
                            onChange={(val) => setUsdRateMode(val as any)}
                            options={[
                              { value: 'BLUE_VENTA', label: 'Dólar Blue (Venta)' },
                              { value: 'OFICIAL_VENTA', label: 'Dólar Oficial (Venta)' },
                              { value: 'MEP_VENTA', label: 'Dólar MEP (Venta)' },
                              { value: 'MANUAL', label: 'Cotización manual' },
                            ]}
                            buttonClassName="py-1.5 text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-ivory/70 mb-1">Redondeo en ARS</label>
                          <CustomSelect
                            value={String(currencyRoundTo)}
                            onChange={(val) => setCurrencyRoundTo(Number(val))}
                            options={[
                              { value: '0', label: 'Exacto (sin redondeo)' },
                              { value: '10', label: 'Múltiplos de $10' },
                              { value: '50', label: 'Múltiplos de $50' },
                              { value: '100', label: 'Múltiplos de $100' },
                              { value: '500', label: 'Múltiplos de $500' },
                            ]}
                            buttonClassName="py-1.5 text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-ivory/70 mb-1">
                            1 USD en ARS {usdRateMode !== 'MANUAL' && <span className="text-emerald-400 font-normal">(auto)</span>}
                          </label>
                          <input
                            type="number"
                            min="1"
                            step="any"
                            disabled={usdRateMode !== 'MANUAL'}
                            value={usdRateInput}
                            onChange={(e) => setUsdRateInput(e.target.value)}
                            placeholder="Se obtiene al guardar"
                            className="w-full bg-navy border border-ivory/15 rounded-xl px-3 py-1.5 text-xs font-bold text-ivory tabular-nums outline-none focus:border-gold disabled:opacity-65"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-ivory/70 mb-1">
                            1 EUR en ARS {usdRateMode !== 'MANUAL' && <span className="text-emerald-400 font-normal">(auto)</span>}
                          </label>
                          <input
                            type="number"
                            min="1"
                            step="any"
                            disabled={usdRateMode !== 'MANUAL'}
                            value={eurRateInput}
                            onChange={(e) => setEurRateInput(e.target.value)}
                            placeholder="Se obtiene al guardar"
                            className="w-full bg-navy border border-ivory/15 rounded-xl px-3 py-1.5 text-xs font-bold text-ivory tabular-nums outline-none focus:border-gold disabled:opacity-65"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                        <label className="flex items-center gap-2.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={publicCurrencySwitcher}
                            onChange={(e) => setPublicCurrencySwitcher(e.target.checked)}
                            className="w-4 h-4 accent-gold cursor-pointer"
                          />
                          <span className="text-xs text-ivory/85 flex items-center gap-1.5">
                            <Globe className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                            <span>
                              <strong>Selector ARS / USD / EUR en Carta Pública</strong>
                            </span>
                          </span>
                        </label>

                        {usdRateMode !== 'MANUAL' && (
                          <button
                            type="button"
                            disabled={syncingCurrency}
                            onClick={handleSyncCurrencyNow}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-xs font-bold text-emerald-300 disabled:opacity-50 transition-colors"
                          >
                            {syncingCurrency ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                            Actualizar cotización
                          </button>
                        )}
                      </div>

                      <p className="text-[11px] text-ivory/45">
                        {usdRateMode !== 'MANUAL'
                          ? 'Se actualiza automáticamente cada 1 hora (USD Blue Venta y Euro Blue Venta).'
                          : 'Modo manual: los precios se recalculan al guardar la cotización.'}
                        {tenant?.currencyRateUpdatedAt
                          ? ` Última actualización: ${new Date(tenant.currencyRateUpdatedAt).toLocaleString('es-AR')}`
                          : ''}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {activePosModal === 'clients' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-4 p-4 rounded-xl bg-navy/70 border border-ivory/10">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-ivory">Seguimiento de clientes (CRM y Cuenta Corriente)</p>
                      <p className="text-xs text-ivory/55 mt-0.5">
                        Activá el módulo <strong>Clientes</strong> para llevar historial, ventas directas y Cuenta Corriente. Es independiente del sistema de puntos.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={canClientTracking && clientTrackingEnabled}
                      disabled={!canClientTracking}
                      onClick={() => setClientTrackingEnabled((v) => !v)}
                      className="inline-flex items-center gap-2.5 select-none shrink-0 disabled:opacity-40"
                    >
                      <span className={`text-xs font-bold ${canClientTracking && clientTrackingEnabled ? 'text-emerald-300' : 'text-ivory/45'}`}>
                        {canClientTracking && clientTrackingEnabled ? 'Activado' : 'Desactivado'}
                      </span>
                      <span
                        className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors border ${
                          canClientTracking && clientTrackingEnabled
                            ? 'bg-emerald-500 border-emerald-400'
                            : 'bg-white/10 border-ivory/20'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                            canClientTracking && clientTrackingEnabled ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </span>
                    </button>
                  </div>

                  {canClientTracking && clientTrackingEnabled && (
                    <div className="pt-1">
                      <LoyaltySettingsCard ref={loyaltyRef} embedded />
                    </div>
                  )}
                </div>
              )}

              {/* Pie del modal: Guardar y cerrar */}
              <div className="flex items-center justify-end gap-2 pt-3 border-t border-ivory/10">
                <button
                  type="button"
                  onClick={() => setActivePosModal(null)}
                  className="px-3.5 py-2 rounded-xl border border-ivory/15 bg-white/5 hover:bg-white/10 text-xs font-semibold text-ivory/75 transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={async () => {
                    if (activePosModal === 'clients' && canClientTracking && clientTrackingEnabled && loyaltyRef.current) {
                      const ok = await loyaltyRef.current.save();
                      if (!ok) return;
                    }
                    await handleSave();
                    setActivePosModal(null);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy font-bold text-xs disabled:opacity-50 transition-colors"
                >
                  {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  Guardar y cerrar
                </button>
              </div>
            </div>
          </div>
        )}
        </div>

        {mode !== 'pos' && (
          <div className="flex justify-end pt-2 border-t border-ivory/10">
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gold hover:bg-gold-light text-navy font-bold text-sm disabled:opacity-50 transition-colors"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              {mode === 'hardware' ? 'Guardar Hardware' : 'Guardar Hardware y Operativa'}
            </button>
          </div>
        )}

        {showHardware && (
          <div className="pt-2 border-t border-ivory/10">
            <OfflineDeviceCard />
          </div>
        )}
      </div>
    </div>
  );
}
