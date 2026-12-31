'use client';

const CLIENT_DRAFT_KEY_PREFIX = 'sm_draft_new_client_v1';
const ORDER_DRAFT_KEY_PREFIX = 'sm_draft_quick_order_v1';

export interface NewClientDraft {
  name: string;
  email: string;
  phone: string;
  document: string;
  address: string;
  defaultPriceListId: string;
  selectedRouteId: string;
}

export interface QuickOrderDraft {
  selectedClientId?: string;
  priceListId?: string;
  routeId?: string;
  orderType?: 'DELIVERY' | 'TAKEAWAY';
  notes?: string;
  items: Array<{
    productId: string;
    quantity: number;
    orderUnit?: 'pz' | 'kg';
  }>;
}

function clientDraftKey(tenantId?: string | null): string {
  return `${CLIENT_DRAFT_KEY_PREFIX}:${tenantId || 'default'}`;
}

function orderDraftKey(tenantId?: string | null, clientId?: string | null): string {
  return `${ORDER_DRAFT_KEY_PREFIX}:${tenantId || 'default'}:${clientId || 'general'}`;
}

export function loadNewClientDraft(tenantId?: string | null): NewClientDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(clientDraftKey(tenantId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<NewClientDraft>;
    const hasContent = Boolean(
      parsed.name?.trim() ||
      parsed.email?.trim() ||
      parsed.phone?.trim() ||
      parsed.document?.trim() ||
      parsed.address?.trim() ||
      parsed.defaultPriceListId ||
      parsed.selectedRouteId,
    );
    if (!hasContent) return null;
    return {
      name: parsed.name ?? '',
      email: parsed.email ?? '',
      phone: parsed.phone ?? '',
      document: parsed.document ?? '',
      address: parsed.address ?? '',
      defaultPriceListId: parsed.defaultPriceListId ?? '',
      selectedRouteId: parsed.selectedRouteId ?? '',
    };
  } catch {
    return null;
  }
}

export function saveNewClientDraft(tenantId: string | null | undefined, draft: NewClientDraft): void {
  if (typeof window === 'undefined') return;
  try {
    const hasContent = Boolean(
      draft.name.trim() ||
      draft.email.trim() ||
      draft.phone.trim() ||
      draft.document.trim() ||
      draft.address.trim() ||
      draft.defaultPriceListId ||
      draft.selectedRouteId,
    );
    const key = clientDraftKey(tenantId);
    if (!hasContent) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, JSON.stringify(draft));
    }
    window.dispatchEvent(new Event('sm-drafts-changed'));
  } catch {
    /* ignore quota errors */
  }
}

export function clearNewClientDraft(tenantId?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(clientDraftKey(tenantId));
    window.dispatchEvent(new Event('sm-drafts-changed'));
  } catch {
    /* ignore */
  }
}

export function loadQuickOrderDraft(
  tenantId?: string | null,
  clientId?: string | null,
): QuickOrderDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(orderDraftKey(tenantId, clientId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<QuickOrderDraft>;
    const items = Array.isArray(parsed.items)
      ? parsed.items.filter((it) => it && typeof it.productId === 'string' && Number(it.quantity) > 0)
      : [];
    const hasContent = items.length > 0 || Boolean(parsed.notes?.trim());
    if (!hasContent) return null;
    return {
      selectedClientId: parsed.selectedClientId,
      priceListId: parsed.priceListId,
      routeId: parsed.routeId,
      orderType: parsed.orderType,
      notes: parsed.notes ?? '',
      items,
    };
  } catch {
    return null;
  }
}

export function saveQuickOrderDraft(
  tenantId: string | null | undefined,
  clientId: string | null | undefined,
  draft: QuickOrderDraft,
): void {
  if (typeof window === 'undefined') return;
  try {
    const key = orderDraftKey(tenantId, clientId);
    const hasContent = draft.items.length > 0 || Boolean(draft.notes?.trim());
    if (!hasContent) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, JSON.stringify(draft));
    }
    window.dispatchEvent(new Event('sm-drafts-changed'));
  } catch {
    /* ignore */
  }
}

export function clearQuickOrderDraft(
  tenantId?: string | null,
  clientId?: string | null,
): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(orderDraftKey(tenantId, clientId));
    window.dispatchEvent(new Event('sm-drafts-changed'));
  } catch {
    /* ignore */
  }
}

export function hasQuickOrderDraft(
  tenantId?: string | null,
  clientId?: string | null,
): boolean {
  return loadQuickOrderDraft(tenantId, clientId) !== null;
}

export function hasNewClientDraft(tenantId?: string | null): boolean {
  return loadNewClientDraft(tenantId) !== null;
}
