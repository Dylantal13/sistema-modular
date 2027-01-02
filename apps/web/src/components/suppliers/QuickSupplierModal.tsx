'use client';

import { useState } from 'react';
import { X, Building2, Check, Loader2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { CustomSelect } from '@/components/ui/CustomSelect';

const SUPPLIER_TAX_CONDITIONS = [
  { value: '', label: 'Sin especificar' },
  { value: 'Responsable Inscripto', label: 'Responsable Inscripto' },
  { value: 'Monotributista', label: 'Monotributista' },
  { value: 'Exento', label: 'Exento' },
  { value: 'Consumidor Final', label: 'Consumidor Final' },
];

export interface QuickSupplierResult {
  id: string;
  name: string;
  cuit?: string | null;
  contact?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  notes?: string | null;
  allowNegativeStock?: boolean;
}

interface Props {
  editing?: QuickSupplierResult | null;
  onClose: () => void;
  onCreated?: (supplier: QuickSupplierResult) => void;
  onSaved?: (supplier: QuickSupplierResult) => void;
  onRequestDelete?: () => void;
}

/**
 * Formulario único de Proveedor (usado en Proveedores, Compras e Inventario).
 * Diseño compacto en 2 columnas para que entre completo en 1 viewport sin scroll.
 */
export default function QuickSupplierModal({
  editing,
  onClose,
  onCreated,
  onSaved,
  onRequestDelete,
}: Props) {
  const isEdit = Boolean(editing?.id);
  const [name, setName] = useState(editing?.name ?? '');
  const [cuit, setCuit] = useState(editing?.cuit ?? '');
  const [contact, setContact] = useState(editing?.contact ?? '');
  const [phone, setPhone] = useState(editing?.phone ?? '');
  const [email, setEmail] = useState(editing?.email ?? '');
  const [address, setAddress] = useState(editing?.address ?? '');
  const [notes, setNotes] = useState(editing?.notes ?? '');
  const [allowNegativeStock, setAllowNegativeStock] = useState(Boolean(editing?.allowNegativeStock));
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error('Ingresá el nombre o razón social del proveedor');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        cuit: cuit.trim() || undefined,
        contact: contact.trim() || undefined,
        phone: phone.trim() || undefined,
        email: email.trim() || undefined,
        address: address.trim() || undefined,
        notes: notes.trim() || undefined,
        allowNegativeStock,
      };
      const { data } = isEdit && editing
        ? await api.patch<QuickSupplierResult>(`/suppliers/${editing.id}`, payload)
        : await api.post<QuickSupplierResult>('/suppliers', payload);

      toast.success(isEdit ? `Proveedor "${data.name}" actualizado` : `Proveedor "${data.name}" creado`);
      if (!isEdit) onCreated?.(data);
      onSaved?.(data);
      onClose();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo guardar el proveedor');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[120] bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg bg-navy-light border border-gold/30 rounded-2xl shadow-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-gold/15 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Building2 className="w-4 h-4 text-gold shrink-0" />
            <h3 className="text-sm sm:text-base font-bold text-ivory truncate">
              {isEdit ? 'Editar proveedor' : 'Nuevo proveedor'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-ivory/50 hover:text-ivory hover:bg-white/10 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] font-semibold text-ivory/70 mb-1">Nombre / Razón social *</label>
              <input
                required
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Distribuidora XYZ"
                className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-1.5 text-sm text-ivory placeholder-ivory/30 outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-ivory/70 mb-1">CUIT (opc.)</label>
              <input
                value={cuit}
                onChange={(e) => setCuit(e.target.value)}
                placeholder="30-12345678-9"
                inputMode="numeric"
                className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-1.5 text-sm text-ivory placeholder-ivory/30 outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] font-semibold text-ivory/70 mb-1">Condición fiscal</label>
              <CustomSelect
                value={contact}
                onChange={setContact}
                options={
                  contact && !SUPPLIER_TAX_CONDITIONS.some((o) => o.value === contact)
                    ? [{ value: contact, label: contact }, ...SUPPLIER_TAX_CONDITIONS]
                    : SUPPLIER_TAX_CONDITIONS
                }
                placeholder="Seleccioná condición fiscal"
                buttonClassName="!py-1.5 !px-3 !text-sm !rounded-xl !border-ivory/15 !bg-navy"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-ivory/70 mb-1">Teléfono</label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+54 9 11 1234-5678"
                className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-1.5 text-sm text-ivory placeholder-ivory/30 outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] font-semibold text-ivory/70 mb-1">Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="proveedor@ejemplo.com"
                className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-1.5 text-sm text-ivory placeholder-ivory/30 outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-ivory/70 mb-1">Dirección</label>
              <input
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Av. Ejemplo 1234"
                className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-1.5 text-sm text-ivory placeholder-ivory/30 outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-ivory/70 mb-1">Notas</label>
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Condiciones de pago, días de entrega, etc."
              className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-1.5 text-sm text-ivory placeholder-ivory/30 outline-none"
            />
          </div>

          {/* Switch: Venta con stock negativo para productos de este proveedor */}
          <div className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl bg-navy border border-ivory/15">
            <div className="min-w-0">
              <p className="text-xs font-bold text-ivory">
                {allowNegativeStock ? 'Vender en negativo (habilitado)' : 'No vender en negativo'}
              </p>
              <p className="text-[11px] text-ivory/55 leading-snug">
                {allowNegativeStock
                  ? 'Permite vender y descontar stock aunque los productos de este proveedor estén en 0 o negativo.'
                  : 'Bloquea la venta cuando un producto de este proveedor no tiene stock suficiente.'}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={allowNegativeStock}
              onClick={() => setAllowNegativeStock((v) => !v)}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
                allowNegativeStock
                  ? 'bg-gold border-gold'
                  : 'bg-ivory/20 border-ivory/25'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                  allowNegativeStock ? 'translate-x-5' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          <div className="pt-2.5 border-t border-ivory/10 flex items-center justify-between gap-2">
            {isEdit && onRequestDelete ? (
              <button
                type="button"
                onClick={onRequestDelete}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/25 text-xs font-semibold text-red-400"
              >
                <Trash2 className="w-3.5 h-3.5" /> Eliminar
              </button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/75"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving || !name.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold disabled:opacity-50"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                {isEdit ? 'Guardar cambios' : 'Crear proveedor'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
