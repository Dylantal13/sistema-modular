'use client';

import { createContext, useContext, useState, useEffect, useCallback, useRef, ReactNode } from 'react';
import axios from 'axios';
import api, { invalidateApiCache } from '@/lib/api';

// ── Types ───────────────────────────────────────────────────────────────────

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: 'ADMIN' | 'EMPLOYEE' | 'FRANCHISE_ADMIN';
  hideOnboardingTour?: boolean;
  avatarUrl?: string | null;
  permissions?: string[];
  uiMode?: 'STANDARD' | 'TABLET' | 'SIMPLIFIED';
  franchiseId?: string | null;
}

export interface AuthTenant {
  id: string;
  name: string;
  slug: string;
  address?: string | null;
  phone?: string | null;
  logoUrl?: string | null;
  disabledModules?: string[];
  employeeAllowedModules?: string[];
  operatesWithTables?: boolean;
  deliveryModes?: string[];
  deliveryConfig?: {
    catalogOnly?: boolean;
    province?: string | null;
    isPerceptionAgent?: boolean;
    perceptionIibbRate?: number;
    perceptionIvaRate?: number;
    pickupEnabled?: boolean;
    pickupInstructions?: string;
    deliveryEnabled?: boolean;
    coverageArea?: string;
    feeMode?: 'FREE' | 'FIXED' | 'COORDINATE';
    fixedFee?: number;
    freeAbove?: number | null;
    minOrder?: number | null;
    estimatedTime?: string;
    whatsappNumber?: string;
    allowMpOnline?: boolean;
    zones?: Array<{ id: string; name: string; fee: number; estimatedTime?: string }>;
  } | null;
  bookingConfig?: {
    slotIntervalMin?: number;
    maxConcurrentBookings?: number;
    includeServices?: boolean;
  } | null;
  businessProfile?: 'RETAIL' | 'GASTRONOMY' | 'SERVICES' | 'HYBRID';
  businessPreset?: string | null;
  posCatalogSource?: 'INVENTORY' | 'MENU' | 'BOTH';
  posTurnEnabled?: boolean;
  orderMonitorIcon?: 'chef' | 'package' | 'clipboard' | 'bell' | 'truck' | 'bag';
  menuBannerUrl?: string | null;
  menuSubtitle?: string | null;
  menuAccentColor?: string | null;
  menuTheme?: 'DARK' | 'LIGHT';
  menuPromoTitle?: string | null;
  customProductTags?: string[];
  themeAccentColor?: string | null;
  ticketPaperSize?: '58mm' | '80mm' | 'A4';
  ticketFooterText?: string | null;
  ticketAutoSavePdf?: boolean;
  ticketCopies?: number;
  disabledPaymentMethods?: string[];
  storageLocations?: string[];
  creditAlertDays?: number | null;
  creditAlertMaxAmount?: number | string | null;
  multiOfflineEnabled?: boolean;
  cashDrawerEnabled?: boolean;
  cashDrawerAutoOpen?: boolean;
  customerDisplayEnabled?: boolean;
  weighingScaleEnabled?: boolean;
  modifiersEnabled?: boolean;
  recipesEnabled?: boolean;
  allowNegativeRecipeStock?: boolean;
  kitchenSectorsConfig?: Array<{
    id: string;
    name: string;
    categoryIds: string[];
    autoPrint?: boolean;
  }> | null;
  mpPointEnabled?: boolean;
  mpPosId?: string | null;
  mpStoreId?: string | null;
  offlinePrimaryDeviceId?: string | null;
  offlinePrimaryDeviceName?: string | null;
  multiCurrencyEnabled?: boolean;
  usdRateMode?: 'BLUE_VENTA' | 'OFICIAL_VENTA' | 'MEP_VENTA' | 'MANUAL' | string;
  usdRateValue?: string | number | null;
  eurRateValue?: string | number | null;
  currencyRoundTo?: number;
  currencyRateUpdatedAt?: string | null;
  publicCurrencySwitcher?: boolean;
  autoCashEnabled?: boolean;
  autoCashOpenEnabled?: boolean;
  autoCashCloseEnabled?: boolean;
  menuHoursEnabled?: boolean;
  menuOrderCutoffMinutes?: number;
  businessHours?: Record<
    string,
    { enabled: boolean; open?: string; close?: string; shifts?: Array<{ open: string; close: string }> }
  > | null;
  specialHours?: Array<{
    date: string;
    label?: string;
    closed: boolean;
    shifts: Array<{ open: string; close: string }>;
  }> | null;
  onboardingCompleted?: boolean;
  orderNotifyWhatsappEnabled?: boolean;
  orderNotifyWhatsappPhones?: string[];
  whatsappEverConnected?: boolean;
  showWholesaleInStore?: boolean;
  franchiseId?: string | null;
  franchiseName?: string | null;
  franchiseJoinStatus?: 'PENDING' | 'APPROVED' | string;
  franchisePolicies?: {
    shareInventoryBetweenStores: boolean;
    allowCrossBranchPosSales: boolean;
    allowBranchStockTransfers: boolean;
    requireTransferConfirmation: boolean;
    shareInventoryInOnlineStore: boolean;
  } | null;
  branchCode?: string | null;
  isHeadquarters?: boolean;
}

export interface AuthBillingStatus {
  accountStatus: 'ACTIVE' | 'GRACE' | 'BLOCKED';
  isBlocked: boolean;
  paymentDueDate: string | null;
  graceEndsAt: string | null;
  graceRemainingMs: number | null;
  overdueDays: number;
}

export interface AuthSubscription {
  plan: string;
  hasPOS: boolean;
  hasBilling: boolean;
  hasStats: boolean;
  hasCashRegister: boolean;
  hasSuppliers: boolean;
  hasExpenses: boolean;
  hasQuotes: boolean;
  hasReturns: boolean;
  hasCRM: boolean;
  hasCreditAccount: boolean;
  hasFinancialReports: boolean;
  hasAutoPurchases: boolean;
  hasNotifications: boolean;
  hasBarcodeScanner: boolean;
  hasPaymentGateway: boolean;
  hasEcommerce: boolean;
  hasRoutes?: boolean;
  hasAppointments: boolean;
  hasMobileApp: boolean;
  hasLiveDashboard: boolean;
  hasWhatsapp: boolean;
  hasExpiry: boolean;
  hasMenu?: boolean;
  hasOnlineOrders?: boolean;
  hasTables?: boolean;
  hasHR?: boolean;
  hasFranchise?: boolean;
  customModules?: string[];
  maxUsers?: number;
  planName: string | null;
  paymentStatus?: string | null;
  paymentDueDate?: string | null;
  accountStatus?: string | null;
  isBlocked?: boolean;
  billingStatus?: AuthBillingStatus;
  price?: number | string | null;
  isActive: boolean;
}

interface AuthState {
  user: AuthUser | null;
  tenant: AuthTenant | null;
  subscription: AuthSubscription | null;
  actingFromHq: { hqTenantId: string; hqName: string } | null;
  isDemo: boolean;
  demoExpiresAt: number | null;
  isLoading: boolean;
  isAuthenticated: boolean;
}

interface LoginCredentials {
  email: string;
  password: string;
  tenantSlug: string;
  rememberMe?: boolean;
}

interface AuthContextType extends AuthState {
  login: (credentials: LoginCredentials) => Promise<void>;
  pinLogin: (pin: string, tenantSlug: string) => Promise<void>;
  demoLogin: (profile: 'GASTRONOMY' | 'RETAIL') => Promise<void>;
  logout: () => void;
  refreshSession: () => Promise<void>;
  patchTenantLocal: (partial: Partial<AuthTenant>) => void;
}

// ── Context ─────────────────────────────────────────────────────────────────

const AuthContext = createContext<AuthContextType | null>(null);
const SESSION_SNAPSHOT_KEY = 'sm_session_snapshot_v1';
const SESSION_SNAPSHOT_MAX_AGE_MS = 12 * 60 * 60 * 1000;

interface SessionSnapshot {
  user: AuthUser;
  tenant: AuthTenant;
  subscription: AuthSubscription;
  savedAt: number;
}

function hasSessionIndicator(): boolean {
  if (typeof window === 'undefined') return false;
  if (document.cookie.split(';').some((c) => {
    const k = c.trim().split('=')[0];
    return k === 'sm_logged_in' || k === 'auth_token';
  })) {
    return true;
  }
  return Boolean(localStorage.getItem('auth_token') || sessionStorage.getItem('auth_token'));
}

const PUBLIC_NON_AUTH_PREFIXES = [
  '/login',
  '/signup',
  '/forgot-password',
  '/reset-password',
  '/pos-por-rubro',
  '/pricing',
  '/contacto',
  '/sobre-nosotros',
  '/terminos',
  '/privacidad',
  '/carta/',
  '/tienda/',
  '/reservas/',
  '/pedido-rapido/',
  '/proveedor/',
  '/visor-cliente',
  '/platform',
  '/offline',
  '/401',
  '/403',
];

function isPublicPath(pathname: string): boolean {
  if (pathname === '/') return true;
  if (pathname.startsWith('/pos/') && pathname.length > 5) return true;
  return PUBLIC_NON_AUTH_PREFIXES.some((p) => pathname === p || pathname.startsWith(p));
}

function readSessionSnapshot(): SessionSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw =
      sessionStorage.getItem(SESSION_SNAPSHOT_KEY) ||
      localStorage.getItem(SESSION_SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SessionSnapshot;
    if (!parsed || Date.now() - parsed.savedAt > SESSION_SNAPSHOT_MAX_AGE_MS) return null;
    if (!parsed.user?.id || !parsed.tenant?.id) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeSessionSnapshot(
  data: { user: AuthUser; tenant: AuthTenant; subscription: AuthSubscription },
): void {
  if (typeof window === 'undefined') return;
  try {
    const snap: SessionSnapshot = {
      user: data.user,
      tenant: data.tenant,
      subscription: data.subscription,
      savedAt: Date.now(),
    };
    const serialized = JSON.stringify(snap);
    sessionStorage.setItem(SESSION_SNAPSHOT_KEY, serialized);
    localStorage.setItem(SESSION_SNAPSHOT_KEY, serialized);
  } catch { /* ignore quota errors */ }
}

function clearSessionSnapshot(): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem(SESSION_SNAPSHOT_KEY);
    localStorage.removeItem(SESSION_SNAPSHOT_KEY);
  } catch {}
}

/** Setea cookie booleana no sensible para redirects del middleware (el JWT vive solo en la cookie HttpOnly `sm_session`) */
function setLoggedInIndicator(persistent = true, maxAgeSec?: number): void {
  if (typeof window === 'undefined') return;
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  const maxAgePart = persistent ? `; max-age=${maxAgeSec ?? 30 * 24 * 60 * 60}` : '';
  document.cookie = `sm_logged_in=1; path=/${maxAgePart}; SameSite=Lax${secure}`;
  // Limpiar cualquier JWT legacy expuesto en cookies legibles por JS o Web Storage
  document.cookie = 'auth_token=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
  localStorage.removeItem('auth_token');
  sessionStorage.removeItem('auth_token');
}

function clearClientAuthState(): void {
  if (typeof window === 'undefined') return;
  localStorage.removeItem('auth_token');
  sessionStorage.removeItem('auth_token');
  clearSessionSnapshot();
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `sm_logged_in=; expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0; path=/; SameSite=Lax${secure}`;
  document.cookie = 'sm_logged_in=; expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0; path=/';
  document.cookie = `auth_token=; expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0; path=/; SameSite=Lax${secure}`;
  document.cookie = 'auth_token=; expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0; path=/';
}

// ── Provider ─────────────────────────────────────────────────────────────────

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({
    user: null,
    tenant: null,
    subscription: null,
    actingFromHq: null,
    isDemo: false,
    demoExpiresAt: null,
    isLoading: true,
    isAuthenticated: false,
  });

  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastRevalidateRef = useRef<number>(0);

  /** Restaura sesión desde /api/auth/me usando la cookie HttpOnly `sm_session` (resiliente a deploys/502) */
  const restoreSession = useCallback(async (retryAttempt = 0): Promise<void> => {
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    try {
      const { data } = await api.get<{
        user: AuthUser;
        tenant: AuthTenant;
        subscription: AuthSubscription;
        actingFromHq?: { hqTenantId: string; hqName: string } | null;
        isDemo?: boolean;
        demoExpiresAt?: number | null;
      }>('/auth/me');
      lastRevalidateRef.current = Date.now();
      const isDemoSession = data.isDemo === true;
      setLoggedInIndicator(!isDemoSession, isDemoSession ? 120 : undefined);
      if (!isDemoSession) writeSessionSnapshot(data);
      setState({
        user: data.user,
        tenant: data.tenant,
        subscription: data.subscription,
        actingFromHq: data.actingFromHq ?? null,
        isDemo: isDemoSession,
        demoExpiresAt: isDemoSession ? (data.demoExpiresAt ?? null) : null,
        isLoading: false,
        isAuthenticated: true,
      });
    } catch (err: unknown) {
      const status = axios.isAxiosError(err) ? err.response?.status : undefined;
      const isAuthRejected = status === 401 || status === 403;

      if (isAuthRejected) {
        // Sesión confirmadamente vencida/revocada → limpiar estado cliente
        clearClientAuthState();
        setState({ user: null, tenant: null, subscription: null, actingFromHq: null, isDemo: false, demoExpiresAt: null, isLoading: false, isAuthenticated: false });
        return;
      }

      // Error transitorio (502/503/504 durante deploy en Dokploy, timeout o sin red):
      // NUNCA borrar cookies ni desloguear; reintentar con backoff suave.
      const hasSnap = Boolean(readSessionSnapshot());
      if (retryAttempt < 3) {
        const delayMs = [1500, 3500, 7000][retryAttempt] ?? 7000;
        retryTimerRef.current = setTimeout(() => {
          void restoreSession(retryAttempt + 1);
        }, delayMs);
        if (hasSnap) return; // Mantener la app usable con el snapshot mientras reconecta
        return; // Mantener isLoading: true hasta reintentar
      }

      // Tras 3 reintentos sin conexión: si hay snapshot válido, mantener sesión offline usable
      if (hasSnap) return;
      setState((s) => ({ ...s, isLoading: false }));
    }
  }, []);

  useEffect(() => {
    if (
      typeof window !== 'undefined' &&
      window.location.pathname === '/login' &&
      window.location.search.includes('logged_out=1')
    ) {
      clearClientAuthState();
      try {
        window.history.replaceState(null, '', '/login');
      } catch { /* ignore */ }
      setState({ user: null, tenant: null, subscription: null, actingFromHq: null, isDemo: false, demoExpiresAt: null, isLoading: false, isAuthenticated: false });
      return;
    }

    const pathname = typeof window !== 'undefined' ? window.location.pathname : '/';
    const shouldCheckAuth = hasSessionIndicator() || !isPublicPath(pathname);

    if (shouldCheckAuth) {
      // Hidratación optimista: si existe snapshot válido (sessionStorage o localStorage),
      // pintar la app al instante y revalidar /auth/me en segundo plano vía cookie HttpOnly.
      // Siempre intentamos /auth/me en rutas protegidas aunque falte `sm_logged_in`,
      // porque `sm_session` es HttpOnly y al responder 200 resincroniza las cookies sin desloguear.
      const snap = readSessionSnapshot();
      if (snap) {
        setState({
          user: snap.user,
          tenant: snap.tenant,
          subscription: snap.subscription,
          actingFromHq: null,
          isDemo: false,
          demoExpiresAt: null,
          isLoading: false,
          isAuthenticated: true,
        });
      }
      void restoreSession(0);
    } else {
      setState((s) => ({ ...s, isLoading: false }));
    }

    return () => {
      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    };
  }, [restoreSession]);

  // Al volver a la WebApp (visibilitychange) o recuperar conexión (online), revalidar cookies en silencio
  useEffect(() => {
    const maybeRevalidate = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (typeof window === 'undefined' || isPublicPath(window.location.pathname)) return;
      if (Date.now() - lastRevalidateRef.current < 30_000) return;
      void restoreSession(0);
    };
    window.addEventListener('online', maybeRevalidate);
    document.addEventListener('visibilitychange', maybeRevalidate);
    return () => {
      window.removeEventListener('online', maybeRevalidate);
      document.removeEventListener('visibilitychange', maybeRevalidate);
    };
  }, [restoreSession]);

  useEffect(() => {
    const onBlocked = () => {
      restoreSession();
    };
    window.addEventListener('account-blocked', onBlocked);
    return () => window.removeEventListener('account-blocked', onBlocked);
  }, [restoreSession]);

  /** Login: POST /api/auth/login → cookie HttpOnly `sm_session` + actualiza estado */
  const login = async (credentials: LoginCredentials) => {
    const rememberMe = credentials.rememberMe ?? true;
    const { data } = await api.post<{
      token: string;
      user: AuthUser;
      tenant: AuthTenant;
      subscription: AuthSubscription;
    }>('/auth/login', { ...credentials, rememberMe });

    setLoggedInIndicator(rememberMe);
    writeSessionSnapshot(data);

    setState({
      user: data.user,
      tenant: data.tenant,
      subscription: data.subscription,
      actingFromHq: null,
      isDemo: false,
      demoExpiresAt: null,
      isLoading: false,
      isAuthenticated: true,
    });
  };

  /** Logout: limpia estado + espera borrado de cookie HttpOnly + redirige sin race condition */
  const logout = () => {
    invalidateApiCache();
    clearClientAuthState();
    setState({ user: null, tenant: null, subscription: null, actingFromHq: null, isDemo: false, demoExpiresAt: null, isLoading: true, isAuthenticated: false });
    void Promise.race([
      api.post('/auth/logout').catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, 1500)),
    ]).finally(() => {
      clearClientAuthState();
      window.location.replace('/login?logged_out=1');
    });
  };

  /** PIN login: POST /api/auth/pin-login */
  const pinLogin = async (pin: string, tenantSlug: string) => {
    const { data } = await api.post<{
      token: string;
      user: AuthUser;
      tenant: AuthTenant;
      subscription: AuthSubscription;
    }>('/auth/pin-login', { pin, tenantSlug });

    setLoggedInIndicator(true, 8 * 60 * 60);
    writeSessionSnapshot(data);

    setState({
      user: data.user,
      tenant: data.tenant,
      subscription: data.subscription,
      actingFromHq: null,
      isDemo: false,
      demoExpiresAt: null,
      isLoading: false,
      isAuthenticated: true,
    });
  };

  /** Demo Login por rubro: POST /api/auth/demo-login (sesión temporal de 2 minutos) */
  const demoLogin = async (profile: 'GASTRONOMY' | 'RETAIL') => {
    const { data } = await api.post<{
      token: string;
      user: AuthUser;
      tenant: AuthTenant;
      subscription: AuthSubscription;
      isDemo?: boolean;
      demoExpiresAt?: number;
    }>('/auth/demo-login', { profile });

    clearSessionSnapshot();
    setLoggedInIndicator(false, 120);

    setState({
      user: data.user,
      tenant: data.tenant,
      subscription: data.subscription,
      actingFromHq: null,
      isDemo: true,
      demoExpiresAt: data.demoExpiresAt ?? (Date.now() + 2 * 60 * 1000),
      isLoading: false,
      isAuthenticated: true,
    });
  };

  const patchTenantLocal = useCallback((partial: Partial<AuthTenant>) => {
    setState((prev) => {
      if (!prev.tenant) return prev;
      const nextTenant = { ...prev.tenant, ...partial };
      if (prev.user && prev.subscription) {
        writeSessionSnapshot({ user: prev.user, tenant: nextTenant, subscription: prev.subscription });
      }
      return { ...prev, tenant: nextTenant };
    });
  }, []);

  return <AuthContext.Provider value={{ ...state, login, pinLogin, demoLogin, logout, refreshSession: restoreSession, patchTenantLocal }}>{children}</AuthContext.Provider>;
}

// ── Hook ─────────────────────────────────────────────────────────────────────

export function useAuth(): AuthContextType {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth debe usarse dentro de <AuthProvider>');
  return ctx;
}
