import { randomInt } from 'node:crypto';
import { alertLogs, createDb, createDbPool, eq } from '@rust-saas/db';
import { Worker } from 'bullmq';
import { Redis } from 'ioredis';
import pino from 'pino';
import { Api, TelegramClient } from 'telegram';
import { StringSession } from 'telegram/sessions/index.js';
import { callEnv } from './env.js';

export interface RaidCallJobData {
  alertLogId: string;
  userId: string;
  telegramId: string;
  title?: string;
}

const logger = pino({
  level: callEnv.NODE_ENV === 'production' ? 'info' : 'debug',
});

const pool = createDbPool(callEnv.DATABASE_URL);
const db = createDb(pool);
const redis = new Redis(callEnv.REDIS_URL, { maxRetriesPerRequest: null });

let gramClient: TelegramClient | null = null;

async function ensureGramClient(): Promise<TelegramClient | null> {
  if (!callEnv.ENABLE_CALL_WORKER) return null;
  if (!callEnv.GRAMJS_API_ID || !callEnv.GRAMJS_API_HASH || !callEnv.GRAMJS_SESSION) {
    logger.warn({ service: 'call-worker' }, 'ENABLE_CALL_WORKER=true but GRAMJS_* credentials are missing');
    return null;
  }
  if (gramClient?.connected) return gramClient;

  gramClient = new TelegramClient(
    new StringSession(callEnv.GRAMJS_SESSION),
    callEnv.GRAMJS_API_ID,
    callEnv.GRAMJS_API_HASH,
    { connectionRetries: 3 },
  );
  await gramClient.connect();
  return gramClient;
}

async function triggerRingOnlyCall(telegramId: string): Promise<'called' | 'dry_run'> {
  const client = await ensureGramClient();
  if (!client) {
    return 'dry_run';
  }

  const peer = await client.getInputEntity(BigInt(telegramId).toString());
  const randomId = randomInt(100_000, 2_000_000_000);
  const protocol = new Api.PhoneCallProtocol({
    udpP2p: true,
    udpReflector: true,
    minLayer: 65,
    maxLayer: 92,
    libraryVersions: ['4.0.0'],
  });

  // Ring-only signaling: requestCall -> sleep -> discardCall (no audio/WebRTC/ntgcalls)
  const res = await client.invoke(
    new Api.phone.RequestCall({
      userId: peer,
      randomId,
      gAHash: Buffer.alloc(32, 1),
      protocol,
      video: false,
    }),
  );

  await new Promise((r) => setTimeout(r, callEnv.CALL_RING_DURATION_MS));

  const phoneCall = res.phoneCall;
  if ('id' in phoneCall && 'accessHash' in phoneCall) {
    await client
      .invoke(
        new Api.phone.DiscardCall({
          peer: new Api.InputPhoneCall({
            id: phoneCall.id,
            accessHash: phoneCall.accessHash,
          }),
          duration: 0,
          reason: new Api.PhoneCallDiscardReasonHangup(),
          connectionId: returnZeroBigInt(),
        }),
      )
      .catch(() => undefined);
  }

  return 'called';
}

function returnZeroBigInt() {
  return BigInt(0) as unknown as Api.long;
}

const worker = new Worker<RaidCallJobData>(
  'raid-calls',
  async (job) => {
    const { alertLogId, telegramId, title } = job.data;

    // 1. Check idempotent ACK in alert_logs
    const [row] = await db
      .select({ ackAt: alertLogs.ackAt })
      .from(alertLogs)
      .where(eq(alertLogs.id, BigInt(alertLogId)))
      .limit(1);

    if (row?.ackAt) {
      logger.info({ service: 'call-worker', alertLogId, telegramId }, 'Skipped ring call: alert already ACKed');
      return { status: 'skipped_acked' };
    }

    // 2. Anti-spam cooldown per telegramId
    const cooldownKey = `ratelimit:call:${telegramId}`;
    const lockOk = await redis.set(cooldownKey, '1', 'EX', 120, 'NX');
    if (lockOk !== 'OK') {
      logger.info({ service: 'call-worker', alertLogId, telegramId }, 'Skipped ring call: cooldown active');
      return { status: 'skipped_cooldown' };
    }

    const mode = await triggerRingOnlyCall(telegramId);
    logger.info(
      { service: 'call-worker', alertLogId, telegramId, title, mode },
      mode === 'called' ? 'Ring-only call dispatched' : '[DRY-RUN] Ring-only call simulated',
    );
    return { status: mode };
  },
  {
    connection: redis,
    concurrency: 2,
  },
);

worker.on('failed', (job, err) => {
  logger.error({ service: 'call-worker', jobId: job?.id, err: err.message }, 'Raid call job failed');
});

logger.info(
  { service: 'call-worker', enabled: callEnv.ENABLE_CALL_WORKER },
  'Call worker started listening on queue: raid-calls',
);

const shutdown = async () => {
  await worker.close();
  await gramClient?.disconnect().catch(() => undefined);
  await Promise.allSettled([redis.quit(), pool.end()]);
  process.exit(0);
};

process.once('SIGINT', () => void shutdown());
process.once('SIGTERM', () => void shutdown());
