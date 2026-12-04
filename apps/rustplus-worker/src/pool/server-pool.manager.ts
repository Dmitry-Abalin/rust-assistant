import type { RustPlusMessage } from '@liamcottle/rustplus.js';
import { eq, rustplusCredentials, rustServers, smartDevices, users, userServers, type Database } from '@rust-saas/db';
import {
  RedisKeys,
  type RustPlusCmd,
  type ServerInfoCache,
  type ServerMarkersCache,
  type TeamAfkCache,
} from '@rust-saas/shared-types';
import { workerEnv } from '../config/env.js';
import { ChatRouter } from '../chat/chat.router.js';
import { decryptSecret } from '../infra/crypto.js';
import { recordSmartAlarmAndQueueCall } from '../alerts/dispatch-alarm.js';
import {
  evaluateVendingAlerts,
  executeAutomationScenarios,
  pollStorageMonitorsForLink,
} from '../automation/rules-engine.js';
import { logger, publishFanoutEvent, redisCache } from '../infra/redis.js';
import { RustPlusConnection } from './rustplus-connection.js';

interface ServerBucket {
  serverId: string;
  companionId: string | null;
  ip: string | null;
  appPort: number | null;
  connections: Map<string, RustPlusConnection>;
  leaderLinkId: string | null;
  knownMarkerIds: Set<number>;
}

export class ServerPoolManager {
  private readonly servers = new Map<string, ServerBucket>();
  private readonly linkToServer = new Map<string, string>();
  private readonly afkMemory = new Map<string, Map<string, { x: number; y: number; lastMovedAt: number; wasAfk: boolean }>>();
  private readonly chatRouter = new ChatRouter();
  private markersTimer: NodeJS.Timeout | null = null;
  private teamTimer: NodeJS.Timeout | null = null;

  constructor(private readonly db: Database) {}

  async start(): Promise<void> {
    await this.loadAllActiveLinks();
    this.markersTimer = setInterval(() => void this.pollAllServers(), workerEnv.RUSTPLUS_MARKERS_POLL_MS);
    this.teamTimer = setInterval(() => void this.pollAllTeams(), workerEnv.RUSTPLUS_TEAM_POLL_MS);
    logger.info(
      { service: 'rustplus-worker', servers: this.servers.size, links: this.linkToServer.size },
      'ServerPoolManager started',
    );
  }

  async loadAllActiveLinks(): Promise<void> {
    const rows = await this.db
      .select({
        linkId: userServers.id,
        serverId: rustServers.id,
        companionId: rustServers.companionId,
        ip: rustServers.ip,
        appPort: rustServers.appPort,
        playerTokenEnc: userServers.playerTokenEnc,
        nonce: userServers.nonce,
        steamId64: users.steamId64,
        fcmCredentialsEnc: rustplusCredentials.fcmCredentialsEnc,
        fcmNonce: rustplusCredentials.nonce,
      })
      .from(userServers)
      .innerJoin(rustServers, eq(userServers.serverId, rustServers.id))
      .innerJoin(users, eq(userServers.userId, users.id))
      .leftJoin(rustplusCredentials, eq(rustplusCredentials.userId, users.id))
      .where(eq(userServers.isActive, true));

    for (const row of rows) {
      if (!row.steamId64) continue;
      const playerToken = decryptSecret(row.playerTokenEnc, row.nonce);
      let authToken: string | null = null;
      if (row.fcmCredentialsEnc && row.fcmNonce) {
        try {
          const creds = JSON.parse(decryptSecret(row.fcmCredentialsEnc, row.fcmNonce)) as {
            rustplus_auth_token?: string;
          };
          authToken = creds.rustplus_auth_token ?? null;
        } catch {
          // ignore malformed fcm credentials
        }
      }
      this.attachConnection({
        serverId: row.serverId,
        userServerId: row.linkId,
        companionId: row.companionId,
        authToken,
        ip: row.ip,
        appPort: row.appPort,
        steamId64: String(row.steamId64),
        playerToken,
      });
    }
  }

  attachConnection(opts: {
    serverId: string;
    userServerId: string;
    companionId?: string | null;
    authToken?: string | null;
    ip?: string | null;
    appPort?: number | null;
    steamId64: string;
    playerToken: string;
  }): void {
    let bucket = this.servers.get(opts.serverId);
    if (!bucket) {
      bucket = {
        serverId: opts.serverId,
        companionId: opts.companionId ?? null,
        ip: opts.ip ?? null,
        appPort: opts.appPort ?? null,
        connections: new Map(),
        leaderLinkId: null,
        knownMarkerIds: new Set(),
      };
      this.servers.set(opts.serverId, bucket);
    }

    const existing = bucket.connections.get(opts.userServerId);
    if (existing) existing.destroy();

    const conn = new RustPlusConnection(opts);
    conn.on('message', (msg: RustPlusMessage) => void this.handleBroadcast(conn, msg));
    conn.on('connected', () => {
      if (!bucket) return;
      if (!bucket.leaderLinkId || !bucket.connections.get(bucket.leaderLinkId)?.isConnected()) {
        bucket.leaderLinkId = opts.userServerId;
      }
      if (bucket.leaderLinkId === opts.userServerId) {
        void this.pollBucket(bucket);
      }
    });
    conn.on('disconnected', () => {
      if (bucket && bucket.leaderLinkId === opts.userServerId) {
        bucket.leaderLinkId = this.pickLeader(bucket);
      }
    });

    bucket.connections.set(opts.userServerId, conn);
    this.linkToServer.set(opts.userServerId, opts.serverId);
    if (!bucket.leaderLinkId) {
      bucket.leaderLinkId = opts.userServerId;
    }
    conn.connect();
  }

  private pickLeader(bucket: ServerBucket): string | null {
    for (const [linkId, c] of bucket.connections) {
      if (c.isConnected()) return linkId;
    }
    return bucket.connections.keys().next().value ?? null;
  }

  private async handleBroadcast(conn: RustPlusConnection, msg: RustPlusMessage): Promise<void> {
    const teamMsg = msg.broadcast?.teamMessage?.message;
    if (teamMsg?.message && teamMsg.steamId) {
      await this.chatRouter.handleTeamMessage(conn, String(teamMsg.steamId), teamMsg.message);
    }

    const entityChanged = msg.broadcast?.entityChanged;
    if (entityChanged?.entityId !== undefined) {
      const entityIdStr = String(entityChanged.entityId);
      const val = Boolean(entityChanged.payload?.value);
      await publishFanoutEvent({
        type: 'DEVICE_STATE_CHANGED',
        serverId: conn.opts.serverId,
        userServerId: conn.opts.userServerId,
        entityId: entityIdStr,
        value: val,
        ts: Math.floor(Date.now() / 1000),
      });

      const [dev] = await this.db
        .select({ id: smartDevices.id, deviceType: smartDevices.deviceType, name: smartDevices.name })
        .from(smartDevices)
        .where(eq(smartDevices.entityId, BigInt(entityIdStr)))
        .limit(1);

      if (dev?.deviceType === 'alarm' && val) {
        const alertLogId = await recordSmartAlarmAndQueueCall(this.db, {
          userServerId: conn.opts.userServerId,
          serverId: conn.opts.serverId,
          deviceId: dev.id,
          entityId: entityIdStr,
          source: 'ws',
          title: `Smart Alarm: ${dev.name}`,
        });

        await publishFanoutEvent({
          type: 'SMART_ALARM_TRIGGERED',
          serverId: conn.opts.serverId,
          userServerId: conn.opts.userServerId,
          entityId: entityIdStr,
          source: 'ws',
          ...(alertLogId ? { alertLogId } : {}),
          title: `Smart Alarm: ${dev.name}`,
          ts: Math.floor(Date.now() / 1000),
        });

        await executeAutomationScenarios(this.db, conn, {
          serverId: conn.opts.serverId,
          userServerId: conn.opts.userServerId,
          triggerType: 'smart_alarm',
          triggerDeviceId: dev.id,
        });
      }
    }
  }

  private rotateLeader(bucket: ServerBucket, failedLinkId: string): string | null {
    const keys = Array.from(bucket.connections.keys());
    const startIdx = keys.indexOf(failedLinkId);
    for (let offset = 1; offset <= keys.length; offset++) {
      const candidate = keys[(startIdx + offset) % keys.length]!;
      if (candidate !== failedLinkId && bucket.connections.get(candidate)?.isConnected()) {
        return candidate;
      }
    }
    return failedLinkId;
  }

  private async pollAllServers(): Promise<void> {
    for (const bucket of this.servers.values()) {
      await this.pollBucket(bucket);
    }
  }

  private async pollBucket(bucket: ServerBucket): Promise<void> {
    const leaderId = bucket.leaderLinkId ?? this.pickLeader(bucket);
    if (!leaderId) return;
    bucket.leaderLinkId = leaderId;
    const conn = bucket.connections.get(leaderId);
    if (!conn || !conn.isConnected()) {
      bucket.leaderLinkId = this.pickLeader(bucket);
      return;
    }

    try {
      const [info, markers] = await Promise.all([conn.getInfo(), conn.getMapMarkers()]);
      const now = Math.floor(Date.now() / 1000);

      const infoCache: ServerInfoCache = { ...info, updatedAt: now };
      await redisCache.set(RedisKeys.serverInfo(bucket.serverId), JSON.stringify(infoCache), 'EX', 30);

      const hasRustplusMap = await redisCache.exists(RedisKeys.serverRustplusMap(bucket.serverId));
      if (!hasRustplusMap) {
        const rpMap = await conn.getMap().catch(() => null);
        if (rpMap) {
          await redisCache.set(RedisKeys.serverRustplusMap(bucket.serverId), JSON.stringify(rpMap), 'EX', 1800);
        }
      }

      if (info.seed || info.mapSize) {
        await this.db
          .update(rustServers)
          .set({
            name: info.name,
            ...(info.seed ? { mapSeed: BigInt(info.seed) } : {}),
            ...(info.mapSize ? { mapSize: info.mapSize } : {}),
            updatedAt: new Date(),
          })
          .where(eq(rustServers.id, bucket.serverId));
      }

      const markersCache: ServerMarkersCache = { updatedAt: now, markers };
      await redisCache.set(RedisKeys.serverMarkers(bucket.serverId), JSON.stringify(markersCache), 'EX', 25);

      for (const m of markers) {
        if (!bucket.knownMarkerIds.has(m.id)) {
          bucket.knownMarkerIds.add(m.id);
          const eventKind =
            m.type === 5 ? 'cargo' : m.type === 8 ? 'heli' : m.type === 4 ? 'chinook' : m.type === 6 ? 'crate' : null;
          if (eventKind) {
            await publishFanoutEvent({
              type: 'MAP_EVENT',
              serverId: bucket.serverId,
              eventKind,
              x: m.x,
              y: m.y,
              ts: now,
            });
          }
        }
      }

      await evaluateVendingAlerts(this.db, bucket.serverId, markers);
    } catch (err) {
      const nextLeader = this.rotateLeader(bucket, leaderId);
      bucket.leaderLinkId = nextLeader;
      logger.warn(
        {
          service: 'rustplus-worker',
          serverId: bucket.serverId,
          leaderId,
          nextLeader,
          err: err instanceof Error ? err.message : String(err),
        },
        'Server leader poll failed',
      );
    }
  }

  private async pollAllTeams(): Promise<void> {
    const now = Math.floor(Date.now() / 1000);
    for (const bucket of this.servers.values()) {
      for (const [linkId, conn] of bucket.connections) {
        if (!conn.isConnected()) continue;
        try {
          const team = await conn.getTeamInfo();
          let mem = this.afkMemory.get(linkId);
          if (!mem) {
            mem = new Map();
            this.afkMemory.set(linkId, mem);
          }

          const members = team.members.map((m) => {
            const prev = mem.get(m.steamId);
            const moved = !prev || Math.hypot(m.x - prev.x, m.y - prev.y) >= 1.5;
            const lastMovedAt = moved || !m.isOnline || !m.isAlive ? now : prev.lastMovedAt;
            const afkSeconds = m.isOnline && m.isAlive ? Math.max(0, now - lastMovedAt) : 0;
            const isAfk = afkSeconds >= 300;
            mem.set(m.steamId, { x: m.x, y: m.y, lastMovedAt, wasAfk: isAfk });

            if (prev && prev.wasAfk !== isAfk) {
              void publishFanoutEvent({
                type: 'TEAM_AFK_CHANGED',
                serverId: bucket.serverId,
                userServerId: linkId,
                steamId: m.steamId,
                name: m.name,
                isAfk,
                afkSeconds,
                ts: now,
              });
            }
            return { ...m, lastMovedAt, afkSeconds, isAfk };
          });

          const payload: TeamAfkCache = { updatedAt: now, members };
          await redisCache.set(RedisKeys.serverTeam(bucket.serverId, linkId), JSON.stringify(payload), 'EX', 60);

          await pollStorageMonitorsForLink(this.db, conn, {
            serverId: bucket.serverId,
            userServerId: linkId,
          });
        } catch {
          // ignore transient team poll error
        }
      }
    }
  }

  async handleCommand(cmd: RustPlusCmd): Promise<void> {
    if (cmd.type === 'DEVICE_TOGGLE') {
      const bucket = this.servers.get(cmd.serverId);
      const conn = bucket?.connections.get(cmd.userServerId);
      if (!conn) return;
      let nextVal = cmd.value;
      if (nextVal === undefined) {
        const cur = await conn.getEntityInfo(cmd.entityId);
        nextVal = !(cur.value ?? false);
      }
      await conn.setEntityValue(cmd.entityId, nextVal);
      await publishFanoutEvent({
        type: 'DEVICE_STATE_CHANGED',
        serverId: cmd.serverId,
        userServerId: cmd.userServerId,
        entityId: cmd.entityId,
        value: nextVal,
        ts: Math.floor(Date.now() / 1000),
      });
    } else if (cmd.type === 'SEND_TEAM_CHAT') {
      const bucket = this.servers.get(cmd.serverId);
      const conn = bucket?.connections.get(cmd.userServerId);
      if (conn) await conn.sendTeamMessage(cmd.message);
    } else if (cmd.type === 'RELOAD_SERVER_LINK') {
      await this.loadAllActiveLinks();
    }
  }

  stop(): void {
    if (this.markersTimer) clearInterval(this.markersTimer);
    if (this.teamTimer) clearInterval(this.teamTimer);
    for (const bucket of this.servers.values()) {
      for (const conn of bucket.connections.values()) {
        conn.destroy();
      }
    }
    this.servers.clear();
    this.linkToServer.clear();
  }
}
