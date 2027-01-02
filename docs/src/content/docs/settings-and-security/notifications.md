---
title: Notifications
description: Have Badlen write to you on your own ntfy server, a webhook or your email when something needs you, with amounts left out unless you ask for them.
sidebar:
  order: 6
---

**Settings → Notifications.** Badlen runs without a screen open, so it can tell you what needs
you instead of waiting for you to look. It writes to a service you run or to your own mailbox,
never to a service of ours. Nothing is sent until you switch **Send notifications** on.

## Channels

Pick one channel per account:

- **ntfy.** The address of your topic, server included, such as `http://ntfy.home.lan/badlen`.
  Badlen publishes to it with no login, so a topic protected by a password is not supported yet.
- **Webhook.** Any address that accepts a JSON `POST`, Home Assistant or Gotify for example. The
  body is Badlen's own and carries `source` (always `badlen`), `event`, `title`, `message` and
  `at`, the date and time of sending. A service that expects a fixed shape, such as Discord,
  refuses it.
- **Email.** The message goes to the email address of the account, through the instance's mail
  server. Without one, the test says so; an administrator sets it up in
  [Administration](/install/configuration/#the-mail-server).

The address must be a full `http` or `https` address with no username or password in it. The
instance's own network is open to it, since that is where an ntfy server usually lives, but the
link-local range that cloud hosts answer metadata on (`169.254.0.0/16`) is refused, and so is a
redirect to anywhere else.

## Try it

**Send a test** sends one message through what is on screen, saved or not. If the service
refuses it, the screen says what the service answered, such as `401`; if it does not answer, the
screen says so. A message that arrives proves the channel works.

## Amounts are off by default

A message is read by a third-party service and shown on a locked screen. With **Write amounts in
the messages** off, a message says what happens and carries no figure: "Checking account below
your threshold on 5 August". Switch it on and the same message gives the amounts.

## The six events

Each has its own switch. The first four are on for a new account.

| Event                                | When it is sent                                                                                                                      |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| A bank access is about to end        | 14 days before the consent ends, then on the day itself.                                                                             |
| A bank reading failed                | Once a day per bank, with the reason: bank busy, key refused or bank unreachable.                                                    |
| The checking account will fall below | When [the projection of the next 30 days](/planning/budget/) goes under the threshold.                                               |
| A recurring expense changes price    | The first morning the new charged amount is seen, within 7 days of the charge.                                                       |
| An expense goes over an amount (off) | For operations imported or entered since the day before that go over the amount. One dated more than 7 days back is never announced. |
| The month in review (off)            | In the first days of the month: income, spending and savings rate of the month before.                                               |

The two thresholds are in euros, 500 and 300 to begin with, and appear when their event is on.

Badlen looks once a day, at 7:00 server time, and sends each message once: the low balance is
announced once for as long as the projection stays under the threshold, and again only after it
has come back above, and a message the service refused is tried again
the next morning. Turning notifications on starts the watch for large expenses from that
moment, so the operations a first bank reading brings in are not announced.

## Stored settings

The settings, and the list of what was already sent, live in your account's preferences. They
are read only through this screen: they are not part of the preferences every page loads, they
are left out of an [export](/settings-and-security/export-your-data/), and a restore keeps the
ones already on the account. The demonstration account cannot send notifications.
