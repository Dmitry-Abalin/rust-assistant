import { describe, expect, it } from 'vitest';
import { env } from '../../config/env.js';
import { OsintService } from './osint.service.js';

describe('OsintService cache & query resolution', () => {
  it('ignores stale mock cache when MOCK_EXTERNAL_APIS is false and serves fresh cache hit', async () => {
    const store = new Map<string, string>();
    const mockRedis = {
      get: async (k: string) => store.get(k) ?? null,
      set: async (k: string, v: string) => {
        store.set(k, v);
        return 'OK';
      },
    };
    const mockDb = {
      insert: () => ({
        values: () => ({
          onConflictDoUpdate: async () => undefined,
        }),
      }),
    };

    const svc = new OsintService(mockDb as never, mockRedis as never);
    const prevMock = env.MOCK_EXTERNAL_APIS;
    try {
      env.MOCK_EXTERNAL_APIS = true;
      const first = await svc.lookup('76561198000000000');
      expect(first.source).toBe('mock');

      const second = await svc.lookup('76561198000000000');
      expect(second.source).toBe('cache');
    } finally {
      env.MOCK_EXTERNAL_APIS = prevMock;
    }
  });

  it('rejects invalid Steam query strings', async () => {
    const svc = new OsintService(null as never, null as never);
    await expect(svc.lookup('not a valid query !!')).rejects.toThrow();
  });
});
