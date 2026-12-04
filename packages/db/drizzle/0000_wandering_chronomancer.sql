CREATE TYPE "public"."client_type_enum" AS ENUM('desktop', 'miniapp', 'bot');--> statement-breakpoint
CREATE TYPE "public"."device_type_enum" AS ENUM('switch', 'alarm', 'storage_monitor');--> statement-breakpoint
CREATE TYPE "public"."material_enum" AS ENUM('twig', 'wood', 'stone', 'metal', 'hqm');--> statement-breakpoint
CREATE TABLE "alarm_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"device_id" uuid NOT NULL,
	"is_enabled" boolean DEFAULT true NOT NULL,
	"send_tg_push" boolean DEFAULT true NOT NULL,
	"desktop_sound_key" varchar(64) DEFAULT 'siren_default',
	"escalate_to_call" boolean DEFAULT false NOT NULL,
	"call_delay_sec" integer DEFAULT 15 NOT NULL,
	"call_chain_users" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"cooldown_sec" integer DEFAULT 120 NOT NULL,
	CONSTRAINT "alarm_rules_device_id_unique" UNIQUE("device_id")
);
--> statement-breakpoint
CREATE TABLE "alert_logs" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"server_id" uuid,
	"device_id" uuid,
	"alert_type" varchar(32) NOT NULL,
	"payload" jsonb NOT NULL,
	"ack_by_user_id" uuid,
	"ack_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "clan_members" (
	"clan_id" uuid NOT NULL,
	"steam_id64" bigint NOT NULL,
	"role_note" varchar(100),
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "clan_members_clan_id_steam_id64_pk" PRIMARY KEY("clan_id","steam_id64")
);
--> statement-breakpoint
CREATE TABLE "clans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_user_id" uuid NOT NULL,
	"server_id" uuid,
	"name" varchar(100) NOT NULL,
	"tag" varchar(16),
	"tag_color" char(7) DEFAULT '#A855F7' NOT NULL,
	"notes" text,
	"notify_tg" boolean DEFAULT true NOT NULL,
	"notify_in_game" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "client_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"client_type" "client_type_enum" NOT NULL,
	"device_name" varchar(100),
	"refresh_token_hash" varchar(128) NOT NULL,
	"app_version" varchar(32),
	"overlay_config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"is_revoked" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "client_sessions_refresh_token_hash_unique" UNIQUE("refresh_token_hash")
);
--> statement-breakpoint
CREATE TABLE "decay_timers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_server_id" uuid NOT NULL,
	"label" varchar(100),
	"material" "material_enum" NOT NULL,
	"current_hp" integer NOT NULL,
	"pos_x" real,
	"pos_y" real,
	"grid_cell" varchar(8),
	"decays_at" timestamp with time zone NOT NULL,
	"notify_before_m" integer DEFAULT 15 NOT NULL,
	"is_notified" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "plant_clones" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_server_id" uuid NOT NULL,
	"crop_type" varchar(32) NOT NULL,
	"genes" char(6) NOT NULL,
	"quantity" integer DEFAULT 1 NOT NULL,
	"source" varchar(16) DEFAULT 'manual' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "player_sessions" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"steam_id64" bigint NOT NULL,
	"bm_server" varchar(32) NOT NULL,
	"joined_at" timestamp with time zone NOT NULL,
	"left_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "rust_servers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"ip" "inet" NOT NULL,
	"app_port" integer NOT NULL,
	"battlemetrics_id" varchar(32),
	"name" varchar(255) NOT NULL,
	"map_seed" bigint,
	"map_size" integer,
	"decay_scale" numeric(4, 2) DEFAULT '1.00' NOT NULL,
	"last_wipe_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rust_servers_ip_app_port_unique" UNIQUE("ip","app_port")
);
--> statement-breakpoint
CREATE TABLE "rustplus_credentials" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"fcm_credentials_enc" "bytea" NOT NULL,
	"steam_auth_enc" "bytea",
	"nonce" "bytea" NOT NULL,
	"is_listener_active" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "smart_devices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_server_id" uuid NOT NULL,
	"entity_id" bigint NOT NULL,
	"device_type" "device_type_enum" NOT NULL,
	"name" varchar(100) NOT NULL,
	"chat_alias" varchar(32),
	"group_name" varchar(64),
	"pos_x" real,
	"pos_y" real,
	"last_state" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "smart_devices_server_entity_unique" UNIQUE("user_server_id","entity_id")
);
--> statement-breakpoint
CREATE TABLE "tracked_players" (
	"steam_id64" bigint PRIMARY KEY NOT NULL,
	"battlemetrics_id" varchar(32),
	"last_known_name" varchar(128),
	"avatar_url" text,
	"vac_bans" integer DEFAULT 0 NOT NULL,
	"game_bans" integer DEFAULT 0 NOT NULL,
	"estimated_hours" real,
	"is_online" boolean DEFAULT false NOT NULL,
	"current_bm_server" varchar(32),
	"last_seen_at" timestamp with time zone,
	"raw_steam_cache" jsonb,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tracked_players_battlemetrics_id_unique" UNIQUE("battlemetrics_id")
);
--> statement-breakpoint
CREATE TABLE "user_servers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"server_id" uuid NOT NULL,
	"player_token_enc" "bytea" NOT NULL,
	"nonce" "bytea" NOT NULL,
	"tg_group_chat_id" bigint,
	"is_active" boolean DEFAULT true NOT NULL,
	"in_game_bot_enabled" boolean DEFAULT true NOT NULL,
	"event_filters" jsonb DEFAULT '{"cargo":true,"heli":true,"chinook":true,"oil_rig":true,"vending":false,"afk_minutes":5}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_servers_user_server_unique" UNIQUE("user_id","server_id")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"telegram_id" bigint NOT NULL,
	"steam_id64" bigint,
	"username" varchar(64),
	"call_verified" boolean DEFAULT false NOT NULL,
	"timezone" varchar(64) DEFAULT 'UTC' NOT NULL,
	"alert_prefs" jsonb DEFAULT '{"quiet_hours":null,"call_delay_sec":15}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_telegram_id_unique" UNIQUE("telegram_id"),
	CONSTRAINT "users_steam_id64_unique" UNIQUE("steam_id64")
);
--> statement-breakpoint
ALTER TABLE "alarm_rules" ADD CONSTRAINT "alarm_rules_device_id_smart_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."smart_devices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alert_logs" ADD CONSTRAINT "alert_logs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alert_logs" ADD CONSTRAINT "alert_logs_server_id_rust_servers_id_fk" FOREIGN KEY ("server_id") REFERENCES "public"."rust_servers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alert_logs" ADD CONSTRAINT "alert_logs_device_id_smart_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."smart_devices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alert_logs" ADD CONSTRAINT "alert_logs_ack_by_user_id_users_id_fk" FOREIGN KEY ("ack_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clan_members" ADD CONSTRAINT "clan_members_clan_id_clans_id_fk" FOREIGN KEY ("clan_id") REFERENCES "public"."clans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clan_members" ADD CONSTRAINT "clan_members_steam_id64_tracked_players_steam_id64_fk" FOREIGN KEY ("steam_id64") REFERENCES "public"."tracked_players"("steam_id64") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clans" ADD CONSTRAINT "clans_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clans" ADD CONSTRAINT "clans_server_id_rust_servers_id_fk" FOREIGN KEY ("server_id") REFERENCES "public"."rust_servers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_sessions" ADD CONSTRAINT "client_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decay_timers" ADD CONSTRAINT "decay_timers_user_server_id_user_servers_id_fk" FOREIGN KEY ("user_server_id") REFERENCES "public"."user_servers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plant_clones" ADD CONSTRAINT "plant_clones_user_server_id_user_servers_id_fk" FOREIGN KEY ("user_server_id") REFERENCES "public"."user_servers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_sessions" ADD CONSTRAINT "player_sessions_steam_id64_tracked_players_steam_id64_fk" FOREIGN KEY ("steam_id64") REFERENCES "public"."tracked_players"("steam_id64") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rustplus_credentials" ADD CONSTRAINT "rustplus_credentials_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "smart_devices" ADD CONSTRAINT "smart_devices_user_server_id_user_servers_id_fk" FOREIGN KEY ("user_server_id") REFERENCES "public"."user_servers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_servers" ADD CONSTRAINT "user_servers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_servers" ADD CONSTRAINT "user_servers_server_id_rust_servers_id_fk" FOREIGN KEY ("server_id") REFERENCES "public"."rust_servers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_alerts_unack" ON "alert_logs" USING btree ("user_id","created_at") WHERE "alert_logs"."ack_at" is null;--> statement-breakpoint
CREATE INDEX "idx_sessions_user" ON "client_sessions" USING btree ("user_id","client_type") WHERE "client_sessions"."is_revoked" = false;--> statement-breakpoint
CREATE INDEX "idx_decay_active" ON "decay_timers" USING btree ("decays_at") WHERE "decay_timers"."is_notified" = false;--> statement-breakpoint
CREATE INDEX "idx_sessions_player_time" ON "player_sessions" USING btree ("steam_id64","joined_at");