(() => {
  // 확장프로그램을 다시 로드하면 이전 스크립트는 연결이 끊기므로 새로 시작
  if (window.__snapPin?.()) return;
  window.__snapPin = () => !!chrome.runtime?.id;
  document.querySelectorAll('[data-snap-pin]').forEach((n) => n.remove());

  const host = document.createElement('div');
  host.dataset.snapPin = '';
  host.style.cssText = 'all:initial;position:fixed;left:0;top:0;z-index:2147483647;';
  const root = host.attachShadow({ mode: 'closed' });
  root.innerHTML = `<style>
    .layer{position:fixed;inset:0;cursor:crosshair;user-select:none;touch-action:none}
    .shade{background:rgba(10,30,50,.35)}
    .sel{position:fixed;border:2px solid #ffb000;box-sizing:border-box;box-shadow:0 0 0 100vmax rgba(10,30,50,.35)}
    .pin{position:fixed;outline:2px solid #ffb000;box-shadow:0 8px 24px rgba(0,0,0,.3);cursor:move;touch-action:none}
    .pin img{display:block;width:100%;height:100%;pointer-events:none}
    .bar{position:absolute;right:0;bottom:100%;display:flex;gap:4px;align-items:center;padding:4px;
      background:#14283c;color:#fff;font:12px system-ui,sans-serif;white-space:nowrap;cursor:default;pointer-events:auto}
    .bar.below{bottom:auto;top:100%}
    button{all:unset;cursor:pointer;padding:3px 7px}
    button:hover,button[aria-pressed=true]{background:#ffb000;color:#14283c}
    button:focus-visible{outline:2px solid #fff}
    input[type=range]{width:70px;accent-color:#ffb000}
    button svg{display:block;width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
    .grip{position:absolute;right:-6px;bottom:-6px;width:14px;height:14px;background:#ffb000;cursor:nwse-resize}
    .through{pointer-events:none}
    .through .grip{display:none}
  </style>`;
  const mount = () => { if (!host.isConnected) document.documentElement.appendChild(host); };
  const pins = new Map(); // id -> 조각

  const el = (tag, cls, parent) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    parent?.appendChild(n);
    return n;
  };

  // 누른 채 움직이는 동작 공통 처리
  function drag(target, onStart) {
    target.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('.bar')) return;
      e.preventDefault();
      e.stopPropagation();
      const { move, end } = onStart(e);
      target.setPointerCapture(e.pointerId);
      const up = (ev) => {
        target.removeEventListener('pointermove', move);
        target.removeEventListener('pointerup', up);
        target.removeEventListener('pointercancel', up);
        end?.(ev);
      };
      target.addEventListener('pointermove', move);
      target.addEventListener('pointerup', up);
      target.addEventListener('pointercancel', up);
    });
  }

  let layer = null;
  function stop() {
    layer?.remove();
    layer = null;
    removeEventListener('keydown', onKey, true);
  }
  function onKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); stop(); }
  }

  function start() {
    if (layer) return;
    mount();
    layer = el('div', 'layer shade', root);
    addEventListener('keydown', onKey, true);
    drag(layer, (e) => {
      const x0 = e.clientX, y0 = e.clientY;
      const sel = el('div', 'sel', layer);
      layer.classList.remove('shade');
      let r = { x: x0, y: y0, w: 0, h: 0 };
      const move = (ev) => {
        r = { x: Math.min(x0, ev.clientX), y: Math.min(y0, ev.clientY),
              w: Math.abs(ev.clientX - x0), h: Math.abs(ev.clientY - y0) };
        Object.assign(sel.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' });
      };
      move(e);
      return { move, end: (ev) => {
        const cancelled = !layer || ev.type === 'pointercancel';
        stop();
        if (!cancelled && r.w > 5 && r.h > 5) capture(r);
      } };
    });
  }

  async function capture(r) {
    // 선택 화면이 완전히 사라진 뒤에 캡처
    await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
    try {
      const res = await chrome.runtime.sendMessage({ type: 'capture' });
      if (!res?.url) throw new Error(res?.error || '응답 없음');
      const img = new Image();
      img.src = res.url;
      await img.decode();
      const s = img.naturalWidth / innerWidth; // 고해상도 화면·확대 배율 보정
      const c = document.createElement('canvas');
      c.width = Math.round(r.w * s);
      c.height = Math.round(r.h * s);
      c.getContext('2d').drawImage(img, r.x * s, r.y * s, r.w * s, r.h * s, 0, 0, c.width, c.height);
      pin({ id: crypto.randomUUID(), src: c.toDataURL('image/png'), ...r, opacity: 100, through: false });
    } catch (e) {
      alert('캡처하지 못했습니다. 확장프로그램 아이콘을 눌러 다시 시도하세요.\n' + e.message);
    }
  }

  const icon = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
  const ICONS = {
    copy: icon('M9 9h11v11H9zM5 15H4V4h11v1'),
    save: icon('M12 4v11M7 10l5 5 5-5M5 20h14'),
    close: icon('M6 6l12 12M18 6L6 18'),
    done: icon('M5 13l4 4L19 7'),
    fail: icon('M12 5v9M12 19h.01'),
    pin: icon('M9 3h6l-1 7 4 4v2H6v-2l4-4zM12 16v6'),
    move: icon('M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3'),
  };

  function pin(data, shared = false) {
    mount();
    const { id, src } = data;
    const box = el('div', 'pin', root);
    const img = el('img', '', box);
    img.src = src;
    const bar = el('div', 'bar', box);
    const grip = el('div', 'grip', box);
    let { x, y, w, h, opacity, through } = data;
    const ratio = h / w;

    const place = () => {
      // 창이 작은 탭에서도 화면 안에 보이도록 표시 위치만 보정
      const left = Math.min(x, innerWidth - 40), top = Math.max(0, Math.min(y, innerHeight - 40));
      Object.assign(box.style, { left: left + 'px', top: top + 'px', width: w + 'px', height: h + 'px' });
      bar.classList.toggle('below', top < 34);
    };
    const save = async () => {
      if (!shared) return;
      try {
        await chrome.storage.local.set({ ['pin:' + id]: { id, src, x, y, w, h, opacity, through } });
      } catch {
        setShared(false);
        alert('다른 탭에 유지하지 못했습니다. 페이지를 새로고침한 뒤 다시 캡처하세요.');
      }
    };
    const forget = () => chrome.storage.local.remove('pin:' + id).catch(() => {});

    const range = el('input', '', bar);
    Object.assign(range, { type: 'range', min: 15, max: 100, title: '투명도' });
    range.oninput = () => { opacity = +range.value; img.style.opacity = opacity / 100; };
    range.onchange = save;

    const button = (html, title, fn) => {
      const b = el('button', '', bar);
      b.innerHTML = html;
      b.title = title;
      b.setAttribute('aria-label', title);
      b.onclick = () => fn(b);
      return b;
    };
    const keepBtn = button(ICONS.pin, '다른 탭에서도 유지', () => {
      setShared(!shared);
      shared ? save() : forget();
    });
    const setShared = (on) => { shared = on; keepBtn.setAttribute('aria-pressed', on); };
    setShared(shared);
    // 켜짐(기본): 드래그로 이동, 꺼짐: 클릭이 아래 페이지로 통과
    const moveBtn = button(ICONS.move, '이동 (끄면 클릭 통과)', () => { through = !through; apply(); save(); });
    button(ICONS.copy, '복사', async (b) => {
      try {
        const blob = fetchBlob(src);
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        b.innerHTML = ICONS.done;
      } catch {
        b.innerHTML = ICONS.fail;
        b.title = '복사 실패';
      }
      setTimeout(() => { b.innerHTML = ICONS.copy; b.title = '복사'; }, 1500);
    });
    button(ICONS.save, '저장', () => {
      const a = document.createElement('a');
      a.href = src;
      a.download = `snap-${Date.now()}.png`;
      a.click();
    });
    const remove = () => { box.remove(); pins.delete(id); };
    button(ICONS.close, '닫기', () => { if (shared) forget(); remove(); });

    function apply() {
      range.value = opacity;
      img.style.opacity = opacity / 100;
      box.classList.toggle('through', through);
      moveBtn.setAttribute('aria-pressed', !through);
      place();
    }

    drag(box, (e) => {
      root.appendChild(box); // 잡은 조각을 맨 앞으로
      const rect = box.getBoundingClientRect();
      x = rect.left;
      y = rect.top;
      if (e.target === grip) {
        const w0 = w;
        return { move: (ev) => { w = Math.max(40, w0 + ev.clientX - e.clientX); h = w * ratio; place(); }, end: save };
      }
      const dx = e.clientX - x, dy = e.clientY - y;
      return { move: (ev) => {
        x = Math.min(Math.max(ev.clientX - dx, 20 - w), innerWidth - 20);
        y = Math.min(Math.max(ev.clientY - dy, 0), innerHeight - 20);
        place();
      }, end: save };
    });

    apply();
    pins.set(id, {
      isShared: () => shared,
      update: (d) => { ({ x, y, w, h, opacity, through } = d); setShared(true); apply(); },
      remove,
      place,
    });
  }

  // data URL을 복사용 Blob으로 변환 (페이지의 CSP 영향을 받지 않도록 직접 디코딩)
  function fetchBlob(url) {
    const bin = atob(url.split(',')[1]);
    return new Blob([Uint8Array.from(bin, (ch) => ch.charCodeAt(0))], { type: 'image/png' });
  }

  // 저장된 유지 목록과 이 탭의 화면을 맞춤
  async function sync() {
    try {
      const all = await chrome.storage.local.get(null);
      for (const [id, p] of pins) if (p.isShared() && !all['pin:' + id]) p.remove();
      for (const d of Object.values(all)) {
        pins.has(d.id) ? pins.get(d.id).update(d) : pin(d, true);
      }
    } catch { /* 확장프로그램이 다시 로드된 경우 */ }
  }
  chrome.storage.onChanged.addListener(sync);
  addEventListener('pageshow', (e) => { if (e.persisted) sync(); });
  addEventListener('resize', () => pins.forEach((p) => p.place()));
  sync();

  chrome.runtime.onMessage.addListener((msg) => { if (msg.type === 'start') start(); });
})();
