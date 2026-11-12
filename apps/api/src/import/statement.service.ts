import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  canonicalTransactionSchema,
  clip,
  EARLIEST_STATED_DAY,
  latestStatableDay,
  MONEY_CEILING,
  STATEMENT_MAX_BYTES,
  type StatementTemplate,
} from '@badlen/shared';
import { PrismaService } from '../prisma/prisma.service';
import { msg, msgWith } from '../common/errors';
import { ImportService } from './import.service';
import {
  decodeStatement,
  readStatement,
  type ReadLine,
  type StatementRead,
  type Unread,
} from './statement-reader';
import { STATEMENT_COLUMN_MAX, type StatementDto } from './dto';

/** The most operations one statement carries, the bound `POST /v1/import` holds a batch to. */
const MAX_LINES = 20_000;
/** How many lines the preview lists, and how many unreadable rows it names. */
const PREVIEW_LINES = 100;
const NAMED_UNREAD = 5;

/**
 * A statement file through the import that already exists: read here, then handed to
 * `ImportService.reconcile` for the preview and `importCanonical` for the write, so the
 * duplicates, the gravestones and the filing are the ones every other batch meets.
 */
@Injectable()
export class StatementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly imports: ImportService,
  ) {}

  async preview(userId: string, dto: StatementDto) {
    const read = await this.read(userId, dto);
    const report = await this.imports.reconcileLines(
      userId,
      dto.accountId,
      read.lines,
      PREVIEW_LINES,
    );
    return {
      format: read.format,
      columns: read.columns,
      template: read.template,
      dateOrder: read.dateOrder,
      dateOrderSettled: read.dateOrderSettled,
      decimalSettled: read.decimalSettled,
      unread: read.unread.length,
      unreadNamed: read.unread.slice(0, NAMED_UNREAD).map(unreadSentence),
      ...report,
    };
  }

  async commit(userId: string, dto: StatementDto) {
    const read = await this.read(userId, dto);
    if (!read.lines.length) throw new BadRequestException(msg('statement.nothingToImport'));
    const res = await this.imports.importCanonical(userId, dto.accountId, read.lines);
    // Remembered once the reader has seen what it reads and confirmed it.
    if (read.template) {
      await this.prisma.account.updateMany({
        where: { id: dto.accountId, userId },
        // With the header it was made for, so a file of another shape is guessed afresh.
        data: { statementTemplate: { ...read.template, columns: storedHeader(read.columns) } },
      });
    }
    return { ...res, unread: read.unread.length };
  }

  private async read(userId: string, dto: StatementDto) {
    const account = await this.prisma.account.findFirst({
      where: { id: dto.accountId, userId },
      select: { statementTemplate: true },
    });
    if (!account) throw new NotFoundException(msg('account.notFound'));
    const bytes = Buffer.from(dto.file, 'base64');
    if (bytes.length > STATEMENT_MAX_BYTES) {
      const mb = String(STATEMENT_MAX_BYTES / 1024 / 1024);
      throw new BadRequestException(msgWith('statement.fileTooLarge', mb));
    }
    const text = decodeStatement(bytes);
    let read = readStatement(text, dto.template, dto.dateOrder);
    const stored = account.statementTemplate as Stored | null;
    if (!dto.template && stored && read.format === 'csv' && fits(stored, read)) {
      const { columns: _, ...template } = stored;
      read = readStatement(text, template);
    }
    if (read.accounts.length > 1) {
      throw new BadRequestException(msgWith('statement.manyAccounts', read.accounts.join(', ')));
    }
    if (read.format === 'csv' && (read.columns?.length ?? 0) < 3) {
      throw new BadRequestException(msg('statement.unreadable'));
    }
    if (read.lines.length > MAX_LINES) {
      throw new BadRequestException(msgWith('import.transactionsTooMany', String(MAX_LINES)));
    }
    // The canonical schema has the last word, so what it would refuse is named per row
    // here instead of turning the whole file down.
    const lines: ReadLine[] = [];
    const unread: Unread[] = [...read.unread];
    for (const line of read.lines) {
      const issue = canonicalTransactionSchema.safeParse(line).error?.issues[0]?.message;
      if (!issue) lines.push(line);
      else if (issue === 'date.outOfReach')
        unread.push({ row: line.row, reason: 'reach', value: line.date });
      else if (issue === 'currency.notConverted')
        unread.push({ row: line.row, reason: 'currency', value: line.currency ?? '' });
      else unread.push({ row: line.row, reason: 'tooLarge', value: line.amount });
    }
    unread.sort((a, b) => a.row - b.row);
    return { ...read, lines: lines.map(({ row: _, ...l }) => l), unread };
  }
}

/** A template as an account keeps it: the mapping, and the first row of the table it was made on. */
type Stored = StatementTemplate & { columns?: string[] | null };

const HEADER_CELL_MAX = 120;
/** The header as the account keeps it, cut so a crafted one is not reread whole on every import. */
const storedHeader = (columns: string[] | null | undefined): string[] =>
  (columns ?? []).slice(0, STATEMENT_COLUMN_MAX + 1).map((c) => clip(c, HEADER_CELL_MAX));

/** Same delimiter and same header; a file without one, the same number of columns. */
function fits(stored: Stored, read: StatementRead): boolean {
  const columns = storedHeader(read.columns);
  if (stored.delimiter !== read.template?.delimiter || !stored.columns) return false;
  return stored.header
    ? stored.columns.length === columns.length && stored.columns.every((c, i) => c === columns[i])
    : stored.columns.length === columns.length;
}

function unreadSentence(unread: Unread): string {
  const row = String(unread.row);
  // A cell is free text: quoted in part, as `canonicalRefusal` quotes a value.
  const u = {
    ...unread,
    value: unread.value.length > 60 ? `${unread.value.slice(0, 60)}…` : unread.value,
  };
  switch (u.reason) {
    case 'date':
      return u.value
        ? msgWith('statement.rowDate', [row, u.value])
        : msgWith('statement.rowDateMissing', row);
    case 'amount':
      return u.value
        ? msgWith('statement.rowAmount', [row, u.value])
        : msgWith('statement.rowAmountMissing', row);
    case 'label':
      return msgWith('statement.rowLabel', row);
    case 'reach':
      return msgWith('import.lineDateOutOfReach', [
        row,
        u.value,
        EARLIEST_STATED_DAY,
        latestStatableDay(),
      ]);
    case 'state':
      return msgWith('statement.rowState', [row, u.value]);
    case 'tooLarge':
      return msgWith('import.lineAmountTooLarge', [row, u.value, MONEY_CEILING.toFixed(2)]);
    case 'currency':
      return msgWith('import.lineCurrencyNotConverted', [row, u.value]);
  }
}
