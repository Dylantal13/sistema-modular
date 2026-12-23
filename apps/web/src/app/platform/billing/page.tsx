'use client';

import { confirmDialog } from '@/components/ui/ConfirmDialog';

import { useState, useEffect, useCallback } from 'react';
import {
  Landmark, Save, Loader2, CheckCircle2, XCircle, Eye,
  RefreshCw, FileText, X, Clock, ShieldCheck, Send,
} from 'lucide-react';
import { toast } from 'sonner';
import { clsx } from 'clsx';
import platformApi from '@/lib/platformApi';

interface BillingConfigDTO {
  alias: string;
  holder: string;
  bank: string;
  cbu: string;
  instructions: string;
}

interface TransferProofDTO {
  id: string;
  tenantId: string;
  targetPlan: string;
  billingCycle: string;
  amount: number;
  receiptDataUrl: string;
  receiptFileName: string | null;
  type: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  notes: string | null;
  createdAt: string;
  reviewedAt: string | null;
  tenant: {
    id: string;
    name: string;
    slug: string;
    email: string;
    phone: string | null;
    isActive: boolean;
    subscription: { plan: string; paymentStatus: string; isActive: boolean } | null;
  };
}

const fmtARS = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);

export default function PlatformBillingPage() {
  const [config, setConfig] = useState<BillingConfigDTO>({
    alias: 'helmdevs',
    holder: 'Thiago Manuel Molina',
    bank: 'Brubank',
    cbu: '1430001713051574620015',
    instructions: 'Realizá la transferencia al alias indicado y subí el comprobante (imagen o PDF) para obtener acceso inmediato.',
  });
  const [savingConfig, setSavingConfig] = useState(false);

  const [proofs, setProofs] = useState<TransferProofDTO[]>([]);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED'>('PENDING');
  const [loadingProofs, setLoadingProofs] = useState(true);
  const [previewProof, setPreviewProof] = useState<TransferProofDTO | null>(null);
  const [reviewingId, setReviewingId] = useState<string | null>(null);

  // Telegram status & test
  const [tgStatus, setTgStatus] = useState<{ configured: boolean; chatsCount: number } | null>(null);
  const [testingTg, setTestingTg] = useState(false);
  const [tgTestResult, setTgTestResult] = useState<{ ok: boolean; sent: number; total: number; errors: string[] } | null>(null);

  const loadTgStatus = useCallback(async () => {
    try {
      const { data } = await platformApi.get<{ configured: boolean; chatsCount: number }>('/platform/telegram/status');
      setTgStatus(data);
    } catch {}
  }, []);

  const handleTestTelegram = async () => {
    setTestingTg(true);
    setTgTestResult(null);
    try {
      const { data } = await platformApi.post<{ ok: boolean; sent: number; total: number; errors: string[] }>('/platform/telegram/test');
      setTgTestResult(data);
      if (data.ok) {
        toast.success(`Telegram OK: mensaje enviado a ${data.sent}/${data.total} chat(s)`);
      } else {
        toast.error(data.errors?.[0] ?? 'Telegram rechazó el envío');
      }
    } catch (err: any) {
      const msg = err?.response?.data?.error ?? 'Error al probar Telegram';
      setTgTestResult({ ok: false, sent: 0, total: 0, errors: [msg] });
      toast.error(msg);
    } finally {
      setTestingTg(false);
    }
  };

  const loadConfig = useCallback(async () => {
    try {
      const { data } = await platformApi.get('/platform/billing-config');
      if (data) {
        setConfig({
          alias: data.alias ?? 'helmdevs',
          holder: data.holder ?? 'Thiago Manuel Molina',
          bank: data.bank ?? 'Brubank',
          cbu: data.cbu ?? '',
          instructions: data.instructions ?? '',
        });
      }
    } catch {}
  }, []);

  const loadProofs = useCallback(async () => {
    setLoadingProofs(true);
    try {
      const { data } = await platformApi.get<TransferProofDTO[]>('/platform/transfer-proofs', {
        params: { status: statusFilter },
      });
      setProofs(data ?? []);
    } catch {
      toast.error('Error al cargar comprobantes');
    } finally {
      setLoadingProofs(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    loadConfig();
    loadTgStatus();
  }, [loadConfig, loadTgStatus]);

  useEffect(() => {
    loadProofs();
  }, [loadProofs]);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      await platformApi.put('/platform/billing-config', {
        alias: config.alias.trim(),
        holder: config.holder.trim(),
        bank: config.bank.trim(),
        cbu: config.cbu.trim() || null,
        instructions: config.instructions.trim() || null,
      });
      toast.success('Alias y datos de cobro actualizados en vivo');
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al guardar alias');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleReview = async (proof: TransferProofDTO, action: 'APPROVE' | 'REJECT') => {
    let notes: string | undefined;
    let suspendTenant = false;
    if (action === 'REJECT') {
      const reason = prompt('Motivo del rechazo (opcional):', 'Comprobante inválido o monto incorrecto');
      if (reason === null) return;
      notes = reason || undefined;
      suspendTenant = await confirmDialog({
        title: 'Suspender acceso del comercio',
        message: '¿También querés suspender el acceso de este comercio hasta que regularice el pago?',
        confirmLabel: 'Sí, suspender',
        cancelLabel: 'No, mantener activo',
      });
    }
    setReviewingId(proof.id);
    try {
      await platformApi.patch(`/platform/transfer-proofs/${proof.id}/review`, {
        action,
        notes,
        suspendTenant,
      });
      toast.success(
        action === 'APPROVE'
          ? `Pago confirmado · Plan ${proof.targetPlan} activado para ${proof.tenant.name}`
          : `Comprobante rechazado para ${proof.tenant.name}`,
      );
      setPreviewProof(null);
      loadProofs();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al procesar comprobante');
    } finally {
      setReviewingId(null);
    }
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-xl font-extrabold text-ivory flex items-center gap-2">
            <Landmark className="w-5 h-5 text-gold" /> Cobros y Comprobantes
          </h1>
          <p className="text-xs text-ivory/50 mt-0.5">
            Configurá los datos de transferencia visibles en el checkout y confirmá o rechazá pagos subidos por los comercios.
          </p>
        </div>
        <button
          onClick={() => { loadConfig(); loadProofs(); }}
          className="p-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-gold/15 text-ivory/70 hover:text-gold transition-colors"
          title="Actualizar"
        >
          <RefreshCw className="w-4 h-4" />
        </button>
      </div>

      {/* ═══ CARD: CONFIGURACIÓN DE ALIAS DE COBRO (estética POS oscuro + dorado) ═══ */}
      <form
        onSubmit={handleSaveConfig}
        className="rounded-3xl bg-navy-light border border-gold/20 p-6 sm:p-7 space-y-5 shadow-xl shadow-black/25"
      >
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-gold/70">
            Datos de transferencia visibles en /checkout
          </p>
          <h2 className="text-xl font-extrabold text-ivory mt-1">
            Configuración de Alias de cobro
          </h2>
        </div>

        {/* Fila 1: 4 columnas */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-ivory/65">Alias *</label>
            <input
              required
              value={config.alias}
              onChange={(e) => setConfig({ ...config, alias: e.target.value })}
              placeholder="helmdevs"
              className="w-full bg-navy border border-gold/20 focus:border-gold rounded-2xl px-4 py-3 text-sm font-mono font-bold text-ivory placeholder-ivory/25 outline-none transition-colors"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-ivory/65">Titular *</label>
            <input
              required
              value={config.holder}
              onChange={(e) => setConfig({ ...config, holder: e.target.value })}
              placeholder="Thiago Manuel Molina"
              className="w-full bg-navy border border-gold/20 focus:border-gold rounded-2xl px-4 py-3 text-sm text-ivory placeholder-ivory/25 outline-none transition-colors"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-ivory/65">Banco / Billetera *</label>
            <input
              required
              value={config.bank}
              onChange={(e) => setConfig({ ...config, bank: e.target.value })}
              placeholder="Brubank"
              className="w-full bg-navy border border-gold/20 focus:border-gold rounded-2xl px-4 py-3 text-sm text-ivory placeholder-ivory/25 outline-none transition-colors"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-ivory/65">CBU / CVU (opcional)</label>
            <input
              value={config.cbu}
              onChange={(e) => setConfig({ ...config, cbu: e.target.value })}
              placeholder="1430001713051574620015"
              className="w-full bg-navy border border-gold/20 focus:border-gold rounded-2xl px-4 py-3 text-sm font-mono text-ivory placeholder-ivory/25 outline-none transition-colors"
            />
          </div>
        </div>

        {/* Fila 2: Instrucciones + Botón Guardar */}
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-4 items-end">
          <div className="lg:col-span-3 space-y-1.5">
            <label className="block text-xs font-medium text-ivory/65">Instrucciones (opcional)</label>
            <input
              value={config.instructions}
              onChange={(e) => setConfig({ ...config, instructions: e.target.value })}
              placeholder="Realizá la transferencia al alias indicado y subí el comprobante..."
              className="w-full bg-navy border border-gold/20 focus:border-gold rounded-2xl px-4 py-3 text-sm text-ivory placeholder-ivory/25 outline-none transition-colors"
            />
          </div>
          <button
            type="submit"
            disabled={savingConfig}
            className="w-full py-3 px-6 rounded-2xl bg-gold hover:bg-gold-light text-navy font-extrabold text-sm inline-flex items-center justify-center gap-2 shadow-lg shadow-gold/20 disabled:opacity-50 transition-all"
          >
            {savingConfig ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            Guardar alias
          </button>
        </div>
      </form>

      {/* ═══ CARD: NOTIFICACIONES POR TELEGRAM ═══ */}
      <div className="rounded-3xl bg-navy-light border border-gold/15 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="text-base font-bold text-ivory flex items-center gap-2">
              <Send className="w-4 h-4 text-gold" /> Notificaciones en tiempo real por Telegram
            </h2>
            <span
              className={clsx(
                'px-2.5 py-0.5 rounded-full text-[11px] font-bold border',
                tgStatus?.configured
                  ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                  : 'bg-amber-500/15 border-amber-500/35 text-amber-300',
              )}
            >
              {tgStatus?.configured ? `Activo · ${tgStatus.chatsCount} chat(s)` : 'Sin configurar'}
            </span>
          </div>
          <p className="text-xs text-ivory/50">
            Envía aviso automático con el comprobante adjunto apenas un comercio sube un pago. Configurá{' '}
            <code className="text-gold/80">TELEGRAM_BOT_TOKEN</code> y <code className="text-gold/80">TELEGRAM_CHAT_IDS</code> en el servidor.
          </p>
          {tgTestResult && (
            <div
              className={clsx(
                'mt-2 rounded-xl px-3 py-2 text-xs border',
                tgTestResult.ok
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  : 'bg-red-500/10 border-red-500/30 text-red-300',
              )}
            >
              {tgTestResult.ok
                ? `Prueba exitosa: enviado a ${tgTestResult.sent}/${tgTestResult.total} chat(s).`
                : `Error (${tgTestResult.sent}/${tgTestResult.total}): ${tgTestResult.errors.join(' · ')}`}
            </div>
          )}
        </div>

        <button
          type="button"
          disabled={testingTg}
          onClick={handleTestTelegram}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-gold/15 hover:bg-gold/25 border border-gold/35 text-gold text-xs font-extrabold transition-colors disabled:opacity-50 flex-shrink-0"
        >
          {testingTg ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          Probar Telegram
        </button>
      </div>

      {/* ═══ SECCIÓN: COMPROBANTES SUBIDOS POR COMERCIOS ═══ */}
      <div className="rounded-3xl bg-navy-light border border-gold/15 overflow-hidden">
        <div className="px-6 py-4 border-b border-ivory/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-ivory flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-gold" /> Comprobantes de pago
            </h2>
            <p className="text-xs text-ivory/45">
              Revisá los comprobantes enviados en altas y upgrades de plan para confirmar o rechazar el pago.
            </p>
          </div>
          <div className="flex gap-1.5 bg-navy border border-ivory/10 rounded-xl p-1">
            {([
              { id: 'PENDING',  label: 'Pendientes' },
              { id: 'APPROVED', label: 'Confirmados' },
              { id: 'REJECTED', label: 'Rechazados' },
              { id: 'ALL',      label: 'Todos' },
            ] as const).map((t) => (
              <button
                key={t.id}
                onClick={() => setStatusFilter(t.id)}
                className={clsx(
                  'px-3 py-1.5 rounded-lg text-xs font-bold transition-all',
                  statusFilter === t.id ? 'bg-gold text-navy' : 'text-ivory/60 hover:text-ivory',
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="p-5">
          {loadingProofs ? (
            <div className="flex justify-center py-12"><Loader2 className="w-6 h-6 animate-spin text-gold" /></div>
          ) : proofs.length === 0 ? (
            <p className="text-sm text-ivory/40 text-center py-10">
              No hay comprobantes en esta categoría.
            </p>
          ) : (
            <div className="space-y-3">
              {proofs.map((p) => (
                <div
                  key={p.id}
                  className="rounded-2xl bg-navy border border-ivory/10 p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-ivory">{p.tenant.name}</span>
                      <span className="text-[11px] font-mono text-ivory/45">/{p.tenant.slug}</span>
                      <span className="px-2 py-0.5 rounded-md bg-gold/15 text-gold text-[10px] font-extrabold uppercase">
                        Plan {p.targetPlan} · {p.billingCycle === 'ANNUAL' ? 'Anual' : 'Mensual'}
                      </span>
                      <span
                        className={clsx(
                          'px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase',
                          p.status === 'APPROVED' && 'bg-emerald-500/20 text-emerald-300',
                          p.status === 'REJECTED' && 'bg-red-500/20 text-red-300',
                          p.status === 'PENDING' && 'bg-amber-500/20 text-amber-300',
                        )}
                      >
                        {p.status === 'APPROVED' ? 'Confirmado' : p.status === 'REJECTED' ? 'Rechazado' : 'Pendiente'}
                      </span>
                    </div>
                    <p className="text-xs text-ivory/55 flex items-center gap-3 flex-wrap">
                      <span className="font-extrabold text-gold text-sm tabular-nums">{fmtARS(p.amount)}</span>
                      <span>· {p.type === 'SIGNUP' ? 'Alta nueva' : 'Upgrade de plan'}</span>
                      <span>· {p.tenant.email}</span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" /> {new Date(p.createdAt).toLocaleString('es-AR')}
                      </span>
                    </p>
                    {p.notes && <p className="text-xs text-amber-300/80">Nota: {p.notes}</p>}
                  </div>

                  <div className="flex items-center gap-2 flex-wrap flex-shrink-0">
                    <button
                      type="button"
                      onClick={() => setPreviewProof(p)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory"
                    >
                      <Eye className="w-3.5 h-3.5 text-gold" /> Ver comprobante
                    </button>
                    {p.status !== 'APPROVED' && (
                      <button
                        type="button"
                        disabled={reviewingId === p.id}
                        onClick={() => handleReview(p, 'APPROVE')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Confirmar pago
                      </button>
                    )}
                    {p.status === 'PENDING' && (
                      <button
                        type="button"
                        disabled={reviewingId === p.id}
                        onClick={() => handleReview(p, 'REJECT')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-300 text-xs font-bold disabled:opacity-50"
                      >
                        <XCircle className="w-3.5 h-3.5" /> Rechazar
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Modal vista previa de comprobante */}
      {previewProof && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="w-full max-w-2xl max-h-[90vh] rounded-3xl bg-navy-light border border-gold/25 flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-4 border-b border-ivory/10 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-ivory">
                  Comprobante · {previewProof.tenant.name} ({fmtARS(previewProof.amount)})
                </h3>
                <p className="text-xs text-ivory/50">{previewProof.receiptFileName || 'Archivo adjunto'}</p>
              </div>
              <button onClick={() => setPreviewProof(null)} className="p-2 text-ivory/60 hover:text-ivory">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-auto p-4 bg-navy flex items-center justify-center">
              {previewProof.receiptDataUrl.startsWith('data:image/') ? (
                <img
                  src={previewProof.receiptDataUrl}
                  alt="Comprobante de transferencia"
                  className="max-h-[65vh] w-auto rounded-xl border border-ivory/10 object-contain"
                />
              ) : (
                <div className="text-center space-y-3 py-8">
                  <FileText className="w-12 h-12 text-gold mx-auto" />
                  <p className="text-sm text-ivory">Comprobante PDF adjunto</p>
                  <a
                    href={previewProof.receiptDataUrl}
                    download={previewProof.receiptFileName || 'comprobante.pdf'}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gold text-navy font-bold text-xs"
                  >
                    Descargar / Abrir PDF
                  </a>
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-ivory/10 flex justify-end gap-2">
              {previewProof.status === 'PENDING' && (
                <button
                  type="button"
                  disabled={reviewingId === previewProof.id}
                  onClick={() => handleReview(previewProof, 'REJECT')}
                  className="px-4 py-2 rounded-xl bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-300 text-xs font-bold"
                >
                  Rechazar
                </button>
              )}
              {previewProof.status !== 'APPROVED' && (
                <button
                  type="button"
                  disabled={reviewingId === previewProof.id}
                  onClick={() => handleReview(previewProof, 'APPROVE')}
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
                >
                  Confirmar pago y activar plan
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
