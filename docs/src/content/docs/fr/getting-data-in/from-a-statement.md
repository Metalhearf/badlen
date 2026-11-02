---
title: Depuis un relevé
description: Le fichier OFX, QIF ou CSV que fournit votre banque, lu dans un compte, montré ligne à ligne face à ce que ce compte contient déjà, et écrit seulement quand vous confirmez.
sidebar:
  order: 3
---

La tuile **Relevé de compte** de l'écran d'ajout, `/ajouter/releve`, lit le fichier que
votre banque vous laisse télécharger et range ses opérations dans l'un de vos comptes.
Chaque compte offre la même porte dans son onglet **Mouvements**, **Importer un relevé**,
qui ouvre l'écran avec ce compte déjà choisi. Il ne faut ni clé ni client : le fichier va
de votre navigateur à votre propre serveur Badlen, qui le lit et garde les opérations, pas
le fichier.

## Les formats lus

| Format     | Ce que Badlen en retient                                                                                                                                                   |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OFX et QFX | la date de comptabilisation, le montant et le nom de chaque opération, le mémo après le nom, la devise du relevé                                                           |
| QIF        | la date, le montant et le bénéficiaire de chaque enregistrement, le mémo après le bénéficiaire                                                                             |
| CSV        | les colonnes que vous désignez : une date, un libellé, soit un montant signé soit une colonne de débit et une de crédit, et une colonne de frais si la banque en écrit une |

Le fichier peut être en UTF-8, avec ou sans sa marque d'ordre des octets, en Latin-1
(Windows-1252), ce qu'écrivent encore beaucoup de banques françaises, ou en UTF-16, ce
qu'enregistre un tableur en texte Unicode ; les lignes peuvent finir à la manière de
Windows ou d'Unix. Les montants se lisent avec une virgule ou un
point décimal, avec des espaces ou des points entre les milliers (`1 234,56`, `1.234,56`),
et avec le signe moins devant, derrière ou sous forme de parenthèses. Les dates se lisent le
jour d'abord (`31/01/2026`), le mois d'abord (`01/31/2026`) ou l'année d'abord
(`2026-01-31`), avec une année sur deux ou quatre chiffres.

Un relevé en PDF ne se lit pas ici : confiez-le à [votre
assistant](/fr/getting-data-in/with-your-assistant/).

## Les étapes

1. **Choisir le compte et le fichier.** Déposez le fichier dans le cadre, ou choisissez-le.
   Il est lu aussitôt, et rien n'est encore écrit.
2. **Vérifier les colonnes, pour un CSV.** Badlen devine le séparateur, si la première ligne
   nomme les colonnes, quelle colonne porte la date, le libellé et les montants, comment
   s'écrivent les dates, quel est le séparateur décimal et si une colonne porte des frais. Les lignes écrites au-dessus du
   tableau, un numéro de compte ou une période, sont ignorées. Si une supposition est
   fausse, corrigez-la sous **Aperçu avant import** : l'aperçu est relu aussitôt. La
   correspondance avec laquelle vous importez est retenue pour ce compte, et son relevé
   suivant se lit de la même façon quand il a les mêmes colonnes ; un fichier d'une autre
   forme est deviné de nouveau. Un QIF n'a pas de colonnes, mais quand aucune de ses dates ne
   dit si le jour vient avant le mois, l'aperçu le signale et propose l'ordre à choisir.
3. **Lire l'aperçu.** Quatre décomptes : les opérations **À importer**, celles **Déjà dans
   le compte**, celles **Supprimées auparavant**, et les **Lignes illisibles**, chacune
   nommée par son numéro de ligne et ce qui n'a pas pu être lu. Les cent premières
   opérations sont listées avec leur verdict. Au-dessus, ce qui mérite un coup d'œil avant
   d'écrire : un relevé qui commence avant l'opération la plus récente du compte, ou une
   ligne qui a la date et le montant d'une écriture existante sous un autre libellé.
4. **Importer, ou annuler.** **Importer** écrit les nouvelles opérations et les classe avec
   vos [règles de catégorisation](/fr/your-wealth/transactions/#catégoriser-automatiquement),
   celles qu'applique le bouton **Catégoriser automatiquement**. **Annuler** abandonne le
   fichier et laisse le compte tel quel.

## Deux fois le même relevé

Envoyer de nouveau le même relevé, ou deux relevés qui se chevauchent, n'écrit chaque
opération qu'une fois. Chaque ligne reçoit une empreinte tirée de sa date, de son montant et
de son libellé, et une ligne que le compte contient déjà est ignorée. Deux opérations
identiques le même jour dans un même relevé sont gardées toutes les deux : un relevé qui
les montre deux fois dit qu'il y en a eu deux.

Une ligne que vous avez supprimée après un import précédent reste supprimée : le prochain
import du même relevé la compte parmi les **Supprimées auparavant** et ne la réécrit pas.
C'est le contrôle que passe tout import, celui de l'assistant compris ; [Avec votre
assistant](/fr/getting-data-in/with-your-assistant/#la-route-dimport) le décrit.

## Les limites

- **Taille.** 5 Mo par fichier et 20 000 opérations, la borne d'un envoi sur
  l'[API REST](/fr/automation/api-reference/). Une année d'un compte courant bien rempli
  pèse quelques centaines de kilo-octets.
- **Une devise par fichier.** Les opérations d'un fichier OFX prennent la devise que déclare
  le relevé, celles des autres fichiers sont en euros.
- **Les ventilations et les catégories du fichier sont ignorées.** Une opération ventilée
  d'un QIF garde son total, et la catégorie qu'a écrite une banque ou un autre logiciel
  n'est pas lue : le classement est l'affaire de vos règles.
- **Les dates.** Un jour que le calendrier n'a pas, ou une date d'avant 1900 ou d'après
  aujourd'hui, est listé parmi les lignes illisibles au lieu d'être écrit.
- **Un compte par fichier.** Un fichier OFX qui porte les relevés de plusieurs comptes est
  refusé, avec leurs numéros : exportez-les un par un et importez chacun dans son compte.
- **Les paiements qui n'ont pas eu lieu.** Une ligne que la colonne d'état d'un CSV marque
  annulée, refusée ou en attente est listée parmi les lignes illisibles au lieu d'être
  écrite. Une colonne de frais est retranchée du montant qu'elle accompagne.
