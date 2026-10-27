---
title: D'où viennent les données
description: "Chaque service extérieur qu'une instance en marche interroge pour un cours ou un solde, ce qui lui est envoyé, et les clés qui relèvent ses limites."
---

Ce que vous enregistrez reste sur votre serveur. Pour valoriser ce que vous détenez, ce serveur
interroge quelques services publics qui répondent à tout le monde, et aucun ne demande de compte
à votre nom. Un appel nomme une seule chose : un titre, une cryptomonnaie ou une adresse
publique. Rien en lui ne vous identifie.

| Ce que Badlen affiche                                             | Service                                                                                            | Ce qui lui est envoyé                         |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| La cotation sous laquelle un titre s'échange, d'après son ISIN    | OpenFIGI, `api.openfigi.com`                                                                       | l'ISIN                                        |
| Le cours d'une action, d'un ETF ou d'un fonds, et son historique  | Yahoo Finance, `query1.finance.yahoo.com`                                                          | le ticker et la place de cotation de cet ISIN |
| Les secteurs et les principales lignes d'un fonds                 | Yahoo Finance, `query2.finance.yahoo.com`, après l'ouverture d'une session sur `finance.yahoo.com` | ce ticker                                     |
| Le cours d'une cryptomonnaie en euros, et ses 365 derniers jours  | CoinGecko, `api.coingecko.com`                                                                     | l'identifiant de la cryptomonnaie             |
| Les clôtures quotidiennes d'une cryptomonnaie avant ces 365 jours | Binance, `api.binance.com`                                                                         | sa paire en euros, par exemple `BTCEUR`       |
| Ce que détient une adresse Bitcoin                                | `mempool.space`, ou `blockstream.info` quand il ne répond pas                                      | l'adresse publique                            |
| L'ether que détient une adresse Ethereum                          | `ethereum-rpc.publicnode.com`, puis `eth.llamarpc.com`, puis `cloudflare-eth.com`                  | l'adresse publique                            |
| Les jetons ERC-20 que détient une adresse Ethereum                | Moralis, `deep-index.moralis.io`, et seulement avec une clé que vous fournissez                    | l'adresse publique, et votre clé              |

Rien d'autre n'est appelé. Les trois dernières lignes ne sont jamais sollicitées que pour un
portefeuille que vous avez déclaré par son adresse publique : une instance qui n'en a aucun ne
les contacte jamais.

Les cours viennent du service de cotations gratuit de Yahoo Finance, qui ne demande ni compte ni
clé. Yahoo ne publie pas d'engagement de service pour lui, donc un changement de son côté peut
suspendre la mise à jour des cours jusqu'à ce que Badlen s'adapte.

Pour voir où en est chaque titre, l'écran
[Cours et sources](/fr/docs/administration/prices-and-sources/) de l'administration dit, ligne par ligne, laquelle de ces sources donne son cours, de quand date
le dernier et ce qu'elle a répondu quand elle n'a rien donné.

## Les clés

Trois clés sont facultatives, et chacune ne fait que relever ce qu'un service donne déjà
gratuitement.

- **`COINGECKO_DEMO_KEY`** et **`OPENFIGI_API_KEY`** appartiennent à celui qui fait tourner
  l'instance. Une clé CoinGecko Demo gratuite et une clé OpenFIGI relèvent les limites de débit,
  et [Configuration](/fr/docs/install/configuration/) dit où les mettre.
- **La clé Moralis** est celle de chaque lecteur, collée dans **Réglages → Accès** sous _Ce que
  Badlen atteint_. Sans elle, une adresse Ethereum rapporte son ether et aucun jeton ; avec elle,
  ses jetons ERC-20 arrivent avec leur symbole et leur quantité. Un compte Moralis gratuit sur
  [moralis.com](https://moralis.com) en délivre une, et
  [Portefeuilles crypto](/fr/docs/your-wealth/crypto-wallet/) montre ce qu'elle ajoute.

Ce que ces services savent nommer est ce que Badlen sait coter, et
[Comment tout reste à jour](/fr/docs/how-it-works/limits/#votre-part) dit ce que cela vous laisse.
