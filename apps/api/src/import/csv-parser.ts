import type { CanonicalTransaction } from '@badlen/shared';

export interface CsvMapping {
  delimiter?: string;
  dateColumn?: string;
  amountColumn?: string;
  labelColumn?: string;
  feeColumn?: string;
  taxColumn?: string;
}

export interface ParseResult {
  transactions: CanonicalTransaction[];
  detected: { delimiter: string; date: string; amount: string; label: string };
  skipped: number;
}

const DATE_HINTS = ['date'];
const AMOUNT_HINTS = ['montant', 'amount', 'valeur', 'value', 'débit/crédit'];
const LABEL_HINTS = [
  'libell',
  'label',
  'nature',
  'description',
  'intitul',
  'operation',
  'opération',
];
const FEE_HINTS = ['frais', 'fee', 'commission', 'courtage'];
const TAX_HINTS = ['impôt', 'impot', 'taxe', 'tax', 'csg', 'crds', 'prélèvement', 'prelevement'];

/** Parse a bank CSV into canonical transactions. Auto-detects delimiter and columns,
 *  with optional overrides via `mapping`. Pure and unit-tested. */
export function parseCsv(text: string, mapping: CsvMapping = {}): ParseResult {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length < 2) {
    return {
      transactions: [],
      detected: { delimiter: '', date: '', amount: '', label: '' },
      skipped: 0,
    };
  }

  const delimiter = mapping.delimiter ?? detectDelimiter(lines[0]!);
  const header = splitLine(lines[0]!, delimiter);
  const lower = header.map((h) => h.toLowerCase());

  const dateIdx = resolveColumn(header, lower, mapping.dateColumn, DATE_HINTS);
  const amountIdx = resolveColumn(header, lower, mapping.amountColumn, AMOUNT_HINTS);
  const labelIdx = resolveColumn(header, lower, mapping.labelColumn, LABEL_HINTS);
  const feeIdx = resolveColumn(header, lower, mapping.feeColumn, FEE_HINTS);
  const taxIdx = resolveColumn(header, lower, mapping.taxColumn, TAX_HINTS);

  const transactions: CanonicalTransaction[] = [];
  let skipped = 0;

  for (const line of lines.slice(1)) {
    const cells = splitLine(line, delimiter);
    const date = parseDate(cells[dateIdx] ?? '');
    const amount = parseAmount(cells[amountIdx] ?? '');
    const label = (cells[labelIdx] ?? '').trim();
    if (!date || amount === null || !label) {
      skipped++;
      continue;
    }
    const tx: CanonicalTransaction = { date, amount, currency: 'EUR', label };
    // Fees/taxes are stored as non-negative amounts; drop the sign banks sometimes carry.
    const fee = feeIdx >= 0 ? parseAmount(cells[feeIdx] ?? '') : null;
    if (fee && Number(fee) !== 0) tx.fee = fee.replace('-', '');
    const tax = taxIdx >= 0 ? parseAmount(cells[taxIdx] ?? '') : null;
    if (tax && Number(tax) !== 0) tx.tax = tax.replace('-', '');
    transactions.push(tx);
  }

  return {
    transactions,
    detected: {
      delimiter,
      date: header[dateIdx] ?? '',
      amount: header[amountIdx] ?? '',
      label: header[labelIdx] ?? '',
    },
    skipped,
  };
}

function detectDelimiter(headerLine: string): string {
  const counts = [';', ',', '\t'].map((d) => ({ d, n: headerLine.split(d).length }));
  counts.sort((a, b) => b.n - a.n);
  return counts[0]!.n > 1 ? counts[0]!.d : ',';
}

function splitLine(line: string, delimiter: string): string[] {
  // Handles simple double-quoted fields.
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out.map((c) => c.trim());
}

function resolveColumn(
  header: string[],
  lower: string[],
  override: string | undefined,
  hints: string[],
): number {
  if (override) {
    const idx = header.findIndex((h) => h.toLowerCase() === override.toLowerCase());
    if (idx >= 0) return idx;
  }
  for (let i = 0; i < lower.length; i++) {
    if (hints.some((h) => lower[i]!.includes(h))) return i;
  }
  return -1;
}

function parseDate(raw: string): string | null {
  const s = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const fr = s.match(/^(\d{2})[/.](\d{2})[/.](\d{4})/);
  if (fr) return `${fr[3]}-${fr[2]}-${fr[1]}`;
  return null;
}

function parseAmount(raw: string): string | null {
  let s = raw.replace(/[\s€$]/g, '').replace(/[−–]/g, '-');
  if (!s) return null;
  const hasComma = s.includes(',');
  const hasDot = s.includes('.');
  if (hasComma && hasDot) {
    // French style: '.' thousands, ',' decimal.
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (hasComma) {
    s = s.replace(',', '.');
  }
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  return s;
}
