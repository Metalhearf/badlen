---
title: Cours et sources
description: L'écran qui indique, titre par titre, d'où vient chaque cours, de quand date le dernier et pourquoi la dernière récupération a échoué, avec les trois façons de débloquer une ligne.
---

**Réglages → Administration → Cours et sources.** Une ligne par titre détenu sur
l'instance, quel que soit son détenteur : deux personnes qui ont le même ISIN partagent
la même ligne, et une correction faite ici vaut pour les deux. [D'où viennent les
données](/fr/how-it-works/data-sources/) décrit chaque source.

- **Titre** : le nom que porte la copie la plus récente, le type, et le nombre de lecteurs
  qui le détiennent.
- **Provenance** : Yahoo Finance pour une action, un ETF ou un fonds coté, CoinGecko pour
  une cryptomonnaie (avec Binance pour l'historique ancien de BTC, ETH, LTC et SOL), et
  _Saisi à la main_ quand aucun service n'est interrogé, par exemple pour un fonds non coté
  dont on ne connaît que l'ISIN. En dessous, le symbole demandé à la source : pour Yahoo, le
  ticker suivi de sa place de cotation (`CW8.PA` pour Paris), trouvé par OpenFIGI à partir
  de l'ISIN. _forcé_ signale un symbole choisi depuis cet écran.
- **Dernier cours** : _En retard_ ou _À jour_, puis la date et la valeur en euros du dernier
  cours, ou _Aucun cours_. Quand plusieurs lecteurs détiennent le titre, c'est la copie la
  plus en retard qui s'affiche.

Quand la dernière récupération n'a rien rapporté et qu'aucun cours n'est arrivé depuis, le
dernier cours porte une ligne de plus, `Échec le <date> : <raison>` :

| Raison                          | Que faire                                                                                                          |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| _symbole inconnu ou sans cours_ | la source ne connaît pas le symbole, ou ne cote rien dessous : [corrigez-le](#corriger-un-mauvais-rapprochement)   |
| _demande refusée_               | la source a refusé la demande, parce qu'elle en reçoit trop ou qu'elle a un souci de son côté : relancez plus tard |
| _délai de réponse dépassé_      | la source était lente ou en panne : **Relancer** plus tard                                                         |
| _source injoignable_            | cette machine n'a pas pu la joindre : vérifiez son réseau, puis relancez                                           |
| _réponse illisible_             | la source a renvoyé autre chose qu'un cours : relancez plus tard                                                   |

Les lignes sans cours s'affichent en premier, puis les plus anciennes. **Retards
uniquement** ne garde que celles dont le dernier cours dépasse le délai prévu pour leur
type, le même que pour l'indicateur d'ancienneté de l'écran du patrimoine : 2 jours
pour une cryptomonnaie, cotée tous les jours, 5 jours pour une action ou un ETF et 8 pour
un fonds, de quoi laisser passer un week-end et un jour férié sans fausse alerte.

## Relancer

**Relancer** redemande le cours du jour à la source et l'enregistre sur toutes les copies
du titre. Chaque copie est interrogée sous son propre symbole : celle qu'un autre lecteur
détient sous un autre symbole est récupérée sous celui-là, et ne fixe jamais le cours des
autres. Si la source ne répond pas, le message la nomme, et l'échec reste affiché sur la
ligne. La mise à jour automatique continue de son côté : chaque nuit, l'historique de
chaque titre est complété, et le résultat s'affiche de la même façon sur la ligne.

## Corriger un mauvais rapprochement

Un ISIN rattaché à la mauvaise cotation donne un cours faux (la même action sur une autre
place, dans une autre devise) ou figé (un symbole que Yahoo ne connaît pas, comme un
ticker sans sa place). Sur un titre identifié par son ISIN, **Corriger** demande le
symbole Yahoo à utiliser, place comprise : `.PA` pour Paris, `.AS` pour Amsterdam, `.DE`
pour Xetra, `.L` pour Londres, aucun suffixe pour New York. **Enregistrer et relancer**
inscrit ce symbole sur toutes les copies et relance aussitôt la récupération.

Le choix est mémorisé pour l'ISIN : un lecteur qui ajoute ce titre plus tard obtient ce
symbole plutôt que la réponse d'OpenFIGI. Les cours déjà enregistrés ne changent pas ;
ceux des jours manquants arrivent à la récupération suivante.

Laisser le symbole vide retire toute source au titre. Il n'est plus interrogé, et son
cours se saisit alors à la main.

## Saisir un cours à la main

Pour un titre sans source, **Corriger** propose une date et un cours en euros, par exemple
la dernière valeur liquidative publiée par la société de gestion. Le cours est enregistré
à cette date sur toutes les copies, et l'historique de chaque détenteur est recalculé à
partir de ce jour. Un titre refuse un cours saisi dès qu'une de ses copies a une source,
puisque la récupération suivante l'écraserait.

Il suffit pour cela qu'un seul lecteur détienne sa copie sous un symbole, saisi avec la ligne ou
revenu d'une sauvegarde. Laissez d'abord le symbole vide dans **Corriger** : il est retiré de
toutes les copies, ce choix vaut aussi pour les lecteurs qui ajouteront l'ISIN plus tard, et le
cours se saisit ensuite.
