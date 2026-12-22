'use client';

import { useState } from 'react';
import { X, FileSpreadsheet, FileText, AlertTriangle, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';

interface IvaDigitalPayload {
  month: string;
  type: 'ventas' | 'compras';
  count: number;
  warnings: string[];
  cbteFilename: string;
  alicuotasFilename: string;
  cbteTxt: string;
  alicuotasTxt: string;
  excelRows: Array<Record<string, string | number>>;
  alicuotasRows: Array<Record<string, string | number>>;
}

interface Props {
  onClose: () => void;
}

function downloadTextFile(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export default function IvaDigitalExportModal({ onClose }: Props) {
  const now = new Date();
  const defaultMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const [month, setMonth] = useState(defaultMonth);
  const [bookType, setBookType] = useState<'ventas' | 'compras'>('ventas');
  const [loading, setLoading] = useState(false);
  const [preview, setPreview] = useState<IvaDigitalPayload | null>(null);

  const fetchExport = async (): Promise<IvaDigitalPayload | null> => {
    setLoading(true);
    try {
      const { data } = await api.get<IvaDigitalPayload>('/billing/iva-digital', {
        params: { month, type: bookType },
      });
      setPreview(data);
      return data;
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'No se pudo generar el Libro IVA Digital');
      return null;
    } finally {
      setLoading(false);
    }
  };

  const handleDownloadTxt = async () => {
    const data = await fetchExport();
    if (!data) return;
    if (data.count === 0) {
      toast.info(`No hay comprobantes de ${bookType} en ${month}`);
      return;
    }
    downloadTextFile(data.cbteFilename, data.cbteTxt);
    if (data.alicuotasTxt.trim()) {
      setTimeout(() => downloadTextFile(data.alicuotasFilename, data.alicuotasTxt), 250);
    }
    toast.success(`Descargados archivos .txt ARCA (${data.count} comprobantes)`);
  };

  const handleDownloadExcel = async () => {
    const data = await fetchExport();
    if (!data) return;
    if (data.count === 0) {
      toast.info(`No hay comprobantes de ${bookType} en ${month}`);
      return;
    }
    try {
      const XLSX = await import('xlsx');
      const wb = XLSX.utils.book_new();
      const wsCbte = XLSX.utils.json_to_sheet(data.excelRows);
      XLSX.utils.book_append_sheet(wb, wsCbte, 'Comprobantes');
      if (data.alicuotasRows.length > 0) {
        const wsAli = XLSX.utils.json_to_sheet(data.alicuotasRows);
        XLSX.utils.book_append_sheet(wb, wsAli, 'Alicuotas');
      }
      XLSX.writeFile(wb, `Libro_IVA_${bookType}_${month}.xlsx`);
      toast.success(`Excel generado (${data.count} comprobantes)`);
    } catch {
      toast.error('No se pudo generar el archivo Excel');
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <div className="bg-navy border border-ivory/15 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
        <div className="px-5 py-4 border-b border-ivory/10 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-ivory">Libro IVA Digital (ARCA / Excel)</h3>
            <p className="text-[11px] text-ivory/45 mt-0.5">
              Exportá en formato oficial RG 4597 (.txt) o en planilla Excel (.xlsx) para tu contador.
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 text-ivory/40 hover:text-ivory rounded-lg">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Tipo de libro */}
          <div className="inline-flex w-full rounded-xl bg-white/[0.04] border border-ivory/10 p-0.5">
            {([
              { key: 'ventas' as const,  label: 'Libro IVA Ventas' },
              { key: 'compras' as const, label: 'Libro IVA Compras' },
            ]).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => { setBookType(opt.key); setPreview(null); }}
                className={`flex-1 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  bookType === opt.key ? 'bg-gold text-navy font-semibold' : 'text-ivory/55 hover:text-ivory'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Período */}
          <div>
            <label className="block text-[11px] font-medium text-ivory/55 mb-1">Período (mes)</label>
            <input
              type="month"
              value={month}
              onChange={(e) => { setMonth(e.target.value); setPreview(null); }}
              className="w-full bg-navy-light border border-ivory/15 focus:border-gold/50 rounded-xl px-3 py-2 text-xs text-ivory outline-none"
            />
          </div>

          {/* Advertencias si faltan datos */}
          {preview && preview.warnings.length > 0 && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 p-3 space-y-1 max-h-28 overflow-y-auto">
              <p className="text-[11px] font-semibold text-amber-300 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> Avisos ({preview.warnings.length})
              </p>
              {preview.warnings.slice(0, 5).map((w, i) => (
                <p key={i} className="text-[11px] text-amber-200/80">{w}</p>
              ))}
            </div>
          )}

          {/* Botones de descarga */}
          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              disabled={loading}
              onClick={handleDownloadExcel}
              className="flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-xs font-semibold transition-colors disabled:opacity-50"
            >
              {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileSpreadsheet className="w-3.5 h-3.5" />}
              Excel (.xlsx)
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={handleDownloadTxt}
              className="flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-gold text-navy text-xs font-semibold hover:opacity-90 transition-opacity disabled:opacity-50"
            >
              {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />}
              ARCA (.txt)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
