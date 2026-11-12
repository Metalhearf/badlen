import type { ZodError } from 'zod';
import {
  EARLIEST_STATED_DAY,
  latestStatableDay,
  MONEY_CEILING,
  TRANSACTION_LABEL_MAX_LENGTH,
  TRANSACTION_TYPES,
} from '@badlen/shared';
import { msg, msgWith } from '../common/errors';

/**
 * Why a batch was refused, written for the caller who has to repeat it.
 *
 * `canonicalTransactionSchema.safeParse` builds a full report of what is wrong with a
 * batch and the import service used to read nothing but `.success`, answering one
 * sentence — "transactions in the wrong shape" — whatever had happened. On a statement of
 * three hundred lines pulled out of a PDF, that is a dead end: the caller is a model
 * which cannot know which line to look at, so it asks its reader for the document again
 * or guesses. The report is right there; this turns it into a correction.
 *
 * It says, in the reader's language: which line, which field, what is wrong with the
 * value, and that nothing was written. A caller holding that can fix the lines and resend
 * the same batch, and tell their reader what happened.
 */

/** How many lines a refusal names before it counts the rest. */
const NAMED_LINES = 5;

/**
 * How much of a value a sentence quotes. A refused value can be of any length, and five
 * of them would otherwise answer with an error as long as the batch, paid for twice: once
 * by the caller's context and once by whoever reads it.
 */
const QUOTED_CHARS = 60;

export function canonicalRefusal(error: ZodError, batch: unknown): string {
  const lines: string[] = [];
  const seen = new Set<string>();
  let atFault = 0;

  for (const issue of error.issues) {
    const [index, field] = issue.path;
    if (typeof index !== 'number') continue;
    const at = `${index}/${String(field ?? '')}`;
    if (seen.has(at)) continue;
    seen.add(at);
    atFault += 1;
    if (lines.length < NAMED_LINES) {
      lines.push(
        sentence(String(index + 1), typeof field === 'string' ? field : null, issue.message, {
          value: quoted(batch, index, field),
        }),
      );
    }
  }

  // Nothing in the report points at a line of the batch: the body is not an array at all,
  // or zod refused it as a whole. The caller still gets the shape they were held to.
  if (!lines.length) return msg('import.badFormat');

  const rest = atFault - lines.length;
  if (rest > 0) lines.push(msgWith('import.andMoreLines', String(rest)));
  return [msg('import.badFormat') + '.', ...lines, msg('import.nothingWritten')].join(' ');
}

/**
 * One line of the refusal. The key the schema attached to its own check picks the
 * sentence; anything else — a missing field, a number where a string belongs — falls
 * through to the two sentences that still name the line and the field and carry zod's
 * own reason, since a caller told where to look can act without the last clause.
 */
function sentence(
  line: string,
  field: string | null,
  key: string,
  { value }: { value: string },
): string {
  switch (key) {
    case 'date.format':
      return msgWith('import.lineDateFormat', [line, value]);
    case 'date.notADay':
      return msgWith('import.lineDateNotADay', [line, value]);
    case 'date.outOfReach':
      return msgWith('import.lineDateOutOfReach', [
        line,
        value,
        EARLIEST_STATED_DAY,
        latestStatableDay(),
      ]);
    case 'amount.format':
      return msgWith('import.lineAmountFormat', [line, value]);
    case 'amount.tooLarge':
      return msgWith('import.lineAmountTooLarge', [line, value, MONEY_CEILING.toFixed(2)]);
    case 'label.empty':
      return msgWith('import.lineLabelEmpty', line);
    case 'label.tooLong':
      return msgWith('import.lineLabelTooLong', [line, String(TRANSACTION_LABEL_MAX_LENGTH)]);
    case 'counterparty.tooLong':
      return msgWith('import.lineCounterpartyTooLong', [
        line,
        String(TRANSACTION_LABEL_MAX_LENGTH),
      ]);
    case 'currency.format':
      return msgWith('import.lineCurrencyFormat', [line, value]);
    case 'currency.notConverted':
      return msgWith('import.lineCurrencyNotConverted', [line, value]);
    case 'fee.format':
      return msgWith('import.lineFeeFormat', [line, value]);
    case 'tax.format':
      return msgWith('import.lineTaxFormat', [line, value]);
    case 'type.unknown':
      return msgWith('import.lineTypeUnknown', [line, value, TRANSACTION_TYPES.join(', ')]);
    default:
      return field === null
        ? msgWith('import.lineShape', [line, key])
        : msgWith('import.lineField', [line, field, key]);
  }
}

/** The offending value, as the caller wrote it, short enough to live inside a sentence. */
function quoted(batch: unknown, index: number, field: PropertyKey | undefined): string {
  if (!Array.isArray(batch) || field === undefined) return '';
  const line: unknown = batch[index];
  if (typeof line !== 'object' || line === null) return '';
  const value: unknown = (line as Record<PropertyKey, unknown>)[field];
  if (value === undefined) return '';
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return text.length > QUOTED_CHARS ? `${text.slice(0, QUOTED_CHARS)}…` : text;
}
