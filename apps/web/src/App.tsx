import { lazy } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { TOOLS } from './components/tools/registry';
import { ThemeProvider } from './theme/ThemeProvider';
import { AuthProvider } from './auth/AuthProvider';
import { ProtectedRoute } from './components/ProtectedRoute';
import { AppLayout } from './components/AppLayout';
// Login reste en import statique pour un premier rendu rapide de la connexion.
import { Login } from './pages/Login';

// Pages protégées chargées à la demande (code-splitting par route).
const Dashboard = lazy(() => import('./pages/Dashboard').then((m) => ({ default: m.Dashboard })));
const Transactions = lazy(() =>
  import('./pages/Transactions').then((m) => ({ default: m.Transactions })),
);
const Reglages = lazy(() => import('./pages/Reglages').then((m) => ({ default: m.Reglages })));
const Categories = lazy(() => import('./pages/Categories').then((m) => ({ default: m.Categories })));
const Budget = lazy(() => import('./pages/Budget').then((m) => ({ default: m.Budget })));
const Realisations = lazy(() =>
  import('./pages/Realisations').then((m) => ({ default: m.Realisations })),
);
const Patrimoine = lazy(() => import('./pages/Patrimoine').then((m) => ({ default: m.Patrimoine })));
const Outils = lazy(() => import('./pages/Outils').then((m) => ({ default: m.Outils })));
const Positions = lazy(() => import('./pages/Positions').then((m) => ({ default: m.Positions })));
const Evolution = lazy(() => import('./pages/Evolution').then((m) => ({ default: m.Evolution })));
const Projections = lazy(() =>
  import('./pages/Projections').then((m) => ({ default: m.Projections })),
);

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <BrowserRouter>
          <AuthProvider>
            <Routes>
              <Route path="/connexion" element={<Login />} />
              <Route element={<ProtectedRoute />}>
                <Route element={<AppLayout />}>
                  <Route index element={<Dashboard />} />
                  <Route path="patrimoine" element={<Patrimoine />} />
                  <Route path="comptes" element={<Navigate to="/patrimoine" replace />} />
                  <Route path="positions" element={<Positions />} />
                  <Route path="transactions" element={<Transactions />} />
                  <Route path="categories" element={<Categories />} />
                  <Route path="budget" element={<Budget />} />
                  <Route path="evolution" element={<Evolution />} />
                  <Route path="realisations" element={<Realisations />} />
                  <Route path="projections" element={<Projections />} />
                  <Route path="outils" element={<Navigate to={`/outils/${TOOLS[0]!.slug}`} replace />} />
                  <Route path="outils/:slug" element={<Outils />} />
                  <Route path="reglages" element={<Reglages />} />
                </Route>
              </Route>
            </Routes>
          </AuthProvider>
        </BrowserRouter>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
