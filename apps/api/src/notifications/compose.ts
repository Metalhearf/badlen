import { BCP47, formatEur, type Locale } from '@badlen/shared';
import type { EventId } from './settings';

/** One message, before it is sent; `key` is what the job remembers so it never sends it twice. */
export interface Note {
  event: EventId;
  key: string;
  title: string;
  body: string;
}

const day = (iso: string, locale: Locale) =>
  new Intl.DateTimeFormat(BCP47[locale], { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(
    new Date(`${iso.slice(0, 10)}T12:00:00Z`),
  );

const eur = (v: string | number, locale: Locale) => formatEur(v, { locale });

const COLON = { fr: ' :', en: ':' } as const;

export function bankExpiry(
  a: { id: string; bank: string; validUntil: string; daysLeft: number },
  locale: Locale,
): Note {
  const date = day(a.validUntil, locale);
  const today = a.daysLeft <= 0;
  const title =
    locale === 'fr'
      ? today
        ? `Accès à ${a.bank}${COLON.fr} fin aujourd'hui`
        : `Accès à ${a.bank}${COLON.fr} fin dans ${a.daysLeft} jour${a.daysLeft > 1 ? 's' : ''}`
      : today
        ? `${a.bank} access: ends today`
        : `${a.bank} access: ends in ${a.daysLeft} day${a.daysLeft > 1 ? 's' : ''}`;
  const body =
    locale === 'fr'
      ? `Renouvelez-le avant le ${date} dans Réglages, Synchronisations, ou la lecture s'arrêtera.`
      : `Renew it before ${date} in Settings, Syncs, or the reading will stop.`;
  return {
    event: 'bank',
    key: `bank:${a.id}:${a.validUntil.slice(0, 10)}:${today ? 'day' : 'soon'}`,
    title,
    body,
  };
}

const REASONS = {
  fr: {
    busy: "La banque a répondu qu'elle était occupée.",
    key: 'La clé Enable Banking a été refusée.',
    unavailable: "La banque n'a pas répondu.",
  },
  en: {
    busy: 'The bank said it was busy.',
    key: 'The Enable Banking key was refused.',
    unavailable: 'The bank did not answer.',
  },
} as const;

export function readFailed(
  a: { id: string; bank: string; at: string; reason: 'busy' | 'key' | 'unavailable' },
  locale: Locale,
): Note {
  const reason = REASONS[locale][a.reason] ?? REASONS[locale].unavailable;
  return {
    event: 'sync',
    key: `sync:${a.id}:${a.at}`,
    title: locale === 'fr' ? `Lecture de ${a.bank} en échec` : `Reading ${a.bank} failed`,
    body:
      locale === 'fr'
        ? `${reason} Badlen réessaiera à la prochaine heure de lecture.`
        : `${reason} Badlen will try again at the next reading time.`,
  };
}

export function lowBalance(
  p: { first: string; balance: number; threshold: number },
  amounts: boolean,
  locale: Locale,
): Note {
  const date = day(p.first, locale);
  const fr = locale === 'fr';
  const title = amounts
    ? fr
      ? `Compte courant sous ${eur(p.threshold, locale)} le ${date}`
      : `Checking account below ${eur(p.threshold, locale)} on ${date}`
    : fr
      ? `Compte courant sous votre seuil le ${date}`
      : `Checking account below your threshold on ${date}`;
  const basis = fr
    ? 'Projection faite des dépenses récurrentes et de la moyenne des 90 derniers jours.'
    : 'Projection from the recurring operations and the 90-day average.';
  const body = amounts
    ? `${fr ? `Solde projeté ce jour-là${COLON.fr}` : 'Projected balance that day:'} ${eur(p.balance, locale)}. ${basis}`
    : basis;
  return { event: 'low', key: `low:${p.first}`, title, body };
}

export function priceChange(
  r: { label: string; amount: string; previous: string },
  amounts: boolean,
  locale: Locale,
): Note {
  const fr = locale === 'fr';
  return {
    event: 'price',
    key: `price:${r.label}:${r.amount}`,
    title: fr ? `${r.label} change de prix` : `${r.label} changes price`,
    body: amounts
      ? fr
        ? `${eur(r.amount, locale)} au lieu de ${eur(r.previous, locale)} à chaque prélèvement.`
        : `${eur(r.amount, locale)} instead of ${eur(r.previous, locale)} on each charge.`
      : fr
        ? 'Le nouveau montant est visible dans Budget.'
        : 'The new amount is shown in Budget.',
  };
}

export function bigExpense(
  t: { id: string; amount: string; label: string },
  amounts: boolean,
  locale: Locale,
): Note {
  const fr = locale === 'fr';
  return {
    event: 'big',
    key: `big:${t.id}`,
    title: amounts
      ? fr
        ? `Dépense de ${eur(t.amount, locale)}`
        : `Expense of ${eur(t.amount, locale)}`
      : fr
        ? 'Grosse dépense'
        : 'Large expense',
    body: t.label,
  };
}

export function monthSummary(
  m: { month: string; income: string; expenses: string; savingsRate: number },
  amounts: boolean,
  locale: Locale,
): Note {
  const fr = locale === 'fr';
  const name = new Intl.DateTimeFormat(BCP47[locale], { month: 'long', timeZone: 'UTC' }).format(
    new Date(`${m.month}-15T12:00:00Z`),
  );
  return {
    event: 'month',
    key: `month:${m.month}`,
    title: fr ? `Le bilan de ${name}` : `${name} in review`,
    body: amounts
      ? fr
        ? `Entrées ${eur(m.income, locale)}, sorties ${eur(m.expenses, locale)}, taux d'épargne ${m.savingsRate} %.`
        : `Income ${eur(m.income, locale)}, spending ${eur(m.expenses, locale)}, savings rate ${m.savingsRate}%.`
      : fr
        ? 'Le détail est dans Budget.'
        : 'The details are in Budget.',
  };
}
