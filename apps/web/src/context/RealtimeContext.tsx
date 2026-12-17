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

    const token =
      typeof window !== 'undefined'
        ? localStorage.getItem('auth_token') || sessionStorage.getItem('auth_token')
        : null;
    if (!token) return;

    let es: EventSource | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let closed = false;

    const connect = () => {
      if (closed) return;
      const url = `${API_BASE}/realtime/events?token=${encodeURIComponent(token)}`;
      es = new EventSource(url, { withCredentials: true });

      es.onopen = () => setConnected(true);
      es.onerror = () => {
        setConnected(false);
        es?.close();
        if (!closed) {
          retryTimer = setTimeout(connect, 4000);
        }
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

    connect();

    return () => {
      closed = true;
      if (retryTimer) clearTimeout(retryTimer);
      es?.close();
      setConnected(false);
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
