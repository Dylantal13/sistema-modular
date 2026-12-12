'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  Building2, Plus, RefreshCw, Percent, Lock, Unlock, Store,
  DollarSign, TrendingUp, Users, Layers, CheckCircle2, X, Loader2,
} from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { CustomSelect } from '@/components/ui/CustomSelect';

interface FranchiseDTO {
  id: string;
  name: string;
  slug: string;
  royaltyPercent: string;
  allowBranchPriceOverride: boolean;
  allowBranchStockOverride: boolean;
}

interface BranchMetricDTO {
  id: string;
  name: string;
  slug: string;
  branchCode: string | null;
  isHeadquarters: boolean;
  address: string | null;
  isActive: boolean;
  revenue: number;
  salesCount: number;
  expenses: number;
  netResult: number;
  royaltyDue: number;
  openRegisters: number;
  activeUsers: number;
  productsCount: number;
}

interface FranchiseTotalsDTO {
  branchCount: number;
  revenue: number;
  salesCount: number;
  expenses: number;
  netResult: number;
  totalRoyalties: number;
  openRegisters: number;
}

const fmtARS = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);

export default function FranquiciasPage() {
  const { subscription } = useAuth();
  const [franchise, setFranchise] = useState<FranchiseDTO | null>(null);
  const [branches, setBranches] = useState<BranchMetricDTO[]>([]);
  const [totals, setTotals] = useState<FranchiseTotalsDTO | null>(null);
  const [days, setDays] = useState(30);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);

  // Setup HQ form
  const [hqForm, setHqForm] = useState({
    name: '',
    slug: '',
    royaltyPercent: '5',
    allowBranchPriceOverride: false,
    allowBranchStockOverride: true,
  });

  // New branch modal
  const [branchModal, setBranchModal] = useState(false);
  const [savingBranch, setSavingBranch] = useState(false);
  const [branchForm, setBranchForm] = useState({
    name: '',
    slug: '',
    branchCode: 'SUC-02',
    address: '',
    phone: '',
    adminName: '',
    adminEmail: '',
    adminPassword: '',
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get<{
        franchise: FranchiseDTO | null;
        branches: BranchMetricDTO[];
        totals: FranchiseTotalsDTO | null;
      }>('/franchise/overview', { params: { days } });
      setFranchise(data.franchise);
      setBranches(data.branches ?? []);
      setTotals(data.totals ?? null);
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al cargar panel de franquicias');
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreateHQ = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/franchise/create', {
        name: hqForm.name.trim(),
        slug: hqForm.slug.trim().toLowerCase(),
        royaltyPercent: Number(hqForm.royaltyPercent) || 0,
        allowBranchPriceOverride: hqForm.allowBranchPriceOverride,
        allowBranchStockOverride: hqForm.allowBranchStockOverride,
      });
      toast.success('Casa Matriz (HQ) creada correctamente');
      load();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al crear Casa Matriz');
    }
  };

  const handleTogglePolicy = async (field: 'allowBranchPriceOverride' | 'allowBranchStockOverride', value: boolean) => {
    try {
      const { data } = await api.patch<FranchiseDTO>('/franchise/settings', { [field]: value });
      setFranchise(data);
      toast.success('Política corporativa actualizada');
    } catch {
      toast.error('No se pudo actualizar la política');
    }
  };

  const handleSyncCatalog = async () => {
    setSyncing(true);
    try {
      const { data } = await api.post<{ branchesUpdated: number; syncedProducts: number }>('/franchise/catalog/sync');
      toast.success(`Catálogo sincronizado: ${data.syncedProducts} ítems en ${data.branchesUpdated} sucursales`);
      load();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al sincronizar catálogo');
    } finally {
      setSyncing(false);
    }
  };

  const handleCreateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingBranch(true);
    try {
      await api.post('/franchise/branches', branchForm);
      toast.success(`Sucursal "${branchForm.name}" creada con aislamiento propio`);
      setBranchModal(false);
      setBranchForm({ name: '', slug: '', branchCode: `SUC-0${branches.length + 1}`, address: '', phone: '', adminName: '', adminEmail: '', adminPassword: '' });
      load();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al crear sucursal');
    } finally {
      setSavingBranch(false);
    }
  };

  if (subscription && subscription.hasFranchise === false) {
    return (
      <div className="max-w-xl mx-auto py-16 text-center space-y-3">
        <Building2 className="w-10 h-10 text-gold mx-auto" />
        <h2 className="text-xl font-bold text-ivory">Panel de Franquicias / Multi-Sucursal (Plan Pro)</h2>
        <p className="text-sm text-ivory/55">Actualizá al Plan Pro para consolidar múltiples sucursales, sincronizar catálogo centralizado y calcular regalías.</p>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-ivory flex items-center gap-2">
            <Building2 className="w-5 h-5 text-gold" />
            {franchise ? `${franchise.name} — Panel Corporativo HQ` : 'Multi-Sucursal y Franquicias'}
          </h2>
          <p className="text-xs text-ivory/55 mt-0.5">
            Jerarquía Marca (HQ) → Sucursales → Cajas y Mesas, con catálogo centralizado y cálculo de regalías.
          </p>
        </div>

        {franchise && (
          <div className="flex items-center gap-2 flex-wrap">
            <CustomSelect
              value={String(days)}
              onChange={(v) => setDays(Number(v))}
              className="w-40"
              buttonClassName="py-2 text-xs bg-navy-light border-ivory/15"
              options={[
                { value: '7', label: 'Últimos 7 días' },
                { value: '30', label: 'Últimos 30 días' },
                { value: '90', label: 'Últimos 90 días' },
              ]}
            />
            <button
              type="button"
              disabled={syncing}
              onClick={handleSyncCatalog}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-gold/30 text-xs font-bold text-gold disabled:opacity-50"
            >
              {syncing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Layers className="w-3.5 h-3.5" />}
              Sincronizar Catálogo a Sucursales
            </button>
            <button
              type="button"
              onClick={() => setBranchModal(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy font-extrabold text-xs shadow-lg shadow-gold/20"
            >
              <Plus className="w-4 h-4" /> Nueva Sucursal
            </button>
            <button onClick={load} className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory/70">
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {loading ? (
        <div className="flex justify-center py-20"><Loader2 className="w-7 h-7 animate-spin text-gold" /></div>
      ) : !franchise ? (
        <form onSubmit={handleCreateHQ} className="max-w-xl rounded-3xl bg-navy-light border border-gold/20 p-6 space-y-4">
          <h3 className="text-base font-bold text-ivory">Configurar Casa Matriz (HQ)</h3>
          <p className="text-xs text-ivory/55">
            Convertí este comercio en la Casa Matriz de tu marca para dar de alta sucursales independientes con reportes consolidados y catálogo centralizado.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-ivory/60 mb-1">Nombre de la Marca / Franquicia *</label>
              <input
                required
                value={hqForm.name}
                onChange={(e) => setHqForm({ ...hqForm, name: e.target.value, slug: e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') })}
                placeholder="Ej: Café Central"
                className="w-full bg-white/5 border border-ivory/15 rounded-xl px-3.5 py-2.5 text-sm text-ivory outline-none focus:border-gold"
              />
            </div>
            <div>
              <label className="block text-xs text-ivory/60 mb-1">Slug corporativo *</label>
              <input
                required
                value={hqForm.slug}
                onChange={(e) => setHqForm({ ...hqForm, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-') })}
                placeholder="cafe-central"
                className="w-full bg-white/5 border border-ivory/15 rounded-xl px-3.5 py-2.5 text-sm text-ivory font-mono outline-none focus:border-gold"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs text-ivory/60 mb-1">Porcentaje de regalías / royalties sobre facturación (%)</label>
            <input
              type="number"
              step="0.5"
              min={0}
              max={50}
              value={hqForm.royaltyPercent}
              onChange={(e) => setHqForm({ ...hqForm, royaltyPercent: e.target.value })}
              className="w-40 bg-white/5 border border-ivory/15 rounded-xl px-3.5 py-2 text-sm text-ivory outline-none focus:border-gold"
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-ivory/80 cursor-pointer">
            <input
              type="checkbox"
              checked={hqForm.allowBranchPriceOverride}
              onChange={(e) => setHqForm({ ...hqForm, allowBranchPriceOverride: e.target.checked })}
              className="accent-gold"
            />
            Permitir que cada sucursal ajuste precios localmente (si está desmarcado, HQ bloquea los precios)
          </label>
          <button
            type="submit"
            className="px-5 py-2.5 rounded-xl bg-gold hover:bg-gold-light text-navy font-extrabold text-sm shadow-lg shadow-gold/20"
          >
            Activar Casa Matriz (HQ)
          </button>
        </form>
      ) : (
        <>
          {/* KPIs consolidados */}
          {totals && (
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
              <div className="rounded-2xl bg-navy-light border border-ivory/10 p-4">
                <p className="text-xs text-ivory/50">Sucursales activas</p>
                <p className="text-2xl font-extrabold text-ivory mt-1 tabular-nums">{totals.branchCount}</p>
              </div>
              <div className="rounded-2xl bg-navy-light border border-gold/20 p-4">
                <p className="text-xs text-ivory/50">Facturación consolidada</p>
                <p className="text-2xl font-extrabold text-gold mt-1 tabular-nums">{fmtARS(totals.revenue)}</p>
                <p className="text-[11px] text-ivory/45">{totals.salesCount} ventas</p>
              </div>
              <div className="rounded-2xl bg-navy-light border border-ivory/10 p-4">
                <p className="text-xs text-ivory/50">Resultado neto</p>
                <p className="text-2xl font-extrabold text-emerald-400 mt-1 tabular-nums">{fmtARS(totals.netResult)}</p>
              </div>
              <div className="rounded-2xl bg-navy-light border border-purple-500/25 p-4">
                <p className="text-xs text-ivory/50 flex items-center gap-1"><Percent className="w-3 h-3 text-purple-300" /> Regalías ({Number(franchise.royaltyPercent)}%)</p>
                <p className="text-2xl font-extrabold text-purple-300 mt-1 tabular-nums">{fmtARS(totals.totalRoyalties)}</p>
              </div>
              <div className="rounded-2xl bg-navy-light border border-ivory/10 p-4">
                <p className="text-xs text-ivory/50">Cajas abiertas ahora</p>
                <p className="text-2xl font-extrabold text-ivory mt-1 tabular-nums">{totals.openRegisters}</p>
              </div>
            </div>
          )}

          {/* Políticas de catálogo */}
          <div className="rounded-2xl bg-navy-light border border-ivory/10 p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-4 text-xs">
              <button
                type="button"
                onClick={() => handleTogglePolicy('allowBranchPriceOverride', !franchise.allowBranchPriceOverride)}
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white/5 border border-ivory/15 text-ivory/80 hover:border-gold/40"
              >
                {franchise.allowBranchPriceOverride ? <Unlock className="w-3.5 h-3.5 text-emerald-400" /> : <Lock className="w-3.5 h-3.5 text-gold" />}
                Precios: <strong>{franchise.allowBranchPriceOverride ? 'Editables por sucursal' : 'Bloqueados por HQ'}</strong>
              </button>
              <button
                type="button"
                onClick={() => handleTogglePolicy('allowBranchStockOverride', !franchise.allowBranchStockOverride)}
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white/5 border border-ivory/15 text-ivory/80 hover:border-gold/40"
              >
                <Store className="w-3.5 h-3.5 text-gold" />
                Stock: <strong>{franchise.allowBranchStockOverride ? 'Independiente por local' : 'Centralizado'}</strong>
              </button>
            </div>
            <span className="text-[11px] text-ivory/45 flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> Aislamiento estricto por sucursal activo
            </span>
          </div>

          {/* Tabla comparativa de sucursales */}
          <div className="rounded-2xl bg-navy-light border border-ivory/10 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-ivory/10 text-ivory/50 uppercase text-[10px]">
                <tr>
                  <th className="px-4 py-3">Sucursal</th>
                  <th className="px-4 py-3 text-right">Facturación</th>
                  <th className="px-4 py-3 text-right">Gastos</th>
                  <th className="px-4 py-3 text-right">Neto</th>
                  <th className="px-4 py-3 text-right">Regalías</th>
                  <th className="px-4 py-3 text-center">Cajas</th>
                  <th className="px-4 py-3 text-center">Equipo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ivory/5">
                {branches.map((b) => (
                  <tr key={b.id} className="hover:bg-white/3">
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-ivory">{b.name}</span>
                        {b.branchCode && <span className="px-1.5 py-0.5 rounded bg-white/10 font-mono text-[10px] text-ivory/70">{b.branchCode}</span>}
                        {b.isHeadquarters && <span className="px-1.5 py-0.5 rounded bg-gold/20 text-gold text-[10px] font-bold">HQ</span>}
                      </div>
                      <p className="text-[11px] text-ivory/40 font-mono">/{b.slug}{b.address ? ` · ${b.address}` : ''}</p>
                    </td>
                    <td className="px-4 py-3.5 text-right font-bold text-gold tabular-nums">
                      {fmtARS(b.revenue)}
                      <span className="block text-[10px] text-ivory/40 font-normal">{b.salesCount} tickets</span>
                    </td>
                    <td className="px-4 py-3.5 text-right text-ivory/70 tabular-nums">{fmtARS(b.expenses)}</td>
                    <td className="px-4 py-3.5 text-right font-bold text-emerald-400 tabular-nums">{fmtARS(b.netResult)}</td>
                    <td className="px-4 py-3.5 text-right font-bold text-purple-300 tabular-nums">
                      {b.isHeadquarters ? '—' : fmtARS(b.royaltyDue)}
                    </td>
                    <td className="px-4 py-3.5 text-center text-ivory/80">{b.openRegisters}</td>
                    <td className="px-4 py-3.5 text-center text-ivory/80 inline-flex items-center justify-center gap-1 w-full">
                      <Users className="w-3 h-3 text-ivory/40" /> {b.activeUsers}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Modal nueva sucursal */}
      {branchModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <form onSubmit={handleCreateBranch} className="w-full max-w-lg rounded-3xl bg-navy-light border border-gold/20 p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-ivory">Nueva Sucursal</h3>
              <button type="button" onClick={() => setBranchModal(false)} className="p-2 text-ivory/50 hover:text-ivory"><X className="w-4 h-4" /></button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-ivory/60 mb-1">Nombre sucursal *</label>
                <input required value={branchForm.name} onChange={(e) => setBranchForm({ ...branchForm, name: e.target.value, slug: e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') })} className="w-full bg-white/5 border border-ivory/15 rounded-xl px-3 py-2 text-sm text-ivory outline-none focus:border-gold" />
              </div>
              <div>
                <label className="block text-xs text-ivory/60 mb-1">Código *</label>
                <input required value={branchForm.branchCode} onChange={(e) => setBranchForm({ ...branchForm, branchCode: e.target.value })} className="w-full bg-white/5 border border-ivory/15 rounded-xl px-3 py-2 text-sm text-ivory font-mono outline-none focus:border-gold" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-ivory/60 mb-1">Slug de acceso *</label>
                <input required value={branchForm.slug} onChange={(e) => setBranchForm({ ...branchForm, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-') })} className="w-full bg-white/5 border border-ivory/15 rounded-xl px-3 py-2 text-sm text-ivory font-mono outline-none focus:border-gold" />
              </div>
              <div>
                <label className="block text-xs text-ivory/60 mb-1">Dirección</label>
                <input value={branchForm.address} onChange={(e) => setBranchForm({ ...branchForm, address: e.target.value })} className="w-full bg-white/5 border border-ivory/15 rounded-xl px-3 py-2 text-sm text-ivory outline-none focus:border-gold" />
              </div>
            </div>
            <div className="border-t border-ivory/10 pt-3 space-y-3">
              <p className="text-xs font-bold text-gold">Administrador inicial de la sucursal</p>
              <div className="grid grid-cols-2 gap-3">
                <input required placeholder="Nombre encargado *" value={branchForm.adminName} onChange={(e) => setBranchForm({ ...branchForm, adminName: e.target.value })} className="bg-white/5 border border-ivory/15 rounded-xl px-3 py-2 text-sm text-ivory outline-none focus:border-gold" />
                <input required type="email" placeholder="Email *" value={branchForm.adminEmail} onChange={(e) => setBranchForm({ ...branchForm, adminEmail: e.target.value })} className="bg-white/5 border border-ivory/15 rounded-xl px-3 py-2 text-sm text-ivory outline-none focus:border-gold" />
              </div>
              <input required type="password" minLength={6} placeholder="Contraseña inicial (mín. 6 caracteres) *" value={branchForm.adminPassword} onChange={(e) => setBranchForm({ ...branchForm, adminPassword: e.target.value })} className="w-full bg-white/5 border border-ivory/15 rounded-xl px-3 py-2 text-sm text-ivory outline-none focus:border-gold" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setBranchModal(false)} className="px-4 py-2 rounded-xl bg-white/5 text-ivory/70 text-xs">Cancelar</button>
              <button type="submit" disabled={savingBranch} className="px-5 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy font-extrabold text-xs disabled:opacity-50">
                {savingBranch ? 'Creando...' : 'Crear Sucursal'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
