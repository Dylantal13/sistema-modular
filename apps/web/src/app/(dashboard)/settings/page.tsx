'use client';

import { useState, useEffect, useRef } from 'react';
import {
  Settings, Store, User, Shield, Package, CreditCard,
  BarChart3, Wallet, Truck, Check, Eye, EyeOff, KeyRound,
  DollarSign, ClipboardList, RotateCcw, FileText, Loader2,
  ChevronDown, ChevronUp, AlertTriangle, CheckCircle2, Trash2,
  MessageCircle, QrCode, Phone, Pencil, Save, X, UtensilsCrossed, CalendarCheck, UserRound, TrendingUp, Radio, Camera,
  Palette, Upload, MapPin, ExternalLink, Image as ImageIcon, ChefHat, Percent, Receipt, Tag, ShoppingBag, Plus, Send,
} from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { useUiMode, type UiMode } from '@/context/UiModeContext';
import { ORDER_MONITOR_ICONS, BUSINESS_PRESET_LIST, type OrderMonitorIconKey } from '@/lib/business-profiles';
import { getOrderMonitorIcon } from '@/components/ui/OrderMonitorIcon';
import AvatarCropModal from '@/components/ui/AvatarCropModal';
import BankTransferModal from '@/components/billing/BankTransferModal';
import { PLAN_TIERS, PLAN_TIER_RANK, PlanTierUI, getPlanTierMeta, fmtARS } from '@/lib/plan-catalog';

const PLAN_COLORS: Record<string, string> = {
  FREE:       'bg-ivory/10 text-ivory/50 border-ivory/20',
  BASIC:      'bg-sky-500/15 text-sky-300 border-sky-500/30',
  PLUS:       'bg-gold/15 text-gold border-gold/35',
  PRO:        'bg-purple-500/15 text-purple-300 border-purple-500/30',
  ENTERPRISE: 'bg-purple-500/15 text-purple-300 border-purple-500/30',
};

interface AfipConfigState {
  configured: boolean;
  cuit?:       string;
  puntoVenta?: number;
  production?: boolean;
  certPreview?: string;
  updatedAt?:  string;
}

const ACCENT_PRESETS = [
  { label: 'Dorado',    value: '#efba34' },
  { label: 'Esmeralda', value: '#10b981' },
  { label: 'Terracota', value: '#f97316' },
  { label: 'Rubí',      value: '#f43f5e' },
  { label: 'Cielo',     value: '#38bdf8' },
  { label: 'Violeta',   value: '#a855f7' },
];

async function compressBannerFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer la imagen'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Imagen inválida'));
      img.onload = () => {
        const maxDim = 1280;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width > height) { height = Math.round((height * maxDim) / width); width = maxDim; }
          else { width = Math.round((width * maxDim) / height); height = maxDim; }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) { reject(new Error('Canvas error')); return; }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.84));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export default function SettingsPage() {
  const { user, tenant, subscription, refreshSession } = useAuth();
  const { uiMode, setUiMode } = useUiMode();

  // ── Store info editing (item 07) ─────────────────────────────────────────
  const [editingStore, setEditingStore] = useState(false);
  const [storeSaving,  setStoreSaving]  = useState(false);
  const [storeForm,    setStoreForm]    = useState({
    name: tenant?.name ?? '',
    slug: tenant?.slug ?? '',
    phone: tenant?.phone ?? '',
    address: tenant?.address ?? '',
    operatesWithTables: tenant?.operatesWithTables !== false,
    deliveryModes: (tenant?.deliveryModes && tenant.deliveryModes.length > 0 ? tenant.deliveryModes : ['TABLE', 'TAKEAWAY', 'DELIVERY']) as string[],
  });
  const [togglingMod, setTogglingMod] = useState<string | null>(null);
  const [savingDelivery, setSavingDelivery] = useState(false);
  const [savingProfileCfg, setSavingProfileCfg] = useState(false);
  const [upgradeBillingCycle, setUpgradeBillingCycle] = useState<'MONTHLY' | 'ANNUAL'>('MONTHLY');
  const [upgradeModalPlan, setUpgradeModalPlan] = useState<PlanTierUI | null>(null);

  // ── Personalización de la Carta Pública ──────────────────────────────────
  const [menuBannerUrl, setMenuBannerUrl] = useState(tenant?.menuBannerUrl ?? '');
  const [menuSubtitle, setMenuSubtitle] = useState(tenant?.menuSubtitle ?? '');
  const [menuAccentColor, setMenuAccentColor] = useState(tenant?.menuAccentColor || '#efba34');
  const [savingDesign, setSavingDesign] = useState(false);
  const [cartaOrigin, setCartaOrigin] = useState('');

  useEffect(() => {
    setCartaOrigin(window.location.origin);
  }, []);

  // ── Profile editing with security verification (#18) ─────────────────────
  const [editingProfile, setEditingProfile] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const [sendingEmailCode, setSendingEmailCode] = useState(false);
  const [emailCodeSent, setEmailCodeSent] = useState(false);
  const [devEmailCode, setDevEmailCode] = useState<string | null>(null);
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const [avatarSaving, setAvatarSaving] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const [profileForm, setProfileForm] = useState({
    name: user?.name ?? '',
    email: user?.email ?? '',
    newPassword: '',
    pin: '',
    currentPassword: '',
    emailVerificationCode: '',
  });

  const handleSelectAvatarFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error('Seleccioná un archivo de imagen (JPG, PNG, WebP)');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error('La imagen no puede superar los 10 MB');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setCropSrc(String(reader.result));
    reader.onerror = () => toast.error('No se pudo leer la imagen');
    reader.readAsDataURL(file);
  };

  const handleConfirmAvatarCrop = async (croppedDataUrl: string) => {
    setCropSrc(null);
    setAvatarSaving(true);
    try {
      await api.patch('/auth/profile', { avatarUrl: croppedDataUrl });
      await refreshSession();
      toast.success('Foto de perfil actualizada');
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al guardar la foto de perfil');
    } finally {
      setAvatarSaving(false);
    }
  };

  const handleRemoveAvatar = async () => {
    setAvatarSaving(true);
    try {
      await api.patch('/auth/profile', { avatarUrl: null });
      await refreshSession();
      toast.success('Foto de perfil eliminada');
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al quitar la foto');
    } finally {
      setAvatarSaving(false);
    }
  };

  useEffect(() => {
    if (user) {
      setProfileForm((prev) => ({
        ...prev,
        name: user.name ?? '',
        email: user.email ?? '',
      }));
    }
  }, [user]);

  useEffect(() => {
    if (tenant) {
      setStoreForm({
        name: tenant.name ?? '',
        slug: tenant.slug ?? '',
        phone: tenant.phone ?? '',
        address: tenant.address ?? '',
        operatesWithTables: tenant.operatesWithTables !== false,
        deliveryModes: tenant.deliveryModes && tenant.deliveryModes.length > 0 ? tenant.deliveryModes : ['TABLE', 'TAKEAWAY', 'DELIVERY'],
      });
      setMenuBannerUrl(tenant.menuBannerUrl ?? '');
      setMenuSubtitle(tenant.menuSubtitle ?? '');
      setMenuAccentColor(tenant.menuAccentColor || '#efba34');
      setWaNotifyEnabled(Boolean(tenant.orderNotifyWhatsappEnabled));
      setWaNotifyPhones(Array.isArray(tenant.orderNotifyWhatsappPhones) ? tenant.orderNotifyWhatsappPhones : []);
    }
  }, [tenant]);

  // ── WhatsApp Order Notification Bot state (#11) ──────────────────────────
  const [waNotifyEnabled, setWaNotifyEnabled] = useState(false);
  const [waNotifyPhones, setWaNotifyPhones] = useState<string[]>([]);
  const [waNewPhone, setWaNewPhone] = useState('');
  const [waNotifySaving, setWaNotifySaving] = useState(false);
  const [waNotifyTesting, setWaNotifyTesting] = useState(false);

  const saveWaOrderNotify = async (enabled: boolean, phones: string[]) => {
    setWaNotifySaving(true);
    try {
      await api.patch('/auth/tenant', {
        orderNotifyWhatsappEnabled: enabled,
        orderNotifyWhatsappPhones: phones,
      });
      await refreshSession();
      toast.success('Notificaciones de pedidos por WhatsApp actualizadas');
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al guardar notificaciones');
    } finally {
      setWaNotifySaving(false);
    }
  };

  const handleAddWaPhone = () => {
    const clean = waNewPhone.replace(/\D/g, '');
    if (clean.length < 8) {
      toast.error('Ingresá un número válido con código de país (ej: 5491155551234)');
      return;
    }
    if (waNotifyPhones.includes(clean)) {
      toast.info('Ese número ya está en la lista');
      return;
    }
    const next = [...waNotifyPhones, clean];
    setWaNotifyPhones(next);
    setWaNewPhone('');
    saveWaOrderNotify(waNotifyEnabled, next);
  };

  const handleRemoveWaPhone = (phone: string) => {
    const next = waNotifyPhones.filter((p) => p !== phone);
    setWaNotifyPhones(next);
    saveWaOrderNotify(waNotifyEnabled, next);
  };

  const handleTestWaOrderBot = async () => {
    setWaNotifyTesting(true);
    try {
      const { data } = await api.post('/menu/whatsapp-test');
      toast.success(`Mensaje de prueba enviado (${data.sent}/${data.total})`);
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo enviar el mensaje de prueba');
    } finally {
      setWaNotifyTesting(false);
    }
  };

  const handleBannerUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error('Seleccioná un archivo de imagen (JPG, PNG, WebP)');
      return;
    }
    try {
      const dataUrl = await compressBannerFile(file);
      setMenuBannerUrl(dataUrl);
      toast.success('Imagen lista. Guardá los cambios para publicarla.');
    } catch {
      toast.error('No se pudo procesar la imagen');
    }
  };

  const handleSaveDesign = async () => {
    setSavingDesign(true);
    try {
      await api.patch('/auth/tenant', {
        menuBannerUrl: menuBannerUrl.trim() || null,
        menuSubtitle: menuSubtitle.trim() || null,
        menuAccentColor: menuAccentColor || '#efba34',
      });
      await refreshSession();
      toast.success('Personalización de la Carta Pública guardada');
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al guardar la personalización');
    } finally {
      setSavingDesign(false);
    }
  };

  const handleSaveDeliveryConfig = async (nextOperates: boolean, nextModes: string[]) => {
    if (user?.role !== 'ADMIN') return;
    let modes = nextModes.filter((m) => (nextOperates ? true : m !== 'TABLE'));
    if (modes.length === 0) modes = ['TAKEAWAY'];
    setSavingDelivery(true);
    try {
      await api.patch('/auth/tenant', {
        operatesWithTables: nextOperates,
        deliveryModes: modes,
      });
      await refreshSession();
      toast.success('Modalidades de entrega actualizadas');
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al guardar modalidades');
    } finally {
      setSavingDelivery(false);
    }
  };

  const handleRequestEmailCode = async () => {
    if (!profileForm.currentPassword) {
      toast.error('Ingresá tu contraseña actual antes de solicitar el código');
      return;
    }
    setSendingEmailCode(true);
    try {
      const { data } = await api.post('/auth/profile/request-email-code', {
        newEmail: profileForm.email.trim(),
        currentPassword: profileForm.currentPassword,
      });
      setEmailCodeSent(true);
      setDevEmailCode(data._dev_code ?? null);
      toast.success(data.message ?? 'Código de verificación enviado');
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al solicitar código');
    } finally {
      setSendingEmailCode(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profileForm.currentPassword) {
      toast.error('Debés ingresar tu contraseña actual para confirmar los cambios');
      return;
    }
    setProfileSaving(true);
    try {
      await api.patch('/auth/profile', {
        name: profileForm.name.trim(),
        email: profileForm.email.trim(),
        ...(profileForm.newPassword ? { newPassword: profileForm.newPassword } : {}),
        ...(profileForm.pin ? { pin: profileForm.pin } : {}),
        currentPassword: profileForm.currentPassword,
        ...(profileForm.emailVerificationCode ? { emailVerificationCode: profileForm.emailVerificationCode.trim() } : {}),
      });
      await refreshSession();
      toast.success('Perfil y credenciales actualizados');
      setEditingProfile(false);
      setEmailCodeSent(false);
      setDevEmailCode(null);
      setProfileForm((p) => ({ ...p, newPassword: '', pin: '', currentPassword: '', emailVerificationCode: '' }));
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al actualizar el perfil');
    } finally {
      setProfileSaving(false);
    }
  };

  const handleSaveStore = async () => {
    if (!storeForm.name.trim()) { toast.error('El nombre del comercio es obligatorio'); return; }
    const cleanSlug = storeForm.slug.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/(^-|-$)/g, '');
    if (!cleanSlug) { toast.error('El slug / URL no puede estar vacío'); return; }
    setStoreSaving(true);
    try {
      await api.patch('/auth/tenant', {
        name: storeForm.name.trim(),
        slug: cleanSlug,
        phone: storeForm.phone.trim() || null,
        address: storeForm.address.trim() || null,
      });
      await refreshSession();
      setEditingStore(false);
      toast.success('Información del comercio actualizada');
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al guardar los datos del comercio');
    } finally {
      setStoreSaving(false);
    }
  };

  // Dependencias entre módulos acoplados (#06)
  const MODULE_DEPS: Record<string, string[]> = {
    'mod:pedidos':     ['hasMenu'],
    'mod:promociones': ['hasPOS'],
    'mod:ventas':      ['hasPOS'],
    'mod:abonos':      ['hasCRM'],
  };
  const MODULE_DEPENDENTS: Record<string, string[]> = {
    hasMenu: ['mod:pedidos'],
    hasPOS:  ['mod:promociones', 'mod:ventas'],
    hasCRM:  ['mod:abonos'],
  };

  const handleToggleModule = async (flagKey: string) => {
    if (user?.role !== 'ADMIN') return;
    setTogglingMod(flagKey);
    try {
      const current = new Set(tenant?.disabledModules ?? []);
      const willEnable = current.has(flagKey);
      if (willEnable) {
        current.delete(flagKey);
        // Al activar un módulo dependiente, activar automáticamente su módulo padre
        for (const reqKey of MODULE_DEPS[flagKey] ?? []) {
          current.delete(reqKey);
        }
      } else {
        current.add(flagKey);
        // Al desactivar un módulo padre, desactivar automáticamente los dependientes
        for (const depKey of MODULE_DEPENDENTS[flagKey] ?? []) {
          current.add(depKey);
        }
      }
      await api.patch('/auth/tenant', { disabledModules: Array.from(current) });
      await refreshSession();
      toast.success(willEnable ? 'Módulo activado en tu panel' : 'Módulo ocultado del panel');
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al actualizar módulo');
    } finally {
      setTogglingMod(null);
    }
  };

  const handleToggleModuleGroup = async (groupTitle: string, activeKeys: string[], shouldDisable: boolean) => {
    if (user?.role !== 'ADMIN' || activeKeys.length === 0) return;
    setTogglingMod(`group:${groupTitle}`);
    try {
      const current = new Set(tenant?.disabledModules ?? []);
      for (const k of activeKeys) {
        if (shouldDisable) current.add(k);
        else current.delete(k);
      }
      await api.patch('/auth/tenant', { disabledModules: Array.from(current) });
      await refreshSession();
      toast.success(
        shouldDisable
          ? `Grupo "${groupTitle}" desactivado por completo`
          : `Grupo "${groupTitle}" activado por completo`,
      );
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al actualizar el grupo');
    } finally {
      setTogglingMod(null);
    }
  };

  // ── Change password ──────────────────────────────────────────────────────
  const [pwSection,    setPwSection]    = useState(false);
  const [currentPw,   setCurrentPw]    = useState('');
  const [newPw,        setNewPw]        = useState('');
  const [confirmPw,   setConfirmPw]    = useState('');
  const [showCurrent, setShowCurrent]  = useState(false);
  const [showNew,     setShowNew]      = useState(false);
  const [pwSaving,    setPwSaving]     = useState(false);

  const [whatsappSection, setWhatsappSection] = useState(false);
  const [whatsappStatus,  setWhatsappStatus]  = useState<{ wsStatus: string; phoneNumber: string | null }>({ wsStatus: 'disconnected', phoneNumber: null });
  const [whatsappQr,      setWhatsappQr]      = useState<string | null>(null);
  const [whatsappLoading, setWhatsappLoading]  = useState(false);

  // Polling automático mientras se genera o espera escaneo del QR de WhatsApp
  useEffect(() => {
    if (!whatsappSection) return;
    if (whatsappStatus.wsStatus !== 'qr_pending' && whatsappStatus.wsStatus !== 'connecting') return;
    const interval = setInterval(async () => {
      try {
        const { data } = await api.get('/whatsapp/status');
        if (data.wsStatus === 'connected') {
          setWhatsappQr(null);
          setWhatsappStatus({ wsStatus: 'connected', phoneNumber: data.phoneNumber || null });
          toast.success('¡WhatsApp vinculado correctamente!');
        } else if (data.qr) {
          setWhatsappQr(data.qr);
          setWhatsappStatus({ wsStatus: 'qr_pending', phoneNumber: null });
        } else if (data.wsStatus === 'disconnected' && data.error) {
          setWhatsappStatus({ wsStatus: 'disconnected', phoneNumber: null });
          toast.error(data.error);
        }
      } catch { /* silent */ }
    }, 2500);
    return () => clearInterval(interval);
  }, [whatsappSection, whatsappStatus.wsStatus]);

  // ── AFIP config ──────────────────────────────────────────────────────
  const [afipSection,  setAfipSection]  = useState(false);
  const [afipConfig,   setAfipConfig]   = useState<AfipConfigState | null>(null);
  const [afipLoading,  setAfipLoading]  = useState(false);
  const [afipSaving,   setAfipSaving]   = useState(false);
  const [afipTesting,  setAfipTesting]  = useState(false);
  const [afipForm,     setAfipForm]     = useState({
    cuit: '', puntoVenta: '1', certContent: '', keyContent: '', production: false,
  });

  useEffect(() => {
    if (user?.role !== 'ADMIN') return;
    api.get<AfipConfigState>('/afip/config')
      .then(({ data }) => {
        setAfipConfig(data);
        if (data.configured) {
          setAfipForm((f) => ({
            ...f,
            cuit:       data.cuit ?? '',
            puntoVenta: String(data.puntoVenta ?? 1),
            production: data.production ?? false,
          }));
        }
      })
      .catch(() => { /* silent */ });
  }, [user?.role]);

  const handleSaveAfip = async () => {
    if (!afipForm.cuit.match(/^\d{11}$/)) {
      toast.error('CUIT debe tener 11 dígitos sin guiones'); return;
    }
    if (!afipForm.certContent.trim()) { toast.error('Pegue el certificado PEM'); return; }
    if (!afipForm.keyContent.trim())  { toast.error('Pegue la clave privada PEM'); return; }
    setAfipSaving(true);
    try {
      await api.post('/afip/config', {
        cuit:        afipForm.cuit,
        puntoVenta:  Number(afipForm.puntoVenta),
        certContent: afipForm.certContent,
        keyContent:  afipForm.keyContent,
        production:  afipForm.production,
      });
      toast.success('Configuración AFIP guardada correctamente');
      setAfipConfig({ configured: true, cuit: afipForm.cuit, puntoVenta: Number(afipForm.puntoVenta), production: afipForm.production });
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'Error al guardar';
      toast.error(msg);
    } finally { setAfipSaving(false); }
  };

  const handleTestAfip = async () => {
    setAfipTesting(true);
    try {
      const { data } = await api.post('/afip/test');
      const detail = data.lastVoucherC != null
        ? `Última Factura C: #${data.lastVoucherC}`
        : data.lastVoucherB != null
          ? `Última Factura B: #${data.lastVoucherB}`
          : '';
      toast.success(`Conexión con ARCA (${data.environment}) exitosa. ${detail}`.trim());
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'No se pudo conectar con ARCA';
      toast.error(msg);
    } finally { setAfipTesting(false); }
  };

  const handleDeleteAfip = async () => {
    if (!confirm('\u00bfEliminás la configuración AFIP? Los comprobantes quedarán en modo simulación.')) return;
    setAfipLoading(true);
    try {
      await api.delete('/afip/config');
      toast.success('Configuración AFIP eliminada');
      setAfipConfig({ configured: false });
      setAfipForm({ cuit: '', puntoVenta: '1', certContent: '', keyContent: '', production: false });
    } catch { toast.error('Error al eliminar'); }
    finally { setAfipLoading(false); }
  };

  const handleChangePassword = async () => {
    if (!newPw || newPw.length < 6) {
      toast.error('La contraseña nueva debe tener al menos 6 caracteres.');
      return;
    }
    if (newPw !== confirmPw) {
      toast.error('Las contraseñas no coinciden.');
      return;
    }
    setPwSaving(true);
    try {
      await api.post('/auth/change-password', { currentPassword: currentPw, newPassword: newPw });
      toast.success('Contraseña actualizada correctamente.');
      setCurrentPw(''); setNewPw(''); setConfirmPw('');
      setPwSection(false);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'Error al cambiar contraseña.';
      toast.error(msg);
    } finally {
      setPwSaving(false);
    }
  };

  const currentTier = getPlanTierMeta(subscription?.planName || subscription?.plan);
  const currentTierRank = PLAN_TIER_RANK[currentTier.key];
  const planLabel = currentTier.name;

  const disabledSet = new Set(tenant?.disabledModules ?? []);

  const moduleGroups = [
    {
      title: 'Operación / Ventas',
      items: [
        { key: 'hasPOS',          label: 'Punto de Venta (POS)',    desc: 'Cobro rápido en mostrador y celular.',                       icon: Package,         active: subscription?.hasPOS },
        { key: 'hasTables',       label: 'Gestión de Mesas',        desc: 'Mapa visual de salón, comandas, marchas al KDS y división de cuentas.', icon: UtensilsCrossed, active: subscription?.hasTables },
        { key: 'mod:promociones', label: 'Promociones y Descuentos',desc: 'Reglas de descuento por producto o rubro (requiere POS).',  icon: Percent,         active: subscription?.hasPOS },
        { key: 'mod:ventas',      label: 'Historial de Ventas',     desc: 'Listado de tickets y comprobantes emitidos (requiere POS).', icon: Receipt,         active: subscription?.hasPOS },
        { key: 'mod:pedidos',     label: 'Monitor de Pedidos / KDS',desc: 'Tablero de cocina en tiempo real (requiere Carta Digital).', icon: ChefHat,         active: subscription?.hasMenu },
        { key: 'hasCashRegister', label: 'Control de Caja',         desc: 'Apertura, cierre, arqueo y movimientos diarios.',            icon: Wallet,          active: subscription?.hasCashRegister },
        { key: 'hasReturns',      label: 'Devoluciones',            desc: 'Reintegros y reposición automática de stock.',               icon: RotateCcw,       active: subscription?.hasReturns },
      ],
    },
    {
      title: 'Catálogo y Stock',
      items: [
        { key: 'mod:inventory',    label: 'Inventario y Categorías',desc: 'Stock de productos físicos, servicios, costos y categorías.',icon: Package,         active: true },
        { key: 'hasMenu',          label: 'Carta Digital QR',       desc: 'Catálogo público QR con fotos y códigos de mesa.',           icon: UtensilsCrossed, active: subscription?.hasMenu },
        { key: 'hasSuppliers',     label: 'Proveedores y Compras',  desc: 'Gestión de proveedores, órdenes de compra e historial.',     icon: Truck,           active: subscription?.hasSuppliers },
        { key: 'hasAutoPurchases', label: 'Reposición Automática',  desc: 'Sugerencias de compra cuando cae el stock mínimo.',          icon: ShoppingBag,     active: subscription?.hasAutoPurchases },
        { key: 'hasExpiry',        label: 'Vencimientos y Lotes',   desc: 'Alertas anticipadas de productos próximos a vencer.',        icon: AlertTriangle,   active: subscription?.hasExpiry },
      ],
    },
    {
      title: 'Finanzas y Facturación',
      items: [
        { key: 'hasBilling',          label: 'Facturación ARCA / AFIP', desc: 'Emisión de comprobantes electrónicos y remitos.',         icon: CreditCard,    active: subscription?.hasBilling },
        { key: 'hasPaymentGateway',   label: 'Cobranzas / MercadoPago', desc: 'Links de pago y seguimiento de cobros online.',           icon: DollarSign,    active: subscription?.hasPaymentGateway },
        { key: 'hasCreditAccount',    label: 'Cuenta Corriente',        desc: 'Ventas a crédito, saldos y pagos de clientes.',           icon: CreditCard,    active: subscription?.hasCreditAccount },
        { key: 'hasQuotes',           label: 'Presupuestos',            desc: 'Cotizaciones formales convertibles en venta.',            icon: ClipboardList, active: subscription?.hasQuotes },
        { key: 'hasExpenses',         label: 'Gastos Operativos',       desc: 'Registro de egresos por categoría (alquiler, insumos).',  icon: DollarSign,    active: subscription?.hasExpenses },
        { key: 'hasFinancialReports', label: 'Reportes Financieros',    desc: 'P&L, márgenes y flujo de caja consolidado.',              icon: TrendingUp,    active: subscription?.hasFinancialReports },
      ],
    },
    {
      title: 'Clientes y Agenda',
      items: [
        { key: 'hasCRM',          label: 'Clientes (CRM)',   desc: 'Base de clientes, historial de compras y etiquetas.',             icon: UserRound,     active: subscription?.hasCRM },
        { key: 'mod:abonos',      label: 'Abonos y Cuotas',  desc: 'Planes mensuales, vencimientos y cobros (requiere CRM).',         icon: CalendarCheck, active: subscription?.hasCRM },
        { key: 'hasAppointments', label: 'Turnos / Agenda',  desc: 'Calendario diario/semanal con reservas por servicio.',            icon: CalendarCheck, active: subscription?.hasAppointments },
      ],
    },
    {
      title: 'Analítica y Comunicaciones',
      items: [
        { key: 'hasStats',         label: 'Estadísticas',            desc: 'Métricas de ventas, productos top y tendencias.',         icon: BarChart3,     active: subscription?.hasStats },
        { key: 'hasLiveDashboard', label: 'Panel en Vivo',           desc: 'KPIs y actividad operativa en tiempo real.',              icon: Radio,         active: subscription?.hasLiveDashboard },
        { key: 'hasWhatsapp',      label: 'WhatsApp Notificaciones', desc: 'Bot de pedidos, envío de remitos y avisos por WhatsApp.', icon: MessageCircle, active: subscription?.hasWhatsapp },
        { key: 'hasNotifications', label: 'Alertas y Notificaciones',desc: 'Reglas automáticas de stock bajo y vencimientos.',        icon: Shield,        active: subscription?.hasNotifications },
        { key: 'hasHR',            label: 'Personal, Asistencia y Nómina', desc: 'Permisos RBAC, fichajes, horas extras, sueldos e impuestos.', icon: UserRound, active: subscription?.hasHR },
        { key: 'hasFranchise',     label: 'Franquicias / Multi-Sucursal', desc: 'Panel HQ comparativo, catálogo centralizado y regalías.', icon: Store,         active: subscription?.hasFranchise },
        { key: 'hasEcommerce',     label: 'E-commerce',              desc: 'Integración con tienda online y sincronización.',         icon: Store,         active: subscription?.hasEcommerce },
      ],
    },
  ];

  return (
    <div className="space-y-6 max-w-2xl pb-24 md:pb-16 animate-fade-in">

      {/* Header */}
      <div>
        <h2 className="text-base font-semibold text-ivory flex items-center gap-2">
          <Settings className="w-4 h-4 text-gold" /> Configuración
        </h2>
        <p className="text-sm text-ivory/40 mt-0.5">Gestioná tu comercio, módulos activos y cuenta</p>
      </div>

      {/* ── Store info (editable por ADMIN) ─────────────────────────────────── */}
      <div className="bg-navy-light border border-gold/10 rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-gold/10 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Store className="w-3.5 h-3.5 text-gold/60" />
            <h3 className="text-sm font-semibold text-ivory">Información del comercio</h3>
          </div>
          {user?.role === 'ADMIN' && !editingStore && (
            <button
              type="button"
              onClick={() => setEditingStore(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-gold/10 hover:bg-gold/20 border border-gold/25 text-gold text-xs font-semibold transition-colors"
            >
              <Pencil className="w-3 h-3" /> Editar
            </button>
          )}
        </div>
        <div className="px-5 py-4 space-y-3">
          {editingStore ? (
            <div className="space-y-3">
              <div>
                <label className="block text-xs text-ivory/50 mb-1">Nombre del comercio *</label>
                <input
                  value={storeForm.name}
                  onChange={(e) => setStoreForm({ ...storeForm, name: e.target.value })}
                  className="w-full bg-white/5 border border-gold/20 focus:border-gold/50 rounded-xl px-3 py-2 text-sm text-ivory outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-ivory/50 mb-1">Slug / URL (minúsculas y guiones) *</label>
                <input
                  value={storeForm.slug}
                  onChange={(e) => setStoreForm({ ...storeForm, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-') })}
                  className="w-full bg-white/5 border border-gold/20 focus:border-gold/50 rounded-xl px-3 py-2 text-sm text-ivory font-mono outline-none"
                />
                <p className="text-[11px] text-ivory/35 mt-1">Se usa para el acceso al sistema y tu Carta Digital QR (/carta/{storeForm.slug || 'tu-slug'})</p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-ivory/50 mb-1">Teléfono</label>
                  <input
                    value={storeForm.phone}
                    onChange={(e) => setStoreForm({ ...storeForm, phone: e.target.value })}
                    placeholder="+54 9 11 ..."
                    className="w-full bg-white/5 border border-gold/20 focus:border-gold/50 rounded-xl px-3 py-2 text-sm text-ivory outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-ivory/50 mb-1">Dirección</label>
                  <input
                    value={storeForm.address}
                    onChange={(e) => setStoreForm({ ...storeForm, address: e.target.value })}
                    placeholder="Calle y altura"
                    className="w-full bg-white/5 border border-gold/20 focus:border-gold/50 rounded-xl px-3 py-2 text-sm text-ivory outline-none"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setEditingStore(false);
                    if (tenant) setStoreForm({
                      name: tenant.name ?? '',
                      slug: tenant.slug ?? '',
                      phone: tenant.phone ?? '',
                      address: tenant.address ?? '',
                      operatesWithTables: tenant.operatesWithTables !== false,
                      deliveryModes: tenant.deliveryModes && tenant.deliveryModes.length > 0 ? tenant.deliveryModes : ['TABLE', 'TAKEAWAY', 'DELIVERY'],
                    });
                  }}
                  className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-white/5 text-ivory/60 hover:text-ivory text-xs font-medium"
                >
                  <X className="w-3.5 h-3.5" /> Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleSaveStore}
                  disabled={storeSaving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-bold disabled:opacity-40"
                >
                  {storeSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  Guardar cambios
                </button>
              </div>
            </div>
          ) : (
            <>
              <Row label="Nombre">{tenant?.name ?? '—'}</Row>
              <Row label="Slug / URL"><span className="font-mono text-xs">{tenant?.slug ?? '—'}</span></Row>
              <Row label="Teléfono">{tenant?.phone || '—'}</Row>
              <Row label="Dirección">{tenant?.address || '—'}</Row>
              <Row label="Plan">
                <span className={`px-2 py-0.5 rounded-lg border text-xs font-semibold ${PLAN_COLORS[subscription?.plan ?? ''] ?? PLAN_COLORS.FREE}`}>
                  {subscription?.planName || planLabel}
                </span>
              </Row>
              <Row label="Estado">
                <span className="px-2 py-0.5 bg-green-500/10 text-green-400 border border-green-500/20 rounded-lg text-xs font-semibold">
                  Activo
                </span>
              </Row>
            </>
          )}
        </div>
      </div>

      {/* ── Perfil Operativo del Comercio (adapta el POS al rubro) ─────────── */}
      {user?.role === 'ADMIN' && (
        <div id="perfil-negocio" className="scroll-mt-6 bg-navy-light border border-gold/15 rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-gold/10 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <UtensilsCrossed className="w-3.5 h-3.5 text-gold" />
              <div>
                <h3 className="text-sm font-semibold text-ivory">Perfil operativo del comercio (POS y Carta)</h3>
                <p className="text-[11px] text-ivory/45">
                  Define qué catálogo muestra el Punto de Venta y si las meseras operan con mesas desde el POS.
                </p>
              </div>
            </div>
          </div>

          <div className="p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {([
                {
                  profile: 'GASTRONOMY' as const,
                  source: 'MENU' as const,
                  tables: true,
                  title: 'Gastronomía (Restaurante / Bar / Café)',
                  desc: 'Flujo Carta-céntrico: POS y Carta QR operan directo desde Carta Digital con stock numérico opcional, Mesas y Monitor Cocina (KDS). Inventario oculto por defecto.',
                },
                {
                  profile: 'RETAIL' as const,
                  source: 'INVENTORY' as const,
                  tables: false,
                  title: 'Comercio / Retail (Ferretería, Kiosco, Tienda)',
                  desc: 'El POS muestra solo Inventario con control de stock y SKU, sin mesas ni cocina.',
                },
                {
                  profile: 'SERVICES' as const,
                  source: 'INVENTORY' as const,
                  tables: false,
                  title: 'Servicios (Peluquería, Estética, Gimnasio)',
                  desc: 'El POS muestra servicios sin stock físico junto con productos de venta directa.',
                },
                {
                  profile: 'HYBRID' as const,
                  source: (tenant?.posCatalogSource ?? 'BOTH') as 'INVENTORY' | 'MENU' | 'BOTH',
                  tables: tenant?.operatesWithTables !== false,
                  title: 'Híbrido / Personalizado',
                  desc: 'Elegí manualmente qué catálogo mostrar en el POS y cómo combinar Carta e Inventario.',
                },
              ]).map((preset) => {
                const active = (tenant?.businessProfile ?? 'RETAIL') === preset.profile;
                return (
                  <button
                    key={preset.profile}
                    type="button"
                    disabled={savingProfileCfg}
                    onClick={async () => {
                      setSavingProfileCfg(true);
                      try {
                        await api.patch('/auth/tenant', {
                          businessProfile: preset.profile,
                          applyProfileDefaults: true,
                        });
                        await refreshSession();
                        toast.success(`Rubro actualizado a ${preset.title}. Módulos y POS adaptados.`);
                      } catch (err: any) {
                        toast.error(err?.response?.data?.error ?? 'Error al guardar perfil');
                      } finally {
                        setSavingProfileCfg(false);
                      }
                    }}
                    className={`text-left rounded-xl p-3.5 border transition-all disabled:opacity-50 ${
                      active
                        ? 'bg-gold/15 border-gold text-ivory'
                        : 'bg-white/5 border-ivory/10 text-ivory/75 hover:border-gold/35'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="text-xs font-bold text-ivory">{preset.title}</span>
                      {active && <Check className="w-4 h-4 text-gold flex-shrink-0" />}
                    </div>
                    <p className="text-[11px] text-ivory/55 leading-relaxed">{preset.desc}</p>
                  </button>
                );
              })}
            </div>

            {/* Plantillas rápidas por rubro (Presets) */}
            <div className="pt-3 border-t border-ivory/10 space-y-2.5">
              <div>
                <p className="text-xs font-semibold text-ivory">Plantillas por Rubro (Presets)</p>
                <p className="text-[11px] text-ivory/45 mt-0.5">
                  Aplicá la configuración ideal para tu tipo de negocio sin borrar ningún dato existente.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {BUSINESS_PRESET_LIST.map((preset) => {
                  const active = tenant?.businessPreset === preset.key;
                  return (
                    <button
                      key={preset.key}
                      type="button"
                      disabled={savingProfileCfg}
                      onClick={async () => {
                        setSavingProfileCfg(true);
                        try {
                          await api.patch('/auth/tenant', {
                            businessPreset: preset.key,
                            applyPreset: true,
                          });
                          await refreshSession();
                          toast.success(`Preset "${preset.shortLabel}" aplicado. Interfaz, módulos y POS adaptados.`);
                        } catch (err: any) {
                          toast.error(err?.response?.data?.error ?? 'Error al aplicar preset');
                        } finally {
                          setSavingProfileCfg(false);
                        }
                      }}
                      className={`text-left rounded-xl p-3 border transition-all disabled:opacity-50 ${
                        active
                          ? 'bg-gold/15 border-gold text-ivory'
                          : 'bg-white/5 border-ivory/10 text-ivory/75 hover:border-gold/35'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5 mb-1">
                        <span className="text-xs font-bold text-ivory truncate">{preset.shortLabel}</span>
                        {active && <Check className="w-3.5 h-3.5 text-gold flex-shrink-0" />}
                      </div>
                      <p className="text-[10px] text-ivory/50 line-clamp-2 leading-relaxed">{preset.description}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Escalabilidad bajo demanda para Gastronomía: activar Gestión de Insumos y Stock */}
            {tenant?.businessProfile === 'GASTRONOMY' && (() => {
              const inventoryActive = !(tenant?.disabledModules ?? []).includes('mod:inventory');
              return (
                <div className="pt-3 border-t border-ivory/10">
                  <div className="rounded-xl bg-gold/5 border border-gold/25 p-3.5 flex items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold text-gold">Gestión de Insumos y Stock (Modo Avanzado Gastronomía)</p>
                      <p className="text-[11px] text-ivory/60 mt-0.5">
                        Activá el módulo de Inventario cuando necesites controlar compras a proveedores, insumos o stock físico además de la Carta Digital. Cambia automáticamente el POS a Carta + Inventario.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={savingProfileCfg}
                      onClick={async () => {
                        setSavingProfileCfg(true);
                        try {
                          const currentDisabled = tenant?.disabledModules ?? [];
                          const nextDisabled = inventoryActive
                            ? [...new Set([...currentDisabled, 'mod:inventory'])]
                            : currentDisabled.filter((m) => m !== 'mod:inventory');
                          await api.patch('/auth/tenant', { disabledModules: nextDisabled });
                          await refreshSession();
                          toast.success(
                            inventoryActive
                              ? 'Inventario ocultado. El POS vuelve a operar 100% desde Carta Digital.'
                              : 'Gestión de Insumos y Stock activada. POS actualizado a Carta + Inventario.',
                          );
                        } catch {
                          toast.error('Error al actualizar configuración');
                        } finally {
                          setSavingProfileCfg(false);
                        }
                      }}
                      className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-colors ${
                        inventoryActive
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                          : 'bg-gold text-navy hover:bg-gold-light'
                      }`}
                    >
                      {inventoryActive ? 'Activo (Desactivar)' : 'Activar Insumos'}
                    </button>
                  </div>
                </div>
              );
            })()}

            {/* Turnos en POS + Ícono del Monitor de Pedidos */}
            <div className="pt-3 border-t border-ivory/10 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="rounded-xl bg-white/5 border border-ivory/10 p-3.5 flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-ivory">Sistema de Turnos en el POS</p>
                  <p className="text-[11px] text-ivory/45 mt-0.5">
                    Asigna número de turno correlativo diario en cada venta y permite llamar al siguiente.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={savingProfileCfg}
                  onClick={async () => {
                    setSavingProfileCfg(true);
                    try {
                      const next = !tenant?.posTurnEnabled;
                      await api.patch('/auth/tenant', { posTurnEnabled: next });
                      await refreshSession();
                      toast.success(next ? 'Turnos en POS activados' : 'Turnos en POS desactivados');
                    } catch {
                      toast.error('No se pudo actualizar');
                    } finally {
                      setSavingProfileCfg(false);
                    }
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold border flex-shrink-0 ${
                    tenant?.posTurnEnabled
                      ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                      : 'bg-white/5 border-ivory/15 text-ivory/55'
                  }`}
                >
                  {tenant?.posTurnEnabled ? 'Activo' : 'Inactivo'}
                </button>
              </div>

              <div className="rounded-xl bg-white/5 border border-ivory/10 p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-ivory">Ícono del Monitor de Pedidos</p>
                  <button
                    type="button"
                    disabled={savingProfileCfg}
                    onClick={() => handleToggleModule('mod:pedidos')}
                    className="text-[11px] font-semibold text-gold hover:underline"
                  >
                    {disabledSet.has('mod:pedidos') ? 'Mostrar monitor' : 'Ocultar monitor'}
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {ORDER_MONITOR_ICONS.map((ic) => {
                    const IconComp = getOrderMonitorIcon(ic.key);
                    const active = (tenant?.orderMonitorIcon ?? 'chef') === ic.key;
                    return (
                      <button
                        key={ic.key}
                        type="button"
                        disabled={savingProfileCfg}
                        onClick={async () => {
                          setSavingProfileCfg(true);
                          try {
                            await api.patch('/auth/tenant', { orderMonitorIcon: ic.key as OrderMonitorIconKey });
                            await refreshSession();
                            toast.success(`Ícono del monitor: ${ic.label}`);
                          } catch {
                            toast.error('Error al cambiar ícono');
                          } finally {
                            setSavingProfileCfg(false);
                          }
                        }}
                        title={ic.label}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-all ${
                          active
                            ? 'bg-gold text-navy border-gold'
                            : 'bg-navy border-ivory/15 text-ivory/65 hover:text-ivory'
                        }`}
                      >
                        <IconComp className="w-3.5 h-3.5" />
                        <span>{ic.label.split(' ')[0]}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Ajuste fino de fuente del catálogo del POS */}
            <div className="pt-3 border-t border-ivory/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-ivory/80">Qué productos muestra el POS</p>
                <p className="text-[11px] text-ivory/45">
                  Los productos de Inventario marcados “Publicar en Carta QR” se ocultan automáticamente de la carta si se quedan sin stock.
                </p>
              </div>
              <div className="flex gap-1.5 flex-shrink-0">
                {([
                  { id: 'INVENTORY', label: 'Solo Inventario' },
                  { id: 'MENU',      label: 'Solo Carta' },
                  { id: 'BOTH',      label: 'Carta + Inventario' },
                ] as const).map((src) => (
                  <button
                    key={src.id}
                    type="button"
                    disabled={savingProfileCfg}
                    onClick={async () => {
                      setSavingProfileCfg(true);
                      try {
                        await api.patch('/auth/tenant', { posCatalogSource: src.id });
                        await refreshSession();
                        toast.success(`Catálogo del POS: ${src.label}`);
                      } catch {
                        toast.error('Error al actualizar catálogo del POS');
                      } finally {
                        setSavingProfileCfg(false);
                      }
                    }}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border transition-all ${
                      (tenant?.posCatalogSource ?? 'INVENTORY') === src.id
                        ? 'bg-gold text-navy border-gold'
                        : 'bg-white/5 border-ivory/15 text-ivory/65 hover:text-ivory'
                    }`}
                  >
                    {src.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── User profile editable con verificación de seguridad (#18) ───────── */}
      <div id="mi-cuenta" className="scroll-mt-6 bg-navy-light border border-gold/10 rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-gold/10 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <User className="w-3.5 h-3.5 text-gold/60" />
            <h3 className="text-sm font-semibold text-ivory">Mi cuenta</h3>
          </div>
          {!editingProfile && (
            <button
              type="button"
              onClick={() => setEditingProfile(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-gold/10 hover:bg-gold/20 border border-gold/25 text-gold text-xs font-semibold transition-colors"
            >
              <Pencil className="w-3 h-3" /> Editar perfil y seguridad
            </button>
          )}
        </div>
        <div className="px-5 py-4 space-y-4">
          {/* Foto de perfil con recorte interactivo */}
          <div className="flex items-center justify-between gap-4 pb-3 border-b border-ivory/10">
            <div className="flex items-center gap-3.5">
              <div className="relative w-14 h-14 rounded-full overflow-hidden bg-gradient-to-br from-gold to-gold-dark flex items-center justify-center text-navy text-lg font-extrabold flex-shrink-0 ring-2 ring-gold/30">
                {user?.avatarUrl ? (
                  <img src={user.avatarUrl} alt={user.name} className="w-full h-full object-cover" />
                ) : (
                  user?.name?.charAt(0).toUpperCase() ?? '?'
                )}
                {avatarSaving && (
                  <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
                    <Loader2 className="w-5 h-5 animate-spin text-gold" />
                  </div>
                )}
              </div>
              <div>
                <p className="text-sm font-semibold text-ivory">Foto de perfil</p>
                <p className="text-xs text-ivory/45">JPG, PNG o WebP con recorte circular integrado</p>
              </div>
            </div>
            <div className="flex items-center gap-2 flex-shrink-0">
              <input
                ref={avatarInputRef}
                type="file"
                accept="image/*"
                onChange={handleSelectAvatarFile}
                className="hidden"
              />
              <button
                type="button"
                disabled={avatarSaving}
                onClick={() => avatarInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gold/15 hover:bg-gold/25 border border-gold/30 text-gold text-xs font-semibold transition-colors disabled:opacity-50"
              >
                <Camera className="w-3.5 h-3.5" /> {user?.avatarUrl ? 'Cambiar foto' : 'Subir foto'}
              </button>
              {user?.avatarUrl && (
                <button
                  type="button"
                  disabled={avatarSaving}
                  onClick={handleRemoveAvatar}
                  title="Quitar foto de perfil"
                  className="p-1.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 text-red-400 transition-colors disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {cropSrc && (
            <AvatarCropModal
              imageSrc={cropSrc}
              onCancel={() => setCropSrc(null)}
              onConfirm={handleConfirmAvatarCrop}
            />
          )}

          {editingProfile ? (
            <form onSubmit={handleSaveProfile} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-ivory/55 mb-1">Nombre *</label>
                  <input
                    required
                    value={profileForm.name}
                    onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })}
                    className="w-full bg-white/5 border border-gold/20 focus:border-gold/50 rounded-xl px-3 py-2 text-sm text-ivory outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-ivory/55 mb-1">Email *</label>
                  <div className="flex gap-1.5">
                    <input
                      type="email"
                      required
                      value={profileForm.email}
                      onChange={(e) => {
                        setProfileForm({ ...profileForm, email: e.target.value });
                        setEmailCodeSent(false);
                      }}
                      className="flex-1 bg-white/5 border border-gold/20 focus:border-gold/50 rounded-xl px-3 py-2 text-sm text-ivory outline-none"
                    />
                    {profileForm.email.trim().toLowerCase() !== (user?.email ?? '').toLowerCase() && (
                      <button
                        type="button"
                        disabled={sendingEmailCode}
                        onClick={handleRequestEmailCode}
                        className="px-2.5 py-2 rounded-xl bg-gold/15 hover:bg-gold/25 border border-gold/30 text-gold text-[11px] font-semibold whitespace-nowrap disabled:opacity-50"
                      >
                        {sendingEmailCode ? 'Enviando...' : 'Enviar código'}
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {emailCodeSent && (
                <div className="p-3 rounded-xl bg-gold/10 border border-gold/25 space-y-2">
                  <label className="block text-xs font-semibold text-gold">
                    Código de verificación enviado al nuevo correo
                  </label>
                  <input
                    value={profileForm.emailVerificationCode}
                    onChange={(e) => setProfileForm({ ...profileForm, emailVerificationCode: e.target.value })}
                    placeholder="Ingresá los 6 dígitos"
                    className="w-full bg-navy border border-gold/30 rounded-xl px-3 py-2 text-sm text-ivory font-mono tracking-widest outline-none"
                  />
                  {devEmailCode && (
                    <p className="text-[11px] text-ivory/60">Modo desarrollo · Código: <strong className="text-gold">{devEmailCode}</strong></p>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-ivory/55 mb-1">Nueva contraseña (opcional)</label>
                  <input
                    type="password"
                    value={profileForm.newPassword}
                    onChange={(e) => setProfileForm({ ...profileForm, newPassword: e.target.value })}
                    placeholder="Dejar vacío para no cambiar"
                    className="w-full bg-white/5 border border-gold/20 focus:border-gold/50 rounded-xl px-3 py-2 text-sm text-ivory outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-ivory/55 mb-1">PIN operativo de 4 dígitos (opcional)</label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    value={profileForm.pin}
                    onChange={(e) => setProfileForm({ ...profileForm, pin: e.target.value.replace(/\D/g, '').slice(0, 4) })}
                    placeholder="••••"
                    className="w-full bg-white/5 border border-gold/20 focus:border-gold/50 rounded-xl px-3 py-2 text-sm text-ivory tracking-[0.4em] text-center outline-none"
                  />
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/25 space-y-1.5">
                <label className="block text-xs font-semibold text-amber-300">
                  Verificación de seguridad: ingresá tu contraseña actual *
                </label>
                <input
                  type="password"
                  required
                  value={profileForm.currentPassword}
                  onChange={(e) => setProfileForm({ ...profileForm, currentPassword: e.target.value })}
                  placeholder="Tu contraseña actual para confirmar cambios"
                  className="w-full bg-navy border border-amber-500/30 rounded-xl px-3 py-2 text-sm text-ivory outline-none focus:border-gold"
                />
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setEditingProfile(false);
                    setEmailCodeSent(false);
                    setDevEmailCode(null);
                  }}
                  className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-white/5 text-ivory/60 hover:text-ivory text-xs font-medium"
                >
                  <X className="w-3.5 h-3.5" /> Cancelar
                </button>
                <button
                  type="submit"
                  disabled={profileSaving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-bold disabled:opacity-50"
                >
                  {profileSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  Confirmar y guardar
                </button>
              </div>
            </form>
          ) : (
            <>
              <Row label="Nombre">{user?.name ?? '—'}</Row>
              <Row label="Email">{user?.email ?? '—'}</Row>
              <Row label="Rol">
                <span className={`px-2 py-0.5 rounded-lg border text-xs font-semibold ${
                  user?.role === 'ADMIN'
                    ? 'bg-purple-500/10 text-purple-400 border-purple-500/20'
                    : 'bg-blue-500/10 text-blue-400 border-blue-500/20'
                }`}>
                  {user?.role === 'ADMIN' ? 'Administrador' : 'Empleado'}
                </span>
              </Row>
            </>
          )}
        </div>
      </div>

      {/* ── Tu Plan Activo y Upgrade por Transferencia ──────────────────────── */}
      <div id="plan" className="scroll-mt-6 bg-navy-light border border-gold/15 rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-gold/10 flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <CreditCard className="w-3.5 h-3.5 text-gold/70" />
              <h3 className="text-sm font-semibold text-ivory">Tu plan y upgrade</h3>
              <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase ${currentTier.badgeClass}`}>
                Plan {currentTier.name}
              </span>
              {subscription?.paymentStatus === 'pending_review' && (
                <span className="px-2 py-0.5 rounded-md border border-amber-500/30 bg-amber-500/15 text-amber-300 text-[10px] font-semibold">
                  Comprobante en revisión
                </span>
              )}
            </div>
            <p className="text-xs text-ivory/45 mt-0.5">
              Cambiá a un plan superior por transferencia bancaria y desbloqueá nuevos módulos al instante.
            </p>
          </div>
          {user?.role === 'ADMIN' && (
            <div className="inline-flex p-0.5 rounded-xl bg-navy border border-ivory/10 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setUpgradeBillingCycle('MONTHLY')}
                className={`px-2.5 py-1 rounded-lg transition-colors ${upgradeBillingCycle === 'MONTHLY' ? 'bg-gold text-navy' : 'text-ivory/55 hover:text-ivory'}`}
              >
                Mensual
              </button>
              <button
                type="button"
                onClick={() => setUpgradeBillingCycle('ANNUAL')}
                className={`px-2.5 py-1 rounded-lg transition-colors ${upgradeBillingCycle === 'ANNUAL' ? 'bg-gold text-navy' : 'text-ivory/55 hover:text-ivory'}`}
              >
                Anual -20%
              </button>
            </div>
          )}
        </div>

        <div className="p-5 grid grid-cols-1 md:grid-cols-3 gap-3.5">
          {PLAN_TIERS.map((tier) => {
            const isCurrent = tier.key === currentTier.key;
            const canUpgrade = PLAN_TIER_RANK[tier.key] > currentTierRank;
            const price = upgradeBillingCycle === 'ANNUAL' ? tier.annualPrice : tier.monthlyPrice;
            return (
              <div
                key={tier.key}
                className={`rounded-2xl p-4 border flex flex-col justify-between gap-3 ${
                  isCurrent
                    ? 'bg-gold/10 border-gold/45'
                    : 'bg-navy border-ivory/10 hover:border-gold/25 transition-colors'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-1">
                    <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase ${tier.badgeClass}`}>
                      Plan {tier.name}
                    </span>
                    {isCurrent && (
                      <span className="text-[10px] font-bold text-emerald-400">● Activo</span>
                    )}
                  </div>
                  <p className="text-xl font-extrabold text-ivory tabular-nums">
                    {fmtARS(price)}<span className="text-[11px] font-normal text-ivory/45"> / mes</span>
                  </p>
                  <p className="text-[11px] text-ivory/55 leading-snug">{tier.tagline}</p>
                  <ul className="space-y-1 pt-1">
                    {tier.features.slice(0, 4).map((f) => (
                      <li key={f} className="text-[11px] text-ivory/70 flex items-start gap-1.5">
                        <Check className="w-3.5 h-3.5 text-gold flex-shrink-0 mt-0.5" />
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {isCurrent ? (
                  <div className="w-full py-2 text-center rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-bold">
                    Plan actual
                  </div>
                ) : canUpgrade && user?.role === 'ADMIN' ? (
                  <button
                    type="button"
                    onClick={() => setUpgradeModalPlan(tier)}
                    className="w-full py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-bold transition-colors"
                  >
                    Upgradear a {tier.name}
                  </button>
                ) : (
                  <div className="w-full py-2 text-center rounded-xl bg-white/5 border border-ivory/10 text-ivory/40 text-xs font-medium">
                    Incluido en tu plan
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {upgradeModalPlan && (
        <BankTransferModal
          mode="upgrade"
          plan={upgradeModalPlan}
          billingCycle={upgradeBillingCycle}
          onClose={() => setUpgradeModalPlan(null)}
          onSuccess={() => {
            refreshSession();
          }}
        />
      )}

      {/* ── Modalidades de entrega / atención (#03) ────────────────────────── */}
      {user?.role === 'ADMIN' && (
        <div className="bg-navy-light border border-gold/10 rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-gold/10">
            <div className="flex items-center gap-2">
              <UtensilsCrossed className="w-3.5 h-3.5 text-gold/60" />
              <h3 className="text-sm font-semibold text-ivory">Modalidades de entrega</h3>
            </div>
            <p className="text-xs text-ivory/45 mt-0.5">
              Elegí qué modalidades ven tus clientes al hacer pedidos desde la Carta Digital.
            </p>
          </div>
          <div className="px-5 py-4">
            <p className="text-xs font-semibold text-ivory/60 mb-2">Modalidades activas para clientes</p>
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'TABLE',    label: 'En mesa' },
                { id: 'TAKEAWAY', label: 'Retiro' },
                { id: 'DELIVERY', label: 'Delivery' },
              ].map((m) => {
                const active = storeForm.deliveryModes.includes(m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    disabled={savingDelivery}
                    onClick={() => {
                      const next = active
                        ? storeForm.deliveryModes.filter((x) => x !== m.id)
                        : [...storeForm.deliveryModes, m.id];
                      if (next.length === 0) {
                        toast.error('Debe quedar al menos una modalidad activa');
                        return;
                      }
                      handleSaveDeliveryConfig(next.includes('TABLE'), next);
                    }}
                    className={`py-2.5 px-3 rounded-xl text-xs font-semibold border transition-all flex items-center justify-center gap-1.5 ${
                      active
                        ? 'bg-gold/15 border-gold/40 text-gold'
                        : 'bg-white/5 border-ivory/10 text-ivory/45 hover:text-ivory'
                    } disabled:opacity-35 disabled:cursor-not-allowed`}
                  >
                    {active && <Check className="w-3.5 h-3.5" />}
                    {m.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ── Active modules agrupados por categoría (#17) ────────────────────── */}
      <div className="bg-navy-light border border-gold/10 rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-gold/10">
          <div className="flex items-center gap-2">
            <Package className="w-3.5 h-3.5 text-gold/60" />
            <h3 className="text-sm font-semibold text-ivory">Módulos de tu plan</h3>
          </div>
          <p className="text-xs text-ivory/40 mt-0.5">
            Activá o desactivá los módulos incluidos en tu plan organizados por área funcional
          </p>
        </div>
        <div className="px-5 py-4 space-y-5">
          {moduleGroups.map((group) => {
            const includedKeys = group.items.filter((m) => m.active).map((m) => m.key);
            const anyEnabled = includedKeys.some((k) => !disabledSet.has(k));
            const isGroupBusy = togglingMod === `group:${group.title}`;
            return (
            <div key={group.title} className="space-y-2">
              <div className="flex items-center justify-between gap-2 border-b border-gold/10 pb-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-gold/80">
                  {group.title}
                </p>
                {user?.role === 'ADMIN' && includedKeys.length > 0 && (
                  <button
                    type="button"
                    disabled={isGroupBusy}
                    onClick={() => handleToggleModuleGroup(group.title, includedKeys, anyEnabled)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors disabled:opacity-50 ${
                      anyEnabled
                        ? 'bg-white/5 hover:bg-red-500/15 border-ivory/15 hover:border-red-500/30 text-ivory/65 hover:text-red-300'
                        : 'bg-gold/15 hover:bg-gold/25 border-gold/30 text-gold'
                    }`}
                  >
                    {isGroupBusy && <Loader2 className="w-3 h-3 animate-spin" />}
                    {anyEnabled ? 'Desactivar grupo' : 'Activar grupo'}
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 gap-2">
                {group.items.map(({ key, label, desc, icon: Icon, active }) => {
                  const isEnabledByUser = active && !disabledSet.has(key);
                  return (
                    <div key={key} className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border transition-colors ${
                      isEnabledByUser
                        ? 'bg-gold/5 border-gold/20'
                        : active
                          ? 'bg-white/[3%] border-ivory/10 opacity-75'
                          : 'bg-white/3 border-white/5 opacity-45'
                    }`}>
                      <div className="flex items-start gap-2.5 min-w-0">
                        <Icon className={`w-4 h-4 mt-0.5 flex-shrink-0 ${isEnabledByUser ? 'text-gold' : 'text-ivory/35'}`} />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className={`text-sm font-medium ${isEnabledByUser ? 'text-ivory' : 'text-ivory/50'}`}>{label}</span>
                            {active && !isEnabledByUser && (
                              <span className="text-[10px] text-ivory/40">(oculto)</span>
                            )}
                          </div>
                          <p className="text-[11px] text-ivory/45 leading-snug mt-0.5">{desc}</p>
                        </div>
                      </div>
                      {active ? (
                        user?.role === 'ADMIN' ? (
                          <button
                            type="button"
                            disabled={togglingMod === key || isGroupBusy}
                            onClick={() => handleToggleModule(key)}
                            aria-label={`Alternar ${label}`}
                            className={`relative w-11 h-6 rounded-full transition-colors flex-shrink-0 ${
                              isEnabledByUser ? 'bg-gold' : 'bg-white/15'
                            } disabled:opacity-50`}
                          >
                            <span
                              className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-navy shadow transition-transform ${
                                isEnabledByUser ? 'translate-x-5' : ''
                              }`}
                            />
                          </button>
                        ) : (
                          <Check className="w-3.5 h-3.5 text-green-400 flex-shrink-0" />
                        )
                      ) : (
                        <span className="text-xs text-ivory/30 flex-shrink-0">No incluido</span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
            );
          })}
        </div>
      </div>

      {/* ── WhatsApp Config & Bot de Pedidos (admin only) ───────────────── */}
      {user?.role === 'ADMIN' && (subscription?.hasWhatsapp || subscription?.hasMenu) && (
        <div className="bg-navy-light border border-gold/10 rounded-2xl overflow-hidden">
          <button
            onClick={() => {
              setWhatsappSection((v) => !v);
              if (!whatsappStatus.wsStatus || whatsappStatus.wsStatus === 'disconnected') {
                setWhatsappLoading(true);
                api.get('/whatsapp/status')
                  .then(({ data }) => setWhatsappStatus({ wsStatus: data.wsStatus || data.dbStatus || 'disconnected', phoneNumber: data.phoneNumber || null }))
                  .catch(() => {})
                  .finally(() => setWhatsappLoading(false));
              }
            }}
            className="w-full px-5 py-3.5 flex items-center justify-between hover:bg-white/3 transition-colors"
          >
            <div className="flex items-center gap-2">
              <MessageCircle className="w-3.5 h-3.5 text-gold/60" />
              <h3 className="text-sm font-semibold text-ivory">Notificaciones WhatsApp</h3>
              {whatsappStatus.wsStatus === 'connected'
                ? <span className="ml-2 px-1.5 py-0.5 bg-green-500/10 text-green-400 border border-green-500/20 rounded text-[10px] font-semibold">Conectado</span>
                : <span className="ml-2 px-1.5 py-0.5 bg-amber-500/10 text-amber-400 border border-amber-500/20 rounded text-[10px] font-semibold">No conectado</span>}
            </div>
            {whatsappSection
              ? <ChevronUp className="w-3.5 h-3.5 text-ivory/30" />
              : <ChevronDown className="w-3.5 h-3.5 text-ivory/30" />}
          </button>

          {whatsappSection && (
            <div className="border-t border-gold/10 px-5 py-4 space-y-4">
              <p className="text-xs text-ivory/50">
                Vinculá tu WhatsApp para enviar remitos, avisos de deuda y notificaciones automáticas a tus clientes sin costo adicional.
              </p>

              {whatsappStatus.wsStatus === 'connected' && whatsappStatus.phoneNumber && (
                <div className="flex items-center gap-3 p-3 bg-green-500/8 border border-green-500/20 rounded-xl">
                  <Phone className="w-4 h-4 text-green-400 flex-shrink-0" />
                  <div>
                    <p className="text-xs text-green-300 font-semibold">WhatsApp conectado</p>
                    <p className="text-xs text-ivory/50 font-mono">{whatsappStatus.phoneNumber}</p>
                  </div>
                </div>
              )}

              {whatsappQr && (
                <div className="flex flex-col items-center gap-3 p-4 bg-white/5 border border-gold/15 rounded-xl">
                  <div className="flex items-center gap-2 text-xs text-ivory/50">
                    <QrCode className="w-3.5 h-3.5 text-gold" />
                    Escaneá este código QR con tu WhatsApp
                  </div>
                  <div className="bg-white p-3 rounded-xl">
                    <img
                      src={`https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(whatsappQr)}`}
                      alt="QR Code de WhatsApp"
                      width={200}
                      height={200}
                      className="rounded-lg"
                    />
                  </div>
                  <p className="text-[10px] text-ivory/30">Abrí WhatsApp en tu teléfono {'>'} Dispositivos vinculados {'>'} Vincular dispositivo</p>
                </div>
              )}

              <div className="flex gap-3">
                <button
                  onClick={async () => {
                    setWhatsappLoading(true);
                    try {
                      const { data } = await api.post('/whatsapp/scan');
                      if (data.qr) {
                        setWhatsappQr(data.qr);
                        setWhatsappStatus({ wsStatus: 'qr_pending', phoneNumber: null });
                        toast.info('Escaneá el código QR con tu WhatsApp');
                      } else if (data.status === 'connected') {
                        setWhatsappQr(null);
                        setWhatsappStatus({ wsStatus: 'connected', phoneNumber: data.phoneNumber || null });
                        toast.success('WhatsApp ya está conectado');
                      } else if (data.status === 'connecting') {
                        setWhatsappStatus({ wsStatus: 'connecting', phoneNumber: null });
                        toast.info('Conectando con WhatsApp, generando código QR…');
                      } else {
                        toast.error(data.error || 'No se pudo generar el QR. Intentá nuevamente.');
                      }
                    } catch (err: any) {
                      toast.error(err?.response?.data?.error || 'Error al iniciar WhatsApp');
                    } finally {
                      setWhatsappLoading(false);
                    }
                  }}
                  disabled={whatsappLoading}
                  className="flex items-center gap-1.5 px-4 py-2 bg-green-600 hover:bg-green-700 text-white text-sm font-semibold rounded-xl disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  {whatsappLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                  {whatsappLoading
                    ? 'Generando QR…'
                    : whatsappStatus.wsStatus === 'connected'
                      ? 'Reconectar WhatsApp'
                      : 'Vincular WhatsApp'}
                </button>

                {whatsappStatus.wsStatus === 'connected' || whatsappStatus.wsStatus === 'qr_pending' ? (
                  <button
                    onClick={async () => {
                      setWhatsappLoading(true);
                      try {
                        await api.post('/whatsapp/disconnect');
                        setWhatsappQr(null);
                        setWhatsappStatus({ wsStatus: 'disconnected', phoneNumber: null });
                        toast.success('WhatsApp desconectado');
                      } catch (err: any) {
                        toast.error(err?.response?.data?.error || 'Error al desconectar');
                      } finally {
                        setWhatsappLoading(false);
                      }
                    }}
                    disabled={whatsappLoading}
                    className="flex items-center gap-1.5 px-4 py-2 bg-red-500/10 border border-red-500/20 text-red-400 text-sm font-semibold rounded-xl hover:bg-red-500/20 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Desconectar
                  </button>
                ) : null}
              </div>

              {/* Bot automático de notificación de nuevos pedidos (#11) */}
              <div className="pt-4 border-t border-gold/10 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-ivory">Bot de avisos de nuevos pedidos</p>
                    <p className="text-xs text-ivory/45 mt-0.5">
                      Envía automáticamente un WhatsApp a los números configurados cada vez que entra un pedido nuevo.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={waNotifySaving}
                    onClick={() => {
                      const next = !waNotifyEnabled;
                      setWaNotifyEnabled(next);
                      saveWaOrderNotify(next, waNotifyPhones);
                    }}
                    className={`relative w-11 h-6 rounded-full transition-colors flex-shrink-0 ${
                      waNotifyEnabled ? 'bg-gold' : 'bg-white/15'
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-navy shadow transition-transform ${
                        waNotifyEnabled ? 'translate-x-5' : ''
                      }`}
                    />
                  </button>
                </div>

                <div className="flex gap-2">
                  <input
                    value={waNewPhone}
                    onChange={(e) => setWaNewPhone(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleAddWaPhone(); } }}
                    placeholder="Ej: 5491155551234 (con código de país)"
                    className="flex-1 bg-white/5 border border-gold/15 focus:border-gold/50 rounded-xl px-3 py-2 text-xs text-ivory placeholder:text-ivory/30 outline-none font-mono"
                  />
                  <button
                    type="button"
                    disabled={waNotifySaving}
                    onClick={handleAddWaPhone}
                    className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-gold/15 hover:bg-gold/25 border border-gold/30 text-gold text-xs font-semibold transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" /> Agregar
                  </button>
                </div>

                {waNotifyPhones.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {waNotifyPhones.map((phone) => (
                      <span
                        key={phone}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/5 border border-ivory/15 text-xs font-mono text-ivory/80"
                      >
                        +{phone}
                        <button
                          type="button"
                          onClick={() => handleRemoveWaPhone(phone)}
                          className="text-ivory/40 hover:text-red-400"
                          aria-label={`Quitar ${phone}`}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                {waNotifyPhones.length > 0 && (
                  <button
                    type="button"
                    disabled={waNotifyTesting}
                    onClick={handleTestWaOrderBot}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-gold/20 text-xs font-semibold text-ivory transition-colors disabled:opacity-40"
                  >
                    {waNotifyTesting ? <Loader2 className="w-3.5 h-3.5 animate-spin text-gold" /> : <Send className="w-3.5 h-3.5 text-gold" />}
                    Enviar notificación de prueba
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── AFIP Config (admin only) ────────────────────────────────── */}
      {user?.role === 'ADMIN' && subscription?.hasBilling && (
        <div className="bg-navy-light border border-gold/10 rounded-2xl overflow-hidden">
          <button
            onClick={() => setAfipSection((v) => !v)}
            className="w-full px-5 py-3.5 flex items-center justify-between hover:bg-white/3 transition-colors"
          >
            <div className="flex items-center gap-2">
              <FileText className="w-3.5 h-3.5 text-gold/60" />
              <h3 className="text-sm font-semibold text-ivory">Facturación ARCA</h3>
              {afipConfig?.configured
                ? <span className="ml-2 px-1.5 py-0.5 bg-green-500/10 text-green-400 border border-green-500/20 rounded text-[10px] font-semibold">Configurado</span>
                : <span className="ml-2 px-1.5 py-0.5 bg-amber-500/10 text-amber-400 border border-amber-500/20 rounded text-[10px] font-semibold">Simulación</span>}
            </div>
            {afipSection
              ? <ChevronUp className="w-3.5 h-3.5 text-ivory/30" />
              : <ChevronDown className="w-3.5 h-3.5 text-ivory/30" />}
          </button>

          {afipSection && (
            <div className="border-t border-gold/10 px-5 py-4 space-y-4">

              {/* Status banner */}
              {afipConfig?.configured ? (
                <div className="flex items-start gap-2.5 p-3 bg-green-500/8 border border-green-500/20 rounded-xl">
                  <CheckCircle2 className="w-4 h-4 text-green-400 flex-shrink-0 mt-0.5" />
                  <div className="text-xs">
                    <p className="text-green-300 font-semibold">ARCA configurado</p>
                    <p className="text-ivory/50 mt-0.5">CUIT: {afipConfig.cuit} · Pto. Vta: {afipConfig.puntoVenta} · {afipConfig.production ? 'Producción' : 'Homologación'}</p>
                  </div>
                </div>
              ) : (
                <div className="flex items-start gap-2.5 p-3 bg-amber-500/8 border border-amber-500/20 rounded-xl">
                  <AlertTriangle className="w-4 h-4 text-amber-400 flex-shrink-0 mt-0.5" />
                  <p className="text-xs text-amber-300/80">Sin configuración ARCA. Los comprobantes se emiten en <strong>modo simulación</strong> (CAE ficticio). Configurá tus credenciales para operar en homologación o producción real.</p>
                </div>
              )}

              {/* Form */}
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2 sm:col-span-1">
                  <label className="block text-xs text-ivory/50 mb-1">CUIT del emisor <span className="text-red-400">*</span></label>
                  <input
                    value={afipForm.cuit}
                    onChange={(e) => setAfipForm((f) => ({ ...f, cuit: e.target.value.replace(/\D/g,'') }))}
                    maxLength={11}
                    placeholder="20123456789"
                    className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/20 text-sm rounded-xl px-3 py-2 outline-none font-mono"
                  />
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <label className="block text-xs text-ivory/50 mb-1">Punto de venta <span className="text-red-400">*</span></label>
                  <input
                    type="number" min={1} max={9999}
                    value={afipForm.puntoVenta}
                    onChange={(e) => setAfipForm((f) => ({ ...f, puntoVenta: e.target.value }))}
                    className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory text-sm rounded-xl px-3 py-2 outline-none"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-xs text-ivory/50 mb-1">Certificado X.509 (PEM) <span className="text-red-400">*</span></label>
                  <textarea
                    value={afipForm.certContent}
                    onChange={(e) => setAfipForm((f) => ({ ...f, certContent: e.target.value }))}
                    rows={4}
                    placeholder="-----BEGIN CERTIFICATE-----&#10;MIIDxTCCAq2gAwIBAgIRAJ...&#10;-----END CERTIFICATE-----"
                    className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/20 text-xs rounded-xl px-3 py-2 outline-none font-mono resize-none"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-xs text-ivory/50 mb-1">Clave privada (PEM) <span className="text-red-400">*</span></label>
                  <textarea
                    value={afipForm.keyContent}
                    onChange={(e) => setAfipForm((f) => ({ ...f, keyContent: e.target.value }))}
                    rows={4}
                    placeholder="-----BEGIN RSA PRIVATE KEY-----&#10;MIIEowIBAAKCAQEA...&#10;-----END RSA PRIVATE KEY-----"
                    className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/20 text-xs rounded-xl px-3 py-2 outline-none font-mono resize-none"
                  />
                </div>
                <div className="col-span-2">
                  <label className="flex items-center gap-2.5 cursor-pointer select-none">
                    <div
                      onClick={() => setAfipForm((f) => ({ ...f, production: !f.production }))}
                      className={`relative w-10 h-5 rounded-full transition-colors ${ afipForm.production ? 'bg-red-500' : 'bg-white/15' }`}
                    >
                      <span className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${ afipForm.production ? 'translate-x-5' : '' }`} />
                    </div>
                    <span className="text-xs text-ivory/60">
                      {afipForm.production
                        ? <span className="text-red-400 font-semibold">PRODUCCIÓN (ARCA real)</span>
                        : 'Homologación (ambiente de prueba)'}
                    </span>
                  </label>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                {afipConfig?.configured && (
                  <div className="flex items-center gap-3">
                    <button
                      onClick={handleDeleteAfip}
                      disabled={afipLoading}
                      className="flex items-center gap-1.5 text-xs text-red-400 hover:text-red-300 transition-colors"
                    >
                      {afipLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                      Eliminar
                    </button>
                    <button
                      onClick={handleTestAfip}
                      disabled={afipTesting}
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-white/5 hover:bg-white/10 border border-gold/20 text-ivory text-xs font-medium rounded-xl disabled:opacity-40 transition-colors"
                    >
                      {afipTesting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Shield className="w-3.5 h-3.5 text-gold" />}
                      Probar conexión ARCA
                    </button>
                  </div>
                )}
                <button
                  onClick={handleSaveAfip}
                  disabled={afipSaving}
                  className="ml-auto flex items-center gap-1.5 px-4 py-2 bg-gold text-navy text-sm font-semibold rounded-xl hover:bg-gold-light disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  {afipSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                  Guardar configuración ARCA
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── Modo Simplificado / Accesible ─────────────────────────────────── */}
      <div className="bg-navy-light border border-gold/10 rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-gold/10 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Eye className="w-3.5 h-3.5 text-gold/70" />
            <div>
              <h3 className="text-sm font-semibold text-ivory">Modo Simplificado (Accesible)</h3>
              <p className="text-[11px] text-ivory/45">
                Tipografía grande (19px+), alto contraste y solo las 4 acciones esenciales. (La pantalla completa táctil se activa directo desde el POS).
              </p>
            </div>
          </div>
        </div>
        <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
          {([
            {
              id: 'STANDARD' as UiMode,
              title: 'Modo Normal',
              desc: 'Vista completa con barra lateral, métricas y todas las herramientas.',
            },
            {
              id: 'SIMPLIFIED' as UiMode,
              title: 'Modo Simplificado',
              desc: 'Tipografía grande (19px+), 4 botones esenciales y confirmaciones claras.',
            },
          ]).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={async () => {
                await setUiMode(opt.id);
                toast.success(`Interfaz cambiada a ${opt.title}`);
              }}
              className={`text-left rounded-xl p-4 border transition-all ${
                (uiMode === 'SIMPLIFIED' ? 'SIMPLIFIED' : 'STANDARD') === opt.id
                  ? 'bg-gold/15 border-gold text-ivory shadow-sm'
                  : 'bg-white/5 border-ivory/10 text-ivory/70 hover:border-gold/35'
              }`}
            >
              <div className="flex items-center justify-between mb-1">
                <span className="text-sm font-bold text-ivory">{opt.title}</span>
                {(uiMode === 'SIMPLIFIED' ? 'SIMPLIFIED' : 'STANDARD') === opt.id && <Check className="w-4 h-4 text-gold" />}
              </div>
              <p className="text-xs text-ivory/55 leading-relaxed">{opt.desc}</p>
            </button>
          ))}
        </div>
      </div>

      {/* ── Change password ───────────────────────────────────────────────── */}
      <div className="bg-navy-light border border-gold/10 rounded-2xl overflow-hidden">
        <button
          onClick={() => setPwSection((v) => !v)}
          className="w-full px-5 py-3.5 flex items-center justify-between hover:bg-white/3 transition-colors"
        >
          <div className="flex items-center gap-2">
            <KeyRound className="w-3.5 h-3.5 text-gold/60" />
            <h3 className="text-sm font-semibold text-ivory">Cambiar contraseña</h3>
          </div>
          <Shield className={`w-3.5 h-3.5 transition-transform ${pwSection ? 'text-gold rotate-0' : 'text-ivory/30'}`} />
        </button>

        {pwSection && (
          <div className="border-t border-gold/10 px-5 py-4 space-y-3">
            <PwField label="Contraseña actual" value={currentPw} onChange={setCurrentPw} show={showCurrent} onToggle={() => setShowCurrent(v => !v)} />
            <PwField label="Nueva contraseña" value={newPw} onChange={setNewPw} show={showNew} onToggle={() => setShowNew(v => !v)} />
            <PwField label="Confirmar nueva contraseña" value={confirmPw} onChange={setConfirmPw} show={showNew} onToggle={() => setShowNew(v => !v)} />
            <div className="flex justify-end pt-1">
              <button
                onClick={handleChangePassword}
                disabled={pwSaving || !currentPw || !newPw || !confirmPw}
                className="px-4 py-2 bg-gold text-navy text-sm font-semibold rounded-xl hover:bg-gold-light disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                {pwSaving ? 'Guardando…' : 'Actualizar contraseña'}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ── Personalizar Carta Pública ────────────────────────────────────── */}
      {user?.role === 'ADMIN' && (
        <div id="personalizar-carta" className="bg-navy-light border border-gold/10 rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-gold/10 flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <Palette className="w-4 h-4 text-gold" />
              <div>
                <h3 className="text-sm font-semibold text-ivory">Personalizar Carta Pública</h3>
                <p className="text-[11px] text-ivory/45">
                  Foto de portada del local, subtítulo y color de acento de tu carta digital QR.
                </p>
              </div>
            </div>
            {tenant?.slug && cartaOrigin && (
              <a
                href={`${cartaOrigin}/carta/${tenant.slug}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs text-gold hover:underline inline-flex items-center gap-1"
              >
                Ver Carta Pública <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>

          <div className="p-5 space-y-5">
            {/* Vista previa en vivo del encabezado */}
            <div className="rounded-xl border border-ivory/15 overflow-hidden bg-navy">
              <div className="relative overflow-hidden bg-gradient-to-br from-navy-light via-navy to-navy-muted">
                {menuBannerUrl ? (
                  <>
                    <img src={menuBannerUrl} alt="Portada" className="absolute inset-0 w-full h-full object-cover" />
                    <div className="absolute inset-0 bg-gradient-to-t from-navy via-navy/75 to-navy/35" />
                  </>
                ) : (
                  <div className="pointer-events-none absolute -top-24 right-0 w-72 h-72 rounded-full bg-gold/15 blur-[90px]" />
                )}
                <div className={`relative px-5 ${menuBannerUrl ? 'pt-16 pb-5' : 'pt-6 pb-5'}`}>
                  <h4 className="text-xl font-extrabold text-ivory drop-shadow">{tenant?.name ?? 'Tu Comercio'}</h4>
                  {menuSubtitle && <p className="text-xs text-ivory/80 mt-1 max-w-lg">{menuSubtitle}</p>}
                  <div className="flex items-center gap-4 text-xs text-ivory/75 mt-2 flex-wrap">
                    {tenant?.address && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5" style={{ color: menuAccentColor }} /> {tenant.address}
                      </span>
                    )}
                    {tenant?.phone && (
                      <span className="inline-flex items-center gap-1">
                        <Phone className="w-3.5 h-3.5" style={{ color: menuAccentColor }} /> {tenant.phone}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Foto de fondo */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-ivory/75">Foto de portada / fondo del comercio</label>
              <p className="text-[11px] text-ivory/45">
                Se muestra detrás del nombre de tu comercio en la Carta Pública con un degradado automático para mantener excelente lectura.
              </p>
              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-gold/15 hover:bg-gold/25 border border-gold/30 text-xs font-semibold text-gold cursor-pointer transition-colors">
                  <Upload className="w-3.5 h-3.5" /> Subir foto desde PC / celular
                  <input type="file" accept="image/*" onChange={handleBannerUpload} className="hidden" />
                </label>
                {menuBannerUrl && (
                  <button
                    type="button"
                    onClick={() => setMenuBannerUrl('')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 text-xs font-semibold text-red-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Quitar foto
                  </button>
                )}
              </div>
              <input
                value={menuBannerUrl.startsWith('data:') ? '' : menuBannerUrl}
                onChange={(e) => setMenuBannerUrl(e.target.value)}
                placeholder="O pegá una URL de imagen (https://...)"
                className="w-full bg-white/5 border border-ivory/15 rounded-xl px-3.5 py-2 text-xs text-ivory placeholder:text-ivory/30 outline-none focus:border-gold"
              />
            </div>

            {/* Subtítulo / horario */}
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-ivory/75">Subtítulo / horario del local (opcional)</label>
              <input
                value={menuSubtitle}
                onChange={(e) => setMenuSubtitle(e.target.value)}
                maxLength={180}
                placeholder="Ej: Cocina artesanal · Abierto de martes a domingo de 19 a 00 hs"
                className="w-full bg-white/5 border border-ivory/15 rounded-xl px-3.5 py-2.5 text-sm text-ivory placeholder:text-ivory/30 outline-none focus:border-gold"
              />
            </div>

            {/* Color de acento */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-ivory/75">Color de acento</label>
              <div className="flex flex-wrap items-center gap-2">
                {ACCENT_PRESETS.map((c) => (
                  <button
                    key={c.value}
                    type="button"
                    onClick={() => setMenuAccentColor(c.value)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all ${
                      menuAccentColor === c.value
                        ? 'border-gold bg-white/10 text-ivory'
                        : 'border-ivory/10 bg-white/5 text-ivory/60 hover:text-ivory'
                    }`}
                  >
                    <span className="w-3.5 h-3.5 rounded-full border border-white/20" style={{ backgroundColor: c.value }} />
                    {c.label}
                  </button>
                ))}
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border border-ivory/10 bg-white/5 text-ivory/70 cursor-pointer">
                  <ImageIcon className="w-3.5 h-3.5 text-ivory/50" /> Personalizado
                  <input
                    type="color"
                    value={menuAccentColor}
                    onChange={(e) => setMenuAccentColor(e.target.value)}
                    className="w-5 h-5 bg-transparent border-0 cursor-pointer"
                  />
                </label>
              </div>
            </div>

            <div className="flex justify-end pt-2 border-t border-ivory/10">
              <button
                type="button"
                disabled={savingDesign}
                onClick={handleSaveDesign}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gold hover:bg-gold-light text-navy font-bold text-sm disabled:opacity-50 transition-colors"
              >
                {savingDesign ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                Guardar personalización
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between py-1 border-b border-gold/5 last:border-0">
      <span className="text-sm text-ivory/40">{label}</span>
      <span className="text-sm font-medium text-ivory text-right">{children}</span>
    </div>
  );
}

function PwField({
  label, value, onChange, show, onToggle,
}: {
  label: string; value: string; onChange: (v: string) => void;
  show: boolean; onToggle: () => void;
}) {
  return (
    <div className="space-y-1">
      <label className="text-xs text-ivory/50">{label}</label>
      <div className="relative">
        <input
          type={show ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full bg-white/5 border border-gold/15 rounded-xl px-3 py-2 text-sm text-ivory placeholder-ivory/20 focus:outline-none focus:border-gold/40 pr-10"
        />
        <button
          type="button"
          onClick={onToggle}
          className="absolute right-3 top-1/2 -translate-y-1/2 text-ivory/30 hover:text-ivory/60"
        >
          {show ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
        </button>
      </div>
    </div>
  );
}
