---
title: Open registration
description: The switch that decides whether a visitor can open an account on your instance, where it is stored, and why the tab holding it may not be there.
---

**Settings → Administration → Open registration.** While it is on, any visitor reaching the
instance can open an account of their own. Turn it off once everyone who should have an account
has one: on a household instance, after the second or third sign-up.

The switch applies at once. A closed instance answers `403 Registration is closed` to a sign-up,
and the login screen stops offering the link; sessions already open are untouched.

## Default in `.env`, override in the database

:::caution
Once the switch has been moved on the screen, `.env` no longer counts: closing sign-ups there
and restarting changes nothing. Close them from the screen, or check the screen after editing
the file.
:::

`REGISTRATION_ENABLED` in `.env` is only the **default**, read while the switch has never been
moved. The first move stores the choice in the database under the key `registration_enabled`, and
from then on that value wins, through restarts, rebuilds and updates.

## Why the tab may not be there

The Administration tab is shown only to an account whose role is `admin`. A reader without that
role sees nine tabs instead of ten and no switch anywhere, which is intended.

The address exists for everyone, but `/reglages/administration` on an account that is not an
administrator redirects to the landing tab rather than showing an empty page with no way out. So
from the browser, "I cannot find the setting" and "I am not an administrator on this instance"
look the same.

The role goes to whoever created the instance's first account, as
[First start](/install/first-start/) explains.
