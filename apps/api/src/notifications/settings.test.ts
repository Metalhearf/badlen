import { describe, expect, it } from 'vitest';
import { DEFAULTS, pruneSent, publicSettings, readNotifications } from './settings';

describe('reading the settings of an account', () => {
  it('starts switched off, with amounts off and the four default events on', () => {
    const s = readNotifications({});
    expect(s).toMatchObject({
      active: false,
      channel: 'ntfy',
      target: '',
      amounts: false,
      lowBalance: 500,
      bigExpense: 300,
      events: { bank: true, sync: true, low: true, price: true, big: false, month: false },
    });
  });

  it('falls back field by field on whatever a restore wrote', () => {
    const s = readNotifications({
      notifications: {
        active: 'yes',
        channel: 'carrier-pigeon',
        target: 42,
        amounts: 1,
        events: { bank: false, low: 'oui' },
        lowBalance: -5,
        bigExpense: 'lots',
        sent: { 'bank:x': '2026-07-01', bad: 3 },
      },
    });
    expect(s).toMatchObject({
      active: false,
      channel: DEFAULTS.channel,
      target: '',
      amounts: false,
      lowBalance: 500,
      bigExpense: 300,
      sent: { 'bank:x': '2026-07-01' },
    });
    expect(s.events).toEqual({ ...DEFAULTS.events, bank: false });
  });

  it('keeps what the account chose', () => {
    const s = readNotifications({
      notifications: {
        active: true,
        channel: 'email',
        amounts: true,
        lowBalance: 800,
        events: { big: true },
      },
    });
    expect(s).toMatchObject({ active: true, channel: 'email', amounts: true, lowBalance: 800 });
    expect(s.events.big).toBe(true);
  });
});

describe('what the screen is given', () => {
  it('leaves out the memory of the morning job', () => {
    const s = readNotifications({
      notifications: { since: '2026-07-01T00:00:00Z', sent: { a: 'b' } },
    });
    expect(Object.keys(publicSettings(s)).sort()).toEqual(
      ['active', 'amounts', 'bigExpense', 'channel', 'events', 'lowBalance', 'target'].sort(),
    );
  });
});

describe('the memory of what was sent', () => {
  it('keeps the newest 300 entries', () => {
    const sent = Object.fromEntries(
      Array.from({ length: 350 }, (_, i) => [
        `k${i}`,
        `2026-01-${String((i % 28) + 1).padStart(2, '0')}`,
      ]),
    );
    sent.fresh = '2027-01-01';
    const kept = pruneSent(sent);
    expect(Object.keys(kept)).toHaveLength(300);
    expect(kept.fresh).toBe('2027-01-01');
  });
});
