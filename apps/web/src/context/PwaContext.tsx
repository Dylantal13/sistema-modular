'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { toast } from 'sonner';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt(): Promise<void>;
}

interface PwaContextValue {
  isInstalled: boolean;
  isIOS: boolean;
  canInstall: boolean;
  hasNativePrompt: boolean;
  hasUpdate: boolean;
  showIosGuide: boolean;
  setShowIosGuide: (open: boolean) => void;
  promptInstall: () => Promise<'accepted' | 'dismissed' | 'ios-guide' | 'unavailable'>;
  applyUpdate: () => void;
}

const PwaContext = createContext<PwaContextValue>({
  isInstalled: false,
  isIOS: false,
  canInstall: false,
  hasNativePrompt: false,
  hasUpdate: false,
  showIosGuide: false,
  setShowIosGuide: () => {},
  promptInstall: async () => 'unavailable',
  applyUpdate: () => {},
});

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: window-controls-overlay)').matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function detectIOS(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent || '';
  const isAppleMobile = /iPhone|iPad|iPod/i.test(ua);
  const isIpadDesktopUA =
    window.navigator.platform === 'MacIntel' && (window.navigator.maxTouchPoints ?? 0) > 1;
  return isAppleMobile || isIpadDesktopUA;
}

export function PwaProvider({ children }: { children: ReactNode }) {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [showIosGuide, setShowIosGuide] = useState(false);
  const [hasUpdate, setHasUpdate] = useState(false);
  const waitingWorkerRef = useRef<ServiceWorker | null>(null);
  const userInitiatedUpdateRef = useRef(false);

  const applyUpdate = useCallback(() => {
    userInitiatedUpdateRef.current = true;
    toast.dismiss('pwa-update-available');
    const worker = waitingWorkerRef.current;
    fetch('/backend-api/auth/me', { credentials: 'include', cache: 'no-store' })
      .catch(() => {})
      .finally(() => {
        if (worker) {
          worker.postMessage({ type: 'SKIP_WAITING' });
        } else {
          window.location.reload();
        }
      });
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    setIsInstalled(detectStandalone());
    setIsIOS(detectIOS());

    const mq = window.matchMedia('(display-mode: standalone)');
    const onDisplayModeChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        setIsInstalled(true);
        setDeferredPrompt(null);
      }
    };
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onDisplayModeChange);
    }

    const onBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const onAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
      setShowIosGuide(false);
      toast.success('Prisma POS instalado correctamente en este equipo');
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onAppInstalled);

    // Detectar nuevas versiones del Service Worker sin recargar la página por sorpresa.
    // Solo muestra un aviso discreto con botón "Actualizar" para que el usuario elija cuándo recargar.
    let onControllerChange: (() => void) | null = null;
    let regCleanup: (() => void) | null = null;
    if ('serviceWorker' in navigator) {
      const notifyUpdateReady = (worker: ServiceWorker) => {
        waitingWorkerRef.current = worker;
        setHasUpdate(true);
        toast('Hay una nueva versión disponible', {
          id: 'pwa-update-available',
          duration: Infinity,
          action: {
            label: 'Actualizar',
            onClick: () => applyUpdate(),
          },
        });
      };

      navigator.serviceWorker
        .getRegistration()
        .then((reg) => {
          if (!reg) return;
          if (reg.waiting && navigator.serviceWorker.controller) {
            notifyUpdateReady(reg.waiting);
          }
          const onUpdateFound = () => {
            const installing = reg.installing;
            if (!installing) return;
            installing.addEventListener('statechange', () => {
              if (installing.state === 'installed' && navigator.serviceWorker.controller) {
                notifyUpdateReady(installing);
              }
            });
          };
          reg.addEventListener('updatefound', onUpdateFound);
          regCleanup = () => reg.removeEventListener('updatefound', onUpdateFound);
        })
        .catch(() => {
          /* ignore */
        });

      onControllerChange = () => {
        // Solo recargar si el usuario tocó explícitamente "Actualizar"
        if (!userInitiatedUpdateRef.current) return;
        window.location.reload();
      };

      navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
    }

    return () => {
      if (typeof mq.removeEventListener === 'function') {
        mq.removeEventListener('change', onDisplayModeChange);
      }
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onAppInstalled);
      if (regCleanup) regCleanup();
      if (onControllerChange && 'serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
      }
    };
  }, [applyUpdate]);

  const promptInstall = useCallback(async () => {
    if (isInstalled) return 'unavailable' as const;

    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === 'accepted') {
        setDeferredPrompt(null);
      }
      return outcome;
    }

    if (isIOS) {
      setShowIosGuide(true);
      return 'ios-guide' as const;
    }

    return 'unavailable' as const;
  }, [deferredPrompt, isInstalled, isIOS]);

  const canInstall = !isInstalled && (Boolean(deferredPrompt) || isIOS);

  return (
    <PwaContext.Provider
      value={{
        isInstalled,
        isIOS,
        canInstall,
        hasNativePrompt: Boolean(deferredPrompt),
        hasUpdate,
        showIosGuide,
        setShowIosGuide,
        promptInstall,
        applyUpdate,
      }}
    >
      {children}
    </PwaContext.Provider>
  );
}

export function usePwa() {
  return useContext(PwaContext);
}
