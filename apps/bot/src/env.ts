import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

const rootEnv = resolve(process.cwd(), '../../.env');
if (existsSync(rootEnv) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(rootEnv);
} else if (existsSync('.env') && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile('.env');
}

const botEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  TELEGRAM_BOT_TOKEN: z.string().min(10, 'TELEGRAM_BOT_TOKEN is required'),
  TELEGRAM_PROXY_URL: z.string().optional().default(''),
  MINIAPP_URL: z.string().default('http://127.0.0.1:5173'),
  BOT_MODE: z.enum(['polling', 'webhook']).default('polling'),
  API_BASE_URL: z.string().url().default('http://127.0.0.1:3000/api/v1'),
  REDIS_URL: z.string().min(1),
  ADMIN_TELEGRAM_ID: z.string().optional().default(''),
  ENCRYPTION_MASTER_KEY: z.string().optional().default(''),
});

export const botEnv = botEnvSchema.parse(process.env);
