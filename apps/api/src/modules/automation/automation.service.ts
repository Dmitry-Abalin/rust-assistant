import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  and,
  automationScenarios,
  desc,
  eq,
  rustServers,
  smartDevices,
  users,
  userServers,
  vendingAlerts,
  type Database,
} from '@rust-saas/db';
import { RedisKeys } from '@rust-saas/shared-types';
import type { Redis } from 'ioredis';
import { DB_TOKEN, REDIS_TOKEN } from '../../infra/infra.module.js';

export const TC_UPKEEP_ITEMS = [
  { itemId: -151838493, key: 'wood', label: 'Дерево' },
  { itemId: -2099697608, key: 'stones', label: 'Камень' },
  { itemId: 69511070, key: 'metal', label: 'МВК / Металл' },
  { itemId: 317398316, key: 'hqm', label: 'МВК (HQM)' },
] as const;

export interface StorageSnapshot {
  ts: number;
  protectionExpiry: number;
  hasProtection: boolean;
  resources: Record<string, number>;
}

export interface ResourceUpkeepEstimate {
  itemId: number;
  label: string;
  quantity: number;
  hourlyRate: number | null;
  dailyRate24h: number | null;
  hoursLeft: number | null;
}

export interface StorageUpkeepSummary {
  resources: ResourceUpkeepEstimate[];
  estimatedHoursLeft: number | null;
  source: 'burn_rate' | 'rustplus_expiry' | 'insufficient_data';
  sampleCount: number;
  lastSampleAt: number | null;
}

/**
 * Computes real 24h TC upkeep burn-rate and remaining protection hours
 * from multiple historical storage_monitor snapshots.
 */
export function estimateUpkeepFromSnapshots(
  rawSnapshots: StorageSnapshot[],
  nowMs = Date.now(),
): StorageUpkeepSummary {
  if (rawSnapshots.length === 0) {
    return {
      resources: [],
      estimatedHoursLeft: null,
      source: 'insufficient_data',
      sampleCount: 0,
      lastSampleAt: null,
    };
  }

  const snapshots = [...rawSnapshots].sort((a, b) => a.ts - b.ts);
  const latest = snapshots[snapshots.length - 1];
  if (!latest) {
    return {
      resources: [],
      estimatedHoursLeft: null,
      source: 'insufficient_data',
      sampleCount: 0,
      lastSampleAt: null,
    };
  }

  const resources: ResourceUpkeepEstimate[] = TC_UPKEEP_ITEMS.map((item) => {
    const idKey = String(item.itemId);
    const currentQty = Math.max(0, Number(latest.resources[idKey] ?? 0));

    let totalBurned = 0;
    let totalElapsedHours = 0;

    for (let i = 1; i < snapshots.length; i += 1) {
      const prev = snapshots[i - 1];
      const curr = snapshots[i];
      if (!prev || !curr) continue;
      const dtMs = curr.ts - prev.ts;
      if (dtMs < 60_000) continue; // ignore sub-minute noise

      const prevQty = Math.max(0, Number(prev.resources[idKey] ?? 0));
      const currQty = Math.max(0, Number(curr.resources[idKey] ?? 0));

      // Only count intervals where quantity strictly decreased (no refill)
      if (prevQty > currQty) {
        totalBurned += prevQty - currQty;
        totalElapsedHours += dtMs / 3_600_000;
      }
    }

    if (totalElapsedHours > 0 && totalBurned > 0) {
      const hourlyRate = Number((totalBurned / totalElapsedHours).toFixed(2));
      const dailyRate24h = Math.round(hourlyRate * 24);
      const hoursLeft = hourlyRate > 0 ? Number((currentQty / hourlyRate).toFixed(1)) : null;
      return {
        itemId: item.itemId,
        label: item.label,
        quantity: currentQty,
        hourlyRate,
        dailyRate24h,
        hoursLeft,
      };
    }

    return {
      itemId: item.itemId,
      label: item.label,
      quantity: currentQty,
      hourlyRate: null,
      dailyRate24h: null,
      hoursLeft: null,
    };
  });

  const measuredHours = resources
    .map((r) => r.hoursLeft)
    .filter((h): h is number => h !== null && Number.isFinite(h));

  if (measuredHours.length > 0) {
    return {
      resources,
      estimatedHoursLeft: Math.min(...measuredHours),
      source: 'burn_rate',
      sampleCount: snapshots.length,
      lastSampleAt: latest.ts,
    };
  }

  const nowSec = Math.floor(nowMs / 1000);
  if (latest.hasProtection && latest.protectionExpiry > nowSec) {
    const fallbackHours = Number(((latest.protectionExpiry - nowSec) / 3600).toFixed(1));
    return {
      resources,
      estimatedHoursLeft: fallbackHours,
      source: 'rustplus_expiry',
      sampleCount: snapshots.length,
      lastSampleAt: latest.ts,
    };
  }

  return {
    resources,
    estimatedHoursLeft: null,
    source: 'insufficient_data',
    sampleCount: snapshots.length,
    lastSampleAt: latest.ts,
  };
}

@Injectable()
export class AutomationService {
  constructor(
    @Inject(DB_TOKEN) private readonly db: Database,
    @Inject(REDIS_TOKEN) private readonly redis: Redis,
  ) {}

  async getStorageStatus(userServerId: string) {
    const devices = await this.db
      .select()
      .from(smartDevices)
      .where(and(eq(smartDevices.userServerId, userServerId), eq(smartDevices.deviceType, 'storage_monitor')));

    const items = await Promise.all(
      devices.map(async (dev) => {
        const raw = await this.redis.get(RedisKeys.storageHistory(userServerId, String(dev.entityId)));
        let snapshots: StorageSnapshot[] = [];
        if (raw) {
          try {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) snapshots = parsed as StorageSnapshot[];
          } catch {
            snapshots = [];
          }
        }
        return {
          deviceId: dev.id,
          entityId: String(dev.entityId),
          name: dev.name,
          upkeep: estimateUpkeepFromSnapshots(snapshots),
        };
      }),
    );

    return { items };
  }

  async listScenarios(userServerId: string) {
    const items = await this.db
      .select()
      .from(automationScenarios)
      .where(eq(automationScenarios.userServerId, userServerId))
      .orderBy(desc(automationScenarios.createdAt));
    return { items };
  }

  async createScenario(
    userServerId: string,
    input: {
      name: string;
      triggerType: string;
      triggerDeviceId?: string;
      actionType: string;
      targetDeviceId?: string;
      targetGroupName?: string;
      targetValue: boolean;
      cooldownSec?: number;
    },
  ) {
    const [link] = await this.db
      .select({ id: userServers.id })
      .from(userServers)
      .where(eq(userServers.id, userServerId))
      .limit(1);
    if (!link) {
      throw new NotFoundException({ code: 'SERVER_LINK_NOT_FOUND', message: 'User server link not found' });
    }

    const [created] = await this.db
      .insert(automationScenarios)
      .values({
        userServerId,
        name: input.name.trim(),
        triggerType: input.triggerType,
        triggerDeviceId: input.triggerDeviceId ?? null,
        actionType: input.actionType,
        targetDeviceId: input.targetDeviceId ?? null,
        targetGroupName: input.targetGroupName?.trim() || null,
        targetValue: input.targetValue,
        cooldownSec: input.cooldownSec ?? 60,
        isEnabled: true,
      })
      .returning();

    return { item: created };
  }

  async updateScenario(
    scenarioId: string,
    input: { name?: string; isEnabled?: boolean; targetValue?: boolean; cooldownSec?: number },
  ) {
    const [updated] = await this.db
      .update(automationScenarios)
      .set({
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.isEnabled !== undefined ? { isEnabled: input.isEnabled } : {}),
        ...(input.targetValue !== undefined ? { targetValue: input.targetValue } : {}),
        ...(input.cooldownSec !== undefined ? { cooldownSec: input.cooldownSec } : {}),
      })
      .where(eq(automationScenarios.id, scenarioId))
      .returning();

    if (!updated) {
      throw new NotFoundException({ code: 'SCENARIO_NOT_FOUND', message: 'Automation scenario not found' });
    }
    return { item: updated };
  }

  async deleteScenario(scenarioId: string) {
    const [deleted] = await this.db
      .delete(automationScenarios)
      .where(eq(automationScenarios.id, scenarioId))
      .returning({ id: automationScenarios.id });
    if (!deleted) {
      throw new NotFoundException({ code: 'SCENARIO_NOT_FOUND', message: 'Automation scenario not found' });
    }
    return { deleted: true, id: deleted.id };
  }

  async listVendingAlerts(telegramId?: string) {
    if (!telegramId || !/^\d+$/.test(telegramId)) {
      return { items: [] };
    }
    const tgId = BigInt(telegramId);
    const [user] = await this.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.telegramId, tgId))
      .limit(1);
    if (!user) return { items: [] };

    const rows = await this.db
      .select({
        id: vendingAlerts.id,
        serverId: vendingAlerts.serverId,
        serverName: rustServers.name,
        itemId: vendingAlerts.itemId,
        itemName: vendingAlerts.itemName,
        maxPrice: vendingAlerts.maxPrice,
        currencyItemId: vendingAlerts.currencyItemId,
        minStock: vendingAlerts.minStock,
        isEnabled: vendingAlerts.isEnabled,
        notifyTg: vendingAlerts.notifyTg,
        createdAt: vendingAlerts.createdAt,
      })
      .from(vendingAlerts)
      .innerJoin(rustServers, eq(vendingAlerts.serverId, rustServers.id))
      .where(eq(vendingAlerts.userId, user.id))
      .orderBy(desc(vendingAlerts.createdAt));

    return { items: rows };
  }

  async createVendingAlert(input: {
    telegramId: string;
    serverId: string;
    itemId?: number;
    itemName?: string;
    maxPrice?: number;
    currencyItemId?: number;
    minStock?: number;
    notifyTg?: boolean;
  }) {
    const tgId = BigInt(input.telegramId);
    const [user] = await this.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.telegramId, tgId))
      .limit(1);
    if (!user) {
      throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'Telegram user not found' });
    }

    const [created] = await this.db
      .insert(vendingAlerts)
      .values({
        userId: user.id,
        serverId: input.serverId,
        itemId: input.itemId ?? null,
        itemName: input.itemName?.trim() || null,
        maxPrice: input.maxPrice ?? null,
        currencyItemId: input.currencyItemId ?? null,
        minStock: input.minStock ?? 1,
        notifyTg: input.notifyTg ?? true,
        isEnabled: true,
      })
      .returning();

    return { item: created };
  }

  async updateVendingAlert(
    alertId: string,
    input: {
      isEnabled?: boolean;
      maxPrice?: number;
      minStock?: number;
      itemName?: string;
      notifyTg?: boolean;
    },
  ) {
    const [updated] = await this.db
      .update(vendingAlerts)
      .set({
        ...(input.isEnabled !== undefined ? { isEnabled: input.isEnabled } : {}),
        ...(input.maxPrice !== undefined ? { maxPrice: input.maxPrice } : {}),
        ...(input.minStock !== undefined ? { minStock: input.minStock } : {}),
        ...(input.itemName !== undefined ? { itemName: input.itemName.trim() } : {}),
        ...(input.notifyTg !== undefined ? { notifyTg: input.notifyTg } : {}),
      })
      .where(eq(vendingAlerts.id, alertId))
      .returning();

    if (!updated) {
      throw new NotFoundException({ code: 'VENDING_ALERT_NOT_FOUND', message: 'Vending alert not found' });
    }
    return { item: updated };
  }

  async deleteVendingAlert(alertId: string) {
    const [deleted] = await this.db
      .delete(vendingAlerts)
      .where(eq(vendingAlerts.id, alertId))
      .returning({ id: vendingAlerts.id });
    if (!deleted) {
      throw new NotFoundException({ code: 'VENDING_ALERT_NOT_FOUND', message: 'Vending alert not found' });
    }
    return { deleted: true, id: deleted.id };
  }
}
