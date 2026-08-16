/**
 * The password policy, in one place, because it is said in four and enforced in seven.
 *
 * Sign-up, the change card and the reset form each draw a field, each pre-check it in
 * the browser, and each state the rule to the reader; the API refuses the same three
 * bodies plus the four that only carry a password as proof. Before this file the two
 * bounds were literals repeated across `dto.ts` and three components, and one of the
 * copies had already drifted: the settings label read "Nouveau (10 car. min)" while
 * nothing outside that string knew the figure. A rule the reader is told and a rule the
 * server applies have to be the same rule, so both now read these constants.
 *
 * ## The minimum: 12
 *
 * It was 15 until 2026-08-17, on the reading below, and the maintainer lowered it to 12
 * that day. Both figures are defensible and the sources say so themselves, which is why
 * the old reading is kept rather than deleted: it is the argument that has to be
 * reopened if anybody wants 15 back.
 *
 * NIST SP 800-63B-4 (26 August 2025, §3.1.1.1) draws the line at the second factor:
 * "verifiers SHALL require passwords that are used as a single-factor authentication
 * mechanism to be a minimum of 15 characters in length", and allows eight only when the
 * password is one leg of an MFA pair. Two-factor is optional here and off by default, so
 * a badlen password is a single factor for most accounts, and 15 is the figure that
 * reading arrives at. OWASP's Authentication Cheat Sheet says the same thing from the
 * other side: under 15 characters is weak without MFA.
 *
 * The French sources arrive at a lower number by a different road. ANSSI-PG-078
 * (8 October 2021) and CNIL deliberation 2022-100 (21 July 2022) set a floor of 80 bits
 * of entropy rather than a character count, and list the equivalent policies: 12
 * characters with four character classes, 14 characters with three, or a passphrase of
 * seven words. 12 is the CNIL's own figure, and this application does not buy it with a
 * composition rule, which it refuses to impose (see below): it buys it with the strength
 * check, which is the part of the policy that reads the password rather than measuring
 * it. `apps/api/src/auth/password-strength.ts` refuses a guessable password on the same
 * three routes this minimum applies to, whatever its length, and that is what stands
 * between 12 characters and "motdepasse12".
 *
 * What no length does is make a password good: "motdepasse1234!" is fifteen characters
 * and worthless, and was refused under the old minimum by the same check that refuses it
 * now. Length is the only thing a bound can check, so it was never the only check: NIST
 * makes a comparison against known and guessable secrets a SHALL, and that file answers
 * it with a score rather than with a blocklist. It says why, and what each of its
 * settings was measured against.
 *
 * ## The maximum: 200
 *
 * Not generosity withheld. A ceiling exists so that the cost of one attempt is bounded,
 * since every sign-in spends argon2id on whatever it is handed: measured on this
 * repository, hashing 200 characters takes ~300 ms and hashing 25 MB — the body-parser
 * limit, and therefore the real ceiling when a field has none — takes ~700 ms, on a
 * route an unauthenticated caller reaches.
 *
 * What the ceiling is emphatically not here is a hash limit. bcrypt truncates at 72
 * bytes, which is why so many products cap there and why OWASP's storage sheet tells
 * bcrypt users to enforce 72; argon2id, which this application uses, does not truncate,
 * and `password-policy.test.ts` proves it by refusing to let two 300-character strings
 * that differ at position 250 verify against each other. Nothing typed here is
 * decorative.
 *
 * 200 is chosen against the CNIL, which is the most explicit of the four on the upper
 * bound: the field "should not in principle" accept less than 50 characters, and a few
 * hundred is the right order so that passphrases fit and denial of service does not.
 * NIST and OWASP both ask for at least 64. 200 clears all three.
 *
 * ## What is deliberately absent
 *
 * No composition rule. NIST: verifiers "SHALL NOT impose other composition rules (e.g.,
 * requiring mixtures of different character types)"; OWASP: "There should be no password
 * composition rules limiting the type of characters permitted." Every printable
 * character, every letter with an accent, spaces, emoji and any other Unicode are
 * accepted as typed, and nothing is trimmed.
 *
 * No expiry. NIST: verifiers "SHALL NOT require subscribers to change passwords
 * periodically"; ANSSI dropped the practice in 2021 and the CNIL followed in 2022. This
 * application has never had one, and this note is here so that nobody adds it back.
 *
 * No security questions. NIST: verifiers "SHALL NOT prompt subscribers to use
 * knowledge-based authentication ... or security questions". Recovery here is a mailed
 * token, which is the shape that replaces them.
 */

/**
 * How long a password has to be before it is accepted, counted in Unicode code points.
 *
 * Applied only where a password is chosen: sign-up, the change card, the reset form.
 * Sign-in must never carry it, or the accounts created under the older ten- and
 * fifteen-character rules — and the four-character demo account — would be locked out of
 * an application whose stored hash is still perfectly good.
 */
export const PASSWORD_MIN_LENGTH = 12;

/** How long a password may be, counted the same way. Applied wherever one is read. */
export const PASSWORD_MAX_LENGTH = 200;

/**
 * The length of a password as the policy counts it: code points, not UTF-16 units.
 *
 * NIST is explicit that "each Unicode code point SHALL be counted as a single character
 * when evaluating password length", and JavaScript's `.length` does not do that: every
 * character outside the Basic Multilingual Plane weighs two. Eight emoji measure sixteen
 * under `.length`, so a browser pre-check written with it lets through a password four
 * short of the minimum and then watches the server refuse it — the field says nothing,
 * the button lights up, and the refusal arrives from somewhere else.
 *
 * The server side needs no help here and gets none: `@MinLength` and `@MaxLength` go
 * through validator.js, which subtracts surrogate pairs before comparing and so already
 * counts what NIST asks for. `password-policy.test.ts` pins that down, because it is a
 * property of a dependency and nothing else would notice it changing. This function
 * exists for the browser, where the pre-check is hand-written and was counting wrong.
 *
 * Iterating a string yields code points, which is exactly the unit asked for. Grapheme
 * clusters were the alternative and were rejected: a flag emoji is one thing a reader
 * sees and two code points, and `Intl.Segmenter` would have made the count depend on
 * the runtime's Unicode tables, so the same password could be measured differently by
 * the browser and by the server.
 */
export function passwordLength(password: string): number {
  return [...password].length;
}

/** Who the reader is, as far as a screen where a password is chosen knows. */
export interface PasswordOwner {
  email?: string | null;
  username?: string | null;
  firstName?: string | null;
  lastName?: string | null;
}

/**
 * The pieces of a password that a stranger would try first because they are written on
 * the page: the reader's own identity, the product's name, the year.
 *
 * Until 2026-08-17 these were a refusal. The strength check scored the password against
 * this context and turned it down, so "ada" inside `ada`'s password was a wall. The
 * maintainer removed the wall that day and said why: the reader is responsible for their own
 * password, and a product that refuses what a person has decided to type is arguing with
 * them. What it kept is the other half of that sentence — a password holding the
 * reader's username is still a bad password, and the product has no reason to pretend
 * otherwise. So this says so, next to the field, while there is still time to change it,
 * and nothing anywhere acts on it.
 *
 * It lives here rather than in the strength check because it is the browser that has to
 * say it. zxcvbn is 800 kB of dictionaries and runs in the API; this is a containment
 * test over four short strings and runs on every keystroke. The two are not the same
 * check and are not meant to agree: this one is deliberately literal, so that what it
 * quotes back to the reader is a substring of what they actually typed.
 *
 * Comparison is case-insensitive and accent-sensitive: `Ada` in `AdaLovelace2026!` is the
 * username, and telling the reader their password contains "ada" when they typed "Ada"
 * would have them searching for text that is not there — so the fragment returned is the
 * reader's own casing, cut out of the password. Fragments under three characters are
 * dropped: a username of two letters appears in half of everything and would make the
 * note permanent noise.
 *
 * Longest first, because the caller shows one and the longest is the one doing the most
 * damage.
 */
export function passwordEchoes(
  password: string,
  owner: PasswordOwner = {},
  now = new Date(),
): string[] {
  if (!password) return [];
  const year = now.getFullYear();
  const email = owner.email ?? '';
  const candidates = [
    owner.username,
    owner.firstName,
    owner.lastName,
    email,
    ...email.split(/[@.]/),
    'badlen',
    String(year),
    String(year + 1),
    String(year - 1),
  ];

  const haystack = password.toLowerCase();
  const found = new Map<string, string>();
  for (const candidate of candidates) {
    if (typeof candidate !== 'string' || candidate.length < 3) continue;
    const at = haystack.indexOf(candidate.toLowerCase());
    if (at === -1) continue;
    const asTyped = password.slice(at, at + candidate.length);
    found.set(asTyped.toLowerCase(), asTyped);
  }
  return [...found.values()].sort((a, b) => b.length - a.length);
}
