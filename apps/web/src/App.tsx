import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { ThemeProvider } from './theme/ThemeProvider';
import { AuthProvider } from './auth/AuthProvider';
import { ProtectedRoute } from './components/ProtectedRoute';
import { AppLayout } from './components/AppLayout';
import { Login } from './pages/Login';
import { Dashboard } from './pages/Dashboard';
import { Comptes } from './pages/Comptes';
import { Transactions } from './pages/Transactions';
import { PagePlaceholder } from './pages/Placeholder';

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
                  <Route path="comptes" element={<Comptes />} />
                  <Route path="transactions" element={<Transactions />} />
                  <Route
                    path="categories"
                    element={
                      <PagePlaceholder
                        title="Catégories"
                        description="Visualisez la répartition de vos dépenses par catégorie sur la période de votre choix."
                      />
                    }
                  />
                  <Route
                    path="reglages"
                    element={
                      <PagePlaceholder
                        title="Réglages"
                        description="Vos clés d'API (chiffrées), adresses crypto, clé Claude et paramètres de compte."
                      />
                    }
                  />
                </Route>
              </Route>
            </Routes>
          </AuthProvider>
        </BrowserRouter>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
