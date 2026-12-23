'use client';

import { useEffect, useState } from 'react';
import { Building2, Search, X, Loader2, Phone, Package } from 'lucide-react';
import api from '@/lib/api';

interface BranchStockRow {
  branchId: string;
  branchName: string;
  branchPhone: string | null;
  branchAddress: string | null;
  products: Array<{
    id: string;
    name: string;
    sku: string | null;
    stock: number;
    variants: Array<{ id: string; name: string; stock: number }>;
  }>;
}

interface Props {
  open: boolean;
  initialQuery?: string;
  onClose: () => void;
}

export default function BranchStockLookupModal({ open, initialQuery = '', onClose }: Props) {
  const [query, setQuery] = useState(initialQuery);
  const [loading, setLoading] = useState(false);
  const [branches, setBranches] = useState<BranchStockRow[]>([]);

  useEffect(() => {
    if (!open) return;
    setQuery(initialQuery);
  }, [open, initialQuery]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const q = query.trim();
    if (q.length < 2) {
      setBranches([]);
      return;
    }
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const { data } = await api.get<{ branches: BranchStockRow[] }>('/franchise/stock-lookup', {
          params: { q },
        });
        setBranches(data.branches ?? []);
      } catch {
        setBranches([]);
      } finally {
        setLoading(false);
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [open, query]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center p-3 sm:p-4">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="branch-stock-title"
        className="relative w-full max-w-2xl max-h-[85vh] flex flex-col rounded-2xl bg-navy-light border border-ivory/15 shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-ivory/10 flex items-center justify-between gap-2">
          <div>
            <h3 id="branch-stock-title" className="text-sm font-bold text-ivory flex items-center gap-2">
              <Building2 className="w-4 h-4 text-gold" />
              Stock en otras sucursales
            </h3>
            <p className="text-[11px] text-ivory/50">
              Consultá disponibilidad y talles en tiempo real en el resto de tu red.
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="p-1.5 rounded-lg text-ivory/40 hover:text-ivory hover:bg-white/5">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-3 border-b border-ivory/10">
          <div className="relative">
            <Search className="w-4 h-4 text-ivory/35 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscá por nombre, SKU o código de barras (mín. 2 letras)..."
              className="w-full bg-navy border border-ivory/15 rounded-xl pl-9 pr-3 py-2 text-xs text-ivory outline-none focus:border-gold/50"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {loading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-xs text-ivory/50">
              <Loader2 className="w-4 h-4 animate-spin" /> Consultando sucursales...
            </div>
          ) : query.trim().length < 2 ? (
            <p className="text-xs text-ivory/45 text-center py-8">
              Escribí el nombre o código de un producto para ver stock en las demás sucursales.
            </p>
          ) : branches.length === 0 ? (
            <div className="text-center py-8 space-y-1.5 text-ivory/45">
              <Package className="w-7 h-7 mx-auto opacity-50" />
              <p className="text-xs">Ninguna otra sucursal tiene stock disponible para "{query}".</p>
            </div>
          ) : (
            branches.map((b) => (
              <div key={b.branchId} className="rounded-xl bg-navy/60 border border-ivory/10 p-3.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ivory/10 pb-2">
                  <div>
                    <p className="text-xs font-bold text-ivory">{b.branchName}</p>
                    {b.branchAddress && <p className="text-[11px] text-ivory/45">{b.branchAddress}</p>}
                  </div>
                  {b.branchPhone && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-gold font-medium">
                      <Phone className="w-3 h-3" /> {b.branchPhone}
                    </span>
                  )}
                </div>
                <div className="space-y-1.5">
                  {b.products.map((p) => (
                    <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-ivory/85 font-medium">
                        {p.name} {p.sku ? <span className="font-mono text-[11px] text-ivory/40">({p.sku})</span> : null}
                      </span>
                      {p.variants.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {p.variants.map((v) => (
                            <span
                              key={v.id}
                              className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-[11px] font-semibold tabular-nums"
                            >
                              {v.name}: {v.stock}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-[11px] font-bold tabular-nums">
                          {p.stock} u.
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
