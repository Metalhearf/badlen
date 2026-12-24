import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18n from '../../i18n';
import { RELAY_SILENCE_DAYS } from '@badlen/shared';
import { installLocalStorage } from '../../test/localStorage';

installLocalStorage();

const { get, post, put, del } = await import('../../test/doubles/api');
const { stubSession } = await import('../../test/doubles/auth');
stubSession(() => ({ user: { username: 'bill', isDemo: false } }));
const { RelayCard } = await import('./RelayCard');

const OFF = { available: { mail: true, link: true }, relay: null, events: [] };
const ARMED = {
  ...OFF,
  relay: {
    relativeName: 'Claire Lionnaire',
    relativeEmail: 'claire@example.test',
    confirmedAt: '2026-10-29T10:00:00.000Z',
    withCode: true,
    withExport: false,
    silenceDays: 90,
    codeReadable: true,
    stage: 0,
    phase: 'armed',
    lastAliveAt: '2026-10-29T10:00:00.000Z',
    checkedAt: null,
    sendOn: '2027-02-17T10:00:00.000Z',
    onlineUntil: null,
    askAlive: false,
  },
  events: [{ at: '2026-10-29T10:00:00.000Z', kind: 'armed', detail: 'claire@example.test' }],
};

// react-query hands a resolved query over through `setTimeout(cb, 0)`.
const settle = () =>
  act(async () => {
    for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0));
  });

let root: HTMLElement;
const button = (label: string) =>
  [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!;
const label = (key: string, values: Record<string, string> = {}) =>
  i18n.t(`settings:${key}`, values);
const type = (selector: string, value: string) =>
  act(async () => {
    const el = root.querySelector<HTMLInputElement>(selector)!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });

async function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  root = render(
    <QueryClientProvider client={qc}>
      <RelayCard />
    </QueryClientProvider>,
  ).container;
  await settle();
}

describe('the relay card', () => {
  beforeEach(async () => {
    get.mockReset();
    post.mockReset();
    put.mockReset();
    await act(() => i18n.changeLanguage('fr'));
  });
  afterEach(cleanup);

  it('says what an instance lacks, and offers nothing it cannot do', async () => {
    get.mockResolvedValue({ ...OFF, available: { mail: false, link: true } });
    await mount();
    expect(root.textContent).toContain(label('relay.noMail'));
    expect(button(label('relay.setUp'))).toBeUndefined();
  });

  it('sets the relay up with the password, and shows the drawn code once', async () => {
    let status: unknown = OFF;
    get.mockImplementation(async () => status);
    put.mockImplementation(async () => {
      status = ARMED;
      return { code: 'ABCD-EFGH-JKMN-PQRS-TUVW' };
    });
    await mount();
    await act(async () => button(label('relay.setUp')).click());
    await type('#relay-name', 'Claire Lionnaire');
    await type('#relay-email', 'claire@example.test');
    const [useCode, withExport] = root.querySelectorAll<HTMLInputElement>('input[type=checkbox]');
    expect(withExport!.disabled).toBe(true);
    expect(root.textContent).toContain(label('relay.withExportNeedsCode'));
    await act(async () => useCode!.click());
    await act(async () => withExport!.click());
    await type('#relay-password', 'secret');
    await act(async () => button(label('relay.confirm')).click());
    await settle();

    expect(put).toHaveBeenCalledWith('/hand-over/relay', {
      relativeName: 'Claire Lionnaire',
      relativeEmail: 'claire@example.test',
      useCode: true,
      withExport: true,
      silenceDays: 90,
      password: 'secret',
    });
    expect(root.textContent).toContain('ABCD-EFGH-JKMN-PQRS-TUVW');
    expect(root.textContent).toContain(label('relay.state.armed'));

    await act(async () => button(label('relay.codeKept')).click());
    expect(root.textContent).not.toContain('ABCD-EFGH-JKMN-PQRS-TUVW');
  });

  it('says a held relay sends nothing, and names the address to check', async () => {
    get.mockResolvedValue({ ...ARMED, relay: { ...ARMED.relay, phase: 'held', sendOn: null } });
    await mount();
    expect(root.textContent).toContain(label('relay.state.held'));
    expect(root.textContent).toContain(label('relay.nextHeld', { email: 'claire@example.test' }));
  });

  it('names the relative, the day the letter would leave, and the journal', async () => {
    get.mockResolvedValue(ARMED);
    await mount();
    expect(root.textContent).toContain('Claire Lionnaire recevra votre lettre le 17 février 2027');
    expect(root.textContent).toContain(
      label('relay.event.armed', { detail: 'claire@example.test' }),
    );
  });

  it('changes the silence in the same form, with the day it moves the letter to', async () => {
    get.mockResolvedValue(ARMED);
    put.mockResolvedValue({ code: null });
    await mount();
    expect(root.textContent).toContain(label('relay.intro', { days: '90' }));
    await act(async () => button(label('relay.change')).click());
    expect(root.textContent).not.toContain(label('relay.silenceLong'));
    await act(async () => button(label('relay.silenceDays', { days: '90' })).click());
    await act(async () =>
      root
        .querySelector<HTMLButtonElement>(
          `[role=listbox] [role=option]:nth-child(${RELAY_SILENCE_DAYS.indexOf(180) + 1})`,
        )!
        .click(),
    );
    expect(root.textContent).toContain(label('relay.silenceLong'));
    await type('#relay-password', 'secret');
    await act(async () => button(label('relay.confirm')).click());
    await settle();
    expect(put).toHaveBeenCalledWith(
      '/hand-over/relay',
      expect.objectContaining({ silenceDays: 180 }),
    );
  });

  it('shows the code again for its paper, under the password, and prints it alone', async () => {
    get.mockResolvedValue(ARMED);
    post.mockResolvedValue({ code: 'ABCD-EFGH-JKMN-PQRS-TUVW' });
    await mount();
    await act(async () => button(label('relay.paper')).click());
    expect(root.textContent).toContain(label('relay.renewWhy', { name: 'Claire Lionnaire' }));
    await type('#relay-password', 'secret');
    await act(async () => button(label('relay.paperShow')).click());
    await settle();

    expect(post).toHaveBeenCalledWith('/hand-over/relay/code', {
      password: 'secret',
      renew: false,
    });
    const sheet = document.body.querySelector('.print-sheet')!;
    expect(sheet.parentElement).toBe(document.body);
    expect(sheet.textContent).toContain('ABCD-EFGH-JKMN-PQRS-TUVW');
    expect(sheet.textContent).toContain(label('relay.slip.for', { name: 'Claire Lionnaire' }));
    expect(sheet.textContent).not.toContain(label('relay.slip.export'));
    expect(window.location.href).not.toContain('ABCD');

    await act(async () => button(label('relay.codeKept')).click());
    expect(document.body.textContent).not.toContain('ABCD-EFGH-JKMN-PQRS-TUVW');
  });

  it('sends a trial to the reader, and says so', async () => {
    get.mockResolvedValue(ARMED);
    post.mockResolvedValue(undefined);
    await mount();
    await act(async () => button(label('relay.trial')).click());
    await type('#relay-password', 'secret');
    await act(async () => button(label('relay.trialSend')).click());
    await settle();
    expect(post).toHaveBeenCalledWith('/hand-over/relay/trial', { password: 'secret' });
    expect(root.textContent).toContain(label('relay.trialSent'));
  });

  it('folds how it works, and shows the latest three lines of the journal until asked', async () => {
    const events = ['armed', 'confirmed', 'alive', 'code_printed', 'trial_sent'].map((kind) => ({
      at: '2026-10-29T10:00:00.000Z',
      kind,
      detail: null,
    }));
    get.mockResolvedValue({ ...ARMED, events });
    await mount();
    expect(root.textContent).not.toContain(label('relay.machine'));
    await act(async () => button(label('relay.how')).click());
    expect(root.textContent).toContain(label('relay.machine'));

    const lines = () => root.querySelectorAll('li').length;
    expect(lines()).toBe(3);
    await act(async () => button(label('relay.journalAll', { count: '5' })).click());
    expect(lines()).toBe(5);
  });

  it('says the relay did not load rather than drawing a skeleton for ever', async () => {
    get.mockRejectedValue(new Error('down'));
    await mount();
    expect(root.querySelector('[role="alert"]')!.textContent).toContain(i18n.t('loadError.title'));
  });

  it('promises no date while the relative has not confirmed', async () => {
    get.mockResolvedValue({
      ...ARMED,
      relay: { ...ARMED.relay, confirmedAt: null, phase: 'waiting', sendOn: null },
    });
    await mount();
    expect(root.textContent).toContain(label('relay.state.waiting'));
    expect(root.textContent).toContain(label('relay.nextWaiting', { name: 'Claire Lionnaire' }));
    expect(root.textContent).not.toContain(label('relay.closed'));
  });

  it('keeps Cancel shut while the stop is being sent', async () => {
    get.mockResolvedValue(ARMED);
    del.mockReturnValue(new Promise(() => {}));
    await mount();
    await act(async () => button(label('relay.stop')).click());
    await type('#relay-password', 'secret');
    await act(async () => root.querySelector('form')!.requestSubmit());
    await settle();
    expect(button(label('relay.cancel')).disabled).toBe(true);
  });
});
