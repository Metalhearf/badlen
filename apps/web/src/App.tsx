import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { TOOLS } from './components/tools/registry';
import { ThemeProvider } from './theme/ThemeProvider';
import { AuthProvider } from './auth/AuthProvider';
import { ProtectedRoute } from './components/ProtectedRoute';
import { AppLayout } from './components/AppLayout';
import { Login } from './pages/Login';
import { Dashboard } from './pages/Dashboard';
import { Transactions } from './pages/Transactions';
import { Reglages } from './pages/Reglages';
import { Categories } from './pages/Categories';
import { Budget } from './pages/Budget';
import { Realisations } from './pages/Realisations';
import { Patrimoine } from './pages/Patrimoine';
import { Outils } from './pages/Outils';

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
                  <Route path="transactions" element={<Transactions />} />
                  <Route path="categories" element={<Categories />} />
                  <Route path="budget" element={<Budget />} />
                  <Route path="realisations" element={<Realisations />} />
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
