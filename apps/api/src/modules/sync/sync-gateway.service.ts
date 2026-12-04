import { randomUUID } from 'node:crypto';
import type { Server as HttpServer } from 'node:http';
import { Inject, Injectable, OnApplicationShutdown } from '@nestjs/common';
import type { Database } from '@rust-saas/db';
import {
  FanoutEventSchema,
  PubSubChannels,
  RustPlusCmdSchema,
  WsEnvelopeSchema,
  type WsEnvelope,
} from '@rust-saas/shared-types';
import { Redis } from 'ioredis';
import pino from 'pino';
import { WebSocket, WebSocketServer } from 'ws';
import { assertServerAccess, assertUserServerAccess } from '../../common/ownership.js';
import { env } from '../../config/env.js';
import { DB_TOKEN, REDIS_TOKEN } from '../../infra/infra.module.js';
import { AuthService } from '../auth/auth.service.js';

interface AuthedSocket {
  ws: WebSocket;
  userId: string | null;
  telegramId: string | null;
  clientType: 'desktop' | 'miniapp' | null;
  subscribedServerIds: Set<string>;
  authTimer: NodeJS.Timeout | null;
}

@Injectable()
export class SyncGatewayService implements OnApplicationShutdown {
  private readonly logger = pino({ level: env.NODE_ENV === 'production' ? 'info' : 'debug' });
  private readonly clients = new Set<AuthedSocket>();
  private wss: WebSocketServer | null = null;
  private redisSub: Redis | null = null;

  constructor(
    @Inject(DB_TOKEN) private readonly db: Database,
    @Inject(REDIS_TOKEN) private readonly redisPub: Redis,
    private readonly authService: AuthService,
  ) {}

  async attach(server: HttpServer): Promise<void> {
    this.wss = new WebSocketServer({ server, path: '/ws/v1/sync', maxPayload: 32 * 1024 });
    this.redisSub = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
    await this.redisSub.subscribe(PubSubChannels.eventsFanout);

    this.redisSub.on('message', (_channel, raw) => {
      try {
        const event = FanoutEventSchema.parse(JSON.parse(raw));
        this.broadcastFanout(event);
      } catch {
        // ignore malformed pubsub event
      }
    });

    this.wss.on('connection', (ws) => {
      const client: AuthedSocket = {
        ws,
        userId: null,
        telegramId: null,
        clientType: null,
        subscribedServerIds: new Set(),
        authTimer: setTimeout(() => {
          if (!client.userId) {
            ws.close(4001, 'auth.init timeout');
          }
        }, 5000),
      };
      this.clients.add(client);

      ws.on('message', (data) => void this.handleMessage(client, String(data)));
      ws.on('close', () => {
        if (client.authTimer) clearTimeout(client.authTimer);
        this.clients.delete(client);
      });
    });

    this.logger.info({ service: 'api', path: '/ws/v1/sync' }, 'WebSocket SyncGateway attached');
  }

  private sendEnvelope(ws: WebSocket, type: string, payload: Record<string, unknown>, reqId: string = randomUUID()): void {
    if (ws.readyState !== WebSocket.OPEN) return;
    const envelope: WsEnvelope = {
      type,
      req_id: reqId,
      ts: Math.floor(Date.now() / 1000),
      payload,
    };
    ws.send(JSON.stringify(envelope));
  }

  private broadcastFanout(event: ReturnType<typeof FanoutEventSchema.parse>): void {
    const serverId = 'serverId' in event ? event.serverId : undefined;
    const isHighPriority = event.type === 'SMART_ALARM_TRIGGERED';
    const raw = JSON.stringify({
      type: `fanout.${event.type.toLowerCase()}`,
      req_id: randomUUID(),
      ts: Math.floor(Date.now() / 1000),
      payload: event,
    });
    for (const c of this.clients) {
      if (!c.userId || c.ws.readyState !== WebSocket.OPEN) continue;
      if (!isHighPriority && c.ws.bufferedAmount > 64 * 1024) continue;
      if (serverId && c.subscribedServerIds.size > 0 && !c.subscribedServerIds.has(serverId)) {
        continue;
      }
      c.ws.send(raw);
    }
  }

  private async handleMessage(client: AuthedSocket, raw: string): Promise<void> {
    let envelope: WsEnvelope;
    try {
      envelope = WsEnvelopeSchema.parse(JSON.parse(raw));
    } catch {
      this.sendEnvelope(client.ws, 'error', { code: 'INVALID_ENVELOPE' });
      return;
    }

    if (envelope.type === 'auth.init') {
      const initData = typeof envelope.payload['initData'] === 'string' ? envelope.payload['initData'] : '';
      const clientType = envelope.payload['client_type'] === 'desktop' ? 'desktop' : 'miniapp';
      try {
        const { telegramId, username } = this.authService.verifyTelegramInitData(initData);
        const user = await this.authService.upsertTelegramUser(telegramId, username);
        client.userId = user.id;
        client.telegramId = telegramId;
        client.clientType = clientType;
        if (client.authTimer) {
          clearTimeout(client.authTimer);
          client.authTimer = null;
        }
        this.sendEnvelope(client.ws, 'auth.ok', { userId: user.id, clientType }, envelope.req_id);
      } catch {
        // Allow dev-only anonymous miniapp preview when initData is omitted in non-prod
        if (env.NODE_ENV === 'development' && envelope.payload['devPreview'] === true) {
          client.userId = '00000000-0000-0000-0000-000000000000';
          client.clientType = clientType;
          if (client.authTimer) {
            clearTimeout(client.authTimer);
            client.authTimer = null;
          }
          this.sendEnvelope(client.ws, 'auth.ok', { userId: client.userId, clientType, devPreview: true }, envelope.req_id);
          return;
        }
        client.ws.close(4003, 'Unauthorized');
      }
      return;
    }

    if (!client.userId) {
      this.sendEnvelope(client.ws, 'error', { code: 'UNAUTHENTICATED' }, envelope.req_id);
      return;
    }

    if (envelope.type === 'server.subscribe') {
      const serverId = envelope.payload['server_id'];
      if (typeof serverId === 'string') {
        try {
          await assertServerAccess(this.db, serverId, client.userId);
          client.subscribedServerIds.add(serverId);
          this.sendEnvelope(client.ws, 'server.subscribed', { server_id: serverId }, envelope.req_id);
        } catch {
          this.sendEnvelope(client.ws, 'error', { code: 'FORBIDDEN_SERVER' }, envelope.req_id);
        }
      }
    } else if (envelope.type === 'client.heartbeat') {
      await this.redisPub.set(`ws:hb:${client.userId}:${client.clientType ?? 'miniapp'}`, '1', 'EX', 45);
      this.sendEnvelope(client.ws, 'client.heartbeat_ack', {}, envelope.req_id);
    } else if (envelope.type === 'device.toggle') {
      const cmd = RustPlusCmdSchema.safeParse({
        type: 'DEVICE_TOGGLE',
        reqId: envelope.req_id,
        userServerId: envelope.payload['user_server_id'],
        serverId: envelope.payload['server_id'],
        entityId: envelope.payload['entity_id'],
        ...(typeof envelope.payload['value'] === 'boolean' ? { value: envelope.payload['value'] } : {}),
      });
      if (cmd.success && 'userServerId' in cmd.data) {
        try {
          await assertUserServerAccess(this.db, cmd.data.userServerId, client.userId);
          await this.redisPub.publish(PubSubChannels.rustplusCmd, JSON.stringify(cmd.data));
          this.sendEnvelope(client.ws, 'device.toggle_queued', { req_id: envelope.req_id }, envelope.req_id);
        } catch {
          this.sendEnvelope(client.ws, 'error', { code: 'FORBIDDEN_SERVER' }, envelope.req_id);
        }
      }
    } else if (envelope.type === 'alert.ack') {
      for (const c of this.clients) {
        if (c.userId === client.userId) {
          this.sendEnvelope(c.ws, 'alert.acknowledged', envelope.payload, envelope.req_id);
        }
      }
    }
  }

  async onApplicationShutdown(): Promise<void> {
    for (const c of this.clients) {
      if (c.authTimer) clearTimeout(c.authTimer);
      c.ws.close();
    }
    this.wss?.close();
    await this.redisSub?.quit().catch(() => undefined);
  }
}
