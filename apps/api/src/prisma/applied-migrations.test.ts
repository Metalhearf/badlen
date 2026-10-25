import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const PRISMA = join(__dirname, '..', '..', 'prisma');

// Prisma's checksum of an applied migration is this sha256: a changed byte, comment included,
// makes `migrate dev` offer to reset a database holding real data. The retired backfills are
// run as shipped by two live suites. Append a new migration's line; never edit one.
const SHIPPED: Record<string, string> = {
  'migrations/0_init/migration.sql':
    'dc802845d9c1b44aee961a34ba9083cb6bb75e6b271f4f6a2cac08230563c04c',
  'migrations/20260904101154_add_platform_fees/migration.sql':
    'c4651e4b3afab2af208c009532fb67c2f3b644d11d40e6dd0a168db46a9dfadb',
  'migrations/20260906120000_add_account_tax_rates/migration.sql':
    '0d5467561c5b449952f639db54435baeb1b627f3d4f4dbdfc98b9ae8e50e3717',
  'migrations/20260906120000_category_seed_key/migration.sql':
    'a1f2f56a21e2bbd69a5fd2e96d3906defbcbc967736887a3dac4d5dac8371ebd',
  'migrations/20260930150000_account_savings_product/migration.sql':
    '5ce89f877e84ba5d62c8320654eafe39a38c7db7f620307e4fcfd90ebded5cf6',
  'migrations/20261018210000_refresh_token_last_used/migration.sql':
    '7b30289e57105d3a4192b3b0eb9634bf0abd72855e5e52275ca36278994dfac9',
  'retired-backfills/20260803120000_transaction_search_text.sql':
    '8c5215e3fde32f3fb7cf5ecba09bf3769af68d975a85bc26f381e6f02998db3a',
  'retired-backfills/20260814090000_search_text_separators.sql':
    '9148e8a8c5df2fc172bed0db78fd4d71918504a66a7808a6fcc06eb7f171d572',
  'retired-backfills/20260815090000_session_ip_unverifiable.sql':
    '56db7375e4ae743439ff903b9252b2dd145dcc08a8e8dabf1a5c6f28373001e4',
};

const onDisk = [
  ...readdirSync(join(PRISMA, 'migrations'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => `migrations/${entry.name}/migration.sql`),
  ...readdirSync(join(PRISMA, 'retired-backfills')).map((name) => `retired-backfills/${name}`),
].sort();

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
