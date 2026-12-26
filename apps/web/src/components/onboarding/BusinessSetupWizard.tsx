'use client';

import { useState, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  Store, UtensilsCrossed, Truck, Clock, Package, Palette,
  Printer, CheckCircle2, ArrowRight, ArrowLeft, X, Loader2,
  Wallet, QrCode, MonitorSmartphone, Check, Calendar,
  LayoutGrid, Zap, FolderOpen, Plus, Trash2, Scale, Monitor,
  SlidersHorizontal, ChefHat, DollarSign, WifiOff, RotateCcw,
  Sun, Moon, ShoppingBag, Usb, Percent, CreditCard, Receipt, ShieldCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { useUiMode, type UiMode } from '@/context/UiModeContext';
import { useTheme } from '@/context/ThemeContext';
import { BUSINESS_PROFILES, type BusinessProfileKey } from '@/lib/business-profiles';
import { getModuleIcon } from '@/lib/module-icons';
import { DEFAULT_THEME_ACCENT, applyThemeAccentColor } from '@/lib/theme-accent';
import {
  saveTicketSettings,
  getTicketSettings,
  pickTicketDirectory,
  isWebUsbSupported,
  getConnectedPrinters,
  requestPrinterAuthorization,
  openBrowserPrintTicket,
  type TicketPaperSize,
  type ConnectedPrinterInfo,
} from '@/lib/ticket-printer';
import { getOrCreateBrowserDeviceKey } from '@/components/settings/LinkedDevicesCard';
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

type WizardProfile = 'GASTRONOMY' | 'RETAIL';

const PROFILE_OPTIONS: {
  key: WizardProfile;
  label: string;
  tag: string;
  desc: string;
  bullets: string[];
}[] = [
  {
    key: 'GASTRONOMY',
    label: 'Restaurante / Gastronomía',
    tag: 'GASTRONOMÍA',
    desc: 'Restaurantes, bares, cafés, pizzerías, rotiserías o heladerías.',
    bullets: ['Carta Digital QR y Pedidos Online', 'Mesas con pre-cuenta, dividir cuenta y Monitor de Cocina', 'Recetas, escandallos, modificadores y pagos mixtos'],
  },
  {
    key: 'RETAIL',
    label: 'Comercio y Servicios',
    tag: 'COMERCIO / SERVICIOS',
    desc: 'Locales de venta al público, showrooms, ferreterías, peluquerías, consultorios o talleres.',
    bullets: ['POS con precios mayoristas, pagos mixtos, cuotas y cuenta corriente', 'Tienda Online propia con envíos, retiro y stock sincronizado', 'Agenda de Turnos, servicios, abonos y clientes'],
  },
];

interface ModuleDef {
  key: string;
  label: string;
  subFlag?: string;
  onlyFor?: WizardProfile;
}

const TOGGLEABLE_MODULES: ModuleDef[] = [
  { key: 'hasPOS', label: 'Punto de Venta (POS)', subFlag: 'hasPOS' },
  { key: 'mod:inventory', label: 'Inventario / Catálogo' },
  { key: 'hasMenu', label: 'Carta Digital QR', subFlag: 'hasMenu', onlyFor: 'GASTRONOMY' },
  { key: 'mod:pedidos', label: 'Monitor de Cocina y Pedidos', subFlag: 'hasOnlineOrders', onlyFor: 'GASTRONOMY' },
  { key: 'hasTables', label: 'Mesas y Salón', subFlag: 'hasTables', onlyFor: 'GASTRONOMY' },
  { key: 'hasEcommerce', label: 'Tienda Online', subFlag: 'hasEcommerce', onlyFor: 'RETAIL' },
  { key: 'hasAppointments', label: 'Turnos y Agenda', subFlag: 'hasAppointments', onlyFor: 'RETAIL' },
  { key: 'mod:pedidos', label: 'Pedidos de Tienda', subFlag: 'hasOnlineOrders', onlyFor: 'RETAIL' },
  { key: 'mod:promociones', label: 'Descuentos y Promociones' },
  { key: 'hasCashRegister', label: 'Control de Caja', subFlag: 'hasCashRegister' },
  { key: 'hasBilling', label: 'Facturación ARCA / AFIP', subFlag: 'hasBilling' },
  { key: 'hasCRM', label: 'Clientes y Puntos', subFlag: 'hasCRM' },
  { key: 'mod:abonos', label: 'Abonos y Cuotas', subFlag: 'hasCRM', onlyFor: 'RETAIL' },
  { key: 'hasCreditAccount', label: 'Cuenta Corriente (Fiado)', subFlag: 'hasCreditAccount' },
  { key: 'hasSuppliers', label: 'Proveedores y Compras', subFlag: 'hasSuppliers' },
  { key: 'hasExpenses', label: 'Gastos Operativos', subFlag: 'hasExpenses' },
  { key: 'hasQuotes', label: 'Presupuestos', subFlag: 'hasQuotes', onlyFor: 'RETAIL' },
  { key: 'hasReturns', label: 'Devoluciones', subFlag: 'hasReturns' },
  { key: 'hasExpiry', label: 'Vencimientos y Lotes', subFlag: 'hasExpiry' },
  { key: 'hasStats', label: 'Estadísticas', subFlag: 'hasStats' },
];

const QUICK_RUBRO_PRESETS: Array<{
  key: string;
  label: string;
  profile: WizardProfile;
  tables?: boolean;
  scale?: boolean;
}> = [
  { key: 'restaurante-bar', label: 'Restaurante / Bar', profile: 'GASTRONOMY', tables: true },
  { key: 'panaderia-heladeria', label: 'Panadería / Heladería', profile: 'GASTRONOMY', tables: false, scale: true },
  { key: 'almacen-kiosco', label: 'Almacén / Kiosco', profile: 'RETAIL', scale: true },
  { key: 'ferreteria-corralon', label: 'Ferretería / Corralón', profile: 'RETAIL' },
  { key: 'indumentaria-regaleria', label: 'Indumentaria / Regalería', profile: 'RETAIL' },
  { key: 'peluqueria-estetica', label: 'Peluquería / Estética', profile: 'RETAIL' },
  { key: 'gimnasio-deporte', label: 'Gimnasio / Deporte', profile: 'RETAIL' },
  { key: 'veterinaria-petshop', label: 'Veterinaria / Pet Shop', profile: 'RETAIL' },
];

export type StepId =
  | 'store'
  | 'profile'
  | 'delivery'
  | 'hours'
  | 'modules'
  | 'printer'
  | 'payments'
  | 'arca'
  | 'hardware'
  | 'appearance'
  | 'device'
  | 'summary';

interface BusinessSetupWizardProps {
  onClose: () => void;
  isManualReplay?: boolean;
  initialStep?: StepId;
}

export default function BusinessSetupWizard({
  onClose,
  isManualReplay = false,
  initialStep,
}: BusinessSetupWizardProps) {
  const { tenant, subscription, refreshSession } = useAuth();
  const { uiMode, setUiMode } = useUiMode();
  const { theme, toggleTheme } = useTheme();

  const isMenuOnly = Boolean(subscription?.hasMenu && !subscription?.hasPOS);
  const tierRank = PLAN_TIER_RANK[normalizePlanKey(subscription?.plan)];
  const canCashDrawer = Boolean(subscription?.hasPOS);
  const canPlusOps = tierRank >= 2;
  const canMpPoint = Boolean(subscription?.hasPaymentGateway || tierRank >= 3);

  // Paso 1: Datos del comercio
  const [storeName, setStoreName] = useState(tenant?.name ?? '');
  const [phone, setPhone] = useState(tenant?.phone ?? '');
  const [address, setAddress] = useState(tenant?.address ?? '');

  // Paso 2: Perfil operativo (2 perfiles unificados: GASTRONOMY | RETAIL)
  const initialProfile: WizardProfile =
    (tenant?.businessProfile ?? (isMenuOnly ? 'GASTRONOMY' : 'RETAIL')).toUpperCase() === 'GASTRONOMY'
      ? 'GASTRONOMY'
      : 'RETAIL';
  const [businessProfile, setBusinessProfile] = useState<WizardProfile>(initialProfile);
  const [businessPreset, setBusinessPreset] = useState<string | null>(tenant?.businessPreset ?? null);
  const [posCatalogSource, setPosCatalogSource] = useState<'INVENTORY' | 'MENU' | 'BOTH'>(
    initialProfile === 'GASTRONOMY' ? 'MENU' : 'INVENTORY',
  );
  const isGastronomy = businessProfile === 'GASTRONOMY';

  // Paso 3: Modalidades
  const [operatesWithTables, setOperatesWithTables] = useState(
    isGastronomy ? (tenant?.operatesWithTables ?? true) : false,
  );
  const [deliveryModes, setDeliveryModes] = useState<string[]>(() => {
    if (tenant?.deliveryModes?.length) {
      return isGastronomy
        ? tenant.deliveryModes
        : tenant.deliveryModes.filter((m) => m !== 'TABLE');
    }
    return isGastronomy ? ['TABLE', 'TAKEAWAY', 'DELIVERY'] : ['TAKEAWAY', 'DELIVERY'];
  });

  // Paso 4: Horarios y Caja
  const [useHours, setUseHours] = useState(
    Boolean(tenant?.autoCashOpenEnabled || tenant?.autoCashCloseEnabled || tenant?.menuHoursEnabled || tenant?.businessHours),
  );
  const [autoCashOpenEnabled, setAutoCashOpenEnabled] = useState(Boolean(tenant?.autoCashOpenEnabled));
  const [autoCashCloseEnabled, setAutoCashCloseEnabled] = useState(Boolean(tenant?.autoCashCloseEnabled));
  const [menuHoursEnabled, setMenuHoursEnabled] = useState(Boolean(tenant?.menuHoursEnabled));
  const [menuOrderCutoffMinutes, setMenuOrderCutoffMinutes] = useState<number>(
    Number(tenant?.menuOrderCutoffMinutes ?? 15),
  );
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

  // Paso 5: Módulos y Hardware
  const [disabledModules, setDisabledModules] = useState<string[]>(tenant?.disabledModules ?? []);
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

  // Paso 6: Apariencia
  const [themeAccentColor, setThemeAccentColor] = useState<string>(tenant?.themeAccentColor || DEFAULT_THEME_ACCENT);
  const [selectedUiMode, setSelectedUiMode] = useState<UiMode>(uiMode);

  // Paso Impresora y Tickets
  const [deviceName, setDeviceName] = useState('');
  const [ticketPaperSize, setTicketPaperSize] = useState<TicketPaperSize>(
    (tenant?.ticketPaperSize as TicketPaperSize) || '80mm',
  );
  const [ticketFooterText, setTicketFooterText] = useState(
    tenant?.ticketFooterText ?? '¡Gracias por tu compra!',
  );
  const [ticketAutoPrint, setTicketAutoPrint] = useState<boolean>(() => getTicketSettings().autoPrint);
  const [ticketAutoSavePdf, setTicketAutoSavePdf] = useState(Boolean(tenant?.ticketAutoSavePdf));
  const [ticketFolderName, setTicketFolderName] = useState<string | null>(() => getTicketSettings().folderName ?? null);
  const [pickingFolder, setPickingFolder] = useState(false);
  const [connectedPrinters, setConnectedPrinters] = useState<ConnectedPrinterInfo[]>([]);
  const [connectingPrinter, setConnectingPrinter] = useState(false);
  const webUsbAvailable = typeof window !== 'undefined' && isWebUsbSupported();

  // Paso Medios de Pago y Precios
  const [cashRuleMode, setCashRuleMode] = useState<'none' | 'discount' | 'surcharge'>('none');
  const [cashRulePct, setCashRulePct] = useState('0');
  const [creditRuleMode, setCreditRuleMode] = useState<'none' | 'discount' | 'surcharge'>('none');
  const [creditRulePct, setCreditRulePct] = useState('0');
  const [paymentsTouched, setPaymentsTouched] = useState(false);
  const [showWholesaleInStore, setShowWholesaleInStore] = useState(Boolean(tenant?.showWholesaleInStore));

  const [setAsOfflinePrimary, setSetAsOfflinePrimary] = useState(
    Boolean(tenant?.offlinePrimaryDeviceId && tenant.offlinePrimaryDeviceId === getLocalDeviceId()),
  );

  useEffect(() => {
    if (!webUsbAvailable) return;
    getConnectedPrinters().then(setConnectedPrinters).catch(() => {});
  }, [webUsbAvailable]);

  const [saving, setSaving] = useState(false);
  const [skipping, setSkipping] = useState(false);

  // Paso ARCA / Facturación electrónica
  const [arcaCuit, setArcaCuit] = useState('');
  const [arcaPtoVta, setArcaPtoVta] = useState('1');
  const [arcaCert, setArcaCert] = useState('');
  const [arcaKey, setArcaKey] = useState('');
  const [arcaProduction, setArcaProduction] = useState(false);
  const [arcaVerified, setArcaVerified] = useState(false);
  const [arcaConfigured, setArcaConfigured] = useState(false);
  const [arcaTesting, setArcaTesting] = useState(false);
  const [arcaMsg, setArcaMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!subscription?.hasBilling) return;
    api.get<{ configured: boolean; verified?: boolean; cuit?: string; puntoVenta?: number; production?: boolean }>('/afip/config')
      .then(({ data }) => {
        if (data?.configured) {
          setArcaConfigured(true);
          setArcaVerified(Boolean(data.verified));
          if (data.cuit) setArcaCuit(data.cuit);
          if (data.puntoVenta) setArcaPtoVta(String(data.puntoVenta));
          setArcaProduction(Boolean(data.production));
        }
      })
      .catch(() => {});
  }, [subscription?.hasBilling]);

  const handleArcaFileRead = (setter: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setter(String(reader.result || ''));
    reader.readAsText(file);
  };

  const handleSaveAndVerifyArca = async () => {
    const cleanCuit = arcaCuit.replace(/\D/g, '');
    const pv = parseInt(arcaPtoVta, 10);
    if (cleanCuit.length !== 11) {
      toast.error('El CUIT debe tener exactamente 11 dígitos');
      return;
    }
    if (!Number.isFinite(pv) || pv < 1 || pv > 9999) {
      toast.error('Indicá un Punto de Venta válido (1 a 9999)');
      return;
    }
    setArcaTesting(true);
    setArcaMsg(null);
    try {
      if (arcaCert.trim() && arcaKey.trim()) {
        await api.post('/afip/config', {
          cuit: cleanCuit,
          puntoVenta: pv,
          certContent: arcaCert.trim(),
          keyContent: arcaKey.trim(),
          production: arcaProduction,
        });
        setArcaConfigured(true);
      } else if (!arcaConfigured) {
        toast.error('Subí o pegá el certificado (.crt) y la clave privada (.key)');
        setArcaTesting(false);
        return;
      }
      const { data } = await api.post<{ valid: boolean; error?: string; lastVoucherC?: number; lastVoucherB?: number }>('/afip/test');
      if (data.valid) {
        setArcaVerified(true);
        setArcaMsg(`Conexión confirmada con ARCA (PV ${pv}). Ya podés emitir facturas fiscales.`);
        toast.success('ARCA confirmado correctamente');
      } else {
        setArcaVerified(false);
        setArcaMsg(data.error || 'No se pudo confirmar la conexión con ARCA.');
        toast.error(data.error || 'No se pudo confirmar la conexión con ARCA');
      }
    } catch (err: any) {
      const msg = err?.response?.data?.error || 'Error al probar conexión con ARCA';
      setArcaVerified(false);
      setArcaMsg(msg);
      toast.error(msg);
    } finally {
      setArcaTesting(false);
    }
  };

  const steps = useMemo<{ id: StepId; label: string }[]>(() => {
    const list: { id: StepId; label: string }[] = [
      { id: 'store', label: 'Tu comercio' },
    ];
    if (!isMenuOnly) {
      list.push({ id: 'profile', label: 'Rubro' });
      list.push({ id: 'delivery', label: 'Operativa' });
    }
    if (subscription?.hasCashRegister || subscription?.hasMenu || subscription?.hasAppointments) {
      list.push({ id: 'hours', label: isGastronomy ? 'Horarios y Carta' : 'Horarios y Caja' });
    }
    if (!isMenuOnly) {
      list.push({ id: 'modules', label: 'Módulos y Hardware' });
    }
    if (subscription?.hasPOS) {
      list.push({ id: 'printer', label: 'Impresora y Tickets' });
      list.push({ id: 'payments', label: 'Pagos y Precios' });
    }
    if (subscription?.hasBilling) {
      list.push({ id: 'arca', label: 'Facturación ARCA' });
    }
    list.push({ id: 'appearance', label: 'Apariencia' });
    list.push({ id: 'device', label: 'Equipo y Confirmar' });
    return list;
  }, [isMenuOnly, isGastronomy, subscription?.hasCashRegister, subscription?.hasMenu, subscription?.hasAppointments, subscription?.hasPOS, subscription?.hasBilling]);

  const [stepIdx, setStepIdx] = useState(() => {
    if (!initialStep) return 0;
    const mapped: StepId =
      initialStep === 'hardware' ? 'modules' : initialStep === 'summary' ? 'device' : initialStep;
    const found = ['store', 'profile', 'delivery', 'hours', 'modules', 'printer', 'payments', 'arca', 'appearance', 'device'].indexOf(mapped);
    return found >= 0 ? found : 0;
  });
  const safeIdx = Math.min(stepIdx, steps.length - 1);
  const currentStep = steps[safeIdx];

  const availableModules = useMemo(() => {
    const seen = new Set<string>();
    return TOGGLEABLE_MODULES.filter((m) => {
      if (m.onlyFor && m.onlyFor !== businessProfile) return false;
      if (m.subFlag && !Boolean((subscription as unknown as Record<string, unknown>)?.[m.subFlag])) return false;
      if (seen.has(m.key)) return false;
      seen.add(m.key);
      return true;
    });
  }, [subscription, businessProfile]);

  const applyProfileChoice = (key: WizardProfile) => {
    const cfg = BUSINESS_PROFILES[key as BusinessProfileKey];
    setBusinessProfile(key);
    setPosCatalogSource(key === 'GASTRONOMY' ? 'MENU' : 'INVENTORY');
    setOperatesWithTables(key === 'GASTRONOMY');
    setDeliveryModes(key === 'GASTRONOMY' ? ['TABLE', 'TAKEAWAY', 'DELIVERY'] : ['TAKEAWAY', 'DELIVERY']);
    if (key === 'GASTRONOMY') {
      setDisabledModules(['mod:inventory', 'hasAppointments', 'hasEcommerce', 'hasQuotes']);
    } else {
      setDisabledModules([...cfg.defaultDisabledModules.filter((k) => k !== 'hasAppointments' && k !== 'hasEcommerce'), 'hasMenu', 'hasTables']);
      setMenuHoursEnabled(false);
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

  const isModuleEnabled = (key: string) => !disabledModules.includes(key);

  const toggleModuleActive = (key: string) => {
    setDisabledModules((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  };

  const handleColorChange = (next: string) => {
    setThemeAccentColor(next);
    if (/^#[0-9a-f]{6}$/i.test(next)) {
      applyThemeAccentColor(next);
    }
  };

  const handleResetColor = () => {
    setThemeAccentColor(DEFAULT_THEME_ACCENT);
    applyThemeAccentColor(null);
  };

  const handleConnectUsbPrinter = async () => {
    setConnectingPrinter(true);
    try {
      const res = await requestPrinterAuthorization();
      if (res.ok) {
        const list = await getConnectedPrinters();
        setConnectedPrinters(list);
        toast.success(`Impresora "${res.printer?.name || 'USB'}" conectada correctamente`);
      } else if (res.error) {
        toast.error(res.error);
      }
    } finally {
      setConnectingPrinter(false);
    }
  };

  const handlePrintTestTicket = () => {
    const ok = openBrowserPrintTicket(
      {
        storeName: storeName.trim() || tenant?.name || 'Mi Comercio',
        storeAddress: address.trim() || tenant?.address || null,
        storePhone: phone.trim() || tenant?.phone || null,
        ticketNumber: 'PRUEBA-001',
        dateLabel: new Date().toLocaleString('es-AR'),
        paymentMethodLabel: 'Efectivo',
        items: [{ name: 'Producto de prueba', qty: 1, unitPrice: 1500, subtotal: 1500 }],
        total: 1500,
      },
      {
        paperSize: ticketPaperSize,
        footerText: ticketFooterText.trim() || '¡Gracias por tu compra!',
        autoSavePdf: ticketAutoSavePdf,
        autoPrint: ticketAutoPrint,
        folderName: ticketFolderName,
        stationName: deviceName.trim() || 'Caja Principal',
      },
    );
    if (!ok) {
      toast.error('El navegador bloqueó la ventana de impresión. Permití pop-ups para imprimir la prueba.');
    }
  };

  const handlePickPdfFolder = async () => {
    setPickingFolder(true);
    try {
      const res = await pickTicketDirectory();
      if (res.ok && res.folderName) {
        setTicketFolderName(res.folderName);
        setTicketAutoSavePdf(true);
        saveTicketSettings({ autoSavePdf: true, folderName: res.folderName });
        toast.success(`Carpeta "${res.folderName}" configurada`);
      } else if (res.error) {
        toast.error(res.error);
      }
    } finally {
      setPickingFolder(false);
    }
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
      toast.info('Podés volver a abrir el asistente cuando quieras desde Configuración');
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
      if (!isGastronomy) {
        for (const k of ['hasTables', 'hasMenu']) {
          if (!finalDisabled.includes(k)) finalDisabled.push(k);
        }
      } else if (!operatesWithTables && !finalDisabled.includes('hasTables')) {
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
        payload.businessPreset = businessPreset;
        payload.operatesWithTables = isGastronomy ? operatesWithTables : false;
        payload.deliveryModes = isGastronomy ? deliveryModes : deliveryModes.filter((m) => m !== 'TABLE');
        payload.disabledModules = finalDisabled;
      }

      if (subscription?.hasCashRegister || subscription?.hasMenu || subscription?.hasAppointments) {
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
        if (subscription?.hasMenu && isGastronomy) {
          payload.menuHoursEnabled = useHours ? menuHoursEnabled : false;
          payload.menuOrderCutoffMinutes = Math.max(0, Math.min(240, Math.floor(Number(menuOrderCutoffMinutes) || 0)));
        }
      }

      if (subscription?.hasPOS) {
        payload.ticketPaperSize = ticketPaperSize;
        payload.ticketFooterText = ticketFooterText.trim() || null;
        payload.ticketAutoSavePdf = ticketAutoSavePdf;
        if (!isGastronomy) {
          payload.showWholesaleInStore = showWholesaleInStore;
        }
      }

      if (canCashDrawer) {
        payload.cashDrawerEnabled = cashDrawerEnabled;
        payload.cashDrawerAutoOpen = cashDrawerAutoOpen;
      }
      payload.weighingScaleEnabled = weighingScaleEnabled;
      if (canPlusOps) {
        payload.customerDisplayEnabled = customerDisplayEnabled;
        if (isGastronomy) {
          payload.modifiersEnabled = modifiersEnabled;
          payload.recipesEnabled = recipesEnabled;
          payload.allowNegativeRecipeStock = allowNegativeRecipeStock;
        }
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

      if (selectedUiMode !== uiMode) {
        await setUiMode(selectedUiMode);
      }

      if (subscription?.hasPOS) {
        saveTicketSettings({
          paperSize: ticketPaperSize,
          footerText: ticketFooterText.trim() || '¡Gracias por tu compra!',
          autoSavePdf: ticketAutoSavePdf,
          autoPrint: ticketAutoPrint,
          ...(deviceName.trim().length >= 2 ? { stationName: deviceName.trim() } : {}),
        });
        if (paymentsTouched) {
          const toSigned = (mode: 'none' | 'discount' | 'surcharge', raw: string) => {
            const val = Math.max(0, Math.min(200, Number(raw) || 0));
            if (mode === 'discount') return -val;
            if (mode === 'surcharge') return val;
            return 0;
          };
          const cashPct = toSigned(cashRuleMode, cashRulePct);
          const creditPct = toSigned(creditRuleMode, creditRulePct);
          await api.put('/pricing-rules/payment-methods', {
            rules: [
              { method: 'CASH', adjustmentPct: cashPct, isActive: cashPct !== 0 },
              { method: 'CREDIT', adjustmentPct: creditPct, isActive: creditPct !== 0 },
            ],
          }).catch(() => {});
        }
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
      toast.success('Configuración guardada');
      onClose();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al guardar la configuración');
    } finally {
      setSaving(false);
    }
  };

  const progressPct = Math.round(((safeIdx + 1) / steps.length) * 100);
  const portalTarget =
    typeof document !== 'undefined'
      ? (document.getElementById('tenant-dashboard-root') ?? document.body)
      : null;

  const modalContent = (
    <div className="fixed inset-0 z-[9990] flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4">
      <div className="w-full max-w-3xl max-h-[92vh] flex flex-col rounded-2xl bg-navy-light border border-ivory/15 shadow-2xl overflow-hidden">
        {/* Header compacto */}
        <div className="px-5 py-3.5 border-b border-ivory/10 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-ivory truncate">
              Configuración inicial
            </h2>
            <p className="text-[11px] text-ivory/50">
              Paso {safeIdx + 1} de {steps.length} · {currentStep.label}
            </p>
          </div>
          {isManualReplay ? (
            <button
              type="button"
              onClick={handleSkip}
              disabled={skipping}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/10 text-[11px] font-medium text-ivory/65 hover:text-ivory transition-colors shrink-0"
            >
              <X className="w-3.5 h-3.5" />
              Cerrar
            </button>
          ) : (
            <span className="px-2.5 py-1 rounded-lg bg-gold/15 border border-gold/30 text-[10px] font-bold text-gold shrink-0">
              Primer inicio · Paso {safeIdx + 1}/{steps.length}
            </span>
          )}
        </div>

        {/* Barra de progreso fina */}
        <div className="h-1 bg-white/5 shrink-0">
          <div
            className="h-full bg-gold transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* Contenido principal — diseñado para entrar en 1 viewport */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {/* PASO 1: Datos del comercio */}
          {currentStep.id === 'store' && (
            <div className="space-y-4">
              <div>
                <h3 className="text-base font-bold text-ivory flex items-center gap-2">
                  <Store className="w-4 h-4 text-gold" />
                  Datos básicos de tu negocio
                </h3>
                <p className="text-xs text-ivory/50 mt-0.5">
                  Aparecen en tus tickets, comprobantes y páginas públicas.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-ivory/65 mb-1">Nombre del comercio *</label>
                  <input
                    type="text"
                    value={storeName}
                    onChange={(e) => setStoreName(e.target.value)}
                    placeholder="Ej: Café Central, Ferretería Norte..."
                    className="w-full bg-navy border border-ivory/15 focus:border-gold text-ivory text-sm rounded-xl px-3.5 py-2.5 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-ivory/65 mb-1">WhatsApp / Teléfono</label>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+54 9 11 5555-1234"
                    className="w-full bg-navy border border-ivory/15 focus:border-gold text-ivory text-sm rounded-xl px-3.5 py-2.5 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-ivory/65 mb-1">Dirección del local</label>
                  <input
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Av. Corrientes 1234, CABA"
                    className="w-full bg-navy border border-ivory/15 focus:border-gold text-ivory text-sm rounded-xl px-3.5 py-2.5 outline-none"
                  />
                </div>
              </div>
            </div>
          )}

          {/* PASO 2: Perfil operativo (2 opciones unificadas) */}
          {currentStep.id === 'profile' && (
            <div className="space-y-4">
              <div>
                <h3 className="text-base font-bold text-ivory flex items-center gap-2">
                  <UtensilsCrossed className="w-4 h-4 text-gold" />
                  ¿Qué tipo de negocio tenés?
                </h3>
                <p className="text-xs text-ivory/50 mt-0.5">
                  Adaptamos los módulos, el POS y las pantallas automáticamente. Podés cambiarlo después sin perder datos.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {PROFILE_OPTIONS.map((opt) => {
                  const active = businessProfile === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => applyProfileChoice(opt.key)}
                      className={`text-left p-4 rounded-xl border transition-all flex flex-col justify-between gap-3 ${
                        active
                          ? 'bg-gold/10 border-gold'
                          : 'bg-navy/60 border-ivory/10 hover:border-ivory/25'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <span className="text-[10px] font-bold tracking-wider uppercase text-ivory/50">
                            {opt.tag}
                          </span>
                          {active && <Check className="w-4 h-4 text-gold shrink-0" />}
                        </div>
                        <p className="text-sm font-bold text-ivory">{opt.label}</p>
                        <p className="text-xs text-ivory/55 mt-1 leading-snug">{opt.desc}</p>
                      </div>
                      <ul className="space-y-1 pt-2.5 border-t border-ivory/10">
                        {opt.bullets.map((b) => (
                          <li key={b} className="flex items-center gap-1.5 text-[11px] text-ivory/75">
                            <Check className="w-3 h-3 text-gold shrink-0" />
                            <span>{b}</span>
                          </li>
                        ))}
                      </ul>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* PASO 3: Operativa (100% adaptada al rubro) */}
          {currentStep.id === 'delivery' && (
            <div className="space-y-4">
              <div>
                <h3 className="text-base font-bold text-ivory flex items-center gap-2">
                  <Truck className="w-4 h-4 text-gold" />
                  {isGastronomy ? '¿Cómo atendés a tus clientes?' : 'Canales de venta y atención'}
                </h3>
                <p className="text-xs text-ivory/50 mt-0.5">
                  {isGastronomy
                    ? 'Activá las modalidades que usás en el local y en tu Carta Digital QR.'
                    : 'Definí cómo entregás pedidos y si querés activar Tienda Online o Agenda de Turnos.'}
                </p>
              </div>

              {isGastronomy ? (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {[
                    { key: 'TABLE' as const, label: 'Mesas en salón', desc: 'Mapa visual, comandas y cuenta por mesa.' },
                    { key: 'TAKEAWAY' as const, label: 'Retiro en local', desc: 'Pedidos para llevar o mostrador.' },
                    { key: 'DELIVERY' as const, label: 'Envío a domicilio', desc: 'Delivery con dirección y seguimiento.' },
                  ].map((item) => {
                    const active = deliveryModes.includes(item.key);
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => toggleDeliveryMode(item.key)}
                        className={`text-left p-4 rounded-xl border transition-all ${
                          active
                            ? 'bg-gold/10 border-gold'
                            : 'bg-navy/60 border-ivory/10 hover:border-ivory/25'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <span className="text-sm font-bold text-ivory">{item.label}</span>
                          <span className={`w-4 h-4 rounded flex items-center justify-center border ${
                            active ? 'bg-gold border-gold text-navy' : 'border-ivory/25'
                          }`}>
                            {active && <Check className="w-3 h-3" />}
                          </span>
                        </div>
                        <p className="text-[11px] text-ivory/55 leading-snug">{item.desc}</p>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {[
                      { key: 'TAKEAWAY' as const, label: 'Retiro en local', desc: 'El cliente retira su compra en el mostrador.' },
                      { key: 'DELIVERY' as const, label: 'Envío a domicilio', desc: 'Envío local, por zonas o correo.' },
                    ].map((item) => {
                      const active = deliveryModes.includes(item.key);
                      return (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => toggleDeliveryMode(item.key)}
                          className={`text-left p-3.5 rounded-xl border transition-all ${
                            active
                              ? 'bg-gold/10 border-gold'
                              : 'bg-navy/60 border-ivory/10 hover:border-ivory/25'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className="text-xs font-bold text-ivory">{item.label}</span>
                            <span className={`w-4 h-4 rounded flex items-center justify-center border ${
                              active ? 'bg-gold border-gold text-navy' : 'border-ivory/25'
                            }`}>
                              {active && <Check className="w-3 h-3" />}
                            </span>
                          </div>
                          <p className="text-[11px] text-ivory/50">{item.desc}</p>
                        </button>
                      );
                    })}
                  </div>

                  {(subscription?.hasEcommerce || subscription?.hasAppointments) && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      {subscription?.hasEcommerce && (
                        <button
                          type="button"
                          onClick={() => toggleModuleActive('hasEcommerce')}
                          className={`text-left p-3.5 rounded-xl border transition-all flex items-start justify-between gap-3 ${
                            isModuleEnabled('hasEcommerce')
                              ? 'bg-gold/10 border-gold'
                              : 'bg-navy/60 border-ivory/10 hover:border-ivory/25'
                          }`}
                        >
                          <div className="flex items-start gap-2.5">
                            <ShoppingBag className="w-4 h-4 text-gold shrink-0 mt-0.5" />
                            <div>
                              <p className="text-xs font-bold text-ivory">Tienda Online</p>
                              <p className="text-[11px] text-ivory/50 mt-0.5">Catálogo web para vender con carrito y envíos.</p>
                            </div>
                          </div>
                          <span className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 mt-0.5 ${
                            isModuleEnabled('hasEcommerce') ? 'bg-gold border-gold text-navy' : 'border-ivory/25'
                          }`}>
                            {isModuleEnabled('hasEcommerce') && <Check className="w-3 h-3" />}
                          </span>
                        </button>
                      )}
                      {subscription?.hasAppointments && (
                        <button
                          type="button"
                          onClick={() => toggleModuleActive('hasAppointments')}
                          className={`text-left p-3.5 rounded-xl border transition-all flex items-start justify-between gap-3 ${
                            isModuleEnabled('hasAppointments')
                              ? 'bg-gold/10 border-gold'
                              : 'bg-navy/60 border-ivory/10 hover:border-ivory/25'
                          }`}
                        >
                          <div className="flex items-start gap-2.5">
                            <Calendar className="w-4 h-4 text-gold shrink-0 mt-0.5" />
                            <div>
                              <p className="text-xs font-bold text-ivory">Agenda de Turnos</p>
                              <p className="text-[11px] text-ivory/50 mt-0.5">Calendario de reservas online para servicios.</p>
                            </div>
                          </div>
                          <span className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 mt-0.5 ${
                            isModuleEnabled('hasAppointments') ? 'bg-gold border-gold text-navy' : 'border-ivory/25'
                          }`}>
                            {isModuleEnabled('hasAppointments') && <Check className="w-3 h-3" />}
                          </span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* PASO 4: Horarios y Caja (compacto en 1 viewport, sin menciones a Carta en Comercio) */}
          {currentStep.id === 'hours' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-ivory flex items-center gap-2">
                    <Clock className="w-4 h-4 text-gold" />
                    {isGastronomy ? 'Horarios, caja y Carta Pública' : 'Horarios de atención y caja'}
                  </h3>
                  <p className="text-[11px] text-ivory/50">
                    Opcional · Define horarios del local{isGastronomy ? ', automatización de caja y corte de pedidos.' : ', apertura/cierre de caja y disponibilidad de agenda.'}
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-navy border border-ivory/15 cursor-pointer text-xs font-semibold text-ivory">
                  <input
                    type="checkbox"
                    checked={useHours}
                    onChange={(e) => setUseHours(e.target.checked)}
                    className="w-3.5 h-3.5 accent-gold cursor-pointer"
                  />
                  Activar horarios
                </label>
              </div>

              {useHours && (
                <>
                  <div className={`grid grid-cols-1 ${isGastronomy && subscription?.hasMenu ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-2`}>
                    {subscription?.hasCashRegister && (
                      <>
                        <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-navy/60 border border-ivory/10 cursor-pointer">
                          <div className="flex items-center gap-2 min-w-0">
                            <Wallet className="w-3.5 h-3.5 text-gold shrink-0" />
                            <span className="text-[11px] font-semibold text-ivory truncate">Apertura automática de caja</span>
                          </div>
                          <input
                            type="checkbox"
                            checked={autoCashOpenEnabled}
                            onChange={(e) => setAutoCashOpenEnabled(e.target.checked)}
                            className="w-3.5 h-3.5 accent-gold shrink-0"
                          />
                        </label>
                        <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-navy/60 border border-ivory/10 cursor-pointer">
                          <div className="flex items-center gap-2 min-w-0">
                            <Wallet className="w-3.5 h-3.5 text-gold shrink-0" />
                            <span className="text-[11px] font-semibold text-ivory truncate">Cierre automático de caja</span>
                          </div>
                          <input
                            type="checkbox"
                            checked={autoCashCloseEnabled}
                            onChange={(e) => setAutoCashCloseEnabled(e.target.checked)}
                            className="w-3.5 h-3.5 accent-gold shrink-0"
                          />
                        </label>
                      </>
                    )}
                    {isGastronomy && subscription?.hasMenu && (
                      <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-navy/60 border border-ivory/10 cursor-pointer">
                        <div className="flex items-center gap-2 min-w-0">
                          <QrCode className="w-3.5 h-3.5 text-gold shrink-0" />
                          <span className="text-[11px] font-semibold text-ivory truncate">Limitar pedidos Carta</span>
                        </div>
                        <input
                          type="checkbox"
                          checked={menuHoursEnabled}
                          onChange={(e) => setMenuHoursEnabled(e.target.checked)}
                          className="w-3.5 h-3.5 accent-gold shrink-0"
                        />
                      </label>
                    )}
                  </div>

                  {isGastronomy && subscription?.hasMenu && menuHoursEnabled && (
                    <div className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-navy/60 border border-ivory/10 text-xs">
                      <span className="text-ivory/70">Cortar pedidos online antes del cierre (min):</span>
                      <input
                        type="number"
                        min={0}
                        max={240}
                        value={menuOrderCutoffMinutes}
                        onChange={(e) => setMenuOrderCutoffMinutes(Number(e.target.value))}
                        className="w-16 bg-navy border border-ivory/20 rounded-lg px-2 py-1 text-xs text-ivory text-center outline-none focus:border-gold"
                      />
                    </div>
                  )}

                  {/* Tabla minimalista de 7 días en 1 columna alineada (turnos en la misma línea) */}
                  <div className="rounded-xl bg-navy/50 border border-ivory/10 divide-y divide-ivory/10 overflow-hidden">
                    {DAYS.map((d) => {
                      const cfg = hours[d.key];
                      return (
                        <div
                          key={d.key}
                          className="px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 min-h-[38px]"
                        >
                          <label className="inline-flex items-center gap-2.5 cursor-pointer shrink-0 w-16">
                            <input
                              type="checkbox"
                              checked={cfg.enabled}
                              onChange={(e) =>
                                setHours((prev) => ({
                                  ...prev,
                                  [d.key]: { ...prev[d.key], enabled: e.target.checked },
                                }))
                              }
                              className="w-3.5 h-3.5 accent-gold cursor-pointer"
                            />
                            <span className={`text-xs font-bold ${cfg.enabled ? 'text-ivory' : 'text-ivory/35'}`}>
                              {d.label}
                            </span>
                          </label>

                          {cfg.enabled ? (
                            <div className="flex flex-wrap items-center gap-2 flex-1 justify-end">
                              {cfg.shifts.map((shift, sIdx) => (
                                <div key={sIdx} className="inline-flex items-center gap-1">
                                  {sIdx > 0 && <span className="text-ivory/25 text-xs mr-0.5">·</span>}
                                  <input
                                    type="time"
                                    value={shift.open}
                                    onChange={(e) =>
                                      setHours((prev) => ({
                                        ...prev,
                                        [d.key]: {
                                          ...prev[d.key],
                                          shifts: prev[d.key].shifts.map((s, i) =>
                                            i === sIdx ? { ...s, open: e.target.value } : s,
                                          ),
                                        },
                                      }))
                                    }
                                    className="bg-navy border border-ivory/15 rounded-md px-1.5 py-0.5 text-[11px] text-ivory outline-none focus:border-gold tabular-nums"
                                  />
                                  <span className="text-[10px] text-ivory/40">a</span>
                                  <input
                                    type="time"
                                    value={shift.close}
                                    onChange={(e) =>
                                      setHours((prev) => ({
                                        ...prev,
                                        [d.key]: {
                                          ...prev[d.key],
                                          shifts: prev[d.key].shifts.map((s, i) =>
                                            i === sIdx ? { ...s, close: e.target.value } : s,
                                          ),
                                        },
                                      }))
                                    }
                                    className="bg-navy border border-ivory/15 rounded-md px-1.5 py-0.5 text-[11px] text-ivory outline-none focus:border-gold tabular-nums"
                                  />
                                  {sIdx > 0 && (
                                    <button
                                      type="button"
                                      title="Quitar segundo turno"
                                      onClick={() =>
                                        setHours((prev) => ({
                                          ...prev,
                                          [d.key]: { ...prev[d.key], shifts: prev[d.key].shifts.slice(0, 1) },
                                        }))
                                      }
                                      className="p-1 rounded hover:bg-rose-500/20 text-ivory/45 hover:text-rose-300 transition-colors"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                  )}
                                </div>
                              ))}

                              {cfg.shifts.length < 2 && (
                                <button
                                  type="button"
                                  title="Agregar segundo turno (horario cortado)"
                                  onClick={() =>
                                    setHours((prev) => ({
                                      ...prev,
                                      [d.key]: {
                                        ...prev[d.key],
                                        shifts: [...prev[d.key].shifts, { open: '17:00', close: '21:00' }],
                                      },
                                    }))
                                  }
                                  className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md bg-white/5 hover:bg-white/10 border border-ivory/10 text-[10px] font-medium text-ivory/60 hover:text-ivory transition-colors"
                                >
                                  <Plus className="w-2.5 h-2.5" /> 2° turno
                                </button>
                              )}
                            </div>
                          ) : (
                            <span className="text-[11px] text-ivory/35">Cerrado</span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}

          {/* PASO 5: Módulos y Hardware (adaptado al rubro, 2 columnas, 1 viewport) */}
          {currentStep.id === 'modules' && (
            <div className="space-y-3">
              <div>
                <h3 className="text-base font-bold text-ivory flex items-center gap-2">
                  <Package className="w-4 h-4 text-gold" />
                  Módulos visibles y hardware
                </h3>
                <p className="text-[11px] text-ivory/50">
                  Desactivar un módulo solo lo oculta del menú sin borrar tus datos cargados.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Columna izquierda: Módulos del rubro */}
                <div className="space-y-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-ivory/45">
                    Módulos ({isGastronomy ? 'Gastronomía' : 'Comercio y Servicios'})
                  </p>
                  <div className="grid grid-cols-1 gap-1.5 max-h-[300px] overflow-y-auto pr-1">
                    {availableModules.map((m) => {
                      const active = isModuleEnabled(m.key);
                      const ModIcon = getModuleIcon(m.key, tenant?.orderMonitorIcon);
                      return (
                        <button
                          key={m.key}
                          type="button"
                          onClick={() => toggleModuleActive(m.key)}
                          className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-left transition-colors ${
                            active
                              ? 'bg-gold/10 border-gold/40 text-ivory'
                              : 'bg-navy/50 border-ivory/10 text-ivory/45 hover:text-ivory/75'
                          }`}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <ModIcon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-gold' : 'text-ivory/35'}`} />
                            <span className="text-xs font-medium truncate">{m.label}</span>
                          </span>
                          <span className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                            active ? 'bg-gold border-gold text-navy' : 'border-ivory/25'
                          }`}>
                            {active && <Check className="w-3 h-3" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Columna derecha: Hardware y operativa opt-in */}
                <div className="space-y-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-ivory/45">
                    Hardware y operativa
                  </p>
                  <div className="space-y-1.5">
                    {canCashDrawer && (
                      <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-navy/60 border border-ivory/10 cursor-pointer">
                        <span className="flex items-center gap-2 text-xs text-ivory">
                          <Wallet className="w-3.5 h-3.5 text-gold shrink-0" /> Cajón de dinero físico (ESC/POS)
                        </span>
                        <input
                          type="checkbox"
                          checked={cashDrawerEnabled}
                          onChange={(e) => {
                            setCashDrawerEnabled(e.target.checked);
                            if (e.target.checked) setCashDrawerAutoOpen(true);
                          }}
                          className="w-3.5 h-3.5 accent-gold"
                        />
                      </label>
                    )}

                    <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-navy/60 border border-ivory/10 cursor-pointer">
                      <span className="flex items-center gap-2 text-xs text-ivory">
                        <Scale className="w-3.5 h-3.5 text-gold shrink-0" /> Venta por peso y balanzas
                      </span>
                      <input
                        type="checkbox"
                        checked={weighingScaleEnabled}
                        onChange={(e) => setWeighingScaleEnabled(e.target.checked)}
                        className="w-3.5 h-3.5 accent-gold"
                      />
                    </label>

                    {canPlusOps && (
                      <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-navy/60 border border-ivory/10 cursor-pointer">
                        <span className="flex items-center gap-2 text-xs text-ivory">
                          <Monitor className="w-3.5 h-3.5 text-gold shrink-0" /> Pantalla / Visor Cliente
                        </span>
                        <input
                          type="checkbox"
                          checked={customerDisplayEnabled}
                          onChange={(e) => setCustomerDisplayEnabled(e.target.checked)}
                          className="w-3.5 h-3.5 accent-gold"
                        />
                      </label>
                    )}

                    {canPlusOps && isGastronomy && (
                      <>
                        <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-navy/60 border border-ivory/10 cursor-pointer">
                          <span className="flex items-center gap-2 text-xs text-ivory">
                            <SlidersHorizontal className="w-3.5 h-3.5 text-gold shrink-0" /> Modificadores y adicionales
                          </span>
                          <input
                            type="checkbox"
                            checked={modifiersEnabled}
                            onChange={(e) => setModifiersEnabled(e.target.checked)}
                            className="w-3.5 h-3.5 accent-gold"
                          />
                        </label>
                        <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-navy/60 border border-ivory/10 cursor-pointer">
                          <span className="flex items-center gap-2 text-xs text-ivory">
                            <ChefHat className="w-3.5 h-3.5 text-gold shrink-0" /> Recetas / Escandallos
                          </span>
                          <input
                            type="checkbox"
                            checked={recipesEnabled}
                            onChange={(e) => {
                              setRecipesEnabled(e.target.checked);
                              setAllowNegativeRecipeStock(true);
                            }}
                            className="w-3.5 h-3.5 accent-gold"
                          />
                        </label>
                      </>
                    )}

                    <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-navy/60 border border-ivory/10 cursor-pointer">
                      <span className="flex items-center gap-2 text-xs text-ivory">
                        <DollarSign className="w-3.5 h-3.5 text-gold shrink-0" /> Multimonedas (USD / EUR)
                      </span>
                      <input
                        type="checkbox"
                        checked={multiCurrencyEnabled}
                        onChange={(e) => {
                          setMultiCurrencyEnabled(e.target.checked);
                          if (!e.target.checked) setPublicCurrencySwitcher(false);
                        }}
                        className="w-3.5 h-3.5 accent-gold"
                      />
                    </label>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* PASO ARCA: Facturación Electrónica ARCA / AFIP */}
          {currentStep.id === 'arca' && (
            <div className="space-y-3.5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-ivory flex items-center gap-2">
                    <Receipt className="w-4 h-4 text-gold" />
                    Facturación Electrónica ARCA (AFIP)
                  </h3>
                  <p className="text-xs text-ivory/55 mt-0.5">
                    Conectá tu certificado digital para emitir Facturas A, B, C y Notas de Crédito directo contra ARCA.
                  </p>
                </div>
                {arcaVerified ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-xs font-bold text-emerald-300">
                    <ShieldCheck className="w-3.5 h-3.5" /> ARCA confirmado
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/35 text-xs font-semibold text-amber-300">
                    Sin confirmar
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] text-ivory/55 mb-1">CUIT (11 dígitos)</label>
                  <input
                    value={arcaCuit}
                    onChange={(e) => setArcaCuit(e.target.value.replace(/\D/g, '').slice(0, 11))}
                    placeholder="20123456789"
                    className="w-full bg-navy border border-ivory/15 focus:border-gold/50 rounded-xl px-3 py-2 text-xs font-mono text-ivory outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-ivory/55 mb-1">Punto de Venta (WS)</label>
                  <input
                    type="number"
                    min={1}
                    max={9999}
                    value={arcaPtoVta}
                    onChange={(e) => setArcaPtoVta(e.target.value)}
                    placeholder="1"
                    className="w-full bg-navy border border-ivory/15 focus:border-gold/50 rounded-xl px-3 py-2 text-xs tabular-nums text-ivory outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-ivory/55 mb-1">Entorno</label>
                  <select
                    value={arcaProduction ? 'prod' : 'homo'}
                    onChange={(e) => setArcaProduction(e.target.value === 'prod')}
                    className="w-full bg-navy border border-ivory/15 focus:border-gold/50 rounded-xl px-3 py-2 text-xs text-ivory outline-none"
                  >
                    <option value="homo">Homologación (pruebas)</option>
                    <option value="prod">Producción (real)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] text-ivory/55">Certificado (.crt)</label>
                    <label className="text-[11px] font-semibold text-gold hover:underline cursor-pointer">
                      Subir archivo
                      <input type="file" accept=".crt,.pem,.cer,.txt" onChange={handleArcaFileRead(setArcaCert)} className="hidden" />
                    </label>
                  </div>
                  <textarea
                    rows={3}
                    value={arcaCert}
                    onChange={(e) => setArcaCert(e.target.value)}
                    placeholder={arcaConfigured ? 'Ya cargado (dejá vacío para mantener el actual)' : '-----BEGIN CERTIFICATE-----...'}
                    className="w-full bg-navy border border-ivory/15 focus:border-gold/50 rounded-xl p-2.5 text-[11px] font-mono text-ivory placeholder-ivory/25 outline-none resize-none"
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] text-ivory/55">Clave privada (.key)</label>
                    <label className="text-[11px] font-semibold text-gold hover:underline cursor-pointer">
                      Subir archivo
                      <input type="file" accept=".key,.pem,.txt" onChange={handleArcaFileRead(setArcaKey)} className="hidden" />
                    </label>
                  </div>
                  <textarea
                    rows={3}
                    value={arcaKey}
                    onChange={(e) => setArcaKey(e.target.value)}
                    placeholder={arcaConfigured ? 'Ya cargada (dejá vacío para mantener la actual)' : '-----BEGIN PRIVATE KEY-----...'}
                    className="w-full bg-navy border border-ivory/15 focus:border-gold/50 rounded-xl p-2.5 text-[11px] font-mono text-ivory placeholder-ivory/25 outline-none resize-none"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <p className="text-[11px] text-ivory/45 max-w-md">
                  Si todavía no tenés los certificados a mano, podés avanzar con <strong>Siguiente</strong> y confirmarlo más adelante desde <em>Configuración → Integraciones</em>. Hasta confirmarlo, Factura ARCA permanecerá bloqueada.
                </p>
                <button
                  type="button"
                  onClick={handleSaveAndVerifyArca}
                  disabled={arcaTesting || !arcaCuit.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors disabled:opacity-45 shrink-0"
                >
                  {arcaTesting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                  {arcaTesting ? 'Probando...' : 'Guardar y confirmar ARCA'}
                </button>
              </div>

              {arcaMsg && (
                <p className={`text-xs px-3 py-2 rounded-xl border ${
                  arcaVerified
                    ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-300'
                    : 'bg-rose-500/12 border-rose-500/35 text-rose-300'
                }`}>
                  {arcaMsg}
                </p>
              )}
            </div>
          )}

          {/* PASO 6: Apariencia y Modo (solo paleta estilizada, sin pills predefinidos) */}
          {currentStep.id === 'appearance' && (
            <div className="space-y-4">
              <div>
                <h3 className="text-base font-bold text-ivory flex items-center gap-2">
                  <Palette className="w-4 h-4 text-gold" />
                  Paleta de color y modo de uso
                </h3>
                <p className="text-xs text-ivory/50 mt-0.5">
                  Elegí el color de acento de tu panel (se aplica al instante en vivo) y cómo preferís trabajar.
                </p>
              </div>

              {/* Paleta estilizada única (sin colores predefinidos) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex items-center gap-3.5 p-3.5 rounded-xl bg-navy/70 border border-ivory/10">
                  <label
                    title="Elegir color principal"
                    className="relative w-14 h-14 rounded-xl overflow-hidden border-2 border-ivory/20 cursor-pointer shrink-0 shadow-md"
                  >
                    <input
                      type="color"
                      value={/^#[0-9a-f]{6}$/i.test(themeAccentColor) ? themeAccentColor : DEFAULT_THEME_ACCENT}
                      onChange={(e) => handleColorChange(e.target.value)}
                      className="absolute -inset-2 w-20 h-20 cursor-pointer border-0 bg-transparent"
                    />
                  </label>
                  <div className="flex-1 min-w-0 space-y-2">
                    <p className="text-xs font-bold text-ivory">Color de acento</p>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={themeAccentColor}
                        maxLength={7}
                        onChange={(e) => handleColorChange(e.target.value)}
                        placeholder="#f5ba46"
                        className="w-24 bg-navy border border-ivory/20 focus:border-gold rounded-lg px-2.5 py-1 text-xs text-ivory font-mono uppercase outline-none"
                      />
                      <button
                        type="button"
                        onClick={handleResetColor}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-[11px] font-medium text-ivory/70 hover:text-ivory transition-colors"
                      >
                        <RotateCcw className="w-3 h-3" /> Restaurar
                      </button>
                    </div>
                  </div>
                </div>

                {/* Tema del panel (Oscuro / Claro) */}
                <div className="p-3.5 rounded-xl bg-navy/70 border border-ivory/10 flex flex-col justify-between gap-2">
                  <p className="text-xs font-bold text-ivory">Tema del panel</p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={(e) => { if (theme !== 'dark') toggleTheme(e); }}
                      className={`flex items-center justify-center gap-1.5 py-2 rounded-lg border text-xs font-semibold transition-colors ${
                        theme === 'dark'
                          ? 'bg-gold/15 border-gold text-gold'
                          : 'bg-navy border-ivory/15 text-ivory/60 hover:text-ivory'
                      }`}
                    >
                      <Moon className="w-3.5 h-3.5" /> Oscuro
                    </button>
                    <button
                      type="button"
                      onClick={(e) => { if (theme !== 'light') toggleTheme(e); }}
                      className={`flex items-center justify-center gap-1.5 py-2 rounded-lg border text-xs font-semibold transition-colors ${
                        theme === 'light'
                          ? 'bg-gold/15 border-gold text-gold'
                          : 'bg-navy border-ivory/15 text-ivory/60 hover:text-ivory'
                      }`}
                    >
                      <Sun className="w-3.5 h-3.5" /> Claro
                    </button>
                  </div>
                </div>
              </div>

              {/* Modo de pantalla */}
              <div>
                <p className="text-xs font-bold text-ivory mb-2">Pantalla principal</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setSelectedUiMode('STANDARD')}
                    className={`text-left p-3.5 rounded-xl border transition-all ${
                      selectedUiMode !== 'SIMPLIFIED'
                        ? 'bg-gold/10 border-gold'
                        : 'bg-navy/60 border-ivory/10 hover:border-ivory/25'
                    }`}
                  >
                    <div className="flex items-center gap-2 mb-1">
                      <LayoutGrid className="w-4 h-4 text-gold" />
                      <span className="text-xs font-bold text-ivory">Modo Completo</span>
                    </div>
                    <p className="text-[11px] text-ivory/50">
                      Menú lateral fijo con acceso rápido a todos los módulos.
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedUiMode('SIMPLIFIED')}
                    className={`text-left p-3.5 rounded-xl border transition-all ${
                      selectedUiMode === 'SIMPLIFIED'
                        ? 'bg-gold/10 border-gold'
                        : 'bg-navy/60 border-ivory/10 hover:border-ivory/25'
                    }`}
                  >
                    <div className="flex items-center gap-2 mb-1">
                      <Zap className="w-4 h-4 text-gold" />
                      <span className="text-xs font-bold text-ivory">Modo Simplificado</span>
                    </div>
                    <p className="text-[11px] text-ivory/50">
                      Tarjetas grandes para tablet o pantalla táctil de mostrador.
                    </p>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* PASO NUEVO: Impresora y Tickets */}
          {currentStep.id === 'printer' && (
            <div className="space-y-4">
              <div>
                <h3 className="text-base font-bold text-ivory flex items-center gap-2">
                  <Printer className="w-4 h-4 text-gold" />
                  Impresora y Tickets
                </h3>
                <p className="text-xs text-ivory/50 mt-0.5">
                  Conectá tu impresora térmica USB o configurá el formato de tickets y guardado automático en PDF.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Columna izquierda: Conexión de impresora USB + prueba */}
                <div className="rounded-xl bg-navy/60 border border-ivory/10 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-ivory flex items-center gap-1.5">
                      <Usb className="w-3.5 h-3.5 text-gold" /> Impresora térmica USB
                    </span>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      connectedPrinters.length > 0
                        ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                        : 'bg-white/5 text-ivory/45'
                    }`}>
                      {connectedPrinters.length > 0 ? `${connectedPrinters.length} conectada(s)` : 'Sin vincular'}
                    </span>
                  </div>

                  {connectedPrinters.length > 0 ? (
                    <div className="space-y-1.5">
                      {connectedPrinters.map((pr, idx) => (
                        <div key={idx} className="px-2.5 py-1.5 rounded-lg bg-navy border border-emerald-500/25 text-xs text-ivory flex items-center justify-between">
                          <span className="truncate font-medium">{pr.name || 'Impresora USB'}</span>
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-ivory/50 leading-relaxed">
                      {webUsbAvailable
                        ? 'Enchufá tu impresora térmica USB y tocá el botón para vincularla directo desde Chrome/Edge sin instalar drivers extra.'
                        : 'Tu navegador no soporta WebUSB directo. Igual podés imprimir tickets usando la impresora configurada en Windows/Mac.'}
                    </p>
                  )}

                  <div className="flex flex-wrap gap-2 pt-1">
                    {webUsbAvailable && (
                      <button
                        type="button"
                        onClick={handleConnectUsbPrinter}
                        disabled={connectingPrinter}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold transition-colors disabled:opacity-50"
                      >
                        {connectingPrinter ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Usb className="w-3.5 h-3.5" />}
                        Conectar impresora USB
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handlePrintTestTicket}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory text-xs font-bold transition-colors"
                    >
                      <Printer className="w-3.5 h-3.5 text-gold" />
                      Imprimir prueba
                    </button>
                  </div>
                </div>

                {/* Columna derecha: Tamaño, pie y PDF */}
                <div className="space-y-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-ivory/65 mb-1">Tamaño de papel</label>
                    <div className="grid grid-cols-3 gap-2">
                      {(['80mm', '58mm', 'A4'] as TicketPaperSize[]).map((size) => (
                        <button
                          key={size}
                          type="button"
                          onClick={() => setTicketPaperSize(size)}
                          className={`py-2 rounded-lg border text-xs font-bold transition-colors ${
                            ticketPaperSize === size
                              ? 'bg-gold text-navy border-gold'
                              : 'bg-navy/60 border-ivory/15 text-ivory/70 hover:border-gold/40'
                          }`}
                        >
                          {size}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-ivory/65 mb-1">Pie de ticket</label>
                    <input
                      type="text"
                      value={ticketFooterText}
                      onChange={(e) => setTicketFooterText(e.target.value)}
                      maxLength={160}
                      placeholder="¡Gracias por tu compra!"
                      className="w-full bg-navy border border-ivory/15 focus:border-gold text-ivory text-xs rounded-xl px-3 py-2 outline-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-navy/60 border border-ivory/10 cursor-pointer">
                      <span className="text-[11px] font-semibold text-ivory">Imprimir ticket automáticamente al cobrar</span>
                      <input
                        type="checkbox"
                        checked={ticketAutoPrint}
                        onChange={(e) => setTicketAutoPrint(e.target.checked)}
                        className="w-3.5 h-3.5 accent-gold"
                      />
                    </label>
                    <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-navy/60 border border-ivory/10 cursor-pointer">
                      <span className="text-[11px] font-semibold text-ivory">Guardar tickets PDF automáticamente en carpeta</span>
                      <input
                        type="checkbox"
                        checked={ticketAutoSavePdf}
                        onChange={(e) => setTicketAutoSavePdf(e.target.checked)}
                        className="w-3.5 h-3.5 accent-gold"
                      />
                    </label>
                    {ticketAutoSavePdf && (
                      <button
                        type="button"
                        onClick={handlePickPdfFolder}
                        disabled={pickingFolder}
                        className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-gold/15 hover:bg-gold/25 border border-gold/35 text-gold text-[11px] font-bold transition-colors"
                      >
                        {pickingFolder ? <Loader2 className="w-3 h-3 animate-spin" /> : <FolderOpen className="w-3 h-3" />}
                        {ticketFolderName ? `Carpeta: ${ticketFolderName}` : 'Elegir carpeta en esta PC'}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* PASO NUEVO: Medios de Pago y Reglas (opcional) */}
          {currentStep.id === 'payments' && (
            <div className="space-y-4">
              <div>
                <h3 className="text-base font-bold text-ivory flex items-center gap-2">
                  <Percent className="w-4 h-4 text-gold" />
                  Medios de Pago y Precios
                </h3>
                <p className="text-xs text-ivory/50 mt-0.5">
                  Opcional · Definí descuentos o recargos rápidos para el POS. Después podés agregar cuotas y precios mayoristas por producto desde Configuración.
                </p>
              </div>

              <div className="space-y-2.5">
                {[
                  {
                    label: 'Efectivo',
                    hint: 'Ej: 10% de descuento por pago en efectivo',
                    mode: cashRuleMode,
                    setMode: setCashRuleMode,
                    pct: cashRulePct,
                    setPct: setCashRulePct,
                  },
                  {
                    label: 'Tarjeta de Crédito',
                    hint: 'Ej: 10% de recargo base con crédito',
                    mode: creditRuleMode,
                    setMode: setCreditRuleMode,
                    pct: creditRulePct,
                    setPct: setCreditRulePct,
                  },
                ].map((r) => (
                  <div
                    key={r.label}
                    className="rounded-xl bg-navy/60 border border-ivory/10 p-3.5 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-ivory">{r.label}</p>
                      <p className="text-[11px] text-ivory/45">{r.hint}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="inline-flex rounded-lg bg-navy border border-ivory/15 p-0.5 text-[11px] font-semibold">
                        {([
                          { k: 'discount', l: 'Descuento' },
                          { k: 'none',     l: 'Sin ajuste' },
                          { k: 'surcharge', l: 'Recargo' },
                        ] as const).map((opt) => (
                          <button
                            key={opt.k}
                            type="button"
                            onClick={() => {
                              r.setMode(opt.k);
                              setPaymentsTouched(true);
                              if (opt.k === 'none') r.setPct('0');
                            }}
                            className={`px-2.5 py-1 rounded-md transition-colors ${
                              r.mode === opt.k
                                ? opt.k === 'discount'
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : opt.k === 'surcharge'
                                    ? 'bg-amber-500/20 text-amber-300'
                                    : 'bg-white/10 text-ivory'
                                : 'text-ivory/45 hover:text-ivory/80'
                            }`}
                          >
                            {opt.l}
                          </button>
                        ))}
                      </div>
                      {r.mode !== 'none' && (
                        <div className="inline-flex items-center gap-1">
                          <input
                            type="number"
                            min={0}
                            max={200}
                            step="0.5"
                            value={r.pct}
                            onChange={(e) => {
                              r.setPct(e.target.value);
                              setPaymentsTouched(true);
                            }}
                            className="w-16 bg-navy border border-ivory/20 rounded-lg px-2 py-1 text-xs text-ivory text-center tabular-nums outline-none focus:border-gold"
                          />
                          <span className="text-xs text-ivory/50">%</span>
                        </div>
                      )}
                    </div>
                  </div>
                ))}

                {!isGastronomy && (
                  <label className="flex items-center justify-between gap-3 px-3.5 py-3 rounded-xl bg-navy/60 border border-ivory/10 cursor-pointer">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-ivory">Mostrar Precios Mayoristas en Tienda Online</p>
                      <p className="text-[11px] text-ivory/45">
                        Cuando configures cantidades o pesos mínimos por producto, tus clientes verán el precio mayorista en la web.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={showWholesaleInStore}
                      onChange={(e) => setShowWholesaleInStore(e.target.checked)}
                      className="w-4 h-4 accent-gold shrink-0"
                    />
                  </label>
                )}

                <div className="rounded-xl bg-gold/5 border border-gold/20 px-3.5 py-2.5 flex items-center gap-2.5 text-[11px] text-ivory/70">
                  <CreditCard className="w-4 h-4 text-gold shrink-0" />
                  <span>
                    Recordá que al terminar podés vincular <strong>Mercado Pago</strong> y configurar <strong>planes de cuotas</strong> desde <em>Configuración → Billeteras y Precios</em>.
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* PASO FINAL: Equipo y Resumen (2 columnas, 1 viewport) */}
          {currentStep.id === 'device' && (
            <div className="space-y-3">
              <div>
                <h3 className="text-base font-bold text-ivory flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-gold" />
                  {subscription?.hasPOS ? 'Equipo y confirmación' : 'Confirmar configuración'}
                </h3>
                <p className="text-xs text-ivory/50 mt-0.5">
                  Revisá tus ajustes y tocá <strong>Guardar y comenzar</strong>. Podés modificar todo después desde Configuración.
                </p>
              </div>

              <div className={`grid grid-cols-1 ${subscription?.hasPOS ? 'md:grid-cols-2' : ''} gap-4`}>
                {subscription?.hasPOS && (
                  <div className="space-y-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-ivory/65 mb-1">
                        Nombre de este puesto (opcional)
                      </label>
                      <div className="relative">
                        <MonitorSmartphone className="w-3.5 h-3.5 text-ivory/40 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={deviceName}
                          onChange={(e) => setDeviceName(e.target.value)}
                          placeholder="Ej: Caja Principal, Barra..."
                          className="w-full bg-navy border border-ivory/15 focus:border-gold text-ivory text-xs rounded-xl pl-8 pr-3 py-2 outline-none"
                        />
                      </div>
                    </div>

                    <label className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-navy/60 border border-ivory/10 cursor-pointer">
                      <span className="flex items-center gap-2 text-xs font-semibold text-ivory">
                        <WifiOff className="w-3.5 h-3.5 text-gold shrink-0" /> Equipo Principal sin conexión
                      </span>
                      <input
                        type="checkbox"
                        checked={setAsOfflinePrimary}
                        onChange={(e) => setSetAsOfflinePrimary(e.target.checked)}
                        className="w-3.5 h-3.5 accent-gold"
                      />
                    </label>
                    <p className="text-[11px] text-ivory/45 leading-relaxed">
                      Si se corta internet, el Equipo Principal puede seguir registrando ventas y sincronizarlas automáticamente al volver la conexión.
                    </p>
                  </div>
                )}

                {/* Resumen compacto */}
                <div className="rounded-xl bg-navy/70 border border-ivory/10 divide-y divide-ivory/10 text-xs h-fit">
                  <div className="px-3.5 py-2.5 flex justify-between gap-2">
                    <span className="text-ivory/50">Comercio</span>
                    <span className="font-bold text-ivory text-right truncate">{storeName || '—'}</span>
                  </div>
                  {!isMenuOnly && (
                    <div className="px-3.5 py-2.5 flex justify-between gap-2">
                      <span className="text-ivory/50">Perfil</span>
                      <span className="font-bold text-gold text-right">
                        {isGastronomy ? 'Restaurante / Gastronomía' : 'Comercio y Servicios'}
                      </span>
                    </div>
                  )}
                  <div className="px-3.5 py-2.5 flex justify-between gap-2">
                    <span className="text-ivory/50">Horarios</span>
                    <span className="font-semibold text-ivory text-right">
                      {useHours ? 'Activados' : 'Manual'}
                    </span>
                  </div>
                  <div className="px-3.5 py-2.5 flex justify-between gap-2">
                    <span className="text-ivory/50">Apariencia</span>
                    <span className="inline-flex items-center gap-1.5 font-semibold text-ivory">
                      <span
                        className="w-3 h-3 rounded-full border border-white/25"
                        style={{ backgroundColor: themeAccentColor }}
                      />
                      {theme === 'light' ? 'Claro' : 'Oscuro'} · {selectedUiMode === 'SIMPLIFIED' ? 'Simplificado' : 'Completo'}
                    </span>
                  </div>
                  {subscription?.hasPOS && (
                    <div className="px-3.5 py-2.5 flex justify-between gap-2">
                      <span className="text-ivory/50">Impresora y Tickets</span>
                      <span className="font-semibold text-ivory text-right">
                        Papel {ticketPaperSize}{connectedPrinters.length > 0 ? ` · ${connectedPrinters.length} USB` : ''}
                      </span>
                    </div>
                  )}
                  {subscription?.hasBilling && (
                    <div className="px-3.5 py-2.5 flex justify-between gap-2">
                      <span className="text-ivory/50">Facturación ARCA</span>
                      <span className={`font-semibold text-right ${arcaVerified ? 'text-emerald-400' : 'text-amber-300'}`}>
                        {arcaVerified ? `Confirmada (PV ${arcaPtoVta})` : 'Pendiente de confirmar'}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer navegación */}
        <div className="px-5 py-3.5 border-t border-ivory/10 bg-navy/60 flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
            disabled={safeIdx === 0 || saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 disabled:opacity-30 text-ivory text-xs font-semibold transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Anterior
          </button>

          {safeIdx < steps.length - 1 ? (
            <button
              type="button"
              onClick={() => setStepIdx((i) => Math.min(steps.length - 1, i + 1))}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold transition-colors"
            >
              Siguiente
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleFinish}
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold disabled:opacity-50 transition-colors"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
              Guardar y comenzar
            </button>
          )}
        </div>
      </div>
    </div>
  );

  return portalTarget ? createPortal(modalContent, portalTarget) : modalContent;
}
