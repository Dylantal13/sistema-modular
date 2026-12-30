'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  X, FolderOpen, FileText, Printer, RefreshCw, Search, Loader2, ExternalLink, CheckCircle2, Smartphone, Monitor,
} from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import {
  isDirectoryPickerSupported,
  isMobileDevice,
  listLocalFolderDocuments,
  openBrowserPrintInvoice,
  openLocalFolderDocument,
  pickTicketDirectory,
  saveInvoicePdfToFolder,
  saveProformaPdfToFolder,
  setLocalFolderLastSyncAt,
  type LocalFolderDocumentEntry,
  type PrintableInvoiceData,
} from '@/lib/ticket-printer';

interface Props {
  onClose: () => void;
}

const fmtARS = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);

export default function OrderDocumentsHistoryModal({ onClose }: Props) {
  const [tab, setTab] = useState<'ALL' | 'FACTURA' | 'PROFORMA'>('ALL');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [cloudDocs, setCloudDocs] = useState<PrintableInvoiceData[]>([]);
  const [localState, setLocalState] = useState<{
    supported: boolean;
    hasFolder: boolean;
    folderName: string | null;
    documents: LocalFolderDocumentEntry[];
  }>({ supported: false, hasFolder: false, folderName: null, documents: [] });

  const mobile = useMemo(() => isMobileDevice() || !isDirectoryPickerSupported(), []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [cloudRes, localRes] = await Promise.all([
        api.get<{ documents?: PrintableInvoiceData[] }>('/menu/orders/documents-sync').catch(() => ({ data: { documents: [] } })),
        listLocalFolderDocuments(),
      ]);
      setCloudDocs(Array.isArray(cloudRes.data?.documents) ? cloudRes.data.documents : []);
      setLocalState(localRes);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleEnableFolder = async () => {
    const res = await pickTicketDirectory({ commit: true });
    if (!res.ok) {
      if (res.error) toast.error(res.error);
      return;
    }
    toast.success(`Carpeta local habilitada (/${res.folderName}) · Sincronizando documentos...`);
    await handleSyncNow();
  };

  const handleSyncNow = async () => {
    setSyncing(true);
    try {
      const { data } = await api.get<{ documents?: PrintableInvoiceData[] }>('/menu/orders/documents-sync');
      const docs = Array.isArray(data?.documents) ? data.documents : [];
      let savedF = 0;
      let savedP = 0;
      for (const doc of docs) {
        const res = doc.invoiceType === 'PROFORMA'
          ? await saveProformaPdfToFolder(doc, undefined, { skipDownloadFallback: true })
          : await saveInvoicePdfToFolder(doc, undefined, { skipDownloadFallback: true });
        if (res.ok && res.mode === 'folder' && !res.skippedDuplicate) {
          if (doc.invoiceType === 'PROFORMA') savedP++;
          else savedF++;
        }
      }
      setLocalFolderLastSyncAt(new Date().toISOString());
      const tot = savedF + savedP;
      if (tot > 0) {
        toast.success(`Sincronizados ${tot} PDF(s) en tu carpeta local (${savedF} facturas, ${savedP} proformas)`);
      } else {
        toast.success('Tu carpeta local ya está al día');
      }
      await loadAll();
    } catch {
      toast.error('No se pudo sincronizar la carpeta');
    } finally {
      setSyncing(false);
    }
  };

  const filteredLocal = useMemo(() => {
    const q = search.trim().toLowerCase();
    return localState.documents.filter((d) => {
      if (tab !== 'ALL' && d.kind !== tab) return false;
      if (!q) return true;
      return d.fileName.toLowerCase().includes(q) || d.dateFolder.toLowerCase().includes(q);
    });
  }, [localState.documents, tab, search]);

  const filteredCloud = useMemo(() => {
    const q = search.trim().toLowerCase();
    return cloudDocs.filter((d) => {
      const kind = d.invoiceType === 'PROFORMA' ? 'PROFORMA' : 'FACTURA';
      if (tab !== 'ALL' && kind !== tab) return false;
      if (!q) return true;
      return (
        d.docNumber.toLowerCase().includes(q) ||
        (d.recipientName ?? '').toLowerCase().includes(q) ||
        (d.cae ?? '').toLowerCase().includes(q)
      );
    });
  }, [cloudDocs, tab, search]);

  return (
    <div className="fixed inset-0 z-[105] bg-black/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4">
      <div className="w-full max-w-3xl h-[90dvh] sm:h-[680px] max-h-[92dvh] bg-navy-light border border-gold/25 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3 border-b border-gold/15 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-gold shrink-0" />
              <h2 className="text-sm sm:text-base font-bold text-ivory truncate">
                Historial de Facturas y Proformas
              </h2>
            </div>
            <p className="text-[11px] text-ivory/50 truncate">
              Los PDFs se guardan en tu carpeta local (facturas/ y proformas/) sin ocupar espacio en el servidor.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-ivory/50 hover:text-ivory hover:bg-white/10 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Estado de carpeta local por dispositivo (PC vs Teléfono) */}
        <div className="px-4 py-2.5 border-b border-ivory/10 bg-navy/40 shrink-0">
          {mobile ? (
            <div className="flex items-center gap-2 text-xs text-ivory/70">
              <Smartphone className="w-4 h-4 text-gold shrink-0" />
              <span>
                Dispositivo móvil detectado: los documentos emitidos quedan en cola y se sincronizan automáticamente en tu PC al abrir la app.
              </span>
            </div>
          ) : !localState.hasFolder ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-xl bg-gold/10 border border-gold/30 p-3">
              <div className="flex items-start gap-2 min-w-0">
                <FolderOpen className="w-4 h-4 text-gold shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-ivory">Habilitá tu carpeta local en esta PC</p>
                  <p className="text-[11px] text-ivory/65">
                    Guardamos automáticamente tickets, facturas/ y proformas/ en tu disco para que puedas abrirlos desde acá sin gastar almacenamiento.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleEnableFolder()}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold shrink-0"
              >
                <FolderOpen className="w-3.5 h-3.5" /> Elegir carpeta
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs text-emerald-400 font-semibold min-w-0">
                <Monitor className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  Carpeta activa en esta PC: <strong>/{localState.folderName}</strong> ({localState.documents.length} PDFs)
                </span>
              </div>
              <button
                type="button"
                disabled={syncing}
                onClick={() => void handleSyncNow()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory disabled:opacity-50"
              >
                <RefreshCw className={`w-3 h-3 text-gold ${syncing ? 'animate-spin' : ''}`} />
                Sincronizar ahora
              </button>
            </div>
          )}
        </div>

        {/* Filtros */}
        <div className="px-4 py-2.5 border-b border-ivory/10 flex flex-col sm:flex-row sm:items-center gap-2 shrink-0">
          <div className="grid grid-cols-3 gap-1 bg-navy border border-ivory/15 rounded-xl p-1 shrink-0">
            {([
              { id: 'ALL' as const, label: 'Todos' },
              { id: 'FACTURA' as const, label: 'Facturas' },
              { id: 'PROFORMA' as const, label: 'Proformas' },
            ]).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                  tab === t.id ? 'bg-gold text-navy' : 'text-ivory/60 hover:text-ivory'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="relative flex-1 min-w-0">
            <Search className="w-3.5 h-3.5 text-ivory/40 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por número, cliente o archivo..."
              className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-navy border border-ivory/15 focus:border-gold text-xs text-ivory outline-none"
            />
          </div>
        </div>

        {/* Lista */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {loading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-xs text-ivory/50">
              <Loader2 className="w-4 h-4 animate-spin text-gold" /> Cargando documentos...
            </div>
          ) : (
            <>
              {/* Sección 1: Archivos guardados en carpeta local (si existe) */}
              {localState.hasFolder && filteredLocal.length > 0 && (
                <div className="space-y-2">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-ivory/50">
                    En tu carpeta local ({filteredLocal.length})
                  </p>
                  <div className="space-y-1.5">
                    {filteredLocal.map((doc) => (
                      <div
                        key={doc.relativePath}
                        className="rounded-xl bg-navy/50 border border-ivory/15 px-3 py-2 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                doc.kind === 'FACTURA'
                                  ? 'bg-emerald-500/15 text-emerald-400'
                                  : 'bg-sky-500/15 text-sky-400'
                              }`}
                            >
                              {doc.kind === 'FACTURA' ? 'Factura' : 'Proforma'}
                            </span>
                            <span className="text-xs font-semibold text-ivory truncate">{doc.fileName}</span>
                          </div>
                          <p className="text-[10px] text-ivory/45 mt-0.5">
                            {doc.dateFolder} · {Math.max(1, Math.round(doc.size / 1024))} KB
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            const ok = await openLocalFolderDocument(doc.relativePath);
                            if (!ok) toast.error('No se pudo abrir el archivo local');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-gold/15 hover:bg-gold/25 border border-gold/35 text-xs font-bold text-gold shrink-0"
                        >
                          <ExternalLink className="w-3.5 h-3.5" /> Abrir PDF
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Sección 2: Registros recientes (últimos 30 días — reimpresión / guardado al vuelo) */}
              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wide text-ivory/50">
                  Comprobantes emitidos (últimos 30 días · {filteredCloud.length})
                </p>
                {filteredCloud.length === 0 ? (
                  <div className="py-10 text-center text-xs text-ivory/45 border border-dashed border-ivory/15 rounded-xl">
                    No hay facturas ni proformas emitidas todavía.
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {filteredCloud.map((doc) => {
                      const isProforma = doc.invoiceType === 'PROFORMA';
                      return (
                        <div
                          key={doc.documentId}
                          className="rounded-xl bg-navy/40 border border-ivory/15 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                  isProforma
                                    ? 'bg-sky-500/15 text-sky-400'
                                    : 'bg-emerald-500/15 text-emerald-400'
                                }`}
                              >
                                {isProforma ? 'Prefactura' : doc.invoiceType.replace('AFIP_', 'Factura ')}
                              </span>
                              <span className="text-xs font-bold text-ivory">{doc.docNumber}</span>
                              <span className="text-xs text-ivory/75 truncate">· {doc.recipientName || 'Consumidor Final'}</span>
                            </div>
                            <p className="text-[10px] text-ivory/50 mt-0.5">
                              {doc.dateLabel} · <strong className="text-gold">{fmtARS(doc.total)}</strong>
                              {doc.cae ? ` · CAE ${doc.cae}` : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => openBrowserPrintInvoice(doc)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory"
                            >
                              <Printer className="w-3.5 h-3.5 text-gold" /> Imprimir
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                const res = isProforma
                                  ? await saveProformaPdfToFolder(doc)
                                  : await saveInvoicePdfToFolder(doc);
                                if (res.ok) {
                                  toast.success(
                                    res.mode === 'folder'
                                      ? `Guardado en ${res.relativePath}`
                                      : `PDF descargado (${res.fileName})`,
                                  );
                                  if (res.mode === 'folder') void loadAll();
                                } else if (res.error) {
                                  toast.error(res.error);
                                }
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-gold/15 hover:bg-gold/25 border border-gold/35 text-xs font-bold text-gold"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" /> PDF
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
