import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';

export function ProtectedRoute() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="grid min-h-screen place-items-center text-sm text-ink-faint">
        <span className="animate-pulse">Chargement…</span>
      </div>
    );
  }
  return user ? <Outlet /> : <Navigate to="/connexion" replace />;
}
