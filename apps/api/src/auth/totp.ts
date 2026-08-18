import { createGuardrails, generateSecret, generateURI, verifySync } from 'otplib';
import * as QRCode from 'qrcode';

// Issuer shown in authenticator apps (Google Authenticator, Aegis, etc.).
const ISSUER = 'Badlen';

// Allow one step (30s) of clock drift on each side when verifying a code.
// otplib 13 counts tolerance in seconds where 12 counted it in steps, so a `1`
// here would be one second of drift rather than one step of it.
const DRIFT_TOLERANCE_SECONDS = 30;

// otplib 13 refuses secrets shorter than RFC 4226's recommended 128 bits. The
// secrets otplib 12 minted are 16 base32 characters, which is 80 bits, so every
// account that turned 2FA on before this upgrade would be locked out of its own
// authenticator by the default guardrail. Verification therefore accepts down to
// 10 bytes. This only widens what is accepted: `generateSecret` below mints
// 160-bit secrets, so nothing new is ever created at the old size.
const LEGACY_SECRET_GUARDRAILS = createGuardrails({ MIN_SECRET_BYTES: 10 });

/** Generate a fresh base32 TOTP secret. */
export function generateTotpSecret(): string {
  return generateSecret();
}

/**
 * Build the otpauth:// URI used to seed an authenticator app.
 *
 * otplib 12 spelled `algorithm=SHA1&digits=6&period=30` out; 13 omits any
 * parameter that equals the default and emits the rest, so the shorter URI it
 * produces provisions the identical thing. Those three values are the defaults
 * the Key URI format defines and every authenticator app applies.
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
 * A TOTP code is one-time by contract, yet a bare verification keeps accepting it for the
 * whole window it is shown in, so a code seen over a shoulder or captured by a proxy can be
 * replayed. `afterStep` closes that: otplib rejects any code whose step is at or below it
 * (`timeStep <= afterTimeStep`), and the `timeStep` it returns is the step the accepted
 * code belongs to, which the caller stores so the next check refuses that code and every
 * older one. Pass `null`/`undefined` when no watermark exists yet (a freshly enabled
 * account has spent nothing).
 */
export function checkTotpCode(secret: string, code: string, afterStep?: number | null): TotpCheck {
  try {
    // otplib returns `timeStep` on an accepted result at runtime (it is what
    // `afterTimeStep` compares against), but the exported `VerifyResult` type omits it, so
    // the field is read through a narrow shape rather than off the union.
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
