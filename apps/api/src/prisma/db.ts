import postgres, {
  type PostgresClient,
  type PostgresQueryMembers,
  type PostgresTransactionContext,
} from '@prisma/orm-postgres/runtime';
import { contractFromJson } from '@prisma/orm-postgres/static';
import type { Contract } from './contract';
import contractJson from './contract.json';

export const contract = contractFromJson<Contract>(contractJson);

export type Db = PostgresClient<Contract>;
export type Tx = PostgresTransactionContext<Contract>;
/** The client or a transaction: what a helper takes when either caller may run it. */
export type Queryable = PostgresQueryMembers<Contract>;

/** The Nest token of the one client, which `PrismaModule` opens and closes. */
export const DB = Symbol('Db');

/**
 * The client for `url`. Nothing connects until the first query, so the API still comes up
 * without its database (see unreachable.ts).
 *
 * The signature check is off because the schema belongs to the SQL migrations the image
 * applies (migrator.ts), not to Prisma 8's own migration graph, so no database carries a
 * signature for it to read; with the check on, every first query would warn
 * `CONTRACT.SIGNATURE_MISSING`.
 */
export function openDatabase(url: string): Db {
  return postgres({ contract, url, verifyContractSignature: false });
}
