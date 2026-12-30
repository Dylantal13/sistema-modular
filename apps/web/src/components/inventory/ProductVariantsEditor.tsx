'use client';

import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { DecimalInput } from '@/components/ui/DecimalInput';

export interface VariantDraft {
  id?: string;
  name: string;
  attributes?: Record<string, string> | null;
  sku: string;
  barcode: string;
  price: string;
  stock: string;
}

interface Props {
  enabled: boolean;
  variants: VariantDraft[];
  basePrice: string;
  onChange: (enabled: boolean, variants: VariantDraft[]) => void;
}

export default function ProductVariantsEditor({ enabled, variants, basePrice, onChange }: Props) {
  const [attr1Name, setAttr1Name] = useState('Talle');
  const [attr1Vals, setAttr1Vals] = useState('');
  const [attr2Name, setAttr2Name] = useState('Color');
  const [attr2Vals, setAttr2Vals] = useState('');

  const handleGenerate = () => {
    const l1 = attr1Vals.split(',').map((s) => s.trim()).filter(Boolean);
    const l2 = attr2Vals.split(',').map((s) => s.trim()).filter(Boolean);
    if (l1.length === 0) {
      toast.error('Ingresá valores separados por coma (ej: S, M, L)');
      return;
    }
    const existing = new Set(variants.map((v) => v.name.toLowerCase()));
    const next: VariantDraft[] = [...variants];
    const k1 = attr1Name.trim() || 'Opción';
    const k2 = attr2Name.trim() || 'Color';

    if (l2.length > 0) {
      for (const a of l1) {
        for (const b of l2) {
          const name = `${a} / ${b}`;
          if (!existing.has(name.toLowerCase())) {
            existing.add(name.toLowerCase());
            next.push({ name, attributes: { [k1]: a, [k2]: b }, sku: '', barcode: '', price: '', stock: '0' });
          }
        }
      }
    } else {
      for (const a of l1) {
        if (!existing.has(a.toLowerCase())) {
          existing.add(a.toLowerCase());
          next.push({ name: a, attributes: { [k1]: a }, sku: '', barcode: '', price: '', stock: '0' });
        }
      }
    }
    onChange(true, next);
    setAttr1Vals('');
    setAttr2Vals('');
  };

  const addEmpty = () => {
    onChange(true, [...variants, { name: '', attributes: null, sku: '', barcode: '', price: '', stock: '0' }]);
  };

  const updateRow = (idx: number, patch: Partial<VariantDraft>) => {
    onChange(enabled, variants.map((v, i) => (i === idx ? { ...v, ...patch } : v)));
  };

  const removeRow = (idx: number) => {
    const next = variants.filter((_, i) => i !== idx);
    onChange(next.length > 0 ? enabled : false, next);
  };

  const totalStock = variants.reduce((acc, v) => acc + (parseInt(v.stock) || 0), 0);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3 py-1">
        <div>
          <p className="text-xs font-semibold text-ivory">Variantes con stock propio</p>
          <p className="text-[11px] text-ivory/45">Ideal para talles, colores, aromas o medidas. El stock total se calcula solo.</p>
        </div>
        <button
          type="button"
          onClick={() => onChange(!enabled, variants)}
          className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
            enabled ? 'bg-gold' : 'bg-white/15'
          }`}
        >
          <span className={`inline-block h-3.5 w-3.5 rounded-full bg-navy transition-transform ${
            enabled ? 'translate-x-4.5' : 'translate-x-1'
          }`} />
        </button>
      </div>

      {enabled && (
        <>
          {/* Generador rápido de matriz */}
          <div className="rounded-xl bg-white/[0.02] border border-ivory/10 p-3 space-y-2">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <input
                value={attr1Name}
                onChange={(e) => setAttr1Name(e.target.value)}
                placeholder="Atributo 1"
                className="sm:col-span-2 bg-navy-light border border-ivory/15 rounded-lg px-2.5 py-1.5 text-xs text-ivory outline-none focus:border-gold/50"
              />
              <input
                value={attr1Vals}
                onChange={(e) => setAttr1Vals(e.target.value)}
                placeholder="Valores (ej: S, M, L, XL)"
                className="sm:col-span-4 bg-navy-light border border-ivory/15 rounded-lg px-2.5 py-1.5 text-xs text-ivory placeholder-ivory/30 outline-none focus:border-gold/50"
              />
              <input
                value={attr2Name}
                onChange={(e) => setAttr2Name(e.target.value)}
                placeholder="Atributo 2"
                className="sm:col-span-2 bg-navy-light border border-ivory/15 rounded-lg px-2.5 py-1.5 text-xs text-ivory outline-none focus:border-gold/50"
              />
              <input
                value={attr2Vals}
                onChange={(e) => setAttr2Vals(e.target.value)}
                placeholder="Opc. (ej: Negro, Blanco)"
                className="sm:col-span-4 bg-navy-light border border-ivory/15 rounded-lg px-2.5 py-1.5 text-xs text-ivory placeholder-ivory/30 outline-none focus:border-gold/50"
              />
            </div>
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={addEmpty}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-ivory/60 hover:text-ivory"
              >
                <Plus className="w-3 h-3" /> Agregar fila manual
              </button>
              <button
                type="button"
                onClick={handleGenerate}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-gold/15 hover:bg-gold/25 border border-gold/30 text-[11px] font-semibold text-gold transition-colors"
              >
                <Plus className="w-3 h-3" /> Generar combinaciones
              </button>
            </div>
          </div>

          {/* Tabla compacta */}
          {variants.length > 0 ? (
            <div className="rounded-xl border border-ivory/10 overflow-hidden">
              <div className="overflow-x-auto max-h-56 overflow-y-auto">
                <table className="w-full text-xs">
                  <thead className="bg-white/[0.03] text-[10px] uppercase tracking-wide text-ivory/45 sticky top-0">
                    <tr>
                      <th className="text-left px-2.5 py-2 font-medium">Variante</th>
                      <th className="text-left px-2 py-2 font-medium">SKU</th>
                      <th className="text-left px-2 py-2 font-medium">Cód. barras</th>
                      <th className="text-right px-2 py-2 font-medium">Precio (opc.)</th>
                      <th className="text-right px-2 py-2 font-medium w-20">Stock</th>
                      <th className="w-8" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ivory/10">
                    {variants.map((v, idx) => (
                      <tr key={v.id || idx} className="hover:bg-white/[0.02]">
                        <td className="px-2 py-1.5">
                          <input
                            value={v.name}
                            onChange={(e) => updateRow(idx, { name: e.target.value })}
                            placeholder="Ej: M / Negro"
                            className="w-full bg-transparent border border-transparent focus:border-ivory/20 rounded px-1.5 py-1 text-xs text-ivory outline-none"
                          />
                        </td>
                        <td className="px-1.5 py-1.5">
                          <input
                            value={v.sku}
                            onChange={(e) => updateRow(idx, { sku: e.target.value })}
                            placeholder="—"
                            className="w-24 bg-transparent border border-transparent focus:border-ivory/20 rounded px-1.5 py-1 text-xs text-ivory/75 outline-none"
                          />
                        </td>
                        <td className="px-1.5 py-1.5">
                          <input
                            value={v.barcode}
                            onChange={(e) => updateRow(idx, { barcode: e.target.value })}
                            placeholder="EAN..."
                            className="w-28 bg-transparent border border-transparent focus:border-ivory/20 rounded px-1.5 py-1 text-xs font-mono text-ivory/75 outline-none"
                          />
                        </td>
                        <td className="px-1.5 py-1.5">
                          <DecimalInput
                            min={0}
                            step="any"
                            value={v.price}
                            onChange={(e) => updateRow(idx, { price: e.target.value })}
                            placeholder={basePrice || 'Base'}
                            className="w-24 text-right bg-transparent border border-transparent focus:border-ivory/20 rounded px-1.5 py-1 text-xs tabular-nums text-ivory outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                          />
                        </td>
                        <td className="px-1.5 py-1.5">
                          <input
                            type="number"
                            min={0}
                            value={v.stock}
                            onChange={(e) => updateRow(idx, { stock: e.target.value })}
                            className="w-16 text-right bg-navy-light border border-ivory/15 focus:border-gold/50 rounded px-1.5 py-1 text-xs tabular-nums text-ivory outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                          />
                        </td>
                        <td className="pr-2 py-1.5 text-right">
                          <button
                            type="button"
                            onClick={() => removeRow(idx)}
                            className="p-1 text-ivory/35 hover:text-red-400 rounded"
                            title="Quitar variante"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="px-3 py-1.5 bg-white/[0.02] border-t border-ivory/10 flex items-center justify-between text-[11px] text-ivory/50">
                <span>{variants.length} variante{variants.length === 1 ? '' : 's'}</span>
                <span className="tabular-nums font-medium text-ivory/80">Stock total: {totalStock} u.</span>
              </div>
            </div>
          ) : (
            <p className="text-[11px] text-ivory/40 text-center py-3">
              Generá combinaciones arriba o agregá una fila manual.
            </p>
          )}
        </>
      )}
    </div>
  );
}
