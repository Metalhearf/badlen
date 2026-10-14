<!-- Keep this short. Delete anything that does not apply. -->

## What this changes

<!-- One or two sentences, and the issue it closes if there is one (Closes #123). -->

## Why

<!-- The problem being solved, or the behaviour you expected and did not get. -->

## How it was verified

<!-- The gate, and anything you checked by hand or in a screenshot. -->

- [ ] `pnpm check` (format, lint, typecheck, test, build, knip -- the same list CI runs)

## Checklist

- [ ] Code, comments and documentation are in English (the user interface stays French and English).
- [ ] New user-facing strings exist in both `locales/fr` and `locales/en`.
- [ ] A schema change ships its generated migration under `apps/api/prisma/migrations`.
- [ ] No personal data, no real account numbers and no secrets in the diff.
