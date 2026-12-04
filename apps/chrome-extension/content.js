(() => {
  const TARGET_RETURN_URL = '/app?returnUrl=rust-plus://rust-auth-session';
  const MINIAPP_URL = 'http://127.0.0.1:5173/';

  const params = new URLSearchParams(location.search);
  if (
    location.pathname.toLowerCase() === '/login' &&
    !params.get('returnUrl') &&
    !/openid\./i.test(location.search)
  ) {
    location.replace(`/login?returnUrl=${encodeURIComponent(TARGET_RETURN_URL)}`);
    return;
  }

  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('input[name="returnUrl"]').forEach((input) => {
      if (!input.value) input.value = TARGET_RETURN_URL;
    });
  });

  let pendingPayload = null;

  function renderOverlay(payloadObj) {
    if (!document.body) {
      pendingPayload = payloadObj;
      return;
    }

    const jsonStr = JSON.stringify(payloadObj);
    const old = document.getElementById('rustplus-token-overlay');
    if (old) old.remove();

    const box = document.createElement('div');
    box.id = 'rustplus-token-overlay';
    box.style.cssText =
      'position:fixed;top:16px;right:16px;z-index:2147483647;width:360px;' +
      'background:#1a1b26;color:#e0def4;border:1px solid #c099ff;border-radius:10px;' +
      'padding:14px;font:13px/1.4 ui-monospace,Consolas,monospace;box-shadow:0 8px 30px rgba(0,0,0,.5);';

    box.innerHTML =
      '<div style="font-weight:700;color:#c099ff;margin-bottom:8px;">Rust+ Token получен</div>' +
      '<textarea id="rp-json" readonly style="width:100%;height:76px;background:#13141c;color:#e0def4;border:1px solid #3e405b;border-radius:6px;padding:6px;box-sizing:border-box;"></textarea>' +
      '<div style="display:flex;gap:8px;margin-top:8px;">' +
      '<button id="rp-copy" style="flex:1;padding:8px;border:0;border-radius:6px;background:#c099ff;color:#16161e;font-weight:700;cursor:pointer;">Копировать</button>' +
      '<button id="rp-open" style="flex:1;padding:8px;border:1px solid #4c4f73;border-radius:6px;background:#2d2f45;color:#e0def4;cursor:pointer;">В Mini App</button>' +
      '</div>';

    document.body.appendChild(box);
    const textarea = box.querySelector('#rp-json');
    textarea.value = jsonStr;

    box.querySelector('#rp-copy').addEventListener('click', async (e) => {
      try {
        await navigator.clipboard.writeText(jsonStr);
      } catch {
        textarea.select();
        document.execCommand('copy');
      }
      e.target.textContent = 'Скопировано';
    });

    box.querySelector('#rp-open').addEventListener('click', () => {
      window.open(`${MINIAPP_URL}#rustplus_auth=${encodeURIComponent(jsonStr)}`, '_blank');
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    if (pendingPayload) {
      renderOverlay(pendingPayload);
      pendingPayload = null;
    }
  });

  const bridge = {
    postMessage(raw) {
      try {
        const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
        const token = parsed?.Token || parsed?.token;
        const steamId = parsed?.SteamId || parsed?.steamId;
        if (token && steamId) {
          renderOverlay({ Token: String(token), SteamId: String(steamId) });
        }
      } catch {}
    },
  };

  try {
    Object.defineProperty(window, 'ReactNativeWebView', {
      value: bridge,
      writable: false,
      configurable: true,
    });
  } catch {
    window.ReactNativeWebView = bridge;
  }
})();
