---
title: Pourquoi aucune synchronisation
description: "Pourquoi rien ici ne se synchronise avec une banque : ce que le droit européen exige de quiconque appelle l'interface d'une banque, ce que cela implique pour un logiciel qu'on installe chez soi, ce que font les autres logiciels libres, et pourquoi Badlen a choisi autrement."
---

Rien dans Badlen ne se synchronise avec une banque, parce que rien en lui ne s'y connecte.
Savoir s'il le fait est la première question que posent la plupart des lecteurs, et la
réponse n'est pas que personne n'a pris le temps d'écrire le connecteur. C'est une
question sur la façon dont l'accès à un compte bancaire fonctionne en Europe, et la forme
de cette réponse décide de ce qu'un logiciel auto-hébergé peut offrir ou non.

Quatre faits portent cette page, et ils méritent d'être connus avant le détail :

- la serrure posée sur l'interface d'une banque européenne **n'est pas un prix, c'est une
  identité**. C'est une entité enregistrée qui accède à un compte, jamais un logiciel ;
- **aucun logiciel libre auto-hébergé ne détient cet enregistrement.** Pas un seul ;
- ceux qui synchronisent **délèguent la conformité à leur lecteur**, et la porte gratuite
  qui rendait cela praticable en Europe a cessé d'accepter des inscriptions ;
- et la seule chose que ce produit est fait pour ne pas faire est de demander à quelqu'un
  de remettre l'accès à ses comptes entre les mains d'une société dont il découvre le nom
  à l'écran : ses identifiants chez certains fournisseurs, et dans tous les cas une copie
  de ses comptes sur leurs serveurs.

## Ce que la loi exige

Lire les comptes de paiement de quelqu'un pour lui est une activité réglementée dans
l'Union européenne. La directive (UE) [2015/2366](https://eur-lex.europa.eu/legal-content/FR/TXT/HTML/?uri=CELEX:32015L2366),
dite DSP2, l'appelle un _service d'information sur les comptes_ (article 4, point 16) et
celui qui l'exerce un _prestataire de services d'information sur les comptes_.
L'article 67 vous donne le droit de recourir à un tel service. Il ne donne pas à un
programme le droit d'en être un.

Le régime est volontairement allégé pour qui ne fait que cela. L'article 33, § 1 écarte
l'essentiel de la procédure d'agrément, et l'exigence de capital minimum fait partie de ce
qu'il écarte : un pur prestataire d'information sur les comptes n'a aucune exigence de
capital. Ce qui demeure : une obligation d'assurance (article 5, § 3, assurance de
responsabilité civile professionnelle ou garantie comparable), un dossier de gouvernance,
de sécurité et de traitement des incidents, et un enregistrement auprès du superviseur
national, qui est en France l'ACPR, au titre de
l'[article L. 522-11-2](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000035410415)
du code monétaire et financier.

Jusqu'ici cela ressemble à de la paperasse et à une prime d'assurance. Ce qui ferme la
porte vient ensuite, et c'est technique.

Le règlement délégué (UE) [2018/389](https://eur-lex.europa.eu/legal-content/FR/TXT/HTML/?uri=CELEX:32018R0389),
les normes techniques qui accompagnent la DSP2, dit ce qu'une banque vérifie quand on
appelle son interface. L'article 34, § 1 impose un certificat eIDAS qualifié : cachet
électronique, ou authentification de site internet. L'article 34, § 2 dit ce qui doit se
trouver dedans :

> le numéro d'immatriculation […] est le numéro d'agrément des prestataires de services de
> paiement qui émettent des instruments de paiement liés à une carte, des prestataires de
> services d'information sur les comptes et des prestataires de services d'initiation de
> paiement […] disponible dans le registre public de l'État membre d'origine conformément
> à l'article 14 de la directive (UE) 2015/2366

Le certificat porte un numéro d'enregistrement, et ce numéro se lit dans un registre
public d'entités enregistrées. Pas de numéro, pas de certificat ; pas de certificat,
aucune réponse d'aucune banque de l'Union, quelle que soit la qualité du logiciel qui
demande.

Le verrou va plus loin que les appels eux-mêmes. L'article 30, § 3 oblige la banque à
mettre gratuitement la documentation technique de son interface à la disposition, sur
demande, des prestataires agréés et de ceux qui ont déposé une demande d'agrément auprès
de leurs autorités compétentes. Même lire comment l'interface fonctionne est réservé à qui
est enregistré, ou en train de le devenir.

Les banques le disent dans leurs propres termes. OP Financial Group, qui publie son
interface DSP2, prévient un développeur que passer en production suppose de demander
« _an AISP/PISP license from a financial authority_ » et d'obtenir « _valid QWAC and QSEAL
certificates_ » ; le bac à sable est ouvert à tous, et c'est un bac à sable
([op-developer.fi](https://op-developer.fi/p/psd2-tpp-setup)).

**La barrière n'est donc pas un mur d'argent. C'est un mur d'identité.** La DSP2 ne dit
nulle part qu'un logiciel libre n'aurait pas le droit de lire un compte. Elle organise
l'accès autour d'une entité nommée, enregistrée, assurée, et les normes techniques
transforment cet enregistrement en un objet cryptographique que la banque vérifie à chaque
appel.

## Ce que cela implique pour un logiciel qu'on installe chez soi

Un certificat appartient à quelqu'un. Il nomme une entité, cette entité est enregistrée,
assurée et supervisée en continu, et elle répond devant son superviseur de chaque accès
fait à travers lui.

Badlen est un programme que mille personnes installent sur mille machines. Il n'y a pas
d'entité derrière ces mille instances, donc pas de numéro d'enregistrement, donc pas de
certificat, donc personne au bout du fil côté banque. Ce qui échoue n'est pas le code :
c'est la forme même de la distribution. Livrer un connecteur qui marche à l'installation
reviendrait à livrer à chaque lecteur un secret appartenant à une entité enregistrée,
soit exactement ce qu'un certificat existe pour empêcher.

Mettre une vraie entité au milieu est possible, et c'est l'autre moitié de la réponse.
Cela supposerait un opérateur unique entre chaque lecteur et sa banque, qui détiendrait
l'enregistrement, verrait les accès et porterait la responsabilité. C'est un service
centralisé avec une façade auto-hébergée, et c'est le contraire de ce pour quoi on
installe un logiciel sur sa propre machine.

## Ce que font les autres logiciels libres

La vérification utile n'est pas ce que fait Badlen. C'est ce que font tous les logiciels
comparables, et la réponse est unanime : **aucun logiciel libre auto-hébergé ne détient
d'enregistrement de prestataire d'information sur les comptes.** Ils se répartissent en
quatre cas.

**Ils ne se connectent pas du tout.**
[Ghostfolio](https://github.com/ghostfolio/ghostfolio) n'annonce aucune synchronisation
bancaire ; ses données entrent par import et export, et ses sources extérieures sont des
fournisseurs de cours.

**Vous apportez votre propre agrégateur.** C'est ce qui fait ressembler un projet à un
logiciel qui synchronise alors qu'il n'en est pas un.
[Firefly III](https://docs.firefly-iii.org/explanation/data-importer/introduction/) fait
passer son importateur par des fournisseurs tiers plutôt que par une banque, et
[Actual Budget](https://actualbudget.org/docs/advanced/bank-sync/) énonce la règle sans
détour : « _This integration relies on you providing your own API credentials that you
will need to get by signing up with the service provider_ ». Le projet livre la
tuyauterie ; c'est le lecteur qui va devenir le client de l'agrégateur. L'enregistrement,
le contrat et la responsabilité sont les siens.

**Ils parlent un protocole client, là où il en existe un.**
[GnuCash](https://lists.gnucash.org/docs/C/gnucash-manual/tools-on-line-banking.html), via
AqBanking, prend en charge FinTS/HBCI en Allemagne, EBICS en Autriche, en Suisse, en
Allemagne et en France (« _usually available for business customers_ »), et OFX Direct
Connect aux États-Unis.
[Firefly III](https://docs.firefly-iii.org/references/data-importer/third-party-tools/)
atteint FinTS de la même façon. Ces protocoles sont antérieurs à la DSP2 et authentifient
le lecteur avec ses propres accès bancaires plutôt qu'un prestataire avec un certificat,
ce qui est la raison pour laquelle ils fonctionnent encore. L'Allemagne est la vraie
exception : depuis le 1er août 2019, l'accès FinTS exige un _produit_ enregistré, cet
enregistrement est accordé gratuitement par la Deutsche Kreditwirtschaft et traité en dix
à quinze jours ouvrés
([fints.org](https://www.fints.org/de/hersteller/faq-produktregistrierung)). Il porte sur
le logiciel client, pas sur un statut de prestataire. Un pays, un protocole.

**Ils s'arrêtent.** [Maybe](https://github.com/maybe-finance/maybe), auto-hébergeable,
sous AGPLv3 et le plus proche de ce produit par l'ambition, écrit dans son propre README
que « _This repository is no longer actively maintained_ ».

### Et la voie « apportez votre clé » s'est rétrécie

Firefly III et Actual s'appuyaient tous deux sur GoCardless Bank Account Data, le seul
agrégateur européen dont le palier gratuit était accessible à un particulier. Il a cessé
d'accepter les nouveaux venus. GoCardless le dit sur sa propre page : « _New signups for
Bank Account Data are currently disabled_ »
([bankaccountdata.gocardless.com](https://bankaccountdata.gocardless.com/new-signups-disabled)).
La documentation de Firefly III écrit « _GoCardless is sunsetting this free service and
registration is unfortunately closed_ », et la liste de fournisseurs d'Actual porte
GoCardless marqué « _not accepting new accounts_ ».

Ce qui reste demande une entreprise. Enable Banking, l'agrégateur européen vers lequel ces
projets pointent désormais, active une application de production « _once you have signed a
contract with Enable Banking and completed the KYB process for your company_ », et
facture au volume avec un minimum mensuel
([enablebanking.com](https://enablebanking.com/docs/faq)). Un mode restreint existe pour
ne lier que ses propres comptes, et il est fait pour un outil personnel ou un prototype,
pas pour un produit que des milliers de personnes installent.

La voie n'est donc pas seulement malcommode aujourd'hui. Pour le lecteur auquel Badlen
s'adresse, un foyer plutôt qu'une entreprise, elle est fermée.

## Pourquoi Badlen a choisi autrement

Tout ce qui précède laisserait encore une option : livrer les champs, et laisser celui qui
peut s'inscrire chez un agrégateur y coller ses identifiants. Firefly III et Actual Budget
font exactement cela, et ils ont raison de le faire. Ils vous vendent la maîtrise de votre
budget, et un détour par un agrégateur sert cette promesse.

Badlen en vend une autre : que ce que vous enregistrez reste sur la machine où vous l'avez
installé. Un écran demandant la clé d'un agrégateur vous demanderait d'autoriser une
société dont vous découvrez le nom sur cet écran à joindre votre banque à votre place, à
lire chacun de vos comptes et à en transmettre le contenu. Chaque chiffre de ce produit
existerait alors deux fois : une fois sur votre serveur, et une fois dans une base sur
laquelle vous n'avez aucun droit.

**C'est un choix, pas une consolation.** Le connecteur n'est pas une fonctionnalité posée
sur une étagère en attendant un après-midi libre. C'est la seule chose que ce produit
devrait cesser d'être lui-même pour livrer. Si cela change un jour, cela changera dans un
texte de loi, et cette page le dira.

## Ce qui fait entrer les données à la place

Les fichiers sont la seule voie qui marche partout, pour tout le monde, sans tiers, et
c'est aussi celle que la plupart des outils de finances libres traitent comme la voie
principale. Aujourd'hui Badlen n'en lit aucun : il n'y a ni lecteur de CSV, d'OFX ou de
QIF, ni écran de dépôt. Les opérations arrivent saisies une à une, ou écrites par paquets
à travers l'API publique, qui est le chemin qu'emprunte le
[serveur MCP](/fr/docs/automation/mcp-server/).
[Importer des relevés](/fr/docs/automation/import-statements/) décrit cette route, et
[Limites](/fr/docs/start-here/limitations/) dit où se situe un lecteur de fichiers parmi
les choses que ce produit n'a pas encore.

Une seule chose se lit toute seule : un portefeuille crypto déclaré par sa chaîne et son
adresse publique. Son bouton **Synchroniser** lit la chaîne directement, et il ne demande
aucun de vos identifiants, parce qu'une adresse publique n'en est pas un.

Tout le reste est un chiffre que vous énoncez, à une date.
[Limites](/fr/docs/start-here/limitations/) dit ce que cela vous coûte chaque mois.

## Les sources

Chaque affirmation ci-dessus a été lue dans la source nommée à côté d'elle. Les textes
primaires :

- [Directive (UE) 2015/2366 (DSP2)](https://eur-lex.europa.eu/legal-content/FR/TXT/HTML/?uri=CELEX:32015L2366),
  articles 4 (point 16), 5 § 3, 14, 33 et 67
- [Règlement délégué (UE) 2018/389](https://eur-lex.europa.eu/legal-content/FR/TXT/HTML/?uri=CELEX:32018R0389),
  articles 30 et 34
- [Code monétaire et financier, article L. 522-11-2](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000035410415),
  l'enregistrement auprès de l'ACPR

Les projets et les fournisseurs, chacun dans sa propre documentation :
[Ghostfolio](https://github.com/ghostfolio/ghostfolio),
[Firefly III](https://docs.firefly-iii.org/how-to/data-importer/import/gocardless/),
[Actual Budget](https://actualbudget.org/docs/advanced/bank-sync/),
[GnuCash](https://lists.gnucash.org/docs/C/gnucash-manual/tools-on-line-banking.html),
[Maybe](https://github.com/maybe-finance/maybe),
[FinTS](https://www.fints.org/de/hersteller/faq-produktregistrierung),
[GoCardless](https://bankaccountdata.gocardless.com/new-signups-disabled),
[Enable Banking](https://enablebanking.com/docs/faq),
[OP Financial Group](https://op-developer.fi/p/psd2-tpp-setup).
