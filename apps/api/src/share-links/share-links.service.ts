import {
  GoneException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Decimal } from 'decimal.js';
import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import {
  SHARE_CODE_TRIES,
  SHARE_CHARTS,
  apportionPercents,
  type ShareChart,
  type SharedGate,
  type SharedView,
} from '@badlen/shared';
import type { Scalars } from '@prisma/orm-postgres/components/runtime';
import type { Models } from '../prisma/contract';
import { DB, type Db, type Tx } from '../prisma/db';
import { hashToken } from '../auth/auth.service';
import { DashboardService } from '../accounts/dashboard.service';
import { overWindow } from '../accounts/period-param';
import { BudgetService } from '../budget/budget.service';
import { msg } from '../common/errors';
import { storedLocale } from '../common/request-locale';
import {
  SecretCryptoService,
  secretContext,
  type EncryptedSecret,
} from '../crypto/secret-crypto.service';
import { holderName } from '../hand-over/hand-over.service';
import type { CreateShareLinkDto } from './dto';

type LinkRow = Scalars<Models.public_ShareLink>;

const DAY = 86_400_000;

const sixDigits = () => String(randomInt(0, 1_000_000)).padStart(6, '0');
const digits = (code: string) => code.replace(/\D/g, '');

function sameCode(stored: string, typed: string): boolean {
  const a = Buffer.from(digits(stored));
  const b = Buffer.from(digits(typed));
  return a.length === b.length && timingSafeEqual(a, b);
}

const isChart = (c: unknown): c is ShareChart => SHARE_CHARTS.some((known) => known === c);

/** Opening a link is answered the same whatever made it unusable: expired, revoked or never issued. */
const gone = () => new GoneException(msg('shareLink.gone'));

@Injectable()
export class ShareLinksService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly secrets: SecretCryptoService,
    private readonly dashboard: DashboardService,
    private readonly budget: BudgetService,
  ) {}

  async create(userId: string, dto: CreateShareLinkDto) {
    const token = randomBytes(32).toString('base64url');
    const now = new Date();
    const code = dto.useCode ? sixDigits() : null;
    // One transaction: the sealed values are bound to the row's id, which the insert assigns,
    // and a link must never exist without the code it was promised.
    const row = await this.db.transaction(async (tx: Tx) => {
      const created = await tx.orm.public.ShareLink.create({
        userId,
        note: dto.note.trim(),
        tokenHash: hashToken(token),
        token: '',
        charts: SHARE_CHARTS.filter((c) => dto.charts.includes(c)),
        mode: dto.mode,
        code: null,
        expiresAt: new Date(now.getTime() + dto.days * DAY),
      });
      const sealed = (value: string, context: string) =>
        JSON.stringify(this.secrets.encrypt(value, context));
      await tx.orm.public.ShareLink.where({ id: created.id }).updateAll({
        token: sealed(token, secretContext.shareToken(created.id)),
        ...(code !== null && { code: sealed(code, secretContext.shareCode(created.id)) }),
      });
      return created;
    });
    return { ...this.listed({ ...row, code: null, token: '' }, code, token), token };
  }

  /** The owner's links still alive, newest first, each with the code to hand over separately. */
  async list(userId: string) {
    const now = new Date();
    const rows = await this.db.orm.public.ShareLink.where({ userId, revokedAt: null })
      .where((l) => l.expiresAt.gt(now))
      .orderBy((l) => l.createdAt.desc())
      .all();
    return rows.map((row) => this.listed(row, this.codeOf(row), this.tokenOf(row)));
  }

  /** Takes effect on the next request: the public route reads the row every time. */
  async revoke(userId: string, id: string): Promise<void> {
    const count = await this.db.orm.public.ShareLink.where({ id, userId, revokedAt: null })
      .where((l) => l.expiresAt.gt(new Date()))
      .updateAndCount({ revokedAt: new Date() });
    if (count === 0) throw new NotFoundException(msg('shareLink.notFound'));
  }

  async view(token: string, typed?: string): Promise<SharedView | SharedGate> {
    const found = await this.db.orm.public.ShareLink.where({ tokenHash: hashToken(token) }).first();
    if (!found || found.revokedAt || found.expiresAt <= new Date()) throw gone();
    const owner = await this.db.orm.public.User.where({ id: found.userId }).first();
    if (!owner) throw gone();
    const holder = holderName(owner);
    if (found.code !== null && !typed) {
      return { needsCode: true, holder, until: found.expiresAt.toISOString() };
    }

    const opened = await this.open(found.id, typed ?? '');
    if (opened !== null && opened !== 'locked' && 'triesLeft' in opened) {
      throw new UnauthorizedException({
        statusCode: 401,
        message: msg('shareLink.codeWrong'),
        triesLeft: opened.triesLeft,
      });
    }
    if (opened === 'locked') {
      throw new HttpException(msg('shareLink.locked'), HttpStatus.TOO_MANY_REQUESTS);
    }
    if (opened === null) throw gone();

    const charts = (Array.isArray(opened.charts) ? opened.charts : []).filter(isChart);
    const view: SharedView = {
      holder,
      until: opened.expiresAt.toISOString(),
      mode: opened.mode === 'amounts' ? 'amounts' : 'proportions',
    };
    const amounts = view.mode === 'amounts';
    // The two charts of the dashboard come from one valuation walk.
    if (charts.includes('net_worth') || charts.includes('allocation')) {
      const d = await this.dashboard.build(owner.id, overWindow('1y'), null);
      if (charts.includes('net_worth')) view.netWorth = this.netWorth(d, amounts);
      if (charts.includes('allocation')) {
        view.allocation = {
          slices: d.allocation.map((a) => ({
            assetClass: a.assetClass,
            pct: a.pct,
            ...(amounts && { valueEur: a.valueEur }),
          })),
        };
      }
    }
    if (charts.includes('spending')) {
      const b = await this.budget.build(
        owner.id,
        { window: '1y' },
        new Date(),
        storedLocale(owner),
      );
      const total = b.expensesByCategory.reduce((sum, r) => sum.plus(r.amount), new Decimal(0));
      const shares = apportionPercents(
        b.expensesByCategory.map((r) =>
          total.isZero() ? 0 : new Decimal(r.amount).div(total).mul(100).toNumber(),
        ),
      );
      view.spending = {
        categories: b.expensesByCategory.map((r, i) => ({
          category: r.category,
          pct: shares[i]!,
          ...(amounts && { amount: r.amount }),
        })),
        ...(amounts && { total: total.toFixed(2) }),
      };
    }
    return view;
  }

  private netWorth(d: Awaited<ReturnType<DashboardService['build']>>, amounts: boolean) {
    const points = d.series.map((s) => ({ date: s.date, net: new Decimal(s.net) }));
    // An index needs a positive start: the days before the first one are left off.
    const from = points.findIndex((p) => p.net.gt(0));
    const base = from < 0 ? null : points[from]!.net;
    const curve =
      base === null
        ? []
        : points.slice(from).map((p) => ({
            date: p.date,
            index: p.net.div(base).mul(100).toDecimalPlaces(2).toNumber(),
          }));
    return {
      changePct: d.change?.pct ?? null,
      curve,
      ...(amounts && {
        net: d.netWorth.net,
        ...(d.change && { change: d.change.abs }),
        amounts: points.map((p) => ({ date: p.date, net: p.net.toFixed(2) })),
      }),
    };
  }

  /**
   * One opening, counted under a lock per link so that parallel guesses cannot slip past the
   * fifth. Null when the link stopped being usable since it was read.
   */
  private async open(
    id: string,
    typed: string,
  ): Promise<LinkRow | { triesLeft: number } | 'locked' | null> {
    return this.db.transaction(async (tx: Tx) => {
      await tx.execute(
        tx.raw.sql`SELECT pg_advisory_xact_lock(hashtext(${`badlen:share:${id}`}))`
          .affectedCount()
          .build(),
      );
      const now = new Date();
      const link = await tx.orm.public.ShareLink.where({ id }).first();
      if (!link || link.revokedAt || link.expiresAt <= now) return null;
      if (link.lockedAt && now.getTime() - link.lockedAt.getTime() < DAY) return 'locked';
      const stored = this.codeOf(link);
      if (link.code !== null && (stored === null || !sameCode(stored, typed))) {
        const failures = link.lockedAt ? 1 : link.codeFailures + 1;
        await tx.orm.public.ShareLink.where({ id }).updateAll({
          codeFailures: failures,
          lockedAt: failures >= SHARE_CODE_TRIES ? now : null,
        });
        return { triesLeft: Math.max(0, SHARE_CODE_TRIES - failures) };
      }
      const openCount = link.openCount + 1;
      await tx.orm.public.ShareLink.where({ id }).updateAll({
        codeFailures: 0,
        lockedAt: null,
        openCount,
        lastOpenedAt: now,
      });
      return { ...link, openCount, lastOpenedAt: now };
    });
  }

  private codeOf(link: LinkRow): string | null {
    if (link.code === null) return null;
    try {
      return this.secrets.decrypt(
        JSON.parse(link.code) as EncryptedSecret,
        secretContext.shareCode(link.id),
      );
    } catch {
      return null;
    }
  }

  private tokenOf(link: LinkRow): string | null {
    try {
      return this.secrets.decrypt(
        JSON.parse(link.token) as EncryptedSecret,
        secretContext.shareToken(link.id),
      );
    } catch {
      return null;
    }
  }

  private listed(row: LinkRow, code: string | null, token: string | null) {
    return {
      id: row.id,
      note: row.note,
      charts: row.charts as string[],
      mode: row.mode,
      code,
      token,
      // Under another key the sealed address and code cannot be opened; the link itself still works.
      unreadable: token === null || (row.code !== null && code === null),
      expiresAt: row.expiresAt.toISOString(),
      openCount: row.openCount,
      lastOpenedAt: row.lastOpenedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
    };
  }
}
