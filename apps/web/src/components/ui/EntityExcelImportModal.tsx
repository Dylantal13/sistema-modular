'use client';

import { useState, useRef } from 'react';
import { X, Upload, Download, Loader2, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { CustomSelect } from '@/components/ui/CustomSelect';

type EntityKind = 'clients' | 'suppliers';

interface Props {
  kind: EntityKind;
  onClose: () => void;
  onImported: () => Promise<void> | void;
}

const normKey = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

function mapRow(kind: EntityKind, raw: Record<string, unknown>) {
  const entries = Object.entries(raw).map(([k, v]) => [normKey(k), String(v ?? '').trim()] as const);
  const pick = (patterns: RegExp[]) => {
    for (const [k, v] of entries) {
      if (!v) continue;
      if (patterns.some((p) => p.test(k))) return v;
    }
    return undefined;
  };

  const name = pick([/^nombre/, /razon social/, /^cliente$/, /^proveedor$/, /^empresa$/, /^name$/]);
  if (!name) return null;

  const phone = pick([/tel/, /cel/, /whatsapp/, /phone/, /movil/]);
  const email = pick([/mail/, /correo/]);
  const address = pick([/direcc/, /domicil/, /address/]);
  const notes = pick([/nota/, /observ/, /coment/]);

  if (kind === 'clients') {
    const document = pick([/dni/, /cuit/, /cuil/, /doc/]);
    return { name, phone, document, email, address, notes };
  }
  const cuit = pick([/cuit/, /cuil/, /doc/]);
  const contact = pick([/contacto/, /responsable/, /vendedor/, /referente/]);
  return { name, cuit, contact, phone, email, address, notes };
}

export default function EntityExcelImportModal({ kind, onClose, onImported }: Props) {
  const isClients = kind === 'clients';
  const fileRef = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<Array<Record<string, string | undefined>>>([]);
  const [fileName, setFileName] = useState('');
  const [duplicateMode, setDuplicateMode] = useState<'skip' | 'update'>('skip');
  const [importing, setImporting] = useState(false);

  const handleDownloadTemplate = async () => {
    const XLSX = await import('xlsx');
    const sample = isClients
      ? [
          { Nombre: 'Juan Pérez', Teléfono: '1155443322', 'DNI / CUIT': '34123456', Email: 'juan@ejemplo.com', Dirección: 'Av. Rivadavia 1234', Notas: 'Cliente habitual' },
          { Nombre: 'María González', Teléfono: '1166778899', 'DNI / CUIT': '27309876541', Email: '', Dirección: '', Notas: '' },
        ]
      : [
          { Nombre: 'Distribuidora Central', CUIT: '30-71234567-8', Contacto: 'Carlos López', Teléfono: '1144332211', Email: 'ventas@central.com', Dirección: 'Warnes 450, CABA', Notas: 'Cuenta corriente 30 días' },
          { Nombre: 'Textil Sur SRL', CUIT: '30-70987654-3', Contacto: 'Laura', Teléfono: '1155667788', Email: '', Dirección: '', Notas: '' },
        ];
    const ws = XLSX.utils.json_to_sheet(sample);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, isClients ? 'Clientes' : 'Proveedores');
    XLSX.writeFile(wb, isClients ? 'plantilla-clientes.xlsx' : 'plantilla-proveedores.xlsx');
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const XLSX = await import('xlsx');
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
      const parsed = json
        .map((r) => mapRow(kind, r))
        .filter((r): r is NonNullable<typeof r> => Boolean(r));
      if (parsed.length === 0) {
        toast.error('No se encontraron filas válidas (asegurate de incluir la columna "Nombre")');
        return;
      }
      setFileName(file.name);
      setRows(parsed.slice(0, 500));
    } catch {
      toast.error('No se pudo leer el archivo Excel/CSV');
    }
  };

  const handleImport = async () => {
    if (rows.length === 0) return;
    setImporting(true);
    try {
      const endpoint = isClients ? '/clients/import' : '/suppliers/import';
      const { data } = await api.post<{ created: number; updated: number; skipped: number }>(endpoint, {
        rows,
        duplicateMode,
      });
      toast.success(
        `${isClients ? 'Clientes' : 'Proveedores'} importados: ${data.created} nuevos · ${data.updated} actualizados · ${data.skipped} omitidos`,
      );
      await onImported();
      onClose();
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Error al importar');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <div className="bg-navy border border-ivory/15 rounded-2xl shadow-2xl w-full max-w-xl max-h-[88vh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-ivory/10 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-ivory">
              Importar {isClients ? 'Clientes' : 'Proveedores'} desde Excel
            </h3>
            <p className="text-[11px] text-ivory/45 mt-0.5">
              Subí un archivo .xlsx o .csv. Detectamos automáticamente duplicados.
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 text-ivory/40 hover:text-ivory rounded-lg">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-medium text-ivory/80"
            >
              <Download className="w-3.5 h-3.5 text-gold" /> Descargar plantilla modelo
            </button>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-gold/15 hover:bg-gold/25 border border-gold/35 text-xs font-semibold text-gold"
            >
              <Upload className="w-3.5 h-3.5" /> {fileName ? 'Cambiar archivo' : 'Elegir archivo Excel / CSV'}
            </button>
            <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" onChange={handleFile} className="hidden" />
          </div>

          {rows.length > 0 ? (
            <>
              <div className="flex items-center justify-between gap-3 flex-wrap text-xs bg-white/[0.02] border border-ivory/10 rounded-xl px-3.5 py-2.5">
                <span className="inline-flex items-center gap-1.5 text-emerald-300 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5" /> {rows.length} filas listas ({fileName})
                </span>
                <div className="flex items-center gap-2">
                  <span className="text-ivory/50">Si ya existe:</span>
                  <CustomSelect
                    value={duplicateMode}
                    onChange={(v) => setDuplicateMode(v as 'skip' | 'update')}
                    options={[
                      { value: 'skip', label: 'Omitir' },
                      { value: 'update', label: 'Actualizar datos' },
                    ]}
                    className="min-w-[140px]"
                    buttonClassName="!py-1 !px-2 !text-[11px] !rounded-lg !border-ivory/15"
                  />
                </div>
              </div>

              <div className="rounded-xl border border-ivory/10 overflow-hidden">
                <table className="w-full text-xs">
                  <thead className="bg-white/[0.03] text-[10px] uppercase tracking-wide text-ivory/45">
                    <tr>
                      <th className="text-left px-3 py-2 font-medium">Nombre</th>
                      <th className="text-left px-3 py-2 font-medium">{isClients ? 'DNI / CUIT' : 'CUIT'}</th>
                      <th className="text-left px-3 py-2 font-medium">Teléfono</th>
                      <th className="text-left px-3 py-2 font-medium">Email</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ivory/10">
                    {rows.slice(0, 8).map((r, i) => (
                      <tr key={i}>
                        <td className="px-3 py-1.5 text-ivory font-medium truncate max-w-[160px]">{r.name}</td>
                        <td className="px-3 py-1.5 text-ivory/60 font-mono">{(isClients ? r.document : r.cuit) || '—'}</td>
                        <td className="px-3 py-1.5 text-ivory/60">{r.phone || '—'}</td>
                        <td className="px-3 py-1.5 text-ivory/50 truncate max-w-[140px]">{r.email || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {rows.length > 8 && (
                  <p className="text-[11px] text-ivory/40 text-center py-1.5 bg-white/[0.02] border-t border-ivory/10">
                    ... y {rows.length - 8} filas más
                  </p>
                )}
              </div>
            </>
          ) : (
            <div className="py-10 text-center border border-dashed border-ivory/15 rounded-xl text-xs text-ivory/45">
              Bajá la plantilla o subí directamente tu Excel con columnas <strong>Nombre</strong>, <strong>Teléfono</strong>, <strong>{isClients ? 'DNI / CUIT' : 'CUIT'}</strong> y <strong>Email</strong>.
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-ivory/10 flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 text-xs text-ivory/60 hover:text-ivory">
            Cancelar
          </button>
          <button
            type="button"
            disabled={importing || rows.length === 0}
            onClick={handleImport}
            className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-gold text-navy text-xs font-semibold hover:opacity-90 disabled:opacity-40"
          >
            {importing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {importing ? 'Importando...' : `Importar (${rows.length})`}
          </button>
        </div>
      </div>
    </div>
  );
}
