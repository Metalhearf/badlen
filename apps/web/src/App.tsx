import { lazy, Suspense } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useParams } from 'react-router';
import { queryClient } from './lib/queryClient';
import { TOOLS } from './components/tools/registry';
import { categoryTabPath, categoryTabs } from './components/accounts/categories';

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
const Settings = lazy(() => import('./pages/Settings').then((m) => ({ default: m.Settings })));
const Budget = lazy(() => import('./pages/Budget').then((m) => ({ default: m.Budget })));
const Accounts = lazy(() => import('./pages/Accounts').then((m) => ({ default: m.Accounts })));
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
 * `/apprendre/glossaire` and whatever it is asking for, sent to the page that answers it.
 * A bare `<Navigate to>` would be a redirect that loses the question: the term is in
 * the query string, and half the links that reach here name one.
 */
function GlossaryMoved() {
  const { search } = useLocation();
  return <Navigate to={`/apprendre/concepts${search}`} replace />;
}

/**
 * `/immobilier` and `/immobilier/<tab>`, under `/patrimoine` with the other categories.
 *
 * The real-estate category had a path of its own at the root while every other category
 * hung off `/patrimoine`, so one screen read under two shapes of address depending on
 * which category it showed. Both old addresses are in bookmarks, so they are answered
 * here rather than dropped, and what they carry travels: the tab as a segment, the query
 * as it stands -- `?add=1` is the deep link that opens the create sheet.
 *
 * The destination is `categoryTabPath`, the one place that knows a category's first tab
 * writes no segment, so `/immobilier/biens` lands on `/patrimoine/immobilier` rather than
 * on an address carrying the same word twice.
 */
function RealEstateMoved() {
  const { tab } = useParams();
  const { search } = useLocation();
  const slug = tab ?? categoryTabs('immobilier')[0]!.slug;
  return <Navigate to={`${categoryTabPath('immobilier', slug)}${search}`} replace />;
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
                    {/* Where the real-estate category used to live, before every
                        category read under one shape of address. See `RealEstateMoved`. */}
                    <Route path="immobilier" element={<RealEstateMoved />} />
                    <Route path="immobilier/:tab" element={<RealEstateMoved />} />
                    <Route path="frais" element={<Fees />} />
                    {/* What the reader owns, by category. The category and the tab are
                      segments and not state: a tab has to survive a reload and be
                      sendable. */}
                    <Route path="patrimoine" element={<Accounts />} />
                    {/* The one category with a page of its own: its body is a card of
                        walls and not a table of accounts. Its two static segments outrank
                        the `:category` ones below, so it answers first; its own accounts
                        stay on the four-segment routes like every other category's. This
                        page answers on the two tabs a category has, the first writing no
                        segment of its own. */}
                    <Route path="patrimoine/immobilier" element={<RealEstate />} />
                    <Route path="patrimoine/immobilier/:tab" element={<RealEstate />} />
                    <Route path="patrimoine/:category" element={<Accounts />} />
                    <Route path="patrimoine/:category/:tab" element={<Accounts />} />
                    {/* One account of that category, on its own tabs. The `compte`
                      segment is what tells the fourth segment apart from a tab slug,
                      and it is French for the same reason the rest of the path is. */}
                    <Route path="patrimoine/:category/compte/:accountId" element={<Accounts />} />
                    <Route
                      path="patrimoine/:category/compte/:accountId/:tab"
                      element={<Accounts />}
                    />
                    <Route path="ajouter" element={<Add />} />
                    <Route path="ajouter/:kind" element={<Add />} />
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
