// 야경 순찰 — 3.5초 안에 등잔을 끄는 잠입 장치.
// 엔진이 넘겨 준 요소와 서비스만으로 도는 순수 UI/로직이다. 저장 상태와 노드 이동은 엔진이 맡는다.
//   const patrol = createPatrol({ variant, alertText, layer, alertHost, lampButton, audio, haptics,
//                                 reducedMotion, isPaused, timeScale, onCaught, onPassed });
//   patrol.lampOff()   경계 중에 등잔이 꺼졌을 때 엔진이 부른다 → 그림자가 창호지를 지나간다
//   patrol.poke()      (feint) 그림자가 멈춘 사이 등잔에 손을 댔다 → 'warn' 첫 번째 · 'caught' 두 번째 · 'none'
//   patrol.leak()      (hold · still) 소매를 뗀 채 유예가 지났다 → 불빛이 새어 발각
//   patrol.destroy()   소리·타이머·DOM 정리
// 막이 갈수록 순찰이 변한다(opts.trial): 없음 = 기본(3.5초 안에 끈다) · 'feint' = 지나가던 그림자가 창호지 한가운데서
// 1.6초 멈춰 엿듣는다 · 'hold' = 등잔을 꾹 눌러 소매로 가린 채 버틴다(손을 떼면 처음 한 번은 1.5초, 그 뒤로는 0.7초 뒤 불빛이 샌다) ·
// 'still' = 둘을 겹친다: 가린 채 버티는데 그림자가 창호지 한가운데서 2.4초 멈춰 엿듣는다. 멈춘 동안에는 손을 떼면 0.35초 만에 샌다.
import { el, createScope } from './ui.js';

export const PATROL_WINDOW_MS = 3500;
export const PATROL_SLIDE_MS = 4000;
export const PATROL_CAUGHT_HOLD_MS = 1500;
export const PATROL_FEINT_AT = 0.42;      // 슬라이드의 이 지점에서 멈춘다
export const PATROL_FEINT_MS = 1600;
export const PATROL_LEAK_GRACE_MS = 700;    // hold: 손을 뗀 뒤 다시 누를 틈
export const PATROL_LEAK_FIRST_MS = 1500;   // hold: 처음 뗀 한 번은 길게 — 앞의 두 순찰처럼 '눌러 끄고 손을 뗀' 사람이 고쳐 누를 시간
export const PATROL_STILL_MS = 2400;        // still: 멈춰 엿듣는 시간
export const PATROL_STILL_GRACE_MS = 350;   // still: 그림자가 멈춘 동안 손을 뗐을 때의 틈(처음 한 번의 긴 유예도 없다)
export const PATROL_TRIALS = ['feint', 'hold', 'still'];
export const PATROL_VARIANTS = ['footsteps', 'cough', 'lantern'];

const SVG_NS = 'http://www.w3.org/2000/svg';

// 창호지에 비치는 그림자. viewBox 0 0 120 200, 발은 아래 변에 닿는다.
const SHADOWS = {
  // 전립을 쓰고 육모 방망이를 든 순라군
  footsteps: [
    'M27 39 Q60 30 93 39 Q60 46 27 39 Z',
    'M46 38 Q47 19 60 17 Q73 19 74 38 Z',
    'M57 17 Q60 9 63 17 Z',
    'M49 44 Q49 64 60 65 Q71 64 71 44 Z',
    'M38 76 Q60 62 82 76 L90 200 L30 200 Z',
    'M78 80 L97 100 L92 107 L74 92 Z',
    'M94 34 L98 34 L98 200 L94 200 Z',
  ],
  // 허리가 굽은 내관. 한 손을 입가에 올리고 있다
  cough: [
    'M66 58 Q68 40 84 42 Q92 46 92 60 Z',
    'M62 57 L96 61 L96 64 L62 61 Z',
    'M68 60 Q68 80 80 80 Q91 78 90 62 Z',
    'M26 200 L32 118 Q38 84 66 78 Q90 80 88 100 L84 200 Z',
    'M82 92 L96 80 L100 87 L87 100 Z',
  ],
  // 장대 끝에 매달린 등롱
  lantern: [
    'M22 200 L30 112 Q34 92 50 88 Q64 90 64 108 L66 200 Z',
    'M39 66 Q39 86 49 87 Q59 86 59 66 Z',
    'M36 68 Q48 54 62 68 Q48 72 36 68 Z',
    'M58 104 L104 52 L107 55 L62 110 Z',
    'M96 56 L112 56 L114 62 L110 92 L98 92 L94 62 Z',
    'M100 92 L108 92 L106 100 L102 100 Z',
  ],
};

function shadowSvg(variant) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 120 200');
  svg.setAttribute('preserveAspectRatio', 'xMidYMax meet');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of SHADOWS[variant] || SHADOWS.footsteps) {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    svg.appendChild(p);
  }
  return svg;
}

export function createPatrol(opts) {
  const o = opts || {};
  const variant = PATROL_VARIANTS.indexOf(o.variant) >= 0 ? o.variant : 'footsteps';
  const audio = o.audio || {};
  const haptics = o.haptics || {};
  const scale = o.timeScale > 0 ? o.timeScale : 1;
  const reduced = !!o.reducedMotion;
  const trial = PATROL_TRIALS.indexOf(o.trial) >= 0 ? o.trial : '';
  const scope = createScope();
  const covering = trial === 'hold' || trial === 'still';   // 등잔을 누르고 있는 손으로 버티는 순찰
  let frozen = false;     // feint · still: 그림자가 멈춰 엿듣는 중
  let pokes = 0;
  let leaked = false;
  const call = (obj, name, arg) => {
    try { return typeof obj[name] === 'function' ? obj[name](arg) : undefined; } catch (e) { return undefined; }
  };

  let phase = 'alert';
  let stopSteps = null;
  let stopHaptic = null;
  let fuse = null;

  // ── 무대: 창호지 격자창 ──
  const root = el('div', 'j-pt j-pt-' + variant + ' j-pt-alerting' + (reduced ? ' j-pt-calm' : '') + (trial ? ' j-pt-' + trial : ''));
  const frame = el('div', 'j-pt-window');
  const paper = el('div', 'j-pt-paper');
  const glow = el('div', 'j-pt-glow');
  const shadow = el('div', 'j-pt-shadow');
  // 몸: 걸음마다 조금 솟았다 내려앉는다(창호지를 건너가는 이동은 shadow, 걸음의 흔들림은 body).
  const body = el('div', 'j-pt-body');
  const frames = Array.isArray(o.shadowFrames) && o.shadowFrames.length === 4 ? o.shadowFrames : null;
  // 그림자 그림을 못 받으면 창호지가 빈 채로 남지 않게, 코드가 그린 그림자로 바꿔 세운다
  const redraw = () => {
    const art = body.querySelectorAll('.j-pt-frames, .j-pt-shadow-img');
    if (!art.length) return;
    art.forEach((n) => n.remove());
    shadow.classList.remove('j-pt-shadow-art', 'j-pt-shadow-anim');
    body.insertBefore(shadowSvg(variant), body.firstChild);
  };
  if (frames) {
    // 걸음 동작 네 장 — 같은 자리에 겹쳐 놓고 차례로 넘긴다(opacity 만). 몸의 솟음 · 팔 · 옷자락은 그림에 들어 있다.
    // 내관은 앞의 두 장이 걸음, 뒤의 두 장이 기침이다: 창 앞에서 멎는 동안만 기침 장이 보인다.
    shadow.classList.add('j-pt-shadow-art', 'j-pt-shadow-anim');
    const set = el('div', 'j-pt-frames');
    const walk = el('div', 'j-pt-walkset');
    frames.forEach((src, i) => {
      const img = document.createElement('img');
      const coughing = variant === 'cough' && i >= 2;
      img.className = 'j-pt-shadow-img j-pt-f ' + (coughing ? 'j-pt-c' + (i - 1) : 'j-pt-f' + (i + 1));
      img.alt = '';
      img.decoding = 'async';
      img.addEventListener('error', redraw, { once: true });
      img.src = src;
      (coughing ? set : walk).appendChild(img);
    });
    set.insertBefore(walk, set.firstChild);
    body.appendChild(set);
  } else if (o.shadowSrc) {
    // 납품된 그림자 그림 — 투명 PNG 의 검은 실루엣. 창 바로 밖을 지나가는 사람 크기로 놓는다(발목은 문지방 아래로 잘린다).
    shadow.classList.add('j-pt-shadow-art');
    const img = document.createElement('img');
    img.className = 'j-pt-shadow-img';
    img.alt = '';
    img.decoding = 'async';
    img.addEventListener('error', redraw, { once: true });
    img.src = o.shadowSrc;
    body.appendChild(img);
  } else body.appendChild(shadowSvg(variant));
  if (variant === 'lantern') {
    // 등롱의 불빛. 걸음 동작이 있으면 등롱이 줄에 매달려 흔들리므로 불빛도 같은 박자로 따라 흔들린다.
    const sway = el('div', 'j-pt-lampsway');
    sway.appendChild(el('div', 'j-pt-lanternlight'));
    body.appendChild(sway);
  }
  shadow.appendChild(body);
  const lattice = el('div', 'j-pt-lattice');
  paper.appendChild(glow);
  paper.appendChild(shadow);
  frame.appendChild(paper);
  frame.appendChild(lattice);
  const edge = el('div', 'j-pt-edge');
  root.appendChild(frame);
  root.appendChild(edge);
  if (o.layer) o.layer.appendChild(root);

  // ── 패널: 한 줄 경고와 줄어드는 황동 선 ──
  const alertBox = el('div', 'j-pt-alert');
  const alertLine = el('p', 'j-pt-alert-text', o.alertText || '');
  const fuseTrack = el('div', 'j-pt-fuse');
  const fuseBar = el('div', 'j-pt-fuse-bar');
  fuseTrack.appendChild(fuseBar);
  alertBox.appendChild(alertLine);
  if (covering) {
    alertBox.appendChild(el('p', 'j-pt-howto', trial === 'still'
      ? '등잔을 꾹 누른다. 그림자가 멈춰 서도 손을 떼지 않는다.'
      : '끄는 것이 아니다. 그림자가 다 지나갈 때까지 등잔을 꾹 누른다. 손을 떼면 들킨다.'));
  }
  alertBox.appendChild(fuseTrack);
  if (o.alertHost) o.alertHost.appendChild(alertBox);
  if (o.lampButton) o.lampButton.classList.add('j-lamp-urge');

  const stopSounds = () => {
    if (stopSteps) { try { stopSteps(); } catch (e) { /* 이미 멎었다 */ } stopSteps = null; }
    if (stopHaptic) { try { stopHaptic(); } catch (e) { /* 이미 멎었다 */ } stopHaptic = null; }
    call(audio, 'heartbeat', 0);
  };

  // ── 경계: 다가오는 기척 ──
  const startAlert = () => {
    call(audio, 'heartbeat', 70);
    try {
      stopHaptic = typeof haptics.heartbeat === 'function' ? haptics.heartbeat(96, PATROL_WINDOW_MS + 600) : null;
    } catch (e) { stopHaptic = null; }
    if (typeof stopHaptic !== 'function') stopHaptic = null;
    if (variant === 'footsteps') {
      stopSteps = call(audio, 'footsteps', { steps: 8, interval: 0.42, approach: true }) || null;
    } else if (variant === 'cough') {
      call(audio, 'sfx', 'cough');
      scope.timeout(() => { if (phase === 'alert') call(audio, 'sfx', 'creak'); }, 900);
      scope.timeout(() => { if (phase === 'alert') call(audio, 'sfx', 'cough'); }, 1700);
      scope.timeout(() => { if (phase === 'alert') call(audio, 'sfx', 'cough'); }, 2900);
    } else {
      stopSteps = call(audio, 'footsteps', { steps: 6, interval: 0.56, approach: true }) || null;
      scope.timeout(() => { if (phase === 'alert') call(audio, 'sfx', 'creak'); }, 1200);
    }
    let lastBpm = 70;
    fuse = scope.ticker(PATROL_WINDOW_MS, (p) => {
      fuseBar.style.transform = 'scaleX(' + (1 - p).toFixed(3) + ')';
      edge.style.opacity = (0.12 + 0.7 * p).toFixed(3);
      glow.style.opacity = (0.1 + 0.6 * p).toFixed(3);
      if (!reduced) edge.style.transform = 'translateX(' + (-34 + 34 * p).toFixed(1) + '%)';
      const bpm = p < 0.25 ? 70 : p < 0.5 ? 86 : p < 0.72 ? 102 : p < 0.88 ? 118 : 130;
      if (bpm !== lastBpm) { lastBpm = bpm; call(audio, 'heartbeat', bpm); }
    }, () => {
      if (phase === 'alert') caught();
    }, o.isPaused);
  };

  // ── 발각: 모든 것이 멎는다 ──
  const caught = () => {
    phase = 'caught';
    frozen = false;
    if (fuse) { try { fuse.stop(); } catch (e) { /* 이미 멎었다 */ } }
    stopSounds();
    call(audio, 'ambient', null);
    if (o.lampButton) o.lampButton.classList.remove('j-lamp-urge');
    root.classList.remove('j-pt-alerting');
    root.classList.add('j-pt-caught');
    alertBox.classList.add('j-pt-gone');
    if (o.onCaughtStart) { try { o.onCaughtStart(); } catch (e) { /* 엔진 쪽 오류는 엔진이 모은다 */ } }
    scope.timeout(() => { if (o.onCaught) o.onCaught(); }, PATROL_CAUGHT_HOLD_MS * scale);
  };

  // ── 은신: 그림자가 창호지를 건너간다 ──
  const lampOff = () => {
    if (phase !== 'alert') return false;
    phase = 'hidden';
    if (fuse) fuse.stop();
    if (o.lampButton) o.lampButton.classList.remove('j-lamp-urge');
    alertBox.classList.add('j-pt-gone');
    root.classList.remove('j-pt-alerting');
    root.classList.add('j-pt-hiding');
    edge.style.opacity = '';
    edge.style.transform = '';
    glow.style.opacity = '';
    const slide = PATROL_SLIDE_MS * scale;
    // 멈춰 선 시간만큼 지나감이 늦어진다
    const hold = (trial === 'feint' ? PATROL_FEINT_MS : trial === 'still' ? PATROL_STILL_MS : 0) * scale;
    const at = (p) => (p < PATROL_FEINT_AT || !hold ? slide * p : slide * p + hold);
    shadow.style.animationDuration = Math.max(60, Math.round(slide)) + 'ms';
    root.style.setProperty('--pt-slide', Math.max(60, Math.round(slide)) + 'ms');
    shadow.classList.add(reduced ? 'j-pt-fade' : 'j-pt-slide');
    call(audio, 'heartbeat', 130);
    if (variant === 'cough') {
      scope.timeout(() => { if (phase === 'hidden') call(audio, 'sfx', 'cough'); }, 1300 * scale);
    }
    if (!stopSteps && variant !== 'cough') {
      stopSteps = call(audio, 'footsteps', { steps: 6, interval: 0.6, approach: false }) || null;
    }
    if (hold) {
      // 페이크 멈춤: 발소리가 멎고, 마루가 삐걱이고, 그림자가 창호지 한가운데 선다.
      scope.timeout(() => {
        if (phase !== 'hidden') return;
        frozen = true;
        root.classList.add('j-pt-frozen');
        if (stopSteps) { try { stopSteps(); } catch (e) { /* 이미 멎었다 */ } stopSteps = null; }
        call(audio, 'sfx', 'creak');
        call(audio, 'heartbeat', 136);
        call(haptics, 'heavy');
        if (o.onFreeze) { try { o.onFreeze(); } catch (e) { /* 엔진 쪽 */ } }
      }, slide * PATROL_FEINT_AT);
      if (trial === 'still') {
        // 길게 엿듣는 동안: 심장은 더 빨라지고, 문 앞에서 마루가 한 번 더 운다 — 아직 가지 않았다
        scope.timeout(() => {
          if (phase !== 'hidden' || !frozen) return;
          call(audio, 'sfx', 'creak');
          call(audio, 'heartbeat', 148);
          call(haptics, 'light');
        }, slide * PATROL_FEINT_AT + hold * 0.55);
      }
      scope.timeout(() => {
        if (phase !== 'hidden') return;
        frozen = false;
        root.classList.remove('j-pt-frozen');
        call(audio, 'heartbeat', 112);
        if (variant === 'cough') call(audio, 'sfx', 'cough');
        else stopSteps = call(audio, 'footsteps', { steps: 4, interval: 0.6, approach: false }) || null;
        if (o.onThaw) { try { o.onThaw(); } catch (e) { /* 엔진 쪽 */ } }
      }, slide * PATROL_FEINT_AT + hold);
    }
    scope.timeout(() => {
      if (phase !== 'hidden') return;
      if (!frozen) call(audio, 'heartbeat', 104);
      if (o.onHalf) { try { o.onHalf(); } catch (e) { /* 엔진 쪽 */ } }
    }, at(0.5));
    scope.timeout(() => { if (phase === 'hidden') call(audio, 'heartbeat', 82); }, at(0.85));
    scope.timeout(() => {
      if (phase !== 'hidden') return;
      phase = 'passed';
      root.classList.add('j-pt-passed');
      call(audio, 'heartbeat', 66);
      if (stopHaptic) { try { stopHaptic(); } catch (e) { /* 이미 멎었다 */ } stopHaptic = null; }
      if (o.onPassed) o.onPassed();
    }, slide + hold + 80);
    return true;
  };

  // feint: 멈춘 그림자 앞에서 등잔에 손을 댔다. 한 번은 손이 멎고, 두 번이면 불이 샌다.
  const poke = () => {
    if (phase !== 'hidden' || !frozen) return 'none';
    pokes += 1;
    if (pokes >= 2) { leaked = true; caught(); return 'caught'; }
    call(audio, 'heartbeat', 150);
    call(haptics, 'warning');
    return 'warn';
  };
  // hold · still: 소매를 뗀 채 유예가 지났다.
  const leak = () => {
    if (phase !== 'hidden') return false;
    leaked = true;
    root.classList.add('j-pt-leak');
    caught();
    return true;
  };

  const destroy = () => {
    if (phase === 'gone') return;
    frozen = false;
    phase = 'gone';
    stopSounds();
    scope.dispose();
    if (o.lampButton) o.lampButton.classList.remove('j-lamp-urge');
    if (root.parentNode) root.parentNode.removeChild(root);
    if (alertBox.parentNode) alertBox.parentNode.removeChild(alertBox);
  };

  startAlert();

  return {
    get phase() { return phase; },
    get frozen() { return frozen; },
    get leaked() { return leaked; },
    variant,
    trial,
    lampOff,
    poke,
    leak,
    destroy,
  };
}
