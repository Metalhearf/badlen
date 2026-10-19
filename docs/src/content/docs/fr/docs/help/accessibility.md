---
title: Accessibilité
description: "Aucun niveau de conformité n'est revendiqué ici : ce que quatre outils mesurent sur chacune des 54 pages d'une instance en marche, ce qu'une exécution a rapporté, et tout ce que rien de cela ne couvre."
---

Aucun niveau de conformité n'est revendiqué ici : ni WCAG A, ni AA, ni AAA. Personne qui
dépend d'un lecteur d'écran, d'un contacteur ou d'un agrandissement n'a essayé cette
application, et quatre mesures automatiques ne font pas un audit.

## Les quatre mesures, et comment les rejouer

Ce qui est mesuré est plus étroit, et vous pouvez le rejouer : quatre outils du répertoire
`tools/` du dépôt parcourent chacune des 54 pages d'une instance en marche et énoncent des
faits. Une exécution de ces quatre outils, le 16 août 2026, `pnpm touch` étant rejoué le
19 octobre 2026 :

| Commande        | Ce qu'elle parcourt sur chaque page                                                                                                                      | Ce que cette exécution a rapporté                                    |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `pnpm contrast` | chaque texte, chaque bordure de champ et chaque icône porteuse de sens, face à la couleur réellement peinte derrière elle, sur les vingt-quatre palettes | rien en dessous des seuils WCAG AA                                   |
| `pnpm keyboard` | 2 753 arrêts atteints par de vraies pressions sur `Tab`                                                                                                  | aucun sans indicateur de focus qui change des pixels, et aucun piège |
| `pnpm a11y`     | 3 403 contrôles et images, lus dans l'arbre que le navigateur remet aux technologies d'assistance                                                        | aucun sans nom accessible                                            |
| `pnpm touch`    | 7 876 cibles tactiles, sur un téléphone et sur une tablette                                                                                              | aucune sous le plancher de 36 px                                     |

Les vingt-quatre palettes sont les douze thèmes de la page
[Apparence](/fr/docs/settings-and-security/appearance/), chacun dans son dessin clair et
dans son dessin sombre.

Une chose que la mesure de contraste énonce à part plutôt que de la compter : un texte qui
franchit le seuil sur sa propre surface et ne le franchirait pas sur une couleur que son
image de fond peint dessous, ce qui ici est surtout les points d'un demi-pixel de la
texture de papier.

Ces quatre-là lisent une page au repos. Relancés avec `OVERLAYS=1`, ils actionnent les
commandes de chaque page et posent les quatre mêmes questions à l'intérieur des 21 panneaux
distincts qu'un clic ouvre, boîtes de dialogue et menus déroulants compris ; cette
exécution-là n'a rien rapporté non plus. `pnpm dialogs` ouvre ces panneaux pour demander si
le focus y entre, y reste, en sort par une touche et y revient.
[tools/README.md](https://github.com/Metalhearf/badlen/blob/main/tools/README.md) donne ce
que chacun mesure, ce qu'il laisse de côté, et les erreurs de mesure que chacun a déjà
payées.

## Les trous que ces quatre mesures laissent

L'agrandissement à 400 % et la redistribution du contenu, la charge cognitive, la
prévention des erreurs, le langage clair, et la plupart des critères que lit un audit.
L'application ne joue ni son ni vidéo, donc les sous-titres et les transcriptions sont ici
sans objet.

## Si quelque chose ne marche pas

Si quelque chose ne marche pas avec votre technologie d'assistance, ouvrez une
[issue](https://github.com/Metalhearf/badlen/issues) : le modèle de rapport de bogue a un
domaine « accessibilité », et [Obtenir de l'aide](/fr/docs/help/getting-help/) dit ce qui
rend un signalement exploitable. Un défaut que quelqu'un rencontre vaut mieux qu'un rapport
propre.
