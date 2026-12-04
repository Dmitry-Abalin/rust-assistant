import { randomInt } from 'node:crypto';
import { autoRetry } from '@grammyjs/auto-retry';
import {
  AlertPreferencesSchema,
  CCTV_CAMERAS,
  FanoutEventSchema,
  OsintDossierSchema,
  PubSubChannels,
  RedisKeys,
  type AlertPreferences,
  type AlertToggles,
  type OsintDossier,
} from '@rust-saas/shared-types';
import { Bot, InlineKeyboard } from 'grammy';
import { Redis } from 'ioredis';
import pino from 'pino';
import { SocksProxyAgent } from 'socks-proxy-agent';
import { botEnv } from './env.js';

const logger = pino({
  level: botEnv.NODE_ENV === 'production' ? 'info' : 'debug',
  redact: ['*.token', 'TELEGRAM_BOT_TOKEN'],
});

const redis = new Redis(botEnv.REDIS_URL, { maxRetriesPerRequest: null });
const redisSub = new Redis(botEnv.REDIS_URL, { maxRetriesPerRequest: null });
const proxyAgent = botEnv.TELEGRAM_PROXY_URL
  ? new SocksProxyAgent(botEnv.TELEGRAM_PROXY_URL)
  : undefined;

const bot = new Bot(botEnv.TELEGRAM_BOT_TOKEN, {
  ...(proxyAgent ? { client: { baseFetchConfig: { agent: proxyAgent } } } : {}),
});
bot.api.config.use(autoRetry());

const ALERT_LABELS: Array<{ key: keyof AlertToggles; label: string }> = [
  { key: 'smart_alarm', label: '🚨 Smart Alarm (Рейд)' },
  { key: 'cargo', label: '🚢 Cargo Ship' },
  { key: 'heli', label: '🚁 Patrol Heli' },
  { key: 'chinook', label: '📦 Chinook / Crate' },
  { key: 'oil_rig', label: '🛢 Oil Rig' },
  { key: 'vending', label: '🏪 Магазины (Vending)' },
  { key: 'afk', label: '💤 АФК тиммейтов' },
  { key: 'teammate_death', label: '💀 Смерть тиммейта' },
  { key: 'clan_online', label: '👥 Онлайн клана' },
  { key: 'decay_soon', label: '⏳ Скорое гниение' },
];

function buildAlertsKeyboard(prefs: AlertPreferences): InlineKeyboard {
  const kb = new InlineKeyboard();
  ALERT_LABELS.forEach((item, idx) => {
    const enabled = prefs.toggles[item.key];
    kb.text(`${enabled ? '✅' : '❌'} ${item.label}`, `alert_toggle:${item.key}`);
    if (idx % 2 === 1) kb.row();
  });
  return kb;
}

async function fetchAlertPrefs(telegramId: string): Promise<AlertPreferences> {
  const res = await fetch(`${botEnv.API_BASE_URL}/alerts/preferences?telegramId=${encodeURIComponent(telegramId)}`, {
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return AlertPreferencesSchema.parse(await res.json());
}

async function updateAlertToggle(telegramId: string, key: keyof AlertToggles, value: boolean): Promise<AlertPreferences> {
  const res = await fetch(`${botEnv.API_BASE_URL}/alerts/preferences`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ telegramId, toggles: { [key]: value } }),
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return AlertPreferencesSchema.parse(await res.json());
}

function formatDossier(d: OsintDossier): string {
  const status = d.isOnline ? `🟢 В сети (${d.currentServerName ?? 'сервер скрыт'})` : '⚫ Оффлайн';
  const hours = d.estimatedHours !== null ? `${d.estimatedHours} ч` : 'скрыты';
  return [
    `🔍 <b>Досье: ${d.personaName}</b>`,
    `🆔 SteamID64: <code>${d.steamId64}</code>`,
    `📡 Статус: ${status}`,
    `⏱ Часы (оценка): ${hours}`,
    `🛡 Баны: VAC ${d.vacBans} | Game ${d.gameBans}`,
    `📦 Источник: <i>${d.source}</i>`,
  ].join('\n');
}

async function fetchOsint(query: string): Promise<OsintDossier> {
  const url = `${botEnv.API_BASE_URL}/osint/lookup?q=${encodeURIComponent(query)}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
  if (!res.ok) {
    const errBody = await res.text();
    throw new Error(`API ${res.status}: ${errBody}`);
  }
  const json: unknown = await res.json();
  return OsintDossierSchema.parse(json);
}

async function getUserLang(tgId: string): Promise<'ru' | 'en'> {
  const val = await redis.get(`bot:lang:${tgId}`).catch(() => null);
  return val === 'en' ? 'en' : 'ru';
}

bot.command('lang', async (ctx) => {
  const kb = new InlineKeyboard()
    .text('🇷🇺 Русский', 'set_lang:ru')
    .text('🇬🇧 English', 'set_lang:en');
  await ctx.reply('🌐 Выберите язык / Choose language:', { reply_markup: kb });
});

bot.callbackQuery(/^set_lang:(ru|en)$/, async (ctx) => {
  const lang = ctx.match[1] as 'ru' | 'en';
  const tgId = ctx.from?.id ? String(ctx.from.id) : null;
  if (tgId) {
    await redis.set(`bot:lang:${tgId}`, lang, 'EX', 86400 * 365).catch(() => undefined);
  }
  await ctx.answerCallbackQuery({ text: lang === 'ru' ? 'Язык: Русский' : 'Language: English' });
  await ctx.editMessageText(lang === 'ru' ? '✅ Язык бота переключён на <b>Русский</b>.' : '✅ Bot language switched to <b>English</b>.', {
    parse_mode: 'HTML',
  });
});

bot.command('start', async (ctx) => {
  const tgId = ctx.from?.id ? String(ctx.from.id) : '';
  const lang = tgId ? await getUserLang(tgId) : 'ru';
  const kb = new InlineKeyboard();
  if (botEnv.MINIAPP_URL.startsWith('https://')) {
    kb.webApp(lang === 'ru' ? '🗺 Открыть Mini App' : '🗺 Open Mini App', botEnv.MINIAPP_URL).row();
  }
  kb.text(lang === 'ru' ? '🔔 Настройки уведомлений' : '🔔 Notification Settings', 'open_alerts')
    .text('🌐 RU / EN', lang === 'ru' ? 'set_lang:en' : 'set_lang:ru');

  const miniappNote = botEnv.MINIAPP_URL.startsWith('https://')
    ? ''
    : `\n\n🌐 ${lang === 'ru' ? 'Локальный Mini App' : 'Local Mini App'}: <code>${botEnv.MINIAPP_URL}</code>`;

  await ctx.reply(
    (lang === 'ru'
      ? [
          '👋 <b>Rust Companion SaaS</b> готов к работе.',
          '',
          'Доступные команды:',
          '• <code>/rustplus</code> — привязка Rust+ (серверы и умная электрика)',
          '• <code>/lookup &lt;SteamID64 | ссылка | ник&gt;</code> — OSINT-пробив игрока',
          '• <code>/alerts</code> — включить/отключить любые типы уведомлений',
          '• <code>/pair_pc</code> — 6-значный код сопряжения ПК/веб-клиента',
          '• <code>/steam</code> — ссылка для привязки Steam OpenID',
          '• <code>/lang</code> — сменить язык (RU / EN)',
          '• <code>/help</code> — справка по командам',
          miniappNote,
        ]
      : [
          '👋 <b>Rust Companion SaaS</b> is ready.',
          '',
          'Available commands:',
          '• <code>/rustplus</code> — link Rust+ (servers & smart electricity)',
          '• <code>/lookup &lt;SteamID64 | link | nick&gt;</code> — player OSINT dossier',
          '• <code>/alerts</code> — toggle alert channels',
          '• <code>/pair_pc</code> — 6-digit pairing code for PC / Web login',
          '• <code>/steam</code> — Steam OpenID link URL',
          '• <code>/lang</code> — switch language (RU / EN)',
          '• <code>/help</code> — command list',
          miniappNote,
        ]
    ).join('\n'),
    { parse_mode: 'HTML', reply_markup: kb },
  );
});

bot.command('rustplus', async (ctx) => {
  const tgId = ctx.from?.id ? String(ctx.from.id) : null;
  if (!tgId) return;

  try {
    const res = await fetch(`${botEnv.API_BASE_URL}/rustplus/status?telegramId=${encodeURIComponent(tgId)}`, {
      signal: AbortSignal.timeout(4000),
    });
    const status = (await res.json()) as { linked: boolean; isListenerActive: boolean; serversCount: number };

    const kb = new InlineKeyboard()
      .url('🔗 Войти в Rust+ (Facepunch)', 'https://companion-rust.facepunch.com/login')
      .row()
      .text('🔑 Вставить токен / JSON', 'rp_await_token');
    if (status.linked) {
      kb.text('🗑 Отключить Rust+', 'rp_unlink');
    }

    await ctx.reply(
      [
        '🎮 <b>Привязка Rust+</b>',
        `Статус слушателя: ${status.isListenerActive ? '🟢 Активен' : '⚫ Не подключён'}`,
        `Привязанных серверов: <b>${status.serversCount}</b>`,
        '',
        '<b>Как подключить за 2 шага:</b>',
        '1. Откройте ссылку <b>Войти в Rust+</b> и войдите через Steam.',
        '2. Нажмите <b>🔑 Вставить токен / JSON</b> и отправьте полученный <code>Token</code> (или содержимое <code>rustplus.config.json</code>) сюда — бот сразу удалит сообщение для безопасности.',
      ].join('\n'),
      { parse_mode: 'HTML', reply_markup: kb },
    );
  } catch (err) {
    logger.warn({ service: 'bot', err: String(err) }, 'Failed /rustplus status');
    await ctx.reply('❌ Не удалось получить статус Rust+.');
  }
});

bot.callbackQuery('rp_await_token', async (ctx) => {
  const tgId = String(ctx.from.id);
  await redis.set(`bot:await_rp_token:${tgId}`, '1', 'EX', 600);
  await ctx.answerCallbackQuery();
  await ctx.reply(
    '📋 Отправьте следующим сообщением ваш <b>Rust+ Token</b> (`eyJ...`), JSON <code>{"Token":...}</code> или <code>rustplus.config.json</code>.\n<i>Сообщение будет автоматически удалено сразу после чтения.</i>',
    { parse_mode: 'HTML' },
  );
});

bot.callbackQuery('rp_unlink', async (ctx) => {
  const tgId = String(ctx.from.id);
  await fetch(`${botEnv.API_BASE_URL}/rustplus/fcm?telegramId=${encodeURIComponent(tgId)}`, {
    method: 'DELETE',
    signal: AbortSignal.timeout(4000),
  }).catch(() => undefined);
  await ctx.answerCallbackQuery({ text: 'Rust+ отключён' });
  await ctx.reply('🔌 Слушатель Rust+ отключён.');
});

bot.command('help', async (ctx) => {
  await ctx.reply(
    [
      '<b>Команды бота:</b>',
      '/lookup &lt;steam_id64 | url | nick&gt; — пробив по Steam',
      '/clans — список кланов и онлайн участников',
      '/clan_add &lt;название_клана&gt; &lt;steam_query&gt; — добавить игрока в клан',
      '/devices — умные переключатели (ВКЛ/ВЫКЛ в чате)',
      '/team — статус тиммейтов на активном сервере',
      '/invite &lt;telegram_id | @username&gt; — выдать тиммейту доступ к базе и кланам',
      '/sub — статус подписки PRO',
      '/activate &lt;ключ&gt; — активировать ключ подписки (FunPay)',
      '/cctv [поиск] — коды камер монументов (61 шт)',
      '/decay — таймеры гниения построек (/decay_add &lt;материал&gt; &lt;hp&gt;)',
      '/alerts — переключатели уведомлений (рейд, карта, АФК, кланы, гниение)',
      '/pair_pc — одноразовый код привязки ПК-клиента (TTL 5 мин)',
      '/steam — привязать свой Steam-аккаунт через OpenID',
    ].join('\n'),
    { parse_mode: 'HTML' },
  );
});

bot.command('steam', async (ctx) => {
  const tgId = ctx.from?.id ? String(ctx.from.id) : null;
  if (!tgId) return;
  const linkUrl = `${botEnv.API_BASE_URL}/auth/steam/link?telegramId=${encodeURIComponent(tgId)}`;
  await ctx.reply(
    `🔗 Для привязки Steam откройте ссылку:\n${linkUrl}`,
  );
});

bot.command('alerts', async (ctx) => {
  const tgId = ctx.from?.id ? String(ctx.from.id) : null;
  if (!tgId) return;
  try {
    const prefs = await fetchAlertPrefs(tgId);
    await ctx.reply('🔔 <b>Управление уведомлениями</b>\nНажмите, чтобы включить или отключить тип:', {
      parse_mode: 'HTML',
      reply_markup: buildAlertsKeyboard(prefs),
    });
  } catch (err) {
    logger.warn({ service: 'bot', err: String(err) }, 'Failed to load alert prefs');
    await ctx.reply('❌ Не удалось загрузить настройки уведомлений.');
  }
});

bot.callbackQuery('open_alerts', async (ctx) => {
  const tgId = String(ctx.from.id);
  const prefs = await fetchAlertPrefs(tgId);
  await ctx.answerCallbackQuery();
  await ctx.reply('🔔 <b>Управление уведомлениями</b>\nНажмите, чтобы включить или отключить тип:', {
    parse_mode: 'HTML',
    reply_markup: buildAlertsKeyboard(prefs),
  });
});

bot.callbackQuery(/^alert_toggle:(.+)$/, async (ctx) => {
  const key = ctx.match[1] as keyof AlertToggles;
  const tgId = String(ctx.from.id);
  const valid = ALERT_LABELS.some((i) => i.key === key);
  if (!valid) {
    await ctx.answerCallbackQuery({ text: 'Неизвестный тип уведомления' });
    return;
  }

  try {
    const current = await fetchAlertPrefs(tgId);
    const nextVal = !current.toggles[key];
    const updated = await updateAlertToggle(tgId, key, nextVal);
    await ctx.editMessageReplyMarkup({ reply_markup: buildAlertsKeyboard(updated) });
    await ctx.answerCallbackQuery({ text: `${key}: ${nextVal ? 'включено' : 'выключено'}` });
  } catch {
    await ctx.answerCallbackQuery({ text: 'Ошибка сохранения' });
  }
});

bot.command('pair_pc', async (ctx) => {
  const telegramId = ctx.from?.id ? String(ctx.from.id) : null;
  if (!telegramId) return;

  let code: string | null = null;
  for (let i = 0; i < 5; i++) {
    const candidate = String(randomInt(100_000, 1_000_000));
    const ok = await redis.set(RedisKeys.pairCode(candidate), telegramId, 'EX', 300, 'NX');
    if (ok === 'OK') {
      code = candidate;
      break;
    }
  }

  if (!code) {
    await ctx.reply('Не удалось сгенерировать код. Попробуйте ещё раз.');
    return;
  }

  await ctx.reply(
    `🔐 Код сопряжения ПК-клиента: <code>${code}</code>\nДействует 5 минут.`,
    { parse_mode: 'HTML' },
  );
});

bot.command('lookup', async (ctx) => {
  const query = ctx.match.trim();
  if (!query) {
    await ctx.reply('Укажите 17-значный SteamID64, ссылку или vanity-ник, например:\n<code>/lookup 76561198395579648</code>', {
      parse_mode: 'HTML',
    });
    return;
  }

  try {
    const dossier = await fetchOsint(query);
    await ctx.reply(formatDossier(dossier), { parse_mode: 'HTML' });
  } catch (err) {
    logger.warn({ service: 'bot', err: err instanceof Error ? err.message : String(err) }, 'Lookup failed');
    await ctx.reply('❌ Не удалось пробить игрока. Проверьте SteamID64 / ссылку и доступность Core API.');
  }
});

interface BotClanMember {
  steamId64: string;
  lastKnownName: string | null;
  roleNote: string | null;
  isOnline: boolean;
  vacBans: number;
  gameBans: number;
}

interface BotClan {
  id: string;
  name: string;
  tag: string | null;
  members: BotClanMember[];
}

bot.command('clans', async (ctx) => {
  const tgId = ctx.from?.id ? String(ctx.from.id) : null;
  if (!tgId) return;

  try {
    const res = await fetch(`${botEnv.API_BASE_URL}/clans?telegramId=${encodeURIComponent(tgId)}`);
    if (!res.ok) throw new Error(`API ${res.status}`);
    const clans = (await res.json()) as BotClan[];
    if (clans.length === 0) {
      await ctx.reply('👥 Кланов пока нет. Создайте клан в Mini App или добавьте игрока через /clan_add.');
      return;
    }

    const lines = clans.map((c) => {
      const header = `<b>${c.tag ? `[${c.tag}] ` : ''}${c.name}</b> (${c.members.length})`;
      if (c.members.length === 0) return `${header}\n  <i>Нет участников</i>`;
      const memberLines = c.members.map(
        (m) =>
          `  ${m.isOnline ? '🟢' : '⚪'} <b>${m.lastKnownName ?? m.steamId64}</b>${m.roleNote ? ` (${m.roleNote})` : ''} · VAC:${m.vacBans}`,
      );
      return `${header}\n${memberLines.join('\n')}`;
    });
    await ctx.reply(lines.join('\n\n'), { parse_mode: 'HTML' });
  } catch (err) {
    logger.warn({ service: 'bot', err: String(err) }, '/clans failed');
    await ctx.reply('❌ Не удалось загрузить список кланов.');
  }
});

bot.command('clan_add', async (ctx) => {
  const tgId = ctx.from?.id ? String(ctx.from.id) : null;
  if (!tgId) return;
  const parts = ctx.match.trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) {
    await ctx.reply(
      'Использование: <code>/clan_add &lt;название_клана&gt; &lt;steamId64|url|ник&gt;</code>',
      { parse_mode: 'HTML' },
    );
    return;
  }

  const [clanSelector, ...rest] = parts;
  const steamQuery = rest.join(' ');
  try {
    const listRes = await fetch(`${botEnv.API_BASE_URL}/clans?telegramId=${encodeURIComponent(tgId)}`);
    if (!listRes.ok) throw new Error(`API ${listRes.status}`);
    const clans = (await listRes.json()) as BotClan[];
    let target = clans.find(
      (c) =>
        c.id === clanSelector ||
        c.name.toLowerCase() === clanSelector!.toLowerCase() ||
        c.tag?.toLowerCase() === clanSelector!.toLowerCase(),
    );

    if (!target) {
      const createRes = await fetch(`${botEnv.API_BASE_URL}/clans`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ telegramId: tgId, name: clanSelector }),
      });
      if (!createRes.ok) throw new Error(`Create clan failed: ${createRes.status}`);
      target = (await createRes.json()) as BotClan;
    }

    const addRes = await fetch(`${botEnv.API_BASE_URL}/clans/${encodeURIComponent(target.id)}/members`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ steamQuery }),
    });
    if (!addRes.ok) throw new Error(`Add member failed: ${addRes.status}`);
    const added = (await addRes.json()) as { steamId64: string; dossier: { personaName: string } };

    await ctx.reply(
      `✅ Игрок <b>${added.dossier.personaName}</b> (<code>${added.steamId64}</code>) добавлен в клан <b>${target.name}</b>.`,
      { parse_mode: 'HTML' },
    );
  } catch (err) {
    logger.warn({ service: 'bot', err: String(err) }, '/clan_add failed');
    await ctx.reply('❌ Не удалось добавить игрока в клан. Проверьте SteamID / ссылку и повторите.');
  }
});

async function getActiveServerForTg(tgId: string): Promise<{
  userServerId: string;
  serverId: string;
  name: string;
} | null> {
  const res = await fetch(`${botEnv.API_BASE_URL}/rustplus/status?telegramId=${encodeURIComponent(tgId)}`);
  if (!res.ok) return null;
  const data = (await res.json()) as {
    servers?: Array<{ userServerId: string; serverId: string; name: string; isActive: boolean }>;
  };
  const list = data.servers ?? [];
  return list.find((s) => s.isActive) ?? list[0] ?? null;
}

bot.command('devices', async (ctx) => {
  const tgId = ctx.from?.id ? String(ctx.from.id) : null;
  if (!tgId) return;
  try {
    const srv = await getActiveServerForTg(tgId);
    if (!srv) {
      await ctx.reply('🔌 Нет привязанных серверов. Подключите сервер в Mini App (вкладка Rust+).');
      return;
    }
    const res = await fetch(`${botEnv.API_BASE_URL}/servers/${encodeURIComponent(srv.userServerId)}/devices`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const devices = (await res.json()) as Array<{
      id: string;
      name: string;
      deviceType: string;
      lastState: { value?: boolean };
    }>;
    if (devices.length === 0) {
      await ctx.reply(`⚡ На сервере <b>${srv.name}</b> пока нет привязанных умных устройств.`, { parse_mode: 'HTML' });
      return;
    }
    const kb = new InlineKeyboard();
    for (const d of devices) {
      const nextVal = d.lastState?.value ? '0' : '1';
      kb.text(`${d.lastState?.value ? '🟢' : '⚫'} ${d.name}`, `dev_toggle:${d.id}:${nextVal}`).row();
    }
    await ctx.reply(`⚡ <b>Устройства (${srv.name})</b>:`, { parse_mode: 'HTML', reply_markup: kb });
  } catch (err) {
    logger.warn({ service: 'bot', err: String(err) }, '/devices failed');
    await ctx.reply('❌ Не удалось загрузить устройства.');
  }
});

bot.callbackQuery(/^dev_toggle:([^:]+):(0|1)$/, async (ctx) => {
  const deviceId = ctx.match[1]!;
  const value = ctx.match[2] === '1';
  try {
    const res = await fetch(`${botEnv.API_BASE_URL}/devices/${encodeURIComponent(deviceId)}/toggle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    await ctx.answerCallbackQuery({ text: value ? 'Команда ВКЛ отправлена' : 'Команда ВЫКЛ отправлена' });
  } catch {
    await ctx.answerCallbackQuery({ text: 'Ошибка переключения' });
  }
});

bot.command('team', async (ctx) => {
  const tgId = ctx.from?.id ? String(ctx.from.id) : null;
  if (!tgId) return;
  try {
    const srv = await getActiveServerForTg(tgId);
    if (!srv) {
      await ctx.reply('👥 Нет привязанных серверов Rust+.');
      return;
    }
    const res = await fetch(`${botEnv.API_BASE_URL}/servers/${encodeURIComponent(srv.serverId)}/team`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as {
      members?: Array<{ name: string; isOnline: boolean; isAlive: boolean }>;
    };
    const members = data.members ?? [];
    if (members.length === 0) {
      await ctx.reply(`👥 Команда на <b>${srv.name}</b> пуста или данные ещё не получены.`, { parse_mode: 'HTML' });
      return;
    }
    const lines = members.map(
      (m) => `${m.isOnline ? (m.isAlive ? '🟢' : '💀') : '⚪'} <b>${m.name}</b>`,
    );
    await ctx.reply(`👥 <b>Команда (${srv.name})</b>\n${lines.join('\n')}`, { parse_mode: 'HTML' });
  } catch {
    await ctx.reply('❌ Не удалось получить статус команды.');
  }
});

bot.command('invite', async (ctx) => {
  const tgId = ctx.from?.id ? String(ctx.from.id) : null;
  if (!tgId) return;
  const target = ctx.match.trim();
  if (!target) {
    await ctx.reply(
      'Укажите Telegram ID или <code>@username</code> тиммейта, например:\n<code>/invite @teammate</code> или <code>/invite 123456789</code>',
      { parse_mode: 'HTML' },
    );
    return;
  }

  try {
    const srv = await getActiveServerForTg(tgId);
    let sharedServerName: string | null = null;
    let invitedTgId: string | null = null;

    if (srv) {
      const sRes = await fetch(`${botEnv.API_BASE_URL}/servers/${encodeURIComponent(srv.userServerId)}/invite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target }),
      });
      if (sRes.ok) {
        const sData = (await sRes.json()) as { telegramId: string };
        invitedTgId = sData.telegramId;
        sharedServerName = srv.name;
      }
    }

    const clansRes = await fetch(`${botEnv.API_BASE_URL}/clans?telegramId=${encodeURIComponent(tgId)}`);
    let sharedClansCount = 0;
    if (clansRes.ok) {
      const clans = (await clansRes.json()) as Array<{ id: string }>;
      for (const c of clans) {
        const cRes = await fetch(`${botEnv.API_BASE_URL}/clans/${encodeURIComponent(c.id)}/invite`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ target }),
        });
        if (cRes.ok) {
          const cData = (await cRes.json()) as { telegramId: string };
          invitedTgId = invitedTgId ?? cData.telegramId;
          sharedClansCount += 1;
        }
      }
    }

    if (!sharedServerName && sharedClansCount === 0) {
      await ctx.reply('❌ Не удалось выдать доступ. Убедитесь, что тиммейт запускал бота (/start) и у вас есть сервер или клан.');
      return;
    }

    await ctx.reply(
      `🤝 Доступ открыт для <b>${target}</b>!\n• Сервер: ${sharedServerName ?? 'нет'}\n• Кланов: ${sharedClansCount}`,
      { parse_mode: 'HTML' },
    );

    if (invitedTgId && invitedTgId !== tgId) {
      await bot.api
        .sendMessage(
          invitedTgId,
          `🤝 Пользователь <b>${ctx.from?.username ? `@${ctx.from.username}` : tgId}</b> открыл вам совместный доступ к ${sharedServerName ? `базе <b>${sharedServerName}</b>` : 'кланам'}!`,
          { parse_mode: 'HTML' },
        )
        .catch(() => undefined);
    }
  } catch (err) {
    logger.warn({ service: 'bot', err: String(err) }, '/invite failed');
    await ctx.reply('❌ Ошибка при выдаче доступа.');
  }
});

bot.command('sub', async (ctx) => {
  const tgId = ctx.from?.id ? String(ctx.from.id) : null;
  if (!tgId) return;
  try {
    const res = await fetch(`${botEnv.API_BASE_URL}/subscriptions/status?telegramId=${encodeURIComponent(tgId)}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as { tier: string; expiresAt: string | null; isActive: boolean };
    const statusText = data.isActive
      ? `💎 Тариф: <b>${data.tier.toUpperCase()}</b>\nДействует до: <b>${data.expiresAt ? new Date(data.expiresAt).toLocaleDateString('ru-RU') : 'бессрочно'}</b>`
      : '🆓 Тариф: <b>FREE</b>\nАктивировать ключ с FunPay: <code>/activate КЛЮЧ</code>';
    await ctx.reply(statusText, { parse_mode: 'HTML' });
  } catch {
    await ctx.reply('❌ Не удалось проверить статус подписки.');
  }
});

bot.command('activate', async (ctx) => {
  const tgId = ctx.from?.id ? String(ctx.from.id) : null;
  if (!tgId) return;
  const code = ctx.match.trim();
  await ctx.deleteMessage().catch(() => undefined);

  if (!code) {
    await ctx.reply('Укажите ключ подписки: <code>/activate RP-PRO-30D-...</code>', { parse_mode: 'HTML' });
    return;
  }

  try {
    const res = await fetch(`${botEnv.API_BASE_URL}/subscriptions/activate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ telegramId: tgId, code }),
    });
    const json = (await res.json()) as {
      activated?: boolean;
      tier?: string;
      durationDays?: number;
      expiresAt?: string;
      error?: { message?: string };
    };
    if (!res.ok || !json.activated) {
      throw new Error(json.error?.message ?? `HTTP ${res.status}`);
    }
    await ctx.reply(
      `✅ Подписка <b>${json.tier?.toUpperCase()}</b> активирована (+${json.durationDays} дн.)!\nДействует до: <b>${json.expiresAt ? new Date(json.expiresAt).toLocaleDateString('ru-RU') : ''}</b>`,
      { parse_mode: 'HTML' },
    );
  } catch (err) {
    await ctx.reply(`❌ ${err instanceof Error ? err.message : String(err)}`);
  }
});

bot.command('genkey', async (ctx) => {
  const tgId = ctx.from?.id ? String(ctx.from.id) : null;
  if (!tgId || !botEnv.ADMIN_TELEGRAM_ID || tgId !== botEnv.ADMIN_TELEGRAM_ID) {
    await ctx.reply('⛔ Команда доступна только администратору (ADMIN_TELEGRAM_ID).');
    return;
  }
  const [daysRaw, countRaw] = ctx.match.trim().split(/\s+/).filter(Boolean);
  const durationDays = Number.parseInt(daysRaw ?? '30', 10) || 30;
  const count = Number.parseInt(countRaw ?? '1', 10) || 1;
  try {
    const res = await fetch(`${botEnv.API_BASE_URL}/subscriptions/keys`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-secret': botEnv.ENCRYPTION_MASTER_KEY,
      },
      body: JSON.stringify({ durationDays, count, tier: 'pro' }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as { keys: string[] };
    await ctx.reply(
      `🔑 <b>Сгенерированы ключи для FunPay (${durationDays} дн.):</b>\n` +
        data.keys.map((k) => `<code>${k}</code>`).join('\n'),
      { parse_mode: 'HTML' },
    );
  } catch {
    await ctx.reply('❌ Не удалось сгенерировать ключи.');
  }
});

bot.command('extend', async (ctx) => {
  const tgId = ctx.from?.id ? String(ctx.from.id) : null;
  if (!tgId || !botEnv.ADMIN_TELEGRAM_ID || tgId !== botEnv.ADMIN_TELEGRAM_ID) {
    await ctx.reply('⛔ Команда доступна только администратору (ADMIN_TELEGRAM_ID).');
    return;
  }
  const [target, daysRaw] = ctx.match.trim().split(/\s+/).filter(Boolean);
  if (!target) {
    await ctx.reply('Использование: <code>/extend &lt;telegram_id | @username&gt; [дней=30]</code>', {
      parse_mode: 'HTML',
    });
    return;
  }
  const durationDays = Number.parseInt(daysRaw ?? '30', 10) || 30;
  try {
    const res = await fetch(`${botEnv.API_BASE_URL}/subscriptions/extend`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-secret': botEnv.ENCRYPTION_MASTER_KEY,
      },
      body: JSON.stringify({ target, durationDays, tier: 'pro' }),
    });
    const json = (await res.json()) as {
      telegramId?: string;
      expiresAt?: string;
      error?: { message?: string };
    };
    if (!res.ok) throw new Error(json.error?.message ?? `HTTP ${res.status}`);

    const dateStr = json.expiresAt ? new Date(json.expiresAt).toLocaleDateString('ru-RU') : '';
    await ctx.reply(
      `✅ Подписка <b>PRO</b> продлена пользователю <code>${json.telegramId}</code> на <b>+${durationDays} дн.</b> (до ${dateStr}).`,
      { parse_mode: 'HTML' },
    );
    if (json.telegramId && json.telegramId !== tgId) {
      await bot.api
        .sendMessage(
          json.telegramId,
          `💎 Ваша подписка <b>PRO</b> продлена на <b>+${durationDays} дн.</b> (действует до ${dateStr})!`,
          { parse_mode: 'HTML' },
        )
        .catch(() => undefined);
    }
  } catch (err) {
    await ctx.reply(`❌ ${err instanceof Error ? err.message : String(err)}`);
  }
});

bot.command('cctv', async (ctx) => {
  const query = ctx.match.trim().toLowerCase();
  const matches = query
    ? CCTV_CAMERAS.filter(
        (c) =>
          c.code.toLowerCase().includes(query) ||
          c.name.toLowerCase().includes(query) ||
          c.monument.toLowerCase().includes(query),
      )
    : CCTV_CAMERAS.slice(0, 15);

  if (matches.length === 0) {
    await ctx.reply('📷 Камеры по этому запросу не найдены. Попробуйте: <code>/cctv нефтевышка</code> или <code>/cctv silo</code>', {
      parse_mode: 'HTML',
    });
    return;
  }

  const lines = matches.slice(0, 20).map(
    (c) => `• <code>${c.code}</code> — ${c.name} (<i>${c.monument}</i>)`,
  );
  const footer =
    !query || matches.length > 20
      ? `\n\n<i>Показано ${Math.min(20, matches.length)} из ${query ? matches.length : CCTV_CAMERAS.length}. Уточните запрос: /cctv сфера</i>`
      : '';

  await ctx.reply(`📷 <b>Камеры CCTV</b>\n${lines.join('\n')}${footer}`, { parse_mode: 'HTML' });
});

bot.command('decay', async (ctx) => {
  const tgId = ctx.from?.id ? String(ctx.from.id) : null;
  if (!tgId) return;
  try {
    const res = await fetch(`${botEnv.API_BASE_URL}/tools/decay?telegramId=${encodeURIComponent(tgId)}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const timers = (await res.json()) as Array<{
      label: string | null;
      material: string;
      currentHp: number;
      gridCell: string | null;
      decaysAt: string;
    }>;
    if (timers.length === 0) {
      await ctx.reply('⏳ Активных таймеров гниения нет. Добавить: <code>/decay_add stone 250 Лутовая</code>', {
        parse_mode: 'HTML',
      });
      return;
    }
    const lines = timers.map((t) => {
      const mins = Math.max(0, Math.floor((new Date(t.decaysAt).getTime() - Date.now()) / 60_000));
      return `• <b>${t.label ?? t.material}</b>${t.gridCell ? ` [${t.gridCell}]` : ''} — ${Math.floor(mins / 60)}ч ${mins % 60}м (${t.currentHp} HP)`;
    });
    await ctx.reply(`⏳ <b>Таймеры гниения</b>\n${lines.join('\n')}`, { parse_mode: 'HTML' });
  } catch {
    await ctx.reply('❌ Не удалось загрузить таймеры гниения.');
  }
});

bot.command('decay_add', async (ctx) => {
  const tgId = ctx.from?.id ? String(ctx.from.id) : null;
  if (!tgId) return;
  const [material, hpRaw, ...labelParts] = ctx.match.trim().split(/\s+/).filter(Boolean);
  if (!material || !hpRaw) {
    await ctx.reply(
      'Использование: <code>/decay_add &lt;twig|wood|stone|metal|hqm&gt; &lt;hp&gt; [заметка]</code>',
      { parse_mode: 'HTML' },
    );
    return;
  }
  try {
    const res = await fetch(`${botEnv.API_BASE_URL}/tools/decay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        telegramId: tgId,
        material,
        currentHp: Number.parseInt(hpRaw, 10) || 100,
        label: labelParts.join(' ') || undefined,
      }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    await ctx.reply('✅ Таймер гниения добавлен!');
  } catch {
    await ctx.reply('❌ Не удалось создать таймер (убедитесь, что подключён сервер Rust+ и материал верный).');
  }
});

bot.on('message:text', async (ctx, next) => {
  const text = ctx.message.text.trim();
  if (text.startsWith('/')) return next();

  const tgId = String(ctx.from.id);
  const awaiting = await redis.get(`bot:await_rp_token:${tgId}`);
  if (!awaiting) return next();

  await ctx.deleteMessage().catch(() => undefined);
  await redis.del(`bot:await_rp_token:${tgId}`);

  const waitMsg = await ctx.reply('⏳ Регистрирую виртуальный FCM-приёмник и привязываю Rust+...');
  try {
    const res = await fetch(`${botEnv.API_BASE_URL}/rustplus/auth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ telegramId: tgId, tokenInput: text }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      const errJson = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      throw new Error(errJson.error?.message ?? `HTTP ${res.status}`);
    }
    await ctx.api.editMessageText(
      ctx.chat.id,
      waitMsg.message_id,
      '✅ <b>Rust+ успешно привязан!</b>\n\nТеперь зайдите в игру Rust -> <b>Esc -> Rust+ -> Pair with Server</b> (или нажмите <b>Pair</b> на тумблере). Сервер и устройства появятся автоматически.',
      { parse_mode: 'HTML' },
    );
  } catch (err) {
    await ctx.api.editMessageText(
      ctx.chat.id,
      waitMsg.message_id,
      `❌ Ошибка привязки Rust+: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
});

bot.on('inline_query', async (ctx) => {
  const query = ctx.inlineQuery.query.trim();
  if (!query) return;

  try {
    const dossier = await fetchOsint(query);
    await ctx.answerInlineQuery(
      [
        {
          type: 'article',
          id: dossier.steamId64,
          title: `${dossier.personaName} (${dossier.isOnline ? 'Online' : 'Offline'})`,
          description: `SteamID: ${dossier.steamId64} | VAC: ${dossier.vacBans} | Game: ${dossier.gameBans}`,
          input_message_content: {
            message_text: formatDossier(dossier),
            parse_mode: 'HTML',
          },
        },
      ],
      { cache_time: 60 },
    );
  } catch {
    await ctx.answerInlineQuery([], { cache_time: 10 });
  }
});

bot.callbackQuery(/^alert_ack:(\d+)$/, async (ctx) => {
  const alertId = ctx.match[1]!;
  const tgId = ctx.from?.id ? String(ctx.from.id) : null;
  if (!tgId) return;
  try {
    const res = await fetch(`${botEnv.API_BASE_URL}/alerts/${encodeURIComponent(alertId)}/ack`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ telegramId: tgId }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    await ctx.answerCallbackQuery({ text: 'Тревога подтверждена (прозвон отменён)' });
    await ctx.editMessageReplyMarkup().catch(() => undefined);
  } catch {
    await ctx.answerCallbackQuery({ text: 'Ошибка подтверждения' });
  }
});

async function startFanoutSubscriber(): Promise<void> {
  await redisSub.subscribe(PubSubChannels.eventsFanout);
  redisSub.on('message', (_channel, raw) => {
    void (async () => {
      try {
        const event = FanoutEventSchema.parse(JSON.parse(raw));
        // Deliver direct user-targeted notifications (PAIRING_COMPLETED) or alert fanout when telegramId is mapped in Redis
        if (event.type === 'SMART_ALARM_TRIGGERED') {
          const tgTarget = await redis.get(`rust:link:tg:${event.userServerId}`).catch(() => null);
          if (!tgTarget) return;
          const prefs = await fetchAlertPrefs(tgTarget);
          if (!prefs.toggles.smart_alarm) return;
          const kb = event.alertLogId
            ? new InlineKeyboard().text('✅ Принято (Остановить прозвон)', `alert_ack:${event.alertLogId}`)
            : undefined;
          await bot.api.sendMessage(
            tgTarget,
            `🚨 <b>ТРЕВОГА SMART ALARM!</b>\n${event.title ?? 'Сработал датчик рейда'}\nИсточник: ${event.source}`,
            {
              parse_mode: 'HTML',
              disable_notification: false,
              ...(kb ? { reply_markup: kb } : {}),
            },
          );
        } else if (event.type === 'TEAM_AFK_CHANGED') {
          const tgTarget = await redis.get(`rust:link:tg:${event.userServerId}`).catch(() => null);
          if (!tgTarget) return;
          const prefs = await fetchAlertPrefs(tgTarget);
          if (!prefs.toggles.afk) return;
          await bot.api.sendMessage(
            tgTarget,
            event.isAfk ? `💤 <b>${event.name}</b> ушёл в АФК (${Math.floor(event.afkSeconds / 60)} мин)` : `✅ <b>${event.name}</b> вернулся из АФК`,
            { parse_mode: 'HTML', disable_notification: true },
          );
        } else if (event.type === 'CLAN_PLAYER_STATUS') {
          const prefs = await fetchAlertPrefs(event.telegramId);
          if (!prefs.toggles.clan_online) return;
          await bot.api.sendMessage(
            event.telegramId,
            event.isOnline
              ? `🟢 <b>[${event.clanName}] ${event.personaName}</b> зашёл в игру!`
              : `⚪ <b>[${event.clanName}] ${event.personaName}</b> вышел с сервера.`,
            { parse_mode: 'HTML', disable_notification: true },
          );
        } else if (event.type === 'DECAY_SOON') {
          const prefs = await fetchAlertPrefs(event.telegramId);
          if (!prefs.toggles.decay_soon) return;
          await bot.api.sendMessage(
            event.telegramId,
            `⏳ <b>Скоро сгниёт постройка!</b>\n${event.label}${event.gridCell ? ` [${event.gridCell}]` : ''}\nОсталось ~<b>${event.minutesLeft} мин</b>.`,
            { parse_mode: 'HTML', disable_notification: false },
          );
        } else if (event.type === 'STORAGE_LOW') {
          const tgTarget = await redis.get(`rust:link:tg:${event.userServerId}`).catch(() => null);
          if (!tgTarget) return;
          const prefs = await fetchAlertPrefs(tgTarget);
          if (!prefs.toggles.decay_soon) return;
          await bot.api.sendMessage(
            tgTarget,
            `🗄️ <b>Шкаф (TC) скоро закончится!</b>\nМонитор: <b>${event.deviceName}</b>\nРесурсов осталось примерно на <b>${event.hoursLeft} ч</b>.`,
            { parse_mode: 'HTML', disable_notification: false },
          );
        } else if (event.type === 'VENDING_MATCH') {
          await bot.api.sendMessage(
            event.telegramId,
            `🛒 <b>Найден товар в магазине!</b>\nМагазин: <b>${event.shopName}</b>\nТовар: <b>${event.itemName}</b> ×${event.quantity}\nЦена: <b>${event.costPerItem} ${event.currencyName}</b>\nВ наличии: ${event.amountInStock} шт.`,
            { parse_mode: 'HTML', disable_notification: false },
          );
        }
      } catch (err) {
        logger.warn({ service: 'bot', err: String(err) }, 'Fanout handler error');
      }
    })();
  });
}

bot.catch((err) => {
  logger.error(
    { service: 'bot', updateId: err.ctx.update.update_id, error: String(err.error) },
    'Unhandled grammY error',
  );
});

async function main(): Promise<void> {
  await startFanoutSubscriber();
  await bot.api.deleteWebhook({ drop_pending_updates: false });
  await bot.api
    .setMyCommands([
      { command: 'start', description: 'Открыть Mini App и меню' },
      { command: 'rustplus', description: 'Привязка Rust+ и серверов' },
      { command: 'devices', description: 'Умные переключатели (ВКЛ/ВЫКЛ)' },
      { command: 'team', description: 'Статус команды на сервере' },
      { command: 'invite', description: 'Пригласить тиммейта к базе и кланам' },
      { command: 'sub', description: 'Статус подписки PRO' },
      { command: 'activate', description: 'Активировать ключ подписки' },
      { command: 'clans', description: 'Список кланов и онлайн' },
      { command: 'lookup', description: 'OSINT-пробив игрока Steam' },
      { command: 'cctv', description: 'Коды камер монументов (CCTV)' },
      { command: 'decay', description: 'Таймеры гниения построек' },
      { command: 'alerts', description: 'Настройка уведомлений' },
      { command: 'help', description: 'Справка по командам' },
    ])
    .catch((err) => logger.warn({ service: 'bot', err: String(err) }, 'setMyCommands failed'));
  const me = await bot.api.getMe();
  logger.info({ service: 'bot', username: me.username, mode: botEnv.BOT_MODE }, 'Starting Telegram bot');

  await bot.start({
    allowed_updates: ['message', 'callback_query', 'inline_query'],
  });
}

const shutdown = async (): Promise<void> => {
  logger.info({ service: 'bot' }, 'Shutting down Telegram bot');
  await bot.stop();
  await Promise.allSettled([redis.quit(), redisSub.quit()]);
  process.exit(0);
};

process.once('SIGINT', () => void shutdown());
process.once('SIGTERM', () => void shutdown());

main().catch((err: unknown) => {
  logger.error({ service: 'bot', err: err instanceof Error ? err.message : String(err) }, 'Bot fatal error');
  process.exit(1);
});
