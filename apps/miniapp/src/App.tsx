import {
  type AlertPreferences,
  type AlertToggles,
  type OsintAiAnalysis,
  type OsintDossier,
  type WsEnvelope,
} from '@rust-saas/shared-types';
import { RustMapCanvas, type MapMarkerItem } from '@rust-saas/ui-core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { apiFetch, IS_MOCK_MODE, resolveWsUrl } from './api/client';
import { AlertsTab } from './tabs/AlertsTab';
import { CctvTab } from './tabs/CctvTab';
import { DevicesTab, type SmartDeviceItem } from './tabs/DevicesTab';
import { ToolsTab } from './tabs/ToolsTab';

type TabId = 'map' | 'devices' | 'rustplus' | 'osint' | 'clans' | 'tools' | 'cctv' | 'alerts';

interface TeamMemberItem {
  steamId: string;
  name: string;
  x?: number;
  y?: number;
  isOnline: boolean;
  isAlive: boolean;
}

interface ClanMemberItem {
  clanId: string;
  steamId64: string;
  roleNote: string | null;
  lastKnownName: string | null;
  avatarUrl: string | null;
  isOnline: boolean;
  vacBans: number;
  gameBans: number;
  estimatedHours: number | null;
}

interface ClanItem {
  id: string;
  name: string;
  tag: string | null;
  tagColor: string;
  notes: string | null;
  isOwner?: boolean;
  members: ClanMemberItem[];
  collaborators?: Array<{ userId: string; role: string; telegramId: string; username: string | null }>;
}

interface ClanHeatmapResponse {
  clanId: string;
  days: number;
  memberCount: number;
  sessionCount: number;
  maxValue: number;
  matrix: number[][];
}

const WEEKDAY_LABELS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

interface PairedServerItem {
  userServerId: string;
  serverId: string;
  name: string;
  ip: string;
  appPort: number;
  mapSeed: string | null;
  mapSize: number | null;
  isActive: boolean;
}

interface ServerMapResponse {
  serverId: string;
  seed: string;
  mapSize: number;
  oceanMargin?: number;
  source?: string;
  imageUrl: string | null;
  rustmapsUrl: string | null;
}

const ALERT_TOGGLE_META: Array<{ key: keyof AlertToggles; label: string }> = [
  { key: 'smart_alarm', label: 'Smart Alarm (Рейд)' },
  { key: 'cargo', label: 'Cargo Ship' },
  { key: 'heli', label: 'Patrol Heli' },
  { key: 'chinook', label: 'Chinook / Crate' },
  { key: 'oil_rig', label: 'Oil Rig' },
  { key: 'vending', label: 'Магазины (Vending)' },
  { key: 'afk', label: 'АФК тиммейтов' },
  { key: 'teammate_death', label: 'Смерть тиммейта' },
  { key: 'clan_online', label: 'Онлайн клана' },
  { key: 'decay_soon', label: 'Скорое гниение' },
];

export function App() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<TabId>('map');
  const [prevTab, setPrevTab] = useState<Exclude<TabId, 'rustplus'>>('map');
  const [lang, setLang] = useState<'ru' | 'en'>(() => (localStorage.getItem('rc_lang') === 'en' ? 'en' : 'ru'));
  const toggleLang = () =>
    setLang((prev) => {
      const next = prev === 'ru' ? 'en' : 'ru';
      localStorage.setItem('rc_lang', next);
      return next;
    });
  const [steamQuery, setSteamQuery] = useState('76561198395579648');
  const [submittedQuery, setSubmittedQuery] = useState('76561198395579648');
  const [telegramId] = useState(() => {
    const tgUser = (
      window as unknown as {
        Telegram?: { WebApp?: { initDataUnsafe?: { user?: { id?: number } }; ready?: () => void; expand?: () => void } };
      }
    ).Telegram?.WebApp;
    tgUser?.ready?.();
    tgUser?.expand?.();
    if (tgUser?.initDataUnsafe?.user?.id) return String(tgUser.initDataUnsafe.user.id);
    const qsTgId = new URLSearchParams(window.location.search).get('tgId');
    return qsTgId && /^\d+$/.test(qsTgId) ? qsTgId : '1000001';
  });
  const [selectedServerId, setSelectedServerId] = useState('');
  const [userServerId, setUserServerId] = useState('');
  const [wsStatus, setWsStatus] = useState<'connecting' | 'connected' | 'closed'>('connecting');
  const [markers, setMarkers] = useState<MapMarkerItem[]>([]);

  const [mapSize, setMapSize] = useState(4000);
  const [mapSeed, setMapSeed] = useState('12345');
  const [mapSource, setMapSource] = useState<'auto' | 'rustplus' | 'rustmaps_icons' | 'rustmaps_raw'>('auto');
  const [showGrid, setShowGrid] = useState(true);
  const [gridOpacity, setGridOpacity] = useState(0.45);
  const [mapOpacity, setMapOpacity] = useState(1);
  const [showMarkers, setShowMarkers] = useState(true);
  const [showTeamMarkers, setShowTeamMarkers] = useState(true);
  const [rpTokenInput, setRpTokenInput] = useState('');
  const [rpFeedback, setRpFeedback] = useState<string | null>(null);
  const [clanName, setClanName] = useState('');
  const [clanTag, setClanTag] = useState('');
  const [selectedClanId, setSelectedClanId] = useState<string | null>(null);
  const [memberQuery, setMemberQuery] = useState('');
  const [memberRole, setMemberRole] = useState('');
  const [clanFeedback, setClanFeedback] = useState<string | null>(null);
  const [clanInviteTarget, setClanInviteTarget] = useState('');
  const [heatmapDays, setHeatmapDays] = useState(14);
  const [subCodeInput, setSubCodeInput] = useState('');
  const [subFeedback, setSubFeedback] = useState<string | null>(null);

  const rpStatusQuery = useQuery<{ linked: boolean; isListenerActive: boolean; serversCount: number }>({
    queryKey: ['rustplus-status', telegramId],
    queryFn: async () => {
      const res = await apiFetch(`/api/v1/rustplus/status?telegramId=${encodeURIComponent(telegramId)}`);
      if (!res.ok) return { linked: false, isListenerActive: false, serversCount: 0 };
      return (await res.json()) as { linked: boolean; isListenerActive: boolean; serversCount: number };
    },
  });

  const rpLinkMutation = useMutation({
    mutationFn: async (tokenInput: string) => {
      const res = await apiFetch('/api/v1/rustplus/auth/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ telegramId, tokenInput }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) throw new Error(json.error?.message ?? `HTTP ${res.status}`);
      return json;
    },
    onSuccess: () => {
      setRpTokenInput('');
      setRpFeedback('Rust+ привязан! Нажмите Pair with Server в игре.');
      void queryClient.invalidateQueries({ queryKey: ['rustplus-status', telegramId] });
    },
    onError: (err) => {
      setRpFeedback(`Ошибка: ${err instanceof Error ? err.message : String(err)}`);
    },
  });

  const serversQuery = useQuery<PairedServerItem[]>({
    queryKey: ['paired-servers', telegramId],
    queryFn: async () => {
      const res = await apiFetch(`/api/v1/servers?telegramId=${encodeURIComponent(telegramId)}`);
      if (!res.ok) return [];
      return (await res.json()) as PairedServerItem[];
    },
    refetchInterval: 10_000,
  });

  useEffect(() => {
    const list = serversQuery.data;
    if (!list?.length) return;
    const exists = list.some((s) => s.serverId === selectedServerId);
    if (!exists && list[0]) {
      setSelectedServerId(list[0].serverId);
      setUserServerId(list[0].userServerId);
      if (list[0].mapSize) setMapSize(list[0].mapSize);
      if (list[0].mapSeed) setMapSeed(list[0].mapSeed);
    }
  }, [serversQuery.data, selectedServerId]);

  const mapQuery = useQuery<ServerMapResponse>({
    queryKey: ['server-map', selectedServerId, mapSize, mapSeed, mapSource],
    enabled: Boolean(selectedServerId),
    queryFn: async () => {
      const hasCustom = serversQuery.data?.some((s) => s.serverId === selectedServerId && s.mapSeed);
      const qs = new URLSearchParams({ source: mapSource });
      if (!hasCustom) {
        qs.set('size', String(mapSize));
        qs.set('seed', mapSeed);
      }
      const res = await apiFetch(`/api/v1/servers/${encodeURIComponent(selectedServerId)}/map?${qs.toString()}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as ServerMapResponse;
    },
    staleTime: 300_000,
  });

  const liveMarkersQuery = useQuery<{
    updatedAt: number;
    markers: Array<{ id: number; type: number; x: number; y: number; name?: string }>;
  }>({
    queryKey: ['server-markers', selectedServerId],
    enabled: Boolean(selectedServerId) && tab === 'map',
    queryFn: async () => {
      const res = await apiFetch(`/api/v1/servers/${encodeURIComponent(selectedServerId)}/markers`);
      if (!res.ok) return { updatedAt: 0, markers: [] };
      return res.json();
    },
    refetchInterval: 10_000,
  });

  useEffect(() => {
    const raw = liveMarkersQuery.data?.markers;
    if (!raw?.length) return;
    const half = (mapQuery.data?.mapSize ?? mapSize) / 2;
    setMarkers(
      raw.map((m) => ({
        id: String(m.id),
        label: m.name ?? `Marker #${m.type}`,
        x: m.x - half,
        y: m.y - half,
        color: m.type === 5 ? '#f97316' : m.type === 8 ? '#ef4444' : m.type === 4 ? '#eab308' : '#3b82f6',
      })),
    );
  }, [liveMarkersQuery.data, mapQuery.data?.mapSize, mapSize]);

  const devicesQuery = useQuery<SmartDeviceItem[]>({
    queryKey: ['devices', userServerId],
    enabled: Boolean(userServerId),
    queryFn: async () => {
      const res = await apiFetch(`/api/v1/servers/${encodeURIComponent(userServerId)}/devices`);
      if (!res.ok) return [];
      return (await res.json()) as SmartDeviceItem[];
    },
  });

  const osintQuery = useQuery<OsintDossier>({
    queryKey: ['osint', submittedQuery, telegramId],
    enabled: tab === 'osint',
    queryFn: async () => {
      const res = await apiFetch(
        `/api/v1/osint/lookup?q=${encodeURIComponent(submittedQuery)}&telegramId=${encodeURIComponent(telegramId)}`,
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as OsintDossier;
    },
    staleTime: 60_000,
  });

  const aiAnalyzeMutation = useMutation<OsintAiAnalysis, Error, string>({
    mutationFn: async (q) => {
      const res = await apiFetch('/api/v1/osint/ai-analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q, telegramId }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as OsintAiAnalysis;
    },
  });

  const clansQuery = useQuery<ClanItem[]>({
    queryKey: ['clans', telegramId],
    queryFn: async () => {
      const res = await apiFetch(`/api/v1/clans?telegramId=${encodeURIComponent(telegramId)}`);
      if (!res.ok) return [];
      return (await res.json()) as ClanItem[];
    },
  });

  const activeClan =
    clansQuery.data?.find((c) => c.id === selectedClanId) ?? clansQuery.data?.[0] ?? null;

  const heatmapQuery = useQuery<ClanHeatmapResponse>({
    queryKey: ['clan-heatmap', activeClan?.id, heatmapDays],
    enabled: Boolean(activeClan?.id),
    queryFn: async () => {
      const res = await apiFetch(
        `/api/v1/clans/${encodeURIComponent(activeClan!.id)}/heatmap?days=${heatmapDays}`,
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as ClanHeatmapResponse;
    },
  });

  const createClanMutation = useMutation({
    mutationFn: async () => {
      const res = await apiFetch('/api/v1/clans', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          telegramId,
          name: clanName.trim(),
          tag: clanTag.trim() || undefined,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as ClanItem;
    },
    onSuccess: (created) => {
      setClanName('');
      setClanTag('');
      setSelectedClanId(created.id);
      setClanFeedback(`Клан «${created.name}» создан.`);
      void queryClient.invalidateQueries({ queryKey: ['clans', telegramId] });
    },
    onError: (err) => setClanFeedback(`Ошибка: ${err instanceof Error ? err.message : String(err)}`),
  });

  const deleteClanMutation = useMutation({
    mutationFn: async (clanId: string) => {
      const res = await apiFetch(`/api/v1/clans/${encodeURIComponent(clanId)}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    },
    onSuccess: () => {
      setSelectedClanId(null);
      setClanFeedback('Клан удалён.');
      void queryClient.invalidateQueries({ queryKey: ['clans', telegramId] });
    },
  });

  const addMemberMutation = useMutation({
    mutationFn: async () => {
      if (!activeClan) throw new Error('Выберите клан');
      const res = await apiFetch(`/api/v1/clans/${encodeURIComponent(activeClan.id)}/members`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          steamQuery: memberQuery.trim(),
          roleNote: memberRole.trim() || undefined,
        }),
      });
      const json = (await res.json()) as { dossier?: OsintDossier; error?: { message?: string } };
      if (!res.ok) throw new Error(json.error?.message ?? `HTTP ${res.status}`);
      return json;
    },
    onSuccess: (data) => {
      setMemberQuery('');
      setMemberRole('');
      setClanFeedback(`Добавлен игрок: ${data.dossier?.personaName ?? 'OK'}`);
      void queryClient.invalidateQueries({ queryKey: ['clans', telegramId] });
      void queryClient.invalidateQueries({ queryKey: ['clan-heatmap', activeClan?.id] });
    },
    onError: (err) => setClanFeedback(`Ошибка: ${err instanceof Error ? err.message : String(err)}`),
  });

  const removeMemberMutation = useMutation({
    mutationFn: async ({ clanId, steamId64 }: { clanId: string; steamId64: string }) => {
      const res = await apiFetch(
        `/api/v1/clans/${encodeURIComponent(clanId)}/members/${encodeURIComponent(steamId64)}`,
        { method: 'DELETE' },
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['clans', telegramId] });
      void queryClient.invalidateQueries({ queryKey: ['clan-heatmap', activeClan?.id] });
    },
  });

  const teamQuery = useQuery<{ members?: TeamMemberItem[] }>({
    queryKey: ['server-team', selectedServerId],
    enabled: Boolean(selectedServerId) && tab === 'map',
    queryFn: async () => {
      const res = await apiFetch(`/api/v1/servers/${encodeURIComponent(selectedServerId)}/team`);
      if (!res.ok) return { members: [] };
      return res.json();
    },
    refetchInterval: 15_000,
  });

  const serverInfoQuery = useQuery<{
    name: string;
    players: number;
    maxPlayers: number;
    queuedPlayers: number;
  } | null>({
    queryKey: ['server-info', selectedServerId],
    enabled: Boolean(selectedServerId) && tab === 'map',
    queryFn: async () => {
      const res = await apiFetch(`/api/v1/servers/${encodeURIComponent(selectedServerId)}/info`);
      if (!res.ok) return null;
      return res.json();
    },
    refetchInterval: 20_000,
  });

  useEffect(() => {
    const list = serversQuery.data;
    if (!list?.length || selectedServerId) return;
    const first = list.find((s) => s.isActive) ?? list[0]!;
    setSelectedServerId(first.serverId);
    setUserServerId(first.userServerId);
    if (first.mapSize) setMapSize(first.mapSize);
    if (first.mapSeed) setMapSeed(first.mapSeed);
  }, [serversQuery.data, selectedServerId]);

  const alertsQuery = useQuery<AlertPreferences>({
    queryKey: ['alert-prefs', telegramId],
    queryFn: async () => {
      const res = await apiFetch(`/api/v1/alerts/preferences?telegramId=${encodeURIComponent(telegramId)}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as AlertPreferences;
    },
  });

  const subQuery = useQuery<{
    tier: string;
    expiresAt: string | null;
    isActive: boolean;
    sharedViaClan?: { clanId: string; clanName: string };
  }>({
    queryKey: ['subscription-status', telegramId],
    queryFn: async () => {
      const res = await apiFetch(`/api/v1/subscriptions/status?telegramId=${encodeURIComponent(telegramId)}`);
      if (!res.ok) return { tier: 'free', expiresAt: null, isActive: false };
      return res.json();
    },
  });

  const activateSubMutation = useMutation({
    mutationFn: async () => {
      const res = await apiFetch('/api/v1/subscriptions/activate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ telegramId, code: subCodeInput.trim() }),
      });
      const json = (await res.json()) as { expiresAt?: string; error?: { message?: string } };
      if (!res.ok) throw new Error(json.error?.message ?? `HTTP ${res.status}`);
      return json;
    },
    onSuccess: (data) => {
      setSubCodeInput('');
      setSubFeedback(
        `PRO активирован до ${data.expiresAt ? new Date(data.expiresAt).toLocaleDateString('ru-RU') : ''}!`,
      );
      void queryClient.invalidateQueries({ queryKey: ['subscription-status', telegramId] });
    },
    onError: (err) => setSubFeedback(err instanceof Error ? err.message : String(err)),
  });

  const toggleAlertMutation = useMutation({
    mutationFn: async ({ key, value }: { key: keyof AlertToggles; value: boolean }) => {
      const res = await apiFetch('/api/v1/alerts/preferences', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ telegramId, toggles: { [key]: value } }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as AlertPreferences;
    },
    onSuccess: (data) => {
      queryClient.setQueryData(['alert-prefs', telegramId], data);
    },
  });

  const toggleDeviceMutation = useMutation({
    mutationFn: async ({ deviceId, value }: { deviceId: string; value: boolean }) => {
      const res = await apiFetch(`/api/v1/devices/${encodeURIComponent(deviceId)}/toggle`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ value }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['devices', userServerId] }),
  });

  useEffect(() => {
    if (window.location.hash.startsWith('#rustplus_auth=')) {
      const payload = decodeURIComponent(window.location.hash.slice('#rustplus_auth='.length));
      setTab('rustplus');
      setRpTokenInput(payload);
      setRpFeedback('Токен получен из расширения. Нажмите «Привязать Rust+».');
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  }, []);

  useEffect(() => {
    if (IS_MOCK_MODE) {
      setWsStatus('connected');
      return;
    }
    const ws = new WebSocket(resolveWsUrl());

    ws.onopen = () => {
      const initData = (
        window as unknown as { Telegram?: { WebApp?: { initData?: string } } }
      ).Telegram?.WebApp?.initData;
      const authFrame: WsEnvelope = {
        type: 'auth.init',
        req_id: crypto.randomUUID(),
        ts: Math.floor(Date.now() / 1000),
        payload: initData
          ? { client_type: 'miniapp', initData }
          : { client_type: 'miniapp', devPreview: true },
      };
      ws.send(JSON.stringify(authFrame));
    };

    ws.onmessage = (ev) => {
      const msg = JSON.parse(String(ev.data)) as WsEnvelope;
      if (msg.type === 'auth.ok') {
        setWsStatus('connected');
      } else if (msg.type === 'fanout.map_event') {
        const x = Number(msg.payload['x'] ?? 0);
        const y = Number(msg.payload['y'] ?? 0);
        const kind = String(msg.payload['eventKind'] ?? 'event');
        setMarkers((prev) => [
          ...prev.filter((m) => m.id !== `live-${kind}`),
          { id: `live-${kind}`, label: kind.toUpperCase(), x, y, color: '#a855f7' },
        ]);
      } else if (msg.type === 'fanout.device_state_changed') {
        void queryClient.invalidateQueries({ queryKey: ['devices', userServerId] });
      }
    };

    ws.onclose = () => setWsStatus('closed');
    return () => ws.close();
  }, [queryClient, userServerId]);

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col gap-3 px-3 pt-3 pb-24 sm:px-4 sm:pt-4">
      <header className="rc-panel flex items-center justify-between gap-2 px-3 py-2.5 backdrop-blur">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <img
            src={`${import.meta.env.BASE_URL}icons/bot-avatar.jpg`}
            alt="Rust Companion"
            className="h-9 w-9 shrink-0 rounded-xl border border-white/15 object-cover shadow-sm"
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h1 className="whitespace-nowrap text-sm font-bold tracking-tight text-white sm:text-base">
                RUST COMPANION
              </h1>
              <span className="shrink-0 rounded-md border border-app-accent/30 bg-app-accent/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-app-accent">
                {subQuery.data?.isActive ? subQuery.data.tier.toUpperCase() : 'FREE'}
              </span>
            </div>
            <p className="truncate text-[11px] text-app-muted">
              {lang === 'ru' ? 'Карта · Автоматика · Рейды · OSINT' : 'Map · Automation · Raids · OSINT'}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={toggleLang}
            className="rc-card-interactive rounded-xl border border-white/10 bg-app-bg px-2.5 py-1.5 font-mono text-[11px] font-semibold text-app-text hover:border-white/25"
            title={lang === 'ru' ? 'Switch to English' : 'Переключить на русский'}
          >
            {lang === 'ru' ? 'RU' : 'EN'}
          </button>
          <span
            className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[11px] font-medium ${
              wsStatus === 'connected'
                ? 'border-app-accent/30 bg-app-accent/15 text-app-accent'
                : 'border-amber-500/30 bg-amber-500/15 text-amber-300'
            }`}
          >
            <span className={wsStatus === 'connected' ? 'rc-live-dot' : 'h-1.5 w-1.5 rounded-full bg-amber-400'} />
            {wsStatus === 'connected' ? 'LIVE' : wsStatus}
          </span>
          <button
            type="button"
            onClick={() => {
              if (tab === 'rustplus') {
                setTab(prevTab);
              } else {
                setPrevTab(tab);
                setTab('rustplus');
              }
            }}
            title={tab === 'rustplus' ? 'Вернуться назад' : 'Настройки и подключение Rust+'}
            className={`rc-card-interactive relative flex h-8 w-8 items-center justify-center rounded-xl border text-sm transition ${
              tab === 'rustplus'
                ? 'border-app-accent bg-app-accent text-black shadow-md shadow-app-accent/25'
                : 'border-white/10 bg-app-bg text-app-text hover:border-white/25'
            }`}
          >
            ⚙️
            <span
              className={`absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-app-surface ${
                rpStatusQuery.data?.linked ? 'bg-app-accent' : 'bg-zinc-500'
              }`}
            />
          </button>
        </div>
      </header>

      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 text-xs font-medium">
        {(
          lang === 'ru'
            ? ([
                ['osint', '🔍 OSINT'],
                ['clans', '👥 Кланы'],
                ['cctv', '📷 Камеры'],
                ['rustplus', '🔌 Rust+'],
              ] as const)
            : ([
                ['osint', '🔍 OSINT'],
                ['clans', '👥 Clans'],
                ['cctv', '📷 CCTV'],
                ['rustplus', '🔌 Rust+'],
              ] as const)
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              if (id !== 'rustplus') setPrevTab(id);
              setTab(id);
            }}
            className={`rc-card-interactive shrink-0 rounded-full border px-3 py-1.5 text-[11px] font-semibold transition ${
              tab === id
                ? 'border-app-accent/50 bg-app-accent/20 text-app-accent'
                : 'border-white/10 bg-app-surface/70 text-app-muted hover:border-white/20 hover:text-app-text'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'map' && (
        <section className="rc-enter flex flex-col gap-2.5">
          <div className="rc-panel flex items-center justify-between gap-2 px-3 py-2 text-xs">
            <span className="shrink-0 text-app-muted">Сервер:</span>
            <select
              value={selectedServerId}
              onChange={(e) => {
                const srv = serversQuery.data?.find((s) => s.serverId === e.target.value);
                setSelectedServerId(e.target.value);
                if (srv) {
                  setUserServerId(srv.userServerId);
                  if (srv.mapSize) setMapSize(srv.mapSize);
                  if (srv.mapSeed) setMapSeed(srv.mapSeed);
                }
              }}
              className="min-w-0 flex-1 truncate rounded-lg border border-white/10 bg-app-bg px-2.5 py-1.5 text-xs text-app-text outline-none focus:border-app-accent"
            >
              {!serversQuery.data?.length && (
                <option value="">Нет привязанных серверов (подключите через ⚙️)</option>
              )}
              {serversQuery.data?.map((srv) => (
                <option key={srv.serverId} value={srv.serverId}>
                  {srv.name}
                  {srv.ip ? ` (${srv.ip}:${srv.appPort})` : ''}
                </option>
              ))}
            </select>
            {serverInfoQuery.data && (
              <span className="shrink-0 rounded-lg bg-app-bg px-2.5 py-1 font-mono text-[11px] text-emerald-300">
                👥 {serverInfoQuery.data.players}/{serverInfoQuery.data.maxPlayers}
                {serverInfoQuery.data.queuedPlayers > 0 ? ` (+${serverInfoQuery.data.queuedPlayers})` : ''}
              </span>
            )}
          </div>
          <div className="h-96 overflow-hidden rounded-xl border border-white/10">
            <RustMapCanvas
              mapSize={mapQuery.data?.mapSize ?? mapSize}
              oceanMargin={mapQuery.data?.oceanMargin ?? 0}
              imageUrl={mapQuery.data?.imageUrl ?? null}
              mapOpacity={mapOpacity}
              showGrid={showGrid}
              gridOpacity={gridOpacity}
              markers={[
                ...(showMarkers ? markers : []),
                ...(showTeamMarkers
                  ? (teamQuery.data?.members ?? [])
                      .filter((m) => m.x !== undefined && m.y !== undefined && (m.x !== 0 || m.y !== 0))
                      .map((m) => {
                        const half = (mapQuery.data?.mapSize ?? mapSize) / 2;
                        const color = !m.isAlive ? '#ef4444' : m.isOnline ? '#22c55e' : '#9ca3af';
                        const prefix = !m.isAlive ? '💀' : m.isOnline ? '🟢' : '⚪';
                        return {
                          id: `team-${m.steamId}`,
                          label: `${prefix} ${m.name}`,
                          x: (m.x ?? 0) - half,
                          y: (m.y ?? 0) - half,
                          color,
                        };
                      })
                  : []),
              ]}
            />
          </div>
          <div className="flex flex-col gap-2 rounded-xl bg-app-surface px-4 py-2.5 text-xs text-app-muted">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={mapSource}
                  onChange={(e) => setMapSource(e.target.value as typeof mapSource)}
                  className="rounded border border-white/10 bg-app-bg px-2 py-1 text-xs text-app-text"
                >
                  <option value="auto">Источник: Авто (Rust+ / RustMaps)</option>
                  <option value="rustplus">Карта с сервера Rust+</option>
                  <option value="rustmaps_icons">RustMaps (с иконками)</option>
                  <option value="rustmaps_raw">RustMaps (чистая)</option>
                </select>
                <label className="flex cursor-pointer items-center gap-1 text-app-text">
                  <input type="checkbox" checked={showGrid} onChange={(e) => setShowGrid(e.target.checked)} />
                  Сетка
                </label>
                <label className="flex cursor-pointer items-center gap-1 text-app-text">
                  <input type="checkbox" checked={showMarkers} onChange={(e) => setShowMarkers(e.target.checked)} />
                  Маркеры
                </label>
                <label className="flex cursor-pointer items-center gap-1 text-app-text">
                  <input type="checkbox" checked={showTeamMarkers} onChange={(e) => setShowTeamMarkers(e.target.checked)} />
                  Тиммейты
                </label>
              </div>
              <div className="flex items-center gap-2">
                <label className="flex items-center gap-1">
                  Seed:
                  <input
                    value={mapSeed}
                    onChange={(e) => setMapSeed(e.target.value)}
                    className="w-20 rounded border border-white/10 bg-app-bg px-2 py-0.5 text-app-text"
                  />
                </label>
                <label className="flex items-center gap-1">
                  Size:
                  <input
                    type="number"
                    value={mapSize}
                    onChange={(e) => setMapSize(Number(e.target.value) || 4000)}
                    className="w-20 rounded border border-white/10 bg-app-bg px-2 py-0.5 text-app-text"
                  />
                </label>
                {mapQuery.data?.rustmapsUrl && (
                  <a href={mapQuery.data.rustmapsUrl} target="_blank" rel="noreferrer" className="text-app-accent underline">
                    RustMaps
                  </a>
                )}
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 border-t border-white/5 pt-2 sm:grid-cols-2">
              <label className="flex items-center justify-between gap-2 text-app-text">
                <span>Прозрачность сетки ({Math.round(gridOpacity * 100)}%)</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(gridOpacity * 100)}
                  onChange={(e) => setGridOpacity(Number(e.target.value) / 100)}
                  className="w-32 accent-app-accent"
                />
              </label>
              <label className="flex items-center justify-between gap-2 text-app-text">
                <span>Прозрачность карты ({Math.round(mapOpacity * 100)}%)</span>
                <input
                  type="range"
                  min={10}
                  max={100}
                  value={Math.round(mapOpacity * 100)}
                  onChange={(e) => setMapOpacity(Number(e.target.value) / 100)}
                  className="w-32 accent-app-accent"
                />
              </label>
            </div>
            {teamQuery.data?.members && teamQuery.data.members.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 border-t border-white/5 pt-2">
                <span className="text-[11px] font-medium text-app-muted">Команда:</span>
                {teamQuery.data.members.map((tm) => (
                  <span
                    key={tm.steamId}
                    className={`rounded-md px-2 py-0.5 text-[11px] ${
                      tm.isOnline
                        ? tm.isAlive
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-rose-500/15 text-rose-300'
                        : 'bg-white/5 text-zinc-400'
                    }`}
                  >
                    {tm.isOnline ? (tm.isAlive ? '🟢' : '💀') : '⚪'} {tm.name}
                  </span>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {tab === 'devices' && (
        <DevicesTab
          userServerId={userServerId}
          devices={devicesQuery.data ?? []}
          onToggleDevice={(deviceId, value) => toggleDeviceMutation.mutate({ deviceId, value })}
        />
      )}

      {tab === 'rustplus' && (
        <section className="rc-panel rc-enter flex flex-col gap-3 p-4 text-xs">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Подключение Rust+</h2>
            <span className={rpStatusQuery.data?.isListenerActive ? 'text-emerald-400' : 'text-zinc-400'}>
              {rpStatusQuery.data?.isListenerActive ? '🟢 Слушатель активен' : '⚫ Не подключён'}
            </span>
          </div>
          <p className="text-app-muted">
            1. Установите локальное расширение <code>apps/chrome-extension</code> в Chrome/Edge («Загрузить распакованное расширение»).
            <br />
            2. Нажмите на иконку <b>Rust+ Token Helper</b> в браузере и войдите через Steam — расширение само перехватит <code>rust-plus://</code> редирект и откроет страницу с готовым токеном (или нажмите «Отправить в Mini App»).
          </p>
          <textarea
            rows={3}
            value={rpTokenInput}
            onChange={(e) => setRpTokenInput(e.target.value)}
            placeholder='eyJ... или {"Token":"...","SteamId":"..."}'
            className="w-full rounded-lg border border-white/10 bg-app-bg p-2 text-xs text-app-text outline-none focus:border-app-accent"
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard
                  .readText()
                  .then((txt) => {
                    setRpTokenInput(txt);
                    setRpFeedback('Токен вставлен из буфера. Нажмите «Привязать Rust+».');
                  })
                  .catch(() => setRpFeedback('Разрешите доступ к буферу обмена или вставьте через Ctrl+V.'));
              }}
              className="rounded-lg bg-app-bg px-3 py-2 font-medium text-app-text hover:bg-white/10"
            >
              Вставить из буфера
            </button>
            <button
              type="button"
              onClick={() => rpTokenInput.trim() && rpLinkMutation.mutate(rpTokenInput.trim())}
              disabled={rpLinkMutation.isPending}
              className="flex-1 rounded-lg bg-app-accent px-4 py-2 font-medium text-white hover:opacity-90 disabled:opacity-50"
            >
              {rpLinkMutation.isPending ? 'Регистрация FCM...' : 'Привязать Rust+'}
            </button>
          </div>
          {rpFeedback && <p className="text-app-text">{rpFeedback}</p>}

          <hr className="border-white/10" />
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">💎 Подписка (FunPay ключ)</h3>
            <span
              className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold ${
                subQuery.data?.isActive ? 'bg-amber-500/20 text-amber-300' : 'bg-white/10 text-zinc-300'
              }`}
            >
              {subQuery.data?.isActive
                ? `${subQuery.data.tier.toUpperCase()}${subQuery.data.sharedViaClan ? ` (${subQuery.data.sharedViaClan.clanName})` : ''} до ${subQuery.data.expiresAt ? new Date(subQuery.data.expiresAt).toLocaleDateString('ru-RU') : '∞'}`
                : 'FREE'}
            </span>
          </div>
          <div className="flex gap-2">
            <input
              value={subCodeInput}
              onChange={(e) => setSubCodeInput(e.target.value)}
              placeholder="RP-PRO-30D-XXXXXXXX-XXXXXX"
              className="flex-1 rounded-lg border border-white/10 bg-app-bg px-3 py-2 font-mono text-xs uppercase text-app-text outline-none focus:border-app-accent"
            />
            <button
              type="button"
              disabled={activateSubMutation.isPending || !subCodeInput.trim()}
              onClick={() => activateSubMutation.mutate()}
              className="rounded-lg bg-app-accent px-4 py-2 font-semibold text-white disabled:opacity-50"
            >
              Активировать
            </button>
          </div>
          {subFeedback && <p className="text-amber-300">{subFeedback}</p>}
        </section>
      )}

      {tab === 'osint' && (
        <section className="rc-panel rc-enter p-4">
          <h2 className="mb-2 text-sm font-semibold text-app-muted">OSINT-пробив Steam</h2>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (steamQuery.trim()) setSubmittedQuery(steamQuery.trim());
            }}
          >
            <input
              value={steamQuery}
              onChange={(e) => setSteamQuery(e.target.value)}
              placeholder="SteamID64, ссылка или vanity"
              className="flex-1 rounded-lg border border-white/10 bg-app-bg px-3 py-2 text-sm text-app-text outline-none focus:border-app-accent"
            />
            <button
              type="submit"
              className="rounded-lg bg-app-accent px-4 py-2 text-sm font-medium text-white hover:opacity-90"
            >
              Пробить
            </button>
          </form>

          {osintQuery.data && (
            <div className="mt-3 flex flex-col gap-3 rounded-xl border border-white/10 bg-app-bg p-3.5 text-xs">
              <div className="flex items-center gap-3">
                {osintQuery.data.avatarUrl ? (
                  <img
                    src={osintQuery.data.avatarUrl}
                    alt={osintQuery.data.personaName}
                    className="h-12 w-12 rounded-xl border border-white/10 object-cover"
                  />
                ) : (
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-app-surface text-lg">
                    👤
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-bold text-white">{osintQuery.data.personaName}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        osintQuery.data.vacBans + osintQuery.data.gameBans > 0
                          ? 'bg-rose-500/20 text-rose-300'
                          : 'bg-emerald-500/20 text-emerald-300'
                      }`}
                    >
                      {osintQuery.data.vacBans + osintQuery.data.gameBans > 0
                        ? `BAN (${osintQuery.data.vacBans}/${osintQuery.data.gameBans})`
                        : 'Чистый профиль'}
                    </span>
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-app-muted">{osintQuery.data.steamId64}</div>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2 border-t border-white/5 pt-2.5">
                <div className="rounded-lg bg-app-surface p-2">
                  <div className="text-[10px] text-app-muted">Часы в Rust</div>
                  <div className="font-mono text-sm font-semibold text-white">
                    {osintQuery.data.estimatedHours ?? 'скрыты'}
                  </div>
                </div>
                <div className="rounded-lg bg-app-surface p-2">
                  <div className="text-[10px] text-app-muted">VAC / Game</div>
                  <div className="font-mono text-sm font-semibold text-white">
                    {osintQuery.data.vacBans} / {osintQuery.data.gameBans}
                  </div>
                </div>
                <div className="rounded-lg bg-app-surface p-2">
                  <div className="text-[10px] text-app-muted">Источник</div>
                  <div className="font-mono text-sm font-semibold text-app-accent">{osintQuery.data.source}</div>
                </div>
              </div>

              {osintQuery.data.a2sOnline && (
                <div className="rounded-lg border border-app-accent/30 bg-app-accent/10 p-2.5 text-[11px]">
                  <div className="font-semibold text-app-accent">
                    🎮 A2S Live: {osintQuery.data.a2sOnline.serverName}
                  </div>
                  <div className="mt-0.5 font-mono text-app-muted">
                    {osintQuery.data.a2sOnline.ip}:{osintQuery.data.a2sOnline.port} ·{' '}
                    {osintQuery.data.a2sOnline.players}/{osintQuery.data.a2sOnline.maxPlayers} игроков
                    {osintQuery.data.a2sOnline.matchedPlayerName
                      ? ` · в списке (${osintQuery.data.a2sOnline.matchedPlayerName})`
                      : ''}
                  </div>
                </div>
              )}

              {osintQuery.data.battlemetrics && (
                <div className="rounded-lg border border-white/10 bg-app-surface p-2.5 text-[11px]">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-white">📊 BattleMetrics (PRO)</span>
                    <span
                      className={`rounded-full px-2 py-0.5 font-mono text-[10px] ${
                        osintQuery.data.battlemetrics.status === 'live'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : osintQuery.data.battlemetrics.status === 'stub'
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'bg-white/10 text-app-muted'
                      }`}
                    >
                      {osintQuery.data.battlemetrics.status.toUpperCase()}
                    </span>
                  </div>
                  {osintQuery.data.battlemetrics.note && (
                    <div className="mt-1 text-app-muted">{osintQuery.data.battlemetrics.note}</div>
                  )}
                  {osintQuery.data.battlemetrics.available &&
                    osintQuery.data.battlemetrics.recentServers &&
                    osintQuery.data.battlemetrics.recentServers.length > 0 && (
                      <div className="mt-1.5 font-mono text-[10px] text-app-text">
                        Сервер: {osintQuery.data.battlemetrics.recentServers.map((s) => s.name).join(', ')}
                        {osintQuery.data.battlemetrics.peakHoursUtc
                          ? ` · Пик: ${osintQuery.data.battlemetrics.peakHoursUtc}`
                          : ''}
                      </div>
                    )}
                </div>
              )}

              <div className="border-t border-white/5 pt-2.5">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={aiAnalyzeMutation.isPending}
                    onClick={() => aiAnalyzeMutation.mutate(osintQuery.data.steamId64)}
                    className="rc-card-interactive rounded-lg bg-app-accent px-3 py-1.5 text-xs font-semibold text-black disabled:opacity-50"
                  >
                    {aiAnalyzeMutation.isPending ? 'Анализ...' : '🤖 Нейроанализ досье (PRO)'}
                  </button>
                  {aiAnalyzeMutation.data?.dailyLimit !== undefined && aiAnalyzeMutation.data.dailyLimit > 0 && (
                    <span className="font-mono text-[10px] text-app-muted">
                      Лимит: {aiAnalyzeMutation.data.remainingToday ?? 0}/{aiAnalyzeMutation.data.dailyLimit}
                    </span>
                  )}
                </div>
                {aiAnalyzeMutation.data && (
                  <div className="mt-2 rounded-lg border border-white/10 bg-app-surface p-2.5 text-[11px]">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-white">
                        Риск:{' '}
                        <span
                          className={
                            aiAnalyzeMutation.data.riskLevel === 'high'
                              ? 'text-rose-400'
                              : aiAnalyzeMutation.data.riskLevel === 'medium'
                                ? 'text-amber-300'
                                : 'text-emerald-300'
                          }
                        >
                          {(aiAnalyzeMutation.data.riskLevel ?? 'n/a').toUpperCase()}
                        </span>
                      </span>
                      <span className="font-mono text-[10px] text-app-muted">
                        {aiAnalyzeMutation.data.status.toUpperCase()}
                      </span>
                    </div>
                    {aiAnalyzeMutation.data.playstyle && (
                      <div className="mt-1 text-app-text">Профиль: {aiAnalyzeMutation.data.playstyle}</div>
                    )}
                    {aiAnalyzeMutation.data.raidWindowHint && (
                      <div className="mt-0.5 text-amber-300">Окно: {aiAnalyzeMutation.data.raidWindowHint}</div>
                    )}
                    {aiAnalyzeMutation.data.summary && (
                      <div className="mt-1 text-app-muted">{aiAnalyzeMutation.data.summary}</div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {tab === 'clans' && (
        <section className="rc-panel rc-enter flex flex-col gap-4 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold">Кланы и тепловая карта активности</h2>
              <p className="text-xs text-app-muted">Отслеживание состава и часов онлайна (7×24 UTC)</p>
            </div>
            {clanFeedback && <span className="text-xs text-app-accent">{clanFeedback}</span>}
          </div>

          <form
            className="flex flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (clanName.trim()) createClanMutation.mutate();
            }}
          >
            <input
              value={clanName}
              onChange={(e) => setClanName(e.target.value)}
              placeholder="Название клана (напр. ZergEast)"
              className="min-w-44 flex-1 rounded-lg border border-white/10 bg-app-bg px-3 py-2 text-xs text-app-text outline-none focus:border-app-accent"
            />
            <input
              value={clanTag}
              onChange={(e) => setClanTag(e.target.value)}
              placeholder="Тег [ZE]"
              className="w-24 rounded-lg border border-white/10 bg-app-bg px-3 py-2 text-xs text-app-text outline-none focus:border-app-accent"
            />
            <button
              type="submit"
              disabled={createClanMutation.isPending}
              className="rounded-lg bg-app-accent px-3 py-2 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
            >
              + Создать клан
            </button>
          </form>

          {clansQuery.data && clansQuery.data.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              {clansQuery.data.map((clan) => {
                const isSelected = activeClan?.id === clan.id;
                return (
                  <button
                    key={clan.id}
                    type="button"
                    onClick={() => setSelectedClanId(clan.id)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                      isSelected
                        ? 'border-app-accent bg-app-accent/20 text-white'
                        : 'border-white/10 bg-app-bg text-app-muted hover:text-app-text'
                    }`}
                  >
                    {clan.tag ? `[${clan.tag}] ` : ''}
                    {clan.name} ({clan.members.length})
                  </button>
                );
              })}
              {activeClan && (
                <button
                  type="button"
                  onClick={() => deleteClanMutation.mutate(activeClan.id)}
                  className="ml-auto rounded-lg border border-rose-500/30 px-2.5 py-1.5 text-xs text-rose-400 hover:bg-rose-500/10"
                >
                  Удалить клан
                </button>
              )}
            </div>
          ) : (
            <p className="rounded-lg bg-app-bg p-3 text-xs text-app-muted">
              Кланов пока нет. Создайте первый клан выше или через команду <code>/clan_add</code> в боте.
            </p>
          )}

          {activeClan && (
            <>
              <form
                className="flex flex-wrap gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (memberQuery.trim()) addMemberMutation.mutate();
                }}
              >
                <input
                  value={memberQuery}
                  onChange={(e) => setMemberQuery(e.target.value)}
                  placeholder="SteamID64, ссылка или vanity-ник"
                  className="min-w-48 flex-1 rounded-lg border border-white/10 bg-app-bg px-3 py-2 text-xs text-app-text outline-none focus:border-app-accent"
                />
                <input
                  value={memberRole}
                  onChange={(e) => setMemberRole(e.target.value)}
                  placeholder="Роль (напр. Builder)"
                  className="w-36 rounded-lg border border-white/10 bg-app-bg px-3 py-2 text-xs text-app-text outline-none focus:border-app-accent"
                />
                <button
                  type="submit"
                  disabled={addMemberMutation.isPending}
                  className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
                >
                  Добавить игрока
                </button>
              </form>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {activeClan.members.map((m) => (
                  <div
                    key={m.steamId64}
                    className="flex items-center justify-between gap-2 rounded-lg bg-app-bg px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 font-medium">
                        <span className={m.isOnline ? 'text-emerald-400' : 'text-zinc-500'}>●</span>
                        <span className="truncate">{m.lastKnownName ?? m.steamId64}</span>
                        {m.roleNote && <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-app-muted">{m.roleNote}</span>}
                      </div>
                      <div className="text-[11px] text-app-muted">
                        {m.steamId64} · VAC {m.vacBans} / Game {m.gameBans}
                        {m.estimatedHours != null ? ` · ${Math.round(m.estimatedHours)}ч` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeMemberMutation.mutate({ clanId: activeClan.id, steamId64: m.steamId64 })}
                      className="rounded px-2 py-1 text-rose-400 hover:bg-rose-500/10"
                      title="Удалить из клана"
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>

              <div className="rounded-lg bg-app-bg p-3">
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="font-semibold text-app-text">
                    Тепловая карта онлайна ({heatmapQuery.data?.sessionCount ?? 0} сессий)
                  </span>
                  <div className="flex gap-1">
                    {[7, 14, 30].map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setHeatmapDays(d)}
                        className={`rounded px-2 py-0.5 text-[11px] ${
                          heatmapDays === d ? 'bg-app-accent text-white' : 'bg-app-surface text-app-muted'
                        }`}
                      >
                        {d}д
                      </button>
                    ))}
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <div className="min-w-[540px] space-y-1">
                    <div className="grid grid-cols-[28px_repeat(24,minmax(0,1fr))] gap-0.5 text-[9px] text-app-muted">
                      <span />
                      {Array.from({ length: 24 }, (_, h) => (
                        <span key={h} className="text-center">
                          {h % 3 === 0 ? String(h).padStart(2, '0') : ''}
                        </span>
                      ))}
                    </div>
                    {(heatmapQuery.data?.matrix ?? Array.from({ length: 7 }, () => Array(24).fill(0))).map(
                      (row, dayIdx) => {
                        const maxVal = heatmapQuery.data?.maxValue || 1;
                        return (
                          <div key={dayIdx} className="grid grid-cols-[28px_repeat(24,minmax(0,1fr))] items-center gap-0.5">
                            <span className="text-[10px] text-app-muted">{WEEKDAY_LABELS[dayIdx]}</span>
                            {row.map((val, hourIdx) => {
                              const ratio = val > 0 ? Math.max(0.18, val / maxVal) : 0;
                              return (
                                <div
                                  key={hourIdx}
                                  title={`${WEEKDAY_LABELS[dayIdx]} ${String(hourIdx).padStart(2, '0')}:00 UTC — ${val} мин`}
                                  className="h-4 rounded-[3px] border border-white/5"
                                  style={{
                                    backgroundColor:
                                      val > 0 ? `rgba(224, 91, 50, ${ratio.toFixed(2)})` : 'rgba(255,255,255,0.03)',
                                  }}
                                />
                              );
                            })}
                          </div>
                        );
                      },
                    )}
                  </div>
                </div>
              </div>

              <div className="rounded-lg bg-app-bg p-3 text-xs">
                <div className="mb-1.5 font-semibold text-white">🤝 Тиммейты с доступом к клану</div>
                <form
                  className="flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!clanInviteTarget.trim()) return;
                    void apiFetch(`/api/v1/clans/${encodeURIComponent(activeClan.id)}/invite`, {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ target: clanInviteTarget.trim() }),
                    }).then(async (res) => {
                      if (!res.ok) {
                        const j = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
                        setClanFeedback(j.error?.message ?? `HTTP ${res.status}`);
                        return;
                      }
                      setClanInviteTarget('');
                      setClanFeedback('Тиммейту открыт доступ к клану.');
                      void queryClient.invalidateQueries({ queryKey: ['clans', telegramId] });
                    });
                  }}
                >
                  <input
                    value={clanInviteTarget}
                    onChange={(e) => setClanInviteTarget(e.target.value)}
                    placeholder="@username или Telegram ID тиммейта"
                    className="flex-1 rounded-lg border border-white/10 bg-app-surface px-3 py-1.5 text-xs text-app-text outline-none focus:border-app-accent"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-app-accent px-3 py-1.5 font-semibold text-white"
                  >
                    Пригласить
                  </button>
                </form>
                {activeClan.collaborators && activeClan.collaborators.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {activeClan.collaborators.map((c) => (
                      <span
                        key={c.userId}
                        className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-app-surface px-2.5 py-1 text-[11px]"
                      >
                        <span>{c.username ? `@${c.username}` : c.telegramId}</span>
                        <button
                          type="button"
                          onClick={() => {
                            void apiFetch(
                              `/api/v1/clans/${encodeURIComponent(activeClan.id)}/collaborators/${encodeURIComponent(c.userId)}`,
                              { method: 'DELETE' },
                            ).then(() => void queryClient.invalidateQueries({ queryKey: ['clans', telegramId] }));
                          }}
                          className="text-slate-400 hover:text-rose-400"
                        >
                          ✕
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      )}

      {tab === 'tools' && <ToolsTab userServerId={userServerId} telegramId={telegramId} />}

      {tab === 'cctv' && <CctvTab />}

      {tab === 'alerts' && (
        <AlertsTab
          telegramId={telegramId}
          lang={lang}
          alertsData={alertsQuery.data}
          toggleMeta={ALERT_TOGGLE_META}
          onToggle={(key, value) => toggleAlertMutation.mutate({ key, value })}
          servers={(serversQuery.data ?? []).map((s) => ({ serverId: s.serverId, name: s.name }))}
          selectedServerId={selectedServerId}
        />
      )}

      <nav
        aria-label="Primary navigation"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-app-bg/92 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1.5 backdrop-blur-xl"
      >
        <div className="mx-auto grid max-w-3xl grid-cols-4 gap-1.5">
          {(
            lang === 'ru'
              ? ([
                  ['map', '🗺', 'Карта'],
                  ['devices', '⚡', 'Электрика'],
                  ['tools', '💣', 'Рейд/Шкаф'],
                  ['alerts', '🔔', 'Тревоги'],
                ] as const)
              : ([
                  ['map', '🗺', 'Map'],
                  ['devices', '⚡', 'Devices'],
                  ['tools', '💣', 'Raid/TC'],
                  ['alerts', '🔔', 'Alerts'],
                ] as const)
          ).map(([id, icon, label]) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setPrevTab(id);
                  setTab(id);
                }}
                className={`rc-card-interactive flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[11px] font-semibold transition ${
                  active
                    ? 'bg-app-accent/20 text-app-accent ring-1 ring-app-accent/40'
                    : 'text-app-muted hover:bg-white/5 hover:text-app-text'
                }`}
              >
                <span className="text-sm leading-none">{icon}</span>
                <span className="truncate">{label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </main>
  );
}
