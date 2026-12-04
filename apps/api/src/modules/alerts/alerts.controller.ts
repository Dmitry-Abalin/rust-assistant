import { Body, Controller, Get, Inject, Patch, Query } from '@nestjs/common';
import { ApiProperty, ApiTags } from '@nestjs/swagger';
import { alertLogs, desc, eq, users, type Database } from '@rust-saas/db';
import {
  AlertPreferencesSchema,
  AlertTogglesSchema,
  DEFAULT_ALERT_TOGGLES,
  RedisKeys,
  type AlertPreferences,
} from '@rust-saas/shared-types';
import { IsObject, IsOptional, IsString } from 'class-validator';
import type { Redis } from 'ioredis';
import { DB_TOKEN, REDIS_TOKEN } from '../../infra/infra.module.js';

class UpdateAlertPrefsDto {
  @ApiProperty({ example: '123456789' })
  @IsString()
  telegramId!: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsObject()
  toggles?: Record<string, boolean>;
}

@ApiTags('alerts')
@Controller('alerts')
export class AlertsController {
  constructor(
    @Inject(DB_TOKEN) private readonly db: Database,
    @Inject(REDIS_TOKEN) private readonly redis: Redis,
  ) {}

  @Get('preferences')
  async getPreferences(@Query('telegramId') telegramId: string): Promise<AlertPreferences> {
    if (!telegramId) {
      return AlertPreferencesSchema.parse({});
    }
    const cached = await this.redis.get(RedisKeys.alertPrefs(telegramId)).catch(() => null);
    if (cached) {
      return AlertPreferencesSchema.parse(JSON.parse(cached));
    }

    const tgBigInt = BigInt(telegramId);
    const [user] = await this.db.select().from(users).where(eq(users.telegramId, tgBigInt)).limit(1);
    const normalized = AlertPreferencesSchema.parse({
      quiet_hours: user?.alertPrefs.quiet_hours ?? null,
      call_delay_sec: user?.alertPrefs.call_delay_sec ?? 15,
      toggles: { ...DEFAULT_ALERT_TOGGLES, ...(user?.alertPrefs.toggles ?? {}) },
    });

    await this.redis.set(RedisKeys.alertPrefs(telegramId), JSON.stringify(normalized), 'EX', 300).catch(() => undefined);
    return normalized;
  }

  @Patch('preferences')
  async updatePreferences(@Body() dto: UpdateAlertPrefsDto): Promise<AlertPreferences> {
    const tgBigInt = BigInt(dto.telegramId);
    let [user] = await this.db.select().from(users).where(eq(users.telegramId, tgBigInt)).limit(1);
    if (!user) {
      [user] = await this.db.insert(users).values({ telegramId: tgBigInt }).returning();
    }

    const mergedToggles = AlertTogglesSchema.parse({
      ...DEFAULT_ALERT_TOGGLES,
      ...(user!.alertPrefs.toggles ?? {}),
      ...(dto.toggles ?? {}),
    });

    const updatedPrefs: AlertPreferences = {
      quiet_hours: user!.alertPrefs.quiet_hours ?? null,
      call_delay_sec: user!.alertPrefs.call_delay_sec ?? 15,
      toggles: mergedToggles,
    };

    await this.db
      .update(users)
      .set({ alertPrefs: updatedPrefs, updatedAt: new Date() })
      .where(eq(users.id, user!.id));

    await this.redis.set(RedisKeys.alertPrefs(dto.telegramId), JSON.stringify(updatedPrefs), 'EX', 300).catch(() => undefined);
    return updatedPrefs;
  }

  @Get('logs')
  async getLogs(
    @Query('telegramId') telegramId?: string,
    @Query('limit') limitRaw?: string,
  ) {
    if (!telegramId || !/^\d+$/.test(telegramId)) return [];
    const [user] = await this.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.telegramId, BigInt(telegramId)))
      .limit(1);
    if (!user) return [];

    const limit = Math.max(1, Math.min(50, Number.parseInt(limitRaw ?? '25', 10) || 25));
    return this.db
      .select()
      .from(alertLogs)
      .where(eq(alertLogs.userId, user.id))
      .orderBy(desc(alertLogs.createdAt))
      .limit(limit);
  }
}
