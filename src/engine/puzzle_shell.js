// 엔진 보조 — 퍼즐 셸. 도입·목표·힌트 2단계·verdict·풀린 뒤의 독백·보상을 맡고,
// 가운데의 '조작'만 퍼즐 모듈(src/puzzles/*.js)에 넘긴다.
import { el, clear, button, putSvg } from './ui.js';
import { beatsOf, plainText, renderMarkup } from './gloss.js';
import { autoBreak, breakLines, unbreakLines } from './linebreak.js';

const LINE_SKIP = '이 수수께끼는 이미 풀었다. 손이 순서를 기억하고 있었다.';
const LINE_BROKEN = '도구가 손에 잡히지 않는다. 나는 이 대목을 접어 두고 걸음을 옮긴다.';
// 퍼즐 도구의 그림(미술 6차 도구 누끼, 투명 PNG) — 천칭 퍼즐(은비녀 시험 · 무거운 병)이 쓴다. 등록된 것만 경로를 준다.
// 캔버스 안 자리는 src/puzzles/alchemy_scale.js 의 PROP_RIG, 함께 바뀌는 묶음은 PROP_SETS.
const PROP_ART = ['prop_bowl', 'prop_hairpin', 'prop_hairpin_black', 'prop_scale_stand', 'prop_scale_beam', 'prop_scale_pan', 'prop_weight', 'prop_beans', 'prop_vial'];
const LABEL_NOTE = '받아 적는다';
// 등 뒤의 기척(cfg.dread): 남의 방에서 뒤지는 동안 한 번, 문밖에서 누가 지나간다. 시간 제한이 아니라 현장감이다.
const DREAD_AFTER_S = 18;
const DREAD_BPM = 84;
const DREAD_HEART_MS = 6000;
const HINT_EYE = '눈으로 다시 살핀다';
const HINT_LOUPE = '루페로 힌트 보기';
const HINT_LOUPE_SEEN = '루페로 본 것을 다시 읽는다';

export function installPuzzleShell(G) {
  const propArt = (id) => (PROP_ART.indexOf(id) >= 0 && G.art && typeof G.art.realUrl === 'function' ? G.art.realUrl(id) || '' : '');
  const els = G.els;
  const S = () => G.store.data;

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
    const mod = cfg ? G.puzzles[cfg.type] : null;
    const data = S();

    if (!cfg || !mod || typeof mod.mount !== 'function') {
      G.warn('puzzle 노드 ' + G.nodeId + ': 퍼즐 ' + pid + ' 을(를) 열 수 없다');
      G.calmLine(LINE_BROKEN, () => G.go(node.next));
      return;
    }
    if (data.solved.indexOf(pid) >= 0) {
      applyRewards(node, cfg, data.clean.indexOf(pid) >= 0);
      G.calmLine(LINE_SKIP, () => G.go(node.next));
      return;
    }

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
    let timer = null;
    let solveLock = null;
    const unlockSolve = () => { if (solveLock) { solveLock(); solveLock = null; } };

    const leavePad = () => {
      hushDread();
      if (timer) { timer.stop(); timer = null; }
      unlockSolve();
      if (stopLines) { stopLines(); stopLines = null; }
      if (handle) { try { handle.destroy(); } catch (e) { G.warn('퍼즐 ' + pid + ' destroy: ' + (e && e.message)); } handle = null; }
      clear(els.pad);
      clear(els.pzstage);
      closeSlip();
      G.root.classList.remove('j-pz-live');
      G.hushSay();
      els.pzgoal.classList.remove('j-open');
      els.pzhint.onclick = null;
      els.pzgoal.onclick = null;
      els.padwrap.classList.remove('j-miss');
    };
    scope.add(() => { leavePad(); if (G.mode === 'puzzle') G.setMode('story'); });

    const finish = () => {
      leavePad();
      G.setMode('story');
      G.clearStory();
      G.go(node.next);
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
        next.addEventListener('click', go);
        actions.appendChild(next);
        G.setStepper(go);
      });
      if (fresh) { G.sfx('lock'); try { G.haptics.success(); } catch (e) { /* 햅틱 없음 */ } }
      G.logPush('k', '', (info ? info.name : id) + (info && info.short ? ' — ' + info.short : ''));
    };

    // 풀린 순간: 독백 → 보상 → 다음 노드
    const solvedMoment = () => {
      G.sfx('success');
      try { G.haptics.success(); } catch (e) { /* 햅틱 없음 */ }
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
        slip.addEventListener('click', (e) => { if (!(e.target.closest && e.target.closest('.j-gloss'))) step(); });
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
              cont.addEventListener('click', solvedMoment);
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
          b.addEventListener('click', pick);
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
      audio: G.audio,
      haptics: G.haptics,
      art: { svg: (id, o) => G.svg(id, o), prop: propArt },
      clue: (id) => G.clueInfo(id),
      say: (line) => G.say(line),
      mistake: () => {
        mistakes += 1;
        // 첫 헛손질이 기척을 앞당긴다
        if (!dreadDone && mistakes === 1) { if (dreadTimer) scope.cancel(dreadTimer); dreadTimer = scope.timeout(dread, 700); }
        els.padwrap.classList.remove('j-miss');
        void els.padwrap.offsetWidth;
        els.padwrap.classList.add('j-miss');
        G.sfx('fail');
        try { G.haptics.warning(); } catch (e) { /* 햅틱 없음 */ }
      },
      solved: () => {
        if (solved || scope.dead) return;
        solved = true;
        dreadDone = true;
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
        build: (body) => {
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
          one.b.addEventListener('click', () => {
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
          two.b.addEventListener('click', () => {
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

    const mount = () => {
      closeSlip();
      G.root.classList.add('j-pz-live');
      try {
        handle = mod.mount(ctx);
      } catch (e) {
        G.warn('퍼즐 ' + pid + ' mount: ' + (e && e.message));
        handle = null;
        leavePad();
        G.setMode('story');
        G.calmLine(LINE_BROKEN, () => G.go(node.next));
        return;
      }
      if (!dreadDone) {
        const after = Number(cfg.dread.after) > 0 ? Number(cfg.dread.after) : DREAD_AFTER_S;
        dreadTimer = scope.timeout(dread, after * 1000);
      }
      if (node.timeLimit > 0) {
        timer = G.startTimer(G.nodeId, node.timeLimit, scope, () => {
          leavePad();
          G.setMode('story');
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

    const enterPad = () => {
      G.setMode('puzzle');
      G.setBust(null);
      G.clearStory();
      G.closeSheet(true);
      els.pztitle.textContent = cfg.title || '';
      els.pzgoal.textContent = cfg.goal || '';
      // 머리줄의 목표 글: 접혀 있을 땐 한 줄(말줄임), 펼치면 뜻 마디로 나눈다
      els.pzgoal.onclick = () => {
        if (els.pzgoal.classList.toggle('j-open')) requestAnimationFrame(() => breakLines(els.pzgoal));
        else unbreakLines(els.pzgoal);
      };
      els.pzhint.onclick = openHints;
      G.setTap(null);
      mount();
      if (!stopLines) stopLines = autoBreak([els.pzstage, els.pad, els.pzsheet]);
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
