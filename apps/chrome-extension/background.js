const RETURN_URL = '/app?returnUrl=rust-plus://rust-auth-session';
const LOGIN_URL = `https://companion-rust.facepunch.com/login?returnUrl=${encodeURIComponent(RETURN_URL)}`;

const seenRequests = new Set();

chrome.action.onClicked.addListener(() => {
  chrome.tabs.create({ url: LOGIN_URL });
});

function handleAuthRedirect(redirectUrl, tabId, requestId) {
  if (!redirectUrl || !redirectUrl.startsWith('rust-plus://')) return;
  if (seenRequests.has(requestId)) return;

  const query = redirectUrl.includes('?')
    ? redirectUrl.slice(redirectUrl.indexOf('?') + 1)
    : '';
  const params = new URLSearchParams(query);
  const token = params.get('token') || params.get('Token');
  const steamId = params.get('steamId') || params.get('SteamId');

  if (!token || !steamId) return;

  seenRequests.add(requestId);
  setTimeout(() => seenRequests.delete(requestId), 10000);

  const payload = JSON.stringify({ Token: token, SteamId: steamId });
  const resultUrl = `${chrome.runtime.getURL('result.html')}#${encodeURIComponent(payload)}`;

  if (typeof tabId === 'number' && tabId >= 0) {
    chrome.tabs.update(tabId, { url: resultUrl });
  } else {
    chrome.tabs.create({ url: resultUrl });
  }
}

chrome.webRequest.onBeforeRedirect.addListener(
  (details) => {
    handleAuthRedirect(details.redirectUrl, details.tabId, details.requestId);
  },
  { urls: ['https://companion-rust.facepunch.com/*'] },
);

chrome.webRequest.onHeadersReceived.addListener(
  (details) => {
    if (details.statusCode < 300 || details.statusCode >= 400) return;
    const loc = details.responseHeaders?.find(
      (h) => h.name.toLowerCase() === 'location',
    )?.value;
    handleAuthRedirect(loc, details.tabId, details.requestId);
  },
  { urls: ['https://companion-rust.facepunch.com/*'] },
  ['responseHeaders', 'extraHeaders'],
);
