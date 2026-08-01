import { Navigate, Outlet } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../auth/AuthProvider';

export function ProtectedRoute() {
  const { user, loading } = useAuth();
  const { t } = useTranslation();

  if (loading) {
    return (
      <div className="grid min-h-screen place-items-center text-sm text-ink-faint">
        <span className="animate-pulse">{t('loading')}</span>
      </div>
    );
  }
  return user ? <Outlet /> : <Navigate to="/connexion" replace />;
}
