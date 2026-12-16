// 엔진 보조 — 박자 재생기와 이야기 노드 러너(line, record, choice, hub, clue, branch, ending).
import { el, clear, button, putSvg, markWait, typewriter, fitText, px } from './ui.js';
import { breakLines, unbreakLines } from './linebreak.js';
import { sealSvg } from './seal.js';
import { beatsOf, plainText, renderMarkup } from './gloss.js';
import { testCond } from './state.js';

const SPEEDS = [15, 28, 64];
const LIST_GUARD_MS = 600;   // 선택지가 떠오른 직후 손끝을 삼키는 시간
const LINE_LAMP_OUT = '등잔이 꺼져 있다. 어둠 속에서는 글자가 읽히지 않는다.';
const LINE_NO_CHOICE = '고를 수 있는 것이 남아 있지 않았다. 나는 그대로 걸음을 옮긴다.';
const LINE_CLUE_OWNED = '이미 궤짝에 넣어 둔 것이다.';
const LINE_CLUE_MISSING = '손에 잡힌 것이 무엇인지 기록이 남아 있지 않다.';

export function installStory(G) {
  const els = G.els;
  const S = () => G.store.data;

  G.cps = () => (G.turbo ? 9999 : SPEEDS[S().settings.speed] || SPEEDS[1]);

  // 패널의 이야기 영역 탭. 풀이 말풍선이 떠 있으면 그 탭은 말풍선만 닫는다(엔진의 캡처 리스너가 처리).
  let tapFn = null;
  G.setTap = (fn) => { tapFn = fn || null; };
  els.story.addEventListener('click', (e) => {
    if (e.target && e.target.closest && e.target.closest('button')) return;
    if (!G.lamp.on && !G.patrol) { G.note(LINE_LAMP_OUT); return; }
    if (tapFn) tapFn();
  }, { signal: G.signal });

  // ── 앞 박자 자취 ──
  // 박자를 넘기면 방금 읽은 박자가 지금 박자 위에 흐리게 남는다. 다시 그리지 않고 읽던 그 글(글자 · 뜻 마디 줄바꿈 ·
  // 이름표 · 글자 크기)을 통째로 옮긴다 — 줄이 다시 흐르지 않아 눈이 읽던 자리를 잃지 않는다. 이어지는 서술 노드(line)로
  // 넘어갈 때 같은 장면이면 자취를 들고 간다(trailCarry). 선택지 목록이 서면 자리를 내준다.
  const TRAIL_MAX = 6;
  let trailCarry = null;
  let trailItems = []; // { b, node } — els.trail 의 지난 박자와 같은 순서
  let liveBeat = null; // 지금 els.text 에 올라 있는 박자
  const speakerNode = (b, hidden) => {
    const sp = el('div', 'j-speaker on' + (hidden ? ' j-same' : ''), b.s);
    sp.dataset.who = b.s;
    return sp;
  };
  // 지금 박자의 DOM 을 지난 박자로 옮긴다
  const pastFromLive = (b) => {
    const past = el('div', 'j-past');
    if (b.s) past.appendChild(speakerNode(b, els.speaker.classList.contains('j-same')));
    const body = el('div', 'j-past-text');
    body.style.fontSize = els.text.style.fontSize;
    while (els.text.firstChild) body.appendChild(els.text.firstChild);
    body.querySelectorAll('.j-ch').forEach((s) => s.classList.add('on'));
    past.appendChild(body);
    els.speaker.classList.remove('on');
    liveBeat = null;
    return past;
  };
  // 들고 온 박자가 DOM 없이 왔을 때(되돌아온 화면 등) 같은 모양으로 새로 그린다
  const pastFresh = (b) => {
    const past = el('div', 'j-past');
    if (b.s) past.appendChild(speakerNode(b, false));
    const body = el('div', 'j-past-text');
    renderMarkup(body, quoted(b), G.gloss, { onUnknown: G.warnGloss });
    if (b.s && b.after) { const span = el('span', 'j-after'); body.appendChild(span); renderMarkup(span, b.after, G.gloss, {}); }
    past.appendChild(body);
    return past;
  };
  const trailDrop = () => { const it = trailItems.shift(); if (it && it.node.parentNode) it.node.parentNode.removeChild(it.node); };
  const trailAppend = (it, fresh) => {
    els.trail.appendChild(it.node);
    // 지금 박자에서 지난 박자로: 흐려지는 것만 보인다(opacity). 들고 온 박자는 이미 흐린 채로 붙인다.
    if (fresh) {
      it.node.style.opacity = '1';
      requestAnimationFrame(() => { it.node.style.opacity = ''; });
    }
    trailItems.push(it);
    if (!it.node.querySelector('br.j-lb')) breakLines(it.node.querySelector('.j-past-text'));
    while (trailItems.length > TRAIL_MAX) trailDrop();
  };
  const trailPush = (b) => {
    if (!b || !b.t) return;
    trailAppend({ b, node: b === liveBeat && els.text.firstChild ? pastFromLive(b) : pastFresh(b) }, true);
  };
  const trailReset = () => { clear(els.trail); trailItems = []; };
  // 지금 박자가 들어갈 자리를 남기고 오래된 박자부터 뺀다. 빠진 높이만큼 글이 튀지 않게, 남은 글을 그 자리에서 미끄러뜨린다.
  const reduceMotion = (() => { try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } })();
  // 빼기는 박자를 올리는 동안 여러 번 일어날 수 있다 — 처음 빼기 전의 자리를 적어 두고, 다 뺀 뒤 한 번만 미끄러뜨린다.
  let trimFrom = null;
  const trailTrim = () => {
    let guard = 0;
    while (guard++ < 12 && trailItems.length && els.textbox.scrollHeight > els.textbox.clientHeight + 1) {
      if (trimFrom === null && trailItems.length > 1) trimFrom = { node: trailItems[trailItems.length - 1].node, top: trailItems[trailItems.length - 1].node.getBoundingClientRect().top };
      trailDrop();
    }
  };
  const trailSlide = () => {
    const from = trimFrom;
    trimFrom = null;
    if (!from || reduceMotion || G.turbo || from.node.parentNode !== els.trail) return;
    const dy = from.top - from.node.getBoundingClientRect().top;
    if (!(dy > 1)) return;
    [els.trail, els.speaker, els.text].forEach((n) => {
      n.style.transition = 'none';
      n.style.transform = 'translateY(' + Math.round(dy) + 'px)';
    });
    els.textbox.getBoundingClientRect();
    [els.trail, els.speaker, els.text].forEach((n) => {
      n.style.transition = 'transform 0.26s cubic-bezier(0.2, 0.7, 0.2, 1)';
      n.style.transform = '';
    });
  };
  // 남의 말은 따옴표 안에(데이터는 그대로). 이름표 없는 따옴표는 나(루카스)의 말이다.
  const quoted = (b) => {
    const t = String(b.t || '');
    if (!b.s || /^\s*[“"‘']/.test(t)) return t;
    return '“' + t + '”';
  };

  G.clearStory = () => {
    trailReset();
    liveBeat = null;
    clear(els.text);
    clear(els.extra);
    clear(els.list);
    els.speaker.textContent = '';
    els.speaker.classList.remove('on', 'j-same');
    els.caret.classList.remove('on');
    els.textbox.classList.remove('j-compact', 'j-dimtext', 'j-centered', 'j-notrail');
    els.story.classList.remove('j-has-list', 'j-fade', 'j-solo');
    els.text.style.fontSize = '';
    if (G.syncStage) G.syncStage();
  };

  const baseSize = () => {
    els.text.style.fontSize = '';
    return Math.round(px(getComputedStyle(els.text).fontSize, 16));
  };

  // 글자를 상자에 맞춘다. 웹폰트가 늦게 도착하면(느린 망 · 첫 실행) 폭이 바뀌므로 도착한 뒤 같은 크기 상한으로 한 번 더 맞춘다.
  // 줄은 뜻 마디에서 바꾼다(linebreak.js) — 바꾼 줄이 하나 늘어 넘치면 오래된 자취부터 빼고, 그래도 넘치면 한 단계 작게.
  let fitMax = 0;
  const over = () => els.textbox.scrollHeight > els.textbox.clientHeight + 1 || els.textbox.scrollWidth > els.textbox.clientWidth + 1;
  // 가운데 선 시네마틱 한 줄은 두 줄 길이를 고르게
  const lbOpts = () => ({ balanced: !!(G.node && G.node.noTrail) });
  const fitNow = (max) => {
    fitMax = max;
    unbreakLines(els.text);
    let size = fitText(els.textbox, els.text, max, 11);
    breakLines(els.text, lbOpts());
    trailTrim();
    let guard = 0;
    while (guard++ < 4 && size > 11 && over()) {
      size -= 1;
      els.text.style.fontSize = size + 'px';
      breakLines(els.text, lbOpts());
    }
  };
  const refit = () => {
    try {
      trailItems.forEach((it) => { const body = it.node.querySelector('.j-past-text'); if (body) breakLines(body); });
      if (!fitMax || !els.text.firstChild) return;
      trailTrim();
      fitNow(fitMax);
    } catch (e) { /* 맞추지 못해도 글은 보인다 */ }
  };
  // 화면이 돌거나 무대의 높이가 바뀌면(view.js) 지금 글을 새 상자에 다시 맞춘다
  G.refit = refit;
  let rt = 0;
  window.addEventListener('resize', () => { G.life.cancel(rt); rt = G.life.timeout(refit, 120); }, { signal: G.signal });
  try {
    const fonts = typeof document !== 'undefined' ? document.fonts : null;
    if (fonts) {
      if (fonts.ready && typeof fonts.ready.then === 'function') fonts.ready.then(refit, () => {});
      if (typeof fonts.addEventListener === 'function') fonts.addEventListener('loadingdone', refit, { signal: G.signal });
    }
  } catch (e) { /* 글꼴 API 가 없으면 시스템 글꼴 그대로 */ }

  // 박자 하나를 패널에 올린다. typed=false 면 한 번에 보인다.
  const putBeat = (b, typed, onTyped) => {
    els.speaker.textContent = b.s || '';
    els.speaker.dataset.who = b.s || '';
    els.speaker.classList.toggle('on', !!b.s);
    // 같은 사람이 잇달아 말하면 이름표는 한 번만(바로 위 지난 박자가 같은 사람의 말 한 줄일 때)
    const prev = trailItems.length ? trailItems[trailItems.length - 1].b : null;
    els.speaker.classList.toggle('j-same', !!(b.s && prev && prev.s === b.s && !prev.after));
    els.textbox.classList.toggle('j-dialogue', !!b.s);
    clear(els.text);
    liveBeat = b;
    // 시네마틱(noTrail) 박자는 화면 한가운데 한 줄로 선다 — 엄지가 닿는 자리라 풀이 말풍선을 달지 않는다
    // (용어를 탭할 수 있으면 탭이 말풍선만 열고 닫아 글이 넘어가지 않는다)
    const lookup = G.node && G.node.noTrail ? null : G.gloss;
    let chars = renderMarkup(els.text, quoted(b), lookup, { perChar: true, onUnknown: lookup ? G.warnGloss : null });
    // 문단 머리의 여는 따옴표는 왼쪽 여백 밖으로 내민다 — 글자 기둥이 서술과 똑같이 선다
    if (chars.length && chars[0].textContent === '“') chars[0].classList.add('j-q-open');
    // 대사 뒤 서술: 대사 아래 줄에 내레이션으로, 잠깐 숨을 쉰 뒤 이어서 찍힌다(붓 소리 없음)
    let afterFirst = null;
    if (b.s && b.after) {
      const span = el('span', 'j-after');
      els.text.appendChild(span);
      const more = renderMarkup(span, b.after, lookup, { perChar: true, onUnknown: lookup ? G.warnGloss : null });
      if (more.length) { afterFirst = more[0]; afterFirst.dataset.br = '1'; }
      chars = chars.concat(more);
    }
    const size = baseSize();
    els.text.style.fontSize = size + 'px';
    trimFrom = null;
    [els.trail, els.speaker, els.text].forEach((n) => { if (n.style.transform) { n.style.transition = 'none'; n.style.transform = ''; } });
    trailTrim();
    fitNow(size);
    trailSlide();
    const brush = b.s && typed ? (ch) => { if (!afterFirst || !afterFirst.classList.contains('on')) G.brush(ch); } : null;
    return typewriter(chars, typed ? G.cps() : 9999, G.scope, onTyped, brush);
  };

  // 박자 연출 — 박자가 찍히는 순간 한 번 실행한다(계약 4.1). 장면 전환은 섬광 컷처럼 곧바로 바꾼다.
  const each = (v, fn) => (Array.isArray(v) ? v : [v]).forEach((x) => { if (typeof x === 'string' && x) fn(x); });
  G.beatCue = (b) => {
    try {
      if (!b) return;
      if (typeof b.scene === 'string' && b.scene) G.setScene(b.scene, true);
      if (b.show !== undefined) G.setShow(b.show || null);
      each(b.sfx, (n) => G.sfx(n));
      each(b.fx, (n) => G.fx(n));
      if (typeof b.haptic === 'string' && typeof G.haptics[b.haptic] === 'function') G.haptics[b.haptic]();
      if (typeof b.bpm === 'number') G.heart(b.bpm);
    } catch (e) { /* 연출이 없어도 글은 이어진다 */ }
  };

  // TEXT 를 한 박자씩. opts.hold: 마지막 박자가 다 찍히면 탭을 기다리지 않고 onDone.
  // opts.dark: 등잔이 꺼진 채로도 넘길 수 있다(순찰의 어둠 속 독백).
  G.playBeats = (text, opts, onDone) => {
    const o = opts || {};
    const beats = beatsOf(text);
    // noTrail 노드: 앞 박자를 쌓지 않고 지금 한 박자만 어둠 속에 세운다(콜드 오픈 · 사혈 같은 긴장 구간)
    const solo = !!(G.node && G.node.noTrail);
    const finish = () => { if (onDone) onDone(); };
    if (!beats.length) { finish(); return null; }
    let i = -1;
    let tw = null;
    let ended = false;
    els.textbox.classList.toggle('j-dimtext', !!o.dim);
    els.textbox.classList.remove('j-compact');
    els.textbox.classList.toggle('j-notrail', solo);
    // 같은 장면의 앞 노드에서 들고 온 자취(어둠 속 독백 · 흐린 글에는 잇지 않는다)
    const carry = trailCarry;
    trailCarry = null;
    trailReset();
    if (carry && !solo && !o.dark && !o.dim && carry.scene === G.sceneNow()) carry.items.forEach(trailAppend);
    const end = () => {
      if (ended) return;
      ended = true;
      els.caret.classList.remove('on');
      G.setTap(null);
      G.setStepper(null);
      finish();
    };
    const showBeat = (idx) => {
      if (idx > 0 && !solo && !o.dark && !o.dim) trailPush(beats[idx - 1]);
      i = idx;
      const b = beats[i];
      G.pop.close();
      els.caret.classList.remove('on');
      if (!o.keepBust) G.setBust(b.p || null);
      if (!o.silentLog) {
        G.logPush(b.s ? 'd' : 'n', b.s, plainText(b.t));
        if (b.after) G.logPush('n', '', plainText(b.after));
      }
      G.beatCue(b);
      if (typeof b.sus === 'number' && b.sus && G.chapter && G.nodeId && G.nodeId.charAt(0) !== '_') {
        const key = 'f' + G.chapter.act + '_eye_' + G.nodeId + '_' + i;
        const fl = S().flags;
        if (!fl[key]) { fl[key] = true; if (G.addSus(b.sus, b.who)) { ended = true; G.caught(); return; } }
      }
      const last = i === beats.length - 1;
      let sync = true;
      let typedNow = false;
      tw = putBeat(b, true, () => {
        if (last && o.hold) {
          if (sync) typedNow = true; else end();
        } else {
          els.caret.classList.add('on');
        }
      });
      sync = false;
      if (typedNow) end();
    };
    const advance = () => {
      if (ended) return;
      if (!G.lamp.on && !o.dark) { G.note(LINE_LAMP_OUT); return; }
      if (tw && !tw.done) { tw.finish(); return; }
      if (i < beats.length - 1) showBeat(i + 1);
      else {
        // 다음 노드가 같은 장면의 서술이면 이 자취를 이어 받는다(G.runners.line 이 소비)
        if (o.carry && !solo && !o.dark && !o.dim) {
          // 마지막 박자도 지금 자리 그대로 자취가 된다 — 다음 노드의 첫 박자가 그 아래에 선다
          trailPush(beats[i]);
          trailCarry = { scene: G.sceneNow(), items: trailItems.slice(-TRAIL_MAX) };
        }
        end();
      }
    };
    G.setTap(advance);
    G.setStepper(advance);
    showBeat(0);
    // 두 손이 다 묶인 순찰(등잔을 누르고 버티는 동안)에서는 그림자의 걸음이 글을 넘긴다 — n 번째 박자가 아직이면 그리로 간다
    return {
      to: (n) => {
        if (ended || i >= n || n >= beats.length) return;
        if (tw && !tw.done) tw.finish();
        showBeat(n);
      },
    };
  };

  // 마지막 박자만 조용히 다시 올린다(되돌아온 hub).
  G.showLastBeat = (text) => {
    const beats = beatsOf(text);
    if (!beats.length) { clear(els.text); els.speaker.classList.remove('on'); return; }
    const b = beats[beats.length - 1];
    G.setBust(b.p || null);
    putBeat(b, false, null);
  };

  // 선택지·hub·엔딩 버튼 목록. items: [{ label, cls, visited, onPick }]
  G.showList = (items, opts) => {
    const o = opts || {};
    clear(els.list);
    els.list.className = 'j-list' + (o.grid ? ' j-list-grid' : '');
    if (o.head) els.list.appendChild(el('div', 'j-list-head', o.head));
    trailReset();
    els.story.classList.add('j-has-list');
    els.textbox.classList.add('j-compact');
    els.caret.classList.remove('on');
    const buttons = [];
    // 글을 넘기던 손이 방금 떠오른 단추를 읽기도 전에 누르지 않게, 처음의 손끝은 삼킨다(자동 플레이의 click() 은 손이 아니다)
    const openAt = performance.now() + LIST_GUARD_MS;
    items.forEach((it, idx) => {
      const b = button('j-choice' + (it.cls ? ' ' + it.cls : '') + (it.risk ? ' j-risky' : ''), '');
      if (it.hint) {
        const col = el('span', 'j-choice-text');
        col.appendChild(el('span', 'j-choice-label', it.label));
        const hint = el('span', 'j-choice-hint');
        // 위험한 손이면 '— 뒤'(대가)를 주홍으로: 무엇을 거는지가 먼저 읽힌다
        const cut = it.risk ? it.hint.indexOf(' — ') : -1;
        if (cut > 0) { hint.textContent = it.hint.slice(0, cut + 3); hint.appendChild(el('span', 'j-choice-hint-cost', it.hint.slice(cut + 3))); }
        else hint.textContent = it.hint;
        col.appendChild(hint);
        b.appendChild(col);
      } else b.appendChild(el('span', 'j-choice-label', it.label));
      // 누가 볼 수 있는 손: 작은 낙관 n 개 + 그 아래 볼 사람의 이름(그 사람의 빛 — 이름표 · 의심 한 줄과 같은 색)
      if (it.risk) {
        const n = Math.min(3, it.risk);
        const m = el('span', 'j-choice-eye');
        m.setAttribute('role', 'img');
        m.setAttribute('aria-label', '의심 ' + ['', '한', '두', '세'][n] + ' 칸' + (it.who ? ' · 볼 사람 ' + it.who : ''));
        const seals = el('span', 'j-choice-seals');
        for (let k = 0; k < n; k++) seals.appendChild(sealSvg('j-seal-mini'));
        m.appendChild(seals);
        if (it.who) {
          const w = el('span', 'j-choice-who', it.who);
          w.dataset.who = it.who;
          m.appendChild(w);
        }
        b.appendChild(m);
      }
      if (it.visited) { b.classList.add('j-visited'); b.appendChild(el('span', 'j-check', '✓')); }
      b.style.animationDelay = (G.turbo ? 0 : 70 * idx) + 'ms';
      G.scope.on(b, 'click', (e) => {
        if (e.isTrusted && performance.now() < openAt) return;
        if (!G.lamp.on) { G.note(LINE_LAMP_OUT); return; }
        if (G.pop.close()) return;
        it.onPick();
      });
      els.list.appendChild(b);
      buttons.push(b);
    });
    els.list.scrollTop = 0;
    if (G.syncStage) G.syncStage();
    // 목록이 자리를 잡은 뒤 남은 높이에 글을 맞춘다 — 넘칠 때만 줄인다(읽던 질문이 갑자기 작아지지 않게).
    fitNow(baseSize());
    // 선택지 · 뜻 한 줄도 두 줄이 되면 뜻 마디에서, 두 줄 길이를 고르게
    if (!o.grid) buttons.forEach((bt) => bt.querySelectorAll('.j-choice-label, .j-choice-hint').forEach((n) => breakLines(n, { balanced: true })));
    return buttons;
  };

  // ── 새벽 선(timeLimit). 만료가 거듭될수록 25%씩 너그러워진다(최대 +100%). ──
  G.startTimer = (nodeId, seconds, scope, onExpire) => {
    const data = S();
    const n = data.timeouts[nodeId] || 0;
    const duration = Math.max(1, Number(seconds) || 0) * 1000 * (1 + Math.min(1, 0.25 * n));
    let half = false;
    let late = false;
    els.dawn.classList.add('on');
    els.dawnGold.style.opacity = '0';
    const stopVisual = () => { els.dawn.classList.remove('on'); els.dawnGold.style.opacity = '0'; };
    scope.add(stopVisual);
    const ticker = scope.ticker(duration, (p) => {
      els.dawnGold.style.opacity = p.toFixed(3);
      if (!half && p >= 0.5) { half = true; G.sfx('rooster'); }
      if (!late && p >= 0.85) { late = true; G.sfx('rooster'); }
    }, () => {
      data.timeouts[nodeId] = Math.min(8, n + 1);
      G.sfx('rooster');
      G.setTap(null);
      G.setStepper(null);
      els.story.classList.add('j-fade');
      G.after(scope, 700, () => { stopVisual(); onExpire(); });
    }, G.held);
    return { stop() { ticker.stop(); stopVisual(); } };
  };

  // ── 6초 결단(choice.quick). 심지가 오른쪽에서부터 타 들어가고 심장이 빨라진다. 시트 · 쉼표 · 풀이 말풍선이 열린 동안은 멈춘다. ──
  // 심지는 6초보다 짧지 않고, 글 속도를 '느리게'로 둔 손에게는 한 배 반 길게 탄다(라벨 · 뜻 한 줄을 읽을 시간).
  const QUICK_MIN = 6;
  const QUICK_SLOW = 1.5;
  G.startQuick = (seconds, scope, onExpire) => {
    const slow = (S().settings && S().settings.speed) === 0;
    const duration = Math.max(QUICK_MIN, Number(seconds) || QUICK_MIN) * (slow ? QUICK_SLOW : 1) * 1000;
    const from = performance.now() + LIST_GUARD_MS; // 단추가 손을 받기 시작할 때부터 심지가 탄다
    let stage = 0;
    els.quick.classList.add('on');
    G.root.classList.add('j-quickon');
    let secLeft = Math.ceil(duration / 1000);
    // 남은 초: 맨 숫자. 마지막 2초는 주홍, 초가 바뀔 때마다 한 번 움찔한다
    const setSec = (s) => {
      els.quickSec.textContent = String(s);
      els.quickSec.classList.toggle('j-last', s <= 2);
      els.quickSec.classList.remove('j-tick');
      void els.quickSec.offsetWidth;
      els.quickSec.classList.add('j-tick');
    };
    setSec(secLeft);
    els.quickFuse.style.transform = 'scaleX(1)';
    els.quickEmber.style.transform = 'translateX(0%)';
    G.heart(112);
    const stopVisual = () => { els.quick.classList.remove('on'); G.root.classList.remove('j-quickon'); };
    scope.add(stopVisual);
    const ticker = scope.ticker(duration, (p) => {
      els.quickFuse.style.transform = 'scaleX(' + (1 - p).toFixed(3) + ')';
      els.quickEmber.style.transform = 'translateX(' + (-p * 100).toFixed(2) + '%)'; // 불씨가 타는 끝을 따라간다
      const s = Math.max(1, Math.ceil((duration * (1 - p)) / 1000));
      if (s !== secLeft) { secLeft = s; setSec(s); G.sfx('tick'); }
      if (stage < 1 && p >= 0.5) { stage = 1; G.heart(132); }
      if (stage < 2 && p >= 0.8) { stage = 2; G.heart(150); try { G.haptics.light(); } catch (e) { /* 햅틱 없음 */ } }
    }, () => {
      stopVisual();
      G.setTap(null);
      G.setStepper(null);
      onExpire();
    }, () => G.held() || performance.now() < from);
    return { stop() { ticker.stop(); stopVisual(); } };
  };

  const visitable = (list) => (Array.isArray(list) ? list : []).filter((c) => c && testCond(c.if, S()));

  // ── line ──
  G.runners.line = (node) => {
    G.playBeats(node.text, { carry: true }, () => G.go(node.next));
  };

  // ── record: 위에는 사료 카드, 아래에는 독백 ──
  G.runners.record = (node, scope) => {
    G.setBust(null);
    G.showRecord({ source: node.source, text: node.text, original: node.original, note: node.note });
    scope.add(() => G.showRecord(null));
    G.sfx('paper');
    G.logPush('r', node.source || '', beatsOf(node.text).map((b) => plainText(b.t)).join(' '));
    G.playBeats(node.monologue, {}, () => G.go(node.next));
  };

  // ── choice ──
  G.runners.choice = (node, scope) => {
    const id = G.nodeId;
    const offer = () => {
      const options = visitable(node.choices);
      if (!options.length) {
        G.warn('choice ' + id + ': 조건을 통과한 선택지가 없다');
        G.playBeats(LINE_NO_CHOICE, { silentLog: true }, () => G.go(node.timeoutNext || (node.choices && node.choices[0] && node.choices[0].next)));
        return;
      }
      let timer = null;
      const pick = (c) => {
        if (timer) timer.stop();
        G.logPush('c', '', c.label);
        G.setFlags(c.set);
        G.markChosen(id, node.choices.indexOf(c));
        try { G.haptics.light(); } catch (e) { /* 햅틱 없음 */ }
        G.sfx('press');
        if (typeof c.sus === 'number' && c.sus && G.addSus(c.sus, c.who || node.who)) { G.caught(); return; }
        G.go(c.next);
      };
      G.showList(options.map((c) => ({ label: c.label, hint: c.hint, risk: c.sus > 0 ? c.sus : 0, who: c.sus > 0 ? c.who || node.who || '' : '', onPick: () => pick(c) })));
      G.lightEyes(node);
      if (node.quick > 0 && !G.turbo) {
        // 6초 결단: 심지가 다 타면 고르지 못한 것이다(timeoutNext, 의심 timeoutSus)
        timer = G.startQuick(node.quick, scope, () => {
          G.logPush('c', '', '……');
          if (typeof node.timeoutSus === 'number' && node.timeoutSus && G.addSus(node.timeoutSus, node.who)) { G.caught(); return; }
          G.go(node.timeoutNext || options[0].next);
        });
        // 놓치면 의심이 차는 심지가 처음 탈 때 한 번: 심지는 멈추고, 심지 · 남은 초 · 계기만 남아 짚어 준다
        if (node.timeoutSus > 0 && G.chapter.caught && !S().hints.quickIntro && !G.sheetOpen && G.explainQuick) {
          S().hints.quickIntro = true;
          G.explainQuick(node);
        }
      } else if (node.timeLimit > 0) timer = G.startTimer(id, node.timeLimit, scope, () => G.go(node.timeoutNext || options[0].next));
      G.setTap(null);
      G.setStepper(() => pick(G.choose(id, node.choices, options)));
    };
    if (beatsOf(node.text).length) G.playBeats(node.text, { hold: true }, offer);
    else { G.setBust(null); offer(); }
  };

  // ── hub: 유품함 뒤지기 ──
  G.runners.hub = (node) => {
    const id = G.nodeId;
    const data = S();
    const first = !Array.isArray(data.hubs[id]);
    if (first) data.hubs[id] = [];
    const seen = data.hubs[id];
    const KO_N = ['', '한', '두', '세', '네', '다섯'];
    const offer = () => {
      const all = visitable(node.spots);
      const pending = all.filter((s) => s.required && seen.indexOf(s.id) < 0);
      // 틈(turns): 그가 돌아오기 전에 뒤질 수 있는 자리 수. 다 쓰면 못 본 필수 자리만 남고, 그것도 보면 곧장 나간다
      const turns = Number(node.turns) > 0 ? Number(node.turns) : 0;
      const left = turns ? turns - seen.length : 0;
      if (turns && left <= 0 && !pending.length && node.exit && node.exit.next) {
        G.logPush('c', '', node.exit.label);
        G.go(node.exit.next);
        return;
      }
      const spots = turns && left <= pending.length ? pending : all;
      if (turns && !first) G.sfx('footstep');
      const goSpot = (s) => {
        const again = seen.indexOf(s.id) >= 0;
        if (!again) seen.push(s.id);
        G.logPush('c', '', s.label);
        try { G.haptics.light(); } catch (e) { /* 햅틱 없음 */ }
        G.sfx('press');
        // 위험한 자리(spots[].sus)는 처음 뒤질 때만 눈을 채운다
        if (!again && typeof s.sus === 'number' && s.sus && G.addSus(s.sus, s.who || node.who)) { G.caught(); return; }
        G.go(s.next);
      };
      const leave = () => {
        G.logPush('c', '', node.exit.label);
        G.sfx('press');
        G.go(node.exit.next);
      };
      const items = spots.map((s) => ({ label: s.label, hint: s.hint, risk: s.sus > 0 && seen.indexOf(s.id) < 0 ? s.sus : 0, who: s.sus > 0 && seen.indexOf(s.id) < 0 ? s.who || node.who || '' : '', visited: seen.indexOf(s.id) >= 0, onPick: () => goSpot(s) }));
      const canExit = !pending.length && node.exit && node.exit.next;
      if (canExit) items.push({ label: node.exit.label || '자리를 뜬다', cls: 'j-exit', onPick: leave });
      if (!items.length) { G.warn('hub ' + id + ': 갈 곳이 없다'); G.go(node.exit && node.exit.next); return; }
      const head = turns ? (node.turnsLabel || '그가 돌아오기 전에') + ' · ' + (KO_N[Math.max(0, left)] || String(left)) + ' 곳' : '';
      G.showList(items, { grid: spots.length > 3, head });
      G.lightEyes(node);
      G.setTap(null);
      G.setStepper(() => {
        const fresh = spots.filter((s) => seen.indexOf(s.id) < 0);
        if (fresh.length) goSpot(G.policy === 'last' ? fresh[fresh.length - 1] : fresh[0]);
        else if (canExit) leave();
        else goSpot(spots[0]);
      });
    };
    if (first && beatsOf(node.text).length) G.playBeats(node.text, { hold: true }, offer);
    else { G.showLastBeat(node.text); offer(); }
  };

  // ── clue: 궤짝에 넣는 순간 ──
  G.clueFlourish = (clueId, onDone) => {
    const info = G.clues[clueId];
    const fresh = G.grantClue(clueId);
    G.setBust(null);
    clear(els.text);
    els.speaker.classList.remove('on');
    clear(els.extra);
    const box = el('div', 'j-cluegain');
    box.appendChild(el('div', 'j-cluegain-tag', fresh ? '궤짝에 넣었다' : (info ? LINE_CLUE_OWNED : '궤짝에 넣지 못했다')));
    box.appendChild(el('div', 'j-cluegain-name', info ? info.name : '이름 없는 물건'));
    box.appendChild(el('p', 'j-cluegain-short', info ? info.short || '' : LINE_CLUE_MISSING));
    els.extra.appendChild(box);
    els.story.classList.add('j-solo');
    els.caret.classList.add('on');
    if (info && info.asset) { G.setShow(info.asset); G.riseShow(); }
    if (fresh) {
      G.sfx('lock');
      try { G.haptics.success(); } catch (e) { /* 햅틱 없음 */ }
      G.pulseChest();
    }
    G.logPush('k', '', (info ? info.name : clueId) + (info && info.short ? ' — ' + info.short : ''));
    const done = () => { G.setTap(null); G.setStepper(null); clear(els.extra); onDone(); };
    G.setTap(done);
    G.setStepper(done);
  };

  G.runners.clue = (node) => {
    const info = G.clues[node.clue];
    if (!info) G.warn('clue 노드 ' + G.nodeId + ': 등록되지 않은 단서 ' + node.clue);
    if (info && info.asset && !node.show) G.setShow(info.asset);
    G.playBeats(node.text, {}, () => G.clueFlourish(node.clue, () => G.go(node.next)));
  };

  // ── branch: 화면 없는 분기 ──
  G.runners.branch = (node) => {
    const cases = Array.isArray(node.cases) ? node.cases : [];
    const hit = cases.find((c) => c && testCond(c.if, S()));
    G.go(hit ? hit.next : node.next);
  };

  // ── ending: 한지 카드와 쉼표 ──
  G.runners.ending = (node, scope) => {
    const id = G.nodeId;
    const ch = G.chapter;
    const showCard = () => {
      const data = S();
      if (node.endingId && data.endings.indexOf(node.endingId) < 0) data.endings.push(node.endingId);
      if (data.finished.indexOf(ch.id) < 0) data.finished.push(ch.id);
      if (node.final) data.epilogueSeen = true;
      G.save();
      G.setMode('ending');
      G.setBust(null);
      G.setShow(null);
      const card = node.card || {};
      G.showRecord({ title: node.title || ch.title, source: card.source, text: card.text, original: card.original, note: card.note, ending: true });
      scope.add(() => G.showRecord(null));
      G.sfx('paper');
      G.clearStory();
      els.textbox.classList.add('j-centered');
      const box = el('div', 'j-endinfo');
      box.appendChild(el('div', 'j-endinfo-act', '제' + ch.act + '막 · ' + ch.title));
      const sum = node.final ? '등잔을 껐다. 창 밖의 회화나무는 그 자리에 서 있었다.'
        : node.nextChapter ? '밤 하나가 지나갔다. 궤짝은 조금 더 무거워졌다.'
          : '한 장이 넘어갔다. 먹은 아직 마르지 않았다.';
      box.appendChild(el('p', 'j-endinfo-sum', sum));
      els.extra.appendChild(box);
      const items = [];
      const proceed = () => {
        if (node.nextChapter) {
          if (data.unlocked.indexOf(node.nextChapter) < 0) data.unlocked.push(node.nextChapter);
          G.save();
          G.startChapter(node.nextChapter, { carry: true });
        } else {
          G.go(node.nextNode);
        }
      };
      let asked = false;
      const rest = () => {
        if (asked) return;
        asked = true;
        const release = G.lock();
        G.adOpen = true;
        const settle = (fn) => () => { if (!G.adOpen) return; G.adOpen = false; asked = false; release(); if (fn) fn(); };
        try {
          G.ads.requestRewarded('NEXT_CHAPTER', settle(proceed), settle(null));
        } catch (e) {
          G.warn('쉼표를 열지 못했다: ' + (e && e.message));
          settle(proceed)();
        }
      };
      if (node.nextChapter && G.chapterMap[node.nextChapter]) {
        items.push({ label: '짧은 쉼표 후 다음 막 열기', cls: 'j-primary', onPick: rest });
      } else if (node.nextNode) {
        items.push({ label: node.nextLabel || '짧은 쉼표 후 이어 보기', cls: 'j-primary', onPick: rest });
      }
      items.push({ label: '처음 화면으로', cls: 'j-quiet', onPick: () => G.toTitle() });
      G.showList(items);
      G.setTap(null);
      G.setStepper(() => items[0].onPick());
    };
    G.playBeats(node.text, {}, showCard);
    void id;
  };

  // 조용한 대체 한 줄(끊어진 노드 등). 탭하면 fn.
  G.calmLine = (line, fn) => {
    G.clearStory();
    G.setBust(null);
    G.playBeats(line, { silentLog: true }, fn);
  };

  // 궤짝·수첩 미리보기용: 단서 그림을 host 에 그린다.
  G.clueArt = (host, clueId, withLabel) => {
    const info = G.clues[clueId];
    putSvg(host, G.svg(info && info.asset ? info.asset : '', { label: !!withLabel }), 'contain');
    markWait(host);
  };
}
