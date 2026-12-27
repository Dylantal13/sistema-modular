'use client';

import { useMemo, useRef, useState } from 'react';
import {
  X, Upload, FileSpreadsheet, Download, CheckCircle2, AlertTriangle,
  Loader2, Check,
} from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { ACTION_BTN } from '@/lib/color-system';
import {
  parseWorkbookSheets,
  buildNormalizedRows,
  downloadImportTemplate,
  type ImportMode,
  type ParsedSheetData,
  type TargetField,
  type NormalizedImportRow,
} from '@/lib/smart-excel-import';

interface SmartExcelImportModalProps {
  mode: ImportMode;
  allowZeroPrice?: boolean;
  multiCurrencyEnabled?: boolean;
  onClose: () => void;
  onImported: () => void | Promise<void>;
}

const fmtARS = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);

const MENU_FIELD_OPTIONS: Array<{ value: TargetField; label: string }> = [
  { value: 'ignore', label: 'Ignorar columna' },
  { value: 'name', label: 'Nombre del plato *' },
  { value: 'price', label: 'Precio ($) *' },
  { value: 'categoryName', label: 'Categoría' },
  { value: 'description', label: 'Descripción' },
  { value: 'tags', label: 'Etiquetas (separadas por coma)' },
  { value: 'stock', label: 'Stock numérico en carta' },
];

const INVENTORY_FIELD_OPTIONS: Array<{ value: TargetField; label: string }> = [
  { value: 'ignore', label: 'Ignorar columna' },
  { value: 'name', label: 'Nombre del artículo *' },
  { value: 'price', label: 'Precio de venta ($)' },
  { value: 'costPrice', label: 'Costo ($)' },
  { value: 'categoryName', label: 'Categoría' },
  { value: 'sku', label: 'SKU / Código' },
  { value: 'barcode', label: 'Código de barras (EAN)' },
  { value: 'stock', label: 'Stock actual' },
  { value: 'minStock', label: 'Stock mínimo' },
  { value: 'ivaRate', label: 'Alícuota IVA (%)' },
  { value: 'supplierName', label: 'Proveedor habitual' },
  { value: 'variants', label: 'Variantes (Nombre:Stock | ...)' },
  { value: 'description', label: 'Descripción' },
];

export default function SmartExcelImportModal({
  mode,
  allowZeroPrice = false,
  multiCurrencyEnabled = false,
  onClose,
  onImported,
}: SmartExcelImportModalProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string>('');
  const [sheets, setSheets] = useState<ParsedSheetData[]>([]);
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const [mapping, setMapping] = useState<TargetField[]>([]);
  const [excludedIdx, setExcludedIdx] = useState<Set<number>>(new Set());
  const [importing, setImporting] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  const activeSheet = sheets[activeSheetIdx] ?? null;
  const fieldOptions = mode === 'MENU' ? MENU_FIELD_OPTIONS : INVENTORY_FIELD_OPTIONS;

  const processFile = async (file: File) => {
    try {
      const buf = await file.arrayBuffer();
      const parsed = await parseWorkbookSheets(buf, mode);
      if (parsed.length === 0) {
        toast.error('El archivo no contiene filas con datos');
        return;
      }
      setFileName(file.name);
      setSheets(parsed);
      setActiveSheetIdx(0);
      setMapping(parsed[0].mapping);
      setExcludedIdx(new Set());
    } catch {
      toast.error('No se pudo leer el archivo. Probá con .xlsx, .xls o .csv');
    }
  };

  const handleSheetChange = (nextIdxStr: string) => {
    const idx = Number(nextIdxStr);
    if (!Number.isFinite(idx) || !sheets[idx]) return;
    setActiveSheetIdx(idx);
    setMapping(sheets[idx].mapping);
    setExcludedIdx(new Set());
  };

  const handleMappingChange = (colIdx: number, nextField: TargetField) => {
    setMapping((prev) => {
      const next = [...prev];
      // Si otro campo tenía asignado el mismo destino (salvo 'ignore'), liberarlo para evitar duplicados
      if (nextField !== 'ignore') {
        for (let i = 0; i < next.length; i++) {
          if (i !== colIdx && next[i] === nextField) next[i] = 'ignore';
        }
      }
      next[colIdx] = nextField;
      return next;
    });
  };

  const normalizedRows: NormalizedImportRow[] = useMemo(() => {
    if (!activeSheet) return [];
    return buildNormalizedRows(activeSheet, mapping, mode, allowZeroPrice, multiCurrencyEnabled);
  }, [activeSheet, mapping, mode, allowZeroPrice, multiCurrencyEnabled]);

  const selectedRows = useMemo(
    () =>
      normalizedRows.filter((r) => {
        if (excludedIdx.has(r.rowIndex)) return false;
        return r.included;
      }),
    [normalizedRows, excludedIdx],
  );

  const warningCount = normalizedRows.filter((r) => Boolean(r.warning)).length;

  const toggleRow = (rowIndex: number) => {
    setExcludedIdx((prev) => {
      const next = new Set(prev);
      if (next.has(rowIndex)) next.delete(rowIndex);
      else next.add(rowIndex);
      return next;
    });
  };

  const handleConfirmImport = async () => {
    if (selectedRows.length === 0) {
      toast.error('No hay filas válidas seleccionadas para importar');
      return;
    }
    setImporting(true);
    try {
      if (mode === 'MENU') {
        const payload = {
          rows: selectedRows.slice(0, 500).map((r) => ({
            name: r.name,
            price: r.price,
            ...(multiCurrencyEnabled && r.currency && r.currency !== 'ARS'
              ? { currency: r.currency, foreignPrice: r.price }
              : {}),
            categoryName: r.categoryName || undefined,
            description: r.description,
            menuTags: r.menuTags,
            menuStock: r.stock,
          })),
        };
        const { data } = await api.post<{ created: number; updated: number }>('/menu/items/import', payload);
        toast.success(`Carta importada: ${data.created} creados · ${data.updated} actualizados`);
      } else {
        const payload = {
          rows: selectedRows.slice(0, 500).map((r) => ({
            name: r.name,
            categoryName: r.categoryName || 'General',
            sku: r.sku,
            barcode: r.barcode,
            price: r.price,
            ...(multiCurrencyEnabled && r.currency && r.currency !== 'ARS'
              ? { currency: r.currency, foreignPrice: r.price }
              : {}),
            costPrice: r.costPrice,
            stock: r.stock,
            minStock: r.minStock,
            ivaRate: r.ivaRate,
            supplierName: r.supplierName,
            variants: r.variants,
            description: r.description,
          })),
        };
        const { data } = await api.post<{ created: number; updated: number }>('/products/import', payload);
        toast.success(`Inventario importado: ${data.created} creados · ${data.updated} actualizados`);
      }
      await onImported();
      onClose();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al importar el archivo');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-navy-light border border-gold/25 rounded-2xl w-full max-w-5xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-ivory/10 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-ivory truncate">
                Importar Excel / CSV inteligente — {mode === 'MENU' ? 'Carta Digital QR' : 'Inventario'}
              </h3>
              <p className="text-xs text-ivory/50 truncate">
                Detecta automáticamente columnas, precios argentinos y categorías aunque tu planilla esté desordenada.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-ivory/45 hover:text-ivory hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {!activeSheet ? (
            <div className="space-y-4">
              <div
                onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f) processFile(f);
                }}
                onClick={() => fileRef.current?.click()}
                className={`border-2 border-dashed rounded-2xl p-10 text-center cursor-pointer transition-all ${
                  dragOver
                    ? 'border-gold bg-gold/10'
                    : 'border-ivory/20 hover:border-gold/50 bg-navy/40'
                }`}
              >
                <Upload className="w-10 h-10 text-gold mx-auto mb-3" />
                <p className="text-sm font-bold text-ivory">
                  Arrastrá tu archivo Excel o CSV acá, o hacé click para elegirlo
                </p>
                <p className="text-xs text-ivory/50 mt-1">
                  Formatos soportados: <code>.xlsx</code>, <code>.xls</code>, <code>.csv</code> · Hasta 500 filas por importación
                </p>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) processFile(f);
                    e.target.value = '';
                  }}
                />
              </div>

              <div className="rounded-xl bg-navy/50 border border-ivory/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs text-ivory/70 leading-relaxed">
                  <strong className="text-ivory">¿Tu Excel viene desordenado?</strong> No pasa nada: detectamos encabezados en cualquier fila, categorías intercaladas (ej. <em>&quot;BEBIDAS&quot;</em>), precios con <code>$</code> y puntos, e incluso listas en 1 sola columna.
                </div>
                <button
                  type="button"
                  onClick={() => downloadImportTemplate(mode)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/5 hover:bg-gold/15 border border-ivory/15 hover:border-gold/35 text-xs font-semibold text-ivory/80 hover:text-gold transition-colors shrink-0"
                >
                  <Download className="w-3.5 h-3.5" /> Descargar plantilla
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Barra de archivo + selector de hoja */}
              <div className="flex flex-wrap items-center justify-between gap-3 bg-navy/50 border border-ivory/10 rounded-xl px-4 py-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <FileSpreadsheet className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span className="text-xs font-bold text-ivory truncate">{fileName}</span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                    {selectedRows.length} listas para importar
                  </span>
                  {warningCount > 0 && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                      {warningCount} con advertencia
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {sheets.length > 1 && (
                    <div className="w-44">
                      <CustomSelect
                        value={String(activeSheetIdx)}
                        onChange={handleSheetChange}
                        options={sheets.map((s, idx) => ({
                          value: String(idx),
                          label: `Hoja: ${s.sheetName}`,
                        }))}
                        buttonClassName="py-1.5 text-xs"
                      />
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setSheets([]);
                      setFileName('');
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/70 hover:text-ivory transition-colors"
                  >
                    Cambiar archivo
                  </button>
                </div>
              </div>

              {/* Mapeo automático editable */}
              {!activeSheet.singleColumnMode ? (
                <div className="space-y-2">
                  <p className="text-xs font-bold text-ivory/80">
                    Columnas detectadas automáticamente (podés ajustar cualquiera antes de importar):
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {activeSheet.headers.map((header, colIdx) => {
                      const sampleVal = activeSheet.rawRows.find((r) => (r[colIdx] ?? '').trim())?.[colIdx] ?? '—';
                      return (
                        <div key={colIdx} className="rounded-xl bg-navy/60 border border-ivory/10 p-2.5 space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-bold text-ivory truncate">{header}</span>
                            <span className="text-[10px] text-ivory/40 truncate max-w-[120px]" title={sampleVal}>
                              Ej: {sampleVal}
                            </span>
                          </div>
                          <CustomSelect
                            value={mapping[colIdx] ?? 'ignore'}
                            onChange={(val) => handleMappingChange(colIdx, val as TargetField)}
                            options={fieldOptions}
                            buttonClassName="py-1.5 text-xs"
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="rounded-xl bg-gold/10 border border-gold/25 px-3.5 py-2.5 text-xs text-ivory/85">
                  Detectamos una lista en 1 sola columna y separamos automáticamente nombres, categorías y precios.
                </div>
              )}

              {/* Vista previa normalizada */}
              <div className="rounded-xl border border-ivory/10 overflow-hidden bg-navy/40">
                <div className="max-h-72 overflow-y-auto overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 bg-navy border-b border-ivory/10 z-10">
                      <tr>
                        <th className="px-3 py-2 text-left text-ivory/45 w-8">Inc.</th>
                        <th className="px-3 py-2 text-left text-ivory/45">Nombre</th>
                        <th className="px-3 py-2 text-left text-ivory/45">Categoría</th>
                        <th className="px-3 py-2 text-right text-ivory/45">Precio</th>
                        {mode === 'INVENTORY' && (
                          <>
                            <th className="px-3 py-2 text-right text-ivory/45">Costo</th>
                            <th className="px-3 py-2 text-right text-ivory/45">Stock</th>
                          </>
                        )}
                        <th className="px-3 py-2 text-left text-ivory/45">Estado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-ivory/5">
                      {normalizedRows.length === 0 ? (
                        <tr>
                          <td colSpan={mode === 'INVENTORY' ? 7 : 5} className="px-4 py-8 text-center text-ivory/40">
                            No se detectaron filas válidas. Revisá el mapeo de columnas arriba.
                          </td>
                        </tr>
                      ) : (
                        normalizedRows.slice(0, 150).map((row) => {
                          const isChecked = row.included && !excludedIdx.has(row.rowIndex);
                          return (
                            <tr key={row.rowIndex} className={isChecked ? 'hover:bg-white/[0.02]' : 'opacity-45'}>
                              <td className="px-3 py-2">
                                <button
                                  type="button"
                                  onClick={() => toggleRow(row.rowIndex)}
                                  className={`w-4 h-4 rounded flex items-center justify-center border ${
                                    isChecked
                                      ? 'bg-gold border-gold text-navy'
                                      : 'border-ivory/25 bg-transparent'
                                  }`}
                                >
                                  {isChecked && <Check className="w-3 h-3" />}
                                </button>
                              </td>
                              <td className="px-3 py-2 font-semibold text-ivory">
                                <span className="block truncate max-w-[240px]">{row.name}</span>
                                {row.description && (
                                  <span className="block text-[10px] text-ivory/45 truncate max-w-[240px]">
                                    {row.description}
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-2 text-ivory/70">{row.categoryName || '—'}</td>
                              <td className="px-3 py-2 text-right font-bold text-gold tabular-nums">
                                {row.currency && row.currency !== 'ARS'
                                  ? `${row.currency} ${row.price.toLocaleString('es-AR', { maximumFractionDigits: 2 })}`
                                  : fmtARS(row.price)}
                              </td>
                              {mode === 'INVENTORY' && (
                                <>
                                  <td className="px-3 py-2 text-right text-ivory/65 tabular-nums">
                                    {row.costPrice !== undefined ? fmtARS(row.costPrice) : '—'}
                                  </td>
                                  <td className="px-3 py-2 text-right text-ivory/75 tabular-nums">
                                    {row.stock !== undefined ? `${row.stock} u.` : '0 u.'}
                                  </td>
                                </>
                              )}
                              <td className="px-3 py-2">
                                {row.warning ? (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-300">
                                    <AlertTriangle className="w-3 h-3" /> {row.warning}
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-400">
                                    <CheckCircle2 className="w-3 h-3" /> OK
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
                {normalizedRows.length > 150 && (
                  <p className="text-[11px] text-ivory/45 px-3 py-1.5 border-t border-ivory/10">
                    Mostrando las primeras 150 filas de {normalizedRows.length} detectadas (se importarán hasta 500 seleccionadas).
                  </p>
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-ivory/10 flex items-center justify-between gap-3 shrink-0 bg-navy/50">
          <span className="text-xs text-ivory/45">
            {activeSheet ? `${selectedRows.length} de ${normalizedRows.length} filas seleccionadas` : 'Subí un archivo para previsualizar'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/75"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={importing || selectedRows.length === 0}
              onClick={handleConfirmImport}
              className={`px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-40 transition-colors ${ACTION_BTN.primary}`}
            >
              {importing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
              Importar {selectedRows.length > 0 ? `(${selectedRows.length})` : ''}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
