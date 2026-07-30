import { createGuardrails, generateSecret, generateURI, verifySync } from 'otplib';
import * as QRCode from 'qrcode';

// Issuer shown in authenticator apps (Google Authenticator, Aegis, etc.).
const ISSUER = 'Badlen';

// Allow one step (30s) of clock drift on each side when verifying a code.
// otplib 13 counts tolerance in seconds where 12 counted it in steps, so this
// is the same window the previous `{ window: 1 }` gave.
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

/** Verify a 6-digit code against a secret. Never throws. */
export function verifyTotpCode(secret: string, code: string): boolean {
  try {
    return verifySync({
      secret,
      token: code,
      epochTolerance: DRIFT_TOLERANCE_SECONDS,
      guardrails: LEGACY_SECRET_GUARDRAILS,
    }).valid;
  } catch {
    return false;
  }
}

/** Render an otpauth URI as a PNG data URL so the web can show a QR without extra deps. */
export function otpauthQrDataUrl(otpauthUrl: string): Promise<string> {
  return QRCode.toDataURL(otpauthUrl, { margin: 1, width: 224 });
}
