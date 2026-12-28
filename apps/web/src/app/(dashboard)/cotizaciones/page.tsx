'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import {
  ClipboardList, Plus, Check, Send, X, Clock, ChevronDown, ChevronUp,
  Search, Trash2, Truck, FileText, MessageCircle, ShoppingCart, Package, Calendar, UserRound,
} from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { confirmDialog } from '@/components/ui/ConfirmDialog';

const STATUS_CFG = {
  DRAFT:    { label: 'Borrador',  color: 'text-ivory/65',   bg: 'bg-white/5 border-ivory/15',         icon: Clock },
  SENT:     { label: 'Enviado',   color: 'text-sky-300',    bg: 'bg-sky-500/15 border-sky-500/35',    icon: Send },
  ACCEPTED: { label: 'Aceptado',  color: 'text-emerald-300',bg: 'bg-emerald-500/15 border-emerald-500/35', icon: Check },
  REJECTED: { label: 'Rechazado', color: 'text-rose-300',   bg: 'bg-rose-500/15 border-rose-500/35',  icon: X },
  EXPIRED:  { label: 'Vencido',   color: 'text-amber-300',  bg: 'bg-amber-500/15 border-amber-500/35',icon: Clock },
};
type StatusKey = keyof typeof STATUS_CFG;

const fmt = (n: number | string) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(Number(n || 0));

interface QItemDraft {
  key: string;
  productId: string;
  name: string;
  sku?: string | null;
  quantity: number;
  unitPrice: number;
}

interface ProductOption {
  id: string;
  name: string;
  sku?: string | null;
  price: string;
  unit?: string;
  stock?: number;
}

interface ClientOption {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  address?: string | null;
}

interface Quote {
  id: string;
  clientName: string;
  clientEmail?: string | null;
  clientPhone?: string | null;
  status: StatusKey;
  total: string;
  discount: string;
  shippingCost?: number;
  shippingNotes?: string;
  cleanNotes?: string;
  notes?: string | null;
  validUntil?: string | null;
  createdAt: string;
  user: { name: string };
  items: {
    productId: string;
    quantity: number;
    unitPrice: string;
    subtotal: string;
    product: { id?: string; name: string; sku?: string | null; unit?: string; stock?: number };
  }[];
}

function buildWhatsAppQuoteUrl(q: Quote, tenantName: string): string {
  const shipping = Number(q.shippingCost ?? 0);
  const discount = Number(q.discount ?? 0);
  const itemsLines = q.items.map(
    (it) => `• ${it.quantity}× ${it.product.name} — ${fmt(Number(it.subtotal))}`,
  );
  const lines = [
    `*Presupuesto — ${tenantName}*`,
    `Cliente: ${q.clientName}`,
    '',
    ...itemsLines,
    shipping > 0 ? `• Envío${q.shippingNotes ? ` (${q.shippingNotes})` : ''}: ${fmt(shipping)}` : null,
    discount > 0 ? `• Descuento: -${fmt(discount)}` : null,
    '',
    `*Total: ${fmt(q.total)}*`,
    q.validUntil ? `Válido hasta: ${new Date(q.validUntil).toLocaleDateString('es-AR')}` : null,
    q.cleanNotes ? `Notas: ${q.cleanNotes}` : null,
  ].filter((l) => l !== null);

  const text = encodeURIComponent(lines.join('\n'));
  const digits = (q.clientPhone ?? '').replace(/\D/g, '');
  if (digits.length >= 6) {
    const waNum = digits.startsWith('54') ? digits : `549${digits.replace(/^0+/, '')}`;
    return `https://wa.me/${waNum}?text=${text}`;
  }
  return `https://wa.me/?text=${text}`;
}

function openQuoteProformaPdf(q: Quote, tenantName: string, tenantPhone?: string | null, tenantAddress?: string | null) {
  const shipping = Number(q.shippingCost ?? 0);
  const discount = Number(q.discount ?? 0);
  const itemsSubtotal = q.items.reduce((acc, it) => acc + Number(it.subtotal), 0);
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const rowsHtml = q.items.map((it) => `
    <tr>
      <td>${esc(it.product.name)}${it.product.sku ? `<div class="sku">${esc(it.product.sku)}</div>` : ''}</td>
      <td class="num">${it.quantity}</td>
      <td class="num">${fmt(it.unitPrice)}</td>
      <td class="num bold">${fmt(it.subtotal)}</td>
    </tr>
  `).join('');

  const html = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8" />
<title>Presupuesto ${esc(q.clientName)}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #111827; margin: 0; padding: 28px; background: #fff; }
  .sheet { max-width: 780px; margin: 0 auto; border: 1px solid #d1d5db; border-radius: 12px; overflow: hidden; }
  .header { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; padding: 22px 24px; background: #0f172a; color: #f8fafc; }
  .brand h1 { margin: 0; font-size: 20px; letter-spacing: -0.01em; }
  .brand p { margin: 4px 0 0; font-size: 12px; color: #cbd5e1; }
  .badge { text-align: right; }
  .badge .doc { display: inline-block; padding: 4px 10px; border-radius: 6px; background: #f5ba46; color: #0f172a; font-weight: 800; font-size: 12px; letter-spacing: 0.04em; text-transform: uppercase; }
  .badge .sub { margin-top: 6px; font-size: 11px; color: #94a3b8; }
  .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; padding: 18px 24px; border-bottom: 1px solid #e5e7eb; background: #f9fafb; font-size: 13px; }
  .meta strong { display: block; font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: #6b7280; margin-bottom: 4px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th { text-align: left; padding: 10px 24px; background: #f3f4f6; color: #374151; font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; border-bottom: 1px solid #e5e7eb; }
  td { padding: 11px 24px; border-bottom: 1px solid #f1f5f9; vertical-align: top; }
  .sku { font-size: 11px; color: #6b7280; font-family: ui-monospace, monospace; margin-top: 2px; }
  .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .bold { font-weight: 700; }
  .totals { padding: 18px 24px; display: flex; flex-direction: column; align-items: flex-end; gap: 6px; font-size: 13px; }
  .totals .row { display: flex; justify-content: space-between; width: 260px; }
  .totals .grand { margin-top: 6px; padding-top: 10px; border-top: 2px solid #0f172a; font-size: 17px; font-weight: 800; color: #0f172a; }
  .notes { padding: 14px 24px 20px; border-top: 1px solid #e5e7eb; font-size: 12px; color: #4b5563; }
  .footer { padding: 12px 24px; background: #f9fafb; border-top: 1px solid #e5e7eb; text-align: center; font-size: 11px; color: #6b7280; }
  @media print { body { padding: 0; } .sheet { border: none; border-radius: 0; } }
</style>
</head>
<body>
  <div class="sheet">
    <div class="header">
      <div class="brand">
        <h1>${esc(tenantName)}</h1>
        ${tenantAddress ? `<p>${esc(tenantAddress)}</p>` : ''}
        ${tenantPhone ? `<p>Tel: ${esc(tenantPhone)}</p>` : ''}
      </div>
      <div class="badge">
        <div class="doc">Presupuesto</div>
        <div class="sub">N° ${esc(q.id.slice(-6).toUpperCase())} · ${new Date(q.createdAt).toLocaleDateString('es-AR')}</div>
        <div class="sub">Documento no válido como factura</div>
      </div>
    </div>

    <div class="meta">
      <div>
        <strong>Cliente</strong>
        <div>${esc(q.clientName)}</div>
        ${q.clientPhone ? `<div>Tel: ${esc(q.clientPhone)}</div>` : ''}
        ${q.clientEmail ? `<div>${esc(q.clientEmail)}</div>` : ''}
      </div>
      <div>
        <strong>Condiciones</strong>
        <div>Emitido por: ${esc(q.user.name)}</div>
        ${q.validUntil ? `<div>Válido hasta: <b>${new Date(q.validUntil).toLocaleDateString('es-AR')}</b></div>` : '<div>Validez: Consultar vigencia</div>'}
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th>Producto / Descripción</th>
          <th class="num">Cant.</th>
          <th class="num">P. Unitario</th>
          <th class="num">Subtotal</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>

    <div class="totals">
      <div class="row"><span>Subtotal productos</span><span class="num">${fmt(itemsSubtotal)}</span></div>
      ${shipping > 0 ? `<div class="row"><span>Envío${q.shippingNotes ? ` (${esc(q.shippingNotes)})` : ''}</span><span class="num">${fmt(shipping)}</span></div>` : ''}
      ${discount > 0 ? `<div class="row"><span>Descuento</span><span class="num">-${fmt(discount)}</span></div>` : ''}
      <div class="row grand"><span>Total</span><span class="num">${fmt(q.total)}</span></div>
    </div>

    ${q.cleanNotes ? `<div class="notes"><strong>Observaciones:</strong> ${esc(q.cleanNotes)}</div>` : ''}
    <div class="footer">Presupuesto / Proforma — Los precios están expresados en Pesos Argentinos (ARS).</div>
  </div>
  <script>window.onload = () => { setTimeout(() => window.print(), 180); };</script>
</body>
</html>`;

  const win = window.open('', '_blank', 'width=860,height=920');
  if (!win) {
    toast.error('Permití las ventanas emergentes para ver/descargar el PDF del presupuesto');
    return;
  }
  win.document.open();
  win.document.write(html);
  win.document.close();
}

export default function PresupuestosPage() {
  const router = useRouter();
  const { tenant } = useAuth();

  const [quotes,   setQuotes]   = useState<Quote[]>([]);
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [clients,  setClients]  = useState<ClientOption[]>([]);
  const [loading,  setLoading]  = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [searchList, setSearchList] = useState('');

  // Form state
  const [selectedClientId, setSelectedClientId] = useState('');
  const [clientName,       setClientName]       = useState('');
  const [clientEmail,      setClientEmail]      = useState('');
  const [clientPhone,      setClientPhone]      = useState('');
  const [shippingCost,     setShippingCost]     = useState('');
  const [shippingNotes,    setShippingNotes]    = useState('');
  const [discount,         setDiscount]         = useState('');
  const [validUntil,       setValidUntil]       = useState('');
  const [notes,            setNotes]            = useState('');
  const [productQuery,     setProductQuery]     = useState('');
  const [items,            setItems]            = useState<QItemDraft[]>([]);
  const [saving,           setSaving]           = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [qRes, pRes, cRes] = await Promise.all([
        api.get<Quote[]>('/quotes'),
        api.get<ProductOption[]>('/products?lite=true'),
        api.get<{ clients?: ClientOption[] }>('/clients?limit=50').catch(() => ({ data: { clients: [] } })),
      ]);
      setQuotes(Array.isArray(qRes.data) ? qRes.data : []);
      setProducts(Array.isArray(pRes.data) ? pRes.data : []);
      setClients(Array.isArray(cRes.data?.clients) ? cRes.data.clients : []);
    } catch {
      toast.error('Error al cargar presupuestos');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const resetForm = () => {
    setSelectedClientId('');
    setClientName('');
    setClientEmail('');
    setClientPhone('');
    setShippingCost('');
    setShippingNotes('');
    setDiscount('');
    setValidUntil('');
    setNotes('');
    setProductQuery('');
    setItems([]);
  };

  const handlePickClient = (clientId: string) => {
    setSelectedClientId(clientId);
    const cli = clients.find((c) => c.id === clientId);
    if (!cli) return;
    setClientName(cli.name);
    setClientEmail(cli.email ?? '');
    setClientPhone(cli.phone ?? '');
    if (cli.address && !shippingNotes.trim()) {
      setShippingNotes(`Envío a ${cli.address}`);
    }
  };

  const addProductToQuote = (prod: ProductOption) => {
    setItems((prev) => {
      const idx = prev.findIndex((i) => i.productId === prod.id);
      if (idx >= 0) {
        return prev.map((it, i) => (i === idx ? { ...it, quantity: it.quantity + 1 } : it));
      }
      return [
        ...prev,
        {
          key: `${prod.id}_${Date.now()}`,
          productId: prod.id,
          name: prod.name,
          sku: prod.sku,
          quantity: 1,
          unitPrice: Number(prod.price) || 0,
        },
      ];
    });
    setProductQuery('');
  };

  const updateItem = (idx: number, key: 'quantity' | 'unitPrice', value: number) => {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, [key]: value } : it)));
  };

  const removeItem = (idx: number) => {
    setItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const filteredProducts = useMemo(() => {
    const q = productQuery.trim().toLowerCase();
    const list = q
      ? products.filter(
          (p) =>
            p.name.toLowerCase().includes(q) ||
            (p.sku ?? '').toLowerCase().includes(q),
        )
      : products;
    return list.slice(0, 8);
  }, [products, productQuery]);

  const itemsSubtotal = items.reduce((s, i) => s + i.quantity * i.unitPrice, 0);
  const shippingNum = Math.max(0, parseFloat(shippingCost) || 0);
  const discountNum = Math.max(0, parseFloat(discount) || 0);
  const total = Math.max(0, itemsSubtotal + shippingNum - discountNum);

  const handleCreate = async () => {
    if (!clientName.trim()) {
      toast.error('Ingresá el nombre del cliente');
      return;
    }
    const validItems = items.filter((i) => i.productId && i.quantity > 0 && i.unitPrice > 0);
    if (!validItems.length) {
      toast.error('Agregá al menos un producto con precio válido');
      return;
    }
    setSaving(true);
    try {
      const { data } = await api.post<Quote>('/quotes', {
        clientName:    clientName.trim(),
        clientEmail:   clientEmail.trim() || undefined,
        clientPhone:   clientPhone.trim() || undefined,
        discount:      discountNum,
        shippingCost:  shippingNum,
        shippingNotes: shippingNotes.trim() || undefined,
        notes:         notes.trim() || undefined,
        validUntil:    validUntil || undefined,
        items:         validItems.map((i) => ({
          productId: i.productId,
          quantity:  Math.max(1, Math.round(i.quantity)),
          unitPrice: i.unitPrice,
        })),
      });
      toast.success('Presupuesto creado');
      setShowForm(false);
      resetForm();
      setExpanded(data.id);
      load();
    } catch (err: unknown) {
      toast.error(
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
        'Error al crear presupuesto',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (id: string, status: StatusKey) => {
    try {
      await api.patch(`/quotes/${id}/status`, { status });
      toast.success('Estado actualizado');
      setQuotes((prev) => prev.map((q) => (q.id === id ? { ...q, status } : q)));
    } catch {
      toast.error('Error al actualizar estado');
    }
  };

  const handleDelete = async (q: Quote) => {
    const ok = await confirmDialog({
      title: 'Eliminar presupuesto',
      message: `¿Querés eliminar el presupuesto de "${q.clientName}" (${fmt(q.total)})?`,
      confirmLabel: 'Eliminar',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await api.delete(`/quotes/${q.id}`);
      toast.success('Presupuesto eliminado');
      setQuotes((prev) => prev.filter((item) => item.id !== q.id));
    } catch {
      toast.error('No se pudo eliminar el presupuesto');
    }
  };

  const handleSendToPos = async (q: Quote) => {
    const payload = {
      quoteId: q.id,
      clientName: q.clientName,
      clientPhone: q.clientPhone ?? null,
      discount: Number(q.discount ?? 0),
      shippingCost: Number(q.shippingCost ?? 0),
      shippingNotes: q.shippingNotes ?? '',
      notes: q.cleanNotes ?? '',
      items: q.items.map((it) => ({
        productId: it.productId || it.product.id || '',
        name: it.product.name,
        quantity: it.quantity,
        unitPrice: Number(it.unitPrice),
        unit: it.product.unit ?? 'u',
        stock: it.product.stock ?? 9999,
      })),
    };
    try {
      sessionStorage.setItem('sm_pos_pending_quote', JSON.stringify(payload));
      window.dispatchEvent(new CustomEvent('sm-load-quote-to-pos'));
    } catch { /* noop */ }

    if (q.status === 'DRAFT' || q.status === 'SENT') {
      api.patch(`/quotes/${q.id}/status`, { status: 'ACCEPTED' }).catch(() => {});
      setQuotes((prev) => prev.map((item) => (item.id === q.id ? { ...item, status: 'ACCEPTED' } : item)));
    }

    toast.success(`Presupuesto de ${q.clientName} enviado al POS`);
    router.push('/pos');
  };

  const visibleQuotes = useMemo(() => {
    const q = searchList.trim().toLowerCase();
    if (!q) return quotes;
    return quotes.filter(
      (item) =>
        item.clientName.toLowerCase().includes(q) ||
        (item.clientPhone ?? '').toLowerCase().includes(q) ||
        (item.clientEmail ?? '').toLowerCase().includes(q) ||
        item.items.some((it) => it.product.name.toLowerCase().includes(q)),
    );
  }, [quotes, searchList]);

  return (
    <div className="w-full space-y-5 animate-fade-in">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 bg-gold/10 border border-gold/20 rounded-2xl flex items-center justify-center shrink-0">
            <ClipboardList className="w-5 h-5 text-gold" />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg font-bold text-ivory leading-tight">Presupuestos</h1>
            <p className="text-xs text-ivory/45 mt-0.5">
              Armá presupuestos con varios productos y envío, compartilos en PDF o WhatsApp y pasalos al POS en 1 clic
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            if (showForm) {
              setShowForm(false);
            } else {
              resetForm();
              setShowForm(true);
            }
          }}
          className="inline-flex items-center gap-2 px-4 py-2 bg-gold hover:bg-gold-light text-navy text-sm font-bold rounded-xl transition-colors shadow-sm shrink-0"
        >
          <Plus className="w-4 h-4" />
          Nuevo presupuesto
        </button>
      </div>

      {/* Formulario Nuevo Presupuesto */}
      {showForm && (
        <div className="bg-navy-light border border-gold/25 rounded-2xl p-4 sm:p-5 space-y-5 shadow-xl animate-fade-in">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-ivory/10">
            <div>
              <h2 className="text-sm font-bold text-ivory">Nuevo presupuesto</h2>
              <p className="text-xs text-ivory/45 mt-0.5">
                Agregá todos los productos que necesites, sumá envío si aplica y guardá para generar el PDF o enviarlo al POS.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="p-1.5 rounded-lg text-ivory/40 hover:text-ivory hover:bg-white/5"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Cliente */}
          <div className="space-y-3">
            {clients.length > 0 && (
              <div className="max-w-md">
                <label className="text-[11px] font-medium text-ivory/55 mb-1 flex items-center gap-1.5">
                  <UserRound className="w-3.5 h-3.5 text-gold/80" />
                  Elegir cliente guardado <span className="text-ivory/30">(opcional)</span>
                </label>
                <CustomSelect
                  value={selectedClientId}
                  onChange={handlePickClient}
                  searchable
                  allowClear
                  placeholder="Buscar cliente registrado..."
                  searchPlaceholder="Nombre, teléfono o email..."
                  options={clients.map((c) => ({
                    value: c.id,
                    label: c.name,
                    sublabel: [c.phone, c.email].filter(Boolean).join(' · ') || undefined,
                  }))}
                  buttonClassName="!py-2 !text-xs !rounded-xl"
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-[11px] font-medium text-ivory/55 mb-1 block">Cliente *</label>
                <input
                  type="text"
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  placeholder="Nombre o razón social"
                  className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-2 text-sm text-ivory placeholder:text-ivory/30 outline-none"
                />
              </div>
              <div>
                <label className="text-[11px] font-medium text-ivory/55 mb-1 block">Teléfono / WhatsApp</label>
                <input
                  type="text"
                  value={clientPhone}
                  onChange={(e) => setClientPhone(e.target.value)}
                  placeholder="Ej: 11 5555-1234"
                  className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-2 text-sm text-ivory placeholder:text-ivory/30 outline-none"
                />
              </div>
              <div>
                <label className="text-[11px] font-medium text-ivory/55 mb-1 block">Email</label>
                <input
                  type="email"
                  value={clientEmail}
                  onChange={(e) => setClientEmail(e.target.value)}
                  placeholder="cliente@correo.com"
                  className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-2 text-sm text-ivory placeholder:text-ivory/30 outline-none"
                />
              </div>
            </div>
          </div>

          {/* Buscador + Lista de múltiples productos */}
          <div className="space-y-3 rounded-xl border border-ivory/10 bg-navy/45 p-3.5 sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Package className="w-4 h-4 text-gold" />
                <span className="text-xs font-bold text-ivory">
                  Productos del presupuesto ({items.length})
                </span>
              </div>
              <span className="text-[11px] text-ivory/45">
                Tocá los productos que quieras sumar — podés agregar todos los que necesites
              </span>
            </div>

            {/* Buscador de inventario */}
            <div className="relative">
              <Search className="w-4 h-4 text-ivory/35 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                value={productQuery}
                onChange={(e) => setProductQuery(e.target.value)}
                placeholder="Buscar producto por nombre o SKU para agregar..."
                className="w-full pl-9 pr-3 py-2 bg-navy border border-gold/25 focus:border-gold rounded-xl text-xs sm:text-sm text-ivory placeholder:text-ivory/30 outline-none"
              />
            </div>

            {/* Sugerencias rápidas */}
            {filteredProducts.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {filteredProducts.map((p) => {
                  const inList = items.find((i) => i.productId === p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => addProductToQuote(p)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs border transition-colors ${
                        inList
                          ? 'bg-gold/15 border-gold/45 text-gold font-semibold'
                          : 'bg-white/5 hover:bg-gold/10 border-ivory/10 hover:border-gold/35 text-ivory/80'
                      }`}
                    >
                      <Plus className="w-3 h-3 shrink-0" />
                      <span className="truncate max-w-[180px]">{p.name}</span>
                      <span className="text-[11px] text-ivory/50 tabular-nums">{fmt(p.price)}</span>
                      {inList && (
                        <span className="px-1.5 py-0.2 rounded bg-gold text-navy text-[10px] font-extrabold tabular-nums">
                          ×{inList.quantity}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Ítems cargados */}
            {items.length === 0 ? (
              <div className="py-5 text-center text-xs text-ivory/40 border border-dashed border-ivory/10 rounded-xl">
                Todavía no agregaste productos. Buscá y tocá arriba para sumar el primero.
              </div>
            ) : (
              <div className="space-y-2">
                {items.map((item, idx) => (
                  <div
                    key={item.key}
                    className="grid grid-cols-12 gap-2 items-center bg-navy-light/90 border border-ivory/10 rounded-xl p-2.5"
                  >
                    <div className="col-span-12 sm:col-span-5 min-w-0">
                      <p className="text-xs font-semibold text-ivory truncate">{item.name}</p>
                      {item.sku && <p className="text-[10px] font-mono text-ivory/35">{item.sku}</p>}
                    </div>
                    <div className="col-span-4 sm:col-span-2">
                      <label className="sm:hidden block text-[10px] text-ivory/40 mb-0.5">Cant.</label>
                      <input
                        type="number"
                        min={1}
                        value={item.quantity}
                        onChange={(e) => updateItem(idx, 'quantity', Math.max(1, parseInt(e.target.value) || 1))}
                        className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-lg px-2 py-1.5 text-xs text-center tabular-nums text-ivory outline-none"
                      />
                    </div>
                    <div className="col-span-5 sm:col-span-3">
                      <label className="sm:hidden block text-[10px] text-ivory/40 mb-0.5">P. Unit ($)</label>
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={item.unitPrice}
                        onChange={(e) => updateItem(idx, 'unitPrice', Math.max(0, parseFloat(e.target.value) || 0))}
                        className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-lg px-2.5 py-1.5 text-xs tabular-nums text-ivory outline-none"
                      />
                    </div>
                    <div className="col-span-3 sm:col-span-2 flex items-center justify-end gap-1.5">
                      <span className="text-xs font-bold text-gold tabular-nums">
                        {fmt(item.quantity * item.unitPrice)}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeItem(idx)}
                        title="Quitar producto"
                        className="p-1 rounded-lg text-ivory/35 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Envío / Flete + Descuento + Validez + Notas */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="text-[11px] font-medium text-ivory/55 mb-1 flex items-center gap-1">
                <Truck className="w-3.5 h-3.5 text-sky-400" />
                Costo de envío ($)
              </label>
              <input
                type="number"
                min={0}
                step="any"
                value={shippingCost}
                onChange={(e) => setShippingCost(e.target.value)}
                placeholder="0"
                className="w-full bg-navy border border-ivory/15 focus:border-sky-400/60 rounded-xl px-3 py-2 text-sm tabular-nums text-ivory outline-none"
              />
            </div>
            <div>
              <label className="text-[11px] font-medium text-ivory/55 mb-1 block">Detalle del envío</label>
              <input
                type="text"
                value={shippingNotes}
                onChange={(e) => setShippingNotes(e.target.value)}
                placeholder="Ej: Envío a domicilio / Flete"
                className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-2 text-sm text-ivory placeholder:text-ivory/30 outline-none"
              />
            </div>
            <div>
              <label className="text-[11px] font-medium text-ivory/55 mb-1 block">Descuento ($)</label>
              <input
                type="number"
                min={0}
                step="any"
                value={discount}
                onChange={(e) => setDiscount(e.target.value)}
                placeholder="0"
                className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-2 text-sm tabular-nums text-ivory outline-none"
              />
            </div>
            <div>
              <label className="text-[11px] font-medium text-ivory/55 mb-1 flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5 text-ivory/45" />
                Válido hasta
              </label>
              <input
                type="date"
                value={validUntil}
                onChange={(e) => setValidUntil(e.target.value)}
                className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-2 text-sm text-ivory outline-none"
              />
            </div>
          </div>

          <div>
            <label className="text-[11px] font-medium text-ivory/55 mb-1 block">Notas / Condiciones (opcional)</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ej: Seña del 50%, entrega en 48 hs hábiles..."
              className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-2 text-sm text-ivory placeholder:text-ivory/30 outline-none"
            />
          </div>

          {/* Resumen + Botones */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-ivory/10">
            <div className="text-xs space-y-0.5 tabular-nums">
              <p className="text-ivory/50">
                Productos: <span className="text-ivory/85 font-semibold">{fmt(itemsSubtotal)}</span>
                {shippingNum > 0 && <> · Envío: <span className="text-sky-300 font-semibold">+{fmt(shippingNum)}</span></>}
                {discountNum > 0 && <> · Desc.: <span className="text-emerald-300 font-semibold">-{fmt(discountNum)}</span></>}
              </p>
              <p className="text-base font-bold text-gold">Total presupuesto: {fmt(total)}</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/70 hover:text-ivory transition-colors"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleCreate}
                disabled={saving || items.length === 0}
                className="inline-flex items-center gap-1.5 px-5 py-2 bg-gold hover:bg-gold-light text-navy text-sm font-bold rounded-xl disabled:opacity-45 transition-colors"
              >
                <Check className="w-4 h-4" />
                {saving ? 'Guardando...' : 'Guardar presupuesto'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Buscador de presupuestos */}
      {quotes.length > 0 && (
        <div className="relative">
          <Search className="w-4 h-4 text-ivory/35 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            value={searchList}
            onChange={(e) => setSearchList(e.target.value)}
            placeholder="Buscar presupuesto por cliente, teléfono o producto..."
            className="w-full pl-10 pr-4 py-2.5 bg-navy-light border border-ivory/10 focus:border-gold/50 rounded-xl text-sm text-ivory placeholder:text-ivory/30 outline-none"
          />
        </div>
      )}

      {/* Lista de Presupuestos */}
      <div className="bg-navy-light border border-gold/10 rounded-2xl overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-gold/10 flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-ivory">Presupuestos ({visibleQuotes.length})</h2>
        </div>

        {loading ? (
          <div className="px-5 py-10 flex justify-center">
            <div className="w-6 h-6 border-2 border-gold border-t-transparent rounded-full animate-spin" />
          </div>
        ) : visibleQuotes.length === 0 ? (
          <div className="px-5 py-12 text-center space-y-2">
            <ClipboardList className="w-9 h-9 text-ivory/15 mx-auto" />
            <p className="text-sm text-ivory/40">
              {searchList ? `Sin resultados para "${searchList}"` : 'Sin presupuestos creados'}
            </p>
            {!searchList && (
              <button
                type="button"
                onClick={() => { resetForm(); setShowForm(true); }}
                className="text-xs font-semibold text-gold hover:underline"
              >
                Crear primer presupuesto
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-gold/10">
            {visibleQuotes.map((q) => {
              const cfg = STATUS_CFG[q.status] ?? STATUS_CFG.DRAFT;
              const isOpen = expanded === q.id;
              const shipping = Number(q.shippingCost ?? 0);
              const discountVal = Number(q.discount ?? 0);

              return (
                <div key={q.id} className="transition-colors">
                  <div className="px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center gap-3 hover:bg-white/[0.02]">
                    <button
                      type="button"
                      onClick={() => setExpanded(isOpen ? null : q.id)}
                      className="flex-1 min-w-0 flex items-center justify-between gap-3 text-left"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-sm font-semibold text-ivory truncate">{q.clientName}</p>
                          <span className="text-[11px] bg-white/5 border border-ivory/10 text-ivory/60 px-2 py-0.5 rounded-md">
                            {q.items.length} producto{q.items.length !== 1 ? 's' : ''}
                          </span>
                          {shipping > 0 && (
                            <span className="inline-flex items-center gap-1 text-[11px] bg-sky-500/12 border border-sky-500/30 text-sky-300 px-2 py-0.5 rounded-md">
                              <Truck className="w-3 h-3" /> +{fmt(shipping)}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-ivory/40 mt-0.5 truncate">
                          {new Date(q.createdAt).toLocaleDateString('es-AR')} · {q.user.name}
                          {q.clientPhone && <> · {q.clientPhone}</>}
                          {q.validUntil && <> · Válido hasta {new Date(q.validUntil).toLocaleDateString('es-AR')}</>}
                        </p>
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0">
                        <span className="text-base font-bold text-gold tabular-nums">{fmt(q.total)}</span>
                        {isOpen ? (
                          <ChevronUp className="w-4 h-4 text-ivory/40" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-ivory/40" />
                        )}
                      </div>
                    </button>

                    <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                      <div className="w-32">
                        <CustomSelect
                          value={q.status}
                          onChange={(val) => handleStatusChange(q.id, val as StatusKey)}
                          options={Object.entries(STATUS_CFG).map(([k, v]) => ({ value: k, label: v.label }))}
                          buttonClassName={`!py-1 !px-2.5 !text-xs !font-semibold !rounded-lg ${cfg.bg} ${cfg.color}`}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => handleSendToPos(q)}
                        title="Cargar todo este presupuesto en el Punto de Venta"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gold hover:bg-gold-light text-navy text-xs font-bold transition-colors whitespace-nowrap"
                      >
                        <ShoppingCart className="w-3.5 h-3.5" />
                        Enviar al POS
                      </button>
                    </div>
                  </div>

                  {isOpen && (
                    <div className="px-4 sm:px-5 pb-4 pt-3 bg-navy/40 border-t border-ivory/8 space-y-3">
                      {/* Acciones rápidas: PDF Proforma, WhatsApp, Eliminar */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openQuoteProformaPdf(q, tenant?.name ?? 'Mi Comercio', tenant?.phone, tenant?.address)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/85 hover:text-gold transition-colors"
                          >
                            <FileText className="w-3.5 h-3.5 text-gold" />
                            PDF / Proforma
                          </button>
                          <a
                            href={buildWhatsAppQuoteUrl(q, tenant?.name ?? 'Mi Comercio')}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-xs font-semibold text-emerald-300 transition-colors"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            Enviar por WhatsApp
                          </a>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDelete(q)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 border border-red-500/25 text-xs font-semibold text-red-400 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Eliminar
                        </button>
                      </div>

                      {/* Tabla de ítems responsive */}
                      <div className="overflow-x-auto rounded-xl border border-ivory/10 bg-navy-light/70">
                        <table className="w-full text-xs min-w-[420px]">
                          <thead>
                            <tr className="text-[11px] text-ivory/40 uppercase border-b border-ivory/10">
                              <th className="text-left px-3 py-2">Producto</th>
                              <th className="text-center px-3 py-2">Cant.</th>
                              <th className="text-right px-3 py-2">P. Unit.</th>
                              <th className="text-right px-3 py-2">Subtotal</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-ivory/5">
                            {q.items.map((item, i) => (
                              <tr key={i}>
                                <td className="px-3 py-2 text-ivory/90 font-medium">{item.product.name}</td>
                                <td className="px-3 py-2 text-center text-ivory/65 tabular-nums">{item.quantity}</td>
                                <td className="px-3 py-2 text-right text-ivory/65 tabular-nums">{fmt(item.unitPrice)}</td>
                                <td className="px-3 py-2 text-right font-semibold text-ivory tabular-nums">{fmt(item.subtotal)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      {/* Detalle envío / descuento / notas */}
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="space-y-0.5 text-ivory/50">
                          {q.cleanNotes && <p>Notas: <span className="text-ivory/80">{q.cleanNotes}</span></p>}
                          {shipping > 0 && q.shippingNotes && (
                            <p>Envío: <span className="text-sky-300">{q.shippingNotes}</span></p>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-3 tabular-nums">
                          {shipping > 0 && (
                            <span className="text-sky-300 font-medium">Envío: +{fmt(shipping)}</span>
                          )}
                          {discountVal > 0 && (
                            <span className="text-emerald-300 font-medium">Descuento: -{fmt(discountVal)}</span>
                          )}
                          <span className="text-sm font-bold text-gold">Total: {fmt(q.total)}</span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
