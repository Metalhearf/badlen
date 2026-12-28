import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import i18n from '../i18n';
import { installLocalStorage } from '../test/localStorage';
import { TIER_1_KEYS, achievementsFixture } from '../test/achievements';
import type { AchievementsData } from '../lib/achievements';
import { Progression } from './Progression';

installLocalStorage();

let payload: AchievementsData = achievementsFixture();
let failed = false;

const { stubAchievements } = await import('../test/doubles/achievements');
stubAchievements(() =>
  failed
    ? { data: undefined, isLoading: false, isError: true, isFetching: false }
    : { data: payload, isLoading: false },
);
/** The ten criteria of the demo account: tiers at 4/7, 3/7, 1/6 and 2/4. */
const DEMO_KEYS = [
  'account_created',
  'profile_filled',
  'first_account',
  'account_valued',
  'privacy_tried',
  'concept_read',
  'tool_used',
  'category_rule',
  'course_done',
  'data_exported',
];

/** Two of the three accounts tier 2 asks for are still missing. */
const DEMO_COUNTS = { three_accounts: 1 };

/** Every per-tier fraction the four tiers could produce, in any state. */
const TIER_FRACTIONS = ['0/7', '1/7', '4/7', '7/7', '0/6', '1/6', '6/6', '0/4', '2/4', '4/4'];

const mount = () =>
  render(
    <MemoryRouter>
      <Progression />
    </MemoryRouter>,
  );

/** The four steps of the rail: the criteria are a `ul`, so only these answer `ol > li`. */
const steps = (container: HTMLElement) => [...container.querySelectorAll('ol > li')];

const stepNamed = (name: string) =>
  screen.getByRole('button', { name: new RegExp(name) }).closest('li')!;

describe('Progression', () => {
  beforeEach(async () => {
    localStorage.clear();
    failed = false;
    payload = achievementsFixture(DEMO_KEYS, DEMO_COUNTS);
    await act(() => i18n.changeLanguage('fr'));
  });

  afterEach(cleanup);

  // A tier card carrying "4/7" next to a bar draws the same share twice, and the four
  // tiers hold 7, 7, 6 and 4 criteria, so "2/4" reads as further along than "3/7" while
  // being fewer steps done.
  it('shows no per-tier fraction, in any of the three states', async () => {
    for (const keys of [[], DEMO_KEYS, TIER_1_KEYS]) {
      payload = achievementsFixture(keys);
      const { container } = mount();
      const text = container.textContent ?? '';
      for (const fraction of TIER_FRACTIONS) expect(text).not.toContain(fraction);
      cleanup();
    }
  });

  // The countable criteria keep their own fraction: "1/3" says two accounts are
  // missing, which nothing else on the page says. A bar beside it would draw the same
  // share less precisely.
  it('keeps the fraction of a countable criterion, without a bar', () => {
    const { container } = mount();
    fireEvent.click(screen.getByRole('button', { name: /Prise en main/ }));
    expect(screen.getByText('1/3')).toBeTruthy();
    expect(container.querySelector('[class~="h-1.5"]')).toBeNull();
  });

  // Each tier says its own share: four unlabelled bars invite the reader to compare
  // lengths with nothing to check them against. The ring now sits on the rail, outside
  // the card's own button, so the step is what carries it.
  it('gives each tier its own percentage, in the ring the summary card uses', () => {
    const { container } = mount();
    // 4/7, 3/9, 1/7 and 2/4 of the demo account, rounded.
    expect(steps(container).map((li) => li.textContent?.match(/\d+%/)?.[0])).toEqual([
      '57%',
      '33%',
      '14%',
      '50%',
    ]);
    // The mark is still there to tell the cards apart.
    for (const mark of ['sprout', 'leaf', 'tree-deciduous', 'trophy']) {
      expect(steps(container).some((li) => li.querySelector(`.lucide-${mark}`))).toBe(true);
    }
  });

  // The two ends: an untouched tier must still read as a ring, and a finished one
  // must close fully rather than stop at 99%.
  it('reads at 0 and at 100 percent', () => {
    payload = achievementsFixture(TIER_1_KEYS);
    const { container } = mount();
    expect(steps(container).map((li) => li.textContent?.match(/\d+%/)?.[0])).toEqual([
      '100%',
      '0%',
      '0%',
      '0%',
    ]);
    // The empty ring is a drawn track, not a missing one: both circles are there. The
    // ring is the step's first svg, the criteria below it drawing circles of their own.
    expect(steps(container)[1]!.querySelector('svg')!.querySelectorAll('circle')).toHaveLength(2);
  });

  /* Audit finding: a newcomer was sent to pick a theme before adding an account, and a
     reader with accounts stayed on the first tier for want of one. */
  it('sends a newcomer to add an account before choosing a theme', () => {
    payload = achievementsFixture(['account_created']);
    mount();
    expect(screen.getByText(/Prochaine étape/).textContent).not.toContain('thème');
    expect(screen.getByRole('link', { name: /Y aller|Aller/ }).getAttribute('href')).not.toBe(
      '/reglages/apparence',
    );
  });

  it('puts a reader on the second step once only the theme is missing from the first', () => {
    payload = achievementsFixture(TIER_1_KEYS.filter((k) => k !== 'theme_picked'));
    mount();
    expect(screen.getByText('Vous êtes ici').closest('li')!.textContent).toContain('Prise en main');
  });

  // The order is the point of the drawing, so it has to survive as structure for a
  // reader who never sees the rail: one ordered list, the four steps in it, in order.
  it('lists the four tiers in order, as a list', () => {
    const { container } = mount();
    expect(container.querySelectorAll('ol')).toHaveLength(1);
    expect(steps(container).map((li) => li.querySelector('h2')?.textContent)).toEqual([
      'Découverte',
      'Prise en main',
      'Maîtrise',
      'Expert',
    ]);
  });

  // The hierarchy the page was missing: one step marked as the reader's own, read off
  // the same figure the summary card states, and the closed ones marked behind them.
  it('marks the step the reader stands on, and only that one', () => {
    mount();
    // Nothing closed yet, so the path stands the reader on the first step.
    expect(screen.getAllByText('Vous êtes ici')).toHaveLength(1);
    expect(stepNamed('Découverte').textContent).toContain('Vous êtes ici');

    cleanup();
    payload = achievementsFixture(TIER_1_KEYS);
    mount();
    expect(stepNamed('Découverte').textContent).toContain('Palier terminé');
    expect(stepNamed('Prise en main').textContent).toContain('Vous êtes ici');
    expect(screen.getAllByText('Vous êtes ici')).toHaveLength(1);
  });

  // The trap the drawing must not fall into: tier 4 is half done while the reader
  // stands on tier 1, which is an ordinary state. No step may read as held shut.
  it('leaves a later tier open while an earlier one is unfinished', () => {
    const { container } = mount();
    const expert = stepNamed('Expert');
    expect(expert.textContent).toContain('50%');
    // Neither a lock nor a label putting it out of reach: a header to open, like the rest.
    expect(expert.textContent).not.toContain('Vous êtes ici');
    expect(expert.textContent).not.toContain('Palier terminé');
    const header = expert.querySelector('button')!;
    expect(header.hasAttribute('disabled')).toBe(false);
    fireEvent.click(header);
    expect(expert.textContent).toContain('Ce que ça change');
    // The rail is a plain line between the steps, never a share of the path filled in.
    expect(container.querySelector('ol')!.className).not.toMatch(/\bbg-brand\b/);
  });

  // Level 2 because the page title is the h1 and a tier is a section under it.
  // The subject here is the wording, not the level; the level only locates them.
  it('titles each tier by name alone, with no tier number', () => {
    mount();
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'Découverte',
      'Prise en main',
      'Maîtrise',
      'Expert',
    ]);
  });

  it('replaces the reward row with what the tier changes', () => {
    mount();
    expect(screen.getByText('Ce que ça change')).toBeTruthy();
    expect(
      screen.getByText(/Avec un compte valorisé et votre profil renseigné, le patrimoine/),
    ).toBeTruthy();
    // The promise that never held: a badge, and a title in the sidebar.
    expect(screen.queryByText(/Badge Découverte/)).toBeNull();
    expect(screen.queryByText('Récompense')).toBeNull();
  });

  // A tier reads in the order it happens: the tier, what it asks for, then what it
  // changes. The check is on the markup, not on the paint, because that is the order
  // a screen reader gets: no visual-order CSS may put the consequence back on top.
  it('states the consequence after the criteria, in the markup', () => {
    mount();
    const header = screen.getByRole('button', { name: /Découverte/ });
    const card = header.parentElement!;
    const parts = [...card.children].map((el) => {
      if (el === header) return 'tier';
      if (el.tagName === 'UL') return 'criteria';
      return el.textContent?.startsWith('Ce que ça change') ? 'capability' : el.tagName;
    });
    expect(parts).toEqual(['tier', 'criteria', 'capability']);
    // Sequence in the markup is only the reading order if nothing reorders the paint.
    expect(card.className).not.toMatch(/\bflex-col-reverse\b/);
    for (const el of card.children) expect(el.className).not.toMatch(/\border-\d|\brow-start-/);
  });

  // A tier with no criteria in it: the card is a header and a consequence, with no
  // empty list holding the two apart.
  it('leaves no empty list in a tier that has no criteria', () => {
    const data = achievementsFixture();
    payload = {
      ...data,
      tiers: data.tiers.map((t) => (t.tier === 1 ? { ...t, achievements: [], total: 0 } : t)),
    };
    const { container } = mount();
    // Tier 1 is the one being worked on, so the page opens it by itself.
    expect(container.querySelectorAll('ul:empty')).toHaveLength(0);
    expect(screen.getByText('Ce que ça change')).toBeTruthy();
  });

  // Tiers 1 to 3 open something real; tier 4 does not. Saying so plainly is the
  // point of the row, and inventing a benefit would put the empty promise back.
  it('states that tier 4 opens nothing new', () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: /Expert/ }));
    expect(screen.getByText(/^Rien de nouveau ne se débloque ici :/)).toBeTruthy();
  });

  // A fraction of a named whole says something the ring cannot, unlike a fraction
  // of one unnamed tier. Both numbers stay.
  it('keeps the percentage in the ring and the overall count', () => {
    mount();
    expect(screen.getByText('37%')).toBeTruthy();
    expect(screen.getByText('10 succès sur 27')).toBeTruthy();
    expect(screen.getByText("Aucun palier terminé pour l'instant")).toBeTruthy();
  });

  it('names the completed tier without numbering it, and marks its card done', () => {
    payload = achievementsFixture(TIER_1_KEYS);
    mount();
    expect(screen.getByText('Palier terminé : Découverte')).toBeTruthy();
    expect(screen.getByText('7 succès sur 27')).toBeTruthy();
    // A finished tier folds itself, so open it back to read the card: two signals
    // of completeness left on it, where the fraction made three.
    fireEvent.click(screen.getByRole('button', { name: /Découverte/ }));
    expect(screen.getByText('Palier terminé')).toBeTruthy();
    expect(
      screen.getByText(/Avec un compte valorisé et votre profil renseigné, le patrimoine/),
    ).toBeTruthy();
  });

  // Nothing done at all: the state where a progress design breaks, and the one the
  // capability row has to survive at 1/7.
  it('renders the empty state with a capability row and no fraction', () => {
    payload = achievementsFixture(['account_created']);
    const { container } = mount();
    expect(screen.getByText('4%')).toBeTruthy();
    expect(screen.getByText('1 succès sur 27')).toBeTruthy();
    expect(screen.getByText('Ce que ça change')).toBeTruthy();
    expect(container.textContent).not.toContain('1/7');
  });

  it('carries the same wording in English', async () => {
    await act(() => i18n.changeLanguage('en'));
    mount();
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'Discovery',
      'Getting started',
      'Command',
      'Expert',
    ]);
    expect(screen.getByText('What this changes')).toBeTruthy();
    expect(
      screen.getByText(/^One valued account and your profile filled in, and net worth/),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Expert/ }));
    expect(screen.getByText(/^Nothing new opens here:/)).toBeTruthy();
  });

  it('says the load failed rather than loading for ever', () => {
    failed = true;
    mount();
    expect(screen.getByRole('alert').textContent).toContain(i18n.t('loadError.title'));
  });
});
