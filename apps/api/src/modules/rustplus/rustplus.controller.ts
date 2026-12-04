import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { BadRequestException, Body, Controller, Delete, Get, Inject, NotFoundException, Param, Post, Put, Query, Res, UseGuards } from '@nestjs/common';
import { ApiProperty, ApiTags } from '@nestjs/swagger';
import {
  alarmRules,
  alertLogs,
  and,
  eq,
  inArray,
  or,
  rustplusCredentials,
  rustServers,
  serverCollaborators,
  smartDevices,
  users,
  userServers,
  type Database,
} from '@rust-saas/db';
import { PubSubChannels, RedisKeys, RustPlusCmdSchema } from '@rust-saas/shared-types';
import { IsBoolean, IsInt, IsOptional, IsString } from 'class-validator';
import type { Redis } from 'ioredis';
import fetch from 'node-fetch';
import { SocksProxyAgent } from 'socks-proxy-agent';
import { AuthGuard, CurrentUser, type AuthenticatedUser } from '../../common/auth.guard.js';
import { CryptoService } from '../../common/crypto.service.js';
import { assertDeviceAccess, assertServerAccess, assertUserServerAccess } from '../../common/ownership.js';
import { env } from '../../config/env.js';
import { DB_TOKEN, REDIS_TOKEN } from '../../infra/infra.module.js';

const require = createRequire(import.meta.url);
const AndroidFCM = require('@liamcottle/push-receiver/src/android/fcm') as {
  register: (
    apiKey: string,
    projectId: string,
    gcmSenderId: string,
    gmsAppId: string,
    androidPackageName: string,
    androidPackageCert: string,
  ) => Promise<{ gcm: { androidId: string | number; securityToken: string | number }; fcm: { token: string } }>;
};

class RegisterRustplusTokenDto {
  @ApiProperty({ required: false, example: '123456789' })
  @IsOptional()
  @IsString()
  telegramId?: string;

  @ApiProperty({ description: 'Raw Rust+ JWT, {Token, SteamId} JSON, or rustplus.config.json' })
  @IsString()
  tokenInput!: string;
}

class SaveFcmCredentialsDto {
  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  userId?: string;

  @ApiProperty({ description: 'JSON-serialized FCM credentials' })
  @IsString()
  fcmCredentialsJson!: string;
}

class ToggleDeviceDto {
  @ApiProperty({ required: false })
  @IsOptional()
  @IsBoolean()
  value?: boolean;
}

class ToggleGroupDto {
  @ApiProperty()
  @IsString()
  userServerId!: string;

  @ApiProperty()
  @IsString()
  groupName!: string;

  @ApiProperty()
  @IsBoolean()
  value!: boolean;
}

class AckAlertDto {
  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  userId?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  telegramId?: string;
}

class UpsertAlarmRuleDto {
  @IsOptional()
  @IsBoolean()
  isEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  sendTgPush?: boolean;

  @IsOptional()
  @IsBoolean()
  escalateToCall?: boolean;

  @IsOptional()
  @IsInt()
  callDelaySec?: number;

  @IsOptional()
  @IsInt()
  cooldownSec?: number;
}

class InviteServerCollaboratorDto {
  @IsString()
  target!: string;
}

@ApiTags('rustplus')
@UseGuards(AuthGuard)
@Controller()
export class RustplusController {
  private readonly agent = env.OUTBOUND_PROXY_URL
    ? new SocksProxyAgent(env.OUTBOUND_PROXY_URL)
    : undefined;

  constructor(
    @Inject(DB_TOKEN) private readonly db: Database,
    @Inject(REDIS_TOKEN) private readonly redis: Redis,
    private readonly crypto: CryptoService,
  ) {}

  @Put('rustplus/credentials')
  async saveCredentials(@CurrentUser() currentUser: AuthenticatedUser, @Body() dto: SaveFcmCredentialsDto) {
    const { ciphertext, nonce } = this.crypto.encrypt(dto.fcmCredentialsJson);
    await this.db
      .insert(rustplusCredentials)
      .values({
        userId: currentUser.userId,
        fcmCredentialsEnc: ciphertext,
        nonce,
        isListenerActive: true,
      })
      .onConflictDoUpdate({
        target: rustplusCredentials.userId,
        set: {
          fcmCredentialsEnc: ciphertext,
          nonce,
          isListenerActive: true,
          updatedAt: new Date(),
        },
      });

    const cmd = RustPlusCmdSchema.parse({
      type: 'FCM_CONTROL',
      reqId: randomUUID(),
      userId: currentUser.userId,
      action: 'start',
    });
    await this.redis.publish(PubSubChannels.rustplusCmd, JSON.stringify(cmd));
    return { saved: true };
  }

  @Post('rustplus/auth/token')
  async registerRustplusToken(@CurrentUser() currentUser: AuthenticatedUser, @Body() dto: RegisterRustplusTokenDto) {
    const [user] = await this.db.select().from(users).where(eq(users.id, currentUser.userId)).limit(1);
    if (!user) {
      throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found' });
    }

    const raw = dto.tokenInput.trim();
    let authToken = raw;
    let steamId: string | undefined;
    let existingFcm: unknown = null;

    if (raw.startsWith('{')) {
      try {
        const parsed = JSON.parse(raw) as {
          Token?: string;
          SteamId?: string;
          rustplus_auth_token?: string;
          fcm_credentials?: unknown;
        };
        if (parsed.fcm_credentials) {
          existingFcm = parsed.fcm_credentials;
          authToken = parsed.rustplus_auth_token ?? parsed.Token ?? '';
        } else if (parsed.Token) {
          authToken = parsed.Token;
          steamId = parsed.SteamId;
        }
      } catch {
        throw new BadRequestException({ code: 'INVALID_JSON', message: 'Invalid JSON payload' });
      }
    }

    let fcmCredentials = existingFcm;
    if (!fcmCredentials) {
      if (!authToken || authToken.length < 20) {
        throw new BadRequestException({ code: 'INVALID_RUSTPLUS_TOKEN', message: 'Valid Rust+ Token or rustplus.config.json is required' });
      }

      try {
        fcmCredentials = await AndroidFCM.register(
          'AIzaSyB5y2y-Tzqb4-I4Qnlsh_9naYv_TD8pCvY',
          'rust-companion-app',
          '976529667804',
          '1:976529667804:android:d6f1ddeb4403b338fea619',
          'com.facepunch.rust.companion',
          'E28D05345FB78A7A1A63D70F4A302DBF426CA5AD',
        );
      } catch (err) {
        throw new BadRequestException({
          code: 'FCM_REGISTER_BLOCKED',
          message: `Google FCM отклонил регистрацию виртуального устройства (${err instanceof Error ? err.message : String(err)}). Используйте прямое подключение сервера (IP + Port + PlayerToken) или импорт rustplus.config.json.`,
        });
      }
      const fcmToken = (fcmCredentials as { fcm: { token: string } }).fcm.token;

      const expoRes = await fetch('https://exp.host/--/api/v2/push/getExpoPushToken', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'fcm',
          deviceId: randomUUID(),
          development: false,
          appId: 'com.facepunch.rust.companion',
          deviceToken: fcmToken,
          projectId: '49451aca-a822-41e6-ad59-955718d0ff9c',
        }),
        ...(this.agent ? { agent: this.agent } : {}),
        timeout: 6000,
      });
      if (!expoRes.ok) {
        throw new BadRequestException({ code: 'EXPO_REGISTER_FAILED', message: `Expo returned ${expoRes.status}` });
      }
      const expoJson = (await expoRes.json()) as { data?: { expoPushToken?: string } };
      const expoPushToken = expoJson.data?.expoPushToken;
      if (!expoPushToken) {
        throw new BadRequestException({ code: 'EXPO_TOKEN_MISSING', message: 'Expo did not return expoPushToken' });
      }

      const fpRes = await fetch('https://companion-rust.facepunch.com:443/api/push/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          AuthToken: authToken,
          DeviceId: 'rustplus.js',
          PushKind: 3,
          PushToken: expoPushToken,
        }),
        ...(this.agent ? { agent: this.agent } : {}),
        timeout: 6000,
      });
      if (!fpRes.ok) {
        throw new BadRequestException({
          code: 'FACEPUNCH_REGISTER_FAILED',
          message: `Facepunch returned ${fpRes.status}. Token may be expired.`,
        });
      }
    }

    if (steamId && /^\d{17}$/.test(steamId) && !user!.steamId64) {
      const [existingOwner] = await this.db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.steamId64, BigInt(steamId)))
        .limit(1);
      if (!existingOwner) {
        await this.db
          .update(users)
          .set({ steamId64: BigInt(steamId), updatedAt: new Date() })
          .where(eq(users.id, user!.id));
      }
    }

    const storedCreds =
      typeof fcmCredentials === 'object' && fcmCredentials !== null
        ? { ...(fcmCredentials as Record<string, unknown>), ...(authToken ? { rustplus_auth_token: authToken } : {}) }
        : fcmCredentials;
    const { ciphertext, nonce } = this.crypto.encrypt(JSON.stringify(storedCreds));
    await this.db
      .insert(rustplusCredentials)
      .values({
        userId: user!.id,
        fcmCredentialsEnc: ciphertext,
        nonce,
        isListenerActive: true,
      })
      .onConflictDoUpdate({
        target: rustplusCredentials.userId,
        set: {
          fcmCredentialsEnc: ciphertext,
          nonce,
          isListenerActive: true,
          updatedAt: new Date(),
        },
      });

    const cmd = RustPlusCmdSchema.parse({
      type: 'FCM_CONTROL',
      reqId: randomUUID(),
      userId: user!.id,
      action: 'start',
    });
    await this.redis.publish(PubSubChannels.rustplusCmd, JSON.stringify(cmd));

    return { linked: true, userId: user!.id, steamId: steamId ?? null };
  }

  @Get('rustplus/status')
  async getRustplusStatus(@CurrentUser() currentUser: AuthenticatedUser) {
    const [creds] = await this.db
      .select()
      .from(rustplusCredentials)
      .where(eq(rustplusCredentials.userId, currentUser.userId))
      .limit(1);

    const serversList = await this.db
      .select({ id: userServers.id })
      .from(userServers)
      .where(eq(userServers.userId, currentUser.userId));

    return {
      linked: Boolean(creds),
      isListenerActive: Boolean(creds?.isListenerActive),
      serversCount: serversList.length,
    };
  }

  @Delete('rustplus/fcm')
  async unlinkRustplus(@CurrentUser() currentUser: AuthenticatedUser) {
    await this.db
      .update(rustplusCredentials)
      .set({ isListenerActive: false, updatedAt: new Date() })
      .where(eq(rustplusCredentials.userId, currentUser.userId));

    const cmd = RustPlusCmdSchema.parse({
      type: 'FCM_CONTROL',
      reqId: randomUUID(),
      userId: currentUser.userId,
      action: 'stop',
    });
    await this.redis.publish(PubSubChannels.rustplusCmd, JSON.stringify(cmd));
    return { unlinked: true };
  }

  @Get('servers')
  async listServers(@CurrentUser() currentUser: AuthenticatedUser) {
    const resolvedUserId = currentUser.userId;

    const sharedRows = await this.db
      .select({ userServerId: serverCollaborators.userServerId })
      .from(serverCollaborators)
      .where(eq(serverCollaborators.userId, resolvedUserId));
    const sharedIds = sharedRows.map((s) => s.userServerId);

    const rows = await this.db
      .select({
        userServerId: userServers.id,
        ownerUserId: userServers.userId,
        serverId: rustServers.id,
        name: rustServers.name,
        ip: rustServers.ip,
        appPort: rustServers.appPort,
        mapSeed: rustServers.mapSeed,
        mapSize: rustServers.mapSize,
        isActive: userServers.isActive,
      })
      .from(userServers)
      .innerJoin(rustServers, eq(userServers.serverId, rustServers.id))
      .where(
        sharedIds.length > 0
          ? or(eq(userServers.userId, resolvedUserId), inArray(userServers.id, sharedIds))
          : eq(userServers.userId, resolvedUserId),
      );

    return rows.map((r) => ({
      ...r,
      isShared: r.ownerUserId !== resolvedUserId,
    }));
  }

  @Get('servers/:userServerId/collaborators')
  async listServerCollaborators(
    @CurrentUser() currentUser: AuthenticatedUser,
    @Param('userServerId') userServerId: string,
  ) {
    await assertUserServerAccess(this.db, userServerId, currentUser.userId);
    const rows = await this.db
      .select({
        userId: serverCollaborators.userId,
        role: serverCollaborators.role,
        telegramId: users.telegramId,
        username: users.username,
      })
      .from(serverCollaborators)
      .innerJoin(users, eq(serverCollaborators.userId, users.id))
      .where(eq(serverCollaborators.userServerId, userServerId));

    return rows.map((r) => ({
      userId: r.userId,
      role: r.role,
      telegramId: r.telegramId ? r.telegramId.toString() : null,
      username: r.username,
    }));
  }

  @Post('servers/:userServerId/invite')
  async inviteServerCollaborator(
    @CurrentUser() currentUser: AuthenticatedUser,
    @Param('userServerId') userServerId: string,
    @Body() dto: InviteServerCollaboratorDto,
  ) {
    await assertUserServerAccess(this.db, userServerId, currentUser.userId, true);
    const clean = (dto.target ?? '').trim().replace(/^@/, '');
    if (!clean) {
      throw new BadRequestException({ code: 'INVALID_TARGET', message: 'Укажите Telegram ID или @username' });
    }

    let userRow;
    if (/^\d+$/.test(clean)) {
      const tgId = BigInt(clean);
      userRow = await this.db.query.users.findFirst({ where: eq(users.telegramId, tgId) });
      if (!userRow) {
        const [created] = await this.db.insert(users).values({ telegramId: tgId }).returning();
        userRow = created;
      }
    } else {
      userRow = await this.db.query.users.findFirst({ where: eq(users.username, clean) });
    }

    if (!userRow) {
      throw new NotFoundException({
        code: 'USER_NOT_FOUND',
        message: 'Пользователь ещё не запускал бота. Укажите числовой Telegram ID.',
      });
    }

    await this.db
      .insert(serverCollaborators)
      .values({ userServerId, userId: userRow.id, role: 'editor' })
      .onConflictDoNothing();

    return {
      userServerId,
      userId: userRow.id,
      telegramId: userRow.telegramId ? userRow.telegramId.toString() : null,
      username: userRow.username,
    };
  }

  @Delete('servers/:userServerId/collaborators/:userId')
  async removeServerCollaborator(
    @CurrentUser() currentUser: AuthenticatedUser,
    @Param('userServerId') userServerId: string,
    @Param('userId') userId: string,
  ) {
    await assertUserServerAccess(this.db, userServerId, currentUser.userId, true);
    await this.db
      .delete(serverCollaborators)
      .where(and(eq(serverCollaborators.userServerId, userServerId), eq(serverCollaborators.userId, userId)));
    return { ok: true };
  }

  @Get('servers/:id/devices')
  async listDevices(@CurrentUser() currentUser: AuthenticatedUser, @Param('id') userServerId: string) {
    await assertUserServerAccess(this.db, userServerId, currentUser.userId);
    return this.db
      .select()
      .from(smartDevices)
      .where(eq(smartDevices.userServerId, userServerId));
  }

  @Get('servers/:id/map-image')
  async getRustplusMapImage(@CurrentUser() currentUser: AuthenticatedUser, @Param('id') serverId: string, @Res() res: { status: (code: number) => { send: (b: unknown) => void }; setHeader: (k: string, v: string) => void; send: (b: Buffer) => void }) {
    await assertServerAccess(this.db, serverId, currentUser.userId);
    const raw = await this.redis.get(RedisKeys.serverRustplusMap(serverId)).catch(() => null);
    if (!raw) {
      res.status(404).send({ error: { code: 'RUSTPLUS_MAP_NOT_READY', message: 'Rust+ map not fetched yet' } });
      return;
    }
    const parsed = JSON.parse(raw) as { jpgBase64: string };
    const buf = Buffer.from(parsed.jpgBase64, 'base64');
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(buf);
  }

  @Get('servers/:id/map')
  async getServerMap(
    @CurrentUser() currentUser: AuthenticatedUser,
    @Param('id') serverId: string,
    @Query('seed') seedParam?: string,
    @Query('size') sizeParam?: string,
    @Query('source') sourceParam: 'auto' | 'rustplus' | 'rustmaps_icons' | 'rustmaps_raw' = 'auto',
  ) {
    await assertServerAccess(this.db, serverId, currentUser.userId);
    const [srv] = await this.db
      .select()
      .from(rustServers)
      .where(eq(rustServers.id, serverId))
      .limit(1);

    const infoRaw = await this.redis.get(RedisKeys.serverInfo(serverId)).catch(() => null);
    const liveInfo = infoRaw ? (JSON.parse(infoRaw) as { seed?: number; mapSize?: number }) : null;

    const seed = seedParam ?? (liveInfo?.seed ? String(liveInfo.seed) : srv?.mapSeed ? String(srv.mapSeed) : '12345');
    const mapSize = Number(sizeParam ?? liveInfo?.mapSize ?? srv?.mapSize ?? 4000);

    if (sourceParam === 'rustplus' || sourceParam === 'auto') {
      const rpRaw = await this.redis.get(RedisKeys.serverRustplusMap(serverId)).catch(() => null);
      if (rpRaw) {
        const rp = JSON.parse(rpRaw) as { oceanMargin?: number; monuments?: Array<{ token: string; x: number; y: number }> };
        return {
          serverId,
          seed,
          mapSize,
          oceanMargin: rp.oceanMargin ?? 500,
          source: 'rustplus',
          imageUrl: `/api/v1/servers/${encodeURIComponent(serverId)}/map-image`,
          rustmapsUrl: null,
          monuments: rp.monuments ?? [],
        };
      }
      if (sourceParam === 'rustplus') {
        return {
          serverId,
          seed,
          mapSize,
          oceanMargin: 500,
          source: 'rustplus_pending',
          imageUrl: null,
          rustmapsUrl: null,
          monuments: [],
        };
      }
    }

    const cacheKey = `${RedisKeys.serverMap(serverId)}:${sourceParam}:${mapSize}:${seed}`;
    const cached = await this.redis.get(cacheKey).catch(() => null);
    if (cached) {
      return JSON.parse(cached) as Record<string, unknown>;
    }

    let imageUrl: string | null = null;
    let rustmapsUrl: string | null = null;

    if (env.RUSTMAPS_API_KEY) {
      try {
        const res = await fetch(`https://api.rustmaps.com/v4/maps/${mapSize}/${seed}`, {
          headers: { 'X-API-Key': env.RUSTMAPS_API_KEY },
          ...(this.agent ? { agent: this.agent } : {}),
          timeout: 4500,
        });
        if (res.ok) {
          const json = (await res.json()) as {
            data?: { imageIconUrl?: string; imageUrl?: string; thumbnailUrl?: string; url?: string };
          };
          imageUrl =
            sourceParam === 'rustmaps_raw'
              ? (json.data?.imageUrl ?? json.data?.imageIconUrl ?? json.data?.thumbnailUrl ?? null)
              : (json.data?.imageIconUrl ?? json.data?.imageUrl ?? json.data?.thumbnailUrl ?? null);
          rustmapsUrl = json.data?.url ?? null;
        }
      } catch {
        // fallback cleanly to grid-only mode
      }
    }

    const payload = {
      serverId,
      seed,
      mapSize,
      oceanMargin: 0,
      source: sourceParam === 'rustmaps_raw' ? 'rustmaps_raw' : 'rustmaps_icons',
      imageUrl,
      rustmapsUrl,
      monuments: [],
    };
    await this.redis.set(cacheKey, JSON.stringify(payload), 'EX', 3600).catch(() => undefined);
    return payload;
  }

  @Get('servers/:id/info')
  async getServerInfo(@CurrentUser() currentUser: AuthenticatedUser, @Param('id') serverId: string) {
    await assertServerAccess(this.db, serverId, currentUser.userId);
    const raw = await this.redis.get(RedisKeys.serverInfo(serverId)).catch(() => null);
    return raw ? JSON.parse(raw) : null;
  }

  @Get('servers/:id/markers')
  async getServerMarkers(@CurrentUser() currentUser: AuthenticatedUser, @Param('id') serverId: string) {
    await assertServerAccess(this.db, serverId, currentUser.userId);
    const raw = await this.redis.get(RedisKeys.serverMarkers(serverId)).catch(() => null);
    return raw ? (JSON.parse(raw) as Record<string, unknown>) : { updatedAt: 0, markers: [] };
  }

  @Get('servers/:id/team')
  async getServerTeam(@CurrentUser() currentUser: AuthenticatedUser, @Param('id') serverId: string, @Query('linkId') linkId = 'default') {
    await assertServerAccess(this.db, serverId, currentUser.userId);
    const raw = await this.redis.get(RedisKeys.serverTeam(serverId, linkId)).catch(() => null);
    return raw ? (JSON.parse(raw) as Record<string, unknown>) : { updatedAt: 0, members: [] };
  }

  @Post('devices/group/toggle')
  async toggleGroup(@CurrentUser() currentUser: AuthenticatedUser, @Body() dto: ToggleGroupDto) {
    await assertUserServerAccess(this.db, dto.userServerId, currentUser.userId);
    const rows = await this.db
      .select({
        entityId: smartDevices.entityId,
        userServerId: smartDevices.userServerId,
        serverId: userServers.serverId,
      })
      .from(smartDevices)
      .innerJoin(userServers, eq(smartDevices.userServerId, userServers.id))
      .where(and(eq(smartDevices.userServerId, dto.userServerId), eq(smartDevices.groupName, dto.groupName)));

    for (const row of rows) {
      const cmd = RustPlusCmdSchema.parse({
        type: 'DEVICE_TOGGLE',
        reqId: randomUUID(),
        userServerId: row.userServerId,
        serverId: row.serverId,
        entityId: String(row.entityId),
        value: dto.value,
      });
      await this.redis.publish(PubSubChannels.rustplusCmd, JSON.stringify(cmd));
    }
    return { queuedCount: rows.length };
  }

  @Post('devices/:id/toggle')
  async toggleDevice(@CurrentUser() currentUser: AuthenticatedUser, @Param('id') deviceId: string, @Body() dto: ToggleDeviceDto) {
    await assertDeviceAccess(this.db, deviceId, currentUser.userId);
    const [row] = await this.db
      .select({
        entityId: smartDevices.entityId,
        userServerId: smartDevices.userServerId,
        serverId: userServers.serverId,
      })
      .from(smartDevices)
      .innerJoin(userServers, eq(smartDevices.userServerId, userServers.id))
      .where(eq(smartDevices.id, deviceId))
      .limit(1);

    if (!row) {
      throw new NotFoundException({ code: 'DEVICE_NOT_FOUND', message: 'Smart device not found' });
    }

    const cmd = RustPlusCmdSchema.parse({
      type: 'DEVICE_TOGGLE',
      reqId: randomUUID(),
      userServerId: row.userServerId,
      serverId: row.serverId,
      entityId: String(row.entityId),
      ...(dto.value !== undefined ? { value: dto.value } : {}),
    });

    await this.redis.publish(PubSubChannels.rustplusCmd, JSON.stringify(cmd));
    return { queued: true, reqId: cmd.reqId };
  }

  @Get('devices/:id/alarm-rule')
  async getAlarmRule(@CurrentUser() currentUser: AuthenticatedUser, @Param('id') deviceId: string) {
    await assertDeviceAccess(this.db, deviceId, currentUser.userId);
    const [rule] = await this.db
      .select()
      .from(alarmRules)
      .where(eq(alarmRules.deviceId, deviceId))
      .limit(1);
    return (
      rule ?? {
        deviceId,
        isEnabled: true,
        sendTgPush: true,
        escalateToCall: false,
        callDelaySec: 15,
        cooldownSec: 120,
      }
    );
  }

  @Put('devices/:id/alarm-rule')
  async upsertAlarmRule(@CurrentUser() currentUser: AuthenticatedUser, @Param('id') deviceId: string, @Body() dto: UpsertAlarmRuleDto) {
    await assertDeviceAccess(this.db, deviceId, currentUser.userId);
    const [dev] = await this.db
      .select({ id: smartDevices.id })
      .from(smartDevices)
      .where(eq(smartDevices.id, deviceId))
      .limit(1);
    if (!dev) {
      throw new NotFoundException({ code: 'DEVICE_NOT_FOUND', message: 'Smart device not found' });
    }

    const [saved] = await this.db
      .insert(alarmRules)
      .values({
        deviceId,
        isEnabled: dto.isEnabled ?? true,
        sendTgPush: dto.sendTgPush ?? true,
        escalateToCall: dto.escalateToCall ?? false,
        callDelaySec: dto.callDelaySec ?? 15,
        cooldownSec: dto.cooldownSec ?? 120,
      })
      .onConflictDoUpdate({
        target: alarmRules.deviceId,
        set: {
          ...(dto.isEnabled !== undefined ? { isEnabled: dto.isEnabled } : {}),
          ...(dto.sendTgPush !== undefined ? { sendTgPush: dto.sendTgPush } : {}),
          ...(dto.escalateToCall !== undefined ? { escalateToCall: dto.escalateToCall } : {}),
          ...(dto.callDelaySec !== undefined ? { callDelaySec: dto.callDelaySec } : {}),
          ...(dto.cooldownSec !== undefined ? { cooldownSec: dto.cooldownSec } : {}),
        },
      })
      .returning();

    return saved;
  }

  @Post('alerts/:id/ack')
  async ackAlert(@CurrentUser() currentUser: AuthenticatedUser, @Param('id') alertId: string) {
    const resolvedUserId = currentUser.userId;

    const idBigInt = BigInt(alertId);
    const [existing] = await this.db
      .select()
      .from(alertLogs)
      .where(and(eq(alertLogs.id, idBigInt), eq(alertLogs.userId, resolvedUserId)))
      .limit(1);

    if (!existing) {
      throw new NotFoundException({ code: 'ALERT_NOT_FOUND', message: 'Alert not found' });
    }

    if (existing.ackAt) {
      return { acknowledged: true, ackAt: existing.ackAt, idempotent: true };
    }

    const now = new Date();
    await this.db
      .update(alertLogs)
      .set({ ackByUserId: resolvedUserId, ackAt: now })
      .where(eq(alertLogs.id, idBigInt));

    return { acknowledged: true, ackAt: now, idempotent: false };
  }
}
