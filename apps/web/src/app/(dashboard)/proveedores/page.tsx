'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { Truck, Plus, Pencil, Trash2, X, Check, Phone, Mail, MapPin, History, ShoppingBag, CalendarDays, ChevronDown, ChevronUp, Loader2, Wallet, Upload, MessageCircle, Link2, Copy, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { useAuth } from '@/context/AuthContext';
import { useUndoRedo } from '@/context/UndoRedoContext';
import SupplierAccountModal from '@/components/suppliers/SupplierAccountModal';
import EntityExcelImportModal from '@/components/ui/EntityExcelImportModal';
import QuickSupplierModal from '@/components/suppliers/QuickSupplierModal';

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
  allowNegativeStock?: boolean;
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
  const router = useRouter();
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

  const handleRegeneratePortalLink = async (s: Supplier) => {
    if (!isAdmin) return;
    const ok = await confirmDialog({
      title: `Regenerar link de "${s.name}"`,
      message: 'Se generará un nuevo enlace para el portal de este proveedor y el enlace anterior dejará de funcionar de inmediato. ¿Continuar?',
      confirmLabel: 'Regenerar link',
    });
    if (!ok) return;
    setPortalBusyId(s.id);
    try {
      const { data } = await api.patch<{ portalToken: string }>(`/suppliers/${s.id}/portal`, {
        portalEnabled: true,
        rotateToken: true,
      });
      await load();
      if (data?.portalToken && typeof window !== 'undefined') {
        const url = `${window.location.origin}/proveedor/${data.portalToken}`;
        await navigator.clipboard?.writeText(url).catch(() => {});
        toast.success(`Nuevo link de "${s.name}" generado y copiado al portapapeles`);
      }
    } catch {
      toast.error('No se pudo regenerar el link del proveedor');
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
    <div className="h-full flex flex-col p-4 sm:p-6 gap-5">

      {/* ── Header responsive ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 bg-gold/10 border border-gold/20 rounded-2xl flex items-center justify-center shrink-0">
            <Truck className="w-5 h-5 text-gold" />
          </div>
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-ivory truncate">Proveedores</h2>
            <p className="text-xs text-ivory/40">{suppliers.filter((s) => s.isActive).length} proveedores activos</p>
          </div>
        </div>
        {isAdmin && (
          <div className="w-full sm:w-auto grid grid-cols-2 sm:flex sm:items-center gap-2">
            <button onClick={() => setImportOpen(true)} className="inline-flex items-center justify-center gap-1.5 bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory/80 text-xs font-semibold px-3 py-2.5 sm:py-2 rounded-xl transition-colors min-w-0">
              <Upload className="w-3.5 h-3.5 text-gold shrink-0" />
              <span className="truncate">Importar Excel</span>
            </button>
            <button onClick={openCreate} className="inline-flex items-center justify-center gap-1.5 bg-gold hover:bg-gold-light text-navy text-xs sm:text-sm font-bold px-3.5 py-2.5 sm:py-2 rounded-xl transition-colors shadow-lg shadow-gold/20 min-w-0">
              <Plus className="w-4 h-4 shrink-0" />
              <span className="truncate">Nuevo Proveedor</span>
            </button>
          </div>
        )}
      </div>

      {/* ── Year summary cards ── */}
      {suppliers.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3">
          <div className="bg-navy-light border border-ivory/15 rounded-2xl p-3.5 sm:p-4">
            <p className="text-xs text-ivory/45 mb-1">Proveedores activos</p>
            <p className="text-xl sm:text-2xl font-bold text-ivory">{suppliers.filter((s) => s.isActive).length}</p>
          </div>
          <div className="bg-navy-light border border-ivory/15 rounded-2xl p-3.5 sm:p-4">
            <p className="text-xs text-ivory/45 mb-1">Compras este año</p>
            <p className="text-xl sm:text-2xl font-bold text-gold tabular-nums truncate">
              ${suppliers.reduce((s, sup) => s + sup.yearPurchases.total, 0).toLocaleString('es-AR', { minimumFractionDigits: 0 })}
            </p>
          </div>
          <div className="bg-navy-light border border-ivory/15 rounded-2xl p-3.5 sm:p-4">
            <p className="text-xs text-ivory/45 mb-1">Órdenes este año</p>
            <p className="text-xl sm:text-2xl font-bold text-ivory">{suppliers.reduce((s, sup) => s + sup.yearPurchases.count, 0)}</p>
          </div>
        </div>
      )}

      {/* ── Search ── */}
      <input
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Buscar por nombre, email o teléfono..."
        className="w-full sm:max-w-sm bg-navy-light border border-ivory/15 focus:border-gold text-ivory placeholder-ivory/35 text-sm rounded-xl px-4 py-2.5 outline-none transition-colors"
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
          <div className="divide-y divide-ivory/10">
            {filtered.map((s) => (
              <div key={s.id} className="flex flex-col md:flex-row md:items-start md:justify-between gap-3 px-4 sm:px-5 py-4 hover:bg-white/5 transition-colors group">
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => router.push(`/compras?supplierId=${s.id}`)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      router.push(`/compras?supplierId=${s.id}`);
                    }
                  }}
                  title={`Ver órdenes de compra de ${s.name}`}
                  className="flex items-start gap-3 sm:gap-4 min-w-0 flex-1 cursor-pointer text-left"
                >
                  <div className="w-9 h-9 bg-gold/10 border border-gold/15 rounded-xl flex items-center justify-center flex-shrink-0 mt-0.5">
                    <Truck className="w-4 h-4 text-gold/70" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-semibold text-ivory group-hover:text-gold transition-colors break-words">{s.name}</p>
                      {s.cuit && <span className="text-[11px] font-mono text-ivory/45">CUIT {s.cuit}</span>}
                      {s.allowNegativeStock && (
                        <span
                          className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400"
                          title="Permite vender productos de este proveedor con stock en 0 o negativo"
                        >
                          Vender en negativo
                        </span>
                      )}
                      {(s.balanceOwed ?? 0) > 0 && (
                        <span className="text-[11px] font-semibold tabular-nums px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300">
                          Saldo: ${Number(s.balanceOwed).toLocaleString('es-AR', { maximumFractionDigits: 0 })}
                        </span>
                      )}
                      {!s.isActive && <span className="text-xs text-ivory/40 bg-white/5 border border-ivory/15 px-1.5 py-0.5 rounded">Inactivo</span>}
                    </div>
                    {s.contact && <p className="text-xs text-ivory/50 mt-0.5">{s.contact}</p>}
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1.5">
                      {s.phone && <span className="flex items-center gap-1 text-xs text-ivory/45"><Phone className="w-3 h-3 shrink-0" /> {s.phone}</span>}
                      {s.email && <span className="flex items-center gap-1 text-xs text-ivory/45 break-all"><Mail className="w-3 h-3 shrink-0" /> {s.email}</span>}
                      {s.address && <span className="flex items-center gap-1 text-xs text-ivory/45"><MapPin className="w-3 h-3 shrink-0" /> {s.address}</span>}
                    </div>
                    {/* Purchase stats */}
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2">
                      {s.lastPurchase ? (
                        <span className="flex items-center gap-1 text-xs text-ivory/55">
                          <ShoppingBag className="w-3 h-3 text-gold/60 shrink-0" />
                          Última compra: <span className="text-gold font-medium">${s.lastPurchase.total.toLocaleString('es-AR', { minimumFractionDigits: 0 })}</span>
                          &nbsp;·&nbsp;
                          {new Date(s.lastPurchase.createdAt).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit' })}
                        </span>
                      ) : (
                        <span className="text-xs text-ivory/35 italic">Sin compras registradas</span>
                      )}
                      {s.yearPurchases.count > 0 && (
                        <span className="flex items-center gap-1 text-xs text-ivory/45">
                          <CalendarDays className="w-3 h-3 shrink-0" />
                          Este año: <span className="text-ivory/75 font-medium">${s.yearPurchases.total.toLocaleString('es-AR', { minimumFractionDigits: 0 })}</span> ({s.yearPurchases.count} órdenes)
                        </span>
                      )}
                    </div>
                    {s.notes && <p className="text-xs text-ivory/35 mt-1.5 italic">{s.notes}</p>}
                  </div>
                </div>
                <div className="flex items-center justify-center gap-1.5 flex-wrap pt-2.5 border-t border-ivory/10 md:pt-0 md:border-t-0 md:flex-shrink-0 md:justify-end">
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
                        <MessageCircle className="w-3.5 h-3.5 shrink-0" /> WhatsApp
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
                          : 'bg-white/5 hover:bg-sky-500/15 border-ivory/15 text-ivory/75 hover:text-sky-300'
                      }`}
                      title={
                        s.portalEnabled
                          ? 'Copiar link del portal en vivo del proveedor (con retiros y columna de vendidos)'
                          : 'Activar y copiar link del portal en vivo para este proveedor'
                      }
                    >
                      {portalBusyId === s.id ? <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" /> : s.portalEnabled ? <Copy className="w-3.5 h-3.5 shrink-0" /> : <Link2 className="w-3.5 h-3.5 shrink-0" />}
                      {s.portalEnabled ? 'Copiar Portal' : 'Portal Link'}
                    </button>
                  )}
                  {isAdmin && s.portalEnabled && (
                    <button
                      type="button"
                      disabled={portalBusyId === s.id}
                      onClick={() => void handleRegeneratePortalLink(s)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-white/5 hover:bg-amber-500/15 border border-ivory/15 hover:border-amber-500/35 text-ivory/75 hover:text-amber-400 transition-colors disabled:opacity-50"
                      title="Invalidar el enlace anterior y generar un nuevo link del portal"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${portalBusyId === s.id ? 'animate-spin' : ''}`} />
                      Regenerar link
                    </button>
                  )}
                  <button onClick={() => setAccountModalId(s.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-ivory/75 hover:text-gold bg-white/5 hover:bg-gold/10 border border-ivory/15 rounded-lg transition-colors"
                    title="Cuenta corriente y pagos">
                    <Wallet className="w-3.5 h-3.5 shrink-0" /> Cta. Cte.
                  </button>
                  <button onClick={() => openHistory(s.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-ivory/70 hover:text-gold bg-white/5 hover:bg-gold/10 border border-ivory/15 rounded-lg transition-colors"
                    title="Historial de compras">
                    <History className="w-3.5 h-3.5 shrink-0" />
                    <span className="md:hidden">Historial</span>
                  </button>
                  {isAdmin && (
                    <>
                      <button onClick={() => openEdit(s)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-ivory/75 hover:text-gold bg-white/5 hover:bg-gold/10 border border-ivory/15 rounded-lg transition-colors"
                        title="Editar proveedor">
                        <Pencil className="w-3.5 h-3.5 shrink-0" /> Editar
                      </button>
                      <button onClick={() => setDeleteTarget(s)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-400 hover:text-red-300 bg-red-500/10 hover:bg-red-500/15 border border-red-500/25 rounded-lg transition-colors"
                        title="Eliminar proveedor">
                        <Trash2 className="w-3.5 h-3.5 shrink-0" /> Eliminar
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

      {/* ── Modal unificado de Proveedor (idéntico en Proveedores, Compras e Inventario) ── */}
      {modal !== null && (
        <QuickSupplierModal
          editing={modal === 'create' ? null : (suppliers.find((s) => s.id === modal.id) ?? null)}
          onClose={() => setModal(null)}
          onSaved={() => {
            setModal(null);
            load();
          }}
          onRequestDelete={
            modal !== 'create'
              ? () => {
                  const target = suppliers.find((s) => s.id === modal.id);
                  setModal(null);
                  if (target) setDeleteTarget(target);
                }
              : undefined
          }
        />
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
