import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import i18n from '../../i18n';
import { installLocalStorage } from '../../test/localStorage';
import { reachable } from '../../test/inert';

installLocalStorage();

/**
 * The rule of the danger zone, in one file: nothing on this card destroys anything on a
 * single click, and the three rows sharing one list relaxes nothing any of them asks for.
 *
 * The second half is the one worth spelling out. The lightest of the three could run on
 * a browser `window.confirm()`, a native box a stray Enter dismisses, while the two below
 * it want a password, a typed account name and a one-time code. Three rows that look
 * alike are one edit away from being alike, and the cheapest way for that to happen is
 * for the heaviest to drift down to meet the lightest. So every demand is asserted per
 * row, by id, and the row that asks for nothing is asserted to still take two presses.
 *
 * The exclusivity is here for a reason of its own: a half-filled confirmation left behind
 * a row nobody can see is a password sitting in the page after the reader believes they
 * cancelled. Opening another row must unmount the first, not hide it.
 */

const logout = vi.fn();

const { get, del } = await import('../../test/doubles/api');

/** Flipped by the suite that reads the card as the demonstration visitor. */
let demo = false;

const { stubSession } = await import('../../test/doubles/auth');
stubSession(() => ({ user: { username: 'ada', isDemo: demo }, logout, refresh: vi.fn() }));
const { DangerZoneCard } = await import('./DangerZone');

const t = (key: string, opts?: Record<string, unknown>) => i18n.t(`settings:${key}`, opts ?? {});

/** Every id of the list, in the order the card draws them. */
type Id = 'achievements' | 'course' | 'financial' | 'account';
const IDS: Id[] = ['achievements', 'course', 'financial', 'account'];

/** What each row is entitled to ask for, held here rather than read off the component. */
const DEMANDS: Record<Id, string[]> = {
  achievements: [],
  course: [],
  financial: ['password', 'secondFactor'],
  account: ['password', 'username', 'secondFactor'],
};

/** Let react-query's notifications, which go through a `setTimeout(cb, 0)`, land. */
const settle = async () => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

/**
 * The card once both of its queries have answered and the render carrying those answers
 * has happened. The wait is on the condition and not on a stretch of time, and that is
 * the whole of it.
 *
 * react-query hands an answer to React through a `setTimeout(cb, 0)` of its own, and it
 * only schedules that timer once the query's promise has settled, which is after the
 * `setTimeout(cb, 0)` a test starts in the same breath as `render`. Which millisecond
 * each of the two lands in is the machine's business, so `settle()` alone read the card
 * before its `/auth/2fa` answer on five of a hundred local runs: the row that promises a
 * one-time code had not yet been told there was one. The only reason the twenty-three
 * other tests here survived that is `open()`, which polls.
 *
 * Once `isFetching` is back to zero the notification is already scheduled, so the tick
 * below is an ordering rather than a race; and where the `/auth/2fa` answer has something
 * to say, the card is waited on rather than the clock.
 */
const atRest = async (client: QueryClient, twoFactor: boolean) => {
  await waitFor(() => expect(client.isFetching()).toBe(0));
  await settle();
  if (twoFactor)
    await waitFor(() =>
      expect(screen.getAllByText(t('danger.needs.secondFactor'))).toHaveLength(2),
    );
};

/** Mount the card with a second factor on or off, and let its two queries answer. */
async function mount({ twoFactor = false }: { twoFactor?: boolean } = {}) {
  get.mockImplementation((path: string) => {
    if (path.startsWith('/auth/2fa'))
      return Promise.resolve({ enabled: twoFactor, recoveryCodesLeft: twoFactor ? 10 : 0 });
    if (path.includes('deletion')) return Promise.resolve({ allowed: true, lastRealUser: false });
    if (path === '/course/progress') return Promise.resolve({ read: {}, quiz: {} });
    if (path.startsWith('/data/export')) return Promise.resolve({ scope: 'full' });
    return Promise.resolve({ tiers: [], reachedTier: 0, done: 0, total: 0, pct: 0, unseen: [] });
  });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const view = render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <DangerZoneCard />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  await atRest(client, twoFactor);
  return view;
}

/** The `<li>` of one action, which is what scopes every query below to its own row. */
const row = (id: Id) => document.querySelector(`[data-action="${id}"]`) as HTMLElement;

/** The button that opens a row, which is the only button a row shows at rest. */
const opener = (id: Id) =>
  within(row(id)).getByRole('button', { name: t(`danger.list.${id}.action`) });

/** The button that finishes an open row. */
const finisher = (id: Id) =>
  within(row(id)).getByRole('button', {
    name: t(`danger.list.${id}.confirmAction`),
  }) as HTMLButtonElement;

/**
 * Press a row's button and wait for its panel. The account row is shut while the instance
 * is still being asked whether this account may go, and a click on a disabled button is a
 * click that does nothing: without this the suite fails at random, on a race and not on a
 * defect.
 */
const open = async (id: Id) => {
  for (let tries = 0; tries < 20 && (opener(id) as HTMLButtonElement).disabled; tries++)
    await settle();
  await act(async () => opener(id).click());
  await settle();
};

/** Fill a labelled field the way a person would. */
function type(label: string, value: string) {
  // Testing Library reads a label with its non-breaking spaces collapsed into plain ones.
  fireEvent.change(screen.getByLabelText(label.replace(/\s/g, ' ')), { target: { value } });
}

/**
 * Everything a row wants, so that only the omission under test is missing. The code is
 * filled only when the account carries a second factor, since that is the only case where
 * the field is on the screen at all.
 */
function satisfy(id: Id, { skip }: { skip?: string } = {}) {
  const wants = DEMANDS[id];
  if (wants.includes('password') && skip !== 'password')
    type(t('danger.passwordLabel'), 'saumon-quai-1867');
  if (wants.includes('username') && skip !== 'username')
    type(t('danger.confirmLabel', { username: 'ada' }), 'ada');
  if (
    wants.includes('secondFactor') &&
    skip !== 'secondFactor' &&
    screen.queryByLabelText(t('secondFactor.codeLabel'))
  )
    type(t('secondFactor.codeLabel'), '123456');
}

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  demo = false;
  get.mockReset();
  del.mockReset();
  logout.mockReset();
});

describe('one click destroys nothing', () => {
  it.each(IDS)('%s opens a confirmation instead of acting', async (id) => {
    await mount();
    await open(id);

    // The request has not gone anywhere, and the button that would send it is a second,
    // different button inside the row that just unfolded.
    expect(del).not.toHaveBeenCalled();
    expect(finisher(id)).not.toBe(opener(id));
    expect(opener(id).getAttribute('aria-expanded')).toBe('true');
  });

  it.each(IDS)('%s leaves its own second button shut until it is satisfied', async (id) => {
    await mount({ twoFactor: true });
    await open(id);

    // The two rows that demand nothing are the ones this could have got wrong: their
    // second press is the whole of their confirmation, so it has to be live from the
    // start while the request is still not sent.
    if (DEMANDS[id].length === 0) {
      expect(finisher(id).disabled).toBe(false);
      return;
    }
    expect(finisher(id).disabled).toBe(true);
    await act(async () => finisher(id).click());
    expect(del).not.toHaveBeenCalled();
  });

  it('runs no browser dialog of its own anywhere on the card', async () => {
    // A native `window.confirm()` here is one system-font box and one Enter.
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    del.mockResolvedValue({});
    await mount();
    for (const id of ['achievements', 'course'] as const) {
      await open(id);
      await act(async () => finisher(id).click());
      await settle();
    }
    expect(confirm).not.toHaveBeenCalled();
    expect(del.mock.calls.map((c) => c[0])).toEqual(['/achievements', '/course/progress']);
    confirm.mockRestore();
  });
});

/**
 * The floor rose and no ceiling dropped. Each row is asked, one omission at a time, to
 * refuse what it announced it would want.
 */
describe('the merge relaxed nothing', () => {
  it.each([
    ['financial', 'password'],
    ['financial', 'secondFactor'],
    ['account', 'password'],
    ['account', 'username'],
    ['account', 'secondFactor'],
  ] as const)('%s still refuses to go without the %s', async (id, missing) => {
    await mount({ twoFactor: true });
    await open(id);
    satisfy(id, { skip: missing });

    expect(finisher(id).disabled).toBe(true);
    await act(async () => finisher(id).click());
    expect(del).not.toHaveBeenCalled();
  });

  it('takes the account name only when it is the account name', async () => {
    await mount();
    await open('account');
    type(t('danger.passwordLabel'), 'saumon-quai-1867');
    type(t('danger.confirmLabel', { username: 'ada' }), 'Ada');
    expect(finisher('account').disabled).toBe(true);

    type(t('danger.confirmLabel', { username: 'ada' }), 'ada');
    expect(finisher('account').disabled).toBe(false);
  });

  // The label is drawn in capitals by CSS, so the name to type is shown apart, as written.
  it('shows the name as stored, takes it trimmed, and says when it does not match', async () => {
    await mount();
    await open('account');
    expect(screen.getByText('ada').className).not.toContain('uppercase');
    type(t('danger.passwordLabel'), 'saumon-quai-1867');

    type(t('danger.confirmLabel'), 'adam');
    expect(screen.getByText(t('danger.confirmMismatch'))).toBeTruthy();
    expect(finisher('account').disabled).toBe(true);

    type(t('danger.confirmLabel'), ' ada ');
    expect(screen.queryByText(t('danger.confirmMismatch'))).toBeNull();
    expect(finisher('account').disabled).toBe(false);
  });

  it('keeps a phone keyboard from capitalising the name it compares exactly', async () => {
    await mount();
    await open('account');
    const field = screen.getByLabelText(
      t('danger.confirmLabel', { username: 'ada' }).replace(/\s/g, ' '),
    );
    expect(field.getAttribute('autocapitalize')).toBe('none');
  });

  it('asks the lighter of the two irreversible rows for one thing less', async () => {
    await mount();
    await open('financial');
    // No typed name here, which is the whole difference in weight: this one leaves the
    // reader able to sign in and restore the file they just took.
    expect(
      screen.queryByLabelText(t('danger.confirmLabel', { username: 'ada' }).replace(/\s/g, ' ')),
    ).toBeNull();
    expect(screen.getByLabelText(t('danger.passwordLabel'))).toBeTruthy();
  });

  it('announces on every row, at rest, exactly what that row will ask for', async () => {
    await mount({ twoFactor: true });
    for (const id of IDS) {
      const said = within(row(id))
        .getAllByRole('listitem')
        .map((li) => li.textContent);
      const wants = DEMANDS[id];
      for (const demand of wants) expect(said).toContain(t(`danger.needs.${demand}`));
      // And a row that asks for nothing beyond the second press says that much rather
      // than nothing at all.
      if (wants.length === 0) expect(said).toContain(t('danger.needs.confirm'));
    }
  });

  it('promises no code to an account that carries none', async () => {
    await mount({ twoFactor: false });
    expect(screen.queryByText(t('danger.needs.secondFactor'))).toBeNull();
    await open('financial');
    expect(screen.queryByLabelText(t('secondFactor.codeLabel'))).toBeNull();
  });

  it('sends the password in the body, and only what the row demanded', async () => {
    del.mockResolvedValue({ deleted: { accounts: 2, prices: 224 } });
    await mount();
    await open('financial');
    satisfy('financial');
    await act(async () => finisher('financial').click());
    await settle();

    expect(del).toHaveBeenCalledWith('/data/financial', { password: 'saumon-quai-1867' });
    expect(del.mock.calls[0]![0]).not.toContain('saumon');
    // The count comes back on the row, which is where the reader learns how many price
    // points they just lost.
    expect((await screen.findByRole('status')).textContent).toContain('224');
  });

  it('signs the reader out and leaves once the account is gone', async () => {
    del.mockResolvedValue({});
    await mount();
    await open('account');
    satisfy('account');
    await act(async () => finisher('account').click());
    await settle();

    expect(del).toHaveBeenCalledWith('/auth/me', { password: 'saumon-quai-1867' });
    expect(logout).toHaveBeenCalled();
  });
});

describe('one row open at a time', () => {
  it('closes the row that was open, and takes its password with it', async () => {
    await mount();
    await open('financial');
    type(t('danger.passwordLabel'), 'saumon-quai-1867');
    expect((screen.getByLabelText(t('danger.passwordLabel')) as HTMLInputElement).value).toBe(
      'saumon-quai-1867',
    );

    await open('account');
    // One confirmation on the screen, and it is the new one.
    expect(opener('financial').getAttribute('aria-expanded')).toBe('false');
    expect(opener('account').getAttribute('aria-expanded')).toBe('true');
    expect(within(row('financial')).queryByLabelText(t('danger.passwordLabel'))).toBeNull();

    // And going back finds an empty field rather than what was typed into it: the panel
    // was unmounted, not hidden.
    await open('financial');
    expect((screen.getByLabelText(t('danger.passwordLabel')) as HTMLInputElement).value).toBe('');
  });

  it('closes on Escape and hands focus back to the button that opened it', async () => {
    await mount();
    await open('account');
    await act(async () => {
      fireEvent.keyDown(window, { key: 'Escape' });
    });
    expect(opener('account').getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(opener('account'));
  });

  it('stays open, and keeps the other rows shut, while its request is under way', async () => {
    let refuse!: (e: Error) => void;
    del.mockImplementation(() => new Promise((_, reject) => (refuse = reject)));
    await mount();
    await open('financial');
    satisfy('financial');
    await act(async () => finisher('financial').click());
    await act(async () => {
      fireEvent.keyDown(window, { key: 'Escape' });
    });
    expect(opener('financial').getAttribute('aria-expanded')).toBe('true');
    expect((opener('account') as HTMLButtonElement).disabled).toBe(true);

    const { ApiError } = await import('../../lib/api');
    await act(async () => refuse(new ApiError(401, 'Mot de passe incorrect')));
    await settle();
    expect(within(row('financial')).getByRole('alert').textContent).toBe('Mot de passe incorrect');
  });
});

/**
 * This card said "Le compte de démonstration ne peut rien détruire." above a list whose
 * right-hand column was empty. The sentence was true and the empty column was the
 * defect: four gestures with nothing beside them show none of what the card offers, to
 * the one reader the demonstration is for, somebody weighing a self-hosted install.
 *
 * The sentence is gone rather than kept beside the veil: two spellings of one refusal in
 * one card is worse than the silence the sentence was written against.
 */
describe('the demonstration account', () => {
  it('reads the whole list, sees every button, and can press none of them', async () => {
    demo = true;
    const { container } = await mount();
    expect(screen.getByText(i18n.t('demoLock.note'))).toBeTruthy();
    for (const id of IDS) {
      // The gradation is still readable, which is the point of a veil rather than a
      // removal, and so is the button each row would offer.
      expect(
        within(row(id)).getByRole('heading', { name: t(`danger.list.${id}.title`) }),
      ).toBeTruthy();
      const button = within(row(id)).getByRole('button');
      expect(button.textContent).toBe(t(`danger.list.${id}.action`));
      expect(button.closest('[inert]')).not.toBeNull();
    }
    // And nothing anywhere in the card answers a Tab.
    expect(reachable(container)).toEqual([]);
  });

  it('leaves an ordinary account its four buttons, live', async () => {
    demo = false;
    const { container } = await mount();
    expect(screen.queryByText(i18n.t('demoLock.note'))).toBeNull();
    expect(container.querySelector('[inert]')).toBeNull();
    expect(reachable(container).length).toBe(IDS.length);
  });
});
