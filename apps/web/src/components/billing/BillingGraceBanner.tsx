'use client';

import { useState, useEffect } from 'react';
import { AlertTriangle, X, CreditCard, Clock } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { getPlanTierMeta } from '@/lib/plan-catalog';
import BankTransferModal from './BankTransferModal';

const DISMISS_KEY = 'billing_grace_warning_dismissed_v1';

function formatRemaining(ms: number | null): string {
  if (!ms || ms <= 0) return 'menos de 1 hora';
  const totalMinutes = Math.floor(ms / 60_000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const mins = totalMinutes % 60;
  if (days > 0) return `${days} día${days > 1 ? 's' : ''} y ${hours} h`;
  if (hours > 0) return `${hours} h y ${mins} min`;
  return `${Math.max(1, mins)} min`;
}

export default function BillingGraceBanner() {
  const { subscription, refreshSession } = useAuth();
  const billingStatus = subscription?.billingStatus;

  const [dismissed, setDismissed] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [remainingMs, setRemainingMs] = useState<number | null>(billingStatus?.graceRemainingMs ?? null);

  useEffect(() => {
    try {
      if (sessionStorage.getItem(DISMISS_KEY) === '1') {
        setDismissed(true);
      }
    } catch {}
  }, []);

  useEffect(() => {
    if (!billingStatus?.graceEndsAt) return;
    const update = () => {
      const diff = new Date(billingStatus.graceEndsAt!).getTime() - Date.now();
      setRemainingMs(Math.max(0, diff));
    };
    update();
    const id = setInterval(update, 60_000);
    return () => clearInterval(id);
  }, [billingStatus?.graceEndsAt]);

  if (!billingStatus || billingStatus.accountStatus !== 'GRACE' || dismissed) {
    return null;
  }

  const planMeta = getPlanTierMeta(subscription?.plan ?? subscription?.planName);
  const dueDateLabel = billingStatus.paymentDueDate
    ? new Date(billingStatus.paymentDueDate).toLocaleDateString('es-AR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      })
    : null;

  const handleDismiss = () => {
    setDismissed(true);
    try {
      sessionStorage.setItem(DISMISS_KEY, '1');
    } catch {}
  };

  return (
    <>
      <div className="bg-amber-500/15 border-b border-amber-500/35 px-4 py-3 text-amber-100">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-300 flex-shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="min-w-0 text-xs sm:text-sm">
              <p className="font-bold text-amber-200">
                Tu suscripción venció{dueDateLabel ? ` el ${dueDateLabel}` : ''} · Período de gracia activo
              </p>
              <p className="text-amber-100/80 text-xs mt-0.5 flex flex-wrap items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-amber-300 inline" />
                <span>
                  Te quedan <strong className="text-amber-200">{formatRemaining(remainingMs)}</strong> antes del bloqueo automático. Subí tu comprobante para regularizar (si el comprobante es rechazado, la cuenta se bloqueará de inmediato).
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-shrink-0 self-end sm:self-center">
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy font-bold text-xs transition-colors shadow-sm"
            >
              <CreditCard className="w-3.5 h-3.5" />
              Cargar comprobante
            </button>
            <button
              type="button"
              onClick={handleDismiss}
              className="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-amber-400/25 text-amber-100/80 hover:text-white text-xs font-medium transition-colors"
            >
              Pagar más tarde
            </button>
            <button
              type="button"
              onClick={handleDismiss}
              aria-label="Cerrar aviso"
              className="p-1.5 rounded-lg text-amber-200/70 hover:text-white hover:bg-white/10 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {modalOpen && (
        <BankTransferModal
          mode="renewal"
          plan={planMeta}
          billingCycle="MONTHLY"
          onClose={() => setModalOpen(false)}
          onSuccess={() => {
            refreshSession();
          }}
        />
      )}
    </>
  );
}
