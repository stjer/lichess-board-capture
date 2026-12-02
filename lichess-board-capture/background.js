// lichess.org 에서만 동작하도록 모든 진입점에서 URL을 검사합니다.
const isLichess = (url) => {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && u.hostname === 'lichess.org';
  } catch (e) {
    return false;
  }
};

// 화면 캡처는 background에서만 가능
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === 'capture') {
    if (!sender.tab || !isLichess(sender.tab.url)) {
      sendResponse({ error: 'lichess.org 에서만 사용할 수 있어요.' });
      return false;
    }
    chrome.tabs
      .captureVisibleTab(sender.tab.windowId, { format: 'png' })
      .then((url) => sendResponse({ url }))
      .catch((e) => sendResponse({ error: String((e && e.message) || e) }));
    return true;
  }
});

async function inject(tabId) {
  await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
}

// content script가 없는 탭(확장 설치 전에 열린 탭 등)이면 주입 후 재시도
async function send(tab, type) {
  // 단축키 이벤트는 tab 이 비어 있거나 url 이 없을 수 있어 현재 활성 탭으로 보완
  if (!tab || tab.id == null) {
    const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    tab = t;
  }
  if (!tab || tab.id == null) return;
  if (!tab.url) {
    try { tab = await chrome.tabs.get(tab.id); } catch (e) { return; }
  }
  if (!isLichess(tab.url)) return;

  try {
    await chrome.tabs.sendMessage(tab.id, { type });
  } catch (e) {
    try {
      await inject(tab.id);
      await new Promise((r) => setTimeout(r, 150));
      await chrome.tabs.sendMessage(tab.id, { type });
    } catch (e2) {
      console.warn('[Lichess Board Capture] 이 탭에서는 실행할 수 없어요:', e2);
      chrome.action.setBadgeText({ text: '!', tabId: tab.id });
      chrome.action.setBadgeBackgroundColor({ color: '#b3261e', tabId: tab.id });
      setTimeout(() => chrome.action.setBadgeText({ text: '', tabId: tab.id }), 2500);
    }
  }
}

// 아이콘 활성/비활성을 탭 단위로 직접 갱신 (페이지 이동·SPA 전환 대응)
async function refreshAction(tabId, url) {
  try {
    if (isLichess(url)) await chrome.action.enable(tabId);
    else await chrome.action.disable(tabId);
  } catch (e) {}
}
chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.url || info.status) refreshAction(tabId, tab.url);
});
chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  try { const t = await chrome.tabs.get(tabId); refreshAction(tabId, t.url); } catch (e) {}
});
// 서비스 워커가 깨어날 때마다 현재 열린 탭 상태를 다시 맞춤
(async () => {
  try {
    chrome.action.disable();
    const tabs = await chrome.tabs.query({});
    tabs.forEach((t) => refreshAction(t.id, t.url));
  } catch (e) {}
})();

// 설치/업데이트 시: lichess.org 에서만 아이콘 표시 + 열려 있는 lichess 탭에 주입
chrome.runtime.onInstalled.addListener(async () => {
  chrome.declarativeContent.onPageChanged.removeRules(undefined, () => {
    chrome.declarativeContent.onPageChanged.addRules([
      {
        conditions: [
          new chrome.declarativeContent.PageStateMatcher({
            pageUrl: { hostEquals: 'lichess.org', schemes: ['https'] },
          }),
        ],
        actions: [new chrome.declarativeContent.ShowAction()],
      },
    ]);
  });

  const tabs = await chrome.tabs.query({ url: 'https://lichess.org/*' });
  for (const t of tabs) {
    try { await inject(t.id); } catch (e) {}
  }
});

chrome.action.onClicked.addListener((tab) => send(tab, 'copy'));

chrome.commands.onCommand.addListener((command, tab) => {
  if (command === 'copy-board') send(tab, 'copy');
  if (command === 'save-board') send(tab, 'save');
});
