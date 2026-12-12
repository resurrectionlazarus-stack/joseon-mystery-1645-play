// 엔진 보조 — 등잔불 토글과 야경 순찰 노드.
import { createPatrol, PATROL_LEAK_GRACE_MS, PATROL_LEAK_FIRST_MS } from './patrol.js';

// 창호지에 비치는 그림자 그림(4차 발주). 납품 전에는 patrol.js 가 선 그림자를 그린다.
const SHADOW_ART = { footsteps: 'sil_patrol_guard', cough: 'sil_patrol_eunuch', lantern: 'sil_patrol_lantern' };
// 걸음 동작(5차 발주). 한 인물의 네 장이 모두 등록되어야 쓴다 — 그 전에는 위의 한 장이 지나간다.
// 순라군 · 등롱꾼: 접지 → 지나감 → 접지 → 지나감(두 걸음 한 바퀴). 내관: 끄는 걸음 둘 + 기침 둘.
const SHADOW_FRAMES = {
  footsteps: ['sil_patrol_guard_w1', 'sil_patrol_guard_w2', 'sil_patrol_guard_w3', 'sil_patrol_guard_w4'],
  cough: ['sil_patrol_eunuch_w1', 'sil_patrol_eunuch_w2', 'sil_patrol_eunuch_c1', 'sil_patrol_eunuch_c2'],
  lantern: ['sil_patrol_lantern_w1', 'sil_patrol_lantern_w2', 'sil_patrol_lantern_w3', 'sil_patrol_lantern_w4'],
};
const shadowFrames = (G, variant) => {
  if (!(G.art && typeof G.art.realUrl === 'function')) return [];
  const urls = (SHADOW_FRAMES[variant] || SHADOW_FRAMES.footsteps).map((id) => G.art.realUrl(id));
  return urls.every(Boolean) ? urls : [];
};

const LINES_OFF = [
  '등잔을 껐다. 어둠은 생각보다 가까운 곳에 있었다.',
  '심지를 눌러 불을 죽였다. 먹 냄새만 남았다.',
  '불을 껐다. 회중시계 소리가 조금 커졌다.',
];
const LINES_ON = [
  '등잔을 다시 켰다. 사물들이 제자리로 돌아왔다.',
  '불을 붙였다. 그림자가 벽으로 물러났다.',
];
const LINE_NOT_YET = '그림자가 아직 창호지 위에 있다.';
const LINE_READ_FIRST = '숨을 고르는 중이다. 불은 조금 뒤에 켠다.';
const LINE_INVITE = '기척이 멀어졌다.';
const LABEL_LAMP = '등잔';
const LABEL_RELIGHT = '다시 등잔을 켠다';
const LABEL_HOLD = '누르고 있는다';
const LINE_FREEZE = '발소리가 멎었다. 그림자가 창호지 한가운데 서 있다.';
const LINE_FEINT_WARN = '심지로 가던 손이 멎었다. 그림자가 아직 문 앞에 있다.';
const LINE_HOLDING = '손을 떼지 않는다. 소매 안에서 불이 숨을 쉰다.';
const LINE_SLIP = '손을 뗐다. 불빛이 샌다. 얼른 다시 누른다.';
const LINE_HOLD_DONE = '기척이 멀어졌다. 이제 손을 뗀다.';
const CAUGHT_LINES = {
  footsteps: '발소리가 멈췄다. 나는 그 밤을 다시 떠올린다.',
  cough: '기침 소리가 문 앞에서 멎었다. 나는 그 밤을 다시 떠올린다.',
  lantern: '등롱 빛이 내 얼굴에서 멈췄다. 나는 그 밤을 다시 떠올린다.',
};
const CAUGHT_LEAK = '손을 떼자 불빛이 샜다. 그림자가 다 지날 때까지 누르고 있어야 했다. 나는 그 밤을 다시 떠올린다.';

const stopMenu = (e) => { e.preventDefault(); };

export function installLamp(G) {
  const els = G.els;
  const root = G.root;
  let offCount = 0;
  let onCount = 0;

  G.lamp = { on: true };
  G.patrol = null;

  G.setLamp = (on, quiet) => {
    const next = !!on;
    if (G.lamp.on === next) return;
    G.lamp.on = next;
    root.dataset.lamp = next ? 'on' : 'off';
    els.btnLamp.setAttribute('aria-pressed', next ? 'true' : 'false');
    if (!quiet) G.sfx(next ? 'flame' : 'blow');
    try { G.haptics.light(); } catch (e) { /* 햅틱 없음 */ }
  };

  const toggle = () => {
    if (G.pop.close()) return;
    if (G.patrol) { G.patrol.tap(); return; }
    if (G.mode !== 'story') return;
    if (G.lamp.on) {
      G.setLamp(false);
      G.note(LINES_OFF[offCount++ % LINES_OFF.length], 3200);
    } else {
      G.setLamp(true);
      G.note(LINES_ON[onCount++ % LINES_ON.length], 2400);
    }
  };
  els.btnLamp.addEventListener('click', toggle);
  G.toggleLamp = toggle;

  // ── patrol 노드 ──
  G.runners.patrol = (node, scope) => {
    const variant = node.variant;
    const trial = node.hold ? 'hold' : node.feint ? 'feint' : '';
    let patrol = null;
    let beatsDone = false;
    let leakTimer = 0;     // hold: 손을 뗀 뒤의 유예
    const patrolRoot = () => els.patrol.querySelector('.j-pt') || els.patrol;

    const relight = () => {
      els.btnLamp.classList.remove('j-lamp-invite');
      els.lampLabel.textContent = LABEL_LAMP;
      G.note('');
      G.setLamp(true);
      G.go(node.next);
    };

    const invite = () => {
      if (trial === 'hold' && patrol && patrol.phase === 'passed' && !beatsDone) G.note(LINE_HOLD_DONE, 2200);
      if (!beatsDone || !patrol || patrol.phase !== 'passed') return;
      els.btnLamp.classList.add('j-lamp-invite');
      els.lampLabel.textContent = LABEL_RELIGHT;
      G.note(LINE_INVITE, 0);
      G.setStepper(relight);
    };

    const hide = () => {
      G.setLamp(false);
      patrol.lampOff();
      root.classList.add('j-hiding');
      G.clearStory();
      // 어둠 속 독백은 걸음마다 넘기되, 다 읽은 뒤에는 그림자가 지나갈 때까지 기다린다.
      G.playBeats(node.hiddenText, { dark: true, dim: true }, () => {
        beatsDone = true;
        G.clearStory();
        invite();
      });
    };

    const tap = () => {
      if (!patrol) return;
      if (patrol.phase === 'alert') { hide(); return; }
      if (trial === 'feint' && patrol.frozen) {
        if (patrol.poke() === 'warn') G.note(LINE_FEINT_WARN, 1600);
        return;
      }
      if (trial === 'hold' && patrol.phase === 'hidden') return;   // 누르고 있는 손이 하는 일이다
      if (patrol.phase === 'passed' && beatsDone) { relight(); return; }
      if (patrol.phase === 'hidden' || patrol.phase === 'passed') G.note(beatsDone ? LINE_NOT_YET : LINE_READ_FIRST, 1800);
    };

    const startAlert = () => {
      G.setMode('patrol');
      G.clearStory();
      els.story.classList.add('j-solo');
      G.setBust(null);
      G.setShow(null);
      G.closeSheet(true);
      root.classList.add('j-patrolling');
      let caughtLock = null;
      patrol = createPatrol({
        variant,
        shadowSrc: (G.art && typeof G.art.realUrl === 'function' && G.art.realUrl(SHADOW_ART[variant] || SHADOW_ART.footsteps)) || '',
        shadowFrames: shadowFrames(G, variant),
        alertText: node.alertText,
        layer: els.patrol,
        alertHost: els.extra,
        lampButton: els.btnLamp,
        trial,
        onFreeze: () => G.note(LINE_FREEZE, 0),
        onThaw: () => G.note(''),
        audio: G.audio,
        haptics: G.haptics,
        reducedMotion: G.reduced,
        timeScale: G.turbo ? 0.02 : 1,
        isPaused: () => G.sheetOpen,
        onCaughtStart: () => {
          caughtLock = G.lock();
          scope.add(() => { if (caughtLock) { caughtLock(); caughtLock = null; } });
          G.setTap(null);
          G.setStepper(null);
          root.classList.add('j-caught');
        },
        onCaught: () => {
          G.clearStory();
          els.textbox.classList.add('j-dimtext', 'j-centered');
          els.text.textContent = patrol.leaked ? CAUGHT_LEAK : (CAUGHT_LINES[patrol.variant] || CAUGHT_LINES.footsteps);
          root.classList.add('j-caught-line');
          const back = () => {
            if (caughtLock) { caughtLock(); caughtLock = null; }
            G.rewind(node.rewindTo);
          };
          const timer = scope.timeout(back, G.ms(2600));
          G.setTap(() => { scope.cancel(timer); back(); });
        },
        onPassed: () => invite(),
      });
      G.patrol = { tap, get phase() { return patrol.phase; } };
      if (trial === 'hold') {
        // 롱프레스 숨죽이기: 누르는 동안 소매가 불을 덮는다. 떼면 틈(처음 1.5초, 그 뒤 0.7초) 안에 다시 덮어야 한다.
        // 손이 닿아 있는지는 포인터와 터치 두 신호로 본다 — 폰에서는 손가락이 그대로인데도 포인터가 먼저 끊기는 일이 있다
        // (pointercancel · lostpointercapture). 둘 중 하나라도 닿아 있으면 뗀 것으로 치지 않는다.
        els.lampLabel.textContent = LABEL_HOLD;
        root.classList.add('j-hold-patrol');
        let ptrDown = false;
        let touchDown = false;
        let slips = 0;
        const press = (e) => {
          if (!patrol) return;
          try { if (e && e.pointerId !== undefined) els.btnLamp.setPointerCapture(e.pointerId); } catch (err) { /* 캡처 실패는 무시 */ }
          els.btnLamp.classList.add('j-lamp-held');
          if (leakTimer) { scope.cancel(leakTimer); leakTimer = 0; patrolRoot().classList.remove('j-pt-slip'); G.note(LINE_HOLDING, 0); }
          if (patrol.phase === 'alert') { hide(); G.note(LINE_HOLDING, 0); }
        };
        const release = () => {
          if (ptrDown || touchDown) return;   // 다른 신호로는 아직 손이 닿아 있다
          els.btnLamp.classList.remove('j-lamp-held');
          if (!patrol || patrol.phase !== 'hidden' || leakTimer) return;
          patrolRoot().classList.add('j-pt-slip');
          G.note(LINE_SLIP, 0);
          try { G.haptics.warning(); } catch (err) { /* 햅틱 없음 */ }
          const grace = G.turbo ? 20 : (slips === 0 ? PATROL_LEAK_FIRST_MS : PATROL_LEAK_GRACE_MS);
          slips += 1;
          leakTimer = scope.timeout(() => { leakTimer = 0; if (patrol && patrol.phase === 'hidden') patrol.leak(); }, grace);
        };
        const ptrOn = (e) => {
          if (e && e.pointerType === 'mouse' && e.button !== 0) return;
          ptrDown = true;
          press(e);
        };
        const ptrOff = () => { ptrDown = false; release(); };
        const touchOn = () => { touchDown = true; press(null); };
        const touchOff = (e) => { touchDown = !!(e && e.targetTouches && e.targetTouches.length > 0); release(); };
        const btn = els.btnLamp;
        const passive = { passive: true };
        btn.addEventListener('pointerdown', ptrOn);
        btn.addEventListener('pointerup', ptrOff);
        btn.addEventListener('pointercancel', ptrOff);
        btn.addEventListener('lostpointercapture', ptrOff);
        btn.addEventListener('touchstart', touchOn, passive);
        btn.addEventListener('touchend', touchOff, passive);
        btn.addEventListener('touchcancel', touchOff, passive);
        btn.addEventListener('contextmenu', stopMenu);
        scope.add(() => {
          btn.removeEventListener('pointerdown', ptrOn);
          btn.removeEventListener('pointerup', ptrOff);
          btn.removeEventListener('pointercancel', ptrOff);
          btn.removeEventListener('lostpointercapture', ptrOff);
          btn.removeEventListener('touchstart', touchOn, passive);
          btn.removeEventListener('touchend', touchOff, passive);
          btn.removeEventListener('touchcancel', touchOff, passive);
          btn.removeEventListener('contextmenu', stopMenu);
          btn.classList.remove('j-lamp-held');
          root.classList.remove('j-hold-patrol');
        });
      }
      scope.add(() => {
        if (patrol) patrol.destroy();
        G.patrol = null;
        root.classList.remove('j-patrolling', 'j-hiding', 'j-caught', 'j-caught-line');
        els.btnLamp.classList.remove('j-lamp-invite');
        els.lampLabel.textContent = LABEL_LAMP;
        G.note('');
        if (!G.lamp.on) G.setLamp(true, true);
      });
      G.setTap(null);
      G.setStepper(tap);
      // 등잔이 이미 꺼져 있었다면 그대로 숨은 것으로 친다.
      if (!G.lamp.on) { G.lamp.on = true; hide(); }
    };

    G.playBeats(node.text, {}, startAlert);
  };
}
