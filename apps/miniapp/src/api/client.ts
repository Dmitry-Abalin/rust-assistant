const RAW_API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').trim().replace(/\/+$/, '');
const RAW_WS_URL = (import.meta.env.VITE_WS_URL ?? '').trim();

export const IS_MOCK_MODE = import.meta.env.VITE_ENABLE_MOCK_MODE === 'true';

/** Resolves a relative `/api/v1/...` path against `VITE_API_BASE_URL` when configured. */
export function resolveApiUrl(path: string): string {
  if (!RAW_API_BASE) return path;
  if (RAW_API_BASE.endsWith('/api/v1') && path.startsWith('/api/v1')) {
    return `${RAW_API_BASE}${path.slice('/api/v1'.length)}`;
  }
  return `${RAW_API_BASE}${path.startsWith('/') ? path : `/${path}`}`;
}

/** Resolves the WebSocket sync endpoint from `VITE_WS_URL`, `VITE_API_BASE_URL`, or current host. */
export function resolveWsUrl(): string {
  if (RAW_WS_URL) return RAW_WS_URL;
  if (RAW_API_BASE) {
    try {
      const parsed = new URL(RAW_API_BASE);
      const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
      return `${wsProto}//${parsed.host}/ws/v1/sync`;
    } catch {
      // Fallback to window.location below
    }
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws/v1/sync`;
}

function mockJsonResponse(data: unknown): Response {
  return new Response(JSON.stringify({ ok: true, data }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

function createMockResponse(path: string): Response {
  if (path.startsWith('/api/v1/servers') && path.includes('/map')) {
    return mockJsonResponse({
      serverId: 'mock-srv-1',
      seed: '142857',
      mapSize: 4000,
      source: 'mock',
      imageUrl: null,
      rustmapsUrl: null,
    });
  }
  if (path.startsWith('/api/v1/servers')) {
    return mockJsonResponse({
      servers: [
        {
          userServerId: 'mock-us-1',
          serverId: 'mock-srv-1',
          name: 'Rustafied EU Main [Mock]',
          ip: '127.0.0.1',
          appPort: 28082,
          mapSeed: '142857',
          mapSize: 4000,
          isActive: true,
        },
      ],
    });
  }
  if (path.startsWith('/api/v1/subscriptions/status')) {
    return mockJsonResponse({
      tier: 'clan_plus',
      isActive: true,
      expiresAt: null,
      aiOsintUsedToday: 2,
      aiOsintDailyLimit: 150,
    });
  }
  if (path.startsWith('/api/v1/clans')) {
    return mockJsonResponse({ clans: [] });
  }
  if (path.startsWith('/api/v1/alerts/preferences')) {
    return mockJsonResponse({
      preferences: {
        quietHoursEnabled: false,
        quietHoursStart: '23:00',
        quietHoursEnd: '07:00',
        toggles: {
          smart_alarm: true,
          cargo: true,
          heli: true,
          chinook: true,
          oil_rig: true,
          vending: false,
          afk: false,
          teammate_death: true,
          clan_online: true,
          decay_soon: true,
        },
      },
    });
  }
  return mockJsonResponse({});
}

/** Drop-in `fetch` wrapper that applies `VITE_API_BASE_URL` and optional `VITE_ENABLE_MOCK_MODE`. */
export function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  if (IS_MOCK_MODE) {
    return Promise.resolve(createMockResponse(path));
  }
  return fetch(resolveApiUrl(path), init);
}
