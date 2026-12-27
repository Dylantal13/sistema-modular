'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  ShieldCheck, Search, Filter, ChevronLeft, ChevronRight,
  Loader2, AlertCircle, RefreshCw, Calendar, User, X, Eye,
} from 'lucide-react';
import { clsx } from 'clsx';
import api from '@/lib/api';
import { CustomSelect } from '@/components/ui/CustomSelect';

// ── Types ─────────────────────────────────────────────────────────────────

interface AuditUser  { id: string; name: string; email: string; role: string }
interface AuditEntry {
  id:        string;
  action:    string;
  entity:    string;
  entityId:  string | null;
  oldValues: Record<string, unknown> | null;
  newValues: Record<string, unknown> | null;
  ipAddress: string | null;
  createdAt: string;
  user:      AuditUser;
}

interface AuditResponse {
  data:  AuditEntry[];
  users: Array<{ id: string; name: string; email: string }>;
  meta:  { total: number; page: number; limit: number; pages: number };
}

// ── Config maps ───────────────────────────────────────────────────────────

const ACTION_CFG = {
  CREATE: { label: 'Crear',    cls: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40 font-bold' },
  UPDATE: { label: 'Editar',   cls: 'bg-sky-500/15     text-sky-400     border-sky-500/40 font-bold'     },
  DELETE: { label: 'Eliminar', cls: 'bg-rose-500/15    text-rose-400    border-rose-500/40 font-bold'    },
  LOGIN:  { label: 'Inicio de sesión', cls: 'bg-violet-500/15  text-violet-400  border-violet-500/40 font-bold'  },
} as const;

const ENTITY_LABELS: Record<string, string> = {
  Product:      'Producto',
  Sale:         'Venta',
  SaleItem:     'Ítem de venta',
  User:         'Usuario',
  Category:     'Categoría',
  Subscription: 'Suscripción',
  Tenant:       'Comercio',
  Auth:         'Autenticación',
};

const ENTITIES   = ['Product', 'Sale', 'User', 'Category', 'Subscription'];
const ACTIONS    = ['CREATE', 'UPDATE', 'DELETE', 'LOGIN'];

function actionCfg(action: string) {
  return ACTION_CFG[action as keyof typeof ACTION_CFG] ?? {
    label: action,
    cls:   'bg-white/5 text-ivory/40 border-white/10',
  };
}

function formatDate(iso: string) {
  const d = new Date(iso);
  return new Intl.DateTimeFormat('es-AR', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hour12: false,
  }).format(d);
}

// ══════════════════════════════════════════════════════════════════════════
//  Diff helper — only shows fields that actually changed
// ══════════════════════════════════════════════════════════════════════════

function UpdateDiff({ old: o, nv }: { old: Record<string, unknown>; nv: Record<string, unknown> }) {
  const changed = [...new Set([...Object.keys(o), ...Object.keys(nv)])]
    .filter((k) => JSON.stringify(o[k]) !== JSON.stringify(nv[k]));

  if (changed.length === 0) {
    return <p className="text-sm text-ivory/30 text-center py-4">Sin cambios detectados en los datos almacenados</p>;
  }
  return (
    <div className="space-y-2">
      <p className="text-[10px] font-semibold text-ivory/30 uppercase tracking-wide mb-1">Campos modificados ({changed.length})</p>
      {changed.map((k) => (
        <div key={k} className="rounded-xl border border-white/8 overflow-hidden">
          <div className="px-3 py-1 bg-white/3 border-b border-white/5">
            <span className="text-[10px] text-ivory/50 font-mono">{k}</span>
          </div>
          <div className="grid grid-cols-2 divide-x divide-white/5">
            <div className="px-3 py-2 bg-red-500/5">
              <p className="text-[9px] text-red-400/60 uppercase mb-0.5">Antes</p>
              <p className="text-[11px] text-red-300/70 break-all font-mono">{String(o[k] ?? '—')}</p>
            </div>
            <div className="px-3 py-2 bg-green-500/5">
              <p className="text-[9px] text-green-400/60 uppercase mb-0.5">Después</p>
              <p className="text-[11px] text-green-300/80 break-all font-mono">{String(nv[k] ?? '—')}</p>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════════════
//  Component
// ══════════════════════════════════════════════════════════════════════════

export default function AuditPage() {
  // ── Remote data ───────────────────────────────────────────────────────
  const [result,    setResult]    = useState<AuditResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error,     setError]     = useState<string | null>(null);

  // ── Filters ───────────────────────────────────────────────────────────
  const [userId,   setUserId]   = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo,   setDateTo]   = useState('');
  const [entity,   setEntity]   = useState('');
  const [action,   setAction]   = useState('');
  const [page,     setPage]     = useState(1);

  // ── Detail modal ──────────────────────────────────────────────────────
  const [detail, setDetail] = useState<AuditEntry | null>(null);

  // ── Load ──────────────────────────────────────────────────────────────
  const load = useCallback(async (opts?: { resetPage?: boolean }) => {
    const currentPage = opts?.resetPage ? 1 : page;
    if (opts?.resetPage) setPage(1);

    setIsLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(currentPage), limit: '25' });
      if (userId)   params.set('userId',   userId);
      if (dateFrom) params.set('dateFrom', dateFrom);
      if (dateTo)   params.set('dateTo',   dateTo);
      if (entity)   params.set('entity',   entity);
      if (action)   params.set('action',   action);

      const { data } = await api.get<AuditResponse>(`/audit?${params}`);
      setResult(data);
    } catch {
      setError('No se pudieron cargar los logs de auditoría.');
    } finally {
      setIsLoading(false);
    }
  }, [page, userId, dateFrom, dateTo, entity, action]);

  useEffect(() => { load(); }, [load]);

  const handleSearch = () => load({ resetPage: true });
  const handleClear  = () => {
    setUserId(''); setDateFrom(''); setDateTo('');
    setEntity(''); setAction('');
    setPage(1);
  };

  const meta  = result?.meta;
  const logs  = result?.data  ?? [];
  const users = result?.users ?? [];

  // ── Select style ──────────────────────────────────────────────────────
  const selectCls = 'bg-navy-light border border-gold/15 focus:border-gold/40 text-ivory/80 text-sm rounded-xl px-3 py-2 outline-none transition-colors appearance-none pr-8';

  return (
    <div className="space-y-5 max-w-7xl">

      {/* ── Header ────────────────────────────────────────────────── */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold text-ivory flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-gold" />
            Auditoría de Seguridad
          </h2>
          <p className="text-sm text-ivory/40 mt-0.5">
            Registro de todas las acciones realizadas en el sistema
          </p>
        </div>
        <button
          onClick={() => load()}
          className="p-2 text-ivory/30 hover:text-ivory hover:bg-white/5 rounded-xl transition-colors"
          title="Actualizar"
        >
          <RefreshCw className="w-4 h-4" />
        </button>
      </div>

      {/* ── Filters ───────────────────────────────────────────────── */}
      <div className="bg-navy-light border border-gold/10 rounded-2xl p-4">
        <div className="flex items-center gap-2 mb-3">
          <Filter className="w-3.5 h-3.5 text-gold/60" />
          <span className="text-xs font-medium text-ivory/40 uppercase tracking-wide">Filtros</span>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
          {/* User filter */}
          <div className="relative lg:col-span-2">
            <User className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-ivory/30 pointer-events-none z-10" />
            <CustomSelect
              value={userId}
              onChange={setUserId}
              searchable
              searchPlaceholder="Buscar usuario..."
              options={[
                { value: '', label: 'Todos los usuarios' },
                ...users.map((u) => ({ value: u.id, label: u.name })),
              ]}
              buttonClassName="!pl-8 !py-2 !pr-3"
            />
          </div>

          {/* Date from */}
          <div className="relative">
            <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-ivory/30 pointer-events-none" />
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className={`${selectCls} w-full pl-8 [color-scheme:dark]`}
            />
          </div>

          {/* Date to */}
          <div className="relative">
            <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-ivory/30 pointer-events-none" />
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className={`${selectCls} w-full pl-8 [color-scheme:dark]`}
            />
          </div>

          {/* Entity */}
          <div className="relative">
            <CustomSelect
              value={entity}
              onChange={setEntity}
              options={[
                { value: '', label: 'Todas las entidades' },
                ...ENTITIES.map((e) => ({ value: e, label: ENTITY_LABELS[e] ?? e })),
              ]}
              buttonClassName="!py-2 !px-3"
            />
          </div>

          {/* Action */}
          <div className="relative">
            <CustomSelect
              value={action}
              onChange={setAction}
              options={[
                { value: '', label: 'Todas las acciones' },
                ...ACTIONS.map((a) => ({ value: a, label: actionCfg(a).label })),
              ]}
              buttonClassName="!py-2 !px-3"
            />
          </div>
        </div>

        <div className="flex items-center gap-2 mt-3">
          <button
            onClick={handleSearch}
            className="flex items-center gap-1.5 bg-gold hover:bg-gold-light text-navy text-xs font-semibold px-3.5 py-2 rounded-xl transition-colors"
          >
            <Search className="w-3 h-3" /> Buscar
          </button>
          {(userId || dateFrom || dateTo || entity || action) && (
            <button
              onClick={handleClear}
              className="text-xs text-ivory/40 hover:text-ivory px-3 py-2 rounded-xl hover:bg-white/5 transition-colors"
            >
              Limpiar filtros
            </button>
          )}
          {meta && (
            <span className="text-xs text-ivory/30 ml-auto">
              {meta.total.toLocaleString('es-AR')} registros
            </span>
          )}
        </div>
      </div>

      {/* ── Table ─────────────────────────────────────────────────── */}
      <div className="bg-navy-light border border-gold/10 rounded-2xl overflow-hidden">
        {isLoading ? (
          <div className="flex items-center justify-center h-48">
            <Loader2 className="w-5 h-5 text-gold animate-spin" />
          </div>
        ) : error ? (
          <div className="flex flex-col items-center justify-center h-48 gap-3">
            <AlertCircle className="w-7 h-7 text-red-400" />
            <p className="text-sm text-ivory/40">{error}</p>
            <button onClick={() => load()} className="text-xs text-gold hover:text-gold-light transition-colors flex items-center gap-1">
              <RefreshCw className="w-3 h-3" /> Reintentar
            </button>
          </div>
        ) : logs.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-48 gap-2">
            <ShieldCheck className="w-8 h-8 text-ivory/15" />
            <p className="text-sm text-ivory/30">Sin registros para los filtros seleccionados</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[720px]">
              <thead>
                <tr className="border-b border-gold/10 bg-navy">
                  {['Fecha y hora', 'Usuario', 'Acción', 'Entidad', 'ID de entidad', 'IP', ''].map((h) => (
                    <th key={h} className="text-left px-5 py-3 text-[10px] font-semibold text-ivory/30 uppercase tracking-wider whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {logs.map((log) => {
                  const cfg = actionCfg(log.action);
                  return (
                    <tr key={log.id} onClick={() => setDetail(log)} className="hover:bg-white/3 transition-colors group cursor-pointer">
                      {/* Fecha */}
                      <td className="px-5 py-3.5 font-mono text-[11px] text-ivory/35 whitespace-nowrap">
                        {formatDate(log.createdAt)}
                      </td>

                      {/* Usuario */}
                      <td className="px-5 py-3.5">
                        <div>
                          <p className="text-sm font-medium text-ivory">{log.user.name}</p>
                          <p className="text-[10px] text-ivory/30">{log.user.email}</p>
                        </div>
                      </td>

                      {/* Acción */}
                      <td className="px-5 py-3.5">
                        <span className={clsx(
                          'inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-semibold border uppercase tracking-wide',
                          cfg.cls,
                        )}>
                          {cfg.label}
                        </span>
                      </td>

                      {/* Entidad */}
                      <td className="px-5 py-3.5">
                        <span className="px-2 py-0.5 bg-white/5 text-ivory/50 text-xs rounded-lg border border-white/8">
                          {ENTITY_LABELS[log.entity] ?? log.entity}
                        </span>
                      </td>

                      {/* Entity ID */}
                      <td className="px-5 py-3.5">
                        {log.entityId ? (
                          <span
                            className="font-mono text-[10px] text-ivory/30 hover:text-ivory/60 transition-colors cursor-default"
                            title={log.entityId}
                          >
                            {log.entityId.slice(-8).toUpperCase()}
                          </span>
                        ) : (
                          <span className="text-ivory/15">—</span>
                        )}
                      </td>

                      {/* IP */}
                      <td className="px-5 py-3.5 font-mono text-[11px] text-ivory/25">
                        {log.ipAddress ?? '—'}
                      </td>

                      {/* Ver detalle */}
                      <td className="px-3 py-3.5">
                        <button onClick={(e) => { e.stopPropagation(); setDetail(log); }}
                          className="p-1.5 text-ivory/20 hover:text-gold hover:bg-white/5 rounded-lg transition-colors" title="Ver detalle">
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ── Pagination ─────────────────────────────────────────────── */}
      {/* ── Detail modal ──────────────────────────────────────────────── */}
      {detail && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm" onClick={() => setDetail(null)}>
          <div className="bg-navy border border-gold/20 rounded-3xl shadow-2xl w-full max-w-lg max-h-[85vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
            {/* Header */}
            <div className="flex items-center justify-between px-5 py-4 border-b border-gold/10">
              <div className="flex items-center gap-2.5">
                <span className={clsx('inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-semibold border uppercase', actionCfg(detail.action).cls)}>
                  {actionCfg(detail.action).label}
                </span>
                <span className="px-2 py-0.5 bg-white/5 text-ivory/50 text-xs rounded-lg border border-white/8">
                  {ENTITY_LABELS[detail.entity] ?? detail.entity}
                </span>
              </div>
              <button onClick={() => setDetail(null)} className="p-1.5 text-ivory/30 hover:text-ivory hover:bg-white/5 rounded-xl transition-colors">
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Meta */}
            <div className="px-5 py-3 border-b border-gold/5 grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
              <div><span className="text-ivory/30">Fecha:</span> <span className="text-ivory/70 font-mono">{formatDate(detail.createdAt)}</span></div>
              <div><span className="text-ivory/30">IP:</span> <span className="text-ivory/70 font-mono">{detail.ipAddress ?? '—'}</span></div>
              <div><span className="text-ivory/30">Usuario:</span> <span className="text-ivory/70">{detail.user.name}</span></div>
              <div><span className="text-ivory/30">ID:</span> <span className="text-ivory/40 font-mono text-[10px]">{detail.entityId?.slice(-12).toUpperCase() ?? '—'}</span></div>
            </div>

            {/* Body — changes */}
            <div className="overflow-y-auto flex-1 px-5 py-4 space-y-3">
              {!detail.newValues && !detail.oldValues ? (
                <p className="text-sm text-ivory/30 text-center py-4">Sin datos de cambios registrados</p>
              ) : detail.action === 'UPDATE' && detail.oldValues && detail.newValues ? (
                <UpdateDiff old={detail.oldValues} nv={detail.newValues} />
              ) : (
                <>
                  {detail.oldValues && (
                    <div>
                      <p className="text-[10px] font-semibold text-red-400/60 uppercase tracking-wide mb-2">
                        Datos eliminados
                      </p>
                      <div className="space-y-1">
                        {Object.entries(detail.oldValues).map(([k, v]) => (
                          <div key={k} className="flex items-start gap-2 px-3 py-1.5 bg-red-500/5 border border-red-500/10 rounded-lg">
                            <span className="text-[11px] text-ivory/40 min-w-[120px] font-mono">{k}</span>
                            <span className="text-[11px] text-red-300/70 break-all font-mono">{String(v ?? '—')}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  {detail.newValues && (
                    <div>
                      <p className="text-[10px] font-semibold text-green-400/60 uppercase tracking-wide mb-2">
                        {detail.action === 'CREATE' ? 'Datos creados' : 'Datos registrados'}
                      </p>
                      <div className="space-y-1">
                        {Object.entries(detail.newValues).map(([k, v]) => (
                          <div key={k} className="flex items-start gap-2 px-3 py-1.5 bg-green-500/5 border border-green-500/10 rounded-lg">
                            <span className="text-[11px] text-ivory/40 min-w-[120px] font-mono">{k}</span>
                            <span className="text-[11px] text-green-300/80 break-all font-mono">{String(v ?? '—')}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {meta && meta.pages > 1 && (
        <div className="flex items-center justify-between">
          <p className="text-xs text-ivory/30">
            Página {meta.page} de {meta.pages} · {meta.total.toLocaleString('es-AR')} registros
          </p>
          <div className="flex items-center gap-1">
            <button
              onClick={() => setPage((p) => p - 1)}
              disabled={meta.page <= 1}
              className="flex items-center gap-1 px-3 py-1.5 text-xs text-ivory/40 hover:text-ivory bg-navy-light border border-gold/10 rounded-lg disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
            >
              <ChevronLeft className="w-3.5 h-3.5" /> Anterior
            </button>

            {/* Page numbers (show ±2 around current) */}
            {Array.from({ length: Math.min(meta.pages, 7) }, (_, i) => {
              const p = meta.pages <= 7 ? i + 1 : Math.max(1, meta.page - 3) + i;
              if (p > meta.pages) return null;
              return (
                <button
                  key={p}
                  onClick={() => setPage(p)}
                  className={clsx(
                    'w-8 h-8 text-xs rounded-lg border transition-colors',
                    p === meta.page
                      ? 'bg-gold border-gold text-navy font-bold'
                      : 'bg-navy-light border-gold/10 text-ivory/40 hover:text-ivory',
                  )}
                >
                  {p}
                </button>
              );
            })}

            <button
              onClick={() => setPage((p) => p + 1)}
              disabled={meta.page >= meta.pages}
              className="flex items-center gap-1 px-3 py-1.5 text-xs text-ivory/40 hover:text-ivory bg-navy-light border border-gold/10 rounded-lg disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
            >
              Siguiente <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
