'use client';

export interface CustomerDisplayItem {
  name: string;
  qtyLabel: string;
  unitPrice: number;
  subtotal: number;
  modifiers?: string[];
}

export interface CustomerDisplayState {
  tenantName: string;
  status: 'IDLE' | 'CART' | 'PAYMENT' | 'THANK_YOU';
  items: CustomerDisplayItem[];
  subtotal: number;
  discount: number;
  total: number;
  paymentMethod?: 'CASH' | 'CARD' | 'TRANSFER' | 'MP_QR' | null;
  qrData?: string | null;
  transferAlias?: string | null;
  updatedAt: number;
}

const CHANNEL_NAME = 'sm_customer_display_v1';
const STORAGE_KEY = 'sm_customer_display_state_v1';

let sharedChannel: BroadcastChannel | null = null;

function getChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return null;
  if (!sharedChannel) {
    sharedChannel = new BroadcastChannel(CHANNEL_NAME);
  }
  return sharedChannel;
}

export function publishCustomerDisplay(state: CustomerDisplayState): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch { /* ignore */ }
  try {
    getChannel()?.postMessage(state);
  } catch { /* ignore */ }
}

export function readCustomerDisplayState(): CustomerDisplayState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as CustomerDisplayState) : null;
  } catch {
    return null;
  }
}

export function subscribeCustomerDisplay(
  onUpdate: (state: CustomerDisplayState) => void,
): () => void {
  if (typeof window === 'undefined') return () => {};
  const ch = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(CHANNEL_NAME) : null;
  const onMsg = (ev: MessageEvent<CustomerDisplayState>) => {
    if (ev.data) onUpdate(ev.data);
  };
  const onStorage = (ev: StorageEvent) => {
    if (ev.key === STORAGE_KEY && ev.newValue) {
      try {
        onUpdate(JSON.parse(ev.newValue) as CustomerDisplayState);
      } catch {}
    }
  };
  ch?.addEventListener('message', onMsg);
  window.addEventListener('storage', onStorage);
  return () => {
    ch?.removeEventListener('message', onMsg);
    ch?.close();
    window.removeEventListener('storage', onStorage);
  };
}
