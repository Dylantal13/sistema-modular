import type { PlanTierKey, PricingAudience } from './plan-catalog';

export interface FeatureCatalogEntry {
  id: string;
  label: string;
  /** Plan mínimo que incluye esta funcionalidad */
  minPlan: Exclude<PlanTierKey, 'CUSTOM'>;
  /** En qué pestaña de rubro aplica */
  audience: 'BOTH' | PricingAudience;
  /** Sinónimos, jerga argentina, rubros y términos relacionados */
  keywords: string[];
}

const SPANISH_STOP_WORDS = new Set([
  'el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas', 'de', 'del', 'al', 'a', 'en',
  'con', 'sin', 'por', 'para', 'sobre', 'entre', 'desde', 'hasta', 'que', 'como', 'cuando',
  'donde', 'cual', 'quien', 'si', 'no', 'ni', 'o', 'u', 'y', 'e', 'pero', 'mas', 'muy',
  'mi', 'mis', 'tu', 'tus', 'su', 'sus', 'me', 'te', 'se', 'lo', 'le', 'les', 'nos',
  'quiero', 'necesito', 'busco', 'puedo', 'puede', 'pueden', 'sirve', 'funciona', 'tiene',
  'tienen', 'trae', 'incluye', 'hay', 'hace', 'hacer', 'usar', 'tener', 'ver', 'saber',
  'negocio', 'comercio', 'local', 'sistema', 'software', 'app', 'programa', 'plan', 'planes',
  'algo', 'cosa', 'cosas', 'todo', 'todos', 'todas', 'esta', 'este', 'esto', 'eso', 'esa',
]);

export function normalizeSearchText(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Distancia de Levenshtein rápida con corte temprano para tolerar errores de tipeo */
function levenshtein(a: string, b: string, maxDist = 2): number {
  if (a === b) return 0;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > maxDist) return maxDist + 1;
  let prev = new Array<number>(lb + 1);
  let curr = new Array<number>(lb + 1);
  for (let j = 0; j <= lb; j++) prev[j] = j;
  for (let i = 1; i <= la; i++) {
    curr[0] = i;
    let rowMin = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= lb; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      const val = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      curr[j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
    [prev, curr] = [curr, prev];
  }
  return prev[lb];
}

function tokenMatchesWord(token: string, word: string): boolean {
  if (word.includes(token) || (token.length >= 4 && token.includes(word) && word.length >= 4)) {
    return true;
  }
  if (token.length >= 4 && word.length >= 4) {
    const maxDist = token.length >= 7 ? 2 : 1;
    return levenshtein(token, word, maxDist) <= maxDist;
  }
  return false;
}

export const FEATURE_CATALOG: FeatureCatalogEntry[] = [
  {
    id: 'menu-qr',
    label: 'Carta Digital QR pública',
    minPlan: 'MENU_ONLY',
    audience: 'GASTRONOMY',
    keywords: [
      'carta', 'menu', 'qr', 'digital', 'platos', 'bebidas', 'agotado', 'fotos',
      'restaurante', 'bar', 'cafe', 'cafeteria', 'pizzeria', 'heladeria', 'rotiseria', 'hamburgueseria',
    ],
  },
  {
    id: 'pos-caja',
    label: 'Punto de Venta (POS), Caja y Cobros',
    minPlan: 'BASIC',
    audience: 'BOTH',
    keywords: [
      'pos', 'punto', 'venta', 'ventas', 'cobrar', 'cobro', 'caja', 'arqueo', 'cierre', 'apertura',
      'efectivo', 'tarjeta', 'debito', 'credito', 'transferencia', 'mixto', 'mixtos', 'cuotas',
      'descuento', 'descuentos', 'recargo', 'promociones', 'promos', 'ticket', 'tickets', 'tiket',
      'impresora', 'termica', '80mm', '58mm', 'comandera', 'pdf', 'cajon', 'dinero', 'gaveta',
      'offline', 'internet', 'wifi', 'celular', 'tablet', 'android', 'iphone', 'computadora', 'pc',
      'kiosco', 'almacen', 'ferreteria', 'showroom', 'libreria', 'regaleria', 'petshop', 'veterinaria',
    ],
  },
  {
    id: 'inventario-barras-variantes',
    label: 'Inventario, Códigos de Barras y Variantes',
    minPlan: 'BASIC',
    audience: 'BOTH',
    keywords: [
      'inventario', 'stock', 'stok', 'deposito', 'productos', 'articulos', 'sku',
      'codigo', 'barras', 'ean', 'lector', 'escaner', 'scanner', 'pistola', 'etiquetas', 'gondola',
      'variantes', 'talle', 'talles', 'color', 'colores', 'ropa', 'indumentaria', 'calzado', 'zapatillas',
      'mermas', 'roturas', 'devoluciones', 'cambios', 'mayorista', 'mayoristas', 'inflacion', 'aumento', 'porcentaje',
    ],
  },
  {
    id: 'balanzas-peso',
    label: 'Balanzas y venta por peso / unidad de medida',
    minPlan: 'BASIC',
    audience: 'BOTH',
    keywords: [
      'balanza', 'balanzas', 'balansa', 'peso', 'pesar', 'kg', 'kilo', 'kilos', 'gramo', 'gramos',
      'fraccionado', 'suelto', 'unidad', 'medida', 'metro', 'metros', 'litro', 'litros', 'ml', 'cm',
      'plu', 'systel', 'kretz', 'toledo', 'verduleria', 'carniceria', 'fiambreria', 'dietetica', 'panaderia',
    ],
  },
  {
    id: 'excel-costos-listas',
    label: 'Planilla de costos y Listas de Precios (Excel / PDF)',
    minPlan: 'BASIC',
    audience: 'BOTH',
    keywords: [
      'excel', 'xlsx', 'csv', 'planilla', 'planillas', 'costos', 'costo', 'margen', 'margenes',
      'lista', 'listas', 'precios', 'exportar', 'importar', 'descargar', 'catalogo', 'pdf', 'redondeo',
    ],
  },
  {
    id: 'clientes-puntos',
    label: 'Clientes (CRM) y Puntos',
    minPlan: 'BASIC',
    audience: 'BOTH',
    keywords: [
      'clientes', 'cliente', 'crm', 'puntos', 'fidelizacion', 'historial', 'ficha', 'cumpleanos',
    ],
  },
  {
    id: 'pedidos-online',
    label: 'Pedidos Online (Retiro y Delivery)',
    minPlan: 'BASIC',
    audience: 'GASTRONOMY',
    keywords: [
      'pedidos', 'pedido', 'online', 'delivery', 'envio', 'retiro', 'takeaway', 'web', 'whatsapp',
    ],
  },
  {
    id: 'arca-facturacion',
    label: 'Facturación Electrónica ARCA / AFIP',
    minPlan: 'PLUS',
    audience: 'BOTH',
    keywords: [
      'arca', 'afip', 'factura', 'facturas', 'facturacion', 'facturar', 'facturasion', 'electronica',
      'boleta', 'boletas', 'comprobante', 'comprobantes', 'cae', 'fiscal', 'iva', 'libro',
      'monotributo', 'monotributista', 'inscripto', 'nota', 'credito', 'remito', 'remitos', 'cuit', 'qr',
    ],
  },
  {
    id: 'empleados-pin',
    label: 'Vendedores, Empleados con PIN y Nómina',
    minPlan: 'PLUS',
    audience: 'BOTH',
    keywords: [
      'empleados', 'empleado', 'vendedores', 'vendedor', 'cajeros', 'cajero', 'mozos', 'mozo',
      'camarero', 'personal', 'equipo', 'usuarios', 'pin', 'permisos', 'fichaje', 'fichar',
      'asistencia', 'horarios', 'sueldos', 'nomina', 'rrhh', 'comisiones', 'turnos',
    ],
  },
  {
    id: 'mesas-cocina-recetas',
    label: 'Mesas, Dividir Cuenta, Cocina (KDS) y Recetas',
    minPlan: 'PLUS',
    audience: 'GASTRONOMY',
    keywords: [
      'mesas', 'mesa', 'salon', 'comanda', 'comandas', 'cocina', 'kds', 'monitor', 'barra',
      'precuenta', 'dividir', 'cuenta', 'recetas', 'receta', 'escandallo', 'ingredientes', 'insumos',
      'modificadores', 'adicionales', 'extras', 'guarnicion', 'toppings', 'salsas',
    ],
  },
  {
    id: 'compras-proveedores-lotes',
    label: 'Proveedores, Compras con flete, Lotes FEFO/FIFO y Listas de Precios',
    minPlan: 'PLUS',
    audience: 'BOTH',
    keywords: [
      'proveedores', 'proveedor', 'compras', 'compra', 'orden', 'flete', 'envio', 'prorrateo',
      'lote', 'lotes', 'vencimiento', 'vencimientos', 'vence', 'caducidad', 'fifo', 'fefo', 'farmacia',
      'gastos', 'egresos', 'pagos', 'facturas', 'listas', 'lista', 'mayorista', 'minorista', 'costo', 'margen',
    ],
  },
  {
    id: 'rutas-reparto-preventa',
    label: 'Rutas de Reparto, Preventa y Optimización con Google Maps',
    minPlan: 'PRO',
    audience: 'RETAIL',
    keywords: [
      'ruta', 'rutas', 'reparto', 'repartos', 'preventa', 'preventas', 'distribuidora', 'distribucion',
      'hoja', 'recorrido', 'chofer', 'camioneta', 'delivery', 'entregas', 'maps', 'google', 'gps', 'visitas',
    ],
  },
  {
    id: 'cuenta-corriente-fiado',
    label: 'Cuenta Corriente (Fiado) y Presupuestos',
    minPlan: 'PLUS',
    audience: 'BOTH',
    keywords: [
      'cuenta', 'corriente', 'fiado', 'fiar', 'deuda', 'deudas', 'deudor', 'libreta', 'saldo', 'pagar', 'despues',
      'presupuesto', 'presupuestos', 'cotizacion', 'cotizaciones', 'multicaja', 'segunda', 'pantalla', 'visor',
    ],
  },
  {
    id: 'turnos-agenda-abonos',
    label: 'Agenda de Turnos, Reservas y Abonos',
    minPlan: 'PLUS',
    audience: 'RETAIL',
    keywords: [
      'turnos', 'turno', 'agenda', 'reservas', 'reserva', 'citas', 'cita', 'calendario', 'profesional',
      'peluqueria', 'barberia', 'estetica', 'manicura', 'unas', 'consultorio', 'medico', 'odontologo',
      'taller', 'mecanico', 'service', 'gimnasio', 'canchas', 'abonos', 'abono', 'membresia', 'cuota', 'mensual',
    ],
  },
  {
    id: 'tienda-online',
    label: 'Tienda Online (E-commerce propio)',
    minPlan: 'PRO',
    audience: 'RETAIL',
    keywords: [
      'tienda', 'online', 'ecommerce', 'web', 'pagina', 'catalogo', 'carrito', 'internet',
      'envios', 'correo', 'andreani', 'oca', 'tracking', 'seguimiento', 'vender',
    ],
  },
  {
    id: 'mercadopago-qr-point',
    label: 'Mercado Pago QR dinámico y Point',
    minPlan: 'PRO',
    audience: 'BOTH',
    keywords: [
      'mercado', 'pago', 'mercadopago', 'mp', 'point', 'posnet', 'postnet', 'billetera', 'qr', 'dinamico', 'link',
    ],
  },
  {
    id: 'whatsapp-automatico',
    label: 'WhatsApp automático y envío de comprobantes',
    minPlan: 'PRO',
    audience: 'BOTH',
    keywords: [
      'whatsapp', 'watsap', 'wasap', 'whasapp', 'wsp', 'wpp', 'mensajes', 'avisos', 'notificaciones',
      'tracking', 'automatico', 'enviar', 'factura', 'remito', 'pdf',
    ],
  },
  {
    id: 'finanzas-live-sucursales',
    label: 'Reportes Financieros (P&L), Panel en Vivo y Multi-Sucursal',
    minPlan: 'PRO',
    audience: 'BOTH',
    keywords: [
      'reportes', 'financieros', 'finanzas', 'rentabilidad', 'ganancia', 'ganancias', 'pyl', 'estadisticas',
      'vivo', 'live', 'tiempo', 'real', 'monitoreo', 'reposicion', 'automatica', 'ocr', 'alertas',
      'sucursal', 'sucursales', 'multisucursal', 'franquicia', 'franquicias', 'cadena', 'hq', 'ilimitado', 'ilimitados',
    ],
  },
];

const PLAN_RANK: Record<Exclude<PlanTierKey, 'CUSTOM'>, number> = {
  MENU_ONLY: 0,
  BASIC: 1,
  PLUS: 2,
  PRO: 3,
};

export interface SmartSearchResult {
  hasQuery: boolean;
  meaningfulTokens: string[];
  matchedEntries: FeatureCatalogEntry[];
  matchingPlanKeys: Set<PlanTierKey>;
  minRequiredPlan: Exclude<PlanTierKey, 'CUSTOM'> | null;
  /** Si la búsqueda solo matchea el otro rubro (ej. buscó "mesas" estando en Comercio) */
  suggestedOtherAudience: PricingAudience | null;
}

export function runSmartFeatureSearch(
  rawQuery: string,
  audience: PricingAudience,
): SmartSearchResult {
  const normalized = normalizeSearchText(rawQuery);
  if (!normalized) {
    return {
      hasQuery: false,
      meaningfulTokens: [],
      matchedEntries: [],
      matchingPlanKeys: new Set(),
      minRequiredPlan: null,
      suggestedOtherAudience: null,
    };
  }

  const allTokens = normalized.split(' ').filter(Boolean);
  const filtered = allTokens.filter((t) => t.length >= 2 && !SPANISH_STOP_WORDS.has(t));
  const meaningfulTokens = filtered.length > 0 ? filtered : allTokens.filter((t) => t.length >= 2);

  if (meaningfulTokens.length === 0) {
    return {
      hasQuery: false,
      meaningfulTokens: [],
      matchedEntries: [],
      matchingPlanKeys: new Set(),
      minRequiredPlan: null,
      suggestedOtherAudience: null,
    };
  }

  const scoreEntry = (entry: FeatureCatalogEntry): number => {
    const words = [
      ...normalizeSearchText(entry.label).split(' '),
      ...entry.keywords.flatMap((k) => normalizeSearchText(k).split(' ')),
    ];
    let hits = 0;
    for (const tok of meaningfulTokens) {
      if (words.some((w) => tokenMatchesWord(tok, w))) {
        hits += 1;
      }
    }
    return hits;
  };

  // Primero evaluamos en el rubro actual (BOTH + audience)
  const inAudience = FEATURE_CATALOG.filter((e) => e.audience === 'BOTH' || e.audience === audience);
  const exactInAudience = inAudience.filter((e) => scoreEntry(e) === meaningfulTokens.length);
  const partialInAudience =
    exactInAudience.length > 0
      ? exactInAudience
      : inAudience
          .map((e) => ({ entry: e, score: scoreEntry(e) }))
          .filter((x) => x.score > 0 && x.score >= Math.ceil(meaningfulTokens.length * 0.6))
          .sort((a, b) => b.score - a.score)
          .map((x) => x.entry);

  let suggestedOtherAudience: PricingAudience | null = null;
  if (partialInAudience.length === 0) {
    const otherAudience: PricingAudience = audience === 'GASTRONOMY' ? 'RETAIL' : 'GASTRONOMY';
    const inOther = FEATURE_CATALOG.filter((e) => e.audience === otherAudience);
    const otherMatch = inOther.some((e) => scoreEntry(e) > 0);
    if (otherMatch) suggestedOtherAudience = otherAudience;
  }

  const matchedEntries = partialInAudience;
  if (matchedEntries.length === 0) {
    return {
      hasQuery: true,
      meaningfulTokens,
      matchedEntries: [],
      matchingPlanKeys: new Set(),
      minRequiredPlan: null,
      suggestedOtherAudience,
    };
  }

  // Plan mínimo entre las coincidencias
  const sortedByRank = [...matchedEntries].sort((a, b) => PLAN_RANK[a.minPlan] - PLAN_RANK[b.minPlan]);
  const minRequiredPlan = sortedByRank[0].minPlan;
  const minRank = PLAN_RANK[minRequiredPlan];

  const matchingPlanKeys = new Set<PlanTierKey>();
  (['MENU_ONLY', 'BASIC', 'PLUS', 'PRO'] as const).forEach((k) => {
    if (audience === 'RETAIL' && k === 'MENU_ONLY') return;
    if (PLAN_RANK[k] >= minRank) {
      matchingPlanKeys.add(k);
    }
  });

  return {
    hasQuery: true,
    meaningfulTokens,
    matchedEntries,
    matchingPlanKeys,
    minRequiredPlan,
    suggestedOtherAudience,
  };
}
