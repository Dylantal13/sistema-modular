'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { FolderOpen, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import {
  checkTicketFolderHealth,
  getLocalFolderLastSyncAt,
  getOrCreateDeviceId,
  isDirectoryPickerSupported,
  isMobileDevice,
  reactivateTicketFolderPermission,
  saveInvoicePdfToFolder,
  saveProformaPdfToFolder,
  setLocalFolderLastSyncAt,
  verifyAndRepairTicketFolder,
  type PrintableInvoiceData,
  type TicketFolderHealthStatus,
} from '@/lib/ticket-printer';

/**
 * Ejecuta la verificación silenciosa de la carpeta local en PC al cargar POS / Pedidos.
 * - En teléfonos/tablets móviles (iOS/Android) se omite automáticamente (no molesta).
 * - En PC con carpeta habilitada, sincroniza automáticamente Facturas ARCA y Proformas
 *   generadas desde otros dispositivos (ej. celular) guardándolas en `facturas/` y `proformas/`.
 */
export default function TicketFolderHealthBanner() {
  const [status, setStatus] = useState<TicketFolderHealthStatus>('ok');
  const [folderName, setFolderName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const syncedRef = useRef(false);

  const syncPendingDocsToPcFolder = useCallback(async () => {
    if (syncedRef.current) return;
    syncedRef.current = true;
    try {
      getOrCreateDeviceId();
      const since = getLocalFolderLastSyncAt();
      const params = new URLSearchParams();
      if (since) params.set('since', since);
      const { data } = await api.get<{ documents?: PrintableInvoiceData[] }>(
        `/menu/orders/documents-sync${params.toString() ? `?${params}` : ''}`,
      );
      const docs = Array.isArray(data?.documents) ? data.documents : [];
      let savedFacturas = 0;
      let savedProformas = 0;
      for (const doc of docs) {
        const res = doc.invoiceType === 'PROFORMA'
          ? await saveProformaPdfToFolder(doc, undefined, { skipDownloadFallback: true })
          : await saveInvoicePdfToFolder(doc, undefined, { skipDownloadFallback: true });
        if (res.ok && res.mode === 'folder' && !res.skippedDuplicate) {
          if (doc.invoiceType === 'PROFORMA') savedProformas++;
          else savedFacturas++;
        }
      }
      setLocalFolderLastSyncAt(new Date().toISOString());
      const totalSaved = savedFacturas + savedProformas;
      if (totalSaved > 0) {
        const parts: string[] = [];
        if (savedFacturas > 0) parts.push(`${savedFacturas} factura${savedFacturas === 1 ? '' : 's'}`);
        if (savedProformas > 0) parts.push(`${savedProformas} proforma${savedProformas === 1 ? '' : 's'}`);
        toast.success(`Carpeta local sincronizada: ${parts.join(' y ')} guardada${totalSaved === 1 ? '' : 's'}`);
      }
    } catch {
      /* silencioso */
    }
  }, []);

  const check = useCallback(async () => {
    if (isMobileDevice() || !isDirectoryPickerSupported()) {
      setStatus('ok');
      return;
    }
    const res = await checkTicketFolderHealth();
    setStatus(res.status);
    setFolderName(res.folderName);
    if (res.status === 'ok') {
      // Auto-reparación silenciosa + sincronización de documentos pendientes generados desde móvil/otras PCs
      verifyAndRepairTicketFolder().catch(() => {});
      void syncPendingDocsToPcFolder();
    }
  }, [syncPendingDocsToPcFolder]);

  useEffect(() => {
    check();
  }, [check]);

  if (isMobileDevice() || !isDirectoryPickerSupported()) return null;
  if (status !== 'needs_permission' && status !== 'missing') return null;

  const handleFix = async () => {
    setBusy(true);
    try {
      const res = await reactivateTicketFolderPermission();
      if (res.ok) {
        setStatus('ok');
        toast.success(`Carpeta local reactivada${res.folderName ? ` (/${res.folderName})` : ''}`);
        syncedRef.current = false;
        void syncPendingDocsToPcFolder();
      } else if (res.error) {
        toast.error(res.error);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-amber-500/10 border border-amber-400/30 text-xs text-amber-200">
      <div className="flex items-center gap-2 min-w-0">
        <FolderOpen className="w-3.5 h-3.5 text-amber-400 shrink-0" />
        <span className="truncate">
          {status === 'missing'
            ? `La carpeta local${folderName ? ` (/${folderName})` : ''} fue movida o eliminada.`
            : `Reactivá el acceso a la carpeta local${folderName ? ` (/${folderName})` : ''} para sincronizar tickets, facturas y proformas.`}
        </span>
      </div>
      <button
        type="button"
        disabled={busy}
        onClick={handleFix}
        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-navy font-extrabold text-[11px] shrink-0 disabled:opacity-50"
      >
        <RefreshCw className={`w-3 h-3 ${busy ? 'animate-spin' : ''}`} />
        {status === 'missing' ? 'Elegir carpeta' : 'Reactivar (1 clic)'}
      </button>
    </div>
  );
}
