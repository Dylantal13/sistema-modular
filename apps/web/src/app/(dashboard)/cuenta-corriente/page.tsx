'use client';

import { useEffect, useState, useCallback } from 'react';
import { motion } from 'framer-motion';
import { CreditCard, DollarSign, Search, ChevronLeft, ChevronRight } from 'lucide-react';
import api from '@/lib/api';
import { toast } from 'sonner';
import { CustomSelect } from '@/components/ui/CustomSelect';

interface Account {
  id: string; limit: number; balance: number; isActive: boolean;
  client: { id: string; name: string; email: string | null; phone: string | null };
}

interface Movement { id: string; type: string; amount: number; description: string | null; saleId: string | null; createdAt: string; }

export default function CreditAccountPage() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Account | null>(null);
  const [movements, setMovements] = useState<Movement[]>([]);
  const [showPayment, setShowPayment] = useState(false);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('CASH');

  const fetchAccounts = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page) });
      if (search) params.set('search', search);
      const { data } = await api.get(`/credit-accounts?${params}`);
      setAccounts(data.accounts); setTotal(data.total);
    } catch { toast.error('Error al cargar cuentas'); }
    finally { setLoading(false); }
  }, [page, search]);

  useEffect(() => { fetchAccounts(); }, [fetchAccounts]);

  const selectAccount = async (acc: Account) => {
    setSelected(acc);
    try {
      const { data } = await api.get(`/credit-accounts/${acc.id}`);
      setMovements(data.movements || []);
    } catch { setMovements([]); }
  };

  const handlePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !paymentAmount) return;
    try {
      await api.post(`/credit-accounts/${selected.client.id}/payment`, { amount: Number(paymentAmount), method: paymentMethod });
      toast.success('Pago registrado');
      setShowPayment(false); setPaymentAmount('');
      fetchAccounts();
      selectAccount(selected);
    } catch (err: any) { toast.error(err?.response?.data?.error || 'Error al registrar pago'); }
  };

  const totalPages = Math.ceil(total / 20);

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-ivory">Cuentas Corrientes</h1>
        <p className="text-sm text-ivory/40">{total} cuentas activas</p>
      </div>

      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ivory/30" />
        <input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }}
          placeholder="Buscar cliente..."
          className="w-full pl-10 pr-4 py-2.5 bg-navy-light border border-gold/15 rounded-xl text-sm text-ivory placeholder:text-ivory/25 focus:outline-none focus:border-gold/50" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-navy-light border border-gold/10 rounded-xl overflow-hidden">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-gold/5">
              <th className="text-left px-5 py-3 text-ivory/40 font-medium text-xs">Cliente</th>
              <th className="text-left px-5 py-3 text-ivory/40 font-medium text-xs">Saldo</th>
              <th className="text-left px-5 py-3 text-ivory/40 font-medium text-xs">Límite</th>
              <th className="text-left px-5 py-3 text-ivory/40 font-medium text-xs">Estado</th>
            </tr></thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={4} className="px-5 py-8 text-center"><div className="w-6 h-6 border-2 border-gold border-t-transparent rounded-full animate-spin mx-auto" /></td></tr>
              ) : accounts.length === 0 ? (
                <tr><td colSpan={4} className="px-5 py-8 text-center text-ivory/30 text-sm">No hay cuentas corrientes</td></tr>
              ) : accounts.map((a) => {
                const balance = Number(a.balance);
                const limit = Number(a.limit);
                const pct = limit > 0 ? Math.min(100, (balance / limit) * 100) : 0;
                return (
                  <tr key={a.id} className={`border-b border-gold/5 hover:bg-white/[2%] cursor-pointer ${selected?.id === a.id ? 'bg-gold/5' : ''}`} onClick={() => selectAccount(a)}>
                    <td className="px-5 py-3"><p className="font-medium text-ivory/80">{a.client.name}</p><p className="text-ivory/30 text-xs">{a.client.email || a.client.phone || '—'}</p></td>
                    <td className="px-5 py-3"><span className={balance > 0 ? 'text-amber-400 font-semibold' : 'text-emerald-400'}>${balance.toLocaleString('es-AR')}</span></td>
                    <td className="px-5 py-3 text-ivory/40">${limit.toLocaleString('es-AR')}</td>
                    <td className="px-5 py-3">
                      <div className="w-20 h-1.5 bg-navy rounded-full overflow-hidden">
                        <div className={`h-full rounded-full ${pct > 80 ? 'bg-red-500' : pct > 50 ? 'bg-amber-500' : 'bg-emerald-500'}`} style={{ width: `${pct}%` }} />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="bg-navy-light border border-gold/10 rounded-xl p-5">
          {selected ? (
            <div className="space-y-4">
              <h2 className="text-sm font-semibold text-ivory/80">{selected.client.name}</h2>
              <div className="text-2xl font-bold text-ivory">${Number(selected.balance).toLocaleString('es-AR')}</div>
              <p className="text-xs text-ivory/40">Límite: ${Number(selected.limit).toLocaleString('es-AR')}</p>
              <button onClick={() => setShowPayment(!showPayment)}
                className="w-full px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white border border-emerald-700 rounded-xl text-sm font-bold shadow-sm transition-colors">
                Registrar pago
              </button>
              {showPayment && (
                <form onSubmit={handlePayment} className="space-y-2">
                  <input type="number" value={paymentAmount} onChange={(e) => setPaymentAmount(e.target.value)} placeholder="Monto"
                    className="w-full px-3 py-2 bg-navy border border-gold/15 rounded-lg text-sm text-ivory" />
                  <CustomSelect
                    value={paymentMethod}
                    onChange={setPaymentMethod}
                    options={[
                      { value: 'CASH', label: 'Efectivo' },
                      { value: 'CARD', label: 'Tarjeta' },
                      { value: 'TRANSFER', label: 'Transferencia' },
                    ]}
                    buttonClassName="!py-2 !px-3 !rounded-lg !bg-navy"
                  />
                  <button type="submit" className="w-full px-4 py-2.5 bg-gold hover:bg-gold-light text-navy font-bold text-sm rounded-xl shadow-sm transition-colors">Confirmar pago</button>
                </form>
              )}
              <div className="space-y-2 mt-4">
                <h3 className="text-xs font-medium text-ivory/40">Últimos movimientos</h3>
                {movements.length === 0 ? (
                  <p className="text-xs text-ivory/20">Sin movimientos</p>
                ) : movements.slice(0, 10).map((m) => (
                  <div key={m.id} className="flex justify-between text-xs">
                    <span className="text-ivory/50">{m.type === 'CHARGE' ? 'Cargo' : 'Pago'} {m.description ? `- ${m.description}` : ''}</span>
                    <span className={m.type === 'CHARGE' ? 'text-red-400' : 'text-emerald-400'}>
                      {m.type === 'CHARGE' ? '+' : '-'}${Number(m.amount).toLocaleString('es-AR')}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <p className="text-sm text-ivory/30 text-center py-8">Seleccioná una cuenta para ver detalles</p>
          )}
        </div>
      </div>
    </motion.div>
  );
}
