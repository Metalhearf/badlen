---
title: Depuis un relevé
description: Le fichier OFX, QIF ou CSV que fournit votre banque, lu dans un compte, montré ligne à ligne face à ce que ce compte contient déjà, et écrit seulement quand vous confirmez.
sidebar:
  order: 3
---

Téléchargez le relevé chez votre banque en OFX, QIF ou CSV, puis ouvrez la tuile **Relevé de
compte** de l'écran d'ajout, `/ajouter/releve`, ou **Importer un relevé** dans l'onglet
**Mouvements** du compte, qui ouvre le même écran avec ce compte déjà choisi. Badlen montre ce que
contient le fichier face à ce que le compte contient déjà, et n'écrit rien avant votre accord.

Il ne faut ni clé ni client : le fichier va de votre navigateur à votre propre serveur Badlen, qui
garde les opérations et pas le fichier. Cela vaut pour tout compte dont la banque laisse
télécharger un relevé. Un compte courant peut aussi être lu [depuis votre
banque](/fr/getting-data-in/from-your-bank/) quatre fois par jour, et un relevé en PDF passe par
[votre assistant](/fr/getting-data-in/with-your-assistant/).

## Les formats lus

| Format     | Ce que Badlen en retient                                                                                                                                                   |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OFX et QFX | la date de comptabilisation, le montant et le nom de chaque opération, le mémo après le nom, la devise du relevé                                                           |
| QIF        | la date, le montant et le bénéficiaire de chaque enregistrement, le mémo après le bénéficiaire                                                                             |
| CSV        | les colonnes que vous désignez : une date, un libellé, soit un montant signé soit une colonne de débit et une de crédit, et une colonne de frais si la banque en écrit une |

Le fichier peut être en UTF-8, avec ou sans sa marque d'ordre des octets, en Latin-1
(Windows-1252), ce qu'écrivent encore beaucoup de banques françaises, ou en UTF-16, ce
qu'enregistre un tableur en texte Unicode ; les fins de ligne peuvent être celles de Windows
ou d'Unix. Les montants se lisent avec une virgule ou un point décimal, avec des espaces ou des
points entre les milliers (`1 234,56`, `1.234,56`), et avec le signe moins devant, derrière ou
sous forme de parenthèses. Les dates se lisent le jour d'abord (`31/01/2026`), le mois d'abord
(`01/31/2026`) ou l'année d'abord (`2026-01-31`), avec une année sur deux ou quatre chiffres.

## Les étapes

1. **Choisir le compte et le fichier.** Déposez le fichier dans le cadre, ou choisissez-le.
   Il est lu aussitôt, et rien n'est encore écrit.
2. **Vérifier les colonnes, pour un CSV.** Badlen devine le séparateur, si la première ligne
   nomme les colonnes, quelle colonne porte la date, le libellé et les montants, comment
   s'écrivent les dates, quel est le séparateur décimal et si une colonne porte des frais. Les
   lignes écrites au-dessus du tableau, un numéro de compte ou une période, sont ignorées. Si une
   supposition est fausse, corrigez-la sous **Aperçu avant import** : l'aperçu est relu
   aussitôt. La correspondance avec laquelle vous importez est retenue pour ce compte, et son relevé
   suivant se lit de la même façon quand il a les mêmes colonnes ; un fichier d'une autre
   forme est deviné de nouveau. Les dates sont lues sur toutes les lignes : quand aucune ne dit si
   le jour vient avant le mois, ou qu'elles contredisent l'ordre retenu pour ce compte, l'aperçu
   le signale ; de même quand aucun montant ne dit si la virgule ou le point sépare les
   décimales, ou qu'ils contredisent le séparateur retenu. Un QIF n'a pas de colonnes, mais
   l'aperçu propose alors l'ordre à choisir.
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
- **En euros seulement.** Rien ne convertit une devise : un fichier OFX dont le relevé en
  déclare une autre voit chacune de ses opérations listée parmi les lignes illisibles au lieu
  d'être comptée en euros. Tout autre fichier se lit en euros.
- **Les ventilations et les catégories du fichier sont ignorées.** Une opération ventilée
  d'un QIF garde son total, et la catégorie qu'a écrite une banque ou un autre logiciel
  n'est pas lue : le classement est l'affaire de vos règles.
- **Les dates et les montants.** Un jour que le calendrier n'a pas, une date antérieure à 1900 ou
  postérieure à demain, ou un montant trop grand pour être enregistré est listé parmi les lignes
  illisibles au lieu d'être écrit.
- **Un compte par fichier.** Un fichier OFX qui porte les relevés de plusieurs comptes est
  refusé, avec leurs numéros : exportez-les un par un et importez chacun dans son compte.
- **Les paiements qui n'ont pas eu lieu.** Une ligne que la colonne d'état d'un CSV marque
  contre-passée, refusée, annulée ou en attente est listée parmi les lignes illisibles au lieu
  d'être écrite. Une colonne de frais est retranchée du montant qu'elle accompagne.

## Quand le fichier est refusé

| Ce que dit Badlen                                                                                        | Que faire                                                                                                                                            |
| -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| _Ce fichier dépasse 5 Mo : exportez une période plus courte._                                            | Téléchargez de nouveau le relevé sur moins de mois                                                                                                   |
| _Ce fichier ne se lit ni comme un relevé OFX ou QIF, ni comme un tableau CSV d'au moins trois colonnes._ | Le fichier est autre chose, un PDF ou le format propre d'un tableur : exportez-le de nouveau en OFX, QIF ou CSV, ou confiez un PDF à votre assistant |
| _Ce fichier porte les relevés de plusieurs comptes…_                                                     | Exportez chaque compte à part depuis votre banque, puis importez chacun dans son compte                                                              |
| _Aucune opération lisible dans ce fichier : rien n'a été écrit._                                         | Toutes les lignes sont tombées parmi les lignes illisibles : vérifiez la correspondance des colonnes et l'écriture des dates                         |
| Une ligne parmi les **Lignes illisibles**                                                                | Sa phrase nomme la ligne et la valeur ; les autres lignes s'importent quand même                                                                     |
