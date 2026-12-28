'use client';

import { useState, useEffect, useCallback } from 'react';
import { Truck, Plus, Pencil, Trash2, X, Check, Phone, Mail, MapPin, History, ShoppingBag, CalendarDays, ChevronDown, ChevronUp, Loader2, Wallet, Upload, MessageCircle, Link2, Copy } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { useUndoRedo } from '@/context/UndoRedoContext';
import SupplierAccountModal from '@/components/suppliers/SupplierAccountModal';
import EntityExcelImportModal from '@/components/ui/EntityExcelImportModal';

interface LastPurchase { id: string; total: number; createdAt: string; }
interface YearPurchases { total: number; count: number; }

interface Supplier {
  id: string;
  name: string;
  cuit?: string | null;
  contact: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  notes: string | null;
  isActive: boolean;
  portalEnabled?: boolean;
  portalToken?: string | null;
  portalShowSoldColumn?: boolean;
  createdAt: string;
  balanceOwed?: number;
  lastPurchase: LastPurchase | null;
  yearPurchases: YearPurchases;
}

interface YearGroup {
  year: number;
  total: number;
  count: number;
  purchases: { id: string; total: string; createdAt: string; notes: string | null; user: { name: string }; items: { product: { name: string }; quantity: number; unitCost: string }[] }[];
}

interface SupplierForm { name: string; cuit: string; contact: string; email: string; phone: string; address: string; notes: string; }

const EMPTY: SupplierForm = { name: '', cuit: '', contact: '', email: '', phone: '', address: '', notes: '' };

export default function ProveedoresPage() {
  const { subscription, user } = useAuth();
  const { pushAction } = useUndoRedo();
  const isAdmin = user?.role === 'ADMIN';

  const [suppliers, setSuppliers]   = useState<Supplier[]>([]);
  const [isLoading, setIsLoading]   = useState(true);
  const [error, setError]           = useState<string | null>(null);
  const [search, setSearch]         = useState('');

  const [modal, setModal]           = useState<'create' | { id: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Supplier | null>(null);
  const [deleting, setDeleting]     = useState(false);
  const [historyModal, setHistoryModal] = useState<string | null>(null);
  const [accountModalId, setAccountModalId] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [historyData, setHistoryData]   = useState<{ supplier: Supplier; history: YearGroup[] } | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [expandedYear, setExpandedYear]    = useState<number | null>(null);
  const [form, setForm]             = useState<SupplierForm>(EMPTY);
  const [saving, setSaving]         = useState(false);
  const [formError, setFormError]   = useState<string | null>(null);
  const [portalBusyId, setPortalBusyId] = useState<string | null>(null);

  const handleToggleOrCopyPortal = async (s: Supplier) => {
    if (!isAdmin) return;
    setPortalBusyId(s.id);
    try {
      let token = s.portalToken;
      if (!s.portalEnabled || !token) {
        const { data } = await api.patch<{ portalToken: string }>(`/suppliers/${s.id}/portal`, {
          portalEnabled: true,
          portalShowSoldColumn: true,
        });
        token = data.portalToken;
        await load();
      }
      if (token && typeof window !== 'undefined') {
        const url = `${window.location.origin}/proveedor/${token}`;
        await navigator.clipboard?.writeText(url).catch(() => {});
        toast.success(`Link del portal de "${s.name}" copiado al portapapeles`);
      }
    } catch {
      toast.error('No se pudo activar el portal del proveedor');
    } finally {
      setPortalBusyId(null);
    }
  };

  const load = useCallback(async () => {
    setIsLoading(true); setError(null);
    try {
      const res = await api.get<Supplier[]>('/suppliers');
      setSuppliers(res.data);
    } catch {
      setError('No se pudieron cargar los proveedores.');
    } finally {
      setIsLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const openHistory = async (supplierId: string) => {
    setHistoryModal(supplierId); setHistoryData(null); setHistoryLoading(true); setExpandedYear(null);
    try {
      const res = await api.get<{ supplier: Supplier; history: YearGroup[] }>(`/suppliers/${supplierId}/purchase-history`);
      setHistoryData(res.data);
      if (res.data.history.length > 0) setExpandedYear(res.data.history[0].year);
    } finally { setHistoryLoading(false); }
  };

  const openCreate = () => { setForm(EMPTY); setFormError(null); setModal('create'); };
  const openEdit   = (s: Supplier) => {
    const f: SupplierForm = { name: s.name, cuit: s.cuit ?? '', contact: s.contact ?? '', email: s.email ?? '', phone: s.phone ?? '', address: s.address ?? '', notes: s.notes ?? '' };
    setForm(f);
    setFormError(null); setModal({ id: s.id });
  };

  const handleSubmit = async () => {
    setSaving(true); setFormError(null);
    const payload = { name: form.name, cuit: form.cuit || undefined, contact: form.contact || undefined, email: form.email || undefined, phone: form.phone || undefined, address: form.address || undefined, notes: form.notes || undefined };
    try {
      if (modal === 'create') {
        await api.post('/suppliers', payload);
        toast.success('Proveedor creado');
      } else if (modal && typeof modal === 'object') {
        await api.patch(`/suppliers/${modal.id}`, payload);
        toast.success('Proveedor actualizado');
      }
      setModal(null); load();
    } catch (err: unknown) {
      setFormError((err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'Error al guardar.');
    } finally { setSaving(false); }
  };

  const handleDeleteSupplier = async (supplier: Supplier) => {
    setDeleting(true);
    try {
      const { data } = await api.delete<{ message?: string }>(`/suppliers/${supplier.id}`);
      toast.success(data?.message ?? `Proveedor "${supplier.name}" eliminado`);
      setDeleteTarget(null);
      setModal(null);
      await load();
      pushAction({
        label: `Eliminar proveedor "${supplier.name}"`,
        undo: async () => {
          await api.post(`/suppliers/${supplier.id}/restore`);
          await load();
        },
        redo: async () => {
          await api.delete(`/suppliers/${supplier.id}`);
          await load();
        },
      });
    } catch (err: unknown) {
      toast.error((err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'Error al eliminar proveedor');
    } finally {
      setDeleting(false);
    }
  };

  const filtered = suppliers.filter((s) =>
    s.name.toLowerCase().includes(search.toLowerCase()) ||
    s.email?.toLowerCase().includes(search.toLowerCase()) ||
    s.phone?.includes(search)
  );

  if (!subscription?.hasSuppliers) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center max-w-xs space-y-3">
          <Truck className="w-12 h-12 text-ivory/20 mx-auto" />
          <p className="text-ivory/40 text-sm">El módulo de Proveedores no está habilitado en tu plan.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col p-6 gap-6">

      {/* ── Header ── */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-gold/10 border border-gold/20 rounded-2xl flex items-center justify-center">
            <Truck className="w-5 h-5 text-gold" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-ivory">Proveedores</h2>
            <p className="text-xs text-ivory/40">{suppliers.filter((s) => s.isActive).length} proveedores activos</p>
          </div>
        </div>
        {isAdmin && (
          <div className="flex items-center gap-2">
            <button onClick={() => setImportOpen(true)} className="flex items-center gap-1.5 bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory/80 text-xs font-medium px-3 py-2 rounded-xl transition-colors">
              <Upload className="w-3.5 h-3.5 text-gold" /> Importar Excel
            </button>
            <button onClick={openCreate} className="flex items-center gap-2 bg-gold hover:bg-gold-light text-navy text-sm font-bold px-4 py-2 rounded-xl transition-colors shadow-lg shadow-gold/20">
              <Plus className="w-4 h-4" /> Nuevo Proveedor
            </button>
          </div>
        )}
      </div>

      {/* ── Year summary cards ── */}
      {suppliers.length > 0 && (
        <div className="grid grid-cols-3 gap-3">
          <div className="bg-navy-light border border-gold/10 rounded-2xl p-4">
            <p className="text-xs text-ivory/40 mb-1">Proveedores activos</p>
            <p className="text-2xl font-bold text-ivory">{suppliers.filter((s) => s.isActive).length}</p>
          </div>
          <div className="bg-navy-light border border-gold/10 rounded-2xl p-4">
            <p className="text-xs text-ivory/40 mb-1">Compras este año</p>
            <p className="text-2xl font-bold text-gold tabular-nums">
              ${suppliers.reduce((s, sup) => s + sup.yearPurchases.total, 0).toLocaleString('es-AR', { minimumFractionDigits: 0 })}
            </p>
          </div>
          <div className="bg-navy-light border border-gold/10 rounded-2xl p-4">
            <p className="text-xs text-ivory/40 mb-1">Órdenes este año</p>
            <p className="text-2xl font-bold text-ivory">{suppliers.reduce((s, sup) => s + sup.yearPurchases.count, 0)}</p>
          </div>
        </div>
      )}

      {/* ── Search ── */}
      <input
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Buscar por nombre, email o teléfono..."
        className="w-full max-w-sm bg-navy-light border border-gold/10 focus:border-gold/30 text-ivory placeholder-ivory/30 text-sm rounded-xl px-4 py-2.5 outline-none transition-colors"
      />

      {/* ── List ── */}
      <div className="flex-1 bg-navy-light border border-gold/10 rounded-2xl overflow-hidden">
        {isLoading ? (
          <div className="flex items-center justify-center h-48">
            <div className="w-6 h-6 border-2 border-gold/30 border-t-gold rounded-full animate-spin" />
          </div>
        ) : error ? (
          <div className="flex items-center justify-center h-48"><p className="text-sm text-red-400">{error}</p></div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-48 gap-3 text-ivory/25">
            <Truck className="w-10 h-10" />
            <p className="text-sm">{search ? 'Sin resultados' : 'No hay proveedores registrados'}</p>
          </div>
        ) : (
          <div className="divide-y divide-gold/5">
            {filtered.map((s) => (
              <div key={s.id} className="flex items-start justify-between px-5 py-4 hover:bg-white/3 transition-colors group">
                <div className="flex items-start gap-4 min-w-0 flex-1">
                  <div className="w-9 h-9 bg-gold/10 border border-gold/15 rounded-xl flex items-center justify-center flex-shrink-0 mt-0.5">
                    <Truck className="w-4 h-4 text-gold/70" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-semibold text-ivory">{s.name}</p>
                      {s.cuit && <span className="text-[11px] font-mono text-ivory/40">CUIT {s.cuit}</span>}
                      {(s.balanceOwed ?? 0) > 0 && (
                        <span className="text-[11px] font-semibold tabular-nums px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300">
                          Saldo: ${Number(s.balanceOwed).toLocaleString('es-AR', { maximumFractionDigits: 0 })}
                        </span>
                      )}
                      {!s.isActive && <span className="text-xs text-ivory/30 bg-white/5 px-1.5 py-0.5 rounded">Inactivo</span>}
                    </div>
                    {s.contact && <p className="text-xs text-ivory/50 mt-0.5">{s.contact}</p>}
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1.5">
                      {s.phone && <span className="flex items-center gap-1 text-xs text-ivory/40"><Phone className="w-3 h-3" /> {s.phone}</span>}
                      {s.email && <span className="flex items-center gap-1 text-xs text-ivory/40"><Mail className="w-3 h-3" /> {s.email}</span>}
                      {s.address && <span className="flex items-center gap-1 text-xs text-ivory/40"><MapPin className="w-3 h-3" /> {s.address}</span>}
                    </div>
                    {/* Purchase stats */}
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2">
                      {s.lastPurchase ? (
                        <span className="flex items-center gap-1 text-xs text-ivory/50">
                          <ShoppingBag className="w-3 h-3 text-gold/50" />
                          Última compra: <span className="text-gold font-medium">${s.lastPurchase.total.toLocaleString('es-AR', { minimumFractionDigits: 0 })}</span>
                          &nbsp;·&nbsp;
                          {new Date(s.lastPurchase.createdAt).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit' })}
                        </span>
                      ) : (
                        <span className="text-xs text-ivory/25 italic">Sin compras registradas</span>
                      )}
                      {s.yearPurchases.count > 0 && (
                        <span className="flex items-center gap-1 text-xs text-ivory/40">
                          <CalendarDays className="w-3 h-3" />
                          Este año: <span className="text-ivory/70 font-medium">${s.yearPurchases.total.toLocaleString('es-AR', { minimumFractionDigits: 0 })}</span> ({s.yearPurchases.count} órdenes)
                        </span>
                      )}
                    </div>
                    {s.notes && <p className="text-xs text-ivory/30 mt-1.5 italic">{s.notes}</p>}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 flex-shrink-0 flex-wrap justify-end">
                  {s.phone && (() => {
                    const digits = s.phone.replace(/\D/g, '');
                    if (digits.length < 6) return null;
                    const waNum = digits.startsWith('54') ? digits : `549${digits.replace(/^0+/, '')}`;
                    return (
                      <a
                        href={`https://wa.me/${waNum}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-emerald-300 hover:text-emerald-200 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 rounded-lg transition-colors"
                        title={`Escribir por WhatsApp a ${s.name} (${s.phone})`}
                      >
                        <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                      </a>
                    );
                  })()}
                  {isAdmin && (
                    <button
                      type="button"
                      disabled={portalBusyId === s.id}
                      onClick={() => handleToggleOrCopyPortal(s)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                        s.portalEnabled
                          ? 'bg-sky-500/15 hover:bg-sky-500/25 border-sky-500/35 text-sky-300'
                          : 'bg-white/5 hover:bg-sky-500/15 border-ivory/10 text-ivory/70 hover:text-sky-300'
                      }`}
                      title={
                        s.portalEnabled
                          ? 'Copiar link del portal en vivo del proveedor (con retiros y columna de vendidos)'
                          : 'Activar y copiar link del portal en vivo para este proveedor'
                      }
                    >
                      {portalBusyId === s.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : s.portalEnabled ? <Copy className="w-3.5 h-3.5" /> : <Link2 className="w-3.5 h-3.5" />}
                      {s.portalEnabled ? 'Copiar Portal' : 'Portal Link'}
                    </button>
                  )}
                  <button onClick={() => setAccountModalId(s.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-ivory/70 hover:text-gold bg-white/5 hover:bg-gold/10 border border-ivory/10 rounded-lg transition-colors"
                    title="Cuenta corriente y pagos">
                    <Wallet className="w-3.5 h-3.5" /> Cta. Cte.
                  </button>
                  <button onClick={() => openHistory(s.id)}
                    className="p-2 text-ivory/50 hover:text-gold bg-white/5 hover:bg-gold/10 rounded-lg transition-colors" title="Historial de compras">
                    <History className="w-3.5 h-3.5" />
                  </button>
                  {isAdmin && (
                    <>
                      <button onClick={() => openEdit(s)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-ivory/70 hover:text-gold bg-white/5 hover:bg-gold/10 border border-ivory/10 rounded-lg transition-colors"
                        title="Editar proveedor">
                        <Pencil className="w-3.5 h-3.5" /> Editar
                      </button>
                      <button onClick={() => setDeleteTarget(s)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-400/85 hover:text-red-300 bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 rounded-lg transition-colors"
                        title="Eliminar proveedor">
                        <Trash2 className="w-3.5 h-3.5" /> Eliminar
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {accountModalId && (
        <SupplierAccountModal
          supplierId={accountModalId}
          onClose={() => setAccountModalId(null)}
          onUpdated={() => load()}
        />
      )}

      {importOpen && (
        <EntityExcelImportModal
          kind="suppliers"
          onClose={() => setImportOpen(false)}
          onImported={() => load()}
        />
      )}

      {/* ── History modal ── */}
      {historyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-navy border border-gold/20 rounded-3xl shadow-2xl w-full max-w-2xl p-6 space-y-4 max-h-[88vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-gold" />
                <h3 className="text-base font-bold text-ivory">
                  {historyData ? `Historial — ${historyData.supplier.name}` : 'Cargando...'}
                </h3>
              </div>
              <button onClick={() => setHistoryModal(null)} className="p-2 text-ivory/30 hover:text-ivory hover:bg-white/5 rounded-xl"><X className="w-4 h-4" /></button>
            </div>

            {historyLoading ? (
              <div className="flex items-center justify-center py-12">
                <div className="w-6 h-6 border-2 border-gold/30 border-t-gold rounded-full animate-spin" />
              </div>
            ) : historyData?.history.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 gap-2 text-ivory/25">
                <ShoppingBag className="w-10 h-10" />
                <p className="text-sm">Sin compras registradas para este proveedor</p>
              </div>
            ) : (
              <div className="space-y-2">
                {historyData?.history.map((yr) => (
                  <div key={yr.year} className="bg-navy-light border border-gold/10 rounded-2xl overflow-hidden">
                    <button className="w-full flex items-center justify-between px-5 py-3.5 hover:bg-white/3 transition-colors"
                      onClick={() => setExpandedYear(expandedYear === yr.year ? null : yr.year)}>
                      <div className="flex items-center gap-3">
                        <span className="text-sm font-bold text-ivory">{yr.year}</span>
                        <span className="text-xs text-ivory/40">{yr.count} órden{yr.count !== 1 ? 'es' : ''}</span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-base font-bold text-gold tabular-nums">
                          ${yr.total.toLocaleString('es-AR', { minimumFractionDigits: 0 })}
                        </span>
                        {expandedYear === yr.year ? <ChevronUp className="w-4 h-4 text-ivory/30" /> : <ChevronDown className="w-4 h-4 text-ivory/30" />}
                      </div>
                    </button>

                    {expandedYear === yr.year && (
                      <div className="border-t border-gold/10">
                        {yr.purchases.map((p) => (
                          <div key={p.id} className="px-5 py-3 border-b border-gold/5 last:border-0">
                            <div className="flex items-center justify-between mb-2">
                              <div className="flex items-center gap-2">
                                <span className="text-xs text-ivory/40">
                                  {new Date(p.createdAt).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' })}
                                </span>
                                <span className="text-xs text-ivory/30">· {p.user.name}</span>
                              </div>
                              <span className="text-sm font-bold text-ivory tabular-nums">
                                ${Number(p.total).toLocaleString('es-AR', { minimumFractionDigits: 0 })}
                              </span>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {p.items.map((it, i) => (
                                <span key={i} className="text-[11px] bg-white/5 text-ivory/50 px-2 py-0.5 rounded-lg">
                                  {it.quantity}× {it.product.name}
                                </span>
                              ))}
                            </div>
                            {p.notes && <p className="text-xs text-ivory/30 italic mt-1">{p.notes}</p>}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Modal ── */}
      {modal !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-navy border border-gold/20 rounded-3xl shadow-2xl w-full max-w-md p-6 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-ivory">{modal === 'create' ? 'Nuevo Proveedor' : 'Editar Proveedor'}</h3>
              <button onClick={() => setModal(null)} className="p-2 text-ivory/30 hover:text-ivory hover:bg-white/5 rounded-xl"><X className="w-4 h-4" /></button>
            </div>

            <div className="space-y-3">
              {[
                { key: 'name',    label: 'Nombre *',         placeholder: 'Distribuidora XYZ' },
                { key: 'cuit',    label: 'CUIT (opc.)',      placeholder: '30-12345678-9' },
                { key: 'contact', label: 'Contacto',         placeholder: 'Nombre del responsable' },
                { key: 'email',   label: 'Email',            placeholder: 'proveedor@ejemplo.com' },
                { key: 'phone',   label: 'Teléfono',         placeholder: '+54 9 11 1234-5678' },
                { key: 'address', label: 'Dirección',        placeholder: 'Av. Ejemplo 1234, CABA' },
                { key: 'notes',   label: 'Notas',            placeholder: 'Condiciones de pago, etc.' },
              ].map(({ key, label, placeholder }) => (
                <div key={key}>
                  <label className="block text-xs text-ivory/50 mb-1">{label}</label>
                  <input
                    value={(form as unknown as Record<string, string>)[key]}
                    onChange={(e) => setForm({ ...form, [key]: e.target.value } as SupplierForm)}
                    placeholder={placeholder}
                    className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/20 text-sm rounded-xl px-4 py-2.5 outline-none transition-colors"
                  />
                </div>
              ))}
            </div>

            {formError && <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl px-4 py-2">{formError}</p>}

            <div className="flex gap-2 pt-1">
              {modal !== 'create' && (
                <button
                  type="button"
                  onClick={() => {
                    const target = suppliers.find((s) => s.id === modal.id);
                    if (target) setDeleteTarget(target);
                  }}
                  className="px-3.5 py-2.5 text-sm font-semibold text-red-400 hover:text-red-300 bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 rounded-xl inline-flex items-center gap-1.5"
                >
                  <Trash2 className="w-4 h-4" /> Eliminar
                </button>
              )}
              <button onClick={() => setModal(null)} className="flex-1 py-2.5 text-sm text-ivory/50 hover:text-ivory bg-white/5 border border-white/10 rounded-xl">Cancelar</button>
              <button onClick={handleSubmit} disabled={saving || !form.name.trim()}
                className="flex-1 flex items-center justify-center gap-2 py-2.5 bg-gold hover:bg-gold-light disabled:opacity-50 text-navy text-sm font-bold rounded-xl">
                {saving ? <div className="w-4 h-4 border-2 border-navy/30 border-t-navy rounded-full animate-spin" /> : <Check className="w-4 h-4" />}
                {modal === 'create' ? 'Crear' : 'Guardar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Confirmación de eliminación con validación de integridad (#12) ── */}
      {deleteTarget && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="bg-navy-light border border-red-500/30 rounded-2xl shadow-2xl w-full max-w-md p-6 space-y-4 animate-scale-in">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-500/15 border border-red-500/30 flex items-center justify-center text-red-400">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-ivory">Eliminar proveedor</h3>
                <p className="text-xs text-ivory/50">Validación de integridad y resguardo de compras</p>
              </div>
            </div>
            <p className="text-sm text-ivory/75 leading-relaxed">
              ¿Seguro que querés eliminar a <strong className="text-ivory">{deleteTarget.name}</strong>?
              {deleteTarget.lastPurchase && (
                <span className="block mt-2 text-xs text-amber-300/90 bg-amber-500/10 border border-amber-500/20 rounded-xl px-3 py-2">
                  Este proveedor tiene compras registradas. Se aplicará una baja lógica para preservar el historial contable.
                </span>
              )}
            </p>
            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="flex-1 py-2.5 text-sm text-ivory/60 hover:text-ivory bg-white/5 border border-white/10 rounded-xl"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => handleDeleteSupplier(deleteTarget)}
                className="flex-1 py-2.5 text-sm font-bold text-white bg-red-600 hover:bg-red-500 disabled:opacity-50 rounded-xl inline-flex items-center justify-center gap-1.5"
              >
                {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                Confirmar eliminación
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
