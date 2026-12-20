'use client';

import { useState, useEffect } from 'react';
import {
  Wallet, Monitor, Scale, Plus, ChefHat, QrCode, Printer,
  Save, Loader2, ExternalLink, Trash2, CheckCircle2, Info, Sparkles, DollarSign, RefreshCw, Globe, Gauge,
} from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { normalizePlanKey, PLAN_TIER_RANK } from '@/lib/plan-catalog';
import { openCashDrawerWebUsb } from '@/lib/ticket-printer';
import { parseScaleBarcode } from '@/lib/scale-parser';
import OfflineDeviceCard from './OfflineDeviceCard';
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
  const canCashDrawer = Boolean(subscription?.hasPOS);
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
  const [saving, setSaving] = useState(false);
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
  }, [tenant]);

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
      if (params.get('mp_connected') === '1') {
        toast.success('Cuenta de Mercado Pago conectada correctamente para cobros con QR');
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
    if (!window.confirm('¿Desconectar la cuenta de Mercado Pago de este comercio?')) return;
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

  return (
    <div className="bg-navy-light border border-gold/15 rounded-2xl overflow-hidden">
      <div className="px-5 py-4 border-b border-gold/10 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-ivory flex items-center gap-2">
            <Printer className="w-4 h-4 text-gold" />
            {mode === 'hardware'
              ? 'Periféricos de Mostrador (Cajón y Visor Cliente)'
              : mode === 'pos'
                ? 'Funciones Opcionales del POS y Carta'
                : 'Hardware de Mostrador y Operativa Avanzada'}
          </h3>
          <p className="text-xs text-ivory/50 mt-0.5">
            {mode === 'hardware'
              ? 'Activá solo el equipamiento físico que conectás a esta PC o mostrador.'
              : mode === 'pos'
                ? 'Activá las funciones de venta y cocina que necesita tu negocio. Lo desactivado queda oculto.'
                : 'Todo es opcional y queda oculto si está desactivado para mantener tu POS limpio y veloz.'}
          </p>
        </div>
        {onOpenWizard && (
          <button
            type="button"
            onClick={onOpenWizard}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gold/15 hover:bg-gold/25 border border-gold/30 text-xs font-bold text-gold transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5" /> Abrir en Asistente
          </button>
        )}
      </div>

      <div className="p-5 space-y-5">
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
        {/* 1. Cajón de dinero */}
        {showHardware && (
        <div className="rounded-2xl bg-navy/60 border border-ivory/10 p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <Wallet className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-bold text-ivory flex items-center gap-2 flex-wrap">
                  Cajón de dinero físico (ESC/POS por RJ11)
                  {!canCashDrawer && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-500/15 text-sky-300 border border-sky-500/30">Plan Inicial+</span>
                  )}
                </p>
                <p className="text-xs text-ivory/55 mt-0.5">
                  Conectado atrás de tu impresora térmica USB. Habilita el botón <strong>Abrir cajón</strong> en POS y Caja con registro en auditoría.
                </p>
              </div>
            </div>
            <input
              type="checkbox"
              disabled={!canCashDrawer}
              checked={canCashDrawer && cashDrawerEnabled}
              onChange={(e) => setCashDrawerEnabled(e.target.checked)}
              className="w-4 h-4 accent-gold cursor-pointer mt-1 disabled:opacity-40 disabled:cursor-not-allowed"
            />
          </div>
          {cashDrawerEnabled && (
            <div className="pl-6 pt-2.5 border-t border-ivory/10 flex flex-wrap items-center justify-between gap-3">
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
        <div className="rounded-2xl bg-navy/60 border border-ivory/10 p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <Monitor className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-bold text-ivory flex items-center gap-2 flex-wrap">
                  Pantalla Cliente (/visor-cliente)
                  {!canPlusOps && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-gold/15 text-gold border border-gold/35">Plan Plus+</span>
                  )}
                </p>
                <p className="text-xs text-ivory/55 mt-0.5">
                  Muestra el detalle del ticket en tiempo real, total grande y QR de cobro en un segundo monitor o tablet de mostrador.
                </p>
              </div>
            </div>
            <input
              type="checkbox"
              disabled={!canPlusOps}
              checked={canPlusOps && customerDisplayEnabled}
              onChange={(e) => setCustomerDisplayEnabled(e.target.checked)}
              className="w-4 h-4 accent-gold cursor-pointer mt-1 disabled:opacity-40 disabled:cursor-not-allowed"
            />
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

        {/* 3. Balanzas y venta por peso (solo en Funciones del POS y Carta) */}
        {showPos && (
        <div className="rounded-2xl bg-navy/60 border border-ivory/10 p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <Scale className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-bold text-ivory">Venta por peso fraccionado (kg/gr) y Balanzas</p>
                <p className="text-xs text-ivory/55 mt-0.5">
                  Permite vender productos por kg/gr/lt, calcular por importe en el POS, leer etiquetas EAN-13 de balanza (<code>20xxxxx</code> / <code>21xxxxx</code>) y conectar balanza por USB/Serial.
                </p>
              </div>
            </div>
            <input
              type="checkbox"
              checked={weighingScaleEnabled}
              onChange={(e) => setWeighingScaleEnabled(e.target.checked)}
              className="w-4 h-4 accent-gold cursor-pointer mt-1"
            />
          </div>
          {weighingScaleEnabled && (
            <div className="pl-6 pt-2.5 border-t border-ivory/10 space-y-2">
              <p className="text-xs font-semibold text-ivory/75">Probador rápido de etiqueta EAN-13 de balanza (Systel / Kretz):</p>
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

        {/* 4. Modificadores con precio */}
        {showPos && (
        <div className="rounded-2xl bg-navy/60 border border-ivory/10 p-4 flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Plus className="w-4 h-4 text-violet-400 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-bold text-ivory flex items-center gap-2 flex-wrap">
                Modificadores y adicionales con precio
                {!canPlusOps && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-gold/15 text-gold border border-gold/35">Plan Plus+</span>
                )}
              </p>
              <p className="text-xs text-ivory/55 mt-0.5">
                Habilita grupos de opciones por plato (ej: guarniciones, tamaños, extras con costo) en Carta Digital QR y POS.
              </p>
            </div>
          </div>
          <input
            type="checkbox"
            disabled={!canPlusOps}
            checked={canPlusOps && modifiersEnabled}
            onChange={(e) => setModifiersEnabled(e.target.checked)}
            className="w-4 h-4 accent-gold cursor-pointer mt-1 disabled:opacity-40 disabled:cursor-not-allowed"
          />
        </div>
        )}

        {/* 5. Recetas / Escandallos */}
        {showPos && (
        <div className="rounded-2xl bg-navy/60 border border-ivory/10 p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <ChefHat className="w-4 h-4 text-orange-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-bold text-ivory flex items-center gap-2 flex-wrap">
                  Recetas / Escandallos (descuento automático de insumos)
                  {!canPlusOps && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-gold/15 text-gold border border-gold/35">Plan Plus+</span>
                  )}
                </p>
                <p className="text-xs text-ivory/55 mt-0.5">
                  Vinculá platos con insumos del Inventario para calcular costo real/margen y descontar stock automáticamente al vender.
                </p>
              </div>
            </div>
            <input
              type="checkbox"
              disabled={!canPlusOps}
              checked={canPlusOps && recipesEnabled}
              onChange={(e) => setRecipesEnabled(e.target.checked)}
              className="w-4 h-4 accent-gold cursor-pointer mt-1 disabled:opacity-40 disabled:cursor-not-allowed"
            />
          </div>
          {recipesEnabled && (
            <div className="pl-6 pt-2.5 border-t border-ivory/10 space-y-2">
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
                  <p className="text-[11px] opacity-75 mt-0.5">No frena la caja en hora pico; descuenta el insumo y dispara alerta para reponer.</p>
                </button>
                <button
                  type="button"
                  onClick={() => setAllowNegativeRecipeStock(false)}
                  className={`text-left p-3 rounded-xl border text-xs transition-colors ${
                    !allowNegativeRecipeStock ? 'bg-gold/15 border-gold text-ivory' : 'bg-navy border-ivory/10 text-ivory/60'
                  }`}
                >
                  <p className="font-bold">Bloquear venta si falta insumo</p>
                  <p className="text-[11px] opacity-75 mt-0.5">Control estricto de inventario: impide cobrar si un ingrediente llega a 0.</p>
                </button>
              </div>
            </div>
          )}
        </div>
        )}

        {/* 6. Mercado Pago QR / Point */}
        {showPos && (
        <div className="rounded-2xl bg-navy/60 border border-ivory/10 p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <QrCode className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-bold text-ivory flex items-center gap-2 flex-wrap">
                  Cobro con QR dinámico / Mercado Pago Point
                  {!canMpPoint && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-500/15 text-purple-300 border border-purple-500/35">Plan Pro</span>
                  )}
                </p>
                <p className="text-xs text-ivory/55 mt-0.5">
                  Genera un cobro con el monto exacto desde el POS y lo muestra en el Visor Cliente. Sin IDs configurados funciona en modo prueba local.
                </p>
              </div>
            </div>
            <input
              type="checkbox"
              disabled={!canMpPoint}
              checked={canMpPoint && mpPointEnabled}
              onChange={(e) => setMpPointEnabled(e.target.checked)}
              className="w-4 h-4 accent-gold cursor-pointer mt-1 disabled:opacity-40 disabled:cursor-not-allowed"
            />
          </div>
          {mpPointEnabled && (
            <div className="pl-6 pt-2.5 border-t border-ivory/10 space-y-3">
              {/* Conexión OAuth en 1 clic */}
              <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/5 p-3 flex flex-wrap items-center justify-between gap-3">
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

        {/* 7. Sectores de comanda (Cocina / Barra) */}
        {showPos && (
        <div className="rounded-2xl bg-navy/60 border border-ivory/10 p-4 space-y-3">
          <div>
            <p className="text-sm font-bold text-ivory">Sectores de comanda (Cocina / Barra)</p>
            <p className="text-xs text-ivory/55 mt-0.5">
              Opcional: creá sectores para separar comandas de cocina, barra o parrilla.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {sectors.map((s) => (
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
            ))}
          </div>
          <div className="flex items-center gap-2">
            <input
              value={newSectorName}
              onChange={(e) => setNewSectorName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addSector(); } }}
              placeholder="Ej: Cocina, Barra, Parrilla..."
              className="flex-1 max-w-xs bg-navy border border-ivory/15 rounded-xl px-3 py-1.5 text-xs text-ivory outline-none focus:border-gold"
            />
            <button
              type="button"
              onClick={addSector}
              className="px-3 py-1.5 rounded-xl bg-gold/15 hover:bg-gold/25 border border-gold/30 text-xs font-bold text-gold"
            >
              + Agregar sector
            </button>
          </div>
        </div>
        )}
        {/* 8. Precios en Moneda Extranjera (USD / EUR) + Selector en Carta Pública */}
        {showPos && (
        <div className="rounded-2xl bg-navy/60 border border-ivory/10 p-4 space-y-3 xl:col-span-2">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <DollarSign className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-bold text-ivory">Precios en Moneda Extranjera (USD / EUR) y Conversor en Carta Pública</p>
                <p className="text-xs text-ivory/55 mt-0.5">
                  Cargá productos en USD o EUR con conversión automática a pesos según la cotización del día (Dólar Blue Venta por defecto), y habilitá el selector ARS / USD / EUR para clientes extranjeros en Carta Pública.
                </p>
              </div>
            </div>
            <input
              type="checkbox"
              checked={multiCurrencyEnabled}
              onChange={(e) => setMultiCurrencyEnabled(e.target.checked)}
              className="w-4 h-4 accent-gold cursor-pointer mt-1"
            />
          </div>

          {(multiCurrencyEnabled || publicCurrencySwitcher) && (
            <div className="pl-6 pt-3 border-t border-ivory/10 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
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
                      <span className="text-ivory/50"> (permite que turistas vean todos los precios en su moneda)</span>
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
                    Actualizar cotización ahora
                  </button>
                )}
              </div>

              <p className="text-[11px] text-ivory/45">
                {usdRateMode !== 'MANUAL'
                  ? 'Se actualiza automáticamente cada 1 hora (USD Blue Venta y Euro Blue Venta).'
                  : 'Modo manual: los precios se recalculan cuando modificás y guardás la cotización.'}
                {tenant?.currencyRateUpdatedAt
                  ? ` Última actualización: ${new Date(tenant.currencyRateUpdatedAt).toLocaleString('es-AR')}`
                  : ''}
              </p>
            </div>
          )}
        </div>
        )}
        </div>

        <div className="flex justify-end pt-2 border-t border-ivory/10">
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gold hover:bg-gold-light text-navy font-bold text-sm disabled:opacity-50 transition-colors"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            {mode === 'hardware' ? 'Guardar Hardware' : mode === 'pos' ? 'Guardar Funciones POS' : 'Guardar Hardware y Operativa'}
          </button>
        </div>

        {showHardware && (
          <div className="pt-2 border-t border-ivory/10">
            <OfflineDeviceCard />
          </div>
        )}
      </div>
    </div>
  );
}
