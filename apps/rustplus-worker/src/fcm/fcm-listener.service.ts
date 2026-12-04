import { createRequire } from 'node:module';
import type { PushReceiverNotification } from '@liamcottle/push-receiver/src/client';
import { and, eq, rustplusCredentials, rustServers, smartDevices, users, userServers, type Database } from '@rust-saas/db';
import { RedisKeys } from '@rust-saas/shared-types';
import { decryptSecret, encryptSecret } from '../infra/crypto.js';
import { recordSmartAlarmAndQueueCall } from '../alerts/dispatch-alarm.js';
import { logger, publishFanoutEvent, redisCache } from '../infra/redis.js';
import type { ServerPoolManager } from '../pool/server-pool.manager.js';

const require = createRequire(import.meta.url);
const PushReceiverClient = require('@liamcottle/push-receiver/src/client') as new (
  androidId: string | number,
  securityToken: string | number,
  persistentIds: string[],
) => {
  on(event: 'ON_DATA_RECEIVED', listener: (data: PushReceiverNotification) => void): void;
  connect(): Promise<void>;
  destroy(): void;
};

export interface FcmNotificationPayload {
  persistentId?: string;
  data?: {
    channelId?: string;
    title?: string;
    message?: string;
    body?: string;
  };
}

export class FcmListenerService {
  private readonly clients = new Map<string, { destroy: () => void }>();
  private readonly userAuthTokens = new Map<string, string>();

  constructor(
    private readonly db: Database,
    private readonly poolManager: ServerPoolManager,
  ) {}

  async start(): Promise<void> {
    const rows = await this.db
      .select({
        userId: rustplusCredentials.userId,
        fcmCredentialsEnc: rustplusCredentials.fcmCredentialsEnc,
        nonce: rustplusCredentials.nonce,
      })
      .from(rustplusCredentials)
      .where(eq(rustplusCredentials.isListenerActive, true));

    for (const row of rows) {
      await this.startUserListener(row.userId, row.fcmCredentialsEnc, row.nonce);
    }

    logger.info({ service: 'rustplus-worker', fcmListeners: this.clients.size }, 'FcmListenerService initialized');
  }

  async handleControl(userId: string, action: 'start' | 'stop'): Promise<void> {
    if (action === 'stop') {
      this.stopUserListener(userId);
      return;
    }

    const [row] = await this.db
      .select({
        userId: rustplusCredentials.userId,
        fcmCredentialsEnc: rustplusCredentials.fcmCredentialsEnc,
        nonce: rustplusCredentials.nonce,
      })
      .from(rustplusCredentials)
      .where(eq(rustplusCredentials.userId, userId))
      .limit(1);

    if (row) {
      await this.startUserListener(row.userId, row.fcmCredentialsEnc, row.nonce);
    }
  }

  private stopUserListener(userId: string): void {
    const existing = this.clients.get(userId);
    if (existing) {
      existing.destroy();
      this.clients.delete(userId);
      logger.info({ service: 'rustplus-worker', userId }, 'Stopped FCM listener');
    }
  }

  private async startUserListener(userId: string, enc: Buffer, nonce: Buffer): Promise<void> {
    this.stopUserListener(userId);

    try {
      const creds = JSON.parse(decryptSecret(enc, nonce)) as {
        gcm?: { androidId?: string | number; securityToken?: string | number };
        rustplus_auth_token?: string;
      };
      if (creds.rustplus_auth_token) {
        this.userAuthTokens.set(userId, creds.rustplus_auth_token);
        void this.syncHistoryServers(userId, creds.rustplus_auth_token);
      }
      const androidId = creds.gcm?.androidId;
      const securityToken = creds.gcm?.securityToken;
      if (!androidId || !securityToken) {
        throw new Error('Missing gcm.androidId or gcm.securityToken');
      }

      const client = new PushReceiverClient(androidId, securityToken, []);
      client.on('ON_DATA_RECEIVED', (notification) => {
        const dataMap: Record<string, string> = {};
        for (const kv of notification.appData ?? []) {
          if (kv.key && kv.value !== undefined) dataMap[kv.key] = kv.value;
        }
        logger.info(
          { service: 'rustplus-worker', userId, persistentId: notification.persistentId, dataMap },
          'FCM ON_DATA_RECEIVED',
        );
        void this.handlePushNotification(userId, {
          ...(notification.persistentId ? { persistentId: notification.persistentId } : {}),
          data: {
            ...(dataMap['channelId'] ? { channelId: dataMap['channelId'] } : {}),
            ...(dataMap['title'] ? { title: dataMap['title'] } : {}),
            ...(dataMap['message'] ? { message: dataMap['message'] } : {}),
            ...(dataMap['body'] ? { body: dataMap['body'] } : {}),
          },
        });
      });

      this.clients.set(userId, client);
      await client.connect();
      logger.info({ service: 'rustplus-worker', userId }, 'Connected live FCM PushReceiverClient');
    } catch (err) {
      logger.warn(
        { service: 'rustplus-worker', userId, err: err instanceof Error ? err.message : String(err) },
        'Failed to start FCM listener',
      );
    }
  }

  async handlePushNotification(userId: string, payload: FcmNotificationPayload): Promise<void> {
    const persistentId = payload.persistentId;
    if (persistentId) {
      const dedupOk = await redisCache.set(RedisKeys.fcmDedup(persistentId), '1', 'EX', 300, 'NX');
      if (dedupOk !== 'OK') return;
    }

    const channelId = payload.data?.channelId;
    const bodyRaw = payload.data?.body ?? payload.data?.message;
    if (!bodyRaw) return;

    let looksLikePairing = channelId === 'pairing';
    if (!looksLikePairing && bodyRaw.startsWith('{')) {
      try {
        const probe = JSON.parse(bodyRaw) as Record<string, unknown>;
        if (probe['type'] === 'server' || probe['type'] === 'entity' || (probe['ip'] && probe['port'])) {
          looksLikePairing = true;
        }
      } catch {
        // not JSON
      }
    }

    if (looksLikePairing) {
      const parsed = JSON.parse(bodyRaw) as {
        id?: string;
        type?: string;
        ip?: string;
        port?: string | number;
        name?: string;
        playerId?: string;
        playerToken?: string | number;
        entityId?: string | number;
        entityName?: string;
        entityType?: string | number;
      };

      if (parsed.type === 'server' && (parsed.id || (parsed.ip && parsed.port))) {
        await this.upsertPairedServer(userId, parsed);
      } else if (parsed.type === 'server' && parsed.playerToken !== undefined) {
        logger.warn(
          { service: 'rustplus-worker', userId, serverName: parsed.name },
          'Server pairing FCM missing both companionId and ip/port',
        );
      } else if (parsed.type === 'entity' && parsed.entityId) {
        let userServerId: string | null = null;
        if (parsed.id && parsed.playerToken !== undefined) {
          userServerId = await this.upsertPairedServer(userId, parsed, false);
        }
        if (!userServerId && parsed.id) {
          const [matched] = await this.db
            .select({ id: userServers.id })
            .from(userServers)
            .innerJoin(rustServers, eq(userServers.serverId, rustServers.id))
            .where(and(eq(userServers.userId, userId), eq(rustServers.companionId, parsed.id)))
            .limit(1);
          userServerId = matched?.id ?? null;
        }
        if (!userServerId) {
          const [fallbackLink] = await this.db
            .select({ id: userServers.id })
            .from(userServers)
            .where(eq(userServers.userId, userId))
            .limit(1);
          userServerId = fallbackLink?.id ?? null;
        }

        if (userServerId) {
          const deviceType =
            Number(parsed.entityType) === 2 ? 'alarm' : Number(parsed.entityType) === 3 ? 'storage_monitor' : 'switch';
          await this.db
            .insert(smartDevices)
            .values({
              userServerId,
              entityId: BigInt(parsed.entityId),
              deviceType,
              name: parsed.entityName ?? `Device ${parsed.entityId}`,
            })
            .onConflictDoNothing();

          await publishFanoutEvent({
            type: 'PAIRING_COMPLETED',
            userId,
            kind: 'entity',
            entityId: String(parsed.entityId),
            ts: Math.floor(Date.now() / 1000),
          });
        }
      }
    } else if (channelId === 'alarm') {
      const [u] = await this.db.select({ id: users.id }).from(users).where(eq(users.id, userId)).limit(1);
      if (!u) return;
      const [userLink] = await this.db
        .select({ id: userServers.id, serverId: userServers.serverId })
        .from(userServers)
        .where(eq(userServers.userId, userId))
        .limit(1);
      if (!userLink) return;

      const alertLogId = await recordSmartAlarmAndQueueCall(this.db, {
        userServerId: userLink.id,
        serverId: userLink.serverId,
        entityId: '0',
        source: 'fcm',
        title: payload.data?.title ?? 'Smart Alarm',
        body: bodyRaw,
      });

      await publishFanoutEvent({
        type: 'SMART_ALARM_TRIGGERED',
        serverId: userLink.serverId,
        userServerId: userLink.id,
        entityId: '0',
        source: 'fcm',
        ...(alertLogId ? { alertLogId } : {}),
        title: payload.data?.title ?? 'Smart Alarm',
        body: bodyRaw,
        ts: Math.floor(Date.now() / 1000),
      });
    }
  }

  private async upsertPairedServer(
    userId: string,
    parsed: {
      id?: string;
      ip?: string;
      port?: string | number;
      name?: string;
      playerId?: string;
      playerToken?: string | number;
    },
    emitEvent = true,
  ): Promise<string | null> {
    const portNum = parsed.port ? Number(parsed.port) : null;
    const serverName = parsed.name ?? 'Rust Server';

    const [srv] = parsed.id
      ? await this.db
          .insert(rustServers)
          .values({
            companionId: parsed.id,
            ip: parsed.ip ?? null,
            appPort: portNum,
            name: serverName,
          })
          .onConflictDoUpdate({
            target: rustServers.companionId,
            set: {
              ...(parsed.ip ? { ip: parsed.ip } : {}),
              ...(portNum ? { appPort: portNum } : {}),
              name: serverName,
              updatedAt: new Date(),
            },
          })
          .returning()
      : await this.db
          .insert(rustServers)
          .values({
            ip: parsed.ip!,
            appPort: portNum!,
            name: serverName,
          })
          .onConflictDoUpdate({
            target: [rustServers.ip, rustServers.appPort],
            set: { name: serverName, updatedAt: new Date() },
          })
          .returning();

    if (!srv || parsed.playerToken === undefined) return null;

    const { ciphertext, nonce } = encryptSecret(String(parsed.playerToken));
    const [link] = await this.db
      .insert(userServers)
      .values({
        userId,
        serverId: srv.id,
        playerTokenEnc: ciphertext,
        nonce,
        isActive: true,
      })
      .onConflictDoUpdate({
        target: [userServers.userId, userServers.serverId],
        set: { playerTokenEnc: ciphertext, nonce, isActive: true },
      })
      .returning();

    const [u] = await this.db.select().from(users).where(eq(users.id, userId)).limit(1);
    const steamId64 = parsed.playerId ?? (u?.steamId64 ? String(u.steamId64) : null);
    if (u?.telegramId && link) {
      await redisCache.set(`rust:link:tg:${link.id}`, String(u.telegramId), 'EX', 86400 * 30);
    }

    if (link && steamId64) {
      this.poolManager.attachConnection({
        serverId: srv.id,
        userServerId: link.id,
        companionId: srv.companionId,
        authToken: this.userAuthTokens.get(userId) ?? null,
        ip: srv.ip,
        appPort: srv.appPort,
        steamId64,
        playerToken: String(parsed.playerToken),
      });
    }

    if (emitEvent) {
      await publishFanoutEvent({
        type: 'PAIRING_COMPLETED',
        userId,
        kind: 'server',
        serverId: srv.id,
        ts: Math.floor(Date.now() / 1000),
      });
    }
    return link?.id ?? null;
  }

  private async syncHistoryServers(userId: string, authToken: string): Promise<void> {
    try {
      const res = await fetch('https://companion-rust.facepunch.com/api/history/read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ AuthToken: authToken }),
      });
      if (!res.ok) return;

      const rawJson = (await res.json()) as
        | Array<{ channel?: number; data?: string | Record<string, unknown> }>
        | { notifications?: Array<{ channel?: number; data?: string | Record<string, unknown> }> };
      const items = Array.isArray(rawJson) ? rawJson : (rawJson.notifications ?? []);
      const latestById = new Map<
        string,
        { id?: string; type?: string; ip?: string; port?: string | number; name?: string; playerId?: string; playerToken?: string | number }
      >();
      const entitiesByKey = new Map<
        string,
        { serverCompanionId: string; entityId: string; entityType: number; entityName: string }
      >();

      for (const item of items) {
        if (item.channel !== 1001 || !item.data) continue;
        try {
          const parsed = (typeof item.data === 'string' ? JSON.parse(item.data) : item.data) as {
            id?: string;
            type?: string;
            ip?: string;
            port?: string | number;
            name?: string;
            playerId?: string;
            playerToken?: string | number;
            entityId?: string | number;
            entityType?: string | number;
            entityName?: string;
          };
          if (
            (parsed.type === 'server' || parsed.type === 'entity') &&
            parsed.id &&
            parsed.playerToken !== undefined &&
            !latestById.has(parsed.id)
          ) {
            latestById.set(parsed.id, parsed);
          }
          if (parsed.type === 'entity' && parsed.id && parsed.entityId) {
            const key = `${parsed.id}:${String(parsed.entityId)}`;
            if (!entitiesByKey.has(key)) {
              entitiesByKey.set(key, {
                serverCompanionId: parsed.id,
                entityId: String(parsed.entityId),
                entityType: Number(parsed.entityType ?? 1),
                entityName: parsed.entityName ?? `Device ${parsed.entityId}`,
              });
            }
          }
        } catch {
          // ignore malformed notification entry
        }
      }

      const companionToLinkId = new Map<string, string>();
      for (const [companionId, parsed] of latestById.entries()) {
        const userServerId = await this.upsertPairedServer(userId, parsed, false);
        if (userServerId) {
          companionToLinkId.set(companionId, userServerId);
        }
      }

      for (const ent of entitiesByKey.values()) {
        const userServerId = companionToLinkId.get(ent.serverCompanionId);
        if (!userServerId) continue;
        const deviceType = ent.entityType === 2 ? 'alarm' : ent.entityType === 3 ? 'storage_monitor' : 'switch';
        await this.db
          .insert(smartDevices)
          .values({
            userServerId,
            entityId: BigInt(ent.entityId),
            deviceType,
            name: ent.entityName,
          })
          .onConflictDoNothing();
      }

      if (latestById.size > 0 || entitiesByKey.size > 0) {
        logger.info(
          { service: 'rustplus-worker', userId, syncedServers: latestById.size, syncedDevices: entitiesByKey.size },
          'Synced paired servers and devices from Facepunch history API',
        );
      }
    } catch (err) {
      logger.warn(
        {
          service: 'rustplus-worker',
          userId,
          err: err instanceof Error ? err.message : String(err),
        },
        'Failed to sync servers from Facepunch history API',
      );
    }
  }

  stopAll(): void {
    for (const c of this.clients.values()) {
      c.destroy();
    }
    this.clients.clear();
  }
}
