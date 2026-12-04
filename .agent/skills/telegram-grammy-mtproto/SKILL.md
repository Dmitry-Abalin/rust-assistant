---
name: telegram-grammy-mtproto
description: >-
  Telegram Bot (grammY webhooks), Mini App initData HMAC-SHA256 verification, and
  ring-only raid wake-up calls via GramJS MTProto (phone.requestCall/discardCall).
  Use for bot commands, auth, and call escalation.
---

# Telegram Bot (grammY) & Ring-Only Calls (GramJS)

## Telegram Bot (`grammY`)
- Use **webhook** mode for production scaling; keep bot as a thin client calling `Core API` / Redis Pub/Sub.
- Handle `/pair_pc` (6-digit code in Redis `pair:code:{6_digit}`), inline OSINT lookup, critical raid alerts (`disable_notification: false`), and Mini App launch.
- Validate Telegram Mini App `initData` strictly using HMAC-SHA256 with the bot token on `POST /api/v1/auth/telegram`.

## Ring-Only Raid Calls (`GramJS` MTProto Worker)
- **No voice/WebRTC:** Voice media (`ntgcalls`, `pytgcalls`, audio streaming) is NOT used. Only incoming call signaling (ringing wake-up) is required.
- **Call flow:** `phone.requestCall` -> wait `15-20s` (or abort immediately on `alert.acknowledged`) -> `phone.discardCall` (`phoneCallDiscardReasonMissed`).
- **Isolation:** Run the GramJS worker in an isolated process/container consuming BullMQ / Redis jobs so account blocks never impact `Core API`, `grammY`, or `Rust+ Gateway`.
- **Anti-ban & Safety Gates:**
  - Gate behind a `feature-flag` (global + per-tier/user).
  - Call ONLY users with `users.call_verified = TRUE` and `alert_logs.ack_at IS NULL`.
  - Enforce Redis rate-limits and per-pair cooldowns `(service_account, target_user)`.
  - Catch `FLOOD_WAIT_X`, `PEER_FLOOD`, and `USER_PRIVACY_RESTRICTED` with automatic fallback to urgent `grammY` alerts and Desktop WS siren.
