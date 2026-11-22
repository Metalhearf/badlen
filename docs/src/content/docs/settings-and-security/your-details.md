---
title: Your details
description: The username and email the account signs in with, and the optional questionnaire that personalises the safety cushion and the debt ratio.
sidebar:
  order: 1
---

**Settings** opens on two cards about who you are. The first is the account itself; the second
is a questionnaire the rest of the application reads.

## Badlen account

Your **username** and your **email**, each editable in place, saved together. The username is
what you type to sign in, and it is also what the account deletion asks you to spell out, so a
rename changes both.

Both have to be free on the instance. A name or an address another account already uses is
refused, and nothing is saved.

Above them, the card shows the round badge that stands for you at the right of the top bar. By
default it holds your initial; you can pick one of 24 icons instead, and one of seven colours of
the theme: its four accents, which draw the icon, or three colours of its charts, which tint the
badge under it. The badge changes as you choose, and the choice is saved with the rest of
the card, travels in your exports and comes back with a restore.

The email is where a password reset link goes, so changing it is guarded like the password: the
card asks for your **current password** as soon as the address differs, and for a code from your
authenticator when two-factor authentication is on. The new address then receives a link, valid
for an hour, and the account keeps the old one until that link is opened; meanwhile the card says
the change is waiting for confirmation, beside a **Cancel this change** button. On an instance with
no mail server, the link is written to the server log instead, where the person with server access
can read it, like a reset link.

A change still waiting also ends when the password changes, when it is reset, when you sign out
one device or all the others, when you turn two-factor authentication on and when you draw new
recovery codes: someone who asked for it with your password loses it along with their session.
Once the new address is confirmed, the old one receives a message saying so.

The address is also where the [relay](/settings-and-security/hand-over/) writes to you, when you set one up, and where a run of [wrong two-factor codes](/settings-and-security/security/#two-factor-authentication) is reported. Badlen sends it nothing else.

## My situation

Nine optional fields, none of which Badlen needs to work:

- First name and last name; the first name, when given, takes the username's place at the
  right of the top bar
- Date of birth, which is shown back as an age
- Employment status, among permanent contract, fixed-term contract, temp work,
  self-employed, unemployed, retired and other
- Net monthly salary
- Fixed monthly expenses, loan repayments excluded
- Withholding tax rate, as a percentage
- Dependents
- Retirement age, which dates your retirement on [Journey](/planning/journey/);
  left empty, the legal age of your generation is used where Badlen knows it

They are saved to your account rather than to the browser, so they follow you across devices.
Nothing in them leaves your instance.

## The figures it feeds

The foot of the card names the two figures these fields personalise, each with a link to its screen:

- The **safety cushion**: the number of months its form suggests rises with your employment
  status, your dependents, your age and a main home among your properties, and what a month costs
  starts from your fixed expenses plus your loan repayments. It shows on the Overview and on Goals;
  [Your safety net](/first-steps/your-safety-net/) explains how to set it.
- The **debt ratio**: your loan repayments against your salary, a tile of the Overview once a loan
  carries a schedule.

Your date of birth and retirement age also date your life on [Journey](/planning/journey/). The
risk profile tile of the Overview reads nothing here, only the weight of each asset class in your
wealth, and neither does the Advice page.

When a field is left empty, the figure that depends on it is not shown rather than guessed.

## Saving

The card keeps a draft as you type and shows **Unsaved changes** until you press Save. If you
leave the page with unsaved changes, the browser asks you to confirm first.
