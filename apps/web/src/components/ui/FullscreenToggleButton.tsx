'use client';

import { useEffect, useState, useCallback } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';

interface FullscreenToggleButtonProps {
  className?: string;
}

/**
 * Botón global para alternar pantalla completa en todo el software.
 * Solo se muestra en PC y tablets (oculto en teléfonos verticales y horizontales,
 * y también oculto si el navegador no soporta Fullscreen API).
 */
export default function FullscreenToggleButton({ className }: FullscreenToggleButtonProps) {
  const [supported, setSupported] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    const doc = document as Document & {
      webkitFullscreenEnabled?: boolean;
      webkitFullscreenElement?: Element | null;
    };
    const root = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };

    const checkDeviceAndSupport = () => {
      const apiAvailable = Boolean(
        (doc.fullscreenEnabled || doc.webkitFullscreenEnabled) &&
        (typeof root.requestFullscreen === 'function' || typeof root.webkitRequestFullscreen === 'function'),
      );
      if (!apiAvailable) {
        setSupported(false);
        return;
      }
      // Excluir teléfonos incluso en orientación horizontal (puntero táctil + lado menor < 600px)
      const isCoarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
      const shortestSide = Math.min(window.innerWidth, window.innerHeight);
      const isPhone = isCoarsePointer && shortestSide < 600;
      setSupported(!isPhone);
    };

    const syncState = () => {
      setIsFullscreen(Boolean(doc.fullscreenElement || doc.webkitFullscreenElement));
    };

    checkDeviceAndSupport();
    syncState();

    window.addEventListener('resize', checkDeviceAndSupport);
    document.addEventListener('fullscreenchange', syncState);
    document.addEventListener('webkitfullscreenchange', syncState as EventListener);
    return () => {
      window.removeEventListener('resize', checkDeviceAndSupport);
      document.removeEventListener('fullscreenchange', syncState);
      document.removeEventListener('webkitfullscreenchange', syncState as EventListener);
    };
  }, []);

  const toggleFullscreen = useCallback(async () => {
    if (typeof document === 'undefined') return;
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    const root = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };

    try {
      if (doc.fullscreenElement || doc.webkitFullscreenElement) {
        if (typeof doc.exitFullscreen === 'function') {
          await doc.exitFullscreen();
        } else if (typeof doc.webkitExitFullscreen === 'function') {
          await doc.webkitExitFullscreen();
        }
      } else if (typeof root.requestFullscreen === 'function') {
        await root.requestFullscreen();
      } else if (typeof root.webkitRequestFullscreen === 'function') {
        await root.webkitRequestFullscreen();
      }
    } catch {
      /* ignore browser rejection */
    }
  }, []);

  if (!supported) return null;

  return (
    <button
      type="button"
      onClick={() => void toggleFullscreen()}
      title={isFullscreen ? 'Salir de pantalla completa (Esc)' : 'Pantalla completa'}
      aria-label={isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
      className={
        className ??
        `hidden md:inline-flex items-center justify-center p-1.5 sm:p-2 rounded-xl transition-all active:scale-90 flex-shrink-0 ${
          isFullscreen
            ? 'text-gold bg-gold/15 hover:bg-gold/25'
            : 'text-ivory/50 hover:text-gold hover:bg-white/5'
        }`
      }
    >
      {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
    </button>
  );
}
