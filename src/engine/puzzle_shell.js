// 엔진 보조 — 퍼즐 셸. 도입·목표·힌트 2단계·verdict·풀린 뒤의 독백·보상을 맡고,
// 가운데의 '조작'만 퍼즐 모듈(src/puzzles/*.js)에 넘긴다. 모듈은 노드에 들어서는 순간 받기 시작해 도입 박자 뒤에서 기다린다.
// 손에 돌아오는 느낌(가까움 · 빗나감 · 풀림)은 여기 한 곳에서 낸다 — 퍼즐마다 달라지지 않게.
import { el, clear, button, putSvg } from './ui.js';
import { beatsOf, plainText, renderMarkup } from './gloss.js';
import { autoBreak, breakLines, unbreakLines } from './linebreak.js';

const LINE_SKIP = '이 수수께끼는 이미 풀었다. 손이 순서를 기억하고 있었다.';
const LINE_BROKEN = '도구가 손에 잡히지 않는다. 나는 이 대목을 접어 두고 걸음을 옮긴다.';
// 퍼즐 도구의 그림(미술 6차 도구 누끼, 투명 PNG) — 천칭 퍼즐(은비녀 시험 · 무거운 병)이 쓴다. 등록된 것만 경로를 준다.
// 캔버스 안 자리는 src/puzzles/alchemy_scale.js 의 PROP_RIG, 함께 바뀌는 묶음은 PROP_SETS.
export const PROP_ART = ['prop_bowl', 'prop_hairpin', 'prop_hairpin_black', 'prop_scale_stand', 'prop_scale_beam', 'prop_scale_pan', 'prop_weight', 'prop_beans', 'prop_vial'];
const LABEL_NOTE = '받아 적는다';
// 등 뒤의 기척(cfg.dread): 남의 방에서 뒤지는 동안 한 번, 문밖에서 누가 지나간다. 시간 제한이 아니라 현장감이다.
const DREAD_AFTER_S = 18;
const DREAD_BPM = 84;
const DREAD_HEART_MS = 6000;
// 도구(퍼즐 모듈)를 받는 동안
const LOADING_AFTER_MS = 120;   // 이보다 빨리 오면 기다림을 보이지 않는다(깜빡임 방지)
const LINE_LOADING = '도구를 꺼내는 중이다.';
const LINE_NOT_LOADED = '도구가 아직 손에 닿지 않았다. 연결이 고르지 않다.';
const LABEL_RELOAD = '다시 불러오기';
const LABEL_PASS = '이 대목을 접어 두고 간다';
// 조작 중에 도구의 그림이 끊기면 도구를 선 그림으로 다시 놓는다: 함께 끊긴 것을 모으는 틈, 한 퍼즐에 다시 놓는 횟수
const MEND_MS = 80;
const MEND_MAX = 3;

// 머리줄 둘째 줄 — 지금 손가락으로 할 일 한 줄(26자까지). cfg.guide 가 있으면 그것, 없으면 첫 단계의 것.
// 단계가 바뀌면 모듈이 ctx.guide 로 바꾼다. 각 모듈의 실제 조작 그대로 적는다.
export const GUIDES = {
  loupe: '돋보기를 끌어 이상한 자국 위에 잠시 둔다',
  dial: '고리를 돌려 붉은 표식에 맞추고 판정한다',
  'scale/reagent': '그릇을 눌러 은비녀를 담가 본다',
  'scale/mix': '병을 눌러 사발에 붓고, 은수저를 담근다',
  'scale/balance': '추를 눌러 저울 접시에 올린다',
  'scale/oddball': '병을 눌러 저울 접시에 올려 달아 본다',
  'candle/fragments': '조각을 끌어 빈칸에 맞춘다',
  'candle/heat': '등잔불을 종이 밑에서 천천히 움직인다',
  'optics/telescope': '황동 손잡이 둘을 끌어 흐린 상을 맞춘다',
  'optics/prism': '손잡이를 끌어 빛의 붉은 끝을 먹에 댄다',
  'deduction/contradiction': '물증을 고르고, 어긋난 말에 내민다',
  'deduction/grid': '칸을 눌러 맞는 짝에 표를 한다',
  'deduction/links': '두 사람과 물증 하나를 골라 잇는다',
};
// 단계가 여럿인 퍼즐의 첫 단계(모듈이 여는 순서와 같다)
const STEPS = { scale: ['reagent', 'mix', 'balance', 'oddball'], candle: ['fragments', 'heat'] };
export function guideOf(cfg) {
  if (typeof cfg.guide === 'string' && cfg.guide.trim()) return cfg.guide.trim();
  const first = (STEPS[cfg.type] || []).find((k) => cfg[k]);
  return GUIDES[cfg.type + '/' + (first || cfg.mode)] || GUIDES[cfg.type] || '';
}

// 가까움(ctx.near)은 찾는 퍼즐에서만 — 셈과 추론에서는 답을 흘린다
const NEAR_TYPES = ['loupe', 'candle', 'optics'];
const NEAR_STEPS = [0.3, 0.6, 0.85];   // 이 선을 위로 넘을 때마다 한 번
const NEAR_SLACK = 0.08;               // 선 위에서 떨리는 손에 거듭 울리지 않게
const NEAR_GAP_MS = 340;               // 1초에 세 번까지
const MISS_MS = 620;
// 같은 뜻의 소리 · 떨림이 모듈과 셸에서 잇달아 나면 하나만 낸다
const ONE_MISS_MS = 260;
const ONE_WIN_MS = 900;

const HINT_EYE = '눈으로 다시 살핀다';
const HINT_LOUPE = '루페로 힌트 보기';
const HINT_LOUPE_SEEN = '루페로 본 것을 다시 읽는다';

export function installPuzzleShell(G) {
  const propArt = (id) => (PROP_ART.indexOf(id) >= 0 && G.art && typeof G.art.realUrl === 'function' ? G.art.realUrl(id) || '' : '');
  const els = G.els;
  const S = () => G.store.data;

  // ── 머리줄 ── view.js 가 놓은 조각을 다시 짠다: [이름 / 지금 할 일] [목표] [힌트]. 머리줄을 탭하면 목표가 펼쳐진다.
  const headMain = el('div', 'j-pzhead-main');
  headMain.setAttribute('role', 'button');
  headMain.tabIndex = 0;
  const guideLine = el('div', 'j-pz-guide');
  els.pztitle.classList.add('j-pz-title');
  els.pzgoal.classList.add('j-pz-goal');
  headMain.append(els.pztitle, guideLine);
  els.pzhead.insertBefore(headMain, els.pzhead.firstChild);
  const openGoal = (on) => {
    els.pzgoal.classList.toggle('j-open', on);
    headMain.setAttribute('aria-expanded', on ? 'true' : 'false');
    // 접혀 있을 땐 한 줄(말줄임), 펼치면 뜻 마디로 나눈다
    if (on) requestAnimationFrame(() => { if (els.pzgoal.classList.contains('j-open')) breakLines(els.pzgoal); });
    else unbreakLines(els.pzgoal);
  };
  const flipGoal = () => { if (G.mode === 'puzzle' && els.pzgoal.textContent) openGoal(!els.pzgoal.classList.contains('j-open')); };
  els.pzhead.addEventListener('click', (e) => { if (!els.pzhint.contains(e.target)) flipGoal(); }, { signal: G.signal });
  headMain.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flipGoal(); }
  }, { signal: G.signal });
  const setGuide = (text) => {
    const t = String(text || '').trim();
    if (guideLine.textContent === t) return;
    guideLine.textContent = t;
    if (t && !G.reduced && !G.turbo && typeof guideLine.animate === 'function') guideLine.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' });
  };
  const calmHead = () => {
    els.pzhead.classList.remove('is-near', 'is-miss', 'is-solved');
    els.pzhead.style.removeProperty('--near');
  };

  // 패드 위에 올라오는 작은 종이. build(body, actions) 로 채운다.
  const openSlip = (cls, build) => {
    clear(els.pzsheet);
    const slip = el('div', 'j-pzs ' + (cls || ''));
    const body = el('div', 'j-pzs-body');
    const actions = el('div', 'j-pzs-actions');
    slip.appendChild(body);
    slip.appendChild(actions);
    els.pzsheet.appendChild(slip);
    build(body, actions, slip);
    els.pzsheet.classList.add('on');
    void slip.offsetWidth;
    slip.classList.add('on');
  };
  const closeSlip = () => { els.pzsheet.classList.remove('on'); clear(els.pzsheet); };

  const applyRewards = (node, cfg, clean) => {
    const reward = (cfg && cfg.reward) || {};
    G.setFlags(reward.flags);
    G.setFlags(node.set);
    if (clean) G.setFlags(node.setIfClean);
    (Array.isArray(reward.clues) ? reward.clues : []).forEach((c) => G.grantClue(c));
  };

  G.runners.puzzle = (node, scope) => {
    const pid = node.puzzle;
    const cfg = G.chapter.puzzles ? G.chapter.puzzles[pid] : null;
    const data = S();

    if (!cfg || typeof cfg.type !== 'string') {
      G.warn('puzzle 노드 ' + G.nodeId + ': 퍼즐 ' + pid + ' 을(를) 열 수 없다');
      G.calmLine(LINE_BROKEN, () => G.go(node.next));
      return;
    }
    if (data.solved.indexOf(pid) >= 0) {
      applyRewards(node, cfg, data.clean.indexOf(pid) >= 0);
      G.calmLine(LINE_SKIP, () => G.go(node.next));
      return;
    }

    // 내밀 물증은 궤짝에 있어야 한다 — 옛 판의 저장에서 이어 온 밤에는 그 뒤에 생긴 물증이 빠져 있을 수 있다
    (Array.isArray(cfg.evidence) ? cfg.evidence : []).forEach((id) => { if (G.clues[id]) G.grantClue(id); });

    // 도입 박자를 읽는 동안 뒤에서 받아 둔다
    let coming = G.loadPuzzle(cfg.type);
    coming.catch(() => { /* 조작판에 들어설 때(fetchTool) 다룬다 */ });

    // 소리 · 떨림의 겹침을 막는다: 모듈이 먼저 내든 셸이 먼저 내든, 짧은 사이에 같은 뜻은 하나만
    const played = {};
    const claim = (key, ms) => {
      const now = Date.now();
      if (now - (played[key] || 0) < ms) return false;
      played[key] = now;
      return true;
    };
    const missSfx = () => { if (claim('fail', ONE_MISS_MS)) G.sfx('fail'); };
    const winSfx = () => { if (claim('success', ONE_WIN_MS)) G.sfx('success'); };
    const buzz = (kind, key, ms) => { if (claim(key, ms)) { try { G.haptics[kind](); } catch (e) { /* 햅틱 없음 */ } } };
    const audioOnce = Object.create(G.audio, {
      sfx: { value: (name) => (name === 'fail' ? missSfx() : name === 'success' ? winSfx() : G.sfx(name)) },
    });
    const hapticsOnce = Object.create(G.haptics, {
      error: { value: () => buzz('error', 'hapMiss', ONE_MISS_MS) },
      warning: { value: () => buzz('warning', 'hapMiss', ONE_MISS_MS) },
      success: { value: () => buzz('success', 'hapWin', ONE_WIN_MS) },
    });

    let handle = null;
    let stopLines = null; // 퍼즐 글의 뜻 마디 줄바꿈(무대 · 조작부 · 풀린 뒤의 독백) — 글이 바뀌면 다시 나눈다
    let dreadTimer = 0;
    let dreadDone = !(cfg.dread && typeof cfg.dread === 'object') || !!G.turbo;
    let dreadStop = [];
    const hushDread = () => {
      if (dreadTimer) { scope.cancel(dreadTimer); dreadTimer = 0; }
      dreadStop.splice(0).forEach((f) => { try { f(); } catch (e) { /* 이미 멎었다 */ } });
    };
    // 문밖의 기척: 소리 하나 · 창호지 쪽을 스치는 등롱 빛 · 한 줄 경고 · 6초 동안 낮은 심장 소리
    const dread = () => {
      if (dreadDone || solved || scope.dead) return;
      if (G.sheetOpen) { dreadTimer = scope.timeout(dread, 2000); return; }
      // 지금 떠 있는 줄(왜 틀렸는지 · 무엇을 보았는지)을 다 읽고 난 뒤에 온다
      const reading = (G.sayUntil || 0) - Date.now();
      if (reading > 0) { dreadTimer = scope.timeout(dread, reading + 500); return; }
      dreadDone = true;
      dreadTimer = 0;
      const d = cfg.dread;
      const A = G.audio || {};
      try {
        if (d.sfx === 'footstep' && typeof A.footsteps === 'function') {
          const stop = A.footsteps({ steps: 4, interval: 0.5, approach: true });
          if (typeof stop === 'function') dreadStop.push(stop);
        } else if (d.sfx === 'creak') {
          G.sfx('creak');
          scope.timeout(() => { if (!solved) G.sfx('creak'); }, 1100);
        } else {
          G.sfx('cough');
          scope.timeout(() => { if (!solved) G.sfx('cough'); }, 800);
        }
        if (typeof A.heartbeat === 'function') {
          A.heartbeat(DREAD_BPM);
          dreadStop.push(() => A.heartbeat(0));
          scope.timeout(() => { try { A.heartbeat(0); } catch (e) { /* 소리 없음 */ } }, DREAD_HEART_MS);
        }
        const hs = G.haptics && typeof G.haptics.heartbeat === 'function' ? G.haptics.heartbeat(DREAD_BPM, 2400) : null;
        if (typeof hs === 'function') dreadStop.push(hs);
      } catch (e) { /* 소리 · 햅틱 없음 */ }
      const sweep = el('div', 'j-pz-dread' + (G.reduced ? ' j-calm' : ''));
      els.pzstage.appendChild(sweep);
      scope.timeout(() => { if (sweep.parentNode) sweep.parentNode.removeChild(sweep); }, 4200);
      G.say(d.alertText);
    };
    let mistakes = 0;
    let solved = false;
    let missTimer = 0;
    let nearNow = 0;
    let nearStep = 0;
    let nearAt = 0;
    let timer = null;
    let solveLock = null;
    const unlockSolve = () => { if (solveLock) { solveLock(); solveLock = null; } };

    // 손에 든 도구를 내려놓는다(모듈을 닫고 무대와 조작부를 비운다)
    const putDown = () => {
      if (handle) { try { handle.destroy(); } catch (e) { G.warn('퍼즐 ' + pid + ' destroy: ' + (e && e.message)); } handle = null; }
      clear(els.pad);
      clear(els.pzstage);
    };
    const leavePad = () => {
      hushDread();
      if (timer) { timer.stop(); timer = null; }
      unlockSolve();
      if (stopLines) { stopLines(); stopLines = null; }
      G.mendPuzzle = null;
      putDown();
      closeSlip();
      G.root.classList.remove('j-pz-live');
      G.hushSay();
      openGoal(false);
      calmHead();
      els.pzhint.onclick = null;
      els.padwrap.classList.remove('j-miss');
    };
    const backToStory = () => {
      leavePad();
      G.setMode('story');
      if (G.syncStage) G.syncStage();
    };
    scope.add(() => { leavePad(); if (G.mode === 'puzzle') G.setMode('story'); });

    const finish = () => {
      backToStory();
      G.clearStory();
      G.go(node.next);
    };
    // 도구를 끝내 열 수 없을 때: 보상은 주고 이야기를 잇는다(푼 것으로 적지는 않는다 — 다시 오면 풀 수 있다)
    const passBy = () => {
      backToStory();
      applyRewards(node, cfg, false);
      G.save();
      G.calmLine(LINE_BROKEN, () => G.go(node.next));
    };

    // 보상 단서를 한 장씩 작게 보여 준다.
    const showRewards = (list, done) => {
      if (!list.length) { done(); return; }
      const id = list[0];
      const info = G.clues[id];
      const fresh = G.grantClue(id);
      if (!info) G.warn('퍼즐 ' + pid + ': 등록되지 않은 보상 단서 ' + id);
      openSlip('j-pzs-reward', (body, actions) => {
        const row = el('div', 'j-pzs-clue');
        const art = el('div', 'j-pzs-clue-art');
        G.clueArt(art, id, false);
        const txt = el('div', 'j-pzs-clue-text');
        txt.appendChild(el('div', 'j-cluegain-tag', fresh ? '궤짝에 넣었다' : '이미 궤짝에 넣어 둔 것이다.'));
        txt.appendChild(el('div', 'j-cluegain-name', info ? info.name : id));
        txt.appendChild(el('p', 'j-cluegain-short', info ? info.short || '' : ''));
        row.appendChild(art);
        row.appendChild(txt);
        body.appendChild(row);
        const next = button('j-btn j-primary', LABEL_NOTE);
        const go = () => showRewards(list.slice(1), done);
        scope.on(next, 'click', go);
        actions.appendChild(next);
        G.setStepper(go);
      });
      if (fresh) { G.sfx('lock'); try { G.haptics.success(); } catch (e) { /* 햅틱 없음 */ } }
      G.logPush('k', '', (info ? info.name : id) + (info && info.short ? ' — ' + info.short : ''));
    };

    // 풀린 순간: 독백 → 보상 → 다음 노드
    const solvedMoment = () => {
      winSfx();
      buzz('success', 'hapWin', ONE_WIN_MS);
      const clean = mistakes <= 1;
      if (data.solved.indexOf(pid) < 0) data.solved.push(pid);
      if (clean && data.clean.indexOf(pid) < 0) data.clean.push(pid);
      const reward = (cfg.reward) || {};
      G.setFlags(reward.flags);
      G.setFlags(node.set);
      if (clean) G.setFlags(node.setIfClean);
      G.save();
      const clues = Array.isArray(reward.clues) ? reward.clues.slice() : [];
      const beats = beatsOf(cfg.solvedText);
      let i = 0;
      const after = () => showRewards(clues, finish);
      if (!beats.length) { after(); return; }
      openSlip('j-pzs-solved', (body, actions, slip) => {
        const put = () => {
          clear(body);
          const b = beats[i];
          const p = el('p', 'j-pzs-beat j-pzs-fade' + (b.s ? ' j-pzs-said' : ''));
          if (b.s) p.appendChild(el('span', 'j-pzs-speaker', b.s));
          renderMarkup(p, b.t, G.gloss, { onUnknown: G.warnGloss });
          body.appendChild(p);
          G.logPush(b.s ? 'd' : 'n', b.s, plainText(b.t));
          if (b.after) {
            const q = el('p', 'j-pzs-beat j-pzs-fade');
            renderMarkup(q, b.after, G.gloss, { onUnknown: G.warnGloss });
            body.appendChild(q);
            G.logPush('n', '', plainText(b.after));
          }
        };
        const step = () => { i += 1; if (i < beats.length) put(); else after(); };
        actions.appendChild(el('div', 'j-caret on'));
        scope.on(slip, 'click', (e) => { if (!(e.target.closest && e.target.closest('.j-gloss'))) step(); });
        put();
        G.setStepper(step);
      });
    };

    // 마지막 추론 문제
    const askVerdict = () => {
      const v = cfg.verdict;
      openSlip('j-pzs-verdict', (body, actions) => {
        body.appendChild(el('p', 'j-pzs-prompt', v.prompt || ''));
        const reply = el('p', 'j-pzs-reply');
        const opts = el('div', 'j-pzs-options');
        let right = null;
        (v.options || []).forEach((opt) => {
          const b = button('j-choice', '');
          b.appendChild(el('span', 'j-choice-label', opt.label));
          const pick = () => {
            reply.textContent = opt.reply || '';
            reply.classList.remove('on');
            void reply.offsetWidth;
            reply.classList.add('on');
            if (opt.correct) {
              clear(opts);
              reply.classList.add('j-right');
              G.sfx('seal');
              const cont = button('j-btn j-primary', LABEL_NOTE);
              scope.on(cont, 'click', solvedMoment);
              actions.appendChild(cont);
              G.setStepper(solvedMoment);
            } else {
              b.classList.add('j-wrong');
              b.disabled = true;
              ctx.mistake();
              // 낮은 화면에서는 대답이 접힌 아래에 놓일 수 있다. 보이는 곳까지 올린다.
              body.scrollTop = body.scrollHeight;
            }
          };
          scope.on(b, 'click', pick);
          if (opt.correct) right = pick;
          opts.appendChild(b);
        });
        body.appendChild(opts);
        body.appendChild(reply);
        G.setStepper(right || solvedMoment);
        if (!right) G.warn('퍼즐 ' + pid + ': verdict 에 정답이 없다');
      });
    };

    const ctx = {
      stage: els.pzstage,
      pad: els.pad,
      config: cfg,
      audio: audioOnce,
      haptics: hapticsOnce,
      art: { svg: (id, o) => G.svg(id, o), prop: propArt },
      clue: (id) => G.clueInfo(id),
      say: (line) => G.say(line),
      // 머리줄의 '지금 할 일' 한 줄을 바꾼다(단계가 넘어갈 때)
      guide: (text) => { if (!scope.dead && !solved) setGuide(text); },
      // 손끝이 찾는 것에 얼마나 가까운가(0~1): 머리줄에 번지는 등잔빛, 문턱을 넘어 가까워질 때만 작은 소리와 떨림
      near: (level) => {
        if (scope.dead || solved || NEAR_TYPES.indexOf(cfg.type) < 0) return;
        const v = Math.max(0, Math.min(1, Number(level) || 0));
        if (Math.abs(v - nearNow) >= 0.02 || (v === 0) !== (nearNow === 0)) {
          nearNow = v;
          els.pzhead.style.setProperty('--near', v.toFixed(2));
          els.pzhead.classList.toggle('is-near', v > 0.04);
        }
        while (nearStep > 0 && v < NEAR_STEPS[nearStep - 1] - NEAR_SLACK) nearStep -= 1;
        const up = NEAR_STEPS.filter((t) => v >= t).length;
        if (up <= nearStep || Date.now() - nearAt < NEAR_GAP_MS) return;
        nearStep = up;
        nearAt = Date.now();
        G.sfx('tick');
        try { G.haptics.light(); } catch (e) { /* 햅틱 없음 */ }
      },
      mistake: () => {
        mistakes += 1;
        // 첫 헛손질이 기척을 앞당긴다
        if (!dreadDone && mistakes === 1) { if (dreadTimer) scope.cancel(dreadTimer); dreadTimer = scope.timeout(dread, 700); }
        els.padwrap.classList.remove('j-miss');
        void els.padwrap.offsetWidth;
        els.padwrap.classList.add('j-miss');
        els.pzhead.classList.remove('is-miss');
        void els.pzhead.offsetWidth;
        els.pzhead.classList.add('is-miss');
        scope.cancel(missTimer);
        missTimer = scope.timeout(() => els.pzhead.classList.remove('is-miss'), MISS_MS);
        missSfx();
        buzz('warning', 'hapMiss', ONE_MISS_MS);
      },
      solved: () => {
        if (solved || scope.dead) return;
        solved = true;
        dreadDone = true;
        calmHead();
        els.pzhead.classList.add('is-solved');
        if (dreadTimer) { scope.cancel(dreadTimer); dreadTimer = 0; }
        if (timer) { timer.stop(); timer = null; }
        unlockSolve();
        G.closeSheet(true);
        const v = cfg.verdict;
        if (v && Array.isArray(v.options) && v.options.length) askVerdict();
        else solvedMoment();
      },
      reducedMotion: G.reduced,
    };

    const openHints = () => {
      G.openSheet({
        title: '힌트',
        cls: 'j-sheet-hint',
        build: (body, api) => {
          const mk = (label, sub) => {
            const row = el('div', 'j-hint-row');
            const b = button('j-choice', '');
            b.appendChild(el('span', 'j-choice-label', label));
            const out = el('p', 'j-hint-text');
            row.appendChild(b);
            row.appendChild(out);
            if (sub) out.textContent = sub;
            body.appendChild(row);
            return { b, out, row };
          };
          const one = mk(HINT_EYE);
          api.on(one.b, 'click', () => {
            clear(one.out);
            renderMarkup(one.out, cfg.hint1 || '', G.gloss, { onUnknown: G.warnGloss });
            one.row.classList.add('j-shown');
          });
          const granted = () => !!data.hints[pid];
          const two = mk(granted() ? HINT_LOUPE_SEEN : HINT_LOUPE);
          const showTwo = () => {
            clear(two.out);
            renderMarkup(two.out, cfg.hint2 || '', G.gloss, { onUnknown: G.warnGloss });
            two.row.classList.add('j-shown');
            two.b.querySelector('.j-choice-label').textContent = HINT_LOUPE_SEEN;
          };
          let asking = false;
          api.on(two.b, 'click', () => {
            if (granted()) { showTwo(); return; }
            if (asking) return;
            asking = true;
            const release = G.lock();
            G.adOpen = true;
            const settle = (ok) => () => {
              if (!asking) return;
              asking = false;
              G.adOpen = false;
              release();
              if (ok) { data.hints[pid] = true; G.save(); showTwo(); }
            };
            try {
              G.ads.requestRewarded('HINT', settle(true), settle(false));
            } catch (e) {
              G.warn('힌트의 쉼표를 열지 못했다: ' + (e && e.message));
              settle(true)();
            }
          });
        },
      });
    };

    const takeUp = (mod) => {
      try {
        handle = mod.mount(ctx);
        return true;
      } catch (e) {
        G.warn('퍼즐 ' + pid + ' mount: ' + (e && e.message));
        handle = null;
        passBy();
        return false;
      }
    };
    const mount = (mod) => {
      closeSlip();
      G.root.classList.add('j-pz-live');
      if (!takeUp(mod)) return;
      // 모듈이 손수 넣은 그림(도구 누끼)이 끊기면(engine.js mend) 찢어진 그림 표시를 남기지 않고 도구를 다시 놓는다 —
      // 끊긴 그림은 이미 적혀 있어(Art.fail) 이번에는 선 그림으로 선다
      let mends = 0;
      let mendTimer = 0;
      G.mendPuzzle = () => {
        if (mendTimer || mends >= MEND_MAX) return;
        mendTimer = scope.timeout(() => {
          mendTimer = 0;
          if (solved || solveLock || !handle) return;
          mends += 1;
          putDown();
          calmHead();
          setGuide(guideOf(cfg));
          takeUp(mod);
        }, MEND_MS);
      };
      if (!stopLines) stopLines = autoBreak([els.pzstage, els.pad, els.pzsheet]);
      if (!dreadDone) {
        const after = Number(cfg.dread.after) > 0 ? Number(cfg.dread.after) : DREAD_AFTER_S;
        dreadTimer = scope.timeout(dread, after * 1000);
      }
      if (node.timeLimit > 0) {
        timer = G.startTimer(G.nodeId, node.timeLimit, scope, () => {
          backToStory();
          G.clearStory();
          G.go(node.timeoutNext || node.next);
        });
      }
      G.setStepper(() => {
        if (solved) return;
        G.setStepper(null);
        solveLock = G.lock();
        try {
          if (handle && typeof handle.debugSolve === 'function') handle.debugSolve();
          else { G.warn('퍼즐 ' + pid + ': debugSolve 가 없다'); ctx.solved(); }
        } catch (e) {
          G.warn('퍼즐 ' + pid + ' debugSolve: ' + (e && e.message));
          unlockSolve();
        }
      });
    };

    // ── 도구 받기 ── 이미 와 있으면 곧장 연다. 아니면 조작판에 기다리는 불 하나를 두고, 끊기면 다시 부를 손을 준다.
    // 장면을 떠나면(scope.dead) 뒤늦게 온 도구는 아무것도 열지 않는다.
    let misses = 0;
    const waitNote = (cls, line) => {
      clear(els.pad);
      const box = el('div', cls);
      box.setAttribute('role', 'status');
      box.appendChild(el('p', cls + '-text', line));
      els.pad.appendChild(box);
      return box;
    };
    const notLoaded = () => {
      misses += 1;
      const box = waitNote('j-pz-failed', LINE_NOT_LOADED);
      const row = el('div', 'j-pz-failed-actions');
      box.appendChild(row);
      const again = () => { coming = G.loadPuzzle(cfg.type); fetchTool(); };
      const put = (cls, label, fn) => {
        const b = button('j-btn ' + cls, label);
        scope.on(b, 'click', fn);
        row.appendChild(b);
      };
      put('j-primary', LABEL_RELOAD, again);
      if (misses > 1) put('j-quiet', LABEL_PASS, passBy);
      G.setStepper(misses > 1 ? passBy : again);
    };
    const fetchTool = () => {
      const here = G.loadedPuzzle(cfg.type);
      if (here) { mount(here); return; }
      G.setStepper(null);
      const release = G.lock(); // 자동 플레이는 도구가 올 때까지 기다린다
      scope.add(release);
      clear(els.pad);
      const soon = scope.timeout(() => {
        const box = waitNote('j-pz-loading', LINE_LOADING);
        box.insertBefore(el('span', 'j-pz-loading-lamp'), box.firstChild);
      }, LOADING_AFTER_MS);
      const settle = (fn) => (x) => {
        release();
        if (scope.dead) return;
        scope.cancel(soon);
        clear(els.pad);
        fn(x);
      };
      coming.then(settle(mount), settle((e) => {
        if (e && e.unknown) { G.warn('puzzle 노드 ' + G.nodeId + ': ' + e.message); passBy(); } else notLoaded();
      }));
    };

    const enterPad = () => {
      G.setMode('puzzle');
      G.setBust(null);
      G.clearStory();
      G.closeSheet(true);
      els.pztitle.textContent = cfg.title || '';
      els.pzgoal.textContent = cfg.goal || '';
      openGoal(false);
      calmHead();
      setGuide(guideOf(cfg));
      els.pzhint.onclick = openHints;
      G.setTap(null);
      if (G.syncStage) G.syncStage(); // 모듈이 자리를 재기 전에 무대의 높이를 정한다
      fetchTool();
    };

    // 노드 글 뒤에 퍼즐 안내(intro)가 같은 이야기 칸에서 한 박자씩 이어지고, 마지막 탭에서 도구가 바로 열린다(시작 창 없음).
    const asList = (t) => (t === undefined || t === null ? [] : Array.isArray(t) ? t : [t]);
    const lead = asList(node.text).concat(asList(cfg.intro));
    if (beatsOf(lead).length) G.playBeats(lead, {}, enterPad);
    else enterPad();
  };

  // 궤짝 미리보기에서 쓰는 작은 그림 도우미를 셸도 함께 쓴다.
  G.putArt = (host, assetId, withLabel) => putSvg(host, G.svg(assetId, { label: !!withLabel }), 'contain');
}
