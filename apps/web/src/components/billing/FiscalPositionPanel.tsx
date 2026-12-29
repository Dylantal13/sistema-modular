'use client';

import { useState, useEffect, useCallback } from 'react';
import { exportSheetsToExcel } from '@/lib/excel-io';
import {
  Calculator, Download, Loader2, RefreshCw, Save, Plus, Trash2,
  AlertTriangle, CheckCircle2, Landmark, TrendingUp, SlidersHorizontal,
} from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { CustomDatePicker } from '@/components/ui/CustomDatePicker';
import { ACTION_BTN } from '@/lib/color-system';
import { ARGENTINA_PROVINCES } from '@/lib/argentina-provinces';

interface CustomBusinessTax {
  name: string;
  ratePercent: number;
  base: 'GROSS' | 'NET';
}

interface CuitPerceptionRate {
  cuit: string;
  rate: number;
  label?: string;
}

interface FiscalConfig {
  taxCondition: 'RESPONSABLE_INSCRIPTO' | 'MONOTRIBUTO' | 'EXENTO';
  defaultIvaRate: 'IVA_21' | 'IVA_105' | 'IVA_27' | 'IVA_0';
  iibbRate: number;
  monotributoCategory: string;
  monotributoAnnualCap: number | null;
  monotributoMonthlyFee: number | null;
  customBusinessTaxes: CustomBusinessTax[];
  province?: string | null;
  isPerceptionAgent?: boolean;
  perceptionIibbRate?: number;
  perceptionIvaRate?: number;
  useCuitPerceptionRates?: boolean;
  cuitPerceptionRates?: CuitPerceptionRate[];
}

interface FiscalSummary {
  period: { from: string; to: string };
  config: {
    taxCondition: 'RESPONSABLE_INSCRIPTO' | 'MONOTRIBUTO' | 'EXENTO';
    defaultIvaRate: string;
    iibbRate: number;
    monotributoCategory: string;
    monotributoAnnualCap: number | null;
    monotributoMonthlyFee: number;
  };
  sales: {
    count: number;
    gross: number;
    net: number;
    ivaDebito: number;
    byRate: Array<{ rateKey: string; label: string; ratePercent: number; gross: number; net: number; iva: number }>;
  };
  purchases: {
    count: number;
    gross: number;
    net: number;
    ivaCredito: number;
  };
  iva: {
    debito: number;
    credito: number;
    balance: number;
    status: 'A_PAGAR' | 'SALDO_A_FAVOR' | 'NEUTRO';
  };
  otherTaxes: {
    iibbRate: number;
    iibbAmount: number;
    monotributoMonthlyFee: number;
    custom: Array<{ name: string; ratePercent: number; base: 'GROSS' | 'NET'; amount: number }>;
    totalOther: number;
  };
  totals: {
    totalEstimatedTaxes: number;
    netAfterTaxes: number;
  };
  monotributo: {
    category: string;
    rolling12mSales: number;
    annualCap: number | null;
    usagePct: number | null;
  };
  books: {
    sales: Array<{
      id: string;
      date: string;
      docType: string;
      invoiceNumber: number | null;
      cae: string | null;
      recipientName: string;
      recipientDoc: string;
      net: number;
      iva: number;
      total: number;
    }>;
    purchases: Array<{
      id: string;
      date: string;
      supplierName: string;
      supplierTaxId: string;
      notes: string;
      net: number;
      iva: number;
      total: number;
    }>;
  };
}

const fmtARS = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n || 0);

function getMonthRange(offsetMonths = 0) {
  const d = new Date();
  const y = d.getFullYear();
  const m = d.getMonth() + offsetMonths;
  const start = new Date(y, m, 1);
  const end = new Date(y, m + 1, 0);
  const pad = (x: number) => String(x).padStart(2, '0');
  return {
    from: `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`,
    to: `${end.getFullYear()}-${pad(end.getMonth() + 1)}-${pad(end.getDate())}`,
  };
}

interface FiscalPositionPanelProps {
  mode: 'position' | 'config';
  onGoToConfig?: () => void;
}

export default function FiscalPositionPanel({ mode, onGoToConfig }: FiscalPositionPanelProps) {
  const initialRange = getMonthRange(0);
  const [from, setFrom] = useState(initialRange.from);
  const [to, setTo] = useState(initialRange.to);
  const [summary, setSummary] = useState<FiscalSummary | null>(null);
  const [loading, setLoading] = useState(true);

  // Config state
  const [cfg, setCfg] = useState<FiscalConfig>({
    taxCondition: 'MONOTRIBUTO',
    defaultIvaRate: 'IVA_21',
    iibbRate: 3,
    monotributoCategory: 'A',
    monotributoAnnualCap: null,
    monotributoMonthlyFee: null,
    customBusinessTaxes: [],
    province: null,
    isPerceptionAgent: false,
    perceptionIibbRate: 3.31,
    perceptionIvaRate: 0,
    useCuitPerceptionRates: false,
    cuitPerceptionRates: [],
  });
  const [capInput, setCapInput] = useState('');
  const [feeInput, setFeeInput] = useState('');
  const [iibbInput, setIibbInput] = useState('3');
  const [percIibbInput, setPercIibbInput] = useState('3.31');
  const [percIvaInput, setPercIvaInput] = useState('0');
  const [newCuitEntry, setNewCuitEntry] = useState({ cuit: '', rate: '0', label: '' });
  const [newTax, setNewTax] = useState<{ name: string; ratePercent: string; base: 'GROSS' | 'NET' }>({
    name: '',
    ratePercent: '0.8',
    base: 'GROSS',
  });
  const [savingCfg, setSavingCfg] = useState(false);

  const loadPosition = useCallback(async (f = from, t = to) => {
    setLoading(true);
    try {
      const { data } = await api.get<FiscalSummary>('/billing/fiscal-summary', { params: { from: f, to: t } });
      setSummary(data);
    } catch {
      toast.error('Error al cargar posición fiscal');
    } finally {
      setLoading(false);
    }
  }, [from, to]);

  const loadConfig = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get<FiscalConfig>('/billing/fiscal-config');
      setCfg(data);
      setIibbInput(String(data.iibbRate ?? 3));
      setPercIibbInput(String(data.perceptionIibbRate ?? 3.31));
      setPercIvaInput(String(data.perceptionIvaRate ?? 0));
      setCapInput(data.monotributoAnnualCap ? String(data.monotributoAnnualCap) : '');
      setFeeInput(data.monotributoMonthlyFee ? String(data.monotributoMonthlyFee) : '');
    } catch {
      toast.error('Error al cargar configuración fiscal');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (mode === 'position') loadPosition(from, to);
    else loadConfig();
  }, [mode, loadPosition, loadConfig, from, to]);

  const handleSaveConfig = async () => {
    setSavingCfg(true);
    try {
      await api.put('/billing/fiscal-config', {
        taxCondition: cfg.taxCondition,
        defaultIvaRate: cfg.defaultIvaRate,
        iibbRate: Math.max(0, Math.min(25, parseFloat(iibbInput) || 0)),
        monotributoCategory: cfg.monotributoCategory || null,
        monotributoAnnualCap: capInput.trim() ? Number(capInput) : null,
        monotributoMonthlyFee: feeInput.trim() ? Number(feeInput) : null,
        customBusinessTaxes: cfg.customBusinessTaxes,
        province: cfg.province || null,
        isPerceptionAgent: Boolean(cfg.isPerceptionAgent),
        perceptionIibbRate: Math.max(0, Math.min(25, parseFloat(percIibbInput) || 0)),
        perceptionIvaRate: Math.max(0, Math.min(25, parseFloat(percIvaInput) || 0)),
        useCuitPerceptionRates: Boolean(cfg.useCuitPerceptionRates),
        cuitPerceptionRates: cfg.cuitPerceptionRates ?? [],
      });
      toast.success('Configuración fiscal guardada');
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo guardar la configuración fiscal');
    } finally {
      setSavingCfg(false);
    }
  };

  const handleAddTax = () => {
    const name = newTax.name.trim();
    const rate = parseFloat(newTax.ratePercent);
    if (!name || !Number.isFinite(rate) || rate < 0 || rate > 50) {
      toast.error('Ingresá nombre y porcentaje válido (0 a 50%)');
      return;
    }
    setCfg((c) => ({
      ...c,
      customBusinessTaxes: [...c.customBusinessTaxes, { name, ratePercent: rate, base: newTax.base }],
    }));
    setNewTax({ name: '', ratePercent: '0.8', base: 'GROSS' });
  };

  const exportIvaBook = async (kind: 'sales' | 'purchases') => {
    if (!summary) return;
    if (kind === 'sales') {
      const rows = summary.books.sales.map((r) => ({
        Fecha: new Date(r.date).toLocaleDateString('es-AR'),
        Comprobante: r.docType,
        Numero: r.invoiceNumber ?? '',
        CAE: r.cae ?? '',
        Cliente: r.recipientName,
        Documento: r.recipientDoc,
        'Neto Gravado': r.net,
        'IVA Debito': r.iva,
        Total: r.total,
      }));
      if (rows.length === 0) { toast.info('No hay ventas en el período seleccionado'); return; }
      await exportSheetsToExcel([{ name: 'Libro IVA Ventas', rows }], `libro-iva-ventas_${from}_a_${to}.xlsx`);
      toast.success('Libro IVA Ventas exportado (.xlsx)');
    } else {
      const rows = summary.books.purchases.map((r) => ({
        Fecha: new Date(r.date).toLocaleDateString('es-AR'),
        Proveedor: r.supplierName,
        CUIT: r.supplierTaxId,
        Notas: r.notes,
        'Neto Estimado': r.net,
        'IVA Credito Est.': r.iva,
        Total: r.total,
      }));
      if (rows.length === 0) { toast.info('No hay compras en el período seleccionado'); return; }
      await exportSheetsToExcel([{ name: 'Libro IVA Compras', rows }], `libro-iva-compras_${from}_a_${to}.xlsx`);
      toast.success('Libro IVA Compras exportado (.xlsx)');
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="w-7 h-7 text-gold animate-spin" />
      </div>
    );
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // VISTA CONFIGURACIÓN FISCAL
  // ═══════════════════════════════════════════════════════════════════════════
  if (mode === 'config') {
    return (
      <div className="space-y-5 w-full">
        <div className="bg-navy-light border border-gold/15 rounded-2xl p-5 space-y-5">
          <div>
            <h3 className="text-sm font-bold text-ivory flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-gold" />
              Perfil Fiscal del Comercio
            </h3>
            <p className="text-xs text-ivory/50 mt-0.5">
              Los precios y márgenes en Inventario no se alteran. Acá definís cómo calcular IVA, IIBB y tasas <strong>únicamente sobre comprobantes facturados</strong> (facturas ARCA/manuales descontando Notas de Crédito y compras con factura fiscal).
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {([
              {
                key: 'RESPONSABLE_INSCRIPTO',
                title: 'Responsable Inscripto (RI)',
                desc: 'Discrimina IVA Débito (facturas emitidas) vs IVA Crédito (compras con Factura A) y calcula saldo mensual de IVA + IIBB.',
              },
              {
                key: 'MONOTRIBUTO',
                title: 'Monotributista',
                desc: 'Controla tu facturación emitida en los últimos 12 meses contra el tope de categoría + cuota mensual e IIBB.',
              },
              {
                key: 'EXENTO',
                title: 'IVA Exento',
                desc: 'Sin cálculo de IVA; contabiliza Ingresos Brutos y tasas locales únicamente sobre lo facturado.',
              },
            ] as const).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setCfg((c) => ({ ...c, taxCondition: opt.key }))}
                className={`text-left rounded-xl p-4 border transition-all ${
                  cfg.taxCondition === opt.key
                    ? 'bg-gold/15 border-gold text-ivory'
                    : 'bg-navy/50 border-ivory/10 text-ivory/70 hover:border-gold/35'
                }`}
              >
                <p className="text-sm font-bold text-ivory">{opt.title}</p>
                <p className="text-[11px] text-ivory/50 mt-1 leading-relaxed">{opt.desc}</p>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-2 border-t border-ivory/10">
            {cfg.taxCondition === 'RESPONSABLE_INSCRIPTO' && (
              <div>
                <label className="block text-xs font-semibold text-ivory/70 mb-1.5">Alícuota IVA por defecto</label>
                <CustomSelect
                  value={cfg.defaultIvaRate}
                  onChange={(val) => setCfg((c) => ({ ...c, defaultIvaRate: val as FiscalConfig['defaultIvaRate'] }))}
                  options={[
                    { value: 'IVA_21',  label: '21% (General)' },
                    { value: 'IVA_105', label: '10,5% (Reducida)' },
                    { value: 'IVA_27',  label: '27% (Servicios especiales)' },
                    { value: 'IVA_0',   label: '0% (Exento)' },
                  ]}
                  buttonClassName="py-2 text-xs"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-ivory/70 mb-1.5">Ingresos Brutos — IIBB (%)</label>
              <input
                type="number"
                min={0}
                max={25}
                step="0.1"
                value={iibbInput}
                onChange={(e) => setIibbInput(e.target.value)}
                placeholder="Ej: 3.5"
                className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3.5 py-2 text-sm text-ivory font-semibold tabular-nums outline-none"
              />
              {cfg.taxCondition === 'MONOTRIBUTO' && (
                <p className="text-[10px] text-ivory/45 mt-1">
                  Poné 0% si tenés Monotributo Unificado (IIBB ya incluido en tu cuota).
                </p>
              )}
            </div>

            {cfg.taxCondition === 'MONOTRIBUTO' && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-ivory/70 mb-1.5">Categoría Monotributo</label>
                  <CustomSelect
                    value={cfg.monotributoCategory || 'A'}
                    onChange={(val) => setCfg((c) => ({ ...c, monotributoCategory: val }))}
                    options={['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K'].map((cat) => ({
                      value: cat,
                      label: `Categoría ${cat}`,
                    }))}
                    buttonClassName="py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-ivory/70 mb-1.5">Tope anual de tu categoría ($)</label>
                  <input
                    type="number"
                    min={0}
                    value={capInput}
                    onChange={(e) => setCapInput(e.target.value)}
                    placeholder="Ej: 16000000"
                    className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3.5 py-2 text-sm text-ivory font-semibold tabular-nums outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-ivory/70 mb-1.5">Cuota mensual Monotributo ($)</label>
                  <input
                    type="number"
                    min={0}
                    value={feeInput}
                    onChange={(e) => setFeeInput(e.target.value)}
                    placeholder="Ej: 45000"
                    className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3.5 py-2 text-sm text-ivory font-semibold tabular-nums outline-none"
                  />
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-semibold text-ivory/70 mb-1.5">Provincia (Rentas / IIBB)</label>
              <CustomSelect
                value={cfg.province || ''}
                onChange={(val) => setCfg((c) => ({ ...c, province: val || null }))}
                options={[
                  { value: '', label: 'Sin definir' },
                  ...ARGENTINA_PROVINCES.map((p) => ({
                    value: p.code,
                    label: `${p.name} (${p.rentasLabel})`,
                  })),
                ]}
                buttonClassName="py-2 text-xs"
              />
            </div>
          </div>

          {/* Agente de Percepción (solo Responsable Inscripto) */}
          {cfg.taxCondition === 'RESPONSABLE_INSCRIPTO' && (
            <div className="pt-3 border-t border-ivory/10 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h4 className="text-xs font-bold text-ivory uppercase tracking-wide">
                    Agente de Percepción (IIBB / IVA)
                  </h4>
                  <p className="text-[11px] text-ivory/45">
                    Activalo solo si ARCA o Rentas de tu provincia te designó agente de percepción en tus facturas (ej. 3,31% ATM Misiones).
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(cfg.isPerceptionAgent)}
                  onClick={() => setCfg((c) => ({ ...c, isPerceptionAgent: !c.isPerceptionAgent }))}
                  className={`relative w-10 h-5 rounded-full transition-colors shrink-0 ${
                    cfg.isPerceptionAgent ? 'bg-gold' : 'bg-white/15'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-navy transition-transform ${
                      cfg.isPerceptionAgent ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
              {cfg.isPerceptionAgent && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-ivory/70 mb-1">Alícuota Percepción IIBB / Rentas (%)</label>
                    <input
                      type="number"
                      min={0}
                      max={25}
                      step="0.01"
                      value={percIibbInput}
                      onChange={(e) => setPercIibbInput(e.target.value)}
                      placeholder="Ej: 3.31"
                      className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-2 text-sm text-ivory font-semibold tabular-nums outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-ivory/70 mb-1">Alícuota Percepción IVA (%)</label>
                    <input
                      type="number"
                      min={0}
                      max={25}
                      step="0.01"
                      value={percIvaInput}
                      onChange={(e) => setPercIvaInput(e.target.value)}
                      placeholder="Ej: 3.00"
                      className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-2 text-sm text-ivory font-semibold tabular-nums outline-none"
                    />
                  </div>
                </div>
              )}

              {/* Extra opcional: alícuotas provinciales diferenciales según CUIT (desmarcado por defecto) */}
              {cfg.isPerceptionAgent && (
                <div className="rounded-xl bg-navy/50 border border-ivory/10 p-3 space-y-2.5">
                  <label className="flex items-center justify-between gap-2 cursor-pointer">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-ivory">Alícuotas provinciales según CUIT (opcional)</p>
                      <p className="text-[10px] text-ivory/45">
                        Usalo solo si tenés clientes con alícuota distinta a la general o exentos (0%).
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={Boolean(cfg.useCuitPerceptionRates)}
                      onChange={(e) => setCfg((c) => ({ ...c, useCuitPerceptionRates: e.target.checked }))}
                      className="w-4 h-4 accent-gold rounded cursor-pointer shrink-0"
                    />
                  </label>

                  {cfg.useCuitPerceptionRates && (
                    <div className="space-y-2 pt-2 border-t border-ivory/10">
                      <div className="flex flex-wrap gap-1.5">
                        <input
                          value={newCuitEntry.cuit}
                          onChange={(e) => setNewCuitEntry((s) => ({ ...s, cuit: e.target.value }))}
                          placeholder="CUIT (11 dígitos)"
                          className="w-36 bg-navy border border-ivory/15 rounded-lg px-2.5 py-1.5 text-xs font-mono text-ivory outline-none focus:border-gold"
                        />
                        <input
                          type="number"
                          min={0}
                          max={25}
                          step="0.01"
                          value={newCuitEntry.rate}
                          onChange={(e) => setNewCuitEntry((s) => ({ ...s, rate: e.target.value }))}
                          placeholder="%"
                          className="w-20 bg-navy border border-ivory/15 rounded-lg px-2.5 py-1.5 text-xs text-right tabular-nums text-ivory outline-none focus:border-gold"
                        />
                        <input
                          value={newCuitEntry.label}
                          onChange={(e) => setNewCuitEntry((s) => ({ ...s, label: e.target.value }))}
                          placeholder="Cliente / motivo (opc.)"
                          className="flex-1 min-w-[120px] bg-navy border border-ivory/15 rounded-lg px-2.5 py-1.5 text-xs text-ivory outline-none focus:border-gold"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const digits = newCuitEntry.cuit.replace(/\D/g, '');
                            const rate = parseFloat(newCuitEntry.rate);
                            if (digits.length !== 11 || !Number.isFinite(rate) || rate < 0 || rate > 25) {
                              toast.error('Ingresá un CUIT válido (11 dígitos) y alícuota entre 0 y 25%');
                              return;
                            }
                            setCfg((c) => ({
                              ...c,
                              cuitPerceptionRates: [
                                ...(c.cuitPerceptionRates ?? []).filter((x) => x.cuit.replace(/\D/g, '') !== digits),
                                { cuit: digits, rate, ...(newCuitEntry.label.trim() ? { label: newCuitEntry.label.trim() } : {}) },
                              ],
                            }));
                            setNewCuitEntry({ cuit: '', rate: '0', label: '' });
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-gold text-navy text-xs font-bold"
                        >
                          <Plus className="w-3.5 h-3.5" /> Agregar
                        </button>
                      </div>

                      {(cfg.cuitPerceptionRates ?? []).length > 0 && (
                        <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                          {(cfg.cuitPerceptionRates ?? []).map((entry) => (
                            <span
                              key={entry.cuit}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/5 border border-ivory/15 text-[11px] text-ivory"
                            >
                              <span className="font-mono">{entry.cuit}</span>
                              <strong className="text-gold">{entry.rate}%</strong>
                              {entry.label && <span className="text-ivory/50">· {entry.label}</span>}
                              <button
                                type="button"
                                onClick={() =>
                                  setCfg((c) => ({
                                    ...c,
                                    cuitPerceptionRates: (c.cuitPerceptionRates ?? []).filter((x) => x.cuit !== entry.cuit),
                                  }))
                                }
                                className="text-red-400 hover:text-red-300"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Impuestos / Tasas adicionales */}
          <div className="pt-3 border-t border-ivory/10 space-y-3">
            <div>
              <h4 className="text-xs font-bold text-ivory uppercase tracking-wide">
                Tasas municipales e impuestos adicionales
              </h4>
              <p className="text-[11px] text-ivory/45">
                Opcional: agregá Tasa de Seguridad e Higiene, Impuesto al Cheque, percepciones u otros tributos locales.
              </p>
            </div>
            {cfg.customBusinessTaxes.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {cfg.customBusinessTaxes.map((t, idx) => (
                  <span
                    key={`${t.name}-${idx}`}
                    className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white/5 border border-ivory/15 text-xs text-ivory"
                  >
                    <strong>{t.name}</strong> ({t.ratePercent}%{cfg.taxCondition === 'MONOTRIBUTO' ? '' : ` · ${t.base === 'NET' ? 'sobre neto sin IVA' : 'sobre total vendido'}`})
                    <button
                      type="button"
                      onClick={() =>
                        setCfg((c) => ({
                          ...c,
                          customBusinessTaxes: c.customBusinessTaxes.filter((_, i) => i !== idx),
                        }))
                      }
                      className="text-red-400 hover:text-red-300"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <input
                value={newTax.name}
                onChange={(e) => setNewTax({ ...newTax, name: e.target.value })}
                placeholder="Ej: Tasa Seguridad e Higiene"
                className="flex-1 min-w-[180px] bg-navy border border-ivory/15 rounded-xl px-3 py-2 text-xs text-ivory outline-none focus:border-gold"
              />
              <input
                type="number"
                min={0}
                max={50}
                step="0.1"
                value={newTax.ratePercent}
                onChange={(e) => setNewTax({ ...newTax, ratePercent: e.target.value })}
                className="w-24 bg-navy border border-ivory/15 rounded-xl px-3 py-2 text-xs text-ivory text-right tabular-nums outline-none focus:border-gold"
              />
              {cfg.taxCondition !== 'MONOTRIBUTO' && (
                <CustomSelect
                  value={newTax.base}
                  onChange={(v) => setNewTax({ ...newTax, base: v as 'GROSS' | 'NET' })}
                  className="w-48"
                  buttonClassName="py-2 text-xs bg-navy"
                  options={[
                    { value: 'GROSS', label: 'Sobre total vendido' },
                    { value: 'NET',   label: 'Sobre neto (sin IVA)' },
                  ]}
                />
              )}
              <button
                type="button"
                onClick={handleAddTax}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-gold/15 hover:bg-gold/25 border border-gold/35 text-xs font-bold text-gold"
              >
                <Plus className="w-3.5 h-3.5" /> Agregar
              </button>
            </div>
          </div>

          <div className="flex justify-end pt-2 border-t border-ivory/10">
            <button
              type="button"
              disabled={savingCfg}
              onClick={handleSaveConfig}
              className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold disabled:opacity-50 ${ACTION_BTN.primary}`}
            >
              {savingCfg ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Guardar configuración fiscal
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // VISTA POSICIÓN FISCAL E IMPUESTOS
  // ═══════════════════════════════════════════════════════════════════════════
  if (!summary) return null;
  const isRI = summary.config.taxCondition === 'RESPONSABLE_INSCRIPTO';
  const isMono = summary.config.taxCondition === 'MONOTRIBUTO';

  return (
    <div className="space-y-5 w-full">
      {/* Barra de período + Exportaciones */}
      <div className="bg-navy-light border border-ivory/15 rounded-2xl p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => { const r = getMonthRange(0); setFrom(r.from); setTo(r.to); }}
                className="flex-1 sm:flex-initial px-3 py-1.5 rounded-xl bg-white/5 hover:bg-gold/15 border border-ivory/15 hover:border-gold/35 text-xs font-semibold text-ivory/80 hover:text-gold transition-colors"
              >
                Este mes
              </button>
              <button
                type="button"
                onClick={() => { const r = getMonthRange(-1); setFrom(r.from); setTo(r.to); }}
                className="flex-1 sm:flex-initial px-3 py-1.5 rounded-xl bg-white/5 hover:bg-gold/15 border border-ivory/15 hover:border-gold/35 text-xs font-semibold text-ivory/80 hover:text-gold transition-colors"
              >
                Mes anterior
              </button>
              <button
                type="button"
                onClick={() => loadPosition(from, to)}
                className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory/70 hover:text-gold transition-colors shrink-0"
                title="Recalcular"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-2 sm:flex sm:items-center gap-2">
              <CustomDatePicker
                value={from}
                onChange={setFrom}
                className="sm:w-36"
                buttonClassName="!py-1.5"
              />
              <CustomDatePicker
                value={to}
                onChange={setTo}
                className="sm:w-36"
                buttonClassName="!py-1.5"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:flex sm:items-center gap-2">
            <button
              type="button"
              onClick={() => exportIvaBook('sales')}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-xs font-bold text-emerald-300 transition-colors"
            >
              <Download className="w-3.5 h-3.5 shrink-0" /> <span className="truncate">IVA Ventas (.xlsx)</span>
            </button>
            <button
              type="button"
              onClick={() => exportIvaBook('purchases')}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-xs font-bold text-sky-300 transition-colors"
            >
              <Download className="w-3.5 h-3.5 shrink-0" /> <span className="truncate">IVA Compras (.xlsx)</span>
            </button>
          </div>
        </div>
      </div>

      {/* Badge condición activa */}
      <div className="flex items-center justify-between flex-wrap gap-2 text-xs px-1">
        <span className="text-ivory/60">
          Régimen configurado:{' '}
          <strong className="text-gold">
            {isRI ? 'Responsable Inscripto' : isMono ? `Monotributo (Cat. ${summary.config.monotributoCategory})` : 'IVA Exento'}
          </strong>{' '}
          · {summary.sales.count} ventas y {summary.purchases.count} compras en el período.
        </span>
        {onGoToConfig && (
          <button type="button" onClick={onGoToConfig} className="text-gold hover:underline font-semibold">
            Cambiar condición fiscal →
          </button>
        )}
      </div>

      {/* KPIs principales */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-navy-light border border-indigo-500/30 rounded-2xl p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-ivory/45">Facturación Bruta</p>
          <p className="text-2xl font-extrabold text-ivory tabular-nums mt-1">{fmtARS(summary.sales.gross)}</p>
          {isRI && <p className="text-[11px] text-ivory/45 mt-1 tabular-nums">Neto gravado: {fmtARS(summary.sales.net)}</p>}
        </div>

        {isRI ? (
          <>
            <div className="bg-navy-light border border-amber-500/30 rounded-2xl p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-400">IVA Débito Fiscal</p>
              <p className="text-2xl font-extrabold text-amber-300 tabular-nums mt-1">{fmtARS(summary.iva.debito)}</p>
              <p className="text-[11px] text-ivory/45 mt-1">IVA contenido en ventas</p>
            </div>
            <div className="bg-navy-light border border-sky-500/30 rounded-2xl p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-sky-400">IVA Crédito Fiscal</p>
              <p className="text-2xl font-extrabold text-sky-300 tabular-nums mt-1">{fmtARS(summary.iva.credito)}</p>
              <p className="text-[11px] text-ivory/45 mt-1">Estimado sobre {fmtARS(summary.purchases.gross)} en compras</p>
            </div>
            <div className={`bg-navy-light border rounded-2xl p-4 ${
              summary.iva.status === 'A_PAGAR' ? 'border-rose-500/40' : 'border-emerald-500/40'
            }`}>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-ivory/50">
                Posición IVA ({summary.iva.status === 'A_PAGAR' ? 'A pagar' : 'Saldo a favor'})
              </p>
              <p className={`text-2xl font-extrabold tabular-nums mt-1 ${
                summary.iva.status === 'A_PAGAR' ? 'text-rose-400' : 'text-emerald-400'
              }`}>
                {fmtARS(Math.abs(summary.iva.balance))}
              </p>
              <p className="text-[11px] text-ivory/45 mt-1">Débito − Crédito del período</p>
            </div>
          </>
        ) : (
          <>
            <div className="bg-navy-light border border-amber-500/30 rounded-2xl p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-400">
                IIBB estimado ({summary.otherTaxes.iibbRate}%)
              </p>
              <p className="text-2xl font-extrabold text-amber-300 tabular-nums mt-1">
                {fmtARS(summary.otherTaxes.iibbAmount)}
              </p>
              <p className="text-[11px] text-ivory/45 mt-1">Sobre ventas del período</p>
            </div>
            <div className="bg-navy-light border border-rose-500/30 rounded-2xl p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-rose-400">Total Impuestos Est.</p>
              <p className="text-2xl font-extrabold text-rose-300 tabular-nums mt-1">
                {fmtARS(summary.totals.totalEstimatedTaxes)}
              </p>
              <p className="text-[11px] text-ivory/45 mt-1">IIBB + cuota + tasas</p>
            </div>
            <div className="bg-navy-light border border-emerald-500/30 rounded-2xl p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-400">Neto Post-Impuestos</p>
              <p className="text-2xl font-extrabold text-emerald-300 tabular-nums mt-1">
                {fmtARS(summary.totals.netAfterTaxes)}
              </p>
              <p className="text-[11px] text-ivory/45 mt-1">Remanente estimado del negocio</p>
            </div>
          </>
        )}
      </div>

      {/* Monitor Monotributo 12 meses */}
      {isMono && (
        <div className="bg-navy-light border border-gold/20 rounded-2xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-gold" />
              <h3 className="text-sm font-bold text-ivory">
                Monitor Monotributo — Facturación acumulada últimos 12 meses (Cat. {summary.monotributo.category})
              </h3>
            </div>
            <span className="text-sm font-extrabold text-gold tabular-nums">
              {fmtARS(summary.monotributo.rolling12mSales)}
              {summary.monotributo.annualCap ? ` / ${fmtARS(summary.monotributo.annualCap)}` : ''}
            </span>
          </div>
          {summary.monotributo.usagePct !== null ? (
            <>
              <div className="w-full h-3 rounded-full bg-navy overflow-hidden border border-ivory/10">
                <div
                  className={`h-full transition-all ${
                    summary.monotributo.usagePct >= 90
                      ? 'bg-rose-500'
                      : summary.monotributo.usagePct >= 75
                        ? 'bg-amber-500'
                        : 'bg-emerald-500'
                  }`}
                  style={{ width: `${Math.min(100, summary.monotributo.usagePct)}%` }}
                />
              </div>
              <p className="text-xs text-ivory/60 flex items-center gap-1.5">
                {summary.monotributo.usagePct >= 85 ? (
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                )}
                Llevás consumido el <strong className="text-ivory">{summary.monotributo.usagePct}%</strong> del tope anual de tu categoría.
              </p>
            </>
          ) : (
            <p className="text-xs text-ivory/45">
              Cargá el tope anual vigente de tu categoría en <strong>Configuración Fiscal</strong> para activar la barra de alerta automática.
            </p>
          )}
        </div>
      )}

      {/* Grilla inferior: Desglose IVA (RI) + Otros tributos */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {isRI && (
          <div className="bg-navy-light border border-ivory/10 rounded-2xl p-5 space-y-3">
            <h3 className="text-sm font-bold text-ivory flex items-center gap-2">
              <Calculator className="w-4 h-4 text-gold" /> Desglose de Ventas por Alícuota IVA
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-ivory/10 text-ivory/45 uppercase">
                    <th className="py-2 text-left">Alícuota</th>
                    <th className="py-2 text-right">Neto Gravado</th>
                    <th className="py-2 text-right">IVA</th>
                    <th className="py-2 text-right">Total Bruto</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ivory/5">
                  {summary.sales.byRate.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-ivory/35">Sin ventas en el período</td>
                    </tr>
                  ) : (
                    summary.sales.byRate.map((r) => (
                      <tr key={r.rateKey}>
                        <td className="py-2.5 font-semibold text-ivory">{r.label}</td>
                        <td className="py-2.5 text-right text-ivory/75 tabular-nums">{fmtARS(r.net)}</td>
                        <td className="py-2.5 text-right font-bold text-amber-300 tabular-nums">{fmtARS(r.iva)}</td>
                        <td className="py-2.5 text-right font-bold text-gold tabular-nums">{fmtARS(r.gross)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className={`bg-navy-light border border-ivory/10 rounded-2xl p-5 space-y-3 ${!isRI ? 'lg:col-span-2' : ''}`}>
          <h3 className="text-sm font-bold text-ivory flex items-center gap-2">
            <Landmark className="w-4 h-4 text-gold" /> Resumen de Impuestos y Tasas del Período
          </h3>
          <div className="divide-y divide-ivory/5 text-xs">
            {isRI && (
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-ivory/75">Saldo IVA ({summary.iva.status === 'A_PAGAR' ? 'a pagar' : 'a favor'})</span>
                <span className={`font-bold tabular-nums ${summary.iva.status === 'A_PAGAR' ? 'text-rose-400' : 'text-emerald-400'}`}>
                  {summary.iva.status === 'A_PAGAR' ? fmtARS(summary.iva.balance) : `-${fmtARS(Math.abs(summary.iva.balance))}`}
                </span>
              </div>
            )}
            <div className="py-2.5 flex items-center justify-between">
              <span className="text-ivory/75">Ingresos Brutos — IIBB ({summary.otherTaxes.iibbRate}%)</span>
              <span className="font-bold text-ivory tabular-nums">{fmtARS(summary.otherTaxes.iibbAmount)}</span>
            </div>
            {summary.otherTaxes.monotributoMonthlyFee > 0 && (
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-ivory/75">Cuota mensual Monotributo (Cat. {summary.config.monotributoCategory})</span>
                <span className="font-bold text-ivory tabular-nums">{fmtARS(summary.otherTaxes.monotributoMonthlyFee)}</span>
              </div>
            )}
            {summary.otherTaxes.custom.map((t, idx) => (
              <div key={`${t.name}-${idx}`} className="py-2.5 flex items-center justify-between">
                <span className="text-ivory/75">
                  {t.name} ({t.ratePercent}% s/ {t.base === 'NET' ? 'Neto' : 'Bruto'})
                </span>
                <span className="font-bold text-ivory tabular-nums">{fmtARS(t.amount)}</span>
              </div>
            ))}
            <div className="pt-3 mt-1 flex items-center justify-between text-sm">
              <span className="font-bold text-ivory">Total carga tributaria estimada</span>
              <span className="font-extrabold text-rose-400 tabular-nums">{fmtARS(summary.totals.totalEstimatedTaxes)}</span>
            </div>
            <div className="pt-2 flex items-center justify-between text-sm">
              <span className="font-bold text-emerald-400">Neto estimado post-impuestos</span>
              <span className="font-extrabold text-emerald-400 tabular-nums">{fmtARS(summary.totals.netAfterTaxes)}</span>
            </div>
          </div>
          <p className="text-[11px] text-ivory/40 pt-2 border-t border-ivory/10">
            Cálculo orientativo en tiempo real basado en tus ventas, compras y tasas cargadas. No reemplaza la liquidación de tu contador (retenciones bancarias, percepciones o saldos de períodos anteriores).
          </p>
        </div>
      </div>
    </div>
  );
}
