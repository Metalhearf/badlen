export const CHANNELS = ['ntfy', 'webhook', 'email'] as const;
export type Channel = (typeof CHANNELS)[number];

export const EVENTS = ['bank', 'sync', 'low', 'price', 'big', 'month'] as const;
export type EventId = (typeof EVENTS)[number];

export const THRESHOLD_MAX = 1_000_000_000;
export const TARGET_MAX = 2048;

/** What the Notifications tab edits. */
export interface NotificationSettings {
  active: boolean;
  channel: Channel;
  /** A topic or webhook address; the e-mail channel writes to the account's own address. */
  target: string;
  /** Off by default: a message then carries no figure, since a third-party service reads it. */
  amounts: boolean;
  events: Record<EventId, boolean>;
  lowBalance: number;
  bigExpense: number;
}

/** The settings plus the job's memory, which the screen never sees. */
export interface StoredNotifications extends NotificationSettings {
  /** When the big-expense scan last ran; operations created before it were already looked at. */
  since?: string;
  /** What was sent, by key, and the day it left. */
  sent: Record<string, string>;
}

export const DEFAULTS: NotificationSettings = {
  active: false,
  channel: 'ntfy',
  target: '',
  amounts: false,
  events: { bank: true, sync: true, low: true, price: true, big: false, month: false },
  lowBalance: 500,
  bigExpense: 300,
};

const SENT_CAP = 300;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Reads the `notifications` key of a user's preferences, which may hold anything a restore wrote. */
export function readNotifications(preferences: unknown): StoredNotifications {
  const raw =
    isRecord(preferences) && isRecord(preferences.notifications) ? preferences.notifications : {};
  const events = isRecord(raw.events) ? raw.events : {};
  const threshold = (v: unknown, fallback: number) =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= THRESHOLD_MAX ? v : fallback;
  const sent = isRecord(raw.sent)
    ? Object.fromEntries(Object.entries(raw.sent).filter(([, v]) => typeof v === 'string'))
    : {};
  return {
    active: raw.active === true,
    channel: CHANNELS.find((c) => c === raw.channel) ?? DEFAULTS.channel,
    target: typeof raw.target === 'string' ? raw.target.slice(0, TARGET_MAX) : '',
    amounts: raw.amounts === true,
    events: Object.fromEntries(
      EVENTS.map((e) => [e, typeof events[e] === 'boolean' ? events[e] : DEFAULTS.events[e]]),
    ) as Record<EventId, boolean>,
    lowBalance: threshold(raw.lowBalance, DEFAULTS.lowBalance),
    bigExpense: threshold(raw.bigExpense, DEFAULTS.bigExpense),
    since: typeof raw.since === 'string' ? raw.since : undefined,
    sent: sent as Record<string, string>,
  };
}

/** The part the screen reads and writes. */
export function publicSettings(s: NotificationSettings): NotificationSettings {
  const { active, channel, target, amounts, events, lowBalance, bigExpense } = s;
  return { active, channel, target, amounts, events, lowBalance, bigExpense };
}

/** Keeps the newest entries of the memory, so it cannot grow for ever. */
export function pruneSent(sent: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(sent)
      .sort(([, a], [, b]) => b.localeCompare(a))
      .slice(0, SENT_CAP),
  );
}
