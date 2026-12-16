// 클린 광고 브리지 — 계약 7.3, CLAUDE.md 5장.
// 이 게임에 광고 자리는 둘뿐이고, 둘 다 플레이어가 직접 탭했을 때만 열린다.
//   HINT          퍼즐의 [루페로 힌트 보기]
//   NEXT_CHAPTER  엔딩 카드의 [짧은 쉼표 후 다음 막 열기]
// 띠 광고, 강제로 끼어드는 광고, 실패 뒤 되살리기 광고는 없다. 그 밖의 타입은 예외를 던진다.
//
// 네이티브(Capacitor) 빌드: window.Capacitor.Plugins.AdMob 의 보상형 광고를 쓴다.
//   광고 단위 ID는 앱 셸이 window.J1645_AD_UNITS = { HINT: 'ca-app-pub-…', NEXT_CHAPTER: 'ca-app-pub-…' } 로 넣는다.
//   준비·표시에 실패하면 플레이어를 막지 않고 조용히 보상을 준다.
// 웹/프리뷰: 2초짜리 조용한 '쉼표' 오버레이 뒤에 onGranted 를 정확히 한 번 부른다.
import { AudioSynth } from './audio_synth.js';

const SLOTS = Object.freeze(['HINT', 'NEXT_CHAPTER']);
const PAUSE_MS = 2000;
const FADE_MS = 260;

const COPY = {
  HINT: {
    eyebrow: '루페를 꺼내는 동안',
    line: '주머니에서 루페를 꺼내 렌즈를 소매로 닦는다. 숨을 한 번 고른다.',
  },
  NEXT_CHAPTER: {
    eyebrow: '짧은 쉼표',
    line: '등잔 심지를 조금 낮춘다. 다음 밤이 오기 전의 짧은 쉼표다.',
  },
};

const state = { busy: false };

function hasDom() {
  return typeof document !== 'undefined' && !!document.body;
}

function isNative() {
  try {
    const cap = typeof window !== 'undefined' ? window.Capacitor : null;
    return !!(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform() && cap.Plugins && cap.Plugins.AdMob);
  } catch (e) {
    return false;
  }
}

function once(fn) {
  let done = false;
  return () => {
    if (done) return;
    done = true;
    state.busy = false;
    try { if (typeof fn === 'function') fn(); } catch (e) { /* 보상 콜백의 오류가 브리지를 잠그면 안 된다 */ }
  };
}

function softTick() {
  try { AudioSynth.sfx('tick'); } catch (e) { /* 소리는 없어도 된다 */ }
}

// 웹 프리뷰용 쉼표 오버레이. 숫자 카운트다운도, 로고도, 닫기 단추도 없다.
function showPause(type, grant) {
  if (!hasDom()) { setTimeout(grant, 0); return; }
  const copy = COPY[type];
  const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const root = document.createElement('div');
  root.className = 'pf-ad';
  root.setAttribute('role', 'status');
  root.setAttribute('aria-live', 'polite');

  const card = document.createElement('div');
  card.className = 'pf-ad-card';
  const eyebrow = document.createElement('p');
  eyebrow.className = 'pf-ad-eyebrow';
  eyebrow.textContent = copy.eyebrow;
  const line = document.createElement('p');
  line.className = 'pf-ad-line';
  line.textContent = copy.line;
  const track = document.createElement('div');
  track.className = 'pf-ad-track';
  const bar = document.createElement('div');
  bar.className = 'pf-ad-bar';
  track.appendChild(bar);
  card.appendChild(eyebrow);
  card.appendChild(line);
  card.appendChild(track);
  root.appendChild(card);

  // 쉼표가 지나가는 동안 뒤의 화면이 눌리지 않게 막는다.
  const swallow = (e) => { e.preventDefault(); e.stopPropagation(); };
  ['pointerdown', 'pointerup', 'click', 'touchstart', 'touchend'].forEach((n) => root.addEventListener(n, swallow, { passive: false }));

  document.body.appendChild(root);
  const raf = typeof window.requestAnimationFrame === 'function' ? window.requestAnimationFrame.bind(window) : (f) => setTimeout(f, 16);
  raf(() => raf(() => {
    root.classList.add('pf-ad-on');
    bar.style.transitionDuration = (reduced ? 0 : PAUSE_MS) + 'ms';
    bar.classList.add('pf-ad-bar-full');
  }));

  softTick();
  const mid = setTimeout(softTick, PAUSE_MS / 2);
  setTimeout(() => {
    clearTimeout(mid);
    root.classList.remove('pf-ad-on');
    setTimeout(() => {
      if (root.parentNode) root.parentNode.removeChild(root);
      grant();
    }, reduced ? 0 : FADE_MS);
  }, PAUSE_MS);
}

// 네이티브 보상형 광고. 보상 이벤트가 왔을 때만 준다. 어디서든 실패하면 조용히 통과시킨다.
function showNative(type, grant, dismiss) {
  const AdMob = window.Capacitor.Plugins.AdMob;
  const units = (typeof window !== 'undefined' && window.J1645_AD_UNITS) || {};
  const adId = units[type];
  if (!adId) { grant(); return; }

  let rewarded = false;
  let settled = false;
  const handles = [];
  const cleanup = () => {
    handles.splice(0).forEach((h) => {
      try {
        if (h && typeof h.remove === 'function') h.remove();
        else if (h && typeof h.then === 'function') h.then((x) => x && x.remove && x.remove()).catch(() => { /* 이미 떼어진 귀다 */ });
      } catch (e) { /* 리스너 해제 실패는 무시한다 */ }
    });
  };
  const finish = (ok) => {
    if (settled) return;
    settled = true;
    cleanup();
    if (ok) grant(); else dismiss();
  };
  const on = (name, fn) => {
    try { handles.push(AdMob.addListener(name, fn)); } catch (e) { /* 리스너가 없어도 흐름은 이어진다 */ }
  };

  on('onRewardedVideoAdReward', () => { rewarded = true; });
  on('onRewardedVideoAdDismissed', () => finish(rewarded));
  on('onRewardedVideoAdFailedToLoad', () => finish(true));
  on('onRewardedVideoAdFailedToShow', () => finish(true));

  const guard = setTimeout(() => finish(true), 45000);
  Promise.resolve()
    .then(() => AdMob.prepareRewardVideoAd({ adId }))
    .then(() => AdMob.showRewardVideoAd())
    .then((item) => { if (item && (item.type || item.amount !== undefined)) rewarded = true; })
    .catch(() => { clearTimeout(guard); finish(true); });
}

export const AdBridge = {
  SLOTS,

  isNative,

  // 보상형 자리 하나를 연다. 플레이어의 탭 핸들러 안에서만 부른다.
  requestRewarded(type, onGranted, onDismissed) {
    if (typeof type !== 'string' || SLOTS.indexOf(type) === -1) {
      throw new Error('AdBridge: 허용되지 않은 광고 타입이다 — ' + String(type) + ' (HINT 또는 NEXT_CHAPTER 만 쓴다)');
    }
    if (state.busy) return false;
    state.busy = true;
    if (isNative()) {
      // 네이티브 광고가 화면을 덮는 동안 게임 소리(음악 · 보이스 · 효과음)를 죽였다가, 어느 쪽으로 끝나든 정확히 한 번 되살린다.
      let ducked = true;
      const unduck = () => {
        if (!ducked) return;
        ducked = false;
        try { AudioSynth.duck(false); } catch (e) { /* 소리가 없어도 흐름은 이어진다 */ }
      };
      const grant = once(() => { unduck(); if (typeof onGranted === 'function') onGranted(); });
      const dismiss = once(() => { unduck(); if (typeof onDismissed === 'function') onDismissed(); });
      try { AudioSynth.duck(true); } catch (e) { ducked = false; }
      try { showNative(type, grant, dismiss); } catch (e) { grant(); }
    } else {
      const grant = once(onGranted);
      showPause(type, grant);
    }
    return true;
  },
};
