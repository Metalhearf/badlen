/**
 * The password policy, in one place: the API's `dto.ts` and every screen read these.
 *
 * The minimum is 12, the CNIL's figure (deliberation 2022-100) and ANSSI-PG-078's 80-bit
 * equivalent. NIST SP 800-63B-4 and OWASP ask for 15 without MFA, and two-factor is
 * optional here. 12 is bought with the strength check
 * (`apps/api/src/auth/password-strength.ts`), not a composition rule.
 *
 * The maximum is 200 to bound the cost of one argon2id attempt, which an unauthenticated
 * caller can trigger; argon2id does not truncate.
 *
 * Deliberately absent, all three on NIST's SHALL NOT list: composition rules, expiry,
 * security questions.
 */
/**
 * How long a password has to be, in Unicode code points. Only where a password is chosen:
 * on sign-in it would lock out accounts created under an older rule.
 */
export const PASSWORD_MIN_LENGTH = 12;

/** How long a password may be, counted the same way. Applied wherever one is read. */
export const PASSWORD_MAX_LENGTH = 200;

/**
 * The length of a password as the policy counts it: code points, as NIST asks. For the
 * browser; validator.js already counts this way on the server. Not grapheme clusters,
 * which depend on the runtime's Unicode tables.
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
 * The pieces of a password a stranger would try first: the reader's identity, the
 * product's name, the year. A warning only, on every keystroke, separate from the API's
 * zxcvbn check. Literal, so what it quotes back is what was typed; fragments under three
 * characters are dropped. Longest first: the caller shows one.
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
