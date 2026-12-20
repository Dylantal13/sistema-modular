'use client';

import { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from '@/context/AuthContext';
import { ThemeProvider } from '@/context/ThemeContext';
import { UndoRedoProvider } from '@/context/UndoRedoContext';
import { TourProvider } from '@/context/TourContext';
import { RealtimeProvider } from '@/context/RealtimeContext';
import { UiModeProvider } from '@/context/UiModeContext';
import { PwaProvider } from '@/context/PwaContext';
import { IosInstallGuideModal } from '@/components/pwa/PwaInstallButton';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime:        60 * 1000,      // 1 min — no re-fetch if data is fresh
      gcTime:           5 * 60 * 1000, // 5 min — cache kept in memory
      retry:            1,
      refetchOnWindowFocus: false,
    },
  },
});

export default function Providers({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <PwaProvider>
          <AuthProvider>
            <RealtimeProvider>
              <UiModeProvider>
                <UndoRedoProvider>
                  <TourProvider>
                    {children}
                    <IosInstallGuideModal />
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
