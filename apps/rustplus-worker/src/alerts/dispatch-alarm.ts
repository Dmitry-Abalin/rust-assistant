import { alarmRules, alertLogs, type Database, eq, users, userServers } from '@rust-saas/db';
import { Queue } from 'bullmq';
import { workerEnv } from '../config/env.js';

let callQueue: Queue | null = null;

function getCallQueue(): Queue {
  if (!callQueue) {
    callQueue = new Queue('raid-calls', {
      connection: { url: workerEnv.REDIS_URL },
    });
  }
  return callQueue;
}

export async function closeCallQueue(): Promise<void> {
  if (callQueue) {
    await callQueue.close();
    callQueue = null;
  }
}

export async function recordSmartAlarmAndQueueCall(
  db: Database,
  params: {
    userServerId: string;
    serverId: string;
    deviceId?: string | undefined;
    entityId: string;
    source: 'ws' | 'fcm';
    title: string;
    body?: string | undefined;
  },
): Promise<string | undefined> {
  const [owner] = await db
    .select({
      userId: userServers.userId,
      telegramId: users.telegramId,
    })
    .from(userServers)
    .innerJoin(users, eq(userServers.userId, users.id))
    .where(eq(userServers.id, params.userServerId))
    .limit(1);

  if (!owner) return undefined;

  const [logRow] = await db
    .insert(alertLogs)
    .values({
      userId: owner.userId,
      serverId: params.serverId,
      ...(params.deviceId ? { deviceId: params.deviceId } : {}),
      alertType: 'smart_alarm',
      payload: {
        title: params.title,
        body: params.body ?? null,
        entityId: params.entityId,
        source: params.source,
      },
    })
    .returning({ id: alertLogs.id });

  const alertLogId = logRow?.id.toString();

  if (params.deviceId && owner.telegramId && alertLogId) {
    const [rule] = await db
      .select()
      .from(alarmRules)
      .where(eq(alarmRules.deviceId, params.deviceId))
      .limit(1);

    if (rule?.isEnabled && rule.escalateToCall) {
      await getCallQueue()
        .add(
          'ring-call',
          {
            alertLogId,
            userId: owner.userId,
            telegramId: owner.telegramId.toString(),
            title: params.title,
          },
          {
            delay: Math.max(0, rule.callDelaySec) * 1000,
            removeOnComplete: 100,
            removeOnFail: 100,
          },
        )
        .catch(() => undefined);
    }
  }

  return alertLogId;
}
