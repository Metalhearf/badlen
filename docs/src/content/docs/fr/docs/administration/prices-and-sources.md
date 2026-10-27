---
title: Cours et sources
description: L'écran qui montre, titre par titre, d'où vient chaque cours, de quand date le dernier et pourquoi la dernière récupération a échoué, avec les trois façons de débloquer une ligne.
---

**Réglages → Administration → Cours et sources.** Une ligne par titre détenu sur l'instance, quel
que soit le lecteur qui le détient : deux personnes qui ont le même ISIN partagent une ligne, et
ce qu'on y corrige vaut pour les deux. Les colonnes reprennent
[D'où viennent les données](/fr/docs/how-it-works/data-sources/) :

- **Provenance** : Yahoo Finance pour une action, un ETF ou un fonds coté, CoinGecko pour une
  cryptomonnaie (avec Binance pour l'historique ancien de BTC, ETH, LTC et SOL), et _Saisi à la
  main_ quand aucun service n'est interrogé, par exemple un fonds non coté connu par son seul
  ISIN.
- **Symbole** : ce qui est demandé à la source. Pour Yahoo, c'est le ticker suivi de sa place de
  cotation (`CW8.PA` pour Paris), trouvé par OpenFIGI à partir de l'ISIN. _forcé_ signale un
  symbole choisi ici.
- **Dernier cours** : la date et la valeur du dernier cours en euros. Quand plusieurs lecteurs
  détiennent le titre, c'est la copie la plus en retard qui compte.
- **Dernier échec** : ce que la source a répondu la dernière fois qu'elle n'a rien donné, tant
  qu'aucun cours n'est arrivé depuis.

Les lignes sans cours viennent en premier, puis les plus anciennes. **En retard seulement** ne
garde que celles dont le dernier cours a dépassé le délai de leur catégorie, le même que celui du
repère d'âge sur l'écran du patrimoine : 2 jours pour une cryptomonnaie, qui cote tous les jours,
5 jours pour une action ou un ETF et 8 pour un fonds, ce qui laisse passer un week-end et un jour
férié sans fausse alerte.

## Relancer

**Relancer** redemande le cours du jour à la source et l'inscrit sur toutes les copies du titre.
Une source qui ne répond pas le dit par son nom, et l'échec reste écrit sur la ligne. La mise à
jour automatique continue de son côté : chaque nuit, l'historique de chaque titre est complété, et
son résultat, réussite ou échec, est écrit sur la ligne de la même façon.

## Corriger un mauvais rapprochement

Un ISIN rattaché à la mauvaise cotation donne un cours faux (la même action sur une autre place,
dans une autre devise) ou figé (un symbole que Yahoo ne connaît pas, comme un ticker sans sa
place). **Corriger**, sur un titre désigné par son ISIN, propose le symbole Yahoo à utiliser, place
comprise : `.PA` pour Paris, `.AS` Amsterdam, `.DE` Xetra, `.L` Londres, aucun suffixe pour New
York. Enregistrer inscrit ce symbole sur toutes les copies, puis relance aussitôt la récupération.

Le choix est retenu pour l'ISIN : un lecteur qui l'ajoute plus tard reçoit ce symbole plutôt que la
réponse d'OpenFIGI. Les cours déjà enregistrés restent tels quels ; ceux des jours manquants
arrivent avec la récupération suivante.

Laisser le symbole vide retire au titre toute source. Il ne sera plus interrogé, et son cours se
donne alors à la main.

## Donner un cours à la main

Pour un titre sans source, **Corriger** propose une date et un cours en euros, par exemple la
dernière valeur liquidative publiée par la société de gestion. Le cours est inscrit à cette date
sur toutes les copies, et l'historique de chaque détenteur est recalculé depuis ce jour. Un titre
qui a une source n'en accepte pas : la récupération suivante le remplacerait.

## La démonstration

Le compte de démonstration fait apparaître les deux cas : _Air Solide_ porte le ticker `ASOL`
sans sa place, Yahoo le refuse et son dernier cours a trois semaines ; le _Fonds Multisupport
Prudent_ n'a pas de source et son cours est donné à la main.
