'use client';

import { useState } from 'react';
import { Database, FileSpreadsheet, FileJson, Loader2, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';

interface BackupPayload {
  exportedAt: string;
  tenant: { name: string; slug: string; email: string; phone?: string | null; address?: string | null };
  summary: Record<string, number>;
  data: {
    products: Array<Record<string, unknown>>;
    variants: Array<Record<string, unknown>>;
    clients: Array<Record<string, unknown>>;
    suppliers: Array<Record<string, unknown>>;
    sales: Array<Record<string, unknown>>;
    purchases: Array<Record<string, unknown>>;
    expenses: Array<Record<string, unknown>>;
    cashRegisters: Array<Record<string, unknown>>;
    vouchers: Array<Record<string, unknown>>;
    appointments: Array<Record<string, unknown>>;
  };
}

export default function TenantBackupCard() {
  const [downloading, setDownloading] = useState<null | 'xlsx' | 'json'>(null);

  const fetchBackup = async (): Promise<BackupPayload | null> => {
    try {
      const { data } = await api.get<BackupPayload>('/tenants/export-backup');
      return data;
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'No se pudo generar el respaldo del local');
      return null;
    }
  };

  const handleDownloadExcel = async () => {
    setDownloading('xlsx');
    try {
      const backup = await fetchBackup();
      if (!backup) return;
      const XLSX = await import('xlsx');
      const wb = XLSX.utils.book_new();

      const sheets: Array<[string, Array<Record<string, unknown>>]> = [
        ['Productos', backup.data.products],
        ['Variantes', backup.data.variants],
        ['Clientes', backup.data.clients],
        ['Proveedores', backup.data.suppliers],
        ['Ventas', backup.data.sales],
        ['Compras', backup.data.purchases],
        ['Gastos', backup.data.expenses],
        ['Cajas', backup.data.cashRegisters],
        ['Vales y GiftCards', backup.data.vouchers],
        ['Turnos', backup.data.appointments],
      ];

      let added = 0;
      for (const [sheetName, rows] of sheets) {
        if (!rows || rows.length === 0) continue;
        const ws = XLSX.utils.json_to_sheet(rows);
        XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
        added++;
      }

      if (added === 0) {
        const ws = XLSX.utils.json_to_sheet([{ Comercio: backup.tenant.name, Exportado: backup.exportedAt }]);
        XLSX.utils.book_append_sheet(wb, ws, 'Resumen');
      }

      const dateTag = new Date().toISOString().slice(0, 10);
      XLSX.writeFile(wb, `respaldo-${backup.tenant.slug}-${dateTag}.xlsx`);
      toast.success('Respaldo completo en Excel descargado');
    } catch {
      toast.error('No se pudo armar el archivo Excel');
    } finally {
      setDownloading(null);
    }
  };

  const handleDownloadJson = async () => {
    setDownloading('json');
    try {
      const backup = await fetchBackup();
      if (!backup) return;
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const dateTag = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `respaldo-${backup.tenant.slug}-${dateTag}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success('Respaldo JSON descargado');
    } finally {
      setDownloading(null);
    }
  };

  return (
    <div className="rounded-2xl bg-navy-light border border-ivory/10 p-5 space-y-3">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h3 className="text-sm font-semibold text-ivory flex items-center gap-2">
            <Database className="w-4 h-4 text-gold" />
            Respaldo completo de tus datos
          </h3>
          <p className="text-xs text-ivory/50 mt-0.5">
            Descargá toda la base de tu local (productos, variantes, clientes, proveedores, ventas, compras, gastos, caja, vales y turnos) cuando quieras.
          </p>
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400/90">
          <ShieldCheck className="w-3.5 h-3.5" /> Sin claves ni credenciales
        </span>
      </div>

      <div className="flex items-center gap-2.5 flex-wrap pt-1">
        <button
          type="button"
          disabled={downloading !== null}
          onClick={handleDownloadExcel}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gold text-navy text-xs font-semibold hover:opacity-90 disabled:opacity-50 transition-opacity"
        >
          {downloading === 'xlsx' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileSpreadsheet className="w-3.5 h-3.5" />}
          Descargar todo en Excel (.xlsx)
        </button>
        <button
          type="button"
          disabled={downloading !== null}
          onClick={handleDownloadJson}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory/80 text-xs font-medium disabled:opacity-50 transition-colors"
        >
          {downloading === 'json' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileJson className="w-3.5 h-3.5 text-gold" />}
          Respaldo técnico (.json)
        </button>
      </div>
    </div>
  );
}
