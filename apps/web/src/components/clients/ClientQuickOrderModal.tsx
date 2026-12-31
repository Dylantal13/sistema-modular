'use client';

import { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { X, Search, Plus, Minus, ShoppingBag, Printer, Loader2, CheckCircle2, Trash2, ArrowRight, ClipboardList, Package, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { MarqueeText } from '@/components/ui/MarqueeText';
import { DecimalInput } from '@/components/ui/DecimalInput';
import { clearQuickOrderDraft, loadQuickOrderDraft, saveQuickOrderDraft } from '@/lib/draft-storage';

interface LiteProduct {
  id: string;
  name: string;
  sku?: string | null;
  imageUrl?: string | null;
  categoryId?: string | null;
  category?: { id: string; name: string } | null;
  defaultSupplierId?: string | null;
  price: string | number;
  costPrice?: string | number | null;
  unit?: string;
  stock: number;
  sellByWeight?: boolean;
  sellByPieceVariableWeight?: boolean;
  estimatedPieceWeight?: string | number | null;
  priceEntries?: Array<{ priceListId: string; price: string | number; marginPct?: string | number | null }>;
}

interface PriceListOption {
  id: string;
  name: string;
  adjustmentPct: string | number;
  baseSource?: 'PRICE' | 'COST';
}

interface CartRow {
  product: LiteProduct;
  quantity: number;
  unitPrice: number;
  orderUnit?: 'pz' | 'kg';
}

interface Props {
  client?: {
    id: string;
    name: string;
    phone?: string | null;
    document?: string | null;
    address?: string | null;
    defaultPriceListId?: string | null;
    routes?: Array<{ id: string; name: string }>;
  } | null;
  lockedRoute?: { id: string; name: string } | null;
  editingOrder?: {
    id: string;
    orderNumber: number;
    notes?: string | null;
    items: Array<{
      productId: string;
      name: string;
      quantity: number;
      unitPrice: number;
      unit?: string;
      sellByPieceVariableWeight?: boolean;
    }>;
  } | null;
  defaultMode?: 'ORDER' | 'SALE';
  onClose: () => void;
  onSuccess?: () => void;
}

const fmtARS = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export default function ClientQuickOrderModal({ client, lockedRoute, editingOrder, onClose, onSuccess }: Props) {
  const router = useRouter();
  const { tenant, subscription, user } = useAuth();
  const isAdmin = user?.role === 'ADMIN' || user?.role === 'FRANCHISE_ADMIN';
  const [activeTab, setActiveTab] = useState<'products' | 'summary'>('products');
  const [clientsList, setClientsList] = useState<Array<{ id: string; name: string; phone?: string | null; document?: string | null; address?: string | null; defaultPriceListId?: string | null; routes?: Array<{ id: string; name: string }> }>>([]);
  const [selectedClientId, setSelectedClientId] = useState<string>(client?.id ?? '');
  const [products, setProducts] = useState<LiteProduct[]>([]);
  const [suppliers, setSuppliers] = useState<Array<{ id: string; name: string }>>([]);
  const [priceLists, setPriceLists] = useState<PriceListOption[]>([]);
  const [routes, setRoutes] = useState<Array<{ id: string; name: string; clientIds: string[] }>>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('ALL');
  const [highlightedIdx, setHighlightedIdx] = useState(0);
  const [priceListId, setPriceListId] = useState(client?.defaultPriceListId ?? '');
  const [routeId, setRouteId] = useState(lockedRoute?.id ?? client?.routes?.[0]?.id ?? '');
  const deliveryModes = Array.isArray(tenant?.deliveryModes) ? tenant!.deliveryModes : [];
  const delCfg = tenant?.deliveryConfig as { deliveryEnabled?: boolean; pickupEnabled?: boolean } | null | undefined;
  const deliveryEnabled = typeof delCfg?.deliveryEnabled === 'boolean' ? delCfg.deliveryEnabled : deliveryModes.includes('DELIVERY');
  const takeawayEnabled = typeof delCfg?.pickupEnabled === 'boolean' ? delCfg.pickupEnabled : deliveryModes.includes('TAKEAWAY');
  const [orderType, setOrderType] = useState<'DELIVERY' | 'TAKEAWAY'>(deliveryEnabled ? 'DELIVERY' : 'TAKEAWAY');
  const [notes, setNotes] = useState('');
  const [cart, setCart] = useState<CartRow[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [draftHydrated, setDraftHydrated] = useState(false);

  const draftClientKey = client?.id ?? selectedClientId ?? null;
  const hasDraft = cart.length > 0 || notes.trim().length > 0;

  const supplierNameById = useMemo(() => new Map(suppliers.map((s) => [s.id, s.name])), [suppliers]);

  const activeClient = useMemo(
    () => client ?? clientsList.find((c) => c.id === selectedClientId) ?? null,
    [client, clientsList, selectedClientId],
  );

  // Detectar si el cliente ya tiene una ruta asignada (por contexto, ficha o paradas existentes)
  const assignedClientRoute = useMemo(() => {
    if (lockedRoute) return lockedRoute;
    if (activeClient?.routes && activeClient.routes.length > 0) return activeClient.routes[0];
    if (activeClient?.id) {
      const found = routes.find((r) => r.clientIds.includes(activeClient.id));
      if (found) return { id: found.id, name: found.name };
    }
    return null;
  }, [lockedRoute, activeClient?.id, activeClient?.routes, routes]);

  // Sincronizar routeId con la ruta asignada del cliente (si ya tiene una)
  useEffect(() => {
    if (assignedClientRoute) {
      setRouteId(assignedClientRoute.id);
    } else {
      setRouteId('');
    }
  }, [assignedClientRoute]);

  // Auto-aplicar la lista de precios habitual del cliente seleccionado
  useEffect(() => {
    if (activeClient?.defaultPriceListId) {
      setPriceListId(activeClient.defaultPriceListId);
    }
  }, [activeClient?.id, activeClient?.defaultPriceListId]);

  useEffect(() => {
    Promise.all([
      api.get<LiteProduct[]>('/products?forSale=true'),
      api.get<PriceListOption[]>('/price-lists').catch(() => ({ data: [] })),
      subscription?.hasRoutes ? api.get<Array<{ id: string; name: string; stops?: Array<{ clientId?: string | null }> }>>('/routes').catch(() => ({ data: [] })) : Promise.resolve({ data: [] }),
      !client ? api.get<{ clients?: Array<{ id: string; name: string; phone?: string | null; document?: string | null; address?: string | null; routes?: Array<{ id: string; name: string }> }> }>('/clients?limit=50').catch(() => ({ data: { clients: [] } })) : Promise.resolve({ data: { clients: [] } }),
      subscription?.hasSuppliers ? api.get<Array<{ id: string; name: string }>>('/suppliers').catch(() => ({ data: [] })) : Promise.resolve({ data: [] }),
    ])
      .then(([pRes, plRes, rRes, cRes, sRes]) => {
        setProducts(Array.isArray(pRes.data) ? pRes.data : []);
        setPriceLists(Array.isArray(plRes.data) ? plRes.data : []);
        setRoutes(
          Array.isArray(rRes.data)
            ? rRes.data.map((r) => ({
                id: r.id,
                name: r.name,
                clientIds: Array.isArray(r.stops)
                  ? r.stops.map((s) => s.clientId).filter((id): id is string => Boolean(id))
                  : [],
              }))
            : [],
        );
        setSuppliers(Array.isArray(sRes.data) ? sRes.data.map((s) => ({ id: s.id, name: s.name })) : []);
        const clist = Array.isArray(cRes.data?.clients) ? cRes.data.clients : [];
        if (clist.length > 0) {
          setClientsList(clist);
          setSelectedClientId((prev) => prev || clist[0].id);
        }
      })
      .catch(() => toast.error('No se pudo cargar el catálogo'))
      .finally(() => setLoading(false));
  }, [subscription?.hasRoutes, subscription?.hasSuppliers, client]);

  // Restaurar borrador guardado (o precargar pedido en edición) cuando los productos terminan de cargar
  useEffect(() => {
    if (loading || draftHydrated) return;
    if (editingOrder) {
      setNotes(editingOrder.notes ?? '');
      const prodMap = new Map(products.map((p) => [p.id, p]));
      const preloaded: CartRow[] = [];
      for (const it of editingOrder.items) {
        const prod = prodMap.get(it.productId) ?? {
          id: it.productId,
          name: it.name,
          price: it.unitPrice,
          unit: it.unit || 'u',
          stock: 999,
          sellByPieceVariableWeight: Boolean(it.sellByPieceVariableWeight),
        };
        preloaded.push({
          product: prod,
          quantity: Number(it.quantity) || 1,
          unitPrice: Number(it.unitPrice) || resolvePrice(prod, priceListId),
          orderUnit: prod.sellByPieceVariableWeight
            ? (it.unit === 'kg' ? 'kg' : 'pz')
            : undefined,
        });
      }
      setCart(preloaded);
      setDraftHydrated(true);
      return;
    }
    const saved = loadQuickOrderDraft(tenant?.id, draftClientKey);
    if (saved) {
      if (saved.notes) setNotes(saved.notes);
      if (saved.priceListId !== undefined) setPriceListId(saved.priceListId);
      if (saved.orderType) setOrderType(saved.orderType);
      if (saved.routeId && !assignedClientRoute) setRouteId(saved.routeId);
      if (saved.items.length > 0 && products.length > 0) {
        const prodMap = new Map(products.map((p) => [p.id, p]));
        const restored: CartRow[] = [];
        const effPl = saved.priceListId ?? priceListId;
        for (const it of saved.items) {
          const prod = prodMap.get(it.productId);
          if (!prod) continue;
          restored.push({
            product: prod,
            quantity: it.quantity,
            unitPrice: resolvePrice(prod, effPl),
            orderUnit: it.orderUnit,
          });
        }
        if (restored.length > 0) setCart(restored);
      }
    }
    setDraftHydrated(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, draftHydrated, products.length]);

  // Guardar borrador automáticamente ante cualquier cambio (solo para nuevos pedidos, no al editar)
  useEffect(() => {
    if (!draftHydrated || editingOrder) return;
    saveQuickOrderDraft(tenant?.id, draftClientKey, {
      selectedClientId,
      priceListId,
      routeId: assignedClientRoute?.id ?? routeId,
      orderType,
      notes,
      items: cart.map((r) => ({
        productId: r.product.id,
        quantity: r.quantity,
        ...(r.orderUnit ? { orderUnit: r.orderUnit } : {}),
      })),
    });
  }, [draftHydrated, editingOrder, tenant?.id, draftClientKey, selectedClientId, priceListId, routeId, assignedClientRoute?.id, orderType, notes, cart]);

  const handleClearDraft = () => {
    setCart([]);
    setNotes('');
    clearQuickOrderDraft(tenant?.id, draftClientKey);
    toast.info('Borrador de pedido limpiado');
  };

  const resolvePrice = (p: LiteProduct, plId: string): number => {
    const basePrice = Number(p.price) || 0;
    if (!plId) return basePrice;
    const pl = priceLists.find((l) => l.id === plId);
    if (!pl) return basePrice;
    const entry = p.priceEntries?.find((e) => e.priceListId === plId);
    const baseForPct = !(p as { sellByPieceVariableWeight?: boolean }).sellByPieceVariableWeight && pl.baseSource === 'COST' && Number(p.costPrice) > 0 ? Number(p.costPrice) : basePrice;
    if (entry && entry.marginPct !== null && entry.marginPct !== undefined && String(entry.marginPct) !== '') {
      return Math.round(baseForPct * (1 + Number(entry.marginPct) / 100));
    }
    if (entry && Number(entry.price) > 0) return Number(entry.price);
    return Math.round(baseForPct * (1 + Number(pl.adjustmentPct || 0) / 100));
  };

  useEffect(() => {
    setCart((prev) =>
      prev.map((row) => ({
        ...row,
        unitPrice: resolvePrice(row.product, priceListId),
      })),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [priceListId, priceLists]);

  const categoryOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of products) {
      if (p.category?.id && p.category?.name) map.set(p.category.id, p.category.name);
    }
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1], 'es'));
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = products.filter((p) => {
      if (activeCategory !== 'ALL' && p.category?.id !== activeCategory && p.categoryId !== activeCategory) return false;
      if (!q) return true;
      return p.name.toLowerCase().includes(q) || (p.sku ?? '').toLowerCase().includes(q);
    });
    return list.slice(0, 80);
  }, [products, search, activeCategory]);

  useEffect(() => {
    setHighlightedIdx(0);
  }, [search, activeCategory]);

  const setProductOrderUnit = (productId: string, nextUnit: 'pz' | 'kg') => {
    setCart((prev) =>
      prev.map((r) => (r.product.id === productId ? { ...r, orderUnit: nextUnit } : r)),
    );
  };

  const setProductQuantity = (p: LiteProduct, nextQty: number) => {
    const unitPrice = resolvePrice(p, priceListId);
    const cleanQty = Number.isFinite(nextQty) ? Math.max(0, Math.round(nextQty * 1000) / 1000) : 0;
    setCart((prev) => {
      if (cleanQty <= 0) return prev.filter((r) => r.product.id !== p.id);
      const idx = prev.findIndex((r) => r.product.id === p.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: cleanQty, unitPrice };
        return next;
      }
      return [...prev, { product: p, quantity: cleanQty, unitPrice, orderUnit: p.sellByPieceVariableWeight ? 'pz' : undefined }];
    });
  };

  const addProduct = (p: LiteProduct) => {
    const unitPrice = resolvePrice(p, priceListId);
    const missingEstWeight = Boolean(p.sellByPieceVariableWeight && !(Number(p.estimatedPieceWeight) > 0));
    if (!(unitPrice > 0)) {
      toast.warning(
        p.sellByPieceVariableWeight || p.sellByWeight
          ? `Cargá el costo por kg de "${p.name}" en Lista de Precios antes de agregarlo.`
          : `Cargá el precio de "${p.name}" antes de agregarlo.`,
      );
      return;
    }
    if (missingEstWeight) {
      toast.warning(`Cargá el peso aproximado por pieza de "${p.name}" en Inventario antes de agregarlo.`);
      return;
    }
    setCart((prev) => {
      const idx = prev.findIndex((r) => r.product.id === p.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = { ...copy[idx], quantity: copy[idx].quantity + 1 };
        return copy;
      }
      return [...prev, { product: p, quantity: 1, unitPrice }];
    });
  };

  const total = useMemo(
    () => cart.reduce((acc, r) => acc + r.quantity * r.unitPrice, 0),
    [cart],
  );

  const printProforma = (docTitle: string, docRef: string) => {
    if (!activeClient) return;
    const win = window.open('', '_blank', 'width=820,height=720');
    if (!win) return;
    const rows = cart
      .map(
        (r) => `<tr>
          <td>${esc(r.product.name)}</td>
          <td style="text-align:right">${r.quantity} ${esc(r.product.unit || 'u')}</td>
          <td style="text-align:right">${fmtARS(r.unitPrice)}</td>
          <td style="text-align:right"><strong>${fmtARS(r.quantity * r.unitPrice)}</strong></td>
        </tr>`,
      )
      .join('');
    win.document.write(`<!doctype html><html><head><meta charset="utf-8"/><title>${esc(docTitle)} - ${esc(activeClient.name)}</title><style>
      body{font-family:system-ui,sans-serif;font-size:12px;color:#111;padding:24px;max-width:760px;margin:0 auto;}
      h1{font-size:20px;margin:0;} .head{display:flex;justify-content:space-between;border-bottom:2px solid #111;padding-bottom:10px;margin-bottom:14px;}
      table{width:100%;border-collapse:collapse;margin:14px 0;} th,td{border:1px solid #d1d5db;padding:7px 9px;} th{background:#f3f4f6;text-align:left;}
      .tot{font-size:18px;font-weight:900;text-align:right;margin-top:10px;}
    </style></head><body>
      <div class="head">
        <div><h1>${esc(tenant?.name || 'Comercio')}</h1><div>${esc(tenant?.address || '')} ${tenant?.phone ? `· Tel: ${esc(tenant.phone)}` : ''}</div></div>
        <div style="text-align:right"><strong>${esc(docTitle)}</strong><div>Ref: ${esc(docRef)}</div><div>${new Date().toLocaleString('es-AR')}</div></div>
      </div>
      <div><strong>Cliente:</strong> ${esc(activeClient.name)} ${activeClient.document ? `· DNI/CUIT: ${esc(activeClient.document)}` : ''}</div>
      ${activeClient.address ? `<div><strong>Dirección:</strong> ${esc(activeClient.address)}</div>` : ''}
      <table><thead><tr><th>Producto</th><th style="text-align:right">Cantidad</th><th style="text-align:right">Unitario</th><th style="text-align:right">Subtotal</th></tr></thead><tbody>${rows}</tbody></table>
      ${notes ? `<div><strong>Observaciones:</strong> ${esc(notes)}</div>` : ''}
      <div class="tot">TOTAL: ${fmtARS(total)}</div>
      <div style="margin-top:20px;font-size:10px;color:#555;text-align:center;">Documento Proforma / Remito Interno</div>
      <script>window.onload=function(){window.print();};</script>
    </body></html>`);
    win.document.close();
  };

  const totalItemsCount = useMemo(() => cart.reduce((acc, r) => acc + r.quantity, 0), [cart]);

  const handleSubmit = async (alsoPrintProforma: boolean) => {
    if (cart.length === 0) {
      toast.warning('Agregá al menos un producto');
      return;
    }
    if (!(total > 0)) {
      toast.error('No se puede cargar un pedido con monto $0. Revisá el precio de los productos en Inventario o Lista de Precios.');
      return;
    }
    if (!editingOrder && !activeClient) {
      toast.warning('Seleccioná un cliente antes de continuar');
      return;
    }
    setSubmitting(true);
    try {
      if (editingOrder) {
        await api.patch(`/menu/orders/${editingOrder.id}`, {
          notes: notes.trim() || null,
          items: cart.map((r) => ({
            productId: r.product.id,
            name: r.product.name,
            quantity: r.quantity,
            unitPrice: r.unitPrice,
            unit: r.product.sellByPieceVariableWeight ? (r.orderUnit ?? 'pz') : (r.product.unit || 'u'),
            sellByPieceVariableWeight: Boolean(r.product.sellByPieceVariableWeight && r.orderUnit !== 'kg'),
          })),
        });
        const num = String(editingOrder.orderNumber).padStart(3, '0');
        toast.success(`Pedido #${num} actualizado`);
        if (alsoPrintProforma) printProforma('PROFORMA DE PEDIDO', `#${num}`);
        onSuccess?.();
        onClose();
        return;
      }
      const effectiveRouteId = assignedClientRoute?.id ?? (routeId || null);
      const effectiveOrderType: 'DELIVERY' | 'TAKEAWAY' =
        effectiveRouteId ? 'DELIVERY' : (deliveryEnabled ? orderType : 'TAKEAWAY');
      const { data } = await api.post(`/clients/${activeClient!.id}/direct-order`, {
        mode: 'ORDER',
        orderType: effectiveOrderType,
        routeId: effectiveRouteId,
        notes: notes.trim() || null,
        items: cart.map((r) => ({
          productId: r.product.id,
          quantity: r.quantity,
          unitPrice: r.unitPrice,
          ...(r.orderUnit ? { orderUnit: r.orderUnit } : {}),
        })),
      });
      const num = String(data.order?.orderNumber ?? '').padStart(3, '0');
      clearQuickOrderDraft(tenant?.id, draftClientKey);
      toast.success(`Pedido #${num} enviado a Pedidos (sin cobro)`);
      if (alsoPrintProforma) printProforma('PROFORMA DE PEDIDO', `#${num}`);
      onSuccess?.();
      onClose();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo registrar el pedido');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4">
      <div className="w-full max-w-3xl h-[90dvh] sm:h-[680px] max-h-[92dvh] bg-navy-light border border-gold/25 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3 border-b border-gold/15 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 min-w-0">
              <ShoppingBag className="w-4 h-4 text-gold shrink-0" />
              <h2 className="text-sm sm:text-base font-bold text-ivory min-w-0 flex-1">
                <MarqueeText
                  text={
                    editingOrder
                      ? `Modificar Pedido #${String(editingOrder.orderNumber).padStart(3, '0')}${activeClient ? ` · ${activeClient.name}` : ''}`
                      : `${hasDraft ? 'Borrador' : 'Nuevo Pedido'}${activeClient ? ` · ${activeClient.name}` : ''}`
                  }
                />
              </h2>
              {!editingOrder && hasDraft && (
                <button
                  type="button"
                  onClick={handleClearDraft}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-[11px] font-semibold text-ivory/75 hover:text-ivory shrink-0"
                  title="Limpiar borrador de pedido"
                >
                  <Trash2 className="w-3 h-3" /> Limpiar
                </button>
              )}
            </div>
            <p className="text-[11px] text-ivory/50 truncate">
              Armá los productos y envialo a Pedidos / Depósito para preparar y cobrar al entregar.
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-ivory/50 hover:text-ivory hover:bg-white/10 shrink-0">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 2 Pestañas claras: 1. Agregar productos | 2. Revisar y Enviar */}
        <div className="grid grid-cols-2 border-b border-ivory/10 bg-navy/50 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('products')}
            className={`px-3 py-2.5 text-xs font-bold border-b-2 inline-flex items-center justify-center gap-1.5 transition-colors ${
              activeTab === 'products'
                ? 'border-gold text-gold bg-gold/[0.08]'
                : 'border-transparent text-ivory/55 hover:text-ivory'
            }`}
          >
            <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
            <span>1. Productos</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('summary')}
            className={`px-3 py-2.5 text-xs font-bold border-b-2 inline-flex items-center justify-center gap-1.5 transition-colors ${
              activeTab === 'summary'
                ? 'border-gold text-gold bg-gold/[0.08]'
                : 'border-transparent text-ivory/55 hover:text-ivory'
            }`}
          >
            <ClipboardList className="w-3.5 h-3.5 shrink-0" />
            <span>2. Enviar a Pedidos</span>
            {totalItemsCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-gold text-navy text-[10px] font-extrabold tabular-nums">
                {totalItemsCount}
              </span>
            )}
          </button>
        </div>

        {/* Pestaña 1: Catálogo de productos */}
        {activeTab === 'products' ? (
          <>
            <div className="flex-1 min-h-0 p-3.5 sm:p-4 flex flex-col gap-2.5 overflow-hidden">
              <div className="flex flex-col sm:flex-row gap-2 shrink-0">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-3.5 h-3.5 text-ivory/40 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (filteredProducts.length === 0) return;
                      if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        setHighlightedIdx((prev) => Math.min(filteredProducts.length - 1, prev + 1));
                      } else if (e.key === 'ArrowUp') {
                        e.preventDefault();
                        setHighlightedIdx((prev) => Math.max(0, prev - 1));
                      } else if (e.key === 'Enter') {
                        e.preventDefault();
                        const target = filteredProducts[highlightedIdx] ?? filteredProducts[0];
                        if (target) addProduct(target);
                      }
                    }}
                    autoFocus
                    placeholder="Buscar producto o SKU..."
                    className="w-full pl-8 pr-3 py-2 bg-navy border border-ivory/15 focus:border-gold rounded-xl text-xs text-ivory outline-none"
                  />
                </div>
                {priceLists.length > 0 && (
                  <div className="sm:w-48 shrink-0">
                    <CustomSelect
                      value={priceListId}
                      onChange={setPriceListId}
                      options={[
                        { value: '', label: 'Precio base' },
                        ...priceLists.map((pl) => ({ value: pl.id, label: pl.name })),
                      ]}
                      buttonClassName="!py-2 !px-3 !text-xs !rounded-xl !border-ivory/15"
                    />
                  </div>
                )}
              </div>

              {categoryOptions.length > 0 && (
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar shrink-0">
                  <button
                    type="button"
                    onClick={() => setActiveCategory('ALL')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap border transition-colors ${
                      activeCategory === 'ALL'
                        ? 'bg-gold text-navy border-gold'
                        : 'bg-navy border-ivory/15 text-ivory/65 hover:text-ivory'
                    }`}
                  >
                    Todas
                  </button>
                  {categoryOptions.map(([cid, cname]) => (
                    <button
                      key={cid}
                      type="button"
                      onClick={() => setActiveCategory(cid)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap border transition-colors ${
                        activeCategory === cid
                          ? 'bg-gold text-navy border-gold'
                          : 'bg-navy border-ivory/15 text-ivory/65 hover:text-ivory'
                      }`}
                    >
                      {cname}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex-1 min-h-0 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2 content-start pr-0.5">
                {loading ? (
                  <div className="col-span-full py-12 flex items-center justify-center gap-2 text-xs text-ivory/50">
                    <Loader2 className="w-4 h-4 animate-spin text-gold" /> Cargando productos...
                  </div>
                ) : (
                  filteredProducts.map((p, idx) => {
                    const pr = resolvePrice(p, priceListId);
                    const isHighlighted = idx === highlightedIdx;
                    const cartItem = cart.find((c) => c.product.id === p.id);
                    const inCartQty = cartItem?.quantity ?? 0;
                    const activeOrderUnit: 'pz' | 'kg' = cartItem?.orderUnit ?? 'pz';
                    const supName = p.defaultSupplierId ? supplierNameById.get(p.defaultSupplierId) : null;
                    const unitLbl = p.sellByPieceVariableWeight ? activeOrderUnit : (p.unit || 'u');
                    const isFractional = (p.sellByPieceVariableWeight && activeOrderUnit === 'kg') || (!p.sellByPieceVariableWeight && p.sellByWeight && unitLbl !== 'u' && unitLbl !== 'pz');
                    const hasNoPrice = !(pr > 0);
                    const missingEstWeight = Boolean(p.sellByPieceVariableWeight && !(Number(p.estimatedPieceWeight) > 0));
                    const isBlocked = hasNoPrice || missingEstWeight;
                    const isWeighKg = Boolean(p.sellByPieceVariableWeight || p.sellByWeight);
                    return (
                      <div
                        key={p.id}
                        role={isBlocked ? undefined : 'button'}
                        tabIndex={isBlocked ? undefined : 0}
                        onMouseEnter={() => setHighlightedIdx(idx)}
                        onClick={() => {
                          if (!isBlocked) addProduct(p);
                        }}
                        onKeyDown={(e) => {
                          if (!isBlocked && (e.key === 'Enter' || e.key === ' ')) {
                            e.preventDefault();
                            addProduct(p);
                          }
                        }}
                        className={`text-left p-2.5 rounded-xl border transition-colors flex flex-col gap-2 min-w-0 ${
                          isBlocked
                            ? 'bg-navy/40 border-amber-500/35'
                            : inCartQty > 0
                              ? 'bg-gold/10 border-gold/55 cursor-pointer'
                              : isHighlighted
                                ? 'bg-gold/10 border-gold/40 cursor-pointer'
                                : 'bg-navy/60 hover:bg-gold/10 border-ivory/15 hover:border-gold/35 cursor-pointer'
                        }`}
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          {p.imageUrl ? (
                            <img
                              src={p.imageUrl}
                              alt={p.name}
                              className="w-11 h-11 rounded-lg object-cover border border-ivory/15 shrink-0"
                            />
                          ) : (
                            <div className="w-11 h-11 rounded-lg bg-white/5 border border-ivory/15 flex items-center justify-center shrink-0">
                              <Package className="w-4 h-4 text-ivory/35" />
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-2">
                              <p className="text-xs font-semibold text-ivory min-w-0 flex-1 leading-snug">
                                <MarqueeText text={p.name} />
                              </p>
                              <div className="text-right shrink-0">
                                <p className="text-xs font-extrabold text-gold tabular-nums">
                                  {fmtARS(pr)}
                                </p>
                                {p.sellByPieceVariableWeight && (
                                  <span className="block text-[9px] text-ivory/45">/kg</span>
                                )}
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-1 mt-1">
                              {p.category?.name && (
                                <span className="px-1.5 py-0.5 rounded bg-white/5 border border-ivory/15 text-[10px] font-semibold text-ivory/75">
                                  {p.category.name}
                                </span>
                              )}
                              {supName && (
                                <span className="text-[10px] text-ivory/50 truncate max-w-[130px]">
                                  {supName}
                                </span>
                              )}
                            </div>
                            <p className="text-[10px] text-ivory/45 mt-1">
                              Stock: {p.stock} {p.sellByPieceVariableWeight ? 'pz' : (p.unit || 'u')}
                              {p.sellByPieceVariableWeight ? ' · se vende /kg' : ''}
                            </p>
                          </div>
                        </div>

                        {isBlocked && (
                          <div
                            className="pt-1.5 border-t border-amber-500/20 space-y-1.5"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {hasNoPrice && (
                              isAdmin ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    try {
                                      sessionStorage.setItem(
                                        'sm_inventory_nav_intent',
                                        JSON.stringify({ tab: 'price-lists', focusProduct: p.id, at: Date.now() }),
                                      );
                                    } catch {
                                      /* ignore */
                                    }
                                    onClose();
                                    router.push(`/inventory?tab=price-lists&focusProduct=${encodeURIComponent(p.id)}`);
                                  }}
                                  className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-[11px] font-bold text-amber-400 transition-colors"
                                >
                                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                  <span>{isWeighKg ? 'Cargá su costo por kg' : 'Cargá su precio'}</span>
                                  <ArrowRight className="w-3 h-3 shrink-0" />
                                </button>
                              ) : (
                                <div className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/25 text-[11px] font-semibold text-amber-400">
                                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                  <span>{isWeighKg ? 'Sin costo por kg · Avisá al admin' : 'Sin precio cargado · Avisá al admin'}</span>
                                </div>
                              )
                            )}
                            {missingEstWeight && (
                              isAdmin ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    try {
                                      sessionStorage.setItem(
                                        'sm_inventory_nav_intent',
                                        JSON.stringify({ editProduct: p.id, focusField: 'estimatedPieceWeight', at: Date.now() }),
                                      );
                                    } catch {
                                      /* ignore */
                                    }
                                    onClose();
                                    router.push(`/inventory?editProduct=${encodeURIComponent(p.id)}&focusField=estimatedPieceWeight`);
                                  }}
                                  className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-[11px] font-bold text-amber-400 transition-colors"
                                >
                                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                  <span>Cargá el peso aprox. por pieza</span>
                                  <ArrowRight className="w-3 h-3 shrink-0" />
                                </button>
                              ) : (
                                <div className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/25 text-[11px] font-semibold text-amber-400">
                                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                  <span>Falta peso aprox. por pieza · Avisá al admin</span>
                                </div>
                              )
                            )}
                          </div>
                        )}

                        {!isBlocked && inCartQty > 0 && (
                          <div
                            className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-ivory/10"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {p.sellByPieceVariableWeight ? (
                              <div className="inline-flex rounded-lg bg-navy border border-ivory/15 p-0.5">
                                <button
                                  type="button"
                                  onClick={() => setProductOrderUnit(p.id, 'pz')}
                                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition-colors ${
                                    activeOrderUnit === 'pz' ? 'bg-gold text-navy' : 'text-ivory/60 hover:text-ivory'
                                  }`}
                                >
                                  Piezas
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setProductOrderUnit(p.id, 'kg')}
                                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition-colors ${
                                    activeOrderUnit === 'kg' ? 'bg-gold text-navy' : 'text-ivory/60 hover:text-ivory'
                                  }`}
                                >
                                  Kg
                                </button>
                              </div>
                            ) : (
                              <span className="text-[10px] font-semibold text-ivory/60">
                                Cantidad ({unitLbl})
                              </span>
                            )}
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => setProductQuantity(p, inCartQty - 1)}
                                className="w-7 h-7 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 flex items-center justify-center text-ivory"
                                title="Restar 1"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              <DecimalInput
                                min={0}
                                allowDecimals={Boolean(isFractional)}
                                inputMode={isFractional ? 'decimal' : 'numeric'}
                                value={inCartQty}
                                onChange={(e) => {
                                  const raw = e.target.value;
                                  if (raw === '') {
                                    setProductQuantity(p, 0);
                                    return;
                                  }
                                  const parsed = parseFloat(raw.replace(',', '.'));
                                  if (Number.isFinite(parsed)) setProductQuantity(p, parsed);
                                }}
                                onFocus={(e) => e.currentTarget.select()}
                                className="w-14 h-7 rounded-lg bg-navy border border-gold/40 focus:border-gold text-center text-xs font-bold text-ivory tabular-nums outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                              />
                              <button
                                type="button"
                                onClick={() => setProductQuantity(p, inCartQty + 1)}
                                className="w-7 h-7 rounded-lg bg-gold/15 hover:bg-gold/25 border border-gold/35 flex items-center justify-center text-gold"
                                title="Sumar 1"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Footer fijo de Pestaña 1 */}
            <div className="px-4 py-3 border-t border-ivory/10 bg-navy/60 flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <p className="text-[11px] text-ivory/50">{totalItemsCount} unidad(es)</p>
                <p className="text-base font-extrabold text-gold tabular-nums leading-tight">{fmtARS(total)}</p>
              </div>
              <button
                type="button"
                disabled={cart.length === 0}
                onClick={() => setActiveTab('summary')}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold disabled:opacity-40 transition-colors"
              >
                Revisar y Enviar <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </>
        ) : (
          /* Pestaña 2: Resumen, ruta, observaciones y envío a Pedidos */
          <>
            <div className="flex-1 min-h-0 overflow-y-auto p-3.5 sm:p-4 space-y-3">
              {!client && (
                <div>
                  <label className="block text-[11px] font-semibold text-ivory/65 mb-1">Cliente</label>
                  <CustomSelect
                    value={selectedClientId}
                    onChange={setSelectedClientId}
                    options={
                      clientsList.length > 0
                        ? clientsList.map((c) => ({ value: c.id, label: c.name }))
                        : [{ value: '', label: 'Sin clientes cargados' }]
                    }
                    buttonClassName="!py-2 !px-3 !text-xs !rounded-xl !border-ivory/15"
                  />
                </div>
              )}

              {deliveryEnabled && takeawayEnabled && !assignedClientRoute && !routeId && (
                <div>
                  <label className="block text-[11px] font-semibold text-ivory/65 mb-1">Modalidad de entrega</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setOrderType('TAKEAWAY')}
                      className={`py-2 px-3 rounded-xl text-xs font-bold border transition-colors ${
                        orderType === 'TAKEAWAY'
                          ? 'bg-gold/15 border-gold/45 text-gold'
                          : 'bg-white/5 border-ivory/15 text-ivory/65 hover:text-ivory'
                      }`}
                    >
                      Retiro en local
                    </button>
                    <button
                      type="button"
                      onClick={() => setOrderType('DELIVERY')}
                      className={`py-2 px-3 rounded-xl text-xs font-bold border transition-colors ${
                        orderType === 'DELIVERY'
                          ? 'bg-gold/15 border-gold/45 text-gold'
                          : 'bg-white/5 border-ivory/15 text-ivory/65 hover:text-ivory'
                      }`}
                    >
                      Envío a domicilio
                    </button>
                  </div>
                </div>
              )}

              {!assignedClientRoute && routes.length > 0 && (
                <div>
                  <label className="block text-[11px] font-semibold text-ivory/65 mb-1">Ruta / Zona de entrega</label>
                  <CustomSelect
                    value={routeId}
                    onChange={setRouteId}
                    options={[
                      { value: '', label: 'Sin ruta asignada' },
                      ...routes.map((r) => ({ value: r.id, label: `Ruta: ${r.name}` })),
                    ]}
                    buttonClassName="!py-2 !px-3 !text-xs !rounded-xl !border-ivory/15"
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-ivory/65">Productos cargados ({cart.length})</span>
                  <button
                    type="button"
                    onClick={() => setActiveTab('products')}
                    className="text-[11px] font-bold text-gold hover:underline"
                  >
                    + Agregar más
                  </button>
                </div>
                {cart.length === 0 ? (
                  <div className="py-10 text-center text-xs text-ivory/40 border border-dashed border-ivory/15 rounded-xl p-4">
                    Todavía no cargaste productos. Volvé a la pestaña <strong>1. Productos</strong>.
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {cart.map((row) => (
                      <div key={row.product.id} className="flex items-center justify-between gap-2 bg-navy border border-ivory/10 rounded-xl px-3 py-2">
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold text-ivory truncate">{row.product.name}</p>
                          <p className="text-[10px] text-ivory/45 tabular-nums">
                            {fmtARS(row.unitPrice)} c/u · Subtotal: <strong className="text-gold">{fmtARS(row.quantity * row.unitPrice)}</strong>
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setCart((prev) =>
                                prev
                                  .map((r) => (r.product.id === row.product.id ? { ...r, quantity: r.quantity - 1 } : r))
                                  .filter((r) => r.quantity > 0),
                              )
                            }
                            className="w-7 h-7 rounded-lg bg-white/5 hover:bg-white/10 flex items-center justify-center text-ivory"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <DecimalInput
                            min={0}
                            step="any"
                            value={row.quantity}
                            onChange={(e) => {
                              const parsed = parseFloat(e.target.value.replace(',', '.'));
                              if (Number.isFinite(parsed)) setProductQuantity(row.product, parsed);
                            }}
                            onFocus={(e) => e.currentTarget.select()}
                            className="w-14 h-7 rounded-lg bg-navy-light border border-ivory/15 focus:border-gold text-center text-xs font-bold text-ivory tabular-nums outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setCart((prev) =>
                                prev.map((r) => (r.product.id === row.product.id ? { ...r, quantity: r.quantity + 1 } : r)),
                              )
                            }
                            className="w-7 h-7 rounded-lg bg-white/5 hover:bg-white/10 flex items-center justify-center text-ivory"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setCart((prev) => prev.filter((r) => r.product.id !== row.product.id))}
                            className="p-1.5 text-ivory/40 hover:text-red-400"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-ivory/65 mb-1">Observaciones del pedido (opcional)</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Ej: Entregar por la tarde, tocar timbre, separar en dos bolsas..."
                  className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-2 text-xs text-ivory outline-none resize-none"
                />
              </div>
            </div>

            {/* Footer fijo de Pestaña 2 */}
            <div className="px-4 py-3 border-t border-ivory/10 bg-navy/60 space-y-2.5 shrink-0">
              <div className="flex items-center justify-between">
                <span className="text-xs text-ivory/60">Total estimado del pedido</span>
                <span className={`text-lg font-extrabold tabular-nums ${total > 0 ? 'text-gold' : 'text-red-400'}`}>{fmtARS(total)}</span>
              </div>
              {cart.length > 0 && !(total > 0) && (
                <p className="text-[11px] font-semibold text-amber-400 bg-amber-500/10 border border-amber-500/30 rounded-lg px-2.5 py-1.5">
                  No se puede cargar un pedido con monto $0. Cargá un precio mayor a $0 en Inventario o Lista de Precios.
                </p>
              )}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={submitting || cart.length === 0 || !(total > 0)}
                  onClick={() => handleSubmit(true)}
                  className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-white/10 hover:bg-white/15 border border-ivory/15 text-xs font-bold text-ivory disabled:opacity-40"
                >
                  <Printer className="w-3.5 h-3.5 text-gold" /> Guardar + Proforma
                </button>
                <button
                  type="button"
                  disabled={submitting || cart.length === 0 || !(total > 0)}
                  onClick={() => handleSubmit(false)}
                  className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold disabled:opacity-40"
                >
                  {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                  {editingOrder ? 'Guardar cambios' : 'Enviar a Pedidos'}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
