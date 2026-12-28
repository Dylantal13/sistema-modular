'use client';

import { useState, useEffect, useMemo, useCallback, useRef, useDeferredValue } from 'react';
import {
  Search, Plus, Minus, Trash2, ShoppingCart, CheckCircle2,
  Loader2, Tag, Banknote, CreditCard, ArrowLeftRight,
  Receipt, RefreshCw, AlertCircle, WifiOff, Wifi, Share2, Percent, Wallet, X, Maximize2, Minimize2, ChefHat, LayoutGrid, Hash, ArrowRight, Settings, CalendarCheck, Calculator, StickyNote, Printer, FileDown, Monitor, QrCode, ChevronLeft, ChevronRight, Store, Users, Building2, Lock, Clock,
} from 'lucide-react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { useRealtime } from '@/context/RealtimeContext';
import api from '@/lib/api';
import { clsx } from 'clsx';
import { toast } from 'sonner';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { db } from '@/lib/offline-db';
import { syncManager } from '@/lib/sync-manager';
import { useConnectivityStatus } from '@/hooks/useConnectivityStatus';
import {
  evaluateOfflinePermission,
  enableOfflineEmergencyMode,
  clearOfflineEmergencyMode,
} from '@/lib/offline-device';
import { CustomSelect, CustomMultiSelect } from '@/components/ui/CustomSelect';
import { useUiMode } from '@/context/UiModeContext';
import TouchNumpad from '@/components/ui/TouchNumpad';
import {
  resolveTicketSettings,
  getConnectedPrinters,
  isWebUsbSupported,
  openBrowserPrintTicket,
  saveTicketPdfToFolder,
  openBrowserPrintInvoice,
  saveInvoicePdfToFolder,
  openCashDrawerWebUsb,
  type PrintableTicketData,
  type PrintableInvoiceData,
} from '@/lib/ticket-printer';
import { parseScaleBarcode } from '@/lib/scale-parser';
import { publishCustomerDisplay } from '@/lib/customer-display';
import { PosWeightModal, PosModifierPickerModal, PosMpQrModal, type SelectedModifier } from '@/components/pos/PosAdvancedModals';
import type { PosVariantOption } from '@/components/pos/VariantPickerModal';
import type { ActivePosWallet } from '@/components/pos/WalletQrPickerModal';
import type { SplitCheckoutConfirmPayload } from '@/components/pos/PosSplitPaymentModal';
import type { PaymentMethodRuleDTO, InstallmentPlanDTO } from '@/components/settings/PricingRulesCard';
import type { ModifierGroup } from '@/components/products/RecipeModifiersEditor';
import TicketFolderHealthBanner from '@/components/settings/TicketFolderHealthBanner';
import PosClientLoyaltyBox, {
  type PosSelectedClient,
  type PosLoyaltyPreview,
} from '@/components/pos/PosClientLoyaltyBox';

const VariantPickerModal = dynamic(() => import('@/components/pos/VariantPickerModal'), { ssr: false });
const WalletQrPickerModal = dynamic(() => import('@/components/pos/WalletQrPickerModal'), { ssr: false });
const PosSplitPaymentModal = dynamic(() => import('@/components/pos/PosSplitPaymentModal'), { ssr: false });
const PosDivideBillModal = dynamic(() => import('@/components/pos/PosDivideBillModal'), { ssr: false });
const BranchStockLookupModal = dynamic(() => import('@/components/pos/BranchStockLookupModal'), { ssr: false });
const ClientFormModal = dynamic(() => import('@/components/clients/ClientFormModal'), { ssr: false });
import { triggerVirtualKeyboard } from '@/components/ui/VirtualKeyboard';
const QuickProformaModal = dynamic(() => import('@/components/billing/QuickProformaModal'), { ssr: false });
import { getCategoryBadgeClasses, ACTION_BTN } from '@/lib/color-system';
import { MODULE_ICONS, getModuleIcon } from '@/lib/module-icons';
import { ProductTagBadge } from '@/components/ui/ProductTagBadge';

// ── Types ─────────────────────────────────────────────────────────────────

interface Product {
  id: string;
  name: string;
  sku: string | null;
  barcode?: string | null;
  price: string;           // Decimal → string desde Prisma
  stock: number;
  scope?: 'INVENTORY' | 'MENU';
  isService?: boolean;
  isAvailable?: boolean;
  trackMenuStock?: boolean;
  menuStock?: number | null;
  menuLowStockThreshold?: number | null;
  allowNegativeMenuStock?: boolean;
  durationMin?: number | null;
  description: string | null;
  imageUrl?: string | null;
  menuTags?: string[];
  extraCategoryIds?: string[];
  sellByWeight?: boolean;
  unit?: string;
  scalePlu?: string | null;
  wholesalePrice?: string | number | null;
  wholesaleMinQty?: string | number | null;
  modifierGroups?: ModifierGroup[] | null;
  hasVariants?: boolean;
  variants?: PosVariantOption[];
  priceEntries?: Array<{ priceListId: string; price: string; marginPct?: string | number | null }>;
  costPrice?: string | null;
  isActive: boolean;
  tenantId?: string;
  tenant?: { id: string; name: string; branchCode?: string | null; isHeadquarters?: boolean } | null;
  networkTotalStock?: number;
  networkBreakdown?: Array<{ productId: string; tenantId: string; tenantName: string; stock: number }>;
  masterProductId?: string | null;
  priceLockedByHq?: boolean;
  defaultSupplierId?: string | null;
  category: { id: string; name: string } | null;
}

interface PosTableDTO {
  id: string;
  number: string;
  label: string | null;
  status: 'FREE' | 'OCCUPIED' | 'WAITING_BILL' | 'RESERVED';
  activeSession: {
    id: string;
    remainingAmount: number;
    totalAmount: number;
    items: Array<{ id: string; name: string; quantity: number; unitPrice: string; kdsStatus: string; isPaid: boolean }>;
  } | null;
}

interface Category {
  id: string;
  name: string;
  _count: { products: number };
}

interface ActivePromotion {
  id: string;
  name: string;
  type: 'PERCENTAGE' | 'FIXED';
  value: string;
  scope: 'ALL' | 'CATEGORY' | 'PRODUCTS';
  categoryId: string | null;
  productIds: string[];
  paymentMethod: PaymentMethod | null;
  minPurchase: string | null;
}

interface CartItem {
  productId: string;
  variantId?: string;
  variantName?: string;
  name: string;
  price: number;
  retailPrice?: number;
  wholesalePrice?: number | null;
  wholesaleMinQty?: number | null;
  isWholesale?: boolean;
  qty: number;
  weightQuantity?: number;
  unit?: string;
  selectedModifiers?: SelectedModifier[];
  stock: number;           // límite máximo para el control +
}

function applyWholesaleToCartItem(item: CartItem): CartItem {
  if (item.wholesalePrice == null || item.wholesaleMinQty == null || item.wholesaleMinQty <= 0) {
    return item;
  }
  const effectiveQty = item.weightQuantity !== undefined ? item.weightQuantity * item.qty : item.qty;
  const qualifies = effectiveQty >= item.wholesaleMinQty;
  const retail = item.retailPrice ?? item.price;
  const unit = qualifies ? item.wholesalePrice : retail;
  return {
    ...item,
    retailPrice: retail,
    price: item.weightQuantity !== undefined ? Math.round(unit * item.weightQuantity) : unit,
    isWholesale: qualifies,
  };
}

type PaymentMethod = 'CASH' | 'CARD' | 'TRANSFER';

// ── Constants ─────────────────────────────────────────────────────────────

const PAYMENT_OPTIONS: { value: PaymentMethod; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { value: 'CASH',     label: 'Efectivo',       icon: Banknote },
  { value: 'CARD',     label: 'Tarjeta',         icon: CreditCard },
  { value: 'TRANSFER', label: 'Transferencia',   icon: ArrowLeftRight },
];

const CATEGORY_PALETTE = [
  'text-blue-400   bg-blue-500/10   border-blue-500/20',
  'text-purple-400 bg-purple-500/10 border-purple-500/20',
  'text-green-400  bg-green-500/10  border-green-500/20',
  'text-amber-400  bg-amber-500/10  border-amber-500/20',
  'text-cyan-400   bg-cyan-500/10   border-cyan-500/20',
  'text-rose-400   bg-rose-500/10   border-rose-500/20',
];

function catStyle(name: string) {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) | 0;
  return CATEGORY_PALETTE[Math.abs(hash) % CATEGORY_PALETTE.length];
}

const fmt = (n: number) =>
  new Intl.NumberFormat('es-AR', {
    style: 'currency', currency: 'ARS', maximumFractionDigits: 0,
  }).format(n);

// ══════════════════════════════════════════════════════════════════════════
//  Component
// ══════════════════════════════════════════════════════════════════════════

export default function POSPage() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, subscription, tenant } = useAuth();
  const appointmentsEnabled = Boolean(
    subscription?.hasAppointments && !(tenant?.disabledModules ?? []).includes('hasAppointments'),
  );
  const { isTabletMode, isSimplifiedMode, setUiMode } = useUiMode();
  const [confirmSimpleCharge, setConfirmSimpleCharge] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(
    () => typeof document !== 'undefined' && Boolean(document.fullscreenElement),
  );
  const posContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onFsChange = () => {
      const fs = Boolean(document.fullscreenElement);
      setIsFullscreen(fs);
      if (!fs && isTabletMode) {
        setUiMode('STANDARD');
      }
    };
    onFsChange();
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, [isTabletMode, setUiMode]);

  const toggleFullscreenPos = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen?.();
        setIsFullscreen(true);
        await setUiMode('TABLET');
      } else {
        await document.exitFullscreen?.();
        setIsFullscreen(false);
        await setUiMode('STANDARD');
      }
    } catch {
      // Fallback si el navegador bloquea Fullscreen API (ej. iOS Safari)
      const next = !isFullscreen;
      setIsFullscreen(next);
      await setUiMode(next ? 'TABLET' : 'STANDARD');
    }
  };

  // ── Impresora conectada + guardado automático PDF ─────────────────────
  const [printerCount, setPrinterCount] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    const check = () => {
      getConnectedPrinters().then((list) => {
        if (active) setPrinterCount(list.length);
      });
    };
    check();
    if (isWebUsbSupported()) {
      const usb = (navigator as any).usb;
      usb.addEventListener?.('connect', check);
      usb.addEventListener?.('disconnect', check);
      return () => {
        active = false;
        usb.removeEventListener?.('connect', check);
        usb.removeEventListener?.('disconnect', check);
      };
    }
    return () => { active = false; };
  }, []);

  const buildTicketPayload = useCallback(
    (
      res: {
        id: string;
        total: number;
        items: CartItem[];
        paymentMethod: PaymentMethod;
        paymentMethodLabel?: string;
        turnNumber?: number | null;
        menuOrderId?: string | null;
        customerName?: string | null;
        loyalty?: {
          pointsEarned: number;
          pointsRedeemed: number;
          newBalance: number;
          rewardAppliedName?: string | null;
          pointsLabel?: string;
        } | null;
      },
      isReprint = false,
    ): PrintableTicketData => ({
      trackingKey: res.menuOrderId ?? res.id,
      storeName: tenant?.name ?? 'Comprobante de Venta',
      storeAddress: tenant?.address ?? null,
      storePhone: tenant?.phone ?? null,
      ticketNumber: res.id.slice(-10).toUpperCase(),
      orderNumber: res.turnNumber ?? null,
      customerName: res.customerName || (res.menuOrderId ? 'Mostrador (POS)' : null),
      dateLabel: new Date().toLocaleString('es-AR'),
      createdAt: new Date(),
      paymentMethodLabel: res.paymentMethodLabel || (PAYMENT_OPTIONS.find((p) => p.value === res.paymentMethod)?.label ?? res.paymentMethod),
      items: res.items.map((i) => ({
        name: i.name,
        qty: i.qty,
        unitPrice: i.price,
        subtotal: i.price * i.qty,
      })),
      total: res.total,
      isReprint,
      loyaltySummary: res.loyalty
        ? {
            pointsEarned: res.loyalty.pointsEarned,
            pointsRedeemed: res.loyalty.pointsRedeemed,
            newBalance: res.loyalty.newBalance,
            rewardName: res.loyalty.rewardAppliedName ?? null,
            pointsLabel: res.loyalty.pointsLabel || 'pts',
          }
        : null,
    }),
    [tenant?.name, tenant?.address, tenant?.phone],
  );

  // ── Estado de conectividad y política de Equipo Principal sin conexión ──
  const { isOnline, pendingSales, pendingInvoices } = useConnectivityStatus();
  const [syncingOfflineSales, setSyncingOfflineSales] = useState(false);
  const [offlineBannerDismissed, setOfflineBannerDismissed] = useState(false);
  const [emergencyTick, setEmergencyTick] = useState(0);
  const offlinePermission = useMemo(
    () => evaluateOfflinePermission(tenant),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tenant?.offlinePrimaryDeviceId, tenant?.offlinePrimaryDeviceName, emergencyTick],
  );

  useEffect(() => {
    const onEmergencyChange = () => setEmergencyTick((v) => v + 1);
    window.addEventListener('sm:offline-emergency-changed', onEmergencyChange);
    return () => window.removeEventListener('sm:offline-emergency-changed', onEmergencyChange);
  }, []);

  useEffect(() => {
    if (isOnline) {
      clearOfflineEmergencyMode();
      setOfflineBannerDismissed(false);
    }
  }, [isOnline]);

  // ── Remote data ───────────────────────────────────────────────────────
  const [products,   setProducts]   = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [promotions, setPromotions] = useState<ActivePromotion[]>([]);
  const [appliedPromoIds, setAppliedPromoIds] = useState<string[]>([]);
  const [isLoading,  setIsLoading]  = useState(true);
  const [loadError,  setLoadError]  = useState<string | null>(null);

  // ── Cash register check (#11) ─────────────────────────────────────────
  const [cashOpen, setCashOpen] = useState<boolean | null>(null);
  const [cashAlertOpen, setCashAlertOpen] = useState(false);
  const [openingCashAmount, setOpeningCashAmount] = useState('0');
  const [openingCashLoading, setOpeningCashLoading] = useState(false);

  // ── Filter state ──────────────────────────────────────────────────────
  const [search,          setSearch]          = useState('');
  const [activeCategoryId, setActiveCategoryId] = useState<string>('all');
  const [activeSupplierId, setActiveSupplierId] = useState<string>('all');
  const [posSuppliers, setPosSuppliers] = useState<Array<{ id: string; name: string }>>([]);

  useEffect(() => {
    if (!subscription?.hasSuppliers) return;
    api.get<Array<{ id: string; name: string }>>('/suppliers')
      .then(({ data }) => {
        if (Array.isArray(data)) {
          setPosSuppliers(data.map((s) => ({ id: s.id, name: s.name })));
        }
      })
      .catch(() => {});
  }, [subscription?.hasSuppliers]);

  // ── Cart state ────────────────────────────────────────────────────────
  const [cart,          setCart]          = useState<CartItem[]>([]);
  const [discount,      setDiscount]      = useState('');
  const [showCheckoutExtras, setShowCheckoutExtras] = useState(false);
  const discountInputRef = useRef<HTMLInputElement>(null);
  const cashReceivedInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const chargeButtonRef = useRef<HTMLButtonElement>(null);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CASH');
  const [splitModalOpen, setSplitModalOpen] = useState(false);
  const [proformaOpen, setProformaOpen] = useState(false);
  const [divideBillOpen, setDivideBillOpen] = useState(false);
  const [branchStockOpen, setBranchStockOpen] = useState(false);
  const disabledPaymentSet = useMemo(
    () => new Set(tenant?.disabledPaymentMethods ?? []),
    [tenant?.disabledPaymentMethods],
  );
  const enabledPaymentOptions = useMemo(() => {
    const list = PAYMENT_OPTIONS.filter((p) => !disabledPaymentSet.has(p.value));
    return list.length > 0 ? list : PAYMENT_OPTIONS;
  }, [disabledPaymentSet]);
  const creditAccountPaymentEnabled = Boolean(
    subscription?.hasCreditAccount && !disabledPaymentSet.has('CREDIT_ACCOUNT'),
  );

  useEffect(() => {
    if (!enabledPaymentOptions.some((p) => p.value === paymentMethod)) {
      setPaymentMethod(enabledPaymentOptions[0].value);
    }
  }, [enabledPaymentOptions, paymentMethod]);

  const [paymentRules, setPaymentRules] = useState<PaymentMethodRuleDTO[]>([]);
  const [installmentPlans, setInstallmentPlans] = useState<InstallmentPlanDTO[]>([]);

  useEffect(() => {
    api.get<{ paymentRules: PaymentMethodRuleDTO[]; installmentPlans: InstallmentPlanDTO[] }>('/pricing-rules')
      .then(({ data }) => {
        if (Array.isArray(data?.paymentRules)) setPaymentRules(data.paymentRules);
        if (Array.isArray(data?.installmentPlans)) setInstallmentPlans(data.installmentPlans);
      })
      .catch(() => {});
  }, []);
  const [notes,         setNotes]         = useState('');

  // ── Cliente & Puntos de fidelidad (opcional en ticket) ────────────────
  const [selectedClient, setSelectedClient] = useState<PosSelectedClient | null>(null);
  const [selectedRewardId, setSelectedRewardId] = useState<string | null>(null);
  const [loyaltyPreview, setLoyaltyPreview] = useState<PosLoyaltyPreview | null>(null);

  // ── Variantes, Listas de Precios y Vales / Gift Cards ────────────────
  const [variantModalProduct, setVariantModalProduct] = useState<Product | null>(null);
  const [priceLists, setPriceLists] = useState<Array<{ id: string; name: string; type: string; adjustmentPct: string | number; baseSource?: 'PRICE' | 'COST'; isDefault: boolean; autoPaymentMethod?: string | null }>>([]);
  const [selectedPriceListId, setSelectedPriceListId] = useState<string>('');
  const [voucherInput, setVoucherInput] = useState('');
  const [voucherChecking, setVoucherChecking] = useState(false);
  const [appliedVoucher, setAppliedVoucher] = useState<{ code: string; balance: number; type: string } | null>(null);
  const [activePosWallets, setActivePosWallets] = useState<ActivePosWallet[]>([]);
  const [walletPickerOpen, setWalletPickerOpen] = useState(false);

  useEffect(() => {
    api.get<{ providers: Array<{ key: string; name: string }>; accounts: Array<any> }>('/wallets')
      .then(({ data }) => {
        const provMap = new Map((data.providers ?? []).map((p) => [p.key, p.name]));
        const actives: ActivePosWallet[] = (data.accounts ?? [])
          .filter((a) => a.isActive && a.config?.posEnabled !== false)
          .map((a) => ({
            id: a.id,
            provider: a.provider,
            providerName: provMap.get(a.provider) || a.provider,
            label: a.label,
            accountIdentifier: a.accountIdentifier,
            config: a.config,
          }));
        setActivePosWallets(actives);
      })
      .catch(() => {});
  }, []);

  const hasPosQr = activePosWallets.length > 0 || Boolean(tenant?.mpPointEnabled);
  const posQrLabel = activePosWallets.length >= 2
    ? 'QR'
    : activePosWallets.length === 1
      ? (activePosWallets[0].provider === 'MERCADO_PAGO' ? 'QR MP' : activePosWallets[0].providerName.split(' ')[0])
      : 'QR MP';

  const openPosQrFlow = () => {
    if (activePosWallets.length >= 2) {
      setWalletPickerOpen(true);
      return;
    }
    if (activePosWallets.length === 1 && activePosWallets[0].provider !== 'MERCADO_PAGO') {
      setWalletPickerOpen(true);
      return;
    }
    if (!isOnline) {
      toast.error('El cobro con QR de Mercado Pago requiere conexión a internet.');
      return;
    }
    setPaymentMethod('TRANSFER');
    setMpQrOpen(true);
  };

  useEffect(() => {
    api.get('/price-lists').then(({ data }) => {
      if (Array.isArray(data)) {
        setPriceLists(data);
        const def = data.find((l: any) => l.isDefault);
        if (def) setSelectedPriceListId((prev) => prev || def.id);
      }
    }).catch(() => {});
  }, []);

  const activePriceList = useMemo(
    () => priceLists.find((l) => l.id === selectedPriceListId) ?? null,
    [priceLists, selectedPriceListId],
  );

  const resolvePriceWithList = useCallback((product: Product, rawPrice: number, hasVariantPrice = false) => {
    if (!activePriceList) return rawPrice;
    const useCost = activePriceList.baseSource === 'COST' && !hasVariantPrice && product.costPrice != null && Number(product.costPrice) > 0;
    const pctBase = useCost ? Number(product.costPrice) : rawPrice;
    if (!hasVariantPrice && product.priceEntries) {
      const ov = product.priceEntries.find((pe) => pe.priceListId === activePriceList.id);
      if (ov && ov.marginPct !== null && ov.marginPct !== undefined && String(ov.marginPct).trim() !== '') {
        return Math.max(0, Math.round(pctBase * (1 + Number(ov.marginPct) / 100) * 100) / 100);
      }
      if (ov && Number(ov.price) > 0) return Number(ov.price);
    }
    if (activePriceList.type === 'PERCENTAGE') {
      const pct = Number(activePriceList.adjustmentPct || 0);
      return Math.max(0, Math.round(pctBase * (1 + pct / 100) * 100) / 100);
    }
    return rawPrice;
  }, [activePriceList]);

  // Recalcular precios del carrito al cambiar de lista de precios
  useEffect(() => {
    setCart((prev) => prev.map((item) => {
      const prod = products.find((p) => p.id === item.productId);
      if (!prod || item.weightQuantity) return item;
      const variant = item.variantId ? prod.variants?.find((v) => v.id === item.variantId) : undefined;
      const hasVarPrice = variant?.price !== null && variant?.price !== undefined;
      const rawBase = hasVarPrice ? Number(variant!.price) : parseFloat(prod.price);
      const modDelta = (item.selectedModifiers ?? []).reduce((s, m) => s + Number(m.priceDelta || 0), 0);
      const nextPrice = resolvePriceWithList(prod, rawBase, hasVarPrice) + modDelta;
      return nextPrice !== item.price ? { ...item, price: nextPrice } : item;
    }));
  }, [selectedPriceListId, products, resolvePriceWithList]);

  const handleValidateVoucher = async () => {
    const code = voucherInput.trim().toUpperCase();
    if (!code) return;
    setVoucherChecking(true);
    try {
      const { data } = await api.get<{ code: string; balance: number; type: string }>(`/vouchers/validate/${encodeURIComponent(code)}`);
      setAppliedVoucher(data);
      setVoucherInput('');
      setTabletDrawer(null);
      toast.success(`Vale ${data.code} aplicado (saldo ${fmt(data.balance)})`);
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Código de vale no válido');
    } finally {
      setVoucherChecking(false);
    }
  };

  // ── Submit state ──────────────────────────────────────────────────────
  const [isProcessing, setIsProcessing] = useState(false);
  const [saleResult,   setSaleResult]   = useState<{
    id: string;
    total: number;
    items: CartItem[];
    paymentMethod: PaymentMethod;
    paymentMethodLabel?: string;
    turnNumber?: number | null;
    menuOrderId?: string | null;
    customerName?: string | null;
    loyalty?: {
      pointsEarned: number;
      pointsRedeemed: number;
      rewardDiscount: number;
      rewardAppliedName: string | null;
      newBalance: number;
      pointsLabel?: string;
    } | null;
    pdfSaved?: boolean;
    printCount?: number;
    emittedInvoice?: PrintableInvoiceData | null;
    invoicePdfSaved?: boolean;
  } | null>(null);
  const [posReprintConfirm, setPosReprintConfirm] = useState(false);
  const [autoInvoiceArca, setAutoInvoiceArca] = useState(false);
  const [arcaPanelOpen, setArcaPanelOpen] = useState(false);
  const [arcaType, setArcaType] = useState<'AFIP_C' | 'AFIP_B' | 'AFIP_A'>('AFIP_C');
  const [arcaName, setArcaName] = useState('');
  const [arcaDoc, setArcaDoc] = useState('');
  const [emittingArca, setEmittingArca] = useState(false);
  const [submitError,  setSubmitError]  = useState<string | null>(null);

  // ── Cash change calculator ────────────────────────────────────────────
  const [cashReceived, setCashReceived] = useState('');
  const [tabletDrawer, setTabletDrawer] = useState<null | 'promo' | 'discount' | 'notes' | 'voucher'>(null);
  const [tabletNumpadOpen, setTabletNumpadOpen] = useState(false);
  const [tabletNumpadOffset, setTabletNumpadOffset] = useState({ x: 0, y: 0 });
  const tabletNumpadDragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const [openRegisters, setOpenRegisters] = useState<Array<{ id: string; terminalName?: string; status: string }>>([]);
  const [selectedCashRegisterId, setSelectedCashRegisterId] = useState<string | null>(null);
  const [tables, setTables] = useState<PosTableDTO[]>([]);
  const [selectedTableId, setSelectedTableId] = useState<string>('');
  const [returnToTables, setReturnToTables] = useState(false);
  const [sendingToTable, setSendingToTable] = useState(false);

  // ── Integración POS → Pedidos y Facturación ARCA ───────────────────────
  const posTurnEnabled = true;
  const billingEnabled = Boolean(
    subscription?.hasBilling &&
    !(tenant?.disabledModules ?? []).includes('hasBilling'),
  );
  const pedidosEnabled = Boolean(
    !(tenant?.disabledModules ?? []).includes('mod:pedidos') &&
    (tenant?.businessProfile === 'GASTRONOMY' || tenant?.businessProfile === 'HYBRID'
      ? subscription?.hasOnlineOrders && !(tenant?.disabledModules ?? []).includes('hasMenu')
      : subscription?.hasOnlineOrders || subscription?.hasEcommerce),
  );
  const isRetailDispatchMode = tenant?.businessProfile !== 'GASTRONOMY';
  const [sendOrderToDispatch, setSendOrderToDispatch] = useState(false);
  const [dispatchModalOpen, setDispatchModalOpen] = useState(false);
  const [posVisibleLimit, setPosVisibleLimit] = useState(80);
  const [creatingPendingOrder, setCreatingPendingOrder] = useState(false);
  const [dispatchType, setDispatchType] = useState<'TAKEAWAY' | 'DELIVERY'>('TAKEAWAY');
  const [dispatchAddress, setDispatchAddress] = useState('');
  const [dispatchFee, setDispatchFee] = useState('');

  // ── Borrador persistente completo del POS en localStorage (aislado por tenantId) ──
  const posDraftKey = tenant?.id ? `sm_pos_draft:${tenant.id}` : null;
  const posDraftHydratedRef = useRef<string | null>(null);

  useEffect(() => {
    if (!posDraftKey || typeof window === 'undefined') return;
    if (posDraftHydratedRef.current === posDraftKey) return;
    posDraftHydratedRef.current = posDraftKey;
    // Si viene un presupuesto o preventa desde Rutas/Presupuestos, priorizar ese handoff
    try {
      if (window.sessionStorage.getItem('sm_pos_pending_quote')) return;
    } catch { /* ignore */ }
    try {
      const raw = window.localStorage.getItem(posDraftKey);
      if (!raw) return;
      const d = JSON.parse(raw);
      if (!d || typeof d !== 'object') return;
      if (Array.isArray(d.cart) && d.cart.length > 0) setCart(d.cart);
      if (d.selectedClient && typeof d.selectedClient === 'object') setSelectedClient(d.selectedClient);
      if (typeof d.selectedRewardId === 'string') setSelectedRewardId(d.selectedRewardId);
      if (typeof d.selectedPriceListId === 'string' && d.selectedPriceListId) setSelectedPriceListId(d.selectedPriceListId);
      if (typeof d.discount === 'string') setDiscount(d.discount);
      if (d.paymentMethod === 'CASH' || d.paymentMethod === 'CARD' || d.paymentMethod === 'TRANSFER') setPaymentMethod(d.paymentMethod);
      if (typeof d.notes === 'string') setNotes(d.notes);
      if (typeof d.cashReceived === 'string') setCashReceived(d.cashReceived);
      if (Array.isArray(d.appliedPromoIds)) setAppliedPromoIds(d.appliedPromoIds);
      if (d.appliedVoucher && typeof d.appliedVoucher === 'object') setAppliedVoucher(d.appliedVoucher);
      if (typeof d.autoInvoiceArca === 'boolean') setAutoInvoiceArca(d.autoInvoiceArca);
      if (d.arcaType === 'AFIP_A' || d.arcaType === 'AFIP_B' || d.arcaType === 'AFIP_C') setArcaType(d.arcaType);
      if (typeof d.arcaName === 'string') setArcaName(d.arcaName);
      if (typeof d.arcaDoc === 'string') setArcaDoc(d.arcaDoc);
      if (typeof d.sendOrderToDispatch === 'boolean') setSendOrderToDispatch(d.sendOrderToDispatch);
      if (d.dispatchType === 'TAKEAWAY' || d.dispatchType === 'DELIVERY') setDispatchType(d.dispatchType);
      if (typeof d.dispatchAddress === 'string') setDispatchAddress(d.dispatchAddress);
      if (typeof d.dispatchFee === 'string') setDispatchFee(d.dispatchFee);
      if (typeof d.selectedTableId === 'string') setSelectedTableId(d.selectedTableId);
    } catch { /* ignore corrupt draft */ }
  }, [posDraftKey]);

  useEffect(() => {
    if (!posDraftKey || typeof window === 'undefined') return;
    if (posDraftHydratedRef.current !== posDraftKey) return;
    const isEmpty =
      cart.length === 0 &&
      !selectedClient &&
      !discount.trim() &&
      !notes.trim() &&
      !cashReceived.trim() &&
      !appliedVoucher &&
      !sendOrderToDispatch &&
      !arcaName.trim() &&
      !arcaDoc.trim();

    const flushDraft = () => {
      try {
        if (isEmpty) {
          window.localStorage.removeItem(posDraftKey);
        } else {
          window.localStorage.setItem(
            posDraftKey,
            JSON.stringify({
              cart,
              selectedClient,
              selectedRewardId,
              selectedPriceListId,
              discount,
              paymentMethod,
              notes,
              cashReceived,
              appliedPromoIds,
              appliedVoucher,
              autoInvoiceArca,
              arcaType,
              arcaName,
              arcaDoc,
              sendOrderToDispatch,
              dispatchType,
              dispatchAddress,
              dispatchFee,
              selectedTableId,
              updatedAt: Date.now(),
            }),
          );
        }
      } catch { /* ignore quota */ }
    };

    const timer = window.setTimeout(flushDraft, 250);
    window.addEventListener('beforeunload', flushDraft);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('beforeunload', flushDraft);
    };
  }, [
    posDraftKey,
    cart,
    selectedClient,
    selectedRewardId,
    selectedPriceListId,
    discount,
    paymentMethod,
    notes,
    cashReceived,
    appliedPromoIds,
    appliedVoucher,
    autoInvoiceArca,
    arcaType,
    arcaName,
    arcaDoc,
    sendOrderToDispatch,
    dispatchType,
    dispatchAddress,
    dispatchFee,
    selectedTableId,
  ]);
  const [assignTurn, setAssignTurn] = useState(true);
  const [turnsModalOpen, setTurnsModalOpen] = useState(false);
  const [advancingTurn, setAdvancingTurn] = useState(false);
  const [turnQueue, setTurnQueue] = useState<{
    currentCalled: { id: string; turnNumber: number; notes: string | null } | null;
    waiting: Array<{ id: string; turnNumber: number; notes: string | null; total: string; createdAt: string }>;
    completedCount: number;
    nextTurnNumber: number;
  }>({ currentCalled: null, waiting: [], completedCount: 0, nextTurnNumber: 1 });

  const loadTurnQueue = useCallback(async () => {
    if (!posTurnEnabled) return;
    try {
      const { data } = await api.get('/pos-turns/today');
      setTurnQueue({
        currentCalled: data.currentCalled ?? null,
        waiting: data.waiting ?? [],
        completedCount: data.completedCount ?? 0,
        nextTurnNumber: data.nextTurnNumber ?? 1,
      });
    } catch {}
  }, [posTurnEnabled]);

  useEffect(() => {
    loadTurnQueue();
  }, [loadTurnQueue]);

  const handleAdvanceNextTurn = async () => {
    setAdvancingTurn(true);
    try {
      const { data } = await api.post<{ called: { id: string; turnNumber: number } | null }>('/pos-turns/next');
      if (data.called) {
        toast.success(`Llamando Turno #${String(data.called.turnNumber).padStart(3, '0')}`);
      } else {
        toast.info('No quedan turnos en espera');
      }
      await loadTurnQueue();
    } catch {
      toast.error('Error al avanzar turno');
    } finally {
      setAdvancingTurn(false);
    }
  };

  const handleUpdateTurnStatus = async (saleId: string, turnStatus: 'WAITING' | 'CALLED' | 'COMPLETED') => {
    try {
      await api.patch(`/pos-turns/${saleId}`, { turnStatus });
      await loadTurnQueue();
    } catch {
      toast.error('Error al actualizar turno');
    }
  };

  const tablesEnabled = Boolean(
    subscription?.hasTables &&
    !(tenant?.disabledModules ?? []).includes('hasTables') &&
    tenant?.operatesWithTables !== false,
  );

  const selectedTable = useMemo(
    () => tables.find((t) => t.id === selectedTableId) ?? null,
    [tables, selectedTableId],
  );

  const loadTables = useCallback(async () => {
    if (!tablesEnabled) return;
    try {
      const { data } = await api.get<{ tables: PosTableDTO[] }>('/tables/board');
      setTables(data.tables ?? []);
    } catch {}
  }, [tablesEnabled]);

  useEffect(() => {
    if (!tablesEnabled || pathname !== '/pos') return;
    loadTables();
    try {
      const sp = new URLSearchParams(window.location.search);
      const tid = sp.get('tableId');
      const fromMesas = sp.get('from') === 'mesas';
      const actionParam = sp.get('action');
      if (tid) {
        setSelectedTableId(tid);
        setReturnToTables(fromMesas);
        if (actionParam === 'checkout') {
          setRightPanelTab('checkout');
        }
      } else if (!fromMesas) {
        setReturnToTables(false);
      }
    } catch {}
  }, [tablesEnabled, loadTables, pathname]);

  useRealtime(['table:updated', 'session:updated', 'kds:updated', 'sale:created'], () => {
    loadTables();
    loadTurnQueue();
  });

  // ── Load catalog ──────────────────────────────────────────────────────
  const loadCatalog = useCallback(async (silent = false) => {
    if (!silent) {
      setIsLoading(true);
      setLoadError(null);
    }

    if (!navigator.onLine) {
      try {
        const cachedProducts = await db.products.toArray();
        const cachedCategories = await db.categories.toArray();
        if (cachedProducts.length > 0) {
          setProducts(cachedProducts.map((p) => ({
            id: p.id,
            name: p.name,
            sku: p.sku || null,
            price: String(p.price),
            stock: p.stock,
            description: p.description || null,
            isActive: p.isActive,
            category: { id: p.categoryId, name: p.categoryName },
          })));
          setCategories(cachedCategories.map((c) => ({
            id: c.id,
            name: c.name,
            _count: { products: c.productCount },
          })));
          setLoadError(null);
          setIsLoading(false);
          return;
        } else {
          setLoadError('Sin conexión y sin datos en caché. Conectate a internet para cargar el catálogo.');
        }
      } catch {
        setLoadError('Error al acceder a los datos offline.');
      } finally {
        setIsLoading(false);
      }
      return;
    }

    try {
      const [prodRes, catRes, promoRes, cashRes] = await Promise.all([
        api.get('/products', { params: { limit: 9999, forSale: 'true' } }),
        api.get('/categories', { params: { forSale: 'true' } }),
        api.get<ActivePromotion[]>('/promotions/active').catch(() => ({ data: [] as ActivePromotion[] })),
        subscription?.hasCashRegister
          ? api.get<{ registers: Array<{ id: string; terminalName?: string; status: string }> }>('/caja/open-list').catch(() => ({ data: { registers: [] } }))
          : Promise.resolve({ data: { registers: [{ id: 'default', status: 'OPEN' }] } }),
      ]);

      const productsData = Array.isArray(prodRes.data) ? prodRes.data : prodRes.data?.data ?? [];
      const categoriesData = Array.isArray(catRes.data) ? catRes.data : [];
      const promosData = Array.isArray(promoRes.data) ? promoRes.data : [];

      setProducts(productsData);
      setCategories(categoriesData);
      setPromotions(promosData);
      const openRegs = cashRes.data?.registers ?? [];
      setOpenRegisters(openRegs);
      const savedRegId = typeof window !== 'undefined' ? localStorage.getItem('pos_cash_register_id') : null;
      const validReg = openRegs.find((r) => r.id === savedRegId) ?? openRegs[0] ?? null;
      setSelectedCashRegisterId(validReg?.id ?? null);
      setCashOpen(subscription?.hasCashRegister ? openRegs.length > 0 : true);

      syncManager.syncCatalog().catch(() => {});
    } catch {
      const cachedProducts = await db.products.toArray();
      if (cachedProducts.length > 0) {
        setProducts(cachedProducts.map((p) => ({
          id: p.id,
          name: p.name,
          sku: p.sku || null,
          price: String(p.price),
          stock: p.stock,
          description: p.description || null,
          isActive: p.isActive,
          category: { id: p.categoryId, name: p.categoryName },
        })));
        setCategories((await db.categories.toArray()).map((c) => ({
          id: c.id,
          name: c.name,
          _count: { products: c.productCount },
        })));
        setLoadError(null);
      } else {
        setLoadError('No se pudo cargar el catálogo. Verificá la conexión con la API.');
      }
    } finally {
      if (!silent) setIsLoading(false);
    }
  }, [subscription?.hasCashRegister]);

  // Actualizar catálogo en vivo en el POS cuando cambian fotos, precios o platos en Carta QR / Inventario
  useRealtime(['menu:updated'], () => {
    loadCatalog(true);
    loadTables();
    loadTurnQueue();
  });

  const initialCatalogLoadedRef = useRef(false);
  useEffect(() => {
    if (pathname === '/pos') {
      loadCatalog(initialCatalogLoadedRef.current);
      initialCatalogLoadedRef.current = true;
    }
  }, [pathname, loadCatalog]);

  // ── Derived: filtered product list (deferred para <100ms al tipear/escanear) ──
  const deferredSearch = useDeferredValue(search);
  const filtered = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return products.filter((p) => {
      const matchSearch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        (p.sku?.toLowerCase().includes(q) ?? false) ||
        (p.barcode?.toLowerCase().includes(q) ?? false) ||
        (p.variants?.some(
          (v) =>
            (v.barcode?.toLowerCase().includes(q) ?? false) ||
            (v.sku?.toLowerCase().includes(q) ?? false),
        ) ?? false);
      const matchCat = activeCategoryId === 'all' || p.category?.id === activeCategoryId;
      const matchSup = activeSupplierId === 'all' || p.defaultSupplierId === activeSupplierId;
      return matchSearch && matchCat && matchSup && p.isActive;
    });
  }, [products, deferredSearch, activeCategoryId, activeSupplierId]);

  // ── Cart operations ───────────────────────────────────────────────────
  const isProductOutOfStock = useCallback((product: Product) => {
    if (product.scope === 'MENU') {
      if (product.isAvailable === false) return true;
      if (product.trackMenuStock && !product.allowNegativeMenuStock && (product.menuStock ?? 0) <= 0) return true;
      return false;
    }
    const effectiveStock = typeof product.networkTotalStock === 'number'
      ? Math.max(product.stock, product.networkTotalStock)
      : product.stock;
    return !product.isService && effectiveStock <= 0;
  }, []);

  const toggleMenuAvailability = useCallback(async (e: React.MouseEvent, product: Product) => {
    e.stopPropagation();
    if (product.scope !== 'MENU') return;
    const next = product.isAvailable === false ? true : false;
    try {
      await api.patch(`/menu/items/${product.id}`, { isAvailable: next });
      setProducts((prev) => prev.map((p) => (p.id === product.id ? { ...p, isAvailable: next } : p)));
      toast.success(next ? `"${product.name}" disponible` : `"${product.name}" pausado (Agotado)`);
    } catch {
      toast.error('No se pudo actualizar disponibilidad');
    }
  }, []);

  const [weightModalProduct, setWeightModalProduct] = useState<{ product: Product; initialWeight?: number } | null>(null);
  const [modifierModalProduct, setModifierModalProduct] = useState<Product | null>(null);
  const [mpQrOpen, setMpQrOpen] = useState(false);

  const pushProductToCart = useCallback((
    product: Product,
    opts?: { weightQuantity?: number; selectedModifiers?: SelectedModifier[] },
  ) => {
    if (isProductOutOfStock(product)) return;
    let maxStock = 9999;
    if (product.scope === 'MENU') {
      if (product.trackMenuStock && !product.allowNegativeMenuStock) {
        maxStock = Math.max(0, product.menuStock ?? 0);
      }
    } else if (!product.isService) {
      const effectiveStock = typeof product.networkTotalStock === 'number'
        ? Math.max(product.stock, product.networkTotalStock)
        : product.stock;
      maxStock = Math.max(0, effectiveStock);
    }
    if (maxStock === 0) return;

    const modDelta = (opts?.selectedModifiers ?? []).reduce((s, m) => s + Number(m.priceDelta || 0), 0);
    const unitPrice = resolvePriceWithList(product, parseFloat(product.price), false) + modDelta;
    const modSuffix = opts?.selectedModifiers && opts.selectedModifiers.length > 0
      ? ` (${opts.selectedModifiers.map((m) => m.optionName).join(', ')})`
      : '';
    const wQty = opts?.weightQuantity;
    const displayName = wQty
      ? `${product.name} (${wQty} ${product.unit || 'kg'})${modSuffix}`
      : `${product.name}${modSuffix}`;

    const wPriceNum = product.wholesalePrice != null ? Number(product.wholesalePrice) : null;
    const wMinNum = product.wholesaleMinQty != null ? Number(product.wholesaleMinQty) : null;

    setCart((prev) => {
      // Productos por peso o con modificadores se agregan como línea propia
      if (wQty || (opts?.selectedModifiers && opts.selectedModifiers.length > 0)) {
        const nextItem = applyWholesaleToCartItem({
          productId: product.id,
          name: displayName,
          price: wQty ? Math.round(unitPrice * wQty) : unitPrice,
          retailPrice: unitPrice,
          wholesalePrice: wPriceNum,
          wholesaleMinQty: wMinNum,
          qty: 1,
          weightQuantity: wQty,
          unit: product.unit,
          selectedModifiers: opts?.selectedModifiers,
          stock: maxStock,
        });
        return [...prev, nextItem];
      }
      const existing = prev.find((i) => i.productId === product.id && !i.variantId && !i.weightQuantity && !i.selectedModifiers?.length);
      if (existing) {
        if (existing.qty >= maxStock) return prev;
        return prev.map((i) =>
          i === existing ? applyWholesaleToCartItem({ ...i, qty: i.qty + 1 }) : i,
        );
      }
      const freshItem = applyWholesaleToCartItem({
        productId: product.id,
        name: product.name,
        price: unitPrice,
        retailPrice: unitPrice,
        wholesalePrice: wPriceNum,
        wholesaleMinQty: wMinNum,
        qty: 1,
        stock: maxStock,
      });
      return [...prev, freshItem];
    });
  }, [isProductOutOfStock, resolvePriceWithList]);

  const pushVariantToCart = useCallback((product: Product, variant: PosVariantOption) => {
    if (variant.stock <= 0) return;
    const hasVarPrice = variant.price !== null && variant.price !== undefined;
    const rawPrice = hasVarPrice ? Number(variant.price) : parseFloat(product.price);
    const unitPrice = resolvePriceWithList(product, rawPrice, hasVarPrice);
    setCart((prev) => {
      const existing = prev.find((i) => i.productId === product.id && i.variantId === variant.id);
      if (existing) {
        if (existing.qty >= variant.stock) return prev;
        return prev.map((i) => i === existing ? { ...i, qty: i.qty + 1 } : i);
      }
      return [...prev, {
        productId: product.id,
        variantId: variant.id,
        variantName: variant.name,
        name: `${product.name} · ${variant.name}`,
        price: unitPrice,
        qty: 1,
        stock: variant.stock,
      }];
    });
  }, [resolvePriceWithList]);

  const addToCart = useCallback((product: Product) => {
    if (isProductOutOfStock(product)) return;
    if (product.hasVariants && Array.isArray(product.variants) && product.variants.length > 0) {
      setVariantModalProduct(product);
      return;
    }
    if (tenant?.weighingScaleEnabled && (product.sellByWeight || (product.unit && product.unit !== 'u'))) {
      setWeightModalProduct({ product });
      return;
    }
    const groups = Array.isArray(product.modifierGroups) ? product.modifierGroups.filter((g) => g.options?.some((o) => o.name.trim())) : [];
    if (tenant?.modifiersEnabled && groups.length > 0) {
      setModifierModalProduct(product);
      return;
    }
    pushProductToCart(product);
  }, [isProductOutOfStock, tenant?.weighingScaleEnabled, tenant?.modifiersEnabled, pushProductToCart]);

  const handleOpenCashDrawer = async () => {
    const res = await openCashDrawerWebUsb();
    if (res.ok) {
      api.post('/caja/drawer-opened', { reason: 'Apertura manual desde POS' }).catch(() => {});
      toast.success(res.message);
    } else {
      toast.info(res.message);
    }
  };

  const updateQty = useCallback((productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((i) => (i.productId === productId ? applyWholesaleToCartItem({ ...i, qty: i.qty + delta }) : i))
        .filter((i) => i.qty > 0),
    );
  }, []);

  const setItemQty = useCallback((productId: string, rawQty: number) => {
    if (!Number.isFinite(rawQty)) return;
    setCart((prev) =>
      prev.map((i) => {
        if (i.productId !== productId) return i;
        const maxStock = Number.isFinite(i.stock) && i.stock > 0 ? i.stock : 999999;
        const clamped = Math.min(maxStock, Math.max(1, Math.floor(rawQty)));
        return applyWholesaleToCartItem({ ...i, qty: clamped });
      }),
    );
  }, []);

  const removeItem = useCallback((productId: string) => {
    setCart((prev) => prev.filter((i) => i.productId !== productId));
  }, []);

  // ── Totals & stackable promotions (#05 & #06) ─────────────────────────
  const subtotal = cart.reduce((s, i) => s + i.price * i.qty, 0);

  // Recalcula automáticamente el descuento acumulado de todas las promociones elegidas
  const appliedPromos = useMemo(
    () => promotions.filter((p) => appliedPromoIds.includes(p.id)),
    [promotions, appliedPromoIds],
  );

  const promosDiscountTotal = useMemo(() => {
    if (appliedPromos.length === 0 || cart.length === 0) return 0;
    let remaining = subtotal;
    let totalPromoDisc = 0;

    for (const promo of appliedPromos) {
      if (promo.minPurchase && subtotal < Number(promo.minPurchase)) continue;
      const eligibleSubtotal = cart.reduce((sum, item) => {
        if (promo.scope === 'ALL') return sum + item.price * item.qty;
        if (promo.scope === 'PRODUCTS') {
          return promo.productIds.includes(item.productId) ? sum + item.price * item.qty : sum;
        }
        if (promo.scope === 'CATEGORY') {
          const prod = products.find((p) => p.id === item.productId);
          return prod?.category?.id === promo.categoryId ? sum + item.price * item.qty : sum;
        }
        return sum;
      }, 0);
      if (eligibleSubtotal <= 0) continue;
      const base = Math.min(eligibleSubtotal, remaining);
      const val = Number(promo.value);
      const disc = promo.type === 'PERCENTAGE' ? Math.round((base * val) / 100) : Math.min(val, base);
      totalPromoDisc += disc;
      remaining = Math.max(0, remaining - disc);
    }
    return Math.min(totalPromoDisc, subtotal);
  }, [appliedPromos, cart, products, subtotal]);

  const manualDiscount = Math.max(parseFloat(discount) || 0, 0);
  const discountAmount = Math.min(promosDiscountTotal + manualDiscount, subtotal);
  const loyaltyRewardDiscount = Math.min(loyaltyPreview?.selectedRewardDiscount ?? 0, Math.max(0, subtotal - discountAmount));
  const preVoucherTotal = Math.max(0, subtotal - discountAmount - loyaltyRewardDiscount);
  const voucherDiscountAmount = appliedVoucher ? Math.min(appliedVoucher.balance, preVoucherTotal) : 0;
  const total          = Math.max(0, preVoucherTotal - voucherDiscountAmount);
  const cashNum        = parseFloat(cashReceived) || 0;
  const change         = cashNum > 0 ? cashNum - total : null;

  // ── Quick open cash register from POS modal (#11) ─────────────────────
  const handleQuickOpenCash = async () => {
    setOpeningCashLoading(true);
    try {
      await api.post('/caja/open', { openingAmount: Math.max(0, Number(openingCashAmount) || 0) });
      setCashOpen(true);
      setCashAlertOpen(false);
      toast.success('Caja abierta correctamente. Ya podés registrar ventas.');
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'No se pudo abrir la caja';
      toast.error(msg);
    } finally {
      setOpeningCashLoading(false);
    }
  };

  // ── Process sale ──────────────────────────────────────────────────────
  const pendingIdempotencyKeyRef = useRef<string | null>(null);
  const handleProcessSale = async (
    bypassCashCheck = false,
    opts?: {
      paymentMethodOverride?: PaymentMethod;
      paymentMethodLabel?: string;
      payments?: SplitCheckoutConfirmPayload['payments'];
      tipAmount?: number;
    },
  ) => {
    if (cart.length === 0 || isProcessing) return;
    if (!bypassCashCheck && subscription?.hasCashRegister && cashOpen === false && navigator.onLine) {
      setCashAlertOpen(true);
      return;
    }
    const effectivePaymentMethod = opts?.paymentMethodOverride ?? paymentMethod;
    const effectivePaymentLabel = opts?.paymentMethodLabel;
    setIsProcessing(true);
    setSubmitError(null);

    // Reutilizar la misma idempotencyKey en reintentos del mismo carrito para evitar doble cobro
    if (!pendingIdempotencyKeyRef.current) {
      pendingIdempotencyKeyRef.current = `ik_${crypto.randomUUID()}`;
    }
    const idempotencyKey = pendingIdempotencyKeyRef.current;

    if (!navigator.onLine) {
      if (!offlinePermission.canSellOffline) {
        setSubmitError(
          `Sin conexión: solo el equipo principal (${offlinePermission.primaryDeviceName || 'PC Principal'}) está habilitado para evitar errores de stock. Si se cortó la luz, activá el Modo Emergencia en la barra superior.`,
        );
        setIsProcessing(false);
        return;
      }
      try {
        const saleItems = cart.map((i) => ({
          productId: i.productId,
          quantity: i.qty,
          unitPrice: i.price,
        }));
        const provisionalNumber = `OFF-${Date.now().toString(36).toUpperCase().slice(-6)}`;
        const defaultOfflineInvoiceType: 'AFIP_B' | 'AFIP_C' =
          (tenant as { taxCondition?: string } | null)?.taxCondition === 'RESPONSABLE_INSCRIPTO'
            ? 'AFIP_B'
            : 'AFIP_C';
        const offlineBilling =
          billingEnabled && autoInvoiceArca
            ? {
                invoiceType: defaultOfflineInvoiceType,
                recipientName: selectedClient?.name || undefined,
                recipientDocType: 99,
              }
            : undefined;

        await syncManager.saveSaleOffline({
          tenantId: tenant?.id,
          idempotencyKey,
          paymentMethod: effectivePaymentMethod,
          discount: discountAmount,
          notes: notes || '',
          cashRegisterId: selectedCashRegisterId || null,
          provisionalNumber,
          billing: offlineBilling,
          items: saleItems,
          total,
          createdAt: new Date().toISOString(),
        });
        pendingIdempotencyKeyRef.current = null;

        for (const item of cart) {
          const product = await db.products.get(item.productId);
          if (product) {
            if (product.scope === 'MENU' && product.trackMenuStock) {
              const nextMenu = (product.menuStock ?? 0) - item.qty;
              await db.products.update(item.productId, {
                menuStock: nextMenu,
                ...(nextMenu <= 0 && !product.allowNegativeMenuStock ? { isAvailable: false } : {}),
              });
            } else if (!product.isService && product.scope !== 'MENU') {
              await db.products.update(item.productId, {
                stock: Math.max(0, product.stock - item.qty),
              });
            }
          }
        }

        setProducts((prev) =>
          prev.map((p) => {
            const cartItem = cart.find((c) => c.productId === p.id);
            if (!cartItem) return p;
            if (p.scope === 'MENU' && p.trackMenuStock) {
              const nextMenu = (p.menuStock ?? 0) - cartItem.qty;
              return {
                ...p,
                menuStock: nextMenu,
                ...(nextMenu <= 0 && !p.allowNegativeMenuStock ? { isAvailable: false } : {}),
              };
            }
            if (!p.isService && p.scope !== 'MENU') {
              return { ...p, stock: Math.max(0, p.stock - cartItem.qty) };
            }
            return p;
          }),
        );

        const provisionalInvoice: PrintableInvoiceData | null = offlineBilling
          ? {
              documentId: provisionalNumber,
              invoiceType: offlineBilling.invoiceType,
              docNumber: provisionalNumber,
              storeName: tenant?.name ?? 'Comercio',
              storeAddress: tenant?.address ?? null,
              storePhone: tenant?.phone ?? null,
              emitterCuit: null,
              puntoVenta: null,
              dateLabel: new Date().toLocaleString('es-AR'),
              createdAt: new Date(),
              recipientName: offlineBilling.recipientName || 'Consumidor Final',
              recipientDoc: null,
              paymentMethodLabel:
                effectivePaymentLabel ||
                (PAYMENT_OPTIONS.find((p) => p.value === effectivePaymentMethod)?.label ?? effectivePaymentMethod),
              items: cart.map((i) => ({
                name: i.name,
                qty: i.qty,
                unitPrice: i.price,
                subtotal: i.price * i.qty,
              })),
              total,
              cae: null,
              caeExpiry: null,
              afipQrUrl: null,
              pendingArca: true,
            }
          : null;

        setPosReprintConfirm(false);
        setArcaPanelOpen(false);
        setArcaName('');
        setArcaDoc('');
        setSaleResult({
          id: provisionalNumber,
          total,
          items: [...cart],
          paymentMethod: effectivePaymentMethod,
          paymentMethodLabel: effectivePaymentLabel,
          customerName: selectedClient?.name ?? null,
          pdfSaved: false,
          printCount: 0,
          emittedInvoice: provisionalInvoice,
          invoicePdfSaved: false,
        });
        toast.success(
          offlineBilling
            ? `Venta ${provisionalNumber} guardada offline · Factura pendiente de envío a ARCA (lista para imprimir).`
            : `Venta provisoria ${provisionalNumber} guardada offline. Se sincronizará al reconectar.`,
        );
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Error al guardar la venta offline';
        setSubmitError(msg);
      } finally {
        setIsProcessing(false);
      }
      return;
    }

    try {
      const promoSummary = appliedPromos.length > 0 ? `Promos: ${appliedPromos.map((p) => p.name).join(' + ')}` : '';
      const mpNote = effectivePaymentLabel === 'Mercado Pago' ? 'Cobro QR Mercado Pago' : '';
      const finalNotes = [notes.trim(), mpNote, promoSummary].filter(Boolean).join(' · ') || undefined;
      const { data } = await api.post<{
        id: string;
        total: string;
        turnNumber?: number | null;
        menuOrderId?: string | null;
        loyalty?: {
          pointsEarned: number;
          pointsRedeemed: number;
          rewardDiscount: number;
          rewardAppliedName: string | null;
          newBalance: number;
        } | null;
      }>('/sales', {
        paymentMethod: effectivePaymentMethod,
        discount:  discountAmount,
        notes:     finalNotes,
        items:     cart.map((i) => ({
          productId: i.productId,
          ...(i.variantId ? { variantId: i.variantId } : {}),
          quantity: i.qty,
          ...(i.weightQuantity ? { weightQuantity: i.weightQuantity } : {}),
          ...(i.selectedModifiers && i.selectedModifiers.length > 0 ? { selectedModifiers: i.selectedModifiers } : {}),
        })),
        idempotencyKey,
        cashRegisterId: selectedCashRegisterId || undefined,
        assignTurn: posTurnEnabled ? assignTurn : false,
        sendToOrders: pedidosEnabled && !selectedTable && (!isRetailDispatchMode || sendOrderToDispatch),
        ...(pedidosEnabled && !selectedTable && isRetailDispatchMode && sendOrderToDispatch
          ? {
              orderType: dispatchType,
              deliveryAddress: dispatchType === 'DELIVERY' ? (dispatchAddress.trim() || null) : null,
              deliveryFee: dispatchType === 'DELIVERY' && parseFloat(dispatchFee) > 0 ? parseFloat(dispatchFee) : undefined,
            }
          : {}),
        clientId: selectedClient?.id ?? null,
        redeemRewardId: selectedRewardId ?? null,
        priceListId: selectedPriceListId || null,
        voucherCode: appliedVoucher?.code ?? null,
        ...(opts?.payments && opts.payments.length > 0 ? { payments: opts.payments } : {}),
        ...(opts?.tipAmount && opts.tipAmount > 0 ? { tipAmount: opts.tipAmount } : {}),
      });
      const nextSaleResult = {
        id: data.id,
        total: parseFloat(data.total),
        items: [...cart],
        paymentMethod: effectivePaymentMethod,
        paymentMethodLabel: effectivePaymentLabel,
        turnNumber: data.turnNumber ?? null,
        menuOrderId: data.menuOrderId ?? null,
        customerName: selectedClient?.name ?? null,
        loyalty: data.loyalty
          ? { ...data.loyalty, pointsLabel: loyaltyPreview?.pointsLabel || 'pts' }
          : null,
        pdfSaved: false,
        printCount: 0,
        emittedInvoice: null as PrintableInvoiceData | null,
        invoicePdfSaved: false,
      };
      setPosReprintConfirm(false);
      setArcaPanelOpen(false);
      setArcaName('');
      setArcaDoc('');
      setSaleResult(nextSaleResult);
      // Apertura automática del cajón de dinero al cobrar en Efectivo (si está configurado)
      if (tenant?.cashDrawerEnabled && tenant?.cashDrawerAutoOpen !== false && effectivePaymentMethod === 'CASH') {
        openCashDrawerWebUsb().catch(() => {});
      }
      // Actualizar Visor Cliente a "¡Gracias por tu compra!"
      if (tenant?.customerDisplayEnabled) {
        publishCustomerDisplay({
          tenantName: tenant.name,
          status: 'THANK_YOU',
          items: [],
          subtotal: 0,
          discount: 0,
          total: parseFloat(data.total),
          updatedAt: Date.now(),
        });
      }
      // Guardado silencioso automático de ticket PDF en carpeta configurada (si está activo)
      const ticketCfg = resolveTicketSettings(tenant);
      if (ticketCfg.autoSavePdf) {
        saveTicketPdfToFolder(buildTicketPayload(nextSaleResult), ticketCfg)
          .then((pdfRes) => {
            if (pdfRes.ok) {
              setSaleResult((prev) => (prev && prev.id === nextSaleResult.id ? { ...prev, pdfSaved: true } : prev));
              if (nextSaleResult.menuOrderId) {
                api
                  .patch(`/menu/orders/${nextSaleResult.menuOrderId}/ticket-meta`, {
                    pdfSaved: true,
                    pdfFileName: pdfRes.relativePath,
                  })
                  .catch(() => {});
              }
              if (pdfRes.mode === 'folder' && !pdfRes.skippedDuplicate) {
                toast.success(`Ticket PDF guardado en /${ticketCfg.folderName}/${pdfRes.relativePath}`);
              }
            }
          })
          .catch(() => {});
      }
      // Venta confirmada: limpiar idempotencyKey para el próximo carrito
      pendingIdempotencyKeyRef.current = null;
      // Derivar tipo de comprobante ARCA según condición ante IVA del comercio (RI -> B, Monotributo -> C)
      if (billingEnabled && autoInvoiceArca) {
        const defaultInvoiceType =
          (tenant as { taxCondition?: string } | null)?.taxCondition === 'RESPONSABLE_INSCRIPTO'
            ? 'AFIP_B'
            : 'AFIP_C';
        emitArcaForSale(nextSaleResult, { invoiceType: defaultInvoiceType });
      }
      toast.success(
        data.turnNumber
          ? `Venta registrada · Turno #${String(data.turnNumber).padStart(3, '0')} · ${fmt(parseFloat(data.total))}`
          : `Venta registrada · ${fmt(parseFloat(data.total))}`,
      );
      if (posTurnEnabled) loadTurnQueue();
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { error?: string } }; code?: string };
      // Si hubo microcorte de red (sin respuesta del servidor) y el equipo puede vender offline, ofrecer/encolar conservando idempotencyKey
      if (!axiosErr?.response && offlinePermission.canSellOffline) {
        try {
          const provisionalNumber = `OFF-${Date.now().toString(36).toUpperCase().slice(-6)}`;
          const defaultOfflineInvoiceType: 'AFIP_B' | 'AFIP_C' =
            (tenant as { taxCondition?: string } | null)?.taxCondition === 'RESPONSABLE_INSCRIPTO'
              ? 'AFIP_B'
              : 'AFIP_C';
          const offlineBilling =
            billingEnabled && autoInvoiceArca
              ? {
                  invoiceType: defaultOfflineInvoiceType,
                  recipientName: selectedClient?.name || undefined,
                  recipientDocType: 99,
                }
              : undefined;
          await syncManager.saveSaleOffline({
            tenantId: tenant?.id,
            idempotencyKey,
            paymentMethod: effectivePaymentMethod,
            discount: discountAmount,
            notes: notes || '',
            cashRegisterId: selectedCashRegisterId || null,
            provisionalNumber,
            billing: offlineBilling,
            items: cart.map((i) => ({ productId: i.productId, quantity: i.qty, unitPrice: i.price })),
            total,
            createdAt: new Date().toISOString(),
          });
          pendingIdempotencyKeyRef.current = null;
          setCart([]);
          setDiscount('');
      setAppliedVoucher(null);
      setVoucherInput('');
          setCashReceived('');
          setNotes('');
          toast.warning(`Sin respuesta del servidor: venta guardada offline (${provisionalNumber}). Se sincronizará automáticamente.`);
          return;
        } catch {
          // Si falla guardar offline, mostrar el error normal
        }
      }
      const msg = axiosErr?.response?.data?.error ?? 'Error al procesar la venta. Intentá de nuevo.';
      setSubmitError(msg);
    } finally {
      setIsProcessing(false);
    }
  };

  const emitArcaForSale = async (
    targetSale: {
      id: string;
      total: number;
      items: CartItem[];
      paymentMethod: PaymentMethod;
      paymentMethodLabel?: string;
    },
    opts: { invoiceType: 'AFIP_A' | 'AFIP_B' | 'AFIP_C'; recipientName?: string; recipientDoc?: string },
  ) => {
    setEmittingArca(true);
    try {
      const cleanDoc = opts.recipientDoc?.replace(/\D/g, '') || undefined;
      const docTypeNum = cleanDoc ? (cleanDoc.length === 11 ? 80 : 96) : 99;

      // Modo sin conexión (o venta generada offline): encolar en IndexedDB y generar comprobante provisorio imprimible
      if (!navigator.onLine || targetSale.id.startsWith('OFF-')) {
        await syncManager.attachBillingToOfflineSale(targetSale.id, {
          invoiceType: opts.invoiceType,
          recipientName: opts.recipientName?.trim() || undefined,
          recipientCuit: cleanDoc,
          recipientDocType: docTypeNum,
        });

        const invData: PrintableInvoiceData = {
          documentId: targetSale.id,
          invoiceType: opts.invoiceType,
          docNumber: targetSale.id,
          storeName: tenant?.name ?? 'Comercio',
          storeAddress: tenant?.address ?? null,
          storePhone: tenant?.phone ?? null,
          emitterCuit: null,
          puntoVenta: null,
          dateLabel: new Date().toLocaleString('es-AR'),
          createdAt: new Date(),
          recipientName: opts.recipientName?.trim() || 'Consumidor Final',
          recipientDoc: cleanDoc ?? null,
          paymentMethodLabel:
            targetSale.paymentMethodLabel ||
            (PAYMENT_OPTIONS.find((p) => p.value === targetSale.paymentMethod)?.label ?? targetSale.paymentMethod),
          items: targetSale.items.map((i) => ({
            name: i.name,
            qty: i.qty,
            unitPrice: i.price,
            subtotal: i.price * i.qty,
          })),
          total: targetSale.total,
          cae: null,
          caeExpiry: null,
          afipQrUrl: null,
          pendingArca: true,
        };

        setSaleResult((prev) =>
          prev && prev.id === targetSale.id ? { ...prev, emittedInvoice: invData } : prev,
        );
        setArcaPanelOpen(false);
        toast.info(`Factura provisoria ${targetSale.id} lista para imprimir · Pendiente de envío a ARCA al volver internet.`);
        return;
      }

      const { data } = await api.post<{
        queued?: boolean;
        message?: string;
        newDocument?: {
          id: string;
          docType: string;
          invoiceNumber?: number | null;
          cae?: string | null;
          caeExpiry?: string | null;
          qrUrl?: string | null;
          recipientName?: string | null;
          recipientDoc?: string | null;
          createdAt?: string;
        };
        simulated?: boolean;
        afipMeta?: { cuit?: string | null; puntoVenta?: number | null };
      }>(`/billing/emit/${targetSale.id}`, {
        invoiceType: opts.invoiceType,
        recipientName: opts.recipientName?.trim() || undefined,
        recipientDoc: cleanDoc,
        recipientDocType: cleanDoc ? (cleanDoc.length === 11 ? 80 : 96) : 99,
      });

      if (data.queued) {
        toast.info(data.message ?? 'Factura encolada para reintento automático con ARCA');
        return;
      }

      const doc = data.newDocument;
      if (!doc) return;

      const pvStr = String(data.afipMeta?.puntoVenta ?? 1).padStart(4, '0');
      const numStr = String(doc.invoiceNumber ?? 0).padStart(8, '0');
      const formattedDocNumber = `${pvStr}-${numStr}`;

      const invData: PrintableInvoiceData = {
        documentId: doc.id,
        invoiceType: doc.docType,
        docNumber: formattedDocNumber,
        storeName: tenant?.name ?? 'Comercio',
        storeAddress: tenant?.address ?? null,
        storePhone: tenant?.phone ?? null,
        emitterCuit: data.afipMeta?.cuit ?? null,
        puntoVenta: data.afipMeta?.puntoVenta ?? 1,
        dateLabel: new Date(doc.createdAt ?? Date.now()).toLocaleString('es-AR'),
        createdAt: doc.createdAt ?? new Date(),
        recipientName: doc.recipientName ?? 'Consumidor Final',
        recipientDoc: doc.recipientDoc ?? null,
        paymentMethodLabel: targetSale.paymentMethodLabel || (PAYMENT_OPTIONS.find((p) => p.value === targetSale.paymentMethod)?.label ?? targetSale.paymentMethod),
        items: targetSale.items.map((i) => ({
          name: i.name,
          qty: i.qty,
          unitPrice: i.price,
          subtotal: i.price * i.qty,
        })),
        total: targetSale.total,
        cae: doc.cae ?? null,
        caeExpiry: doc.caeExpiry ? new Date(doc.caeExpiry).toLocaleDateString('es-AR') : null,
        afipQrUrl: doc.qrUrl ?? null,
        simulated: Boolean(data.simulated),
      };

      setSaleResult((prev) =>
        prev && prev.id === targetSale.id ? { ...prev, emittedInvoice: invData } : prev,
      );
      setArcaPanelOpen(false);

      const cfg = resolveTicketSettings(tenant);
      if (cfg.autoSavePdf || cfg.folderName) {
        const pdfRes = await saveInvoicePdfToFolder(invData, cfg).catch(() => null);
        if (pdfRes?.ok) {
          setSaleResult((prev) =>
            prev && prev.id === targetSale.id ? { ...prev, invoicePdfSaved: true } : prev,
          );
          toast.success(
            pdfRes.mode === 'folder'
              ? `Factura ${formattedDocNumber} emitida · PDF guardado en /${cfg.folderName}/${pdfRes.relativePath}`
              : `Factura ${formattedDocNumber} emitida · PDF descargado`,
          );
          return;
        }
      }
      toast.success(`Factura ${formattedDocNumber} emitida${doc.cae ? ` · CAE ${doc.cae}` : ''}`);
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Error al emitir Factura ARCA');
    } finally {
      setEmittingArca(false);
    }
  };

  /** Envía los ítems del carrito a la mesa seleccionada y (si KDS está activo) los manda al Monitor Cocina */
  const handleSendCartToTable = async () => {
    if (!selectedTable || cart.length === 0) return;
    setSendingToTable(true);
    setSubmitError(null);
    const kdsActive = Boolean(
      subscription?.hasOnlineOrders &&
      !(tenant?.disabledModules ?? []).includes('mod:pedidos'),
    );
    try {
      let sessionId = selectedTable.activeSession?.id;
      if (!sessionId) {
        const { data: opened } = await api.post<{ id: string }>(`/tables/${selectedTable.id}/open`, { guestsCount: 2 });
        sessionId = opened.id;
      }
      await api.post(`/tables/sessions/${sessionId}/items`, {
        items: cart.map((i) => ({
          productId: i.productId,
          name: i.name,
          unitPrice: i.price,
          quantity: i.qty,
          notes: notes.trim() || undefined,
        })),
      });
      if (kdsActive) {
        await api.post(`/tables/sessions/${sessionId}/send-kds`);
        toast.success(`Pedido enviado a Mesa ${selectedTable.number} y Cocina (KDS)`);
      } else {
        toast.success(`Pedido cargado en Mesa ${selectedTable.number}`);
      }
      setCart([]);
      setNotes('');
      await loadTables();
      if (returnToTables) {
        setReturnToTables(false);
        setSelectedTableId('');
        router.push('/mesas');
      }
    } catch (err: any) {
      const msg = err?.response?.data?.error ?? 'Error al enviar el pedido a la mesa';
      setSubmitError(msg);
      toast.error(msg);
    } finally {
      setSendingToTable(false);
    }
  };

  /** Cobra la mesa seleccionada (incluyendo lo que ya estaba cargado en la mesa + lo que haya en el carrito) */
  const handleCheckoutSelectedTable = async (opts?: {
    payments?: SplitCheckoutConfirmPayload['payments'];
    tipAmount?: number;
    paymentMethodLabel?: string;
  }) => {
    if (!selectedTable) return;
    setIsProcessing(true);
    setSubmitError(null);
    try {
      let sessionId = selectedTable.activeSession?.id;
      if (!sessionId && cart.length > 0) {
        const { data: opened } = await api.post<{ id: string }>(`/tables/${selectedTable.id}/open`, { guestsCount: 2 });
        sessionId = opened.id;
      }
      if (!sessionId) {
        toast.error('Esta mesa no tiene consumos cargados');
        return;
      }
      if (cart.length > 0) {
        await api.post(`/tables/sessions/${sessionId}/items`, {
          items: cart.map((i) => ({
            productId: i.productId,
            name: i.name,
            unitPrice: i.price,
            quantity: i.qty,
          })),
        });
      }
      const { data } = await api.post<{ sale: { id: string; total: string }; closed: boolean }>(
        `/tables/sessions/${sessionId}/checkout`,
        {
          paymentMethod,
          cashRegisterId: selectedCashRegisterId || undefined,
          clientId: selectedClient?.id || undefined,
          discount: discountAmount,
          tipAmount: opts?.tipAmount ?? 0,
          ...(opts?.payments && opts.payments.length > 0 ? { payments: opts.payments } : {}),
          closeSession: true,
          notes: notes.trim() || `Mesa ${selectedTable.number}${opts?.paymentMethodLabel ? ` · ${opts.paymentMethodLabel}` : ''}`,
        },
      );
      const tipSuffix = opts?.tipAmount && opts.tipAmount > 0 ? ` (+ ${fmt(opts.tipAmount)} propina)` : '';
      toast.success(`Mesa ${selectedTable.number} cobrada y liberada · ${fmt(Number(data.sale.total))}${tipSuffix}`);
      setCart([]);
      setDiscount('');
      setAppliedVoucher(null);
      setVoucherInput('');
      setNotes('');
      setCashReceived('');
      setSelectedTableId('');
      await Promise.all([loadTables(), loadCatalog()]);
      if (returnToTables) {
        setReturnToTables(false);
        router.push('/mesas');
      }
    } catch (err: any) {
      const msg = err?.response?.data?.error ?? 'Error al cobrar la mesa';
      setSubmitError(msg);
      toast.error(msg);
    } finally {
      setIsProcessing(false);
    }
  };

  const handlePromosChange = (nextIds: string[]) => {
    const validIds: string[] = [];
    for (const id of nextIds) {
      const promo = promotions.find((p) => p.id === id);
      if (!promo) continue;
      if (promo.minPurchase && subtotal < Number(promo.minPurchase)) {
        toast.error(`"${promo.name}" requiere compra mínima de ${fmt(Number(promo.minPurchase))}`);
        continue;
      }
      if (promo.paymentMethod && promo.paymentMethod !== paymentMethod && !appliedPromoIds.includes(id)) {
        setPaymentMethod(promo.paymentMethod);
      }
      validIds.push(id);
    }
    setAppliedPromoIds(validIds);
  };

  const startNewSale = () => {
    setCart([]);
    setDiscount('');
    setAppliedPromoIds([]);
    setAppliedVoucher(null);
    setVoucherInput('');
    setNotes('');
    setPaymentMethod('CASH');
    setCashReceived('');
    setSelectedClient(null);
    setSelectedRewardId(null);
    setLoyaltyPreview(null);
    setSaleResult(null);
    setSubmitError(null);
    loadCatalog(true);   // recarga stock en segundo plano sin blanquear el POS
  };

  // Sincronizar ticket en vivo hacia el Visor Cliente (/visor-cliente) si está habilitado
  useEffect(() => {
    if (!tenant?.customerDisplayEnabled || saleResult) return;
    publishCustomerDisplay({
      tenantName: tenant.name,
      status: cart.length === 0 ? 'IDLE' : 'CART',
      items: cart.map((i) => ({
        name: i.name,
        qtyLabel: i.weightQuantity ? `${i.weightQuantity} ${i.unit || 'kg'}` : `${i.qty}×`,
        unitPrice: i.price,
        subtotal: i.price * i.qty,
        modifiers: i.selectedModifiers?.map((m) => m.optionName),
      })),
      subtotal,
      discount: discountAmount,
      total,
      paymentMethod,
      updatedAt: Date.now(),
    });
  }, [tenant?.customerDisplayEnabled, tenant?.name, cart, subtotal, discountAmount, total, paymentMethod, saleResult]);

  // Beep sintético liviano (Web Audio API) para feedback inmediato del lector de códigos de barras
  const playScannerBeep = useCallback((kind: 'ok' | 'error') => {
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = kind === 'ok' ? 'sine' : 'sawtooth';
      osc.frequency.value = kind === 'ok' ? 1040 : 240;
      gain.gain.value = kind === 'ok' ? 0.08 : 0.1;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + (kind === 'ok' ? 0.075 : 0.18));
      setTimeout(() => { ctx.close().catch(() => {}); }, 260);
    } catch {
      // Silencioso si el navegador bloquea audio antes de interacción
    }
  }, []);

  // Procesador unificado de escaneo de código de barras (pistola USB/Bluetooth o Enter en el buscador)
  const handleBarcodeScan = useCallback((rawCode: string, allowSingleFilteredFallback = false): boolean => {
    const code = rawCode.trim();
    if (!code) return false;
    const norm = code.toLowerCase();

    // 1) Etiqueta de balanza EAN-13 (20xxxxx / 21xxxxx)
    if (tenant?.weighingScaleEnabled && code.length === 13 && /^(20|21)\d{11}$/.test(code)) {
      const parsed = parseScaleBarcode(code);
      if (parsed) {
        const matched = products.find((p) => p.scalePlu && p.scalePlu.padStart(5, '0') === parsed.plu);
        if (matched) {
          const unitPrice = parseFloat(matched.price) || 0;
          const weightKg = parsed.mode === 'WEIGHT'
            ? parsed.weightKg!
            : (unitPrice > 0 ? Math.round(((parsed.totalPrice ?? 0) / unitPrice) * 1000) / 1000 : 1);
          pushProductToCart(matched, { weightQuantity: weightKg });
          playScannerBeep('ok');
          toast.success(`Balanza: ${matched.name} (${weightKg} ${matched.unit || 'kg'})`);
          return true;
        }
      }
    }

    // 2) Coincidencia exacta por código de barras de variante o SKU de variante
    for (const p of products) {
      if (!p.isActive || !Array.isArray(p.variants) || p.variants.length === 0) continue;
      const matchedVar = p.variants.find(
        (v) =>
          (v.barcode?.trim().toLowerCase() === norm) ||
          (v.sku?.trim().toLowerCase() === norm),
      );
      if (matchedVar) {
        if (matchedVar.stock <= 0) {
          playScannerBeep('error');
          toast.error(`"${p.name} · ${matchedVar.name}" sin stock disponible`);
          return true;
        }
        const prevQty = cart.find((i) => i.productId === p.id && i.variantId === matchedVar.id)?.qty ?? 0;
        pushVariantToCart(p, matchedVar);
        playScannerBeep('ok');
        toast.success(`+1 ${p.name} · ${matchedVar.name}${prevQty > 0 ? ` (×${prevQty + 1})` : ''}`);
        return true;
      }
    }

    // 3) Coincidencia exacta por barcode o SKU del producto
    const exact = products.find(
      (p) =>
        p.isActive && (
          (p.barcode?.trim().toLowerCase() === norm) ||
          (p.sku?.trim().toLowerCase() === norm)
        ),
    );
    const match = exact ?? (allowSingleFilteredFallback && filtered.length === 1 ? filtered[0] : null);

    if (!match) {
      playScannerBeep('error');
      toast.error(`Código "${code}" no encontrado en el catálogo`);
      return false;
    }

    if (isProductOutOfStock(match)) {
      playScannerBeep('error');
      toast.error(`"${match.name}" está agotado`);
      return true;
    }

    const prevQty = cart.find((i) => i.productId === match.id && !i.variantId)?.qty ?? 0;
    addToCart(match);
    playScannerBeep('ok');
    toast.success(`+1 ${match.name}${prevQty > 0 ? ` (×${prevQty + 1})` : ''}`);
    return true;
  }, [tenant?.weighingScaleEnabled, products, filtered, cart, pushProductToCart, pushVariantToCart, addToCart, isProductOutOfStock, playScannerBeep]);

  // Listener global de pistola lectora de códigos de barras (USB / Bluetooth) — funciona sin tener foco en el buscador
  const scanBufRef = useRef('');
  const scanLastKeyRef = useRef(0);
  useEffect(() => {
    if (pathname !== '/pos' || saleResult) return;
    const onGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      // Si el usuario está escribiendo dentro de un input/textarea/select, dejamos que ese campo lo maneje
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        scanBufRef.current = '';
        return;
      }

      const now = Date.now();
      if (now - scanLastKeyRef.current > 80) {
        scanBufRef.current = '';
      }
      scanLastKeyRef.current = now;

      if (e.key === 'Enter') {
        const scanned = scanBufRef.current.trim();
        scanBufRef.current = '';
        if (scanned.length >= 4) {
          e.preventDefault();
          handleBarcodeScan(scanned, false);
        }
        return;
      }

      if (e.key.length === 1) {
        scanBufRef.current += e.key;
      }
    };
    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, [pathname, saleResult, handleBarcodeScan]);

  // Detectar etiquetas EAN-13 de balanza (20xxxxx / 21xxxxx) automáticamente en el buscador del POS
  useEffect(() => {
    if (!tenant?.weighingScaleEnabled) return;
    const trimmed = search.trim();
    if (trimmed.length !== 13 || !/^(20|21)\d{11}$/.test(trimmed)) return;
    const parsed = parseScaleBarcode(trimmed);
    if (!parsed) return;
    const matched = products.find(
      (p) => p.scalePlu && p.scalePlu.padStart(5, '0') === parsed.plu,
    );
    if (!matched) return;
    const unitPrice = parseFloat(matched.price) || 0;
    const weightKg = parsed.mode === 'WEIGHT'
      ? parsed.weightKg!
      : (unitPrice > 0 ? Math.round(((parsed.totalPrice ?? 0) / unitPrice) * 1000) / 1000 : 1);
    pushProductToCart(matched, { weightQuantity: weightKg });
    setSearch('');
    toast.success(`Balanza: ${matched.name} (${weightKg} ${matched.unit || 'kg'}) agregado`);
  }, [search, tenant?.weighingScaleEnabled, products, pushProductToCart]);

  // Atajos de teclado en POS:
  // - Escribir números (Numpad o fila superior) con Efectivo + carrito cargado enfoca automáticamente "Recibido ($)" para calcular el vuelto al instante.
  // - "/" enfoca el buscador de productos.
  // ── Mobile panel toggle + 2 pestañas de panel derecho (Ticket | Cobrar) ──
  const [showCart, setShowCart] = useState(false);
  const [rightPanelTab, setRightPanelTab] = useState<'ticket' | 'checkout'>('ticket');
  const [showClientBox, setShowClientBox] = useState(false);
  const [showNewClientModal, setShowNewClientModal] = useState(false);
  const [newClientPrefill, setNewClientPrefill] = useState<{ name?: string; phone?: string }>({});
  const clientTrackingEnabled = Boolean(
    subscription?.hasCRM && !(tenant?.disabledModules ?? []).includes('hasCRM'),
  );

  // Auto-volver a la pestaña Ticket al vaciar carrito o finalizar venta
  useEffect(() => {
    if (saleResult || (cart.length === 0 && !selectedTable?.activeSession)) {
      setRightPanelTab('ticket');
    }
    if (saleResult) {
      setSendOrderToDispatch(false);
      setDispatchModalOpen(false);
      setDispatchType('TAKEAWAY');
      setDispatchAddress('');
      setDispatchFee('');
    }
  }, [saleResult, cart.length, selectedTable?.activeSession]);

  const handleSendPendingOrderWithoutCharge = async () => {
    if (cart.length === 0) return;
    setCreatingPendingOrder(true);
    try {
      const { data } = await api.post<{ id: string; orderNumber: number; total: string }>('/sales/pending-order', {
        items: cart.map((i) => ({
          productId: i.productId,
          quantity: i.weightQuantity !== undefined ? i.weightQuantity * i.qty : i.qty,
          unitPrice: i.price,
          name: i.name,
        })),
        orderType: dispatchType,
        deliveryAddress: dispatchType === 'DELIVERY' ? (dispatchAddress.trim() || null) : null,
        deliveryFee: dispatchType === 'DELIVERY' && parseFloat(dispatchFee) > 0 ? parseFloat(dispatchFee) : 0,
        discount: discountAmount,
        clientId: selectedClient?.id ?? null,
        notes: notes.trim() || null,
      });
      toast.success(`Pedido #${String(data.orderNumber).padStart(3, '0')} enviado a Pedidos (pendiente de cobro al entregar)`);
      setCart([]);
      setDiscount('');
      setNotes('');
      setSelectedClient(null);
      setSelectedRewardId(null);
      setSendOrderToDispatch(false);
      setDispatchModalOpen(false);
      setDispatchAddress('');
      setDispatchFee('');
      setRightPanelTab('ticket');
    } catch (err: unknown) {
      toast.error(
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
        'No se pudo enviar el pedido sin cobrar',
      );
    } finally {
      setCreatingPendingOrder(false);
    }
  };

  // Recibir presupuesto enviado desde /cotizaciones ("Enviar al POS")
  useEffect(() => {
    const consumePendingQuote = async () => {
      let raw: string | null = null;
      try {
        raw = sessionStorage.getItem('sm_pos_pending_quote');
        if (!raw) return;
        sessionStorage.removeItem('sm_pos_pending_quote');
      } catch {
        return;
      }

      try {
        const q = JSON.parse(raw) as {
          quoteId: string;
          clientName?: string;
          clientPhone?: string | null;
          discount?: number;
          shippingCost?: number;
          shippingNotes?: string;
          notes?: string;
          items: Array<{
            productId: string;
            name: string;
            quantity: number;
            unitPrice: number;
            unit?: string;
            stock?: number;
          }>;
        };
        if (!Array.isArray(q.items) || q.items.length === 0) return;

        const nextCart: CartItem[] = q.items.map((it) => {
          const live = products.find((p) => p.id === it.productId);
          return {
            productId: it.productId,
            name: live?.name ?? it.name,
            price: Number(it.unitPrice) || Number(live?.price ?? 0),
            retailPrice: Number(it.unitPrice) || Number(live?.price ?? 0),
            qty: Math.max(1, Number(it.quantity) || 1),
            unit: live?.unit ?? it.unit ?? 'u',
            stock: live?.isService ? 9999 : (live?.stock ?? it.stock ?? 9999),
          };
        });

        setCart(nextCart);
        setSaleResult(null);
        setDiscount(q.discount && q.discount > 0 ? String(q.discount) : '');
        const noteParts = [
          `Presupuesto #${q.quoteId.slice(-6).toUpperCase()}`,
          q.shippingCost && q.shippingCost > 0
            ? `Envío: $${q.shippingCost.toLocaleString('es-AR')}${q.shippingNotes ? ` (${q.shippingNotes})` : ''}`
            : null,
          q.notes?.trim() || null,
        ].filter(Boolean);
        setNotes(noteParts.join(' · '));
        setRightPanelTab('checkout');
        setShowCart(true);

        // Intentar vincular cliente si existe por teléfono o nombre
        const lookup = (q.clientPhone || q.clientName || '').trim();
        if (clientTrackingEnabled && lookup) {
          try {
            const { data } = await api.get<PosSelectedClient[]>('/loyalty/clients/search', {
              params: { q: lookup },
            });
            if (Array.isArray(data) && data.length > 0) {
              setSelectedClient(data[0]);
            }
          } catch { /* noop */ }
        }

        if (q.shippingCost && q.shippingCost > 0) {
          if (pedidosEnabled && isRetailDispatchMode) {
            setSendOrderToDispatch(true);
            setDispatchType('DELIVERY');
            setDispatchFee(String(q.shippingCost));
            if (q.shippingNotes?.trim()) setDispatchAddress(q.shippingNotes.trim());
          }
          toast.info(`Presupuesto cargado (${nextCart.length} ítems) · Despacho activado con envío $${q.shippingCost.toLocaleString('es-AR')}.`);
        } else {
          toast.success(`Presupuesto cargado en el POS (${nextCart.length} ítem${nextCart.length !== 1 ? 's' : ''})`);
        }
      } catch { /* noop */ }
    };

    consumePendingQuote();
    const onLoadEvent = () => { consumePendingQuote(); };
    window.addEventListener('sm-load-quote-to-pos', onLoadEvent);
    return () => window.removeEventListener('sm-load-quote-to-pos', onLoadEvent);
  }, [products, clientTrackingEnabled]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      // No interferir si hay un modal abierto
      if (
        saleResult ||
        cashAlertOpen ||
        weightModalProduct ||
        modifierModalProduct ||
        mpQrOpen ||
        confirmSimpleCharge ||
        tabletNumpadOpen
      ) {
        return;
      }
      const activeEl = document.activeElement as HTMLElement | null;
      const tag = activeEl?.tagName ?? '';
      const isEditing =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        Boolean(activeEl?.isContentEditable);

      if (isEditing) return;

      // "/" → enfocar buscador de productos
      if (e.key === '/') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }

      // "F2" → ir directo a la pestaña Cobrar
      if (e.key === 'F2' && (cart.length > 0 || Boolean(selectedTable?.activeSession))) {
        e.preventDefault();
        setRightPanelTab('checkout');
        return;
      }

      // "Escape" en Cobrar → volver a la pestaña Ticket
      if (e.key === 'Escape' && rightPanelTab === 'checkout') {
        e.preventDefault();
        setRightPanelTab('ticket');
        return;
      }

      // Números (teclado numérico Numpad0-9 o fila superior Digit0-9) solo en Efectivo y con carrito cargado
      const isDigitKey =
        /^[0-9]$/.test(e.key) ||
        /^Numpad[0-9]$/.test(e.code) ||
        /^Digit[0-9]$/.test(e.code);

      if (isDigitKey && paymentMethod === 'CASH' && cart.length > 0) {
        const digit = /^[0-9]$/.test(e.key) ? e.key : e.code.slice(-1);
        e.preventDefault();
        setRightPanelTab('checkout');
        setShowCheckoutExtras(true);
        setCashReceived((prev) => `${prev}${digit}`);
        setTimeout(() => {
          const el = cashReceivedInputRef.current;
          if (el) {
            el.focus();
          }
        }, 40);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    paymentMethod,
    cart.length,
    selectedTable?.activeSession,
    rightPanelTab,
    saleResult,
    cashAlertOpen,
    weightModalProduct,
    modifierModalProduct,
    mpQrOpen,
    confirmSimpleCharge,
    tabletNumpadOpen,
  ]);

  // ── Feature flag guard ────────────────────────────────────────────────
  if (!subscription?.hasPOS) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center max-w-xs">
          <ShoppingCart className="w-12 h-12 text-ivory/20 mx-auto mb-3" />
          <h2 className="text-ivory font-semibold mb-1">POS no habilitado</h2>
          <p className="text-ivory/40 text-sm">Actualizá tu plan para acceder al Punto de Venta.</p>
        </div>
      </div>
    );
  }

  // ══════════════════════════════════════════════════════════════════════
  return (
    // -m-4 md:-m-6 cancela el padding del main; h-[calc…] fija la altura exacta
    <div
      ref={posContainerRef}
      className={clsx(
        'flex flex-col overflow-hidden bg-navy',
        isFullscreen
          ? 'fixed inset-0 z-50 h-screen w-screen m-0'
          : '-m-4 md:-m-6 h-[calc(100vh-3.5rem)]',
      )}
    >
      <div className="px-3 pt-2 empty:hidden flex-shrink-0">
        <TicketFolderHealthBanner />
      </div>
      {!isOnline && !offlineBannerDismissed && (
        <div
          className={clsx(
            'flex-shrink-0 flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-2 text-xs border-b',
            offlinePermission.mode === 'blocked'
              ? 'bg-red-500/15 border-red-500/30 text-red-200'
              : offlinePermission.mode === 'emergency'
                ? 'bg-orange-500/15 border-orange-500/30 text-orange-200'
                : 'bg-amber-500/15 border-amber-500/30 text-amber-200',
          )}
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <WifiOff className="w-3.5 h-3.5 flex-shrink-0" />
            <span className="leading-snug">
              {offlinePermission.mode === 'blocked' ? (
                <>
                  <strong>Sin conexión — Cobro pausado en este equipo.</strong> Solo el equipo principal{' '}
                  <strong>({offlinePermission.primaryDeviceName || 'PC Principal'})</strong> está habilitado para evitar errores de sincronización.
                </>
              ) : offlinePermission.mode === 'emergency' ? (
                <>
                  <strong>Modo Emergencia sin conexión activo.</strong> Asegurate de que{' '}
                  <strong>{offlinePermission.primaryDeviceName || 'el equipo principal'}</strong> esté apagado para evitar diferencias de stock. Las facturas ARCA quedan pendientes de envío · QR Mercado Pago requiere internet.
                </>
              ) : offlinePermission.mode === 'primary' ? (
                <>
                  <strong>Sin conexión — Equipo Principal activo.</strong> Las ventas se guardan en este equipo y se suben al volver internet. Las facturas ARCA quedan pendientes de envío · QR Mercado Pago requiere conexión.
                </>
              ) : (
                <>
                  <strong>Sin conexión — Ventas guardadas localmente.</strong> Las facturas ARCA quedan pendientes de envío hasta recuperar internet. Se recomienda mantener solo un equipo activo.
                </>
              )}
            </span>
          </div>

          <div className="flex items-center gap-2 flex-shrink-0">
            {offlinePermission.mode === 'blocked' && (
              <button
                type="button"
                onClick={async () => {
                  const confirmed = await confirmDialog({
                    title: 'Activar Modo Emergencia',
                    message: `¿Confirmás que "${offlinePermission.primaryDeviceName || 'el equipo principal'}" está apagado o sin operar?\n\nActivar el Modo Emergencia te permite seguir vendiendo desde este dispositivo hasta que vuelva internet.`,
                    confirmLabel: 'Activar Modo Emergencia',
                    variant: 'default',
                  });
                  if (confirmed) {
                    enableOfflineEmergencyMode();
                    toast.warning('Modo Emergencia activado en este dispositivo');
                  }
                }}
                className="px-3 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs whitespace-nowrap transition-colors"
              >
                Activar Modo Emergencia
              </button>
            )}
            <button
              type="button"
              onClick={() => setOfflineBannerDismissed(true)}
              aria-label="Cerrar aviso sin conexión"
              title="Cerrar aviso"
              className="p-1 rounded-md opacity-75 hover:opacity-100 hover:bg-white/10 transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {!isOnline && pendingInvoices > 0 && (
        <div className="flex-shrink-0 flex items-center justify-between gap-2 bg-amber-500/12 border-b border-amber-500/30 px-4 sm:px-5 py-1.5 text-xs text-amber-200">
          <div className="flex items-center gap-2">
            <Clock className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />
            <span>
              <strong>Pendiente de facturar en ARCA:</strong> tenés <strong>{pendingInvoices} factura(s)</strong> esperando conexión para obtener CAE y QR oficial.
            </span>
          </div>
        </div>
      )}

      {isOnline && pendingSales > 0 && (
        <div className="flex-shrink-0 flex items-center justify-between gap-2 bg-emerald-500/15 border-b border-emerald-500/30 px-4 sm:px-5 py-2 text-xs text-emerald-200">
          <div className="flex items-center gap-2">
            <Wifi className="w-3.5 h-3.5 text-emerald-400 flex-shrink-0" />
            <span>
              Tenés <strong>{pendingSales} venta(s)</strong> realizadas sin conexión pendientes de sincronizar
              {pendingInvoices > 0 && (
                <>
                  {' '}· <strong className="text-amber-300">{pendingInvoices} pendiente(s) de facturar en ARCA</strong>
                </>
              )}
              .
            </span>
          </div>
          <button
            type="button"
            disabled={syncingOfflineSales}
            onClick={async () => {
              setSyncingOfflineSales(true);
              try {
                await syncManager.syncPendingSales();
              } finally {
                setSyncingOfflineSales(false);
              }
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs disabled:opacity-60 transition-colors"
          >
            <RefreshCw className={clsx('w-3 h-3', syncingOfflineSales && 'animate-spin')} />
            {syncingOfflineSales ? 'Sincronizando…' : 'Sincronizar ahora'}
          </button>
        </div>
      )}

      <div className="flex flex-1 overflow-hidden">

      {/* ══════════════════════════════════════════════════════════════
           LEFT — Catálogo de productos
         ══════════════════════════════════════════════════════════════ */}
      <div className={clsx(
        'relative flex-col border-r border-gold/10 min-w-0 bg-navy',
        showCart ? 'hidden lg:flex lg:flex-1' : 'flex flex-1',
      )}>

        {/* Search + Modo Tablet button + category tabs */}
        <div className="flex-shrink-0 px-4 sm:px-5 pt-4 sm:pt-5 pb-3 space-y-3 border-b border-gold/10">
          <div className="flex items-center gap-2 flex-wrap">
            <div className="relative flex-1 min-w-[160px]">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ivory/30 pointer-events-none" />
              <input
                ref={searchInputRef}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setSearch('');
                    e.currentTarget.blur();
                  } else if (e.key === 'Enter') {
                    const q = search.trim();
                    if (!q) return;
                    e.preventDefault();
                    handleBarcodeScan(q, true);
                    setSearch('');
                  }
                }}
                placeholder="Buscar por nombre, SKU o escanear código de barras... (/)"
                className={clsx(
                  'w-full bg-navy-light border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/25 text-sm rounded-xl pl-10 pr-4 outline-none transition-colors',
                  isTabletMode ? 'min-h-[48px] text-base' : 'py-2.5',
                )}
              />
            </div>
            {appointmentsEnabled && (() => {
              const ApptIcon = MODULE_ICONS.hasAppointments;
              return (
                <Link
                  href="/turnos"
                  title="Agenda de Turnos y Reservas de Servicios"
                  className="flex-shrink-0 inline-flex items-center gap-1.5 h-10 px-3 rounded-xl bg-navy-light hover:bg-white/10 text-ivory/80 hover:text-gold border border-gold/20 hover:border-gold/45 text-xs font-semibold transition-all whitespace-nowrap"
                >
                  <ApptIcon className="w-4 h-4 text-gold" />
                  <span className="hidden sm:inline">Turnos</span>
                </Link>
              );
            })()}
            {tenant?.franchiseId && (
              <button
                type="button"
                onClick={() => setBranchStockOpen(true)}
                title="Consultar stock disponible en otras sucursales de la red"
                className="flex-shrink-0 inline-flex items-center gap-1.5 h-10 px-3 rounded-xl bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-300 border border-indigo-500/35 text-xs font-bold transition-all whitespace-nowrap"
              >
                <Store className="w-4 h-4" />
                <span className="hidden lg:inline">Stock red</span>
              </button>
            )}
            {tenant?.cashDrawerEnabled && (
              <button
                type="button"
                onClick={handleOpenCashDrawer}
                title="Abrir cajón de dinero físico (ESC/POS)"
                className="flex-shrink-0 inline-flex items-center gap-1.5 h-10 px-3 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/35 text-xs font-bold transition-all whitespace-nowrap"
              >
                <Wallet className="w-4 h-4" />
                <span className="hidden lg:inline">Cajón</span>
              </button>
            )}
            {tenant?.customerDisplayEnabled && (
              <button
                type="button"
                onClick={() => window.open('/visor-cliente', 'visor_cliente', 'noopener,noreferrer')}
                title="Abrir Pantalla Cliente en segunda pantalla"
                className="flex-shrink-0 inline-flex items-center gap-1.5 h-10 px-3 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/35 text-xs font-bold transition-all whitespace-nowrap"
              >
                <Monitor className="w-4 h-4" />
                <span className="hidden lg:inline">Visor</span>
              </button>
            )}
            {hasPosQr && cart.length > 0 && (
              <button
                type="button"
                onClick={openPosQrFlow}
                title={activePosWallets.length >= 2 ? 'Elegir billetera para cobrar con QR' : 'Cobrar total con QR / Billetera'}
                className="flex-shrink-0 inline-flex items-center gap-1.5 h-10 px-3 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/35 text-xs font-bold transition-all whitespace-nowrap"
              >
                <QrCode className="w-4 h-4" />
                <span className="hidden sm:inline">Cobrar QR</span>
              </button>
            )}
            {user?.role === 'ADMIN' && (() => {
              const SettingsIcon = MODULE_ICONS['mod:settings'];
              return (
                <Link
                  href="/settings#perfil-negocio"
                  title="Configuración del negocio y POS"
                  aria-label="Configuración del negocio y POS"
                  className="flex-shrink-0 inline-flex items-center justify-center w-10 h-10 rounded-xl bg-navy-light hover:bg-white/10 text-ivory/75 hover:text-gold border border-gold/20 hover:border-gold/45 transition-all"
                >
                  <SettingsIcon className="w-4 h-4" />
                </Link>
              );
            })()}
            {pedidosEnabled && (() => {
              const OrdersIcon = getModuleIcon('mod:pedidos', tenant?.orderMonitorIcon);
              return (
                <Link
                  href="/pedidos"
                  title="Ir a Pedidos"
                  className={clsx(
                    `flex-shrink-0 inline-flex items-center gap-1.5 rounded-xl transition-all font-extrabold text-xs ${ACTION_BTN.orders}`,
                    isFullscreen ? 'h-12 px-4' : 'h-10 px-3.5',
                  )}
                >
                  <OrdersIcon className="w-4 h-4" />
                  <span className="hidden sm:inline">Pedidos</span>
                </Link>
              );
            })()}
            {!isSimplifiedMode && (
              <button
                type="button"
                onClick={toggleFullscreenPos}
                aria-label={isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
                title={isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
                className={clsx(
                  'flex-shrink-0 inline-flex items-center justify-center rounded-xl border transition-all',
                  isFullscreen
                    ? 'w-12 h-12 bg-gold text-navy border-gold shadow-lg shadow-gold/20'
                    : 'w-10 h-10 bg-navy-light hover:bg-white/10 text-ivory/80 hover:text-gold border-gold/20 hover:border-gold/45',
                )}
              >
                {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>
            )}
          </div>

          {/* Category tabs — scrollable horizontal con flechas y rueda del mouse */}
          <div className="flex items-center gap-1">
            {categories.length > 3 && (
              <button
                type="button"
                aria-label="Desplazar categorías a la izquierda"
                onClick={() => {
                  const el = document.getElementById('pos-category-strip');
                  if (el) el.scrollBy({ left: -220, behavior: 'smooth' });
                }}
                className="flex-shrink-0 p-1.5 rounded-lg bg-navy-light border border-gold/15 text-ivory/50 hover:text-gold transition-colors"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
            )}
            <div
              id="pos-category-strip"
              onWheel={(e) => {
                if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                  e.currentTarget.scrollLeft += e.deltaY;
                }
              }}
              className="flex-1 flex gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
            >
              <button
                onClick={() => setActiveCategoryId('all')}
                className={clsx(
                  'flex-shrink-0 px-3 rounded-lg font-medium transition-all border whitespace-nowrap',
                  isTabletMode ? 'min-h-[44px] px-4 text-sm font-bold' : 'py-1.5 text-xs',
                  activeCategoryId === 'all'
                    ? 'bg-gold/15 border-gold/35 text-gold'
                    : 'bg-navy-light border-gold/10 text-ivory/40 hover:text-ivory/70',
                )}
              >
                Todos ({products.filter(p => p.isActive).length})
              </button>
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  onClick={() => setActiveCategoryId(cat.id)}
                  className={clsx(
                    'flex-shrink-0 px-3 rounded-lg font-medium transition-all border whitespace-nowrap',
                    isTabletMode ? 'min-h-[44px] px-4 text-sm font-bold' : 'py-1.5 text-xs',
                    activeCategoryId === cat.id
                      ? 'bg-gold/15 border-gold/35 text-gold'
                      : 'bg-navy-light border-gold/10 text-ivory/40 hover:text-ivory/70',
                  )}
                >
                  {cat.name} ({cat._count.products})
                </button>
              ))}
            </div>
            {categories.length > 3 && (
              <button
                type="button"
                aria-label="Desplazar categorías a la derecha"
                onClick={() => {
                  const el = document.getElementById('pos-category-strip');
                  if (el) el.scrollBy({ left: 220, behavior: 'smooth' });
                }}
                className="flex-shrink-0 p-1.5 rounded-lg bg-navy-light border border-gold/15 text-ivory/50 hover:text-gold transition-colors"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            )}
            {posSuppliers.length > 0 && (
              <div className="w-44 shrink-0">
                <CustomSelect
                  value={activeSupplierId}
                  onChange={setActiveSupplierId}
                  options={[
                    { value: 'all', label: 'Todos los proveedores' },
                    ...posSuppliers.map((s) => ({ value: s.id, label: s.name })),
                  ]}
                  buttonClassName="!py-1.5 !px-2.5 !text-xs !rounded-lg !border-gold/15"
                />
              </div>
            )}
          </div>
        </div>

        {/* Product grid */}
        <div className="flex-1 overflow-y-auto p-5">
          {isLoading ? (
            <div className="flex items-center justify-center h-48">
              <Loader2 className="w-6 h-6 text-gold animate-spin" />
            </div>

          ) : loadError ? (
            <div className="flex flex-col items-center justify-center h-48 gap-3 text-center">
              <AlertCircle className="w-8 h-8 text-red-400" />
              <p className="text-sm text-ivory/40 max-w-xs">{loadError}</p>
              <button
                onClick={() => loadCatalog(false)}
                className="flex items-center gap-1.5 text-xs text-gold hover:text-gold-light transition-colors"
              >
                <RefreshCw className="w-3 h-3" /> Reintentar
              </button>
            </div>

          ) : filtered.length === 0 ? (
            <div className="flex items-center justify-center h-48">
              <p className="text-sm text-ivory/30">Sin productos que coincidan</p>
            </div>

          ) : (
            <>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-3">
              {(() => {
                const myTenantId = tenant?.id;
                const hasAnyExternal = products.some((p) => Boolean(p.tenantId && myTenantId && p.tenantId !== myTenantId));
                return filtered.slice(0, posVisibleLimit).map((product) => {
                const isExternal   = Boolean(product.tenantId && myTenantId && product.tenantId !== myTenantId);
                const ownerStoreName = product.tenant?.name?.trim() || 'Otra tienda';
                const allowCrossSale = tenant?.franchisePolicies?.allowCrossBranchPosSales !== false;
                const otherNetworkStock = !isExternal && Array.isArray(product.networkBreakdown)
                  ? product.networkBreakdown
                      .filter((b) => b.tenantId !== myTenantId && b.stock > 0)
                      .reduce((sum, b) => sum + b.stock, 0)
                  : 0;
                const isOnlyInLinkedStore = !isExternal && !product.isService && product.scope !== 'MENU' && product.stock <= 0 && otherNetworkStock > 0;
                const inCart       = cart.find((i) => i.productId === product.id);
                const isOutOfStock = isProductOutOfStock(product);
                const isMenuLow    = product.scope === 'MENU' && product.trackMenuStock && !isOutOfStock && (product.menuStock ?? 0) <= (product.menuLowStockThreshold ?? 5);
                const cs           = getCategoryBadgeClasses(product.category?.name);

                return (
                  <div
                    key={product.id}
                    role="button"
                    tabIndex={isOutOfStock ? -1 : 0}
                    onClick={() => !isOutOfStock && addToCart(product)}
                    onKeyDown={(e) => { if (!isOutOfStock && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); addToCart(product); } }}
                    className={clsx(
                      'group relative text-left bg-navy-light border rounded-2xl p-4 transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/30',
                      isOutOfStock
                        ? 'opacity-50 grayscale cursor-not-allowed border-red-500/30'
                        : inCart
                          ? 'border-gold/55 bg-gold/5 hover:border-gold hover:shadow-md cursor-pointer shadow-sm'
                          : 'border-ivory/15 hover:border-gold/55 hover:shadow-md active:scale-[0.98] cursor-pointer shadow-sm',
                    )}
                  >
                    {/* In-cart badge */}
                    {inCart && !isOutOfStock && (
                      <span className="absolute top-2.5 right-2.5 z-10 w-5 h-5 bg-gold rounded-full flex items-center justify-center text-navy text-[10px] font-bold shadow shadow-gold/30">
                        {inCart.qty}
                      </span>
                    )}

                    {/* Foto del producto en el POS (proporción 4:3) */}
                    {product.imageUrl && /^(https?:\/\/|\/|data:image\/)/i.test(product.imageUrl) && (
                      <div className="relative -mx-4 -mt-4 mb-3 aspect-[4/3] bg-navy overflow-hidden rounded-t-2xl border-b border-ivory/10">
                        <img
                          src={product.imageUrl}
                          alt={product.name}
                          loading="lazy"
                          className={clsx('w-full h-full object-cover', isOutOfStock && 'grayscale')}
                        />
                      </div>
                    )}

                    {/* Category & tag chips */}
                    {(() => {
                      const extraCats = (product.extraCategoryIds ?? [])
                        .filter((cid) => cid !== product.category?.id)
                        .map((cid) => categories.find((c) => c.id === cid))
                        .filter((c): c is Category => Boolean(c));
                      const tags = product.menuTags ?? [];
                      if (!product.category && extraCats.length === 0 && tags.length === 0) return null;
                      return (
                        <div className={clsx('flex items-center gap-1 overflow-hidden mb-2.5', inCart && !isOutOfStock && 'pr-7')}>
                          {product.category && (
                            <span
                              title={product.category.name}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border max-w-full min-w-0 whitespace-nowrap ${cs}`}
                            >
                              <Tag className="w-2.5 h-2.5 flex-shrink-0" />
                              <span className="truncate">{product.category.name}</span>
                            </span>
                          )}
                          {extraCats.slice(0, 1).map((cat) => (
                            <span
                              key={cat.id}
                              title={cat.name}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border max-w-[110px] min-w-0 whitespace-nowrap ${getCategoryBadgeClasses(cat.name)}`}
                            >
                              <Tag className="w-2.5 h-2.5 flex-shrink-0" />
                              <span className="truncate">{cat.name}</span>
                            </span>
                          ))}
                          {tags.slice(0, 1).map((tag) => (
                            <ProductTagBadge key={tag} tag={tag} size="sm" />
                          ))}
                        </div>
                      );
                    })()}

                    {/* Name */}
                    <p className={clsx('text-sm font-semibold text-ivory leading-snug line-clamp-2', hasAnyExternal ? 'mb-1.5 min-h-[2.25rem]' : 'mb-3 min-h-[2.5rem]')}>
                      {product.name}
                    </p>

                    {/* Etiqueta dinámica de tienda de origen (solo visible en locales conectados a una red) */}
                    {hasAnyExternal && (
                      <div className="mb-2.5">
                        {isExternal ? (
                          <span
                            title={`Stock en vivo de ${ownerStoreName}`}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-sky-500/15 border border-sky-500/35 text-[10px] font-bold text-sky-300 max-w-full"
                          >
                            <Building2 className="w-2.5 h-2.5 shrink-0" />
                            <span className="truncate">{ownerStoreName}</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-white/5 border border-ivory/15 text-[10px] font-semibold text-ivory/55">
                            Propio
                          </span>
                        )}
                      </div>
                    )}

                    {/* Price + stock */}
                    <div className="flex items-end justify-between mb-3">
                      <span className="text-base font-extrabold text-gold tabular-nums">
                        {fmt(parseFloat(product.price))}
                        {tenant?.weighingScaleEnabled && product.unit && product.unit !== 'u' && (
                          <span className="text-[11px] font-semibold text-ivory/50"> /{product.unit}</span>
                        )}
                      </span>
                      <span className={clsx(
                        'text-[10px] font-bold px-2 py-0.5 rounded-md border',
                        isOutOfStock
                          ? 'bg-red-500/15 text-red-400 border-red-500/35'
                          : product.scope === 'MENU'
                            ? product.trackMenuStock
                              ? isMenuLow
                                ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                                : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                              : 'bg-indigo-500/15 text-indigo-300 border-indigo-500/35'
                            : product.isService
                              ? 'bg-purple-500/15 text-purple-300 border-purple-500/35'
                              : product.stock <= 5
                                ? 'bg-amber-500/15 text-amber-400 border-amber-500/35'
                                : 'bg-emerald-500/15 text-emerald-400 border-emerald-500/35',
                      )}>
                        {isOutOfStock
                          ? 'Agotado'
                          : isOnlyInLinkedStore
                            ? `En red: ${otherNetworkStock} u.`
                            : product.scope === 'MENU'
                              ? product.trackMenuStock
                                ? `${product.menuStock ?? 0} u.`
                                : 'Carta'
                              : product.isService
                                ? 'Servicio'
                                : `${product.stock} u.`}
                      </span>
                    </div>

                    {/* Add CTA */}
                    <div className={clsx(
                      'w-full py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1 transition-all border',
                      isOutOfStock
                        ? 'bg-red-500/10 border-red-500/25 text-red-400'
                        : (isOnlyInLinkedStore || (isExternal && !allowCrossSale))
                          ? 'bg-sky-500/15 border-sky-400/35 text-sky-200 group-hover:bg-sky-500 group-hover:text-navy'
                          : 'bg-gold/15 border-gold/35 text-gold group-hover:bg-gold group-hover:text-navy group-hover:border-gold',
                    )}>
                      {isOutOfStock ? (
                        'Agotado'
                      ) : (isOnlyInLinkedStore || (isExternal && !allowCrossSale)) ? (
                        <>
                          <Building2 className="w-3 h-3" />
                          {inCart ? 'Sumar a pedido' : 'Pedir en red'}
                        </>
                      ) : (
                        <>
                          <Plus className="w-3 h-3" />
                          {inCart ? 'Agregar otro' : 'Agregar al ticket'}
                        </>
                      )}
                    </div>
                  </div>
                );
              });
              })()}
            </div>
            {filtered.length > posVisibleLimit && (
              <div className="mt-4 flex justify-center">
                <button
                  type="button"
                  onClick={() => setPosVisibleLimit((n) => n + 80)}
                  className="px-4 py-2 rounded-xl bg-navy-light hover:bg-white/10 border border-ivory/15 text-xs font-bold text-ivory/80 hover:text-gold transition-colors"
                >
                  Mostrar más productos ({filtered.length - posVisibleLimit} restantes)
                </button>
              </div>
            )}
            </>
          )}
        </div>

        {/* Mobile / Tablet — botón flotante para ver el ticket */}
        {(cart.length > 0 || Boolean(selectedTable?.activeSession)) && (
          <div className="lg:hidden absolute bottom-4 left-4 right-4 z-20">
            <button
              onClick={() => setShowCart(true)}
              className="w-full flex items-center justify-between bg-gold hover:bg-gold-light active:bg-gold-dark text-navy font-bold px-5 py-3.5 rounded-2xl shadow-xl shadow-gold/30 transition-colors"
            >
              <div className="flex items-center gap-2">
                <ShoppingCart className="w-5 h-5" />
                <span>
                  {selectedTable ? `Mesa ${selectedTable.number} · ` : ''}
                  {cart.reduce((s, i) => s + i.qty, 0)} {cart.reduce((s, i) => s + i.qty, 0) === 1 ? 'ítem' : 'ítems'}
                </span>
              </div>
              <span>{fmt(selectedTable ? (selectedTable.activeSession?.remainingAmount ?? 0) + total : total)}</span>
            </button>
          </div>
        )}
      </div>

      {/* ══════════════════════════════════════════════════════════════
           RIGHT — Ticket de venta
         ══════════════════════════════════════════════════════════════ */}
      <div className={clsx(
        'flex-col bg-navy-light',
        showCart ? 'flex flex-1' : 'hidden lg:flex lg:w-[360px] xl:w-[420px] 2xl:w-[480px] lg:flex-shrink-0',
      )}>

        {/* Mobile / Tablet — back to catalog */}
        <button
          onClick={() => setShowCart(false)}
          className="lg:hidden flex items-center gap-2 px-4 py-2.5 text-xs text-ivory/50 hover:text-ivory border-b border-gold/10 transition-colors"
        >
          ← Volver al catálogo
        </button>

        {/* Ticket header */}
        <div className="flex-shrink-0 h-12 px-4 border-b border-gold/10 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Receipt className="w-4 h-4 text-gold" />
            <span className="text-sm font-semibold text-ivory">
              {selectedTable ? `Mesa ${selectedTable.number}` : 'Ticket de Venta'}
            </span>
            {cart.length > 0 && (
              <span className="w-5 h-5 bg-gold rounded-full flex items-center justify-center text-navy text-[10px] font-bold">
                {cart.reduce((s, i) => s + i.qty, 0)}
              </span>
            )}
          </div>
          {cart.length > 0 && !saleResult && (
            <button
              onClick={() => { setCart([]); setDiscount(''); setNotes(''); setCashReceived(''); setShowCheckoutExtras(false); setRightPanelTab('ticket'); setSubmitError(null); }}
              className="text-xs text-ivory/35 hover:text-red-400 transition-colors"
            >
              Limpiar
            </button>
          )}
        </div>

        {/* Pestañas Ticket | Cobrar (separa productos y cobro para maximizar espacio) */}
        {!saleResult && !isTabletMode && (
          <div className="flex-shrink-0 grid grid-cols-2 gap-1.5 px-3.5 py-2 border-b border-gold/10 bg-navy/60">
            <button
              type="button"
              onClick={() => setRightPanelTab('ticket')}
              className={clsx(
                'flex items-center justify-center gap-1.5 py-1.5 rounded-xl text-xs font-bold transition-all border',
                rightPanelTab === 'ticket'
                  ? 'bg-gold text-navy border-gold shadow-sm'
                  : 'bg-navy-light/60 border-ivory/15 text-ivory/70 hover:text-ivory hover:border-gold/35',
              )}
            >
              <ShoppingCart className="w-3.5 h-3.5" />
              Ticket
              {cart.length > 0 && (
                <span className={clsx('px-1.5 py-0.2 rounded-full text-[10px] tabular-nums', rightPanelTab === 'ticket' ? 'bg-navy/20 text-navy' : 'bg-white/10 text-ivory/80')}>
                  {cart.reduce((s, i) => s + i.qty, 0)}
                </span>
              )}
            </button>
            <button
              type="button"
              disabled={cart.length === 0 && !selectedTable?.activeSession}
              onClick={() => setRightPanelTab('checkout')}
              className={clsx(
                'flex items-center justify-center gap-1.5 py-1.5 rounded-xl text-xs font-bold transition-all border disabled:opacity-35 disabled:cursor-not-allowed',
                rightPanelTab === 'checkout'
                  ? 'bg-gold text-navy border-gold shadow-sm'
                  : 'bg-navy-light/60 border-ivory/15 text-ivory/70 hover:text-ivory hover:border-gold/35',
              )}
            >
              <Banknote className="w-3.5 h-3.5" />
              Cobrar
              {(cart.length > 0 || Boolean(selectedTable?.activeSession)) && (
                <span className="text-[10px] opacity-80 tabular-nums">
                  {fmt(selectedTable ? (selectedTable.activeSession?.remainingAmount ?? 0) + total : total)}
                </span>
              )}
            </button>
          </div>
        )}

        {/* Cliente / Puntos destacado (solo en pestaña Cobrar y si Seguimiento de clientes está activo) */}
        {!saleResult && clientTrackingEnabled && (isTabletMode || rightPanelTab === 'checkout') && (
          <div className="flex-shrink-0 px-3.5 py-2.5 border-b border-gold/15 bg-navy/50">
            {selectedClient ? (
              <div className="flex items-center justify-between gap-2.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 shadow-sm">
                <button
                  type="button"
                  onClick={() => setShowClientBox(true)}
                  className="flex-1 min-w-0 flex items-center gap-2.5 text-left"
                >
                  <div className="w-8 h-8 rounded-lg bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-300 text-xs font-extrabold flex-shrink-0">
                    {selectedClient.name.charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-ivory truncate leading-tight">
                      {selectedClient.name}
                    </p>
                    <p className="text-[11px] text-emerald-300 font-semibold tabular-nums mt-0.5 leading-tight">
                      {typeof selectedClient.pointsBalance === 'number'
                        ? `${selectedClient.pointsBalance} ${loyaltyPreview?.pointsLabel || 'pts'} acumulados`
                        : 'Cliente asociado a esta venta'}
                    </p>
                  </div>
                </button>
                <div className="flex items-center gap-1.5 flex-shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowClientBox(true)}
                    className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 border border-ivory/15 text-[11px] font-bold text-ivory transition-colors"
                  >
                    Cambiar
                  </button>
                  <button
                    type="button"
                    onClick={() => { setSelectedClient(null); setSelectedRewardId(null); }}
                    title="Quitar cliente"
                    aria-label="Quitar cliente"
                    className="p-1 rounded-lg text-ivory/50 hover:text-red-400 hover:bg-red-500/15 transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ) : (
              <div className="w-full flex items-center justify-between gap-2 rounded-xl border border-gold/40 bg-gold/10 hover:border-gold/65 px-3 py-2 shadow-sm">
                <button
                  type="button"
                  onClick={() => setShowClientBox(true)}
                  className="flex-1 min-w-0 flex items-center gap-2.5 text-left group"
                >
                  <div className="w-8 h-8 rounded-lg bg-gold/20 border border-gold/40 flex items-center justify-center text-gold flex-shrink-0">
                    <Tag className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-ivory group-hover:text-gold transition-colors leading-tight">
                      Agregar cliente / Sumar puntos
                    </p>
                    <p className="text-[11px] text-ivory/55 truncate mt-0.5 leading-tight">
                      Buscá por DNI, teléfono o nombre
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNewClientPrefill({});
                    setShowNewClientModal(true);
                  }}
                  title="Cargar un cliente nuevo"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-gold hover:bg-gold-light text-navy text-[11px] font-extrabold flex-shrink-0 shadow-xs transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Cliente
                </button>
              </div>
            )}
          </div>
        )}

        {/* Aviso inteligente en POS cuando falta stock local pero hay disponible en otra tienda vinculada */}
        {!saleResult && cart.length > 0 && (() => {
          const myTenantId = tenant?.id;
          const allowCrossSale = tenant?.franchisePolicies?.allowCrossBranchPosSales !== false;
          const warnings: Array<{ name: string; text: string; mustUseOrder: boolean }> = [];
          for (const ci of cart) {
            const p = products.find((x) => x.id === ci.productId);
            if (!p || p.isService || p.scope === 'MENU') continue;
            const isExt = Boolean(p.tenantId && myTenantId && p.tenantId !== myTenantId);
            if (isExt) {
              const storeName = p.tenant?.name?.trim() || 'Otra tienda';
              warnings.push({
                name: p.name,
                text: allowCrossSale
                  ? `${ci.qty} u. desde ${storeName} (se descontará en vivo y quedará en Movimientos)`
                  : `${ci.qty} u. en ${storeName} · Venta cruzada directa desactivada: enviá a Pedidos`,
                mustUseOrder: !allowCrossSale,
              });
            } else if (ci.qty > Math.max(0, p.stock)) {
              const missing = ci.qty - Math.max(0, p.stock);
              const others = (p.networkBreakdown ?? []).filter((b) => b.tenantId !== myTenantId && b.stock > 0);
              if (others.length > 0) {
                const availText = others.map((o) => `${o.tenantName} (${o.stock} u.)`).join(', ');
                warnings.push({
                  name: p.name,
                  text: `Faltan ${missing} u. acá (${p.stock} u. local) · Disponible en ${availText}`,
                  mustUseOrder: true,
                });
              }
            }
          }
          if (warnings.length === 0) return null;
          return (
            <div className="flex-shrink-0 px-3.5 py-2.5 border-b border-sky-400/30 bg-sky-500/10 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-sky-200">
                  <Building2 className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  Inventario compartido en este ticket
                </span>
                {pedidosEnabled && (
                  <button
                    type="button"
                    onClick={() => setDispatchModalOpen(true)}
                    className="px-2 py-1 rounded-lg bg-sky-500 hover:bg-sky-400 text-navy text-[10px] font-bold shrink-0"
                  >
                    Enviar a Pedidos
                  </button>
                )}
              </div>
              <ul className="space-y-0.5 text-[11px] text-sky-100/85">
                {warnings.map((w, idx) => (
                  <li key={idx} className="leading-snug">
                    • <strong>{w.name}:</strong> {w.text}
                  </li>
                ))}
              </ul>
            </div>
          );
        })()}

        {/* Botón compacto Enviar a Pedidos / Despacho (abre modal limpio sin ensuciar el POS) */}
        {!saleResult && pedidosEnabled && isRetailDispatchMode && !selectedTable && (isTabletMode || rightPanelTab === 'checkout') && (
          <div className="flex-shrink-0 px-3.5 py-2 border-b border-gold/15 bg-navy/45">
            {sendOrderToDispatch ? (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-sky-400/40 bg-sky-500/12 px-3 py-2">
                <button
                  type="button"
                  onClick={() => setDispatchModalOpen(true)}
                  className="flex-1 min-w-0 text-left"
                >
                  <p className="text-xs font-bold text-sky-200 leading-tight truncate">
                    ✓ Con despacho · {dispatchType === 'DELIVERY' ? 'Envío a domicilio' : 'Retiro en local'}
                  </p>
                  {dispatchType === 'DELIVERY' && dispatchAddress.trim() && (
                    <p className="text-[11px] text-sky-200/70 truncate mt-0.5">{dispatchAddress}</p>
                  )}
                </button>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setDispatchModalOpen(true)}
                    className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-bold text-ivory"
                  >
                    Editar
                  </button>
                  <button
                    type="button"
                    onClick={() => setSendOrderToDispatch(false)}
                    className="p-1 rounded-lg text-ivory/50 hover:text-red-400"
                    title="Quitar despacho"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setDispatchModalOpen(true)}
                className="w-full flex items-center justify-between gap-2 rounded-xl border border-ivory/15 hover:border-gold/50 bg-white/[0.03] hover:bg-gold/10 px-3 py-2 text-left transition-colors"
              >
                <span className="text-xs font-semibold text-ivory/80">
                  Enviar a Pedidos / Despacho
                </span>
                <span className="text-[11px] font-bold text-gold">
                  Configurar →
                </span>
              </button>
            )}
          </div>
        )}

        {/* Modal limpio de Despacho / Enviar a Pedidos (con fondo difuminado, sin ensuciar el POS) */}
        {dispatchModalOpen && pedidosEnabled && isRetailDispatchMode && (
          <div
            className="fixed inset-0 z-[85] flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm"
            onClick={() => setDispatchModalOpen(false)}
          >
            <div
              className="w-full max-w-md rounded-2xl bg-navy-light border border-gold/25 shadow-2xl overflow-hidden animate-scale-in"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-4 border-b border-ivory/10 flex items-center justify-between gap-2 bg-navy/60">
                <div>
                  <h3 className="text-sm font-bold text-ivory">Enviar a Pedidos / Despacho</h3>
                  <p className="text-[11px] text-ivory/50 mt-0.5">
                    Elegí cómo se entrega y si se cobra ahora o al entregar.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDispatchModalOpen(false)}
                  className="p-1 text-ivory/45 hover:text-ivory"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-4">
                <div className="space-y-1.5">
                  <label className="block text-[11px] font-semibold text-ivory/60">Tipo de entrega</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setDispatchType('TAKEAWAY')}
                      className={`py-2.5 px-3 rounded-xl text-xs font-bold border transition-colors ${
                        dispatchType === 'TAKEAWAY'
                          ? 'bg-gold/15 border-gold text-gold'
                          : 'bg-navy border-ivory/15 text-ivory/65 hover:text-ivory'
                      }`}
                    >
                      Retiro en local
                    </button>
                    <button
                      type="button"
                      onClick={() => setDispatchType('DELIVERY')}
                      className={`py-2.5 px-3 rounded-xl text-xs font-bold border transition-colors ${
                        dispatchType === 'DELIVERY'
                          ? 'bg-sky-500/20 border-sky-400 text-sky-300'
                          : 'bg-navy border-ivory/15 text-ivory/65 hover:text-ivory'
                      }`}
                    >
                      Envío a domicilio
                    </button>
                  </div>
                </div>

                {dispatchType === 'DELIVERY' && (
                  <div className="grid grid-cols-3 gap-2">
                    <div className="col-span-2">
                      <label className="block text-[11px] font-semibold text-ivory/60 mb-1">Dirección de entrega</label>
                      <input
                        value={dispatchAddress}
                        onChange={(e) => setDispatchAddress(e.target.value)}
                        placeholder="Ej: Av. Rivadavia 4500..."
                        className="w-full bg-navy border border-ivory/15 focus:border-sky-400 rounded-xl px-3 py-2 text-xs text-ivory placeholder:text-ivory/30 outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-ivory/60 mb-1">Envío ($)</label>
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={dispatchFee}
                        onChange={(e) => setDispatchFee(e.target.value)}
                        placeholder="0"
                        className="w-full bg-navy border border-ivory/15 focus:border-sky-400 rounded-xl px-2.5 py-2 text-xs tabular-nums text-ivory placeholder:text-ivory/30 outline-none"
                      />
                    </div>
                  </div>
                )}

                <div className="space-y-2 pt-2 border-t border-ivory/10">
                  <button
                    type="button"
                    disabled={creatingPendingOrder || cart.length === 0}
                    onClick={handleSendPendingOrderWithoutCharge}
                    className="w-full py-2.5 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-navy text-xs font-extrabold transition-colors disabled:opacity-45"
                  >
                    {creatingPendingOrder ? 'Enviando pedido...' : 'Enviar sin cobrar (cobrar al entregar)'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSendOrderToDispatch(true);
                      setDispatchModalOpen(false);
                    }}
                    className="w-full py-2.5 px-4 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-extrabold transition-colors"
                  >
                    Marcar para despacho y cobrar ahora en POS
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Modal difuminado para buscar/cambiar cliente y canjear puntos (sin ensuciar el POS) */}
        {showClientBox && clientTrackingEnabled && (
          <div
            className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm"
            onClick={() => setShowClientBox(false)}
          >
            <div
              className="w-full max-w-md rounded-2xl border border-gold/30 bg-navy-light p-5 space-y-3 shadow-2xl animate-scale-in"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-gold/15">
                <span className="text-xs font-bold uppercase tracking-wider text-gold flex items-center gap-1.5">
                  <Tag className="w-4 h-4" />
                  Cliente y Puntos
                </span>
                <button
                  type="button"
                  onClick={() => setShowClientBox(false)}
                  className="p-1.5 rounded-lg text-ivory/50 hover:text-ivory hover:bg-white/10 transition-colors"
                  aria-label="Cerrar"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <PosClientLoyaltyBox
                selectedClient={selectedClient}
                onSelectClient={(c) => {
                  setSelectedClient(c);
                  if (c) setShowClientBox(false);
                }}
                selectedRewardId={selectedRewardId}
                onSelectRewardId={setSelectedRewardId}
                cartItems={cart.map((i) => {
                  const prod = products.find((p) => p.id === i.productId);
                  return {
                    productId: i.productId,
                    categoryId: prod?.category?.id ?? null,
                    quantity: i.qty,
                    unitPrice: i.price,
                  };
                })}
                subtotal={subtotal}
                manualDiscount={discountAmount}
                onPreviewChange={setLoyaltyPreview}
                onOpenNewClient={(prefill) => {
                  setShowClientBox(false);
                  setNewClientPrefill(prefill ?? {});
                  setShowNewClientModal(true);
                }}
              />
            </div>
          </div>
        )}

        {/* Modal compartido de Nuevo Cliente (mismo formulario que en /clientes) */}
        {showNewClientModal && clientTrackingEnabled && (
          <ClientFormModal
            mode="pos"
            initialName={newClientPrefill.name}
            initialPhone={newClientPrefill.phone}
            onClose={() => setShowNewClientModal(false)}
            onSaved={(created) => {
              setSelectedClient({
                id: created.id,
                customerCode: created.customerCode ?? null,
                name: created.name,
                phone: created.phone ?? null,
                document: created.document ?? null,
                pointsBalance: created.pointsBalance ?? 0,
              });
              setSelectedRewardId(null);
              setShowNewClientModal(false);
            }}
          />
        )}

        {/* Selector de Mesa en vivo (compacto en 1 fila, movido a Cobrar para dejar Ticket limpio) */}
        {tablesEnabled && tables.length > 0 && !saleResult && (isTabletMode || rightPanelTab === 'checkout') && (
          <div className="flex-shrink-0 px-3.5 py-2 border-b border-gold/10 bg-navy/50 space-y-1.5">
            <div className="flex items-center gap-2">
              <div className="flex-1 min-w-0">
                <CustomSelect
                  value={selectedTableId}
                  onChange={setSelectedTableId}
                  placeholder="Mostrador (venta directa)"
                  buttonClassName="py-1.5 text-xs bg-navy border-gold/25"
                  options={[
                    { value: '', label: 'Mostrador (venta directa)' },
                    ...tables.map((t) => ({
                      value: t.id,
                      label: `Mesa ${t.number}${t.label ? ` · ${t.label}` : ''}`,
                      badge:
                        t.status === 'FREE'
                          ? 'Libre'
                          : t.activeSession
                            ? fmt(t.activeSession.remainingAmount)
                            : 'Ocupada',
                    })),
                  ]}
                />
              </div>
              <Link href="/mesas" className="text-[11px] font-semibold text-gold hover:underline shrink-0">
                Mapa
              </Link>
            </div>
            {selectedTable?.activeSession && selectedTable.activeSession.items.length > 0 && (
              <div className="rounded-xl bg-gold/10 border border-gold/25 px-3 py-1.5 text-[11px] flex items-center justify-between gap-2">
                <span className="text-ivory/80">
                  En Mesa {selectedTable.number}: <strong>{selectedTable.activeSession.items.length} ítems</strong>
                </span>
                <span className="font-extrabold text-gold tabular-nums">
                  {fmt(selectedTable.activeSession.remainingAmount)}
                </span>
              </div>
            )}
          </div>
        )}

        {/* ── SUCCESS STATE ──────────────────────────────────────── */}
        {saleResult ? (
          <div className="flex-1 flex flex-col items-center justify-center p-6 gap-5 text-center">
            <div className="w-20 h-20 bg-gold/10 border border-gold/25 rounded-3xl flex items-center justify-center">
              <CheckCircle2 className="w-10 h-10 text-gold" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-ivory mb-1">¡Venta procesada!</h3>
              {saleResult.turnNumber != null && (
                <div className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-gold/20 border border-gold/40 text-gold text-base font-extrabold mb-2">
                  <Hash className="w-4 h-4" /> Pedido #{String(saleResult.turnNumber).padStart(3, '0')}
                </div>
              )}
              <p className="text-sm text-ivory/40 mb-3">Total cobrado</p>
              <p className="text-4xl font-bold text-gold">{fmt(saleResult.total)}</p>
              <p className="text-xs text-ivory/25 mt-2 font-mono uppercase tracking-wider">
                # {saleResult.id.slice(-10)}
              </p>
            </div>
            {/* Change summary after sale */}
            {change !== null && change >= 0 && (
              <div className="w-full bg-green-500/10 border border-green-500/20 rounded-2xl p-4 text-center">
                <p className="text-xs text-green-400/60 mb-1">Vuelto a entregar</p>
                <p className="text-2xl font-bold text-green-400">{fmt(change)}</p>
              </div>
            )}
            {saleResult.loyalty && (saleResult.loyalty.pointsEarned > 0 || saleResult.loyalty.pointsRedeemed > 0) && (
              <div className="w-full rounded-2xl bg-gold/10 border border-gold/25 px-4 py-3 text-center space-y-1">
                <p className="text-xs font-bold text-gold">
                  {saleResult.customerName ? `${saleResult.customerName} · ` : ''}Programa de puntos
                </p>
                <div className="flex items-center justify-center gap-3 text-xs font-semibold flex-wrap">
                  {saleResult.loyalty.pointsEarned > 0 && (
                    <span className="text-emerald-300">+{saleResult.loyalty.pointsEarned} {saleResult.loyalty.pointsLabel || 'pts'} ganados</span>
                  )}
                  {saleResult.loyalty.pointsRedeemed > 0 && (
                    <span className="text-amber-300">-{saleResult.loyalty.pointsRedeemed} {saleResult.loyalty.pointsLabel || 'pts'} canjeados</span>
                  )}
                  <span className="text-ivory">Nuevo saldo: <strong>{saleResult.loyalty.newBalance}</strong></span>
                </div>
              </div>
            )}
            {printerCount === 0 && (
              <Link
                href="/settings#impresion"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/10 border border-amber-500/25 text-amber-300/90 hover:text-amber-200 text-[11px] font-medium transition-colors"
                title="No se detectó una impresora conectada. Clic para configurar."
              >
                <Printer className="w-3.5 h-3.5 text-amber-400" />
                <span>Sin impresora conectada</span>
              </Link>
            )}
            {posReprintConfirm && (
              <div className="w-full rounded-xl bg-amber-500/10 border border-amber-400/35 p-3 text-left space-y-2">
                <p className="text-xs font-bold text-amber-200">
                  Este ticket ya fue impreso ({saleResult.printCount} {(saleResult.printCount ?? 0) === 1 ? 'vez' : 'veces'}). ¿Querés volver a imprimirlo?
                </p>
                <p className="text-[11px] text-ivory/65">
                  La nueva impresión saldrá marcada como COPIA / REIMPRESIÓN.
                </p>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setPosReprintConfirm(false)}
                    className="px-3 py-1.5 rounded-lg bg-white/10 text-xs font-semibold text-ivory/75"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPosReprintConfirm(false);
                      const ok = openBrowserPrintTicket(buildTicketPayload(saleResult, true), resolveTicketSettings(tenant));
                      if (!ok) {
                        toast.error('Habilitá las ventanas emergentes para imprimir el ticket');
                        return;
                      }
                      setSaleResult((prev) => (prev ? { ...prev, printCount: (prev.printCount ?? 0) + 1 } : prev));
                      if (saleResult.menuOrderId) {
                        api.patch(`/menu/orders/${saleResult.menuOrderId}/ticket-meta`, { printed: true }).catch(() => {});
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg bg-gold hover:bg-gold-light text-navy text-xs font-extrabold"
                  >
                    Sí, imprimir copia
                  </button>
                </div>
              </div>
            )}
            <div className="flex flex-col sm:flex-row items-center gap-2.5 w-full justify-center flex-wrap">
              <button
                type="button"
                onClick={() => {
                  if ((saleResult.printCount ?? 0) > 0) {
                    setPosReprintConfirm(true);
                    return;
                  }
                  const ok = openBrowserPrintTicket(buildTicketPayload(saleResult, false), resolveTicketSettings(tenant));
                  if (!ok) {
                    toast.error('Habilitá las ventanas emergentes para imprimir el ticket');
                    return;
                  }
                  setSaleResult((prev) => (prev ? { ...prev, printCount: (prev.printCount ?? 0) + 1 } : prev));
                  if (saleResult.menuOrderId) {
                    api.patch(`/menu/orders/${saleResult.menuOrderId}/ticket-meta`, { printed: true }).catch(() => {});
                  }
                }}
                className="flex items-center justify-center gap-2 bg-white/10 hover:bg-white/15 border border-ivory/20 text-ivory text-sm font-semibold px-4 py-2.5 rounded-xl transition-colors"
              >
                <Printer className="w-4 h-4 text-gold" />
                Imprimir Ticket
              </button>
              {!saleResult.pdfSaved && (
                <button
                  type="button"
                  onClick={async () => {
                    const cfg = resolveTicketSettings(tenant);
                    const res = await saveTicketPdfToFolder(buildTicketPayload(saleResult), cfg);
                    if (res.ok) {
                      setSaleResult((prev) => (prev ? { ...prev, pdfSaved: true } : prev));
                      if (saleResult.menuOrderId) {
                        api
                          .patch(`/menu/orders/${saleResult.menuOrderId}/ticket-meta`, {
                            pdfSaved: true,
                            pdfFileName: res.relativePath,
                          })
                          .catch(() => {});
                      }
                      toast.success(
                        res.skippedDuplicate
                          ? 'El PDF de este ticket ya estaba guardado'
                          : res.mode === 'folder'
                            ? `PDF guardado en /${cfg.folderName}/${res.relativePath}`
                            : `PDF descargado: ${res.fileName}`,
                      );
                    } else {
                      toast.error(res.error ?? 'No se pudo guardar el ticket PDF');
                    }
                  }}
                  className="flex items-center justify-center gap-2 bg-white/10 hover:bg-white/15 border border-ivory/20 text-ivory text-sm font-semibold px-4 py-2.5 rounded-xl transition-colors"
                >
                  <FileDown className="w-4 h-4 text-gold" />
                  Guardar PDF
                </button>
              )}
              <button
                onClick={() => {
                  const methodLabel = saleResult.paymentMethodLabel || (PAYMENT_OPTIONS.find((p) => p.value === saleResult.paymentMethod)?.label ?? saleResult.paymentMethod);
                  const lines = [
                    `*${tenant?.name ?? 'Comprobante de Venta'}*`,
                    `Ticket #${saleResult.id.slice(-10).toUpperCase()}`,
                    `Fecha: ${new Date().toLocaleString('es-AR')}`,
                    '────────────────────',
                    ...saleResult.items.map((i) => `${i.qty}x ${i.name} — ${fmt(i.price * i.qty)}`),
                    '────────────────────',
                    `*Total: ${fmt(saleResult.total)}*`,
                    `Pago: ${methodLabel}`,
                    '¡Gracias por tu compra!',
                  ];
                  window.open(`https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`, '_blank', 'noopener,noreferrer');
                }}
                className="flex items-center justify-center gap-2 bg-green-600 hover:bg-green-500 text-white text-sm font-semibold px-4 py-2.5 rounded-xl transition-colors"
              >
                <Share2 className="w-4 h-4" />
                Enviar por WhatsApp
              </button>
              <button
                onClick={startNewSale}
                className="flex items-center justify-center gap-2 bg-gold hover:bg-gold-light active:bg-gold-dark text-navy text-sm font-bold px-6 py-2.5 rounded-xl transition-colors shadow-lg shadow-gold/20"
              >
                <RefreshCw className="w-4 h-4" />
                Nueva Venta
              </button>
            </div>

            {/* ── Facturación Electrónica ARCA desde el POS ── */}
            {billingEnabled && (
              <div className="w-full pt-3 border-t border-ivory/10 space-y-2.5">
                {saleResult.emittedInvoice ? (
                  <div
                    className={clsx(
                      'rounded-xl border p-3 text-left space-y-2',
                      saleResult.emittedInvoice.pendingArca
                        ? 'bg-amber-500/10 border-amber-500/35'
                        : 'bg-emerald-500/10 border-emerald-500/30',
                    )}
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      {saleResult.emittedInvoice.pendingArca ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-amber-300">
                          <Clock className="w-3.5 h-3.5" />
                          Pendiente de facturar en ARCA · {saleResult.emittedInvoice.docNumber}
                        </span>
                      ) : (
                        <span className="text-xs font-extrabold text-emerald-300">
                          ✓ Factura ARCA {saleResult.emittedInvoice.docNumber}
                        </span>
                      )}
                      {saleResult.emittedInvoice.cae && (
                        <span className="text-[11px] font-mono text-emerald-200/80">
                          CAE: {saleResult.emittedInvoice.cae}
                        </span>
                      )}
                    </div>
                    {saleResult.emittedInvoice.pendingArca && (
                      <p className="text-[11px] text-amber-200/80 leading-snug">
                        Comprobante provisorio sin CAE. Se enviará automáticamente a ARCA al volver internet para obtener CAE y QR oficial. Podés imprimirlo ahora.
                      </p>
                    )}
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => {
                          const ok = openBrowserPrintInvoice(saleResult.emittedInvoice!, resolveTicketSettings(tenant));
                          if (!ok) toast.error('Habilitá las ventanas emergentes para imprimir la factura');
                        }}
                        className={clsx(
                          'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold',
                          saleResult.emittedInvoice.pendingArca
                            ? 'bg-amber-500/20 hover:bg-amber-500/30 border-amber-400/40 text-amber-200'
                            : 'bg-emerald-500/20 hover:bg-emerald-500/30 border-emerald-400/35 text-emerald-200',
                        )}
                      >
                        <Printer className="w-3.5 h-3.5" />{' '}
                        {saleResult.emittedInvoice.pendingArca ? 'Imprimir Factura Provisoria' : 'Imprimir Factura'}
                      </button>
                      {!saleResult.invoicePdfSaved && (
                        <button
                          type="button"
                          onClick={async () => {
                            const cfg = resolveTicketSettings(tenant);
                            const res = await saveInvoicePdfToFolder(saleResult.emittedInvoice!, cfg);
                            if (res.ok) {
                              setSaleResult((prev) => (prev ? { ...prev, invoicePdfSaved: true } : prev));
                              toast.success(
                                res.mode === 'folder'
                                  ? `Factura guardada en /${cfg.folderName}/${res.relativePath}`
                                  : `Factura descargada: ${res.fileName}`,
                              );
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-ivory text-xs font-semibold"
                        >
                          <FileDown className="w-3.5 h-3.5 text-gold" /> Guardar Factura PDF
                        </button>
                      )}
                    </div>
                  </div>
                ) : !arcaPanelOpen ? (
                  <button
                    type="button"
                    disabled={emittingArca}
                    onClick={() => setArcaPanelOpen(true)}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-sky-500/10 hover:bg-sky-500/20 border border-sky-400/30 text-sky-300 text-xs font-bold transition-colors"
                  >
                    <Receipt className="w-3.5 h-3.5" />
                    {emittingArca
                      ? 'Emitiendo Factura ARCA...'
                      : !isOnline || saleResult.id.startsWith('OFF-')
                        ? '¿El cliente pidió factura? Emitir Factura (Pendiente ARCA)'
                        : '¿El cliente pidió factura? Emitir Factura ARCA'}
                  </button>
                ) : (
                  <div className="rounded-xl bg-navy/80 border border-sky-400/30 p-3 text-left space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-sky-300">
                        {!isOnline || saleResult.id.startsWith('OFF-')
                          ? 'Generar Factura (Pendiente ARCA)'
                          : 'Emitir Factura Electrónica ARCA'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setArcaPanelOpen(false)}
                        className="text-xs text-ivory/45 hover:text-ivory"
                      >
                        Cerrar
                      </button>
                    </div>
                    {(!isOnline || saleResult.id.startsWith('OFF-')) && (
                      <p className="text-[11px] text-amber-300/90 bg-amber-500/10 border border-amber-500/25 rounded-lg px-2.5 py-1.5 leading-snug">
                        Sin conexión: se generará un comprobante provisorio imprimible (sin CAE) y se enviará automáticamente a ARCA apenas vuelva internet.
                      </p>
                    )}
                    <div className="grid grid-cols-3 gap-1.5">
                      {([
                        { id: 'AFIP_C' as const, label: 'Factura C' },
                        { id: 'AFIP_B' as const, label: 'Factura B' },
                        { id: 'AFIP_A' as const, label: 'Factura A' },
                      ]).map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setArcaType(t.id)}
                          className={`py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                            arcaType === t.id
                              ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                              : 'bg-white/5 border-ivory/10 text-ivory/60 hover:text-ivory'
                          }`}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        value={arcaName}
                        onChange={(e) => setArcaName(e.target.value)}
                        placeholder="Nombre / Razón social (opcional)"
                        className="bg-navy border border-ivory/15 focus:border-sky-400 rounded-lg px-2.5 py-1.5 text-xs text-ivory placeholder-ivory/35 outline-none"
                      />
                      <input
                        value={arcaDoc}
                        onChange={(e) => setArcaDoc(e.target.value)}
                        placeholder={arcaType === 'AFIP_A' ? 'CUIT receptor (obligatorio)' : 'DNI / CUIT (opcional)'}
                        className="bg-navy border border-ivory/15 focus:border-sky-400 rounded-lg px-2.5 py-1.5 text-xs text-ivory placeholder-ivory/35 outline-none font-mono"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={emittingArca || (arcaType === 'AFIP_A' && arcaDoc.replace(/\D/g, '').length < 11)}
                      onClick={() =>
                        emitArcaForSale(saleResult, {
                          invoiceType: arcaType,
                          recipientName: arcaName,
                          recipientDoc: arcaDoc,
                        })
                      }
                      className="w-full py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-navy font-extrabold text-xs disabled:opacity-45 transition-colors"
                    >
                      {emittingArca
                        ? 'Conectando con ARCA...'
                        : !isOnline || saleResult.id.startsWith('OFF-')
                          ? 'Generar factura provisoria (Pendiente ARCA)'
                          : 'Emitir Factura y guardar PDF'}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

        ) : isTabletMode ? (
          /* ══════════════════════════════════════════════════════════════
             MODO TABLET — Interfaz simplificada sin scroll en el resumen
             ══════════════════════════════════════════════════════════════ */
          <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
            {/* 1. Lista compacta de productos (solo esta zona scrollea si hay muchos ítems) */}
            <div className="flex-1 min-h-0 overflow-y-auto px-3.5 py-2.5">
              {cart.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full gap-2.5 text-center py-8">
                  <div className="w-12 h-12 bg-white/5 rounded-2xl flex items-center justify-center">
                    <ShoppingCart className="w-5 h-5 text-ivory/20" />
                  </div>
                  <p className="text-xs text-ivory/35 max-w-[200px]">
                    Tocá productos del catálogo para armar el ticket
                  </p>
                </div>
              ) : (
                <div className="space-y-1.5">
                  {cart.map((item) => (
                    <div
                      key={item.productId}
                      className="flex items-center gap-2 bg-white/[0.04] hover:bg-white/[0.07] border border-ivory/5 rounded-xl px-3 py-2 transition-colors"
                    >
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-semibold text-ivory truncate leading-tight">{item.name}</p>
                        <p className="text-[10px] text-ivory/40 tabular-nums">{fmt(item.price)} c/u</p>
                      </div>
                      <div className="flex items-center gap-1 flex-shrink-0 bg-navy/70 border border-ivory/10 rounded-lg p-0.5">
                        <button
                          type="button"
                          onClick={() => updateQty(item.productId, -1)}
                          className="w-7 h-7 flex items-center justify-center rounded-md text-ivory/55 hover:text-ivory hover:bg-white/10 transition-colors"
                          title="Reducir cantidad"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <input
                          type="number"
                          min={1}
                          max={item.stock}
                          step={1}
                          data-vk="numeric"
                          aria-label={`Cantidad de ${item.name}`}
                          value={item.qty}
                          onFocus={(e) => e.currentTarget.select()}
                          onChange={(e) => {
                            const v = parseInt(e.target.value, 10);
                            if (Number.isFinite(v) && v >= 1) setItemQty(item.productId, v);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') e.currentTarget.blur();
                          }}
                          className="w-10 text-center text-xs font-extrabold text-ivory bg-transparent focus:bg-white/10 rounded-md py-1 outline-none tabular-nums [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                        />
                        <button
                          type="button"
                          onClick={() => updateQty(item.productId, 1)}
                          disabled={item.qty >= item.stock}
                          className="w-7 h-7 flex items-center justify-center rounded-md text-ivory/55 hover:text-gold hover:bg-gold/10 disabled:opacity-30 transition-colors"
                          title="Sumar unidad"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <span className="min-w-[72px] text-right text-xs font-bold text-gold flex-shrink-0 tabular-nums">
                        {fmt(item.price * item.qty)}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeItem(item.productId)}
                        className="w-7 h-7 flex items-center justify-center rounded-lg text-ivory/35 hover:text-red-400 hover:bg-red-500/10 flex-shrink-0 transition-colors"
                        title="Eliminar producto del ticket"
                        aria-label="Eliminar producto del ticket"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 2. Dock fijo inferior: Resumen + Pago siempre visible sin scroll */}
            {(cart.length > 0 || Boolean(selectedTable?.activeSession)) && (
              <div className="flex-shrink-0 border-t border-gold/15 bg-navy/75 px-3.5 pt-2.5 pb-3 space-y-2">
                {/* Chips opcionales de 1 toque (Descuento / Promos / Nota) */}
                <div className="flex items-center gap-1.5 flex-wrap">
                  {promotions.length > 0 && (
                    <button
                      type="button"
                      data-tour="pos-promos"
                      onClick={() => setTabletDrawer((d) => (d === 'promo' ? null : 'promo'))}
                      className={clsx(
                        'inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors',
                        tabletDrawer === 'promo' || appliedPromoIds.length > 0
                          ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                          : 'bg-white/5 border-ivory/10 text-ivory/55 hover:text-ivory',
                      )}
                    >
                      <Percent className="w-3 h-3" />
                      {appliedPromoIds.length > 0 ? `Promos (${appliedPromoIds.length})` : 'Promo'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setTabletDrawer((d) => (d === 'discount' ? null : 'discount'))}
                    className={clsx(
                      'inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors',
                      tabletDrawer === 'discount' || discountAmount > 0
                        ? 'bg-red-500/15 border-red-500/35 text-red-300'
                        : 'bg-white/5 border-ivory/10 text-ivory/55 hover:text-ivory',
                    )}
                  >
                    {discountAmount > 0 ? `Desc. -${fmt(discountAmount)}` : '+ Descuento'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setTabletDrawer((d) => (d === 'notes' ? null : 'notes'))}
                    className={clsx(
                      'inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors',
                      tabletDrawer === 'notes' || notes.trim().length > 0
                        ? 'bg-gold/15 border-gold/35 text-gold'
                        : 'bg-white/5 border-ivory/10 text-ivory/55 hover:text-ivory',
                    )}
                  >
                    <StickyNote className="w-3 h-3" />
                    {notes.trim() ? 'Nota ✓' : '+ Nota'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setTabletDrawer((d) => (d === 'voucher' ? null : 'voucher'))}
                    className={clsx(
                      'inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors',
                      tabletDrawer === 'voucher' || appliedVoucher
                        ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                        : 'bg-white/5 border-ivory/10 text-ivory/55 hover:text-ivory',
                    )}
                  >
                    {appliedVoucher ? `Vale -${fmt(voucherDiscountAmount)}` : '+ Vale'}
                  </button>
                  {priceLists.length > 0 && (
                    <CustomSelect
                      value={selectedPriceListId}
                      onChange={setSelectedPriceListId}
                      options={[
                        { value: '', label: 'Precio base' },
                        ...priceLists.map((pl) => ({ value: pl.id, label: pl.name })),
                      ]}
                      className="min-w-[120px]"
                      buttonClassName="!py-1 !px-2 !text-[11px] !font-semibold !rounded-lg !bg-navy !border-ivory/15 !text-ivory/80"
                    />
                  )}
                  {subscription?.hasCashRegister && openRegisters.length > 1 && (
                    <div className="ml-auto min-w-[120px]">
                      <CustomSelect
                        value={selectedCashRegisterId ?? ''}
                        onChange={(val) => {
                          setSelectedCashRegisterId(val || null);
                          try { localStorage.setItem('pos_cash_register_id', val); } catch {}
                        }}
                        options={openRegisters.map((r) => ({
                          value: r.id,
                          label: r.terminalName || 'Caja Principal',
                        }))}
                        buttonClassName="py-1 text-[11px] font-semibold text-gold bg-navy border-gold/20"
                      />
                    </div>
                  )}
                </div>

                {/* Panel desplegable compacto solo cuando se toca un chip */}
                {tabletDrawer === 'promo' && promotions.length > 0 && (
                  <div className="rounded-xl bg-white/5 border border-gold/15 p-2">
                    <CustomMultiSelect
                      values={appliedPromoIds}
                      onChange={handlePromosChange}
                      placeholder="Seleccionar promociones..."
                      searchable={promotions.length > 5}
                      closeOnSelect
                      options={promotions.map((p) => ({
                        value: p.id,
                        label: p.name,
                        badge: p.type === 'PERCENTAGE' ? `${Number(p.value)}%` : fmt(Number(p.value)),
                        sublabel: p.minPurchase ? `Mín. ${fmt(Number(p.minPurchase))}` : undefined,
                      }))}
                    />
                  </div>
                )}
                {tabletDrawer === 'discount' && (
                  <div className="flex items-center gap-2 rounded-xl bg-white/5 border border-gold/15 px-3 py-1.5">
                    <span className="text-[11px] text-ivory/55">Desc. manual ($)</span>
                    <input
                      type="number"
                      min={0}
                      max={subtotal}
                      value={discount}
                      onChange={(e) => setDiscount(e.target.value)}
                      placeholder="0"
                      autoFocus
                      className="flex-1 bg-transparent text-sm font-bold text-ivory text-right outline-none tabular-nums [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                    />
                    <button type="button" onClick={() => setTabletDrawer(null)} className="text-ivory/40 hover:text-ivory">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
                {tabletDrawer === 'notes' && (
                  <div className="flex items-center gap-2 rounded-xl bg-white/5 border border-gold/15 px-3 py-1.5">
                    <input
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Nota de la venta (ej: pidió factura, delivery...)"
                      autoFocus
                      className="flex-1 bg-transparent text-xs text-ivory placeholder-ivory/30 outline-none"
                    />
                    <button type="button" onClick={() => setTabletDrawer(null)} className="text-ivory/40 hover:text-ivory">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
                {tabletDrawer === 'voucher' && (
                  <div className="flex items-center gap-2 rounded-xl bg-white/5 border border-gold/15 px-3 py-1.5">
                    {appliedVoucher ? (
                      <>
                        <span className="flex-1 text-xs text-emerald-300 font-medium tabular-nums">
                          {appliedVoucher.code} · -{fmt(voucherDiscountAmount)} (saldo {fmt(appliedVoucher.balance)})
                        </span>
                        <button
                          type="button"
                          onClick={() => setAppliedVoucher(null)}
                          className="text-[11px] text-red-400 hover:underline"
                        >
                          Quitar
                        </button>
                      </>
                    ) : (
                      <>
                        <input
                          value={voucherInput}
                          onChange={(e) => setVoucherInput(e.target.value.toUpperCase())}
                          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleValidateVoucher(); } }}
                          placeholder="Código de vale o gift card (ej: VALE-8F3A2C)"
                          autoFocus
                          className="flex-1 bg-transparent text-xs font-mono text-ivory placeholder-ivory/30 outline-none"
                        />
                        <button
                          type="button"
                          disabled={voucherChecking || !voucherInput.trim()}
                          onClick={handleValidateVoucher}
                          className="px-2.5 py-1 rounded-lg bg-gold text-navy text-[11px] font-bold disabled:opacity-40"
                        >
                          {voucherChecking ? '...' : 'Aplicar'}
                        </button>
                      </>
                    )}
                  </div>
                )}

                {/* Total claro y destacado */}
                <div className="flex items-baseline justify-between pt-0.5">
                  <div>
                    <span className="text-sm font-bold text-ivory">Total</span>
                    {(discountAmount > 0 || promosDiscountTotal > 0) && (
                      <span className="ml-2 text-[11px] text-ivory/45 tabular-nums">
                        (Subt. {fmt(subtotal)})
                      </span>
                    )}
                  </div>
                  <span className="text-2xl font-extrabold text-gold tabular-nums">{fmt(total)}</span>
                </div>

                {/* Medio de pago en 1 sola fila compacta */}
                <div className={clsx('grid gap-1.5', tenant?.mpPointEnabled ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3')}>
                  {enabledPaymentOptions.map(({ value, label, icon: Icon }) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setPaymentMethod(value)}
                      className={clsx(
                        'flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-bold transition-all border',
                        paymentMethod === value
                          ? 'bg-gold text-navy border-gold shadow-sm'
                          : 'bg-navy-light border-ivory/25 text-ivory/80 hover:border-gold/50 hover:text-ivory',
                      )}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {label}
                    </button>
                  ))}
                  {hasPosQr && (
                    <button
                      type="button"
                      disabled={cart.length === 0 || isProcessing}
                      onClick={openPosQrFlow}
                      title={activePosWallets.length >= 2 ? 'Elegir billetera para generar QR' : 'Cobrar con QR / Billetera'}
                      className="flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-bold transition-all border bg-cyan-500/15 hover:bg-cyan-500/25 border-cyan-500/40 text-cyan-300 disabled:opacity-40"
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      {posQrLabel}
                    </button>
                  )}
                </div>

                {/* Efectivo compacto: billetes rápidos + botón teclado modal (sin ocupar media pantalla) */}
                {paymentMethod === 'CASH' && (
                  <div className="space-y-1.5">
                    <div className="grid grid-cols-6 gap-1">
                      <button
                        type="button"
                        onClick={() => setCashReceived(String(total))}
                        className="text-[11px] font-bold py-1.5 rounded-lg bg-white/5 hover:bg-gold/15 text-ivory/80 hover:text-gold border border-gold/15 transition-colors"
                      >
                        Exacto
                      </button>
                      {[1000, 5000, 10000, 20000].map((bill) => (
                        <button
                          key={bill}
                          type="button"
                          onClick={() => setCashReceived(String((parseFloat(cashReceived) || 0) + bill))}
                          className="text-[11px] font-bold py-1.5 rounded-lg bg-gold/10 hover:bg-gold/20 text-gold border border-gold/20 transition-colors tabular-nums"
                        >
                          +{bill / 1000}k
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setTabletNumpadOpen(true)}
                        title="Ingresar monto manual con teclado táctil"
                        className="inline-flex items-center justify-center py-1.5 rounded-lg bg-white/10 hover:bg-gold/20 text-ivory hover:text-gold border border-ivory/15 transition-colors"
                      >
                        <Calculator className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {change !== null && (
                      <div
                        className={clsx(
                          'flex items-center justify-between px-3 py-1.5 rounded-xl border text-xs',
                          change < 0
                            ? 'bg-red-500/12 border-red-500/30 text-red-300'
                            : 'bg-emerald-500/12 border-emerald-500/30 text-emerald-300',
                        )}
                      >
                        <span className="font-semibold">
                          Recibido {fmt(parseFloat(cashReceived) || 0)} ·{' '}
                          <strong className="uppercase">{change < 0 ? 'Falta' : 'Vuelto'}</strong>
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-extrabold tabular-nums">{fmt(Math.abs(change))}</span>
                          <button
                            type="button"
                            onClick={() => setCashReceived('')}
                            className="p-0.5 rounded hover:bg-white/10"
                            title="Limpiar monto"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Alerta compacta de caja cerrada */}
                {subscription?.hasCashRegister && cashOpen === false && (
                  <div className="flex items-center justify-between gap-2 bg-amber-500/15 border-2 border-amber-500/50 rounded-xl px-3 py-1.5">
                    <span className="text-[11px] font-bold text-amber-300 inline-flex items-center gap-1.5">
                      <Wallet className="w-3.5 h-3.5 flex-shrink-0" /> Caja cerrada
                    </span>
                    <button
                      type="button"
                      onClick={() => setCashAlertOpen(true)}
                      className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 active:bg-amber-800 text-white text-[11px] font-bold shadow-xs transition-colors flex-shrink-0"
                    >
                      Abrir Caja
                    </button>
                  </div>
                )}

                {submitError && (
                  <div className="flex items-center gap-2 bg-red-500/10 border border-red-500/20 rounded-xl px-3 py-1.5">
                    <AlertCircle className="w-3.5 h-3.5 text-red-400 flex-shrink-0" />
                    <p className="text-[11px] text-red-400 truncate">{submitError}</p>
                  </div>
                )}

                {/* Botón de cobro / mesa siempre fijo y accesible */}
                {selectedTable ? (
                  <div className="grid grid-cols-2 gap-2 pt-0.5">
                    {cart.length > 0 && (
                      <button
                        type="button"
                        onClick={handleSendCartToTable}
                        disabled={sendingToTable || isProcessing}
                        className="min-h-[44px] bg-amber-600 hover:bg-amber-700 active:bg-amber-800 disabled:opacity-40 text-white font-extrabold text-xs px-3 py-2.5 rounded-xl transition-all flex items-center justify-center gap-1.5 shadow-sm"
                      >
                        {sendingToTable ? <Loader2 className="w-4 h-4 animate-spin" /> : <ChefHat className="w-4 h-4" />}
                        Enviar KDS
                      </button>
                    )}
                    <button
                      ref={chargeButtonRef}
                      type="button"
                      data-tour="pos-checkout"
                      onClick={() => handleCheckoutSelectedTable()}
                      disabled={isProcessing || sendingToTable || (cart.length === 0 && !selectedTable.activeSession)}
                      className={clsx(
                        'min-h-[44px] bg-gold hover:bg-gold-light disabled:opacity-40 text-navy font-extrabold text-xs px-3 py-2.5 rounded-xl transition-all flex items-center justify-center gap-1.5 shadow-lg shadow-gold/20',
                        cart.length === 0 && 'col-span-2',
                      )}
                    >
                      {isProcessing ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                      Cobrar {fmt((selectedTable.activeSession?.remainingAmount ?? 0) + total)}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {billingEnabled && (
                      <label className={clsx(
                        'flex items-center justify-between gap-2 px-3 py-2 rounded-xl border cursor-pointer select-none transition-colors',
                        autoInvoiceArca
                          ? 'bg-sky-500/15 border-sky-500/50 text-sky-300 font-bold'
                          : 'bg-navy-light border-ivory/25 text-ivory/80 hover:border-sky-500/45 hover:bg-sky-500/10 font-semibold',
                      )}>
                        <span className="inline-flex items-center gap-2 text-xs">
                          <Receipt className={clsx('w-3.5 h-3.5', autoInvoiceArca ? 'text-sky-400' : 'text-ivory/60')} />
                          Facturar en ARCA al cobrar
                        </span>
                        <input
                          type="checkbox"
                          checked={autoInvoiceArca}
                          onChange={(e) => setAutoInvoiceArca(e.target.checked)}
                          className="w-4 h-4 accent-sky-500 cursor-pointer"
                        />
                      </label>
                    )}
                    <div className="grid grid-cols-12 gap-2">
                      <button
                        data-tour="pos-checkout"
                        onClick={() => handleProcessSale(false)}
                        disabled={isProcessing || cart.length === 0}
                        className="col-span-8 min-h-[46px] flex items-center justify-center gap-2 bg-gold hover:bg-gold-light active:bg-gold-dark disabled:bg-gold/30 disabled:cursor-not-allowed text-navy text-sm font-extrabold py-2.5 rounded-xl transition-colors shadow-lg shadow-gold/20"
                      >
                        {isProcessing ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            Procesando...
                          </>
                        ) : (
                          <>
                            <Receipt className="w-4 h-4" />
                            Cobrar {fmt(total)}
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => setSplitModalOpen(true)}
                        disabled={isProcessing || cart.length === 0}
                        title="Cobrar con múltiples medios, cuotas, cuenta corriente o propina"
                        className="col-span-4 min-h-[46px] flex items-center justify-center gap-1 bg-navy-light hover:bg-white/10 border border-ivory/20 hover:border-gold/50 disabled:opacity-40 text-ivory text-xs font-bold px-2 py-2.5 rounded-xl transition-colors"
                      >
                        Mixto / Cuotas
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Modal flotante del Teclado Táctil en Modo Tablet (arrastrable desde la cabecera) */}
            {tabletNumpadOpen && (
              <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
                <div
                  className="w-full max-w-sm rounded-3xl bg-navy-light border border-gold/25 p-5 space-y-3 shadow-2xl"
                  style={{ transform: `translate3d(${tabletNumpadOffset.x}px, ${tabletNumpadOffset.y}px, 0)` }}
                >
                  <div
                    onPointerDown={(e) => {
                      if ((e.target as HTMLElement).closest('button')) return;
                      e.preventDefault();
                      tabletNumpadDragRef.current = {
                        startX: e.clientX,
                        startY: e.clientY,
                        origX: tabletNumpadOffset.x,
                        origY: tabletNumpadOffset.y,
                      };
                      try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
                    }}
                    onPointerMove={(e) => {
                      const d = tabletNumpadDragRef.current;
                      if (!d) return;
                      setTabletNumpadOffset({
                        x: d.origX + (e.clientX - d.startX),
                        y: d.origY + (e.clientY - d.startY),
                      });
                    }}
                    onPointerUp={(e) => {
                      if (!tabletNumpadDragRef.current) return;
                      tabletNumpadDragRef.current = null;
                      try { e.currentTarget.releasePointerCapture(e.pointerId); } catch {}
                    }}
                    onPointerCancel={() => { tabletNumpadDragRef.current = null; }}
                    onDoubleClick={() => setTabletNumpadOffset({ x: 0, y: 0 })}
                    title="Arrastrá para mover el teclado (doble clic para centrar)"
                    className="flex items-center justify-between cursor-grab active:cursor-grabbing touch-none select-none"
                  >
                    <div>
                      <p className="text-sm font-bold text-ivory">Monto recibido en efectivo</p>
                      <p className="text-xs text-ivory/50">Total a cobrar: <strong className="text-gold">{fmt(total)}</strong></p>
                    </div>
                    <button
                      type="button"
                      onClick={() => { setTabletNumpadOpen(false); setTabletNumpadOffset({ x: 0, y: 0 }); }}
                      className="p-2 rounded-xl text-ivory/50 hover:text-ivory hover:bg-white/5"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="rounded-2xl bg-navy border border-gold/20 px-4 py-3 flex items-center justify-between">
                    <span className="text-xs text-ivory/45">Recibido</span>
                    <span className="text-2xl font-extrabold text-ivory tabular-nums">
                      {fmt(parseFloat(cashReceived) || 0)}
                    </span>
                  </div>

                  {change !== null && (
                    <div
                      className={clsx(
                        'flex items-center justify-between px-4 py-2 rounded-xl border text-xs',
                        change < 0
                          ? 'bg-red-500/12 border-red-500/30 text-red-300'
                          : 'bg-emerald-500/12 border-emerald-500/30 text-emerald-300',
                      )}
                    >
                      <span className="font-bold uppercase">{change < 0 ? 'Falta' : 'Vuelto'}</span>
                      <span className="text-lg font-extrabold tabular-nums">{fmt(Math.abs(change))}</span>
                    </div>
                  )}

                  <TouchNumpad
                    compact
                    quickAmounts={[total, 5000, 10000, 20000]}
                    value={cashReceived}
                    onChange={setCashReceived}
                  />

                  <button
                    type="button"
                    onClick={() => setTabletNumpadOpen(false)}
                    className="w-full py-3 rounded-xl bg-gold hover:bg-gold-light text-navy font-extrabold text-sm transition-colors"
                  >
                    Listo
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
            {/* ── PESTAÑA 1: TICKET (lista de productos a altura completa + acceso directo a Cobrar) ── */}
            {rightPanelTab === 'ticket' && (() => {
              const tableUnpaidItems = (selectedTable?.activeSession?.items ?? []).filter(
                (i) => i.kdsStatus !== 'VOIDED' && !i.isPaid,
              );
              return (
              <>
                <div className="flex-1 overflow-y-auto min-h-0 px-4 py-3 space-y-3">
                  {selectedTable && tableUnpaidItems.length > 0 && (
                    <div className="rounded-xl bg-amber-500/8 border border-amber-500/25 p-3 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-bold text-amber-300">
                        <span>Consumos ya cargados en Mesa {selectedTable.number}</span>
                        <span className="tabular-nums">{fmt(selectedTable.activeSession?.remainingAmount ?? 0)}</span>
                      </div>
                      <div className="divide-y divide-ivory/8">
                        {tableUnpaidItems.map((it) => (
                          <div key={it.id} className="py-1 flex items-center justify-between gap-2 text-xs">
                            <span className="text-ivory/85 truncate">
                              <strong className="text-gold mr-1">{it.quantity}×</strong>
                              {it.name}
                            </span>
                            <span className="text-ivory/80 font-semibold tabular-nums shrink-0">
                              {fmt(Number(it.unitPrice) * it.quantity)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {cart.length === 0 && tableUnpaidItems.length === 0 ? (
                    <div className="flex flex-col items-center justify-center h-full gap-3 text-center py-12">
                      <div className="w-16 h-16 bg-white/5 rounded-2xl flex items-center justify-center">
                        <ShoppingCart className="w-7 h-7 text-ivory/15" />
                      </div>
                      <p className="text-sm text-ivory/30 max-w-[180px]">
                        Seleccioná productos del catálogo para armar el ticket
                      </p>
                    </div>
                  ) : cart.length > 0 ? (
                    <div className="space-y-1.5">
                      {/* Column headers */}
                      <div className="flex items-center gap-2 px-3 pb-1">
                        <span className="flex-1 text-[10px] text-ivory/30 font-medium uppercase tracking-wide">Producto</span>
                        <span className="w-20 text-[10px] text-ivory/30 font-medium uppercase tracking-wide text-center">Cant.</span>
                        <span className="w-20 text-[10px] text-ivory/30 font-medium uppercase tracking-wide text-right">Subtotal</span>
                      </div>

                  {cart.map((item) => (
                    <div
                      key={item.productId}
                      className="group flex items-center gap-2 bg-white/5 hover:bg-white/8 rounded-xl px-3 py-2.5 transition-colors"
                    >
                      {/* Name + unit price */}
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-medium text-ivory truncate">{item.name}</p>
                        <p className="text-[10px] text-ivory/35 mt-0.5">{fmt(item.price)} c/u</p>
                      </div>

                      {/* Quantity controls */}
                      <div className="flex items-center gap-0.5 flex-shrink-0">
                        <button
                          onClick={() => updateQty(item.productId, -1)}
                          className="w-6 h-6 flex items-center justify-center rounded-lg text-ivory/35 hover:text-ivory hover:bg-white/10 transition-colors"
                          title="Reducir cantidad"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <input
                          type="number"
                          min={1}
                          max={item.stock}
                          step={1}
                          data-vk="numeric"
                          aria-label={`Cantidad de ${item.name}`}
                          value={item.qty}
                          onFocus={(e) => e.currentTarget.select()}
                          onChange={(e) => {
                            const v = parseInt(e.target.value, 10);
                            if (Number.isFinite(v) && v >= 1) setItemQty(item.productId, v);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') e.currentTarget.blur();
                          }}
                          className="w-10 text-center text-sm font-bold text-ivory bg-transparent focus:bg-white/10 rounded-md py-0.5 outline-none tabular-nums [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                        />
                        <button
                          onClick={() => updateQty(item.productId, 1)}
                          disabled={item.qty >= item.stock}
                          className="w-6 h-6 flex items-center justify-center rounded-lg text-ivory/35 hover:text-gold hover:bg-gold/10 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                          title="Sumar unidad"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>

                      {/* Subtotal */}
                      <span className="w-20 text-right text-sm font-semibold text-gold flex-shrink-0 tabular-nums">
                        {fmt(item.price * item.qty)}
                      </span>

                      {/* Delete whole item */}
                      <button
                        type="button"
                        onClick={() => removeItem(item.productId)}
                        className="w-6 h-6 flex items-center justify-center rounded-lg text-ivory/30 hover:text-red-400 hover:bg-red-500/10 flex-shrink-0 transition-colors"
                        title="Eliminar producto del ticket"
                        aria-label="Eliminar producto del ticket"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                    </div>
                  ) : null}
                </div>

                {/* Acceso directo inferior en pestaña Ticket -> saltar a Cobrar */}
                {(cart.length > 0 || Boolean(selectedTable?.activeSession)) && (
                  <div className="flex-shrink-0 border-t border-gold/15 bg-navy-light px-4 py-3 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-ivory/55 font-semibold">
                        {cart.reduce((s, i) => s + i.qty, 0)} producto(s)
                        {discountAmount > 0 && (
                          <span className="text-emerald-400 ml-1.5 tabular-nums">(-{fmt(discountAmount)})</span>
                        )}
                      </span>
                      <span className="text-xl font-extrabold text-gold tabular-nums">
                        {fmt(selectedTable ? (selectedTable.activeSession?.remainingAmount ?? 0) + total : total)}
                      </span>
                    </div>

                    {selectedTable && cart.length > 0 ? (
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={handleSendCartToTable}
                          disabled={sendingToTable || isProcessing}
                          className="min-h-[44px] bg-amber-600 hover:bg-amber-700 disabled:opacity-40 text-white font-extrabold text-xs py-2.5 px-3 rounded-xl transition-all flex items-center justify-center gap-1.5 shadow-sm"
                        >
                          {sendingToTable ? <Loader2 className="w-4 h-4 animate-spin" /> : <ChefHat className="w-4 h-4" />}
                          Enviar a Mesa
                        </button>
                        <button
                          type="button"
                          onClick={() => setRightPanelTab('checkout')}
                          className="min-h-[44px] bg-gold hover:bg-gold-light text-navy font-extrabold text-xs py-2.5 px-3 rounded-xl transition-all flex items-center justify-center gap-1.5 shadow-lg shadow-gold/20"
                        >
                          Ir a Cobrar
                          <ArrowRight className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setRightPanelTab('checkout')}
                        className="w-full min-h-[46px] flex items-center justify-center gap-2 bg-gold hover:bg-gold-light active:bg-gold-dark text-navy text-sm font-extrabold py-3 rounded-xl transition-colors shadow-lg shadow-gold/20"
                      >
                        Ir a Cobrar · {fmt(selectedTable ? (selectedTable.activeSession?.remainingAmount ?? 0) + total : total)}
                        <ArrowRight className="w-4 h-4" />
                        <span className="ml-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-navy/15 text-navy/80">F2</span>
                      </button>
                    )}
                  </div>
                )}
              </>
              );
            })()}

            {/* ── PESTAÑA 2: COBRAR (toda la altura dedicada a medios de pago, promos, vuelto y ARCA) ── */}
            {rightPanelTab === 'checkout' && (cart.length > 0 || Boolean(selectedTable?.activeSession)) && (
              <div className="flex-1 overflow-y-auto min-h-0 bg-navy-light px-4 py-3.5 space-y-3">
                {/* Resumen compacto con acceso rápido para volver a editar productos */}
                <div className="rounded-xl bg-navy/60 border border-ivory/10 px-3 py-2 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-ivory/75 font-medium truncate">
                      {selectedTable?.activeSession ? (
                        <>
                          Mesa {selectedTable.number} ·{' '}
                          {selectedTable.activeSession.items.filter((i) => i.kdsStatus !== 'VOIDED' && !i.isPaid).length} consumo(s)
                          {cart.length > 0 ? ` + ${cart.reduce((s, i) => s + i.qty, 0)} nuevo(s)` : ''}
                        </>
                      ) : (
                        <>{cart.reduce((s, i) => s + i.qty, 0)} producto(s) en el ticket</>
                      )}
                      {selectedClient ? ` · ${selectedClient.name}` : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() => setRightPanelTab('ticket')}
                      className="text-[11px] font-bold text-gold hover:underline flex-shrink-0"
                    >
                      ← Editar ticket
                    </button>
                  </div>
                  {selectedTable?.activeSession && selectedTable.activeSession.items.some((i) => i.kdsStatus !== 'VOIDED' && !i.isPaid) && (
                    <div className="pt-1 border-t border-ivory/10 max-h-28 overflow-y-auto space-y-0.5">
                      {selectedTable.activeSession.items
                        .filter((i) => i.kdsStatus !== 'VOIDED' && !i.isPaid)
                        .map((it) => (
                          <div key={it.id} className="flex items-center justify-between gap-2 text-[11px] text-ivory/65">
                            <span className="truncate">{it.quantity}× {it.name}</span>
                            <span className="tabular-nums shrink-0">{fmt(Number(it.unitPrice) * it.quantity)}</span>
                          </div>
                        ))}
                    </div>
                  )}
                </div>

                {/* Panel desplegable de opciones secundarias: Descuento, Promos, Vuelto, Nota */}
                {showCheckoutExtras && (
                  <div className="rounded-xl bg-navy/70 border border-gold/20 p-3 space-y-2.5 max-h-[38vh] overflow-y-auto">
                    <div className={clsx('grid gap-2', promotions.length > 0 ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1')}>
                      {promotions.length > 0 && (
                        <div data-tour="pos-promos" className="space-y-1">
                          <div className="flex items-center justify-between">
                            <label className="text-[11px] font-medium text-gold flex items-center gap-1">
                              <Percent className="w-3 h-3" /> Descuentos
                            </label>
                            {promosDiscountTotal > 0 && (
                              <span className="text-[11px] font-semibold text-emerald-400 tabular-nums">
                                -{fmt(promosDiscountTotal)}
                              </span>
                            )}
                          </div>
                          <CustomMultiSelect
                            values={appliedPromoIds}
                            onChange={handlePromosChange}
                            placeholder="Seleccionar..."
                            closeOnSelect
                            searchable={promotions.length > 5}
                            options={promotions.map((p) => ({
                              value: p.id,
                              label: p.name,
                              badge: p.type === 'PERCENTAGE' ? `${Number(p.value)}%` : fmt(Number(p.value)),
                              sublabel: p.minPurchase ? `Mín. ${fmt(Number(p.minPurchase))}` : undefined,
                            }))}
                          />
                        </div>
                      )}

                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <label className="text-[11px] text-ivory/50">Desc. manual ($)</label>
                          {discountAmount > 0 && (
                            <span className="text-[11px] text-red-400 font-semibold tabular-nums">
                              -{fmt(discountAmount)}
                            </span>
                          )}
                        </div>
                        <div className="relative">
                          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-ivory/30 text-xs pointer-events-none">$</span>
                          <input
                            ref={discountInputRef}
                            data-vk-inline="true"
                            type="number"
                            step="any"
                            min={0}
                            max={subtotal}
                            aria-label="Descuento manual ($)"
                            value={discount}
                            onChange={(e) => setDiscount(e.target.value)}
                            placeholder="0"
                            className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/20 text-xs rounded-xl pl-7 pr-3 py-1.5 outline-none text-right tabular-nums [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Lista de precios (si hay) + Vale / Gift Card */}
                    <div className="grid grid-cols-1 gap-2 pt-1.5 border-t border-ivory/10">
                      {priceLists.length > 0 && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] text-ivory/55 shrink-0">Lista de precios</span>
                          <CustomSelect
                            value={selectedPriceListId}
                            onChange={setSelectedPriceListId}
                            options={[
                              { value: '', label: 'Precio base' },
                              ...priceLists.map((pl) => ({ value: pl.id, label: pl.name })),
                            ]}
                            className="flex-1 min-w-0"
                            buttonClassName="!py-1 !px-2.5 !text-xs !rounded-lg"
                          />
                        </div>
                      )}
                      <div className="flex items-center gap-1.5">
                        {appliedVoucher ? (
                          <div className="flex-1 flex items-center justify-between gap-2 rounded-lg bg-emerald-500/10 border border-emerald-500/25 px-2.5 py-1 text-[11px] text-emerald-300">
                            <span className="font-mono font-semibold truncate">
                              {appliedVoucher.code} (-{fmt(voucherDiscountAmount)})
                            </span>
                            <button type="button" onClick={() => setAppliedVoucher(null)} className="text-red-400 hover:underline shrink-0">
                              Quitar
                            </button>
                          </div>
                        ) : (
                          <>
                            <input
                              value={voucherInput}
                              onChange={(e) => setVoucherInput(e.target.value.toUpperCase())}
                              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleValidateVoucher(); } }}
                              placeholder="Vale / Gift Card (VALE-...)"
                              className="flex-1 bg-white/5 border border-ivory/15 focus:border-gold/40 text-ivory placeholder-ivory/25 text-xs font-mono rounded-lg px-2.5 py-1 outline-none"
                            />
                            <button
                              type="button"
                              disabled={voucherChecking || !voucherInput.trim()}
                              onClick={handleValidateVoucher}
                              className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-gold hover:text-navy text-ivory text-[11px] font-semibold transition-colors disabled:opacity-35"
                            >
                              {voucherChecking ? '...' : 'Aplicar'}
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {paymentMethod === 'CASH' && (
                      <div className="space-y-1.5 pt-1 border-t border-ivory/10">
                        <div className="flex items-center gap-1.5">
                          <label className="text-[11px] text-ivory/50 flex-shrink-0">Recibido</label>
                          <div className="relative flex-1">
                            <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ivory/30 text-xs pointer-events-none">$</span>
                            <input
                              ref={cashReceivedInputRef}
                              data-vk-inline="true"
                              type="number"
                              step="any"
                              min={0}
                              aria-label="Monto recibido ($)"
                              value={cashReceived}
                              onChange={(e) => setCashReceived(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  chargeButtonRef.current?.focus();
                                } else if (e.key === 'Escape') {
                                  e.preventDefault();
                                  setCashReceived('');
                                  e.currentTarget.blur();
                                }
                              }}
                              placeholder={String(Math.ceil(total / 100) * 100)}
                              className="w-full bg-white/5 border border-gold/15 focus:border-gold/40 text-ivory placeholder-ivory/20 text-xs font-semibold rounded-lg pl-6 pr-8 py-1.5 outline-none text-right tabular-nums [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                            />
                            {cashReceived !== '' && (
                              <button
                                type="button"
                                tabIndex={-1}
                                onClick={() => setCashReceived('')}
                                title="Limpiar monto"
                                className="absolute right-1.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded bg-white/10 hover:bg-red-500/20 text-ivory/60 hover:text-red-300 flex items-center justify-center"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                        <div className="grid grid-cols-5 gap-1">
                          <button
                            type="button"
                            onClick={() => setCashReceived(String(total))}
                            className="text-[10px] font-bold py-1 rounded-lg bg-white/5 hover:bg-gold/15 text-ivory/75 hover:text-gold border border-gold/15"
                          >
                            Exacto
                          </button>
                          {[1000, 5000, 10000, 20000].map((bill) => (
                            <button
                              key={bill}
                              type="button"
                              onClick={() => setCashReceived(String((parseFloat(cashReceived) || 0) + bill))}
                              className="text-[10px] font-bold py-1 rounded-lg bg-gold/10 hover:bg-gold/20 text-gold border border-gold/20 tabular-nums"
                            >
                              +{bill / 1000}k
                            </button>
                          ))}
                        </div>
                        {change !== null && (
                          <div
                            className={clsx(
                              'flex items-center justify-between px-3 py-1.5 rounded-lg border text-xs',
                              change < 0
                                ? 'bg-red-500/12 border-red-500/30 text-red-300'
                                : 'bg-emerald-500/12 border-emerald-500/30 text-emerald-300',
                            )}
                          >
                            <span className="font-bold uppercase text-[11px]">{change < 0 ? 'Falta' : 'Vuelto'}</span>
                            <span className="text-base font-extrabold tabular-nums">{fmt(Math.abs(change))}</span>
                          </div>
                        )}
                      </div>
                    )}

                    {subscription?.hasCashRegister && openRegisters.length > 1 && (
                      <CustomSelect
                        value={selectedCashRegisterId ?? ''}
                        onChange={(val) => {
                          setSelectedCashRegisterId(val || null);
                          try { localStorage.setItem('pos_cash_register_id', val); } catch {}
                        }}
                        options={openRegisters.map((r) => ({
                          value: r.id,
                          label: r.terminalName || 'Caja Principal',
                        }))}
                        buttonClassName="py-1.5 text-xs font-semibold text-gold bg-navy border-gold/20"
                      />
                    )}
                  </div>
                )}

                {/* Promociones activas en 1 click (sin fila redundante de porcentajes DESC) */}
                {cart.length > 0 && promotions.length > 0 && (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-ivory/45 flex items-center gap-1 mr-0.5">
                      <Percent className="w-3 h-3 text-gold" /> Promos:
                    </span>
                    {promotions.slice(0, 3).map((p) => {
                      const active = appliedPromoIds.includes(p.id);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            const next = active
                              ? appliedPromoIds.filter((id) => id !== p.id)
                              : [...appliedPromoIds, p.id];
                            handlePromosChange(next);
                          }}
                          className={clsx(
                            'inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold border transition-all',
                            active
                              ? 'bg-emerald-500/20 border-emerald-500/45 text-emerald-300'
                              : 'bg-white/5 border-ivory/15 text-ivory/75 hover:border-gold/40 hover:text-ivory',
                          )}
                        >
                          <span className="truncate max-w-[110px]">{p.name}</span>
                          <span className="text-[10px] opacity-80 tabular-nums">
                            {p.type === 'PERCENTAGE' ? `-${Number(p.value)}%` : `-${fmt(Number(p.value))}`}
                          </span>
                        </button>
                      );
                    })}
                    {promotions.length > 3 && (
                      <button
                        type="button"
                        onClick={() => setShowCheckoutExtras(true)}
                        className="px-2 py-1 rounded-lg text-[11px] font-semibold bg-white/5 border border-ivory/15 text-ivory/60 hover:text-gold hover:border-gold/35 transition-colors"
                      >
                        +{promotions.length - 3} más
                      </button>
                    )}
                  </div>
                )}

                {/* Fila Total + toggle compacto de Opciones/Vuelto/Descuento */}
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-ivory/50 uppercase tracking-wider">Total</span>
                      {discountAmount > 0 && (
                        <span className="text-[10px] font-semibold text-emerald-400 tabular-nums">
                          (-{fmt(discountAmount)})
                        </span>
                      )}
                    </div>
                    <span className="text-2xl font-extrabold text-gold tabular-nums leading-tight block">
                      {fmt(total)}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const isDiscountFocused = document.activeElement === discountInputRef.current;
                        const preferCash = paymentMethod === 'CASH' && !isDiscountFocused;
                        if (!showCheckoutExtras) setShowCheckoutExtras(true);
                        setTimeout(() => {
                          const target = preferCash
                            ? (cashReceivedInputRef.current ?? discountInputRef.current)
                            : (discountInputRef.current ?? cashReceivedInputRef.current);
                          if (target) triggerVirtualKeyboard(target, 'numeric');
                        }, 30);
                      }}
                      title={
                        paymentMethod === 'CASH'
                          ? 'Teclado numérico (apunta a Recibido por defecto)'
                          : 'Teclado numérico (Descuento manual)'
                      }
                      aria-label="Abrir teclado numérico"
                      className="inline-flex items-center justify-center p-1.5 rounded-xl border bg-navy-light border-ivory/25 text-ivory/80 hover:border-gold/50 hover:text-gold hover:bg-gold/10 transition-colors"
                    >
                      <Calculator className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowCheckoutExtras((v) => !v)}
                      className={clsx(
                        'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] font-bold transition-colors',
                        showCheckoutExtras || discountAmount > 0 || notes.trim() || cashReceived !== '' || appliedPromoIds.length > 0
                          ? 'bg-gold/15 border-gold/45 text-gold'
                          : 'bg-navy-light border-ivory/25 text-ivory/80 hover:border-gold/50 hover:text-gold',
                      )}
                    >
                      <Percent className="w-3 h-3" />
                      {showCheckoutExtras ? 'Ocultar' : 'Vuelto / Descuento'}
                    </button>
                  </div>
                </div>

                {/* Resumen rápido de vuelto si ya se ingresó y el panel está cerrado */}
                {!showCheckoutExtras && paymentMethod === 'CASH' && change !== null && (
                  <div
                    className={clsx(
                      'flex items-center justify-between px-3 py-1 rounded-lg border text-xs',
                      change < 0
                        ? 'bg-red-500/12 border-red-500/30 text-red-300'
                        : 'bg-emerald-500/12 border-emerald-500/30 text-emerald-300',
                    )}
                  >
                    <span className="font-semibold">{change < 0 ? 'Falta' : 'Vuelto'}</span>
                    <span className="font-extrabold tabular-nums">{fmt(Math.abs(change))}</span>
                  </div>
                )}

                {/* Medio de pago compacto */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                  {enabledPaymentOptions.map(({ value, label, icon: Icon }) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setPaymentMethod(value)}
                      className={clsx(
                        'flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-bold transition-all border',
                        paymentMethod === value
                          ? 'bg-gold text-navy border-gold shadow-sm'
                          : 'bg-navy-light border-ivory/25 text-ivory/80 hover:border-gold/50 hover:text-ivory',
                      )}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span className="truncate">{label}</span>
                    </button>
                  ))}
                  {hasPosQr && (
                    <button
                      type="button"
                      disabled={cart.length === 0 || isProcessing}
                      onClick={openPosQrFlow}
                      title={activePosWallets.length >= 2 ? 'Elegir billetera para generar QR' : 'Cobrar con QR / Billetera'}
                      className="flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-bold transition-all border bg-cyan-500/15 hover:bg-cyan-500/25 border-cyan-500/40 text-cyan-300 disabled:opacity-40"
                    >
                      <QrCode className="w-3.5 h-3.5 flex-shrink-0" />
                      <span className="truncate">{posQrLabel}</span>
                    </button>
                  )}
                  {creditAccountPaymentEnabled && (
                    <button
                      type="button"
                      disabled={(cart.length === 0 && !selectedTable?.activeSession) || isProcessing}
                      onClick={() => {
                        if (!selectedClient) {
                          toast.warning('Seleccioná un cliente arriba para vender a Cuenta Corriente (Fiado)');
                          return;
                        }
                        const creditTotal = selectedTable
                          ? Math.max(0, (selectedTable.activeSession?.remainingAmount ?? 0) + total)
                          : total;
                        const creditPayload = {
                          payments: [{
                            method: 'CREDIT_ACCOUNT' as const,
                            amount: creditTotal,
                            installments: 1,
                            surchargePct: 0,
                            surchargeAmount: 0,
                          }],
                          paymentMethodLabel: 'Cuenta Corriente (Fiado)',
                        };
                        if (selectedTable) {
                          handleCheckoutSelectedTable(creditPayload);
                        } else {
                          handleProcessSale(false, creditPayload);
                        }
                      }}
                      title="Cargar el total a la Cuenta Corriente (Fiado) del cliente seleccionado"
                      className="flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-bold transition-all border bg-amber-500/12 hover:bg-amber-500/22 border-amber-500/35 text-amber-300 disabled:opacity-40"
                    >
                      <Wallet className="w-3.5 h-3.5 flex-shrink-0" />
                      <span className="truncate">Fiado / Cta. Cte.</span>
                    </button>
                  )}
                </div>

                {/* Alerta compacta de caja cerrada */}
                {subscription?.hasCashRegister && cashOpen === false && (
                  <div className="flex items-center justify-between gap-2 bg-amber-500/15 border-2 border-amber-500/50 rounded-xl px-3 py-1.5">
                    <span className="text-[11px] font-bold text-amber-300 inline-flex items-center gap-1.5">
                      <Wallet className="w-3.5 h-3.5 flex-shrink-0" /> Caja cerrada
                    </span>
                    <button
                      type="button"
                      onClick={() => setCashAlertOpen(true)}
                      className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 active:bg-amber-800 text-white text-[11px] font-bold shadow-xs transition-colors flex-shrink-0"
                    >
                      Abrir Caja
                    </button>
                  </div>
                )}

                {submitError && (
                  <div className="flex items-center gap-2 bg-red-500/10 border border-red-500/20 rounded-xl px-3 py-1.5">
                    <AlertCircle className="w-3.5 h-3.5 text-red-400 flex-shrink-0" />
                    <p className="text-[11px] text-red-400 truncate">{submitError}</p>
                  </div>
                )}

                {selectedTable ? (
                  <div className="space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                      {cart.length > 0 && (
                        <button
                          type="button"
                          onClick={handleSendCartToTable}
                          disabled={sendingToTable || isProcessing}
                          className="min-h-[44px] bg-amber-600 hover:bg-amber-700 active:bg-amber-800 disabled:opacity-40 text-white font-extrabold text-xs py-2.5 px-3 rounded-xl transition-all flex items-center justify-center gap-1.5 shadow-sm"
                        >
                          {sendingToTable ? <Loader2 className="w-4 h-4 animate-spin" /> : <ChefHat className="w-4 h-4" />}
                          Enviar a Mesa
                        </button>
                      )}
                      <button
                        ref={chargeButtonRef}
                        type="button"
                        data-tour="pos-checkout"
                        onClick={() => handleCheckoutSelectedTable()}
                        disabled={isProcessing || sendingToTable || (cart.length === 0 && !selectedTable.activeSession)}
                        className={clsx(
                          'min-h-[44px] bg-gold hover:bg-gold-light active:scale-[0.99] disabled:opacity-40 text-navy font-bold text-xs py-2.5 px-3 rounded-xl transition-all flex items-center justify-center gap-1.5 shadow-lg shadow-gold/20',
                          cart.length === 0 && 'col-span-2',
                        )}
                      >
                        {isProcessing ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                        Cobrar {fmt((selectedTable.activeSession?.remainingAmount ?? 0) + total)}
                      </button>
                    </div>
                    <div className={clsx('grid gap-2', tenant?.businessProfile === 'GASTRONOMY' ? 'grid-cols-2' : 'grid-cols-1')}>
                      <button
                        type="button"
                        onClick={() => setSplitModalOpen(true)}
                        disabled={isProcessing || sendingToTable || (cart.length === 0 && !selectedTable.activeSession)}
                        title="Cobro mixto, cuotas, cuenta corriente y propina"
                        className="flex items-center justify-center gap-1.5 bg-navy-light hover:bg-white/10 border border-ivory/20 hover:border-gold/50 disabled:opacity-40 text-ivory text-xs font-bold px-3 py-2.5 rounded-xl transition-colors"
                      >
                        Mixto / Cuotas
                      </button>
                      {tenant?.businessProfile === 'GASTRONOMY' && (
                        <button
                          type="button"
                          onClick={() => setDivideBillOpen(true)}
                          disabled={isProcessing || sendingToTable || (cart.length === 0 && !selectedTable.activeSession)}
                          title="Dividir la cuenta en partes iguales entre comensales"
                          className="flex items-center justify-center gap-1.5 bg-navy-light hover:bg-white/10 border border-ivory/20 hover:border-gold/50 disabled:opacity-40 text-ivory text-xs font-bold px-3 py-2.5 rounded-xl transition-colors"
                        >
                          <Users className="w-3.5 h-3.5 text-gold" />
                          Dividir cuenta
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5">
                      {billingEnabled && (
                        <label className={clsx(
                          'flex-1 flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-xl border cursor-pointer select-none transition-colors',
                          autoInvoiceArca
                            ? 'bg-sky-500/15 border-sky-500/50 text-sky-300 font-bold'
                            : 'bg-navy-light border-ivory/25 text-ivory/80 hover:border-sky-500/45 hover:bg-sky-500/10 font-semibold',
                        )}>
                          <span className="inline-flex items-center gap-1.5 text-[11px] truncate">
                            <Receipt className={clsx('w-3.5 h-3.5 shrink-0', autoInvoiceArca ? 'text-sky-400' : 'text-ivory/60')} />
                            ARCA
                          </span>
                          <input
                            type="checkbox"
                            checked={autoInvoiceArca}
                            onChange={(e) => setAutoInvoiceArca(e.target.checked)}
                            className="w-3.5 h-3.5 accent-sky-500 cursor-pointer shrink-0"
                          />
                        </label>
                      )}
                      <button
                        type="button"
                        disabled={cart.length === 0}
                        onClick={() => setProformaOpen(true)}
                        title="Guardar este carrito como Proforma / Presupuesto o emitir Factura directa"
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-navy-light hover:bg-gold/15 border border-ivory/20 hover:border-gold/45 text-[11px] font-bold text-ivory/85 hover:text-gold disabled:opacity-35 transition-colors shrink-0"
                      >
                        <FileDown className="w-3.5 h-3.5 text-gold" />
                        Proforma / Factura
                      </button>
                    </div>
                    <div className="grid grid-cols-12 gap-2">
                      <button
                        ref={chargeButtonRef}
                        data-tour="pos-checkout"
                        onClick={() => (isSimplifiedMode ? setConfirmSimpleCharge(true) : handleProcessSale(false))}
                        disabled={isProcessing || cart.length === 0}
                        className="col-span-8 flex items-center justify-center gap-2 bg-gold hover:bg-gold-light active:bg-gold-dark disabled:bg-gold/30 disabled:cursor-not-allowed text-navy text-sm font-extrabold py-3 rounded-xl transition-colors shadow-lg shadow-gold/20"
                      >
                        {isProcessing ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            Procesando...
                          </>
                        ) : (
                          <>
                            <Receipt className="w-4 h-4" />
                            Cobrar {fmt(total)}
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => setSplitModalOpen(true)}
                        disabled={isProcessing || cart.length === 0}
                        title="Cobro mixto, cuotas, cuenta corriente y propina"
                        className="col-span-4 flex items-center justify-center gap-1 bg-navy-light hover:bg-white/10 border border-ivory/20 hover:border-gold/50 disabled:opacity-40 text-ivory text-xs font-bold px-2 py-3 rounded-xl transition-colors"
                      >
                        Mixto / Cuotas
                      </button>
                    </div>
                    {tenant?.businessProfile === 'GASTRONOMY' && (
                      <button
                        type="button"
                        onClick={() => setDivideBillOpen(true)}
                        disabled={isProcessing || cart.length === 0}
                        title="Dividir la cuenta en partes iguales entre comensales"
                        className="w-full flex items-center justify-center gap-1.5 bg-navy-light hover:bg-white/10 border border-ivory/20 hover:border-gold/50 disabled:opacity-40 text-ivory text-xs font-bold py-2.5 rounded-xl transition-colors"
                      >
                        <Users className="w-3.5 h-3.5 text-gold" />
                        Dividir cuenta entre personas
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
      </div>

      {/* ── MODALES GLOBALES POS: Stock en red + Cobro Mixto / Cuotas / Fiado + Dividir cuenta (Gastronomía) ── */}
      <BranchStockLookupModal
        open={branchStockOpen}
        initialQuery={search}
        onClose={() => setBranchStockOpen(false)}
      />
      <PosSplitPaymentModal
        open={splitModalOpen}
        baseTotal={selectedTable ? Math.max(0, (selectedTable.activeSession?.remainingAmount ?? 0) + total) : total}
        clientName={selectedClient?.name ?? null}
        hasClient={Boolean(selectedClient)}
        hasCreditAccountModule={Boolean(subscription?.hasCreditAccount)}
        paymentRules={paymentRules}
        installmentPlans={installmentPlans}
        submitting={isProcessing}
        onClose={() => setSplitModalOpen(false)}
        onConfirm={async (payload) => {
          setSplitModalOpen(false);
          const isMixed = payload.payments.length > 1;
          const label = isMixed
            ? 'Pago Mixto'
            : payload.payments[0]?.method === 'CREDIT_ACCOUNT'
              ? 'Cuenta Corriente'
              : payload.payments[0]?.installments > 1
                ? `Crédito ${payload.payments[0].installments} cuotas`
                : undefined;
          if (selectedTable) {
            await handleCheckoutSelectedTable({
              payments: payload.payments,
              tipAmount: payload.tipAmount,
              paymentMethodLabel: label,
            });
          } else {
            await handleProcessSale(false, {
              payments: payload.payments,
              tipAmount: payload.tipAmount,
              paymentMethodLabel: label,
            });
          }
        }}
      />
      {tenant?.businessProfile === 'GASTRONOMY' && (
        <PosDivideBillModal
          open={divideBillOpen}
          totalAmount={selectedTable ? Math.max(0, (selectedTable.activeSession?.remainingAmount ?? 0) + total) : total}
          tableLabel={selectedTable ? `Mesa ${selectedTable.number}` : null}
          submitting={isProcessing}
          onClose={() => setDivideBillOpen(false)}
          onConfirm={async (payload) => {
            setDivideBillOpen(false);
            const label = `Cuenta dividida (${payload.payments.length} personas)`;
            if (selectedTable) {
              await handleCheckoutSelectedTable({
                payments: payload.payments,
                tipAmount: payload.tipAmount,
                paymentMethodLabel: label,
              });
            } else {
              await handleProcessSale(false, {
                payments: payload.payments,
                tipAmount: payload.tipAmount,
                paymentMethodLabel: label,
              });
            }
          }}
        />
      )}

      {/* ── MODAL COLA DE TURNOS DEL DÍA (POS) ── */}
      {turnsModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="w-full max-w-md max-h-[85vh] rounded-3xl bg-navy-light border border-gold/25 flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-4 border-b border-ivory/10 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-ivory flex items-center gap-2">
                  <Hash className="w-4 h-4 text-gold" /> Cola de Turnos de Hoy
                </h3>
                <p className="text-xs text-ivory/50">Completados hoy: {turnQueue.completedCount}</p>
              </div>
              <button onClick={() => setTurnsModalOpen(false)} className="p-2 text-ivory/50 hover:text-ivory"><X className="w-4 h-4" /></button>
            </div>
            <div className="p-4 overflow-y-auto space-y-3">
              {turnQueue.currentCalled && (
                <div className="rounded-2xl bg-gold/15 border border-gold/40 p-3.5 flex items-center justify-between gap-2">
                  <div>
                    <span className="text-[10px] uppercase font-bold text-gold">En llamado ahora</span>
                    <p className="text-xl font-extrabold text-ivory">Turno #{String(turnQueue.currentCalled.turnNumber).padStart(3, '0')}</p>
                  </div>
                  <button
                    onClick={() => handleUpdateTurnStatus(turnQueue.currentCalled!.id, 'COMPLETED')}
                    className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
                  >
                    Completar
                  </button>
                </div>
              )}

              {turnQueue.waiting.length === 0 ? (
                <p className="text-xs text-ivory/45 text-center py-6">No hay turnos en espera.</p>
              ) : (
                turnQueue.waiting.map((t) => (
                  <div key={t.id} className="rounded-xl bg-navy border border-ivory/10 p-3 flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-extrabold text-ivory">Turno #{String(t.turnNumber).padStart(3, '0')}</p>
                      <p className="text-[11px] text-ivory/50">{fmt(Number(t.total))}{t.notes ? ` · ${t.notes}` : ''}</p>
                    </div>
                    <div className="flex gap-1.5">
                      <button
                        onClick={() => handleUpdateTurnStatus(t.id, 'CALLED')}
                        className="px-3 py-1.5 rounded-lg bg-gold text-navy text-xs font-bold"
                      >
                        Llamar
                      </button>
                      <button
                        onClick={() => handleUpdateTurnStatus(t.id, 'COMPLETED')}
                        className="px-2.5 py-1.5 rounded-lg bg-white/10 text-ivory/75 text-xs font-semibold"
                      >
                        Listo
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL CONFIRMACIÓN EXPLÍCITA (MODO SIMPLIFICADO) ── */}
      {confirmSimpleCharge && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl bg-navy-light border-2 border-gold/40 p-6 space-y-5 shadow-2xl">
            <h3 className="text-2xl font-extrabold text-ivory">¿Confirmar cobro?</h3>
            <p className="text-base text-ivory/80">
              Total a cobrar: <strong className="text-gold text-2xl">{fmt(total)}</strong> ({paymentMethod === 'CASH' ? 'Efectivo' : paymentMethod === 'CARD' ? 'Tarjeta' : 'Transferencia'})
            </p>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setConfirmSimpleCharge(false)}
                className="min-h-[56px] rounded-2xl bg-white/10 text-ivory font-bold text-lg"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmSimpleCharge(false);
                  handleProcessSale(false);
                }}
                className="min-h-[56px] rounded-2xl bg-gold hover:bg-gold-light text-navy font-extrabold text-lg"
              >
                Sí, Cobrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL PREVENTIVO: CAJA CERRADA (#11) ── */}
      {cashAlertOpen && (
        <div className="fixed inset-0 z-[100] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-navy-light border border-amber-500/30 rounded-2xl shadow-2xl p-6 space-y-4 animate-scale-in">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 flex-shrink-0">
                  <Wallet className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-ivory">Caja cerrada</h3>
                  <p className="text-xs text-ivory/55">Todavía no realizaste la apertura de caja del día.</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCashAlertOpen(false)}
                className="p-1.5 rounded-lg text-ivory/40 hover:text-ivory hover:bg-white/5"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-ivory/75 leading-relaxed">
              Te recomendamos abrir la caja antes de cobrar para que tus ventas, arqueo y movimientos queden registrados correctamente en el turno de hoy.
            </p>

            <div className="bg-navy/70 border border-ivory/10 rounded-xl p-3.5 space-y-2">
              <label className="text-xs font-medium text-ivory/70 block">Monto inicial en caja ($)</label>
              <input
                type="number"
                min={0}
                value={openingCashAmount}
                onChange={(e) => setOpeningCashAmount(e.target.value)}
                placeholder="0"
                className="w-full bg-white/5 border border-gold/20 focus:border-gold rounded-xl px-3 py-2 text-sm text-ivory outline-none tabular-nums"
              />
            </div>

            <div className="flex flex-col sm:flex-row gap-2 pt-1">
              <button
                type="button"
                disabled={openingCashLoading}
                onClick={handleQuickOpenCash}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-gold hover:bg-gold-light text-navy text-xs font-bold transition-colors disabled:opacity-50"
              >
                {openingCashLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wallet className="w-4 h-4" />}
                Abrir Caja ahora
              </button>
              <Link
                href="/caja"
                className="inline-flex items-center justify-center px-3.5 py-2.5 rounded-xl border border-gold/25 text-gold text-xs font-semibold hover:bg-gold/10 transition-colors"
              >
                Ir a Caja
              </Link>
            </div>

            <button
              type="button"
              onClick={() => {
                setCashAlertOpen(false);
                handleProcessSale(true);
              }}
              className="w-full text-center text-[11px] text-ivory/40 hover:text-ivory/70 py-1 transition-colors"
            >
              Continuar y cobrar sin abrir caja
            </button>
          </div>
        </div>
      )}

      {/* Modales opcionales de Hardware y Operativa Avanzada */}
      {weightModalProduct && (
        <PosWeightModal
          productName={weightModalProduct.product.name}
          pricePerUnit={parseFloat(weightModalProduct.product.price) || 0}
          unit={weightModalProduct.product.unit || 'kg'}
          initialWeight={weightModalProduct.initialWeight}
          onCancel={() => setWeightModalProduct(null)}
          onConfirm={(wQty) => {
            pushProductToCart(weightModalProduct.product, { weightQuantity: wQty });
            setWeightModalProduct(null);
          }}
        />
      )}

      {variantModalProduct && (
        <VariantPickerModal
          productName={variantModalProduct.name}
          basePrice={parseFloat(variantModalProduct.price) || 0}
          variants={variantModalProduct.variants ?? []}
          resolvePrice={(raw) => resolvePriceWithList(variantModalProduct, raw, true)}
          onSelect={(v) => {
            pushVariantToCart(variantModalProduct, v);
            setVariantModalProduct(null);
          }}
          onClose={() => setVariantModalProduct(null)}
        />
      )}

      {modifierModalProduct && (
        <PosModifierPickerModal
          productName={modifierModalProduct.name}
          basePrice={parseFloat(modifierModalProduct.price) || 0}
          groups={Array.isArray(modifierModalProduct.modifierGroups) ? modifierModalProduct.modifierGroups : []}
          onCancel={() => setModifierModalProduct(null)}
          onConfirm={(selected) => {
            pushProductToCart(modifierModalProduct, { selectedModifiers: selected });
            setModifierModalProduct(null);
          }}
        />
      )}

      {walletPickerOpen && (
        <WalletQrPickerModal
          amount={total}
          wallets={activePosWallets}
          initialWallet={activePosWallets.length === 1 ? activePosWallets[0] : null}
          onSelectMercadoPago={() => {
            setWalletPickerOpen(false);
            if (!isOnline) {
              toast.error('El cobro con QR de Mercado Pago requiere conexión a internet.');
              return;
            }
            setPaymentMethod('TRANSFER');
            setMpQrOpen(true);
          }}
          onConfirmWalletPayment={(w) => {
            setWalletPickerOpen(false);
            setPaymentMethod('TRANSFER');
            void handleProcessSale(true, {
              paymentMethodOverride: 'TRANSFER',
              paymentMethodLabel: `${w.providerName} (${w.label})`,
            });
          }}
          onCancel={() => setWalletPickerOpen(false)}
        />
      )}

      {proformaOpen && (
        <QuickProformaModal
          initialItems={cart.map((i) => ({
            productId: i.productId,
            name: i.name,
            quantity: i.weightQuantity ?? i.qty,
            unitPrice: i.price,
            unit: i.unit || 'u',
          }))}
          initialClientName={selectedClient?.name || ''}
          initialClientDoc={selectedClient?.document || ''}
          initialClientPhone={selectedClient?.phone || ''}
          onClose={() => setProformaOpen(false)}
        />
      )}

      {mpQrOpen && (
        <PosMpQrModal
          amount={total}
          onQrGenerated={(qrData) => {
            if (tenant?.customerDisplayEnabled) {
              publishCustomerDisplay({
                tenantName: tenant.name,
                status: 'PAYMENT',
                items: cart.map((i) => ({
                  name: i.name,
                  qtyLabel: i.weightQuantity ? `${i.weightQuantity} ${i.unit || 'kg'}` : `${i.qty}×`,
                  unitPrice: i.price,
                  subtotal: i.price * i.qty,
                  modifiers: i.selectedModifiers?.map((m) => m.optionName),
                })),
                subtotal,
                discount: discountAmount,
                total,
                paymentMethod: 'MP_QR',
                qrData,
                updatedAt: Date.now(),
              });
            }
          }}
          onCancel={() => setMpQrOpen(false)}
          onApproved={() => {
            setMpQrOpen(false);
            setPaymentMethod('TRANSFER');
            void handleProcessSale(true, {
              paymentMethodOverride: 'TRANSFER',
              paymentMethodLabel: 'Mercado Pago',
            });
          }}
        />
      )}
    </div>
  );
}
