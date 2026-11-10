---
title: From a file
description: The restore button takes any file in Badlen's JSON format, a backup or one you wrote yourself, and merges it row by row without ever writing a row twice.
sidebar:
  order: 5
---

**Settings → Data → Your data → Import a file** reads a JSON file in the format
[Export your data](/settings-and-security/export-your-data/) writes, and merges it into
the account you are signed in as. It is the restore button, and also the one bulk way in
that needs neither an API key nor an MCP client: a file written by hand, or converted by a
script from whatever your bank or a spreadsheet gives you, goes in the same way.

Before anything is written, only the version, the amounts and the length of each list are
checked. The rest is written as it stands, so getting the format below right is up to you,
and the report the page prints afterwards tells you what was taken and what was not.

## When the file is refused

A refused file writes nothing, and the page says why in one sentence:

| The page says                                                  | Cause                                                                         | Fix                                                                                                     |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| _Invalid JSON file_                                            | The browser could not parse it                                                | Run it through a JSON validator: a trailing comma or an unquoted key is enough                          |
| _This file is over 25 MB_                                      | 25 MB is the limit, in the page and in the API alike                          | Split it into several files, one or a few accounts each                                                 |
| _This file is not a Badlen export_                             | No `schemaVersion` key                                                        | Add `"schemaVersion": 4` at the top level                                                               |
| _Unknown export version_                                       | A version other than `1`, `2`, `3` or `4`, or one written as a string (`"4"`) | Write the number `4`: an export today writes `4`                                                        |
| _The file carries an amount written as a JSON number at "..."_ | An amount, quantity or price written `12.34` instead of `"12.34"`             | Quote it. The message names the field, and a JSON number has already lost digits by the time it is read |
| _This file is encrypted: its passphrase is needed to read it_  | A sealed export                                                               | Type the passphrase chosen at export time                                                               |
| _Wrong passphrase, or a damaged file_                          | The passphrase does not open it                                               | There is no other way in: the passphrase is stored nowhere                                              |
| _The import stopped partway_                                   | The server failed while writing, so part of the file may already be in        | Reload the page, check, then send the same file again: the merge below makes that safe                  |

A file you write yourself is a plain one, never a sealed one.

## The file format

A file is one object. Everything but the version is optional, and a key left out means
"nothing to say", never "delete what is there". The smallest useful file is an account,
its balance and an operation:

```json
{
  "schemaVersion": 4,
  "accounts": [
    {
      "name": "Joint account",
      "type": "checking",
      "currency": "EUR",
      "manualBalances": [{ "date": "2026-09-30", "balance": "2140.18", "currency": "EUR" }],
      "transactions": [
        { "date": "2026-09-28", "amount": "-64.90", "currency": "EUR", "label": "Groceries" }
      ]
    }
  ]
}
```

An account needs a `name` and a `type`, and one without either is skipped and counted in
the report. The type is one of the eleven the application knows: `checking`, `savings`,
`cto`, `pea`, `av`, `crypto_wallet`, `crowdlending`, `real_estate`, `loan`, `object` and
`other`. The restore does not check it, and an account under any other word is created
all the same and valued as **other**, so spell it exactly.

Inside an account:

| Key              | One entry is                                                                                                            |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `manualBalances` | a balance on a day: `date`, `balance`, `currency`                                                                       |
| `transactions`   | an operation: `date`, `amount` (negative is money out), `label`, `currency`                                             |
| `holdings`       | a held line: an `asset` (its `kind`, `isin` or `ticker`, `name`) and a `quantity`                                       |
| `trades`         | a dated order: the `asset` of its line, `date`, `side` (`buy` or `sell`), `quantity`, `unitPrice`, `amount`, `currency` |

Write each key the table names. An order without its `currency`, for one, is not
recognised on a second import and is written again.

Dates are written `YYYY-MM-DD`. An operation may also carry a `fee`, a `tax`, a `note` and
a `categoryName`, which files it under the category of that name if you have one, with a
`categoryParentName` to say which when two of your categories share that name; one
with no category lands filed nowhere, and **Recategorize** on **Settings → Categories**
files it by your rules afterwards. The quickest way to see every other key, and the exact
spelling of each, is to export your own account and open the file: the plain export is
meant to be read in a text editor.

## Matched, never written twice

The restore merges. It never empties a table first, and it matches every row it reads on
a natural key, never on a database id:

| Row           | Matched on                                                   | When it is already there   |
| ------------- | ------------------------------------------------------------ | -------------------------- |
| An account    | its name and its type, then its institution if two tie       | updated with the file's    |
| A balance     | its account and its day                                      | replaced by the file's     |
| An operation  | its fingerprint: date, amount and label in lower case        | left alone                 |
| A held line   | its account, its asset (ISIN, else ticker), then its figures | updated with the file's    |
| A dated order | every one of its figures                                     | counted, not written again |
| A category    | its name and its parent                                      | left alone                 |
| A price       | its asset and its day                                        | left alone                 |

So the same file imported twice reports zeroes the second time, and a file sent again
after you corrected one figure in it changes that figure and nothing else. So you can
safely rework a converted file: import it, read the report, fix the file,
import it again.

An operation written without a fingerprint of its own gets the one the
[import route](/getting-data-in/with-your-assistant/#the-import-route) would give it,
so a month brought in from a file and later sent again by your assistant is not written
twice. The same rule has a downside inside one file: two identical operations on one day
collapse into one, and the report counts the one it dropped. To keep both, give each a
`dedupHash` of its own, any text that differs, which is what the export does for an
operation typed by hand.

Merging also means a file never removes anything. A row the file leaves out stays in
your account, and an operation can only be deleted in one place: its own tab. Once
deleted, it stays deleted: a file that names it again skips it and says so in the report.

:::danger[Restore one file, not two that overlap]
Two different files describing the same account merge rather than replace each other.
Accounts and operations line up on their keys, but a balance the second file states for a
day overwrites the first one's, and you are left reading a mix of both.
:::

## Reading the report

After a restore the page prints one line of counts (accounts, balances, operations, lots
and the rest), then, when something was left out, how many items were not restored and a
list giving the reason for each. The reasons a hand-written file meets most often:

| The list says                                                                     | Why, and the fix                                                                                             |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| _An account with no name or no type_                                              | Give the account both keys                                                                                   |
| _Deleted by the user: a tombstone on this account still carries this fingerprint_ | You deleted that operation earlier, and a restore never brings it back. Type it again by hand if you want it |
| _The file names the same operation twice_                                         | Two operations with the same date, amount and label: give each its own `dedupHash`, as described above       |
| _A row dated outside the accepted window_                                         | A balance, a net-worth point or a quote dated before 1900 or after tomorrow: correct its date in the file    |

A count of zero on a second import is not a failure: those rows were already there.

## When it is a backup

Putting back an export after something went wrong, or resuming a restore that was cut
off halfway, is the operator's side of this button:
[Restoring an export](/administration/restore/).
