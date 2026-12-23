'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import { useParams } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import { toast } from 'sonner';
import {
  Search, ShoppingBag, Plus, Minus, X, CheckCircle2,
  MapPin, Phone, UtensilsCrossed, Percent, Send, Loader2,
  MessageCircle, Tag, Flame, Leaf, WheatOff, ChefHat, Trash2,
  Clock, Bell, Truck, PackageCheck, XCircle, Sun, Moon, QrCode,
} from 'lucide-react';
import MediaThumbnail from '@/components/ui/MediaThumbnail';
import { getCategoryBadgeClasses } from '@/lib/color-system';
import { ProductTagBadge } from '@/components/ui/ProductTagBadge';
import { computeDisplayPrice, getPublicWeightPresets } from '@/lib/weight-display';
import PublicPriceBlock from '@/components/public/PublicPriceBlock';
import type { PublicPriceEntry, PublicPriceList } from '@/lib/public-price-lists';
import { computeThemeAccentCssVars } from '@/lib/theme-accent';

interface MenuProduct {
  id: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  menuTags: string[];
  extraCategoryIds?: string[];
  isPromo?: boolean;
  featured: boolean;
  price: string;
  stock: number;
  scope?: 'INVENTORY' | 'MENU';
  isService?: boolean;
  isAvailable?: boolean;
  trackMenuStock?: boolean;
  menuStock?: number | null;
  menuLowStockThreshold?: number | null;
  allowNegativeMenuStock?: boolean;
  sellByWeight?: boolean;
  unit?: string;
  priceDisplayQty?: string | number | null;
  priceDisplayUnit?: string | null;
  modifierGroups?: Array<{
    id: string;
    name: string;
    required: boolean;
    multiSelect: boolean;
    options: Array<{ id: string; name: string; priceDelta: number }>;
  }> | null;
  categoryId: string | null;
  category: { id: string; name: string } | null;
  priceEntries?: PublicPriceEntry[];
}

function isProductSoldOut(p: MenuProduct): boolean {
  if (p.isAvailable === false) return true;
  if (p.scope === 'MENU') {
    if (p.trackMenuStock && !p.allowNegativeMenuStock && (p.menuStock ?? 0) <= 0) return true;
    return false;
  }
  if (p.scope === 'INVENTORY' && !p.isService && p.stock <= 0) return true;
  return false;
}

function getMaxOrderableQty(p: MenuProduct): number | null {
  if (p.scope === 'MENU') {
    if (p.trackMenuStock && !p.allowNegativeMenuStock) return Math.max(0, p.menuStock ?? 0);
    return null;
  }
  if (p.scope === 'INVENTORY' && !p.isService) return Math.max(0, p.stock);
  return null;
}

interface PublicPromotion {
  id: string;
  name: string;
  description: string | null;
  type: 'PERCENTAGE' | 'FIXED' | string;
  value: string;
  scope: 'ALL' | 'CATEGORY' | 'PRODUCTS' | string;
  categoryId: string | null;
  productIds: string[];
  paymentMethod?: 'CASH' | 'CARD' | 'TRANSFER' | null;
  minPurchase?: string | null;
}

interface PublicScheduleShift {
  open: string;
  close: string;
  orderClose: string;
}

interface PublicScheduleDay {
  dayKey: string;
  label: string;
  enabled: boolean;
  open: string | null;
  close: string | null;
  orderClose: string | null;
  shifts?: PublicScheduleShift[];
  isToday: boolean;
}

interface PublicMenuScheduleStatus {
  enforced: boolean;
  hasSchedule: boolean;
  isOpen: boolean;
  acceptingOrders: boolean;
  reason: 'OPEN' | 'CUTOFF' | 'CLOSED';
  cutoffMinutes: number;
  todayHours: { open: string; close: string; orderClose: string } | null;
  todayShifts?: PublicScheduleShift[];
  nextOpenLabel: string | null;
  days: PublicScheduleDay[];
}

interface MenuData {
  tenant: {
    id: string;
    name: string;
    slug: string;
    address: string | null;
    phone: string | null;
    logoUrl?: string | null;
    businessProfile?: 'RETAIL' | 'GASTRONOMY' | 'SERVICES' | 'HYBRID';
    operatesWithTables?: boolean;
    deliveryModes?: string[];
    deliveryConfig?: {
      feeMode?: 'FREE' | 'FIXED' | 'COORDINATE';
      fixedFee?: number;
      freeAbove?: number | null;
      minOrder?: number | null;
      estimatedTime?: string;
      whatsappNumber?: string;
      allowMpOnline?: boolean;
      zones?: Array<{ id: string; name: string; fee: number }>;
    } | null;
    mpConnected?: boolean;
    mpPointEnabled?: boolean;
    hasBooking?: boolean;
    menuBannerUrl?: string | null;
    menuSubtitle?: string | null;
    menuAccentColor?: string | null;
    themeAccentColor?: string | null;
    multiCurrencyEnabled?: boolean;
    publicCurrencySwitcher?: boolean;
    usdRateMode?: string | null;
    usdRateValue?: string | number | null;
    eurRateValue?: string | number | null;
    menuTheme?: 'DARK' | 'LIGHT';
    menuPromoTitle?: string | null;
  };
  categories: Array<{ id: string; name: string }>;
  products: MenuProduct[];
  promotions: PublicPromotion[];
  publicPriceLists?: PublicPriceList[];
  schedule?: PublicMenuScheduleStatus;
  canOrderOnline?: boolean;
}

function getAutoPromoForProduct(
  p: MenuProduct,
  promotions: PublicPromotion[],
): { pct: number; promoName: string; finalPrice: number; basePrice: number } | null {
  const basePrice = Number(p.price);
  let bestPct = 0;
  let bestName = '';
  for (const pr of promotions) {
    if (pr.type !== 'PERCENTAGE') continue;
    if (pr.paymentMethod) continue;
    if (pr.minPurchase && Number(pr.minPurchase) > 0) continue;
    const applies =
      pr.scope === 'ALL' ||
      (pr.scope === 'CATEGORY' && pr.categoryId === p.categoryId) ||
      (pr.scope === 'PRODUCTS' && (pr.productIds ?? []).includes(p.id));
    if (applies) {
      const val = Number(pr.value);
      if (val > bestPct && val <= 100) {
        bestPct = val;
        bestName = pr.name;
      }
    }
  }
  if (bestPct <= 0) return null;
  return {
    pct: bestPct,
    promoName: bestName,
    basePrice,
    finalPrice: Math.round(basePrice * (1 - bestPct / 100)),
  };
}

interface CartItem {
  key: string; // productId + weight + modifiers + notes para permitir el mismo plato con distintas peticiones
  productId: string;
  name: string;
  imageUrl: string | null;
  price: number;
  qty: number;
  weightQuantity?: number;
  unit?: string;
  selectedModifiers?: Array<{ groupName: string; optionName: string; priceDelta: number }>;
  notes?: string;
}

const QUICK_REQUESTS = [
  'Sin cebolla',
  'A punto / medio',
  'Bien cocido',
  'Salsa aparte',
  'Sin sal',
  'Bien frío',
];

const TAG_STYLE: Record<string, { cls: string; icon?: React.ComponentType<{ className?: string }> }> = {
  Destacado:   { cls: 'bg-gold/20 text-gold border-gold/35', icon: Tag },
  Veggie:      { cls: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30', icon: Leaf },
  'Sin TACC':  { cls: 'bg-sky-500/15 text-sky-400 border-sky-500/30', icon: WheatOff },
  Picante:     { cls: 'bg-rose-500/15 text-rose-400 border-rose-500/30', icon: Flame },
};

const formatArsBase = (n: number | string) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(Number(n));

const COUNTRY_CODES = [
  { iso: 'AR', dial: '54',  label: '🇦🇷 +54',  placeholder: '11 5544-3322', maxDigits: 10, minDigits: 10, hint: 'Sin 0 ni 15 · Ej: 11 5544-3322' },
  { iso: 'UY', dial: '598', label: '🇺🇾 +598', placeholder: '99 123 456',   maxDigits: 9,  minDigits: 8,  hint: 'Ingresá tu celular sin el 0 inicial' },
  { iso: 'CL', dial: '56',  label: '🇨🇱 +56',  placeholder: '9 1234 5678',  maxDigits: 9,  minDigits: 9,  hint: '9 dígitos · Ej: 9 1234 5678' },
  { iso: 'PY', dial: '595', label: '🇵🇾 +595', placeholder: '981 123 456',  maxDigits: 9,  minDigits: 9,  hint: 'Sin 0 inicial · Ej: 981 123 456' },
  { iso: 'BO', dial: '591', label: '🇧🇴 +591', placeholder: '7123 4567',    maxDigits: 8,  minDigits: 8,  hint: '8 dígitos · Ej: 7123 4567' },
  { iso: 'BR', dial: '55',  label: '🇧🇷 +55',  placeholder: '11 98765-4321',maxDigits: 11, minDigits: 10, hint: 'DDD + número · Ej: 11 98765-4321' },
  { iso: 'PE', dial: '51',  label: '🇵🇪 +51',  placeholder: '987 654 321',  maxDigits: 9,  minDigits: 9,  hint: '9 dígitos · Ej: 987 654 321' },
  { iso: 'CO', dial: '57',  label: '🇨🇴 +57',  placeholder: '300 123 4567', maxDigits: 10, minDigits: 10, hint: '10 dígitos · Ej: 300 123 4567' },
  { iso: 'MX', dial: '52',  label: '🇲🇽 +52',  placeholder: '55 1234 5678', maxDigits: 10, minDigits: 10, hint: '10 dígitos · Ej: 55 1234 5678' },
  { iso: 'ES', dial: '34',  label: '🇪🇸 +34',  placeholder: '612 345 678',  maxDigits: 9,  minDigits: 9,  hint: '9 dígitos · Ej: 612 345 678' },
  { iso: 'US', dial: '1',   label: '🇺🇸 +1',   placeholder: '305 555 1234', maxDigits: 10, minDigits: 10, hint: '10 dígitos · Ej: 305 555 1234' },
] as const;

function formatLocalPhone(raw: string, dial: string, maxDigits: number): string {
  let digits = raw.replace(/\D/g, '');
  if (dial === '54' && digits.startsWith('0')) digits = digits.slice(1);
  digits = digits.slice(0, maxDigits);
  if (dial === '54') {
    if (digits.length <= 2) return digits;
    if (digits.length <= 6) return `${digits.slice(0, 2)} ${digits.slice(2)}`;
    return `${digits.slice(0, 2)} ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)} ${digits.slice(3)}`;
  return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`;
}

function buildFullWhatsappNumber(dial: string, formatted: string): string | null {
  const digits = formatted.replace(/\D/g, '');
  if (!digits) return null;
  if (dial === '54') return `549${digits}`;
  return `${dial}${digits}`;
}

export default function PublicCartaPage() {
  const params = useParams();
  const slug = String(params?.slug ?? '');

  const [data, setData] = useState<MenuData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [selectedCat, setSelectedCat] = useState<string | null>(null);
  const [promoOnly, setPromoOnly] = useState<boolean>(false);
  const [publicTheme, setPublicTheme] = useState<'DARK' | 'LIGHT'>(() => {
    if (typeof window === 'undefined') return 'DARK';
    try {
      return localStorage.getItem('carta_public_theme') === 'LIGHT' ? 'LIGHT' : 'DARK';
    } catch {
      return 'DARK';
    }
  });
  const [displayCurrency, setDisplayCurrency] = useState<'ARS' | 'USD' | 'EUR'>(() => {
    if (typeof window === 'undefined') return 'ARS';
    try {
      const saved = localStorage.getItem('carta_public_currency');
      return saved === 'USD' || saved === 'EUR' ? saved : 'ARS';
    } catch {
      return 'ARS';
    }
  });
  const handleSelectCurrency = (next: 'ARS' | 'USD' | 'EUR') => {
    setDisplayCurrency(next);
    try { localStorage.setItem('carta_public_currency', next); } catch {}
  };
  const usdRateNum = data?.tenant.usdRateValue ? Number(data.tenant.usdRateValue) : 0;
  const eurRateNum = data?.tenant.eurRateValue ? Number(data.tenant.eurRateValue) : 0;
  const currencySwitcherActive = Boolean(data?.tenant.publicCurrencySwitcher && (usdRateNum > 0 || eurRateNum > 0));
  const activeCurrency: 'ARS' | 'USD' | 'EUR' =
    !currencySwitcherActive
      ? 'ARS'
      : displayCurrency === 'USD' && usdRateNum > 0
        ? 'USD'
        : displayCurrency === 'EUR' && eurRateNum > 0
          ? 'EUR'
          : 'ARS';
  const fmtARS = (n: number | string) => {
    const arsVal = Number(n) || 0;
    if (activeCurrency === 'USD' && usdRateNum > 0) {
      const usd = arsVal / usdRateNum;
      return `US$ ${usd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    }
    if (activeCurrency === 'EUR' && eurRateNum > 0) {
      const eur = arsVal / eurRateNum;
      return `€ ${eur.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    }
    return formatArsBase(arsVal);
  };
  const [cart, setCart] = useState<CartItem[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [hoursModalOpen, setHoursModalOpen] = useState(false);

  // Dish detail modal (for photos + custom requests + weight + modifiers per dish)
  const [selectedDish, setSelectedDish] = useState<MenuProduct | null>(null);
  const [dishQty, setDishQty] = useState(1);
  const [dishWeight, setDishWeight] = useState('0.250');
  const [dishModifiers, setDishModifiers] = useState<Record<string, string[]>>({});
  const [dishNotes, setDishNotes] = useState('');

  // Checkout state
  const [orderType, setOrderType] = useState<'TABLE' | 'TAKEAWAY' | 'DELIVERY'>('TABLE');
  const [tableNumber, setTableNumber] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [phoneDial, setPhoneDial] = useState<string>('54');
  const [customerPhone, setCustomerPhone] = useState('');
  const selectedCountry = COUNTRY_CODES.find((c) => c.dial === phoneDial) ?? COUNTRY_CODES[0];
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [deliveryFloor, setDeliveryFloor] = useState('');
  const [deliveryZone, setDeliveryZone] = useState('');
  const [deliveryNotes, setDeliveryNotes] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'WHATSAPP' | 'MERCADOPAGO'>('WHATSAPP');
  const [mpQrModal, setMpQrModal] = useState<{
    orderId: string;
    orderNumber: number;
    qrData: string;
    amount: number;
    status: 'PENDING' | 'APPROVED';
    error?: string;
  } | null>(null);
  const [orderNotes, setOrderNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Live order tracking state (persisted in localStorage per slug)
  interface TrackedOrder {
    claimToken: string;
    orderNumber: number;
    total: number;
    tableNumber: string | null;
    orderType: 'TABLE' | 'TAKEAWAY' | 'DELIVERY';
    status: 'PENDING' | 'PREPARING' | 'READY' | 'DELIVERED' | 'CANCELLED';
    deliveryAddress?: string | null;
    hasWhatsapp?: boolean;
  }
  const [activeOrder, setActiveOrder] = useState<TrackedOrder | null>(null);
  const [trackerOpen, setTrackerOpen] = useState(false);
  const prevStatusRef = useRef<string | null>(null);

  const playReadyChime = () => {
    try {
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        navigator.vibrate([200, 100, 200]);
      }
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;
      [660, 880].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.16);
        gain.gain.setValueAtTime(0.001, now + idx * 0.16);
        gain.gain.exponentialRampToValueAtTime(0.18, now + idx * 0.16 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.16 + 0.28);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.16);
        osc.stop(now + idx * 0.16 + 0.3);
      });
    } catch { /* ignore autoplay restrictions */ }
  };

  // Restaurar pedido activo si el cliente cerró y volvió a abrir la Carta QR
  useEffect(() => {
    if (!slug) return;
    try {
      const saved = localStorage.getItem(`carta_active_order_${slug}`);
      if (saved) {
        const parsed = JSON.parse(saved) as TrackedOrder;
        if (parsed?.claimToken && parsed.status !== 'DELIVERED' && parsed.status !== 'CANCELLED') {
          setActiveOrder(parsed);
          prevStatusRef.current = parsed.status;
        }
      }
    } catch { /* ignore */ }
  }, [slug]);

  // Polling cada 5 segundos para actualizar el estado del pedido en vivo
  useEffect(() => {
    if (!activeOrder?.claimToken) return;
    if (activeOrder.status === 'DELIVERED' || activeOrder.status === 'CANCELLED') return;

    const apiBase = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api').replace(/\/+$/, '');
    let cancelled = false;

    const pollStatus = async () => {
      try {
        const res = await fetch(`${apiBase}/menu/public/track/${encodeURIComponent(activeOrder.claimToken)}`);
        if (!res.ok) return;
        const json = await res.json();
        if (cancelled) return;
        setActiveOrder((prev) => {
          if (!prev) return prev;
          const nextStatus = json.status as TrackedOrder['status'];
          if (prevStatusRef.current && prevStatusRef.current !== 'READY' && nextStatus === 'READY') {
            playReadyChime();
          }
          prevStatusRef.current = nextStatus;
          const updated: TrackedOrder = {
            ...prev,
            status: nextStatus,
            deliveryAddress: json.deliveryAddress ?? prev.deliveryAddress,
          };
          try {
            if (nextStatus === 'DELIVERED' || nextStatus === 'CANCELLED') {
              localStorage.removeItem(`carta_active_order_${slug}`);
            } else {
              localStorage.setItem(`carta_active_order_${slug}`, JSON.stringify(updated));
            }
          } catch { /* ignore */ }
          return updated;
        });
      } catch { /* ignore network hiccups */ }
    };

    pollStatus();
    const timer = setInterval(pollStatus, 5000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [activeOrder?.claimToken, activeOrder?.status, slug]);

  useEffect(() => {
    try {
      const qs = new URLSearchParams(window.location.search);
      const m = qs.get('mesa')?.trim();
      if (m) { setTableNumber(m); setOrderType('TABLE'); }
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    if (!slug) return;
    const apiBase = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api').replace(/\/+$/, '');
    fetch(`${apiBase}/menu/public/${encodeURIComponent(slug)}`)
      .then(async (r) => {
        if (!r.ok) throw new Error('Carta no disponible');
        return r.json();
      })
      .then((json: MenuData) => {
        setData(json);
        const operatesWithTables = json.tenant.operatesWithTables !== false;
        const rawModes =
          json.tenant.deliveryModes && json.tenant.deliveryModes.length > 0
            ? json.tenant.deliveryModes
            : ['TABLE', 'TAKEAWAY', 'DELIVERY'];
        const allowed = rawModes.filter((m) => (operatesWithTables ? true : m !== 'TABLE')) as Array<'TABLE' | 'TAKEAWAY' | 'DELIVERY'>;
        const firstAllowed = allowed[0] ?? 'TAKEAWAY';
        setOrderType((prev) => (allowed.includes(prev) ? prev : firstAllowed));
        if (!operatesWithTables) setTableNumber('');
      })
      .catch(() => setError('No encontramos esta carta digital.'))
      .finally(() => setLoading(false));
  }, [slug]);

  const operatesWithTables = data?.tenant.operatesWithTables !== false;
  const schedule = data?.schedule;
  const canOrderOnline = data?.canOrderOnline !== false;
  const ordersBlocked = !canOrderOnline || Boolean(schedule?.enforced && !schedule.acceptingOrders);
  const isClosedAcceptingOrders = Boolean(
    canOrderOnline && schedule?.hasSchedule && !schedule.enforced && !schedule.isOpen,
  );
  const availableDeliveryModes = useMemo(() => {
    const raw =
      data?.tenant.deliveryModes && data.tenant.deliveryModes.length > 0
        ? data.tenant.deliveryModes
        : ['TABLE', 'TAKEAWAY', 'DELIVERY'];
    const filtered = raw.filter((m) => (operatesWithTables ? true : m !== 'TABLE'));
    return (filtered.length > 0 ? filtered : ['TAKEAWAY']) as Array<'TABLE' | 'TAKEAWAY' | 'DELIVERY'>;
  }, [data?.tenant.deliveryModes, operatesWithTables]);

  const DELIVERY_LABELS: Record<'TABLE' | 'TAKEAWAY' | 'DELIVERY', string> = {
    TABLE: 'En mesa',
    TAKEAWAY: 'Retiro',
    DELIVERY: 'Delivery',
  };

  // Sincronizar tema Claro/Oscuro elegido por el cliente en la Carta Pública
  useEffect(() => {
    const html = document.documentElement;
    const prevWasLight = html.classList.contains('light');
    if (publicTheme === 'LIGHT') {
      html.classList.add('light');
    } else {
      html.classList.remove('light');
    }
    try {
      localStorage.setItem('carta_public_theme', publicTheme);
    } catch { /* ignore */ }
    return () => {
      if (prevWasLight) html.classList.add('light');
      else html.classList.remove('light');
    };
  }, [publicTheme]);

  const promoProducts = useMemo(
    () => (data?.products ?? []).filter((p) => Boolean(p.isPromo || p.featured)),
    [data],
  );
  const promoTitle = data?.tenant.menuPromoTitle?.trim() || 'Promociones';

  const filteredProducts = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    const catRank = new Map(data.categories.map((c, idx) => [c.id, idx]));
    return data.products
      .filter((p) => {
        if (promoOnly && !(p.isPromo || p.featured)) return false;
        if (selectedCat) {
          const productCatIds = [p.categoryId, ...(p.extraCategoryIds ?? [])].filter((id): id is string => Boolean(id));
          if (!productCatIds.includes(selectedCat)) return false;
        }
        const matchQ =
          !q ||
          p.name.toLowerCase().includes(q) ||
          (p.description?.toLowerCase().includes(q) ?? false) ||
          (p.menuTags ?? []).some((t) => t.toLowerCase().includes(q));
        return matchQ;
      })
      .sort((a, b) => {
        const ra = (a.categoryId ? catRank.get(a.categoryId) : undefined) ?? Number.MAX_SAFE_INTEGER;
        const rb = (b.categoryId ? catRank.get(b.categoryId) : undefined) ?? Number.MAX_SAFE_INTEGER;
        return ra - rb;
      });
  }, [data, search, selectedCat, promoOnly]);

  const selectCategoryFilter = (catId: string) => {
    setPromoOnly(false);
    setSelectedCat((prev) => (prev === catId ? null : catId));
  };

  const openDish = (p: MenuProduct) => {
    if (isProductSoldOut(p)) return;
    setSelectedDish(p);
    setDishQty(1);
    setDishWeight('0.250');
    setDishModifiers({});
    setDishNotes('');
  };

  const addDishToCart = () => {
    if (!selectedDish || ordersBlocked) return;
    const isWeighted = Boolean(selectedDish.sellByWeight);
    const weightNum = isWeighted ? parseFloat(dishWeight.replace(',', '.')) : undefined;
    if (isWeighted && (!weightNum || Number.isNaN(weightNum) || weightNum <= 0)) {
      toast.warning(`Ingresá una cantidad válida en ${selectedDish.unit || 'kg'}`);
      return;
    }

    const groups = Array.isArray(selectedDish.modifierGroups) ? selectedDish.modifierGroups : [];
    const missingRequired = groups.some((g) => g.required && (dishModifiers[g.id]?.length ?? 0) === 0);
    if (missingRequired) {
      toast.warning('Completá las opciones obligatorias antes de agregar');
      return;
    }

    const chosenMods: Array<{ groupName: string; optionName: string; priceDelta: number }> = [];
    for (const g of groups) {
      const ids = dishModifiers[g.id] ?? [];
      for (const o of g.options ?? []) {
        if (ids.includes(o.id) && o.name.trim()) {
          chosenMods.push({ groupName: g.name, optionName: o.name, priceDelta: Number(o.priceDelta) || 0 });
        }
      }
    }

    const maxQty = getMaxOrderableQty(selectedDish);
    const currentInCart = cart.filter((c) => c.productId === selectedDish.id).reduce((s, c) => s + c.qty, 0);
    if (!isWeighted && maxQty !== null && currentInCart + dishQty > maxQty) {
      toast.warning(`Solo quedan ${Math.max(0, maxQty - currentInCart)} unidad(es) disponibles de "${selectedDish.name}".`);
      return;
    }
    const cleanNotes = dishNotes.trim() || undefined;
    const modKey = chosenMods.map((m) => `${m.groupName}:${m.optionName}`).sort().join('|');
    const key = `${selectedDish.id}::${weightNum ?? ''}::${modKey}::${cleanNotes ?? ''}`;
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.key === key);
      if (idx >= 0) {
        return prev.map((i, k) => (k === idx ? { ...i, qty: i.qty + (isWeighted ? 1 : dishQty) } : i));
      }
      const promoInfo = getAutoPromoForProduct(selectedDish, data?.promotions ?? []);
      const baseUnit = promoInfo ? promoInfo.finalPrice : Number(selectedDish.price);
      const modDelta = chosenMods.reduce((s, m) => s + m.priceDelta, 0);
      const unitWithMods = baseUnit + modDelta;
      const linePrice = isWeighted && weightNum ? Math.round(unitWithMods * weightNum) : unitWithMods;
      const modLabel = chosenMods.length > 0 ? ` (${chosenMods.map((m) => m.optionName).join(', ')})` : '';
      const displayName = isWeighted && weightNum
        ? `${selectedDish.name} (${weightNum} ${selectedDish.unit || 'kg'})${modLabel}`
        : `${selectedDish.name}${modLabel}`;
      return [
        ...prev,
        {
          key,
          productId: selectedDish.id,
          name: displayName,
          imageUrl: selectedDish.imageUrl,
          price: linePrice,
          qty: isWeighted ? 1 : dishQty,
          weightQuantity: weightNum,
          unit: selectedDish.unit,
          selectedModifiers: chosenMods.length > 0 ? chosenMods : undefined,
          notes: cleanNotes,
        },
      ];
    });
    setSelectedDish(null);
  };

  const updateCartQty = (key: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((i) => (i.key === key ? { ...i, qty: i.qty + delta } : i))
        .filter((i) => i.qty > 0),
    );
  };

  const appendQuickChip = (chip: string) => {
    setDishNotes((prev) => {
      if (!prev.trim()) return chip;
      if (prev.toLowerCase().includes(chip.toLowerCase())) return prev;
      return `${prev.trim()}, ${chip}`;
    });
  };

  const totalItems = cart.reduce((s, i) => s + i.qty, 0);
  const totalAmount = cart.reduce((s, i) => s + i.price * i.qty, 0);

  // Polling de pago QR Mercado Pago en Tienda / Carta Online
  useEffect(() => {
    if (!mpQrModal || mpQrModal.status === 'APPROVED' || !mpQrModal.qrData) return;
    let cancelled = false;
    const apiBase = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api').replace(/\/+$/, '');
    const checkStatus = async () => {
      try {
        const res = await fetch(`${apiBase}/menu/public/${encodeURIComponent(slug)}/orders/${encodeURIComponent(mpQrModal.orderId)}/mp-status`);
        if (!res.ok || cancelled) return;
        const json = await res.json();
        if (json.status === 'APPROVED') {
          setMpQrModal((prev) => (prev ? { ...prev, status: 'APPROVED' } : null));
        }
      } catch { /* ignore */ }
    };
    const timer = setInterval(checkStatus, 4000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [mpQrModal?.orderId, mpQrModal?.status, mpQrModal?.qrData, slug]);

  const isRetailStore = data?.tenant.businessProfile === 'RETAIL';

  // Si un comercio de tipo Servicios es abierto por /tienda/[slug] o /carta/[slug], redirigir a su agenda de turnos /reservas/[slug]
  useEffect(() => {
    if (data?.tenant.businessProfile === 'SERVICES' && slug) {
      window.location.replace(`/reservas/${encodeURIComponent(slug)}`);
    }
  }, [data?.tenant.businessProfile, slug]);
  const deliveryCfg = data?.tenant.deliveryConfig ?? null;
  const deliveryZones = Array.isArray(deliveryCfg?.zones) ? deliveryCfg!.zones : [];
  const mpOnlineAvailable = Boolean(data?.tenant.mpConnected && deliveryCfg?.allowMpOnline !== false);

  const computedDeliveryFee = useMemo(() => {
    if (orderType !== 'DELIVERY' || !deliveryCfg) return 0;
    if (deliveryCfg.freeAbove && deliveryCfg.freeAbove > 0 && totalAmount >= deliveryCfg.freeAbove) {
      return 0;
    }
    if (deliveryZone && deliveryZones.length > 0) {
      const match = deliveryZones.find((z) => z.name.toLowerCase() === deliveryZone.trim().toLowerCase());
      if (match) return Number(match.fee || 0);
    }
    if (deliveryCfg.feeMode === 'FIXED') return Number(deliveryCfg.fixedFee || 0);
    return 0;
  }, [orderType, deliveryCfg, deliveryZone, deliveryZones, totalAmount]);

  const finalCheckoutTotal = totalAmount + computedDeliveryFee;
  const belowMinDeliveryOrder = Boolean(
    orderType === 'DELIVERY' && deliveryCfg?.minOrder && deliveryCfg.minOrder > 0 && totalAmount < deliveryCfg.minOrder,
  );
  const remainingForFreeDelivery =
    orderType === 'DELIVERY' && deliveryCfg?.freeAbove && deliveryCfg.freeAbove > 0 && totalAmount < deliveryCfg.freeAbove
      ? deliveryCfg.freeAbove - totalAmount
      : 0;

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cart.length === 0) return;
    if (ordersBlocked) {
      toast.warning('En este momento el local no está aceptando pedidos online.');
      return;
    }
    if (customerName.trim().length < 2) {
      toast.warning('Ingresá tu nombre para enviar el pedido');
      return;
    }
    if (orderType === 'TABLE' && !tableNumber.trim()) {
      toast.warning('Indicá tu número de mesa');
      return;
    }
    const phoneDigits = customerPhone.replace(/\D/g, '');
    if ((orderType === 'TAKEAWAY' || orderType === 'DELIVERY') && (phoneDigits.length < selectedCountry.minDigits || phoneDigits.length > selectedCountry.maxDigits)) {
      toast.warning(
        selectedCountry.dial === '54'
          ? 'Ingresá tu celular de 10 dígitos sin 0 ni 15 (ej: 11 5544-3322) para avisarte por WhatsApp cuando esté listo.'
          : `Ingresá un número de WhatsApp válido (${selectedCountry.minDigits} dígitos) para avisarte cuando esté listo.`,
      );
      return;
    }
    if (orderType === 'DELIVERY' && !deliveryAddress.trim()) {
      toast.warning('Indicá la calle y altura de entrega para el envío a domicilio');
      return;
    }
    if (orderType === 'DELIVERY' && deliveryZones.length > 0 && !deliveryZone.trim()) {
      toast.warning('Elegí tu zona o barrio de entrega');
      return;
    }
    if (belowMinDeliveryOrder && deliveryCfg?.minOrder) {
      toast.warning(`El monto mínimo para envío a domicilio es ${fmtARS(deliveryCfg.minOrder)}`);
      return;
    }

    const combinedAddress = [deliveryAddress.trim(), deliveryFloor.trim()].filter(Boolean).join(' · ');

    setSubmitting(true);
    try {
      const apiBase = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api').replace(/\/+$/, '');
      const res = await fetch(`${apiBase}/menu/public/${encodeURIComponent(slug)}/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderType,
          tableNumber: orderType === 'TABLE' ? tableNumber.trim() : null,
          customerName: customerName.trim() || null,
          customerPhone: buildFullWhatsappNumber(phoneDial, customerPhone),
          deliveryAddress: orderType === 'DELIVERY' ? combinedAddress : null,
          deliveryZone: orderType === 'DELIVERY' && deliveryZone.trim() ? deliveryZone.trim() : null,
          deliveryNotes: orderType === 'DELIVERY' && deliveryNotes.trim() ? deliveryNotes.trim() : null,
          paymentMethod: mpOnlineAvailable ? paymentMethod : 'WHATSAPP',
          notes: orderNotes.trim() || null,
          items: cart.map((i) => ({
            productId: i.productId,
            quantity: i.qty,
            ...(i.weightQuantity ? { weightQuantity: i.weightQuantity } : {}),
            ...(i.selectedModifiers && i.selectedModifiers.length > 0 ? { selectedModifiers: i.selectedModifiers } : {}),
            notes: i.notes,
          })),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Error al enviar pedido');

      const tracked: TrackedOrder = {
        claimToken: json.claimToken,
        orderNumber: json.orderNumber,
        total: Number(json.total),
        tableNumber: json.tableNumber ?? null,
        orderType: (json.orderType ?? orderType) as TrackedOrder['orderType'],
        status: (json.status ?? 'PENDING') as TrackedOrder['status'],
        deliveryAddress: json.deliveryAddress ?? null,
        hasWhatsapp: phoneDigits.length >= selectedCountry.minDigits,
      };
      prevStatusRef.current = tracked.status;
      setActiveOrder(tracked);
      try {
        localStorage.setItem(`carta_active_order_${slug}`, JSON.stringify(tracked));
      } catch { /* ignore */ }
      setCart([]);
      setOrderNotes('');
      setDrawerOpen(false);
      if (json.mpQr && (json.mpQr.qrData || json.mpQr.error)) {
        setMpQrModal({
          orderId: json.id,
          orderNumber: json.orderNumber,
          qrData: json.mpQr.qrData || '',
          amount: Number(json.total),
          status: 'PENDING',
          error: json.mpQr.error,
        });
      } else {
        setTrackerOpen(true);
      }
    } catch (err: any) {
      toast.error(err?.message || 'No se pudo enviar el pedido');
    } finally {
      setSubmitting(false);
    }
  };

  const resolvedAccentHex = data?.tenant.themeAccentColor || data?.tenant.menuAccentColor || null;
  const publicAccentStyle = useMemo(
    () => computeThemeAccentCssVars(resolvedAccentHex, publicTheme === 'LIGHT') as React.CSSProperties,
    [resolvedAccentHex, publicTheme],
  );

  if (loading) {
    return (
      <div className="min-h-screen bg-navy flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-gold" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-navy flex flex-col items-center justify-center p-6 text-center">
        <UtensilsCrossed className="w-12 h-12 text-gold/40 mb-3" />
        <h1 className="text-lg font-bold text-ivory">{error ?? 'Carta no encontrada'}</h1>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-navy text-ivory pb-32" style={publicAccentStyle}>
      {/* Switcher superior Tienda | Reservar turno cuando el comercio tiene ambos canales activos */}
      {data.tenant.hasBooking && (
        <div className="bg-navy-light/95 border-b border-ivory/10">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-2 flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-ivory/75 truncate">{data.tenant.name}</span>
            <div className="inline-flex p-0.5 rounded-xl bg-navy border border-ivory/15 text-xs font-bold">
              <span className="px-3 py-1 rounded-lg bg-gold text-navy">Tienda</span>
              <a
                href={`/reservas/${encodeURIComponent(slug)}`}
                className="px-3 py-1 rounded-lg text-ivory/70 hover:text-ivory transition-colors"
              >
                Reservar turno
              </a>
            </div>
          </div>
        </div>
      )}
      {/* ── HERO DEL LOCAL (con foto de portada personalizable) ── */}
      <div className="relative overflow-hidden bg-gradient-to-br from-navy-light via-navy to-navy-muted border-b border-ivory/10">
        {data.tenant.menuBannerUrl ? (
          <>
            <img
              src={data.tenant.menuBannerUrl}
              alt={data.tenant.name}
              className="absolute inset-0 w-full h-full object-cover"
            />
            <div
              aria-hidden
              className="absolute inset-0 bg-gradient-to-t from-navy via-navy/75 to-navy/35"
            />
          </>
        ) : (
          <div aria-hidden className="pointer-events-none absolute -top-24 right-0 w-80 h-80 rounded-full bg-gold/15 blur-[100px]" />
        )}
        <div
          className={`relative max-w-6xl mx-auto px-4 sm:px-6 ${
            data.tenant.menuBannerUrl ? 'pt-20 sm:pt-28 pb-7' : 'pt-8 pb-6'
          }`}
        >
          <div className="flex items-end justify-between gap-4">
            <div>
              <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-ivory drop-shadow">
                {data.tenant.name}
              </h1>
              {data.tenant.menuSubtitle && (
                <p className="text-xs sm:text-sm text-ivory/80 mt-1.5 max-w-xl leading-relaxed">
                  {data.tenant.menuSubtitle}
                </p>
              )}
              <div className="flex items-center gap-4 text-xs text-ivory/75 mt-2.5 flex-wrap">
                {data.tenant.address && (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5" style={{ color: resolvedAccentHex || '#efba34' }} /> {data.tenant.address}
                  </span>
                )}
                {data.tenant.phone && (
                  <span className="inline-flex items-center gap-1">
                    <Phone className="w-3.5 h-3.5" style={{ color: resolvedAccentHex || '#efba34' }} /> {data.tenant.phone}
                  </span>
                )}
                {schedule?.hasSchedule && (
                  <button
                    type="button"
                    onClick={() => setHoursModalOpen(true)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-semibold transition-colors ${
                      ordersBlocked
                        ? 'bg-amber-500/15 border-amber-400/35 text-amber-200 hover:bg-amber-500/25'
                        : 'bg-white/10 border-white/15 text-ivory hover:bg-white/15'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        ordersBlocked ? 'bg-amber-400' : 'bg-emerald-400'
                      }`}
                    />
                    <Clock className="w-3 h-3 opacity-80" />
                    <span>
                      {schedule.todayShifts && schedule.todayShifts.length > 0
                        ? `Pedidos hoy: ${schedule.todayShifts.map((s) => `${s.open}–${s.orderClose}`).join(' · ')}`
                        : schedule.todayHours
                          ? `Pedidos hoy: ${schedule.todayHours.open} a ${schedule.todayHours.orderClose}`
                          : 'Hoy cerrado'}
                    </span>
                    <span className="underline opacity-75 ml-0.5">Ver horarios</span>
                  </button>
                )}
              </div>
            </div>
            {operatesWithTables && tableNumber && (
              <div
                className="px-4 py-2 rounded-2xl text-navy font-extrabold text-sm shadow-lg flex-shrink-0 text-center"
                style={{ backgroundColor: resolvedAccentHex || '#efba34' }}
              >
                <span className="block text-[9px] uppercase tracking-wider opacity-75 leading-none">Mesa</span>
                <span className="text-lg leading-tight">{tableNumber}</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── BARRA STICKY DE BÚSQUEDA Y CATEGORÍAS ── */}
      <div className="sticky top-0 z-30 bg-navy/95 backdrop-blur-xl border-b border-ivory/10">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 space-y-2.5">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-ivory/40 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar productos, platos, bebidas..."
                className="w-full bg-navy-light border border-ivory/15 focus:border-gold rounded-xl pl-10 pr-4 py-2.5 text-sm text-ivory placeholder-ivory/40 outline-none"
              />
            </div>
            {currencySwitcherActive && (
              <div
                className="inline-flex items-center p-1 rounded-xl bg-navy-light border border-ivory/15 shrink-0"
                role="group"
                aria-label="Seleccionar moneda de visualización"
              >
                {(['ARS', ...(usdRateNum > 0 ? ['USD'] : []), ...(eurRateNum > 0 ? ['EUR'] : [])] as Array<'ARS' | 'USD' | 'EUR'>).map((cur) => (
                  <button
                    key={cur}
                    type="button"
                    onClick={() => handleSelectCurrency(cur)}
                    className={`px-2 py-1.5 rounded-lg text-[11px] font-extrabold transition-all ${
                      activeCurrency === cur
                        ? 'bg-gold text-navy shadow-sm'
                        : 'text-ivory/65 hover:text-ivory'
                    }`}
                  >
                    {cur}
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              onClick={() => setPublicTheme((t) => (t === 'DARK' ? 'LIGHT' : 'DARK'))}
              title={publicTheme === 'DARK' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
              aria-label={publicTheme === 'DARK' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
              className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-navy-light border border-ivory/15 hover:border-gold/50 text-xs font-bold text-ivory/80 hover:text-gold transition-colors shrink-0"
            >
              {publicTheme === 'DARK' ? (
                <>
                  <Sun className="w-4 h-4 text-gold" />
                  <span className="hidden sm:inline">Claro</span>
                </>
              ) : (
                <>
                  <Moon className="w-4 h-4 text-gold" />
                  <span className="hidden sm:inline">Oscuro</span>
                </>
              )}
            </button>
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
            <button
              type="button"
              onClick={() => { setSelectedCat(null); setPromoOnly(false); }}
              className={`px-4 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-all ${
                !selectedCat && !promoOnly
                  ? 'bg-gold text-navy shadow-md shadow-gold/20'
                  : 'bg-navy-light border border-ivory/10 text-ivory/70 hover:text-ivory'
              }`}
            >
              Toda la carta
            </button>
            {promoProducts.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setSelectedCat(null);
                  setPromoOnly((v) => !v);
                }}
                className={`px-4 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-all inline-flex items-center gap-1.5 ${
                  promoOnly
                    ? 'bg-gold text-navy shadow-md shadow-gold/20'
                    : 'bg-gold/15 border border-gold/35 text-gold hover:bg-gold/25'
                }`}
              >
                <Percent className="w-3 h-3" />
                {promoTitle}
              </button>
            )}
            {data.categories
              .filter((c) => c.name.trim().toLowerCase() !== promoTitle.trim().toLowerCase())
              .map((c) => {
              const isSelected = selectedCat === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => selectCategoryFilter(c.id)}
                  className={`px-4 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-all ${
                    isSelected
                      ? 'bg-gold text-navy shadow-md shadow-gold/20'
                      : 'bg-navy-light border border-ivory/10 text-ivory/70 hover:text-ivory'
                  }`}
                >
                  {c.name}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 pt-6 space-y-8">
        {/* ── AVISO DE HORARIO DE FUNCIONAMIENTO / CORTE DE PEDIDOS ── */}
        {isClosedAcceptingOrders && schedule && (
          <div className="rounded-2xl bg-amber-500/10 border border-amber-400/30 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <Clock className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-semibold text-amber-200">
                  El local está cerrado en este momento
                </p>
                <p className="text-xs text-ivory/70 mt-0.5">
                  Podés dejar tu pedido ahora y será tratado cuando abramos
                  {schedule.nextOpenLabel ? ` (${schedule.nextOpenLabel})` : ''}.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setHoursModalOpen(true)}
              className="px-3 py-1.5 rounded-xl bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/30 text-xs font-semibold text-amber-200 transition-colors shrink-0"
            >
              Ver horarios
            </button>
          </div>
        )}
        {canOrderOnline && ordersBlocked && schedule && (
          <div className="rounded-2xl bg-amber-500/10 border border-amber-400/35 px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-amber-500/20 flex items-center justify-center shrink-0 mt-0.5">
                <Clock className="w-4 h-4 text-amber-300" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-amber-200">
                  {schedule.reason === 'CUTOFF'
                    ? 'Ya cerramos la recepción de pedidos por hoy'
                    : 'El local se encuentra cerrado en este momento'}
                </p>
                <p className="text-xs text-ivory/75 mt-0.5">
                  {schedule.reason === 'CUTOFF' && schedule.todayHours
                    ? `Recibimos pedidos hasta las ${schedule.todayHours.orderClose} (${schedule.cutoffMinutes} min antes del cierre). Podés seguir mirando la carta.`
                    : `Podés recorrer nuestra carta libremente.${schedule.nextOpenLabel ? ` Próxima apertura: ${schedule.nextOpenLabel}.` : ''}`}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setHoursModalOpen(true)}
              className="px-3.5 py-2 rounded-xl bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/35 text-xs font-bold text-amber-200 transition-colors shrink-0"
            >
              Ver horarios
            </button>
          </div>
        )}

        {/* ── PROMOCIONES VIGENTES ── */}
        {data.promotions.length > 0 && (
          <div className="flex gap-3 overflow-x-auto pb-1">
            {data.promotions.map((p) => {
              const catName = data.categories.find((c) => c.id === p.categoryId)?.name;
              const scopeText =
                p.scope === 'ALL'
                  ? 'En toda la carta'
                  : p.scope === 'CATEGORY'
                    ? `En ${catName ?? 'categoría seleccionada'}`
                    : `En ${p.productIds?.length ?? 0} plato(s) seleccionados`;
              const pmText =
                p.paymentMethod === 'CASH'
                  ? ' · Solo efectivo'
                  : p.paymentMethod === 'CARD'
                    ? ' · Solo tarjeta'
                    : p.paymentMethod === 'TRANSFER'
                      ? ' · Solo transferencia'
                      : '';
              const minText = p.minPurchase && Number(p.minPurchase) > 0 ? ` · Mín. ${fmtARS(p.minPurchase)}` : '';
              const badgeText = p.type === 'PERCENTAGE' ? `${Number(p.value)}% OFF` : `-${fmtARS(p.value)}`;
              const isAutoApplied = p.type === 'PERCENTAGE' && !p.paymentMethod && (!p.minPurchase || Number(p.minPurchase) <= 0);
              return (
                <div
                  key={p.id}
                  className="flex-shrink-0 px-4 py-3 rounded-2xl bg-gradient-to-r from-gold/15 to-amber-500/10 border border-gold/30 flex items-center gap-3"
                >
                  <div className="px-2.5 py-1.5 rounded-xl bg-gold text-navy flex items-center justify-center flex-shrink-0 text-xs font-extrabold whitespace-nowrap">
                    {badgeText}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="text-xs font-extrabold text-ivory">{p.name}</p>
                      {isAutoApplied && (
                        <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                          Aplicado en precios
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-ivory/65 mt-0.5">
                      {scopeText}{pmText}{minText}{p.description ? ` — ${p.description}` : ''}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* ── SECCIÓN ESPECIAL PROMOCIONES ARRIBA DEL TODO (solo si existen productos marcados como promoción) ── */}
        {promoProducts.length > 0 && !selectedCat && !promoOnly && !search && (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-extrabold uppercase tracking-wider text-gold flex items-center gap-1.5">
                <Percent className="w-4 h-4" /> {promoTitle}
              </h2>
              <span className="text-xs text-ivory/45">{promoProducts.length} {promoProducts.length === 1 ? 'opción' : 'opciones'}</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {promoProducts.map((p) => {
                const qtyInCart = cart.filter((c) => c.productId === p.id).reduce((s, c) => s + c.qty, 0);
                const soldOut = isProductSoldOut(p);
                return (
                  <motion.button
                    key={`promo-${p.id}`}
                    type="button"
                    disabled={soldOut}
                    whileHover={soldOut ? undefined : { y: -2 }}
                    whileTap={soldOut ? undefined : { scale: 0.985 }}
                    onClick={() => openDish(p)}
                    className={`group text-left rounded-2xl bg-navy-light border p-3.5 flex gap-3.5 items-stretch transition-all shadow-sm ${
                      soldOut
                        ? 'border-ivory/10 opacity-55 grayscale cursor-not-allowed'
                        : 'border-gold/35 hover:border-gold'
                    }`}
                  >
                    <div className="flex-1 min-w-0 flex flex-col justify-between py-0.5">
                      <div>
                        <div className="flex items-center gap-1.5 flex-wrap mb-1">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-gold text-navy text-[9px] font-extrabold uppercase tracking-wide">
                            {promoTitle}
                          </span>
                          {p.category && (
                            <span className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[9px] font-bold uppercase tracking-wider border ${getCategoryBadgeClasses(p.category.name)}`}>
                              {p.category.name}
                            </span>
                          )}
                          {(p.extraCategoryIds ?? [])
                            .filter((cid) => cid !== p.categoryId)
                            .map((cid) => data.categories.find((c) => c.id === cid))
                            .filter((c): c is { id: string; name: string } => Boolean(c && c.name.trim().toLowerCase() !== promoTitle.trim().toLowerCase()))
                            .map((cat) => (
                              <span key={cat.id} className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[9px] font-bold uppercase tracking-wider border ${getCategoryBadgeClasses(cat.name)}`}>
                                {cat.name}
                              </span>
                            ))}
                          {(p.menuTags ?? []).map((tag) => (
                            <ProductTagBadge key={tag} tag={tag} size="xs" />
                          ))}
                        </div>
                        <h3 className="text-sm font-bold leading-snug text-ivory group-hover:text-gold transition-colors">
                          {p.name}
                        </h3>
                        {p.description && (
                          <p className="text-xs text-ivory/55 mt-1 line-clamp-2 leading-relaxed">
                            {p.description}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center justify-between mt-3">
                        {(() => {
                          const dp = p.sellByWeight
                            ? computeDisplayPrice(p.price, p.unit, p.priceDisplayQty, p.priceDisplayUnit)
                            : null;
                          return (
                            <div>
                              {!p.sellByWeight && (data?.publicPriceLists?.length ?? 0) > 0 ? (
                                <PublicPriceBlock
                                  basePrice={Number(p.price)}
                                  publicPriceLists={data?.publicPriceLists}
                                  priceEntries={p.priceEntries}
                                  dark={data?.tenant?.menuTheme !== 'LIGHT'}
                                  priceClassName="text-base font-extrabold text-gold tabular-nums"
                                />
                              ) : (
                                <>
                                  <span className="text-base font-extrabold text-gold tabular-nums">
                                    {fmtARS(dp ? dp.displayPrice : p.price)}
                                    {p.sellByWeight && (
                                      <span className="text-[11px] font-semibold text-ivory/55 ml-1">
                                        / {dp ? dp.unitLabel : (p.unit || 'kg')}
                                      </span>
                                    )}
                                  </span>
                                  {dp?.isCustomDisplay && (
                                    <span className="block text-[10px] text-ivory/40 tabular-nums">
                                      {fmtARS(p.price)} / {dp.baseUnitLabel}
                                    </span>
                                  )}
                                </>
                              )}
                            </div>
                          );
                        })()}
                        {soldOut ? (
                          <span className="px-2 py-0.5 rounded-lg bg-red-500/20 text-red-400 text-[10px] font-bold">
                            Agotado
                          </span>
                        ) : qtyInCart > 0 ? (
                          <span className="px-2.5 py-1 rounded-lg bg-gold text-navy text-xs font-extrabold">
                            {qtyInCart} en pedido
                          </span>
                        ) : (
                          <span className="text-[11px] font-semibold text-gold inline-flex items-center gap-1">
                            Pedir <Plus className="w-3.5 h-3.5" />
                          </span>
                        )}
                      </div>
                    </div>
                    <MediaThumbnail
                      src={p.imageUrl}
                      alt={p.name}
                      kind="dish"
                      aspect="4/3"
                      dimmed={soldOut}
                      className="w-24 sm:w-28"
                      iconClassName="w-6 h-6"
                    />
                  </motion.button>
                );
              })}
            </div>
          </section>
        )}

        {/* ── GRILLA VISUAL DE PLATOS ── */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-extrabold uppercase tracking-wider text-ivory/60">
              {promoOnly
                ? promoTitle
                : selectedCat
                  ? (data.categories.find((c) => c.id === selectedCat)?.name ?? 'Menú completo')
                  : 'Menú completo'}
            </h2>
            <span className="text-xs text-ivory/40">{filteredProducts.length} opciones</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {filteredProducts.map((p) => {
              const qtyInCart = cart.filter((c) => c.productId === p.id).reduce((s, c) => s + c.qty, 0);
              const soldOut = isProductSoldOut(p);
              const maxQty = getMaxOrderableQty(p);
              const showLowStock = !soldOut && p.trackMenuStock && maxQty !== null && maxQty <= (p.menuLowStockThreshold ?? 5);
              const promoInfo = !soldOut ? getAutoPromoForProduct(p, data.promotions) : null;
              return (
                <motion.button
                  key={p.id}
                  type="button"
                  disabled={soldOut}
                  whileHover={soldOut ? undefined : { y: -2 }}
                  whileTap={soldOut ? undefined : { scale: 0.985 }}
                  onClick={() => openDish(p)}
                  className={`group text-left rounded-2xl bg-navy-light border p-3.5 flex gap-3.5 items-stretch transition-all shadow-sm ${
                    soldOut
                      ? 'border-ivory/10 opacity-55 grayscale cursor-not-allowed'
                      : 'border-ivory/10 hover:border-gold/35'
                  }`}
                >
                  {/* Info izquierda */}
                  <div className="flex-1 min-w-0 flex flex-col justify-between py-0.5">
                    <div>
                      <div className="flex items-center gap-1.5 flex-wrap mb-1">
                        {p.category && (
                          <span className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[9px] font-bold uppercase tracking-wider border ${getCategoryBadgeClasses(p.category.name)}`}>
                            {p.category.name}
                          </span>
                        )}
                        {(p.extraCategoryIds ?? [])
                          .filter((cid) => cid !== p.categoryId)
                          .map((cid) => data.categories.find((c) => c.id === cid))
                          .filter((c): c is { id: string; name: string } => Boolean(c && c.name.trim().toLowerCase() !== promoTitle.trim().toLowerCase()))
                          .map((cat) => (
                            <span key={cat.id} className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[9px] font-bold uppercase tracking-wider border ${getCategoryBadgeClasses(cat.name)}`}>
                              {cat.name}
                            </span>
                          ))}
                        {soldOut && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[9px] font-extrabold bg-red-600 text-white uppercase tracking-wide">
                            Agotado
                          </span>
                        )}
                        {showLowStock && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[9px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/35">
                            ¡Quedan {maxQty}!
                          </span>
                        )}
                        {p.menuTags.map((tag) => (
                          <ProductTagBadge key={tag} tag={tag} size="xs" />
                        ))}
                      </div>
                      <h3 className={`text-sm sm:text-base font-bold leading-snug ${soldOut ? 'text-ivory/60' : 'text-ivory group-hover:text-gold transition-colors'}`}>
                        {p.name}
                      </h3>
                      {p.description && (
                        <p className="text-xs text-ivory/55 mt-1 line-clamp-2 leading-relaxed">
                          {p.description}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center justify-between mt-3">
                      <div className="flex flex-col">
                        {(() => {
                          const dp = p.sellByWeight
                            ? computeDisplayPrice(
                                promoInfo ? promoInfo.finalPrice : p.price,
                                p.unit,
                                p.priceDisplayQty,
                                p.priceDisplayUnit,
                              )
                            : null;
                          const dpBase = p.sellByWeight && promoInfo
                            ? computeDisplayPrice(promoInfo.basePrice, p.unit, p.priceDisplayQty, p.priceDisplayUnit)
                            : null;
                          if (promoInfo) {
                            return (
                              <>
                                <div className="flex items-baseline gap-2 flex-wrap">
                                  <span className="text-base font-extrabold text-gold tabular-nums">
                                    {fmtARS(dp ? dp.displayPrice : promoInfo.finalPrice)}
                                    {p.sellByWeight && (
                                      <span className="text-[11px] font-semibold text-ivory/55 ml-1">
                                        / {dp ? dp.unitLabel : (p.unit || 'kg')}
                                      </span>
                                    )}
                                  </span>
                                  <span className="text-xs text-ivory/40 line-through tabular-nums">
                                    {fmtARS(dpBase ? dpBase.displayPrice : promoInfo.basePrice)}
                                  </span>
                                  <span className="px-1.5 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 text-[10px] font-extrabold">
                                    -{promoInfo.pct}%
                                  </span>
                                </div>
                                {dp?.isCustomDisplay && (
                                  <span className="text-[10px] text-ivory/40 tabular-nums">
                                    {fmtARS(promoInfo.finalPrice)} / {dp.baseUnitLabel}
                                  </span>
                                )}
                              </>
                            );
                          }
                          return (
                            <>
                              <span className="text-base font-extrabold text-gold tabular-nums">
                                {fmtARS(dp ? dp.displayPrice : p.price)}
                                {p.sellByWeight && (
                                  <span className="text-[11px] font-semibold text-ivory/55 ml-1">
                                    / {dp ? dp.unitLabel : (p.unit || 'kg')}
                                  </span>
                                )}
                              </span>
                              {dp?.isCustomDisplay && (
                                <span className="text-[10px] text-ivory/40 tabular-nums">
                                  {fmtARS(p.price)} / {dp.baseUnitLabel}
                                </span>
                              )}
                            </>
                          );
                        })()}
                      </div>
                      {soldOut ? (
                        <span className="px-2.5 py-1 rounded-lg bg-red-500/20 border border-red-500/30 text-red-300 text-[11px] font-bold">
                          Agotado
                        </span>
                      ) : qtyInCart > 0 ? (
                        <span className="px-2.5 py-1 rounded-lg bg-gold text-navy text-xs font-extrabold">
                          {qtyInCart} en pedido
                        </span>
                      ) : (
                        <span className="text-[11px] font-semibold text-gold/80 group-hover:text-gold inline-flex items-center gap-1">
                          Personalizar <Plus className="w-3.5 h-3.5" />
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Foto derecha */}
                  <MediaThumbnail
                    src={p.imageUrl}
                    alt={p.name}
                    kind="dish"
                    aspect="4/3"
                    dimmed={soldOut}
                    className="w-28 sm:w-32"
                    iconClassName="w-7 h-7"
                  >
                    {soldOut && (
                      <div className="absolute inset-0 bg-black/45 flex items-center justify-center">
                        <span className="px-2 py-0.5 rounded-md bg-red-600 text-white text-[10px] font-extrabold uppercase tracking-wider">
                          Agotado
                        </span>
                      </div>
                    )}
                  </MediaThumbnail>
                </motion.button>
              );
            })}
          </div>
        </section>
      </main>

      {/* ── MODAL DE DETALLE DEL PLATO + PETICIONES ── */}
      <AnimatePresence>
        {selectedDish && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm">
            <motion.div
              initial={{ y: 80, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 80, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 360, damping: 32 }}
              className="relative w-full max-w-md md:max-w-3xl bg-navy-light border border-ivory/15 rounded-t-3xl sm:rounded-3xl overflow-hidden max-h-[88vh] flex flex-col md:flex-row shadow-2xl"
            >
              <button
                type="button"
                onClick={() => setSelectedDish(null)}
                aria-label="Cerrar detalle del plato"
                className="absolute top-3 right-3 z-20 w-9 h-9 rounded-full bg-black/60 backdrop-blur-md text-white flex items-center justify-center hover:bg-black/80 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>

              {/* Foto a la izquierda en escritorio / compacta arriba en mobile */}
              <div
                className={`relative bg-navy-muted flex-shrink-0 overflow-hidden md:w-[44%] md:h-auto md:min-h-[340px] ${
                  selectedDish.imageUrl ? 'h-44 sm:h-48' : 'h-24 sm:h-28'
                }`}
              >
                {selectedDish.imageUrl ? (
                  <img src={selectedDish.imageUrl} alt={selectedDish.name} className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-gold/15 to-navy">
                    <ChefHat className="w-12 h-12 text-gold/35" />
                  </div>
                )}
              </div>

              {/* Contenido a la derecha con footer fijo */}
              <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
              <div className="flex-1 p-4 sm:p-5 overflow-y-auto space-y-3.5">
                <div>
                  <div className="flex items-center gap-1.5 flex-wrap mb-1">
                    {selectedDish.category && (
                      <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider border ${getCategoryBadgeClasses(selectedDish.category.name)}`}>
                        {selectedDish.category.name}
                      </span>
                    )}
                    {(selectedDish.extraCategoryIds ?? [])
                      .filter((cid) => cid !== selectedDish.categoryId)
                      .map((cid) => data.categories.find((c) => c.id === cid))
                      .filter((c): c is { id: string; name: string } => Boolean(c && c.name.trim().toLowerCase() !== promoTitle.trim().toLowerCase()))
                      .map((cat) => (
                        <span key={cat.id} className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider border ${getCategoryBadgeClasses(cat.name)}`}>
                          {cat.name}
                        </span>
                      ))}
                    {(selectedDish.menuTags ?? []).map((tag) => (
                      <ProductTagBadge key={tag} tag={tag} size="sm" />
                    ))}
                  </div>
                  <h2 className="text-xl font-extrabold text-ivory mt-0.5">{selectedDish.name}</h2>
                  {selectedDish.description && (
                    <p className="text-sm text-ivory/65 mt-1.5 leading-relaxed">{selectedDish.description}</p>
                  )}
                  {(() => {
                    const mPromo = getAutoPromoForProduct(selectedDish, data?.promotions ?? []);
                    if (mPromo) {
                      return (
                        <div className="flex items-baseline gap-2.5 mt-2">
                          <span className="text-2xl font-extrabold text-gold tabular-nums">{fmtARS(mPromo.finalPrice)}</span>
                          <span className="text-sm text-ivory/40 line-through tabular-nums">{fmtARS(mPromo.basePrice)}</span>
                          <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-xs font-extrabold">
                            -{mPromo.pct}% ({mPromo.promoName})
                          </span>
                        </div>
                      );
                    }
                    const dp = selectedDish.sellByWeight
                      ? computeDisplayPrice(
                          selectedDish.price,
                          selectedDish.unit,
                          selectedDish.priceDisplayQty,
                          selectedDish.priceDisplayUnit,
                        )
                      : null;
                    return (
                      <div className="mt-2">
                        <p className="text-2xl font-extrabold text-gold tabular-nums">
                          {fmtARS(dp ? dp.displayPrice : selectedDish.price)}
                          {selectedDish.sellByWeight && (
                            <span className="text-sm font-semibold text-ivory/55 ml-1.5">
                              por {dp ? dp.unitLabel : (selectedDish.unit || 'kg')}
                            </span>
                          )}
                        </p>
                        {dp?.isCustomDisplay && (
                          <p className="text-xs text-ivory/45 tabular-nums">
                            Referencia: {fmtARS(selectedDish.price)} por {dp.baseUnitLabel}
                          </p>
                        )}
                      </div>
                    );
                  })()}
                </div>

                {/* Selector de peso (cuando el producto se vende por kg / g / lt) */}
                {selectedDish.sellByWeight && (
                  <div className="rounded-2xl bg-white/5 border border-gold/25 p-3.5 space-y-2.5">
                    <label className="block text-xs font-bold text-ivory">
                      ¿Cuánto querés llevar? ({selectedDish.unit || 'kg'})
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {getPublicWeightPresets(
                        selectedDish.unit,
                        selectedDish.priceDisplayQty,
                        selectedDish.priceDisplayUnit,
                      ).map((preset) => {
                        const active = Math.abs(parseFloat(dishWeight.replace(',', '.')) - preset.baseQty) < 1e-4;
                        return (
                          <button
                            key={`${preset.baseQty}-${preset.label}`}
                            type="button"
                            onClick={() => setDishWeight(String(preset.baseQty))}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors ${
                              active
                                ? 'bg-gold text-navy border-gold'
                                : 'bg-navy border-ivory/15 text-ivory/80 hover:border-gold/40'
                            }`}
                          >
                            {preset.label}
                          </button>
                        );
                      })}
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        step="0.05"
                        min="0.05"
                        value={dishWeight}
                        onChange={(e) => setDishWeight(e.target.value)}
                        className="w-32 bg-navy border border-ivory/20 focus:border-gold rounded-xl px-3 py-2 text-sm font-bold text-ivory tabular-nums outline-none"
                      />
                      <span className="text-xs font-semibold text-ivory/65">{selectedDish.unit || 'kg'}</span>
                    </div>
                  </div>
                )}

                {/* Modificadores / adicionales con precio */}
                {Array.isArray(selectedDish.modifierGroups) && selectedDish.modifierGroups.length > 0 && (
                  <div className="space-y-3">
                    {selectedDish.modifierGroups.map((grp) => (
                      <div key={grp.id} className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <p className="text-xs font-bold text-ivory">{grp.name}</p>
                          {grp.required && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300">
                              Obligatorio
                            </span>
                          )}
                        </div>
                        <div className="grid grid-cols-1 gap-1.5">
                          {(grp.options ?? []).filter((o) => o.name.trim()).map((opt) => {
                            const active = (dishModifiers[grp.id] ?? []).includes(opt.id);
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => {
                                  setDishModifiers((prev) => {
                                    const curr = prev[grp.id] ?? [];
                                    if (grp.multiSelect) {
                                      return { ...prev, [grp.id]: curr.includes(opt.id) ? curr.filter((x) => x !== opt.id) : [...curr, opt.id] };
                                    }
                                    return { ...prev, [grp.id]: curr.includes(opt.id) ? [] : [opt.id] };
                                  });
                                }}
                                className={`flex items-center justify-between px-3 py-2 rounded-xl border text-xs font-semibold transition-colors ${
                                  active
                                    ? 'bg-gold/15 border-gold text-ivory'
                                    : 'bg-white/5 border-ivory/15 text-ivory/75 hover:border-ivory/30'
                                }`}
                              >
                                <span>{opt.name}</span>
                                <span className="text-gold font-bold tabular-nums">
                                  {opt.priceDelta > 0 ? `+${fmtARS(opt.priceDelta)}` : 'Sin cargo'}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Peticiones / aclaraciones del plato */}
                <div className="space-y-2">
                  <label className="block text-xs font-bold text-ivory/80">
                    {isRetailStore ? 'Aclaraciones del producto' : 'Peticiones o aclaraciones para cocina'} <span className="text-ivory/40 font-normal">(opcional)</span>
                  </label>
                  <textarea
                    rows={2}
                    value={dishNotes}
                    onChange={(e) => setDishNotes(e.target.value)}
                    placeholder="ej: Quiero a medio hacer, sin cebolla, aderezo aparte..."
                    className="w-full bg-white/5 border border-ivory/15 focus:border-gold rounded-xl px-3.5 py-2 text-sm text-ivory placeholder-ivory/35 outline-none resize-none"
                  />
                </div>
              </div>

              {/* Pie fijo inferior: Cantidad + Agregar siempre visible en 1 viewport */}
              <div className="flex-shrink-0 border-t border-ivory/10 px-4 sm:px-5 py-3 bg-navy-light">
                <div className="flex items-center gap-3">
                  {!selectedDish.sellByWeight && (
                    <div className="flex items-center gap-2 bg-white/5 border border-ivory/15 rounded-xl p-1">
                      <button
                        type="button"
                        onClick={() => setDishQty((q) => Math.max(1, q - 1))}
                        className="w-9 h-9 rounded-lg flex items-center justify-center text-ivory hover:bg-white/10"
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <span className="w-6 text-center text-base font-extrabold text-ivory tabular-nums">{dishQty}</span>
                      <button
                        type="button"
                        onClick={() => setDishQty((q) => q + 1)}
                        className="w-9 h-9 rounded-lg flex items-center justify-center text-ivory hover:bg-white/10"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={ordersBlocked}
                    onClick={addDishToCart}
                    className={`flex-1 py-3 rounded-xl font-extrabold text-sm transition-all ${
                      ordersBlocked
                        ? 'bg-white/10 text-ivory/45 cursor-not-allowed'
                        : 'bg-gold hover:bg-gold-light text-navy shadow-lg shadow-gold/25 active:scale-95'
                    }`}
                  >
                    {!canOrderOnline
                      ? 'Solo carta informativa'
                      : ordersBlocked
                        ? 'Fuera de horario de pedidos'
                        : (() => {
                            const mPromo = getAutoPromoForProduct(selectedDish, data?.promotions ?? []);
                            const baseUnit = mPromo ? mPromo.finalPrice : Number(selectedDish.price);
                            const modDelta = (Array.isArray(selectedDish.modifierGroups) ? selectedDish.modifierGroups : []).reduce(
                              (sum, g) => sum + (g.options ?? []).filter((o) => (dishModifiers[g.id] ?? []).includes(o.id)).reduce((s, o) => s + (Number(o.priceDelta) || 0), 0),
                              0,
                            );
                            const unitPrice = baseUnit + modDelta;
                            if (selectedDish.sellByWeight) {
                              const w = parseFloat(dishWeight.replace(',', '.')) || 0;
                              return `Agregar ${w > 0 ? `${w} ${selectedDish.unit || 'kg'}` : ''} · ${fmtARS(Math.round(unitPrice * w))}`;
                            }
                            return `Agregar · ${fmtARS(unitPrice * dishQty)}`;
                          })()}
                  </button>
                </div>
              </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ── BANNER FLOTANTE DE PEDIDO ACTIVO (SEGUIMIENTO EN VIVO) ── */}
      <AnimatePresence>
        {activeOrder && !trackerOpen && !drawerOpen && !selectedDish && (
          <motion.div
            initial={{ y: 80, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 80, opacity: 0 }}
            className={`fixed ${totalItems > 0 ? 'bottom-20' : 'bottom-4'} inset-x-4 z-40 max-w-2xl mx-auto`}
          >
            <button
              type="button"
              onClick={() => setTrackerOpen(true)}
              className={`w-full py-3.5 px-4 rounded-2xl border shadow-2xl flex items-center justify-between gap-3 transition-all active:scale-[0.98] ${
                activeOrder.status === 'READY'
                  ? 'bg-emerald-500 text-navy border-emerald-300 shadow-emerald-500/30 animate-pulse'
                  : 'bg-navy-light/95 backdrop-blur-md text-ivory border-gold/40 shadow-black/40'
              }`}
            >
              <span className="inline-flex items-center gap-2.5 min-w-0">
                {activeOrder.status === 'READY' ? (
                  <Bell className="w-4 h-4 flex-shrink-0" />
                ) : activeOrder.status === 'PREPARING' ? (
                  <ChefHat className="w-4 h-4 text-gold flex-shrink-0" />
                ) : (
                  <Clock className="w-4 h-4 text-gold flex-shrink-0" />
                )}
                <span className="text-xs sm:text-sm font-extrabold truncate">
                  Pedido #{activeOrder.orderNumber} ·{' '}
                  {activeOrder.status === 'PENDING' && 'Recibido (en espera)'}
                  {activeOrder.status === 'PREPARING' && 'En preparación'}
                  {activeOrder.status === 'READY' &&
                    (activeOrder.orderType === 'DELIVERY'
                      ? '¡Listo y en camino!'
                      : activeOrder.orderType === 'TAKEAWAY'
                        ? '¡Listo para retirar!'
                        : '¡Listo en cocina!')}
                  {activeOrder.status === 'DELIVERED' && 'Entregado'}
                  {activeOrder.status === 'CANCELLED' && 'Cancelado'}
                </span>
              </span>
              <span className={`text-xs font-bold flex-shrink-0 underline ${activeOrder.status === 'READY' ? 'text-navy' : 'text-gold'}`}>
                Ver en vivo
              </span>
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── BARRA FLOTANTE DE CARRITO ── */}
      <AnimatePresence>
        {totalItems > 0 && !drawerOpen && !selectedDish && !trackerOpen && (
          <motion.div
            initial={{ y: 80, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 80, opacity: 0 }}
            className="fixed bottom-4 inset-x-4 z-40 max-w-2xl mx-auto"
          >
            <button
              onClick={() => setDrawerOpen(true)}
              className="w-full py-4 px-5 rounded-2xl bg-gold hover:bg-gold-light text-navy font-extrabold text-sm shadow-2xl shadow-gold/30 flex items-center justify-between active:scale-[0.98] transition-all"
            >
              <span className="inline-flex items-center gap-2">
                <ShoppingBag className="w-4 h-4" />
                Ver mi pedido ({totalItems})
              </span>
              <span className="tabular-nums text-base">{fmtARS(totalAmount)}</span>
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── MODAL DE SEGUIMIENTO EN VIVO DEL PEDIDO ── */}
      <AnimatePresence>
        {trackerOpen && activeOrder && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm">
            <motion.div
              initial={{ y: 70, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 70, opacity: 0 }}
              className="w-full max-w-md bg-navy-light border border-ivory/15 rounded-t-3xl sm:rounded-3xl p-6 max-h-[90vh] overflow-y-auto space-y-5"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                  <span className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                    Seguimiento en vivo
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setTrackerOpen(false)}
                  className="p-2 text-ivory/50 hover:text-ivory"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="text-center space-y-2">
                <div
                  className={`w-16 h-16 rounded-2xl border flex items-center justify-center mx-auto ${
                    activeOrder.status === 'CANCELLED'
                      ? 'bg-red-500/15 border-red-500/30 text-red-400'
                      : activeOrder.status === 'READY' || activeOrder.status === 'DELIVERED'
                        ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-400'
                        : 'bg-gold/15 border-gold/30 text-gold'
                  }`}
                >
                  {activeOrder.status === 'CANCELLED' ? (
                    <XCircle className="w-9 h-9" />
                  ) : activeOrder.status === 'DELIVERED' ? (
                    <PackageCheck className="w-9 h-9" />
                  ) : activeOrder.status === 'READY' ? (
                    activeOrder.orderType === 'DELIVERY' ? (
                      <Truck className="w-9 h-9" />
                    ) : (
                      <CheckCircle2 className="w-9 h-9" />
                    )
                  ) : activeOrder.status === 'PREPARING' ? (
                    <ChefHat className="w-9 h-9" />
                  ) : (
                    <Clock className="w-9 h-9" />
                  )}
                </div>

                <h2 className="text-xl font-extrabold text-ivory">
                  {activeOrder.status === 'PENDING' && '¡Pedido recibido!'}
                  {activeOrder.status === 'PREPARING' && 'Preparando tu pedido...'}
                  {activeOrder.status === 'READY' &&
                    (activeOrder.orderType === 'DELIVERY'
                      ? '¡Tu pedido salió en camino!'
                      : activeOrder.orderType === 'TAKEAWAY'
                        ? '¡Tu pedido está LISTO para retirar!'
                        : '¡Tu pedido está LISTO!')}
                  {activeOrder.status === 'DELIVERED' && '¡Pedido entregado!'}
                  {activeOrder.status === 'CANCELLED' && 'Pedido cancelado'}
                </h2>

                {activeOrder.status === 'PENDING' && isClosedAcceptingOrders && (
                  <div className="rounded-xl bg-amber-500/10 border border-amber-400/30 px-3.5 py-2.5 text-xs text-amber-200 leading-snug">
                    El local está cerrado en este momento. Tu pedido quedó registrado y <strong>será tratado cuando abramos</strong>
                    {schedule?.nextOpenLabel ? ` (${schedule.nextOpenLabel})` : ''}.
                  </div>
                )}

                <p className="text-sm text-ivory/65">
                  Pedido <b className="text-gold">#{activeOrder.orderNumber}</b> ·{' '}
                  {activeOrder.orderType === 'TABLE' && activeOrder.tableNumber
                    ? `Mesa ${activeOrder.tableNumber}`
                    : DELIVERY_LABELS[activeOrder.orderType]}
                </p>
                {activeOrder.deliveryAddress && (
                  <p className="text-xs text-ivory/60 inline-flex items-center gap-1 justify-center">
                    <MapPin className="w-3.5 h-3.5 text-gold" /> {activeOrder.deliveryAddress}
                  </p>
                )}
                <p className="text-2xl font-extrabold text-gold tabular-nums">{fmtARS(activeOrder.total)}</p>
              </div>

              {/* Stepper visual de 4 estados */}
              {activeOrder.status !== 'CANCELLED' && (
                <div className="bg-navy/70 border border-ivory/10 rounded-2xl p-4 space-y-3">
                  {[
                    { key: 'PENDING', label: 'Pedido recibido por el local' },
                    { key: 'PREPARING', label: 'En preparación' },
                    {
                      key: 'READY',
                      label:
                        activeOrder.orderType === 'DELIVERY'
                          ? 'Listo y en camino a tu domicilio'
                          : activeOrder.orderType === 'TAKEAWAY'
                            ? 'Listo para retirar en el local'
                            : 'Listo — saliendo a tu mesa',
                    },
                    { key: 'DELIVERED', label: 'Entregado' },
                  ].map((step, idx) => {
                    const orderRank: Record<string, number> = {
                      PENDING: 0,
                      PREPARING: 1,
                      READY: 2,
                      DELIVERED: 3,
                    };
                    const curRank = orderRank[activeOrder.status] ?? 0;
                    const done = idx <= curRank;
                    const isCurrent = idx === curRank;
                    return (
                      <div key={step.key} className="flex items-center gap-3">
                        <div
                          className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-extrabold flex-shrink-0 border ${
                            done
                              ? 'bg-emerald-500 text-navy border-emerald-400'
                              : 'bg-white/5 text-ivory/30 border-ivory/15'
                          } ${isCurrent && activeOrder.status !== 'DELIVERED' ? 'ring-4 ring-emerald-500/25' : ''}`}
                        >
                          {done ? '✓' : idx + 1}
                        </div>
                        <span
                          className={`text-xs sm:text-sm ${
                            isCurrent
                              ? 'text-ivory font-bold'
                              : done
                                ? 'text-ivory/75'
                                : 'text-ivory/35'
                          }`}
                        >
                          {step.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              {activeOrder.hasWhatsapp && activeOrder.status !== 'DELIVERED' && activeOrder.status !== 'CANCELLED' && (
                <p className="text-[11px] text-emerald-300/90 bg-emerald-500/10 border border-emerald-500/20 rounded-xl px-3 py-2 text-center">
                  Esta pantalla se actualiza sola y también te avisaremos por WhatsApp apenas esté listo.
                </p>
              )}

              <div className="flex flex-col gap-2 pt-1">
                {data.tenant.phone && (
                  <a
                    href={`https://wa.me/${data.tenant.phone.replace(/\D/g, '')}?text=${encodeURIComponent(`Hola! Consulto por mi pedido #${activeOrder.orderNumber}${activeOrder.tableNumber ? ` (Mesa ${activeOrder.tableNumber})` : ''} por ${fmtARS(activeOrder.total)}`)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-sm inline-flex items-center justify-center gap-2"
                  >
                    <MessageCircle className="w-4 h-4" /> Escribir al local por WhatsApp
                  </a>
                )}
                {activeOrder.status === 'DELIVERED' || activeOrder.status === 'CANCELLED' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setTrackerOpen(false);
                      setActiveOrder(null);
                      try { localStorage.removeItem(`carta_active_order_${slug}`); } catch {}
                    }}
                    className="w-full py-2.5 rounded-xl bg-gold text-navy font-bold text-sm"
                  >
                    Finalizar y volver a la carta
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setTrackerOpen(false)}
                    className="w-full py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-ivory font-semibold text-sm"
                  >
                    Seguir viendo la carta (mantener seguimiento)
                  </button>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ── DRAWER CONFIRMAR PEDIDO ── */}
      <AnimatePresence>
        {drawerOpen && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm">
            <motion.div
              initial={{ y: 70, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 70, opacity: 0 }}
              className="w-full max-w-md bg-navy-light border border-ivory/15 rounded-t-3xl sm:rounded-3xl p-6 max-h-[90vh] overflow-y-auto"
            >
              <form onSubmit={handleSubmitOrder} className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-bold text-ivory">Tu Pedido</h2>
                    <button type="button" onClick={() => setDrawerOpen(false)} className="p-2 text-ivory/50 hover:text-ivory">
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Items con sus peticiones */}
                  <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                    {cart.map((i) => (
                      <div key={i.key} className="bg-white/5 rounded-xl px-3 py-2.5 flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-ivory">{i.qty}× {i.name}</p>
                          {i.notes && (
                            <p className="text-[11px] text-amber-400 mt-0.5">“{i.notes}”</p>
                          )}
                        </div>
                        <div className="flex items-center gap-2 flex-shrink-0">
                          <span className="text-xs font-bold text-gold tabular-nums">{fmtARS(i.price * i.qty)}</span>
                          <button type="button" onClick={() => updateCartQty(i.key, -1)} className="text-ivory/40 hover:text-red-400">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  {availableDeliveryModes.length > 1 && (
                    <div
                      className="grid gap-2"
                      style={{ gridTemplateColumns: `repeat(${availableDeliveryModes.length}, minmax(0, 1fr))` }}
                    >
                      {availableDeliveryModes.map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setOrderType(mode)}
                          className={`py-2 rounded-xl text-xs font-bold border transition-colors ${
                            orderType === mode
                              ? 'bg-gold text-navy border-gold'
                              : 'bg-white/5 text-ivory/65 border-ivory/10'
                          }`}
                        >
                          {DELIVERY_LABELS[mode]}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-3">
                    {operatesWithTables && orderType === 'TABLE' && (
                      <div>
                        <label className="block text-xs text-ivory/65 mb-1">Nº de Mesa *</label>
                        <input
                          required
                          value={tableNumber}
                          onChange={(e) => setTableNumber(e.target.value)}
                          placeholder="ej: 5"
                          className="w-full bg-white/5 border border-ivory/15 rounded-xl px-3 py-2 text-sm text-ivory outline-none focus:border-gold"
                        />
                      </div>
                    )}
                    <div className={operatesWithTables && orderType === 'TABLE' ? '' : 'col-span-2'}>
                      <label className="block text-xs text-ivory/65 mb-1">Tu nombre *</label>
                      <input
                        required
                        minLength={2}
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="ej: Sofía"
                        className="w-full bg-white/5 border border-ivory/15 rounded-xl px-3 py-2 text-sm text-ivory outline-none focus:border-gold"
                      />
                    </div>
                  </div>

                  {(orderType === 'TAKEAWAY' || orderType === 'DELIVERY') && (
                    <div>
                      <label className="block text-xs text-ivory/65 mb-1">
                        Tu WhatsApp * (te avisamos cuando esté listo)
                      </label>
                      <div className="flex items-stretch gap-2">
                        <select
                          aria-label="Característica del país"
                          value={phoneDial}
                          onChange={(e) => {
                            const nextDial = e.target.value;
                            const nextCountry = COUNTRY_CODES.find((c) => c.dial === nextDial) ?? COUNTRY_CODES[0];
                            setPhoneDial(nextDial);
                            setCustomerPhone((prev) => formatLocalPhone(prev, nextDial, nextCountry.maxDigits));
                          }}
                          className="bg-navy-light border border-ivory/15 rounded-xl px-2.5 py-2 text-xs sm:text-sm font-semibold text-ivory outline-none focus:border-gold shrink-0 cursor-pointer"
                        >
                          {COUNTRY_CODES.map((c) => (
                            <option key={c.iso} value={c.dial} className="bg-navy text-ivory">
                              {c.label}
                            </option>
                          ))}
                        </select>
                        <input
                          required
                          type="tel"
                          inputMode="numeric"
                          autoComplete="tel-national"
                          value={customerPhone}
                          onChange={(e) => setCustomerPhone(formatLocalPhone(e.target.value, phoneDial, selectedCountry.maxDigits))}
                          placeholder={selectedCountry.placeholder}
                          className="flex-1 min-w-0 bg-white/5 border border-ivory/15 rounded-xl px-3 py-2 text-sm text-ivory font-mono tracking-wide outline-none focus:border-gold"
                        />
                      </div>
                      <p className="text-[10px] text-ivory/40 mt-1">{selectedCountry.hint}</p>
                    </div>
                  )}

                  {orderType === 'DELIVERY' && (
                    <div className="space-y-2.5 p-3 rounded-xl bg-white/5 border border-ivory/10">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-bold text-ivory flex items-center gap-1.5">
                          <Truck className="w-3.5 h-3.5 text-gold" /> Datos de envío a domicilio
                        </p>
                        {deliveryCfg?.estimatedTime && (
                          <span className="text-[10px] font-semibold text-gold bg-gold/10 px-2 py-0.5 rounded-full">
                            Demora: {deliveryCfg.estimatedTime}
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <div className="sm:col-span-2">
                          <label className="block text-[11px] text-ivory/65 mb-1">Calle y altura *</label>
                          <input
                            required
                            value={deliveryAddress}
                            onChange={(e) => setDeliveryAddress(e.target.value)}
                            placeholder="ej: Av. Rivadavia 4820"
                            className="w-full bg-navy/60 border border-ivory/15 rounded-xl px-3 py-2 text-xs sm:text-sm text-ivory outline-none focus:border-gold"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-ivory/65 mb-1">Piso / Depto</label>
                          <input
                            value={deliveryFloor}
                            onChange={(e) => setDeliveryFloor(e.target.value)}
                            placeholder="ej: 3B"
                            className="w-full bg-navy/60 border border-ivory/15 rounded-xl px-3 py-2 text-xs sm:text-sm text-ivory outline-none focus:border-gold"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[11px] text-ivory/65 mb-1">
                            {deliveryZones.length > 0 ? 'Zona / Barrio *' : 'Barrio / Localidad'}
                          </label>
                          {deliveryZones.length > 0 ? (
                            <select
                              required
                              value={deliveryZone}
                              onChange={(e) => setDeliveryZone(e.target.value)}
                              className="w-full bg-navy-light border border-ivory/15 rounded-xl px-3 py-2 text-xs sm:text-sm text-ivory outline-none focus:border-gold"
                            >
                              <option value="">Elegí tu zona...</option>
                              {deliveryZones.map((z) => (
                                <option key={z.id} value={z.name} className="bg-navy text-ivory">
                                  {z.name} ({z.fee > 0 ? fmtARS(z.fee) : 'Gratis'})
                                </option>
                              ))}
                            </select>
                          ) : (
                            <input
                              value={deliveryZone}
                              onChange={(e) => setDeliveryZone(e.target.value)}
                              placeholder="ej: Centro / Caballito"
                              className="w-full bg-navy/60 border border-ivory/15 rounded-xl px-3 py-2 text-xs sm:text-sm text-ivory outline-none focus:border-gold"
                            />
                          )}
                        </div>
                        <div>
                          <label className="block text-[11px] text-ivory/65 mb-1">Entre calles / Referencia</label>
                          <input
                            value={deliveryNotes}
                            onChange={(e) => setDeliveryNotes(e.target.value)}
                            placeholder="ej: Portón negro, timbre 2"
                            className="w-full bg-navy/60 border border-ivory/15 rounded-xl px-3 py-2 text-xs sm:text-sm text-ivory outline-none focus:border-gold"
                          />
                        </div>
                      </div>

                      {remainingForFreeDelivery > 0 && (
                        <p className="text-[11px] text-emerald-400 bg-emerald-500/10 border border-emerald-500/25 rounded-lg px-2.5 py-1.5">
                          Te faltan <strong>{fmtARS(remainingForFreeDelivery)}</strong> para tener <strong>envío gratis</strong>.
                        </p>
                      )}
                      {belowMinDeliveryOrder && deliveryCfg?.minOrder && (
                        <p className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-lg px-2.5 py-1.5">
                          El pedido mínimo para envío a domicilio es <strong>{fmtARS(deliveryCfg.minOrder)}</strong>.
                        </p>
                      )}
                    </div>
                  )}

                  {/* Medio de pago: QR Mercado Pago o a coordinar por WhatsApp */}
                  {mpOnlineAvailable && (
                    <div className="space-y-1.5">
                      <label className="block text-xs text-ivory/65">¿Cómo querés pagar?</label>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setPaymentMethod('MERCADOPAGO')}
                          className={`py-2 px-3 rounded-xl text-xs font-bold border transition-all flex items-center justify-center gap-1.5 ${
                            paymentMethod === 'MERCADOPAGO'
                              ? 'bg-sky-500/20 border-sky-400 text-sky-300'
                              : 'bg-white/5 border-ivory/10 text-ivory/65 hover:text-ivory'
                          }`}
                        >
                          <QrCode className="w-3.5 h-3.5" /> QR Mercado Pago
                        </button>
                        <button
                          type="button"
                          onClick={() => setPaymentMethod('WHATSAPP')}
                          className={`py-2 px-3 rounded-xl text-xs font-bold border transition-all flex items-center justify-center gap-1.5 ${
                            paymentMethod === 'WHATSAPP'
                              ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                              : 'bg-white/5 border-ivory/10 text-ivory/65 hover:text-ivory'
                          }`}
                        >
                          <MessageCircle className="w-3.5 h-3.5" /> Coordinar WhatsApp
                        </button>
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs text-ivory/65 mb-1">Nota general del pedido (opcional)</label>
                    <input
                      value={orderNotes}
                      onChange={(e) => setOrderNotes(e.target.value)}
                      placeholder={isRetailStore ? 'ej: Necesito factura, envolver para regalo...' : 'ej: Traer cubiertos, servir todo junto...'}
                      className="w-full bg-white/5 border border-ivory/15 rounded-xl px-3 py-2 text-sm text-ivory outline-none focus:border-gold"
                    />
                  </div>

                  <div className="space-y-1 pt-2 border-t border-ivory/10">
                    {orderType === 'DELIVERY' && (
                      <>
                        <div className="flex items-center justify-between text-xs text-ivory/60">
                          <span>Subtotal</span>
                          <span className="tabular-nums">{fmtARS(totalAmount)}</span>
                        </div>
                        <div className="flex items-center justify-between text-xs text-ivory/75">
                          <span>Envío a domicilio</span>
                          <span className="tabular-nums font-semibold">
                            {computedDeliveryFee > 0
                              ? fmtARS(computedDeliveryFee)
                              : deliveryCfg?.feeMode === 'COORDINATE' && deliveryZones.length === 0
                                ? 'A coordinar'
                                : 'Gratis'}
                          </span>
                        </div>
                      </>
                    )}
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-sm text-ivory/75 font-semibold">Total</span>
                      <span className="text-xl font-extrabold text-gold tabular-nums">{fmtARS(finalCheckoutTotal)}</span>
                    </div>
                  </div>

                  {isClosedAcceptingOrders && (
                    <div className="rounded-xl bg-amber-500/10 border border-amber-400/30 px-3 py-2.5 flex items-start gap-2 text-xs text-amber-200">
                      <Clock className="w-4 h-4 shrink-0 mt-0.5 text-amber-300" />
                      <span>
                        El local está cerrado ahora. Tu pedido será tratado cuando abramos
                        {schedule?.nextOpenLabel ? ` (${schedule.nextOpenLabel})` : ''}.
                      </span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting || ordersBlocked || belowMinDeliveryOrder}
                    className="w-full py-3.5 rounded-xl bg-gold hover:bg-gold-light text-navy font-extrabold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    {ordersBlocked
                      ? 'Fuera de horario de pedidos'
                      : mpOnlineAvailable && paymentMethod === 'MERCADOPAGO'
                        ? 'Confirmar y generar QR Mercado Pago'
                        : 'Confirmar y enviar pedido'}
                  </button>
                </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ── MODAL DE PAGO QR MERCADO PAGO ONLINE ── */}
      <AnimatePresence>
        {mpQrModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
            <motion.div
              initial={{ scale: 0.94, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.94, opacity: 0 }}
              className="w-full max-w-sm bg-navy-light border border-sky-400/35 rounded-3xl p-6 text-center space-y-4 shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase tracking-wider text-sky-400">
                  Pedido #{mpQrModal.orderNumber}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setMpQrModal(null);
                    setTrackerOpen(true);
                  }}
                  className="p-1.5 rounded-lg bg-white/5 text-ivory/60 hover:text-ivory"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {mpQrModal.status === 'APPROVED' ? (
                <div className="py-4 space-y-3">
                  <div className="w-16 h-16 mx-auto rounded-full bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center">
                    <CheckCircle2 className="w-9 h-9 text-emerald-400" />
                  </div>
                  <h3 className="text-lg font-extrabold text-ivory">¡Pago acreditado!</h3>
                  <p className="text-xs text-ivory/65">
                    Recibimos tu pago de <strong>{fmtARS(mpQrModal.amount)}</strong> por Mercado Pago. Tu pedido ya está confirmado.
                  </p>
                </div>
              ) : mpQrModal.qrData ? (
                <div className="space-y-3">
                  <h3 className="text-base font-extrabold text-ivory">Escaneá con Mercado Pago</h3>
                  <p className="text-2xl font-extrabold text-gold tabular-nums">{fmtARS(mpQrModal.amount)}</p>
                  <div className="bg-white p-3 rounded-2xl inline-block shadow-lg">
                    <img
                      src={`https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(mpQrModal.qrData)}`}
                      alt="Código QR Mercado Pago"
                      className="w-52 h-52"
                    />
                  </div>
                  <p className="text-[11px] text-ivory/60 flex items-center justify-center gap-1.5">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400" />
                    Esperando confirmación automática del pago…
                  </p>
                </div>
              ) : (
                <div className="py-3 space-y-2">
                  <p className="text-sm font-bold text-amber-300">Pedido registrado (#{mpQrModal.orderNumber})</p>
                  <p className="text-xs text-ivory/65">
                    {mpQrModal.error || 'No se pudo generar el QR en este momento. Podés coordinar el pago por WhatsApp.'}
                  </p>
                </div>
              )}

              <div className="space-y-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setMpQrModal(null);
                    setTrackerOpen(true);
                  }}
                  className="w-full py-2.5 rounded-xl bg-gold hover:bg-gold-light text-navy font-bold text-xs transition-colors"
                >
                  Ver estado de mi pedido
                </button>
                {(deliveryCfg?.whatsappNumber || data?.tenant.phone) && (
                  <a
                    href={`https://wa.me/${(deliveryCfg?.whatsappNumber || data?.tenant.phone || '').replace(/\D/g, '')}?text=${encodeURIComponent(`Hola! Acabo de hacer el pedido #${mpQrModal.orderNumber} por ${fmtARS(mpQrModal.amount)}.`)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-2.5 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/30 text-emerald-300 font-semibold text-xs inline-flex items-center justify-center gap-1.5"
                  >
                    <MessageCircle className="w-3.5 h-3.5" /> Hablar por WhatsApp
                  </a>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ── MODAL DE HORARIOS DE FUNCIONAMIENTO ── */}
      <AnimatePresence>
        {hoursModalOpen && schedule?.hasSchedule && (
          <div
            onClick={() => setHoursModalOpen(false)}
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4"
          >
            <motion.div
              initial={{ y: 60, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 60, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md bg-navy-light border border-ivory/15 rounded-t-3xl sm:rounded-3xl p-6 space-y-4 max-h-[85vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-gold" />
                  <h2 className="text-base font-bold text-ivory">Horarios de pedidos</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setHoursModalOpen(false)}
                  className="p-2 text-ivory/50 hover:text-ivory"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-1.5">
                {schedule.days.map((d) => (
                  <div
                    key={d.dayKey}
                    className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-xs ${
                      d.isToday
                        ? 'bg-gold/10 border-gold/40 text-ivory font-bold'
                        : 'bg-white/[0.03] border-ivory/10 text-ivory/75'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <span>{d.label}</span>
                      {d.isToday && (
                        <span className="px-1.5 py-0.5 rounded bg-gold text-navy text-[10px] font-extrabold uppercase">
                          Hoy
                        </span>
                      )}
                    </span>
                    {d.enabled && d.shifts && d.shifts.length > 0 ? (
                      <div className="flex flex-col items-end gap-0.5 font-mono text-ivory">
                        {d.shifts.map((s, idx) => (
                          <span key={idx}>{s.open} – {s.orderClose}</span>
                        ))}
                      </div>
                    ) : d.enabled && d.open && d.orderClose ? (
                      <span className="font-mono text-ivory">
                        {d.open} – {d.orderClose}
                      </span>
                    ) : (
                      <span className="text-ivory/40 italic">Cerrado</span>
                    )}
                  </div>
                ))}
              </div>

              {schedule.cutoffMinutes > 0 && (
                <p className="text-[11px] text-ivory/50">
                  Los horarios mostrados corresponden a la recepción de pedidos online (hasta {schedule.cutoffMinutes} min antes del cierre del local).
                </p>
              )}

              <button
                type="button"
                onClick={() => setHoursModalOpen(false)}
                className="w-full py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-ivory font-semibold text-sm"
              >
                Cerrar
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
