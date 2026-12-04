import { FanoutEventSchema, PubSubChannels, type FanoutEvent } from '@rust-saas/shared-types';
import { Redis } from 'ioredis';
import pino from 'pino';
import { workerEnv } from '../config/env.js';

export const logger = pino({
  level: workerEnv.NODE_ENV === 'production' ? 'info' : 'debug',
  redact: ['*.playerToken', '*.fcmCredentials', 'ENCRYPTION_MASTER_KEY'],
});

export const redisCache = new Redis(workerEnv.REDIS_URL, { maxRetriesPerRequest: null });
export const redisPub = new Redis(workerEnv.REDIS_URL, { maxRetriesPerRequest: null });
export const redisSub = new Redis(workerEnv.REDIS_URL, { maxRetriesPerRequest: null });

export async function publishFanoutEvent(event: FanoutEvent): Promise<void> {
  const parsed = FanoutEventSchema.parse(event);
  await redisPub.publish(PubSubChannels.eventsFanout, JSON.stringify(parsed));
}

export async function closeRedisClients(): Promise<void> {
  await Promise.allSettled([redisCache.quit(), redisPub.quit(), redisSub.quit()]);
}
