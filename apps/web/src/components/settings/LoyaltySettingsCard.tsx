'use client';

import { useEffect, useState } from 'react';
import { Gift, Plus, Trash2, Save, Loader2, Award, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';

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
        toast.error('Cada recompensa debe tener un nombre (ej: 1 Sándwich gratis)');
        return;
      }
      if (rw.pointsCost < 1) {
        toast.error('El costo en puntos de cada recompensa debe ser al menos 1');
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

  return (
    <div className="space-y-4">
      {/* 1. Activación y reglas generales */}
      <div className="bg-navy-light border border-gold/15 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-gold/10 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Award className="w-4 h-4 text-gold shrink-0" />
            <div>
              <h3 className="text-sm font-semibold text-ivory">Programa de Puntos y Recompensas</h3>
              <p className="text-[11px] text-ivory/45">
                Definí cómo acumulan puntos tus clientes en el POS y en la Carta Digital QR, y qué premios pueden canjear voluntariamente.
              </p>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={isEnabled}
            onClick={() => setIsEnabled((v) => !v)}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-bold border transition-colors ${
              isEnabled
                ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                : 'bg-white/5 border-ivory/15 text-ivory/50'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            {isEnabled ? 'Programa Activo' : 'Desactivado'}
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-ivory/60 mb-1">Nombre visible de los puntos</label>
              <input
                value={pointsLabel}
                onChange={(e) => setPointsLabel(e.target.value)}
                maxLength={30}
                placeholder="Ej: Puntos, Estrellas, Sellos..."
                className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3.5 py-2 text-sm text-ivory outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-ivory/60 mb-1">Modo de acumulación</label>
              <select
                value={earnMode}
                onChange={(e) => setEarnMode(e.target.value as 'AMOUNT' | 'ITEMS' | 'BOTH')}
                className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3.5 py-2 text-sm text-ivory outline-none"
              >
                <option value="AMOUNT">Por monto gastado (ej: 1 pto cada $1.000)</option>
                <option value="ITEMS">Por unidades de producto / categoría (ej: 1 pto por sándwich)</option>
                <option value="BOTH">Combinado (monto + unidades específicas)</option>
              </select>
            </div>
          </div>

          {(earnMode === 'AMOUNT' || earnMode === 'BOTH') && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-xl bg-navy/60 border border-ivory/10">
              <div>
                <label className="block text-[11px] font-semibold text-ivory/55 mb-1">Otorgar (puntos)</label>
                <input
                  type="number"
                  min={1}
                  value={pointsPerAmount}
                  onChange={(e) => setPointsPerAmount(Number(e.target.value) || 1)}
                  className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-2 text-sm text-ivory outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-ivory/55 mb-1">Cada cuántos pesos ($)</label>
                <input
                  type="number"
                  min={1}
                  step={100}
                  value={amountPerPoint}
                  onChange={(e) => setAmountPerPoint(Number(e.target.value) || 1000)}
                  className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-2 text-sm text-ivory outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-ivory/55 mb-1">Redondeo</label>
                <select
                  value={roundingMode}
                  onChange={(e) => setRoundingMode(e.target.value as 'FLOOR' | 'ROUND')}
                  className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-xl px-3 py-2 text-sm text-ivory outline-none"
                >
                  <option value="FLOOR">Hacia abajo (floor)</option>
                  <option value="ROUND">Al entero más cercano</option>
                </select>
              </div>
            </div>
          )}

          <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-navy/60 border border-ivory/10 cursor-pointer">
            <div>
              <p className="text-xs font-bold text-ivory">Acreditar puntos automáticamente en pedidos de Carta Digital QR</p>
              <p className="text-[11px] text-ivory/45">
                Identifica o crea al cliente por su WhatsApp y suma los puntos cuando el pedido se confirma/paga (revierte si se cancela).
              </p>
            </div>
            <input
              type="checkbox"
              checked={awardOnQrMenu}
              onChange={(e) => setAwardOnQrMenu(e.target.checked)}
              className="w-4 h-4 accent-gold cursor-pointer shrink-0"
            />
          </label>
        </div>
      </div>

      {/* 2. Reglas por producto o categoría (visible en ITEMS o BOTH) */}
      {(earnMode === 'ITEMS' || earnMode === 'BOTH') && (
        <div className="bg-navy-light border border-gold/15 rounded-2xl p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <h4 className="text-sm font-semibold text-ivory">Reglas por producto o categoría</h4>
              <p className="text-[11px] text-ivory/45">
                Ej: 1 punto por cada unidad vendida de la categoría &quot;Sándwiches&quot; o &quot;Cafés&quot;.
              </p>
            </div>
            <button
              type="button"
              onClick={addRule}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gold/15 hover:bg-gold/25 border border-gold/30 text-gold text-xs font-bold transition-colors"
            >
              <Plus className="w-3.5 h-3.5" /> Agregar regla
            </button>
          </div>

          {rules.length === 0 ? (
            <p className="text-xs text-ivory/40 text-center py-4 border border-dashed border-ivory/15 rounded-xl">
              Sin reglas por ítem todavía. Tocá &quot;Agregar regla&quot; para configurar cuántas unidades suman puntos.
            </p>
          ) : (
            <div className="space-y-2.5">
              {rules.map((r, idx) => (
                <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center p-3 rounded-xl bg-navy/60 border border-ivory/10">
                  <select
                    value={r.targetType}
                    onChange={(e) => {
                      const nextType = e.target.value as 'CATEGORY' | 'PRODUCT';
                      const first = nextType === 'CATEGORY' ? categories[0] : products[0];
                      setRules((prev) =>
                        prev.map((row, i) =>
                          i === idx
                            ? {
                                ...row,
                                targetType: nextType,
                                categoryId: nextType === 'CATEGORY' ? (first?.id ?? '') : '',
                                productId: nextType === 'PRODUCT' ? (first?.id ?? '') : '',
                                targetName: first?.name ?? '',
                              }
                            : row,
                        ),
                      );
                    }}
                    className="sm:col-span-3 bg-navy border border-ivory/15 rounded-lg px-2.5 py-2 text-xs text-ivory outline-none"
                  >
                    <option value="CATEGORY">Categoría</option>
                    <option value="PRODUCT">Producto</option>
                  </select>

                  <select
                    value={r.targetType === 'CATEGORY' ? r.categoryId : r.productId}
                    onChange={(e) => {
                      const id = e.target.value;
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
                    className="sm:col-span-5 bg-navy border border-ivory/15 rounded-lg px-2.5 py-2 text-xs text-ivory outline-none"
                  >
                    <option value="">Seleccionar...</option>
                    {(r.targetType === 'CATEGORY' ? categories : products).map((o) => (
                      <option key={o.id} value={o.id}>{o.name}</option>
                    ))}
                  </select>

                  <div className="sm:col-span-3 flex items-center gap-1.5">
                    <input
                      type="number"
                      min={1}
                      value={r.pointsPerUnit}
                      onChange={(e) =>
                        setRules((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, pointsPerUnit: Number(e.target.value) || 1 } : row)),
                        )
                      }
                      className="w-16 bg-navy border border-ivory/15 rounded-lg px-2 py-2 text-xs text-ivory text-center outline-none"
                    />
                    <span className="text-[11px] text-ivory/50 truncate">pts / u.</span>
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

      {/* 3. Catálogo de Recompensas (canje voluntario) */}
      <div className="bg-navy-light border border-gold/15 rounded-2xl p-5 space-y-3.5">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <Gift className="w-4 h-4 text-gold shrink-0" />
            <div>
              <h4 className="text-sm font-semibold text-ivory">Catálogo de Recompensas (canje voluntario)</h4>
              <p className="text-[11px] text-ivory/45">
                Los puntos nunca se descuentan solos: el cajero o cliente elige cuándo canjear un premio o seguir acumulando.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={addReward}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gold/15 hover:bg-gold/25 border border-gold/30 text-gold text-xs font-bold transition-colors"
          >
            <Plus className="w-3.5 h-3.5" /> Nueva recompensa
          </button>
        </div>

        {rewards.length === 0 ? (
          <p className="text-xs text-ivory/40 text-center py-4 border border-dashed border-ivory/15 rounded-xl">
            Todavía no cargaste recompensas. Ej: &quot;4 puntos = 1 Sándwich gratis&quot; o &quot;10 puntos = $2.000 de descuento&quot;.
          </p>
        ) : (
          <div className="space-y-3">
            {rewards.map((rw, idx) => (
              <div key={idx} className="p-3.5 rounded-xl bg-navy/60 border border-ivory/10 space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                  <input
                    value={rw.name}
                    onChange={(e) =>
                      setRewards((prev) => prev.map((row, i) => (i === idx ? { ...row, name: e.target.value } : row)))
                    }
                    placeholder="Nombre del premio (ej: 1 Sándwich gratis)"
                    className="sm:col-span-6 bg-navy border border-ivory/15 focus:border-gold rounded-lg px-3 py-2 text-xs text-ivory outline-none"
                  />
                  <div className="sm:col-span-3 flex items-center gap-1.5">
                    <input
                      type="number"
                      min={1}
                      value={rw.pointsCost}
                      onChange={(e) =>
                        setRewards((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, pointsCost: Number(e.target.value) || 1 } : row)),
                        )
                      }
                      className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-lg px-2.5 py-2 text-xs text-ivory text-center outline-none"
                    />
                    <span className="text-[11px] text-ivory/50 shrink-0">pts</span>
                  </div>
                  <div className="sm:col-span-3 flex items-center justify-between gap-1.5">
                    <select
                      value={rw.rewardType}
                      onChange={(e) =>
                        setRewards((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, rewardType: e.target.value as RewardDraft['rewardType'] } : row,
                          ),
                        )
                      }
                      className="flex-1 bg-navy border border-ivory/15 rounded-lg px-2 py-2 text-xs text-ivory outline-none"
                    >
                      <option value="FREE_ITEM">Ítem gratis</option>
                      <option value="DISCOUNT_FIXED">Descuento ($)</option>
                      <option value="DISCOUNT_PERCENT">Descuento (%)</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => setRewards((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-1.5 rounded-lg text-ivory/40 hover:text-red-400 hover:bg-red-500/10 shrink-0"
                      title="Eliminar recompensa"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {rw.rewardType === 'FREE_ITEM' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <select
                      value={rw.categoryId}
                      onChange={(e) => {
                        const catId = e.target.value;
                        const cat = categories.find((c) => c.id === catId);
                        setRewards((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, categoryId: catId, productId: '', targetName: cat?.name ?? '' } : row,
                          ),
                        );
                      }}
                      className="bg-navy border border-ivory/15 rounded-lg px-2.5 py-2 text-xs text-ivory outline-none"
                    >
                      <option value="">Cualquier categoría del ticket</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>Categoría: {c.name}</option>
                      ))}
                    </select>
                    <select
                      value={rw.productId}
                      onChange={(e) => {
                        const prodId = e.target.value;
                        const prod = products.find((p) => p.id === prodId);
                        setRewards((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, productId: prodId, categoryId: prodId ? '' : row.categoryId, targetName: prod?.name ?? row.targetName } : row,
                          ),
                        );
                      }}
                      className="bg-navy border border-ivory/15 rounded-lg px-2.5 py-2 text-xs text-ivory outline-none"
                    >
                      <option value="">O producto puntual (opcional)</option>
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>Producto: {p.name}</option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-ivory/55">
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
                      className="w-32 bg-navy border border-ivory/15 focus:border-gold rounded-lg px-3 py-1.5 text-xs text-ivory outline-none"
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Guardar */}
      <div className="flex justify-end">
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold shadow-lg shadow-gold/20 disabled:opacity-50 transition-colors"
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          Guardar programa de puntos
        </button>
      </div>
    </div>
  );
}
