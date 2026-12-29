'use client';

import { ChefHat, Package, ClipboardList, Bell, Truck, ShoppingBag } from 'lucide-react';
import type { OrderMonitorIconKey } from '@/lib/business-profiles';

const ICON_MAP: Record<OrderMonitorIconKey, React.ComponentType<{ className?: string }>> = {
  chef:      ChefHat,
  package:   Package,
  clipboard: ClipboardList,
  bell:      Bell,
  truck:     Truck,
  bag:       ShoppingBag,
};

export function getOrderMonitorIcon(
  key?: string | null,
  businessProfile?: string | null,
): React.ComponentType<{ className?: string }> {
  const isGastro = !businessProfile || businessProfile === 'GASTRONOMY' || businessProfile === 'HYBRID';
  if (!key || (key === 'chef' && !isGastro)) {
    return isGastro ? ChefHat : ClipboardList;
  }
  return ICON_MAP[key as OrderMonitorIconKey] ?? (isGastro ? ChefHat : ClipboardList);
}

export function getOrderMonitorLabel(_key?: string | null, _businessProfile?: string | null): string {
  return 'Pedidos';
}
