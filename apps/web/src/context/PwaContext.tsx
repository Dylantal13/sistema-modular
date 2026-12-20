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
  const updateToastShownRef = useRef(false);

  const applyUpdate = useCallback(() => {
    const worker = waitingWorkerRef.current;
    if (!worker) {
      window.location.reload();
      return;
    }
    worker.postMessage({ type: 'SKIP_WAITING' });
  }, []);

  const notifyUpdateAvailable = useCallback(
    (worker: ServiceWorker) => {
      waitingWorkerRef.current = worker;
      setHasUpdate(true);
      if (updateToastShownRef.current) return;
      updateToastShownRef.current = true;

      toast('Nueva versión de Prisma POS disponible', {
        description: 'Actualizá cuando termines la operación actual para aplicar las mejoras.',
        duration: 15000,
        action: {
          label: 'Actualizar',
          onClick: () => {
            worker.postMessage({ type: 'SKIP_WAITING' });
          },
        },
      });
    },
    [],
  );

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

    // Monitorear actualizaciones del Service Worker
    let reloading = false;
    const onControllerChange = () => {
      if (reloading) return;
      reloading = true;
      window.location.reload();
    };

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);

      navigator.serviceWorker
        .getRegistration()
        .then((reg) => {
          if (!reg) return;
          if (reg.waiting && navigator.serviceWorker.controller) {
            notifyUpdateAvailable(reg.waiting);
          }
          reg.addEventListener('updatefound', () => {
            const installing = reg.installing;
            if (!installing) return;
            installing.addEventListener('statechange', () => {
              if (installing.state === 'installed' && navigator.serviceWorker.controller) {
                notifyUpdateAvailable(installing);
              }
            });
          });
        })
        .catch(() => {
          /* ignore */
        });
    }

    return () => {
      if (typeof mq.removeEventListener === 'function') {
        mq.removeEventListener('change', onDisplayModeChange);
      }
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onAppInstalled);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
      }
    };
  }, [notifyUpdateAvailable]);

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
