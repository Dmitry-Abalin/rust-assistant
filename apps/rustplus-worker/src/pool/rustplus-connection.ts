import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import RustPlus, { type RustPlusMessage } from '@liamcottle/rustplus.js';
import { workerEnv } from '../config/env.js';
import { logger } from '../infra/redis.js';

const require = createRequire(import.meta.url);

interface ProtoTypeLike {
  fromObject(obj: Record<string, unknown>): unknown;
  encode(msg: unknown): { finish(): Uint8Array };
  decode(buf: Uint8Array): Record<string, unknown>;
}

let cachedProtoPromise: Promise<{ AppRequest: ProtoTypeLike; AppMessage: ProtoTypeLike }> | null = null;

async function loadRelaxedRustPlusProto(): Promise<{ AppRequest: ProtoTypeLike; AppMessage: ProtoTypeLike }> {
  if (!cachedProtoPromise) {
    cachedProtoPromise = (async () => {
      const rpEntry = require.resolve('@liamcottle/rustplus.js');
      const rpDir = path.dirname(rpEntry);
      const protobuf = require(require.resolve('protobufjs', { paths: [rpDir] })) as {
        parse(source: string): { root: { lookupType(name: string): ProtoTypeLike } };
      };
      const protoSource = fs
        .readFileSync(path.resolve(rpDir, 'rustplus.proto'), 'utf8')
        .replace(/\brequired\b/g, 'optional');
      const { root } = protobuf.parse(protoSource);
      return {
        AppRequest: root.lookupType('rustplus.AppRequest'),
        AppMessage: root.lookupType('rustplus.AppMessage'),
      };
    })();
  }
  return cachedProtoPromise;
}

export interface RustPlusConnectionOptions {
  serverId: string;
  userServerId: string;
  companionId?: string | null;
  authToken?: string | null;
  ip?: string | null;
  appPort?: number | null;
  steamId64: string;
  playerToken: string;
}

export class RustPlusConnection extends EventEmitter {
  private client: RustPlus | null = null;
  private relayWs: WebSocket | null = null;
  private relaySeq = 0;
  private relayCallbacks = new Map<number, (msg: Record<string, unknown>) => boolean>();
  private connected = false;
  private destroyed = false;
  private reconnectAttempt = 0;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private useProxy = false;

  constructor(public readonly opts: RustPlusConnectionOptions) {
    super();
  }

  isConnected(): boolean {
    return this.connected;
  }

  connect(): void {
    if (this.destroyed) return;
    if (workerEnv.MOCK_RUSTPLUS) {
      this.connected = true;
      this.emit('connected');
      return;
    }

    const canRelay = Boolean(this.opts.companionId && this.opts.authToken);
    const canDirect = Boolean(this.opts.ip && this.opts.appPort);

    if (canRelay && (!canDirect || this.reconnectAttempt % 2 === 0)) {
      void this.connectRelay();
      return;
    }

    if (!canDirect) {
      logger.warn(
        { service: 'rustplus-worker', serverId: this.opts.serverId, userServerId: this.opts.userServerId },
        'Cannot connect Rust+ socket: missing both companionId+authToken and ip+appPort',
      );
      return;
    }

    // Alternate between direct ws://ip:port and Facepunch WSS proxy on reconnects
    this.useProxy = this.reconnectAttempt % 2 === 1;
    this.client = new RustPlus(
      this.opts.ip!,
      this.opts.appPort!,
      this.opts.steamId64,
      this.opts.playerToken,
      this.useProxy,
    );

    this.client.on('connected', () => {
      this.connected = true;
      this.reconnectAttempt = 0;
      logger.info(
        { service: 'rustplus-worker', serverId: this.opts.serverId, userServerId: this.opts.userServerId },
        'Rust+ WebSocket connected',
      );
      this.emit('connected');
    });

    this.client.on('disconnected', () => {
      this.connected = false;
      this.emit('disconnected');
      this.scheduleReconnect();
    });

    this.client.on('error', (err: unknown) => {
      logger.warn(
        {
          service: 'rustplus-worker',
          serverId: this.opts.serverId,
          err: err instanceof Error ? err.message : String(err),
        },
        'Rust+ WebSocket error',
      );
    });

    this.client.on('message', (msg: RustPlusMessage) => {
      this.emit('message', msg);
    });

    this.client.connect();
  }

  private async connectRelay(): Promise<void> {
    if (this.destroyed || !this.opts.companionId || !this.opts.authToken) return;
    try {
      await loadRelaxedRustPlusProto();
      if (this.destroyed) return;

      const url = `wss://companion-rust.facepunch.com/socket/${this.opts.companionId}?v=0`;
      const authSubprotocol = Buffer.from(this.opts.authToken).toString('base64url');
      const ws = new WebSocket(url, ['rustplus.auth.v1', authSubprotocol]);
      ws.binaryType = 'arraybuffer';
      this.relayWs = ws;

      ws.addEventListener('open', () => {
        if (this.relayWs !== ws || this.destroyed) return;
        this.connected = true;
        this.reconnectAttempt = 0;
        logger.info(
          {
            service: 'rustplus-worker',
            serverId: this.opts.serverId,
            companionId: this.opts.companionId,
            userServerId: this.opts.userServerId,
          },
          'Rust+ Facepunch relay WebSocket connected',
        );
        this.emit('connected');
      });

      ws.addEventListener('message', (event) => {
        if (this.relayWs !== ws) return;
        void (async () => {
          try {
            const { AppMessage } = await loadRelaxedRustPlusProto();
            const raw = event.data instanceof ArrayBuffer
              ? new Uint8Array(event.data)
              : Buffer.from(String(event.data));
            const message = AppMessage.decode(raw);
            const response = message['response'] as Record<string, unknown> | undefined;
            const seq = typeof response?.['seq'] === 'number' ? response['seq'] : undefined;
            if (seq !== undefined) {
              const cb = this.relayCallbacks.get(seq);
              if (cb) {
                this.relayCallbacks.delete(seq);
                if (cb(message)) return;
              }
            }
            this.emit('message', message as unknown as RustPlusMessage);
          } catch (err) {
            logger.warn(
              {
                service: 'rustplus-worker',
                serverId: this.opts.serverId,
                err: err instanceof Error ? err.message : String(err),
              },
              'Rust+ relay message decode error',
            );
          }
        })();
      });

      ws.addEventListener('error', (err) => {
        logger.warn(
          {
            service: 'rustplus-worker',
            serverId: this.opts.serverId,
            companionId: this.opts.companionId,
            err: err instanceof Error ? err.message : 'WebSocket error',
          },
          'Rust+ Facepunch relay WebSocket error',
        );
      });

      ws.addEventListener('close', () => {
        if (this.relayWs !== ws) return;
        this.relayWs = null;
        this.connected = false;
        this.relayCallbacks.clear();
        this.emit('disconnected');
        this.scheduleReconnect();
      });
    } catch (err) {
      logger.warn(
        {
          service: 'rustplus-worker',
          serverId: this.opts.serverId,
          err: err instanceof Error ? err.message : String(err),
        },
        'Failed to initialize Rust+ relay connection',
      );
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (this.destroyed || this.reconnectTimer) return;
    const baseMs = Math.min(60_000, 2000 * 2 ** this.reconnectAttempt);
    const jitter = Math.floor(Math.random() * 1000);
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, baseMs + jitter);
  }

  async sendAsync<T = Record<string, unknown>>(payload: Record<string, unknown>): Promise<T> {
    if (workerEnv.MOCK_RUSTPLUS) {
      return {} as T;
    }
    if (this.relayWs && this.connected) {
      const { AppRequest } = await loadRelaxedRustPlusProto();
      const seq = ++this.relaySeq;
      return await new Promise<T>((resolve, reject) => {
        const timeout = setTimeout(() => {
          this.relayCallbacks.delete(seq);
          reject(new Error('Timeout reached while waiting for response'));
        }, 5000);

        this.relayCallbacks.set(seq, (msg) => {
          clearTimeout(timeout);
          const response = msg['response'] as Record<string, unknown> | undefined;
          if (response?.['error']) {
            const errObj = response['error'] as Record<string, unknown>;
            const msgText = typeof errObj['error'] === 'string' ? errObj['error'] : JSON.stringify(errObj);
            reject(new Error(`RustPlusError: ${msgText}`));
          } else {
            resolve((response ?? {}) as T);
          }
          return true;
        });

        try {
          const req = AppRequest.fromObject({
            seq,
            playerId: this.opts.steamId64,
            playerToken: this.opts.playerToken,
            ...payload,
          });
          this.relayWs!.send(AppRequest.encode(req).finish());
        } catch (err) {
          clearTimeout(timeout);
          this.relayCallbacks.delete(seq);
          reject(err);
        }
      });
    }
    if (!this.client || !this.connected) {
      throw new Error('Rust+ socket is not connected');
    }
    return (await this.client.sendRequestAsync(payload, 5000)) as T;
  }

  async getInfo(): Promise<{
    name: string;
    players: number;
    maxPlayers: number;
    queuedPlayers: number;
    seed?: number;
    mapSize?: number;
  }> {
    if (workerEnv.MOCK_RUSTPLUS) {
      return {
        name: 'Rustoria.co - EU Main [MOCK]',
        players: 184,
        maxPlayers: 250,
        queuedPlayers: 12,
        seed: 1337420,
        mapSize: 4250,
      };
    }
    const res = await this.sendAsync<{ info?: Record<string, unknown> }>({ getInfo: {} });
    const info = res.info ?? {};
    return {
      name: String(info['name'] ?? 'Unknown Server'),
      players: Number(info['players'] ?? 0),
      maxPlayers: Number(info['maxPlayers'] ?? 0),
      queuedPlayers: Number(info['queuedPlayers'] ?? 0),
      ...(info['seed'] !== undefined ? { seed: Number(info['seed']) } : {}),
      ...(info['mapSize'] !== undefined ? { mapSize: Number(info['mapSize']) } : {}),
    };
  }

  async getMap(): Promise<{
    jpgBase64: string;
    width: number;
    height: number;
    oceanMargin: number;
    monuments: Array<{ token: string; x: number; y: number }>;
  } | null> {
    if (workerEnv.MOCK_RUSTPLUS) return null;
    const res = await this.sendAsync<{
      map?: {
        jpgImage?: Buffer;
        width?: number;
        height?: number;
        oceanMargin?: number;
        monuments?: Array<{ token?: string; x?: number; y?: number }>;
      };
    }>({ getMap: {} });
    const m = res.map;
    if (!m?.jpgImage) return null;
    return {
      jpgBase64: Buffer.from(m.jpgImage).toString('base64'),
      width: Number(m.width ?? 0),
      height: Number(m.height ?? 0),
      oceanMargin: Number(m.oceanMargin ?? 500),
      monuments: (m.monuments ?? []).map((mon) => ({
        token: String(mon.token ?? ''),
        x: Number(mon.x ?? 0),
        y: Number(mon.y ?? 0),
      })),
    };
  }

  async getMapMarkers(): Promise<
    Array<{
      id: number;
      type: number;
      x: number;
      y: number;
      name?: string;
      sellOrders?: Array<{
        itemId: number;
        quantity: number;
        currencyId: number;
        costPerItem: number;
        amountInStock: number;
      }>;
    }>
  > {
    if (workerEnv.MOCK_RUSTPLUS) {
      return [{ id: 1, type: 5, x: 1200, y: -450, name: 'Cargo Ship' }];
    }
    const res = await this.sendAsync<{ mapMarkers?: { markers?: Array<Record<string, unknown>> } }>({
      getMapMarkers: {},
    });
    const list = res.mapMarkers?.markers ?? [];
    return list.map((m) => {
      const rawOrders = Array.isArray(m['sellOrders']) ? (m['sellOrders'] as Array<Record<string, unknown>>) : undefined;
      return {
        id: Number(m['id'] ?? 0),
        type: Number(m['type'] ?? 0),
        x: Number(m['x'] ?? 0),
        y: Number(m['y'] ?? 0),
        ...(typeof m['name'] === 'string' ? { name: m['name'] } : {}),
        ...(rawOrders
          ? {
              sellOrders: rawOrders.map((o) => ({
                itemId: Number(o['itemId'] ?? 0),
                quantity: Number(o['quantity'] ?? 1),
                currencyId: Number(o['currencyId'] ?? 0),
                costPerItem: Number(o['costPerItem'] ?? 0),
                amountInStock: Number(o['amountInStock'] ?? 0),
              })),
            }
          : {}),
      };
    });
  }

  async getTeamInfo(): Promise<{
    members: Array<{ steamId: string; name: string; x: number; y: number; isOnline: boolean; isAlive: boolean }>;
  }> {
    if (workerEnv.MOCK_RUSTPLUS) {
      return { members: [] };
    }
    const res = await this.sendAsync<{ teamInfo?: { members?: Array<Record<string, unknown>> } }>({
      getTeamInfo: {},
    });
    const members = res.teamInfo?.members ?? [];
    return {
      members: members.map((m) => ({
        steamId: String(m['steamId'] ?? ''),
        name: String(m['name'] ?? 'Teammate'),
        x: Number(m['x'] ?? 0),
        y: Number(m['y'] ?? 0),
        isOnline: Boolean(m['isOnline']),
        isAlive: Boolean(m['isAlive']),
      })),
    };
  }

  async setEntityValue(entityId: string, value: boolean): Promise<void> {
    if (workerEnv.MOCK_RUSTPLUS) return;
    await this.sendAsync({ entityId: Number(entityId), setEntityValue: { value } });
  }

  async getEntityInfo(entityId: string): Promise<{
    value?: boolean;
    items?: Array<{ itemId: number; quantity: number; itemIsBlueprint: boolean }>;
    hasProtection?: boolean;
    protectionExpiry?: number;
  }> {
    if (workerEnv.MOCK_RUSTPLUS) return { value: true };
    const res = await this.sendAsync<{
      entityInfo?: {
        payload?: {
          value?: boolean;
          items?: Array<{ itemId?: number; quantity?: number; itemIsBlueprint?: boolean }>;
          hasProtection?: boolean;
          protectionExpiry?: number;
        };
      };
    }>({
      entityId: Number(entityId),
      getEntityInfo: {},
    });
    const payload = res.entityInfo?.payload;
    if (!payload) return {};
    return {
      ...(payload.value !== undefined ? { value: payload.value } : {}),
      ...(Array.isArray(payload.items)
        ? {
            items: payload.items.map((it) => ({
              itemId: Number(it.itemId ?? 0),
              quantity: Number(it.quantity ?? 0),
              itemIsBlueprint: Boolean(it.itemIsBlueprint),
            })),
          }
        : {}),
      ...(payload.hasProtection !== undefined ? { hasProtection: Boolean(payload.hasProtection) } : {}),
      ...(payload.protectionExpiry !== undefined ? { protectionExpiry: Number(payload.protectionExpiry) } : {}),
    };
  }

  async sendTeamMessage(message: string): Promise<void> {
    const trimmed = message.slice(0, 128);
    if (workerEnv.MOCK_RUSTPLUS) {
      logger.info({ service: 'rustplus-worker', serverId: this.opts.serverId, message: trimmed }, '[MOCK] TeamChat');
      return;
    }
    await this.sendAsync({ sendTeamMessage: { message: trimmed } });
  }

  destroy(): void {
    this.destroyed = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.relayCallbacks.clear();
    if (this.relayWs) {
      try {
        this.relayWs.close();
      } catch {
        // ignore close error on destroy
      }
      this.relayWs = null;
    }
    this.client?.disconnect();
    this.client = null;
    this.connected = false;
  }
}
