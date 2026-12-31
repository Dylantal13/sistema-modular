'use client';

import { useEffect, useState } from 'react';
import { X, UserRound, Mail, Phone, FileText, MapPin, Trash2, Loader2, Check, Layers, Route as RouteIcon, Plus } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { CustomSelect } from '@/components/ui/CustomSelect';
import CreateRouteModal, { type CreatedRouteSummary } from '@/components/routes/CreateRouteModal';
import { clearNewClientDraft, loadNewClientDraft, saveNewClientDraft } from '@/lib/draft-storage';

export interface ClientFormTarget {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  document: string | null;
  address?: string | null;
  notes?: string | null;
  tags?: string | null;
  defaultPriceListId?: string | null;
}

export interface SavedClientPayload {
  id: string;
  customerCode?: string | null;
  name: string;
  phone: string | null;
  document: string | null;
  email?: string | null;
  address?: string | null;
  pointsBalance?: number;
  alreadyExisted?: boolean;
}

interface ClientFormModalProps {
  mode: 'clients' | 'pos';
  editing?: ClientFormTarget | null;
  initialName?: string;
  initialPhone?: string;
  onClose: () => void;
  onSaved: (client: SavedClientPayload) => void;
  onRequestDelete?: (client: ClientFormTarget) => void;
}

export default function ClientFormModal({
  mode,
  editing,
  initialName = '',
  initialPhone = '',
  onClose,
  onSaved,
  onRequestDelete,
}: ClientFormModalProps) {
  const { subscription, tenant, user } = useAuth();
  const isAdmin = user?.role === 'ADMIN' || user?.role === 'FRANCHISE_ADMIN';
  const routesEnabled = Boolean(
    subscription?.hasRoutes && !(tenant?.disabledModules ?? []).includes('hasRoutes'),
  );

  const lastPriceListStorageKey = `sm_last_client_price_list_${tenant?.id || 'default'}`;
  const readLastPriceListId = () => {
    if (typeof window === 'undefined') return '';
    try {
      return localStorage.getItem(lastPriceListStorageKey) || '';
    } catch {
      return '';
    }
  };
  const initialDraft = !editing ? loadNewClientDraft(tenant?.id) : null;
  const [name, setName] = useState(editing?.name ?? (initialName || initialDraft?.name || ''));
  const [email, setEmail] = useState(editing?.email ?? initialDraft?.email ?? '');
  const [phone, setPhone] = useState(editing?.phone ?? (initialPhone || initialDraft?.phone || ''));
  const [document, setDocument] = useState(editing?.document ?? initialDraft?.document ?? '');
  const [address, setAddress] = useState(editing?.address ?? initialDraft?.address ?? '');
  const [defaultPriceListId, setDefaultPriceListId] = useState(
    editing?.defaultPriceListId ?? initialDraft?.defaultPriceListId ?? (!editing ? readLastPriceListId() : ''),
  );
  const [priceLists, setPriceLists] = useState<Array<{ id: string; name: string; adjustmentPct: string | number }>>([]);
  const [routesList, setRoutesList] = useState<CreatedRouteSummary[]>([]);
  const [selectedRouteId, setSelectedRouteId] = useState(!editing ? (initialDraft?.selectedRouteId ?? '') : '');
  const [createRouteOpen, setCreateRouteOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const hasDraftData =
    !editing &&
    Boolean(
      name.trim() ||
      email.trim() ||
      phone.trim() ||
      document.trim() ||
      address.trim() ||
      selectedRouteId,
    );

  // Guardar borrador automáticamente mientras se carga un cliente nuevo
  useEffect(() => {
    if (editing) return;
    if (!hasDraftData) return;
    saveNewClientDraft(tenant?.id, {
      name,
      email,
      phone,
      document,
      address,
      defaultPriceListId,
      selectedRouteId,
    });
  }, [editing, hasDraftData, tenant?.id, name, email, phone, document, address, defaultPriceListId, selectedRouteId]);

  const handleClearDraft = () => {
    setName('');
    setEmail('');
    setPhone('');
    setDocument('');
    setAddress('');
    setDefaultPriceListId('');
    setSelectedRouteId('');
    clearNewClientDraft(tenant?.id);
    toast.info('Borrador limpiado');
  };

  useEffect(() => {
    api.get<Array<{ id: string; name: string; adjustmentPct: string | number }>>('/price-lists')
      .then(({ data }) => {
        if (Array.isArray(data)) {
          setPriceLists(data);
          // Si la última lista recordada ya no existe, limpiar selección para evitar ID huérfano
          setDefaultPriceListId((prev) => (prev && !data.some((pl) => pl.id === prev) ? '' : prev));
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!routesEnabled) return;
    api.get<CreatedRouteSummary[]>('/routes')
      .then(({ data }) => {
        const list = Array.isArray(data)
          ? data.filter((r) => r.status !== 'COMPLETED' && r.status !== 'CANCELLED')
          : [];
        setRoutesList(list);
        if (editing?.id) {
          const existingRoute = list.find((r) => r.stops?.some((s) => s.clientId === editing.id));
          if (existingRoute) setSelectedRouteId(existingRoute.id);
        }
      })
      .catch(() => {});
  }, [routesEnabled, editing?.id]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) {
      toast.error('Ingresá el nombre del cliente');
      return;
    }

    setSaving(true);
    try {
      const chosenRoute = routesList.find((r) => r.id === selectedRouteId) ?? null;
      const existingTags = (editing?.tags ?? '')
        .split(',')
        .map((t) => t.trim())
        .filter((t) => t.length > 0 && !t.startsWith('Ruta:'));
      const nextTags = chosenRoute
        ? [...existingTags, `Ruta: ${chosenRoute.name}`].join(', ')
        : (existingTags.length > 0 ? existingTags.join(', ') : null);

      const payload = {
        name: cleanName,
        email: email.trim() || null,
        phone: phone.trim() || null,
        document: document.trim() || null,
        address: address.trim() || null,
        defaultPriceListId: defaultPriceListId || null,
        ...(routesEnabled ? { tags: nextTags } : {}),
      };
      // Recordar la última lista de precios elegida para agilizar la creación de próximos clientes
      try {
        if (defaultPriceListId) localStorage.setItem(lastPriceListStorageKey, defaultPriceListId);
        else localStorage.removeItem(lastPriceListStorageKey);
      } catch {
        /* ignore */
      }

      const attachToRouteIfNeeded = async (savedClientId: string) => {
        if (!chosenRoute || !isAdmin) return;
        const alreadyInRoute = chosenRoute.stops?.some((s) => s.clientId === savedClientId);
        if (alreadyInRoute) return;
        try {
          await api.post(`/routes/${chosenRoute.id}/stops`, {
            stops: [{
              clientId: savedClientId,
              label: cleanName,
              address: address.trim() || 'Sin dirección cargada',
              phone: phone.trim() || null,
              stopType: 'VISIT',
            }],
          });
        } catch {
          // No bloquear el alta/edición del cliente si falla la parada
        }
      };

      if (editing && mode === 'clients') {
        await api.put(`/clients/${editing.id}`, payload);
        await attachToRouteIfNeeded(editing.id);
        toast.success(chosenRoute ? `Cliente actualizado y asignado a "${chosenRoute.name}"` : 'Cliente actualizado');
        onSaved({
          id: editing.id,
          ...payload,
        });
        return;
      }

      if (mode === 'pos') {
        const { data } = await api.post<SavedClientPayload>('/loyalty/clients/quick', payload);
        await attachToRouteIfNeeded(data.id);
        toast.success(
          data.alreadyExisted
            ? `Cliente "${data.name}" encontrado y asignado al ticket`
            : `Cliente "${data.name}" creado y asignado al ticket`,
        );
        onSaved(data);
        return;
      }

      const { data } = await api.post<SavedClientPayload>('/clients', payload);
      await attachToRouteIfNeeded(data.id);
      clearNewClientDraft(tenant?.id);
      toast.success(chosenRoute ? `Cliente creado y agregado a "${chosenRoute.name}"` : 'Cliente creado');
      onSaved(data);
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Error al guardar el cliente');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[85] flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-navy-light border border-gold/25 shadow-2xl overflow-hidden animate-scale-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-gold/15 bg-navy/60">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gold/15 border border-gold/30 flex items-center justify-center text-gold shrink-0">
              <UserRound className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-bold text-ivory leading-tight">
                  {editing ? 'Editar cliente' : hasDraftData ? 'Borrador · Nuevo cliente' : 'Nuevo cliente'}
                </h2>
                {hasDraftData && (
                  <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-[10px] font-bold text-amber-400">
                    Borrador
                  </span>
                )}
              </div>
              <p className="text-xs text-ivory/50 truncate">
                {mode === 'pos'
                  ? 'Se guarda en Clientes y queda asignado al ticket actual'
                  : 'Completá los datos de contacto y dirección del cliente'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="p-1.5 rounded-lg text-ivory/45 hover:text-ivory hover:bg-white/10 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="p-5 space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-ivory/65 flex items-center gap-1.5">
                <UserRound className="w-3 h-3 text-gold/80" />
                Nombre *
              </label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ej: Juan Pérez"
                required
                autoFocus
                className="w-full px-3 py-2.5 bg-navy border border-gold/20 focus:border-gold rounded-xl text-sm text-ivory placeholder:text-ivory/30 outline-none transition-colors"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-ivory/65 flex items-center gap-1.5">
                <Mail className="w-3 h-3 text-gold/80" />
                Email
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="cliente@correo.com"
                className="w-full px-3 py-2.5 bg-navy border border-gold/20 focus:border-gold rounded-xl text-sm text-ivory placeholder:text-ivory/30 outline-none transition-colors"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-ivory/65 flex items-center gap-1.5">
                <Phone className="w-3 h-3 text-gold/80" />
                Teléfono / WhatsApp
              </label>
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Ej: 11 5555-1234"
                className="w-full px-3 py-2.5 bg-navy border border-gold/20 focus:border-gold rounded-xl text-sm text-ivory placeholder:text-ivory/30 outline-none transition-colors"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-ivory/65 flex items-center gap-1.5">
                <FileText className="w-3 h-3 text-gold/80" />
                Documento (DNI / CUIT)
              </label>
              <input
                value={document}
                onChange={(e) => setDocument(e.target.value)}
                placeholder="Ej: 30-12345678-9"
                className="w-full px-3 py-2.5 bg-navy border border-gold/20 focus:border-gold rounded-xl text-sm text-ivory placeholder:text-ivory/30 outline-none transition-colors"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-ivory/65 flex items-center gap-1.5">
              <MapPin className="w-3 h-3 text-gold/80" />
              Dirección
            </label>
            <input
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Ej: Av. Rivadavia 1234, Piso 2, CABA"
              className="w-full px-3 py-2.5 bg-navy border border-gold/20 focus:border-gold rounded-xl text-sm text-ivory placeholder:text-ivory/30 outline-none transition-colors"
            />
          </div>

          {routesEnabled && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-semibold text-ivory/65 flex items-center gap-1.5">
                  <RouteIcon className="w-3 h-3 text-gold/80" />
                  Ruta / Zona asignada <span className="text-ivory/35 font-normal">(se suma como parada)</span>
                </label>
                {isAdmin && routesList.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setCreateRouteOpen(true)}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-gold hover:underline"
                  >
                    <Plus className="w-3 h-3" /> Nueva ruta
                  </button>
                )}
              </div>
              {routesList.length === 0 ? (
                isAdmin ? (
                  <button
                    type="button"
                    onClick={() => setCreateRouteOpen(true)}
                    className="w-full py-2.5 px-3 rounded-xl bg-gold/10 hover:bg-gold/20 border border-dashed border-gold/40 text-gold text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" /> No hay rutas creadas · Crear primera ruta / zona
                  </button>
                ) : (
                  <p className="text-[11px] text-ivory/45 py-1">Sin rutas creadas todavía.</p>
                )
              ) : (
                <CustomSelect
                  value={selectedRouteId}
                  onChange={setSelectedRouteId}
                  options={[
                    { value: '', label: 'Sin ruta asignada' },
                    ...routesList.map((r) => ({
                      value: r.id,
                      label: r.name,
                    })),
                  ]}
                  buttonClassName="!py-2.5 !px-3 !text-sm !rounded-xl !border-gold/20 !bg-navy"
                />
              )}
            </div>
          )}

          {priceLists.length > 0 && (
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-ivory/65 flex items-center gap-1.5">
                <Layers className="w-3 h-3 text-gold/80" />
                Lista de precios habitual <span className="text-ivory/35 font-normal">(se aplica automático al crear pedidos)</span>
              </label>
              <CustomSelect
                value={defaultPriceListId}
                onChange={setDefaultPriceListId}
                options={[
                  { value: '', label: 'Precio base (sin lista específica)' },
                  ...priceLists.map((pl) => {
                    const pct = Number(pl.adjustmentPct || 0);
                    return {
                      value: pl.id,
                      label: `${pl.name} (${pct >= 0 ? `+${pct}%` : `${pct}%`})`,
                    };
                  }),
                ]}
                buttonClassName="!py-2.5 !px-3 !text-sm !rounded-xl !border-gold/20 !bg-navy"
              />
            </div>
          )}

          {/* Footer */}
          <div className="flex items-center justify-between gap-2 pt-3 border-t border-gold/10">
            <div className="flex items-center gap-2">
              {editing && onRequestDelete && (
                <button
                  type="button"
                  onClick={() => onRequestDelete(editing)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/25 text-red-400 text-xs font-semibold transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Eliminar
                </button>
              )}
              {!editing && hasDraftData && (
                <button
                  type="button"
                  onClick={handleClearDraft}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-ivory/75 hover:text-ivory text-xs font-semibold transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Limpiar
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/75 hover:text-ivory transition-colors"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy font-bold text-sm transition-colors disabled:opacity-50"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                {editing ? 'Guardar cambios' : 'Crear cliente'}
              </button>
            </div>
          </div>
        </form>
      </div>

      {createRouteOpen && (
        <CreateRouteModal
          onClose={() => setCreateRouteOpen(false)}
          onCreated={(created) => {
            setRoutesList((prev) => [created, ...prev]);
            setSelectedRouteId(created.id);
            setCreateRouteOpen(false);
          }}
        />
      )}
    </div>
  );
}
