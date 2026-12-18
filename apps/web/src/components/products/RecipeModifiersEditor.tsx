'use client';

import { useState, useEffect } from 'react';
import { Plus, Trash2, ChefHat, SlidersHorizontal, Loader2, Save } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';

export interface ModifierOption {
  id: string;
  name: string;
  priceDelta: number;
}

export interface ModifierGroup {
  id: string;
  name: string;
  required: boolean;
  multiSelect: boolean;
  options: ModifierOption[];
}

interface IngredientOption {
  id: string;
  name: string;
  costPrice?: string | null;
  price: string;
  stock: number;
  unit?: string;
  isInternalSupply?: boolean;
}

interface RecipeRow {
  ingredientId: string;
  quantity: string;
  unit: string;
}

interface RecipeModifiersEditorProps {
  productId?: string | null;
  salePrice: number;
  modifiersEnabled: boolean;
  recipesEnabled: boolean;
  modifierGroups: ModifierGroup[];
  onChangeModifiers: (groups: ModifierGroup[]) => void;
}

const fmtARS = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);

export default function RecipeModifiersEditor({
  productId,
  salePrice,
  modifiersEnabled,
  recipesEnabled,
  modifierGroups,
  onChangeModifiers,
}: RecipeModifiersEditorProps) {
  const [newGroupName, setNewGroupName] = useState('');
  const [ingredientsCatalog, setIngredientsCatalog] = useState<IngredientOption[]>([]);
  const [recipeRows, setRecipeRows] = useState<RecipeRow[]>([]);
  const [loadingRecipe, setLoadingRecipe] = useState(false);
  const [savingRecipe, setSavingRecipe] = useState(false);

  useEffect(() => {
    if (!recipesEnabled) return;
    api
      .get<IngredientOption[] | { data: IngredientOption[] }>('/products?limit=200')
      .then((r) => {
        const list = Array.isArray(r.data) ? r.data : (Array.isArray(r.data?.data) ? r.data.data : []);
        setIngredientsCatalog(list.filter((p) => p.id !== productId));
      })
      .catch(() => {});
  }, [recipesEnabled, productId]);

  useEffect(() => {
    if (!recipesEnabled || !productId) {
      setRecipeRows([]);
      return;
    }
    setLoadingRecipe(true);
    api
      .get<{ ingredients: Array<{ ingredientId: string; quantity: number; unit: string }> }>(`/products/${productId}/recipe`)
      .then((r) => {
        setRecipeRows(
          (r.data.ingredients ?? []).map((i) => ({
            ingredientId: i.ingredientId,
            quantity: String(i.quantity),
            unit: i.unit || 'u',
          })),
        );
      })
      .catch(() => setRecipeRows([]))
      .finally(() => setLoadingRecipe(false));
  }, [recipesEnabled, productId]);

  if (!modifiersEnabled && !recipesEnabled) return null;

  const addGroup = () => {
    const clean = newGroupName.trim();
    if (!clean) return;
    onChangeModifiers([
      ...modifierGroups,
      {
        id: `grp_${Date.now()}`,
        name: clean,
        required: false,
        multiSelect: true,
        options: [{ id: `opt_${Date.now()}`, name: '', priceDelta: 0 }],
      },
    ]);
    setNewGroupName('');
  };

  const updateGroup = (idx: number, patch: Partial<ModifierGroup>) => {
    onChangeModifiers(modifierGroups.map((g, i) => (i === idx ? { ...g, ...patch } : g)));
  };

  const removeGroup = (idx: number) => {
    onChangeModifiers(modifierGroups.filter((_, i) => i !== idx));
  };

  const recipeCost = recipeRows.reduce((sum, row) => {
    const ref = ingredientsCatalog.find((c) => c.id === row.ingredientId);
    const qty = parseFloat(row.quantity) || 0;
    const unitCost = Number(ref?.costPrice ?? ref?.price ?? 0);
    return sum + qty * unitCost;
  }, 0);
  const marginAmount = salePrice - recipeCost;
  const marginPct = salePrice > 0 ? Math.round((marginAmount / salePrice) * 1000) / 10 : 0;

  const handleSaveRecipe = async () => {
    if (!productId) return;
    setSavingRecipe(true);
    try {
      const cleanRows = recipeRows
        .filter((r) => r.ingredientId && (parseFloat(r.quantity) || 0) > 0)
        .map((r) => ({
          ingredientId: r.ingredientId,
          quantity: parseFloat(r.quantity),
          unit: r.unit || 'u',
        }));
      await api.put(`/products/${productId}/recipe`, { ingredients: cleanRows });
      toast.success('Receta / escandallo guardado y costo actualizado');
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo guardar la receta');
    } finally {
      setSavingRecipe(false);
    }
  };

  return (
    <div className="space-y-4 pt-2">
      {/* MODIFICADORES / ADICIONALES CON PRECIO */}
      {modifiersEnabled && (
        <div className="rounded-2xl bg-white/[0.03] border border-ivory/10 p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-ivory flex items-center gap-1.5">
              <SlidersHorizontal className="w-3.5 h-3.5 text-violet-400" />
              Adicionales y modificadores con precio
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <input
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addGroup(); } }}
              placeholder="Ej: Guarnición, Extras, Tamaño..."
              className="flex-1 bg-white/5 border border-ivory/15 rounded-lg px-2.5 py-1.5 text-xs text-ivory outline-none focus:border-gold"
            />
            <button
              type="button"
              onClick={addGroup}
              className="px-2.5 py-1.5 rounded-lg bg-gold/15 hover:bg-gold/25 border border-gold/30 text-xs font-bold text-gold"
            >
              + Grupo
            </button>
          </div>

          {modifierGroups.map((grp, gIdx) => (
            <div key={grp.id} className="rounded-xl bg-navy/60 border border-ivory/10 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <input
                  value={grp.name}
                  onChange={(e) => updateGroup(gIdx, { name: e.target.value })}
                  className="bg-transparent text-xs font-bold text-ivory outline-none flex-1"
                />
                <label className="inline-flex items-center gap-1 text-[10px] text-ivory/65 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={grp.required}
                    onChange={(e) => updateGroup(gIdx, { required: e.target.checked })}
                    className="accent-gold"
                  />
                  Oblig.
                </label>
                <label className="inline-flex items-center gap-1 text-[10px] text-ivory/65 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={grp.multiSelect}
                    onChange={(e) => updateGroup(gIdx, { multiSelect: e.target.checked })}
                    className="accent-gold"
                  />
                  Múltiple
                </label>
                <button type="button" onClick={() => removeGroup(gIdx)} className="text-red-400 hover:text-red-300">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="space-y-1.5">
                {grp.options.map((opt, oIdx) => (
                  <div key={opt.id} className="flex items-center gap-1.5">
                    <input
                      value={opt.name}
                      onChange={(e) => {
                        const nextOpts = grp.options.map((o, i) => (i === oIdx ? { ...o, name: e.target.value } : o));
                        updateGroup(gIdx, { options: nextOpts });
                      }}
                      placeholder="Opción (ej: Cheddar extra)"
                      className="flex-1 bg-white/5 border border-ivory/10 rounded-lg px-2 py-1 text-[11px] text-ivory outline-none"
                    />
                    <input
                      type="number"
                      value={opt.priceDelta}
                      onChange={(e) => {
                        const nextOpts = grp.options.map((o, i) => (i === oIdx ? { ...o, priceDelta: Number(e.target.value) || 0 } : o));
                        updateGroup(gIdx, { options: nextOpts });
                      }}
                      placeholder="+$"
                      className="w-20 bg-white/5 border border-ivory/10 rounded-lg px-2 py-1 text-[11px] text-ivory tabular-nums outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => updateGroup(gIdx, { options: grp.options.filter((_, i) => i !== oIdx) })}
                      className="text-ivory/40 hover:text-red-400"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() =>
                    updateGroup(gIdx, {
                      options: [...grp.options, { id: `opt_${Date.now()}_${Math.random()}`, name: '', priceDelta: 0 }],
                    })
                  }
                  className="text-[11px] font-semibold text-gold hover:underline inline-flex items-center gap-1"
                >
                  <Plus className="w-3 h-3" /> Agregar opción
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* RECETAS / ESCANDALLOS */}
      {recipesEnabled && (
        <div className="rounded-2xl bg-white/[0.03] border border-ivory/10 p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-ivory flex items-center gap-1.5">
              <ChefHat className="w-3.5 h-3.5 text-orange-400" />
              Receta / Escandallo (insumos)
            </p>
            {productId && recipeRows.length > 0 && (
              <span className="text-[11px] font-bold text-emerald-400 tabular-nums">
                Costo: {fmtARS(recipeCost)} · Margen: {marginPct}%
              </span>
            )}
          </div>

          {!productId ? (
            <p className="text-[11px] text-ivory/50">
              Guardá primero el plato y luego abrilo en <strong>Editar</strong> para vincular sus insumos y calcular el margen automáticamente.
            </p>
          ) : loadingRecipe ? (
            <div className="py-3 flex justify-center"><Loader2 className="w-4 h-4 animate-spin text-gold" /></div>
          ) : (
            <div className="space-y-2">
              {recipeRows.map((row, idx) => (
                <div key={idx} className="flex items-center gap-1.5">
                  <select
                    value={row.ingredientId}
                    onChange={(e) => {
                      const chosen = ingredientsCatalog.find((c) => c.id === e.target.value);
                      setRecipeRows((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, ingredientId: e.target.value, unit: chosen?.unit || 'u' } : r)),
                      );
                    }}
                    className="flex-1 bg-navy border border-ivory/15 rounded-lg px-2 py-1.5 text-xs text-ivory outline-none"
                  >
                    <option value="">Elegir insumo del Inventario...</option>
                    {ingredientsCatalog.map((ing) => (
                      <option key={ing.id} value={ing.id}>
                        {ing.name} (stock: {ing.stock} {ing.unit || 'u'})
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    step="0.001"
                    min="0.001"
                    value={row.quantity}
                    onChange={(e) =>
                      setRecipeRows((prev) => prev.map((r, i) => (i === idx ? { ...r, quantity: e.target.value } : r)))
                    }
                    placeholder="Cant."
                    className="w-20 bg-white/5 border border-ivory/15 rounded-lg px-2 py-1.5 text-xs text-ivory tabular-nums outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setRecipeRows((prev) => prev.filter((_, i) => i !== idx))}
                    className="text-red-400 hover:text-red-300"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}

              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setRecipeRows((prev) => [...prev, { ingredientId: '', quantity: '1', unit: 'u' }])}
                  className="text-xs font-semibold text-gold hover:underline inline-flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" /> Agregar insumo
                </button>
                <button
                  type="button"
                  disabled={savingRecipe}
                  onClick={handleSaveRecipe}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold disabled:opacity-50"
                >
                  {savingRecipe ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  Guardar receta
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
