// 1645, 회화나무가 본 밤 — 선언형 챕터 엔진.
// createGame({ root, chapters, glossary, loadPuzzle, loadedPuzzle, audio, haptics, ads, art }) 가 게임 하나를 띄운다.
// 돌려주는 것의 destroy() 는 듣는 귀 · 타이머 · 소리를 모두 거둔다 — 그 뒤 같은 root 에 다시 띄울 수 있다.
// 챕터는 순수 데이터(docs/CONTRACT.md §4~§6)이고, 이 엔진이 그것을 화면·소리·저장으로 옮긴다.
import { clear, createScope, prefersReducedMotion, fallbackSvg, onArtError, watchImages } from './ui.js';
import { createStore, chapterFlags, LOG_CAP, SUS_MAX } from './state.js';
import { installView } from './view.js';
import { installStory } from './story.js';
import { installLamp } from './lamp.js';
import { installPuzzleShell, PROP_ART } from './puzzle_shell.js';
import { installSheets } from './sheets.js';
import { installTitle } from './title.js';
import { MUSIC_RULES } from '../data/music.js';

export const ENGINE_VERSION = '1.0.0';

const BUILTIN_ASSETS = {
  obj_clock_stopped: { kind: 'obj', motif: 'clock', label: '멈춘 자명종' },
  bg_darkness: { kind: 'bg', motif: 'darkness', label: '어둠' },
  // 처음 화면의 표제 그림(tools/asset_pool.json 2차 발주). 납품 전에는 어둠 + 멈춘 자명종을 그린다.
  cg_title_key: { kind: 'cg', motif: 'garden', label: '표제 그림 — 회화나무가 본 밤' },
};
const LINE_LOST = '기록이 여기서 끊겨 있다. 나는 마지막으로 확실했던 자리로 돌아간다.';
const quiet = (obj) => (obj && typeof obj === 'object' ? obj : {});

export function createGame(opts) {
  const o = opts || {};
  const root = o.root;
  if (!root) throw new Error('createGame: root 요소가 없다');

  const chapters = (Array.isArray(o.chapters) ? o.chapters : []).filter((c) => c && typeof c.id === 'string' && c.nodes);
  const chapterMap = {};
  chapters.forEach((c) => { chapterMap[c.id] = c; });

  // 게임 하나의 수명. window · document · root 에 거는 귀는 모두 G.signal 로, 장면보다 오래 사는 타이머는 G.life 로 건다.
  const life = createScope();
  const rootClass = root.className;

  const G = {
    root,
    life,
    signal: life.signal,
    chapters,
    chapterMap,
    glossary: quiet(o.glossary),
    // 퍼즐 모듈은 처음 쓰일 때 받는다(src/puzzles/registry.js)
    loadPuzzle: (type) => (typeof o.loadPuzzle === 'function' ? o.loadPuzzle(type) : Promise.reject(new Error('퍼즐을 받을 길이 없다'))),
    loadedPuzzle: (type) => (typeof o.loadedPuzzle === 'function' ? o.loadedPuzzle(type) : null),
    audio: quiet(o.audio),
    haptics: quiet(o.haptics),
    ads: quiet(o.ads),
    art: quiet(o.art),
    store: createStore(),
    errors: [],
    clues: {},
    runners: {},
    chapter: null,
    node: null,
    nodeId: null,
    scope: createScope(),
    mode: 'title',
    turbo: false,
    policy: 'first',
    reduced: prefersReducedMotion(),
    adOpen: false,
    stepper: null,
  };
  const S = () => G.store.data;

  // ── 오류 수집 ──
  const pushError = (msg) => {
    const line = String(msg);
    if (G.errors.indexOf(line) < 0 && G.errors.length < 200) G.errors.push(line);
  };
  G.warn = (msg) => pushError('warn: ' + msg);
  const unknownGloss = {};
  G.warnGloss = (key) => {
    if (unknownGloss[key]) return;
    unknownGloss[key] = true;
    G.warn('풀이 없는 용어 [[' + key + ']] @' + (G.nodeId || 'title'));
  };
  window.addEventListener('error', (e) => {
    const where = e && e.filename ? ' @' + String(e.filename).split('/').pop() + ':' + e.lineno : '';
    pushError('error: ' + ((e && e.message) || 'unknown') + where);
  }, { signal: G.signal });
  window.addEventListener('unhandledrejection', (e) => {
    const r = e && e.reason;
    pushError('rejection: ' + String((r && r.message) || r));
  }, { signal: G.signal });

  // ── 걸음(자동 플레이)과 바쁨 표시 ──
  let busy = 0;
  G.lock = () => {
    busy += 1;
    let open = true;
    return () => { if (open) { open = false; busy -= 1; } };
  };
  G.setStepper = (fn) => { G.stepper = typeof fn === 'function' ? fn : null; };
  G.isIdle = () => busy === 0 && !!G.stepper;
  // 손이 이야기 밖에 가 있는 동안(시트 · 처음 한 번의 설명 · 쉼표 · 풀이 말풍선): 6초 결단 · 새벽 선 · 순찰 · 기척의 시계가 멈춘다
  G.held = () => !!(G.sheetOpen || G.adOpen || (G.pop && G.pop.isOpen));
  G.ms = (x) => (G.turbo ? Math.min(x, 20) : x);
  G.after = (scope, ms, fn) => {
    const release = G.lock();
    scope.add(release);
    scope.timeout(() => { release(); fn(); }, G.ms(ms));
  };

  // ── 서비스 래퍼 ──
  G.sfx = (name) => { try { if (name && typeof G.audio.sfx === 'function') G.audio.sfx(name); } catch (e) { /* 소리 없음 */ } };
  // 대사가 찍히는 동안 붓이 한지를 스친다 — 글자마다가 아니라 서너 글자에 한 번, 고르지 않은 간격으로(전자음은 쓰지 않는다)
  let brushAt = 0;
  G.brush = (ch) => {
    try {
      if (!ch || /[\s.,…·?!"'“”‘’()\[\]]/.test(ch)) return;
      const now = Date.now();
      if (now < brushAt) return;
      if (typeof G.audio.voiceBusy === 'function' && G.audio.voiceBusy()) return; // 목소리가 나는 대사는 붓 소리 없이
      brushAt = now + 130 + Math.random() * 130;
      G.sfx('brush');
    } catch (e) { /* 소리 없음 */ }
  };
  G.voice = (id) => { try { if (id && !G.turbo && typeof G.audio.voice === 'function') G.audio.voice(id); } catch (e) { /* 소리 없음 */ } };
  const ambient = (name) => { try { if (typeof G.audio.ambient === 'function') G.audio.ambient(name); } catch (e) { /* 소리 없음 */ } };
  let ambNow = null;
  // 다음에 올 목소리 — 지금 노드에서 갈 수 있는 가장 가까운 보이스 노드(챕터 그래프를 넓이 우선으로 18칸까지)
  const nextVoiceMemo = {};
  const nextVoice = (ch, from) => {
    const key = ch.id + '/' + from;
    if (key in nextVoiceMemo) return nextVoiceMemo[key];
    const seen = new Set([from]);
    let q = [from];
    let found = null;
    for (let d = 0; d < 18 && q.length && !found; d++) {
      const nq = [];
      q.forEach((id) => {
        const refs = [];
        const dig = (v) => {
          if (typeof v === 'string') { if (ch.nodes[v] && !seen.has(v)) refs.push(v); }
          else if (Array.isArray(v)) v.forEach(dig);
          else if (v && typeof v === 'object') Object.keys(v).forEach((k) => { if (k !== 'text' && k !== 'caught') dig(v[k]); });
        };
        dig(ch.nodes[id]);
        refs.forEach((r) => { seen.add(r); if (!found && ch.nodes[r].voice) found = ch.nodes[r].voice; nq.push(r); });
      });
      q = nq;
    }
    nextVoiceMemo[key] = found;
    return found;
  };
  // 배경 음악: 노드의 곡(data.music) 위에 장면 규칙(처음 화면 · 퍼즐 · 순찰 · 엔딩 카드)을 잠시 얹는다
  G.syncMusic = () => {
    try {
      if (typeof G.audio.music !== 'function') return;
      const n = G.node;
      let rule = MUSIC_RULES[G.mode] || null;
      if (!rule && n && n.type === 'patrol') rule = MUSIC_RULES.patrol;
      if (!rule && n && n.type === 'puzzle') {
        const cfg = G.chapter && G.chapter.puzzles ? G.chapter.puzzles[n.puzzle] : null;
        rule = cfg && cfg.mode === 'contradiction' ? MUSIC_RULES.contradiction : MUSIC_RULES.puzzle;
      }
      const id = rule ? rule.id : (S().music || null);
      G.audio.music(id === 'none' ? null : id, rule ? rule.fade : 1.8);
    } catch (e) { /* 소리 없음 */ }
  };
  G.applySettings = () => {
    try { if (typeof G.audio.setEnabled === 'function') G.audio.setEnabled(!!S().settings.sound); } catch (e) { /* 소리 없음 */ }
    try { if (typeof G.haptics.setEnabled === 'function') G.haptics.setEnabled(!!S().settings.haptics); } catch (e) { /* 햅틱 없음 */ }
  };
  G.save = () => G.store.save();

  // ── 아트 ──
  const unknownAsset = {};
  G.assetMeta = (id) => { try { return typeof G.art.meta === 'function' ? G.art.meta(id) : null; } catch (e) { return null; } };
  G.svg = (id, svgOpts) => {
    if (!id) return fallbackSvg('');
    try {
      if (typeof G.art.meta === 'function' && !G.art.meta(id) && !unknownAsset[id]) {
        unknownAsset[id] = true;
        G.warn('등록되지 않은 에셋 ' + id + ' @' + (G.nodeId || 'title'));
      }
      const s = G.art.svg(id, svgOpts);
      if (typeof s === 'string' && s.indexOf('<svg') === 0) {
        if (s.indexOf(' data-art-wait=') > 0) wantDrawers();
        return s;
      }
    } catch (e) {
      if (!unknownAsset[id]) { unknownAsset[id] = true; G.warn('에셋 ' + id + ' 을(를) 그리지 못했다: ' + (e && e.message)); }
    }
    return fallbackSvg(id);
  };
  // ── 그림이 오지 않을 때 ──
  // 그림 하나가 끊기면 같은 자리를 기준 그림 → 손그림 차례로 다시 그린다. 손그림 모듈이 아직 없으면 먹 바탕을 두었다가
  // 모듈이 오는 순간 바꿔 낀다. 부른 쪽이 손본 <svg> 의 속성(맞춤 방식 · 크기)은 그대로 두고 속만 간다.
  const redraw = (svg) => {
    const how = svg.getAttribute('data-art-o') || '';
    const box = document.createElement('div');
    box.innerHTML = G.svg(svg.getAttribute('data-art'), { label: how.indexOf('l') >= 0, plain: how.indexOf('p') >= 0 });
    const fresh = box.firstElementChild;
    if (!fresh) return;
    clear(svg);
    while (fresh.firstChild) svg.appendChild(fresh.firstChild);
    svg.toggleAttribute('data-art-wait', fresh.hasAttribute('data-art-wait'));
    if (G.rehang) G.rehang(svg);
    watchImages(svg);
  };
  const redrawWaiting = () => root.querySelectorAll('svg[data-art-wait]').forEach(redraw);
  let drawersAsked = false;
  function wantDrawers() {
    if (drawersAsked || typeof G.art.loadFallback !== 'function') return;
    drawersAsked = true;
    G.art.loadFallback().then(() => {
      if (life.dead) return;
      redrawWaiting();
      life.timeout(redrawWaiting, 600); // 그 사이 화면에 막 오르던 그림까지
    }, () => { G.warn('손그림을 받지 못했다 @' + (G.nodeId || 'title')); }).then(() => { drawersAsked = false; });
  }
  const mend = (im) => {
    if (life.dead || typeof G.art.fail !== 'function') return;
    const url = im.getAttribute('href') || im.getAttribute('src') || '';
    if (url) G.art.fail(url);
    const svg = im.closest('svg[data-art]');
    if (svg) redraw(svg);
    else if (G.mendPuzzle && (G.els.pzstage.contains(im) || G.els.pad.contains(im))) G.mendPuzzle();
  };
  onArtError(mend);
  life.add(() => onArtError(null));
  // 퍼즐이 손수 넣은 그림까지 한 귀로 듣는다(그림의 오류는 위로 번지지 않아 잡는 단계에서 받는다)
  root.addEventListener('error', (e) => {
    const t = e.target;
    if (t && (t.localName === 'image' || t.localName === 'img')) mend(t);
  }, { capture: true, signal: G.signal });

  // ── 퍼즐 미리 받기 ── 손이 쉬는 사이에 하나씩. 끊기면 20초 동안은 다시 부르지 않는다(그 노드에 들어서면 어차피 받는다).
  const puzzleQueue = [];
  const puzzleAsked = {};
  const onIdle = (fn) => {
    if (typeof window.requestIdleCallback !== 'function') { life.timeout(fn, 900); return; }
    window.requestIdleCallback(() => { if (!life.dead) fn(); }, { timeout: 2500 });
  };
  let puzzlePump = false;
  const pumpPuzzles = () => {
    const type = puzzleQueue.shift();
    if (!type) { puzzlePump = false; return; }
    G.loadPuzzle(type).then(() => {}, () => { puzzleAsked[type] = Date.now(); }).then(() => onIdle(pumpPuzzles));
  };
  G.warmPuzzle = (type) => {
    if (!type || life.dead || G.loadedPuzzle(type) || puzzleQueue.indexOf(type) >= 0 || Date.now() - (puzzleAsked[type] || 0) < 20000) return;
    puzzleAsked[type] = Date.now();
    puzzleQueue.push(type);
    if (!puzzlePump) { puzzlePump = true; onIdle(pumpPuzzles); }
  };

  // ── 그림 미리 받기 ──
  // 아이폰 사파리는 화면에 뜬 뒤에야 받기 시작한 그림(<svg> 안 <image>)을 다 받고도 다시 그리지 않을 때가 있다.
  // 노드에 들어설 때 그 노드(뒤 박자의 scene · show 포함)와 세 걸음 안의 노드가 쓸 그림을 미리 받아 풀어 둔다.
  const warmed = new Map();   // 경로 → Image(붙잡아 두어 풀어 둔 그림이 버려지지 않게, 최근 48장)
  const ASSET_ID = /^(bg|cg|char|obj|doc|tex|sil|prop)_\w+$/;
  const warmClue = (id) => { const k = G.clues[id]; if (k && k.asset && ASSET_ID.test(k.asset)) warmUrl(G.art.imageUrl(k.asset)); };
  const warmUrl = (url, onLost) => {
    if (!url || warmed.has(url) || typeof Image !== 'function') return;
    try {
      const im = new Image();
      im.decoding = 'async';
      im.src = url;
      if (typeof im.decode === 'function') im.decode().catch(() => { if (onLost) onLost(url); /* 아니면 그릴 때 다시 받는다 */ });
      warmed.set(url, im);
      if (warmed.size > 48) warmed.delete(warmed.keys().next().value);
    } catch (e) { /* 미리 받기는 덤이다 */ }
  };
  // 퍼즐 도구의 누끼(투명 PNG): 한 묶음이 함께 바뀌므로 하나라도 끊긴 것을 미리 적어 두면 그 묶음은 처음부터 선 그림으로 선다
  G.warmProps = (ids) => {
    if (!G.art || typeof G.art.realUrl !== 'function' || typeof G.art.fail !== 'function') return;
    ids.forEach((id) => warmUrl(G.art.realUrl(id), (url) => G.art.fail(url)));
  };
  G.warmAround = (ch, from) => {
    if (!ch || !ch.nodes || !ch.nodes[from] || !G.art || typeof G.art.imageUrl !== 'function') return;
    const seen = new Set([from]);
    let q = [from];
    for (let d = 0; d < 4 && q.length; d++) {
      const nq = [];
      q.forEach((id) => {
        const dig = (v) => {
          if (typeof v === 'string') {
            if (ASSET_ID.test(v)) warmUrl(G.art.imageUrl(v));
            else if (ch.nodes[v] && !seen.has(v)) { seen.add(v); nq.push(v); }
            else if (G.clues[v]) warmClue(v); // 궤짝에 넣는 순간의 작은 그림(clue 노드)
          } else if (Array.isArray(v)) v.forEach(dig);
          else if (v && typeof v === 'object') Object.keys(v).forEach((k) => { if (k !== 'caught') dig(v[k]); });
        };
        dig(ch.nodes[id]);
        const pz = ch.nodes[id].type === 'puzzle' && ch.puzzles ? ch.puzzles[ch.nodes[id].puzzle] : null;
        if (pz) {
          G.warmPuzzle(pz.type);
          if (pz.type === 'scale') G.warmProps(PROP_ART);
          if (pz.reward && Array.isArray(pz.reward.clues)) pz.reward.clues.forEach(warmClue); // 풀린 뒤의 보상 종이
        }
      });
      q = nq;
    }
  };
  // 궤짝에 든 것의 그림 — 막에 들어서거나 이어 열 때, 손이 쉬는 사이에 받아 둔다(궤짝의 작은 칸이 빈 먹 상자로 뜨지 않게)
  const warmChest = () => onIdle(() => { try { S().clues.slice(-24).forEach(warmClue); } catch (e) { /* 미리 받기는 덤이다 */ } });
  try { if (typeof G.art.register === 'function') G.art.register(BUILTIN_ASSETS); } catch (e) { G.warn('art.register: ' + e.message); }
  chapters.forEach((c) => {
    try { if (c.assets && typeof G.art.register === 'function') G.art.register(c.assets); } catch (e) { G.warn('art.register ' + c.id + ': ' + e.message); }
    Object.keys(c.clues || {}).forEach((id) => {
      const k = c.clues[id] || {};
      if (!G.clues[id]) G.clues[id] = { id, name: k.name || id, asset: k.asset || '', short: k.short || '', detail: k.detail || '', chapter: c.id };
    });
  });
  G.clueInfo = (id) => {
    const k = G.clues[id];
    return k ? { id: k.id, name: k.name, short: k.short, asset: k.asset } : null;
  };

  // ── 용어 풀이: 이 막의 glossary → 공용 → (단서 상세용) 다른 막 ──
  const own = (obj, key) => (obj && Object.prototype.hasOwnProperty.call(obj, key) && typeof obj[key] === 'string' ? obj[key] : null);
  G.gloss = (key) => own(G.chapter && G.chapter.glossary, key) || own(G.glossary, key);
  G.glossAny = (key) => {
    let hit = G.gloss(key);
    for (let i = 0; !hit && i < chapters.length; i++) hit = own(chapters[i].glossary, key);
    return hit;
  };

  // ── 상태 조작 ──
  G.setFlags = (list) => {
    if (!Array.isArray(list)) return;
    list.forEach((f) => { if (typeof f === 'string' && f) S().flags[f] = true; });
  };
  G.grantClue = (id) => {
    if (!G.clues[id]) { G.warn('등록되지 않은 단서 ' + id + ' @' + (G.nodeId || '?')); return false; }
    if (S().clues.indexOf(id) >= 0) return false;
    S().clues.push(id);
    return true;
  };
  G.logPush = (kind, who, text) => {
    if (!text) return;
    const log = S().log;
    const last = log[log.length - 1];
    if (last && last.k === kind && last.t === text && last.s === (who || '')) return;
    log.push({ k: kind, s: who || '', t: String(text) });
    if (log.length > LOG_CAP) log.splice(0, log.length - LOG_CAP);
  };

  // ── 자동 플레이의 선택 정책 ──
  const visited = new Set();
  const chosen = {};
  const turns = {};
  G.markChosen = (nodeId, idx) => {
    const key = G.chapter.id + ':' + nodeId;
    (chosen[key] || (chosen[key] = {}))[idx] = true;
  };
  G.choose = (nodeId, all, options) => {
    const key = G.chapter.id + ':' + nodeId;
    const used = chosen[key] || {};
    const order = G.policy === 'last' ? options.slice().reverse() : options;
    const fresh = order.filter((c) => !used[all.indexOf(c)]);
    let pick = fresh.find((c) => !visited.has(c.next)) || fresh[0];
    if (!pick) {
      const n = turns[key] = (turns[key] || 0) + 1;
      pick = order[n % order.length];
    }
    return pick;
  };

  // ── 노드 진입과 이탈 ──
  let rewindTargets = new Set();
  const setChapter = (ch) => {
    G.chapter = ch;
    rewindTargets = new Set();
    Object.keys(ch.nodes).forEach((id) => {
      const n = ch.nodes[id];
      if (n && n.type === 'patrol' && typeof n.rewindTo === 'string') rewindTargets.add(n.rewindTo);
      if (n && n.checkpoint) rewindTargets.add(id);
    });
    Object.keys(ch.puzzles || {}).forEach((id) => { if (ch.puzzles[id]) G.warmPuzzle(ch.puzzles[id].type); });
  };
  const leaveTitle = () => {
    clear(G.els.titleArt);
    clear(G.els.titlePanel);
  };
  G.leaveNode = () => {
    G.scope.dispose();
    G.scope = createScope();
    G.setTap(null);
    G.setStepper(null);
    G.pop.close();
    G.clearFx();
    // 장면을 떠나면 그 장면의 목소리도 줄여 끈다 — 다음 사람의 글 위에 앞 사람의 목소리가 남지 않게
    try { if (G.audio && typeof G.audio.fadeVoice === 'function') G.audio.fadeVoice(); } catch (e) { /* 소리 없음 */ }
    // 방금 찬 눈의 한 줄은 다음 장면까지 남긴다(선택 → 곧바로 다음 노드)
    if (!(G.sayHold && Date.now() < G.sayHold)) G.hushSay();
    G.clearStory();
    G.node = null;
    G.nodeId = null;
  };

  let depth = 0;
  const lostSeen = {};
  const lost = (id) => {
    pushError('error: 없는 노드 ' + id + ' (' + (G.chapter ? G.chapter.id : '?') + ')');
    G.setMode('story');
    const safe = S().lastSafe;
    const ch = G.chapter;
    // 같은 끊긴 자리에 두 번 닿으면 맴돌지 않고 처음 화면으로 물러난다.
    const key = (ch ? ch.id : '?') + ':' + id;
    const again = !!lostSeen[key];
    lostSeen[key] = true;
    G.calmLine(LINE_LOST, () => {
      if (!again && ch && safe && safe !== id && ch.nodes[safe] && !lost.loop) { lost.loop = true; G.enterNode(safe); }
      else G.toTitle();
    });
  };

  G.enterNode = (id) => {
    G.leaveNode();
    const ch = G.chapter;
    const node = ch && ch.nodes ? ch.nodes[id] : null;
    if (!node || typeof node !== 'object') { lost(id); return; }
    if (depth > 80) { pushError('error: 분기가 끝나지 않는다 @' + id); G.toTitle(); return; }
    depth += 1;
    try {
      const data = S();
      G.node = node;
      G.nodeId = id;
      try { G.warmAround(ch, id); } catch (e) { /* 미리 받기는 덤이다 */ }
      data.chapter = ch.id;
      data.node = id;
      visited.add(id);
      if (G.mode !== 'story') G.setMode('story');
      // 시네마틱 암전(noTrail): 도크를 숨기고 한 박자를 하단 가운데에 세운다. 다음 노드에서 저절로 풀린다.
      G.root.classList.toggle('j-cinematic', !!node.noTrail);
      if (rewindTargets.has(id) && !(node.type === 'hub' && Array.isArray(data.hubs[id]))) {
        const hubs = {};
        Object.keys(data.hubs).forEach((k) => { hubs[k] = data.hubs[k].slice(); });
        data.snaps[id] = { f: Object.keys(data.flags), h: hubs, s: data.sus || 0 };
      }
      // 박자가 켠 심장 소리는 이어지는 서술 · 선택에서만 산다. 퍼즐 · 순찰 · 뒤지기 · 엔딩에 들어서거나,
      // 다시 켜지지 않은 채 네 노드를 지나면 가라앉힌다(bpm: 0 을 잊은 박자의 안전장치).
      if (G.heartOn) {
        G.heartAge += 1;
        if (['puzzle', 'patrol', 'hub', 'ending'].includes(node.type) || G.heartAge > 4) G.heart(0);
      }
      if (node.type !== 'puzzle') G.setFlags(node.set);
      // 마지막 선택 앞까지 오며 남긴 것을 적어 둔다 — 새 판을 시작한 뒤에도 '마지막 선택 다시 하기'는 이 사람의 끝을 연다
      if (id === ch.replayNode) data.marks = { f: Object.keys(data.flags), c: data.clues.slice() };
      if (G.setEyes) G.setEyes(data.sus || 0, { show: !!(ch.caught && (G.eyesLit || data.sus > 0)) });
      if (node.checkpoint) { data.lastSafe = id; lost.loop = false; }
      if (node.scene) data.scene = node.scene;
      G.setScene(node.scene || data.scene || 'bg_darkness');
      G.setShow(node.show || null);
      if (G.syncStage) G.syncStage();
      if (node.ambient) data.ambient = node.ambient;
      const amb = data.ambient || 'none';
      if (amb !== ambNow) { ambNow = amb; ambient(amb === 'none' ? null : amb); }
      if (node.music) data.music = node.music;
      G.syncMusic();
      if (node.sfx) G.sfx(node.sfx);
      if (node.voice) G.voice(node.voice);
      // 다음 목소리를 미리 실어 둔다 — 노드에 들어선 뒤에 받으면 폰에서 한두 박자 늦게 나서 남의 대사 위에 얹힌다
      try { const nv = nextVoice(ch, id); if (nv && G.audio && typeof G.audio.voicePrime === 'function') G.audio.voicePrime(nv); } catch (e) { /* 소리 없음 */ }
      if (node.fx) G.fx(node.fx);
      if (node.haptic && typeof G.haptics[node.haptic] === 'function') { try { G.haptics[node.haptic](); } catch (e) { /* 햅틱 없음 */ } }
      G.save();
      const run = G.runners[node.type];
      if (!run) {
        pushError('error: 모르는 노드 타입 ' + node.type + ' @' + id);
        G.calmLine(LINE_LOST, () => (node.next ? G.enterNode(node.next) : G.toTitle()));
        return;
      }
      run(node, G.scope);
    } catch (e) {
      pushError('error: 노드 ' + id + ' — ' + (e && e.message));
      try { G.calmLine(LINE_LOST, () => (node.next && node.next !== id ? G.enterNode(node.next) : G.toTitle())); } catch (e2) { G.toTitle(); }
    } finally {
      depth -= 1;
    }
  };
  G.go = (id) => G.enterNode(id);
  // 박자 연출의 심장 소리(bpm). 0 이면 멎는다.
  G.heartOn = false;
  G.heartAge = 0;
  G.heart = (bpm) => {
    const n = Number(bpm) || 0;
    G.heartOn = n > 0;
    G.heartAge = 0;
    try { if (typeof G.audio.heartbeat === 'function') G.audio.heartbeat(n > 0 ? n : 0); } catch (e) { /* 소리 없음 */ }
  };

  // ── 눈(의심) ──
  // 선택(choices[].sus) · 뒤지기 자리(spots[].sus) · 6초 결단을 놓친 것(timeoutSus)만 눈을 채운다 — 노드에 들어서는 것만으로는
  // 채우지 않는다(이어하기 · 되감기로 같은 노드에 다시 들어설 때 두 번 세지 않게). 참을 돌려주면 들켰다: 부른 쪽이 G.caught().
  // 이 노드가 의심을 채울 수 있는가(선택지 · 뒤지기 자리 · 놓친 6초) — 그렇다면 계기를 켠다.
  // 처음 한 번은 설명을 펼친다. 앞선 박자의 눈(박자 sus)이 이미 계기를 켰어도 설명은 여기서 한 번 펼친다.
  G.lightEyes = (node) => {
    if (!G.chapter || !G.chapter.caught || !node) return;
    const risky = (list) => (Array.isArray(list) ? list : []).some((c) => c && typeof c.sus === 'number' && c.sus > 0);
    if (!(risky(node.choices) || risky(node.spots) || node.timeoutSus > 0)) return;
    const data = S();
    if (!G.eyesLit) {
      G.eyesLit = true;
      if (G.setEyes) G.setEyes(data.sus || 0, { show: true, bump: true });
    }
    if (!data.hints.eyesIntro) {
      data.hints.eyesIntro = true;
      // 첫 설명이 심지까지 짚으면(이 노드가 놓치면 칸이 차는 6초) 6초 결단의 설명은 따로 펼치지 않는다
      if (node.quick > 0 && node.timeoutSus > 0) data.hints.quickIntro = true;
      if (!G.turbo && G.explainSus) G.explainSus(node);
    }
  };
  // '김 내관' → '김 내관이', '침의' → '침의가'
  const iGa = (w) => {
    const c = w.charCodeAt(w.length - 1);
    if (c < 0xac00 || c > 0xd7a3) return w + '이';
    return w + ((c - 0xac00) % 28 ? '이' : '가');
  };
  // who: 그 눈의 주인(김 내관 · 침의 · 이서 …). 무대 아래 한 줄에 낙관과 그 이름이 뜨고, 그 낙관이 계기의 빈 칸으로 날아가 찍힌다.
  // 참을 돌려주면 들켰다: 부른 쪽이 G.caught().
  G.addSus = (n, who) => {
    const d = Number(n) || 0;
    if (!d || !G.chapter || !G.chapter.caught) return false;
    const data = S();
    const before = data.sus || 0;
    data.sus = Math.max(0, Math.min(SUS_MAX, before + d));
    G.eyesLit = true;
    const name = typeof who === 'string' && who ? who : '';
    const josa = name ? iGa(name).slice(name.length) : ''; // '김 내관' → '이', '침의' → '가'
    if (data.sus > before) {
      try { G.haptics.medium(); } catch (e) { /* 햅틱 없음 */ }
      G.sfx('sting'); // 보였다 — 그 순간
      let at = 0;
      if (data.sus < SUS_MAX) {
        const first = !data.hints.eyes;
        data.hints.eyes = true;
        at = G.saySus({ who: name, josa, k: data.sus, from: before, first }) || 0;
      }
      if (G.setEyes) G.setEyes(data.sus, { show: true, bump: true, at });
      // 낙관이 칸에 닿아 눌리는 순간(찍힘 0.46초의 46%): 도장 소리 · 가벼운 떨림.
      // 장면 scope 가 아니라 게임의 수명(life) — 고르자마자 다음 노드로 넘어가도(그 scope 가 닫혀도) 소리는 난다
      life.timeout(() => {
        G.sfx('seal');
        try { G.haptics.light(); } catch (e) { /* 햅틱 없음 */ }
      }, G.ms(at + 210));
    } else {
      if (G.setEyes) G.setEyes(data.sus, { show: true });
      if (data.sus < before) G.saySus({ lift: true, d: before - data.sus, k: data.sus });
    }
    // 다음 장면으로 넘어가도 이 한 줄은 다 읽힐 때까지 남긴다
    if (data.sus !== before && data.sus < SUS_MAX) G.sayHold = G.sayUntil || Date.now() + 2600;
    return data.sus >= SUS_MAX;
  };
  // 들켰다: 막이 적어 둔 짧은 장면(chapter.caught)을 어둠 속에서 보이고, 문짝이 맞닿은 뒤 마지막 체크포인트로 되감는다.
  G.caught = () => {
    const ch = G.chapter;
    const data = S();
    const target = ch && ch.nodes[data.lastSafe] ? data.lastSafe : ch.start;
    // 들킨 장면: 그 노드가 제 장면(caught)을 가졌으면 그것, 아니면 막의 장면 — 노드를 떠나기 전에 읽어 둔다
    const beats = G.node && Array.isArray(G.node.caught) && G.node.caught.length ? G.node.caught : ch.caught;
    // 되감을 자리의 상태로 먼저 저장해 둔다 — 도중에 앱을 닫아도 다시 들킨 채로 열리지 않게
    const snap = data.snaps[target];
    data.sus = Math.min(snap ? snap.s || 0 : 0, SUS_MAX - 2);
    data.node = target;
    G.save();
    G.hushSay(); // 두 칸째의 한 줄이 들킨 장면 위에 남지 않게
    G.leaveNode();
    G.setShow(null);
    G.node = { type: 'line', noTrail: true };
    G.nodeId = '__caught';
    G.setMode('story');
    G.root.classList.add('j-cinematic');
    if (G.setEyes) G.setEyes(SUS_MAX, { show: true });
    G.heart(144);
    G.fx('sting');
    G.playBeats(beats, {}, () => {
      G.heart(0);
      // 되감기 직전에만: 문짝이 맞닿고 주홍 문틈 하나만 남는다 — 빗장이 걸리는 소리 뒤에 되감긴다(그동안 손은 잠긴다)
      G.root.classList.add('j-shut-on');
      G.scope.add(() => G.root.classList.remove('j-shut-on')); // 되감기 전에 장면이 닫혀도(처음 화면 등) 문짝이 남지 않게
      G.scope.timeout(() => {
        G.sfx('thud');
        try { G.haptics.heavy(); } catch (e) { /* 햅틱 없음 */ }
      }, G.ms(420));
      G.after(G.scope, 1100, () => {
        G.root.classList.remove('j-shut-on');
        G.rewind(target, { forgive: true });
        G.saySus({ rewound: true, k: S().sus || 0 });
        G.sayHold = G.sayUntil || Date.now() + 3200;
      });
    });
  };

  // 순찰에 들킨 뒤의 조용한 되감기. 그 지점에 들어섰을 때의 플래그와 hub 방문으로 되돌린다.
  G.rewind = (toId, opts) => {
    const data = S();
    const ch = G.chapter;
    const target = ch && ch.nodes[toId] ? toId : (ch && ch.nodes[data.lastSafe] ? data.lastSafe : ch.start);
    const snap = data.snaps[target];
    if (snap) {
      // 박자의 의심(f{막}_eye_…)은 한 번 찬 것으로 끝이다 — 되감겨 같은 박자를 다시 지나도 두 번 벌하지 않는다
      const eyes = Object.keys(data.flags).filter((f) => /^f\d+_eye_/.test(f));
      data.flags = {};
      snap.f.forEach((f) => { data.flags[f] = true; });
      eyes.forEach((f) => { data.flags[f] = true; });
      data.hubs = {};
      Object.keys(snap.h).forEach((k) => { data.hubs[k] = snap.h[k].slice(); });
      data.sus = opts && opts.forgive ? Math.min(snap.s || 0, SUS_MAX - 2) : snap.s || 0;
    }
    ambNow = null;
    root.classList.remove('j-rewound');
    void root.offsetWidth;
    root.classList.add('j-rewound');
    G.enterNode(target);
  };

  // 이 막에 선 사람이 궤짝에 가지고 있어야 하는 단서: 앞선 막에서 누구나 얻는 것은 모두, 고른 길에서만 얻는 것(optional)은
  // 이미 얻어 둔 것만. own 이 참이면 이 막의 단서까지 센다(마지막 선택 앞에 곧장 설 때).
  const dueClues = (ch, own) => {
    const have = S().clues;
    const due = [];
    for (const c of chapters) {
      if (c === ch && !own) break;
      Object.keys(c.clues || {}).forEach((k) => {
        const optional = !!(c.clues[k] && c.clues[k].optional);
        if (due.indexOf(k) < 0 && (!optional || have.indexOf(k) >= 0)) due.push(k);
      });
      if (c === ch) break;
    }
    return due;
  };

  // 막을 처음부터. 그 막의 진행(플래그·hub·푼 퍼즐·단서)을 지우고, 앞선 막의 단서는 궤짝에 넣는다(dueClues).
  // opts.at — 막의 첫 노드 대신 이 노드에서 연다. 그 막의 마지막 선택(chapter.replayNode)이면 처음 화면의 '마지막 선택 다시 하기'다:
  // 그 앞까지 오며 남긴 것(플래그 · 단서 · 푼 퍼즐)을 지우지 않고, 빠진 단서만 채운다.
  G.startChapter = (id, opts) => {
    if (G.heartOn) G.heart(0);
    const ch = chapterMap[id];
    if (!ch) { pushError('error: 없는 막 ' + id); G.toTitle(); return; }
    const data = S();
    const at = opts && opts.at && ch.nodes[opts.at] ? opts.at : ch.start;
    const replay = at !== ch.start && at === ch.replayNode;
    if (!replay) {
      const flags = chapterFlags(ch);
      const prefix = 'f' + ch.act + '_';
      Object.keys(data.flags).forEach((f) => { if (flags.has(f) || f.indexOf(prefix) === 0) delete data.flags[f]; });
      Object.keys(ch.nodes).forEach((n) => { delete data.hubs[n]; delete data.snaps[n]; delete data.timeouts[n]; });
      const pz = Object.keys(ch.puzzles || {});
      data.solved = data.solved.filter((p) => pz.indexOf(p) < 0);
      data.clean = data.clean.filter((p) => pz.indexOf(p) < 0);
      // 이 막과 그 뒤의 막에서 얻은 단서는 아직 없는 것이다
      const here = chapters.indexOf(ch);
      data.clues = data.clues.filter((k) => !G.clues[k] || chapters.indexOf(chapterMap[G.clues[k].chapter]) < here);
    } else if (data.marks) {
      const own = chapterFlags(ch);
      own.forEach((f) => { delete data.flags[f]; });
      data.marks.f.forEach((f) => { if (own.has(f)) data.flags[f] = true; });
      data.clues = data.marks.c.filter((k) => G.clues[k]);
    }
    const due = dueClues(ch, replay);
    data.clues = due.concat(data.clues.filter((k) => due.indexOf(k) < 0));
    data.chapter = ch.id;
    data.node = at;
    data.log = [];
    data.lastSafe = at;
    data.sus = 0;
    G.eyesLit = false;
    data.scene = null;
    data.ambient = null;
    if (data.unlocked.indexOf(ch.id) < 0) data.unlocked.push(ch.id);
    lost.loop = false;
    G.closeSheet(true);
    leaveTitle();
    setChapter(ch);
    G.enterNode(at);
    warmChest();
  };

  // 멈춘 자리가 마지막 선택이거나 그 뒤(엔딩)인가
  G.pastLastChoice = () => {
    const ch = chapterMap[S().chapter];
    if (!ch || !ch.replayNode) return false;
    const seen = new Set([ch.replayNode]);
    const dig = (v) => {
      if (typeof v === 'string') { if (ch.nodes[v] && !seen.has(v)) { seen.add(v); dig(ch.nodes[v]); } }
      else if (Array.isArray(v)) v.forEach(dig);
      else if (v && typeof v === 'object') Object.keys(v).forEach((k) => dig(v[k]));
    };
    dig(ch.nodes[ch.replayNode]);
    return seen.has(S().node);
  };

  G.newGame = () => {
    const data = S();
    data.flags = {};
    data.clues = [];
    data.hubs = {};
    data.solved = [];
    data.clean = [];
    data.snaps = {};
    data.timeouts = {};
    data.log = [];
    const first = chapters[0];
    if (!first) { pushError('error: 실린 막이 없다'); return; }
    G.startChapter(first.id);
  };

  G.resume = () => {
    const data = S();
    const ch = chapterMap[data.chapter];
    if (!ch) { G.toTitle(); return; }
    G.closeSheet(true);
    leaveTitle();
    setChapter(ch);
    lost.loop = false;
    // 옛 판에서 저장한 밤: 그 뒤에 생긴 앞 막의 단서를 채워 넣는다(빠진 것이 없으면 궤짝의 차례를 건드리지 않는다)
    const due = dueClues(ch, false);
    if (due.some((k) => data.clues.indexOf(k) < 0)) data.clues = due.concat(data.clues.filter((k) => due.indexOf(k) < 0));
    if (data.scene) G.setScene(data.scene, true);
    const id = ch.nodes[data.node] ? data.node : (ch.nodes[data.lastSafe] ? data.lastSafe : ch.start);
    G.enterNode(id);
    warmChest();
  };

  // ── 조립 ──
  G.store.load();
  installView(G);
  installSheets(G, ENGINE_VERSION);
  installStory(G);
  installLamp(G);
  installPuzzleShell(G);
  installTitle(G);
  const baseToTitle = G.toTitle;
  G.toTitle = () => { G.save(); ambNow = 'night'; G.heartOn = false; G.root.classList.remove('j-cinematic'); G.cutStage(); baseToTitle(); };
  G.applySettings();

  // ── 화면 굳히기: 길게 누르기 메뉴, 핀치, 더블탭 확대, 고무줄 스크롤 차단 ──
  const stop = (e) => { e.preventDefault(); };
  const signal = G.signal;
  root.addEventListener('contextmenu', stop, { signal });
  document.addEventListener('gesturestart', stop, { signal });
  document.addEventListener('gesturechange', stop, { signal });
  document.addEventListener('dblclick', stop, { signal });
  document.addEventListener('touchmove', (e) => {
    const t = e.target;
    if (e.touches && e.touches.length > 1) { e.preventDefault(); return; }
    for (let n = t; n && n !== root && n.nodeType === 1; n = n.parentNode) {
      if (n.scrollHeight > n.clientHeight + 1) {
        const oy = getComputedStyle(n).overflowY;
        if (oy === 'auto' || oy === 'scroll') return;
      }
    }
    if (e.cancelable) e.preventDefault();
  }, { passive: false, signal });
  // iOS Safari 는 손가락이 떨어지는 순간(touchend·click)에만 소리를 풀어 준다. unlock() 은 몇 번을 불러도 된다.
  const unlockAudio = () => {
    try { if (typeof G.audio.unlock === 'function') G.audio.unlock(); } catch (e) { /* 소리 없음 */ }
  };
  ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'].forEach((name) => {
    root.addEventListener(name, unlockAudio, { capture: true, passive: true, signal });
  });

  // 풀이 말풍선: 용어를 탭하면 열리고, 다른 곳을 탭하면 그 탭은 말풍선만 닫는다.
  root.addEventListener('click', (e) => {
    const g = e.target && e.target.closest ? e.target.closest('.j-gloss') : null;
    if (g) {
      e.stopPropagation();
      e.preventDefault();
      if (G.pop.anchor === g) { G.pop.close(); return; }
      const key = g.dataset.term;
      const body = G.glossAny(key);
      if (body) G.pop.open(g, key, body);
      return;
    }
    if (G.pop.isOpen) { G.pop.close(); e.stopPropagation(); e.preventDefault(); }
  }, { capture: true, signal });

  const persist = () => { if (G.mode !== 'title') G.save(); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) persist(); }, { signal });
  window.addEventListener('pagehide', persist, { signal });

  // ── 거두기 ── 저장하고, 장면 · 시트 · 소리를 닫고, 귀와 타이머를 모두 뗀 뒤 root 를 비운다.
  G.destroy = () => {
    if (life.dead) return;
    persist();
    G.closeSheet(true);
    G.leaveNode();
    G.scope.dispose();
    G.setStepper(null);
    G.heart(0);
    ambient(null);
    try { if (typeof G.audio.stopAll === 'function') G.audio.stopAll(); } catch (e) { /* 소리 없음 */ }
    life.dispose();
    clear(root);
    root.className = rootClass;
    ['mode', 'lamp', 'stageMode'].forEach((k) => { delete root.dataset[k]; });
    if (window.__J1645__ === api) delete window.__J1645__;
  };

  // ── 디버그 훅(계약 §7.6) ──
  const waitIdle = (limitMs, done) => {
    const t0 = Date.now();
    const poll = () => {
      if (life.dead) { done(false); return; }
      if (G.isIdle()) { done(true); return; }
      if (Date.now() - t0 > limitMs) { done(false); return; }
      setTimeout(poll, G.turbo ? 4 : 30);
    };
    poll();
  };
  const findChapterOf = (nodeId) => {
    if (G.chapter && G.chapter.nodes[nodeId]) return G.chapter;
    return chapters.find((c) => !!c.nodes[nodeId]) || null;
  };
  const api = {
    version: ENGINE_VERSION,
    errors: G.errors,
    state: () => G.store.copy(),
    where: () => ({
      chapter: G.mode === 'title' ? (S().chapter || null) : (G.chapter ? G.chapter.id : null),
      node: G.nodeId,
      type: G.node ? G.node.type : null,
      mode: G.mode,
    }),
    startChapter: (id, opts) => { G.closeSheet(true); G.startChapter(id, opts); return api.where(); },
    goto: (id) => {
      const ch = findChapterOf(id);
      G.closeSheet(true);
      if (!ch) { pushError('error: goto — 없는 노드 ' + id); return api.where(); }
      leaveTitle();
      setChapter(ch);
      lost.loop = false;
      G.enterNode(id);
      return api.where();
    },
    step: () => new Promise((resolve) => {
      waitIdle(25000, (ok) => {
        if (!ok) { pushError('error: step — 25초 동안 다음 걸음을 디딜 수 없었다 @' + (G.nodeId || G.mode)); resolve(false); return; }
        G.pop.close();
        if (G.sheetOpen && !G.confirmYes) G.closeSheet(true);
        const fn = G.stepper;
        try { fn(); } catch (e) { pushError('error: step — ' + (e && e.message)); }
        setTimeout(() => waitIdle(25000, (ok2) => {
          if (!ok2) pushError('error: step — 걸음 뒤에 화면이 가라앉지 않았다 @' + (G.nodeId || G.mode));
          resolve(ok2);
        }), 0);
      });
    }),
    peek: () => (G.node ? {
      id: G.nodeId, type: G.node.type, endingId: G.node.endingId || null,
      nextNode: G.node.nextNode || null, nextChapter: G.node.nextChapter || null, final: !!G.node.final,
    } : null),
    idle: () => G.isIdle(),
    settle: (limitMs) => new Promise((resolve) => waitIdle(limitMs || 8000, resolve)),
    visited: () => Array.from(visited),
    setPolicy: (p) => { G.policy = p === 'last' ? 'last' : 'first'; return G.policy; },
    setTurbo: (on) => { G.turbo = !!on; root.classList.toggle('j-turbo', G.turbo); return G.turbo; },
    chapterIds: () => chapters.map((c) => c.id),
    chapterNodeIds: (chapterId) => (chapterMap[chapterId] ? Object.keys(chapterMap[chapterId].nodes) : []),
    resetVisited: () => { visited.clear(); Object.keys(chosen).forEach((k) => delete chosen[k]); Object.keys(turns).forEach((k) => delete turns[k]); },
    toTitle: () => { G.toTitle(); return api.where(); },
    destroy: () => G.destroy(),
  };
  let debug = false;
  try { debug = /[?&]debug=1(?:&|$)/.test(window.location.search) || window.location.hash === '#debug'; } catch (e) { debug = false; }
  if (debug) window.__J1645__ = api;

  G.toTitle();
  return api;
}
