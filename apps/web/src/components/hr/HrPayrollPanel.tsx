'use client';

import { confirmDialog } from '@/components/ui/ConfirmDialog';

import { useState, useEffect, useCallback } from 'react';
import {
  Shield, Clock, Calculator, CheckCircle2, Plus, Trash2,
  LogIn, LogOut, DollarSign, Loader2, Save, CalendarOff, ChevronDown, ChevronUp, SlidersHorizontal,
} from 'lucide-react';
import { toast } from 'sonner';
import { clsx } from 'clsx';
import api from '@/lib/api';
import { CustomDatePicker } from '@/components/ui/CustomDatePicker';
import { CustomSelect } from '@/components/ui/CustomSelect';
import PinClockModal from '@/components/hr/PinClockModal';
import { DecimalInput } from '@/components/ui/DecimalInput';

const PERMISSIONS_CATALOG = [
  { key: 'void_item',           label: 'Anular ítems / ventas' },
  { key: 'apply_discount',      label: 'Aplicar descuentos' },
  { key: 'manage_cash',         label: 'Abrir / cerrar caja' },
  { key: 'manage_inventory',    label: 'Gestionar inventario' },
  { key: 'manage_orders',       label: 'Pedidos y Hojas de Depósito' },
  { key: 'manage_routes',       label: 'Rutas y entregas' },
  { key: 'manage_clients',      label: 'Clientes y Cta. Corriente' },
  { key: 'manage_billing',      label: 'Facturación ARCA / Proformas' },
  { key: 'manage_purchases',    label: 'Compras y proveedores' },
  { key: 'manage_tables',       label: 'Gestionar mesas y salón' },
  { key: 'manage_appointments', label: 'Turnos y agenda' },
  { key: 'manage_online_store', label: 'Tienda Online / Carta' },
  { key: 'view_reports',        label: 'Ver reportes y finanzas' },
  { key: 'manage_staff',        label: 'Gestionar personal' },
];

const fmtARS = (n: number | string) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(Number(n));

interface StaffRow {
  id: string;
  name: string;
  email: string;
  role: string;
  isActive: boolean;
  permissions: string[];
  employeeProfile: {
    legajo: string | null;
    cuil: string | null;
    jobCategory: string;
    contractType: string;
    payType: string;
    baseSalary: string;
    hourlyRate: string;
    overtimeMultiplier: string;
    commissionPct: string;
    tipWeight: string;
  } | null;
  attendanceLogs: Array<{ id: string; clockIn: string }>;
}

interface AttendanceRow {
  id: string;
  userId: string;
  user: { id: string; name: string };
  clockIn: string;
  clockOut: string | null;
  breakMinutes: number;
  regularHours: string;
  overtimeHours: string;
  isDayOff: boolean;
  notes: string | null;
}

interface TaxRuleRow {
  id: string;
  name: string;
  kind: 'EMPLOYEE_DEDUCTION' | 'EMPLOYER_CONTRIBUTION';
  ratePercent: string;
  isActive: boolean;
}

interface PayrollPeriodRow {
  id: string;
  periodLabel: string;
  status: string;
  totalGross: string;
  totalDeductions: string;
  totalEmployer: string;
  totalNet: string;
  expenseId: string | null;
  entries: Array<{
    id: string;
    user: { id: string; name: string };
    regularHours: string;
    overtimeHours: string;
    basePay: string;
    overtimePay: string;
    commissionPay: string;
    tipsPay: string;
    grossPay: string;
    employeeDeductions: string;
    employerTaxes: string;
    netPay: string;
  }>;
}

interface HrPayrollPanelProps {
  forcedTab?: 'attendance' | 'payroll';
  onRulesChanged?: () => void;
}

export default function HrPayrollPanel({ forcedTab, onRulesChanged }: HrPayrollPanelProps = {}) {
  const [internalTab, setInternalTab] = useState<'rbac' | 'attendance' | 'payroll'>(forcedTab ?? 'rbac');
  const tab = forcedTab ?? internalTab;
  const setTab = setInternalTab;
  const [rulesExpanded, setRulesExpanded] = useState(false);
  const [showPinClock, setShowPinClock] = useState(false);
  const [showManualForm, setShowManualForm] = useState(false);
  const [savingManual, setSavingManual] = useState(false);
  const [manualForm, setManualForm] = useState({
    userId: '',
    clockIn: new Date(Date.now() - 8 * 3600000).toISOString().slice(0, 16),
    clockOut: new Date().toISOString().slice(0, 16),
    breakMinutes: '0',
    notes: '',
  });
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRow[]>([]);
  const [taxRules, setTaxRules] = useState<TaxRuleRow[]>([]);
  const [periods, setPeriods] = useState<PayrollPeriodRow[]>([]);
  const [loading, setLoading] = useState(true);

  // Selected user for profile/RBAC editing
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [profileForm, setProfileForm] = useState({
    legajo: '',
    cuil: '',
    jobCategory: 'General',
    contractType: 'FULL_TIME',
    payType: 'FIXED',
    baseSalary: '0',
    hourlyRate: '0',
    overtimeMultiplier: '1.5',
    commissionPct: '0',
    tipWeight: '1',
    permissions: [] as string[],
  });
  const [savingProfile, setSavingProfile] = useState(false);

  // Tax rule form
  const [newRule, setNewRule] = useState({ name: '', kind: 'EMPLOYEE_DEDUCTION' as 'EMPLOYEE_DEDUCTION' | 'EMPLOYER_CONTRIBUTION', ratePercent: '3' });

  // Payroll calc form
  const now = new Date();
  const defaultPeriod = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const firstDay = `${defaultPeriod}-01`;
  const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).toISOString().slice(0, 10);
  const [calcForm, setCalcForm] = useState({ periodLabel: defaultPeriod, startDate: firstDay, endDate: lastDay, tipsPool: '0' });
  const [calculating, setCalculating] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [stRes, atRes, txRes, pyRes] = await Promise.all([
        api.get<StaffRow[]>('/hr/profiles').catch(() => ({ data: [] })),
        api.get<AttendanceRow[]>('/hr/attendance').catch(() => ({ data: [] })),
        api.get<TaxRuleRow[]>('/hr/tax-rules').catch(() => ({ data: [] })),
        api.get<PayrollPeriodRow[]>('/hr/payroll').catch(() => ({ data: [] })),
      ]);
      setStaff(stRes.data ?? []);
      setAttendance(atRes.data ?? []);
      setTaxRules(txRes.data ?? []);
      setPeriods(pyRes.data ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const startEditStaff = (u: StaffRow) => {
    setEditingUserId(u.id);
    setProfileForm({
      legajo: u.employeeProfile?.legajo ?? '',
      cuil: u.employeeProfile?.cuil ?? '',
      jobCategory: u.employeeProfile?.jobCategory ?? 'General',
      contractType: u.employeeProfile?.contractType ?? 'FULL_TIME',
      payType: u.employeeProfile?.payType ?? 'FIXED',
      baseSalary: String(Number(u.employeeProfile?.baseSalary ?? 0)),
      hourlyRate: String(Number(u.employeeProfile?.hourlyRate ?? 0)),
      overtimeMultiplier: String(Number(u.employeeProfile?.overtimeMultiplier ?? 1.5)),
      commissionPct: String(Number(u.employeeProfile?.commissionPct ?? 0)),
      tipWeight: String(Number(u.employeeProfile?.tipWeight ?? 1)),
      permissions: u.permissions ?? [],
    });
  };

  const handleSaveProfile = async () => {
    if (!editingUserId) return;
    setSavingProfile(true);
    try {
      await api.put(`/hr/profiles/${editingUserId}`, {
        legajo: profileForm.legajo || null,
        cuil: profileForm.cuil || null,
        jobCategory: profileForm.jobCategory,
        contractType: profileForm.contractType,
        payType: profileForm.payType,
        baseSalary: Number(profileForm.baseSalary) || 0,
        hourlyRate: Number(profileForm.hourlyRate) || 0,
        overtimeMultiplier: Number(profileForm.overtimeMultiplier) || 1.5,
        commissionPct: Number(profileForm.commissionPct) || 0,
        tipWeight: Number(profileForm.tipWeight) || 1,
        permissions: profileForm.permissions,
      });
      toast.success('Perfil laboral y permisos guardados');
      setEditingUserId(null);
      loadAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al guardar perfil');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleClockIn = async (userId: string, isDayOff = false) => {
    try {
      await api.post('/hr/attendance/clock-in', { userId, isDayOff });
      toast.success(isDayOff ? 'Franco registrado' : 'Entrada registrada');
      loadAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo fichar entrada');
    }
  };

  const handleClockOut = async (logId: string) => {
    const breakStr = prompt('Minutos de descanso a descontar (0 si no hubo):', '0');
    if (breakStr === null) return;
    try {
      await api.post(`/hr/attendance/${logId}/clock-out`, { breakMinutes: Math.max(0, Number(breakStr) || 0) });
      toast.success('Salida registrada y horas calculadas');
      loadAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo fichar salida');
    }
  };

  const handleManualAttendance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualForm.userId || !manualForm.clockIn) {
      toast.error('Elegí empleado y fecha/hora de entrada');
      return;
    }
    setSavingManual(true);
    try {
      await api.post('/hr/attendance/manual', {
        userId: manualForm.userId,
        clockIn: new Date(manualForm.clockIn).toISOString(),
        clockOut: manualForm.clockOut ? new Date(manualForm.clockOut).toISOString() : null,
        breakMinutes: Math.max(0, Number(manualForm.breakMinutes) || 0),
        notes: manualForm.notes.trim() || undefined,
      });
      toast.success('Fichaje manual registrado');
      setShowManualForm(false);
      setManualForm((f) => ({ ...f, notes: '' }));
      loadAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo cargar el fichaje');
    } finally {
      setSavingManual(false);
    }
  };

  const handleAddTaxRule = async () => {
    if (!newRule.name.trim()) return;
    try {
      await api.post('/hr/tax-rules', {
        name: newRule.name.trim(),
        kind: newRule.kind,
        ratePercent: Number(newRule.ratePercent) || 0,
      });
      setNewRule({ name: '', kind: 'EMPLOYEE_DEDUCTION', ratePercent: '3' });
      toast.success('Regla impositiva guardada');
      await loadAll();
      onRulesChanged?.();
    } catch {
      toast.error('Error al guardar regla');
    }
  };

  const handleCalculatePayroll = async () => {
    setCalculating(true);
    try {
      await api.post('/hr/payroll/calculate', {
        periodLabel: calcForm.periodLabel,
        startDate: calcForm.startDate,
        endDate: calcForm.endDate,
        tipsPool: Number(calcForm.tipsPool) || 0,
      });
      toast.success(`Liquidación ${calcForm.periodLabel} calculada`);
      loadAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al calcular liquidación');
    } finally {
      setCalculating(false);
    }
  };

  const handlePayPayroll = async (id: string) => {
    if (!(await confirmDialog({
      title: 'Confirmar pago de nómina',
      message: '¿Confirmar pago y registrar el costo laboral total en Gastos Operativos (Sueldos)?',
      confirmLabel: 'Confirmar pago',
      variant: 'default',
    }))) return;
    try {
      await api.post(`/hr/payroll/${id}/pay`);
      toast.success('Nómina pagada y registrada en Gastos Operativos y Reportes Financieros');
      loadAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al confirmar pago');
    }
  };

  return (
    <div className={forcedTab ? 'space-y-5' : 'space-y-5 mt-8 pt-6 border-t border-ivory/10'}>
      {!forcedTab && (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-ivory">Gestión Avanzada de Personal, Asistencia y Nómina</h3>
          <p className="text-xs text-ivory/50">Permisos granulares (RBAC), fichajes con horas extras y liquidación conectada a Gastos.</p>
        </div>
        <div className="flex gap-1.5 bg-navy-light border border-ivory/10 rounded-xl p-1">
          {([
            { id: 'rbac',       label: 'Perfiles y RBAC',     icon: Shield },
            { id: 'attendance', label: 'Asistencia y Turnos', icon: Clock },
            { id: 'payroll',    label: 'Sueldos e Impuestos', icon: Calculator },
          ] as const).map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={clsx(
                'inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-all',
                tab === t.id ? 'bg-gold text-navy' : 'text-ivory/60 hover:text-ivory',
              )}
            >
              <t.icon className="w-3.5 h-3.5" /> {t.label}
            </button>
          ))}
        </div>
      </div>
      )}

      {loading ? (
        <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-gold" /></div>
      ) : tab === 'rbac' ? (
        <div className="space-y-3">
          {staff.map((u) => (
            <div key={u.id} className="rounded-2xl bg-navy-light border border-ivory/10 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-ivory">{u.name}</span>
                    <span className="px-2 py-0.5 rounded bg-gold/15 text-gold text-[10px] font-bold">{u.role}</span>
                    {u.employeeProfile?.legajo && <span className="text-[11px] font-mono text-ivory/50">Leg. {u.employeeProfile.legajo}</span>}
                  </div>
                  <p className="text-xs text-ivory/50 mt-0.5">
                    {u.employeeProfile
                      ? `${u.employeeProfile.jobCategory} · ${u.employeeProfile.contractType} · Base: ${fmtARS(u.employeeProfile.baseSalary)} · Hora: ${fmtARS(u.employeeProfile.hourlyRate)} · Comisión: ${Number(u.employeeProfile.commissionPct)}%`
                      : 'Sin perfil laboral configurado'}
                  </p>
                </div>
                <button
                  onClick={() => (editingUserId === u.id ? setEditingUserId(null) : startEditStaff(u))}
                  className="px-3.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-gold/25 text-xs font-semibold text-gold"
                >
                  {editingUserId === u.id ? 'Cerrar' : 'Configurar legajo y permisos'}
                </button>
              </div>

              {editingUserId === u.id && (
                <div className="border-t border-ivory/10 pt-4 space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div>
                      <label className="text-ivory/50 block mb-1">Legajo</label>
                      <input value={profileForm.legajo} onChange={(e) => setProfileForm({ ...profileForm, legajo: e.target.value })} className="w-full bg-white/5 border border-ivory/15 rounded-lg px-2.5 py-2 text-ivory" />
                    </div>
                    <div>
                      <label className="text-ivory/50 block mb-1">CUIL</label>
                      <input value={profileForm.cuil} onChange={(e) => setProfileForm({ ...profileForm, cuil: e.target.value })} className="w-full bg-white/5 border border-ivory/15 rounded-lg px-2.5 py-2 text-ivory" />
                    </div>
                    <div>
                      <label className="text-ivory/50 block mb-1">Categoría</label>
                      <input value={profileForm.jobCategory} onChange={(e) => setProfileForm({ ...profileForm, jobCategory: e.target.value })} className="w-full bg-white/5 border border-ivory/15 rounded-lg px-2.5 py-2 text-ivory" />
                    </div>
                    <div>
                      <label className="text-ivory/50 block mb-1">Contratación</label>
                      <CustomSelect
                        value={profileForm.contractType}
                        onChange={(v) => setProfileForm({ ...profileForm, contractType: v })}
                        buttonClassName="py-2 text-xs bg-navy border-ivory/15"
                        options={[
                          { value: 'FULL_TIME', label: 'Tiempo Completo' },
                          { value: 'PART_TIME', label: 'Medio Tiempo' },
                          { value: 'EVENTUAL', label: 'Eventual' },
                          { value: 'MONOTRIBUTO', label: 'Monotributo' },
                        ]}
                      />
                    </div>
                    <div>
                      <label className="text-ivory/50 block mb-1">Modalidad pago</label>
                      <CustomSelect
                        value={profileForm.payType}
                        onChange={(v) => setProfileForm({ ...profileForm, payType: v })}
                        buttonClassName="py-2 text-xs bg-navy border-ivory/15"
                        options={[
                          { value: 'FIXED', label: 'Sueldo Fijo' },
                          { value: 'HOURLY', label: 'Valor Hora' },
                          { value: 'MIXED', label: 'Mixto (Fijo + Hora)' },
                        ]}
                      />
                    </div>
                    <div>
                      <label className="text-ivory/50 block mb-1">Sueldo Fijo ($)</label>
                      <DecimalInput min={0} value={profileForm.baseSalary} onChange={(e) => setProfileForm({ ...profileForm, baseSalary: e.target.value })} className="w-full bg-white/5 border border-ivory/15 rounded-lg px-2.5 py-2 text-ivory" />
                    </div>
                    <div>
                      <label className="text-ivory/50 block mb-1">Valor Hora ($)</label>
                      <DecimalInput min={0} value={profileForm.hourlyRate} onChange={(e) => setProfileForm({ ...profileForm, hourlyRate: e.target.value })} className="w-full bg-white/5 border border-ivory/15 rounded-lg px-2.5 py-2 text-ivory" />
                    </div>
                    <div>
                      <label className="text-ivory/50 block mb-1">Comisión ventas (%)</label>
                      <DecimalInput step="0.5" min={0} max={50} value={profileForm.commissionPct} onChange={(e) => setProfileForm({ ...profileForm, commissionPct: e.target.value })} className="w-full bg-white/5 border border-ivory/15 rounded-lg px-2.5 py-2 text-ivory" />
                    </div>
                  </div>

                  {/* Permisos RBAC granulares */}
                  <div>
                    <p className="text-xs font-bold text-gold mb-2">Permisos granulares (RBAC)</p>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {PERMISSIONS_CATALOG.map((p) => {
                        const checked = profileForm.permissions.includes(p.key);
                        return (
                          <label key={p.key} className="flex items-center gap-2 text-xs text-ivory/80 bg-white/5 rounded-lg px-3 py-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                setProfileForm((f) => ({
                                  ...f,
                                  permissions: e.target.checked
                                    ? [...f.permissions, p.key]
                                    : f.permissions.filter((x) => x !== p.key),
                                }))
                              }
                              className="accent-gold"
                            />
                            {p.label}
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={savingProfile}
                      onClick={handleSaveProfile}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy font-bold text-xs disabled:opacity-50"
                    >
                      <Save className="w-3.5 h-3.5" /> {savingProfile ? 'Guardando...' : 'Guardar Perfil y Permisos'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      ) : tab === 'attendance' ? (
        <div className="space-y-4">
          {/* Barra de acciones de asistencia */}
          <div className="rounded-2xl bg-navy-light border border-ivory/10 p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-ivory">Control de asistencia y fichajes</p>
              <p className="text-xs text-ivory/50">
                Tus empleados pueden fichar solos con su PIN desde el botón <strong className="text-ivory/80">Fichar</strong> en la barra superior, o podés registrar/corregir turnos acá.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowPinClock(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-xs font-bold text-emerald-300 transition-colors"
              >
                <Clock className="w-3.5 h-3.5" /> Abrir Reloj Fichador (PIN)
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowManualForm((v) => !v);
                  if (!manualForm.userId && staff[0]) {
                    setManualForm((f) => ({ ...f, userId: staff[0].id }));
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/5 hover:bg-gold/15 border border-ivory/15 hover:border-gold/35 text-xs font-bold text-ivory/80 hover:text-gold transition-colors"
              >
                <Plus className="w-3.5 h-3.5" /> Cargar fichaje manual
              </button>
            </div>
          </div>

          {/* Formulario de carga / corrección manual */}
          {showManualForm && (
            <form onSubmit={handleManualAttendance} className="rounded-2xl bg-navy-light border border-gold/25 p-4 space-y-3">
              <p className="text-xs font-bold text-gold uppercase tracking-wide">Cargar o corregir fichaje manualmente</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <div>
                  <label className="block text-[11px] text-ivory/60 mb-1">Empleado *</label>
                  <CustomSelect
                    value={manualForm.userId}
                    onChange={(v) => setManualForm((f) => ({ ...f, userId: v }))}
                    options={staff.map((u) => ({ value: u.id, label: u.name }))}
                    buttonClassName="py-2 text-xs bg-navy"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-ivory/60 mb-1">Entrada *</label>
                  <input
                    type="datetime-local"
                    required
                    value={manualForm.clockIn}
                    onChange={(e) => setManualForm((f) => ({ ...f, clockIn: e.target.value }))}
                    className="w-full bg-navy border border-ivory/15 rounded-xl px-3 py-2 text-xs text-ivory outline-none focus:border-gold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-ivory/60 mb-1">Salida (opcional)</label>
                  <input
                    type="datetime-local"
                    value={manualForm.clockOut}
                    onChange={(e) => setManualForm((f) => ({ ...f, clockOut: e.target.value }))}
                    className="w-full bg-navy border border-ivory/15 rounded-xl px-3 py-2 text-xs text-ivory outline-none focus:border-gold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-ivory/60 mb-1">Descanso (min)</label>
                  <input
                    type="number"
                    min={0}
                    max={240}
                    value={manualForm.breakMinutes}
                    onChange={(e) => setManualForm((f) => ({ ...f, breakMinutes: e.target.value }))}
                    className="w-full bg-navy border border-ivory/15 rounded-xl px-3 py-2 text-xs text-ivory tabular-nums outline-none focus:border-gold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-ivory/60 mb-1">Nota (opcional)</label>
                  <input
                    value={manualForm.notes}
                    onChange={(e) => setManualForm((f) => ({ ...f, notes: e.target.value }))}
                    placeholder="Ej: Olvidó marcar salida"
                    className="w-full bg-navy border border-ivory/15 rounded-xl px-3 py-2 text-xs text-ivory outline-none focus:border-gold"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowManualForm(false)}
                  className="px-3 py-1.5 rounded-xl bg-white/5 text-xs font-semibold text-ivory/60 hover:text-ivory"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingManual}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-bold disabled:opacity-50"
                >
                  {savingManual ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  Guardar fichaje
                </button>
              </div>
            </form>
          )}

          {/* Fichaje rápido + estado en vivo por empleado */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {staff.map((u) => {
              const openLog = u.attendanceLogs[0] ?? null;
              const elapsedMin = openLog ? Math.max(0, Math.floor((Date.now() - new Date(openLog.clockIn).getTime()) / 60000)) : 0;
              const elapsedLabel = `${Math.floor(elapsedMin / 60)}h ${elapsedMin % 60}m`;
              const userMonthLogs = attendance.filter((a) => a.userId === u.id && !a.isDayOff);
              const totalReg = userMonthLogs.reduce((s, a) => s + Number(a.regularHours || 0), 0);
              const totalOt = userMonthLogs.reduce((s, a) => s + Number(a.overtimeHours || 0), 0);

              return (
                <div key={u.id} className={`rounded-2xl bg-navy-light border p-4 flex items-center justify-between gap-2 ${openLog ? 'border-emerald-500/35' : 'border-ivory/10'}`}>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className={`w-2 h-2 rounded-full shrink-0 ${openLog ? 'bg-emerald-400 animate-pulse' : 'bg-ivory/25'}`} />
                      <p className="text-sm font-bold text-ivory truncate">{u.name}</p>
                    </div>
                    <p className="text-[11px] text-ivory/55 mt-0.5">
                      {openLog
                        ? `En turno hace ${elapsedLabel} (desde ${new Date(openLog.clockIn).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })})`
                        : 'Fuera de turno'}
                    </p>
                    {(totalReg > 0 || totalOt > 0) && (
                      <p className="text-[10px] text-ivory/40 mt-0.5 tabular-nums">
                        Acumulado: {totalReg.toFixed(1)}h norm.{totalOt > 0 ? ` · ${totalOt.toFixed(1)}h extras` : ''}
                      </p>
                    )}
                  </div>
                  <div className="flex gap-1.5 shrink-0">
                    {openLog ? (
                      <button onClick={() => handleClockOut(openLog.id)} className="px-3 py-1.5 rounded-xl bg-red-500/20 text-red-300 border border-red-500/30 text-xs font-bold inline-flex items-center gap-1">
                        <LogOut className="w-3.5 h-3.5" /> Salida
                      </button>
                    ) : (
                      <>
                        <button onClick={() => handleClockIn(u.id, false)} className="px-3 py-1.5 rounded-xl bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-xs font-bold inline-flex items-center gap-1">
                          <LogIn className="w-3.5 h-3.5" /> Entrada
                        </button>
                        <button onClick={() => handleClockIn(u.id, true)} title="Registrar franco" className="p-1.5 rounded-xl bg-white/5 text-ivory/60 hover:text-ivory">
                          <CalendarOff className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          {showPinClock && <PinClockModal onClose={() => setShowPinClock(false)} onSuccess={loadAll} />}

          {/* Historial de fichajes */}
          <div className="rounded-2xl bg-navy-light border border-ivory/10 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-ivory/10 text-ivory/50 uppercase text-[10px]">
                <tr>
                  <th className="px-4 py-2.5">Empleado</th>
                  <th className="px-4 py-2.5">Entrada</th>
                  <th className="px-4 py-2.5">Salida</th>
                  <th className="px-4 py-2.5 text-right">Descanso</th>
                  <th className="px-4 py-2.5 text-right">Hs Reg.</th>
                  <th className="px-4 py-2.5 text-right">Hs Extras</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ivory/5">
                {attendance.map((a) => (
                  <tr key={a.id}>
                    <td className="px-4 py-2.5 font-semibold text-ivory">{a.user.name} {a.isDayOff && <span className="ml-1 px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 text-[10px]">Franco</span>}</td>
                    <td className="px-4 py-2.5 text-ivory/70">{new Date(a.clockIn).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</td>
                    <td className="px-4 py-2.5 text-ivory/70">{a.clockOut ? new Date(a.clockOut).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }) : <span className="text-emerald-400 font-bold">Activo</span>}</td>
                    <td className="px-4 py-2.5 text-right text-ivory/60">{a.breakMinutes}m</td>
                    <td className="px-4 py-2.5 text-right font-bold text-ivory tabular-nums">{Number(a.regularHours).toFixed(2)}h</td>
                    <td className="px-4 py-2.5 text-right font-bold text-gold tabular-nums">{Number(a.overtimeHours).toFixed(2)}h</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Reglas generales colapsables (para mantener limpia la pantalla de liquidación) */}
          <div className="rounded-2xl bg-navy-light border border-ivory/10 overflow-hidden">
            <button
              type="button"
              onClick={() => setRulesExpanded((v) => !v)}
              className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-white/[0.02] transition-colors text-left"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <SlidersHorizontal className="w-4 h-4 text-gold shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-ivory">
                    Reglas generales de aportes y cargas sociales ({taxRules.length})
                  </p>
                  <p className="text-[11px] text-ivory/45 truncate">
                    Aplican a empleados con régimen &quot;Generales&quot;. Retenciones: {taxRules.filter((r) => r.kind === 'EMPLOYEE_DEDUCTION').reduce((s, r) => s + Number(r.ratePercent), 0).toFixed(1)}% · Patronales: {taxRules.filter((r) => r.kind === 'EMPLOYER_CONTRIBUTION').reduce((s, r) => s + Number(r.ratePercent), 0).toFixed(1)}%
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-gold shrink-0">
                {rulesExpanded ? 'Ocultar' : 'Configurar'}
                {rulesExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </span>
            </button>
            {rulesExpanded && (
              <div className="px-4 pb-4 pt-2 border-t border-ivory/10 space-y-3">
                <div className="flex flex-wrap gap-2">
                  {taxRules.map((r) => (
                    <span key={r.id} className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white/5 border border-ivory/10 text-xs text-ivory">
                      <span className={r.kind === 'EMPLOYEE_DEDUCTION' ? 'text-amber-300' : 'text-purple-300'}>
                        {r.kind === 'EMPLOYEE_DEDUCTION' ? 'Retención' : 'Patronal'}
                      </span>
                      <strong>{r.name}</strong> ({Number(r.ratePercent)}%)
                      <button
                        type="button"
                        onClick={async () => {
                          await api.delete(`/hr/tax-rules/${r.id}`);
                          await loadAll();
                          onRulesChanged?.();
                        }}
                        className="text-red-400 hover:text-red-300"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  <input value={newRule.name} onChange={(e) => setNewRule({ ...newRule, name: e.target.value })} placeholder="Nombre (ej: Sindicato)" className="bg-white/5 border border-ivory/15 rounded-xl px-3 py-1.5 text-xs text-ivory" />
                  <CustomSelect
                    value={newRule.kind}
                    onChange={(v) => setNewRule({ ...newRule, kind: v as 'EMPLOYEE_DEDUCTION' | 'EMPLOYER_CONTRIBUTION' })}
                    className="w-48"
                    buttonClassName="py-1.5 text-xs bg-navy border-ivory/15"
                    options={[
                      { value: 'EMPLOYEE_DEDUCTION', label: 'Retención empleado' },
                      { value: 'EMPLOYER_CONTRIBUTION', label: 'Contribución patronal' },
                    ]}
                  />
                  <DecimalInput step="0.1" min={0} max={80} value={newRule.ratePercent} onChange={(e) => setNewRule({ ...newRule, ratePercent: e.target.value })} className="w-20 bg-white/5 border border-ivory/15 rounded-xl px-3 py-1.5 text-xs text-ivory" />
                  <button type="button" onClick={handleAddTaxRule} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-gold">
                    <Plus className="w-3.5 h-3.5" /> Agregar regla
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Calculador de liquidación */}
          <div className="rounded-2xl bg-navy-light border border-gold/20 p-4 flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-[11px] text-ivory/50 mb-1">Período</label>
              <input value={calcForm.periodLabel} onChange={(e) => setCalcForm({ ...calcForm, periodLabel: e.target.value })} className="w-28 bg-white/5 border border-ivory/15 rounded-xl px-3 py-2 text-xs text-ivory font-mono" />
            </div>
            <div>
              <label className="block text-[11px] text-ivory/50 mb-1">Desde</label>
              <CustomDatePicker
                value={calcForm.startDate}
                onChange={(v) => setCalcForm({ ...calcForm, startDate: v })}
                className="w-36"
              />
            </div>
            <div>
              <label className="block text-[11px] text-ivory/50 mb-1">Hasta</label>
              <CustomDatePicker
                value={calcForm.endDate}
                onChange={(v) => setCalcForm({ ...calcForm, endDate: v })}
                className="w-36"
              />
            </div>
            <div>
              <label className="block text-[11px] text-ivory/50 mb-1">Pozo propinas ($)</label>
              <input type="number" min={0} value={calcForm.tipsPool} onChange={(e) => setCalcForm({ ...calcForm, tipsPool: e.target.value })} className="w-28 bg-white/5 border border-ivory/15 rounded-xl px-3 py-2 text-xs text-ivory" />
            </div>
            <button
              type="button"
              disabled={calculating}
              onClick={handleCalculatePayroll}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy font-extrabold text-xs disabled:opacity-50"
            >
              {calculating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Calculator className="w-3.5 h-3.5" />}
              Calcular Liquidación
            </button>
          </div>

          {/* Lista de liquidaciones */}
          {periods.map((p) => (
            <div key={p.id} className="rounded-2xl bg-navy-light border border-ivory/10 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="text-sm font-extrabold text-ivory font-mono">Período {p.periodLabel}</span>
                  <span className={clsx('ml-2 px-2 py-0.5 rounded text-[10px] font-bold', p.status === 'PAID' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300')}>
                    {p.status === 'PAID' ? 'PAGADO · En Gastos' : 'BORRADOR'}
                  </span>
                  <p className="text-xs text-ivory/55 mt-1">
                    Bruto: <strong>{fmtARS(p.totalGross)}</strong> · Retenciones: <strong>{fmtARS(p.totalDeductions)}</strong> · Contrib. Patronales: <strong>{fmtARS(p.totalEmployer)}</strong> · Neto a pagar: <strong className="text-gold">{fmtARS(p.totalNet)}</strong>
                  </p>
                </div>
                {p.status !== 'PAID' && (
                  <button
                    onClick={() => handlePayPayroll(p.id)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs"
                  >
                    <DollarSign className="w-3.5 h-3.5" /> Confirmar Pago y Enviar a Gastos
                  </button>
                )}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-ivory/10 text-ivory/45 text-[10px] uppercase">
                    <tr>
                      <th className="py-2 pr-3">Empleado</th>
                      <th className="py-2 px-2 text-right">Base + Extras</th>
                      <th className="py-2 px-2 text-right">Comis. + Prop.</th>
                      <th className="py-2 px-2 text-right">Bruto</th>
                      <th className="py-2 px-2 text-right">Retenciones</th>
                      <th className="py-2 px-2 text-right">Patronal</th>
                      <th className="py-2 pl-2 text-right">Neto</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ivory/5 tabular-nums">
                    {p.entries.map((e) => (
                      <tr key={e.id}>
                        <td className="py-2 pr-3 font-semibold text-ivory">{e.user.name}</td>
                        <td className="py-2 px-2 text-right text-ivory/75">{fmtARS(Number(e.basePay) + Number(e.overtimePay))}</td>
                        <td className="py-2 px-2 text-right text-ivory/75">{fmtARS(Number(e.commissionPay) + Number(e.tipsPay))}</td>
                        <td className="py-2 px-2 text-right font-bold text-ivory">{fmtARS(e.grossPay)}</td>
                        <td className="py-2 px-2 text-right text-amber-300">-{fmtARS(e.employeeDeductions)}</td>
                        <td className="py-2 px-2 text-right text-purple-300">{fmtARS(e.employerTaxes)}</td>
                        <td className="py-2 pl-2 text-right font-extrabold text-gold">{fmtARS(e.netPay)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
