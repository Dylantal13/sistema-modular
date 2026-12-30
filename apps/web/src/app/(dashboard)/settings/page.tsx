'use client';

import { useState, useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import {
  Settings, Store, User, Shield, Package, CreditCard,
  BarChart3, Wallet, Truck, Check, Eye, EyeOff, KeyRound,
  DollarSign, ClipboardList, RotateCcw, FileText, Loader2,
  ChevronDown, ChevronUp, ChevronRight, ArrowLeft, AlertTriangle, CheckCircle2, Trash2,
  MessageCircle, QrCode, Phone, Pencil, Save, X, UtensilsCrossed, CalendarCheck, UserRound, TrendingUp, Radio, Camera,
  Palette, Upload, MapPin, ExternalLink, Image as ImageIcon, ChefHat, Percent, Receipt, Tag, ShoppingBag, Plus, Send, Printer, Clock, MonitorSmartphone, Award, Search,
} from 'lucide-react';
import { toast } from 'sonner';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { compressImageFile } from '@/lib/image-compress';
import { useUiMode, type UiMode } from '@/context/UiModeContext';
import { ORDER_MONITOR_ICONS, BUSINESS_PRESET_LIST, type OrderMonitorIconKey } from '@/lib/business-profiles';
import { getOrderMonitorIcon } from '@/components/ui/OrderMonitorIcon';
import { getModuleIcon } from '@/lib/module-icons';
import { getSettingsModuleGroups } from '@/lib/module-registry';
import AvatarCropModal from '@/components/ui/AvatarCropModal';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { ARGENTINA_PROVINCES, getProvinceInfo } from '@/lib/argentina-provinces';
import BankTransferModal from '@/components/billing/BankTransferModal';
import CustomPlanBuilder from '@/components/billing/CustomPlanBuilder';
import PrintingSettingsCard from '@/components/settings/PrintingSettingsCard';
import BusinessHoursCard from '@/components/settings/BusinessHoursCard';
import TenantBackupCard from '@/components/settings/TenantBackupCard';
import WalletsCard from '@/components/settings/WalletsCard';
import PricingRulesCard from '@/components/settings/PricingRulesCard';
import DeliveryConfigCard from '@/components/settings/DeliveryConfigCard';
import ThemeColorsCard from '@/components/settings/ThemeColorsCard';
import LinkedDevicesCard from '@/components/settings/LinkedDevicesCard';
import HardwareOperationsCard from '@/components/settings/HardwareOperationsCard';
import LoyaltySettingsCard from '@/components/settings/LoyaltySettingsCard';
import ArcaSetupTutorial from '@/components/settings/ArcaSetupTutorial';
import BusinessSetupWizard, { type StepId as WizardStepId } from '@/components/onboarding/BusinessSetupWizard';
import { resolveTicketSettings } from '@/lib/ticket-printer';
import {
  DEFAULT_PRICING,
  buildPlanTiers,
  fetchLivePricing,
  PLAN_TIER_RANK,
  PlanTierUI,
  PlatformPricingData,
  getPlanTierMeta,
  fmtARS,
} from '@/lib/plan-catalog';

const PLAN_COLORS: Record<string, string> = {
  FREE:       'bg-ivory/10 text-ivory/50 border-ivory/20',
  BASIC:      'bg-sky-500/15 text-sky-300 border-sky-500/30',
  PLUS:       'bg-gold/15 text-gold border-gold/35',
  PRO:        'bg-purple-500/15 text-purple-300 border-purple-500/30',
  CUSTOM:     'bg-amber-500/15 text-amber-300 border-amber-500/35',
  ENTERPRISE: 'bg-purple-500/15 text-purple-300 border-purple-500/30',
};

interface AfipConfigState {
  configured: boolean;
  hasCert?: boolean;
  hasKey?: boolean;
  verified?: boolean;
  verifiedAt?: string | null;
  cuit?:       string;
  puntoVenta?: number;
  production?: boolean;
  certPreview?: string;
  certExpiresAt?: string | null;
  certDaysLeft?: number | null;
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
  const pathname = usePathname();
  const { user, tenant, subscription, refreshSession } = useAuth();
  const { uiMode, setUiMode } = useUiMode();

  // ── Store info editing (item 07) ─────────────────────────────────────────
  const [editingStore, setEditingStore] = useState(false);
  const [savingLogo, setSavingLogo] = useState(false);
  const storeLogoInputRef = useRef<HTMLInputElement>(null);

  const handleUploadStoreLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setSavingLogo(true);
    try {
      const dataUrl = await compressImageFile(file, { maxWidth: 400, maxHeight: 400, quality: 0.88 });
      await api.patch('/auth/tenant', { logoUrl: dataUrl });
      await refreshSession();
      toast.success('Logo del comercio actualizado');
    } catch (err: any) {
      toast.error(err?.response?.data?.error || err?.message || 'No se pudo cargar el logo');
    } finally {
      setSavingLogo(false);
    }
  };

  const handleRemoveStoreLogo = async () => {
    setSavingLogo(true);
    try {
      await api.patch('/auth/tenant', { logoUrl: null });
      await refreshSession();
      toast.success('Logo eliminado');
    } catch {
      toast.error('No se pudo eliminar el logo');
    } finally {
      setSavingLogo(false);
    }
  };
  const [storeSaving,  setStoreSaving]  = useState(false);
  const [storeForm,    setStoreForm]    = useState({
    name: tenant?.name ?? '',
    slug: tenant?.slug ?? '',
    phone: tenant?.phone ?? '',
    address: tenant?.address ?? '',
    province: tenant?.deliveryConfig?.province ?? '',
    operatesWithTables: tenant?.operatesWithTables !== false,
    deliveryModes: (tenant?.deliveryModes && tenant.deliveryModes.length > 0 ? tenant.deliveryModes : ['TABLE', 'TAKEAWAY', 'DELIVERY']) as string[],
  });
  const [togglingMod, setTogglingMod] = useState<string | null>(null);
  const [savingDelivery, setSavingDelivery] = useState(false);
  const [savingProfileCfg, setSavingProfileCfg] = useState(false);
  const [advancedProfileOpen, setAdvancedProfileOpen] = useState(false);
  const [upgradeBillingCycle, setUpgradeBillingCycle] = useState<'MONTHLY' | 'ANNUAL'>('MONTHLY');
  const [upgradeModalPlan, setUpgradeModalPlan] = useState<PlanTierUI | null>(null);
  const [upgradeCustomModules, setUpgradeCustomModules] = useState<string[] | undefined>(undefined);
  const [livePricing, setLivePricing] = useState<PlatformPricingData>(DEFAULT_PRICING);

  useEffect(() => {
    fetchLivePricing().then(setLivePricing);
  }, []);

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
  const [accountTab, setAccountTab] = useState<'store' | 'profile'>('store');
  const [openModuleGroups, setOpenModuleGroups] = useState<Record<string, boolean>>({});
  const [activeSection, setActiveSection] = useState<
    null | 'account' | 'business' | 'hours' | 'colors' | 'modules' | 'pos_features' | 'hardware' | 'plan' | 'devices' | 'integrations' | 'wallets' | 'pricing-rules'
  >(null);
  const [settingsSearch, setSettingsSearch] = useState('');
  const [showSetupWizard, setShowSetupWizard] = useState(false);
  const [wizardInitialStep, setWizardInitialStep] = useState<WizardStepId | undefined>(undefined);
  const [profileSaving, setProfileSaving] = useState(false);

  // Abrir subconfiguración directa si se navega con ?section= o #hash (compatible con Keep-Alive SPA)
  useEffect(() => {
    const applyTarget = (rawTarget: string | null | undefined, tabOverride?: 'store' | 'profile') => {
      const target = (rawTarget || '').toLowerCase().trim();
      if (!target) return;
      if (target === 'perfil-negocio' || target === 'business') setActiveSection('business');
      else if (target === 'horarios' || target === 'hours') setActiveSection('hours');
      else if (target === 'colores' || target === 'colors') setActiveSection('colors');
      else if (target === 'puntos' || target === 'pos' || target === 'pos_features') setActiveSection('pos_features');
      else if (target === 'plan') setActiveSection('plan');
      else if (target === 'dispositivos' || target === 'devices') setActiveSection('devices');
      else if (target === 'impresion' || target === 'hardware') setActiveSection('hardware');
      else if (target === 'modulos' || target === 'modules') setActiveSection('modules');
      else if (target === 'integraciones' || target === 'integrations') setActiveSection('integrations');
      else if (target === 'billeteras' || target === 'wallets' || target === 'pagos') setActiveSection('wallets');
    else if (target === 'pricing-rules' || target === 'precios' || target === 'cuotas') setActiveSection('pricing-rules');
      else if (target === 'mi-cuenta' || target === 'account') {
        setAccountTab(tabOverride ?? 'profile');
        setActiveSection('account');
      }
    };

    const syncFromUrl = () => {
      if (typeof window === 'undefined') return;
      const params = new URLSearchParams(window.location.search);
      const sectionParam = params.get('section');
      const hashParam = window.location.hash.replace('#', '');
      applyTarget(sectionParam || hashParam);
    };

    const handleCustomSection = (e: Event) => {
      const detail = (e as CustomEvent<{ section?: string; accountTab?: 'store' | 'profile' }>).detail;
      applyTarget(detail?.section, detail?.accountTab);
    };

    syncFromUrl();
    window.addEventListener('hashchange', syncFromUrl);
    window.addEventListener('popstate', syncFromUrl);
    window.addEventListener('prisma:settings-section', handleCustomSection);
    return () => {
      window.removeEventListener('hashchange', syncFromUrl);
      window.removeEventListener('popstate', syncFromUrl);
      window.removeEventListener('prisma:settings-section', handleCustomSection);
    };
  }, [pathname]);
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const [avatarSaving, setAvatarSaving] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const [profileForm, setProfileForm] = useState({
    name: user?.name ?? '',
    email: user?.email ?? '',
    newPassword: '',
    pin: '',
    currentPassword: '',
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
    if (user && !editingProfile) {
      setProfileForm((prev) => ({
        ...prev,
        name: user.name ?? '',
        email: user.email ?? '',
        newPassword: '',
        pin: '',
        currentPassword: '',
      }));
    }
  }, [user, editingProfile]);

  useEffect(() => {
    if (tenant && !editingStore) {
      setStoreForm({
        name: tenant.name ?? '',
        slug: tenant.slug ?? '',
        phone: tenant.phone ?? '',
        address: tenant.address ?? '',
        province: tenant.deliveryConfig?.province ?? '',
        operatesWithTables: tenant.operatesWithTables !== false,
        deliveryModes: tenant.deliveryModes && tenant.deliveryModes.length > 0 ? tenant.deliveryModes : ['TABLE', 'TAKEAWAY', 'DELIVERY'],
      });
    }
  }, [tenant, editingStore]);

  useEffect(() => {
    if (tenant) {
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
    if (whatsappStatus.wsStatus !== 'connected') {
      toast.error('Primero vinculá tu WhatsApp arriba con el botón "Vincular WhatsApp" para poder enviar avisos.');
      return;
    }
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
      const currentDisabled = new Set(tenant?.disabledModules ?? []);
      if (nextOperates) {
        currentDisabled.delete('hasTables');
      } else {
        currentDisabled.add('hasTables');
      }
      await api.patch('/auth/tenant', {
        operatesWithTables: nextOperates,
        deliveryModes: modes,
        disabledModules: Array.from(currentDisabled),
      });
      await refreshSession();
      toast.success(
        nextOperates
          ? 'Modalidades de entrega actualizadas'
          : 'Modalidades actualizadas · Módulo de Mesas ocultado',
      );
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al guardar modalidades');
    } finally {
      setSavingDelivery(false);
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
      });
      await refreshSession();
      toast.success('Perfil y credenciales actualizados');
      setEditingProfile(false);
      setProfileForm((p) => ({ ...p, newPassword: '', pin: '', currentPassword: '' }));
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
        deliveryConfig: {
          ...(tenant?.deliveryConfig ?? {}),
          province: storeForm.province || null,
        },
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

  // Dependencias entre módulos acoplados (#06) — adaptadas al rubro (Gastronomía vs Retail)
  const isGastroProfile = tenant?.businessProfile === 'GASTRONOMY' || tenant?.businessProfile === 'HYBRID';
  const MODULE_DEPS: Record<string, string[]> = {
    'mod:pedidos':     isGastroProfile ? ['hasMenu'] : (subscription?.hasOnlineOrders ? [] : ['hasEcommerce']),
    'mod:ventas':      ['hasPOS'],
    'mod:abonos':      ['hasCRM'],
  };
  const MODULE_DEPENDENTS: Record<string, string[]> = {
    ...(isGastroProfile ? { hasMenu: ['mod:pedidos'] } : (!subscription?.hasOnlineOrders ? { hasEcommerce: ['mod:pedidos'] } : {})),
    hasPOS:  ['mod:ventas'],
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
      const patchPayload: Record<string, unknown> = { disabledModules: Array.from(current) };
      if (flagKey === 'hasTables') {
        const curModes = tenant?.deliveryModes && tenant.deliveryModes.length > 0
          ? tenant.deliveryModes
          : ['TABLE', 'TAKEAWAY', 'DELIVERY'];
        let nextModes = willEnable
          ? Array.from(new Set(['TABLE', ...curModes]))
          : curModes.filter((m) => m !== 'TABLE');
        if (nextModes.length === 0) nextModes = ['TAKEAWAY'];
        patchPayload.operatesWithTables = willEnable;
        patchPayload.deliveryModes = nextModes;
      }
      await api.patch('/auth/tenant', patchPayload);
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
      const patchPayload: Record<string, unknown> = { disabledModules: Array.from(current) };
      if (activeKeys.includes('hasTables')) {
        const enableTables = !shouldDisable;
        const curModes = tenant?.deliveryModes && tenant.deliveryModes.length > 0
          ? tenant.deliveryModes
          : ['TABLE', 'TAKEAWAY', 'DELIVERY'];
        let nextModes = enableTables
          ? Array.from(new Set(['TABLE', ...curModes]))
          : curModes.filter((m) => m !== 'TABLE');
        if (nextModes.length === 0) nextModes = ['TAKEAWAY'];
        patchPayload.operatesWithTables = enableTables;
        patchPayload.deliveryModes = nextModes;
      }
      await api.patch('/auth/tenant', patchPayload);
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

  // Consultar estado real de WhatsApp apenas se entra a Configuración / Integraciones
  useEffect(() => {
    if (user?.role !== 'ADMIN' || (!subscription?.hasWhatsapp && !subscription?.hasMenu)) return;
    api.get('/whatsapp/status')
      .then(({ data }) => {
        setWhatsappStatus({
          wsStatus: data.wsStatus || 'disconnected',
          phoneNumber: data.phoneNumber || null,
        });
        if (data.wsStatus === 'qr_pending' && data.qr) setWhatsappQr(data.qr);
      })
      .catch(() => {});
  }, [user?.role, subscription?.hasWhatsapp, subscription?.hasMenu, activeSection]);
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
  const [afipEditing,  setAfipEditing]  = useState(false);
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
    const cleanCuit = afipForm.cuit.replace(/\D/g, '');
    if (!cleanCuit.match(/^\d{11}$/)) {
      toast.error('CUIT debe tener 11 dígitos sin guiones'); return;
    }
    setAfipSaving(true);
    try {
      const { data } = await api.post<{ hasCert: boolean; hasKey: boolean; isComplete: boolean }>('/afip/config', {
        cuit:        cleanCuit,
        puntoVenta:  Number(afipForm.puntoVenta) || 1,
        certContent: afipForm.certContent.trim(),
        keyContent:  afipForm.keyContent.trim(),
        production:  afipForm.production,
      });
      if (data.isComplete) {
        toast.success('Configuración ARCA guardada. Ya podés probar la conexión.');
      } else {
        const missing = [!data.hasCert ? 'Certificado (.crt)' : null, !data.hasKey ? 'Clave Privada (.key)' : null].filter(Boolean).join(' y ');
        toast.success(`Borrador ARCA guardado · Todavía falta cargar: ${missing}`);
      }
      setAfipConfig((prev) => ({
        ...prev,
        configured: data.isComplete,
        hasCert: data.hasCert,
        hasKey: data.hasKey,
        verified: false,
        verifiedAt: null,
        cuit: cleanCuit,
        puntoVenta: Number(afipForm.puntoVenta) || 1,
        production: afipForm.production,
      }));
      setAfipForm((f) => ({ ...f, certContent: '', keyContent: '' }));
      if (data.isComplete) setAfipEditing(false);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'Error al guardar';
      toast.error(msg);
    } finally { setAfipSaving(false); }
  };

  const handleTestAfip = async () => {
    setAfipTesting(true);
    try {
      const { data } = await api.post('/afip/test');
      const parts = [
        data.lastVoucherA != null ? `Fact. A #${data.lastVoucherA}` : null,
        data.lastVoucherB != null ? `Fact. B #${data.lastVoucherB}` : null,
        data.lastVoucherC != null ? `Fact. C #${data.lastVoucherC}` : null,
      ].filter(Boolean);
      const detail = parts.length > 0 ? `Últimos comprobantes: ${parts.join(' · ')}` : '';
      setAfipConfig((prev) => prev ? { ...prev, verified: true, verifiedAt: data.verifiedAt ?? new Date().toISOString() } : prev);
      toast.success(`Conexión con ARCA (${data.environment === 'production' ? 'Producción' : 'Homologación'}) exitosa. ${detail}`.trim());
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'No se pudo conectar con ARCA';
      toast.error(msg);
    } finally { setAfipTesting(false); }
  };

  const handleDeleteAfip = async () => {
    if (!(await confirmDialog({ title: 'Eliminar configuración AFIP', message: '¿Eliminás la configuración AFIP? Los comprobantes quedarán en modo simulación.', confirmLabel: 'Eliminar' }))) return;
    setAfipLoading(true);
    try {
      await api.delete('/afip/config');
      toast.success('Configuración AFIP eliminada');
      setAfipConfig({ configured: false });
      setAfipEditing(false);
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
  const planLabel = currentTier.shortName || currentTier.name;

  const [savingPaymentMethods, setSavingPaymentMethods] = useState(false);
  const [newStorageLoc, setNewStorageLoc] = useState('');
  const [savingStorageLocs, setSavingStorageLocs] = useState(false);
  const [creditAlertDaysInput, setCreditAlertDaysInput] = useState(() =>
    tenant?.creditAlertDays != null ? String(tenant.creditAlertDays) : '',
  );
  const [creditAlertMaxInput, setCreditAlertMaxInput] = useState(() =>
    tenant?.creditAlertMaxAmount != null ? String(tenant.creditAlertMaxAmount) : '',
  );
  const [savingCreditAlerts, setSavingCreditAlerts] = useState(false);
  const [opsSubTab, setOpsSubTab] = useState<'operativa' | 'deposito' | 'pagos' | 'precios' | null>(null);
  const [showAccountHours, setShowAccountHours] = useState(() =>
    Boolean(tenant?.menuHoursEnabled || tenant?.autoCashOpenEnabled || tenant?.autoCashCloseEnabled || tenant?.autoCashEnabled),
  );

  const disabledSet = new Set(tenant?.disabledModules ?? []);
  const employeeAllowedSet = new Set(tenant?.employeeAllowedModules ?? ['hasPOS', 'mod:inventory', 'hasMenu']);

  const EMPLOYEE_ELIGIBLE_MODULES = new Set([
    'hasPOS',
    'hasTables',
    'mod:pedidos',
    'mod:promociones',
    'mod:ventas',
    'hasCashRegister',
    'hasReturns',
    'mod:inventory',
    'mod:compras',
    'hasMenu',
    'hasExpiry',
    'hasCRM',
    'hasCreditAccount',
    'mod:abonos',
    'hasAppointments',
    'hasQuotes',
    'hasBilling',
    'hasRoutes',
  ]);

  const EMPLOYEE_PRESETS: Array<{ id: string; label: string; desc: string; modules: string[] }> = [
    {
      id: 'cajero',
      label: 'Cajero / Mostrador',
      desc: 'POS, Caja, Ventas, Pedidos y Clientes',
      modules: ['hasPOS', 'hasCashRegister', 'mod:ventas', 'mod:pedidos', 'hasCRM', 'hasMenu'],
    },
    {
      id: 'deposito',
      label: 'Depósito / Armado',
      desc: 'Inventario, Pedidos, Rutas (Hojas de Depósito) y Vencimientos',
      modules: ['mod:inventory', 'mod:pedidos', 'hasRoutes', 'hasExpiry', 'mod:compras'],
    },
    {
      id: 'repartidor',
      label: 'Repartidor / Preventa',
      desc: 'Rutas, Pedidos, Clientes y Cuenta Corriente',
      modules: ['hasRoutes', 'mod:pedidos', 'hasCRM', 'hasCreditAccount'],
    },
    {
      id: 'encargado',
      label: 'Encargado General',
      desc: 'Operación completa sin configuración del sistema',
      modules: [
        'hasPOS', 'hasCashRegister', 'mod:ventas', 'mod:pedidos', 'mod:inventory',
        'mod:compras', 'hasCRM', 'hasCreditAccount', 'hasRoutes', 'hasQuotes',
        'hasBilling', 'hasReturns', 'hasExpiry', 'hasMenu', 'mod:promociones',
      ],
    },
  ];

  const handleApplyEmployeePreset = async (preset: { id: string; label: string; modules: string[] }) => {
    if (user?.role !== 'ADMIN') return;
    setTogglingMod(`preset:${preset.id}`);
    try {
      await api.patch('/auth/tenant', { employeeAllowedModules: preset.modules });
      await refreshSession();
      toast.success(`Perfil de empleados "${preset.label}" aplicado`);
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al aplicar perfil');
    } finally {
      setTogglingMod(null);
    }
  };

  const handleSaveStorageLocations = async (nextLocations: string[]) => {
    if (user?.role !== 'ADMIN') return;
    setSavingStorageLocs(true);
    try {
      await api.patch('/auth/tenant', { storageLocations: nextLocations });
      await refreshSession();
      toast.success('Ubicaciones de depósito actualizadas');
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo guardar las ubicaciones');
    } finally {
      setSavingStorageLocs(false);
    }
  };

  const handleTogglePaymentMethod = async (methodKey: 'CASH' | 'CARD' | 'TRANSFER' | 'CREDIT_ACCOUNT', label: string) => {
    if (user?.role !== 'ADMIN') return;
    const currentDisabled = new Set(tenant?.disabledPaymentMethods ?? []);
    const coreMethods = ['CASH', 'CARD', 'TRANSFER'];
    const willDisable = !currentDisabled.has(methodKey);
    if (willDisable && coreMethods.includes(methodKey)) {
      const remainingCore = coreMethods.filter((m) => m !== methodKey && !currentDisabled.has(m));
      if (remainingCore.length === 0) {
        toast.warning('Debe quedar al menos un medio de pago principal activo (Efectivo, Tarjeta o Transferencia).');
        return;
      }
    }
    if (willDisable) currentDisabled.add(methodKey);
    else currentDisabled.delete(methodKey);
    setSavingPaymentMethods(true);
    try {
      await api.patch('/auth/tenant', { disabledPaymentMethods: Array.from(currentDisabled) });
      await refreshSession();
      toast.success(willDisable ? `${label} desactivado en POS y cobranzas` : `${label} activado`);
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo actualizar los medios de pago');
    } finally {
      setSavingPaymentMethods(false);
    }
  };

  const handleToggleEmployeeModule = async (flagKey: string, label: string) => {
    if (user?.role !== 'ADMIN') return;
    setTogglingMod(`emp:${flagKey}`);
    try {
      const next = new Set(tenant?.employeeAllowedModules ?? ['hasPOS', 'mod:inventory', 'hasMenu']);
      const willAllow = !next.has(flagKey);
      if (willAllow) next.add(flagKey);
      else next.delete(flagKey);
      await api.patch('/auth/tenant', { employeeAllowedModules: Array.from(next) });
      await refreshSession();
      toast.success(
        willAllow
          ? `"${label}" ahora visible para empleados`
          : `"${label}" ocultado para empleados`,
      );
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al actualizar acceso de empleados');
    } finally {
      setTogglingMod(null);
    }
  };

  const profileForMods = tenant?.businessProfile ?? 'RETAIL';
  const isGastroOrHybridMods = profileForMods === 'GASTRONOMY' || profileForMods === 'HYBRID';
  const moduleGroups = getSettingsModuleGroups(profileForMods, subscription, tenant?.orderMonitorIcon);

  type SettingsGroupKey = 'operacion' | 'hardware' | 'negocio' | 'plan';

  const settingsSections = [
    // 1. Operación y Cobros (agrupa Operativa, Depósito/Morosidad, Medios de Pago/Billeteras y Precios/Cuotas en pestañas)
    {
      id: 'pos_features' as const,
      group: 'operacion' as SettingsGroupKey,
      title: isGastroOrHybridMods ? 'Operación, POS y Carta' : 'Operación y Cobros',
      desc: isGastroOrHybridMods
        ? 'Venta por peso, modificadores, recetas, medios de pago, billeteras, cuotas y clientes.'
        : 'Venta por peso, ubicaciones de depósito, medios de pago, billeteras, cuotas, clientes y morosidad.',
      icon: Settings,
      badge: '4 pestañas',
      visible: user?.role === 'ADMIN',
    },
    // 2. Módulos y Empleados
    {
      id: 'modules' as const,
      group: 'operacion' as SettingsGroupKey,
      title: 'Módulos y Empleados',
      desc: 'Activá o desactivá módulos, modo sin mostrador (ocultar POS) y perfiles de acceso para empleados.',
      icon: Package,
      badge: `${moduleGroups.reduce((acc, g) => acc + g.items.filter((m) => m.active && !disabledSet.has(m.key)).length, 0)} activos`,
      visible: true,
    },
    // 3. Impresión y Hardware
    {
      id: 'hardware' as const,
      group: 'hardware' as SettingsGroupKey,
      title: 'Impresión y Hardware',
      desc: 'Impresoras térmicas, 1 o 2 copias de ticket, PDF automático, cajón de dinero, balanza y visor.',
      icon: Printer,
      badge: resolveTicketSettings(tenant).paperSize,
      visible: true,
    },
    // 4. Integraciones (ARCA y WhatsApp)
    {
      id: 'integrations' as const,
      group: 'plan' as SettingsGroupKey,
      title: 'Integraciones (ARCA y WhatsApp)',
      desc: 'Facturación electrónica ARCA / AFIP (generador 1-clic) y bot de avisos por WhatsApp.',
      icon: MessageCircle,
      badge: afipConfig?.configured || whatsappStatus.wsStatus === 'connected' ? 'Configurado' : 'Opcional',
      visible: user?.role === 'ADMIN' && Boolean(subscription?.hasWhatsapp || subscription?.hasMenu || subscription?.hasBilling),
    },
    // 5. Mi Comercio y Apariencia (incluye Colores y Horarios opcionales adentro)
    {
      id: 'account' as const,
      group: 'negocio' as SettingsGroupKey,
      title: 'Mi Comercio y Apariencia',
      desc: 'Datos del negocio, cuenta, contraseña, PIN y horarios opcionales.',
      icon: Store,
      badge: tenant?.name || 'Cuenta',
      visible: true,
    },
    // 6. Plan y Suscripción
    {
      id: 'plan' as const,
      group: 'plan' as SettingsGroupKey,
      title: 'Plan y Suscripción',
      desc: 'Tu suscripción actual, comparativa de planes y upgrade por transferencia.',
      icon: CreditCard,
      badge: `Plan ${planLabel}`,
      visible: true,
    },
  ].filter((s) => s.visible);

  const SETTINGS_GROUPS: Array<{
    key: SettingsGroupKey;
    title: string;
    subtitle: string;
    iconBg: string;
    borderHover: string;
    dotCls: string;
  }> = [
    {
      key: 'operacion',
      title: 'Operación del POS y Catálogo',
      subtitle: 'Cómo vendés, qué módulos se muestran y cómo operan tus horarios y premios',
      iconBg: 'bg-indigo-500/15 border-indigo-500/35 text-indigo-400',
      borderHover: 'border-indigo-500/20 hover:border-indigo-400/50',
      dotCls: 'bg-indigo-500',
    },
    {
      key: 'hardware',
      title: 'Hardware e Impresión',
      subtitle: 'Equipamiento físico del mostrador: impresoras, cajón de dinero, balanzas, visor y equipos',
      iconBg: 'bg-emerald-500/15 border-emerald-500/35 text-emerald-400',
      borderHover: 'border-emerald-500/20 hover:border-emerald-400/50',
      dotCls: 'bg-emerald-500',
    },
    {
      key: 'negocio',
      title: 'Tu Negocio y Apariencia',
      subtitle: 'Datos del local, perfil de rubro, cuenta de usuario y paleta de colores',
      iconBg: 'bg-amber-500/15 border-amber-500/35 text-amber-400',
      borderHover: 'border-amber-500/20 hover:border-amber-400/50',
      dotCls: 'bg-amber-500',
    },
    {
      key: 'plan',
      title: 'Plan e Integraciones',
      subtitle: 'Suscripción, facturación electrónica ARCA / AFIP y notificaciones por WhatsApp',
      iconBg: 'bg-violet-500/15 border-violet-500/35 text-violet-400',
      borderHover: 'border-violet-500/20 hover:border-violet-400/50',
      dotCls: 'bg-violet-500',
    },
  ];

  const SECTION_KEYWORDS: Record<string, string[]> = {
    account:         ['perfil', 'usuario', 'clave', 'contraseña', 'password', 'email', 'correo', 'foto', 'avatar', 'cuenta', 'backup', 'respaldo', 'excel', 'exportar', 'datos'],
    business:        ['comercio', 'local', 'negocio', 'rubro', 'gastronomia', 'retail', 'servicios', 'direccion', 'telefono', 'nombre', 'delivery', 'retiro', 'mesas', 'logo'],
    hours:           ['horarios', 'apertura', 'cierre', 'caja', 'automatico', 'feriados', 'fechas', 'turnos', 'fuera de horario', 'carta'],
    colors:          ['colores', 'tema', 'claro', 'oscuro', 'light', 'dark', 'acento', 'paleta', 'apariencia', 'estetica'],
    modules:         ['modulos', 'menu', 'sidebar', 'ocultar', 'activar', 'empleados', 'permisos', 'franquicias', 'tienda', 'carta', 'inventario', 'turnos', 'abonos'],
    pos_features:    ['pos', 'puntos', 'fidelidad', 'fidelizacion', 'recompensas', 'dolar', 'euro', 'moneda', 'multimoneda', 'cotizacion', 'turnos', 'fiscal', 'iva', 'monotributo', 'iibb'],
    hardware:        ['impresora', 'ticket', '80mm', '58mm', 'pdf', 'cajon', 'dinero', 'balanza', 'peso', 'visor', 'pantalla cliente', 'recetas', 'modificadores', 'comandas', 'webusb'],
    devices:         ['equipos', 'dispositivos', 'pc', 'tablet', 'offline', 'principal', 'emergencia', 'navegador'],
    plan:            ['plan', 'suscripcion', 'precio', 'pagar', 'transferencia', 'upgrade', 'inicial', 'plus', 'pro', 'personalizado', 'facturacion'],
    wallets:         ['billeteras', 'mercado pago', 'mp', 'qr', 'point', 'transferencia', 'alias', 'cbu', 'cvu', 'modo', 'nave', 'uala', 'getnet', 'payway', 'pagos'],
    'pricing-rules': ['precios', 'listas', 'cuotas', 'sin interes', 'recargo', 'descuento', 'efectivo', 'debito', 'credito', 'fiado', 'cuenta corriente', 'medios de pago'],
    integrations:    ['integraciones', 'whatsapp', 'bot', 'qr whatsapp', 'afip', 'arca', 'certificado', 'cae', 'factura electronica', 'cuit', 'punto de venta'],
  };

  const normalizedQuery = settingsSearch
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  const filteredSections = normalizedQuery
    ? settingsSections.filter((sec) => {
        const hay = [
          sec.title,
          sec.desc,
          sec.badge,
          ...(SECTION_KEYWORDS[sec.id] ?? []),
        ]
          .join(' ')
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '');
        return normalizedQuery.split(/\s+/).every((word) => hay.includes(word));
      })
    : settingsSections;

  const activeSectionMeta = settingsSections.find((s) => s.id === activeSection) ?? null;

  return (
    <div className={`space-y-4 animate-fade-in w-full ${activeSection === null ? 'pb-4' : 'pb-12'}`}>

      {/* Header */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-lg font-bold text-ivory flex items-center gap-2">
            <Settings className="w-5 h-5 text-gold" />
            {activeSectionMeta ? activeSectionMeta.title : 'Configuración'}
          </h2>
          <p className="text-sm text-ivory/45 mt-0.5">
            {activeSectionMeta
              ? activeSectionMeta.desc
              : 'Elegí una sección para configurar tu comercio, módulos, plan e integraciones'}
          </p>
        </div>
        {activeSection ? (
          <button
            type="button"
            onClick={() => {
              setActiveSection(null);
              if (window.location.hash || window.location.search) {
                window.history.replaceState(null, '', '/settings');
              }
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-gold/20 text-ivory text-xs font-semibold transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-gold" />
            Volver a Configuración
          </button>
        ) : (
          <div className="flex items-center gap-2 flex-wrap">
            {user?.role === 'ADMIN' && (
              <button
                type="button"
                onClick={() => setShowSetupWizard(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-gold/12 hover:bg-gold/20 border border-gold/30 text-gold text-xs font-bold transition-colors"
              >
                Asistente inicial
              </button>
            )}
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-navy-light border border-gold/20">
            <span className="inline-flex items-center gap-1 px-2 text-[11px] font-semibold text-ivory/50">
              <Eye className="w-3.5 h-3.5 text-gold/80" />
              Vista:
            </span>
            {([
              { id: 'STANDARD' as UiMode, label: 'Normal' },
              { id: 'SIMPLIFIED' as UiMode, label: 'Simplificado' },
            ]).map((opt) => {
              const active = (uiMode === 'SIMPLIFIED' ? 'SIMPLIFIED' : 'STANDARD') === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={async () => {
                    if (active) return;
                    await setUiMode(opt.id);
                    toast.success(`Interfaz cambiada a Modo ${opt.label}`);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    active
                      ? 'bg-gold text-navy shadow-sm'
                      : 'text-ivory/65 hover:text-ivory hover:bg-white/5'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
            </div>
          </div>
        )}
      </div>

      {/* Buscador rápido por palabras clave en Configuración */}
      {activeSection === null && (
        <div className="space-y-3">
          <div className="relative max-w-xl">
            <Search className="w-4 h-4 text-ivory/40 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={settingsSearch}
              onChange={(e) => setSettingsSearch(e.target.value)}
              placeholder="Buscar configuración por palabra clave (ej: cuotas, afip, whatsapp, horarios, impresora, colores, backup...)"
              aria-label="Buscar en Configuración"
              className="w-full bg-navy-light border border-ivory/15 focus:border-gold/50 rounded-xl pl-10 pr-9 py-2.5 text-xs sm:text-sm text-ivory placeholder-ivory/35 outline-none transition-colors"
            />
            {settingsSearch && (
              <button
                type="button"
                onClick={() => setSettingsSearch('')}
                aria-label="Limpiar búsqueda"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-ivory/40 hover:text-ivory hover:bg-white/5"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {filteredSections.length === 0 ? (
            <div className="rounded-2xl bg-navy-light border border-ivory/10 p-8 text-center space-y-2">
              <p className="text-sm font-semibold text-ivory/80">
                No encontramos configuraciones para &ldquo;{settingsSearch}&rdquo;
              </p>
              <p className="text-xs text-ivory/45">
                Probá buscando: cuotas, recargo, mercado pago, afip, whatsapp, horarios, impresora, balanza, colores o respaldo.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
              {filteredSections.map((sec) => {
            const Icon = sec.icon;
            const grp = SETTINGS_GROUPS.find((g) => g.key === sec.group) ?? SETTINGS_GROUPS[0];
            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => setActiveSection(sec.id)}
                className={`group text-left rounded-2xl bg-navy-light hover:bg-white/[0.05] border p-4 flex flex-col justify-between gap-3 transition-all active:scale-[0.99] shadow-sm ${grp.borderHover}`}
              >
                <div className="flex items-start justify-between gap-2.5">
                  <div className={`w-10 h-10 rounded-xl border flex items-center justify-center flex-shrink-0 ${grp.iconBg}`}>
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="flex items-center gap-1 min-w-0">
                    <span className="px-2 py-0.5 rounded-full bg-white/5 border border-ivory/10 text-[10px] font-semibold text-ivory/70 truncate max-w-[120px]">
                      {sec.badge}
                    </span>
                    <ChevronRight className="w-4 h-4 text-ivory/30 group-hover:text-gold group-hover:translate-x-0.5 transition-all shrink-0" />
                  </div>
                </div>
                <div>
                  <h3 className="text-sm font-bold text-ivory group-hover:text-gold transition-colors leading-snug">
                    {sec.title}
                  </h3>
                  <p className="text-[11px] text-ivory/55 mt-1 leading-relaxed line-clamp-2">
                    {sec.desc}
                  </p>
                </div>
              </button>
            );
          })}
            </div>
          )}
        </div>
      )}

      {/* ── Comercio y Mi Cuenta unificados ────────────────────────────────── */}
      {activeSection === 'account' && (
      <div id="mi-cuenta" className="scroll-mt-6 bg-navy-light border border-gold/10 rounded-2xl overflow-hidden">
        <div className="px-4 sm:px-5 py-3 border-b border-gold/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="w-full sm:w-auto grid grid-cols-2 sm:flex items-center gap-1.5 bg-navy p-1 rounded-xl border border-ivory/10">
            <button
              type="button"
              onClick={() => setAccountTab('store')}
              className={`inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all min-w-0 ${
                accountTab === 'store'
                  ? 'bg-gold text-navy shadow-sm'
                  : 'text-ivory/60 hover:text-ivory'
              }`}
            >
              <Store className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Mi comercio</span>
            </button>
            <button
              type="button"
              onClick={() => setAccountTab('profile')}
              className={`inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all min-w-0 ${
                accountTab === 'profile'
                  ? 'bg-gold text-navy shadow-sm'
                  : 'text-ivory/60 hover:text-ivory'
              }`}
            >
              <User className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Mi cuenta</span>
            </button>
          </div>

          {accountTab === 'store' && user?.role === 'ADMIN' && !editingStore && (
            <button
              type="button"
              onClick={() => setEditingStore(true)}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 rounded-lg bg-gold/10 hover:bg-gold/20 border border-gold/25 text-gold text-xs font-semibold transition-colors"
            >
              <Pencil className="w-3 h-3" /> Editar comercio
            </button>
          )}
          {accountTab === 'profile' && !editingProfile && (
            <button
              type="button"
              onClick={() => setEditingProfile(true)}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 rounded-lg bg-gold/10 hover:bg-gold/20 border border-gold/25 text-gold text-xs font-semibold transition-colors"
            >
              <Pencil className="w-3 h-3" /> Editar perfil y seguridad
            </button>
          )}
        </div>

        {accountTab === 'store' ? (
          <div className="px-5 py-4 space-y-3">
          {/* Logo del comercio (centralizado: Tienda Online, Carta QR, Reservas y Portal de Proveedores) */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-navy/50 border border-ivory/15">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-14 h-14 rounded-xl bg-navy border border-ivory/15 flex items-center justify-center overflow-hidden shrink-0">
                {tenant?.logoUrl ? (
                  <img src={tenant.logoUrl} alt={tenant.name || 'Logo'} className="w-full h-full object-contain p-1.5" />
                ) : (
                  <Store className="w-6 h-6 text-gold/60" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-ivory">Logo del comercio</p>
                <p className="text-[11px] text-ivory/50 leading-snug">
                  Se muestra automáticamente en tu Tienda Online, Carta Digital QR, Reservas y Portal de Proveedores.
                </p>
              </div>
            </div>
            {user?.role === 'ADMIN' && (
              <div className="flex items-center gap-2 shrink-0">
                <input
                  ref={storeLogoInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleUploadStoreLogo}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={savingLogo}
                  onClick={() => storeLogoInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gold/15 hover:bg-gold/25 border border-gold/30 text-gold text-xs font-bold transition-colors disabled:opacity-50"
                >
                  {savingLogo ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                  {tenant?.logoUrl ? 'Cambiar logo' : 'Subir logo'}
                </button>
                {tenant?.logoUrl && (
                  <button
                    type="button"
                    disabled={savingLogo}
                    onClick={handleRemoveStoreLogo}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-red-500/10 hover:bg-red-500/15 border border-red-500/25 text-red-400 text-xs font-semibold transition-colors disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Quitar
                  </button>
                )}
              </div>
            )}
          </div>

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
                <p className="text-[11px] text-ivory/35 mt-1">
                  {tenant?.businessProfile === 'GASTRONOMY'
                    ? `Se usa para el acceso al sistema y tu Carta Digital QR (/carta/${storeForm.slug || 'tu-slug'})`
                    : tenant?.businessProfile === 'HYBRID'
                      ? `Se usa para el acceso al sistema, tu Carta Digital QR (/carta/${storeForm.slug || 'tu-slug'}) y tu Tienda Online (/tienda/${storeForm.slug || 'tu-slug'})`
                      : `Se usa para el acceso al sistema y tu Tienda Online (/tienda/${storeForm.slug || 'tu-slug'})`}
                </p>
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
              <div>
                <label className="block text-xs text-ivory/50 mb-1">Provincia / Jurisdicción fiscal (Rentas)</label>
                <CustomSelect
                  value={storeForm.province}
                  onChange={(val) => setStoreForm({ ...storeForm, province: val })}
                  options={[
                    { value: '', label: 'Sin definir' },
                    ...ARGENTINA_PROVINCES.map((p) => ({
                      value: p.code,
                      label: `${p.name} (${p.rentasLabel})`,
                    })),
                  ]}
                  buttonClassName="!py-2 !px-3 !text-sm !rounded-xl !border-gold/20"
                />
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
                      province: tenant.deliveryConfig?.province ?? '',
                      operatesWithTables: tenant.operatesWithTables !== false,
                      deliveryModes: tenant.deliveryModes && tenant.deliveryModes.length > 0 ? tenant.deliveryModes : ['TABLE', 'TAKEAWAY', 'DELIVERY'],
                    });
                  }}
                  className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory/70 hover:text-ivory text-xs font-medium transition-colors"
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
              <Row label="Provincia">
                {(() => {
                  const p = getProvinceInfo(tenant?.deliveryConfig?.province);
                  return p ? `${p.name} (${p.rentasLabel})` : '—';
                })()}
              </Row>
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
        ) : (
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

            {editingProfile ? (() => {
              const profileUnlocked = profileForm.currentPassword.trim().length > 0;
              return (
              <form onSubmit={handleSaveProfile} className="space-y-3.5">
                {/* Paso 1: Contraseña actual para desbloquear todos los campos */}
                <div className="p-3.5 rounded-xl bg-gold/10 border border-gold/25 space-y-1.5">
                  <label className="flex items-center gap-1.5 text-xs font-bold text-gold">
                    <KeyRound className="w-3.5 h-3.5 shrink-0" />
                    <span>1. Ingresá tu contraseña actual para desbloquear la edición *</span>
                  </label>
                  <input
                    type="password"
                    required
                    autoFocus
                    autoComplete="current-password"
                    value={profileForm.currentPassword}
                    onChange={(e) => setProfileForm({ ...profileForm, currentPassword: e.target.value })}
                    placeholder="Escribí tu contraseña actual para habilitar los campos..."
                    className="w-full bg-navy border border-gold/30 rounded-xl px-3 py-2 text-sm text-ivory outline-none focus:border-gold"
                  />
                  {!profileUnlocked && (
                    <p className="text-[11px] text-ivory/60">
                      Los campos de abajo permanecen bloqueados hasta que ingreses tu contraseña actual.
                    </p>
                  )}
                </div>

                <div className={`grid grid-cols-1 sm:grid-cols-2 gap-3 transition-opacity ${!profileUnlocked ? 'opacity-50' : ''}`}>
                  <div>
                    <label className="block text-xs text-ivory/55 mb-1">Nombre *</label>
                    <input
                      required
                      disabled={!profileUnlocked}
                      value={profileForm.name}
                      onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })}
                      className="w-full bg-white/5 border border-gold/20 focus:border-gold/50 rounded-xl px-3 py-2 text-sm text-ivory outline-none disabled:cursor-not-allowed"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-ivory/55 mb-1">Email *</label>
                    <input
                      type="email"
                      required
                      disabled={!profileUnlocked}
                      autoComplete="email"
                      value={profileForm.email}
                      onChange={(e) => setProfileForm({ ...profileForm, email: e.target.value })}
                      className="w-full bg-white/5 border border-gold/20 focus:border-gold/50 rounded-xl px-3 py-2 text-sm text-ivory outline-none disabled:cursor-not-allowed"
                    />
                  </div>
                </div>

                <div className={`grid grid-cols-1 sm:grid-cols-2 gap-3 transition-opacity ${!profileUnlocked ? 'opacity-50' : ''}`}>
                  <div>
                    <label className="block text-xs text-ivory/55 mb-1">Nueva contraseña (opcional)</label>
                    <input
                      type="password"
                      autoComplete="new-password"
                      disabled={!profileUnlocked}
                      value={profileForm.newPassword}
                      onChange={(e) => setProfileForm({ ...profileForm, newPassword: e.target.value })}
                      placeholder="Dejar vacío para no cambiar"
                      className="w-full bg-white/5 border border-gold/20 focus:border-gold/50 rounded-xl px-3 py-2 text-sm text-ivory outline-none disabled:cursor-not-allowed"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-ivory/55 mb-1">PIN operativo de 4 dígitos (opcional)</label>
                    <input
                      type="password"
                      inputMode="numeric"
                      autoComplete="off"
                      maxLength={4}
                      disabled={!profileUnlocked}
                      value={profileForm.pin}
                      onChange={(e) => setProfileForm({ ...profileForm, pin: e.target.value.replace(/\D/g, '').slice(0, 4) })}
                      placeholder="••••"
                      className="w-full bg-white/5 border border-gold/20 focus:border-gold/50 rounded-xl px-3 py-2 text-sm text-ivory tracking-[0.4em] text-center outline-none disabled:cursor-not-allowed"
                    />
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setEditingProfile(false)}
                    className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory/70 hover:text-ivory text-xs font-medium transition-colors"
                  >
                    <X className="w-3.5 h-3.5" /> Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={profileSaving || !profileUnlocked}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-bold disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    {profileSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                    Confirmar y guardar
                  </button>
                </div>
              </form>
              );
            })() : (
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
        )}
        {user?.role === 'ADMIN' && accountTab === 'store' && (
          <div className="space-y-4">
            {/* Horarios de atención en 1 sola caja con switch ON/OFF */}
            {Boolean(subscription?.hasCashRegister || subscription?.hasMenu) && (
              <div className="bg-navy-light border border-gold/15 rounded-2xl overflow-hidden">
                <div className="px-5 py-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Clock className="w-4 h-4 text-gold shrink-0" />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-ivory">Horarios de atención y caja automática</p>
                      <p className="text-[11px] text-ivory/45">
                        Activá si querés mostrar horarios públicos o programar apertura y cierre automático de caja.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={showAccountHours}
                    onClick={async () => {
                      const next = !showAccountHours;
                      setShowAccountHours(next);
                      if (!next) {
                        try {
                          await api.patch('/auth/tenant', {
                            menuHoursEnabled: false,
                            autoCashOpenEnabled: false,
                            autoCashCloseEnabled: false,
                            autoCashEnabled: false,
                          });
                          await refreshSession();
                          toast.info('Horarios de atención desactivados');
                        } catch { /* ignore */ }
                      }
                    }}
                    className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors flex-shrink-0 ${
                      showAccountHours ? 'bg-gold' : 'bg-white/15 hover:bg-white/25'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-navy shadow transition-transform ${
                        showAccountHours ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
                {showAccountHours && (
                  <div className="border-t border-gold/10 [&>div]:border-0 [&>div]:rounded-none [&>div]:bg-transparent [&>div]:shadow-none">
                    <BusinessHoursCard />
                  </div>
                )}
              </div>
            )}

            <TenantBackupCard />
          </div>
        )}
      </div>
      )}

      {/* ── Perfil Operativo del Comercio (adapta el POS al rubro) ─────────── */}
      {activeSection === 'business' && user?.role === 'ADMIN' && (() => {
        const PROFILE_TAG: Record<string, string> = {
          GASTRONOMY: 'Gastronomía',
          RETAIL: 'Comercio',
          SERVICES: 'Servicios',
          HYBRID: 'Híbrido',
        };
        const CORE_PROFILES: Array<{
          key: 'GASTRONOMY' | 'RETAIL';
          title: string;
          tag: string;
          desc: string;
        }> = [
          {
            key: 'GASTRONOMY',
            title: 'Restaurante / Gastronómico',
            tag: 'Gastronomía',
            desc: 'Carta Digital QR, Mesas, Monitor Cocina (KDS) y POS conectado solo a Carta. Inventario exclusivo para insumos y recetas.',
          },
          {
            key: 'RETAIL',
            title: 'Comercio y Servicios',
            tag: 'Comercio / Servicios',
            desc: 'Tienda, ferretería, indumentaria, peluquería, estética, taller o consultorio. Inventario unificado (productos y servicios), Tienda Online, Turnos y CRM.',
          },
        ];
        const activeProfile = tenant?.businessProfile ?? 'RETAIL';
        const isGastroProfile = activeProfile === 'GASTRONOMY';
        const currentSourceLabel = isGastroProfile ? 'POS: Menú QR' : 'POS: Inventario';
        const showDeliveryModes =
          activeProfile === 'GASTRONOMY' ||
          activeProfile === 'RETAIL' ||
          activeProfile === 'HYBRID';
        const gastroInventoryEnabled = !disabledSet.has('mod:inventory');

        return (
        <div id="perfil-negocio" className="scroll-mt-6 bg-navy-light border border-gold/15 rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-gold/10 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <UtensilsCrossed className="w-3.5 h-3.5 text-gold" />
              <div>
                <h3 className="text-sm font-semibold text-ivory">Rubro y Perfil Operativo</h3>
                <p className="text-[11px] text-ivory/45">
                  Elegí el tipo de negocio para adaptar automáticamente módulos, POS, etiquetas y modalidades sin borrar datos existentes.
                </p>
              </div>
            </div>
            <span className="text-[11px] font-medium px-2.5 py-1 rounded-full bg-white/5 border border-ivory/10 text-ivory/65">
              {currentSourceLabel}
            </span>
          </div>

          <div className="p-5 space-y-4">
            {/* Selector de 2 perfiles unificados: Gastronomía vs Comercio y Servicios */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {CORE_PROFILES.map((prof) => {
                const active = prof.key === 'GASTRONOMY' ? isGastroProfile : !isGastroProfile;
                return (
                  <button
                    key={prof.key}
                    type="button"
                    disabled={savingProfileCfg}
                    onClick={async () => {
                      setSavingProfileCfg(true);
                      try {
                        await api.patch('/auth/tenant', {
                          businessProfile: prof.key,
                          businessPreset: null,
                          applyProfileDefaults: true,
                        });
                        await refreshSession();
                        toast.success(`Perfil "${prof.title}" aplicado. Módulos y POS adaptados.`);
                      } catch (err: any) {
                        toast.error(err?.response?.data?.error ?? 'Error al aplicar perfil');
                      } finally {
                        setSavingProfileCfg(false);
                      }
                    }}
                    className={`text-left rounded-xl p-4 border transition-all disabled:opacity-50 ${
                      active
                        ? 'bg-gold/15 border-gold text-ivory'
                        : 'bg-white/5 border-ivory/10 text-ivory/75 hover:border-gold/35'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span className="text-sm font-bold text-ivory leading-snug">{prof.title}</span>
                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        <span className="text-[9px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-navy/70 text-ivory/55 border border-ivory/10">
                          {prof.tag}
                        </span>
                        {active && <Check className="w-3.5 h-3.5 text-gold" />}
                      </div>
                    </div>
                    <p className="text-[11px] text-ivory/55 leading-relaxed">{prof.desc}</p>
                  </button>
                );
              })}
            </div>

            {/* Modalidades de entrega integradas en Rubro y Perfil Operativo */}
            {showDeliveryModes && (
              <div className="rounded-xl border border-ivory/10 bg-navy/40 p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <p className="text-xs font-semibold text-ivory">Modalidades de entrega y atención</p>
                    <p className="text-[11px] text-ivory/45">
                      {isGastroProfile
                        ? 'Elegí qué modalidades ven tus clientes al hacer pedidos desde la Carta Digital QR.'
                        : 'Elegí qué modalidades ven tus clientes al hacer pedidos desde tu Tienda Online.'}
                    </p>
                  </div>
                </div>
                <div className={`grid gap-2 ${!isGastroProfile ? 'grid-cols-2' : 'grid-cols-3'}`}>
                  {[
                    ...(!isGastroProfile ? [] : [{ id: 'TABLE', label: 'En mesa' }]),
                    { id: 'TAKEAWAY', label: 'Retiro en local' },
                    { id: 'DELIVERY', label: 'Envío a domicilio' },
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
            )}

            {activeProfile === 'GASTRONOMY' && <DeliveryConfigCard />}

            {/* Catálogo del POS / Insumos e Inventario + Turnos en el POS directo en Rubro y Perfil Operativo */}
            <div className="space-y-3">
              {/* 1. Catálogo del POS e Insumos adaptado al rubro */}
              {activeProfile === 'GASTRONOMY' ? (
                <div className="rounded-xl bg-navy/40 border border-ivory/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-xs font-semibold text-ivory">Insumos e Inventario (aparte del POS)</p>
                      <span className="px-2 py-0.5 rounded-md bg-gold/15 border border-gold/30 text-gold text-[10px] font-bold">
                        POS: Solo Menú QR
                      </span>
                    </div>
                    <p className="text-[11px] text-ivory/45 mt-0.5">
                      En Gastronomía, el POS muestra únicamente los platos y bebidas del Menú QR. Activá este switch si querés llevar control interno de insumos e inventario en su propio módulo.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={gastroInventoryEnabled}
                    disabled={savingProfileCfg}
                    onClick={async () => {
                      setSavingProfileCfg(true);
                      try {
                        const currentDisabled = tenant?.disabledModules ?? [];
                        const nextDisabled = gastroInventoryEnabled
                          ? [...new Set([...currentDisabled, 'mod:inventory'])]
                          : currentDisabled.filter((m) => m !== 'mod:inventory');
                        await api.patch('/auth/tenant', {
                          posCatalogSource: 'MENU',
                          disabledModules: nextDisabled,
                        });
                        await refreshSession();
                        toast.success(
                          gastroInventoryEnabled
                            ? 'Insumos e Inventario ocultado (POS sigue en Menú QR)'
                            : 'Módulo de Insumos e Inventario habilitado (no aparece en el POS)',
                        );
                      } catch {
                        toast.error('Error al actualizar Insumos e Inventario');
                      } finally {
                        setSavingProfileCfg(false);
                      }
                    }}
                    className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors flex-shrink-0 ${
                      gastroInventoryEnabled ? 'bg-gold' : 'bg-white/15 hover:bg-white/25'
                    } disabled:opacity-50`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-navy shadow transition-transform ${
                        gastroInventoryEnabled ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              ) : activeProfile === 'RETAIL' || activeProfile === 'SERVICES' ? (
                <div className="rounded-xl bg-navy/40 border border-ivory/10 p-4 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-ivory">
                      {activeProfile === 'SERVICES' ? 'Catálogo del POS: Servicios' : 'Catálogo del POS: Inventario'}
                    </p>
                    <p className="text-[11px] text-ivory/45 mt-0.5">
                      {activeProfile === 'SERVICES'
                        ? 'El POS cobra directamente desde tu catálogo de servicios sin mezclar carta gastronómica.'
                        : 'El POS cobra directamente desde tu inventario con control de stock y SKU.'}
                    </p>
                  </div>
                  <span className="px-2.5 py-1 rounded-lg bg-gold/15 border border-gold/30 text-gold text-[11px] font-bold flex-shrink-0">
                    {activeProfile === 'SERVICES' ? 'Servicios' : 'Inventario'}
                  </span>
                </div>
              ) : (
                <div className="rounded-xl bg-navy/40 border border-ivory/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-ivory">Catálogo del POS</p>
                    <p className="text-[11px] text-ivory/45">
                      En modo Híbrido podés elegir si el POS cobra desde Inventario, Carta Digital QR o ambos.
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
              )}

            </div>
          </div>
        </div>
        );
      })()}

      {/* ── Tu Plan Activo y Upgrade por Transferencia ──────────────────────── */}
      {activeSection === 'plan' && (
      <div className="space-y-4">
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
              Cambiá a otro plan o armá tu plan personalizado por transferencia bancaria con activación inmediata.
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

        <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {buildPlanTiers(livePricing).filter((t) => t.key !== 'CUSTOM').map((tier) => {
            const isCurrent = tier.key === currentTier.key;
            const canUpgrade = PLAN_TIER_RANK[tier.key] > currentTierRank || currentTier.key === 'CUSTOM';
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
                    onClick={() => {
                      setUpgradeCustomModules(undefined);
                      setUpgradeModalPlan(tier);
                    }}
                    className="w-full py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-bold transition-colors"
                  >
                    Cambiar a {tier.name}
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

      {user?.role === 'ADMIN' && (
        <CustomPlanBuilder
          pricing={livePricing}
          initialModules={subscription?.customModules ?? []}
          billingCycle={upgradeBillingCycle}
          ctaLabel="Cambiar a Plan Personalizado"
          onSelectCustomPlan={(modules, monthlyPrice) => {
            setUpgradeCustomModules(modules);
            setUpgradeModalPlan({
              key: 'CUSTOM',
              name: 'Personalizado',
              tagline: `${modules.length} módulo(s) elegidos`,
              description: 'Plan armado a medida',
              monthlyPrice,
              annualPrice: Math.round(monthlyPrice * 0.8),
              maxUsersLabel: modules.includes('hasHR') ? 'Hasta 6 vendedores' : '1 usuario',
              badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
              features: [],
            });
          }}
        />
      )}
      </div>
      )}

      {upgradeModalPlan && (
        <BankTransferModal
          mode="upgrade"
          plan={upgradeModalPlan}
          customModules={upgradeCustomModules}
          billingCycle={upgradeBillingCycle}
          onClose={() => {
            setUpgradeModalPlan(null);
            setUpgradeCustomModules(undefined);
          }}
          onSuccess={() => {
            refreshSession();
          }}
        />
      )}

      {/* ── Active modules agrupados por categoría (#17) ────────────────────── */}
      {activeSection === 'modules' && (
      <div className="bg-navy-light border border-gold/10 rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-gold/10">
          <div className="flex items-center gap-2">
            <Package className="w-3.5 h-3.5 text-gold/60" />
            <h3 className="text-sm font-semibold text-ivory">Módulos de tu plan</h3>
          </div>
          <p className="text-xs text-ivory/40 mt-0.5">
            Activá o desactivá módulos por grupo y elegí cuáles pueden ver tus empleados (se actualiza al instante)
          </p>
        </div>
        <div className="px-5 py-4 space-y-3">
          {user?.role === 'ADMIN' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {/* Modo sin mostrador (ocultar POS) */}
              {subscription?.hasPOS && (
                <div className="rounded-xl border border-gold/20 bg-navy/50 p-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-ivory">Modo sin mostrador (ocultar POS)</p>
                    <p className="text-[11px] text-ivory/50 mt-0.5 leading-snug">
                      Oculta &ldquo;Punto de Venta&rdquo; del menú y el botón &ldquo;Abrir POS&rdquo; para operar 100% desde Clientes, Pedidos y Rutas.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={togglingMod === 'hasPOS'}
                    onClick={() => handleToggleModule('hasPOS')}
                    aria-label="Alternar modo sin mostrador"
                    className={`relative w-11 h-6 rounded-full transition-colors flex-shrink-0 ${
                      disabledSet.has('hasPOS') ? 'bg-gold' : 'bg-white/15'
                    } disabled:opacity-50`}
                  >
                    <span
                      className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-navy shadow transition-transform ${
                        disabledSet.has('hasPOS') ? 'translate-x-5' : ''
                      }`}
                    />
                  </button>
                </div>
              )}

              {/* Control de personal y RRHH (Fichajes, Sueldos y Recibos) — opcional */}
              {subscription?.hasHR && (
                <div className="rounded-xl border border-gold/20 bg-navy/50 p-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-ivory">Control de personal y RRHH (Fichajes y Sueldos)</p>
                    <p className="text-[11px] text-ivory/50 mt-0.5 leading-snug">
                      Si lo desactivás, podés seguir creando empleados con PIN y permisos operativos sin ver fichajes, sueldos, aportes ni el botón Fichar.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={togglingMod === 'mod:hr_management'}
                    onClick={async () => {
                      setTogglingMod('mod:hr_management');
                      try {
                        const current = tenant?.disabledModules ?? [];
                        const isCurrentlyOff = current.includes('mod:hr_management');
                        const next = isCurrentlyOff
                          ? current.filter((m) => m !== 'mod:hr_management')
                          : [...new Set([...current, 'mod:hr_management'])];
                        await api.patch('/auth/tenant', { disabledModules: next });
                        await refreshSession();
                        toast.success(
                          isCurrentlyOff
                            ? 'Control de personal y RRHH activado (fichajes y sueldos visibles)'
                            : 'Control de personal y RRHH ocultado (solo gestión simple de empleados y permisos)',
                        );
                      } catch {
                        toast.error('No se pudo actualizar la configuración de personal');
                      } finally {
                        setTogglingMod(null);
                      }
                    }}
                    aria-label="Alternar control de personal y RRHH"
                    className={`relative w-11 h-6 rounded-full transition-colors flex-shrink-0 ${
                      !disabledSet.has('mod:hr_management') ? 'bg-gold' : 'bg-white/15'
                    } disabled:opacity-50`}
                  >
                    <span
                      className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-navy shadow transition-transform ${
                        !disabledSet.has('mod:hr_management') ? 'translate-x-5' : ''
                      }`}
                    />
                  </button>
                </div>
              )}

              {/* Perfiles rápidos de permisos para empleados */}
              <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/[0.04] p-3.5 space-y-2">
                <div>
                  <p className="text-xs font-bold text-emerald-300">Perfiles rápidos de acceso para empleados</p>
                  <p className="text-[11px] text-ivory/50">Aplicá un conjunto de módulos con 1 clic y ajustalo abajo.</p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {EMPLOYEE_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      disabled={togglingMod !== null}
                      onClick={() => handleApplyEmployeePreset(preset)}
                      title={preset.desc}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-navy border border-emerald-500/30 hover:border-emerald-400 hover:bg-emerald-500/15 text-[11px] font-semibold text-emerald-200 transition-colors disabled:opacity-50"
                    >
                      {togglingMod === `preset:${preset.id}` && <Loader2 className="w-3 h-3 animate-spin" />}
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {moduleGroups.map((group) => {
            const includedKeys = group.items.filter((m) => m.active).map((m) => m.key);
            const enabledCount = includedKeys.filter((k) => !disabledSet.has(k)).length;
            const anyEnabled = enabledCount > 0;
            const isGroupBusy = togglingMod === `group:${group.title}`;
            const isOpen = Boolean(openModuleGroups[group.title]);
            return (
            <div key={group.title} className="rounded-xl border border-gold/15 bg-navy/40 overflow-hidden">
              <div
                role="button"
                tabIndex={0}
                onClick={() => setOpenModuleGroups((prev) => ({ ...prev, [group.title]: !prev[group.title] }))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setOpenModuleGroups((prev) => ({ ...prev, [group.title]: !prev[group.title] }));
                  }
                }}
                className="w-full px-4 py-3 flex items-center justify-between gap-2 hover:bg-white/[0.03] transition-colors cursor-pointer select-none"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {isOpen ? (
                    <ChevronUp className="w-4 h-4 text-gold flex-shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-ivory/50 flex-shrink-0" />
                  )}
                  <p className="text-xs font-bold uppercase tracking-wider text-gold/90 truncate">
                    {group.title}
                  </p>
                  <span className="px-2 py-0.5 rounded-full bg-white/5 border border-ivory/10 text-[10px] font-semibold text-ivory/60 tabular-nums flex-shrink-0">
                    {enabledCount}/{includedKeys.length} activos
                  </span>
                </div>
                {user?.role === 'ADMIN' && includedKeys.length > 0 && (
                  <button
                    type="button"
                    disabled={isGroupBusy}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleToggleModuleGroup(group.title, includedKeys, anyEnabled);
                    }}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors disabled:opacity-50 flex-shrink-0 ${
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
              {isOpen && (
              <div className="px-3.5 pb-3.5 pt-2 border-t border-gold/10 grid grid-cols-1 gap-2">
                {group.items.map(({ key, label, desc, icon: Icon, active }) => {
                  const isEnabledByUser = active && !disabledSet.has(key);
                  const empEligible = EMPLOYEE_ELIGIBLE_MODULES.has(key);
                  const empAllowed = employeeAllowedSet.has(key);
                  const isEmpBusy = togglingMod === `emp:${key}`;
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
                          <div className="flex items-center gap-2 flex-shrink-0">
                            {isEnabledByUser && empEligible && (
                              <button
                                type="button"
                                disabled={isEmpBusy || isGroupBusy}
                                onClick={() => handleToggleEmployeeModule(key, label)}
                                title={
                                  empAllowed
                                    ? 'Los empleados pueden ver este módulo (clic para ocultar a empleados)'
                                    : 'Solo visible para administradores (clic para habilitar a empleados)'
                                }
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-bold border transition-colors disabled:opacity-50 ${
                                  empAllowed
                                    ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/25'
                                    : 'bg-white/5 border-ivory/15 text-ivory/45 hover:text-ivory/80 hover:border-ivory/30'
                                }`}
                              >
                                <UserRound className="w-3 h-3" />
                                <span className="hidden sm:inline">Empleados:</span>
                                <span>{empAllowed ? 'Sí' : 'No'}</span>
                              </button>
                            )}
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
                          </div>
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
              )}
            </div>
            );
          })}
        </div>
      </div>
      )}

      {/* ── Horarios y Caja Automática ────────────────────────────────────── */}
      {activeSection === 'hours' && user?.role === 'ADMIN' && <BusinessHoursCard />}

      {/* Colores personalizados del panel retirados: se usan paletas curadas fijas por tema (Claro/Oscuro) */}

      {/* ── Dispositivos vinculados ────────────────────────────────────────── */}
      {activeSection === 'devices' && <LinkedDevicesCard />}

      {/* ── Operación y Cobros (pestañas horizontales con flechitas < > en mobile) ── */}
      {activeSection === 'pos_features' && user?.role === 'ADMIN' && (
        <div className="space-y-4">
          <div className="relative flex items-center gap-1.5 border-b border-ivory/10 pb-2">
            <button
              type="button"
              aria-label="Pestañas anteriores"
              onClick={() => {
                const el = document.getElementById('ops-subtabs-scroll');
                if (el) el.scrollBy({ left: -180, behavior: 'smooth' });
              }}
              className="sm:hidden shrink-0 w-7 h-7 rounded-lg bg-navy-light border border-ivory/15 text-ivory/75 hover:text-gold flex items-center justify-center"
            >
              <ChevronRight className="w-4 h-4 rotate-180" />
            </button>
            <div
              id="ops-subtabs-scroll"
              className="flex-1 flex items-center gap-1.5 overflow-x-auto no-scrollbar scroll-smooth"
            >
              {([
                { id: 'operativa' as const, title: 'Operativa', icon: Settings },
                { id: 'deposito' as const, title: 'Depósito y Morosidad', icon: MapPin },
                { id: 'pagos' as const, title: 'Medios de Pago y Billeteras', icon: CreditCard },
                { id: 'precios' as const, title: 'Precios y Cuotas', icon: Percent },
              ]).map((t) => {
                const Icon = t.icon;
                const active = opsSubTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setOpsSubTab((prev) => (prev === t.id ? null : t.id))}
                    className={`shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-bold whitespace-nowrap transition-all ${
                      active
                        ? 'bg-gold text-navy border-gold shadow-sm'
                        : 'bg-navy-light border-ivory/15 hover:border-gold/40 text-ivory/75 hover:text-ivory'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    {t.title}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              aria-label="Más pestañas"
              onClick={() => {
                const el = document.getElementById('ops-subtabs-scroll');
                if (el) el.scrollBy({ left: 180, behavior: 'smooth' });
              }}
              className="sm:hidden shrink-0 w-7 h-7 rounded-lg bg-navy-light border border-ivory/15 text-ivory/75 hover:text-gold flex items-center justify-center"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {opsSubTab === null && (
            <div className="rounded-2xl border border-dashed border-ivory/15 bg-navy/30 p-8 text-center text-xs text-ivory/50">
              Elegí una de las pestañas de arriba para configurar esa área específica sin mezclar opciones.
            </div>
          )}

          {opsSubTab === 'operativa' && (
            <HardwareOperationsCard
              mode="pos"
              onOpenWizard={() => {
                setWizardInitialStep('hardware');
                setShowSetupWizard(true);
              }}
            />
          )}

          {opsSubTab === 'deposito' && (
            <div className="space-y-5">
              {/* Ubicaciones dentro del local / depósito (opt-in) */}
              <div className="bg-navy-light border border-gold/15 rounded-2xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-gold/10 flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-gold" />
                  <div>
                    <h3 className="text-sm font-semibold text-ivory">Ubicaciones dentro del local / depósito</h3>
                    <p className="text-[11px] text-ivory/45">
                      Opcional. Si cargás sectores (ej. Secos, Cámara, Camión), vas a poder asignar cada producto y agrupar las Hojas de Depósito por sector.
                    </p>
                  </div>
                </div>
                <div className="p-5 space-y-3">
                  <div className="flex flex-wrap gap-1.5">
                    {(tenant?.storageLocations ?? []).length === 0 ? (
                      <span className="text-xs text-ivory/40">Sin ubicaciones cargadas (el campo permanece oculto en Inventario).</span>
                    ) : (
                      (tenant?.storageLocations ?? []).map((loc) => (
                        <span
                          key={loc}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-gold/15 border border-gold/30 text-xs font-semibold text-gold"
                        >
                          {loc}
                          <button
                            type="button"
                            disabled={savingStorageLocs}
                            onClick={() =>
                              handleSaveStorageLocations((tenant?.storageLocations ?? []).filter((x) => x !== loc))
                            }
                            className="hover:text-red-300"
                            aria-label={`Quitar ${loc}`}
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      value={newStorageLoc}
                      onChange={(e) => setNewStorageLoc(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && newStorageLoc.trim()) {
                          e.preventDefault();
                          const clean = newStorageLoc.trim();
                          const next = Array.from(new Set([...(tenant?.storageLocations ?? []), clean]));
                          setNewStorageLoc('');
                          handleSaveStorageLocations(next);
                        }
                      }}
                      placeholder="Ej: Productos secos, Cámara, Camión..."
                      maxLength={40}
                      className="flex-1 min-w-[200px] bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-2 text-xs text-ivory placeholder:text-ivory/35 outline-none"
                    />
                    <button
                      type="button"
                      disabled={savingStorageLocs || !newStorageLoc.trim()}
                      onClick={() => {
                        const clean = newStorageLoc.trim();
                        if (!clean) return;
                        const next = Array.from(new Set([...(tenant?.storageLocations ?? []), clean]));
                        setNewStorageLoc('');
                        handleSaveStorageLocations(next);
                      }}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-bold disabled:opacity-50"
                    >
                      <Plus className="w-3.5 h-3.5" /> Agregar
                    </button>
                    {(tenant?.storageLocations ?? []).length === 0 && (
                      <button
                        type="button"
                        disabled={savingStorageLocs}
                        onClick={() => handleSaveStorageLocations(['Productos secos', 'Cámara', 'Camión'])}
                        className="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/80"
                      >
                        Usar preset: Secos · Cámara · Camión
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Alertas automáticas de morosidad (Cuenta Corriente, opt-in) */}
              {subscription?.hasCreditAccount && (
                <div className="bg-navy-light border border-gold/15 rounded-2xl overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-gold/10 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-400" />
                    <div>
                      <h3 className="text-sm font-semibold text-ivory">Alertas automáticas de morosidad (Cuenta Corriente)</h3>
                      <p className="text-[11px] text-ivory/45">
                        Opcional. Muestra alertas en Clientes y Rutas cuando un cliente lleva muchos días sin pagar o supera el tope de deuda.
                      </p>
                    </div>
                  </div>
                  <div className="p-5 flex flex-wrap items-end gap-3">
                    <div className="w-44">
                      <label className="block text-[11px] font-semibold text-ivory/65 mb-1">Días de atraso para alertar</label>
                      <input
                        type="number"
                        min="1"
                        max="365"
                        value={creditAlertDaysInput}
                        onChange={(e) => setCreditAlertDaysInput(e.target.value)}
                        placeholder="Ej: 15 días"
                        className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-2 text-xs text-ivory outline-none"
                      />
                    </div>
                    <div className="w-52">
                      <label className="block text-[11px] font-semibold text-ivory/65 mb-1">Monto máximo de deuda ($)</label>
                      <input
                        type="number"
                        min="0"
                        value={creditAlertMaxInput}
                        onChange={(e) => setCreditAlertMaxInput(e.target.value)}
                        placeholder="Ej: 150000"
                        className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-2 text-xs text-ivory outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={savingCreditAlerts}
                      onClick={async () => {
                        setSavingCreditAlerts(true);
                        try {
                          await api.patch('/auth/tenant', {
                            creditAlertDays: creditAlertDaysInput.trim() ? Number(creditAlertDaysInput) : null,
                            creditAlertMaxAmount: creditAlertMaxInput.trim() ? Number(creditAlertMaxInput) : null,
                          });
                          await refreshSession();
                          toast.success('Reglas de morosidad actualizadas');
                        } catch {
                          toast.error('No se pudo guardar las reglas de morosidad');
                        } finally {
                          setSavingCreditAlerts(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-bold disabled:opacity-50"
                    >
                      <Save className="w-3.5 h-3.5" /> Guardar reglas
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {opsSubTab === 'pagos' && (
            <div className="space-y-5">
              {/* Medios de pago habilitados */}
              <div className="bg-navy-light border border-gold/15 rounded-2xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-gold/10 flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-gold" />
                  <div>
                    <h3 className="text-sm font-semibold text-ivory">Medios de pago habilitados</h3>
                    <p className="text-[11px] text-ivory/45">
                      Elegí qué medios de pago se muestran en el POS, pedidos y cobranzas. Todos vienen activos por defecto.
                    </p>
                  </div>
                </div>
                <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {([
                    { key: 'CASH' as const, label: 'Efectivo', desc: 'Pagos en billetes y cálculo de vuelto' },
                    { key: 'CARD' as const, label: 'Tarjeta (Débito / Crédito)', desc: 'Posnet, cuotas y planes con recargo' },
                    { key: 'TRANSFER' as const, label: 'Transferencia / Billeteras QR', desc: 'CBU, Alias, Mercado Pago y billeteras' },
                    ...(subscription?.hasCreditAccount
                      ? [{ key: 'CREDIT_ACCOUNT' as const, label: 'Cuenta Corriente (Fiado)', desc: 'Dejar saldo pendiente al cliente' }]
                      : []),
                  ]).map((pm) => {
                    const enabled = !(tenant?.disabledPaymentMethods ?? []).includes(pm.key);
                    return (
                      <div
                        key={pm.key}
                        className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border transition-colors ${
                          enabled ? 'bg-gold/5 border-gold/25' : 'bg-navy/40 border-ivory/10 opacity-70'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-ivory">{pm.label}</p>
                          <p className="text-[11px] text-ivory/45">{pm.desc}</p>
                        </div>
                        <button
                          type="button"
                          disabled={savingPaymentMethods}
                          onClick={() => handleTogglePaymentMethod(pm.key, pm.label)}
                          className={`relative w-11 h-6 rounded-full transition-colors flex-shrink-0 ${
                            enabled ? 'bg-gold' : 'bg-white/15'
                          } disabled:opacity-50`}
                        >
                          <span
                            className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-navy shadow transition-transform ${
                              enabled ? 'translate-x-5' : ''
                            }`}
                          />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              {subscription?.plan !== 'MENU_ONLY' && <WalletsCard />}
            </div>
          )}

          {opsSubTab === 'precios' && subscription?.plan !== 'MENU_ONLY' && (
            <PricingRulesCard />
          )}
        </div>
      )}

      {/* ── Hardware e Impresión (Impresoras + Tickets + Periféricos físicos) ─ */}
      {activeSection === 'hardware' && (
        <div className="space-y-6">
          <PrintingSettingsCard />
          {user?.role === 'ADMIN' && (
            <HardwareOperationsCard
              mode="hardware"
              onOpenWizard={() => {
                setWizardInitialStep('hardware');
                setShowSetupWizard(true);
              }}
            />
          )}
        </div>
      )}

      {activeSection === 'wallets' && user?.role === 'ADMIN' && subscription?.plan !== 'MENU_ONLY' && (
        <WalletsCard />
      )}

      {activeSection === 'pricing-rules' && user?.role === 'ADMIN' && subscription?.plan !== 'MENU_ONLY' && (
        <PricingRulesCard />
      )}

      {/* ── WhatsApp Config & Bot de Pedidos (admin only) ───────────────── */}
      {activeSection === 'integrations' && user?.role === 'ADMIN' && (subscription?.hasWhatsapp || subscription?.hasMenu) && (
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
                : whatsappStatus.wsStatus === 'connecting'
                  ? <span className="ml-2 px-1.5 py-0.5 bg-sky-500/10 text-sky-400 border border-sky-500/20 rounded text-[10px] font-semibold">Reconectando…</span>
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
                      Envía automáticamente un WhatsApp a los números destinatarios de abajo cada vez que entra un pedido nuevo (requiere tener tu WhatsApp vinculado arriba).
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

      {/* ── Correo automatizado (Zippin / Envíopack) ────────────────── */}
      {activeSection === 'integrations' && user?.role === 'ADMIN' && (
        <div className="bg-navy-light border border-gold/10 rounded-2xl px-5 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Truck className="w-4 h-4 text-gold shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm font-semibold text-ivory">Correo automatizado (Zippin / Envíopack)</h3>
                <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                  !disabledSet.has('mod:shipping_carriers')
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                    : 'bg-white/5 text-ivory/45 border-ivory/15'
                }`}>
                  {!disabledSet.has('mod:shipping_carriers') ? 'Activado' : 'Desactivado'}
                </span>
              </div>
              <p className="text-[11px] text-ivory/45 mt-0.5">
                Si está desactivado, se oculta por completo el bloque de Zippin y Envíopack en Tienda Online / Ecommerce.
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={!disabledSet.has('mod:shipping_carriers')}
            disabled={togglingMod === 'mod:shipping_carriers'}
            onClick={async () => {
              setTogglingMod('mod:shipping_carriers');
              try {
                const current = tenant?.disabledModules ?? [];
                const isCurrentlyOff = current.includes('mod:shipping_carriers');
                const next = isCurrentlyOff
                  ? current.filter((m) => m !== 'mod:shipping_carriers')
                  : [...new Set([...current, 'mod:shipping_carriers'])];
                await api.patch('/auth/tenant', { disabledModules: next });
                await refreshSession();
                toast.success(
                  isCurrentlyOff
                    ? 'Correo automatizado (Zippin / Envíopack) activado en Tienda Online'
                    : 'Correo automatizado ocultado de Tienda Online',
                );
              } catch {
                toast.error('No se pudo actualizar la configuración');
              } finally {
                setTogglingMod(null);
              }
            }}
            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors flex-shrink-0 ${
              !disabledSet.has('mod:shipping_carriers') ? 'bg-gold' : 'bg-white/15 hover:bg-white/25'
            } disabled:opacity-50`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-navy shadow transition-transform ${
                !disabledSet.has('mod:shipping_carriers') ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>
      )}

      {/* ── AFIP Config (admin only) ────────────────────────────────── */}
      {activeSection === 'integrations' && user?.role === 'ADMIN' && subscription?.hasBilling && (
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
              {afipConfig?.configured && !afipEditing ? (
                <div className="space-y-3">
                  <div className={`flex items-start justify-between gap-3 p-3.5 rounded-xl border ${
                    afipConfig.verified
                      ? 'bg-emerald-500/8 border-emerald-500/25'
                      : 'bg-amber-500/8 border-amber-500/25'
                  }`}>
                    <div className="flex items-start gap-2.5 min-w-0">
                      {afipConfig.verified
                        ? <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0 mt-0.5" />
                        : <AlertTriangle className="w-4 h-4 text-amber-400 flex-shrink-0 mt-0.5" />}
                      <div className="text-xs min-w-0">
                        <p className={`font-semibold ${afipConfig.verified ? 'text-emerald-300' : 'text-amber-300'}`}>
                          {afipConfig.verified ? 'ARCA conectado y verificado' : 'ARCA guardado · Falta probar conexión'}
                        </p>
                        <p className="text-ivory/55 mt-0.5">
                          {afipConfig.verified && afipConfig.verifiedAt
                            ? `Última verificación: ${new Date(afipConfig.verifiedAt).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}`
                            : 'Tocá "Probar conexión ARCA" para validar contra los servidores de ARCA y habilitar la emisión real.'}
                        </p>
                      </div>
                    </div>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                      afipConfig.production
                        ? 'bg-red-500/15 text-red-400 border border-red-500/30'
                        : 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
                    }`}>
                      {afipConfig.production ? 'Producción' : 'Homologación'}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="p-2.5 rounded-xl bg-navy/60 border border-ivory/10">
                      <p className="text-[10px] text-ivory/45 uppercase font-semibold">CUIT Emisor</p>
                      <p className="text-xs font-bold font-mono text-ivory mt-0.5">{afipConfig.cuit}</p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-navy/60 border border-ivory/10">
                      <p className="text-[10px] text-ivory/45 uppercase font-semibold">Punto de Venta</p>
                      <p className="text-xs font-bold text-ivory mt-0.5">#{String(afipConfig.puntoVenta ?? 1).padStart(4, '0')}</p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-navy/60 border border-ivory/10">
                      <p className="text-[10px] text-ivory/45 uppercase font-semibold">Certificado X.509</p>
                      <p className="text-xs font-bold text-emerald-400 mt-0.5">
                        Cargado ✓{afipConfig.certDaysLeft != null ? ` (${afipConfig.certDaysLeft}d)` : ''}
                      </p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-navy/60 border border-ivory/10">
                      <p className="text-[10px] text-ivory/45 uppercase font-semibold">Clave Privada</p>
                      <p className="text-xs font-bold text-emerald-400 mt-0.5">Encriptada ✓</p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={handleTestAfip}
                        disabled={afipTesting}
                        className="flex items-center gap-1.5 px-3.5 py-2 bg-gold hover:bg-gold-light text-navy text-xs font-bold rounded-xl disabled:opacity-40 transition-colors"
                      >
                        {afipTesting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Shield className="w-3.5 h-3.5" />}
                        Probar conexión ARCA
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAfipForm({
                            cuit: afipConfig.cuit ?? '',
                            puntoVenta: String(afipConfig.puntoVenta ?? 1),
                            certContent: '',
                            keyContent: '',
                            production: Boolean(afipConfig.production),
                          });
                          setAfipEditing(true);
                        }}
                        className="flex items-center gap-1.5 px-3 py-2 bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory text-xs font-semibold rounded-xl transition-colors"
                      >
                        <Pencil className="w-3.5 h-3.5 text-gold" />
                        Editar configuración
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={handleDeleteAfip}
                      disabled={afipLoading}
                      className="flex items-center gap-1.5 text-xs text-red-400 hover:text-red-300 transition-colors"
                    >
                      {afipLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                      Eliminar
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {afipConfig?.configured ? (
                    <div className="flex items-start gap-2.5 p-3 bg-emerald-500/8 border border-emerald-500/20 rounded-xl">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0 mt-0.5" />
                      <div className="text-xs">
                        <p className="text-emerald-300 font-semibold">Editando configuración ARCA</p>
                        <p className="text-ivory/55 mt-0.5">
                          Podés cambiar CUIT, Punto de Venta o ambiente sin volver a pegar el Certificado ni la Clave privada (dejándolos vacíos se conservan los actuales).
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-start gap-2.5 p-3 bg-amber-500/8 border border-amber-500/20 rounded-xl">
                      <AlertTriangle className="w-4 h-4 text-amber-400 flex-shrink-0 mt-0.5" />
                      <p className="text-xs text-amber-300/80">Sin configuración ARCA. Los comprobantes se emiten en <strong>modo simulación</strong> (CAE ficticio). Configurá tus credenciales para operar en homologación o producción real.</p>
                    </div>
                  )}

                  {/* Tutorial paso a paso para obtener credenciales ARCA */}
                  <ArcaSetupTutorial
                    cuit={afipForm.cuit || afipConfig?.cuit}
                    storeName={tenant?.name}
                    onGeneratedKey={(privateKeyPem, generatedCuit) =>
                      setAfipForm((f) => ({
                        ...f,
                        cuit: f.cuit || generatedCuit,
                        keyContent: privateKeyPem,
                      }))
                    }
                  />

                  {/* Form */}
                  <div className="grid grid-cols-2 gap-3">
                    <div className="col-span-2 sm:col-span-1">
                      <label className="block text-xs text-ivory/50 mb-1">CUIT del emisor <span className="text-red-400">*</span></label>
                      <input
                        value={afipForm.cuit}
                        onChange={(e) => setAfipForm((f) => ({ ...f, cuit: e.target.value.replace(/\D/g,'') }))}
                        maxLength={11}
                        inputMode="numeric"
                        placeholder="20123456789"
                        className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/20 text-sm rounded-xl px-3 py-2 outline-none font-mono"
                      />
                    </div>
                    <div className="col-span-2 sm:col-span-1">
                      <label className="block text-xs text-ivory/50 mb-1">Punto de venta <span className="text-red-400">*</span></label>
                      <input
                        type="number" min={1} max={9999}
                        inputMode="numeric"
                        value={afipForm.puntoVenta}
                        onChange={(e) => setAfipForm((f) => ({ ...f, puntoVenta: e.target.value }))}
                        className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory text-sm rounded-xl px-3 py-2 outline-none"
                      />
                    </div>
                    <div className="col-span-2">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <label className="block text-xs text-ivory/50">
                          Certificado X.509 (PEM) {!afipConfig?.hasCert && <span className="text-red-400">*</span>}
                          {(afipConfig?.hasCert || afipConfig?.configured) && (
                            <span className="ml-1.5 text-[11px] font-semibold text-emerald-400">· Ya guardado (dejalo vacío para conservarlo)</span>
                          )}
                        </label>
                        <label className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-[11px] font-semibold text-ivory/70 hover:text-gold cursor-pointer transition-colors">
                          <Upload className="w-3 h-3" /> Subir archivo .crt / .pem
                          <input
                            type="file"
                            accept=".crt,.pem,.cer,.txt"
                            className="hidden"
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              e.target.value = '';
                              if (!file) return;
                              const text = (await file.text()).trim();
                              setAfipForm((f) => ({ ...f, certContent: text }));
                              toast.success(`Certificado "${file.name}" cargado`);
                            }}
                          />
                        </label>
                      </div>
                      <textarea
                        value={afipForm.certContent}
                        onChange={(e) => setAfipForm((f) => ({ ...f, certContent: e.target.value }))}
                        rows={3}
                        placeholder={(afipConfig?.hasCert || afipConfig?.configured)
                          ? 'Certificado guardado y encriptado. Pegá o subí uno nuevo solo si querés reemplazarlo.'
                          : '-----BEGIN CERTIFICATE-----\nMIIDxTCCAq2gAwIBAgIRAJ...\n-----END CERTIFICATE-----'}
                        className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/35 text-xs rounded-xl px-3 py-2 outline-none font-mono resize-none"
                      />
                    </div>
                    <div className="col-span-2">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <label className="block text-xs text-ivory/50">
                          Clave privada (PEM) {!afipConfig?.hasKey && <span className="text-red-400">*</span>}
                          {(afipConfig?.hasKey || afipConfig?.configured) && (
                            <span className="ml-1.5 text-[11px] font-semibold text-emerald-400">· Ya guardada (dejala vacía para conservarla)</span>
                          )}
                        </label>
                        <label className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-[11px] font-semibold text-ivory/70 hover:text-gold cursor-pointer transition-colors">
                          <Upload className="w-3 h-3" /> Subir archivo .key / .pem
                          <input
                            type="file"
                            accept=".key,.pem,.txt"
                            className="hidden"
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              e.target.value = '';
                              if (!file) return;
                              const text = (await file.text()).trim();
                              setAfipForm((f) => ({ ...f, keyContent: text }));
                              toast.success(`Clave privada "${file.name}" cargada`);
                            }}
                          />
                        </label>
                      </div>
                      <textarea
                        value={afipForm.keyContent}
                        onChange={(e) => setAfipForm((f) => ({ ...f, keyContent: e.target.value }))}
                        rows={3}
                        placeholder={(afipConfig?.hasKey || afipConfig?.configured)
                          ? 'Clave privada guardada y encriptada. Pegá o subí una nueva solo si querés reemplazarla.'
                          : '-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA...\n-----END RSA PRIVATE KEY-----'}
                        className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/35 text-xs rounded-xl px-3 py-2 outline-none font-mono resize-none"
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
                    {afipEditing && afipConfig?.configured && (
                      <button
                        type="button"
                        onClick={() => setAfipEditing(false)}
                        className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/75 transition-colors"
                      >
                        Cancelar
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleSaveAfip}
                      disabled={afipSaving}
                      className="ml-auto flex items-center gap-1.5 px-4 py-2 bg-gold text-navy text-sm font-semibold rounded-xl hover:bg-gold-light disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    >
                      {afipSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                      Guardar configuración ARCA
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {showSetupWizard && (
        <BusinessSetupWizard
          isManualReplay
          initialStep={wizardInitialStep}
          onClose={() => {
            setShowSetupWizard(false);
            setWizardInitialStep(undefined);
          }}
        />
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
