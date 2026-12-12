// 햅틱 브리지 — docs/CONTRACT.md §7.2
//
// 세 갈래로 떨어진다.
//   1) Capacitor Haptics 플러그인(window.Capacitor.Plugins.Haptics)이 있으면 그것을 쓴다.
//   2) 없으면 navigator.vibrate 패턴(안드로이드 브라우저).
//   3) 그것도 없으면(iOS Safari) 루트에 pf-pulse / pf-pulse-heavy 클래스를 120ms 쯤 붙여
//      화면 가장자리가 한 번 숨 쉬게 한다(src/css/platform.css). iOS 17.4 이상에서는 숨긴
//      스위치 체크박스를 눌러 시스템 틱도 함께 시도한다.
//
// 모든 호출은 예외를 삼킨다. 햅틱이 실패했다고 게임이 멈추면 안 된다.
// 모듈 최상위에서는 window / navigator / document 를 만지지 않는다(Node import 안전).

export const Haptics = (() => {
  const noop = () => {};
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  // 웹 진동 패턴(ms). [진동, 쉼, 진동, …]
  const WEB = {
    light: 10, medium: 18, heavy: 32, tick: 6,
    success: [12, 70, 22], warning: [22, 90, 22], error: [28, 60, 28, 60, 36],
  };
  // iOS 스위치 틱 횟수와 시각 펄스의 세기
  const IOS_TICKS = { light: 1, medium: 1, heavy: 2, tick: 1, success: 2, warning: 2, error: 3 };
  const HEAVY = { heavy: true, warning: true, error: true };

  const st = { enabled: true, jobs: new Set(), timers: new Set(), pulseTimer: 0, guard: false };

  const hasDom = () => typeof window !== 'undefined' && typeof document !== 'undefined';

  function capPlugin() {
    try {
      const cap = window.Capacitor;
      if (!cap || !cap.Plugins) return null;
      if (typeof cap.isPluginAvailable === 'function' && !cap.isPluginAvailable('Haptics')) return null;
      const p = cap.Plugins.Haptics;
      return p && typeof p.impact === 'function' ? p : null;
    } catch (e) { return null; }
  }

  function canVibrate() { return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function'; }

  function isIOS() {
    try {
      const ua = navigator.userAgent || '';
      return /iP(hone|ad|od)/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    } catch (e) { return false; }
  }

  // 'cap' | 'vib' | 'pulse' | 'none'
  function mode() {
    if (!hasDom()) return 'none';
    if (capPlugin()) return 'cap';
    if (canVibrate()) return 'vib';
    return 'pulse';
  }

  // 플러그인 호출: 동기 예외와 거절된 프라미스를 모두 삼킨다
  function quiet(fn) {
    try { const r = fn(); if (r && typeof r.catch === 'function') r.catch(noop); } catch (e) { /* 무시 */ }
  }

  function after(ms, fn) {
    const id = setTimeout(() => { st.timers.delete(id); fn(); }, ms);
    st.timers.add(id);
    return id;
  }

  // ── iOS Safari: 숨긴 스위치 체크박스를 눌러 시스템 틱을 얻는다(iOS 17.4+, 되는 만큼만) ──
  function guardSwitchClicks() {
    if (st.guard) return;
    st.guard = true;
    // 스위치를 누르며 생기는 합성 click 이 게임의 탭 처리기로 새어 나가지 않게 창 단계에서 삼킨다
    window.addEventListener('click', (e) => {
      const t = e.target;
      if (t && typeof t.closest === 'function' && t.closest('.pf-haptic-switch')) e.stopImmediatePropagation();
    }, true);
  }

  function switchTick() {
    try {
      guardSwitchClicks();
      const label = document.createElement('label');
      label.className = 'pf-haptic-switch';
      label.setAttribute('aria-hidden', 'true');
      label.style.display = 'none';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.setAttribute('switch', '');
      input.tabIndex = -1;
      label.appendChild(input);
      (document.head || document.documentElement).appendChild(label);
      label.click();
      if (label.parentNode) label.parentNode.removeChild(label);
    } catch (e) { /* 무시 */ }
  }

  function switchTicks(n) {
    if (!isIOS()) return;
    switchTick();
    for (let i = 1; i < n; i++) after(i * 110, switchTick);
  }

  // ── 시각 펄스: 루트에 클래스를 잠깐 붙인다 ──
  function pulse(heavy) {
    try {
      const root = document.documentElement;
      if (!root) return;
      const had = root.classList.contains('pf-pulse') || root.classList.contains('pf-pulse-heavy');
      root.classList.remove('pf-pulse', 'pf-pulse-heavy');
      if (had) void root.offsetWidth;                 // 이어 붙은 호출에서도 애니메이션이 처음부터 돌게 한다
      root.classList.add(heavy ? 'pf-pulse-heavy' : 'pf-pulse');
      clearTimeout(st.pulseTimer);
      st.pulseTimer = setTimeout(() => root.classList.remove('pf-pulse', 'pf-pulse-heavy'), heavy ? 190 : 130);
    } catch (e) { /* 무시 */ }
  }

  // ── 한 번의 햅틱 ──
  function capFire(H, kind) {
    if (kind === 'light') quiet(() => H.impact({ style: 'LIGHT' }));
    else if (kind === 'medium') quiet(() => H.impact({ style: 'MEDIUM' }));
    else if (kind === 'heavy') quiet(() => H.impact({ style: 'HEAVY' }));
    else if (kind === 'tick') {
      if (typeof H.selectionChanged === 'function') {
        quiet(() => H.selectionStart()); quiet(() => H.selectionChanged()); quiet(() => H.selectionEnd());
      } else quiet(() => H.impact({ style: 'LIGHT' }));
    } else if (typeof H.notification === 'function') quiet(() => H.notification({ type: kind.toUpperCase() }));
    else quiet(() => H.impact({ style: kind === 'success' ? 'MEDIUM' : 'HEAVY' }));
  }

  function fire(kind) {
    if (!st.enabled) return;
    try {
      const m = mode();
      if (m === 'cap') capFire(capPlugin(), kind);
      else if (m === 'vib') quiet(() => navigator.vibrate(WEB[kind]));
      else if (m === 'pulse') { switchTicks(IOS_TICKS[kind]); pulse(!!HEAVY[kind]); }
    } catch (e) { /* 무시 */ }
  }

  // ── 임의 패턴 [진동, 쉼, 진동, …] (ms) ──
  function pattern(list) {
    if (!st.enabled || !Array.isArray(list)) return;
    try {
      const seq = list.slice(0, 32).map((v) => clamp(Number(v) || 0, 0, 2000));
      if (!seq.length) return;
      const m = mode();
      if (m === 'vib') { quiet(() => navigator.vibrate(seq)); return; }
      if (m === 'none') return;
      const H = m === 'cap' ? capPlugin() : null;
      let at = 0;
      seq.forEach((ms, i) => {
        if (i % 2 === 0 && ms > 0) {
          const hit = () => {
            if (!st.enabled) return;
            if (H) {
              if (ms <= 40 || typeof H.vibrate !== 'function') quiet(() => H.impact({ style: ms <= 14 ? 'LIGHT' : ms <= 28 ? 'MEDIUM' : 'HEAVY' }));
              else quiet(() => H.vibrate({ duration: ms }));
            } else { if (i === 0) switchTicks(1); pulse(ms >= 28); }
          };
          if (at === 0) hit(); else after(at, hit);
        }
        at += ms;
      });
    } catch (e) { /* 무시 */ }
  }

  // ── 심장 박동: bpm 으로 lub-dub 을 되풀이한다. durationMs 가 지나거나 stop() 을 부르면 멈춘다 ──
  function heartbeat(bpm, durationMs) {
    try {
      const b = Number(bpm), m = mode();
      if (!st.enabled || !(b > 0) || m === 'none') return noop;
      const period = 60000 / clamp(b, 30, 220), gap = Math.round(clamp(period * 0.3, 90, 260));
      const job = { alive: true, beat: 0, end: 0, n: 0, t0: Date.now() };
      const stop = () => {
        if (!job.alive) return;
        job.alive = false;
        clearTimeout(job.beat); clearTimeout(job.end);
        st.jobs.delete(job);
        if (m === 'vib') quiet(() => navigator.vibrate(0));
      };
      const lubDub = () => {
        if (m === 'cap') {
          const H = capPlugin();
          if (!H) return;
          quiet(() => H.impact({ style: b >= 110 ? 'HEAVY' : 'MEDIUM' }));
          after(gap, () => { if (job.alive && st.enabled) quiet(() => H.impact({ style: 'LIGHT' })); });
        } else if (m === 'vib') quiet(() => navigator.vibrate([20, Math.max(40, gap - 20), 12]));
        else pulse(false);
      };
      const tick = () => {
        if (!job.alive) return;
        if (!document.hidden) lubDub();
        job.n += 1;
        job.beat = setTimeout(tick, Math.max(16, job.t0 + job.n * period - Date.now()));   // 누적 오차 없이 박자를 지킨다
      };
      job.stop = stop;
      st.jobs.add(job);
      if (Number(durationMs) > 0) job.end = setTimeout(stop, Number(durationMs));
      tick();
      return stop;
    } catch (e) { return noop; }
  }

  function setEnabled(on) {
    st.enabled = !!on;
    if (st.enabled) return;
    try {
      for (const job of Array.from(st.jobs)) job.stop();
      for (const id of Array.from(st.timers)) clearTimeout(id);
      st.timers.clear();
      if (hasDom() && canVibrate()) quiet(() => navigator.vibrate(0));
    } catch (e) { /* 무시 */ }
  }

  return {
    setEnabled,
    isEnabled() { return st.enabled; },
    light() { fire('light'); },
    medium() { fire('medium'); },
    heavy() { fire('heavy'); },
    tick() { fire('tick'); },
    success() { fire('success'); },
    warning() { fire('warning'); },
    error() { fire('error'); },
    pattern,
    heartbeat,
  };
})();
