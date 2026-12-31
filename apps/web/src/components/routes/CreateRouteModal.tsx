'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { X, Plus } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { CustomSelect, CustomMultiSelect } from '@/components/ui/CustomSelect';
import { CustomDatePicker } from '@/components/ui/CustomDatePicker';

export interface CreatedRouteSummary {
  id: string;
  name: string;
  isTemplate: boolean;
  status: string;
  stops?: Array<{ id: string; clientId?: string | null }>;
}

interface Props {
  onClose: () => void;
  onCreated: (route: CreatedRouteSummary) => void;
}

export default function CreateRouteModal({ onClose, onCreated }: Props) {
  const { tenant } = useAuth();
  const [name, setName] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [isTemplate, setIsTemplate] = useState(false);
  const [assignedId, setAssignedId] = useState('');
  const [depositUserIds, setDepositUserIds] = useState<string[]>([]);
  const [origin, setOrigin] = useState(tenant?.address ?? '');
  const [notes, setNotes] = useState('');
  const [employees, setEmployees] = useState<Array<{ id: string; name: string }>>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.get<Array<{ id: string; name: string }>>('/users')
      .then(({ data }) => {
        if (Array.isArray(data)) setEmployees(data);
      })
      .catch(() => {});
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      const assigned = employees.find((u) => u.id === assignedId);
      const depositUsers = employees
        .filter((u) => depositUserIds.includes(u.id))
        .map((u) => ({ id: u.id, name: u.name }));
      const { data } = await api.post<CreatedRouteSummary>('/routes', {
        name: name.trim(),
        scheduledDate: isTemplate ? null : (date || null),
        isTemplate,
        assignedUserId: assigned?.id ?? null,
        assignedName: assigned?.name ?? null,
        depositUserIds: depositUsers.map((u) => u.id),
        depositUserNames: depositUsers,
        originAddress: origin.trim() || null,
        notes: notes.trim() || null,
      });
      toast.success(isTemplate ? 'Plantilla de ruta creada' : 'Ruta creada');
      onCreated(data);
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo crear la ruta');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-navy-light border border-gold/25 shadow-2xl overflow-hidden animate-scale-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-ivory/10 flex items-center justify-between">
          <h3 className="text-base font-bold text-ivory">Nueva ruta / zona</h3>
          <button type="button" onClick={onClose} className="p-1 text-ivory/45 hover:text-ivory">
            <X className="w-4 h-4" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-5 space-y-3.5">
          <div>
            <label className="block text-[11px] font-semibold text-ivory/60 mb-1">Nombre de la ruta *</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej: Ruta Martes — Zona Norte"
              required
              autoFocus
              className="w-full px-3 py-2 bg-navy border border-ivory/15 focus:border-gold rounded-xl text-sm text-ivory outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-ivory/60 mb-1">Fecha programada</label>
              <CustomDatePicker
                value={date}
                disabled={isTemplate}
                onChange={setDate}
                allowClear
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-semibold text-ivory/60">Repartidor</label>
                <Link href="/employees" className="text-[10px] font-semibold text-gold hover:underline">
                  + Empleados
                </Link>
              </div>
              {employees.length === 0 ? (
                <Link
                  href="/employees"
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-gold/15 hover:bg-gold/25 border border-gold/40 text-gold text-xs font-bold transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" /> Cargar empleado
                </Link>
              ) : (
                <CustomSelect
                  value={assignedId}
                  onChange={setAssignedId}
                  allowClear
                  placeholder="Sin asignar"
                  options={employees.map((u) => ({ value: u.id, label: u.name }))}
                  buttonClassName="!py-2 !text-xs !rounded-xl"
                />
              )}
            </div>
          </div>

          {employees.length > 0 && (
            <div>
              <label className="block text-[11px] font-semibold text-ivory/60 mb-1">Depósito</label>
              <CustomMultiSelect
                values={depositUserIds}
                onChange={setDepositUserIds}
                placeholder="Seleccionar responsables de depósito..."
                options={employees.map((u) => ({ value: u.id, label: u.name }))}
              />
            </div>
          )}

          <div>
            <label className="block text-[11px] font-semibold text-ivory/60 mb-1">Dirección de salida</label>
            <input
              value={origin}
              onChange={(e) => setOrigin(e.target.value)}
              placeholder="Dirección del local / depósito"
              className="w-full px-3 py-2 bg-navy border border-ivory/15 focus:border-gold rounded-xl text-xs text-ivory outline-none"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-ivory/60 mb-1">Notas (opcional)</label>
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ej: Salir antes de las 9 hs..."
              className="w-full px-3 py-2 bg-navy border border-ivory/15 focus:border-gold rounded-xl text-xs text-ivory outline-none"
            />
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-ivory/75 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={isTemplate}
              onChange={(e) => setIsTemplate(e.target.checked)}
              className="accent-gold rounded"
            />
            Guardar como plantilla reutilizable
          </label>

          <div className="flex justify-end gap-2 pt-2 border-t border-ivory/10">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/70 hover:text-ivory"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-bold disabled:opacity-50"
            >
              {saving ? 'Creando...' : 'Crear ruta'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
