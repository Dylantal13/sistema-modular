import { EventEmitter } from 'events';

export type RealtimeEventType =
  | 'table:updated'
  | 'session:updated'
  | 'kds:updated'
  | 'menu:updated'
  | 'cash:updated'
  | 'sale:created'
  | 'tenant:updated'
  | 'ping';

export interface RealtimePayload {
  type: RealtimeEventType;
  tenantId: string;
  entityId?: string;
  actorId?: string;
  timestamp: string;
  meta?: Record<string, unknown>;
}

class TenantRealtimeBus extends EventEmitter {
  constructor() {
    super();
    this.setMaxListeners(500);
  }

  publish(tenantId: string, type: RealtimeEventType, extra?: { entityId?: string; actorId?: string; meta?: Record<string, unknown> }) {
    const payload: RealtimePayload = {
      type,
      tenantId,
      entityId: extra?.entityId,
      actorId: extra?.actorId,
      meta: extra?.meta,
      timestamp: new Date().toISOString(),
    };
    this.emit(`tenant:${tenantId}`, payload);
  }

  subscribe(tenantId: string, handler: (payload: RealtimePayload) => void): () => void {
    const channel = `tenant:${tenantId}`;
    this.on(channel, handler);
    return () => {
      this.off(channel, handler);
    };
  }

  getActiveStats(): { activeConnections: number; activeTenants: number } {
    const channels = this.eventNames().filter(
      (name): name is string => typeof name === 'string' && name.startsWith('tenant:'),
    );
    let activeConnections = 0;
    for (const ch of channels) {
      activeConnections += this.listenerCount(ch);
    }
    return {
      activeConnections,
      activeTenants: channels.length,
    };
  }
}

export const realtimeBus = new TenantRealtimeBus();
