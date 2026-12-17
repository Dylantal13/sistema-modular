'use client';

import { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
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
  disabledModules?: string[];
  employeeAllowedModules?: string[];
  operatesWithTables?: boolean;
  deliveryModes?: string[];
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
  autoCashEnabled?: boolean;
  autoCashOpenEnabled?: boolean;
  autoCashCloseEnabled?: boolean;
  menuHoursEnabled?: boolean;
  menuOrderCutoffMinutes?: number;
  businessHours?: Record<
    string,
    { enabled: boolean; open?: string; close?: string; shifts?: Array<{ open: string; close: string }> }
  > | null;
  onboardingCompleted?: boolean;
  orderNotifyWhatsappEnabled?: boolean;
  orderNotifyWhatsappPhones?: string[];
  franchiseId?: string | null;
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
  demoLogin: (profile: 'GASTRONOMY' | 'RETAIL' | 'SERVICES' | 'HYBRID') => Promise<void>;
  logout: () => void;
  refreshSession: () => Promise<void>;
  patchTenantLocal: (partial: Partial<AuthTenant>) => void;
}

// ── Context ─────────────────────────────────────────────────────────────────

const AuthContext = createContext<AuthContextType | null>(null);

// ── Provider ─────────────────────────────────────────────────────────────────

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({
    user: null,
    tenant: null,
    subscription: null,
    isLoading: true,
    isAuthenticated: false,
  });

  /** Sincroniza el token en cookie y almacenamiento (persistente 30 días o solo sesión) */
  const syncAuthCookie = (token: string, persistent = true) => {
    const secure = window.location.protocol === 'https:' ? '; Secure' : '';
    const maxAgePart = persistent ? `; max-age=${30 * 24 * 60 * 60}` : '';
    document.cookie = `auth_token=${token}; path=/${maxAgePart}; SameSite=Lax${secure}`;
  };

  const persistToken = (token: string, rememberMe = true) => {
    if (rememberMe) {
      localStorage.setItem('auth_token', token);
      sessionStorage.removeItem('auth_token');
    } else {
      sessionStorage.setItem('auth_token', token);
      localStorage.removeItem('auth_token');
    }
    syncAuthCookie(token, rememberMe);
  };

  /** Restaura sesión desde /api/auth/me usando localStorage o sessionStorage */
  const restoreSession = useCallback(async () => {
    try {
      const persistentToken = localStorage.getItem('auth_token');
      const sessionToken = sessionStorage.getItem('auth_token');
      const token = persistentToken || sessionToken;
      if (token) syncAuthCookie(token, Boolean(persistentToken));
      const { data } = await api.get<{ user: AuthUser; tenant: AuthTenant; subscription: AuthSubscription }>('/auth/me');
      setState({ user: data.user, tenant: data.tenant, subscription: data.subscription, isLoading: false, isAuthenticated: true });
    } catch {
      localStorage.removeItem('auth_token');
      sessionStorage.removeItem('auth_token');
      document.cookie = 'auth_token=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
      setState({ user: null, tenant: null, subscription: null, isLoading: false, isAuthenticated: false });
    }
  }, []);

  useEffect(() => {
    const token = localStorage.getItem('auth_token') || sessionStorage.getItem('auth_token');
    if (token) {
      restoreSession();
    } else {
      setState((s) => ({ ...s, isLoading: false }));
    }
  }, [restoreSession]);

  useEffect(() => {
    const onBlocked = () => {
      restoreSession();
    };
    window.addEventListener('account-blocked', onBlocked);
    return () => window.removeEventListener('account-blocked', onBlocked);
  }, [restoreSession]);

  /** Login: POST /api/auth/login → guarda token y actualiza estado */
  const login = async (credentials: LoginCredentials) => {
    const rememberMe = credentials.rememberMe ?? true;
    const { data } = await api.post<{
      token: string;
      user: AuthUser;
      tenant: AuthTenant;
      subscription: AuthSubscription;
    }>('/auth/login', { ...credentials, rememberMe });

    persistToken(data.token, rememberMe);

    setState({
      user: data.user,
      tenant: data.tenant,
      subscription: data.subscription,
      isLoading: false,
      isAuthenticated: true,
    });
  };

  /** Logout: limpia estado + cookie HttpOnly + almacenamiento + redirige */
  const logout = () => {
    invalidateApiCache();
    api.post('/auth/logout').catch(() => {});
    localStorage.removeItem('auth_token');
    sessionStorage.removeItem('auth_token');
    document.cookie = 'auth_token=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
    setState({ user: null, tenant: null, subscription: null, isLoading: false, isAuthenticated: false });
    window.location.href = '/login';
  };

  /** PIN login: POST /api/auth/pin-login */
  const pinLogin = async (pin: string, tenantSlug: string) => {
    const { data } = await api.post<{
      token: string;
      user: AuthUser;
      tenant: AuthTenant;
      subscription: AuthSubscription;
    }>('/auth/pin-login', { pin, tenantSlug });

    localStorage.setItem('auth_token', data.token);
    const securePin = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `auth_token=${data.token}; path=/; max-age=${8 * 60 * 60}; SameSite=Lax${securePin}`;

    setState({
      user: data.user,
      tenant: data.tenant,
      subscription: data.subscription,
      isLoading: false,
      isAuthenticated: true,
    });
  };

  /** Demo Login por rubro: POST /api/auth/demo-login */
  const demoLogin = async (profile: 'GASTRONOMY' | 'RETAIL' | 'SERVICES' | 'HYBRID') => {
    const { data } = await api.post<{
      token: string;
      user: AuthUser;
      tenant: AuthTenant;
      subscription: AuthSubscription;
    }>('/auth/demo-login', { profile });

    localStorage.setItem('auth_token', data.token);
    const secure = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `auth_token=${data.token}; path=/; max-age=${8 * 60 * 60}; SameSite=Lax${secure}`;

    setState({
      user: data.user,
      tenant: data.tenant,
      subscription: data.subscription,
      isLoading: false,
      isAuthenticated: true,
    });
  };

  const patchTenantLocal = useCallback((partial: Partial<AuthTenant>) => {
    setState((prev) => (prev.tenant ? { ...prev, tenant: { ...prev.tenant, ...partial } } : prev));
  }, []);

  return <AuthContext.Provider value={{ ...state, login, pinLogin, demoLogin, logout, refreshSession: restoreSession, patchTenantLocal }}>{children}</AuthContext.Provider>;
}

// ── Hook ─────────────────────────────────────────────────────────────────────

export function useAuth(): AuthContextType {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth debe usarse dentro de <AuthProvider>');
  return ctx;
}
