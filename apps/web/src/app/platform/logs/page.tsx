'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import {
  ScrollText,
  Search,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  X,
} from 'lucide-react';
import platformApi from '@/lib/platformApi';
import { CustomSelect } from '@/components/ui/CustomSelect';

interface AuditLogRow {
  id: string;
  tenantId: string;
  tenantName: string;
  tenantSlug: string;
  userName: string;
  userEmail: string;
  action: string;
  entity: string;
  entityId: string | null;
  ipAddress: string | null;
  createdAt: string;
}

interface AuditResponse {
  logs: AuditLogRow[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  filters: {
    actions: string[];
    entities: string[];
    tenants: { id: string; name: string; slug: string }[];
  };
}

const ACTION_BADGE: Record<string, string> = {
  CREATE: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25',
  UPDATE: 'bg-blue-500/15 text-blue-300 border-blue-500/25',
  DELETE: 'bg-red-500/15 text-red-300 border-red-500/25',
  LOGIN: 'bg-purple-500/15 text-purple-300 border-purple-500/25',
};

export default function PlatformLogsPage() {
  const [data, setData] = useState<AuditResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [search, setSearch] = useState('');
  const [tenantId, setTenantId] = useState('');
  const [action, setAction] = useState('');
  const [entity, setEntity] = useState('');
  const [page, setPage] = useState(1);

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set('page', String(page));
      params.set('limit', '25');
      if (search) params.set('search', search);
      if (tenantId) params.set('tenantId', tenantId);
      if (action) params.set('action', action);
      if (entity) params.set('entity', entity);

      const { data } = await platformApi.get<AuditResponse>(`/platform/audit?${params.toString()}`);
      setData(data);
      setError('');
    } catch (err: any) {
      setError(err?.response?.data?.error ?? 'Error al cargar logs globales');
    } finally {
      setLoading(false);
    }
  }, [page, search, tenantId, action, entity]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  const hasFilters = !!(search || tenantId || action || entity);

  const clearFilters = () => {
    setSearch('');
    setTenantId('');
    setAction('');
    setEntity('');
    setPage(1);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="space-y-5"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-ivory flex items-center gap-2">
            <ScrollText className="w-5 h-5 text-gold" />
            Logs y Actividad Global
          </h1>
          <p className="text-sm text-ivory/50 mt-0.5">
            {data ? `${data.total.toLocaleString('es-AR')} eventos registrados en toda la plataforma` : 'Cargando trazabilidad...'}
          </p>
        </div>
        <button
          onClick={fetchLogs}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-navy-light border border-gold/15 text-sm text-ivory/80 hover:border-gold/35 hover:text-gold transition-all self-start sm:self-auto"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Actualizar
        </button>
      </div>

      {/* Filters */}
      <div className="bg-navy-light border border-gold/10 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="relative lg:col-span-2">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ivory/35" />
          <input
            type="text"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            placeholder="Buscar usuario, cliente, acción o entidad..."
            className="w-full pl-9 pr-3 py-2 bg-navy border border-gold/15 rounded-xl text-sm text-ivory placeholder:text-ivory/30 focus:outline-none focus:border-gold/50"
          />
        </div>
        <CustomSelect
          value={tenantId}
          onChange={(val) => { setTenantId(val); setPage(1); }}
          searchable
          searchPlaceholder="Buscar cliente..."
          options={[
            { value: '', label: 'Todos los clientes' },
            ...(data?.filters.tenants ?? []).map((t) => ({ value: t.id, label: t.name })),
          ]}
          buttonClassName="!py-2 !bg-navy !border-gold/15"
        />
        <CustomSelect
          value={action}
          onChange={(val) => { setAction(val); setPage(1); }}
          searchable={(data?.filters.actions ?? []).length > 6}
          options={[
            { value: '', label: 'Todas las acciones' },
            ...(data?.filters.actions ?? []).map((a) => ({ value: a, label: a })),
          ]}
          buttonClassName="!py-2 !bg-navy !border-gold/15"
        />
        <div className="flex gap-2">
          <CustomSelect
            value={entity}
            onChange={(val) => { setEntity(val); setPage(1); }}
            searchable={(data?.filters.entities ?? []).length > 6}
            className="flex-1 min-w-0"
            options={[
              { value: '', label: 'Todas las entidades' },
              ...(data?.filters.entities ?? []).map((en) => ({ value: en, label: en })),
            ]}
            buttonClassName="!py-2 !bg-navy !border-gold/15"
          />
          {hasFilters && (
            <button
              onClick={clearFilters}
              title="Limpiar filtros"
              className="px-2.5 py-2 rounded-xl bg-white/5 text-ivory/60 hover:text-ivory"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="bg-red-500/10 border border-red-500/25 rounded-xl p-4 text-red-300 text-sm">
          {error}
        </div>
      )}

      {/* Table */}
      <div className="bg-navy-light border border-gold/10 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gold/10 text-xs text-ivory/45">
                <th className="text-left px-5 py-3 font-medium">Fecha y Hora</th>
                <th className="text-left px-5 py-3 font-medium">Cliente</th>
                <th className="text-left px-5 py-3 font-medium">Usuario</th>
                <th className="text-left px-5 py-3 font-medium">Acción</th>
                <th className="text-left px-5 py-3 font-medium">Entidad</th>
                <th className="text-left px-5 py-3 font-medium">IP</th>
              </tr>
            </thead>
            <tbody>
              {loading && !data ? (
                <tr>
                  <td colSpan={6} className="px-5 py-10 text-center">
                    <div className="w-6 h-6 border-2 border-gold border-t-transparent rounded-full animate-spin mx-auto" />
                  </td>
                </tr>
              ) : data && data.logs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-10 text-center text-ivory/40 text-sm">
                    No se encontraron registros con esos filtros
                  </td>
                </tr>
              ) : (
                data?.logs.map((log) => (
                  <tr key={log.id} className="border-b border-gold/5 hover:bg-white/[2%]">
                    <td className="px-5 py-3 text-ivory/60 text-xs whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString('es-AR')}
                    </td>
                    <td className="px-5 py-3">
                      <Link
                        href={`/platform/tenants/${log.tenantId}`}
                        className="text-xs font-semibold text-gold hover:underline"
                      >
                        {log.tenantName}
                      </Link>
                    </td>
                    <td className="px-5 py-3">
                      <p className="text-xs text-ivory font-medium">{log.userName}</p>
                      <p className="text-[11px] text-ivory/35">{log.userEmail}</p>
                    </td>
                    <td className="px-5 py-3">
                      <span
                        className={`px-2 py-0.5 rounded-lg text-xs font-mono border ${
                          ACTION_BADGE[log.action] ?? 'bg-gold/10 text-gold border-gold/20'
                        }`}
                      >
                        {log.action}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-xs text-ivory/75">
                      {log.entity}
                      {log.entityId && (
                        <span className="text-ivory/35 font-mono ml-1.5">#{log.entityId.slice(-6)}</span>
                      )}
                    </td>
                    <td className="px-5 py-3 text-xs text-ivory/40 font-mono">{log.ipAddress ?? '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {data && data.totalPages > 1 && (
          <div className="px-5 py-3 border-t border-gold/10 flex items-center justify-between">
            <span className="text-xs text-ivory/45">
              Página {data.page} de {data.totalPages}
            </span>
            <div className="flex gap-1.5">
              <button
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={data.page <= 1}
                className="p-2 rounded-lg border border-gold/15 text-ivory/60 hover:text-ivory disabled:opacity-30"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                onClick={() => setPage((p) => Math.min(data.totalPages, p + 1))}
                disabled={data.page >= data.totalPages}
                className="p-2 rounded-lg border border-gold/15 text-ivory/60 hover:text-ivory disabled:opacity-30"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>
    </motion.div>
  );
}
