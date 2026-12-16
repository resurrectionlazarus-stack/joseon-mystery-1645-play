// 황동 톱니 다이얼 자물쇠 — type 'dial' (docs/CONTRACT.md §6.1 · §7.5)
// 동심 황동 링 2~4개를 돌려 12시 방향의 주홍 표식에 기호를 맞추고 [잠금쇠 당기기]로 판정한다.
//   stage(위) : 보기만 한다. 참고 카드 한 장 + 지금 표식 아래 놓인 자리.
//   pad(아래) : 다이얼(끌어서 돌린다) · 링별 한 칸 버튼 · 참고 넘김 · 잠금쇠.
// 들여오는 것은 순수 도우미(validate.js)뿐이다. 소리·햅틱은 ctx로 받는다. 모듈 최상위에서는 DOM을 만지지 않는다(Node에서도 불러온다).

import { isObj, isText, own, clamp, outside, badIndex, chars, charCount, trimCount, hasBlank, hasGloss } from './validate.js';

export const TYPE = 'dial';

const RING_MIN = 2;
const RING_MAX = 4;
const SYMBOL_MIN = 4;
const SYMBOL_MAX = 12;
const SYMBOL_UNITS_MAX = 2;      // 전각 두 글자 폭(한자 2자 또는 로마 숫자 4자)
const LABEL_MAX = 8;
const SUB_MAX = 4;
const NOTE_MAX = 8; // note: 읽음표(위 띠)에만 뜨는 풀이 — 다이얼 칸에는 그리지 않는다
const CARD_MIN = 1;
const CARD_MAX = 4;
const TITLE_MAX = 16;
const LINES_MAX = 12;
const LINE_MAX = 60;
const CARD_ROW_UNITS = 23;       // 가장 작은 stage(320×227)에서 한 줄에 들어가는 전각 글자 수
const CARD_ROWS_MAX = 7;         // 같은 화면에서 카드 한 장에 들어가는 줄 수
const SUBMIT_MAX = 10;           // submitLabel: 판정 버튼 글자(없으면 '잠금쇠 당기기')
const WRONG_MIN = 1;             // wrongLines: 틀렸을 때 차례로 도는 한 줄들(없으면 자물쇠 문구)
const WRONG_MAX = 4;
const WRONG_LINE_MAX = 60;
const SUBMIT_DEFAULT = '잠금쇠 당기기';

const WRONG_LINES = [
  '잠금쇠는 움직이지 않았다. 황동은 사정을 봐주지 않는다.',
  '걸쇠가 톱니에 걸렸다. 어딘가 한 칸이 어긋나 있다.',
  '열리지 않는다. 틀린 것은 톱니가 아니라 내 셈이다.',
  '손끝에 닿는 것은 단단한 침묵뿐이었다. 쪽지를 다시 읽는다.',
];

/* ───────────────────────── 순수 도우미 ───────────────────────── */

function mod(a, n) { return ((a % n) + n) % n; }

// 폭을 '전각 글자' 단위로 센다. 한자·한글은 1, ASCII(로마 숫자 I·V·X 등)는 0.5, 빈칸은 0.3.
function textUnits(s) {
  let w = 0;
  for (const ch of chars(s)) {
    const cp = ch.codePointAt(0);
    if (cp === 0x20) w += 0.3;
    else if (cp >= 0x21 && cp <= 0x7e) w += 0.5;
    else w += 1;
  }
  return w;
}

// 참고 카드의 줄을 화면에 놓는 방식. 짧은 줄이 여럿이면 표처럼 2~3단으로 나눈다.
function cardColumns(lines) {
  let widest = 0;
  for (const line of lines) widest = Math.max(widest, textUnits(line));
  const options = [1];
  if (lines.length >= 4 && widest <= 11) options.push(2);
  if (lines.length >= 6 && widest <= 7) options.push(3);
  return options;
}

// 가장 작은 화면에서 이 카드가 차지할 줄 수(보수적으로 어림).
function cardRows(lines) {
  const options = cardColumns(lines);
  const cols = options[options.length - 1];
  if (cols > 1) return Math.ceil(lines.length / cols);
  let rows = 0;
  for (const line of lines) rows += Math.max(1, Math.ceil(textUnits(line) / CARD_ROW_UNITS));
  return rows;
}

function plainLine(s) {
  // 풀이 마크업이 섞여 들어와도 화면에는 표시 글자만 남긴다.
  return String(s).replace(/\[\[([^\]|]*)\|[^\]]*\]\]/g, '$1').replace(/\[\[([^\]]*)\]\]/g, '$1');
}

/* ───────────────────────── 검증 ───────────────────────── */

export function validateConfig(config) {
  const errs = [];
  if (!isObj(config)) return ['dial: 퍼즐 설정이 객체가 아니다.'];
  if (config.type !== undefined && config.type !== TYPE) {
    errs.push("type: 'dial'이어야 한다(지금 '" + String(config.type) + "').");
  }

  // ── rings ──
  const rings = config.rings;
  const ringSize = {};          // 유효한 링 id → 기호 수
  const ringStart = {};         // 유효한 링 id → start
  const ringIds = [];
  if (!Array.isArray(rings)) {
    errs.push('rings: 링 배열이 없다.');
  } else {
    if (outside(rings.length, RING_MIN, RING_MAX)) {
      errs.push('rings: 링은 ' + RING_MIN + '~' + RING_MAX + '개여야 한다(지금 ' + rings.length + '개).');
    }
    const seenIds = new Set();
    rings.forEach((ring, i) => {
      const at = 'rings[' + i + ']';
      if (!isObj(ring)) { errs.push(at + ': 링이 객체가 아니다.'); return; }

      let idOk = false;
      if (!isText(ring.id)) errs.push(at + '.id: 비어 있지 않은 문자열이어야 한다.');
      else if (hasBlank(ring.id)) errs.push(at + ".id: 빈칸을 넣을 수 없다('" + ring.id + "').");
      else if (seenIds.has(ring.id)) errs.push(at + ".id: '" + ring.id + "'가 다른 링과 겹친다.");
      else { seenIds.add(ring.id); idOk = true; }

      if (!isText(ring.label)) errs.push(at + '.label: 링 이름(문자열)이 없다.');
      else if (trimCount(ring.label) > LABEL_MAX) {
        errs.push(at + '.label: ' + LABEL_MAX + '자 이하여야 한다(지금 ' + trimCount(ring.label) + '자).');
      } else if (hasGloss(ring.label)) errs.push(at + '.label: 풀이 마크업([[ ]])을 쓸 수 없다.');

      let count = -1;
      if (!Array.isArray(ring.symbols)) {
        errs.push(at + '.symbols: 기호 배열이 없다.');
      } else {
        count = ring.symbols.length;
        if (outside(count, SYMBOL_MIN, SYMBOL_MAX)) {
          errs.push(at + '.symbols: 기호는 ' + SYMBOL_MIN + '~' + SYMBOL_MAX + '개여야 한다(지금 ' + count + '개).');
        }
        const seenSym = new Set();
        ring.symbols.forEach((sym, j) => {
          const sat = at + '.symbols[' + j + ']';
          if (typeof sym !== 'string' || sym.length === 0) { errs.push(sat + ': 비어 있지 않은 문자열이어야 한다.'); return; }
          if (hasBlank(sym)) errs.push(sat + ": 빈칸이나 제어 문자를 넣을 수 없다('" + sym + "').");
          if (textUnits(sym) > SYMBOL_UNITS_MAX) {
            errs.push(sat + ": 기호는 1~2글자여야 한다(로마 숫자 같은 반각 글자는 4자까지). 지금 '" + sym + "'.");
          }
          if (seenSym.has(sym)) errs.push(sat + ": 같은 링 안에 '" + sym + "'가 두 번 나온다.");
          seenSym.add(sym);
        });
      }

      if (ring.sub !== undefined) {
        if (!Array.isArray(ring.sub)) {
          errs.push(at + '.sub: 배열이어야 한다(쓰지 않으려면 필드를 뺀다).');
        } else {
          if (count >= 0 && ring.sub.length !== count) {
            errs.push(at + '.sub: 길이가 symbols와 같아야 한다(sub ' + ring.sub.length + '개, symbols ' + count + '개).');
          }
          ring.sub.forEach((sub, j) => {
            const sat = at + '.sub[' + j + ']';
            if (typeof sub !== 'string' || sub.length === 0) { errs.push(sat + ': 비어 있지 않은 문자열이어야 한다.'); return; }
            if (hasBlank(sub)) errs.push(sat + ": 빈칸을 넣을 수 없다('" + sub + "').");
            if (charCount(sub) > SUB_MAX) errs.push(sat + ': 독음은 ' + SUB_MAX + "자 이하여야 한다('" + sub + "').");
          });
        }
      }

      if (ring.note !== undefined) {
        if (!Array.isArray(ring.note)) {
          errs.push(at + '.note: 배열이어야 한다(쓰지 않으려면 필드를 뺀다).');
        } else {
          if (count >= 0 && ring.note.length !== count) {
            errs.push(at + '.note: 길이가 symbols와 같아야 한다(note ' + ring.note.length + '개, symbols ' + count + '개).');
          }
          ring.note.forEach((note, j) => {
            const nat = at + '.note[' + j + ']';
            if (typeof note !== 'string' || !note.trim()) { errs.push(nat + ': 비어 있지 않은 문자열이어야 한다.'); return; }
            if (charCount(note) > NOTE_MAX) errs.push(nat + ': 읽음표 풀이는 ' + NOTE_MAX + "자 이하여야 한다('" + note + "').");
          });
        }
      }

      let startOk = false;
      if (!Number.isInteger(ring.start)) {
        errs.push(at + '.start: 시작 인덱스(정수)가 없다.');
      } else if (count >= 0 && (ring.start < 0 || ring.start >= count)) {
        errs.push(at + '.start: 0~' + (count - 1) + ' 범위여야 한다(지금 ' + ring.start + ').');
      } else {
        startOk = true;
      }

      if (idOk && count > 0) {
        ringIds.push(ring.id);
        ringSize[ring.id] = count;
        if (startOk) ringStart[ring.id] = ring.start;
      }
    });
  }

  // ── solution ──
  const solution = config.solution;
  if (!isObj(solution)) {
    errs.push('solution: 링 id → 기호 인덱스 객체가 없다.');
  } else {
    let comparable = ringIds.length > 0;
    let sameAsStart = true;
    ringIds.forEach((id) => {
      if (!own(solution, id)) { errs.push("solution: 링 '" + id + "'의 답이 없다."); comparable = false; return; }
      const v = solution[id];
      if (badIndex(v, ringSize[id])) {
        errs.push('solution.' + id + ': 0~' + (ringSize[id] - 1) + ' 범위의 정수여야 한다(지금 ' + String(v) + ').');
        comparable = false;
        return;
      }
      if (!own(ringStart, id)) { comparable = false; return; }
      if (ringStart[id] !== v) sameAsStart = false;
    });
    Object.keys(solution).forEach((key) => {
      if (!own(ringSize, key)) errs.push("solution: '" + key + "'라는 id의 링은 없다.");
    });
    if (comparable && Array.isArray(rings) && ringIds.length === rings.length && sameAsStart) {
      errs.push('solution: 시작 상태가 이미 정답이다. start를 정답과 다르게 둔다.');
    }
  }

  // ── reference ──
  const reference = config.reference;
  if (!Array.isArray(reference)) {
    errs.push('reference: 참고 카드 배열이 없다(1~4장).');
  } else {
    if (outside(reference.length, CARD_MIN, CARD_MAX)) {
      errs.push('reference: 참고 카드는 ' + CARD_MIN + '~' + CARD_MAX + '장이어야 한다(지금 ' + reference.length + '장).');
    }
    reference.forEach((card, i) => {
      const at = 'reference[' + i + ']';
      if (!isObj(card)) { errs.push(at + ': 카드가 객체가 아니다.'); return; }
      if (!isText(card.title)) errs.push(at + '.title: 카드 제목이 없다.');
      else {
        if (trimCount(card.title) > TITLE_MAX) {
          errs.push(at + '.title: ' + TITLE_MAX + '자 이하여야 한다(지금 ' + trimCount(card.title) + '자).');
        }
        if (hasGloss(card.title)) errs.push(at + '.title: 풀이 마크업([[ ]])을 쓸 수 없다.');
      }
      if (!Array.isArray(card.lines) || card.lines.length === 0) {
        errs.push(at + '.lines: 줄이 한 줄 이상 있어야 한다.');
        return;
      }
      if (card.lines.length > LINES_MAX) {
        errs.push(at + '.lines: ' + LINES_MAX + '줄 이하여야 한다(지금 ' + card.lines.length + '줄).');
      }
      let linesOk = true;
      card.lines.forEach((line, j) => {
        const lat = at + '.lines[' + j + ']';
        if (!isText(line)) { errs.push(lat + ': 비어 있지 않은 문자열이어야 한다.'); linesOk = false; return; }
        if (/[\r\n]/.test(line)) { errs.push(lat + ': 줄바꿈 없이 한 줄로 쓴다(줄을 나누려면 배열 원소를 나눈다).'); linesOk = false; }
        if (hasGloss(line)) errs.push(lat + ': 풀이 마크업([[ ]])을 쓸 수 없다.');
        if (charCount(line) > LINE_MAX) {
          errs.push(lat + ': ' + LINE_MAX + '자 이하여야 한다(지금 ' + charCount(line) + '자).');
          linesOk = false;
        }
      });
      if (linesOk && card.lines.length <= LINES_MAX) {
        const rows = cardRows(card.lines);
        if (rows > CARD_ROWS_MAX) {
          errs.push(at + '.lines: 가장 작은 화면(320×227)에 다 들어가지 않는다(어림 ' + rows + '줄, 한도 ' +
            CARD_ROWS_MAX + '줄). 줄을 줄이거나 카드를 나눈다.');
        }
      }
    });
  }

  // ── submitLabel · wrongLines (선택: 자물쇠가 아닌 물건 — 자명종 등) ──
  if (config.submitLabel !== undefined) {
    if (!isText(config.submitLabel)) errs.push('submitLabel: 비어 있지 않은 문자열이어야 한다.');
    else if (trimCount(config.submitLabel) > SUBMIT_MAX) {
      errs.push('submitLabel: ' + SUBMIT_MAX + '자 이하여야 한다(지금 ' + trimCount(config.submitLabel) + '자).');
    } else if (hasGloss(config.submitLabel)) errs.push('submitLabel: 풀이 마크업([[ ]])을 쓸 수 없다.');
  }
  if (config.wrongLines !== undefined) {
    const w = config.wrongLines;
    if (!Array.isArray(w) || outside(w.length, WRONG_MIN, WRONG_MAX)) {
      errs.push('wrongLines: ' + WRONG_MIN + '~' + WRONG_MAX + '줄의 배열이어야 한다.');
    } else {
      w.forEach((line, j) => {
        if (!isText(line)) errs.push('wrongLines[' + j + ']: 비어 있지 않은 문자열이어야 한다.');
        else if (charCount(line) > WRONG_LINE_MAX) {
          errs.push('wrongLines[' + j + ']: ' + WRONG_LINE_MAX + '자 이하여야 한다(지금 ' + charCount(line) + '자).');
        }
      });
    }
  }

  return errs;
}

export function checkSolution(config, attempt = config ? config.solution : undefined) {
  if (!isObj(config) || !Array.isArray(config.rings) || config.rings.length === 0) return false;
  if (!isObj(config.solution) || !isObj(attempt)) return false;
  for (const ring of config.rings) {
    if (!isObj(ring) || typeof ring.id !== 'string' || !Array.isArray(ring.symbols)) return false;
    if (!own(config.solution, ring.id) || !own(attempt, ring.id)) return false;
    const want = config.solution[ring.id];
    const got = attempt[ring.id];
    if (badIndex(want, ring.symbols.length)) return false;
    if (!Number.isInteger(got) || got !== want) return false;
  }
  return true;
}

/* ───────────────────────── 화면 ───────────────────────── */

const SVG_NS = 'http://www.w3.org/2000/svg';
const MARK = 15;        // 바깥 링 위로 표식과 테두리가 차지하는 높이(px)
const BEZEL = 8;        // 바깥 링을 두르는 고정 테두리의 폭(px)
const TEETH = 5.5;      // 링 바깥 가장자리의 톱니 높이(px)
const TAP_SLOP = 8;     // 이만큼 움직이기 전에는 '돌리기'가 아니라 '짚기'로 본다(px)

function f2(v) { return String(Math.round(v * 100) / 100); }

function polar(cx, cy, r, deg) {
  // deg: 12시 방향을 0으로 시계 방향
  const a = (deg - 90) * Math.PI / 180;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
}

function circlePath(cx, cy, r) {
  return 'M' + f2(cx - r) + ' ' + f2(cy) + 'a' + f2(r) + ' ' + f2(r) + ' 0 1 0 ' + f2(2 * r) + ' 0a' +
    f2(r) + ' ' + f2(r) + ' 0 1 0 ' + f2(-2 * r) + ' 0Z';
}

function sectorPath(cx, cy, rIn, rOut, a0, a1) {
  const p1 = polar(cx, cy, rOut, a0);
  const p2 = polar(cx, cy, rOut, a1);
  const p3 = polar(cx, cy, rIn, a1);
  const p4 = polar(cx, cy, rIn, a0);
  const big = (a1 - a0) > 180 ? 1 : 0;
  return 'M' + f2(p1[0]) + ' ' + f2(p1[1]) +
    'A' + f2(rOut) + ' ' + f2(rOut) + ' 0 ' + big + ' 1 ' + f2(p2[0]) + ' ' + f2(p2[1]) +
    'L' + f2(p3[0]) + ' ' + f2(p3[1]) +
    'A' + f2(rIn) + ' ' + f2(rIn) + ' 0 ' + big + ' 0 ' + f2(p4[0]) + ' ' + f2(p4[1]) + 'Z';
}

function roughEm(s) {
  // 글자 폭을 재지 못했을 때 쓰는 어림값(em)
  let w = 0;
  for (const ch of chars(s)) {
    const cp = ch.codePointAt(0);
    if (cp === 0x49 || cp === 0x6c || cp === 0x31) w += 0.42;
    else if (cp >= 0x21 && cp <= 0x7e) w += 0.72;
    else w += 1;
  }
  return w;
}

export function mount(ctx) {
  const stage = ctx.stage;
  const pad = ctx.pad;
  const doc = pad.ownerDocument;
  const win = doc.defaultView;
  const config = isObj(ctx.config) ? ctx.config : {};
  const uid = 'pz-dial-' + Math.random().toString(36).slice(2, 8);

  /* ── 상태 ── */
  const rings = (Array.isArray(config.rings) ? config.rings : [])
    .filter((r) => isObj(r) && Array.isArray(r.symbols) && r.symbols.length > 0)
    .slice(0, RING_MAX)
    .map((r, i) => {
      const symbols = r.symbols.map((s) => String(s));
      const n = symbols.length;
      const start = Number.isInteger(r.start) ? mod(r.start, n) : 0;
      const sub = Array.isArray(r.sub) && r.sub.length === n ? r.sub.map((s) => String(s)) : null;
      const note = Array.isArray(r.note) && r.note.length === n ? r.note.map((s) => String(s)) : null;
      return {
        i, id: String(r.id), label: typeof r.label === 'string' ? r.label.trim() : '',
        symbols, sub, note, n, step: 360 / n,
        k: start,                 // 풀어 쓴(감기지 않은) 칸 번호. 표식 아래 기호 = mod(k, n)
        rot: -start * (360 / n),  // 지금 그려진 회전각(도, 시계 방향 +)
        shown: start,             // 지금 표식에 가장 가까운 기호
        raf: 0, g: null, win: null, seal: null, syms: [], subs: [],
        em: symbols.map(roughEm), emMax: Math.max.apply(null, symbols.map(roughEm)),
      };
    });
  const cards = (Array.isArray(config.reference) ? config.reference : [])
    .filter((c) => isObj(c) && Array.isArray(c.lines))
    .slice(0, CARD_MAX)
    .map((c) => ({ title: plainLine(c.title == null ? '' : c.title), lines: c.lines.map(plainLine) }));

  let dead = false;
  let done = false;        // 정답으로 잠금쇠가 풀렸다(입력 잠김)
  let reported = false;    // ctx.solved()를 불렀다
  let busy = false;        // 틀린 뒤 덜컹거리는 동안
  let mistakes = 0;
  let active = 0;          // 한 칸 버튼이 움직이는 링
  let cardIndex = 0;
  let geo = null;          // 다이얼 기하
  let drag = null;
  let hold = null;
  let measured = false;
  let layoutRaf = 0;
  let clickFlip = false;
  let lastClickAt = 0;
  let solveTimer = 0;

  const timers = new Set();
  const offs = [];

  function later(fn, ms) {
    const id = win.setTimeout(() => { timers.delete(id); if (!dead) fn(); }, ms);
    timers.add(id);
    return id;
  }
  function unlater(id) { if (id) { win.clearTimeout(id); timers.delete(id); } }
  function on(target, type, fn, opts) {
    target.addEventListener(type, fn, opts);
    offs.push(() => target.removeEventListener(type, fn, opts));
  }

  let motionQuery = null;
  try { motionQuery = win.matchMedia ? win.matchMedia('(prefers-reduced-motion: reduce)') : null; } catch (e) { motionQuery = null; }
  const calm = () => !!ctx.reducedMotion || !!(motionQuery && motionQuery.matches);

  const sfx = (name) => { try { if (ctx.audio && typeof ctx.audio.sfx === 'function') ctx.audio.sfx(name); } catch (e) { /* 소리는 없어도 된다 */ } };
  // 머리의 '손이 할 일' 한 줄: 참고가 여러 장이면 먼저 넘겨 보게 하고, 다 보았거나 고리에 손을 대면 맞추고 누르는 일로 바꾼다
  const guide = (text) => { try { if (typeof ctx.guide === 'function' && !isText(config.guide)) ctx.guide(text); } catch (e) { /* 셸이 없을 때 */ } };
  const unread = new Set(cards.length > 1 ? cards.map((c, i) => i) : []);
  let browsing = unread.size > 0;
  const toTurning = () => { if (browsing) { browsing = false; guide('고리를 돌려 표식에 맞추고 아래 단추를 누른다'); } };
  const hap = (kind) => { try { if (ctx.haptics && typeof ctx.haptics[kind] === 'function') ctx.haptics[kind](); } catch (e) { /* 진동은 없어도 된다 */ } };

  /* ── DOM 도우미 ── */
  function h(tag, cls, text) {
    const el = doc.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  }
  function s(tag, attrs, parent) {
    const el = doc.createElementNS(SVG_NS, tag);
    if (attrs) for (const key of Object.keys(attrs)) el.setAttribute(key, String(attrs[key]));
    if (parent) parent.appendChild(el);
    return el;
  }
  function button(cls, label) {
    const el = h('button', cls);
    el.type = 'button';
    if (label) el.setAttribute('aria-label', label);
    return el;
  }
  function arrowIcon(dir) {
    const icon = s('svg', { class: 'pz-dial-arrow', viewBox: '0 0 24 24', width: 20, height: 20, 'aria-hidden': 'true', focusable: 'false' });
    s('path', { d: dir < 0 ? 'M15.5 4.5L7 12l8.5 7.5Z' : 'M8.5 4.5L17 12l-8.5 7.5Z' }, icon);
    return icon;
  }

  /* ── stage: 참고 카드 + 지금 맞춘 자리 ── */
  const stageRoot = h('div', 'pz-dial-stage');
  stageRoot.setAttribute('aria-hidden', 'true');
  let cardEl = null;
  let cardTitle = null;
  let cardPage = null;
  let cardLines = null;
  if (cards.length) {
    cardEl = h('div', 'pz-dial-card');
    const head = h('div', 'pz-dial-card-head');
    head.appendChild(h('span', 'pz-dial-card-mark'));
    cardTitle = h('span', 'pz-dial-card-title');
    cardPage = h('span', 'pz-dial-card-page');
    head.appendChild(cardTitle);
    head.appendChild(cardPage);
    cardLines = h('div', 'pz-dial-card-lines');
    cardEl.appendChild(head);
    cardEl.appendChild(cardLines);
    stageRoot.appendChild(cardEl);
  } else {
    stageRoot.classList.add('pz-dial-nocard');
  }
  const reading = h('div', 'pz-dial-reading');
  const anySub = rings.some((r) => !!r.sub);
  const anyNote = rings.some((r) => !!r.note);
  const readCells = rings.map((ring, i) => {
    if (i > 0) reading.appendChild(h('span', 'pz-dial-read-dot', '·'));
    const cell = h('div', 'pz-dial-read-cell');
    const label = h('span', 'pz-dial-read-label', ring.label);
    const sym = h('span', 'pz-dial-read-sym');
    cell.appendChild(label);
    cell.appendChild(sym);
    let sub = null;
    if (anySub) { sub = h('span', 'pz-dial-read-sub'); cell.appendChild(sub); }
    let note = null;
    if (anyNote) { note = h('span', 'pz-dial-read-note'); cell.appendChild(note); }
    reading.appendChild(cell);
    return { cell, sym, sub, note };
  });
  stageRoot.appendChild(reading);

  /* ── pad: 다이얼 + 한 칸 버튼 + 참고 넘김 + 잠금쇠 ── */
  const padRoot = h('div', 'pz-dial-pad');
  const face = h('div', 'pz-dial-face');
  const shaker = h('div', 'pz-dial-shaker');
  const svg = s('svg', { class: 'pz-dial-svg', 'aria-hidden': 'true', focusable: 'false' });
  shaker.appendChild(svg);
  face.appendChild(shaker);

  const steps = h('div', 'pz-dial-steps');
  const prevBtn = button('pz-dial-step pz-dial-prev', '고른 고리를 앞 기호로 한 칸');
  prevBtn.appendChild(arrowIcon(-1));
  const nextBtn = button('pz-dial-step pz-dial-next', '고른 고리를 다음 기호로 한 칸');
  nextBtn.appendChild(arrowIcon(1));
  const chipBox = h('div', 'pz-dial-chips');
  const chips = rings.map((ring) => {
    const chip = button('pz-dial-chip', ring.label + ' 고리 고르기');
    const label = h('span', 'pz-dial-chip-label', ring.label);
    const val = h('span', 'pz-dial-chip-val');
    const sym = h('span', 'pz-dial-chip-sym');
    const sub = h('span', 'pz-dial-chip-sub');
    val.appendChild(sym);
    val.appendChild(sub);
    chip.appendChild(label);
    chip.appendChild(val);
    chipBox.appendChild(chip);
    return { chip, sym, sub };
  });
  steps.appendChild(prevBtn);
  steps.appendChild(chipBox);
  steps.appendChild(nextBtn);

  const actions = h('div', 'pz-dial-actions');
  let refBtn = null;
  let refCount = null;
  if (cards.length > 1) {
    refBtn = button('pz-dial-ref', '다음 참고 쪽지 보기');
    refBtn.appendChild(h('span', 'pz-dial-ref-word', '참고'));
    refCount = h('span', 'pz-dial-ref-count');
    refBtn.appendChild(refCount);
    actions.appendChild(refBtn);
  }
  const submitText = isText(config.submitLabel) ? config.submitLabel.trim() : SUBMIT_DEFAULT;
  const wrongLines = Array.isArray(config.wrongLines) && config.wrongLines.some(isText)
    ? config.wrongLines.filter(isText).map(plainLine) : WRONG_LINES;
  const pullBtn = button('pz-dial-pull');
  pullBtn.appendChild(h('span', 'pz-dial-pull-text', submitText));
  actions.appendChild(pullBtn);

  padRoot.appendChild(face);
  padRoot.appendChild(steps);
  padRoot.appendChild(actions);
  if (ctx.reducedMotion) { padRoot.classList.add('pz-dial-calm'); stageRoot.classList.add('pz-dial-calm'); }

  stage.appendChild(stageRoot);
  pad.appendChild(padRoot);

  /* ── 읽을거리 갱신 ── */
  function renderRing(ring) {
    const idx = ring.shown;
    const symbol = ring.symbols[idx];
    const sub = ring.sub ? ring.sub[idx] : '';
    const cell = readCells[ring.i];
    cell.sym.textContent = symbol;
    if (cell.sub) cell.sub.textContent = sub || ' ';
    if (cell.note) cell.note.textContent = ring.note ? ring.note[idx] : ' ';
    const chip = chips[ring.i];
    chip.sym.textContent = symbol;
    chip.sub.textContent = sub;
    for (let j = 0; j < ring.syms.length; j++) {
      const lit = j === idx;
      ring.syms[j].classList.toggle('is-on', lit);
      if (ring.subs[j]) ring.subs[j].classList.toggle('is-on', lit);
    }
  }

  function flick(el) {
    if (calm() || typeof el.animate !== 'function') return;
    try { el.animate([{ opacity: 0.35 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' }); } catch (e) { /* 꾸밈일 뿐 */ }
  }

  function setActive(i) {
    if (i < 0 || i >= rings.length) return;
    active = i;
    chips.forEach((c, j) => { c.chip.classList.toggle('is-active', j === i); c.chip.setAttribute('aria-pressed', j === i ? 'true' : 'false'); });
    rings.forEach((r, j) => { if (r.g) r.g.classList.toggle('is-active', j === i); });
    readCells.forEach((c, j) => c.cell.classList.toggle('is-active', j === i));
  }

  function click() {
    // 한 칸 지날 때마다 째깍·똑깍을 번갈아 낸다. 빠르게 돌릴 때는 소리를 솎는다.
    const now = (win.performance && win.performance.now) ? win.performance.now() : Date.now();
    if (now - lastClickAt < 26) return;
    lastClickAt = now;
    clickFlip = !clickFlip;
    sfx(clickFlip ? 'tick' : 'tock');
    hap('tick');
  }

  /* ── 회전 ── */
  function applyRot(ring) {
    if (ring.g && geo) ring.g.setAttribute('transform', 'rotate(' + f2(ring.rot) + ' ' + f2(geo.cx) + ' ' + f2(geo.cy) + ')');
  }

  function setRot(ring, rot, sound) {
    ring.rot = rot;
    applyRot(ring);
    const idx = mod(Math.round(-rot / ring.step), ring.n);
    if (idx !== ring.shown) {
      ring.shown = idx;
      renderRing(ring);
      flick(readCells[ring.i].sym);
      toTurning();
      if (sound) click();
    }
  }

  function stopAnim(ring) {
    if (ring.raf) { win.cancelAnimationFrame(ring.raf); ring.raf = 0; }
  }

  function animateTo(ring, target, ms, sound, after) {
    stopAnim(ring);
    if (ms <= 0 || calm() || typeof win.requestAnimationFrame !== 'function') {
      setRot(ring, target, sound);
      if (after) after();
      return;
    }
    const from = ring.rot;
    let t0 = 0;
    const frame = (now) => {
      ring.raf = 0;
      if (dead) return;
      if (!t0) t0 = now;
      const t = clamp((now - t0) / ms, 0, 1);
      const eased = 1 - Math.pow(1 - t, 3);
      setRot(ring, t >= 1 ? target : from + (target - from) * eased, sound);
      if (t < 1) ring.raf = win.requestAnimationFrame(frame);
      else if (after) after();
    };
    ring.raf = win.requestAnimationFrame(frame);
  }

  function settleAll() {
    // 돌던 링을 모두 제자리에 앉힌다(판정 직전).
    rings.forEach((ring) => {
      stopAnim(ring);
      setRot(ring, -ring.k * ring.step, false);
    });
  }

  function stepRing(ring, dir) {
    if (done || dead || !ring) return;
    if (drag && drag.ring === ring) return;
    ring.k += dir;
    animateTo(ring, -ring.k * ring.step, 130, true);
  }

  /* ── 글자 폭 재기 ── */
  function measureGlyphs() {
    if (measured) return;
    const probe = s('text', { class: 'pz-dial-sym', 'font-size': 100, x: 0, y: 0, visibility: 'hidden' }, svg);
    let ok = true;
    rings.forEach((ring) => {
      const em = ring.symbols.map((symbol) => {
        probe.textContent = symbol;
        let len = 0;
        try { len = probe.getComputedTextLength(); } catch (e) { len = 0; }
        if (!(len > 0)) { ok = false; return roughEm(symbol); }
        return len / 100;
      });
      ring.em = em;
      ring.emMax = Math.max.apply(null, em);
    });
    svg.removeChild(probe);
    measured = ok;
  }

  /* ── 기하: 패드를 재서 온전한 원판 / 아래로 내린 큰 바퀴 가운데 고른다 ── */
  function ringMetrics(R, band) {
    return rings.map((ring, i) => {
      const rOut = R - i * band;
      const rIn = rOut - band;
      const usable = band - TEETH - 4;
      const rMid = rOut - TEETH - 1 - usable / 2;
      const cell = rMid * (2 * Math.PI / ring.n);
      let symFont;
      let subFont = 0;
      let rSym;
      let rSub = 0;
      if (ring.sub) {
        symFont = Math.min(usable * 0.6, cell * 0.8 / ring.emMax, 28);
        subFont = clamp(symFont * 0.46, 8.5, 11.5);
        const stack = symFont + subFont * 1.05;
        const top = rOut - TEETH - 1 - Math.max(0, (usable - stack) / 2);
        rSym = top - symFont * 0.5;
        rSub = rSym - symFont * 0.5 - subFont * 0.6;
      } else {
        symFont = Math.min(usable * 0.72, cell * 0.8 / ring.emMax, 30);
        rSym = rMid;
      }
      return { rOut, rIn, rMid, cell, symFont, subFont, rSym, rSub };
    });
  }

  function solveFull(W, H) {
    const n = rings.length;
    const R = Math.floor(Math.min(W / 2 - BEZEL - 3, (H - MARK - BEZEL - 3) / 2));
    if (R < 70) return null;
    let band = (R - clamp(R * 0.2, 24, 44)) / n;
    if (band < 40) return null;
    band = Math.min(band, 58);
    const inner = R - n * band;
    const metrics = ringMetrics(R, band);
    if (metrics.some((m) => m.symFont < 16)) return null;
    const top = Math.max(0, (H - (MARK + 2 * R + BEZEL + 1)) / 2);
    return { mode: 'full', W, H, cx: W / 2, cy: top + MARK + R, R, band, inner, metrics };
  }

  function arcCandidate(W, H, band) {
    const n = rings.length;
    const usable = band - TEETH - 4;
    let lo = 26;
    let hi = Infinity;
    rings.forEach((ring, i) => {
      const want = ring.sub ? Math.min(usable * 0.6, 28) : Math.min(usable * 0.72, 30);
      const stepRad = 2 * Math.PI / ring.n;
      const off = (n - 1 - i) * band + (band - TEETH - 1 - usable / 2);   // rMid - inner
      lo = Math.max(lo, (ring.emMax * want / 0.8) / stepRad - off);
      const reach = W / 2 - 3 - 0.5 * ring.emMax * want;
      hi = Math.min(hi, reach / Math.sin(Math.min(stepRad, Math.PI / 2)) - off);
    });
    const inner = Math.max(26, Math.min(lo, hi));
    const R = inner + n * band;
    const cy = MARK + R;
    const metrics = ringMetrics(R, band);
    // 표식 양옆의 이웃 기호가 패드 아래로 잘려 나가는 정도
    let miss = 0;
    rings.forEach((ring, i) => {
      if (ring.n <= 4) return;
      const m = metrics[i];
      const stepRad = 2 * Math.PI / ring.n;
      const lowR = ring.sub ? m.rSub : m.rSym;
      const lowFont = ring.sub ? m.subFont : m.symFont;
      miss = Math.max(miss, cy - lowR * Math.cos(stepRad) + lowFont * 0.6 - (H - 3));
    });
    return { mode: 'arc', W, H, cx: W / 2, cy, R, band, inner, metrics, miss };
  }

  function solveArc(W, H) {
    const n = rings.length;
    const maxBand = clamp(Math.floor((H - MARK - 2) / n), 28, 54);
    const minBand = Math.max(28, Math.min(maxBand, 40), maxBand - 14);
    let best = null;
    for (let band = maxBand; band >= minBand; band--) {
      const cand = arcCandidate(W, H, band);
      if (cand.miss <= 0) return cand;
      if (!best || cand.miss < best.miss - 0.5) best = cand;
    }
    return best;
  }

  function solveGeometry(W, H) {
    return solveFull(W, H) || solveArc(W, H);
  }

  /* ── 다이얼 그리기 ── */
  function drawDial() {
    const g = geo;
    const cx = g.cx;
    const cy = g.cy;
    const R = g.R;
    svg.setAttribute('width', g.W);
    svg.setAttribute('height', g.H);
    svg.setAttribute('viewBox', '0 0 ' + g.W + ' ' + g.H);
    while (svg.firstChild) svg.removeChild(svg.firstChild);

    const defs = s('defs', null, svg);
    const side = s('linearGradient', { id: uid + '-side', x1: 0, y1: 0, x2: 1, y2: 0 }, defs);
    s('stop', { offset: 0, class: 'pz-dial-stop-ink' }, side);
    s('stop', { offset: 1, class: 'pz-dial-stop-clear' }, side);
    const floor = s('linearGradient', { id: uid + '-floor', x1: 0, y1: 1, x2: 0, y2: 0 }, defs);
    s('stop', { offset: 0, class: 'pz-dial-stop-ink' }, floor);
    s('stop', { offset: 1, class: 'pz-dial-stop-clear' }, floor);
    const glow = s('radialGradient', { id: uid + '-glow', cx: 0.5, cy: 0.5, r: 0.5 }, defs);
    s('stop', { offset: 0, class: 'pz-dial-stop-glow' }, glow);
    s('stop', { offset: 1, class: 'pz-dial-stop-glow-out' }, glow);

    // 고정 테두리와 잔눈금
    const bezel = s('g', { class: 'pz-dial-bezel' }, svg);
    s('circle', { cx: f2(cx), cy: f2(cy), r: f2(R + BEZEL), class: 'pz-dial-bezel-plate' }, bezel);
    s('circle', { cx: f2(cx), cy: f2(cy), r: f2(R + BEZEL - 0.5), class: 'pz-dial-line' }, bezel);
    const scaleR = R + 3.5;
    const scaleCount = Math.max(60, Math.round((2 * Math.PI * scaleR) / 6.5 / 12) * 12);
    const scalePitch = (2 * Math.PI * scaleR) / scaleCount;
    s('circle', {
      cx: f2(cx), cy: f2(cy), r: f2(scaleR), class: 'pz-dial-scale',
      'stroke-dasharray': '1 ' + f2(scalePitch - 1), 'stroke-dashoffset': '0.5',
      transform: 'rotate(-90 ' + f2(cx) + ' ' + f2(cy) + ')',
    }, bezel);

    // 링(바깥 → 안)
    const winLayer = s('g', { class: 'pz-dial-wins' });
    rings.forEach((ring, i) => {
      const m = g.metrics[i];
      const grp = s('g', { class: 'pz-dial-ring' + (i % 2 ? ' is-odd' : '') }, svg);
      s('path', {
        d: circlePath(cx, cy, m.rOut - 0.5) + circlePath(cx, cy, m.rIn + 0.5),
        'fill-rule': 'evenodd', class: 'pz-dial-band',
      }, grp);
      s('path', {
        d: circlePath(cx, cy, m.rOut - 0.5) + circlePath(cx, cy, m.rIn + 0.5),
        'fill-rule': 'evenodd', class: 'pz-dial-tint',
      }, grp);
      // 톱니: 기호 한 칸에 맞물리도록 칸 수의 배수로 낸다
      const toothR = m.rOut - TEETH / 2 - 0.5;
      const perStep = clamp(Math.round((toothR * 2 * Math.PI / ring.n) / 7), 2, 14);
      const toothPitch = (2 * Math.PI * toothR) / (ring.n * perStep);
      s('circle', {
        cx: f2(cx), cy: f2(cy), r: f2(toothR), class: 'pz-dial-teeth',
        'stroke-dasharray': f2(toothPitch / 2) + ' ' + f2(toothPitch / 2),
        'stroke-dashoffset': f2(toothPitch / 4),
        transform: 'rotate(-90 ' + f2(cx) + ' ' + f2(cy) + ')',
      }, grp);
      s('circle', { cx: f2(cx), cy: f2(cy), r: f2(m.rOut - TEETH - 1), class: 'pz-dial-line' }, grp);
      s('circle', { cx: f2(cx), cy: f2(cy), r: f2(m.rIn + 2.5), class: 'pz-dial-line-faint' }, grp);
      // 칸막이
      let div = '';
      for (let j = 0; j < ring.n; j++) {
        const a = (j + 0.5) * ring.step;
        const p1 = polar(cx, cy, m.rIn + 2.5, a);
        const p2 = polar(cx, cy, m.rOut - TEETH - 1, a);
        div += 'M' + f2(p1[0]) + ' ' + f2(p1[1]) + 'L' + f2(p2[0]) + ' ' + f2(p2[1]);
      }
      s('path', { d: div, class: 'pz-dial-div' }, grp);
      // 기호와 독음
      ring.syms = [];
      ring.subs = [];
      for (let j = 0; j < ring.n; j++) {
        const turn = 'rotate(' + f2(j * ring.step) + ' ' + f2(cx) + ' ' + f2(cy) + ')';
        const fit = Math.min(m.symFont, m.cell * 0.8 / ring.em[j]);
        const sym = s('text', {
          x: f2(cx), y: f2(cy - m.rSym), dy: '0.36em', 'text-anchor': 'middle',
          'font-size': f2(fit), transform: turn, class: 'pz-dial-sym',
        }, grp);
        sym.textContent = ring.symbols[j];
        ring.syms.push(sym);
        if (ring.sub) {
          const sub = s('text', {
            x: f2(cx), y: f2(cy - m.rSub), dy: '0.36em', 'text-anchor': 'middle',
            'font-size': f2(m.subFont), transform: turn, class: 'pz-dial-sub',
          }, grp);
          sub.textContent = ring.sub[j];
          ring.subs.push(sub);
        } else {
          ring.subs.push(null);
        }
      }
      ring.g = grp;
      // 표식 아래의 창(고정)
      const half = Math.min(ring.step / 2, (34 / m.rMid) * 180 / Math.PI);
      const winPath = sectorPath(cx, cy, m.rIn + 2.5, m.rOut - TEETH - 1, -half, half);
      ring.win = s('path', { d: winPath, class: 'pz-dial-win' }, winLayer);
      ring.seal = s('path', { d: winPath, class: 'pz-dial-seal' }, winLayer);
      if (done) ring.seal.classList.add('is-locked');
      applyRot(ring);
      renderRing(ring);
    });

    // 가운데 축
    const hub = s('g', { class: 'pz-dial-hub' }, svg);
    s('circle', { cx: f2(cx), cy: f2(cy), r: f2(g.inner - 0.5), class: 'pz-dial-hub-plate' }, hub);
    s('circle', { cx: f2(cx), cy: f2(cy), r: f2(g.inner - 3.5), class: 'pz-dial-line-faint' }, hub);
    if (g.inner >= 30) {
      for (let j = 0; j < 6; j++) {
        const p = polar(cx, cy, g.inner * 0.72, j * 60 + 30);
        s('circle', { cx: f2(p[0]), cy: f2(p[1]), r: 1.5, class: 'pz-dial-rivet' }, hub);
      }
    }
    const bossR = clamp(g.inner * 0.4, 8, 15);
    s('circle', { cx: f2(cx), cy: f2(cy), r: f2(bossR), class: 'pz-dial-boss' }, hub);
    const slotA = polar(cx, cy, bossR - 2.5, 62);
    const slotB = polar(cx, cy, bossR - 2.5, 242);
    s('path', { d: 'M' + f2(slotA[0]) + ' ' + f2(slotA[1]) + 'L' + f2(slotB[0]) + ' ' + f2(slotB[1]), class: 'pz-dial-slot' }, hub);

    svg.appendChild(winLayer);

    // 패드 밖으로 잘려 나가는 가장자리는 어둠에 묻는다
    if (cx - (R + BEZEL) < -1) {
      const fadeW = Math.min(30, g.W * 0.09);
      s('rect', { x: 0, y: 0, width: f2(fadeW), height: g.H, fill: 'url(#' + uid + '-side)', class: 'pz-dial-fade' }, svg);
      s('rect', {
        x: 0, y: 0, width: f2(fadeW), height: g.H, fill: 'url(#' + uid + '-side)', class: 'pz-dial-fade',
        transform: 'translate(' + g.W + ' 0) scale(-1 1)',
      }, svg);
    }
    if (cy + R + BEZEL > g.H + 1) {
      const fadeH = Math.min(22, g.H * 0.1);
      s('rect', { x: 0, y: f2(g.H - fadeH), width: g.W, height: f2(fadeH), fill: 'url(#' + uid + '-floor)', class: 'pz-dial-fade' }, svg);
    }

    // 12시 방향의 주홍 표식(고정)
    const marker = s('g', { class: 'pz-dial-marker' }, svg);
    const tipY = cy - R + TEETH + 0.5;
    const topY = cy - R - MARK + 2;
    s('circle', { cx: f2(cx), cy: f2(cy - R - 2), r: 30, fill: 'url(#' + uid + '-glow)', class: 'pz-dial-glow' }, marker);
    s('path', {
      d: 'M' + f2(cx - 8.5) + ' ' + f2(topY) + 'L' + f2(cx + 8.5) + ' ' + f2(topY) + 'L' + f2(cx) + ' ' + f2(tipY) + 'Z',
      class: 'pz-dial-notch',
    }, marker);
    s('path', { d: 'M' + f2(cx - 13) + ' ' + f2(topY) + 'L' + f2(cx + 13) + ' ' + f2(topY), class: 'pz-dial-notch-bar' }, marker);

    setActive(active);
  }

  /* ── stage 맞춤 ── */
  function fitReading() {
    const sw = stageRoot.clientWidth;
    const sh = stageRoot.clientHeight;
    if (!sw || !sh || !rings.length) return;
    const n = rings.length;
    const cellW = (sw - 24 - (n - 1) * 16) / n;
    let widest = 1;
    rings.forEach((ring) => { widest = Math.max(widest, ring.emMax); });
    const tall = cards.length ? 0.125 : 0.2;
    const size = clamp(Math.min(cellW * 0.86 / widest, sh * tall), 18, cards.length ? 38 : 52);
    reading.style.setProperty('--pz-dial-read', f2(size) + 'px');
  }

  function fitCard() {
    if (!cardEl) return;
    const box = cardLines;
    const sh = stageRoot.clientHeight;
    if (!box.clientWidth || !box.clientHeight) return;
    const card = cards[cardIndex];
    const count = card.lines.length;
    const options = cardColumns(card.lines);
    const maxFont = clamp(sh * 0.064, 13.5, 17);
    const minFont = 10.5;
    const apply = (cols, font) => {
      box.style.fontSize = f2(font) + 'px';
      box.style.gridTemplateColumns = 'repeat(' + cols + ', minmax(0, 1fr))';
      box.style.gridTemplateRows = cols > 1 ? 'repeat(' + Math.ceil(count / cols) + ', auto)' : '';
      box.style.gridAutoFlow = cols > 1 ? 'column' : 'row';
      box.classList.toggle('is-table', cols > 1);
    };
    let best = null;
    for (const cols of options) {
      for (let font = maxFont; font >= minFont - 0.01; font -= 0.5) {
        apply(cols, font);
        if (box.scrollHeight <= box.clientHeight + 1 && box.scrollWidth <= box.clientWidth + 1) {
          // 한 단을 먼저 쓰고, 여러 단은 글자가 눈에 띄게 커질 때만 고른다
          if (!best || font >= best.font + 1.5) best = { cols, font };
          break;
        }
      }
    }
    if (!best) best = { cols: options[options.length - 1], font: minFont };
    apply(best.cols, best.font);
  }

  function showCard(index, turn) {
    if (!cardEl) return;
    cardIndex = mod(index, cards.length);
    unread.delete(cardIndex);
    const card = cards[cardIndex];
    cardTitle.textContent = card.title;
    cardPage.textContent = cards.length > 1 ? (cardIndex + 1) + ' / ' + cards.length : '';
    while (cardLines.firstChild) cardLines.removeChild(cardLines.firstChild);
    card.lines.forEach((line) => cardLines.appendChild(h('p', 'pz-dial-card-line', line)));
    if (refCount) refCount.textContent = (cardIndex + 1) + '/' + cards.length;
    fitCard();
    if (turn && !calm() && typeof cardEl.animate === 'function') {
      try {
        cardEl.animate(
          [{ opacity: 0.2, transform: 'translateY(7px)' }, { opacity: 1, transform: 'translateY(0)' }],
          { duration: 240, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' }
        );
      } catch (e) { /* 꾸밈일 뿐 */ }
    }
  }

  function layout() {
    if (dead) return;
    const ph = pad.clientHeight;
    const pw = pad.clientWidth;
    if (pw < 40 || ph < 40) return;
    padRoot.classList.toggle('pz-dial-roomy', ph >= 400);
    stageRoot.classList.toggle('pz-dial-roomy', stage.clientHeight >= 300);
    const W = Math.round(face.clientWidth);
    const H = Math.round(face.clientHeight);
    if (rings.length && W >= 80 && H >= 60 && (!geo || geo.W !== W || geo.H !== H)) {
      measureGlyphs();
      geo = solveGeometry(W, H);
      drawDial();
      padRoot.classList.toggle('pz-dial-arc', geo.mode === 'arc');
    }
    fitReading();
    fitCard();
  }

  function queueLayout() {
    if (dead || layoutRaf) return;
    if (typeof win.requestAnimationFrame !== 'function') { layout(); return; }
    layoutRaf = win.requestAnimationFrame(() => { layoutRaf = 0; layout(); });
  }

  /* ── 다이얼 끌기 ── */
  function pointAt(e) {
    const rect = svg.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }
  function angleAt(p) {
    return Math.atan2(p.x - geo.cx, -(p.y - geo.cy)) * 180 / Math.PI;   // 12시 = 0, 시계 방향 +, (-180, 180]
  }
  function ringAt(p) {
    const r = Math.hypot(p.x - geo.cx, p.y - geo.cy);
    if (r > geo.R + BEZEL + 4 || r < geo.inner - 1) return null;
    return rings[clamp(Math.floor((geo.R - r) / geo.band), 0, rings.length - 1)];
  }

  function onFaceDown(e) {
    if (dead || done || drag || !geo) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const p = pointAt(e);
    const ring = ringAt(p);
    if (!ring) return;
    e.preventDefault();
    try { face.setPointerCapture(e.pointerId); } catch (err) { /* 일부 브라우저는 합성 포인터를 잡지 못한다 */ }
    stopAnim(ring);
    const ang = angleAt(p);
    drag = { id: e.pointerId, ring, last: ang, first: ang, x0: e.clientX, y0: e.clientY, turning: false };
    face.classList.add('is-drag');
    setActive(ring.i);
    hap('light');
  }

  function onFaceMove(e) {
    if (!drag || e.pointerId !== drag.id || dead) return;
    e.preventDefault();
    const p = pointAt(e);
    const ang = angleAt(p);
    if (!drag.turning) {
      if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < TAP_SLOP) return;
      drag.turning = true;
      drag.last = ang;
      return;
    }
    // 축 바로 위에서는 각도가 튄다. 그 구간은 건너뛴다.
    if (Math.hypot(p.x - geo.cx, p.y - geo.cy) < 10) { drag.last = ang; return; }
    const delta = mod(ang - drag.last + 180, 360) - 180;
    drag.last = ang;
    if (delta) setRot(drag.ring, drag.ring.rot + delta, true);
  }

  function endDrag(cancelled) {
    if (!drag) return;
    const d = drag;
    drag = null;
    face.classList.remove('is-drag');
    try { if (face.hasPointerCapture && face.hasPointerCapture(d.id)) face.releasePointerCapture(d.id); } catch (err) { /* 이미 놓였다 */ }
    const ring = d.ring;
    if (dead) return;
    if (!d.turning) {
      // 짚기: 짚은 자리의 기호를 표식 아래로 데려온다
      const hop = cancelled || done ? 0 : Math.round(d.first / ring.step);
      if (hop !== 0) {
        ring.k = Math.round(-ring.rot / ring.step) + hop;
        animateTo(ring, -ring.k * ring.step, Math.min(460, 150 + 70 * Math.abs(hop)), true, () => { sfx('gear'); hap('light'); });
      } else {
        ring.k = Math.round(-ring.rot / ring.step);
        animateTo(ring, -ring.k * ring.step, 120, true);
      }
      return;
    }
    // 놓으면 가장 가까운 칸에 물린다
    ring.k = Math.round(-ring.rot / ring.step);
    animateTo(ring, -ring.k * ring.step, 150, true);
    sfx('gear');
    hap('light');
  }

  function onFaceUp(e) { if (drag && e.pointerId === drag.id) endDrag(false); }
  function onFaceCancel(e) { if (drag && e.pointerId === drag.id) endDrag(true); }

  on(face, 'pointerdown', onFaceDown);
  on(face, 'pointermove', onFaceMove);
  on(face, 'pointerup', onFaceUp);
  on(face, 'pointercancel', onFaceCancel);
  on(face, 'lostpointercapture', onFaceCancel);
  on(face, 'contextmenu', (e) => e.preventDefault());

  /* ── 한 칸 버튼(누르고 있으면 이어서 넘어간다) ── */
  function stopHold() {
    if (!hold) return;
    unlater(hold.timer);
    hold.btn.classList.remove('is-down');
    try { if (hold.btn.hasPointerCapture && hold.btn.hasPointerCapture(hold.id)) hold.btn.releasePointerCapture(hold.id); } catch (err) { /* 이미 놓였다 */ }
    hold = null;
  }
  function bindStep(btn, dir) {
    on(btn, 'pointerdown', (e) => {
      if (dead || done || hold) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      try { btn.setPointerCapture(e.pointerId); } catch (err) { /* 합성 포인터 */ }
      btn.classList.add('is-down');
      hold = { btn, id: e.pointerId, timer: 0 };
      stepRing(rings[active], dir);
      const again = () => {
        if (!hold || hold.btn !== btn) return;
        stepRing(rings[active], dir);
        hold.timer = later(again, 150);
      };
      hold.timer = later(again, 420);
    });
    const release = (e) => { if (hold && hold.btn === btn && e.pointerId === hold.id) stopHold(); };
    on(btn, 'pointerup', release);
    on(btn, 'pointercancel', release);
    on(btn, 'lostpointercapture', release);
    // 키보드·보조 기기의 누름(포인터 없이 온 click)
    on(btn, 'click', (e) => { if (e.detail === 0 && !dead && !done) stepRing(rings[active], dir); });
    on(btn, 'contextmenu', (e) => e.preventDefault());
  }
  bindStep(prevBtn, -1);
  bindStep(nextBtn, 1);

  chips.forEach((c, i) => {
    on(c.chip, 'click', () => {
      if (dead || done) return;
      if (active !== i) { setActive(i); sfx('tick'); hap('light'); }
    });
  });

  if (refBtn) {
    on(refBtn, 'click', () => {
      if (dead) return;
      showCard(cardIndex + 1, true);
      if (!unread.size) toTurning();
      sfx('paper');
      hap('light');
    });
  }

  /* ── 판정 ── */
  function currentAttempt() {
    const attempt = {};
    rings.forEach((ring) => { attempt[ring.id] = mod(ring.k, ring.n); });
    return attempt;
  }

  function lockInputs() {
    [prevBtn, nextBtn, pullBtn].concat(chips.map((c) => c.chip)).forEach((btn) => { btn.disabled = true; });
  }

  function report() {
    if (reported || dead) return;
    reported = true;
    solveTimer = 0;
    ctx.solved();
  }

  function succeed(instant) {
    done = true;
    busy = false;
    stopHold();
    lockInputs();
    shaker.classList.remove('is-shudder', 'is-refuse');
    padRoot.classList.add('is-solved');
    stageRoot.classList.add('is-solved');
    hap('success');
    if (instant) {
      rings.forEach((ring) => { if (ring.seal) ring.seal.classList.add('is-locked'); });
      padRoot.classList.add('is-open');
      stageRoot.classList.add('is-open');
      sfx('unlock');
      report();
      return;
    }
    // 링이 바깥부터 차례로 물린다
    const gap = 150;
    rings.forEach((ring, i) => {
      later(() => {
        if (ring.seal) ring.seal.classList.add('is-locked');
        readCells[i].cell.classList.add('is-locked');
        sfx('unlock');
        hap('tick');
      }, i * gap);
    });
    later(() => {
      padRoot.classList.add('is-open');
      stageRoot.classList.add('is-open');
    }, Math.min(560, rings.length * gap));
    solveTimer = later(report, 700);
  }

  function refuse() {
    mistakes += 1;
    busy = true;
    sfx('lock');
    hap('error');
    shaker.classList.remove('is-shudder', 'is-refuse');
    void shaker.offsetWidth;                    // 같은 흔들림을 다시 걸기 위해 한 번 읽는다
    shaker.classList.add(calm() ? 'is-refuse' : 'is-shudder');
    later(() => { busy = false; shaker.classList.remove('is-shudder', 'is-refuse'); }, 480);
    ctx.mistake();
    ctx.say(wrongLines[(mistakes - 1) % wrongLines.length]);
  }

  function pull(instant) {
    if (dead || done || !rings.length) return;
    if (busy && !instant) return;
    if (drag) endDrag(true);
    stopHold();
    settleAll();
    if (checkSolution(config, currentAttempt())) succeed(!!instant);
    else refuse();
  }

  on(pullBtn, 'click', () => pull(false));

  /* ── 크기 변화 ── */
  let observer = null;
  if (typeof win.ResizeObserver === 'function') {
    observer = new win.ResizeObserver(queueLayout);
    observer.observe(pad);
    observer.observe(stage);
  } else {
    on(win, 'resize', queueLayout);
  }
  on(win, 'orientationchange', queueLayout);

  /* ── 첫 그림 ── */
  rings.forEach(renderRing);
  setActive(0);
  if (cards.length) showCard(0, false);
  if (browsing) guide('참고 ' + cards.length + '장을 넘겨 보고 고리를 표식에 맞춘다');
  else guide('고리를 돌려 표식에 맞추고 아래 단추를 누른다');
  layout();

  /* ── 핸들 ── */
  function destroy() {
    if (dead) return;
    dead = true;
    drag = null;
    hold = null;
    if (observer) { observer.disconnect(); observer = null; }
    if (layoutRaf) { win.cancelAnimationFrame(layoutRaf); layoutRaf = 0; }
    rings.forEach(stopAnim);
    timers.forEach((id) => win.clearTimeout(id));
    timers.clear();
    offs.forEach((off) => off());
    offs.length = 0;
    if (stageRoot.parentNode) stageRoot.parentNode.removeChild(stageRoot);
    if (padRoot.parentNode) padRoot.parentNode.removeChild(padRoot);
  }

  function debugSolve() {
    if (dead || reported) return;
    if (done) {
      // 이미 풀려서 연출 중이다. 남은 연출을 건너뛰고 바로 알린다.
      unlater(solveTimer);
      rings.forEach((ring) => { if (ring.seal) ring.seal.classList.add('is-locked'); });
      padRoot.classList.add('is-open');
      stageRoot.classList.add('is-open');
      report();
      return;
    }
    if (drag) endDrag(true);
    stopHold();
    busy = false;
    const answer = isObj(config.solution) ? config.solution : {};
    rings.forEach((ring) => {
      stopAnim(ring);
      const want = own(answer, ring.id) && Number.isInteger(answer[ring.id]) ? mod(answer[ring.id], ring.n) : mod(ring.k, ring.n);
      ring.k += mod(want - ring.k, ring.n);
      setRot(ring, -ring.k * ring.step, false);
    });
    pull(true);
  }

  return { destroy, debugSolve };
}
