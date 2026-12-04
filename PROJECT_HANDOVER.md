# Hybrid Rust Companion SaaS — Project Handover

> Единый источник правды по архитектуре, БД, контрактам API и стеку проекта (`d:\Programs\Rust`).

---

## 1. Цель проекта и референсы
Публичный SaaS-компаньон для игры **Rust** (Cloud 24/7 + Telegram Bot & Mini App + Windows Desktop Companion), объединяющий:
- **OSINT и клан-трекинг:** пробив по Steam/BattleMetrics (включая скрытые часы, историю ников, баны), трекер кланов и тепловые карты онлайна.
- **Rust+ 24/7 и карта:** интерактивная карта (`L.CRS.Simple` + RustMaps), управление умной электрикой (`Smart Switch`, `Smart Alarm`, `Storage Monitor`), внутриигровой бот тимчата, АФК-трекер и смерти тиммейтов.
- **Тревоги и прозвон:** сирена в Desktop Companion, критические пуши в Telegram, опциональный ring-only прозвон через `GramJS` (`phone.requestCall` + `phone.discardCall`, без голоса/WebRTC) с идемпотентным `ACK`.
- **Утилиты и Desktop:** прозрачный Borderless-оверлей, глобальные хоткеи (`RegisterHotKey`), пробив по буферу обмена (`F7`), локальный OCR генов растений (`Windows.Graphics.Capture` + `ort` ONNX), калькулятор рейдов/гниения/генетики (формулы перенесены из `D:\Programs\RustTweaker\fork\RustCompanionApp.cs`; `SystemOptimizer.exe` остаётся полностью отдельно).

---

## 2. Утверждённый стек
| Слой | Технология |
| :--- | :--- |
| **Монорепозиторий** | `pnpm` workspaces + `Turborepo` + TypeScript (`strict: true`) |
| **Core API** | `NestJS` + `Drizzle ORM` (`pg` + `drizzle-kit`) + `BullMQ` + `@nestjs/throttler` (Redis) + `Swagger` + `pino` |
| **Telegram Bot** | `grammY` (webhooks / dev polling) |
| **Ring-Only Call Worker** | `GramJS` (`telegram`) + `BullMQ` (только сигналинг `phone.requestCall`/`discardCall`, без WebRTC/`ntgcalls`) |
| **Rust+ Gateway** | `Node.js` + `@liamcottle/rustplus.js` + `Redis Pub/Sub` |
| **Общие формулы (рейды/гниение/генетика/сетка)** | `Rust crate` (`packages/rust-core`) -> WASM (Mini App) + нативно (Tauri) + `napi-rs` (Node) |
| **Mini App + Desktop UI** | `React` + `Vite` + `TypeScript` + `Tailwind CSS v4` + `@telegram-apps/sdk-react` + `react-leaflet` (`CRS.Simple`) + `TanStack Query` |
| **Windows Desktop Companion** | `Tauri v2` (`WebView2` + `ort` ONNX OCR + `Windows.Graphics.Capture` + `RegisterHotKey`) |
| **Хранилища** | `PostgreSQL 16+` + `Redis 7+` (Docker Compose в dev) |

---

## 3. Структура монорепозитория
```text
d:\Programs\Rust\
├── apps/
│   ├── api/              # NestJS Core API + Drizzle миграции + BullMQ
│   ├── bot/              # grammY Telegram Bot
│   ├── call-worker/      # GramJS ring-only MTProto worker (feature-flagged)
│   ├── rustplus-worker/  # Node.js @liamcottle/rustplus.js Gateway
│   ├── miniapp/          # React + Vite + Tailwind v4 Telegram Mini App
│   └── desktop/          # Tauri v2 Windows Companion
├── packages/
│   ├── shared-types/     # Общие DTO, Zod-схемы REST/WS/PubSub
│   ├── ui-core/          # Общие React-компоненты, Leaflet-карта, PlatformBridge
│   └── rust-core/        # Чистый Rust crate (WASM + native + napi-rs)
├── .agent/skills/        # Проектные скиллы Antigravity
├── docker-compose.yml    # PostgreSQL 16 + Redis 7
├── PROJECT_HANDOVER.md
└── AGENT_RULES.md
```

---

## 4. Схема PostgreSQL 16+ и Redis 7+
- **Таблицы PostgreSQL:** `users`, `rustplus_credentials`, `client_sessions`, `rust_servers`, `user_servers`, `smart_devices`, `alarm_rules`, `tracked_players`, `clans`, `clan_members`, `player_sessions`, `decay_timers`, `plant_clones`, `alert_logs`.
- **Шифрование секретов:** `fcm_credentials_enc`, `steam_auth_enc`, `player_token_enc` шифруются `AES-256-GCM` с уникальным 12-байтным `nonce` (`ENCRYPTION_MASTER_KEY`).
- **Ключи Redis (с обязательным TTL):** `rust:srv:{server_id}:markers` (15-30s), `rust:srv:{server_id}:team:{link_id}` (60s), `cache:osint:steam:{steam_id64}` (300-1200s), `pair:code:{6_digit}` (180-300s), `ratelimit:{scope}:{id}`, `lock:{resource}:{id}`.
- **Pub/Sub каналы:** `pubsub:rustplus:cmd`, `pubsub:events:fanout`.

---

## 5. Контракты REST (`/api/v1`) и WebSocket (`/ws/v1/sync`)
- **REST:** `/auth/telegram`, `/auth/desktop/pair`, `/auth/refresh`, `/auth/steam/link`, `/rustplus/credentials`, `/sessions/me/config`, `/servers`, `/servers/{id}/config`, `/servers/{id}/map`, `/servers/{id}/devices`, `/devices/{id}/toggle`, `/devices/{id}/alarm-rule`, `/alerts/{id}/ack`, `/osint/lookup`, `/clans`, `/clans/{id}/members`, `/clans/{id}/heatmap`, `/servers/{id}/decay`, `/servers/{id}/genetics/clones`, `/servers/{id}/genetics/solve`.
- **WS конверт:** `{ "type": string, "req_id": string, "ts": number, "payload": object }`.
- **Auth WS:** первичный фрейм `auth.init` в течение 5 сек или одноразовый `ws_ticket`.

---

## 6. Roadmap
- **Этап 1 (текущий):** Docker Compose (PG 16 + Redis 7), `packages/shared-types`, `apps/api` (NestJS + Drizzle + Auth + OSINT + Clans), `apps/bot` (grammY базовые команды).
- **Этап 2:** `apps/rustplus-worker` + Redis Pub/Sub + FCM Pairing + внутриигровой бот тимчата + АФК-трекер.
- **Этап 3:** `packages/ui-core` + `apps/miniapp` (React + Tailwind v4 + Leaflet CRS.Simple + RustMaps).
- **Этап 4:** `apps/call-worker` (GramJS ring-only прозвон с feature-flag и антиспам-пулом).
- **Этап 5:** `packages/rust-core` (формулы из RustCompanion) + `apps/desktop` (Tauri v2, оверлей, F7, `ort` OCR).
