'use client';

import { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from '@/context/AuthContext';
import { ThemeProvider } from '@/context/ThemeContext';
import { UndoRedoProvider } from '@/context/UndoRedoContext';
import { TourProvider } from '@/context/TourContext';
import { RealtimeProvider } from '@/context/RealtimeContext';
import { UiModeProvider } from '@/context/UiModeContext';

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
        <AuthProvider>
          <RealtimeProvider>
            <UiModeProvider>
              <UndoRedoProvider>
                <TourProvider>{children}</TourProvider>
              </UndoRedoProvider>
            </UiModeProvider>
          </RealtimeProvider>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
