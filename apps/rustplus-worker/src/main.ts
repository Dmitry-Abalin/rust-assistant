import { createDb, createDbPool } from '@rust-saas/db';
import { PubSubChannels, RustPlusCmdSchema } from '@rust-saas/shared-types';
import { workerEnv } from './config/env.js';
import { FcmListenerService } from './fcm/fcm-listener.service.js';
import { closeRedisClients, logger, redisSub } from './infra/redis.js';
import { ServerPoolManager } from './pool/server-pool.manager.js';

async function main(): Promise<void> {
  const pool = createDbPool(workerEnv.DATABASE_URL);
  const db = createDb(pool);
  const manager = new ServerPoolManager(db);
  const fcmListener = new FcmListenerService(db, manager);

  await redisSub.subscribe(PubSubChannels.rustplusCmd);
  redisSub.on('message', (_channel, raw) => {
    try {
      const parsed = RustPlusCmdSchema.parse(JSON.parse(raw));
      if (parsed.type === 'FCM_CONTROL') {
        void fcmListener.handleControl(parsed.userId, parsed.action);
      } else {
        void manager.handleCommand(parsed);
      }
    } catch (err) {
      logger.warn(
        { service: 'rustplus-worker', err: err instanceof Error ? err.message : String(err) },
        'Invalid Pub/Sub command payload',
      );
    }
  });

  await fcmListener.start();
  await manager.start();

  const shutdown = async () => {
    logger.info({ service: 'rustplus-worker' }, 'Shutting down Rust+ worker');
    fcmListener.stopAll();
    manager.stop();
    const { closeCallQueue } = await import('./alerts/dispatch-alarm.js');
    await Promise.allSettled([closeCallQueue(), closeRedisClients(), pool.end()]);
    process.exit(0);
  };

  process.once('SIGINT', () => void shutdown());
  process.once('SIGTERM', () => void shutdown());
}

main().catch((err: unknown) => {
  logger.error({ service: 'rustplus-worker', err: err instanceof Error ? err.message : String(err) }, 'Fatal error');
  process.exit(1);
});
