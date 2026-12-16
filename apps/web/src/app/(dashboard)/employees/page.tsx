'use client';

import { useState, useEffect, useCallback } from 'react';
import { Users, Plus, Pencil, Trash2, X, Check, ShieldCheck, User as UserIcon, Power, Crown, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { useUndoRedo } from '@/context/UndoRedoContext';
import HrPayrollPanel from '@/components/hr/HrPayrollPanel';

interface Employee {
  id: string;
  name: string;
  email: string;
  role: 'ADMIN' | 'EMPLOYEE';
  isActive: boolean;
  isOwner?: boolean;
  createdAt: string;
}

const EMPTY_FORM = { name: '', email: '', password: '', role: 'EMPLOYEE' as 'ADMIN' | 'EMPLOYEE', pin: '' };

export default function EmployeesPage() {
  const { user: me, subscription } = useAuth();
  const { pushAction } = useUndoRedo();

  const [employees, setEmployees]   = useState<Employee[]>([]);
  const [isLoading, setIsLoading]   = useState(true);
  const [error, setError]           = useState<string | null>(null);

  // ── Modal ─────────────────────────────────────────────────────────────────
  const [modal, setModal]           = useState<'create' | { id: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Employee | null>(null);
  const [deleting, setDeleting]     = useState(false);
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
      toast.success(emp.isActive ? `${emp.name} desactivado` : `${emp.name} reactivado`);
      load();
    } catch {
      toast.error('Error al cambiar estado.');
    }
  };

  const handleDeleteEmployee = async (emp: Employee) => {
    setDeleting(true);
    try {
      const { data } = await api.delete<{ message?: string }>(`/users/${emp.id}`);
      toast.success(data?.message ?? `Empleado "${emp.name}" eliminado`);
      setDeleteTarget(null);
      setModal(null);
      await load();
      pushAction({
        label: `Eliminar empleado "${emp.name}"`,
        undo: async () => {
          await api.post(`/users/${emp.id}/restore`);
          await load();
        },
        redo: async () => {
          await api.delete(`/users/${emp.id}`);
          await load();
        },
      });
    } catch (err: unknown) {
      toast.error((err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'No se pudo eliminar el empleado');
    } finally {
      setDeleting(false);
    }
  };

  // Separación clara entre Titular/Admin principal y Empleados (#09)
  const ownerUser = employees.find((e) => e.isOwner) ?? employees.find((e) => e.id === me?.id && e.role === 'ADMIN') ?? null;
  const staffList = employees.filter((e) => e.id !== ownerUser?.id);

  const admins    = employees.filter((e) => e.role === 'ADMIN').length;
  const activos   = staffList.filter((e) => e.isActive).length;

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

      {/* ── KPI strip con identidad cromática por métrica ── */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {[
          { label: 'Empleados', value: staffList.length, icon: Users,       cardCls: 'border-2 border-indigo-500/40 border-l-4 border-l-indigo-600', iconCls: 'bg-indigo-600 text-white', labelCls: 'text-indigo-400' },
          { label: 'Activos',   value: activos,          icon: Power,       cardCls: 'border-2 border-emerald-500/40 border-l-4 border-l-emerald-600', iconCls: 'bg-emerald-600 text-white', labelCls: 'text-emerald-400' },
          { label: 'Admins',    value: admins,           icon: ShieldCheck, cardCls: 'border-2 border-violet-500/40 border-l-4 border-l-violet-600', iconCls: 'bg-violet-600 text-white', labelCls: 'text-violet-400' },
        ].map(({ label, value, icon: Icon, cardCls, iconCls, labelCls }) => (
          <div key={label} className={`bg-navy-light rounded-2xl p-4 flex items-center gap-3.5 shadow-sm ${cardCls}`}>
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 shadow-xs ${iconCls}`}>
              <Icon className="w-4 h-4" />
            </div>
            <div>
              <p className="text-xl font-extrabold text-ivory tabular-nums">{value}</p>
              <p className={`text-xs font-bold uppercase tracking-wide ${labelCls}`}>{label}</p>
            </div>
          </div>
        ))}
      </div>

      {/* ── Bloque separado: Titular / Administrador Principal ── */}
      {ownerUser && (
        <div className="bg-navy-light border-2 border-amber-500/45 border-l-4 border-l-amber-500 rounded-2xl p-4 flex items-center gap-3.5 shadow-sm">
          <div className="w-10 h-10 rounded-full bg-amber-500 flex items-center justify-center text-white font-extrabold text-sm flex-shrink-0 shadow-sm">
            {ownerUser.name.charAt(0).toUpperCase()}
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <p className="text-sm font-bold text-ivory">{ownerUser.name}</p>
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-amber-500 text-white">
                Titular / Administrador Principal
              </span>
            </div>
            <p className="text-xs text-ivory/60 mt-0.5">{ownerUser.email}</p>
          </div>
        </div>
      )}

      {/* ── Table (solo empleados reales) ── */}
      <div className="flex-1 bg-navy-light border border-gold/10 rounded-2xl overflow-hidden">
        {isLoading ? (
          <div className="flex items-center justify-center h-48">
            <div className="w-6 h-6 border-2 border-gold/30 border-t-gold rounded-full animate-spin" />
          </div>
        ) : error ? (
          <div className="flex items-center justify-center h-48">
            <p className="text-sm text-red-400">{error}</p>
          </div>
        ) : staffList.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-48 gap-3 text-ivory/35">
            <Users className="w-10 h-10" />
            <p className="text-sm">No hay empleados cargados aún</p>
            <button onClick={openCreate} className="text-xs text-gold hover:underline">Crear primer empleado</button>
          </div>
        ) : (
          <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gold/10">
                {['Empleado', 'PIN', 'Rol', 'Estado', 'Alta', 'Acciones'].map((h) => (
                  <th key={h} className={`px-5 py-3 text-xs font-semibold text-ivory/40 uppercase tracking-wider first:pl-5 ${h === 'Acciones' ? 'text-right' : 'text-left'}`}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gold/5">
              {staffList.map((emp) => (
                <tr key={emp.id} className="hover:bg-white/3 transition-colors group">
                  <td className="px-5 py-3.5">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 bg-indigo-600 rounded-full flex items-center justify-center text-white text-xs font-extrabold flex-shrink-0">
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
                    <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                      emp.role === 'ADMIN'
                        ? 'bg-gold/15 text-gold border-gold/30'
                        : 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                    }`}>
                      {emp.role === 'ADMIN' ? 'Admin' : 'Empleado'}
                    </span>
                  </td>
                  <td className="px-5 py-3.5">
                    <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                      emp.isActive
                        ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40'
                        : 'bg-slate-500/15 text-ivory/60 border-slate-500/35'
                    }`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${emp.isActive ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                      {emp.isActive ? 'Activo' : 'Inactivo'}
                    </span>
                  </td>
                  <td className="px-5 py-3.5 text-xs text-ivory/55">{fmt(emp.createdAt)}</td>
                  <td className="px-5 py-3.5 text-right">
                    <div className="inline-flex items-center justify-end gap-1.5">
                      <button
                        onClick={() => openEdit(emp)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-indigo-300 hover:text-white bg-indigo-500/15 hover:bg-indigo-600 border border-indigo-500/35 transition-colors"
                      >
                        <Pencil className="w-3.5 h-3.5" /> Editar
                      </button>
                      {emp.id !== me?.id && (
                        <>
                          <button
                            onClick={() => toggleActive(emp)}
                            className={`p-1.5 rounded-lg border transition-colors ${emp.isActive ? 'text-ivory/50 hover:text-amber-400 bg-white/5 border-ivory/10' : 'text-ivory/50 hover:text-green-400 bg-white/5 border-ivory/10'}`}
                            title={emp.isActive ? 'Desactivar temporalmente' : 'Reactivar'}
                          >
                            <Power className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => setDeleteTarget(emp)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-red-400/90 hover:text-red-300 bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" /> Eliminar
                          </button>
                        </>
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
                <p className="text-[11px] text-ivory/45 mt-1.5 leading-relaxed">
                  El empleado puede usar este PIN en el <strong className="text-ivory/70">Login (pestaña PIN rápido)</strong> o desde el botón <strong className="text-ivory/70">Cambiar cajero</strong> de la barra superior para tomar turno en el mostrador.
                </p>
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

      {/* ── Confirmación de eliminación de empleado (#09) ── */}
      {deleteTarget && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="bg-navy-light border border-red-500/30 rounded-2xl shadow-2xl w-full max-w-md p-6 space-y-4 animate-scale-in">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-500/15 border border-red-500/30 flex items-center justify-center text-red-400">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-ivory">Eliminar empleado</h3>
                <p className="text-xs text-ivory/50">Revocación inmediata de acceso y resguardo de historial</p>
              </div>
            </div>
            <p className="text-sm text-ivory/75 leading-relaxed">
              ¿Seguro que querés eliminar a <strong className="text-ivory">{deleteTarget.name}</strong> ({deleteTarget.email})?
              <span className="block mt-2 text-xs text-ivory/55 bg-white/5 border border-ivory/10 rounded-xl px-3 py-2">
                Sus credenciales y PIN quedarán revocados de inmediato. Todas las ventas y operaciones que registró permanecerán resguardadas.
              </span>
            </p>
            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="flex-1 py-2.5 text-sm text-ivory/60 hover:text-ivory bg-white/5 border border-white/10 rounded-xl"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => handleDeleteEmployee(deleteTarget)}
                className="flex-1 py-2.5 text-sm font-bold text-white bg-red-600 hover:bg-red-500 disabled:opacity-50 rounded-xl inline-flex items-center justify-center gap-1.5"
              >
                {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                Eliminar empleado
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Panel Avanzado de Personal, RBAC, Asistencia y Nómina */}
      {subscription?.hasHR !== false && <HrPayrollPanel />}
    </div>
  );
}
