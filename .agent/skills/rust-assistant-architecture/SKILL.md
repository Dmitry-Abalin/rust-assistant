---
name: rust-assistant-architecture
description: >-
  Monorepo topology, service boundaries, REST/WebSocket sync contracts, and approval
  gates for the hybrid Rust Companion SaaS. Use before adding services, changing API
  or WebSocket contracts, or modifying project structure.
---

# Rust Assistant Architecture & Governance

Source of truth: `AGENT_RULES.md` -> `PROJECT_HANDOVER.md` -> this skill.

## Service Boundaries (STRICT)
1. **Single business-logic owner (`Core API` - NestJS):** All raid/decay/genetics orchestration, alert escalation, OSINT caching, and tenant/quota checks live in `Core API`. Clients (`grammY` bot, React Mini App, Tauri Desktop) are thin clients and MUST NOT duplicate business logic or query PostgreSQL/external APIs directly.
2. **Rust+ isolation (`Rust+ Gateway` - Node.js):** All `@liamcottle/rustplus.js` WebSocket/Protobuf/FCM connections run in dedicated Node.js workers. Communicate with `Core API` strictly via Redis Pub/Sub (`pubsub:rustplus:cmd`, `pubsub:events:fanout`).
3. **24/7 Cloud Independence:** Monitoring, BattleMetrics/OSINT, in-game team chat bot, Telegram pushes, and alert escalation must work when the user's PC is offline.
4. **Shared Math Core (`Rust crate`):** Pure domain math (grid conversion, decay timers, genetics solver, raid cost) lives in one Rust crate compiled to WASM (Mini App), native (Tauri), and `napi-rs` (Node).
5. **SystemOptimizer Isolation:** `D:\Programs\RustTweaker\fork\SystemOptimizer.exe` stays completely outside this SaaS product.

## API & WebSocket Contracts
- **REST prefix:** `/api/v1` with uniform errors `{ "error": { "code", "message", "details" } }`.
- **WebSocket:** `/ws/v1/sync`, envelope `{ "type", "req_id", "ts", "payload" }`. Auth via initial `auth.init` frame within 5s or single-use `ws_ticket` (never long-lived JWT in query strings).
- **Idempotent ACK:** `POST /api/v1/alerts/{id}/ack` and WS `alert.ack` must be idempotent and broadcast `alert.acknowledged` to all active sessions.
- **BigInt IDs:** Serialize `steam_id64` and `telegram_id` as strings in JSON to prevent JS precision loss.

## Approval & Workflow Gates
- Output a brief plan (affected files, tables, contracts) before creating services or changing schemas/APIs.
- Never install software, edit Windows registry/services, or overwrite user files without explicit user confirmation.
- Keep `PROJECT_HANDOVER.md` synchronized whenever endpoints, WS events, Redis keys, or DB tables change.
