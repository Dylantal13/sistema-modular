'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import dynamic from 'next/dynamic';
import { motion } from 'framer-motion';
import { UserRound, Search, Plus, X, Mail, Phone, FileText, CreditCard, ChevronLeft, ChevronRight, Pencil, Trash2, Loader2, Award, Gift, History, Upload } from 'lucide-react';
import Link from 'next/link';
import api from '@/lib/api';
import { toast } from 'sonner';
import { useUndoRedo } from '@/context/UndoRedoContext';
import EntityExcelImportModal from '@/components/ui/EntityExcelImportModal';

const ClientHistoryDrawer = dynamic(() => import('@/components/clients/ClientHistoryDrawer'), { ssr: false });

interface Client {
  id: string;
  customerCode?: string | null;
  name: string;
  email: string | null;
  phone: string | null;
  document: string | null;
  tags: string | null;
  pointsBalance?: number;
  source?: string;
  isActive: boolean;
  creditAccount: { id: string; limit: number; balance: number; isActive: boolean } | null;
}

export default function ClientsPage() {
  const { pushAction } = useUndoRedo();
  const [clients, setClients] = useState<Client[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const hasLoadedRef = useRef(false);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Client | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Client | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [historyClientId, setHistoryClientId] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [loyaltyMeta, setLoyaltyMeta] = useState<{ isEnabled: boolean; pointsLabel: string; minRewardCost: number | null }>({
    isEnabled: false,
    pointsLabel: 'Puntos',
    minRewardCost: null,
  });
  const [form, setForm] = useState({ name: '', email: '', phone: '', document: '', notes: '', tags: '' });

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 150);
    return () => clearTimeout(t);
  }, [search]);

  const fetchClients = useCallback(async () => {
    if (!hasLoadedRef.current) setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: '20' });
      if (debouncedSearch) params.set('search', debouncedSearch);
      const { data } = await api.get(`/clients?${params}`);
      setClients(data.clients);
      setTotal(data.total);
      if (data.loyalty) setLoyaltyMeta(data.loyalty);
      hasLoadedRef.current = true;
    } catch { toast.error('Error al cargar clientes'); }
    finally { setLoading(false); }
  }, [page, debouncedSearch]);

  useEffect(() => { fetchClients(); }, [fetchClients]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editing) {
        await api.put(`/clients/${editing.id}`, form);
        toast.success('Cliente actualizado');
      } else {
        await api.post('/clients', form);
        toast.success('Cliente creado');
      }
      setShowForm(false); setEditing(null);
      setForm({ name: '', email: '', phone: '', document: '', notes: '', tags: '' });
      fetchClients();
    } catch (err: any) { toast.error(err?.response?.data?.error || 'Error al guardar'); }
  };

  const openEdit = (c: Client) => {
    setEditing(c);
    setForm({ name: c.name, email: c.email || '', phone: c.phone || '', document: c.document || '', notes: '', tags: c.tags || '' });
    setShowForm(true);
  };

  const handleDeleteClient = async (client: Client) => {
    setDeleting(true);
    try {
      const { data } = await api.delete<{ message?: string }>(`/clients/${client.id}`);
      toast.success(data?.message ?? `Cliente "${client.name}" eliminado`);
      setDeleteTarget(null);
      if (editing?.id === client.id) { setShowForm(false); setEditing(null); }
      await fetchClients();
      pushAction({
        label: `Eliminar cliente "${client.name}"`,
        undo: async () => {
          await api.post(`/clients/${client.id}/restore`);
          await fetchClients();
        },
        redo: async () => {
          await api.delete(`/clients/${client.id}`);
          await fetchClients();
        },
      });
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Error al eliminar el cliente');
    } finally {
      setDeleting(false);
    }
  };

  const totalPages = Math.ceil(total / 20);

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-xl font-bold text-ivory">Clientes</h1>
          <p className="text-sm text-ivory/40">{total} clientes registrados</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Link
            href="/settings#puntos"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/5 hover:bg-gold/15 border border-ivory/15 hover:border-gold/35 text-xs font-semibold text-ivory/75 hover:text-gold transition-colors"
          >
            <Award className="w-3.5 h-3.5 text-gold" />
            Configurar {loyaltyMeta.pointsLabel}
          </Link>
          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/75 hover:text-ivory transition-colors"
          >
            <Upload className="w-3.5 h-3.5 text-gold" /> Importar Excel
          </button>
          <button onClick={() => { setEditing(null); setShowForm(true); }}
            className="flex items-center gap-2 px-4 py-2 bg-gold/90 hover:bg-gold text-navy font-semibold text-sm rounded-xl transition-colors">
            <Plus className="w-4 h-4" /> Nuevo cliente
          </button>
        </div>
      </div>

      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ivory/30" />
        <input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }}
          placeholder="Buscar por nombre, código, teléfono, email o documento..."
          className="w-full pl-10 pr-4 py-2.5 bg-navy-light border border-gold/15 rounded-xl text-sm text-ivory placeholder:text-ivory/25 focus:outline-none focus:border-gold/50" />
      </div>

      {showForm && (
        <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }}
          className="bg-navy-light border border-gold/10 rounded-xl p-5">
          <form onSubmit={handleSave} className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-ivory/80">{editing ? 'Editar cliente' : 'Nuevo cliente'}</h2>
              <button type="button" onClick={() => setShowForm(false)} className="text-ivory/30 hover:text-ivory/60"><X className="w-4 h-4" /></button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Nombre *" required
                className="px-3 py-2 bg-navy border border-gold/15 rounded-lg text-sm text-ivory focus:outline-none focus:border-gold/50" />
              <input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="Email"
                className="px-3 py-2 bg-navy border border-gold/15 rounded-lg text-sm text-ivory focus:outline-none focus:border-gold/50" />
              <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="Teléfono"
                className="px-3 py-2 bg-navy border border-gold/15 rounded-lg text-sm text-ivory focus:outline-none focus:border-gold/50" />
              <input value={form.document} onChange={(e) => setForm({ ...form, document: e.target.value })} placeholder="Documento"
                className="px-3 py-2 bg-navy border border-gold/15 rounded-lg text-sm text-ivory focus:outline-none focus:border-gold/50" />
            </div>
            <div className="flex items-center justify-between gap-2 pt-1">
              <button type="submit" className="px-4 py-2 bg-gold/90 hover:bg-gold text-navy font-semibold text-sm rounded-lg">
                {editing ? 'Actualizar' : 'Crear cliente'}
              </button>
              {editing && (
                <button
                  type="button"
                  onClick={() => setDeleteTarget(editing)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-500/10 hover:bg-red-500/20 border border-red-500/25 text-red-400 text-xs font-semibold transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Eliminar cliente
                </button>
              )}
            </div>
          </form>
        </motion.div>
      )}

      <div className="bg-navy-light border border-gold/10 rounded-xl overflow-hidden">
        {/* Vista tarjetas para mobile y tablet (< lg) — sin scroll horizontal ni columnas cortadas */}
        <div className="lg:hidden divide-y divide-gold/10">
          {loading ? (
            <div className="px-5 py-10 flex justify-center">
              <div className="w-6 h-6 border-2 border-gold border-t-transparent rounded-full animate-spin" />
            </div>
          ) : clients.length === 0 ? (
            <div className="px-5 py-8 text-center text-ivory/35 text-sm">No se encontraron clientes</div>
          ) : clients.map((c) => {
            const pts = c.pointsBalance ?? 0;
            const canRedeem = loyaltyMeta.isEnabled && loyaltyMeta.minRewardCost !== null && pts >= loyaltyMeta.minRewardCost;
            return (
              <div
                key={c.id}
                onClick={() => setHistoryClientId(c.id)}
                className="p-4 space-y-3 hover:bg-white/[4%] transition-colors cursor-pointer"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 bg-gold/10 border border-gold/15 rounded-lg flex items-center justify-center shrink-0">
                      <UserRound className="w-4 h-4 text-gold/70" />
                    </div>
                    <div className="min-w-0">
                      <p className="font-semibold text-ivory text-sm truncate">{c.name}</p>
                      <p className="text-[11px] font-mono text-ivory/40 truncate">
                        {[c.customerCode, c.document].filter(Boolean).join(' · ') || 'Sin documento'}
                      </p>
                    </div>
                  </div>
                  <span className={`shrink-0 inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                    c.isActive
                      ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40'
                      : 'bg-rose-500/15 text-rose-400 border-rose-500/40'
                  }`}>
                    {c.isActive ? 'Activo' : 'Inactivo'}
                  </span>
                </div>

                {(c.email || c.phone) && (
                  <div className="text-xs text-ivory/60 space-y-0.5 break-all">
                    {c.email && <p>{c.email}</p>}
                    {c.phone && <p className="text-ivory/45">{c.phone}</p>}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-ivory/10">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`px-2 py-0.5 text-[11px] font-bold rounded-lg border tabular-nums ${
                      pts > 0 ? 'bg-gold/12 text-gold border-gold/30' : 'bg-white/5 text-ivory/45 border-ivory/10'
                    }`}>
                      {loyaltyMeta.pointsLabel}: {pts}
                    </span>
                    {canRedeem && (
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-bold text-emerald-300">
                        <Gift className="w-3 h-3" /> Canje
                      </span>
                    )}
                    {c.creditAccount && (
                      <span className={`px-2 py-0.5 text-[11px] font-semibold rounded-lg border tabular-nums ${
                        Number(c.creditAccount.balance) > 0
                          ? 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                          : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                      }`}>
                        Cta. Cte.: ${Number(c.creditAccount.balance).toLocaleString('es-AR')}
                      </span>
                    )}
                  </div>

                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); setHistoryClientId(c.id); }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-500/15 hover:bg-indigo-600 border border-indigo-500/35 text-indigo-300 hover:text-white text-xs font-bold transition-colors"
                    >
                      <History className="w-3.5 h-3.5" /> Historial
                    </button>
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); openEdit(c); }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500 border border-amber-500/35 text-amber-300 hover:text-white text-xs font-bold transition-colors"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); setDeleteTarget(c); }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-600 border border-rose-500/35 text-rose-300 hover:text-white text-xs font-bold transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Vista tabla completa para desktop (lg+) */}
        <div className="hidden lg:block overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-gold/5">
              <th className="text-left px-5 py-3 text-ivory/40 font-medium text-xs">Nombre</th>
              <th className="text-left px-5 py-3 text-ivory/40 font-medium text-xs">Contacto</th>
              <th className="text-left px-5 py-3 text-ivory/40 font-medium text-xs">Documento</th>
              <th className="text-left px-5 py-3 text-ivory/40 font-medium text-xs">{loyaltyMeta.pointsLabel}</th>
              <th className="text-left px-5 py-3 text-ivory/40 font-medium text-xs">Cta. Cte.</th>
              <th className="text-left px-5 py-3 text-ivory/40 font-medium text-xs">Estado</th>
              <th className="text-right px-5 py-3 text-ivory/40 font-medium text-xs">Acciones</th>
            </tr></thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={7} className="px-5 py-8 text-center">
                  <div className="w-6 h-6 border-2 border-gold border-t-transparent rounded-full animate-spin mx-auto" />
                </td></tr>
              ) : clients.length === 0 ? (
                <tr><td colSpan={7} className="px-5 py-8 text-center text-ivory/30 text-sm">No se encontraron clientes</td></tr>
              ) : clients.map((c) => {
                const pts = c.pointsBalance ?? 0;
                const canRedeem = loyaltyMeta.isEnabled && loyaltyMeta.minRewardCost !== null && pts >= loyaltyMeta.minRewardCost;
                return (
                <tr key={c.id} className="group border-b border-gold/5 hover:bg-white/[4%] transition-colors cursor-pointer" onClick={() => setHistoryClientId(c.id)}>
                  <td className="px-5 py-3">
                    <div className="flex items-center gap-2.5">
                      <div className="w-7 h-7 bg-gold/10 border border-gold/15 rounded-lg flex items-center justify-center shrink-0">
                        <UserRound className="w-3.5 h-3.5 text-gold/70" />
                      </div>
                      <div className="min-w-0">
                        <p className="font-medium text-ivory/90 group-hover:text-gold transition-colors truncate">{c.name}</p>
                        {c.customerCode && (
                          <p className="text-[10px] font-mono text-ivory/35">{c.customerCode}</p>
                        )}
                      </div>
                    </div>
                  </td>
                  <td className="px-5 py-3"><p className="text-ivory/60 text-xs">{c.email || '—'}</p><p className="text-ivory/35 text-xs">{c.phone || '—'}</p></td>
                  <td className="px-5 py-3 text-ivory/45 text-xs">{c.document || '—'}</td>
                  <td className="px-5 py-3">
                    <div className="inline-flex items-center gap-1.5">
                      <span className={`px-2 py-0.5 text-xs font-bold rounded-lg border tabular-nums ${
                        pts > 0
                          ? 'bg-gold/12 text-gold border-gold/30'
                          : 'bg-white/5 text-ivory/40 border-ivory/10'
                      }`}>
                        {pts}
                      </span>
                      {canRedeem && (
                        <span
                          title="Tiene recompensa disponible para canjear"
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-bold text-emerald-300"
                        >
                          <Gift className="w-3 h-3" />
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-5 py-3">
                    {c.creditAccount ? (
                      <span className={`px-2 py-0.5 text-xs rounded border ${Number(c.creditAccount.balance) > 0 ? 'bg-amber-500/20 text-amber-300 border-amber-500/30' : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'}`}>
                        ${Number(c.creditAccount.balance).toLocaleString('es-AR')}
                      </span>
                    ) : <span className="text-ivory/25 text-xs">—</span>}
                  </td>
                  <td className="px-5 py-3">
                    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                      c.isActive
                        ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40'
                        : 'bg-rose-500/15 text-rose-400 border-rose-500/40'
                    }`}>
                      {c.isActive ? 'Activo' : 'Inactivo'}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-right">
                    <div className="inline-flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); setHistoryClientId(c.id); }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-500/15 hover:bg-indigo-600 border border-indigo-500/35 text-indigo-300 hover:text-white text-xs font-bold transition-colors"
                        title="Ver historial de compras y puntos"
                      >
                        <History className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Historial</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); openEdit(c); }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500 border border-amber-500/35 text-amber-300 hover:text-white text-xs font-bold transition-colors"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Editar</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); setDeleteTarget(c); }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-600 border border-rose-500/35 text-rose-300 hover:text-white text-xs font-bold transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Eliminar</span>
                      </button>
                    </div>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {totalPages > 1 && (
          <div className="px-5 py-3 border-t border-gold/5 flex items-center justify-between">
            <span className="text-xs text-ivory/30">Página {page} de {totalPages}</span>
            <div className="flex gap-1">
              <button onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page <= 1}
                className="p-2 rounded-lg border border-gold/15 text-ivory/50 hover:text-ivory disabled:opacity-30">
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={page >= totalPages}
                className="p-2 rounded-lg border border-gold/15 text-ivory/50 hover:text-ivory disabled:opacity-30">
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Confirmación de eliminación con resguardo de historial (#14) */}
      {deleteTarget && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="bg-navy-light border border-red-500/30 rounded-2xl shadow-2xl w-full max-w-md p-6 space-y-4 animate-scale-in">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-500/15 border border-red-500/30 flex items-center justify-center text-red-400">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-ivory">Eliminar cliente</h3>
                <p className="text-xs text-ivory/50">Baja lógica con resguardo de historial</p>
              </div>
            </div>
            <p className="text-sm text-ivory/75 leading-relaxed">
              ¿Seguro que querés eliminar a <strong className="text-ivory">{deleteTarget.name}</strong>?
              <span className="block mt-2 text-xs text-ivory/55 bg-white/5 border border-ivory/10 rounded-xl px-3 py-2">
                Si este cliente posee ventas, turnos, cuenta corriente o abonos asociados, su historial permanecerá resguardado intacto. Podés deshacer con Ctrl+Z.
              </span>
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
                onClick={() => handleDeleteClient(deleteTarget)}
                className="flex-1 py-2.5 text-sm font-bold text-white bg-red-600 hover:bg-red-500 disabled:opacity-50 rounded-xl inline-flex items-center justify-center gap-1.5"
              >
                {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                Confirmar eliminación
              </button>
            </div>
          </div>
        </div>
      )}
      {historyClientId && (
        <ClientHistoryDrawer
          clientId={historyClientId}
          onClose={() => setHistoryClientId(null)}
          onPointsChanged={fetchClients}
        />
      )}
      {importOpen && (
        <EntityExcelImportModal
          kind="clients"
          onClose={() => setImportOpen(false)}
          onImported={() => fetchClients()}
        />
      )}
    </motion.div>
  );
}
