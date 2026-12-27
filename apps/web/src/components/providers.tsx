'use client';

import { ReactNode, useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from '@/context/AuthContext';
import { ThemeProvider } from '@/context/ThemeContext';
import { UndoRedoProvider } from '@/context/UndoRedoContext';
import { TourProvider } from '@/context/TourContext';
import { RealtimeProvider } from '@/context/RealtimeContext';
import { UiModeProvider } from '@/context/UiModeContext';
import { PwaProvider } from '@/context/PwaContext';
import { IosInstallGuideModal } from '@/components/pwa/PwaInstallButton';
import { ConfirmProvider } from '@/components/ui/ConfirmDialog';
import { installOfflineToastGuard } from '@/lib/offline-toast-guard';
import { initWebSentry } from '@/lib/sentry';

export default function Providers({ children }: { children: ReactNode }) {
  useEffect(() => {
    installOfflineToastGuard();
    initWebSentry();
  }, []);
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime:        60 * 1000,
            gcTime:           5 * 60 * 1000,
            retry:            1,
            refetchOnWindowFocus: false,
          },
        },
      }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <PwaProvider>
          <AuthProvider>
            <RealtimeProvider>
              <UiModeProvider>
                <UndoRedoProvider>
                  <TourProvider>
                    <ConfirmProvider>
                      {children}
                      <IosInstallGuideModal />
                    </ConfirmProvider>
                  </TourProvider>
                </UndoRedoProvider>
              </UiModeProvider>
            </RealtimeProvider>
          </AuthProvider>
        </PwaProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
