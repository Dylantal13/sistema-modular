'use client';

import { useState, useEffect, useCallback } from 'react';
import { X, Download, FileText, Loader2, Calculator, CreditCard, TrendingUp, Plus, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { exportSheetsToExcel } from '@/lib/excel-io';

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

interface Props {
  initialTab?: 'pack' | 'manual';
  onClose: () => void;
  onInvoiceCreated?: () => void;
}

const fmtARS = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);

export default function AccountantPackModal({ initialTab = 'pack', onClose, onInvoiceCreated }: Props) {
  const [tab, setTab] = useState<'pack' | 'manual'>(initialTab);
  const [fromDate, setFromDate] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1).toLocaleDateString('en-CA');
  });
  const [toDate, setToDate] = useState(() => new Date().toLocaleDateString('en-CA'));
  const [pack, setPack] = useState<AccountantPackData | null>(null);
  const [loading, setLoading] = useState(false);

  // Factura manual independiente
  const [docType, setDocType] = useState<'AFIP_A' | 'AFIP_B' | 'AFIP_C' | 'REMITO' | 'INTERNAL'>('AFIP_C');
  const [recipientName, setRecipientName] = useState('');
  const [recipientDoc, setRecipientDoc] = useState('');
  const [concept, setConcept] = useState('');
  const [amount, setAmount] = useState('');
  const [notes, setNotes] = useState('');
  const [emitting, setEmitting] = useState(false);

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

  const handleDownloadXlsx = async () => {
    if (!pack) return;
    try {
      await exportSheetsToExcel(
        [
          {
            name: 'Resumen IVA e IIBB',
            rows: [
              { Concepto: 'Ventas Brutas', Importe: pack.ivaSummary.salesGross },
              { Concepto: 'Ventas Netas Gravadas', Importe: pack.ivaSummary.salesNet },
              { Concepto: `IVA Débito Fiscal (${pack.tenant.ivaPct}%)`, Importe: pack.ivaSummary.ivaDebito },
              { Concepto: 'Compras Brutas', Importe: pack.ivaSummary.purchasesGross },
              { Concepto: 'Compras Netas', Importe: pack.ivaSummary.purchasesNet },
              { Concepto: 'IVA Crédito Fiscal', Importe: pack.ivaSummary.ivaCredito },
              { Concepto: 'Saldo Técnico IVA', Importe: pack.ivaSummary.ivaBalance },
              { Concepto: `IIBB Estimado (${pack.iibbSummary.ratePct}%)`, Importe: pack.iibbSummary.estimatedTax },
              { Concepto: 'Gastos Operativos', Importe: pack.incomeStatement.operatingExpenses },
              { Concepto: 'Resultado Operativo Neto', Importe: pack.incomeStatement.netResult },
            ],
          },
          {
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
          {
            name: 'Libro IVA Compras',
            rows: pack.purchasesBook.map((p) => ({
              Fecha: new Date(p.date).toLocaleDateString('es-AR'),
              Proveedor: p.supplierName,
              CUIT: p.supplierCuit || '',
              Total: p.total,
              Estado: p.paymentStatus,
            })),
          },
          {
            name: 'Medios de Pago',
            rows: pack.paymentMethods.map((m) => ({
              Medio: m.method,
              Operaciones: m.count,
              Total: m.total,
            })),
          },
        ],
        `paquete-contador-${fromDate}-a-${toDate}.xlsx`,
      );
      toast.success('Paquete contable Excel descargado');
    } catch {
      toast.error('Error al exportar Excel');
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

  const handleEmitManual = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = parseFloat(amount.replace(',', '.'));
    if (!recipientName.trim() || !concept.trim() || !Number.isFinite(num) || num <= 0) {
      toast.warning('Completá cliente, concepto y un monto válido mayor a 0');
      return;
    }
    setEmitting(true);
    try {
      await api.post('/billing/manual-invoice', {
        docType,
        recipientName: recipientName.trim(),
        recipientDoc: recipientDoc.trim() || null,
        concept: concept.trim(),
        amount: num,
        notes: notes.trim() || null,
      });
      toast.success('Comprobante manual emitido correctamente');
      setRecipientName('');
      setRecipientDoc('');
      setConcept('');
      setAmount('');
      setNotes('');
      onInvoiceCreated?.();
      onClose();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo emitir la factura manual');
    } finally {
      setEmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[95] bg-black/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4">
      <div className="w-full max-w-4xl max-h-[92vh] bg-navy-light border border-gold/25 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-gold/15 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-ivory">Contabilidad y Facturación Independiente</h2>
            <p className="text-[11px] text-ivory/50">
              Paquete completo para tu contador (IVA, IIBB, Medios de Pago, Resultados y TXT ARCA) + Facturas manuales sin pasar por el POS.
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-ivory/50 hover:text-ivory hover:bg-white/10">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 pt-2 border-b border-ivory/10 flex gap-2 bg-navy/40">
          <button
            type="button"
            onClick={() => setTab('pack')}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold border-b-2 ${
              tab === 'pack' ? 'border-gold text-gold' : 'border-transparent text-ivory/55 hover:text-ivory'
            }`}
          >
            <Calculator className="w-3.5 h-3.5" /> Paquete para el Contador
          </button>
          <button
            type="button"
            onClick={() => setTab('manual')}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold border-b-2 ${
              tab === 'manual' ? 'border-gold text-gold' : 'border-transparent text-ivory/55 hover:text-ivory'
            }`}
          >
            <Plus className="w-3.5 h-3.5" /> Emitir Factura Manual (Libre)
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {tab === 'pack' ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 bg-navy/50 border border-ivory/10 rounded-xl p-3">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-ivory/60 font-semibold">Período:</span>
                  <input
                    type="date"
                    value={fromDate}
                    onChange={(e) => setFromDate(e.target.value)}
                    className="bg-navy border border-ivory/15 rounded-lg px-2.5 py-1.5 text-xs text-ivory outline-none"
                  />
                  <span className="text-ivory/40">a</span>
                  <input
                    type="date"
                    value={toDate}
                    onChange={(e) => setToDate(e.target.value)}
                    className="bg-navy border border-ivory/15 rounded-lg px-2.5 py-1.5 text-xs text-ivory outline-none"
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={!pack}
                    onClick={handleDownloadIvaDigitalTxt}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-xs font-bold text-sky-300 disabled:opacity-40"
                  >
                    <FileText className="w-3.5 h-3.5" /> TXT Libro IVA Digital
                  </button>
                  <button
                    type="button"
                    disabled={!pack}
                    onClick={handleDownloadXlsx}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold disabled:opacity-40"
                  >
                    <Download className="w-3.5 h-3.5" /> Descargar Excel Contador
                  </button>
                </div>
              </div>

              {loading || !pack ? (
                <div className="py-16 flex items-center justify-center gap-2 text-ivory/50 text-xs">
                  <Loader2 className="w-5 h-5 animate-spin text-gold" /> Calculando libros contables...
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  <div className="rounded-xl border border-ivory/15 bg-navy/50 p-4 space-y-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-gold">Resumen IVA (Ventas y Compras)</h3>
                    <div className="space-y-1 text-xs">
                      <div className="flex justify-between"><span className="text-ivory/60">Ventas Brutas ({pack.ivaSummary.salesCount})</span><span className="font-bold tabular-nums">{fmtARS(pack.ivaSummary.salesGross)}</span></div>
                      <div className="flex justify-between"><span className="text-ivory/60">IVA Débito Fiscal ({pack.tenant.ivaPct}%)</span><span className="font-bold text-amber-300 tabular-nums">{fmtARS(pack.ivaSummary.ivaDebito)}</span></div>
                      <div className="flex justify-between"><span className="text-ivory/60">Compras Brutas ({pack.ivaSummary.purchasesCount})</span><span className="font-bold tabular-nums">{fmtARS(pack.ivaSummary.purchasesGross)}</span></div>
                      <div className="flex justify-between"><span className="text-ivory/60">IVA Crédito Fiscal</span><span className="font-bold text-emerald-300 tabular-nums">{fmtARS(pack.ivaSummary.ivaCredito)}</span></div>
                      <div className="flex justify-between pt-1.5 border-t border-ivory/10 font-extrabold"><span>Saldo Técnico IVA</span><span className="text-gold tabular-nums">{fmtARS(pack.ivaSummary.ivaBalance)}</span></div>
                    </div>
                  </div>

                  <div className="rounded-xl border border-ivory/15 bg-navy/50 p-4 space-y-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-sky-300">Ingresos Brutos (IIBB)</h3>
                    <div className="space-y-1 text-xs">
                      <div className="flex justify-between"><span className="text-ivory/60">Base Imponible Neta</span><span className="font-bold tabular-nums">{fmtARS(pack.iibbSummary.taxableBase)}</span></div>
                      <div className="flex justify-between"><span className="text-ivory/60">Alícuota configurada</span><span className="font-bold tabular-nums">{pack.iibbSummary.ratePct}%</span></div>
                      <div className="flex justify-between pt-1.5 border-t border-ivory/10 font-extrabold"><span>IIBB Estimado a Pagar</span><span className="text-sky-300 tabular-nums">{fmtARS(pack.iibbSummary.estimatedTax)}</span></div>
                    </div>
                  </div>

                  <div className="rounded-xl border border-ivory/15 bg-navy/50 p-4 space-y-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
                      <CreditCard className="w-3.5 h-3.5" /> Conciliación por Medio de Pago
                    </h3>
                    <div className="space-y-1 text-xs">
                      {pack.paymentMethods.length === 0 ? (
                        <p className="text-ivory/40">Sin ventas en el período.</p>
                      ) : (
                        pack.paymentMethods.map((m) => (
                          <div key={m.method} className="flex justify-between">
                            <span className="text-ivory/70">{m.method} ({m.count})</span>
                            <span className="font-bold tabular-nums">{fmtARS(m.total)}</span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  <div className="rounded-xl border border-ivory/15 bg-navy/50 p-4 space-y-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-purple-300 flex items-center gap-1.5">
                      <TrendingUp className="w-3.5 h-3.5" /> Cuadro de Ingresos y Egresos
                    </h3>
                    <div className="space-y-1 text-xs">
                      <div className="flex justify-between"><span className="text-ivory/60">Ingresos Netos</span><span className="font-bold tabular-nums">{fmtARS(pack.incomeStatement.netRevenue)}</span></div>
                      <div className="flex justify-between"><span className="text-ivory/60">Compras Netas</span><span className="font-bold text-red-300 tabular-nums">-{fmtARS(pack.incomeStatement.purchasesCost)}</span></div>
                      <div className="flex justify-between"><span className="text-ivory/60">Gastos Operativos</span><span className="font-bold text-red-300 tabular-nums">-{fmtARS(pack.incomeStatement.operatingExpenses)}</span></div>
                      <div className="flex justify-between pt-1.5 border-t border-ivory/10 font-extrabold">
                        <span>Resultado Operativo</span>
                        <span className={`tabular-nums ${pack.incomeStatement.netResult >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                          {fmtARS(pack.incomeStatement.netResult)}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </>
          ) : (
            <form onSubmit={handleEmitManual} className="space-y-3.5 max-w-xl mx-auto">
              <p className="text-xs text-ivory/60">
                Emití una factura o comprobante con monto libre sin pasar por el POS ni descontar inventario.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-ivory/70 mb-1">Tipo de comprobante</label>
                  <CustomSelect
                    value={docType}
                    onChange={(v) => setDocType(v as typeof docType)}
                    options={[
                      { value: 'AFIP_C', label: 'Factura C' },
                      { value: 'AFIP_B', label: 'Factura B' },
                      { value: 'AFIP_A', label: 'Factura A' },
                      { value: 'REMITO', label: 'Remito' },
                      { value: 'INTERNAL', label: 'Comprobante Interno' },
                    ]}
                    buttonClassName="!py-2 !px-3 !text-xs !rounded-xl !border-ivory/15"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-ivory/70 mb-1">Monto total ($)</label>
                  <input
                    type="number"
                    min="1"
                    step="any"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="Ej: 45000"
                    className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-2 text-xs text-ivory outline-none"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-ivory/70 mb-1">Cliente / Razón Social *</label>
                  <input
                    required
                    value={recipientName}
                    onChange={(e) => setRecipientName(e.target.value)}
                    placeholder="Ej: Distribuidora Norte SRL"
                    className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-2 text-xs text-ivory outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-ivory/70 mb-1">CUIT / DNI (opcional)</label>
                  <input
                    value={recipientDoc}
                    onChange={(e) => setRecipientDoc(e.target.value)}
                    placeholder="Ej: 30-71234567-8"
                    className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-2 text-xs text-ivory outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-ivory/70 mb-1">Concepto / Detalle *</label>
                <input
                  required
                  value={concept}
                  onChange={(e) => setConcept(e.target.value)}
                  placeholder="Ej: Servicios de logística / Mercadería varias según remito"
                  className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-2 text-xs text-ivory outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-ivory/70 mb-1">Notas adicionales (opcional)</label>
                <input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Observaciones internas..."
                  className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-2 text-xs text-ivory outline-none"
                />
              </div>
              <div className="pt-2 flex justify-end">
                <button
                  type="submit"
                  disabled={emitting}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold disabled:opacity-50"
                >
                  {emitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                  Emitir Comprobante Manual
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
