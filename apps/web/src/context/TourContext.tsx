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
      'La plataforma se adapta a tu rubro mediante plantillas (Presets): Gastronomía Carta-céntrica, Comercio/Retail, Servicios/Turnos o Híbrido, siempre editables sin perder datos.',
    tip: 'Podés volver a abrir esta guía o el tutorial específico de cualquier pantalla cuando quieras desde el botón ? en la barra superior.',
  },
  {
    title: 'Menú lateral adaptado a tu rubro',
    description:
      'Solo ves los módulos relevantes para tu negocio (con etiquetas dinámicas como Servicios, Socios o Mesas). En escritorio podés arrastrar secciones e ítems para ordenarlos, ajustar el ancho o colapsar el menú.',
    selector: '[data-tour="sidebar"]',
  },
  {
    title: 'Barra superior, Modos de Interfaz y Ayuda',
    description:
      'Arriba tenés acceso rápido al POS, Deshacer/Rehacer (Ctrl+Z / Ctrl+Y), cambio entre Modo Estándar / Tablet / Simplificado, estado de conexión offline, notificaciones y el botón ? con el tutorial de cada pantalla.',
    selector: '[data-tour="topbar"]',
  },
  {
    title: 'Presets por Rubro y Configuración',
    description:
      'En Configuración podés aplicar una plantilla de rubro en 1 clic, activar o desactivar módulos (como Insumos y Stock en Gastronomía), definir modalidades de entrega y configurar tu cuenta.',
    selector: '[data-tour="nav-settings"]',
  },
];

const MODULE_TOURS: Record<string, TourStep[]> = {
  '/dashboard': [
    {
      title: 'Panel Principal (Inicio)',
      description: 'Resumen en tiempo real de tu comercio: ventas del día, estado de caja, alertas de stock bajo y accesos rápidos adaptados a tu perfil de negocio.',
    },
    {
      title: 'Navegación por Módulos',
      description: 'Desde el menú lateral izquierdo entrás a cada módulo. Podés reordenar grupos e ítems arrastrándolos y ocultar módulos que no uses desde Configuración.',
      selector: '[data-tour="sidebar"]',
    },
  ],
  '/pos': [
    {
      title: 'Catálogo adaptado a tu rubro',
      description: 'El POS muestra automáticamente tu Carta Digital (en Gastronomía), tu Inventario/Servicios (en Retail o Servicios) o ambos en modo Híbrido. Buscá por nombre, SKU o código de barras.',
      selector: '[data-tour="pos-catalog"]',
    },
    {
      title: 'Disponibilidad en vivo y Stock Numérico',
      description: 'En ítems de Carta podés pausar/reactivar (Disponible / Agotado) con 1 toque desde la tarjeta. Si el plato tiene stock numérico activo, descuenta automáticamente y se pausa al llegar a 0.',
      selector: '[data-tour="pos-catalog"]',
    },
    {
      title: 'Promociones, Cuotas, Fiado y Pagos Mixtos',
      description: 'En la pestaña Cobrar podés elegir Efectivo, Tarjeta, Transferencia, QR, Fiado / Cta. Cte. en 1 clic, o abrir "Mixto / Cuotas" para combinar medios, aplicar cuotas con/sin interés, recargos/descuentos y propina.',
      selector: '[data-tour="pos-promos"]',
    },
    {
      title: 'Multi-Caja, Stock en Red y Modo Offline',
      description: 'Si pertenecés a una red de sucursales podés consultar stock de otros locales con "Stock red". Además podés cobrar sin internet: las ventas offline emiten ticket provisorio y encolan CAE ARCA al reconectar.',
      selector: '[data-tour="pos-checkout"]',
    },
  ],
  '/mesas': [
    {
      title: 'Mapa Visual de Salón y Sectores',
      description: 'Organizá tus salones (Salón Principal, Patio, Barra), arrastrá mesas para ubicarlas y visualizá en vivo cuáles están Libres, Ocupadas, Reservadas o Esperando cuenta.',
    },
    {
      title: 'Marchas a Cocina y Stock Atómico',
      description: 'Cargá ítems por mesa y envialos al Monitor de Cocina. Al enviar la marcha, el sistema descuenta atómicamente el stock numérico configurado para evitar sobreventa entre mesas.',
    },
    {
      title: 'Unión de mesas y División de cuenta',
      description: 'Podés unir mesas, transferir pedidos, anular ítems (reponiendo stock automáticamente) y dividir el cobro por ítems o partes iguales conectado con Caja.',
    },
  ],
  '/inventory': [
    {
      title: 'Catálogo de Inventario o Servicios del Local',
      description: 'En comercios gestionás productos con SKU y stock; en rubros de Servicios (Peluquería, Estética, Gimnasio) esta pantalla se adapta como Catálogo de Servicios con duración, precio y productos de reventa.',
      selector: '[data-tour="inventory-tabs"]',
    },
    {
      title: 'Productos de Venta vs. Insumos Internos',
      description: 'Usá las pestañas para separar artículos de venta al público de los insumos internos/mantenimiento (ocultos en POS y Carta) y marcar productos para publicar también en la Carta QR.',
      selector: '[data-tour="inventory-tabs"]',
    },
    {
      title: 'Importación, Etiquetas Masivas, Mermas y Listas',
      description: 'Importá desde Excel, imprimí etiquetas con código de barras (A4 o rollo térmico) con el botón "Etiquetas", registrá mermas/desperdicios y gestioná Listas de Precios y Variantes.',
      selector: '[data-tour="inventory-table"]',
    },
  ],
  '/carta': [
    {
      title: 'Carta Digital QR (Flujo Carta-Céntrico)',
      description: 'Cargá platos y bebidas con foto, descripción, etiquetas (Veggie, Sin TACC, Picante, Destacado) y precio. En Gastronomía, el POS y la Carta QR operan directamente desde acá sin exigir inventario tradicional.',
    },
    {
      title: 'Switch Rápido y Stock Numérico Configurable',
      description: 'Cada plato tiene un toque rápido Disponible / Agotado hoy. Además podés activar el Control de Stock Numérico por ítem (ideal para latas, postres o porciones) con contador − / +, alerta de stock bajo y pausa automática en 0.',
    },
    {
      title: 'Carta Pública y Códigos QR',
      description: 'Los platos agotados se muestran grisados con badge "Agotado" para tus clientes. Generá e imprimí QRs por mesa (?mesa=N) o un QR general para Retiro y Delivery.',
    },
  ],
  '/pedidos': [
    {
      title: 'Monitor de Pedidos y Cocina',
      description: 'Gestioná pedidos entrantes de Carta QR, Tienda Online y Mesas en tiempo real por columnas: Nuevos, En preparación y Listos, con avisos automáticos por WhatsApp al cliente.',
    },
    {
      title: 'Disponibilidad rápida en vivo',
      description: 'Usá el botón "Disponibilidad" arriba para abrir el panel rápido de platos y pausar o reactivar ítems en 1 toque directamente desde cocina, sincronizando al instante con Carta QR y POS.',
    },
  ],
  '/abonos': [
    {
      title: 'Catálogo de Planes Reutilizables',
      description: 'Definí planes con monto, frecuencia y límite de clases (ej. 3x semana o Pase Libre). Al crear un abono nuevo, el plan se autocompleta o se guarda automáticamente.',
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
      title: 'Formulario Estructurado',
      description: 'Asigná cliente, servicio, fecha, hora de inicio, duración, profesional opcional y estado del turno.',
    },
  ],
  '/clientes': [
    {
      title: 'Gestión de Clientes / Socios / Pacientes (CRM)',
      description: 'Buscá, creá, editá o eliminá registros con resguardo automático de su historial de ventas, cuenta corriente, turnos y abonos.',
    },
  ],
  '/proveedores': [
    {
      title: 'Proveedores con Validación de Integridad',
      description: 'Administrá tus proveedores, consultá su historial de compras y eliminalos con baja lógica segura si ya tienen compras asociadas.',
    },
  ],
  '/employees': [
    {
      title: 'Equipo, PIN de Caja y Permisos Granulares (RBAC)',
      description: 'El titular aparece protegido en su propia tarjeta. Asigná PIN de 4 dígitos para acceso rápido en caja y permisos granulares (anular ítems, descuentos, caja, mesas, reportes).',
    },
    {
      title: 'RRHH: Fichajes y Liquidación de Nómina',
      description: 'Si tu plan incluye RRHH, gestioná perfiles laborales (fijo/por hora/comisiones/propinas), control de asistencias, reglas impositivas y liquidación de sueldos vinculada a Gastos.',
    },
  ],
  '/franquicias': [
    {
      title: 'Panel Corporativo HQ Multi-Sucursal',
      description: 'Supervisá ventas consolidadas de todas tus sucursales, calculá regalías (royalties) automáticamente y sincronizá el catálogo maestro con opción de bloqueo de precios desde Casa Matriz.',
    },
  ],
  '/settings': [
    {
      title: 'Buscador rápido de Configuración',
      description: 'Usá la barra de búsqueda superior para encontrar cualquier ajuste por palabra clave (ej: cuotas, recargo, afip, whatsapp, horarios, impresora, colores o respaldo).',
    },
    {
      title: 'Precios, Cuotas y Billeteras',
      description: 'En "Precios, Cuotas y Recargos" definís listas de precios, descuentos por efectivo y planes de cuotas. En "Billeteras" vinculás Mercado Pago y tu Alias/CBU.',
    },
    {
      title: 'Plantillas por Rubro, Respaldo y Asistente Inicial',
      description: 'Podés volver a ejecutar el Asistente Inicial en cualquier momento, aplicar presets de rubro sin borrar datos, o descargar un respaldo completo de tu local en Excel/JSON desde "Mi Cuenta".',
    },
  ],
  '/ventas': [
    {
      title: 'Historial de Ventas y Offline',
      description: 'Consultá todas las ventas registradas (incluidas las sincronizadas desde Modo Offline), filtrá por fecha o medio de pago y revisá el detalle de cada ticket.',
    },
    {
      title: 'Estado Fiscal ARCA / Cola de CAE',
      description: 'La columna Estado ARCA muestra en tiempo real si cada venta está Autorizada con CAE, Pendiente en cola, Reintentando o Rechazada, evitando re-emisiones duplicadas.',
    },
  ],
  '/caja': [
    {
      title: 'Multi-Caja: Apertura y Cierre de Turnos',
      description: 'Operá con una o varias terminales de caja simultáneas (Caja 1, Barra, Mostrador). Al cerrar cada turno el sistema compara el efectivo esperado vs. el real.',
    },
    {
      title: 'Ingresos y Egresos Manuales',
      description: 'Registrá retiros de efectivo, pagos a proveedores o ingresos extra para mantener el arqueo siempre exacto.',
    },
  ],
  '/promociones': [
    {
      title: 'Campañas y Descuentos',
      description: 'Creá promociones por porcentaje o monto fijo aplicables a toda la venta, a una categoría o a productos puntuales.',
    },
    {
      title: 'Acumulables en el POS',
      description: 'Las promociones activas aparecen automáticamente en el Punto de Venta y pueden acumularse varias en un mismo ticket.',
    },
  ],
  '/categories': [
    {
      title: 'Categorías de Inventario',
      description: 'Organizá tus productos en categorías claras para filtrar más rápido en el POS, aplicar aumentos masivos y ver reportes por rubro.',
    },
  ],
  '/compras': [
    {
      title: 'Órdenes de Compra',
      description: 'Registrá ingresos de mercadería de tus proveedores para actualizar automáticamente el stock y los costos de tus productos.',
    },
    {
      title: 'Escaneo de Facturas (OCR)',
      description: 'También podés subir o fotografiar facturas de compra para acelerar la carga de ítems al inventario.',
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
      description: 'Emití Facturas y Notas de Crédito A/B/C con CAE y QR oficial local, exportá el Libro IVA Digital (.txt ARCA + Excel) y recibí alertas automáticas antes del vencimiento de tu certificado.',
    },
  ],
  '/cuenta-corriente': [
    {
      title: 'Cuenta Corriente (Fiado)',
      description: 'Gestioná límites de crédito, saldos pendientes y cobros parciales. También podés vender directo a Cuenta Corriente desde el POS tocando "Fiado / Cta. Cte." o desde "Mixto / Cuotas".',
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
      description: 'Registrá devoluciones reintegrando de caja o emitiendo un Vale de cambio automático, y creá Gift Cards utilizables directamente desde el POS.',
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
