---
title: The six ways in
description: What you have in hand, the way it gets into Badlen, and the six ways there are.
sidebar:
  order: 1
---

Apart from the optional
[reading of a current account at its bank](/getting-data-in/from-your-bank/), everything
you own reaches Badlen one of six ways. Which one depends on what you have in front of
you, not on the account it belongs to.

A statement your bank lets you download as an OFX, QIF or CSV file goes in through the
statement screen; one that only exists as a PDF goes in through an assistant that reads it
for you.

## Pick by what you have

| What you have                                                      | The way in                                                                            |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| A balance read off your bank's app or a passbook                   | [By hand](/getting-data-in/by-hand/): an account and its balance                      |
| Funds, ETFs or shares in a PEA, a securities account or a contract | [By hand](/getting-data-in/by-hand/): one line per ISIN, then its dated orders if any |
| A property, with its loan                                          | [By hand](/getting-data-in/by-hand/): the property sheet                              |
| A public crypto address                                            | [By hand](/getting-data-in/by-hand/) once; the chain fills it from then on            |
| A statement file your bank lets you download: OFX, QIF or CSV      | [From a statement](/getting-data-in/from-a-statement/)                                |
| A current account your bank lets an application of yours read      | [From your bank](/getting-data-in/from-your-bank/), where the instance offers it      |
| Statements in PDF, or in a form the statement screen does not read | [With your assistant](/getting-data-in/with-your-assistant/)                          |
| A Badlen export, or data you can write in Badlen's JSON format     | [From a file](/getting-data-in/from-a-file/)                                          |
| A program of your own that should write on a schedule              | The [REST API](/automation/api-reference/), with an [API key](/automation/api-keys/)  |

Start with the forms to create the accounts and state their balances, then bring in the
statements, or the assistant, for the history of the accounts that move.

## The six ways in short

**By hand.** The add screen, `/ajouter`, opens a form per kind of account: a dated balance, a cash
pocket, a line per ISIN, a property sheet, a wallet address. Operations are typed one at a time on
**Your operations**, and a dated buy or sell on an account's **Movements** tab. There is nothing
to set up: it is the only way that needs nothing outside the browser. [By
hand](/getting-data-in/by-hand/) says which form takes what.

**From a statement.** The **Account statement** tile, `/ajouter/releve`, and every
account's **Movements** tab read the OFX, QIF or CSV file your bank hands out. A CSV's
columns are mapped once per account. A preview shows what is new, what the account already
holds and what could not be read, and nothing is written until you confirm.
[From a statement](/getting-data-in/from-a-statement/) describes it.

**With your assistant.** An MCP client you already use reads your statements on your
machine, under your own model, and hands Badlen operations that are already extracted. It
can create accounts, state balances, add lines and import whole statements, deduplicated,
after a dry run that shows what would be written. It is the way for history, and it needs
an API key and Node on the machine the client runs on.
[With your assistant](/getting-data-in/with-your-assistant/) sets it up.

**From a file.** **Settings → Data → Import a file** reads a JSON file in Badlen's export
format and merges it into your account. It is meant for restoring a backup, but it accepts a
file you wrote or converted yourself just as well. It needs no key and no client, and every
row is matched against what exists before it is written, so the same file sent twice adds
nothing. [From a file](/getting-data-in/from-a-file/) describes the format.

**The REST API.** Thirteen routes under `/api/v1`, reached with a scoped API key, five of
which write: create an account, state a balance, add a line, import a batch of operations
and its dry run. The assistant uses exactly these; a script of yours can too.
[REST API](/automation/api-reference/) lists them.

**The chain.** A crypto wallet declared by its public address fetches its own balance, at
creation and every time you press **Sync**. It is the one thing that enters Badlen without
anybody typing a figure. [Crypto wallets](/your-wealth/crypto-wallet/) describes it.

Whichever way a figure came in, it is corrected the same way, from the tab that holds it:
[Fix a mistake](/first-steps/fix-a-mistake/).
