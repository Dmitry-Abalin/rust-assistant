import { sql } from 'drizzle-orm';
import {
  bigint,
  bigserial,
  boolean,
  char,
  customType,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return 'bytea';
  },
});

const inet = customType<{ data: string; driverData: string }>({
  dataType() {
    return 'inet';
  },
});

export const clientTypeEnum = pgEnum('client_type_enum', ['desktop', 'miniapp', 'bot', 'web']);
export const deviceTypeEnum = pgEnum('device_type_enum', ['switch', 'alarm', 'storage_monitor']);
export const materialEnum = pgEnum('material_enum', ['twig', 'wood', 'stone', 'metal', 'hqm']);

// 1. USERS, RUST+ CREDENTIALS & CLIENT SESSIONS
export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  telegramId: bigint('telegram_id', { mode: 'bigint' }).unique(),
  steamId64: bigint('steam_id64', { mode: 'bigint' }).unique(),
  username: varchar('username', { length: 64 }),
  callVerified: boolean('call_verified').notNull().default(false),
  subscriptionTier: varchar('subscription_tier', { length: 16 }).notNull().default('free'),
  subscriptionExpiresAt: timestamp('subscription_expires_at', { withTimezone: true }),
  timezone: varchar('timezone', { length: 64 }).notNull().default('UTC'),
  alertPrefs: jsonb('alert_prefs')
    .$type<{ quiet_hours: string | null; call_delay_sec: number; toggles?: Record<string, boolean> }>()
    .notNull()
    .default({ quiet_hours: null, call_delay_sec: 15 }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const rustplusCredentials = pgTable('rustplus_credentials', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  fcmCredentialsEnc: bytea('fcm_credentials_enc').notNull(),
  steamAuthEnc: bytea('steam_auth_enc'),
  nonce: bytea('nonce').notNull(),
  isListenerActive: boolean('is_listener_active').notNull().default(true),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const clientSessions = pgTable(
  'client_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    clientType: clientTypeEnum('client_type').notNull(),
    deviceName: varchar('device_name', { length: 100 }),
    refreshTokenHash: varchar('refresh_token_hash', { length: 128 }).notNull().unique(),
    appVersion: varchar('app_version', { length: 32 }),
    overlayConfig: jsonb('overlay_config').$type<Record<string, unknown>>().notNull().default({}),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    isRevoked: boolean('is_revoked').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_sessions_user')
      .on(table.userId, table.clientType)
      .where(sql`${table.isRevoked} = false`),
  ],
);

// 2. RUST+ SERVERS, SMART DEVICES & ALARM RULES
export const rustServers = pgTable(
  'rust_servers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companionId: varchar('companion_id', { length: 64 }).unique(),
    ip: inet('ip'),
    appPort: integer('app_port'),
    battlemetricsId: varchar('battlemetrics_id', { length: 32 }),
    name: varchar('name', { length: 255 }).notNull(),
    mapSeed: bigint('map_seed', { mode: 'bigint' }),
    mapSize: integer('map_size'),
    decayScale: numeric('decay_scale', { precision: 4, scale: 2 }).notNull().default('1.00'),
    lastWipeAt: timestamp('last_wipe_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique('rust_servers_ip_app_port_unique').on(table.ip, table.appPort)],
);

export const userServers = pgTable(
  'user_servers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    serverId: uuid('server_id')
      .notNull()
      .references(() => rustServers.id, { onDelete: 'cascade' }),
    playerTokenEnc: bytea('player_token_enc').notNull(),
    nonce: bytea('nonce').notNull(),
    tgGroupChatId: bigint('tg_group_chat_id', { mode: 'bigint' }),
    isActive: boolean('is_active').notNull().default(true),
    inGameBotEnabled: boolean('in_game_bot_enabled').notNull().default(true),
    eventFilters: jsonb('event_filters')
      .$type<{
        cargo: boolean;
        heli: boolean;
        chinook: boolean;
        oil_rig: boolean;
        vending: boolean;
        afk_minutes: number;
      }>()
      .notNull()
      .default({
        cargo: true,
        heli: true,
        chinook: true,
        oil_rig: true,
        vending: false,
        afk_minutes: 5,
      }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique('user_servers_user_server_unique').on(table.userId, table.serverId)],
);

export const smartDevices = pgTable(
  'smart_devices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userServerId: uuid('user_server_id')
      .notNull()
      .references(() => userServers.id, { onDelete: 'cascade' }),
    entityId: bigint('entity_id', { mode: 'bigint' }).notNull(),
    deviceType: deviceTypeEnum('device_type').notNull(),
    name: varchar('name', { length: 100 }).notNull(),
    chatAlias: varchar('chat_alias', { length: 32 }),
    groupName: varchar('group_name', { length: 64 }),
    posX: real('pos_x'),
    posY: real('pos_y'),
    lastState: jsonb('last_state').$type<Record<string, unknown>>().notNull().default({}),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique('smart_devices_server_entity_unique').on(table.userServerId, table.entityId)],
);

export const alarmRules = pgTable('alarm_rules', {
  id: uuid('id').primaryKey().defaultRandom(),
  deviceId: uuid('device_id')
    .notNull()
    .unique()
    .references(() => smartDevices.id, { onDelete: 'cascade' }),
  isEnabled: boolean('is_enabled').notNull().default(true),
  sendTgPush: boolean('send_tg_push').notNull().default(true),
  desktopSoundKey: varchar('desktop_sound_key', { length: 64 }).default('siren_default'),
  escalateToCall: boolean('escalate_to_call').notNull().default(false),
  callDelaySec: integer('call_delay_sec').notNull().default(15),
  callChainUsers: uuid('call_chain_users').array().notNull().default(sql`'{}'::uuid[]`),
  cooldownSec: integer('cooldown_sec').notNull().default(120),
});

// 3. OSINT & CLAN TRACKING
export const trackedPlayers = pgTable('tracked_players', {
  steamId64: bigint('steam_id64', { mode: 'bigint' }).primaryKey(),
  battlemetricsId: varchar('battlemetrics_id', { length: 32 }).unique(),
  lastKnownName: varchar('last_known_name', { length: 128 }),
  avatarUrl: text('avatar_url'),
  vacBans: integer('vac_bans').notNull().default(0),
  gameBans: integer('game_bans').notNull().default(0),
  estimatedHours: real('estimated_hours'),
  isOnline: boolean('is_online').notNull().default(false),
  currentBmServer: varchar('current_bm_server', { length: 32 }),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
  rawSteamCache: jsonb('raw_steam_cache').$type<Record<string, unknown>>(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const clans = pgTable('clans', {
  id: uuid('id').primaryKey().defaultRandom(),
  ownerUserId: uuid('owner_user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  serverId: uuid('server_id').references(() => rustServers.id, { onDelete: 'set null' }),
  name: varchar('name', { length: 100 }).notNull(),
  tag: varchar('tag', { length: 16 }),
  tagColor: char('tag_color', { length: 7 }).notNull().default('#A855F7'),
  notes: text('notes'),
  notifyTg: boolean('notify_tg').notNull().default(true),
  notifyInGame: boolean('notify_in_game').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const clanMembers = pgTable(
  'clan_members',
  {
    clanId: uuid('clan_id')
      .notNull()
      .references(() => clans.id, { onDelete: 'cascade' }),
    steamId64: bigint('steam_id64', { mode: 'bigint' })
      .notNull()
      .references(() => trackedPlayers.steamId64),
    roleNote: varchar('role_note', { length: 100 }),
    addedAt: timestamp('added_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.clanId, table.steamId64] })],
);

export const clanCollaborators = pgTable(
  'clan_collaborators',
  {
    clanId: uuid('clan_id')
      .notNull()
      .references(() => clans.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: varchar('role', { length: 16 }).notNull().default('editor'),
    addedAt: timestamp('added_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.clanId, table.userId] })],
);

export const serverCollaborators = pgTable(
  'server_collaborators',
  {
    userServerId: uuid('user_server_id')
      .notNull()
      .references(() => userServers.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: varchar('role', { length: 16 }).notNull().default('editor'),
    addedAt: timestamp('added_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.userServerId, table.userId] })],
);

export const subscriptionKeys = pgTable('subscription_keys', {
  id: uuid('id').primaryKey().defaultRandom(),
  codeHash: varchar('code_hash', { length: 128 }).notNull().unique(),
  codeHint: varchar('code_hint', { length: 32 }).notNull(),
  tier: varchar('tier', { length: 16 }).notNull().default('pro'),
  durationDays: integer('duration_days').notNull(),
  redeemedByUserId: uuid('redeemed_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  redeemedAt: timestamp('redeemed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const playerSessions = pgTable(
  'player_sessions',
  {
    id: bigserial('id', { mode: 'bigint' }).primaryKey(),
    steamId64: bigint('steam_id64', { mode: 'bigint' })
      .notNull()
      .references(() => trackedPlayers.steamId64, { onDelete: 'cascade' }),
    bmServer: varchar('bm_server', { length: 32 }).notNull(),
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull(),
    leftAt: timestamp('left_at', { withTimezone: true }),
  },
  (table) => [index('idx_sessions_player_time').on(table.steamId64, table.joinedAt)],
);

// 4. UTILITIES (DECAY, GENETICS) & ALERT LOGS
export const decayTimers = pgTable(
  'decay_timers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userServerId: uuid('user_server_id')
      .notNull()
      .references(() => userServers.id, { onDelete: 'cascade' }),
    label: varchar('label', { length: 100 }),
    material: materialEnum('material').notNull(),
    currentHp: integer('current_hp').notNull(),
    posX: real('pos_x'),
    posY: real('pos_y'),
    gridCell: varchar('grid_cell', { length: 8 }),
    decaysAt: timestamp('decays_at', { withTimezone: true }).notNull(),
    notifyBeforeM: integer('notify_before_m').notNull().default(15),
    isNotified: boolean('is_notified').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_decay_active')
      .on(table.decaysAt)
      .where(sql`${table.isNotified} = false`),
  ],
);

export const plantClones = pgTable('plant_clones', {
  id: uuid('id').primaryKey().defaultRandom(),
  userServerId: uuid('user_server_id')
    .notNull()
    .references(() => userServers.id, { onDelete: 'cascade' }),
  cropType: varchar('crop_type', { length: 32 }).notNull(),
  genes: char('genes', { length: 6 }).notNull(),
  quantity: integer('quantity').notNull().default(1),
  source: varchar('source', { length: 16 }).notNull().default('manual'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const alertLogs = pgTable(
  'alert_logs',
  {
    id: bigserial('id', { mode: 'bigint' }).primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    serverId: uuid('server_id').references(() => rustServers.id, { onDelete: 'set null' }),
    deviceId: uuid('device_id').references(() => smartDevices.id, { onDelete: 'set null' }),
    alertType: varchar('alert_type', { length: 32 }).notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    ackByUserId: uuid('ack_by_user_id').references(() => users.id),
    ackAt: timestamp('ack_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_alerts_unack')
      .on(table.userId, table.createdAt)
      .where(sql`${table.ackAt} is null`),
  ],
);

// 5. AUTOMATION SCENARIOS & VENDING MONITOR
export const automationScenarios = pgTable(
  'automation_scenarios',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userServerId: uuid('user_server_id')
      .notNull()
      .references(() => userServers.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 100 }).notNull(),
    triggerType: varchar('trigger_type', { length: 32 }).notNull(), // 'smart_alarm' | 'storage_low' | 'teammate_death'
    triggerDeviceId: uuid('trigger_device_id').references(() => smartDevices.id, { onDelete: 'set null' }),
    actionType: varchar('action_type', { length: 32 }).notNull(), // 'device_toggle' | 'group_toggle'
    targetDeviceId: uuid('target_device_id').references(() => smartDevices.id, { onDelete: 'set null' }),
    targetGroupName: varchar('target_group_name', { length: 64 }),
    targetValue: boolean('target_value').notNull().default(true),
    isEnabled: boolean('is_enabled').notNull().default(true),
    cooldownSec: integer('cooldown_sec').notNull().default(60),
    lastTriggeredAt: timestamp('last_triggered_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_scenarios_user_server').on(table.userServerId, table.triggerType)],
);

export const vendingAlerts = pgTable(
  'vending_alerts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    serverId: uuid('server_id')
      .notNull()
      .references(() => rustServers.id, { onDelete: 'cascade' }),
    itemId: integer('item_id'),
    itemName: varchar('item_name', { length: 128 }),
    maxPrice: integer('max_price'),
    currencyItemId: integer('currency_item_id'),
    minStock: integer('min_stock').notNull().default(1),
    isEnabled: boolean('is_enabled').notNull().default(true),
    notifyTg: boolean('notify_tg').notNull().default(true),
    lastNotifiedKey: varchar('last_notified_key', { length: 256 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_vending_alerts_server').on(table.serverId, table.isEnabled)],
);
