---
name: rustplus-gateway-sync
description: >-
  Node.js Rust+ Gateway using @liamcottle/rustplus.js, server deduplication by
  (ip, app_port), FCM pairing listener, and Redis Pub/Sub event fanout. Use for all
  Rust+ protocol and smart device work.
---

# Rust+ Gateway (`@liamcottle/rustplus.js`)

## Core Architecture Rules
- **Server Deduplication (STRICT):** Identify game servers globally by `(ip, app_port)` (`rust_servers.id`). Poll `getMapMarkers` and server info **once per server** (every 5-10s, cached in `rust:srv:{server_id}:markers`), then fan out to all subscribed users. Never spawn duplicate polling loops per user on the same server.
- **Redis Pub/Sub Boundary:** Receive commands on `pubsub:rustplus:cmd` (switch toggles, group toggles, team chat messages) and emit normalized events on `pubsub:events:fanout`.
- **Resilience:** Implement exponential backoff reconnects, socket timeouts, and graceful handling of server restarts/wipes.

## Features & Data Handling
- **FCM Pairing:** Manage FCM listener lifecycle from encrypted `rustplus_credentials` to pair servers, Smart Switches, Smart Alarms, and Storage Monitors.
- **AFK Tracker:** Compute teammate AFK status in Redis (`rust:srv:{server_id}:team:{link_id}`) by comparing `(X, Y)` coordinates of alive teammates over N minutes — never write ticks to PostgreSQL.
- **Smart Alarms & Team Chat:** Emit `Smart Alarm` triggers immediately to `pubsub:events:fanout` for `alert_logs` + Desktop/TG escalation; support in-game team chat commands (`!pop`, `!time`, `!decay`, `!switch`) and event alerts (Cargo, Heli, Chinook, Oil Rig).
- **Testing:** Always mock `@liamcottle/rustplus.js` Protobuf responses in automated tests; never connect CI tests to live game servers.
