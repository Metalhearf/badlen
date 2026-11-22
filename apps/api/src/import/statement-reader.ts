import { BadRequestException } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import {
  clip,
  isRealDay,
  TRANSACTION_LABEL_MAX_LENGTH,
  type StatementFormat,
  type StatementTemplate,
} from '@badlen/shared';
import { msgWith } from '../common/errors';
import { STATEMENT_COLUMN_MAX } from './dto';

type DateOrder = StatementTemplate['dateOrder'];

/**
 * Bank statement files turned into operations: OFX (and QFX, the same thing), QIF, and CSV
 * through a column template. Pure text work, nothing evaluated and nothing fetched: the tags
 * are matched by pattern, not by an XML parser, so no entity or external reference is ever
 * resolved.
 */

export interface ReadLine {
  row: number;
  date: string;
  amount: string;
  label: string;
  currency?: string;
}

/** A row that carries no operation the reader could make out, and what is missing from it. */
export interface Unread {
  row: number;
  /**
   * `reach` and `tooLarge`: read, but past what the canonical schema takes. `state`: a row
   * the bank marks as reverted, declined or pending, which moved no money.
   */
  reason: 'date' | 'amount' | 'label' | 'reach' | 'tooLarge' | 'state' | 'currency';
  value: string;
}

export interface StatementRead {
  format: StatementFormat;
  lines: ReadLine[];
  unread: Unread[];
  /** CSV only: the cells of the first row of the table, to name the columns by. */
  columns: string[] | null;
  template: StatementTemplate | null;
  /** QIF and CSV: the order the dates were read in, and whether a value in the file settles it. */
  dateOrder: DateOrder | null;
  dateOrderSettled: boolean;
  /** CSV: whether an amount in the file says which separator marks the decimals. */
  decimalSettled: boolean;
  /** OFX: the accounts the file holds a statement for, by their ACCTID. */
  accounts: string[];
}

/** UTF-16 by its BOM, UTF-8 when the bytes are valid UTF-8 (its BOM dropped), Windows-1252 otherwise. */
export function decodeStatement(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/** `dateOrder` is the reader's word on a QIF; a CSV carries its own in the template. */
export function readStatement(
  text: string,
  template?: StatementTemplate | null,
  dateOrder?: DateOrder,
): StatementRead {
  const head = text.slice(0, 4096);
  if (/^\s*OFXHEADER/i.test(head) || /<OFX>/i.test(head)) return readOfx(text);
  if (/^\s*!(Type|Account|Option)/i.test(head)) return readQif(text, dateOrder);
  return readCsv(text, template ?? null);
}

/** "1 234,56", "-12.30", "(12,30)", "12,30-", "1'234.56 €" to a decimal string, or null. */
export function toDecimal(raw: string, decimal: ',' | '.'): string | null {
  let v = raw.replace(/[\s\u00a0\u202f']|€|EUR/gi, '');
  let negative = false;
  if (/^\(.*\)$/.test(v)) {
    negative = true;
    v = v.slice(1, -1);
  } else if (v.endsWith('-')) {
    negative = true;
    v = v.slice(0, -1);
  }
  v = v
    .split(decimal === ',' ? '.' : ',')
    .join('')
    .replace(decimal, '.');
  if (!/^[+-]?\d+(\.\d+)?$/.test(v)) return null;
  v = v.replace(/^\+/, '');
  if (negative) v = v.startsWith('-') ? v.slice(1) : `-${v}`;
  return v;
}

/** A day as a statement writes it, read in the given order, to YYYY-MM-DD, or null. */
export function toDay(raw: string, order: DateOrder): string | null {
  const v = tight(raw);
  // OFX writes 20260115 and often a time and a zone straight after it.
  const compact = /^(\d{4})(\d{2})(\d{2})/.exec(v);
  const parts = /^(\d{1,4})[/.\-'](\d{1,2})[/.\-'](\d{2,4})(?!\d)/.exec(v);
  let y: string, m: string, d: string;
  if (parts) {
    const [a, b, c] = parts.slice(1) as [string, string, string];
    if (a.length === 4 || order === 'ymd') [y, m, d] = [a, b, c];
    else if (order === 'mdy') [m, d, y] = [a, b, c];
    else [d, m, y] = [a, b, c];
  } else if (compact) [y, m, d] = compact.slice(1) as [string, string, string];
  else return null;
  // shortcut: a two-digit year is read 1970-2069, which covers every statement still kept.
  if (y.length === 2) y = `${Number(y) < 70 ? '20' : '19'}${y}`;
  if (y.length !== 4) return null;
  const day = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  return isRealDay(day) ? day : null;
}

/** `10/ 1'26` as an older program pads it: no space around a date's separators. */
// Runs collapsed first: `\s*` before the separator rescanned a long run from each of its spaces.
const tight = (raw: string) =>
  raw
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/ ?([/.\-']) ?/g, '$1');

/**
 * Day first unless a value proves otherwise; a French bank writes 05/03 for the fifth of
 * March. `settled` is false when no value could tell, every day being 12 or under.
 */
function guessDateOrder(values: string[]): { order: DateOrder; settled: boolean } {
  for (const v of values) {
    const p = /^(\d{1,4})[/.\-'](\d{1,2})[/.\-']/.exec(tight(v));
    if (!p) continue;
    if (p[1]!.length === 4) return { order: 'ymd', settled: true };
    if (Number(p[1]) > 12) return { order: 'dmy', settled: true };
    if (Number(p[2]) > 12) return { order: 'mdy', settled: true };
  }
  return {
    order: 'dmy',
    settled: !values.some((v) => /^\d{1,2}[/.\-']\d{1,2}[/.\-']/.test(tight(v))),
  };
}

function guessDecimal(amounts: string[]): { decimal: ',' | '.'; settled: boolean } {
  const comma = amounts.some((v) => /,\d{1,2}\D*$/.test(v));
  const point = amounts.some((v) => /\.\d{1,2}\D*$/.test(v));
  return { decimal: point && !comma ? '.' : ',', settled: comma !== point };
}

function lineMaker(lines: ReadLine[], unread: Unread[]) {
  return (
    row: number,
    date: string | null,
    rawDate: string,
    amount: string | null,
    rawAmount: string,
    label: string,
    currency?: string,
  ) => {
    if (!date) unread.push({ row, reason: 'date', value: rawDate });
    else if (amount === null) unread.push({ row, reason: 'amount', value: rawAmount });
    else if (!label) unread.push({ row, reason: 'label', value: '' });
    else
      lines.push({
        row,
        date,
        amount,
        label: clip(label, TRANSACTION_LABEL_MAX_LENGTH),
        ...(currency ? { currency } : {}),
      });
  };
}

const isZero = (v: string) => /^-?0+(\.0+)?$/.test(v);
const clean = (s: string) => s.replace(/\s+/g, ' ').trim();

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescape = (s: string) =>
  s.replace(/&(amp|lt|gt|quot|apos|#\d{1,7}|#x[\da-f]{1,6});/gi, (_, e: string) => {
    if (e[0] !== '#') return ENTITIES[e.toLowerCase()]!;
    const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });

function readOfx(text: string): StatementRead {
  const lines: ReadLine[] = [];
  const unread: Unread[] = [];
  const push = lineMaker(lines, unread);
  const currency = /<CURDEF>\s*([A-Z]{3})/i.exec(text)?.[1]?.toUpperCase();
  // SGML OFX closes no leaf tag, so a value runs to the next tag or the end of its line.
  const field = (body: string, tag: string) =>
    clean(unescape(new RegExp(`<${tag}>([^<\\r\\n]*)`, 'i').exec(body)?.[1] ?? ''));
  // One statement per BANKACCTFROM or CCACCTFROM; a transfer's own BANKACCTTO is not one.
  const accounts = [
    ...new Set(
      [...text.matchAll(/<(?:BANK|CC)ACCTFROM>[\s\S]{0,500}?<ACCTID>\s*([^<\r\n]+)/gi)].map((m) =>
        m[1]!.trim(),
      ),
    ),
  ];
  const starts = [...text.matchAll(/<STMTTRN>/gi)].map((m) => m.index);
  let row = 1;
  let counted = 0;
  starts.forEach((start, i) => {
    for (; counted < start; counted++) if (text.charCodeAt(counted) === 10) row++;
    const body = text.slice(start, starts[i + 1] ?? text.length).split(/<\/STMTTRN>/i)[0]!;
    const posted = field(body, 'DTPOSTED');
    const rawAmount = field(body, 'TRNAMT');
    const name = field(body, 'NAME');
    const memo = field(body, 'MEMO');
    const label = name && memo && !name.includes(memo) ? `${name} ${memo}` : name || memo;
    const decimal = rawAmount.includes(',') && !rawAmount.includes('.') ? ',' : '.';
    push(
      row,
      toDay(posted, 'ymd'),
      posted,
      toDecimal(rawAmount, decimal),
      rawAmount,
      label,
      currency,
    );
  });
  return {
    format: 'ofx',
    lines,
    unread,
    columns: null,
    template: null,
    dateOrder: null,
    dateOrderSettled: true,
    decimalSettled: true,
    accounts,
  };
}

function readQif(text: string, given?: DateOrder): StatementRead {
  const records: { row: number; fields: Map<string, string> }[] = [];
  let current: { row: number; fields: Map<string, string> } | null = null;
  text.split(/\r\n|\r|\n/).forEach((line, i) => {
    if (!line.trim() || line.startsWith('!')) return;
    if (line.startsWith('^')) {
      if (current) records.push(current);
      current = null;
      return;
    }
    current ??= { row: i + 1, fields: new Map() };
    // First of each code wins: a split transaction repeats S, E and $ but not D, T or P.
    if (!current.fields.has(line[0]!)) current.fields.set(line[0]!, line.slice(1).trim());
  });
  if (current) records.push(current);

  const guess = guessDateOrder(records.map((r) => r.fields.get('D') ?? ''));
  const order = given ?? guess.order;
  const lines: ReadLine[] = [];
  const unread: Unread[] = [];
  const push = lineMaker(lines, unread);
  for (const { row, fields } of records) {
    const rawDate = fields.get('D') ?? '';
    const rawAmount = fields.get('T') ?? fields.get('U') ?? '';
    const payee = clean(fields.get('P') ?? '');
    const memo = clean(fields.get('M') ?? '');
    const label = payee && memo && !payee.includes(memo) ? `${payee} ${memo}` : payee || memo;
    const decimal = /,\d{1,2}$/.test(rawAmount) ? ',' : '.';
    push(row, toDay(rawDate, order), rawDate, toDecimal(rawAmount, decimal), rawAmount, label);
  }
  return {
    format: 'qif',
    lines,
    unread,
    columns: null,
    template: null,
    dateOrder: order,
    dateOrderSettled: guess.settled,
    decimalSettled: true,
    accounts: [],
  };
}

/** The most operations one statement carries, the bound `POST /v1/import` holds a batch to. */
export const STATEMENT_MAX_LINES = 20_000;
/** Cells past the last column a template may name are never read. */
const CSV_COLUMN_MAX = STATEMENT_COLUMN_MAX + 1;
/** Rows a CSV may hold before it is read, with room for those that carry no operation. */
const CSV_ROW_MAX = 2 * STATEMENT_MAX_LINES;

/** RFC 4180 rows: quoted cells may hold the delimiter, doubled quotes and line breaks. */
export function csvRows(
  text: string,
  delimiter: string,
  maxRows = Infinity,
): { row: number; cells: string[] }[] {
  const rows: { row: number; cells: string[] }[] = [];
  let cells: string[] = [];
  let cell = '';
  let blank = true;
  let quoted = false;
  let line = 1;
  let start = 1;
  const add = (s: string) => {
    cell += s;
    if (blank && s.trim()) blank = false;
  };
  const close = () => {
    if (cells.length < CSV_COLUMN_MAX) cells.push(cell.trim());
    cell = '';
    blank = true;
  };
  const end = () => {
    close();
    if (cells.some((c) => c !== '')) rows.push({ row: start, cells });
    cells = [];
    start = line;
  };
  for (let i = 0; i < text.length && rows.length <= maxRows; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c !== '"') {
        if (c === '\n') line++;
        add(c);
      } else if (text[i + 1] === '"') {
        add('"');
        i++;
      } else quoted = false;
    } else if (c === '"' && blank) {
      quoted = true;
      cell = '';
    } else if (c === delimiter) close();
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      line++;
      end();
    } else add(c);
  }
  end();
  return rows;
}

/** The delimiter that splits the opening rows most often into the same number of cells. */
function guessDelimiter(text: string): StatementTemplate['delimiter'] {
  const sample = text.split(/\r\n|\r|\n/, 30).join('\n');
  let best: { d: StatementTemplate['delimiter']; score: number } = { d: ';', score: 0 };
  for (const d of [';', '\t', ',', '|'] as const) {
    const counts = csvRows(sample, d).map((r) => r.cells.length);
    const width = mode(counts);
    const score = width > 1 ? counts.filter((n) => n === width).length * width : 0;
    if (score > best.score) best = { d, score };
  }
  return best.d;
}

function mode(values: number[]): number {
  const seen = new Map<number, number>();
  for (const v of values) seen.set(v, (seen.get(v) ?? 0) + 1);
  return [...seen].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] ?? 0;
}

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/**
 * Where the table starts, past an account number or a period written above it: the first
 * row with three cells filled, the fewest an operation has. Preamble rows are often padded
 * with delimiters to the table's width, so the count of cells alone does not tell them apart.
 */
function tableOf(rows: { row: number; cells: string[] }[]) {
  const start = rows.findIndex((r) => r.cells.filter((c) => c !== '').length >= 3);
  return rows.slice(Math.max(0, start));
}

const IBAN = /^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/;
/** A cancelled, declined or pending card payment: listed by the bank, but no money moved. */
const NO_MONEY = /revert|declin|cancel|annul|fail|pending|attente|refus|reject|rejet/i;

function guessTemplate(
  table: { cells: string[] }[],
  delimiter: StatementTemplate['delimiter'],
): StatementTemplate {
  const first = table[0]?.cells ?? [];
  const anyDay = (v: string) => toDay(v, 'dmy') ?? toDay(v, 'mdy');
  const header = !first.some((c) => anyDay(c));
  const body = table.slice(header ? 1 : 0).map((r) => r.cells);
  // The columns are told apart by the opening rows; every cell of a large file costs seconds.
  const sample = body.slice(0, 500);
  const names = header ? first.map(fold) : [];
  const named = (re: RegExp, not?: RegExp) => names.findIndex((n) => re.test(n) && !not?.test(n));
  const share = (col: number, test: (v: string) => boolean) =>
    sample.filter((r) => r[col] !== undefined && r[col] !== '' && test(r[col])).length /
    Math.max(1, sample.length);
  const columns = [...Array(Math.max(first.length, 1)).keys()];

  let date = named(/date/, /valeur|value/);
  if (date < 0) date = named(/date/);
  if (date < 0) date = columns.find((c) => share(c, (v) => anyDay(v) !== null) > 0.5) ?? 0;
  const debit = named(/debit/);
  const credit = named(/credit/);
  let amount = named(/montant|amount|somme/);
  const numeric = (v: string) => toDecimal(v, ',') !== null;
  if (amount < 0 && debit < 0 && credit < 0)
    amount = columns.find((c) => c !== date && share(c, numeric) > 0.5) ?? -1;
  const fee = named(/^(fees?|frais|commission)\b/);
  const state = named(/^(state|status|statut|etat)$/);
  const taken = new Set([date, amount, debit, credit, fee, state]);
  // Most telling first: a "Name" column may be the account's own, a reference a code.
  const notText = /date|iban|bic|montant|amount|solde|balance/;
  let label = -1;
  for (const re of [
    /libel|label|descri|intitul|detail|memo|beneficiaire|tiers|payee|objet/,
    /partner|contrepartie|counterpart/,
    /name|nom/,
    /reference|operation/,
  ]) {
    label = names.findIndex(
      (n, c) => re.test(n) && !notText.test(n) && !/account|compte/.test(n) && !taken.has(c),
    );
    if (label >= 0) break;
  }
  if (label < 0) {
    // The widest text column, never one of account numbers.
    const width = (c: number) => sample.reduce((sum, r) => sum + (r[c]?.length ?? 0), 0);
    const code = (c: number) =>
      share(c, (v) => IBAN.test(v.replace(/\s/g, '')) || numeric(v)) > 0.5;
    label =
      columns
        .filter((c) => !taken.has(c) && !code(c))
        .map((c) => ({ c, w: width(c) }))
        .sort((a, b) => b.w - a.w)[0]?.c ?? 0;
  }
  return {
    delimiter,
    header,
    date,
    label,
    amount: amount >= 0 ? amount : null,
    debit: amount < 0 && debit >= 0 ? debit : null,
    credit: amount < 0 && credit >= 0 ? credit : null,
    fee: fee >= 0 ? fee : null,
    state: state >= 0 ? state : null,
    dateOrder: guessDateOrder(body.map((r) => r[date] ?? '')).order,
    decimal: guessDecimal(amountsOf(body, [amount, debit, credit])).decimal,
  };
}

const amountsOf = (body: string[][], cols: (number | null)[]) =>
  body.flatMap((r) => cols.map((c) => (c !== null && c >= 0 ? (r[c] ?? '') : '')));

function readCsv(text: string, given: StatementTemplate | null): StatementRead {
  const delimiter = given?.delimiter ?? guessDelimiter(text);
  const all = csvRows(text, delimiter, CSV_ROW_MAX);
  if (all.length > CSV_ROW_MAX)
    throw new BadRequestException(
      msgWith('import.transactionsTooMany', String(STATEMENT_MAX_LINES)),
    );
  const table = tableOf(all);
  const template = given ?? guessTemplate(table, delimiter);
  const rows = template.header ? table.slice(1) : table;
  const heads = template.header ? (table[0]?.cells ?? []) : [];
  const lines: ReadLine[] = [];
  const unread: Unread[] = [];
  const push = lineMaker(lines, unread);
  const cell = (cells: string[], col: number | null | undefined) =>
    col === null || col === undefined ? '' : (cells[col] ?? '');
  const { date, label, amount, debit, credit, fee, state } = template;
  const used = new Set<number | null | undefined>([date, label, amount, debit, credit, fee, state]);
  for (const { row, cells } of rows) {
    const state = cell(cells, template.state);
    if (NO_MONEY.test(state)) {
      unread.push({ row, reason: 'state', value: state });
      continue;
    }
    const rawDate = cell(cells, template.date);
    let rawAmount = cell(cells, template.amount);
    let amount: string | null = null;
    if (template.amount !== null) amount = toDecimal(rawAmount, template.decimal);
    else {
      // Either side may be written signed or not; only which column it sits in says the way.
      const debit = toDecimal(cell(cells, template.debit), template.decimal);
      const credit = toDecimal(cell(cells, template.credit), template.decimal);
      rawAmount = cell(cells, template.debit) || cell(cells, template.credit);
      if (credit !== null && !isZero(credit)) amount = credit.replace(/^-/, '');
      else if (debit !== null) amount = isZero(debit) ? debit : `-${debit.replace(/^-/, '')}`;
    }
    // What the bank charged on top of the amount moved with it.
    const fee = toDecimal(cell(cells, template.fee), template.decimal);
    if (amount !== null && fee !== null && !isZero(fee))
      amount = new Decimal(amount).minus(new Decimal(fee).abs()).toString();
    let label = clean(cell(cells, template.label));
    if (!label) {
      // A cheque often carries only its number: the next filled cell, named by its column.
      const c = cells.findIndex(
        (v, i) =>
          v !== '' && !used.has(i) && !/solde|balance|devise|currency/i.test(heads[i] ?? ''),
      );
      if (c >= 0) label = clean(heads[c] ? `${heads[c]} ${cells[c]}` : cells[c]!);
    }
    push(row, toDay(rawDate, template.dateOrder), rawDate, amount, rawAmount, label);
  }
  const dateGuess = guessDateOrder(rows.map((r) => cell(r.cells, template.date)));
  const decimalGuess = guessDecimal(
    amountsOf(
      rows.map((r) => r.cells),
      [template.amount, template.debit, template.credit],
    ),
  );
  return {
    format: 'csv',
    lines,
    unread,
    columns: table[0]?.cells ?? [],
    template,
    dateOrder: template.dateOrder,
    dateOrderSettled: dateGuess.settled && dateGuess.order === template.dateOrder,
    decimalSettled: decimalGuess.settled && decimalGuess.decimal === template.decimal,
    accounts: [],
  };
}
