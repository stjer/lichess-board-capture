(() => {
  'use strict';
  if (window.__lichessBoardCapture) return;
  window.__lichessBoardCapture = true;
  console.log('[Lichess Board Capture] loaded');

  // lichess.org 에서만 동작
  if (location.hostname !== 'lichess.org') return;

  const DEFAULTS = { position: 'right', showCopy: true, showSave: true };
  let settings = { ...DEFAULTS };

  // 이전 버전이 남긴 UI 제거
  ['lbc-panel', 'lbc-toast'].forEach((id) => {
    const old = document.getElementById(id);
    if (old) old.remove();
  });

  // <div class="cg-wrap"><cg-container><cg-board> — cg-board = 8x8 칸 전체
  const findBoard = () =>
    document.querySelector('.main-board cg-board') ||
    document.querySelector('.analyse__board cg-board') ||
    document.querySelector('cg-board');

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const raf = () => new Promise((r) => requestAnimationFrame(() => r()));

  let panel = null;
  let toastEl = null;
  let toastTimer = null;

  /* ---------- UI ---------- */
  function placeSide(el, bottom) {
    el.style.bottom = bottom;
    if (settings.position === 'left') {
      el.style.left = '16px';
      el.style.right = 'auto';
    } else {
      el.style.right = '16px';
      el.style.left = 'auto';
    }
  }

  function toast(msg, isError) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.id = 'lbc-toast';
      Object.assign(toastEl.style, {
        position: 'fixed', zIndex: 2147483647,
        padding: '8px 14px', borderRadius: '8px', font: '14px sans-serif',
        color: '#fff', boxShadow: '0 2px 8px rgba(0,0,0,.4)', maxWidth: '320px',
      });
      document.documentElement.appendChild(toastEl);
    }
    placeSide(toastEl, '64px');
    toastEl.textContent = msg;
    toastEl.style.background = isError ? '#b3261e' : '#2e7d32';
    toastEl.style.visibility = 'visible';
    toastEl.style.display = 'block';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (toastEl.style.display = 'none'), 2500);
  }

  function ensurePanel() {
    if (panel) return;
    panel = document.createElement('div');
    panel.id = 'lbc-panel';
    Object.assign(panel.style, {
      position: 'fixed', zIndex: 2147483646, display: 'none', gap: '6px',
    });
    document.documentElement.appendChild(panel);
  }

  function makeButton(label, title, fn) {
    const b = document.createElement('button');
    b.textContent = label;
    b.title = title;
    Object.assign(b.style, {
      padding: '6px 12px', border: '1px solid #555', borderRadius: '8px',
      background: '#262421', color: '#eee', font: '13px sans-serif',
      cursor: 'pointer', opacity: '.85',
    });
    b.onmouseenter = () => (b.style.opacity = '1');
    b.onmouseleave = () => (b.style.opacity = '.85');
    b.onclick = fn;
    return b;
  }

  // 설정(위치·표시할 버튼)을 UI에 반영
  function applySettings() {
    ensurePanel();
    panel.textContent = '';
    if (settings.showCopy)
      panel.appendChild(makeButton('📋 복사', '이미지 복사 (Alt+Shift+C)', () => run('copy')));
    if (settings.showSave)
      panel.appendChild(makeButton('💾 저장', 'PNG 저장 (Alt+Shift+S)', () => run('save')));
    placeSide(panel, '16px');
    if (toastEl) placeSide(toastEl, '64px');
    syncPanel();
  }

  // 체스판이 있고, 켜 둔 버튼이 하나라도 있을 때만 표시
  function syncPanel() {
    ensurePanel();
    const any = settings.showCopy || settings.showSave;
    panel.style.display = findBoard() && any ? 'flex' : 'none';
  }

  let syncTimer = null;
  new MutationObserver(() => {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(syncPanel, 300);
  }).observe(document.body, { childList: true, subtree: true });

  /* ---------- 설정 로드/감시 ---------- */
  try {
    chrome.storage.sync.get(DEFAULTS).then((s) => {
      settings = { ...DEFAULTS, ...s };
      applySettings();
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'sync') return;
      for (const k of Object.keys(changes)) {
        if (k in DEFAULTS) settings[k] = changes[k].newValue;
      }
      applySettings();
    });
  } catch (e) {
    console.warn('[Lichess Board Capture] 설정을 불러오지 못했어요:', e);
  }
  applySettings();

  /* ---------- 캡처 ---------- */
  function loadImage(src) {
    return new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => res(img);
      img.onerror = () => rej(new Error('캡처 이미지를 불러오지 못했어요.'));
      img.src = src;
    });
  }

  async function captureBoardBlob() {
    const board = findBoard();
    if (!board) throw new Error('체스판을 찾을 수 없어요.');

    board.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    if (panel) panel.style.visibility = 'hidden';
    if (toastEl) toastEl.style.visibility = 'hidden';
    await raf(); await raf(); await sleep(120);

    try {
      // 보드(8x8)의 좌상단 모서리 ~ 우하단 모서리
      const r = board.getBoundingClientRect();
      if (r.width < 10 || r.height < 10) throw new Error('체스판 크기를 읽지 못했어요.');

      // 응답이 안 오면 busy 잠금이 풀리지 않으므로 타임아웃을 둠
      const res = await Promise.race([
        chrome.runtime.sendMessage({ type: 'capture' }),
        new Promise((_, rej) => setTimeout(() => rej(new Error('캡처 응답 시간 초과')), 8000)),
      ]);
      if (!res || res.error) throw new Error((res && res.error) || '화면 캡처 실패');

      const img = await loadImage(res.url);
      const scale = img.naturalWidth / window.innerWidth; // devicePixelRatio·줌 반영

      const x0 = Math.max(0, Math.round(r.left * scale));
      const y0 = Math.max(0, Math.round(r.top * scale));
      const x1 = Math.min(img.naturalWidth, Math.round(r.right * scale));
      const y1 = Math.min(img.naturalHeight, Math.round(r.bottom * scale));
      const sw = x1 - x0, sh = y1 - y0;
      if (sw <= 0 || sh <= 0) throw new Error('체스판이 화면 밖에 있어요.');

      const canvas = document.createElement('canvas');
      canvas.width = sw;
      canvas.height = sh;
      canvas.getContext('2d').drawImage(img, x0, y0, sw, sh, 0, 0, sw, sh);
      return await new Promise((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG 변환 실패'))), 'image/png')
      );
    } finally {
      if (panel) panel.style.visibility = 'visible';
      if (toastEl) toastEl.style.visibility = 'visible';
    }
  }

  function download(blob) {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    const name = `lichess-analysis-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.png`;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    return name;
  }

  // 단축키로 실행하면 페이지에 포커스가 없을 수 있어, 실패 시 포커스를 주고 한 번 더 시도
  async function writeClipboard(blob) {
    const item = () => [new ClipboardItem({ 'image/png': blob })];
    try {
      await navigator.clipboard.write(item());
    } catch (e) {
      window.focus();
      await sleep(80);
      await navigator.clipboard.write(item());
    }
  }

  let busy = false;
  async function run(mode) {
    if (busy) return;
    busy = true;
    try {
      const blob = await captureBoardBlob();
      if (mode === 'copy') {
        try {
          await writeClipboard(blob);
          toast('클립보드에 복사했어요 ✔');
        } catch (e) {
          const name = download(blob);
          toast('복사 권한 문제로 파일로 저장했어요: ' + name, true);
        }
      } else {
        toast('저장했어요 ✔ ' + download(blob));
      }
    } catch (e) {
      toast(e.message || String(e), true);
    } finally {
      busy = false;
    }
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && (msg.type === 'copy' || msg.type === 'save')) run(msg.type);
  });
})();
