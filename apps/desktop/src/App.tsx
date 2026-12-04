import type { OsintDossier } from '@rust-saas/shared-types';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { readText } from '@tauri-apps/plugin-clipboard-manager';
import { register, unregister } from '@tauri-apps/plugin-global-shortcut';
import { useCallback, useEffect, useRef, useState } from 'react';

type DesktopTab = 'osint' | 'genetics' | 'siren';

interface DesktopSession {
  userId: string;
  telegramId: string;
  username: string | null;
  deviceName: string | null;
  subscription: {
    tier: string;
    expiresAt: string | null;
    isActive: boolean;
  };
}

interface CrossStepResult {
  stepNumber: number;
  centerClone: string;
  neighbors: string[];
  child: string;
  greenCount: number;
  redCount: number;
  successChancePct: number;
  tieSlots: number[];
  score: number;
}

interface CrossbreedResult {
  finalChild: string;
  greenCount: number;
  redCount: number;
  successChancePct: number;
  score: number;
  generationsUsed: number;
  steps: CrossStepResult[];
}

const TOKEN_STORAGE_KEY = 'rust_desktop_session_token';
const SESSION_CACHE_KEY = 'rust_desktop_session_cache';
const CLONES_STORAGE_KEY = 'rust_desktop_clones';
const LANG_STORAGE_KEY = 'rc_lang';
const DEFAULT_TAURI_ORIGIN =
  typeof window !== 'undefined' &&
  (window.location.protocol === 'tauri:' || window.location.hostname === 'tauri.localhost')
    ? 'http://127.0.0.1:3000'
    : '';
const API_ORIGIN =
  (import.meta.env.VITE_API_ORIGIN as string | undefined)?.replace(/\/+$/, '') ?? DEFAULT_TAURI_ORIGIN;

function apiUrl(path: string): string {
  return `${API_ORIGIN}${path}`;
}

function wsUrl(path: string): string {
  if (API_ORIGIN.startsWith('http://') || API_ORIGIN.startsWith('https://')) {
    return `${API_ORIGIN.replace(/^http/, 'ws')}${path}`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}${path}`;
}

function isValidGenotype(g: string): boolean {
  return /^[GYHWX]{6}$/.test(g);
}

function solveGeneticsFallback(
  clones: string[],
  priority: number,
  maxGenerations: number,
  allowRng: boolean,
): CrossbreedResult | null {
  const unique = Array.from(new Set(clones.map((c) => c.trim().toUpperCase()).filter(isValidGenotype)));
  if (unique.length < 2) return null;

  const sim = (center: string, neighbors: string[]) => {
    let out = '';
    let chance = 100;
    const tieSlots: number[] = [];
    for (let s = 0; s < 6; s++) {
      const cCh = center[s]!;
      const cWt = cCh === 'W' || cCh === 'X' ? 1.0 : 0.6;
      const weights = new Map<string, number>();
      for (const p of neighbors) {
        const ch = p[s]!;
        const wt = ch === 'W' || ch === 'X' ? 1.0 : 0.6;
        weights.set(ch, (weights.get(ch) ?? 0) + wt);
      }
      let maxW = 0;
      for (const w of weights.values()) if (w > maxW) maxW = w;
      if (maxW <= cWt + 1e-4) {
        out += cCh;
        continue;
      }
      const winners = Array.from(weights.entries())
        .filter(([, w]) => Math.abs(w - maxW) < 1e-4)
        .map(([g]) => g);
      if (winners.length > 1) {
        tieSlots.push(s);
        chance /= winners.length;
      }
      out += winners[0]!;
    }
    return { child: out, chancePct: Math.max(1, Math.round(chance)), tieSlots };
  };

  const scoreFn = (g: string, chancePct: number) => {
    const greens = [...g].filter((c) => c === 'G' || c === 'Y' || c === 'H').length;
    const reds = [...g].filter((c) => c === 'W' || c === 'X').length;
    const gC = [...g].filter((c) => c === 'G').length;
    const yC = [...g].filter((c) => c === 'Y').length;
    const hC = [...g].filter((c) => c === 'H').length;
    let sc = greens * 100 - reds * 250 + (reds === 0 ? 300 : 0);
    sc += chancePct === 100 ? 180 : -(100 - chancePct) * 2;
    if (priority === 1) sc += gC * 20 + yC * 6 + hC * 2;
    else if (priority === 2) sc += yC * 20 + gC * 6 + hC * 2;
    else sc += gC * 12 + yC * 12 + hC * 4 - Math.abs(gC - yC) * 5;
    return sc;
  };

  const bestSingle = (pool: string[]): CrossStepResult[] => {
    const map = new Map<string, CrossStepResult>();
    const consider = (center: string, neighbors: string[]) => {
      const { child, chancePct, tieSlots } = sim(center, neighbors);
      if (!allowRng && tieSlots.length > 0) return;
      const step: CrossStepResult = {
        stepNumber: 1,
        centerClone: center,
        neighbors,
        child,
        greenCount: [...child].filter((c) => c === 'G' || c === 'Y' || c === 'H').length,
        redCount: [...child].filter((c) => c === 'W' || c === 'X').length,
        successChancePct: chancePct,
        tieSlots,
        score: scoreFn(child, chancePct),
      };
      const prev = map.get(child);
      if (
        !prev ||
        chancePct > prev.successChancePct ||
        (chancePct === prev.successChancePct && neighbors.length < prev.neighbors.length)
      ) {
        map.set(child, step);
      }
    };
    const lim = Math.min(pool.length, 8);
    for (let c = 0; c < lim; c++) {
      for (let i = 0; i < lim; i++) {
        for (let j = i; j < lim; j++) {
          if (i === c && j === c) continue;
          consider(pool[c]!, [pool[i]!, pool[j]!]);
          for (let k = j + 1; k < lim; k++) {
            consider(pool[c]!, [pool[i]!, pool[j]!, pool[k]!]);
          }
        }
      }
    }
    return Array.from(map.values()).sort((a, b) => b.score - a.score || a.neighbors.length - b.neighbors.length);
  };

  const gen1 = bestSingle(unique);
  const top1 = gen1[0];
  if (!top1) return null;

  let result: CrossbreedResult = {
    finalChild: top1.child,
    greenCount: top1.greenCount,
    redCount: top1.redCount,
    successChancePct: top1.successChancePct,
    score: top1.score,
    generationsUsed: 1,
    steps: [top1],
  };

  if (maxGenerations >= 2) {
    for (const inter of gen1.slice(0, 6)) {
      if (unique.includes(inter.child)) continue;
      const gen2 = bestSingle([inter.child, ...unique]);
      const top2 = gen2[0];
      if (top2 && top2.score > result.score) {
        result = {
          finalChild: top2.child,
          greenCount: top2.greenCount,
          redCount: top2.redCount,
          successChancePct: Math.max(1, Math.round((inter.successChancePct * top2.successChancePct) / 100)),
          score: top2.score,
          generationsUsed: 2,
          steps: [inter, { ...top2, stepNumber: 2 }],
        };
      }
    }
  }
  return result;
}

export function App() {
  const [tab, setTab] = useState<DesktopTab>('osint');
  const [lang, setLang] = useState<'ru' | 'en'>(() => (localStorage.getItem(LANG_STORAGE_KEY) === 'en' ? 'en' : 'ru'));
  const [sessionToken, setSessionToken] = useState<string>(() => localStorage.getItem(TOKEN_STORAGE_KEY) ?? '');
  const [session, setSession] = useState<DesktopSession | null>(() => {
    try {
      const raw = localStorage.getItem(SESSION_CACHE_KEY);
      return raw ? (JSON.parse(raw) as DesktopSession) : null;
    } catch {
      return null;
    }
  });
  const [pairCode, setPairCode] = useState('');
  const [authStatus, setAuthStatus] = useState<string | null>(null);

  const [osintQuery, setOsintQuery] = useState('');
  const [osintResult, setOsintResult] = useState<OsintDossier | null>(null);
  const [osintError, setOsintError] = useState<string | null>(null);

  const [clones, setClones] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(CLONES_STORAGE_KEY) ?? 'null');
      if (Array.isArray(saved) && saved.length) return saved;
    } catch {
      // ignore
    }
    return ['GGYYYX', 'GYYGGH', 'YYGGGH'];
  });
  const [newClone, setNewClone] = useState('');
  const [priority, setPriority] = useState(0);
  const [maxGenerations, setMaxGenerations] = useState<1 | 2>(2);
  const [allowRng, setAllowRng] = useState(true);
  const [crossResult, setCrossResult] = useState<CrossbreedResult | null>(null);
  const [autoScan, setAutoScan] = useState(false);
  const [scanStatus, setScanStatus] = useState<string | null>(null);
  const lastDetectedRef = useRef<string | null>(null);

  const [sirenActive, setSirenActive] = useState(false);
  const [sirenVolume, setSirenVolume] = useState(0.35);
  const [lastAlarmTitle, setLastAlarmTitle] = useState<string | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sirenNodesRef = useRef<{ osc: OscillatorNode; lfo: OscillatorNode; gain: GainNode } | null>(null);

  const persistSession = useCallback((token: string, sess: DesktopSession | null) => {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
    if (sess) {
      localStorage.setItem(SESSION_CACHE_KEY, JSON.stringify(sess));
    }
    void invoke('save_saved_session', { payload: JSON.stringify({ token, session: sess }) }).catch(() => undefined);
  }, []);

  const clearPersistedSession = useCallback(() => {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    localStorage.removeItem(SESSION_CACHE_KEY);
    setSessionToken('');
    setSession(null);
    void invoke('clear_saved_session').catch(() => undefined);
  }, []);

  useEffect(() => {
    if (sessionToken) return;
    void invoke<string | null>('load_saved_session')
      .then((raw) => {
        if (!raw) return;
        const parsed = JSON.parse(raw) as { token?: string; session?: DesktopSession | null };
        if (parsed.token) {
          localStorage.setItem(TOKEN_STORAGE_KEY, parsed.token);
          setSessionToken(parsed.token);
          if (parsed.session) {
            localStorage.setItem(SESSION_CACHE_KEY, JSON.stringify(parsed.session));
            setSession(parsed.session);
          }
        }
      })
      .catch(() => undefined);
  }, [sessionToken]);

  const verifySession = useCallback(
    async (token: string) => {
      if (!token) {
        setSession(null);
        return;
      }
      try {
        const res = await fetch(apiUrl('/api/v1/auth/desktop/me'), {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.status === 401) {
          clearPersistedSession();
          return;
        }
        if (!res.ok) return;
        const data = (await res.json()) as DesktopSession;
        setSession(data);
        persistSession(token, data);
      } catch {
        setAuthStatus('Нет связи с API — используется сохранённая привязка');
      }
    },
    [clearPersistedSession, persistSession],
  );

  useEffect(() => {
    void verifySession(sessionToken);
  }, [sessionToken, verifySession]);

  useEffect(() => {
    localStorage.setItem(CLONES_STORAGE_KEY, JSON.stringify(clones));
  }, [clones]);

  const runOsintLookup = useCallback(async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    setOsintQuery(trimmed);
    setOsintError(null);
    try {
      const res = await fetch(apiUrl(`/api/v1/osint/lookup?q=${encodeURIComponent(trimmed)}`));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setOsintResult((await res.json()) as OsintDossier);
    } catch (err) {
      setOsintError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  // Global F7 Hotkey (EAC-safe Win32 RegisterHotKey via Tauri)
  useEffect(() => {
    let registered = false;
    const setupHotkey = async () => {
      try {
        await register('F7', async () => {
          setTab('osint');
          try {
            const clip = await readText();
            if (clip) void runOsintLookup(clip);
          } catch {
            // fallback
          }
        });
        registered = true;
      } catch {
        // Running in plain Vite browser without Tauri runtime
      }
    };
    void setupHotkey();
    return () => {
      if (registered) void unregister('F7').catch(() => undefined);
    };
  }, [runOsintLookup]);

  const startSiren = useCallback(
    (title: string) => {
      setLastAlarmTitle(title);
      setSirenActive(true);
      try {
        const ctx = audioCtxRef.current ?? new AudioContext();
        audioCtxRef.current = ctx;
        if (ctx.state === 'suspended') {
          void ctx.resume();
        }
        if (sirenNodesRef.current) return;

        // Warm industrial bunker siren: sawtooth -> lowpass filter + 1.35Hz LFO sweep (520..940 Hz)
        const osc = ctx.createOscillator();
        const lfo = ctx.createOscillator();
        const lfoGain = ctx.createGain();
        const filter = ctx.createBiquadFilter();
        const masterGain = ctx.createGain();

        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(730, ctx.currentTime);

        lfo.type = 'sine';
        lfo.frequency.setValueAtTime(1.35, ctx.currentTime);
        lfoGain.gain.setValueAtTime(210, ctx.currentTime);

        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(1600, ctx.currentTime);
        filter.Q.setValueAtTime(2.5, ctx.currentTime);

        masterGain.gain.setValueAtTime(Math.max(0.02, Math.min(1, sirenVolume * 0.45)), ctx.currentTime);

        lfo.connect(lfoGain);
        lfoGain.connect(osc.frequency);
        osc.connect(filter);
        filter.connect(masterGain);
        masterGain.connect(ctx.destination);

        osc.start();
        lfo.start();
        sirenNodesRef.current = { osc, lfo, gain: masterGain };
      } catch {
        // ignore audio context errors
      }
    },
    [sirenVolume],
  );

  const stopSiren = useCallback(() => {
    setSirenActive(false);
    if (sirenNodesRef.current) {
      const { osc, lfo, gain } = sirenNodesRef.current;
      try {
        osc.stop();
        lfo.stop();
        osc.disconnect();
        lfo.disconnect();
        gain.disconnect();
      } catch {
        // ignore
      }
      sirenNodesRef.current = null;
    }
  }, []);

  // WebSocket listener for Raid Siren with auto-reconnect
  useEffect(() => {
    let closed = false;
    let ws: WebSocket | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      if (closed) return;
      ws = new WebSocket(wsUrl('/ws/v1/sync'));
      ws.onopen = () => {
        ws?.send(
          JSON.stringify({
            type: 'auth.init',
            req_id: crypto.randomUUID(),
            ts: Math.floor(Date.now() / 1000),
            payload: { client_type: 'desktop', devPreview: true },
          }),
        );
      };
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as { type?: string; payload?: { title?: string } };
          if (msg.type === 'fanout.smart_alarm') {
            startSiren(msg.payload?.title ?? 'Smart Alarm (Рейд!)');
          }
        } catch {
          // ignore
        }
      };
      ws.onclose = () => {
        if (!closed) retryTimer = setTimeout(connect, 3000);
      };
    };

    connect();
    return () => {
      closed = true;
      if (retryTimer) clearTimeout(retryTimer);
      ws?.close();
    };
  }, [startSiren]);

  const handlePairSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthStatus(null);
    let deviceName = 'Windows-PC';
    try {
      deviceName = await invoke<string>('get_device_name');
    } catch {
      // browser fallback
    }
    try {
      const res = await fetch(apiUrl('/api/v1/auth/desktop/pair'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: pairCode.trim(), deviceName, appVersion: '0.1.0' }),
      });
      const json = (await res.json()) as {
        sessionToken?: string;
        userId?: string;
        telegramId?: string;
        username?: string | null;
        subscription?: { tier: string; expiresAt: string | null; isActive: boolean };
        error?: { message?: string };
      };
      if (!res.ok || !json.sessionToken) {
        throw new Error(json.error?.message ?? `HTTP ${res.status}`);
      }
      const initialSession: DesktopSession | null =
        json.userId && json.telegramId && json.subscription
          ? {
              userId: json.userId,
              telegramId: json.telegramId,
              username: json.username ?? null,
              deviceName,
              subscription: json.subscription,
            }
          : null;
      persistSession(json.sessionToken, initialSession);
      setSessionToken(json.sessionToken);
      if (initialSession) setSession(initialSession);
      setPairCode('');
      setAuthStatus('ПК успешно привязан к Telegram-боту!');
    } catch (err) {
      setAuthStatus(`Ошибка: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleSolveGenetics = async () => {
    try {
      const res = await invoke<CrossbreedResult | null>('solve_genetics', {
        clones,
        priority,
        maxGenerations,
        allowRng,
      });
      setCrossResult(res);
    } catch {
      setCrossResult(solveGeneticsFallback(clones, priority, maxGenerations, allowRng));
    }
  };

  const playScanBeep = useCallback(() => {
    try {
      const ctx = audioCtxRef.current ?? new AudioContext();
      audioCtxRef.current = ctx;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, now);
      osc.frequency.setValueAtTime(1320, now + 0.06);
      gain.gain.setValueAtTime(0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.15);
    } catch {
      // ignore audio context errors
    }
  }, []);

  const runScreenScanOnce = useCallback(
    async (isAutoTick = false) => {
      try {
        const detected = await invoke<string | null>('auto_scan_genes');
        if (!detected || !isValidGenotype(detected)) {
          if (!isAutoTick) {
            setScanStatus('Полоса генов на экране не обнаружена (наведитесь на растение/клон)');
          }
          return;
        }
        if (isAutoTick && detected === lastDetectedRef.current) {
          return;
        }
        lastDetectedRef.current = detected;

        setClones((prev) => {
          if (prev.includes(detected)) {
            setScanStatus(`⚠️ Дубликат ${detected} (уже в библиотеке)`);
            return prev;
          }
          playScanBeep();
          setScanStatus(`✅ Добавлен с экрана: ${detected}`);
          return [...prev, detected];
        });
      } catch (err) {
        setScanStatus(`Ошибка сканера: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [playScanBeep],
  );

  useEffect(() => {
    if (!autoScan) {
      lastDetectedRef.current = null;
      return;
    }
    const id = setInterval(() => {
      void runScreenScanOnce(true);
    }, 500);
    return () => clearInterval(id);
  }, [autoScan, runScreenScanOnce]);

  return (
    <div className="flex min-h-screen flex-col border border-white/10 bg-app-bg text-slate-100">
      {/* Borderless draggable title bar */}
      <header
        data-tauri-drag-region
        className="flex items-center justify-between border-b border-white/10 bg-app-surface px-3.5 py-2.5"
      >
        <div className="flex items-center gap-2.5" data-tauri-drag-region>
          <span className="flex h-6 w-6 items-center justify-center rounded-md bg-app-accent text-xs font-bold text-white">
            R
          </span>
          <span className="text-xs font-bold tracking-wide">RUST DESKTOP COMPANION</span>
          {session && (
            <span
              className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                session.subscription.isActive
                  ? 'bg-amber-500/20 text-amber-300'
                  : 'bg-white/10 text-slate-300'
              }`}
            >
              {session.subscription.tier.toUpperCase()}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {session && (
            <span className="mr-2 text-[11px] text-emerald-400">
              TG: {session.username ? `@${session.username}` : session.telegramId}
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              const next = lang === 'ru' ? 'en' : 'ru';
              setLang(next);
              localStorage.setItem(LANG_STORAGE_KEY, next);
            }}
            className="rounded border border-white/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-300 hover:border-white/25 hover:text-white"
            title={lang === 'ru' ? 'Switch to English' : 'Переключить на русский'}
          >
            {lang.toUpperCase()}
          </button>
          <button
            type="button"
            onClick={() => void getCurrentWindow().minimize().catch(() => undefined)}
            className="rounded px-2 py-0.5 text-xs text-slate-400 hover:bg-white/10 hover:text-white"
          >
            ─
          </button>
          <button
            type="button"
            onClick={() => void getCurrentWindow().close().catch(() => undefined)}
            className="rounded px-2 py-0.5 text-xs text-slate-400 hover:bg-rose-600 hover:text-white"
          >
            ✕
          </button>
        </div>
      </header>

      <main className="flex flex-1 flex-col gap-3 p-4">
        {!session ? (
          <section className="mx-auto my-auto w-full max-w-md rounded-2xl border border-white/10 bg-app-surface p-5">
            <h2 className="text-base font-bold">
              {lang === 'ru' ? 'Привязка к Telegram-боту' : 'Link to Telegram Bot'}
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              {lang === 'ru' ? (
                <>
                  Отправьте команду <code className="text-app-accent">/pair_pc</code> в <b>@RustCompBot</b> и введите
                  полученный 6-значный код. Привязка активирует аккаунт и синхронизирует подписку.
                </>
              ) : (
                <>
                  Send <code className="text-app-accent">/pair_pc</code> to <b>@RustCompBot</b> and enter the 6-digit
                  code. This links your account and syncs your subscription.
                </>
              )}
            </p>
            <form onSubmit={(e) => void handlePairSubmit(e)} className="mt-4 flex gap-2">
              <input
                value={pairCode}
                onChange={(e) => setPairCode(e.target.value)}
                maxLength={6}
                placeholder="482910"
                className="flex-1 rounded-lg border border-white/10 bg-app-bg px-3 py-2 text-center font-mono text-base tracking-widest outline-none focus:border-app-accent"
              />
              <button
                type="submit"
                className="rounded-lg bg-app-accent px-4 py-2 text-xs font-semibold text-white hover:opacity-90"
              >
                {lang === 'ru' ? 'Привязать' : 'Pair PC'}
              </button>
            </form>
            {authStatus && <p className="mt-2 text-xs text-amber-300">{authStatus}</p>}
          </section>
        ) : (
          <>
            <div className="flex items-center justify-between gap-2">
              <nav className="flex gap-1.5 rounded-xl bg-app-surface p-1 text-xs font-medium">
                {(
                  lang === 'ru'
                    ? ([
                        ['osint', '🔍 F7 OSINT'],
                        ['genetics', '🧬 Генетика и Селекция'],
                        ['siren', sirenActive ? '🚨 СИРЕНА!' : '🔔 Сирена рейда'],
                      ] as const)
                    : ([
                        ['osint', '🔍 F7 OSINT'],
                        ['genetics', '🧬 Plant Genetics'],
                        ['siren', sirenActive ? '🚨 SIREN!' : '🔔 Raid Siren'],
                      ] as const)
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setTab(id)}
                    className={`rounded-lg px-3 py-1.5 transition ${
                      tab === id ? 'bg-app-accent text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </nav>
              <button
                type="button"
                onClick={clearPersistedSession}
                className="rounded-lg border border-white/10 px-2.5 py-1.5 text-[11px] text-slate-400 hover:text-white"
              >
                {lang === 'ru' ? 'Отвязать ПК' : 'Unlink PC'}
              </button>
            </div>

            {tab === 'osint' && (
              <section className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-app-surface p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-semibold">Мгновенный OSINT-пробив (Хоткей F7)</h2>
                    <p className="text-xs text-slate-400">
                      Скопируйте SteamID64 / ссылку в буфер и нажмите <b>F7</b> поверх игры
                    </p>
                  </div>
                </div>
                <form
                  className="flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runOsintLookup(osintQuery);
                  }}
                >
                  <input
                    value={osintQuery}
                    onChange={(e) => setOsintQuery(e.target.value)}
                    placeholder="SteamID64, ссылка или vanity"
                    className="flex-1 rounded-lg border border-white/10 bg-app-bg px-3 py-2 text-xs outline-none focus:border-app-accent"
                  />
                  <button type="submit" className="rounded-lg bg-app-accent px-4 py-2 text-xs font-semibold text-white">
                    Пробить
                  </button>
                </form>
                {osintError && <p className="text-xs text-rose-400">Ошибка: {osintError}</p>}
                {osintResult && (
                  <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-app-bg p-3 text-xs">
                    {osintResult.avatarUrl && (
                      <img src={osintResult.avatarUrl} alt="" className="h-12 w-12 rounded-xl object-cover" />
                    )}
                    <div className="flex-1">
                      <div className="text-sm font-bold text-white">{osintResult.personaName}</div>
                      <div className="font-mono text-[11px] text-slate-400">{osintResult.steamId64}</div>
                      <div className="mt-1 flex gap-3 text-[11px]">
                        <span>Часы: {osintResult.estimatedHours ?? 'скрыты'}</span>
                        <span>
                          VAC: {osintResult.vacBans} / Game: {osintResult.gameBans}
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </section>
            )}

            {tab === 'genetics' && (
              <section className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-app-surface p-4">
                <div>
                  <h2 className="text-sm font-semibold">Селекция и скрещивание растений (Rust Core)</h2>
                  <p className="text-xs text-slate-400">
                    Сканер генов с экрана (Win32 GDI) и точный подбор скрещивания на нативном Rust-движке
                  </p>
                </div>
                <div className="rounded-xl border border-white/10 bg-app-bg p-3 text-xs">
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-white">📸 Авто-сканер генов с экрана</span>
                    {scanStatus && <span className="text-amber-300">{scanStatus}</span>}
                  </div>
                  <p className="mb-2 text-[11px] text-slate-400">
                    Автоматически находит полосу из 6 генов на экране (без ручного ввода координат).
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void runScreenScanOnce()}
                      className="rounded-lg bg-app-accent px-3 py-1.5 font-semibold text-white"
                    >
                      📷 Сканировать экран
                    </button>
                    <button
                      type="button"
                      onClick={() => setAutoScan((v) => !v)}
                      className={`rounded-lg px-3 py-1.5 font-semibold ${
                        autoScan ? 'bg-emerald-600 text-white' : 'border border-white/10 bg-app-surface text-slate-300'
                      }`}
                    >
                      {autoScan ? '⏹ Стоп авто-скан (500мс)' : '🔄 Авто-скан (500мс)'}
                    </button>
                  </div>
                </div>
                <form
                  className="flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const g = newClone.trim().toUpperCase();
                    if (!isValidGenotype(g)) return;
                    if (clones.includes(g)) {
                      setScanStatus(`⚠️ Клон ${g} уже есть в библиотеке`);
                      return;
                    }
                    setClones((prev) => [...prev, g]);
                    setNewClone('');
                    setScanStatus(`✅ Клон ${g} добавлен`);
                  }}
                >
                  <input
                    value={newClone}
                    onChange={(e) => setNewClone(e.target.value.toUpperCase())}
                    maxLength={6}
                    placeholder="Генотип (напр. GGYYYX)"
                    className="flex-1 rounded-lg border border-white/10 bg-app-bg px-3 py-2 font-mono text-xs uppercase outline-none focus:border-app-accent"
                  />
                  <button type="submit" className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white">
                    + Клон
                  </button>
                </form>

                <div className="flex flex-wrap gap-1.5">
                  {clones.map((g, idx) => (
                    <div
                      key={`${g}-${idx}`}
                      className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-app-bg px-2 py-1"
                    >
                      <div className="flex gap-0.5 font-mono text-xs font-bold">
                        {[...g].map((ch, i) => (
                          <span
                            key={i}
                            className={`flex h-5 w-5 items-center justify-center rounded ${
                              ch === 'G' || ch === 'Y' || ch === 'H'
                                ? 'bg-emerald-600/30 text-emerald-300'
                                : 'bg-rose-600/30 text-rose-300'
                            }`}
                          >
                            {ch}
                          </span>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => setClones((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-[11px] text-slate-400 hover:text-rose-400"
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={priority}
                    onChange={(e) => setPriority(Number(e.target.value))}
                    className="flex-1 rounded-lg border border-white/10 bg-app-bg px-3 py-2 text-xs"
                  >
                    <option value={0}>Лучший доступный ген (Баланс G/Y)</option>
                    <option value={1}>Лучший ген: приоритет скорости (G)</option>
                    <option value={2}>Лучший ген: приоритет урожая (Y)</option>
                  </select>
                  <div className="flex rounded-lg border border-white/10 bg-app-bg p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setMaxGenerations(1)}
                      className={`rounded px-2.5 py-1.5 ${
                        maxGenerations === 1 ? 'bg-app-accent font-semibold text-white' : 'text-slate-400'
                      }`}
                    >
                      1 пок.
                    </button>
                    <button
                      type="button"
                      onClick={() => setMaxGenerations(2)}
                      className={`rounded px-2.5 py-1.5 ${
                        maxGenerations === 2 ? 'bg-app-accent font-semibold text-white' : 'text-slate-400'
                      }`}
                    >
                      До 2 пок.
                    </button>
                  </div>
                  <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-300">
                    <input
                      type="checkbox"
                      checked={allowRng}
                      onChange={(e) => setAllowRng(e.target.checked)}
                    />
                    50/50 RNG
                  </label>
                  <button
                    type="button"
                    onClick={() => void handleSolveGenetics()}
                    className="rounded-lg bg-app-accent px-4 py-2 text-xs font-semibold text-white"
                  >
                    Найти лучший ген
                  </button>
                </div>

                {crossResult && (
                  <div className="flex flex-col gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-emerald-300">
                        ✅ Лучший доступный ген:{' '}
                        <span className="font-mono text-sm text-white">{crossResult.finalChild}</span> (
                        {crossResult.greenCount}G / {crossResult.redCount}R)
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                            crossResult.successChancePct === 100
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-amber-500/20 text-amber-300'
                          }`}
                        >
                          Шанс: {crossResult.successChancePct}%
                        </span>
                        <span className="rounded bg-app-bg px-2 py-0.5 text-[10px] text-slate-300">
                          Поколений: {crossResult.generationsUsed}
                        </span>
                      </div>
                    </div>

                    {crossResult.steps.map((step) => {
                      const slots: Array<{ label: string; value: string | null; isCenter?: boolean }> = [
                        { label: 'Свободно', value: null },
                        { label: 'Сосед 1', value: step.neighbors[0] ?? null },
                        { label: 'Свободно', value: null },
                        { label: 'Сосед 2', value: step.neighbors[1] ?? null },
                        { label: `ЦЕНТР (${step.centerClone})`, value: `→ ${step.child}`, isCenter: true },
                        { label: 'Сосед 3', value: step.neighbors[2] ?? null },
                        { label: 'Свободно', value: null },
                        { label: 'Сосед 4', value: step.neighbors[3] ?? null },
                        { label: 'Свободно', value: null },
                      ];
                      return (
                        <div key={step.stepNumber} className="rounded-lg border border-white/10 bg-app-bg p-2.5">
                          <div className="mb-2 flex flex-wrap items-center justify-between gap-1 text-[11px]">
                            <span className="font-semibold text-white">
                              Шаг {step.stepNumber}: сажаем{' '}
                              <span className="font-mono text-amber-300">{step.centerClone}</span> в центр →{' '}
                              <span className="font-mono text-emerald-300">{step.child}</span>
                            </span>
                            <span className="text-slate-400">
                              {step.tieSlots.length > 0
                                ? `⚠️ 50/50 в слотах: ${step.tieSlots.map((s) => s + 1).join(', ')}`
                                : '✓ 100% без 50/50'}
                            </span>
                          </div>
                          <div className="grid grid-cols-3 gap-1.5">
                            {slots.map((s, idx) => (
                              <div
                                key={idx}
                                className={`flex flex-col items-center justify-center rounded-md border px-1.5 py-2 text-center ${
                                  s.isCenter
                                    ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-200'
                                    : s.value
                                      ? 'border-amber-500/40 bg-amber-500/10 text-white'
                                      : 'border-white/5 bg-app-surface/40 text-slate-600'
                                }`}
                              >
                                <span className="text-[9px] uppercase tracking-wider opacity-80">{s.label}</span>
                                <span className="mt-0.5 font-mono text-[11px] font-bold">
                                  {s.value ?? '—'}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            )}

            {tab === 'siren' && (
              <section className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-app-surface p-4 text-xs">
                <h2 className="text-sm font-semibold">Локальная сирена рейда</h2>
                <p className="text-slate-400">
                  Автоматически срабатывает при получении события <code>Smart Alarm</code> по WebSocket (LFO-сирена бункера 520–940 Гц).
                </p>
                <label className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-app-bg px-3 py-2">
                  <span className="text-slate-300">Громкость сирены ({Math.round(sirenVolume * 100)}%)</span>
                  <input
                    type="range"
                    min={10}
                    max={100}
                    value={Math.round(sirenVolume * 100)}
                    onChange={(e) => {
                      const vol = Number(e.target.value) / 100;
                      setSirenVolume(vol);
                      if (sirenNodesRef.current && audioCtxRef.current) {
                        sirenNodesRef.current.gain.gain.setValueAtTime(
                          vol * 0.45,
                          audioCtxRef.current.currentTime,
                        );
                      }
                    }}
                    className="w-36 accent-app-accent"
                  />
                </label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => startSiren('Тестовая тревога (Рейд)')}
                    className="rounded-lg bg-amber-600 px-3 py-2 font-semibold text-white"
                  >
                    🔊 Тест сирены
                  </button>
                  {sirenActive && (
                    <button
                      type="button"
                      onClick={stopSiren}
                      className="rounded-lg bg-rose-600 px-3 py-2 font-semibold text-white"
                    >
                      🔇 Выключить сирену ({lastAlarmTitle})
                    </button>
                  )}
                </div>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
