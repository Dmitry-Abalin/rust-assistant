import {
  analyzeRaidTarget,
  type ExplosiveMethodSpec,
  RAID_TARGETS,
} from '@rust-saas/shared-types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { apiFetch } from '../api/client';

interface DecayTimerItem {
  id: string;
  label: string | null;
  material: 'twig' | 'wood' | 'stone' | 'metal' | 'hqm';
  currentHp: number;
  gridCell: string | null;
  decaysAt: string;
}

interface ToolsTabProps {
  userServerId: string;
  telegramId: string;
}

export function ToolsTab({ userServerId, telegramId }: ToolsTabProps) {
  const queryClient = useQueryClient();
  const [raidTargetId, setRaidTargetId] = useState('stone_wall');
  const [raidHp, setRaidHp] = useState(500);
  const [raidSubMode, setRaidSubMode] = useState<'explosive' | 'melee'>('explosive');
  const [enabledMethods, setEnabledMethods] = useState<ExplosiveMethodSpec['id'][]>([
    'c4',
    'rocket',
    'satchel',
    'expammo',
    'propane',
    'beancan',
  ]);
  const [raidSide, setRaidSide] = useState<'soft' | 'hard'>('soft');
  const [raidPlayers, setRaidPlayers] = useState(1);

  const [decayMaterial, setDecayMaterial] = useState<'twig' | 'wood' | 'stone' | 'metal' | 'hqm'>('stone');
  const [decayHp, setDecayHp] = useState('250');
  const [decayLabel, setDecayLabel] = useState('');
  const [decayGrid, setDecayGrid] = useState('');
  const [toolsFeedback, setToolsFeedback] = useState<string | null>(null);

  const raidAnalysis = useMemo(
    () =>
      analyzeRaidTarget({
        targetId: raidTargetId,
        hp: raidHp,
        enabledMethods,
        side: raidSide,
        players: raidPlayers,
      }),
    [raidTargetId, raidHp, enabledMethods, raidSide, raidPlayers],
  );

  const decayQuery = useQuery<DecayTimerItem[]>({
    queryKey: ['decay-timers', userServerId, telegramId],
    queryFn: async () => {
      const params = new URLSearchParams({ telegramId });
      if (userServerId) params.set('userServerId', userServerId);
      const res = await apiFetch(`/api/v1/tools/decay?${params.toString()}`);
      if (!res.ok) return [];
      return res.json();
    },
    refetchInterval: 30_000,
  });

  const createDecayMutation = useMutation({
    mutationFn: async () => {
      const res = await apiFetch('/api/v1/tools/decay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(userServerId ? { userServerId } : {}),
          telegramId,
          material: decayMaterial,
          currentHp: Number(decayHp) || 100,
          label: decayLabel.trim() || undefined,
          gridCell: decayGrid.trim() || undefined,
        }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) throw new Error(json.error?.message ?? `HTTP ${res.status}`);
      return json;
    },
    onSuccess: () => {
      setDecayLabel('');
      setDecayGrid('');
      setToolsFeedback('Таймер гниения добавлен.');
      void queryClient.invalidateQueries({ queryKey: ['decay-timers'] });
    },
    onError: (err) => setToolsFeedback(`Ошибка: ${err instanceof Error ? err.message : String(err)}`),
  });

  const deleteDecayMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiFetch(`/api/v1/tools/decay/${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['decay-timers'] }),
  });

  return (
    <section className="rc-panel rc-enter flex flex-col gap-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">Рейд-калькулятор (Взрывчатка и Эко-рейд)</h2>
          <p className="text-xs text-app-muted">Ползунок HP, оптимальный гибрид, 6 видов взрывчатки и 8 долбилок</p>
        </div>
        {toolsFeedback && <span className="text-xs text-app-accent">{toolsFeedback}</span>}
      </div>

      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
        {RAID_TARGETS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              setRaidTargetId(t.id);
              setRaidHp(t.maxHp);
            }}
            className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs transition ${
              raidTargetId === t.id
                ? 'border-app-accent bg-app-accent/20 text-white'
                : 'border-white/10 bg-app-bg text-app-muted hover:text-app-text'
            }`}
          >
            <img src={`${import.meta.env.BASE_URL}icons/${t.icon}`} alt={t.name} className="h-7 w-7 shrink-0 object-contain" />
            <div className="min-w-0">
              <div className="truncate font-medium">{t.name}</div>
              <div className="font-mono text-[10px] opacity-70">{t.maxHp} HP</div>
            </div>
          </button>
        ))}
      </div>

      <div className="rounded-lg bg-app-bg p-3">
        <div className="mb-1 flex items-center justify-between text-xs">
          <span className="font-semibold">
            {raidAnalysis.target.name}:{' '}
            <span className="font-mono text-app-accent">
              {raidHp} / {raidAnalysis.target.maxHp} HP
            </span>
          </span>
          <button
            type="button"
            onClick={() => setRaidHp(raidAnalysis.target.maxHp)}
            className="rounded bg-white/10 px-2 py-0.5 text-[11px] hover:bg-white/20"
          >
            100% HP
          </button>
        </div>
        <input
          type="range"
          min={1}
          max={raidAnalysis.target.maxHp}
          value={Math.min(raidHp, raidAnalysis.target.maxHp)}
          onChange={(e) => setRaidHp(Number(e.target.value))}
          className="w-full accent-app-accent"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex rounded-lg bg-app-bg p-1 text-xs font-medium">
          <button
            type="button"
            onClick={() => setRaidSubMode('explosive')}
            className={`rounded-md px-3 py-1.5 ${
              raidSubMode === 'explosive' ? 'bg-app-accent text-white' : 'text-app-muted'
            }`}
          >
            💣 Взрывчатка (6)
          </button>
          <button
            type="button"
            onClick={() => setRaidSubMode('melee')}
            className={`rounded-md px-3 py-1.5 ${
              raidSubMode === 'melee' ? 'bg-app-accent text-white' : 'text-app-muted'
            }`}
          >
            ⛏️ Долбилки (Эко-рейд)
          </button>
        </div>
        {raidSubMode === 'explosive' && (
          <span className="text-[11px] text-app-muted">Чекбоксы включают метод в расчёт гибрида</span>
        )}
      </div>

      {raidSubMode === 'explosive' && (
        <div className="flex flex-col gap-3">
          {raidAnalysis.bestCombo && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-amber-300">🔥 Оптимальная гибридная комбинация</span>
                <span className="text-emerald-400">
                  {raidAnalysis.bestCombo.savingsVsRockets > 0
                    ? `Экономия ${raidAnalysis.bestCombo.savingsVsRockets.toLocaleString()} серы vs ракеты`
                    : 'Минимальный расход серы'}
                </span>
              </div>
              <div className="mb-2 flex flex-wrap gap-2">
                {raidAnalysis.bestCombo.items.map((it) => (
                  <span
                    key={it.id}
                    className="flex items-center gap-1.5 rounded-lg bg-app-bg px-2.5 py-1 font-semibold text-white"
                  >
                    <img src={`${import.meta.env.BASE_URL}icons/${it.icon}`} alt={it.name} className="h-5 w-5 object-contain" />
                    <span>
                      {it.name} ×{it.count}
                    </span>
                  </span>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-4 text-[11px] text-app-muted">
                <span className="flex items-center gap-1">
                  <img src={`${import.meta.env.BASE_URL}icons/sulfur.png`} alt="Сера" className="h-4 w-4 object-contain" />
                  <b className="text-amber-300">{raidAnalysis.bestCombo.sulfur.toLocaleString()}</b> серы
                </span>
                <span className="flex items-center gap-1">
                  <img src={`${import.meta.env.BASE_URL}icons/gunpowder.png`} alt="Порох" className="h-4 w-4 object-contain" />
                  <b className="text-white">{raidAnalysis.bestCombo.gunpowder.toLocaleString()}</b> пороха
                </span>
                {raidAnalysis.bestCombo.lgf > 0 && (
                  <span className="flex items-center gap-1">
                    <img src={`${import.meta.env.BASE_URL}icons/lowgradefuel.png`} alt="ТНК" className="h-4 w-4 object-contain" />
                    <b className="text-white">{raidAnalysis.bestCombo.lgf.toLocaleString()}</b> ТНК
                  </span>
                )}
                <span>⏱ ~{raidAnalysis.bestCombo.timeSeconds}с</span>
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            {raidAnalysis.explosiveMethods.map((rm) => {
              const checked = enabledMethods.includes(rm.id);
              return (
                <div
                  key={rm.id}
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-lg bg-app-bg px-3 py-2 text-xs ${
                    checked ? '' : 'opacity-45'
                  }`}
                >
                  <label className="flex cursor-pointer items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        setEnabledMethods((prev) =>
                          e.target.checked ? [...prev, rm.id] : prev.filter((x) => x !== rm.id),
                        );
                      }}
                    />
                    <img src={`${import.meta.env.BASE_URL}icons/${rm.icon}`} alt={rm.name} className="h-8 w-8 shrink-0 object-contain" />
                    <div>
                      <div className="font-medium text-white">{rm.name}</div>
                      <div className="text-[10px] text-app-muted">{rm.description}</div>
                    </div>
                  </label>
                  <div className="flex items-center gap-3 text-right">
                    <span className="font-bold text-app-accent">{rm.count !== null ? `${rm.count} шт` : '—'}</span>
                    <span className="w-24 text-amber-300">
                      {rm.count !== null ? `${rm.sulfur.toLocaleString()} серы` : '—'}
                    </span>
                    <span className="w-12 text-app-muted">{rm.count !== null ? `${rm.timeSeconds}с` : '—'}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {raidSubMode === 'melee' && (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-app-bg p-3 text-xs">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={!raidAnalysis.target.hasSoftSide}
                onClick={() => setRaidSide('soft')}
                className={`rounded px-2.5 py-1 ${
                  raidSide === 'soft' ? 'bg-emerald-600 text-white' : 'bg-app-surface text-app-muted'
                } disabled:opacity-40`}
              >
                Мягкая сторона (Soft)
              </button>
              <button
                type="button"
                disabled={!raidAnalysis.target.hasSoftSide}
                onClick={() => setRaidSide('hard')}
                className={`rounded px-2.5 py-1 ${
                  raidSide === 'hard' ? 'bg-rose-600 text-white' : 'bg-app-surface text-app-muted'
                } disabled:opacity-40`}
              >
                Твёрдая сторона (Hard ×10)
              </button>
            </div>
            <label className="flex items-center gap-2">
              <span>Рейдеров: {raidPlayers}</span>
              <input
                type="range"
                min={1}
                max={8}
                value={raidPlayers}
                onChange={(e) => setRaidPlayers(Number(e.target.value))}
                className="w-24 accent-app-accent"
              />
            </label>
          </div>

          <div className="space-y-1.5">
            {raidAnalysis.meleeTools.map((mt) => (
              <div
                key={mt.id}
                className={`flex items-center justify-between rounded-lg bg-app-bg px-3 py-2 text-xs ${
                  mt.available ? '' : 'opacity-40'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <img src={`${import.meta.env.BASE_URL}icons/${mt.icon}`} alt={mt.name} className="h-7 w-7 shrink-0 object-contain" />
                  <span className="font-medium">{mt.name}</span>
                </div>
                {mt.available ? (
                  <div className="flex items-center gap-3">
                    <span className="font-bold text-white">{mt.toolsCount} шт</span>
                    <span className="text-amber-300">
                      {mt.id === 'jackhammer'
                        ? `${mt.repairs} починок`
                        : `${mt.hits} уд (${mt.hitsPerPlayer}/чел)`}
                    </span>
                    <span className="w-16 text-right text-app-muted">
                      {Math.floor(mt.timeSeconds / 60)}м {mt.timeSeconds % 60}с
                    </span>
                  </div>
                ) : (
                  <span className="text-app-muted">—</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="rounded-lg bg-app-bg p-3">
        <h3 className="mb-2 text-xs font-semibold">Таймеры гниения (Decay)</h3>
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            createDecayMutation.mutate();
          }}
        >
          <select
            value={decayMaterial}
            onChange={(e) => setDecayMaterial(e.target.value as typeof decayMaterial)}
            className="rounded border border-white/10 bg-app-surface px-2.5 py-1.5 text-xs text-app-text"
          >
            <option value="twig">Солома (10 HP / 1ч)</option>
            <option value="wood">Дерево (250 HP / 3ч)</option>
            <option value="stone">Камень (500 HP / 5ч)</option>
            <option value="metal">Металл (1000 HP / 8ч)</option>
            <option value="hqm">МВК (2000 HP / 12ч)</option>
          </select>
          <input
            type="number"
            min={1}
            max={2000}
            value={decayHp}
            onChange={(e) => setDecayHp(e.target.value)}
            placeholder="HP"
            className="w-20 rounded border border-white/10 bg-app-surface px-2.5 py-1.5 text-xs text-app-text"
          />
          <input
            value={decayGrid}
            onChange={(e) => setDecayGrid(e.target.value)}
            placeholder="Квадрат (G14)"
            className="w-28 rounded border border-white/10 bg-app-surface px-2.5 py-1.5 text-xs text-app-text"
          />
          <input
            value={decayLabel}
            onChange={(e) => setDecayLabel(e.target.value)}
            placeholder="Заметка (напр. Лутовая)"
            className="min-w-36 flex-1 rounded border border-white/10 bg-app-surface px-2.5 py-1.5 text-xs text-app-text"
          />
          <button
            type="submit"
            disabled={createDecayMutation.isPending}
            className="rounded bg-app-accent px-3 py-1.5 text-xs font-medium text-white hover:opacity-90"
          >
            + Таймер
          </button>
        </form>

        <div className="mt-2 space-y-1.5">
          {(decayQuery.data ?? []).map((dt) => {
            const remainMs = Math.max(0, new Date(dt.decaysAt).getTime() - Date.now());
            const remainMin = Math.floor(remainMs / 60_000);
            const hrs = Math.floor(remainMin / 60);
            const mins = remainMin % 60;
            return (
              <div key={dt.id} className="flex items-center justify-between rounded bg-app-surface px-3 py-2 text-xs">
                <div>
                  <span className="font-medium">{dt.label ?? dt.material}</span>
                  {dt.gridCell && <span className="ml-1.5 text-app-accent">[{dt.gridCell}]</span>}
                  <span className="ml-2 text-app-muted">HP: {dt.currentHp}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className={remainMin <= 15 ? 'font-bold text-rose-400' : 'text-emerald-400'}>
                    {remainMs === 0 ? 'Сгнило' : `${hrs}ч ${mins}м`}
                  </span>
                  <button
                    type="button"
                    onClick={() => deleteDecayMutation.mutate(dt.id)}
                    className="text-rose-400 hover:text-rose-300"
                  >
                    ✕
                  </button>
                </div>
              </div>
            );
          })}
          {(!decayQuery.data || decayQuery.data.length === 0) && (
            <p className="text-xs text-app-muted">
              {userServerId
                ? 'Активных таймеров гниения нет — добавьте базу выше.'
                : 'Активных таймеров гниения нет (требуется привязанный сервер).'}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
