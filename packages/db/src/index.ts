import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema/index.js';

export * from './schema/index.js';
export { eq, and, or, desc, asc, sql, inArray, gte, lte, isNull } from 'drizzle-orm';

export type Database = NodePgDatabase<typeof schema>;

export function createDbPool(databaseUrl: string): Pool {
  return new Pool({
    connectionString: databaseUrl,
    max: 20,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });
}

export function createDb(pool: Pool): Database {
  return drizzle(pool, { schema, casing: 'snake_case' });
}
