'use client';

import { useState } from 'react';
import { Building2, ArrowLeft, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';

export default function ActingBranchBanner() {
  const { tenant, actingFromHq } = useAuth();
  const [returning, setReturning] = useState(false);

  if (!actingFromHq || (tenant?.disabledModules ?? []).includes('mod:franquicias')) return null;

  const handleReturnHq = async () => {
    setReturning(true);
    try {
      await api.post('/franchise/switch-branch', { branchId: actingFromHq.hqTenantId });
      try { sessionStorage.removeItem('sm_session_snapshot_v1'); } catch {}
      window.location.href = '/franquicias';
    } catch {
      toast.error('No se pudo volver a Casa Matriz');
      setReturning(false);
    }
  };

  return (
    <div className="px-4 py-2 bg-gold/15 border-b border-gold/30 flex items-center justify-between gap-3 text-xs shrink-0">
      <div className="flex items-center gap-2 min-w-0">
        <Building2 className="w-3.5 h-3.5 text-gold shrink-0" />
        <span className="text-ivory/85 truncate">
          Operando en sucursal: <strong className="text-ivory">{tenant?.name}</strong>
          <span className="hidden sm:inline text-ivory/55"> (desde Casa Matriz: {actingFromHq.hqName})</span>
        </span>
      </div>
      <button
        type="button"
        disabled={returning}
        onClick={handleReturnHq}
        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-gold hover:bg-gold-light text-navy font-bold text-[11px] shrink-0 disabled:opacity-60 transition-colors"
      >
        {returning ? <Loader2 className="w-3 h-3 animate-spin" /> : <ArrowLeft className="w-3 h-3" />}
        Volver a Casa Matriz
      </button>
    </div>
  );
}
