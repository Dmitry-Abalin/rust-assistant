import { config } from 'dotenv';
import { resolve } from 'node:path';
import { z } from 'zod';

config({ path: resolve(process.cwd(), '../../.env') });

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  ENABLE_CALL_WORKER: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  GRAMJS_API_ID: z.coerce.number().int().optional(),
  GRAMJS_API_HASH: z.string().optional(),
  GRAMJS_SESSION: z.string().optional(),
  CALL_RING_DURATION_MS: z.coerce.number().int().min(2000).max(15000).default(6000),
});

export const callEnv = EnvSchema.parse(process.env);
