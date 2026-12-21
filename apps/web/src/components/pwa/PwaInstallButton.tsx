'use client';

import { Download, Share, PlusSquare, X, Smartphone, RefreshCw } from 'lucide-react';
import { clsx } from 'clsx';
import { usePwa } from '@/context/PwaContext';

interface PwaInstallButtonProps {
  variant?: 'sidebar' | 'login';
  collapsed?: boolean;
}

export function PwaInstallButton({ variant = 'sidebar', collapsed = false }: PwaInstallButtonProps) {
  const { canInstall, isInstalled, hasUpdate, promptInstall, applyUpdate } = usePwa();

  if (hasUpdate && variant === 'sidebar') {
    return (
      <button
        type="button"
        onClick={applyUpdate}
        title="Hay una nueva versión de Prisma POS disponible"
        className={clsx(
          'w-full flex items-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20 transition-colors text-xs font-semibold',
          collapsed ? 'justify-center p-2' : 'gap-2.5 px-3 py-2',
        )}
      >
        <RefreshCw className="w-4 h-4 flex-shrink-0" />
        <span className={clsx('truncate', collapsed && 'md:hidden')}>Actualizar Prisma POS</span>
      </button>
    );
  }

  if (isInstalled || !canInstall) return null;

  if (variant === 'login') {
    return (
      <button
        type="button"
        onClick={() => void promptInstall()}
        className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg border border-white/10 bg-white/[0.02] hover:bg-white/[0.06] text-ivory/65 hover:text-ivory text-xs font-medium transition-colors"
      >
        <Download className="w-3.5 h-3.5 flex-shrink-0 text-ivory/50" />
        Instalar Prisma POS en este equipo
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => void promptInstall()}
      title="Instalar Prisma POS como aplicación en este equipo"
      className={clsx(
        'w-full flex items-center rounded-xl border border-gold/25 bg-gold/10 hover:bg-gold/20 text-gold transition-colors text-xs font-semibold',
        collapsed ? 'justify-center p-2' : 'gap-2.5 px-3 py-2',
      )}
    >
      <Download className="w-4 h-4 flex-shrink-0" />
      <span className={clsx('truncate', collapsed && 'md:hidden')}>Instalar Prisma POS</span>
    </button>
  );
}

export function IosInstallGuideModal() {
  const { showIosGuide, setShowIosGuide } = usePwa();

  if (!showIosGuide) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onClick={() => setShowIosGuide(false)}
      role="dialog"
      aria-modal="true"
      aria-labelledby="ios-install-title"
    >
      <div
        className="w-full max-w-sm rounded-2xl border border-ivory/15 bg-navy-light p-5 shadow-2xl space-y-4 text-ivory"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="/icons/icon-192.png"
              alt="Prisma POS"
              className="w-11 h-11 rounded-xl border border-ivory/15 flex-shrink-0"
            />
            <div>
              <h2 id="ios-install-title" className="text-sm font-bold text-ivory">
                Instalá Prisma POS en tu iPhone o iPad
              </h2>
              <p className="text-xs text-ivory/55">
                Abrilo a pantalla completa como una app nativa
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowIosGuide(false)}
            aria-label="Cerrar guía"
            className="p-1.5 rounded-lg text-ivory/50 hover:text-ivory hover:bg-white/10 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <ol className="space-y-3 text-xs text-ivory/80">
          <li className="flex items-start gap-2.5">
            <span className="w-5 h-5 rounded-full bg-gold/20 text-gold font-bold flex items-center justify-center flex-shrink-0 mt-0.5">
              1
            </span>
            <span>
              Tocá el botón{' '}
              <strong className="inline-flex items-center gap-1 text-ivory">
                Compartir <Share className="w-3.5 h-3.5 text-gold inline" />
              </strong>{' '}
              en la barra inferior de Safari.
            </span>
          </li>
          <li className="flex items-start gap-2.5">
            <span className="w-5 h-5 rounded-full bg-gold/20 text-gold font-bold flex items-center justify-center flex-shrink-0 mt-0.5">
              2
            </span>
            <span>
              Deslizá y elegí{' '}
              <strong className="inline-flex items-center gap-1 text-ivory">
                <PlusSquare className="w-3.5 h-3.5 text-gold inline" /> Agregar a inicio
              </strong>
              .
            </span>
          </li>
          <li className="flex items-start gap-2.5">
            <span className="w-5 h-5 rounded-full bg-gold/20 text-gold font-bold flex items-center justify-center flex-shrink-0 mt-0.5">
              3
            </span>
            <span>
              Confirmá tocando <strong className="text-ivory">Agregar</strong> arriba a la derecha.
              El ícono de <strong className="text-ivory">Prisma POS</strong> va a quedar en tu
              pantalla de inicio.
            </span>
          </li>
        </ol>

        <div className="pt-1 flex items-center justify-between gap-2 text-[11px] text-ivory/50">
          <span className="inline-flex items-center gap-1.5">
            <Smartphone className="w-3.5 h-3.5" />
            Requiere abrir desde Safari
          </span>
          <button
            type="button"
            onClick={() => setShowIosGuide(false)}
            className="px-3.5 py-1.5 rounded-lg bg-gold text-navy font-semibold text-xs hover:bg-gold-light transition-colors"
          >
            Entendido
          </button>
        </div>
      </div>
    </div>
  );
}
