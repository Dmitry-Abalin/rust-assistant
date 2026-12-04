ALTER TYPE "public"."client_type_enum" ADD VALUE IF NOT EXISTS 'web';
ALTER TABLE "users" ALTER COLUMN "telegram_id" DROP NOT NULL;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "subscription_tier" varchar(16) NOT NULL DEFAULT 'free';
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "subscription_expires_at" timestamp with time zone;
ALTER TABLE "rust_servers" ADD COLUMN IF NOT EXISTS "companion_id" varchar(64) UNIQUE;
ALTER TABLE "rust_servers" ALTER COLUMN "ip" DROP NOT NULL;
ALTER TABLE "rust_servers" ALTER COLUMN "app_port" DROP NOT NULL;

CREATE TABLE IF NOT EXISTS "clan_collaborators" (
  "clan_id" uuid NOT NULL REFERENCES "clans"("id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "role" varchar(16) NOT NULL DEFAULT 'editor',
  "added_at" timestamp with time zone NOT NULL DEFAULT now(),
  PRIMARY KEY ("clan_id", "user_id")
);

CREATE TABLE IF NOT EXISTS "server_collaborators" (
  "user_server_id" uuid NOT NULL REFERENCES "user_servers"("id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "role" varchar(16) NOT NULL DEFAULT 'editor',
  "added_at" timestamp with time zone NOT NULL DEFAULT now(),
  PRIMARY KEY ("user_server_id", "user_id")
);

CREATE TABLE IF NOT EXISTS "subscription_keys" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "code_hash" varchar(128) NOT NULL UNIQUE,
  "code_hint" varchar(32) NOT NULL,
  "tier" varchar(16) NOT NULL DEFAULT 'pro',
  "duration_days" integer NOT NULL,
  "redeemed_by_user_id" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "redeemed_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "automation_scenarios" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_server_id" uuid NOT NULL REFERENCES "user_servers"("id") ON DELETE CASCADE,
  "name" varchar(100) NOT NULL,
  "trigger_type" varchar(32) NOT NULL,
  "trigger_device_id" uuid REFERENCES "smart_devices"("id") ON DELETE SET NULL,
  "action_type" varchar(32) NOT NULL,
  "target_device_id" uuid REFERENCES "smart_devices"("id") ON DELETE SET NULL,
  "target_group_name" varchar(64),
  "target_value" boolean NOT NULL DEFAULT true,
  "is_enabled" boolean NOT NULL DEFAULT true,
  "cooldown_sec" integer NOT NULL DEFAULT 60,
  "last_triggered_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "idx_scenarios_user_server" ON "automation_scenarios" ("user_server_id", "trigger_type");

CREATE TABLE IF NOT EXISTS "vending_alerts" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "server_id" uuid NOT NULL REFERENCES "rust_servers"("id") ON DELETE CASCADE,
  "item_id" integer,
  "item_name" varchar(128),
  "max_price" integer,
  "currency_item_id" integer,
  "min_stock" integer NOT NULL DEFAULT 1,
  "is_enabled" boolean NOT NULL DEFAULT true,
  "notify_tg" boolean NOT NULL DEFAULT true,
  "last_notified_key" varchar(256),
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "idx_vending_alerts_server" ON "vending_alerts" ("server_id", "is_enabled");
