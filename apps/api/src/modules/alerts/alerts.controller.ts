import { Body, Controller, Get, Inject, Patch, Query, UseGuards } from '@nestjs/common';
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
import { AuthGuard, CurrentUser, type AuthenticatedUser } from '../../common/auth.guard.js';
import { DB_TOKEN, REDIS_TOKEN } from '../../infra/infra.module.js';

class UpdateAlertPrefsDto {
  @ApiProperty({ required: false, example: '123456789' })
  @IsOptional()
  @IsString()
  telegramId?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsObject()
  toggles?: Record<string, boolean>;
}

@ApiTags('alerts')
@UseGuards(AuthGuard)
@Controller('alerts')
export class AlertsController {
  constructor(
    @Inject(DB_TOKEN) private readonly db: Database,
    @Inject(REDIS_TOKEN) private readonly redis: Redis,
  ) {}

  @Get('preferences')
  async getPreferences(@CurrentUser() currentUser: AuthenticatedUser): Promise<AlertPreferences> {
    const telegramId = currentUser.telegramId;
    const cacheKey = telegramId ? RedisKeys.alertPrefs(telegramId) : `cache:alert_prefs:u:${currentUser.userId}`;
    const cached = await this.redis.get(cacheKey).catch(() => null);
    if (cached) {
      return AlertPreferencesSchema.parse(JSON.parse(cached));
    }

    const [user] = await this.db.select().from(users).where(eq(users.id, currentUser.userId)).limit(1);
    const normalized = AlertPreferencesSchema.parse({
      quiet_hours: user?.alertPrefs.quiet_hours ?? null,
      call_delay_sec: user?.alertPrefs.call_delay_sec ?? 15,
      toggles: { ...DEFAULT_ALERT_TOGGLES, ...(user?.alertPrefs.toggles ?? {}) },
    });

    await this.redis.set(cacheKey, JSON.stringify(normalized), 'EX', 300).catch(() => undefined);
    return normalized;
  }

  @Patch('preferences')
  async updatePreferences(
    @CurrentUser() currentUser: AuthenticatedUser,
    @Body() dto: UpdateAlertPrefsDto,
  ): Promise<AlertPreferences> {
    const [user] = await this.db.select().from(users).where(eq(users.id, currentUser.userId)).limit(1);
    if (!user) {
      return AlertPreferencesSchema.parse({});
    }

    const mergedToggles = AlertTogglesSchema.parse({
      ...DEFAULT_ALERT_TOGGLES,
      ...(user.alertPrefs.toggles ?? {}),
      ...(dto.toggles ?? {}),
    });

    const updatedPrefs: AlertPreferences = {
      quiet_hours: user.alertPrefs.quiet_hours ?? null,
      call_delay_sec: user.alertPrefs.call_delay_sec ?? 15,
      toggles: mergedToggles,
    };

    await this.db
      .update(users)
      .set({ alertPrefs: updatedPrefs, updatedAt: new Date() })
      .where(eq(users.id, user.id));

    const cacheKey = currentUser.telegramId
      ? RedisKeys.alertPrefs(currentUser.telegramId)
      : `cache:alert_prefs:u:${currentUser.userId}`;
    await this.redis.set(cacheKey, JSON.stringify(updatedPrefs), 'EX', 300).catch(() => undefined);
    return updatedPrefs;
  }

  @Get('logs')
  async getLogs(
    @CurrentUser() currentUser: AuthenticatedUser,
    @Query('limit') limitRaw?: string,
  ) {
    const limit = Math.max(1, Math.min(50, Number.parseInt(limitRaw ?? '25', 10) || 25));
    return this.db
      .select()
      .from(alertLogs)
      .where(eq(alertLogs.userId, currentUser.userId))
      .orderBy(desc(alertLogs.createdAt))
      .limit(limit);
  }
}
