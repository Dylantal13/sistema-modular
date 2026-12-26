import { getModuleIcon, type ModuleIconComponent } from '@/lib/module-icons';
import type { AuthSubscription } from '@/context/AuthContext';

export type ModuleGroupTitle =
  | 'Operación / Ventas'
  | 'Catálogo y Stock'
  | 'Finanzas y Facturación'
  | 'Clientes'
  | 'Analítica y Comunicaciones';

export type ModuleAudience = 'BOTH' | 'GASTRONOMY' | 'RETAIL';

export interface BankModuleDef {
  key: string;
  group: ModuleGroupTitle;
  label: string;
  gastroLabel?: string;
  retailLabel?: string;
  desc: string;
  gastroDesc?: string;
  retailDesc?: string;
  audience: ModuleAudience;
  /** Si true, aparece en el Asistente Inicial de configuración */
  showInWizard?: boolean;
  /** Evalúa si el módulo está incluido en la suscripción actual */
  isAvailable: (sub: AuthSubscription | null | undefined, profile: string) => boolean;
}

const GROUP_ORDER: ModuleGroupTitle[] = [
  'Operación / Ventas',
  'Catálogo y Stock',
  'Finanzas y Facturación',
  'Clientes',
  'Analítica y Comunicaciones',
];

/**
 * BANCO ÚNICO DE MÓDULOS — Fuente única de verdad para:
 * - Asistente Inicial (BusinessSetupWizard)
 * - Configuración → Módulos visibles (settings/page.tsx)
 *
 * Cualquier módulo nuevo agregado acá aparece automáticamente en ambas pantallas.
 */
export const MODULE_BANK: BankModuleDef[] = [
  // ── Operación / Ventas ────────────────────────────────────────────────
  {
    key: 'hasPOS',
    group: 'Operación / Ventas',
    label: 'Punto de Venta (POS)',
    desc: 'Cobro rápido en mostrador y celular.',
    audience: 'BOTH',
    showInWizard: true,
    isAvailable: (s) => Boolean(s?.hasPOS),
  },
  {
    key: 'hasTables',
    group: 'Operación / Ventas',
    label: 'Mesas y Salón',
    desc: 'Mapa visual de salón, comandas, marchas a Pedidos y división de cuentas.',
    audience: 'GASTRONOMY',
    showInWizard: true,
    isAvailable: (s) => Boolean(s?.hasTables),
  },
  {
    key: 'hasEcommerce',
    group: 'Operación / Ventas',
    label: 'Tienda Online',
    desc: 'Web pública de venta de productos con carrito, retiro y envíos a domicilio.',
    audience: 'RETAIL',
    showInWizard: true,
    isAvailable: (s) => Boolean(s?.hasEcommerce),
  },
  {
    key: 'hasAppointments',
    group: 'Operación / Ventas',
    label: 'Turnos y Agenda',
    desc: 'Calendario mensual y web pública de reservas online por servicio.',
    audience: 'RETAIL',
    showInWizard: true,
    isAvailable: (s) => Boolean(s?.hasAppointments),
  },
  {
    key: 'mod:pedidos',
    group: 'Operación / Ventas',
    label: 'Pedidos',
    gastroLabel: 'Monitor de Cocina y Pedidos',
    retailLabel: 'Pedidos y Despacho',
    desc: 'Tablero de pedidos en tiempo real.',
    gastroDesc: 'Tablero de pedidos en tiempo real (requiere Carta Digital).',
    retailDesc: 'Tablero de pedidos de tu Tienda Online y POS (retiro y envíos a domicilio).',
    audience: 'BOTH',
    showInWizard: true,
    isAvailable: (s, profile) => {
      const isGastro = profile === 'GASTRONOMY' || profile === 'HYBRID';
      return isGastro ? Boolean(s?.hasMenu && s?.hasOnlineOrders) : Boolean(s?.hasOnlineOrders || s?.hasEcommerce);
    },
  },
  {
    key: 'hasRoutes',
    group: 'Operación / Ventas',
    label: 'Rutas de Reparto y Preventa',
    desc: 'Hojas de ruta, entregas de pedidos, visitas a locales con lista de precios y Google Maps.',
    audience: 'RETAIL',
    showInWizard: true,
    isAvailable: (s) => Boolean(s?.hasRoutes),
  },
  {
    key: 'mod:promociones',
    group: 'Operación / Ventas',
    label: 'Descuentos y Promociones',
    desc: 'Reglas de descuento por producto, categoría o medio de pago.',
    audience: 'BOTH',
    showInWizard: true,
    isAvailable: () => true,
  },
  {
    key: 'mod:ventas',
    group: 'Operación / Ventas',
    label: 'Historial de Ventas',
    desc: 'Listado de tickets y comprobantes emitidos (requiere POS).',
    audience: 'BOTH',
    showInWizard: false,
    isAvailable: (s) => Boolean(s?.hasPOS),
  },
  {
    key: 'hasCashRegister',
    group: 'Operación / Ventas',
    label: 'Control de Caja',
    desc: 'Apertura, cierre, arqueo y movimientos diarios.',
    audience: 'BOTH',
    showInWizard: true,
    isAvailable: (s) => Boolean(s?.hasCashRegister),
  },
  {
    key: 'hasReturns',
    group: 'Operación / Ventas',
    label: 'Devoluciones',
    desc: 'Reintegros y reposición automática de stock.',
    audience: 'BOTH',
    showInWizard: true,
    isAvailable: (s) => Boolean(s?.hasReturns),
  },

  // ── Catálogo y Stock ──────────────────────────────────────────────────
  {
    key: 'mod:inventory',
    group: 'Catálogo y Stock',
    label: 'Inventario y Categorías',
    desc: 'Stock de productos físicos, servicios, costos y categorías.',
    audience: 'BOTH',
    showInWizard: true,
    isAvailable: () => true,
  },
  {
    key: 'hasMenu',
    group: 'Catálogo y Stock',
    label: 'Carta Digital QR',
    desc: 'Catálogo público QR con fotos y códigos de mesa.',
    audience: 'GASTRONOMY',
    showInWizard: true,
    isAvailable: (s) => Boolean(s?.hasMenu),
  },
  {
    key: 'hasSuppliers',
    group: 'Catálogo y Stock',
    label: 'Proveedores y Compras',
    desc: 'Gestión de proveedores, órdenes de compra e historial.',
    audience: 'BOTH',
    showInWizard: true,
    isAvailable: (s) => Boolean(s?.hasSuppliers),
  },
  {
    key: 'hasAutoPurchases',
    group: 'Catálogo y Stock',
    label: 'Reposición Automática',
    desc: 'Sugerencias de compra cuando cae el stock mínimo.',
    audience: 'BOTH',
    showInWizard: true,
    isAvailable: (s) => Boolean(s?.hasAutoPurchases),
  },
  {
    key: 'hasExpiry',
    group: 'Catálogo y Stock',
    label: 'Vencimientos y Lotes',
    desc: 'Alertas anticipadas de productos próximos a vencer.',
    audience: 'BOTH',
    showInWizard: true,
    isAvailable: (s) => Boolean(s?.hasExpiry),
  },

  // ── Finanzas y Facturación ────────────────────────────────────────────
  {
    key: 'hasBilling',
    group: 'Finanzas y Facturación',
    label: 'Facturación ARCA / AFIP',
    desc: 'Emisión de comprobantes electrónicos y remitos.',
    audience: 'BOTH',
    showInWizard: true,
    isAvailable: (s) => Boolean(s?.hasBilling),
  },
  {
    key: 'hasPaymentGateway',
    group: 'Finanzas y Facturación',
    label: 'Billeteras y Cobros Digitales',
    desc: 'Cobros con QR, links de pago y seguimiento de transacciones.',
    audience: 'BOTH',
    showInWizard: true,
    isAvailable: (s) => Boolean(s?.hasPaymentGateway),
  },
  {
    key: 'hasCreditAccount',
    group: 'Finanzas y Facturación',
    label: 'Cuenta Corriente (Fiado)',
    desc: 'Ventas a crédito, saldos y pagos de clientes.',
    audience: 'BOTH',
    showInWizard: true,
    isAvailable: (s) => Boolean(s?.hasCreditAccount),
  },
  {
    key: 'hasQuotes',
    group: 'Finanzas y Facturación',
    label: 'Presupuestos',
    desc: 'Presupuestos en PDF/Proforma convertibles directo al POS.',
    audience: 'RETAIL',
    showInWizard: true,
    isAvailable: (s) => Boolean(s?.hasQuotes),
  },
  {
    key: 'hasExpenses',
    group: 'Finanzas y Facturación',
    label: 'Gastos Operativos',
    desc: 'Registro de egresos por categoría (alquiler, insumos).',
    audience: 'BOTH',
    showInWizard: true,
    isAvailable: (s) => Boolean(s?.hasExpenses),
  },
  {
    key: 'hasFinancialReports',
    group: 'Finanzas y Facturación',
    label: 'Reportes Financieros',
    desc: 'P&L, márgenes y flujo de caja consolidado.',
    audience: 'BOTH',
    showInWizard: true,
    isAvailable: (s) => Boolean(s?.hasFinancialReports),
  },

  // ── Clientes ──────────────────────────────────────────────────────────
  {
    key: 'hasCRM',
    group: 'Clientes',
    label: 'Clientes y Puntos (CRM)',
    desc: 'Base de clientes, historial de compras, puntos y etiquetas.',
    audience: 'BOTH',
    showInWizard: true,
    isAvailable: (s) => Boolean(s?.hasCRM),
  },
  {
    key: 'mod:abonos',
    group: 'Clientes',
    label: 'Abonos y Cuotas',
    desc: 'Planes mensuales, vencimientos y cobros (requiere CRM).',
    audience: 'RETAIL',
    showInWizard: true,
    isAvailable: (s) => Boolean(s?.hasCRM),
  },

  // ── Analítica y Comunicaciones ────────────────────────────────────────
  {
    key: 'hasStats',
    group: 'Analítica y Comunicaciones',
    label: 'Estadísticas',
    desc: 'Métricas de ventas, productos top y tendencias.',
    audience: 'BOTH',
    showInWizard: true,
    isAvailable: (s) => Boolean(s?.hasStats),
  },
  {
    key: 'hasLiveDashboard',
    group: 'Analítica y Comunicaciones',
    label: 'Panel en Vivo',
    desc: 'KPIs y actividad operativa en tiempo real.',
    audience: 'BOTH',
    showInWizard: false,
    isAvailable: (s) => Boolean(s?.hasLiveDashboard),
  },
  {
    key: 'hasWhatsapp',
    group: 'Analítica y Comunicaciones',
    label: 'WhatsApp Notificaciones',
    desc: 'Bot de pedidos, envío de remitos y avisos por WhatsApp.',
    audience: 'BOTH',
    showInWizard: false,
    isAvailable: (s) => Boolean(s?.hasWhatsapp),
  },
  {
    key: 'hasNotifications',
    group: 'Analítica y Comunicaciones',
    label: 'Alertas y Notificaciones',
    desc: 'Reglas automáticas de stock bajo y vencimientos.',
    audience: 'BOTH',
    showInWizard: false,
    isAvailable: (s) => Boolean(s?.hasNotifications),
  },
  {
    key: 'mod:employees',
    group: 'Analítica y Comunicaciones',
    label: 'Personal y Usuarios',
    desc: 'Alta de empleados, roles, PIN operativo y permisos por módulo.',
    audience: 'BOTH',
    showInWizard: false,
    isAvailable: () => true,
  },
  {
    key: 'hasHR',
    group: 'Analítica y Comunicaciones',
    label: 'Nómina y Asistencia (RRHH)',
    desc: 'Fichajes, horas extras, liquidación de sueldos e impuestos.',
    audience: 'BOTH',
    showInWizard: false,
    isAvailable: (s) => Boolean(s?.hasHR),
  },
  {
    key: 'mod:franquicias',
    group: 'Analítica y Comunicaciones',
    label: 'Franquicias / Multi-Sucursal',
    desc: 'Panel HQ comparativo (Plan Pro) o vinculación de sucursal a Casa Matriz.',
    audience: 'BOTH',
    showInWizard: true,
    isAvailable: (s) => Boolean(s && s.plan !== 'MENU_ONLY'),
  },
  {
    key: 'mod:audit',
    group: 'Analítica y Comunicaciones',
    label: 'Auditoría',
    desc: 'Registro histórico de acciones críticas del sistema.',
    audience: 'BOTH',
    showInWizard: false,
    isAvailable: () => true,
  },
];

function matchesAudience(audience: ModuleAudience, profile: string): boolean {
  if (audience === 'BOTH') return true;
  if (profile === 'HYBRID') return true;
  if (profile === 'GASTRONOMY') return audience === 'GASTRONOMY';
  return audience === 'RETAIL';
}

function resolveLabel(m: BankModuleDef, profile: string): string {
  const isGastro = profile === 'GASTRONOMY' || profile === 'HYBRID';
  if (isGastro && m.gastroLabel) return m.gastroLabel;
  if (!isGastro && m.retailLabel) return m.retailLabel;
  return m.label;
}

function resolveDesc(m: BankModuleDef, profile: string): string {
  const isGastro = profile === 'GASTRONOMY' || profile === 'HYBRID';
  if (isGastro && m.gastroDesc) return m.gastroDesc;
  if (!isGastro && m.retailDesc) return m.retailDesc;
  return m.desc;
}

export interface SettingsModuleGroup {
  title: ModuleGroupTitle;
  items: Array<{
    key: string;
    label: string;
    desc: string;
    icon: ModuleIconComponent;
    active: boolean;
  }>;
}

export function getSettingsModuleGroups(
  profile: string,
  subscription: AuthSubscription | null | undefined,
  orderMonitorIcon?: string | null,
): SettingsModuleGroup[] {
  return GROUP_ORDER.map((groupTitle) => ({
    title: groupTitle,
    items: MODULE_BANK
      .filter((m) => m.group === groupTitle && matchesAudience(m.audience, profile))
      .map((m) => ({
        key: m.key,
        label: resolveLabel(m, profile),
        desc: resolveDesc(m, profile),
        icon: getModuleIcon(m.key, orderMonitorIcon),
        active: m.isAvailable(subscription, profile),
      })),
  })).filter((g) => g.items.length > 0);
}

export function getWizardToggleableModules(
  profile: string,
  subscription: AuthSubscription | null | undefined,
): Array<{ key: string; label: string; desc: string }> {
  const seen = new Set<string>();
  return MODULE_BANK
    .filter((m) => {
      if (!m.showInWizard) return false;
      if (!matchesAudience(m.audience, profile)) return false;
      if (!m.isAvailable(subscription, profile)) return false;
      if (seen.has(m.key)) return false;
      seen.add(m.key);
      return true;
    })
    .map((m) => ({
      key: m.key,
      label: resolveLabel(m, profile),
      desc: resolveDesc(m, profile),
    }));
}
