'use client';

import { useEffect, useState, useCallback } from 'react';
import { motion } from 'framer-motion';
import { UserRound, Search, Plus, X, Mail, Phone, FileText, CreditCard, ChevronLeft, ChevronRight, Pencil } from 'lucide-react';
import api from '@/lib/api';
import { toast } from 'sonner';

interface Client {
  id: string; name: string; email: string | null; phone: string | null;
  document: string | null; tags: string | null; isActive: boolean;
  creditAccount: { id: string; limit: number; balance: number; isActive: boolean } | null;
}

export default function ClientsPage() {
  const [clients, setClients] = useState<Client[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Client | null>(null);
  const [form, setForm] = useState({ name: '', email: '', phone: '', document: '', notes: '', tags: '' });

  const fetchClients = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: '20' });
      if (search) params.set('search', search);
      const { data } = await api.get(`/clients?${params}`);
      setClients(data.clients);
      setTotal(data.total);
    } catch { toast.error('Error al cargar clientes'); }
    finally { setLoading(false); }
  }, [page, search]);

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

  const totalPages = Math.ceil(total / 20);

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-ivory">Clientes</h1>
          <p className="text-sm text-ivory/40">{total} clientes registrados</p>
        </div>
        <button onClick={() => { setEditing(null); setShowForm(true); }}
          className="flex items-center gap-2 px-4 py-2 bg-gold/90 hover:bg-gold text-navy font-semibold text-sm rounded-xl transition-colors">
          <Plus className="w-4 h-4" /> Nuevo cliente
        </button>
      </div>

      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ivory/30" />
        <input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }}
          placeholder="Buscar por nombre, email o documento..."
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
            <button type="submit" className="px-4 py-2 bg-gold/90 hover:bg-gold text-navy font-semibold text-sm rounded-lg">
              {editing ? 'Actualizar' : 'Crear cliente'}
            </button>
          </form>
        </motion.div>
      )}

      <div className="bg-navy-light border border-gold/10 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-gold/5">
              <th className="text-left px-5 py-3 text-ivory/40 font-medium text-xs">Nombre</th>
              <th className="text-left px-5 py-3 text-ivory/40 font-medium text-xs">Contacto</th>
              <th className="text-left px-5 py-3 text-ivory/40 font-medium text-xs">Documento</th>
              <th className="text-left px-5 py-3 text-ivory/40 font-medium text-xs">Cta. Cte.</th>
              <th className="text-left px-5 py-3 text-ivory/40 font-medium text-xs">Estado</th>
              <th className="text-right px-5 py-3 text-ivory/40 font-medium text-xs">Acciones</th>
            </tr></thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={6} className="px-5 py-8 text-center">
                  <div className="w-6 h-6 border-2 border-gold border-t-transparent rounded-full animate-spin mx-auto" />
                </td></tr>
              ) : clients.length === 0 ? (
                <tr><td colSpan={6} className="px-5 py-8 text-center text-ivory/30 text-sm">No se encontraron clientes</td></tr>
              ) : clients.map((c) => (
                <tr key={c.id} className="group border-b border-gold/5 hover:bg-white/[4%] transition-colors cursor-pointer" onClick={() => openEdit(c)}>
                  <td className="px-5 py-3">
                    <div className="flex items-center gap-2.5">
                      <div className="w-7 h-7 bg-gold/10 border border-gold/15 rounded-lg flex items-center justify-center">
                        <UserRound className="w-3.5 h-3.5 text-gold/70" />
                      </div>
                      <p className="font-medium text-ivory/90 group-hover:text-gold transition-colors">{c.name}</p>
                    </div>
                  </td>
                  <td className="px-5 py-3"><p className="text-ivory/60 text-xs">{c.email || '—'}</p><p className="text-ivory/35 text-xs">{c.phone || '—'}</p></td>
                  <td className="px-5 py-3 text-ivory/45 text-xs">{c.document || '—'}</td>
                  <td className="px-5 py-3">
                    {c.creditAccount ? (
                      <span className={`px-2 py-0.5 text-xs rounded border ${Number(c.creditAccount.balance) > 0 ? 'bg-amber-500/20 text-amber-300 border-amber-500/30' : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'}`}>
                        ${Number(c.creditAccount.balance).toLocaleString('es-AR')}
                      </span>
                    ) : <span className="text-ivory/25 text-xs">—</span>}
                  </td>
                  <td className="px-5 py-3">
                    <span className={`text-xs font-medium ${c.isActive ? 'text-emerald-400' : 'text-red-400'}`}>{c.isActive ? 'Activo' : 'Inactivo'}</span>
                  </td>
                  <td className="px-5 py-3 text-right">
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); openEdit(c); }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gold/10 hover:bg-gold/20 border border-gold/25 text-gold text-xs font-semibold transition-colors"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      Editar
                    </button>
                  </td>
                </tr>
              ))}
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
    </motion.div>
  );
}
