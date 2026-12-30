'use client';

import { useState, useEffect } from 'react';
import { Plus, Trash2, ChefHat, SlidersHorizontal, Loader2, AlertTriangle } from 'lucide-react';
import api from '@/lib/api';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { DecimalInput } from '@/components/ui/DecimalInput';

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

export interface RecipeDraftRow {
  ingredientId: string;
  /** Valor escrito por el usuario en `inputUnit` (ej: 180 si inputUnit='g', o 2 si inputUnit='u') */
  amount: string;
  /** Unidad en la que el usuario ingresa la cantidad: 'u' | 'kg' | 'g' | 'lt' | 'ml' | 'm' */
  inputUnit: 'u' | 'kg' | 'g' | 'lt' | 'ml' | 'm';
  /** Unidad base del insumo en Inventario (para convertir g->kg / ml->lt al guardar) */
  baseUnit?: string;
}

interface IngredientOption {
  id: string;
  name: string;
  costPrice?: string | null;
  price: string;
  stock: number;
  sellByWeight?: boolean;
  unit?: string;
  isInternalSupply?: boolean;
}

interface RecipeModifiersEditorProps {
  productId?: string | null;
  salePrice: number;
  modifiersEnabled: boolean;
  recipesEnabled: boolean;
  modifierGroups: ModifierGroup[];
  onChangeModifiers: (groups: ModifierGroup[]) => void;
  recipeRows: RecipeDraftRow[];
  onChangeRecipeRows: (rows: RecipeDraftRow[]) => void;
}

const fmtARS = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);

/** Convierte la cantidad ingresada por el usuario a la unidad base del insumo (para costo y descuento de stock) */
export function convertRecipeAmountToBase(
  amount: number,
  inputUnit: RecipeDraftRow['inputUnit'],
  ingredientBaseUnit: string,
): number {
  const base = (ingredientBaseUnit || 'u').toLowerCase();
  if (base === 'kg' && inputUnit === 'g') return amount / 1000;
  if (base === 'g' && inputUnit === 'kg') return amount * 1000;
  if (base === 'lt' && inputUnit === 'ml') return amount / 1000;
  return amount;
}

export default function RecipeModifiersEditor({
  productId,
  salePrice,
  modifiersEnabled,
  recipesEnabled,
  modifierGroups,
  onChangeModifiers,
  recipeRows,
  onChangeRecipeRows,
}: RecipeModifiersEditorProps) {
  const [newGroupName, setNewGroupName] = useState('');
  const [ingredientsCatalog, setIngredientsCatalog] = useState<IngredientOption[]>([]);
  const [loadingRecipe, setLoadingRecipe] = useState(false);

  useEffect(() => {
    if (!recipesEnabled) return;
    api
      .get<IngredientOption[] | { data: IngredientOption[] }>('/products?limit=250')
      .then((r) => {
        const list = Array.isArray(r.data) ? r.data : (Array.isArray(r.data?.data) ? r.data.data : []);
        setIngredientsCatalog(list.filter((p) => p.id !== productId));
      })
      .catch(() => {});
  }, [recipesEnabled, productId]);

  useEffect(() => {
    if (!recipesEnabled || !productId) return;
    setLoadingRecipe(true);
    api
      .get<{ ingredients: Array<{ ingredientId: string; quantity: number; unit: string }> }>(`/products/${productId}/recipe`)
      .then((r) => {
        onChangeRecipeRows(
          (r.data.ingredients ?? []).map((i) => {
            const baseUnit = (i.unit || 'u').toLowerCase();
            // Si está en kg y es menor a 1 kg, mostrarlo cómodamente en gramos
            if (baseUnit === 'kg' && i.quantity > 0 && i.quantity < 1) {
              return { ingredientId: i.ingredientId, amount: String(Math.round(i.quantity * 1000)), inputUnit: 'g', baseUnit };
            }
            if (baseUnit === 'lt' && i.quantity > 0 && i.quantity < 1) {
              return { ingredientId: i.ingredientId, amount: String(Math.round(i.quantity * 1000)), inputUnit: 'ml', baseUnit };
            }
            const safeUnit: RecipeDraftRow['inputUnit'] =
              baseUnit === 'kg' || baseUnit === 'g' || baseUnit === 'lt' || baseUnit === 'm' ? baseUnit : 'u';
            return { ingredientId: i.ingredientId, amount: String(i.quantity), inputUnit: safeUnit, baseUnit };
          }),
        );
      })
      .catch(() => {})
      .finally(() => setLoadingRecipe(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  const getRowCost = (row: RecipeDraftRow): number => {
    const ref = ingredientsCatalog.find((c) => c.id === row.ingredientId);
    if (!ref) return 0;
    const rawAmt = parseFloat(row.amount.replace(',', '.')) || 0;
    const baseQty = convertRecipeAmountToBase(rawAmt, row.inputUnit, ref.unit || 'u');
    const unitCost = Number(ref.costPrice ?? ref.price ?? 0);
    return baseQty * unitCost;
  };

  const recipeCost = recipeRows.reduce((sum, row) => sum + getRowCost(row), 0);
  const marginAmount = salePrice - recipeCost;
  const marginPct = salePrice > 0 ? Math.round((marginAmount / salePrice) * 1000) / 10 : 0;
  const sellingBelowCost = recipeRows.length > 0 && salePrice > 0 && salePrice < recipeCost;

  return (
    <div className="space-y-4 pt-2">
      {/* MODIFICADORES / ADICIONALES CON PRECIO */}
      {modifiersEnabled && (
        <div className="rounded-2xl bg-white/[0.03] border border-ivory/10 p-4 space-y-3.5">
          <div className="space-y-1">
            <p className="text-xs font-bold text-ivory flex items-center gap-1.5">
              <SlidersHorizontal className="w-3.5 h-3.5 text-violet-400" />
              Adicionales y modificadores con precio
            </p>
            <p className="text-[11px] text-ivory/55 leading-relaxed">
              Agregá grupos de opciones para que el cliente o cajero elija al pedir este plato (por ejemplo: elegir guarnición o sumar extras con costo adicional).
            </p>
          </div>

          {/* Atajos de 1 clic para crear los grupos más comunes */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-ivory/40 mr-0.5">
              Atajos:
            </span>
            {[
              { name: 'Extras', required: false, multiSelect: true, sample: 'Cheddar extra' },
              { name: 'Guarnición', required: true, multiSelect: false, sample: 'Papas fritas' },
              { name: 'Tamaño', required: true, multiSelect: false, sample: 'Grande' },
              { name: 'Punto de cocción', required: true, multiSelect: false, sample: 'A punto' },
            ].map((preset) => (
              <button
                key={preset.name}
                type="button"
                onClick={() => {
                  onChangeModifiers([
                    ...modifierGroups,
                    {
                      id: `grp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                      name: preset.name,
                      required: preset.required,
                      multiSelect: preset.multiSelect,
                      options: [{ id: `opt_${Date.now()}`, name: preset.sample, priceDelta: 0 }],
                    },
                  ]);
                }}
                className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-gold/15 border border-ivory/15 hover:border-gold/35 text-[11px] font-semibold text-ivory/80 hover:text-gold transition-colors"
              >
                + {preset.name}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <input
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addGroup(); } }}
              placeholder="O escribí un grupo nuevo (ej: Salsas, Bebida incluida...)"
              className="flex-1 bg-white/5 border border-ivory/15 focus:border-gold rounded-xl px-3 py-2 text-xs text-ivory outline-none"
            />
            <button
              type="button"
              onClick={addGroup}
              disabled={!newGroupName.trim()}
              className="px-3 py-2 rounded-xl bg-gold/15 hover:bg-gold/25 border border-gold/30 text-xs font-bold text-gold disabled:opacity-40 whitespace-nowrap transition-colors"
            >
              + Crear grupo
            </button>
          </div>

          {modifierGroups.map((grp, gIdx) => (
            <div key={grp.id} className="rounded-xl bg-navy/60 border border-ivory/10 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-ivory/10">
                <input
                  value={grp.name}
                  onChange={(e) => updateGroup(gIdx, { name: e.target.value })}
                  placeholder="Nombre del grupo"
                  className="bg-transparent text-xs font-bold text-ivory outline-none flex-1 min-w-[140px]"
                />
                <div className="flex flex-wrap items-center gap-3">
                  <label
                    className="inline-flex items-center gap-1.5 text-[11px] text-ivory/75 cursor-pointer"
                    title="El cliente o cajero debe elegir al menos una opción antes de agregar al pedido"
                  >
                    <input
                      type="checkbox"
                      checked={grp.required}
                      onChange={(e) => updateGroup(gIdx, { required: e.target.checked })}
                      className="accent-gold"
                    />
                    Obligatorio
                  </label>
                  <label
                    className="inline-flex items-center gap-1.5 text-[11px] text-ivory/75 cursor-pointer"
                    title="Si está tildado se pueden marcar varias opciones; si no, solo una"
                  >
                    <input
                      type="checkbox"
                      checked={grp.multiSelect}
                      onChange={(e) => updateGroup(gIdx, { multiSelect: e.target.checked })}
                      className="accent-gold"
                    />
                    Permitir varios
                  </label>
                  <button
                    type="button"
                    onClick={() => removeGroup(gIdx)}
                    title="Eliminar grupo completo"
                    className="text-red-400 hover:text-red-300 p-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <p className="text-[10px] text-ivory/45">
                {grp.required ? 'Obligatorio elegir' : 'Opcional'} ·{' '}
                {grp.multiSelect ? 'Se pueden elegir varias opciones' : 'Solo se puede elegir 1 opción'} · Dejá el precio extra vacío si es sin cargo.
              </p>
              <div className="space-y-1.5">
                {grp.options.length > 0 && (
                  <div className="flex items-center gap-1.5 px-1 text-[10px] font-semibold uppercase tracking-wide text-ivory/40">
                    <span className="flex-1">Nombre de la opción</span>
                    <span className="w-32 text-right pr-1">Precio extra (+$)</span>
                    <span className="w-4" />
                  </div>
                )}
                {grp.options.map((opt, oIdx) => (
                  <div key={opt.id} className="flex items-center gap-1.5">
                    <input
                      value={opt.name}
                      onChange={(e) => {
                        const nextOpts = grp.options.map((o, i) => (i === oIdx ? { ...o, name: e.target.value } : o));
                        updateGroup(gIdx, { options: nextOpts });
                      }}
                      placeholder="Opción (ej: Cheddar extra)"
                      className="flex-1 min-w-0 bg-white/5 border border-ivory/15 focus:border-gold/50 rounded-lg px-2.5 py-1.5 text-xs text-ivory outline-none"
                    />
                    <div className="relative w-32 flex-shrink-0">
                      <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[11px] font-bold text-gold/80">
                        +$
                      </span>
                      <DecimalInput
                        inputMode="decimal"
                        data-vk-inline="true"
                        min="0"
                        step="any"
                        value={opt.priceDelta === 0 ? '' : String(opt.priceDelta)}
                        onChange={(e) => {
                          const raw = e.target.value.trim();
                          const parsed = raw === '' ? 0 : Math.max(0, Number(raw));
                          const nextOpts = grp.options.map((o, i) =>
                            i === oIdx ? { ...o, priceDelta: Number.isFinite(parsed) ? parsed : 0 } : o,
                          );
                          updateGroup(gIdx, { options: nextOpts });
                        }}
                        placeholder="0"
                        aria-label="Precio extra en pesos"
                        className="w-full bg-white/5 border border-ivory/15 focus:border-gold/50 rounded-lg pl-7 pr-2.5 py-1.5 text-xs text-right text-ivory tabular-nums outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => updateGroup(gIdx, { options: grp.options.filter((_, i) => i !== oIdx) })}
                      title="Eliminar opción"
                      className="text-ivory/40 hover:text-red-400 p-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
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

      {/* RECETAS / ESCANDALLOS (funciona tanto al crear plato nuevo como al editar) */}
      {recipesEnabled && (
        <div className="rounded-2xl bg-white/[0.03] border border-orange-500/25 p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-bold text-ivory flex items-center gap-1.5">
                <ChefHat className="w-3.5 h-3.5 text-orange-400" />
                Receta / Escandallo (insumos de Inventario)
              </p>
              <p className="text-[11px] text-ivory/50">
                Elegí los insumos que integran este plato. El costo se calcula automáticamente desde Inventario y Compras.
              </p>
            </div>
          </div>

          {loadingRecipe ? (
            <div className="py-3 flex justify-center"><Loader2 className="w-4 h-4 animate-spin text-gold" /></div>
          ) : (
            <div className="space-y-2">
              {recipeRows.map((row, idx) => {
                const chosen = ingredientsCatalog.find((c) => c.id === row.ingredientId);
                const baseUnit = (chosen?.unit || 'u').toLowerCase();
                const isWeighted = Boolean(chosen?.sellByWeight || baseUnit === 'kg' || baseUnit === 'g' || baseUnit === 'lt' || baseUnit === 'm');
                const lineCost = getRowCost(row);
                return (
                  <div key={idx} className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 bg-navy/60 border border-ivory/10 rounded-xl p-2">
                    <CustomSelect
                      value={row.ingredientId}
                      onChange={(val) => {
                        const ing = ingredientsCatalog.find((c) => c.id === val);
                        const u = (ing?.unit || 'u').toLowerCase();
                        const defaultInputUnit: RecipeDraftRow['inputUnit'] =
                          u === 'kg' ? 'g' : u === 'lt' ? 'ml' : (u === 'g' || u === 'm' ? u : 'u');
                        const defaultAmt = u === 'kg' || u === 'lt' ? '100' : '1';
                        onChangeRecipeRows(
                          recipeRows.map((r, i) =>
                            i === idx ? { ...r, ingredientId: val, inputUnit: defaultInputUnit, amount: defaultAmt, baseUnit: u } : r,
                          ),
                        );
                      }}
                      searchable
                      placeholder="Elegir insumo del Inventario..."
                      options={[
                        { value: '', label: 'Elegir insumo del Inventario...' },
                        ...ingredientsCatalog.map((ing) => {
                          const c = Number(ing.costPrice ?? ing.price ?? 0);
                          return {
                            value: ing.id,
                            label: `${ing.name} · ${fmtARS(c)}/${ing.unit || 'u'} (stock: ${ing.stock})`,
                          };
                        }),
                      ]}
                      className="flex-1 min-w-[160px]"
                      buttonClassName="!py-1.5 !px-2 !text-xs !rounded-lg !bg-navy !border-ivory/15"
                    />

                    <DecimalInput
                      allowDecimals={Boolean(isWeighted)}
                      min="0.001"
                      value={row.amount}
                      onChange={(e) =>
                        onChangeRecipeRows(
                          recipeRows.map((r, i) => (i === idx ? { ...r, amount: e.target.value } : r)),
                        )
                      }
                      placeholder={isWeighted ? 'Peso' : 'Cant.'}
                      className="w-20 bg-white/5 border border-ivory/15 rounded-lg px-2 py-1.5 text-xs text-ivory tabular-nums outline-none focus:border-gold"
                    />

                    {isWeighted ? (
                      <CustomSelect
                        value={row.inputUnit}
                        onChange={(v) =>
                          onChangeRecipeRows(
                            recipeRows.map((r, i) =>
                              i === idx ? { ...r, inputUnit: v as RecipeDraftRow['inputUnit'] } : r,
                            ),
                          )
                        }
                        options={[
                          ...((baseUnit === 'kg' || baseUnit === 'g')
                            ? [
                                { value: 'g', label: 'g' },
                                { value: 'kg', label: 'kg' },
                              ]
                            : []),
                          ...(baseUnit === 'lt'
                            ? [
                                { value: 'ml', label: 'ml' },
                                { value: 'lt', label: 'lt' },
                              ]
                            : []),
                          ...(baseUnit === 'm' ? [{ value: 'm', label: 'm' }] : []),
                        ]}
                        className="w-16 shrink-0"
                        buttonClassName="!py-1.5 !px-1.5 !text-xs !font-bold !text-gold !rounded-lg !bg-navy !border-ivory/15"
                      />
                    ) : (
                      <span className="px-2 text-[11px] font-bold text-ivory/55">u.</span>
                    )}

                    <span className="min-w-[64px] text-right text-xs font-bold text-gold tabular-nums">
                      {fmtARS(lineCost)}
                    </span>

                    <button
                      type="button"
                      onClick={() => onChangeRecipeRows(recipeRows.filter((_, i) => i !== idx))}
                      className="p-1 text-red-400 hover:text-red-300"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}

              <button
                type="button"
                onClick={() => onChangeRecipeRows([...recipeRows, { ingredientId: '', amount: '1', inputUnit: 'u' }])}
                className="text-xs font-semibold text-gold hover:underline inline-flex items-center gap-1 pt-0.5"
              >
                <Plus className="w-3.5 h-3.5" /> Agregar insumo a la receta
              </button>

              {recipeRows.length > 0 && (
                <div className={`rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs ${
                  sellingBelowCost
                    ? 'bg-red-500/15 border-red-500/35 text-red-300'
                    : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
                }`}>
                  <div className="flex items-center gap-2">
                    {sellingBelowCost && <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />}
                    <span>
                      Costo estimado del plato: <strong className="tabular-nums">{fmtARS(recipeCost)}</strong>
                    </span>
                  </div>
                  <span className="font-extrabold tabular-nums">
                    {sellingBelowCost
                      ? `¡Por debajo del costo! (${fmtARS(marginAmount)})`
                      : `Margen: ${fmtARS(marginAmount)} (${marginPct}%)`}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
