export type BusinessProfileKey = 'GASTRONOMY' | 'RETAIL' | 'SERVICES' | 'HYBRID';
export type PosCatalogSource = 'INVENTORY' | 'MENU' | 'BOTH';
export type OrderMonitorIconKey = 'chef' | 'package' | 'clipboard' | 'bell' | 'truck' | 'bag';

export interface BusinessProfilePreset {
  key: BusinessProfileKey;
  label: string;
  shortLabel: string;
  description: string;
  posCatalogSource: PosCatalogSource;
  operatesWithTables: boolean;
  posTurnEnabled: boolean;
  orderMonitorIcon: OrderMonitorIconKey;
  monitorLabel: string;
  defaultDisabledModules: string[];
}

export const ORDER_MONITOR_ICONS: Array<{ key: OrderMonitorIconKey; label: string; defaultTitle: string }> = [
  { key: 'chef',      label: 'Cocina / KDS',       defaultTitle: 'Monitor Cocina' },
  { key: 'package',   label: 'Pedidos / Retail',   defaultTitle: 'Monitor Pedidos' },
  { key: 'clipboard', label: 'Servicios / Orden',  defaultTitle: 'Cola Servicios' },
  { key: 'bell',      label: 'Mostrador / Timbre', defaultTitle: 'Monitor Pedidos' },
  { key: 'truck',     label: 'Despacho / Delivery',defaultTitle: 'Monitor Despacho' },
  { key: 'bag',       label: 'Retiro / Takeaway',  defaultTitle: 'Pedidos Retiro' },
];

export const BUSINESS_PROFILES: Record<BusinessProfileKey, BusinessProfilePreset> = {
  GASTRONOMY: {
    key: 'GASTRONOMY',
    label: 'Gastronomía (Restaurante / Bar / Café)',
    shortLabel: 'Gastronomía',
    description: 'POS con Carta Digital + bebidas de Inventario, mapa de Mesas, Monitor de Cocina (KDS) y turnos de retiro.',
    posCatalogSource: 'BOTH',
    operatesWithTables: true,
    posTurnEnabled: true,
    orderMonitorIcon: 'chef',
    monitorLabel: 'Monitor Cocina',
    defaultDisabledModules: ['hasAppointments', 'mod:abonos', 'hasQuotes'],
  },
  RETAIL: {
    key: 'RETAIL',
    label: 'Comercio / Retail (Ferretería, Kiosco, Tienda)',
    shortLabel: 'Comercio / Retail',
    description: 'POS ultrarrápido de Inventario con stock y SKU. Oculta Mesas, Carta QR, KDS y Turnos de servicios.',
    posCatalogSource: 'INVENTORY',
    operatesWithTables: false,
    posTurnEnabled: false,
    orderMonitorIcon: 'package',
    monitorLabel: 'Monitor Pedidos',
    defaultDisabledModules: ['hasTables', 'hasMenu', 'mod:pedidos', 'hasAppointments', 'mod:abonos'],
  },
  SERVICES: {
    key: 'SERVICES',
    label: 'Servicios (Peluquería, Estética, Gimnasio)',
    shortLabel: 'Servicios / Turnos',
    description: 'Enfocado en el módulo de Turnos/Reservas de servicios, Abonos/Cuotas, CRM y cobro en POS. Oculta Mesas y Cocina.',
    posCatalogSource: 'INVENTORY',
    operatesWithTables: false,
    posTurnEnabled: false,
    orderMonitorIcon: 'clipboard',
    monitorLabel: 'Cola Servicios',
    defaultDisabledModules: ['hasTables', 'hasMenu', 'mod:pedidos', 'hasExpiry'],
  },
  HYBRID: {
    key: 'HYBRID',
    label: 'Híbrido / Personalizado',
    shortLabel: 'Híbrido',
    description: 'Todos los módulos visibles para combinar Carta, Inventario, Mesas, Turnos y Monitor a tu medida.',
    posCatalogSource: 'BOTH',
    operatesWithTables: true,
    posTurnEnabled: true,
    orderMonitorIcon: 'bell',
    monitorLabel: 'Monitor Pedidos',
    defaultDisabledModules: [],
  },
};

export function resolveBusinessProfile(key?: string | null): BusinessProfilePreset {
  const norm = (key ?? 'RETAIL').toUpperCase() as BusinessProfileKey;
  return BUSINESS_PROFILES[norm] ?? BUSINESS_PROFILES.RETAIL;
}
