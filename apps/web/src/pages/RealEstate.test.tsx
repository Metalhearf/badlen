import { beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { act, render, screen } from '@testing-library/react';

const get = vi.fn();

vi.mock('../lib/api', () => ({
  api: { get: (path: string) => get(path), post: vi.fn(), patch: vi.fn(), del: vi.fn() },
  ApiError: class extends Error {},
}));
vi.mock('../auth/AuthProvider', () => ({ useAuth: () => ({ user: { isDemo: false } }) }));

const { RealEstate } = await import('./RealEstate');
const { formatEur } = await import('../lib/format');
const i18n = (await import('../i18n')).default;

/**
 * Ce que /immobilier affiche de la dette, et d'ou vient le chiffre.
 *
 * Les trois tuiles rendent `totals` tel que l'API le calcule, et ne recomputent rien. Elles
 * recomputaient: sur les seuls prets des murs listes, ce qui manquait 45 831,43 EUR de la
 * dette d'un lecteur ordinaire (le pret de sa SCPI et deux prets sans echeancier). Un
 * total recalcule dans le navigateur est une troisieme reponse a une question qui n'en a
 * qu'une, et c'est ce qui est verifie ici: les chiffres du DOM sont ceux de la charge
 * utile. La preuve sur les six gestes qui les faisaient divergerest du cote de l'API,
 * `real-estate/who-answers-the-debt.test.ts`.
 */

/** Le lecteur de l'audit, tel que GET /real-estate le rend maintenant. */
const RESPONSE = {
  properties: [
    {
      accountId: 'home',
      name: 'Residence principale',
      institution: null,
      openedAt: null,
      kind: 'residence_principale',
      areaSqm: null,
      address: null,
      builtYear: null,
      details: null,
      archived: false,
      value: 300000,
      balanceAsOf: '2026-01-01',
      equity: 120000,
      ltv: 60,
      loan: {
        accountId: 'mortgage',
        name: 'Pret residence',
        archived: false,
        remainingBalance: 180000,
        balanceAsOf: '2026-01-01',
        originalPrincipal: 240000,
        ratePct: 3,
        termMonths: 300,
        startDate: '2021-01-01',
        schedule: null,
      },
    },
    {
      accountId: 'scpi',
      name: 'SCPI',
      institution: null,
      openedAt: null,
      kind: 'scpi',
      areaSqm: null,
      address: null,
      builtYear: null,
      details: null,
      archived: false,
      value: 50000,
      balanceAsOf: '2026-01-01',
      equity: 14000,
      ltv: 72,
      loan: {
        accountId: 'scpi-loan',
        name: 'Pret SCPI',
        archived: false,
        remainingBalance: 36000,
        balanceAsOf: '2026-01-01',
        originalPrincipal: 40000,
        ratePct: 2.5,
        termMonths: 180,
        startDate: '2024-01-01',
        schedule: null,
      },
    },
  ],
  loans: [
    {
      accountId: 'mortgage',
      name: 'Pret residence',
      archived: false,
      remainingBalance: 180000,
      balanceAsOf: '2026-01-01',
      originalPrincipal: 240000,
      ratePct: 3,
      termMonths: 300,
      startDate: '2021-01-01',
      schedule: null,
    },
    {
      accountId: 'scpi-loan',
      name: 'Pret SCPI',
      archived: false,
      remainingBalance: 36000,
      balanceAsOf: '2026-01-01',
      originalPrincipal: 40000,
      ratePct: 2.5,
      termMonths: 180,
      startDate: '2024-01-01',
      schedule: null,
    },
    {
      accountId: 'works',
      name: 'Pret travaux',
      archived: true,
      remainingBalance: 18000,
      balanceAsOf: '2026-01-01',
      originalPrincipal: 20000,
      ratePct: 4,
      termMonths: null,
      startDate: '2025-06-01',
      schedule: null,
    },
  ],
  totals: { propertyValue: 300000, debt: 234000, equity: 66000 },
};

beforeAll(async () => {
  // Une langue par premier ecran: les deux espaces de noms que cette page lit, charges
  // avant le rendu, sinon les libelles arrivent une passe plus tard que les chiffres.
  await i18n.changeLanguage('fr');
  await i18n.loadNamespaces(['realEstate', 'wealth']);
});

/** Toute espace ramenee a l'espace ordinaire, celle que testing-library normalise deja. */
const plain = (s: string) => s.replace(/\s/g, ' ');

async function renderPage() {
  get.mockImplementation((path: string) => Promise.resolve(path === '/accounts' ? [] : RESPONSE));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <MemoryRouter initialEntries={['/patrimoine/immobilier']}>
      <QueryClientProvider client={client}>
        <RealEstate />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  /* react-query notifie a travers `setTimeout(cb, 0)`, donc le rendu qui porte la reponse
     est un macrotache derriere la promesse: deux tics et non une attente. Deux, parce que
     cette page pose DEUX requetes -- /accounts pour l'entete de categorie et /real-estate
     pour le corps -- et le premier tic n'en delivre qu'une. */
  for (let i = 0; i < 2; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
  return view;
}

describe('les tuiles de /immobilier', () => {
  it('rendent les totaux de la charge utile, sans en recalculer aucun', async () => {
    const { container } = await renderPage();

    /* Le libelle, puis la figure a cote: `textContent` brut et non une requete par role,
       et les espaces ramenes a l'espace ordinaire -- `formatEur` sépare les milliers par
       une espace fine insecable, que rien ne verrait a la lecture d'un diff. */
    const tile = (label: string) => {
      const head = [...container.querySelectorAll('p')].find((el) => el.textContent === label);
      return plain(head?.nextElementSibling?.textContent ?? '');
    };
    // `formatEur` et non un litteral: ce qui est verifie est le CHIFFRE, et une chaine
    // recopiee ferait echouer ce test sur l'espace fine insecable du separateur.
    expect(tile('Valeur des biens')).toBe(plain(formatEur(300000)));
    // 180 000 + 36 000 + 18 000: le pret de la SCPI et le pret archive compris.
    expect(tile('Capital restant dû')).toBe(plain(formatEur(234000)));
    expect(tile('Valeur nette')).toBe(plain(formatEur(66000)));
  });

  /* Le pret de la SCPI echappait a tout: la tuile l'ecartait comme du papier, et la carte
     n'etait pas dessinee non plus, parce que la SCPI *est* dans `properties` et *porte* ce
     pret. Il fallait donc que « pret sans carte » se demande des biens que cette page
     DESSINE, et non de tous ceux qu'elle recoit. */
  it('dessinent une carte pour tout pret qu aucune carte de bien ne porte', async () => {
    await renderPage();

    // Les murs, avec leur pret dedans.
    expect(screen.getByText('Residence principale')).toBeTruthy();
    // Et les deux prets sans carte de bien, chacun sous son nom.
    expect(screen.getByText('Pret SCPI')).toBeTruthy();
    expect(screen.getByText('Pret travaux')).toBeTruthy();
    // Le pret archive est liste et marque, jamais efface: la valeur nette le soustrait
    // toujours, et l'archivage est une etagere et non un remboursement.
    expect(screen.getAllByText('Archivé')).toHaveLength(1);
    // La SCPI reste une categorie de /patrimoine: aucune carte de bien pour elle ici.
    expect(screen.queryByRole('heading', { name: 'SCPI' })).toBeNull();
  });

  /* Un pret sans echeancier a bien un capital restant du: il n'a pas de repartition. La
     page en dessinait zero -- ni carte, ni chiffre, ni mention. */
  it('affichent la dette d un pret sans echeancier', async () => {
    await renderPage();

    expect(screen.getByText(plain(formatEur(180000)))).toBeTruthy();
    expect(screen.getByText(plain(formatEur(18000)))).toBeTruthy();
    // Et disent pourquoi le reste de la fiche est absent.
    expect(screen.getAllByText(/Aucun échéancier/).length).toBeGreaterThan(0);
  });
});
