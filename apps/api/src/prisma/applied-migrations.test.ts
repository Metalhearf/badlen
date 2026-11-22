import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const PRISMA = join(__dirname, '..', '..', 'prisma');

// Prisma's checksum of an applied migration is this sha256: a changed byte, comment included,
// makes `migrate dev` offer to reset a database holding real data. Append a new migration's line; never edit one.
const SHIPPED: Record<string, string> = {
  'migrations/0_init/migration.sql':
    'da41706b5cb28e53fcf69498e07a8972ccd3c5e388b6cd23e84572946c0fdbe7',
  'migrations/20261107120000_asset_contract/migration.sql':
    '52ba65338df40351a6abdaa3c77a7b0baa21c98cb1587e8d201c1899fd80a224',
  'migrations/20261107140000_refresh_family/migration.sql':
    'f1488bcb4700d89213f11b54664a5cb147a191b3406ec990c9c82ea9edde4b14',
  'migrations/20261112120000_lowercase_emails/migration.sql':
    '7dca46d44c6802364188e7a8aa6d31c29464ca1f64b8d33f61d3b6a7d94680d1',
  'migrations/20261112130000_credential_key_id/migration.sql':
    'f66f20b5027d870e596dc605f1e3a98ca8d2827ba1aca411e7c1ca4060778a5e',
  'migrations/20261122120000_relay_held_after_recovery/migration.sql':
    'b7744aef7e3673765c2296061bca9579e7da7efa63544eacef6931de0d98f555',
};

const onDisk = readdirSync(join(PRISMA, 'migrations'), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => `migrations/${entry.name}/migration.sql`)
  .sort();

const sha256 = (file: string) =>
  createHash('sha256')
    .update(readFileSync(join(PRISMA, file)))
    .digest('hex');

describe('shipped migrations', () => {
  it('lists every migration on disk', () => {
    expect(onDisk).toEqual(Object.keys(SHIPPED).sort());
  });

  it.each(Object.entries(SHIPPED))('%s keeps its shipped bytes', (file, digest) => {
    expect(sha256(file)).toBe(digest);
  });
});
