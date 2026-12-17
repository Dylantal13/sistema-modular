'use client';

import { useState, useEffect, useRef } from 'react';
import { Bell, AlertTriangle, Package, X } from 'lucide-react';
import api from '@/lib/api';
import Link from 'next/link';

interface LowProduct {
  id: string; name: string; stock: number; minStock: number;
  category: { name: string };
}

export default function NotificationsDropdown() {
  const [open,       setOpen]       = useState(false);
  const [lowStock,   setLowStock]   = useState<LowProduct[]>([]);
  const [isLoading,  setIsLoading]  = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  useEffect(() => {
    if (!open || lowStock.length > 0) return;
    setIsLoading(true);
    api.get<LowProduct[]>('/stats/low-stock')
      .then((r) => setLowStock(r.data))
      .catch(() => {})
      .finally(() => setIsLoading(false));
  }, [open, lowStock.length]);

  const count = lowStock.length;

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        title="Notificaciones"
        className="relative p-2 text-ivory/40 hover:text-ivory hover:bg-white/5 rounded-lg transition-colors"
      >
        <Bell className="w-4 h-4" />
        {count > 0 && (
          <span className="absolute top-1 right-1 min-w-[14px] h-3.5 px-0.5 bg-amber-500 text-navy text-[9px] font-bold rounded-full flex items-center justify-center tabular-nums">
            {count > 9 ? '9+' : count}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-2 w-80 bg-navy border border-gold/20 rounded-2xl shadow-2xl shadow-black/40 z-[200] overflow-hidden">
          {/* Header */}
          <div className="flex items-center justify-between px-4 py-3 border-b border-gold/10">
            <div className="flex items-center gap-2">
              <Bell className="w-3.5 h-3.5 text-gold" />
              <span className="text-sm font-semibold text-ivory">Notificaciones</span>
            </div>
            <button onClick={() => setOpen(false)} className="p-1 text-ivory/30 hover:text-ivory rounded-lg">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Body */}
          <div className="max-h-80 overflow-y-auto">
            {isLoading ? (
              <div className="flex items-center justify-center py-8">
                <div className="w-5 h-5 border-2 border-gold/20 border-t-gold rounded-full animate-spin" />
              </div>
            ) : lowStock.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-8 gap-2 text-ivory/25">
                <Package className="w-7 h-7" />
                <p className="text-xs">Todo el stock está en orden</p>
              </div>
            ) : (
              <>
                <div className="px-4 py-2 bg-amber-500/5 border-b border-amber-500/10">
                  <p className="text-xs text-amber-400 font-medium flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    {count} producto{count !== 1 ? 's' : ''} con stock bajo
                  </p>
                </div>
                {lowStock.map((p) => (
                  <div key={p.id} className="flex items-center gap-3 px-4 py-2.5 border-b border-gold/5 hover:bg-white/3 transition-colors">
                    <div className="w-7 h-7 bg-amber-500/10 rounded-lg flex items-center justify-center flex-shrink-0">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-medium text-ivory truncate">{p.name}</p>
                      <p className="text-[11px] text-ivory/40">{p.category?.name ?? 'Sin categoría'}</p>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <p className="text-xs font-bold text-red-400 tabular-nums">{p.stock}</p>
                      <p className="text-[10px] text-ivory/30">mín: {p.minStock}</p>
                    </div>
                  </div>
                ))}
              </>
            )}
          </div>

          {/* Footer */}
          {lowStock.length > 0 && (
            <div className="px-4 py-2.5 border-t border-gold/10">
              <Link
                href="/inventory"
                onClick={() => setOpen(false)}
                className="block text-center text-xs text-gold hover:text-gold-light transition-colors"
              >
                Ver inventario →
              </Link>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
