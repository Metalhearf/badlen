import { createGuardrails, generateSecret, generateURI, verifySync } from 'otplib';
import * as QRCode from 'qrcode';

// Issuer shown in authenticator apps (Google Authenticator, Aegis, etc.).
const ISSUER = 'Badlen';

// One step (30s) of clock drift on each side. otplib counts this tolerance in seconds,
// so a `1` here would be one second of drift rather than one step of it.
const DRIFT_TOLERANCE_SECONDS = 30;

// otplib refuses secrets shorter than RFC 4226's recommended 128 bits, and accounts
// enrolled under an older release hold 80-bit ones, which the default guardrail would
// lock out of their own authenticator. This only widens what verification accepts:
// `generateSecret` below mints 160-bit secrets.
const LEGACY_SECRET_GUARDRAILS = createGuardrails({ MIN_SECRET_BYTES: 10 });

/** Generate a fresh base32 TOTP secret. */
export function generateTotpSecret(): string {
  return generateSecret();
}

/**
 * Build the otpauth:// URI used to seed an authenticator app. It omits any parameter
 * equal to the default, which the Key URI format defines and every authenticator applies.
 */
export function buildOtpauthUrl(username: string, secret: string): string {
  return generateURI({ issuer: ISSUER, label: username, secret });
}

/** The outcome of a check: whether the code was accepted, and the time step it belongs to. */
export interface TotpCheck {
  valid: boolean;
  /** The step the matched code was generated for; the watermark to store against replay. */
  timeStep: number;
}

/**
 * Verify a 6-digit code and, optionally, refuse any code already spent. Never throws.
 *
 * A bare verification keeps accepting a code for the whole window it is shown in, so one
 * read over a shoulder can be replayed. `afterStep` closes that: otplib rejects any code
 * whose step is at or below it, and the `timeStep` it returns is the watermark the caller
 * stores. Pass null when none exists yet.
 */
export function checkTotpCode(secret: string, code: string, afterStep?: number | null): TotpCheck {
  try {
    // otplib returns `timeStep` at runtime, but the exported `VerifyResult` type omits
    // it, so it is read through a narrow shape rather than off the union.
    const res = verifySync({
      secret,
      token: code,
      epochTolerance: DRIFT_TOLERANCE_SECONDS,
      guardrails: LEGACY_SECRET_GUARDRAILS,
      ...(afterStep != null ? { afterTimeStep: afterStep } : {}),
    }) as { valid: boolean; timeStep?: number };
    if (!res.valid) return { valid: false, timeStep: 0 };
    return { valid: true, timeStep: res.timeStep ?? 0 };
  } catch {
    return { valid: false, timeStep: 0 };
  }
}

/** Verify a 6-digit code against a secret, without replay protection. Never throws. */
export function verifyTotpCode(secret: string, code: string): boolean {
  return checkTotpCode(secret, code).valid;
}

/** Render an otpauth URI as a PNG data URL so the web can show a QR without extra deps. */
export function otpauthQrDataUrl(otpauthUrl: string): Promise<string> {
  return QRCode.toDataURL(otpauthUrl, { margin: 1, width: 224 });
}
