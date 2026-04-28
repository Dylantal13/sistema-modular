'use client';

import { useState, useEffect, useCallback } from 'react';
import { Users, Plus, Pencil, X, Check, ShieldCheck, User as UserIcon, Power } from 'lucide-react';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';

interface Employee {
  id: string;
  name: string;
  email: string;
  role: 'ADMIN' | 'EMPLOYEE';
  isActive: boolean;
  createdAt: string;
}

const EMPTY_FORM = { name: '', email: '', password: '', role: 'EMPLOYEE' as 'ADMIN' | 'EMPLOYEE', pin: '' };

export default function EmployeesPage() {
  const { user: me } = useAuth();

  const [employees, setEmployees]   = useState<Employee[]>([]);
  const [isLoading, setIsLoading]   = useState(true);
  const [error, setError]           = useState<string | null>(null);

  // ── Modal ─────────────────────────────────────────────────────────────────
  const [modal, setModal]           = useState<'create' | { id: string } | null>(null);
  const [form, setForm]             = useState(EMPTY_FORM);
  const [saving, setSaving]         = useState(false);
  const [formError, setFormError]   = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await api.get<Employee[]>('/users');
      setEmployees(res.data);
    } catch {
      setError('No se pudieron cargar los empleados.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const openCreate = () => { setForm(EMPTY_FORM); setFormError(null); setModal('create'); };
  const openEdit   = (emp: Employee) => {
    setForm({ name: emp.name, email: emp.email, password: '', role: emp.role, pin: '' });
    setFormError(null);
    setModal({ id: emp.id });
  };
  const closeModal = () => setModal(null);

  const handleSubmit = async () => {
    setSaving(true);
    setFormError(null);
    try {
      if (modal === 'create') {
        await api.post('/users', {
          name:     form.name,
          email:    form.email,
          password: form.password,
          role:     form.role,
          ...(form.pin ? { pin: form.pin } : {}),
        });
      } else if (modal && typeof modal === 'object') {
        await api.patch(`/users/${modal.id}`, {
          name: form.name,
          role: form.role,
          ...(form.pin ? { pin: form.pin } : {}),
        });
      }
      closeModal();
      load();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      setFormError(msg ?? 'Error al guardar.');
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (emp: Employee) => {
    try {
      await api.patch(`/users/${emp.id}`, { isActive: !emp.isActive });
      load();
    } catch {
      alert('Error al cambiar estado.');
    }
  };

  const admins    = employees.filter((e) => e.role === 'ADMIN').length;
  const activos   = employees.filter((e) => e.isActive).length;

  const fmt = (d: string) => new Date(d).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit' });

  return (
    <div className="h-full flex flex-col p-6 gap-6">

      {/* ── Header ── */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-gold/10 border border-gold/20 rounded-2xl flex items-center justify-center">
            <Users className="w-5 h-5 text-gold" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-ivory">Empleados</h2>
            <p className="text-xs text-ivory/40">Gestión de tu equipo de trabajo</p>
          </div>
        </div>
        <button
          onClick={openCreate}
          className="flex items-center gap-2 bg-gold hover:bg-gold-light active:bg-gold-dark text-navy text-sm font-bold px-4 py-2 rounded-xl transition-colors shadow-lg shadow-gold/20"
        >
          <Plus className="w-4 h-4" />
          Nuevo Empleado
        </button>
      </div>

      {/* ── KPI strip ── */}
      <div className="grid grid-cols-3 gap-4">
        {[
          { label: 'Total',   value: employees.length, icon: Users },
          { label: 'Activos', value: activos,          icon: Power },
          { label: 'Admins',  value: admins,           icon: ShieldCheck },
        ].map(({ label, value, icon: Icon }) => (
          <div key={label} className="bg-navy-light border border-gold/10 rounded-2xl p-4 flex items-center gap-3">
            <div className="w-9 h-9 bg-gold/10 rounded-xl flex items-center justify-center flex-shrink-0">
              <Icon className="w-4 h-4 text-gold" />
            </div>
            <div>
              <p className="text-xl font-bold text-ivory tabular-nums">{value}</p>
              <p className="text-xs text-ivory/40">{label}</p>
            </div>
          </div>
        ))}
      </div>

      {/* ── Table ── */}
      <div className="flex-1 bg-navy-light border border-gold/10 rounded-2xl overflow-hidden">
        {isLoading ? (
          <div className="flex items-center justify-center h-48">
            <div className="w-6 h-6 border-2 border-gold/30 border-t-gold rounded-full animate-spin" />
          </div>
        ) : error ? (
          <div className="flex items-center justify-center h-48">
            <p className="text-sm text-red-400">{error}</p>
          </div>
        ) : employees.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-48 gap-3 text-ivory/25">
            <Users className="w-10 h-10" />
            <p className="text-sm">No hay empleados registrados</p>
            <button onClick={openCreate} className="text-xs text-gold hover:underline">Crear primer empleado</button>
          </div>
        ) : (
          <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gold/10">
                {['Empleado', 'PIN', 'Rol', 'Estado', 'Alta', 'Acciones'].map((h) => (
                  <th key={h} className="text-left px-5 py-3 text-xs font-semibold text-ivory/40 uppercase tracking-wider first:pl-5">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gold/5">
              {employees.map((emp) => (
                <tr key={emp.id} className="hover:bg-white/3 transition-colors group">
                  <td className="px-5 py-3.5">
                    <div className="flex items-center gap-2.5">
                      <div className="w-7 h-7 bg-gradient-to-br from-gold/60 to-gold-dark/60 rounded-full flex items-center justify-center text-navy text-xs font-bold flex-shrink-0">
                        {emp.name.charAt(0).toUpperCase()}
                      </div>
                      <div>
                        <p className="font-medium text-ivory leading-tight">{emp.name}</p>
                        <p className="text-xs text-ivory/40">{emp.email}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-5 py-3.5">
                    <span className="text-xs text-ivory/30 font-mono">••••</span>
                  </td>
                  <td className="px-5 py-3.5">
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                      emp.role === 'ADMIN'
                        ? 'bg-gold/10 text-gold border-gold/20'
                        : 'bg-white/5 text-ivory/50 border-white/10'
                    }`}>
                      {emp.role === 'ADMIN' ? <><ShieldCheck className="w-3 h-3" /> Admin</> : <><UserIcon className="w-3 h-3" /> Empleado</>}
                    </span>
                  </td>
                  <td className="px-5 py-3.5">
                    <span className={`inline-flex items-center gap-1 text-xs font-medium ${emp.isActive ? 'text-green-400' : 'text-ivory/30'}`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${emp.isActive ? 'bg-green-400' : 'bg-ivory/20'}`} />
                      {emp.isActive ? 'Activo' : 'Inactivo'}
                    </span>
                  </td>
                  <td className="px-5 py-3.5 text-xs text-ivory/40">{fmt(emp.createdAt)}</td>
                  <td className="px-5 py-3.5">
                    <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button
                        onClick={() => openEdit(emp)}
                        className="p-1.5 text-ivory/40 hover:text-ivory hover:bg-white/5 rounded-lg transition-colors"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      {emp.id !== me?.id && (
                        <button
                          onClick={() => toggleActive(emp)}
                          className={`p-1.5 rounded-lg transition-colors ${emp.isActive ? 'text-ivory/40 hover:text-red-400 hover:bg-red-500/10' : 'text-ivory/40 hover:text-green-400 hover:bg-green-500/10'}`}
                          title={emp.isActive ? 'Desactivar' : 'Activar'}
                        >
                          <Power className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </div>

      {/* ── Modal ── */}
      {modal !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-navy border border-gold/20 rounded-3xl shadow-2xl w-full max-w-md p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-ivory">
                {modal === 'create' ? 'Nuevo Empleado' : 'Editar Empleado'}
              </h3>
              <button onClick={closeModal} className="p-2 text-ivory/30 hover:text-ivory hover:bg-white/5 rounded-xl transition-colors">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              {/* Name */}
              <div>
                <label className="block text-xs text-ivory/50 mb-1">Nombre completo *</label>
                <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Juan Pérez"
                  className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/20 text-sm rounded-xl px-4 py-2.5 outline-none transition-colors" />
              </div>

              {/* Email — only on create */}
              {modal === 'create' && (
                <div>
                  <label className="block text-xs text-ivory/50 mb-1">Email *</label>
                  <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })}
                    placeholder="juan@comercio.com"
                    className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/20 text-sm rounded-xl px-4 py-2.5 outline-none transition-colors" />
                </div>
              )}

              {/* Password — only on create */}
              {modal === 'create' && (
                <div>
                  <label className="block text-xs text-ivory/50 mb-1">Contraseña *</label>
                  <input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })}
                    placeholder="Mínimo 6 caracteres"
                    className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/20 text-sm rounded-xl px-4 py-2.5 outline-none transition-colors" />
                </div>
              )}

              {/* Role */}
              <div>
                <label className="block text-xs text-ivory/50 mb-1">Rol</label>
                <div className="flex gap-2">
                  {(['EMPLOYEE', 'ADMIN'] as const).map((r) => (
                    <button
                      key={r}
                      onClick={() => setForm({ ...form, role: r })}
                      className={`flex-1 py-2 rounded-xl text-sm font-medium border transition-colors ${
                        form.role === r
                          ? 'bg-gold/15 border-gold/35 text-gold'
                          : 'bg-white/5 border-gold/10 text-ivory/40 hover:text-ivory/70'
                      }`}
                    >
                      {r === 'ADMIN' ? 'Admin' : 'Empleado'}
                    </button>
                  ))}
                </div>
              </div>

              {/* PIN */}
              <div>
                <label className="block text-xs text-ivory/50 mb-1">PIN de 4 dígitos <span className="text-ivory/30">(opcional)</span></label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  value={form.pin}
                  onChange={(e) => setForm({ ...form, pin: e.target.value.replace(/\D/g, '').slice(0, 4) })}
                  placeholder="••••"
                  className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/20 text-sm rounded-xl px-4 py-2.5 outline-none transition-colors tracking-[0.5em] text-center"
                />
                <p className="text-xs text-ivory/30 mt-1">Para acceso rápido en caja sin usar email/contraseña</p>
              </div>
            </div>

            {formError && <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl px-4 py-2">{formError}</p>}

            <div className="flex gap-2 pt-1">
              <button onClick={closeModal} className="flex-1 py-2.5 text-sm font-medium text-ivory/50 hover:text-ivory bg-white/5 hover:bg-white/8 border border-white/10 rounded-xl transition-colors">
                Cancelar
              </button>
              <button
                onClick={handleSubmit}
                disabled={saving || !form.name.trim() || (modal === 'create' && (!form.email.trim() || !form.password))}
                className="flex-1 flex items-center justify-center gap-2 py-2.5 bg-gold hover:bg-gold-light disabled:opacity-50 text-navy text-sm font-bold rounded-xl transition-colors"
              >
                {saving ? <div className="w-4 h-4 border-2 border-navy/30 border-t-navy rounded-full animate-spin" /> : <Check className="w-4 h-4" />}
                {modal === 'create' ? 'Crear' : 'Guardar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
