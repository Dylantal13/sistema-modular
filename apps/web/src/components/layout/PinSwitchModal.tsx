'use client';

import { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { X, Delete, Hash, Loader2, UserCheck, AlertCircle } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { toast } from 'sonner';

interface PinSwitchModalProps {
  onClose: () => void;
}

export default function PinSwitchModal({ onClose }: PinSwitchModalProps) {
  const { tenant, user, pinLogin } = useAuth();
  const [pin, setPin] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const submitPin = useCallback(async (code: string) => {
    if (!tenant?.slug || code.length !== 4) return;
    setLoading(true);
    setError('');
    try {
      await pinLogin(code, tenant.slug);
      toast.success('Cambio de usuario realizado correctamente');
      onClose();
    } catch (err: any) {
      setError(err?.response?.data?.error ?? 'PIN incorrecto');
      setPin('');
    } finally {
      setLoading(false);
    }
  }, [tenant?.slug, pinLogin, onClose]);

  const handleDigit = useCallback((d: string) => {
    if (loading) return;
    setError('');
    setPin((prev) => {
      if (prev.length >= 4) return prev;
      const next = prev + d;
      if (next.length === 4) {
        setTimeout(() => submitPin(next), 80);
      }
      return next;
    });
  }, [loading, submitPin]);

  const handleBackspace = useCallback(() => {
    if (loading) return;
    setError('');
    setPin((prev) => prev.slice(0, -1));
  }, [loading]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { onClose(); return; }
      if (/^\d$/.test(e.key)) handleDigit(e.key);
      else if (e.key === 'Backspace') handleBackspace();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, handleDigit, handleBackspace]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 overflow-y-auto"
      onClick={(e) => { if (e.target === e.currentTarget && !loading) onClose(); }}
    >
      <div className="w-full max-w-xs max-h-[92vh] overflow-y-auto bg-navy-light border border-gold/20 rounded-2xl shadow-2xl animate-scale-in my-auto">
        <div className="px-5 py-4 border-b border-gold/10 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-gold/15 border border-gold/30 flex items-center justify-center">
              <Hash className="w-4 h-4 text-gold" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-ivory">Cambiar cajero (PIN)</h3>
              <p className="text-[11px] text-ivory/45">Actual: {user?.name}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="p-1.5 rounded-lg text-ivory/45 hover:text-ivory hover:bg-white/5 transition-colors"
            aria-label="Cerrar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-xs text-ivory/55 text-center">
            Ingresá el PIN de 4 dígitos del vendedor o administrador para cambiar de turno al instante.
          </p>

          {/* Indicador de 4 dígitos */}
          <div className="flex items-center justify-center gap-3 py-2">
            {[0, 1, 2, 3].map((idx) => {
              const filled = idx < pin.length;
              return (
                <div
                  key={idx}
                  className={`w-11 h-12 rounded-xl border flex items-center justify-center text-xl font-bold transition-all ${
                    filled
                      ? 'bg-gold/15 border-gold text-gold scale-105'
                      : 'bg-white/5 border-ivory/15 text-ivory/25'
                  }`}
                >
                  {filled ? '•' : ''}
                </div>
              );
            })}
          </div>

          {error && (
            <div className="flex items-center justify-center gap-1.5 text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl px-3 py-2">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {loading ? (
            <div className="flex items-center justify-center gap-2 py-8 text-xs text-gold font-semibold">
              <Loader2 className="w-4 h-4 animate-spin" />
              Verificando PIN…
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => handleDigit(d)}
                  className="h-12 rounded-xl bg-white/5 hover:bg-gold/15 border border-ivory/10 hover:border-gold/35 text-ivory text-lg font-bold transition-all active:scale-95"
                >
                  {d}
                </button>
              ))}
              <button
                type="button"
                onClick={() => { setPin(''); setError(''); }}
                className="h-12 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/10 text-ivory/55 text-xs font-semibold transition-all active:scale-95"
              >
                Limpiar
              </button>
              <button
                type="button"
                onClick={() => handleDigit('0')}
                className="h-12 rounded-xl bg-white/5 hover:bg-gold/15 border border-ivory/10 hover:border-gold/35 text-ivory text-lg font-bold transition-all active:scale-95"
              >
                0
              </button>
              <button
                type="button"
                onClick={handleBackspace}
                aria-label="Borrar dígito"
                className="h-12 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/10 text-ivory/65 flex items-center justify-center transition-all active:scale-95"
              >
                <Delete className="w-4 h-4" />
              </button>
            </div>
          )}

          <div className="flex items-center justify-center gap-1.5 text-[11px] text-ivory/40 pt-1">
            <UserCheck className="w-3.5 h-3.5 text-gold/70 shrink-0" />
            <span>Comercio: <strong className="text-ivory/65">{tenant?.slug}</strong></span>
          </div>
        </div>
      </div>
    </div>,
    document.getElementById('tenant-dashboard-root') ?? document.body,
  );
}
