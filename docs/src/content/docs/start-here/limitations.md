---
title: Limitations
description: 'What Badlen deliberately does not do: no bank connection, one currency, typed balances, and no statement import from the web interface.'
sidebar:
  order: 2
---

Five things Badlen does not do, and what the five leave on your hands each month. None of
the five is a missing feature waiting its turn: each one follows from a decision written
into the code, and knowing them before you install is the point of this page.

## No bank connection

Nothing in Badlen signs in to a bank. There is no aggregator, no screen-scraper and no
open-banking connector, so no balance and no operation ever arrives on its own from an
account you hold elsewhere.

One exception, and only one: a crypto wallet is declared by its chain and its public
address, and the **Synchronise** button on that account's settings tab reads the chain
for what the address holds. It needs no credential of yours, because a public address is
not one.

## Balances are what you type

The value of a current account, a savings book, a life-insurance contract, a property or
a loan is a figure you state, on a date, and correct later if it was wrong. Badlen keeps
every stated balance and builds the history from them; it never guesses one.

What it does resolve by itself is the price of a security. A holding is declared by its
ISIN and a quantity, and the quote comes from an outside source without you typing it. So
the arithmetic is automatic and the input is declarative — which also means a portfolio
left untouched for six months reports six-month-old balances, honestly labelled as such.

Three sources answer, and none of them is an account you open:
[OpenFIGI](https://www.openfigi.com/) turns an ISIN into a listing's ticker,
[Yahoo Finance](https://finance.yahoo.com/) quotes that listing, and
[CoinGecko](https://www.coingecko.com/) quotes crypto in euros, with
[Binance](https://www.binance.com/) filling in the long history it has and CoinGecko does
not. A free CoinGecko Demo key and an OpenFIGI key raise the rate limits and are both
optional — [Configuration](/install/configuration/) lists them. A crypto wallet declared
by its public address is read from the chain itself instead.

So what Badlen quotes is what those three can name: ETFs, shares and funds that have an
ISIN and a listing, and the coins CoinGecko carries. What they do not quote is everything
else you hold — a euro fund, an SCPI, a life-insurance contract, a property, a savings
book, a loan. Those have no listing anywhere, so their value is the figure you state.

## One currency, and no conversion

Every total in Badlen is expressed in euros, and nothing anywhere converts money: there
is no exchange-rate source. A quote arriving in another currency is stored with the
currency it came in and kept out of every figure, because summing a dollar close into a
euro total is a wrong figure rather than a missing one.

The consequence is the part to weigh. A security quoted outside the euro is a line no
total can value, for good. It is counted among the unpriced holdings and the currency is
named next to it, on each account and on each position row. An account declared in
another currency is refused at creation rather than added one for one.

## No statement import from the interface

There is no CSV upload, no bank-statement parser and no import screen in the web
application. Operations get into Badlen one of two ways: typed one at a time from the
operations register, or written in batches through the `/api/v1` surface, which is the
path the MCP server uses with an API key carrying the `transactions:write` scope.

## No mail server

Badlen sends no email. The one place that would need to — a forgotten password — writes
its reset link to the application log instead, where an administrator with server access
reads it:

```bash
docker compose logs app | grep "reset link"
```

That is a self-hosting consequence rather than a design one, and it is the reason a
single-reader instance should keep its password somewhere it can be found.

## What it asks of you each month

The part that moves on its own needs nothing: a nightly run refreshes every quote and
records the day's net worth, and a wallet's **Synchronise** button reads the chain. The
part that does not is the hand — one balance per account whose value you state, entered
when it moves, and the operations, typed one at a time from the register or written in
batches through `/api/v1`.

How long that takes is not a figure this project has measured, and it follows what you
hold: an instance of three savings books and an ETF is a few balances a quarter, one that
tracks every operation on a current account is the register, every week. Nothing is due
on a schedule and nothing breaks if you skip a month — the history holds the last figure
you stated, labelled with the day you stated it.
