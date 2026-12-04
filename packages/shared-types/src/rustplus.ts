import { z } from 'zod';

export const RustPlusCmdSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('DEVICE_TOGGLE'),
    reqId: z.string().uuid(),
    userServerId: z.string().uuid(),
    serverId: z.string().uuid(),
    entityId: z.string(),
    value: z.boolean().optional(),
  }),
  z.object({
    type: z.literal('SEND_TEAM_CHAT'),
    reqId: z.string().uuid(),
    userServerId: z.string().uuid(),
    serverId: z.string().uuid(),
    message: z.string().min(1).max(128),
  }),
  z.object({
    type: z.literal('RELOAD_SERVER_LINK'),
    reqId: z.string().uuid(),
    userServerId: z.string().uuid(),
    serverId: z.string().uuid(),
  }),
  z.object({
    type: z.literal('FCM_CONTROL'),
    reqId: z.string().uuid(),
    userId: z.string().uuid(),
    action: z.enum(['start', 'stop']),
  }),
]);

export type RustPlusCmd = z.infer<typeof RustPlusCmdSchema>;

export const FanoutEventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('MAP_EVENT'),
    serverId: z.string().uuid(),
    eventKind: z.enum(['cargo', 'heli', 'chinook', 'crate', 'explosion']),
    x: z.number(),
    y: z.number(),
    ts: z.number().int(),
  }),
  z.object({
    type: z.literal('DEVICE_STATE_CHANGED'),
    serverId: z.string().uuid(),
    userServerId: z.string().uuid(),
    entityId: z.string(),
    value: z.boolean(),
    ts: z.number().int(),
  }),
  z.object({
    type: z.literal('SMART_ALARM_TRIGGERED'),
    serverId: z.string().uuid(),
    userServerId: z.string().uuid(),
    entityId: z.string(),
    source: z.enum(['ws', 'fcm']),
    alertLogId: z.string().optional(),
    title: z.string().optional(),
    body: z.string().optional(),
    ts: z.number().int(),
  }),
  z.object({
    type: z.literal('TEAM_AFK_CHANGED'),
    serverId: z.string().uuid(),
    userServerId: z.string().uuid(),
    steamId: z.string(),
    name: z.string(),
    isAfk: z.boolean(),
    afkSeconds: z.number().int().nonnegative(),
    ts: z.number().int(),
  }),
  z.object({
    type: z.literal('PAIRING_COMPLETED'),
    userId: z.string().uuid(),
    kind: z.enum(['server', 'entity']),
    serverId: z.string().uuid().optional(),
    entityId: z.string().optional(),
    ts: z.number().int(),
  }),
  z.object({
    type: z.literal('CLAN_PLAYER_STATUS'),
    clanId: z.string().uuid(),
    clanName: z.string(),
    telegramId: z.string(),
    steamId64: z.string(),
    personaName: z.string(),
    isOnline: z.boolean(),
    ts: z.number().int(),
  }),
  z.object({
    type: z.literal('DECAY_SOON'),
    timerId: z.string().uuid(),
    telegramId: z.string(),
    label: z.string(),
    gridCell: z.string().nullable(),
    minutesLeft: z.number().int().nonnegative(),
    ts: z.number().int(),
  }),
  z.object({
    type: z.literal('STORAGE_LOW'),
    serverId: z.string().uuid(),
    userServerId: z.string().uuid(),
    entityId: z.string(),
    deviceName: z.string(),
    hoursLeft: z.number().nonnegative(),
    ts: z.number().int(),
  }),
  z.object({
    type: z.literal('VENDING_MATCH'),
    serverId: z.string().uuid(),
    userId: z.string().uuid(),
    telegramId: z.string(),
    shopName: z.string(),
    itemName: z.string(),
    quantity: z.number().int().positive(),
    costPerItem: z.number().int().nonnegative(),
    currencyName: z.string(),
    amountInStock: z.number().int().nonnegative(),
    x: z.number(),
    y: z.number(),
    ts: z.number().int(),
  }),
]);

export type FanoutEvent = z.infer<typeof FanoutEventSchema>;

export const ServerInfoCacheSchema = z.object({
  name: z.string(),
  players: z.number().int().nonnegative(),
  maxPlayers: z.number().int().nonnegative(),
  queuedPlayers: z.number().int().nonnegative(),
  seed: z.number().int().optional(),
  mapSize: z.number().int().optional(),
  updatedAt: z.number().int(),
});

export type ServerInfoCache = z.infer<typeof ServerInfoCacheSchema>;

export const ServerMarkersCacheSchema = z.object({
  updatedAt: z.number().int(),
  markers: z.array(
    z.object({
      id: z.number(),
      type: z.number().int(),
      x: z.number(),
      y: z.number(),
      name: z.string().optional(),
    }),
  ),
});

export type ServerMarkersCache = z.infer<typeof ServerMarkersCacheSchema>;

export const TeamMemberAfkSchema = z.object({
  steamId: z.string(),
  name: z.string(),
  isOnline: z.boolean(),
  isAlive: z.boolean(),
  x: z.number(),
  y: z.number(),
  lastMovedAt: z.number().int(),
  afkSeconds: z.number().int().nonnegative(),
  isAfk: z.boolean(),
});

export const TeamAfkCacheSchema = z.object({
  updatedAt: z.number().int(),
  members: z.array(TeamMemberAfkSchema),
});

export type TeamAfkCache = z.infer<typeof TeamAfkCacheSchema>;
