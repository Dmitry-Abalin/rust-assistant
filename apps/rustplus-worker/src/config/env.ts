import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

const rootEnv = resolve(process.cwd(), '../../.env');
if (existsSync(rootEnv) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(rootEnv);
} else if (existsSync('.env') && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile('.env');
}

const workerEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  ENCRYPTION_MASTER_KEY: z.string().regex(/^[0-9a-fA-F]{64}$/),
  RUSTPLUS_MARKERS_POLL_MS: z.coerce.number().int().min(5000).default(15000),
  RUSTPLUS_TEAM_POLL_MS: z.coerce.number().int().min(5000).default(10000),
  MOCK_RUSTPLUS: z
    .string()
    .default('true')
    .transform((v) => v === 'true'),
});

export const workerEnv = workerEnvSchema.parse(process.env);
