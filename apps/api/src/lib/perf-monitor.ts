import type { Request, Response, NextFunction } from 'express';
import os from 'node:os';

interface RouteStat {
  method: string;
  path: string;
  count: number;
  errors: number;
  totalMs: number;
  maxMs: number;
  samples: number[];
  lastStatus: number;
}

interface TimelinePoint {
  time: string;
  heapMb: number;
  rssMb: number;
  avgLatencyMs: number;
  requests: number;
}

const MAX_RECENT_SAMPLES = 200;
const MAX_ROUTE_SAMPLES = 40;
const MAX_ROUTES_TRACKED = 200;
const MAX_TIMELINE_POINTS = 30;

function normalizePath(rawPath: string): string {
  const clean = rawPath.split('?')[0] || '/';
  return clean
    .replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '/:id')
    .replace(/\/c[a-z0-9]{20,}/gi, '/:id')
    .replace(/\/\d{2,}/g, '/:id');
}

function calcP95(samples: number[]): number {
  if (samples.length === 0) return 0;
  const sorted = [...samples].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
  return Math.round(sorted[idx] * 10) / 10;
}

class PerformanceMonitor {
  private startedAt = Date.now();
  private totalRequests = 0;
  private status2xx = 0;
  private status4xx = 0;
  private status5xx = 0;
  private totalLatencyMs = 0;
  private maxLatencyMs = 0;
  private recentLatencies: number[] = [];
  private routes = new Map<string, RouteStat>();

  // Compresión Gzip
  private compressedResponses = 0;
  private rawBytes = 0;
  private compressedBytes = 0;

  // Ventana para timeline (cada 30s)
  private intervalRequests = 0;
  private intervalLatencyMs = 0;
  private timeline: TimelinePoint[] = [];

  // CPU delta
  private lastCpuUsage = process.cpuUsage();
  private lastCpuHrTime = process.hrtime.bigint();
  private lastCpuPct = 0;

  constructor() {
    this.captureTimelinePoint();
    const timer = setInterval(() => {
      this.captureTimelinePoint();
    }, 30_000);
    if (typeof timer.unref === 'function') timer.unref();
  }

  private sampleCpuPct(): number {
    const nowHr = process.hrtime.bigint();
    const elapsedUs = Number(nowHr - this.lastCpuHrTime) / 1000;
    const cpuDiff = process.cpuUsage(this.lastCpuUsage);
    this.lastCpuUsage = process.cpuUsage();
    this.lastCpuHrTime = nowHr;

    if (elapsedUs <= 0) return this.lastCpuPct;
    const totalCpuUs = cpuDiff.user + cpuDiff.system;
    const pct = Math.min(100 * Math.max(1, os.cpus().length), (totalCpuUs / elapsedUs) * 100);
    this.lastCpuPct = Math.round(pct * 10) / 10;
    return this.lastCpuPct;
  }

  private captureTimelinePoint(): void {
    const mem = process.memoryUsage();
    const avgMs =
      this.intervalRequests > 0
        ? Math.round((this.intervalLatencyMs / this.intervalRequests) * 10) / 10
        : 0;
    const now = new Date();
    const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;

    this.timeline.push({
      time,
      heapMb: Math.round((mem.heapUsed / (1024 * 1024)) * 10) / 10,
      rssMb: Math.round((mem.rss / (1024 * 1024)) * 10) / 10,
      avgLatencyMs: avgMs,
      requests: this.intervalRequests,
    });
    if (this.timeline.length > MAX_TIMELINE_POINTS) {
      this.timeline.shift();
    }
    this.intervalRequests = 0;
    this.intervalLatencyMs = 0;
    this.sampleCpuPct();
  }

  recordCompression(raw: number, compressed: number): void {
    this.compressedResponses += 1;
    this.rawBytes += raw;
    this.compressedBytes += compressed;
  }

  middleware = (req: Request, res: Response, next: NextFunction): void => {
    // No medir streams SSE persistentes como latencia HTTP normal
    if (req.path.includes('/realtime/events')) {
      return next();
    }

    const startNs = process.hrtime.bigint();

    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;
      const status = res.statusCode;

      this.totalRequests += 1;
      this.totalLatencyMs += durationMs;
      if (durationMs > this.maxLatencyMs) this.maxLatencyMs = durationMs;
      this.intervalRequests += 1;
      this.intervalLatencyMs += durationMs;

      if (status >= 500) this.status5xx += 1;
      else if (status >= 400) this.status4xx += 1;
      else if (status >= 200 && status < 400) this.status2xx += 1;

      this.recentLatencies.push(durationMs);
      if (this.recentLatencies.length > MAX_RECENT_SAMPLES) {
        this.recentLatencies.shift();
      }

      const normPath = normalizePath(req.originalUrl || req.path);
      const routeKey = `${req.method} ${normPath}`;
      let stat = this.routes.get(routeKey);
      if (!stat) {
        if (this.routes.size >= MAX_ROUTES_TRACKED) {
          const oldest = this.routes.keys().next().value;
          if (oldest) this.routes.delete(oldest);
        }
        stat = {
          method: req.method,
          path: normPath,
          count: 0,
          errors: 0,
          totalMs: 0,
          maxMs: 0,
          samples: [],
          lastStatus: status,
        };
        this.routes.set(routeKey, stat);
      }

      stat.count += 1;
      if (status >= 400) stat.errors += 1;
      stat.totalMs += durationMs;
      if (durationMs > stat.maxMs) stat.maxMs = durationMs;
      stat.lastStatus = status;
      stat.samples.push(durationMs);
      if (stat.samples.length > MAX_ROUTE_SAMPLES) {
        stat.samples.shift();
      }
    });

    next();
  };

  reset(): void {
    this.startedAt = Date.now();
    this.totalRequests = 0;
    this.status2xx = 0;
    this.status4xx = 0;
    this.status5xx = 0;
    this.totalLatencyMs = 0;
    this.maxLatencyMs = 0;
    this.recentLatencies = [];
    this.routes.clear();
    this.compressedResponses = 0;
    this.rawBytes = 0;
    this.compressedBytes = 0;
    this.intervalRequests = 0;
    this.intervalLatencyMs = 0;
    this.timeline = [];
    this.captureTimelinePoint();
  }

  getSnapshot() {
    const mem = process.memoryUsage();
    const totalMemMb = Math.round(os.totalmem() / (1024 * 1024));
    const freeMemMb = Math.round(os.freemem() / (1024 * 1024));
    const usedMemMb = Math.max(0, totalMemMb - freeMemMb);
    const avgLatencyMs =
      this.totalRequests > 0
        ? Math.round((this.totalLatencyMs / this.totalRequests) * 10) / 10
        : 0;
    const p95LatencyMs = calcP95(this.recentLatencies);
    const errorRatePct =
      this.totalRequests > 0
        ? Math.round(((this.status4xx + this.status5xx) / this.totalRequests) * 1000) / 10
        : 0;
    const serverErrorRatePct =
      this.totalRequests > 0
        ? Math.round((this.status5xx / this.totalRequests) * 1000) / 10
        : 0;

    const savedBytes = Math.max(0, this.rawBytes - this.compressedBytes);
    const savedPct =
      this.rawBytes > 0 ? Math.round((savedBytes / this.rawBytes) * 1000) / 10 : 0;

    const routeList = Array.from(this.routes.values()).map((r) => ({
      method: r.method,
      path: r.path,
      count: r.count,
      errors: r.errors,
      avgMs: Math.round((r.totalMs / r.count) * 10) / 10,
      p95Ms: calcP95(r.samples),
      maxMs: Math.round(r.maxMs * 10) / 10,
      lastStatus: r.lastStatus,
    }));

    const slowestRoutes = [...routeList]
      .sort((a, b) => b.p95Ms - a.p95Ms)
      .slice(0, 15);
    const busiestRoutes = [...routeList]
      .sort((a, b) => b.count - a.count)
      .slice(0, 15);

    const cpuPct = this.sampleCpuPct();

    return {
      process: {
        uptimeSeconds: Math.floor(process.uptime()),
        metricsSince: new Date(this.startedAt).toISOString(),
        nodeVersion: process.version,
        platform: `${os.platform()} ${os.arch()}`,
        env: process.env.NODE_ENV || 'development',
        cpuCores: os.cpus().length,
        cpuPct,
        loadAvg: os.loadavg().map((v) => Math.round(v * 100) / 100),
        memory: {
          rssMb: Math.round((mem.rss / (1024 * 1024)) * 10) / 10,
          heapUsedMb: Math.round((mem.heapUsed / (1024 * 1024)) * 10) / 10,
          heapTotalMb: Math.round((mem.heapTotal / (1024 * 1024)) * 10) / 10,
          externalMb: Math.round((mem.external / (1024 * 1024)) * 10) / 10,
        },
        systemMemory: {
          totalMb: totalMemMb,
          usedMb: usedMemMb,
          freeMb: freeMemMb,
          usedPct: totalMemMb > 0 ? Math.round((usedMemMb / totalMemMb) * 1000) / 10 : 0,
        },
      },
      http: {
        totalRequests: this.totalRequests,
        status2xx: this.status2xx,
        status4xx: this.status4xx,
        status5xx: this.status5xx,
        avgLatencyMs,
        p95LatencyMs,
        maxLatencyMs: Math.round(this.maxLatencyMs * 10) / 10,
        errorRatePct,
        serverErrorRatePct,
      },
      compression: {
        compressedResponses: this.compressedResponses,
        rawBytes: this.rawBytes,
        compressedBytes: this.compressedBytes,
        savedBytes,
        savedPct,
      },
      slowestRoutes,
      busiestRoutes,
      timeline: this.timeline,
    };
  }
}

export const perfMonitor = new PerformanceMonitor();
