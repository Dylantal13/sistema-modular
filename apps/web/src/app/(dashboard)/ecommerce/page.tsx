'use client';

import { useEffect, useState, useRef } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import {
  Store, Globe, Plus, Trash2, RefreshCw, ExternalLink, Copy, Check, ShoppingBag,
  Truck, Palette, Save, Loader2, QrCode, Upload, Image as ImageIcon, RotateCcw,
  MessageCircle, ShieldAlert, ArrowRight, Plug,
} from 'lucide-react';
import api from '@/lib/api';
import { toast } from 'sonner';
import { useAuth } from '@/context/AuthContext';
import { compressImageFile } from '@/lib/image-compress';
import { MODULE_ICONS, getModuleIcon } from '@/lib/module-icons';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { MarqueeText } from '@/components/ui/MarqueeText';

type StoreTab = 'delivery' | 'design' | 'integrations';

interface DeliveryZoneItem {
  id: string;
  name: string;
  fee: number;
  estimatedTime?: string;
}

const STORE_COLOR_PRESETS = [
  { label: 'Índigo',    hex: '#4f46e5' },
  { label: 'Esmeralda', hex: '#059669' },
  { label: 'Azul',      hex: '#0284c7' },
  { label: 'Rubí',      hex: '#e11d48' },
  { label: 'Violeta',   hex: '#7c3aed' },
  { label: 'Naranja',   hex: '#ea580c' },
  { label: 'Carbón',    hex: '#111827' },
  { label: 'Ámbar',     hex: '#d97706' },
];

function isHexDark(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return true;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 < 0.62;
}

export default function EcommercePage() {
  const { tenant, refreshSession } = useAuth();
  const [activeTab, setActiveTab] = useState<StoreTab>('delivery');
  const [deliverySubTab, setDeliverySubTab] = useState<'pickup' | 'delivery'>('delivery');
  const [copied, setCopied] = useState(false);

  // Envíos y pagos (100% configurable)
  const [pickupEnabled, setPickupEnabled] = useState(true);
  const [pickupInstructions, setPickupInstructions] = useState('');
  const [deliveryEnabled, setDeliveryEnabled] = useState(true);
  const [coverageArea, setCoverageArea] = useState('');
  const [feeMode, setFeeMode] = useState<'FREE' | 'FIXED' | 'COORDINATE'>('COORDINATE');
  const [fixedFee, setFixedFee] = useState('');
  const [freeAbove, setFreeAbove] = useState('');
  const [minOrder, setMinOrder] = useState('');
  const [estimatedTime, setEstimatedTime] = useState('24 a 48 hs');
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [allowMpOnline, setAllowMpOnline] = useState(true);
  const [zones, setZones] = useState<DeliveryZoneItem[]>([]);
  const [savingDelivery, setSavingDelivery] = useState(false);

  // Diseño personalizado de la tienda
  const [storeLogoUrl, setStoreLogoUrl] = useState('');
  const [storeBannerUrl, setStoreBannerUrl] = useState('');
  const [storeSubtitle, setStoreSubtitle] = useState('');
  const [storePromoTitle, setStorePromoTitle] = useState('');
  const [storeAccentColor, setStoreAccentColor] = useState('');
  const [savingBrand, setSavingBrand] = useState(false);
  const logoInputRef = useRef<HTMLInputElement>(null);
  const bannerInputRef = useRef<HTMLInputElement>(null);

  // Correos automatizados (Zippin / Envíopack)
  const [shipProvider, setShipProvider] = useState<'NONE' | 'ZIPPIN' | 'ENVIOPACK'>('NONE');
  const [shipApiKey, setShipApiKey] = useState('');
  const [shipApiSecret, setShipApiSecret] = useState('');
  const [shipHasKey, setShipHasKey] = useState(false);
  const [shipHasSecret, setShipHasSecret] = useState(false);
  const [shipAccountId, setShipAccountId] = useState('');
  const [shipOriginId, setShipOriginId] = useState('');
  const [shipOriginCp, setShipOriginCp] = useState('');
  const [shipWeight, setShipWeight] = useState('500');
  const [shipLength, setShipLength] = useState('20');
  const [shipWidth, setShipWidth] = useState('15');
  const [shipHeight, setShipHeight] = useState('10');
  const [savingShip, setSavingShip] = useState(false);
  const [testingShip, setTestingShip] = useState(false);

  // Estado en vivo de WhatsApp (desbloqueo único si el QR ya está conectado)
  const [waLiveConnected, setWaLiveConnected] = useState(false);

  // Integraciones externas
  const [configs, setConfigs] = useState<any[]>([]);
  const [loadingExt, setLoadingExt] = useState(true);
  const [form, setForm] = useState({ platform: 'tiendanube', apiKey: '', storeId: '' });
  const [syncing, setSyncing] = useState<string | null>(null);

  useEffect(() => {
    const cfg = tenant?.deliveryConfig;
    const modes = tenant?.deliveryModes ?? ['TAKEAWAY', 'DELIVERY'];
    setPickupEnabled(cfg?.pickupEnabled ?? modes.includes('TAKEAWAY'));
    setPickupInstructions(cfg?.pickupInstructions ?? '');
    setDeliveryEnabled(cfg?.deliveryEnabled ?? modes.includes('DELIVERY'));
    setCoverageArea(cfg?.coverageArea ?? '');
    setFeeMode(cfg?.feeMode || 'COORDINATE');
    setFixedFee(cfg?.fixedFee ? String(cfg.fixedFee) : '');
    setFreeAbove(cfg?.freeAbove ? String(cfg.freeAbove) : '');
    setMinOrder(cfg?.minOrder ? String(cfg.minOrder) : '');
    setEstimatedTime(cfg?.estimatedTime || '24 a 48 hs');
    setWhatsappNumber(cfg?.whatsappNumber ?? tenant?.phone ?? '');
    setAllowMpOnline(cfg?.allowMpOnline !== false);
    setZones(Array.isArray(cfg?.zones) ? cfg.zones : []);

    setStoreLogoUrl(tenant?.logoUrl ?? '');
    setStoreBannerUrl(tenant?.menuBannerUrl ?? '');
    setStoreSubtitle(tenant?.menuSubtitle ?? '');
    setStorePromoTitle(tenant?.menuPromoTitle ?? '');
    setStoreAccentColor(tenant?.menuAccentColor ?? '');
  }, [tenant]);

  useEffect(() => {
    api.get('/whatsapp/status')
      .then((res) => {
        if (res.data?.status === 'connected') {
          setWaLiveConnected(true);
          if (!tenant?.whatsappEverConnected) {
            refreshSession().catch(() => {});
          }
        }
      })
      .catch(() => {});
    api.get('/ecommerce/configs')
      .then((res) => {
        if (Array.isArray(res.data)) {
          setConfigs(res.data);
        } else if (res.data && Array.isArray(res.data.configs)) {
          setConfigs(res.data.configs);
          if (res.data.oauthReady) setOauthReady(res.data.oauthReady);
        }
      })
      .catch(() => {})
      .finally(() => setLoadingExt(false));
    api.get('/shipping/config')
      .then((res) => {
        const c = res.data;
        if (!c) return;
        setShipProvider(c.provider || 'NONE');
        setShipHasKey(Boolean(c.hasApiKey));
        setShipHasSecret(Boolean(c.hasApiSecret));
        setShipAccountId(c.accountId || '');
        setShipOriginId(c.originId || '');
        setShipOriginCp(c.originPostalCode || '');
        setShipWeight(String(c.defaultWeightGrams ?? 500));
        setShipLength(String(c.defaultLengthCm ?? 20));
        setShipWidth(String(c.defaultWidthCm ?? 15));
        setShipHeight(String(c.defaultHeightCm ?? 10));
      })
      .catch(() => {});
  }, []);

  const [oauthReady, setOauthReady] = useState<{ tiendanube: boolean; mercadolibre: boolean }>({
    tiendanube: false,
    mercadolibre: false,
  });
  const [connectingChannel, setConnectingChannel] = useState<string | null>(null);

  // Lista de precios asociada al sitio web (/tienda/[slug])
  const [webPriceLists, setWebPriceLists] = useState<Array<{ id: string; name: string; adjustmentPct: string | number; baseSource?: 'PRICE' | 'COST'; publicVisibility?: string }>>([]);
  const [selectedWebPriceListId, setSelectedWebPriceListId] = useState<string>('');
  const [savingWebPriceList, setSavingWebPriceList] = useState(false);

  useEffect(() => {
    api.get<Array<{ id: string; name: string; adjustmentPct: string | number; baseSource?: 'PRICE' | 'COST'; publicVisibility?: string }>>('/price-lists')
      .then(({ data }) => {
        const arr = Array.isArray(data) ? data : [];
        setWebPriceLists(arr);
        const primary = arr.find((l) => l.publicVisibility === 'PRIMARY');
        setSelectedWebPriceListId(primary?.id ?? '');
      })
      .catch(() => {});
  }, []);

  const handleChangeWebPriceList = async (nextId: string) => {
    setSelectedWebPriceListId(nextId);
    setSavingWebPriceList(true);
    try {
      await api.patch('/price-lists/web-default', { priceListId: nextId || null });
      toast.success(
        nextId
          ? 'Lista de precios asociada a tu Tienda Online'
          : 'Tu Tienda Online ahora usa el precio base de cada producto',
      );
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo actualizar la lista de precios del sitio web');
    } finally {
      setSavingWebPriceList(false);
    }
  };

  const handleConnectOAuth = async (platform: 'tiendanube' | 'mercadolibre') => {
    setConnectingChannel(platform);
    try {
      const { data } = await api.post<{ url: string }>(`/ecommerce/${platform}/connect-link`);
      if (data?.url) {
        window.location.href = data.url;
      } else {
        toast.error('No se recibió la URL de autorización');
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo iniciar la vinculación');
    } finally {
      setConnectingChannel(null);
    }
  };

  const handleSaveShippingProvider = async () => {
    setSavingShip(true);
    try {
      const { data } = await api.patch('/shipping/config', {
        provider: shipProvider,
        ...(shipApiKey.trim() ? { apiKey: shipApiKey.trim() } : {}),
        ...(shipApiSecret.trim() ? { apiSecret: shipApiSecret.trim() } : {}),
        accountId: shipAccountId.trim(),
        originId: shipOriginId.trim(),
        originPostalCode: shipOriginCp.trim(),
        defaultWeightGrams: Math.max(50, Number(shipWeight) || 500),
        defaultLengthCm: Math.max(1, Number(shipLength) || 20),
        defaultWidthCm: Math.max(1, Number(shipWidth) || 15),
        defaultHeightCm: Math.max(1, Number(shipHeight) || 10),
      });
      setShipHasKey(Boolean(data?.config?.hasApiKey));
      setShipHasSecret(Boolean(data?.config?.hasApiSecret));
      setShipApiKey('');
      setShipApiSecret('');
      toast.success(
        shipProvider === 'NONE'
          ? 'Correo automatizado desactivado'
          : `Configuración de ${shipProvider === 'ZIPPIN' ? 'Zippin' : 'Envíopack'} guardada`,
      );
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'No se pudo guardar el correo');
    } finally {
      setSavingShip(false);
    }
  };

  const handleTestShippingProvider = async () => {
    setTestingShip(true);
    try {
      const { data } = await api.post('/shipping/test', {
        provider: shipProvider,
        ...(shipApiKey.trim() ? { apiKey: shipApiKey.trim() } : {}),
        ...(shipApiSecret.trim() ? { apiSecret: shipApiSecret.trim() } : {}),
        accountId: shipAccountId.trim(),
        originId: shipOriginId.trim(),
        originPostalCode: shipOriginCp.trim(),
      });
      toast.success(data?.message || 'Conexión verificada correctamente');
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.response?.data?.error || 'No se pudo conectar');
    } finally {
      setTestingShip(false);
    }
  };

  const handleSaveDelivery = async () => {
    if (!pickupEnabled && !deliveryEnabled) {
      toast.error('Activá al menos Retiro en local o Envío a domicilio');
      return;
    }
    setSavingDelivery(true);
    try {
      const cleanZones = zones
        .map((z) => ({
          id: z.id,
          name: z.name.trim(),
          fee: Math.max(0, Number(z.fee) || 0),
          ...(z.estimatedTime?.trim() ? { estimatedTime: z.estimatedTime.trim() } : {}),
        }))
        .filter((z) => z.name.length > 0);

      const nextModes: string[] = [];
      if (pickupEnabled) nextModes.push('TAKEAWAY');
      if (deliveryEnabled) nextModes.push('DELIVERY');

      await api.patch('/auth/tenant', {
        deliveryModes: nextModes,
        deliveryConfig: {
          pickupEnabled,
          pickupInstructions: pickupInstructions.trim(),
          deliveryEnabled,
          coverageArea: coverageArea.trim(),
          feeMode,
          fixedFee: feeMode === 'FIXED' ? Math.max(0, Number(fixedFee) || 0) : 0,
          freeAbove: freeAbove.trim() ? Math.max(0, Number(freeAbove) || 0) : null,
          minOrder: minOrder.trim() ? Math.max(0, Number(minOrder) || 0) : null,
          estimatedTime: estimatedTime.trim(),
          whatsappNumber: whatsappNumber.trim(),
          allowMpOnline,
          zones: cleanZones,
        },
      });
      await refreshSession();
      toast.success('Configuración de envíos y pagos guardada');
    } catch {
      toast.error('No se pudo guardar la configuración');
    } finally {
      setSavingDelivery(false);
    }
  };

  const handleUploadLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file, { maxWidth: 400, maxHeight: 400, quality: 0.88 });
      setStoreLogoUrl(dataUrl);
      toast.success('Logo cargado. Guardá el diseño para aplicarlo.');
    } catch (err: any) {
      toast.error(err?.message || 'No se pudo cargar el logo');
    }
  };

  const handleUploadBanner = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file, { maxWidth: 1280, maxHeight: 560, quality: 0.84 });
      setStoreBannerUrl(dataUrl);
      toast.success('Banner cargado. Guardá el diseño para aplicarlo.');
    } catch (err: any) {
      toast.error(err?.message || 'No se pudo cargar el banner');
    }
  };

  const handleSaveDesign = async () => {
    setSavingBrand(true);
    try {
      await api.patch('/auth/tenant', {
        logoUrl: storeLogoUrl.trim() || null,
        menuBannerUrl: storeBannerUrl.trim() || null,
        menuSubtitle: storeSubtitle.trim() || null,
        menuPromoTitle: storePromoTitle.trim() || null,
        menuAccentColor: storeAccentColor.trim() || null,
      });
      await refreshSession();
      toast.success('Diseño de la tienda guardado');
    } catch {
      toast.error('No se pudo guardar el diseño');
    } finally {
      setSavingBrand(false);
    }
  };

  const saveExternalConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const { data } = await api.post('/ecommerce/configs', form);
      setConfigs((prev) =>
        prev.find((c) => c.platform === data.platform)
          ? prev.map((c) => (c.platform === data.platform ? data : c))
          : [...prev, data],
      );
      setForm({ platform: 'tiendanube', apiKey: '', storeId: '' });
      toast.success('Integración guardada');
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Error al guardar');
    }
  };

  const syncCatalog = async (configId: string) => {
    setSyncing(configId);
    try {
      const { data } = await api.post(`/ecommerce/sync/${configId}`);
      toast.success(`${data.synced} productos sincronizados`);
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Error al sincronizar');
    } finally {
      setSyncing(null);
    }
  };

  const deleteConfig = async (id: string) => {
    await api.delete(`/ecommerce/configs/${id}`);
    setConfigs((prev) => prev.filter((c) => c.id !== id));
    toast.success('Integración eliminada');
  };

  const storePath = `/tienda/${tenant?.slug || ''}`;

  const handleCopyLink = () => {
    if (typeof window === 'undefined' || !tenant?.slug) return;
    navigator.clipboard?.writeText(`${window.location.origin}${storePath}`).then(() => {
      setCopied(true);
      toast.success('Link copiado');
      setTimeout(() => setCopied(false), 2000);
    }).catch(() => {});
  };

  const previewAccent = storeAccentColor || tenant?.themeAccentColor || '#4f46e5';
  const previewFg = isHexDark(previewAccent) ? '#ffffff' : '#0f172a';
  const whatsappNotifyReady = Boolean(
    tenant?.whatsappEverConnected ||
    waLiveConnected ||
    (tenant?.orderNotifyWhatsappEnabled && (tenant?.orderNotifyWhatsappPhones?.length ?? 0) > 0),
  );

  if (!whatsappNotifyReady) {
    return (
      <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-ivory flex items-center gap-2">
              <Store className="w-5 h-5 text-gold" /> Tienda Online
            </h1>
            <p className="text-xs text-ivory/50 mt-0.5">
              Catálogo público conectado a tu Inventario con envíos, retiro, diseño propio y QR Mercado Pago.
            </p>
          </div>
        </div>

        <div className="rounded-2xl bg-navy-light border border-amber-500/30 p-6 sm:p-8 max-w-2xl mx-auto text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center mx-auto text-emerald-400">
            <MessageCircle className="w-7 h-7" />
          </div>
          <div className="space-y-1.5">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-500/30 text-[11px] font-bold text-amber-300">
              <ShieldAlert className="w-3.5 h-3.5" /> Requisito obligatorio
            </span>
            <h2 className="text-lg font-extrabold text-ivory">
              Activá los avisos por WhatsApp para configurar tu Tienda Online
            </h2>
            <p className="text-xs text-ivory/60 max-w-md mx-auto leading-relaxed">
              Para recibir las compras de tus clientes y enviarles automáticamente la confirmación y el seguimiento del envío, primero tenés que activar los <strong>Avisos de pedidos por WhatsApp</strong> con al menos un número.
            </p>
          </div>

          <div className="pt-1 flex items-center justify-center gap-2.5 flex-wrap">
            <Link
              href="/settings?section=integrations"
              onClick={() => {
                if (typeof window !== 'undefined') {
                  window.dispatchEvent(new CustomEvent('prisma:settings-section', { detail: { section: 'integrations' } }));
                }
              }}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold transition-colors shadow-lg shadow-gold/20"
            >
              Configurar avisos por WhatsApp <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </motion.div>
    );
  }

  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
      {/* Header único y limpio */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-ivory flex items-center gap-2">
            {(() => { const StoreIcon = MODULE_ICONS.hasEcommerce; return <StoreIcon className="w-5 h-5 text-gold" />; })()} Tienda Online
          </h1>
          <p className="text-xs text-ivory/50 mt-0.5">
            Catálogo público conectado a tu Inventario con envíos, retiro, diseño propio y QR Mercado Pago.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {(() => {
            const OrdersIcon = getModuleIcon('mod:pedidos', tenant?.orderMonitorIcon);
            return (
              <Link
                href="/pedidos"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/85 transition-colors"
              >
                <OrdersIcon className="w-3.5 h-3.5 text-gold" /> Ver pedidos
              </Link>
            );
          })()}
          {tenant?.slug && (
            <>
              <button
                type="button"
                onClick={handleCopyLink}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/85 transition-colors"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                Copiar link
              </button>
              <a
                href={storePath}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-bold transition-colors shadow-lg shadow-gold/20"
              >
                Abrir tienda <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </>
          )}
        </div>
      </div>

      {/* Asociación rápida de Lista de Precios para la Tienda Online */}
      <div className="rounded-2xl bg-navy-light border border-ivory/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-bold text-ivory">Lista de precios del sitio web</p>
          <p className="text-[11px] text-ivory/50 mt-0.5">
            Elegí si tu Tienda Online muestra el precio base o aplica automáticamente una de tus listas de precios.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <CustomSelect
            value={selectedWebPriceListId}
            disabled={savingWebPriceList}
            onChange={handleChangeWebPriceList}
            options={[
              { value: '', label: 'Precio base del producto' },
              ...webPriceLists.map((pl) => {
                const pct = Number(pl.adjustmentPct || 0);
                const pctTxt = pct > 0 ? `+${pct}%` : pct < 0 ? `${pct}%` : '0%';
                const baseTxt = pl.baseSource === 'COST' ? 's/ costo' : 's/ precio';
                return { value: pl.id, label: `${pl.name} (${pctTxt} ${baseTxt})` };
              }),
            ]}
            className="min-w-[220px]"
            buttonClassName="!py-1.5 !px-3 !text-xs !font-semibold !bg-navy"
          />
          {savingWebPriceList && <Loader2 className="w-3.5 h-3.5 animate-spin text-gold" />}
        </div>
      </div>

      {/* Contenedor único con 3 pestañas minimalistas que entra en 1 viewport */}
      <div className="rounded-2xl bg-navy-light border border-ivory/10 overflow-hidden">
        {/* Pestañas (Integraciones externas oculta temporalmente) */}
        <div className="px-4 pt-2.5 border-b border-ivory/10 flex items-center gap-1.5 overflow-x-auto">
          {([
            { id: 'delivery' as const, label: 'Envíos y Retiro', icon: Truck },
            { id: 'design' as const, label: 'Diseño', icon: Palette },
          ]).map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-bold border-b-2 transition-colors whitespace-nowrap ${
                  active
                    ? 'border-gold text-gold'
                    : 'border-transparent text-ivory/55 hover:text-ivory'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Contenido de la pestaña activa */}
        <div className="p-4 sm:p-5">
          {activeTab === 'delivery' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
                {/* ── Columna Izquierda (7 cols): Retiro en local / Envío a domicilio en 2 pestañas claras ── */}
                <div className="xl:col-span-7 rounded-xl bg-navy/40 border border-ivory/10 overflow-hidden">
                  {/* Selector de pestaña Retiro vs Envío */}
                  <div className="grid grid-cols-2 border-b border-ivory/10 bg-navy/60">
                    <button
                      type="button"
                      onClick={() => setDeliverySubTab('pickup')}
                      className={`px-2.5 sm:px-3.5 py-2.5 text-left transition-colors flex items-center justify-between gap-1.5 border-b-2 min-w-0 ${
                        deliverySubTab === 'pickup'
                          ? 'border-gold bg-gold/10 text-ivory'
                          : 'border-transparent text-ivory/55 hover:text-ivory'
                      }`}
                    >
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold min-w-0 flex-1">
                        <Store className={`w-3.5 h-3.5 shrink-0 ${deliverySubTab === 'pickup' ? 'text-gold' : 'text-ivory/40'}`} />
                        <MarqueeText text="Retiro en local" />
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                          pickupEnabled
                            ? 'bg-emerald-500/15 text-emerald-400'
                            : 'bg-white/5 text-ivory/40'
                        }`}
                      >
                        {pickupEnabled ? 'Activo' : 'Inactivo'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setDeliverySubTab('delivery')}
                      className={`px-2.5 sm:px-3.5 py-2.5 text-left transition-colors flex items-center justify-between gap-1.5 border-b-2 border-l border-l-ivory/10 min-w-0 ${
                        deliverySubTab === 'delivery'
                          ? 'border-gold bg-gold/10 text-ivory'
                          : 'border-transparent text-ivory/55 hover:text-ivory'
                      }`}
                    >
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold min-w-0 flex-1">
                        <Truck className={`w-3.5 h-3.5 shrink-0 ${deliverySubTab === 'delivery' ? 'text-gold' : 'text-ivory/40'}`} />
                        <MarqueeText text="Envío a domicilio" />
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                          deliveryEnabled
                            ? 'bg-emerald-500/15 text-emerald-400'
                            : 'bg-white/5 text-ivory/40'
                        }`}
                      >
                        {deliveryEnabled ? 'Activo' : 'Inactivo'}
                      </span>
                    </button>
                  </div>

                  {/* Contenido pestaña: Retiro en local */}
                  {deliverySubTab === 'pickup' && (
                    <div className="p-3.5 space-y-3">
                      <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-navy/60 border border-ivory/10 cursor-pointer">
                        <div>
                          <p className="text-xs font-bold text-ivory">Habilitar retiro en local</p>
                          <p className="text-[11px] text-ivory/50">Los clientes pueden retirar su compra sin costo de envío.</p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={pickupEnabled}
                          onClick={() => setPickupEnabled((v) => !v)}
                          className={`relative w-10 h-5 rounded-full transition-colors shrink-0 ${
                            pickupEnabled ? 'bg-gold' : 'bg-white/15'
                          }`}
                        >
                          <span
                            className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-navy transition-transform ${
                              pickupEnabled ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </label>

                      {pickupEnabled ? (
                        <div className="space-y-3">
                          <div>
                            <label className="block text-[11px] text-ivory/55 mb-1">
                              Indicaciones de retiro en local <span className="text-ivory/35">(opcional)</span>
                            </label>
                            <input
                              type="text"
                              value={pickupInstructions}
                              onChange={(e) => setPickupInstructions(e.target.value)}
                              placeholder="Ej: Lun a Sáb de 9 a 19 hs · Presentar N° de pedido"
                              className="w-full bg-navy/60 border border-ivory/15 focus:border-gold/50 rounded-xl px-3 py-2 text-xs text-ivory outline-none"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-ivory/55 mb-1">WhatsApp de pedidos</label>
                            <input
                              type="text"
                              value={whatsappNumber}
                              onChange={(e) => setWhatsappNumber(e.target.value)}
                              placeholder="+54 9 11 1234-5678"
                              className="w-full bg-navy/60 border border-ivory/15 focus:border-gold/50 rounded-xl px-3 py-2 text-xs text-ivory outline-none"
                            />
                          </div>
                        </div>
                      ) : (
                        <p className="text-xs text-ivory/45 py-4 text-center">
                          El retiro en local está desactivado en tu Tienda Online.
                        </p>
                      )}
                    </div>
                  )}

                  {/* Contenido pestaña: Envío a domicilio */}
                  {deliverySubTab === 'delivery' && (
                    <div className="p-3.5 space-y-3">
                      <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-navy/60 border border-ivory/10 cursor-pointer">
                        <div>
                          <p className="text-xs font-bold text-ivory">Habilitar envío a domicilio</p>
                          <p className="text-[11px] text-ivory/50">Envío local, tarifa por zonas o correo integrado.</p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={deliveryEnabled}
                          onClick={() => setDeliveryEnabled((v) => !v)}
                          className={`relative w-10 h-5 rounded-full transition-colors shrink-0 ${
                            deliveryEnabled ? 'bg-gold' : 'bg-white/15'
                          }`}
                        >
                          <span
                            className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-navy transition-transform ${
                              deliveryEnabled ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </label>

                      {deliveryEnabled ? (
                        <div className="space-y-3">
                          {/* Selector de tarifa con radio visual inequívoco */}
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            {([
                              { id: 'FREE', label: 'Envío gratis', desc: 'Sin cargo' },
                              { id: 'FIXED', label: 'Precio fijo', desc: 'Tarifa única' },
                              { id: 'COORDINATE', label: 'A coordinar', desc: 'Por WhatsApp' },
                            ] as const).map((opt) => {
                              const active = feeMode === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => setFeeMode(opt.id)}
                                  className={`text-left px-3 py-2 rounded-xl border transition-all flex items-center sm:items-start justify-between gap-2 min-w-0 ${
                                    active
                                      ? 'bg-gold/15 border-gold text-ivory'
                                      : 'bg-navy/40 border-ivory/10 text-ivory/55 hover:border-ivory/25'
                                  }`}
                                >
                                  <div className="min-w-0 flex-1">
                                    <p className="text-xs font-bold leading-tight"><MarqueeText text={opt.label} /></p>
                                    <p className="text-[10px] opacity-65 mt-0.5"><MarqueeText text={opt.desc} /></p>
                                  </div>
                                  <span
                                    className={`w-4 h-4 rounded-full flex items-center justify-center flex-shrink-0 border ${
                                      active ? 'bg-gold border-gold text-navy' : 'border-ivory/25'
                                    }`}
                                  >
                                    {active && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                                  </span>
                                </button>
                              );
                            })}
                          </div>

                          {/* Campos inteligentes */}
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                            {feeMode === 'FIXED' && (
                              <div>
                                <label className="block text-[10px] text-ivory/55 mb-1">Costo envío ($)</label>
                                <input
                                  type="number"
                                  data-vk-inline="true"
                                  min="0"
                                  value={fixedFee}
                                  onChange={(e) => setFixedFee(e.target.value)}
                                  placeholder="2500"
                                  className="w-full bg-navy/60 border border-ivory/15 focus:border-gold/50 rounded-xl px-2.5 py-1.5 text-xs text-ivory outline-none tabular-nums"
                                />
                              </div>
                            )}
                            {(feeMode !== 'FREE' || zones.length > 0) && (
                              <div>
                                <label className="block text-[10px] text-ivory/55 mb-1">Gratis desde ($)</label>
                                <input
                                  type="number"
                                  data-vk-inline="true"
                                  min="0"
                                  value={freeAbove}
                                  onChange={(e) => setFreeAbove(e.target.value)}
                                  placeholder="Opcional"
                                  className="w-full bg-navy/60 border border-ivory/15 focus:border-gold/50 rounded-xl px-2.5 py-1.5 text-xs text-ivory outline-none tabular-nums"
                                />
                              </div>
                            )}
                            <div>
                              <label className="block text-[10px] text-ivory/55 mb-1">Pedido mínimo ($)</label>
                              <input
                                type="number"
                                data-vk-inline="true"
                                min="0"
                                value={minOrder}
                                onChange={(e) => setMinOrder(e.target.value)}
                                placeholder="Opcional"
                                className="w-full bg-navy/60 border border-ivory/15 focus:border-gold/50 rounded-xl px-2.5 py-1.5 text-xs text-ivory outline-none tabular-nums"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] text-ivory/55 mb-1">Demora estimada</label>
                              <input
                                type="text"
                                value={estimatedTime}
                                onChange={(e) => setEstimatedTime(e.target.value)}
                                placeholder="24 a 48 hs"
                                className="w-full bg-navy/60 border border-ivory/15 focus:border-gold/50 rounded-xl px-2.5 py-1.5 text-xs text-ivory outline-none"
                              />
                            </div>
                            <div className={feeMode === 'FIXED' ? 'col-span-2 sm:col-span-4' : feeMode === 'FREE' && zones.length === 0 ? 'col-span-2' : ''}>
                              <label className="block text-[10px] text-ivory/55 mb-1">WhatsApp de pedidos</label>
                              <input
                                type="text"
                                value={whatsappNumber}
                                onChange={(e) => setWhatsappNumber(e.target.value)}
                                placeholder="+54 9 11 1234-5678"
                                className="w-full bg-navy/60 border border-ivory/15 focus:border-gold/50 rounded-xl px-2.5 py-1.5 text-xs text-ivory outline-none"
                              />
                            </div>
                          </div>

                          {/* Cobertura / ciudad o zonas específicas */}
                          <div>
                            <label className="block text-[10px] text-ivory/55 mb-1">
                              Zona o ciudad de cobertura <span className="text-ivory/35">(se muestra en la tienda y checkout)</span>
                            </label>
                            <input
                              type="text"
                              value={coverageArea}
                              onChange={(e) => setCoverageArea(e.target.value)}
                              placeholder="Ej: Solo Rosario y alrededores · CABA y Zona Norte"
                              className="w-full bg-navy/60 border border-ivory/15 focus:border-gold/50 rounded-xl px-3 py-1.5 text-xs text-ivory outline-none"
                            />
                          </div>

                          {/* Zonas configurables */}
                          <div className="space-y-2 pt-2 border-t border-ivory/10">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-semibold text-ivory/70">
                                Zonas con tarifa propia <span className="text-ivory/35 font-normal">(opcional)</span>
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setZones((prev) => [
                                    ...prev,
                                    { id: `z-${Date.now().toString(36)}`, name: '', fee: 0, estimatedTime: '' },
                                  ])
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-gold/15 border border-ivory/10 text-[11px] font-semibold text-gold transition-colors"
                              >
                                <Plus className="w-3 h-3" /> Agregar zona
                              </button>
                            </div>
                            {zones.length > 0 && (
                              <div className="space-y-1.5 max-h-[120px] overflow-y-auto pr-0.5">
                                {zones.map((z) => (
                                  <div key={z.id} className="flex items-center gap-1.5 bg-navy/60 border border-ivory/10 rounded-xl p-1.5">
                                    <input
                                      type="text"
                                      value={z.name}
                                      onChange={(e) => setZones((prev) => prev.map((it) => (it.id === z.id ? { ...it, name: e.target.value } : it)))}
                                      placeholder="Zona (ej: Centro)"
                                      className="flex-1 min-w-0 bg-transparent text-xs text-ivory px-2 py-0.5 outline-none"
                                    />
                                    <input
                                      type="text"
                                      value={z.estimatedTime ?? ''}
                                      onChange={(e) => setZones((prev) => prev.map((it) => (it.id === z.id ? { ...it, estimatedTime: e.target.value } : it)))}
                                      placeholder="Demora"
                                      className="w-20 bg-navy border border-ivory/10 rounded-lg px-2 py-0.5 text-[11px] text-ivory/80 outline-none"
                                    />
                                    <span className="text-[11px] text-ivory/40">$</span>
                                    <input
                                      type="number"
                                      data-vk-inline="true"
                                      min="0"
                                      value={z.fee}
                                      onChange={(e) => setZones((prev) => prev.map((it) => (it.id === z.id ? { ...it, fee: Number(e.target.value) || 0 } : it)))}
                                      className="w-18 bg-navy border border-ivory/10 rounded-lg px-2 py-0.5 text-xs text-ivory tabular-nums outline-none"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => setZones((prev) => prev.filter((it) => it.id !== z.id))}
                                      className="p-1 text-ivory/40 hover:text-red-400"
                                      title="Quitar zona"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      ) : (
                        <p className="text-xs text-ivory/45 py-4 text-center">
                          El envío a domicilio está desactivado en tu Tienda Online.
                        </p>
                      )}
                    </div>
                  )}
                </div>

                {/* ── Columna Derecha (5 cols): Correos automatizados (opt-in) + Guardar ── */}
                <div className="xl:col-span-5 space-y-3">
                  {/* Correos automatizados: Zippin / Envíopack (oculto si está desactivado en Configuración → Integraciones) */}
                  {!(tenant?.disabledModules ?? []).includes('mod:shipping_carriers') && (
                  <div className="rounded-xl bg-navy/50 border border-ivory/10 p-3.5 space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <p className="text-xs font-bold text-ivory flex items-center gap-1.5">
                        <Plug className="w-3.5 h-3.5 text-gold" /> Correo automatizado
                      </p>
                      <div className="inline-flex p-0.5 rounded-xl bg-navy border border-ivory/15 text-[11px] font-bold">
                        {([
                          { id: 'NONE', label: 'Off' },
                          { id: 'ZIPPIN', label: 'Zippin' },
                          { id: 'ENVIOPACK', label: 'Envíopack' },
                        ] as const).map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => setShipProvider(p.id)}
                            className={`px-2.5 py-1 rounded-lg transition-colors ${
                              shipProvider === p.id ? 'bg-gold text-navy' : 'text-ivory/60 hover:text-ivory'
                            }`}
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {shipProvider === 'NONE' ? (
                      <p className="text-[11px] text-ivory/50 leading-relaxed">
                        Conectá <strong>Zippin</strong> o <strong>Envíopack</strong> para cotizar Correo Argentino, Andreani y OCA por Código Postal y generar etiquetas PDF.
                      </p>
                    ) : (
                      <div className="space-y-2.5 pt-2 border-t border-ivory/10">
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[10px] text-ivory/55 mb-1">API Key</label>
                            <input
                              type="password"
                              value={shipApiKey}
                              onChange={(e) => setShipApiKey(e.target.value)}
                              placeholder={shipHasKey ? 'Guardada' : 'API Key'}
                              className="w-full bg-navy border border-ivory/15 focus:border-gold/50 rounded-lg px-2.5 py-1.5 text-xs text-ivory outline-none"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-ivory/55 mb-1">Secret Key</label>
                            <input
                              type="password"
                              value={shipApiSecret}
                              onChange={(e) => setShipApiSecret(e.target.value)}
                              placeholder={shipHasSecret ? 'Guardada' : 'Secret Key'}
                              className="w-full bg-navy border border-ivory/15 focus:border-gold/50 rounded-lg px-2.5 py-1.5 text-xs text-ivory outline-none"
                            />
                          </div>
                          {shipProvider === 'ZIPPIN' ? (
                            <>
                              <div>
                                <label className="block text-[10px] text-ivory/55 mb-1">Account ID</label>
                                <input type="text" value={shipAccountId} onChange={(e) => setShipAccountId(e.target.value)} placeholder="12345" className="w-full bg-navy border border-ivory/15 rounded-lg px-2.5 py-1.5 text-xs text-ivory outline-none" />
                              </div>
                              <div>
                                <label className="block text-[10px] text-ivory/55 mb-1">Origin ID</label>
                                <input type="text" value={shipOriginId} onChange={(e) => setShipOriginId(e.target.value)} placeholder="67890" className="w-full bg-navy border border-ivory/15 rounded-lg px-2.5 py-1.5 text-xs text-ivory outline-none" />
                              </div>
                            </>
                          ) : (
                            <div className="col-span-2">
                              <label className="block text-[10px] text-ivory/55 mb-1">CP de origen</label>
                              <input type="text" value={shipOriginCp} onChange={(e) => setShipOriginCp(e.target.value)} placeholder="Ej: 1414" className="w-full bg-navy border border-ivory/15 rounded-lg px-2.5 py-1.5 text-xs text-ivory outline-none" />
                            </div>
                          )}
                        </div>

                        <div className="grid grid-cols-4 gap-1.5">
                          <div>
                            <label className="block text-[10px] text-ivory/45 mb-0.5">Peso (g)</label>
                            <input type="number" min={50} value={shipWeight} onChange={(e) => setShipWeight(e.target.value)} className="w-full bg-navy border border-ivory/15 rounded-lg px-2 py-1 text-xs text-ivory tabular-nums outline-none" />
                          </div>
                          <div>
                            <label className="block text-[10px] text-ivory/45 mb-0.5">Largo</label>
                            <input type="number" min={1} value={shipLength} onChange={(e) => setShipLength(e.target.value)} className="w-full bg-navy border border-ivory/15 rounded-lg px-2 py-1 text-xs text-ivory tabular-nums outline-none" />
                          </div>
                          <div>
                            <label className="block text-[10px] text-ivory/45 mb-0.5">Ancho</label>
                            <input type="number" min={1} value={shipWidth} onChange={(e) => setShipWidth(e.target.value)} className="w-full bg-navy border border-ivory/15 rounded-lg px-2 py-1 text-xs text-ivory tabular-nums outline-none" />
                          </div>
                          <div>
                            <label className="block text-[10px] text-ivory/45 mb-0.5">Alto</label>
                            <input type="number" min={1} value={shipHeight} onChange={(e) => setShipHeight(e.target.value)} className="w-full bg-navy border border-ivory/15 rounded-lg px-2 py-1 text-xs text-ivory tabular-nums outline-none" />
                          </div>
                        </div>

                        <div className="flex items-center justify-end gap-2 pt-1">
                          <button
                            type="button"
                            onClick={handleTestShippingProvider}
                            disabled={testingShip}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-[11px] font-semibold text-ivory disabled:opacity-50"
                          >
                            {testingShip && <Loader2 className="w-3 h-3 animate-spin" />}
                            Probar
                          </button>
                          <button
                            type="button"
                            onClick={handleSaveShippingProvider}
                            disabled={savingShip}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-gold hover:bg-gold-light text-navy text-[11px] font-bold disabled:opacity-50"
                          >
                            {savingShip ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3" />}
                            Guardar correo
                          </button>
                        </div>
                      </div>
                    )}

                    {shipProvider === 'NONE' && (shipHasKey || shipHasSecret) && (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={handleSaveShippingProvider}
                          disabled={savingShip}
                          className="px-3 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-[11px] font-semibold text-ivory/80"
                        >
                          Confirmar desactivación
                        </button>
                      </div>
                    )}
                  </div>
                  )}

                  <button
                    type="button"
                    onClick={handleSaveDelivery}
                    disabled={savingDelivery}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl bg-gold hover:bg-gold-light disabled:opacity-50 text-navy text-xs font-bold transition-colors"
                  >
                    {savingDelivery ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                    Guardar configuración de envíos
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'design' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Columna izquierda: Logo, Banner y Textos */}
              <div className="lg:col-span-7 space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-start">
                  {/* Logo */}
                  <div className="sm:col-span-4 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-[11px] font-semibold text-ivory/70">Logo</label>
                      {storeLogoUrl && (
                        <button
                          type="button"
                          onClick={() => setStoreLogoUrl('')}
                          className="text-[10px] text-red-400 hover:underline font-semibold"
                        >
                          Quitar
                        </button>
                      )}
                    </div>
                    <input ref={logoInputRef} type="file" accept="image/*" onChange={handleUploadLogo} className="hidden" />
                    <button
                      type="button"
                      onClick={() => logoInputRef.current?.click()}
                      className="w-full h-24 rounded-xl border border-dashed border-ivory/20 hover:border-gold/50 bg-navy/50 flex flex-col items-center justify-center gap-1.5 overflow-hidden group relative transition-colors"
                    >
                      {storeLogoUrl ? (
                        <>
                          <img src={storeLogoUrl} alt="Logo" className="w-full h-full object-contain p-2" />
                          <span className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 flex items-center justify-center text-[11px] font-bold text-white transition-opacity">
                            <Upload className="w-3.5 h-3.5 mr-1" /> Cambiar
                          </span>
                        </>
                      ) : (
                        <>
                          <Upload className="w-4 h-4 text-gold" />
                          <span className="text-[11px] font-semibold text-ivory/60">Subir logo</span>
                        </>
                      )}
                    </button>
                  </div>

                  {/* Banner / Portada */}
                  <div className="sm:col-span-8 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-[11px] font-semibold text-ivory/70">Banner / Portada</label>
                      {storeBannerUrl && (
                        <button
                          type="button"
                          onClick={() => setStoreBannerUrl('')}
                          className="text-[10px] text-red-400 hover:underline font-semibold"
                        >
                          Quitar
                        </button>
                      )}
                    </div>
                    <input ref={bannerInputRef} type="file" accept="image/*" onChange={handleUploadBanner} className="hidden" />
                    <button
                      type="button"
                      onClick={() => bannerInputRef.current?.click()}
                      className="w-full h-24 rounded-xl border border-dashed border-ivory/20 hover:border-gold/50 bg-navy/50 flex flex-col items-center justify-center gap-1.5 overflow-hidden group relative transition-colors"
                    >
                      {storeBannerUrl ? (
                        <>
                          <img src={storeBannerUrl} alt="Banner" className="w-full h-full object-cover" />
                          <span className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 flex items-center justify-center text-[11px] font-bold text-white transition-opacity">
                            <Upload className="w-3.5 h-3.5 mr-1" /> Cambiar portada
                          </span>
                        </>
                      ) : (
                        <>
                          <ImageIcon className="w-4 h-4 text-gold" />
                          <span className="text-[11px] font-semibold text-ivory/60">Subir foto de portada (1280×420)</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Textos */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-ivory/70 mb-1">Descripción / bienvenida</label>
                    <input
                      type="text"
                      value={storeSubtitle}
                      onChange={(e) => setStoreSubtitle(e.target.value)}
                      placeholder="Ej: Envíos a todo el país · Retiro sin cargo"
                      className="w-full bg-navy/60 border border-ivory/15 focus:border-gold/45 rounded-xl px-3 py-2 text-xs text-ivory outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-ivory/70 mb-1">Título de destacados / ofertas</label>
                    <input
                      type="text"
                      value={storePromoTitle}
                      onChange={(e) => setStorePromoTitle(e.target.value)}
                      placeholder="Ej: Ofertas de la semana"
                      className="w-full bg-navy/60 border border-ivory/15 focus:border-gold/45 rounded-xl px-3 py-2 text-xs text-ivory outline-none"
                    />
                  </div>
                </div>

                {/* Color principal de la tienda */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[11px] font-semibold text-ivory/70">Color principal de tu tienda</label>
                    {storeAccentColor && (
                      <button
                        type="button"
                        onClick={() => setStoreAccentColor('')}
                        className="inline-flex items-center gap-1 text-[11px] text-ivory/55 hover:text-ivory"
                      >
                        <RotateCcw className="w-3 h-3" /> Usar color del sistema
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    {STORE_COLOR_PRESETS.map((p) => {
                      const active = storeAccentColor.toLowerCase() === p.hex.toLowerCase();
                      return (
                        <button
                          key={p.hex}
                          type="button"
                          onClick={() => setStoreAccentColor(p.hex)}
                          title={p.label}
                          className={`w-7 h-7 rounded-full border-2 transition-transform ${
                            active ? 'scale-110 border-white ring-2 ring-gold/60' : 'border-white/15 hover:scale-105'
                          }`}
                          style={{ backgroundColor: p.hex }}
                        />
                      );
                    })}
                    <label
                      title="Elegir otro color"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/5 hover:bg-white/10 border border-ivory/15 text-[11px] font-semibold text-ivory/80 cursor-pointer"
                    >
                      <input
                        type="color"
                        value={previewAccent}
                        onChange={(e) => setStoreAccentColor(e.target.value)}
                        className="w-4 h-4 rounded cursor-pointer bg-transparent border-0 p-0"
                      />
                      Personalizado
                    </label>
                  </div>
                </div>
              </div>

              {/* Columna derecha: Mini vista previa en vivo + Guardar */}
              <div className="lg:col-span-5 space-y-3">
                <p className="text-[11px] font-semibold text-ivory/65">Vista previa en vivo</p>
                <div className="rounded-2xl overflow-hidden border border-slate-200 bg-white text-slate-900 shadow-lg">
                  {/* Topbar simulada */}
                  <div className="px-3.5 py-2.5 border-b border-slate-200 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {storeLogoUrl ? (
                        <img src={storeLogoUrl} alt="Logo" className="w-7 h-7 rounded-lg object-cover border border-slate-200" />
                      ) : (
                        <div
                          className="w-7 h-7 rounded-lg flex items-center justify-center text-xs font-extrabold"
                          style={{ backgroundColor: previewAccent, color: previewFg }}
                        >
                          {(tenant?.name || 'T').charAt(0).toUpperCase()}
                        </div>
                      )}
                      <span className="text-xs font-extrabold truncate">{tenant?.name || 'Tu Tienda'}</span>
                    </div>
                    <span
                      className="px-2.5 py-1 rounded-lg text-[10px] font-bold"
                      style={{ backgroundColor: previewAccent, color: previewFg }}
                    >
                      Carrito (2)
                    </span>
                  </div>
                  {/* Banner simulado */}
                  {storeBannerUrl ? (
                    <div className="relative h-24">
                      <img src={storeBannerUrl} alt="Banner" className="w-full h-full object-cover" />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent flex items-end p-3">
                        <p className="text-[11px] font-semibold text-white truncate">
                          {storeSubtitle || 'Envíos a domicilio y retiro en local'}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="px-3.5 py-4 bg-slate-50 border-b border-slate-100">
                      <p className="text-xs font-bold text-slate-800">{storePromoTitle || 'Catálogo Online'}</p>
                      <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                        {storeSubtitle || 'Envíos a domicilio y retiro en local'}
                      </p>
                    </div>
                  )}
                  <div className="p-3 flex items-center justify-between gap-2 bg-white">
                    <div>
                      <p className="text-[11px] font-bold text-slate-800">Producto de ejemplo</p>
                      <p className="text-xs font-extrabold text-slate-900">$14.900</p>
                    </div>
                    <span
                      className="px-3 py-1.5 rounded-lg text-[11px] font-bold"
                      style={{ backgroundColor: previewAccent, color: previewFg }}
                    >
                      Agregar
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleSaveDesign}
                  disabled={savingBrand}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl bg-gold hover:bg-gold-light disabled:opacity-50 text-navy text-xs font-bold transition-colors"
                >
                  {savingBrand ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  Guardar diseño
                </button>
              </div>
            </div>
          )}

          {activeTab === 'integrations' && (
            <div className="space-y-4">
              {/* Vinculación oficial OAuth 1-clic (catálogo, stock, pedidos y envíos) */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="rounded-xl bg-navy/60 border border-ivory/10 p-4 flex flex-col justify-between gap-3">
                  <div>
                    <p className="text-xs font-bold text-ivory">Tiendanube</p>
                    <p className="text-[11px] text-ivory/55 mt-0.5">
                      Sincronizá stock, precios, pedidos pagados y envíos/tracking en 1 clic.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled
                    className="w-full px-3.5 py-2 rounded-xl bg-white/5 border border-ivory/10 text-ivory/35 text-xs font-semibold cursor-not-allowed"
                  >
                    Conectar con Tiendanube · Próximamente
                  </button>
                </div>

                <div className="rounded-xl bg-navy/60 border border-ivory/10 p-4 flex flex-col justify-between gap-3">
                  <div>
                    <p className="text-xs font-bold text-ivory">Mercado Libre + Mercado Envíos</p>
                    <p className="text-[11px] text-ivory/55 mt-0.5">
                      Actualizá publicaciones por SKU, recibí ventas y tracking de Mercado Envíos (Flex/Full/Colecta).
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled
                    className="w-full px-3.5 py-2 rounded-xl bg-white/5 border border-ivory/10 text-ivory/35 text-xs font-semibold cursor-not-allowed"
                  >
                    Conectar con Mercado Libre · Próximamente
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <form onSubmit={saveExternalConfig} className="space-y-2.5">
                  <p className="text-xs font-semibold text-ivory/75">Conectar plataforma externa (opcional)</p>
                  <CustomSelect
                    value={form.platform}
                    onChange={(val) => setForm({ ...form, platform: val })}
                    options={[
                      { value: 'tiendanube', label: 'Tiendanube' },
                      { value: 'mercadolibre', label: 'Mercado Libre' },
                    ]}
                    buttonClassName="!py-2 !px-3 !text-xs !bg-navy"
                  />
                  <input
                    value={form.apiKey}
                    onChange={(e) => setForm({ ...form, apiKey: e.target.value })}
                    placeholder="API Key / Token"
                    required
                    className="w-full px-3 py-2 bg-navy border border-ivory/15 rounded-xl text-xs text-ivory"
                  />
                  <input
                    value={form.storeId}
                    onChange={(e) => setForm({ ...form, storeId: e.target.value })}
                    placeholder="Store ID (opcional)"
                    className="w-full px-3 py-2 bg-navy border border-ivory/15 rounded-xl text-xs text-ivory"
                  />
                  <button
                    type="submit"
                    disabled
                    className="w-full px-4 py-2 bg-white/5 border border-ivory/10 text-ivory/35 font-semibold text-xs rounded-xl flex items-center justify-center gap-1.5 cursor-not-allowed"
                  >
                    <Plus className="w-3.5 h-3.5" /> Guardar integración · Próximamente
                  </button>
                </form>

                <div className="space-y-2">
                  {loadingExt ? null : configs.length === 0 ? (
                    <div className="bg-navy/50 border border-ivory/10 rounded-xl p-8 text-center">
                      <Globe className="w-6 h-6 text-ivory/25 mx-auto mb-1.5" />
                      <p className="text-ivory/45 text-xs">Sin integraciones externas conectadas</p>
                    </div>
                  ) : (
                    configs.map((c) => (
                      <div key={c.id} className="bg-navy/60 border border-ivory/10 rounded-xl p-3 flex items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-bold text-ivory capitalize">{c.platform}</p>
                          <p className="text-[11px] text-ivory/45">{c.storeId ? `ID: ${c.storeId}` : 'Conectada'}</p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => syncCatalog(c.id)}
                            disabled={syncing === c.id}
                            className="px-2.5 py-1.5 rounded-lg bg-gold/15 text-gold text-xs font-semibold inline-flex items-center gap-1"
                          >
                            <RefreshCw className={`w-3 h-3 ${syncing === c.id ? 'animate-spin' : ''}`} /> Sincronizar
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteConfig(c.id)}
                            className="p-1.5 rounded-lg text-red-400 hover:bg-red-500/15"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="rounded-xl bg-navy/50 border border-ivory/10 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-ivory/60">
                <span>
                  <strong className="text-ivory">Correos automatizados (Zippin / Envíopack):</strong> configuralos directamente desde la pestaña <strong>Envíos y Retiro</strong>.
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
}
