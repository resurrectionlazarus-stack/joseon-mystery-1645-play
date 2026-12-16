// 엔진 보조 — DOM 도우미, 수명 범위(scope), 타자기, 글자 맞춤.
// 최상위에서 DOM을 만지지 않는다. 모든 접근은 함수 안에서만.

const SVG_NS = 'http://www.w3.org/2000/svg';

export function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

export function clear(node) {
  if (!node) return;
  while (node.firstChild) node.removeChild(node.firstChild);
}

export function button(cls, label) {
  const b = el('button', cls, label);
  b.type = 'button';
  return b;
}

// 선으로만 그린 작은 아이콘. d 는 path 데이터 배열.
export function lineIcon(paths, cls) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', cls || 'j-icon');
  for (const d of paths) {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    svg.appendChild(p);
  }
  return svg;
}

// 받지 못한 그림을 다른 그림으로 바꾸는 손(engine.js 가 건다). 게임이 닫히면 비운다.
let mendArt = null;
export function onArtError(fn) { mendArt = typeof fn === 'function' ? fn : null; }

// <svg> 안 <image> 의 두 갈래: 다 받으면 다시 그리게 하고, 받지 못하면 다른 그림으로 바꾼다.
export function watchImages(svg) {
  svg.querySelectorAll('image').forEach((im) => {
    // 아이폰 사파리: 이미 화면에 뜬 <svg> 안의 <image> 를 그제야 다 받으면 다시 그리지 않고 빈 채로 둘 때가 있다.
    // 다 받는 순간 한 번 층을 새로 세워 다시 그리게 한다(transform 만 — 다음 프레임에 되돌린다).
    // 둘 가운데 하나가 오면 나머지 귀도 함께 뗀다.
    const heard = new AbortController();
    const opts = { once: true, signal: heard.signal };
    im.addEventListener('load', () => {
      heard.abort();
      svg.style.transform = 'translateZ(0)';
      requestAnimationFrame(() => { svg.style.transform = ''; });
    }, opts);
    im.addEventListener('error', () => { heard.abort(); if (mendArt) mendArt(im); }, opts);
  });
}

// 아트 모듈이 만든 SVG 마크업(코드가 만든 문자열)을 host 에 넣고 맞춤 방식을 정한다.
export function putSvg(host, markup, fit) {
  if (!host) return;
  host.innerHTML = typeof markup === 'string' ? markup : '';
  const svg = host.querySelector('svg');
  if (svg) {
    svg.setAttribute('preserveAspectRatio', fit === 'cover' ? 'xMidYMid slice' : 'xMidYMid meet');
    svg.setAttribute('width', '100%');
    svg.setAttribute('height', '100%');
    svg.setAttribute('focusable', 'false');
    svg.setAttribute('aria-hidden', 'true');
    watchImages(svg);
  }
}

// host 안 그림(<svg> 안 <image>)이 다 받아져 풀린 뒤 cb. 그림이 없거나 이미 받아 둔 것이면 바로 부른다.
// 늦은 그림이 빈 액자로 먼저 떴다가 뒤늦게 튀어나오지 않게 — 기다림은 maxMs(기본 0.7초)까지, 그 뒤에는 그냥 띄운다.
export function whenReady(host, cb, maxMs) {
  const im = host && host.querySelector ? host.querySelector('image') : null;
  const url = im ? im.getAttribute('href') || im.getAttribute('xlink:href') || '' : '';
  if (!url || typeof Image !== 'function') { cb(); return; }
  let done = false;
  const go = () => { if (!done) { done = true; cb(); } };
  const pre = new Image();
  pre.src = url;
  if (pre.complete && pre.naturalWidth) { go(); return; }
  setTimeout(go, maxMs || 700);
  if (typeof pre.decode === 'function') pre.decode().then(go, go);
  else { pre.onload = go; pre.onerror = go; }
}

// 작은 그림 칸(궤짝 · 보상 종이 · 무대의 물건 카드): 그림을 다 받기 전에는 칸 바탕에 흐린 먹 자국과 황동 마름모를 깔아 둔다(main.css .j-art-wait) —
// 첫 로드에 빈 먹 상자로 뜨지 않게. 그림이 다 받아져 그려지면 걷는다. 받지 못하면 그대로 둔다(그 위에 다른 그림이 대신 선다).
export function markWait(host) {
  if (!host || !host.querySelector) return;
  host.classList.remove('j-art-wait');
  const im = host.querySelector('image');
  const url = im ? im.getAttribute('href') || im.getAttribute('xlink:href') || '' : '';
  if (!url || typeof Image !== 'function') return;
  const pre = new Image();
  pre.src = url;
  if (pre.complete && pre.naturalWidth) return;
  host.classList.add('j-art-wait');
  const off = () => { if (host.querySelector('image') === im) host.classList.remove('j-art-wait'); };
  im.addEventListener('load', off, { once: true });
  if (typeof pre.decode === 'function') pre.decode().then(off, () => {});
  else pre.onload = off;
}

export function fallbackSvg(assetId) {
  const safe = String(assetId || '').replace(/[^\w\-가-힣 ]/g, '').slice(0, 40);
  return '<svg xmlns="' + SVG_NS + '" viewBox="0 0 200 200">' +
    '<rect width="200" height="200" fill="#131316"/>' +
    '<rect x="16" y="16" width="168" height="168" fill="none" stroke="#8A6A38" stroke-width="1.2"/>' +
    '<circle cx="100" cy="92" r="40" fill="#1E2D2F" stroke="#D4A359" stroke-width="1"/>' +
    '<text x="100" y="168" fill="#B9AE99" font-size="10" text-anchor="middle">' + safe + '</text></svg>';
}

export function prefersReducedMotion() {
  try {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  } catch (e) {
    return false;
  }
}

// 노드 하나, 시트 하나의 수명. dispose() 하면 타이머·rAF·리스너가 모두 사라진다.
// scope.signal — addEventListener 에 그대로 넘기면 이 범위가 끝날 때 함께 떨어진다.
export function createScope() {
  const life = new AbortController();
  const timeouts = new Set();
  const intervals = new Set();
  const rafs = new Set();
  const cleanups = [];
  let dead = false;
  const scope = {
    get dead() { return dead; },
    signal: life.signal,
    timeout(fn, ms) {
      if (dead) return 0;
      const id = setTimeout(() => { timeouts.delete(id); if (!dead) fn(); }, Math.max(0, ms || 0));
      timeouts.add(id);
      return id;
    },
    cancel(id) { clearTimeout(id); timeouts.delete(id); },
    interval(fn, ms) {
      if (dead) return 0;
      const id = setInterval(() => { if (!dead) fn(); }, ms);
      intervals.add(id);
      return id;
    },
    raf(fn) {
      if (dead) return 0;
      const id = requestAnimationFrame((t) => { rafs.delete(id); if (!dead) fn(t); });
      rafs.add(id);
      return id;
    },
    on(target, type, fn, opts) {
      if (dead || !target) return;
      target.addEventListener(type, fn, { ...(typeof opts === 'object' && opts ? opts : { capture: !!opts }), signal: life.signal });
    },
    add(fn) { if (dead) { try { fn(); } catch (e) { /* 이미 끝난 범위 */ } } else cleanups.push(fn); },
    // 멈춤을 아는 시계. isPaused() 가 참이거나 화면이 가려진 동안은 흐르지 않는다.
    ticker(durationMs, onProgress, onDone, isPaused) {
      let elapsed = 0;
      let last = Date.now();
      let finished = false;
      const id = setInterval(() => {
        const now = Date.now();
        const dt = Math.min(120, now - last);
        last = now;
        if (dead || finished) return;
        const hidden = typeof document !== 'undefined' && document.hidden;
        if (hidden || (isPaused && isPaused())) return;
        elapsed += dt;
        const p = Math.min(1, elapsed / durationMs);
        if (onProgress) onProgress(p, elapsed);
        if (p >= 1) { finished = true; clearInterval(id); intervals.delete(id); if (onDone) onDone(); }
      }, 50);
      intervals.add(id);
      return { stop() { finished = true; clearInterval(id); intervals.delete(id); }, get elapsed() { return elapsed; } };
    },
    dispose() {
      if (dead) return;
      dead = true;
      life.abort();
      timeouts.forEach((id) => clearTimeout(id));
      intervals.forEach((id) => clearInterval(id));
      rafs.forEach((id) => cancelAnimationFrame(id));
      timeouts.clear(); intervals.clear(); rafs.clear();
      while (cleanups.length) {
        const fn = cleanups.pop();
        try { fn(); } catch (e) { /* 정리 중 오류는 삼킨다 */ }
      }
    },
  };
  return scope;
}

const PAUSE_LONG = '.?!…。';
const PAUSE_SHORT = ',、;:';
const PAUSE_DASH = '—–';
const CLOSERS = '”’」』)';
const pauseOf = (ch) => (PAUSE_LONG.indexOf(ch) >= 0 ? 230 : PAUSE_SHORT.indexOf(ch) >= 0 ? 110 : PAUSE_DASH.indexOf(ch) >= 0 ? 150 : 0);
// 뜻 마디 줄바꿈(<br class="j-lb">) 바로 뒤의 글자인가 — 줄 머리에서 아주 짧게 숨을 고른다
const atLineHead = (node) => {
  let n = node;
  for (let k = 0; n && k < 2; k++, n = n.parentNode) {
    const ps = n.previousSibling;
    if (ps) return ps.nodeName === 'BR' && !!ps.classList && ps.classList.contains('j-lb');
  }
  return false;
};

// 글자 span 배열을 초당 cps 자로 드러낸다. 문장 부호 뒤에 짧게 숨을 쉰다.
// onChar(ch): 글자가 화면에 찍힐 때마다(대사의 붓 소리). 한 번에 다 보일 때는 부르지 않는다.
export function typewriter(chars, cps, scope, onDone, onChar) {
  let done = false;
  let shown = 0;
  const finish = () => {
    if (done) return;
    done = true;
    for (let i = shown; i < chars.length; i++) chars[i].classList.add('on');
    shown = chars.length;
    if (onDone) onDone();
  };
  if (!chars.length || !(cps > 0) || cps >= 900) { finish(); return { finish, get done() { return done; } }; }
  const step = 1000 / cps;
  const times = new Array(chars.length);
  let t = 0;
  // 숨은 부호 '뒤'에, 닫는 따옴표가 따라오면 그 따옴표 뒤에(.” 에서 ” 가 늦게 찍히지 않게),
  // 대사 → 서술 같은 줄 나뉨에서는 다음 글자 '앞'에 둔다(첫 낱말이 '이 … 불'로 갈라지지 않게).
  let carry = 0;
  for (let i = 0; i < chars.length; i++) {
    times[i] = t;
    const ch = chars[i].textContent || '';
    const nx = chars[i + 1];
    const nch = nx ? nx.textContent || '' : '';
    t += step;
    let pause = Math.max(carry, pauseOf(ch));
    carry = 0;
    if (nch && CLOSERS.indexOf(nch) >= 0) { carry = pause; pause = 0; }
    if (nx && nx.dataset && nx.dataset.br) pause = Math.max(pause, nx.classList && nx.classList.contains('j-br') ? 200 : 360);
    else if (nx && atLineHead(nx)) pause += 60;
    t += pause;
  }
  const t0 = Date.now();
  const frame = () => {
    if (done) return;
    const now = Date.now() - t0;
    let last = '';
    while (shown < chars.length && times[shown] <= now) { chars[shown].classList.add('on'); last = chars[shown].textContent || ''; shown++; }
    if (last && onChar) { try { onChar(last); } catch (e) { /* 무시 */ } }
    if (shown >= chars.length) finish();
    else scope.raf(frame);
  };
  scope.raf(frame);
  // rAF 가 멎는 환경(가려진 탭)에서도 끝은 난다.
  scope.timeout(() => { if (!done && typeof document !== 'undefined' && !document.hidden) finish(); }, t + 1500);
  return { finish, get done() { return done; } };
}

// box 안에서 넘치지 않을 때까지 target 의 글자 크기를 단계적으로 줄인다.
export function fitText(box, target, maxPx, minPx) {
  if (!box || !target) return maxPx;
  let size = maxPx;
  target.style.fontSize = size + 'px';
  let guard = 0;
  while (guard++ < 24 && size > minPx && (box.scrollHeight > box.clientHeight + 1 || box.scrollWidth > box.clientWidth + 1)) {
    size = Math.max(minPx, size - 1);
    target.style.fontSize = size + 'px';
  }
  return size;
}

export function px(value, fallback) {
  const n = parseFloat(value);
  return isFinite(n) ? n : fallback;
}
