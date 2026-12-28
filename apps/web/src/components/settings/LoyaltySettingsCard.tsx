'use client';

import { forwardRef, useEffect, useImperativeHandle, useState } from 'react';
import {
  Gift, Plus, Trash2, Save, Loader2, Award, CheckCircle2,
  ChevronDown, DollarSign, Tag, Package,
} from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { CustomSelect } from '@/components/ui/CustomSelect';

interface ItemRuleDraft {
  id: string;
  targetType: 'CATEGORY' | 'PRODUCT';
  categoryId: string;
  productId: string;
  targetName: string;
  pointsPerUnit: number;
}

interface RewardDraft {
  id: string;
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

let uidCounter = 1;
const nextUid = (prefix: string) => `${prefix}-${Date.now()}-${uidCounter++}`;

export interface LoyaltySettingsCardHandle {
  save: () => Promise<boolean>;
}

interface LoyaltySettingsCardProps {
  embedded?: boolean;
}

const LoyaltySettingsCard = forwardRef<LoyaltySettingsCardHandle, LoyaltySettingsCardProps>(
function LoyaltySettingsCard({ embedded = false }, ref) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [isEnabled, setIsEnabled] = useState(false);
  const [pointsLabel, setPointsLabel] = useState('Puntos');
  const [amountRuleEnabled, setAmountRuleEnabled] = useState(true);
  const [pointsPerAmount, setPointsPerAmount] = useState(1);
  const [amountPerPoint, setAmountPerPoint] = useState(1000);
  const [roundingMode, setRoundingMode] = useState<'FLOOR' | 'ROUND'>('FLOOR');
  const [awardOnQrMenu, setAwardOnQrMenu] = useState(true);

  const [rules, setRules] = useState<ItemRuleDraft[]>([]);
  const [rewards, setRewards] = useState<RewardDraft[]>([]);

  const [openRuleId, setOpenRuleId] = useState<string | null>(null);
  const [openRewardId, setOpenRewardId] = useState<string | null>(null);

  const [categories, setCategories] = useState<SimpleOption[]>([]);
  const [products, setProducts] = useState<SimpleOption[]>([]);

  useEffect(() => {
    let alive = true;
    Promise.all([
      api.get('/loyalty/config'),
      api.get('/categories').catch(() => ({ data: [] })),
      api.get('/products?limit=200').catch(() => ({ data: { data: [] } })),
      api.get('/menu/items').catch(() => ({ data: { categories: [], items: [] } })),
    ])
      .then(([cfgRes, catRes, prodRes, menuRes]) => {
        if (!alive) return;
        const p = cfgRes.data?.program;
        if (p) {
          setIsEnabled(Boolean(p.isEnabled));
          setPointsLabel(p.pointsLabel || 'Puntos');
          const mode = (p.earnMode as 'AMOUNT' | 'ITEMS' | 'BOTH') || 'AMOUNT';
          setAmountRuleEnabled(mode === 'AMOUNT' || mode === 'BOTH');
          setPointsPerAmount(Number(p.pointsPerAmount ?? 1));
          setAmountPerPoint(Number(p.amountPerPoint ?? 1000));
          setRoundingMode((p.roundingMode as 'FLOOR' | 'ROUND') || 'FLOOR');
          setAwardOnQrMenu(p.awardOnQrMenu !== false);
        }

        const loadedRules: ItemRuleDraft[] = (cfgRes.data?.rules ?? []).map((r: any) => ({
          id: r.id || nextUid('rule'),
          targetType: r.targetType === 'PRODUCT' ? 'PRODUCT' : 'CATEGORY',
          categoryId: r.categoryId ?? '',
          productId: r.productId ?? '',
          targetName: r.targetName ?? '',
          pointsPerUnit: Number(r.pointsPerUnit ?? 1),
        }));
        setRules(loadedRules);

        const loadedRewards: RewardDraft[] = (cfgRes.data?.rewards ?? []).map((rw: any) => ({
          id: rw.id || nextUid('reward'),
          name: rw.name ?? '',
          description: rw.description ?? '',
          pointsCost: Number(rw.pointsCost ?? 4),
          rewardType: rw.rewardType || 'FREE_ITEM',
          categoryId: rw.categoryId ?? '',
          productId: rw.productId ?? '',
          targetName: rw.targetName ?? '',
          discountValue: Number(rw.discountValue ?? 0),
        }));
        setRewards(loadedRewards);

        // Unificar categorías y productos de Inventario + Carta Digital QR
        const catMap = new Map<string, SimpleOption>();
        const rawInvCats = Array.isArray(catRes.data) ? catRes.data : catRes.data?.data ?? [];
        const rawMenuCats = Array.isArray(menuRes.data?.categories) ? menuRes.data.categories : [];
        for (const c of [...rawMenuCats, ...rawInvCats]) {
          if (c?.id && !catMap.has(c.id)) catMap.set(c.id, { id: c.id, name: c.name });
        }
        setCategories(Array.from(catMap.values()).sort((a, b) => a.name.localeCompare(b.name)));

        const prodMap = new Map<string, SimpleOption>();
        const rawInvProds = Array.isArray(prodRes.data?.data)
          ? prodRes.data.data
          : Array.isArray(prodRes.data)
            ? prodRes.data
            : [];
        const rawMenuItems = Array.isArray(menuRes.data?.items) ? menuRes.data.items : [];
        for (const pr of [...rawMenuItems, ...rawInvProds]) {
          if (pr?.id && !prodMap.has(pr.id)) prodMap.set(pr.id, { id: pr.id, name: pr.name });
        }
        setProducts(Array.from(prodMap.values()).sort((a, b) => a.name.localeCompare(b.name)));
      })
      .catch(() => toast.error('No se pudo cargar la configuración de puntos'))
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, []);

  const addItemRule = () => {
    const firstCat = categories[0];
    const id = nextUid('rule');
    setRules((prev) => [
      ...prev,
      {
        id,
        targetType: 'CATEGORY',
        categoryId: firstCat?.id ?? '',
        productId: '',
        targetName: firstCat?.name ?? '',
        pointsPerUnit: 1,
      },
    ]);
    setOpenRuleId(id);
  };

  const addReward = () => {
    const id = nextUid('reward');
    setRewards((prev) => [
      ...prev,
      {
        id,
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
    setOpenRewardId(id);
  };

  const handleSave = async (): Promise<boolean> => {
    if (isEnabled) {
      for (const rw of rewards) {
        if (rw.name.trim().length < 2) {
          toast.error('Cada premio debe tener un nombre (ej: 1 Sándwich gratis)');
          setOpenRewardId(rw.id);
          return false;
        }
        if (rw.pointsCost < 1) {
          toast.error('El costo en puntos de cada premio debe ser al menos 1');
          setOpenRewardId(rw.id);
          return false;
        }
      }
    }

    const validRules = rules.filter((r) => (r.targetType === 'CATEGORY' ? r.categoryId : r.productId));
    const earnMode: 'AMOUNT' | 'ITEMS' | 'BOTH' =
      amountRuleEnabled && validRules.length > 0
        ? 'BOTH'
        : validRules.length > 0
          ? 'ITEMS'
          : 'AMOUNT';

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
        rules: validRules.map((r) => ({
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
      if (!embedded) toast.success('Programa de Puntos y Recompensas guardado');
      return true;
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al guardar la configuración de Puntos');
      return false;
    } finally {
      setSaving(false);
    }
  };

  useImperativeHandle(ref, () => ({ save: handleSave }));

  if (loading) {
    return (
      <div className="bg-navy-light border border-gold/15 rounded-2xl p-10 flex items-center justify-center">
        <Loader2 className="w-5 h-5 animate-spin text-gold" />
      </div>
    );
  }

  const labelShort = pointsLabel.trim() || 'Puntos';

  const getTargetLabel = (type: 'CATEGORY' | 'PRODUCT', catId: string, prodId: string, fallback: string) => {
    if (type === 'CATEGORY') {
      return categories.find((c) => c.id === catId)?.name || fallback || 'Sin categoría';
    }
    return products.find((p) => p.id === prodId)?.name || fallback || 'Sin producto';
  };

  const getRewardSummary = (rw: RewardDraft) => {
    if (rw.rewardType === 'DISCOUNT_FIXED') {
      return `$${Number(rw.discountValue || 0).toLocaleString('es-AR')} de descuento`;
    }
    if (rw.rewardType === 'DISCOUNT_PERCENT') {
      return `${Number(rw.discountValue || 0)}% OFF`;
    }
    if (rw.productId) {
      const pName = products.find((p) => p.id === rw.productId)?.name;
      return pName ? `Gratis: ${pName}` : 'Producto gratis';
    }
    if (rw.categoryId) {
      const cName = categories.find((c) => c.id === rw.categoryId)?.name;
      return cName ? `Gratis en ${cName}` : 'Ítem gratis';
    }
    return 'Ítem gratis';
  };

  return (
    <div className="bg-navy-light border border-gold/15 rounded-2xl overflow-hidden">
      {/* Cabecera con switch ON/OFF claro */}
      <div className="px-5 py-4 border-b border-gold/10 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Award className={`w-4 h-4 shrink-0 ${isEnabled ? 'text-gold' : 'text-ivory/35'}`} />
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-ivory">Programa de Puntos y Recompensas (opcional)</h3>
            <p className="text-[11px] text-ivory/45">
              {isEnabled
                ? 'Creá las reglas de acumulación y premios. Tocá cada fila para editar.'
                : 'Desactivado: podés usar Seguimiento de clientes y Cuenta Corriente sin mostrar puntos en el sistema.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          {isEnabled && (
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-ivory/50">Nombre:</span>
              <input
                value={pointsLabel}
                onChange={(e) => setPointsLabel(e.target.value)}
                maxLength={30}
                placeholder="Puntos"
                className="w-28 bg-navy border border-ivory/15 focus:border-gold rounded-lg px-2.5 py-1 text-xs font-semibold text-ivory outline-none"
              />
            </div>
          )}

          <button
            type="button"
            role="switch"
            aria-checked={isEnabled}
            onClick={() => setIsEnabled((v) => !v)}
            className="inline-flex items-center gap-2.5 select-none shrink-0"
          >
            <span className={`text-xs font-bold ${isEnabled ? 'text-emerald-300' : 'text-ivory/45'}`}>
              {isEnabled ? 'Activado' : 'Desactivado'}
            </span>
            <span
              className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors border ${
                isEnabled
                  ? 'bg-emerald-500 border-emerald-400'
                  : 'bg-white/10 border-ivory/20'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                  isEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </span>
          </button>
        </div>
      </div>

      {isEnabled && (
      <div className="p-5 grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* ═══ COLUMNA 1: REGLAS DE ACUMULACIÓN (ACORDEÓN) ═══ */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-gold/15 border border-gold/35 text-gold text-[11px] font-extrabold flex items-center justify-center shrink-0">
                1
              </span>
              <h4 className="text-xs font-bold uppercase tracking-wider text-ivory/80">
                Reglas para sumar {labelShort.toLowerCase()}
              </h4>
            </div>
            <button
              type="button"
              onClick={addItemRule}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-gold/15 hover:bg-gold/25 border border-gold/30 text-gold text-xs font-bold transition-colors shrink-0"
            >
              <Plus className="w-3.5 h-3.5" /> Nueva regla
            </button>
          </div>

          <div className="space-y-2">
            {/* Regla por monto ($) — Acordeón desplegable */}
            <div className={`rounded-xl border transition-colors overflow-hidden ${
              amountRuleEnabled ? 'bg-navy/70 border-gold/25' : 'bg-navy/35 border-ivory/10'
            }`}>
              <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                <button
                  type="button"
                  onClick={() => setOpenRuleId((prev) => (prev === 'amount' ? null : 'amount'))}
                  className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                >
                  <DollarSign className={`w-4 h-4 shrink-0 ${amountRuleEnabled ? 'text-gold' : 'text-ivory/35'}`} />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-ivory truncate">
                      Por monto gastado ($)
                    </p>
                    <p className="text-[11px] text-ivory/50 truncate">
                      {amountRuleEnabled
                        ? `+${pointsPerAmount} ${labelShort.toLowerCase()} cada $${Number(amountPerPoint).toLocaleString('es-AR')}`
                        : 'Desactivada — tocá el switch para sumar por monto'}
                    </p>
                  </div>
                </button>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={amountRuleEnabled}
                    onClick={() => {
                      const next = !amountRuleEnabled;
                      setAmountRuleEnabled(next);
                      if (next) setOpenRuleId('amount');
                    }}
                    className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                      amountRuleEnabled ? 'bg-gold' : 'bg-white/20'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                        amountRuleEnabled ? 'translate-x-4.5' : 'translate-x-1'
                      }`}
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => setOpenRuleId((prev) => (prev === 'amount' ? null : 'amount'))}
                    className="p-1 text-ivory/45 hover:text-ivory"
                  >
                    <ChevronDown className={`w-4 h-4 transition-transform ${openRuleId === 'amount' ? 'rotate-180 text-gold' : ''}`} />
                  </button>
                </div>
              </div>

              {openRuleId === 'amount' && (
                <div className="px-3.5 pb-3.5 pt-2 border-t border-ivory/10 space-y-2.5 text-xs text-ivory/75">
                  <div className="flex flex-wrap items-center gap-2">
                    <span>Sumar</span>
                    <input
                      type="number"
                      min={1}
                      value={pointsPerAmount}
                      onChange={(e) => setPointsPerAmount(Number(e.target.value) || 1)}
                      className="w-16 bg-navy border border-ivory/20 focus:border-gold rounded-lg px-2 py-1 text-center font-bold text-ivory outline-none"
                    />
                    <span>{labelShort.toLowerCase()} cada $</span>
                    <input
                      type="number"
                      min={1}
                      step={100}
                      value={amountPerPoint}
                      onChange={(e) => setAmountPerPoint(Number(e.target.value) || 1000)}
                      className="w-24 bg-navy border border-ivory/20 focus:border-gold rounded-lg px-2 py-1 text-center font-bold text-ivory outline-none"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-ivory/50">Redondeo:</span>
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
                </div>
              )}
            </div>

            {/* Reglas por producto o categoría — cada una en su acordeón desplegable */}
            {rules.map((r, idx) => {
              const isOpen = openRuleId === r.id;
              const targetLabel = getTargetLabel(r.targetType, r.categoryId, r.productId, r.targetName);
              return (
                <div
                  key={r.id}
                  className="rounded-xl bg-navy/70 border border-ivory/12 overflow-hidden"
                >
                  <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                    <button
                      type="button"
                      onClick={() => setOpenRuleId(isOpen ? null : r.id)}
                      className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                    >
                      {r.targetType === 'CATEGORY' ? (
                        <Tag className="w-4 h-4 text-gold shrink-0" />
                      ) : (
                        <Package className="w-4 h-4 text-gold shrink-0" />
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-ivory truncate">
                          {r.targetType === 'CATEGORY' ? 'Categoría' : 'Producto'}: {targetLabel}
                        </p>
                        <p className="text-[11px] text-gold/85 truncate">
                          +{r.pointsPerUnit} {labelShort.toLowerCase()} por cada unidad vendida
                        </p>
                      </div>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => setRules((prev) => prev.filter((item) => item.id !== r.id))}
                        className="p-1.5 rounded-lg text-ivory/35 hover:text-red-400 hover:bg-red-500/10"
                        title="Eliminar regla"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setOpenRuleId(isOpen ? null : r.id)}
                        className="p-1 text-ivory/45 hover:text-ivory"
                      >
                        <ChevronDown className={`w-4 h-4 transition-transform ${isOpen ? 'rotate-180 text-gold' : ''}`} />
                      </button>
                    </div>
                  </div>

                  {isOpen && (
                    <div className="px-3.5 pb-3.5 pt-2.5 border-t border-ivory/10 space-y-2.5">
                      <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-navy border border-ivory/10">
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
                            className={`py-1.5 rounded-md text-[11px] font-bold transition-colors ${
                              r.targetType === t ? 'bg-gold text-navy' : 'text-ivory/55 hover:text-ivory'
                            }`}
                          >
                            {t === 'CATEGORY' ? 'Por Categoría' : 'Por Producto'}
                          </button>
                        ))}
                      </div>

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
                        buttonClassName="py-2 text-xs bg-navy border-ivory/15"
                        options={(r.targetType === 'CATEGORY' ? categories : products).map((o) => ({
                          value: o.id,
                          label: o.name,
                        }))}
                      />

                      <div className="flex items-center gap-2 text-xs text-ivory/75">
                        <span>Suma</span>
                        <input
                          type="number"
                          min={1}
                          value={r.pointsPerUnit}
                          onChange={(e) =>
                            setRules((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, pointsPerUnit: Number(e.target.value) || 1 } : row)),
                            )
                          }
                          className="w-16 bg-navy border border-ivory/20 focus:border-gold rounded-lg px-2 py-1 text-center font-bold text-ivory outline-none"
                        />
                        <span>{labelShort.toLowerCase()} por cada unidad</span>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {rules.length === 0 && !amountRuleEnabled && (
              <p className="text-xs text-ivory/40 text-center py-4 border border-dashed border-ivory/15 rounded-xl">
                Activá la regla por monto o tocá &quot;Nueva regla&quot; para sumar puntos por categoría o producto.
              </p>
            )}
          </div>
        </div>

        {/* ═══ COLUMNA 2: PREMIOS CANJEABLES (ACORDEÓN) ═══ */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-gold/15 border border-gold/35 text-gold text-[11px] font-extrabold flex items-center justify-center shrink-0">
                2
              </span>
              <h4 className="text-xs font-bold uppercase tracking-wider text-ivory/80 flex items-center gap-1.5">
                <Gift className="w-3.5 h-3.5 text-gold" />
                Premios canjeables
              </h4>
            </div>
            <button
              type="button"
              onClick={addReward}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-gold/15 hover:bg-gold/25 border border-gold/30 text-gold text-xs font-bold transition-colors shrink-0"
            >
              <Plus className="w-3.5 h-3.5" /> Nuevo premio
            </button>
          </div>

          {rewards.length === 0 ? (
            <p className="text-xs text-ivory/40 text-center py-6 border border-dashed border-ivory/15 rounded-xl">
              Sin premios todavía. Ej: &quot;4 {labelShort} = 1 Sándwich gratis&quot; o &quot;10 {labelShort} = $2.000 OFF&quot;.
            </p>
          ) : (
            <div className="space-y-2">
              {rewards.map((rw, idx) => {
                const isOpen = openRewardId === rw.id;
                return (
                  <div key={rw.id} className="rounded-xl bg-navy/70 border border-ivory/12 overflow-hidden">
                    <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                      <button
                        type="button"
                        onClick={() => setOpenRewardId(isOpen ? null : rw.id)}
                        className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                      >
                        <Gift className="w-4 h-4 text-gold shrink-0" />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-ivory truncate">
                            {rw.name.trim() || 'Premio sin nombre'}
                          </p>
                          <p className="text-[11px] text-ivory/50 truncate">
                            <span className="text-gold font-semibold">{rw.pointsCost} {labelShort.toLowerCase()}</span> · {getRewardSummary(rw)}
                          </p>
                        </div>
                      </button>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => setRewards((prev) => prev.filter((item) => item.id !== rw.id))}
                          className="p-1.5 rounded-lg text-ivory/35 hover:text-red-400 hover:bg-red-500/10"
                          title="Eliminar premio"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setOpenRewardId(isOpen ? null : rw.id)}
                          className="p-1 text-ivory/45 hover:text-ivory"
                        >
                          <ChevronDown className={`w-4 h-4 transition-transform ${isOpen ? 'rotate-180 text-gold' : ''}`} />
                        </button>
                      </div>
                    </div>

                    {isOpen && (
                      <div className="px-3.5 pb-3.5 pt-2.5 border-t border-ivory/10 space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <div className="sm:col-span-2">
                            <label className="block text-[10px] text-ivory/45 mb-1">Nombre del premio</label>
                            <input
                              value={rw.name}
                              onChange={(e) =>
                                setRewards((prev) => prev.map((row, i) => (i === idx ? { ...row, name: e.target.value } : row)))
                              }
                              placeholder="Ej: 1 Sándwich gratis"
                              className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-lg px-3 py-1.5 text-xs text-ivory outline-none"
                            />
                          </div>
                          <div>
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
                              className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-lg px-2 py-1.5 text-xs font-bold text-gold text-center outline-none"
                            />
                          </div>
                        </div>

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

                        {rw.rewardType === 'FREE_ITEM' ? (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <div>
                              <label className="block text-[10px] text-ivory/45 mb-1">Categoría (opcional)</label>
                              <CustomSelect
                                value={rw.categoryId}
                                onChange={(id) =>
                                  setRewards((prev) =>
                                    prev.map((row, i) =>
                                      i === idx
                                        ? {
                                            ...row,
                                            categoryId: id,
                                            productId: '',
                                            targetName: categories.find((c) => c.id === id)?.name ?? '',
                                          }
                                        : row,
                                    ),
                                  )
                                }
                                placeholder="Cualquier categoría"
                                searchable={categories.length > 5}
                                buttonClassName="py-1.5 text-xs bg-navy border-ivory/15"
                                options={[
                                  { value: '', label: 'Cualquier categoría' },
                                  ...categories.map((c) => ({ value: c.id, label: c.name })),
                                ]}
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] text-ivory/45 mb-1">O producto puntual</label>
                              <CustomSelect
                                value={rw.productId}
                                onChange={(id) =>
                                  setRewards((prev) =>
                                    prev.map((row, i) =>
                                      i === idx
                                        ? {
                                            ...row,
                                            productId: id,
                                            categoryId: id ? '' : row.categoryId,
                                            targetName: products.find((p) => p.id === id)?.name ?? row.targetName,
                                          }
                                        : row,
                                    ),
                                  )
                                }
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
                          <div className="flex items-center gap-2 text-xs text-ivory/75">
                            <span>{rw.rewardType === 'DISCOUNT_FIXED' ? 'Descuento fijo ($):' : 'Porcentaje (%):'}</span>
                            <input
                              type="number"
                              min={1}
                              max={rw.rewardType === 'DISCOUNT_PERCENT' ? 100 : undefined}
                              value={rw.discountValue}
                              onChange={(e) =>
                                setRewards((prev) =>
                                  prev.map((row, i) => (i === idx ? { ...row, discountValue: Number(e.target.value) || 0 } : row)),
                                )
                              }
                              className="w-24 bg-navy border border-ivory/20 focus:border-gold rounded-lg px-2.5 py-1 text-xs font-bold text-ivory text-center outline-none"
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
      )}

      {/* Pie unificado (si está embebido en modal padre, el botón Guardar y cerrar del modal guarda todo junto) */}
      {(isEnabled || !embedded) && (
        <div className="px-5 py-3.5 border-t border-ivory/10 bg-navy/40 flex flex-wrap items-center justify-between gap-3">
          {isEnabled ? (
            <label className="inline-flex items-center gap-2 text-xs text-ivory/75 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={awardOnQrMenu}
                onChange={(e) => setAwardOnQrMenu(e.target.checked)}
                className="w-4 h-4 accent-gold cursor-pointer"
              />
              <span>Acreditar automáticamente en pedidos de <b>Carta Digital QR</b></span>
            </label>
          ) : (
            <span className="text-xs text-ivory/45">El programa de puntos está desactivado.</span>
          )}

          {!embedded && (
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gold hover:bg-gold-light text-navy font-bold text-sm disabled:opacity-50 transition-colors"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Guardar configuración
            </button>
          )}
        </div>
      )}
    </div>
  );
});

export default LoyaltySettingsCard;
