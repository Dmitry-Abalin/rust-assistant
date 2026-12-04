import {
  and,
  automationScenarios,
  eq,
  smartDevices,
  users,
  vendingAlerts,
  type Database,
} from '@rust-saas/db';
import { RedisKeys } from '@rust-saas/shared-types';
import { logger, publishFanoutEvent, redisCache } from '../infra/redis.js';
import type { RustPlusConnection } from '../pool/rustplus-connection.js';

export const COMMON_RUST_ITEMS: Record<number, string> = {
  [-151838493]: 'Wood',
  [-2099697608]: 'Stones',
  69511070: 'Metal Fragments',
  317398316: 'High Quality Metal',
  [-932201673]: 'Scrap',
  [-1581843485]: 'Sulfur',
  [-1779183908]: 'Sulfur Ore',
  1545779598: 'Assault Rifle (AK-47)',
  1318558775: 'MP5A4',
  1588298435: 'Bolt Action Rifle',
  [-778367295]: 'L96 Rifle',
  [-2069578888]: 'M249',
  1248356124: 'Timed Explosive Charge (C4)',
  [-742865266]: 'Rocket',
  [-1841918730]: 'High Velocity Rocket',
  1488979457: 'Jackhammer',
  [-139037392]: 'Armored Door',
  1221063409: 'Armored Double Door',
  [-946369541]: 'Low Grade Fuel',
  [-858312878]: 'Cloth',
  1729374708: 'Pure Ore Tea',
  [-557539629]: 'Pure Wood Tea',
  2024467711: 'Pure Scrap Tea',
  2039177180: 'Bear Pie',
  1467878256: 'Pork Pie',
  4384538: 'Apple Pie',
  [-1488408786]: 'Pumpkin Pie',
  [-1812555177]: 'LR-300',
  28201841: 'M39 Rifle',
  [-904863145]: 'Semi-Automatic Rifle (SAR)',
  [-1758372725]: 'Thompson',
  [-194953424]: 'Metal Facemask',
  1110385766: 'Metal Chest Plate',
  [-2139580305]: 'Auto Turret',
  [-143481979]: 'Basic Blueprint Fragment',
  [-1716287874]: 'Blueprint Page',
  [-1896395719]: 'Blueprint Book',
  [-484206264]: 'Blue Keycard',
  [-1880870149]: 'Red Keycard',
};

const TC_ITEM_IDS = [-151838493, -2099697608, 69511070, 317398316];

interface StorageSnapshot {
  ts: number;
  protectionExpiry: number;
  hasProtection: boolean;
  resources: Record<string, number>;
}

function estimateMinHoursLeft(snapshots: StorageSnapshot[], nowMs: number): number | null {
  if (snapshots.length === 0) return null;
  const sorted = [...snapshots].sort((a, b) => a.ts - b.ts);
  const latest = sorted[sorted.length - 1];
  if (!latest) return null;
  const hoursList: number[] = [];

  for (const itemId of TC_ITEM_IDS) {
    const key = String(itemId);
    const currentQty = Math.max(0, Number(latest.resources[key] ?? 0));
    let burned = 0;
    let elapsedH = 0;
    for (let i = 1; i < sorted.length; i += 1) {
      const prev = sorted[i - 1];
      const curr = sorted[i];
      if (!prev || !curr) continue;
      const dtMs = curr.ts - prev.ts;
      if (dtMs < 60_000) continue;
      const prevQty = Math.max(0, Number(prev.resources[key] ?? 0));
      const currQty = Math.max(0, Number(curr.resources[key] ?? 0));
      if (prevQty > currQty) {
        burned += prevQty - currQty;
        elapsedH += dtMs / 3_600_000;
      }
    }
    if (elapsedH > 0 && burned > 0) {
      const rate = burned / elapsedH;
      hoursList.push(currentQty / rate);
    }
  }

  if (hoursList.length > 0) {
    return Number(Math.min(...hoursList).toFixed(1));
  }

  const nowSec = Math.floor(nowMs / 1000);
  if (latest.hasProtection && latest.protectionExpiry > nowSec) {
    return Number(((latest.protectionExpiry - nowSec) / 3600).toFixed(1));
  }
  return null;
}

export async function executeAutomationScenarios(
  db: Database,
  conn: RustPlusConnection,
  opts: {
    serverId: string;
    userServerId: string;
    triggerType: 'smart_alarm' | 'storage_low' | 'teammate_death';
    triggerDeviceId?: string;
  },
): Promise<void> {
  const rows = await db
    .select()
    .from(automationScenarios)
    .where(
      and(
        eq(automationScenarios.userServerId, opts.userServerId),
        eq(automationScenarios.triggerType, opts.triggerType),
        eq(automationScenarios.isEnabled, true),
      ),
    );

  if (rows.length === 0) return;

  const now = new Date();
  const nowMs = now.getTime();

  for (const scenario of rows) {
    if (scenario.triggerDeviceId && opts.triggerDeviceId && scenario.triggerDeviceId !== opts.triggerDeviceId) {
      continue;
    }
    if (scenario.lastTriggeredAt && nowMs - scenario.lastTriggeredAt.getTime() < scenario.cooldownSec * 1000) {
      continue;
    }

    try {
      const targets: Array<{ entityId: bigint }> = [];
      if (scenario.actionType === 'device_toggle' && scenario.targetDeviceId) {
        const [dev] = await db
          .select({ entityId: smartDevices.entityId })
          .from(smartDevices)
          .where(eq(smartDevices.id, scenario.targetDeviceId))
          .limit(1);
        if (dev) targets.push(dev);
      } else if (scenario.actionType === 'group_toggle' && scenario.targetGroupName) {
        const groupDevs = await db
          .select({ entityId: smartDevices.entityId })
          .from(smartDevices)
          .where(
            and(
              eq(smartDevices.userServerId, opts.userServerId),
              eq(smartDevices.deviceType, 'switch'),
              eq(smartDevices.groupName, scenario.targetGroupName),
            ),
          );
        targets.push(...groupDevs);
      }

      for (const target of targets) {
        const entityIdStr = String(target.entityId);
        await conn.setEntityValue(entityIdStr, scenario.targetValue);
        await publishFanoutEvent({
          type: 'DEVICE_STATE_CHANGED',
          serverId: opts.serverId,
          userServerId: opts.userServerId,
          entityId: entityIdStr,
          value: scenario.targetValue,
          ts: Math.floor(nowMs / 1000),
        });
      }

      await db
        .update(automationScenarios)
        .set({ lastTriggeredAt: now })
        .where(eq(automationScenarios.id, scenario.id));
    } catch (err) {
      logger.warn(
        { service: 'rustplus-worker', scenarioId: scenario.id, err: err instanceof Error ? err.message : String(err) },
        'Automation scenario execution failed',
      );
    }
  }
}

export async function pollStorageMonitorsForLink(
  db: Database,
  conn: RustPlusConnection,
  opts: { serverId: string; userServerId: string },
): Promise<void> {
  const monitors = await db
    .select({ id: smartDevices.id, entityId: smartDevices.entityId, name: smartDevices.name })
    .from(smartDevices)
    .where(and(eq(smartDevices.userServerId, opts.userServerId), eq(smartDevices.deviceType, 'storage_monitor')));

  if (monitors.length === 0) return;

  const nowMs = Date.now();
  for (const dev of monitors) {
    try {
      const info = await conn.getEntityInfo(String(dev.entityId));
      if (!info.items) continue;

      const resources: Record<string, number> = {};
      for (const item of info.items) {
        if (TC_ITEM_IDS.includes(item.itemId)) {
          const key = String(item.itemId);
          resources[key] = (resources[key] ?? 0) + item.quantity;
        }
      }

      const redisKey = RedisKeys.storageHistory(opts.userServerId, String(dev.entityId));
      const existingRaw = await redisCache.get(redisKey);
      let snapshots: StorageSnapshot[] = [];
      if (existingRaw) {
        try {
          const parsed = JSON.parse(existingRaw);
          if (Array.isArray(parsed)) snapshots = parsed as StorageSnapshot[];
        } catch {
          snapshots = [];
        }
      }

      const last = snapshots[snapshots.length - 1];
      // Sample at most once every 5 minutes to keep a clean 4-hour+ rolling history
      if (!last || nowMs - last.ts >= 5 * 60_000) {
        snapshots.push({
          ts: nowMs,
          protectionExpiry: info.protectionExpiry ?? 0,
          hasProtection: Boolean(info.hasProtection),
          resources,
        });
        if (snapshots.length > 48) {
          snapshots = snapshots.slice(-48);
        }
        await redisCache.set(redisKey, JSON.stringify(snapshots), 'EX', 48 * 3600);
      }

      const hoursLeft = estimateMinHoursLeft(snapshots, nowMs);
      if (hoursLeft !== null && hoursLeft < 2) {
        const dedupKey = `rust:storage:low:${opts.userServerId}:${dev.entityId}`;
        const firstAlert = await redisCache.set(dedupKey, '1', 'EX', 3600, 'NX');
        if (firstAlert === 'OK') {
          await publishFanoutEvent({
            type: 'STORAGE_LOW',
            serverId: opts.serverId,
            userServerId: opts.userServerId,
            entityId: String(dev.entityId),
            deviceName: dev.name,
            hoursLeft,
            ts: Math.floor(nowMs / 1000),
          });
          await executeAutomationScenarios(db, conn, {
            serverId: opts.serverId,
            userServerId: opts.userServerId,
            triggerType: 'storage_low',
            triggerDeviceId: dev.id,
          });
        }
      }
    } catch {
      // ignore transient entity poll failure
    }
  }
}

export async function evaluateVendingAlerts(
  db: Database,
  serverId: string,
  markers: Array<{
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
  }>,
): Promise<void> {
  const vendingMarkers = markers.filter((m) => m.type === 3 && m.sellOrders && m.sellOrders.length > 0);
  if (vendingMarkers.length === 0) return;

  const rules = await db
    .select({
      id: vendingAlerts.id,
      userId: vendingAlerts.userId,
      telegramId: users.telegramId,
      itemId: vendingAlerts.itemId,
      itemName: vendingAlerts.itemName,
      maxPrice: vendingAlerts.maxPrice,
      currencyItemId: vendingAlerts.currencyItemId,
      minStock: vendingAlerts.minStock,
    })
    .from(vendingAlerts)
    .innerJoin(users, eq(vendingAlerts.userId, users.id))
    .where(and(eq(vendingAlerts.serverId, serverId), eq(vendingAlerts.isEnabled, true), eq(vendingAlerts.notifyTg, true)));

  if (rules.length === 0) return;

  const now = Math.floor(Date.now() / 1000);

  for (const rule of rules) {
    if (!rule.telegramId) continue;
    const nameFilter = rule.itemName?.trim().toLowerCase() || null;

    for (const marker of vendingMarkers) {
      const shopName = marker.name?.trim() || `Vending #${marker.id}`;
      for (const order of marker.sellOrders ?? []) {
        if (order.amountInStock < rule.minStock) continue;
        if (
          rule.itemId !== null &&
          order.itemId !== rule.itemId &&
          !(rule.itemId === -139037392 && order.itemId === 1221063409)
        ) {
          continue;
        }
        if (rule.currencyItemId !== null && order.currencyId !== rule.currencyItemId) continue;
        if (rule.maxPrice !== null && order.costPerItem > rule.maxPrice) continue;

        const resolvedItemName = COMMON_RUST_ITEMS[order.itemId] ?? `Item #${order.itemId}`;
        if (rule.itemId === null && nameFilter) {
          const matchesName =
            resolvedItemName.toLowerCase().includes(nameFilter) || shopName.toLowerCase().includes(nameFilter);
          if (!matchesName) continue;
        }

        const sig = `${marker.id}:${order.itemId}:${order.costPerItem}:${order.amountInStock}`;
        const dedupKey = RedisKeys.vendingDedup(rule.id);
        const prevSig = await redisCache.get(dedupKey);
        if (prevSig === sig) continue;

        await redisCache.set(dedupKey, sig, 'EX', 1800);
        await publishFanoutEvent({
          type: 'VENDING_MATCH',
          serverId,
          userId: rule.userId,
          telegramId: rule.telegramId.toString(),
          shopName,
          itemName: resolvedItemName,
          quantity: order.quantity,
          costPerItem: order.costPerItem,
          currencyName: COMMON_RUST_ITEMS[order.currencyId] ?? `Item #${order.currencyId}`,
          amountInStock: order.amountInStock,
          x: marker.x,
          y: marker.y,
          ts: now,
        });
      }
    }
  }
}
