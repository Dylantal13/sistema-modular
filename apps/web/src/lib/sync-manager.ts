import api from './api';
import { db, type OfflineBillingIntent, type PendingSale } from './offline-db';

type SyncCallback = (status: 'syncing' | 'done' | 'error', details?: string) => void;

class SyncManager {
  private listeners: Set<SyncCallback> = new Set();
  private isSyncing = false;
  private isSyncingCatalog = false;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private autoSyncInterval: ReturnType<typeof setInterval> | null = null;
  private autoSyncInitTimer: ReturnType<typeof setTimeout> | null = null;
  private autoSyncActive = false;

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        this.notify('syncing', 'Conexión restaurada');
        void this.syncPendingSales();
        if (this.autoSyncActive) {
          void this.syncCatalog();
        }
      });
      window.addEventListener('offline', () => {
        this.notify('error', 'Sin conexión');
      });
    }
  }

  /**
   * Mantiene sincronizado automáticamente el catálogo offline y las ventas pendientes
   * siempre que haya internet (solo para sesiones reales autenticadas).
   */
  startAutoSync(): () => void {
    if (typeof window === 'undefined') return () => {};
    this.autoSyncActive = true;
    const runIfOnline = () => {
      if (!this.isOnline) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void this.syncCatalog();
      void this.syncPendingSales();
    };
    if (this.autoSyncInitTimer) clearTimeout(this.autoSyncInitTimer);
    this.autoSyncInitTimer = setTimeout(runIfOnline, 4000);
    if (this.autoSyncInterval) clearInterval(this.autoSyncInterval);
    this.autoSyncInterval = setInterval(runIfOnline, 5 * 60 * 1000);

    return () => {
      this.autoSyncActive = false;
      if (this.autoSyncInitTimer) {
        clearTimeout(this.autoSyncInitTimer);
        this.autoSyncInitTimer = null;
      }
      if (this.autoSyncInterval) {
        clearInterval(this.autoSyncInterval);
        this.autoSyncInterval = null;
      }
    };
  }

  get isOnline(): boolean {
    return typeof navigator !== 'undefined' ? navigator.onLine : true;
  }

  subscribe(cb: SyncCallback): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private notify(status: 'syncing' | 'done' | 'error', details?: string): void {
    this.listeners.forEach((cb) => cb(status, details));
  }

  private emitPendingChanged(): void {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('sm:offline-pending-changed'));
    }
  }

  async syncCatalog(): Promise<void> {
    if (!this.isOnline || this.isSyncingCatalog) return;
    this.isSyncingCatalog = true;

    try {
      const [prodRes, catRes] = await Promise.all([
        api.get('/products', { params: { forSale: 'true', limit: 9999 } }),
        api.get('/categories'),
      ]);

      const products = Array.isArray(prodRes.data) ? prodRes.data : prodRes.data?.data ?? [];
      const categories = Array.isArray(catRes.data) ? catRes.data : [];

      await db.transaction('rw', db.products, db.categories, async () => {
        await db.products.clear();
        await db.categories.clear();

        const now = Date.now();

        const productRows = products.map((p: any) => ({
          id: p.id,
          name: p.name,
          sku: p.sku || '',
          price: Number(p.price),
          stock: p.stock || 0,
          scope: p.scope || 'INVENTORY',
          isService: Boolean(p.isService),
          isAvailable: p.isAvailable !== false,
          trackMenuStock: Boolean(p.trackMenuStock),
          menuStock: p.menuStock ?? null,
          allowNegativeMenuStock: Boolean(p.allowNegativeMenuStock),
          categoryId: p.categoryId || p.category?.id || '',
          categoryName: p.category?.name || '',
          description: p.description || '',
          isActive: p.isActive !== false,
          cachedAt: now,
        }));

        const categoryRows = categories.map((c: any) => ({
          id: c.id,
          name: c.name,
          productCount: c._count?.products ?? 0,
          cachedAt: now,
        }));

        await db.products.bulkAdd(productRows);
        await db.categories.bulkAdd(categoryRows);
      });

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('sm:offline-catalog-synced'));
      }
      this.notify('done', `Catálogo sincronizado: ${products.length} productos`);
    } catch (err) {
      console.error('[SyncManager] Error sincronizando catálogo:', err);
    } finally {
      this.isSyncingCatalog = false;
    }
  }

  async syncPendingSales(): Promise<void> {
    if (!this.isOnline || this.isSyncing) return;

    const pendingSales = await db.pendingSales
      .where('syncStatus')
      .anyOf('pending', 'failed')
      .sortBy('localId');

    if (pendingSales.length === 0) return;

    this.isSyncing = true;
    this.notify('syncing', `Sincronizando ${pendingSales.length} venta(s) pendiente(s)...`);

    let successCount = 0;
    let failCount = 0;
    let billedCount = 0;

    for (const sale of pendingSales) {
      try {
        await db.pendingSales.update(sale.localId!, { syncStatus: 'syncing' });

        const response = await api.post('/sync/sales', {
          sales: [
            {
              idempotencyKey: sale.idempotencyKey,
              paymentMethod: sale.paymentMethod,
              discount: sale.discount,
              notes: sale.notes,
              cashRegisterId: sale.cashRegisterId ?? undefined,
              provisionalNumber: sale.provisionalNumber,
              billing: sale.billing,
              items: sale.items,
              createdAt: sale.createdAt,
            },
          ],
        });

        const result = response.data.results?.[0];
        if (result?.status === 'created' || result?.status === 'duplicate') {
          if (result?.billingQueued) billedCount++;
          await db.pendingSales.delete(sale.localId!);
          successCount++;
        } else {
          await db.pendingSales.update(sale.localId!, {
            syncStatus: 'failed',
            errorMessage: result?.error || 'Error desconocido',
          });
          failCount++;
        }
      } catch (err: any) {
        const errorMsg = err?.response?.data?.error || err?.message || 'Error de red';
        await db.pendingSales.update(sale.localId!, {
          syncStatus: 'failed',
          errorMessage: errorMsg,
        });
        failCount++;
      }
    }

    this.isSyncing = false;
    this.emitPendingChanged();

    if (typeof window !== 'undefined' && successCount > 0 && billedCount > 0) {
      window.dispatchEvent(
        new CustomEvent('sm:offline-arca-synced', {
          detail: { billedCount, salesCount: successCount },
        }),
      );
    }

    if (failCount > 0) {
      this.notify('error', `${successCount} sincronizadas, ${failCount} fallaron. Se reintentarán.`);
      if (this.retryTimer) clearTimeout(this.retryTimer);
      this.retryTimer = setTimeout(() => this.syncPendingSales(), 30000);
    } else {
      this.notify('done', `${successCount} venta(s) sincronizada(s) exitosamente`);
    }
  }

  async saveSaleOffline(sale: Omit<PendingSale, 'localId' | 'syncStatus'>): Promise<number | undefined> {
    const localId = await db.pendingSales.add({
      ...sale,
      syncStatus: 'pending',
    });
    this.emitPendingChanged();
    return localId;
  }

  async attachBillingToOfflineSale(
    provisionalNumber: string,
    billing: OfflineBillingIntent,
  ): Promise<boolean> {
    const rows = await db.pendingSales
      .where('syncStatus')
      .anyOf('pending', 'failed')
      .toArray();
    const target = rows.find((r) => r.provisionalNumber === provisionalNumber);
    if (!target || target.localId == null) return false;
    await db.pendingSales.update(target.localId, { billing });
    this.emitPendingChanged();
    return true;
  }

  async getPendingCount(): Promise<number> {
    return db.pendingSales.where('syncStatus').anyOf('pending', 'syncing', 'failed').count();
  }

  async getPendingCounts(): Promise<{ sales: number; invoices: number }> {
    const rows = await db.pendingSales
      .where('syncStatus')
      .anyOf('pending', 'syncing', 'failed')
      .toArray();
    const invoices = rows.filter((r) => Boolean(r.billing)).length;
    return { sales: rows.length, invoices };
  }

  async listPendingSales(tenantId?: string): Promise<PendingSale[]> {
    const rows = await db.pendingSales
      .where('syncStatus')
      .anyOf('pending', 'syncing', 'failed')
      .reverse()
      .sortBy('localId');
    return tenantId ? rows.filter((r) => !r.tenantId || r.tenantId === tenantId) : rows;
  }

  async deletePendingSale(localId: number): Promise<void> {
    await db.pendingSales.delete(localId);
    this.emitPendingChanged();
  }
}

export const syncManager = new SyncManager();
