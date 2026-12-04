const MINIAPP_URL = 'http://127.0.0.1:5173/';
const raw = decodeURIComponent(location.hash.slice(1) || '');
const out = document.getElementById('out');

let parsed = null;
try {
  parsed = JSON.parse(raw);
  out.value = JSON.stringify(parsed);
} catch {
  out.value = raw || 'Ошибка: пустой payload';
}

async function copyText(text, btn, doneLabel) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    out.value = text;
    out.select();
    document.execCommand('copy');
  }
  const prev = btn.textContent;
  btn.textContent = doneLabel;
  setTimeout(() => { btn.textContent = prev; }, 1500);
}

document.getElementById('copyJson').addEventListener('click', (e) => {
  if (!parsed) return;
  copyText(JSON.stringify(parsed), e.target, 'Скопировано');
});

document.getElementById('copyToken').addEventListener('click', (e) => {
  if (!parsed?.Token) return;
  copyText(parsed.Token, e.target, 'Token скопирован');
});

document.getElementById('openMiniApp').addEventListener('click', () => {
  if (!parsed) return;
  const url = `${MINIAPP_URL}#rustplus_auth=${encodeURIComponent(JSON.stringify(parsed))}`;
  window.location.href = url;
});
