export type BusinessProfileKey = 'GASTRONOMY' | 'RETAIL' | 'SERVICES' | 'HYBRID';
export type PosCatalogSource = 'INVENTORY' | 'MENU' | 'BOTH';
export type OrderMonitorIconKey = 'chef' | 'package' | 'clipboard' | 'bell' | 'truck' | 'bag';

export type BusinessPresetKey =
  | 'restaurante-bar'
  | 'panaderia-heladeria'
  | 'almacen-kiosco'
  | 'ferreteria-corralon'
  | 'indumentaria-regaleria'
  | 'peluqueria-estetica'
  | 'gimnasio-deporte'
  | 'veterinaria-petshop';

export interface DomainLabels {
  inventoryLabel: string;
  inventorySingular: string;
  clientsLabel: string;
  tablesLabel: string;
  serviceCatalogMode: boolean;
}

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

export interface BusinessPresetDefinition {
  key: BusinessPresetKey;
  label: string;
  shortLabel: string;
  description: string;
  profile: BusinessProfileKey;
  posCatalogSource: PosCatalogSource;
  operatesWithTables: boolean;
  posTurnEnabled: boolean;
  orderMonitorIcon: OrderMonitorIconKey;
  deliveryModes: string[];
  disabledModules: string[];
  labels: DomainLabels;
}

export const ORDER_MONITOR_ICONS: Array<{ key: OrderMonitorIconKey; label: string; defaultTitle: string }> = [
  { key: 'chef',      label: 'Cocina / KDS',       defaultTitle: 'Monitor Cocina' },
  { key: 'package',   label: 'Pedidos / Retail',   defaultTitle: 'Monitor Pedidos' },
  { key: 'clipboard', label: 'Servicios / Orden',  defaultTitle: 'Cola Servicios' },
  { key: 'bell',      label: 'Mostrador / Timbre', defaultTitle: 'Monitor Pedidos' },
  { key: 'truck',     label: 'Despacho / Delivery',defaultTitle: 'Monitor Despacho' },
  { key: 'bag',       label: 'Retiro / Takeaway',  defaultTitle: 'Pedidos Retiro' },
];

export const DEFAULT_DOMAIN_LABELS: DomainLabels = {
  inventoryLabel: 'Inventario',
  inventorySingular: 'Producto',
  clientsLabel: 'Clientes',
  tablesLabel: 'Mesas',
  serviceCatalogMode: false,
};

export const BUSINESS_PROFILES: Record<BusinessProfileKey, BusinessProfilePreset> = {
  GASTRONOMY: {
    key: 'GASTRONOMY',
    label: 'Gastronomía (Restaurante / Bar / Café)',
    shortLabel: 'Gastronomía',
    description: 'Flujo Carta-céntrico: POS y Carta QR operan directo desde Carta Digital con stock numérico opcional, mapa de Mesas, Monitor Cocina (KDS) y turnos de retiro. Inventario oculto por defecto.',
    posCatalogSource: 'MENU',
    operatesWithTables: true,
    posTurnEnabled: true,
    orderMonitorIcon: 'chef',
    monitorLabel: 'Monitor Cocina',
    defaultDisabledModules: ['mod:inventory', 'hasAppointments', 'mod:abonos', 'hasQuotes'],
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
    description: 'Catálogo de Servicios del local, Turnos/Reservas, Abonos/Cuotas, CRM y cobro en POS. Oculta Mesas y Cocina.',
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

export const BUSINESS_PRESETS: Record<BusinessPresetKey, BusinessPresetDefinition> = {
  'restaurante-bar': {
    key: 'restaurante-bar',
    label: 'Restaurante / Bar / Café',
    shortLabel: 'Restaurante / Bar',
    description: 'Carta Digital QR, Mesas, Monitor Cocina (KDS), turnos de retiro y stock numérico opcional en Carta. Sin inventario tradicional.',
    profile: 'GASTRONOMY',
    posCatalogSource: 'MENU',
    operatesWithTables: true,
    posTurnEnabled: true,
    orderMonitorIcon: 'chef',
    deliveryModes: ['TABLE', 'TAKEAWAY', 'DELIVERY'],
    disabledModules: ['mod:inventory', 'hasAppointments', 'mod:abonos', 'hasQuotes', 'hasCreditAccount', 'hasExpiry'],
    labels: {
      inventoryLabel: 'Insumos y Stock',
      inventorySingular: 'Insumo',
      clientsLabel: 'Clientes',
      tablesLabel: 'Mesas',
      serviceCatalogMode: false,
    },
  },
  'panaderia-heladeria': {
    key: 'panaderia-heladeria',
    label: 'Panadería / Heladería / Cafetería',
    shortLabel: 'Panadería / Heladería',
    description: 'Mostrador rápido (Inventario) + Carta QR de cafetería, mesas opcionales, turnos de retiro y stock mixto.',
    profile: 'HYBRID',
    posCatalogSource: 'BOTH',
    operatesWithTables: true,
    posTurnEnabled: true,
    orderMonitorIcon: 'chef',
    deliveryModes: ['TABLE', 'TAKEAWAY', 'DELIVERY'],
    disabledModules: ['hasAppointments', 'mod:abonos', 'hasQuotes', 'hasCreditAccount'],
    labels: { ...DEFAULT_DOMAIN_LABELS },
  },
  'almacen-kiosco': {
    key: 'almacen-kiosco',
    label: 'Almacén / Kiosco / Super',
    shortLabel: 'Almacén / Kiosco',
    description: 'POS con código de barras, control de vencimientos/lotes FIFO, Cuenta Corriente y Proveedores.',
    profile: 'RETAIL',
    posCatalogSource: 'INVENTORY',
    operatesWithTables: false,
    posTurnEnabled: false,
    orderMonitorIcon: 'package',
    deliveryModes: ['TAKEAWAY', 'DELIVERY'],
    disabledModules: ['hasTables', 'hasMenu', 'mod:pedidos', 'hasAppointments', 'mod:abonos', 'hasQuotes'],
    labels: { ...DEFAULT_DOMAIN_LABELS },
  },
  'ferreteria-corralon': {
    key: 'ferreteria-corralon',
    label: 'Ferretería / Corralón',
    shortLabel: 'Ferretería',
    description: 'Búsqueda por SKU, Presupuestos/Cotizaciones y Cuenta Corriente para gremio y contratistas.',
    profile: 'RETAIL',
    posCatalogSource: 'INVENTORY',
    operatesWithTables: false,
    posTurnEnabled: false,
    orderMonitorIcon: 'package',
    deliveryModes: ['TAKEAWAY', 'DELIVERY'],
    disabledModules: ['hasTables', 'hasMenu', 'mod:pedidos', 'hasAppointments', 'mod:abonos', 'hasExpiry'],
    labels: { ...DEFAULT_DOMAIN_LABELS },
  },
  'indumentaria-regaleria': {
    key: 'indumentaria-regaleria',
    label: 'Indumentaria / Regalería',
    shortLabel: 'Indumentaria',
    description: 'Catálogo con promociones, devoluciones, CRM de clientes y sincronización E-commerce.',
    profile: 'RETAIL',
    posCatalogSource: 'INVENTORY',
    operatesWithTables: false,
    posTurnEnabled: false,
    orderMonitorIcon: 'bag',
    deliveryModes: ['TAKEAWAY', 'DELIVERY'],
    disabledModules: ['hasTables', 'hasMenu', 'mod:pedidos', 'hasAppointments', 'mod:abonos', 'hasExpiry', 'hasQuotes', 'hasCreditAccount'],
    labels: { ...DEFAULT_DOMAIN_LABELS },
  },
  'peluqueria-estetica': {
    key: 'peluqueria-estetica',
    label: 'Peluquería / Barbería / Estética',
    shortLabel: 'Peluquería / Estética',
    description: 'Agenda de Turnos por profesional + Catálogo de Servicios del local (cortes, tinturas, tratamientos y productos de reventa).',
    profile: 'SERVICES',
    posCatalogSource: 'INVENTORY',
    operatesWithTables: false,
    posTurnEnabled: false,
    orderMonitorIcon: 'clipboard',
    deliveryModes: ['TAKEAWAY'],
    disabledModules: ['hasTables', 'hasMenu', 'mod:pedidos', 'hasExpiry', 'mod:abonos', 'hasQuotes', 'hasCreditAccount', 'hasSuppliers'],
    labels: {
      inventoryLabel: 'Servicios',
      inventorySingular: 'Servicio',
      clientsLabel: 'Clientes',
      tablesLabel: 'Boxes / Camillas',
      serviceCatalogMode: true,
    },
  },
  'gimnasio-deporte': {
    key: 'gimnasio-deporte',
    label: 'Gimnasio / Centro Deportivo',
    shortLabel: 'Gimnasio / Deporte',
    description: 'Abonos/Cuotas recurrentes, check-in de asistencias con límite semanal/mensual, Servicios/Pases y CRM de socios.',
    profile: 'SERVICES',
    posCatalogSource: 'INVENTORY',
    operatesWithTables: false,
    posTurnEnabled: false,
    orderMonitorIcon: 'clipboard',
    deliveryModes: ['TAKEAWAY'],
    disabledModules: ['hasTables', 'hasMenu', 'mod:pedidos', 'hasExpiry', 'hasQuotes', 'hasCreditAccount'],
    labels: {
      inventoryLabel: 'Servicios / Pases',
      inventorySingular: 'Servicio',
      clientsLabel: 'Socios',
      tablesLabel: 'Canchas / Espacios',
      serviceCatalogMode: true,
    },
  },
  'veterinaria-petshop': {
    key: 'veterinaria-petshop',
    label: 'Veterinaria / Pet Shop',
    shortLabel: 'Veterinaria / Pet Shop',
    description: 'Agenda de Turnos (consultas/vacunas) + Inventario con vencimientos para alimentos y medicamentos.',
    profile: 'HYBRID',
    posCatalogSource: 'INVENTORY',
    operatesWithTables: false,
    posTurnEnabled: false,
    orderMonitorIcon: 'clipboard',
    deliveryModes: ['TAKEAWAY', 'DELIVERY'],
    disabledModules: ['hasTables', 'hasMenu', 'mod:pedidos', 'mod:abonos', 'hasQuotes'],
    labels: {
      inventoryLabel: 'Inventario y Servicios',
      inventorySingular: 'Producto / Servicio',
      clientsLabel: 'Pacientes / Tutores',
      tablesLabel: 'Consultorios',
      serviceCatalogMode: false,
    },
  },
};

export const BUSINESS_PRESET_LIST = Object.values(BUSINESS_PRESETS);

export function resolveBusinessProfile(key?: string | null): BusinessProfilePreset {
  const norm = (key ?? 'RETAIL').toUpperCase() as BusinessProfileKey;
  return BUSINESS_PROFILES[norm] ?? BUSINESS_PROFILES.RETAIL;
}

export function resolveBusinessPreset(key?: string | null): BusinessPresetDefinition | null {
  if (!key) return null;
  const norm = key.toLowerCase().trim() as BusinessPresetKey;
  return BUSINESS_PRESETS[norm] ?? null;
}

export function resolveDomainLabels(
  presetKey?: string | null,
  profileKey?: string | null,
): DomainLabels {
  const preset = resolveBusinessPreset(presetKey);
  if (preset) return preset.labels;
  if ((profileKey ?? '').toUpperCase() === 'SERVICES') {
    return {
      inventoryLabel: 'Servicios',
      inventorySingular: 'Servicio',
      clientsLabel: 'Clientes',
      tablesLabel: 'Boxes',
      serviceCatalogMode: true,
    };
  }
  return DEFAULT_DOMAIN_LABELS;
}
