'use client';

import { useEffect, useState, useCallback } from 'react';
import {
  MonitorSmartphone, Plus, Trash2, Check, Pencil, RefreshCw,
  Loader2, Link2, User, Clock, ShieldCheck, X,
} from 'lucide-react';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { toast } from 'sonner';
import { saveTicketSettings } from '@/lib/ticket-printer';

export interface LinkedDevice {
  id: string;
  tenantId: string;
  deviceKey: string;
  name: string;
  platform: string | null;
  browser: string | null;
  createdById: string | null;
  createdByName: string | null;
  createdByRole: string | null;
  lastSeenAt: string;
  createdAt: string;
}

const DEVICE_KEY_STORAGE = 'sm_device_key_v1';

export function getOrCreateBrowserDeviceKey(): string {
  if (typeof window === 'undefined') return '';
  try {
    const existing = window.localStorage.getItem(DEVICE_KEY_STORAGE);
    if (existing && existing.length >= 8) return existing;
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(DEVICE_KEY_STORAGE, generated);
    return generated;
  } catch {
    return `dev-${Date.now().toString(36)}`;
  }
}

function detectClientInfo(): { platform: string; browser: string } {
  if (typeof navigator === 'undefined') return { platform: 'Desconocido', browser: 'Navegador' };
  const ua = navigator.userAgent || '';
  let platform = 'PC';
  if (/Android/i.test(ua)) platform = 'Android';
  else if (/iPad|iPhone|iPod/i.test(ua)) platform = 'iOS';
  else if (/Windows/i.test(ua)) platform = 'Windows';
  else if (/Mac OS X|Macintosh/i.test(ua)) platform = 'macOS';
  else if (/Linux/i.test(ua)) platform = 'Linux';

  let browser = 'Navegador';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';

  return { platform, browser };
}

function fmtRelativeDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString('es-AR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export default function LinkedDevicesCard() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';

  const [deviceKey, setDeviceKey] = useState('');
  const [devices, setDevices] = useState<LinkedDevice[]>([]);
  const [loading, setLoading] = useState(true);
  const [newName, setNewName] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [deletingDevice, setDeletingDevice] = useState<LinkedDevice | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadDevices = useCallback(async (currentKey?: string) => {
    setLoading(true);
    try {
      const { data } = await api.get<LinkedDevice[]>('/devices');
      const list = Array.isArray(data) ? data : [];
      setDevices(list);
      const k = currentKey || deviceKey;
      const mine = list.find((d) => d.deviceKey === k);
      if (mine) {
        saveTicketSettings({ stationName: mine.name });
      }
    } catch {
      toast.error('No se pudieron cargar los dispositivos vinculados');
    } finally {
      setLoading(false);
    }
  }, [deviceKey]);

  useEffect(() => {
    const k = getOrCreateBrowserDeviceKey();
    setDeviceKey(k);
    loadDevices(k);
  }, [loadDevices]);

  const currentDevice = devices.find((d) => d.deviceKey === deviceKey) ?? null;

  const handleRegisterCurrent = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (trimmed.length < 2) {
      toast.error('Ingresá un nombre de al menos 2 caracteres (ej. PC Mostrador 1)');
      return;
    }
    setSubmitting(true);
    try {
      const { platform, browser } = detectClientInfo();
      const { data } = await api.post<LinkedDevice>('/devices', {
        deviceKey,
        name: trimmed,
        platform,
        browser,
      });
      saveTicketSettings({ stationName: data.name });
      setNewName('');
      toast.success(`Dispositivo "${data.name}" vinculado al comercio`);
      await loadDevices(deviceKey);
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al vincular el dispositivo');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReconnect = async (dev: LinkedDevice) => {
    setSubmitting(true);
    try {
      const { platform, browser } = detectClientInfo();
      const { data } = await api.patch<LinkedDevice>(`/devices/${dev.id}`, {
        reconnectDeviceKey: deviceKey,
        platform,
        browser,
      });
      saveTicketSettings({ stationName: data.name });
      toast.success(`Este equipo quedó reconectado como "${data.name}"`);
      await loadDevices(deviceKey);
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo reconectar el dispositivo');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveRename = async (dev: LinkedDevice) => {
    const trimmed = editingName.trim();
    if (trimmed.length < 2) {
      toast.error('El nombre debe tener al menos 2 caracteres');
      return;
    }
    setSubmitting(true);
    try {
      const { data } = await api.patch<LinkedDevice>(`/devices/${dev.id}`, { name: trimmed });
      if (data.deviceKey === deviceKey) {
        saveTicketSettings({ stationName: data.name });
      }
      setEditingId(null);
      toast.success('Nombre del dispositivo actualizado');
      await loadDevices(deviceKey);
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al renombrar el dispositivo');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingDevice) return;
    setDeleting(true);
    try {
      await api.delete(`/devices/${deletingDevice.id}`);
      if (deletingDevice.deviceKey === deviceKey) {
        saveTicketSettings({ stationName: '' });
      }
      toast.success(`Dispositivo "${deletingDevice.name}" desvinculado`);
      setDeletingDevice(null);
      await loadDevices(deviceKey);
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo desvincular el dispositivo');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="bg-navy-light border border-gold/15 rounded-2xl overflow-hidden">
      <div className="px-5 py-4 border-b border-gold/10 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <MonitorSmartphone className="w-4 h-4 text-gold shrink-0" />
          <div>
            <h3 className="text-sm font-semibold text-ivory">Dispositivos vinculados al comercio</h3>
            <p className="text-[11px] text-ivory/45">
              Registrá las PCs, cajas y tablets que usan el sistema. Cualquier miembro puede vincular un equipo; solo un administrador puede desvincularlo.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => loadDevices(deviceKey)}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/10 text-xs text-ivory/70 transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Actualizar
        </button>
      </div>

      <div className="p-5 space-y-5">
        {/* Estado del equipo actual */}
        {currentDevice ? (
          <div className="rounded-xl bg-emerald-500/8 border border-emerald-500/25 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
                <Check className="w-4 h-4 text-emerald-400" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-emerald-300">Este equipo está vinculado</p>
                <p className="text-sm font-semibold text-ivory truncate">{currentDevice.name}</p>
                <p className="text-[11px] text-ivory/50">
                  {currentDevice.platform || 'PC'} · {currentDevice.browser || 'Navegador'} · Registrado por {currentDevice.createdByName || 'Usuario'}
                </p>
              </div>
            </div>
          </div>
        ) : (
          <form onSubmit={handleRegisterCurrent} className="rounded-xl bg-gold/8 border border-gold/25 p-4 space-y-3">
            <div>
              <p className="text-xs font-bold text-gold">Este dispositivo todavía no está vinculado</p>
              <p className="text-[11px] text-ivory/55 mt-0.5">
                Asignale un nombre para identificarlo en tickets e impresión (o reconectalo con uno existente de la lista de abajo si borraste el caché).
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                maxLength={60}
                placeholder="Ej: PC Mostrador 1, Caja Barra, Tablet Mozos..."
                className="flex-1 bg-navy border border-gold/25 focus:border-gold text-ivory placeholder-ivory/30 text-sm rounded-xl px-3.5 py-2 outline-none"
              />
              <button
                type="submit"
                disabled={submitting || newName.trim().length < 2}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-bold disabled:opacity-40 transition-colors shrink-0"
              >
                {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                Vincular este equipo
              </button>
            </div>
          </form>
        )}

        {/* Lista de todos los dispositivos vinculados */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-ivory/60 uppercase tracking-wider">
              Equipos registrados ({devices.length})
            </p>
            {!isAdmin && (
              <span className="inline-flex items-center gap-1 text-[11px] text-ivory/40">
                <ShieldCheck className="w-3.5 h-3.5 text-gold/60" />
                Solo un administrador puede desvincular equipos
              </span>
            )}
          </div>

          {loading ? (
            <div className="flex items-center justify-center py-10 text-ivory/40 text-xs gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-gold" />
              Cargando dispositivos…
            </div>
          ) : devices.length === 0 ? (
            <div className="rounded-xl border border-dashed border-ivory/15 py-10 text-center text-xs text-ivory/40">
              Todavía no hay dispositivos vinculados a este comercio.
            </div>
          ) : (
            <div className="divide-y divide-ivory/8 rounded-xl border border-ivory/10 overflow-hidden bg-navy/40">
              {devices.map((dev) => {
                const isMine = dev.deviceKey === deviceKey;
                const canRename = isAdmin || dev.createdById === user?.id;
                const isEditing = editingId === dev.id;

                return (
                  <div key={dev.id} className="p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-white/[0.02] transition-colors">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {isEditing ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={editingName}
                              onChange={(e) => setEditingName(e.target.value)}
                              maxLength={60}
                              autoFocus
                              className="bg-navy border border-gold/40 text-ivory text-xs rounded-lg px-2.5 py-1 outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => handleSaveRename(dev)}
                              disabled={submitting}
                              className="p-1.5 rounded-lg bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30"
                              title="Guardar nombre"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="p-1.5 rounded-lg bg-white/5 text-ivory/50 hover:text-ivory"
                              title="Cancelar"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <span className="text-sm font-bold text-ivory truncate">{dev.name}</span>
                        )}

                        {isMine && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                            Este dispositivo
                          </span>
                        )}
                        {(dev.platform || dev.browser) && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-white/5 text-ivory/55 border border-ivory/10">
                            {[dev.platform, dev.browser].filter(Boolean).join(' · ')}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-ivory/45">
                        <span className="inline-flex items-center gap-1">
                          <User className="w-3 h-3 text-gold/70" />
                          Creado por <strong className="text-ivory/75">{dev.createdByName || 'Usuario'}</strong>
                          {dev.createdByRole && (
                            <span className="text-ivory/35">({dev.createdByRole === 'ADMIN' ? 'Admin' : 'Empleado'})</span>
                          )}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3 h-3 text-ivory/35" />
                          Última actividad: {fmtRelativeDate(dev.lastSeenAt)}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {!isMine && !currentDevice && (
                        <button
                          type="button"
                          onClick={() => handleReconnect(dev)}
                          disabled={submitting}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-gold/15 hover:bg-gold/25 border border-gold/30 text-gold text-[11px] font-semibold transition-colors"
                          title="Vincular este navegador con este dispositivo existente"
                        >
                          <Link2 className="w-3.5 h-3.5" />
                          Usar en este equipo
                        </button>
                      )}
                      {canRename && !isEditing && (
                        <button
                          type="button"
                          onClick={() => { setEditingId(dev.id); setEditingName(dev.name); }}
                          className="p-1.5 rounded-lg text-ivory/45 hover:text-gold hover:bg-white/5 transition-colors"
                          title="Renombrar dispositivo"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => setDeletingDevice(dev)}
                          className="p-1.5 rounded-lg text-ivory/45 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                          title="Desvincular dispositivo (solo Admin)"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Modal de confirmación de desvinculación */}
      {deletingDevice && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
          onClick={(e) => { if (e.target === e.currentTarget && !deleting) setDeletingDevice(null); }}
        >
          <div className="w-full max-w-sm bg-navy-light border border-red-500/25 rounded-2xl p-5 space-y-4 shadow-2xl">
            <div>
              <h4 className="text-sm font-bold text-ivory">¿Desvincular dispositivo?</h4>
              <p className="text-xs text-ivory/55 mt-1">
                Vas a desvincular <strong className="text-ivory">{deletingDevice.name}</strong> (registrado por {deletingDevice.createdByName || 'Usuario'}). Si vuelven a abrir el sistema desde ese equipo, podrán vincularlo de nuevo.
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setDeletingDevice(null)}
                disabled={deleting}
                className="flex-1 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-ivory/70 text-xs font-semibold"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={deleting}
                className="flex-1 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                {deleting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                Desvincular
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
