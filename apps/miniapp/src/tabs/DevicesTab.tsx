import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { apiFetch } from '../api/client';

export interface SmartDeviceItem {
  id: string;
  entityId: string;
  deviceType: 'switch' | 'alarm' | 'storage_monitor';
  name: string;
  groupName: string | null;
  lastState: { value?: boolean };
}

interface AlarmRuleDto {
  deviceId: string;
  isEnabled: boolean;
  sendTgPush: boolean;
  escalateToCall: boolean;
  callDelaySec: number;
  cooldownSec: number;
}

function AlarmRuleToggle({ deviceId }: { deviceId: string }) {
  const queryClient = useQueryClient();
  const ruleQuery = useQuery<AlarmRuleDto>({
    queryKey: ['alarm-rule', deviceId],
    queryFn: async () => {
      const res = await apiFetch(`/api/v1/devices/${encodeURIComponent(deviceId)}/alarm-rule`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
  });

  const updateMutation = useMutation({
    mutationFn: async (escalateToCall: boolean) => {
      const res = await apiFetch(`/api/v1/devices/${encodeURIComponent(deviceId)}/alarm-rule`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ escalateToCall }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['alarm-rule', deviceId] }),
  });

  const callOn = Boolean(ruleQuery.data?.escalateToCall);

  return (
    <button
      type="button"
      disabled={updateMutation.isPending}
      onClick={() => updateMutation.mutate(!callOn)}
      className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
        callOn
          ? 'border-amber-500/40 bg-amber-500/20 text-amber-300'
          : 'border-white/10 bg-app-surface text-app-muted hover:text-app-text'
      }`}
      title="Автопрозвон в Telegram при срабатывании датчика"
    >
      {callOn ? '📞 Прозвон ВКЛ' : '📞 Прозвон ВЫКЛ'}
    </button>
  );
}

interface StorageUpkeepItem {
  deviceId: string;
  entityId: string;
  name: string;
  upkeep: {
    estimatedHoursLeft: number | null;
    source: 'burn_rate' | 'rustplus_expiry' | 'insufficient_data';
    sampleCount: number;
    resources: Array<{
      itemId: number;
      label: string;
      quantity: number;
      dailyRate24h: number | null;
      hoursLeft: number | null;
    }>;
  };
}

interface AutomationScenarioItem {
  id: string;
  name: string;
  triggerType: 'smart_alarm' | 'storage_low' | 'teammate_death';
  actionType: 'device_toggle' | 'group_toggle';
  targetDeviceId: string | null;
  targetGroupName: string | null;
  targetValue: boolean;
  isEnabled: boolean;
  cooldownSec: number;
}

interface DevicesTabProps {
  userServerId: string;
  devices: SmartDeviceItem[];
  onToggleDevice: (deviceId: string, value: boolean) => void;
}

export function DevicesTab({ userServerId, devices, onToggleDevice }: DevicesTabProps) {
  const queryClient = useQueryClient();
  const [inviteTarget, setInviteTarget] = useState('');
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const [scName, setScName] = useState('');
  const [scTrigger, setScTrigger] = useState<'smart_alarm' | 'storage_low' | 'teammate_death'>('smart_alarm');
  const [scAction, setScAction] = useState<'device_toggle' | 'group_toggle'>('device_toggle');
  const [scTargetDeviceId, setScTargetDeviceId] = useState('');
  const [scTargetGroupName, setScTargetGroupName] = useState('');
  const [scTargetValue, setScTargetValue] = useState(true);
  const groups = Array.from(new Set(devices.map((d) => d.groupName).filter((g): g is string => Boolean(g))));
  const switchDevices = devices.filter((d) => d.deviceType === 'switch');

  const storageQuery = useQuery<{ items: StorageUpkeepItem[] }>({
    queryKey: ['server-storage', userServerId],
    enabled: Boolean(userServerId),
    queryFn: async () => {
      const res = await apiFetch(`/api/v1/servers/${encodeURIComponent(userServerId)}/storage`);
      if (!res.ok) return { items: [] };
      return res.json();
    },
    refetchInterval: 30_000,
  });

  const scenariosQuery = useQuery<{ items: AutomationScenarioItem[] }>({
    queryKey: ['server-scenarios', userServerId],
    enabled: Boolean(userServerId),
    queryFn: async () => {
      const res = await apiFetch(`/api/v1/servers/${encodeURIComponent(userServerId)}/scenarios`);
      if (!res.ok) return { items: [] };
      return res.json();
    },
  });

  const createScenarioMutation = useMutation({
    mutationFn: async () => {
      const res = await apiFetch(`/api/v1/servers/${encodeURIComponent(userServerId)}/scenarios`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: scName.trim(),
          triggerType: scTrigger,
          actionType: scAction,
          ...(scAction === 'device_toggle' ? { targetDeviceId: scTargetDeviceId || switchDevices[0]?.id } : {}),
          ...(scAction === 'group_toggle' ? { targetGroupName: scTargetGroupName || groups[0] } : {}),
          targetValue: scTargetValue,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    },
    onSuccess: () => {
      setScName('');
      void queryClient.invalidateQueries({ queryKey: ['server-scenarios', userServerId] });
    },
  });

  const toggleScenarioMutation = useMutation({
    mutationFn: async ({ id, isEnabled }: { id: string; isEnabled: boolean }) => {
      await apiFetch(`/api/v1/scenarios/${encodeURIComponent(id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isEnabled }),
      });
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['server-scenarios', userServerId] }),
  });

  const deleteScenarioMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiFetch(`/api/v1/scenarios/${encodeURIComponent(id)}`, { method: 'DELETE' });
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['server-scenarios', userServerId] }),
  });

  const collabsQuery = useQuery<Array<{ userId: string; role: string; telegramId: string; username: string | null }>>({
    queryKey: ['server-collabs', userServerId],
    enabled: Boolean(userServerId),
    queryFn: async () => {
      const res = await apiFetch(`/api/v1/servers/${encodeURIComponent(userServerId)}/collaborators`);
      if (!res.ok) return [];
      return res.json();
    },
  });

  const inviteMutation = useMutation({
    mutationFn: async () => {
      const res = await apiFetch(`/api/v1/servers/${encodeURIComponent(userServerId)}/invite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target: inviteTarget.trim() }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) throw new Error(json.error?.message ?? `HTTP ${res.status}`);
      return json;
    },
    onSuccess: () => {
      setInviteTarget('');
      setShareFeedback('Доступ тиммейту открыт.');
      void queryClient.invalidateQueries({ queryKey: ['server-collabs', userServerId] });
    },
    onError: (err) => setShareFeedback(err instanceof Error ? err.message : String(err)),
  });

  const removeCollabMutation = useMutation({
    mutationFn: async (userId: string) => {
      await apiFetch(`/api/v1/servers/${encodeURIComponent(userServerId)}/collaborators/${encodeURIComponent(userId)}`, {
        method: 'DELETE',
      });
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['server-collabs', userServerId] }),
  });

  return (
    <section className="rc-panel rc-enter flex flex-col gap-3 p-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold">Умная электрика и датчики (Rust+)</h2>
          <p className="text-xs text-app-muted">Переключатели, группы и настройка автопрозвона Smart Alarm</p>
        </div>
      </div>

      {!userServerId ? (
        <p className="rounded-lg bg-app-bg p-3 text-xs text-app-muted">
          Сначала выберите или подключите сервер через ⚙️ в правом верхнем углу.
        </p>
      ) : !devices.length ? (
        <p className="rounded-lg bg-app-bg p-3 text-xs text-app-muted">
          Устройства появятся автоматически после привязки Smart Switch / Smart Alarm через Rust+ Pairing.
        </p>
      ) : (
        <div className="grid gap-2">
          {groups.map((group) => (
            <div
              key={group}
              className="flex items-center justify-between rounded-xl border border-app-accent/30 bg-app-bg px-3 py-2 text-xs"
            >
              <span className="font-semibold text-app-accent">Группа: {group}</span>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    void apiFetch('/api/v1/devices/group/toggle', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ userServerId, groupName: group, value: true }),
                    }).then(() => void queryClient.invalidateQueries({ queryKey: ['devices'] }));
                  }}
                  className="rounded-lg bg-emerald-600 px-2.5 py-1 font-medium text-white"
                >
                  Все ВКЛ
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void apiFetch('/api/v1/devices/group/toggle', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ userServerId, groupName: group, value: false }),
                    }).then(() => void queryClient.invalidateQueries({ queryKey: ['devices'] }));
                  }}
                  className="rounded-lg bg-zinc-700 px-2.5 py-1 font-medium text-zinc-200"
                >
                  Все ВЫКЛ
                </button>
              </div>
            </div>
          ))}
          {devices.map((dev) => {
            const isOn = Boolean(dev.lastState?.value);
            return (
              <div
                key={dev.id}
                className="flex items-center justify-between rounded-xl border border-white/5 bg-app-bg px-3.5 py-2.5 text-xs"
              >
                <div>
                  <div className="font-medium text-white">{dev.name}</div>
                  <div className="text-app-muted">
                    {dev.deviceType} {dev.groupName ? `• ${dev.groupName}` : ''} (ID: {dev.entityId})
                  </div>
                </div>
                {dev.deviceType === 'switch' && (
                  <button
                    type="button"
                    role="switch"
                    aria-checked={isOn}
                    onClick={() => onToggleDevice(dev.id, !isOn)}
                    className="rc-switch rc-card-interactive"
                    data-on={isOn ? 'true' : 'false'}
                    title={isOn ? 'Выключить' : 'Включить'}
                  >
                    <span className="rc-switch__knob" />
                  </button>
                )}
                {dev.deviceType === 'alarm' && <AlarmRuleToggle deviceId={dev.id} />}
              </div>
            );
          })}
        </div>
      )}

      {storageQuery.data?.items && storageQuery.data.items.length > 0 && (
        <div className="mt-2 border-t border-white/5 pt-3 text-xs">
          <div className="mb-2 font-semibold text-white">🗄️ Шкафы (Storage Monitor & расход 24ч)</div>
          <div className="grid grid-cols-1 gap-2">
            {storageQuery.data.items.map((st) => {
              const h = st.upkeep.estimatedHoursLeft;
              const badgeClass =
                h === null
                  ? 'bg-white/10 text-app-muted'
                  : h < 2
                    ? 'bg-red-500/20 text-red-400'
                    : h < 8
                      ? 'bg-amber-500/20 text-amber-300'
                      : 'bg-emerald-500/20 text-emerald-300';
              return (
                <div key={st.deviceId} className="rounded-xl border border-white/5 bg-app-bg p-3">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-white">{st.name}</span>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${badgeClass}`}>
                      {h !== null ? `~${h} ч` : `Сбор тиков (${st.upkeep.sampleCount})`}
                    </span>
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                    {st.upkeep.resources
                      .filter((r) => r.quantity > 0 || r.dailyRate24h !== null)
                      .map((r) => (
                        <div key={r.itemId} className="rounded-lg bg-app-surface px-2 py-1">
                          <div className="text-[11px] text-app-muted">{r.label}</div>
                          <div className="font-semibold text-white">{r.quantity.toLocaleString()}</div>
                          {r.dailyRate24h !== null && (
                            <div className="text-[10px] text-amber-300">24ч: -{r.dailyRate24h.toLocaleString()}</div>
                          )}
                        </div>
                      ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {userServerId && (
        <div className="mt-2 border-t border-white/5 pt-3 text-xs">
          <div className="mb-2 font-semibold text-white">⚡ Сценарии автоматизации (IF → THEN)</div>
          <form
            className="grid grid-cols-1 gap-2 rounded-xl border border-white/5 bg-app-bg p-3 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (scName.trim()) createScenarioMutation.mutate();
            }}
          >
            <input
              value={scName}
              onChange={(e) => setScName(e.target.value)}
              placeholder="Название (напр. Турели при рейде)"
              className="rounded-lg border border-white/10 bg-app-surface px-2.5 py-1.5 text-xs text-app-text outline-none"
            />
            <select
              value={scTrigger}
              onChange={(e) => setScTrigger(e.target.value as typeof scTrigger)}
              className="rounded-lg border border-white/10 bg-app-surface px-2.5 py-1.5 text-xs text-app-text"
            >
              <option value="smart_alarm">Если: Сработала Smart Alarm</option>
              <option value="storage_low">Если: В шкафу &lt; 2ч ресурсов</option>
              <option value="teammate_death">Если: Смерть тиммейта</option>
            </select>
            <select
              value={scAction}
              onChange={(e) => setScAction(e.target.value as typeof scAction)}
              className="rounded-lg border border-white/10 bg-app-surface px-2.5 py-1.5 text-xs text-app-text"
            >
              <option value="device_toggle">То: Переключить устройство</option>
              <option value="group_toggle">То: Переключить группу</option>
            </select>
            {scAction === 'device_toggle' ? (
              <select
                value={scTargetDeviceId || switchDevices[0]?.id || ''}
                onChange={(e) => setScTargetDeviceId(e.target.value)}
                className="rounded-lg border border-white/10 bg-app-surface px-2.5 py-1.5 text-xs text-app-text"
              >
                {switchDevices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            ) : (
              <select
                value={scTargetGroupName || groups[0] || ''}
                onChange={(e) => setScTargetGroupName(e.target.value)}
                className="rounded-lg border border-white/10 bg-app-surface px-2.5 py-1.5 text-xs text-app-text"
              >
                {groups.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            )}
            <div className="flex items-center gap-2 sm:col-span-2">
              <button
                type="button"
                onClick={() => setScTargetValue((v) => !v)}
                className={`rounded-lg px-3 py-1.5 font-semibold ${
                  scTargetValue ? 'bg-emerald-500/20 text-emerald-300' : 'bg-red-500/20 text-red-300'
                }`}
              >
                Действие: {scTargetValue ? 'ВКЛЮЧИТЬ (ON)' : 'ВЫКЛЮЧИТЬ (OFF)'}
              </button>
              <button
                type="submit"
                disabled={createScenarioMutation.isPending || !scName.trim()}
                className="ml-auto rounded-lg bg-app-accent px-3 py-1.5 font-semibold text-white disabled:opacity-50"
              >
                + Создать сценарий
              </button>
            </div>
          </form>

          {scenariosQuery.data?.items && scenariosQuery.data.items.length > 0 && (
            <div className="mt-2 flex flex-col gap-1.5">
              {scenariosQuery.data.items.map((sc) => (
                <div key={sc.id} className="flex items-center justify-between rounded-lg bg-app-bg px-3 py-2">
                  <div>
                    <div className="font-medium text-white">{sc.name}</div>
                    <div className="text-[11px] text-app-muted">
                      {sc.triggerType} → {sc.actionType} ({sc.targetValue ? 'ON' : 'OFF'})
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => toggleScenarioMutation.mutate({ id: sc.id, isEnabled: !sc.isEnabled })}
                      className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                        sc.isEnabled ? 'bg-emerald-500/20 text-emerald-300' : 'bg-zinc-700 text-zinc-300'
                      }`}
                    >
                      {sc.isEnabled ? 'ВКЛ' : 'ВЫКЛ'}
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteScenarioMutation.mutate(sc.id)}
                      className="text-red-400 hover:underline"
                    >
                      Удалить
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {userServerId && (
        <div className="mt-2 border-t border-white/5 pt-3 text-xs">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="font-semibold text-white">🤝 Совместный доступ к базе</span>
            {shareFeedback && <span className="text-app-accent">{shareFeedback}</span>}
          </div>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (inviteTarget.trim()) inviteMutation.mutate();
            }}
          >
            <input
              value={inviteTarget}
              onChange={(e) => setInviteTarget(e.target.value)}
              placeholder="@username или Telegram ID тиммейта"
              className="flex-1 rounded-lg border border-white/10 bg-app-bg px-3 py-1.5 text-xs text-app-text outline-none focus:border-app-accent"
            />
            <button
              type="submit"
              disabled={inviteMutation.isPending}
              className="rounded-lg bg-app-accent px-3 py-1.5 font-semibold text-white"
            >
              Пригласить
            </button>
          </form>
          {collabsQuery.data && collabsQuery.data.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {collabsQuery.data.map((c) => (
                <span
                  key={c.userId}
                  className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-app-bg px-2.5 py-1 text-[11px]"
                >
                  <span>{c.username ? `@${c.username}` : c.telegramId}</span>
                  <button
                    type="button"
                    onClick={() => removeCollabMutation.mutate(c.userId)}
                    className="text-slate-400 hover:text-rose-400"
                  >
                    ✕
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
