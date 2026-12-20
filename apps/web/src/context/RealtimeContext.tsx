'use client';

import { createContext, useContext, useEffect, useRef, useState, ReactNode } from 'react';
import { useAuth } from './AuthContext';
import { invalidateApiCache } from '@/lib/api';

export type RealtimeEventType =
  | 'table:updated'
  | 'session:updated'
  | 'kds:updated'
  | 'menu:updated'
  | 'cash:updated'
  | 'sale:created'
  | 'tenant:updated'
  | 'ping';

export interface RealtimeMessage {
  type: RealtimeEventType;
  tenantId: string;
  entityId?: string;
  actorId?: string;
  timestamp: string;
  meta?: Record<string, unknown>;
}

type Listener = (msg: RealtimeMessage) => void;

interface RealtimeContextValue {
  connected: boolean;
  subscribe: (types: RealtimeEventType[], fn: Listener) => () => void;
}

const RealtimeContext = createContext<RealtimeContextValue>({
  connected: false,
  subscribe: () => () => {},
});

const API_BASE = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api').replace(/\/$/, '');

export function RealtimeProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated, tenant } = useAuth();
  const [connected, setConnected] = useState(false);
  const listenersRef = useRef<Set<{ types: RealtimeEventType[]; fn: Listener }>>(new Set());

  useEffect(() => {
    if (!isAuthenticated || !tenant?.id) {
      setConnected(false);
      return;
    }

    let es: EventSource | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let hiddenTimer: ReturnType<typeof setTimeout> | null = null;
    let retryAttempt = 0;
    let closed = false;

    const cleanupConnection = () => {
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      if (es) {
        es.close();
        es = null;
      }
      setConnected(false);
    };

    const connect = () => {
      if (closed || es) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      if (typeof document !== 'undefined' && document.hidden) return;

      // Autentica vía cookie HttpOnly `sm_session` (sin exponer JWT en la URL ni en logs)
      const url = `${API_BASE}/realtime/events`;
      es = new EventSource(url, { withCredentials: true });

      es.onopen = () => {
        retryAttempt = 0;
        setConnected(true);
      };
      es.onerror = () => {
        cleanupConnection();
        if (closed) return;
        if (typeof navigator !== 'undefined' && !navigator.onLine) return;
        // Backoff exponencial con jitter (3s -> 6s -> 12s -> 24s -> máx 30s)
        const baseDelay = Math.min(30_000, 3000 * Math.pow(2, retryAttempt));
        retryAttempt = Math.min(retryAttempt + 1, 4);
        const jitter = Math.floor(Math.random() * 1000);
        retryTimer = setTimeout(connect, baseDelay + jitter);
      };

      const eventTypes: RealtimeEventType[] = [
        'table:updated',
        'session:updated',
        'kds:updated',
        'menu:updated',
        'cash:updated',
        'sale:created',
        'tenant:updated',
        'ping',
      ];
      for (const evt of eventTypes) {
        es.addEventListener(evt, (e: MessageEvent) => {
          try {
            const parsed = JSON.parse(e.data) as RealtimeMessage;
            // Cualquier evento real del servidor invalida la caché GET local para refrescar datos al instante
            if (parsed.type !== 'ping') {
              invalidateApiCache();
            }
            listenersRef.current.forEach((sub) => {
              if (sub.types.includes(parsed.type)) {
                sub.fn(parsed);
              }
            });
          } catch {}
        });
      }
    };

    // Pausa SSE tras 60s en pestaña oculta para ahorrar batería/conexiones y reconecta al instante al volver
    const onVisibilityChange = () => {
      if (document.hidden) {
        if (hiddenTimer) clearTimeout(hiddenTimer);
        hiddenTimer = setTimeout(() => {
          cleanupConnection();
        }, 60_000);
      } else {
        if (hiddenTimer) {
          clearTimeout(hiddenTimer);
          hiddenTimer = null;
        }
        retryAttempt = 0;
        connect();
      }
    };

    const onOnline = () => {
      retryAttempt = 0;
      connect();
    };

    const onOffline = () => {
      cleanupConnection();
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    connect();

    return () => {
      closed = true;
      if (hiddenTimer) clearTimeout(hiddenTimer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      cleanupConnection();
    };
  }, [isAuthenticated, tenant?.id]);

  const subscribe = (types: RealtimeEventType[], fn: Listener) => {
    const entry = { types, fn };
    listenersRef.current.add(entry);
    return () => {
      listenersRef.current.delete(entry);
    };
  };

  return (
    <RealtimeContext.Provider value={{ connected, subscribe }}>
      {children}
    </RealtimeContext.Provider>
  );
}

export function useRealtime(types: RealtimeEventType[], handler: Listener) {
  const { connected, subscribe } = useContext(RealtimeContext);
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    return subscribe(types, (msg) => handlerRef.current(msg));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subscribe, types.join(',')]);

  return { connected };
}
