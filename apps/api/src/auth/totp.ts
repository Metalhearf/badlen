import { createGuardrails, generateSecret, generateURI, verifySync } from 'otplib';
import * as QRCode from 'qrcode';

const ISSUER = 'Badlen';

// One 30 s step of drift each side; otplib counts this tolerance in seconds.
const DRIFT_TOLERANCE_SECONDS = 30;

// Accounts enrolled under an older release hold 80-bit secrets, below otplib's default
// 128-bit guardrail. Verification only; `generateSecret` mints 160-bit secrets.
const LEGACY_SECRET_GUARDRAILS = createGuardrails({ MIN_SECRET_BYTES: 10 });

/** Generate a fresh base32 TOTP secret. */
export function generateTotpSecret(): string {
  return generateSecret();
}

/** Build the otpauth:// URI used to seed an authenticator app. */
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
 * Verify a 6-digit code and, with `afterStep`, refuse any code at or below that step, so
 * a code read over a shoulder cannot be replayed. The returned `timeStep` is the watermark
 * to store. Never throws.
 */
export function checkTotpCode(secret: string, code: string, afterStep?: number | null): TotpCheck {
  try {
    // `VerifyResult`'s type omits the runtime `timeStep`.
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
