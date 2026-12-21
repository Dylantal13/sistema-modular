import bcrypt from 'bcryptjs';
import { prisma } from '../lib/prisma';
import { PLAN_CATALOG, type PlanTierKey } from '../lib/plan-catalog';

interface DemoProduct {
  name: string;
  category: string;
  price: number;
  costPrice: number;
  stock: number;
  minStock?: number;
  sku?: string;
  isService?: boolean;
  durationMin?: number;
  description?: string;
}

interface DemoMenuDish {
  name: string;
  category: string;
  price: number;
  description: string;
  featured?: boolean;
  menuTags?: string[];
}

interface DemoSpec {
  rubro: string;
  name: string;
  slug: string;
  email: string;
  phone: string;
  address: string;
  tier: PlanTierKey;
  businessProfile: 'RETAIL' | 'GASTRONOMY' | 'SERVICES' | 'HYBRID';
  posCatalogSource?: 'INVENTORY' | 'MENU' | 'BOTH';
  posTurnEnabled?: boolean;
  orderMonitorIcon?: 'chef' | 'package' | 'clipboard' | 'bell' | 'truck' | 'bag';
  operatesWithTables?: boolean;
  deliveryModes?: string[];
  menuSubtitle?: string;
  /** Módulos del plan ocultos en este rubro para mantener la interfaz enfocada sin mostrar candados falsos */
  disabledModules: string[];
  products: DemoProduct[];
  menuDishes?: DemoMenuDish[];
  clients?: { name: string; phone: string; email?: string; document?: string }[];
  abonos?: { clientIdx: number; name: string; amount: number; billingDay: number; dueOffsetDays: number }[];
  promo?: { name: string; type: 'PERCENTAGE' | 'FIXED'; value: number; description: string };
}

export const DEMO_PASSWORD = 'Demo1234!';
export const DEMO_PIN = '1234';

const DEMOS: DemoSpec[] = [
  {
    rubro: 'Panadería y Confitería',
    name: 'Panadería La Espiga',
    slug: 'demo-panaderia',
    email: 'demo@panaderia.com',
    phone: '+54 9 11 4521-1001',
    address: 'Av. Rivadavia 4820, CABA',
    tier: 'PLUS',
    businessProfile: 'HYBRID',
    posCatalogSource: 'BOTH',
    posTurnEnabled: true,
    orderMonitorIcon: 'chef',
    operatesWithTables: true,
    deliveryModes: ['TABLE', 'TAKEAWAY', 'DELIVERY'],
    menuSubtitle: 'Pan artesanal, facturas recién horneadas y cafetería de especialidad',
    disabledModules: ['hasAppointments', 'mod:abonos', 'hasQuotes', 'hasCreditAccount', 'hasFranchise'],
    products: [
      { name: 'Pan Flauta x Kg', category: 'Panadería', price: 2800, costPrice: 1100, stock: 45, minStock: 10, sku: 'PAN-01' },
      { name: 'Pan de Campo Masa Madre', category: 'Panadería', price: 4200, costPrice: 1650, stock: 18, minStock: 5, sku: 'PAN-02' },
      { name: 'Docena de Facturas Surtidas', category: 'Facturas', price: 7200, costPrice: 2800, stock: 30, minStock: 8, sku: 'FAC-01' },
      { name: 'Medialunas de Manteca x6', category: 'Facturas', price: 3900, costPrice: 1500, stock: 40, minStock: 10, sku: 'FAC-02' },
      { name: 'Tarta de Ricota (Porción)', category: 'Pastelería', price: 4500, costPrice: 1800, stock: 12, minStock: 4, sku: 'PAS-01' },
      { name: 'Chocotorta Entera (1.5kg)', category: 'Pastelería', price: 26500, costPrice: 11000, stock: 5, minStock: 2, sku: 'PAS-02' },
      { name: 'Sándwiches de Miga Jamón y Queso x12', category: 'Salados', price: 16800, costPrice: 7400, stock: 14, minStock: 4, sku: 'SAL-01' },
      { name: 'Chipá Calentito x 250g', category: 'Salados', price: 4600, costPrice: 1900, stock: 22, minStock: 6, sku: 'SAL-02' },
      { name: 'Café con Leche + 2 Medialunas', category: 'Cafetería', price: 5200, costPrice: 1800, stock: 99, minStock: 10, sku: 'CAF-01', isService: true },
    ],
    menuDishes: [
      { name: 'Desayuno Clásico (Café + 3 Medialunas)', category: 'Desayunos y Meriendas', price: 5900, description: 'Café de especialidad con leche + 3 medialunas de manteca recién salidas del horno.', featured: true, menuTags: ['Destacado'] },
      { name: 'Docena de Facturas Artesanales', category: 'Facturas', price: 7200, description: 'Surtido de medialunas, vigilantes, cañoncitos de dulce de leche y bolas de fraile.', featured: true },
      { name: 'Tostado de Miga Jamón y Queso', category: 'Salados', price: 6500, description: 'Pan de miga triple tostado en manteca con jamón cocido natural y queso tybo.' },
      { name: 'Porción de Lemon Pie', category: 'Pastelería', price: 4800, description: 'Base crocante, crema de limón casera y merengue italiano flambeado.', menuTags: ['Veggie'] },
    ],
    clients: [
      { name: 'Café del Centro (Mayorista)', phone: '5491155001101', email: 'compras@cafedelcentro.com' },
      { name: 'María Laura Gómez', phone: '5491155001102', email: 'mlgomez@gmail.com' },
    ],
    promo: { name: 'Promo Merienda 15% OFF', type: 'PERCENTAGE', value: 15, description: '15% de descuento llevando facturas o pastelería' },
  },
  {
    rubro: 'Comercio y Servicios',
    name: 'Comercio & Servicios Demo',
    slug: 'demo-ferreteria',
    email: 'demo@ferreteria.com',
    phone: '+54 9 11 4521-1002',
    address: 'Av. San Martín 2140, Vicente López',
    tier: 'PRO',
    businessProfile: 'RETAIL',
    posCatalogSource: 'INVENTORY',
    orderMonitorIcon: 'package',
    disabledModules: ['hasTables', 'hasMenu'],
    products: [
      { name: 'Taladro Percutor 650W 13mm', category: 'Herramientas Eléctricas', price: 89500, costPrice: 58000, stock: 8, minStock: 2, sku: 'HER-001' },
      { name: 'Amoladora Angular 115mm 850W', category: 'Herramientas Eléctricas', price: 76000, costPrice: 49000, stock: 6, minStock: 2, sku: 'HER-002' },
      { name: 'Juego Destornilladores x6 Imanados', category: 'Herramientas Manuales', price: 14500, costPrice: 8200, stock: 25, minStock: 5, sku: 'MAN-001' },
      { name: 'Cinta Métrica 5mts Reforzada', category: 'Herramientas Manuales', price: 6800, costPrice: 3600, stock: 34, minStock: 8, sku: 'MAN-002' },
      { name: 'Tornillo Autoperforante T2 x100u', category: 'Bulonería', price: 4200, costPrice: 2100, stock: 120, minStock: 25, sku: 'BUL-001' },
      { name: 'Tarugos Fischer 8mm + Tornillo x50', category: 'Bulonería', price: 5900, costPrice: 3100, stock: 85, minStock: 20, sku: 'BUL-002' },
      { name: 'Cable Unipolar 2.5mm Normalizado (x Metro)', category: 'Electricidad', price: 1150, costPrice: 680, stock: 400, minStock: 80, sku: 'ELE-001' },
      { name: 'Llave Térmica Bipolar 25A', category: 'Electricidad', price: 11900, costPrice: 7100, stock: 22, minStock: 6, sku: 'ELE-002' },
      { name: 'Látex Interior Blanco Mate 20L', category: 'Pinturería', price: 68500, costPrice: 45000, stock: 14, minStock: 4, sku: 'PIN-001' },
      { name: 'Rodillo Lana 22cm Antigota', category: 'Pinturería', price: 7900, costPrice: 4200, stock: 30, minStock: 8, sku: 'PIN-002' },
    ],
    clients: [
      { name: 'Constructora Norte SRL', phone: '5491155002201', email: 'obras@constructoranorte.com', document: '30-71458962-3' },
      { name: 'Carlos Méndez (Electricista)', phone: '5491155002202', document: '20-31456789-4' },
    ],
    promo: { name: '10% Efectivo Gremio', type: 'PERCENTAGE', value: 10, description: 'Descuento para instaladores y gremio en efectivo' },
  },
  {
    rubro: 'Almacén / Despensa',
    name: 'Almacén Don Pepe',
    slug: 'demo-almacen',
    email: 'demo@almacen.com',
    phone: '+54 9 11 4521-1003',
    address: 'Calle Mitre 845, Quilmes',
    tier: 'PLUS',
    businessProfile: 'RETAIL',
    posCatalogSource: 'INVENTORY',
    orderMonitorIcon: 'package',
    disabledModules: ['hasTables', 'hasMenu', 'mod:pedidos', 'hasAppointments', 'mod:abonos', 'hasQuotes', 'hasFranchise'],
    products: [
      { name: 'Yerba Mate Suave 1Kg', category: 'Almacén', price: 4850, costPrice: 3400, stock: 42, minStock: 10, sku: 'ALM-01' },
      { name: 'Aceite Girasol 1.5L', category: 'Almacén', price: 3600, costPrice: 2550, stock: 28, minStock: 8, sku: 'ALM-02' },
      { name: 'Fideos Tallarines 500g', category: 'Almacén', price: 1450, costPrice: 920, stock: 65, minStock: 15, sku: 'ALM-03' },
      { name: 'Arroz Largo Fino 1Kg', category: 'Almacén', price: 2350, costPrice: 1600, stock: 38, minStock: 10, sku: 'ALM-04' },
      { name: 'Leche Entera Larga Vida 1L', category: 'Lácteos', price: 1650, costPrice: 1180, stock: 54, minStock: 12, sku: 'LAC-01' },
      { name: 'Queso Cremoso x Kg', category: 'Fiambrería', price: 9800, costPrice: 6900, stock: 16, minStock: 4, sku: 'FIA-01' },
      { name: 'Jamón Cocido Natural x 200g', category: 'Fiambrería', price: 3200, costPrice: 2100, stock: 25, minStock: 6, sku: 'FIA-02' },
      { name: 'Gaseosa Cola 2.25L', category: 'Bebidas', price: 3400, costPrice: 2350, stock: 48, minStock: 12, sku: 'BEB-01' },
      { name: 'Agua Mineral 2L', category: 'Bebidas', price: 1400, costPrice: 850, stock: 60, minStock: 15, sku: 'BEB-02' },
    ],
    clients: [
      { name: 'Familia Rodríguez (Libreta)', phone: '5491155003301' },
      { name: 'Marta Fernández', phone: '5491155003302' },
    ],
    promo: { name: 'Combo Desayuno -$800', type: 'FIXED', value: 800, description: 'Descuento fijo en compras mayores a $10.000' },
  },
  {
    rubro: 'Supermercado / Autoservicio',
    name: 'Autoservicio del Parque',
    slug: 'demo-supermercado',
    email: 'demo@supermercado.com',
    phone: '+54 9 11 4521-1004',
    address: 'Av. Belgrano 3200, Avellaneda',
    tier: 'PRO',
    businessProfile: 'RETAIL',
    posCatalogSource: 'INVENTORY',
    orderMonitorIcon: 'package',
    disabledModules: ['hasTables', 'hasMenu', 'mod:pedidos', 'hasAppointments', 'mod:abonos', 'hasQuotes', 'hasFranchise'],
    products: [
      { name: 'Azúcar Común Tipo A 1Kg', category: 'Almacén', price: 1390, costPrice: 960, stock: 180, minStock: 40, sku: 'SUP-001' },
      { name: 'Harina 0000 1Kg', category: 'Almacén', price: 1250, costPrice: 820, stock: 140, minStock: 30, sku: 'SUP-002' },
      { name: 'Detergente Concentrado 750ml', category: 'Limpieza', price: 2950, costPrice: 1950, stock: 95, minStock: 20, sku: 'LIM-001' },
      { name: 'Jabón Líquido Ropa 3L', category: 'Limpieza', price: 8900, costPrice: 6100, stock: 55, minStock: 15, sku: 'LIM-002' },
      { name: 'Papel Higiénico x4 Doble Hoja', category: 'Limpieza', price: 3200, costPrice: 2150, stock: 110, minStock: 25, sku: 'LIM-003' },
      { name: 'Shampoo Familiar 400ml', category: 'Perfumería', price: 4700, costPrice: 3100, stock: 64, minStock: 12, sku: 'PER-001' },
      { name: 'Cerveza Rubia Lata 473ml Pack x6', category: 'Bebidas', price: 11400, costPrice: 8200, stock: 70, minStock: 15, sku: 'BEB-001' },
      { name: 'Vino Malbec 750ml', category: 'Bebidas', price: 6900, costPrice: 4600, stock: 45, minStock: 10, sku: 'BEB-002' },
      { name: 'Hamburguesas Congeladas x4', category: 'Congelados', price: 5400, costPrice: 3750, stock: 38, minStock: 10, sku: 'CON-001' },
    ],
    clients: [
      { name: 'Comedor Escolar N°14', phone: '5491155004401', document: '30-99912345-1' },
    ],
    promo: { name: 'Miércoles de Super 15%', type: 'PERCENTAGE', value: 15, description: '15% OFF abonando con transferencia o efectivo' },
  },
  {
    rubro: 'Cotillón y Repostería',
    name: 'Cotillón Fiesta Total',
    slug: 'demo-cotillon',
    email: 'demo@cotillon.com',
    phone: '+54 9 11 4521-1005',
    address: 'Lavalle 2450, Once, CABA',
    tier: 'PLUS',
    businessProfile: 'RETAIL',
    posCatalogSource: 'INVENTORY',
    orderMonitorIcon: 'bag',
    disabledModules: ['hasTables', 'hasMenu', 'mod:pedidos', 'hasAppointments', 'mod:abonos', 'hasExpiry', 'hasCreditAccount', 'hasFranchise'],
    products: [
      { name: 'Globo Metalizado Número 80cm', category: 'Globos', price: 3500, costPrice: 1400, stock: 120, minStock: 25, sku: 'GLO-01' },
      { name: 'Bolsa Globos Látex Perlados x50', category: 'Globos', price: 6900, costPrice: 3200, stock: 65, minStock: 15, sku: 'GLO-02' },
      { name: 'Kit Deco Cumpleaños Temático Completo', category: 'Decoración', price: 19500, costPrice: 9200, stock: 24, minStock: 6, sku: 'DEC-01' },
      { name: 'Guirnalda Feliz Cumpleaños Dorada', category: 'Decoración', price: 4200, costPrice: 1800, stock: 50, minStock: 10, sku: 'DEC-02' },
      { name: 'Vela Bengalas Chispas x4', category: 'Velas', price: 2400, costPrice: 950, stock: 150, minStock: 30, sku: 'VEL-01' },
      { name: 'Chocolate Cobertura Semiamargo 1Kg', category: 'Repostería', price: 12800, costPrice: 8100, stock: 30, minStock: 8, sku: 'REP-01' },
      { name: 'Pasta Ballina para Cubrir Tortas 500g', category: 'Repostería', price: 5200, costPrice: 3100, stock: 45, minStock: 10, sku: 'REP-02' },
      { name: 'Platos + Vasos + Servilletas Pack x20', category: 'Descartables', price: 8400, costPrice: 4100, stock: 70, minStock: 15, sku: 'DES-01' },
      { name: 'Combo Carnaval Carioca 50 Personas', category: 'Carioca', price: 65000, costPrice: 36000, stock: 10, minStock: 3, sku: 'CAR-01' },
    ],
    clients: [
      { name: 'Salón de Eventos Arcoíris', phone: '5491155005501', email: 'eventos@arcoiris.com' },
      { name: 'Sofía Pastelera', phone: '5491155005502' },
    ],
    promo: { name: 'Combo Cumpleaños 10% OFF', type: 'PERCENTAGE', value: 10, description: '10% en compras para eventos y cumpleaños' },
  },
  {
    rubro: 'Corralón / Materiales de Construcción',
    name: 'Corralón San Martín',
    slug: 'demo-corralon',
    email: 'demo@corralon.com',
    phone: '+54 9 11 4521-1006',
    address: 'Ruta 8 Km 24, San Martín',
    tier: 'PRO',
    businessProfile: 'RETAIL',
    posCatalogSource: 'INVENTORY',
    orderMonitorIcon: 'truck',
    disabledModules: ['hasTables', 'hasMenu', 'mod:pedidos', 'hasAppointments', 'mod:abonos', 'hasExpiry', 'hasFranchise'],
    products: [
      { name: 'Cemento Portland Bolsa 50Kg', category: 'Áridos y Cemento', price: 11800, costPrice: 8900, stock: 320, minStock: 60, sku: 'CEM-01' },
      { name: 'Cal Hidratada Bolsa 25Kg', category: 'Áridos y Cemento', price: 6400, costPrice: 4600, stock: 210, minStock: 40, sku: 'CEM-02' },
      { name: 'Arena Fina Bolsón 1m³', category: 'Áridos y Cemento', price: 42000, costPrice: 28500, stock: 45, minStock: 10, sku: 'ARI-01' },
      { name: 'Piedra Partida 6-20 Bolsón 1m³', category: 'Áridos y Cemento', price: 54000, costPrice: 37000, stock: 35, minStock: 8, sku: 'ARI-02' },
      { name: 'Ladrillo Hueco 12x18x33 (x Unidad)', category: 'Ladrillos', price: 580, costPrice: 390, stock: 4500, minStock: 800, sku: 'LAD-01' },
      { name: 'Hierro Nervado 8mm Barra 12m', category: 'Hierros', price: 13500, costPrice: 9800, stock: 160, minStock: 30, sku: 'HIE-01' },
      { name: 'Hierro Nervado 10mm Barra 12m', category: 'Hierros', price: 20800, costPrice: 15200, stock: 120, minStock: 25, sku: 'HIE-02' },
      { name: 'Pegamento Porcellanato 30Kg', category: 'Adhesivos', price: 16900, costPrice: 11800, stock: 90, minStock: 20, sku: 'ADH-01' },
      { name: 'Flete / Descarga con Hidrogrúa', category: 'Logística', price: 35000, costPrice: 12000, stock: 0, isService: true, sku: 'SRV-FLE' },
    ],
    clients: [
      { name: 'Arq. Esteban Morales (Obra Pilar)', phone: '5491155006601', document: '20-28901234-5' },
      { name: 'Maestro Mayor Raúl Paredes', phone: '5491155006602', document: '20-24123456-2' },
    ],
    promo: { name: 'Acopio Obra 8% OFF', type: 'PERCENTAGE', value: 8, description: 'Descuento por pago contado en acopio de materiales' },
  },
  {
    rubro: 'Hamburguesería / Resto-Bar (Carta QR + Cocina)',
    name: 'Smash & Birra Bar',
    slug: 'demo-restobar',
    email: 'demo@restobar.com',
    phone: '+54 9 11 4521-1007',
    address: 'Gorriti 4910, Palermo, CABA',
    tier: 'PRO',
    businessProfile: 'GASTRONOMY',
    posCatalogSource: 'MENU',
    posTurnEnabled: true,
    orderMonitorIcon: 'chef',
    operatesWithTables: true,
    deliveryModes: ['TABLE', 'TAKEAWAY', 'DELIVERY'],
    menuSubtitle: 'Burgers smash en pan de papa, papas con cheddar y birra artesanal tirada',
    disabledModules: ['mod:inventory', 'hasAppointments', 'mod:abonos', 'hasQuotes', 'hasCreditAccount', 'hasExpiry', 'hasFranchise'],
    products: [
      { name: 'Doble Smash Cheddar + Papas', category: 'Burgers', price: 12900, costPrice: 4800, stock: 0, isService: true, sku: 'BUR-01' },
      { name: 'Triple Bacon Crispy + Papas', category: 'Burgers', price: 15400, costPrice: 5900, stock: 0, isService: true, sku: 'BUR-02' },
      { name: 'Pinta IPA Artesanal', category: 'Bebidas', price: 5200, costPrice: 1700, stock: 120, minStock: 20, sku: 'BIR-01' },
      { name: 'Papas con Cheddar y Bacon', category: 'Entradas', price: 8900, costPrice: 2900, stock: 0, isService: true, sku: 'ENT-01' },
    ],
    menuDishes: [
      { name: 'Doble Smash Cheddar', category: 'Hamburguesas', price: 12900, description: 'Doble medallón 110g smasheado, cuádruple cheddar fundido, cebolla caramelizada y salsa secreta en pan de papa. Incluye papas.', featured: true, menuTags: ['Destacado'] },
      { name: 'Triple Bacon Crispy', category: 'Hamburguesas', price: 15400, description: 'Triple carne, panceta ahumada crocante, cheddar y barbacoa casera. Con papas fritas.', featured: true, menuTags: ['Destacado'] },
      { name: 'Not-Burger Veggie Crispy', category: 'Hamburguesas', price: 12200, description: 'Medallón vegetal, palta, tomate, rúcula y alioli de ajo asado.', menuTags: ['Veggie'] },
      { name: 'Papas con Cheddar, Bacon y Verdeo', category: 'Para Picar', price: 8900, description: 'Porción abundante de papas bastón bien crocantes para compartir.' },
      { name: 'Pinta IPA Artesanal (500ml)', category: 'Birras y Bebidas', price: 5200, description: 'Cerveza artesanal tirada bien fría, notas cítricas y amargor equilibrado.' },
      { name: 'Volcán de Chocolate con Helado', category: 'Postres', price: 6800, description: 'Tibia por fuera, centro fundido de chocolate semi-amargo con bocha de americana.' },
    ],
    promo: { name: 'Happy Hour 20% en Birras', type: 'PERCENTAGE', value: 20, description: 'Todos los días de 18 a 20hs' },
  },
  {
    rubro: 'Gimnasio / Centro de Entrenamiento',
    name: 'Iron Fit Gym',
    slug: 'demo-gimnasio',
    email: 'demo@gimnasio.com',
    phone: '+54 9 11 4521-1008',
    address: 'Av. Cabildo 2890, Belgrano, CABA',
    tier: 'PRO',
    businessProfile: 'SERVICES',
    posCatalogSource: 'INVENTORY',
    orderMonitorIcon: 'clipboard',
    disabledModules: ['hasTables', 'hasMenu', 'mod:pedidos', 'hasExpiry', 'hasQuotes', 'hasCreditAccount', 'hasFranchise'],
    products: [
      { name: 'Pase Diario Invitado', category: 'Pases', price: 6500, costPrice: 0, stock: 0, isService: true, sku: 'GYM-DIA' },
      { name: 'Evaluación Antropométrica + Rutina', category: 'Servicios', price: 18000, costPrice: 0, stock: 0, isService: true, durationMin: 45, sku: 'GYM-EVA' },
      { name: 'Proteína Whey 1Kg', category: 'Suplementos', price: 38500, costPrice: 26000, stock: 18, minStock: 4, sku: 'SUP-PRO' },
      { name: 'Creatina Monohidrato 300g', category: 'Suplementos', price: 24900, costPrice: 16500, stock: 22, minStock: 5, sku: 'SUP-CRE' },
      { name: 'Agua Deportiva 500ml', category: 'Bebidas', price: 1800, costPrice: 900, stock: 60, minStock: 15, sku: 'BEB-AGU' },
    ],
    clients: [
      { name: 'Lucas Benítez', phone: '5491155008801', email: 'lucas.benitez@gmail.com' },
      { name: 'Valentina Sosa', phone: '5491155008802', email: 'valen.sosa@gmail.com' },
      { name: 'Matías Pereyra', phone: '5491155008803', email: 'mpereyra@gmail.com' },
      { name: 'Camila Duarte', phone: '5491155008804', email: 'cami.duarte@gmail.com' },
    ],
    abonos: [
      { clientIdx: 0, name: 'Pase Libre Musculación + Funcional', amount: 34000, billingDay: 10, dueOffsetDays: 14 },
      { clientIdx: 1, name: 'Plan 3 Veces por Semana', amount: 26000, billingDay: 15, dueOffsetDays: 3 },
      { clientIdx: 2, name: 'Pase Libre Musculación', amount: 34000, billingDay: 5, dueOffsetDays: -4 },
      { clientIdx: 3, name: 'Entrenamiento Personalizado 2x', amount: 52000, billingDay: 1, dueOffsetDays: -2 },
    ],
  },
  {
    rubro: 'Peluquería / Barbería / Estética',
    name: 'Barbería & Studio Sur',
    slug: 'demo-barberia',
    email: 'demo@barberia.com',
    phone: '+54 9 11 4521-1009',
    address: 'Av. Meeks 412, Lomas de Zamora',
    tier: 'PLUS',
    businessProfile: 'SERVICES',
    posCatalogSource: 'INVENTORY',
    orderMonitorIcon: 'clipboard',
    disabledModules: ['hasTables', 'hasMenu', 'mod:pedidos', 'hasExpiry', 'mod:abonos', 'hasQuotes', 'hasCreditAccount', 'hasSuppliers', 'hasFranchise'],
    products: [
      { name: 'Corte Clásico / Fade', category: 'Cortes', price: 12000, costPrice: 0, stock: 0, isService: true, durationMin: 30, sku: 'BAR-01' },
      { name: 'Corte + Perfilado de Barba', category: 'Cortes', price: 17500, costPrice: 0, stock: 0, isService: true, durationMin: 50, sku: 'BAR-02' },
      { name: 'Perfilado de Barba con Toalla Caliente', category: 'Barba', price: 8500, costPrice: 0, stock: 0, isService: true, durationMin: 25, sku: 'BAR-03' },
      { name: 'Coloración / Reflejos', category: 'Color', price: 32000, costPrice: 6500, stock: 0, isService: true, durationMin: 90, sku: 'BAR-04' },
      { name: 'Cera Mate Modeladora 100g', category: 'Productos', price: 9800, costPrice: 4900, stock: 16, minStock: 4, sku: 'PRD-01' },
      { name: 'Aceite para Barba 30ml', category: 'Productos', price: 11200, costPrice: 5500, stock: 12, minStock: 3, sku: 'PRD-02' },
    ],
    clients: [
      { name: 'Tomás Aguirre', phone: '5491155009901' },
      { name: 'Nicolás Roldán', phone: '5491155009902' },
      { name: 'Julián Castro', phone: '5491155009903' },
    ],
  },
  {
    rubro: 'Kiosco / Drugstore 24hs',
    name: 'Kiosco Punto 24',
    slug: 'demo-kiosco',
    email: 'demo@kiosco.com',
    phone: '+54 9 11 4521-1010',
    address: 'Av. Corrientes 1850, CABA',
    tier: 'BASIC',
    businessProfile: 'RETAIL',
    posCatalogSource: 'INVENTORY',
    orderMonitorIcon: 'bag',
    disabledModules: ['hasTables', 'hasMenu', 'mod:pedidos', 'hasAppointments', 'mod:abonos', 'hasFranchise'],
    products: [
      { name: 'Alfajor Triple Chocolate', category: 'Golosinas', price: 1600, costPrice: 950, stock: 85, minStock: 20, sku: 'KIO-01' },
      { name: 'Chocolate con Leche 100g', category: 'Golosinas', price: 3200, costPrice: 1950, stock: 40, minStock: 10, sku: 'KIO-02' },
      { name: 'Papas Fritas Tubo 140g', category: 'Snacks', price: 4500, costPrice: 2800, stock: 32, minStock: 8, sku: 'KIO-03' },
      { name: 'Gaseosa Lata 354ml', category: 'Bebidas Frías', price: 1900, costPrice: 1150, stock: 96, minStock: 24, sku: 'KIO-04' },
      { name: 'Energizante Lata 473ml', category: 'Bebidas Frías', price: 2900, costPrice: 1850, stock: 60, minStock: 15, sku: 'KIO-05' },
      { name: 'Agua Saborizada 500ml', category: 'Bebidas Frías', price: 1700, costPrice: 1020, stock: 54, minStock: 12, sku: 'KIO-06' },
      { name: 'Encendedor Descartable', category: 'Varios', price: 1500, costPrice: 750, stock: 45, minStock: 10, sku: 'KIO-07' },
    ],
    promo: { name: '2x1 Alfajores Seleccionados', type: 'PERCENTAGE', value: 25, description: 'Descuento llevando 2 o más golosinas' },
  },
  {
    rubro: 'Veterinaria / Pet Shop',
    name: 'Huellitas Pet Shop & Vet',
    slug: 'demo-petshop',
    email: 'demo@petshop.com',
    phone: '+54 9 11 4521-1011',
    address: 'Av. Maipú 1520, Olivos',
    tier: 'PLUS',
    businessProfile: 'HYBRID',
    posCatalogSource: 'INVENTORY',
    orderMonitorIcon: 'clipboard',
    disabledModules: ['hasTables', 'hasMenu', 'mod:pedidos', 'mod:abonos', 'hasQuotes', 'hasFranchise'],
    products: [
      { name: 'Alimento Perro Adulto Premium 15Kg', category: 'Alimentos Perros', price: 54500, costPrice: 38000, stock: 18, minStock: 5, sku: 'PET-01' },
      { name: 'Alimento Gato Castrado 7.5Kg', category: 'Alimentos Gatos', price: 42900, costPrice: 29500, stock: 14, minStock: 4, sku: 'PET-02' },
      { name: 'Piedras Sanitarias x 4Kg', category: 'Higiene', price: 5600, costPrice: 3200, stock: 35, minStock: 10, sku: 'PET-03' },
      { name: 'Pipeta Antipulgas 10-20Kg', category: 'Farmacia Vet', price: 11800, costPrice: 7400, stock: 26, minStock: 6, sku: 'PET-04' },
      { name: 'Pretal + Correa Reforzada', category: 'Accesorios', price: 16500, costPrice: 8900, stock: 15, minStock: 4, sku: 'PET-05' },
      { name: 'Baño y Peluquería Canina (Mediano)', category: 'Servicios', price: 24000, costPrice: 3500, stock: 0, isService: true, durationMin: 60, sku: 'SRV-BAN' },
      { name: 'Consulta Veterinaria Clínica', category: 'Servicios', price: 19500, costPrice: 0, stock: 0, isService: true, durationMin: 30, sku: 'SRV-VET' },
    ],
    clients: [
      { name: 'Florencia Paz (Perro: Rocky)', phone: '5491155011101' },
      { name: 'Diego Silva (Gata: Luna)', phone: '5491155011102' },
    ],
  },
  {
    rubro: 'Indumentaria / Tienda de Ropa',
    name: 'Norte Indumentaria',
    slug: 'demo-indumentaria',
    email: 'demo@indumentaria.com',
    phone: '+54 9 11 4521-1012',
    address: 'Peatonal Córdoba 1340, Rosario',
    tier: 'PLUS',
    businessProfile: 'RETAIL',
    posCatalogSource: 'INVENTORY',
    orderMonitorIcon: 'bag',
    disabledModules: ['hasTables', 'hasMenu', 'mod:pedidos', 'hasAppointments', 'mod:abonos', 'hasExpiry', 'hasQuotes', 'hasCreditAccount', 'hasFranchise'],
    products: [
      { name: 'Remera Oversize Algodón Peinado', category: 'Remeras', price: 22900, costPrice: 10500, stock: 42, minStock: 8, sku: 'IND-01' },
      { name: 'Jean Mom Fit Azul Clásico', category: 'Pantalones', price: 54900, costPrice: 27000, stock: 24, minStock: 6, sku: 'IND-02' },
      { name: 'Buzo Hoodie Frisa Pesada', category: 'Abrigos', price: 48500, costPrice: 23500, stock: 19, minStock: 5, sku: 'IND-03' },
      { name: 'Campera Puffer Impermeable', category: 'Abrigos', price: 89900, costPrice: 46000, stock: 10, minStock: 3, sku: 'IND-04' },
      { name: 'Zapatillas Urbanas Cuero Eco', category: 'Calzado', price: 76000, costPrice: 39000, stock: 14, minStock: 4, sku: 'IND-05' },
      { name: 'Medias Deportivas Pack x3', category: 'Accesorios', price: 8900, costPrice: 3800, stock: 55, minStock: 12, sku: 'IND-06' },
    ],
    clients: [
      { name: 'Julieta Navarro', phone: '5491155012201', email: 'juli.navarro@gmail.com' },
      { name: 'Agustín Herrera', phone: '5491155012202' },
    ],
    promo: { name: '20% OFF Efectivo / Transferencia', type: 'PERCENTAGE', value: 20, description: 'Descuento por pago contado en toda la tienda' },
  },
];

export interface DemoAccountResult {
  rubro: string;
  name: string;
  slug: string;
  email: string;
  password: string;
  pin: string;
  status: 'created' | 'already_exists';
}

export async function seedVerticalDemos(): Promise<DemoAccountResult[]> {
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const pinHash = await bcrypt.hash(DEMO_PIN, 10);
  const results: DemoAccountResult[] = [];

  for (const spec of DEMOS) {
    const tierDef = PLAN_CATALOG[spec.tier];
    const existing = await prisma.tenant.findUnique({ where: { slug: spec.slug } });
    if (existing) {
      // Re-sincronizar perfil, módulos visibles y suscripción oficial del plan
      await prisma.$transaction([
        prisma.tenant.update({
          where: { id: existing.id },
          data: {
            businessProfile: spec.businessProfile,
            posCatalogSource: spec.posCatalogSource ?? 'INVENTORY',
            posTurnEnabled: spec.posTurnEnabled ?? false,
            orderMonitorIcon: spec.orderMonitorIcon ?? 'package',
            operatesWithTables: spec.operatesWithTables ?? false,
            deliveryModes: spec.deliveryModes ?? ['TAKEAWAY', 'DELIVERY'],
            menuSubtitle: spec.menuSubtitle ?? null,
            disabledModules: spec.disabledModules,
          },
        }),
        prisma.subscription.upsert({
          where: { tenantId: existing.id },
          update: {
            plan: tierDef.enumValue,
            price: tierDef.monthlyPrice,
            isActive: true,
            ...tierDef.features,
          },
          create: {
            tenantId: existing.id,
            plan: tierDef.enumValue,
            price: tierDef.monthlyPrice,
            isActive: true,
            paymentStatus: 'paid',
            ...tierDef.features,
          },
        }),
      ]);

      results.push({
        rubro: spec.rubro,
        name: spec.name,
        slug: spec.slug,
        email: spec.email,
        password: DEMO_PASSWORD,
        pin: DEMO_PIN,
        status: 'already_exists',
      });
      continue;
    }

    // 1. Crear Tenant + Admin + Subscription
    const tenant = await prisma.tenant.create({
      data: {
        name: spec.name,
        slug: spec.slug,
        email: spec.email,
        phone: spec.phone,
        address: spec.address,
        isActive: true,
        businessProfile: spec.businessProfile,
        posCatalogSource: spec.posCatalogSource ?? 'INVENTORY',
        posTurnEnabled: spec.posTurnEnabled ?? false,
        orderMonitorIcon: spec.orderMonitorIcon ?? 'package',
        operatesWithTables: spec.operatesWithTables ?? false,
        deliveryModes: spec.deliveryModes ?? ['TAKEAWAY', 'DELIVERY'],
        menuSubtitle: spec.menuSubtitle ?? null,
        disabledModules: spec.disabledModules,
      },
    });

    const admin = await prisma.user.create({
      data: {
        tenantId: tenant.id,
        name: `Admin ${spec.name}`,
        email: spec.email,
        passwordHash,
        pin: pinHash,
        role: 'ADMIN',
        isActive: true,
        hideOnboardingTour: true,
      },
    });

    await prisma.subscription.create({
      data: {
        tenantId: tenant.id,
        plan: tierDef.enumValue,
        isActive: true,
        price: tierDef.monthlyPrice,
        paymentStatus: 'paid',
        ...tierDef.features,
      },
    });

    // 2. Categorías y Productos de Inventario
    const invCatNames = [...new Set(spec.products.map((p) => p.category))];
    const catMap = new Map<string, string>();
    for (const catName of invCatNames) {
      const cat = await prisma.category.create({
        data: { tenantId: tenant.id, name: catName, scope: 'INVENTORY' },
      });
      catMap.set(catName, cat.id);
    }

    const createdProducts: { id: string; price: number }[] = [];
    for (const p of spec.products) {
      const created = await prisma.product.create({
        data: {
          tenantId: tenant.id,
          categoryId: catMap.get(p.category)!,
          scope: 'INVENTORY',
          name: p.name,
          description: p.description ?? null,
          sku: p.sku ?? null,
          price: p.price,
          costPrice: p.costPrice,
          stock: p.isService ? 0 : p.stock,
          minStock: p.isService ? 0 : (p.minStock ?? 5),
          isService: p.isService ?? false,
          durationMin: p.durationMin ?? null,
          isActive: true,
        },
      });
      createdProducts.push({ id: created.id, price: p.price });
    }

    // 3. Carta Digital QR (independiente en scope: 'MENU')
    if (spec.menuDishes && spec.menuDishes.length > 0) {
      const menuCatNames = [...new Set(spec.menuDishes.map((d) => d.category))];
      const menuCatMap = new Map<string, string>();
      for (const mc of menuCatNames) {
        const cat = await prisma.category.create({
          data: { tenantId: tenant.id, name: mc, scope: 'MENU' },
        });
        menuCatMap.set(mc, cat.id);
      }
      for (const dish of spec.menuDishes) {
        await prisma.product.create({
          data: {
            tenantId: tenant.id,
            categoryId: menuCatMap.get(dish.category)!,
            scope: 'MENU',
            isService: true,
            name: dish.name,
            description: dish.description,
            price: dish.price,
            stock: 999,
            featured: dish.featured ?? false,
            menuTags: dish.menuTags ?? [],
            isActive: true,
          },
        });
      }
    }

    // 4. Clientes + Abonos (si corresponde)
    const createdClientIds: string[] = [];
    if (spec.clients) {
      for (const cl of spec.clients) {
        const c = await prisma.client.create({
          data: {
            tenantId: tenant.id,
            name: cl.name,
            phone: cl.phone,
            email: cl.email ?? null,
            document: cl.document ?? null,
            isActive: true,
          },
        });
        createdClientIds.push(c.id);
      }
    }

    if (spec.abonos && createdClientIds.length > 0) {
      for (const ab of spec.abonos) {
        const clientId = createdClientIds[ab.clientIdx];
        if (!clientId) continue;
        const due = new Date();
        due.setDate(due.getDate() + ab.dueOffsetDays);
        await prisma.clientSubscription.create({
          data: {
            tenantId: tenant.id,
            clientId,
            name: ab.name,
            amount: ab.amount,
            billingDay: ab.billingDay,
            frequency: 'MONTHLY',
            status: 'ACTIVE',
            nextDueDate: due,
            alertDaysBefore: 5,
          },
        });
      }
    }

    // 5. Promoción de ejemplo
    if (spec.promo) {
      await prisma.promotion.create({
        data: {
          tenantId: tenant.id,
          name: spec.promo.name,
          description: spec.promo.description,
          type: spec.promo.type,
          value: spec.promo.value,
          scope: 'ALL',
          isActive: true,
        },
      });
    }

    // 6. Ventas realistas de los últimos 10 días (para que Dashboard y Estadísticas muestren gráficos reales)
    const methods: ('CASH' | 'CARD' | 'TRANSFER')[] = ['CASH', 'TRANSFER', 'CARD'];
    for (let i = 0; i < 8; i++) {
      const p1 = createdProducts[i % createdProducts.length];
      const p2 = createdProducts[(i + 2) % createdProducts.length];
      const qty1 = (i % 3) + 1;
      const qty2 = 1;
      const sub1 = p1.price * qty1;
      const sub2 = p2.price * qty2;
      const createdAt = new Date(Date.now() - i * 24 * 60 * 60 * 1000 - (i * 37) * 60 * 1000);
      const items = p1.id === p2.id
        ? [{ productId: p1.id, quantity: qty1, unitPrice: p1.price, subtotal: sub1 }]
        : [
            { productId: p1.id, quantity: qty1, unitPrice: p1.price, subtotal: sub1 },
            { productId: p2.id, quantity: qty2, unitPrice: p2.price, subtotal: sub2 },
          ];
      const total = items.reduce((acc, it) => acc + it.subtotal, 0);

      await prisma.sale.create({
        data: {
          tenantId: tenant.id,
          userId: admin.id,
          paymentMethod: methods[i % methods.length],
          total,
          discount: 0,
          createdAt,
          items: { create: items },
        },
      });
    }

    results.push({
      rubro: spec.rubro,
      name: spec.name,
      slug: spec.slug,
      email: spec.email,
      password: DEMO_PASSWORD,
      pin: DEMO_PIN,
      status: 'created',
    });
  }

  return results;
}

/**
 * Sincroniza únicamente las cuentas DEMO que ya existen en la base de datos
 * para garantizar que su plan (Básico / Plus / Pro), sus feature flags y sus
 * módulos visibles estén siempre alineados con PLAN_CATALOG al iniciar la API.
 */
export async function syncExistingVerticalDemos(): Promise<number> {
  let synced = 0;
  for (const spec of DEMOS) {
    const existing = await prisma.tenant.findUnique({
      where: { slug: spec.slug },
      select: { id: true },
    });
    if (!existing) continue;

    const tierDef = PLAN_CATALOG[spec.tier];
    await prisma.$transaction([
      prisma.tenant.update({
        where: { id: existing.id },
        data: {
          ...(spec.slug === 'demo-ferreteria' ? { name: spec.name } : {}),
          businessProfile: spec.businessProfile,
          posCatalogSource: spec.posCatalogSource ?? 'INVENTORY',
          posTurnEnabled: spec.posTurnEnabled ?? false,
          orderMonitorIcon: spec.orderMonitorIcon ?? 'package',
          operatesWithTables: spec.operatesWithTables ?? false,
          deliveryModes: spec.deliveryModes ?? ['TAKEAWAY', 'DELIVERY'],
          disabledModules: spec.disabledModules,
        },
      }),
      ...(spec.slug === 'demo-ferreteria'
        ? [
            prisma.user.updateMany({
              where: { tenantId: existing.id, name: { in: ['Admin Ferretería El Tornillo', 'Admin Ferretería Demo'] } },
              data: { name: 'Admin Comercio & Servicios' },
            }),
          ]
        : []),
      prisma.subscription.upsert({
        where: { tenantId: existing.id },
        update: {
          plan: tierDef.enumValue,
          price: tierDef.monthlyPrice,
          isActive: true,
          ...tierDef.features,
        },
        create: {
          tenantId: existing.id,
          plan: tierDef.enumValue,
          price: tierDef.monthlyPrice,
          isActive: true,
          paymentStatus: 'paid',
          ...tierDef.features,
        },
      }),
    ]);
    synced++;
  }
  return synced;
}
