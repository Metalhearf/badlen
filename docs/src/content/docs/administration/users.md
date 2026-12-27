---
title: Managing users
description: The administration tab lists every account on the instance, what each one holds, who administers it, and the two deletions it refuses.
---

**Settings → Administration**, the **Users** card. The tab is shown only to an account whose role
is `admin`; [Open registration](/administration/registration/) says where that role comes from and
why the tab may not be there at all. The same tab holds the registration switch, the bank
connection switch, the [mail server](/install/configuration/#the-mail-server) and
[Prices and sources](/administration/prices-and-sources/).

## One row per account

Oldest first:

| Column       | Contents                                                                |
| ------------ | ----------------------------------------------------------------------- |
| User         | the username, the full name and the email, with `(you)` on your own row |
| Role         | `Admin` or `User`                                                       |
| Security     | `2FA on` or `2FA off`, as a checked or a struck-through shield          |
| Created      | the day the account was opened                                          |
| Last sign-in | the newest session's date, and how many sessions are still live         |
| API keys     | how many of its keys have not been revoked                              |
| Accounts     | how many wealth accounts it owns                                        |
| Operations   | how many operations across those accounts                               |

The session count is live sessions, not sign-ins ever made: a session counts while its refresh
token is neither revoked nor expired. An account that has never signed in reads `Never`.

Nothing on this tab turns off someone else's second factor. A reader locked out by a lost phone
gets back in with a recovery code or, without one, through the database command that
[A lost phone](/settings-and-security/security/) gives the person running the server.

## Naming an administrator

Under the role of every other account there is one action: **Make admin** on an ordinary user,
**Remove admin** on an administrator. Each asks you to confirm, names the username, and asks for your password, plus your
second-factor code when you have one on. An
administrator can do everything you can on this tab, including take the role away from you.

Two changes are refused:

- **Your own role.** `You cannot change your own role.` Have another administrator do it.
- **The last administrator.** `The last administrator cannot be made an ordinary user.`

To leave as an administrator, name somebody else first, then delete your own account from
Settings → Data.

## Deleting an account

The bin at the end of a row asks you to confirm, names the username, asks for your password (and
your second-factor code when you have one on), and deletes that account with
everything it owns. There is no undo, and nothing is exported on the way out: if the data matters,
take an export from that reader's own session first.

Two deletions are refused outright:

- **Your own.** `You cannot delete your own account here.` Delete your own from Settings → Data,
  which asks for your password.
- **The last administrator.** `The last administrator cannot be deleted.`

## The automatic promotion at start

On every start the application counts the administrators. When there are none, it promotes the
oldest account on the instance and says so in `docker compose logs app`:

```
Promoted "<username>" to admin (no admin existed)
```

That is how a single-reader install older than this screen ends up with one. When the database is
not up yet, the check is skipped rather than fatal, and runs again at the next start.

## The routes behind the tab

| Route                            | What it does                                                               |
| -------------------------------- | -------------------------------------------------------------------------- |
| `GET /api/admin/users`           | the table above                                                            |
| `PUT /api/admin/users/:id/role`  | `{ "role": "admin" }` or `"user"`, with the refusals above                 |
| `DELETE /api/admin/users/:id`    | one deletion, with the two refusals                                        |
| `GET /api/admin/settings`        | the registration and bank connection switches, and the mail server's state |
| `PUT /api/admin/settings`        | moves whichever switch was sent                                            |
| `PUT /api/admin/smtp`            | saves the mail server; refused while `SMTP_HOST` is set                    |
| `DELETE /api/admin/smtp`         | drops the saved mail server; refused while `SMTP_HOST` is set              |
| `POST /api/admin/smtp/test`      | **Send a trial**, to your own address                                      |
| `GET /api/admin/quotes`          | the [Prices and sources](/administration/prices-and-sources/) table        |
| `POST /api/admin/quotes/refresh` | **Fetch again** on one security                                            |
| `PUT /api/admin/quotes/symbol`   | the symbol **Correct** saves, or none                                      |
| `POST /api/admin/quotes/price`   | a price typed under **Correct**                                            |

All of them answer `403 Administrators only` to any other account, whatever the session carries.
