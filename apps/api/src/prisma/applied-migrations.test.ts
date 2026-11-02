import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const PRISMA = join(__dirname, '..', '..', 'prisma');

// Prisma's checksum of an applied migration is this sha256: a changed byte, comment included,
// makes `migrate dev` offer to reset a database holding real data. Append a new migration's line; never edit one.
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
  'migrations/20261026120000_platform_fee_annual_pct/migration.sql':
    '050162b6f1d8d96b7c4a1c49a46cead5391c284419178e3c4944f474918ef90a',
  'migrations/20261026180000_asset_quote_error/migration.sql':
    '1888637fae41d5a340692f2212e6a521b1f5eb694b252648e0afd532f0320b66',
  'migrations/20261026190000_life_event/migration.sql':
    'ff4b6a0952c4abef401c81ced9e132c7ca29862831ef145ef66294c71075c908',
  'migrations/20261027120000_course_lessons/migration.sql':
    '352fa9c0d2f004c8f25a870bc20c433efdf8f59449c0491ee7ba01f3d784161d',
  'migrations/20261028120000_email_change_and_session_persistence/migration.sql':
    'e0c916a5c3de2333a81cd0859f357918a8cc577cd73ee2160b24b4747534d8ef',
  'migrations/20261029120000_hand_over_letter/migration.sql':
    'd90d290e391bd9f045c51e6c1d88c6fe6d70bbbb720ae0d38bb711adc5c72ea5',
  'migrations/20261029190000_relay/migration.sql':
    '428a0ebd72e458a67d9a64462be5c20290d332014c1ab85b75a7e1c0fc810332',
  'migrations/20261029220000_relay_export/migration.sql':
    'a8ae71173bc409e2eeb06d3c1b102bfac2b3731e194dcec139c87d261836ca6a',
  'migrations/20261030090000_relay_silence/migration.sql':
    'b2353395f4b8ee7bc7b37016346b2e101958429a80d4512bfc5471e96aafa00c',
  'migrations/20261030150000_remove_hosted_demo/migration.sql':
    '1f278c25999d82fe01bc4f7f84a6425a131f8c797e3188771231214ce3c409de',
  'migrations/20261101090000_user_avatar/migration.sql':
    '0b1e161b7aea5d5b35ca62a7df9339a3866c945c1a960ad9ec23ab61856b3973',
  'migrations/20261102120000_account_statement_template/migration.sql':
    '700f94e186c531da8f6ad05ed96b420b13a31a5ec992cd929788fd02d1f66c60',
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
