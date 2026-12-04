# AGENT_RULES.md — Инструкции и ограничения для AI-агентов

> Приоритет: `AGENT_RULES.md` -> `PROJECT_HANDOVER.md` -> проектные скиллы в `.agent/skills/`.

## 1. Архитектурные инварианты (STRICT)
1. **Единый источник бизнес-логики (`apps/api`):** Расчёты, эскалация тревог, OSINT-кэширование, квоты SaaS и проверка прав живут строго в `NestJS Core API`. Бот, Mini App и Desktop Companion — тонкие клиенты.
2. **Изоляция `apps/rustplus-worker`:** Вся работа с `@liamcottle/rustplus.js` и FCM инкапсулирована в Node.js-воркере. Обмен с `Core API` идёт только через Redis Pub/Sub (`pubsub:rustplus:cmd`, `pubsub:events:fanout`).
3. **Дедупликация серверов:** Опрос `getMapMarkers` и кэш RustMaps выполняются **один раз на `(ip, app_port)`** (`rust_servers.id`), а не на каждого пользователя.
4. **Независимость от ПК:** Мониторинг 24/7, OSINT, алерты и эскалация работают при выключенном ПК пользователя.
5. **Изоляция `apps/call-worker` (ring-only):** Прозвон через `GramJS` (`phone.requestCall` + `phone.discardCall`, без WebRTC/`ntgcalls`) работает в изолированном воркере под `feature-flag` и Redis rate-limiter; блокировка аккаунта не влияет на `Core API` и `Rust+ Worker`.

## 2. Политика безопасности и совместимости с EAC (ZERO-TOLERANCE)
- **Запрещено** в `apps/desktop`: чтение/запись памяти `RustClient.exe`, DLL-инъекции, хуки DirectX/DXGI/Vulkan, перехват пакетов, автоматизация ввода (`SendInput`, `WH_KEYBOARD_LL`, макросы), модификация `client.cfg`/`keys.cfg` и реестра Windows (`SystemOptimizer.exe` остаётся полностью отдельно).
- **Разрешено:** прозрачное окно (`WS_EX_TOPMOST | WS_EX_TRANSPARENT | WS_EX_LAYERED`) для `Borderless Windowed`, `RegisterHotKey`, пассивный захват экрана `Windows.Graphics.Capture` + локальный OCR через `ort` (ONNX), чтение буфера обмена по `F7`.
- **Секреты:** `fcm_credentials_enc`, `steam_auth_enc`, `player_token_enc` шифруются `AES-256-GCM` с 12-байтным `nonce`. Токены, `initData` и API-ключи маскируются в логах.
- **Прозвон:** только при `users.call_verified = TRUE` и `alert_logs.ack_at IS NULL`; немедленный сброс при `alert.acknowledged`.

## 3. PostgreSQL 16+ и Redis 7+
- **PostgreSQL (`Drizzle ORM`):** изменения схемы — только через SQL-миграции (`drizzle-kit`). Запрещено писать высокочастотные тики (координаты 5–10 сек, маркеры, heartbeats) в PostgreSQL. `steam_id64` и `telegram_id` — `BIGINT` в БД и `string` в JSON API.
- **Redis 7+:** все кэши/блокировки/лимиты обязаны иметь TTL (`EX`/`PX`). Сообщения Pub/Sub валидируются `Zod`-схемами. Очереди `BullMQ` — сериализуемые JSON-примитивы с `attempts >= 3` и exponential backoff.

## 4. Стандарты кода и тестирования
- **TypeScript (`strict: true`):** без `any`, без блокирующего I/O, конфиг через `zod-env` (fail-fast), JSON-логи (`pino`), глобальный `ValidationPipe` и Redis-хранилище `@nestjs/throttler`.
- **Frontend (`Tailwind CSS v4` + `react-leaflet`):** dark-mode по умолчанию с `--tg-theme-*`, обновление слоёв Leaflet по `entity_id` без перерисовки всего дерева.
- **Rust (`packages/rust-core`):** чистые функции без I/O, 100% unit-тесты (`cargo test`). Внешние API (`Steam`, `BattleMetrics`, `RustMaps`, `Rust+`, `MTProto`) в автотестах всегда мокаются.

## 5. Протокол работы AI-агента
1. Сначала краткий план (затрагиваемые файлы, таблицы, контракты), затем код.
2. При изменении БД/API/WS/Redis одновременно обновлять `PROJECT_HANDOVER.md`.
3. Никаких тихих заглушек в критических путях и никаких системных изменений без согласования с пользователем.
