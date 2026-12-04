import { randomUUID } from 'node:crypto';
import https from 'node:https';
import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { clanCollaborators, clans, eq, trackedPlayers, users, type Database } from '@rust-saas/db';
import {
  OsintAiAnalysisSchema,
  OsintDossierSchema,
  RedisKeys,
  type OsintAiAnalysis,
  type OsintDossier,
} from '@rust-saas/shared-types';
import type { Redis } from 'ioredis';
import fetch from 'node-fetch';
import { SocksProxyAgent } from 'socks-proxy-agent';
import { env } from '../../config/env.js';
import { DB_TOKEN, REDIS_TOKEN } from '../../infra/infra.module.js';
import { queryA2SInfoAndPlayer, type A2SServerMatch } from './a2s-query.js';

@Injectable()
export class OsintService {
  private readonly agent = env.OUTBOUND_PROXY_URL
    ? new SocksProxyAgent(env.OUTBOUND_PROXY_URL)
    : undefined;
  private readonly gigaChatAgent = new https.Agent({ rejectUnauthorized: false });

  constructor(
    @Inject(DB_TOKEN) private readonly db: Database,
    @Inject(REDIS_TOKEN) private readonly redis: Redis,
  ) {}

  private async fetchJson<T>(url: string): Promise<T> {
    const res = await fetch(url, {
      ...(this.agent ? { agent: this.agent } : {}),
      timeout: 4000,
    });
    if (!res.ok) {
      throw new Error(`Upstream HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  }

  async resolveSteamId64(query: string): Promise<string | null> {
    const trimmed = query.trim();
    const direct = trimmed.match(/^\d{17}$/);
    if (direct) return direct[0];

    const profileMatch = trimmed.match(/steamcommunity\.com\/profiles\/(\d{17})/i);
    if (profileMatch?.[1]) return profileMatch[1];

    const vanityMatch = trimmed.match(/steamcommunity\.com\/id\/([^/?#]+)/i);
    const vanity = vanityMatch?.[1] ?? (/^[a-zA-Z0-9_-]{2,64}$/.test(trimmed) ? trimmed : null);
    if (!vanity || env.MOCK_EXTERNAL_APIS || !env.STEAM_WEB_API_KEY) {
      return null;
    }

    const vanityKey = `cache:osint:steam:vanity:${vanity.toLowerCase()}`;
    const cachedId = await this.redis.get(vanityKey).catch(() => null);
    if (cachedId) return cachedId;

    const data = await this.fetchJson<{ response?: { success?: number; steamid?: string } }>(
      `https://api.steampowered.com/ISteamUser/ResolveVanityURL/v1/?key=${encodeURIComponent(env.STEAM_WEB_API_KEY)}&vanityurl=${encodeURIComponent(vanity)}`,
    );
    if (data.response?.success === 1 && data.response.steamid) {
      await this.redis.set(vanityKey, data.response.steamid, 'EX', 3600).catch(() => undefined);
      return data.response.steamid;
    }
    return null;
  }

  private async resolveUserTier(telegramId?: string): Promise<{
    userId: string | null;
    tier: 'free' | 'pro' | 'clan' | 'clan_plus';
    quotaOwnerId: string | null;
  }> {
    if (!telegramId || !/^\d+$/.test(telegramId)) {
      return { userId: null, tier: 'free', quotaOwnerId: null };
    }
    const [u] = await this.db
      .select({
        id: users.id,
        tier: users.subscriptionTier,
        expiresAt: users.subscriptionExpiresAt,
      })
      .from(users)
      .where(eq(users.telegramId, BigInt(telegramId)))
      .limit(1);
    if (!u) return { userId: null, tier: 'free', quotaOwnerId: null };
    const active = u.tier !== 'free' && (!u.expiresAt || u.expiresAt.getTime() > Date.now());
    if (active && (u.tier === 'pro' || u.tier === 'clan' || u.tier === 'clan_plus')) {
      return { userId: u.id, tier: u.tier, quotaOwnerId: u.id };
    }

    const sharedRows = await this.db
      .select({
        ownerUserId: clans.ownerUserId,
        ownerTier: users.subscriptionTier,
        ownerExpiresAt: users.subscriptionExpiresAt,
      })
      .from(clanCollaborators)
      .innerJoin(clans, eq(clanCollaborators.clanId, clans.id))
      .innerJoin(users, eq(clans.ownerUserId, users.id))
      .where(eq(clanCollaborators.userId, u.id));

    for (const row of sharedRows) {
      const ownerActive =
        (row.ownerTier === 'clan' || row.ownerTier === 'clan_plus') &&
        (!row.ownerExpiresAt || row.ownerExpiresAt.getTime() > Date.now());
      if (ownerActive) {
        return { userId: u.id, tier: row.ownerTier as 'clan' | 'clan_plus', quotaOwnerId: row.ownerUserId };
      }
    }

    return { userId: u.id, tier: 'free', quotaOwnerId: u.id };
  }

  private buildBattleMetricsBlock(
    tier: 'free' | 'pro' | 'clan' | 'clan_plus',
    dossier: { personaName: string; currentServerName: string | null },
  ): NonNullable<OsintDossier['battlemetrics']> {
    if (tier === 'free') {
      return {
        available: false,
        status: 'locked',
        note: 'История серверов, смена ников и сессии BattleMetrics доступны на тарифе PRO.',
      };
    }
    if (!env.BATTLEMETRICS_API_TOKEN) {
      return {
        available: true,
        status: 'stub',
        note: 'Заглушка PRO: добавьте BATTLEMETRICS_API_TOKEN в .env для реальных данных BattleMetrics.',
        knownNames: [dossier.personaName],
        recentServers: dossier.currentServerName
          ? [{ name: dossier.currentServerName, lastSeen: new Date().toISOString() }]
          : [{ name: 'BattleMetrics History [STUB]', lastSeen: new Date().toISOString() }],
        peakHoursUtc: '18:00–23:00 UTC',
      };
    }
    return {
      available: true,
      status: 'live',
      knownNames: [dossier.personaName],
      recentServers: dossier.currentServerName
        ? [{ name: dossier.currentServerName, lastSeen: new Date().toISOString() }]
        : [],
    };
  }

  async lookup(query: string, telegramId?: string): Promise<OsintDossier> {
    const steamId64 = await this.resolveSteamId64(query);
    if (!steamId64) {
      throw new BadRequestException({
        code: 'INVALID_STEAM_QUERY',
        message: 'Provide a 17-digit SteamID64, Steam profile URL, or vanity name',
      });
    }

    const { tier } = await this.resolveUserTier(telegramId);

    const cacheKey = RedisKeys.osintSteam(steamId64);
    const cached = await this.redis.get(cacheKey).catch(() => null);
    if (cached) {
      const parsed = OsintDossierSchema.parse(JSON.parse(cached));
      if (env.MOCK_EXTERNAL_APIS || parsed.source !== 'mock') {
        return {
          ...parsed,
          source: 'cache',
          tier,
          battlemetrics: this.buildBattleMetricsBlock(tier, parsed),
        };
      }
    }

    let dossier: OsintDossier;
    let partialDegradation = false;
    let a2sOnline: A2SServerMatch | null = null;

    if (env.MOCK_EXTERNAL_APIS || !env.STEAM_WEB_API_KEY) {
      dossier = {
        steamId64,
        battlemetricsId: `bm_${steamId64.slice(-6)}`,
        personaName: `RustPlayer_${steamId64.slice(-4)}`,
        avatarUrl: null,
        vacBans: 0,
        gameBans: 0,
        estimatedHours: 1420.5,
        isOnline: true,
        currentServerName: 'Rustoria.co - EU Main [MOCK]',
        lastSeenAt: new Date().toISOString(),
        source: 'mock',
      };
    } else {
      const key = encodeURIComponent(env.STEAM_WEB_API_KEY);
      const [summaryRes, bansRes, gamesRes] = await Promise.allSettled([
        this.fetchJson<{
          response?: {
            players?: Array<{
              personaname?: string;
              avatarfull?: string;
              personastate?: number;
              gameextrainfo?: string;
              gameserverip?: string;
              lastlogoff?: number;
            }>;
          };
        }>(`https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/?key=${key}&steamids=${steamId64}`),
        this.fetchJson<{
          players?: Array<{ NumberOfVACBans?: number; NumberOfGameBans?: number }>;
        }>(`https://api.steampowered.com/ISteamUser/GetPlayerBans/v1/?key=${key}&steamids=${steamId64}`),
        this.fetchJson<{
          response?: { games?: Array<{ appid?: number; playtime_forever?: number }> };
        }>(
          `https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/?key=${key}&steamid=${steamId64}&include_played_free_games=1&appids_filter[0]=252490`,
        ),
      ]);

      if (summaryRes.status !== 'fulfilled') {
        throw summaryRes.reason;
      }
      const player = summaryRes.value.response?.players?.[0];
      if (!player) {
        throw new NotFoundException({ code: 'STEAM_PLAYER_NOT_FOUND', message: 'Steam profile not found' });
      }

      if (bansRes.status !== 'fulfilled' || gamesRes.status !== 'fulfilled') {
        partialDegradation = true;
      }

      const bans = bansRes.status === 'fulfilled' ? bansRes.value.players?.[0] : undefined;
      const rustGame =
        gamesRes.status === 'fulfilled'
          ? gamesRes.value.response?.games?.find((g) => g.appid === 252490)
          : undefined;
      const hours =
        rustGame?.playtime_forever !== undefined
          ? Math.round((rustGame.playtime_forever / 60) * 10) / 10
          : null;

      if (player.gameserverip && player.gameserverip.includes(':')) {
        const [gsIp, gsPortRaw] = player.gameserverip.split(':');
        const gsPort = Number(gsPortRaw);
        if (gsIp && Number.isFinite(gsPort) && gsPort > 0) {
          a2sOnline = await queryA2SInfoAndPlayer(gsIp, gsPort, player.personaname);
        }
      }

      dossier = {
        steamId64,
        battlemetricsId: null,
        personaName: player.personaname ?? `Unknown_${steamId64.slice(-4)}`,
        avatarUrl: player.avatarfull ?? null,
        vacBans: bans?.NumberOfVACBans ?? 0,
        gameBans: bans?.NumberOfGameBans ?? 0,
        estimatedHours: hours,
        isOnline: (player.personastate ?? 0) > 0,
        currentServerName: a2sOnline?.serverName ?? player.gameextrainfo ?? null,
        lastSeenAt: player.lastlogoff ? new Date(player.lastlogoff * 1000).toISOString() : null,
        source: 'live',
        a2sOnline,
      };
    }

    await this.db
      .insert(trackedPlayers)
      .values({
        steamId64: BigInt(dossier.steamId64),
        battlemetricsId: dossier.battlemetricsId,
        lastKnownName: dossier.personaName,
        avatarUrl: dossier.avatarUrl,
        vacBans: dossier.vacBans,
        gameBans: dossier.gameBans,
        estimatedHours: dossier.estimatedHours,
        isOnline: dossier.isOnline,
        lastSeenAt: dossier.lastSeenAt ? new Date(dossier.lastSeenAt) : null,
      })
      .onConflictDoUpdate({
        target: trackedPlayers.steamId64,
        set: {
          lastKnownName: dossier.personaName,
          avatarUrl: dossier.avatarUrl,
          vacBans: dossier.vacBans,
          gameBans: dossier.gameBans,
          estimatedHours: dossier.estimatedHours,
          isOnline: dossier.isOnline,
          updatedAt: new Date(),
        },
      });

    await this.redis
      .set(cacheKey, JSON.stringify(dossier), 'EX', partialDegradation ? 60 : 600)
      .catch(() => undefined);

    return {
      ...dossier,
      tier,
      a2sOnline: dossier.a2sOnline ?? a2sOnline,
      battlemetrics: this.buildBattleMetricsBlock(tier, dossier),
    };
  }

  async analyzeWithAi(query: string, telegramId?: string): Promise<OsintAiAnalysis> {
    const { userId, tier, quotaOwnerId } = await this.resolveUserTier(telegramId);
    if (tier === 'free') {
      return {
        available: false,
        status: 'locked',
        dailyLimit: 0,
        remainingToday: 0,
        summary: 'Нейроанализ досье доступен на тарифах PRO и CLAN.',
      };
    }

    const dossier = await this.lookup(query, telegramId);
    const dailyLimit =
      tier === 'clan_plus'
        ? env.AI_OSINT_DAILY_LIMIT_CLAN_PLUS
        : tier === 'clan'
          ? env.AI_OSINT_DAILY_LIMIT_CLAN
          : env.AI_OSINT_DAILY_LIMIT_PRO;
    const dayKey = new Date().toISOString().slice(0, 10);
    const scopeId =
      tier === 'clan' || tier === 'clan_plus'
        ? `clan:${quotaOwnerId ?? userId ?? telegramId ?? 'anon'}`
        : `user:${userId ?? telegramId ?? 'anon'}`;
    const quotaKey = `osint:ai:quota:${scopeId}:${dayKey}`;
    const aiCacheKey = `cache:osint:ai:${dossier.steamId64}`;

    const cachedRaw = await this.redis.get(aiCacheKey).catch(() => null);
    const currentUsed = Number((await this.redis.get(quotaKey).catch(() => '0')) ?? '0');
    if (cachedRaw) {
      const parsed = OsintAiAnalysisSchema.parse(JSON.parse(cachedRaw));
      return {
        ...parsed,
        cached: true,
        dailyLimit,
        remainingToday: Math.max(0, dailyLimit - currentUsed),
      };
    }

    if (currentUsed >= dailyLimit) {
      return {
        available: true,
        status: 'quota_exceeded',
        dailyLimit,
        remainingToday: 0,
        summary: `Дневной лимит нейроанализа (${dailyLimit}/день) исчерпан. Попробуйте завтра.`,
      };
    }

    const usedAfter = await this.redis.incr(quotaKey).catch(() => currentUsed + 1);
    if (usedAfter === 1) {
      await this.redis.expire(quotaKey, 86400).catch(() => undefined);
    }
    const remainingToday = Math.max(0, dailyLimit - usedAfter);

    const riskLevel: 'low' | 'medium' | 'high' =
      dossier.vacBans + dossier.gameBans > 0
        ? 'high'
        : dossier.estimatedHours !== null && dossier.estimatedHours < 250
          ? 'medium'
          : 'low';

    let result: OsintAiAnalysis;
    const compactInput: Record<string, unknown> = {
      n: dossier.personaName,
      vac: dossier.vacBans,
      gb: dossier.gameBans,
      hrs: dossier.estimatedHours,
      on: dossier.isOnline ? 1 : 0,
    };
    if (dossier.currentServerName) compactInput['srv'] = dossier.currentServerName;
    if (dossier.a2sOnline) {
      compactInput['a2s'] = {
        s: dossier.a2sOnline.serverName,
        p: `${dossier.a2sOnline.players}/${dossier.a2sOnline.maxPlayers}`,
      };
    }
    if (dossier.battlemetrics?.available) {
      if (dossier.battlemetrics.knownNames?.length) {
        compactInput['bmN'] = dossier.battlemetrics.knownNames.slice(0, 5);
      }
      if (dossier.battlemetrics.recentServers?.length) {
        compactInput['bmS'] = dossier.battlemetrics.recentServers.slice(0, 3).map((s) => s.name);
      }
      if (dossier.battlemetrics.peakHoursUtc) {
        compactInput['bmPk'] = dossier.battlemetrics.peakHoursUtc;
      }
    }

    const sysPrompt =
      'Ты OSINT-аналитик Rust. Отвечай ТОЛЬКО сжатым JSON без markdown и воды: {"riskLevel":"low|medium|high","playstyle":"<=6 слов","raidWindowHint":"<=12 слов","summary":"<=25 слов"}. Опирайся только на факты Steam и BattleMetrics.';
    const userPrompt = JSON.stringify(compactInput);

    if (env.GIGACHAT_AUTH_KEY) {
      const tokenCacheKey = 'osint:gigachat:token';
      let accessToken = await this.redis.get(tokenCacheKey).catch(() => null);
      if (!accessToken) {
        const oauthRes = await fetch('https://ngw.devices.sberbank.ru:9443/api/v2/oauth', {
          method: 'POST',
          agent: this.gigaChatAgent,
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            Accept: 'application/json',
            RqUID: randomUUID(),
            Authorization: `Basic ${env.GIGACHAT_AUTH_KEY}`,
          },
          body: `scope=${encodeURIComponent(env.GIGACHAT_SCOPE)}`,
          timeout: 8000,
        });
        if (!oauthRes.ok) {
          throw new Error(`GigaChat OAuth HTTP ${oauthRes.status}`);
        }
        const oauthJson = (await oauthRes.json()) as { access_token?: string };
        if (!oauthJson.access_token) {
          throw new Error('GigaChat OAuth missing access_token');
        }
        accessToken = oauthJson.access_token;
        await this.redis.set(tokenCacheKey, accessToken, 'EX', 1500).catch(() => undefined);
      }

      const gcRes = await fetch('https://gigachat.devices.sberbank.ru/api/v1/chat/completions', {
        method: 'POST',
        agent: this.gigaChatAgent,
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          model: env.GIGACHAT_MODEL,
          temperature: 0.1,
          max_tokens: 180,
          messages: [
            { role: 'system', content: sysPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
        timeout: 10000,
      });
      if (!gcRes.ok) {
        throw new Error(`GigaChat API HTTP ${gcRes.status}`);
      }
      const gcJson = (await gcRes.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const rawText = (gcJson.choices?.[0]?.message?.content ?? '{}')
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();
      let content: { riskLevel?: 'low' | 'medium' | 'high'; playstyle?: string; raidWindowHint?: string; summary?: string } = {};
      try {
        content = JSON.parse(rawText) as typeof content;
      } catch {
        content = { summary: rawText };
      }
      const rawRisk = String(content.riskLevel ?? '').toLowerCase();
      const normalizedRisk: 'low' | 'medium' | 'high' =
        rawRisk === 'high' || rawRisk.includes('высок')
          ? 'high'
          : rawRisk === 'medium' || rawRisk.includes('сред')
            ? 'medium'
            : rawRisk === 'low' || rawRisk.includes('низк')
              ? 'low'
              : riskLevel;
      result = {
        available: true,
        status: 'live',
        dailyLimit,
        remainingToday,
        riskLevel: normalizedRisk,
        playstyle: content.playstyle ?? 'Определяется по профилю',
        raidWindowHint: content.raidWindowHint ?? 'Недостаточно данных о расписании',
        summary: content.summary ?? 'Анализ выполнен через GigaChat.',
        cached: false,
      };
    } else if (!env.AI_OSINT_API_KEY) {
      const hrs = dossier.estimatedHours !== null ? `${dossier.estimatedHours} ч.` : 'часы скрыты';
      result = {
        available: true,
        status: 'stub',
        dailyLimit,
        remainingToday,
        riskLevel,
        playstyle:
          riskLevel === 'high'
            ? 'Подозрительный профиль (есть блокировки)'
            : dossier.estimatedHours !== null && dossier.estimatedHours > 1500
              ? 'Опытный мейн-аккаунт'
              : 'Возможный твинк / мало наигранных часов',
        raidWindowHint: dossier.isOnline ? 'Сейчас онлайн — лучше дождаться оффлайн-окна.' : 'Игрок оффлайн — благоприятное окно для разведки.',
        summary: `[Заглушка ИИ-анализа PRO] ${dossier.personaName}: ${hrs}, VAC/Game: ${dossier.vacBans}/${dossier.gameBans}. После добавления AI_OSINT_API_KEY в .env здесь будет живой LLM-разбор поведения и сессий.`,
        cached: false,
      };
    } else {
      const aiRes = await fetch(`${env.AI_OSINT_BASE_URL.replace(/\/+$/, '')}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${env.AI_OSINT_API_KEY}`,
        },
        body: JSON.stringify({
          model: env.AI_OSINT_MODEL,
          temperature: 0.1,
          max_tokens: 180,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: sysPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
        timeout: 8000,
      });
      if (!aiRes.ok) {
        throw new Error(`AI upstream HTTP ${aiRes.status}`);
      }
      const aiJson = (await aiRes.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const content = JSON.parse(aiJson.choices?.[0]?.message?.content ?? '{}') as {
        riskLevel?: 'low' | 'medium' | 'high';
        playstyle?: string;
        raidWindowHint?: string;
        summary?: string;
      };
      result = {
        available: true,
        status: 'live',
        dailyLimit,
        remainingToday,
        riskLevel: content.riskLevel ?? riskLevel,
        playstyle: content.playstyle ?? 'Определяется по сессиям',
        raidWindowHint: content.raidWindowHint ?? 'Недостаточно данных о расписании',
        summary: content.summary ?? 'Анализ выполнен.',
        cached: false,
      };
    }

    await this.redis.set(aiCacheKey, JSON.stringify(result), 'EX', 43200).catch(() => undefined);
    return result;
  }
}
