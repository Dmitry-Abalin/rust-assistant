---
name: nestjs-pg-redis-backend
description: >-
  NestJS Core API, PostgreSQL 16+ migrations, Redis 7+ keyspaces/TTL, BullMQ queues,
  AES-256-GCM secret encryption, and SaaS rate-limiting rules. Use for all backend,
  database, queue, and security work.
---

# NestJS + PostgreSQL 16 + Redis 7 Backend

## NestJS & SaaS Standards
- **Strict TypeScript:** `"strict": true`, no `any` (use `unknown` + `class-validator` / `Zod`).
- **Global ValidationPipe:** `whitelist: true, forbidNonWhitelisted: true, transform: true` on all REST DTOs; document endpoints with `@nestjs/swagger` decorators.
- **Multi-tenancy & Rate Limiting:** Enforce tenant/user scope via Guards from JWT; use `@nestjs/throttler` backed by **Redis** (never in-memory) with `Retry-After` headers.
- **Async I/O & Logging:** No blocking calls in event loop. Use structured JSON logging (`pino`) with `service`, `request_id`, `user_id`, `server_id`. Mask JWT, `refresh_token`, `initData`, `player_token`, FCM keys, and Steam API keys.

## PostgreSQL 16+ Rules
- **Migrations only:** Never run `CREATE/ALTER TABLE` in app startup code.
- **Hot vs Cold split:** Never write high-frequency coordinates (5-10s ticks), map marker deltas, or heartbeats to PostgreSQL. Store only state transitions, `alert_logs`, `player_sessions`, and user configs.
- **Types:** `UUID` (`gen_random_uuid()`) for entities, `BIGSERIAL` for logs, `TIMESTAMPTZ` (UTC) for timestamps, `BIGINT` for `steam_id64` / `telegram_id`.
- **Secrets encryption:** Encrypt `fcm_credentials_enc`, `steam_auth_enc`, and `player_token_enc` at app level with `AES-256-GCM` and a unique 12-byte `nonce` per row using `ENCRYPTION_MASTER_KEY` from env.

## Redis 7+ & BullMQ Rules
- **Mandatory TTL:** Every cache/lock/ratelimit key must have an explicit TTL (`EX`/`PX`).
- **Standard Namespaces:**
  - `rust:srv:{server_id}:markers` (TTL 15-30s)
  - `rust:srv:{server_id}:team:{link_id}` (TTL 60s)
  - `cache:osint:steam:{steam_id64}` (TTL 300-1200s)
  - `pair:code:{6_digit}` (TTL 180-300s)
  - `ratelimit:{scope}:{id}`, `lock:{resource}:{id}`
- **Pub/Sub:** Validate all `pubsub:rustplus:cmd` and `pubsub:events:fanout` payloads with strict schemas on both sides.
- **BullMQ:** Register queue names in a single registry; serialize job payloads as JSON primitives (ISO date strings, no `Date`/`Buffer`/`Map`); configure `attempts >= 3` and exponential backoff.
