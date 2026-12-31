'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  Layers, Plus, Search, Printer, MessageCircle, FileDown, Trash2,
  Loader2, Check, X, Globe, Upload, ChevronDown, Pencil, SlidersHorizontal,
} from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { MarqueeInput, MarqueeText } from '@/components/ui/MarqueeText';
import { exportSheetsToExcel, readSpreadsheetObjects } from '@/lib/excel-io';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { DecimalInput } from '@/components/ui/DecimalInput';

interface PriceListDTO {
  id: string;
  name: string;
  adjustmentPct: string | number;
  baseSource?: 'PRICE' | 'COST';
  isDefault?: boolean;
  publicVisibility?: string;
}

interface SheetProduct {
  id: string;
  name: string;
  sku?: string | null;
  price: string | number;
  costPrice?: string | number | null;
  unit?: string;
  sellByPieceVariableWeight?: boolean;
  category?: { id: string; name: string } | null;
  defaultSupplierId?: string | null;
  priceEntries?: Array<{ priceListId: string; price: string | number; marginPct?: string | number | null }>;
}

function fmtARS(n: number): string {
  return new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    maximumFractionDigits: 0,
  }).format(Number(n) || 0);
}

function esc(v: unknown): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getUnitLabel(p: SheetProduct): string {
  return p.sellByPieceVariableWeight ? 'kg' : (p.unit || 'u');
}

function getCostUnitLabel(p: SheetProduct): string {
  return p.sellByPieceVariableWeight ? 'pz' : (p.unit || 'u');
}

function computeCellPrice(p: SheetProduct, list: PriceListDTO) {
  const isWeighablePiece = Boolean(p.sellByPieceVariableWeight);
  const cost = Number(p.costPrice ?? 0);
  const basePrice = Number(p.price ?? 0);
  const entry = (p.priceEntries ?? []).find((e) => e.priceListId === list.id);
  const fixedPrice = entry ? Number(entry.price) : null;
  const listPct = Number(list.adjustmentPct || 0);
  const baseForCalc = isWeighablePiece
    ? basePrice
    : (list.baseSource === 'COST' && cost > 0 ? cost : (basePrice > 0 ? basePrice : cost));
  const computed = baseForCalc > 0 ? Math.round(baseForCalc * (1 + listPct / 100) * 100) / 100 : 0;
  const finalPrice = fixedPrice !== null && fixedPrice > 0 ? fixedPrice : computed;
  return {
    finalPrice,
    isFixed: fixedPrice !== null && fixedPrice > 0,
    unitLabel: getUnitLabel(p),
  };
}

export default function PriceListsSheetView({
  onProductsChanged,
  focusProductId,
}: {
  onProductsChanged?: () => void;
  focusProductId?: string;
} = {}) {
  const { tenant } = useAuth();
  const [lists, setLists] = useState<PriceListDTO[]>([]);
  const [products, setProducts] = useState<SheetProduct[]>([]);
  const [focusedProductBannerId, setFocusedProductBannerId] = useState<string | null>(null);
  const [didAutoFocusProduct, setDidAutoFocusProduct] = useState<string | null>(null);
  const [suppliers, setSuppliers] = useState<Array<{ id: string; name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('');
  const [supplierFilter, setSupplierFilter] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [actionsMenuOpen, setActionsMenuOpen] = useState(false);
  const [manageListsOpen, setManageListsOpen] = useState(false);

  // Crear nueva lista (columna)
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newMargin, setNewMargin] = useState('25');
  const [newBaseSource, setNewBaseSource] = useState<'COST' | 'PRICE'>('COST');
  const [savingList, setSavingList] = useState(false);

  // Editar lista existente (nombre, margen y base)
  const [editingList, setEditingList] = useState<PriceListDTO | null>(null);
  const [editListName, setEditListName] = useState('');
  const [editListMargin, setEditListMargin] = useState('');
  const [editListBaseSource, setEditListBaseSource] = useState<'COST' | 'PRICE'>('COST');
  const [savingEditList, setSavingEditList] = useState(false);

  // Menú contextual "Acciones" por columna/lista (portal para no recortarse con overflow-x-auto)
  const [listMenu, setListMenu] = useState<{ list: PriceListDTO; top: number; left: number } | null>(null);

  // Preferencia persistida: ocultar columna Proveedor en la planilla
  const [hideSupplier, setHideSupplier] = useState(false);

  // Modal de impresión / PDF (elegir lista(s) + mostrar nombre de lista)
  const [printModalOpen, setPrintModalOpen] = useState(false);
  const [printScope, setPrintScope] = useState<string>('ALL');
  const [printShowListName, setPrintShowListName] = useState(false);

  useEffect(() => {
    try {
      if (localStorage.getItem('sm_pricelists_hide_supplier_v1') === '1') {
        setHideSupplier(true);
      }
      if (localStorage.getItem('sm_pricelists_print_show_name_v1') === '1') {
        setPrintShowListName(true);
      }
    } catch { /* noop */ }
  }, []);

  const toggleHideSupplier = (checked: boolean) => {
    setHideSupplier(checked);
    try {
      localStorage.setItem('sm_pricelists_hide_supplier_v1', checked ? '1' : '0');
    } catch { /* noop */ }
  };

  const togglePrintShowListName = (checked: boolean) => {
    setPrintShowListName(checked);
    try {
      localStorage.setItem('sm_pricelists_print_show_name_v1', checked ? '1' : '0');
    } catch { /* noop */ }
  };

  const openListMenu = (list: PriceListDTO, e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (listMenu?.list.id === list.id) {
      setListMenu(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const menuWidth = 216;
    const menuHeight = 235;
    const left = Math.max(12, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 12));
    const top = Math.max(12, Math.min(rect.bottom + 6, window.innerHeight - menuHeight - 12));
    setListMenu({ list, top, left });
  };

  useEffect(() => {
    if (!listMenu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setListMenu(null);
    };
    const onScrollOrResize = () => setListMenu(null);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [listMenu]);

  // Edición inline de Costo (por producto) o Precio puntual (por celda producto+lista)
  const [editingCostId, setEditingCostId] = useState<string | null>(null);
  const [editCostVal, setEditCostVal] = useState('');
  const [savingCostId, setSavingCostId] = useState<string | null>(null);

  const [editingCell, setEditingCell] = useState<{ productId: string; listId: string } | null>(null);
  const [editCellVal, setEditCellVal] = useState('');
  const [savingCellKey, setSavingCellKey] = useState<string | null>(null);

  // Auto-centrar y enfocar el campo Costo / Precio base por kg cuando viene desde Nuevo Pedido
  useEffect(() => {
    if (!focusProductId || loading || didAutoFocusProduct === focusProductId) return;
    const target = products.find((p) => p.id === focusProductId);
    if (!target) return;
    setDidAutoFocusProduct(focusProductId);
    setFocusedProductBannerId(target.id);
    setSearch('');
    setCatFilter('');
    setSupplierFilter('');
    const baseVal = target.sellByPieceVariableWeight ? Number(target.price ?? 0) : Number(target.costPrice ?? 0);
    setEditingCostId(target.id);
    setEditCostVal(baseVal > 0 ? String(baseVal) : '');
    setTimeout(() => {
      const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
      const el = document.getElementById(isMobile ? `pl-card-${target.id}` : `pl-row-${target.id}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 120);
  }, [focusProductId, loading, products, didAutoFocusProduct]);

  // Importar Excel directo a una lista
  const [importOpen, setImportOpen] = useState(false);
  const [importTargetListId, setImportTargetListId] = useState('');
  const [importDefaultUnit, setImportDefaultUnit] = useState<'piece_kg' | 'kg' | 'u'>('piece_kg');
  const [importRows, setImportRows] = useState<Array<{
    name: string;
    price: number;
    cost?: number | null;
    unit?: string | null;
    category?: string | null;
    sku?: string | null;
    exists: boolean;
  }>>([]);
  const [importing, setImporting] = useState(false);
  const [loadError, setLoadError] = useState(false);

  const loadAll = useCallback(async (attempt = 0) => {
    setLoading(true);
    setLoadError(false);
    try {
      const noCacheCfg = { headers: { 'x-no-cache': '1' } };
      const [plRes, prodRes, supRes] = await Promise.all([
        api.get<PriceListDTO[]>('/price-lists', noCacheCfg),
        api.get<SheetProduct[]>('/products?lite=true&forSale=true&onlyOwn=true', noCacheCfg),
        api.get<Array<{ id: string; name: string }>>('/suppliers', noCacheCfg).catch(() => ({ data: [] })),
      ]);
      const arr = Array.isArray(plRes.data) ? plRes.data : [];
      setLists(arr);
      setProducts(Array.isArray(prodRes.data) ? prodRes.data : []);
      setSuppliers(Array.isArray(supRes.data) ? supRes.data : []);
      setImportTargetListId((prev) => (prev && arr.some((l) => l.id === prev) ? prev : arr[0]?.id ?? ''));
    } catch {
      if (attempt < 1) {
        setTimeout(() => { void loadAll(attempt + 1); }, 700);
        return;
      }
      setLoadError(true);
      toast.error('No se pudieron cargar las listas de precios');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const categories = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of products) {
      if (p.category?.id && p.category?.name) map.set(p.category.id, p.category.name);
    }
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1], 'es'));
  }, [products]);

  const supplierNameById = useMemo(
    () => new Map(suppliers.map((s) => [s.id, s.name])),
    [suppliers],
  );

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (catFilter && p.category?.id !== catFilter) return false;
      if (supplierFilter && p.defaultSupplierId !== supplierFilter) return false;
      if (!q) return true;
      const supName = p.defaultSupplierId ? (supplierNameById.get(p.defaultSupplierId) ?? '') : '';
      return (
        p.name.toLowerCase().includes(q) ||
        (p.sku ?? '').toLowerCase().includes(q) ||
        (p.category?.name ?? '').toLowerCase().includes(q) ||
        supName.toLowerCase().includes(q)
      );
    });
  }, [products, search, catFilter, supplierFilter, supplierNameById]);

  const handleCreateList = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) {
      toast.error('Ingresá un nombre para la lista');
      return;
    }
    setSavingList(true);
    try {
      const { data } = await api.post<PriceListDTO>('/price-lists', {
        name: newName.trim(),
        adjustmentPct: parseFloat(newMargin.replace(',', '.')) || 0,
        baseSource: newBaseSource,
      });
      setLists((prev) => [...prev, data]);
      setImportTargetListId((prev) => prev || data.id);
      setCreating(false);
      setNewName('');
      setNewMargin('25');
      toast.success(`Columna "${data.name}" agregada`);
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo crear la lista');
    } finally {
      setSavingList(false);
    }
  };

  const openEditList = (list: PriceListDTO) => {
    setEditingList(list);
    setEditListName(list.name);
    setEditListMargin(String(Number(list.adjustmentPct || 0)));
    setEditListBaseSource(list.baseSource === 'PRICE' ? 'PRICE' : 'COST');
  };

  const handleSaveEditList = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingList) return;
    const cleanName = editListName.trim();
    if (!cleanName) {
      toast.error('Ingresá un nombre para la lista');
      return;
    }
    setSavingEditList(true);
    try {
      const nextPct = parseFloat(editListMargin.replace(',', '.')) || 0;
      const { data } = await api.patch<PriceListDTO>(`/price-lists/${editingList.id}`, {
        name: cleanName,
        adjustmentPct: nextPct,
        baseSource: editListBaseSource,
      });
      setLists((prev) =>
        prev.map((l) =>
          l.id === editingList.id
            ? {
                ...l,
                name: data?.name ?? cleanName,
                adjustmentPct: data?.adjustmentPct ?? nextPct,
                baseSource: data?.baseSource ?? editListBaseSource,
              }
            : l,
        ),
      );
      setEditingList(null);
      toast.success(`Lista "${cleanName}" actualizada`);
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'No se pudo actualizar la lista');
    } finally {
      setSavingEditList(false);
    }
  };

  const handleSetWebDefault = async (list: PriceListDTO) => {
    const nextVis = list.publicVisibility === 'PRIMARY' ? 'HIDDEN' : 'PRIMARY';
    try {
      await api.patch(`/price-lists/${list.id}`, { publicVisibility: nextVis });
      setLists((prev) =>
        prev.map((l) => ({
          ...l,
          publicVisibility: l.id === list.id ? nextVis : nextVis === 'PRIMARY' ? 'HIDDEN' : l.publicVisibility,
        })),
      );
      toast.success(
        nextVis === 'PRIMARY'
          ? `"${list.name}" ahora se muestra en tu Tienda Online`
          : `"${list.name}" ocultada de la Tienda Online`,
      );
    } catch {
      toast.error('No se pudo actualizar la lista web');
    }
  };

  const handleDeleteList = async (list: PriceListDTO) => {
    const ok = await confirmDialog({
      title: 'Eliminar lista de precios',
      message: `¿Eliminás la columna "${list.name}"?`,
      confirmLabel: 'Eliminar',
    });
    if (!ok) return;
    try {
      await api.delete(`/price-lists/${list.id}`);
      setLists((prev) => prev.filter((l) => l.id !== list.id));
      toast.success(`Lista "${list.name}" eliminada`);
    } catch {
      toast.error('No se pudo eliminar la lista');
    }
  };

  const handleSaveCost = async (p: SheetProduct) => {
    const isWeighablePiece = Boolean(p.sellByPieceVariableWeight);
    const nextVal = parseFloat(editCostVal.replace(',', '.'));
    if (!Number.isFinite(nextVal) || nextVal < 0) {
      toast.warning(isWeighablePiece ? 'Ingresá un precio base /kg válido' : 'Ingresá un costo válido');
      return;
    }
    setSavingCostId(p.id);
    try {
      if (isWeighablePiece) {
        await api.patch(`/products/${p.id}`, { price: nextVal });
        setProducts((prev) => prev.map((item) => (item.id === p.id ? { ...item, price: nextVal } : item)));
        toast.success('Precio base /kg actualizado');
      } else {
        await api.patch(`/products/${p.id}`, { costPrice: nextVal });
        setProducts((prev) => prev.map((item) => (item.id === p.id ? { ...item, costPrice: nextVal } : item)));
        toast.success('Costo actualizado');
      }
      setEditingCostId(null);
      onProductsChanged?.();
    } catch {
      toast.error(isWeighablePiece ? 'No se pudo actualizar el precio base /kg' : 'No se pudo actualizar el costo');
    } finally {
      setSavingCostId(null);
    }
  };

  const handleSaveCellOverride = async (p: SheetProduct, list: PriceListDTO) => {
    const clean = editCellVal.trim();
    const num = clean === '' ? null : parseFloat(clean.replace(',', '.'));
    if (num !== null && (!Number.isFinite(num) || num < 0)) {
      toast.warning('Ingresá un precio válido o dejalo vacío para usar el margen general');
      return;
    }
    const cellKey = `${p.id}:${list.id}`;
    setSavingCellKey(cellKey);
    try {
      const { data } = await api.patch(`/price-lists/${list.id}/entry`, {
        productId: p.id,
        price: num,
        marginPct: null,
      });
      const shouldSyncBasePrice =
        !p.sellByPieceVariableWeight &&
        Boolean(list.isDefault || list.publicVisibility === 'PRIMARY' || lists.length === 1);
      const syncedPrice = !data?.removed && num !== null ? num : null;
      if (shouldSyncBasePrice && syncedPrice !== null) {
        await api.patch(`/products/${p.id}`, { price: syncedPrice }).catch(() => {});
      }
      setProducts((prev) =>
        prev.map((item) => {
          if (item.id !== p.id) return item;
          const others = (item.priceEntries ?? []).filter((e) => e.priceListId !== list.id);
          const nextPrice = shouldSyncBasePrice && syncedPrice !== null ? syncedPrice : item.price;
          if (data?.removed) return { ...item, price: nextPrice, priceEntries: others };
          return {
            ...item,
            price: nextPrice,
            priceEntries: [...others, { priceListId: list.id, price: data.price, marginPct: data.marginPct }],
          };
        }),
      );
      setEditingCell(null);
      onProductsChanged?.();
      toast.success(data?.removed ? 'Restaurado al margen de la lista' : 'Precio guardado');
    } catch {
      toast.error('No se pudo guardar el precio');
    } finally {
      setSavingCellKey(null);
    }
  };

  // Abrir modal de impresión / PDF (permite elegir qué lista imprimir y si mostrar su nombre)
  const openPrintModal = (singleList?: PriceListDTO) => {
    if (singleList) {
      setPrintScope(singleList.id);
    } else if (lists.length === 1) {
      setPrintScope(lists[0].id);
    } else {
      setPrintScope('ALL');
    }
    setPrintModalOpen(true);
  };

  // Imprimir / PDF limpio (sin proveedor ni márgenes %; nombre de lista opcional)
  const executePrintPdf = () => {
    const win = window.open('', '_blank', 'width=960,height=780');
    if (!win) {
      toast.error('Habilitá las ventanas emergentes para imprimir o guardar en PDF');
      return;
    }
    const chosenSingle = printScope !== 'ALL' ? lists.find((l) => l.id === printScope) : undefined;
    const cols = chosenSingle ? [chosenSingle] : lists;
    const isSingle = cols.length === 1;
    const isLandscape = cols.length >= 4;
    const title = isSingle && printShowListName && cols[0]
      ? `Lista de Precios — ${cols[0].name}`
      : 'Lista de Precios';
    const printedAt = new Date().toLocaleString('es-AR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const headerCols = [
      '<th>Producto</th>',
      '<th>Marca / Categoría</th>',
      ...cols.map((l, idx) => {
        const colTitle = printShowListName
          ? esc(l.name)
          : (cols.length === 1 ? 'Precio' : `Precio ${idx + 1}`);
        return `<th style="text-align:right">${colTitle}</th>`;
      }),
    ].join('');

    const bodyRows = filteredProducts
      .map((p) => {
        const uLabel = getUnitLabel(p);
        const cells = cols
          .map((l) => {
            const info = computeCellPrice(p, l);
            return `<td style="text-align:right;font-weight:700;white-space:nowrap">${info.finalPrice > 0 ? `${fmtARS(info.finalPrice)} <small style="color:#64748b;font-weight:500">/${esc(uLabel)}</small>` : '<span style="color:#94a3b8">—</span>'}</td>`;
          })
          .join('');
        return `<tr>
          <td><strong>${esc(p.name)}</strong></td>
          <td style="color:#475569">${esc(p.category?.name || '—')}</td>
          ${cells}
        </tr>`;
      })
      .join('');

    win.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"/><title>${esc(title)}</title><style>
      *{box-sizing:border-box;-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important;}
      body{font-family:system-ui,-apple-system,sans-serif;font-size:11px;color:#0f172a;padding:18px;margin:0;}
      .head{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #4f46e5;padding-bottom:8px;margin-bottom:12px;}
      h1{font-size:17px;margin:0;color:#0f172a;} .sub{font-size:11px;color:#475569;margin-top:2px;}
      table{width:100%;border-collapse:collapse;}
      th,td{border-bottom:1px solid #e2e8f0;padding:6px 7px;text-align:left;}
      th{background:#f8fafc;font-size:10px;text-transform:uppercase;color:#334155;}
      tr:nth-child(even) td{background:#fcfcfd;}
      .no-print{display:flex;justify-content:flex-end;margin-bottom:10px;}
      .btn{padding:7px 14px;border:none;border-radius:8px;background:#4f46e5;color:#fff;font-weight:700;font-size:12px;cursor:pointer;}
      @media print{@page{size:A4 ${isLandscape ? 'landscape' : 'portrait'};margin:0;}body{padding:12mm;}.no-print{display:none!important;}}
    </style></head><body>
      <div class="no-print"><button class="btn" onclick="window.print()">Imprimir / Guardar PDF</button></div>
      <div class="head">
        <div><h1>${esc(tenant?.name || 'Lista de Precios')}</h1><div class="sub">${esc(title)}</div></div>
        <div style="text-align:right;font-size:10.5px;color:#475569;">Impreso: <strong>${esc(printedAt)}</strong></div>
      </div>
      <table><thead><tr>${headerCols}</tr></thead><tbody>${bodyRows}</tbody></table>
      <script>window.onload=function(){setTimeout(function(){window.print();},200);};</script>
    </body></html>`);
    win.document.close();
    setPrintModalOpen(false);
  };

  const handleShareWhatsapp = (list: PriceListDTO) => {
    const lines = filteredProducts.slice(0, 45).map((p) => {
      const info = computeCellPrice(p, list);
      const brand = p.category?.name ? ` (${p.category.name})` : '';
      return `• ${p.name}${brand}: *${fmtARS(info.finalPrice)}* / ${info.unitLabel}`;
    });
    const text = [
      `*${tenant?.name || 'Lista de Precios'}* — Lista de Precios`,
      `Vigencia: ${new Date().toLocaleDateString('es-AR')}`,
      '',
      ...lines,
      filteredProducts.length > 45 ? `\n(+${filteredProducts.length - 45} productos más)` : null,
    ].filter((l) => l !== null).join('\n');
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  };

  const handleExportExcel = async () => {
    try {
      await exportSheetsToExcel(
        [
          {
            name: 'Listas de Precios',
            rows: filteredProducts.map((p) => {
              const uLabel = getUnitLabel(p);
              const row: Record<string, string | number> = {
                Producto: p.name,
                'Marca / Categoría': p.category?.name ?? '',
                Proveedor: p.defaultSupplierId ? (supplierNameById.get(p.defaultSupplierId) ?? '') : '',
                Unidad: uLabel,
                Costo: Number(p.costPrice ?? 0),
              };
              for (const l of lists) {
                row[l.name] = computeCellPrice(p, l).finalPrice;
              }
              return row;
            }),
          },
        ],
        `planilla-listas-precios-${new Date().toISOString().slice(0, 10)}.xlsx`,
      );
      toast.success('Planilla exportada a Excel');
    } catch {
      toast.error('Error al exportar Excel');
    }
  };

  const handleDownloadImportTemplate = async () => {
    try {
      await exportSheetsToExcel(
        [
          {
            name: 'Lista de Precios',
            rows: [
              { Producto: 'Queso Cremoso Horma', Precio: 9500, Unidad: 'pieza', Categoría: 'La Paulina', Costo: 7200, SKU: '' },
              { Producto: 'Jamón Cocido Feteado', Precio: 12400, Unidad: 'kg', Categoría: 'Paladini', Costo: 9100, SKU: '' },
              { Producto: 'Pan Lactal Grande', Precio: 3200, Unidad: 'u', Categoría: 'Bimbo', Costo: 2300, SKU: '' },
            ],
          },
        ],
        'plantilla-lista-precios.xlsx',
      );
    } catch {
      toast.error('No se pudo generar la plantilla');
    }
  };

  const handleImportFileChange = async (file: File) => {
    try {
      const buf = await file.arrayBuffer();
      const rawObjs = await readSpreadsheetObjects(buf);
      const existingNames = new Set(products.map((p) => p.name.trim().toLowerCase()));
      const existingSkus = new Set(products.map((p) => (p.sku ?? '').trim().toLowerCase()).filter(Boolean));

      const parseNum = (v: unknown): number => {
        const clean = String(v ?? '').replace(/[^\d.,-]/g, '').replace(/\.(?=\d{3}(?:\D|$))/g, '').replace(',', '.');
        const n = parseFloat(clean);
        return Number.isFinite(n) && n >= 0 ? n : 0;
      };

      const pick = (row: Record<string, string>, keys: string[]): string => {
        for (const [k, v] of Object.entries(row)) {
          const nk = k.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
          if (keys.some((t) => nk === t || nk.includes(t))) {
            const val = String(v ?? '').trim();
            if (val) return val;
          }
        }
        return '';
      };

      const parsed = rawObjs
        .map((r) => {
          const name = pick(r, ['producto', 'nombre', 'articulo', 'descripcion', 'item']);
          const price = parseNum(pick(r, ['precio', 'valor', 'importe', 'venta']));
          const costRaw = pick(r, ['costo']);
          const cost = costRaw ? parseNum(costRaw) : null;
          const unit = pick(r, ['unidad', 'tipo', 'medida']) || null;
          const category = pick(r, ['marca', 'categoria', 'rubro', 'familia']) || null;
          const sku = pick(r, ['sku', 'codigo', 'cod']) || null;
          if (!name) return null;
          const exists = existingNames.has(name.toLowerCase()) || Boolean(sku && existingSkus.has(sku.toLowerCase()));
          return { name, price, cost, unit, category, sku, exists };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      if (parsed.length === 0) {
        toast.warning('No se encontraron filas válidas (asegurate de tener columnas "Producto" y "Precio")');
        return;
      }
      setImportRows(parsed);
    } catch {
      toast.error('No se pudo leer el archivo Excel/CSV');
    }
  };

  const handleConfirmImport = async () => {
    if (!importTargetListId || importRows.length === 0) return;
    setImporting(true);
    try {
      const { data } = await api.post<{ createdCount: number; updatedCount: number }>(`/price-lists/${importTargetListId}/import`, {
        defaultUnitMode: importDefaultUnit,
        rows: importRows.map(({ name, price, cost, unit, category, sku }) => ({
          name, price, cost, unit, category, sku,
        })),
      });
      toast.success(`Importado: ${data.createdCount} nuevo(s) en Inventario · ${data.updatedCount} actualizado(s)`);
      setImportOpen(false);
      setImportRows([]);
      await loadAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al importar la lista');
    } finally {
      setImporting(false);
    }
  };

  if (loading) {
    return (
      <div className="py-16 flex items-center justify-center gap-2 text-xs text-ivory/50">
        <Loader2 className="w-5 h-5 animate-spin text-gold" /> Cargando planilla de precios...
      </div>
    );
  }

  const activeFiltersCount = (catFilter ? 1 : 0) + (supplierFilter ? 1 : 0) + (hideSupplier ? 1 : 0);

  return (
    <div className="space-y-3">
      {/* Barra única compacta: Buscador + Filtros (colapsable) + Acciones ▾ */}
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <MarqueeInput
            wrapperClassName="flex-1 min-w-0"
            leftIcon={<Search className="w-3.5 h-3.5 text-ivory/40" />}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar producto, marca o proveedor en la planilla..."
            className="py-2 bg-navy-light border border-ivory/15 focus:border-gold rounded-xl text-xs text-ivory outline-none"
          />
          <button
            type="button"
            onClick={() => { setShowFilters((v) => !v); setActionsMenuOpen(false); }}
            aria-label="Filtros"
            className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-xl border text-xs font-bold transition-colors shrink-0 ${
              showFilters || activeFiltersCount > 0
                ? 'bg-gold/15 border-gold/35 text-gold'
                : 'bg-navy-light border-ivory/15 text-ivory/80 hover:border-gold/40 hover:text-ivory'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">Filtros</span>
            {activeFiltersCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-md bg-gold text-navy text-[10px] font-extrabold leading-none">
                {activeFiltersCount}
              </span>
            )}
          </button>
          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => { setActionsMenuOpen((v) => !v); setShowFilters(false); }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold transition-colors"
            >
              <span>Acciones</span>
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${actionsMenuOpen ? 'rotate-180' : ''}`} />
            </button>
            {actionsMenuOpen && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setActionsMenuOpen(false)} />
                <div className="absolute right-0 mt-1.5 w-56 rounded-xl bg-navy-light border border-ivory/15 shadow-2xl p-1.5 z-40 space-y-0.5">
                  <button
                    type="button"
                    onClick={() => { setActionsMenuOpen(false); setManageListsOpen(true); }}
                    className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-left text-xs font-bold text-ivory hover:bg-white/10"
                  >
                    <span className="inline-flex items-center gap-2 min-w-0">
                      <Layers className="w-3.5 h-3.5 text-gold shrink-0" />
                      <span className="truncate">Gestionar listas</span>
                    </span>
                    <span className="px-1.5 py-0.5 rounded-md bg-gold/15 text-gold text-[10px] font-extrabold shrink-0">
                      {lists.length}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => { setActionsMenuOpen(false); setCreating(true); }}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-left text-xs font-bold text-ivory hover:bg-white/10"
                  >
                    <Plus className="w-3.5 h-3.5 text-gold shrink-0" /> Nueva lista de margen
                  </button>
                  <div className="my-1 border-t border-ivory/10" />
                  {lists.length > 0 && (
                    <button
                      type="button"
                      onClick={() => { setActionsMenuOpen(false); setImportRows([]); setImportOpen(true); }}
                      className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-left text-xs font-bold text-ivory hover:bg-white/10"
                    >
                      <Upload className="w-3.5 h-3.5 text-gold shrink-0" /> Importar Excel
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => { setActionsMenuOpen(false); openPrintModal(); }}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-left text-xs font-bold text-ivory hover:bg-white/10"
                  >
                    <Printer className="w-3.5 h-3.5 text-gold shrink-0" /> Imprimir / PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => { setActionsMenuOpen(false); handleExportExcel(); }}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-left text-xs font-bold text-ivory hover:bg-white/10"
                  >
                    <FileDown className="w-3.5 h-3.5 text-sky-400 shrink-0" /> Exportar Excel (.xlsx)
                  </button>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Panel desplegable de filtros (oculto por defecto para no tapar los productos en mobile) */}
        {showFilters && (
          <div className="p-3 rounded-2xl bg-navy-light border border-ivory/15 space-y-2.5">
            {(categories.length > 0 || suppliers.length > 0) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {categories.length > 0 && (
                  <CustomSelect
                    value={catFilter}
                    onChange={setCatFilter}
                    options={[
                      { value: '', label: 'Todas las marcas / categorías' },
                      ...categories.map(([id, name]) => ({ value: id, label: name })),
                    ]}
                    buttonClassName="!py-1.5 !px-3 !text-xs !rounded-xl !border-ivory/15"
                  />
                )}
                {suppliers.length > 0 && (
                  <CustomSelect
                    value={supplierFilter}
                    onChange={setSupplierFilter}
                    options={[
                      { value: '', label: 'Todos los proveedores' },
                      ...suppliers.map((s) => ({ value: s.id, label: s.name })),
                    ]}
                    buttonClassName="!py-1.5 !px-3 !text-xs !rounded-xl !border-ivory/15"
                  />
                )}
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-navy/50 border border-ivory/15 text-xs font-medium text-ivory/80 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={hideSupplier}
                  onChange={(e) => toggleHideSupplier(e.target.checked)}
                  className="accent-gold rounded"
                />
                Ocultar proveedor
              </label>
              {(catFilter || supplierFilter) && (
                <button
                  type="button"
                  onClick={() => { setCatFilter(''); setSupplierFilter(''); }}
                  className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/75"
                >
                  Limpiar filtros
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Guía contextual cuando el usuario llegó desde "Cargá su costo por kg" en Nuevo Pedido */}
      {(() => {
        if (!focusedProductBannerId) return null;
        const fp = products.find((x) => x.id === focusedProductBannerId);
        if (!fp) return null;
        const isKg = Boolean(fp.sellByPieceVariableWeight);
        return (
          <div className="w-full md:max-w-3xl md:mx-auto rounded-2xl bg-gold/10 border border-gold/35 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="space-y-0.5 min-w-0">
              <p className="text-xs sm:text-sm font-bold text-ivory">
                {isKg
                  ? `Cargá el costo / precio base por kg de «${fp.name}»`
                  : `Cargá el costo / precio de «${fp.name}»`}
              </p>
              <p className="text-[11px] text-ivory/75">
                {lists.length === 0
                  ? 'Además debés crear al menos una lista de precios para definir el precio de venta y poder sumarlo a pedidos.'
                  : 'Recordá también tener cargada y revisada su lista de precios para poder agregar este producto a pedidos.'}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {lists.length === 0 && (
                <button
                  type="button"
                  onClick={() => setCreating(true)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold"
                >
                  <Plus className="w-3.5 h-3.5" /> Crear lista de precios
                </button>
              )}
              <button
                type="button"
                onClick={() => setFocusedProductBannerId(null)}
                className="p-1.5 rounded-lg text-ivory/55 hover:text-ivory hover:bg-white/10"
                title="Cerrar aviso"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        );
      })()}

      {/* Planilla estilo Excel: adaptada al contenido y siempre centrada */}
      <div className="w-full md:w-fit md:max-w-full md:mx-auto rounded-2xl bg-navy-light border border-ivory/10 overflow-hidden">
        {loadError && products.length === 0 ? (
          <div className="py-14 px-4 text-center space-y-3">
            <Layers className="w-8 h-8 text-amber-400/70 mx-auto" />
            <p className="text-sm font-bold text-ivory">No se pudieron cargar las listas de precios</p>
            <p className="text-xs text-ivory/55 max-w-md mx-auto">
              Hubo un problema momentáneo de conexión con el servidor. Tocá el botón para volver a intentarlo.
            </p>
            <button
              type="button"
              onClick={() => void loadAll()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold transition-colors"
            >
              Reintentar
            </button>
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="py-14 px-4 text-center space-y-2">
            <Layers className="w-8 h-8 text-gold/40 mx-auto" />
            <p className="text-sm font-bold text-ivory">Todavía no hay productos en Inventario</p>
            <p className="text-xs text-ivory/50 max-w-md mx-auto">
              Cargá productos en la pestaña <strong>Productos</strong> y van a aparecer automáticamente acá con su marca, costo por unidad/kg y columnas de márgenes.
            </p>
          </div>
        ) : (
          <>
          {/* Vista Mobile (< md): tarjetas directas por producto sin bloque gigante de listas encima */}
          <div className="md:hidden divide-y divide-ivory/10">
            {lists.length === 0 && (
              <div className="p-3 bg-navy/40 flex items-center justify-between gap-2">
                <p className="text-xs text-ivory/65">Todavía no creaste listas de margen.</p>
                <button
                  type="button"
                  onClick={() => setCreating(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-gold/15 hover:bg-gold/25 border border-gold/30 text-[11px] font-bold text-gold shrink-0"
                >
                  <Plus className="w-3 h-3" /> Nueva lista
                </button>
              </div>
            )}

            {/* Tarjetas por producto en mobile */}
            {filteredProducts.map((p) => {
              const isWeighablePiece = Boolean(p.sellByPieceVariableWeight);
              const baseUnitLabel = isWeighablePiece ? 'kg' : getCostUnitLabel(p);
              const baseVal = isWeighablePiece ? Number(p.price ?? 0) : Number(p.costPrice ?? 0);
              const isEditingCost = editingCostId === p.id;
              const supName = p.defaultSupplierId ? supplierNameById.get(p.defaultSupplierId) : null;
              return (
                <div
                  key={p.id}
                  id={`pl-card-${p.id}`}
                  className={`p-3.5 space-y-2.5 transition-colors ${
                    focusedProductBannerId === p.id ? 'bg-gold/10 ring-2 ring-inset ring-gold/60' : 'bg-navy-light'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-ivory leading-snug">{p.name}</p>
                      <p className="text-[11px] text-ivory/55 truncate">
                        {[p.category?.name, !hideSupplier ? supName : null].filter(Boolean).join(' · ') || 'Sin categoría'}
                      </p>
                      {isWeighablePiece && (
                        <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-gold/10 border border-gold/25 text-[9px] text-gold font-bold">
                          Pieza · precio /kg
                        </span>
                      )}
                    </div>

                    {/* Costo o Precio base /kg editable inline */}
                    <div className="shrink-0 text-right">
                      <span className="block text-[9px] font-bold uppercase tracking-wider text-ivory/50 mb-0.5">
                        {isWeighablePiece ? 'Precio base /kg' : `Costo /${baseUnitLabel}`}
                      </span>
                      {isEditingCost ? (
                        <div className="inline-flex items-center gap-1">
                          <DecimalInput
                            step="any"
                            inputMode="decimal"
                            autoFocus
                            value={editCostVal}
                            onChange={(e) => setEditCostVal(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleSaveCost(p);
                              if (e.key === 'Escape') setEditingCostId(null);
                            }}
                            className="w-20 px-2 py-1 rounded-lg bg-navy border border-gold text-right text-xs font-bold text-ivory outline-none"
                          />
                          <button
                            type="button"
                            disabled={savingCostId === p.id}
                            onClick={() => handleSaveCost(p)}
                            className="p-1.5 rounded-lg bg-gold text-navy"
                          >
                            {savingCostId === p.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCostId(p.id);
                            setEditCostVal(baseVal > 0 ? String(baseVal) : '');
                          }}
                          className={`px-2.5 py-1 rounded-lg border text-xs font-bold tabular-nums transition-colors ${
                            baseVal > 0
                              ? 'bg-white/5 border-ivory/15 text-ivory hover:border-gold/50'
                              : 'border-amber-500/35 bg-amber-500/10 text-amber-300'
                          }`}
                        >
                          {baseVal > 0 ? fmtARS(baseVal) : `Completar /${baseUnitLabel}`}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Precios por lista en grilla de 2 columnas */}
                  {lists.length > 0 && (
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      {lists.map((l) => {
                        const cell = computeCellPrice(p, l);
                        const isEditing = editingCell?.productId === p.id && editingCell?.listId === l.id;
                        const cellKey = `${p.id}:${l.id}`;
                        const pct = Number(l.adjustmentPct || 0);
                        const pctTxt = pct >= 0 ? `+${pct}%` : `${pct}%`;
                        return (
                          <div
                            key={l.id}
                            className="rounded-xl bg-navy/50 border border-ivory/15 p-2 flex flex-col justify-between gap-1"
                          >
                            <div className="flex items-center justify-between gap-1 min-w-0">
                              <span className="text-[10px] font-bold text-ivory/75 truncate">{l.name}</span>
                              <span className="text-[9px] font-extrabold text-gold shrink-0">{pctTxt}</span>
                            </div>
                            {isEditing ? (
                              <div className="flex items-center gap-1">
                                <DecimalInput
                                  step="any"
                                  inputMode="decimal"
                                  autoFocus
                                  value={editCellVal}
                                  onChange={(e) => setEditCellVal(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') handleSaveCellOverride(p, l);
                                    if (e.key === 'Escape') setEditingCell(null);
                                  }}
                                  placeholder="Auto"
                                  className="w-full min-w-0 px-2 py-1 rounded-lg bg-navy border border-gold text-right text-xs font-bold text-ivory outline-none"
                                />
                                <button
                                  type="button"
                                  disabled={savingCellKey === cellKey}
                                  onClick={() => handleSaveCellOverride(p, l)}
                                  className="p-1.5 rounded-lg bg-gold text-navy shrink-0"
                                >
                                  {savingCellKey === cellKey ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingCell({ productId: p.id, listId: l.id });
                                  setEditCellVal(cell.isFixed ? String(cell.finalPrice) : '');
                                }}
                                className="w-full text-left px-1.5 py-1 rounded-lg hover:bg-gold/10 transition-colors tabular-nums"
                              >
                                {cell.finalPrice > 0 ? (
                                  <>
                                    <span className={`text-sm font-extrabold ${cell.isFixed ? 'text-amber-400' : 'text-gold'}`}>
                                      {fmtARS(cell.finalPrice)}
                                    </span>
                                    <span className="text-[10px] text-ivory/50 ml-0.5">/{cell.unitLabel}</span>
                                  </>
                                ) : (
                                  <span className="text-xs font-semibold text-ivory/40">—</span>
                                )}
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Vista Desktop/Tablet (md+): planilla tipo Excel adaptada al contenido y centrada */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-auto text-xs border-collapse">
              <thead>
                <tr className="border-b border-ivory/15 bg-navy/60 text-ivory/60 uppercase text-[10px] tracking-wider">
                  <th className="text-left px-3.5 py-2.5 font-bold sticky left-0 bg-navy-light z-10 min-w-[150px] max-w-[220px]">Producto</th>
                  <th className="text-left px-3.5 py-2.5 font-bold whitespace-nowrap">Marca / Categoría</th>
                  {!hideSupplier && (
                    <th className="text-left px-3.5 py-2.5 font-bold whitespace-nowrap">Proveedor</th>
                  )}
                  <th className="text-right px-3.5 py-2.5 font-bold whitespace-nowrap">Costo / Base</th>
                  {lists.map((l) => {
                    const pct = Number(l.adjustmentPct || 0);
                    const pctTxt = pct >= 0 ? `+${pct}%` : `${pct}%`;
                    const isWeb = l.publicVisibility === 'PRIMARY';
                    return (
                      <th key={l.id} className="text-right px-3 py-2.5 font-bold min-w-[135px] border-l border-ivory/10">
                        <div className="flex flex-col items-end gap-1.5">
                          <div className="flex items-center gap-1.5 justify-end max-w-[140px]">
                            {isWeb && (
                              <span title="Activa en Tienda Online" className="text-emerald-400 shrink-0">
                                <Globe className="w-3.5 h-3.5" />
                              </span>
                            )}
                            <MarqueeText text={l.name} className="text-xs font-extrabold text-ivory normal-case" />
                            <span className="px-1.5 py-0.5 rounded-md bg-gold/15 text-gold text-[10px] font-extrabold shrink-0">
                              {pctTxt}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={(e) => openListMenu(l, e)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/15 border border-ivory/15 text-[11px] font-semibold text-ivory/80 hover:text-gold normal-case tracking-normal transition-colors"
                          >
                            <span>Acciones</span>
                            <ChevronDown className="w-3 h-3" />
                          </button>
                        </div>
                      </th>
                    );
                  })}
                  <th className="px-2.5 py-2 text-center border-l border-ivory/10 w-10">
                    <button
                      type="button"
                      onClick={() => setCreating(true)}
                      title="Agregar columna de lista de precios"
                      className="p-1.5 rounded-lg bg-gold/15 hover:bg-gold/25 text-gold"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ivory/10">
                {filteredProducts.map((p) => {
                  const isWeighablePiece = Boolean(p.sellByPieceVariableWeight);
                  const baseUnitLabel = isWeighablePiece ? 'kg' : getCostUnitLabel(p);
                  const baseVal = isWeighablePiece ? Number(p.price ?? 0) : Number(p.costPrice ?? 0);
                  const isEditingCost = editingCostId === p.id;
                  return (
                    <tr
                      key={p.id}
                      id={`pl-row-${p.id}`}
                      className={
                        focusedProductBannerId === p.id
                          ? 'bg-gold/10 ring-2 ring-inset ring-gold/60'
                          : 'hover:bg-white/[0.025]'
                      }
                    >
                      <td className="px-3.5 py-2.5 font-semibold text-ivory sticky left-0 bg-navy-light z-10">
                        <p className="truncate max-w-[200px]">{p.name}</p>
                        {isWeighablePiece && (
                          <span className="text-[9px] text-gold font-bold">Pieza · precio /kg</span>
                        )}
                      </td>
                      <td className="px-3.5 py-2.5 text-ivory/65 whitespace-nowrap">
                        {p.category?.name || <span className="text-ivory/35">—</span>}
                      </td>
                      {!hideSupplier && (
                        <td className="px-3.5 py-2.5 text-ivory/65 whitespace-nowrap">
                          {(p.defaultSupplierId && supplierNameById.get(p.defaultSupplierId)) || <span className="text-ivory/35">—</span>}
                        </td>
                      )}
                      <td className="px-3.5 py-2.5 text-right tabular-nums whitespace-nowrap">
                        {isEditingCost ? (
                          <div className="inline-flex items-center gap-1">
                            <DecimalInput
                              step="any"
                              inputMode="decimal"
                              autoFocus
                              value={editCostVal}
                              onChange={(e) => setEditCostVal(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') handleSaveCost(p);
                                if (e.key === 'Escape') setEditingCostId(null);
                              }}
                              className="w-20 px-2 py-1 rounded-lg bg-navy border border-gold text-right text-xs font-bold text-ivory outline-none"
                            />
                            <button
                              type="button"
                              disabled={savingCostId === p.id}
                              onClick={() => handleSaveCost(p)}
                              className="p-1 rounded bg-gold text-navy"
                            >
                              {savingCostId === p.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingCostId(p.id);
                              setEditCostVal(baseVal > 0 ? String(baseVal) : '');
                            }}
                            title={isWeighablePiece ? 'Tocá para cargar o editar el precio base por kg' : 'Tocá para editar el costo'}
                            className={`px-2 py-1 rounded-lg border text-right transition-colors ${
                              baseVal > 0
                                ? 'border-transparent hover:border-gold/40 text-ivory/85 font-semibold'
                                : 'border-amber-500/35 bg-amber-500/10 text-amber-300 font-semibold'
                            }`}
                          >
                            {isWeighablePiece && baseVal > 0 && (
                              <span className="block text-[9px] font-bold uppercase tracking-wider text-ivory/45 leading-none mb-0.5">
                                Base /kg
                              </span>
                            )}
                            {baseVal > 0 ? `${fmtARS(baseVal)} /${baseUnitLabel}` : `Completar /${baseUnitLabel}`}
                          </button>
                        )}
                      </td>

                      {lists.map((l) => {
                        const cell = computeCellPrice(p, l);
                        const isEditing = editingCell?.productId === p.id && editingCell?.listId === l.id;
                        const cellKey = `${p.id}:${l.id}`;
                        return (
                          <td key={l.id} className="px-3 py-2.5 text-right tabular-nums border-l border-ivory/10">
                            {isEditing ? (
                              <div className="inline-flex items-center gap-1">
                                <DecimalInput
                                  step="any"
                                  inputMode="decimal"
                                  autoFocus
                                  value={editCellVal}
                                  onChange={(e) => setEditCellVal(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') handleSaveCellOverride(p, l);
                                    if (e.key === 'Escape') setEditingCell(null);
                                  }}
                                  placeholder="Auto"
                                  className="w-20 px-2 py-1 rounded-lg bg-navy border border-gold text-right text-xs font-bold text-ivory outline-none"
                                />
                                <button
                                  type="button"
                                  disabled={savingCellKey === cellKey}
                                  onClick={() => handleSaveCellOverride(p, l)}
                                  className="p-1 rounded bg-gold text-navy"
                                >
                                  {savingCellKey === cellKey ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingCell({ productId: p.id, listId: l.id });
                                  setEditCellVal(cell.isFixed ? String(cell.finalPrice) : '');
                                }}
                                title="Tocá para editar precio puntual en esta lista (vacío = automático)"
                                className="px-2 py-1 rounded-lg hover:bg-gold/10 transition-colors"
                              >
                                {cell.finalPrice > 0 ? (
                                  <>
                                    <span className={`font-extrabold ${cell.isFixed ? 'text-amber-400' : 'text-gold'}`}>
                                      {fmtARS(cell.finalPrice)}
                                    </span>
                                    <span className="text-[10px] text-ivory/45 ml-0.5">/{cell.unitLabel}</span>
                                  </>
                                ) : (
                                  <span className="text-ivory/35 font-semibold">—</span>
                                )}
                              </button>
                            )}
                          </td>
                        );
                      })}
                      <td className="border-l border-ivory/10" />
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </>
        )}
      </div>

      {/* Menú desplegable "Acciones" de cada lista (en portal para evitar recorte horizontal) */}
      {listMenu && typeof document !== 'undefined' && createPortal(
        <>
          <div className="fixed inset-0 z-[65]" onClick={() => setListMenu(null)} />
          <div
            style={{ top: listMenu.top, left: listMenu.left }}
            className="fixed z-[66] w-[216px] rounded-xl bg-navy-light border border-ivory/15 shadow-2xl p-1.5 space-y-0.5"
          >
            <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-ivory/45 truncate">
              {listMenu.list.name}
            </div>
            <button
              type="button"
              onClick={() => {
                const target = listMenu.list;
                setListMenu(null);
                openEditList(target);
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left text-xs font-semibold text-ivory hover:bg-white/10 transition-colors"
            >
              <Pencil className="w-3.5 h-3.5 text-gold shrink-0" />
              Editar nombre / margen
            </button>
            <button
              type="button"
              onClick={() => {
                const target = listMenu.list;
                setListMenu(null);
                openPrintModal(target);
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left text-xs font-semibold text-ivory hover:bg-white/10 transition-colors"
            >
              <Printer className="w-3.5 h-3.5 text-ivory/75 shrink-0" />
              Imprimir / PDF
            </button>
            <button
              type="button"
              onClick={() => {
                const target = listMenu.list;
                setListMenu(null);
                handleShareWhatsapp(target);
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left text-xs font-semibold text-emerald-400 hover:bg-emerald-500/15 transition-colors"
            >
              <MessageCircle className="w-3.5 h-3.5 shrink-0" />
              Enviar por WhatsApp
            </button>
            <button
              type="button"
              onClick={() => {
                const target = listMenu.list;
                setListMenu(null);
                handleSetWebDefault(target);
              }}
              className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left text-xs font-semibold transition-colors ${
                listMenu.list.publicVisibility === 'PRIMARY'
                  ? 'text-emerald-400 hover:bg-emerald-500/15'
                  : 'text-ivory hover:bg-white/10'
              }`}
            >
              <Globe className="w-3.5 h-3.5 shrink-0" />
              {listMenu.list.publicVisibility === 'PRIMARY' ? 'Activa en Tienda Online ✓' : 'Usar en Tienda Online'}
            </button>
            <div className="my-1 border-t border-ivory/10" />
            <button
              type="button"
              onClick={() => {
                const target = listMenu.list;
                setListMenu(null);
                handleDeleteList(target);
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left text-xs font-semibold text-red-400 hover:bg-red-500/15 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5 shrink-0" />
              Eliminar lista
            </button>
          </div>
        </>,
        document.getElementById('tenant-dashboard-root') ?? document.body,
      )}

      {/* Modal de gestión de listas de precios (Opción A: mantiene la vista limpia sin saturar mobile) */}
      {manageListsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/65 backdrop-blur-sm" onClick={() => setManageListsOpen(false)} />
          <div className="relative w-full max-w-md max-h-[85dvh] flex flex-col bg-navy border border-ivory/15 rounded-2xl shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-ivory/10 flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-ivory">Listas de precios ({lists.length})</h3>
                <p className="text-[11px] text-ivory/55">Editá márgenes, elegí cuál publicar en la tienda o compartí por WhatsApp.</p>
              </div>
              <button
                type="button"
                onClick={() => setManageListsOpen(false)}
                className="p-1.5 rounded-lg text-ivory/50 hover:text-ivory hover:bg-white/5 transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
              {lists.length === 0 ? (
                <div className="py-8 text-center space-y-2">
                  <Layers className="w-7 h-7 text-gold/40 mx-auto" />
                  <p className="text-xs text-ivory/60">Todavía no tenés listas de precios creadas.</p>
                </div>
              ) : (
                lists.map((l) => {
                  const pct = Number(l.adjustmentPct || 0);
                  const pctTxt = pct >= 0 ? `+${pct}%` : `${pct}%`;
                  const isWeb = l.publicVisibility === 'PRIMARY';
                  return (
                    <div
                      key={l.id}
                      className="rounded-xl bg-navy-light border border-ivory/15 p-3 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-sm font-bold text-ivory truncate">{l.name}</span>
                          <span className="px-1.5 py-0.5 rounded-md bg-gold/15 text-gold text-[11px] font-extrabold shrink-0">
                            {pctTxt}
                          </span>
                        </div>
                        {isWeb && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 text-[10px] font-bold shrink-0">
                            <Globe className="w-3 h-3" /> Tienda
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-ivory/50">
                        Base de cálculo: <strong className="text-ivory/75">{l.baseSource === 'PRICE' ? 'Precio base' : 'Costo'}</strong>
                      </p>
                      <div className="grid grid-cols-2 gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setManageListsOpen(false);
                            openEditList(l);
                          }}
                          className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/85 transition-colors"
                        >
                          <Pencil className="w-3.5 h-3.5 text-gold shrink-0" /> Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSetWebDefault(l)}
                          className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                            isWeb
                              ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
                              : 'bg-white/5 hover:bg-white/10 border-ivory/15 text-ivory/85'
                          }`}
                        >
                          <Globe className="w-3.5 h-3.5 shrink-0" /> {isWeb ? 'En tienda ✓' : 'Usar en tienda'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleShareWhatsapp(l)}
                          className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-emerald-400 transition-colors"
                        >
                          <MessageCircle className="w-3.5 h-3.5 shrink-0" /> WhatsApp
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteList(l)}
                          className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/15 border border-red-500/25 text-xs font-semibold text-red-400 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5 shrink-0" /> Eliminar
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="px-4 py-3 border-t border-ivory/10 flex items-center justify-between gap-2 shrink-0 bg-navy-light/50">
              <button
                type="button"
                onClick={() => setManageListsOpen(false)}
                className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/75 transition-colors"
              >
                Cerrar
              </button>
              <button
                type="button"
                onClick={() => { setManageListsOpen(false); setCreating(true); }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold transition-colors"
              >
                <Plus className="w-3.5 h-3.5" /> Nueva lista
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de creación de nueva lista de precios */}
      {creating && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/65 backdrop-blur-sm" onClick={() => setCreating(false)} />
          <form
            onSubmit={handleCreateList}
            className="relative w-full max-w-md bg-navy border border-ivory/15 rounded-2xl shadow-2xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-ivory">Nueva lista de precios</h3>
              <button
                type="button"
                onClick={() => setCreating(false)}
                className="p-1.5 rounded-lg text-ivory/50 hover:text-ivory hover:bg-white/5 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-ivory/75 mb-1">Nombre de la lista *</label>
                <input
                  required
                  autoFocus
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Ej: Mayorista, Minorista, Ruta Norte..."
                  className="w-full px-3 py-2 rounded-xl bg-navy-light border border-ivory/15 focus:border-gold text-sm text-ivory outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-ivory/75 mb-1">Margen (%)</label>
                  <DecimalInput
                    step="0.5"
                    inputMode="decimal"
                    value={newMargin}
                    onChange={(e) => setNewMargin(e.target.value)}
                    placeholder="Ej: 25"
                    className="w-full px-3 py-2 rounded-xl bg-navy-light border border-ivory/15 focus:border-gold text-sm tabular-nums text-ivory outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-ivory/75 mb-1">Calcular sobre</label>
                  <CustomSelect
                    value={newBaseSource}
                    onChange={(v) => setNewBaseSource(v as 'COST' | 'PRICE')}
                    options={[
                      { value: 'COST', label: 'Costo (recomendado)' },
                      { value: 'PRICE', label: 'Precio base' },
                    ]}
                    buttonClassName="!py-2 !px-3 !text-xs !rounded-xl !border-ivory/15"
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-ivory/10">
              <button
                type="button"
                onClick={() => setCreating(false)}
                className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/75 transition-colors"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingList}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold transition-colors disabled:opacity-50"
              >
                {savingList ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                Crear lista
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal de configuración de Impresión / PDF */}
      {printModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/65 backdrop-blur-sm" onClick={() => setPrintModalOpen(false)} />
          <div className="relative w-full max-w-md bg-navy border border-ivory/15 rounded-2xl shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Printer className="w-4 h-4 text-gold" />
                <h3 className="text-base font-bold text-ivory">Imprimir / Guardar PDF</h3>
              </div>
              <button
                type="button"
                onClick={() => setPrintModalOpen(false)}
                className="p-1.5 rounded-lg text-ivory/50 hover:text-ivory hover:bg-white/5 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              {lists.length > 1 && (
                <div>
                  <label className="block text-xs font-semibold text-ivory/75 mb-1">Qué lista imprimir</label>
                  <CustomSelect
                    value={printScope}
                    onChange={setPrintScope}
                    options={[
                      { value: 'ALL', label: `Todas las listas juntas (${lists.length})` },
                      ...lists.map((l) => ({ value: l.id, label: l.name })),
                    ]}
                    buttonClassName="!py-2 !px-3 !text-xs !rounded-xl !border-ivory/15"
                  />
                </div>
              )}

              <label className="flex items-center gap-2.5 p-3 rounded-xl bg-white/5 border border-ivory/15 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={printShowListName}
                  onChange={(e) => togglePrintShowListName(e.target.checked)}
                  className="accent-gold rounded"
                />
                <span className="text-xs font-semibold text-ivory">Mostrar nombre de la lista</span>
              </label>

              <p className="text-[11px] text-ivory/50 leading-relaxed">
                El PDF no incluye proveedor ni porcentajes de margen, y muestra fecha y hora de impresión.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-ivory/10">
              <button
                type="button"
                onClick={() => setPrintModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/75 transition-colors"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={executePrintPdf}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold transition-colors"
              >
                <Printer className="w-3.5 h-3.5" />
                Imprimir / PDF
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de edición de lista de precios (nombre, margen y base) */}
      {editingList && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/65 backdrop-blur-sm" onClick={() => setEditingList(null)} />
          <form
            onSubmit={handleSaveEditList}
            className="relative w-full max-w-md bg-navy border border-ivory/15 rounded-2xl shadow-2xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-ivory">Editar lista de precios</h3>
              <button
                type="button"
                onClick={() => setEditingList(null)}
                className="p-1.5 rounded-lg text-ivory/50 hover:text-ivory hover:bg-white/5 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-ivory/75 mb-1">Nombre de la lista *</label>
                <input
                  required
                  autoFocus
                  value={editListName}
                  onChange={(e) => setEditListName(e.target.value)}
                  placeholder="Ej: 8%, Mayorista, Minorista..."
                  className="w-full px-3 py-2 rounded-xl bg-navy-light border border-ivory/15 focus:border-gold text-sm text-ivory outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-ivory/75 mb-1">Margen (%)</label>
                  <DecimalInput
                    step="0.5"
                    inputMode="decimal"
                    value={editListMargin}
                    onChange={(e) => setEditListMargin(e.target.value)}
                    placeholder="Ej: 8"
                    className="w-full px-3 py-2 rounded-xl bg-navy-light border border-ivory/15 focus:border-gold text-sm tabular-nums text-ivory outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-ivory/75 mb-1">Base de cálculo</label>
                  <CustomSelect
                    value={editListBaseSource}
                    onChange={(v) => setEditListBaseSource(v as 'COST' | 'PRICE')}
                    options={[
                      { value: 'COST', label: 'Sobre costo' },
                      { value: 'PRICE', label: 'Sobre precio base' },
                    ]}
                    buttonClassName="!py-2 !px-3 !text-xs !rounded-xl !border-ivory/15"
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-ivory/10">
              <button
                type="button"
                onClick={() => setEditingList(null)}
                className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/75 transition-colors"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingEditList}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold transition-colors disabled:opacity-50"
              >
                {savingEditList ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                Guardar cambios
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Importar Excel en una Lista de Precios */}
      {importOpen && lists.length > 0 && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="bg-navy-light border border-gold/25 rounded-2xl shadow-2xl w-full max-w-lg p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-gold/15 border border-gold/30 flex items-center justify-center text-gold">
                  <Upload className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-ivory">Importar Excel a Lista de Precios</h3>
                  <p className="text-[11px] text-ivory/50">Crea productos nuevos en Inventario y actualiza precios en la lista elegida</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="p-1.5 text-ivory/45 hover:text-ivory rounded-lg hover:bg-white/5"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-ivory/70 mb-1">Lista destino</label>
                  <CustomSelect
                    value={importTargetListId}
                    onChange={setImportTargetListId}
                    options={lists.map((l) => ({ value: l.id, label: l.name }))}
                    buttonClassName="!py-2 !px-3 !text-xs !rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-ivory/70 mb-1">Unidad por defecto (nuevos)</label>
                  <CustomSelect
                    value={importDefaultUnit}
                    onChange={(v) => setImportDefaultUnit(v as 'piece_kg' | 'kg' | 'u')}
                    options={[
                      { value: 'piece_kg', label: 'Pieza (se vende por kg)' },
                      { value: 'kg',       label: 'Kilogramo (kg)' },
                      { value: 'u',        label: 'Unidad (u)' },
                    ]}
                    buttonClassName="!py-2 !px-3 !text-xs !rounded-xl"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <label className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-navy border border-dashed border-gold/40 hover:border-gold text-xs font-bold text-ivory cursor-pointer transition-colors">
                  <Upload className="w-4 h-4 text-gold" />
                  Elegir archivo Excel (.xlsx) o CSV
                  <input
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f) void handleImportFileChange(f);
                    }}
                  />
                </label>
                <button
                  type="button"
                  onClick={handleDownloadImportTemplate}
                  className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/75"
                >
                  <FileDown className="w-3.5 h-3.5 text-sky-400" /> Plantilla
                </button>
              </div>

              {importRows.length > 0 && (
                <div className="rounded-xl bg-navy/70 border border-ivory/15 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-ivory">{importRows.length} filas listas</span>
                    <span className="text-[11px] text-emerald-400 font-semibold">
                      {importRows.filter((r) => !r.exists).length} nuevos · {importRows.filter((r) => r.exists).length} existentes
                    </span>
                  </div>
                  <div className="max-h-36 overflow-y-auto divide-y divide-ivory/10 text-[11px]">
                    {importRows.slice(0, 12).map((r, idx) => (
                      <div key={idx} className="py-1.5 flex items-center justify-between gap-2">
                        <span className="truncate text-ivory/85">
                          <span className={`inline-block mr-1.5 px-1.5 py-0.5 rounded text-[9px] font-bold ${r.exists ? 'bg-sky-500/15 text-sky-300' : 'bg-emerald-500/15 text-emerald-300'}`}>
                            {r.exists ? 'ACTUALIZA' : 'NUEVO'}
                          </span>
                          {r.name}
                        </span>
                        <span className="font-bold text-gold tabular-nums shrink-0">{fmtARS(r.price)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-ivory/15 text-xs font-semibold text-ivory/75"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={importing || importRows.length === 0 || !importTargetListId}
                onClick={handleConfirmImport}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold disabled:opacity-40"
              >
                {importing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                Confirmar importación
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
