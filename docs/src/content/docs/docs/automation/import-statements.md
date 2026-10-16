---
title: Import statements
description: The one route a batch of operations arrives by, the shape it has to be in, and how Badlen decides a line is already there.
sidebar:
  order: 3
---

A whole statement enters Badlen through one route, `POST /api/v1/import`, reached with an
API key carrying `transactions:write`. That is the entire surface. There is no CSV parser,
no OFX or QIF reader, no bank connection, and no screen that takes a statement file: the
web app's only operation form writes a single line at a time.

In practice the route is driven by the [MCP server](/docs/automation/mcp-server/), where your
own MCP client does the reading and the extracting. Driving it from a script of your own is
the same route and the same key.

:::note
**Settings → Data** also says _Import_, and it is a different thing: that one restores a
JSON export of your whole account over `POST /api/data/import`. See
[Taking backups](/docs/administration/backups/).
:::

## The shape of a line

The route takes no raw file. It takes an account id and an array of normalised lines, and
turning a broker file into them is the caller's work.

| Field      | Required | Shape                                                  |
| ---------- | -------- | ------------------------------------------------------ |
| `date`     | yes      | `YYYY-MM-DD`, a day the calendar has, 1900 to tomorrow |
| `amount`   | yes      | Signed decimal string; negative is money out           |
| `label`    | yes      | Non-empty text                                         |
| `currency` | no       | Three letters; `EUR` when absent                       |
| `fee`      | no       | Non-negative decimal string                            |
| `tax`      | no       | Non-negative decimal string                            |

Money travels as a decimal string, never as a JSON number: a number is a double by the time
the API reads it, and a quantity loses its last digits on the way in. A body that sends one
is refused, and so is a figure past what a money column holds.

A batch is taken whole or not at all. One line the schema turns down refuses the batch, and
the refusal names the line by its rank in what you sent and says what is wrong with the
value. Nothing was written, so the lines can be corrected and the same batch sent again.

The schema also accepts `type` and `counterparty`, but the import does not write them onto
the line. It takes no category either, and needs none: filing an operation is the
application's own work, over every operation however it arrived, so the import files each
line as it writes it, by your own rules first and the built-in keywords after. The answer
says how many lines that filed, in `categorized`; a line no rule recognises is left filed
nowhere, which is the honest answer rather than a guess.

Operations imported before this existed are caught up by **Recategorize** on
**Settings → Categories**, which reads what is filed nowhere and never rewrites an
operation that already carries a category.

## Duplicates

Each line gets a fingerprint built from its date, its amount and its label folded to lower
case. A line whose fingerprint the account already holds is skipped, which is what makes
re-sending the same statement safe.

Two identical operations on one day (two card payments of the same amount to the same
merchant) are not a duplicate of each other. They are ranked apart within the batch, so
both land. That ranking is the batch's alone, which has one consequence worth knowing:

:::caution[Send a statement as one batch]
The rank depends on the batch and never on what is stored. Two identical lines sent as two
one-line batches look like the same operation twice, and only one is written. Sent
together, both are.
:::

An operation you deleted after an earlier import is remembered. Badlen keeps a gravestone
for the fingerprint, and the same line in a later import of the same statement is not
written back.

## The dry run

`POST /api/v1/import/reconcile` takes exactly the same body and writes nothing. It answers
with the split of the batch (how many lines are new, how many are already there, how many
are buried), plus its date range, the inflow and outflow totals, how many operations the
account already holds and up to what date, and the lines that match an existing date and
amount under a different label. It also returns the questions worth putting to you before
committing.

Both calls count through the same function and the import answers with the same figures,
so what the dry run announces is what the write does.
