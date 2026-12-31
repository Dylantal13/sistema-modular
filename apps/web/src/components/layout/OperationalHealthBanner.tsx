'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, X, ArrowRight } from 'lucide-react';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { MarqueeText } from '@/components/ui/MarqueeText';

interface OperationalAlert {
  id: string;
  severity: 'warning' | 'error';
  code: string;
  title: string;
  message: string;
  href: string;
}

export default function OperationalHealthBanner() {
  const { user, tenant } = useAuth();
  const [alerts, setAlerts] = useState<OperationalAlert[]>([]);
  const [dismissed, setDismissed] = useState<string[]>([]);

  useEffect(() => {
    if (user?.role !== 'ADMIN' || !tenant?.id) return;
    let active = true;
    const fetchAlerts = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      api
        .get<OperationalAlert[]>('/notifications/health-alerts')
        .then(({ data }) => {
          if (active && Array.isArray(data)) setAlerts(data);
        })
        .catch(() => {});
    };
    const timer = setTimeout(fetchAlerts, 2500);
    const interval = setInterval(fetchAlerts, 5 * 60 * 1000);
    return () => {
      active = false;
      clearTimeout(timer);
      clearInterval(interval);
    };
  }, [user?.role, tenant?.id]);

  const visible = alerts.filter((a) => !dismissed.includes(a.id));
  if (visible.length === 0) return null;

  const first = visible[0];
  const isError = first.severity === 'error';

  return (
    <div
      className={`px-4 py-2 border-b text-xs flex items-center justify-between gap-3 ${
        isError
          ? 'bg-red-500/10 border-red-500/25 text-red-200'
          : 'bg-amber-500/10 border-amber-500/25 text-amber-200'
      }`}
    >
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
        <div className="min-w-0 flex-1">
          <MarqueeText text={`${first.title}: ${first.message}`} className="font-semibold" />
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <Link
          href={first.href}
          className="inline-flex items-center gap-1 font-semibold underline hover:opacity-80"
        >
          Ver <ArrowRight className="w-3 h-3" />
        </Link>
        <button
          type="button"
          onClick={() => setDismissed((d) => [...d, first.id])}
          className="p-0.5 opacity-60 hover:opacity-100"
          title="Ocultar aviso"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
