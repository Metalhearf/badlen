import { lazy, Suspense } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router';
import { queryClient } from './lib/queryClient';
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
const Settings = lazy(() => import('./pages/Settings').then((m) => ({ default: m.Settings })));
const Budget = lazy(() => import('./pages/Budget').then((m) => ({ default: m.Budget })));
const Accounts = lazy(() => import('./pages/Accounts').then((m) => ({ default: m.Accounts })));
// The accounts screen's former address, in the same chunk as the screen it sends the
// reader to, so following the redirect loads nothing it was not about to load anyway.
const AccountsRedirect = lazy(() =>
  import('./pages/Accounts').then((m) => ({ default: m.RedirectToAccounts })),
);
const Positions = lazy(() => import('./pages/Positions').then((m) => ({ default: m.Positions })));
const Add = lazy(() => import('./pages/Add').then((m) => ({ default: m.Add })));
const Tools = lazy(() => import('./pages/Tools').then((m) => ({ default: m.Tools })));
const Evolution = lazy(() => import('./pages/Evolution').then((m) => ({ default: m.Evolution })));
const Performance = lazy(() =>
  import('./pages/Performance').then((m) => ({ default: m.Performance })),
);
const Projections = lazy(() =>
  import('./pages/Projections').then((m) => ({ default: m.Projections })),
);
const Advice = lazy(() => import('./pages/Advice').then((m) => ({ default: m.Advice })));
const Goals = lazy(() => import('./pages/Goals').then((m) => ({ default: m.Goals })));
const RealEstate = lazy(() =>
  import('./pages/RealEstate').then((m) => ({ default: m.RealEstate })),
);
const Fees = lazy(() => import('./pages/Fees').then((m) => ({ default: m.Fees })));
const Learn = lazy(() => import('./pages/Learn').then((m) => ({ default: m.Learn })));
const Progression = lazy(() =>
  import('./pages/Progression').then((m) => ({ default: m.Progression })),
);
const NotFound = lazy(() => import('./pages/NotFound').then((m) => ({ default: m.NotFound })));
const ForgotPassword = lazy(() =>
  import('./pages/PasswordReset').then((m) => ({ default: m.ForgotPassword })),
);
const ResetPassword = lazy(() =>
  import('./pages/PasswordReset').then((m) => ({ default: m.ResetPassword })),
);

/**
 * `/apprendre/glossaire` and whatever it was asking for, sent to the page that answers it
 * now. A bare `<Navigate to>` would be a redirect that loses the question: the term is in
 * the query string, and half the links that reach here name one.
 */
function GlossaryMoved() {
  const { search } = useLocation();
  return <Navigate to={`/apprendre/concepts${search}`} replace />;
}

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
                    {/* The paths below stay French on purpose while the components
                      they mount are named in English: these URLs are public, in
                      users' bookmarks, and translated URLs are a feature. Do not
                      "fix" a path to match its component name. */}
                    <Route index element={<Dashboard />} />
                    <Route path="conseils" element={<Advice />} />
                    {/* Two subpages, one route each, the way the learning space and the
                        settings already do it. The segments stay French: user-visible
                        URL. Adding a subpage means adding a line here and an entry in
                        the tab bar the page draws. */}
                    <Route path="objectifs" element={<Goals />} />
                    <Route path="objectifs/matelas" element={<Goals />} />
                    <Route path="immobilier" element={<RealEstate />} />
                    <Route path="frais" element={<Fees />} />
                    {/* The three things the reader owns, at three sibling
                      addresses because the sidebar now lists them as three
                      siblings. /comptes and /positions are not new names: they
                      are the ones this app minted before the /patrimoine hub
                      absorbed them, and the two redirects below simply point the
                      other way now that the hub is gone. */}
                    {/* The accounts, by category. The category and the tab are
                      segments and not state: a tab has to survive a reload and be
                      sendable. */}
                    <Route path="comptes" element={<Accounts />} />
                    <Route path="comptes/:category" element={<Accounts />} />
                    <Route path="comptes/:category/:tab" element={<Accounts />} />
                    {/* One account of that category, on its own tabs. The `compte`
                      segment is what tells the fourth segment apart from a tab slug,
                      and it is French for the same reason the rest of the path is. */}
                    <Route path="comptes/:category/compte/:accountId" element={<Accounts />} />
                    <Route path="comptes/:category/compte/:accountId/:tab" element={<Accounts />} />
                    {/* This screen was built beside the older accounts page, at
                      /comptes-v2, and took its address once it was the better of the
                      two. Every one of those five shapes is in somebody's bookmarks
                      and in the links they sent, so the whole subtree lands on the
                      same view under /comptes rather than on a 404. */}
                    <Route path="comptes-v2/*" element={<AccountsRedirect />} />
                    <Route path="positions" element={<Positions />} />
                    <Route path="ajouter" element={<Add />} />
                    <Route path="ajouter/:kind" element={<Add />} />
                    <Route path="patrimoine/ajouter" element={<Navigate to="/ajouter" replace />} />
                    <Route
                      path="patrimoine/positions"
                      element={<Navigate to="/positions" replace />}
                    />
                    <Route path="patrimoine" element={<Navigate to="/comptes" replace />} />
                    <Route path="transactions" element={<Transactions />} />
                    {/* /categories was a page of three unrelated blocks: its donut is
                      on the dashboard now and its tree and rules are a settings tab.
                      The address is in bookmarks, so it lands on the two thirds that
                      moved together rather than on a 404. */}
                    <Route
                      path="categories"
                      element={<Navigate to="/reglages/categories" replace />}
                    />
                    <Route path="budget" element={<Budget />} />
                    <Route path="evolution" element={<Evolution />} />
                    <Route path="performance" element={<Performance />} />
                    <Route path="projections" element={<Projections />} />
                    <Route
                      path="outils"
                      element={<Navigate to={`/outils/${TOOLS[0]!.slug}`} replace />}
                    />
                    <Route path="outils/:slug" element={<Tools />} />
                    <Route path="apprendre" element={<Learn />} />
                    <Route path="apprendre/cours" element={<Navigate to="/apprendre" replace />} />
                    <Route path="apprendre/cours/:slug" element={<Learn />} />
                    <Route path="apprendre/concepts" element={<Learn />} />
                    {/* The Glossary tab is now the vocabulary of the concept cards.
                      The address is in bookmarks and in the cross references shared
                      before the move, and it carries `?terme=` on the ones that name
                      a definition, so the query rides along: dropping it would land
                      the reader on the page and not on the word they clicked. */}
                    <Route path="apprendre/glossaire" element={<GlossaryMoved />} />
                    <Route path="apprendre/pyramide" element={<Learn />} />
                    <Route path="progression" element={<Progression />} />
                    {/* One route per settings tab, the way /apprendre/* already
                      works. The segments are listed in pages/Settings.tsx; adding
                      a tab means adding a line here too. */}
                    <Route path="reglages" element={<Settings />} />
                    <Route path="reglages/apparence" element={<Settings />} />
                    <Route path="reglages/categories" element={<Settings />} />
                    <Route path="reglages/securite" element={<Settings />} />
                    <Route path="reglages/acces" element={<Settings />} />
                    <Route path="reglages/donnees" element={<Settings />} />
                    <Route path="reglages/apropos" element={<Settings />} />
                    <Route path="reglages/administration" element={<Settings />} />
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
