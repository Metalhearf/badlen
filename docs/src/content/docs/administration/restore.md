---
title: Restoring an export
description: Putting a JSON export back into an account, and picking up a restore that was interrupted halfway.
---

**Settings → Data → Your data → Import a file.** The restore merges into the account you are
signed in as. It never creates an account and never changes who you are, so on a fresh instance you
sign up first, with any email and password you like, and restore into that.

For the operator's copy of the whole database, read [Reloading a dump](/administration/reload-dump/)
instead.

Plain and passphrase-sealed files go in through the same button. A sealed file is recognised on
sight and asks for its passphrase before anything is written. A wrong passphrase is refused with
nothing restored, because the file authenticates itself before a single byte of it is read back.

Once it is done, the page says which kind of file it received, gives one count per table, and
lists under it every item the restore declined to write, with the reason. Read that list: it is
where an incomplete restore shows up.

Restoring the same file twice changes nothing: every row is matched on a natural key before it is
written, so a second restore reports zeroes. [From a file](/getting-data-in/from-a-file/) gives
the key of each table and what merging means, including for a file you wrote yourself.

## If a restore is interrupted

**Import the same file again.** That is the whole recovery.

A restore is **not atomic**: it writes table after table rather than inside one database
transaction. A browser closed halfway, a container restarted or a connection cut leaves the account
with some tables back and some not. At best the page says `The import stopped partway. Some of it
may already be applied: reload the page to see the real state before trying again.`, and nothing
says which tables landed.

A second import of the same file fills the gap for the same reason it reports zeroes on a complete
restore: rows are matched on a natural key, never on a database id, so rows that landed the first
time are skipped and the others are written. There is no separate recovery mode to get wrong. The
counts the second run shows are what the interrupted run had not yet written.

:::danger
Do not restore a **different** file in the hope of filling the gap. The two would merge rather than
replace, and you would be reading a mix of two backups.
:::

## API keys and the second factor

An export holds no API access key and no second factor, so neither comes back. Issue new keys, and
enrol your authenticator app again: the old entry still shows codes, but nothing checks them any
more.

The letter to your family comes back, but not its [relay](/settings-and-security/hand-over/):
a file must not send a letter on by itself, so the relay is set up again under Settings →
Hand-over, with your password and a fresh confirmation from your relative.

Provider keys come back only from a sealed file. They are re-encrypted under the
`SECRET_ENCRYPTION_KEY` of the instance doing the restoring, which is why a sealed backup opens on
a machine that never saw the old key.
