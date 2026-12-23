'use client';

import { useState } from 'react';
import { QrCode, X, CheckCircle2, Copy, Check, CreditCard, Landmark } from 'lucide-react';
import { toast } from 'sonner';

export interface ActivePosWallet {
  id: string;
  provider: string;
  providerName: string;
  label: string;
  accountIdentifier?: string | null;
  config?: {
    posEnabled?: boolean;
    onlineEnabled?: boolean;
    alias?: string;
    cbu?: string;
    holderName?: string;
  } | null;
}

interface Props {
  amount: number;
  wallets: ActivePosWallet[];
  initialWallet?: ActivePosWallet | null;
  onSelectMercadoPago: () => void;
  onConfirmWalletPayment: (wallet: ActivePosWallet) => void;
  onCancel: () => void;
}

const fmt = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);

export default function WalletQrPickerModal({
  amount,
  wallets,
  initialWallet = null,
  onSelectMercadoPago,
  onConfirmWalletPayment,
  onCancel,
}: Props) {
  const [selected, setSelected] = useState<ActivePosWallet | null>(initialWallet);
  const [copied, setCopied] = useState(false);

  const handlePick = (w: ActivePosWallet) => {
    if (w.provider === 'MERCADO_PAGO') {
      onSelectMercadoPago();
      return;
    }
    setSelected(w);
  };

  const handleCopy = (txt: string) => {
    navigator.clipboard?.writeText(txt).catch(() => {});
    setCopied(true);
    toast.success('Copiado al portapapeles');
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <div className="bg-navy border border-ivory/15 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
        <div className="px-5 py-4 border-b border-ivory/10 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-ivory flex items-center gap-2">
              <QrCode className="w-4 h-4 text-gold" />
              {selected ? `Cobrar con ${selected.providerName}` : 'Elegí la billetera para cobrar'}
            </h3>
            <p className="text-xs text-gold font-bold tabular-nums mt-0.5">Total: {fmt(amount)}</p>
          </div>
          <button type="button" onClick={onCancel} className="p-1.5 text-ivory/40 hover:text-ivory rounded-lg">
            <X className="w-4 h-4" />
          </button>
        </div>

        {!selected ? (
          <div className="p-4 space-y-2">
            {wallets.map((w) => (
              <button
                key={w.id}
                type="button"
                onClick={() => handlePick(w)}
                className="w-full text-left px-4 py-3 rounded-xl bg-navy-light border border-ivory/15 hover:border-gold/50 transition-colors flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  {w.provider === 'BANK_TRANSFER' ? (
                    <Landmark className="w-4 h-4 text-gold shrink-0" />
                  ) : (
                    <CreditCard className="w-4 h-4 text-gold shrink-0" />
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-ivory truncate">{w.providerName}</p>
                    <p className="text-[11px] text-ivory/45 truncate">
                      {w.label}{w.accountIdentifier ? ` · ${w.accountIdentifier}` : ''}
                    </p>
                  </div>
                </div>
                <span className="text-[11px] font-semibold text-gold shrink-0">Elegir →</span>
              </button>
            ))}
          </div>
        ) : (
          <div className="p-5 space-y-4">
            <div className="rounded-xl bg-white/[0.03] border border-ivory/10 p-4 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-ivory/50">Cuenta activa</span>
                <span className="font-semibold text-ivory">{selected.label}</span>
              </div>
              {selected.provider === 'BANK_TRANSFER' ? (
                <>
                  {selected.config?.alias && (
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="text-ivory/50">Alias</span>
                      <button
                        type="button"
                        onClick={() => handleCopy(selected.config!.alias!)}
                        className="inline-flex items-center gap-1.5 font-mono font-bold text-gold hover:underline"
                      >
                        {selected.config.alias}
                        {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  )}
                  {selected.config?.cbu && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-ivory/50">CBU / CVU</span>
                      <button
                        type="button"
                        onClick={() => handleCopy(selected.config!.cbu!)}
                        className="inline-flex items-center gap-1 font-mono text-ivory/80 hover:text-gold"
                      >
                        {selected.config.cbu} <Copy className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                  {selected.config?.holderName && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-ivory/50">Titular</span>
                      <span className="text-ivory/80">{selected.config.holderName}</span>
                    </div>
                  )}
                </>
              ) : (
                <p className="text-[11px] text-ivory/55 pt-1 leading-relaxed">
                  Cobrá <strong>{fmt(amount)}</strong> desde tu terminal o QR de <strong>{selected.providerName}</strong> y confirmá abajo para registrar la venta.
                </p>
              )}
            </div>

            <div className="flex items-center justify-between gap-2">
              {wallets.length > 1 ? (
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className="px-3.5 py-2 text-xs text-ivory/60 hover:text-ivory"
                >
                  ← Cambiar billetera
                </button>
              ) : <span />}
              <button
                type="button"
                onClick={() => onConfirmWalletPayment(selected)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-colors"
              >
                <CheckCircle2 className="w-4 h-4" /> Confirmar cobro
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
