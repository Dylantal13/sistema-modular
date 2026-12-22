import Dexie, { type EntityTable } from 'dexie';

interface OfflineProduct {
  id: string;
  tenantId?: string;
  name: string;
  sku: string;
  price: number;
  stock: number;
  scope?: 'INVENTORY' | 'MENU';
  isService?: boolean;
  isAvailable?: boolean;
  trackMenuStock?: boolean;
  menuStock?: number | null;
  allowNegativeMenuStock?: boolean;
  categoryId: string;
  categoryName: string;
  description: string;
  isActive: boolean;
  cachedAt: number;
}

interface OfflineCategory {
  id: string;
  tenantId?: string;
  name: string;
  productCount: number;
  cachedAt: number;
}

interface PendingSaleItem {
  productId: string;
  quantity: number;
  unitPrice?: number;
}

interface OfflineBillingIntent {
  invoiceType: 'AFIP_A' | 'AFIP_B' | 'AFIP_C';
  recipientName?: string;
  recipientCuit?: string;
  recipientDocType?: number;
}

interface PendingSale {
  localId?: number;
  tenantId?: string;
  idempotencyKey: string;
  paymentMethod: string;
  discount: number;
  notes: string;
  cashRegisterId?: string | null;
  provisionalNumber?: string;
  billing?: OfflineBillingIntent;
  items: PendingSaleItem[];
  total: number;
  createdAt: string;
  syncStatus: 'pending' | 'syncing' | 'failed';
  errorMessage?: string;
}

const db = new Dexie('SistemaModularOffline') as Dexie & {
  products: EntityTable<OfflineProduct, 'id'>;
  categories: EntityTable<OfflineCategory, 'id'>;
  pendingSales: EntityTable<PendingSale, 'localId'>;
};

db.version(1).stores({
  products: 'id, categoryId, name, sku',
  categories: 'id, name',
  pendingSales: '++localId, idempotencyKey, syncStatus, createdAt',
});

db.version(2).stores({
  products: 'id, tenantId, categoryId, name, sku',
  categories: 'id, tenantId, name',
  pendingSales: '++localId, tenantId, idempotencyKey, syncStatus, createdAt',
});

export { db };
export type { OfflineProduct, OfflineCategory, PendingSale, PendingSaleItem, OfflineBillingIntent };
