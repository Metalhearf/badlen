---
title: D'où viennent les données
description: "Chaque service extérieur qu'une instance en marche interroge pour un cours ou un solde, ce qui lui est envoyé, et les clés qui relèvent ses limites."
---

Ce que vous enregistrez reste sur votre serveur. Pour valoriser ce que vous détenez, ce
serveur interroge quelques services publics ouverts à tous, dont aucun ne demande de compte
à votre nom, hormis la [synchronisation bancaire](/fr/getting-data-in/from-your-bank/) facultative.
Chaque appel ne porte que sur un seul élément : un titre, une cryptomonnaie ou une adresse
publique. Rien dans cet appel ne permet de vous identifier.

| Donnée affichée                                                    | Service                                                                                             | Ce qui est envoyé                                            |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| La cotation sous laquelle un titre s'échange, d'après son ISIN     | OpenFIGI, `api.openfigi.com`                                                                        | l'ISIN                                                       |
| Le cours d'une action, d'un ETF ou d'un fonds, et son historique   | Yahoo Finance, `query1.finance.yahoo.com`                                                           | le ticker et la place de cotation de cet ISIN                |
| Les secteurs et les principales lignes d'un fonds                  | Yahoo Finance, `query2.finance.yahoo.com`, après l'ouverture d'une session sur `finance.yahoo.com`  | ce ticker                                                    |
| Le cours d'une cryptomonnaie en euros, et ses 365 derniers jours   | CoinGecko, `api.coingecko.com`                                                                      | l'identifiant de la cryptomonnaie                            |
| Les clôtures quotidiennes d'une cryptomonnaie avant ces 365 jours  | Binance, `api.binance.com`                                                                          | sa paire en euros, par exemple `BTCEUR`                      |
| Ce que détient une adresse Bitcoin                                 | `mempool.space`, ou `blockstream.info` quand il ne répond pas                                       | l'adresse publique                                           |
| L'ether que détient une adresse Ethereum                           | `ethereum-rpc.publicnode.com`, puis `eth.llamarpc.com`, puis `cloudflare-eth.com`                   | l'adresse publique                                           |
| Les jetons ERC-20 que détient une adresse Ethereum                 | Moralis, `deep-index.moralis.io`, et seulement avec une clé que vous fournissez                     | l'adresse publique, et votre clé                             |
| Les opérations et le solde d'un compte courant que vous avez relié | Enable Banking, `api.enablebanking.com`, seulement si l'instance active la synchronisation bancaire | des requêtes signées avec la clé de votre propre application |

Aucun autre service n'est appelé. Les trois lignes des portefeuilles ne servent que pour un
portefeuille déclaré par son adresse publique : une instance qui n'en a aucun ne contacte jamais
ces services, et la ligne bancaire seulement si l'instance active la synchronisation bancaire et que vous
reliez un compte.

Les cours viennent du service de cotations gratuit de Yahoo Finance, qui ne demande ni compte
ni clé. Yahoo ne prend aucun engagement de service à son sujet : un changement de son côté
peut donc interrompre la mise à jour des cours jusqu'à ce que Badlen s'adapte.

Pour savoir où en est chaque titre, l'écran [Cours et
sources](/fr/administration/prices-and-sources/) de l'administration indique, ligne par
ligne, quelle source fournit son cours, la date du dernier cours obtenu, et la réponse de la
source quand elle n'a rien fourni.

## Les clés

Trois clés sont facultatives, et chacune se contente d'élargir ce qu'un service offre déjà
gratuitement.

- **`COINGECKO_DEMO_KEY`** et **`OPENFIGI_API_KEY`** appartiennent à la personne qui fait
  tourner l'instance. Une clé CoinGecko Demo gratuite et une clé OpenFIGI relèvent les limites
  de débit ; [Configuration](/fr/install/configuration/) indique où les renseigner.
- **La clé Moralis** est propre à chaque utilisateur, qui la colle dans **Réglages →
  Synchronisations**, sous les portefeuilles. Sans elle, seul l'ether d'une adresse
  Ethereum est récupéré ; avec elle, ses jetons ERC-20 arrivent aussi, avec leur symbole et leur quantité. Un compte
  Moralis gratuit sur [moralis.com](https://moralis.com) suffit pour en obtenir une, et
  [Portefeuilles crypto](/fr/your-wealth/crypto-wallet/) montre ce qu'elle apporte.

Badlen ne sait coter que ce que ces services connaissent ; [Comment tout reste à
jour](/fr/how-it-works/limits/#votre-part) explique ce qu'il vous reste à faire.
