'use client';

import { useState, useEffect, useRef } from 'react';
import dynamic from 'next/dynamic';
import {
  Package, Upload, Crop, Trash2, X, Plus, Loader2, Link2, Layers, Scale,
} from 'lucide-react';
import { isProtectedSystemTag } from '@/lib/product-tags';
import { TagIcon } from '@/components/ui/ProductTagBadge';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { ACTION_BTN } from '@/lib/color-system';
import {
  computeDisplayPrice,
  getCompatibleDisplayUnits,
  getDefaultDisplayUnitForBase,
  PRODUCT_UNIT_OPTIONS,
  type DisplayWeightUnit,
} from '@/lib/weight-display';
import type { PriceListItem } from '@/components/inventory/PriceListsModal';
import type { VariantDraft } from '@/components/inventory/ProductVariantsEditor';

const ProductVariantsEditor = dynamic(
  () => import('@/components/inventory/ProductVariantsEditor'),
  { ssr: false },
);

export interface ProductFormState {
  name: string;
  sku: string;
  barcode: string;
  description: string;
  imageUrl: string;
  price: string;
  costPrice: string;
  stock: string;
  minStock: string;
  defaultSupplierId: string;
  ivaRate: string;
  categoryId: string;
  extraCategoryIds: string[];
  menuTags: string[];
  isPromo: boolean;
  isService: boolean;
  isInternalSupply: boolean;
  showInMenu: boolean;
  durationMin: string;
  hasVariants: boolean;
  variants: VariantDraft[];
  priceOverrides: Record<string, string>;
  priceOverrideMargins: Record<string, string>;
  sellByWeight: boolean;
  unit: string;
  scalePlu: string;
  sellByPieceVariableWeight: boolean;
  estimatedPieceWeight: string;
  maxWeightMarginGrams: string;
  storageLocation: string;
  priceDisplayQty: string;
  priceDisplayUnit: DisplayWeightUnit;
  currency: 'ARS' | 'USD' | 'EUR';
}

interface Props {
  editMode: boolean;
  singularLabel: string;
  isGastroSuppliesOnly: boolean;
  isAdmin: boolean;
  tenant: any;
  form: ProductFormState;
  setForm: React.Dispatch<React.SetStateAction<ProductFormState>>;
  categories: Array<{ id: string; name: string }>;
  suppliers: Array<{ id: string; name: string }>;
  priceLists: PriceListItem[];
  availableTags: string[];
  newTagInput: string;
  setNewTagInput: (v: string) => void;
  savingTags: boolean;
  onAddCustomTag: () => void;
  onRemoveCustomTag: (tag: string) => void;
  onPhotoUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onOpenCrop: (src: string) => void;
  onOpenCategories: () => void;
  onDeleteCategory?: (cat: { id: string; name: string }) => void;
  onOpenPriceLists: () => void;
  onDelete?: () => void;
  onSave: () => void;
  onClose: () => void;
  saving: boolean;
  formError: string | null;
  scaleNotice?: string | null;
  autoFocusName?: boolean;
  onReadScaleNow?: () => void;
  readingScale?: boolean;
}

const fmt = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);

export default function ProductFormModal({
  editMode,
  singularLabel,
  isGastroSuppliesOnly,
  isAdmin,
  tenant,
  form,
  setForm,
  categories,
  suppliers,
  priceLists,
  availableTags,
  newTagInput,
  setNewTagInput,
  savingTags,
  onAddCustomTag,
  onRemoveCustomTag,
  onPhotoUpload,
  onOpenCrop,
  onOpenCategories,
  onDeleteCategory,
  onOpenPriceLists,
  onDelete,
  onSave,
  onClose,
  saving,
  formError,
  scaleNotice,
  autoFocusName,
  onReadScaleNow,
  readingScale,
}: Props) {
  const [tab, setTab] = useState<'basic' | 'pricing' | 'variants'>('basic');
  const [showUrlField, setShowUrlField] = useState(
    Boolean(form.imageUrl && !form.imageUrl.startsWith('data:')),
  );
  const [extraTaxPct, setExtraTaxPct] = useState<string>(() => {
    const iibb = Number(tenant?.iibbRate ?? 0);
    return Number.isFinite(iibb) && iibb > 0 ? String(iibb) : '0';
  });
  const [desiredMarginPct, setDesiredMarginPct] = useState<string>('');
  const nameInputRef = useRef<HTMLInputElement>(null);
  const priceInputRef = useRef<HTMLInputElement>(null);

  const isRI = (tenant?.taxCondition || 'MONOTRIBUTO') === 'RESPONSABLE_INSCRIPTO';
  const ivaRateNum = isRI
    ? (form.ivaRate === 'IVA_105' ? 10.5 : form.ivaRate === 'IVA_27' ? 27 : form.ivaRate === 'IVA_0' ? 0 : 21)
    : 0;
  const extraTaxNum = Math.max(0, Math.min(80, parseFloat(extraTaxPct) || 0));

  useEffect(() => {
    if (autoFocusName) {
      setTimeout(() => nameInputRef.current?.focus(), 60);
    }
  }, [autoFocusName]);

  const scaleEnabled = Boolean(tenant?.weighingScaleEnabled);
  const unit = scaleEnabled ? (form.unit || 'u') : 'u';
  const isFractionalUnit = scaleEnabled && unit !== 'u';

  const handleUnitChange = (nextUnit: string) => {
    if (nextUnit === 'piece_kg') {
      setForm((f) => ({
        ...f,
        unit: 'kg',
        sellByWeight: true,
        sellByPieceVariableWeight: true,
        estimatedPieceWeight: f.estimatedPieceWeight || '1',
        priceDisplayUnit: 'kg',
      }));
      return;
    }
    const fractional = nextUnit !== 'u';
    const compat = getCompatibleDisplayUnits(nextUnit);
    setForm((f) => ({
      ...f,
      unit: nextUnit,
      sellByWeight: fractional,
      sellByPieceVariableWeight: false,
      priceDisplayUnit: compat.some((c) => c.value === f.priceDisplayUnit)
        ? f.priceDisplayUnit
        : getDefaultDisplayUnitForBase(nextUnit),
      ...(fractional ? {} : { scalePlu: '', priceDisplayQty: '', estimatedPieceWeight: '', maxWeightMarginGrams: '' }),
    }));
  };

  // Modo unificado: 'PRODUCT' | 'SERVICE' | 'INTERNAL'
  const itemMode: 'PRODUCT' | 'SERVICE' | 'INTERNAL' = isGastroSuppliesOnly || form.isInternalSupply
    ? 'INTERNAL'
    : form.isService
      ? 'SERVICE'
      : 'PRODUCT';

  const setItemMode = (mode: 'PRODUCT' | 'SERVICE' | 'INTERNAL') => {
    if (mode === 'PRODUCT') {
      setForm((f) => ({ ...f, isService: false, isInternalSupply: false }));
    } else if (mode === 'SERVICE') {
      setForm((f) => ({ ...f, isService: true, isInternalSupply: false, hasVariants: false }));
      if (tab === 'variants') setTab('basic');
    } else {
      setForm((f) => ({ ...f, isService: false, isInternalSupply: true, showInMenu: false }));
    }
  };

  const priceNum = parseFloat(form.price);
  const costNum = parseFloat(form.costPrice);
  const hasPrice = Number.isFinite(priceNum) && priceNum > 0;
  const hasCost = Number.isFinite(costNum) && costNum > 0;
  const netPriceBeforeIva = hasPrice ? priceNum / (1 + ivaRateNum / 100) : 0;
  const ivaAmount = hasPrice ? priceNum - netPriceBeforeIva : 0;
  const extraTaxAmount = hasPrice ? (isRI ? netPriceBeforeIva : priceNum) * (extraTaxNum / 100) : 0;
  const netProfitAmount = hasPrice && hasCost ? (netPriceBeforeIva - extraTaxAmount - costNum) : null;
  const netMarginPct = netProfitAmount !== null && costNum > 0
    ? Math.round((netProfitAmount / costNum) * 1000) / 10
    : null;

  const applyDesiredMargin = (rawPct: string) => {
    setDesiredMarginPct(rawPct);
    const m = parseFloat(rawPct);
    if (!hasCost || !Number.isFinite(m) || m < 0) return;
    // Precio final tal que: precio/(1+iva) - impuestosExtra - costo = costo * (m/100)
    const targetNetAfterExtra = costNum * (1 + m / 100);
    const extraFactor = Math.max(0.05, 1 - extraTaxNum / 100);
    const neededPreIva = targetNetAfterExtra / extraFactor;
    const suggestedFinal = Math.round(neededPreIva * (1 + ivaRateNum / 100));
    if (Number.isFinite(suggestedFinal) && suggestedFinal > 0) {
      setForm((f) => ({ ...f, price: String(suggestedFinal) }));
    }
  };

  const variantStockSum = form.hasVariants && form.variants.length > 0
    ? form.variants.reduce((acc, v) => acc + (parseInt(v.stock) || 0), 0)
    : null;

  const titleLabel = itemMode === 'SERVICE'
    ? (editMode ? 'Editar servicio' : 'Nuevo servicio')
    : itemMode === 'INTERNAL'
      ? (editMode ? 'Editar insumo' : 'Nuevo insumo')
      : (editMode ? `Editar ${singularLabel.toLowerCase()}` : `Nuevo ${singularLabel.toLowerCase()}`);

  const modeHint = itemMode === 'INTERNAL'
    ? 'Uso interno (compras y recetas). No se muestra en POS ni Tienda.'
    : itemMode === 'SERVICE'
      ? 'Sin stock físico. Se sincroniza automáticamente con Turnos y Reservas.'
      : 'Visible en POS y Tienda Online mientras tenga stock.';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4">
      <div className="absolute inset-0 bg-black/65 backdrop-blur-sm" onClick={onClose} />

      <div className="relative w-full max-w-3xl max-h-[94vh] flex flex-col bg-navy border border-ivory/15 rounded-2xl shadow-2xl shadow-black/60 overflow-hidden">
        {/* Header limpio */}
        <div className="px-5 pt-3.5 pb-2.5 border-b border-ivory/10 space-y-2.5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-ivory leading-tight">{titleLabel}</h3>
              <p className="text-[11px] text-ivory/45 mt-0.5">{modeHint}</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-ivory/40 hover:text-ivory hover:bg-white/5 rounded-lg transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Switcher único de tipo + Pestañas minimalistas en una fila ordenada */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            {!isGastroSuppliesOnly && (
              <div className="inline-flex rounded-xl bg-white/[0.04] border border-ivory/10 p-0.5">
                {([
                  { key: 'PRODUCT',  label: 'Producto' },
                  { key: 'SERVICE',  label: 'Servicio' },
                  { key: 'INTERNAL', label: 'Insumo interno' },
                ] as const).map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setItemMode(opt.key)}
                    className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
                      itemMode === opt.key
                        ? 'bg-gold text-navy font-semibold'
                        : 'text-ivory/55 hover:text-ivory'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            <div className="flex items-center gap-4 border-b border-transparent">
              {([
                { key: 'basic' as const,    label: 'Básico', show: true },
                { key: 'pricing' as const,  label: 'Precios y Reposición', show: true },
                {
                  key: 'variants' as const,
                  label: `Variantes${form.hasVariants && form.variants.length > 0 ? ` (${form.variants.length})` : ''}`,
                  show: itemMode !== 'SERVICE',
                },
              ]).filter((t) => t.show).map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setTab(t.key)}
                  className={`pb-1 text-xs font-medium border-b-2 transition-colors ${
                    tab === t.key
                      ? 'border-gold text-ivory'
                      : 'border-transparent text-ivory/45 hover:text-ivory/80'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Body scrolleable limpio */}
        <div className="flex-1 overflow-y-auto px-5 py-3 space-y-3">
          {scaleNotice && (
            <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-emerald-500/12 border border-emerald-500/35 text-emerald-300 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <Scale className="w-4 h-4 shrink-0 text-emerald-400" />
                <span className="font-medium truncate">{scaleNotice}</span>
              </div>
              {onReadScaleNow && (
                <button
                  type="button"
                  onClick={onReadScaleNow}
                  disabled={readingScale}
                  className="shrink-0 px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-[11px] font-semibold text-emerald-200 transition-colors disabled:opacity-50"
                >
                  {readingScale ? 'Leyendo...' : 'Re-pesar'}
                </button>
              )}
            </div>
          )}

          {tab === 'basic' && (
            <>
              {/* Fila 1: Foto compacta + Nombre + SKU / Cód. barras */}
              <div className="flex flex-col sm:flex-row gap-3.5 items-start">
                <div className="flex sm:flex-col items-center gap-2 shrink-0">
                  <div className="w-20 h-20 rounded-xl bg-navy-light border border-ivory/15 overflow-hidden flex items-center justify-center relative group">
                    {form.imageUrl ? (
                      <>
                        <img src={form.imageUrl} alt="Foto" className="w-full h-full object-cover" />
                        <div className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => onOpenCrop(form.imageUrl)}
                            className="p-1 rounded-md bg-white/15 text-white hover:bg-white/25"
                            title="Recortar"
                          >
                            <Crop className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setForm((f) => ({ ...f, imageUrl: '' }))}
                            className="p-1 rounded-md bg-red-500/70 text-white hover:bg-red-500"
                            title="Quitar foto"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </>
                    ) : (
                      <Package className="w-6 h-6 text-ivory/25" />
                    )}
                  </div>
                  <div className="flex sm:flex-col items-center gap-1">
                    <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-[11px] font-medium text-ivory/80 cursor-pointer transition-colors">
                      <Upload className="w-3 h-3 text-gold" /> Subir
                      <input type="file" accept="image/*" onChange={onPhotoUpload} className="hidden" />
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowUrlField((v) => !v)}
                      className="inline-flex items-center gap-1 text-[10px] text-ivory/40 hover:text-ivory/75"
                    >
                      <Link2 className="w-2.5 h-2.5" /> {showUrlField ? 'Ocultar URL' : 'Pegar URL'}
                    </button>
                  </div>
                </div>

                <div className="flex-1 w-full space-y-2">
                  <div>
                    <label className="block text-[11px] font-medium text-ivory/55 mb-1">Nombre *</label>
                    <input
                      ref={nameInputRef}
                      value={form.name}
                      onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                      placeholder={itemMode === 'SERVICE' ? 'Ej: Corte + Lavado / Service técnico' : 'Ej: Amoladora Angular 115mm'}
                      className="w-full bg-navy-light border border-ivory/15 focus:border-gold/50 text-ivory placeholder-ivory/25 text-sm rounded-xl px-3.5 py-1.5 outline-none transition-colors"
                    />
                  </div>
                  {itemMode !== 'SERVICE' && (
                    <div className={`grid grid-cols-2 ${scaleEnabled ? 'sm:grid-cols-3' : ''} gap-2`}>
                      <div>
                        <label className="block text-[11px] font-medium text-ivory/55 mb-1">SKU <span className="text-ivory/30">(opc.)</span></label>
                        <input
                          value={form.sku}
                          onChange={(e) => setForm((f) => ({ ...f, sku: e.target.value }))}
                          placeholder="PROD-001"
                          className="w-full bg-navy-light border border-ivory/15 focus:border-gold/50 text-ivory placeholder-ivory/25 text-xs rounded-xl px-3 py-1.5 outline-none transition-colors"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-ivory/55 mb-1">Código de barras <span className="text-ivory/30">(opc.)</span></label>
                        <input
                          data-barcode-field="true"
                          value={form.barcode}
                          onChange={(e) => setForm((f) => ({ ...f, barcode: e.target.value }))}
                          onFocus={(e) => e.currentTarget.select()}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') e.preventDefault();
                          }}
                          placeholder="EAN-13 / UPC (escaneá para sobreescribir)"
                          className="w-full bg-navy-light border border-ivory/15 focus:border-gold/50 text-ivory placeholder-ivory/25 text-xs font-mono rounded-xl px-3 py-1.5 outline-none transition-colors"
                        />
                      </div>
                      {scaleEnabled && (
                        <div className="col-span-2 sm:col-span-1">
                          <div className="flex items-center justify-between mb-1">
                            <label className="text-[11px] font-medium text-ivory/55 flex items-center gap-1">
                              <Scale className="w-3 h-3 text-gold" /> Unidad
                            </label>
                            {isFractionalUnit && onReadScaleNow && (
                              <button
                                type="button"
                                onClick={onReadScaleNow}
                                disabled={readingScale}
                                className="text-[10px] font-semibold text-emerald-400 hover:underline disabled:opacity-50"
                                title="Leer peso actual desde la balanza conectada"
                              >
                                {readingScale ? 'Leyendo...' : 'Leer balanza'}
                              </button>
                            )}
                          </div>
                          <CustomSelect
                            value={form.sellByPieceVariableWeight ? 'piece_kg' : unit}
                            onChange={handleUnitChange}
                            options={[
                              ...PRODUCT_UNIT_OPTIONS.map((opt) => ({
                                value: opt.value,
                                label: opt.label,
                              })),
                              { value: 'piece_kg', label: 'Pieza / Unidad (Stock en u. · Venta por kg)' },
                            ]}
                            buttonClassName="!py-1.5 !px-2.5 !text-xs !font-medium !rounded-xl !border-ivory/15"
                          />
                        </div>
                      )}
                    </div>
                  )}
                  {scaleEnabled && form.sellByPieceVariableWeight && itemMode === 'PRODUCT' && (
                    <div className="rounded-xl border border-gold/25 bg-gold/[0.06] p-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="sm:col-span-2 text-[11px] text-gold font-semibold">
                        Modo dual activo: el stock se controla en <strong>piezas / unidades</strong> y el precio (+ Listas de Precios) se calcula <strong>por kg al pesar</strong>.
                      </div>
                      <div>
                        <label className="block text-[10px] text-ivory/60 mb-1">Peso promedio por pieza (kg)</label>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={form.estimatedPieceWeight}
                          onChange={(e) => setForm((f) => ({ ...f, estimatedPieceWeight: e.target.value }))}
                          placeholder="Ej: 1.0"
                          className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-lg px-2.5 py-1.5 text-xs text-ivory outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-ivory/60 mb-1">Margen máx. superior en Tienda Online (g)</label>
                        <input
                          type="number"
                          min="0"
                          step="10"
                          value={form.maxWeightMarginGrams}
                          onChange={(e) => setForm((f) => ({ ...f, maxWeightMarginGrams: e.target.value.replace(/\D/g, '') }))}
                          placeholder="Ej: 300 (+300g máx.)"
                          className="w-full bg-navy border border-ivory/15 focus:border-gold rounded-lg px-2.5 py-1.5 text-xs text-ivory outline-none"
                        />
                      </div>
                    </div>
                  )}
                  {showUrlField && (
                    <input
                      value={form.imageUrl.startsWith('data:') ? '' : form.imageUrl}
                      onChange={(e) => setForm((f) => ({ ...f, imageUrl: e.target.value }))}
                      placeholder="https://... (URL de imagen)"
                      className="w-full bg-navy-light border border-ivory/15 focus:border-gold/50 text-ivory placeholder-ivory/25 text-xs rounded-xl px-3 py-1.5 outline-none"
                    />
                  )}
                </div>
              </div>

              {/* Fila 2: Stock y Stock mínimo (o Duración en servicios) — Precio y Costo viven en Precios y Reposición */}
              <div className={`grid grid-cols-1 ${itemMode === 'SERVICE' ? 'sm:grid-cols-2' : 'sm:grid-cols-2'} gap-2.5`}>
                {itemMode === 'SERVICE' ? (
                  <div>
                    <label className="block text-[11px] font-medium text-ivory/55 mb-1">Duración (min)</label>
                    <input
                      type="number"
                      min={1}
                      value={form.durationMin}
                      onChange={(e) => setForm((f) => ({ ...f, durationMin: e.target.value }))}
                      placeholder="Ej: 45"
                      className="w-full bg-navy-light border border-ivory/15 focus:border-gold/50 text-ivory placeholder-ivory/25 text-sm tabular-nums rounded-xl px-3 py-2 outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                    />
                  </div>
                ) : (
                  <>
                    <div>
                      <label className="block text-[11px] font-medium text-ivory/55 mb-1">
                        {variantStockSum !== null
                          ? 'Stock (variantes)'
                          : form.sellByPieceVariableWeight
                            ? 'Stock (en piezas / unidades)'
                            : isFractionalUnit
                              ? `Stock (${unit})`
                              : 'Stock'}
                      </label>
                      {variantStockSum !== null ? (
                        <button
                          type="button"
                          onClick={() => setTab('variants')}
                          className="w-full text-left bg-white/[0.04] border border-ivory/15 hover:border-gold/40 text-ivory/80 text-sm tabular-nums rounded-xl px-3 py-2 transition-colors"
                          title="Editá el stock desde la pestaña Variantes"
                        >
                          {variantStockSum} {unit === 'u' ? 'u.' : unit}
                        </button>
                      ) : (
                        <input
                          type="number"
                          min={0}
                          step={isFractionalUnit ? 'any' : '1'}
                          value={form.stock}
                          onChange={(e) => setForm((f) => ({ ...f, stock: e.target.value }))}
                          className="w-full bg-navy-light border border-ivory/15 focus:border-gold/50 text-ivory text-sm tabular-nums rounded-xl px-3 py-2 outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                        />
                      )}
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-ivory/55 mb-1" title="Avisa cuando el stock cae por debajo">
                        {isFractionalUnit ? `Stock mínimo (${unit})` : 'Stock mínimo'}
                      </label>
                      <input
                        type="number"
                        min={0}
                        step={isFractionalUnit ? 'any' : '1'}
                        value={form.minStock}
                        onChange={(e) => setForm((f) => ({ ...f, minStock: e.target.value }))}
                        placeholder="0"
                        className="w-full bg-navy-light border border-ivory/15 focus:border-gold/50 text-ivory placeholder-ivory/25 text-sm tabular-nums rounded-xl px-3 py-2 outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                      />
                    </div>
                  </>
                )}
              </div>

              {/* Fila 3: Categorías */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-[11px] font-medium text-ivory/55">Categorías</label>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={onOpenCategories}
                      className="text-[11px] font-medium text-gold hover:underline"
                    >
                      + Nueva
                    </button>
                  )}
                </div>
                {categories.length === 0 ? (
                  <button
                    type="button"
                    onClick={onOpenCategories}
                    className="w-full py-2 px-3 rounded-xl bg-white/[0.03] hover:bg-white/[0.06] border border-dashed border-ivory/20 text-ivory/60 text-xs flex items-center justify-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5 text-gold" /> Crear primera categoría
                  </button>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {categories.map((c) => {
                      const isPrimary = form.categoryId === c.id;
                      const isExtra = form.extraCategoryIds.includes(c.id);
                      const selected = isPrimary || isExtra;
                      return (
                        <span
                          key={c.id}
                          className={`inline-flex items-center gap-1 py-1 pl-2.5 ${isAdmin && onDeleteCategory ? 'pr-1.5' : 'pr-2.5'} rounded-full text-xs font-medium border transition-colors ${
                            selected
                              ? 'bg-gold text-navy border-gold font-semibold'
                              : 'bg-white/[0.03] text-ivory/65 border-ivory/15 hover:border-ivory/35'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setForm((f) => {
                                if (selected) {
                                  if (isPrimary) {
                                    const [nextPrimary, ...rest] = f.extraCategoryIds;
                                    return { ...f, categoryId: nextPrimary ?? '', extraCategoryIds: rest };
                                  }
                                  return { ...f, extraCategoryIds: f.extraCategoryIds.filter((id) => id !== c.id) };
                                }
                                if (!f.categoryId) return { ...f, categoryId: c.id };
                                return { ...f, extraCategoryIds: [...f.extraCategoryIds, c.id] };
                              });
                            }}
                          >
                            {c.name}
                          </button>
                          {isAdmin && onDeleteCategory && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onDeleteCategory(c);
                              }}
                              title={`Eliminar categoría "${c.name}"`}
                              aria-label={`Eliminar categoría ${c.name}`}
                              className={`inline-flex p-0.5 rounded-full transition-colors ${
                                selected
                                  ? 'hover:bg-navy/20 text-navy/75 hover:text-navy'
                                  : 'hover:bg-red-500/20 text-ivory/45 hover:text-red-300'
                              }`}
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Fila 4: Etiquetas sobrias (la X solo en hover para no confundir selección) */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="text-[11px] font-medium text-ivory/55">Etiquetas</label>
                  <div className="flex items-center gap-1">
                    <input
                      value={newTagInput}
                      onChange={(e) => setNewTagInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          onAddCustomTag();
                        }
                      }}
                      maxLength={30}
                      placeholder="Nueva etiqueta..."
                      className="w-32 bg-navy-light border border-ivory/15 focus:border-gold/50 rounded-lg px-2 py-1 text-[11px] text-ivory placeholder-ivory/30 outline-none"
                    />
                    <button
                      type="button"
                      disabled={savingTags || !newTagInput.trim()}
                      onClick={onAddCustomTag}
                      className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-[11px] font-medium text-ivory/75 disabled:opacity-35"
                    >
                      +
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {availableTags.map((tag) => {
                    const active = form.menuTags.includes(tag);
                    const isProtected = isProtectedSystemTag(tag);
                    return (
                      <span
                        key={tag}
                        className={`group inline-flex items-center gap-1 py-1 px-2.5 rounded-full text-xs border transition-colors ${
                          active
                            ? 'bg-gold/15 text-gold border-gold/50 font-semibold'
                            : 'bg-white/[0.03] text-ivory/60 border-ivory/15 hover:border-ivory/30'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setForm((f) => ({
                              ...f,
                              menuTags: active ? f.menuTags.filter((t) => t !== tag) : [...f.menuTags, tag],
                            }))
                          }
                          className="inline-flex items-center gap-1"
                        >
                          <TagIcon tag={tag} className="w-3 h-3 shrink-0" />
                          {tag}
                        </button>
                        {!isProtected && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onRemoveCustomTag(tag);
                            }}
                            title={`Eliminar etiqueta "${tag}"`}
                            aria-label={`Eliminar etiqueta ${tag}`}
                            className="inline-flex p-0.5 rounded-full hover:bg-red-500/20 text-ivory/45 hover:text-red-300 transition-colors"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </span>
                    );
                  })}
                </div>
              </div>

              {/* Fila 5: Descripción + Destacar en una fila compacta */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                <input
                  value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                  placeholder="Descripción opcional (visible en Tienda Online / Carta)..."
                  className="flex-1 bg-navy-light border border-ivory/15 focus:border-gold/50 text-ivory placeholder-ivory/25 text-xs rounded-xl px-3 py-2 outline-none"
                />
                {itemMode !== 'INTERNAL' && (
                  <label className="inline-flex items-center gap-2 text-xs text-ivory/70 cursor-pointer select-none shrink-0">
                    <input
                      type="checkbox"
                      checked={form.isPromo}
                      onChange={(e) => setForm((f) => ({ ...f, isPromo: e.target.checked }))}
                      className="accent-gold rounded"
                    />
                    Destacar en promociones
                  </label>
                )}
              </div>
            </>
          )}

          {tab === 'pricing' && (
            <div className="space-y-3.5">
              {/* Bloque unificado: Precio de venta + Costo + Impuestos + Ganancia neta */}
              <div className="rounded-xl border border-ivory/15 p-3.5 space-y-3 bg-white/[0.025]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-ivory">Costo, margen y precio de venta</p>
                    <p className="text-[11px] text-ivory/45">
                      {itemMode === 'INTERNAL'
                        ? 'Cargá el costo de reposición del insumo.'
                        : 'Si cargás solo Costo, se usa ese valor como precio en todo el sistema (incluido el sitio web). Si agregás Margen o Precio de venta, se muestra el Precio de venta.'}
                    </p>
                  </div>
                </div>

                <div className={`grid grid-cols-1 ${itemMode === 'INTERNAL' ? 'sm:grid-cols-2' : 'sm:grid-cols-3'} gap-2.5`}>
                  {/* 1° Costo unitario */}
                  <div>
                    <label className="block text-[11px] font-semibold text-ivory/75 mb-1">
                      Costo unitario {itemMode === 'INTERNAL' ? '*' : <span className="text-ivory/35 font-normal">(opc.)</span>}
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-ivory/40 text-xs">$</span>
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={form.costPrice}
                        onChange={(e) => setForm((f) => ({ ...f, costPrice: e.target.value }))}
                        placeholder="0"
                        className="w-full bg-navy-light border border-ivory/15 focus:border-gold/50 text-ivory placeholder-ivory/25 text-sm font-semibold tabular-nums rounded-xl pl-7 pr-3 py-2 outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                      />
                    </div>
                  </div>

                  {/* 2° Margen de ganancia (%) */}
                  {itemMode !== 'INTERNAL' && (
                    <div>
                      <label className="block text-[11px] font-semibold text-ivory/75 mb-1">
                        Margen de ganancia <span className="text-ivory/35 font-normal">(calcula precio)</span>
                      </label>
                      <div className="relative">
                        <input
                          type="number"
                          min={0}
                          step="1"
                          value={desiredMarginPct}
                          disabled={!hasCost}
                          onChange={(e) => applyDesiredMargin(e.target.value)}
                          placeholder={hasCost ? 'Ej: 50' : 'Cargá costo'}
                          className="w-full bg-navy-light border border-ivory/15 focus:border-gold/50 text-ivory placeholder-ivory/25 text-sm tabular-nums rounded-xl pl-3 pr-7 py-2 outline-none disabled:opacity-45 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                        />
                        <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ivory/40 text-xs">%</span>
                      </div>
                    </div>
                  )}

                  {/* 3° Precio de venta */}
                  {itemMode !== 'INTERNAL' && (
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[11px] font-semibold text-ivory/80">
                          {isFractionalUnit ? `Precio de venta / ${unit}` : 'Precio de venta'}
                          {!hasCost && <span className="text-gold"> *</span>}
                        </label>
                        {tenant?.multiCurrencyEnabled && (
                          <div className="inline-flex rounded bg-white/5 p-0.5">
                            {(['ARS', 'USD', 'EUR'] as const).map((cur) => (
                              <button
                                key={cur}
                                type="button"
                                onClick={() => setForm((f) => ({ ...f, currency: cur }))}
                                className={`px-1 rounded text-[9px] font-bold ${
                                  form.currency === cur ? 'bg-gold text-navy' : 'text-ivory/45'
                                }`}
                              >
                                {cur}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                      <div className="relative">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gold text-xs font-bold">
                          {form.currency === 'EUR' ? '€' : '$'}
                        </span>
                        <input
                          ref={priceInputRef}
                          type="number"
                          min={0}
                          step="any"
                          value={form.price}
                          onChange={(e) => {
                            setDesiredMarginPct('');
                            setForm((f) => ({ ...f, price: e.target.value }));
                          }}
                          placeholder={hasCost ? `${costNum} (usa costo)` : '0'}
                          className={`w-full bg-navy-light border border-gold/35 focus:border-gold text-ivory placeholder-ivory/35 text-sm font-semibold tabular-nums rounded-xl pl-7 ${isFractionalUnit ? 'pr-10' : 'pr-3'} py-2 outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none`}
                        />
                        {isFractionalUnit && (
                          <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-semibold text-gold/80 pointer-events-none">
                            /{unit}
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Aviso inteligente si el comercio tiene una Lista de Precios por defecto sobre Costo */}
                {(() => {
                  const defaultCostList = itemMode !== 'INTERNAL'
                    ? priceLists.find((pl) => pl.isDefault && (pl as { baseSource?: string }).baseSource === 'COST')
                    : undefined;
                  if (!defaultCostList) return null;
                  const pct = Number(defaultCostList.adjustmentPct || 0);
                  const previewVal = hasCost ? Math.round(costNum * (1 + pct / 100) * 100) / 100 : null;
                  return (
                    <div className="px-3 py-2 rounded-xl bg-sky-500/10 border border-sky-400/30 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="text-sky-200">
                        Lista por defecto sobre costo: <strong>{defaultCostList.name}</strong> ({pct >= 0 ? `+${pct}%` : `${pct}%`}) — podés cargar solo Costo y dejar Precio de venta vacío.
                      </span>
                      {previewVal !== null && (
                        <span className="font-bold text-gold tabular-nums shrink-0">
                          Auto: {fmt(previewVal)}
                        </span>
                      )}
                    </div>
                  );
                })()}

                {/* Impuestos + Proveedor habitual */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                  {isRI && (
                    <div>
                      <label className="block text-[11px] font-medium text-ivory/55 mb-1">
                        IVA incluido en precio
                      </label>
                      <CustomSelect
                        value={form.ivaRate}
                        onChange={(v) => setForm((f) => ({ ...f, ivaRate: v }))}
                        options={[
                          { value: 'IVA_21', label: '21% (General)' },
                          { value: 'IVA_105', label: '10,5% (Reducida)' },
                          { value: 'IVA_27', label: '27% (Servicios especiales)' },
                          { value: 'IVA_0', label: '0% (Exento)' },
                        ]}
                        buttonClassName="!py-2 !px-3 !text-xs !rounded-xl !border-ivory/15"
                      />
                    </div>
                  )}

                  {itemMode !== 'INTERNAL' && (
                    <div>
                      <label className="block text-[11px] font-medium text-ivory/55 mb-1">
                        Otros impuestos / tasas (%) <span className="text-ivory/30">(opc.)</span>
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={80}
                        step="0.5"
                        value={extraTaxPct}
                        onChange={(e) => setExtraTaxPct(e.target.value)}
                        placeholder="Ej: 3 (IIBB)"
                        className="w-full bg-navy-light border border-ivory/15 focus:border-gold/50 text-ivory text-xs tabular-nums rounded-xl px-3 py-2 outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                      />
                    </div>
                  )}

                  {itemMode !== 'SERVICE' && (
                    <div className={!isRI && itemMode !== 'INTERNAL' ? 'sm:col-span-2' : ''}>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[11px] font-medium text-ivory/55">Proveedor habitual</label>
                        <a href="/proveedores" className="text-[10px] font-semibold text-gold hover:underline">
                          + Proveedores
                        </a>
                      </div>
                      {suppliers.length === 0 ? (
                        <a
                          href="/proveedores"
                          className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-gold/12 hover:bg-gold/20 border border-gold/40 text-gold text-xs font-bold transition-colors"
                        >
                          <Plus className="w-3.5 h-3.5" /> Cargar primer proveedor
                        </a>
                      ) : (
                        <CustomSelect
                          value={form.defaultSupplierId}
                          onChange={(v) => setForm((f) => ({ ...f, defaultSupplierId: v }))}
                          searchable={suppliers.length > 5}
                          options={[
                            { value: '', label: 'Sin proveedor asignado' },
                            ...suppliers.map((s) => ({ value: s.id, label: s.name })),
                          ]}
                          buttonClassName="!py-2 !px-3 !text-xs !rounded-xl !border-ivory/15"
                        />
                      )}
                    </div>
                  )}
                </div>

                {/* Resumen en vivo de ganancia neta */}
                {itemMode !== 'INTERNAL' && netProfitAmount !== null && netMarginPct !== null && (
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-navy/70 border border-ivory/10 text-xs">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-ivory/55 tabular-nums">
                      {isRI && ivaAmount > 0 && <span>IVA ({ivaRateNum}%): -{fmt(ivaAmount)}</span>}
                      {extraTaxAmount > 0 && <span>Otros imp. ({extraTaxNum}%): -{fmt(extraTaxAmount)}</span>}
                      <span>Costo: -{fmt(costNum)}</span>
                    </div>
                    <div className={`font-bold tabular-nums ${netProfitAmount >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                      Ganancia neta: {fmt(netProfitAmount)} ({netMarginPct >= 0 ? `+${netMarginPct}%` : `${netMarginPct}%`})
                    </div>
                  </div>
                )}
              </div>

              {/* Listas de precios */}
              {itemMode !== 'INTERNAL' && (
                <div className="rounded-xl border border-ivory/10 p-3.5 space-y-2.5 bg-white/[0.02]">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-ivory">Listas de precios</p>
                      <p className="text-[11px] text-ivory/45">
                        Si dejás vacío, se calcula automáticamente con el % de la lista.
                      </p>
                    </div>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={onOpenPriceLists}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-gold hover:underline shrink-0"
                      >
                        <Layers className="w-3 h-3" /> Administrar listas
                      </button>
                    )}
                  </div>

                  {priceLists.length === 0 ? (
                    <p className="text-[11px] text-ivory/40 py-2">
                      Todavía no tenés listas creadas (ej: Efectivo -10%, Mayorista). Podés crearlas desde “Administrar listas”.
                    </p>
                  ) : (
                    <div className="divide-y divide-ivory/10">
                      {priceLists.map((pl) => {
                        const pct = Number(pl.adjustmentPct || 0);
                        const isCostBase = (pl as { baseSource?: string }).baseSource === 'COST';
                        const effectiveBase = isCostBase && hasCost
                          ? costNum
                          : (Number.isFinite(priceNum) && priceNum > 0 ? priceNum : (hasCost ? costNum : 0));
                        const customMarginStr = form.priceOverrideMargins?.[pl.id] ?? '';
                        const customMarginNum = customMarginStr.trim() !== '' && Number.isFinite(Number(customMarginStr))
                          ? Number(customMarginStr)
                          : null;
                        const activePct = customMarginNum !== null ? customMarginNum : pct;
                        const autoPrice = effectiveBase > 0
                          ? Math.round(effectiveBase * (1 + activePct / 100) * 100) / 100
                          : null;
                        return (
                          <div key={pl.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div className="min-w-0">
                              <span className="text-xs font-medium text-ivory">{pl.name}</span>
                              <span className="ml-2 text-[11px] text-ivory/45 tabular-nums">
                                ({customMarginNum !== null
                                  ? `${customMarginNum >= 0 ? `+${customMarginNum}%` : `${customMarginNum}%`} puntual`
                                  : pct > 0 ? `+${pct}%` : pct < 0 ? `${pct}%` : 'base'} {isCostBase ? 's/ costo' : 's/ precio'}
                                {autoPrice !== null ? ` · ${fmt(autoPrice)}` : ''})
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <div className="relative w-24">
                                <input
                                  type="number"
                                  min={-99}
                                  max={1000}
                                  step="any"
                                  value={customMarginStr}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setForm((f) => ({
                                      ...f,
                                      priceOverrideMargins: { ...(f.priceOverrideMargins ?? {}), [pl.id]: val },
                                      ...(val.trim() !== '' ? { priceOverrides: { ...f.priceOverrides, [pl.id]: '' } } : {}),
                                    }));
                                  }}
                                  placeholder={`${pct}%`}
                                  title="Porcentaje/margen puntual para este producto en esta lista"
                                  className="w-full bg-navy-light border border-ivory/15 focus:border-gold/50 rounded-lg pl-2 pr-6 py-1 text-xs tabular-nums text-ivory placeholder-ivory/30 outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                />
                                <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[11px] text-ivory/35">%</span>
                              </div>
                              <span className="text-[10px] text-ivory/30">o</span>
                              <div className="relative w-28">
                                <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[11px] text-ivory/35">$</span>
                                <input
                                  type="number"
                                  min={0}
                                  step="any"
                                  value={form.priceOverrides[pl.id] ?? ''}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setForm((f) => ({
                                      ...f,
                                      priceOverrides: { ...f.priceOverrides, [pl.id]: val },
                                      ...(val.trim() !== '' ? { priceOverrideMargins: { ...(f.priceOverrideMargins ?? {}), [pl.id]: '' } } : {}),
                                    }));
                                  }}
                                  placeholder={autoPrice !== null ? String(autoPrice) : 'Auto'}
                                  title="Precio fijo puntual en pesos para este producto en esta lista"
                                  className="w-full bg-navy-light border border-ivory/15 focus:border-gold/50 rounded-lg pl-6 pr-2 py-1 text-xs tabular-nums text-ivory placeholder-ivory/30 outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                />
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Opciones de balanza / PLU / exhibición (solo si está habilitada en Configuración y la unidad no es 'u') */}
              {scaleEnabled && isFractionalUnit && itemMode === 'PRODUCT' && (
                <div className="rounded-xl border border-ivory/10 p-3.5 space-y-2.5 bg-white/[0.02]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-ivory flex items-center gap-1.5">
                      <Scale className="w-3.5 h-3.5 text-gold" />
                      Balanza y exhibición por {unit}
                    </span>
                    <span className="text-[10px] text-ivory/45">Opcional</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-ivory/10">
                    <div>
                      <label className="block text-[10px] text-ivory/50 mb-1">PLU balanza (5 díg.)</label>
                      <input
                        value={form.scalePlu}
                        onChange={(e) => setForm((f) => ({ ...f, scalePlu: e.target.value.replace(/\D/g, '').slice(0, 5) }))}
                        placeholder="00123"
                        className="w-full bg-navy-light border border-ivory/15 rounded-lg px-2 py-1.5 text-xs font-mono text-ivory outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-ivory/50 mb-1">Mostrar en tienda por</label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={form.priceDisplayQty}
                        onChange={(e) => setForm((f) => ({ ...f, priceDisplayQty: e.target.value }))}
                        placeholder="Ej: 100"
                        className="w-full bg-navy-light border border-ivory/15 rounded-lg px-2 py-1.5 text-xs text-ivory outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-ivory/50 mb-1">Unidad vista</label>
                      <CustomSelect
                        value={form.priceDisplayUnit}
                        onChange={(v) => setForm((f) => ({ ...f, priceDisplayUnit: v as DisplayWeightUnit }))}
                        options={getCompatibleDisplayUnits(form.unit).map((opt) => ({
                          value: opt.value,
                          label: opt.label,
                        }))}
                        buttonClassName="!py-1.5 !px-2 !text-xs !rounded-lg !border-ivory/15"
                      />
                    </div>
                    {Number.isFinite(priceNum) && priceNum > 0 && form.priceDisplayQty && (
                      <div className="col-span-full text-[11px] text-gold tabular-nums">
                        Vista en tienda: {fmt(computeDisplayPrice(priceNum, form.unit, form.priceDisplayQty, form.priceDisplayUnit).displayPrice)} / {computeDisplayPrice(priceNum, form.unit, form.priceDisplayQty, form.priceDisplayUnit).unitLabel}
                      </div>
                    )}
                  </div>

                  {/* Modo dual: se pide por pieza/unidad y se cobra por peso real + cota máxima en Tienda Online */}
                  <div className="pt-2.5 border-t border-ivory/10 space-y-2.5">
                    <label className="flex items-start justify-between gap-3 cursor-pointer">
                      <div>
                        <span className="text-xs font-semibold text-ivory">Por pieza / unidad con peso variable</span>
                        <p className="text-[10px] text-ivory/45 mt-0.5">
                          Ideal para quesos, hormas o cortes: el cliente pide por pieza y en depósito se carga el peso real.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setForm((f) => ({ ...f, sellByPieceVariableWeight: !f.sellByPieceVariableWeight }))}
                        className={`relative w-10 h-5 rounded-full transition-colors flex-shrink-0 mt-0.5 ${
                          form.sellByPieceVariableWeight ? 'bg-gold' : 'bg-white/15'
                        }`}
                      >
                        <span
                          className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-navy shadow transition-transform ${
                            form.sellByPieceVariableWeight ? 'translate-x-5' : ''
                          }`}
                        />
                      </button>
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {form.sellByPieceVariableWeight && (
                        <div>
                          <label className="block text-[10px] text-ivory/50 mb-1">Peso estimado por pieza ({unit})</label>
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={form.estimatedPieceWeight}
                            onChange={(e) => setForm((f) => ({ ...f, estimatedPieceWeight: e.target.value }))}
                            placeholder="Ej: 1.0"
                            className="w-full bg-navy-light border border-ivory/15 rounded-lg px-2 py-1.5 text-xs text-ivory outline-none"
                          />
                        </div>
                      )}
                      <div>
                        <label className="block text-[10px] text-ivory/50 mb-1">Margen máximo superior en Tienda Online (g)</label>
                        <input
                          type="number"
                          min="0"
                          step="10"
                          value={form.maxWeightMarginGrams}
                          onChange={(e) => setForm((f) => ({ ...f, maxWeightMarginGrams: e.target.value.replace(/\D/g, '') }))}
                          placeholder="Ej: 300 (+300g máx.)"
                          className="w-full bg-navy-light border border-ivory/15 rounded-lg px-2 py-1.5 text-xs text-ivory outline-none"
                        />
                      </div>
                    </div>
                    {Number.isFinite(priceNum) && priceNum > 0 && Number(form.maxWeightMarginGrams) > 0 && (
                      <div className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-lg px-2.5 py-1.5 tabular-nums">
                        {(() => {
                          const baseKg = form.sellByPieceVariableWeight && Number(form.estimatedPieceWeight) > 0 ? Number(form.estimatedPieceWeight) : 1;
                          const maxKg = baseKg + Number(form.maxWeightMarginGrams) / 1000;
                          const estPrice = Math.round(priceNum * baseKg);
                          const maxPrice = Math.round(priceNum * maxKg);
                          return `En Tienda Online: Precio aprox. ${fmt(estPrice)} · Máximo estimado (+${form.maxWeightMarginGrams}g): ${fmt(maxPrice)}`;
                        })()}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Ubicación física dentro del local/depósito (opt-in si hay ubicaciones cargadas en Configuración) */}
              {Array.isArray(tenant?.storageLocations) && tenant.storageLocations.length > 0 && itemMode !== 'SERVICE' && (
                <div className="rounded-xl border border-ivory/10 p-3.5 bg-white/[0.02] space-y-1.5">
                  <label className="block text-xs font-semibold text-ivory">Ubicación en local / depósito</label>
                  <CustomSelect
                    value={form.storageLocation || ''}
                    onChange={(v) => setForm((f) => ({ ...f, storageLocation: v }))}
                    options={[
                      { value: '', label: 'Sin ubicación asignada' },
                      ...tenant.storageLocations.map((loc: string) => ({ value: loc, label: loc })),
                    ]}
                    buttonClassName="!py-2 !px-3 !text-xs !rounded-xl !border-ivory/15"
                  />
                  <p className="text-[10px] text-ivory/45">
                    Se usa para agrupar y ordenar la Hoja de Carga en el depósito.
                  </p>
                </div>
              )}
            </div>
          )}

          {tab === 'variants' && itemMode !== 'SERVICE' && (
            <ProductVariantsEditor
              enabled={form.hasVariants}
              variants={form.variants}
              basePrice={form.price}
              onChange={(enabled, variants) => setForm((f) => ({ ...f, hasVariants: enabled, variants }))}
            />
          )}

          {formError && (
            <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl px-3 py-2">{formError}</p>
          )}
        </div>

        {/* Footer limpio */}
        <div className="px-5 py-2.5 border-t border-ivory/10 flex items-center justify-between gap-2.5 bg-white/[0.01]">
          <div>
            {editMode && onDelete && (
              <button
                type="button"
                onClick={onDelete}
                className="px-3 py-2 text-xs font-medium text-red-400 hover:bg-red-500/10 rounded-xl transition-colors inline-flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" /> Eliminar
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-ivory/65 hover:text-ivory bg-white/5 hover:bg-white/10 border border-ivory/15 rounded-xl transition-colors"
            >
              Cancelar
            </button>
            {!editMode && tab === 'basic' && itemMode !== 'INTERNAL' && !hasPrice ? (
              <button
                type="button"
                onClick={() => {
                  setTab('pricing');
                  setTimeout(() => priceInputRef.current?.focus(), 60);
                }}
                className={`flex items-center justify-center gap-1.5 px-5 py-2 text-xs font-semibold rounded-xl transition-colors ${ACTION_BTN.primary}`}
              >
                Siguiente: Precio →
              </button>
            ) : (
              <button
                type="button"
                onClick={onSave}
                disabled={saving}
                className={`flex items-center justify-center gap-1.5 px-5 py-2 text-xs font-semibold disabled:opacity-50 rounded-xl transition-colors ${ACTION_BTN.primary}`}
              >
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {saving ? 'Guardando...' : editMode ? 'Guardar cambios' : 'Crear'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
