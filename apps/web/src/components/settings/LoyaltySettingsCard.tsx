'use client';

import { useEffect, useState } from 'react';
import { Gift, Plus, Trash2, Save, Loader2, Award, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { CustomSelect } from '@/components/ui/CustomSelect';

interface ItemRuleDraft {
  targetType: 'CATEGORY' | 'PRODUCT';
  categoryId: string;
  productId: string;
  targetName: string;
  pointsPerUnit: number;
}

interface RewardDraft {
  name: string;
  description: string;
  pointsCost: number;
  rewardType: 'FREE_ITEM' | 'DISCOUNT_FIXED' | 'DISCOUNT_PERCENT';
  categoryId: string;
  productId: string;
  targetName: string;
  discountValue: number;
}

interface SimpleOption {
  id: string;
  name: string;
}

export default function LoyaltySettingsCard() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [isEnabled, setIsEnabled] = useState(false);
  const [pointsLabel, setPointsLabel] = useState('Puntos');
  const [earnMode, setEarnMode] = useState<'AMOUNT' | 'ITEMS' | 'BOTH'>('AMOUNT');
  const [pointsPerAmount, setPointsPerAmount] = useState(1);
  const [amountPerPoint, setAmountPerPoint] = useState(1000);
  const [roundingMode, setRoundingMode] = useState<'FLOOR' | 'ROUND'>('FLOOR');
  const [awardOnQrMenu, setAwardOnQrMenu] = useState(true);

  const [rules, setRules] = useState<ItemRuleDraft[]>([]);
  const [rewards, setRewards] = useState<RewardDraft[]>([]);

  const [categories, setCategories] = useState<SimpleOption[]>([]);
  const [products, setProducts] = useState<SimpleOption[]>([]);

  useEffect(() => {
    let alive = true;
    Promise.all([
      api.get('/loyalty/config'),
      api.get('/categories').catch(() => ({ data: [] })),
      api.get('/products?limit=200').catch(() => ({ data: { data: [] } })),
    ])
      .then(([cfgRes, catRes, prodRes]) => {
        if (!alive) return;
        const p = cfgRes.data?.program;
        if (p) {
          setIsEnabled(Boolean(p.isEnabled));
          setPointsLabel(p.pointsLabel || 'Puntos');
          setEarnMode((p.earnMode as 'AMOUNT' | 'ITEMS' | 'BOTH') || 'AMOUNT');
          setPointsPerAmount(Number(p.pointsPerAmount ?? 1));
          setAmountPerPoint(Number(p.amountPerPoint ?? 1000));
          setRoundingMode((p.roundingMode as 'FLOOR' | 'ROUND') || 'FLOOR');
          setAwardOnQrMenu(p.awardOnQrMenu !== false);
        }
        setRules(
          (cfgRes.data?.rules ?? []).map((r: any) => ({
            targetType: r.targetType === 'PRODUCT' ? 'PRODUCT' : 'CATEGORY',
            categoryId: r.categoryId ?? '',
            productId: r.productId ?? '',
            targetName: r.targetName ?? '',
            pointsPerUnit: Number(r.pointsPerUnit ?? 1),
          })),
        );
        setRewards(
          (cfgRes.data?.rewards ?? []).map((rw: any) => ({
            name: rw.name ?? '',
            description: rw.description ?? '',
            pointsCost: Number(rw.pointsCost ?? 4),
            rewardType: rw.rewardType || 'FREE_ITEM',
            categoryId: rw.categoryId ?? '',
            productId: rw.productId ?? '',
            targetName: rw.targetName ?? '',
            discountValue: Number(rw.discountValue ?? 0),
          })),
        );

        const rawCats = Array.isArray(catRes.data) ? catRes.data : catRes.data?.data ?? [];
        setCategories(rawCats.map((c: any) => ({ id: c.id, name: c.name })));

        const rawProds = Array.isArray(prodRes.data?.data)
          ? prodRes.data.data
          : Array.isArray(prodRes.data)
            ? prodRes.data
            : [];
        setProducts(rawProds.map((pr: any) => ({ id: pr.id, name: pr.name })));
      })
      .catch(() => toast.error('No se pudo cargar la configuración de puntos'))
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, []);

  const addRule = () => {
    const firstCat = categories[0];
    setRules((prev) => [
      ...prev,
      {
        targetType: 'CATEGORY',
        categoryId: firstCat?.id ?? '',
        productId: '',
        targetName: firstCat?.name ?? '',
        pointsPerUnit: 1,
      },
    ]);
  };

  const addReward = () => {
    setRewards((prev) => [
      ...prev,
      {
        name: '',
        description: '',
        pointsCost: 4,
        rewardType: 'FREE_ITEM',
        categoryId: categories[0]?.id ?? '',
        productId: '',
        targetName: categories[0]?.name ?? '',
        discountValue: 0,
      },
    ]);
  };

  const handleSave = async () => {
    for (const rw of rewards) {
      if (rw.name.trim().length < 2) {
        toast.error('Cada premio debe tener un nombre (ej: 1 Sándwich gratis)');
        return;
      }
      if (rw.pointsCost < 1) {
        toast.error('El costo en puntos de cada premio debe ser al menos 1');
        return;
      }
    }

    setSaving(true);
    try {
      await api.put('/loyalty/config', {
        program: {
          isEnabled,
          pointsLabel: pointsLabel.trim() || 'Puntos',
          earnMode,
          pointsPerAmount: Math.max(1, Math.floor(Number(pointsPerAmount) || 1)),
          amountPerPoint: Math.max(1, Number(amountPerPoint) || 1000),
          roundingMode,
          awardOnQrMenu,
        },
        rules: rules
          .filter((r) => (r.targetType === 'CATEGORY' ? r.categoryId : r.productId))
          .map((r) => ({
            targetType: r.targetType,
            categoryId: r.targetType === 'CATEGORY' ? r.categoryId : null,
            productId: r.targetType === 'PRODUCT' ? r.productId : null,
            targetName: r.targetName || null,
            pointsPerUnit: Math.max(1, Math.floor(Number(r.pointsPerUnit) || 1)),
            isActive: true,
          })),
        rewards: rewards.map((rw) => ({
          name: rw.name.trim(),
          description: rw.description.trim() || null,
          pointsCost: Math.max(1, Math.floor(Number(rw.pointsCost) || 1)),
          rewardType: rw.rewardType,
          categoryId: rw.rewardType === 'FREE_ITEM' && rw.categoryId ? rw.categoryId : null,
          productId: rw.rewardType === 'FREE_ITEM' && rw.productId ? rw.productId : null,
          targetName: rw.targetName || null,
          discountValue: rw.rewardType !== 'FREE_ITEM' ? Math.max(0, Number(rw.discountValue) || 0) : null,
          isActive: true,
        })),
      });
      toast.success('Programa de Puntos y Recompensas guardado');
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al guardar la configuración');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-navy-light border border-gold/15 rounded-2xl p-10 flex items-center justify-center">
        <Loader2 className="w-5 h-5 animate-spin text-gold" />
      </div>
    );
  }

  const labelShort = pointsLabel.trim() || 'Puntos';

  return (
    <div className="bg-navy-light border border-gold/15 rounded-2xl overflow-hidden">
      {/* Cabecera unificada */}
      <div className="px-5 py-4 border-b border-gold/10 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Award className="w-4 h-4 text-gold shrink-0" />
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-ivory">Programa de Puntos y Recompensas</h3>
            <p className="text-[11px] text-ivory/45">
              Configurá en un solo lugar cómo acumulan {labelShort.toLowerCase()} tus clientes y qué premios pueden canjear.
            </p>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={isEnabled}
          onClick={() => setIsEnabled((v) => !v)}
          className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-bold border transition-colors shrink-0 ${
            isEnabled
              ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
              : 'bg-white/5 border-ivory/15 text-ivory/50 hover:text-ivory'
          }`}
        >
          <CheckCircle2 className="w-3.5 h-3.5" />
          {isEnabled ? 'Programa Activo' : 'Desactivado'}
        </button>
      </div>

      <div className="p-5 space-y-6">
        {/* ═══ PASO 1: CÓMO SUMAN PUNTOS ═══ */}
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <span className="w-5 h-5 rounded-full bg-gold/15 border border-gold/35 text-gold text-[11px] font-extrabold flex items-center justify-center shrink-0">
              1
            </span>
            <h4 className="text-xs font-bold uppercase tracking-wider text-ivory/80">
              Cómo suman {labelShort.toLowerCase()} tus clientes
            </h4>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5 items-end">
            <div className="md:col-span-4">
              <label className="block text-xs text-ivory/55 mb-1.5">Nombre de los puntos</label>
              <input
                value={pointsLabel}
                onChange={(e) => setPointsLabel(e.target.value)}
                maxLength={30}
                placeholder="Ej: Puntos, Sellos..."
                className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3.5 py-2 text-sm text-ivory outline-none"
              />
            </div>

            <div className="md:col-span-8">
              <label className="block text-xs text-ivory/55 mb-1.5">Regla de acumulación</label>
              <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-navy border border-ivory/10">
                {([
                  { key: 'AMOUNT', label: 'Por monto ($)' },
                  { key: 'ITEMS',  label: 'Por producto / rubro' },
                  { key: 'BOTH',   label: 'Combinado' },
                ] as const).map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setEarnMode(opt.key)}
                    className={`py-2 px-2 rounded-lg text-xs font-bold transition-all ${
                      earnMode === opt.key
                        ? 'bg-gold text-navy shadow-sm'
                        : 'text-ivory/60 hover:text-ivory hover:bg-white/5'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Configuración por monto */}
          {(earnMode === 'AMOUNT' || earnMode === 'BOTH') && (
            <div className="p-3.5 rounded-xl bg-navy/60 border border-ivory/10 flex flex-wrap items-center gap-2.5 text-xs text-ivory/75">
              <span>Sumar</span>
              <input
                type="number"
                min={1}
                value={pointsPerAmount}
                onChange={(e) => setPointsPerAmount(Number(e.target.value) || 1)}
                className="w-16 bg-navy border border-ivory/20 focus:border-gold rounded-lg px-2 py-1.5 text-center font-bold text-ivory outline-none"
              />
              <span>{labelShort.toLowerCase()} cada $</span>
              <input
                type="number"
                min={1}
                step={100}
                value={amountPerPoint}
                onChange={(e) => setAmountPerPoint(Number(e.target.value) || 1000)}
                className="w-24 bg-navy border border-ivory/20 focus:border-gold rounded-lg px-2.5 py-1.5 text-center font-bold text-ivory outline-none"
              />
              <span>gastados · Redondeo:</span>
              <div className="inline-flex rounded-lg bg-navy border border-ivory/15 p-0.5">
                {([
                  { key: 'FLOOR', label: 'Hacia abajo' },
                  { key: 'ROUND', label: 'Más cercano' },
                ] as const).map((r) => (
                  <button
                    key={r.key}
                    type="button"
                    onClick={() => setRoundingMode(r.key)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                      roundingMode === r.key ? 'bg-gold/20 text-gold' : 'text-ivory/50 hover:text-ivory'
                    }`}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Configuración por producto / categoría (inline dentro del Paso 1) */}
          {(earnMode === 'ITEMS' || earnMode === 'BOTH') && (
            <div className="rounded-xl bg-navy/50 border border-ivory/10 p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <p className="text-xs text-ivory/65">
                  Elegí qué productos o categorías suman puntos por cada unidad vendida (ej: 1 pto por cada Sándwich):
                </p>
                <button
                  type="button"
                  onClick={addRule}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-gold/15 hover:bg-gold/25 border border-gold/30 text-gold text-xs font-bold transition-colors shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" /> Agregar regla
                </button>
              </div>

              {rules.length === 0 ? (
                <p className="text-xs text-ivory/40 text-center py-3 border border-dashed border-ivory/15 rounded-xl">
                  Sin reglas todavía. Tocá &quot;Agregar regla&quot; para elegir una categoría o producto.
                </p>
              ) : (
                <div className="space-y-2">
                  {rules.map((r, idx) => (
                    <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center p-2.5 rounded-xl bg-navy border border-ivory/10">
                      <div className="sm:col-span-3 grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-navy-light border border-ivory/10">
                        {(['CATEGORY', 'PRODUCT'] as const).map((t) => (
                          <button
                            key={t}
                            type="button"
                            onClick={() => {
                              const first = t === 'CATEGORY' ? categories[0] : products[0];
                              setRules((prev) =>
                                prev.map((row, i) =>
                                  i === idx
                                    ? {
                                        ...row,
                                        targetType: t,
                                        categoryId: t === 'CATEGORY' ? (first?.id ?? '') : '',
                                        productId: t === 'PRODUCT' ? (first?.id ?? '') : '',
                                        targetName: first?.name ?? '',
                                      }
                                    : row,
                                ),
                              );
                            }}
                            className={`py-1 rounded-md text-[11px] font-bold transition-colors ${
                              r.targetType === t ? 'bg-gold/20 text-gold' : 'text-ivory/50 hover:text-ivory'
                            }`}
                          >
                            {t === 'CATEGORY' ? 'Categoría' : 'Producto'}
                          </button>
                        ))}
                      </div>

                      <div className="sm:col-span-5">
                        <CustomSelect
                          value={r.targetType === 'CATEGORY' ? r.categoryId : r.productId}
                          onChange={(id) => {
                            const list = r.targetType === 'CATEGORY' ? categories : products;
                            const found = list.find((o) => o.id === id);
                            setRules((prev) =>
                              prev.map((row, i) =>
                                i === idx
                                  ? {
                                      ...row,
                                      categoryId: r.targetType === 'CATEGORY' ? id : '',
                                      productId: r.targetType === 'PRODUCT' ? id : '',
                                      targetName: found?.name ?? '',
                                    }
                                  : row,
                              ),
                            );
                          }}
                          placeholder="Seleccionar..."
                          searchable={(r.targetType === 'CATEGORY' ? categories : products).length > 5}
                          buttonClassName="py-1.5 text-xs bg-navy-light border-ivory/15"
                          options={(r.targetType === 'CATEGORY' ? categories : products).map((o) => ({
                            value: o.id,
                            label: o.name,
                          }))}
                        />
                      </div>

                      <div className="sm:col-span-3 flex items-center gap-1.5">
                        <span className="text-[11px] text-ivory/45">Suma</span>
                        <input
                          type="number"
                          min={1}
                          value={r.pointsPerUnit}
                          onChange={(e) =>
                            setRules((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, pointsPerUnit: Number(e.target.value) || 1 } : row)),
                            )
                          }
                          className="w-14 bg-navy-light border border-ivory/15 rounded-lg px-2 py-1.5 text-xs font-bold text-ivory text-center outline-none"
                        />
                        <span className="text-[11px] text-ivory/45 truncate">pts / u.</span>
                      </div>

                      <div className="sm:col-span-1 flex justify-end">
                        <button
                          type="button"
                          onClick={() => setRules((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-1.5 rounded-lg text-ivory/40 hover:text-red-400 hover:bg-red-500/10"
                          title="Quitar regla"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Separador */}
        <div className="border-t border-ivory/10" />

        {/* ═══ PASO 2: PREMIOS CANJEABLES (EN LA MISMA TARJETA) ═══ */}
        <div className="space-y-3.5">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-gold/15 border border-gold/35 text-gold text-[11px] font-extrabold flex items-center justify-center shrink-0">
                2
              </span>
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-ivory/80 flex items-center gap-1.5">
                  <Gift className="w-3.5 h-3.5 text-gold" />
                  Premios canjeables (canje voluntario)
                </h4>
                <p className="text-[11px] text-ivory/45">
                  El cliente o cajero decide en el POS si canjear un premio o guardar los {labelShort.toLowerCase()} para más adelante.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={addReward}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gold/15 hover:bg-gold/25 border border-gold/30 text-gold text-xs font-bold transition-colors shrink-0"
            >
              <Plus className="w-3.5 h-3.5" /> Agregar premio
            </button>
          </div>

          {rewards.length === 0 ? (
            <p className="text-xs text-ivory/40 text-center py-4 border border-dashed border-ivory/15 rounded-xl">
              Todavía no creaste premios. Ej: &quot;4 {labelShort} = 1 Sándwich gratis&quot; o &quot;10 {labelShort} = $2.000 de descuento&quot;.
            </p>
          ) : (
            <div className="space-y-3">
              {rewards.map((rw, idx) => (
                <div key={idx} className="p-3.5 rounded-xl bg-navy/60 border border-ivory/10 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
                    <div className="sm:col-span-5">
                      <label className="block text-[10px] text-ivory/45 mb-1">Nombre del premio</label>
                      <input
                        value={rw.name}
                        onChange={(e) =>
                          setRewards((prev) => prev.map((row, i) => (i === idx ? { ...row, name: e.target.value } : row)))
                        }
                        placeholder="Ej: 1 Sándwich gratis"
                        className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-lg px-3 py-2 text-xs text-ivory outline-none"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-[10px] text-ivory/45 mb-1">Costo ({labelShort})</label>
                      <input
                        type="number"
                        min={1}
                        value={rw.pointsCost}
                        onChange={(e) =>
                          setRewards((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, pointsCost: Number(e.target.value) || 1 } : row)),
                          )
                        }
                        className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-lg px-2.5 py-2 text-xs font-bold text-gold text-center outline-none"
                      />
                    </div>

                    <div className="sm:col-span-4">
                      <label className="block text-[10px] text-ivory/45 mb-1">Tipo de beneficio</label>
                      <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-navy border border-ivory/15">
                        {([
                          { key: 'FREE_ITEM',        label: 'Gratis' },
                          { key: 'DISCOUNT_FIXED',   label: '$ Fijo' },
                          { key: 'DISCOUNT_PERCENT', label: '% Desc.' },
                        ] as const).map((t) => (
                          <button
                            key={t.key}
                            type="button"
                            onClick={() =>
                              setRewards((prev) =>
                                prev.map((row, i) => (i === idx ? { ...row, rewardType: t.key } : row)),
                              )
                            }
                            className={`py-1.5 rounded-md text-[11px] font-bold transition-colors ${
                              rw.rewardType === t.key ? 'bg-gold text-navy' : 'text-ivory/55 hover:text-ivory'
                            }`}
                          >
                            {t.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="sm:col-span-1 flex justify-end pt-3 sm:pt-4">
                      <button
                        type="button"
                        onClick={() => setRewards((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-1.5 rounded-lg text-ivory/40 hover:text-red-400 hover:bg-red-500/10"
                        title="Eliminar premio"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {rw.rewardType === 'FREE_ITEM' ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[10px] text-ivory/45 mb-1">Aplica a categoría (opcional)</label>
                        <CustomSelect
                          value={rw.categoryId}
                          onChange={(catId) => {
                            const cat = categories.find((c) => c.id === catId);
                            setRewards((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, categoryId: catId, productId: '', targetName: cat?.name ?? '' } : row,
                              ),
                            );
                          }}
                          placeholder="Cualquier categoría del ticket"
                          searchable={categories.length > 5}
                          buttonClassName="py-1.5 text-xs bg-navy border-ivory/15"
                          options={[
                            { value: '', label: 'Cualquier categoría del ticket' },
                            ...categories.map((c) => ({ value: c.id, label: c.name })),
                          ]}
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-ivory/45 mb-1">O producto puntual (opcional)</label>
                        <CustomSelect
                          value={rw.productId}
                          onChange={(prodId) => {
                            const prod = products.find((p) => p.id === prodId);
                            setRewards((prev) =>
                              prev.map((row, i) =>
                                i === idx
                                  ? {
                                      ...row,
                                      productId: prodId,
                                      categoryId: prodId ? '' : row.categoryId,
                                      targetName: prod?.name ?? row.targetName,
                                    }
                                  : row,
                              ),
                            );
                          }}
                          placeholder="Ningún producto puntual"
                          searchable={products.length > 5}
                          buttonClassName="py-1.5 text-xs bg-navy border-ivory/15"
                          options={[
                            { value: '', label: 'Ningún producto puntual' },
                            ...products.map((p) => ({ value: p.id, label: p.name })),
                          ]}
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2.5">
                      <span className="text-xs text-ivory/60">
                        {rw.rewardType === 'DISCOUNT_FIXED' ? 'Descuento fijo ($):' : 'Porcentaje de descuento (%):'}
                      </span>
                      <input
                        type="number"
                        min={1}
                        max={rw.rewardType === 'DISCOUNT_PERCENT' ? 100 : 10000000}
                        value={rw.discountValue}
                        onChange={(e) =>
                          setRewards((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, discountValue: Number(e.target.value) || 0 } : row)),
                          )
                        }
                        className="w-32 bg-navy border border-ivory/15 focus:border-gold rounded-lg px-3 py-1.5 text-xs font-bold text-ivory outline-none"
                      />
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Separador + Carta QR + Guardar */}
        <div className="border-t border-ivory/10 pt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <label className="flex items-center gap-2.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={awardOnQrMenu}
              onChange={(e) => setAwardOnQrMenu(e.target.checked)}
              className="w-4 h-4 accent-gold cursor-pointer shrink-0"
            />
            <span className="text-xs text-ivory/70">
              Acreditar automáticamente en pedidos de <strong>Carta Digital QR</strong>
            </span>
          </label>

          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold shadow-lg shadow-gold/20 disabled:opacity-50 transition-colors shrink-0"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            Guardar configuración
          </button>
        </div>
      </div>
    </div>
  );
}
