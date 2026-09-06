import { describe, it, expect } from 'vitest';
import { EQUITY_REAL_RETURN_PCT, INFLATION_PCT, realToNominalPct } from './assumptions.js';

/**
 * Quatre outils du meme ecran repondaient differemment a une meme question.
 *
 * « Combien rapporte un placement long ? » recevait 5 % dans Interets composes, 6 %
 * dans Objectif d'epargne, 8 % nominal dans le Simulateur patrimoine et 5 % reel dans
 * Monte-Carlo ; « combien l'inflation ronge-t-elle ? » recevait 2,5 % dans Erosion
 * monetaire et 3 % dans le simulateur voisin. Aucun ecran ne disait lequel de ces
 * chiffres l'application defend, parce qu'aucun des six ne savait que les autres
 * existaient.
 *
 * Tous partent maintenant de la meme hypothese reelle. Les trois outils dont le champ
 * est nominal -- Interets composes, Objectif d'epargne et la colonne actions du
 * Simulateur patrimoine -- n'en reecrivent pas une seconde a la main : ils la
 * convertissent par `realToNominalPct`.
 *
 * Ce fichier tient l'arithmetique de la correction : que la conversion nominal/reel
 * soit bien celle du cours, et que la forme reelle et la forme nominale de l'hypothese
 * actions restent deux ecritures d'un meme chiffre.
 */
describe('les hypotheses par defaut des simulateurs', () => {
  /**
   * Le simulateur patrimoine affiche des rendements nominaux et les deflate lui-meme.
   * Son defaut actions est donc calcule a partir de l'hypothese reelle, jamais tape a
   * cote : l'aller-retour ci-dessous est ce qui rend les deux formes indissociables.
   */
  it('donnent la meme reponse reelle, que l outil parle en nominal ou en reel', () => {
    const deflate = (nominalPct: number) =>
      ((1 + nominalPct / 100) / (1 + INFLATION_PCT / 100) - 1) * 100;

    expect(deflate(realToNominalPct(EQUITY_REAL_RETURN_PCT))).toBeCloseTo(
      EQUITY_REAL_RETURN_PCT,
      6,
    );
  });

  /**
   * Le cours divise, il ne soustrait pas : a 5 % reel et 2 % d'inflation le nominal vaut
   * 7,1 % et non 7 %. Un chiffre tape a la main aurait ete l'un ou l'autre au hasard.
   */
  it('convertissent en divisant, comme le cours le dit', () => {
    expect(realToNominalPct(5)).toBe(7.1);
    expect(realToNominalPct(5)).not.toBe(7);
  });
});
