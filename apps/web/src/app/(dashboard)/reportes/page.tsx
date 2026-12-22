'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import {
  TrendingUp, Users, Package, AlertTriangle,
  Medal, RefreshCw,
} from 'lucide-react';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';

interface EmployeeRank { userId: string; name: string; count: number; total: number; }
interface ZeroProduct  { id: string; name: string; sku: string | null; stock: number; price: string; category: { name: string }; }
interface LowProduct   { id: string; name: string; sku: string | null; stock: number; minStock: number; price: string; category: { name: string }; }

const fmt = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);

const MEDAL_COLORS = ['text-yellow-400', 'text-ivory/60', 'text-amber-600'];

export default function ReportesPage() {
  const { subscription } = useAuth();

  const [ranking,   setRanking]   = useState<EmployeeRank[]>([]);
  const [zeroProd,  setZeroProd]  = useState<ZeroProduct[]>([]);
  const [lowStock,  setLowStock]  = useState<LowProduct[]>([]);
  const [days,      setDays]      = useState(30);
  const [isLoading, setIsLoading] = useState(true);

  const hasLoadedRef = useRef(false);
  const load = useCallback(async () => {
    if (!hasLoadedRef.current) setIsLoading(true);
    try {
      const [rRes, zRes, lRes] = await Promise.all([
        api.get<EmployeeRank[]>(`/stats/employee-ranking`).catch(() => ({ data: [] })),
        api.get<{ days: number; count: number; products: ZeroProduct[] }>(`/stats/zero-sales?days=${days}`).catch(() => ({ data: { products: [] } })),
        api.get<LowProduct[]>('/stats/low-stock').catch(() => ({ data: [] })),
      ]);
      setRanking(rRes.data);
      setZeroProd(zRes.data.products ?? []);
      setLowStock(lRes.data);
      hasLoadedRef.current = true;
    } finally {
      setIsLoading(false);
    }
  }, [days]);

  useEffect(() => { load(); }, [load]);

  if (!subscription?.hasStats) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center max-w-xs space-y-3">
          <TrendingUp className="w-12 h-12 text-ivory/20 mx-auto" />
          <p className="text-ivory/40 text-sm">El módulo de Estadísticas no está habilitado en tu plan.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6 max-w-6xl">

      {/* ── Header ── */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-gold/10 border border-gold/20 rounded-2xl flex items-center justify-center">
            <TrendingUp className="w-5 h-5 text-gold" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-ivory">Reportes Avanzados</h2>
            <p className="text-xs text-ivory/40">Análisis detallado de tu negocio</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex gap-1 bg-navy-light border border-gold/10 rounded-xl p-1">
            {[7, 30, 90].map((d) => (
              <button key={d} onClick={() => setDays(d)}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors ${days === d ? 'bg-indigo-600 text-white shadow-xs' : 'text-ivory/60 hover:text-ivory'}`}>
                {d}d
              </button>
            ))}
          </div>
          <button onClick={load} className="p-2 text-ivory/30 hover:text-ivory hover:bg-white/5 rounded-xl transition-colors">
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center h-48">
          <div className="w-6 h-6 border-2 border-gold/30 border-t-gold rounded-full animate-spin" />
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-5">

          {/* ── Employee Ranking ── */}
          <div className="bg-navy-light border border-gold/10 rounded-2xl overflow-hidden col-span-1">
            <div className="flex items-center gap-2 px-5 py-4 border-b border-gold/10">
              <Users className="w-4 h-4 text-gold" />
              <h3 className="text-sm font-semibold text-ivory">Ranking de Empleados</h3>
              <span className="ml-auto text-xs text-ivory/30">Últimos {days} días</span>
            </div>
            {ranking.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-40 gap-2 text-ivory/25">
                <Users className="w-8 h-8" />
                <p className="text-sm">Sin ventas en el período</p>
              </div>
            ) : (
              <div className="divide-y divide-gold/5">
                {ranking.map((emp, idx) => (
                  <div key={emp.userId} className="flex items-center gap-4 px-5 py-3.5">
                    <div className="w-7 flex items-center justify-center flex-shrink-0">
                      {idx < 3 ? (
                        <Medal className={`w-5 h-5 ${MEDAL_COLORS[idx]}`} />
                      ) : (
                        <span className="text-xs font-bold text-ivory/30">#{idx + 1}</span>
                      )}
                    </div>
                    <div className="w-8 h-8 bg-indigo-600 rounded-full flex items-center justify-center text-white text-xs font-extrabold flex-shrink-0">
                      {emp.name.charAt(0).toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-ivory truncate">{emp.name}</p>
                      <p className="text-xs text-ivory/40">{emp.count} venta{emp.count !== 1 ? 's' : ''}</p>
                    </div>
                    <span className="text-sm font-bold text-gold tabular-nums">{fmt(emp.total)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* ── Low Stock ── */}
          <div className="bg-navy-light border border-gold/10 rounded-2xl overflow-hidden col-span-1">
            <div className="flex items-center gap-2 px-5 py-4 border-b border-gold/10">
              <AlertTriangle className="w-4 h-4 text-amber-400" />
              <h3 className="text-sm font-semibold text-ivory">Stock Bajo</h3>
              <span className="ml-auto text-xs text-ivory/30">{lowStock.length} productos</span>
            </div>
            {lowStock.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-40 gap-2 text-ivory/25">
                <Package className="w-8 h-8" />
                <p className="text-sm">Todos los productos tienen stock suficiente</p>
              </div>
            ) : (
              <div className="divide-y divide-gold/5 max-h-64 overflow-y-auto">
                {lowStock.map((p) => (
                  <div key={p.id} className="flex items-center gap-3 px-5 py-3">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-ivory truncate">{p.name}</p>
                      <p className="text-xs text-ivory/40">{p.category?.name ?? 'Sin categoría'}{p.sku ? ` · ${p.sku}` : ''}</p>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <p className="text-sm font-bold text-red-400 tabular-nums">{p.stock}</p>
                      <p className="text-xs text-ivory/30">mín: {p.minStock}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* ── Zero-Sales Products ── */}
          <div className="bg-navy-light border border-gold/10 rounded-2xl overflow-hidden col-span-2">
            <div className="flex items-center gap-2 px-5 py-4 border-b border-gold/10">
              <Package className="w-4 h-4 text-ivory/40" />
              <h3 className="text-sm font-semibold text-ivory">Productos sin Ventas</h3>
              <span className="text-xs text-ivory/30">en los últimos {days} días</span>
              <span className="ml-auto px-2 py-0.5 bg-red-500/10 text-red-400 text-xs font-semibold rounded-lg border border-red-500/20">
                {zeroProd.length} productos
              </span>
            </div>
            {zeroProd.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-24 gap-2 text-ivory/25">
                <p className="text-sm">¡Todos los productos tuvieron ventas en el período!</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-gold/5">
                      <th className="text-left px-5 py-2.5 text-xs text-ivory/30 font-semibold uppercase tracking-wider">Producto</th>
                      <th className="text-left px-5 py-2.5 text-xs text-ivory/30 font-semibold uppercase tracking-wider">Categoría</th>
                      <th className="text-left px-5 py-2.5 text-xs text-ivory/30 font-semibold uppercase tracking-wider">SKU</th>
                      <th className="text-right px-5 py-2.5 text-xs text-ivory/30 font-semibold uppercase tracking-wider">Stock</th>
                      <th className="text-right px-5 py-2.5 text-xs text-ivory/30 font-semibold uppercase tracking-wider">Precio</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gold/5">
                    {zeroProd.map((p) => (
                      <tr key={p.id} className="hover:bg-white/3 transition-colors">
                        <td className="px-5 py-3 font-medium text-ivory">{p.name}</td>
                        <td className="px-5 py-3">
                          <span className="px-2 py-0.5 bg-white/5 text-ivory/50 text-xs rounded-lg">{p.category?.name ?? 'Sin categoría'}</span>
                        </td>
                        <td className="px-5 py-3 font-mono text-xs text-ivory/30">{p.sku ?? '—'}</td>
                        <td className="px-5 py-3 text-right tabular-nums text-ivory/60">{p.stock}</td>
                        <td className="px-5 py-3 text-right tabular-nums font-semibold text-gold">{fmt(parseFloat(p.price))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
