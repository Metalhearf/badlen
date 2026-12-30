import { Fragment, Suspense } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router';
import { queryClient } from './lib/queryClient';
import { retryingLazy, shouldReloadAfterPreloadError } from './lib/preloadRecovery';
import { ACCOUNT_CATEGORIES } from '@badlen/shared';
import { ACCOUNTS_LINES_KEY, ACCOUNTS_OPERATIONS_KEY } from './lib/wealthAddress';
import { SYNCS_PATH } from './components/BankSync';

// A rebuilt/redeployed app changes chunk hashes, so an already-open tab can fail
// to lazy-load a route ("Chargement..." that never resolves). Reload whenever a
// dynamic import fails so the page recovers instead of hanging.
if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', () => {
    if (shouldReloadAfterPreloadError()) window.location.reload();
  });
}
import { ThemeProvider } from './theme/ThemeProvider';
import { PrivacyProvider } from './lib/privacy';
import { AuthProvider } from './auth/AuthProvider';
import { ProtectedRoute } from './components/ProtectedRoute';
import { AppLayout } from './components/AppLayout';
// Login stays a static import for a fast first render of the sign-in screen.
import { Login } from './pages/Login';
import { pages } from './routeChunks';
import { usePageTitle } from './lib/pageTitle';
import { useWindowScroll } from './lib/useWindowScroll';

// Protected pages loaded on demand (per-route code splitting).
const Dashboard = retryingLazy(() => pages.Dashboard().then((m) => ({ default: m.Dashboard })));
const Settings = retryingLazy(() => pages.Settings().then((m) => ({ default: m.Settings })));
const Budget = retryingLazy(() => pages.Budget().then((m) => ({ default: m.Budget })));
const Accounts = retryingLazy(() => pages.Accounts().then((m) => ({ default: m.Accounts })));
const Add = retryingLazy(() => pages.Add().then((m) => ({ default: m.Add })));
const Tools = retryingLazy(() => pages.Tools().then((m) => ({ default: m.Tools })));
const Evolution = retryingLazy(() => pages.Evolution().then((m) => ({ default: m.Evolution })));
const Performance = retryingLazy(() =>
  pages.Performance().then((m) => ({ default: m.Performance })),
);
const Projections = retryingLazy(() =>
  pages.Projections().then((m) => ({ default: m.Projections })),
);
const Journey = retryingLazy(() => pages.Journey().then((m) => ({ default: m.Journey })));
const Advice = retryingLazy(() => pages.Advice().then((m) => ({ default: m.Advice })));
const Goals = retryingLazy(() => pages.Goals().then((m) => ({ default: m.Goals })));
const RealEstate = retryingLazy(() => pages.RealEstate().then((m) => ({ default: m.RealEstate })));
const Fees = retryingLazy(() => pages.Fees().then((m) => ({ default: m.Fees })));
const Learn = retryingLazy(() => pages.Learn().then((m) => ({ default: m.Learn })));
const Progression = retryingLazy(() =>
  pages.Progression().then((m) => ({ default: m.Progression })),
);
const NotFound = retryingLazy(() =>
  import('./pages/NotFound').then((m) => ({ default: m.NotFound })),
);
const ForgotPassword = retryingLazy(() =>
  import('./pages/PasswordReset').then((m) => ({ default: m.ForgotPassword })),
);
const ResetPassword = retryingLazy(() =>
  import('./pages/PasswordReset').then((m) => ({ default: m.ResetPassword })),
);
const ConfirmEmail = retryingLazy(() =>
  import('./pages/PasswordReset').then((m) => ({ default: m.ConfirmEmail })),
);
const AliveLink = retryingLazy(() =>
  import('./pages/RelayPages').then((m) => ({ default: m.AliveLink })),
);
const RelativeConfirm = retryingLazy(() =>
  import('./pages/RelayPages').then((m) => ({ default: m.RelativeConfirm })),
);
const SharedPage = retryingLazy(() =>
  import('./pages/SharedPage').then((m) => ({ default: m.SharedPage })),
);
const RelativeDossier = retryingLazy(() =>
  import('./pages/RelayPages').then((m) => ({ default: m.RelativeDossier })),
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

// The syncs were a tab of the wealth screen first; the bank's answer (`?banque=`) rides along.
function SyncsMoved() {
  const { search } = useLocation();
  return <Navigate to={`${SYNCS_PATH}${search}`} replace />;
}

function WindowScroll() {
  useWindowScroll();
  return null;
}

export function App() {
  usePageTitle();
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <PrivacyProvider>
          <BrowserRouter>
            <WindowScroll />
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
                <Route
                  path="/confirmer-adresse"
                  element={
                    <Suspense fallback={null}>
                      <ConfirmEmail />
                    </Suspense>
                  }
                />
                {/* The relay's links: the reader's reminder, and the relative, who has no account. */}
                <Route
                  path="/signe-de-vie"
                  element={
                    <Suspense fallback={null}>
                      <AliveLink />
                    </Suspense>
                  }
                />
                <Route
                  path="/proche/confirmer"
                  element={
                    <Suspense fallback={null}>
                      <RelativeConfirm />
                    </Suspense>
                  }
                />
                <Route
                  path="/proche/dossier"
                  element={
                    <Suspense fallback={null}>
                      <RelativeDossier />
                    </Suspense>
                  }
                />
                {/* A shared estate: opened by a link, with no account. */}
                <Route
                  path="/lien"
                  element={
                    <Suspense fallback={null}>
                      <SharedPage />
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
                    {/* The cushion and the projects were two subpages and are one
                        screen, the cushion at its head. Its old address is in readers'
                        bookmarks, so it stays declared and lands on the band it named. */}
                    <Route path="objectifs" element={<Goals />} />
                    <Route
                      path="objectifs/matelas"
                      element={<Navigate to="/objectifs#matelas" replace />}
                    />
                    <Route path="frais" element={<Fees />} />
                    {/* What the reader owns, by category. The category and the tab are
                      segments and not state: a tab has to survive a reload and be
                      sendable. The home is the one page of the section under
                      /patrimoine; every other one sits at the root, under its own word. */}
                    <Route path="patrimoine" element={<Accounts />} />
                    {/* The one category with a page of its own: its body is a card of
                        walls and not a table of accounts. Its own accounts stay on the
                        `compte` routes like every other category's. This page answers on
                        the two tabs a category has, the first writing no segment of its
                        own. */}
                    <Route path="immobilier" element={<RealEstate />} />
                    <Route path="immobilier/:tab" element={<RealEstate />} />
                    {/* The two readings crossing the envelopes, the tabs of the home. */}
                    <Route
                      path={ACCOUNTS_OPERATIONS_KEY}
                      element={<Accounts category={ACCOUNTS_OPERATIONS_KEY} />}
                    />
                    <Route
                      path={ACCOUNTS_LINES_KEY}
                      element={<Accounts category={ACCOUNTS_LINES_KEY} />}
                    />
                    <Route path="synchronisations" element={<SyncsMoved />} />
                    {/* One set of routes per category, and not a `:category` segment at
                        the root, which would take every address the app does not know
                        away from the 404 below (see `ACCOUNTS_SECTIONS`). The `compte`
                        segment is what tells the third segment apart from a tab slug,
                        and it is French for the same reason the rest of the path is. */}
                    {ACCOUNT_CATEGORIES.map((key) => (
                      <Fragment key={key}>
                        {key !== 'immobilier' && (
                          <Route path={key} element={<Accounts category={key} />} />
                        )}
                        {key !== 'immobilier' && (
                          <Route path={`${key}/:tab`} element={<Accounts category={key} />} />
                        )}
                        <Route
                          path={`${key}/compte/:accountId`}
                          element={<Accounts category={key} />}
                        />
                        <Route
                          path={`${key}/compte/:accountId/:tab`}
                          element={<Accounts category={key} />}
                        />
                      </Fragment>
                    ))}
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
                    <Route path="parcours" element={<Journey />} />
                    {/* The list of simulators on a phone, the first one beside its rail elsewhere. */}
                    <Route path="outils" element={<Tools />} />
                    <Route path="outils/:slug" element={<Tools />} />
                    <Route path="apprendre" element={<Learn />} />
                    <Route path="apprendre/cours" element={<Navigate to="/apprendre" replace />} />
                    <Route path="apprendre/cours/:slug" element={<Learn />} />
                    <Route path="apprendre/cours/:slug/:lesson" element={<Learn />} />
                    <Route path="apprendre/revision" element={<Learn />} />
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
                    <Route path="reglages/vous" element={<Settings />} />
                    <Route path="reglages/securite" element={<Settings />} />
                    <Route path="reglages/synchronisations" element={<Settings />} />
                    <Route path="reglages/acces" element={<Settings />} />
                    <Route path="reglages/notifications" element={<Settings />} />
                    <Route path="reglages/donnees" element={<Settings />} />
                    <Route path="reglages/transmission" element={<Settings />} />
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
