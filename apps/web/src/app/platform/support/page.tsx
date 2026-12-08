'use client';

import { useEffect, useState, useCallback } from 'react';
import { motion } from 'framer-motion';
import {
  KeyRound, RefreshCw, Copy, CheckCircle2, MessageCircle, RotateCcw, Loader2,
} from 'lucide-react';
import platformApi from '@/lib/platformApi';
import { toast } from 'sonner';

interface ResetReq {
  id: string;
  ticketCode: string;
  tenantSlug: string;
  tenantName: string | null;
  userEmail: string;
  userName: string | null;
  contactPhone: string | null;
  status: 'PENDING' | 'AUTO_SENT' | 'COMPLETED' | 'CANCELLED';
  resetUrl: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

const STATUS_META: Record<string, { label: string; cls: string }> = {
  PENDING:   { label: 'Pendiente',   cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  AUTO_SENT: { label: 'Auto-enviado',cls: 'bg-blue-500/15 text-blue-300 border-blue-500/30' },
  COMPLETED: { label: 'Resuelto',    cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  CANCELLED: { label: 'Cancelado',   cls: 'bg-slate-500/15 text-slate-400 border-slate-500/30' },
};

export default function PlatformSupportPage() {
  const [requests, setRequests] = useState<ResetReq[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadRequests = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await platformApi.get<{ requests: ResetReq[] }>('/platform/reset-requests');
      setRequests(data.requests || []);
    } catch {
      toast.error('Error al cargar tickets de soporte');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  const copyLink = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Enlace de recuperación copiado');
    } catch {
      toast.error('No se pudo copiar');
    }
  };

  const regenerateLink = async (r: ResetReq) => {
    setBusyId(r.id);
    try {
      const { data } = await platformApi.post(`/platform/reset-requests/${r.id}/regenerate`);
      toast.success('Nuevo enlace generado (válido 1h)');
      if (data.resetUrl) {
        await navigator.clipboard.writeText(data.resetUrl).catch(() => {});
      }
      loadRequests();
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'No se pudo regenerar el enlace');
    } finally {
      setBusyId(null);
    }
  };

  const markResolved = async (r: ResetReq) => {
    setBusyId(r.id);
    try {
      await platformApi.patch(`/platform/reset-requests/${r.id}`, { status: 'COMPLETED' });
      toast.success(`Ticket ${r.ticketCode} marcado como resuelto`);
      loadRequests();
    } catch {
      toast.error('Error al actualizar ticket');
    } finally {
      setBusyId(null);
    }
  };

  const buildWaClientLink = (r: ResetReq) => {
    if (!r.contactPhone) return null;
    const phone = r.contactPhone.replace(/\D/g, '');
    if (phone.length < 8) return null;
    const msg = r.resetUrl
      ? `Hola ${r.userName || ''}! 👋 Te escribimos desde Soporte Técnico por tu ticket ${r.ticketCode}. Acá tenés tu enlace seguro para restablecer la contraseña de "${r.tenantName || r.tenantSlug}":\n${r.resetUrl}`
      : `Hola! Te escribimos desde Soporte Técnico por tu solicitud ${r.ticketCode} para "${r.tenantSlug}". ¿En qué te podemos ayudar?`;
    return `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`;
  };

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-ivory flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-gold" /> Soporte y Recupero de Claves
          </h1>
          <p className="text-sm text-ivory/50 mt-0.5">
            Tickets de recuperación enviados desde el login (auto-gestionados y con asistencia manual en 1 clic)
          </p>
        </div>
        <button
          onClick={loadRequests}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-navy-light border border-gold/15 text-sm text-ivory/80 hover:text-gold self-start sm:self-auto"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Actualizar
        </button>
      </div>

      <div className="bg-navy-light border border-gold/10 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gold/10 text-xs text-ivory/45">
                <th className="text-left px-5 py-3 font-medium">Ticket / Fecha</th>
                <th className="text-left px-5 py-3 font-medium">Comercio</th>
                <th className="text-left px-5 py-3 font-medium">Usuario / WhatsApp</th>
                <th className="text-left px-5 py-3 font-medium">Estado</th>
                <th className="text-right px-5 py-3 font-medium">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-5 py-10 text-center">
                    <Loader2 className="w-6 h-6 text-gold animate-spin mx-auto" />
                  </td>
                </tr>
              ) : requests.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-10 text-center text-ivory/40 text-sm">
                    No hay solicitudes de recuperación registradas
                  </td>
                </tr>
              ) : (
                requests.map((r) => {
                  const st = STATUS_META[r.status] ?? STATUS_META.PENDING;
                  const waUrl = buildWaClientLink(r);
                  return (
                    <tr key={r.id} className="border-b border-gold/5 hover:bg-white/[2%]">
                      <td className="px-5 py-3.5">
                        <p className="font-mono text-xs font-bold text-gold">{r.ticketCode}</p>
                        <p className="text-[11px] text-ivory/40">{new Date(r.createdAt).toLocaleString('es-AR')}</p>
                      </td>
                      <td className="px-5 py-3.5">
                        <p className="text-ivory font-medium text-xs">{r.tenantName || r.tenantSlug}</p>
                        <p className="text-[11px] text-ivory/40 font-mono">{r.tenantSlug}</p>
                      </td>
                      <td className="px-5 py-3.5">
                        <p className="text-ivory/80 text-xs">{r.userEmail}</p>
                        <p className="text-[11px] text-ivory/40 font-mono">{r.contactPhone || 'Sin WhatsApp'}</p>
                      </td>
                      <td className="px-5 py-3.5">
                        <span className={`px-2 py-0.5 text-xs rounded-lg border font-medium ${st.cls}`}>
                          {st.label}
                        </span>
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center justify-end gap-1.5 flex-wrap">
                          {r.resetUrl && (
                            <button
                              onClick={() => copyLink(r.resetUrl!)}
                              title="Copiar enlace de recuperación"
                              className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-ivory/70 hover:text-gold"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            disabled={busyId === r.id}
                            onClick={() => regenerateLink(r)}
                            title="Regenerar nuevo enlace (1h)"
                            className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-ivory/70 hover:text-gold disabled:opacity-40"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                          {waUrl && (
                            <a
                              href={waUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Enviar enlace por WhatsApp al cliente"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-green-600/20 hover:bg-green-600/30 border border-green-500/30 text-green-300 text-xs font-semibold"
                            >
                              <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                            </a>
                          )}
                          {r.status !== 'COMPLETED' && (
                            <button
                              disabled={busyId === r.id}
                              onClick={() => markResolved(r)}
                              title="Marcar como resuelto"
                              className="p-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </motion.div>
  );
}
