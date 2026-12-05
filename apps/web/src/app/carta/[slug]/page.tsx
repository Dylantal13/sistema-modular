'use client';

import { useState, useEffect, useMemo } from 'react';
import { useParams } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Search, ShoppingBag, Plus, Minus, X, CheckCircle2,
  MapPin, Phone, UtensilsCrossed, Percent, Send, Loader2,
  MessageCircle,
} from 'lucide-react';

interface MenuData {
  tenant: { id: string; name: string; slug: string; address: string | null; phone: string | null };
  categories: Array<{ id: string; name: string }>;
  products: Array<{ id: string; name: string; description: string | null; price: string; stock: number; categoryId: string; category: { id: string; name: string } }>;
  promotions: Array<{ id: string; name: string; description: string | null; type: string; value: string }>;
}

interface CartItem {
  productId: string;
  name: string;
  price: number;
  qty: number;
}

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

  const [orderType, setOrderType] = useState<'TABLE' | 'TAKEAWAY' | 'DELIVERY'>('TABLE');
  const [tableNumber, setTableNumber] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [notes, setNotes] = useState('');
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
      .then((json: MenuData) => setData(json))
      .catch(() => setError('No encontramos esta carta digital.'))
      .finally(() => setLoading(false));
  }, [slug]);

  const filteredProducts = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.products.filter((p) => {
      const matchCat = activeCat === 'all' || p.categoryId === activeCat;
      const matchQ = !q || p.name.toLowerCase().includes(q) || (p.description?.toLowerCase().includes(q) ?? false);
      return matchCat && matchQ;
    });
  }, [data, search, activeCat]);

  const addItem = (p: MenuData['products'][0]) => {
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.productId === p.id);
      if (idx >= 0) {
        return prev.map((i, k) => (k === idx ? { ...i, qty: i.qty + 1 } : i));
      }
      return [...prev, { productId: p.id, name: p.name, price: Number(p.price), qty: 1 }];
    });
  };

  const updateQty = (productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((i) => (i.productId === productId ? { ...i, qty: i.qty + delta } : i))
        .filter((i) => i.qty > 0),
    );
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
          notes: notes.trim() || null,
          items: cart.map((i) => ({ productId: i.productId, quantity: i.qty })),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Error al enviar pedido');

      setConfirmed({ orderNumber: json.orderNumber, total: Number(json.total), tableNumber: json.tableNumber });
      setCart([]);
      setNotes('');
    } catch (err: any) {
      alert(err?.message || 'No se pudo enviar el pedido');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-navy flex items-center justify-center">
        <Loader2 className="w-7 h-7 animate-spin text-gold" />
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
    <div className="min-h-screen bg-navy text-ivory pb-28">
      {/* Header del local */}
      <header className="sticky top-0 z-30 bg-navy-light/90 backdrop-blur-xl border-b border-ivory/10">
        <div className="max-w-2xl mx-auto px-4 py-4">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h1 className="text-lg font-extrabold text-ivory truncate">{data.tenant.name}</h1>
              <div className="flex items-center gap-3 text-xs text-ivory/50 mt-0.5 flex-wrap">
                {data.tenant.address && (
                  <span className="inline-flex items-center gap-1"><MapPin className="w-3 h-3 text-gold" /> {data.tenant.address}</span>
                )}
                {data.tenant.phone && (
                  <span className="inline-flex items-center gap-1"><Phone className="w-3 h-3 text-gold" /> {data.tenant.phone}</span>
                )}
              </div>
            </div>
            {tableNumber && (
              <span className="px-3 py-1 rounded-full bg-gold/15 border border-gold/30 text-gold text-xs font-bold flex-shrink-0">
                Mesa {tableNumber}
              </span>
            )}
          </div>

          {/* Search */}
          <div className="relative mt-3">
            <Search className="w-4 h-4 text-ivory/40 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar en la carta..."
              className="w-full bg-white/5 border border-ivory/10 focus:border-gold/50 rounded-xl pl-10 pr-4 py-2.5 text-sm text-ivory placeholder-ivory/35 outline-none"
            />
          </div>

          {/* Category pills */}
          <div className="flex gap-2 overflow-x-auto pt-3 pb-1 no-scrollbar">
            <button
              onClick={() => setActiveCat('all')}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all ${
                activeCat === 'all'
                  ? 'bg-gold text-navy shadow-md shadow-gold/20'
                  : 'bg-white/5 text-ivory/65 hover:text-ivory'
              }`}
            >
              Todos
            </button>
            {data.categories.map((c) => (
              <button
                key={c.id}
                onClick={() => setActiveCat(c.id)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all ${
                  activeCat === c.id
                    ? 'bg-gold text-navy shadow-md shadow-gold/20'
                    : 'bg-white/5 text-ivory/65 hover:text-ivory'
                }`}
              >
                {c.name}
              </button>
            ))}
          </div>
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-4 pt-5 space-y-5">
        {/* Promociones vigentes banner */}
        {data.promotions.length > 0 && (
          <div className="flex gap-2.5 overflow-x-auto pb-1">
            {data.promotions.map((p) => (
              <div
                key={p.id}
                className="flex-shrink-0 px-3.5 py-2.5 rounded-2xl bg-gold/12 border border-gold/30 flex items-center gap-2.5"
              >
                <Percent className="w-4 h-4 text-gold flex-shrink-0" />
                <div>
                  <p className="text-xs font-bold text-gold">{p.name}</p>
                  {p.description && <p className="text-[11px] text-ivory/60">{p.description}</p>}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Lista de productos */}
        <div className="space-y-2.5">
          {filteredProducts.map((p) => {
            const inCart = cart.find((i) => i.productId === p.id);
            return (
              <motion.div
                key={p.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                className="rounded-2xl bg-navy-light border border-ivory/10 p-4 flex items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-gold/80">
                    {p.category.name}
                  </span>
                  <h3 className="text-sm font-bold text-ivory leading-snug">{p.name}</h3>
                  {p.description && (
                    <p className="text-xs text-ivory/50 mt-0.5 line-clamp-2">{p.description}</p>
                  )}
                  <p className="text-base font-extrabold text-gold mt-1.5 tabular-nums">
                    {fmtARS(p.price)}
                  </p>
                </div>

                {inCart ? (
                  <div className="flex items-center gap-2 bg-gold/15 border border-gold/30 rounded-xl p-1 flex-shrink-0">
                    <button
                      onClick={() => updateQty(p.id, -1)}
                      className="w-8 h-8 rounded-lg bg-navy flex items-center justify-center text-ivory hover:text-gold active:scale-90 transition-all"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <span className="w-5 text-center text-sm font-bold text-ivory tabular-nums">{inCart.qty}</span>
                    <button
                      onClick={() => updateQty(p.id, 1)}
                      className="w-8 h-8 rounded-lg bg-gold text-navy flex items-center justify-center active:scale-90 transition-all"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={() => addItem(p)}
                    className="px-3.5 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy font-bold text-xs inline-flex items-center gap-1 shadow-md shadow-gold/15 active:scale-95 transition-all flex-shrink-0"
                  >
                    <Plus className="w-4 h-4" /> Agregar
                  </button>
                )}
              </motion.div>
            );
          })}
        </div>
      </main>

      {/* Barra flotante de carrito */}
      <AnimatePresence>
        {totalItems > 0 && !drawerOpen && (
          <motion.div
            initial={{ y: 80, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 80, opacity: 0 }}
            className="fixed bottom-4 inset-x-4 z-40 max-w-2xl mx-auto"
          >
            <button
              onClick={() => { setConfirmed(null); setDrawerOpen(true); }}
              className="w-full py-3.5 px-5 rounded-2xl bg-gold hover:bg-gold-light text-navy font-extrabold text-sm shadow-2xl shadow-gold/30 flex items-center justify-between active:scale-[0.98] transition-all"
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

      {/* Modal / Drawer de confirmar pedido */}
      <AnimatePresence>
        {drawerOpen && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm">
            <motion.div
              initial={{ y: 60, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 60, opacity: 0 }}
              className="w-full max-w-md bg-navy-light border border-ivory/15 rounded-t-3xl sm:rounded-3xl p-6 max-h-[90vh] overflow-y-auto"
            >
              {confirmed ? (
                <div className="text-center py-4 space-y-4">
                  <div className="w-16 h-16 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center mx-auto">
                    <CheckCircle2 className="w-9 h-9 text-emerald-400" />
                  </div>
                  <div>
                    <h2 className="text-xl font-extrabold text-ivory">¡Pedido enviado!</h2>
                    <p className="text-sm text-ivory/60 mt-1">
                      Pedido <b className="text-gold">#{confirmed.orderNumber}</b>
                      {confirmed.tableNumber ? ` · Mesa ${confirmed.tableNumber}` : ''}
                    </p>
                    <p className="text-2xl font-extrabold text-gold mt-2">{fmtARS(confirmed.total)}</p>
                    <p className="text-xs text-ivory/45 mt-2">
                      Ya le avisamos al local. En breve lo preparan.
                    </p>
                  </div>
                  <div className="flex flex-col gap-2 pt-2">
                    {data.tenant.phone && (
                      <a
                        href={`https://wa.me/${data.tenant.phone.replace(/\D/g, '')}?text=${encodeURIComponent(`Hola! Acabo de hacer el pedido #${confirmed.orderNumber}${confirmed.tableNumber ? ` (Mesa ${confirmed.tableNumber})` : ''} por ${fmtARS(confirmed.total)}`)}`}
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
                    <h2 className="text-base font-bold text-ivory">Confirmar pedido</h2>
                    <button type="button" onClick={() => setDrawerOpen(false)} className="p-2 text-ivory/50 hover:text-ivory">
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Items */}
                  <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
                    {cart.map((i) => (
                      <div key={i.productId} className="flex items-center justify-between text-xs bg-white/5 rounded-xl px-3 py-2">
                        <span className="text-ivory font-medium">{i.qty}× {i.name}</span>
                        <span className="text-gold font-bold tabular-nums">{fmtARS(i.price * i.qty)}</span>
                      </div>
                    ))}
                  </div>

                  {/* Tipo de pedido */}
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { v: 'TABLE', l: 'En mesa' },
                      { v: 'TAKEAWAY', l: 'Retiro' },
                      { v: 'DELIVERY', l: 'Delivery' },
                    ].map((opt) => (
                      <button
                        key={opt.v}
                        type="button"
                        onClick={() => setOrderType(opt.v as 'TABLE' | 'TAKEAWAY' | 'DELIVERY')}
                        className={`py-2 rounded-xl text-xs font-semibold border transition-colors ${
                          orderType === opt.v
                            ? 'bg-gold text-navy border-gold'
                            : 'bg-white/5 text-ivory/65 border-ivory/10'
                        }`}
                      >
                        {opt.l}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    {orderType === 'TABLE' && (
                      <div>
                        <label className="block text-xs text-ivory/60 mb-1">Nº de Mesa *</label>
                        <input
                          required
                          value={tableNumber}
                          onChange={(e) => setTableNumber(e.target.value)}
                          placeholder="ej: 5"
                          className="w-full bg-white/5 border border-ivory/15 rounded-xl px-3 py-2 text-sm text-ivory outline-none focus:border-gold"
                        />
                      </div>
                    )}
                    <div className={orderType === 'TABLE' ? '' : 'col-span-2'}>
                      <label className="block text-xs text-ivory/60 mb-1">Tu nombre</label>
                      <input
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="ej: Lucas"
                        className="w-full bg-white/5 border border-ivory/15 rounded-xl px-3 py-2 text-sm text-ivory outline-none focus:border-gold"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs text-ivory/60 mb-1">Aclaraciones (opcional)</label>
                    <input
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="ej: Sin cebolla, bebida bien fría..."
                      className="w-full bg-white/5 border border-ivory/15 rounded-xl px-3 py-2 text-sm text-ivory outline-none focus:border-gold"
                    />
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-ivory/10">
                    <span className="text-sm text-ivory/60">Total</span>
                    <span className="text-xl font-extrabold text-gold tabular-nums">{fmtARS(totalAmount)}</span>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-3 rounded-xl bg-gold hover:bg-gold-light text-navy font-extrabold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    Enviar pedido a cocina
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
