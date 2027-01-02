'use client';

import { useState, useEffect, useCallback } from 'react';
import { X, MapPin, Plus, Pencil, Trash2, Check, Loader2, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { CustomSelect } from '@/components/ui/CustomSelect';

interface Props {
  currentValue?: string;
  onClose: () => void;
  onLocationsChanged: (locations: string[], nextSelected?: string) => void;
}

export default function StorageLocationsModal({ currentValue, onClose, onLocationsChanged }: Props) {
  const { refreshSession } = useAuth();
  const [locations, setLocations] = useState<string[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [newName, setNewName] = useState('');
  const [editingLoc, setEditingLoc] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');

  // Confirmación de eliminación con reemplazo masivo
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [replacementLoc, setReplacementLoc] = useState<string>('');

  const loadUsage = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get<{ locations: string[]; counts: Record<string, number> }>(
        '/products/storage-locations/usage',
        { headers: { 'x-no-cache': '1' } },
      );
      setLocations(Array.isArray(data.locations) ? data.locations : []);
      setCounts(data.counts ?? {});
    } catch {
      toast.error('No se pudieron cargar las ubicaciones');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadUsage();
  }, [loadUsage]);

  const handleAdd = async () => {
    const clean = newName.trim();
    if (!clean) return;
    setBusy(true);
    try {
      const { data } = await api.post<{ locations: string[] }>('/products/storage-locations/add', { name: clean });
      setNewName('');
      setLocations(data.locations);
      onLocationsChanged(data.locations, clean);
      await refreshSession();
      toast.success(`Ubicación "${clean}" agregada`);
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo agregar la ubicación');
    } finally {
      setBusy(false);
    }
  };

  const handleRename = async (from: string) => {
    const to = editingName.trim();
    if (!to || to === from) {
      setEditingLoc(null);
      return;
    }
    setBusy(true);
    try {
      const { data } = await api.post<{ locations: string[] }>('/products/storage-locations/rename', { from, to });
      setEditingLoc(null);
      setEditingName('');
      setLocations(data.locations);
      setCounts((prev) => {
        const next = { ...prev };
        const moved = next[from] ?? 0;
        delete next[from];
        next[to] = (next[to] ?? 0) + moved;
        return next;
      });
      onLocationsChanged(data.locations, currentValue === from ? to : undefined);
      await refreshSession();
      toast.success(`Ubicación renombrada a "${to}"`);
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo renombrar la ubicación');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      const rep = replacementLoc.trim() || null;
      const { data } = await api.post<{ locations: string[]; updatedProducts: number }>(
        '/products/storage-locations/delete',
        { location: deleteTarget, replacement: rep },
      );
      const removed = deleteTarget;
      setDeleteTarget(null);
      setReplacementLoc('');
      setLocations(data.locations);
      await loadUsage();
      onLocationsChanged(data.locations, currentValue === removed ? (rep ?? '') : undefined);
      await refreshSession();
      toast.success(
        rep
          ? `"${removed}" eliminada · ${data.updatedProducts} producto(s) reasignado(s) a "${rep}"`
          : `"${removed}" eliminada · ${data.updatedProducts} producto(s) quedado(s) sin ubicación`,
      );
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo eliminar la ubicación');
    } finally {
      setBusy(false);
    }
  };

  const affectedCount = deleteTarget ? (counts[deleteTarget] ?? 0) : 0;
  const replacementOptions = locations.filter((l) => l !== deleteTarget);

  return (
    <div
      className="fixed inset-0 z-[130] bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md bg-navy-light border border-gold/30 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[85dvh]">
        <div className="px-4 py-3 border-b border-gold/15 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <MapPin className="w-4 h-4 text-gold shrink-0" />
            <h3 className="text-sm sm:text-base font-bold text-ivory truncate">
              Ubicaciones en local / depósito
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-ivory/50 hover:text-ivory hover:bg-white/10 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {/* Agregar nueva ubicación */}
          <div className="flex items-center gap-2">
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && newName.trim()) {
                  e.preventDefault();
                  void handleAdd();
                }
              }}
              placeholder="Nueva ubicación (ej: Cámara, Secos...)"
              maxLength={40}
              className="flex-1 bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-2 text-xs text-ivory placeholder-ivory/35 outline-none"
            />
            <button
              type="button"
              disabled={busy || !newName.trim()}
              onClick={() => void handleAdd()}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold disabled:opacity-50 shrink-0"
            >
              <Plus className="w-3.5 h-3.5" /> Agregar
            </button>
          </div>

          {/* Confirmación de eliminación con reemplazo masivo */}
          {deleteTarget && (
            <div className="rounded-xl border border-red-500/35 bg-red-500/10 p-3.5 space-y-2.5">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <div className="min-w-0 text-xs">
                  <p className="font-bold text-red-400">
                    Eliminar &ldquo;{deleteTarget}&rdquo;
                  </p>
                  <p className="text-ivory/80 mt-0.5">
                    {affectedCount > 0 ? (
                      <>
                        Hay <strong>{affectedCount} {affectedCount === 1 ? 'producto' : 'productos'}</strong> con esta ubicación que se quedarían sin asignar.
                      </>
                    ) : (
                      'Ningún producto tiene asignada esta ubicación actualmente.'
                    )}
                  </p>
                </div>
              </div>

              {affectedCount > 0 && replacementOptions.length > 0 && (
                <div>
                  <label className="block text-[11px] font-semibold text-ivory/75 mb-1">
                    Reemplazar en esos {affectedCount} producto(s) por:
                  </label>
                  <CustomSelect
                    value={replacementLoc}
                    onChange={setReplacementLoc}
                    options={[
                      { value: '', label: 'Dejar sin ubicación asignada' },
                      ...replacementOptions.map((loc) => ({ value: loc, label: loc })),
                    ]}
                    buttonClassName="!py-1.5 !px-2.5 !text-xs !rounded-lg !border-ivory/20 !bg-navy"
                  />
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setDeleteTarget(null);
                    setReplacementLoc('');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/80"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleConfirmDelete()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-500 hover:bg-red-600 text-white text-xs font-bold disabled:opacity-50"
                >
                  {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                  {replacementLoc ? `Eliminar y mover a "${replacementLoc}"` : 'Confirmar eliminación'}
                </button>
              </div>
            </div>
          )}

          {/* Lista de ubicaciones existentes */}
          {loading ? (
            <div className="py-8 flex items-center justify-center gap-2 text-xs text-ivory/50">
              <Loader2 className="w-4 h-4 animate-spin text-gold" /> Cargando ubicaciones...
            </div>
          ) : locations.length === 0 ? (
            <div className="py-6 text-center space-y-2">
              <p className="text-xs text-ivory/50">Todavía no tenés ubicaciones creadas.</p>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    for (const p of ['Productos secos', 'Cámara', 'Camión']) {
                      await api.post('/products/storage-locations/add', { name: p });
                    }
                    await loadUsage();
                    onLocationsChanged(['Productos secos', 'Cámara', 'Camión']);
                    await refreshSession();
                    toast.success('Ubicaciones iniciales creadas');
                  } finally {
                    setBusy(false);
                  }
                }}
                className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/80"
              >
                Usar preset: Productos secos · Cámara · Camión
              </button>
            </div>
          ) : (
            <div className="divide-y divide-ivory/10 rounded-xl border border-ivory/15 bg-navy/40 overflow-hidden">
              {locations.map((loc) => {
                const count = counts[loc] ?? 0;
                const isEditing = editingLoc === loc;
                return (
                  <div key={loc} className="px-3 py-2 flex items-center justify-between gap-2">
                    {isEditing ? (
                      <div className="flex items-center gap-1.5 flex-1 min-w-0">
                        <input
                          autoFocus
                          value={editingName}
                          onChange={(e) => setEditingName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleRename(loc);
                            }
                            if (e.key === 'Escape') setEditingLoc(null);
                          }}
                          maxLength={40}
                          className="flex-1 min-w-0 bg-navy border border-gold rounded-lg px-2 py-1 text-xs text-ivory outline-none"
                        />
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleRename(loc)}
                          className="p-1.5 rounded-lg bg-gold text-navy"
                          title="Guardar nombre"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingLoc(null)}
                          className="p-1.5 rounded-lg bg-white/5 border border-ivory/15 text-ivory/70"
                          title="Cancelar"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="min-w-0 flex items-center gap-2">
                          <span className="text-xs font-bold text-ivory truncate">{loc}</span>
                          <span className="px-1.5 py-0.5 rounded bg-white/5 border border-ivory/15 text-[10px] font-semibold text-ivory/60 tabular-nums shrink-0">
                            {count} {count === 1 ? 'prod.' : 'prods.'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setEditingLoc(loc);
                              setEditingName(loc);
                              setDeleteTarget(null);
                            }}
                            title="Renombrar ubicación"
                            className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory/70 hover:text-ivory"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setDeleteTarget(loc);
                              setReplacementLoc('');
                              setEditingLoc(null);
                            }}
                            title="Eliminar ubicación"
                            className="p-1.5 rounded-lg bg-white/5 hover:bg-red-500/15 border border-ivory/15 text-ivory/70 hover:text-red-400"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="px-4 py-2.5 border-t border-ivory/10 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/80"
          >
            Listo
          </button>
        </div>
      </div>
    </div>
  );
}
