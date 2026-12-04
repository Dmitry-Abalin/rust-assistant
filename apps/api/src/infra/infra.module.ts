import { Global, Inject, Module, OnApplicationShutdown } from '@nestjs/common';
import { createDb, createDbPool, type Database } from '@rust-saas/db';
import { Redis } from 'ioredis';
import type { Pool } from 'pg';
import { env } from '../config/env.js';

export const DB_TOKEN = Symbol('DB_TOKEN');
export const PG_POOL_TOKEN = Symbol('PG_POOL_TOKEN');
export const REDIS_TOKEN = Symbol('REDIS_TOKEN');

@Global()
@Module({
  providers: [
    {
      provide: PG_POOL_TOKEN,
      useFactory: () => createDbPool(env.DATABASE_URL),
    },
    {
      provide: DB_TOKEN,
      inject: [PG_POOL_TOKEN],
      useFactory: (pool: Pool): Database => createDb(pool),
    },
    {
      provide: REDIS_TOKEN,
      useFactory: () => new Redis(env.REDIS_URL, { maxRetriesPerRequest: null }),
    },
  ],
  exports: [DB_TOKEN, REDIS_TOKEN],
})
export class InfraModule implements OnApplicationShutdown {
  constructor(
    @Inject(PG_POOL_TOKEN) private readonly pool: Pool,
    @Inject(REDIS_TOKEN) private readonly redis: Redis,
  ) {}

  async onApplicationShutdown(): Promise<void> {
    await Promise.allSettled([this.pool.end(), this.redis.quit()]);
  }
}
