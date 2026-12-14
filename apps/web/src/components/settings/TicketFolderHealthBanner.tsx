'use client';

import { useState, useEffect, useCallback } from 'react';
import { FolderOpen, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import {
  checkTicketFolderHealth,
  reactivateTicketFolderPermission,
  verifyAndRepairTicketFolder,
  type TicketFolderHealthStatus,
} from '@/lib/ticket-printer';

/**
 * Ejecuta la verificación silenciosa de la carpeta de tickets al cargar POS / Pedidos.
 * Si la carpeta está sana, no muestra absolutamente nada.
 * Solo si el permiso venció (al reiniciar Chrome) o la carpeta raíz fue movida/borrada,
 * muestra un aviso compacto de 1 clic para reactivarla.
 */
export default function TicketFolderHealthBanner() {
  const [status, setStatus] = useState<TicketFolderHealthStatus>('ok');
  const [folderName, setFolderName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const check = useCallback(async () => {
    const res = await checkTicketFolderHealth();
    setStatus(res.status);
    setFolderName(res.folderName);
    if (res.status === 'ok') {
      // Auto-reparación silenciosa (carpetas renombradas o PDFs sueltos)
      verifyAndRepairTicketFolder().catch(() => {});
    }
  }, []);

  useEffect(() => {
    check();
  }, [check]);

  if (status !== 'needs_permission' && status !== 'missing') return null;

  const handleFix = async () => {
    setBusy(true);
    try {
      const res = await reactivateTicketFolderPermission();
      if (res.ok) {
        setStatus('ok');
        toast.success(`Carpeta de tickets reactivada${res.folderName ? ` (/${res.folderName})` : ''}`);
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
            ? `La carpeta de tickets${folderName ? ` (/${folderName})` : ''} fue movida o eliminada.`
            : `Reactivá el acceso a la carpeta de tickets${folderName ? ` (/${folderName})` : ''} para seguir guardando PDFs automáticamente.`}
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
