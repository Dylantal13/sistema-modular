import type { ComponentType } from 'react';
import {
  LayoutDashboard,
  ShoppingCart,
  Store,
  Armchair,
  ChefHat,
  Percent,
  Receipt,
  Wallet,
  CalendarCheck,
  Radio,
  Package,
  UtensilsCrossed,
  Truck,
  ShoppingBag,
  Calendar,
  FileText,
  DollarSign,
  UserRound,
  CreditCard,
  ClipboardList,
  RotateCcw,
  BarChart3,
  TrendingUp,
  Users,
  Building2,
  Bell,
  MessageCircle,
  ShieldCheck,
  Settings,
  Route,
} from 'lucide-react';
import { getOrderMonitorIcon } from '@/components/ui/OrderMonitorIcon';

export type ModuleIconComponent = ComponentType<{ className?: string }>;

/**
 * Fuente única de verdad para los íconos de todos los módulos del sistema.
 * Consumido por Sidebar.tsx y Configuración > Módulos para mantener
 * 100% de consistencia visual en todo el dashboard.
 */
export const MODULE_ICONS: Record<string, ModuleIconComponent> = {
  // Operación
  'mod:dashboard':     LayoutDashboard,
  hasPOS:              ShoppingCart,
  hasEcommerce:        Store,
  hasRoutes:           Route,
  hasTables:           Armchair,
  'mod:pedidos':       ChefHat,
  'mod:promociones':   Percent,
  'mod:ventas':        Receipt,
  hasCashRegister:     Wallet,
  hasAppointments:     CalendarCheck,
  hasLiveDashboard:    Radio,

  // Catálogo y Stock
  'mod:inventory':     Package,
  hasMenu:             UtensilsCrossed,
  hasSuppliers:        Truck,
  'mod:compras':       ShoppingBag,
  hasAutoPurchases:    ShoppingBag,
  hasExpiry:           Calendar,

  // Facturación y Finanzas
  hasBilling:          FileText,
  hasPaymentGateway:   DollarSign,
  hasCRM:              UserRound,
  'mod:abonos':        CalendarCheck,
  hasCreditAccount:    CreditCard,
  hasQuotes:           ClipboardList,
  hasReturns:          RotateCcw,
  hasExpenses:         DollarSign,
  hasStats:            BarChart3,
  hasFinancialReports: TrendingUp,

  // Administración y Comunicaciones
  'mod:employees':     Users,
  hasHR:               Users,
  'mod:franquicias':   Building2,
  hasNotifications:    Bell,
  hasWhatsapp:         MessageCircle,
  'mod:audit':         ShieldCheck,
  'mod:settings':      Settings,
};

/**
 * Resuelve el ícono oficial de un módulo, respetando el ícono dinámico
 * del monitor de pedidos cuando corresponde (`mod:pedidos`).
 */
export function getModuleIcon(
  moduleKey: string,
  orderMonitorIcon?: string | null,
  businessProfile?: string | null,
): ModuleIconComponent {
  if (moduleKey === 'mod:pedidos') {
    return getOrderMonitorIcon(orderMonitorIcon, businessProfile);
  }
  return MODULE_ICONS[moduleKey] ?? Package;
}
