---
title: Prices and sources
description: The screen that shows, security by security, where each price comes from, how old the last one is and why the last fetch failed, with the three ways to unstick a line.
---

**Settings → Administration → Prices and sources.** One row per security held on the instance,
whoever holds it: two people holding the same ISIN share a row, and a correction made there applies
to both. [Where the data comes from](/how-it-works/data-sources/) describes each source.

- **Security**: the name the most recent copy carries, the kind, and how many readers hold it.
- **Source**: Yahoo Finance for a listed share, ETF or fund, CoinGecko for a cryptocurrency (with
  Binance for the older history of BTC, ETH, LTC and SOL), and _Typed by hand_ when no service is
  asked, for instance an unlisted fund known by its ISIN alone. Under it, the symbol the source is
  asked for: for Yahoo, the ticker followed by its place of listing (`CW8.PA` for Paris), found by
  OpenFIGI from the ISIN. _forced_ marks a symbol chosen here.
- **Last price**: _Late_ or _Up to date_, then the date and value in euros of the last price, or
  _No price_. When several readers hold the security, the copy furthest behind is the one shown.

When the last fetch came back empty and no price has arrived since, the last price carries one
more line, `Failed on <date>: <reason>`:

| Reason                       | What to do                                                                                               |
| ---------------------------- | -------------------------------------------------------------------------------------------------------- |
| _unknown symbol or no price_ | the source does not know the symbol, or quotes nothing under it: [correct it](#correcting-a-wrong-match) |
| _request refused_            | the source turned the request away, for too many requests or a fault of its own: fetch again later       |
| _no answer in time_          | the source was slow or down: **Fetch again** later                                                       |
| _source unreachable_         | this machine could not reach it: check its network, then fetch again                                     |
| _unreadable answer_          | the source answered something else than a price: fetch again later                                       |

Lines with no price come first, then the oldest. **Late only** keeps the ones whose last price is
past the delay of their kind, the same one as the age mark on the wealth screen: 2 days for a
cryptocurrency, which trades every day, 5 days for a share or an ETF and 8 for a fund, which lets
a weekend and a bank holiday go by without a false alarm.

## Fetch again

**Fetch again** asks the source for today's price and records it on every copy of the security.
Each copy is asked by its own symbol: a copy another reader holds under a different ticker is
fetched by that ticker and never decides the price of the others. If the source does not answer,
the message names it, and the failure stays on the line. The automatic update carries on by
itself: every night the history of each security is filled in, and its outcome shows on the line
the same way.

## Correcting a wrong match

An ISIN matched to the wrong listing gives a wrong price (the same share on another exchange, in
another currency) or a frozen one (a symbol Yahoo does not know, such as a ticker without its
place). **Correct**, on a security named by its ISIN, asks for the Yahoo symbol to use, place
included: `.PA` for Paris, `.AS` Amsterdam, `.DE` Xetra, `.L` London, no suffix for New York.
**Save and fetch again** writes that symbol on every copy and fetches at once.

The choice is kept for the ISIN: a reader who adds it later gets this symbol rather than
OpenFIGI's answer. Prices already stored stay as they are; those of the missing days arrive with
the next fetch.

Leaving the symbol empty removes every source from the security. It is no longer fetched, and its
price is then entered by hand.

## Giving a price by hand

For a security with no source, **Correct** offers a date and a price in euros, for instance the
last net asset value the fund manager published. The price is recorded at that date on every copy,
and each holder's history is computed again from that day. A security refuses a typed price as
soon as one of its copies has a source, since the next fetch would replace it.

One reader holding their copy under a symbol is enough, whether typed with the line or brought
back from a backup. Leave the symbol empty under **Correct** first: it is taken off every copy, the
choice holds for readers who add the ISIN later too, and the price can then be typed.
