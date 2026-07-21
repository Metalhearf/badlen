import { Injectable, BadRequestException } from '@nestjs/common';
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { TRANSACTION_TYPES, type CanonicalTransaction } from '@badlen/shared';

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
(CSV, texte, tableaux collés). Normalise chaque ligne au format canonique:
- date au format ISO YYYY-MM-DD
- amount en chaîne décimale avec point (jamais de virgule), signe négatif pour une sortie d'argent
- label = libellé lisible de l'opération
Ignore les lignes de solde, en-têtes et totaux. Ne renvoie que des transactions réelles.
N'invente aucune donnée: si une valeur est absente, omets la transaction.`;

/** Extract canonical transactions from raw text using the user's own Claude API key. */
@Injectable()
export class AiExtractService {
  async extract(apiKey: string, rawText: string): Promise<CanonicalTransaction[]> {
    const client = new Anthropic({ apiKey });

    let response: Anthropic.Message;
    try {
      response = await client.messages.create({
        model: 'claude-opus-4-8',
        max_tokens: 16000,
        thinking: { type: 'adaptive' },
        output_config: { format: { type: 'json_schema', schema: OUTPUT_SCHEMA } },
        system: SYSTEM,
        messages: [
          {
            role: 'user',
            content: `Extrais toutes les transactions de ce relevé:\n\n${rawText.slice(0, 100_000)}`,
          },
        ],
      });
    } catch (err) {
      if (err instanceof Anthropic.AuthenticationError) {
        throw new BadRequestException('Clé Claude invalide. Vérifiez-la dans Réglages.');
      }
      if (err instanceof Anthropic.APIError) {
        throw new BadRequestException(`Erreur API Claude: ${err.message}`);
      }
      throw err;
    }

    const text = response.content.find((b) => b.type === 'text');
    if (!text || text.type !== 'text') {
      throw new BadRequestException("L'IA n'a renvoyé aucune donnée exploitable");
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(text.text);
    } catch {
      throw new BadRequestException("Réponse de l'IA non parsable");
    }
    const result = resultSchema.safeParse(parsed);
    if (!result.success) {
      throw new BadRequestException("Réponse de l'IA hors schéma");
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
}
