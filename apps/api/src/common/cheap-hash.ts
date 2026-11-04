import * as argon2 from 'argon2';

/**
 * A password fixture at a fraction of the default cost. argon2 reads its parameters back
 * from the hash, so the service under test verifies it unchanged, in milliseconds rather
 * than the 200 a default verify costs a loaded machine. Test-only, like fake-prisma.ts.
 */
export function cheapHash(password: string): Promise<string> {
  return argon2.hash(password, { type: argon2.argon2id, memoryCost: 1024, timeCost: 1 });
}
