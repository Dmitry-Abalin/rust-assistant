import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { COPY, type Currency, type Lang } from './i18n';

interface WebProfile {
  userId: string;
  telegramId: string | null;
  steamId64: string | null;
  username: string | null;
  linkedProviders: { telegram: boolean; steam: boolean };
  subscription: { tier: string; expiresAt: string | null; isActive: boolean };
}

interface PlansResponse {
  funpayUrl: string;
  directPaymentEnabled: boolean;
  plans: Array<{
    id: string;
    tier: string;
    badge: string | null;
    periods: Array<{ durationDays: number; rub: number; usd: number }>;
  }>;
}

const WEB_TOKEN_KEY = 'rc_web_token';
const LANG_KEY = 'rc_lang';
const CURRENCY_KEY = 'rc_currency';
const TG_WIDGET_BOT = (import.meta.env.VITE_TG_BOT_USERNAME as string | undefined) ?? '';

export function App() {
  const queryClient = useQueryClient();
  const [lang, setLang] = useState<Lang>(() => (localStorage.getItem(LANG_KEY) === 'en' ? 'en' : 'ru'));
  const [currency, setCurrency] = useState<Currency>(() =>
    localStorage.getItem(CURRENCY_KEY) === 'usd' ? 'usd' : 'rub',
  );
  const [periodDays, setPeriodDays] = useState<14 | 30 | 90>(30);
  const [selectedTier, setSelectedTier] = useState<'pro' | 'clan'>('pro');
  const [webToken, setWebToken] = useState<string>(() => localStorage.getItem(WEB_TOKEN_KEY) ?? '');
  const [tgCode, setTgCode] = useState('');
  const [licenseCode, setLicenseCode] = useState('');
  const [authFeedback, setAuthFeedback] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [subFeedback, setSubFeedback] = useState<string | null>(null);
  const [subError, setSubError] = useState<string | null>(null);
  const widgetRef = useRef<HTMLDivElement | null>(null);

  const t = COPY[lang];

  useEffect(() => {
    document.documentElement.lang = lang;
    localStorage.setItem(LANG_KEY, lang);
  }, [lang]);

  useEffect(() => {
    localStorage.setItem(CURRENCY_KEY, currency);
  }, [currency]);

  useEffect(() => {
    const url = new URL(window.location.href);
    const tokenParam = url.searchParams.get('auth_token');
    const steamLinked = url.searchParams.get('steam_linked');
    if (tokenParam) {
      localStorage.setItem(WEB_TOKEN_KEY, tokenParam);
      setWebToken(tokenParam);
      if (steamLinked) {
        setAuthFeedback(`Steam ${steamLinked} ${lang === 'ru' ? 'привязан' : 'linked'}`);
      }
      url.searchParams.delete('auth_token');
      url.searchParams.delete('steam_linked');
      window.history.replaceState({}, '', url.pathname + url.hash);
    }
  }, [lang]);

  const plansQuery = useQuery<PlansResponse>({
    queryKey: ['web-plans'],
    queryFn: async () => {
      const res = await fetch('/api/v1/subscriptions/plans');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
  });

  const profileQuery = useQuery<WebProfile | null>({
    queryKey: ['web-profile', webToken],
    enabled: Boolean(webToken),
    queryFn: async () => {
      const res = await fetch('/api/v1/auth/web/me', {
        headers: { Authorization: `Bearer ${webToken}` },
      });
      if (res.status === 401) {
        localStorage.removeItem(WEB_TOKEN_KEY);
        setWebToken('');
        return null;
      }
      if (!res.ok) return null;
      return res.json();
    },
  });

  useEffect(() => {
    if (!TG_WIDGET_BOT || !widgetRef.current) return;
    const host = widgetRef.current;
    host.innerHTML = '';

    const w = window as unknown as Record<string, unknown>;
    w['onTelegramWebAuth'] = async (tgUser: Record<string, unknown>) => {
      setAuthError(null);
      setAuthFeedback(null);
      try {
        const endpoint = webToken ? '/api/v1/auth/web/link-telegram' : '/api/v1/auth/web/telegram-widget';
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(webToken ? { Authorization: `Bearer ${webToken}` } : {}),
          },
          body: JSON.stringify(tgUser),
        });
        const json = (await res.json()) as { webToken?: string; error?: { message?: string } };
        if (!res.ok || !json.webToken) throw new Error(json.error?.message ?? 'Telegram login failed');
        localStorage.setItem(WEB_TOKEN_KEY, json.webToken);
        setWebToken(json.webToken);
        setAuthFeedback('Telegram OK');
        void queryClient.invalidateQueries({ queryKey: ['web-profile'] });
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : String(err));
      }
    };

    const script = document.createElement('script');
    script.async = true;
    script.src = 'https://telegram.org/js/telegram-widget.js?22';
    script.setAttribute('data-telegram-login', TG_WIDGET_BOT);
    script.setAttribute('data-size', 'medium');
    script.setAttribute('data-onauth', 'onTelegramWebAuth(user)');
    script.setAttribute('data-request-access', 'write');
    host.appendChild(script);
  }, [queryClient, webToken]);

  const tgCodeMutation = useMutation({
    mutationFn: async () => {
      setAuthError(null);
      setAuthFeedback(null);
      const endpoint = webToken ? '/api/v1/auth/web/link-telegram' : '/api/v1/auth/web/telegram-code';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(webToken ? { Authorization: `Bearer ${webToken}` } : {}),
        },
        body: JSON.stringify({ code: tgCode.trim() }),
      });
      const json = (await res.json()) as { webToken?: string; error?: { message?: string }; message?: string };
      if (!res.ok || !json.webToken) {
        throw new Error(json.error?.message ?? json.message ?? `HTTP ${res.status}`);
      }
      return json.webToken;
    },
    onSuccess: (nextToken) => {
      localStorage.setItem(WEB_TOKEN_KEY, nextToken);
      setWebToken(nextToken);
      setTgCode('');
      setAuthFeedback(lang === 'ru' ? 'Telegram успешно привязан' : 'Telegram linked');
      void queryClient.invalidateQueries({ queryKey: ['web-profile'] });
    },
    onError: (err) => setAuthError(err instanceof Error ? err.message : String(err)),
  });

  const activateKeyMutation = useMutation({
    mutationFn: async () => {
      setSubError(null);
      setSubFeedback(null);
      const res = await fetch('/api/v1/subscriptions/activate-web', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${webToken}`,
        },
        body: JSON.stringify({ code: licenseCode.trim() }),
      });
      const json = (await res.json()) as {
        tier?: string;
        expiresAt?: string;
        error?: { message?: string };
        message?: string;
      };
      if (!res.ok) throw new Error(json.error?.message ?? json.message ?? `HTTP ${res.status}`);
      return json;
    },
    onSuccess: (res) => {
      setLicenseCode('');
      const dateStr = res.expiresAt ? new Date(res.expiresAt).toLocaleDateString(lang === 'ru' ? 'ru-RU' : 'en-US') : '';
      setSubFeedback(
        lang === 'ru'
          ? `Подписка ${(res.tier ?? 'pro').toUpperCase()} активна до ${dateStr}`
          : `${(res.tier ?? 'pro').toUpperCase()} active until ${dateStr}`,
      );
      void queryClient.invalidateQueries({ queryKey: ['web-profile'] });
    },
    onError: (err) => setSubError(err instanceof Error ? err.message : String(err)),
  });

  const checkoutMutation = useMutation({
    mutationFn: async () => {
      setSubError(null);
      const res = await fetch('/api/v1/subscriptions/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${webToken}`,
        },
        body: JSON.stringify({ tier: selectedTier, durationDays: periodDays, currency }),
      });
      const json = (await res.json()) as { checkoutUrl?: string; error?: { message?: string }; message?: string };
      if (!res.ok || !json.checkoutUrl) {
        throw new Error(json.error?.message ?? json.message ?? `HTTP ${res.status}`);
      }
      return json.checkoutUrl;
    },
    onSuccess: (url) => {
      window.open(url, '_blank', 'noopener,noreferrer');
    },
    onError: (err) => setSubError(err instanceof Error ? err.message : String(err)),
  });

  const getPriceLabel = (tier: 'pro' | 'clan'): { main: string; alt: string } => {
    const plan = plansQuery.data?.plans.find((p) => p.tier === tier);
    const period = plan?.periods.find((p) => p.durationDays === periodDays);
    const rub = period?.rub ?? (tier === 'pro' ? (periodDays === 14 ? 199 : periodDays === 30 ? 349 : 890) : periodDays === 14 ? 449 : periodDays === 30 ? 790 : 1990);
    const usd = period?.usd ?? (tier === 'pro' ? (periodDays === 14 ? 2.5 : periodDays === 30 ? 4 : 10) : periodDays === 14 ? 5.5 : periodDays === 30 ? 9 : 22);
    return currency === 'rub'
      ? { main: `${rub} ₽`, alt: `$${usd}` }
      : { main: `$${usd}`, alt: `${rub} ₽` };
  };

  const steamHref = webToken
    ? `/api/v1/auth/steam/login?redirectOrigin=${encodeURIComponent(window.location.origin)}&token=${encodeURIComponent(webToken)}`
    : `/api/v1/auth/steam/login?redirectOrigin=${encodeURIComponent(window.location.origin)}`;

  return (
    <>
      <header className="nav nav--centre">
        <div className="wrap nav__bar">
          <a className="skip-link" href="#top">
            {t.skip}
          </a>
          <a className="nav__logo" href="#top">
            <span className="mark mark--initial" aria-hidden="true">
              R
            </span>
            Rust Companion
          </a>
          <nav className="nav__links" aria-label="Main">
            <div className="nav__item">
              <a className="nav__link" href="#product">
                {t.nav.product}
              </a>
            </div>
            <div className="nav__item">
              <a className="nav__link" href="#features">
                {t.nav.features}
              </a>
            </div>
            <div className="nav__item">
              <a className="nav__link" href="#pricing">
                {t.nav.pricing}
              </a>
            </div>
            <div className="nav__item">
              <a className="nav__link" href="#faq">
                {t.nav.faq}
              </a>
            </div>
          </nav>
          <div className="nav__actions">
            <button
              type="button"
              className="rc-lang-btn"
              onClick={() => setLang((prev) => (prev === 'ru' ? 'en' : 'ru'))}
              aria-label="Language switch"
            >
              {lang === 'ru' ? 'RU' : 'EN'}
            </button>
            <a className="nav__link" href="#cabinet">
              {profileQuery.data
                ? profileQuery.data.username
                  ? `@${profileQuery.data.username}`
                  : t.nav.login
                : t.nav.login}
            </a>
            <a className="btn btn--primary" href="#pricing">
              {t.nav.cta}
              <svg className="m-arrow" viewBox="0 0 12 12" aria-hidden="true">
                <path className="m-arrow__stem" d="M1 6h8" />
                <path className="m-arrow__head" d="M4.5 2.5 8 6l-3.5 3.5" />
              </svg>
            </a>
          </div>
          <button className="nav__toggle" type="button" aria-expanded="false" aria-label="Menu">
            <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
              <path d="M2 5h14M2 13h14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      </header>

      <main id="top">
        <section className="hero hero--triptych" data-enter aria-labelledby="hero-h">
          <div className="wrap">
            <div className="hero-text grid hero__grid">
              <div className="span-3">
                <h1 id="hero-h">{t.hero.h1}</h1>
                <p className="hero__lead">{t.hero.lead}</p>
              </div>
              <div className="ly-collage span-6 start-4" role="img" aria-label="Rust Companion live telemetry preview">
                <div className="ly-collage__set is-on">
                  <div className="ly-piece rc-hero-card" style={{ left: '4%', top: '6%', width: '56%' }}>
                    <div className="rc-hero-card__title">
                      <span>Smart Alarm</span>
                      <span className="rc-chip">LIVE · MTProto</span>
                    </div>
                    <div>Main Roof Seismic · G14</div>
                    <small style={{ color: '#c4c4c4' }}>Telegram ring call in 15s · ACK ready</small>
                  </div>
                  <div className="ly-piece rc-hero-card" style={{ left: '42%', top: '34%', width: '54%' }}>
                    <div className="rc-hero-card__title">
                      <span>Tool Cupboard (24h)</span>
                      <span className="rc-chip">18.4h left</span>
                    </div>
                    <div>Stone 6,400 · -3,200 / 24h</div>
                    <div>HQM 210 · -96 / 24h</div>
                  </div>
                  <div className="ly-piece rc-hero-card rc-hero-mobile-hide" style={{ left: '14%', top: '66%', width: '64%' }}>
                    <div className="rc-hero-card__title">
                      <span>IF Smart Alarm → Turrets ON</span>
                      <span className="rc-chip">ACTIVE</span>
                    </div>
                    <div>4 switches toggled in 140 ms</div>
                  </div>
                </div>
                <div className="ly-collage__set" aria-hidden="true">
                  <div className="ly-piece rc-hero-card" style={{ left: '6%', top: '12%', width: '56%' }}>
                    <div className="rc-hero-card__title">
                      <span>Vending Monitor</span>
                      <span className="rc-chip">MATCH</span>
                    </div>
                    <div>AK-47 ×1 · 250 Scrap (Grid M9)</div>
                    <small style={{ color: '#c4c4c4' }}>In stock: 3 · Alert delivered</small>
                  </div>
                  <div className="ly-piece rc-hero-card" style={{ left: '38%', top: '48%', width: '58%' }}>
                    <div className="rc-hero-card__title">
                      <span>F7 OSINT Overlay</span>
                      <span className="rc-chip">EAC-SAFE</span>
                    </div>
                    <div>SteamID64 · 3,420h · 0 Bans</div>
                  </div>
                </div>
              </div>
              <div className="span-3 start-10">
                <a className="btn btn--primary" href="#pricing">
                  {t.hero.cta}
                  <svg className="m-arrow" viewBox="0 0 12 12" aria-hidden="true">
                    <path className="m-arrow__stem" d="M1 6h8" />
                    <path className="m-arrow__head" d="M4.5 2.5 8 6l-3.5 3.5" />
                  </svg>
                </a>
              </div>
            </div>
          </div>
        </section>

        <section className="section" id="product" aria-labelledby="product-h">
          <div className="wrap">
            <div className="grid">
              <h2 id="product-h" className="span-5">
                {t.product.h2} <span className="muted">{t.product.muted}</span>
              </h2>
              <div className="span-6 start-7">
                <p>{t.product.sub}</p>
                <a className="link" href="#cabinet">
                  {t.nav.login}
                </a>
              </div>
            </div>
            <div className="ui app" role="img" aria-label="Rust Companion unified control window" data-ui-pause-host>
              <div className="app__pane app__pane--list">
                <div className="ui ui-panel ui-win" data-ui="window" data-open="Live" data-work="Alert" data-done="Synced">
                  <div className="ui-win__bar">
                    <span className="ui-dots" aria-hidden="true">
                      <i />
                      <i />
                      <i />
                    </span>
                    <span className="ui-win__crumb">
                      Rust+ Pool <i>/</i> <b>Main EU 2x</b>
                    </span>
                    <span className="ui-spacer" />
                  </div>
                  <div className="ui-win__body">
                    <nav className="ui-win__side" aria-hidden="true">
                      <span className="ui-win__nav is-on">
                        Devices<em>12</em>
                      </span>
                      <span className="ui-win__nav">
                        Alarms<em>3</em>
                      </span>
                      <span className="ui-win__nav">
                        Team<em>6</em>
                      </span>
                      <span className="ui-win__nav">Clans</span>
                    </nav>
                    <div className="ui-win__main">
                      <div className="ui-win__cols" aria-hidden="true">
                        <span>Module</span>
                        <span>Detail</span>
                        <span>State</span>
                        <span>Tick</span>
                      </div>
                      <ul className="ui-win__rows">
                        <li className="ui-win__row" data-row>
                          <span className="ui-avatar" data-tone="1">TC</span>
                          <span className="ui-win__who">Main Cupboard</span>
                          <span className="ui-win__sub">Stone 18.4h left</span>
                          <span className="ui-win__st" data-st>Live</span>
                          <span className="ui-win__age">5m</span>
                        </li>
                        <li className="ui-win__row" data-row>
                          <span className="ui-avatar" data-tone="2">SA</span>
                          <span className="ui-win__who">Outer Wall Alarm</span>
                          <span className="ui-win__sub">MTProto call ready</span>
                          <span className="ui-win__st is-you" data-st>Armed</span>
                          <span className="ui-win__age">now</span>
                        </li>
                        <li className="ui-win__row" data-row>
                          <span className="ui-avatar" data-tone="3">TU</span>
                          <span className="ui-win__who">SAM &amp; Turrets</span>
                          <span className="ui-win__sub">Group #turrets (4)</span>
                          <span className="ui-win__st is-done" data-st>Synced</span>
                          <span className="ui-win__age">140ms</span>
                        </li>
                        <li className="ui-win__row" data-row>
                          <span className="ui-avatar" data-tone="4">VM</span>
                          <span className="ui-win__who">Vending Alert</span>
                          <span className="ui-win__sub">Sulfur &lt;= 300 Scrap</span>
                          <span className="ui-win__st" data-st>Live</span>
                          <span className="ui-win__age">15s</span>
                        </li>
                      </ul>
                    </div>
                  </div>
                </div>
              </div>
              <div className="app__pane app__pane--open" data-ui-loop>
                <div className="ui ui-panel ui-pipe" data-ui="pipeline-board">
                  <div className="ui-pipe__head">
                    <span className="ui-pipe__repo">automation</span>
                    <i className="ui-pipe__slash">/</i>
                    <code className="ui-pipe__ref">anti-raid</code>
                    <span className="ui-pipe__run">#408</span>
                    <span className="ui-spacer" />
                    <span className="ui-chip ui-chip--ink ui-chip--live ui-pipe__chip" data-pipe-chip data-done="Active">
                      Armed
                    </span>
                  </div>
                  <ol className="ui-pipe__steps">
                    <li className="ui-pipe__step is-done" data-step="trigger">
                      <span className="ui-pipe__ico" aria-hidden="true">
                        <svg viewBox="0 0 16 16">
                          <path d="m3 8.4 3.2 3.2L13 4.6" />
                        </svg>
                      </span>
                      <span className="ui-pipe__name">
                        <span className="ui-pipe__nm">Smart Alarm WS/FCM</span>
                      </span>
                      <code className="ui-pipe__cmd">entityId: 88291044</code>
                      <span className="ui-pipe__time">0ms</span>
                      <span className="ui-pipe__bar">
                        <i />
                      </span>
                    </li>
                    <li className="ui-pipe__step is-done" data-step="push">
                      <span className="ui-pipe__ico" aria-hidden="true">
                        <svg viewBox="0 0 16 16">
                          <path d="m3 8.4 3.2 3.2L13 4.6" />
                        </svg>
                      </span>
                      <span className="ui-pipe__name">
                        <span className="ui-pipe__nm">Telegram + MTProto Call</span>
                      </span>
                      <code className="ui-pipe__cmd">phone.requestCall</code>
                      <span className="ui-pipe__time">15s delay</span>
                      <span className="ui-pipe__bar">
                        <i />
                      </span>
                    </li>
                    <li className="ui-pipe__step is-run" data-step="turrets">
                      <span className="ui-pipe__ico" aria-hidden="true">
                        <svg viewBox="0 0 16 16">
                          <path d="m3 8.4 3.2 3.2L13 4.6" />
                        </svg>
                      </span>
                      <span className="ui-pipe__name">
                        <span className="ui-pipe__nm">Group Toggle: turrets</span>
                      </span>
                      <code className="ui-pipe__cmd">setEntityValue(true)</code>
                      <span className="ui-pipe__time">140ms</span>
                      <span className="ui-pipe__bar">
                        <i />
                      </span>
                    </li>
                    <li className="ui-pipe__step" data-step="tc">
                      <span className="ui-pipe__ico" aria-hidden="true">
                        <svg viewBox="0 0 16 16">
                          <path d="m3 8.4 3.2 3.2L13 4.6" />
                        </svg>
                      </span>
                      <span className="ui-pipe__name">
                        <span className="ui-pipe__nm">Storage Monitor Snapshot</span>
                      </span>
                      <code className="ui-pipe__cmd">burn_rate 24h</code>
                      <span className="ui-pipe__time">5m tick</span>
                      <span className="ui-pipe__bar">
                        <i />
                      </span>
                    </li>
                  </ol>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="section bg-mist g2" id="features" aria-labelledby="features-h">
          <div className="wrap">
            <div className="group">
              <div className="section-head">
                <h2 id="features-h">
                  {t.features.h2} <span className="muted">{t.features.muted}</span>
                </h2>
              </div>
              <div className="grid">
                <article className="card card--row card--open span-6">
                  <h3>{t.features.items[0].title}</h3>
                  <p>{t.features.items[0].desc}</p>
                  <div className="panel">
                    <div className="stage">
                      <div className="ui ui-notify" data-ui="notify">
                        <ul className="ui-notify__list" data-notify-list>
                          <li className="ui-note">
                            <span className="ui-agent ui-note__av" aria-hidden="true" />
                            <span className="ui-note__text">
                              <span className="ui-note__title">
                                Smart Alarm · Roof<time>now</time>
                              </span>
                              <span className="ui-note__body">Ring call queued · tap ACK to silence</span>
                            </span>
                          </li>
                          <li className="ui-note">
                            <span className="ui-avatar ui-note__av" data-tone="2">TC</span>
                            <span className="ui-note__text">
                              <span className="ui-note__title">
                                Cupboard Low<time>2m</time>
                              </span>
                              <span className="ui-note__body">1.8h Stone left at 24h burn rate</span>
                            </span>
                          </li>
                        </ul>
                      </div>
                    </div>
                  </div>
                </article>
                <article className="card card--row card--open span-6">
                  <h3>{t.features.items[1].title}</h3>
                  <p>{t.features.items[1].desc}</p>
                  <div className="panel">
                    <div className="stage">
                      <div className="ui ui-panel ui-toggles" data-ui="toggles">
                        <div className="ui-head">
                          <div className="ui-title">IF → THEN Rules</div>
                          <span className="ui-spacer" />
                          <div className="ui-meta">3 active</div>
                        </div>
                        <ul className="ui-toggles__list">
                          <li className="ui-tg">
                            <span className="ui-tg__text">
                              <span className="ui-tg__label">Smart Alarm → Sam Sites ON</span>
                            </span>
                            <span className="ui-switch is-on" aria-hidden="true">
                              <i />
                            </span>
                          </li>
                          <li className="ui-tg">
                            <span className="ui-tg__text">
                              <span className="ui-tg__label">TC &lt; 2h → External Lights ON</span>
                            </span>
                            <span className="ui-switch is-on" aria-hidden="true">
                              <i />
                            </span>
                          </li>
                        </ul>
                      </div>
                    </div>
                  </div>
                </article>
              </div>
            </div>
            <div className="grid">
              <article className="card card--row card--open span-6">
                <h3>{t.features.items[2].title}</h3>
                <p>{t.features.items[2].desc}</p>
                <div className="panel">
                  <div className="stage">
                    <div className="ui ui-panel ui-stat" data-ui="stat">
                      <div className="ui-stat__head">
                        <div className="ui-stat__top">
                          <span className="ui-stat__label">Map Pins &amp; Vending Alerts</span>
                          <span className="ui-stat__range">Live 15s</span>
                        </div>
                        <div className="ui-stat__line">
                          <span className="ui-stat__num">24/7</span>
                          <span className="ui-stat__sub">Teammates · Deaths · Cargo · Shops</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </article>
              <article className="card card--row card--open span-6">
                <h3>{t.features.items[3].title}</h3>
                <p>{t.features.items[3].desc}</p>
                <div className="panel">
                  <div className="stage">
                    <div
                      style={{
                        position: 'relative',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 24,
                        flexWrap: 'wrap',
                      }}
                    >
                      <img className="ic ic-40" src="/assets/icons/telegram.svg" alt="Telegram" width="40" height="40" />
                      <img className="ic ic-40" src="/assets/icons/steam.svg" alt="Steam" width="40" height="40" />
                      <img className="ic ic-40" src="/assets/icons/windows.svg" alt="Windows" width="40" height="40" />
                      <img className="ic ic-40" src="/assets/icons/rust.svg" alt="Rust" width="40" height="40" />
                    </div>
                  </div>
                </div>
              </article>
            </div>
          </div>
        </section>

        <section className="section" id="pricing" aria-labelledby="pricing-h">
          <div className="wrap">
            <div className="section-head rc-pricing-head">
              <div>
                <h2 id="pricing-h">
                  {t.pricing.h2} <span className="muted">{t.pricing.muted}</span>
                </h2>
              </div>
              <div className="rc-controls">
                <div className="rc-seg" role="group" aria-label="Billing period">
                  {t.pricing.periods.map((p) => (
                    <button
                      key={p.days}
                      type="button"
                      aria-pressed={periodDays === p.days}
                      onClick={() => setPeriodDays(p.days as 14 | 30 | 90)}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <div className="rc-seg" role="group" aria-label="Currency switcher">
                  <button type="button" aria-pressed={currency === 'rub'} onClick={() => setCurrency('rub')}>
                    ₽ RUB
                  </button>
                  <button type="button" aria-pressed={currency === 'usd'} onClick={() => setCurrency('usd')}>
                    $ USD
                  </button>
                </div>
              </div>
            </div>

            <div className="grid" style={{ marginTop: 24 }}>
              {t.pricing.cards.map((c) => {
                const isFree = c.tier === 'free';
                const price = isFree
                  ? currency === 'rub'
                    ? { main: c.priceRub, alt: c.priceUsd }
                    : { main: c.priceUsd, alt: c.priceRub }
                  : getPriceLabel(c.tier as 'pro' | 'clan');
                const isFeatured = c.tier === 'pro';
                return (
                  <article key={c.tier} className={`rc-plan-card span-4${isFeatured ? ' is-featured' : ''}`}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <h3>{c.name}</h3>
                      {isFeatured && <span className="badge">{t.pricing.popular}</span>}
                    </div>
                    <p style={{ margin: 0 }}>{c.who}</p>
                    <div>
                      <div className="rc-plan-price">{price.main}</div>
                      <div className="t-small muted">
                        {price.alt} · {isFree ? '∞' : `${periodDays}d`}
                      </div>
                    </div>
                    <a
                      href="#cabinet"
                      onClick={() => {
                        if (!isFree) setSelectedTier(c.tier as 'pro' | 'clan');
                      }}
                      className={`btn ${isFeatured ? 'btn--primary' : 'btn--secondary'}`}
                      style={{ width: '100%', justifyContent: 'center' }}
                    >
                      {c.cta}
                    </a>
                    <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 6, fontSize: 15 }}>
                      {c.list.map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ul>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        <section className="section" id="cabinet" aria-labelledby="cabinet-h" data-moment="iris-opens">
          <div className="wrap">
            <div className="grid">
              <div className="span-5">
                <h2 id="cabinet-h">
                  {t.cabinet.h2} <span className="muted">{t.cabinet.muted}</span>
                </h2>
              </div>
              <div className="span-6 start-7">
                <div className="rc-icon-strip" style={{ marginTop: 0 }}>
                  <img className="ic ic-24" src="/assets/icons/telegram.svg" alt="Telegram" width="24" height="24" />
                  <img
                    className="ic ic-24"
                    src="/assets/icons/steam.svg"
                    alt="Steam"
                    width="24"
                    height="24"
                    style={{ filter: 'brightness(0) invert(1)' }}
                  />
                  <img className="ic ic-24" src="/assets/icons/windows.svg" alt="Windows" width="24" height="24" />
                  <img
                    className="ic ic-24"
                    src="/assets/icons/rust.svg"
                    alt="Rust"
                    width="24"
                    height="24"
                    style={{ filter: 'brightness(0) invert(1)' }}
                  />
                </div>
              </div>
            </div>

            <div className="rc-cabinet-grid">
              <div className="rc-box">
                <h3>{t.cabinet.authTitle}</h3>
                <p>{t.cabinet.authDesc}</p>

                {profileQuery.data ? (
                  <>
                    <div className="rc-provider-row">
                      <div className="rc-provider-meta">
                        <img className="ic ic-24" src="/assets/icons/telegram.svg" alt="Telegram" width="24" height="24" />
                        <div>
                          <div>Telegram</div>
                          <small className="muted">
                            {profileQuery.data.linkedProviders.telegram
                              ? `${t.cabinet.connected}: ${profileQuery.data.telegramId}`
                              : t.cabinet.notConnected}
                          </small>
                        </div>
                      </div>
                      {!profileQuery.data.linkedProviders.telegram && <span className="rc-chip">/pair_pc</span>}
                    </div>

                    <div className="rc-provider-row">
                      <div className="rc-provider-meta">
                        <img className="ic ic-24" src="/assets/icons/steam.svg" alt="Steam" width="24" height="24" />
                        <div>
                          <div>Steam</div>
                          <small className="muted">
                            {profileQuery.data.linkedProviders.steam
                              ? `${t.cabinet.connected}: ${profileQuery.data.steamId64}`
                              : t.cabinet.notConnected}
                          </small>
                        </div>
                      </div>
                      {!profileQuery.data.linkedProviders.steam && (
                        <a className="btn btn--secondary" href={steamHref}>
                          {t.cabinet.linkSteamBtn}
                        </a>
                      )}
                    </div>

                    {!profileQuery.data.linkedProviders.telegram && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (/^\d{6}$/.test(tgCode.trim())) tgCodeMutation.mutate();
                        }}
                      >
                        <label className="rc-field-label" htmlFor="tg-code-input">
                          {t.cabinet.tgCodeLabel}
                        </label>
                        <div className="rc-input-row">
                          <input
                            id="tg-code-input"
                            className="rc-input"
                            value={tgCode}
                            onChange={(e) => setTgCode(e.target.value)}
                            placeholder="482910"
                            maxLength={6}
                          />
                          <button type="submit" className="btn btn--secondary" disabled={tgCodeMutation.isPending}>
                            {t.cabinet.linkTgBtn}
                          </button>
                        </div>
                      </form>
                    )}

                    <div className="rc-provider-row">
                      <div>
                        <div>
                          Tier: <strong>{profileQuery.data.subscription.tier.toUpperCase()}</strong>
                        </div>
                        <small className="muted">ID: {profileQuery.data.userId}</small>
                      </div>
                      <button
                        type="button"
                        className="btn btn--secondary"
                        onClick={() => {
                          localStorage.removeItem(WEB_TOKEN_KEY);
                          setWebToken('');
                        }}
                      >
                        {t.cabinet.logoutBtn}
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="btn-row">
                      <a className="btn btn--primary" href={steamHref}>
                        <img className="ic ic-24" src="/assets/icons/steam.svg" alt="" width="20" height="20" />
                        {t.cabinet.steamBtn}
                      </a>
                    </div>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (/^\d{6}$/.test(tgCode.trim())) tgCodeMutation.mutate();
                      }}
                    >
                      <label className="rc-field-label" htmlFor="tg-code-input">
                        {t.cabinet.tgCodeLabel}
                      </label>
                      <div className="rc-input-row">
                        <input
                          id="tg-code-input"
                          className="rc-input"
                          value={tgCode}
                          onChange={(e) => setTgCode(e.target.value)}
                          placeholder="482910"
                          maxLength={6}
                        />
                        <button type="submit" className="btn btn--secondary" disabled={tgCodeMutation.isPending}>
                          {t.cabinet.tgCodeBtn}
                        </button>
                      </div>
                    </form>
                    <div ref={widgetRef} />
                  </>
                )}

                {authFeedback && <p className="rc-status-line">{authFeedback}</p>}
                {authError && <p className="rc-err-line">{authError}</p>}
              </div>

              <div className="rc-box">
                <h3>{t.cabinet.payTitle}</h3>
                <p>{t.cabinet.payDesc}</p>

                <div className="rc-controls">
                  <div className="rc-seg">
                    <button type="button" aria-pressed={selectedTier === 'pro'} onClick={() => setSelectedTier('pro')}>
                      PRO ({getPriceLabel('pro').main})
                    </button>
                    <button type="button" aria-pressed={selectedTier === 'clan'} onClick={() => setSelectedTier('clan')}>
                      CLAN ({getPriceLabel('clan').main})
                    </button>
                  </div>
                </div>

                <div className="btn-row">
                  <button
                    type="button"
                    className="btn btn--primary"
                    disabled={!webToken || checkoutMutation.isPending}
                    onClick={() => checkoutMutation.mutate()}
                  >
                    {plansQuery.data?.directPaymentEnabled ? t.cabinet.buyDirectBtn : t.cabinet.buyFunpayBtn}
                  </button>
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (webToken && licenseCode.trim()) activateKeyMutation.mutate();
                  }}
                >
                  <label className="rc-field-label" htmlFor="license-code-input">
                    {t.cabinet.keyLabel}
                  </label>
                  <div className="rc-input-row">
                    <input
                      id="license-code-input"
                      className="rc-input"
                      value={licenseCode}
                      onChange={(e) => setLicenseCode(e.target.value.toUpperCase())}
                      placeholder={t.cabinet.keyPlaceholder}
                    />
                    <button
                      type="submit"
                      className="btn btn--secondary"
                      disabled={!webToken || !licenseCode.trim() || activateKeyMutation.isPending}
                    >
                      {t.cabinet.activateBtn}
                    </button>
                  </div>
                </form>

                {subFeedback && <p className="rc-status-line">{subFeedback}</p>}
                {subError && <p className="rc-err-line">{subError}</p>}
              </div>
            </div>
          </div>
        </section>

        <section className="section" id="faq" aria-labelledby="faq-h">
          <div className="wrap">
            <div className="grid">
              <div className="span-5 rc-col-left">
                <h2 id="faq-h">{t.faq.h2}</h2>
                <p>{t.faq.sub}</p>
                <a className="btn btn--secondary" href="#pricing">
                  {t.faq.cta}
                </a>
                <div className="rc-icon-strip">
                  <img className="ic ic-24" src="/assets/icons/telegram.svg" alt="Telegram" width="24" height="24" />
                  <img className="ic ic-24" src="/assets/icons/steam.svg" alt="Steam" width="24" height="24" style={{ filter: 'brightness(0) invert(1)' }} />
                  <img className="ic ic-24" src="/assets/icons/windows.svg" alt="Windows" width="24" height="24" />
                </div>
              </div>
              <div className="faq span-6 start-7">
                {t.faq.items.map((item) => (
                  <div className="faq__item" key={item.q}>
                    <h3>{item.q}</h3>
                    <p>{item.a}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="footer closing" id="contact" aria-labelledby="close-h">
        <div className="wrap">
          <div className="closing__cta close--word">
            <div className="section-head--split">
              <div>
                <h2 id="close-h">{t.footer.closeH}</h2>
                <p className="t-lead">{t.footer.closeP}</p>
              </div>
              <a className="btn btn--primary" href="#pricing">
                {t.footer.closeCta}
                <svg className="m-arrow" viewBox="0 0 12 12" aria-hidden="true">
                  <path className="m-arrow__stem" d="M1 6h8" />
                  <path className="m-arrow__head" d="M4.5 2.5 8 6l-3.5 3.5" />
                </svg>
              </a>
            </div>
            <p className="close__word" aria-hidden="true">
              Rust Companion
            </p>
          </div>
          <div className="closing__links">
            <div className="grid">
              <div className="span-4 rc-col-left">
                <a className="rc-footer-brand" href="#top">
                  <span className="mark mark--initial" aria-hidden="true">
                    R
                  </span>
                  Rust Companion
                </a>
                <p className="footer__lede">{t.footer.lede}</p>
              </div>
              <div className="span-3 footer__col">
                <h3>{t.nav.product}</h3>
                <ul>
                  <li>
                    <a href="#product">{t.nav.product}</a>
                  </li>
                  <li>
                    <a href="#features">{t.nav.features}</a>
                  </li>
                </ul>
              </div>
              <div className="span-3 footer__col">
                <h3>{t.nav.pricing}</h3>
                <ul>
                  <li>
                    <a href="#pricing">{t.nav.pricing}</a>
                  </li>
                  <li>
                    <a href="#cabinet">{t.nav.login}</a>
                  </li>
                </ul>
              </div>
              <div className="span-2 footer__col">
                <h3>{t.nav.faq}</h3>
                <ul>
                  <li>
                    <a href="#faq">{t.nav.faq}</a>
                  </li>
                </ul>
              </div>
            </div>
            <div className="footer__legal">
              <span>&copy; 2026 Rust Companion</span>
            </div>
          </div>
        </div>
      </footer>
      <nav className="actionbar" aria-label="Quick actions">
        <a className="btn btn--primary" href="#pricing">
          {t.nav.cta}
        </a>
      </nav>
    </>
  );
}
