'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Users, Plus, Pencil, Trash2, X, Check, ShieldCheck, User as UserIcon,
  Power, Crown, Loader2, Clock, Calculator, DollarSign, Shield,
} from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { useUndoRedo } from '@/context/UndoRedoContext';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { MarqueeText } from '@/components/ui/MarqueeText';
import HrPayrollPanel from '@/components/hr/HrPayrollPanel';

interface CustomTaxRule {
  name: string;
  kind: 'EMPLOYEE_DEDUCTION' | 'EMPLOYER_CONTRIBUTION';
  ratePercent: number;
}

interface HrTaxRule {
  id: string;
  name: string;
  kind: 'EMPLOYEE_DEDUCTION' | 'EMPLOYER_CONTRIBUTION';
  ratePercent: string;
  isActive: boolean;
}

interface EmployeeProfileData {
  legajo: string | null;
  cuil: string | null;
  jobCategory: string;
  contractType: 'FULL_TIME' | 'PART_TIME' | 'EVENTUAL' | 'MONOTRIBUTO' | string;
  payType: 'FIXED' | 'HOURLY' | 'MIXED' | string;
  baseSalary: string;
  hourlyRate: string;
  overtimeMultiplier: string;
  commissionPct: string;
  tipWeight: string;
  taxRegime?: 'GENERAL' | 'EXEMPT' | 'CUSTOM' | string;
  customTaxRules?: CustomTaxRule[] | null;
}

interface Employee {
  id: string;
  name: string;
  email: string;
  role: 'ADMIN' | 'EMPLOYEE';
  isActive: boolean;
  isOwner?: boolean;
  permissions?: string[];
  employeeProfile?: EmployeeProfileData | null;
  createdAt: string;
}

const PERMISSIONS_CATALOG: Array<{
  key: string;
  label: string;
  moduleFlag?: 'tables' | 'routes' | 'billing' | 'purchases' | 'appointments' | 'online' | 'hr';
}> = [
  { key: 'void_item',           label: 'Anular ítems / ventas' },
  { key: 'apply_discount',      label: 'Aplicar descuentos' },
  { key: 'manage_cash',         label: 'Abrir / cerrar caja' },
  { key: 'manage_inventory',    label: 'Gestionar inventario' },
  { key: 'manage_orders',       label: 'Pedidos y Hojas de Depósito' },
  { key: 'manage_routes',       label: 'Rutas y entregas',            moduleFlag: 'routes' },
  { key: 'manage_clients',      label: 'Clientes y Cta. Corriente' },
  { key: 'manage_billing',      label: 'Facturación ARCA / Proformas', moduleFlag: 'billing' },
  { key: 'manage_purchases',    label: 'Compras y proveedores',       moduleFlag: 'purchases' },
  { key: 'manage_tables',       label: 'Gestionar mesas y salón',     moduleFlag: 'tables' },
  { key: 'manage_appointments', label: 'Turnos y agenda',             moduleFlag: 'appointments' },
  { key: 'manage_online_store', label: 'Tienda Online / Carta',       moduleFlag: 'online' },
  { key: 'view_reports',        label: 'Ver reportes y finanzas' },
  { key: 'manage_staff',        label: 'Gestionar personal',          moduleFlag: 'hr' },
];

const CONTRACT_LABELS: Record<string, string> = {
  FULL_TIME:   'En blanco (Full-time)',
  PART_TIME:   'Part-time',
  EVENTUAL:    'Eventual',
  MONOTRIBUTO: 'Monotributista',
};

const fmtARS = (n: number | string) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(Number(n) || 0);

const EMPTY_FORM = {
  name: '',
  email: '',
  password: '',
  role: 'EMPLOYEE' as 'ADMIN' | 'EMPLOYEE',
  pin: '',
  permissions: [] as string[],
  jobCategory: 'General',
  contractType: 'FULL_TIME' as 'FULL_TIME' | 'PART_TIME' | 'EVENTUAL' | 'MONOTRIBUTO',
  payType: 'FIXED' as 'FIXED' | 'HOURLY' | 'MIXED',
  baseSalary: '',
  hourlyRate: '',
  overtimeMultiplier: '1.5',
  commissionPct: '0',
  tipWeight: '1',
  taxRegime: 'GENERAL' as 'GENERAL' | 'EXEMPT' | 'CUSTOM',
  customTaxRules: [] as CustomTaxRule[],
};

export default function EmployeesPage() {
  const { user: me, subscription, tenant } = useAuth();
  const { pushAction } = useUndoRedo();
  const disabledMods = new Set(tenant?.disabledModules ?? []);
  const hasHR = Boolean(subscription?.hasHR) && !disabledMods.has('mod:hr_management');
  const isGastro = tenant?.businessProfile === 'GASTRONOMY';

  const visiblePermissions = PERMISSIONS_CATALOG.filter((p) => {
    if (!p.moduleFlag) return true;
    if (p.moduleFlag === 'tables') return Boolean(tenant?.operatesWithTables) && !disabledMods.has('hasTables');
    if (p.moduleFlag === 'routes') return Boolean(subscription?.hasRoutes) && !disabledMods.has('hasRoutes');
    if (p.moduleFlag === 'billing') return Boolean(subscription?.hasBilling) && !disabledMods.has('hasBilling');
    if (p.moduleFlag === 'purchases') return Boolean(subscription?.hasSuppliers) && !disabledMods.has('mod:compras');
    if (p.moduleFlag === 'appointments') return Boolean(subscription?.hasAppointments) && !disabledMods.has('hasAppointments');
    if (p.moduleFlag === 'online') return Boolean(subscription?.hasEcommerce || subscription?.hasMenu) && (!disabledMods.has('hasEcommerce') || !disabledMods.has('hasMenu'));
    if (p.moduleFlag === 'hr') return hasHR;
    return true;
  });

  const [activeTab, setActiveTab] = useState<'team' | 'attendance' | 'payroll'>(() => {
    if (typeof window !== 'undefined') {
      const t = new URLSearchParams(window.location.search).get('tab');
      if (t === 'attendance' || t === 'payroll') return t;
    }
    return 'team';
  });

  useEffect(() => {
    const syncTabFromUrl = () => {
      const t = new URLSearchParams(window.location.search).get('tab');
      if (t === 'attendance' || t === 'payroll') setActiveTab(t);
      else if (t === null || t === 'team') setActiveTab('team');
    };
    const onCustomTab = (e: Event) => {
      const tab = (e as CustomEvent<string>).detail;
      if (tab === 'attendance' || tab === 'payroll' || tab === 'team') {
        setActiveTab(tab);
      }
    };
    window.addEventListener('popstate', syncTabFromUrl);
    window.addEventListener('sm:employees-tab', onCustomTab);
    return () => {
      window.removeEventListener('popstate', syncTabFromUrl);
      window.removeEventListener('sm:employees-tab', onCustomTab);
    };
  }, []);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [generalTaxRules, setGeneralTaxRules] = useState<HrTaxRule[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // ── Modal unificado Crear / Editar Empleado ──────────────────────────────
  const [modal, setModal] = useState<'create' | { id: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Employee | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [newCustomRule, setNewCustomRule] = useState({
    name: '',
    kind: 'EMPLOYEE_DEDUCTION' as 'EMPLOYEE_DEDUCTION' | 'EMPLOYER_CONTRIBUTION',
    ratePercent: '2',
  });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [usersRes, profilesRes, rulesRes] = await Promise.all([
        api.get<Employee[]>('/users'),
        hasHR ? api.get<Employee[]>('/hr/profiles').catch(() => ({ data: [] as Employee[] })) : Promise.resolve({ data: [] as Employee[] }),
        hasHR ? api.get<HrTaxRule[]>('/hr/tax-rules').catch(() => ({ data: [] as HrTaxRule[] })) : Promise.resolve({ data: [] as HrTaxRule[] }),
      ]);

      const profileById = new Map((profilesRes.data ?? []).map((p) => [p.id, p]));
      const merged = (usersRes.data ?? []).map((u) => {
        const hrData = profileById.get(u.id);
        return {
          ...u,
          permissions: hrData?.permissions ?? u.permissions ?? [],
          employeeProfile: hrData?.employeeProfile ?? u.employeeProfile ?? null,
        };
      });
      setEmployees(merged);
      setGeneralTaxRules(Array.isArray(rulesRes.data) ? rulesRes.data : []);
    } catch {
      setError('No se pudieron cargar los empleados.');
    } finally {
      setIsLoading(false);
    }
  }, [hasHR]);

  useEffect(() => {
    load();
  }, [load]);

  const defaultCustomSeed = (): CustomTaxRule[] =>
    generalTaxRules.map((r) => ({
      name: r.name,
      kind: r.kind,
      ratePercent: Number(r.ratePercent),
    }));

  const openCreate = () => {
    setForm({
      ...EMPTY_FORM,
      customTaxRules: defaultCustomSeed(),
    });
    setFormError(null);
    setModal('create');
  };

  const openEdit = (emp: Employee) => {
    const p = emp.employeeProfile;
    const contract = (p?.contractType as typeof EMPTY_FORM.contractType) || 'FULL_TIME';
    const regime =
      (p?.taxRegime as typeof EMPTY_FORM.taxRegime) ||
      (contract === 'MONOTRIBUTO' ? 'EXEMPT' : 'GENERAL');
    const customList = Array.isArray(p?.customTaxRules) && p!.customTaxRules!.length > 0
      ? p!.customTaxRules!
      : defaultCustomSeed();

    setForm({
      name: emp.name,
      email: emp.email,
      password: '',
      role: emp.role,
      pin: '',
      permissions: emp.permissions ?? [],
      jobCategory: p?.jobCategory ?? 'General',
      contractType: contract,
      payType: (p?.payType as typeof EMPTY_FORM.payType) || 'FIXED',
      baseSalary: p?.baseSalary && Number(p.baseSalary) > 0 ? String(Number(p.baseSalary)) : '',
      hourlyRate: p?.hourlyRate && Number(p.hourlyRate) > 0 ? String(Number(p.hourlyRate)) : '',
      overtimeMultiplier: p?.overtimeMultiplier ? String(Number(p.overtimeMultiplier)) : '1.5',
      commissionPct: p?.commissionPct ? String(Number(p.commissionPct)) : '0',
      tipWeight: p?.tipWeight ? String(Number(p.tipWeight)) : '1',
      taxRegime: regime,
      customTaxRules: customList,
    });
    setFormError(null);
    setModal({ id: emp.id });
  };

  const closeModal = () => setModal(null);

  const handleContractChange = (nextContract: typeof EMPTY_FORM.contractType) => {
    setForm((prev) => ({
      ...prev,
      contractType: nextContract,
      // Sugerencia inteligente al cambiar condición: Monotributo -> Exento; En blanco -> Generales
      taxRegime:
        nextContract === 'MONOTRIBUTO'
          ? 'EXEMPT'
          : prev.taxRegime === 'EXEMPT' && nextContract === 'FULL_TIME'
            ? 'GENERAL'
            : prev.taxRegime,
    }));
  };

  const addCustomRuleToForm = () => {
    const name = newCustomRule.name.trim();
    const rate = parseFloat(newCustomRule.ratePercent);
    if (!name || !Number.isFinite(rate) || rate < 0 || rate > 80) {
      toast.error('Ingresá nombre y porcentaje válido (0 a 80%)');
      return;
    }
    setForm((f) => ({
      ...f,
      customTaxRules: [...f.customTaxRules, { name, kind: newCustomRule.kind, ratePercent: rate }],
    }));
    setNewCustomRule({ name: '', kind: 'EMPLOYEE_DEDUCTION', ratePercent: '2' });
  };

  const handleSubmit = async () => {
    setSaving(true);
    setFormError(null);
    try {
      let targetUserId: string | null = null;
      if (modal === 'create') {
        const res = await api.post<{ id: string }>('/users', {
          name:        form.name,
          email:       form.email,
          password:    form.password,
          role:        form.role,
          permissions: form.role === 'EMPLOYEE' ? form.permissions : [],
          ...(form.pin ? { pin: form.pin } : {}),
        });
        targetUserId = res.data?.id ?? null;
      } else if (modal && typeof modal === 'object') {
        targetUserId = modal.id;
        await api.patch(`/users/${modal.id}`, {
          name:        form.name,
          role:        form.role,
          permissions: form.role === 'EMPLOYEE' ? form.permissions : [],
          ...(form.pin ? { pin: form.pin } : {}),
        });
      }

      // Guardar perfil salarial y aportes solo si el comercio tiene activo Control de personal y RRHH
      if (hasHR && targetUserId) {
        await api.put(`/hr/profiles/${targetUserId}`, {
          jobCategory: form.jobCategory.trim() || 'General',
          contractType: form.contractType,
          payType: form.payType,
          baseSalary: Number(form.baseSalary) || 0,
          hourlyRate: Number(form.hourlyRate) || 0,
          overtimeMultiplier: Number(form.overtimeMultiplier) || 1.5,
          commissionPct: Number(form.commissionPct) || 0,
          tipWeight: Number(form.tipWeight) || 1,
          taxRegime: form.taxRegime,
          customTaxRules: form.taxRegime === 'CUSTOM' ? form.customTaxRules : null,
          permissions: form.permissions,
        });
      }

      toast.success(
        modal === 'create'
          ? (hasHR ? 'Empleado creado con su perfil laboral' : 'Empleado creado correctamente')
          : 'Ficha de empleado actualizada',
      );
      closeModal();
      await load();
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

  // Simulador salarial en vivo dentro del modal
  const liveSalaryPreview = useMemo(() => {
    const gross =
      form.payType === 'HOURLY'
        ? (Number(form.hourlyRate) || 0) * 160
        : (Number(form.baseSalary) || 0);

    const activeRules: CustomTaxRule[] =
      form.taxRegime === 'EXEMPT'
        ? []
        : form.taxRegime === 'CUSTOM'
          ? form.customTaxRules
          : generalTaxRules.map((r) => ({ name: r.name, kind: r.kind, ratePercent: Number(r.ratePercent) }));

    const dedPct = activeRules
      .filter((r) => r.kind === 'EMPLOYEE_DEDUCTION')
      .reduce((s, r) => s + Number(r.ratePercent), 0);
    const empPct = activeRules
      .filter((r) => r.kind === 'EMPLOYER_CONTRIBUTION')
      .reduce((s, r) => s + Number(r.ratePercent), 0);

    const dedAmount = Math.round((gross * dedPct) / 100);
    const empAmount = Math.round((gross * empPct) / 100);
    return {
      gross,
      dedPct,
      empPct,
      dedAmount,
      empAmount,
      netPay: Math.max(0, gross - dedAmount),
      employerTotalCost: gross + empAmount,
    };
  }, [form.baseSalary, form.hourlyRate, form.payType, form.taxRegime, form.customTaxRules, generalTaxRules]);

  const ownerUser = employees.find((e) => e.isOwner) ?? employees.find((e) => e.id === me?.id && e.role === 'ADMIN') ?? null;
  const staffList = employees.filter((e) => e.id !== ownerUser?.id);
  const admins = employees.filter((e) => e.role === 'ADMIN').length;
  const activos = staffList.filter((e) => e.isActive).length;

  const generalDedPct = generalTaxRules.filter((r) => r.kind === 'EMPLOYEE_DEDUCTION').reduce((s, r) => s + Number(r.ratePercent), 0);
  const generalEmpPct = generalTaxRules.filter((r) => r.kind === 'EMPLOYER_CONTRIBUTION').reduce((s, r) => s + Number(r.ratePercent), 0);

  return (
    <div className="max-w-6xl mx-auto h-full flex flex-col p-4 sm:p-6 gap-5">
      {/* ── Header minimalista ── */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-ivory flex items-center gap-2">
            <Users className="w-5 h-5 text-gold" />
            {hasHR ? 'Equipo y Nómina' : 'Equipo y Empleados'}
          </h2>
          <p className="text-xs text-ivory/50 mt-0.5">
            {hasHR
              ? 'Personal, salarios, aportes, fichajes y liquidación'
              : 'Cuentas, PIN de acceso y permisos operativos'}
          </p>
        </div>
        <button
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 bg-gold hover:bg-gold-light text-navy text-xs font-bold px-4 py-2 rounded-xl transition-colors"
        >
          <Plus className="w-4 h-4" />
          Nuevo Empleado
        </button>
      </div>

      {/* ── Pestañas minimalistas con línea inferior (3 columnas parejas en mobile) ── */}
      {hasHR && (
        <div className="grid grid-cols-3 sm:flex sm:items-center sm:gap-6 border-b border-ivory/10">
          {([
            { id: 'team',       label: 'Equipo y Sueldos',       icon: Users },
            { id: 'attendance', label: 'Asistencia y Fichajes',  icon: Clock },
            { id: 'payroll',    label: 'Liquidación y Aportes',  icon: Calculator },
          ] as const).map((t) => {
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`relative inline-flex items-center justify-center sm:justify-start gap-1.5 px-1.5 sm:px-0 pb-2.5 text-xs font-bold transition-colors min-w-0 ${
                  active ? 'text-ivory' : 'text-ivory/45 hover:text-ivory/80'
                }`}
              >
                <t.icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-gold' : 'text-ivory/40'}`} />
                <MarqueeText text={t.label} />
                {active && <span className="absolute left-0 right-0 bottom-0 h-[2px] bg-gold" />}
              </button>
            );
          })}
        </div>
      )}

      {/* ══ TAB 1: EQUIPO Y SUELDOS ══════════════════════════════════════════ */}
      {(!hasHR || activeTab === 'team') && (
        <div className="space-y-4">
          {/* Franja única de métricas sin bordes de colores ni cajas de íconos */}
          <div className="rounded-2xl bg-navy-light border border-ivory/10 grid grid-cols-3 divide-x divide-ivory/10">
            <div className="px-4 py-3">
              <p className="text-[11px] text-ivory/45">Empleados</p>
              <p className="text-xl font-extrabold text-ivory tabular-nums mt-0.5">{staffList.length}</p>
            </div>
            <div className="px-4 py-3">
              <p className="text-[11px] text-ivory/45">Activos</p>
              <p className="text-xl font-extrabold text-emerald-400 tabular-nums mt-0.5">{activos}</p>
            </div>
            <div className="px-4 py-3">
              <p className="text-[11px] text-ivory/45">Administradores</p>
              <p className="text-xl font-extrabold text-ivory tabular-nums mt-0.5">{admins}</p>
            </div>
          </div>

          {/* Titular sobrio (sin corona ni badge dorado chillón) */}
          {ownerUser && (
            <div className="bg-navy-light border border-ivory/10 rounded-2xl px-4 py-3 flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-full bg-white/5 border border-ivory/15 flex items-center justify-center text-ivory font-bold text-sm shrink-0">
                  {ownerUser.name.charAt(0).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-bold text-ivory truncate">{ownerUser.name}</span>
                    <span className="px-2 py-0.5 rounded-md bg-white/5 border border-ivory/10 text-ivory/65 text-[10px] font-semibold uppercase tracking-wider">
                      Titular
                    </span>
                  </div>
                  <p className="text-xs text-ivory/45 truncate">{ownerUser.email}</p>
                </div>
              </div>
              {hasHR && (
                <button
                  type="button"
                  onClick={() => openEdit(ownerUser)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/10 text-xs font-medium text-ivory/75 hover:text-ivory transition-colors"
                >
                  <Pencil className="w-3.5 h-3.5" /> Configurar perfil
                </button>
              )}
            </div>
          )}

          {error && (
            <div className="rounded-xl bg-red-500/10 border border-red-500/25 px-4 py-3 text-xs text-red-300">
              {error}
            </div>
          )}

          {/* Lista unificada de empleados + salario + aportes */}
          <div className="bg-navy-light border border-ivory/10 rounded-2xl overflow-hidden">
            {isLoading ? (
              <div className="flex justify-center py-14">
                <Loader2 className="w-6 h-6 text-gold animate-spin" />
              </div>
            ) : staffList.length === 0 ? (
              <div className="py-12 text-center space-y-2">
                <Users className="w-8 h-8 text-ivory/20 mx-auto" />
                <p className="text-sm text-ivory/45">No hay empleados cargados aún</p>
                <button onClick={openCreate} className="text-xs font-bold text-gold hover:underline">
                  Crear primer empleado
                </button>
              </div>
            ) : (
              <>
                {/* Vista tarjetas para mobile (< sm) sin scroll horizontal */}
                <div className="sm:hidden divide-y divide-ivory/10">
                  {staffList.map((emp) => {
                    const p = emp.employeeProfile;
                    const contract = p?.contractType ?? 'FULL_TIME';
                    const salaryText =
                      !p || (Number(p.baseSalary) === 0 && Number(p.hourlyRate) === 0)
                        ? 'Sin definir'
                        : p.payType === 'HOURLY'
                          ? `${fmtARS(p.hourlyRate)} / h`
                          : p.payType === 'MIXED'
                            ? `${fmtARS(p.baseSalary)} + ${fmtARS(p.hourlyRate)}/h`
                            : `${fmtARS(p.baseSalary)} / mes`;

                    return (
                      <div key={emp.id} className="p-4 space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-9 h-9 rounded-full bg-white/5 border border-ivory/10 flex items-center justify-center text-xs font-bold text-ivory/80 shrink-0">
                              {emp.name.charAt(0).toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <p className="font-semibold text-sm text-ivory truncate">{emp.name}</p>
                              <p className="text-xs text-ivory/45 truncate">{emp.email}</p>
                            </div>
                          </div>
                          <span className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            emp.isActive ? 'bg-emerald-500/15 text-emerald-400' : 'bg-red-500/15 text-red-400'
                          }`}>
                            {emp.isActive ? 'Activo' : 'Inactivo'}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                              emp.role === 'ADMIN'
                                ? 'bg-violet-500/15 text-violet-300 border-violet-500/30'
                                : 'bg-white/5 text-ivory/70 border-ivory/15'
                            }`}>
                              {emp.role === 'ADMIN' ? <ShieldCheck className="w-3 h-3" /> : <UserIcon className="w-3 h-3" />}
                              {emp.role === 'ADMIN' ? 'Admin' : 'Empleado'}
                            </span>
                            {hasHR && (
                              <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-sky-500/10 text-sky-300 border border-sky-500/25">
                                {CONTRACT_LABELS[contract] ?? contract}
                              </span>
                            )}
                          </div>
                          {hasHR && (
                            <span className="text-xs font-bold text-gold tabular-nums">{salaryText}</span>
                          )}
                        </div>

                        <div className="flex items-center justify-end gap-2 pt-1.5 border-t border-ivory/10">
                          <button
                            type="button"
                            onClick={() => openEdit(emp)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold text-ivory/80 hover:text-gold bg-white/5 hover:bg-gold/10 border border-ivory/15 transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5" /> Editar
                          </button>
                          {emp.id !== me?.id && (
                            <button
                              type="button"
                              onClick={() => toggleActive(emp)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold text-ivory/75 bg-white/5 hover:bg-white/10 border border-ivory/15 transition-colors"
                            >
                              {emp.isActive ? 'Desactivar' : 'Activar'}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Tabla escritorio (sm+) */}
                <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-ivory/10 text-[11px] uppercase tracking-wide text-ivory/40">
                      <th className="px-4 py-3 text-left">Empleado</th>
                      <th className="px-4 py-3 text-left">Rol y Condición</th>
                      {hasHR && (
                        <>
                          <th className="px-4 py-3 text-right">Salario</th>
                          <th className="px-4 py-3 text-left">Aportes</th>
                        </>
                      )}
                      <th className="px-4 py-3 text-center">Estado</th>
                      <th className="px-4 py-3 text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ivory/5">
                    {staffList.map((emp) => {
                      const p = emp.employeeProfile;
                      const contract = p?.contractType ?? 'FULL_TIME';
                      const regime = p?.taxRegime ?? (contract === 'MONOTRIBUTO' ? 'EXEMPT' : 'GENERAL');
                      const customCount = Array.isArray(p?.customTaxRules) ? p!.customTaxRules!.length : 0;
                      const salaryText =
                        !p || (Number(p.baseSalary) === 0 && Number(p.hourlyRate) === 0)
                          ? 'Sin definir'
                          : p.payType === 'HOURLY'
                            ? `${fmtARS(p.hourlyRate)} / h`
                            : p.payType === 'MIXED'
                              ? `${fmtARS(p.baseSalary)} + ${fmtARS(p.hourlyRate)}/h`
                              : `${fmtARS(p.baseSalary)} / mes`;

                      return (
                        <tr key={emp.id} className="hover:bg-white/[0.02] transition-colors">
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2.5">
                              <div className="w-8 h-8 rounded-full bg-white/5 border border-ivory/10 flex items-center justify-center text-xs font-bold text-ivory/80 shrink-0">
                                {emp.name.charAt(0).toUpperCase()}
                              </div>
                              <div className="min-w-0">
                                <p className="font-semibold text-ivory truncate">{emp.name}</p>
                                <p className="text-[11px] text-ivory/45 truncate">{emp.email}</p>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                                emp.role === 'ADMIN'
                                  ? 'bg-violet-500/15 text-violet-300 border-violet-500/30'
                                  : 'bg-white/5 text-ivory/70 border-ivory/15'
                              }`}>
                                {emp.role === 'ADMIN' ? <ShieldCheck className="w-3 h-3" /> : <UserIcon className="w-3 h-3" />}
                                {emp.role === 'ADMIN' ? 'Admin' : 'Empleado'}
                              </span>
                              {hasHR && (
                                <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-sky-500/10 text-sky-300 border border-sky-500/25">
                                  {CONTRACT_LABELS[contract] ?? contract}
                                </span>
                              )}
                            </div>
                          </td>
                          {hasHR && (
                            <>
                              <td className="px-4 py-3 text-right font-bold text-gold tabular-nums whitespace-nowrap">
                                {salaryText}
                              </td>
                              <td className="px-4 py-3 whitespace-nowrap">
                                {regime === 'EXEMPT' ? (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-white/5 text-ivory/55 border border-ivory/15">
                                    Exento (0%)
                                  </span>
                                ) : regime === 'CUSTOM' ? (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                                    Particulares ({customCount})
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                                    Generales ({generalDedPct.toFixed(0)}% / {generalEmpPct.toFixed(1)}%)
                                  </span>
                                )}
                              </td>
                            </>
                          )}
                          <td className="px-4 py-3 text-center">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              emp.isActive ? 'bg-emerald-500/15 text-emerald-400' : 'bg-red-500/15 text-red-400'
                            }`}>
                              {emp.isActive ? 'Activo' : 'Inactivo'}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                onClick={() => openEdit(emp)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-ivory/75 hover:text-gold bg-white/5 hover:bg-gold/10 border border-ivory/10 hover:border-gold/30 transition-colors"
                              >
                                <Pencil className="w-3.5 h-3.5" /> Editar
                              </button>
                              {emp.id !== me?.id && (
                                <>
                                  <button
                                    onClick={() => toggleActive(emp)}
                                    title={emp.isActive ? 'Desactivar' : 'Activar'}
                                    className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/10 text-ivory/60 hover:text-ivory transition-colors"
                                  >
                                    <Power className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    onClick={() => setDeleteTarget(emp)}
                                    title="Eliminar"
                                    className="p-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 text-red-400 transition-colors"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ══ TAB 2: ASISTENCIA Y FICHAJES ═════════════════════════════════════ */}
      {hasHR && activeTab === 'attendance' && (
        <HrPayrollPanel forcedTab="attendance" />
      )}

      {/* ══ TAB 3: LIQUIDACIÓN Y APORTES ═════════════════════════════════════ */}
      {hasHR && activeTab === 'payroll' && (
        <HrPayrollPanel forcedTab="payroll" onRulesChanged={load} />
      )}

      {/* ── Modal Unificado Crear / Editar Empleado (Acceso + Salario + Aportes) ── */}
      {modal !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className={`bg-navy border border-gold/25 rounded-3xl shadow-2xl w-full ${hasHR ? 'max-w-4xl' : 'max-w-md'} max-h-[90vh] flex flex-col overflow-hidden`}>
            {/* Header */}
            <div className="px-6 py-4 border-b border-ivory/10 flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-base font-bold text-ivory">
                  {modal === 'create' ? 'Nuevo Empleado' : 'Ficha del Empleado'}
                </h3>
                <p className="text-xs text-ivory/45">
                  {hasHR
                    ? 'Configurá credenciales, permisos, salario y régimen de aportes en un solo lugar.'
                    : 'Configurá credenciales y PIN de acceso.'}
                </p>
              </div>
              <button onClick={closeModal} className="p-2 text-ivory/40 hover:text-ivory hover:bg-white/5 rounded-xl transition-colors">
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-6">
              <div className={`grid grid-cols-1 ${hasHR ? 'lg:grid-cols-12 gap-6' : 'gap-4'}`}>
                {/* Columna Izquierda: Acceso y Permisos */}
                <div className={hasHR ? 'lg:col-span-5 space-y-3.5' : 'space-y-3.5'}>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-gold flex items-center gap-1.5">
                    <Shield className="w-3.5 h-3.5" /> Acceso y permisos
                  </p>
                  <div>
                    <label className="block text-xs text-ivory/60 mb-1">Nombre completo *</label>
                    <input
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      placeholder="Juan Pérez"
                      className="w-full bg-white/5 border border-gold/15 focus:border-gold/45 text-ivory placeholder-ivory/25 text-sm rounded-xl px-3.5 py-2 outline-none"
                    />
                  </div>
                  {modal === 'create' && (
                    <>
                      <div>
                        <label className="block text-xs text-ivory/60 mb-1">Email *</label>
                        <input
                          type="email"
                          value={form.email}
                          onChange={(e) => setForm({ ...form, email: e.target.value })}
                          placeholder="juan@comercio.com"
                          className="w-full bg-white/5 border border-gold/15 focus:border-gold/45 text-ivory placeholder-ivory/25 text-sm rounded-xl px-3.5 py-2 outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-ivory/60 mb-1">Contraseña *</label>
                        <input
                          type="password"
                          value={form.password}
                          onChange={(e) => setForm({ ...form, password: e.target.value })}
                          placeholder="Mínimo 6 caracteres"
                          className="w-full bg-white/5 border border-gold/15 focus:border-gold/45 text-ivory placeholder-ivory/25 text-sm rounded-xl px-3.5 py-2 outline-none"
                        />
                      </div>
                    </>
                  )}
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs text-ivory/60 mb-1">Rol</label>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(['EMPLOYEE', 'ADMIN'] as const).map((r) => (
                          <button
                            key={r}
                            type="button"
                            onClick={() => setForm({ ...form, role: r })}
                            className={`py-2 rounded-xl text-xs font-bold border transition-colors ${
                              form.role === r
                                ? 'bg-gold/15 border-gold/45 text-gold'
                                : 'bg-white/5 border-ivory/10 text-ivory/50 hover:text-ivory'
                            }`}
                          >
                            {r === 'ADMIN' ? 'Admin' : 'Empleado'}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs text-ivory/60 mb-1">PIN caja (4 díg.)</label>
                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={4}
                        value={form.pin}
                        onChange={(e) => setForm({ ...form, pin: e.target.value.replace(/\D/g, '').slice(0, 4) })}
                        placeholder="••••"
                        className="w-full bg-white/5 border border-gold/15 focus:border-gold/45 text-ivory placeholder-ivory/25 text-sm rounded-xl px-3 py-2 outline-none tracking-[0.4em] text-center"
                      />
                    </div>
                  </div>

                  {form.role === 'EMPLOYEE' && (
                    <div className="pt-1 space-y-1.5">
                      <label className="block text-xs text-ivory/60">Permisos operativos</label>
                      <div className="flex flex-wrap gap-1.5">
                        {visiblePermissions.map((perm) => {
                          const on = form.permissions.includes(perm.key);
                          return (
                            <button
                              key={perm.key}
                              type="button"
                              onClick={() =>
                                setForm((f) => ({
                                  ...f,
                                  permissions: on
                                    ? f.permissions.filter((k) => k !== perm.key)
                                    : [...f.permissions, perm.key],
                                }))
                              }
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                                on
                                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                                  : 'bg-white/5 border-ivory/10 text-ivory/55 hover:text-ivory'
                              }`}
                            >
                              {on ? '✓ ' : ''}{perm.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Columna Derecha: Condición Laboral, Salario y Aportes */}
                {hasHR && (
                  <div className="lg:col-span-7 space-y-4 lg:border-l lg:border-ivory/10 lg:pl-6">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                      <DollarSign className="w-3.5 h-3.5" /> Condición laboral, Salario y Aportes
                    </p>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs text-ivory/60 mb-1">Condición laboral</label>
                        <CustomSelect
                          value={form.contractType}
                          onChange={(val) => handleContractChange(val as typeof EMPTY_FORM.contractType)}
                          options={[
                            { value: 'FULL_TIME',   label: 'Relación de dependencia (En blanco)' },
                            { value: 'PART_TIME',   label: 'Part-time' },
                            { value: 'MONOTRIBUTO', label: 'Monotributista / Factura' },
                            { value: 'EVENTUAL',    label: 'Eventual / Jornal' },
                          ]}
                          buttonClassName="py-2 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-ivory/60 mb-1">Esquema de pago</label>
                        <CustomSelect
                          value={form.payType}
                          onChange={(val) => setForm({ ...form, payType: val as typeof EMPTY_FORM.payType })}
                          options={[
                            { value: 'FIXED',  label: 'Sueldo fijo mensual' },
                            { value: 'HOURLY', label: 'Por hora trabajada' },
                            { value: 'MIXED',  label: 'Mixto (Fijo + Horas)' },
                          ]}
                          buttonClassName="py-2 text-xs"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {(form.payType === 'FIXED' || form.payType === 'MIXED') && (
                        <div>
                          <label className="block text-xs text-ivory/60 mb-1">Sueldo base bruto ($/mes)</label>
                          <input
                            type="number"
                            min={0}
                            value={form.baseSalary}
                            onChange={(e) => setForm({ ...form, baseSalary: e.target.value })}
                            placeholder="Ej: 900000"
                            className="w-full bg-white/5 border border-gold/20 focus:border-gold text-ivory text-sm font-bold rounded-xl px-3 py-2 outline-none tabular-nums"
                          />
                        </div>
                      )}
                      {(form.payType === 'HOURLY' || form.payType === 'MIXED') && (
                        <div>
                          <label className="block text-xs text-ivory/60 mb-1">Valor hora ($)</label>
                          <input
                            type="number"
                            min={0}
                            value={form.hourlyRate}
                            onChange={(e) => setForm({ ...form, hourlyRate: e.target.value })}
                            placeholder="Ej: 5500"
                            className="w-full bg-white/5 border border-gold/20 focus:border-gold text-ivory text-sm font-bold rounded-xl px-3 py-2 outline-none tabular-nums"
                          />
                        </div>
                      )}
                    </div>

                    {/* Extras variables explicados en lenguaje claro */}
                    <div className="rounded-2xl bg-navy-light/60 border border-ivory/10 p-3.5 space-y-2.5">
                      <p className="text-[11px] font-bold uppercase tracking-wide text-ivory/55">
                        Extras variables (opcional)
                      </p>
                      <div className={`grid grid-cols-1 ${isGastro ? 'sm:grid-cols-2' : ''} gap-3`}>
                        <div>
                          <label className="block text-xs font-semibold text-ivory/80 mb-1">
                            Comisión sobre ventas (%)
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={50}
                            step="0.5"
                            value={form.commissionPct}
                            onChange={(e) => setForm({ ...form, commissionPct: e.target.value })}
                            placeholder="0"
                            className="w-full bg-navy border border-ivory/15 rounded-xl px-3 py-2 text-xs text-ivory tabular-nums outline-none focus:border-gold"
                          />
                          <p className="text-[10px] text-ivory/45 mt-1 leading-snug">
                            Porcentaje extra sobre las ventas que cobra este empleado (ej. 5%). Dejalo en 0 si no cobra comisión.
                          </p>
                        </div>
                        {isGastro && (
                          <div>
                            <label className="block text-xs font-semibold text-ivory/80 mb-1">
                              Participación en propinas
                            </label>
                            <CustomSelect
                              value={form.tipWeight}
                              onChange={(val) => setForm({ ...form, tipWeight: val })}
                              options={[
                                { value: '0',   label: 'No participa del pozo (0)' },
                                { value: '0.5', label: 'Media parte (0.5 · ayudante)' },
                                { value: '1',   label: 'Parte completa (1 · estándar)' },
                                { value: '1.5', label: 'Parte y media (1.5 · encargado)' },
                              ]}
                              buttonClassName="py-2 text-xs bg-navy"
                            />
                            <p className="text-[10px] text-ivory/45 mt-1 leading-snug">
                              Define cuánto le corresponde del pozo total de propinas al calcular la liquidación.
                            </p>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Régimen de aportes: Generales | Exento | Particulares */}
                    <div className="rounded-2xl bg-navy-light border border-ivory/10 p-3.5 space-y-3">
                      <div>
                        <label className="block text-xs font-bold text-ivory">Aportes y retenciones de este empleado</label>
                        <p className="text-[11px] text-ivory/45">
                          Elegí si hereda las reglas generales del comercio, queda exento (0%) o usa aportes particulares.
                        </p>
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        {([
                          { key: 'GENERAL', label: 'Generales', desc: `${generalDedPct.toFixed(0)}% / ${generalEmpPct.toFixed(1)}%` },
                          { key: 'EXEMPT',  label: 'Exento (0%)', desc: 'Monotributo / Neto' },
                          { key: 'CUSTOM',  label: 'Particulares', desc: 'Reglas propias' },
                        ] as const).map((opt) => (
                          <button
                            key={opt.key}
                            type="button"
                            onClick={() =>
                              setForm((f) => ({
                                ...f,
                                taxRegime: opt.key,
                                customTaxRules:
                                  opt.key === 'CUSTOM' && f.customTaxRules.length === 0
                                    ? defaultCustomSeed()
                                    : f.customTaxRules,
                              }))
                            }
                            className={`text-left px-3 py-2 rounded-xl border transition-all ${
                              form.taxRegime === opt.key
                                ? 'bg-gold/15 border-gold text-ivory'
                                : 'bg-navy border-ivory/10 text-ivory/60 hover:text-ivory'
                            }`}
                          >
                            <p className="text-xs font-bold">{opt.label}</p>
                            <p className="text-[10px] text-ivory/50">{opt.desc}</p>
                          </button>
                        ))}
                      </div>

                      {form.taxRegime === 'CUSTOM' && (
                        <div className="space-y-2 pt-2 border-t border-ivory/10">
                          <div className="flex flex-wrap gap-1.5">
                            {form.customTaxRules.map((r, idx) => (
                              <span
                                key={`${r.name}-${idx}`}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/5 border border-ivory/10 text-[11px] text-ivory"
                              >
                                <span className={r.kind === 'EMPLOYEE_DEDUCTION' ? 'text-amber-300' : 'text-purple-300'}>
                                  {r.kind === 'EMPLOYEE_DEDUCTION' ? 'Ret.' : 'Pat.'}
                                </span>
                                <strong>{r.name}</strong> ({r.ratePercent}%)
                                <button
                                  type="button"
                                  onClick={() =>
                                    setForm((f) => ({
                                      ...f,
                                      customTaxRules: f.customTaxRules.filter((_, i) => i !== idx),
                                    }))
                                  }
                                  className="text-red-400 hover:text-red-300"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </span>
                            ))}
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            <input
                              value={newCustomRule.name}
                              onChange={(e) => setNewCustomRule({ ...newCustomRule, name: e.target.value })}
                              placeholder="Ej: Sindicato"
                              className="flex-1 min-w-[110px] bg-navy border border-ivory/15 rounded-lg px-2.5 py-1.5 text-xs text-ivory outline-none focus:border-gold"
                            />
                            <CustomSelect
                              value={newCustomRule.kind}
                              onChange={(v) => setNewCustomRule({ ...newCustomRule, kind: v as any })}
                              className="w-36"
                              buttonClassName="py-1.5 text-xs bg-navy"
                              options={[
                                { value: 'EMPLOYEE_DEDUCTION', label: 'Retención' },
                                { value: 'EMPLOYER_CONTRIBUTION', label: 'Patronal' },
                              ]}
                            />
                            <input
                              type="number"
                              min={0}
                              max={80}
                              step="0.5"
                              value={newCustomRule.ratePercent}
                              onChange={(e) => setNewCustomRule({ ...newCustomRule, ratePercent: e.target.value })}
                              className="w-16 bg-navy border border-ivory/15 rounded-lg px-2 py-1.5 text-xs text-ivory text-right tabular-nums outline-none focus:border-gold"
                            />
                            <button
                              type="button"
                              onClick={addCustomRuleToForm}
                              className="px-2.5 py-1.5 rounded-lg bg-gold/15 hover:bg-gold/25 border border-gold/35 text-xs font-bold text-gold"
                            >
                              + Agregar
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Simulador en vivo */}
                    {liveSalaryPreview.gross > 0 && (
                      <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 px-3.5 py-2.5 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                        <div>
                          <span className="block text-[10px] text-ivory/50">Bruto est.</span>
                          <span className="font-bold text-ivory tabular-nums">{fmtARS(liveSalaryPreview.gross)}</span>
                        </div>
                        <div>
                          <span className="block text-[10px] text-ivory/50">Retenciones ({liveSalaryPreview.dedPct.toFixed(1)}%)</span>
                          <span className="font-bold text-amber-300 tabular-nums">-{fmtARS(liveSalaryPreview.dedAmount)}</span>
                        </div>
                        <div>
                          <span className="block text-[10px] text-ivory/50">Neto en mano</span>
                          <span className="font-extrabold text-emerald-400 tabular-nums">{fmtARS(liveSalaryPreview.netPay)}</span>
                        </div>
                        <div>
                          <span className="block text-[10px] text-ivory/50">Costo empresa (+{liveSalaryPreview.empPct.toFixed(1)}%)</span>
                          <span className="font-bold text-gold tabular-nums">{fmtARS(liveSalaryPreview.employerTotalCost)}</span>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {formError && (
                <p className="mt-4 text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl px-4 py-2">
                  {formError}
                </p>
              )}
            </div>

            {/* Footer */}
            <div className="px-6 py-4 border-t border-ivory/10 flex justify-end gap-2 shrink-0 bg-navy-light/50">
              <button
                onClick={closeModal}
                className="px-4 py-2 text-sm font-medium text-ivory/60 hover:text-ivory bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl transition-colors"
              >
                Cancelar
              </button>
              <button
                onClick={handleSubmit}
                disabled={saving || !form.name.trim() || (modal === 'create' && (!form.email.trim() || !form.password))}
                className="flex items-center justify-center gap-2 px-5 py-2 bg-gold hover:bg-gold-light disabled:opacity-50 text-navy text-sm font-bold rounded-xl transition-colors"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                {modal === 'create' ? 'Crear Empleado' : 'Guardar Ficha'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Confirmación de eliminación ── */}
      {deleteTarget && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="bg-navy-light border border-red-500/30 rounded-2xl shadow-2xl w-full max-w-md p-6 space-y-4">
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
                Eliminar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
