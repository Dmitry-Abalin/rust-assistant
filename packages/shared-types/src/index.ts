import { z } from 'zod';

export const RedisKeys = {
  serverMarkers: (serverId: string) => `rust:srv:${serverId}:markers`,
  serverInfo: (serverId: string) => `rust:srv:${serverId}:info`,
  serverMap: (serverId: string) => `rust:srv:${serverId}:map`,
  serverRustplusMap: (serverId: string) => `rust:srv:${serverId}:rustplus_map`,
  serverTeam: (serverId: string, linkId: string) => `rust:srv:${serverId}:team:${linkId}`,
  storageHistory: (userServerId: string, entityId: string) => `rust:storage:${userServerId}:${entityId}`,
  vendingDedup: (alertId: string) => `rust:vending:dedup:${alertId}`,
  fcmDedup: (persistentId: string) => `rust:fcm:dedup:${persistentId}`,
  alertPrefs: (telegramId: string) => `cache:alerts:prefs:${telegramId}`,
  osintSteam: (steamId64: string) => `cache:osint:steam:${steamId64}`,
  pairCode: (code: string) => `pair:code:${code}`,
  rateLimit: (scope: string, id: string) => `ratelimit:${scope}:${id}`,
  lock: (resource: string, id: string) => `lock:${resource}:${id}`,
} as const;

export const AlertTogglesSchema = z.object({
  smart_alarm: z.boolean().default(true),
  cargo: z.boolean().default(true),
  heli: z.boolean().default(true),
  chinook: z.boolean().default(true),
  oil_rig: z.boolean().default(true),
  vending: z.boolean().default(false),
  afk: z.boolean().default(true),
  teammate_death: z.boolean().default(true),
  clan_online: z.boolean().default(true),
  decay_soon: z.boolean().default(true),
});

export type AlertToggles = z.infer<typeof AlertTogglesSchema>;

export const DEFAULT_ALERT_TOGGLES: AlertToggles = AlertTogglesSchema.parse({});

export const AlertPreferencesSchema = z.object({
  quiet_hours: z.string().nullable().default(null),
  call_delay_sec: z.number().int().min(0).max(300).default(15),
  toggles: AlertTogglesSchema.default(DEFAULT_ALERT_TOGGLES),
});

export type AlertPreferences = z.infer<typeof AlertPreferencesSchema>;

export const PubSubChannels = {
  rustplusCmd: 'pubsub:rustplus:cmd',
  eventsFanout: 'pubsub:events:fanout',
} as const;

export const ApiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.record(z.string(), z.unknown()).optional(),
  }),
});

export type ApiErrorResponse = z.infer<typeof ApiErrorSchema>;

export const WsEnvelopeSchema = z.object({
  type: z.string(),
  req_id: z.string().uuid(),
  ts: z.number().int(),
  payload: z.record(z.string(), z.unknown()),
});

export type WsEnvelope = z.infer<typeof WsEnvelopeSchema>;

export const OsintBattleMetricsBlockSchema = z.object({
  available: z.boolean(),
  status: z.enum(['live', 'stub', 'locked']),
  note: z.string().optional(),
  knownNames: z.array(z.string()).optional(),
  recentServers: z.array(z.object({ name: z.string(), lastSeen: z.string() })).optional(),
  peakHoursUtc: z.string().optional(),
});

export const OsintAiAnalysisSchema = z.object({
  available: z.boolean(),
  status: z.enum(['live', 'stub', 'locked', 'quota_exceeded']),
  remainingToday: z.number().int().min(0).optional(),
  dailyLimit: z.number().int().min(0).optional(),
  riskLevel: z.enum(['low', 'medium', 'high']).optional(),
  summary: z.string().optional(),
  raidWindowHint: z.string().optional(),
  playstyle: z.string().optional(),
  cached: z.boolean().optional(),
});

export type OsintAiAnalysis = z.infer<typeof OsintAiAnalysisSchema>;

export const OsintDossierSchema = z.object({
  steamId64: z.string().regex(/^\d{17}$/),
  battlemetricsId: z.string().nullable(),
  personaName: z.string(),
  avatarUrl: z.string().nullable(),
  vacBans: z.number().int().min(0),
  gameBans: z.number().int().min(0),
  estimatedHours: z.number().nullable(),
  isOnline: z.boolean(),
  currentServerName: z.string().nullable(),
  lastSeenAt: z.string().nullable(),
  source: z.enum(['live', 'cache', 'mock']),
  tier: z.enum(['free', 'pro', 'clan', 'clan_plus']).optional(),
  a2sOnline: z
    .object({
      serverName: z.string(),
      ip: z.string(),
      port: z.number().int(),
      players: z.number().int(),
      maxPlayers: z.number().int(),
      matchedPlayerName: z.string().optional(),
      durationSec: z.number().int().optional(),
    })
    .nullable()
    .optional(),
  battlemetrics: OsintBattleMetricsBlockSchema.optional(),
});

export type OsintDossier = z.infer<typeof OsintDossierSchema>;

export const PairCodeResponseSchema = z.object({
  code: z.string().regex(/^\d{6}$/),
  expiresInSeconds: z.number().int().positive(),
});

export type PairCodeResponse = z.infer<typeof PairCodeResponseSchema>;

export * from './rustplus.js';
export * from './raid.js';
export * from './cameras.js';
