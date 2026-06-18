export interface RubroData {
  slug: string;
  title: string;
  heroDesc: string;
  problems: { icon: string; title: string; desc: string }[];
  features: { icon: string; title: string; desc: string }[];
  faqs: { q: string; a: string }[];
}

export const RUBROS: Record<string, RubroData> = {
  kiosco: {
    slug: 'kiosco',
    title: 'Sistema Modular para Kioscos',
    heroDesc: 'POS rápido, control de stock por vencimiento y cuenta corriente para clientes del barrio. Todo en un solo lugar.',
    problems: [
      { icon: 'Clock', title: 'Cobro lento', desc: 'Filas largas en horas pico. Cada segundo cuenta cuando tenés 50 clientes por hora.' },
      { icon: 'AlertTriangle', title: 'Productos vencidos', desc: 'Perdés plata cuando se vencen golosinas y bebidas sin que te des cuenta.' },
      { icon: 'DollarSign', title: 'Caja descontrolada', desc: 'Al final del día la caja no cierra y no sabés dónde se fue la plata.' },
    ],
    features: [
      { icon: 'ShoppingBag', title: 'POS Táctil', desc: 'Cobrá en 3 toques. Botones grandes, descuentos rápidos, múltiples métodos de pago.' },
      { icon: 'Clock', title: 'Control de Vencimientos', desc: 'Alertas automáticas 30/15/7 días antes. No pierdas más por productos vencidos.' },
      { icon: 'Wallet', title: 'Caja Inteligente', desc: 'Apertura, cierre y arqueo. Sabés exactamente cuánto debería haber en la caja.' },
      { icon: 'CreditCard', title: 'Cuenta Corriente', desc: 'Clientes del barrio con crédito. Límites, movimientos, cobros parciales.' },
    ],
    faqs: [
      { q: '¿Funciona con muchos productos?', a: 'Sí, sin límite. Podés cargar miles de SKUs. La búsqueda por código de barras o nombre es instantánea.' },
      { q: '¿Puedo tener varios empleados?', a: 'Sí. Cada empleado tiene su acceso con PIN para el POS. El admin ve todo el historial.' },
      { q: '¿Imprime tickets?', a: 'Sí, compatible con impresoras térmicas ESC/POS. También podés enviar el ticket por WhatsApp.' },
    ],
  },
  almacen: {
    slug: 'almacen',
    title: 'Sistema Modular para Almacenes',
    heroDesc: 'Gestión completa de stock, proveedores y facturación para almacenes de barrio y mayoristas.',
    problems: [
      { icon: 'Package', title: 'Stock desactualizado', desc: 'No sabés cuánto tenés realmente. Pedís al proveedor y cuando llega ya no lo necesitás.' },
      { icon: 'Truck', title: 'Proveedores sin control', desc: 'Comprás sin registro, no sabés a cuánto te salió cada producto históricamente.' },
      { icon: 'Receipt', title: 'Facturación manual', desc: 'Hacés facturas a mano, perdés tiempo y te equivocás con los números.' },
    ],
    features: [
      { icon: 'Package', title: 'Inventario en Tiempo Real', desc: 'Cada venta descuenta stock automáticamente. Alertas de stock bajo.' },
      { icon: 'Truck', title: 'Proveedores y Compras', desc: 'Órdenes de compra, historial de precios, actualización automática de stock.' },
      { icon: 'Receipt', title: 'Facturación ARCA', desc: 'Factura electrónica A/B/C directo a AFIP. Sin errores, sin papel.' },
      { icon: 'TrendingUp', title: 'Reportes Financieros', desc: 'P&L, márgenes por producto, flujo de caja. Decisiones basadas en datos.' },
    ],
    faqs: [
      { q: '¿Maneja precios mayoristas y minoristas?', a: 'Sí. Podés tener doble precio (contado/lista) y descuentos por cantidad.' },
      { q: '¿Puedo importar productos desde Excel?', a: 'Sí, importación masiva de hasta 500 productos por archivo con creación automática de categorías.' },
      { q: '¿Funciona sin internet?', a: 'Sí, el POS funciona offline. Las ventas se sincronizan al reconectar.' },
    ],
  },
  ferreteria: {
    slug: 'ferreteria',
    title: 'Sistema Modular para Ferreterías',
    heroDesc: 'Miles de SKUs, búsqueda instantánea y cuenta corriente para contratistas. Hecho para ferreterías.',
    problems: [
      { icon: 'Search', title: 'Productos difíciles de encontrar', desc: 'Miles de tornillos, tuercas y repuestos. El cliente espera mientras buscás.' },
      { icon: 'CreditCard', title: 'Cuenta corriente compleja', desc: 'Los contratistas compran a cuenta y perdés el control de quién te debe.' },
      { icon: 'BarChart3', title: 'Sin datos de venta', desc: 'No sabés qué se vende más, qué está estancado ni cuánto ganás por categoría.' },
    ],
    features: [
      { icon: 'ScanLine', title: 'Búsqueda por Código', desc: 'Escaneá el código de barras y encontrá el producto al instante.' },
      { icon: 'CreditCard', title: 'Cuenta Corriente Pro', desc: 'Límites por cliente, movimientos detallados, cobros parciales, recordatorios.' },
      { icon: 'BarChart3', title: 'Estadísticas Avanzadas', desc: 'Ranking de productos, tendencias, productos sin venta en X días.' },
      { icon: 'ShoppingBag', title: 'POS Rápido', desc: 'Cobrá por unidad, por peso o por metro. Descuentos por cantidad automáticos.' },
    ],
    faqs: [
      { q: '¿Maneja productos fraccionados?', a: 'Sí. Podés vender por unidad, por kilo, por metro o por litro.' },
      { q: '¿Puedo tener múltiples sucursales?', a: 'Cada sucursal es un tenant independiente con su propio stock y caja.' },
      { q: '¿Imprime etiquetas de código de barras?', a: 'Sí, generás e imprimís etiquetas para productos que no las traen.' },
    ],
  },
  pescaderia: {
    slug: 'pescaderia',
    title: 'Sistema Modular para Pescaderías',
    heroDesc: 'Pesaje integrado, lotes con vencimiento y ticket con detalle. Ideal para pescaderías y marisquerías.',
    problems: [
      { icon: 'Scale', title: 'Pesaje manual', desc: 'Pesás en balanza, anotás el precio en un papel, lo pasás a la caja. Errores constantes.' },
      { icon: 'Clock', title: 'Producto perecedero', desc: 'El pescado se vence rápido. Si no lo vendés a tiempo, lo tirás.' },
      { icon: 'Receipt', title: 'Ticket sin detalle', desc: 'El cliente no sabe qué llevó ni a cuánto. Reclamos y confusiones.' },
    ],
    features: [
      { icon: 'ShoppingBag', title: 'POS con Pesaje', desc: 'Conectá la balanza al POS. Pesás y el precio se calcula solo.' },
      { icon: 'Clock', title: 'Vencimientos por Lote', desc: 'Cada compra genera un lote con fecha de vencimiento. Alertas automáticas.' },
      { icon: 'Receipt', title: 'Ticket Detallado', desc: 'Peso, precio por kilo, subtotal por producto. Todo en el ticket.' },
      { icon: 'TrendingUp', title: 'Mermas y Desperdicio', desc: 'Registrá lo que se tira. Sabé cuánto perdés por producto vencido o dañado.' },
    ],
    faqs: [
      { q: '¿Qué balanzas son compatibles?', a: 'Compatible con balanzas RS-232 y USB. Consultá modelos específicos con soporte.' },
      { q: '¿Maneja precios por kilo y por unidad?', a: 'Sí. Podés vender por peso (kilo/gramo) o por unidad (pieza/docena).' },
      { q: '¿Funciona en cámara frigorífica?', a: 'El POS funciona en tablets. Recomendamos tablets con protección IP para ambientes húmedos.' },
    ],
  },
  carniceria: {
    slug: 'carniceria',
    title: 'Sistema Modular para Carnicerías',
    heroDesc: 'Pesaje automático, cortes por tipo y control de merma. El sistema que tu carnicería necesita.',
    problems: [
      { icon: 'Scale', title: 'Pesaje y cobro separados', desc: 'El carnicero pesa, el cajero cobra. Doble trabajo, doble error.' },
      { icon: 'AlertTriangle', title: 'Merma invisible', desc: 'No sabés cuánto perdés en recortes, huesos y grasa.' },
      { icon: 'Package', title: 'Stock de cortes', desc: 'No sabés cuántos kilos de cada corte tenés. Pedís de más o de menos.' },
    ],
    features: [
      { icon: 'ShoppingBag', title: 'POS con Balanza', desc: 'Pesás el corte, seleccionás el tipo, y el POS calcula el precio al instante.' },
      { icon: 'Package', title: 'Stock por Corte', desc: 'Control de kilos por tipo de corte. Alertas cuando baja el stock.' },
      { icon: 'AlertTriangle', title: 'Control de Merma', desc: 'Registrá recortes y desperdicio. Sabé el rendimiento real de cada media res.' },
      { icon: 'CreditCard', title: 'Cuenta Corriente', desc: 'Clientes habituales con crédito. Límites, cobros semanales, historial.' },
    ],
    faqs: [
      { q: '¿Maneja precios por kilo y por unidad?', a: 'Sí. Por kilo para cortes, por unidad para embutidos y achuras.' },
      { q: '¿Puedo imprimir etiquetas con precio?', a: 'Sí, generás etiquetas con peso, precio por kilo y total para cada paquete.' },
      { q: '¿Funciona con balanza de mostrador?', a: 'Sí, compatible con balanzas electrónicas RS-232. El peso pasa directo al POS.' },
    ],
  },
  panaderia: {
    slug: 'panaderia',
    title: 'Sistema Modular para Panaderías',
    heroDesc: 'Producción diaria, venta fraccionada y pedidos por encargo. Todo integrado.',
    problems: [
      { icon: 'Clock', title: 'Producción sin control', desc: 'No sabés cuánto producís vs cuánto vendés. Se tira mucho.' },
      { icon: 'ShoppingBag', title: 'Venta rápida en hora pico', desc: 'La gente quiere pan y facturas rápido. La fila no puede esperar.' },
      { icon: 'ClipboardList', title: 'Pedidos por encargo', desc: 'Tortas, pedidos para eventos. Los anotás en un cuaderno y se pierden.' },
    ],
    features: [
      { icon: 'ShoppingBag', title: 'POS Ultra Rápido', desc: 'Botones grandes para los productos más vendidos. Cobro en 2 toques.' },
      { icon: 'ClipboardList', title: 'Pedidos por Encargo', desc: 'Tortas, facturas por docena, pedidos especiales. Todo registrado con fecha de entrega.' },
      { icon: 'TrendingUp', title: 'Producción vs Venta', desc: 'Compará lo que produciste vs lo que vendiste. Optimizá la producción diaria.' },
      { icon: 'Clock', title: 'Vencimiento Diario', desc: 'Pan y facturas del día. Alertas de producto que no se vendió.' },
    ],
    faqs: [
      { q: '¿Maneja venta por unidad y por kilo?', a: 'Sí. Pan por unidad, facturas por docena, pan rallado por kilo.' },
      { q: '¿Puedo programar la producción del día?', a: 'Sí, podés cargar la producción diaria y compararla con las ventas.' },
      { q: '¿Imprime comanda para cocina?', a: 'Sí, los pedidos por encargo se imprimen en la cocina automáticamente.' },
    ],
  },
  verduleria: {
    slug: 'verduleria',
    title: 'Sistema Modular para Verdulerías',
    heroDesc: 'Pesaje automático, precios por kilo y control de merma. Ideal para verdulerías y fruterías.',
    problems: [
      { icon: 'Scale', title: 'Pesaje lento', desc: 'Pesás en balanza, mirás el precio, lo pasás a la caja. Cada cliente tarda minutos.' },
      { icon: 'AlertTriangle', title: 'Fruta y verdura se pudre', desc: 'El producto perecedero se pierde si no lo vendés rápido.' },
      { icon: 'DollarSign', title: 'Precios que cambian todos los días', desc: 'El precio de la fruta cambia cada mañana. Actualizar todo a mano es un caos.' },
    ],
    features: [
      { icon: 'ShoppingBag', title: 'POS con Balanza', desc: 'Pesás y el precio se calcula al instante. Cobro en segundos.' },
      { icon: 'DollarSign', title: 'Actualización Masiva de Precios', desc: 'Cambiá el precio de toda una categoría en un clic.' },
      { icon: 'Clock', title: 'Vencimientos', desc: 'Alertas de producto por vencer. Ofertas automáticas para liquidar stock.' },
      { icon: 'TrendingUp', title: 'Reportes de Merma', desc: 'Sabé cuánto se tira por producto y por qué.' },
    ],
    faqs: [
      { q: '¿Puedo cambiar precios rápidamente?', a: 'Sí. Actualización masiva por categoría o individual. Ideal para cuando cambia el precio del mercado.' },
      { q: '¿Maneja combos y promociones?', a: 'Sí. Podés armar combos (ej: 3 kilos de papa + 2 de cebolla) con precio especial.' },
      { q: '¿Funciona con balanza de plataforma?', a: 'Sí, compatible con balanzas electrónicas de hasta 300kg.' },
    ],
  },
  libreria: {
    slug: 'libreria',
    title: 'Sistema Modular para Librerías',
    heroDesc: 'Miles de títulos, cotizaciones para empresas y escuelas, e-commerce integrado.',
    problems: [
      { icon: 'Search', title: 'No encontrás el libro', desc: 'El cliente pide un ISBN y no sabés si lo tenés. Perdés la venta.' },
      { icon: 'ClipboardList', title: 'Cotizaciones manuales', desc: 'Escuelas y empresas piden cotizaciones. Las hacés en Word y tardás horas.' },
      { icon: 'Globe', title: 'Sin venta online', desc: 'Los clientes buscan online y no te encuentran. Perdés ventas.' },
    ],
    features: [
      { icon: 'ScanLine', title: 'Búsqueda por ISBN', desc: 'Escaneá el código de barras o buscá por título, autor o ISBN.' },
      { icon: 'ClipboardList', title: 'Cotizaciones Pro', desc: 'Generá cotizaciones en minutos. Convertilas en venta con un clic.' },
      { icon: 'Globe', title: 'E-commerce', desc: 'Integración con Tiendanube y Mercado Libre. Vendé online sin esfuerzo.' },
      { icon: 'Package', title: 'Inventario Masivo', desc: 'Miles de productos sin problema. Importación desde Excel.' },
    ],
    faqs: [
      { q: '¿Maneja ISBN y códigos de libro?', a: 'Sí. Búsqueda por ISBN, título, autor o editorial.' },
      { q: '¿Puedo vender online?', a: 'Sí, integración con Tiendanube y Mercado Libre. Sincronización automática de stock.' },
      { q: '¿Maneja devoluciones de libros?', a: 'Sí, con reposición automática de stock y nota de crédito.' },
    ],
  },
  farmacia: {
    slug: 'farmacia',
    title: 'Sistema Modular para Farmacias',
    heroDesc: 'Control de vencimientos por lote, recetas y doble precio. Cumplimiento normativo garantizado.',
    problems: [
      { icon: 'Clock', title: 'Medicamentos vencidos', desc: 'Un medicamento vencido en la góndola es una multa enorme.' },
      { icon: 'Receipt', title: 'Facturación compleja', desc: 'Obras sociales, prepagas, PAMI. Cada una con su formato.' },
      { icon: 'DollarSign', title: 'Doble precio', desc: 'Precio de contado y precio de lista. Descuentos de obra social.' },
    ],
    features: [
      { icon: 'Clock', title: 'Vencimientos Estrictos', desc: 'Alertas 90/60/30 días. Bloqueo de venta de producto vencido.' },
      { icon: 'DollarSign', title: 'Doble Precio', desc: 'Precio contado y lista. Descuentos automáticos por obra social.' },
      { icon: 'Receipt', title: 'Facturación Especial', desc: 'Factura A/B/C. Remitos. Notas de crédito.' },
      { icon: 'Package', title: 'Stock por Lote', desc: 'Cada compra genera un lote con vencimiento. FIFO automático.' },
    ],
    faqs: [
      { q: '¿Bloquea la venta de medicamentos vencidos?', a: 'Sí. El POS no permite cobrar un producto con lote vencido.' },
      { q: '¿Maneja recetas y prescripciones?', a: 'Podés registrar el número de receta como referencia en la venta.' },
      { q: '¿Compatible con sistemas de obras sociales?', a: 'El sistema maneja descuentos manuales. La integración con obras sociales es custom.' },
    ],
  },
  'tienda-ropa': {
    slug: 'tienda-ropa',
    title: 'Sistema Modular para Tiendas de Ropa',
    heroDesc: 'Talles, colores, código de barras y CRM con historial de compras. Para tiendas de moda.',
    problems: [
      { icon: 'Package', title: 'Talles y colores', desc: 'El mismo modelo en 5 talles y 3 colores. Un caos de stock.' },
      { icon: 'UserRound', title: 'No conocés a tus clientes', desc: 'No sabés qué compró cada cliente ni sus preferencias.' },
      { icon: 'RotateCcw', title: 'Devoluciones complicadas', desc: 'El cliente quiere cambiar un talle y no sabés si tenés stock.' },
    ],
    features: [
      { icon: 'Package', title: 'Variantes de Producto', desc: 'Mismo modelo, diferentes talles y colores. Stock individual por variante.' },
      { icon: 'UserRound', title: 'CRM Completo', desc: 'Historial de compras por cliente. Sabé qué le gusta y cuándo compró.' },
      { icon: 'RotateCcw', title: 'Devoluciones Fáciles', desc: 'Cambio de talle o devolución con reposición automática de stock.' },
      { icon: 'Globe', title: 'E-commerce', desc: 'Vendé online con sincronización de stock en tiempo real.' },
    ],
    faqs: [
      { q: '¿Maneja talles y colores?', a: 'Sí. Cada variante (talle + color) tiene su propio stock y código.' },
      { q: '¿Puedo imprimir etiquetas con código?', a: 'Sí, generás etiquetas con código de barras, talle, color y precio.' },
      { q: '¿Integra con Instagram Shopping?', a: 'A través de la integración e-commerce podés sincronizar con redes sociales.' },
    ],
  },
  perfumeria: {
    slug: 'perfumeria',
    title: 'Sistema Modular para Perfumerías',
    heroDesc: 'Catálogo extenso, fidelización de clientes y promociones. Para perfumerías y cosmética.',
    problems: [
      { icon: 'Package', title: 'Miles de productos', desc: 'Perfumes, cremas, maquillaje. Imposible saber qué tenés.' },
      { icon: 'UserRound', title: 'Clientes sin fidelizar', desc: 'El cliente compra y se va. No volvés a saber de él.' },
      { icon: 'DollarSign', title: 'Promociones manuales', desc: '2x1, 3x2, descuento por segunda unidad. Todo a mano y con errores.' },
    ],
    features: [
      { icon: 'Package', title: 'Catálogo Organizado', desc: 'Categorías, marcas, líneas. Búsqueda instantánea.' },
      { icon: 'UserRound', title: 'CRM y Fidelización', desc: 'Historial de compras, preferencias, cumpleaños. Marketing personalizado.' },
      { icon: 'DollarSign', title: 'Promociones Automáticas', desc: '2x1, descuento por cantidad, combo de productos. Todo automático.' },
      { icon: 'MessageCircle', title: 'WhatsApp Marketing', desc: 'Enviá promos y novedades por WhatsApp a tus clientes.' },
    ],
    faqs: [
      { q: '¿Maneja promociones complejas?', a: 'Sí. 2x1, 3x2, descuento por segunda unidad, combos. Todo configurable.' },
      { q: '¿Puedo enviar promos por WhatsApp?', a: 'Sí, integración con WhatsApp para enviar promociones y novedades.' },
      { q: '¿Maneja testers y muestras?', a: 'Sí, podés registrar testers como productos sin precio para control de stock.' },
    ],
  },
  'casa-pesca': {
    slug: 'casa-pesca',
    title: 'Sistema Modular para Casas de Pesca',
    heroDesc: 'Cañas, reeles, señuelos y accesorios. Stock detallado y asesoramiento al cliente.',
    problems: [
      { icon: 'Package', title: 'Productos técnicos', desc: 'Cañas con acción, potencia, largo. Reeles con ratio, rodamientos. Datos que el vendedor necesita.' },
      { icon: 'UserRound', title: 'Cliente recurrente', desc: 'El pescador vuelve cada temporada. No sabés qué tiene ni qué le falta.' },
      { icon: 'BarChart3', title: 'Estacionalidad', desc: 'Alta en verano, baja en invierno. No sabés cuándo stockear.' },
    ],
    features: [
      { icon: 'Package', title: 'Fichas Técnicas', desc: 'Cada producto con descripción detallada. El vendedor asesina mejor.' },
      { icon: 'UserRound', title: 'CRM de Pescadores', desc: 'Historial de compras por cliente. Sabé qué pesca y qué le interesa.' },
      { icon: 'BarChart3', title: 'Estacionalidad', desc: 'Reportes de venta por mes. Sabé cuándo stockear para la temporada.' },
      { icon: 'ClipboardList', title: 'Cotizaciones', desc: 'Armá equipos completos para el cliente. Caña + reel + línea + señuelos.' },
    ],
    faqs: [
      { q: '¿Maneja productos con muchas variantes?', a: 'Sí. Cañas en diferentes largos, reeles en diferentes tamaños. Cada variante con su stock.' },
      { q: '¿Puedo armar combos?', a: 'Sí, cotizaciones con múltiples productos. Ideal para armar equipos completos.' },
      { q: '¿Funciona con e-commerce?', a: 'Sí, integración con Tiendanube y Mercado Libre para vender online.' },
    ],
  },
};

export const RUBRO_LIST = Object.values(RUBROS);
