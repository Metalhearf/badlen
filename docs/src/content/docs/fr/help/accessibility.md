---
title: Accessibilité
description: "Aucun niveau de conformité n'est revendiqué ici : ce que quatre outils mesurent sur chacune des 54 pages d'une instance en marche, ce qu'une exécution a relevé, et tout ce que ces mesures ne couvrent pas."
---

Aucun niveau de conformité n'est revendiqué ici, ni WCAG A, ni AA, ni AAA. Aucune personne
qui utilise un lecteur d'écran, un contacteur ou un agrandisseur n'a encore essayé cette
application, et quatre mesures automatiques ne remplacent pas un audit.

## Les quatre mesures, et comment les rejouer

Ce qui est mesuré est plus limité, mais vous pouvez le vérifier vous-même : quatre outils du
répertoire `tools/` du dépôt parcourent chacune des 54 pages d'une instance en marche et
relèvent des faits. Voici les résultats d'une exécution des quatre outils le 16 août 2026,
`pnpm touch` ayant été relancé le 19 octobre 2026 :

| Commande        | Ce qu'elle examine sur chaque page                                                                                                                        | Résultat de cette exécution                                            |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `pnpm contrast` | chaque texte, chaque bordure de champ et chaque icône porteuse de sens, comparés à la couleur réellement affichée derrière, sur les vingt-quatre palettes | rien sous les seuils WCAG AA                                           |
| `pnpm keyboard` | 2 753 arrêts atteints par de vraies pressions sur `Tab`                                                                                                   | aucun sans indicateur de focus qui modifie l'affichage, et aucun piège |
| `pnpm a11y`     | 3 403 contrôles et images, lus dans l'arbre que le navigateur transmet aux technologies d'assistance                                                      | aucun sans nom accessible                                              |
| `pnpm touch`    | 7 876 cibles tactiles, sur un téléphone et sur une tablette                                                                                               | aucune sous le plancher de 36 px                                       |

Les vingt-quatre palettes correspondent aux douze thèmes de la page
[Apparence](/fr/settings-and-security/appearance/), chacun en version claire et en
version sombre.

La mesure de contraste signale à part, sans le compter, un cas particulier : un texte qui
passe le seuil sur sa propre surface mais ne le passerait pas sur une couleur que son image
de fond dessine en dessous. Ici, il s'agit surtout des points d'un demi-pixel de la texture
papier.

Ces quatre outils examinent une page au repos. Relancés avec `OVERLAYS=1`, ils actionnent
les commandes de chaque page et posent les quatre mêmes questions dans les 21 panneaux
distincts qu'ouvre un clic, boîtes de dialogue et menus déroulants compris ; cette
exécution-là n'a rien relevé non plus. `pnpm dialogs` ouvre ces panneaux pour vérifier que
le focus y entre, y reste, en sort par une touche et revient ensuite à sa place.
[tools/README.md](https://github.com/Metalhearf/badlen/blob/main/tools/README.md) détaille ce
que mesure chaque outil, ce qu'il laisse de côté, et les erreurs de mesure déjà corrigées.

## Les graphiques et les lecteurs d'écran

Chaque graphique est suivi d'une phrase et d'un tableau que seul un lecteur d'écran
atteint. La phrase dit où la courbe commence et finit, son plus haut ou son plus bas, ou
les plus grosses parts d'un tout ; le tableau donne les valeurs tracées, ramenées aux fins
de mois ou d'année sur un long historique. Le graphique lui-même est annoncé par son nom,
avec la phrase pour description, et garde ses flèches pour déplacer la bulle. Quand les
montants sont masqués, la phrase et le tableau cachent les chiffres que l'écran cache,
disent « montant masqué » à leur place et gardent les pourcentages.

## Hors du champ de ces mesures

L'agrandissement à 400 % et la redistribution du contenu, la charge cognitive, la
prévention des erreurs, le langage clair, et la plupart des critères qu'examine un audit.
L'application ne diffuse ni son ni vidéo : les sous-titres et les transcriptions sont donc
sans objet ici.

## Si quelque chose ne marche pas

Si quelque chose ne fonctionne pas avec votre technologie d'assistance, ouvrez une
[issue](https://github.com/Metalhearf/badlen/issues) : le modèle de rapport de bug propose
un domaine "accessibilité", et [Obtenir de l'aide](/fr/help/getting-help/) explique ce
qui rend un signalement exploitable.
