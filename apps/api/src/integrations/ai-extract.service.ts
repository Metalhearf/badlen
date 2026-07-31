import { Injectable, BadRequestException } from '@nestjs/common';
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { ACCOUNT_TYPES, TRANSACTION_TYPES, type CanonicalTransaction } from '@badlen/shared';
import { msg, msgWith } from '../common/errors';

// Nature of an uploaded document, used by triage to route it.
/** @contract The document kinds this extractor knows; the prompt and the type both read it. */
export const DOC_KINDS = ['releve', 'positions', 'trades', 'fiscal', 'autre'] as const;

export interface Triage {
  institution: string | null;
  accountType: string | null;
  docKind: string | null;
  periodStart: string | null;
  periodEnd: string | null;
}

// JSON schema for the structured output. Kept to the subset supported by
// output_config.format (no minLength/pattern); validated with zod afterwards.
const OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    transactions: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          date: { type: 'string', description: 'Date ISO YYYY-MM-DD' },
          amount: { type: 'string', description: 'Montant signé, négatif = sortie, point décimal' },
          currency: { type: 'string', description: 'Code ISO 3 lettres, défaut EUR' },
          label: { type: 'string', description: 'Libellé de la transaction' },
          type: { type: 'string', enum: [...TRANSACTION_TYPES] },
          category: { type: 'string', description: 'Catégorie suggérée, optionnelle' },
        },
        required: ['date', 'amount', 'label'],
      },
    },
  },
  required: ['transactions'],
} as const;

const resultSchema = z.object({
  transactions: z.array(
    z.object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      amount: z.string().regex(/^-?\d+(\.\d+)?$/),
      currency: z.string().length(3).optional(),
      label: z.string().min(1),
      type: z.enum(TRANSACTION_TYPES).optional(),
      category: z.string().optional(),
    }),
  ),
});

const SYSTEM = `Tu extrais des transactions financières depuis des relevés bancaires bruts
(CSV, texte collé, ou relevé PDF/image/scan). Normalise chaque ligne au format canonique:
- date au format ISO YYYY-MM-DD
- amount en chaîne décimale avec point (jamais de virgule), signe négatif pour une sortie d'argent
- label = libellé lisible de l'opération
Ignore les lignes de solde, en-têtes et totaux. Ne renvoie que des transactions réelles.
N'invente aucune donnée: si une valeur est absente, omets la transaction.`;

const INSTRUCTION = 'Extrais toutes les transactions de ce relevé.';

// Image media types Claude accepts; PDFs go through a document block instead.
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const;

export interface ExtractInput {
  /** Raw pasted text / CSV. */
  text?: string;
  /** Base64-encoded file (PDF or image). */
  fileBase64?: string;
  /** MIME type of the file: application/pdf or an image/* type. */
  mediaType?: string;
}

/** Build the user message: a document/image block for files, plain text otherwise. */
function buildUserContent(input: ExtractInput): string | Anthropic.ContentBlockParam[] {
  if (input.fileBase64 && input.mediaType) {
    const instructionBlock: Anthropic.TextBlockParam = { type: 'text', text: INSTRUCTION };
    if (input.mediaType === 'application/pdf') {
      return [
        {
          type: 'document',
          source: { type: 'base64', media_type: 'application/pdf', data: input.fileBase64 },
        },
        instructionBlock,
      ];
    }
    if ((IMAGE_TYPES as readonly string[]).includes(input.mediaType)) {
      return [
        {
          type: 'image',
          source: {
            type: 'base64',
            media_type: input.mediaType as (typeof IMAGE_TYPES)[number],
            data: input.fileBase64,
          },
        },
        instructionBlock,
      ];
    }
    throw new BadRequestException(msg('ai.unsupportedFileType'));
  }
  const text = (input.text ?? '').slice(0, 100_000);
  if (!text.trim()) throw new BadRequestException(msg('ai.noContent'));
  return `${INSTRUCTION}\n\n${text}`;
}

/** Extract canonical transactions from text, a PDF or an image, using the user's own Claude key. */
@Injectable()
export class AiExtractService {
  async extract(apiKey: string, input: ExtractInput): Promise<CanonicalTransaction[]> {
    const client = new Anthropic({ apiKey });
    const userContent = buildUserContent(input);

    let response: Anthropic.Message;
    try {
      response = await client.messages.create({
        model: 'claude-opus-4-8',
        max_tokens: 16000,
        thinking: { type: 'adaptive' },
        output_config: { format: { type: 'json_schema', schema: OUTPUT_SCHEMA } },
        system: SYSTEM,
        messages: [{ role: 'user', content: userContent }],
      });
    } catch (err) {
      if (err instanceof Anthropic.AuthenticationError) {
        throw new BadRequestException(msg('ai.invalidKey'));
      }
      if (err instanceof Anthropic.APIError) {
        throw new BadRequestException(msgWith('ai.apiError', err.message));
      }
      throw err;
    }

    const text = response.content.find((b) => b.type === 'text');
    if (!text || text.type !== 'text') {
      throw new BadRequestException(msg('ai.noData'));
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(text.text);
    } catch {
      throw new BadRequestException(msg('ai.unparsable'));
    }
    const result = resultSchema.safeParse(parsed);
    if (!result.success) {
      throw new BadRequestException(msg('ai.offSchema'));
    }

    return result.data.transactions.map((t) => ({
      date: t.date,
      amount: t.amount,
      currency: t.currency ?? 'EUR',
      label: t.label,
      type: t.type,
      category: t.category,
    }));
  }

  /** Classify a document (institution, account type, nature, period) to route it. */
  async classify(apiKey: string, input: ExtractInput): Promise<Triage> {
    const client = new Anthropic({ apiKey });
    let response: Anthropic.Message;
    try {
      response = await client.messages.create({
        model: 'claude-opus-4-8',
        max_tokens: 1000,
        output_config: { format: { type: 'json_schema', schema: TRIAGE_SCHEMA } },
        system: TRIAGE_SYSTEM,
        messages: [{ role: 'user', content: buildUserContent(input) }],
      });
    } catch (err) {
      if (err instanceof Anthropic.AuthenticationError) {
        throw new BadRequestException(msg('ai.invalidKey'));
      }
      if (err instanceof Anthropic.APIError) {
        throw new BadRequestException(msgWith('ai.apiError', err.message));
      }
      throw err;
    }
    const text = response.content.find((b) => b.type === 'text');
    if (!text || text.type !== 'text') return EMPTY_TRIAGE;
    let parsed: unknown;
    try {
      parsed = JSON.parse(text.text);
    } catch {
      return EMPTY_TRIAGE;
    }
    const r = triageSchema.safeParse(parsed);
    if (!r.success) return EMPTY_TRIAGE;
    return {
      institution: r.data.institution ?? null,
      accountType: r.data.accountType ?? null,
      docKind: r.data.docKind ?? null,
      periodStart: r.data.periodStart ?? null,
      periodEnd: r.data.periodEnd ?? null,
    };
  }
}

const EMPTY_TRIAGE: Triage = {
  institution: null,
  accountType: null,
  docKind: null,
  periodStart: null,
  periodEnd: null,
};

const TRIAGE_SYSTEM = `Tu classes un document financier (relevé, positions, ordres, doc fiscal).
Renvoie, quand c'est identifiable et sans rien inventer:
- institution: nom de la banque/courtier/assureur/plateforme
- accountType: le type de compte
- docKind: la nature du document
- periodStart / periodEnd: la période couverte au format ISO YYYY-MM-DD
Omets (null) tout champ incertain.`;

const TRIAGE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    institution: { type: 'string', description: 'Établissement' },
    accountType: { type: 'string', enum: [...ACCOUNT_TYPES] },
    docKind: { type: 'string', enum: [...DOC_KINDS] },
    periodStart: { type: 'string', description: 'Début de période ISO' },
    periodEnd: { type: 'string', description: 'Fin de période ISO' },
  },
  required: [],
} as const;

const triageSchema = z.object({
  institution: z.string().optional(),
  accountType: z.enum(ACCOUNT_TYPES).optional(),
  docKind: z.enum(DOC_KINDS).optional(),
  periodStart: z.string().optional(),
  periodEnd: z.string().optional(),
});
