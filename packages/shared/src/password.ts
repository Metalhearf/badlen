/**
 * The password policy, in one place, because it is said in four screens and enforced in
 * seven routes: `dto.ts` and the three components read these constants rather than
 * repeating the figures.
 *
 * The minimum is 12, the CNIL's figure (deliberation 2022-100) and ANSSI-PG-078's
 * 80-bit equivalent. NIST SP 800-63B-4 and OWASP ask for 15 without MFA, and two-factor
 * is optional here, so 15 is the reading to reopen if anybody wants it back. 12 is
 * bought with the strength check rather than with a composition rule:
 * `apps/api/src/auth/password-strength.ts` is what stands between 12 characters and
 * "motdepasse12".
 *
 * The maximum is 200 so that the cost of one attempt is bounded: every sign-in spends
 * argon2id on whatever it is handed, and an unauthenticated caller reaches that route.
 * It is not a hash limit; argon2id, unlike bcrypt, does not truncate.
 *
 * Deliberately absent, all three on NIST's SHALL NOT list: composition rules, expiry,
 * security questions. This note is what keeps them from being added back.
 */
/**
 * How long a password has to be before it is accepted, counted in Unicode code points.
 *
 * Applied only where a password is chosen: sign-up, the change card, the reset form.
 * Sign-in must never carry it, or accounts created under an older rule would be locked
 * out of an application whose stored hash is still perfectly good.
 */
export const PASSWORD_MIN_LENGTH = 12;

/** How long a password may be, counted the same way. Applied wherever one is read. */
export const PASSWORD_MAX_LENGTH = 200;

/**
 * The length of a password as the policy counts it: code points, not UTF-16 units, as
 * NIST asks. This exists for the browser, whose pre-check is hand-written; validator.js
 * already subtracts surrogate pairs on the server side.
 *
 * Grapheme clusters were rejected: `Intl.Segmenter` would make the count depend on the
 * runtime's Unicode tables, so browser and server could measure the same password
 * differently.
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
 * The pieces of a password a stranger would try first because they are written on the
 * page: the reader's identity, the product's name, the year. Nothing refuses a password
 * for holding them; this only warns, next to the field, while there is still time.
 *
 * It is not the strength check and is not meant to agree with it: zxcvbn runs in the API,
 * this runs on every keystroke, and it is deliberately literal so that what it quotes
 * back is a substring of what the reader actually typed, in their own casing. Fragments
 * under three characters are dropped, or a two-letter username would make the note
 * permanent noise. Longest first: the caller shows one.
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
