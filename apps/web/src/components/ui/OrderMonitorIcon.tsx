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

export function getOrderMonitorIcon(key?: string | null): React.ComponentType<{ className?: string }> {
  return ICON_MAP[(key as OrderMonitorIconKey) ?? 'chef'] ?? ChefHat;
}

export function getOrderMonitorLabel(_key?: string | null, _businessProfile?: string | null): string {
  return 'Pedidos';
}
