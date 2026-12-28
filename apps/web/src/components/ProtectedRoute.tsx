import { Navigate, Outlet, useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../auth/AuthProvider';
import { STATIC_DEMO } from '../demo/staticDemo';
import { DemoLoading } from '../demo/DemoLoading';
import { returnStateOf } from '../lib/returnTo';

export function ProtectedRoute() {
  const { user, loading, unreachable, leftOnPurpose } = useAuth();
  const location = useLocation();
  const { t } = useTranslation();

  if (loading) {
    if (STATIC_DEMO) return <DemoLoading />;
    return (
      <div className="grid min-h-screen place-items-center text-sm text-ink-faint">
        {/* Not the same wait, and saying so matters: an API that does not answer is
            not a reader who is signed out. Sending him to /connexion here is what
            made a server restart cost a password and a 2FA code. */}
        <span className="animate-pulse">{t(unreachable ? 'unreachable' : 'loading')}</span>
      </div>
    );
  }
  if (user) return <Outlet />;
  // A page left by signing out is not one the next sign-in should reopen.
  return (
    <Navigate to="/connexion" replace state={leftOnPurpose ? undefined : returnStateOf(location)} />
  );
}
