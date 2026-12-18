'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import {
  Bell, Plus, Trash2, Mail, MessageCircle, AlertTriangle, Package,
  ChefHat, CalendarClock, CreditCard, Wallet, ShieldAlert, BarChart3,
  Clock, Send, CheckCircle2, ArrowRight, RefreshCw, Loader2,
} from 'lucide-react';
import api from '@/lib/api';
import { toast } from 'sonner';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { ACTION_BTN } from '@/lib/color-system';

type EventKey =
  | 'low_stock'
  | 'recipe_stock_low'
  | 'new_online_order'
  | 'expiring_batches'
  | 'payment_due'
  | 'cash_unclosed'
  | 'cash_diff'
  | 'cash_drawer_open'
  | 'daily_summary';

interface EventMeta {
  key: EventKey;
  label: string;
  desc: string;
  badge: string;
  icon: typeof Bell;
  tone: string;
}

const EVENT_CATALOG: EventMeta[] = [
  {
    key: 'low_stock',
    label: 'Stock bajo en productos / insumos',
    desc: 'Avisa cuando un artículo alcanza o cae por debajo de su stock mínimo.',
    badge: 'Stock',
    icon: Package,
    tone: 'text-amber-400 bg-amber-500/15 border-amber-500/30',
  },
  {
    key: 'recipe_stock_low',
    label: 'Insumo de receta agotado o en negativo',
    desc: 'Alerta cuando una venta descuenta ingredientes por debajo de cero.',
    badge: 'Recetas',
    icon: ChefHat,
    tone: 'text-orange-400 bg-orange-500/15 border-orange-500/30',
  },
  {
    key: 'new_online_order',
    label: 'Nuevo pedido desde Carta Digital QR',
    desc: 'Notifica al instante cada vez que entra un pedido online o de mesa.',
    badge: 'Carta QR',
    icon: Bell,
    tone: 'text-indigo-400 bg-indigo-500/15 border-indigo-500/30',
  },
  {
    key: 'expiring_batches',
    label: 'Lotes próximos a vencer',
    desc: 'Avisa antes de que caduquen lotes cargados en Vencimientos.',
    badge: 'Lotes',
    icon: CalendarClock,
    tone: 'text-rose-400 bg-rose-500/15 border-rose-500/30',
  },
  {
    key: 'payment_due',
    label: 'Abono o cuota vencida / por vencer',
    desc: 'Recordatorio de cobranzas pendientes de clientes con abono o cuenta corriente.',
    badge: 'Cobros',
    icon: CreditCard,
    tone: 'text-violet-400 bg-violet-500/15 border-violet-500/30',
  },
  {
    key: 'cash_unclosed',
    label: 'Caja abierta sin cerrar',
    desc: 'Detecta turnos de caja que quedaron abiertos fuera del horario del local.',
    badge: 'Caja',
    icon: Clock,
    tone: 'text-sky-400 bg-sky-500/15 border-sky-500/30',
  },
  {
    key: 'cash_diff',
    label: 'Diferencia en arqueo de caja',
    desc: 'Notifica si un cierre de caja registra faltante o sobrante de efectivo.',
    badge: 'Auditoría',
    icon: Wallet,
    tone: 'text-rose-400 bg-rose-500/15 border-rose-500/30',
  },
  {
    key: 'cash_drawer_open',
    label: 'Apertura manual de cajón de dinero',
    desc: 'Avisa por seguridad cuando se abre el cajón ESC/POS sin una venta asociada.',
    badge: 'Seguridad',
    icon: ShieldAlert,
    tone: 'text-emerald-400 bg-emerald-500/15 border-emerald-500/30',
  },
  {
    key: 'daily_summary',
    label: 'Resumen diario de ventas y caja',
    desc: 'Envía el balance consolidado del día al finalizar la jornada.',
    badge: 'Resumen',
    icon: BarChart3,
    tone: 'text-gold bg-gold/15 border-gold/30',
  },
];

const EVENT_MAP = Object.fromEntries(EVENT_CATALOG.map((e) => [e.key, e])) as Record<string, EventMeta>;

export default function NotificationsPage() {
  const [rules, setRules] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [alerts, setAlerts] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [tab, setTab] = useState<'rules' | 'alerts' | 'logs'>('rules');
  const [form, setForm] = useState<{
    event: EventKey;
    channel: 'email' | 'whatsapp';
    recipientEmail: string;
    recipientPhone: string;
  }>({
    event: 'low_stock',
    channel: 'email',
    recipientEmail: '',
    recipientPhone: '',
  });

  const loadAll = async (isManual = false) => {
    if (isManual) setRefreshing(true);
    try {
      const [rulesRes, logsRes, alertsRes] = await Promise.all([
        api.get('/notifications/rules'),
        api.get('/notifications/logs'),
        api.get('/notifications/alerts'),
      ]);
      setRules(Array.isArray(rulesRes.data) ? rulesRes.data : []);
      setLogs(Array.isArray(logsRes.data) ? logsRes.data : []);
      setAlerts(alertsRes.data);
    } catch {
      toast.error('Error al cargar notificaciones');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const createRule = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { data } = await api.post('/notifications/rules', form);
      setRules((prev) => [data, ...prev]);
      setForm((prev) => ({ ...prev, recipientEmail: '', recipientPhone: '' }));
      toast.success('Regla de notificación creada');
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'No se pudo crear la regla');
    } finally {
      setSaving(false);
    }
  };

  const toggleRule = async (rule: any) => {
    const next = !rule.isActive;
    setRules((prev) => prev.map((r) => (r.id === rule.id ? { ...r, isActive: next } : r)));
    try {
      await api.patch(`/notifications/rules/${rule.id}`, { isActive: next });
      toast.success(next ? 'Regla activada' : 'Regla pausada');
    } catch {
      setRules((prev) => prev.map((r) => (r.id === rule.id ? { ...r, isActive: !next } : r)));
      toast.error('No se pudo actualizar la regla');
    }
  };

  const testRule = async (rule: any) => {
    setTestingId(rule.id);
    try {
      await api.post('/notifications/send', { event: rule.event, ruleId: rule.id });
      toast.success('Envío de prueba registrado en el historial');
      const { data } = await api.get('/notifications/logs');
      setLogs(Array.isArray(data) ? data : []);
    } catch {
      toast.error('No se pudo ejecutar la prueba');
    } finally {
      setTestingId(null);
    }
  };

  const deleteRule = async (id: string) => {
    try {
      await api.delete(`/notifications/rules/${id}`);
      setRules((prev) => prev.filter((r) => r.id !== id));
      toast.success('Regla eliminada');
    } catch {
      toast.error('Error al eliminar la regla');
    }
  };

  const totalLiveAlerts = useMemo(() => {
    if (!alerts) return 0;
    const oldOpenRegisters = (alerts.openRegisters?.items ?? []).filter((r: any) => r.hoursOpen >= 12).length;
    return (
      (alerts.lowStock?.count ?? 0) +
      (alerts.expiringSoon?.count ?? 0) +
      (alerts.pendingOrders?.count ?? 0) +
      oldOpenRegisters
    );
  }, [alerts]);

  const activeRulesCount = rules.filter((r) => r.isActive !== false).length;
  const selectedEventMeta = EVENT_MAP[form.event] ?? EVENT_CATALOG[0];

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="w-7 h-7 text-gold animate-spin" />
      </div>
    );
  }

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-5 w-full">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-xl font-bold text-ivory flex items-center gap-2">
            <Bell className="w-5 h-5 text-gold" />
            Notificaciones y Alertas
          </h1>
          <p className="text-xs text-ivory/50 mt-0.5">
            Configurá avisos automáticos por Email o WhatsApp y monitoreá alertas operativas en vivo.
          </p>
        </div>
        <button
          type="button"
          onClick={() => loadAll(true)}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-navy-light border border-ivory/15 hover:border-gold/35 text-xs font-semibold text-ivory/75 hover:text-gold transition-colors disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          Actualizar
        </button>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-navy-light border border-indigo-500/25 rounded-2xl p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-ivory/45">Reglas activas</p>
          <p className="text-2xl font-extrabold text-ivory tabular-nums mt-1">
            {activeRulesCount} <span className="text-xs font-medium text-ivory/40">/ {rules.length}</span>
          </p>
        </div>
        <div className={`bg-navy-light border rounded-2xl p-4 ${totalLiveAlerts > 0 ? 'border-amber-500/40' : 'border-emerald-500/25'}`}>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-ivory/45">Alertas en vivo</p>
          <p className={`text-2xl font-extrabold tabular-nums mt-1 ${totalLiveAlerts > 0 ? 'text-amber-400' : 'text-emerald-400'}`}>
            {totalLiveAlerts}
          </p>
        </div>
        <div className="bg-navy-light border border-sky-500/25 rounded-2xl p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-ivory/45">Envíos registrados</p>
          <p className="text-2xl font-extrabold text-ivory tabular-nums mt-1">{logs.length}</p>
        </div>
        <div className="bg-navy-light border border-emerald-500/25 rounded-2xl p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-ivory/45">Canales disponibles</p>
          <div className="flex items-center gap-2 mt-2">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-500/15 border border-sky-500/30 text-sky-300 text-[11px] font-semibold">
              <Mail className="w-3 h-3" /> Email
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[11px] font-semibold">
              <MessageCircle className="w-3 h-3" /> WhatsApp
            </span>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 flex-wrap">
        {([
          { key: 'rules', label: 'Reglas automáticas', count: rules.length },
          { key: 'alerts', label: 'Alertas en vivo', count: totalLiveAlerts },
          { key: 'logs', label: 'Historial de envíos', count: logs.length },
        ] as const).map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold border transition-all ${
              tab === t.key
                ? 'bg-indigo-600 text-white border-indigo-700 shadow-sm shadow-indigo-600/20'
                : 'bg-navy-light text-ivory/75 border-ivory/15 hover:border-indigo-500/45 hover:text-ivory'
            }`}
          >
            {t.label}
            <span className={`px-1.5 py-0.5 rounded-full text-[10px] tabular-nums ${
              tab === t.key ? 'bg-white/20 text-white' : 'bg-white/5 text-ivory/50'
            }`}>
              {t.count}
            </span>
          </button>
        ))}
      </div>

      {/* TAB 1: REGLAS */}
      {tab === 'rules' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Formulario Nueva Regla */}
          <div className="xl:col-span-5 bg-navy-light border border-gold/15 rounded-2xl p-5 space-y-4">
            <div>
              <h2 className="text-sm font-bold text-ivory">Crear regla de notificación</h2>
              <p className="text-[11px] text-ivory/45 mt-0.5">
                Elegí qué evento querés monitorear y por qué canal recibir el aviso.
              </p>
            </div>

            <form onSubmit={createRule} className="space-y-3.5">
              <div>
                <label className="block text-[11px] font-semibold text-ivory/65 uppercase tracking-wide mb-1.5">
                  Evento disparador
                </label>
                <CustomSelect
                  value={form.event}
                  onChange={(val) => setForm((f) => ({ ...f, event: val as EventKey }))}
                  searchable
                  options={EVENT_CATALOG.map((ev) => ({
                    value: ev.key,
                    label: ev.label,
                    sublabel: ev.desc,
                    badge: ev.badge,
                  }))}
                />
                <p className="text-[11px] text-ivory/45 mt-1.5 leading-relaxed">
                  {selectedEventMeta.desc}
                </p>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-ivory/65 uppercase tracking-wide mb-1.5">
                  Canal de envío
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, channel: 'email' }))}
                    className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs font-bold border transition-all ${
                      form.channel === 'email'
                        ? 'bg-sky-500/15 border-sky-500/45 text-sky-300'
                        : 'bg-navy border-ivory/15 text-ivory/60 hover:text-ivory'
                    }`}
                  >
                    <Mail className="w-4 h-4" /> Email
                  </button>
                  <button
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, channel: 'whatsapp' }))}
                    className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs font-bold border transition-all ${
                      form.channel === 'whatsapp'
                        ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300'
                        : 'bg-navy border-ivory/15 text-ivory/60 hover:text-ivory'
                    }`}
                  >
                    <MessageCircle className="w-4 h-4" /> WhatsApp
                  </button>
                </div>
              </div>

              {form.channel === 'email' ? (
                <div>
                  <label className="block text-[11px] font-semibold text-ivory/65 uppercase tracking-wide mb-1.5">
                    Email destino *
                  </label>
                  <input
                    value={form.recipientEmail}
                    onChange={(e) => setForm((f) => ({ ...f, recipientEmail: e.target.value }))}
                    placeholder="ej: administracion@tunegocio.com"
                    type="email"
                    required
                    className="w-full px-3.5 py-2.5 bg-navy border border-ivory/15 focus:border-gold rounded-xl text-sm text-ivory placeholder-ivory/25 outline-none transition-colors"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-[11px] font-semibold text-ivory/65 uppercase tracking-wide mb-1.5">
                    WhatsApp destino *
                  </label>
                  <input
                    value={form.recipientPhone}
                    onChange={(e) => setForm((f) => ({ ...f, recipientPhone: e.target.value }))}
                    placeholder="Ej: 5491155551234"
                    type="tel"
                    required
                    className="w-full px-3.5 py-2.5 bg-navy border border-ivory/15 focus:border-gold rounded-xl text-sm text-ivory placeholder-ivory/25 outline-none transition-colors"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={saving}
                className={`w-full px-4 py-2.5 font-bold text-sm rounded-xl flex items-center justify-center gap-2 transition-colors disabled:opacity-50 ${ACTION_BTN.primary}`}
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                Crear regla
              </button>
            </form>
          </div>

          {/* Lista de Reglas configuradas */}
          <div className="xl:col-span-7 space-y-2.5">
            {rules.length === 0 ? (
              <div className="bg-navy-light border border-ivory/10 rounded-2xl p-10 text-center space-y-2">
                <Bell className="w-8 h-8 text-ivory/25 mx-auto" />
                <p className="text-sm font-semibold text-ivory/70">Todavía no tenés reglas configuradas</p>
                <p className="text-xs text-ivory/40">
                  Creá tu primera regla a la izquierda para recibir avisos automáticos de stock, pedidos o caja.
                </p>
              </div>
            ) : (
              rules.map((r) => {
                const meta = EVENT_MAP[r.event];
                const Icon = meta?.icon ?? Bell;
                const isActive = r.isActive !== false;
                return (
                  <div
                    key={r.id}
                    className={`bg-navy-light border rounded-2xl p-4 flex items-center justify-between gap-3 transition-all ${
                      isActive ? 'border-ivory/15' : 'border-ivory/5 opacity-60'
                    }`}
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${meta?.tone ?? 'text-gold bg-gold/15 border-gold/30'}`}>
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-sm font-bold text-ivory truncate">
                            {meta?.label ?? r.event}
                          </p>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            r.channel === 'whatsapp'
                              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                              : 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                          }`}>
                            {r.channel === 'whatsapp' ? 'WhatsApp' : 'Email'}
                          </span>
                        </div>
                        <p className="text-xs text-ivory/50 truncate mt-0.5">
                          Destino: <span className="text-ivory/75 font-medium">{r.recipientEmail || r.recipientPhone || 'Sin destino'}</span>
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => testRule(r)}
                        disabled={testingId === r.id}
                        title="Registrar envío de prueba"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-gold/15 border border-ivory/10 hover:border-gold/35 text-[11px] font-semibold text-ivory/75 hover:text-gold transition-colors disabled:opacity-50"
                      >
                        {testingId === r.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Send className="w-3 h-3" />}
                        Probar
                      </button>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={isActive}
                        onClick={() => toggleRule(r)}
                        title={isActive ? 'Pausar regla' : 'Activar regla'}
                        className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                          isActive ? 'bg-emerald-500' : 'bg-white/15'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                            isActive ? 'translate-x-4.5' : 'translate-x-0.5'
                          }`}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteRule(r.id)}
                        title="Eliminar regla"
                        className="p-1.5 rounded-lg text-ivory/35 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* TAB 2: ALERTAS EN VIVO */}
      {tab === 'alerts' && alerts && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Stock bajo */}
          <div className={`bg-navy-light rounded-2xl p-5 border ${
            alerts.lowStock.count > 0 ? 'border-amber-500/40' : 'border-emerald-500/30'
          }`}>
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2.5">
                <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                  alerts.lowStock.count > 0 ? 'bg-amber-500/15 text-amber-400' : 'bg-emerald-500/15 text-emerald-400'
                }`}>
                  {alerts.lowStock.count > 0 ? <AlertTriangle className="w-5 h-5" /> : <CheckCircle2 className="w-5 h-5" />}
                </div>
                <div>
                  <h3 className="text-sm font-bold text-ivory">Stock bajo</h3>
                  <p className="text-xs text-ivory/50">{alerts.lowStock.count} artículos por debajo del mínimo</p>
                </div>
              </div>
              <Link href="/inventory" className="text-xs font-semibold text-gold hover:underline inline-flex items-center gap-1">
                Ir a Inventario <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
            {alerts.lowStock.items.length > 0 ? (
              <div className="space-y-1.5 max-h-56 overflow-y-auto">
                {alerts.lowStock.items.map((p: any) => (
                  <div key={p.id} className="flex justify-between items-center text-xs bg-rose-500/10 border border-rose-500/25 rounded-xl px-3 py-2">
                    <span className="text-ivory font-semibold truncate">{p.name}</span>
                    <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold tabular-nums shrink-0">
                      {p.stock} / mín {p.minStock}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-emerald-400/80">Todo el stock está por encima del mínimo configurado.</p>
            )}
          </div>

          {/* Lotes próximos a vencer */}
          <div className={`bg-navy-light rounded-2xl p-5 border ${
            (alerts.expiringSoon?.count ?? 0) > 0 ? 'border-rose-500/40' : 'border-emerald-500/30'
          }`}>
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2.5">
                <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                  (alerts.expiringSoon?.count ?? 0) > 0 ? 'bg-rose-500/15 text-rose-400' : 'bg-emerald-500/15 text-emerald-400'
                }`}>
                  <CalendarClock className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-ivory">Vencimientos (próximos 7 días)</h3>
                  <p className="text-xs text-ivory/50">{alerts.expiringSoon?.count ?? 0} lotes con alerta activa</p>
                </div>
              </div>
              <Link href="/expiry" className="text-xs font-semibold text-gold hover:underline inline-flex items-center gap-1">
                Ver Vencimientos <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
            {(alerts.expiringSoon?.items?.length ?? 0) > 0 ? (
              <div className="space-y-1.5 max-h-56 overflow-y-auto">
                {alerts.expiringSoon.items.map((item: any) => (
                  <div key={item.id} className="flex justify-between items-center text-xs bg-amber-500/10 border border-amber-500/25 rounded-xl px-3 py-2">
                    <span className="text-ivory font-semibold truncate">{item.productName}</span>
                    <span className="text-amber-300 font-bold tabular-nums shrink-0">
                      Vence {new Date(item.expiryDate).toLocaleDateString('es-AR')}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-emerald-400/80">Sin lotes próximos a vencer esta semana.</p>
            )}
          </div>

          {/* Pedidos online pendientes */}
          <div className={`bg-navy-light rounded-2xl p-5 border ${
            (alerts.pendingOrders?.count ?? 0) > 0 ? 'border-indigo-500/40' : 'border-ivory/15'
          }`}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-indigo-500/15 text-indigo-400 flex items-center justify-center">
                  <Bell className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-ivory">Pedidos pendientes en Carta QR</h3>
                  <p className="text-xs text-ivory/50">
                    {alerts.pendingOrders?.count ?? 0} pedidos esperando aceptación
                  </p>
                </div>
              </div>
              <Link href="/pedidos" className="text-xs font-semibold text-gold hover:underline inline-flex items-center gap-1">
                Abrir Pedidos <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>

          {/* Cajas abiertas */}
          <div className="bg-navy-light rounded-2xl p-5 border border-ivory/15">
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-sky-500/15 text-sky-400 flex items-center justify-center">
                  <Wallet className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-ivory">Cajas abiertas ahora</h3>
                  <p className="text-xs text-ivory/50">{alerts.openRegisters?.count ?? 0} cajas en curso</p>
                </div>
              </div>
              <Link href="/caja" className="text-xs font-semibold text-gold hover:underline inline-flex items-center gap-1">
                Ir a Caja <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
            {(alerts.openRegisters?.items?.length ?? 0) > 0 ? (
              <div className="space-y-1.5">
                {alerts.openRegisters.items.map((reg: any) => (
                  <div key={reg.id} className="flex items-center justify-between text-xs bg-white/5 border border-ivory/10 rounded-xl px-3 py-2">
                    <span className="font-semibold text-ivory">{reg.terminalName}</span>
                    <span className={`font-bold tabular-nums ${reg.hoursOpen >= 12 ? 'text-amber-400' : 'text-ivory/60'}`}>
                      Abierta hace {reg.hoursOpen}h
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-ivory/45">No hay cajas abiertas en este momento.</p>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: HISTORIAL */}
      {tab === 'logs' && (
        <div className="bg-navy-light border border-gold/15 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-ivory/10">
                  <th className="text-left px-5 py-3 text-ivory/45 text-xs uppercase tracking-wide">Evento</th>
                  <th className="text-left px-5 py-3 text-ivory/45 text-xs uppercase tracking-wide">Canal</th>
                  <th className="text-left px-5 py-3 text-ivory/45 text-xs uppercase tracking-wide">Estado</th>
                  <th className="text-right px-5 py-3 text-ivory/45 text-xs uppercase tracking-wide">Fecha y hora</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ivory/5">
                {logs.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-5 py-10 text-center text-ivory/35 text-sm">
                      Todavía no hay notificaciones enviadas.
                    </td>
                  </tr>
                ) : (
                  logs.map((l) => {
                    const meta = EVENT_MAP[l.event];
                    return (
                      <tr key={l.id} className="hover:bg-white/[0.02] transition-colors">
                        <td className="px-5 py-3 text-ivory font-medium text-xs">
                          {meta?.label ?? l.event}
                        </td>
                        <td className="px-5 py-3">
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                            l.channel === 'whatsapp'
                              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                              : 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                          }`}>
                            {l.channel === 'whatsapp' ? <MessageCircle className="w-3 h-3" /> : <Mail className="w-3 h-3" />}
                            {l.channel === 'whatsapp' ? 'WhatsApp' : 'Email'}
                          </span>
                        </td>
                        <td className="px-5 py-3">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 text-[11px] font-bold">
                            <CheckCircle2 className="w-3 h-3" /> Enviado
                          </span>
                        </td>
                        <td className="px-5 py-3 text-right text-ivory/50 text-xs tabular-nums">
                          {new Date(l.sentAt).toLocaleString('es-AR')}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </motion.div>
  );
}
