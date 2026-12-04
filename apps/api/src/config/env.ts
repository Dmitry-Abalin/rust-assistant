import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

const rootEnv = resolve(process.cwd(), '../../.env');
if (existsSync(rootEnv) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(rootEnv);
} else if (existsSync('.env') && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile('.env');
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  ENCRYPTION_MASTER_KEY: z.string().regex(/^[0-9a-fA-F]{64}$/, 'Must be 64 hex chars (32 bytes)'),
  JWT_SECRET: z.string().min(16),
  TELEGRAM_BOT_TOKEN: z.string().default(''),
  MOCK_EXTERNAL_APIS: z
    .string()
    .default('true')
    .transform((v) => v === 'true'),
  OUTBOUND_PROXY_URL: z.string().default(''),
  STEAM_WEB_API_KEY: z.string().default(''),
  BATTLEMETRICS_API_TOKEN: z.string().default(''),
  AI_OSINT_API_KEY: z.string().default(''),
  AI_OSINT_BASE_URL: z.string().default('https://api.openai.com/v1'),
  AI_OSINT_MODEL: z.string().default('gpt-4o-mini'),
  GIGACHAT_AUTH_KEY: z.string().default(''),
  GIGACHAT_SCOPE: z.string().default('GIGACHAT_API_PERS'),
  GIGACHAT_MODEL: z.string().default('GigaChat'),
  AI_OSINT_DAILY_LIMIT_PRO: z.coerce.number().int().positive().default(15),
  AI_OSINT_DAILY_LIMIT_CLAN: z.coerce.number().int().positive().default(50),
  AI_OSINT_DAILY_LIMIT_CLAN_PLUS: z.coerce.number().int().positive().default(150),
  RUSTMAPS_API_KEY: z.string().default(''),
  WEB_ORIGIN: z.string().default('http://localhost:5174'),
  CORS_ORIGINS: z.string().default('http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174,https://dmitry-abalin.github.io,https://rust-miniapp.pages.dev'),
  ADMIN_API_SECRET: z.string().default(''),
  DEV_BYPASS_TG_AUTH: z
    .string()
    .default('false')
    .transform((v) => v === 'true'),
  FUNPAY_SHOP_URL: z.string().default('https://funpay.com'),
  PAYMENT_PROVIDER_URL: z.string().default(''),
  ENABLE_RING_CALLS: z
    .string()
    .default('false')
    .transform((v) => v === 'true'),
});

export type AppEnv = z.infer<typeof envSchema>;

export const env: AppEnv = envSchema.parse(process.env);
