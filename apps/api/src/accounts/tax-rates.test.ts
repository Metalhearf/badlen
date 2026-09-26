import { describe, it, expect, vi } from 'vitest';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import type { ValidationError } from 'class-validator';
import { defaultTaxRates, taxRatesFor } from '@badlen/shared';
import { AccountsService } from './accounts.service';
import { PatchAccountDto } from './dto';

/**
 * Les trois taux que le lecteur peut corriger sur un compte, du corps de la requête
 * jusqu'aux colonnes — et ce que valent ces colonnes une fois relues.
 *
 * La carte d'estimation et la phrase du moteur de conseils lisent toutes deux
 * `taxRatesFor` : ce qui compte ici est donc que la correction ARRIVE dans la ligne, et
 * qu'une colonne laissée tranquille reste `null`. Trois propriétés, et chacune casse un
 * mode de panne distinct :
 *
 *  - **écrire ce qui a bougé, et rien d'autre.** Un lecteur qui corrige ses prélèvements
 *    sociaux n'a rien dit de son impôt sur le revenu ; écrire le taux du jour dans sa
 *    ligne au passage sortirait le compte de la table partagée pour de bon, et la
 *    prochaine loi de finances déplacerait `tax.ts` pendant que la ligne citerait
 *    l'ancien chiffre sous les mots « les taux que vous avez saisis ». C'est le treizième
 *    exemplaire du barème, en pire : une ligne de base est plus dure à corriger qu'un
 *    fichier.
 *  - **vider n'est pas mettre à zéro.** `null` veut dire « le cas courant » et zéro veut
 *    dire zéro — la réponse d'un foyer dont l'abattement couvre toute la plus-value. Les
 *    deux sont de vraies réponses et la route doit les distinguer.
 *  - **un taux est un pourcentage.** Au-delà de cent ce n'en est plus un, et la colonne
 *    est un `Decimal(9,4)` et non le `Decimal(38,2)` des montants.
 *
 * Le compte frère de ce fichier est `contribution-cap.test.ts` : même forme, même double
 * Prisma, pour l'autre chiffre que le lecteur déclare sur son compte.
 */

function accountsService(prisma: Record<string, unknown>) {
  return new AccountsService(
    prisma as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
}

/** Un double Prisma tenant une assurance-vie du lecteur, et ce que la route lui écrit. */
function world(account: Record<string, unknown> = {}) {
  const update = vi.fn().mockResolvedValue({});
  const prisma = {
    account: {
      findFirst: vi.fn().mockResolvedValue({ id: 'acc', userId: 'u1', type: 'av', ...account }),
      update,
    },
    trade: { findMany: vi.fn().mockResolvedValue([]) },
  };
  return { svc: accountsService(prisma), update };
}

/** Ce que la route a écrit dans la ligne, après un PATCH. */
function written(update: ReturnType<typeof vi.fn>): Record<string, unknown> {
  return (update.mock.calls[0]![0] as { data: Record<string, unknown> }).data;
}

/**
 * Le corps passé au tuyau de validation que l'application monte globalement
 * (`main.ts` : `whitelist`, `forbidNonWhitelisted`, `transform`), et ce qu'il en refuse.
 *
 * Les cas d'écriture y passent aussi, plutôt que d'appeler le service avec un objet
 * écrit à la main : `whitelist` retire du corps ce qu'aucun champ du DTO ne déclare, donc
 * une route qui n'accepterait pas ces trois taux les perdrait AVANT le service, et un
 * test qui court-circuite la validation ne le verrait jamais.
 */
async function through(payload: object) {
  let refused: string[] = [];
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    exceptionFactory: (errors: ValidationError[]) => {
      refused = errors.map((e) => e.property).sort();
      return new BadRequestException(refused);
    },
  });
  const body = (await pipe
    .transform(payload, { type: 'body', metatype: PatchAccountDto })
    .catch(() => payload)) as PatchAccountDto;
  return { refused, body };
}

/** Ce que le service écrit pour un corps arrivé par la route, validation comprise. */
async function patched(payload: object) {
  const { svc, update } = world();
  const { refused, body } = await through(payload);
  expect(refused).toEqual([]);
  await svc.patch('u1', 'acc', body);
  return written(update);
}

describe('the rates the reader corrects on their account', () => {
  it('writes the three rates as they were entered', async () => {
    const data = await patched({
      taxSocialPct: '15.5',
      taxIncomePct: '11',
      taxMaturedIncomePct: '0',
    });
    expect(data.taxSocialPct).toBe('15.5');
    expect(data.taxIncomePct).toBe('11');
    // Zéro est une vraie réponse, celle d'un foyer dont l'abattement couvre toute la
    // plus-value : il doit arriver dans la colonne comme un taux et non comme un vide.
    expect(data.taxMaturedIncomePct).toBe('0');
  });

  it('does not touch the column of a rate the reader said nothing about', async () => {
    const data = await patched({ taxSocialPct: '15.5' });
    expect(data.taxSocialPct).toBe('15.5');
    // Absentes, et pas « écrites à la valeur du jour » : la colonne reste nulle, donc le
    // compte continue de suivre la table partagée quand une loi de finances la déplace.
    expect(data).not.toHaveProperty('taxIncomePct');
    expect(data).not.toHaveProperty('taxMaturedIncomePct');
  });

  it('puts back to nothing, and not to zero, a rate the reader takes back', async () => {
    const data = await patched({ taxSocialPct: '', taxIncomePct: '', taxMaturedIncomePct: '' });
    expect(data.taxSocialPct).toBeNull();
    expect(data.taxIncomePct).toBeNull();
    expect(data.taxMaturedIncomePct).toBeNull();
    // Et ce que valent alors les taux relus : ceux de la table livrée, à l'identique.
    expect(taxRatesFor('av', { taxSocialPct: null, taxIncomePct: null })).toEqual(
      defaultTaxRates('av'),
    );
  });

  it('refuses what is not a percentage', async () => {
    // Au-delà de cent ce n'est plus un taux ; un nombre JSON n'est pas la forme dans
    // laquelle une décimale traverse cette API, et une lettre n'est rien du tout.
    expect((await through({ taxSocialPct: '100.0001' })).refused).toEqual(['taxSocialPct']);
    expect((await through({ taxIncomePct: 12.8 })).refused).toEqual(['taxIncomePct']);
    expect((await through({ taxMaturedIncomePct: 'sept virgule cinq' })).refused).toEqual([
      'taxMaturedIncomePct',
    ]);
    // Et ce qu'elle accepte : cent pile, un vide qui reprend la correction, et zéro.
    const ok = await through({
      taxSocialPct: '100',
      taxIncomePct: '',
      taxMaturedIncomePct: '0',
    });
    expect(ok.refused).toEqual([]);
    expect(ok.body.taxSocialPct).toBe('100');
    expect(ok.body.taxIncomePct).toBe('');
    expect(ok.body.taxMaturedIncomePct).toBe('0');
  });
});
