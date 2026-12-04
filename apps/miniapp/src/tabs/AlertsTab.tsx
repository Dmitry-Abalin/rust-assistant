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

type VendingCategory = 'all' | 'raid' | 'teas' | 'pies' | 'gear' | 'resources' | 'bp';

interface VendingPresetItem {
  label: string;
  itemId: string;
  category: Exclude<VendingCategory, 'all'>;
  iconFile: string;
  bpPopular?: boolean;
  aliases?: string;
}

const VENDING_CATEGORIES: Array<{ id: VendingCategory; label: string }> = [
  { id: 'all', label: 'Все' },
  { id: 'bp', label: 'Чертежи / Фрагменты' },
  { id: 'raid', label: 'Рейд' },
  { id: 'teas', label: 'Чаи' },
  { id: 'pies', label: 'Пироги' },
  { id: 'gear', label: 'Оружие / Карты' },
  { id: 'resources', label: 'Ресурсы' },
];

const VENDING_ITEM_PRESETS: VendingPresetItem[] = [
  // Фрагменты чертежей (изучения по верстакам)
  { label: 'Basic BP Frag', itemId: '-143481979', category: 'bp', iconFile: 'basicblueprintfragment.png', bpPopular: true, aliases: 'фрагмент чертежа верстак 2 basic blueprint fragment' },
  { label: 'Adv BP Frag', itemId: '-1896395719', category: 'bp', iconFile: 'advancedblueprintfragment.png', bpPopular: true, aliases: 'продвинутый фрагмент книга верстак 3 advanced blueprint book' },
  // Рейд
  { label: 'C4', itemId: '1248356124', category: 'raid', iconFile: 'explosive.timed.png', bpPopular: true, aliases: 'с4 взрывчатка c4' },
  { label: 'Rocket', itemId: '-742865266', category: 'raid', iconFile: 'ammo.rocket.basic.png', bpPopular: true, aliases: 'ракета rocket' },
  { label: 'HV Rocket', itemId: '-1841918730', category: 'raid', iconFile: 'ammo.rocket.hv.png', bpPopular: true, aliases: 'скоростная ракета hv' },
  // Чаи на фарм
  { label: 'Pure Ore Tea', itemId: '1729374708', category: 'teas', iconFile: 'oretea.pure.png', aliases: 'чай руда фарм pure ore tea' },
  { label: 'Pure Wood Tea', itemId: '-557539629', category: 'teas', iconFile: 'woodtea.pure.png', aliases: 'чай дерево фарм pure wood tea' },
  { label: 'Pure Scrap Tea', itemId: '2024467711', category: 'teas', iconFile: 'scraptea.pure.png', aliases: 'чай скрап бочки pure scrap tea' },
  // Пироги
  { label: 'Bear Pie', itemId: '2039177180', category: 'pies', iconFile: 'pie.bear.png', aliases: 'медвежий пирог руда bear pie' },
  { label: 'Pork Pie', itemId: '1467878256', category: 'pies', iconFile: 'pie.pork.png', aliases: 'свиной пирог скрап pork pie' },
  { label: 'Apple Pie', itemId: '4384538', category: 'pies', iconFile: 'pie.apple.png', aliases: 'яблочный пирог дерево apple pie' },
  { label: 'Pumpkin Pie', itemId: '-1488408786', category: 'pies', iconFile: 'pie.pumpkin.png', aliases: 'тыквенный пирог pumpkin pie' },
  // Оружие, броня, карты и база
  { label: 'Blue Keycard', itemId: '-484206264', category: 'gear', iconFile: 'keycard_blue.png', aliases: 'синяя карта blue keycard' },
  { label: 'Red Keycard', itemId: '-1880870149', category: 'gear', iconFile: 'keycard_red.png', aliases: 'красная карта red keycard' },
  { label: 'AK-47', itemId: '1545779598', category: 'gear', iconFile: 'rifle.ak.png', bpPopular: true, aliases: 'ак калаш assault rifle' },
  { label: 'LR-300', itemId: '-1812555177', category: 'gear', iconFile: 'rifle.lr300.png', aliases: 'лр lr300' },
  { label: 'MP5A4', itemId: '1318558775', category: 'gear', iconFile: 'smg.mp5.png', bpPopular: true, aliases: 'мп5 mp5' },
  { label: 'Thompson', itemId: '-1758372725', category: 'gear', iconFile: 'smg.thompson.png', bpPopular: true, aliases: 'томпсон томмик thompson' },
  { label: 'SAR', itemId: '-904863145', category: 'gear', iconFile: 'rifle.semiauto.png', bpPopular: true, aliases: 'берданка полуавтомат sar semiauto' },
  { label: 'Bolt Action', itemId: '1588298435', category: 'gear', iconFile: 'rifle.bolt.png', bpPopular: true, aliases: 'болт снайперка bolt' },
  { label: 'L96 Rifle', itemId: '-778367295', category: 'gear', iconFile: 'rifle.l96.png', aliases: 'л96 снайперка l96' },
  { label: 'M39 Rifle', itemId: '28201841', category: 'gear', iconFile: 'rifle.m39.png', aliases: 'м39 m39' },
  { label: 'M249', itemId: '-2069578888', category: 'gear', iconFile: 'lmg.m249.png', aliases: 'пулемет m249' },
  { label: 'Facemask', itemId: '-194953424', category: 'gear', iconFile: 'metal.facemask.png', bpPopular: true, aliases: 'маска мвк facemask' },
  { label: 'Chest Plate', itemId: '1110385766', category: 'gear', iconFile: 'metal.plate.torso.png', bpPopular: true, aliases: 'нагрудник мвк chestplate' },
  { label: 'Auto Turret', itemId: '-2139580305', category: 'gear', iconFile: 'autoturret.png', bpPopular: true, aliases: 'турель autoturret' },
  { label: 'Jackhammer', itemId: '1488979457', category: 'gear', iconFile: 'jackhammer.png', aliases: 'отбойник бур jackhammer' },
  { label: 'Armored Door', itemId: '-139037392', category: 'gear', iconFile: 'door.hinged.toptier.png', bpPopular: true, aliases: 'мвк дверь armored door' },
  // Ресурсы
  { label: 'Sulfur', itemId: '-1581843485', category: 'resources', iconFile: 'sulfur.png', aliases: 'сера sulfur' },
  { label: 'Sulfur Ore', itemId: '-1779183908', category: 'resources', iconFile: 'sulfur.png', aliases: 'серная руда sulfur ore' },
  { label: 'HQM', itemId: '317398316', category: 'resources', iconFile: 'metal.refined.png', aliases: 'мвк hqm' },
  { label: 'Low Grade', itemId: '-946369541', category: 'resources', iconFile: 'lowgradefuel.png', aliases: 'тнк топливо low grade' },
  { label: 'Cloth', itemId: '-858312878', category: 'resources', iconFile: 'cloth.png', aliases: 'ткань cloth' },
];

const CURRENCY_PRESETS = [
  { label: 'Любая валюта', itemId: '' },
  { label: 'Scrap (-932201673)', itemId: '-932201673' },
  { label: 'Sulfur (-1581843485)', itemId: '-1581843485' },
  { label: 'HQM (317398316)', itemId: '317398316' },
  { label: 'Metal Frags (69511070)', itemId: '69511070' },
];

function VendingItemBadge({
  item,
  isBp,
}: {
  item: Pick<VendingPresetItem, 'iconFile' | 'label' | 'category'>;
  isBp?: boolean;
}) {
  const showBpBase = Boolean(isBp && item.category !== 'bp');
  return (
    <span
      className={`relative flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg border ${
        showBpBase ? 'border-sky-400/50 bg-sky-950/80' : 'border-white/10 bg-app-surface'
      }`}
    >
      {showBpBase && (
        <img
          src={`${import.meta.env.BASE_URL}icons/blueprintbase.png`}
          alt=""
          className="absolute inset-0 h-full w-full object-cover opacity-90"
          loading="lazy"
        />
      )}
      <img
        src={`${import.meta.env.BASE_URL}icons/${item.iconFile}`}
        alt={item.label}
        className={`relative z-10 object-contain ${showBpBase ? 'h-5 w-5 drop-shadow' : 'h-6 w-6'}`}
        loading="lazy"
      />
      {showBpBase && (
        <span className="absolute right-0 bottom-0 z-20 rounded-tl bg-sky-500 px-1 text-[8px] font-bold leading-tight text-white">
          BP
        </span>
      )}
    </span>
  );
}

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
  const [vCategory, setVCategory] = useState<VendingCategory>('all');
  const [vSearch, setVSearch] = useState('');
  const [vItemId, setVItemId] = useState('');
  const [vItemName, setVItemName] = useState('');
  const [vCurrencyId, setVCurrencyId] = useState('-932201673');
  const [vMaxPrice, setVMaxPrice] = useState('');
  const [vMinStock, setVMinStock] = useState('1');

  const filteredPresets = VENDING_ITEM_PRESETS.filter((item) => {
    if (vCategory === 'bp' && !item.bpPopular) return false;
    if (vCategory !== 'all' && vCategory !== 'bp' && item.category !== vCategory) return false;
    const q = vSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      item.label.toLowerCase().includes(q) ||
      item.itemId.includes(q) ||
      (item.aliases?.toLowerCase().includes(q) ?? false)
    );
  });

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
          className="mt-2 flex flex-col gap-2.5 rounded-xl border border-white/5 bg-app-bg p-3 text-xs"
          onSubmit={(e) => {
            e.preventDefault();
            createVendingMutation.mutate();
          }}
        >
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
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
            <input
              value={vSearch}
              onChange={(e) => setVSearch(e.target.value)}
              placeholder="Поиск предмета (чай, пирог, ак, с4)..."
              className="rounded-lg border border-white/10 bg-app-surface px-2.5 py-1.5 text-app-text outline-none focus:border-app-accent"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {VENDING_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setVCategory(cat.id)}
                className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                  vCategory === cat.id
                    ? 'border-app-accent/60 bg-app-accent/20 text-app-accent'
                    : 'border-white/10 bg-app-surface text-app-muted hover:text-app-text'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="grid max-h-48 grid-cols-3 gap-1.5 overflow-y-auto pr-0.5 sm:grid-cols-4">
            <button
              type="button"
              onClick={() => setVItemId('')}
              className={`flex flex-col items-center gap-1 rounded-lg border p-1.5 text-center transition ${
                vItemId === ''
                  ? 'border-app-accent bg-app-accent/15 text-white'
                  : 'border-white/10 bg-app-surface/70 text-app-muted hover:border-white/25'
              }`}
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-app-surface text-sm">
                🔎
              </span>
              <span className="line-clamp-1 w-full text-[10px]">Любой</span>
            </button>
            {filteredPresets.map((item) => {
              const selected = vItemId === item.itemId;
              const isBpView = vCategory === 'bp';
              return (
                <button
                  key={item.itemId}
                  type="button"
                  onClick={() => {
                    setVItemId(item.itemId);
                    if (!vItemName) setVItemName(isBpView ? `${item.label} (BP)` : item.label);
                  }}
                  className={`flex flex-col items-center gap-1 rounded-lg border p-1.5 text-center transition ${
                    selected
                      ? 'border-app-accent bg-app-accent/15 text-white'
                      : 'border-white/10 bg-app-surface/70 text-app-text hover:border-white/25'
                  }`}
                >
                  <VendingItemBadge item={item} isBp={isBpView} />
                  <span className="line-clamp-1 w-full text-[10px] font-medium">{item.label}</span>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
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
          </div>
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
