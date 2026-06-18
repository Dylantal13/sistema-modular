'use client';

import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { CalendarCheck, Plus, X, Clock, UserRound, Scissors } from 'lucide-react';
import api from '@/lib/api';
import { toast } from 'sonner';

interface Appointment {
  id: string; date: string; status: string; notes: string | null;
  client: { id: string; name: string; phone: string | null } | null;
  service: { id: string; name: string; duration: number; color: string; price: number };
  user: { id: string; name: string } | null;
}

export default function AppointmentsPage() {
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [services, setServices] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ serviceId: '', clientId: '', userId: '', date: '', notes: '' });
  const [dateRange, setDateRange] = useState(() => {
    const d = new Date(); return `${d.toISOString().slice(0, 10)}`;
  });

  const fetchData = async () => {
    try {
      const from = new Date(dateRange); from.setHours(0, 0, 0, 0);
      const to = new Date(dateRange); to.setDate(to.getDate() + 7); to.setHours(23, 59, 59);
      const [appRes, svcRes] = await Promise.all([
        api.get(`/appointments/appointments?from=${from.toISOString()}&to=${to.toISOString()}`),
        api.get('/appointments/services'),
      ]);
      setAppointments(appRes.data); setServices(svcRes.data);
    } catch { toast.error('Error al cargar'); }
    finally { setLoading(false); }
  };

  useEffect(() => { fetchData(); }, [dateRange]);

  const createAppointment = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const svc = services.find(s => s.id === form.serviceId);
      const appDate = new Date(`${dateRange}T${form.date || '09:00'}`);
      await api.post('/appointments/appointments', {
        serviceId: form.serviceId,
        clientId: form.clientId || null,
        userId: form.userId || null,
        date: appDate.toISOString(),
        notes: form.notes || null,
      });
      toast.success('Turno creado');
      setShowForm(false);
      setForm({ serviceId: '', clientId: '', userId: '', date: '', notes: '' });
      fetchData();
    } catch (err: any) { toast.error(err?.response?.data?.error || 'Error'); }
  };

  const updateStatus = async (id: string, status: string) => {
    await api.put(`/appointments/appointments/${id}`, { status });
    fetchData();
    toast.success(`Turno ${status === 'completed' ? 'completado' : status === 'cancelled' ? 'cancelado' : 'confirmado'}`);
  };

  const grouped = appointments.reduce((acc: Record<string, Appointment[]>, a) => {
    const day = new Date(a.date).toISOString().slice(0, 10);
    if (!acc[day]) acc[day] = [];
    acc[day].push(a);
    return acc;
  }, {});

  const STATUS_COLORS: Record<string, string> = {
    pending: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
    confirmed: 'bg-blue-500/20 text-blue-300 border-blue-500/30',
    cancelled: 'bg-red-500/20 text-red-300 border-red-500/30',
    completed: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
  };

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-ivory">Turnos / Agenda</h1>
          <p className="text-sm text-ivory/40">{appointments.length} turnos esta semana</p>
        </div>
        <button onClick={() => setShowForm(true)}
          className="flex items-center gap-2 px-4 py-2 bg-gold/90 hover:bg-gold text-navy font-semibold text-sm rounded-xl">
          <Plus className="w-4 h-4" /> Nuevo turno
        </button>
      </div>

      <div className="flex gap-4 items-center">
        <input type="date" value={dateRange} onChange={e => setDateRange(e.target.value)}
          className="px-3 py-2 bg-navy-light border border-gold/15 rounded-lg text-sm text-ivory" />
      </div>

      {showForm && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="bg-navy-light border border-gold/10 rounded-xl p-5">
          <div className="flex justify-between mb-3">
            <h2 className="text-sm font-semibold text-ivory/80">Nuevo turno</h2>
            <button onClick={() => setShowForm(false)}><X className="w-4 h-4 text-ivory/40" /></button>
          </div>
          <form onSubmit={createAppointment} className="space-y-3">
            <select value={form.serviceId} onChange={e => setForm({ ...form, serviceId: e.target.value })} required
              className="w-full px-3 py-2 bg-navy border border-gold/15 rounded-lg text-sm text-ivory">
              <option value="">Servicio</option>
              {services.map(s => <option key={s.id} value={s.id}>{s.name} ({s.duration}min - ${s.price})</option>)}
            </select>
            <input type="time" value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} required
              className="w-full px-3 py-2 bg-navy border border-gold/15 rounded-lg text-sm text-ivory" />
            <button type="submit" className="w-full px-4 py-2 bg-gold/90 text-navy font-semibold text-sm rounded-lg">Crear</button>
          </form>
        </motion.div>
      )}

      {loading ? (
        <div className="flex justify-center py-20"><div className="w-8 h-8 border-2 border-gold border-t-transparent rounded-full animate-spin" /></div>
      ) : Object.keys(grouped).length === 0 ? (
        <div className="bg-navy-light border border-gold/10 rounded-xl p-8 text-center">
          <CalendarCheck className="w-8 h-8 text-ivory/20 mx-auto mb-2" />
          <p className="text-ivory/30 text-sm">Sin turnos esta semana</p>
        </div>
      ) : (
        <div className="space-y-4">
          {Object.entries(grouped).sort(([a], [b]) => a.localeCompare(b)).map(([day, apps]) => (
            <div key={day}>
              <h3 className="text-sm font-medium text-ivory/50 mb-2">
                {new Date(day + 'T00:00:00').toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' })}
              </h3>
              <div className="space-y-2">
                {apps.map(a => (
                  <div key={a.id} className="bg-navy-light border border-gold/10 rounded-xl p-4 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ backgroundColor: a.service.color + '20' }}>
                        <Scissors className="w-4 h-4" style={{ color: a.service.color }} />
                      </div>
                      <div>
                        <p className="text-sm font-medium text-ivory/80">{a.service.name}</p>
                        <div className="flex items-center gap-3 text-xs text-ivory/30 mt-0.5">
                          <span className="flex items-center gap-1"><Clock className="w-3 h-3" /> {new Date(a.date).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })} · {a.service.duration}min</span>
                          {a.client && <span className="flex items-center gap-1"><UserRound className="w-3 h-3" /> {a.client.name}</span>}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={`px-2 py-0.5 text-xs rounded border ${STATUS_COLORS[a.status]}`}>
                        {a.status === 'pending' ? 'Pendiente' : a.status === 'confirmed' ? 'Confirmado' : a.status === 'completed' ? 'Completado' : 'Cancelado'}
                      </span>
                      {a.status === 'pending' && (
                        <button onClick={() => updateStatus(a.id, 'confirmed')} className="px-2 py-0.5 text-xs bg-blue-500/20 text-blue-300 rounded border border-blue-500/30">Confirmar</button>
                      )}
                      {a.status === 'confirmed' && (
                        <button onClick={() => updateStatus(a.id, 'completed')} className="px-2 py-0.5 text-xs bg-emerald-500/20 text-emerald-300 rounded border border-emerald-500/30">Completar</button>
                      )}
                      {(a.status === 'pending' || a.status === 'confirmed') && (
                        <button onClick={() => updateStatus(a.id, 'cancelled')} className="px-2 py-0.5 text-xs text-ivory/30 hover:text-red-400">Cancelar</button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </motion.div>
  );
}
