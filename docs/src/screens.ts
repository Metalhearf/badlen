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

import apparenceWholeEn from '../showcase/en/apparence.webp';
import apparenceWholeFr from '../showcase/fr/apparence.webp';
import apprendreWholeEn from '../showcase/en/apprendre.webp';
import apprendreWholeFr from '../showcase/fr/apprendre.webp';
import budgetWholeEn from '../showcase/en/budget.webp';
import budgetWholeFr from '../showcase/fr/budget.webp';
import compteWholeEn from '../showcase/en/compte.webp';
import compteWholeFr from '../showcase/fr/compte.webp';
import conseilsWholeEn from '../showcase/en/conseils.webp';
import conseilsWholeFr from '../showcase/fr/conseils.webp';
import dashboardWholeEn from '../showcase/en/dashboard.webp';
import dashboardWholeFr from '../showcase/fr/dashboard.webp';
import evolutionWholeEn from '../showcase/en/evolution.webp';
import evolutionWholeFr from '../showcase/fr/evolution.webp';
import fraisWholeEn from '../showcase/en/frais.webp';
import fraisWholeFr from '../showcase/fr/frais.webp';
import immobilierWholeEn from '../showcase/en/immobilier.webp';
import immobilierWholeFr from '../showcase/fr/immobilier.webp';
import lignesWholeEn from '../showcase/en/lignes.webp';
import lignesWholeFr from '../showcase/fr/lignes.webp';
import mobileDashboardWholeEn from '../showcase/en/mobile-dashboard.webp';
import mobileDashboardWholeFr from '../showcase/fr/mobile-dashboard.webp';
import mobilePatrimoineWholeEn from '../showcase/en/mobile-patrimoine.webp';
import mobilePatrimoineWholeFr from '../showcase/fr/mobile-patrimoine.webp';
import mobileParcoursWholeEn from '../showcase/en/mobile-parcours.webp';
import mobileParcoursWholeFr from '../showcase/fr/mobile-parcours.webp';
import objectifsWholeEn from '../showcase/en/objectifs.webp';
import objectifsWholeFr from '../showcase/fr/objectifs.webp';
import operationsWholeEn from '../showcase/en/operations.webp';
import operationsWholeFr from '../showcase/fr/operations.webp';
import outilsWholeEn from '../showcase/en/outils.webp';
import outilsWholeFr from '../showcase/fr/outils.webp';
import parcoursWholeEn from '../showcase/en/parcours.webp';
import parcoursWholeFr from '../showcase/fr/parcours.webp';
import patrimoineWholeEn from '../showcase/en/patrimoine.webp';
import patrimoineWholeFr from '../showcase/fr/patrimoine.webp';
import performanceWholeEn from '../showcase/en/performance.webp';
import performanceWholeFr from '../showcase/fr/performance.webp';
import progressionWholeEn from '../showcase/en/progression.webp';
import progressionWholeFr from '../showcase/fr/progression.webp';
import projectionsWholeEn from '../showcase/en/projections.webp';
import projectionsWholeFr from '../showcase/fr/projections.webp';

/** The two halves of the site, and the directory each one's images come from. */
export type ScreenLang = 'en' | 'fr';

/**
 * Every screen a documentation page draws, under the name `tools/showcase.mjs` writes it.
 *
 * Twenty-three of the forty-five that run takes, every one of them a frame or a phone: a
 * whole desktop window drawn at the width of a column of text is unreadable, so this list
 * holds none. The whole windows are `WINDOWS` below, for the pages wide enough to carry one.
 */
export const SCREENS = {
  'ajouter-groupes': { en: ajouterGroupesEn, fr: ajouterGroupesFr },
  'ajouter-montant': { en: ajouterMontantEn, fr: ajouterMontantFr },
  'anneau-sidebar': { en: anneauSidebarEn, fr: anneauSidebarFr },
  'apparence-preferences': { en: apparencePreferencesEn, fr: apparencePreferencesFr },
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
  // A phone is 414 pixels wide, which a column of text carries whole.
  'mobile-parcours': { en: mobileParcoursWholeEn, fr: mobileParcoursWholeFr },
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

/**
 * Every whole window, under the same names, for a page the width of a window.
 *
 * Apart from `SCREENS` and not mixed into it, because the two are drawn in places of
 * different widths and only one of them survives a column of text. Keeping them apart is
 * what stops a documentation page asking for `dashboard` and getting a 1440-pixel window
 * at 45 rem: `Screenshot.astro` takes a `ScreenName`, and no whole window is one.
 *
 * The eighteen whole screens of the set, plus the three taken on a phone. They are what
 * `src/gallery.ts` walks, and the shell is in every one of them on purpose: a page whose
 * job is to say where a reader would be needs the sidebar and the top bar inside the
 * picture.
 */
export const WINDOWS = {
  apparence: { en: apparenceWholeEn, fr: apparenceWholeFr },
  apprendre: { en: apprendreWholeEn, fr: apprendreWholeFr },
  budget: { en: budgetWholeEn, fr: budgetWholeFr },
  compte: { en: compteWholeEn, fr: compteWholeFr },
  conseils: { en: conseilsWholeEn, fr: conseilsWholeFr },
  dashboard: { en: dashboardWholeEn, fr: dashboardWholeFr },
  evolution: { en: evolutionWholeEn, fr: evolutionWholeFr },
  frais: { en: fraisWholeEn, fr: fraisWholeFr },
  immobilier: { en: immobilierWholeEn, fr: immobilierWholeFr },
  lignes: { en: lignesWholeEn, fr: lignesWholeFr },
  'mobile-dashboard': { en: mobileDashboardWholeEn, fr: mobileDashboardWholeFr },
  'mobile-parcours': { en: mobileParcoursWholeEn, fr: mobileParcoursWholeFr },
  'mobile-patrimoine': { en: mobilePatrimoineWholeEn, fr: mobilePatrimoineWholeFr },
  objectifs: { en: objectifsWholeEn, fr: objectifsWholeFr },
  operations: { en: operationsWholeEn, fr: operationsWholeFr },
  outils: { en: outilsWholeEn, fr: outilsWholeFr },
  parcours: { en: parcoursWholeEn, fr: parcoursWholeFr },
  patrimoine: { en: patrimoineWholeEn, fr: patrimoineWholeFr },
  performance: { en: performanceWholeEn, fr: performanceWholeFr },
  progression: { en: progressionWholeEn, fr: progressionWholeFr },
  projections: { en: projectionsWholeEn, fr: projectionsWholeFr },
} satisfies Record<string, Record<ScreenLang, ImageMetadata>>;

export type WindowName = keyof typeof WINDOWS;

const FRAMES: Record<ScreenLang, Record<string, number>> = { en: enFrames, fr: frFrames };

/**
 * How wide, in css pixels of the application, one image is of -- or a build failure.
 *
 * Thrown rather than defaulted: a width guessed from the file is a picture of the
 * interface at twice or at half the size a reader's own screen draws it, and that is
 * exactly the complaint these images exist to answer. A set retaken without one of its
 * frames is a missing measurement here, and the build says so by name.
 */
export function widthOf(name: ScreenName | WindowName, lang: ScreenLang): number {
  const width = FRAMES[lang][name];
  if (!width) {
    throw new Error(
      `docs/showcase/${lang}/frames.json measures no image called ${name}. ` +
        `Retake the set with BASE=… UI_LANG=${lang} pnpm showcase.`,
    );
  }
  return width;
}
