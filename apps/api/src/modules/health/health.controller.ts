import { Controller, Get, Inject } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { sql, type Database } from '@rust-saas/db';
import type { Redis } from 'ioredis';
import { DB_TOKEN, REDIS_TOKEN } from '../../infra/infra.module.js';

@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(
    @Inject(DB_TOKEN) private readonly db: Database,
    @Inject(REDIS_TOKEN) private readonly redis: Redis,
  ) {}

  @Get()
  async check() {
    await this.db.execute(sql`SELECT 1`);
    const pong = await this.redis.ping();
    return { status: 'ok', postgres: 'up', redis: pong === 'PONG' ? 'up' : 'degraded' };
  }
}
