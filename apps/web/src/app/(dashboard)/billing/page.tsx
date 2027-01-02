'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  FileText, CheckCircle2, Clock, AlertCircle, Loader2,
  RefreshCw, Receipt, ChevronLeft, ChevronRight, ChevronDown,
  Banknote, CreditCard, ArrowLeftRight, Send, X,
  Truck, FilePenLine, Printer, FileDown, Calculator, SlidersHorizontal, MessageCircle, Eye, ArrowLeft,
} from 'lucide-react';
import { toast } from 'sonner';
import { clsx } from 'clsx';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { MarqueeText } from '@/components/ui/MarqueeText';
import { useAuth } from '@/context/AuthContext';
import { useConnectivityStatus } from '@/hooks/useConnectivityStatus';
import { syncManager } from '@/lib/sync-manager';
import api from '@/lib/api';
import {
  resolveTicketSettings,
  saveInvoicePdfToFolder,
  openBrowserPrintInvoice,
  renderAfipQrSvg,
  buildInvoicePdfBlob,
  type PrintableInvoiceData,
} from '@/lib/ticket-printer';

const FiscalPositionPanel = dynamic(() => import('@/components/billing/FiscalPositionPanel'), { ssr: false });
const AccountantPackModal = dynamic(() => import('@/components/billing/AccountantPackModal'), { ssr: false });
const IvaDigitalExportModal = dynamic(() => import('@/components/billing/IvaDigitalExportModal'), { ssr: false });
const QuickProformaModal = dynamic(() => import('@/components/billing/QuickProformaModal'), { ssr: false });

// ── Types ─────────────────────────────────────────────────────────────────

interface SaleItem {
  id: string;
  quantity: number;
  unitPrice: string;
  subtotal: string;
  product: { name: string; unit?: string | null; ivaRate?: string | null; sellByPieceVariableWeight?: boolean };
}

function fmtInvoiceQtyUnit(it: SaleItem): string {
  const unitLabel = it.product?.sellByPieceVariableWeight
    ? (Number(it.quantity) === 1 ? 'pza' : 'pzas')
    : (it.product?.unit || 'u');
  return `${it.quantity} ${unitLabel}`;
}

interface SaleDocument {
  id:            string;
  docType:       string;
  invoiceNumber: number | null;
  recipientName: string | null;
  recipientDoc:  string | null;
  cae:           string | null;
  caeExpiry:     string | null;
  createdAt:     string;
}

interface Sale {
  id:            string;
  total:         string;
  discount:      string;
  paymentMethod: 'CASH' | 'CARD' | 'TRANSFER';
  notes:         string | null;
  cae:           string | null;
  caeExpiry:     string | null;
  invoiceNumber: number | null;
  invoiceStatus: string | null;
  docType:       string | null;
  recipientName: string | null;
  recipientDoc:  string | null;
  createdAt:     string;
  user:          { name: string; email: string };
  client?:       { name: string; phone: string | null } | null;
  linkedOrder?:  { id: string; orderNumber: number; status: string } | null;
  items:         SaleItem[];
  documents:     SaleDocument[];
}

type DocType      = 'REMITO' | 'MANUAL';
type AfipDocType  = 'AFIP_A' | 'AFIP_B' | 'AFIP_C';

interface AfipMeta {
  cuit:          string | null;
  puntoVenta:    number | null;
  configured?:   boolean;
  verified?:     boolean;
  production?:   boolean;
  taxCondition?: string | null;
}

interface SalesResponse {
  data:     Sale[];
  meta:     { total: number; page: number; limit: number; pages: number };
  afipMeta: AfipMeta;
}

// ── Helpers ───────────────────────────────────────────────────────────────

const fmt = (n: number | string) =>
  new Intl.NumberFormat('es-AR', {
    style: 'currency', currency: 'ARS', maximumFractionDigits: 0,
  }).format(Number(n));

function formatDate(iso: string) {
  return new Intl.DateTimeFormat('es-AR', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  }).format(new Date(iso));
}

const PAYMENT_ICON = {
  CASH:     Banknote,
  CARD:     CreditCard,
  TRANSFER: ArrowLeftRight,
} as const;

const PAYMENT_LABEL = {
  CASH:     'Efectivo',
  CARD:     'Tarjeta',
  TRANSFER: 'Transferencia',
} as const;

function isValidArgentineCuitClient(raw: string): boolean {
  const digits = raw.replace(/\D/g, '');
  if (digits.length !== 11) return false;
  const weights = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  let sum = 0;
  for (let i = 0; i < 10; i++) sum += Number(digits[i]) * weights[i];
  const mod = 11 - (sum % 11);
  const check = mod === 11 ? 0 : mod === 10 ? 9 : mod;
  return check === Number(digits[10]);
}

// ── PDF print helpers ───────────────────────────────────────────────────────────

function fmtNum(n: number | string): string {
  return new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(n));
}

function printArcaDoc(
  sale: Sale,
  doc: SaleDocument,
  tenantName: string,
  tenantAddress: string | null | undefined,
  tenantPhone: string | null | undefined,
  meta: AfipMeta | null,
) {
  const w = window.open('', '_blank', 'width=860,height=1100');
  if (!w) { toast.error('Habilitá las ventanas emergentes para imprimir.'); return; }

  const docMap: Record<string, { letter: string; cod: string; title: string; tipoCmp: number; isC: boolean; isA: boolean; isB: boolean }> = {
    AFIP_A: { letter: 'A', cod: '01', title: 'FACTURA',         tipoCmp: 1,  isC: false, isA: true,  isB: false },
    AFIP_B: { letter: 'B', cod: '06', title: 'FACTURA',         tipoCmp: 6,  isC: false, isA: false, isB: true  },
    AFIP_C: { letter: 'C', cod: '11', title: 'FACTURA',         tipoCmp: 11, isC: true,  isA: false, isB: false },
    NC_A:   { letter: 'A', cod: '03', title: 'NOTA DE CRÉDITO', tipoCmp: 3,  isC: false, isA: true,  isB: false },
    NC_B:   { letter: 'B', cod: '08', title: 'NOTA DE CRÉDITO', tipoCmp: 8,  isC: false, isA: false, isB: true  },
    NC_C:   { letter: 'C', cod: '13', title: 'NOTA DE CRÉDITO', tipoCmp: 13, isC: true,  isA: false, isB: false },
  };
  const info       = docMap[doc.docType] ?? docMap.AFIP_C;
  const letter     = info.letter;
  const codNum     = info.cod;
  const ptoFmt     = String(meta?.puntoVenta ?? 1).padStart(4, '0');
  const numFmt     = `${ptoFmt}-${String(doc.invoiceNumber ?? 1).padStart(8, '0')}`;
  const fecha      = new Intl.DateTimeFormat('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(doc.createdAt || sale.createdAt));
  const rawCuit    = meta?.cuit ?? '';
  const cuitFmt    = rawCuit.match(/^(\d{2})(\d{8})(\d{1})$/) ? rawCuit.replace(/(\d{2})(\d{8})(\d{1})/, '$1-$2-$3') : rawCuit;
  const expiry     = doc.caeExpiry ? new Intl.DateTimeFormat('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(doc.caeExpiry)) : '—';
  const subtotal   = sale.items.reduce((s, i) => s + Number(i.subtotal), 0);
  const descuento  = Number(sale.discount);
  const totalNum   = Number(sale.total);
  const rateToPct = (r?: string | null) =>
    r === 'IVA_105' ? 10.5 : r === 'IVA_27' ? 27 : r === 'IVA_0' ? 0 : 21;
  const itemsScale = subtotal > 0 ? totalNum / subtotal : 1;
  let netoReal = 0;
  let ivaReal = 0;
  if (info.isC) {
    netoReal = totalNum;
    ivaReal = 0;
  } else if (sale.items.length > 0) {
    for (const it of sale.items) {
      const pct = rateToPct(it.product?.ivaRate);
      const lineGross = Number(it.subtotal) * itemsScale;
      const lineNet = pct > 0 ? lineGross / (1 + pct / 100) : lineGross;
      netoReal += lineNet;
      ivaReal += lineGross - lineNet;
    }
  } else {
    netoReal = totalNum / 1.21;
    ivaReal = totalNum - netoReal;
  }
  const neto21     = Math.round(netoReal * 100) / 100;
  const iva21      = Math.round(ivaReal * 100) / 100;
  const emisorIVA  = info.isC ? 'Responsable Monotributo' : 'IVA Responsable Inscripto';
  const receptIVA  = info.isA ? 'IVA Responsable Inscripto' : 'Consumidor Final';
  const condVenta  = PAYMENT_LABEL[sale.paymentMethod] ?? 'Contado';

  // QR ARCA oficial (RG AFIP 4892) — generado 100% localmente en SVG con fecha de Argentina
  const escHtml = (s: string) =>
    String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  let qrHtml = `<div style="width:92px;height:92px;border:1px dashed #bbb;display:flex;align-items:center;justify-content:center;font-size:8px;color:#888;text-align:center">QR ARCA<br>(SIMULACIÓN)</div>`;
  if (rawCuit && doc.cae && meta?.puntoVenta) {
    const cleanRecDoc = doc.recipientDoc ? parseInt(doc.recipientDoc.replace(/\D/g, ''), 10) : 0;
    const arDateParts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Argentina/Buenos_Aires',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date(doc.createdAt || sale.createdAt));
    const arFecha = `${arDateParts.find((p) => p.type === 'year')?.value}-${arDateParts.find((p) => p.type === 'month')?.value}-${arDateParts.find((p) => p.type === 'day')?.value}`;
    const qrPayload: Record<string, unknown> = {
      ver: 1,
      fecha: arFecha,
      cuit: parseInt(rawCuit, 10),
      ptoVta: meta.puntoVenta,
      tipoCmp: info.tipoCmp,
      nroCmp: doc.invoiceNumber ?? 1,
      importe: Number(totalNum.toFixed(2)),
      moneda: 'PES',
      ctz: 1,
      tipoCodAut: 'E',
      codAut: parseInt(doc.cae, 10),
    };
    if (cleanRecDoc > 0) {
      qrPayload.tipoDocRec = String(cleanRecDoc).length === 11 ? 80 : 96;
      qrPayload.nroDocRec  = cleanRecDoc;
    }
    const arcaUrl  = `https://www.afip.gob.ar/fe/qr/?p=${btoa(JSON.stringify(qrPayload))}`;
    qrHtml = renderAfipQrSvg(arcaUrl, 92);
  }

  const rows = sale.items.map((it, idx) => `
    <tr>
      <td style="text-align:center;padding:4px 6px;border-bottom:1px solid #e0e0e0;font-size:10px">${escHtml((it as {product:{sku?:string}}).product?.sku ?? String(1001 + idx))}</td>
      <td style="padding:4px 6px;border-bottom:1px solid #e0e0e0;font-size:10px">${escHtml(it.product.name)}</td>
      <td style="text-align:right;padding:4px 6px;border-bottom:1px solid #e0e0e0;font-size:10px;white-space:nowrap">${escHtml(fmtInvoiceQtyUnit(it))}</td>
      <td style="text-align:right;padding:4px 6px;border-bottom:1px solid #e0e0e0;font-size:10px">${fmtNum(it.unitPrice)}</td>
      <td style="text-align:right;padding:4px 6px;border-bottom:1px solid #e0e0e0;font-size:10px;font-weight:600">${fmtNum(it.subtotal)}</td>
    </tr>`).join('');

  w.document.write(`<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8">
<title>Factura ${letter} ${numFmt}</title>
<style>
*{margin:0;padding:0;box-sizing:border-box}
body{font-family:Arial,Helvetica,sans-serif;font-size:11px;color:#000;background:#fff;padding:16px;width:100%;max-width:210mm;margin:0 auto}
@media print{@page{size:A4 portrait;margin:8mm;}body{padding:0;max-width:100%;width:100%;}}
.outer{border:1px solid #000}
.hdr{display:grid;grid-template-columns:1fr 96px 1fr;border-bottom:1px solid #000}
.hl{padding:12px 14px;border-right:1px solid #000}
.hc{padding:10px 8px;display:flex;flex-direction:column;align-items:center;justify-content:center;border-right:1px solid #000}
.hr{padding:12px 14px}
.coname{font-size:15px;font-weight:900;margin-bottom:5px}
.ltrbox{border:2px solid #000;padding:2px 16px;text-align:center;margin-bottom:3px}
.bigL{font-size:52px;font-weight:900;line-height:1}
.codL{font-size:8px;font-weight:bold;letter-spacing:.3px}
.origL{font-size:9px;font-weight:bold;text-transform:uppercase;margin-top:3px}
.doctitle{font-size:22px;font-weight:900;letter-spacing:1px;margin-bottom:3px}
.docnum{font-size:13px;font-weight:bold;margin-bottom:8px;letter-spacing:.5px}
.kv{font-size:10px;margin-bottom:2px}
.kv b{font-weight:bold}
.client{border-top:1px solid #000;padding:7px 14px;display:grid;grid-template-columns:1fr 1fr;gap:3px 20px}
.cf{font-size:10px;margin-bottom:1px}
.cf b{font-weight:bold}
.items{border-top:1px solid #000;min-height:220px}
.items table{width:100%;border-collapse:collapse}
.items th{padding:5px 6px;font-size:10px;font-weight:bold;text-transform:uppercase;border-bottom:2px solid #000;border-top:1px solid #ccc;background:#f5f5f5;letter-spacing:.3px}
.items th:first-child{text-align:center;width:60px}
.items th:nth-child(3),.items th:nth-child(4),.items th:last-child{text-align:right}
.totals{border-top:1px solid #000;padding:10px 14px;display:flex;flex-direction:column;align-items:flex-end;gap:3px}
.trow{display:flex;gap:50px;font-size:11px}
.trow span:last-child{min-width:100px;text-align:right;font-family:monospace}
.trow.grand{font-size:15px;font-weight:900;border-top:1px solid #000;padding-top:6px;margin-top:4px}
.footer{border-top:1px solid #000;display:grid;grid-template-columns:auto 1fr auto;gap:12px;align-items:center;padding:10px 14px}
.arcaname{font-size:15px;font-weight:900;letter-spacing:2px}
.arcasub{font-size:7.5px;text-transform:uppercase;letter-spacing:.5px;color:#444;margin-top:1px}
.authlabel{font-size:10px;font-weight:bold;margin-top:5px}
.legal{font-size:8px;color:#666;margin-top:3px;line-height:1.35;max-width:320px}
.caeblock{text-align:right;font-size:10px;line-height:1.7}
.caenum{font-size:13px;font-weight:900;font-family:monospace;letter-spacing:.5px}
@media print{@page{margin:8mm}body{padding:0}}
</style></head><body>
<div class="outer">
  <div class="hdr">
    <div class="hl">
      <div class="coname">${escHtml(tenantName.toUpperCase())}</div>
      ${tenantAddress ? `<div style="font-size:10px;margin-bottom:2px">${escHtml(tenantAddress)}</div>` : ''}
      ${tenantPhone   ? `<div style="font-size:10px;margin-bottom:4px">${escHtml(tenantPhone)}</div>` : ''}
      <div style="font-size:10px"><b>${escHtml(emisorIVA)}</b></div>
    </div>
    <div class="hc">
      <div class="ltrbox"><div class="bigL">${escHtml(letter)}</div><div class="codL">CÓD. ${escHtml(codNum)}</div></div>
      <div class="origL">ORIGINAL</div>
    </div>
    <div class="hr">
      <div class="doctitle">${escHtml(info.title)}</div>
      <div class="docnum">${escHtml(numFmt)}</div>
      <div class="kv">Fecha de Emisión: <b>${escHtml(fecha)}</b></div>
      ${cuitFmt ? `<div class="kv">CUIT: <b>${escHtml(cuitFmt)}</b></div>` : ''}
      ${cuitFmt ? `<div class="kv">Ingresos Brutos: <b>${escHtml(cuitFmt)}</b></div>` : ''}
    </div>
  </div>
  <div class="client">
    <div class="cf"><b>Razón Social / Nombre:</b> ${escHtml(doc.recipientName ?? 'Consumidor Final')}</div>
    <div class="cf"><b>CUIT / DNI:</b> ${escHtml(doc.recipientDoc ?? '—')}</div>
    <div class="cf"><b>Cond. frente al IVA:</b> ${escHtml(receptIVA)}</div>
    <div class="cf"><b>Cond. de Venta:</b> ${escHtml(condVenta)}</div>
  </div>
  <div class="items">
    <table>
      <thead><tr>
        <th>Código</th><th>Descripción</th>
        <th style="text-align:right;width:65px">Cantidad</th>
        <th style="text-align:right;width:90px">P. Unitario</th>
        <th style="text-align:right;width:90px">Importe</th>
      </tr></thead>
      <tbody>${rows}</tbody>
    </table>
  </div>
  <div class="totals">
    ${info.isA ? `
      <div class="trow"><span>Importe Neto Gravado: $</span><span>${fmtNum(neto21)}</span></div>
      <div class="trow"><span>IVA Liquidado: $</span><span>${fmtNum(iva21)}</span></div>
    ` : `
      <div class="trow"><span>Subtotal: $</span><span>${fmtNum(subtotal)}</span></div>
      <div class="trow"><span>Dto./Recargo: $</span><span>${descuento > 0 ? `-${fmtNum(descuento)}` : '0,00'}</span></div>
    `}
    <div class="trow grand"><span>Total: $</span><span>${fmtNum(totalNum)}</span></div>
  </div>
  ${info.isB ? `
  <div style="border-top:1px solid #000;padding:7px 14px;background:#fafafa;font-size:9.5px;display:flex;justify-content:space-between;align-items:center">
    <div><b>Régimen de Transparencia Fiscal al Consumidor (Ley 27.743)</b></div>
    <div style="font-family:monospace">IVA Contenido: <b>$${fmtNum(iva21)}</b> &nbsp;|&nbsp; Otros Imp. Nac. Indirectos: <b>$0,00</b></div>
  </div>` : ''}
  <div class="footer">
    <div>${qrHtml}</div>
    <div>
      <div class="arcaname">ARCA</div>
      <div class="arcasub">Agencia de Recaudación y Control Aduanero</div>
      <div class="authlabel">Comprobante Autorizado</div>
      <div class="legal">Esta Administración Federal no se responsabiliza por los datos ingresados en el detalle de la operación</div>
    </div>
    <div class="caeblock">
      <div>CAE N°: <span class="caenum">${escHtml(doc.cae ?? '—')}</span></div>
      <div>Fecha de Vto. de CAE: <b>${escHtml(expiry)}</b></div>
    </div>
  </div>
</div>
<script>window.onload=function(){window.print();};<\/script>
</body></html>`);
  w.document.close();
}

function buildDocWindow(sale: Sale, tenantName: string, docLabel: string, docNum: string, extraInfo?: string) {
  const w = window.open('', '_blank', 'width=680,height=900');
  if (!w) { toast.error('Habilitá las ventanas emergentes para imprimir.'); return; }
  const esc = (s: string) =>
    String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const rows = sale.items.map((it) => `
    <tr>
      <td style="padding:4px 0;border-bottom:1px dashed #ccc;">${esc(it.product.name)}</td>
      <td style="text-align:center;padding:4px 8px;border-bottom:1px dashed #ccc;white-space:nowrap;">${esc(fmtInvoiceQtyUnit(it))}</td>
      <td style="text-align:right;padding:4px 0;border-bottom:1px dashed #ccc;">${fmt(it.unitPrice)}</td>
      <td style="text-align:right;padding:4px 0;border-bottom:1px dashed #ccc;font-weight:600">${fmt(it.subtotal)}</td>
    </tr>`).join('');
  w.document.write(`<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><title>${esc(docLabel)} ${esc(docNum)}</title>
<style>*{margin:0;padding:0;box-sizing:border-box}body{font-family:Arial,sans-serif;font-size:12px;color:#111;background:#fff;padding:32px;max-width:600px;margin:0 auto}
h1{font-size:20px;font-weight:800}.label{color:#666;font-size:10px;text-transform:uppercase;letter-spacing:.5px}
.divider{border:none;border-top:1px solid #ccc;margin:12px 0}.divider-thick{border-top:2px solid #111;margin:12px 0}
table{width:100%;border-collapse:collapse;font-size:12px}th{text-align:left;font-size:10px;text-transform:uppercase;color:#666;padding:4px 0;border-bottom:2px solid #111}
th:nth-child(2){text-align:center}th:nth-child(3),th:last-child{text-align:right}
.watermark{text-align:center;font-size:9px;color:#bbb;margin-top:20px}
@media print{button{display:none!important}body{padding:16px}}</style></head><body>
<div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:16px">
  <div><h1>${esc(tenantName.toUpperCase())}</h1></div>
  <div style="text-align:right;border:2px solid #111;padding:8px 16px;min-width:120px">
    <div class="label">Tipo</div>
    <div style="font-size:22px;font-weight:900">${docLabel}</div>
    <div class="label">N° ${docNum}</div>
  </div>
</div>
<hr class="divider-thick">
<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:12px">
  <div><span class="label">Fecha:</span> ${formatDate(sale.createdAt)}</div>
  <div><span class="label">Emisor:</span> ${sale.user.name}</div>
  ${sale.recipientName ? `<div><span class="label">Destinatario:</span> ${sale.recipientName}</div>` : ''}
  ${sale.recipientDoc  ? `<div><span class="label">CUIT/DNI:</span> ${sale.recipientDoc}</div>` : ''}
  ${extraInfo          ? `<div style="grid-column:1/-1">${extraInfo}</div>` : ''}
</div>
<hr class="divider">
<table><thead><tr><th>Descripción</th><th>Cant.</th><th>P. Unit.</th><th>Subtotal</th></tr></thead>
<tbody>${rows}</tbody></table>
<hr class="divider">
${Number(sale.discount)>0?`<div style="text-align:right;color:#c00">Descuento: -${fmt(sale.discount)}</div>`:''}
<div style="text-align:right;font-size:16px;font-weight:800;margin-top:4px">TOTAL: ${fmt(sale.total)}</div>
<div style="text-align:right;font-size:10px;color:#666">Método de pago: ${{ CASH:'Efectivo', CARD:'Tarjeta', TRANSFER:'Transferencia' }[sale.paymentMethod]}</div>
<hr class="divider-thick">
<div class="watermark">Documento interno — No válido como factura fiscal — Prisma POS</div>
<script>window.onload=function(){window.print();}<\/script></body></html>`);
  w.document.close();
}

function printDoc(sale: Sale, doc: SaleDocument, tenantName: string) {
  const num = String(doc.invoiceNumber ?? 0).padStart(8, '0');
  const overrides = {
    ...sale,
    recipientName: doc.recipientName ?? sale.recipientName,
    recipientDoc:  doc.recipientDoc  ?? sale.recipientDoc,
  };
  if (doc.docType === 'REMITO') {
    buildDocWindow(overrides, tenantName, 'REMITO', num, '<span style="color:#c00;font-size:10px">Solo comprobante de entrega — No habilita crédito fiscal</span>');
  } else if (doc.docType === 'MANUAL') {
    buildDocWindow(overrides, tenantName, 'FACTURA', num, '<span style="color:#c00;font-size:10px">Factura interna — No emitida por AFIP/ARCA</span>');
  } else if (doc.docType === 'AFIP_B' || doc.docType === 'AFIP_C') {
    printArcaDoc(overrides, doc, tenantName, undefined, undefined, null);
  }
}

// ════════════════════════════════════════════════════════════════════════════
//  Component
// ════════════════════════════════════════════════════════════════════════════

export default function BillingPage() {
  const { subscription, tenant, patchTenantLocal } = useAuth();
  const { isOnline, pendingInvoices } = useConnectivityStatus();
  const [billingTab, setBillingTab] = useState<'docs' | 'fiscal' | 'config'>('docs');
  const [accountantModal, setAccountantModal] = useState<'pack' | 'manual' | null>(null);
  const [paperSize, setPaperSize] = useState<'58mm' | '80mm' | 'A4'>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('sm_billing_paper_size');
      if (saved === '58mm' || saved === '80mm' || saved === 'A4') return saved;
    }
    return resolveTicketSettings(tenant).paperSize;
  });

  useEffect(() => {
    if (typeof window !== 'undefined' && localStorage.getItem('sm_billing_paper_size')) return;
    setPaperSize(resolveTicketSettings(tenant).paperSize);
  }, [tenant]);

  const handleChangePaperSize = async (next: string) => {
    if (next !== '58mm' && next !== '80mm' && next !== 'A4') return;
    setPaperSize(next);
    try {
      localStorage.setItem('sm_billing_paper_size', next);
    } catch { /* ignore */ }
    patchTenantLocal({ ticketPaperSize: next });
    try {
      await api.patch('/auth/tenant', { ticketPaperSize: next });
      const label = next === 'A4' ? 'Hoja A4' : next === '80mm' ? 'Térmica 80mm' : 'Térmica 58mm';
      toast.success(`Formato de hoja por defecto: ${label}`);
    } catch {
      /* guardado local en este equipo igualmente */
    }
  };

  const handlePrintSampleInvoice = (kind: 'AFIP_C' | 'REMITO' | 'PROFORMA') => {
    const sampleSale: Sale = {
      id: 'PRUEBA0001',
      total: '24500',
      discount: '0',
      paymentMethod: 'TRANSFER',
      notes: 'Comprobante de prueba sin validez fiscal',
      cae: null,
      caeExpiry: null,
      invoiceNumber: 999999,
      invoiceStatus: null,
      docType: kind,
      createdAt: new Date().toISOString(),
      user: { name: 'Operador', email: '' },
      recipientName: 'Cliente de Prueba SRL',
      recipientDoc: '30-71234567-8',
      items: [
        { id: '1', quantity: 2, unitPrice: '8500', subtotal: '17000', product: { name: 'Producto de Prueba A' } },
        { id: '2', quantity: 1, unitPrice: '7500', subtotal: '7500', product: { name: 'Producto de Prueba B' } },
      ],
      documents: [],
    };
    if (kind === 'REMITO') {
      const sampleDoc: SaleDocument = {
        id: 'sample-remito',
        docType: 'REMITO',
        invoiceNumber: 999999,
        cae: null,
        caeExpiry: null,
        recipientName: 'Cliente de Prueba SRL',
        recipientDoc: '30-71234567-8',
        createdAt: new Date().toISOString(),
      };
      printDoc(sampleSale, sampleDoc, tenant?.name ?? 'Mi Comercio');
      toast.info('Vista previa de Remito de prueba abierta (no se guardó ni envió a ARCA)');
      return;
    }
    if (kind === 'PROFORMA') {
      const cfg = resolveTicketSettings(tenant);
      const sampleProforma: PrintableInvoiceData = {
        documentId: 'sample-proforma',
        invoiceType: 'PROFORMA',
        docNumber: 'PF-0001',
        storeName: tenant?.name ?? 'Mi Comercio',
        storeAddress: tenant?.address ?? null,
        storePhone: tenant?.phone ?? null,
        emitterCuit: afipMeta.cuit ?? null,
        puntoVenta: afipMeta.puntoVenta ?? null,
        dateLabel: new Date().toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }),
        createdAt: new Date().toISOString(),
        recipientName: 'Cliente de Prueba SRL',
        recipientDoc: '30-71234567-8',
        paymentMethodLabel: 'Transferencia',
        items: [
          { name: 'Producto de Prueba A', qty: 2, unitPrice: 8500, subtotal: 17000 },
          { name: 'Producto de Prueba B', qty: 1, unitPrice: 7500, subtotal: 7500 },
        ],
        total: 24500,
        cae: null,
        caeExpiry: null,
        afipQrUrl: null,
        simulated: true,
      };
      const pdfBlob = buildInvoicePdfBlob(sampleProforma, cfg);
      const pdfUrl = URL.createObjectURL(pdfBlob);
      const opened = window.open(pdfUrl, '_blank', 'noopener,noreferrer');
      if (!opened) {
        const a = document.createElement('a');
        a.href = pdfUrl;
        a.download = `muestra-proforma-${cfg.paperSize}.pdf`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      }
      setTimeout(() => URL.revokeObjectURL(pdfUrl), 60_000);
      toast.info(`PDF de Proforma de muestra generado en tamaño exacto ${cfg.paperSize} (sin validez fiscal)`);
      return;
    }
    const sampleQrPayload = {
      ver: 1,
      fecha: new Date().toLocaleDateString('en-CA'),
      cuit: Number((afipMeta.cuit || '20404960459').replace(/\D/g, '')) || 20404960459,
      ptoVta: afipMeta.puntoVenta || 1,
      tipoCmp: 11,
      nroCmp: 999999,
      importe: 24500,
      moneda: 'PES',
      ctz: 1,
      tipoDocRec: 80,
      nroDocRec: 30712345678,
      tipoCodAut: 'E',
      codAut: 74123456789012,
    };
    const sampleQrUrl = `https://www.afip.gob.ar/fe/qr/?p=${btoa(JSON.stringify(sampleQrPayload))}`;
    const sampleType: AfipDocType = afipMeta.taxCondition === 'RESPONSABLE_INSCRIPTO' ? 'AFIP_B' : 'AFIP_C';
    const sampleDoc: SaleDocument & { qrUrl?: string | null } = {
      id: 'sample-arca',
      docType: sampleType,
      invoiceNumber: 999999,
      cae: '74123456789012',
      caeExpiry: new Date(Date.now() + 10 * 86_400_000).toISOString(),
      recipientName: 'Cliente de Prueba SRL',
      recipientDoc: '30-71234567-8',
      createdAt: new Date().toISOString(),
      qrUrl: sampleQrUrl,
    };
    const cfg = resolveTicketSettings(tenant);
    const pdfBlob = buildInvoicePdfBlob(buildPrintableInvoice(sampleSale, sampleDoc, afipMeta, true), cfg);
    const pdfUrl = URL.createObjectURL(pdfBlob);
    const opened = window.open(pdfUrl, '_blank', 'noopener,noreferrer');
    if (!opened) {
      const a = document.createElement('a');
      a.href = pdfUrl;
      a.download = `muestra-factura-${cfg.paperSize}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }
    setTimeout(() => URL.revokeObjectURL(pdfUrl), 60_000);
    toast.info(`PDF de muestra generado en tamaño exacto ${cfg.paperSize} (sin validez fiscal)`);
  };
  const [billingFilter, setBillingFilter] = useState<'all' | 'issued' | 'pending-arca' | 'unbilled'>('all');
  const [ivaExportOpen, setIvaExportOpen] = useState(false);
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false);
  const [paperSubmenuOpen, setPaperSubmenuOpen] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const f = new URLSearchParams(window.location.search).get('filter');
    if (f === 'pending-arca' || f === 'issued' || f === 'unbilled') {
      setBillingFilter(f);
    }
  }, []);

  // ── Remote data ───────────────────────────────────────────────────────
  const [result,    setResult]    = useState<SalesResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [page,      setPage]      = useState(1);
  const router = useRouter();
  const [afipPreviewMode, setAfipPreviewMode] = useState(false);
  const [selectedUnbilledIds, setSelectedUnbilledIds] = useState<string[]>([]);
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [batchRows, setBatchRows] = useState<Array<{
    sale: Sale;
    invoiceType: AfipDocType;
    condicionIva: string;
    docType: string;
    docNumber: string;
    recipientName: string;
    status: 'idle' | 'emitting' | 'ok' | 'error';
    error?: string;
  }>>([]);
  const [batchRunning, setBatchRunning] = useState(false);
  const [afipMeta,  setAfipMeta]  = useState<AfipMeta>({ cuit: null, puntoVenta: null, configured: false, verified: false, production: false, taxCondition: null });

  // ── Doc modal (REMITO / MANUAL) ─────────────────────────────────────────
  const [docModal,       setDocModal]       = useState<{ sale: Sale; type: DocType } | null>(null);
  const [recipientName,  setRecipientName]  = useState('');
  const [recipientDoc,   setRecipientDoc]   = useState('');
  const [docRecipientDocType, setDocRecipientDocType] = useState<string>('99');
  const [docCondicionIva, setDocCondicionIva] = useState<string>('5');
  const [docRecipientAddress, setDocRecipientAddress] = useState('');
  const [docNotes, setDocNotes] = useState('');
  const [docSaving,      setDocSaving]      = useState(false);

  // ── AFIP emit modal ─────────────────────────────────────────────────────
  const [afipModal,         setAfipModal]         = useState<{ sale: Sale } | null>(null);
  const [emittingSaleIds,   setEmittingSaleIds]   = useState<Record<string, boolean>>({});
  const [emittingNcId,      setEmittingNcId]      = useState<string | null>(null);
  const [focusedSaleId,     setFocusedSaleId]     = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sp = new URLSearchParams(window.location.search);
    const sId = sp.get('saleId');
    if (sId) setFocusedSaleId(sId);
  }, []);
  const [afipInvoiceType,   setAfipInvoiceType]   = useState<AfipDocType>('AFIP_C');
  const [afipRecipientName, setAfipRecipientName] = useState('');
  const [afipRecipientDoc,  setAfipRecipientDoc]  = useState('');
  const [afipRecipientDocType, setAfipRecipientDocType] = useState<string>('99');
  const [afipCondicionIva, setAfipCondicionIva] = useState<string>('5');
  const [afipRecipientAddress, setAfipRecipientAddress] = useState('');
  const [afipSaving,        setAfipSaving]        = useState(false);

  // ── WhatsApp send modal ─────────────────────────────────────────────────
  const [waModal,   setWaModal]   = useState<{ sale: Sale; doc: SaleDocument } | null>(null);
  const [waPhone,   setWaPhone]   = useState('');
  const [waSending, setWaSending] = useState(false);

  // ── Proforma modal (desde venta o nueva) ────────────────────────────────
  const [proformaOpen, setProformaOpen] = useState(false);
  const [proformaSale, setProformaSale] = useState<Sale | null>(null);

  // ── Load sales ────────────────────────────────────────────────────────
  const load = useCallback(async (p = page) => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const { data } = await api.get<SalesResponse>(`/billing/sales?page=${p}&limit=15`);
      setResult(data);
      if (data.afipMeta) setAfipMeta(data.afipMeta);
    } catch {
      setLoadError('No se pudo cargar el historial de ventas.');
    } finally {
      setIsLoading(false);
    }
  }, [page]);

  useEffect(() => { load(page); }, [page]); // eslint-disable-line react-hooks/exhaustive-deps

  const buildPrintableInvoice = (
    sale: Sale,
    doc: SaleDocument & { qrUrl?: string | null },
    meta?: AfipMeta | null,
    simulated = false,
  ): PrintableInvoiceData => {
    const pvStr = String(meta?.puntoVenta ?? 1).padStart(4, '0');
    const numStr = String(doc.invoiceNumber ?? 0).padStart(8, '0');
    const pmLabel =
      sale.paymentMethod === 'CASH'
        ? 'Efectivo'
        : sale.paymentMethod === 'CARD'
          ? 'Tarjeta'
          : 'Transferencia';
    return {
      documentId: doc.id,
      invoiceType: doc.docType,
      docNumber: `${pvStr}-${numStr}`,
      storeName: tenant?.name ?? 'Mi Comercio',
      storeAddress: tenant?.address ?? null,
      storePhone: tenant?.phone ?? null,
      emitterCuit: meta?.cuit ?? null,
      puntoVenta: meta?.puntoVenta ?? 1,
      dateLabel: new Date(doc.createdAt).toLocaleString('es-AR'),
      createdAt: doc.createdAt,
      recipientName: doc.recipientName ?? 'Consumidor Final',
      recipientDoc: doc.recipientDoc ?? null,
      paymentMethodLabel: pmLabel,
      items: (sale.items ?? []).map((it) => ({
        name: it.product?.name ?? 'Producto',
        qty: it.quantity,
        unitPrice: Number(it.unitPrice),
        subtotal: Number(it.subtotal),
      })),
      total: Number(sale.total),
      cae: doc.cae ?? null,
      caeExpiry: doc.caeExpiry ? new Date(doc.caeExpiry).toLocaleDateString('es-AR') : null,
      afipQrUrl: doc.qrUrl ?? null,
      simulated,
    };
  };

  const handlePrintArcaRespectingPaper = (
    sale: Sale,
    doc: SaleDocument & { qrUrl?: string | null },
    meta?: AfipMeta | null,
    simulated = false,
  ) => {
    const cfg = { ...resolveTicketSettings(tenant), paperSize };
    if (cfg.paperSize === '58mm' || cfg.paperSize === '80mm') {
      openBrowserPrintInvoice(buildPrintableInvoice(sale, doc, meta, simulated), cfg);
    } else {
      printArcaDoc(sale, doc, tenant?.name ?? 'Mi Comercio', tenant?.address, tenant?.phone, meta ?? afipMeta);
    }
  };

  // ── Emit AFIP invoice ──────────────────────────────────────────────────
  const handleEmitAfip = async (postAction: 'none' | 'print' | 'whatsapp' = 'none') => {
    if (!afipModal) return;
    const targetSale = afipModal.sale;
    const alreadyHasArca = Boolean(
      targetSale.cae ||
      targetSale.invoiceStatus === 'ISSUED' ||
      (targetSale.documents ?? []).some((d) => d.docType === 'AFIP_A' || d.docType === 'AFIP_B' || d.docType === 'AFIP_C'),
    );
    if (alreadyHasArca) {
      toast.error('Esta venta ya fue facturada en ARCA. No se puede emitir una segunda factura.');
      setAfipModal(null);
      return;
    }
    const cleanDoc = afipRecipientDoc.replace(/\D/g, '');
    if (afipInvoiceType === 'AFIP_A' || afipRecipientDocType === '80') {
      if (!cleanDoc || !isValidArgentineCuitClient(cleanDoc)) {
        toast.error('El CUIT ingresado no es válido (verificá los 11 dígitos y el dígito verificador).');
        return;
      }
    }
    setAfipSaving(true);
    setEmittingSaleIds((prev) => ({ ...prev, [targetSale.id]: true }));
    try {
      const resp = await api.post<
        (Sale & { newDocument?: SaleDocument & { qrUrl?: string | null }; simulated?: boolean; afipMeta?: AfipMeta }) & {
          queued?: boolean;
          message?: string;
        }
      >(
        `/billing/emit/${targetSale.id}`,
        {
          invoiceType:          afipInvoiceType,
          recipientName:        afipRecipientName || undefined,
          recipientDoc:         afipRecipientDoc  || undefined,
          recipientDocType:     Number(afipRecipientDocType),
          condicionIvaReceptor: Number(afipCondicionIva),
          recipientAddress:     afipRecipientAddress.trim() || undefined,
        },
      );
      const updated = resp.data;
      if (resp.status === 202 || updated.queued || !updated.newDocument) {
        toast.info(updated.message || 'Factura encolada para reintento automático en ARCA.');
        setAfipModal(null);
        await load(page);
        return;
      }
      const newDoc = updated.newDocument;
      const meta = updated.afipMeta ?? afipMeta;
      if (updated.afipMeta) setAfipMeta(updated.afipMeta);
      setResult((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          data: prev.data.map((s) =>
            s.id === targetSale.id
              ? { ...s, ...updated, documents: [...(s.documents ?? []), newDoc] }
              : s
          ),
        };
      });
      const label = afipInvoiceType === 'AFIP_B' ? 'Factura B' : afipInvoiceType === 'AFIP_A' ? 'Factura A' : 'Factura C';
      const mergedSale = { ...targetSale, ...updated };
      const cfg = resolveTicketSettings(tenant);
      if (cfg.autoSavePdf || cfg.folderName) {
        const pdfRes = await saveInvoicePdfToFolder(buildPrintableInvoice(mergedSale, newDoc, meta, Boolean(updated.simulated)), cfg).catch(() => null);
        if (pdfRes?.ok && pdfRes.mode === 'folder') {
          toast.success(`${label} emitida · PDF guardado en /${cfg.folderName}/${pdfRes.relativePath}`);
        } else {
          toast.success(
            updated.simulated
              ? `${label} emitida en modo simulación — CAE ficticio`
              : `${label} emitida y registrada en ARCA correctamente`,
          );
        }
      } else if (updated.simulated) {
        toast.success(`${label} emitida en modo simulación — CAE ficticio (configurá ARCA para emitir real)`);
      } else {
        toast.success(`${label} emitida y registrada en ARCA correctamente`);
      }
      setAfipModal(null);
      if (postAction === 'print') {
        handlePrintArcaRespectingPaper(mergedSale, newDoc, meta, Boolean(updated.simulated));
      } else if (postAction === 'whatsapp') {
        const phone = mergedSale.client?.phone?.trim() ?? '';
        if (phone.replace(/\D/g, '').length >= 6) {
          void sendWhatsAppDocInternal(mergedSale, newDoc, phone, false);
        } else {
          openWaModal(mergedSale, newDoc);
        }
      }
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'Error al emitir';
      toast.error(msg);
    } finally {
      setAfipSaving(false);
      setEmittingSaleIds((prev) => {
        const next = { ...prev };
        delete next[targetSale.id];
        return next;
      });
    }
  };

  const handleEmitCreditNote = async (sale: Sale, doc: SaleDocument) => {
    if (emittingNcId) return;
    if (!(await confirmDialog({ title: 'Emitir Nota de Crédito', message: `¿Emitir Nota de Crédito para anular el comprobante #${String(doc.invoiceNumber ?? 0).padStart(6, '0')}?`, confirmLabel: 'Emitir NC' }))) return;
    setEmittingNcId(doc.id);
    try {
      const { data: updated } = await api.post<Sale & { newDocument: SaleDocument & { qrUrl?: string | null }; simulated?: boolean }>(
        `/billing/credit-note/${doc.id}`,
      );
      const ncDoc = updated.newDocument;
      setResult((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          data: prev.data.map((s) => (s.id === sale.id ? { ...s, ...updated } : s)),
        };
      });
      const mergedSale = { ...sale, ...updated };
      const cfg = resolveTicketSettings(tenant);
      if (cfg.autoSavePdf || cfg.folderName) {
        await saveInvoicePdfToFolder(buildPrintableInvoice(mergedSale, ncDoc, afipMeta, Boolean(updated.simulated)), cfg).catch(() => {});
      }
      toast.success(updated.simulated ? 'Nota de Crédito emitida (simulación)' : 'Nota de Crédito emitida en ARCA');
      handlePrintArcaRespectingPaper(mergedSale, ncDoc, afipMeta, Boolean(updated.simulated));
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'Error al emitir Nota de Crédito';
      toast.error(msg);
    } finally {
      setEmittingNcId(null);
    }
  };

  const isEmitterRI = afipMeta.taxCondition === 'RESPONSABLE_INSCRIPTO';
  const isEmitterMonoOrExento = afipMeta.taxCondition === 'MONOTRIBUTO' || afipMeta.taxCondition === 'EXENTO';
  const allowedAfipTypes: AfipDocType[] = isEmitterRI
    ? ['AFIP_B', 'AFIP_A']
    : isEmitterMonoOrExento
      ? ['AFIP_C']
      : ['AFIP_C', 'AFIP_B', 'AFIP_A'];

  const selectAfipInvoiceType = (t: AfipDocType) => {
    setAfipInvoiceType(t);
    if (t === 'AFIP_A') {
      setAfipRecipientDocType('80');
      if (afipCondicionIva !== '1' && afipCondicionIva !== '6') setAfipCondicionIva('1');
    } else if (t === 'AFIP_B') {
      if (afipCondicionIva === '1' || afipCondicionIva === '6') setAfipCondicionIva('5');
      if (!afipRecipientDoc.trim()) setAfipRecipientDocType('99');
    } else {
      if (!afipRecipientDoc.trim()) setAfipRecipientDocType('99');
    }
  };

  const getIvaOptionsForType = (t: AfipDocType) => {
    if (t === 'AFIP_A') {
      return [
        { value: '1', label: 'IVA Responsable Inscripto' },
        { value: '6', label: 'Responsable Monotributo' },
      ];
    }
    if (t === 'AFIP_B') {
      return [
        { value: '5', label: 'Consumidor Final' },
        { value: '4', label: 'IVA Sujeto Exento' },
        { value: '7', label: 'Sujeto No Categorizado' },
      ];
    }
    return [
      { value: '5', label: 'Consumidor Final' },
      { value: '1', label: 'IVA Responsable Inscripto' },
      { value: '6', label: 'Responsable Monotributo' },
      { value: '4', label: 'IVA Sujeto Exento' },
    ];
  };

  const openAfipModal = (sale: Sale) => {
    const alreadyHasArca = Boolean(
      sale.cae ||
      sale.invoiceStatus === 'ISSUED' ||
      (sale.documents ?? []).some((d) => d.docType === 'AFIP_A' || d.docType === 'AFIP_B' || d.docType === 'AFIP_C'),
    );
    if (alreadyHasArca) {
      toast.error('Esta venta ya posee una Factura ARCA emitida.');
      return;
    }
    const defaultType: AfipDocType = isEmitterRI ? 'AFIP_B' : 'AFIP_C';
    setAfipModal({ sale });
    setAfipPreviewMode(false);
    setAfipInvoiceType(defaultType);
    setAfipCondicionIva('5');
    setAfipRecipientDocType(sale.recipientDoc ? (sale.recipientDoc.replace(/\D/g, '').length === 11 ? '80' : '96') : '99');
    setAfipRecipientName(sale.recipientName ?? sale.client?.name ?? '');
    setAfipRecipientDoc(sale.recipientDoc ?? '');
    setAfipRecipientAddress('');
  };

  const navigateToSaleSource = (sale: Sale) => {
    if (sale.linkedOrder) {
      router.push(`/pedidos?orderId=${encodeURIComponent(sale.linkedOrder.id)}`);
    } else {
      router.push(`/ventas?saleId=${encodeURIComponent(sale.id)}`);
    }
  };

  const isSaleUnbilled = (sale: Sale) => {
    const docs = sale.documents ?? [];
    const hasAfip = docs.some((d) => d.docType === 'AFIP_A' || d.docType === 'AFIP_B' || d.docType === 'AFIP_C');
    return !hasAfip && !sale.cae && sale.invoiceStatus !== 'ISSUED' && sale.invoiceStatus !== 'PENDING';
  };

  const toggleSelectUnbilled = (saleId: string) => {
    setSelectedUnbilledIds((prev) =>
      prev.includes(saleId) ? prev.filter((id) => id !== saleId) : [...prev, saleId],
    );
  };

  const openBatchArcaModal = (targetSales: Sale[]) => {
    if (!afipMeta.verified) {
      toast.warning('Configurá y confirmá ARCA en Configuración → Integraciones antes de facturar en lote');
      return;
    }
    if (targetSales.length === 0) {
      toast.warning('No hay ventas sin facturar seleccionadas');
      return;
    }
    const defaultType: AfipDocType = isEmitterRI ? 'AFIP_B' : 'AFIP_C';
    setBatchRows(
      targetSales.map((sale) => {
        const cleanDoc = (sale.recipientDoc ?? '').replace(/\D/g, '');
        return {
          sale,
          invoiceType: defaultType,
          condicionIva: '5',
          docType: cleanDoc.length === 11 ? '80' : cleanDoc.length >= 7 ? '96' : '99',
          docNumber: sale.recipientDoc ?? '',
          recipientName: sale.recipientName ?? sale.client?.name ?? 'Consumidor Final',
          status: 'idle',
        };
      }),
    );
    setBatchModalOpen(true);
  };

  const handleRunBatchEmit = async () => {
    setBatchRunning(true);
    let okCount = 0;
    let errCount = 0;
    const cfg = resolveTicketSettings(tenant);

    for (let i = 0; i < batchRows.length; i++) {
      const row = batchRows[i];
      if (row.status === 'ok') {
        okCount++;
        continue;
      }
      setBatchRows((prev) =>
        prev.map((r, idx) => (idx === i ? { ...r, status: 'emitting', error: undefined } : r)),
      );
      try {
        const { data: updated } = await api.post<Sale & { newDocument?: SaleDocument & { qrUrl?: string | null }; simulated?: boolean }>(
          `/billing/emit/${row.sale.id}`,
          {
            invoiceType: row.invoiceType,
            recipientName: row.recipientName.trim() || 'Consumidor Final',
            recipientDoc: row.docNumber.trim() || undefined,
            recipientDocType: Number(row.docType),
            condicionIvaReceptor: Number(row.condicionIva),
          },
        );
        if (updated?.newDocument) {
          await saveInvoicePdfToFolder(
            buildPrintableInvoice(row.sale, updated.newDocument, afipMeta, Boolean(updated.simulated)),
            cfg,
            { skipDownloadFallback: true },
          ).catch(() => {});
        }
        okCount++;
        setBatchRows((prev) =>
          prev.map((r, idx) => (idx === i ? { ...r, status: 'ok', error: undefined } : r)),
        );
      } catch (err: any) {
        errCount++;
        const msg = err?.response?.data?.error ?? 'Error al emitir';
        setBatchRows((prev) =>
          prev.map((r, idx) => (idx === i ? { ...r, status: 'error', error: msg } : r)),
        );
      }
    }

    setBatchRunning(false);
    await load(page);
    if (okCount > 0 && errCount === 0) {
      toast.success(`${okCount} factura(s) ARCA emitidas correctamente`);
      setSelectedUnbilledIds([]);
    } else if (okCount > 0) {
      toast.warning(`${okCount} emitida(s) · ${errCount} con error (revisá el detalle)`);
    } else {
      toast.error(`No se pudo emitir ninguna factura (${errCount} error/es)`);
    }
  };

  const handleRowAction = (sale: Sale, action: string) => {
    if (!action) return;
    if (action === 'AFIP') {
      if (!afipMeta.verified) {
        toast.warning('Configurá y confirmá ARCA en Configuración → Integraciones para emitir facturas electrónicas');
        return;
      }
      openAfipModal(sale);
    } else if (action === 'PROFORMA') {
      setProformaSale(sale);
      setProformaOpen(true);
    } else if (action === 'REMITO') {
      openDocModal(sale, 'REMITO');
    } else if (action === 'MANUAL') {
      openDocModal(sale, 'MANUAL');
    }
  };

  // ── Open WhatsApp send modal / 1-click quick send ──────────────────────
  const [waQuickSendingDocId, setWaQuickSendingDocId] = useState<string | null>(null);

  const openWaModal = (sale: Sale, doc: SaleDocument) => {
    setWaModal({ sale, doc });
    setWaPhone(sale.client?.phone ?? '');
  };

  const sendWhatsAppDocInternal = async (sale: Sale, doc: SaleDocument, rawPhone: string, fromModal: boolean) => {
    const cleanPhone = rawPhone.trim();
    if (cleanPhone.replace(/\D/g, '').length < 6) {
      toast.error('Ingresá un número de WhatsApp válido');
      return;
    }
    if (fromModal) setWaSending(true);
    else setWaQuickSendingDocId(doc.id);
    try {
      const cfg = resolveTicketSettings(tenant);
      const printable = buildPrintableInvoice(sale, doc, afipMeta);
      const pdfBlob = buildInvoicePdfBlob(printable, cfg);
      const pdfBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('No se pudo preparar el PDF'));
        reader.onload = () => resolve(String(reader.result));
        reader.readAsDataURL(pdfBlob);
      });

      const docLabelMap: Record<string, string> = {
        AFIP_A: 'Factura A', AFIP_B: 'Factura B', AFIP_C: 'Factura C',
        NC_A: 'Nota de Crédito A', NC_B: 'Nota de Crédito B', NC_C: 'Nota de Crédito C',
        REMITO: 'Remito', MANUAL: 'Factura Interna',
      };
      const label = docLabelMap[doc.docType] ?? doc.docType;
      const numFmt = String(doc.invoiceNumber ?? 0).padStart(6, '0');
      const itemsSummary = sale.items
        .slice(0, 6)
        .map((it) => `• ${it.quantity}× ${it.product.name}`)
        .join('\n');
      const caption = [
        `*${tenant?.name ?? 'Mi Comercio'}*`,
        `${label} N° ${numFmt}`,
        `Total: *${fmt(sale.total)}*`,
        doc.cae ? `CAE: ${doc.cae}` : null,
        itemsSummary ? `\n${itemsSummary}` : null,
        '\n¡Gracias por tu compra!',
      ].filter(Boolean).join('\n');

      const fileName = `${label.toLowerCase().replace(/\s+/g, '-')}-${numFmt}.pdf`;
      const { data } = await api.post<{ sent: boolean; whatsappConnected: boolean; fallbackUrl?: string }>(
        `/billing/send-whatsapp/${doc.id}`,
        { phone: cleanPhone, pdfBase64, fileName, caption },
      );

      if (data.sent) {
        toast.success(`${label} enviada en PDF por WhatsApp${sale.client?.name ? ` a ${sale.client.name}` : ''}`);
        if (fromModal) setWaModal(null);
      } else if (data.fallbackUrl) {
        window.open(data.fallbackUrl, '_blank', 'noopener,noreferrer');
        toast.info('Tu WhatsApp no está vinculado en Configuración: abrimos WhatsApp para enviarlo directo.');
        if (fromModal) setWaModal(null);
      }
    } catch (err: unknown) {
      const resp = (err as { response?: { data?: { error?: string; fallbackUrl?: string } } })?.response?.data;
      if (resp?.fallbackUrl) {
        window.open(resp.fallbackUrl, '_blank', 'noopener,noreferrer');
        toast.info('Abrimos WhatsApp directo para enviar el comprobante.');
        if (fromModal) setWaModal(null);
      } else {
        toast.error(resp?.error ?? 'No se pudo enviar el comprobante por WhatsApp');
      }
    } finally {
      if (fromModal) setWaSending(false);
      else setWaQuickSendingDocId(null);
    }
  };

  const handleSendWhatsAppDoc = async () => {
    if (!waModal) return;
    await sendWhatsAppDocInternal(waModal.sale, waModal.doc, waPhone, true);
  };

  // ── Open doc modal (REMITO / MANUAL) ──────────────────────────────
  const openDocModal = (sale: Sale, type: DocType) => {
    setDocModal({ sale, type });
    setRecipientName(sale.recipientName ?? sale.client?.name ?? '');
    setRecipientDoc(sale.recipientDoc ?? '');
    setDocRecipientDocType(sale.recipientDoc && sale.recipientDoc.replace(/\D/g, '').length === 11 ? '80' : '99');
    setDocCondicionIva('5');
    setDocRecipientAddress('');
    setDocNotes('');
  };

  // ── Issue doc (REMITO / MANUAL) ───────────────────────────────────
  const handleIssueDoc = async (postAction: 'none' | 'print' | 'whatsapp' = 'print') => {
    if (!docModal) return;
    setDocSaving(true);
    const endpoint = docModal.type === 'REMITO' ? 'remito' : 'manual';
    try {
      const { data: updated } = await api.post<Sale & { newDocument: SaleDocument }>(`/billing/${endpoint}/${docModal.sale.id}`, {
        recipientName:        recipientName || undefined,
        recipientDoc:         recipientDoc  || undefined,
        recipientDocType:     Number(docRecipientDocType),
        condicionIvaReceptor: Number(docCondicionIva),
        recipientAddress:     docRecipientAddress.trim() || undefined,
        notes:                docNotes.trim() || undefined,
      });
      const newDoc = updated.newDocument;
      setResult((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          data: prev.data.map((s) =>
            s.id === docModal.sale.id
              ? { ...s, ...updated, documents: [...(s.documents ?? []), newDoc] }
              : s
          ),
        };
      });
      const mergedSale = { ...docModal.sale, ...updated };
      toast.success(`${docModal.type === 'REMITO' ? 'Remito' : 'Factura interna'} emitida correctamente`);
      setDocModal(null);
      if (postAction === 'print') {
        printDoc(mergedSale, newDoc, tenant?.name ?? 'Mi Comercio');
      } else if (postAction === 'whatsapp') {
        const phone = mergedSale.client?.phone?.trim() ?? '';
        if (phone.replace(/\D/g, '').length >= 6) {
          void sendWhatsAppDocInternal(mergedSale, newDoc, phone, false);
        } else {
          openWaModal(mergedSale, newDoc);
        }
      }
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'Error al emitir';
      toast.error(msg);
    } finally { setDocSaving(false); }
  };

  // ── Feature flag guard ────────────────────────────────────────────────
  if (!subscription?.hasBilling) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center max-w-xs">
          <FileText className="w-12 h-12 text-ivory/20 mx-auto mb-3" />
          <h2 className="text-ivory font-semibold mb-1">Facturación no habilitada</h2>
          <p className="text-ivory/40 text-sm">Actualizá tu plan para acceder al módulo de facturación electrónica.</p>
        </div>
      </div>
    );
  }

  const sales   = result?.data ?? [];
  const meta    = result?.meta;
  const issued  = sales.filter((s) => (s.documents?.length ?? 0) > 0 || s.cae).length;
  const pending = sales.filter((s) => (s.documents?.length ?? 0) === 0 && !s.cae).length;
  const pendingArcaQueueCount = sales.filter((s) => s.invoiceStatus === 'PENDING' && !s.cae).length;
  const unbilledCount = sales.filter(isSaleUnbilled).length;
  const effectiveBillingFilter = billingFilter === 'unbilled' && unbilledCount === 0 ? 'all' : billingFilter;
  const billingFilterOptions = [
    { value: 'all', label: `Todos (${sales.length})` },
    { value: 'issued', label: `Facturadas (${issued})` },
    { value: 'pending-arca', label: `Pendientes ARCA (${pendingArcaQueueCount})` },
    ...(unbilledCount > 0 ? [{ value: 'unbilled', label: `Sin comprobante (${unbilledCount})` }] : []),
  ];
  const filteredSales = sales.filter((s) => {
    if (effectiveBillingFilter === 'issued') return (s.documents?.length ?? 0) > 0 || Boolean(s.cae);
    if (effectiveBillingFilter === 'pending-arca') return s.invoiceStatus === 'PENDING' && !s.cae;
    if (effectiveBillingFilter === 'unbilled') return (s.documents?.length ?? 0) === 0 && !s.cae && s.invoiceStatus !== 'PENDING';
    return true;
  });

  return (
    <div className="space-y-5 w-full">

      {/* ── Header con acciones principales + formato de hoja rápido ── */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-ivory flex items-center gap-2">
            <Receipt className="w-4 h-4 text-gold shrink-0" />
            Facturación e Impuestos
          </h2>
          <p className="text-xs sm:text-sm text-ivory/45 mt-0.5">
            Comprobantes ARCA/AFIP, posición mensual de IVA, Ingresos Brutos y Libro IVA
          </p>
        </div>
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setProformaSale(null);
              setProformaOpen(true);
            }}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-white/5 hover:bg-sky-500/15 border border-ivory/15 hover:border-sky-500/35 text-xs font-semibold text-ivory hover:text-sky-300 transition-colors"
          >
            <FileText className="w-3.5 h-3.5 text-sky-400 shrink-0" /> Proforma
          </button>
          <button
            type="button"
            onClick={() => setAccountantModal('manual')}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold transition-colors shadow-sm"
          >
            <FilePenLine className="w-3.5 h-3.5 shrink-0" /> Factura Manual
          </button>
          <button
            type="button"
            onClick={() => setAccountantModal('pack')}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-xs font-bold text-emerald-300 transition-colors"
          >
            <FileDown className="w-3.5 h-3.5 shrink-0" /> Contabilidad
          </button>
          <div className="relative min-w-0 sm:w-44">
            <button
              type="button"
              onClick={() => {
                setToolsMenuOpen((v) => !v);
                setPaperSubmenuOpen(false);
              }}
              className="relative w-full inline-flex items-center justify-center px-8 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/80 transition-colors"
            >
              <span className="truncate">Herramientas</span>
              <ChevronDown className={clsx('w-3.5 h-3.5 shrink-0 absolute right-3 transition-transform', toolsMenuOpen && 'rotate-180')} />
            </button>

            {toolsMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => { setToolsMenuOpen(false); setPaperSubmenuOpen(false); }}
                />
                <div className="absolute right-0 mt-1.5 w-56 rounded-2xl bg-navy-light border border-ivory/15 shadow-2xl p-1.5 z-50 space-y-0.5">
                  {/* Sublista desplegable: Tamaño de hoja */}
                  <button
                    type="button"
                    onClick={() => setPaperSubmenuOpen((v) => !v)}
                    className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl hover:bg-white/5 text-xs font-semibold text-ivory transition-colors"
                  >
                    <span className="inline-flex items-center gap-2 min-w-0">
                      <Printer className="w-3.5 h-3.5 text-gold shrink-0" />
                      <span className="truncate">Tamaño de hoja ({paperSize})</span>
                    </span>
                    <ChevronDown className={clsx('w-3.5 h-3.5 text-ivory/50 shrink-0 transition-transform', paperSubmenuOpen && 'rotate-180')} />
                  </button>

                  {paperSubmenuOpen && (
                    <div className="mx-1.5 mb-1 p-1 rounded-xl bg-navy/60 border border-ivory/10 space-y-0.5">
                      {([
                        { value: '80mm' as const, label: 'Térmica 80mm' },
                        { value: '58mm' as const, label: 'Térmica 58mm' },
                        { value: 'A4'   as const, label: 'Hoja A4' },
                      ]).map((opt) => {
                        const active = paperSize === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => {
                              handleChangePaperSize(opt.value);
                              setPaperSubmenuOpen(false);
                              setToolsMenuOpen(false);
                            }}
                            className={clsx(
                              'w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors',
                              active ? 'bg-gold/15 text-gold' : 'text-ivory/75 hover:bg-white/5 hover:text-ivory',
                            )}
                          >
                            <span>{opt.label}</span>
                            {active && <CheckCircle2 className="w-3.5 h-3.5 text-gold shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div className="my-1 border-t border-ivory/10" />

                  <button
                    type="button"
                    onClick={() => {
                      setToolsMenuOpen(false);
                      handlePrintSampleInvoice('AFIP_C');
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-white/5 text-xs font-semibold text-ivory/85 hover:text-ivory transition-colors text-left"
                  >
                    <Receipt className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    Probar Factura + QR
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setToolsMenuOpen(false);
                      handlePrintSampleInvoice('PROFORMA');
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-white/5 text-xs font-semibold text-ivory/85 hover:text-ivory transition-colors text-left"
                  >
                    <FilePenLine className="w-3.5 h-3.5 text-gold shrink-0" />
                    Probar Proforma
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setToolsMenuOpen(false);
                      handlePrintSampleInvoice('REMITO');
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-white/5 text-xs font-semibold text-ivory/85 hover:text-ivory transition-colors text-left"
                  >
                    <FileText className="w-3.5 h-3.5 text-ivory/55 shrink-0" />
                    Probar Remito
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* ── Banner de facturas pendientes de envío a ARCA ──────── */}
      {(pendingInvoices > 0 || pendingArcaQueueCount > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-500/12 border border-amber-500/35 px-4 py-2.5 text-xs text-amber-200">
          <div className="flex items-center gap-2 min-w-0">
            <Clock className="w-4 h-4 text-amber-400 shrink-0" />
            <span className="leading-snug">
              <strong>Pendiente de facturar en ARCA:</strong>{' '}
              {pendingInvoices > 0 && (
                <>
                  tenés <strong>{pendingInvoices} factura(s)</strong> guardada(s) sin conexión esperando internet
                  {pendingArcaQueueCount > 0 ? ' y ' : '.'}
                </>
              )}
              {pendingArcaQueueCount > 0 && (
                <>
                  <strong>{pendingArcaQueueCount} comprobante(s)</strong> en cola esperando autorización CAE de ARCA.
                </>
              )}
            </span>
          </div>
          {isOnline && pendingInvoices > 0 && (
            <button
              type="button"
              onClick={async () => {
                await syncManager.syncPendingSales();
                load(page);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs transition-colors shrink-0"
            >
              <RefreshCw className="w-3 h-3" /> Enviar a ARCA ahora
            </button>
          )}
        </div>
      )}

      {/* ── Barra de pestañas responsive sin textos cortados ── */}
      <div className="border-b border-ivory/10 flex items-center gap-1 overflow-x-auto no-scrollbar">
        {([
          { id: 'docs',   short: 'Comprobantes',    label: 'Comprobantes y ARCA',         icon: Receipt },
          { id: 'fiscal', short: 'Pos. Fiscal',     label: 'Posición Fiscal e Impuestos', icon: Calculator },
          { id: 'config', short: 'Config.',         label: 'Configuración Fiscal',        icon: SlidersHorizontal },
        ] as const).map((t) => {
          const active = billingTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setBillingTab(t.id)}
              className={clsx(
                'inline-flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2.5 text-xs sm:text-sm font-bold border-b-2 -mb-px rounded-t-xl transition-all whitespace-nowrap shrink-0',
                active
                  ? 'border-gold text-gold bg-gold/[0.08]'
                  : 'border-transparent text-ivory/60 hover:text-ivory hover:bg-white/[0.04]',
              )}
            >
              <t.icon className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span className="sm:hidden">{t.short}</span>
              <span className="hidden sm:inline">{t.label}</span>
            </button>
          );
        })}
      </div>

      {accountantModal && (
        <AccountantPackModal
          initialTab={accountantModal}
          onClose={() => setAccountantModal(null)}
          onOpenIvaDigital={() => {
            setAccountantModal(null);
            setIvaExportOpen(true);
          }}
          onInvoiceCreated={() => load(page)}
        />
      )}

      {billingTab === 'fiscal' && (
        <FiscalPositionPanel mode="position" onGoToConfig={() => setBillingTab('config')} />
      )}

      {billingTab === 'config' && (
        <FiscalPositionPanel mode="config" />
      )}

      {billingTab === 'docs' && (<>

      {/* ── Aviso si ARCA no está configurado y confirmado ──────── */}
      {!isLoading && !afipMeta.verified && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/35 bg-amber-500/10 px-4 py-3.5">
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold text-amber-300">
                {afipMeta.configured
                  ? 'Falta confirmar tu conexión con ARCA'
                  : 'Facturación ARCA todavía no está configurada'}
              </p>
              <p className="text-[11px] sm:text-xs text-ivory/65 mt-0.5">
                {afipMeta.configured
                  ? 'Ya cargaste tus datos de ARCA, pero debés probar y confirmar la conexión antes de emitir facturas fiscales. Mientras tanto podés emitir Remitos y Facturas internas.'
                  : 'Cargá tu CUIT, Punto de Venta y certificados (.crt / .key) y probá la conexión para habilitar la emisión de Facturas ARCA. Remito y Factura interna siguen disponibles.'}
              </p>
            </div>
          </div>
          <Link
            href="/settings?section=integrations"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-bold shrink-0 transition-colors"
          >
            {afipMeta.configured ? 'Confirmar conexión ARCA →' : 'Configurar ARCA →'}
          </Link>
        </div>
      )}

      {/* ── Summary cards ───────────────────────────────────────── */}
      {!isLoading && sales.length > 0 && (
        <div className="hidden md:grid md:grid-cols-3 gap-4">
          <div className="bg-navy-light border border-ivory/15 rounded-2xl p-4 flex items-center gap-3 shadow-sm min-w-0">
            <div className="p-2.5 bg-emerald-600 text-white rounded-xl shadow-sm shrink-0">
              <CheckCircle2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-bold text-emerald-400 uppercase tracking-wide truncate">Facturadas</p>
              <p className="text-lg sm:text-xl font-extrabold text-ivory tabular-nums truncate">{issued}</p>
            </div>
          </div>
          <div className="bg-navy-light border border-ivory/15 rounded-2xl p-4 flex items-center gap-3 shadow-sm min-w-0">
            <div className="p-2.5 bg-amber-500 text-white rounded-xl shadow-sm shrink-0">
              <Clock className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-bold text-amber-400 uppercase tracking-wide truncate">Sin facturar</p>
              <p className="text-lg sm:text-xl font-extrabold text-ivory tabular-nums truncate">{pending}</p>
            </div>
          </div>
          <div className="bg-navy-light border border-ivory/15 rounded-2xl p-4 flex items-center gap-3 shadow-sm min-w-0">
            <div className="p-2.5 bg-indigo-600 text-white rounded-xl shadow-sm shrink-0">
              <FileText className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-bold text-indigo-400 uppercase tracking-wide truncate">Total página</p>
              <p className="text-lg sm:text-xl font-extrabold text-indigo-400 tabular-nums truncate">
                {fmt(sales.reduce((s, v) => s + Number(v.total), 0))}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* ── Table (lg+) & Cards (< lg) ─────────────────────────── */}
      <div className="bg-navy-light border border-ivory/15 rounded-2xl overflow-hidden shadow-sm">
        <div className="px-4 sm:px-5 py-3.5 border-b border-gold/10 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0 flex-1 sm:flex-initial">
            <h3 className="text-sm font-semibold text-ivory whitespace-nowrap">Historial de ventas</h3>
            <div className="w-full sm:w-56">
              <CustomSelect
                value={effectiveBillingFilter}
                onChange={(val) => setBillingFilter(val as 'all' | 'issued' | 'pending-arca' | 'unbilled')}
                options={billingFilterOptions}
                buttonClassName="!py-1.5 !px-3 !text-xs !font-semibold !rounded-xl !border-ivory/15 !bg-navy/60"
              />
            </div>
          </div>
          {meta && (
            <span className="text-xs text-ivory/60 tabular-nums whitespace-nowrap">{meta.total.toLocaleString('es-AR')} ventas en total</span>
          )}
        </div>

        {isLoading ? (
          <div className="flex items-center justify-center h-48">
            <Loader2 className="w-5 h-5 text-gold animate-spin" />
          </div>

        ) : loadError ? (
          <div className="flex flex-col items-center justify-center h-48 gap-3">
            <AlertCircle className="w-7 h-7 text-red-400" />
            <p className="text-sm text-ivory/40">{loadError}</p>
            <button onClick={() => load(page)} className="text-xs text-gold hover:text-gold-light flex items-center gap-1">
              <RefreshCw className="w-3 h-3" /> Reintentar
            </button>
          </div>

        ) : filteredSales.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-48 gap-2">
            <Receipt className="w-8 h-8 text-ivory/15" />
            <p className="text-sm text-ivory/30">
              {billingFilter === 'pending-arca'
                ? 'No hay comprobantes pendientes en ARCA en esta página'
                : 'Sin ventas para este filtro'}
            </p>
          </div>

        ) : (
          <>
            {/* Barra de facturación en lote para ventas sin facturar */}
            {(() => {
              const unbilledVisible = filteredSales.filter(isSaleUnbilled);
              if (unbilledVisible.length === 0) return null;
              const selectedVisible = unbilledVisible.filter((s) => selectedUnbilledIds.includes(s.id));
              const allUnbilledSelected = selectedVisible.length === unbilledVisible.length;
              return (
                <div className="px-4 sm:px-5 py-2.5 border-b border-ivory/10 bg-navy/40 flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-ivory/80 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allUnbilledSelected}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedUnbilledIds(unbilledVisible.map((s) => s.id));
                        } else {
                          setSelectedUnbilledIds([]);
                        }
                      }}
                      className="w-4 h-4 accent-gold rounded"
                    />
                    <span>
                      {selectedVisible.length > 0
                        ? `${selectedVisible.length} venta(s) sin facturar seleccionada(s)`
                        : `Seleccionar todos los sin facturar (${unbilledVisible.length})`}
                    </span>
                  </label>
                  <div className="flex items-center gap-2">
                    {selectedVisible.length > 0 ? (
                      <>
                        <button
                          type="button"
                          onClick={() => openBatchArcaModal(selectedVisible)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold transition-colors"
                        >
                          <Send className="w-3.5 h-3.5" /> Facturar seleccionados ({selectedVisible.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedUnbilledIds([])}
                          className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/75"
                        >
                          Limpiar
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedUnbilledIds(unbilledVisible.map((s) => s.id));
                          openBatchArcaModal(unbilledVisible);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gold/15 hover:bg-gold/25 border border-gold/40 text-gold text-xs font-bold transition-colors"
                      >
                        <Send className="w-3.5 h-3.5" /> Facturar todos sin comprobante ({unbilledVisible.length})
                      </button>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* ── Vista Mobile / Tablet (< xl): Tarjetas sin scroll horizontal ── */}
            <div className="xl:hidden divide-y divide-ivory/10">
              {filteredSales.map((sale) => {
                const PayIcon  = PAYMENT_ICON[sale.paymentMethod];
                const docs     = sale.documents ?? [];
                const afipDocs = docs.filter((d) => d.docType === 'AFIP_A' || d.docType === 'AFIP_B' || d.docType === 'AFIP_C');
                const clientDisplay = sale.client?.name || sale.recipientName || 'Consumidor Final';
                const shortSaleId = sale.id.slice(-8).toUpperCase();
                const unbilled = isSaleUnbilled(sale);
                const checked = selectedUnbilledIds.includes(sale.id);

                return (
                  <div
                    key={sale.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => navigateToSaleSource(sale)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        navigateToSaleSource(sale);
                      }
                    }}
                    title={sale.linkedOrder ? `Ver Pedido #${sale.linkedOrder.orderNumber}` : `Ver detalle de Venta #${shortSaleId}`}
                    className={`p-4 space-y-3 hover:bg-white/[0.03] transition-colors cursor-pointer ${checked ? 'bg-gold/10' : ''}`}
                  >
                    {/* Fila superior: Checkbox + ID + Cliente + Fecha/Vendedor + Total/Método */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5 min-w-0">
                        {unbilled && (
                          <input
                            type="checkbox"
                            checked={checked}
                            onClick={(e) => e.stopPropagation()}
                            onChange={() => toggleSelectUnbilled(sale.id)}
                            aria-label={`Seleccionar venta #${shortSaleId}`}
                            className="mt-0.5 w-4 h-4 accent-gold rounded shrink-0 cursor-pointer"
                          />
                        )}
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center flex-wrap gap-1.5">
                            <span className="text-[11px] font-mono font-bold text-gold">#{shortSaleId}</span>
                            {sale.linkedOrder && (
                              <span className="px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-500/30 text-[10px] font-bold text-sky-400">
                                Pedido #{sale.linkedOrder.orderNumber}
                              </span>
                            )}
                          </div>
                          <p className="text-xs font-bold text-ivory truncate">{clientDisplay}</p>
                          <p className="text-[11px] font-mono text-ivory/50">
                            {formatDate(sale.createdAt)} · {sale.user.name}
                          </p>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-base font-extrabold text-gold tabular-nums leading-tight">
                          {fmt(sale.total)}
                        </p>
                        <span className="inline-flex items-center gap-1 text-[11px] text-ivory/50 mt-0.5">
                          <PayIcon className="w-3 h-3 text-ivory/35" />
                          {PAYMENT_LABEL[sale.paymentMethod]}
                        </span>
                      </div>
                    </div>

                    {/* Productos */}
                    {sale.items.length > 0 && (
                      <div className="bg-white/[0.025] border border-ivory/10 rounded-xl px-3 py-2 space-y-0.5">
                        {sale.items.slice(0, 2).map((item) => (
                          <p key={item.id} className="text-xs text-ivory/70 truncate">
                            <span className="font-semibold text-ivory/90 tabular-nums">{item.quantity}×</span> {item.product.name}
                          </p>
                        ))}
                        {sale.items.length > 2 && (
                          <p className="text-[11px] text-ivory/40">+{sale.items.length - 2} productos más</p>
                        )}
                        {Number(sale.discount) > 0 && (
                          <p className="text-[11px] text-emerald-400/80 pt-0.5">Descuento aplicado: {fmt(sale.discount)}</p>
                        )}
                      </div>
                    )}

                    {/* Comprobantes emitidos */}
                    <div className="space-y-1.5" onClick={(e) => e.stopPropagation()}>
                      {docs.length === 0 ? (
                        sale.invoiceStatus === 'PENDING' ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold border bg-amber-500/15 text-amber-300 border-amber-500/40">
                            <Clock className="w-3 h-3" /> Pendiente de facturar en ARCA
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold border bg-amber-500/12 text-amber-400 border-amber-500/35">
                            <Clock className="w-3 h-3" /> Sin comprobante
                          </span>
                        )
                      ) : (
                        docs.map((doc) => {
                          const isAfipInvoice = doc.docType === 'AFIP_A' || doc.docType === 'AFIP_B' || doc.docType === 'AFIP_C';
                          const isNcDoc = doc.docType === 'NC_A' || doc.docType === 'NC_B' || doc.docType === 'NC_C';
                          const isAfipDoc = isAfipInvoice || isNcDoc;
                          const docLabelMap: Record<string, string> = {
                            AFIP_A: 'Fact. A', AFIP_B: 'Fact. B', AFIP_C: 'Fact. C',
                            NC_A: 'NC A', NC_B: 'NC B', NC_C: 'NC C',
                          };
                          return (
                            <div key={doc.id} className="flex items-center justify-between gap-2 bg-white/[0.02] border border-ivory/10 rounded-xl px-2.5 py-1.5">
                              <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                                {doc.docType === 'REMITO' ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold border bg-sky-500/15 text-sky-300 border-sky-500/30">
                                    <Truck className="w-2.5 h-2.5" /> Remito
                                  </span>
                                ) : doc.docType === 'MANUAL' ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold border bg-violet-500/15 text-violet-300 border-violet-500/30">
                                    <FilePenLine className="w-2.5 h-2.5" /> Fact. int.
                                  </span>
                                ) : isNcDoc ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold border bg-rose-500/15 text-rose-300 border-rose-500/30">
                                    <AlertCircle className="w-2.5 h-2.5" /> {docLabelMap[doc.docType]}
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold border bg-emerald-500/15 text-emerald-300 border-emerald-500/30">
                                    <CheckCircle2 className="w-2.5 h-2.5" /> {docLabelMap[doc.docType] ?? doc.docType}
                                  </span>
                                )}
                                <span className="font-mono text-[10px] text-ivory/55">#{String(doc.invoiceNumber ?? 0).padStart(6, '0')}</span>
                                {isAfipDoc && doc.cae && (
                                  <span className="font-mono text-[10px] text-ivory/35">CAE:{doc.cae.slice(-6)}</span>
                                )}
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                {sale.client?.phone && sale.client.phone.replace(/\D/g, '').length >= 6 ? (
                                  <button
                                    type="button"
                                    disabled={waQuickSendingDocId === doc.id}
                                    onClick={() => sendWhatsAppDocInternal(sale, doc, sale.client!.phone!, false)}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-500/18 text-emerald-300 hover:bg-emerald-500/30 border border-emerald-500/40 text-[11px] font-bold transition-colors disabled:opacity-50"
                                    title={`Enviar rápido por WhatsApp a ${sale.client.name} (${sale.client.phone})`}
                                  >
                                    {waQuickSendingDocId === doc.id ? (
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                    ) : (
                                      <MessageCircle className="w-3 h-3" />
                                    )}
                                    WhatsApp
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => openWaModal(sale, doc)}
                                    className="p-1.5 rounded-lg bg-emerald-500/12 text-emerald-400 hover:bg-emerald-500/20 border border-emerald-500/25 transition-colors"
                                    title="Enviar comprobante por WhatsApp"
                                  >
                                    <MessageCircle className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (isAfipDoc) handlePrintArcaRespectingPaper(sale, doc, afipMeta);
                                    else printDoc(sale, doc, tenant?.name ?? 'Mi Comercio');
                                  }}
                                  className="p-1.5 rounded-lg bg-white/5 text-ivory/60 hover:text-gold transition-colors"
                                  title="Imprimir"
                                >
                                  <Printer className="w-3.5 h-3.5" />
                                </button>
                                {isAfipDoc && (
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      const cfg = resolveTicketSettings(tenant);
                                      const res = await saveInvoicePdfToFolder(buildPrintableInvoice(sale, doc, afipMeta), cfg);
                                      if (res.ok) {
                                        toast.success(
                                          res.skippedDuplicate
                                            ? 'Esta factura PDF ya estaba guardada en la carpeta'
                                            : res.mode === 'folder'
                                              ? `Factura guardada en /${cfg.folderName}/${res.relativePath}`
                                              : `Factura descargada: ${res.fileName}`,
                                        );
                                      }
                                    }}
                                    className="p-1.5 rounded-lg bg-white/5 text-ivory/60 hover:text-sky-300 transition-colors"
                                    title="Guardar Factura PDF"
                                  >
                                    <FileDown className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                {isAfipInvoice && !docs.some((d) => d.docType === 'NC_A' || d.docType === 'NC_B' || d.docType === 'NC_C') && (
                                  <button
                                    type="button"
                                    disabled={emittingNcId !== null}
                                    onClick={() => handleEmitCreditNote(sale, doc)}
                                    className="px-2 py-1 rounded-lg text-[10px] font-semibold text-rose-400 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 transition-colors disabled:opacity-50"
                                    title="Emitir Nota de Crédito"
                                  >
                                    {emittingNcId === doc.id ? '...' : '+ NC'}
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>

                    {/* Acción de comprobante (bloqueo anti-duplicado ARCA + Facturando... -> Ver factura) */}
                    {(() => {
                      const primaryArcaDoc = afipDocs.find(
                        (d) => d.docType === 'AFIP_A' || d.docType === 'AFIP_B' || d.docType === 'AFIP_C',
                      );
                      const isAlreadyInvoiced = Boolean(primaryArcaDoc || sale.cae || sale.invoiceStatus === 'ISSUED');
                      const isEmittingThis = Boolean(emittingSaleIds[sale.id]);
                      return (
                        <div className="pt-1 flex flex-col gap-1.5" onClick={(e) => e.stopPropagation()}>
                          {isEmittingThis ? (
                            <button
                              type="button"
                              disabled
                              className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-gold/15 border border-gold/40 text-xs font-bold text-gold opacity-80 cursor-wait"
                            >
                              <Loader2 className="w-3.5 h-3.5 animate-spin" /> Facturando...
                            </button>
                          ) : isAlreadyInvoiced && primaryArcaDoc ? (
                            <button
                              type="button"
                              onClick={() => handlePrintArcaRespectingPaper(sale, primaryArcaDoc, afipMeta)}
                              className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-xs font-bold text-emerald-400 transition-colors"
                            >
                              <Eye className="w-3.5 h-3.5" /> Ver factura
                            </button>
                          ) : (
                            <CustomSelect
                              value=""
                              placeholder="Emitir comprobante..."
                              onChange={(action) => handleRowAction(sale, action)}
                              options={[
                                {
                                  value: 'AFIP',
                                  label: !(Number(sale.total) > 0)
                                    ? 'Factura ARCA (importe $0 no facturable)'
                                    : afipMeta.verified
                                      ? 'Factura ARCA (A/B/C)'
                                      : 'Factura ARCA (configurar primero)',
                                  disabled: !afipMeta.verified || !(Number(sale.total) > 0),
                                },
                                { value: 'PROFORMA', label: 'Proforma / Presupuesto' },
                                { value: 'REMITO', label: 'Remito' },
                                {
                                  value: 'MANUAL',
                                  label: !(Number(sale.total) > 0) ? 'Factura Interna ($0 no facturable)' : 'Factura Interna',
                                  disabled: !(Number(sale.total) > 0),
                                },
                              ]}
                              buttonClassName={`!py-2 !px-3 !text-xs !font-bold !rounded-xl !text-gold ${
                                focusedSaleId === sale.id
                                  ? '!border-gold !bg-gold/15'
                                  : '!border-gold/30 !bg-gold/10 hover:!bg-gold/15'
                              }`}
                            />
                          )}
                        </div>
                      );
                    })()}
                  </div>
                );
              })}
            </div>

            {/* ── Vista Escritorio grande (xl+): Tabla compacta con acciones horizontales ── */}
            <div className="hidden xl:block overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-ivory/10 bg-white/[0.02]">
                    <th className="text-left px-3.5 py-3 text-[11px] font-semibold text-ivory/45 uppercase tracking-wider whitespace-nowrap">ID / Cliente / Fecha</th>
                    <th className="text-left px-3.5 py-3 text-[11px] font-semibold text-ivory/45 uppercase tracking-wider whitespace-nowrap">Productos</th>
                    <th className="text-right px-3.5 py-3 text-[11px] font-semibold text-ivory/45 uppercase tracking-wider whitespace-nowrap">Total / Pago</th>
                    <th className="text-left px-3.5 py-3 text-[11px] font-semibold text-ivory/45 uppercase tracking-wider whitespace-nowrap">Comprobante</th>
                    <th className="text-right px-3.5 py-3 text-[11px] font-semibold text-ivory/45 uppercase tracking-wider whitespace-nowrap">Emitir</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ivory/10">
                  {filteredSales.map((sale) => {
                    const PayIcon  = PAYMENT_ICON[sale.paymentMethod];
                    const docs     = sale.documents ?? [];
                    const afipDocs = docs.filter((d) => d.docType === 'AFIP_A' || d.docType === 'AFIP_B' || d.docType === 'AFIP_C');
                    const clientDisplay = sale.client?.name || sale.recipientName || 'Consumidor Final';
                    const shortSaleId = sale.id.slice(-8).toUpperCase();
                    const unbilled = isSaleUnbilled(sale);
                    const checked = selectedUnbilledIds.includes(sale.id);

                    return (
                      <tr
                        key={sale.id}
                        onClick={() => navigateToSaleSource(sale)}
                        title={sale.linkedOrder ? `Clic para ver Pedido #${sale.linkedOrder.orderNumber}` : `Clic para ver Venta #${shortSaleId}`}
                        className={`hover:bg-white/[0.04] transition-colors align-middle cursor-pointer ${checked ? 'bg-gold/10' : ''}`}
                      >
                        {/* ID + Cliente + Fecha/Vendedor */}
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="flex items-start gap-2.5">
                            {unbilled && (
                              <input
                                type="checkbox"
                                checked={checked}
                                onClick={(e) => e.stopPropagation()}
                                onChange={() => toggleSelectUnbilled(sale.id)}
                                aria-label={`Seleccionar venta #${shortSaleId}`}
                                className="mt-0.5 w-4 h-4 accent-gold rounded shrink-0 cursor-pointer"
                              />
                            )}
                            <div>
                              <div className="flex items-center gap-1.5">
                                <span className="text-[11px] font-mono font-bold text-gold">#{shortSaleId}</span>
                                {sale.linkedOrder && (
                                  <span className="px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-500/30 text-[10px] font-bold text-sky-400">
                                    Pedido #{sale.linkedOrder.orderNumber}
                                  </span>
                                )}
                              </div>
                              <p className="text-xs font-bold text-ivory truncate max-w-[210px] mt-0.5">
                                {clientDisplay}
                              </p>
                              <p className="text-[11px] font-mono text-ivory/50 truncate max-w-[210px]" title={`${sale.user.name} (${sale.user.email})`}>
                                {formatDate(sale.createdAt)} · {sale.user.name}
                              </p>
                            </div>
                          </div>
                        </td>

                        {/* Productos */}
                        <td className="px-4 py-3 max-w-[230px]">
                          {sale.items.slice(0, 2).map((item) => (
                            <p key={item.id} className="text-xs text-ivory/65 truncate">
                              <span className="font-semibold text-ivory/85 tabular-nums">{item.quantity}×</span> {item.product.name}
                            </p>
                          ))}
                          {sale.items.length > 2 && (
                            <p className="text-[10px] text-ivory/35 mt-0.5">
                              +{sale.items.length - 2} más
                            </p>
                          )}
                        </td>

                        {/* Total + Método de pago */}
                        <td className="px-4 py-3 whitespace-nowrap text-right">
                          <p className="text-sm font-bold text-gold tabular-nums">
                            {fmt(sale.total)}
                          </p>
                          <div className="inline-flex items-center justify-end gap-1 text-[11px] text-ivory/45 mt-0.5">
                            <PayIcon className="w-3 h-3 text-ivory/35" />
                            <span>{PAYMENT_LABEL[sale.paymentMethod]}</span>
                            {Number(sale.discount) > 0 && (
                              <span className="text-emerald-400/80 ml-1">(-{fmt(sale.discount)})</span>
                            )}
                          </div>
                        </td>

                        {/* Comprobante — muestra TODOS los documentos emitidos */}
                        <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                          <div className="space-y-1.5">
                            {docs.length === 0 && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border bg-amber-500/12 text-amber-400 border-amber-500/35 whitespace-nowrap">
                                <Clock className="w-3 h-3" /> Sin comprobante
                              </span>
                            )}
                            {docs.map((doc) => {
                              const isAfipInvoice = doc.docType === 'AFIP_A' || doc.docType === 'AFIP_B' || doc.docType === 'AFIP_C';
                              const isNcDoc = doc.docType === 'NC_A' || doc.docType === 'NC_B' || doc.docType === 'NC_C';
                              const isAfipDoc = isAfipInvoice || isNcDoc;
                              const docLabelMap: Record<string, string> = {
                                AFIP_A: 'Fact. A', AFIP_B: 'Fact. B', AFIP_C: 'Fact. C',
                                NC_A: 'NC A', NC_B: 'NC B', NC_C: 'NC C',
                              };
                              return (
                                <div key={doc.id} className="flex items-center gap-1.5 flex-wrap">
                                  {doc.docType === 'REMITO' ? (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold border bg-sky-500/15 text-sky-300 border-sky-500/30">
                                      <Truck className="w-2.5 h-2.5" /> Remito
                                    </span>
                                  ) : doc.docType === 'MANUAL' ? (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold border bg-violet-500/15 text-violet-300 border-violet-500/30">
                                      <FilePenLine className="w-2.5 h-2.5" /> Fact. int.
                                    </span>
                                  ) : isNcDoc ? (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold border bg-rose-500/15 text-rose-300 border-rose-500/30">
                                      <AlertCircle className="w-2.5 h-2.5" /> {docLabelMap[doc.docType]}
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold border bg-emerald-500/15 text-emerald-300 border-emerald-500/30">
                                      <CheckCircle2 className="w-2.5 h-2.5" /> {docLabelMap[doc.docType] ?? doc.docType}
                                    </span>
                                  )}
                                  <span className="font-mono text-[10px] text-ivory/50">#{String(doc.invoiceNumber ?? 0).padStart(6, '0')}</span>
                                  {isAfipDoc && doc.cae && (
                                    <span className="font-mono text-[10px] text-ivory/35">CAE:{doc.cae.slice(-6)}</span>
                                  )}
                                  {sale.client?.phone && sale.client.phone.replace(/\D/g, '').length >= 6 ? (
                                    <button
                                      type="button"
                                      disabled={waQuickSendingDocId === doc.id}
                                      onClick={() => sendWhatsAppDocInternal(sale, doc, sale.client!.phone!, false)}
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/18 text-emerald-300 hover:bg-emerald-500/30 border border-emerald-500/40 text-[11px] font-bold transition-colors disabled:opacity-50"
                                      title={`Enviar rápido por WhatsApp a ${sale.client.name} (${sale.client.phone})`}
                                    >
                                      {waQuickSendingDocId === doc.id ? (
                                        <Loader2 className="w-3 h-3 animate-spin" />
                                      ) : (
                                        <MessageCircle className="w-3 h-3" />
                                      )}
                                      WhatsApp
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => openWaModal(sale, doc)}
                                      className="p-1 rounded-md text-emerald-400 hover:bg-emerald-500/15 transition-colors"
                                      title="Enviar comprobante por WhatsApp"
                                    >
                                      <MessageCircle className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (isAfipDoc) {
                                        handlePrintArcaRespectingPaper(sale, doc, afipMeta);
                                      } else {
                                        printDoc(sale, doc, tenant?.name ?? 'Mi Comercio');
                                      }
                                    }}
                                    className="p-1 rounded-md text-ivory/45 hover:text-gold hover:bg-white/5 transition-colors" title="Imprimir"
                                  >
                                    <Printer className="w-3.5 h-3.5" />
                                  </button>
                                  {isAfipDoc && (
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        const cfg = resolveTicketSettings(tenant);
                                        const res = await saveInvoicePdfToFolder(buildPrintableInvoice(sale, doc, afipMeta), cfg);
                                        if (res.ok) {
                                          toast.success(
                                            res.skippedDuplicate
                                              ? 'Esta factura PDF ya estaba guardada en la carpeta'
                                              : res.mode === 'folder'
                                                ? `Factura guardada en /${cfg.folderName}/${res.relativePath}`
                                                : `Factura descargada: ${res.fileName}`,
                                          );
                                        }
                                      }}
                                      className="p-1 rounded-md text-ivory/45 hover:text-sky-300 hover:bg-white/5 transition-colors"
                                      title="Guardar Factura PDF en carpeta facturas/DD-MM-YYYY"
                                    >
                                      <FileDown className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                  {isAfipInvoice && !docs.some((d) => d.docType === 'NC_A' || d.docType === 'NC_B' || d.docType === 'NC_C') && (
                                    <button
                                      type="button"
                                      disabled={emittingNcId !== null}
                                      onClick={() => handleEmitCreditNote(sale, doc)}
                                      className="px-1.5 py-0.5 rounded text-[10px] font-semibold text-rose-400 hover:bg-rose-500/15 border border-rose-500/25 transition-colors disabled:opacity-50"
                                      title="Emitir Nota de Crédito"
                                    >
                                      {emittingNcId === doc.id ? '...' : '+ NC'}
                                    </button>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </td>

                        {/* Acción — Bloqueo anti-duplicado ARCA + Facturando... -> Ver factura */}
                        <td className="px-4 py-3 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                          {(() => {
                            const primaryArcaDoc = afipDocs.find(
                              (d) => d.docType === 'AFIP_A' || d.docType === 'AFIP_B' || d.docType === 'AFIP_C',
                            );
                            const isAlreadyInvoiced = Boolean(primaryArcaDoc || sale.cae || sale.invoiceStatus === 'ISSUED');
                            const isEmittingThis = Boolean(emittingSaleIds[sale.id]);
                            if (isEmittingThis) {
                              return (
                                <button
                                  type="button"
                                  disabled
                                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-gold/15 border border-gold/40 text-xs font-bold text-gold opacity-80 cursor-wait"
                                >
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Facturando...
                                </button>
                              );
                            }
                            if (isAlreadyInvoiced && primaryArcaDoc) {
                              return (
                                <button
                                  type="button"
                                  onClick={() => handlePrintArcaRespectingPaper(sale, primaryArcaDoc, afipMeta)}
                                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-xs font-bold text-emerald-400 transition-colors"
                                >
                                  <Eye className="w-3.5 h-3.5" /> Ver factura
                                </button>
                              );
                            }
                            return (
                              <div className="inline-block w-48 text-left">
                                <CustomSelect
                                  value=""
                                  placeholder="Emitir comprobante..."
                                  onChange={(action) => handleRowAction(sale, action)}
                                  options={[
                                    {
                                      value: 'AFIP',
                                      label: !(Number(sale.total) > 0)
                                        ? 'Factura ARCA ($0 no facturable)'
                                        : afipMeta.verified
                                          ? 'Factura ARCA (A/B/C)'
                                          : 'Factura ARCA (sin configurar)',
                                      disabled: !afipMeta.verified || !(Number(sale.total) > 0),
                                    },
                                    { value: 'PROFORMA', label: 'Proforma / Presupuesto' },
                                    { value: 'REMITO', label: 'Remito' },
                                    {
                                      value: 'MANUAL',
                                      label: !(Number(sale.total) > 0) ? 'Factura Interna ($0)' : 'Factura Interna',
                                      disabled: !(Number(sale.total) > 0),
                                    },
                                  ]}
                                  buttonClassName={`!py-1.5 !px-3 !text-xs !font-bold !rounded-lg !text-gold ${
                                    focusedSaleId === sale.id
                                      ? '!border-gold !bg-gold/15'
                                      : '!border-gold/30 !bg-gold/10 hover:!bg-gold/15'
                                  }`}
                                />
                              </div>
                            );
                          })()}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* ── Pagination ───────────────────────────────────────────── */}
      {/* ── Modal Facturación ARCA en lote ── */}
      {batchModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/75 backdrop-blur-sm">
          <div className="bg-navy-light border border-gold/25 rounded-2xl shadow-2xl w-full max-w-3xl h-[90dvh] sm:h-[680px] max-h-[92dvh] flex flex-col overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-ivory/10 flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-bold text-ivory">
                  Facturación ARCA en lote ({batchRows.length} ventas)
                </h3>
                <p className="text-[11px] text-ivory/55">
                  Completá o verificá los datos fiscales de cada venta antes de emitirlas todas juntas.
                </p>
              </div>
              <button
                type="button"
                disabled={batchRunning}
                onClick={() => setBatchModalOpen(false)}
                className="p-1.5 rounded-lg text-ivory/50 hover:text-ivory hover:bg-white/10 disabled:opacity-40"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3.5 sm:p-5 space-y-3">
              {batchRows.map((row, idx) => {
                const ivaOpts = getIvaOptionsForType(row.invoiceType);
                return (
                  <div
                    key={row.sale.id}
                    className={`rounded-xl border p-3.5 space-y-2.5 ${
                      row.status === 'ok'
                        ? 'bg-emerald-500/10 border-emerald-500/35'
                        : row.status === 'error'
                          ? 'bg-rose-500/10 border-rose-500/35'
                          : 'bg-navy/50 border-ivory/15'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-mono font-bold text-gold">#{row.sale.id.slice(-8).toUpperCase()}</span>
                        {row.sale.linkedOrder && (
                          <span className="px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-500/30 text-[10px] font-bold text-sky-400">
                            Pedido #{row.sale.linkedOrder.orderNumber}
                          </span>
                        )}
                        <span className="text-xs font-extrabold text-ivory tabular-nums">{fmt(row.sale.total)}</span>
                      </div>
                      <span className="text-[11px] font-bold">
                        {row.status === 'ok' && <span className="text-emerald-400">✓ Emitida</span>}
                        {row.status === 'emitting' && <span className="text-gold inline-flex items-center gap-1"><Loader2 className="w-3 h-3 animate-spin" /> Emitiendo...</span>}
                        {row.status === 'error' && <span className="text-rose-400">Error: {row.error}</span>}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
                      <div>
                        <label className="block text-[10px] text-ivory/50 mb-1">Comprobante</label>
                        <CustomSelect
                          value={row.invoiceType}
                          disabled={batchRunning || row.status === 'ok'}
                          onChange={(val) => {
                            const nextT = val as AfipDocType;
                            setBatchRows((prev) =>
                              prev.map((r, i) => {
                                if (i !== idx) return r;
                                const nextIva =
                                  nextT === 'AFIP_A'
                                    ? (r.condicionIva === '1' || r.condicionIva === '6' ? r.condicionIva : '1')
                                    : nextT === 'AFIP_B'
                                      ? (r.condicionIva === '1' || r.condicionIva === '6' ? '5' : r.condicionIva)
                                      : r.condicionIva;
                                const nextDocType = nextT === 'AFIP_A' ? '80' : r.docType;
                                return { ...r, invoiceType: nextT, condicionIva: nextIva, docType: nextDocType };
                              }),
                            );
                          }}
                          options={allowedAfipTypes.map((t) => ({
                            value: t,
                            label: t === 'AFIP_A' ? 'Factura A' : t === 'AFIP_B' ? 'Factura B' : 'Factura C',
                          }))}
                          buttonClassName="!py-1.5 !px-2.5 !text-xs !rounded-lg !border-ivory/15"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] text-ivory/50 mb-1">Condición IVA</label>
                        <CustomSelect
                          value={row.condicionIva}
                          disabled={batchRunning || row.status === 'ok'}
                          onChange={(val) =>
                            setBatchRows((prev) => prev.map((r, i) => (i === idx ? { ...r, condicionIva: val } : r)))
                          }
                          options={ivaOpts}
                          buttonClassName="!py-1.5 !px-2.5 !text-xs !rounded-lg !border-ivory/15"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] text-ivory/50 mb-1">Tipo doc.</label>
                        <CustomSelect
                          value={row.docType}
                          disabled={batchRunning || row.status === 'ok'}
                          onChange={(val) =>
                            setBatchRows((prev) => prev.map((r, i) => (i === idx ? { ...r, docType: val } : r)))
                          }
                          options={
                            row.invoiceType === 'AFIP_A'
                              ? [{ value: '80', label: 'CUIT' }]
                              : [
                                  { value: '99', label: 'Sin identificar' },
                                  { value: '96', label: 'DNI' },
                                  { value: '80', label: 'CUIT' },
                                ]
                          }
                          buttonClassName="!py-1.5 !px-2.5 !text-xs !rounded-lg !border-ivory/15"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] text-ivory/50 mb-1">CUIT / DNI</label>
                        <input
                          disabled={batchRunning || row.status === 'ok'}
                          value={row.docNumber}
                          onChange={(e) =>
                            setBatchRows((prev) => prev.map((r, i) => (i === idx ? { ...r, docNumber: e.target.value } : r)))
                          }
                          placeholder={row.invoiceType === 'AFIP_A' ? 'Obligatorio' : 'Opcional'}
                          className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-lg px-2.5 py-1.5 text-xs text-ivory outline-none disabled:opacity-50"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] text-ivory/50 mb-1">Razón social / Cliente</label>
                        <input
                          disabled={batchRunning || row.status === 'ok'}
                          value={row.recipientName}
                          onChange={(e) =>
                            setBatchRows((prev) => prev.map((r, i) => (i === idx ? { ...r, recipientName: e.target.value } : r)))
                          }
                          placeholder="Consumidor Final"
                          className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-lg px-2.5 py-1.5 text-xs text-ivory outline-none disabled:opacity-50"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="px-4 sm:px-5 py-3 border-t border-ivory/10 bg-navy/50 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <span className="text-xs text-ivory/60">
                {batchRows.filter((r) => r.status === 'ok').length} de {batchRows.length} emitida(s)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={batchRunning}
                  onClick={() => setBatchModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/80 disabled:opacity-40"
                >
                  Cerrar
                </button>
                <button
                  type="button"
                  disabled={batchRunning || batchRows.every((r) => r.status === 'ok')}
                  onClick={() => void handleRunBatchEmit()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold disabled:opacity-45"
                >
                  {batchRunning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  Emitir todas ({batchRows.filter((r) => r.status !== 'ok').length})
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── ARCA emit modal (con adaptación RI/Monotributo + Vista previa antes de emitir) ── */}
      {afipModal && (() => {
        const ivaOptions = getIvaOptionsForType(afipInvoiceType);
        const ivaLabel = ivaOptions.find((o) => o.value === afipCondicionIva)?.label ?? 'Consumidor Final';
        const docTypeLabel = afipRecipientDocType === '80' ? 'CUIT' : afipRecipientDocType === '96' ? 'DNI' : 'Sin identificar';
        const previewLetter = afipInvoiceType === 'AFIP_A' ? 'A' : afipInvoiceType === 'AFIP_B' ? 'B' : 'C';
        const previewCode = afipInvoiceType === 'AFIP_A' ? 'Cód. 01' : afipInvoiceType === 'AFIP_B' ? 'Cód. 06' : 'Cód. 11';
        const totalNum = Number(afipModal.sale.total) || 0;
        const estNeto = afipInvoiceType === 'AFIP_A' ? Math.round((totalNum / 1.21) * 100) / 100 : null;
        const estIva = estNeto !== null ? Math.round((totalNum - estNeto) * 100) / 100 : null;
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/70 backdrop-blur-sm">
            <div className="bg-navy border border-gold/20 rounded-3xl shadow-2xl w-full max-w-md max-h-[92dvh] overflow-y-auto p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-ivory">
                    {afipPreviewMode ? 'Vista previa de Factura ARCA' : 'Emitir Factura ARCA'}
                  </h3>
                  <p className="text-xs text-ivory/45 truncate">
                    Venta #{afipModal.sale.id.slice(-8).toUpperCase()} · {fmt(afipModal.sale.total)}
                    {isEmitterRI ? ' · Resp. Inscripto' : isEmitterMonoOrExento ? ' · Monotributo / Exento' : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => { setAfipModal(null); setAfipPreviewMode(false); }}
                  className="p-2 text-ivory/30 hover:text-ivory hover:bg-white/5 rounded-xl shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {afipPreviewMode ? (
                <div className="space-y-3">
                  <div className="rounded-xl bg-amber-500/15 border border-amber-500/35 px-3 py-2 text-[11px] font-semibold text-amber-300">
                    Vista previa — Todavía no fue enviada a ARCA. Revisá los datos y editá lo que necesites antes de emitir.
                  </div>

                  {/* Tarjeta simulación de comprobante */}
                  <div className="rounded-2xl bg-white text-slate-900 border border-slate-200 p-4 space-y-3 text-xs shadow-inner">
                    <div className="flex items-start justify-between gap-3 border-b-2 border-slate-900 pb-2.5">
                      <div className="min-w-0">
                        <p className="font-extrabold text-sm leading-tight truncate">{tenant?.name || 'Mi Comercio'}</p>
                        {afipMeta.cuit && <p className="text-[11px] text-slate-600">CUIT: {afipMeta.cuit}</p>}
                        {afipMeta.puntoVenta && (
                          <p className="text-[11px] text-slate-600">Pto. Vta.: {String(afipMeta.puntoVenta).padStart(4, '0')}</p>
                        )}
                      </div>
                      <div className="flex flex-col items-center shrink-0">
                        <div className="w-10 h-10 border-2 border-slate-900 rounded-lg flex items-center justify-center font-black text-xl leading-none">
                          {previewLetter}
                        </div>
                        <span className="text-[10px] font-bold text-slate-600 mt-0.5">{previewCode}</span>
                      </div>
                    </div>

                    <div className="space-y-1 text-[11px] border-b border-slate-200 pb-2.5">
                      <p><strong>Cliente:</strong> {afipRecipientName.trim() || 'Consumidor Final'}</p>
                      <p><strong>Condición IVA:</strong> {ivaLabel}</p>
                      <p>
                        <strong>Documento ({docTypeLabel}):</strong>{' '}
                        {afipRecipientDoc.trim() || (afipRecipientDocType === '99' ? 'Sin identificar' : 'Falta cargar')}
                      </p>
                      {afipRecipientAddress.trim() && (
                        <p><strong>Domicilio:</strong> {afipRecipientAddress.trim()}</p>
                      )}
                    </div>

                    <div className="space-y-1 border-b border-slate-200 pb-2.5 max-h-36 overflow-y-auto">
                      {afipModal.sale.items.map((it) => (
                        <div key={it.id} className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="truncate">
                            <strong>{fmtInvoiceQtyUnit(it)}</strong> · {it.product.name}
                          </span>
                          <span className="font-bold tabular-nums shrink-0">{fmt(it.subtotal)}</span>
                        </div>
                      ))}
                    </div>

                    <div className="space-y-0.5 text-right tabular-nums">
                      {estNeto !== null && estIva !== null && (
                        <>
                          <p className="text-[11px] text-slate-600">Neto gravado est.: {fmt(String(estNeto))}</p>
                          <p className="text-[11px] text-slate-600">IVA discriminado est.: {fmt(String(estIva))}</p>
                        </>
                      )}
                      <p className="text-base font-black text-slate-900 pt-1">TOTAL: {fmt(afipModal.sale.total)}</p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setAfipPreviewMode(false)}
                    className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-bold text-ivory transition-colors"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" /> Volver a editar datos
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs text-ivory/50 mb-1.5">Tipo de comprobante</label>
                    <div className={`grid gap-2 ${allowedAfipTypes.length === 1 ? 'grid-cols-1' : allowedAfipTypes.length === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}>
                      {allowedAfipTypes.map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => selectAfipInvoiceType(t)}
                          className={clsx(
                            'py-2 text-xs font-semibold rounded-xl border transition-colors',
                            afipInvoiceType === t
                              ? 'bg-gold text-navy border-gold'
                              : 'bg-white/5 text-ivory/60 border-white/10 hover:border-gold/30'
                          )}
                        >
                          {t === 'AFIP_C' ? 'Factura C' : t === 'AFIP_B' ? 'Factura B' : 'Factura A'}
                        </button>
                      ))}
                    </div>
                    <p className="text-[10px] text-ivory/45 mt-1.5">
                      {afipInvoiceType === 'AFIP_C'
                        ? 'Monotributistas / Exentos — Cód. 11 (sin discriminar IVA)'
                        : afipInvoiceType === 'AFIP_B'
                          ? 'Resp. Inscripto a Cons. Final / Exento — Cód. 06 (Ley 27.743)'
                          : 'Resp. Inscripto a RI / Monotributo — Cód. 01 (discrimina IVA, requiere CUIT)'}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs text-ivory/50 mb-1">Condición frente al IVA (RG 5616)</label>
                      <CustomSelect
                        value={afipCondicionIva}
                        onChange={setAfipCondicionIva}
                        options={ivaOptions}
                        buttonClassName="!py-2 !px-3 !text-xs !rounded-xl !border-gold/15"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-ivory/50 mb-1">Tipo de documento</label>
                      <CustomSelect
                        value={afipRecipientDocType}
                        onChange={setAfipRecipientDocType}
                        options={
                          afipInvoiceType === 'AFIP_A'
                            ? [{ value: '80', label: 'CUIT' }]
                            : [
                                { value: '99', label: 'Sin identificar' },
                                { value: '96', label: 'DNI' },
                                { value: '80', label: 'CUIT' },
                              ]
                        }
                        buttonClassName="!py-2 !px-3 !text-xs !rounded-xl !border-gold/15"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs text-ivory/50 mb-1">
                      CUIT / DNI{' '}
                      <span className="text-ivory/35">
                        {afipInvoiceType === 'AFIP_A' || afipRecipientDocType === '80'
                          ? '(obligatorio — 11 dígitos)'
                          : '(opcional · requerido en montos altos)'}
                      </span>
                    </label>
                    <input
                      value={afipRecipientDoc}
                      onChange={(e) => setAfipRecipientDoc(e.target.value)}
                      placeholder="ej: 20-12345678-9"
                      className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/20 text-sm rounded-xl px-4 py-2 outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs text-ivory/50 mb-1">Razón social / Cliente</label>
                    <input
                      value={afipRecipientName}
                      onChange={(e) => setAfipRecipientName(e.target.value)}
                      placeholder="ej: Empresa S.A. o Consumidor Final"
                      className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/20 text-sm rounded-xl px-4 py-2 outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs text-ivory/50 mb-1">Domicilio comercial <span className="text-ivory/30">(opcional)</span></label>
                    <input
                      value={afipRecipientAddress}
                      onChange={(e) => setAfipRecipientAddress(e.target.value)}
                      placeholder="ej: Av. San Martín 1234, CABA"
                      className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/20 text-sm rounded-xl px-4 py-2 outline-none"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => setAfipPreviewMode(true)}
                    className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-xs font-bold text-sky-400 transition-colors"
                  >
                    <Eye className="w-3.5 h-3.5" /> Vista previa antes de emitir
                  </button>
                </div>
              )}

              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => handleEmitAfip('none')}
                  disabled={afipSaving}
                  className="flex items-center justify-center gap-1.5 py-2.5 px-2 text-xs font-bold bg-white/10 hover:bg-white/15 border border-ivory/15 text-ivory rounded-xl transition-colors disabled:opacity-50"
                >
                  {afipSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  {afipSaving ? 'Facturando...' : 'Solo emitir'}
                </button>
                <button
                  type="button"
                  onClick={() => handleEmitAfip('whatsapp')}
                  disabled={afipSaving}
                  className="flex items-center justify-center gap-1.5 py-2.5 px-2 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl transition-colors disabled:opacity-50"
                >
                  {afipSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <MessageCircle className="w-3.5 h-3.5" />}
                  {afipSaving ? 'Facturando...' : 'WhatsApp'}
                </button>
                <button
                  type="button"
                  onClick={() => handleEmitAfip('print')}
                  disabled={afipSaving}
                  className="flex items-center justify-center gap-1.5 py-2.5 px-2 text-xs font-extrabold bg-gold hover:bg-gold-light text-navy rounded-xl transition-colors disabled:opacity-50"
                >
                  {afipSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Printer className="w-3.5 h-3.5" />}
                  {afipSaving ? 'Facturando...' : 'Imprimir'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ── WhatsApp send modal ── */}
      {waModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="bg-navy border border-emerald-500/30 rounded-3xl shadow-2xl w-full max-w-sm p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-ivory flex items-center gap-2">
                  <MessageCircle className="w-4 h-4 text-emerald-400" />
                  Enviar por WhatsApp
                </h3>
                <p className="text-xs text-ivory/45 mt-0.5">
                  Comprobante #{String(waModal.doc.invoiceNumber ?? 0).padStart(6, '0')} · {fmt(waModal.sale.total)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setWaModal(null)}
                className="p-2 text-ivory/35 hover:text-ivory hover:bg-white/5 rounded-xl"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              <label className="block text-xs text-ivory/60">
                WhatsApp del cliente
              </label>
              <input
                type="tel"
                value={waPhone}
                onChange={(e) => setWaPhone(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') handleSendWhatsAppDoc(); }}
                placeholder="Ej: 11 5555-1234 o +5491155551234"
                autoFocus
                className="w-full bg-white/5 border border-ivory/15 focus:border-emerald-400/60 text-ivory placeholder-ivory/25 text-sm rounded-xl px-4 py-2.5 outline-none"
              />
              <p className="text-[11px] text-ivory/40">
                Se envía en PDF desde el WhatsApp vinculado de tu comercio (o abre WhatsApp directo si aún no lo vinculaste).
              </p>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setWaModal(null)}
                className="flex-1 py-2.5 text-sm text-ivory/55 hover:text-ivory bg-white/5 border border-white/10 rounded-xl transition-colors"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleSendWhatsAppDoc}
                disabled={waSending || !waPhone.trim()}
                className="flex-1 flex items-center justify-center gap-2 py-2.5 text-sm font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl transition-colors disabled:opacity-50"
              >
                {waSending ? <Loader2 className="w-4 h-4 animate-spin" /> : <MessageCircle className="w-4 h-4" />}
                {waSending ? 'Enviando...' : 'Enviar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Doc modal (REMITO / MANUAL) ── */}
      {docModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="bg-navy border border-gold/20 rounded-3xl shadow-2xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-ivory">
                  {docModal.type === 'REMITO' ? 'Emitir Remito' : 'Emitir Factura Interna'}
                </h3>
                <p className="text-xs text-ivory/40">Venta #{docModal.sale.id.slice(-8).toUpperCase()} · {fmt(docModal.sale.total)}</p>
              </div>
              <button onClick={() => setDocModal(null)} className="p-2 text-ivory/30 hover:text-ivory hover:bg-white/5 rounded-xl">
                <X className="w-4 h-4" />
              </button>
            </div>

            {docModal.type === 'MANUAL' && (
              <div className="flex items-start gap-2 bg-amber-500/10 border border-amber-500/20 rounded-xl px-3 py-2">
                <FileText className="w-3.5 h-3.5 text-amber-400 flex-shrink-0 mt-0.5" />
                <p className="text-xs text-amber-300/80">Factura interna — <strong>no tiene validez fiscal</strong>. No reemplaza una factura ARCA.</p>
              </div>
            )}

            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs text-ivory/50 mb-1">Condición frente al IVA</label>
                  <CustomSelect
                    value={docCondicionIva}
                    onChange={setDocCondicionIva}
                    options={[
                      { value: '5', label: 'Consumidor Final' },
                      { value: '1', label: 'IVA Responsable Inscripto' },
                      { value: '6', label: 'Responsable Monotributo' },
                      { value: '4', label: 'IVA Sujeto Exento' },
                    ]}
                    buttonClassName="!py-2 !px-3 !text-xs !rounded-xl !border-gold/15"
                  />
                </div>
                <div>
                  <label className="block text-xs text-ivory/50 mb-1">Tipo de documento</label>
                  <CustomSelect
                    value={docRecipientDocType}
                    onChange={setDocRecipientDocType}
                    options={[
                      { value: '99', label: 'Sin identificar' },
                      { value: '96', label: 'DNI' },
                      { value: '80', label: 'CUIT' },
                    ]}
                    buttonClassName="!py-2 !px-3 !text-xs !rounded-xl !border-gold/15"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs text-ivory/50 mb-1">CUIT / DNI <span className="text-ivory/30">(opcional)</span></label>
                <input value={recipientDoc} onChange={(e) => setRecipientDoc(e.target.value)}
                  placeholder="ej: 20-12345678-9"
                  className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/20 text-sm rounded-xl px-4 py-2 outline-none" />
              </div>
              <div>
                <label className="block text-xs text-ivory/50 mb-1">Razón social / Cliente</label>
                <input value={recipientName} onChange={(e) => setRecipientName(e.target.value)}
                  placeholder="ej: Juan Pérez / Empresa S.A."
                  className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/20 text-sm rounded-xl px-4 py-2 outline-none" />
              </div>
              <div>
                <label className="block text-xs text-ivory/50 mb-1">Domicilio comercial <span className="text-ivory/30">(opcional)</span></label>
                <input value={docRecipientAddress} onChange={(e) => setDocRecipientAddress(e.target.value)}
                  placeholder="ej: Av. San Martín 1234, CABA"
                  className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/20 text-sm rounded-xl px-4 py-2 outline-none" />
              </div>
              <div>
                <label className="block text-xs text-ivory/50 mb-1">Observaciones <span className="text-ivory/30">(opcional)</span></label>
                <input value={docNotes} onChange={(e) => setDocNotes(e.target.value)}
                  placeholder="Referencia, remito o nota interna..."
                  className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/20 text-sm rounded-xl px-4 py-2 outline-none" />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => handleIssueDoc('none')}
                disabled={docSaving}
                className="flex items-center justify-center gap-1.5 py-2.5 px-2 text-xs font-bold bg-white/10 hover:bg-white/15 text-ivory rounded-xl transition-colors disabled:opacity-50"
              >
                {docSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />}
                Solo emitir
              </button>
              <button
                type="button"
                onClick={() => handleIssueDoc('whatsapp')}
                disabled={docSaving}
                className="flex items-center justify-center gap-1.5 py-2.5 px-2 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl transition-colors disabled:opacity-50"
              >
                {docSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <MessageCircle className="w-3.5 h-3.5" />}
                WhatsApp
              </button>
              <button
                type="button"
                onClick={() => handleIssueDoc('print')}
                disabled={docSaving}
                className={clsx(
                  'flex items-center justify-center gap-1.5 py-2.5 px-2 text-xs font-bold rounded-xl transition-colors disabled:opacity-50',
                  docModal.type === 'REMITO'
                    ? 'bg-blue-500 hover:bg-blue-600 text-white'
                    : 'bg-purple-500 hover:bg-purple-600 text-white',
                )}
              >
                {docSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Printer className="w-3.5 h-3.5" />}
                Imprimir
              </button>
            </div>
          </div>
        </div>
      )}

      {meta && meta.pages > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-ivory/40">
            Página {meta.page} de {meta.pages}
          </p>
          <div className="flex items-center gap-1 flex-wrap">
            <button
              onClick={() => setPage((p) => p - 1)}
              disabled={meta.page <= 1}
              className="flex items-center gap-1 px-3 py-1.5 text-xs text-ivory/40 hover:text-ivory bg-navy-light border border-gold/10 rounded-lg disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
            >
              <ChevronLeft className="w-3.5 h-3.5" /> Anterior
            </button>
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
      </>)}
      {ivaExportOpen && (
        <IvaDigitalExportModal onClose={() => setIvaExportOpen(false)} />
      )}
      {proformaOpen && (
        <QuickProformaModal
          initialItems={
            proformaSale
              ? proformaSale.items.map((it) => ({
                  productId: (it as { productId?: string }).productId ?? it.id,
                  name: it.product.name,
                  quantity: it.quantity,
                  unitPrice: Number(it.unitPrice),
                }))
              : []
          }
          initialClientName={proformaSale?.recipientName ?? proformaSale?.client?.name ?? ''}
          initialClientDoc={proformaSale?.recipientDoc ?? ''}
          initialClientPhone={proformaSale?.client?.phone ?? ''}
          onClose={() => {
            setProformaOpen(false);
            setProformaSale(null);
          }}
          onSaved={() => load(page)}
        />
      )}
    </div>
  );
}
