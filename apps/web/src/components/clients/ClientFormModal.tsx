'use client';

import { useEffect, useState } from 'react';
import { X, UserRound, Mail, Phone, FileText, MapPin, Trash2, Loader2, Check, Layers } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { CustomSelect } from '@/components/ui/CustomSelect';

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
  const [name, setName] = useState(editing?.name ?? initialName);
  const [email, setEmail] = useState(editing?.email ?? '');
  const [phone, setPhone] = useState(editing?.phone ?? initialPhone);
  const [document, setDocument] = useState(editing?.document ?? '');
  const [address, setAddress] = useState(editing?.address ?? '');
  const [defaultPriceListId, setDefaultPriceListId] = useState(editing?.defaultPriceListId ?? '');
  const [priceLists, setPriceLists] = useState<Array<{ id: string; name: string; adjustmentPct: string | number }>>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.get<Array<{ id: string; name: string; adjustmentPct: string | number }>>('/price-lists')
      .then(({ data }) => {
        if (Array.isArray(data)) setPriceLists(data);
      })
      .catch(() => {});
  }, []);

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
      const payload = {
        name: cleanName,
        email: email.trim() || null,
        phone: phone.trim() || null,
        document: document.trim() || null,
        address: address.trim() || null,
        defaultPriceListId: defaultPriceListId || null,
      };

      if (editing && mode === 'clients') {
        await api.put(`/clients/${editing.id}`, payload);
        toast.success('Cliente actualizado');
        onSaved({
          id: editing.id,
          ...payload,
        });
        return;
      }

      if (mode === 'pos') {
        const { data } = await api.post<SavedClientPayload>('/loyalty/clients/quick', payload);
        toast.success(
          data.alreadyExisted
            ? `Cliente "${data.name}" encontrado y asignado al ticket`
            : `Cliente "${data.name}" creado y asignado al ticket`,
        );
        onSaved(data);
        return;
      }

      const { data } = await api.post<SavedClientPayload>('/clients', payload);
      toast.success('Cliente creado');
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
              <h2 className="text-base font-bold text-ivory leading-tight">
                {editing ? 'Editar cliente' : 'Nuevo cliente'}
              </h2>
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
            <div>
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
    </div>
  );
}
