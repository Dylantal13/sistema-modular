'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  X, Download, FileText, Loader2, Calculator, CreditCard, TrendingUp,
  Plus, Trash2, CheckCircle2, ShieldCheck, Printer, MessageCircle,
  CheckSquare, Square, ChevronDown, ChevronUp, Receipt,
} from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { CustomDatePicker } from '@/components/ui/CustomDatePicker';
import IvaDigitalExportModal from '@/components/billing/IvaDigitalExportModal';
import { exportSheetsToExcel } from '@/lib/excel-io';
import { renderAfipQrSvg } from '@/lib/ticket-printer';

interface AccountantPackData {
  period: { from: string; to: string };
  tenant: { name: string; taxCondition: string; ivaPct: number; iibbPct: number };
  ivaSummary: {
    salesCount: number;
    salesGross: number;
    salesNet: number;
    ivaDebito: number;
    purchasesCount: number;
    purchasesGross: number;
    purchasesNet: number;
    ivaCredito: number;
    ivaBalance: number;
  };
  iibbSummary: { taxableBase: number; ratePct: number; estimatedTax: number };
  paymentMethods: Array<{ method: string; count: number; total: number }>;
  incomeStatement: { netRevenue: number; purchasesCost: number; operatingExpenses: number; netResult: number };
  documents: Array<{
    id: string;
    date: string;
    docType: string;
    puntoVenta: number | null;
    invoiceNumber: number | null;
    recipientName: string | null;
    recipientDoc: string | null;
    total: number;
    cae: string | null;
  }>;
  purchasesBook: Array<{
    id: string;
    date: string;
    supplierName: string;
    supplierCuit: string | null;
    total: number;
    paymentStatus: string;
  }>;
  ivaDigitalTxt: string;
}

interface RecentSaleOption {
  id: string;
  total: string | number;
  paymentMethod: string;
  createdAt: string;
  recipientName?: string | null;
  recipientDoc?: string | null;
  client?: { name: string; phone?: string | null } | null;
  items?: Array<{ quantity: number; product?: { name: string } }>;
}

interface ManualItemDraft {
  id: string;
  description: string;
  quantity: string;
  unitPrice: string;
  ivaRate: 'IVA_21' | 'IVA_105' | 'IVA_27' | 'IVA_0';
}

interface Props {
  initialTab?: 'pack' | 'manual';
  onClose: () => void;
  onInvoiceCreated?: () => void;
  onOpenIvaDigital?: () => void;
}

const fmtARS = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 2 }).format(n);

const IVA_RATE_PCT: Record<ManualItemDraft['ivaRate'], number> = {
  IVA_21: 21,
  IVA_105: 10.5,
  IVA_27: 27,
  IVA_0: 0,
};

const ACCOUNTING_SUBTAB_KEY = 'sm_billing_accounting_tab';

export default function AccountantPackModal({ initialTab = 'pack', onClose, onInvoiceCreated }: Props) {
  const tab = initialTab;
  const [accountingSubTab, setAccountingSubTab] = useState<'iva_digital' | 'reports'>(() => {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem(ACCOUNTING_SUBTAB_KEY);
      if (saved === 'iva_digital' || saved === 'reports') return saved;
    }
    return 'iva_digital';
  });

  const handleSelectAccountingSubTab = (next: 'iva_digital' | 'reports') => {
    setAccountingSubTab(next);
    try {
      window.localStorage.setItem(ACCOUNTING_SUBTAB_KEY, next);
    } catch { /* ignore */ }
  };
  const [fromDate, setFromDate] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1).toLocaleDateString('en-CA');
  });
  const [toDate, setToDate] = useState(() => new Date().toLocaleDateString('en-CA'));
  const [pack, setPack] = useState<AccountantPackData | null>(null);
  const [loading, setLoading] = useState(false);

  // Factura manual completa (ARCA real)
  const [docType, setDocType] = useState<'AFIP_A' | 'AFIP_B' | 'AFIP_C' | 'REMITO' | 'INTERNAL'>('AFIP_C');
  const [condicionIva, setCondicionIva] = useState<string>('5'); // 5=CF, 1=RI, 6=Monotributo, 4=Exento
  const [recipientDocType, setRecipientDocType] = useState<string>('99'); // 99=CF, 96=DNI, 80=CUIT
  const [recipientName, setRecipientName] = useState('');
  const [recipientDoc, setRecipientDoc] = useState('');
  const [recipientAddress, setRecipientAddress] = useState('');
  const [recipientPhone, setRecipientPhone] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'TRANSFER' | 'CASH' | 'CARD'>('TRANSFER');
  const [conceptType, setConceptType] = useState<'PRODUCTS' | 'SERVICES' | 'BOTH'>('PRODUCTS');
  const [serviceFrom, setServiceFrom] = useState('');
  const [serviceTo, setServiceTo] = useState('');
  const [paymentDueDate, setPaymentDueDate] = useState('');
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<ManualItemDraft[]>([
    { id: '1', description: '', quantity: '1', unitPrice: '', ivaRate: 'IVA_21' },
  ]);
  const [emitting, setEmitting] = useState(false);

  // Selector de últimos movimientos para sumar en Factura Manual
  const [recentSales, setRecentSales] = useState<RecentSaleOption[]>([]);
  const [loadingRecent, setLoadingRecent] = useState(false);
  const [recentLoaded, setRecentLoaded] = useState(false);
  const [showRecentPicker, setShowRecentPicker] = useState(true);
  const [selectedSaleIds, setSelectedSaleIds] = useState<string[]>([]);
  const [groupAsVarios, setGroupAsVarios] = useState(true);

  const loadRecentSales = useCallback(async () => {
    setLoadingRecent(true);
    try {
      const { data } = await api.get<{ data?: RecentSaleOption[] }>('/billing/sales?page=1&limit=20');
      setRecentSales(Array.isArray(data?.data) ? data.data : []);
      setRecentLoaded(true);
    } catch {
      setRecentSales([]);
    } finally {
      setLoadingRecent(false);
    }
  }, []);

  useEffect(() => {
    if (tab === 'manual' && !recentLoaded) loadRecentSales();
  }, [tab, recentLoaded, loadRecentSales]);

  const applySelectedSalesToItems = useCallback(
    (ids: string[], asVarios: boolean, salesList: RecentSaleOption[]) => {
      const chosen = salesList.filter((s) => ids.includes(s.id));
      if (chosen.length === 0) return;
      const sum = Math.round(chosen.reduce((acc, s) => acc + (Number(s.total) || 0), 0) * 100) / 100;
      if (asVarios) {
        setItems([
          {
            id: 'varios-sum',
            description: 'Varios',
            quantity: '1',
            unitPrice: String(sum),
            ivaRate: 'IVA_21',
          },
        ]);
      } else {
        setItems(
          chosen.map((s) => {
            const label =
              s.client?.name ||
              s.recipientName ||
              (s.items?.length ? s.items.slice(0, 2).map((i) => `${i.quantity}x ${i.product?.name ?? 'Prod.'}`).join(', ') : `Venta #${s.id.slice(-6).toUpperCase()}`);
            return {
              id: `sale-${s.id}`,
              description: `Mov. #${s.id.slice(-6).toUpperCase()} - ${label}`.slice(0, 120),
              quantity: '1',
              unitPrice: String(Math.round((Number(s.total) || 0) * 100) / 100),
              ivaRate: 'IVA_21',
            };
          }),
        );
      }
      // Completar cliente / WhatsApp si están vacíos y el movimiento tiene datos
      const firstWithClient = chosen.find((s) => s.client?.name || s.recipientName);
      if (firstWithClient) {
        setRecipientName((prev) => prev.trim() ? prev : (firstWithClient.client?.name || firstWithClient.recipientName || 'Consumidor Final'));
        if (firstWithClient.recipientDoc) {
          setRecipientDoc((prev) => prev.trim() ? prev : (firstWithClient.recipientDoc ?? ''));
        }
        if (firstWithClient.client?.phone) {
          setRecipientPhone((prev) => prev.trim() ? prev : (firstWithClient.client?.phone ?? ''));
        }
      } else {
        setRecipientName((prev) => (prev.trim() ? prev : 'Consumidor Final'));
      }
    },
    [],
  );

  const toggleSaleSelection = (saleId: string) => {
    setSelectedSaleIds((prev) => {
      const next = prev.includes(saleId) ? prev.filter((id) => id !== saleId) : [...prev, saleId];
      if (next.length > 0) {
        applySelectedSalesToItems(next, groupAsVarios, recentSales);
      }
      return next;
    });
  };

  const handleToggleGroupAsVarios = (nextVal: boolean) => {
    setGroupAsVarios(nextVal);
    if (selectedSaleIds.length > 0) {
      applySelectedSalesToItems(selectedSaleIds, nextVal, recentSales);
    } else if (nextVal) {
      setItems((prev) => {
        const currentTotal = Math.round(
          prev.reduce((acc, it) => acc + (parseFloat(it.quantity.replace(',', '.')) || 0) * (parseFloat(it.unitPrice.replace(',', '.')) || 0), 0) * 100,
        ) / 100;
        return [
          {
            id: 'varios-sum',
            description: 'Varios',
            quantity: '1',
            unitPrice: currentTotal > 0 ? String(currentTotal) : (prev[0]?.unitPrice ?? ''),
            ivaRate: 'IVA_21',
          },
        ];
      });
    }
  };

  const selectedSalesTotal = useMemo(
    () =>
      recentSales
        .filter((s) => selectedSaleIds.includes(s.id))
        .reduce((acc, s) => acc + (Number(s.total) || 0), 0),
    [recentSales, selectedSaleIds],
  );

  const loadPack = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get<AccountantPackData>(
        `/billing/accountant-pack?from=${encodeURIComponent(fromDate)}&to=${encodeURIComponent(toDate)}`,
      );
      setPack(data);
    } catch {
      toast.error('No se pudo generar el paquete contable');
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate]);

  useEffect(() => {
    if (tab === 'pack') loadPack();
  }, [tab, loadPack]);

  // Ajustar automáticamente CUIT y RI si elige Factura A
  useEffect(() => {
    if (docType === 'AFIP_A') {
      setRecipientDocType('80');
      if (condicionIva === '5') setCondicionIva('1');
    }
  }, [docType, condicionIva]);

  const buildSheets = () => {
    if (!pack) return null;
    return {
      resumenIvaIibb: {
        name: 'Resumen IVA e IIBB',
        rows: [
          { Concepto: 'Ventas Brutas', Importe: pack.ivaSummary.salesGross },
          { Concepto: 'Ventas Netas Gravadas', Importe: pack.ivaSummary.salesNet },
          { Concepto: `IVA Débito Fiscal (${pack.tenant.ivaPct}%)`, Importe: pack.ivaSummary.ivaDebito },
          { Concepto: 'Compras Brutas', Importe: pack.ivaSummary.purchasesGross },
          { Concepto: 'Compras Netas', Importe: pack.ivaSummary.purchasesNet },
          { Concepto: 'IVA Crédito Fiscal', Importe: pack.ivaSummary.ivaCredito },
          { Concepto: 'Saldo Técnico IVA', Importe: pack.ivaSummary.ivaBalance },
          { Concepto: `Base Imponible IIBB`, Importe: pack.iibbSummary.taxableBase },
          { Concepto: `IIBB Estimado (${pack.iibbSummary.ratePct}%)`, Importe: pack.iibbSummary.estimatedTax },
        ],
      },
      iibbOnly: {
        name: 'Resumen IIBB',
        rows: [
          { Concepto: 'Período Desde', Valor: fromDate },
          { Concepto: 'Período Hasta', Valor: toDate },
          { Concepto: 'Base Imponible Neta Gravada', Valor: pack.iibbSummary.taxableBase },
          { Concepto: 'Alícuota IIBB (%)', Valor: pack.iibbSummary.ratePct },
          { Concepto: 'Impuesto IIBB Estimado ($)', Valor: pack.iibbSummary.estimatedTax },
        ],
      },
      libroVentas: {
        name: 'Libro IVA Ventas',
        rows: pack.documents.map((d) => ({
          Fecha: new Date(d.date).toLocaleDateString('es-AR'),
          Tipo: d.docType,
          Numero: `${String(d.puntoVenta ?? 1).padStart(4, '0')}-${String(d.invoiceNumber ?? 0).padStart(8, '0')}`,
          Cliente: d.recipientName || 'Consumidor Final',
          Documento: d.recipientDoc || '',
          Total: d.total,
          CAE: d.cae || '',
        })),
      },
      libroCompras: {
        name: 'Libro IVA Compras',
        rows: pack.purchasesBook.map((p) => ({
          Fecha: new Date(p.date).toLocaleDateString('es-AR'),
          Proveedor: p.supplierName,
          CUIT: p.supplierCuit || '',
          Total: p.total,
          Estado: p.paymentStatus,
        })),
      },
      mediosPago: {
        name: 'Medios de Pago',
        rows: pack.paymentMethods.map((m) => ({
          Medio: m.method,
          Operaciones: m.count,
          Total: m.total,
        })),
      },
      resultados: {
        name: 'Ingresos y Egresos',
        rows: [
          { Concepto: 'Ingresos Netos (Ventas)', Importe: pack.incomeStatement.netRevenue },
          { Concepto: 'Costo de Compras Netas', Importe: -pack.incomeStatement.purchasesCost },
          { Concepto: 'Gastos Operativos', Importe: -pack.incomeStatement.operatingExpenses },
          { Concepto: 'Resultado Operativo Neto', Importe: pack.incomeStatement.netResult },
        ],
      },
    };
  };

  const downloadSingleSheet = async (
    key: 'resumenIvaIibb' | 'iibbOnly' | 'libroVentas' | 'libroCompras' | 'mediosPago' | 'resultados',
    filenameBase: string,
    label: string,
  ) => {
    const sheets = buildSheets();
    if (!sheets) return;
    try {
      await exportSheetsToExcel([sheets[key]], `${filenameBase}-${fromDate}-a-${toDate}.xlsx`);
      toast.success(`${label} descargado`);
    } catch {
      toast.error(`Error al exportar ${label}`);
    }
  };

  const handleDownloadFullPackXlsx = async () => {
    const sheets = buildSheets();
    if (!sheets) return;
    try {
      await exportSheetsToExcel(
        [sheets.resumenIvaIibb, sheets.libroVentas, sheets.libroCompras, sheets.mediosPago, sheets.resultados],
        `paquete-contador-completo-${fromDate}-a-${toDate}.xlsx`,
      );
      toast.success('Paquete contable completo descargado');
    } catch {
      toast.error('Error al exportar Excel completo');
    }
  };

  const handleDownloadIvaDigitalTxt = () => {
    if (!pack) return;
    const blob = new Blob([pack.ivaDigitalTxt || ''], { type: 'text/plain;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `LIBRO_IVA_DIGITAL_VENTAS_${fromDate}_a_${toDate}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('TXT Libro IVA Digital (RG 4597) descargado');
  };

  const totalsBreakdown = useMemo(() => {
    let gross = 0;
    let net = 0;
    let tax = 0;
    for (const it of items) {
      const q = parseFloat(it.quantity.replace(',', '.')) || 0;
      const p = parseFloat(it.unitPrice.replace(',', '.')) || 0;
      const lineGross = Math.max(0, q * p);
      gross += lineGross;
      const pct = docType === 'AFIP_C' || docType === 'REMITO' || docType === 'INTERNAL' ? 0 : IVA_RATE_PCT[it.ivaRate];
      const lineNet = pct > 0 ? lineGross / (1 + pct / 100) : lineGross;
      net += lineNet;
      tax += lineGross - lineNet;
    }
    return {
      gross: Math.round(gross * 100) / 100,
      net: Math.round(net * 100) / 100,
      tax: Math.round(tax * 100) / 100,
    };
  }, [items, docType]);

  const handlePrintAccountantSummary = () => {
    if (!pack) return;
    const win = window.open('', '_blank', 'width=860,height=740');
    if (!win) return;
    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const pmRows = pack.paymentMethods
      .map((m) => `<tr><td>${esc(m.method)}</td><td style="text-align:right">${m.count}</td><td style="text-align:right"><strong>${fmtARS(m.total)}</strong></td></tr>`)
      .join('');
    win.document.write(`<!doctype html><html><head><meta charset="utf-8"/><title>Resumen Contable ${esc(fromDate)} a ${esc(toDate)}</title><style>
      body{font-family:system-ui,sans-serif;font-size:12px;color:#111;padding:24px;max-width:780px;margin:0 auto;}
      h1{font-size:18px;margin:0 0 4px;} h2{font-size:13px;margin:16px 0 6px;border-bottom:1.5px solid #222;padding-bottom:3px;}
      table{width:100%;border-collapse:collapse;margin-bottom:10px;} th,td{border:1px solid #d1d5db;padding:6px 8px;} th{background:#f3f4f6;text-align:left;}
    </style></head><body>
      <h1>Resumen Contable — ${esc(pack.tenant.name)}</h1>
      <div style="color:#555;margin-bottom:12px;">Período: ${esc(fromDate)} a ${esc(toDate)} · Condición: ${esc(pack.tenant.taxCondition)}</div>
      <h2>Resumen IVA (Ventas y Compras)</h2>
      <table><tbody>
        <tr><td>Ventas Brutas (${pack.ivaSummary.salesCount})</td><td style="text-align:right">${fmtARS(pack.ivaSummary.salesGross)}</td></tr>
        <tr><td>IVA Débito Fiscal (${pack.tenant.ivaPct}%)</td><td style="text-align:right">${fmtARS(pack.ivaSummary.ivaDebito)}</td></tr>
        <tr><td>Compras Brutas (${pack.ivaSummary.purchasesCount})</td><td style="text-align:right">${fmtARS(pack.ivaSummary.purchasesGross)}</td></tr>
        <tr><td>IVA Crédito Fiscal</td><td style="text-align:right">${fmtARS(pack.ivaSummary.ivaCredito)}</td></tr>
        <tr><td><strong>Saldo Técnico IVA</strong></td><td style="text-align:right"><strong>${fmtARS(pack.ivaSummary.ivaBalance)}</strong></td></tr>
      </tbody></table>
      <h2>Ingresos Brutos (IIBB)</h2>
      <table><tbody>
        <tr><td>Base Imponible Neta</td><td style="text-align:right">${fmtARS(pack.iibbSummary.taxableBase)}</td></tr>
        <tr><td>Alícuota configurada</td><td style="text-align:right">${pack.iibbSummary.ratePct}%</td></tr>
        <tr><td><strong>IIBB Estimado</strong></td><td style="text-align:right"><strong>${fmtARS(pack.iibbSummary.estimatedTax)}</strong></td></tr>
      </tbody></table>
      <h2>Conciliación Medios de Pago</h2>
      <table><thead><tr><th>Medio</th><th style="text-align:right">Ops.</th><th style="text-align:right">Total</th></tr></thead><tbody>${pmRows || '<tr><td colspan="3">Sin ventas</td></tr>'}</tbody></table>
      <h2>Cuadro de Resultados</h2>
      <table><tbody>
        <tr><td>Ingresos Netos</td><td style="text-align:right">${fmtARS(pack.incomeStatement.netRevenue)}</td></tr>
        <tr><td>Compras Netas</td><td style="text-align:right">-${fmtARS(pack.incomeStatement.purchasesCost)}</td></tr>
        <tr><td>Gastos Operativos</td><td style="text-align:right">-${fmtARS(pack.incomeStatement.operatingExpenses)}</td></tr>
        <tr><td><strong>Resultado Operativo Neto</strong></td><td style="text-align:right"><strong>${fmtARS(pack.incomeStatement.netResult)}</strong></td></tr>
      </tbody></table>
      <script>window.onload=function(){window.print();};</script>
    </body></html>`);
    win.document.close();
  };

  const printManualVoucher = (
    nro: string,
    cae: string | null | undefined,
    caeExpiry: string | null | undefined,
    qrUrl: string | null | undefined,
    cleanItems: Array<{ description: string; quantity: number; unitPrice: number; ivaRate: string }>,
  ) => {
    const win = window.open('', '_blank', 'width=840,height=740');
    if (!win) return;
    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const condLabel: Record<string, string> = {
      '5': 'Consumidor Final',
      '1': 'IVA Responsable Inscripto',
      '6': 'Responsable Monotributo',
      '4': 'IVA Sujeto Exento',
    };
    const qrSvg = qrUrl ? renderAfipQrSvg(qrUrl, 96) : '';
    const rows = cleanItems
      .map(
        (it) => `<tr>
          <td>${esc(it.description)}</td>
          <td style="text-align:right">${it.quantity}</td>
          <td style="text-align:right">${fmtARS(it.unitPrice)}</td>
          <td style="text-align:right"><strong>${fmtARS(it.quantity * it.unitPrice)}</strong></td>
        </tr>`,
      )
      .join('');
    win.document.write(`<!doctype html><html><head><meta charset="utf-8"/><title>${esc(docType.replace('_', ' '))} ${esc(nro)}</title><style>
      body{font-family:system-ui,sans-serif;font-size:12px;color:#111;padding:24px;max-width:780px;margin:0 auto;}
      .head{display:flex;justify-content:space-between;border-bottom:2px solid #111;padding-bottom:10px;margin-bottom:12px;}
      table{width:100%;border-collapse:collapse;margin:12px 0;} th,td{border:1px solid #d1d5db;padding:7px 9px;} th{background:#f3f4f6;text-align:left;}
      .tot{text-align:right;font-size:17px;font-weight:900;margin-top:8px;}
      .fiscal-foot{margin-top:16px;padding:10px;border:1px solid #222;display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:11px;}
    </style></head><body>
      <div class="head">
        <div><h1 style="margin:0;font-size:19px;">${esc(pack?.tenant.name || 'Comprobante')}</h1><div>Condición: ${esc(pack?.tenant.taxCondition || '')}</div></div>
        <div style="text-align:right"><div style="font-size:15px;font-weight:900;">${esc(docType.replace('_', ' '))}</div><div>N° ${esc(nro)}</div><div>Fecha: ${new Date().toLocaleDateString('es-AR')}</div></div>
      </div>
      <div><strong>Cliente / Razón Social:</strong> ${esc(recipientName.trim())}</div>
      <div><strong>Condición IVA:</strong> ${esc(condLabel[condicionIva] || 'Consumidor Final')}${recipientDoc.trim() ? ` · <strong>Doc:</strong> ${esc(recipientDoc.trim())}` : ''}</div>
      ${recipientAddress.trim() ? `<div><strong>Domicilio:</strong> ${esc(recipientAddress.trim())}</div>` : ''}
      <table><thead><tr><th>Descripción</th><th style="text-align:right">Cant.</th><th style="text-align:right">Unitario</th><th style="text-align:right">Subtotal</th></tr></thead><tbody>${rows}</tbody></table>
      ${docType !== 'AFIP_C' && docType !== 'REMITO' && docType !== 'INTERNAL' ? `<div style="text-align:right;">Neto Gravado: ${fmtARS(totalsBreakdown.net)} · IVA: ${fmtARS(totalsBreakdown.tax)}</div>` : ''}
      <div class="tot">TOTAL: ${fmtARS(totalsBreakdown.gross)}</div>
      ${cae ? `<div class="fiscal-foot"><div><div><strong>Comprobante Autorizado por ARCA (ex AFIP)</strong></div><div><strong>CAE N°:</strong> ${esc(cae)}</div>${caeExpiry ? `<div><strong>Fecha de Vto. de CAE:</strong> ${new Date(caeExpiry).toLocaleDateString('es-AR')}</div>` : ''}</div>${qrSvg ? `<div>${qrSvg}</div>` : ''}</div>` : ''}
      <script>window.onload=function(){window.print();};</script>
    </body></html>`);
    win.document.close();
  };

  const openManualWhatsApp = (
    nro: string,
    cae: string | null | undefined,
    cleanItems: Array<{ description: string; quantity: number; unitPrice: number }>,
  ) => {
    const labelMap: Record<typeof docType, string> = {
      AFIP_A: 'Factura A',
      AFIP_B: 'Factura B',
      AFIP_C: 'Factura C',
      REMITO: 'Remito',
      INTERNAL: 'Comprobante Interno',
    };
    const itemsText = cleanItems
      .slice(0, 8)
      .map((i) => `• ${i.quantity}x ${i.description} (${fmtARS(i.quantity * i.unitPrice)})`)
      .join('\n');
    const msg = [
      `*${pack?.tenant.name || 'Comprobante'}*`,
      `${labelMap[docType]} N° ${nro}`,
      `Cliente: ${recipientName.trim() || 'Consumidor Final'}`,
      `Total: *${fmtARS(totalsBreakdown.gross)}*`,
      cae ? `CAE: ${cae}` : null,
      itemsText ? `\n${itemsText}` : null,
      '\n¡Gracias!',
    ].filter(Boolean).join('\n');
    const digits = recipientPhone.replace(/\D/g, '');
    const waUrl = digits.length >= 6
      ? `https://wa.me/${digits.startsWith('54') ? digits : `549${digits}`}?text=${encodeURIComponent(msg)}`
      : `https://wa.me/?text=${encodeURIComponent(msg)}`;
    window.open(waUrl, '_blank', 'noopener,noreferrer');
  };

  const handleEmitManual = async (e: React.FormEvent, postAction: 'none' | 'print' | 'whatsapp' = 'none') => {
    e.preventDefault();
    const cleanItems = items
      .map((it) => ({
        description: it.description.trim(),
        quantity: parseFloat(it.quantity.replace(',', '.')) || 0,
        unitPrice: parseFloat(it.unitPrice.replace(',', '.')) || 0,
        ivaRate: it.ivaRate,
      }))
      .filter((it) => it.description.length > 0 && it.quantity > 0 && it.unitPrice > 0);

    if (!recipientName.trim() || cleanItems.length === 0) {
      toast.warning('Completá Razón Social y al menos un ítem con descripción, cantidad y precio');
      return;
    }
    setEmitting(true);
    try {
      const { data } = await api.post('/billing/manual-invoice', {
        docType,
        recipientName: recipientName.trim(),
        recipientDocType: Number(recipientDocType),
        recipientDoc: recipientDoc.trim() || null,
        condicionIvaReceptor: Number(condicionIva),
        recipientAddress: recipientAddress.trim() || null,
        paymentMethod,
        conceptType,
        serviceFrom: serviceFrom || null,
        serviceTo: serviceTo || null,
        paymentDueDate: paymentDueDate || null,
        items: cleanItems,
        notes: notes.trim() || null,
      });
      if (data?.queued) {
        toast.info(data.message || 'Factura encolada para reintento automático con ARCA');
      } else {
        const cae = data?.document?.cae;
        const nro = `${String(data?.document?.puntoVenta ?? 1).padStart(4, '0')}-${String(data?.document?.invoiceNumber ?? 0).padStart(8, '0')}`;
        toast.success(
          cae
            ? `Factura ${nro} autorizada${data?.isSimulated ? ' (Simulación)' : ' por ARCA'} · CAE: ${cae}`
            : `Comprobante ${nro} emitido correctamente`,
        );
        if (postAction === 'print') {
          printManualVoucher(nro, cae, data?.document?.caeExpiry, data?.qrUrl, cleanItems);
        } else if (postAction === 'whatsapp') {
          openManualWhatsApp(nro, cae, cleanItems);
        }
      }
      onInvoiceCreated?.();
      onClose();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo emitir el comprobante');
    } finally {
      setEmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[95] bg-black/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4">
      <div className="w-full max-w-4xl h-[90dvh] sm:h-[680px] max-h-[92dvh] bg-navy-light border border-gold/25 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-gold/15 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-ivory">
              {tab === 'manual' ? 'Emitir Factura Manual (ARCA)' : 'Contabilidad'}
            </h2>
            <p className="text-[11px] text-ivory/50">
              {tab === 'manual'
                ? 'Emití facturas electrónicas ARCA reales, remitos o comprobantes internos sin pasar por el POS.'
                : 'Libros IVA, IVA Digital (Detalles, Alícuotas, Rentas, Percepción IVA) y reportes listos para tu contador.'}
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-ivory/50 hover:text-ivory hover:bg-white/10">
            <X className="w-5 h-5" />
          </button>
        </div>

        {tab === 'pack' && (
          <div className="px-5 pt-2 border-b border-ivory/10 grid grid-cols-2 sm:flex gap-2 bg-navy/40 shrink-0">
            <button
              type="button"
              onClick={() => handleSelectAccountingSubTab('iva_digital')}
              className={`inline-flex items-center justify-center sm:justify-start gap-1.5 px-3 py-2 text-xs font-bold border-b-2 transition-colors ${
                accountingSubTab === 'iva_digital'
                  ? 'border-gold text-gold'
                  : 'border-transparent text-ivory/60 hover:text-ivory'
              }`}
            >
              <FileText className="w-3.5 h-3.5 shrink-0" /> IVA Digital
            </button>
            <button
              type="button"
              onClick={() => handleSelectAccountingSubTab('reports')}
              className={`inline-flex items-center justify-center sm:justify-start gap-1.5 px-3 py-2 text-xs font-bold border-b-2 transition-colors ${
                accountingSubTab === 'reports'
                  ? 'border-gold text-gold'
                  : 'border-transparent text-ivory/60 hover:text-ivory'
              }`}
            >
              <Calculator className="w-3.5 h-3.5 shrink-0" /> Reportes y Excel
            </button>
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {tab === 'pack' && accountingSubTab === 'iva_digital' ? (
            <IvaDigitalExportModal embedded onClose={onClose} />
          ) : tab === 'pack' ? (
            <>
              <div className="space-y-3 bg-navy/50 border border-ivory/15 rounded-xl p-3.5">
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <span className="block text-[10px] font-semibold text-ivory/50 mb-1">Desde</span>
                    <CustomDatePicker
                      value={fromDate}
                      onChange={setFromDate}
                      buttonClassName="!py-1.5 !px-2.5 !rounded-lg"
                    />
                  </div>
                  <div>
                    <span className="block text-[10px] font-semibold text-ivory/50 mb-1">Hasta</span>
                    <CustomDatePicker
                      value={toDate}
                      onChange={setToDate}
                      buttonClassName="!py-1.5 !px-2.5 !rounded-lg"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={!pack}
                    onClick={handlePrintAccountantSummary}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-bold text-ivory disabled:opacity-40 transition-colors"
                  >
                    <Printer className="w-3.5 h-3.5 text-gold" /> Imprimir resumen
                  </button>
                  <button
                    type="button"
                    disabled={!pack}
                    onClick={handleDownloadFullPackXlsx}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold disabled:opacity-40 transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" /> Descargar Todo (Excel)
                  </button>
                </div>
              </div>

              {loading || !pack ? (
                <div className="py-16 flex items-center justify-center gap-2 text-ivory/50 text-xs">
                  <Loader2 className="w-5 h-5 animate-spin text-gold" /> Calculando libros contables...
                </div>
              ) : (
                <>
                  {/* Descargas individuales por archivo */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {([
                      { label: 'Libro IVA Ventas', sub: `${pack.documents.length} comprobante/s`, onClick: () => downloadSingleSheet('libroVentas', 'libro-iva-ventas', 'Libro IVA Ventas') },
                      { label: 'Libro IVA Compras', sub: `${pack.purchasesBook.length} compra/s`, onClick: () => downloadSingleSheet('libroCompras', 'libro-iva-compras', 'Libro IVA Compras') },
                      { label: 'Resumen IVA (Débito/Crédito)', sub: `Saldo: ${fmtARS(pack.ivaSummary.ivaBalance)}`, onClick: () => downloadSingleSheet('resumenIvaIibb', 'resumen-iva', 'Resumen IVA') },
                      { label: 'Resumen IIBB', sub: `Alícuota ${pack.iibbSummary.ratePct}% · ${fmtARS(pack.iibbSummary.estimatedTax)}`, onClick: () => downloadSingleSheet('iibbOnly', 'resumen-iibb', 'Resumen IIBB') },
                      { label: 'Medios de Pago / Bancos', sub: `${pack.paymentMethods.length} medio/s`, onClick: () => downloadSingleSheet('mediosPago', 'conciliacion-medios-pago', 'Resumen Medios de Pago') },
                      { label: 'Cuadro de Resultados', sub: `Neto: ${fmtARS(pack.incomeStatement.netResult)}`, onClick: () => downloadSingleSheet('resultados', 'cuadro-resultados', 'Cuadro de Resultados') },
                    ]).map((doc) => (
                      <button
                        key={doc.label}
                        type="button"
                        onClick={doc.onClick}
                        className="text-left p-3 rounded-xl bg-navy/60 hover:bg-gold/10 border border-ivory/15 hover:border-gold/40 flex items-center justify-between gap-2 transition-colors"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-ivory truncate">{doc.label}</p>
                          <p className="text-[10px] text-ivory/50 truncate">{doc.sub}</p>
                        </div>
                        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-gold/15 border border-gold/25 text-[10px] font-bold text-gold shrink-0">
                          <Download className="w-3 h-3" /> .xlsx
                        </span>
                      </button>
                    ))}
                  </div>

                  {/* Vista previa resumida */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="rounded-xl border border-ivory/15 bg-navy/50 p-3.5 space-y-1.5 text-xs">
                      <h3 className="text-[11px] font-bold uppercase tracking-wider text-gold">Vista rápida IVA e IIBB</h3>
                      <div className="flex justify-between"><span className="text-ivory/60">Ventas Brutas ({pack.ivaSummary.salesCount})</span><span className="font-bold tabular-nums">{fmtARS(pack.ivaSummary.salesGross)}</span></div>
                      <div className="flex justify-between"><span className="text-ivory/60">IVA Débito ({pack.tenant.ivaPct}%)</span><span className="font-bold text-amber-300 tabular-nums">{fmtARS(pack.ivaSummary.ivaDebito)}</span></div>
                      <div className="flex justify-between"><span className="text-ivory/60">IVA Crédito ({pack.ivaSummary.purchasesCount} compras)</span><span className="font-bold text-emerald-300 tabular-nums">{fmtARS(pack.ivaSummary.ivaCredito)}</span></div>
                      <div className="flex justify-between pt-1 border-t border-ivory/10 font-bold"><span>Saldo Técnico IVA</span><span className="text-gold tabular-nums">{fmtARS(pack.ivaSummary.ivaBalance)}</span></div>
                      <div className="flex justify-between font-bold"><span>IIBB Estimado ({pack.iibbSummary.ratePct}%)</span><span className="text-sky-300 tabular-nums">{fmtARS(pack.iibbSummary.estimatedTax)}</span></div>
                    </div>

                    <div className="rounded-xl border border-ivory/15 bg-navy/50 p-3.5 space-y-1.5 text-xs">
                      <h3 className="text-[11px] font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
                        <CreditCard className="w-3.5 h-3.5" /> Medios de Pago y Resultados
                      </h3>
                      {pack.paymentMethods.map((m) => (
                        <div key={m.method} className="flex justify-between">
                          <span className="text-ivory/60">{m.method} ({m.count})</span>
                          <span className="font-bold tabular-nums">{fmtARS(m.total)}</span>
                        </div>
                      ))}
                      <div className="flex justify-between pt-1 border-t border-ivory/10 font-bold">
                        <span className="inline-flex items-center gap-1"><TrendingUp className="w-3.5 h-3.5 text-purple-300" /> Resultado Operativo</span>
                        <span className={`tabular-nums ${pack.incomeStatement.netResult >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                          {fmtARS(pack.incomeStatement.netResult)}
                        </span>
                      </div>
                    </div>
                  </div>
                </>
              )}
            </>
          ) : (
            <form onSubmit={handleEmitManual} className="space-y-4">
              <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-[11px] text-emerald-200">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>
                  Conectado directamente a <strong>ARCA / AFIP (WSFEv1)</strong>: al emitir Factura A, B o C se solicita CAE real automáticamente (o simulación si aún no cargaste certificados). No descuenta stock.
                </span>
              </div>

              {/* Fila 1: Tipo comprobante, Concepto ARCA, Condición de venta */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-ivory/70 mb-1">Tipo de comprobante</label>
                  <CustomSelect
                    value={docType}
                    onChange={(v) => setDocType(v as typeof docType)}
                    options={[
                      { value: 'AFIP_C', label: 'Factura C (ARCA)' },
                      { value: 'AFIP_B', label: 'Factura B (ARCA)' },
                      { value: 'AFIP_A', label: 'Factura A (ARCA)' },
                      { value: 'REMITO', label: 'Remito (sin CAE)' },
                      { value: 'INTERNAL', label: 'Comprobante Interno' },
                    ]}
                    buttonClassName="!py-2 !px-3 !text-xs !rounded-xl !border-ivory/15"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-ivory/70 mb-1">Concepto ARCA</label>
                  <CustomSelect
                    value={conceptType}
                    onChange={(v) => setConceptType(v as typeof conceptType)}
                    options={[
                      { value: 'PRODUCTS', label: 'Productos' },
                      { value: 'SERVICES', label: 'Servicios' },
                      { value: 'BOTH', label: 'Productos y Servicios' },
                    ]}
                    buttonClassName="!py-2 !px-3 !text-xs !rounded-xl !border-ivory/15"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-ivory/70 mb-1">Condición de venta</label>
                  <CustomSelect
                    value={paymentMethod}
                    onChange={(v) => setPaymentMethod(v as typeof paymentMethod)}
                    options={[
                      { value: 'TRANSFER', label: 'Transferencia / Cuenta Bancaria' },
                      { value: 'CASH', label: 'Contado / Efectivo' },
                      { value: 'CARD', label: 'Tarjeta Débito / Crédito' },
                    ]}
                    buttonClassName="!py-2 !px-3 !text-xs !rounded-xl !border-ivory/15"
                  />
                </div>
              </div>

              {conceptType !== 'PRODUCTS' && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-ivory/70 mb-1">Servicio desde</label>
                    <CustomDatePicker value={serviceFrom} onChange={setServiceFrom} />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-ivory/70 mb-1">Servicio hasta</label>
                    <CustomDatePicker value={serviceTo} onChange={setServiceTo} />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-ivory/70 mb-1">Vto. de pago</label>
                    <CustomDatePicker value={paymentDueDate} onChange={setPaymentDueDate} />
                  </div>
                </div>
              )}

              {/* Datos del receptor */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                <div className="sm:col-span-4">
                  <label className="block text-[11px] font-semibold text-ivory/70 mb-1">Condición frente al IVA (RG 5616)</label>
                  <CustomSelect
                    value={condicionIva}
                    onChange={setCondicionIva}
                    options={[
                      { value: '5', label: 'Consumidor Final' },
                      { value: '1', label: 'IVA Responsable Inscripto' },
                      { value: '6', label: 'Responsable Monotributo' },
                      { value: '4', label: 'IVA Sujeto Exento' },
                    ]}
                    buttonClassName="!py-2 !px-3 !text-xs !rounded-xl !border-ivory/15"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-semibold text-ivory/70 mb-1">Tipo Doc.</label>
                  <CustomSelect
                    value={recipientDocType}
                    onChange={setRecipientDocType}
                    options={[
                      { value: '99', label: 'Sin identificar' },
                      { value: '96', label: 'DNI' },
                      { value: '80', label: 'CUIT' },
                    ]}
                    buttonClassName="!py-2 !px-3 !text-xs !rounded-xl !border-ivory/15"
                  />
                </div>
                <div className="sm:col-span-5">
                  <label className="block text-[11px] font-semibold text-ivory/70 mb-1">
                    N° CUIT / DNI {docType === 'AFIP_A' ? '*' : '(opcional)'}
                  </label>
                  <input
                    required={docType === 'AFIP_A' || recipientDocType === '80'}
                    value={recipientDoc}
                    onChange={(e) => setRecipientDoc(e.target.value)}
                    placeholder="Ej: 30-71234567-8"
                    className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-2 text-xs text-ivory outline-none"
                  />
                </div>
                <div className="sm:col-span-5">
                  <label className="block text-[11px] font-semibold text-ivory/70 mb-1">Cliente / Razón Social *</label>
                  <input
                    required
                    value={recipientName}
                    onChange={(e) => setRecipientName(e.target.value)}
                    placeholder="Ej: Distribuidora Norte SRL"
                    className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-2 text-xs text-ivory outline-none"
                  />
                </div>
                <div className="sm:col-span-4">
                  <label className="block text-[11px] font-semibold text-ivory/70 mb-1">Domicilio comercial (opcional)</label>
                  <input
                    value={recipientAddress}
                    onChange={(e) => setRecipientAddress(e.target.value)}
                    placeholder="Ej: Av. San Martín 1234, CABA"
                    className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-2 text-xs text-ivory outline-none"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-semibold text-ivory/70 mb-1">WhatsApp (opcional)</label>
                  <input
                    type="tel"
                    value={recipientPhone}
                    onChange={(e) => setRecipientPhone(e.target.value)}
                    placeholder="Ej: 11 5555-1234"
                    className="w-full bg-navy border border-ivory/15 focus:border-emerald-400 rounded-xl px-3 py-2 text-xs text-ivory outline-none"
                  />
                </div>
              </div>

              {/* Sumar desde últimos movimientos / ventas */}
              <div className="rounded-xl border border-gold/25 bg-navy/55 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowRecentPicker((v) => !v)}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-white/[0.03] transition-colors"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Receipt className="w-3.5 h-3.5 text-gold shrink-0" />
                    <span className="text-xs font-bold text-ivory truncate">
                      Sumar desde últimos movimientos
                    </span>
                    {selectedSaleIds.length > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-gold/20 border border-gold/40 text-[10px] font-extrabold text-gold tabular-nums">
                        {selectedSaleIds.length} · {fmtARS(selectedSalesTotal)}
                      </span>
                    )}
                  </div>
                  {showRecentPicker ? (
                    <ChevronUp className="w-4 h-4 text-ivory/50 shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-ivory/50 shrink-0" />
                  )}
                </button>

                {showRecentPicker && (
                  <div className="px-3.5 pb-3 pt-1 border-t border-ivory/10 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-2 text-[11px] text-ivory/80 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={groupAsVarios}
                          onChange={(e) => handleToggleGroupAsVarios(e.target.checked)}
                          className="accent-emerald-400 w-3.5 h-3.5 rounded"
                        />
                        <span>
                          Usar motivo <strong className="text-gold">“Varios”</strong> con el total sumado en un solo renglón
                        </span>
                      </label>
                      {selectedSaleIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setSelectedSaleIds([])}
                          className="text-[11px] font-semibold text-ivory/50 hover:text-ivory underline"
                        >
                          Limpiar selección
                        </button>
                      )}
                    </div>

                    {loadingRecent ? (
                      <div className="py-4 flex items-center justify-center gap-2 text-xs text-ivory/45">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-gold" /> Cargando últimos movimientos...
                      </div>
                    ) : recentSales.length === 0 ? (
                      <p className="text-[11px] text-ivory/45 py-2">No hay movimientos recientes para seleccionar.</p>
                    ) : (
                      <div className="max-h-40 overflow-y-auto space-y-1 pr-1">
                        {recentSales.map((s) => {
                          const checked = selectedSaleIds.includes(s.id);
                          const dateStr = new Date(s.createdAt).toLocaleString('es-AR', {
                            day: '2-digit',
                            month: '2-digit',
                            hour: '2-digit',
                            minute: '2-digit',
                          });
                          const desc =
                            s.client?.name ||
                            s.recipientName ||
                            (s.items?.length
                              ? s.items.slice(0, 2).map((i) => `${i.quantity}× ${i.product?.name ?? 'Prod.'}`).join(', ')
                              : `Venta #${s.id.slice(-6).toUpperCase()}`);
                          return (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() => toggleSaleSelection(s.id)}
                              className={`w-full px-2.5 py-1.5 rounded-lg border text-left flex items-center justify-between gap-2 transition-colors ${
                                checked
                                  ? 'bg-gold/15 border-gold/45 text-ivory'
                                  : 'bg-navy/70 border-ivory/10 text-ivory/75 hover:border-ivory/25'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                {checked ? (
                                  <CheckSquare className="w-3.5 h-3.5 text-gold shrink-0" />
                                ) : (
                                  <Square className="w-3.5 h-3.5 text-ivory/35 shrink-0" />
                                )}
                                <span className="text-[10px] font-mono text-ivory/45 shrink-0">{dateStr}</span>
                                <span className="text-xs truncate">{desc}</span>
                              </div>
                              <span className="text-xs font-bold text-gold tabular-nums shrink-0">
                                {fmtARS(Number(s.total) || 0)}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Renglones / ítems de la factura */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-ivory">Detalle / Renglones de la factura</label>
                  <button
                    type="button"
                    onClick={() =>
                      setItems((prev) => [
                        ...prev,
                        { id: String(Date.now()), description: '', quantity: '1', unitPrice: '', ivaRate: 'IVA_21' },
                      ])
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-gold/15 hover:bg-gold/25 border border-gold/30 text-[11px] font-bold text-gold"
                  >
                    <Plus className="w-3 h-3" /> Agregar renglón
                  </button>
                </div>

                <div className="space-y-2">
                  {items.map((it, idx) => {
                    const lineSub = (parseFloat(it.quantity.replace(',', '.')) || 0) * (parseFloat(it.unitPrice.replace(',', '.')) || 0);
                    return (
                    <div key={it.id} className="bg-navy/50 border border-ivory/10 rounded-xl p-2.5 space-y-2 sm:space-y-0 sm:grid sm:grid-cols-12 sm:gap-2 sm:items-center">
                      <div className="sm:col-span-5">
                        <div className="flex items-center justify-between sm:hidden mb-1">
                          <span className="text-[10px] font-semibold text-ivory/50 uppercase">Ítem #{idx + 1} · Descripción</span>
                          <div className="flex items-center gap-2">
                            {lineSub > 0 && <span className="text-[11px] font-bold text-gold tabular-nums">{fmtARS(lineSub)}</span>}
                            {items.length > 1 && (
                              <button
                                type="button"
                                onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                                className="p-1 text-ivory/40 hover:text-red-400"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                        <input
                          required
                          value={it.description}
                          onChange={(e) => setItems((prev) => prev.map((r, i) => (i === idx ? { ...r, description: e.target.value } : r)))}
                          placeholder="Descripción del producto o servicio..."
                          className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-lg px-2.5 py-1.5 text-xs text-ivory outline-none"
                        />
                      </div>
                      <div className="grid grid-cols-12 gap-1.5 sm:contents">
                        <div className="col-span-3 sm:col-span-2">
                          <label className="block sm:hidden text-[10px] text-ivory/45 mb-0.5">Cant.</label>
                          <input
                            type="number"
                            inputMode="decimal"
                            min="0.001"
                            step="any"
                            value={it.quantity}
                            onChange={(e) => setItems((prev) => prev.map((r, i) => (i === idx ? { ...r, quantity: e.target.value } : r)))}
                            placeholder="Cant."
                            className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-lg px-2 py-1.5 text-xs text-ivory outline-none tabular-nums"
                          />
                        </div>
                        <div className="col-span-5 sm:col-span-2">
                          <label className="block sm:hidden text-[10px] text-ivory/45 mb-0.5">Precio unit. ($)</label>
                          <input
                            type="number"
                            inputMode="decimal"
                            min="0"
                            step="any"
                            required
                            value={it.unitPrice}
                            onChange={(e) => setItems((prev) => prev.map((r, i) => (i === idx ? { ...r, unitPrice: e.target.value } : r)))}
                            placeholder="Precio $"
                            className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-lg px-2 py-1.5 text-xs text-ivory outline-none tabular-nums"
                          />
                        </div>
                        <div className="col-span-4 sm:col-span-2">
                          <label className="block sm:hidden text-[10px] text-ivory/45 mb-0.5">Alícuota</label>
                          <CustomSelect
                            value={it.ivaRate}
                            onChange={(v) => setItems((prev) => prev.map((r, i) => (i === idx ? { ...r, ivaRate: v as ManualItemDraft['ivaRate'] } : r)))}
                            options={[
                              { value: 'IVA_21', label: 'IVA 21%' },
                              { value: 'IVA_105', label: 'IVA 10,5%' },
                              { value: 'IVA_27', label: 'IVA 27%' },
                              { value: 'IVA_0', label: 'Exento 0%' },
                            ]}
                            buttonClassName="!py-1.5 !px-2 !text-[11px] !rounded-lg !border-ivory/15"
                          />
                        </div>
                      </div>
                      <div className="hidden sm:flex sm:col-span-1 justify-end">
                        {items.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                            className="p-1.5 text-ivory/40 hover:text-red-400"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    );
                  })}
                </div>
              </div>

              <input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Observaciones internas o referencia de remito (opcional)..."
                className="w-full bg-navy border border-ivory/15 rounded-xl px-3 py-2 text-xs text-ivory outline-none"
              />

              {/* Totales fiscales en vivo + botón emitir */}
              <div className="pt-3 border-t border-ivory/10 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-4 text-xs tabular-nums">
                  {docType !== 'AFIP_C' && docType !== 'REMITO' && docType !== 'INTERNAL' && (
                    <>
                      <div><span className="text-ivory/50">Neto Gravado: </span><strong className="text-ivory">{fmtARS(totalsBreakdown.net)}</strong></div>
                      <div><span className="text-ivory/50">IVA: </span><strong className="text-amber-300">{fmtARS(totalsBreakdown.tax)}</strong></div>
                    </>
                  )}
                  <div><span className="text-ivory/50">Total: </span><strong className="text-gold text-base">{fmtARS(totalsBreakdown.gross)}</strong></div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="submit"
                    disabled={emitting || totalsBreakdown.gross <= 0}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-ivory text-xs font-bold disabled:opacity-50"
                  >
                    {emitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />}
                    Solo emitir
                  </button>
                  <button
                    type="button"
                    disabled={emitting || totalsBreakdown.gross <= 0}
                    onClick={(e) => handleEmitManual(e, 'whatsapp')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50"
                  >
                    {emitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <MessageCircle className="w-3.5 h-3.5" />}
                    Emitir y WhatsApp
                  </button>
                  <button
                    type="button"
                    disabled={emitting || totalsBreakdown.gross <= 0}
                    onClick={(e) => handleEmitManual(e, 'print')}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold disabled:opacity-50"
                  >
                    {emitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Printer className="w-3.5 h-3.5" />}
                    Emitir e Imprimir
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
