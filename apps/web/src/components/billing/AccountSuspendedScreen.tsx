'use client';

import { useState } from 'react';
import { ShieldAlert, CreditCard, MessageCircle, LogOut, Database } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { getPlanTierMeta } from '@/lib/plan-catalog';
import BankTransferModal from './BankTransferModal';

const WHATSAPP_SUPPORT_URL =
  'https://wa.me/5491178149813?text=Hola%20Helm%20Devs!%20Mi%20cuenta%20figura%20suspendida%20por%20falta%20de%20pago%20y%20necesito%20regularizarla.';

export default function AccountSuspendedScreen() {
  const { tenant, subscription, logout, refreshSession } = useAuth();
  const [modalOpen, setModalOpen] = useState(false);

  const planMeta = getPlanTierMeta(subscription?.plan ?? subscription?.planName);
  const dueDate = subscription?.billingStatus?.paymentDueDate
    ? new Date(subscription.billingStatus.paymentDueDate).toLocaleDateString('es-AR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      })
    : null;

  return (
    <div className="min-h-screen bg-navy flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-lg bg-navy-light border border-red-500/30 rounded-3xl p-6 sm:p-8 shadow-2xl space-y-6 text-center">
        <div className="w-16 h-16 rounded-2xl bg-red-500/15 border border-red-500/35 flex items-center justify-center mx-auto text-red-400">
          <ShieldAlert className="w-8 h-8" />
        </div>

        <div className="space-y-2">
          <span className="inline-block px-3 py-1 rounded-full bg-red-500/15 border border-red-500/30 text-red-300 text-xs font-bold uppercase tracking-wider">
            Acceso Restringido
          </span>
          <h1 className="text-2xl font-extrabold text-ivory">
            Cuenta Suspendida por Falta de Pago
          </h1>
          <p className="text-sm text-ivory/65 leading-relaxed">
            La cuenta de <strong className="text-ivory">{tenant?.name ?? 'tu comercio'}</strong> fue bloqueada automáticamente tras vencerse el período de gracia de 3 días{dueDate ? ` (vencimiento: ${dueDate})` : ''} o al rechazarse un comprobante.
          </p>
        </div>

        <div className="rounded-2xl bg-navy border border-gold/15 p-4 text-left flex items-start gap-3">
          <Database className="w-5 h-5 text-gold flex-shrink-0 mt-0.5" />
          <div className="text-xs text-ivory/70 leading-relaxed">
            <p className="font-semibold text-ivory mb-0.5">Tus datos están 100% seguros</p>
            <p>
              Tu catálogo, ventas, clientes e historial se conservan intactos. Apenas regularices el pago y un administrador verifique tu comprobante, recuperarás el acceso completo.
            </p>
          </div>
        </div>

        <div className="space-y-2.5 pt-1">
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="w-full py-3.5 px-4 rounded-xl bg-gold hover:bg-gold-light text-navy font-extrabold text-sm inline-flex items-center justify-center gap-2 transition-colors shadow-lg shadow-gold/15"
          >
            <CreditCard className="w-4 h-4" />
            Realizar pago y subir comprobante
          </button>

          <a
            href={WHATSAPP_SUPPORT_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full py-3 px-4 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors"
          >
            <MessageCircle className="w-4 h-4" />
            Contactar soporte por WhatsApp
          </a>

          <button
            type="button"
            onClick={logout}
            className="w-full py-2.5 px-4 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/10 text-ivory/65 hover:text-ivory text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Cerrar sesión
          </button>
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
    </div>
  );
}
