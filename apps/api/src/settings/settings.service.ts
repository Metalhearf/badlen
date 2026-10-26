import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

// Whether public sign-up is open. Admin-tunable at runtime; env is the default.
export const REGISTRATION_KEY = 'registration_enabled';

// Whether the read-only demonstration account is offered. Admin-tunable at
// runtime; env (DEMO_SEED_ENABLED) is the default.
export const DEMO_KEY = 'demo_enabled';

// The Yahoo symbol, place suffix included, an administrator forced for one ISIN: what a
// line of that ISIN is quoted by, now and when a reader adds it later. Empty for none.
export const forcedSymbolKey = (isin: string) => `quote_symbol:${isin}`;

/** Runtime app settings stored as key/value, with an env-provided fallback. */
@Injectable()
export class SettingsService {
  constructor(private readonly prisma: PrismaService) {}

  async getBool(key: string, fallback: boolean): Promise<boolean> {
    const row = await this.prisma.appSetting.findUnique({ where: { key } });
    if (!row) return fallback;
    return row.value === 'true';
  }

  async setBool(key: string, value: boolean): Promise<void> {
    const v = String(value);
    await this.prisma.appSetting.upsert({
      where: { key },
      create: { key, value: v },
      update: { value: v },
    });
  }
}
