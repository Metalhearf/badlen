import { isRealDay, type StatementFormat, type StatementTemplate } from '@badlen/shared';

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
  /** `reach` and `tooLarge`: read, but past what the canonical schema takes. */
  reason: 'date' | 'amount' | 'label' | 'reach' | 'tooLarge';
  value: string;
}

export interface StatementRead {
  format: StatementFormat;
  lines: ReadLine[];
  unread: Unread[];
  /** CSV only: the cells of the first row of the table, to name the columns by. */
  columns: string[] | null;
  template: StatementTemplate | null;
}

/** UTF-8 when the bytes are valid UTF-8 (its BOM dropped), Windows-1252 otherwise. */
export function decodeStatement(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

export function readStatement(text: string, template?: StatementTemplate | null): StatementRead {
  const head = text.slice(0, 4096);
  if (/^\s*OFXHEADER/i.test(head) || /<OFX>/i.test(head)) return readOfx(text);
  if (/^\s*!(Type|Account|Option)/i.test(head)) return readQif(text);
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
export function toDay(raw: string, order: StatementTemplate['dateOrder']): string | null {
  const v = raw.trim();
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

/** Day first unless a value proves otherwise; a French bank writes 05/03 for the fifth of March. */
function guessDateOrder(values: string[]): StatementTemplate['dateOrder'] {
  for (const v of values) {
    const p = /^\s*(\d{1,4})[/.\-'](\d{1,2})[/.\-']/.exec(v);
    if (!p) continue;
    if (p[1]!.length === 4) return 'ymd';
    if (Number(p[1]) > 12) return 'dmy';
    if (Number(p[2]) > 12) return 'mdy';
  }
  return 'dmy';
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
    else lines.push({ row, date, amount, label, ...(currency ? { currency } : {}) });
  };
}

const isZero = (v: string) => /^-?0+(\.0+)?$/.test(v);
const clean = (s: string) => s.replace(/\s+/g, ' ').trim();

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescape = (s: string) =>
  s.replace(/&(amp|lt|gt|quot|apos);/g, (_, e: string) => ENTITIES[e]!);

function readOfx(text: string): StatementRead {
  const lines: ReadLine[] = [];
  const unread: Unread[] = [];
  const push = lineMaker(lines, unread);
  const currency = /<CURDEF>\s*([A-Z]{3})/i.exec(text)?.[1]?.toUpperCase();
  // SGML OFX closes no leaf tag, so a value runs to the next tag or the end of its line.
  const field = (body: string, tag: string) =>
    clean(unescape(new RegExp(`<${tag}>([^<\\r\\n]*)`, 'i').exec(body)?.[1] ?? ''));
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
  return { format: 'ofx', lines, unread, columns: null, template: null };
}

function readQif(text: string): StatementRead {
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

  const order = guessDateOrder(records.map((r) => r.fields.get('D') ?? ''));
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
  return { format: 'qif', lines, unread, columns: null, template: null };
}

/** RFC 4180 rows: quoted cells may hold the delimiter, doubled quotes and line breaks. */
export function csvRows(text: string, delimiter: string): { row: number; cells: string[] }[] {
  const rows: { row: number; cells: string[] }[] = [];
  let cells: string[] = [];
  let cell = '';
  let quoted = false;
  let line = 1;
  let start = 1;
  const end = () => {
    cells.push(cell.trim());
    if (cells.some((c) => c !== '')) rows.push({ row: start, cells });
    cells = [];
    cell = '';
    start = line;
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c !== '"') {
        if (c === '\n') line++;
        cell += c;
      } else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && cell.trim() === '') {
      quoted = true;
      cell = '';
    } else if (c === delimiter) {
      cells.push(cell.trim());
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      line++;
      end();
    } else cell += c;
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

function guessTemplate(
  table: { cells: string[] }[],
  delimiter: StatementTemplate['delimiter'],
): StatementTemplate {
  const first = table[0]?.cells ?? [];
  const body = table.slice(1, 40).map((r) => r.cells);
  const anyDay = (v: string) => toDay(v, 'dmy') ?? toDay(v, 'mdy');
  const header = !first.some((c) => anyDay(c));
  const names = header ? first.map(fold) : [];
  const named = (re: RegExp, not?: RegExp) => names.findIndex((n) => re.test(n) && !not?.test(n));
  const share = (col: number, test: (v: string) => boolean) =>
    body.filter((r) => r[col] !== undefined && r[col] !== '' && test(r[col])).length /
    Math.max(1, body.length);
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
  const taken = new Set([date, amount, debit, credit]);
  let label = named(
    /libel|label|descri|intitul|detail|memo|beneficiaire|tiers|payee|nom|operation/,
    /date/,
  );
  if (label < 0 || taken.has(label)) {
    const width = (c: number) => body.reduce((sum, r) => sum + (r[c]?.length ?? 0), 0);
    label = columns.filter((c) => !taken.has(c)).sort((a, b) => width(b) - width(a))[0] ?? 0;
  }
  const amounts = body.flatMap((r) =>
    [amount, debit, credit].map((c) => (c >= 0 ? (r[c] ?? '') : '')),
  );
  const comma = amounts.some((v) => /,\d{1,2}\D*$/.test(v));
  const point = amounts.some((v) => /\.\d{1,2}\D*$/.test(v));
  return {
    delimiter,
    header,
    date,
    label,
    amount: amount >= 0 ? amount : null,
    debit: amount < 0 && debit >= 0 ? debit : null,
    credit: amount < 0 && credit >= 0 ? credit : null,
    dateOrder: guessDateOrder(body.map((r) => r[date] ?? '')),
    decimal: point && !comma ? '.' : ',',
  };
}

function readCsv(text: string, given: StatementTemplate | null): StatementRead {
  const delimiter = given?.delimiter ?? guessDelimiter(text);
  const table = tableOf(csvRows(text, delimiter));
  const template = given ?? guessTemplate(table, delimiter);
  const lines: ReadLine[] = [];
  const unread: Unread[] = [];
  const push = lineMaker(lines, unread);
  const cell = (cells: string[], col: number | null) => (col === null ? '' : (cells[col] ?? ''));
  for (const { row, cells } of template.header ? table.slice(1) : table) {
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
    push(
      row,
      toDay(rawDate, template.dateOrder),
      rawDate,
      amount,
      rawAmount,
      clean(cell(cells, template.label)),
    );
  }
  return { format: 'csv', lines, unread, columns: table[0]?.cells ?? [], template };
}
