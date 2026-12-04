import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import {
  and,
  clanCollaborators,
  clanMembers,
  clans,
  type Database,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  or,
  playerSessions,
  trackedPlayers,
  users,
} from '@rust-saas/db';
import { PubSubChannels } from '@rust-saas/shared-types';
import type { Redis } from 'ioredis';
import { DB_TOKEN, REDIS_TOKEN } from '../../infra/infra.module.js';
import { OsintService } from '../osint/osint.service.js';

export interface SessionWindowInput {
  joinedAt: Date;
  leftAt: Date | null;
}

export interface HeatmapResult {
  clanId: string;
  days: number;
  memberCount: number;
  sessionCount: number;
  maxValue: number;
  /** 7 rows (0 = Mon .. 6 = Sun) x 24 columns (0..23 UTC hour), values = active minutes */
  matrix: number[][];
}

/**
 * Computes a 7x24 activity heatmap (Mon=0..Sun=6, Hour=0..23 UTC) from player sessions.
 * Each cell accumulates the total active minutes across all sessions within the trailing `days` window.
 */
export function computeActivityHeatmap(
  sessions: readonly SessionWindowInput[],
  days = 14,
  now = new Date(),
): { matrix: number[][]; maxValue: number } {
  const safeDays = Math.max(1, Math.min(90, Math.floor(days)));
  const matrix: number[][] = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  const nowMs = now.getTime();
  const windowStartMs = nowMs - safeDays * 86_400_000;

  for (const session of sessions) {
    const startMs = Math.max(windowStartMs, session.joinedAt.getTime());
    const endMs = Math.min(nowMs, (session.leftAt ?? now).getTime());
    if (endMs <= startMs) continue;

    let cursorMs = startMs;
    while (cursorMs < endMs) {
      const d = new Date(cursorMs);
      const nextHourMs = Date.UTC(
        d.getUTCFullYear(),
        d.getUTCMonth(),
        d.getUTCDate(),
        d.getUTCHours() + 1,
        0,
        0,
        0,
      );
      const sliceEndMs = Math.min(endMs, nextHourMs);
      const minutes = Math.max(1, Math.round((sliceEndMs - cursorMs) / 60_000));
      const isoDay = (d.getUTCDay() + 6) % 7; // Mon=0..Sun=6
      const hour = d.getUTCHours();
      matrix[isoDay]![hour]! += minutes;
      cursorMs = sliceEndMs;
    }
  }

  let maxValue = 0;
  for (const row of matrix) {
    for (const val of row) {
      if (val > maxValue) maxValue = val;
    }
  }

  return { matrix, maxValue };
}

@Injectable()
export class ClansService implements OnModuleInit, OnModuleDestroy {
  private sessionSyncTimer: NodeJS.Timeout | null = null;
  private isSyncingSessions = false;

  constructor(
    @Inject(DB_TOKEN) private readonly db: Database,
    @Inject(REDIS_TOKEN) private readonly redis: Redis,
    private readonly osintService: OsintService,
  ) {}

  onModuleInit(): void {
    this.sessionSyncTimer = setInterval(() => {
      void this.syncClanMemberSessions().catch(() => undefined);
    }, 180_000);
  }

  onModuleDestroy(): void {
    if (this.sessionSyncTimer) {
      clearInterval(this.sessionSyncTimer);
      this.sessionSyncTimer = null;
    }
  }

  private async syncClanMemberSessions(): Promise<void> {
    if (this.isSyncingSessions) return;
    this.isSyncingSessions = true;
    try {
      const rows = await this.db
        .select({
          steamId64: clanMembers.steamId64,
          clanId: clans.id,
          clanName: clans.name,
          notifyTg: clans.notifyTg,
          telegramId: users.telegramId,
          wasOnline: trackedPlayers.isOnline,
        })
        .from(clanMembers)
        .innerJoin(clans, eq(clanMembers.clanId, clans.id))
        .innerJoin(users, eq(clans.ownerUserId, users.id))
        .innerJoin(trackedPlayers, eq(clanMembers.steamId64, trackedPlayers.steamId64));

      if (rows.length === 0) return;

      const bySteam = new Map<string, typeof rows>();
      for (const r of rows) {
        const key = r.steamId64.toString();
        const list = bySteam.get(key) ?? [];
        list.push(r);
        bySteam.set(key, list);
      }

      const now = new Date();
      let processed = 0;
      for (const [steamIdStr, subscribers] of bySteam.entries()) {
        if (processed >= 25) break;
        processed += 1;
        const wasOnline = subscribers[0]!.wasOnline;
        try {
          const dossier = await this.osintService.lookup(steamIdStr);
          if (dossier.isOnline !== wasOnline) {
            const steamBig = BigInt(steamIdStr);
            if (dossier.isOnline) {
              await this.db.insert(playerSessions).values({
                steamId64: steamBig,
                bmServer: 'steam',
                joinedAt: now,
              });
            } else {
              await this.db
                .update(playerSessions)
                .set({ leftAt: now })
                .where(and(eq(playerSessions.steamId64, steamBig), isNull(playerSessions.leftAt)));
            }

            for (const sub of subscribers) {
              if (!sub.notifyTg || !sub.telegramId) continue;
              await this.redis.publish(
                PubSubChannels.eventsFanout,
                JSON.stringify({
                  type: 'CLAN_PLAYER_STATUS',
                  clanId: sub.clanId,
                  clanName: sub.clanName,
                  telegramId: sub.telegramId.toString(),
                  steamId64: steamIdStr,
                  personaName: dossier.personaName,
                  isOnline: dossier.isOnline,
                  ts: now.getTime(),
                }),
              );
            }
          }
        } catch {
          // Ignore single-player transient errors during polling
        }
        await new Promise((r) => setTimeout(r, 150));
      }
    } finally {
      this.isSyncingSessions = false;
    }
  }

  private async resolveOwnerUserId(
    ownerUserId?: string | undefined,
    telegramId?: string | undefined,
  ): Promise<string> {
    if (ownerUserId) return ownerUserId;
    if (!telegramId || !/^\d+$/.test(telegramId)) {
      throw new BadRequestException('Either ownerUserId or numeric telegramId is required');
    }

    const tgBigInt = BigInt(telegramId);
    const existing = await this.db.query.users.findFirst({
      where: eq(users.telegramId, tgBigInt),
    });
    if (existing) return existing.id;

    const [created] = await this.db
      .insert(users)
      .values({ telegramId: tgBigInt })
      .returning();
    if (!created) {
      throw new BadRequestException('Failed to create user for telegramId');
    }
    return created.id;
  }

  async listClans(params: { ownerUserId?: string | undefined; telegramId?: string | undefined }) {
    const ownerUserId = await this.resolveOwnerUserId(params.ownerUserId, params.telegramId);
    const sharedLinks = await this.db
      .select({ clanId: clanCollaborators.clanId })
      .from(clanCollaborators)
      .where(eq(clanCollaborators.userId, ownerUserId));
    const sharedClanIds = sharedLinks.map((s) => s.clanId);

    const rows = await this.db
      .select()
      .from(clans)
      .where(
        sharedClanIds.length > 0
          ? or(eq(clans.ownerUserId, ownerUserId), inArray(clans.id, sharedClanIds))
          : eq(clans.ownerUserId, ownerUserId),
      )
      .orderBy(desc(clans.createdAt));

    if (rows.length === 0) return [];

    const clanIds = rows.map((c) => c.id);
    const memberRows = await this.db
      .select({
        clanId: clanMembers.clanId,
        steamId64: clanMembers.steamId64,
        roleNote: clanMembers.roleNote,
        addedAt: clanMembers.addedAt,
        lastKnownName: trackedPlayers.lastKnownName,
        avatarUrl: trackedPlayers.avatarUrl,
        isOnline: trackedPlayers.isOnline,
        vacBans: trackedPlayers.vacBans,
        gameBans: trackedPlayers.gameBans,
        estimatedHours: trackedPlayers.estimatedHours,
        lastSeenAt: trackedPlayers.lastSeenAt,
      })
      .from(clanMembers)
      .innerJoin(trackedPlayers, eq(clanMembers.steamId64, trackedPlayers.steamId64))
      .where(inArray(clanMembers.clanId, clanIds));

    const collabRows = await this.db
      .select({
        clanId: clanCollaborators.clanId,
        userId: clanCollaborators.userId,
        role: clanCollaborators.role,
        telegramId: users.telegramId,
        username: users.username,
      })
      .from(clanCollaborators)
      .innerJoin(users, eq(clanCollaborators.userId, users.id))
      .where(inArray(clanCollaborators.clanId, clanIds));

    const membersByClan = new Map<string, typeof memberRows>();
    for (const m of memberRows) {
      const list = membersByClan.get(m.clanId) ?? [];
      list.push(m);
      membersByClan.set(m.clanId, list);
    }

    const collabsByClan = new Map<string, Array<{ userId: string; role: string; telegramId: string; username: string | null }>>();
    for (const c of collabRows) {
      const list = collabsByClan.get(c.clanId) ?? [];
      list.push({
        userId: c.userId,
        role: c.role,
        telegramId: c.telegramId ? c.telegramId.toString() : '',
        username: c.username,
      });
      collabsByClan.set(c.clanId, list);
    }

    return rows.map((clan) => ({
      ...clan,
      isOwner: clan.ownerUserId === ownerUserId,
      members: membersByClan.get(clan.id) ?? [],
      collaborators: collabsByClan.get(clan.id) ?? [],
    }));
  }

  async inviteCollaborator(clanId: string, target: string) {
    const clan = await this.db.query.clans.findFirst({ where: eq(clans.id, clanId) });
    if (!clan) throw new NotFoundException(`Clan ${clanId} not found`);

    const clean = target.trim().replace(/^@/, '');
    if (!clean) throw new BadRequestException('Укажите Telegram ID или @username');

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
      throw new NotFoundException('Пользователь ещё не запускал бота (@RustCompBot). Попросите его нажать /start или укажите числовой Telegram ID.');
    }

    const [owner] = await this.db
      .select({
        tier: users.subscriptionTier,
        expiresAt: users.subscriptionExpiresAt,
      })
      .from(users)
      .where(eq(users.id, clan.ownerUserId))
      .limit(1);
    const ownerActive = !owner?.expiresAt || owner.expiresAt.getTime() > Date.now();
    const isClanPlus = owner?.tier === 'clan_plus' && ownerActive;
    const maxCollabs = isClanPlus ? 25 : 10;

    const existingCollabs = await this.db
      .select({ userId: clanCollaborators.userId })
      .from(clanCollaborators)
      .where(eq(clanCollaborators.clanId, clanId));
    if (existingCollabs.length >= maxCollabs && !existingCollabs.some((c) => c.userId === userRow!.id)) {
      throw new BadRequestException(`Достигнут лимит соклановцев (максимум ${maxCollabs} участников на клан).`);
    }

    await this.db
      .insert(clanCollaborators)
      .values({ clanId, userId: userRow.id, role: 'editor' })
      .onConflictDoNothing();

    const sharedClanSubscription = (owner?.tier === 'clan' || owner?.tier === 'clan_plus') && ownerActive;

    return {
      clanId,
      clanName: clan.name,
      userId: userRow.id,
      telegramId: userRow.telegramId ? userRow.telegramId.toString() : null,
      username: userRow.username,
      sharedClanSubscription,
    };
  }

  async removeCollaborator(clanId: string, userId: string) {
    await this.db
      .delete(clanCollaborators)
      .where(and(eq(clanCollaborators.clanId, clanId), eq(clanCollaborators.userId, userId)));
    return { ok: true };
  }

  async createClan(dto: {
    ownerUserId?: string | undefined;
    telegramId?: string | undefined;
    name: string;
    tag?: string | undefined;
    tagColor?: string | undefined;
    notes?: string | undefined;
  }) {
    const ownerUserId = await this.resolveOwnerUserId(dto.ownerUserId, dto.telegramId);
    const [created] = await this.db
      .insert(clans)
      .values({
        ownerUserId,
        name: dto.name.trim(),
        tag: dto.tag?.trim() || null,
        tagColor: dto.tagColor || '#A855F7',
        notes: dto.notes?.trim() || null,
      })
      .returning();

    return {
      ...created,
      members: [],
    };
  }

  async deleteClan(clanId: string) {
    const [deleted] = await this.db
      .delete(clans)
      .where(eq(clans.id, clanId))
      .returning();
    if (!deleted) {
      throw new NotFoundException(`Clan ${clanId} not found`);
    }
    return { ok: true, id: clanId };
  }

  async addMember(clanId: string, steamQuery: string, roleNote?: string) {
    const clan = await this.db.query.clans.findFirst({
      where: eq(clans.id, clanId),
    });
    if (!clan) {
      throw new NotFoundException(`Clan ${clanId} not found`);
    }

    const dossier = await this.osintService.lookup(steamQuery);
    const steamId64 = BigInt(dossier.steamId64);

    await this.db
      .insert(clanMembers)
      .values({
        clanId,
        steamId64,
        roleNote: roleNote?.trim() || null,
      })
      .onConflictDoUpdate({
        target: [clanMembers.clanId, clanMembers.steamId64],
        set: { roleNote: roleNote?.trim() || null },
      });

    return {
      clanId,
      steamId64: dossier.steamId64,
      roleNote: roleNote?.trim() || null,
      dossier,
    };
  }

  async removeMember(clanId: string, steamId64Str: string) {
    if (!/^\d{17}$/.test(steamId64Str)) {
      throw new BadRequestException('steamId64 must be a 17-digit SteamID64');
    }
    const [deleted] = await this.db
      .delete(clanMembers)
      .where(and(eq(clanMembers.clanId, clanId), eq(clanMembers.steamId64, BigInt(steamId64Str))))
      .returning();

    if (!deleted) {
      throw new NotFoundException(`Member ${steamId64Str} not found in clan ${clanId}`);
    }
    return { ok: true, clanId, steamId64: steamId64Str };
  }

  async getHeatmap(clanId: string, days = 14): Promise<HeatmapResult> {
    const clan = await this.db.query.clans.findFirst({
      where: eq(clans.id, clanId),
    });
    if (!clan) {
      throw new NotFoundException(`Clan ${clanId} not found`);
    }

    const members = await this.db
      .select({ steamId64: clanMembers.steamId64 })
      .from(clanMembers)
      .where(eq(clanMembers.clanId, clanId));

    const safeDays = Math.max(1, Math.min(90, Math.floor(days)));
    if (members.length === 0) {
      const { matrix, maxValue } = computeActivityHeatmap([], safeDays);
      return {
        clanId,
        days: safeDays,
        memberCount: 0,
        sessionCount: 0,
        maxValue,
        matrix,
      };
    }

    const cutoff = new Date(Date.now() - safeDays * 86_400_000);
    const steamIds = members.map((m) => m.steamId64);
    const sessions = await this.db
      .select({
        joinedAt: playerSessions.joinedAt,
        leftAt: playerSessions.leftAt,
      })
      .from(playerSessions)
      .where(and(inArray(playerSessions.steamId64, steamIds), gte(playerSessions.joinedAt, cutoff)));

    const { matrix, maxValue } = computeActivityHeatmap(sessions, safeDays);
    return {
      clanId,
      days: safeDays,
      memberCount: members.length,
      sessionCount: sessions.length,
      maxValue,
      matrix,
    };
  }
}
