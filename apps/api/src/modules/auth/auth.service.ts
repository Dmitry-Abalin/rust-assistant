import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { BadRequestException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { and, clientSessions, eq, users, type Database } from '@rust-saas/db';
import { RedisKeys } from '@rust-saas/shared-types';
import type { Redis } from 'ioredis';
import fetch from 'node-fetch';
import { SocksProxyAgent } from 'socks-proxy-agent';
import { env } from '../../config/env.js';
import { DB_TOKEN, REDIS_TOKEN } from '../../infra/infra.module.js';

@Injectable()
export class AuthService {
  private readonly agent = env.OUTBOUND_PROXY_URL
    ? new SocksProxyAgent(env.OUTBOUND_PROXY_URL)
    : undefined;

  constructor(
    @Inject(DB_TOKEN) private readonly db: Database,
    @Inject(REDIS_TOKEN) private readonly redis: Redis,
  ) {}

  verifyTelegramInitData(initData: string): { telegramId: string; username: string | null } {
    if (!env.TELEGRAM_BOT_TOKEN) {
      throw new BadRequestException({ code: 'BOT_TOKEN_MISSING', message: 'TELEGRAM_BOT_TOKEN is not configured' });
    }
    const params = new URLSearchParams(initData);
    const hash = params.get('hash');
    if (!hash) {
      throw new UnauthorizedException({ code: 'INVALID_INIT_DATA', message: 'Missing hash in initData' });
    }
    params.delete('hash');
    const dataCheckString = Array.from(params.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}=${v}`)
      .join('\n');

    const secretKey = createHmac('sha256', 'WebAppData').update(env.TELEGRAM_BOT_TOKEN).digest();
    const expectedHash = createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

    const hashBuf = Buffer.from(hash, 'hex');
    const expectedBuf = Buffer.from(expectedHash, 'hex');
    if (hashBuf.length !== expectedBuf.length || !timingSafeEqual(hashBuf, expectedBuf)) {
      throw new UnauthorizedException({ code: 'INVALID_INIT_DATA', message: 'Signature mismatch' });
    }

    const authDateRaw = Number(params.get('auth_date') ?? '0');
    const nowSec = Math.floor(Date.now() / 1000);
    if (!Number.isFinite(authDateRaw) || authDateRaw <= 0 || nowSec - authDateRaw > 86_400 || authDateRaw - nowSec > 300) {
      throw new UnauthorizedException({ code: 'EXPIRED_INIT_DATA', message: 'Telegram initData is expired or missing auth_date' });
    }

    const userRaw = params.get('user');
    if (!userRaw) {
      throw new UnauthorizedException({ code: 'INVALID_INIT_DATA', message: 'Missing user payload' });
    }
    const parsed = JSON.parse(userRaw) as { id?: number | string; username?: string };
    if (!parsed.id) {
      throw new UnauthorizedException({ code: 'INVALID_INIT_DATA', message: 'Missing user.id' });
    }
    return { telegramId: String(parsed.id), username: parsed.username ?? null };
  }

  async upsertTelegramUser(telegramId: string, username: string | null) {
    const tgBigInt = BigInt(telegramId);
    const existing = await this.db.select().from(users).where(eq(users.telegramId, tgBigInt)).limit(1);
    if (existing[0]) {
      return existing[0];
    }
    const [created] = await this.db
      .insert(users)
      .values({ telegramId: tgBigInt, username })
      .returning();
    return created!;
  }

  async createDesktopPairCode(telegramId: string): Promise<{ code: string; expiresInSeconds: number }> {
    const ttl = 300;
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = String(randomInt(100_000, 1_000_000));
      const ok = await this.redis.set(RedisKeys.pairCode(code), telegramId, 'EX', ttl, 'NX');
      if (ok === 'OK') {
        return { code, expiresInSeconds: ttl };
      }
    }
    throw new Error('Failed to allocate unique pair code');
  }

  async consumeDesktopPairCode(code: string): Promise<{ telegramId: string }> {
    const key = RedisKeys.pairCode(code);
    const telegramId = await this.redis.get(key);
    if (!telegramId) {
      throw new UnauthorizedException({ code: 'INVALID_PAIR_CODE', message: 'Pair code expired or invalid' });
    }
    await this.redis.del(key);
    return { telegramId };
  }

  private formatSubscription(user: { subscriptionTier: string; subscriptionExpiresAt: Date | null }) {
    const isActive =
      user.subscriptionTier !== 'free' &&
      (!user.subscriptionExpiresAt || user.subscriptionExpiresAt.getTime() > Date.now());
    return {
      tier: user.subscriptionTier,
      expiresAt: user.subscriptionExpiresAt ? user.subscriptionExpiresAt.toISOString() : null,
      isActive,
    };
  }

  async createDesktopSession(params: {
    userId: string;
    deviceName?: string | undefined;
    appVersion?: string | undefined;
  }): Promise<string> {
    const sessionToken = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(sessionToken).digest('hex');

    await this.db.insert(clientSessions).values({
      userId: params.userId,
      clientType: 'desktop',
      deviceName: params.deviceName?.slice(0, 100) || 'Windows Desktop',
      refreshTokenHash: tokenHash,
      appVersion: params.appVersion?.slice(0, 32) || '0.1.0',
    });

    return sessionToken;
  }

  async verifyDesktopSession(authHeader?: string) {
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      throw new UnauthorizedException({ code: 'MISSING_SESSION', message: 'Missing Bearer session token' });
    }
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const [row] = await this.db
      .select({
        sessionId: clientSessions.id,
        deviceName: clientSessions.deviceName,
        isRevoked: clientSessions.isRevoked,
        userId: users.id,
        telegramId: users.telegramId,
        username: users.username,
        subscriptionTier: users.subscriptionTier,
        subscriptionExpiresAt: users.subscriptionExpiresAt,
      })
      .from(clientSessions)
      .innerJoin(users, eq(clientSessions.userId, users.id))
      .where(and(eq(clientSessions.refreshTokenHash, tokenHash), eq(clientSessions.isRevoked, false)))
      .limit(1);

    if (!row) {
      throw new UnauthorizedException({ code: 'INVALID_SESSION', message: 'Desktop session revoked or invalid' });
    }

    await this.db
      .update(clientSessions)
      .set({ lastSeenAt: new Date() })
      .where(eq(clientSessions.id, row.sessionId));

    return {
      userId: row.userId,
      telegramId: row.telegramId ? row.telegramId.toString() : null,
      username: row.username,
      deviceName: row.deviceName,
      subscription: this.formatSubscription(row),
    };
  }

  signWebToken(userId: string, ttlSeconds = 30 * 86_400): string {
    const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
    const payload = Buffer.from(JSON.stringify({ sub: userId, exp })).toString('base64url');
    const sig = createHmac('sha256', env.JWT_SECRET).update(payload).digest('base64url');
    return `${payload}.${sig}`;
  }

  verifyWebToken(tokenOrHeader?: string): { userId: string } {
    const token = tokenOrHeader?.startsWith('Bearer ') ? tokenOrHeader.slice(7).trim() : (tokenOrHeader?.trim() ?? '');
    const parts = token.split('.');
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      throw new UnauthorizedException({ code: 'INVALID_WEB_TOKEN', message: 'Invalid or missing session token' });
    }
    const [payload, sig] = parts;
    const expected = createHmac('sha256', env.JWT_SECRET).update(payload).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new UnauthorizedException({ code: 'INVALID_WEB_TOKEN', message: 'Session token signature mismatch' });
    }
    let decoded: { sub?: string; exp?: number };
    try {
      decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { sub?: string; exp?: number };
    } catch {
      throw new UnauthorizedException({ code: 'INVALID_WEB_TOKEN', message: 'Malformed token payload' });
    }
    if (!decoded.sub || !decoded.exp || decoded.exp < Math.floor(Date.now() / 1000)) {
      throw new UnauthorizedException({ code: 'WEB_TOKEN_EXPIRED', message: 'Session token expired' });
    }
    return { userId: decoded.sub };
  }

  verifyTelegramWidgetAuth(payload: Record<string, string | number | undefined>): {
    telegramId: string;
    username: string | null;
  } {
    if (!env.TELEGRAM_BOT_TOKEN) {
      throw new BadRequestException({ code: 'BOT_TOKEN_MISSING', message: 'TELEGRAM_BOT_TOKEN is not configured' });
    }
    const hash = String(payload['hash'] ?? '');
    if (!hash) {
      throw new UnauthorizedException({ code: 'INVALID_WIDGET_AUTH', message: 'Missing Telegram Login Widget hash' });
    }
    const entries: Array<[string, string]> = [];
    for (const [k, v] of Object.entries(payload)) {
      if (k === 'hash' || v === undefined || v === null || v === '') continue;
      entries.push([k, String(v)]);
    }
    entries.sort(([a], [b]) => a.localeCompare(b));
    const dataCheckString = entries.map(([k, v]) => `${k}=${v}`).join('\n');

    const secretKey = createHash('sha256').update(env.TELEGRAM_BOT_TOKEN).digest();
    const expectedHash = createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

    const a = Buffer.from(hash, 'hex');
    const b = Buffer.from(expectedHash, 'hex');
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new UnauthorizedException({ code: 'INVALID_WIDGET_AUTH', message: 'Widget signature mismatch' });
    }

    const authDate = Number(payload['auth_date'] ?? 0);
    if (!authDate || Math.abs(Math.floor(Date.now() / 1000) - authDate) > 86_400) {
      throw new UnauthorizedException({ code: 'WIDGET_AUTH_EXPIRED', message: 'Telegram auth_date expired' });
    }

    const id = payload['id'];
    if (!id) {
      throw new UnauthorizedException({ code: 'INVALID_WIDGET_AUTH', message: 'Missing user id' });
    }
    return {
      telegramId: String(id),
      username: payload['username'] ? String(payload['username']) : null,
    };
  }

  async upsertSteamUser(steamId64: string) {
    const steamBig = BigInt(steamId64);
    const existing = await this.db.select().from(users).where(eq(users.steamId64, steamBig)).limit(1);
    if (existing[0]) return existing[0];
    const [created] = await this.db
      .insert(users)
      .values({ steamId64: steamBig })
      .returning();
    return created!;
  }

  async getWebProfile(authHeader?: string) {
    const { userId } = this.verifyWebToken(authHeader);
    const [user] = await this.db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user) {
      throw new UnauthorizedException({ code: 'USER_NOT_FOUND', message: 'User does not exist' });
    }
    return {
      userId: user.id,
      telegramId: user.telegramId ? user.telegramId.toString() : null,
      steamId64: user.steamId64 ? user.steamId64.toString() : null,
      username: user.username,
      linkedProviders: {
        telegram: user.telegramId !== null,
        steam: user.steamId64 !== null,
      },
      subscription: this.formatSubscription(user),
    };
  }

  async linkTelegramToUser(userId: string, telegramId: string, username: string | null) {
    const tgBig = BigInt(telegramId);
    const [currentUser] = await this.db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!currentUser) {
      throw new UnauthorizedException({ code: 'USER_NOT_FOUND', message: 'User not found' });
    }
    const [existingTg] = await this.db.select().from(users).where(eq(users.telegramId, tgBig)).limit(1);
    if (existingTg && existingTg.id !== currentUser.id) {
      // Attach Steam onto the primary Telegram account if current user is Steam-only and Telegram user has no Steam
      if (!existingTg.steamId64 && currentUser.steamId64) {
        const mergedExpires =
          currentUser.subscriptionExpiresAt &&
          (!existingTg.subscriptionExpiresAt ||
            currentUser.subscriptionExpiresAt.getTime() > existingTg.subscriptionExpiresAt.getTime())
            ? currentUser.subscriptionExpiresAt
            : existingTg.subscriptionExpiresAt;
        const mergedTier =
          currentUser.subscriptionTier !== 'free' && existingTg.subscriptionTier === 'free'
            ? currentUser.subscriptionTier
            : existingTg.subscriptionTier;

        await this.db.delete(users).where(eq(users.id, currentUser.id));
        const [updated] = await this.db
          .update(users)
          .set({
            steamId64: currentUser.steamId64,
            ...(username ? { username } : {}),
            subscriptionTier: mergedTier,
            subscriptionExpiresAt: mergedExpires,
            updatedAt: new Date(),
          })
          .where(eq(users.id, existingTg.id))
          .returning();
        return { user: updated!, webToken: this.signWebToken(updated!.id) };
      }
      throw new BadRequestException({
        code: 'TELEGRAM_ALREADY_LINKED',
        message: 'Этот Telegram уже привязан к другому аккаунту с другим SteamID',
      });
    }

    const [updated] = await this.db
      .update(users)
      .set({
        telegramId: tgBig,
        ...(username ? { username } : {}),
        updatedAt: new Date(),
      })
      .where(eq(users.id, currentUser.id))
      .returning();
    return { user: updated!, webToken: this.signWebToken(updated!.id) };
  }

  buildSteamLoginUrl(opts: { callbackBaseUrl: string; redirectOrigin?: string; linkUserId?: string }): string {
    const mode = opts.linkUserId ? 'link' : 'login';
    const stateObj = {
      mode,
      uid: opts.linkUserId ?? '',
      r: opts.redirectOrigin ?? env.WEB_ORIGIN,
    };
    const state = Buffer.from(JSON.stringify(stateObj)).toString('base64url');
    const sig = createHmac('sha256', env.JWT_SECRET).update(state).digest('hex').slice(0, 16);
    const returnTo = `${opts.callbackBaseUrl}/api/v1/auth/steam/callback?st=${encodeURIComponent(state)}&sig=${sig}`;
    const params = new URLSearchParams({
      'openid.ns': 'http://specs.openid.net/auth/2.0',
      'openid.mode': 'checkid_setup',
      'openid.return_to': returnTo,
      'openid.realm': opts.callbackBaseUrl,
      'openid.identity': 'http://specs.openid.net/auth/2.0/identifier_select',
      'openid.claimed_id': 'http://specs.openid.net/auth/2.0/identifier_select',
    });
    return `https://steamcommunity.com/openid/login?${params.toString()}`;
  }

  buildSteamOpenIdUrl(telegramId: string, callbackBaseUrl: string): string {
    const sig = createHmac('sha256', env.JWT_SECRET).update(telegramId).digest('hex').slice(0, 16);
    const returnTo = `${callbackBaseUrl}/api/v1/auth/steam/callback?tg=${encodeURIComponent(telegramId)}&sig=${sig}`;
    const params = new URLSearchParams({
      'openid.ns': 'http://specs.openid.net/auth/2.0',
      'openid.mode': 'checkid_setup',
      'openid.return_to': returnTo,
      'openid.realm': callbackBaseUrl,
      'openid.identity': 'http://specs.openid.net/auth/2.0/identifier_select',
      'openid.claimed_id': 'http://specs.openid.net/auth/2.0/identifier_select',
    });
    return `https://steamcommunity.com/openid/login?${params.toString()}`;
  }

  async verifySteamOpenIdCallback(query: Record<string, string>): Promise<{
    telegramId: string | null;
    steamId64: string;
    userId: string;
    webToken: string;
    redirectUrl?: string;
  }> {
    const stateRaw = query['st'];
    const tgRaw = query['tg'] ?? '';
    const sig = query['sig'] ?? '';

    let state: { mode: 'login' | 'link' | 'legacy_tg'; uid?: string; r?: string } | null = null;
    if (stateRaw) {
      const expected = createHmac('sha256', env.JWT_SECRET).update(stateRaw).digest('hex').slice(0, 16);
      if (sig !== expected) {
        throw new UnauthorizedException({ code: 'INVALID_STEAM_STATE', message: 'Invalid web state signature' });
      }
      state = JSON.parse(Buffer.from(stateRaw, 'base64url').toString('utf8')) as {
        mode: 'login' | 'link';
        uid?: string;
        r?: string;
      };
    } else {
      const expectedSig = createHmac('sha256', env.JWT_SECRET).update(tgRaw).digest('hex').slice(0, 16);
      if (!tgRaw || sig !== expectedSig) {
        throw new UnauthorizedException({ code: 'INVALID_STEAM_STATE', message: 'Invalid state signature' });
      }
      state = { mode: 'legacy_tg' };
    }

    const claimedId = query['openid.claimed_id'] ?? '';
    const match = claimedId.match(/https?:\/\/steamcommunity\.com\/openid\/id\/(\d{17})/i);
    if (!match?.[1]) {
      throw new UnauthorizedException({ code: 'INVALID_STEAM_CLAIMED_ID', message: 'Missing SteamID64' });
    }
    const steamId64 = match[1];

    const verifyParams = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) {
      if (k.startsWith('openid.')) {
        verifyParams.set(k, v);
      }
    }
    verifyParams.set('openid.mode', 'check_authentication');

    const res = await fetch('https://steamcommunity.com/openid/login', {
      method: 'POST',
      body: verifyParams.toString(),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      ...(this.agent ? { agent: this.agent } : {}),
      timeout: 5000,
    });
    const text = await res.text();
    if (!text.includes('is_valid:true')) {
      throw new UnauthorizedException({ code: 'STEAM_OPENID_FAILED', message: 'Steam OpenID verification failed' });
    }

    if (state.mode === 'legacy_tg') {
      const user = await this.upsertTelegramUser(tgRaw, null);
      await this.db
        .update(users)
        .set({ steamId64: BigInt(steamId64), updatedAt: new Date() })
        .where(eq(users.id, user.id));
      return {
        telegramId: tgRaw,
        steamId64,
        userId: user.id,
        webToken: this.signWebToken(user.id),
      };
    }

    if (state.mode === 'link' && state.uid) {
      await this.db
        .update(users)
        .set({ steamId64: BigInt(steamId64), updatedAt: new Date() })
        .where(eq(users.id, state.uid));
      const webToken = this.signWebToken(state.uid);
      const base = (state.r || env.WEB_ORIGIN).replace(/\/+$/, '');
      return {
        telegramId: null,
        steamId64,
        userId: state.uid,
        webToken,
        redirectUrl: `${base}/?auth_token=${encodeURIComponent(webToken)}&steam_linked=${steamId64}#cabinet`,
      };
    }

    const steamUser = await this.upsertSteamUser(steamId64);
    const webToken = this.signWebToken(steamUser.id);
    const base = (state.r || env.WEB_ORIGIN).replace(/\/+$/, '');
    return {
      telegramId: steamUser.telegramId ? steamUser.telegramId.toString() : null,
      steamId64,
      userId: steamUser.id,
      webToken,
      redirectUrl: `${base}/?auth_token=${encodeURIComponent(webToken)}#cabinet`,
    };
  }
}
