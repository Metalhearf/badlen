import { describe, expect, it } from 'vitest';
import { Decimal } from 'decimal.js';
import { lotAccumulator, lotBooks, lotKey, lotSeries, type LotRow } from './lot-quantity';

/**
 * La quantite d'une ligne, par les deux marches qui la calculent, sur des lots qui ne
 * s'additionnent pas.
 *
 * Deux fonctions repondent a une seule question. `lotBooks` marche les lots une fois et
 * s'arrete a la fin : c'est ce que lit la valorisation, donc le patrimoine net, la valeur
 * d'un compte et la page Positions. `lotAccumulator` marche les memes lots au fil des
 * jours et repond a chaque date : c'est ce que lit l'historique reconstruit et la courbe
 * d'une ligne. Sur un historique d'achats sain les deux donnent le meme chiffre, et rien
 * n'avait jamais demande ce qu'elles donnaient sur un historique qui ne l'est pas.
 *
 * Elles ne donnaient pas le meme. `lotBooks` plafonne une vente a ce qui est detenu ;
 * `lotAccumulator` gardait la somme signee exacte et ne la ramenait a zero que dans sa
 * reponse. Une ligne vendue au-dela de ce qu'elle porte, puis rachetee, valait donc cinq
 * unites sur la page des comptes et rien du tout sur sa propre courbe, le meme jour, pour
 * les memes lots. C'est la famille de defaut que `lot-quantity.ts` dit fermer : une ligne,
 * une quantite.
 *
 * Un tel historique n'est pas une invention de test. Une restauration ne verifie pas que
 * les lots d'un fichier s'additionnent, et un ordre saisi deux fois suffit. Les cas
 * ci-dessous sont donc les trois formes qui cassent, chacune calculee a la main a cote de
 * l'egalite entre les deux marches, pour que le test dise aussi quel chiffre est juste et
 * pas seulement que les deux sont d'accord.
 */

const ACCOUNT = 'compte-1';
const ASSET = 'titre-1';

/** Un lot, date au jour dit, dans l'ordre ou il est donne. */
function lot(iso: string, side: 'buy' | 'sell', quantity: string, amount: string): LotRow {
  return {
    accountId: ACCOUNT,
    assetId: ASSET,
    date: new Date(`${iso}T00:00:00.000Z`),
    side,
    quantity,
    amount,
  };
}

/** Ce que la marche du fil des jours repond une fois tous les lots passes. */
function heldAtTheEnd(lots: LotRow[]): Decimal {
  const series = lotSeries(lots).get(lotKey(ACCOUNT, ASSET)) ?? [];
  return lotAccumulator(series)(Number.MAX_SAFE_INTEGER);
}

/** Ce que la marche de la valorisation repond sur les memes lots. */
function heldByTheBook(lots: LotRow[]): Decimal {
  return lotBooks(lots).get(lotKey(ACCOUNT, ASSET))?.quantity ?? new Decimal(0);
}

describe('Les deux marches d une quantite repondent la meme chose', () => {
  it('sur un historique qui s additionne, achats et ventes melees', () => {
    const lots = [
      lot('2024-01-10', 'buy', '10', '1000'),
      lot('2024-03-05', 'buy', '6', '720'),
      lot('2024-07-01', 'sell', '4', '520'),
      lot('2025-02-14', 'buy', '3', '390'),
    ];
    expect(heldAtTheEnd(lots).toString()).toBe('15');
    expect(heldByTheBook(lots).toString()).toBe('15');
  });

  it('quand une vente depasse ce qui est detenu, puis qu un achat suit', () => {
    // Dix unites detenues, quinze vendues : il s en vend dix, la ligne est soldee. Les
    // cinq de trop n'ont jamais existe, donc l'achat de cinq qui suit laisse cinq.
    const lots = [
      lot('2024-01-10', 'buy', '10', '1000'),
      lot('2024-06-01', 'sell', '15', '1650'),
      lot('2024-09-01', 'buy', '5', '600'),
    ];
    expect(heldByTheBook(lots).toString()).toBe('5');
    expect(heldAtTheEnd(lots).toString()).toBe('5');
  });

  it('quand une vente arrive avant le premier achat', () => {
    // Rien a vendre : la vente ne compte pour rien, et l'achat qui suit compte en entier.
    const lots = [lot('2024-02-01', 'sell', '5', '550'), lot('2024-05-01', 'buy', '10', '1000')];
    expect(heldByTheBook(lots).toString()).toBe('10');
    expect(heldAtTheEnd(lots).toString()).toBe('10');
  });

  it('quand la ligne est videe deux fois de suite', () => {
    const lots = [
      lot('2024-01-10', 'buy', '8', '800'),
      lot('2024-02-10', 'sell', '20', '2000'),
      lot('2024-03-10', 'sell', '3', '300'),
      lot('2024-04-10', 'buy', '2', '260'),
    ];
    expect(heldByTheBook(lots).toString()).toBe('2');
    expect(heldAtTheEnd(lots).toString()).toBe('2');
  });

  it('et une ligne reellement soldee reste a zero des deux cotes', () => {
    const lots = [lot('2024-01-10', 'buy', '7', '700'), lot('2024-08-10', 'sell', '7', '840')];
    expect(heldByTheBook(lots).toString()).toBe('0');
    expect(heldAtTheEnd(lots).toString()).toBe('0');
  });

  it('jour par jour, la courbe ne passe jamais sous zero ni au-dessus du livre', () => {
    const lots = [
      lot('2024-01-10', 'buy', '10', '1000'),
      lot('2024-06-01', 'sell', '15', '1650'),
      lot('2024-09-01', 'buy', '5', '600'),
    ];
    const series = lotSeries(lots).get(lotKey(ACCOUNT, ASSET))!;
    const at = lotAccumulator(series);
    const day = (iso: string) => at(new Date(`${iso}T00:00:00.000Z`).getTime()).toString();
    expect(day('2024-01-09')).toBe('0');
    expect(day('2024-01-10')).toBe('10');
    expect(day('2024-05-31')).toBe('10');
    expect(day('2024-06-01')).toBe('0');
    expect(day('2024-08-31')).toBe('0');
    expect(day('2024-09-01')).toBe('5');
  });
});
