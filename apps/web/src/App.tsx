import { lazy, Suspense } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ApiError } from './lib/api';
import { TOOLS } from './components/tools/registry';

// A rebuilt/redeployed app changes chunk hashes, so an already-open tab can fail
// to lazy-load a route ("Chargement..." that never resolves). Reload once when a
// dynamic import fails so the page recovers instead of hanging.
if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', () => window.location.reload());
}
import { ThemeProvider } from './theme/ThemeProvider';
import { PrivacyProvider } from './lib/privacy';
import { AuthProvider } from './auth/AuthProvider';
import { ProtectedRoute } from './components/ProtectedRoute';
import { AppLayout } from './components/AppLayout';
// Login stays a static import for a fast first render of the sign-in screen.
import { Login } from './pages/Login';

// Protected pages loaded on demand (per-route code splitting).
const Dashboard = lazy(() => import('./pages/Dashboard').then((m) => ({ default: m.Dashboard })));
const Transactions = lazy(() =>
  import('./pages/Transactions').then((m) => ({ default: m.Transactions })),
);
const Reglages = lazy(() => import('./pages/Reglages').then((m) => ({ default: m.Reglages })));
const Categories = lazy(() =>
  import('./pages/Categories').then((m) => ({ default: m.Categories })),
);
const Budget = lazy(() => import('./pages/Budget').then((m) => ({ default: m.Budget })));
const Patrimoine = lazy(() =>
  import('./pages/Patrimoine').then((m) => ({ default: m.Patrimoine })),
);
const Ajouter = lazy(() => import('./pages/Ajouter').then((m) => ({ default: m.Ajouter })));
const Outils = lazy(() => import('./pages/Outils').then((m) => ({ default: m.Outils })));
const Evolution = lazy(() => import('./pages/Evolution').then((m) => ({ default: m.Evolution })));
const Performance = lazy(() =>
  import('./pages/Performance').then((m) => ({ default: m.Performance })),
);
const Projections = lazy(() =>
  import('./pages/Projections').then((m) => ({ default: m.Projections })),
);
const Advice = lazy(() => import('./pages/Advice').then((m) => ({ default: m.Advice })));
const Immobilier = lazy(() =>
  import('./pages/Immobilier').then((m) => ({ default: m.Immobilier })),
);
const Frais = lazy(() => import('./pages/Frais').then((m) => ({ default: m.Frais })));
const Apprendre = lazy(() => import('./pages/Apprendre').then((m) => ({ default: m.Apprendre })));
const NotFound = lazy(() => import('./pages/NotFound').then((m) => ({ default: m.NotFound })));
const ForgotPassword = lazy(() =>
  import('./pages/PasswordReset').then((m) => ({ default: m.ForgotPassword })),
);
const ResetPassword = lazy(() =>
  import('./pages/PasswordReset').then((m) => ({ default: m.ResetPassword })),
);

const queryClient = new QueryClient({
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

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <PrivacyProvider>
          <BrowserRouter>
            <AuthProvider>
              <Routes>
                <Route path="/connexion" element={<Login />} />
                <Route
                  path="/mot-de-passe-oublie"
                  element={
                    <Suspense fallback={null}>
                      <ForgotPassword />
                    </Suspense>
                  }
                />
                <Route
                  path="/reinitialiser"
                  element={
                    <Suspense fallback={null}>
                      <ResetPassword />
                    </Suspense>
                  }
                />
                <Route element={<ProtectedRoute />}>
                  <Route element={<AppLayout />}>
                    <Route index element={<Dashboard />} />
                    <Route path="conseils" element={<Advice />} />
                    <Route path="immobilier" element={<Immobilier />} />
                    <Route path="frais" element={<Frais />} />
                    <Route path="patrimoine" element={<Patrimoine />} />
                    <Route path="patrimoine/positions" element={<Patrimoine />} />
                    <Route path="ajouter" element={<Ajouter />} />
                    <Route path="ajouter/:kind" element={<Ajouter />} />
                    <Route path="patrimoine/ajouter" element={<Navigate to="/ajouter" replace />} />
                    <Route path="comptes" element={<Navigate to="/patrimoine" replace />} />
                    <Route
                      path="positions"
                      element={<Navigate to="/patrimoine/positions" replace />}
                    />
                    <Route path="transactions" element={<Transactions />} />
                    <Route path="categories" element={<Categories />} />
                    <Route path="budget" element={<Budget />} />
                    <Route path="evolution" element={<Evolution />} />
                    <Route path="performance" element={<Performance />} />
                    <Route path="projections" element={<Projections />} />
                    <Route
                      path="outils"
                      element={<Navigate to={`/outils/${TOOLS[0]!.slug}`} replace />}
                    />
                    <Route path="outils/:slug" element={<Outils />} />
                    <Route path="apprendre" element={<Apprendre />} />
                    <Route path="apprendre/cours" element={<Navigate to="/apprendre" replace />} />
                    <Route path="apprendre/cours/:slug" element={<Apprendre />} />
                    <Route path="apprendre/concepts" element={<Apprendre />} />
                    <Route path="apprendre/glossaire" element={<Apprendre />} />
                    <Route path="apprendre/pyramide" element={<Apprendre />} />
                    <Route path="reglages" element={<Reglages />} />
                    {/* Unknown paths: 404 inside the shell (unauthed users are sent
                      to /connexion by ProtectedRoute before reaching here). */}
                    <Route path="*" element={<NotFound />} />
                  </Route>
                </Route>
              </Routes>
            </AuthProvider>
          </BrowserRouter>
        </PrivacyProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
