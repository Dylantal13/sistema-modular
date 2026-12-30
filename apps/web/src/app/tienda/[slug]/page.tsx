'use client';

import { useState, useEffect, useMemo } from 'react';
import { useParams } from 'next/navigation';
import {
  Search, ShoppingBag, Plus, Minus, X, CheckCircle2, MapPin, Phone,
  Truck, Store, QrCode, MessageCircle, Loader2, Trash2,
  SlidersHorizontal, Package, ShieldCheck, ArrowRight, Clock, ClipboardList, Award, LogOut,
} from 'lucide-react';
import MediaThumbnail from '@/components/ui/MediaThumbnail';
import { CustomSelect } from '@/components/ui/CustomSelect';
import type { PublicPriceEntry, PublicPriceList } from '@/lib/public-price-lists';
import { computeThemeAccentCssVars } from '@/lib/theme-accent';
import { SITE_NAME, SITE_URL } from '@/lib/site-config';

interface StoreProduct {
  id: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  price: string;
  stock: number;
  isService?: boolean;
  isAvailable?: boolean;
  featured?: boolean;
  categoryId: string | null;
  category: { id: string; name: string } | null;
  unit?: string;
  sellByWeight?: boolean;
  sellByPieceVariableWeight?: boolean;
  estimatedPieceWeight?: string | number | null;
  maxWeightMarginGrams?: number | null;
  wholesalePrice?: string | number | null;
  wholesaleMinQty?: string | number | null;
  priceEntries?: PublicPriceEntry[];
}

interface StorePromotion {
  id: string;
  name: string;
  type: string;
  value: string;
  scope: string;
  categoryId: string | null;
  productIds: string[];
  paymentMethod?: string | null;
  minPurchase?: string | null;
}

interface DeliveryConfig {
  pickupEnabled?: boolean;
  pickupInstructions?: string;
  deliveryEnabled?: boolean;
  catalogOnly?: boolean;
  coverageArea?: string;
  feeMode?: 'FREE' | 'FIXED' | 'COORDINATE';
  fixedFee?: number;
  freeAbove?: number | null;
  minOrder?: number | null;
  estimatedTime?: string;
  whatsappNumber?: string;
  allowMpOnline?: boolean;
  zones?: Array<{ id: string; name: string; fee: number; estimatedTime?: string }>;
}

interface StoreTenant {
  id: string;
  name: string;
  slug: string;
  address: string | null;
  phone: string | null;
  logoUrl?: string | null;
  businessProfile?: string;
  deliveryModes?: string[];
  deliveryConfig?: DeliveryConfig | null;
  menuBannerUrl?: string | null;
  menuSubtitle?: string | null;
  menuAccentColor?: string | null;
  themeAccentColor?: string | null;
  menuTheme?: 'DARK' | 'LIGHT';
  mpConnected?: boolean;
  hasBooking?: boolean;
  whatsappBubblePhone?: string | null;
}

interface StoreData {
  tenant: StoreTenant;
  categories: Array<{ id: string; name: string }>;
  products: StoreProduct[];
  promotions: StorePromotion[];
  publicPriceLists?: PublicPriceList[];
  canOrderOnline?: boolean;
  catalogOnly?: boolean;
}

interface LiveShippingQuote {
  id: string;
  provider: 'ZIPPIN' | 'ENVIOPACK';
  carrier: string;
  serviceName: string;
  deliveryType: 'HOME' | 'BRANCH';
  price: number;
  estimatedDays: string;
}

interface CartItem {
  productId: string;
  name: string;
  imageUrl: string | null;
  price: number;
  retailPrice?: number;
  wholesalePrice?: number | null;
  wholesaleMinQty?: number | null;
  isWholesale?: boolean;
  qty: number;
  maxStock: number;
}

const COUNTRY_CODES = [
  { iso: 'AR', dial: '54',  label: 'AR +54',  placeholder: '11 5544-3322', minDigits: 10 },
  { iso: 'UY', dial: '598', label: 'UY +598', placeholder: '99 123 456',   minDigits: 8 },
  { iso: 'CL', dial: '56',  label: 'CL +56',  placeholder: '9 8765 4321',  minDigits: 9 },
  { iso: 'PY', dial: '595', label: 'PY +595', placeholder: '981 123 456',  minDigits: 9 },
  { iso: 'BR', dial: '55',  label: 'BR +55',  placeholder: '11 91234-5678', minDigits: 10 },
  { iso: 'BO', dial: '591', label: 'BO +591', placeholder: '71234567',     minDigits: 8 },
  { iso: 'PE', dial: '51',  label: 'PE +51',  placeholder: '987 654 321',  minDigits: 9 },
  { iso: 'MX', dial: '52',  label: 'MX +52',  placeholder: '55 1234 5678', minDigits: 10 },
  { iso: 'ES', dial: '34',  label: 'ES +34',  placeholder: '612 345 678',  minDigits: 9 },
  { iso: 'US', dial: '1',   label: 'US +1',   placeholder: '305 555 0199', minDigits: 10 },
];

interface CustomerPortalOrder {
  id: string;
  orderNumber: number;
  status: 'PENDING' | 'PREPARING' | 'READY' | 'DELIVERED' | 'CANCELLED';
  orderType: string;
  deliveryAddress: string | null;
  deliveryZone: string | null;
  shippingCarrier: string | null;
  shippingServiceName: string | null;
  trackingNumber: string | null;
  items: Array<{ name: string; quantity: number; subtotal: number }>;
  total: string | number;
  pointsEarned?: number;
  createdAt: string;
}

interface CustomerPortalSession {
  client: {
    id: string;
    name: string;
    document: string | null;
    phone: string | null;
    pointsBalance: number;
    loyaltyEnabled: boolean;
    pointsLabel: string;
  };
  orders: CustomerPortalOrder[];
}

function buildPublicTrackingUrl(carrier: string | null | undefined, code: string | null | undefined): string | null {
  if (!carrier || !code?.trim()) return null;
  const c = carrier.toLowerCase();
  const q = encodeURIComponent(code.trim());
  if (c.includes('correo argentino')) return `https://www.correoargentino.com.ar/formularios/e-commerce?id=${q}`;
  if (c.includes('andreani')) return `https://www.andreani.com/#!/informacionEnvio/${q}`;
  if (c.includes('oca')) return `https://www.oca.com.ar/Busquedas/Envios?numeroEnvio=${q}`;
  if (c.includes('via cargo') || c.includes('vía cargo')) return `https://www.viacargo.com.ar/tracking?guia=${q}`;
  return null;
}

const CUSTOMER_ORDER_STATUS: Record<string, { label: string; cls: string }> = {
  PENDING:   { label: 'Recibido',          cls: 'bg-amber-100 text-amber-800 border-amber-200' },
  PREPARING: { label: 'Armando pedido',    cls: 'bg-blue-100 text-blue-800 border-blue-200' },
  READY:     { label: 'Listo / En camino', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  DELIVERED: { label: 'Entregado',         cls: 'bg-slate-100 text-slate-700 border-slate-200' },
  CANCELLED: { label: 'Cancelado',         cls: 'bg-red-100 text-red-700 border-red-200' },
};

const fmtARS = (n: number | string) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(Number(n));

/** Determina si un hex es oscuro para garantizar texto blanco (#fff) o oscuro (#0f172a) con contraste WCAG AA+ */
function isHexDark(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return true;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum < 0.62;
}

function getPromo(p: StoreProduct, promos: StorePromotion[]): { pct: number; finalPrice: number; basePrice: number } | null {
  const basePrice = Number(p.price);
  let best = 0;
  for (const pr of promos) {
    if (pr.type !== 'PERCENTAGE' || pr.paymentMethod || (pr.minPurchase && Number(pr.minPurchase) > 0)) continue;
    const ok =
      pr.scope === 'ALL' ||
      (pr.scope === 'CATEGORY' && pr.categoryId === p.categoryId) ||
      (pr.scope === 'PRODUCTS' && (pr.productIds ?? []).includes(p.id));
    if (ok) {
      const v = Number(pr.value);
      if (v > best && v <= 100) best = v;
    }
  }
  if (best <= 0) return null;
  return { pct: best, basePrice, finalPrice: Math.round(basePrice * (1 - best / 100)) };
}

export default function OnlineStorePage() {
  const params = useParams();
  const slug = String(params?.slug || '');
  const apiBase = typeof window !== 'undefined' ? '/backend-api' : (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api').replace(/\/+$/, '');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<StoreData | null>(null);
  // Tienda pública siempre en Modo Claro limpio (sin toggle oscuro)
  const theme = 'LIGHT' as const;

  // Filtros y orden
  const [search, setSearch] = useState('');
  const [selectedCat, setSelectedCat] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<'FEATURED' | 'PRICE_ASC' | 'PRICE_DESC' | 'NAME'>('FEATURED');
  const [onlyInStock, setOnlyInStock] = useState(false);
  const [onlyPromos, setOnlyPromos] = useState(false);

  // Ficha de producto
  const [detailProduct, setDetailProduct] = useState<StoreProduct | null>(null);
  const [detailQty, setDetailQty] = useState(1);

  // Carrito y checkout
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutStep, setCheckoutStep] = useState<'CART' | 'FORM'>('CART');
  const [orderType, setOrderType] = useState<'TAKEAWAY' | 'DELIVERY'>('DELIVERY');
  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerDni, setCustomerDni] = useState('');
  const [phoneDial, setPhoneDial] = useState('54');
  const [customerPhone, setCustomerPhone] = useState('');

  // Portal "Mis pedidos" (acceso por DNI + Teléfono)
  const [myOrdersOpen, setMyOrdersOpen] = useState(false);
  const [lookupDni, setLookupDni] = useState('');
  const [lookupDial, setLookupDial] = useState('54');
  const [lookupPhone, setLookupPhone] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [portalSession, setPortalSession] = useState<CustomerPortalSession | null>(null);
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [deliveryFloor, setDeliveryFloor] = useState('');
  const [deliveryCity, setDeliveryCity] = useState('');
  const [deliveryPostalCode, setDeliveryPostalCode] = useState('');
  const [deliveryZone, setDeliveryZone] = useState('');
  const [liveQuotes, setLiveQuotes] = useState<LiveShippingQuote[]>([]);
  const [selectedQuoteId, setSelectedQuoteId] = useState<string>('');
  const [loadingQuotes, setLoadingQuotes] = useState(false);
  const [deliveryNotes, setDeliveryNotes] = useState('');
  const [orderNotes, setOrderNotes] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'WHATSAPP' | 'MERCADOPAGO'>('WHATSAPP');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Confirmación / QR MP
  const [confirmedOrder, setConfirmedOrder] = useState<{
    id: string;
    orderNumber: number;
    total: number;
    orderType: string;
    deliveryAddress: string | null;
    mpQr?: { qrData: string; amount: number; status: 'PENDING' | 'APPROVED'; error?: string } | null;
  } | null>(null);

  useEffect(() => {
    if (!slug) return;
    setLoading(true);
    fetch(`${apiBase}/menu/public/${encodeURIComponent(slug)}`)
      .then(async (res) => {
        if (!res.ok) throw new Error('Tienda no encontrada');
        const json: StoreData = await res.json();
        if (json.tenant?.businessProfile === 'GASTRONOMY') {
          window.location.replace(`/carta/${encodeURIComponent(slug)}`);
          return;
        }
        if (json.tenant?.businessProfile === 'SERVICES' && json.tenant?.hasBooking && (json.products?.length ?? 0) === 0) {
          window.location.replace(`/reservas/${encodeURIComponent(slug)}`);
          return;
        }
        setData(json);
        const modes = (json.tenant?.deliveryModes ?? ['TAKEAWAY', 'DELIVERY']).filter((m) => m !== 'TABLE');
        if (modes.length > 0 && !modes.includes('DELIVERY')) {
          setOrderType('TAKEAWAY');
        }
      })
      .catch((e) => setError(e?.message || 'Error al cargar la tienda'))
      .finally(() => setLoading(false));
  }, [slug, apiBase]);

  // Polling automático si el cliente pagó con QR Mercado Pago
  useEffect(() => {
    const qr = confirmedOrder?.mpQr;
    if (!confirmedOrder || !qr || !qr.qrData || qr.status === 'APPROVED') return;
    let cancelled = false;
    const timer = setInterval(async () => {
      try {
        const r = await fetch(
          `${apiBase}/menu/public/${encodeURIComponent(slug)}/orders/${encodeURIComponent(confirmedOrder.id)}/mp-status`,
        );
        if (!r.ok || cancelled) return;
        const j = await r.json();
        if (j.status === 'APPROVED') {
          setConfirmedOrder((prev) =>
            prev && prev.mpQr ? { ...prev, mpQr: { ...prev.mpQr, status: 'APPROVED' } } : prev,
          );
        }
      } catch { /* ignore */ }
    }, 4000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [confirmedOrder, slug, apiBase]);

  const products = useMemo(() => (data?.products ?? []).filter((p) => !p.isService), [data?.products]);
  const promotions = data?.promotions ?? [];
  const categories = data?.categories ?? [];
  const deliveryCfg = data?.tenant.deliveryConfig ?? null;
  const deliveryZones = Array.isArray(deliveryCfg?.zones) ? deliveryCfg!.zones : [];
  const allowedModes = useMemo(() => {
    const cfg = data?.tenant.deliveryConfig;
    if (cfg && (cfg.pickupEnabled !== undefined || cfg.deliveryEnabled !== undefined)) {
      const m: Array<'TAKEAWAY' | 'DELIVERY'> = [];
      if (cfg.deliveryEnabled !== false) m.push('DELIVERY');
      if (cfg.pickupEnabled !== false) m.push('TAKEAWAY');
      return m;
    }
    const raw = (data?.tenant.deliveryModes ?? ['TAKEAWAY', 'DELIVERY']).filter((m) => m === 'TAKEAWAY' || m === 'DELIVERY') as Array<'TAKEAWAY' | 'DELIVERY'>;
    return raw.length > 0 ? raw : (['TAKEAWAY', 'DELIVERY'] as Array<'TAKEAWAY' | 'DELIVERY'>);
  }, [data?.tenant.deliveryModes, data?.tenant.deliveryConfig]);
  const mpOnlineAvailable = Boolean(data?.tenant.mpConnected && deliveryCfg?.allowMpOnline !== false);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = products.filter((p) => {
      if (selectedCat !== 'ALL' && p.categoryId !== selectedCat) return false;
      if (onlyInStock && (p.stock <= 0 || p.isAvailable === false)) return false;
      if (onlyPromos && !getPromo(p, promotions)) return false;
      if (q && !p.name.toLowerCase().includes(q) && !(p.description ?? '').toLowerCase().includes(q)) return false;
      return true;
    });
    list = [...list].sort((a, b) => {
      const pa = getPromo(a, promotions)?.finalPrice ?? Number(a.price);
      const pb = getPromo(b, promotions)?.finalPrice ?? Number(b.price);
      if (sortBy === 'PRICE_ASC') return pa - pb;
      if (sortBy === 'PRICE_DESC') return pb - pa;
      if (sortBy === 'NAME') return a.name.localeCompare(b.name);
      return Number(Boolean(b.featured)) - Number(Boolean(a.featured)) || a.name.localeCompare(b.name);
    });
    return list;
  }, [products, promotions, search, selectedCat, onlyInStock, onlyPromos, sortBy]);

  const categoryCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of products) {
      if (p.categoryId) map.set(p.categoryId, (map.get(p.categoryId) ?? 0) + 1);
    }
    return map;
  }, [products]);

  const applyStoreWholesale = (item: CartItem): CartItem => {
    if (item.wholesalePrice == null || item.wholesaleMinQty == null || item.wholesaleMinQty <= 0) return item;
    const qualifies = item.qty >= item.wholesaleMinQty;
    const retail = item.retailPrice ?? item.price;
    return {
      ...item,
      retailPrice: retail,
      price: qualifies ? item.wholesalePrice : retail,
      isWholesale: qualifies,
    };
  };

  const addToCart = (p: StoreProduct, qtyToAdd = 1) => {
    if (p.stock <= 0 || p.isAvailable === false) return;
    const price = getPromo(p, promotions)?.finalPrice ?? Number(p.price);
    const wPrice = p.wholesalePrice != null ? Number(p.wholesalePrice) : null;
    const wMin = p.wholesaleMinQty != null ? Number(p.wholesaleMinQty) : null;
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.productId === p.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = applyStoreWholesale({ ...next[idx], qty: Math.min(p.stock, next[idx].qty + qtyToAdd) });
        return next;
      }
      return [
        ...prev,
        applyStoreWholesale({
          productId: p.id,
          name: p.name,
          imageUrl: p.imageUrl,
          price,
          retailPrice: price,
          wholesalePrice: wPrice,
          wholesaleMinQty: wMin,
          qty: Math.min(p.stock, qtyToAdd),
          maxStock: p.stock,
        }),
      ];
    });
  };

  const updateCartQty = (productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((i) => (i.productId === productId ? applyStoreWholesale({ ...i, qty: Math.min(i.maxStock, i.qty + delta) }) : i))
        .filter((i) => i.qty > 0),
    );
  };

  const cartCount = cart.reduce((s, i) => s + i.qty, 0);
  const cartSubtotal = cart.reduce((s, i) => s + i.price * i.qty, 0);

  // Cotización en vivo por Código Postal (Zippin / Envíopack) si el comercio conectó correo
  useEffect(() => {
    const cp = deliveryPostalCode.replace(/\D/g, '');
    if (orderType !== 'DELIVERY' || cp.length < 4 || !slug) {
      setLiveQuotes([]);
      setSelectedQuoteId('');
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      setLoadingQuotes(true);
      fetch(`${apiBase}/shipping/public/${encodeURIComponent(slug)}/quote?postalCode=${encodeURIComponent(cp)}&declaredValue=${Math.max(100, Math.round(cartSubtotal))}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((json) => {
          if (cancelled || !json) return;
          const q: LiveShippingQuote[] = Array.isArray(json.quotes) ? json.quotes : [];
          setLiveQuotes(q);
          setSelectedQuoteId((prev) => (q.some((x) => x.id === prev) ? prev : (q[0]?.id ?? '')));
        })
        .catch(() => {
          if (!cancelled) {
            setLiveQuotes([]);
            setSelectedQuoteId('');
          }
        })
        .finally(() => {
          if (!cancelled) setLoadingQuotes(false);
        });
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [orderType, deliveryPostalCode, slug, apiBase, cartSubtotal]);

  const selectedLiveQuote = useMemo(
    () => liveQuotes.find((q) => q.id === selectedQuoteId) ?? null,
    [liveQuotes, selectedQuoteId],
  );

  const computedDeliveryFee = useMemo(() => {
    if (orderType !== 'DELIVERY') return 0;
    if (deliveryCfg?.freeAbove && deliveryCfg.freeAbove > 0 && cartSubtotal >= deliveryCfg.freeAbove) return 0;
    if (selectedLiveQuote) return Number(selectedLiveQuote.price || 0);
    if (!deliveryCfg) return 0;
    if (deliveryZone && deliveryZones.length > 0) {
      const z = deliveryZones.find((x) => x.name.toLowerCase() === deliveryZone.trim().toLowerCase());
      if (z) return Number(z.fee || 0);
    }
    if (deliveryCfg.feeMode === 'FIXED') return Number(deliveryCfg.fixedFee || 0);
    return 0;
  }, [orderType, deliveryCfg, selectedLiveQuote, deliveryZone, deliveryZones, cartSubtotal]);

  const finalTotal = cartSubtotal + computedDeliveryFee;
  const freeAbove = deliveryCfg?.freeAbove && deliveryCfg.freeAbove > 0 ? deliveryCfg.freeAbove : 0;
  const remainingFree = freeAbove > 0 && cartSubtotal < freeAbove ? freeAbove - cartSubtotal : 0;
  const belowMinOrder = Boolean(orderType === 'DELIVERY' && deliveryCfg?.minOrder && deliveryCfg.minOrder > 0 && cartSubtotal < deliveryCfg.minOrder);

  const selectedCountry = COUNTRY_CODES.find((c) => c.dial === phoneDial) ?? COUNTRY_CODES[0];
  const selectedLookupCountry = COUNTRY_CODES.find((c) => c.dial === lookupDial) ?? COUNTRY_CODES[0];

  // Cargar sesión guardada de "Mis pedidos" para autocompletar checkout
  useEffect(() => {
    if (!slug || typeof window === 'undefined') return;
    try {
      const raw = window.localStorage.getItem(`prisma_store_customer_${slug}`);
      if (!raw) return;
      const saved = JSON.parse(raw) as { dni?: string; dial?: string; phone?: string; name?: string };
      if (saved.dni) {
        setLookupDni(saved.dni);
        setCustomerDni((prev) => prev || saved.dni!);
      }
      if (saved.dial) {
        setLookupDial(saved.dial);
        setPhoneDial(saved.dial);
      }
      if (saved.phone) {
        setLookupPhone(saved.phone);
        setCustomerPhone((prev) => prev || saved.phone!);
      }
      if (saved.name) {
        setCustomerName((prev) => prev || saved.name!);
      }
    } catch { /* ignore */ }
  }, [slug]);

  const fetchMyOrders = async (dniVal: string, dialVal: string, phoneVal: string) => {
    setLookupError(null);
    const cleanDni = dniVal.replace(/\D/g, '');
    const cleanPhoneDigits = phoneVal.replace(/\D/g, '');
    const country = COUNTRY_CODES.find((c) => c.dial === dialVal) ?? COUNTRY_CODES[0];
    if (cleanDni.length < 6) {
      setLookupError('Ingresá un DNI válido (al menos 6 dígitos).');
      return;
    }
    if (cleanPhoneDigits.length < country.minDigits) {
      setLookupError(`Ingresá un teléfono válido (${country.minDigits} dígitos sin 0 ni 15).`);
      return;
    }
    const fullPhone = dialVal === '54' ? `+54 9 ${cleanPhoneDigits}` : `+${dialVal} ${cleanPhoneDigits}`;
    setLookupLoading(true);
    try {
      const res = await fetch(`${apiBase}/menu/public/${encodeURIComponent(slug)}/my-orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dni: cleanDni, phone: fullPhone }),
      });
      const json = await res.json();
      if (!res.ok) {
        setLookupError(json.error || 'No se encontró a nadie con esos datos.');
        setPortalSession(null);
        return;
      }
      setPortalSession(json);
      setCustomerName((prev) => prev || json.client?.name || '');
      setCustomerDni(cleanDni);
      setPhoneDial(dialVal);
      setCustomerPhone(cleanPhoneDigits);
      try {
        window.localStorage.setItem(
          `prisma_store_customer_${slug}`,
          JSON.stringify({ dni: cleanDni, dial: dialVal, phone: cleanPhoneDigits, name: json.client?.name || '' }),
        );
      } catch { /* ignore */ }
    } catch {
      setLookupError('No pudimos consultar tus pedidos. Intentá nuevamente.');
    } finally {
      setLookupLoading(false);
    }
  };

  const handleCheckoutSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    if (cart.length === 0) return;
    if (customerName.trim().length < 2) {
      setSubmitError('Ingresá tu nombre completo.');
      return;
    }
    const cleanDni = customerDni.replace(/\D/g, '');
    if (cleanDni.length < 6) {
      setSubmitError('Ingresá tu DNI (solo números, al menos 6 dígitos).');
      return;
    }
    const digits = customerPhone.replace(/\D/g, '');
    if (digits.length < selectedCountry.minDigits) {
      setSubmitError(`Ingresá tu WhatsApp (${selectedCountry.minDigits} dígitos sin 0 ni 15).`);
      return;
    }
    if (orderType === 'DELIVERY' && !deliveryAddress.trim()) {
      setSubmitError('Ingresá la calle y altura para el envío.');
      return;
    }
    if (orderType === 'DELIVERY' && liveQuotes.length === 0 && deliveryZones.length > 0 && !deliveryZone.trim()) {
      setSubmitError('Elegí tu zona o barrio.');
      return;
    }
    if (belowMinOrder && deliveryCfg?.minOrder) {
      setSubmitError(`El monto mínimo para envío a domicilio es ${fmtARS(deliveryCfg.minOrder)}.`);
      return;
    }

    const fullPhone = phoneDial === '54' ? `+54 9 ${digits}` : `+${phoneDial} ${digits}`;
    const cityCp = [deliveryCity.trim(), deliveryPostalCode.trim() ? `CP ${deliveryPostalCode.trim()}` : ''].filter(Boolean).join(', ');
    const combinedAddr = [deliveryAddress.trim(), deliveryFloor.trim(), cityCp].filter(Boolean).join(' · ');

    setSubmitting(true);
    try {
      const res = await fetch(`${apiBase}/menu/public/${encodeURIComponent(slug)}/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderType,
          customerName: customerName.trim(),
          customerEmail: customerEmail.trim() || null,
          customerDni: cleanDni,
          customerPhone: fullPhone,
          deliveryAddress: combinedAddr || null,
          deliveryZone: orderType === 'DELIVERY' && deliveryZone.trim() ? deliveryZone.trim() : null,
          deliveryNotes: orderType === 'DELIVERY' && deliveryNotes.trim() ? deliveryNotes.trim() : null,
          shippingCarrier: orderType === 'DELIVERY' && selectedLiveQuote ? selectedLiveQuote.carrier : null,
          shippingServiceName: orderType === 'DELIVERY' && selectedLiveQuote ? selectedLiveQuote.serviceName : null,
          shippingQuotePrice: orderType === 'DELIVERY' && selectedLiveQuote ? selectedLiveQuote.price : null,
          paymentMethod: mpOnlineAvailable ? paymentMethod : 'WHATSAPP',
          notes: orderNotes.trim() || null,
          items: cart.map((i) => ({ productId: i.productId, quantity: i.qty })),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'No se pudo enviar el pedido');

      setConfirmedOrder({
        id: json.id,
        orderNumber: json.orderNumber,
        total: Number(json.total),
        orderType: json.orderType,
        deliveryAddress: json.deliveryAddress ?? null,
        mpQr: json.mpQr
          ? {
              qrData: json.mpQr.qrData || '',
              amount: Number(json.total),
              status: 'PENDING',
              error: json.mpQr.error,
            }
          : null,
      });
      setCart([]);
      setCartOpen(false);
      setCheckoutStep('CART');
      try {
        window.localStorage.setItem(
          `prisma_store_customer_${slug}`,
          JSON.stringify({ dni: cleanDni, dial: phoneDial, phone: digits, name: customerName.trim() }),
        );
        setLookupDni(cleanDni);
        setLookupDial(phoneDial);
        setLookupPhone(digits);
      } catch { /* ignore */ }
    } catch (err: any) {
      setSubmitError(err?.message || 'Error al procesar el pedido');
    } finally {
      setSubmitting(false);
    }
  };

  const isLight = theme === 'LIGHT';
  // Prioriza el color propio de la tienda (menuAccentColor), luego el del sistema (themeAccentColor), o índigo vibrante en Claro
  const rawTenantHex = data?.tenant.menuAccentColor || data?.tenant.themeAccentColor || null;
  const accentHex = rawTenantHex || (isLight ? '#4f46e5' : '#f5ba46');
  const accentTextHex = isHexDark(accentHex) ? '#ffffff' : '#0f172a';
  const primaryBtnStyle: React.CSSProperties = { backgroundColor: accentHex, color: accentTextHex };
  const accentStyle = useMemo(
    () => computeThemeAccentCssVars(accentHex, isLight) as React.CSSProperties,
    [accentHex, isLight],
  );

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-slate-900" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-900 flex items-center justify-center p-6">
        <div className="max-w-md text-center space-y-2 bg-white border border-slate-200 rounded-2xl p-8 shadow-sm">
          <Store className="w-10 h-10 text-slate-400 mx-auto" />
          <h1 className="text-lg font-bold">Tienda no encontrada</h1>
          <p className="text-sm text-slate-500">{error || 'Verificá el enlace con el comercio.'}</p>
        </div>
      </div>
    );
  }

  const waTarget = (deliveryCfg?.whatsappNumber || data.tenant.phone || '').replace(/\D/g, '');

  return (
    <div
      style={accentStyle}
      className="public-light-surface min-h-screen flex flex-col transition-colors bg-slate-50 text-slate-900"
    >
      {/* ═══ HEADER DE E-COMMERCE STICKY ═══ */}
      <header
        className={`sticky top-0 z-30 border-b backdrop-blur-md ${
          isLight ? 'bg-white/95 border-slate-200' : 'bg-[#101624]/95 border-white/10'
        }`}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          {/* Marca */}
          <div className="flex items-center gap-2.5 min-w-0 flex-shrink-0">
            {data.tenant.logoUrl ? (
              <img
                src={data.tenant.logoUrl}
                alt={data.tenant.name}
                className="w-9 h-9 rounded-xl object-cover border border-black/10"
              />
            ) : (
              <div className="w-9 h-9 rounded-xl bg-gold/15 border border-gold/30 flex items-center justify-center">
                <Store className="w-4 h-4 text-gold" />
              </div>
            )}
            <span className="font-extrabold text-sm sm:text-base tracking-tight truncate max-w-[140px] sm:max-w-[220px]">
              {data.tenant.name}
            </span>
          </div>

          {/* Buscador central (desktop) */}
          <div className="hidden md:flex flex-1 max-w-md relative">
            <Search className="w-4 h-4 opacity-40 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar productos..."
              className={`w-full pl-10 pr-4 py-2 rounded-full text-sm border outline-none transition-colors ${
                isLight
                  ? 'bg-slate-100 border-slate-200 focus:bg-white focus:border-slate-400 text-slate-900 placeholder:text-slate-400'
                  : 'bg-white/5 border-white/10 focus:border-gold text-white placeholder:text-white/35'
              }`}
            />
          </div>

          {/* Acciones derecha */}
          <div className="flex items-center gap-2 flex-shrink-0">
            {data.tenant.hasBooking && (
              <div className={`hidden sm:inline-flex p-0.5 rounded-full border text-xs font-bold ${isLight ? 'bg-slate-100 border-slate-200' : 'bg-white/5 border-white/10'}`}>
                <span style={primaryBtnStyle} className="px-3 py-1 rounded-full shadow-xs">Tienda</span>
                <a
                  href={`/reservas/${encodeURIComponent(slug)}`}
                  className={`px-3 py-1 rounded-full transition-colors ${isLight ? 'text-slate-600 hover:text-slate-900' : 'text-white/70 hover:text-white'}`}
                >
                  Turnos
                </a>
              </div>
            )}

            {!(data.canOrderOnline === false || data.catalogOnly || data.tenant.deliveryConfig?.catalogOnly) && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setMyOrdersOpen(true);
                    setLookupError(null);
                    if (!portalSession && lookupDni && lookupPhone) {
                      void fetchMyOrders(lookupDni, lookupDial, lookupPhone);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition-colors"
                >
                  <ClipboardList className="w-3.5 h-3.5" style={{ color: accentHex }} />
                  <span className="hidden sm:inline">Mis pedidos</span>
                </button>

                <button
                  type="button"
                  onClick={() => { setCheckoutStep('CART'); setCartOpen(true); }}
                  style={primaryBtnStyle}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full font-extrabold text-xs sm:text-sm shadow-md transition-all hover:opacity-95 active:scale-95"
                >
                  <ShoppingBag className="w-4 h-4" />
                  <span className="tabular-nums">{cartCount}</span>
                  {cartSubtotal > 0 && (
                    <span className="hidden sm:inline border-l border-current/25 pl-2 tabular-nums">
                      {fmtARS(cartSubtotal)}
                    </span>
                  )}
                </button>
              </>
            )}
          </div>
        </div>

        {/* Buscador mobile */}
        <div className="md:hidden px-4 pb-3 flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 opacity-40 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar productos..."
              className={`w-full pl-9 pr-3 py-2 rounded-full text-xs border outline-none ${
                isLight ? 'bg-slate-100 border-slate-200 text-slate-900' : 'bg-white/5 border-white/10 text-white'
              }`}
            />
          </div>
          {data.tenant.hasBooking && (
            <a
              href={`/reservas/${encodeURIComponent(slug)}`}
              className={`px-3 py-2 rounded-full text-xs font-bold border whitespace-nowrap ${
                isLight ? 'bg-slate-100 border-slate-200 text-slate-700' : 'bg-white/5 border-white/15 text-white/80'
              }`}
            >
              Turnos →
            </a>
          )}
        </div>
      </header>

      {/* ═══ BANNER + BARRA DE BENEFICIOS ═══ */}
      {(data.tenant.menuBannerUrl || data.tenant.menuSubtitle) && (
        <section className="max-w-7xl w-full mx-auto px-4 sm:px-6 pt-5">
          <div className={`relative rounded-3xl overflow-hidden border ${isLight ? 'bg-white border-slate-200' : 'bg-[#101624] border-white/10'}`}>
            {data.tenant.menuBannerUrl && (
              <img
                src={data.tenant.menuBannerUrl}
                alt={data.tenant.name}
                className="w-full h-36 sm:h-52 object-cover"
              />
            )}
            {data.tenant.menuSubtitle && (
              <div className={`px-5 py-3.5 ${data.tenant.menuBannerUrl ? 'border-t border-current/10' : ''}`}>
                <p className="text-sm font-medium opacity-80">{data.tenant.menuSubtitle}</p>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Tira de confianza / envíos */}
      <section className="max-w-7xl w-full mx-auto px-4 sm:px-6 pt-4">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {allowedModes.includes('DELIVERY') && (
            <span className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border font-medium ${isLight ? 'bg-white border-slate-200 text-slate-700' : 'bg-white/5 border-white/10 text-white/80'}`}>
              <Truck className="w-3.5 h-3.5 text-gold" />
              {freeAbove > 0
                ? `Envío gratis desde ${fmtARS(freeAbove)}`
                : deliveryCfg?.feeMode === 'FREE'
                  ? 'Envíos gratis'
                  : 'Envíos a domicilio'}
              {deliveryCfg?.estimatedTime ? ` · ${deliveryCfg.estimatedTime}` : ''}
            </span>
          )}
          {allowedModes.includes('DELIVERY') && deliveryCfg?.coverageArea && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border font-semibold bg-white border-slate-200 text-slate-700">
              <MapPin className="w-3.5 h-3.5 text-gold" /> Envíos en: {deliveryCfg.coverageArea}
            </span>
          )}
          {allowedModes.includes('TAKEAWAY') && (
            <span className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border font-medium ${isLight ? 'bg-white border-slate-200 text-slate-700' : 'bg-white/5 border-white/10 text-white/80'}`}>
              <Store className="w-3.5 h-3.5 text-gold" /> Retiro en local
            </span>
          )}
          {mpOnlineAvailable && (
            <span className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border font-medium ${isLight ? 'bg-white border-slate-200 text-slate-700' : 'bg-white/5 border-white/10 text-white/80'}`}>
              <QrCode className="w-3.5 h-3.5 text-sky-500" /> Pagá con QR Mercado Pago
            </span>
          )}
          {waTarget && (
            <a
              href={`https://wa.me/${waTarget}`}
              target="_blank"
              rel="noopener noreferrer"
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border font-medium transition-colors ${isLight ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100' : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300 hover:bg-emerald-500/20'}`}
            >
              <MessageCircle className="w-3.5 h-3.5" /> Consultas por WhatsApp
            </a>
          )}
        </div>
      </section>

      {/* ═══ CUERPO PRINCIPAL: SIDEBAR CATEGORÍAS + GRILLA E-COMMERCE ═══ */}
      <main className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 flex-1 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Sidebar categorías (desktop) */}
        <aside className="hidden lg:block lg:col-span-3 space-y-4 sticky top-20">
          <div className={`rounded-2xl border p-4 space-y-2 ${isLight ? 'bg-white border-slate-200' : 'bg-[#101624] border-white/10'}`}>
            <p className="text-xs font-extrabold uppercase tracking-wider opacity-50 mb-2">Categorías</p>
            <button
              type="button"
              onClick={() => setSelectedCat('ALL')}
              style={selectedCat === 'ALL' ? primaryBtnStyle : undefined}
              className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold transition-colors ${
                selectedCat === 'ALL'
                  ? 'font-bold shadow-sm'
                  : isLight ? 'hover:bg-slate-100 text-slate-700' : 'hover:bg-white/5 text-white/75'
              }`}
            >
              <span>Todos los productos</span>
              <span className="opacity-80 tabular-nums">{products.length}</span>
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCat(cat.id)}
                style={selectedCat === cat.id ? primaryBtnStyle : undefined}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold transition-colors ${
                  selectedCat === cat.id
                    ? 'font-bold shadow-sm'
                    : isLight ? 'hover:bg-slate-100 text-slate-700' : 'hover:bg-white/5 text-white/75'
                }`}
              >
                <span className="truncate">{cat.name}</span>
                <span className="opacity-80 tabular-nums">{categoryCounts.get(cat.id) ?? 0}</span>
              </button>
            ))}
          </div>

          <div className={`rounded-2xl border p-4 space-y-2.5 ${isLight ? 'bg-white border-slate-200' : 'bg-[#101624] border-white/10'}`}>
            <p className="text-xs font-extrabold uppercase tracking-wider opacity-50 flex items-center gap-1.5">
              <SlidersHorizontal className="w-3.5 h-3.5" /> Filtros
            </p>
            <label className="flex items-center gap-2 text-xs cursor-pointer select-none">
              <input type="checkbox" checked={onlyInStock} onChange={(e) => setOnlyInStock(e.target.checked)} className="w-4 h-4 rounded accent-gold" />
              <span>Solo disponibles en stock</span>
            </label>
            {promotions.length > 0 && (
              <label className="flex items-center gap-2 text-xs cursor-pointer select-none">
                <input type="checkbox" checked={onlyPromos} onChange={(e) => setOnlyPromos(e.target.checked)} className="w-4 h-4 rounded accent-gold" />
                <span>Solo en oferta</span>
              </label>
            )}
          </div>
        </aside>

        {/* Columna derecha: Chips mobile + barra orden + Grilla de productos */}
        <section className="lg:col-span-9 space-y-4">
          {/* Chips categorías mobile */}
          <div className="lg:hidden flex items-center gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setSelectedCat('ALL')}
              style={selectedCat === 'ALL' ? primaryBtnStyle : undefined}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap border ${
                selectedCat === 'ALL'
                  ? 'border-transparent shadow-sm'
                  : isLight ? 'bg-white border-slate-200 text-slate-700' : 'bg-white/5 border-white/10 text-white/75'
              }`}
            >
              Todos ({products.length})
            </button>
            {categories.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedCat(c.id)}
                style={selectedCat === c.id ? primaryBtnStyle : undefined}
                className={`px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap border ${
                  selectedCat === c.id
                    ? 'border-transparent shadow-sm'
                    : isLight ? 'bg-white border-slate-200 text-slate-700' : 'bg-white/5 border-white/10 text-white/75'
                }`}
              >
                {c.name}
              </button>
            ))}
          </div>

          {/* Barra resultados + ordenar */}
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <p className="text-xs font-medium opacity-60">
              {filteredProducts.length} {filteredProducts.length === 1 ? 'producto' : 'productos'}
            </p>
            <CustomSelect
              value={sortBy}
              onChange={(val) => setSortBy(val as 'FEATURED' | 'PRICE_ASC' | 'PRICE_DESC' | 'NAME')}
              options={[
                { value: 'FEATURED', label: 'Ordenar: Destacados' },
                { value: 'PRICE_ASC', label: 'Menor precio' },
                { value: 'PRICE_DESC', label: 'Mayor precio' },
                { value: 'NAME', label: 'Nombre A–Z' },
              ]}
              className="w-[195px]"
              buttonClassName={
                isLight
                  ? '!px-3 !py-1.5 !text-xs font-semibold !bg-white !border-slate-200 !text-slate-700'
                  : '!px-3 !py-1.5 !text-xs font-semibold !bg-[#101624] !border-white/15 !text-white'
              }
            />
          </div>

          {/* Grilla de productos */}
          {filteredProducts.length === 0 ? (
            <div className={`rounded-3xl border p-12 text-center space-y-2 ${isLight ? 'bg-white border-slate-200' : 'bg-[#101624] border-white/10'}`}>
              <Package className="w-10 h-10 opacity-25 mx-auto" />
              <p className="text-sm font-bold">No encontramos productos</p>
              <p className="text-xs opacity-55">Probá limpiando los filtros o buscando otra palabra.</p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3.5">
              {filteredProducts.map((p) => {
                const promo = getPromo(p, promotions);
                const soldOut = p.stock <= 0 || p.isAvailable === false;
                const inCart = cart.find((i) => i.productId === p.id);
                return (
                  <div
                    key={p.id}
                    className={`group rounded-2xl border overflow-hidden flex flex-col justify-between transition-all ${
                      isLight
                        ? 'bg-white border-slate-200 hover:border-slate-300 hover:shadow-md'
                        : 'bg-[#101624] border-white/10 hover:border-gold/40'
                    } ${soldOut ? 'opacity-65' : ''}`}
                  >
                    {/* Imagen */}
                    <button
                      type="button"
                      onClick={() => { setDetailProduct(p); setDetailQty(1); }}
                      className="relative block w-full text-left overflow-hidden"
                    >
                      {p.imageUrl ? (
                        <MediaThumbnail
                          src={p.imageUrl}
                          alt={p.name}
                          kind="product"
                          aspect="4/3"
                          className="w-full rounded-none group-hover:scale-[1.03] transition-transform duration-300"
                          iconClassName="w-8 h-8"
                        />
                      ) : (
                        <div
                          className={`aspect-[4/3] w-full flex items-center justify-center transition-transform duration-300 group-hover:scale-[1.03] ${
                            isLight
                              ? 'bg-gradient-to-br from-slate-100 via-indigo-50/60 to-sky-50/70'
                              : 'bg-gradient-to-br from-white/[0.06] to-white/[0.02]'
                          }`}
                        >
                          <Package className={`w-9 h-9 ${isLight ? 'text-slate-400' : 'text-white/25'}`} />
                        </div>
                      )}
                      {promo && !soldOut && (
                        <span className="absolute top-2.5 left-2.5 px-2.5 py-0.5 rounded-full bg-emerald-500 text-white text-[10px] font-extrabold shadow-sm">
                          -{promo.pct}% OFF
                        </span>
                      )}
                      {soldOut && (
                        <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-full bg-slate-900/85 text-white text-[10px] font-bold">
                          Sin stock
                        </span>
                      )}
                    </button>

                    {/* Info + botón */}
                    <div className="p-3 flex flex-col flex-1 justify-between gap-2.5">
                      <button
                        type="button"
                        onClick={() => { setDetailProduct(p); setDetailQty(1); }}
                        className="text-left space-y-1"
                      >
                        {p.category && (
                          <p className="text-[10px] font-semibold uppercase tracking-wide opacity-50 truncate">
                            {p.category.name}
                          </p>
                        )}
                        <h3 className="text-xs sm:text-sm font-bold leading-snug line-clamp-2">
                          {p.name}
                        </h3>
                        <div className="pt-1">
                          {promo ? (
                            <div className="flex items-baseline gap-1.5 flex-wrap">
                              <span className="text-base font-extrabold tabular-nums">{fmtARS(promo.finalPrice)}</span>
                              <span className="text-[11px] line-through opacity-45 tabular-nums">{fmtARS(promo.basePrice)}</span>
                            </div>
                          ) : (
                            <span className="text-base font-extrabold tabular-nums">
                              {fmtARS(Number(p.price))}
                            </span>
                          )}
                          {!soldOut && p.stock <= 5 && (
                            <p className="text-[10px] font-semibold text-amber-600 dark:text-amber-400 mt-0.5">
                              Últimas {p.stock} u.
                            </p>
                          )}
                          {(p.sellByWeight || p.sellByPieceVariableWeight) && (() => {
                            const basePriceNum = promo ? promo.finalPrice : Number(p.price);
                            const baseKg = p.sellByPieceVariableWeight && Number(p.estimatedPieceWeight) > 0 ? Number(p.estimatedPieceWeight) : 1;
                            const marginG = Number(p.maxWeightMarginGrams) > 0 ? Number(p.maxWeightMarginGrams) : 0;
                            const maxPrice = marginG > 0 ? Math.round(basePriceNum * (baseKg + marginG / 1000)) : null;
                            return (
                              <div
                                className={`mt-1.5 rounded-lg px-2 py-1.5 text-[10px] leading-snug border ${
                                  isLight
                                    ? 'bg-slate-100 border-slate-200 text-black'
                                    : 'bg-white/5 border-white/15 text-white/90'
                                }`}
                              >
                                <span className="font-semibold">Precio aprox.</span> según peso real
                                {marginG > 0 && (
                                  <span className="block mt-0.5">
                                    Variación de peso: <span className="font-bold">±{marginG}g</span>
                                  </span>
                                )}
                                {maxPrice !== null && (
                                  <span className="block font-bold">
                                    Máximo a pagar: {fmtARS(maxPrice)}
                                  </span>
                                )}
                              </div>
                            );
                          })()}
                        </div>
                      </button>

                      {soldOut ? (
                        <span className={`w-full py-2 rounded-xl text-center text-xs font-semibold ${isLight ? 'bg-slate-100 text-slate-400' : 'bg-white/5 text-white/35'}`}>
                          Agotado
                        </span>
                      ) : (data.canOrderOnline === false || data.catalogOnly || data.tenant.deliveryConfig?.catalogOnly) ? (
                        <span className={`w-full py-2 rounded-xl text-center text-xs font-bold ${isLight ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/20'}`}>
                          Disponible · {p.stock} u.
                        </span>
                      ) : inCart ? (
                        <div className={`flex items-center justify-between rounded-xl border p-1 ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-white/5 border-white/15'}`}>
                          <button
                            type="button"
                            onClick={() => updateCartQty(p.id, -1)}
                            className="w-7 h-7 rounded-lg flex items-center justify-center hover:bg-black/5"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="text-xs font-extrabold tabular-nums">{inCart.qty}</span>
                          <button
                            type="button"
                            disabled={inCart.qty >= p.stock}
                            onClick={() => updateCartQty(p.id, 1)}
                            className="w-7 h-7 rounded-lg flex items-center justify-center hover:bg-black/5 disabled:opacity-30"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => addToCart(p, 1)}
                          style={primaryBtnStyle}
                          className="w-full py-2 rounded-xl font-extrabold text-xs shadow-sm transition-all hover:opacity-95 active:scale-[0.98]"
                        >
                          Agregar
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>

      {/* ═══ FOOTER DE TIENDA ═══ */}
      <footer className={`border-t mt-8 ${isLight ? 'bg-white border-slate-200 text-slate-500' : 'bg-[#101624] border-white/10 text-white/50'}`}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <span className={`font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>{data.tenant.name}</span>
            {data.tenant.address && (
              <span className="inline-flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 text-gold" /> {data.tenant.address}
              </span>
            )}
            {data.tenant.phone && (
              <span className="inline-flex items-center gap-1">
                <Phone className="w-3.5 h-3.5 text-gold" /> {data.tenant.phone}
              </span>
            )}
          </div>
          <span className={isLight ? 'text-slate-700 font-medium' : 'text-slate-300 font-medium'}>
            Tienda creada con{' '}
            <a
              href={SITE_URL}
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: accentHex }}
              className="font-extrabold underline underline-offset-2 hover:opacity-80 transition-opacity"
            >
              {SITE_NAME}
            </a>
          </span>
        </div>
      </footer>

      {/* ═══ MODAL FICHA DE PRODUCTO (LIMPIO Y RESPONSIVE) ═══ */}
      {detailProduct && (() => {
        const promo = getPromo(detailProduct, promotions);
        const soldOut = detailProduct.stock <= 0 || detailProduct.isAvailable === false;
        const unitPrice = promo?.finalPrice ?? Number(detailProduct.price);
        const isWeighable = Boolean(detailProduct.sellByWeight || detailProduct.sellByPieceVariableWeight);
        const marginG = Number(detailProduct.maxWeightMarginGrams) > 0 ? Number(detailProduct.maxWeightMarginGrams) : 0;
        const maxPrice = isWeighable && marginG > 0 ? Math.round(unitPrice * (1 + marginG / 1000)) : null;
        return (
          <div
            onClick={() => setDetailProduct(null)}
            className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className={`relative w-full max-w-3xl max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border shadow-2xl grid grid-cols-1 md:grid-cols-2 ${
                isLight ? 'bg-white border-slate-200 text-slate-900' : 'bg-[#101624] border-white/15 text-white'
              }`}
            >
              {/* Botón cerrar flotante consistente en mobile y desktop */}
              <button
                type="button"
                onClick={() => setDetailProduct(null)}
                aria-label="Cerrar detalle"
                className={`absolute top-3.5 right-3.5 z-10 w-9 h-9 rounded-full flex items-center justify-center border shadow-sm transition-colors ${
                  isLight
                    ? 'bg-white/90 hover:bg-slate-100 border-slate-200 text-slate-600'
                    : 'bg-black/50 hover:bg-black/75 border-white/15 text-white/80'
                }`}
              >
                <X className="w-4 h-4" />
              </button>

              {/* Imagen con respiro y sin recortes raros */}
              <div
                className={`p-6 sm:p-8 flex items-center justify-center ${
                  isLight ? 'bg-slate-50 border-b md:border-b-0 md:border-r border-slate-100' : 'bg-white/[0.03] border-b md:border-b-0 md:border-r border-white/10'
                }`}
              >
                {detailProduct.imageUrl ? (
                  <img
                    src={detailProduct.imageUrl}
                    alt={detailProduct.name}
                    className="w-full max-h-[260px] sm:max-h-[340px] object-contain rounded-2xl"
                  />
                ) : (
                  <MediaThumbnail
                    src={null}
                    alt={detailProduct.name}
                    kind="product"
                    aspect="square"
                    className="w-48 h-48 rounded-2xl"
                    iconClassName="w-12 h-12"
                  />
                )}
              </div>

              {/* Info y acciones */}
              <div className="p-5 sm:p-7 flex flex-col justify-between gap-5">
                <div className="space-y-3.5">
                  <div className="space-y-1.5 pr-8">
                    {detailProduct.category && (
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                          isLight ? 'bg-slate-100 text-slate-600' : 'bg-white/10 text-white/70'
                        }`}
                      >
                        {detailProduct.category.name}
                      </span>
                    )}
                    <h2 className="text-xl sm:text-2xl font-extrabold leading-tight tracking-tight">
                      {detailProduct.name}
                    </h2>
                  </div>

                  {/* Precio protagonista */}
                  <div className="flex items-baseline gap-2 flex-wrap pt-1">
                    <span className="text-2xl sm:text-3xl font-black tabular-nums tracking-tight">
                      {fmtARS(unitPrice)}
                    </span>
                    {isWeighable && (
                      <span className={`text-xs font-semibold ${isLight ? 'text-slate-500' : 'text-white/55'}`}>
                        / {detailProduct.unit || 'kg'}
                      </span>
                    )}
                    {promo && (
                      <>
                        <span className="text-sm line-through opacity-45 tabular-nums">{fmtARS(promo.basePrice)}</span>
                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 text-xs font-extrabold">
                          -{promo.pct}%
                        </span>
                      </>
                    )}
                  </div>

                  {/* Aclaración de peso variable si corresponde */}
                  {isWeighable && (
                    <div
                      className={`rounded-xl px-3 py-2 text-xs leading-snug border ${
                        isLight ? 'bg-slate-100 border-slate-200 text-black' : 'bg-white/5 border-white/15 text-white/90'
                      }`}
                    >
                      <span className="font-semibold">Precio aprox.</span> según peso real
                      {marginG > 0 && (
                        <span className="block mt-0.5">
                          Variación de peso: <span className="font-bold">±{marginG}g</span>
                        </span>
                      )}
                      {maxPrice !== null && (
                        <span className="block font-bold">
                          Máximo a pagar: {fmtARS(maxPrice)}
                        </span>
                      )}
                    </div>
                  )}

                  {/* Descripción real del producto (solo si existe) */}
                  {detailProduct.description && (
                    <p className={`text-xs sm:text-sm leading-relaxed ${isLight ? 'text-slate-600' : 'text-white/70'}`}>
                      {detailProduct.description}
                    </p>
                  )}

                  {/* Disponibilidad limpia */}
                  <div className="pt-1">
                    <span
                      className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-bold border ${
                        soldOut
                          ? isLight
                            ? 'bg-rose-50 border-rose-200 text-rose-700'
                            : 'bg-rose-500/10 border-rose-500/25 text-rose-300'
                          : isLight
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                            : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
                      }`}
                    >
                      <span className={`w-2 h-2 rounded-full ${soldOut ? 'bg-rose-500' : 'bg-emerald-500'}`} />
                      {soldOut ? 'Sin stock por el momento' : `Disponible · ${detailProduct.stock} u.`}
                    </span>
                  </div>
                </div>

                {!soldOut && !(data.canOrderOnline === false || data.catalogOnly || data.tenant.deliveryConfig?.catalogOnly) && (
                  <div className="flex items-center gap-2.5 pt-4 border-t border-current/10">
                    <div className={`flex items-center rounded-xl border p-1 ${isLight ? 'border-slate-200 bg-slate-50' : 'border-white/15 bg-white/5'}`}>
                      <button type="button" onClick={() => setDetailQty((q) => Math.max(1, q - 1))} className="w-9 h-9 flex items-center justify-center rounded-lg hover:bg-black/5">
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="w-9 text-center text-sm font-extrabold tabular-nums">{detailQty}</span>
                      <button type="button" onClick={() => setDetailQty((q) => Math.min(detailProduct.stock, q + 1))} className="w-9 h-9 flex items-center justify-center rounded-lg hover:bg-black/5">
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        addToCart(detailProduct, detailQty);
                        setDetailProduct(null);
                        setCartOpen(true);
                      }}
                      style={primaryBtnStyle}
                      className="flex-1 py-3 rounded-xl font-extrabold text-xs sm:text-sm shadow-md transition-all hover:opacity-95 active:scale-[0.99]"
                    >
                      Agregar · {fmtARS(unitPrice * detailQty)}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* ═══ DRAWER CARRITO & CHECKOUT ═══ */}
      {cartOpen && !(data.canOrderOnline === false || data.catalogOnly || data.tenant.deliveryConfig?.catalogOnly) && (
        <div
          onClick={() => setCartOpen(false)}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex justify-end"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-md h-full flex flex-col shadow-2xl ${
              isLight ? 'bg-white text-slate-900' : 'bg-[#101624] text-white'
            }`}
          >
            {/* Header drawer */}
            <div className="px-5 py-4 border-b border-current/10 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShoppingBag className="w-4 h-4 text-gold" />
                <h2 className="text-sm font-extrabold">
                  {checkoutStep === 'CART' ? `Tu carrito (${cartCount})` : 'Finalizar compra'}
                </h2>
              </div>
              <button type="button" onClick={() => setCartOpen(false)} className="p-1.5 rounded-lg opacity-60 hover:opacity-100">
                <X className="w-4 h-4" />
              </button>
            </div>

            {cart.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-2">
                <ShoppingBag className="w-10 h-10 opacity-20" />
                <p className="text-sm font-bold">Tu carrito está vacío</p>
                <p className="text-xs opacity-55">Agregá productos para iniciar tu compra.</p>
              </div>
            ) : checkoutStep === 'CART' ? (
              <>
                {/* Barra de progreso envío gratis */}
                {freeAbove > 0 && (
                  <div className={`px-5 py-2.5 text-xs border-b border-current/10 ${isLight ? 'bg-emerald-50 text-emerald-800' : 'bg-emerald-500/10 text-emerald-300'}`}>
                    {remainingFree > 0 ? (
                      <span>Te faltan <strong>{fmtARS(remainingFree)}</strong> para tener <strong>envío gratis</strong>.</span>
                    ) : (
                      <span className="font-bold">¡Genial! Tenés envío gratis en esta compra.</span>
                    )}
                  </div>
                )}

                <div className="flex-1 overflow-y-auto p-5 space-y-3">
                  {cart.map((item) => (
                    <div key={item.productId} className={`flex items-center gap-3 p-2.5 rounded-2xl border ${isLight ? 'border-slate-200 bg-slate-50/70' : 'border-white/10 bg-white/5'}`}>
                      <MediaThumbnail src={item.imageUrl} alt={item.name} kind="product" aspect="4/3" className="w-16 rounded-xl flex-shrink-0" iconClassName="w-5 h-5" />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold truncate">{item.name}</p>
                        <p className="text-xs font-extrabold text-gold tabular-nums mt-0.5">{fmtARS(item.price * item.qty)}</p>
                        <div className="flex items-center gap-2 mt-1.5">
                          <div className={`inline-flex items-center rounded-lg border ${isLight ? 'bg-white border-slate-200' : 'bg-black/25 border-white/10'}`}>
                            <button type="button" onClick={() => updateCartQty(item.productId, -1)} className="w-6 h-6 flex items-center justify-center"><Minus className="w-3 h-3" /></button>
                            <span className="w-6 text-center text-xs font-bold tabular-nums">{item.qty}</span>
                            <button type="button" disabled={item.qty >= item.maxStock} onClick={() => updateCartQty(item.productId, 1)} className="w-6 h-6 flex items-center justify-center disabled:opacity-30"><Plus className="w-3 h-3" /></button>
                          </div>
                          <button type="button" onClick={() => updateCartQty(item.productId, -item.qty)} className="p-1 opacity-45 hover:text-red-500">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="p-5 border-t border-current/10 space-y-3">
                  <div className="flex items-center justify-between text-sm">
                    <span className="opacity-70">Subtotal</span>
                    <span className="text-lg font-extrabold tabular-nums">{fmtARS(cartSubtotal)}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCheckoutStep('FORM')}
                    style={primaryBtnStyle}
                    className="w-full py-3 rounded-xl font-extrabold text-sm inline-flex items-center justify-center gap-2 shadow-sm hover:opacity-95 transition-opacity"
                  >
                    Continuar al envío y pago <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </>
            ) : (
              <form onSubmit={handleCheckoutSubmit} className="flex-1 flex flex-col overflow-hidden">
                <div className="flex-1 overflow-y-auto p-5 space-y-3.5">
                  {/* Modalidad */}
                  {allowedModes.length > 1 && (
                    <div className="grid grid-cols-2 gap-2">
                      {allowedModes.map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setOrderType(m)}
                          style={orderType === m ? primaryBtnStyle : undefined}
                          className={`py-2.5 rounded-xl text-xs font-bold border transition-colors ${
                            orderType === m
                              ? 'border-transparent shadow-sm'
                              : isLight ? 'bg-slate-50 border-slate-200 text-slate-600' : 'bg-white/5 border-white/10 text-white/70'
                          }`}
                        >
                          {m === 'DELIVERY' ? 'Envío a domicilio' : 'Retiro en local'}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Datos cliente (mismo cuadro que Clientes · registro automático + puntos) */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold opacity-65 mb-1">Nombre *</label>
                      <input
                        required
                        minLength={2}
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="Ej: Juan Pérez"
                        className={`w-full rounded-xl px-3 py-2 text-sm border outline-none focus:border-gold ${isLight ? 'bg-slate-50 border-slate-300' : 'bg-white/5 border-white/15'}`}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold opacity-65 mb-1">Email</label>
                      <input
                        type="email"
                        value={customerEmail}
                        onChange={(e) => setCustomerEmail(e.target.value)}
                        placeholder="cliente@correo.com"
                        className={`w-full rounded-xl px-3 py-2 text-sm border outline-none focus:border-gold ${isLight ? 'bg-slate-50 border-slate-300' : 'bg-white/5 border-white/15'}`}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold opacity-65 mb-1">Documento (DNI / CUIT) *</label>
                      <input
                        required
                        type="text"
                        inputMode="numeric"
                        value={customerDni}
                        onChange={(e) => setCustomerDni(e.target.value.replace(/\D/g, '').slice(0, 11))}
                        placeholder="Ej: 30123456789"
                        className={`w-full rounded-xl px-3 py-2 text-sm font-mono border outline-none focus:border-gold ${isLight ? 'bg-slate-50 border-slate-300' : 'bg-white/5 border-white/15'}`}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold opacity-65 mb-1">Teléfono / WhatsApp *</label>
                      <div className="flex gap-1.5">
                        <CustomSelect
                          value={phoneDial}
                          onChange={(val) => setPhoneDial(val)}
                          options={COUNTRY_CODES.map((c) => ({ value: c.dial, label: c.label }))}
                          className="w-[98px] shrink-0"
                          buttonClassName="!px-2 !py-2 !text-xs font-bold !border-slate-300 !bg-slate-100 !text-slate-900"
                        />
                        <input
                          required
                          type="tel"
                          inputMode="numeric"
                          value={customerPhone}
                          onChange={(e) => setCustomerPhone(e.target.value)}
                          placeholder={selectedCountry.placeholder}
                          className={`flex-1 min-w-0 rounded-xl px-3 py-2 text-sm font-mono border outline-none focus:border-gold ${isLight ? 'bg-slate-50 border-slate-300' : 'bg-white/5 border-white/15'}`}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Dirección opcional en retiro en local (para registro del cliente) */}
                  {orderType === 'TAKEAWAY' && (
                    <div>
                      <label className="block text-[11px] font-semibold opacity-65 mb-1">Dirección (opcional)</label>
                      <input
                        value={deliveryAddress}
                        onChange={(e) => setDeliveryAddress(e.target.value)}
                        placeholder="Ej: Av. Rivadavia 1234, CABA"
                        className={`w-full rounded-xl px-3 py-2 text-sm border outline-none focus:border-gold ${isLight ? 'bg-slate-50 border-slate-300' : 'bg-white/5 border-white/15'}`}
                      />
                    </div>
                  )}

                  {/* Indicaciones de retiro en local */}
                  {orderType === 'TAKEAWAY' && deliveryCfg?.pickupInstructions && (
                    <div className={`p-3 rounded-2xl border text-xs ${isLight ? 'bg-slate-50 border-slate-200 text-slate-700' : 'bg-white/5 border-white/10 text-white/80'}`}>
                      <p className="font-bold flex items-center gap-1.5 mb-0.5">
                        <Store className="w-3.5 h-3.5 text-gold" /> Retiro en local
                      </p>
                      <p className="opacity-80">{deliveryCfg.pickupInstructions}</p>
                    </div>
                  )}

                  {/* Dirección estructurada */}
                  {orderType === 'DELIVERY' && (
                    <div className={`p-3 rounded-2xl border space-y-2.5 ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-white/5 border-white/10'}`}>
                      <p className="text-xs font-bold flex items-center gap-1.5">
                        <Truck className="w-3.5 h-3.5 text-gold" /> Dirección de entrega
                      </p>
                      {deliveryCfg?.coverageArea && (
                        <p className="text-[11px] font-semibold text-slate-600 bg-white border border-slate-200 rounded-xl px-2.5 py-1.5 flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 flex-shrink-0" style={{ color: accentHex }} />
                          <span>Zona de envíos: <strong>{deliveryCfg.coverageArea}</strong></span>
                        </p>
                      )}
                      <div className="grid grid-cols-3 gap-2">
                        <input
                          required
                          value={deliveryAddress}
                          onChange={(e) => setDeliveryAddress(e.target.value)}
                          placeholder="Calle y altura *"
                          className={`col-span-2 rounded-xl px-3 py-2 text-xs border outline-none focus:border-gold ${isLight ? 'bg-white border-slate-300' : 'bg-black/20 border-white/15'}`}
                        />
                        <input
                          value={deliveryFloor}
                          onChange={(e) => setDeliveryFloor(e.target.value)}
                          placeholder="Piso / Depto"
                          className={`rounded-xl px-3 py-2 text-xs border outline-none focus:border-gold ${isLight ? 'bg-white border-slate-300' : 'bg-black/20 border-white/15'}`}
                        />
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <input
                          value={deliveryCity}
                          onChange={(e) => setDeliveryCity(e.target.value)}
                          placeholder="Localidad / Ciudad"
                          className={`col-span-2 rounded-xl px-3 py-2 text-xs border outline-none focus:border-gold ${isLight ? 'bg-white border-slate-300' : 'bg-black/20 border-white/15'}`}
                        />
                        <input
                          value={deliveryPostalCode}
                          onChange={(e) => setDeliveryPostalCode(e.target.value)}
                          placeholder="Cód. Postal"
                          className={`rounded-xl px-3 py-2 text-xs border outline-none focus:border-gold ${isLight ? 'bg-white border-slate-300' : 'bg-black/20 border-white/15'}`}
                        />
                      </div>
                      {/* Cotización en vivo por Código Postal (Zippin / Envíopack) */}
                      {loadingQuotes && (
                        <div className="flex items-center gap-2 text-[11px] opacity-70 py-1">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Cotizando opciones de correo para CP {deliveryPostalCode}...
                        </div>
                      )}
                      {!loadingQuotes && liveQuotes.length > 0 && (
                        <div className="space-y-1.5">
                          <p className="text-[11px] font-bold opacity-75">Elegí el correo para tu Código Postal:</p>
                          <div className="space-y-1.5">
                            {liveQuotes.map((q) => {
                              const active = selectedQuoteId === q.id;
                              return (
                                <button
                                  key={q.id}
                                  type="button"
                                  onClick={() => setSelectedQuoteId(q.id)}
                                  style={active ? { borderColor: accentHex, backgroundColor: `${accentHex}15` } : undefined}
                                  className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left transition-colors ${
                                    active
                                      ? ''
                                      : isLight
                                        ? 'bg-white border-slate-200 hover:border-slate-300'
                                        : 'bg-black/20 border-white/10 hover:border-white/25'
                                  }`}
                                >
                                  <div className="min-w-0">
                                    <p className="text-xs font-bold truncate">{q.carrier} · {q.serviceName}</p>
                                    <p className="text-[10px] opacity-60">Entrega estimada: {q.estimatedDays}</p>
                                  </div>
                                  <span className="text-xs font-extrabold tabular-nums flex-shrink-0">
                                    {freeAbove > 0 && cartSubtotal >= freeAbove ? 'Gratis' : fmtARS(q.price)}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                      {deliveryZones.length > 0 && liveQuotes.length === 0 ? (
                        <CustomSelect
                          value={deliveryZone}
                          onChange={(val) => setDeliveryZone(val)}
                          placeholder="Elegí tu zona / barrio *"
                          searchable={deliveryZones.length > 6}
                          options={[
                            { value: '', label: 'Elegí tu zona / barrio *' },
                            ...deliveryZones.map((z) => ({
                              value: z.name,
                              label: `${z.name} (${z.fee > 0 ? fmtARS(z.fee) : 'Gratis'}${z.estimatedTime ? ` · ${z.estimatedTime}` : ''})`,
                            })),
                          ]}
                          buttonClassName={
                            isLight
                              ? '!px-3 !py-2 !text-xs !bg-white !border-slate-300 !text-slate-900'
                              : '!px-3 !py-2 !text-xs !bg-[#101624] !border-white/15 !text-white'
                          }
                        />
                      ) : (
                        <input
                          value={deliveryZone}
                          onChange={(e) => setDeliveryZone(e.target.value)}
                          placeholder="Barrio / Zona (opcional)"
                          className={`w-full rounded-xl px-3 py-2 text-xs border outline-none focus:border-gold ${isLight ? 'bg-white border-slate-300' : 'bg-black/20 border-white/15'}`}
                        />
                      )}
                      <input
                        value={deliveryNotes}
                        onChange={(e) => setDeliveryNotes(e.target.value)}
                        placeholder="Entre calles / Referencia (opcional)"
                        className={`w-full rounded-xl px-3 py-2 text-xs border outline-none focus:border-gold ${isLight ? 'bg-white border-slate-300' : 'bg-black/20 border-white/15'}`}
                      />
                      {belowMinOrder && deliveryCfg?.minOrder && (
                        <p className="text-[11px] font-semibold text-amber-600">
                          Pedido mínimo para envío: {fmtARS(deliveryCfg.minOrder)}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Pago */}
                  {mpOnlineAvailable && (
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-semibold opacity-65">Medio de pago</label>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setPaymentMethod('MERCADOPAGO')}
                          className={`py-2 px-2.5 rounded-xl text-xs font-bold border inline-flex items-center justify-center gap-1.5 ${
                            paymentMethod === 'MERCADOPAGO'
                              ? 'bg-sky-500/15 border-sky-500 text-sky-600 dark:text-sky-300'
                              : isLight ? 'bg-slate-50 border-slate-200 text-slate-600' : 'bg-white/5 border-white/10 text-white/70'
                          }`}
                        >
                          <QrCode className="w-3.5 h-3.5" /> QR Mercado Pago
                        </button>
                        <button
                          type="button"
                          onClick={() => setPaymentMethod('WHATSAPP')}
                          className={`py-2 px-2.5 rounded-xl text-xs font-bold border inline-flex items-center justify-center gap-1.5 ${
                            paymentMethod === 'WHATSAPP'
                              ? 'bg-emerald-500/15 border-emerald-500 text-emerald-700 dark:text-emerald-300'
                              : isLight ? 'bg-slate-50 border-slate-200 text-slate-600' : 'bg-white/5 border-white/10 text-white/70'
                          }`}
                        >
                          <MessageCircle className="w-3.5 h-3.5" /> Coordinar WhatsApp
                        </button>
                      </div>
                    </div>
                  )}

                  <input
                    value={orderNotes}
                    onChange={(e) => setOrderNotes(e.target.value)}
                    placeholder="Nota adicional (ej: factura A, para regalo...)"
                    className={`w-full rounded-xl px-3 py-2 text-xs border outline-none focus:border-gold ${isLight ? 'bg-slate-50 border-slate-300' : 'bg-white/5 border-white/15'}`}
                  />

                  {submitError && (
                    <p className="text-xs text-red-500 bg-red-500/10 border border-red-500/20 rounded-xl px-3 py-2">
                      {submitError}
                    </p>
                  )}
                </div>

                <div className="p-5 border-t border-current/10 space-y-2.5">
                  <div className="space-y-1 text-xs">
                    <div className="flex justify-between opacity-70">
                      <span>Subtotal</span>
                      <span className="tabular-nums">{fmtARS(cartSubtotal)}</span>
                    </div>
                    {orderType === 'DELIVERY' && (
                      <div className="flex justify-between opacity-75">
                        <span>Envío</span>
                        <span className="tabular-nums font-semibold">
                          {computedDeliveryFee > 0
                            ? fmtARS(computedDeliveryFee)
                            : deliveryCfg?.feeMode === 'COORDINATE' && deliveryZones.length === 0
                              ? 'A coordinar'
                              : 'Gratis'}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between text-base font-extrabold pt-1">
                      <span>Total</span>
                      <span className="tabular-nums">{fmtARS(finalTotal)}</span>
                    </div>
                  </div>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setCheckoutStep('CART')}
                      className={`px-3.5 py-2.5 rounded-xl text-xs font-bold border ${isLight ? 'border-slate-300 text-slate-600' : 'border-white/15 text-white/75'}`}
                    >
                      Volver
                    </button>
                    <button
                      type="submit"
                      disabled={submitting || belowMinOrder}
                      style={primaryBtnStyle}
                      className="flex-1 py-2.5 rounded-xl disabled:opacity-45 font-extrabold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 shadow-sm hover:opacity-95 transition-opacity"
                    >
                      {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                      {mpOnlineAvailable && paymentMethod === 'MERCADOPAGO' ? 'Generar QR Mercado Pago' : 'Confirmar pedido'}
                    </button>
                  </div>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* ═══ MODAL MIS PEDIDOS (ACCESO CON DNI + TELÉFONO) ═══ */}
      {myOrdersOpen && (
        <div
          onClick={() => setMyOrdersOpen(false)}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-white text-slate-900 rounded-3xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[88vh]"
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ClipboardList className="w-5 h-5" style={{ color: accentHex }} />
                <div>
                  <h3 className="text-base font-extrabold leading-tight">Mis pedidos</h3>
                  <p className="text-[11px] text-slate-500">
                    {portalSession ? `Hola, ${portalSession.client.name}` : 'Ingresá con tu DNI y teléfono para ver tus compras'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                {portalSession && (
                  <button
                    type="button"
                    onClick={() => {
                      setPortalSession(null);
                      setLookupError(null);
                      try { window.localStorage.removeItem(`prisma_store_customer_${slug}`); } catch { /* ignore */ }
                    }}
                    title="Cambiar cuenta"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                  >
                    <LogOut className="w-3.5 h-3.5" /> Salir
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setMyOrdersOpen(false)}
                  className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              {!portalSession ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void fetchMyOrders(lookupDni, lookupDial, lookupPhone);
                  }}
                  className="space-y-3.5"
                >
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">DNI *</label>
                    <input
                      required
                      type="text"
                      inputMode="numeric"
                      value={lookupDni}
                      onChange={(e) => setLookupDni(e.target.value.replace(/\D/g, '').slice(0, 10))}
                      placeholder="Ej: 38456789"
                      className="w-full rounded-xl px-3.5 py-2.5 text-sm font-mono bg-slate-50 border border-slate-300 text-slate-900 outline-none focus:border-slate-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Número de teléfono / WhatsApp *</label>
                    <div className="flex gap-1.5">
                      <CustomSelect
                        value={lookupDial}
                        onChange={(val) => setLookupDial(val)}
                        options={COUNTRY_CODES.map((c) => ({ value: c.dial, label: c.label }))}
                        className="w-[110px] shrink-0"
                        buttonClassName="!px-2.5 !py-2.5 !text-xs font-bold !bg-slate-100 !border-slate-300 !text-slate-900"
                      />
                      <input
                        required
                        type="tel"
                        inputMode="numeric"
                        value={lookupPhone}
                        onChange={(e) => setLookupPhone(e.target.value)}
                        placeholder={selectedLookupCountry.placeholder}
                        className="flex-1 min-w-0 rounded-xl px-3.5 py-2.5 text-sm font-mono bg-slate-50 border border-slate-300 text-slate-900 outline-none focus:border-slate-500"
                      />
                    </div>
                  </div>

                  {lookupError && (
                    <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-semibold text-red-700">
                      {lookupError}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={lookupLoading}
                    style={primaryBtnStyle}
                    className="w-full py-2.5 rounded-xl font-extrabold text-sm inline-flex items-center justify-center gap-2 hover:opacity-95 disabled:opacity-50 transition-opacity"
                  >
                    {lookupLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ClipboardList className="w-4 h-4" />}
                    Ver mis pedidos
                  </button>
                </form>
              ) : (
                <div className="space-y-4">
                  {/* Puntos de fidelidad si el comercio tiene el programa activo */}
                  {portalSession.client.loyaltyEnabled && (
                    <div
                      className="rounded-2xl p-3.5 border flex items-center justify-between gap-3"
                      style={{ backgroundColor: `${accentHex}12`, borderColor: `${accentHex}35` }}
                    >
                      <div className="flex items-center gap-2.5">
                        <div
                          className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0"
                          style={{ backgroundColor: accentHex, color: accentTextHex }}
                        >
                          <Award className="w-5 h-5" />
                        </div>
                        <div>
                          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                            Tus {portalSession.client.pointsLabel}
                          </p>
                          <p className="text-lg font-extrabold tabular-nums text-slate-900">
                            {portalSession.client.pointsBalance} {portalSession.client.pointsLabel}
                          </p>
                        </div>
                      </div>
                      <span className="text-[11px] font-semibold text-slate-600 text-right">
                        Sumás automáticamente con cada compra entregada
                      </span>
                    </div>
                  )}

                  {/* Listado de pedidos del cliente */}
                  {portalSession.orders.length === 0 ? (
                    <div className="rounded-2xl border border-slate-200 bg-slate-50 p-6 text-center space-y-1">
                      <Package className="w-7 h-7 text-slate-400 mx-auto" />
                      <p className="text-xs font-bold text-slate-700">Todavía no tenés pedidos registrados</p>
                      <p className="text-[11px] text-slate-500">Cuando hagas una compra, vas a poder seguir su estado acá.</p>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {portalSession.orders.map((ord) => {
                        const st = CUSTOMER_ORDER_STATUS[ord.status] ?? CUSTOMER_ORDER_STATUS.PENDING;
                        const trackUrl = buildPublicTrackingUrl(ord.shippingCarrier, ord.trackingNumber);
                        return (
                          <div key={ord.id} className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <div className="flex items-center gap-2">
                                <span className="text-sm font-extrabold text-slate-900 tabular-nums">#{ord.orderNumber}</span>
                                <span className={`px-2 py-0.5 rounded-lg border text-[11px] font-bold ${st.cls}`}>
                                  {st.label}
                                </span>
                              </div>
                              <span className="text-[11px] text-slate-500">
                                {new Date(ord.createdAt).toLocaleDateString('es-AR', {
                                  day: '2-digit',
                                  month: 'short',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                            </div>

                            <div className="space-y-1 text-xs text-slate-700">
                              {(Array.isArray(ord.items) ? ord.items : []).map((it, idx) => (
                                <div key={idx} className="flex justify-between gap-2">
                                  <span><strong>{it.quantity}×</strong> {it.name}</span>
                                  <span className="tabular-nums text-slate-500">{fmtARS(it.subtotal)}</span>
                                </div>
                              ))}
                            </div>

                            {(ord.shippingCarrier || ord.trackingNumber) && (
                              <div className="rounded-xl bg-sky-50 border border-sky-200 px-3 py-2 text-[11px] text-sky-900 flex flex-wrap items-center justify-between gap-2">
                                <span>
                                  <strong>{ord.shippingCarrier || 'Envío'}</strong>
                                  {ord.trackingNumber ? ` · Guía: ${ord.trackingNumber}` : ''}
                                </span>
                                {trackUrl && (
                                  <a
                                    href={trackUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="font-extrabold underline"
                                    style={{ color: accentHex }}
                                  >
                                    Rastrear envío →
                                  </a>
                                )}
                              </div>
                            )}

                            <div className="flex items-center justify-between pt-1.5 border-t border-slate-200/80 text-xs">
                              <span className="text-slate-500">
                                {ord.orderType === 'DELIVERY' ? 'Envío a domicilio' : 'Retiro en local'}
                                {ord.pointsEarned && ord.pointsEarned > 0
                                  ? ` · +${ord.pointsEarned} ${portalSession.client.pointsLabel}`
                                  : ''}
                              </span>
                              <span className="text-sm font-extrabold text-slate-900 tabular-nums">{fmtARS(ord.total)}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ═══ MODAL CONFIRMACIÓN / QR MERCADO PAGO ═══ */}
      {confirmedOrder && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className={`w-full max-w-sm rounded-3xl p-6 text-center space-y-4 border shadow-2xl ${isLight ? 'bg-white border-slate-200 text-slate-900' : 'bg-[#101624] border-white/15 text-white'}`}>
            {confirmedOrder.mpQr && confirmedOrder.mpQr.qrData && confirmedOrder.mpQr.status !== 'APPROVED' ? (
              <>
                <p className="text-xs font-extrabold uppercase tracking-wider text-sky-500">
                  Pedido #{confirmedOrder.orderNumber}
                </p>
                <h3 className="text-lg font-extrabold">Escaneá con Mercado Pago</h3>
                <p className="text-2xl font-extrabold tabular-nums">{fmtARS(confirmedOrder.total)}</p>
                <div className="bg-white p-3 rounded-2xl inline-block border border-slate-200 shadow-sm">
                  <img
                    src={`https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(confirmedOrder.mpQr.qrData)}`}
                    alt="QR Mercado Pago"
                    className="w-52 h-52"
                  />
                </div>
                <p className="text-xs opacity-65 flex items-center justify-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-sky-500" /> Esperando confirmación automática…
                </p>
              </>
            ) : (
              <>
                <div className="w-16 h-16 mx-auto rounded-full bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center">
                  <CheckCircle2 className="w-9 h-9 text-emerald-500" />
                </div>
                <h3 className="text-xl font-extrabold">
                  {confirmedOrder.mpQr?.status === 'APPROVED' ? '¡Pago acreditado!' : `¡Pedido #${confirmedOrder.orderNumber} recibido!`}
                </h3>
                <p className="text-xs opacity-70">
                  Total: <strong>{fmtARS(confirmedOrder.total)}</strong>
                  {confirmedOrder.deliveryAddress ? ` · Envío a ${confirmedOrder.deliveryAddress}` : ' · Retiro en local'}
                </p>
                {confirmedOrder.mpQr?.error && (
                  <p className="text-xs text-amber-600">{confirmedOrder.mpQr.error}</p>
                )}
              </>
            )}

            <div className="space-y-2 pt-2">
              {waTarget && (
                <a
                  href={`https://wa.me/${waTarget}?text=${encodeURIComponent(`Hola ${data.tenant.name}! Acabo de hacer el pedido #${confirmedOrder.orderNumber} por ${fmtARS(confirmedOrder.total)}.`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs inline-flex items-center justify-center gap-1.5"
                >
                  <MessageCircle className="w-4 h-4" /> Hablar por WhatsApp
                </a>
              )}
              <button
                type="button"
                onClick={() => setConfirmedOrder(null)}
                className={`w-full py-2.5 rounded-xl font-bold text-xs border ${isLight ? 'border-slate-300 text-slate-700 hover:bg-slate-50' : 'border-white/15 text-white/80 hover:bg-white/5'}`}
              >
                Seguir viendo la tienda
              </button>
            </div>
          </div>
        </div>
      )}
      {/* ═══ BURBUJA FLOTANTE DE WHATSAPP (solo si configuró número en Avisos de pedidos) ═══ */}
      {data.tenant.whatsappBubblePhone && !cartOpen && !confirmedOrder && !detailProduct && !myOrdersOpen && (
        <a
          href={`https://wa.me/${data.tenant.whatsappBubblePhone}?text=${encodeURIComponent(`Hola ${data.tenant.name}! Te consulto desde tu Tienda Online.`)}`}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Consultar por WhatsApp"
          title="Consultar por WhatsApp"
          className="fixed bottom-5 right-5 z-40 w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-[#25D366] hover:bg-[#20bd5a] text-white shadow-xl shadow-emerald-900/25 flex items-center justify-center transition-transform hover:scale-105 active:scale-95"
        >
          <MessageCircle className="w-6 h-6 sm:w-7 sm:h-7" />
        </a>
      )}
    </div>
  );
}
