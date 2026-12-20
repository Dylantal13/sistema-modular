'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Cpu,
  Database,
  HardDrive,
  Radio,
  RefreshCw,
  RotateCcw,
  Zap,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Gauge,
  Server,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { toast } from 'sonner';
import platformApi from '@/lib/platformApi';

interface RouteMetric {
  method: string;
  path: string;
  count: number;
  errors: number;
  avgMs: number;
  p95Ms: number;
  maxMs: number;
  lastStatus: number;
}

interface TimelinePoint {
  time: string;
  heapMb: number;
  rssMb: number;
  avgLatencyMs: number;
  requests: number;
}

interface PerformancePayload {
  healthStatus: 'OPTIMAL' | 'WARNING' | 'CRITICAL';
  alerts: string[];
  generatedAt: string;
  process: {
    uptimeSeconds: number;
    metricsSince: string;
    nodeVersion: string;
    platform: string;
    env: string;
    cpuCores: number;
    cpuPct: number;
    loadAvg: number[];
    memory: {
      rssMb: number;
      heapUsedMb: number;
      heapTotalMb: number;
      externalMb: number;
    };
    systemMemory: {
      totalMb: number;
      usedMb: number;
      freeMb: number;
      usedPct: number;
    };
  };
  http: {
    totalRequests: number;
    status2xx: number;
    status4xx: number;
    status5xx: number;
    avgLatencyMs: number;
    p95LatencyMs: number;
    maxLatencyMs: number;
    errorRatePct: number;
    serverErrorRatePct: number;
  };
  compression: {
    compressedResponses: number;
    rawBytes: number;
    compressedBytes: number;
    savedBytes: number;
    savedPct: number;
  };
  realtime: {
    activeConnections: number;
    activeTenants: number;
  };
  database: {
    pingMs: number;
    sizeBytes: number;
    sizeMb: number;
    counts: {
      tenants: number;
      activeTenants: number;
      users: number;
      products: number;
      sales: number;
      orders: number;
      invoices: number;
    };
  };
  slowestRoutes: RouteMetric[];
  busiestRoutes: RouteMetric[];
  timeline: TimelinePoint[];
}

function formatUptime(sec: number): string {
  const days = Math.floor(sec / 86400);
  const hours = Math.floor((sec % 86400) / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m ${sec % 60}s`;
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function methodBadgeClass(method: string): string {
  switch (method) {
    case 'GET':
      return 'bg-sky-500/15 text-sky-300 border-sky-500/30';
    case 'POST':
      return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
    case 'PUT':
    case 'PATCH':
      return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
    case 'DELETE':
      return 'bg-rose-500/15 text-rose-300 border-rose-500/30';
    default:
      return 'bg-white/10 text-ivory/70 border-ivory/20';
  }
}

export default function PlatformPerformancePage() {
  const [data, setData] = useState<PerformancePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [routeTab, setRouteTab] = useState<'slowest' | 'busiest'>('slowest');
  const [routeFilter, setRouteFilter] = useState('');

  const fetchMetrics = useCallback(async (silent = false) => {
    if (!silent) setRefreshing(true);
    try {
      const { data: res } = await platformApi.get<PerformancePayload>('/performance');
      setData(res);
    } catch {
      if (!silent) toast.error('No se pudieron cargar las métricas de rendimiento');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void fetchMetrics(false);
  }, [fetchMetrics]);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = setInterval(() => {
      if (!document.hidden) void fetchMetrics(true);
    }, 10_000);
    return () => clearInterval(timer);
  }, [autoRefresh, fetchMetrics]);

  const handleReset = async () => {
    setResetting(true);
    try {
      await platformApi.post('/performance/reset');
      toast.success('Contadores de latencia y rutas reiniciados');
      await fetchMetrics(false);
    } catch {
      toast.error('No se pudieron reiniciar las métricas');
    } finally {
      setResetting(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="p-6 flex items-center justify-center min-h-[60vh]">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-2 border-gold border-t-transparent rounded-full animate-spin" />
          <p className="text-sm text-ivory/60">Midiendo rendimiento del servidor y base de datos…</p>
        </div>
      </div>
    );
  }

  const routes = (routeTab === 'slowest' ? data?.slowestRoutes : data?.busiestRoutes) ?? [];
  const filteredRoutes = routeFilter.trim()
    ? routes.filter((r) => r.path.toLowerCase().includes(routeFilter.trim().toLowerCase()))
    : routes;

  const healthBadge =
    data?.healthStatus === 'CRITICAL'
      ? { label: 'Crítico', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/35', Icon: XCircle }
      : data?.healthStatus === 'WARNING'
        ? { label: 'Atención', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/35', Icon: AlertTriangle }
        : { label: 'Óptimo', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35', Icon: CheckCircle2 };

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-7xl mx-auto">
      {/* Encabezado */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-xl font-bold text-ivory flex items-center gap-2">
              <Activity className="w-5 h-5 text-gold" />
              Análisis de Rendimiento
            </h1>
            <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold border ${healthBadge.cls}`}>
              <healthBadge.Icon className="w-3.5 h-3.5" />
              Estado {healthBadge.label}
            </span>
          </div>
          <p className="text-xs text-ivory/55 mt-1">
            Telemetría en vivo de API, PostgreSQL, memoria RAM, CPU, compresión Gzip y conexiones en tiempo real.
            {data && (
              <span className="ml-1.5 text-ivory/40">
                · Activo hace <strong className="text-ivory/70 tabular-nums">{formatUptime(data.process.uptimeSeconds)}</strong> ({data.process.nodeVersion})
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-ivory/15 bg-white/5 text-xs text-ivory/80 cursor-pointer">
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(e) => setAutoRefresh(e.target.checked)}
              className="w-3.5 h-3.5 accent-gold cursor-pointer"
            />
            Auto (10s)
          </label>
          <button
            type="button"
            onClick={() => void fetchMetrics(false)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gold hover:bg-gold-light text-navy font-bold text-xs disabled:opacity-60 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Actualizar
          </button>
          <button
            type="button"
            onClick={handleReset}
            disabled={resetting}
            title="Reiniciar contadores de latencia y tráfico acumulados"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-ivory/15 bg-white/5 hover:bg-white/10 text-ivory/80 text-xs font-semibold disabled:opacity-60 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reiniciar
          </button>
        </div>
      </div>

      {/* Alertas activas */}
      {data && data.alerts.length > 0 && (
        <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-400 flex-shrink-0 mt-0.5" />
          <div className="text-xs text-amber-100 space-y-1">
            <p className="font-bold text-amber-300">Alertas de rendimiento detectadas</p>
            <ul className="list-disc list-inside space-y-0.5">
              {data.alerts.map((a, idx) => (
                <li key={idx}>{a}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* KPIs principales */}
      {data && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5">
          {/* Latencia API */}
          <div className="rounded-2xl border border-ivory/10 bg-navy-light/70 p-4 space-y-2">
            <div className="flex items-center justify-between text-xs text-ivory/55">
              <span className="font-semibold">Latencia API HTTP</span>
              <Gauge className="w-4 h-4 text-sky-400" />
            </div>
            <div className="flex items-baseline gap-2.5">
              <span className="text-2xl font-bold text-ivory tabular-nums">
                {data.http.avgLatencyMs} ms
              </span>
              <span className="text-xs font-semibold text-sky-300 tabular-nums">
                P95: {data.http.p95LatencyMs} ms
              </span>
            </div>
            <p className="text-[11px] text-ivory/50 tabular-nums">
              {data.http.totalRequests.toLocaleString('es-AR')} solicitudes · Máx {data.http.maxLatencyMs} ms · Errores 5xx: {data.http.status5xx}
            </p>
          </div>

          {/* Base de Datos PostgreSQL */}
          <div className="rounded-2xl border border-ivory/10 bg-navy-light/70 p-4 space-y-2">
            <div className="flex items-center justify-between text-xs text-ivory/55">
              <span className="font-semibold">PostgreSQL (Base de Datos)</span>
              <Database className="w-4 h-4 text-emerald-400" />
            </div>
            <div className="flex items-baseline gap-2.5">
              <span className="text-2xl font-bold text-ivory tabular-nums">
                {data.database.pingMs} ms
              </span>
              <span className="text-xs font-semibold text-emerald-300 tabular-nums">
                {data.database.sizeMb} MB en disco
              </span>
            </div>
            <p className="text-[11px] text-ivory/50 tabular-nums">
              {data.database.counts.activeTenants}/{data.database.counts.tenants} comercios activos · {data.database.counts.sales.toLocaleString('es-AR')} ventas
            </p>
          </div>

          {/* Memoria RAM */}
          <div className="rounded-2xl border border-ivory/10 bg-navy-light/70 p-4 space-y-2">
            <div className="flex items-center justify-between text-xs text-ivory/55">
              <span className="font-semibold">Memoria RAM (API y Servidor)</span>
              <HardDrive className="w-4 h-4 text-amber-400" />
            </div>
            <div className="flex items-baseline gap-2.5">
              <span className="text-2xl font-bold text-ivory tabular-nums">
                {data.process.memory.rssMb} MB
              </span>
              <span className="text-xs font-semibold text-amber-300 tabular-nums">
                Heap: {data.process.memory.heapUsedMb} / {data.process.memory.heapTotalMb} MB
              </span>
            </div>
            <p className="text-[11px] text-ivory/50 tabular-nums">
              Servidor: {data.process.systemMemory.usedPct}% usado ({data.process.systemMemory.freeMb.toLocaleString('es-AR')} MB libres)
            </p>
          </div>

          {/* CPU y Proceso */}
          <div className="rounded-2xl border border-ivory/10 bg-navy-light/70 p-4 space-y-2">
            <div className="flex items-center justify-between text-xs text-ivory/55">
              <span className="font-semibold">CPU y Proceso Node.js</span>
              <Cpu className="w-4 h-4 text-violet-400" />
            </div>
            <div className="flex items-baseline gap-2.5">
              <span className="text-2xl font-bold text-ivory tabular-nums">
                {data.process.cpuPct}%
              </span>
              <span className="text-xs font-semibold text-violet-300 tabular-nums">
                {data.process.cpuCores} núcleos
              </span>
            </div>
            <p className="text-[11px] text-ivory/50 tabular-nums">
              Load avg: {data.process.loadAvg.join(' / ')} · {data.process.platform} ({data.process.env})
            </p>
          </div>

          {/* Compresión Gzip */}
          <div className="rounded-2xl border border-ivory/10 bg-navy-light/70 p-4 space-y-2">
            <div className="flex items-center justify-between text-xs text-ivory/55">
              <span className="font-semibold">Ahorro de Tráfico (Gzip)</span>
              <Zap className="w-4 h-4 text-gold" />
            </div>
            <div className="flex items-baseline gap-2.5">
              <span className="text-2xl font-bold text-ivory tabular-nums">
                {data.compression.savedPct}%
              </span>
              <span className="text-xs font-semibold text-gold tabular-nums">
                {formatBytes(data.compression.savedBytes)} ahorrados
              </span>
            </div>
            <p className="text-[11px] text-ivory/50 tabular-nums">
              {data.compression.compressedResponses.toLocaleString('es-AR')} respuestas comprimidas ({formatBytes(data.compression.compressedBytes)} enviados vs {formatBytes(data.compression.rawBytes)})
            </p>
          </div>

          {/* Tiempo Real SSE */}
          <div className="rounded-2xl border border-ivory/10 bg-navy-light/70 p-4 space-y-2">
            <div className="flex items-center justify-between text-xs text-ivory/55">
              <span className="font-semibold">Conexiones en Vivo (SSE)</span>
              <Radio className="w-4 h-4 text-emerald-400" />
            </div>
            <div className="flex items-baseline gap-2.5">
              <span className="text-2xl font-bold text-ivory tabular-nums">
                {data.realtime.activeConnections}
              </span>
              <span className="text-xs font-semibold text-emerald-300 tabular-nums">
                en {data.realtime.activeTenants} comercio(s)
              </span>
            </div>
            <p className="text-[11px] text-ivory/50 tabular-nums">
              Respuestas 2xx/3xx: {data.http.status2xx} · 4xx: {data.http.status4xx} · 5xx: {data.http.status5xx}
            </p>
          </div>
        </div>
      )}

      {/* Gráficos de evolución */}
      {data && data.timeline.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-2xl border border-ivory/10 bg-navy-light/70 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-ivory">Evolución de Memoria (MB)</h2>
              <span className="text-[11px] text-ivory/45">Muestreo cada 30s</span>
            </div>
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.timeline}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                  <XAxis dataKey="time" tick={{ fontSize: 10, fill: '#94a3b8' }} />
                  <YAxis tick={{ fontSize: 10, fill: '#94a3b8' }} width={42} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      border: '1px solid rgba(255,255,255,0.12)',
                      borderRadius: '10px',
                      fontSize: '12px',
                    }}
                  />
                  <Area type="monotone" dataKey="rssMb" name="RSS (MB)" stroke="#f5ba46" fill="rgba(245,186,70,0.15)" strokeWidth={2} />
                  <Area type="monotone" dataKey="heapMb" name="Heap Usado (MB)" stroke="#38bdf8" fill="rgba(56,189,248,0.18)" strokeWidth={2} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-2xl border border-ivory/10 bg-navy-light/70 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-ivory">Latencia Promedio (ms) y Tráfico</h2>
              <span className="text-[11px] text-ivory/45">Últimos intervalos</span>
            </div>
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.timeline}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                  <XAxis dataKey="time" tick={{ fontSize: 10, fill: '#94a3b8' }} />
                  <YAxis tick={{ fontSize: 10, fill: '#94a3b8' }} width={42} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      border: '1px solid rgba(255,255,255,0.12)',
                      borderRadius: '10px',
                      fontSize: '12px',
                    }}
                  />
                  <Area type="monotone" dataKey="avgLatencyMs" name="Latencia prom. (ms)" stroke="#34d399" fill="rgba(52,211,153,0.18)" strokeWidth={2} />
                  <Area type="monotone" dataKey="requests" name="Solicitudes / 30s" stroke="#a78bfa" fill="rgba(167,139,250,0.15)" strokeWidth={2} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* Tabla de rutas */}
      {data && (
        <div className="rounded-2xl border border-ivory/10 bg-navy-light/70 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setRouteTab('slowest')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                  routeTab === 'slowest'
                    ? 'bg-gold text-navy'
                    : 'bg-white/5 text-ivory/70 hover:bg-white/10'
                }`}
              >
                Rutas más lentas (P95)
              </button>
              <button
                type="button"
                onClick={() => setRouteTab('busiest')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                  routeTab === 'busiest'
                    ? 'bg-gold text-navy'
                    : 'bg-white/5 text-ivory/70 hover:bg-white/10'
                }`}
              >
                Rutas más consultadas
              </button>
            </div>

            <input
              type="text"
              value={routeFilter}
              onChange={(e) => setRouteFilter(e.target.value)}
              placeholder="Filtrar por ruta (ej: /api/products)"
              className="w-full sm:w-64 bg-navy border border-ivory/15 focus:border-gold/50 rounded-xl px-3 py-1.5 text-xs text-ivory outline-none"
            />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-ivory/10 text-ivory/50">
                  <th className="py-2 pr-3 font-semibold">Método</th>
                  <th className="py-2 pr-3 font-semibold">Ruta</th>
                  <th className="py-2 px-3 font-semibold text-right">Llamadas</th>
                  <th className="py-2 px-3 font-semibold text-right">Promedio</th>
                  <th className="py-2 px-3 font-semibold text-right">P95</th>
                  <th className="py-2 px-3 font-semibold text-right">Máx</th>
                  <th className="py-2 pl-3 font-semibold text-right">Errores</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ivory/5">
                {filteredRoutes.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-6 text-center text-ivory/45">
                      Todavía no hay tráfico registrado para mostrar.
                    </td>
                  </tr>
                ) : (
                  filteredRoutes.map((r) => (
                    <tr key={`${r.method}-${r.path}`} className="hover:bg-white/[0.02]">
                      <td className="py-2 pr-3">
                        <span className={`inline-block px-2 py-0.5 rounded-md border text-[10px] font-bold ${methodBadgeClass(r.method)}`}>
                          {r.method}
                        </span>
                      </td>
                      <td className="py-2 pr-3 font-mono text-[11px] text-ivory/90">{r.path}</td>
                      <td className="py-2 px-3 text-right tabular-nums text-ivory/80">
                        {r.count.toLocaleString('es-AR')}
                      </td>
                      <td className="py-2 px-3 text-right tabular-nums text-ivory/80">{r.avgMs} ms</td>
                      <td
                        className={`py-2 px-3 text-right tabular-nums font-semibold ${
                          r.p95Ms > 500
                            ? 'text-rose-400'
                            : r.p95Ms > 200
                              ? 'text-amber-300'
                              : 'text-emerald-300'
                        }`}
                      >
                        {r.p95Ms} ms
                      </td>
                      <td className="py-2 px-3 text-right tabular-nums text-ivory/60">{r.maxMs} ms</td>
                      <td
                        className={`py-2 pl-3 text-right tabular-nums font-semibold ${
                          r.errors > 0 ? 'text-rose-400' : 'text-ivory/40'
                        }`}
                      >
                        {r.errors}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Volumen de datos en PostgreSQL */}
      {data && (
        <div className="rounded-2xl border border-ivory/10 bg-navy-light/70 p-4 space-y-3">
          <h2 className="text-sm font-bold text-ivory flex items-center gap-2">
            <Server className="w-4 h-4 text-gold" />
            Volumen Global de Datos (PostgreSQL)
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            {[
              { label: 'Comercios', val: data.database.counts.tenants },
              { label: 'Usuarios', val: data.database.counts.users },
              { label: 'Productos', val: data.database.counts.products },
              { label: 'Ventas', val: data.database.counts.sales },
              { label: 'Pedidos QR', val: data.database.counts.orders },
              { label: 'Facturas ARCA', val: data.database.counts.invoices },
            ].map((item) => (
              <div key={item.label} className="rounded-xl border border-ivory/10 bg-navy/50 p-3">
                <p className="text-[11px] text-ivory/50">{item.label}</p>
                <p className="text-lg font-bold text-ivory tabular-nums mt-0.5">
                  {item.val.toLocaleString('es-AR')}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
