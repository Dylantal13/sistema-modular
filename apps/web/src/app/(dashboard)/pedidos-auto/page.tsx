'use client';

import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { ShoppingBag, AlertTriangle, Send } from 'lucide-react';
import api from '@/lib/api';
import { toast } from 'sonner';

interface Suggestion {
  productId: string; name: string; sku: string | null; category: string;
  stock: number; minStock: number; dailyAvg: number; suggestedQuantity: number;
  lastCost: number; estimatedCost: number;
}

const formatCurrency = (v: number) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 0 }).format(v);

export default function AutoPurchasePage() {
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [generating, setGenerating] = useState(false);

  useEffect(() => {
    api.get('/auto-purchases/suggestions')
      .then(({ data }) => setSuggestions(data))
      .catch(() => toast.error('Error al cargar sugerencias'))
      .finally(() => setLoading(false));
  }, []);

  const toggle = (id: string) => {
    const next = new Set(selected);
    next.has(id) ? next.delete(id) : next.add(id);
    setSelected(next);
  };

  const toggleAll = () => {
    if (selected.size === suggestions.length) setSelected(new Set());
    else setSelected(new Set(suggestions.map(s => s.productId)));
  };

  const generateOrder = async () => {
    const selectedItems = suggestions.filter(s => selected.has(s.productId));
    if (selectedItems.length === 0) { toast.error('Seleccioná al menos un producto'); return; }
    setGenerating(true);
    try {
      await api.post('/auto-purchases/generate', {
        supplierId: 'placeholder',
        items: selectedItems.map(s => ({ productId: s.productId, quantity: s.suggestedQuantity, unitCost: s.lastCost || 0 })),
      });
      toast.success('Orden generada');
      setSuggestions(prev => prev.filter(s => !selected.has(s.productId)));
      setSelected(new Set());
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Necesitás seleccionar un proveedor válido');
      toast('Nota: Seleccioná un proveedor desde /proveedores y luego generá la orden desde /compras', { duration: 5000 });
    } finally { setGenerating(false); }
  };

  if (loading) return <div className="flex justify-center py-20"><div className="w-8 h-8 border-2 border-gold border-t-transparent rounded-full animate-spin" /></div>;

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-ivory">Pedidos Automáticos</h1>
          <p className="text-sm text-ivory/40">{suggestions.length} productos bajo stock mínimo</p>
        </div>
        {suggestions.length > 0 && (
          <button onClick={generateOrder} disabled={selected.size === 0 || generating}
            className="flex items-center gap-2 px-4 py-2 bg-gold/90 hover:bg-gold text-navy font-semibold text-sm rounded-xl transition-colors disabled:opacity-40">
            <Send className="w-4 h-4" /> {generating ? 'Generando...' : `Generar pedido (${selected.size})`}
          </button>
        )}
      </div>

      {suggestions.length === 0 ? (
        <div className="bg-navy-light border border-gold/10 rounded-xl p-8 text-center">
          <AlertTriangle className="w-8 h-8 text-emerald-400 mx-auto mb-2" />
          <p className="text-ivory/50 text-sm">Todo en orden. No hay productos bajo stock mínimo.</p>
        </div>
      ) : (
        <div className="bg-navy-light border border-gold/10 rounded-xl overflow-hidden">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-gold/5">
              <th className="text-left px-5 py-3 text-ivory/40 text-xs">
                <input type="checkbox" checked={selected.size === suggestions.length} onChange={toggleAll} className="accent-gold" />
              </th>
              <th className="text-left px-5 py-3 text-ivory/40 text-xs">Producto</th>
              <th className="text-left px-5 py-3 text-ivory/40 text-xs">Stock</th>
              <th className="text-left px-5 py-3 text-ivory/40 text-xs">Mínimo</th>
              <th className="text-left px-5 py-3 text-ivory/40 text-xs">Venta diaria</th>
              <th className="text-left px-5 py-3 text-ivory/40 text-xs">Sugerido</th>
              <th className="text-left px-5 py-3 text-ivory/40 text-xs">Costo est.</th>
            </tr></thead>
            <tbody>
              {suggestions.map(s => (
                <tr key={s.productId} className={`border-b border-gold/5 cursor-pointer ${selected.has(s.productId) ? 'bg-gold/5' : ''}`} onClick={() => toggle(s.productId)}>
                  <td className="px-5 py-2"><input type="checkbox" checked={selected.has(s.productId)} readOnly className="accent-gold" /></td>
                  <td className="px-5 py-2"><p className="font-medium text-ivory/80 text-xs">{s.name}</p><p className="text-ivory/30 text-xs">{s.category}</p></td>
                  <td className="px-5 py-2"><span className="text-red-400 font-semibold text-xs">{s.stock}</span></td>
                  <td className="px-5 py-2 text-ivory/40 text-xs">{s.minStock}</td>
                  <td className="px-5 py-2 text-ivory/40 text-xs">{s.dailyAvg} u/día</td>
                  <td className="px-5 py-2 text-gold font-semibold text-xs">{s.suggestedQuantity} u.</td>
                  <td className="px-5 py-2 text-ivory/40 text-xs">{formatCurrency(s.estimatedCost)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </motion.div>
  );
}
