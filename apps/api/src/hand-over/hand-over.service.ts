import { Injectable } from '@nestjs/common';
import Decimal from 'decimal.js';
import {
  BCP47,
  accountTypeLabel,
  formatEur,
  isAssetPosition,
  isLiabilityAccount,
  maskIban,
  type Locale,
} from '@badlen/shared';
import { PrismaService } from '../prisma/prisma.service';
import { ValuationService } from '../accounts/valuation.service';
import { msg, msgWith } from '../common/errors';
import { currentLocale } from '../common/request-locale';
import type { HandOverDto } from './dto';
import { renderLetter } from './letter-pdf';

export interface LetterAccount {
  name: string;
  type: string;
  institution: string | null;
  iban: string | null;
  openedAt: string | null;
  valueEur: string;
  /** The name of the property a loan finances. */
  finances: string | null;
}

interface LetterSection {
  heading: string;
  text: string;
}

export interface Letter {
  title: string;
  byline: string;
  before: LetterSection[];
  accounts: {
    heading: string;
    groups: { heading: string; lines: { name: string; detail: string; amount: string | null }[] }[];
    total: string | null;
  } | null;
  after: LetterSection[];
  footer: (page: number, pages: number) => string;
}

type LetterFields = Pick<HandOverDto, 'note' | 'contacts' | 'papers' | 'untracked' | 'showAmounts'>;

const EMPTY: LetterFields = {
  note: '',
  contacts: '',
  papers: '',
  untracked: '',
  showAmounts: true,
};

// Every line is laid out on the shared event loop; past this a relative reads a count instead.
const LINES_PER_GROUP = 50;

/** Everything the letter says, in one language, with no layout. */
export function composeLetter(
  input: { holder: string; fields: LetterFields; accounts: LetterAccount[]; today: Date },
  locale: Locale,
): Letter {
  const { fields } = input;
  const day = (d: Date, utc = false) =>
    new Intl.DateTimeFormat(BCP47[locale], {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      ...(utc ? { timeZone: 'UTC' } : {}),
    }).format(d);
  const month = (iso: string) =>
    new Intl.DateTimeFormat(BCP47[locale], {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(`${iso}T00:00:00Z`));
  const today = day(input.today);
  const section = (heading: string, text: string) =>
    text.trim() ? [{ heading, text: text.trim() }] : [];

  const groups = new Map<string, { name: string; detail: string; amount: string | null }[]>();
  let assets = new Decimal(0);
  let debts = new Decimal(0);
  for (const a of input.accounts) {
    const type = accountTypeLabel(a.type, locale);
    const detail = [
      type !== a.name && type,
      a.iban && maskIban(a.iban),
      a.openedAt && msgWith('letter.since', month(a.openedAt), locale),
      a.finances && msgWith('letter.finances', a.finances, locale),
      a.type === 'av' && msg('letter.avNote', locale),
      a.type === 'crypto_wallet' && msg('letter.cryptoNote', locale),
    ]
      .filter(Boolean)
      .join(' · ');
    const value = new Decimal(a.valueEur);
    if (isAssetPosition({ valueEur: value, liability: isLiabilityAccount(a.type) }))
      assets = assets.plus(value);
    else debts = debts.plus(value.abs());
    const key = a.institution?.trim() || type;
    const line = {
      name: a.name,
      detail,
      amount: fields.showAmounts ? formatEur(a.valueEur, { locale }) : null,
    };
    const group = groups.get(key);
    if (group) group.push(line);
    else groups.set(key, [line]);
  }
  for (const lines of groups.values()) {
    const rest = lines.length - LINES_PER_GROUP;
    if (rest > 0)
      lines.splice(LINES_PER_GROUP, rest, {
        name: msgWith('letter.more', String(rest), locale),
        detail: '',
        amount: null,
      });
  }

  return {
    title: msg('letter.title', locale),
    byline: [input.holder, msgWith('letter.asOf', today, locale), msg('letter.from', locale)].join(
      ' · ',
    ),
    before: [
      ...section(msg('letter.message', locale), fields.note),
      ...section(msg('letter.contacts', locale), fields.contacts),
      ...section(msg('letter.papers', locale), fields.papers),
    ],
    accounts: groups.size
      ? {
          heading: msg('letter.accounts', locale),
          groups: [...groups].map(([heading, lines]) => ({ heading, lines })),
          total: fields.showAmounts
            ? msgWith(
                'letter.total',
                [formatEur(assets.toFixed(2), { locale }), formatEur(debts.toFixed(2), { locale })],
                locale,
              )
            : null,
        }
      : null,
    after: [
      ...section(msg('letter.untracked', locale), fields.untracked),
      {
        heading: msg('letter.notTitle', locale),
        text: fields.showAmounts
          ? `${msg('letter.notBody', locale)} ${msgWith('letter.amountsNote', today, locale)}`
          : msg('letter.notBody', locale),
      },
    ],
    footer: (page, pages) => msgWith('letter.footer', [today, String(page), String(pages)], locale),
  };
}

@Injectable()
export class HandOverService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly valuation: ValuationService,
  ) {}

  async get(userId: string) {
    const [row, left] = await Promise.all([
      this.prisma.handOver.findUnique({ where: { userId } }),
      this.prisma.account.findMany({ where: { userId, inLetter: false }, select: { id: true } }),
    ]);
    return {
      ...EMPTY,
      ...(row && pickFields(row)),
      updatedAt: row?.updatedAt ?? null,
      excluded: left.map((a) => a.id),
    };
  }

  async save(userId: string, dto: HandOverDto) {
    const fields = pickFields(dto);
    // Both writes name the reader, so an identifier from someone else's book matches nothing.
    await this.prisma.$transaction([
      this.prisma.handOver.upsert({
        where: { userId },
        create: { userId, ...fields },
        update: fields,
      }),
      this.prisma.account.updateMany({
        where: { userId, id: { in: dto.excluded } },
        data: { inLetter: false },
      }),
      this.prisma.account.updateMany({
        where: { userId, id: { notIn: dto.excluded } },
        data: { inLetter: true },
      }),
    ]);
    return this.get(userId);
  }

  /** The letter as a PDF, in the language of the request, sealed by `password` when given. */
  async letter(
    userId: string,
    locale: Locale = currentLocale(),
    password?: string,
  ): Promise<Buffer> {
    const [user, saved, valuation, links] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: { firstName: true, lastName: true, username: true },
      }),
      this.get(userId),
      this.valuation.computeForUser(userId),
      this.prisma.account.findMany({
        where: { userId },
        select: { id: true, linkedAccountId: true },
      }),
    ]);
    const names = new Map(valuation.accounts.map((a) => [a.id, a.name]));
    const linked = new Map(links.map((a) => [a.id, a.linkedAccountId]));
    const left = new Set(saved.excluded);
    // A closed account is one the reader has settled; the letter is for what is still there.
    const accounts = valuation.accounts
      .filter((a) => !a.archived && !left.has(a.id))
      .map((a) => ({ ...a, finances: names.get(linked.get(a.id) ?? '') ?? null }));
    return renderLetter(
      composeLetter(
        { holder: holderName(user), fields: saved, accounts, today: new Date() },
        locale,
      ),
      password,
    );
  }
}

/** The reader as their relative knows them: their name, or their username without one. */
export function holderName(user: {
  firstName: string | null;
  lastName: string | null;
  username: string;
}): string {
  return [user.firstName, user.lastName].filter(Boolean).join(' ') || user.username;
}

function pickFields(row: LetterFields): LetterFields {
  return {
    note: row.note,
    contacts: row.contacts,
    papers: row.papers,
    untracked: row.untracked,
    showAmounts: row.showAmounts,
  };
}
