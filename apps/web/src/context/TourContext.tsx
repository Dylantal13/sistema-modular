'use client';

import { createContext, useContext, useState, useCallback, useEffect, useRef, ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import api from '@/lib/api';

export interface TourStep {
  title: string;
  description: string;
  selector?: string; // optional CSS selector like [data-tour="sidebar"]
  tip?: string;
}

const WELCOME_TOUR: TourStep[] = [
  {
    title: 'Bienvenido a Prisma POS',
    description:
      'La plataforma se adapta a tu negocio mediante plantillas (Comercio/Retail, Distribuidora/Mayorista, Gastronomía o Servicios/Turnos) con soporte completo en PC, tablet y celular (incluyendo decimales con coma en iPhone).',
    tip: 'Podés volver a abrir esta guía o el tutorial actualizado de cualquier pantalla desde el botón ? en la barra superior.',
  },
  {
    title: 'Menú lateral personalizable',
    description:
      'Solo ves los módulos habilitados para tu comercio. En escritorio podés arrastrar secciones e ítems para ordenarlos, colapsar el menú y cambiar entre Modo Claro y Modo Oscuro sin afectar la Tienda Online.',
    selector: '[data-tour="sidebar"]',
  },
  {
    title: 'Barra superior, Deshacer y Ayuda',
    description:
      'Arriba tenés acceso rápido al POS, Deshacer/Rehacer (Ctrl+Z / Ctrl+Y), selector de tema Claro/Oscuro, estado de conexión offline, notificaciones y el botón ? con la guía de la pantalla actual.',
    selector: '[data-tour="topbar"]',
  },
  {
    title: 'Configuración, Carpetas Locales y Respaldo',
    description:
      'Desde Configuración ajustás datos del comercio, ARCA, Mercado Pago, medios de pago, impresora térmica/A4, carpeta local de PDFs (tickets, facturas y proformas) y copias de seguridad.',
    selector: '[data-tour="nav-settings"]',
  },
];

const MODULE_TOURS: Record<string, TourStep[]> = {
  '/dashboard': [
    {
      title: 'Panel Principal (Inicio)',
      description: 'Resumen en vivo de tu negocio: ventas del día, estado de caja, pedidos pendientes, alertas de stock bajo y accesos rápidos según tu rubro.',
    },
    {
      title: 'Navegación rápida sin recargas',
      description: 'Los módulos operativos principales se mantienen precargados para pasar de POS a Pedidos, Rutas o Inventario al instante.',
      selector: '[data-tour="sidebar"]',
    },
  ],
  '/pos': [
    {
      title: 'Catálogo, Balanza y Códigos de Barras',
      description: 'Buscá por nombre, SKU o lector de código de barras (incluyendo etiquetas EAN-13 de balanza). Podés vender por unidad, por peso fraccionado (kg/g) o por pieza pesable.',
      selector: '[data-tour="pos-catalog"]',
    },
    {
      title: 'Listas de Precios, Promociones y Stock en Red',
      description: 'Aplicá listas de precios por cliente o medio de pago, acumulá promociones y consultá stock de otras sucursales si operás en red.',
      selector: '[data-tour="pos-promos"]',
    },
    {
      title: 'Cobros Mixtos, Cuotas, Fiado y Modo Offline',
      description: 'Cobrá en Efectivo, Tarjeta, Transferencia, QR Mercado Pago, Cuenta Corriente (Fiado) o pagos mixtos. Sin internet el POS sigue cobrando y sincroniza ventas y facturas ARCA al reconectar.',
      selector: '[data-tour="pos-checkout"]',
    },
    {
      title: 'Impresión inteligente y guardado local en PC',
      description: 'Imprimí en 58mm, 80mm o A4 (o WebUSB con apertura de cajón). En PC con carpeta local habilitada, los tickets y facturas se guardan automáticamente sin ocupar espacio en el servidor.',
    },
  ],
  '/mesas': [
    {
      title: 'Mapa Visual de Salón y Sectores',
      description: 'Organizá tus salones (Salón Principal, Patio, Barra), arrastrá mesas para ubicarlas y visualizá en vivo cuáles están Libres, Ocupadas, Reservadas o Esperando cuenta.',
    },
    {
      title: 'Marchas a Cocina y Stock Atómico',
      description: 'Cargá ítems por mesa y envialos al Monitor de Cocina. Al enviar la marcha, el sistema descuenta atómicamente el stock configurado para evitar sobreventa entre mesas.',
    },
    {
      title: 'Unión de mesas y División de cuenta',
      description: 'Podés unir mesas, transferir pedidos, anular ítems (reponiendo stock automáticamente) y dividir el cobro por ítems o partes iguales conectado con Caja.',
    },
  ],
  '/inventory': [
    {
      title: 'Productos, Piezas Pesables (/kg) y Ubicación',
      description: 'Cargá productos por unidad, por kg o como Pieza pesable (/kg) con cota máxima en gramos (±g) para Tienda Online y ubicación física (Cámara, Secos, Depósito) para agrupar las Hojas de Depósito.',
      selector: '[data-tour="inventory-tabs"]',
    },
    {
      title: 'Listas de Precios en planilla (estilo Excel)',
      description: 'Desde la pestaña Listas de Precios ves todos tus productos con costo, márgenes por columna y edición directa por celda. Para Piezas pesables (/kg) cargás el precio por kg directamente acá.',
      selector: '[data-tour="inventory-tabs"]',
    },
    {
      title: 'Herramientas: Control de Stock, Mermas, Etiquetas e Importar Excel',
      description: 'Usá Herramientas para ajustar precios masivamente, registrar mermas, imprimir etiquetas de código de barras (A4 o térmico), conectar balanza o importar/exportar desde Excel.',
      selector: '[data-tour="inventory-table"]',
    },
  ],
  '/ecommerce': [
    {
      title: 'Tienda Online conectada al Inventario',
      description: 'Publicá tu catálogo con stock en vivo, fotos, categorías, precios desde tu Lista de Precios web y aclaración automática de peso variable (±g y máximo a pagar) para productos pesables.',
    },
    {
      title: 'Modo solo lectura, Envíos, Retiro y Diseño',
      description: 'Elegí si tu tienda permite pedidos con carrito o funciona solo como catálogo (Modo solo lectura), configurá Retiro en local, Envío a domicilio / zonas y personalizá logo, banner y color.',
    },
    {
      title: 'Guardado unificado',
      description: 'Todos los cambios de la pantalla (solo lectura, lista de precios web, envíos/retiro y diseño) se aplican juntos desde el botón "Guardar configuración" al pie.',
    },
  ],
  '/rutas': [
    {
      title: 'Zonas / Rutas Fijas y Nuevo Pedido en 1 toque',
      description: 'Organizá tus clientes y entregas por zona fija. Al tocar cualquier cliente en la lista de Pedidos o Historial se abre directamente el modal de Nuevo Pedido (con su ruta ya asignada y campo de observaciones).',
    },
    {
      title: 'Hojas de Depósito (Pesables, No Pesables y Hoja de Ruta)',
      description: 'Tocá "Depósito" (ícono de portapapeles) para abrir las hojas de la ruta. Los empleados cargan pesos reales en Pesables y tildan No Pesables quedando registrado quién completó cada campo y a qué hora.',
    },
    {
      title: 'Confirmación exclusiva del Admin e Historial por pedido',
      description: 'Solo el Administrador puede confirmar y cerrar la Hoja de Pesables y la Hoja de No Pesables. Al confirmarse ambas hojas aplicables de un pedido se desbloquea la Hoja de Ruta, el pedido pasa a Listo y queda archivado en Historial con sus 3 hojas.',
    },
    {
      title: 'Entrega, Cobro y Cuenta Corriente',
      description: 'Desde cada parada podés marcar Entregado, registrar cobros (Efectivo, Transferencia, Tarjeta o Cuenta Corriente) y llevar el historial completo de entregas de la ruta.',
    },
  ],
  '/pedidos': [
    {
      title: 'Flujo automático vinculado a Rutas y Depósito',
      description: 'Los pedidos avanzan solos: nacen en Nuevo, pasan a Armando apenas depósito pesa o tilda el primer producto, pasan a Listo al confirmarse las hojas y a Entregado al entregarse o cobrarse en Rutas.',
    },
    {
      title: 'Prefactura, Factura ARCA e Impresión masiva',
      description: 'El Administrador puede emitir desde cada pedido una Prefactura / Proforma (sin ARCA) o Factura ARCA oficial (A/B/C con CAE), o seleccionar varios pedidos con los casilleros e imprimirlos todos juntos en lote.',
    },
    {
      title: 'Historial de Documentos y sincronización automática en PC',
      description: 'Tocá "Documentos" para ver Facturas y Proformas guardadas en tu carpeta local (facturas/ y proformas/) sin ocupar servidor. Lo que se emita desde el celular queda en cola y se sincroniza solo al abrir la app en tu PC.',
    },
  ],
  '/clientes': [
    {
      title: 'Clientes, Filtro por Ruta/Zona y Nuevo Pedido rápido',
      description: 'Filtrá clientes por búsqueda o por Ruta/Zona (incluyendo "Sin ruta asignada"). Desde cada fila podés cargar un "+ Pedido" rápido (si ya tiene ruta asignada no te pide elegirla) o abrir su ficha completa.',
    },
    {
      title: 'Historial, Cuenta Corriente, Puntos e Importación Excel',
      description: 'Consultá compras, cuenta corriente, pagos parciales, puntos de fidelidad e importá clientes masivamente desde Excel con detección automática de duplicados.',
    },
  ],
  '/carta': [
    {
      title: 'Carta Digital QR (Gastronomía)',
      description: 'Cargá platos y bebidas con foto, descripción, etiquetas (Veggie, Sin TACC, Picante, Destacado) y precio. En Gastronomía, el POS y la Carta QR operan directamente desde acá.',
    },
    {
      title: 'Switch Rápido y Stock Numérico Configurable',
      description: 'Pausá o reactivá platos en 1 toque (Disponible / Agotado hoy) o activá Control de Stock Numérico con pausa automática al llegar a 0.',
    },
    {
      title: 'Códigos QR por mesa o para Retiro/Delivery',
      description: 'Generá e imprimí QRs por mesa (?mesa=N) o un QR general para pedidos de Retiro y Delivery.',
    },
  ],
  '/abonos': [
    {
      title: 'Catálogo de Planes Reutilizables',
      description: 'Definí planes con monto, frecuencia y límite de clases (ej. 3x semana o Pase Libre). Al crear un abono nuevo, el plan se autocompleta automáticamente.',
    },
    {
      title: 'Control de Asistencias (Check-in)',
      description: 'Registrá el ingreso diario de cada socio/cliente con validación visual del estado de su cuota y contador de clases consumidas.',
    },
  ],
  '/turnos': [
    {
      title: 'Agenda Visual Diaria y Semanal',
      description: 'Visualizá franjas horarias libres y ocupadas. Hacé clic en cualquier horario disponible para agendar un turno al instante.',
    },
    {
      title: 'Reservas Online',
      description: 'Asigná cliente, servicio, fecha, duración y profesional. Si tenés el módulo de Turnos activo, tus clientes también pueden reservar online desde el link público.',
    },
  ],
  '/proveedores': [
    {
      title: 'Proveedores y Cuenta Corriente',
      description: 'Administrá tus proveedores, consultá su historial de compras, saldos pendientes y eliminalos con baja lógica segura si tienen movimientos asociados.',
    },
  ],
  '/employees': [
    {
      title: 'Equipo, PIN de Caja y Permisos (RBAC)',
      description: 'Asigná PIN de 4 dígitos para cambio rápido en caja y permisos granulares. En Depósito/Rutas, cada peso o ítem preparado por un empleado queda registrado con su nombre y hora para el Administrador.',
    },
    {
      title: 'RRHH: Fichajes y Liquidación de Nómina',
      description: 'Si tu plan incluye RRHH, gestioná perfiles laborales (fijo/por hora/comisiones/propinas), asistencias, reglas impositivas y liquidación de sueldos vinculada a Gastos.',
    },
  ],
  '/franquicias': [
    {
      title: 'Panel Corporativo Multi-Sucursal',
      description: 'Supervisá ventas consolidadas de todas tus sucursales, transferencias de stock entre locales, regalías (royalties) y sincronización del catálogo maestro.',
    },
  ],
  '/settings': [
    {
      title: 'Buscador rápido de Configuración',
      description: 'Buscá cualquier ajuste por palabra clave (ej: cuotas, arca, whatsapp, horarios, impresora, carpeta, colores, ubicaciones o respaldo).',
    },
    {
      title: 'Impresión, Carpeta Local PC y Dispositivos',
      description: 'Elegí formato de ticket (58mm, 80mm o A4) y habilitá tu carpeta local en PC para guardar automáticamente tickets, facturas/ y proformas/ con sincronización automática de lo emitido desde el celular.',
    },
    {
      title: 'ARCA, Medios de Pago, Rubros y Respaldo',
      description: 'Configurá certificados ARCA con el tutorial paso a paso, Mercado Pago, sectores de depósito, listas de precios, presets de rubro y respaldo completo en Excel/JSON.',
    },
  ],
  '/ventas': [
    {
      title: 'Historial de Ventas y Modo Offline',
      description: 'Consultá todas las ventas registradas (incluidas las sincronizadas desde Modo Offline), filtrá por fecha o medio de pago y revisá o reimprimí cada ticket.',
    },
    {
      title: 'Estado Fiscal ARCA / Cola de CAE',
      description: 'Visualizá en tiempo real si cada venta está Autorizada con CAE, Pendiente en cola o sin facturar, evitando duplicaciones.',
    },
  ],
  '/caja': [
    {
      title: 'Multi-Caja: Apertura y Cierre de Turnos',
      description: 'Operá con una o varias terminales de caja simultáneas. Al cerrar cada turno el sistema compara automáticamente el efectivo esperado vs. el contado.',
    },
    {
      title: 'Ingresos y Egresos Manuales',
      description: 'Registrá retiros de efectivo, pagos a proveedores o ingresos extra para mantener el arqueo exacto.',
    },
  ],
  '/promociones': [
    {
      title: 'Campañas y Descuentos',
      description: 'Creá promociones por porcentaje o monto fijo aplicables a toda la venta, a una categoría o a productos puntuales, visibles en POS y Tienda Online.',
    },
  ],
  '/categories': [
    {
      title: 'Categorías y Marcas',
      description: 'Organizá tus productos en categorías claras para filtrar más rápido en POS, Inventario, Listas de Precios y Tienda Online.',
    },
  ],
  '/compras': [
    {
      title: 'Órdenes de Compra (3 pasos)',
      description: 'Cargá órdenes en 3 pestañas limpias (Datos, Productos y Costos) para actualizar automáticamente el stock y los costos de tus productos.',
    },
    {
      title: 'Escaneo de Facturas (OCR)',
      description: 'Subí o fotografiá facturas de compra para acelerar la carga de ítems al inventario.',
    },
  ],
  '/pedidos-auto': [
    {
      title: 'Reposición Automática',
      description: 'Visualizá los productos que cayeron por debajo de su stock mínimo y generá pedidos de reposición a tus proveedores.',
    },
  ],
  '/expiry': [
    {
      title: 'Control de Vencimientos y Lotes',
      description: 'Monitoreá los lotes próximos a vencer para priorizar su venta (FIFO) y evitar pérdidas de mercadería.',
    },
  ],
  '/billing': [
    {
      title: 'Facturación Electrónica ARCA / AFIP y Libro IVA',
      description: 'Emití Facturas y Notas de Crédito A/B/C con CAE y QR oficial (guardándolas automáticamente en facturas/ en tu PC), exportá el Libro IVA Digital (.txt ARCA + Excel) y controlá el vencimiento de tu certificado.',
    },
  ],
  '/cuenta-corriente': [
    {
      title: 'Cuenta Corriente (Fiado)',
      description: 'Gestioná límites de crédito, saldos pendientes y cobros parciales desde POS, Clientes, Rutas o Hojas de Depósito.',
    },
  ],
  '/cotizaciones': [
    {
      title: 'Presupuestos y Cotizaciones',
      description: 'Armá presupuestos formales con fecha de validez, enviáselos al cliente y hacé seguimiento de su estado (Borrador, Enviado, Aceptado).',
    },
  ],
  '/devoluciones': [
    {
      title: 'Devoluciones, Vales de Cambio y Gift Cards',
      description: 'Registrá devoluciones reintegrando de caja o emitiendo un Vale de cambio automático, y creá Gift Cards utilizables directamente en el POS.',
    },
  ],
  '/gastos': [
    {
      title: 'Gastos Operativos',
      description: 'Cargá egresos fijos y variables (alquiler, servicios, sueldos, insumos) para reflejar la rentabilidad real en tus reportes financieros.',
    },
  ],
  '/stats': [
    {
      title: 'Estadísticas de Ventas',
      description: 'Analizá la evolución de tus ingresos, medios de pago más usados y los productos con mayor rotación.',
    },
  ],
  '/financiero': [
    {
      title: 'Reportes Financieros',
      description: 'Consultá tu estado de resultados (P&L), márgenes brutos y flujo de caja consolidado entre ventas, compras y gastos.',
    },
  ],
  '/live': [
    {
      title: 'Panel en Vivo',
      description: 'Seguí las ventas, caja y actividad operativa del día en tiempo real desde un tablero centralizado.',
    },
  ],
  '/notificaciones': [
    {
      title: 'Alertas y Notificaciones Automáticas',
      description: 'Configurá reglas para recibir avisos automáticos por stock bajo, vencimientos o resúmenes diarios.',
    },
  ],
  '/audit': [
    {
      title: 'Auditoría del Sistema',
      description: 'Revisá el registro completo de acciones (creaciones, ediciones, eliminaciones e inicios de sesión) con usuario y fecha.',
    },
  ],
};

interface TourContextType {
  isOpen: boolean;
  isWelcomeMode: boolean;
  steps: TourStep[];
  currentStep: number;
  dontShowAgain: boolean;
  setDontShowAgain: (v: boolean) => void;
  startModuleTour: (path?: string) => void;
  startWelcomeTour: () => void;
  nextStep: () => void;
  prevStep: () => void;
  closeTour: () => Promise<void>;
}

const TourContext = createContext<TourContextType | null>(null);

export function TourProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { user, tenant, isAuthenticated, refreshSession } = useAuth();

  const [isOpen, setIsOpen] = useState(false);
  const [isWelcomeMode, setIsWelcomeMode] = useState(false);
  const [steps, setSteps] = useState<TourStep[]>(WELCOME_TOUR);
  const [currentStep, setCurrentStep] = useState(0);
  const [dontShowAgain, setDontShowAgain] = useState(false);
  const welcomeCheckedRef = useRef<string | null>(null);

  // Auto-open welcome tour on login/entry if user hasn't opted out
  useEffect(() => {
    if (!isAuthenticated || !user) {
      welcomeCheckedRef.current = null;
      return;
    }
    // No abrir sobre páginas públicas o de login
    if (pathname === '/' || pathname === '/login' || pathname === '/signup' || pathname.startsWith('/carta/')) {
      return;
    }
    // Si el admin aún no completó el asistente de configuración inicial, no superponer el tour
    if (user.role === 'ADMIN' && tenant?.onboardingCompleted === false) {
      return;
    }
    if (welcomeCheckedRef.current === user.id) return;
    welcomeCheckedRef.current = user.id;

    const localKey = `tour_hide_welcome_${user.id}`;
    const hiddenLocally = typeof window !== 'undefined' && localStorage.getItem(localKey) === '1';
    if (!user.hideOnboardingTour && !hiddenLocally) {
      setSteps(WELCOME_TOUR);
      setIsWelcomeMode(true);
      setCurrentStep(0);
      setDontShowAgain(false);
      const t = setTimeout(() => setIsOpen(true), 450);
      return () => clearTimeout(t);
    }
  }, [isAuthenticated, user, tenant?.onboardingCompleted, pathname]);

  const startModuleTour = useCallback(
    (overridePath?: string) => {
      const raw = overridePath ?? pathname;
      const key = raw.replace(/\/+$/, '') || '/dashboard';
      const matched =
        MODULE_TOURS[key] ??
        Object.entries(MODULE_TOURS).find(([k]) => k !== '/' && key.startsWith(k))?.[1] ??
        WELCOME_TOUR;
      setSteps(matched);
      setIsWelcomeMode(false);
      setCurrentStep(0);
      setIsOpen(true);
    },
    [pathname],
  );

  const startWelcomeTour = useCallback(() => {
    setSteps(WELCOME_TOUR);
    setIsWelcomeMode(true);
    setCurrentStep(0);
    setDontShowAgain(Boolean(user?.hideOnboardingTour));
    setIsOpen(true);
  }, [user?.hideOnboardingTour]);

  const closeTour = useCallback(async () => {
    setIsOpen(false);
    if (isWelcomeMode && dontShowAgain && user) {
      if (typeof window !== 'undefined') {
        localStorage.setItem(`tour_hide_welcome_${user.id}`, '1');
      }
      try {
        await api.patch('/auth/profile', { hideOnboardingTour: true });
        await refreshSession();
      } catch {
        // localStorage already persisted preference
      }
    }
  }, [isWelcomeMode, dontShowAgain, user, refreshSession]);

  const nextStep = useCallback(() => {
    if (currentStep < steps.length - 1) {
      setCurrentStep((s) => s + 1);
    } else {
      closeTour();
    }
  }, [currentStep, steps.length, closeTour]);

  const prevStep = useCallback(() => {
    setCurrentStep((s) => Math.max(0, s - 1));
  }, []);

  return (
    <TourContext.Provider
      value={{
        isOpen,
        isWelcomeMode,
        steps,
        currentStep,
        dontShowAgain,
        setDontShowAgain,
        startModuleTour,
        startWelcomeTour,
        nextStep,
        prevStep,
        closeTour,
      }}
    >
      {children}
    </TourContext.Provider>
  );
}

export function useTour(): TourContextType {
  const ctx = useContext(TourContext);
  if (!ctx) {
    return {
      isOpen: false,
      isWelcomeMode: false,
      steps: [],
      currentStep: 0,
      dontShowAgain: false,
      setDontShowAgain: () => {},
      startModuleTour: () => {},
      startWelcomeTour: () => {},
      nextStep: () => {},
      prevStep: () => {},
      closeTour: async () => {},
    };
  }
  return ctx;
}
