/**
 * The product's own screens, paired language by language, for the documentation to draw.
 *
 * Fifty-four pages describe six screens, and until now not one of them showed anything:
 * a reader who has not installed Badlen cannot picture *the narrow card beside it*, and a
 * reader who has installed it hunts the window for what an image would have given in a
 * second. The set `tools/showcase.mjs` writes is already there; this is what joins a page
 * to the one image that answers its sentence.
 *
 * ## Why both languages sit on one line
 *
 * The application is photographed in whatever language the instance was set to, so an
 * English page drawing `fr/operations-filtres.webp` shows a reader the French interface
 * under English prose. That is a real defect of the front page today and it went
 * unnoticed, because nothing about a wrong-language image looks wrong until you read it.
 *
 * Putting the pair on one line is the whole guard: a missing twin is a missing property
 * on the line next to the one that has it, and `widthOf` below refuses to draw an image
 * whose language has no measurement. An entry cannot ship in one language only.
 *
 * ## Why a width comes from a file and not from a number typed here
 *
 * `frames.json` is written by the same run that writes the images, and it holds how wide,
 * in css pixels of the application, each image is *of*. The file itself cannot say: 2336
 * pixels is a card the app drew 1168 wide at two pixels each, or one it drew 584 wide at
 * four, and the two want to be drawn at different sizes. Every page then draws its image
 * at the size the reader would have seen it on their own screen, never enlarged, and
 * capped by the column of text when it is wider than that.
 *
 * Retaking the set moves those widths -- a French label is longer than its English twin
 * and a frame follows the box it is pointed at -- so they are read rather than copied.
 */
import type { ImageMetadata } from 'astro';

import enFrames from '../showcase/en/frames.json';
import frFrames from '../showcase/fr/frames.json';

import ajouterGroupesEn from '../showcase/en/ajouter-groupes.webp';
import ajouterGroupesFr from '../showcase/fr/ajouter-groupes.webp';
import ajouterMontantEn from '../showcase/en/ajouter-montant.webp';
import ajouterMontantFr from '../showcase/fr/ajouter-montant.webp';
import anneauSidebarEn from '../showcase/en/anneau-sidebar.webp';
import anneauSidebarFr from '../showcase/fr/anneau-sidebar.webp';
import apparencePreferencesEn from '../showcase/en/apparence-preferences.webp';
import apparencePreferencesFr from '../showcase/fr/apparence-preferences.webp';
import apprendreChapitresEn from '../showcase/en/apprendre-chapitres.webp';
import apprendreChapitresFr from '../showcase/fr/apprendre-chapitres.webp';
import budgetFluxEn from '../showcase/en/budget-flux.webp';
import budgetFluxFr from '../showcase/fr/budget-flux.webp';
import compteLignesEn from '../showcase/en/compte-lignes.webp';
import compteLignesFr from '../showcase/fr/compte-lignes.webp';
import connexionDemoEn from '../showcase/en/connexion-demo.webp';
import connexionDemoFr from '../showcase/fr/connexion-demo.webp';
import conseilsCartesEn from '../showcase/en/conseils-cartes.webp';
import conseilsCartesFr from '../showcase/fr/conseils-cartes.webp';
import dashboardCartesEn from '../showcase/en/dashboard-cartes.webp';
import dashboardCartesFr from '../showcase/fr/dashboard-cartes.webp';
import dashboardVignettesEn from '../showcase/en/dashboard-vignettes.webp';
import dashboardVignettesFr from '../showcase/fr/dashboard-vignettes.webp';
import donneesExportEn from '../showcase/en/donnees-export.webp';
import donneesExportFr from '../showcase/fr/donnees-export.webp';
import evolutionDeriveEn from '../showcase/en/evolution-derive.webp';
import evolutionDeriveFr from '../showcase/fr/evolution-derive.webp';
import fraisFondsEn from '../showcase/en/frais-fonds.webp';
import fraisFondsFr from '../showcase/fr/frais-fonds.webp';
import ligneCrayonEn from '../showcase/en/ligne-crayon.webp';
import ligneCrayonFr from '../showcase/fr/ligne-crayon.webp';
import objectifsBaseEn from '../showcase/en/objectifs-base.webp';
import objectifsBaseFr from '../showcase/fr/objectifs-base.webp';
import objectifsCartesEn from '../showcase/en/objectifs-cartes.webp';
import objectifsCartesFr from '../showcase/fr/objectifs-cartes.webp';
import operationsFiltresEn from '../showcase/en/operations-filtres.webp';
import operationsFiltresFr from '../showcase/fr/operations-filtres.webp';
import outilsInteretsEn from '../showcase/en/outils-interets.webp';
import outilsInteretsFr from '../showcase/fr/outils-interets.webp';
import patrimoineCategoriesEn from '../showcase/en/patrimoine-categories.webp';
import patrimoineCategoriesFr from '../showcase/fr/patrimoine-categories.webp';
import performanceMensuelleEn from '../showcase/en/performance-mensuelle.webp';
import performanceMensuelleFr from '../showcase/fr/performance-mensuelle.webp';
import projectionsIndependanceEn from '../showcase/en/projections-independance.webp';
import projectionsIndependanceFr from '../showcase/fr/projections-independance.webp';
import projectionsJalonsEn from '../showcase/en/projections-jalons.webp';
import projectionsJalonsFr from '../showcase/fr/projections-jalons.webp';

/** The two halves of the site, and the directory each one's images come from. */
export type ScreenLang = 'en' | 'fr';

/**
 * Every screen a documentation page draws, under the name `tools/showcase.mjs` writes it.
 *
 * Twenty-three of the forty-five that run takes. The rest are the whole windows and the
 * phone shots the front page is built from, and a whole window drawn at the width of a
 * column of text is unreadable, which is the reason this list is of frames.
 */
export const SCREENS = {
  'ajouter-groupes': { en: ajouterGroupesEn, fr: ajouterGroupesFr },
  'ajouter-montant': { en: ajouterMontantEn, fr: ajouterMontantFr },
  'anneau-sidebar': { en: anneauSidebarEn, fr: anneauSidebarFr },
  'apparence-preferences': { en: apparencePreferencesEn, fr: apparencePreferencesFr },
  'apprendre-chapitres': { en: apprendreChapitresEn, fr: apprendreChapitresFr },
  'budget-flux': { en: budgetFluxEn, fr: budgetFluxFr },
  'compte-lignes': { en: compteLignesEn, fr: compteLignesFr },
  'connexion-demo': { en: connexionDemoEn, fr: connexionDemoFr },
  'conseils-cartes': { en: conseilsCartesEn, fr: conseilsCartesFr },
  'dashboard-cartes': { en: dashboardCartesEn, fr: dashboardCartesFr },
  'dashboard-vignettes': { en: dashboardVignettesEn, fr: dashboardVignettesFr },
  'donnees-export': { en: donneesExportEn, fr: donneesExportFr },
  'evolution-derive': { en: evolutionDeriveEn, fr: evolutionDeriveFr },
  'frais-fonds': { en: fraisFondsEn, fr: fraisFondsFr },
  'ligne-crayon': { en: ligneCrayonEn, fr: ligneCrayonFr },
  'objectifs-base': { en: objectifsBaseEn, fr: objectifsBaseFr },
  'objectifs-cartes': { en: objectifsCartesEn, fr: objectifsCartesFr },
  'operations-filtres': { en: operationsFiltresEn, fr: operationsFiltresFr },
  'outils-interets': { en: outilsInteretsEn, fr: outilsInteretsFr },
  'patrimoine-categories': { en: patrimoineCategoriesEn, fr: patrimoineCategoriesFr },
  'performance-mensuelle': { en: performanceMensuelleEn, fr: performanceMensuelleFr },
  'projections-independance': { en: projectionsIndependanceEn, fr: projectionsIndependanceFr },
  'projections-jalons': { en: projectionsJalonsEn, fr: projectionsJalonsFr },
} satisfies Record<string, Record<ScreenLang, ImageMetadata>>;

export type ScreenName = keyof typeof SCREENS;

const FRAMES: Record<ScreenLang, Record<string, number>> = { en: enFrames, fr: frFrames };

/**
 * How wide, in css pixels of the application, one image is of -- or a build failure.
 *
 * Thrown rather than defaulted: a width guessed from the file is a picture of the
 * interface at twice or at half the size a reader's own screen draws it, and that is
 * exactly the complaint these images exist to answer. A set retaken without one of its
 * frames is a missing measurement here, and the build says so by name.
 */
export function widthOf(name: ScreenName, lang: ScreenLang): number {
  const width = FRAMES[lang][name];
  if (!width) {
    throw new Error(
      `docs/showcase/${lang}/frames.json measures no image called ${name}. ` +
        `Retake the set with BASE=… UI_LANG=${lang} pnpm showcase.`,
    );
  }
  return width;
}
