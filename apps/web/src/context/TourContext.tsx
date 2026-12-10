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
    title: 'Bienvenido a Sistema Modular',
    description:
      'Este recorrido rápido te muestra cómo navegar por tu comercio, registrar ventas, controlar stock y gestionar clientes.',
    tip: 'Podés volver a abrir esta guía o el tutorial de cualquier módulo cuando quieras desde el botón ? en la barra superior.',
  },
  {
    title: 'Menú lateral personalizable',
    description:
      'Desde la barra izquierda accedés a todos los módulos activos de tu plan. En escritorio podés arrastrar secciones e ítems para reordenarlos, ajustar el ancho desde el borde derecho o colapsarla.',
    selector: '[data-tour="sidebar"]',
  },
  {
    title: 'Barra superior, Deshacer/Rehacer y Ayuda',
    description:
      'Arriba tenés acceso rápido al POS, controles de Deshacer/Rehacer (Ctrl+Z / Ctrl+Y), cambio de tema, notificaciones y el botón ? con la guía específica de cada pantalla.',
    selector: '[data-tour="topbar"]',
  },
  {
    title: 'Personalizá tu comercio en Configuración',
    description:
      'Activá o desactivá módulos, configurá si trabajás con mesas o solo retiro/delivery y editá tu perfil con seguridad desde Configuración.',
    selector: '[data-tour="nav-settings"]',
  },
];

const MODULE_TOURS: Record<string, TourStep[]> = {
  '/dashboard': [
    {
      title: 'Panel Principal (Inicio)',
      description: 'Acá ves el resumen general de tu comercio: ventas del día, alertas de stock bajo, accesos rápidos y actividad reciente.',
    },
    {
      title: 'Navegación por Módulos',
      description: 'Desde el menú lateral izquierdo entrás a cada módulo. En escritorio podés arrastrar secciones e ítems para ordenarlos a tu gusto y ajustar el ancho desde el borde.',
      selector: '[data-tour="sidebar"]',
    },
  ],
  '/pos': [
    {
      title: 'Punto de Venta (POS)',
      description: 'Buscá productos por nombre o SKU, filtrá por categoría y hacé clic para sumarlos al ticket.',
      selector: '[data-tour="pos-catalog"]',
    },
    {
      title: 'Promociones acumulables y Descuentos',
      description: 'Podés seleccionar múltiples promociones simultáneas: sus descuentos se combinan automáticamente sin pisar tus notas libres.',
      selector: '[data-tour="pos-promos"]',
    },
    {
      title: 'Control de Caja y Cobro',
      description: 'Antes de cobrar, el sistema verifica si tenés la caja abierta. Elegí el medio de pago, agregá notas libres y presioná Cobrar.',
      selector: '[data-tour="pos-checkout"]',
    },
  ],
  '/inventory': [
    {
      title: 'Productos de Venta vs. Insumos Internos',
      description: 'Usá las pestañas para separar artículos de venta al público de los insumos internos/mantenimiento (que nunca aparecen en POS ni Devoluciones).',
      selector: '[data-tour="inventory-tabs"]',
    },
    {
      title: 'Acciones rápidas y edición',
      description: 'Cada fila cuenta con botones explícitos para editar o eliminar con confirmación previa y soporte de Deshacer (Ctrl+Z).',
      selector: '[data-tour="inventory-table"]',
    },
  ],
  '/carta': [
    {
      title: 'Carta Digital QR',
      description: 'Configurá las categorías y platos visibles para tus clientes en el menú digital.',
    },
    {
      title: 'Códigos QR de Mesas',
      description: 'Cada QR lleva el número de mesa en la URL para autocompletar el pedido. Si tu comercio no opera con mesas, podés desactivarlas en Configuración.',
    },
  ],
  '/pedidos': [
    {
      title: 'Monitor de Pedidos / Cocina',
      description: 'Gestioná los pedidos entrantes en tiempo real por columnas: Nuevos, En preparación y Listos, totalmente desacoplado de la edición de la carta.',
    },
  ],
  '/abonos': [
    {
      title: 'Catálogo de Planes Reutilizables',
      description: 'Definí planes con monto, frecuencia y límite de clases (ej. 3x semana o Pase Libre). Al crear un abono nuevo, el plan se autocompleta o se guarda automáticamente.',
    },
    {
      title: 'Control de Asistencias (Check-in)',
      description: 'Registrá el ingreso diario de cada cliente con validación visual del estado de su cuota y contador de clases consumidas.',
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
      title: 'Gestión de Clientes (CRM)',
      description: 'Buscá, creá, editá o eliminá clientes con resguardo automático de su historial de ventas, turnos y abonos.',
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
      title: 'Titular y Equipo de Trabajo',
      description: 'El titular/administrador principal aparece protegido en su propia tarjeta. A tus empleados podés editarlos o eliminarlos revocando su acceso al instante.',
    },
  ],
  '/settings': [
    {
      title: 'Mi Cuenta y Seguridad',
      description: 'Editá tu nombre, email, contraseña o PIN operativo confirmando con tu contraseña actual y código de verificación.',
    },
    {
      title: 'Modalidades de Entrega y Módulos',
      description: 'Definí si tu comercio trabaja con mesas, retiro o delivery, y activá/desactivá módulos organizados por categoría.',
    },
  ],
  '/ventas': [
    {
      title: 'Historial de Ventas',
      description: 'Consultá todas las ventas registradas, filtrá por fecha o medio de pago y revisá el detalle de cada ticket.',
    },
    {
      title: 'Comprobantes y Facturación',
      description: 'Desde cada venta podés ver o emitir comprobantes (remito, manual o factura electrónica ARCA) y reimprimir tickets.',
    },
  ],
  '/caja': [
    {
      title: 'Apertura y Cierre de Caja',
      description: 'Iniciá tu jornada abriendo la caja con el efectivo inicial. Al finalizar, cerrá el turno para comparar el monto esperado vs. el real.',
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
      title: 'Facturación Electrónica ARCA / AFIP',
      description: 'Emití facturas electrónicas con CAE y revisá el estado de la cola de comprobantes pendientes.',
    },
  ],
  '/cuenta-corriente': [
    {
      title: 'Cuenta Corriente de Clientes',
      description: 'Gestioná límites de crédito, saldos pendientes y registrá pagos parciales o totales con historial detallado.',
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
      title: 'Devoluciones y Reposición de Stock',
      description: 'Registrá devoluciones de productos de venta indicando el motivo y el N° de venta original: el stock se repone automáticamente.',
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
  const { user, isAuthenticated, refreshSession } = useAuth();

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
  }, [isAuthenticated, user, pathname]);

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
