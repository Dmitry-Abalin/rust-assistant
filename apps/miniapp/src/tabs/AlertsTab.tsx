import type { AlertPreferences, AlertToggles } from '@rust-saas/shared-types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { apiFetch } from '../api/client';

interface AlertLogItem {
  id: string;
  alertType: string;
  payload: { title?: string; body?: string; source?: string };
  ackAt: string | null;
  createdAt: string;
}

interface VendingAlertItem {
  id: string;
  serverId: string;
  serverName: string;
  itemId: number | null;
  itemName: string | null;
  maxPrice: number | null;
  currencyItemId: number | null;
  minStock: number;
  isEnabled: boolean;
  notifyTg: boolean;
}

const VENDING_ITEM_PRESETS = [
  { label: 'Любой товар (по названию)', itemId: '' },
  { label: 'AK-47 (1545779598)', itemId: '1545779598' },
  { label: 'C4 (1248356124)', itemId: '1248356124' },
  { label: 'Rocket (-742865266)', itemId: '-742865266' },
  { label: 'Sulfur (-1581843485)', itemId: '-1581843485' },
  { label: 'Scrap (-932201673)', itemId: '-932201673' },
  { label: 'HQM (317398316)', itemId: '317398316' },
  { label: 'Jackhammer (1488979457)', itemId: '1488979457' },
  { label: 'Garage Door (-148229307)', itemId: '-148229307' },
];

const CURRENCY_PRESETS = [
  { label: 'Любая валюта', itemId: '' },
  { label: 'Scrap (-932201673)', itemId: '-932201673' },
  { label: 'Sulfur (-1581843485)', itemId: '-1581843485' },
  { label: 'HQM (317398316)', itemId: '317398316' },
  { label: 'Metal Frags (69511070)', itemId: '69511070' },
];

interface AlertsTabProps {
  telegramId: string;
  alertsData: AlertPreferences | undefined;
  toggleMeta: Array<{ key: keyof AlertToggles; label: string }>;
  onToggle: (key: keyof AlertToggles, value: boolean) => void;
  servers?: Array<{ serverId: string; name: string }>;
  selectedServerId?: string;
}

export function AlertsTab({
  telegramId,
  alertsData,
  toggleMeta,
  onToggle,
  servers = [],
  selectedServerId = '',
}: AlertsTabProps) {
  const queryClient = useQueryClient();
  const [vServerId, setVServerId] = useState(selectedServerId);
  const [vItemId, setVItemId] = useState('');
  const [vItemName, setVItemName] = useState('');
  const [vCurrencyId, setVCurrencyId] = useState('-932201673');
  const [vMaxPrice, setVMaxPrice] = useState('');
  const [vMinStock, setVMinStock] = useState('1');

  const vendingQuery = useQuery<{ items: VendingAlertItem[] }>({
    queryKey: ['vending-alerts', telegramId],
    queryFn: async () => {
      const res = await apiFetch(`/api/v1/vending-alerts?telegramId=${encodeURIComponent(telegramId)}`);
      if (!res.ok) return { items: [] };
      return res.json();
    },
  });

  const createVendingMutation = useMutation({
    mutationFn: async () => {
      const targetServerId = vServerId || selectedServerId || servers[0]?.serverId;
      if (!targetServerId) throw new Error('Выберите сервер');
      const res = await apiFetch('/api/v1/vending-alerts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          telegramId,
          serverId: targetServerId,
          ...(vItemId.trim() ? { itemId: Number(vItemId) } : {}),
          ...(vItemName.trim() ? { itemName: vItemName.trim() } : {}),
          ...(vCurrencyId.trim() ? { currencyItemId: Number(vCurrencyId) } : {}),
          ...(vMaxPrice.trim() ? { maxPrice: Number(vMaxPrice) } : {}),
          minStock: Math.max(1, Number(vMinStock) || 1),
          notifyTg: true,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    },
    onSuccess: () => {
      setVItemName('');
      setVMaxPrice('');
      void queryClient.invalidateQueries({ queryKey: ['vending-alerts', telegramId] });
    },
  });

  const toggleVendingMutation = useMutation({
    mutationFn: async ({ id, isEnabled }: { id: string; isEnabled: boolean }) => {
      await apiFetch(`/api/v1/vending-alerts/${encodeURIComponent(id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isEnabled }),
      });
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['vending-alerts', telegramId] }),
  });

  const deleteVendingMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiFetch(`/api/v1/vending-alerts/${encodeURIComponent(id)}`, { method: 'DELETE' });
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['vending-alerts', telegramId] }),
  });

  const logsQuery = useQuery<AlertLogItem[]>({
    queryKey: ['alert-logs', telegramId],
    queryFn: async () => {
      const res = await apiFetch(`/api/v1/alerts/logs?telegramId=${encodeURIComponent(telegramId)}&limit=20`);
      if (!res.ok) return [];
      return res.json();
    },
    refetchInterval: 15_000,
  });

  const ackMutation = useMutation({
    mutationFn: async (alertId: string) => {
      const res = await apiFetch(`/api/v1/alerts/${encodeURIComponent(alertId)}/ack`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ telegramId }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['alert-logs', telegramId] }),
  });

  return (
    <section className="rc-panel rc-enter flex flex-col gap-4 p-4">
      <div>
        <h2 className="text-sm font-semibold">Переключатели уведомлений</h2>
        <p className="text-xs text-app-muted">Синхронизировано с ботом (/alerts) и PostgreSQL/Redis.</p>
        <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {toggleMeta.map((item) => {
            const enabled = alertsData?.toggles[item.key] ?? true;
            return (
              <button
                key={item.key}
                type="button"
                role="switch"
                aria-checked={enabled}
                onClick={() => onToggle(item.key, !enabled)}
                className="rc-card-interactive flex items-center justify-between rounded-xl border border-white/10 bg-app-bg px-3.5 py-2.5 text-xs hover:border-white/20"
              >
                <span className="font-medium text-app-text">{item.label}</span>
                <span className="rc-switch" data-on={enabled ? 'true' : 'false'}>
                  <span className="rc-switch__knob" />
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="border-t border-white/5 pt-3">
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-sm font-semibold">Журнал тревог</h3>
          <span className="text-[11px] text-app-muted">Последние 20 событий</span>
        </div>
        {!logsQuery.data?.length ? (
          <p className="rounded-lg bg-app-bg p-3 text-xs text-app-muted">Тревог пока не зафиксировано.</p>
        ) : (
          <div className="space-y-1.5">
            {logsQuery.data.map((log) => (
              <div
                key={log.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-white/5 bg-app-bg px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="truncate font-medium text-white">
                    🚨 {log.payload?.title ?? log.alertType}
                  </div>
                  <div className="text-[10px] text-app-muted">
                    {new Date(log.createdAt).toLocaleString('ru-RU')}
                    {log.payload?.source ? ` · ${log.payload.source}` : ''}
                  </div>
                </div>
                {log.ackAt ? (
                  <span className="shrink-0 rounded-full bg-emerald-500/15 px-2.5 py-1 text-[11px] font-medium text-emerald-300">
                    ✓ Принято
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={ackMutation.isPending}
                    onClick={() => ackMutation.mutate(log.id)}
                    className="shrink-0 rounded-lg bg-app-accent px-2.5 py-1 text-[11px] font-semibold text-white hover:opacity-90"
                  >
                    Принять (ACK)
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="border-t border-white/10 pt-3">
        <h2 className="text-sm font-semibold">🛒 Мониторинг магазинов (Vending Monitor)</h2>
        <p className="text-xs text-app-muted">
          Кастомные фильтры: выберите предмет/название, валюту и максимальную цену — бот пришлёт пуш, как только товар появится в автомате.
        </p>

        <form
          className="mt-2 grid grid-cols-1 gap-2 rounded-xl border border-white/5 bg-app-bg p-3 text-xs sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            createVendingMutation.mutate();
          }}
        >
          {servers.length > 0 && (
            <select
              value={vServerId || selectedServerId || servers[0]?.serverId || ''}
              onChange={(e) => setVServerId(e.target.value)}
              className="rounded-lg border border-white/10 bg-app-surface px-2.5 py-1.5 text-app-text"
            >
              {servers.map((s) => (
                <option key={s.serverId} value={s.serverId}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
          <select
            value={vItemId}
            onChange={(e) => setVItemId(e.target.value)}
            className="rounded-lg border border-white/10 bg-app-surface px-2.5 py-1.5 text-app-text"
          >
            {VENDING_ITEM_PRESETS.map((p) => (
              <option key={p.label} value={p.itemId}>
                {p.label}
              </option>
            ))}
          </select>
          <input
            value={vItemName}
            onChange={(e) => setVItemName(e.target.value)}
            placeholder="Название / фильтр магазина (опц.)"
            className="rounded-lg border border-white/10 bg-app-surface px-2.5 py-1.5 text-app-text outline-none"
          />
          <select
            value={vCurrencyId}
            onChange={(e) => setVCurrencyId(e.target.value)}
            className="rounded-lg border border-white/10 bg-app-surface px-2.5 py-1.5 text-app-text"
          >
            {CURRENCY_PRESETS.map((c) => (
              <option key={c.label} value={c.itemId}>
                {c.label}
              </option>
            ))}
          </select>
          <div className="flex gap-2">
            <input
              type="number"
              min={0}
              value={vMaxPrice}
              onChange={(e) => setVMaxPrice(e.target.value)}
              placeholder="Макс. цена"
              className="w-1/2 rounded-lg border border-white/10 bg-app-surface px-2.5 py-1.5 text-app-text outline-none"
            />
            <input
              type="number"
              min={1}
              value={vMinStock}
              onChange={(e) => setVMinStock(e.target.value)}
              placeholder="Мин. остаток"
              className="w-1/2 rounded-lg border border-white/10 bg-app-surface px-2.5 py-1.5 text-app-text outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={createVendingMutation.isPending || (!servers.length && !selectedServerId)}
            className="rounded-lg bg-app-accent px-3 py-1.5 font-semibold text-white disabled:opacity-50"
          >
            + Добавить фильтр
          </button>
        </form>

        {vendingQuery.data?.items && vendingQuery.data.items.length > 0 && (
          <div className="mt-2 flex flex-col gap-1.5 text-xs">
            {vendingQuery.data.items.map((va) => (
              <div key={va.id} className="flex items-center justify-between rounded-xl border border-white/5 bg-app-bg px-3 py-2">
                <div>
                  <div className="font-medium text-white">
                    {va.itemName || (va.itemId ? `Item #${va.itemId}` : 'Любой товар')} · {va.serverName}
                  </div>
                  <div className="text-[11px] text-app-muted">
                    {va.maxPrice !== null ? `до ${va.maxPrice}` : 'любая цена'} · мин. {va.minStock} шт.
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => toggleVendingMutation.mutate({ id: va.id, isEnabled: !va.isEnabled })}
                    className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                      va.isEnabled ? 'bg-emerald-500/20 text-emerald-300' : 'bg-zinc-700 text-zinc-300'
                    }`}
                  >
                    {va.isEnabled ? 'ВКЛ' : 'ВЫКЛ'}
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteVendingMutation.mutate(va.id)}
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
    </section>
  );
}
