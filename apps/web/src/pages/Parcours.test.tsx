import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { TimelineItem } from '@badlen/shared';
import { installLocalStorage } from '../test/localStorage';
import { installMatchMedia } from '../test/matchMedia';

installLocalStorage();
// Wide unless a test says otherwise: a phone draws the thread instead.
const media = installMatchMedia(false);

const { ApiError, get, patch } = await import('../test/doubles/api');
const { Parcours } = await import('./Parcours');
const i18n = (await import('../i18n')).default;

const item = (over: Partial<TimelineItem> & Pick<TimelineItem, 'key' | 'type' | 'date'>) =>
  ({
    category: over.type.split('.')[0],
    precision: 'day',
    approximate: false,
    end: null,
    endPrecision: null,
    ongoing: false,
    name: null,
    note: null,
    age: null,
    source: 'stated',
    accountId: null,
    onCharts: true,
    hidden: false,
    ...over,
  }) as TimelineItem;

const TIMELINE = {
  birthDate: '1988-06-15',
  suggestions: [],
  dismissedSuggestions: [],
  nextSuggestions: null,
  items: [
    item({ key: 'profile:birth', type: 'family.birth', date: '1988-06-15', source: 'profile' }),
    item({ key: 'event:pacs', type: 'family.pacs', date: '2013-06-22', note: 'avec Camille' }),
    item({
      key: 'account:pea:opened',
      type: 'account.opened',
      date: '2016-10-01',
      name: 'PEA',
      source: 'account',
    }),
    item({
      key: 'profile:retirement',
      type: 'work.retirement',
      date: '2052-06-15',
      precision: 'month',
      approximate: true,
      age: 64,
      source: 'profile',
    }),
    item({
      key: 'account:cto:opened',
      type: 'account.opened',
      date: '2018-10-01',
      name: 'CTO',
      source: 'account',
      hidden: true,
    }),
  ],
};

async function settle(ticks = 4) {
  for (let i = 0; i < ticks; i += 1) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

// What GET /timeline answers; a test reassigns it before the refetch it causes.
let answer: object = TIMELINE;

async function mount(first: object = TIMELINE) {
  answer = first;
  get.mockImplementation((path: string) => Promise.resolve(path === '/timeline' ? answer : []));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <Parcours />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  await settle();
}

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});
afterEach(cleanup);

describe('Parcours', () => {
  it('lists what is ahead first, then the past latest first, hidden items left out', async () => {
    await mount();
    const rows = [...document.querySelectorAll('li')]
      .map((li) => li.textContent ?? '')
      .filter((text) => /Saisi|Tiré/.test(text));
    expect(rows.map((r) => r.match(/(Départ|PACS|Ouverture|Naissance)/)?.[0])).toEqual([
      'Départ',
      'Ouverture',
      'PACS',
      'Naissance',
    ]);
    expect(document.body.textContent).not.toContain('CTO');
    expect(document.body.textContent).toContain('1 événement masqué.');
  });

  it('offers to correct a stated event and only to hide a derived one', async () => {
    await mount();
    expect(screen.getByRole('button', { name: /^Modifier «.PACS.»$/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Modifier « Ouverture/ })).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: /^Masquer «.Ouverture d'un compte · PEA.»$/ }),
    );
    await settle();
    expect(patch).toHaveBeenCalledWith('/auth/me/preferences', {
      hiddenTimeline: ['account:cto:opened', 'account:pea:opened'],
    });
  });

  it('keeps a hidden row in place, saying so, with the focus on the way back', async () => {
    await mount();
    const pea = /«.Ouverture d'un compte · PEA.»$/;
    const hide = screen.getByRole('button', { name: new RegExp(`^Masquer ${pea.source}`) });
    hide.focus();
    fireEvent.click(hide);
    await settle();
    const back = screen.getByRole('button', { name: new RegExp(`^Réafficher ${pea.source}`) });
    expect(document.activeElement).toBe(back);
    expect(back.closest('li')?.textContent).toContain('Masqué de la frise');
    expect(screen.getByRole('status').textContent).toMatch(/PEA.» masqué/);
    expect(document.body.textContent).toContain('2 événements masqués.');

    fireEvent.click(back);
    await settle();
    expect(patch).toHaveBeenLastCalledWith('/auth/me/preferences', {
      hiddenTimeline: ['account:cto:opened'],
    });
    expect(document.activeElement?.getAttribute('aria-label')).toMatch(/^Masquer /);
  });

  it('tells a refused hide on the row pressed, not at the top of the page', async () => {
    await mount();
    patch.mockRejectedValueOnce(new ApiError(403, 'La démonstration est en lecture seule.'));
    const hide = screen.getByRole('button', { name: /^Masquer «.Ouverture d'un compte · PEA.»$/ });
    fireEvent.click(hide);
    await settle();
    expect(screen.getByRole('alert').closest('li')).toBe(hide.closest('li'));
    expect(hide.closest('li')?.textContent).toContain('lecture seule');
  });

  it('sets a suggestion aside for good, keeps it in place to undo, and shows the next', async () => {
    const tx = (id: string, amount: string, label: string) => ({
      transactionId: id,
      date: '2024-03-10',
      label,
      amount,
      accountId: 'cc',
    });
    const [car, roof, piano] = [
      tx('car', '-9500.00', 'Garage Martin'),
      tx('roof', '-6000.00', 'Toiture'),
      tx('piano', '-4000.00', 'Piano'),
    ];
    await mount({ ...TIMELINE, suggestions: [car, roof] });

    answer = { ...TIMELINE, suggestions: [roof, piano], dismissedSuggestions: ['car'] };
    const out = screen.getByRole('button', { name: /^Pas notable.: Garage Martin$/ });
    out.focus();
    fireEvent.click(out);
    await settle(8);
    expect(patch).toHaveBeenCalledWith('/auth/me/preferences', { dismissedSuggestions: ['car'] });
    const undo = screen.getByRole('button', { name: /^Annuler, reproposer Garage Martin$/ });
    expect(document.activeElement).toBe(undo);
    expect(undo.closest('li')?.textContent).toContain('Écartée');
    const rows = [...document.querySelectorAll('li')].map((li) => li.textContent ?? '');
    expect(rows.filter((r) => /Garage Martin|Toiture|Piano/.test(r))).toHaveLength(3);
    expect(document.body.textContent).toContain('1 suggestion écartée.');

    answer = { ...TIMELINE, suggestions: [car, roof, piano] };
    fireEvent.click(undo);
    await settle(8);
    expect(patch).toHaveBeenLastCalledWith('/auth/me/preferences', { dismissedSuggestions: [] });
    expect(document.activeElement?.getAttribute('aria-label')).toMatch(
      /^Pas notable.: Garage Martin$/,
    );
  });

  it('pages to other suggestions, goes down a floor, and says when none are left', async () => {
    const tx = (id: string, amount: string) => ({
      transactionId: id,
      date: '2024-03-10',
      label: id,
      amount,
      accountId: 'cc',
    });
    const pages: Record<string, object> = {
      '/timeline/suggestions?skip=3&floor=1500': {
        suggestions: [tx('Cuisine', '-2000.00')],
        dismissedSuggestions: [],
        nextSuggestions: { skip: 4, floor: 500 },
      },
      '/timeline/suggestions?skip=4&floor=500': {
        suggestions: [tx('Vélo', '-600.00')],
        dismissedSuggestions: [],
        nextSuggestions: null,
      },
    };
    await mount({
      ...TIMELINE,
      suggestions: [tx('Voiture', '-9000.00')],
      nextSuggestions: { skip: 3, floor: 1500 },
    });
    get.mockImplementation((path: string) =>
      Promise.resolve(path === '/timeline' ? answer : (pages[path] ?? [])),
    );
    const card = () =>
      screen.getByRole('heading', { name: 'Suggestions' }).closest('.rounded-card')!;

    fireEvent.click(screen.getByRole('button', { name: "Voir d'autres suggestions" }));
    await settle(8);
    expect(card().textContent).toContain('Cuisine');
    expect(card().textContent).not.toContain('Voiture');
    expect(document.activeElement?.tagName).toBe('UL');
    expect(card().textContent).toMatch(/Plus aucune dépense au-dessus de 1\s500\s€/);

    fireEvent.click(screen.getByRole('button', { name: /^Voir celles de plus de 500\s€$/ }));
    await settle(8);
    expect(card().textContent).toContain('Vélo');
    expect(card().textContent).toContain("Plus d'autre suggestion");
    expect(screen.queryByRole('button', { name: /Voir/ })).toBeNull();
  });

  // B12: nothing shown yet is not "no more".
  it('opens empty on "none above", not "no more above"', async () => {
    await mount({ ...TIMELINE, suggestions: [], nextSuggestions: { skip: 0, floor: 500 } });
    const text = screen
      .getByRole('heading', { name: 'Suggestions' })
      .closest('.rounded-card')!.textContent;
    expect(text).toMatch(/Aucune dépense au-dessus de 1\s500\s€/);
    expect(text).not.toContain('Plus aucune');
  });

  it('dates the retirement tile from the profile, and says how far it is', async () => {
    await mount();
    expect(document.body.textContent).toContain('Départ à la retraite');
    expect(document.body.textContent).toMatch(/vers juin 2052 · dans \d+ ans/);
  });
});

describe('the chronology, a lot at a time', () => {
  const many = (n: number, year: (i: number) => number, prefix: string) =>
    Array.from({ length: n }, (_, i) =>
      item({ key: `event:${prefix}${i}`, type: 'family.pacs', date: `${year(i)}-01-01` }),
    );
  const rows = () =>
    [...document.querySelectorAll('li')].filter((li) => /Saisi/.test(li.textContent ?? ''));
  // By text rather than by role: a role query walks the whole page, and this one is long.
  const more = (name: string) =>
    [...document.querySelectorAll('button')].find((b) => b.textContent === name) ?? null;

  it('opens on the rows nearest today on both sides, and walks each one to its end', async () => {
    await mount({
      ...TIMELINE,
      items: [...many(45, (i) => 1980 + i, 'p'), ...many(21, (i) => 2030 + i, 'a')],
    });
    expect(rows()).toHaveLength(40);
    // The far future and the far past are the ones held back.
    const listed = rows()
      .map((li) => li.textContent)
      .join();
    expect(listed).toContain('2049');
    expect(listed).not.toContain('2050');
    expect(listed).toContain('2005');
    expect(listed).not.toContain('2004');

    fireEvent.click(more('Charger le suivant (1 restant)')!);
    expect(rows()).toHaveLength(41);
    expect(more('Charger le suivant (1 restant)')).toBeNull();

    fireEvent.click(more('Charger les suivants (25 restants)')!);
    fireEvent.click(more('Charger les suivants (5 restants)')!);
    expect(rows()).toHaveLength(66);
    expect(document.body.textContent).not.toContain('Charger');
  });
});

describe('on a phone, one thread', () => {
  beforeAll(() => media.emit(true));
  afterAll(() => media.emit(false));
  const button = (name: string) =>
    [...document.querySelectorAll('button')].find((b) => b.textContent?.startsWith(name));

  // Decision 3 of 2026-10-29: time runs down the page, so what is coming starts with the nearest.
  it('runs time down to today and on, folds the far future at the bottom, and drops the tiles', async () => {
    await mount({
      ...TIMELINE,
      items: [
        ...TIMELINE.items,
        item({ key: 'event:job', type: 'work.job', date: '2010-09-01', end: '2015-06-01' }),
      ],
    });
    expect(document.body.textContent).not.toContain('Prochains repères');
    expect(document.body.textContent).not.toContain('Toute la vie');
    const order = [...document.querySelectorAll('ol li')]
      .map((li) => li.textContent ?? '')
      .map((text) => text.match(/Aujourd'hui|Fin · Emploi|Emploi|PACS|Ouverture|Naissance/)?.[0])
      .filter((label, i, all) => label && label !== all[i - 1]);
    expect(order).toEqual([
      'Naissance',
      'Emploi',
      'PACS',
      'Fin · Emploi',
      'Ouverture',
      "Aujourd'hui",
    ]);

    fireEvent.click(button('1 événement plus loin, jusqu')!);
    expect(document.activeElement?.textContent).toContain('Départ à la retraite');
  });

  it('unfolds a derived row onto hide and its source, and keeps it greyed to show again', async () => {
    await mount();
    const row = button('1 oct. 2016')!;
    const unfold = document.getElementById(row.getAttribute('aria-controls')!)!;
    expect(unfold.hasAttribute('inert')).toBe(true);
    fireEvent.click(row);
    expect(row.getAttribute('aria-expanded')).toBe('true');
    expect(unfold.hasAttribute('inert')).toBe(false);
    expect(unfold.textContent).toMatch(/Tiré du compte «.PEA.»/);

    const hide = within(unfold).getByRole('button', { name: /^Masquer «.Ouverture/ });
    hide.focus();
    fireEvent.click(hide);
    await settle();
    expect(patch).toHaveBeenLastCalledWith('/auth/me/preferences', {
      hiddenTimeline: ['account:cto:opened', 'account:pea:opened'],
    });
    const back = within(unfold).getByRole('button', { name: /^Réafficher «.Ouverture/ });
    expect(document.activeElement).toBe(back);
    expect(row.closest('li')?.textContent).toContain('Masqué de la frise');
  });

  it('unfolds a stated row onto correcting it', async () => {
    await mount();
    fireEvent.click(button('22 juin 2013')!);
    expect(screen.getByRole('button', { name: /^Modifier «.PACS.»$/ }).textContent).toBe(
      'Modifier',
    );
    expect(screen.queryByRole('button', { name: /^Masquer «.PACS/ })).toBeNull();
  });
});
