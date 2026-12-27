'use client';

import { useState, useEffect, useCallback } from 'react';
import { syncManager } from '@/lib/sync-manager';

export function useConnectivityStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [pendingSales, setPendingSales] = useState(0);
  const [pendingInvoices, setPendingInvoices] = useState(0);

  const refreshPending = useCallback(() => {
    syncManager
      .getPendingCounts()
      .then(({ sales, invoices }) => {
        setPendingSales(sales);
        setPendingInvoices(invoices);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    refreshPending();

    const handleOnline = () => {
      setIsOnline(true);
      refreshPending();
    };
    const handleOffline = () => {
      setIsOnline(false);
      refreshPending();
    };
    const handlePendingChanged = () => {
      refreshPending();
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('sm:offline-pending-changed', handlePendingChanged);
    const unsubSync = syncManager.subscribe(() => {
      refreshPending();
    });

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('sm:offline-pending-changed', handlePendingChanged);
      unsubSync();
    };
  }, [refreshPending]);

  return { isOnline, pendingSales, pendingInvoices, setPendingSales };
}
