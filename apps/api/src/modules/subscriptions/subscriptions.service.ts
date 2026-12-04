import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, clanCollaborators, clans, type Database, eq, isNull, subscriptionKeys, users } from '@rust-saas/db';
import { env } from '../../config/env.js';
import { DB_TOKEN } from '../../infra/infra.module.js';

export function signKeyPayload(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('hex').slice(0, 6).toUpperCase();
}

export function generateSignedLicenseKey(durationDays: number, tier = 'pro', secret = env.ENCRYPTION_MASTER_KEY): string {
  const cleanTier = tier.toUpperCase();
  const rnd = randomBytes(4).toString('hex').toUpperCase();
  const payload = `RP-${cleanTier}-${durationDays}D-${rnd}`;
  const sig = signKeyPayload(payload, secret);
  return `${payload}-${sig}`;
}

export function verifySignedLicenseKeyFormat(rawKey: string, secret = env.ENCRYPTION_MASTER_KEY): {
  normalized: string;
  tier: string;
  durationDays: number;
} {
  const normalized = rawKey.trim().toUpperCase();
  const match = /^(RP-([A-Z0-9_]+)-(\d+)D-[A-F0-9]{8})-([A-F0-9]{6})$/.exec(normalized);
  if (!match) {
    throw new BadRequestException('Неверный формат ключа активации');
  }
  const [, payload, tier, daysStr, sig] = match;
  const expectedSig = signKeyPayload(payload!, secret);
  const a = Buffer.from(sig!, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new BadRequestException('Подпись ключа недействительна');
  }
  const durationDays = Number.parseInt(daysStr!, 10);
  if (!Number.isFinite(durationDays) || durationDays < 1 || durationDays > 3650) {
    throw new BadRequestException('Некорректный срок ключа');
  }
  return { normalized, tier: tier!.toLowerCase(), durationDays };
}

export function computeExtendedExpiration(currentExpiresAt: Date | null, durationDays: number, now = new Date()): Date {
  const baseMs =
    currentExpiresAt && currentExpiresAt.getTime() > now.getTime()
      ? currentExpiresAt.getTime()
      : now.getTime();
  return new Date(baseMs + durationDays * 86_400_000);
}

@Injectable()
export class SubscriptionsService {
  constructor(@Inject(DB_TOKEN) private readonly db: Database) {}

  private hashCode(normalized: string): string {
    return createHash('sha256').update(normalized).digest('hex');
  }

  async getPlans() {
    return {
      funpayUrl: env.FUNPAY_SHOP_URL,
      directPaymentEnabled: Boolean(env.PAYMENT_PROVIDER_URL),
      plans: [
        {
          id: 'free',
          tier: 'free',
          badge: null,
          periods: [
            { durationDays: 0, rub: 0, usd: 0 },
          ],
        },
        {
          id: 'pro',
          tier: 'pro',
          badge: 'POPULAR',
          periods: [
            { durationDays: 14, rub: 199, usd: 2.5 },
            { durationDays: 30, rub: 349, usd: 4.0 },
            { durationDays: 90, rub: 890, usd: 10.0 },
          ],
        },
        {
          id: 'clan',
          tier: 'clan',
          badge: 'SQUAD',
          periods: [
            { durationDays: 14, rub: 449, usd: 5.5 },
            { durationDays: 30, rub: 790, usd: 9.0 },
            { durationDays: 90, rub: 1990, usd: 22.0 },
          ],
        },
        {
          id: 'clan_plus',
          tier: 'clan_plus',
          badge: 'MAX 25',
          periods: [
            { durationDays: 14, rub: 790, usd: 9.5 },
            { durationDays: 30, rub: 1390, usd: 16.0 },
            { durationDays: 90, rub: 3490, usd: 40.0 },
          ],
        },
      ],
    };
  }

  async getStatus(telegramId?: string) {
    if (!telegramId || !/^\d+$/.test(telegramId)) {
      return { tier: 'free', expiresAt: null, isActive: false };
    }
    const [user] = await this.db
      .select({
        id: users.id,
        subscriptionTier: users.subscriptionTier,
        subscriptionExpiresAt: users.subscriptionExpiresAt,
      })
      .from(users)
      .where(eq(users.telegramId, BigInt(telegramId)))
      .limit(1);

    if (!user) {
      return { tier: 'free', expiresAt: null, isActive: false };
    }
    const isActive =
      user.subscriptionTier !== 'free' &&
      (!user.subscriptionExpiresAt || user.subscriptionExpiresAt.getTime() > Date.now());

    if (isActive) {
      return {
        tier: user.subscriptionTier,
        expiresAt: user.subscriptionExpiresAt ? user.subscriptionExpiresAt.toISOString() : null,
        isActive: true,
      };
    }

    // Check shared CLAN subscription via clanCollaborators -> clans -> owner
    const sharedRows = await this.db
      .select({
        clanId: clans.id,
        clanName: clans.name,
        ownerTier: users.subscriptionTier,
        ownerExpiresAt: users.subscriptionExpiresAt,
      })
      .from(clanCollaborators)
      .innerJoin(clans, eq(clanCollaborators.clanId, clans.id))
      .innerJoin(users, eq(clans.ownerUserId, users.id))
      .where(eq(clanCollaborators.userId, user.id));

    for (const row of sharedRows) {
      const ownerActive =
        (row.ownerTier === 'clan' || row.ownerTier === 'clan_plus') &&
        (!row.ownerExpiresAt || row.ownerExpiresAt.getTime() > Date.now());
      if (ownerActive) {
        return {
          tier: row.ownerTier,
          expiresAt: row.ownerExpiresAt ? row.ownerExpiresAt.toISOString() : null,
          isActive: true,
          sharedViaClan: {
            clanId: row.clanId,
            clanName: row.clanName,
          },
        };
      }
    }

    return {
      tier: 'free',
      expiresAt: user.subscriptionExpiresAt ? user.subscriptionExpiresAt.toISOString() : null,
      isActive: false,
    };
  }

  async activateKeyForUser(userId: string, rawCode: string) {
    const [user] = await this.db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user) {
      throw new NotFoundException('Пользователь не найден');
    }
    const { normalized } = verifySignedLicenseKeyFormat(rawCode);
    const codeHash = this.hashCode(normalized);

    const [claimed] = await this.db
      .update(subscriptionKeys)
      .set({
        redeemedByUserId: user.id,
        redeemedAt: new Date(),
      })
      .where(and(eq(subscriptionKeys.codeHash, codeHash), isNull(subscriptionKeys.redeemedAt)))
      .returning();

    if (!claimed) {
      const existing = await this.db.query.subscriptionKeys.findFirst({
        where: eq(subscriptionKeys.codeHash, codeHash),
      });
      if (!existing) {
        throw new NotFoundException('Ключ не найден в базе');
      }
      throw new BadRequestException('Этот ключ уже был активирован ранее');
    }

    const nextExpiresAt = computeExtendedExpiration(user.subscriptionExpiresAt, claimed.durationDays);
    await this.db
      .update(users)
      .set({
        subscriptionTier: claimed.tier,
        subscriptionExpiresAt: nextExpiresAt,
        updatedAt: new Date(),
      })
      .where(eq(users.id, user.id));

    return {
      activated: true,
      tier: claimed.tier,
      durationDays: claimed.durationDays,
      expiresAt: nextExpiresAt.toISOString(),
    };
  }

  async extendByUserId(userId: string, durationDays: number, tier = 'pro') {
    const [user] = await this.db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user) throw new NotFoundException('Пользователь не найден');
    const safeDays = Math.max(1, Math.min(3650, Math.floor(durationDays)));
    const nextExpiresAt = computeExtendedExpiration(user.subscriptionExpiresAt, safeDays);
    await this.db
      .update(users)
      .set({
        subscriptionTier: tier.toLowerCase(),
        subscriptionExpiresAt: nextExpiresAt,
        updatedAt: new Date(),
      })
      .where(eq(users.id, user.id));
    return {
      extended: true,
      userId: user.id,
      tier: tier.toLowerCase(),
      durationDays: safeDays,
      expiresAt: nextExpiresAt.toISOString(),
    };
  }

  async generateKeys(params: { durationDays: number; count: number; tier?: string | undefined }) {
    const count = Math.max(1, Math.min(50, Math.floor(params.count)));
    const durationDays = Math.max(1, Math.min(3650, Math.floor(params.durationDays)));
    const tier = (params.tier ?? 'pro').toLowerCase();

    const keys: string[] = [];
    for (let i = 0; i < count; i++) {
      const code = generateSignedLicenseKey(durationDays, tier);
      const codeHash = this.hashCode(code);
      const parts = code.split('-');
      const codeHint = `${parts[0]}-${parts[1]}-${parts[2]}-****-${parts[4]}`;
      await this.db.insert(subscriptionKeys).values({
        codeHash,
        codeHint,
        tier,
        durationDays,
      });
      keys.push(code);
    }

    return { count: keys.length, durationDays, tier, keys };
  }

  async activateKey(telegramId: string, rawCode: string) {
    if (!/^\d+$/.test(telegramId)) {
      throw new BadRequestException('Некорректный telegramId');
    }
    const { normalized } = verifySignedLicenseKeyFormat(rawCode);
    const codeHash = this.hashCode(normalized);

    const tgBig = BigInt(telegramId);
    let [user] = await this.db.select().from(users).where(eq(users.telegramId, tgBig)).limit(1);
    if (!user) {
      [user] = await this.db.insert(users).values({ telegramId: tgBig }).returning();
    }

    // Atomic single-use claim: only succeeds if redeemed_at IS NULL
    const [claimed] = await this.db
      .update(subscriptionKeys)
      .set({
        redeemedByUserId: user!.id,
        redeemedAt: new Date(),
      })
      .where(and(eq(subscriptionKeys.codeHash, codeHash), isNull(subscriptionKeys.redeemedAt)))
      .returning();

    if (!claimed) {
      const existing = await this.db.query.subscriptionKeys.findFirst({
        where: eq(subscriptionKeys.codeHash, codeHash),
      });
      if (!existing) {
        throw new NotFoundException('Ключ не найден в базе');
      }
      throw new BadRequestException('Этот ключ уже был активирован ранее');
    }

    const nextExpiresAt = computeExtendedExpiration(user!.subscriptionExpiresAt, claimed.durationDays);
    await this.db
      .update(users)
      .set({
        subscriptionTier: claimed.tier,
        subscriptionExpiresAt: nextExpiresAt,
        updatedAt: new Date(),
      })
      .where(eq(users.id, user!.id));

    return {
      activated: true,
      tier: claimed.tier,
      durationDays: claimed.durationDays,
      expiresAt: nextExpiresAt.toISOString(),
    };
  }

  async extendForUser(target: string, durationDays: number, tier = 'pro') {
    const clean = target.trim().replace(/^@/, '');
    if (!clean) throw new BadRequestException('Укажите Telegram ID или @username');

    let user;
    if (/^\d+$/.test(clean)) {
      const tgBig = BigInt(clean);
      [user] = await this.db.select().from(users).where(eq(users.telegramId, tgBig)).limit(1);
      if (!user) {
        [user] = await this.db.insert(users).values({ telegramId: tgBig }).returning();
      }
    } else {
      [user] = await this.db.select().from(users).where(eq(users.username, clean)).limit(1);
    }

    if (!user) {
      throw new NotFoundException('Пользователь ещё не запускал бота. Укажите числовой Telegram ID.');
    }

    const safeDays = Math.max(1, Math.min(3650, Math.floor(durationDays)));
    const nextExpiresAt = computeExtendedExpiration(user.subscriptionExpiresAt, safeDays);
    await this.db
      .update(users)
      .set({
        subscriptionTier: tier.toLowerCase(),
        subscriptionExpiresAt: nextExpiresAt,
        updatedAt: new Date(),
      })
      .where(eq(users.id, user.id));

    return {
      extended: true,
      telegramId: user.telegramId ? user.telegramId.toString() : null,
      username: user.username,
      tier: tier.toLowerCase(),
      durationDays: safeDays,
      expiresAt: nextExpiresAt.toISOString(),
    };
  }
}
