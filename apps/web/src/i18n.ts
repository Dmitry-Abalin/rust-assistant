export type Lang = 'ru' | 'en';
export type Currency = 'rub' | 'usd';

export const COPY = {
  ru: {
    skip: 'Перейти к содержанию',
    nav: {
      product: 'Платформа',
      features: 'Возможности',
      pricing: 'Тарифы',
      faq: 'Вопросы',
      login: 'Кабинет',
      cta: 'Выбрать тариф',
    },
    hero: {
      h1: 'Тактический компаньон для серверов Rust',
      lead: 'Сигналы Smart Alarm, карта тиммейтов, электрика и OSINT игроков — от 199 ₽ за вайп.',
      cta: 'Выбрать тариф',
    },
    product: {
      h2: 'Единый центр базы.',
      muted: 'Серверы, турели и шкафы синхронизируются с Telegram и ПК.',
      sub: 'Управляйте переключателями, получайте прозвон при срабатывании датчиков и отслеживайте клановый онлайн из одного окна.',
    },
    features: {
      h2: 'Преимущества платформы.',
      muted: 'Четыре модуля для защиты базы и контроля карты.',
      items: [
        {
          title: 'Сигнализация Smart Alarm со звонком',
          desc: 'Мгновенный пуш в Telegram и опциональный прозвон MTProto через заданную задержку с кнопкой сброса ACK.',
        },
        {
          title: 'Сценарии и расчёт шкафа TC 24ч',
          desc: 'Правила IF → THEN включают турели при тревоге, а мониторинг тиков показывает точный остаток ресурсов в шкафу.',
        },
        {
          title: 'Карта, пины и магазины',
          desc: 'Пины живых и погибших союзников, Cargo и Heli на карте, плюс кастомные фильтры на товары в автоматах.',
        },
        {
          title: 'OSINT по F7 и оверлей',
          desc: 'Оверлей читает буфер обмена и экран без инъекций и чтения памяти (безопасно для Easy Anti-Cheat).',
        },
      ],
    },
    pricing: {
      h2: 'Тарифы',
      muted: 'Одна подписка для сайта, Mini App, бота и ПК.',
      popular: 'Популярный',
      periods: [
        { days: 14, label: '14д (Вайп)' },
        { days: 30, label: '30д' },
        { days: 90, label: '90д' },
      ],
      cards: [
        {
          tier: 'free',
          name: 'Free',
          who: 'Для старта и соло-выживания',
          priceRub: '0 ₽',
          priceUsd: '$0',
          cta: 'Открыть кабинет',
          list: [
            '1 подключённый сервер Rust+',
            'Калькуляторы рейда, гниения и генов',
            'Живая карта событий и тиммейтов',
            'Windows-оверлей с F7 OSINT',
          ],
        },
        {
          tier: 'pro',
          name: 'Pro',
          who: 'Для активной игры и защиты базы',
          cta: 'Выбрать Pro',
          list: [
            'До 5 серверов с общим доступом',
            'Прозвон Smart Alarm и сценарии IF → THEN',
            'Расчёт шкафа TC 24ч и Vending Monitor',
            'Сирена рейда и авто-сканер генов',
          ],
        },
        {
          tier: 'clan',
          name: 'Clan',
          who: 'Для кланов и координации сквада',
          cta: 'Выбрать Clan',
          list: [
            'Безлимитные серверы и соклановцы',
            'Клановые тепловые карты онлайна 24×7',
            'Приоритетный пул Rust+ без разрывов',
            'Все функции тарифа Pro включены',
          ],
        },
      ],
    },
    cabinet: {
      h2: 'Аккаунт и оплата.',
      muted: 'Привязка Telegram или Steam и активация доступа.',
      authTitle: 'Авторизация Telegram и Steam',
      authDesc: 'Войдите удобным способом и привяжите второй аккаунт в один профиль.',
      steamBtn: 'Войти через Steam',
      linkSteamBtn: 'Привязать Steam',
      tgCodeLabel: 'Код входа из @RustCompBot (/pair_pc)',
      tgCodeBtn: 'Войти по коду',
      linkTgBtn: 'Привязать Telegram',
      logoutBtn: 'Выйти',
      connected: 'Привязан',
      notConnected: 'Не привязан',
      payTitle: 'Оплата и ключ доступа',
      payDesc: 'Оплатите на FunPay или через эквайринг и активируйте ключ для всех приложений.',
      buyDirectBtn: 'Оплатить онлайн',
      buyFunpayBtn: 'Купить ключ на FunPay',
      keyLabel: 'Ключ активации подписки',
      keyPlaceholder: 'RP-PRO-30D-XXXXXXXX-YYYYYY',
      activateBtn: 'Активировать ключ',
    },
    faq: {
      h2: 'Частые вопросы',
      sub: 'Безопасность, аккаунты и продление.',
      cta: 'Перейти к тарифам',
      items: [
        {
          q: 'Безопасность Easy Anti-Cheat',
          a: 'Оверлей на Tauri v2 использует захват экрана Windows и чтение буфера обмена без чтения памяти процесса и инжекта DLL.',
        },
        {
          q: 'Синхронизация Telegram и Steam',
          a: 'Войдите через Steam OpenID или код Telegram, затем привяжите второй аккаунт в кабинете. Подписка и серверы объединяются по единому ID.',
        },
        {
          q: 'Оплата подписки на FunPay',
          a: 'Купите ключ на FunPay (или через эквайринг) и введите его в кабинете. Новые дни суммируются с текущим сроком подписки.',
        },
        {
          q: 'Расчёт шкафа TC за 24 часа',
          a: 'Воркер снимает слепки ресурсов каждые 5 минут и вычисляет реальный суточный расход по тикам списания.',
        },
      ],
    },
    footer: {
      closeH: 'Подключите сервер и защитите базу',
      closeP: 'Единая подписка для Telegram, браузера и Windows — от 199 ₽.',
      closeCta: 'Выбрать тариф',
      lede: 'Тактический SaaS-компаньон для Rust: карта, рейды, электрика и OSINT.',
    },
  },
  en: {
    skip: 'Skip to content',
    nav: {
      product: 'Platform',
      features: 'Features',
      pricing: 'Pricing',
      faq: 'Questions',
      login: 'Account',
      cta: 'Choose plan',
    },
    hero: {
      h1: 'Tactical companion for Rust servers',
      lead: 'Smart Alarm raid calls, live teammate pins, electricity rules, and player OSINT — from $2.50 per wipe.',
      cta: 'Choose plan',
    },
    product: {
      h2: 'Unified base control.',
      muted: 'Servers, turrets, and cupboards stay synced across Telegram and PC.',
      sub: 'Toggle smart switches, trigger MTProto raid calls, and monitor clan activity from one workspace.',
    },
    features: {
      h2: 'Platform capabilities.',
      muted: 'Four core modules built for raid defense and map intel.',
      items: [
        {
          title: 'Smart Alarm raid calls in Telegram',
          desc: 'Instant Telegram push alerts and optional MTProto ring-only wake-up calls with ACK stop controls.',
        },
        {
          title: 'Automation rules and 24h TC math',
          desc: 'Toggle turret groups on alarm triggers and calculate real 24h cupboard upkeep burn rate from ticks.',
        },
        {
          title: 'Live map pins and vending alerts',
          desc: 'See alive and dead squad pins on the map plus custom price and stock alerts for vending machines.',
        },
        {
          title: 'F7 player OSINT Windows overlay',
          desc: 'Tauri overlay reads clipboard and screen pixels legally — zero process hooks, safe for Easy Anti-Cheat.',
        },
      ],
    },
    pricing: {
      h2: 'Platform pricing.',
      muted: 'Access synced across Web, Mini App, Bot, and PC.',
      popular: 'Popular',
      periods: [
        { days: 14, label: '14d (Wipe)' },
        { days: 30, label: '30d' },
        { days: 90, label: '90d' },
      ],
      cards: [
        {
          tier: 'free',
          name: 'Free',
          who: 'For getting started and solo play',
          priceRub: '0 ₽',
          priceUsd: '$0',
          cta: 'Open account',
          list: [
            '1 paired Rust+ server',
            'Raid, decay, and genetics tools',
            'Live map events and teammate pins',
            'Windows F7 OSINT overlay',
          ],
        },
        {
          tier: 'pro',
          name: 'Pro',
          who: 'For active wipes and base defense',
          cta: 'Choose Pro',
          list: [
            'Up to 5 servers with squad sharing',
            'Smart Alarm calls and IF → THEN rules',
            '24h TC upkeep burn and Vending Monitor',
            'Desktop raid siren and gene scanner',
          ],
        },
        {
          tier: 'clan',
          name: 'Clan',
          who: 'For coordinated squads and clans',
          cta: 'Choose Clan',
          list: [
            'Unlimited servers and clan members',
            '24×7 clan online activity heatmaps',
            'Priority persistent Rust+ worker pool',
            'Includes all Pro features',
          ],
        },
      ],
    },
    cabinet: {
      h2: 'Account and billing.',
      muted: 'Link Telegram or Steam and activate your key.',
      authTitle: 'Telegram and Steam authorization',
      authDesc: 'Sign in with either provider and link the second account inside one profile.',
      steamBtn: 'Sign in with Steam',
      linkSteamBtn: 'Link Steam',
      tgCodeLabel: '6-digit code from @RustCompBot (/pair_pc)',
      tgCodeBtn: 'Sign in by code',
      linkTgBtn: 'Link Telegram',
      logoutBtn: 'Sign out',
      connected: 'Linked',
      notConnected: 'Not linked',
      payTitle: 'Checkout and access key',
      payDesc: 'Pay via FunPay or direct acquiring and redeem your key across every app.',
      buyDirectBtn: 'Proceed to checkout',
      buyFunpayBtn: 'Buy key on FunPay',
      keyLabel: 'Subscription license key',
      keyPlaceholder: 'RP-PRO-30D-XXXXXXXX-YYYYYY',
      activateBtn: 'Activate key',
    },
    faq: {
      h2: 'Questions and answers',
      sub: 'Safety, account linking, and renewals.',
      cta: 'View pricing plans',
      items: [
        {
          q: 'Easy Anti-Cheat safety on Windows',
          a: 'The Tauri v2 overlay only uses standard Windows screen capture and clipboard hotkeys with zero memory reads or DLL injection.',
        },
        {
          q: 'Telegram and Steam account sync',
          a: 'Sign in via Steam OpenID or Telegram code, then link the other account in your profile. Both share one user ID.',
        },
        {
          q: 'FunPay purchase and key renewal',
          a: 'Buy a signed license key on FunPay (or direct gateway) and activate it here. Days stack onto your expiration date.',
        },
        {
          q: '24-hour Tool Cupboard upkeep tracking',
          a: 'Storage Monitor snapshots run every 5 minutes to measure real hourly resource burn instead of partial timers.',
        },
      ],
    },
    footer: {
      closeH: 'Connect your server and protect the base',
      closeP: 'One subscription across Telegram, Browser, and Windows — from $2.50.',
      closeCta: 'Choose plan',
      lede: 'Tactical SaaS companion for Rust: live map, raids, automation, and OSINT.',
    },
  },
} as const;
