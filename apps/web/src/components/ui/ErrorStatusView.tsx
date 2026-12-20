'use client';

import Link from 'next/link';
import {
  FileQuestion,
  ShieldAlert,
  Lock,
  AlertTriangle,
  ArrowLeft,
  Home,
  RefreshCw,
  LogIn,
} from 'lucide-react';

export type ErrorStatusCode = 404 | 403 | 401 | 500;

interface ErrorStatusViewProps {
  code: ErrorStatusCode;
  title: string;
  description: string;
  hint?: string;
  referenceId?: string;
  primaryAction?: {
    label: string;
    href?: string;
    onClick?: () => void;
    icon?: 'home' | 'retry' | 'login';
  };
  showBackButton?: boolean;
}

const CODE_STYLES: Record<
  ErrorStatusCode,
  {
    badge: string;
    iconWrap: string;
    Icon: typeof FileQuestion;
  }
> = {
  404: {
    badge: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    iconWrap: 'bg-amber-500/10 border-amber-500/25 text-amber-400',
    Icon: FileQuestion,
  },
  403: {
    badge: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    iconWrap: 'bg-rose-500/10 border-rose-500/25 text-rose-400',
    Icon: ShieldAlert,
  },
  401: {
    badge: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
    iconWrap: 'bg-sky-500/10 border-sky-500/25 text-sky-400',
    Icon: Lock,
  },
  500: {
    badge: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    iconWrap: 'bg-rose-500/10 border-rose-500/25 text-rose-400',
    Icon: AlertTriangle,
  },
};

export default function ErrorStatusView({
  code,
  title,
  description,
  hint,
  referenceId,
  primaryAction,
  showBackButton = true,
}: ErrorStatusViewProps) {
  const style = CODE_STYLES[code];
  const StatusIcon = style.Icon;

  const renderPrimaryIcon = () => {
    if (primaryAction?.icon === 'retry') return <RefreshCw className="w-4 h-4" />;
    if (primaryAction?.icon === 'login') return <LogIn className="w-4 h-4" />;
    return <Home className="w-4 h-4" />;
  };

  return (
    <main className="min-h-screen bg-[#090d16] text-slate-100 flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-[#0f1624] p-6 sm:p-8 shadow-2xl space-y-6">
        {/* Encabezado con marca y código */}
        <div className="flex items-center justify-between gap-3 pb-4 border-b border-slate-800/80">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#090d16] border border-slate-800 p-1.5 flex items-center justify-center flex-shrink-0">
              <img
                src="/icons/icon-192.png"
                alt="Prisma POS"
                className="w-full h-full object-contain rounded-lg"
              />
            </div>
            <div>
              <p className="text-xs font-bold text-white leading-tight">Prisma POS</p>
              <p className="text-[11px] text-slate-400 leading-tight">Sistema Modular</p>
            </div>
          </div>

          <span
            className={`inline-flex items-center px-2.5 py-1 rounded-lg border text-xs font-bold tabular-nums tracking-wider ${style.badge}`}
          >
            Error {code}
          </span>
        </div>

        {/* Contenido principal */}
        <div className="text-center space-y-3">
          <div
            className={`w-14 h-14 mx-auto rounded-2xl border flex items-center justify-center ${style.iconWrap}`}
          >
            <StatusIcon className="w-7 h-7" />
          </div>

          <div className="space-y-1.5">
            <h1 className="text-xl font-bold text-white tracking-tight">{title}</h1>
            <p className="text-sm text-slate-300 leading-relaxed">{description}</p>
          </div>

          {hint && (
            <p className="text-xs text-slate-400 bg-slate-900/70 border border-slate-800 rounded-xl px-3.5 py-2.5 leading-relaxed">
              {hint}
            </p>
          )}

          {referenceId && (
            <p className="text-[11px] text-slate-500 font-mono tabular-nums">
              Referencia: {referenceId}
            </p>
          )}
        </div>

        {/* Acciones */}
        <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
          {primaryAction?.onClick ? (
            <button
              type="button"
              onClick={primaryAction.onClick}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-sm transition-colors"
            >
              {renderPrimaryIcon()}
              {primaryAction.label}
            </button>
          ) : (
            <Link
              href={primaryAction?.href || '/dashboard'}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-sm transition-colors"
            >
              {renderPrimaryIcon()}
              {primaryAction?.label || 'Ir al Inicio'}
            </Link>
          )}

          {showBackButton && (
            <button
              type="button"
              onClick={() => {
                if (typeof window !== 'undefined' && window.history.length > 1) {
                  window.history.back();
                } else if (typeof window !== 'undefined') {
                  window.location.href = '/';
                }
              }}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-700 bg-slate-800/60 hover:bg-slate-800 text-slate-200 font-semibold text-sm transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              Volver
            </button>
          )}
        </div>
      </div>
    </main>
  );
}
