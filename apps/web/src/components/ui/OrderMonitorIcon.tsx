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

export function getOrderMonitorLabel(key?: string | null, businessProfile?: string | null): string {
  if (key === 'chef') return 'Monitor Cocina';
  if (key === 'clipboard') return 'Cola Servicios';
  if (key === 'truck') return 'Monitor Despacho';
  if (key === 'bag') return 'Pedidos Retiro';
  if (businessProfile === 'GASTRONOMY') return 'Monitor Cocina';
  if (businessProfile === 'SERVICES') return 'Cola Servicios';
  return 'Monitor Pedidos';
}
