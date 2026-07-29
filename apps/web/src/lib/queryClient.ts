import { QueryClient } from '@tanstack/react-query';
import { ApiError } from './api';

/**
 * The app's single query client. Lives here rather than in App so plain modules
 * (achievement signals, for one) can invalidate a query without a React context.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Retry transient failures (network hiccup, API restart, 5xx) but never
      // auth/client errors (4xx), so a page recovers on its own after a blip
      // instead of getting stuck on its loading state.
      retry: (failureCount, error) => {
        const status = error instanceof ApiError ? error.status : 0;
        if (status >= 400 && status < 500) return false;
        return failureCount < 3;
      },
      retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 8000),
      // Refetch when the tab regains focus or the network reconnects, so coming
      // back to the app after a backend restart reloads the data.
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
      staleTime: 30_000,
    },
  },
});
