import { authenticator } from 'otplib';
import * as QRCode from 'qrcode';

// Issuer shown in authenticator apps (Google Authenticator, Aegis, etc.).
const ISSUER = 'Badlen';

// Allow one step (30s) of clock drift on each side when verifying a code.
authenticator.options = { window: 1 };

/** Generate a fresh base32 TOTP secret. */
export function generateTotpSecret(): string {
  return authenticator.generateSecret();
}

/** Build the otpauth:// URI used to seed an authenticator app. */
export function buildOtpauthUrl(username: string, secret: string): string {
  return authenticator.keyuri(username, ISSUER, secret);
}

/** Verify a 6-digit code against a secret. Never throws. */
export function verifyTotpCode(secret: string, code: string): boolean {
  try {
    return authenticator.verify({ token: code, secret });
  } catch {
    return false;
  }
}

/** Render an otpauth URI as a PNG data URL so the web can show a QR without extra deps. */
export function otpauthQrDataUrl(otpauthUrl: string): Promise<string> {
  return QRCode.toDataURL(otpauthUrl, { margin: 1, width: 224 });
}
