import { RedisKeys } from '@rust-saas/shared-types';
import { logger, redisCache } from '../infra/redis.js';
import type { RustPlusConnection } from '../pool/rustplus-connection.js';

export class ChatRouter {
  private readonly cooldowns = new Map<string, number>();
  private readonly recentBotMessages = new Set<string>();

  async handleTeamMessage(
    conn: RustPlusConnection,
    steamId: string,
    text: string,
  ): Promise<void> {
    const trimmed = text.trim();
    if (!trimmed.startsWith('!') || this.recentBotMessages.has(trimmed)) {
      return;
    }

    const now = Date.now();
    const lastAt = this.cooldowns.get(steamId) ?? 0;
    if (now - lastAt < 3000) {
      return;
    }
    this.cooldowns.set(steamId, now);

    const [cmd = '', arg1 = '', arg2 = ''] = trimmed.split(/\s+/);
    const command = cmd.toLowerCase();

    try {
      if (command === '!pop') {
        const cached = await redisCache.get(RedisKeys.serverInfo(conn.opts.serverId));
        const info = cached ? (JSON.parse(cached) as { players: number; maxPlayers: number; queuedPlayers: number }) : await conn.getInfo();
        await this.reply(conn, `[Pop] ${info.players}/${info.maxPlayers} (Queue: ${info.queuedPlayers})`);
      } else if (command === '!time') {
        const info = await conn.getInfo();
        await this.reply(conn, `[Server] ${info.name.slice(0, 60)} | Seed: ${info.seed ?? 'n/a'}`);
      } else if (command === '!decay') {
        await this.reply(conn, `[Decay] ${arg1 ? arg1 : 'TC'}: check Storage Monitor in Mini App`);
      } else if (command === '!switch' && arg1) {
        const targetVal = arg2.toLowerCase() === 'on' ? true : arg2.toLowerCase() === 'off' ? false : undefined;
        let nextVal = targetVal;
        if (nextVal === undefined) {
          const cur = await conn.getEntityInfo(arg1);
          nextVal = !(cur.value ?? false);
        }
        await conn.setEntityValue(arg1, nextVal);
        await this.reply(conn, `[Switch ${arg1}] -> ${nextVal ? 'ON' : 'OFF'}`);
      }
    } catch (err) {
      logger.warn(
        { service: 'rustplus-worker', command, err: err instanceof Error ? err.message : String(err) },
        'Team chat command failed',
      );
    }
  }

  private async reply(conn: RustPlusConnection, message: string): Promise<void> {
    const formatted = message.slice(0, 128);
    this.recentBotMessages.add(formatted);
    setTimeout(() => this.recentBotMessages.delete(formatted), 3000);
    await conn.sendTeamMessage(formatted);
  }
}
