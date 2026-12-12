'use client';

import { useState, useEffect, useMemo } from 'react';
import { useParams } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Search, ShoppingBag, Plus, Minus, X, CheckCircle2,
  MapPin, Phone, UtensilsCrossed, Percent, Send, Loader2,
  MessageCircle, Sparkles, Flame, Leaf, WheatOff, ChefHat, Trash2,
} from 'lucide-react';

interface MenuProduct {
  id: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  menuTags: string[];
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
  categoryId: string;
  category: { id: string; name: string };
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

interface MenuData {
  tenant: {
    id: string;
    name: string;
    slug: string;
    address: string | null;
    phone: string | null;
    operatesWithTables?: boolean;
    deliveryModes?: string[];
    menuBannerUrl?: string | null;
    menuSubtitle?: string | null;
    menuAccentColor?: string | null;
  };
  categories: Array<{ id: string; name: string }>;
  products: MenuProduct[];
  promotions: PublicPromotion[];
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
  key: string; // productId + notes para permitir el mismo plato con distintas peticiones
  productId: string;
  name: string;
  imageUrl: string | null;
  price: number;
  qty: number;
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
  Destacado:   { cls: 'bg-gold/20 text-gold border-gold/35', icon: Sparkles },
  Veggie:      { cls: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30', icon: Leaf },
  'Sin TACC':  { cls: 'bg-sky-500/15 text-sky-400 border-sky-500/30', icon: WheatOff },
  Picante:     { cls: 'bg-rose-500/15 text-rose-400 border-rose-500/30', icon: Flame },
};

const fmtARS = (n: number | string) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(Number(n));

export default function PublicCartaPage() {
  const params = useParams();
  const slug = String(params?.slug ?? '');

  const [data, setData] = useState<MenuData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [activeCat, setActiveCat] = useState<string>('all');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Dish detail modal (for photos + custom requests per dish)
  const [selectedDish, setSelectedDish] = useState<MenuProduct | null>(null);
  const [dishQty, setDishQty] = useState(1);
  const [dishNotes, setDishNotes] = useState('');

  // Checkout state
  const [orderType, setOrderType] = useState<'TABLE' | 'TAKEAWAY' | 'DELIVERY'>('TABLE');
  const [tableNumber, setTableNumber] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [orderNotes, setOrderNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmed, setConfirmed] = useState<{ orderNumber: number; total: number; tableNumber: string | null } | null>(null);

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

  const featuredProducts = useMemo(
    () => (data?.products ?? []).filter((p) => p.featured),
    [data],
  );

  const filteredProducts = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.products.filter((p) => {
      const matchCat = activeCat === 'all' || p.categoryId === activeCat;
      const matchQ = !q || p.name.toLowerCase().includes(q) || (p.description?.toLowerCase().includes(q) ?? false);
      return matchCat && matchQ;
    });
  }, [data, search, activeCat]);

  const openDish = (p: MenuProduct) => {
    if (isProductSoldOut(p)) return;
    setSelectedDish(p);
    setDishQty(1);
    setDishNotes('');
  };

  const addDishToCart = () => {
    if (!selectedDish) return;
    const maxQty = getMaxOrderableQty(selectedDish);
    const currentInCart = cart.filter((c) => c.productId === selectedDish.id).reduce((s, c) => s + c.qty, 0);
    if (maxQty !== null && currentInCart + dishQty > maxQty) {
      alert(`Solo quedan ${Math.max(0, maxQty - currentInCart)} unidad(es) disponibles de "${selectedDish.name}".`);
      return;
    }
    const cleanNotes = dishNotes.trim() || undefined;
    const key = `${selectedDish.id}::${cleanNotes ?? ''}`;
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.key === key);
      if (idx >= 0) {
        return prev.map((i, k) => (k === idx ? { ...i, qty: i.qty + dishQty } : i));
      }
      const promoInfo = getAutoPromoForProduct(selectedDish, data?.promotions ?? []);
      const effectivePrice = promoInfo ? promoInfo.finalPrice : Number(selectedDish.price);
      return [
        ...prev,
        {
          key,
          productId: selectedDish.id,
          name: selectedDish.name,
          imageUrl: selectedDish.imageUrl,
          price: effectivePrice,
          qty: dishQty,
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

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cart.length === 0) return;
    if (orderType === 'TABLE' && !tableNumber.trim()) {
      alert('Indicá tu número de mesa');
      return;
    }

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
          notes: orderNotes.trim() || null,
          items: cart.map((i) => ({
            productId: i.productId,
            quantity: i.qty,
            notes: i.notes,
          })),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Error al enviar pedido');

      setConfirmed({ orderNumber: json.orderNumber, total: Number(json.total), tableNumber: json.tableNumber });
      setCart([]);
      setOrderNotes('');
    } catch (err: any) {
      alert(err?.message || 'No se pudo enviar el pedido');
    } finally {
      setSubmitting(false);
    }
  };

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
    <div className="min-h-screen bg-navy text-ivory pb-32">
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
          className={`relative max-w-4xl mx-auto px-4 sm:px-6 ${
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
                    <MapPin className="w-3.5 h-3.5" style={{ color: data.tenant.menuAccentColor || '#efba34' }} /> {data.tenant.address}
                  </span>
                )}
                {data.tenant.phone && (
                  <span className="inline-flex items-center gap-1">
                    <Phone className="w-3.5 h-3.5" style={{ color: data.tenant.menuAccentColor || '#efba34' }} /> {data.tenant.phone}
                  </span>
                )}
              </div>
            </div>
            {operatesWithTables && tableNumber && (
              <div
                className="px-4 py-2 rounded-2xl text-navy font-extrabold text-sm shadow-lg flex-shrink-0 text-center"
                style={{ backgroundColor: data.tenant.menuAccentColor || '#efba34' }}
              >
                <span className="block text-[9px] uppercase tracking-wider opacity-75 leading-none">Mesa</span>
                <span className="text-lg leading-tight">{tableNumber}</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── BARRA STICKY DE BÚSQUEDA Y CATEGORÍAS ── */}
      <div className="sticky top-0 z-30 bg-navy/90 backdrop-blur-xl border-b border-ivory/10">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-3 space-y-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-ivory/40 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar platos, bebidas, postres..."
              className="w-full bg-navy-light border border-ivory/15 focus:border-gold rounded-xl pl-10 pr-4 py-2.5 text-sm text-ivory placeholder-ivory/40 outline-none"
            />
          </div>

          <div className="flex gap-2 overflow-x-auto pb-0.5">
            <button
              onClick={() => setActiveCat('all')}
              className={`px-4 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-all ${
                activeCat === 'all'
                  ? 'bg-gold text-navy shadow-md shadow-gold/20'
                  : 'bg-navy-light border border-ivory/10 text-ivory/70 hover:text-ivory'
              }`}
            >
              Toda la carta
            </button>
            {data.categories.map((c) => (
              <button
                key={c.id}
                onClick={() => setActiveCat(c.id)}
                className={`px-4 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-all ${
                  activeCat === c.id
                    ? 'bg-gold text-navy shadow-md shadow-gold/20'
                    : 'bg-navy-light border border-ivory/10 text-ivory/70 hover:text-ivory'
                }`}
              >
                {c.name}
              </button>
            ))}
          </div>
        </div>
      </div>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 pt-6 space-y-8">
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

        {/* ── CARRUSEL DESTACADOS DEL CHEF ── */}
        {featuredProducts.length > 0 && activeCat === 'all' && !search && (
          <section className="space-y-3">
            <h2 className="text-sm font-extrabold uppercase tracking-wider text-gold flex items-center gap-1.5">
              <Sparkles className="w-4 h-4" /> Recomendados
            </h2>
            <div className="flex gap-4 overflow-x-auto pb-2 snap-x">
              {featuredProducts.map((p) => {
                const soldOut = isProductSoldOut(p);
                return (
                <motion.button
                  key={p.id}
                  whileTap={soldOut ? undefined : { scale: 0.97 }}
                  onClick={() => openDish(p)}
                  disabled={soldOut}
                  className={`snap-start flex-shrink-0 w-60 rounded-2xl bg-navy-light border overflow-hidden text-left shadow-lg transition-all group ${
                    soldOut
                      ? 'border-ivory/10 opacity-55 grayscale cursor-not-allowed'
                      : 'border-gold/25 hover:border-gold/50'
                  }`}
                >
                  <div className="relative h-36 bg-navy-muted overflow-hidden">
                    {p.imageUrl ? (
                      <img src={p.imageUrl} alt={p.name} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-gold/10 to-navy">
                        <ChefHat className="w-10 h-10 text-gold/35" />
                      </div>
                    )}
                    {soldOut ? (
                      <span className="absolute top-2.5 left-2.5 px-2.5 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-extrabold shadow">
                        Agotado
                      </span>
                    ) : (
                      <span className="absolute top-2.5 left-2.5 px-2.5 py-0.5 rounded-full bg-gold text-navy text-[10px] font-extrabold shadow">
                        Destacado
                      </span>
                    )}
                  </div>
                  <div className="p-3.5">
                    <h3 className="text-sm font-bold text-ivory truncate">{p.name}</h3>
                    {p.description && <p className="text-[11px] text-ivory/55 line-clamp-2 mt-0.5 min-h-[30px]">{p.description}</p>}
                    <div className="flex items-center justify-between mt-2.5">
                      <span className="text-base font-extrabold text-gold tabular-nums">{fmtARS(p.price)}</span>
                      {soldOut ? (
                        <span className="px-2 py-0.5 rounded-md bg-red-500/20 text-red-300 text-[10px] font-bold">
                          Agotado
                        </span>
                      ) : (
                        <span className="w-7 h-7 rounded-lg bg-gold text-navy flex items-center justify-center font-bold">
                          <Plus className="w-4 h-4" />
                        </span>
                      )}
                    </div>
                  </div>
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
              {activeCat === 'all' ? 'Menú completo' : data.categories.find((c) => c.id === activeCat)?.name}
            </h2>
            <span className="text-xs text-ivory/40">{filteredProducts.length} opciones</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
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
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-ivory/45">
                          {p.category.name}
                        </span>
                        {soldOut && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[9px] font-extrabold bg-red-600/90 text-white uppercase tracking-wide">
                            Agotado
                          </span>
                        )}
                        {showLowStock && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[9px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                            ¡Quedan {maxQty}!
                          </span>
                        )}
                        {p.menuTags.map((tag) => {
                          const st = TAG_STYLE[tag] ?? { cls: 'bg-white/10 text-ivory/75 border-ivory/15' };
                          const Icon = st.icon;
                          return (
                            <span key={tag} className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[9px] font-bold border ${st.cls}`}>
                              {Icon && <Icon className="w-2.5 h-2.5" />}
                              {tag}
                            </span>
                          );
                        })}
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
                      <div className="flex items-baseline gap-2 flex-wrap">
                        {promoInfo ? (
                          <>
                            <span className="text-base font-extrabold text-gold tabular-nums">{fmtARS(promoInfo.finalPrice)}</span>
                            <span className="text-xs text-ivory/40 line-through tabular-nums">{fmtARS(promoInfo.basePrice)}</span>
                            <span className="px-1.5 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 text-[10px] font-extrabold">
                              -{promoInfo.pct}%
                            </span>
                          </>
                        ) : (
                          <span className="text-base font-extrabold text-gold tabular-nums">{fmtARS(p.price)}</span>
                        )}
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
                  <div className="relative w-24 h-24 sm:w-28 sm:h-28 rounded-xl overflow-hidden bg-navy-muted flex-shrink-0 border border-ivory/10">
                    {p.imageUrl ? (
                      <img src={p.imageUrl} alt={p.name} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-gold/10 to-navy">
                        <UtensilsCrossed className="w-7 h-7 text-gold/30" />
                      </div>
                    )}
                    {soldOut && (
                      <div className="absolute inset-0 bg-navy/60 flex items-center justify-center">
                        <span className="px-2 py-0.5 rounded-md bg-red-600 text-white text-[10px] font-extrabold uppercase tracking-wider">
                          Agotado
                        </span>
                      </div>
                    )}
                  </div>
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
              className="w-full max-w-md bg-navy-light border border-ivory/15 rounded-t-3xl sm:rounded-3xl overflow-hidden max-h-[92vh] flex flex-col shadow-2xl"
            >
              {/* Foto grande */}
              <div className="relative h-52 bg-navy-muted flex-shrink-0">
                {selectedDish.imageUrl ? (
                  <img src={selectedDish.imageUrl} alt={selectedDish.name} className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-gold/15 to-navy">
                    <ChefHat className="w-14 h-14 text-gold/35" />
                  </div>
                )}
                <button
                  onClick={() => setSelectedDish(null)}
                  className="absolute top-3 right-3 w-9 h-9 rounded-full bg-black/60 backdrop-blur-md text-white flex items-center justify-center hover:bg-black/80"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 overflow-y-auto space-y-4">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-gold">{selectedDish.category.name}</span>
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
                    return <p className="text-2xl font-extrabold text-gold mt-2 tabular-nums">{fmtARS(selectedDish.price)}</p>;
                  })()}
                </div>

                {/* Peticiones / aclaraciones del plato */}
                <div className="space-y-2">
                  <label className="block text-xs font-bold text-ivory/80">
                    Peticiones o aclaraciones para cocina <span className="text-ivory/40 font-normal">(opcional)</span>
                  </label>
                  <textarea
                    rows={2}
                    value={dishNotes}
                    onChange={(e) => setDishNotes(e.target.value)}
                    placeholder="ej: Quiero a medio hacer, sin cebolla, aderezo aparte..."
                    className="w-full bg-white/5 border border-ivory/15 focus:border-gold rounded-xl px-3.5 py-2.5 text-sm text-ivory placeholder-ivory/35 outline-none resize-none"
                  />
                </div>

                {/* Cantidad + Agregar */}
                <div className="flex items-center gap-3 pt-2">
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

                  <button
                    type="button"
                    onClick={addDishToCart}
                    className="flex-1 py-3 rounded-xl bg-gold hover:bg-gold-light text-navy font-extrabold text-sm shadow-lg shadow-gold/25 transition-all active:scale-95"
                  >
                    {(() => {
                      const mPromo = getAutoPromoForProduct(selectedDish, data?.promotions ?? []);
                      const unit = mPromo ? mPromo.finalPrice : Number(selectedDish.price);
                      return `Agregar · ${fmtARS(unit * dishQty)}`;
                    })()}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ── BARRA FLOTANTE DE CARRITO ── */}
      <AnimatePresence>
        {totalItems > 0 && !drawerOpen && !selectedDish && (
          <motion.div
            initial={{ y: 80, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 80, opacity: 0 }}
            className="fixed bottom-4 inset-x-4 z-40 max-w-2xl mx-auto"
          >
            <button
              onClick={() => { setConfirmed(null); setDrawerOpen(true); }}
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
              {confirmed ? (
                <div className="text-center py-4 space-y-4">
                  <div className="w-16 h-16 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center mx-auto">
                    <CheckCircle2 className="w-9 h-9 text-emerald-400" />
                  </div>
                  <div>
                    <h2 className="text-xl font-extrabold text-ivory">¡Pedido enviado a cocina!</h2>
                    <p className="text-sm text-ivory/65 mt-1">
                      Pedido <b className="text-gold">#{confirmed.orderNumber}</b>
                      {confirmed.tableNumber ? ` · Mesa ${confirmed.tableNumber}` : ''}
                    </p>
                    <p className="text-2xl font-extrabold text-gold mt-2">{fmtARS(confirmed.total)}</p>
                  </div>
                  <div className="flex flex-col gap-2 pt-2">
                    {data.tenant.phone && (
                      <a
                        href={`https://wa.me/${data.tenant.phone.replace(/\D/g, '')}?text=${encodeURIComponent(`Hola! Acabo de enviar el pedido #${confirmed.orderNumber}${confirmed.tableNumber ? ` (Mesa ${confirmed.tableNumber})` : ''} por ${fmtARS(confirmed.total)}`)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-sm inline-flex items-center justify-center gap-2"
                      >
                        <MessageCircle className="w-4 h-4" /> Avisar por WhatsApp
                      </a>
                    )}
                    <button
                      onClick={() => { setDrawerOpen(false); setConfirmed(null); }}
                      className="w-full py-2.5 rounded-xl bg-gold text-navy font-bold text-sm"
                    >
                      Volver a la carta
                    </button>
                  </div>
                </div>
              ) : (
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
                      <label className="block text-xs text-ivory/65 mb-1">Tu nombre</label>
                      <input
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="ej: Sofía"
                        className="w-full bg-white/5 border border-ivory/15 rounded-xl px-3 py-2 text-sm text-ivory outline-none focus:border-gold"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs text-ivory/65 mb-1">Nota general del pedido (opcional)</label>
                    <input
                      value={orderNotes}
                      onChange={(e) => setOrderNotes(e.target.value)}
                      placeholder="ej: Traer cubiertos, servir todo junto..."
                      className="w-full bg-white/5 border border-ivory/15 rounded-xl px-3 py-2 text-sm text-ivory outline-none focus:border-gold"
                    />
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-ivory/10">
                    <span className="text-sm text-ivory/65">Total</span>
                    <span className="text-xl font-extrabold text-gold tabular-nums">{fmtARS(totalAmount)}</span>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-3.5 rounded-xl bg-gold hover:bg-gold-light text-navy font-extrabold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    Confirmar y enviar pedido
                  </button>
                </form>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
