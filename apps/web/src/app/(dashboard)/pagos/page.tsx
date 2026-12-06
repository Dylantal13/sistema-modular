'use client';

import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { DollarSign, Link, History } from 'lucide-react';
import api from '@/lib/api';
import { toast } from 'sonner';

const formatCurrency = (v: number) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 0 }).format(v);

export default function PaymentsPage() {
  const [transactions, setTransactions] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [link, setLink] = useState('');

  useEffect(() => {
    api.get('/payments/transactions').then(({ data }) => { setTransactions(data.transactions); setTotal(data.total); })
      .catch(() => toast.error('Error al cargar'))
      .finally(() => setLoading(false));
  }, []);

  const createLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!amount) return;
    try {
      const { data } = await api.post('/payments/create-preference', { amount: Number(amount), description });
      setLink(data.paymentLink);
      setTransactions(prev => [data.transaction, ...prev]);
      toast.success('Link de pago generado');
    } catch (err: any) { toast.error(err?.response?.data?.error || 'Error'); }
  };

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <h1 className="text-xl font-bold text-ivory">Cobranzas</h1>
        <a
          href="/abonos"
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-gold/10 hover:bg-gold/20 border border-gold/25 text-gold text-xs font-semibold transition-colors self-start sm:self-auto"
        >
          <DollarSign className="w-3.5 h-3.5" />
          Ir a Abonos y Cuotas Mensuales →
        </a>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-navy-light border border-gold/10 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-ivory/80 mb-3 flex items-center gap-2"><Link className="w-4 h-4 text-gold" /> Generar link de pago (MercadoPago)</h2>
          <form onSubmit={createLink} className="space-y-3">
            <input type="number" value={amount} onChange={e => setAmount(e.target.value)} placeholder="Monto" required
              className="w-full px-3 py-2 bg-navy border border-gold/15 rounded-lg text-sm text-ivory" />
            <input value={description} onChange={e => setDescription(e.target.value)} placeholder="Descripción (opcional)"
              className="w-full px-3 py-2 bg-navy border border-gold/15 rounded-lg text-sm text-ivory" />
            <button type="submit" className="w-full px-4 py-2 bg-gold/90 text-navy font-semibold text-sm rounded-lg">Generar link</button>
          </form>
          {link && (
            <div className="mt-3 p-3 bg-navy rounded-lg border border-gold/15">
              <p className="text-xs text-ivory/40 mb-1">Link de pago:</p>
              <p className="text-xs text-gold break-all">{link}</p>
            </div>
          )}
        </div>

        <div className="bg-navy-light border border-gold/10 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-ivory/80 mb-3 flex items-center gap-2"><History className="w-4 h-4 text-gold" /> Últimas transacciones</h2>
          {loading ? (
            <div className="flex justify-center py-8"><div className="w-6 h-6 border-2 border-gold border-t-transparent rounded-full animate-spin" /></div>
          ) : transactions.length === 0 ? (
            <p className="text-ivory/30 text-sm text-center py-8">Sin transacciones</p>
          ) : (
            <div className="space-y-2">
              {transactions.slice(0, 10).map(t => (
                <div key={t.id} className="flex justify-between items-center bg-navy rounded-lg p-3">
                  <div>
                    <p className="text-sm text-ivory/60">{formatCurrency(Number(t.amount))}</p>
                    <p className="text-xs text-ivory/30">{t.gateway} · {new Date(t.createdAt).toLocaleDateString('es-AR')}</p>
                  </div>
                  <span className={`px-2 py-0.5 text-xs rounded border ${t.status === 'approved' ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' : t.status === 'pending' ? 'bg-amber-500/20 text-amber-300 border-amber-500/30' : 'bg-slate-500/20 text-slate-400'}`}>
                    {t.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
}
