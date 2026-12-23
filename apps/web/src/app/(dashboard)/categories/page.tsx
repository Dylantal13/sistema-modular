'use client';

import { useState, useEffect, useCallback } from 'react';
import { Tag, Plus, Pencil, Trash2, X, Check, Package } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { useAuth } from '@/context/AuthContext';
import { getEntityColor } from '@/lib/color-system';

interface Category {
  id: string;
  name: string;
  createdAt: string;
  _count: { products: number };
}

export default function CategoriesPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';

  const [categories, setCategories]   = useState<Category[]>([]);
  const [isLoading, setIsLoading]     = useState(true);
  const [error, setError]             = useState<string | null>(null);

  // ── Inline edit state ─────────────────────────────────────────────────────
  const [editingId, setEditingId]     = useState<string | null>(null);
  const [editName, setEditName]       = useState('');

  // ── New category form ─────────────────────────────────────────────────────
  const [showNew, setShowNew]         = useState(false);
  const [newName, setNewName]         = useState('');
  const [saving, setSaving]           = useState(false);
  const [formError, setFormError]     = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await api.get<Category[]>('/categories');
      setCategories(res.data);
    } catch {
      setError('No se pudieron cargar las categorías.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // ── Create ─────────────────────────────────────────────────────────────────
  const handleCreate = async () => {
    if (!newName.trim()) return;
    setSaving(true);
    setFormError(null);
    try {
      await api.post('/categories', { name: newName.trim() });
      setNewName('');
      setShowNew(false);
      load();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      setFormError(msg ?? 'Error al crear la categoría.');
    } finally {
      setSaving(false);
    }
  };

  // ── Inline edit save ───────────────────────────────────────────────────────
  const handleSaveEdit = async (id: string) => {
    if (!editName.trim()) return;
    setSaving(true);
    try {
      await api.patch(`/categories/${id}`, { name: editName.trim() });
      setEditingId(null);
      load();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg ?? 'Error al guardar.');
    } finally {
      setSaving(false);
    }
  };

  // ── Delete ─────────────────────────────────────────────────────────────────
  const handleDelete = async (cat: Category) => {
    if (!(await confirmDialog({ title: 'Eliminar categoría', message: `¿Eliminar la categoría "${cat.name}"?`, confirmLabel: 'Eliminar' }))) return;
    try {
      await api.delete(`/categories/${cat.id}`);
      load();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg ?? 'Error al eliminar.');
    }
  };

  return (
    <div className="h-full flex flex-col p-6 gap-6">

      {/* ── Header ── */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-gold/10 border border-gold/20 rounded-2xl flex items-center justify-center">
            <Tag className="w-5 h-5 text-gold" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-ivory">Categorías</h2>
            <p className="text-xs text-ivory/40">{categories.length} categorías registradas</p>
          </div>
        </div>
        {isAdmin && (
          <button
            onClick={() => { setShowNew(true); setFormError(null); }}
            className="flex items-center gap-2 bg-gold hover:bg-gold-light active:bg-gold-dark text-navy text-sm font-bold px-4 py-2 rounded-xl transition-colors shadow-lg shadow-gold/20"
          >
            <Plus className="w-4 h-4" />
            Nueva Categoría
          </button>
        )}
      </div>

      {/* ── New category inline form ── */}
      {showNew && (
        <div className="bg-navy-light border border-gold/20 rounded-2xl p-4 flex flex-col gap-3">
          <p className="text-sm font-semibold text-ivory">Nueva categoría</p>
          <div className="flex gap-2">
            <input
              autoFocus
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') handleCreate(); if (e.key === 'Escape') setShowNew(false); }}
              placeholder="Nombre de la categoría..."
              className="flex-1 bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/30 text-sm rounded-xl px-4 py-2 outline-none transition-colors"
            />
            <button
              onClick={handleCreate}
              disabled={saving || !newName.trim()}
              className="flex items-center gap-1.5 bg-gold hover:bg-gold-light disabled:opacity-50 text-navy text-sm font-bold px-4 py-2 rounded-xl transition-colors"
            >
              <Check className="w-4 h-4" />
              Guardar
            </button>
            <button
              onClick={() => { setShowNew(false); setNewName(''); setFormError(null); }}
              className="p-2 text-ivory/40 hover:text-ivory hover:bg-white/5 rounded-xl transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {formError && <p className="text-xs text-red-400">{formError}</p>}
        </div>
      )}

      {/* ── List ── */}
      <div className="flex-1 bg-navy-light border border-gold/10 rounded-2xl overflow-hidden">
        {isLoading ? (
          <div className="flex items-center justify-center h-48">
            <div className="w-6 h-6 border-2 border-gold/30 border-t-gold rounded-full animate-spin" />
          </div>
        ) : error ? (
          <div className="flex items-center justify-center h-48">
            <p className="text-sm text-red-400">{error}</p>
          </div>
        ) : categories.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-48 gap-3 text-ivory/25">
            <Tag className="w-10 h-10" />
            <p className="text-sm">No hay categorías creadas</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gold/10">
                <th className="text-left px-5 py-3 text-xs font-semibold text-ivory/40 uppercase tracking-wider">Nombre</th>
                <th className="text-center px-5 py-3 text-xs font-semibold text-ivory/40 uppercase tracking-wider">Productos</th>
                <th className="text-right px-5 py-3 text-xs font-semibold text-ivory/40 uppercase tracking-wider">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gold/5">
              {categories.map((cat) => (
                <tr key={cat.id} className="hover:bg-white/3 transition-colors group">
                  <td className="px-5 py-3.5">
                    {editingId === cat.id ? (
                      <input
                        autoFocus
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') handleSaveEdit(cat.id); if (e.key === 'Escape') setEditingId(null); }}
                        className="bg-white/5 border border-gold/30 focus:border-gold/60 text-ivory text-sm rounded-lg px-3 py-1 outline-none w-56"
                      />
                    ) : (
                      <div className="flex items-center gap-2">
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold border ${getEntityColor(cat.name).badge}`}>
                          <span className={`w-2 h-2 rounded-full flex-shrink-0 ${getEntityColor(cat.name).dot}`} />
                          {cat.name}
                        </span>
                      </div>
                    )}
                  </td>
                  <td className="px-5 py-3.5 text-center">
                    <span className="inline-flex items-center gap-1 text-ivory/50">
                      <Package className="w-3.5 h-3.5" />
                      {cat._count.products}
                    </span>
                  </td>
                  <td className="px-5 py-3.5">
                    <div className="flex items-center justify-end gap-1">
                      {isAdmin && editingId === cat.id ? (
                        <>
                          <button
                            onClick={() => handleSaveEdit(cat.id)}
                            disabled={saving}
                            className="flex items-center gap-1 text-xs bg-gold/15 hover:bg-gold/25 text-gold px-3 py-1.5 rounded-lg transition-colors disabled:opacity-50"
                          >
                            <Check className="w-3.5 h-3.5" /> Guardar
                          </button>
                          <button
                            onClick={() => setEditingId(null)}
                            className="p-1.5 text-ivory/30 hover:text-ivory hover:bg-white/5 rounded-lg transition-colors"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </>
                      ) : isAdmin ? (
                        <>
                          <button
                            onClick={() => { setEditingId(cat.id); setEditName(cat.name); }}
                            className="opacity-0 group-hover:opacity-100 p-1.5 text-ivory/40 hover:text-ivory hover:bg-white/5 rounded-lg transition-all"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleDelete(cat)}
                            className="opacity-0 group-hover:opacity-100 p-1.5 text-ivory/40 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-all"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </div>
    </div>
  );
}
