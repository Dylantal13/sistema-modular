/**
 * Generador de Reporte Ejecutivo en PDF (A4 imprimible con gráficos SVG vectoriales puros).
 * Cero dependencias pesadas: renderiza al instante con nitidez vectorial en escritorio y mobile.
 */

export interface StatsPdfInput {
  tenantName: string;
  sections: {
    overview: boolean;
    products: boolean;
    profitability: boolean;
    debtors: boolean;
  };
  overview: {
    todayTotal: number;
    todayCount: number;
    monthTotal: number;
    monthCount: number;
    avgTicket: number;
    bestSellerName: string | null;
    bestSellerQty?: number;
    bestSellerRevenue?: number;
    last7Days: Array<{ date: string; total: number; count: number }>;
  };
  products: {
    days: string;
    routeLabel: string;
    categoryLabel: string;
    supplierLabel: string;
    items: Array<{
      name: string;
      unit: string;
      categoryName: string;
      supplierName: string | null;
      qty: number;
      revenue: number;
    }>;
  };
  profitability: {
    byProduct: Array<{
      name: string;
      unit: string;
      qtySold: number;
      revenue: number;
      cost: number;
      profit: number;
      marginPct: number;
    }>;
    byRoute: Array<{
      routeName: string;
      orderCount: number;
      revenue: number;
      estimatedCost: number;
      profit: number;
      marginPct: number;
    }>;
  };
  debtors: {
    enabled: boolean;
    routeLabel: string;
    totalDebt: number;
    debtorsCount: number;
    items: Array<{
      name: string;
      phone: string | null;
      balance: number;
      limit: number;
      routes: Array<{ id: string; name: string }>;
    }>;
  };
}

function esc(v: unknown): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtARS(n: number): string {
  return new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    maximumFractionDigits: 0,
  }).format(Number(n) || 0);
}

function fmtShortDate(iso: string): string {
  const parts = iso.split('-');
  if (parts.length === 3) return `${parts[2]}/${parts[1]}`;
  return iso;
}

function buildDailyBarChartSvg(days: Array<{ date: string; total: number; count: number }>): string {
  if (days.length === 0) return '<p class="muted">Sin datos de ingresos en los últimos 7 días.</p>';
  const width = 680;
  const height = 210;
  const padTop = 28;
  const padBottom = 42;
  const padX = 24;
  const chartH = height - padTop - padBottom;
  const maxVal = Math.max(...days.map((d) => Number(d.total) || 0), 1);
  const slotW = (width - padX * 2) / days.length;
  const barW = Math.min(48, Math.max(20, slotW * 0.56));

  const gridLines = [0, 0.25, 0.5, 0.75, 1]
    .map((f) => {
      const y = padTop + chartH * (1 - f);
      return `<line x1="${padX}" y1="${y.toFixed(1)}" x2="${width - padX}" y2="${y.toFixed(1)}" stroke="#e2e8f0" stroke-width="1" stroke-dasharray="${f === 0 ? 'none' : '3 3'}" />`;
    })
    .join('');

  const bars = days
    .map((d, idx) => {
      const val = Number(d.total) || 0;
      const barH = Math.max(val > 0 ? 4 : 0, (val / maxVal) * chartH);
      const cx = padX + slotW * idx + slotW / 2;
      const x = cx - barW / 2;
      const y = padTop + chartH - barH;
      const shortVal = val >= 1_000_000
        ? `$${(val / 1_000_000).toFixed(1)}M`
        : val >= 1000
          ? `$${Math.round(val / 1000)}k`
          : `$${Math.round(val)}`;
      return `
        <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" rx="6" fill="#4f46e5" />
        <text x="${cx.toFixed(1)}" y="${(y - 6).toFixed(1)}" text-anchor="middle" font-size="10" font-weight="700" fill="#1e293b">${esc(shortVal)}</text>
        <text x="${cx.toFixed(1)}" y="${(padTop + chartH + 16).toFixed(1)}" text-anchor="middle" font-size="10" font-weight="600" fill="#475569">${esc(fmtShortDate(d.date))}</text>
        <text x="${cx.toFixed(1)}" y="${(padTop + chartH + 30).toFixed(1)}" text-anchor="middle" font-size="9" fill="#94a3b8">${d.count} vtas</text>
      `;
    })
    .join('');

  return `<svg viewBox="0 0 ${width} ${height}" width="100%" height="auto" xmlns="http://www.w3.org/2000/svg">${gridLines}${bars}</svg>`;
}

function buildHorizontalBarsSvg(
  rows: Array<{ label: string; value: number; rightText: string; color?: string }>,
): string {
  if (rows.length === 0) return '';
  const top = rows.slice(0, 10);
  const maxVal = Math.max(...top.map((r) => r.value), 1);
  const rowH = 26;
  const width = 680;
  const height = top.length * rowH + 10;
  const labelW = 210;
  const rightW = 120;
  const trackX = labelW + 10;
  const trackW = width - trackX - rightW - 10;

  const content = top
    .map((r, i) => {
      const y = i * rowH + 6;
      const fillW = Math.max(r.value > 0 ? 4 : 0, (r.value / maxVal) * trackW);
      const shortLabel = r.label.length > 30 ? `${r.label.slice(0, 29)}…` : r.label;
      return `
        <text x="${labelW}" y="${y + 13}" text-anchor="end" font-size="10.5" font-weight="600" fill="#1e293b">${esc(shortLabel)}</text>
        <rect x="${trackX}" y="${y + 2}" width="${trackW}" height="14" rx="5" fill="#f1f5f9" />
        <rect x="${trackX}" y="${y + 2}" width="${fillW.toFixed(1)}" height="14" rx="5" fill="${r.color || '#4f46e5'}" />
        <text x="${width - 4}" y="${y + 13}" text-anchor="end" font-size="10.5" font-weight="700" fill="#0f172a">${esc(r.rightText)}</text>
      `;
    })
    .join('');

  return `<svg viewBox="0 0 ${width} ${height}" width="100%" height="auto" xmlns="http://www.w3.org/2000/svg">${content}</svg>`;
}

export function openStatsReportPdf(input: StatsPdfInput): boolean {
  const win = window.open('', '_blank', 'width=960,height=800');
  if (!win) return false;

  const emittedAt = new Date().toLocaleString('es-AR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const overviewHtml = input.sections.overview
    ? `
      <section class="section">
        <h2>1. Resumen Ejecutivo e Ingresos</h2>
        <div class="kpi-grid">
          <div class="kpi kpi-emerald">
            <div class="kpi-label">Ventas Hoy</div>
            <div class="kpi-val">${esc(fmtARS(input.overview.todayTotal))}</div>
            <div class="kpi-sub">${input.overview.todayCount} transacciones</div>
          </div>
          <div class="kpi kpi-indigo">
            <div class="kpi-label">Ingresos del Mes</div>
            <div class="kpi-val">${esc(fmtARS(input.overview.monthTotal))}</div>
            <div class="kpi-sub">${input.overview.monthCount} ventas totales</div>
          </div>
          <div class="kpi kpi-sky">
            <div class="kpi-label">Ticket Promedio</div>
            <div class="kpi-val">${esc(fmtARS(input.overview.avgTicket))}</div>
            <div class="kpi-sub">Mes en curso</div>
          </div>
          <div class="kpi kpi-amber">
            <div class="kpi-label">Producto Estrella</div>
            <div class="kpi-val sm">${esc(input.overview.bestSellerName || '—')}</div>
            <div class="kpi-sub">${input.overview.bestSellerQty != null ? `${input.overview.bestSellerQty} u. · ${fmtARS(input.overview.bestSellerRevenue ?? 0)}` : 'Sin ventas'}</div>
          </div>
        </div>
        <div class="chart-box">
          <div class="chart-title">Evolución de ingresos — últimos 7 días</div>
          ${buildDailyBarChartSvg(input.overview.last7Days)}
        </div>
      </section>
    `
    : '';

  const productsHtml = input.sections.products
    ? `
      <section class="section">
        <h2>2. Productos Más Vendidos</h2>
        <div class="pills">
          <span class="pill">Período: Últimos ${esc(input.products.days)} días</span>
          <span class="pill">Ruta / Zona: ${esc(input.products.routeLabel)}</span>
          <span class="pill">Categoría / Marca: ${esc(input.products.categoryLabel)}</span>
          <span class="pill">Proveedor: ${esc(input.products.supplierLabel)}</span>
        </div>
        ${
          input.products.items.length === 0
            ? '<p class="muted">Sin ventas registradas con los filtros seleccionados.</p>'
            : `
              <div class="chart-box">
                <div class="chart-title">Top 10 por facturación</div>
                ${buildHorizontalBarsSvg(
                  input.products.items.slice(0, 10).map((it) => ({
                    label: it.name,
                    value: it.revenue,
                    rightText: `${fmtARS(it.revenue)} (${it.qty} ${it.unit})`,
                    color: '#4f46e5',
                  })),
                )}
              </div>
              <table>
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Producto</th>
                    <th>Categoría / Marca</th>
                    <th>Proveedor</th>
                    <th class="num">Cantidad</th>
                    <th class="num">Facturación</th>
                  </tr>
                </thead>
                <tbody>
                  ${input.products.items
                    .map(
                      (it, idx) => `
                    <tr>
                      <td><strong>#${idx + 1}</strong></td>
                      <td><strong>${esc(it.name)}</strong></td>
                      <td>${esc(it.categoryName)}</td>
                      <td>${esc(it.supplierName || '—')}</td>
                      <td class="num">${it.qty} ${esc(it.unit)}</td>
                      <td class="num"><strong>${esc(fmtARS(it.revenue))}</strong></td>
                    </tr>
                  `,
                    )
                    .join('')}
                </tbody>
              </table>
            `
        }
      </section>
    `
    : '';

  const profitabilityHtml = input.sections.profitability
    ? `
      <section class="section">
        <h2>3. Rentabilidad por Producto y por Zona / Ruta (Mes en curso)</h2>
        ${
          input.profitability.byProduct.length === 0 && input.profitability.byRoute.length === 0
            ? '<p class="muted">Todavía no hay datos de rentabilidad cargados este mes.</p>'
            : `
              ${
                input.profitability.byRoute.length > 0
                  ? `
                    <div class="chart-box">
                      <div class="chart-title">Ganancia estimada por Zona / Ruta</div>
                      ${buildHorizontalBarsSvg(
                        input.profitability.byRoute.map((r) => ({
                          label: `${r.routeName} (${r.orderCount} ped.)`,
                          value: Math.max(0, r.profit),
                          rightText: `${fmtARS(r.profit)} (${r.marginPct}%)`,
                          color: '#059669',
                        })),
                      )}
                    </div>
                  `
                  : ''
              }
              ${
                input.profitability.byProduct.length > 0
                  ? `
                    <table>
                      <thead>
                        <tr>
                          <th>Producto</th>
                          <th class="num">Vendido</th>
                          <th class="num">Facturado</th>
                          <th class="num">Costo</th>
                          <th class="num">Ganancia Neta</th>
                          <th class="num">Margen</th>
                        </tr>
                      </thead>
                      <tbody>
                        ${input.profitability.byProduct
                          .slice(0, 20)
                          .map(
                            (p) => `
                          <tr>
                            <td><strong>${esc(p.name)}</strong></td>
                            <td class="num">${p.qtySold} ${esc(p.unit)}</td>
                            <td class="num">${esc(fmtARS(p.revenue))}</td>
                            <td class="num">${esc(fmtARS(p.cost))}</td>
                            <td class="num ${p.profit >= 0 ? 'pos' : 'neg'}"><strong>${esc(fmtARS(p.profit))}</strong></td>
                            <td class="num"><strong>${p.marginPct}%</strong></td>
                          </tr>
                        `,
                          )
                          .join('')}
                      </tbody>
                    </table>
                  `
                  : ''
              }
            `
        }
      </section>
    `
    : '';

  const debtorsHtml =
    input.sections.debtors && input.debtors.enabled
      ? `
        <section class="section">
          <h2>4. Resumen de Deudores (Cuenta Corriente)</h2>
          <div class="pills">
            <span class="pill">Filtro Ruta / Zona: ${esc(input.debtors.routeLabel)}</span>
            <span class="pill pill-amber">Deudores: ${input.debtors.debtorsCount}</span>
            <span class="pill pill-amber">Total a cobrar: ${esc(fmtARS(input.debtors.totalDebt))}</span>
          </div>
          ${
            input.debtors.items.length === 0
              ? '<p class="muted">No hay clientes con saldo pendiente para el filtro seleccionado.</p>'
              : `
                <table>
                  <thead>
                    <tr>
                      <th>Cliente</th>
                      <th>Teléfono</th>
                      <th>Ruta / Zona</th>
                      <th class="num">Límite</th>
                      <th class="num">Saldo Pendiente</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${input.debtors.items
                      .map(
                        (d) => `
                      <tr>
                        <td><strong>${esc(d.name)}</strong></td>
                        <td>${esc(d.phone || '—')}</td>
                        <td>${esc(d.routes.length > 0 ? d.routes.map((r) => r.name).join(', ') : 'Sin ruta')}</td>
                        <td class="num">${esc(fmtARS(d.limit))}</td>
                        <td class="num neg"><strong>${esc(fmtARS(d.balance))}</strong></td>
                      </tr>
                    `,
                      )
                      .join('')}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colspan="4" class="num"><strong>TOTAL PENDIENTE DE COBRO</strong></td>
                      <td class="num neg"><strong>${esc(fmtARS(input.debtors.totalDebt))}</strong></td>
                    </tr>
                  </tfoot>
                </table>
              `
          }
        </section>
      `
      : '';

  win.document.write(`<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <title>Reporte de Estadísticas — ${esc(input.tenantName)}</title>
  <style>
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    body { font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; color: #0f172a; background: #fff; margin: 0; padding: 24px; font-size: 12px; line-height: 1.4; }
    .wrap { max-width: 820px; margin: 0 auto; }
    header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #4f46e5; padding-bottom: 12px; margin-bottom: 18px; gap: 12px; }
    header h1 { margin: 0; font-size: 20px; color: #0f172a; }
    header .sub { font-size: 11px; color: #64748b; margin-top: 2px; }
    header .meta { text-align: right; font-size: 11px; color: #475569; }
    .section { margin-bottom: 22px; break-inside: avoid; }
    h2 { font-size: 13.5px; text-transform: uppercase; letter-spacing: 0.04em; color: #4f46e5; border-bottom: 1px solid #e2e8f0; padding-bottom: 5px; margin: 0 0 12px 0; }
    .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 14px; }
    .kpi { border: 1px solid #e2e8f0; border-left: 4px solid #4f46e5; border-radius: 10px; padding: 10px 12px; background: #f8fafc; }
    .kpi-emerald { border-left-color: #059669; }
    .kpi-indigo { border-left-color: #4f46e5; }
    .kpi-sky { border-left-color: #0284c7; }
    .kpi-amber { border-left-color: #d97706; }
    .kpi-label { font-size: 10px; font-weight: 700; text-transform: uppercase; color: #64748b; }
    .kpi-val { font-size: 17px; font-weight: 800; color: #0f172a; margin-top: 3px; font-variant-numeric: tabular-nums; }
    .kpi-val.sm { font-size: 13px; line-height: 1.25; }
    .kpi-sub { font-size: 10px; color: #64748b; margin-top: 2px; }
    .chart-box { border: 1px solid #e2e8f0; border-radius: 12px; padding: 12px 14px; background: #ffffff; margin-bottom: 12px; break-inside: avoid; }
    .chart-title { font-size: 11px; font-weight: 700; color: #334155; margin-bottom: 8px; }
    .pills { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
    .pill { display: inline-block; padding: 3px 9px; border-radius: 999px; background: #f1f5f9; border: 1px solid #cbd5e1; font-size: 10.5px; font-weight: 600; color: #334155; }
    .pill-amber { background: #fef3c7; border-color: #f59e0b; color: #92400e; }
    table { width: 100%; border-collapse: collapse; margin-top: 6px; font-size: 11px; }
    th, td { border-bottom: 1px solid #e2e8f0; padding: 6px 8px; text-align: left; }
    th { background: #f8fafc; font-size: 10px; text-transform: uppercase; color: #475569; font-weight: 700; }
    tfoot td { background: #f8fafc; border-top: 2px solid #cbd5e1; }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .pos { color: #059669; }
    .neg { color: #b45309; }
    .muted { color: #64748b; font-size: 11px; font-style: italic; }
    footer { margin-top: 20px; padding-top: 8px; border-top: 1px solid #e2e8f0; display: flex; justify-content: space-between; font-size: 10px; color: #94a3b8; }
    .no-print { display: flex; justify-content: flex-end; gap: 8px; margin-bottom: 14px; }
    .btn { padding: 8px 14px; border-radius: 8px; border: none; font-size: 12px; font-weight: 700; cursor: pointer; background: #4f46e5; color: #fff; }
    @media print {
      @page { size: A4 portrait; margin: 11mm; }
      body { padding: 0; }
      .no-print { display: none !important; }
    }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="no-print">
      <button class="btn" onclick="window.print()">Imprimir / Guardar PDF</button>
    </div>
    <header>
      <div>
        <h1>${esc(input.tenantName)}</h1>
        <div class="sub">Reporte Ejecutivo de Estadísticas y Gestión</div>
      </div>
      <div class="meta">
        <div><strong>Emitido:</strong> ${esc(emittedAt)}</div>
        <div>Prisma POS</div>
      </div>
    </header>
    ${overviewHtml}
    ${productsHtml}
    ${profitabilityHtml}
    ${debtorsHtml}
    <footer>
      <span>${esc(input.tenantName)} · Reporte generado automáticamente</span>
      <span>${esc(emittedAt)}</span>
    </footer>
  </div>
  <script>window.onload = function () { setTimeout(function () { window.print(); }, 250); };</script>
</body>
</html>`);
  win.document.close();
  return true;
}
