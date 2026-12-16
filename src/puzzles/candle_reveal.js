// 촛불 · 백반 밀서 · 불탄 조각 — docs/CONTRACT.md §6.5, §7.5
//
// 단계: fragments(찢기고 그을린 조각을 칸에 맞춘다) → heat(촛불로 백반 글씨를 그을려 낸다).
// 설정에 있는 단계만 차례로 진행한다. stage(위)는 보는 화면, pad(아래)는 조작부다.
// 들여오는 것은 순수 도우미(validate.js)뿐이다. 소리·햅틱·그림은 ctx로 받는다.

import { isObj, isString as isStr, isNum, isInt, clamp, outside, badIndex, chars, hasBreak, show } from './validate.js';

export const TYPE = 'candle';

// ── 규격 상수 ──────────────────────────────────────────────────────────────────────────────
const COLS_MIN = 2;
const COLS_MAX = 4;
const ROWS_MIN = 1;
const ROWS_MAX = 3;
const PIECE_MIN = 2;            // 조각 글: 공백을 뺀 글자 수
const HIDDEN_MIN = 2;
const HIDDEN_MAX = 5;
const LINE_MIN = 4;             // 숨은 줄: 공백을 뺀 글자 수
const LINE_MAX = 16;
const X_MIN = 0.2;
const X_MAX = 0.8;
const Y_MIN = 0.12;
const Y_MAX = 0.88;
const Y_GAP = 0.14;
const THR_MIN = 0.5;
const THR_MAX = 0.95;
const VISIBLE_MAX = 3;
const VISIBLE_MIN_LEN = 2;
const VISIBLE_MAX_LEN = 18;
const LABEL_MAX = 20;
const EPS = 1e-9;

// 겉 글씨(visible)가 들어갈 수 있는 빈 띠: 숨은 줄 중심에서 위아래 BAND_HALF는 비워 둔다.
const BAND_HALF = 0.07;
const BAND_MIN = 0.06;
const BAND_TOP = 0.04;
const BAND_BOTTOM = 0.96;

// ── 순수 도우미 (Node 안전) ────────────────────────────────────────────────────────────────

function glyphCount(s) {
  let n = 0;
  for (const ch of chars(s)) if (!/\s/.test(ch)) n += 1;
  return n;
}

// 조각이 많은 판은 가장 작은 화면(pad 320×280)에서 조각이 44px까지 줄어든다. 그때도 읽히는 글자 수.
function pieceGlyphLimit(count) { return count <= 6 ? 24 : (count <= 9 ? 16 : 12); }

function hashStr(s) {
  let h = 2166136261;
  const str = String(s);
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

function rng(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 숨은 줄의 y(오름차순)를 받아 겉 글씨를 놓을 수 있는 자리를 돌려준다.
function visibleBands(ys) {
  const out = [];
  if (!ys.length) return out;
  const edges = [[BAND_TOP, ys[0] - BAND_HALF]];
  for (let i = 0; i + 1 < ys.length; i++) edges.push([ys[i] + BAND_HALF, ys[i + 1] - BAND_HALF]);
  edges.push([ys[ys.length - 1] + BAND_HALF, BAND_BOTTOM]);
  for (const [a, b] of edges) if (b - a >= BAND_MIN - EPS) out.push({ y: (a + b) / 2, room: b - a });
  return out;
}

function pickVisibleSpots(ys, count) {
  const bands = visibleBands(ys);
  if (count > bands.length) return null;
  const order = bands.map((b, i) => ({ y: b.y, room: b.room, i }));
  order.sort((p, q) => (q.room - p.room) || (p.i - q.i));
  return order.slice(0, count).map((b) => b.y).sort((p, q) => p - q);
}

// 칸 순서(행 우선)의 조각 id. 설정이 어긋나 있으면 null.
function fragmentOrder(f) {
  if (!isObj(f) || !Array.isArray(f.pieces) || !f.pieces.length) return null;
  const n = f.pieces.length;
  const out = new Array(n).fill(null);
  for (const p of f.pieces) {
    if (!isObj(p) || !isStr(p.id) || badIndex(p.slot, n) || out[p.slot] !== null) return null;
    out[p.slot] = p.id;
  }
  return out;
}

function checkFragments(f, attempt) {
  const want = fragmentOrder(f);
  if (!want || !Array.isArray(attempt) || attempt.length !== want.length) return false;
  for (let i = 0; i < want.length; i++) if (attempt[i] !== want[i]) return false;
  return true;
}

function checkHeat(h, attempt) {
  if (!isObj(h) || !Array.isArray(h.hidden) || !h.hidden.length || !Array.isArray(attempt)) return false;
  if (attempt.length !== h.hidden.length) return false;
  const seen = new Set(attempt);
  if (seen.size !== attempt.length) return false;
  for (const line of h.hidden) if (!isObj(line) || !isStr(line.id) || !seen.has(line.id)) return false;
  return true;
}

function textErrors(value, where, min, max, errs) {
  if (!isStr(value)) { errs.push(where + ': 문자열이 아니다.'); return false; }
  if (value !== value.trim()) errs.push(where + ': 앞뒤에 공백이 있다.');
  if (hasBreak(value)) errs.push(where + ': 줄바꿈이나 탭은 쓸 수 없다.');
  if (/ {2,}/.test(value)) errs.push(where + ': 공백이 연달아 있다.');
  if (/\[\[|\]\]|[<>]/.test(value)) errs.push(where + ': 풀이 마크업([[ ]])이나 HTML은 쓸 수 없다.');
  const n = glyphCount(value);
  if (outside(n, min, max)) errs.push(where + ': 공백을 뺀 글자 수가 ' + n + '자다. ' + min + '~' + max + '자여야 한다.');
  return true;
}

function validateFragments(f, sol, errs) {
  const P = 'fragments';
  if (!isObj(f)) { errs.push(P + ': 객체가 아니다.'); return; }
  textErrors(f.caption, P + '.caption', 1, LABEL_MAX, errs);
  const colsOk = isInt(f.cols) && !outside(f.cols, COLS_MIN, COLS_MAX);
  const rowsOk = isInt(f.rows) && !outside(f.rows, ROWS_MIN, ROWS_MAX);
  if (!colsOk) errs.push(P + '.cols는 ' + COLS_MIN + '~' + COLS_MAX + '의 정수여야 한다: ' + show(f.cols));
  if (!rowsOk) errs.push(P + '.rows는 ' + ROWS_MIN + '~' + ROWS_MAX + '의 정수여야 한다: ' + show(f.rows));
  if (!Array.isArray(f.pieces)) { errs.push(P + '.pieces: 배열이 아니다.'); return; }
  const n = f.pieces.length;
  if (colsOk && rowsOk && n !== f.cols * f.rows) {
    errs.push(P + '.pieces는 cols×rows = ' + (f.cols * f.rows) + '개여야 한다: ' + n + '개');
  }
  const limit = pieceGlyphLimit(n);
  const ids = new Set();
  const texts = new Set();
  const slots = new Set();
  let shapeOk = n > 0;
  f.pieces.forEach((p, i) => {
    const W = P + '.pieces[' + i + ']';
    if (!isObj(p)) { errs.push(W + ': 객체가 아니다.'); shapeOk = false; return; }
    if (!isStr(p.id) || !p.id) { errs.push(W + '.id가 없다.'); shapeOk = false; }
    else if (ids.has(p.id)) { errs.push(W + '.id가 겹친다: ' + p.id); shapeOk = false; }
    else ids.add(p.id);
    if (badIndex(p.slot, n)) {
      errs.push(W + '.slot은 0~' + (n - 1) + '의 정수여야 한다: ' + show(p.slot)); shapeOk = false;
    } else if (slots.has(p.slot)) {
      errs.push(W + '.slot이 겹친다: ' + p.slot); shapeOk = false;
    } else slots.add(p.slot);
    if (textErrors(p.text, W + '.text', PIECE_MIN, limit, errs)) {
      if (texts.has(p.text)) errs.push(W + '.text가 다른 조각과 같다. 맞는 자리가 하나로 정해지지 않는다.');
      texts.add(p.text);
    }
  });
  if (shapeOk && slots.size !== n) errs.push(P + '.pieces의 slot이 0~' + (n - 1) + '을 한 번씩 채우지 않는다.');
  if (!isObj(sol)) return;
  if (!Array.isArray(sol.fragments)) { errs.push('solution.fragments: 배열이 아니다(칸 순서의 조각 id).'); return; }
  if (shapeOk && !checkFragments(f, sol.fragments)) {
    errs.push('solution.fragments가 칸 순서의 조각 id와 다르다. 기대값: ' + show(fragmentOrder(f)));
  }
}

function validateHeat(h, sol, errs) {
  const P = 'heat';
  if (!isObj(h)) { errs.push(P + ': 객체가 아니다.'); return; }
  if (!isObj(h.paper)) errs.push(P + '.paper가 없다.');
  else {
    textErrors(h.paper.label, P + '.paper.label', 1, LABEL_MAX, errs);
    if (h.paper.asset !== undefined && (!isStr(h.paper.asset) || !/^[a-z][a-z0-9_]*$/.test(h.paper.asset))) {
      errs.push(P + '.paper.asset이 에셋 id가 아니다: ' + show(h.paper.asset));
    }
  }
  if (!isNum(h.threshold) || outside(h.threshold, THR_MIN, THR_MAX, EPS)) {
    errs.push(P + '.threshold는 ' + THR_MIN + '~' + THR_MAX + '의 수여야 한다: ' + show(h.threshold));
  }
  if (h.scorch !== undefined && typeof h.scorch !== 'boolean') errs.push(P + '.scorch는 true/false여야 한다: ' + show(h.scorch));

  let hiddenOk = Array.isArray(h.hidden);
  const ys = [];
  if (!hiddenOk) errs.push(P + '.hidden: 배열이 아니다.');
  else {
    const n = h.hidden.length;
    if (outside(n, HIDDEN_MIN, HIDDEN_MAX)) { errs.push(P + '.hidden은 ' + HIDDEN_MIN + '~' + HIDDEN_MAX + '줄이어야 한다: ' + n + '줄'); hiddenOk = false; }
    const ids = new Set();
    h.hidden.forEach((line, i) => {
      const W = P + '.hidden[' + i + ']';
      if (!isObj(line)) { errs.push(W + ': 객체가 아니다.'); hiddenOk = false; return; }
      if (!isStr(line.id) || !line.id) { errs.push(W + '.id가 없다.'); hiddenOk = false; }
      else if (ids.has(line.id)) { errs.push(W + '.id가 겹친다: ' + line.id); hiddenOk = false; }
      else ids.add(line.id);
      textErrors(line.text, W + '.text', LINE_MIN, LINE_MAX, errs);
      if (!isNum(line.x) || outside(line.x, X_MIN, X_MAX, EPS)) errs.push(W + '.x는 ' + X_MIN + '~' + X_MAX + ' 안이어야 한다: ' + show(line.x));
      if (!isNum(line.y) || outside(line.y, Y_MIN, Y_MAX, EPS)) { errs.push(W + '.y는 ' + Y_MIN + '~' + Y_MAX + ' 안이어야 한다: ' + show(line.y)); hiddenOk = hiddenOk && isNum(line.y); }
      if (isNum(line.y)) ys.push({ y: line.y, i });
    });
    ys.sort((a, b) => a.y - b.y);
    for (let k = 0; k + 1 < ys.length; k++) {
      const gap = ys[k + 1].y - ys[k].y;
      if (gap < Y_GAP - 1e-6) {
        errs.push(P + '.hidden[' + ys[k].i + ']와 hidden[' + ys[k + 1].i + ']의 y 간격이 ' + gap.toFixed(3) + '이다. ' + Y_GAP + ' 이상이어야 한다.');
      }
    }
  }

  if (h.visible !== undefined) {
    if (!Array.isArray(h.visible)) errs.push(P + '.visible: 배열이 아니다.');
    else {
      if (h.visible.length > VISIBLE_MAX) errs.push(P + '.visible은 ' + VISIBLE_MAX + '줄까지다: ' + h.visible.length + '줄');
      h.visible.forEach((t, i) => textErrors(t, P + '.visible[' + i + ']', VISIBLE_MIN_LEN, VISIBLE_MAX_LEN, errs));
      if (hiddenOk && h.visible.length && h.visible.length <= VISIBLE_MAX) {
        const room = visibleBands(ys.map((o) => o.y)).length;
        if (h.visible.length > room) {
          errs.push(P + '.visible ' + h.visible.length + '줄을 놓을 빈 자리가 ' + room + '곳뿐이다. 숨은 줄 사이를 0.2 이상 띄우거나 위아래를 비운다.');
        }
      }
    }
  }

  if (!isObj(sol)) return;
  if (!Array.isArray(sol.heat)) { errs.push('solution.heat: 배열이 아니다(읽어야 할 줄 id 전부).'); return; }
  if (hiddenOk && !checkHeat(h, sol.heat)) {
    errs.push('solution.heat가 숨은 줄 id 전부와 다르다. 기대값: ' + show(h.hidden.map((l) => l.id)));
  }
}

export function validateConfig(config) {
  const errs = [];
  if (!isObj(config)) return ['candle: 설정이 객체가 아니다.'];
  if (config.type !== undefined && config.type !== TYPE) errs.push("type이 '" + TYPE + "'가 아니다: " + show(config.type));
  const hasF = config.fragments !== undefined && config.fragments !== null;
  const hasH = config.heat !== undefined && config.heat !== null;
  if (!hasF && !hasH) errs.push('fragments와 heat 가운데 적어도 하나는 있어야 한다.');
  const sol = config.solution;
  if (!isObj(sol)) errs.push('solution이 없다.');
  if (hasF) validateFragments(config.fragments, sol, errs);
  else if (isObj(sol) && sol.fragments !== undefined) errs.push('solution.fragments가 있는데 fragments 단계가 없다.');
  if (hasH) validateHeat(config.heat, sol, errs);
  else if (isObj(sol) && sol.heat !== undefined) errs.push('solution.heat가 있는데 heat 단계가 없다.');
  return errs;
}

export function checkSolution(config, attempt = config && config.solution) {
  if (!isObj(config) || !isObj(attempt)) return false;
  const hasF = config.fragments !== undefined && config.fragments !== null;
  const hasH = config.heat !== undefined && config.heat !== null;
  if (!hasF && !hasH) return false;
  if (hasF && !checkFragments(config.fragments, attempt.fragments)) return false;
  if (hasH && !checkHeat(config.heat, attempt.heat)) return false;
  return true;
}

// ── 그리기 도우미 (호출될 때만 DOM을 만진다) ───────────────────────────────────────────────
const ORDINALS = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'];

// 팔레트 기본값: tokens.css 의 값과 같다. 실제 값은 mount 때 CSS 변수에서 읽는다.
const PALETTE = {
  ink: ['--ink', [10, 10, 12]],
  hanji: ['--hanji', [232, 223, 206]],
  hanjiDim: ['--hanji-dim', [185, 174, 153]],
  vermilion: ['--vermilion', [158, 42, 43]],
  vermilionBright: ['--vermilion-bright', [196, 64, 61]],
  brass: ['--brass', [212, 163, 89]],
  brassDim: ['--brass-dim', [138, 106, 56]],
};

function parseColor(text) {
  const v = String(text || '').trim();
  let m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(v);
  if (m) return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
  m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(v);
  if (m) return [parseInt(m[1] + m[1], 16), parseInt(m[2] + m[2], 16), parseInt(m[3] + m[3], 16)];
  m = /^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i.exec(v);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
  return null;
}

function mix(a, b, t) {
  return [Math.round(a[0] + (b[0] - a[0]) * t), Math.round(a[1] + (b[1] - a[1]) * t), Math.round(a[2] + (b[2] - a[2]) * t)];
}
function rgba(c, a) { return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'; }
function r1(v) { return Math.round(v * 10) / 10; }

// 찢기고 그을린 종이의 윤곽: 네 변을 따라 걸으며 안쪽으로 고르지 않게 파먹는다.
function scrapOutline(w, h, rand, opt) {
  const inset = opt.inset;
  const amp = opt.amp;
  const step = opt.step;
  const biteP = opt.bite;
  const pts = [];
  const sides = [[0, 0, w, 0, 0, 1], [w, 0, w, h, -1, 0], [w, h, 0, h, 0, -1], [0, h, 0, 0, 1, 0]];
  for (let si = 0; si < 4; si++) {
    const s = sides[si];
    const rough = 0.55 + rand() * 0.9;
    const len = Math.hypot(s[2] - s[0], s[3] - s[1]);
    const cnt = Math.max(4, Math.round(len / step));
    let bite = 0;
    for (let i = 0; i < cnt; i++) {
      const t = (i === 0 ? 0.3 + rand() * 0.3 : i + rand() * 0.5 - 0.25) / cnt;
      if (rand() < biteP) bite = amp * (0.8 + rand() * 1.2) * rough; else bite *= 0.4;
      const d = inset + rand() * amp * rough + bite;
      pts.push([s[0] + (s[2] - s[0]) * t + s[4] * d, s[1] + (s[3] - s[1]) * t + s[5] * d]);
    }
  }
  return pts;
}

function shrinkOutline(pts, w, h, rand, by) {
  const cx = w / 2;
  const cy = h / 2;
  return pts.map((p) => {
    const dx = cx - p[0];
    const dy = cy - p[1];
    const len = Math.hypot(dx, dy) || 1;
    const d = by * (0.7 + rand() * 0.7);
    return [p[0] + (dx / len) * d, p[1] + (dy / len) * d];
  });
}

function svgSmoothPath(pts) {
  const n = pts.length;
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const m0 = mid(pts[n - 1], pts[0]);
  let d = 'M' + r1(m0[0]) + ' ' + r1(m0[1]);
  for (let i = 0; i < n; i++) {
    const m = mid(pts[i], pts[(i + 1) % n]);
    d += 'Q' + r1(pts[i][0]) + ' ' + r1(pts[i][1]) + ' ' + r1(m[0]) + ' ' + r1(m[1]);
  }
  return d + 'Z';
}

function canvasSmoothPath(g, pts) {
  const n = pts.length;
  g.beginPath();
  g.moveTo((pts[n - 1][0] + pts[0][0]) / 2, (pts[n - 1][1] + pts[0][1]) / 2);
  for (let i = 0; i < n; i++) {
    const b = pts[(i + 1) % n];
    g.quadraticCurveTo(pts[i][0], pts[i][1], (pts[i][0] + b[0]) / 2, (pts[i][1] + b[1]) / 2);
  }
  g.closePath();
}

function scrapSvg(w, h, seed, clipId, opt) {
  const rand = rng(seed);
  const outer = scrapOutline(w, h, rand, opt);
  const inner = shrinkOutline(outer, w, h, rand, opt.rim);
  const dOuter = svgSmoothPath(outer);
  const dInner = svgSmoothPath(inner);
  let extra = '';
  const fibres = opt.fibres || 3;
  for (let i = 0; i < fibres; i++) {
    const x = 8 + rand() * (w - 16);
    const y = 8 + rand() * (h - 16);
    const a = rand() * Math.PI;
    const l = 5 + rand() * 12;
    extra += '<path class="pz-candle-fibre" d="M' + r1(x) + ' ' + r1(y) + 'q' + r1(Math.cos(a) * l * 0.5 + 1.5) + ' ' + r1(Math.sin(a) * l * 0.5 - 1.5) + ' ' + r1(Math.cos(a) * l) + ' ' + r1(Math.sin(a) * l) + '"/>';
  }
  const specks = opt.specks || 4;
  for (let i = 0; i < specks; i++) {
    const p = inner[Math.floor(rand() * inner.length)];
    const cx = p[0] + (w / 2 - p[0]) * (0.04 + rand() * 0.1);
    const cy = p[1] + (h / 2 - p[1]) * (0.04 + rand() * 0.1);
    extra += '<circle class="pz-candle-speck" cx="' + r1(cx) + '" cy="' + r1(cy) + '" r="' + r1(0.6 + rand() * 1.3) + '"/>';
  }
  const tone = (0.03 + rand() * 0.09).toFixed(3);
  return '<svg class="pz-candle-scrap" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" aria-hidden="true" focusable="false">' +
    '<defs><clipPath id="' + clipId + '"><path d="' + dInner + '"/></clipPath></defs>' +
    '<path class="pz-candle-rim" d="' + dOuter + '"/>' +
    '<path class="pz-candle-sheet" d="' + dInner + '"/>' +
    '<g clip-path="url(#' + clipId + ')">' +
    '<path class="pz-candle-tone" d="' + dInner + '" fill-opacity="' + tone + '"/>' +
    '<path class="pz-candle-soot pz-candle-soot-c" d="' + dInner + '"/>' +
    '<path class="pz-candle-soot pz-candle-soot-b" d="' + dInner + '"/>' +
    '<path class="pz-candle-soot pz-candle-soot-a" d="' + dInner + '"/>' +
    extra + (opt.inside || '') + '</g>' +
    '<path class="pz-candle-edge" d="' + dOuter + '"/></svg>';
}

function seamPath(x0, y0, x1, y1, rand) {
  const len = Math.hypot(x1 - x0, y1 - y0);
  const cnt = Math.max(3, Math.round(len / 9));
  const nx = -(y1 - y0) / len;
  const ny = (x1 - x0) / len;
  let d = 'M' + r1(x0) + ' ' + r1(y0);
  for (let i = 1; i <= cnt; i++) {
    const t = i / cnt;
    const j = i === cnt ? 0 : (rand() - 0.5) * 3.4;
    d += 'L' + r1(x0 + (x1 - x0) * t + nx * j) + ' ' + r1(y0 + (y1 - y0) * t + ny * j);
  }
  return d;
}

// ── 조작 상수 ──────────────────────────────────────────────────────────────────────────────
const FW = 48;                  // 열 지도(가로 칸)
const FH = 36;                  // 열 지도(세로 칸)
const FLAME_LIFT = 46;          // 불꽃은 손가락보다 이만큼 위에 있다(px)
const HEAT_RATE = 2.8;          // 불꽃 바로 위에서 1초에 드러나는 양
const VIS = 0.5;                // 이 값을 넘은 칸은 '보인다'
const COOL = 0.07;              // 덜 드러난 칸이 식는 속도(1초당)
const TEMP_TAU = 1.4;           // 종이 온도가 식는 시간 상수(초)
const SCORCH_AT = 1.15;         // 이 온도를 넘으면 눋는다(가만히 2.4초쯤)
const HEAT_R = 0.075;           // 불기운이 닿는 폭(종이 폭의 몫) — 22~32px
const HEAT_R_MIN = 22;
const HEAT_R_MAX = 32;
const DWELL_SPREAD = 0.7;       // 제자리에 대고 있으면 불기운이 둘레로 번진다 — 폭이 최대 1.7배까지
const DWELL_FULL = 1.4;         // 그만큼 번지는 데 걸리는 시간(초)
const SCORCH_BLOCK = 0.8;       // 눌은 뒤 불이 물러나 있는 시간(초)
const SCORCH_MAX = 12;
const GLYPH_ADV = 1.06;         // 숨은 글씨 한 자의 폭(글자 크기 대비)
const SPACE_ADV = 0.46;

const LINES = {
  fragWrong: [
    '칸은 다 찼는데 문장이 서지 않는다.',
    '순서가 어긋났다. 흔들리는 조각을 다시 본다.',
    '이어 읽으면 말이 되지 않는다. 조각마다 맞는 자리는 하나뿐이다.',
  ],
  fragDone: '찢긴 자리가 맞물린다. 문장이 선다.',
  heatStart: '이번에는 불이다. 종이 밑으로 천천히 옮긴다.',
  heatFirst: '열을 받은 자리에 갈색 글씨가 떠오른다.',
  scorch: [
    '너무 오래 댔다. 종이가 눌었다. 불을 조금 물린다.',
    '한곳에 머물면 탄다. 천천히, 멈추지 않고.',
  ],
  heatDone: '다 읽었다. 불을 물린다.',
};

let mountSeq = 0;

export function mount(ctx) {
  const cfg = ctx.config || {};
  const stage = ctx.stage;
  const pad = ctx.pad;
  const doc = pad.ownerDocument;
  const win = doc.defaultView;
  const uid = 'pz-candle-' + (++mountSeq);
  const reduced = !!ctx.reducedMotion ||
    !!(win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)').matches);

  const phases = [];
  if (isObj(cfg.fragments)) phases.push('fragments');
  if (isObj(cfg.heat)) phases.push('heat');

  let dead = false;
  let solvedOnce = false;
  let fast = false;               // debugSolve: 연출을 줄인다
  let auto = false;               // debugSolve: 남은 단계를 스스로 푼다
  let phaseIndex = -1;
  let phase = 'idle';
  let frag = null;
  let heat = null;
  let wrongTurn = 0;
  let scorchTurn = 0;

  // ── 공통 배선 ──
  const timers = new Set();
  function later(fn, ms) {
    const id = win.setTimeout(() => { timers.delete(id); if (!dead) fn(); }, Math.max(0, ms));
    timers.add(id);
    return id;
  }
  function cancel(id) { if (id) { win.clearTimeout(id); timers.delete(id); } }
  function dur(ms) { return fast ? Math.min(ms, 30) : ms; }

  const offs = [];
  function on(target, type, fn, opts) {
    target.addEventListener(type, fn, opts);
    offs.push(() => target.removeEventListener(type, fn, opts));
  }

  function sfx(name) { try { if (ctx.audio && typeof ctx.audio.sfx === 'function') ctx.audio.sfx(name); } catch (e) { /* 소리는 없어도 된다 */ } }
  function buzz(kind) { try { if (ctx.haptics && typeof ctx.haptics[kind] === 'function') ctx.haptics[kind](); } catch (e) { /* 햅틱은 없어도 된다 */ } }
  function say(text) { try { if (typeof ctx.say === 'function') ctx.say(text); } catch (e) { /* 독백 영역이 없어도 된다 */ } }
  // 머리의 '손이 할 일' 한 줄과 가까움의 빛(셸이 받아 준다 — 없어도 된다). 첫 단계에서는 설정의 guide 가 앞선다
  function guide(text) { try { if (typeof ctx.guide === 'function' && !(phaseIndex === 0 && isStr(cfg.guide) && cfg.guide.trim())) ctx.guide(text); } catch (e) { /* 셸의 몫 */ } }
  let nearShown = 0;
  function near(v) { if (v === nearShown) return; nearShown = v; try { if (typeof ctx.near === 'function') ctx.near(v); } catch (e) { /* 셸의 몫 */ } }

  function el(tag, cls, text) {
    const node = doc.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // 색: tokens.css 의 변수에서만 가져온다.
  const cs = win.getComputedStyle(pad);
  const C = {};
  Object.keys(PALETTE).forEach((k) => { C[k] = parseColor(cs.getPropertyValue(PALETTE[k][0])) || PALETTE[k][1]; });
  C.paper = mix(C.hanji, C.brass, 0.05);
  C.scorchInk = mix(mix(C.brassDim, C.vermilion, 0.35), C.ink, 0.5);     // 그을려 나온 글씨
  C.toast = mix(C.brassDim, C.vermilion, 0.22);                          // 열을 받아 누레진 종이
  C.char = mix(C.ink, C.brassDim, 0.22);                                 // 눌은 자국
  const fontSerif = (cs.getPropertyValue('--font-serif') || '').trim() || 'serif';

  // 글자 폭 재기(조각 글의 줄바꿈과 크기 맞춤에 쓴다)
  let measG = null;
  try { measG = doc.createElement('canvas').getContext('2d'); } catch (e) { measG = null; }
  const unitCache = new Map();
  function units(s) {
    if (unitCache.has(s)) return unitCache.get(s);
    let u = 0;
    if (measG) { measG.font = '600 100px ' + fontSerif; u = measG.measureText(s).width / 100; }
    if (!u) { for (const ch of chars(s)) u += ch === ' ' ? 0.3 : (ch.charCodeAt(0) < 0x2E80 ? 0.6 : 1); }
    unitCache.set(s, u);
    return u;
  }
  function vunits(s) {
    let u = 0;
    for (const ch of chars(s)) u += ch === ' ' ? 0.45 : 1.04;
    return u;
  }
  function wrapWords(text, maxU, meas) {
    const lines = [];
    let cur = '';
    for (const word of String(text).split(' ')) {
      const joined = cur ? cur + ' ' + word : word;
      if (meas(joined) <= maxU) { cur = joined; continue; }
      if (cur) { lines.push(cur); cur = ''; }
      if (meas(word) <= maxU) { cur = word; continue; }
      let part = '';
      for (const ch of chars(word)) {
        if (part && meas(part + ch) > maxU) { lines.push(part); part = ch; } else part += ch;
      }
      cur = part;
    }
    if (cur) lines.push(cur);
    return lines;
  }

  // ── 뼈대 ──
  const stageRoot = el('div', 'pz-candle-stage' + (reduced ? ' pz-candle-still' : ''));
  const headEl = el('div', 'pz-candle-head');
  const capEl = el('span', 'pz-candle-cap');
  const countEl = el('span', 'pz-candle-count');
  const bodyEl = el('div', 'pz-candle-body');
  headEl.appendChild(capEl);
  headEl.appendChild(countEl);
  stageRoot.appendChild(headEl);
  stageRoot.appendChild(bodyEl);
  stage.appendChild(stageRoot);

  const padRoot = el('div', 'pz-candle-pad' + (reduced ? ' pz-candle-still' : ''));
  pad.appendChild(padRoot);

  function finish() {
    if (solvedOnce || dead) return;
    solvedOnce = true;
    phase = 'done';
    try { ctx.solved(); } catch (e) { /* 셸의 오류는 셸의 몫이다 */ }
  }

  function nextPhase() {
    if (dead || solvedOnce) return;
    phaseIndex += 1;
    if (phaseIndex >= phases.length) { finish(); return; }
    phase = phases[phaseIndex];
    if (phase === 'fragments') startFragments();
    else startHeat(phaseIndex > 0);
  }

  // ════════════════════════════════════════════════════════════════════════════════════════
  // 조각 맞추기
  // ════════════════════════════════════════════════════════════════════════════════════════
  function startFragments() {
    const f = cfg.fragments;
    const cols = f.cols;
    const rows = f.rows;
    const src = f.pieces.slice().sort((a, b) => a.slot - b.slot);
    const n = src.length;
    const pieces = src.map((p, i) => ({
      id: p.id, text: String(p.text), home: i, slot: -1, tray: i, seed: hashStr('pz-candle/' + p.id),
      rot: 0, x: 0, y: 0, el: null, inner: null, textEl: null,
    }));
    const slots = [];
    const geo = { ok: false, w: 0, h: 0, gap: 6, bx: 0, by: 0, bw: 0, bh: 0, tx: 0, ty: 0, tcols: cols, fs: 14, vertical: false };
    let selected = null;
    let drag = null;
    let slotDown = null;
    let locked = false;
    let done = false;
    let evalTimer = 0;
    let hot = -1;

    // 섞기: 조각 id로 씨앗을 잡는다. 어느 조각도 제 칸 번호 자리에 놓이지 않게 한다.
    const rand = rng(hashStr(pieces.map((p) => p.id).join('|')) ^ 0x5bd1e995);
    let order = pieces.map((_, i) => i);
    let deranged = false;
    for (let k = 0; k < 24 && !deranged; k++) {
      for (let i = n - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        const t = order[i]; order[i] = order[j]; order[j] = t;
      }
      deranged = order.every((pi, t) => pi !== t);
    }
    if (!deranged) order = pieces.map((_, i) => (i + 1) % n);
    order.forEach((pi, t) => { pieces[pi].tray = t; });
    pieces.forEach((p) => { const r = rng(p.seed ^ 0x9e3779b9); p.rot = (r() - 0.5) * 5; p.jx = (r() - 0.5) * 3; p.jy = (r() - 0.5) * 3; });

    // stage: 이어 읽기
    capEl.textContent = f.caption || '';
    bodyEl.textContent = '';
    const readEl = el('div', 'pz-candle-read');
    const readIn = el('div', 'pz-candle-read-in');
    const segs = [];
    for (let i = 0; i < n; i++) {
      if (i > 0) readIn.appendChild(el('span', 'pz-candle-sep', '·'));
      const seg = el('span', 'pz-candle-seg is-empty', '□□□');
      readIn.appendChild(seg);
      segs.push({ el: seg, id: null });
    }
    const stamp = el('span', 'pz-candle-stamp', '合');
    readEl.appendChild(readIn);
    readEl.appendChild(stamp);
    bodyEl.appendChild(readEl);

    // pad: 판 · 칸 · 조각
    const root = el('div', 'pz-candle-frag');
    const boardEl = el('div', 'pz-candle-board');
    root.appendChild(boardEl);
    for (let i = 0; i < n; i++) {
      const s = el('div', 'pz-candle-slot');
      s.appendChild(el('span', 'pz-candle-slot-no', ORDINALS[i] || String(i + 1)));
      root.appendChild(s);
      slots.push({ el: s, piece: null, x: 0, y: 0 });
    }
    const ruleEl = el('div', 'pz-candle-rule');
    ruleEl.appendChild(el('span', 'pz-candle-rule-t', '흩어진 조각'));
    root.appendChild(ruleEl);
    pieces.forEach((p) => {
      p.el = el('div', 'pz-candle-piece');
      p.el.setAttribute('role', 'button');
      p.el.setAttribute('aria-label', p.text);
      p.inner = el('div', 'pz-candle-piece-in');
      p.el.appendChild(p.inner);
      root.appendChild(p.el);
    });
    const wholeEl = el('div', 'pz-candle-whole');
    root.appendChild(wholeEl);
    padRoot.appendChild(root);

    function slotXY(i) { return slots[i]; }
    function trayXY(t) {
      const c = t % geo.tcols;
      const r = Math.floor(t / geo.tcols);
      return { x: geo.tx + c * (geo.w + geo.gap), y: geo.ty + r * (geo.h + geo.gap) };
    }

    function applyPiece(p) {
      const inSlot = p.slot >= 0;
      const pos = inSlot ? slotXY(p.slot) : trayXY(p.tray);
      const sel = selected === p;
      p.x = pos.x + (inSlot ? 0 : p.jx);
      p.y = pos.y + (inSlot ? 0 : p.jy);
      p.el.style.transform = 'translate3d(' + r1(p.x) + 'px,' + r1(p.y - (sel ? 5 : 0)) + 'px,0) rotate(' + (inSlot ? 0 : r1(p.rot)) + 'deg) scale(' + (sel ? 1.05 : 1) + ')';
      p.el.classList.toggle('is-sel', sel);
      p.el.classList.toggle('is-set', inSlot);
    }

    function fitText(w, h) {
      const vertical = h > w * 1.12;
      const iw = w - 20;
      const ih = h - 16;
      const lh = vertical ? 1.22 : 1.3;
      const meas = vertical ? vunits : units;
      const along = vertical ? ih : iw;
      const cross = vertical ? iw : ih;
      let last = null;
      for (let fs = 17.5; fs >= 9; fs -= 0.5) {
        const maxU = along / fs;
        const lines = [];
        let ok = true;
        for (const p of pieces) {
          let ls = wrapWords(p.text, maxU, meas);
          // 줄 길이를 고르게: 줄 수가 그대로인 한 폭을 좁혀 본다(외톨이 한 글자 줄을 막는다).
          if (ls.length > 1) {
            // 가장 긴 낱말보다 좁히지 않는다(낱말이 한 자씩 갈라지지 않게)
            let lo = Math.min(maxU, Math.max(1, ...String(p.text).split(' ').map((wd) => meas(wd))));
            let hi = maxU;
            for (let k = 0; k < 8; k++) {
              const mid = (lo + hi) / 2;
              if (wrapWords(p.text, mid, meas).length === ls.length) hi = mid; else lo = mid;
            }
            ls = wrapWords(p.text, hi, meas);
          }
          lines.push(ls);
          if (ls.length * fs * lh > cross + 0.5) ok = false;
        }
        last = { fs, vertical, lh, lines };
        if (ok) return last;
      }
      return last;
    }

    function pickLayout(W, H) {
      const mx = 8;
      const top = 8;
      const bottom = 8;
      const mid = 24;
      let best = null;
      for (let tc = cols; tc <= Math.min(n, 6); tc++) {
        const tr = Math.ceil(n / tc);
        const gc = Math.max(cols, tc);
        const dense = gc >= 4 || rows + tr >= 5;
        const gap = dense ? 4 : 6;
        let w = Math.floor((W - 2 * mx - (gc - 1) * gap) / gc);
        let h = Math.floor((H - top - bottom - mid - (rows - 1) * gap - (tr - 1) * gap) / (rows + tr));
        w = Math.min(w, 172);
        h = Math.min(h, 124);
        if (w > h * 2.4) w = Math.round(h * 2.4);
        if (h > w * 1.6) h = Math.round(w * 1.6);
        if (w < 20 || h < 20) continue;
        const fit = fitText(w, h);
        const score = (w >= 44 && h >= 44 ? 1000 : 0) + fit.fs * 12 + Math.min(w, h) * 0.3 - (tc - cols) * 0.5;
        if (!best || score > best.score) best = { score, tc, tr, gap, w, h, fit };
      }
      if (!best) return null;
      const bw = cols * best.w + (cols - 1) * best.gap;
      const bh = rows * best.h + (rows - 1) * best.gap;
      const tw = Math.min(n, best.tc) * best.w + (Math.min(n, best.tc) - 1) * best.gap;
      const th = best.tr * best.h + (best.tr - 1) * best.gap;
      const extra = Math.max(0, H - top - bottom - mid - bh - th);
      const by = top + Math.round(extra * 0.34);
      const ruleY = by + bh + Math.round(extra * 0.33);
      const ty = ruleY + mid;
      return {
        w: best.w, h: best.h, gap: best.gap, tcols: best.tc, fit: best.fit,
        bx: Math.round((W - bw) / 2), by, bw, bh, tx: Math.round((W - tw) / 2), ty, ruleY, W, H,
      };
    }

    function pieceTextHtml(lines) {
      const frag = doc.createDocumentFragment();
      for (const ln of lines) frag.appendChild(el('span', 'pz-candle-ln', ln));
      return frag;
    }

    function buildWhole() {
      const w = geo.bw + 8;
      const h = geo.bh + 8;
      const sr = rng(hashStr('pz-candle/whole/' + pieces.map((p) => p.id).join('|')));
      let seams = '';
      for (let c = 1; c < cols; c++) {
        const x = 4 + c * (geo.w + geo.gap) - geo.gap / 2;
        seams += '<path class="pz-candle-seam" d="' + seamPath(x, 3, x, h - 3, sr) + '"/>';
      }
      for (let r = 1; r < rows; r++) {
        const y = 4 + r * (geo.h + geo.gap) - geo.gap / 2;
        seams += '<path class="pz-candle-seam" d="' + seamPath(3, y, w - 3, y, sr) + '"/>';
      }
      wholeEl.style.width = w + 'px';
      wholeEl.style.height = h + 'px';
      wholeEl.style.transform = 'translate3d(' + (geo.bx - 4) + 'px,' + (geo.by - 4) + 'px,0)';
      wholeEl.innerHTML = scrapSvg(w, h, hashStr('pz-candle/sheet/' + f.caption), uid + '-whole',
        { inset: 0.5, amp: 2.6, step: 9, bite: 0.14, rim: 2.2, fibres: 9, specks: 10, inside: seams });
      for (let i = 0; i < n; i++) {
        const cell = el('div', 'pz-candle-piece-text' + (geo.vertical ? ' is-vert' : ''));
        cell.style.left = (4 + (i % cols) * (geo.w + geo.gap)) + 'px';
        cell.style.top = (4 + Math.floor(i / cols) * (geo.h + geo.gap)) + 'px';
        cell.style.width = geo.w + 'px';
        cell.style.height = geo.h + 'px';
        cell.style.fontSize = geo.fs + 'px';
        cell.style.lineHeight = String(geo.lh);
        cell.appendChild(pieceTextHtml(geo.lines[i]));
        wholeEl.appendChild(cell);
      }
      wholeEl.appendChild(el('span', 'pz-candle-seal', '合'));
    }

    function layout() {
      const W = pad.clientWidth;
      const H = pad.clientHeight;
      if (W < 60 || H < 60) return;
      const L = pickLayout(W, H);
      if (!L) return;
      if (drag) cancelDrag();
      const sizeChanged = !geo.ok || geo.w !== L.w || geo.h !== L.h || geo.fs !== L.fit.fs;
      geo.ok = true;
      geo.w = L.w; geo.h = L.h; geo.gap = L.gap; geo.tcols = L.tcols;
      geo.bx = L.bx; geo.by = L.by; geo.bw = L.bw; geo.bh = L.bh; geo.tx = L.tx; geo.ty = L.ty;
      geo.fs = L.fit.fs; geo.lh = L.fit.lh; geo.vertical = L.fit.vertical; geo.lines = L.fit.lines;

      boardEl.style.width = (L.bw + 12) + 'px';
      boardEl.style.height = (L.bh + 12) + 'px';
      boardEl.style.transform = 'translate3d(' + (L.bx - 6) + 'px,' + (L.by - 6) + 'px,0)';
      ruleEl.style.transform = 'translate3d(0,' + L.ruleY + 'px,0)';
      slots.forEach((s, i) => {
        s.x = L.bx + (i % cols) * (L.w + L.gap);
        s.y = L.by + Math.floor(i / cols) * (L.h + L.gap);
        s.el.style.width = L.w + 'px';
        s.el.style.height = L.h + 'px';
        s.el.style.transform = 'translate3d(' + s.x + 'px,' + s.y + 'px,0)';
      });
      pieces.forEach((p, i) => {
        if (sizeChanged) {
          p.el.style.width = L.w + 'px';
          p.el.style.height = L.h + 'px';
          p.inner.innerHTML = scrapSvg(L.w, L.h, p.seed, uid + '-p' + i,
            { inset: 0.4, amp: Math.min(3.4, L.h * 0.06), step: 7.5, bite: 0.16, rim: 1.9, fibres: 3, specks: 4 });
          p.textEl = el('div', 'pz-candle-piece-text' + (geo.vertical ? ' is-vert' : ''));
          p.textEl.style.fontSize = geo.fs + 'px';
          p.textEl.style.lineHeight = String(geo.lh);
          p.textEl.appendChild(pieceTextHtml(geo.lines[i]));
          p.inner.appendChild(p.textEl);
        }
        applyPiece(p);
      });
      if (done) buildWhole();
      sizeRead();
    }

    function sizeRead() {
      const SW = stage.clientWidth;
      const SH = stage.clientHeight;
      if (SW < 60 || SH < 60) return;
      let total = 0;
      for (const p of pieces) total += chars(p.text).length + 2;
      const area = (SW - 96) * Math.max(40, SH - 38 - 66);
      readIn.style.fontSize = clamp(Math.floor(Math.sqrt(area / (total * 2.0))), 12, 19) + 'px';
    }

    function refreshRead() {
      let placed = 0;
      slots.forEach((s, i) => {
        const id = s.piece ? s.piece.id : null;
        if (id) placed += 1;
        if (segs[i].id === id) return;
        segs[i].id = id;
        const fresh = el('span', 'pz-candle-seg ' + (id ? 'is-filled' : 'is-empty'), id ? s.piece.text : '□□□');
        segs[i].el.replaceWith(fresh);
        segs[i].el = fresh;
      });
      countEl.textContent = '조각 ' + placed + ' / ' + n;
    }

    function setHot(i) {
      if (hot === i) return;
      if (hot >= 0) slots[hot].el.classList.remove('is-hot');
      hot = i;
      if (hot >= 0) slots[hot].el.classList.add('is-hot');
    }

    function select(p) {
      const prev = selected;
      selected = p;
      if (prev && prev !== p) applyPiece(prev);
      if (p) applyPiece(p);
      root.classList.toggle('has-sel', !!selected);
    }

    // p를 칸 s에 놓는다. 그 칸에 다른 조각이 있으면 p가 있던 칸(없으면 쟁반)으로 보낸다.
    function place(p, s) {
      const from = p.slot;
      if (from === s) { applyPiece(p); return false; }
      const other = slots[s].piece;
      if (from >= 0) slots[from].piece = null;
      if (other) {
        other.slot = -1;
        slots[s].piece = null;
        if (from >= 0) { other.slot = from; slots[from].piece = other; }
        applyPiece(other);
      }
      p.slot = s;
      slots[s].piece = p;
      applyPiece(p);
      return true;
    }

    function toTray(p) {
      if (p.slot < 0) { applyPiece(p); return false; }
      slots[p.slot].piece = null;
      p.slot = -1;
      applyPiece(p);
      return true;
    }

    function changed(placed) {
      sfx('paper');
      buzz(placed ? 'light' : 'tick');
      refreshRead();
      cancel(evalTimer);
      evalTimer = 0;
      if (slots.every((s) => s.piece)) evalTimer = later(judge, dur(260));
    }

    function judge() {
      evalTimer = 0;
      if (done || locked || drag || !slots.every((s) => s.piece)) return;
      const attempt = slots.map((s) => s.piece.id);
      if (checkFragments(f, attempt)) { succeed(); return; }
      try { ctx.mistake(); } catch (e) { /* 셸의 몫 */ }
      sfx('fail');
      buzz('error');
      say(LINES.fragWrong[wrongTurn % LINES.fragWrong.length]);
      wrongTurn += 1;
      const wrong = [];
      slots.forEach((s, i) => { if (s.piece.home !== i) { wrong.push(s.piece); segs[i].el.classList.add('is-wrong'); } });
      wrong.forEach((p) => p.el.classList.add('is-wrong'));
      later(() => {
        wrong.forEach((p) => p.el.classList.remove('is-wrong'));
        segs.forEach((sg) => sg.el.classList.remove('is-wrong'));
      }, 900);
    }

    function succeed() {
      if (done) return;
      done = true;
      locked = true;
      select(null);
      setHot(-1);
      buildWhole();
      sfx('seal');
      buzz('success');
      say(LINES.fragDone);
      later(() => {
        root.classList.add('is-joined');
        readEl.classList.add('is-joined');
      }, dur(120));
      later(leave, dur(1500));
    }

    function leave() {
      if (phaseIndex + 1 >= phases.length) { nextPhase(); return; }
      root.classList.add('is-out');
      readEl.classList.add('is-out');
      later(() => {
        api.remove();
        nextPhase();
      }, dur(340));
    }

    // 손가락: 끌기와 두 번 탭
    let scale = 1;
    function beginDrag(p) {
      select(null);
      p.el.classList.add('is-drag');
      buzz('tick');
    }
    function cancelDrag() {
      if (!drag) return;
      const p = drag.p;
      try { p.el.releasePointerCapture(drag.id); } catch (e) { /* 이미 풀렸다 */ }
      p.el.classList.remove('is-drag');
      drag = null;
      setHot(-1);
      applyPiece(p);
    }
    function nearestSlot(cx, cy) {
      const reach = Math.min(geo.w, geo.h) * 0.42;
      if (cx < geo.bx - reach || cx > geo.bx + geo.bw + reach || cy < geo.by - reach || cy > geo.by + geo.bh + reach) return -1;
      let bestI = -1;
      let bestD = Infinity;
      slots.forEach((s, i) => {
        const d = Math.hypot(s.x + geo.w / 2 - cx, s.y + geo.h / 2 - cy);
        if (d < bestD) { bestD = d; bestI = i; }
      });
      return bestI;
    }

    function onPieceDown(p, e) {
      if (locked || done || drag || !geo.ok) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      const rect = pad.getBoundingClientRect();
      scale = rect.width && pad.offsetWidth ? rect.width / pad.offsetWidth : 1;
      drag = { p, id: e.pointerId, x0: e.clientX, y0: e.clientY, px: p.x, py: p.y, cx: p.x, cy: p.y, moved: false };
      try { p.el.setPointerCapture(e.pointerId); } catch (err) { /* 캡처가 없어도 끌 수 있다 */ }
    }
    function onPieceMove(p, e) {
      if (!drag || drag.p !== p || e.pointerId !== drag.id) return;
      const dx = (e.clientX - drag.x0) / scale;
      const dy = (e.clientY - drag.y0) / scale;
      if (!drag.moved) {
        if (Math.hypot(dx, dy) < 7) return;
        drag.moved = true;
        beginDrag(p);
      }
      drag.cx = clamp(drag.px + dx, -geo.w * 0.4, geo.W_ - geo.w * 0.6);
      drag.cy = clamp(drag.py + dy, -geo.h * 0.4, geo.H_ - geo.h * 0.6);
      p.el.style.transform = 'translate3d(' + r1(drag.cx) + 'px,' + r1(drag.cy) + 'px,0) rotate(0deg) scale(1.06)';
      setHot(nearestSlot(drag.cx + geo.w / 2, drag.cy + geo.h / 2));
    }
    function onPieceUp(p, e) {
      if (!drag || drag.p !== p || e.pointerId !== drag.id) return;
      const d = drag;
      drag = null;
      try { p.el.releasePointerCapture(e.pointerId); } catch (err) { /* 이미 풀렸다 */ }
      p.el.classList.remove('is-drag');
      setHot(-1);
      if (!d.moved) { tapPiece(p); return; }
      const target = nearestSlot(d.cx + geo.w / 2, d.cy + geo.h / 2);
      if (target >= 0) {
        if (place(p, target)) changed(true);
      } else if (toTray(p)) changed(false);
      else applyPiece(p);
    }
    function onPieceCancel(p, e) {
      if (!drag || drag.p !== p || e.pointerId !== drag.id) return;
      cancelDrag();
    }

    function tapPiece(p) {
      if (p.slot < 0) {
        buzz('tick');
        select(selected === p ? null : p);
        return;
      }
      if (selected && selected !== p) {
        const s = p.slot;
        const sel = selected;
        select(null);
        if (place(sel, s)) changed(true);
        return;
      }
      select(null);
      if (toTray(p)) changed(false);
    }
    function tapSlot(i) {
      if (locked || done) return;
      if (!selected) { buzz('tick'); return; }
      const sel = selected;
      select(null);
      if (place(sel, i)) changed(true);
    }

    pieces.forEach((p) => {
      on(p.el, 'pointerdown', (e) => onPieceDown(p, e));
      on(p.el, 'pointermove', (e) => onPieceMove(p, e));
      on(p.el, 'pointerup', (e) => onPieceUp(p, e));
      on(p.el, 'pointercancel', (e) => onPieceCancel(p, e));
    });
    slots.forEach((s, i) => {
      on(s.el, 'pointerdown', (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        e.preventDefault();
        slotDown = { i, id: e.pointerId, x: e.clientX, y: e.clientY };
      });
      on(s.el, 'pointerup', (e) => {
        const d = slotDown;
        slotDown = null;
        if (!d || d.i !== i || d.id !== e.pointerId) return;
        if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 14) return;
        tapSlot(i);
      });
      on(s.el, 'pointercancel', () => { slotDown = null; });
    });
    on(root, 'contextmenu', (e) => e.preventDefault());

    const api = {
      layout() {
        geo.W_ = pad.clientWidth;
        geo.H_ = pad.clientHeight;
        layout();
      },
      solveNow() {
        if (done) return;
        if (drag) cancelDrag();
        select(null);
        cancel(evalTimer);
        evalTimer = 0;
        slots.forEach((s) => { if (s.piece) { s.piece.slot = -1; s.piece = null; } });
        pieces.forEach((p) => { p.slot = p.home; slots[p.home].piece = p; applyPiece(p); });
        refreshRead();
        judge();
      },
      remove() {
        cancel(evalTimer);
        if (root.parentNode) root.parentNode.removeChild(root);
        if (readEl.parentNode) readEl.parentNode.removeChild(readEl);
        frag = null;
      },
      isDone() { return done; },
    };
    frag = api;
    api.layout();
    refreshRead();
    if (auto) later(() => { if (frag === api) api.solveNow(); }, 0);
  }

  // ════════════════════════════════════════════════════════════════════════════════════════
  // 촛불로 그을려 내기
  // ════════════════════════════════════════════════════════════════════════════════════════
  function startHeat(afterFragments) {
    const hc = cfg.heat;
    const threshold = isNum(hc.threshold) ? clamp(hc.threshold, THR_MIN, THR_MAX) : 0.75;
    const scorchOn = hc.scorch === true;
    const N = FW * FH;
    const rev = new Float32Array(N);          // 드러난 정도(0~1.2)
    const temp = new Float32Array(N);         // 종이 온도(금방 식는다)
    const sens = new Float32Array(N);         // 백반이 고르게 먹지 않은 정도(얼룩덜룩하게 드러난다)
    const paperSeed = hashStr('pz-candle/paper/' + hc.hidden.map((l) => l.id).join('|'));
    {
      const r = rng(paperSeed ^ 0x51ed270b);
      const gw = 9;
      const gh = 7;
      const grid = new Float32Array(gw * gh);
      for (let i = 0; i < grid.length; i++) grid[i] = r();
      for (let y = 0; y < FH; y++) {
        for (let x = 0; x < FW; x++) {
          const u = (x / (FW - 1)) * (gw - 1);
          const v = (y / (FH - 1)) * (gh - 1);
          const x0 = Math.min(gw - 2, Math.floor(u));
          const y0 = Math.min(gh - 2, Math.floor(v));
          const fx = u - x0;
          const fy = v - y0;
          const a = grid[y0 * gw + x0] * (1 - fx) + grid[y0 * gw + x0 + 1] * fx;
          const b = grid[(y0 + 1) * gw + x0] * (1 - fx) + grid[(y0 + 1) * gw + x0 + 1] * fx;
          sens[y * FW + x] = 0.78 + (a * (1 - fy) + b * fy) * 0.44 + (r() - 0.5) * 0.12;
        }
      }
    }

    // 읽는 순서(위에서 아래)
    const lines = hc.hidden.slice().sort((a, b) => a.y - b.y).map((l, i) => ({
      id: l.id, text: String(l.text), nx: l.x, ny: l.y, order: i, read: false, glyphs: [], total: 0, frac: 0, rowEl: null,
    }));
    const hs = {
      ok: false, W: 0, H: 0, dpr: 1, paper: { x: 0, y: 0, w: 0, h: 0 }, rest: { x: 0, y: 0 }, fs: 16,
    };
    const ptr = { down: false, id: -1, x: 0, y: 0, rect: null, scale: 1 };
    const flame = { x: 0, y: 0, lit: 0 };       // lit: 손에 들린 정도(0~1)
    const marks = [];
    let blockUntil = 0;
    let clock = 0;                               // 조작 시간(초)
    let dwell = 0;                               // 불꽃이 한자리에 머문 시간(초) — 길수록 불기운이 둘레로 번진다
    const anchor = { x: 0, y: 0 };               // 머무는지 재는 기준 자리
    let rafId = 0;
    let lastTs = 0;
    let frameNo = 0;
    let fieldDirty = true;
    let maskDirty = true;
    let settling = false;
    let finishing = false;
    let finished = false;
    let firstSaid = false;
    let lastTick = 0;
    let readCount = 0;

    // stage: 판독 기록
    capEl.textContent = (hc.paper && hc.paper.label) || '';
    bodyEl.textContent = '';
    const rowsEl = el('div', 'pz-candle-rows');
    lines.forEach((ln, i) => {
      const row = el('div', 'pz-candle-row');
      row.appendChild(el('span', 'pz-candle-no', ORDINALS[i] || String(i + 1)));
      const cells = el('span', 'pz-candle-cells');
      for (const ch of chars(ln.text)) {
        if (ch === ' ') { cells.appendChild(el('span', 'pz-candle-gap')); continue; }
        const cell = el('span', 'pz-candle-cell');
        cell.appendChild(el('i', 'pz-candle-box'));
        cell.appendChild(el('b', 'pz-candle-ch', ch));
        cells.appendChild(cell);
        ln.glyphs.push({ ch, cellEl: cell, cells: [], on: false, x: 0, y: 0, rot: 0, dy: 0, a: 1 });
      }
      row.appendChild(cells);
      rowsEl.appendChild(row);
      ln.rowEl = row;
    });
    bodyEl.appendChild(rowsEl);
    if (afterFragments) rowsEl.classList.add('is-enter');

    // pad
    const root = el('div', 'pz-candle-heat');
    const cv = el('canvas', 'pz-candle-canvas');
    const tipEl = el('div', 'pz-candle-tip');
    tipEl.appendChild(el('span', 'pz-candle-tip-ln', '불은 종이 밑으로.'));
    tipEl.appendChild(el('span', 'pz-candle-tip-ln', '천천히, 멈추지 않고.'));
    const marksEl = el('div', 'pz-candle-marks');
    const markEls = lines.map(() => { const m = el('i', 'pz-candle-mark'); marksEl.appendChild(m); return m; });
    root.appendChild(cv);
    root.appendChild(tipEl);
    root.appendChild(marksEl);
    padRoot.appendChild(root);

    const g = cv.getContext('2d');
    const paperCv = doc.createElement('canvas');
    const inkCv = doc.createElement('canvas');
    const revealCv = doc.createElement('canvas');
    const charCv = doc.createElement('canvas');
    const maskCv = doc.createElement('canvas');
    maskCv.width = FW;
    maskCv.height = FH;
    const maskG = maskCv.getContext('2d');
    const maskData = maskG.createImageData(FW, FH);
    for (let i = 0; i < N; i++) {
      maskData.data[i * 4] = C.toast[0];
      maskData.data[i * 4 + 1] = C.toast[1];
      maskData.data[i * 4 + 2] = C.toast[2];
    }

    function sizeCanvas(c, w, h) {
      c.width = Math.max(1, Math.round(w * hs.dpr));
      c.height = Math.max(1, Math.round(h * hs.dpr));
      const cg = c.getContext('2d');
      cg.setTransform(hs.dpr, 0, 0, hs.dpr, 0, 0);
      return cg;
    }

    function sizeStage() {
      const SW = stage.clientWidth;
      const SH = stage.clientHeight;
      if (SW < 60 || SH < 60) return;
      let maxU = 1;
      for (const ln of lines) {
        let u = 0;
        for (const ch of chars(ln.text)) u += ch === ' ' ? 0.45 : 1;
        if (u > maxU) maxU = u;
      }
      const cell = clamp(Math.floor((SW - 32 - 30) / maxU), 11, 22);
      // 아래 44px쯤은 셸의 독백 줄이 덮는다. 그 위에만 줄을 놓는다.
      const rowH = clamp(Math.floor((SH - 38 - 58) / lines.length), 20, 46);
      rowsEl.style.setProperty('--pz-candle-cell', Math.min(cell, Math.floor(rowH * 0.82)) + 'px');
      rowsEl.style.setProperty('--pz-candle-rowh', rowH + 'px');
    }

    function buildPaper() {
      const pw = hs.paper.w;
      const ph = hs.paper.h;
      const pg = sizeCanvas(paperCv, pw, ph);
      pg.clearRect(0, 0, pw, ph);
      const r = rng(paperSeed);
      const outline = scrapOutline(pw, ph, r, { inset: 0.5, amp: 1.7, step: 12, bite: 0.05 });
      canvasSmoothPath(pg, outline);
      pg.fillStyle = rgba(C.paper, 1);
      pg.fill();
      pg.save();
      pg.clip();
      // 세월의 얼룩
      for (let i = 0; i < 22; i++) {
        const x = r() * pw;
        const y = r() * ph;
        const rad = 30 + r() * 80;
        const grd = pg.createRadialGradient(x, y, 0, x, y, rad);
        grd.addColorStop(0, rgba(C.brassDim, 0.03 + r() * 0.05));
        grd.addColorStop(1, rgba(C.brassDim, 0));
        pg.fillStyle = grd;
        pg.fillRect(x - rad, y - rad, rad * 2, rad * 2);
      }
      // 닥 섬유
      pg.lineCap = 'round';
      const fibres = Math.round((pw * ph) / 620);
      for (let i = 0; i < fibres; i++) {
        const x = r() * pw;
        const y = r() * ph;
        const a = r() * Math.PI;
        const len = 4 + r() * 18;
        pg.strokeStyle = i % 3 === 0 ? rgba(C.brassDim, 0.1 + r() * 0.12) : rgba(C.hanjiDim, 0.25 + r() * 0.3);
        pg.lineWidth = 0.4 + r() * 0.6;
        pg.beginPath();
        pg.moveTo(x, y);
        pg.quadraticCurveTo(x + Math.cos(a) * len * 0.5 + (r() - 0.5) * 5, y + Math.sin(a) * len * 0.5 + (r() - 0.5) * 5, x + Math.cos(a) * len, y + Math.sin(a) * len);
        pg.stroke();
      }
      // 접었던 자국: 가로 둘, 세로 하나
      const crease = (x0, y0, x1, y1) => {
        const steps = 14;
        pg.beginPath();
        for (let i = 0; i <= steps; i++) {
          const t = i / steps;
          const jx = y0 === y1 ? 0 : (r() - 0.5) * 1.1;
          const jy = y0 === y1 ? (r() - 0.5) * 1.1 : 0;
          const px = x0 + (x1 - x0) * t + jx;
          const py = y0 + (y1 - y0) * t + jy;
          if (i === 0) pg.moveTo(px, py); else pg.lineTo(px, py);
        }
        pg.strokeStyle = rgba(C.brassDim, 0.2);
        pg.lineWidth = 0.9;
        pg.stroke();
        const grd = y0 === y1 ? pg.createLinearGradient(0, y0, 0, y0 + 7) : pg.createLinearGradient(x0, 0, x0 + 7, 0);
        grd.addColorStop(0, rgba(C.ink, 0.07));
        grd.addColorStop(1, rgba(C.ink, 0));
        pg.fillStyle = grd;
        if (y0 === y1) pg.fillRect(0, y0, pw, 7); else pg.fillRect(x0, 0, 7, ph);
      };
      const fr = isObj(cfg.fragments) ? cfg.fragments : null;
      if (fr) {
        // 불탄 조각을 맞춘 뒷면: 접은 자국 대신 조각이 맞물린 찢긴 선(눌은 빛)
        const tear = (x0, y0, x1, y1) => {
          const steps = 18;
          pg.beginPath();
          for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            const jx = y0 === y1 ? 0 : (r() - 0.5) * 6;
            const jy = y0 === y1 ? (r() - 0.5) * 6 : 0;
            const px = x0 + (x1 - x0) * t + jx;
            const py = y0 + (y1 - y0) * t + jy;
            if (i === 0) pg.moveTo(px, py); else pg.lineTo(px, py);
          }
          pg.strokeStyle = rgba(C.char, 0.55);
          pg.lineWidth = 1.4;
          pg.stroke();
        };
        for (let c = 1; c < fr.cols; c++) tear(Math.round((pw * c) / fr.cols), 0, Math.round((pw * c) / fr.cols), ph);
        for (let rr = 1; rr < fr.rows; rr++) tear(0, Math.round((ph * rr) / fr.rows), pw, Math.round((ph * rr) / fr.rows));
      } else {
        crease(0, Math.round(ph * 0.338), pw, Math.round(ph * 0.338));
        crease(0, Math.round(ph * 0.672), pw, Math.round(ph * 0.672));
        crease(Math.round(pw * 0.5), 0, Math.round(pw * 0.5), ph);
      }
      // 가장자리의 때
      canvasSmoothPath(pg, outline);
      pg.lineJoin = 'round';
      pg.strokeStyle = rgba(C.brassDim, 0.07);
      pg.lineWidth = 26;
      pg.stroke();
      pg.strokeStyle = rgba(C.brassDim, 0.11);
      pg.lineWidth = 10;
      pg.stroke();
      pg.strokeStyle = rgba(C.brassDim, 0.3);
      pg.lineWidth = 2;
      pg.stroke();
      if (fr) { pg.strokeStyle = rgba(C.char, 0.45); pg.lineWidth = 6; pg.stroke(); }   // 그을린 가장자리
      // 겉에 먹으로 쓴 글
      const visible = Array.isArray(hc.visible) ? hc.visible.filter((t) => isStr(t) && t) : [];
      const spots = visible.length ? pickVisibleSpots(lines.map((l) => l.ny), visible.length) : null;
      if (spots) {
        const vfs = Math.max(11, Math.round(hs.fs * 0.8));
        pg.textAlign = 'center';
        pg.textBaseline = 'middle';
        pg.fillStyle = rgba(C.ink, 0.8);
        visible.forEach((t, i) => {
          let size = vfs;
          pg.font = '500 ' + size + 'px ' + fontSerif;
          const wide = pg.measureText(t).width;
          if (wide > pw - 28) { size = Math.max(9, Math.floor(size * (pw - 28) / wide)); pg.font = '500 ' + size + 'px ' + fontSerif; }
          pg.fillText(t, pw / 2, spots[i] * ph);
        });
      }
      pg.restore();
    }

    function layoutLines() {
      const pw = hs.paper.w;
      const ph = hs.paper.h;
      let maxU = 1;
      let minGap = 1;
      lines.forEach((ln, i) => {
        let u = 0;
        for (const ch of chars(ln.text)) u += ch === ' ' ? SPACE_ADV : GLYPH_ADV;
        ln.units = u;
        if (u > maxU) maxU = u;
        if (i > 0) minGap = Math.min(minGap, ln.ny - lines[i - 1].ny);
      });
      let fs = clamp(Math.floor((pw - 30) / maxU), 12, 21);
      fs = Math.max(11, Math.min(fs, Math.floor(minGap * ph * 0.6)));
      hs.fs = fs;
      const squeeze = Math.min(1, (pw - 22) / (maxU * fs));
      const cw = pw / FW;
      const chh = ph / FH;
      lines.forEach((ln) => {
        const r = rng(hashStr('pz-candle/line/' + ln.id));
        const width = ln.units * fs * squeeze;
        const cx = clamp(ln.nx * pw, width / 2 + 11, pw - width / 2 - 11);
        const cy = ln.ny * ph;
        const slope = (r() - 0.5) * 0.02;                  // 손글씨는 조금 기운다
        let x = cx - width / 2;
        let gi = 0;
        ln.total = 0;
        for (const ch of chars(ln.text)) {
          if (ch === ' ') { x += SPACE_ADV * fs * squeeze; continue; }
          const adv = GLYPH_ADV * fs * squeeze;
          const gl = ln.glyphs[gi++];
          gl.x = x + adv / 2;
          gl.y = cy + (gl.x - cx) * slope;
          gl.dy = (r() - 0.5) * 2;
          gl.rot = (r() - 0.5) * 0.07;
          gl.a = 0.84 + r() * 0.16;
          const half = fs * 0.4;
          const c0 = clamp(Math.floor((gl.x - half) / cw), 0, FW - 1);
          const c1 = clamp(Math.floor((gl.x + half) / cw), 0, FW - 1);
          const r0 = clamp(Math.floor((gl.y - half) / chh), 0, FH - 1);
          const r1c = clamp(Math.floor((gl.y + half) / chh), 0, FH - 1);
          gl.cells = [];
          for (let yy = r0; yy <= r1c; yy++) for (let xx = c0; xx <= c1; xx++) gl.cells.push(yy * FW + xx);
          ln.total += gl.cells.length;
          x += adv;
        }
      });
    }

    function buildInk() {
      const pw = hs.paper.w;
      const ph = hs.paper.h;
      const ig = sizeCanvas(inkCv, pw, ph);
      ig.clearRect(0, 0, pw, ph);
      ig.textAlign = 'center';
      ig.textBaseline = 'middle';
      ig.font = '600 ' + hs.fs + 'px ' + fontSerif;
      ig.fillStyle = rgba(C.scorchInk, 1);
      ig.shadowColor = rgba(C.toast, 0.75);
      ig.shadowBlur = hs.fs * 0.2 * hs.dpr;
      for (const ln of lines) {
        for (const gl of ln.glyphs) {
          ig.save();
          ig.translate(gl.x, gl.y + gl.dy);
          ig.rotate(gl.rot);
          ig.globalAlpha = gl.a;
          ig.fillText(gl.ch, 0, 0);
          ig.restore();
        }
      }
      sizeCanvas(revealCv, pw, ph);
    }

    function buildChar() {
      const pw = hs.paper.w;
      const ph = hs.paper.h;
      const cg = sizeCanvas(charCv, pw, ph);
      cg.clearRect(0, 0, pw, ph);
      for (const m of marks) {
        const r = rng(m.seed);
        const x = m.nx * pw;
        const y = m.ny * ph;
        let grd = cg.createRadialGradient(x, y, 2, x, y, 26);
        grd.addColorStop(0, rgba(C.toast, 0.5));
        grd.addColorStop(1, rgba(C.toast, 0));
        cg.fillStyle = grd;
        cg.fillRect(x - 28, y - 28, 56, 56);
        const blobs = 5 + Math.floor(r() * 3);
        for (let i = 0; i < blobs; i++) {
          const bx = x + (r() - 0.5) * 13;
          const by = y + (r() - 0.5) * 10;
          const rad = 5 + r() * 7;
          grd = cg.createRadialGradient(bx, by, 0, bx, by, rad);
          grd.addColorStop(0, rgba(C.char, 0.6));
          grd.addColorStop(0.6, rgba(C.char, 0.34));
          grd.addColorStop(1, rgba(C.char, 0));
          cg.fillStyle = grd;
          cg.fillRect(bx - rad, by - rad, rad * 2, rad * 2);
        }
      }
    }

    function updateMask() {
      const d = maskData.data;
      for (let i = 0, j = 3; i < N; i++, j += 4) {
        const v = rev[i];
        if (v <= 0.1) d[j] = 0;
        else if (v >= 0.7) d[j] = 255;
        else { const t = (v - 0.1) / 0.6; d[j] = Math.round(t * t * (3 - 2 * t) * 255); }
      }
      maskG.putImageData(maskData, 0, 0);
      const rg = revealCv.getContext('2d');
      rg.setTransform(1, 0, 0, 1, 0, 0);
      rg.globalCompositeOperation = 'source-over';
      rg.clearRect(0, 0, revealCv.width, revealCv.height);
      rg.drawImage(inkCv, 0, 0);
      rg.globalCompositeOperation = 'destination-in';
      rg.imageSmoothingEnabled = true;
      rg.drawImage(maskCv, 0, 0, revealCv.width, revealCv.height);
      rg.globalCompositeOperation = 'source-over';
      maskDirty = false;
    }

    function layout() {
      const W = pad.clientWidth;
      const H = pad.clientHeight;
      sizeStage();
      if (W < 60 || H < 60) return;
      hs.W = W;
      hs.H = H;
      hs.dpr = clamp(win.devicePixelRatio || 1, 1, 2);
      const strip = 60;
      const pw = W - 20;
      const avail = H - 8 - strip;
      const ph = Math.max(100, Math.min(avail, Math.round(pw * 1.14)));
      hs.paper.x = 10;
      hs.paper.y = 8 + Math.max(0, Math.round((avail - ph) / 2));
      hs.paper.w = pw;
      hs.paper.h = ph;
      hs.rest.x = Math.round(W / 2);
      hs.rest.y = H - 29;
      cv.width = Math.round(W * hs.dpr);
      cv.height = Math.round(H * hs.dpr);
      layoutLines();
      buildPaper();
      buildInk();
      buildChar();
      if (!hs.ok) { flame.x = hs.rest.x; flame.y = hs.rest.y - 10; }
      hs.ok = true;
      ptr.rect = null;
      maskDirty = true;
      drawNow();
      kick();
    }

    // ── 한 박자 ──
    function applyHeat(dt) {
      const p = hs.paper;
      const sigma = clamp(p.w * HEAT_R, HEAT_R_MIN, HEAT_R_MAX) * (1 + DWELL_SPREAD * clamp(dwell / DWELL_FULL, 0, 1));
      const cw = p.w / FW;
      const chh = p.h / FH;
      const fx = flame.x - p.x;
      const fy = flame.y - p.y;
      const reach = sigma * 2.7;
      if (fx < -reach || fx > p.w + reach || fy < -reach || fy > p.h + reach) return;
      const c0 = clamp(Math.floor((fx - reach) / cw), 0, FW - 1);
      const c1 = clamp(Math.floor((fx + reach) / cw), 0, FW - 1);
      const r0 = clamp(Math.floor((fy - reach) / chh), 0, FH - 1);
      const r1c = clamp(Math.floor((fy + reach) / chh), 0, FH - 1);
      const inv = 1 / (2 * sigma * sigma);
      let hottest = -1;
      let hot = 0;
      for (let y = r0; y <= r1c; y++) {
        const dy = (y + 0.5) * chh - fy;
        for (let x = c0; x <= c1; x++) {
          const dx = (x + 0.5) * cw - fx;
          const k = Math.exp(-(dx * dx + dy * dy) * inv);
          if (k < 0.02) continue;
          const i = y * FW + x;
          const v = rev[i] + HEAT_RATE * k * sens[i] * dt;
          rev[i] = v > 1.2 ? 1.2 : v;
          const tv = temp[i] + k * dt;
          temp[i] = tv;
          if (tv > hot) { hot = tv; hottest = i; }
        }
      }
      fieldDirty = true;
      if (scorchOn && hot > SCORCH_AT) scorch(hottest);
    }

    // 불꽃이 아직 떠오르지 않은 글씨에 얼마나 가까운가(0~1). 글씨가 열을 받는 거리에 들면 1
    function closeness() {
      const fx = flame.x - hs.paper.x;
      const fy = flame.y - hs.paper.y;
      const touch = clamp(hs.paper.w * HEAT_R, HEAT_R_MIN, HEAT_R_MAX);
      let best = Infinity;
      for (const ln of lines) {
        if (ln.read) continue;
        for (const gl of ln.glyphs) if (!gl.on) best = Math.min(best, Math.hypot(gl.x - fx, gl.y - fy));
      }
      return clamp((touch * 5 - best) / (touch * 4), 0, 1);
    }

    function scorch(cell) {
      const p = hs.paper;
      const nx = clamp((flame.x - p.x) / p.w, 0.03, 0.97);
      const ny = clamp((flame.y - p.y) / p.h, 0.03, 0.97);
      if (marks.length < SCORCH_MAX) {
        marks.push({ nx: cell >= 0 ? nx : 0.5, ny: cell >= 0 ? ny : 0.5, seed: hashStr('pz-candle/mark/' + marks.length) ^ paperSeed });
        buildChar();
      }
      temp.fill(0);
      dwell = 0;
      blockUntil = clock + SCORCH_BLOCK;
      sfx('flame');
      buzz('warning');
      say(LINES.scorch[scorchTurn % LINES.scorch.length]);
      scorchTurn += 1;
    }

    function cool(dt) {
      const decay = Math.exp(-dt / TEMP_TAU);
      const drop = COOL * dt;
      let moving = false;
      for (let i = 0; i < N; i++) {
        const tv = temp[i];
        if (tv > 0) { temp[i] = tv < 0.002 ? 0 : tv * decay; if (tv > 0.02) moving = true; }
        const v = rev[i];
        if (v > 0 && v < VIS) { rev[i] = v > drop ? v - drop : 0; moving = true; fieldDirty = true; }
      }
      return moving;
    }

    function develop(dt) {
      // 다 읽은 뒤: 남은 획까지 마저 올라온다.
      const add = (fast ? 40 : 2.4) * dt;
      for (const ln of lines) {
        for (const gl of ln.glyphs) {
          for (const i of gl.cells) {
            if (rev[i] < 1) rev[i] = Math.min(1, rev[i] + add);
            const up = i - FW;
            const dn = i + FW;
            if (up >= 0 && rev[up] < 0.8) rev[up] = Math.min(0.8, rev[up] + add);
            if (dn < N && rev[dn] < 0.8) rev[dn] = Math.min(0.8, rev[dn] + add);
          }
        }
      }
      fieldDirty = true;
    }

    function markRead(ln) {
      if (ln.read) return;
      ln.read = true;
      readCount += 1;
      ln.rowEl.classList.add('is-read');
      ln.glyphs.forEach((gl, k) => {
        if (gl.on) return;
        gl.on = true;
        gl.cellEl.style.transitionDelay = (reduced || fast ? 0 : k * 28) + 'ms';
        gl.cellEl.classList.add('is-on');
      });
      markEls[ln.order].classList.add('is-on');
      countEl.textContent = '판독 ' + readCount + ' / ' + lines.length;
      sfx('paper');
      buzz('light');
    }

    function checkLines() {
      if (finishing) return;
      let emerged = false;
      for (const ln of lines) {
        if (ln.read) continue;
        let vis = 0;
        for (const gl of ln.glyphs) {
          let onCells = 0;
          for (const i of gl.cells) if (rev[i] >= VIS) onCells += 1;
          vis += onCells;
          if (!gl.on && onCells >= gl.cells.length * 0.6) {
            gl.on = true;
            gl.cellEl.classList.add('is-on');
            emerged = true;
          }
        }
        ln.frac = ln.total ? vis / ln.total : 0;
        if (ln.frac >= threshold - EPS) markRead(ln);
      }
      if (emerged) {
        if (!firstSaid) { firstSaid = true; if (!fast) say(LINES.heatFirst); }
        if (clock - lastTick > 0.09) { lastTick = clock; buzz('tick'); }
      }
      const attempt = lines.filter((l) => l.read).map((l) => l.id);
      if (checkHeat(hc, attempt)) allRead();
    }

    function allRead() {
      if (finishing) return;
      finishing = true;
      release();
      root.classList.add('is-done');
      rowsEl.classList.add('is-done');
      sfx('chime');
      buzz('success');
      if (!fast) say(LINES.heatDone);
      kick();
      later(() => {
        finished = true;
        rev.fill(1);
        fieldDirty = true;
        maskDirty = true;
        drawNow();
        finish();
      }, dur(700));
    }

    function step(dt) {
      clock += dt;
      // 불꽃 자리: 들고 있으면 손가락 위, 놓으면 촛대로 돌아간다.
      const tx = ptr.down ? ptr.x : hs.rest.x;
      const ty = ptr.down ? ptr.y - FLAME_LIFT : hs.rest.y - 10;
      const ease = reduced ? 1 : 1 - Math.exp(-dt * (ptr.down ? 26 : 12));
      flame.x += (tx - flame.x) * ease;
      flame.y += (ty - flame.y) * ease;
      flame.lit += ((ptr.down ? 1 : 0) - flame.lit) * (reduced ? 1 : 1 - Math.exp(-dt * 10));
      const travelling = Math.hypot(tx - flame.x, ty - flame.y) > 0.6 || Math.abs((ptr.down ? 1 : 0) - flame.lit) > 0.02;
      const blocked = clock < blockUntil;
      // 손가락이 한자리(반경 7px)에 머무는 동안 dwell 이 쌓이고, 움직이면 빠르게 풀린다
      if (ptr.down && !blocked && Math.hypot(tx - anchor.x, ty - anchor.y) < 7) dwell += dt;
      else { anchor.x = tx; anchor.y = ty; dwell = Math.max(0, dwell - dt * 4); }
      if (ptr.down && !blocked && !finishing && Math.hypot(tx - flame.x, ty - flame.y) < 26) applyHeat(dt);
      near(ptr.down && !blocked && !finishing ? closeness() : 0);
      if (finishing && !finished) develop(dt);
      const coolingOn = cool(dt);
      if (fieldDirty) {
        fieldDirty = false;
        maskDirty = true;
        checkLines();
      }
      settling = travelling || coolingOn || blocked || (finishing && !finished);
    }

    // ── 그리기 ──
    function drawFlame(x, y, s, fl, fl2, alpha) {
      const hgt = 25 * s * (1 + 0.08 * fl);
      const wid = 7.6 * s * (1 - 0.05 * fl);
      const sway = 1.8 * s * fl2;
      g.globalAlpha = alpha;
      const grd = g.createLinearGradient(x, y + 2, x, y - hgt);
      grd.addColorStop(0, rgba(C.vermilionBright, 0.9));
      grd.addColorStop(0.3, rgba(C.brass, 0.96));
      grd.addColorStop(1, rgba(C.hanji, 0.92));
      g.fillStyle = grd;
      g.beginPath();
      g.moveTo(x, y + 2 * s);
      g.bezierCurveTo(x - wid * 1.3, y - hgt * 0.08, x - wid * 0.85, y - hgt * 0.55, x + sway, y - hgt);
      g.bezierCurveTo(x + wid * 0.85, y - hgt * 0.55, x + wid * 1.3, y - hgt * 0.08, x, y + 2 * s);
      g.fill();
      g.fillStyle = rgba(C.hanji, 0.95);
      g.beginPath();
      g.moveTo(x, y);
      g.bezierCurveTo(x - wid * 0.6, y - hgt * 0.1, x - wid * 0.4, y - hgt * 0.4, x + sway * 0.5, y - hgt * 0.62);
      g.bezierCurveTo(x + wid * 0.4, y - hgt * 0.4, x + wid * 0.6, y - hgt * 0.1, x, y);
      g.fill();
      g.strokeStyle = rgba(C.ink, 0.85);
      g.lineWidth = 1.3 * s;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(x, y + 4 * s);
      g.lineTo(x + sway * 0.15, y - 2 * s);
      g.stroke();
      g.globalAlpha = 1;
    }

    function drawCandleStub(x, y, tall, alpha) {
      // (x, y) = 초의 윗면 가운데
      g.globalAlpha = alpha;
      g.fillStyle = rgba(C.hanjiDim, 1);
      g.fillRect(x - 4.5, y, 9, tall);
      g.fillStyle = rgba(C.hanji, 1);
      g.beginPath();
      g.ellipse(x, y, 4.5, 1.7, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = rgba(C.ink, 0.16);
      g.fillRect(x + 1.5, y, 3, tall);
      g.globalAlpha = 1;
    }

    function draw(ts) {
      if (!hs.ok) return;
      if (maskDirty) updateMask();
      const t = ts / 1000;
      const fl = reduced ? 0 : Math.sin(t * 11.3) * 0.5 + Math.sin(t * 17.7 + 1.3) * 0.3 + Math.sin(t * 29.1 + 0.7) * 0.2;
      const fl2 = reduced ? 0 : Math.sin(t * 6.1 + 0.4) * 0.6 + Math.sin(t * 13.9) * 0.4;
      const W = hs.W;
      const H = hs.H;
      const p = hs.paper;
      const blocked = clock < blockUntil;
      const back = blocked ? clamp((blockUntil - clock) / SCORCH_BLOCK, 0, 1) : 0;    // 물러난 정도
      const fxp = flame.x;
      const fyp = flame.y + back * 8;
      const power = (finishing ? 0.8 : 1) * (1 - back * 0.45);

      g.setTransform(hs.dpr, 0, 0, hs.dpr, 0, 0);
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = 1;
      g.clearRect(0, 0, W, H);

      // 종이, 그리고 종이 위에만 얹히는 것들
      g.drawImage(paperCv, p.x, p.y, p.w, p.h);
      g.globalCompositeOperation = 'source-atop';
      g.globalAlpha = 0.24;
      g.drawImage(maskCv, p.x, p.y, p.w, p.h);
      g.globalAlpha = 1;
      if (marks.length) g.drawImage(charCv, p.x, p.y, p.w, p.h);
      g.drawImage(revealCv, p.x, p.y, p.w, p.h);
      // 방은 어둡다. 불꽃 둘레만 밝다.
      const R = (finishing ? 230 : 165) + 7 * fl;
      const dark = finishing ? 0.3 : 0.5;
      let grd = g.createRadialGradient(fxp, fyp, 8, fxp, fyp, R);
      grd.addColorStop(0, rgba(C.ink, 0));
      grd.addColorStop(0.32, rgba(C.ink, dark * 0.2));
      grd.addColorStop(1, rgba(C.ink, dark));
      g.fillStyle = grd;
      g.fillRect(p.x, p.y, p.w, p.h);
      grd = g.createRadialGradient(fxp, fyp, 0, fxp, fyp, 74 + 4 * fl);
      grd.addColorStop(0, rgba(C.brass, 0.26 * power));
      grd.addColorStop(1, rgba(C.brass, 0));
      g.fillStyle = grd;
      g.fillRect(fxp - 80, fyp - 80, 160, 160);
      g.globalCompositeOperation = 'source-over';

      // 촛대
      const rx = hs.rest.x;
      const dishY = H - 13;
      g.strokeStyle = rgba(C.brass, 0.9);
      g.lineWidth = 1;
      g.beginPath();
      g.ellipse(rx, dishY, 20, 3.8, 0, 0, Math.PI * 2);
      g.stroke();
      g.strokeStyle = rgba(C.brassDim, 0.9);
      g.beginPath();
      g.moveTo(rx - 8, dishY + 6.5);
      g.lineTo(rx + 8, dishY + 6.5);
      g.moveTo(rx, dishY + 3.8);
      g.lineTo(rx, dishY + 6.5);
      g.stroke();
      const home = 1 - flame.lit;
      if (home > 0.02) drawCandleStub(rx, hs.rest.y + 2, dishY - hs.rest.y - 3, home);

      // 불빛과 불꽃
      g.globalCompositeOperation = 'lighter';
      grd = g.createRadialGradient(fxp, fyp, 0, fxp, fyp, 46 + 3 * fl);
      grd.addColorStop(0, rgba(C.brass, 0.3 * power));
      grd.addColorStop(0.5, rgba(C.brass, 0.1 * power));
      grd.addColorStop(1, rgba(C.brass, 0));
      g.fillStyle = grd;
      g.fillRect(fxp - 52, fyp - 52, 104, 104);
      g.globalCompositeOperation = 'source-over';
      if (flame.lit > 0.02) drawCandleStub(fxp, fyp + 12, 11, 0.5 * flame.lit);
      drawFlame(fxp, fyp + 10, 1 - back * 0.35, fl, fl2, 0.96 - back * 0.3);
    }

    function drawNow() { draw(win.performance && win.performance.now ? win.performance.now() : Date.now()); }

    function frame(ts) {
      rafId = 0;
      if (dead || heat !== api || !hs.ok) return;
      const dt = lastTs ? clamp((ts - lastTs) / 1000, 0.001, 0.05) : 0.016;
      lastTs = ts;
      step(dt);
      frameNo += 1;
      const busy = ptr.down || settling || maskDirty;
      if (busy || (frameNo & 1) === 0) draw(ts);       // 가만히 있을 때는 한 박자 걸러 그린다
      if (doc.hidden) return;
      if (!reduced || busy) rafId = win.requestAnimationFrame(frame);
    }
    function kick() {
      if (rafId || dead || heat !== api || !hs.ok || doc.hidden) return;
      lastTs = 0;
      rafId = win.requestAnimationFrame(frame);
    }

    // ── 손가락 ──
    function locate(e) {
      if (!ptr.rect) {
        ptr.rect = root.getBoundingClientRect();
        ptr.scale = ptr.rect.width && hs.W ? ptr.rect.width / hs.W : 1;
      }
      ptr.x = (e.clientX - ptr.rect.left) / ptr.scale;
      ptr.y = (e.clientY - ptr.rect.top) / ptr.scale;
    }
    function release() {
      if (!ptr.down) return;
      try { root.releasePointerCapture(ptr.id); } catch (e) { /* 이미 풀렸다 */ }
      ptr.down = false;
      ptr.id = -1;
      root.classList.remove('is-held');
    }
    on(root, 'pointerdown', (e) => {
      if (finishing || ptr.down || !hs.ok) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      ptr.rect = null;
      locate(e);
      ptr.down = true;
      ptr.id = e.pointerId;
      try { root.setPointerCapture(e.pointerId); } catch (err) { /* 캡처가 없어도 된다 */ }
      root.classList.add('is-held');
      buzz('tick');
      kick();
    });
    on(root, 'pointermove', (e) => {
      if (!ptr.down || e.pointerId !== ptr.id) return;
      locate(e);
    });
    const onUp = (e) => { if (ptr.down && e.pointerId === ptr.id) { release(); kick(); } };
    on(root, 'pointerup', onUp);
    on(root, 'pointercancel', onUp);
    on(root, 'lostpointercapture', onUp);
    on(root, 'contextmenu', (e) => e.preventDefault());
    on(doc, 'visibilitychange', () => {
      if (doc.hidden) {
        if (rafId) { win.cancelAnimationFrame(rafId); rafId = 0; }
        release();
      } else kick();
    });

    const api = {
      layout,
      flood() {
        if (finishing) return;
        rev.fill(1);
        fieldDirty = false;
        maskDirty = true;
        checkLines();
        if (hs.ok) drawNow();
      },
      stop() {
        if (rafId) { win.cancelAnimationFrame(rafId); rafId = 0; }
        [cv, paperCv, inkCv, revealCv, charCv, maskCv].forEach((c) => { c.width = 1; c.height = 1; });
      },
    };
    heat = api;
    guide('손가락을 종이에 대고 불을 천천히 옮긴다');
    countEl.textContent = '판독 0 / ' + lines.length;
    layout();
    later(() => { root.classList.add('is-in'); rowsEl.classList.remove('is-enter'); }, 20);
    if (afterFragments && !fast) say(LINES.heatStart);
    if (auto) later(() => { if (heat === api) api.flood(); }, 0);
  }

  // ── 크기 변화 ──
  let lastSize = '';
  function onResize() {
    if (dead) return;
    const key = pad.clientWidth + 'x' + pad.clientHeight + '/' + stage.clientWidth + 'x' + stage.clientHeight;
    if (key === lastSize) return;
    lastSize = key;
    if (frag) frag.layout();
    if (heat) heat.layout();
  }
  let ro = null;
  if (typeof win.ResizeObserver === 'function') {
    ro = new win.ResizeObserver(onResize);
    ro.observe(pad);
    ro.observe(stage);
  }
  on(win, 'resize', onResize);
  on(win, 'orientationchange', onResize);

  lastSize = pad.clientWidth + 'x' + pad.clientHeight + '/' + stage.clientWidth + 'x' + stage.clientHeight;
  if (phases.length) nextPhase();

  return {
    destroy() {
      if (dead) return;
      dead = true;
      timers.forEach((id) => win.clearTimeout(id));
      timers.clear();
      if (ro) { ro.disconnect(); ro = null; }
      if (heat) heat.stop();
      offs.forEach((off) => off());
      offs.length = 0;
      if (stageRoot.parentNode) stageRoot.parentNode.removeChild(stageRoot);
      if (padRoot.parentNode) padRoot.parentNode.removeChild(padRoot);
      frag = null;
      heat = null;
    },
    debugSolve() {
      if (dead || solvedOnce || auto) return;
      auto = true;
      fast = true;
      if (phase === 'fragments' && frag && !frag.isDone()) frag.solveNow();
      else if (phase === 'heat' && heat) heat.flood();
    },
  };
}
