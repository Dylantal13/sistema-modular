'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  LogOut,
  ChevronRight,
  ChevronDown,
  Lock,
  PanelLeftClose,
  PanelLeftOpen,
  GripVertical,
  LayoutGrid,
  X,
} from 'lucide-react';
import { MODULE_ICONS } from '@/lib/module-icons';
import { useAuth, type AuthSubscription } from '@/context/AuthContext';
import { clsx } from 'clsx';
import { motion } from 'framer-motion';
import UpgradeModal from './UpgradeModal';
import BrandLogo from '@/components/ui/BrandLogo';
import { PwaInstallButton } from '@/components/pwa/PwaInstallButton';
import { getPlanTierMeta, getRequiredPlanNameForFeature } from '@/lib/plan-catalog';
import { getOrderMonitorIcon, getOrderMonitorLabel } from '@/components/ui/OrderMonitorIcon';
import { resolveDomainLabels } from '@/lib/business-profiles';
import { preloadModuleRoute } from '@/lib/keep-alive-registry';
import { useRealtime } from '@/context/RealtimeContext';
import api from '@/lib/api';
import { useState, useEffect, useMemo, useRef, useCallback } from 'react';

const SIDEBAR_MIN_WIDTH = 216;
const SIDEBAR_MAX_WIDTH = 340;
const SIDEBAR_DEFAULT_WIDTH = 236;

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
}

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  flag: keyof AuthSubscription | null;
  moduleKey?: string;
  adminOnly?: boolean;
  group: 'operacion' | 'catalogo' | 'finanzas' | 'sistema';
}

const GROUPS: { key: NavItem['group']; title: string }[] = [
  { key: 'operacion', title: 'Operación' },
  { key: 'catalogo',  title: 'Catálogo y Stock' },
  { key: 'finanzas',  title: 'Facturación y Finanzas' },
  { key: 'sistema',   title: 'Administración' },
];

const NAV_ITEMS: NavItem[] = [
  // Operación
  { href: '/dashboard',    label: 'Inicio',           icon: MODULE_ICONS['mod:dashboard'],   flag: null,              group: 'operacion' },
  { href: '/pos',          label: 'Punto de Venta',   icon: MODULE_ICONS.hasPOS,             flag: 'hasPOS',          group: 'operacion' },
  { href: '/ecommerce',    label: 'Tienda Online',    icon: MODULE_ICONS.hasEcommerce,       flag: 'hasEcommerce',    group: 'operacion' },
  { href: '/mesas',        label: 'Mesas',            icon: MODULE_ICONS.hasTables,          flag: 'hasTables',       group: 'operacion' },
  { href: '/pedidos',      label: 'Pedidos',          icon: MODULE_ICONS['mod:pedidos'],     flag: 'hasOnlineOrders', moduleKey: 'mod:pedidos', group: 'operacion' },
  { href: '/clientes',     label: 'Clientes',         icon: MODULE_ICONS.hasCRM,             flag: 'hasCRM',          group: 'operacion' },
  { href: '/rutas',        label: 'Rutas',            icon: MODULE_ICONS.hasRoutes,          flag: 'hasRoutes',       group: 'operacion' },
  { href: '/billing',      label: 'Facturación ARCA', icon: MODULE_ICONS.hasBilling,         flag: 'hasBilling',      group: 'operacion' },
  { href: '/promociones',  label: 'Descuentos',       icon: MODULE_ICONS['mod:promociones'], flag: null,              moduleKey: 'mod:promociones', group: 'operacion' },
  { href: '/ventas',       label: 'Ventas',           icon: MODULE_ICONS['mod:ventas'],      flag: 'hasPOS',          moduleKey: 'mod:ventas', group: 'operacion' },
  { href: '/caja',         label: 'Caja',             icon: MODULE_ICONS.hasCashRegister,    flag: 'hasCashRegister', group: 'operacion' },
  { href: '/turnos',       label: 'Turnos',           icon: MODULE_ICONS.hasAppointments,    flag: 'hasAppointments', group: 'operacion' },
  { href: '/live',         label: 'Panel en Vivo',    icon: MODULE_ICONS.hasLiveDashboard,   flag: 'hasLiveDashboard',group: 'operacion' },

  // Catálogo y Stock
  { href: '/inventory',    label: 'Inventario',       icon: MODULE_ICONS['mod:inventory'],   flag: null,              moduleKey: 'mod:inventory', group: 'catalogo' },
  { href: '/carta',        label: 'Carta Digital QR', icon: MODULE_ICONS.hasMenu,            flag: 'hasMenu',         group: 'catalogo' },
  { href: '/proveedores',  label: 'Proveedores',      icon: MODULE_ICONS.hasSuppliers,       flag: 'hasSuppliers',    adminOnly: true, group: 'catalogo' },
  { href: '/compras',      label: 'Compras',          icon: MODULE_ICONS['mod:compras'],     flag: 'hasSuppliers',    moduleKey: 'mod:compras', group: 'catalogo' },
  { href: '/pedidos-auto', label: 'Reposición',       icon: MODULE_ICONS.hasAutoPurchases,   flag: 'hasAutoPurchases',adminOnly: true, group: 'catalogo' },
  { href: '/expiry',       label: 'Vencimientos',     icon: MODULE_ICONS.hasExpiry,          flag: 'hasExpiry',       group: 'catalogo' },

  // Facturación y Finanzas
  { href: '/abonos',           label: 'Abonos / Cuotas',  icon: MODULE_ICONS['mod:abonos'],       flag: 'hasCRM',              moduleKey: 'mod:abonos', group: 'finanzas' },
  { href: '/devoluciones',     label: 'Devoluciones',     icon: MODULE_ICONS.hasReturns,          flag: 'hasReturns',          group: 'finanzas' },
  { href: '/gastos',           label: 'Gastos',           icon: MODULE_ICONS.hasExpenses,         flag: 'hasExpenses',         adminOnly: true, group: 'finanzas' },
  { href: '/stats',            label: 'Estadísticas y Finanzas', icon: MODULE_ICONS.hasStats, flag: 'hasStats', group: 'finanzas' },

  // Administración
  { href: '/employees',                label: 'Personal y RRHH',     icon: MODULE_ICONS['mod:employees'],   flag: null,               moduleKey: 'mod:employees', adminOnly: true, group: 'sistema' },
  { href: '/franquicias',              label: 'Franquicias',         icon: MODULE_ICONS['mod:franquicias'], flag: null,               moduleKey: 'mod:franquicias', adminOnly: true, group: 'sistema' },
  { href: '/notificaciones', label: 'Alertas',           icon: MODULE_ICONS.hasNotifications,   flag: 'hasNotifications', adminOnly: true, group: 'sistema' },
  { href: '/audit',          label: 'Auditoría',         icon: MODULE_ICONS['mod:audit'],       flag: null,               moduleKey: 'mod:audit', adminOnly: true, group: 'sistema' },
  { href: '/settings',       label: 'Configuración',     icon: MODULE_ICONS['mod:settings'],    flag: null,               adminOnly: true, group: 'sistema' },
];

export default function Sidebar({ isOpen, onClose }: SidebarProps) {
  const { user, tenant, subscription, logout } = useAuth();
  const pathname = usePathname();
  const [upgradeModal, setUpgradeModal] = useState<{ feature: string; planName: string } | null>(null);
  const [showLocked, setShowLocked] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [activeEmpTab, setActiveEmpTab] = useState<'team' | 'attendance'>('team');

  // ── Drag & Drop ordering for groups and items within each group ──────────
  type GroupKey = NavItem['group'];
  const defaultGroupOrder: GroupKey[] = ['operacion', 'catalogo', 'finanzas', 'sistema'];
  const [groupOrder, setGroupOrder] = useState<GroupKey[]>(defaultGroupOrder);
  const [itemOrders, setItemOrders] = useState<Partial<Record<GroupKey, string[]>>>({});

  const [dragState, setDragState] = useState<
    | { type: 'group'; groupKey: GroupKey }
    | { type: 'item'; groupKey: GroupKey; href: string }
    | null
  >(null);
  const [dropTarget, setDropTarget] = useState<
    | { type: 'group'; groupKey: GroupKey }
    | { type: 'item'; groupKey: GroupKey; href: string }
    | null
  >(null);

  const storageKey = user?.id ? `sidebar_layout_${user.id}` : 'sidebar_layout_default';

  useEffect(() => {
    try {
      if (localStorage.getItem('sidebar_collapsed') === '1') {
        setCollapsed(true);
      }
    } catch {}
  }, []);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as {
        groupOrder?: GroupKey[];
        itemOrders?: Partial<Record<GroupKey, string[]>>;
      };
      if (Array.isArray(parsed.groupOrder) && parsed.groupOrder.length > 0) {
        const merged = [
          ...parsed.groupOrder.filter((g) => defaultGroupOrder.includes(g)),
          ...defaultGroupOrder.filter((g) => !parsed.groupOrder!.includes(g)),
        ];
        setGroupOrder(merged);
      }
      if (parsed.itemOrders && typeof parsed.itemOrders === 'object') {
        setItemOrders(parsed.itemOrders);
      }
    } catch {}
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  const persistLayout = (nextGroups: GroupKey[], nextItems: Partial<Record<GroupKey, string[]>>) => {
    try {
      localStorage.setItem(storageKey, JSON.stringify({ groupOrder: nextGroups, itemOrders: nextItems }));
    } catch {}
  };

  const reorderArray = <T,>(arr: T[], fromItem: T, toItem: T): T[] => {
    const fromIdx = arr.indexOf(fromItem);
    const toIdx = arr.indexOf(toItem);
    if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return arr;
    const copy = [...arr];
    const [moved] = copy.splice(fromIdx, 1);
    copy.splice(toIdx, 0, moved);
    return copy;
  };

  const orderedGroups = useMemo(() => {
    const map = new Map(GROUPS.map((g) => [g.key, g]));
    return groupOrder.map((k) => map.get(k)!).filter(Boolean);
  }, [groupOrder]);

  const handleGroupDrop = (targetGroup: GroupKey) => {
    if (!dragState || dragState.type !== 'group' || dragState.groupKey === targetGroup) return;
    const nextGroups = reorderArray(groupOrder, dragState.groupKey, targetGroup);
    setGroupOrder(nextGroups);
    persistLayout(nextGroups, itemOrders);
    setDragState(null);
    setDropTarget(null);
  };

  const handleItemDrop = (groupKey: GroupKey, targetHref: string, currentGroupHrefs: string[]) => {
    if (!dragState || dragState.type !== 'item' || dragState.groupKey !== groupKey || dragState.href === targetHref) {
      return;
    }
    const nextHrefs = reorderArray(currentGroupHrefs, dragState.href, targetHref);
    const nextItems = { ...itemOrders, [groupKey]: nextHrefs };
    setItemOrders(nextItems);
    persistLayout(groupOrder, nextItems);
    setDragState(null);
    setDropTarget(null);
  };

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('sidebar_collapsed', next ? '1' : '0');
      } catch {}
      return next;
    });
  };

  const disabledSet = new Set(tenant?.disabledModules ?? []);
  const isGastroSidebar = tenant?.businessProfile === 'GASTRONOMY' || tenant?.businessProfile === 'HYBRID';
  const pedidosVisible = Boolean(
    !disabledSet.has('mod:pedidos') &&
    (isGastroSidebar
      ? subscription?.hasOnlineOrders && !disabledSet.has('hasMenu')
      : subscription?.hasOnlineOrders || subscription?.hasEcommerce),
  );
  const [pendingOrdersCount, setPendingOrdersCount] = useState<number>(0);

  const fetchPendingOrdersCount = useCallback(async () => {
    if (!pedidosVisible) {
      setPendingOrdersCount(0);
      return;
    }
    try {
      const { data } = await api.get<Array<{ status: string }>>('/menu/orders');
      if (Array.isArray(data)) {
        setPendingOrdersCount(data.filter((o) => o.status === 'PENDING').length);
      }
    } catch {
      // silent
    }
  }, [pedidosVisible]);

  useEffect(() => {
    fetchPendingOrdersCount();
    if (!pedidosVisible) return;
    const id = setInterval(fetchPendingOrdersCount, 30_000);
    return () => clearInterval(id);
  }, [fetchPendingOrdersCount, pedidosVisible]);

  useRealtime(['kds:updated', 'menu:updated', 'sale:created'], () => {
    fetchPendingOrdersCount();
  });

  // Si el comercio contrató SOLO Carta Digital (hasMenu sin hasPOS), ocultar Inventario/Categorías redundantes
  const isMenuOnly = Boolean(subscription?.hasMenu && !subscription?.hasPOS);
  const dynamicNavItems = useMemo(() => {
    const MonitorIcon = getOrderMonitorIcon(tenant?.orderMonitorIcon, tenant?.businessProfile);
    const monitorLabel = getOrderMonitorLabel(tenant?.orderMonitorIcon, tenant?.businessProfile);
    const domainLabels = resolveDomainLabels(tenant?.businessPreset, tenant?.businessProfile);
    return NAV_ITEMS.map((item) => {
      if (item.href === '/pedidos') return { ...item, icon: MonitorIcon, label: monitorLabel };
      if (item.href === '/inventory') return { ...item, label: domainLabels.inventoryLabel };
      if (item.href === '/clientes') return { ...item, label: domainLabels.clientsLabel };
      if (item.href === '/mesas') return { ...item, label: domainLabels.tablesLabel };
      return item;
    });
  }, [tenant?.orderMonitorIcon, tenant?.businessProfile, tenant?.businessPreset]);

  const employeeAllowedSet = useMemo(
    () => new Set(tenant?.employeeAllowedModules ?? ['hasPOS', 'mod:inventory', 'hasMenu']),
    [tenant?.employeeAllowedModules],
  );

  const roleFiltered = dynamicNavItems.filter((item) => {
    if (item.adminOnly && user?.role !== 'ADMIN') return false;
    if (isMenuOnly && (item.href === '/inventory' || item.href === '/categories' || item.href === '/franquicias')) return false;
    if (item.href === '/franquicias' && disabledSet.has('hasFranchise')) return false;
    if (item.href === '/mesas' && tenant?.operatesWithTables === false) return false;
    if (item.href === '/turnos' && tenant?.businessProfile === 'GASTRONOMY') return false;
    if (item.href === '/ecommerce' && tenant?.businessProfile === 'GASTRONOMY') return false;
    if (item.href === '/carta' && tenant?.businessProfile !== 'GASTRONOMY' && tenant?.businessProfile !== 'HYBRID') return false;
    if (item.href === '/pedidos') {
      const isGastro = tenant?.businessProfile === 'GASTRONOMY' || tenant?.businessProfile === 'HYBRID';
      if (isGastro && disabledSet.has('hasMenu')) return false;
      if (!isGastro && !subscription?.hasOnlineOrders && disabledSet.has('hasEcommerce')) return false;
    }
    // Ocultar módulos que el propio comercio desactivó en Configuración > Módulos de tu plan
    if (item.flag && item.href !== '/pedidos' && disabledSet.has(String(item.flag))) return false;
    if (item.moduleKey && disabledSet.has(item.moduleKey)) return false;
    // Restricción dinámica por módulo para empleados (configurable en Configuración > Módulos)
    if (user?.role === 'EMPLOYEE') {
      const empKey = item.moduleKey ?? (item.flag ? String(item.flag) : null);
      const routesActive = Boolean(subscription?.hasRoutes && !disabledSet.has('hasRoutes'));
      if (empKey === 'mod:pedidos' && routesActive) return true;
      if (!empKey || !employeeAllowedSet.has(empKey)) return false;
    }
    return true;
  });

  const isLocked = (item: NavItem) => {
    if (!item.flag || !subscription) return false;
    if (item.href === '/pedidos') {
      const isGastro = tenant?.businessProfile === 'GASTRONOMY' || tenant?.businessProfile === 'HYBRID';
      return isGastro
        ? !(subscription.hasMenu && subscription.hasOnlineOrders)
        : !(subscription.hasOnlineOrders || subscription.hasEcommerce || subscription.hasRoutes);
    }
    if (item.href === '/stats') {
      return !(subscription.hasStats || subscription.hasFinancialReports);
    }
    return subscription[item.flag] !== true;
  };

  const activeItems = roleFiltered.filter((i) => !isLocked(i));
  const lockedItems = roleFiltered.filter((i) => isLocked(i));

  const activeTier = getPlanTierMeta(subscription?.planName || subscription?.plan);
  const planLabel = `Plan ${activeTier.shortName || activeTier.name}`;

  return (
    <>
      {isOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-xs md:hidden"
          onClick={onClose}
          aria-hidden
        />
      )}

      <aside
        data-tour="sidebar"
        className={clsx(
          'flex flex-col bg-navy-light/95 border-r border-ivory/10 transition-all duration-200',
          collapsed ? 'w-64 md:w-[76px]' : 'w-64',
          'md:relative md:flex md:flex-shrink-0',
          isOpen ? 'fixed inset-y-0 left-0 z-50 shadow-2xl md:relative' : 'hidden md:relative md:flex',
        )}
      >
        {/* Brand + Collapse Toggle */}
        <div
          className={clsx(
            'h-16 flex items-center border-b border-ivory/10 flex-shrink-0 transition-all',
            collapsed ? 'justify-center px-2 md:gap-1' : 'justify-between gap-2 px-4',
          )}
        >
          <div className={clsx('flex items-center gap-2.5 min-w-0 flex-1', collapsed && 'md:hidden')}>
            <BrandLogo size="sm" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-ivory truncate leading-tight">
                {tenant?.name ?? 'Prisma POS'}
              </p>
              <Link
                href="/settings?section=plan"
                onClick={() => {
                  onClose();
                  if (typeof window !== 'undefined') {
                    window.dispatchEvent(new CustomEvent('prisma:settings-section', { detail: { section: 'plan' } }));
                  }
                }}
                title="Ver o mejorar tu plan actual"
                className={clsx(
                  'inline-flex items-center mt-0.5 px-1.5 py-0.5 border text-[10px] font-bold rounded leading-none tracking-wide uppercase whitespace-nowrap flex-shrink-0 hover:opacity-90 transition-opacity',
                  activeTier.badgeClass,
                )}
              >
                {planLabel}
              </Link>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar menú"
            className="md:hidden inline-flex items-center justify-center p-2 rounded-xl text-ivory/55 hover:text-ivory hover:bg-white/10 transition-colors flex-shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={toggleCollapsed}
            title={collapsed ? 'Expandir menú lateral' : 'Colapsar menú lateral'}
            aria-label={collapsed ? 'Expandir menú lateral' : 'Colapsar menú lateral'}
            className="hidden md:inline-flex items-center justify-center p-2 rounded-xl text-ivory/45 hover:text-gold hover:bg-white/5 transition-colors flex-shrink-0"
          >
            {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
        </div>

        {/* Navigation agrupada por secciones (arrastrable: grupos y módulos dentro de cada grupo) */}
        <nav className={clsx('flex-1 overflow-y-auto py-4 space-y-5', collapsed ? 'px-2' : 'px-3')}>
          {orderedGroups.map((group) => {
            const rawItems = activeItems.filter((i) => i.group === group.key);
            if (rawItems.length === 0) return null;

            const savedOrder = itemOrders[group.key] ?? [];
            const items = [...rawItems].sort((a, b) => {
              const ia = savedOrder.indexOf(a.href);
              const ib = savedOrder.indexOf(b.href);
              if (ia === -1 && ib === -1) return 0;
              if (ia === -1) return 1;
              if (ib === -1) return -1;
              return ia - ib;
            });
            const currentHrefs = items.map((i) => i.href);

            const isGroupDragging = dragState?.type === 'group' && dragState.groupKey === group.key;
            const isGroupDropTarget =
              dropTarget?.type === 'group' &&
              dropTarget.groupKey === group.key &&
              dragState?.type === 'group' &&
              dragState.groupKey !== group.key;

            return (
              <div
                key={group.key}
                onDragOver={(e) => {
                  if (dragState?.type === 'group') {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (dropTarget?.type !== 'group' || dropTarget.groupKey !== group.key) {
                      setDropTarget({ type: 'group', groupKey: group.key });
                    }
                  }
                }}
                onDrop={(e) => {
                  if (dragState?.type === 'group') {
                    e.preventDefault();
                    handleGroupDrop(group.key);
                  }
                }}
                className={clsx(
                  'rounded-xl transition-all',
                  isGroupDragging && 'opacity-45',
                  isGroupDropTarget && 'ring-1 ring-gold/50 bg-gold/5 pt-1',
                )}
              >
                {!collapsed ? (
                  <div
                    draggable
                    onDragStart={(e) => {
                      e.stopPropagation();
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', `group:${group.key}`);
                      setDragState({ type: 'group', groupKey: group.key });
                    }}
                    onDragEnd={() => {
                      setDragState(null);
                      setDropTarget(null);
                    }}
                    title="Arrastrá para cambiar el orden de este grupo"
                    className="group/hdr flex items-center justify-between px-2 py-1 mb-1 rounded-lg md:cursor-grab md:active:cursor-grabbing hover:bg-white/5 transition-colors select-none"
                  >
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-ivory/40 group-hover/hdr:text-gold/80 transition-colors truncate">
                      {group.title}
                    </p>
                    <GripVertical className="hidden md:block w-3 h-3 text-gold/70 opacity-0 group-hover/hdr:opacity-100 transition-opacity flex-shrink-0" />
                  </div>
                ) : (
                  <div className="hidden md:block h-px bg-ivory/10 mx-2 mb-2" />
                )}
                <div className="space-y-0.5">
                  {items.map((item) => {
                    const [baseHref, queryHref] = item.href.split('?');
                    const isActive =
                      baseHref === '/employees'
                        ? pathname === '/employees' && (queryHref ? activeEmpTab === 'attendance' : activeEmpTab === 'team')
                        : pathname === item.href || (item.href !== '/dashboard' && pathname.startsWith(item.href));
                    const Icon = item.icon;
                    const isItemDragging =
                      dragState?.type === 'item' &&
                      dragState.groupKey === group.key &&
                      dragState.href === item.href;
                    const isItemDropTarget =
                      dropTarget?.type === 'item' &&
                      dropTarget.groupKey === group.key &&
                      dropTarget.href === item.href &&
                      dragState?.type === 'item' &&
                      dragState.groupKey === group.key &&
                      dragState.href !== item.href;

                    return (
                      <div
                        key={item.href}
                        draggable={!collapsed}
                        onDragStart={(e) => {
                          e.stopPropagation();
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/plain', `item:${group.key}:${item.href}`);
                          setDragState({ type: 'item', groupKey: group.key, href: item.href });
                        }}
                        onDragOver={(e) => {
                          if (dragState?.type === 'item' && dragState.groupKey === group.key) {
                            e.preventDefault();
                            e.stopPropagation();
                            e.dataTransfer.dropEffect = 'move';
                            if (dropTarget?.type !== 'item' || dropTarget.href !== item.href) {
                              setDropTarget({ type: 'item', groupKey: group.key, href: item.href });
                            }
                          }
                        }}
                        onDrop={(e) => {
                          if (dragState?.type === 'item' && dragState.groupKey === group.key) {
                            e.preventDefault();
                            e.stopPropagation();
                            handleItemDrop(group.key, item.href, currentHrefs);
                          }
                        }}
                        onDragEnd={() => {
                          setDragState(null);
                          setDropTarget(null);
                        }}
                        className={clsx(
                          'relative rounded-xl transition-all',
                          isItemDragging && 'opacity-40',
                          isItemDropTarget && 'border-t-2 border-gold',
                        )}
                      >
                        <Link
                          href={item.href}
                          onClick={() => {
                            if (baseHref === '/employees') {
                              const nextTab = queryHref ? 'attendance' : 'team';
                              setActiveEmpTab(nextTab);
                              window.dispatchEvent(new CustomEvent('sm:employees-tab', { detail: nextTab }));
                            }
                            onClose();
                          }}
                          onMouseEnter={() => preloadModuleRoute(item.href)}
                          onFocus={() => preloadModuleRoute(item.href)}
                          draggable={false}
                          title={collapsed ? item.label : undefined}
                          data-tour={item.href === '/settings' ? 'nav-settings' : undefined}
                          className={clsx(
                            'relative group flex items-center rounded-xl text-sm font-medium transition-colors duration-150',
                            collapsed ? 'justify-center px-2 py-2.5 md:gap-0 gap-3' : 'gap-2.5 px-2.5 py-2',
                            isActive
                              ? 'text-gold'
                              : 'text-ivory/60 hover:text-ivory hover:bg-white/5',
                          )}
                        >
                          {isActive && (
                            <motion.span
                              layoutId="sidebarActivePill"
                              transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                              className="absolute inset-0 rounded-xl bg-gold/12 border border-gold/25 shadow-sm"
                            />
                          )}
                          <Icon className={clsx('relative z-10 w-4 h-4 flex-shrink-0', isActive ? 'text-gold' : 'text-ivory/40 group-hover:text-ivory/80')} />
                          {item.href === '/pedidos' && pendingOrdersCount > 0 && collapsed && (
                            <span
                              title={`${pendingOrdersCount} pedido(s) pendiente(s)`}
                              className="hidden md:flex absolute top-1 right-1 z-20 min-w-[16px] h-4 px-1 rounded-full bg-red-500 text-white text-[9px] font-extrabold items-center justify-center shadow ring-2 ring-navy-light animate-pulse"
                            >
                              {pendingOrdersCount > 99 ? '99+' : pendingOrdersCount}
                            </span>
                          )}
                          <span className={clsx('relative z-10 flex-1 truncate', collapsed && 'md:hidden')}>{item.label}</span>
                          {item.href === '/pedidos' && pendingOrdersCount > 0 && (
                            <span
                              title={`${pendingOrdersCount} pedido(s) pendiente(s)`}
                              className={clsx(
                                'relative z-10 inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-red-500 text-white text-[10px] font-extrabold tabular-nums shadow-sm shadow-red-500/40 animate-pulse flex-shrink-0',
                                collapsed && 'md:hidden',
                              )}
                            >
                              {pendingOrdersCount > 99 ? '99+' : pendingOrdersCount}
                            </span>
                          )}
                          {!collapsed && (
                            <GripVertical className="hidden md:block relative z-10 w-3 h-3 text-ivory/40 opacity-0 group-hover:opacity-100 cursor-grab flex-shrink-0 transition-opacity" />
                          )}
                          {isActive && <ChevronRight className={clsx('relative z-10 w-3.5 h-3.5 text-gold/60 flex-shrink-0', collapsed && 'md:hidden')} />}
                        </Link>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {/* Módulos disponibles para upgrade (solo ADMIN, colapsado por defecto) */}
          {user?.role === 'ADMIN' && lockedItems.length > 0 && !collapsed && (
            <div className="pt-2 border-t border-ivory/10">
              <button
                type="button"
                onClick={() => setShowLocked((v) => !v)}
                className="w-full flex items-center justify-between px-3 py-2 text-xs font-medium text-ivory/45 hover:text-gold transition-colors rounded-xl hover:bg-white/5"
              >
                <span className="flex items-center gap-2">
                  Más módulos ({lockedItems.length})
                </span>
                <ChevronDown className={clsx('w-3.5 h-3.5 transition-transform', showLocked && 'rotate-180')} />
              </button>
              {showLocked && (
                <div className="mt-1 space-y-0.5">
                  {lockedItems.map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.href}
                        onClick={() =>
                          setUpgradeModal({
                            feature: item.label,
                            planName: getRequiredPlanNameForFeature(item.flag ? String(item.flag) : null),
                          })
                        }
                        className="flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-medium w-full text-left text-ivory/35 hover:text-ivory/60 hover:bg-white/5 transition-colors"
                      >
                        <Icon className="w-3.5 h-3.5 flex-shrink-0 opacity-60" />
                        <span className="flex-1 truncate">{item.label}</span>
                        <Lock className="w-3 h-3 opacity-50 flex-shrink-0" />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </nav>

        {/* User footer + instalar Prisma POS */}
        <div className={clsx('border-t border-ivory/10 flex-shrink-0 space-y-2', collapsed ? 'p-2' : 'p-3')}>
          <PwaInstallButton variant="sidebar" collapsed={collapsed} />
          <div className={clsx('flex items-center rounded-xl bg-white/5', collapsed ? 'justify-center p-2' : 'gap-2 px-2 py-1.5')}>
            <Link
              href="/settings?section=account"
              onClick={() => {
                onClose();
                if (typeof window !== 'undefined') {
                  window.dispatchEvent(new CustomEvent('prisma:settings-section', { detail: { section: 'account', accountTab: 'profile' } }));
                }
              }}
              title={collapsed ? `${user?.name ?? ''} — Ir a Mi cuenta` : 'Ir a Mi cuenta'}
              className={clsx(
                'flex items-center min-w-0 rounded-lg hover:bg-white/5 transition-colors group',
                collapsed ? 'justify-center' : 'flex-1 gap-2.5 py-0.5 pr-1',
              )}
            >
              <div className="w-8 h-8 bg-gradient-to-br from-gold to-gold-dark rounded-full overflow-hidden flex items-center justify-center text-navy text-xs font-bold flex-shrink-0 group-hover:ring-2 group-hover:ring-gold/50 transition-all">
                {user?.avatarUrl ? (
                  <img src={user.avatarUrl} alt={user.name} className="w-full h-full object-cover" />
                ) : (
                  user?.name?.charAt(0).toUpperCase() ?? '?'
                )}
              </div>
              <div className={clsx('flex-1 min-w-0', collapsed && 'md:hidden')}>
                <p className="text-xs font-semibold text-ivory group-hover:text-gold truncate transition-colors">{user?.name}</p>
                <p className="text-[10px] text-ivory/45 truncate">{user?.role === 'ADMIN' ? 'Administrador' : 'Empleado'}</p>
              </div>
            </Link>
            <button
              onClick={() => {
                onClose();
                logout();
              }}
              title="Cerrar sesión"
              className={clsx('p-1.5 text-ivory/40 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors flex-shrink-0', collapsed && 'md:hidden')}
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {upgradeModal && (
        <UpgradeModal
          open={true}
          featureName={upgradeModal.feature}
          requiredPlanName={upgradeModal.planName}
          onClose={() => setUpgradeModal(null)}
        />
      )}
    </>
  );
}
