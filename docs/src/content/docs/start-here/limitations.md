---
title: Limitations
description: 'What Badlen deliberately does not do: no bank connection, one currency, typed balances, and no statement import from the web interface.'
sidebar:
  order: 2
---

Five things Badlen does not do. None of them is a missing feature waiting its turn: each
one follows from a decision written into the code, and knowing them before you install is
the point of this page.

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
ISIN and a quantity, and the quote comes from a price source without you typing it. So
the arithmetic is automatic and the input is declarative — which also means a portfolio
left untouched for six months reports six-month-old balances, honestly labelled as such.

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
