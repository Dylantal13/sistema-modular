'use client';

import { useEffect, useState, useCallback } from 'react';
import { WifiOff, ShieldCheck, RefreshCw, CheckCircle2, Smartphone, Loader2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { syncManager } from '@/lib/sync-manager';
import {
  getLocalDeviceId,
  getLocalDeviceName,
  setLocalDeviceName,
  getOfflineCatalogStatus,
  type OfflineCatalogStatus,
} from '@/lib/offline-device';

export default function OfflineDeviceCard() {
  const { tenant, refreshSession } = useAuth();
  const [deviceId, setDeviceId] = useState('');
  const [deviceName, setDeviceName] = useState('');
  const [catalogStatus, setCatalogStatus] = useState<OfflineCatalogStatus>({
    productsCount: 0,
    categoriesCount: 0,
    pendingSalesCount: 0,
    lastSyncedAt: null,
  });
  const [syncing, setSyncing] = useState(false);
  const [savingPrimary, setSavingPrimary] = useState(false);

  const loadStatus = useCallback(async () => {
    const st = await getOfflineCatalogStatus();
    setCatalogStatus(st);
  }, []);

  useEffect(() => {
    setDeviceId(getLocalDeviceId());
    setDeviceName(getLocalDeviceName());
    void loadStatus();
    const onSynced = () => { void loadStatus(); };
    window.addEventListener('sm:offline-catalog-synced', onSynced);
    return () => window.removeEventListener('sm:offline-catalog-synced', onSynced);
  }, [loadStatus]);

  const isThisPrimary = Boolean(tenant?.offlinePrimaryDeviceId && tenant.offlinePrimaryDeviceId === deviceId);
  const hasPrimary = Boolean(tenant?.offlinePrimaryDeviceId);

  const handleSyncNow = async () => {
    setSyncing(true);
    try {
      await syncManager.syncCatalog();
      await syncManager.syncPendingSales();
      await loadStatus();
      toast.success('Catálogo guardado en este equipo para uso sin conexión');
    } catch {
      toast.error('No se pudo sincronizar el catálogo local');
    } finally {
      setSyncing(false);
    }
  };

  const handleSetAsPrimary = async () => {
    const cleanName = deviceName.trim() || 'PC Mostrador Principal';
    setLocalDeviceName(cleanName);
    setSavingPrimary(true);
    try {
      await api.patch('/auth/tenant', {
        offlinePrimaryDeviceId: deviceId,
        offlinePrimaryDeviceName: cleanName,
      });
      await refreshSession();
      await syncManager.syncCatalog().catch(() => {});
      await loadStatus();
      toast.success(`"${cleanName}" quedó designado como Equipo Principal sin conexión`);
    } catch {
      toast.error('No se pudo guardar el Equipo Principal sin conexión');
    } finally {
      setSavingPrimary(false);
    }
  };

  const handleClearPrimary = async () => {
    setSavingPrimary(true);
    try {
      await api.patch('/auth/tenant', {
        offlinePrimaryDeviceId: null,
        offlinePrimaryDeviceName: null,
      });
      await refreshSession();
      toast.success('Restricción de Equipo Principal quitada');
    } catch {
      toast.error('No se pudo quitar el Equipo Principal');
    } finally {
      setSavingPrimary(false);
    }
  };

  return (
    <div className="rounded-xl border border-ivory/10 bg-navy/40 p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center flex-shrink-0">
            <WifiOff className="w-4 h-4 text-amber-400" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold text-ivory">
              Modo sin conexión y Equipo Principal
            </p>
            <p className="text-xs text-ivory/55 leading-relaxed">
              Designá un único equipo principal para cobrar si se corta internet y evitar diferencias de stock entre cajas. Si se corta la luz, cualquier celular o tablet con el catálogo guardado podrá activar el <strong>Modo Emergencia</strong>.
            </p>
          </div>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold border flex-shrink-0 ${
            isThisPrimary
              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
              : hasPrimary
                ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                : 'bg-white/5 text-ivory/60 border-ivory/15'
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          {isThisPrimary
            ? 'Este equipo es el Principal'
            : hasPrimary
              ? `Principal: ${tenant?.offlinePrimaryDeviceName || 'Otro equipo'}`
              : 'Sin equipo principal asignado'}
        </span>
      </div>

      {/* Estado local de IndexedDB en este equipo */}
      <div className="rounded-lg border border-ivory/10 bg-white/[0.02] p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          {catalogStatus.productsCount > 0 ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
          ) : (
            <Smartphone className="w-4 h-4 text-ivory/40 flex-shrink-0" />
          )}
          <div className="text-xs min-w-0">
            <p className="font-semibold text-ivory">
              {catalogStatus.productsCount > 0
                ? `Este equipo está listo sin conexión (${catalogStatus.productsCount} productos guardados)`
                : 'Todavía no hay catálogo guardado en este equipo'}
            </p>
            <p className="text-[11px] text-ivory/50">
              {catalogStatus.lastSyncedAt
                ? `Última copia local: ${new Date(catalogStatus.lastSyncedAt).toLocaleString('es-AR')}`
                : 'Tocá "Sincronizar ahora" para dejar esta PC, tablet o celular listo ante cortes.'}
              {catalogStatus.pendingSalesCount > 0 && (
                <span className="text-amber-400 font-semibold">
                  {' '}· {catalogStatus.pendingSalesCount} venta(s) pendientes de subir
                </span>
              )}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleSyncNow}
          disabled={syncing}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory disabled:opacity-50 transition-colors"
        >
          {syncing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
          Sincronizar ahora
        </button>
      </div>

      {/* Nombre y asignación de Equipo Principal */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-2.5">
        <div className="flex-1">
          <label className="block text-[11px] font-semibold text-ivory/70 mb-1">
            Nombre de este equipo (visible si otro dispositivo queda sin señal)
          </label>
          <input
            type="text"
            value={deviceName}
            onChange={(e) => setDeviceName(e.target.value)}
            maxLength={60}
            placeholder="Ej: PC Mostrador 1 o Tablet Caja"
            className="w-full bg-navy border border-ivory/15 focus:border-gold/50 rounded-xl px-3 py-2 text-xs text-ivory outline-none"
          />
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleSetAsPrimary}
            disabled={savingPrimary || !deviceId}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy font-bold text-xs disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            {savingPrimary ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
            {isThisPrimary ? 'Actualizar nombre' : 'Designar como Principal'}
          </button>

          {hasPrimary && (
            <button
              type="button"
              onClick={handleClearPrimary}
              disabled={savingPrimary}
              title="Quitar restricción de Equipo Principal"
              className="inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-xl border border-ivory/15 bg-white/5 hover:bg-red-500/15 hover:border-red-500/30 text-ivory/70 hover:text-red-300 text-xs font-semibold transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      <p className="text-[11px] text-ivory/45 leading-relaxed">
        <strong>Aclaración:</strong> sin internet podés cobrar en efectivo, tarjeta o transferencia manual. La <strong>Facturación electrónica ARCA</strong> y el <strong>QR dinámico de Mercado Pago</strong> requieren conexión activa.
      </p>
    </div>
  );
}
