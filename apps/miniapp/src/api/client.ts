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

function mockJsonResponse(payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

function createMockResponse(path: string): Response {
  const cleanPath = path.split('?')[0] ?? path;

  if (cleanPath === '/api/v1/rustplus/status') {
    return mockJsonResponse({ linked: true, isListenerActive: true, serversCount: 1 });
  }
  if (cleanPath.startsWith('/api/v1/servers/') && cleanPath.endsWith('/map')) {
    return mockJsonResponse({
      serverId: 'mock-srv-1',
      seed: '142857',
      mapSize: 4000,
      source: 'mock',
      imageUrl: null,
      rustmapsUrl: null,
    });
  }
  if (cleanPath.startsWith('/api/v1/servers/') && cleanPath.endsWith('/markers')) {
    return mockJsonResponse({ updatedAt: Math.floor(Date.now() / 1000), markers: [] });
  }
  if (cleanPath.startsWith('/api/v1/servers/') && cleanPath.endsWith('/team')) {
    return mockJsonResponse({ members: [] });
  }
  if (cleanPath.startsWith('/api/v1/servers/') && cleanPath.endsWith('/info')) {
    return mockJsonResponse({
      name: 'Rustafied EU Main [Mock]',
      players: 142,
      maxPlayers: 250,
      queuedPlayers: 0,
    });
  }
  if (
    cleanPath.startsWith('/api/v1/servers/') &&
    (cleanPath.endsWith('/devices') ||
      cleanPath.endsWith('/storage') ||
      cleanPath.endsWith('/scenarios') ||
      cleanPath.endsWith('/collaborators'))
  ) {
    return mockJsonResponse([]);
  }
  if (cleanPath === '/api/v1/servers') {
    return mockJsonResponse([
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
    ]);
  }
  if (cleanPath === '/api/v1/subscriptions/status') {
    return mockJsonResponse({
      tier: 'clan_plus',
      isActive: true,
      expiresAt: null,
    });
  }
  if (cleanPath === '/api/v1/vending-alerts') {
    return mockJsonResponse({ items: [] });
  }
  if (
    cleanPath === '/api/v1/clans' ||
    cleanPath === '/api/v1/alerts/logs' ||
    cleanPath === '/api/v1/tools/decay'
  ) {
    return mockJsonResponse([]);
  }
  if (cleanPath === '/api/v1/alerts/preferences') {
    return mockJsonResponse({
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
    });
  }
  return mockJsonResponse({});
}

/** Drop-in `fetch` wrapper that applies `VITE_API_BASE_URL`, Telegram `initData`, and optional mock mode. */
export function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  if (IS_MOCK_MODE) {
    return Promise.resolve(createMockResponse(path));
  }
  const headers = new Headers(init?.headers);
  const initData = (
    window as unknown as { Telegram?: { WebApp?: { initData?: string } } }
  ).Telegram?.WebApp?.initData;
  if (initData && !headers.has('x-telegram-init-data')) {
    headers.set('x-telegram-init-data', initData);
  }
  const webToken = localStorage.getItem('rc_web_token');
  if (webToken && !headers.has('authorization')) {
    headers.set('authorization', `Bearer ${webToken}`);
  }
  return fetch(resolveApiUrl(path), { ...init, headers });
}
