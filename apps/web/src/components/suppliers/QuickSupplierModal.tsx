'use client';

import { useState } from 'react';
import { X, Building2, Check, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';

export interface QuickSupplierResult {
  id: string;
  name: string;
  cuit?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
}

interface Props {
  onClose: () => void;
  onCreated: (supplier: QuickSupplierResult) => void;
}

export default function QuickSupplierModal({ onClose, onCreated }: Props) {
  const [name, setName] = useState('');
  const [cuit, setCuit] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error('Ingresá el nombre o razón social del proveedor');
      return;
    }
    setSaving(true);
    try {
      const { data } = await api.post<QuickSupplierResult>('/suppliers', {
        name: name.trim(),
        cuit: cuit.trim() || undefined,
        phone: phone.trim() || undefined,
        email: email.trim() || undefined,
        address: address.trim() || undefined,
      });
      toast.success(`Proveedor "${data.name}" creado`);
      onCreated(data);
      onClose();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo crear el proveedor');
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
      <div className="w-full max-w-md bg-navy-light border border-gold/30 rounded-2xl shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-gold/15 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Building2 className="w-4 h-4 text-gold shrink-0" />
            <h3 className="text-sm sm:text-base font-bold text-ivory truncate">Nuevo proveedor</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-ivory/50 hover:text-ivory hover:bg-white/10 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-3">
          <div>
            <label className="block text-xs font-semibold text-ivory/70 mb-1">Nombre / Razón social *</label>
            <input
              required
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej: Distribuidora Lácteos del Sur"
              className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3.5 py-2 text-sm text-ivory placeholder-ivory/30 outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-ivory/70 mb-1">CUIT (opc.)</label>
              <input
                value={cuit}
                onChange={(e) => setCuit(e.target.value)}
                placeholder="30-12345678-9"
                className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3.5 py-2 text-sm text-ivory placeholder-ivory/30 outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-ivory/70 mb-1">Teléfono / WhatsApp (opc.)</label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="11 5555-1234"
                className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3.5 py-2 text-sm text-ivory placeholder-ivory/30 outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-ivory/70 mb-1">Email (opc.)</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="ventas@proveedor.com"
              className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3.5 py-2 text-sm text-ivory placeholder-ivory/30 outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-ivory/70 mb-1">Dirección (opc.)</label>
            <input
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Ej: Av. Mitre 1450, Rosario"
              className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3.5 py-2 text-sm text-ivory placeholder-ivory/30 outline-none"
            />
          </div>

          <div className="pt-2 border-t border-ivory/10 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-semibold text-ivory/70"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving || !name.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold disabled:opacity-50"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
              Guardar proveedor
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
