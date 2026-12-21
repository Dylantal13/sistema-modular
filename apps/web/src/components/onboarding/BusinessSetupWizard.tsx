'use client';

import { useState, useMemo } from 'react';
import {
  Store, UtensilsCrossed, Truck, Clock, Package, Palette,
  Printer, CheckCircle2, ArrowRight, ArrowLeft, X, Loader2,
  Wallet, QrCode, MonitorSmartphone, Check, Users,
  LayoutGrid, Zap, FolderOpen, Plus, Trash2, Sparkles, Scale, Monitor, SlidersHorizontal, ChefHat, QrCode as QrIcon, Info, DollarSign, WifiOff,
} from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { useUiMode, type UiMode } from '@/context/UiModeContext';
import { BUSINESS_PROFILES, type BusinessProfileKey } from '@/lib/business-profiles';
import { DEFAULT_THEME_ACCENT, applyThemeAccentColor } from '@/lib/theme-accent';
import {
  saveTicketSettings,
  getTicketSettings,
  pickTicketDirectory,
  type TicketPaperSize,
} from '@/lib/ticket-printer';
import { getOrCreateBrowserDeviceKey } from '@/components/settings/LinkedDevicesCard';
import { getDefaultTagsForProfile, getTenantProductTags } from '@/lib/product-tags';
import { normalizePlanKey, PLAN_TIER_RANK } from '@/lib/plan-catalog';
import { getLocalDeviceId, detectDefaultDeviceName } from '@/lib/offline-device';

type DayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
type ShiftRange = { open: string; close: string };
type HoursMap = Record<DayKey, { enabled: boolean; shifts: ShiftRange[] }>;

const DAYS: { key: DayKey; label: string }[] = [
  { key: 'mon', label: 'Lun' },
  { key: 'tue', label: 'Mar' },
  { key: 'wed', label: 'Mié' },
  { key: 'thu', label: 'Jue' },
  { key: 'fri', label: 'Vie' },
  { key: 'sat', label: 'Sáb' },
  { key: 'sun', label: 'Dom' },
];

const DEFAULT_HOURS: HoursMap = {
  mon: { enabled: true, shifts: [{ open: '09:00', close: '21:00' }] },
  tue: { enabled: true, shifts: [{ open: '09:00', close: '21:00' }] },
  wed: { enabled: true, shifts: [{ open: '09:00', close: '21:00' }] },
  thu: { enabled: true, shifts: [{ open: '09:00', close: '21:00' }] },
  fri: { enabled: true, shifts: [{ open: '09:00', close: '21:00' }] },
  sat: { enabled: true, shifts: [{ open: '09:00', close: '21:00' }] },
  sun: { enabled: false, shifts: [{ open: '10:00', close: '18:00' }] },
};

const PROFILE_OPTIONS: { key: BusinessProfileKey; label: string; desc: string }[] = [
  { key: 'GASTRONOMY', label: 'Restaurante / Gastronómico', desc: 'Restaurante, bar, café, pizzería o rotisería (Carta Digital QR, mesas, pedidos y cocina; inventario solo para insumos).' },
  { key: 'RETAIL', label: 'Comercio / Retail', desc: 'Ferretería, kiosco, almacén, indumentaria, librería o bazar (POS con inventario, stock, SKU y compras).' },
  { key: 'SERVICES', label: 'Servicios', desc: 'Peluquería, estética, gimnasio, consultorio o taller (catálogo de servicios, agenda de turnos, abonos y clientes).' },
];

const COLOR_SWATCHES = [
  { name: 'Dorado original', hex: DEFAULT_THEME_ACCENT },
  { name: 'Azul cielo', hex: '#38bdf8' },
  { name: 'Esmeralda', hex: '#10b981' },
  { name: 'Violeta', hex: '#a855f7' },
  { name: 'Coral', hex: '#f43f5e' },
  { name: 'Naranja', hex: '#f97316' },
];

const TOGGLEABLE_MODULES: { key: string; label: string; subFlag?: string; employeeEligible?: boolean }[] = [
  { key: 'hasPOS', label: 'Punto de Venta (POS)', subFlag: 'hasPOS', employeeEligible: true },
  { key: 'mod:inventory', label: 'Inventario / Catálogo', employeeEligible: true },
  { key: 'hasMenu', label: 'Carta Digital QR', subFlag: 'hasMenu', employeeEligible: true },
  { key: 'mod:pedidos', label: 'Pedidos en Vivo (KDS)', subFlag: 'hasOnlineOrders', employeeEligible: true },
  { key: 'hasTables', label: 'Mesas y Salón', subFlag: 'hasTables', employeeEligible: true },
  { key: 'hasCashRegister', label: 'Control de Caja', subFlag: 'hasCashRegister', employeeEligible: true },
  { key: 'hasAppointments', label: 'Turnos y Agenda', subFlag: 'hasAppointments', employeeEligible: true },
  { key: 'mod:abonos', label: 'Abonos y Cuotas', subFlag: 'hasCRM', employeeEligible: false },
  { key: 'hasCRM', label: 'Clientes (CRM)', subFlag: 'hasCRM', employeeEligible: true },
  { key: 'hasCreditAccount', label: 'Cuenta Corriente', subFlag: 'hasCreditAccount', employeeEligible: false },
  { key: 'hasBilling', label: 'Facturación ARCA / AFIP', subFlag: 'hasBilling', employeeEligible: true },
  { key: 'hasSuppliers', label: 'Proveedores y Compras', subFlag: 'hasSuppliers', employeeEligible: false },
  { key: 'hasExpenses', label: 'Gastos Operativos', subFlag: 'hasExpenses', employeeEligible: false },
  { key: 'hasQuotes', label: 'Presupuestos', subFlag: 'hasQuotes', employeeEligible: true },
  { key: 'hasReturns', label: 'Devoluciones', subFlag: 'hasReturns', employeeEligible: true },
  { key: 'hasExpiry', label: 'Vencimientos y Lotes', subFlag: 'hasExpiry', employeeEligible: false },
];

export type StepId = 'store' | 'profile' | 'delivery' | 'hours' | 'modules' | 'hardware' | 'appearance' | 'device' | 'summary';

interface BusinessSetupWizardProps {
  onClose: () => void;
  isManualReplay?: boolean;
  initialStep?: StepId;
}

export default function BusinessSetupWizard({ onClose, isManualReplay = false, initialStep }: BusinessSetupWizardProps) {
  const { tenant, subscription, refreshSession } = useAuth();
  const { uiMode, setUiMode } = useUiMode();

  const isMenuOnly = Boolean(subscription?.hasMenu && !subscription?.hasPOS);
  const tierRank = PLAN_TIER_RANK[normalizePlanKey(subscription?.plan)];
  const canCashDrawer = Boolean(subscription?.hasPOS);
  const canPlusOps = tierRank >= 2;
  const canMpPoint = Boolean(subscription?.hasPaymentGateway || tierRank >= 3);

  // Step 1: Datos del comercio
  const [storeName, setStoreName] = useState(tenant?.name ?? '');
  const [phone, setPhone] = useState(tenant?.phone ?? '');
  const [address, setAddress] = useState(tenant?.address ?? '');

  // Step 2: Rubro y perfil
  const [businessProfile, setBusinessProfile] = useState<BusinessProfileKey>(
    ((tenant?.businessProfile ?? (isMenuOnly ? 'GASTRONOMY' : 'RETAIL')).toUpperCase() as BusinessProfileKey),
  );
  const [posCatalogSource, setPosCatalogSource] = useState<'INVENTORY' | 'MENU' | 'BOTH'>(
    ((tenant?.posCatalogSource ?? (isMenuOnly ? 'MENU' : 'INVENTORY')).toUpperCase() as 'INVENTORY' | 'MENU' | 'BOTH'),
  );

  // Step 3: Modalidades de entrega
  const [operatesWithTables, setOperatesWithTables] = useState(tenant?.operatesWithTables ?? true);
  const [deliveryModes, setDeliveryModes] = useState<string[]>(
    tenant?.deliveryModes?.length ? tenant.deliveryModes : ['TABLE', 'TAKEAWAY', 'DELIVERY'],
  );

  // Step 4: Horarios, caja y carta
  const [useHours, setUseHours] = useState(
    Boolean(tenant?.autoCashOpenEnabled || tenant?.autoCashCloseEnabled || tenant?.menuHoursEnabled || tenant?.businessHours),
  );
  const [autoCashOpenEnabled, setAutoCashOpenEnabled] = useState(Boolean(tenant?.autoCashOpenEnabled));
  const [autoCashCloseEnabled, setAutoCashCloseEnabled] = useState(Boolean(tenant?.autoCashCloseEnabled));
  const [menuHoursEnabled, setMenuHoursEnabled] = useState(Boolean(tenant?.menuHoursEnabled));
  const [menuOrderCutoffMinutes, setMenuOrderCutoffMinutes] = useState<number>(Number(tenant?.menuOrderCutoffMinutes ?? 15));
  const [hours, setHours] = useState<HoursMap>(() => {
    const src = tenant?.businessHours ?? {};
    const merged: HoursMap = {
      mon: { enabled: DEFAULT_HOURS.mon.enabled, shifts: DEFAULT_HOURS.mon.shifts.map((s) => ({ ...s })) },
      tue: { enabled: DEFAULT_HOURS.tue.enabled, shifts: DEFAULT_HOURS.tue.shifts.map((s) => ({ ...s })) },
      wed: { enabled: DEFAULT_HOURS.wed.enabled, shifts: DEFAULT_HOURS.wed.shifts.map((s) => ({ ...s })) },
      thu: { enabled: DEFAULT_HOURS.thu.enabled, shifts: DEFAULT_HOURS.thu.shifts.map((s) => ({ ...s })) },
      fri: { enabled: DEFAULT_HOURS.fri.enabled, shifts: DEFAULT_HOURS.fri.shifts.map((s) => ({ ...s })) },
      sat: { enabled: DEFAULT_HOURS.sat.enabled, shifts: DEFAULT_HOURS.sat.shifts.map((s) => ({ ...s })) },
      sun: { enabled: DEFAULT_HOURS.sun.enabled, shifts: DEFAULT_HOURS.sun.shifts.map((s) => ({ ...s })) },
    };
    for (const d of DAYS) {
      const item = src[d.key];
      if (!item) continue;
      if (Array.isArray(item.shifts) && item.shifts.length > 0) {
        merged[d.key] = { enabled: Boolean(item.enabled), shifts: item.shifts.map((s) => ({ open: s.open, close: s.close })) };
      } else if (item.open && item.close) {
        merged[d.key] = { enabled: Boolean(item.enabled), shifts: [{ open: item.open, close: item.close }] };
      }
    }
    return merged;
  });

  // Step 5: Módulos y empleados
  const [disabledModules, setDisabledModules] = useState<string[]>(tenant?.disabledModules ?? []);
  const [employeeAllowedModules, setEmployeeAllowedModules] = useState<string[]>(
    tenant?.employeeAllowedModules ?? ['hasPOS', 'mod:inventory', 'hasMenu'],
  );

  // Step 6: Colores e interfaz
  const [themeAccentColor, setThemeAccentColor] = useState<string>(tenant?.themeAccentColor || DEFAULT_THEME_ACCENT);
  const [selectedUiMode, setSelectedUiMode] = useState<UiMode>(uiMode);
  const [menuTheme, setMenuTheme] = useState<'DARK' | 'LIGHT'>(tenant?.menuTheme === 'LIGHT' ? 'LIGHT' : 'DARK');
  const [customTags, setCustomTags] = useState<string[]>(() =>
    getTenantProductTags(tenant?.customProductTags, tenant?.businessProfile),
  );
  const [tagsTouched, setTagsTouched] = useState(Boolean(tenant?.customProductTags?.length));
  const [newTagDraft, setNewTagDraft] = useState('');

  // Step 7: Dispositivo e impresión
  const [deviceName, setDeviceName] = useState('');
  const [ticketPaperSize, setTicketPaperSize] = useState<TicketPaperSize>(
    (tenant?.ticketPaperSize as TicketPaperSize) || '80mm',
  );
  const [ticketFooterText, setTicketFooterText] = useState(
    tenant?.ticketFooterText ?? '¡Gracias por tu compra!',
  );
  const [ticketAutoSavePdf, setTicketAutoSavePdf] = useState(Boolean(tenant?.ticketAutoSavePdf));
  const [ticketFolderName, setTicketFolderName] = useState<string | null>(() => getTicketSettings().folderName ?? null);
  const [pickingFolder, setPickingFolder] = useState(false);

  const [saving, setSaving] = useState(false);
  const [skipping, setSkipping] = useState(false);
  const [showWelcome, setShowWelcome] = useState(!isManualReplay && !initialStep);

  // Hardware & Operativa avanzada (100% opt-in)
  const [cashDrawerEnabled, setCashDrawerEnabled] = useState(Boolean(tenant?.cashDrawerEnabled));
  const [cashDrawerAutoOpen, setCashDrawerAutoOpen] = useState(tenant?.cashDrawerAutoOpen !== false);
  const [customerDisplayEnabled, setCustomerDisplayEnabled] = useState(Boolean(tenant?.customerDisplayEnabled));
  const [weighingScaleEnabled, setWeighingScaleEnabled] = useState(Boolean(tenant?.weighingScaleEnabled));
  const [modifiersEnabled, setModifiersEnabled] = useState(Boolean(tenant?.modifiersEnabled));
  const [recipesEnabled, setRecipesEnabled] = useState(Boolean(tenant?.recipesEnabled));
  const [allowNegativeRecipeStock, setAllowNegativeRecipeStock] = useState(tenant?.allowNegativeRecipeStock !== false);
  const [mpPointEnabled, setMpPointEnabled] = useState(Boolean(tenant?.mpPointEnabled));
  const [multiCurrencyEnabled, setMultiCurrencyEnabled] = useState(Boolean(tenant?.multiCurrencyEnabled));
  const [publicCurrencySwitcher, setPublicCurrencySwitcher] = useState(Boolean(tenant?.publicCurrencySwitcher));
  const [setAsOfflinePrimary, setSetAsOfflinePrimary] = useState(
    Boolean(tenant?.offlinePrimaryDeviceId && tenant.offlinePrimaryDeviceId === getLocalDeviceId()),
  );

  // Pasos dinámicos según el plan y el rubro elegido
  const steps = useMemo<{ id: StepId; label: string }[]>(() => {
    const list: { id: StepId; label: string }[] = [
      { id: 'store', label: 'Tu comercio' },
    ];
    if (!isMenuOnly) {
      list.push({ id: 'profile', label: 'Rubro' });
    }
    if (!isMenuOnly && (businessProfile === 'GASTRONOMY' || businessProfile === 'HYBRID') && (subscription?.hasMenu || subscription?.hasTables)) {
      list.push({ id: 'delivery', label: 'Modalidades' });
    }
    if (subscription?.hasCashRegister || subscription?.hasMenu) {
      list.push({ id: 'hours', label: 'Horarios' });
    }
    if (!isMenuOnly) {
      list.push({ id: 'modules', label: 'Módulos' });
    }
    list.push({ id: 'hardware', label: 'Hardware y Operativa' });
    list.push({ id: 'appearance', label: 'Apariencia' });
    if (subscription?.hasPOS) {
      list.push({ id: 'device', label: 'Equipo y Tickets' });
    }
    list.push({ id: 'summary', label: 'Resumen' });
    return list;
  }, [isMenuOnly, businessProfile, subscription?.hasMenu, subscription?.hasTables, subscription?.hasCashRegister, subscription?.hasPOS]);

  const [stepIdx, setStepIdx] = useState(() => {
    if (!initialStep) return 0;
    const found = ['store', 'profile', 'delivery', 'hours', 'modules', 'hardware', 'appearance', 'device', 'summary'].indexOf(initialStep);
    return found >= 0 ? found : 0;
  });
  const safeIdx = Math.min(stepIdx, steps.length - 1);
  const currentStep = steps[safeIdx];

  const availableModules = useMemo(() => {
    return TOGGLEABLE_MODULES.filter((m) => {
      if (!m.subFlag) return true;
      return Boolean((subscription as unknown as Record<string, unknown>)?.[m.subFlag]);
    });
  }, [subscription]);

  const applyProfileChoice = (key: BusinessProfileKey) => {
    const cfg = BUSINESS_PROFILES[key];
    setBusinessProfile(key);
    setPosCatalogSource(cfg.posCatalogSource);
    setOperatesWithTables(cfg.operatesWithTables);
    setDeliveryModes(cfg.operatesWithTables ? ['TABLE', 'TAKEAWAY', 'DELIVERY'] : ['TAKEAWAY', 'DELIVERY']);
    setDisabledModules([...cfg.defaultDisabledModules]);
  };

  const handlePickPdfFolder = async () => {
    setPickingFolder(true);
    try {
      const res = await pickTicketDirectory();
      if (res.ok && res.folderName) {
        setTicketFolderName(res.folderName);
        setTicketAutoSavePdf(true);
        saveTicketSettings({ autoSavePdf: true, folderName: res.folderName });
        toast.success(`Carpeta "${res.folderName}" configurada para guardar tickets PDF`);
      } else if (res.error) {
        toast.error(res.error);
      }
    } finally {
      setPickingFolder(false);
    }
  };

  const toggleDeliveryMode = (mode: 'TABLE' | 'TAKEAWAY' | 'DELIVERY') => {
    setDeliveryModes((prev) => {
      const has = prev.includes(mode);
      const next = has ? prev.filter((m) => m !== mode) : [...prev, mode];
      if (next.length === 0) return prev;
      if (mode === 'TABLE') setOperatesWithTables(!has);
      return next;
    });
  };

  const toggleModuleActive = (key: string) => {
    setDisabledModules((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  };

  const toggleEmployeeModule = (key: string) => {
    setEmployeeAllowedModules((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  };

  const handleSkip = async () => {
    if (isManualReplay) {
      onClose();
      return;
    }
    setSkipping(true);
    try {
      await api.patch('/auth/tenant', { onboardingCompleted: true });
      await refreshSession();
      toast.info('Podés volver a ejecutar el asistente cuando quieras desde Configuración');
      onClose();
    } catch {
      onClose();
    } finally {
      setSkipping(false);
    }
  };

  const handleFinish = async () => {
    if (storeName.trim().length < 2) {
      toast.error('El nombre del comercio debe tener al menos 2 caracteres');
      setStepIdx(0);
      return;
    }
    setSaving(true);
    try {
      const finalDisabled = [...disabledModules];
      if (!operatesWithTables && !finalDisabled.includes('hasTables')) {
        finalDisabled.push('hasTables');
      }

      const payload: Record<string, unknown> = {
        name: storeName.trim(),
        phone: phone.trim() || null,
        address: address.trim() || null,
        themeAccentColor: themeAccentColor === DEFAULT_THEME_ACCENT ? null : themeAccentColor,
        onboardingCompleted: true,
      };

      if (!isMenuOnly) {
        payload.businessProfile = businessProfile;
        payload.businessPreset = null;
        payload.posCatalogSource = posCatalogSource;
        payload.operatesWithTables = operatesWithTables;
        payload.deliveryModes = deliveryModes;
        payload.disabledModules = finalDisabled;
        if (subscription?.hasHR) {
          payload.employeeAllowedModules = employeeAllowedModules;
        }
      }

      if (subscription?.hasCashRegister || subscription?.hasMenu) {
        if (useHours) {
          const payloadHours: Record<string, { enabled: boolean; open: string; close: string; shifts: ShiftRange[] }> = {};
          for (const d of DAYS) {
            const cfg = hours[d.key];
            const first = cfg.shifts[0] ?? { open: '09:00', close: '21:00' };
            payloadHours[d.key] = { enabled: cfg.enabled, open: first.open, close: first.close, shifts: cfg.shifts };
          }
          payload.businessHours = payloadHours;
        } else {
          payload.businessHours = null;
        }
        if (subscription?.hasCashRegister) {
          payload.autoCashOpenEnabled = useHours ? autoCashOpenEnabled : false;
          payload.autoCashCloseEnabled = useHours ? autoCashCloseEnabled : false;
          payload.autoCashEnabled = useHours ? (autoCashOpenEnabled || autoCashCloseEnabled) : false;
        }
        if (subscription?.hasMenu) {
          payload.menuHoursEnabled = useHours ? menuHoursEnabled : false;
          payload.menuOrderCutoffMinutes = Math.max(0, Math.min(240, Math.floor(Number(menuOrderCutoffMinutes) || 0)));
        }
      }
      if (subscription?.hasPOS) {
        payload.ticketPaperSize = ticketPaperSize;
        payload.ticketFooterText = ticketFooterText.trim() || null;
        payload.ticketAutoSavePdf = ticketAutoSavePdf;
      }

      if (canCashDrawer) {
        payload.cashDrawerEnabled = cashDrawerEnabled;
        payload.cashDrawerAutoOpen = cashDrawerAutoOpen;
      }
      payload.weighingScaleEnabled = weighingScaleEnabled;
      if (canPlusOps) {
        payload.customerDisplayEnabled = customerDisplayEnabled;
        payload.modifiersEnabled = modifiersEnabled;
        payload.recipesEnabled = recipesEnabled;
        payload.allowNegativeRecipeStock = allowNegativeRecipeStock;
      }
      if (canMpPoint) {
        payload.mpPointEnabled = mpPointEnabled;
      }
      payload.multiCurrencyEnabled = multiCurrencyEnabled;
      payload.publicCurrencySwitcher = publicCurrencySwitcher;
      if (setAsOfflinePrimary) {
        payload.offlinePrimaryDeviceId = getLocalDeviceId();
        payload.offlinePrimaryDeviceName = deviceName.trim() || detectDefaultDeviceName();
      }

      await api.patch('/auth/tenant', payload);

      // Aplicar modo de interfaz elegido
      if (selectedUiMode !== uiMode) {
        await setUiMode(selectedUiMode);
      }

      // Guardar preferencias de impresión local y vincular este dispositivo si ingresó nombre
      if (subscription?.hasPOS) {
        saveTicketSettings({
          paperSize: ticketPaperSize,
          footerText: ticketFooterText.trim() || '¡Gracias por tu compra!',
          autoSavePdf: ticketAutoSavePdf,
          ...(deviceName.trim().length >= 2 ? { stationName: deviceName.trim() } : {}),
        });
        if (deviceName.trim().length >= 2) {
          const deviceKey = getOrCreateBrowserDeviceKey();
          const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
          const platform = /Android/i.test(ua) ? 'Android' : /iPad|iPhone/i.test(ua) ? 'iOS' : /Windows/i.test(ua) ? 'Windows' : /Mac/i.test(ua) ? 'macOS' : 'PC';
          const browser = /Edg\//i.test(ua) ? 'Edge' : /Chrome\//i.test(ua) ? 'Chrome' : /Firefox\//i.test(ua) ? 'Firefox' : /Safari\//i.test(ua) ? 'Safari' : 'Navegador';
          await api.post('/devices', {
            deviceKey,
            name: deviceName.trim(),
            platform,
            browser,
          }).catch(() => {});
        }
      }

      applyThemeAccentColor(themeAccentColor === DEFAULT_THEME_ACCENT ? null : themeAccentColor);
      await refreshSession();
      toast.success('¡Tu comercio quedó configurado y listo para usar!');
      onClose();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al guardar la configuración inicial');
    } finally {
      setSaving(false);
    }
  };

  const progressPct = Math.round(((safeIdx + 1) / steps.length) * 100);

  if (showWelcome) {
    return (
      <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/80 backdrop-blur-md p-4 overflow-y-auto">
        <div className="w-full max-w-xl bg-navy-light border border-gold/30 rounded-3xl shadow-2xl overflow-hidden animate-scale-in p-6 sm:p-8 space-y-6 text-center">
          <div className="w-16 h-16 rounded-2xl bg-gold/15 border border-gold/35 flex items-center justify-center mx-auto">
            <Sparkles className="w-8 h-8 text-gold" />
          </div>
          <div className="space-y-2">
            <p className="text-xs font-extrabold uppercase tracking-widest text-gold">Primer inicio</p>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-ivory tracking-tight">
              ¡Bienvenido{storeName ? ` a ${storeName}` : ''}!
            </h2>
            <p className="text-sm text-ivory/75 leading-relaxed max-w-md mx-auto">
              Ahora te ayudaremos a configurar todo en tu negocio en menos de 2 minutos. En cada paso te explicamos de forma simple qué hace cada opción y cómo impacta en tu día a día.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-left">
            <div className="p-3.5 rounded-2xl bg-navy/70 border border-ivory/10">
              <p className="text-xs font-bold text-ivory">1. Rubro y módulos</p>
              <p className="text-[11px] text-ivory/55 mt-1">Activás solo lo que usás para mantener tu pantalla limpia y rápida.</p>
            </div>
            <div className="p-3.5 rounded-2xl bg-navy/70 border border-ivory/10">
              <p className="text-xs font-bold text-ivory">2. Hardware y caja</p>
              <p className="text-[11px] text-ivory/55 mt-1">Impresora, cajón de dinero, balanza, visor cliente, modificadores o recetas.</p>
            </div>
            <div className="p-3.5 rounded-2xl bg-navy/70 border border-ivory/10">
              <p className="text-xs font-bold text-ivory">3. 100% modificable</p>
              <p className="text-[11px] text-ivory/55 mt-1">Podés cambiar cualquier ajuste o reabrir este asistente desde Configuración.</p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => setShowWelcome(false)}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-3 rounded-xl bg-gold hover:bg-gold-light text-navy font-extrabold text-sm shadow-lg shadow-gold/25 transition-all"
            >
              Comenzar configuración
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleSkip}
              disabled={skipping}
              className="w-full sm:w-auto px-5 py-3 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/65 hover:text-ivory transition-colors"
            >
              Configurar después
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/80 backdrop-blur-md p-3 sm:p-6 overflow-y-auto">
      <div className="w-full max-w-3xl bg-navy-light border border-gold/25 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh] animate-scale-in">
        {/* Header + progreso */}
        <div className="px-6 py-4 border-b border-gold/15 bg-navy/60 space-y-3 shrink-0">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-base font-extrabold text-ivory truncate">
                Configuración inicial de tu negocio
              </h2>
              <p className="text-xs text-ivory/50">
                Paso {safeIdx + 1} de {steps.length} · {currentStep.label}
              </p>
            </div>
            <button
              type="button"
              onClick={handleSkip}
              disabled={skipping || saving}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/10 text-xs text-ivory/60 hover:text-ivory transition-colors shrink-0"
            >
              {isManualReplay ? <X className="w-3.5 h-3.5" /> : null}
              {isManualReplay ? 'Cerrar' : 'Configurar después'}
            </button>
          </div>

          {/* Barra de progreso */}
          <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full bg-gold rounded-full transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        {/* Contenido scrollable del paso */}
        <div className="p-6 overflow-y-auto flex-1 space-y-5">
          {/* PASO 1: Datos del comercio */}
          {currentStep.id === 'store' && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-gold">
                <Store className="w-5 h-5" />
                <h3 className="text-lg font-bold text-ivory">¿Cómo se llama y dónde está tu comercio?</h3>
              </div>
              <p className="text-xs text-ivory/55">
                Estos datos aparecen en el encabezado de tus tickets, facturas y en tu Carta Digital QR.
              </p>

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-ivory/65 mb-1.5">Nombre del comercio *</label>
                  <input
                    type="text"
                    value={storeName}
                    onChange={(e) => setStoreName(e.target.value)}
                    placeholder="Ej: Café Central, Ferretería del Sur..."
                    className="w-full bg-navy border border-ivory/15 focus:border-gold text-ivory text-sm rounded-xl px-4 py-2.5 outline-none"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-ivory/65 mb-1.5">Teléfono / WhatsApp</label>
                    <input
                      type="text"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="Ej: 11 5555-1234"
                      className="w-full bg-navy border border-ivory/15 focus:border-gold text-ivory text-sm rounded-xl px-4 py-2.5 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-ivory/65 mb-1.5">Dirección del local</label>
                    <input
                      type="text"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="Ej: Av. Rivadavia 1234"
                      className="w-full bg-navy border border-ivory/15 focus:border-gold text-ivory text-sm rounded-xl px-4 py-2.5 outline-none"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* PASO 2: Rubro y perfil operativo */}
          {currentStep.id === 'profile' && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-gold">
                <UtensilsCrossed className="w-5 h-5" />
                <h3 className="text-lg font-bold text-ivory">¿Qué tipo de negocio tenés?</h3>
              </div>
              <p className="text-xs text-ivory/55">
                Al elegir tu perfil adaptamos automáticamente el POS, el catálogo y los módulos visibles.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {PROFILE_OPTIONS.map((opt) => {
                  const active = businessProfile === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => applyProfileChoice(opt.key)}
                      className={`text-left p-4 rounded-2xl border transition-all ${
                        active
                          ? 'bg-gold/12 border-gold text-ivory shadow-lg shadow-gold/10'
                          : 'bg-navy/60 border-ivory/10 text-ivory/75 hover:border-ivory/25'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold">{opt.label}</span>
                        {active && <Check className="w-4 h-4 text-gold shrink-0" />}
                      </div>
                      <p className="text-[11px] text-ivory/50 mt-1.5 leading-relaxed">{opt.desc}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* PASO 3: Modalidades de entrega */}
          {currentStep.id === 'delivery' && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-gold">
                <Truck className="w-5 h-5" />
                <h3 className="text-lg font-bold text-ivory">¿Cómo atendés a tus clientes?</h3>
              </div>
              <p className="text-xs text-ivory/55">
                Seleccioná las modalidades que ofrecés. Si desactivás Mesas, ocultamos el módulo de Mesas para mantener el menú limpio.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {[
                  { key: 'TABLE' as const, label: 'Mesas en salón', desc: 'Consumo en el local con mapa de mesas.' },
                  { key: 'TAKEAWAY' as const, label: 'Retiro en local', desc: 'El cliente retira su pedido por mostrador.' },
                  { key: 'DELIVERY' as const, label: 'Delivery / Envío', desc: 'Envíos a domicilio con dirección y notas.' },
                ].map((m) => {
                  const active = deliveryModes.includes(m.key);
                  return (
                    <button
                      key={m.key}
                      type="button"
                      onClick={() => toggleDeliveryMode(m.key)}
                      className={`text-left p-4 rounded-2xl border transition-all ${
                        active
                          ? 'bg-emerald-500/10 border-emerald-500/40 text-ivory'
                          : 'bg-navy/60 border-ivory/10 text-ivory/60 hover:border-ivory/25'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-sm font-bold">{m.label}</span>
                        <span className={`w-5 h-5 rounded-full flex items-center justify-center border ${
                          active ? 'bg-emerald-500 border-emerald-400 text-navy' : 'border-ivory/20'
                        }`}>
                          {active && <Check className="w-3 h-3" />}
                        </span>
                      </div>
                      <p className="text-[11px] text-ivory/50">{m.desc}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* PASO 4: Horarios, Caja automática y Carta Pública */}
          {currentStep.id === 'hours' && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-gold">
                <Clock className="w-5 h-5" />
                <h3 className="text-lg font-bold text-ivory">¿Querés configurar tus horarios de atención?</h3>
              </div>
              <p className="text-xs text-ivory/55">
                Opcional · Te permite abrir/cerrar la caja automáticamente y mostrar los horarios en tu Carta Pública.
              </p>

              <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-navy/60 border border-ivory/15 cursor-pointer">
                <div>
                  <p className="text-xs font-bold text-ivory">Activar horarios de funcionamiento</p>
                  <p className="text-[11px] text-ivory/45">Podés editarlos o apagarlos en cualquier momento.</p>
                </div>
                <input
                  type="checkbox"
                  checked={useHours}
                  onChange={(e) => setUseHours(e.target.checked)}
                  className="w-4 h-4 accent-gold"
                />
              </label>

              {useHours && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {subscription?.hasCashRegister && (
                      <>
                        <label className="flex items-start justify-between gap-2.5 p-3 rounded-xl bg-navy/60 border border-ivory/10 cursor-pointer">
                          <div className="flex items-start gap-2">
                            <Wallet className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
                            <div>
                              <p className="text-xs font-bold text-ivory">Apertura automática de caja</p>
                              <p className="text-[10px] text-ivory/45">Abre sola al inicio del horario.</p>
                            </div>
                          </div>
                          <input
                            type="checkbox"
                            checked={autoCashOpenEnabled}
                            onChange={(e) => setAutoCashOpenEnabled(e.target.checked)}
                            className="w-4 h-4 accent-emerald-400 mt-0.5"
                          />
                        </label>
                        <label className="flex items-start justify-between gap-2.5 p-3 rounded-xl bg-navy/60 border border-ivory/10 cursor-pointer">
                          <div className="flex items-start gap-2">
                            <Wallet className="w-4 h-4 text-amber-400 mt-0.5 shrink-0" />
                            <div>
                              <p className="text-xs font-bold text-ivory">Cierre automático de caja</p>
                              <p className="text-[10px] text-ivory/45">Cierra sola al finalizar (si preferís arqueo manual, dejalo apagado).</p>
                            </div>
                          </div>
                          <input
                            type="checkbox"
                            checked={autoCashCloseEnabled}
                            onChange={(e) => setAutoCashCloseEnabled(e.target.checked)}
                            className="w-4 h-4 accent-amber-400 mt-0.5"
                          />
                        </label>
                      </>
                    )}
                    {subscription?.hasMenu && (
                      <label className="flex items-start justify-between gap-2.5 p-3 rounded-xl bg-navy/60 border border-ivory/10 cursor-pointer sm:col-span-2">
                        <div className="flex items-start gap-2">
                          <QrCode className="w-4 h-4 text-gold mt-0.5 shrink-0" />
                          <div>
                            <p className="text-xs font-bold text-ivory">Mostrar horarios y limitar pedidos en Carta Pública</p>
                            <p className="text-[10px] text-ivory/45">Corta pedidos online X minutos antes del cierre.</p>
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={menuHoursEnabled}
                          onChange={(e) => setMenuHoursEnabled(e.target.checked)}
                          className="w-4 h-4 accent-gold mt-0.5"
                        />
                      </label>
                    )}
                  </div>

                  {subscription?.hasMenu && menuHoursEnabled && (
                    <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-gold/8 border border-gold/25">
                      <span className="text-xs text-ivory/80 font-medium">Dejar de aceptar pedidos online antes del cierre (minutos):</span>
                      <input
                        type="number"
                        min={0}
                        max={240}
                        value={menuOrderCutoffMinutes}
                        onChange={(e) => setMenuOrderCutoffMinutes(Number(e.target.value) || 0)}
                        className="w-20 bg-navy border border-gold/30 rounded-lg px-2.5 py-1 text-xs text-ivory text-center outline-none"
                      />
                    </div>
                  )}

                  <div className="space-y-2">
                    {DAYS.map((d) => {
                      const cfg = hours[d.key];
                      return (
                        <div key={d.key} className="flex flex-wrap items-start justify-between gap-2 px-3 py-2 rounded-xl bg-navy/60 border border-ivory/10 text-xs">
                          <label className="flex items-center gap-2 cursor-pointer min-w-[60px] pt-1">
                            <input
                              type="checkbox"
                              checked={cfg.enabled}
                              onChange={(e) => setHours((prev) => ({ ...prev, [d.key]: { ...prev[d.key], enabled: e.target.checked } }))}
                              className="accent-gold"
                            />
                            <span className={cfg.enabled ? 'font-bold text-ivory' : 'text-ivory/35'}>{d.label}</span>
                          </label>
                          {cfg.enabled ? (
                            <div className="flex-1 min-w-[200px] space-y-1.5">
                              {cfg.shifts.map((s, idx) => (
                                <div key={idx} className="flex items-center gap-1.5 flex-wrap">
                                  <input
                                    type="time"
                                    value={s.open}
                                    onChange={(e) =>
                                      setHours((prev) => ({
                                        ...prev,
                                        [d.key]: {
                                          ...prev[d.key],
                                          shifts: prev[d.key].shifts.map((sh, i) => (i === idx ? { ...sh, open: e.target.value } : sh)),
                                        },
                                      }))
                                    }
                                    className="bg-navy border border-ivory/15 rounded-lg px-1.5 py-1 text-[11px] text-ivory"
                                  />
                                  <span className="text-ivory/35">a</span>
                                  <input
                                    type="time"
                                    value={s.close}
                                    onChange={(e) =>
                                      setHours((prev) => ({
                                        ...prev,
                                        [d.key]: {
                                          ...prev[d.key],
                                          shifts: prev[d.key].shifts.map((sh, i) => (i === idx ? { ...sh, close: e.target.value } : sh)),
                                        },
                                      }))
                                    }
                                    className="bg-navy border border-ivory/15 rounded-lg px-1.5 py-1 text-[11px] text-ivory"
                                  />
                                  {cfg.shifts.length > 1 && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setHours((prev) => ({
                                          ...prev,
                                          [d.key]: {
                                            ...prev[d.key],
                                            shifts: prev[d.key].shifts.filter((_, i) => i !== idx),
                                          },
                                        }))
                                      }
                                      className="p-1 rounded text-ivory/40 hover:text-red-400"
                                      title="Quitar intervalo"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                  )}
                                  {idx === cfg.shifts.length - 1 && cfg.shifts.length < 6 && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setHours((prev) => ({
                                          ...prev,
                                          [d.key]: {
                                            ...prev[d.key],
                                            shifts: [...prev[d.key].shifts, { open: '17:00', close: '21:00' }],
                                          },
                                        }))
                                      }
                                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-white/5 hover:bg-gold/15 text-[10px] text-ivory/60 hover:text-gold"
                                      title="Agregar intervalo"
                                    >
                                      <Plus className="w-3 h-3" /> Intervalo
                                    </button>
                                  )}
                                </div>
                              ))}
                            </div>
                          ) : (
                            <span className="text-[11px] text-ivory/30 pt-1">Cerrado</span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* PASO 5: Módulos y permisos de empleados */}
          {currentStep.id === 'modules' && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-gold">
                <Package className="w-5 h-5" />
                <h3 className="text-lg font-bold text-ivory">¿Qué módulos querés tener visibles?</h3>
              </div>
              <p className="text-xs text-ivory/55">
                Podés ocultar los módulos que no uses hoy para mantener tu menú súper limpio (siempre podrás reactivarlos).
              </p>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {availableModules.map((m) => {
                  const enabled = !disabledModules.includes(m.key);
                  return (
                    <button
                      key={m.key}
                      type="button"
                      onClick={() => toggleModuleActive(m.key)}
                      className={`text-left px-3 py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 transition-colors ${
                        enabled
                          ? 'bg-emerald-500/10 border-emerald-500/35 text-ivory'
                          : 'bg-navy/50 border-ivory/10 text-ivory/40'
                      }`}
                    >
                      <span className="truncate">{m.label}</span>
                      {enabled && <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                    </button>
                  );
                })}
              </div>

              {subscription?.hasHR && (
                <div className="pt-3 border-t border-ivory/10 space-y-2.5">
                  <div className="flex items-center gap-2">
                    <Users className="w-4 h-4 text-gold" />
                    <p className="text-xs font-bold text-ivory">¿Qué módulos pueden ver tus empleados?</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {availableModules.filter((m) => m.employeeEligible).map((m) => {
                      const allowed = employeeAllowedModules.includes(m.key);
                      return (
                        <button
                          key={m.key}
                          type="button"
                          onClick={() => toggleEmployeeModule(m.key)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                            allowed
                              ? 'bg-gold/15 border-gold/40 text-gold'
                              : 'bg-white/5 border-ivory/10 text-ivory/45'
                          }`}
                        >
                          {m.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* PASO 6: Colores e Interfaz */}
          {currentStep.id === 'appearance' && (
            <div className="space-y-5">
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-gold">
                  <Palette className="w-5 h-5" />
                  <h3 className="text-lg font-bold text-ivory">Elegí el color y modo de tu sistema</h3>
                </div>
                <p className="text-xs text-ivory/55">
                  Personalizá el color principal de botones y destacados (podés ver el cambio en vivo).
                </p>

                <div className="flex flex-wrap items-center gap-2.5">
                  {COLOR_SWATCHES.map((s) => {
                    const selected = themeAccentColor.toLowerCase() === s.hex.toLowerCase();
                    return (
                      <button
                        key={s.hex}
                        type="button"
                        onClick={() => {
                          setThemeAccentColor(s.hex);
                          applyThemeAccentColor(s.hex === DEFAULT_THEME_ACCENT ? null : s.hex);
                        }}
                        className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-semibold transition-all ${
                          selected ? 'border-ivory bg-white/10 text-ivory' : 'border-ivory/10 bg-navy/60 text-ivory/65 hover:border-ivory/25'
                        }`}
                      >
                        <span className="w-4 h-4 rounded-full border border-white/20" style={{ backgroundColor: s.hex }} />
                        {s.name}
                      </button>
                    );
                  })}
                  <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-ivory/15 bg-navy/60 text-xs text-ivory/75 cursor-pointer">
                    <input
                      type="color"
                      value={themeAccentColor}
                      onChange={(e) => {
                        setThemeAccentColor(e.target.value);
                        applyThemeAccentColor(e.target.value);
                      }}
                      className="w-5 h-5 rounded cursor-pointer bg-transparent border-0"
                    />
                    Otro color
                  </label>
                </div>
              </div>

              <div className="pt-3 border-t border-ivory/10 space-y-2.5">
                <p className="text-xs font-bold text-ivory">¿Cómo preferís usar la pantalla principal?</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setSelectedUiMode('STANDARD')}
                    className={`text-left p-4 rounded-2xl border transition-all ${
                      selectedUiMode === 'STANDARD'
                        ? 'bg-gold/12 border-gold text-ivory'
                        : 'bg-navy/60 border-ivory/10 text-ivory/65'
                    }`}
                  >
                    <div className="flex items-center gap-2 mb-1">
                      <LayoutGrid className="w-4 h-4 text-gold" />
                      <span className="text-sm font-bold">Modo Completo</span>
                    </div>
                    <p className="text-[11px] text-ivory/50">Menú lateral fijo con acceso rápido a todos los módulos y estadísticas.</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedUiMode('SIMPLIFIED')}
                    className={`text-left p-4 rounded-2xl border transition-all ${
                      selectedUiMode === 'SIMPLIFIED'
                        ? 'bg-gold/12 border-gold text-ivory'
                        : 'bg-navy/60 border-ivory/10 text-ivory/65'
                    }`}
                  >
                    <div className="flex items-center gap-2 mb-1">
                      <Zap className="w-4 h-4 text-gold" />
                      <span className="text-sm font-bold">Modo Simplificado</span>
                    </div>
                    <p className="text-[11px] text-ivory/50">Tarjetas grandes con tus accesos más usados, ideal para tablet o pantalla táctil.</p>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* PASO: Hardware y Operativa Avanzada (100% opcional con implicancias claras) */}
          {currentStep.id === 'hardware' && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-gold">
                <SlidersHorizontal className="w-5 h-5" />
                <h3 className="text-lg font-bold text-ivory">Hardware y funciones opcionales</h3>
              </div>
              <div className="rounded-xl bg-gold/10 border border-gold/25 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-ivory/80">
                <Info className="w-4 h-4 text-gold shrink-0 mt-0.5" />
                <span>
                  Todo lo que dejes <strong>desactivado queda oculto</strong> para que tu Punto de Venta se mantenga simple. Activá solo lo que realmente usás hoy.
                </span>
              </div>

              <div className="space-y-2.5">
                {/* Cajón de dinero */}
                <div className="rounded-2xl bg-navy/60 border border-ivory/10 p-3.5 space-y-2.5">
                  <label className="flex items-start justify-between gap-3 cursor-pointer">
                    <div className="flex items-start gap-2.5">
                      <Wallet className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                      <div>
                        <p className="text-xs font-bold text-ivory flex items-center gap-1.5 flex-wrap">
                          Cajón de dinero físico (conectado a la impresora térmica)
                          {!canCashDrawer && (
                            <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-sky-500/15 text-sky-300 border border-sky-500/30">Plan Inicial+</span>
                          )}
                        </p>
                        <p className="text-[11px] text-ivory/55 mt-0.5">
                          <strong>Qué implica:</strong> agrega el botón <em>Abrir cajón</em> en POS/Caja (registrado en auditoría) y envía pulso ESC/POS por RJ11.
                        </p>
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      disabled={!canCashDrawer}
                      checked={canCashDrawer && cashDrawerEnabled}
                      onChange={(e) => setCashDrawerEnabled(e.target.checked)}
                      className="w-4 h-4 accent-gold cursor-pointer mt-0.5 shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
                    />
                  </label>
                  {cashDrawerEnabled && (
                    <label className="flex items-center gap-2 pl-6 pt-2 border-t border-ivory/10 text-[11px] text-ivory/75 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={cashDrawerAutoOpen}
                        onChange={(e) => setCashDrawerAutoOpen(e.target.checked)}
                        className="accent-gold"
                      />
                      Abrir automáticamente el cajón al cobrar ventas en Efectivo
                    </label>
                  )}
                </div>

                {/* Pantalla Cliente */}
                <label className="flex items-start justify-between gap-3 rounded-2xl bg-navy/60 border border-ivory/10 p-3.5 cursor-pointer">
                  <div className="flex items-start gap-2.5">
                    <Monitor className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-xs font-bold text-ivory flex items-center gap-1.5 flex-wrap">
                        Pantalla cliente (segundo monitor o tablet en mostrador)
                        {!canPlusOps && (
                          <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-gold/15 text-gold border border-gold/35">Plan Plus+</span>
                        )}
                      </p>
                      <p className="text-[11px] text-ivory/55 mt-0.5">
                        <strong>Qué implica:</strong> habilita el botón <em>Visor cliente</em> en el POS para mostrar el ticket, total grande y QR de cobro en tiempo real.
                      </p>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    disabled={!canPlusOps}
                    checked={canPlusOps && customerDisplayEnabled}
                    onChange={(e) => setCustomerDisplayEnabled(e.target.checked)}
                    className="w-4 h-4 accent-gold cursor-pointer mt-0.5 shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
                  />
                </label>

                {/* Venta por peso / balanza (no aplica en Servicios) */}
                {businessProfile !== 'SERVICES' && (
                <label className="flex items-start justify-between gap-3 rounded-2xl bg-navy/60 border border-ivory/10 p-3.5 cursor-pointer">
                  <div className="flex items-start gap-2.5">
                    <Scale className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-xs font-bold text-ivory">Venta por peso fraccionado (kg/gr) y balanzas electrónicas</p>
                      <p className="text-[11px] text-ivory/55 mt-0.5">
                        <strong>Qué implica:</strong> permite marcar productos por peso, calcular por gramos o por importe en el POS, leer etiquetas EAN-13 de balanza (<code>20xxxxx</code>) y conectar balanza USB/Serial. Ideal para fiambrerías, verdulerías y dietéticas.
                      </p>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={weighingScaleEnabled}
                    onChange={(e) => setWeighingScaleEnabled(e.target.checked)}
                    className="w-4 h-4 accent-gold cursor-pointer mt-0.5 shrink-0"
                  />
                </label>
                )}

                {/* Modificadores con precio y Recetas / Escandallos (solo Gastronomía e Híbrido) */}
                {(businessProfile === 'GASTRONOMY' || businessProfile === 'HYBRID') && (
                <>
                {/* Modificadores con precio */}
                <label className="flex items-start justify-between gap-3 rounded-2xl bg-navy/60 border border-ivory/10 p-3.5 cursor-pointer">
                  <div className="flex items-start gap-2.5">
                    <Plus className="w-4 h-4 text-violet-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-xs font-bold text-ivory flex items-center gap-1.5 flex-wrap">
                        Modificadores y adicionales con precio
                        {!canPlusOps && (
                          <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-gold/15 text-gold border border-gold/35">Plan Plus+</span>
                        )}
                      </p>
                      <p className="text-[11px] text-ivory/55 mt-0.5">
                        <strong>Qué implica:</strong> habilita grupos de opciones por plato (ej: <em>Guarnición +$1.500</em>, <em>Extra cheddar +$800</em>) en Carta Pública y POS. Los platos sin adicionales siguen vendiéndose en 1 clic.
                      </p>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    disabled={!canPlusOps}
                    checked={canPlusOps && modifiersEnabled}
                    onChange={(e) => setModifiersEnabled(e.target.checked)}
                    className="w-4 h-4 accent-gold cursor-pointer mt-0.5 shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
                  />
                </label>

                {/* Recetas / Escandallos */}
                <div className="rounded-2xl bg-navy/60 border border-ivory/10 p-3.5 space-y-2.5">
                  <label className="flex items-start justify-between gap-3 cursor-pointer">
                    <div className="flex items-start gap-2.5">
                      <ChefHat className="w-4 h-4 text-orange-400 shrink-0 mt-0.5" />
                      <div>
                        <p className="text-xs font-bold text-ivory flex items-center gap-1.5 flex-wrap">
                          Recetas / Escandallos (descuento automático de insumos)
                          {!canPlusOps && (
                            <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-gold/15 text-gold border border-gold/35">Plan Plus+</span>
                          )}
                        </p>
                        <p className="text-[11px] text-ivory/55 mt-0.5">
                          <strong>Qué implica:</strong> vinculás cada plato con sus insumos del Inventario para calcular costo real/margen y descontar stock de cocina automáticamente en cada venta.
                        </p>
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      disabled={!canPlusOps}
                      checked={canPlusOps && recipesEnabled}
                      onChange={(e) => setRecipesEnabled(e.target.checked)}
                      className="w-4 h-4 accent-gold cursor-pointer mt-0.5 shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
                    />
                  </label>
                  {recipesEnabled && (
                    <div className="pl-6 pt-2.5 border-t border-ivory/10 space-y-2">
                      <p className="text-[11px] font-bold text-ivory/80">¿Qué hacer si falta stock de un insumo al vender?</p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setAllowNegativeRecipeStock(true)}
                          className={`text-left p-2.5 rounded-xl border text-[11px] transition-colors ${
                            allowNegativeRecipeStock
                              ? 'bg-gold/15 border-gold text-ivory'
                              : 'bg-navy border-ivory/10 text-ivory/60'
                          }`}
                        >
                          <p className="font-bold">Permitir vender (Recomendado)</p>
                          <p className="opacity-75 mt-0.5">Nunca frena la caja en hora pico; descuenta en negativo y te avisa para reponer.</p>
                        </button>
                        <button
                          type="button"
                          onClick={() => setAllowNegativeRecipeStock(false)}
                          className={`text-left p-2.5 rounded-xl border text-[11px] transition-colors ${
                            !allowNegativeRecipeStock
                              ? 'bg-gold/15 border-gold text-ivory'
                              : 'bg-navy border-ivory/10 text-ivory/60'
                          }`}
                        >
                          <p className="font-bold">Bloquear venta si falta insumo</p>
                          <p className="opacity-75 mt-0.5">Control estricto: impide vender un plato si no hay stock cargado del insumo.</p>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
                </>
                )}

                {/* Cobro QR dinámico / MP Point */}
                <label className="flex items-start justify-between gap-3 rounded-2xl bg-navy/60 border border-ivory/10 p-3.5 cursor-pointer">
                  <div className="flex items-start gap-2.5">
                    <QrIcon className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-xs font-bold text-ivory flex items-center gap-1.5 flex-wrap">
                        Cobro con QR dinámico / Mercado Pago Point en mostrador
                        {!canMpPoint && (
                          <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-purple-500/15 text-purple-300 border border-purple-500/35">Plan Pro</span>
                        )}
                      </p>
                      <p className="text-[11px] text-ivory/55 mt-0.5">
                        <strong>Qué implica:</strong> agrega el botón <em>QR MP</em> directo en el POS con el monto exacto y confirmación automática. Después vinculás tu cuenta de Mercado Pago en 1 clic desde <em>Configuración → Funciones del POS</em>.
                      </p>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    disabled={!canMpPoint}
                    checked={canMpPoint && mpPointEnabled}
                    onChange={(e) => setMpPointEnabled(e.target.checked)}
                    className="w-4 h-4 accent-gold cursor-pointer mt-0.5 shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
                  />
                </label>

                {/* Precios en Moneda Extranjera (USD / EUR) */}
                <div className="rounded-2xl bg-navy/60 border border-ivory/10 p-3.5 space-y-2">
                  <label className="flex items-start justify-between gap-3 cursor-pointer">
                    <div className="flex items-start gap-2.5">
                      <DollarSign className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                      <div>
                        <p className="text-xs font-bold text-ivory">Precios en USD / EUR y conversor en Carta Pública</p>
                        <p className="text-[11px] text-ivory/55 mt-0.5">
                          <strong>Qué implica:</strong> cargá precios en dólares o euros con actualización horaria automática (Dólar Blue Venta) y selector ARS/USD/EUR para turistas.
                        </p>
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={multiCurrencyEnabled}
                      onChange={(e) => {
                        setMultiCurrencyEnabled(e.target.checked);
                        if (e.target.checked) setPublicCurrencySwitcher(true);
                      }}
                      className="w-4 h-4 accent-gold cursor-pointer mt-0.5 shrink-0"
                    />
                  </label>
                </div>
              </div>
            </div>
          )}

          {/* PASO 7: Este dispositivo e Impresión */}
          {currentStep.id === 'device' && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-gold">
                <Printer className="w-5 h-5" />
                <h3 className="text-lg font-bold text-ivory">Este equipo e Impresión de tickets</h3>
              </div>
              <p className="text-xs text-ivory/55">
                Vinculá esta computadora o tablet al comercio y definí el formato predeterminado de tus tickets.
              </p>

              <div className="space-y-3">
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-ivory/70 mb-1.5">
                    <MonitorSmartphone className="w-3.5 h-3.5 text-gold" />
                    Nombre de este dispositivo (opcional)
                  </label>
                  <input
                    type="text"
                    value={deviceName}
                    onChange={(e) => setDeviceName(e.target.value)}
                    maxLength={60}
                    placeholder="Ej: PC Mostrador 1, Caja Principal, Tablet Mozos..."
                    className="w-full bg-navy border border-ivory/15 focus:border-gold text-ivory text-sm rounded-xl px-4 py-2.5 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-ivory/70 mb-1.5">Tamaño de papel para tickets</label>
                  <div className="grid grid-cols-3 gap-2.5">
                    {(['58mm', '80mm', 'A4'] as TicketPaperSize[]).map((size) => (
                      <button
                        key={size}
                        type="button"
                        onClick={() => setTicketPaperSize(size)}
                        className={`py-2.5 rounded-xl border text-xs font-bold transition-colors ${
                          ticketPaperSize === size
                            ? 'bg-gold text-navy border-gold'
                            : 'bg-navy/60 border-ivory/15 text-ivory/70 hover:border-gold/40'
                        }`}
                      >
                        {size === 'A4' ? 'Hoja A4' : `Térmica ${size}`}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-ivory/70 mb-1.5">Mensaje al pie del ticket</label>
                  <input
                    type="text"
                    value={ticketFooterText}
                    onChange={(e) => setTicketFooterText(e.target.value)}
                    maxLength={160}
                    placeholder="¡Gracias por tu compra!"
                    className="w-full bg-navy border border-ivory/15 focus:border-gold text-ivory text-sm rounded-xl px-4 py-2.5 outline-none"
                  />
                </div>

                <div className="rounded-xl bg-navy/60 border border-ivory/10 p-3.5 space-y-3">
                  <label className="flex items-center justify-between gap-3 cursor-pointer">
                    <div>
                      <p className="text-xs font-bold text-ivory">Guardar tickets automáticamente en PDF</p>
                      <p className="text-[11px] text-ivory/45">Organizados en carpetas automáticas por fecha (DD-MM-YYYY).</p>
                    </div>
                    <input
                      type="checkbox"
                      checked={ticketAutoSavePdf}
                      onChange={(e) => setTicketAutoSavePdf(e.target.checked)}
                      className="w-4 h-4 accent-gold cursor-pointer"
                    />
                  </label>

                  {ticketAutoSavePdf && (
                    <div className="pt-2.5 border-t border-ivory/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="min-w-0">
                        {ticketFolderName ? (
                          <p className="text-xs text-emerald-300 font-semibold truncate">
                            Carpeta seleccionada: <span className="font-mono text-ivory">{ticketFolderName}</span>
                          </p>
                        ) : (
                          <p className="text-xs text-amber-300 font-medium">
                            Todavía no elegiste la carpeta de destino en esta PC.
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={handlePickPdfFolder}
                        disabled={pickingFolder}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-bold transition-colors shrink-0 disabled:opacity-50"
                      >
                        {pickingFolder ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FolderOpen className="w-3.5 h-3.5" />}
                        {ticketFolderName ? 'Cambiar carpeta' : 'Elegir carpeta en esta PC'}
                      </button>
                    </div>
                  )}
                </div>

                {/* Equipo Principal sin conexión */}
                <label className="flex items-start justify-between gap-3 rounded-xl bg-navy/60 border border-ivory/10 p-3.5 cursor-pointer">
                  <div className="flex items-start gap-2.5">
                    <WifiOff className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-xs font-bold text-ivory">Designar este equipo como Principal sin conexión</p>
                      <p className="text-[11px] text-ivory/45 mt-0.5">
                        Recomendado para tu caja principal: si se corta internet, solo este equipo cobra offline para evitar diferencias de stock (y en caso de corte de luz podrás usar Modo Emergencia desde celular o tablet).
                      </p>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={setAsOfflinePrimary}
                    onChange={(e) => setSetAsOfflinePrimary(e.target.checked)}
                    className="w-4 h-4 accent-gold cursor-pointer mt-0.5 shrink-0"
                  />
                </label>
              </div>
            </div>
          )}

          {/* PASO 8: Resumen final */}
          {currentStep.id === 'summary' && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-emerald-400">
                <CheckCircle2 className="w-5 h-5" />
                <h3 className="text-lg font-bold text-ivory">¡Todo listo para empezar!</h3>
              </div>
              <p className="text-xs text-ivory/55">
                Revisá el resumen de tu configuración. Podés modificar cualquiera de estos ajustes cuando quieras desde <strong>Configuración</strong>.
              </p>

              <div className="rounded-2xl bg-navy/70 border border-ivory/10 divide-y divide-ivory/8 text-xs">
                <div className="px-4 py-3 flex justify-between gap-3">
                  <span className="text-ivory/50">Comercio</span>
                  <span className="font-bold text-ivory text-right">{storeName || '—'}</span>
                </div>
                {!isMenuOnly && (
                  <div className="px-4 py-3 flex justify-between gap-3">
                    <span className="text-ivory/50">Perfil operativo</span>
                    <span className="font-bold text-gold text-right">
                      {PROFILE_OPTIONS.find((p) => p.key === businessProfile)?.label ?? businessProfile}
                    </span>
                  </div>
                )}
                {(subscription?.hasCashRegister || subscription?.hasMenu) && (
                  <div className="px-4 py-3 flex justify-between gap-3">
                    <span className="text-ivory/50">Horarios y automatización</span>
                    <span className="font-semibold text-ivory text-right">
                      {useHours
                        ? [
                            autoCashOpenEnabled ? 'Apertura caja' : null,
                            autoCashCloseEnabled ? 'Cierre caja' : null,
                            menuHoursEnabled ? `Carta (corte -${menuOrderCutoffMinutes}m)` : null,
                          ].filter(Boolean).join(' · ') || 'Horarios definidos'
                        : 'Manual (sin horarios)'}
                    </span>
                  </div>
                )}
                <div className="px-4 py-3 flex justify-between gap-3">
                  <span className="text-ivory/50">Apariencia</span>
                  <span className="inline-flex items-center gap-2 font-semibold text-ivory">
                    <span className="w-3.5 h-3.5 rounded-full border border-white/25" style={{ backgroundColor: themeAccentColor }} />
                    {selectedUiMode === 'SIMPLIFIED' ? 'Modo Simplificado' : 'Modo Completo'}
                  </span>
                </div>
                {subscription?.hasPOS && (
                  <div className="px-4 py-3 flex justify-between gap-3">
                    <span className="text-ivory/50">Dispositivo y tickets</span>
                    <span className="font-semibold text-ivory text-right">
                      {deviceName.trim() ? `${deviceName.trim()} · ` : ''}Papel {ticketPaperSize}
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer navegación */}
        <div className="px-6 py-4 border-t border-gold/15 bg-navy/60 flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
            disabled={safeIdx === 0 || saving}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 disabled:opacity-30 text-ivory text-xs font-semibold transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Anterior
          </button>

          {safeIdx < steps.length - 1 ? (
            <button
              type="button"
              onClick={() => setStepIdx((i) => Math.min(steps.length - 1, i + 1))}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold shadow-lg shadow-gold/20 transition-colors"
            >
              Siguiente
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleFinish}
              disabled={saving}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-navy text-xs font-extrabold shadow-lg shadow-emerald-500/20 disabled:opacity-50 transition-colors"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
              Guardar y comenzar
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
