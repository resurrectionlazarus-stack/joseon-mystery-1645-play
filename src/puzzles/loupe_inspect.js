// 루페 검시 — loupe_inspect.js  (docs/CONTRACT.md §6.2 · §7.5)
// 아래 pad에서 손가락을 움직이면 위 stage의 황동 루페에 확대 상이 뜬다. 손가락은 상을 가리지 않는다.
// 숨은 흔적(glyph)은 루페 층에만 그린다. pad의 전체 그림에는 보이지 않는다.
// 다른 모듈을 가져오지 않는다. DOM은 mount() 안에서만 만진다(Node에서 불러와도 안전하다).

export const TYPE = 'loupe';

const GLYPHS = ['double_ring', 'crystal', 'blood', 'scratch', 'shard', 'fiber', 'fingerprint', 'stain', 'crack',
  'powder', 'thread', 'ink', 'nailmark', 'tarnish', 'wax_drop', 'dust', 'wormhole', 'rust'];

const XY_MIN = 0.12;
const XY_MAX = 0.88;
const R_MIN = 0.06;
const R_MAX = 0.10;
const GAP = 0.04;            // target·decoy 중심 사이에 반지름의 합 말고도 더 벌려야 하는 거리
const EPS = 1e-9;
const ASSET_ID_RE = /^(bg|cg|char|obj|doc)_[a-z0-9]+(_[a-z0-9]+)*$/;

const FOV = 0.26;            // 렌즈 지름에 담기는 표면 폭의 비율 (조작판의 그림보다 약 3.2배 크게 보인다)
const RIM = 0.045;           // 렌즈 지름에 대한 황동 테의 폭
const DWELL_S = 0.7;         // 이만큼 머물면 찾은 것으로 본다
const HOLD_MS = 600;         // 다 찾은 뒤 solved()까지의 숨 고르기
const NEAR = 2.2;            // 반지름의 이 배수 안에 들어오면 테가 떤다
const GLIDE_S = 0.07;        // 렌즈가 손가락을 따라가는 시간 상수
const TALLY_W = 88;          // stage 오른쪽 '찾은 흔적' 기둥의 폭(px)

const SEEK_MAX = 12;          // target.seek: 찾기 전 목표 칩 글자(찾으면 label 로 바뀐다)
const TONE_MIN = 0.8;        // surface.brightness · contrast: 조작판 그림의 밝기 · 대비 배율
const TONE_MAX = 1.6;
const GOALS_H = 34;          // 목표 칩 줄의 높이(px)

const TEXT_HINT = '천천히 훑는다';
const TEXT_DONE = '다 보았다';

// ─────────────────────────────────────────────────────────────────────────────────────────────
// 순수 도우미
// ─────────────────────────────────────────────────────────────────────────────────────────────

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isText = (v) => typeof v === 'string' && v.trim().length > 0;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const show = (v) => { try { return JSON.stringify(v); } catch (e) { return String(v); } };
const hasMarkup = (s) => s.indexOf('[[') >= 0 || /<\/?[A-Za-z]/.test(s);

// ─────────────────────────────────────────────────────────────────────────────────────────────
// 검증 (순수 함수)
// ─────────────────────────────────────────────────────────────────────────────────────────────

export function validateConfig(config) {
  if (!isObj(config)) return ['loupe: 퍼즐 설정이 객체가 아니다.'];
  const errs = [];
  if (config.type !== TYPE) errs.push("type: 'loupe'여야 한다(지금 값 " + show(config.type) + ').');

  const sf = config.surface;
  if (!isObj(sf)) {
    errs.push('surface: { asset, label } 객체가 있어야 한다.');
  } else {
    if (!isText(sf.asset)) errs.push('surface.asset: 비어 있지 않은 에셋 ID 문자열이어야 한다.');
    else if (!ASSET_ID_RE.test(sf.asset)) errs.push('surface.asset: 에셋 ID 규칙(bg_·cg_·char_·obj_·doc_ + 소문자 slug)에 맞지 않는다 → ' + show(sf.asset));
    if (!isText(sf.label)) errs.push('surface.label: 비어 있지 않은 문자열이어야 한다.');
    else if (hasMarkup(sf.label)) errs.push('surface.label: 풀이 마크업이나 HTML을 쓸 수 없다.');
    ['brightness', 'contrast'].forEach((k) => {
      if (sf[k] === undefined) return;
      if (!isNum(sf[k]) || sf[k] < TONE_MIN - EPS || sf[k] > TONE_MAX + EPS) errs.push('surface.' + k + ': ' + TONE_MIN + '~' + TONE_MAX + ' 사이의 숫자여야 한다.');
    });
    if (sf.soft !== undefined && typeof sf.soft !== 'boolean') errs.push('surface.soft: true/false 여야 한다.');
  }

  const seen = new Map();   // id → 처음 나온 자리
  const placed = [];        // 좌표가 온전한 항목만 (거리 검사용)
  const targetIds = [];

  const checkItem = (it, path, isTarget) => {
    if (!isObj(it)) { errs.push(path + ': 객체여야 한다.'); return; }
    if (!isText(it.id)) {
      errs.push(path + '.id: 비어 있지 않은 문자열이어야 한다.');
    } else {
      if (seen.has(it.id)) errs.push(path + '.id: ' + show(it.id) + '가 ' + seen.get(it.id) + '와 겹친다(target·decoy 전체에서 유일해야 한다).');
      else seen.set(it.id, path);
      if (isTarget) targetIds.push(it.id);
    }
    let okXY = true;
    ['x', 'y'].forEach((k) => {
      if (!isNum(it[k])) { errs.push(path + '.' + k + ': 숫자여야 한다.'); okXY = false; }
      else if (it[k] < XY_MIN - EPS || it[k] > XY_MAX + EPS) { errs.push(path + '.' + k + '=' + it[k] + ': ' + XY_MIN + '~' + XY_MAX + ' 안이어야 한다.'); }
    });
    let okR = true;
    if (!isNum(it.r)) { errs.push(path + '.r: 숫자여야 한다.'); okR = false; }
    else if (it.r < R_MIN - EPS || it.r > R_MAX + EPS) errs.push(path + '.r=' + it.r + ': ' + R_MIN + '~' + R_MAX.toFixed(2) + ' 안이어야 한다.');
    if (!isText(it.glyph)) errs.push(path + '.glyph: glyph 이름이 있어야 한다.');
    else if (GLYPHS.indexOf(it.glyph) < 0) errs.push(path + '.glyph: 모르는 glyph ' + show(it.glyph) + ' (허용: ' + GLYPHS.join(', ') + ').');
    if (isTarget || it.label !== undefined) {
      if (!isText(it.label)) errs.push(path + '.label: 비어 있지 않은 문자열이어야 한다.');
      else if (hasMarkup(it.label)) errs.push(path + '.label: 풀이 마크업이나 HTML을 쓸 수 없다.');
    }
    if (it.seek !== undefined) {
      if (!isTarget) errs.push(path + '.seek: target 에만 쓴다.');
      else if (!isText(it.seek)) errs.push(path + '.seek: 비어 있지 않은 문자열이어야 한다.');
      else if (hasMarkup(it.seek)) errs.push(path + '.seek: 풀이 마크업이나 HTML을 쓸 수 없다.');
      else if (Array.from(it.seek.trim()).length > SEEK_MAX) errs.push(path + '.seek: ' + SEEK_MAX + '자 이하여야 한다.');
    }
    if (it.glint !== undefined && (!isTarget || typeof it.glint !== 'boolean')) errs.push(path + '.glint: target 에만, true/false 로 쓴다.');
    if (it.rot !== undefined && (!isNum(it.rot) || it.rot < 0 || it.rot >= 360)) errs.push(path + '.rot: 0 이상 360 미만의 각도(도)여야 한다.');
    if (!isText(it.note)) errs.push(path + '.note: 비어 있지 않은 문자열이어야 한다.');
    else if (hasMarkup(it.note)) errs.push(path + '.note: 풀이 마크업이나 HTML을 쓸 수 없다.');
    if (okXY && okR) placed.push({ path, x: it.x, y: it.y, r: it.r });
  };

  const targets = config.targets;
  if (!Array.isArray(targets)) {
    errs.push('targets: 배열이어야 한다(2~5개).');
  } else {
    if (targets.length < 2 || targets.length > 5) errs.push('targets: 2~5개여야 한다(지금 ' + targets.length + '개).');
    targets.forEach((t, i) => checkItem(t, 'targets[' + i + ']', true));
  }

  const decoys = config.decoys;
  if (decoys !== undefined) {
    if (!Array.isArray(decoys)) {
      errs.push('decoys: 배열이어야 한다(0~3개).');
    } else {
      if (decoys.length > 3) errs.push('decoys: 0~3개여야 한다(지금 ' + decoys.length + '개).');
      decoys.forEach((d, i) => checkItem(d, 'decoys[' + i + ']', false));
    }
  }

  for (let i = 0; i < placed.length; i += 1) {
    for (let j = i + 1; j < placed.length; j += 1) {
      const a = placed[i];
      const b = placed[j];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const need = a.r + b.r + GAP;
      if (!(dist > need + EPS)) {
        errs.push(a.path + ' ↔ ' + b.path + ': 중심 거리 ' + dist.toFixed(3) + '이(가) 두 반지름의 합 + ' + GAP + ' = ' + need.toFixed(3) + '보다 커야 한다.');
      }
    }
  }

  const sol = config.solution;
  if (!isObj(sol) || !Array.isArray(sol.found)) {
    errs.push('solution.found: 모든 target id를 담은 배열이어야 한다.');
  } else {
    const found = sol.found;
    const uniq = new Set();
    found.forEach((id, i) => {
      if (typeof id !== 'string') { errs.push('solution.found[' + i + ']: 문자열 id여야 한다.'); return; }
      if (uniq.has(id)) errs.push('solution.found: ' + show(id) + '가 두 번 들어 있다.');
      uniq.add(id);
      if (targetIds.indexOf(id) < 0) errs.push('solution.found: ' + show(id) + '는 target의 id가 아니다.');
    });
    targetIds.forEach((id) => {
      if (!uniq.has(id)) errs.push('solution.found: target ' + show(id) + '가 빠져 있다.');
    });
  }

  return errs;
}

// attempt.found 가 모든 target id와 정확히 같은 집합일 때만 참(순서 무관).
export function checkSolution(config, attempt = config ? config.solution : undefined) {
  if (!isObj(config) || !Array.isArray(config.targets) || config.targets.length === 0) return false;
  const ids = [];
  for (let i = 0; i < config.targets.length; i += 1) {
    const t = config.targets[i];
    if (!isObj(t) || !isText(t.id) || ids.indexOf(t.id) >= 0) return false;
    ids.push(t.id);
  }
  if (!isObj(attempt) || !Array.isArray(attempt.found)) return false;
  const found = attempt.found;
  if (found.length !== ids.length) return false;
  const set = new Set(found);
  if (set.size !== found.length) return false;
  return ids.every((id) => set.has(id));
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// 그림 도우미 (문자열만 만든다. 색은 CSS 클래스가 정한다: pz-loupe-f-* 채움, pz-loupe-s-* 선)
//   k 먹 · k3 옅은 먹 · h 한지 · hd 바랜 한지 · v 주홍 · vb 밝은 주홍 · b 황동 · bd 어두운 황동 · t 청록 · tl 밝은 청록
// ─────────────────────────────────────────────────────────────────────────────────────────────

function rng(seed) {
  let h = 2166136261;
  const s = String(seed);
  for (let i = 0; i < s.length; i += 1) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const n1 = (v) => String(Math.round(v * 10) / 10);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const op = (v) => ' opacity="' + v + '"';
const sw = (v) => ' stroke-width="' + v + '"';
const dash = (v) => ' stroke-dasharray="' + v + '"';
const ROUND = ' stroke-linecap="round" stroke-linejoin="round"';

function shape(name, geom, fill, stroke, extra) {
  return '<' + name + ' ' + geom + ' class="pz-loupe-f-' + (fill || '0') + ' pz-loupe-s-' + (stroke || '0') + '"' + (extra || '') + '/>';
}
const pth = (d, fill, stroke, extra) => shape('path', 'd="' + d + '"', fill, stroke, extra);
const dot = (x, y, r, fill, stroke, extra) => shape('circle', 'cx="' + n1(x) + '" cy="' + n1(y) + '" r="' + n1(r) + '"', fill, stroke, extra);
const oval = (x, y, rx, ry, fill, stroke, extra) =>
  shape('ellipse', 'cx="' + n1(x) + '" cy="' + n1(y) + '" rx="' + n1(rx) + '" ry="' + n1(ry) + '"', fill, stroke, extra);

// 울퉁불퉁한 닫힌 곡선(얼룩·방울). 이웃 점의 중점을 2차 곡선으로 잇는다.
function blobD(rnd, cx, cy, r, n, jit, sx, sy) {
  const kx = sx || 1;
  const ky = sy || 1;
  const a0 = rnd() * Math.PI * 2;
  const pts = [];
  for (let i = 0; i < n; i += 1) {
    const a = a0 + (i / n) * Math.PI * 2;
    const rr = r * (1 - jit + rnd() * jit * 2);
    pts.push([cx + Math.cos(a) * rr * kx, cy + Math.sin(a) * rr * ky]);
  }
  const last = pts[n - 1];
  let d = 'M' + n1((last[0] + pts[0][0]) / 2) + ' ' + n1((last[1] + pts[0][1]) / 2);
  for (let i = 0; i < n; i += 1) {
    const p = pts[i];
    const q = pts[(i + 1) % n];
    d += 'Q' + n1(p[0]) + ' ' + n1(p[1]) + ' ' + n1((p[0] + q[0]) / 2) + ' ' + n1((p[1] + q[1]) / 2);
  }
  return d + 'Z';
}

function polyD(pts, dx, dy, open) {
  const ox = dx || 0;
  const oy = dy || 0;
  return 'M' + pts.map((p) => n1(p[0] + ox) + ' ' + n1(p[1] + oy)).join('L') + (open ? '' : 'Z');
}

// 타원 호(도 단위, 시계 방향)
function arcD(cx, cy, rx, ry, a0, a1) {
  const t0 = (a0 * Math.PI) / 180;
  const t1 = (a1 * Math.PI) / 180;
  const large = Math.abs(a1 - a0) > 180 ? 1 : 0;
  return 'M' + n1(cx + Math.cos(t0) * rx) + ' ' + n1(cy + Math.sin(t0) * ry) +
    'A' + n1(rx) + ' ' + n1(ry) + ' 0 ' + large + ' 1 ' + n1(cx + Math.cos(t1) * rx) + ' ' + n1(cy + Math.sin(t1) * ry);
}

// 흔적 그림 18종. 좌표계: 원점이 흔적의 중심, 반지름 100이 판정 반지름. 그림은 대략 ±80 안에 둔다.
const DRAW = {
  // 같은 테두리가 머리카락 한 올만큼 어긋나 두 번 눌린 자리
  double_ring(rnd) {
    const a = -160 + rnd() * 30;
    const first = arcD(-7, 5, 60, 60, a, a + 236);
    const firstIn = arcD(-7, 5, 47, 47, a + 8, a + 228);
    const second = arcD(8, -6, 60, 60, a + 16, a + 244);
    const secondIn = arcD(8, -6, 47, 47, a + 22, a + 238);
    return pth(first, 0, 'k', sw(9) + op(0.5)) + pth(first, 0, 'hd', sw(2.6) + op(0.7)) +
      pth(firstIn, 0, 'k', sw(4) + op(0.4)) + pth(firstIn, 0, 'hd', sw(1.3) + op(0.55)) +
      pth(second, 0, 'k', sw(9) + op(0.46)) + pth(second, 0, 'h', sw(2.6) + op(0.9)) +
      pth(secondIn, 0, 'k', sw(4) + op(0.4)) + pth(secondIn, 0, 'h', sw(1.3) + op(0.7));
  },

  // 홈에 낀 흰 알갱이: 각진 결정 한 무더기
  crystal(rnd) {
    let s = '';
    for (let i = 0; i < 9; i += 1) {
      const a = rnd() * Math.PI * 2;
      const d = Math.sqrt(rnd()) * 48;
      const cx = Math.cos(a) * d;
      const cy = Math.sin(a) * d * 0.72;
      const size = 7 + rnd() * 12;
      const rot = rnd() * Math.PI;
      const k = 4 + Math.floor(rnd() * 3);
      const pts = [];
      for (let j = 0; j < k; j += 1) {
        const t = rot + (j / k) * Math.PI * 2;
        const rr = size * (0.7 + rnd() * 0.5);
        pts.push([cx + Math.cos(t) * rr, cy + Math.sin(t) * rr]);
      }
      s += pth(polyD(pts, 1.8, 2.6), 'k', 0, op(0.45));
      s += pth(polyD(pts), 'h', 'hd', sw(1) + op(0.96));
      s += pth('M' + n1(pts[0][0]) + ' ' + n1(pts[0][1]) + 'L' + n1(cx) + ' ' + n1(cy) + 'L' + n1(pts[2][0]) + ' ' + n1(pts[2][1]), 0, 'hd', sw(0.9) + op(0.85));
    }
    for (let i = 0; i < 14; i += 1) {
      const a = rnd() * Math.PI * 2;
      const d = 20 + rnd() * 50;
      s += dot(Math.cos(a) * d, Math.sin(a) * d * 0.8, 1 + rnd() * 1.6, 'h', 0, op(0.8));
    }
    return s;
  },

  // 검붉게 마른 피: 큰 얼룩과 튄 방울
  blood(rnd) {
    let s = pth(blobD(rnd, 0, 0, 44, 11, 0.26), 'v', 'k', sw(2) + ' stroke-opacity="0.45"');
    s += pth(blobD(rnd, 4, 3, 27, 9, 0.3), 'k', 0, op(0.45));
    s += pth(blobD(rnd, -9, -9, 11, 7, 0.3), 'vb', 0, op(0.4));
    for (let i = 0; i < 7; i += 1) {
      const a = rnd() * Math.PI * 2;
      const d = 52 + rnd() * 26;
      const r = 3 + rnd() * 6;
      s += pth(blobD(rnd, Math.cos(a) * d, Math.sin(a) * d, r, 6, 0.25), 'v', 0, op(0.92));
      if (r > 6) s += dot(Math.cos(a) * d + 1, Math.sin(a) * d + 1, r * 0.45, 'k', 0, op(0.35));
    }
    return s;
  },

  // 긁힌 줄 몇 가닥
  scratch(rnd) {
    let s = '';
    for (let i = 0; i < 4; i += 1) {
      const y = -27 + i * 18 + (rnd() - 0.5) * 8;
      const x0 = -52 - rnd() * 24;
      const x1 = 48 + rnd() * 28;
      const bend = (rnd() - 0.5) * 16;
      const y1 = y + (rnd() - 0.5) * 8;
      s += pth('M' + n1(x0) + ' ' + n1(y + 2.4) + 'Q0 ' + n1(y + bend + 2.4) + ' ' + n1(x1) + ' ' + n1(y1 + 2.4), 0, 'k', sw(3) + op(0.6) + ROUND);
      s += pth('M' + n1(x0) + ' ' + n1(y) + 'Q0 ' + n1(y + bend) + ' ' + n1(x1) + ' ' + n1(y1), 0, 'h', sw(1.6) + op(0.85) + ROUND);
    }
    return s;
  },

  // 모난 파편 하나와 부스러기
  shard(rnd) {
    const j = () => (rnd() - 0.5) * 12;
    const pts = [[-46 + j(), 10 + j()], [-18 + j(), -40 + j()], [30 + j(), -30 + j()], [50 + j(), 4 + j()], [12 + j(), 42 + j()], [-24 + j(), 34 + j()]];
    let s = pth(polyD(pts, 3.5, 5), 'k', 0, op(0.55));
    s += pth(polyD(pts), 'k3', 'hd', sw(1.6) + ' stroke-linejoin="round"');
    s += pth(polyD([pts[1], pts[2], [4, 2]]), 'hd', 0, op(0.18));
    s += pth(polyD([pts[1], [4, 2], pts[4]], 0, 0, true) + polyD([[4, 2], pts[3]], 0, 0, true), 0, 'hd', sw(1) + op(0.5));
    s += pth(polyD([pts[1], pts[2]], 0, 0, true), 0, 'h', sw(2.6) + op(0.75) + ROUND);
    for (let i = 0; i < 4; i += 1) {
      const a = rnd() * Math.PI * 2;
      const d = 58 + rnd() * 16;
      const cx = Math.cos(a) * d;
      const cy = Math.sin(a) * d;
      const z = 3 + rnd() * 5;
      s += pth(polyD([[cx - z, cy + z * 0.6], [cx + z * 0.3, cy - z], [cx + z, cy + z * 0.8]]), 'k3', 'hd', sw(1) + op(0.9));
    }
    return s;
  },

  // 박힌 무명실 올: 가늘게 말린 쪽빛 가닥
  fiber(rnd) {
    let s = '';
    for (let i = 0; i < 3; i += 1) {
      const y = -24 + i * 22 + (rnd() - 0.5) * 10;
      const x0 = -62 + rnd() * 16;
      const amp = 16 + rnd() * 14;
      const d = 'M' + n1(x0) + ' ' + n1(y) +
        'C' + n1(x0 + 18) + ' ' + n1(y - amp) + ' ' + n1(x0 + 34) + ' ' + n1(y + amp) + ' ' + n1(x0 + 52) + ' ' + n1(y + 2) +
        'S' + n1(x0 + 86) + ' ' + n1(y + amp * 0.8) + ' ' + n1(x0 + 104) + ' ' + n1(y - 4 + rnd() * 8) +
        'S' + n1(x0 + 122) + ' ' + n1(y - amp) + ' ' + n1(x0 + 128) + ' ' + n1(y - amp * 0.4);
      s += pth(d, 0, 'k', sw(6) + op(0.4) + ROUND + ' transform="translate(1.5 2.5)"');
      s += pth(d, 0, 'tl', sw(3.6) + ROUND);
      s += pth(d, 0, 'hd', sw(1.1) + op(0.6) + ROUND + dash('7 6'));
    }
    return s;
  },

  // 손끝 무늬: 끊어진 타원 호가 겹겹이
  fingerprint(rnd) {
    let s = pth(blobD(rnd, 0, 4, 58, 10, 0.12, 1, 1.2), 'hd', 0, op(0.07));
    for (let i = 0; i < 8; i += 1) {
      const rx = 7 + i * 7.6;
      const ry = rx * 1.24;
      let a = rnd() * 360;
      const segs = i < 2 ? 1 : i < 5 ? 2 : 3;
      for (let k = 0; k < segs; k += 1) {
        const span = (i < 2 ? 250 : 70) + rnd() * (i < 2 ? 60 : 80);
        s += pth(arcD(0, 4 + i * 1.2, rx, ry, a, a + span), 0, 'hd', sw(3) + op(0.55) + ROUND);
        a += span + 12 + rnd() * 26;
      }
    }
    return s;
  },

  // 물이 마른 얼룩: 가장자리에 테가 남는다
  stain(rnd) {
    const d = blobD(rnd, 0, 0, 58, 12, 0.2);
    let s = pth(d, 'bd', 0, op(0.28)) + pth(d, 0, 'bd', sw(3) + op(0.55));
    s += pth(blobD(rnd, 6, 4, 36, 10, 0.25), 'bd', 0, op(0.2));
    s += pth(blobD(rnd, -44, 42, 11, 7, 0.3), 'bd', 'bd', sw(1.5) + op(0.42));
    for (let i = 0; i < 6; i += 1) {
      const a = rnd() * Math.PI * 2;
      s += dot(Math.cos(a) * (62 + rnd() * 12), Math.sin(a) * (62 + rnd() * 12), 1.4 + rnd() * 2, 'bd', 0, op(0.5));
    }
    return s;
  },

  // 가지를 친 실금
  crack(rnd) {
    const main = [];
    let x = -72;
    let y = -20 + rnd() * 10;
    while (x < 70) {
      main.push([x, y]);
      x += 13 + rnd() * 16;
      y += (rnd() - 0.42) * 24;
    }
    main.push([74, y]);
    let twigs = '';
    for (let b = 0; b < 3; b += 1) {
      const from = main[1 + Math.floor(rnd() * (main.length - 2))];
      const dir = (b % 2 ? 1 : -1) * (0.7 + rnd() * 0.6);
      const twig = [from];
      let tx = from[0];
      let ty = from[1];
      for (let k = 0; k < 3; k += 1) {
        tx += 8 + rnd() * 10;
        ty += dir * (9 + rnd() * 10);
        twig.push([tx, ty]);
      }
      twigs += polyD(twig, 0, 0, true);
    }
    const d = polyD(main, 0, 0, true);
    return pth(d + twigs, 0, 'hd', sw(1.2) + op(0.55) + ROUND + ' transform="translate(1.8 2)"') +
      pth(d, 0, 'k', sw(3.4) + ROUND) + pth(twigs, 0, 'k', sw(2) + ROUND);
  },

  // 붉은 가루: 주사의 붉은 알갱이에 웅황의 누런 알갱이가 섞였다
  // 누런 가루(빻은 괴화 봉오리): 놋빛 알갱이에 흰 가루가 섞였다
  powder(rnd) {
    let s = pth(blobD(rnd, 0, 0, 50, 10, 0.3), 'b', 0, op(0.2));
    for (let i = 0; i < 54; i += 1) {
      const a = rnd() * Math.PI * 2;
      const d = Math.pow(rnd(), 0.7) * 64;
      const pick = rnd();
      s += dot(Math.cos(a) * d, Math.sin(a) * d * 0.82, 1.4 + rnd() * 3, pick < 0.5 ? 'b' : pick < 0.82 ? 'bd' : 'h', 0, op(n1(0.75 + rnd() * 0.25)));
    }
    return s;
  },

  // 붉은 명주실 한 가닥: 꼬임이 보이고 한쪽 끝이 풀렸다
  thread(rnd) {
    const y0 = -18 + rnd() * 12;
    const y1 = 8 + rnd() * 16;
    const d = 'M-72 ' + n1(y0) + 'C-40 -46 -22 30 4 6S44 -38 68 ' + n1(y1);
    let s = pth(d, 0, 'k', sw(7) + op(0.42) + ROUND + ' transform="translate(2 3)"');
    s += pth(d, 0, 'v', sw(6.6) + ROUND);
    s += pth(d, 0, 'vb', sw(2.4) + op(0.9) + ROUND);
    s += pth(d, 0, 'k', sw(6.6) + op(0.3) + dash('1.6 6'));
    s += pth('M68 ' + n1(y1) + 'l11 -7M68 ' + n1(y1) + 'l13 2M68 ' + n1(y1) + 'l9 9', 0, 'vb', sw(1.5) + ROUND);
    return s;
  },

  // 먹 얼룩: 번진 가장자리와 튄 점, 붓이 끌린 꼬리
  ink(rnd) {
    let s = pth(blobD(rnd, 0, 0, 40, 12, 0.28), 'k', 'hd', sw(1.2) + ' stroke-opacity="0.4"');
    s += pth(blobD(rnd, -5, -5, 22, 8, 0.2), 'k3', 0, op(0.7));
    for (let i = 0; i < 7; i += 1) {
      const a = rnd() * Math.PI * 2;
      const d = 50 + rnd() * 24;
      s += dot(Math.cos(a) * d, Math.sin(a) * d, 2.2 + rnd() * 5, 'k', 'hd', sw(0.8) + ' stroke-opacity="0.35"');
    }
    for (let i = 0; i < 4; i += 1) {
      const y = -12 + i * 8 + (rnd() - 0.5) * 4;
      s += pth('M30 ' + n1(y) + 'L' + n1(62 + rnd() * 18) + ' ' + n1(y + (rnd() - 0.5) * 8), 0, 'k', sw(2.4) + op(0.8) + ROUND);
    }
    return s;
  },

  // 손톱 자국: 초승달 꼴 눌린 자리 넷과 밖으로 끌린 결
  nailmark(rnd) {
    let s = '';
    for (let i = 0; i < 4; i += 1) {
      const x = -50 + i * 30 + (rnd() - 0.5) * 6;
      const y = (i % 2) * 7 - 4 + (rnd() - 0.5) * 6;
      const tilt = -14 + i * 7 + (rnd() - 0.5) * 8;
      s += '<g transform="translate(' + n1(x) + ' ' + n1(y) + ') rotate(' + n1(tilt) + ')">' +
        pth('M-3 -13L27 -9M0 0L34 1M-3 13L26 11', 0, 'k', sw(1.6) + op(0.5) + ROUND) +
        pth('M-1 -12L22 -8M2 1L28 2', 0, 'hd', sw(0.9) + op(0.45) + ROUND + ' transform="translate(0 2)"') +
        pth('M-6 -20Q9 0 -6 20Q2 0 -6 -20Z', 'k', 0, op(0.85)) +
        pth('M-4 -19Q11 0 -4 19', 0, 'h', sw(1.4) + op(0.6) + ROUND) +
        '</g>';
    }
    return s;
  },

  // 은이 검게 죽은 자리: 검푸른 띠
  // 은이 검게 죽은 자리: 날을 따라 길게 번진 먹빛. 가장자리만 푸르스름하게 비치고, 끝으로 갈수록 짙다
  // (가로로 길다 — target.rot 으로 날의 방향에 눕힌다. 왼쪽 끝(−x)이 날 끝 쪽으로 더 짙다)
  tarnish(rnd) {
    let s = pth(blobD(rnd, 0, 0, 24, 14, 0.14, 2, 0.5), 't', 'tl', sw(1.2) + ' stroke-opacity="0.4"' + op(0.55));
    s += pth(blobD(rnd, 0, 0, 22, 12, 0.16, 1.9, 0.32), 'k', 0, op(1));
    s += pth(blobD(rnd, -26, 0, 12, 10, 0.2, 1.5, 0.45), 'k', 0, op(1));
    for (let i = 0; i < 6; i += 1) {
      const x = (rnd() - 0.5) * 80;
      const y = (rnd() - 0.5) * 12;
      s += dot(x, y, 1 + rnd() * 1.4, 'k3', 0, op(0.8));
    }
    return s;
  },

  // 굳은 밀랍(촛농) 한 방울
  wax_drop(rnd) {
    let s = oval(5, 8, 38, 36, 'k', 0, op(0.42));
    s += pth(blobD(rnd, 30, 27, 13, 8, 0.12), 'bd', 'b', sw(1.6) + ' stroke-opacity="0.7"');
    s += pth(blobD(rnd, 0, 0, 36, 12, 0.07), 'bd', 'b', sw(1.8) + ' stroke-opacity="0.75"');
    s += pth(blobD(rnd, 3, 3, 25, 10, 0.08), 'b', 0, op(0.24));
    s += oval(-13, -14, 9, 4.6, 'h', 0, op(0.55) + ' transform="rotate(-32 -13 -14)"');
    s += pth(blobD(rnd, -54, 36, 6.5, 7, 0.12), 'bd', 'b', sw(1.2) + ' stroke-opacity="0.7"');
    return s;
  },

  // 먼지: 흩어진 티끌과 잔털
  dust(rnd) {
    let s = '';
    for (let i = 0; i < 30; i += 1) {
      const a = rnd() * Math.PI * 2;
      const d = Math.sqrt(rnd()) * 72;
      s += dot(Math.cos(a) * d, Math.sin(a) * d, 0.8 + rnd() * 1.9, 'hd', 0, op(n1(0.35 + rnd() * 0.4)));
    }
    for (let i = 0; i < 4; i += 1) {
      const x = (rnd() - 0.5) * 100;
      const y = (rnd() - 0.5) * 100;
      const a = rnd() * Math.PI * 2;
      const len = 14 + rnd() * 18;
      s += pth('M' + n1(x) + ' ' + n1(y) + 'q' + n1(Math.cos(a) * len * 0.5 + 5) + ' ' + n1(Math.sin(a) * len * 0.5 - 5) + ' ' + n1(Math.cos(a) * len) + ' ' + n1(Math.sin(a) * len),
        0, 'hd', sw(1) + op(0.5) + ROUND);
    }
    return s;
  },

  // 벌레 구멍: 구멍 셋과 그 사이의 굴 자국
  wormhole(rnd) {
    let s = pth('M-56 20C-30 -30 0 40 6 12S50 -34 60 -18', 0, 'k', sw(5) + op(0.5) + dash('1 9') + ROUND);
    const holes = [[-56, 20, 9], [6, 12, 11], [60, -18, 8]];
    holes.forEach((h) => {
      const r = h[2] * (0.9 + rnd() * 0.2);
      s += oval(h[0], h[1], r, r * 0.86, 'k', 'hd', sw(1.4) + ' stroke-opacity="0.6"');
      s += pth(arcD(h[0], h[1], r - 2, r * 0.86 - 2, 20, 110), 0, 'h', sw(1.2) + op(0.4) + ROUND);
      for (let i = 0; i < 3; i += 1) {
        const a = rnd() * Math.PI * 2;
        s += dot(h[0] + Math.cos(a) * (r + 5 + rnd() * 6), h[1] + Math.sin(a) * (r + 5 + rnd() * 6), 1 + rnd() * 1.4, 'bd', 0, op(0.8));
      }
    });
    return s;
  },

  // 녹: 얼룩덜룩한 갈색 딱지
  rust(rnd) {
    const d = blobD(rnd, 0, 0, 46, 13, 0.3);
    let s = pth(d, 'bd', 0, op(0.5)) + pth(d, 0, 'v', sw(2) + op(0.55) + dash('3 4'));
    for (let i = 0; i < 26; i += 1) {
      const a = rnd() * Math.PI * 2;
      const dd = Math.sqrt(rnd()) * 50;
      const pick = rnd();
      const cls = pick < 0.34 ? 'v' : pick < 0.7 ? 'bd' : pick < 0.86 ? 'k' : 'b';
      const alpha = cls === 'k' ? 0.34 : cls === 'v' ? 0.55 : cls === 'b' ? 0.5 : 0.9;
      s += pth(blobD(rnd, Math.cos(a) * dd, Math.sin(a) * dd, 2.4 + rnd() * 5.6, 6, 0.3), cls, 0, op(alpha));
    }
    return s;
  },
};

// 확대했을 때 보이는 표면의 결(잔 섬유와 티끌). 밋밋한 면 위에서도 렌즈가 움직이는 것이 보이게 한다.
function grainMarkup(seed) {
  const rnd = rng('grain:' + seed);
  const fib = ['', '', ''];
  const spk = ['', '', ''];
  for (let i = 0; i < 210; i += 1) {
    const x = rnd() * 1000;
    const y = rnd() * 1000;
    const a = rnd() * Math.PI;
    const len = 10 + rnd() * 34;
    const bend = (rnd() - 0.5) * 0.5;
    const dx = Math.cos(a) * len;
    const dy = Math.sin(a) * len;
    fib[i % 3] += 'M' + n1(x) + ' ' + n1(y) + 'q' + n1(dx / 2 - dy * bend) + ' ' + n1(dy / 2 + dx * bend) + ' ' + n1(dx) + ' ' + n1(dy);
  }
  for (let i = 0; i < 270; i += 1) {
    spk[i % 3] += 'M' + n1(rnd() * 1000) + ' ' + n1(rnd() * 1000) + 'h.01';
  }
  return pth(fib[0], 0, 'h', sw(1.1) + op(0.1) + ROUND) + pth(fib[1], 0, 'h', sw(1.6) + op(0.06) + ROUND) +
    pth(fib[2], 0, 'k', sw(1.3) + op(0.22) + ROUND) + pth(spk[0], 0, 'h', sw(2.4) + op(0.14) + ROUND) +
    pth(spk[1], 0, 'k', sw(3.4) + op(0.26) + ROUND) + pth(spk[2], 0, 'hd', sw(1.6) + op(0.2) + ROUND);
}

// 같은 그림을 두 번(조작판·렌즈) 넣으므로 그림 안의 id가 서로 부딪히지 않게 꼬리표를 붙인다.
function isolateIds(markup, tag) {
  if (typeof markup !== 'string') return '';
  if (markup.indexOf(' id="') < 0) return markup;
  return markup
    .replace(/(\sid=")([^"]+)(")/g, (m, a, id, c) => a + id + tag + c)
    .replace(/url\(\s*(['"]?)#([^)'"]+)\1\s*\)/g, (m, q, id) => 'url(' + q + '#' + id + tag + q + ')')
    .replace(/(href=")#([^"]+)(")/g, (m, a, id, c) => a + '#' + id + tag + c);
}

// 황동 테에 새긴 눈금
function bezelMarkup() {
  let ticks = '';
  let long = '';
  for (let i = 0; i < 72; i += 1) {
    const a = (i * 5 * Math.PI) / 180;
    const major = i % 6 === 0;
    const r0 = major ? 93.2 : 94.3;
    const r1 = major ? 97.9 : 96.9;
    const seg = 'M' + n1(100 + Math.cos(a) * r0) + ' ' + n1(100 + Math.sin(a) * r0) + 'L' + n1(100 + Math.cos(a) * r1) + ' ' + n1(100 + Math.sin(a) * r1);
    if (major) long += seg; else ticks += seg;
  }
  return '<svg class="pz-loupe-engrave" viewBox="0 0 200 200" aria-hidden="true">' +
    '<circle class="pz-loupe-hair" cx="100" cy="100" r="99.4"/>' +
    '<path class="pz-loupe-tick" d="' + ticks + '"/><path class="pz-loupe-tick is-major" d="' + long + '"/>' +
    '<circle class="pz-loupe-lip" cx="100" cy="100" r="90.1"/>' +
    '<circle class="pz-loupe-hair" cx="100" cy="100" r="91.4"/>' +
    '</svg>';
}

function reticleMarkup() {
  return '<svg class="pz-loupe-reticle" viewBox="0 0 200 200" aria-hidden="true">' +
    '<g class="pz-loupe-cross"><path d="M100 62V88M100 112V138M62 100H88M112 100H138"/><circle cx="100" cy="100" r="7"/></g>' +
    '<circle class="pz-loupe-arc-track" cx="100" cy="100" r="60"/>' +
    '<circle class="pz-loupe-arc" cx="100" cy="100" r="60" pathLength="100" stroke-dasharray="100 100" stroke-dashoffset="100"/>' +
    '</svg>';
}

// 조작판 가장자리의 눈금과 모서리 꺾쇠
function frameMarkup() {
  let minor = '';
  let major = '';
  for (let i = 1; i < 20; i += 1) {
    const p = i * 5;
    const len = i % 2 === 0 ? 2.6 : 1.4;
    const seg = 'M' + p + ' 0v' + len + 'M' + p + ' 100v-' + len + 'M0 ' + p + 'h' + len + 'M100 ' + p + 'h-' + len;
    if (i % 2 === 0) major += seg; else minor += seg;
  }
  return '<svg class="pz-loupe-frame" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">' +
    '<path class="pz-loupe-frame-tick" d="' + minor + '"/><path class="pz-loupe-frame-tick is-major" d="' + major + '"/>' +
    '<path class="pz-loupe-frame-edge" d="M0 0H100V100H0Z"/>' +
    '<path class="pz-loupe-frame-corner" d="M-2.2 7V-2.2H7M93 -2.2H102.2V7M102.2 93V102.2H93M7 102.2H-2.2V93"/>' +
    '</svg>';
}

let mountSeq = 0;

// ─────────────────────────────────────────────────────────────────────────────────────────────
// mount
// ─────────────────────────────────────────────────────────────────────────────────────────────

export function mount(ctx) {
  const config = isObj(ctx.config) ? ctx.config : {};
  const stage = ctx.stage;
  const pad = ctx.pad;
  const doc = stage.ownerDocument;
  const win = doc.defaultView;
  mountSeq += 1;
  const idTag = '-pzl' + mountSeq;
  const reduced = !!ctx.reducedMotion ||
    !!(win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const surface = isObj(config.surface) ? config.surface : {};

  // 설정을 그릴 수 있는 꼴로 추린다(검증은 validateConfig의 몫이지만, 어긋난 설정에도 멈추지 않는다).
  const items = [];
  const take = (list, kind) => {
    (Array.isArray(list) ? list : []).forEach((raw, i) => {
      if (!isObj(raw) || !isNum(raw.x) || !isNum(raw.y)) return;
      items.push({
        id: isText(raw.id) ? raw.id : kind + '_' + i,
        kind,
        x: clamp(raw.x, 0, 1),
        y: clamp(raw.y, 0, 1),
        r: clamp(isNum(raw.r) ? raw.r : 0.08, 0.03, 0.2),
        glyph: GLYPHS.indexOf(raw.glyph) >= 0 ? raw.glyph : 'dust',
        label: isText(raw.label) ? raw.label : '',
        seek: kind === 'target' && isText(raw.seek) ? raw.seek.trim() : '',
        glint: kind === 'target' && raw.glint === true,
        rot: isNum(raw.rot) ? raw.rot : null,   // 흔적의 기울기(도) — 그림의 칼날 · 결을 따라 눕힌다. 없으면 이름에서 정한다
        chip: null,       // target: 목표 칩
        spark: null,      // target: 조작판 위 황동 반짝임
        note: isText(raw.note) ? raw.note : '',
        found: false,     // target: 찾았다
        said: false,      // decoy: 이번에 머무는 동안 이미 말했다
        node: null,       // 렌즈 층의 <g>
      });
    });
  };
  take(config.targets, 'target');
  take(config.decoys, 'decoy');
  const targets = items.filter((it) => it.kind === 'target');
  const withGoals = targets.some((it) => !!it.seek);

  const sfx = (name) => { try { if (ctx.audio && typeof ctx.audio.sfx === 'function') ctx.audio.sfx(name); } catch (e) { /* 소리는 없어도 된다 */ } };
  const hap = (kind) => { try { if (ctx.haptics && typeof ctx.haptics[kind] === 'function') ctx.haptics[kind](); } catch (e) { /* 진동은 없어도 된다 */ } };
  const say = (text) => { if (!text) return; try { ctx.say(text); } catch (e) { /* 셸이 없어도 조작은 이어진다 */ } };

  let artMarkup = '';
  try { artMarkup = ctx.art && typeof ctx.art.svg === 'function' ? ctx.art.svg(surface.asset, { plain: false, label: false }) : ''; } catch (e) { artMarkup = ''; }
  if (typeof artMarkup !== 'string') artMarkup = '';

  // ── stage: 황동 루페 + 찾은 흔적 기둥 ──────────────────────────────────────────────────────
  let marks = '';
  items.forEach((it, i) => {
    const rnd = rng(it.id + ':' + it.glyph);
    const spin = Math.round(rnd() * 360);
    const rot = it.rot !== null ? Math.round(it.rot) : spin;
    const cx = n1(it.x * 1000);
    const cy = n1(it.y * 1000);
    const rr = it.r * 1000;
    let g = '<g class="pz-loupe-item is-' + it.kind + '" data-i="' + i + '">' +
      '<g class="pz-loupe-glyph pz-loupe-g-' + it.glyph + '" transform="translate(' + cx + ' ' + cy + ') rotate(' + rot + ') scale(' + n1(it.r * 100) / 10 + ')">' + DRAW[it.glyph](rnd) + '</g>';
    if (it.kind === 'target') {
      g += '<g class="pz-loupe-found" transform="translate(' + cx + ' ' + cy + ')">' +
        '<circle r="' + n1(rr) + '"/>' +
        '<path d="M0 ' + n1(-rr - 9) + 'V' + n1(-rr + 9) + 'M0 ' + n1(rr - 9) + 'V' + n1(rr + 9) + 'M' + n1(-rr - 9) + ' 0H' + n1(-rr + 9) + 'M' + n1(rr - 9) + ' 0H' + n1(rr + 9) + '"/>' +
        '</g>';
    }
    marks += g + '</g>';
  });

  let tagsHtml = '';
  targets.forEach(() => {
    tagsHtml += '<div class="pz-loupe-tag"><i class="pz-loupe-dot"></i><i class="pz-loupe-string"></i><span class="pz-loupe-tag-label"></span></div>';
  });

  const stageRoot = doc.createElement('div');
  stageRoot.className = 'pz-loupe-stage' + (reduced ? ' is-rm' : '') + (surface.soft === true ? ' is-soft' : '');
  stageRoot.innerHTML =
    '<div class="pz-loupe-lens" aria-hidden="true">' +
      '<div class="pz-loupe-rim"></div>' +
      '<div class="pz-loupe-glass">' +
        '<div class="pz-loupe-world">' +
          '<div class="pz-loupe-art">' + isolateIds(artMarkup, idTag + 'a') + '</div>' +
          '<svg class="pz-loupe-grain" viewBox="0 0 1000 1000" preserveAspectRatio="none">' + grainMarkup(surface.asset || 'surface') + '</svg>' +
          '<svg class="pz-loupe-marks" viewBox="0 0 1000 1000" preserveAspectRatio="none">' + marks + '</svg>' +
        '</div>' +
        '<div class="pz-loupe-vignette"></div>' +
        reticleMarkup() +
        '<div class="pz-loupe-flash"></div>' +
      '</div>' +
      bezelMarkup() +
    '</div>' +
    '<div class="pz-loupe-tally">' + tagsHtml + '</div>';

  // ── pad: 표면 전체 + 루페 자리 표식 ─────────────────────────────────────────────────────────
  const padRoot = doc.createElement('div');
  padRoot.className = 'pz-loupe-pad' + (reduced ? ' is-rm' : '');
  padRoot.setAttribute('role', 'application');
  padRoot.innerHTML =
    '<div class="pz-loupe-plate">' +
      '<div class="pz-loupe-plate-art" aria-hidden="true">' + isolateIds(artMarkup, idTag + 'b') + '</div>' +
      '<div class="pz-loupe-plate-shade"></div>' +
      frameMarkup() +
      '<div class="pz-loupe-pins"></div>' +
      '<div class="pz-loupe-ring"><div class="pz-loupe-ring-o"></div></div>' +
    '</div>' +
    (withGoals ? '<div class="pz-loupe-goals" aria-live="polite"></div>' : '') +
    '<div class="pz-loupe-caption"><span class="pz-loupe-caption-label"></span><span class="pz-loupe-caption-hint"></span></div>';

  const q = (root, sel) => root.querySelector(sel);
  const lens = q(stageRoot, '.pz-loupe-lens');
  const rim = q(stageRoot, '.pz-loupe-rim');
  const engrave = q(stageRoot, '.pz-loupe-engrave');
  const world = q(stageRoot, '.pz-loupe-world');
  const reticle = q(stageRoot, '.pz-loupe-reticle');
  const arc = q(stageRoot, '.pz-loupe-arc');
  const arcTrack = q(stageRoot, '.pz-loupe-arc-track');
  const flash = q(stageRoot, '.pz-loupe-flash');
  const tally = q(stageRoot, '.pz-loupe-tally');
  const tags = Array.prototype.slice.call(stageRoot.querySelectorAll('.pz-loupe-tag'));
  const plate = q(padRoot, '.pz-loupe-plate');
  const pins = q(padRoot, '.pz-loupe-pins');
  const ring = q(padRoot, '.pz-loupe-ring');
  const captionLabel = q(padRoot, '.pz-loupe-caption-label');
  const captionHint = q(padRoot, '.pz-loupe-caption-hint');

  Array.prototype.forEach.call(stageRoot.querySelectorAll('.pz-loupe-item'), (node) => {
    const it = items[Number(node.getAttribute('data-i'))];
    if (it) it.node = node;
  });
  // 그림은 정사각 표면을 빈틈없이 덮는다(좌표 0~1은 이 정사각형 기준).
  [q(stageRoot, '.pz-loupe-art'), q(padRoot, '.pz-loupe-plate-art')].forEach((box) => {
    const svg = box && box.firstElementChild;
    if (svg && svg.tagName && svg.tagName.toLowerCase() === 'svg') {
      svg.setAttribute('width', '100%');
      svg.setAttribute('height', '100%');
      svg.setAttribute('preserveAspectRatio', 'xMidYMid slice');
      svg.setAttribute('focusable', 'false');
    }
  });
  // 조작판 그림의 밝기 · 대비(어두운 그림을 손끝에서 읽히게)
  {
    const tone = [];
    if (isNum(surface.brightness)) tone.push('brightness(' + clamp(surface.brightness, TONE_MIN, TONE_MAX) + ')');
    if (isNum(surface.contrast)) tone.push('contrast(' + clamp(surface.contrast, TONE_MIN, TONE_MAX) + ')');
    const plateArt = q(padRoot, '.pz-loupe-plate-art');
    if (tone.length && plateArt) plateArt.style.filter = tone.join(' ');
  }
  // 목표 칩: 찾기 전부터 무엇을 찾는지 보인다([ ? ] seek → [ ✓ ] label)
  const goals = q(padRoot, '.pz-loupe-goals');
  if (goals) {
    targets.forEach((it) => {
      const chip = doc.createElement('div');
      chip.className = 'pz-loupe-goal';
      const box = doc.createElement('i');
      box.className = 'pz-loupe-goal-box';
      box.textContent = '?';
      const txt = doc.createElement('span');
      txt.className = 'pz-loupe-goal-text';
      txt.textContent = it.seek || it.label;
      chip.appendChild(box);
      chip.appendChild(txt);
      goals.appendChild(chip);
      it.chip = chip;
    });
  }
  // 황동 반짝임: 첫 흔적 자리만 알려 준다(찾으면 사라진다)
  targets.forEach((it) => {
    if (!it.glint) return;
    const sp = doc.createElement('div');
    sp.className = 'pz-loupe-spark';
    sp.style.left = (it.x * 100).toFixed(2) + '%';
    sp.style.top = (it.y * 100).toFixed(2) + '%';
    sp.appendChild(doc.createElement('i'));
    pins.appendChild(sp);
    it.spark = sp;
  });
  captionLabel.textContent = isText(surface.label) ? surface.label : '';
  captionHint.textContent = TEXT_HINT;
  if (isText(surface.label)) padRoot.setAttribute('aria-label', surface.label);
  stageRoot.style.setProperty('--pz-loupe-tagw', (targets.length >= 5 ? 17 : targets.length === 4 ? 21 : 24) + 'px');

  stage.appendChild(stageRoot);
  pad.appendChild(padRoot);

  // ── 상태 ────────────────────────────────────────────────────────────────────────────────────
  // 처음 자리는 어떤 흔적에서도 가장 먼 곳(가운데에 가까운 쪽을 고른다).
  const start = { x: 0.5, y: 0.5 };
  {
    let best = -Infinity;
    [0.2, 0.35, 0.5, 0.65, 0.8].forEach((gx) => {
      [0.2, 0.35, 0.5, 0.65, 0.8].forEach((gy) => {
        let room = 0.3;
        items.forEach((it) => { room = Math.min(room, Math.hypot(gx - it.x, gy - it.y) - it.r); });
        const score = Math.min(room, 0.24) - Math.hypot(gx - 0.5, gy - 0.5) * 0.08;
        if (score > best) { best = score; start.x = gx; start.y = gy; }
      });
    });
  }
  const pos = { x: start.x, y: start.y };      // 지금 렌즈의 중심(표면 좌표)
  const aim = { x: start.x, y: start.y };      // 렌즈가 가려는 곳
  const off = { x: 0, y: 0 };                  // 천천히 끌 때 쌓이는 손가락과의 어긋남(정밀 조정)
  const last = { x: 0, y: 0, t: 0 };           // 직전 포인터 자리
  let speed = 0;                               // 손가락 속도(px/s, 완만하게 평균)
  let pointerId = null;
  let armed = false;                           // 첫 손길 전에는 판정하지 않는다
  let dwellItem = null;
  let dwellT = 0;
  let foundCount = 0;
  let completing = false;
  let solved = false;
  let destroyed = false;
  let raf = 0;
  let layoutRaf = 0;
  let lastT = 0;
  let holdTimer = 0;
  let lastTickAt = 0;
  let trembling = false;
  let frameNo = 0;
  let glassPx = 0;                             // 렌즈 유리의 지름(px)
  let worldPx = 0;                             // 확대된 표면의 한 변(px)
  let platePx = 0;                             // 조작판의 한 변(px)
  let plateRect = null;
  let stageH = 0;

  // ── 배치 ────────────────────────────────────────────────────────────────────────────────────
  function fitLabel(tag) {
    const label = tag.lastElementChild;
    const text = label.textContent || '';
    if (!text || !stageH) return;
    let len = 0;
    for (let i = 0; i < text.length; i += 1) len += text[i] === ' ' ? 0.34 : 1.07;
    const room = Math.max(60, stageH - 60);
    label.style.fontSize = clamp(room / Math.max(1, len), 9.5, 13).toFixed(2) + 'px';
  }

  function render() {
    if (!worldPx || !platePx) return;
    const wx = Math.round((glassPx / 2 - pos.x * worldPx) * 2) / 2;
    const wy = Math.round((glassPx / 2 - pos.y * worldPx) * 2) / 2;
    world.style.transform = 'translate3d(' + wx + 'px,' + wy + 'px,0)';
    ring.style.transform = 'translate3d(' + (pos.x * platePx).toFixed(1) + 'px,' + (pos.y * platePx).toFixed(1) + 'px,0)';
  }

  function layout() {
    if (destroyed) return;
    const sw0 = stage.clientWidth;
    const sh0 = stage.clientHeight;
    const pw0 = pad.clientWidth;
    const ph0 = pad.clientHeight;
    if (sw0 > 0 && sh0 > 0) {
      stageH = sh0;
      const d = Math.max(96, Math.floor(Math.min(sh0 - 16, sw0 - TALLY_W - 20)));
      glassPx = d * (1 - RIM * 2);
      worldPx = Math.round(glassPx / FOV);
      stageRoot.style.setProperty('--pz-loupe-d', d + 'px');
      world.style.width = worldPx + 'px';
      world.style.height = worldPx + 'px';
      tags.forEach(fitLabel);
    }
    if (pw0 > 0 && ph0 > 0) {
      platePx = Math.max(120, Math.floor(Math.min(pw0 - 24, ph0 - 50 - (goals ? GOALS_H : 0))));
      padRoot.style.setProperty('--pz-loupe-p', platePx + 'px');
      padRoot.style.setProperty('--pz-loupe-ring', Math.round(platePx * FOV) + 'px');
      plateRect = plate.getBoundingClientRect();
    }
    render();
  }

  // ── 판정 ────────────────────────────────────────────────────────────────────────────────────
  function showArc(it, p) {
    const cx = 100 + ((it.x - pos.x) / FOV) * 200;
    const cy = 100 + ((it.y - pos.y) / FOV) * 200;
    const r = (it.r / FOV) * 200;
    [arc, arcTrack].forEach((c) => {
      c.setAttribute('cx', n1(cx));
      c.setAttribute('cy', n1(cy));
      c.setAttribute('r', n1(r));
    });
    arc.setAttribute('transform', 'rotate(-90 ' + n1(cx) + ' ' + n1(cy) + ')');
    arc.setAttribute('stroke-dashoffset', n1(100 * (1 - clamp(p, 0, 1))));
    reticle.classList.add('is-dwell');
  }

  function hideArc() {
    reticle.classList.remove('is-dwell');
  }

  function pulse() {
    if (reduced) return;
    flash.classList.remove('is-on');
    void flash.offsetWidth;        // 같은 애니메이션을 다시 돌리려면 한 번 끊어야 한다
    flash.classList.add('is-on');
  }

  function addPin(it, cls) {
    const pin = doc.createElement('div');
    pin.className = 'pz-loupe-pin ' + cls;
    pin.style.left = (it.x * 100).toFixed(2) + '%';
    pin.style.top = (it.y * 100).toFixed(2) + '%';
    pin.appendChild(doc.createElement('i'));
    pins.appendChild(pin);
    return pin;
  }

  function finish() {
    if (solved || destroyed) return;
    solved = true;
    holdTimer = 0;
    ctx.solved();                  // 셸이 여기서 곧바로 destroy()를 불러도 된다. 이 뒤로는 아무것도 만지지 않는다.
  }

  function complete(immediate) {
    if (completing) return;
    completing = true;
    dwellItem = null;
    hideArc();
    stageRoot.classList.add('is-done');
    padRoot.classList.add('is-done');
    captionHint.textContent = TEXT_DONE;
    if (immediate) { finish(); return; }
    holdTimer = win.setTimeout(finish, HOLD_MS);
  }

  function markFound(it, quiet) {
    if (it.found) return;
    it.found = true;
    foundCount += 1;
    if (it.node) it.node.classList.add('is-found');
    addPin(it, 'is-found');
    if (it.spark) { it.spark.remove(); it.spark = null; }
    if (it.chip) {
      it.chip.classList.add('is-on');
      it.chip.firstChild.textContent = '✓';
      it.chip.lastChild.textContent = it.label;
    }
    const tag = tags[foundCount - 1];
    if (tag) {
      tag.lastElementChild.textContent = it.label;
      fitLabel(tag);
      tag.classList.add('is-on');
    }
    padRoot.classList.add('is-started');
    if (!quiet) {
      sfx('glass');
      hap('success');
      say(it.note);
      pulse();
    }
    if (foundCount >= targets.length) complete(!!quiet);
  }

  function decoySeen(it) {
    it.said = true;
    if (it.node) it.node.classList.add('is-dismissed');
    if (!it.pin) it.pin = addPin(it, 'is-decoy');
    sfx('tick');
    hap('light');
    say(it.note);
  }

  function detect(dt) {
    let inside = null;
    for (let i = 0; i < items.length; i += 1) {
      const it = items[i];
      if (it.found) continue;
      if (Math.hypot(pos.x - it.x, pos.y - it.y) < it.r) { inside = it; break; }
    }
    if (inside !== dwellItem) {
      if (dwellItem && dwellItem.kind === 'decoy') dwellItem.said = false;   // 떠났다 돌아오면 다시 말한다
      dwellItem = inside;
      dwellT = 0;
      hideArc();
    }
    if (!inside || inside.said) return;
    dwellT += dt;
    if (dwellT >= DWELL_S) {
      hideArc();
      if (inside.kind === 'target') { dwellItem = null; dwellT = 0; markFound(inside, false); }
      else decoySeen(inside);
      return;
    }
    showArc(inside, dwellT / DWELL_S);
  }

  // 아직 못 찾은 흔적 가까이에서는 테가 아주 조금 떨고, 가까울수록 잦게 똑딱인다.
  function warmth(now) {
    let heat = 0;
    let onTop = false;
    if (pointerId !== null && armed && !completing) {
      for (let i = 0; i < targets.length; i += 1) {
        const it = targets[i];
        if (it.found) continue;
        const d = Math.hypot(pos.x - it.x, pos.y - it.y);
        if (d < it.r) { heat = 1; onTop = true; break; }
        if (d < it.r * NEAR) heat = Math.max(heat, (it.r * NEAR - d) / (it.r * (NEAR - 1)));
      }
    }
    if (heat <= 0) {
      if (trembling) { trembling = false; rim.style.transform = ''; engrave.style.transform = ''; }
      return;
    }
    if (!reduced && frameNo % 2 === 0) {
      const amp = 0.25 + heat * 0.4;
      const t = 'translate3d(' + ((Math.random() - 0.5) * 2 * amp).toFixed(2) + 'px,' + ((Math.random() - 0.5) * 2 * amp).toFixed(2) + 'px,0)';
      rim.style.transform = t;
      engrave.style.transform = t;
      trembling = true;
    }
    if (!onTop && now - lastTickAt >= 1000 - heat * 500) {
      lastTickAt = now;
      sfx('tick');
      hap('tick');
    }
  }

  // ── 프레임 ──────────────────────────────────────────────────────────────────────────────────
  function busy() {
    if (pointerId !== null) return true;
    if (Math.abs(aim.x - pos.x) > 1e-4 || Math.abs(aim.y - pos.y) > 1e-4) return true;
    if (armed && !completing && dwellItem && !dwellItem.said) return true;
    return trembling;
  }

  function frame(now) {
    raf = 0;
    if (destroyed) return;
    const dt = clamp((now - lastT) / 1000, 0.001, 0.1);
    lastT = now;
    frameNo += 1;
    const k = reduced ? 1 : 1 - Math.exp(-dt / GLIDE_S);
    pos.x += (aim.x - pos.x) * k;
    pos.y += (aim.y - pos.y) * k;
    if (Math.abs(aim.x - pos.x) < 2e-4 && Math.abs(aim.y - pos.y) < 2e-4) { pos.x = aim.x; pos.y = aim.y; }
    render();
    if (armed && !completing) detect(dt);
    warmth(now);
    if (!destroyed && busy()) raf = win.requestAnimationFrame(frame);
  }

  function wake() {
    if (raf || destroyed) return;
    lastT = win.performance.now();
    raf = win.requestAnimationFrame(frame);
  }

  // ── 입력 (Pointer Events) ───────────────────────────────────────────────────────────────────
  function toSurface(e) {
    const rc = plateRect || plate.getBoundingClientRect();
    const w = rc.width || 1;
    const h = rc.height || 1;
    return { x: clamp((e.clientX - rc.left) / w, 0, 1), y: clamp((e.clientY - rc.top) / h, 0, 1) };
  }

  function setAim(x, y) {
    aim.x = clamp(x, 0.03, 0.97);
    aim.y = clamp(y, 0.03, 0.97);
  }

  function onDown(e) {
    if (destroyed || pointerId !== null) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    pointerId = e.pointerId;
    try { padRoot.setPointerCapture(e.pointerId); } catch (err) { /* 잡지 못해도 움직임은 받는다 */ }
    plateRect = plate.getBoundingClientRect();
    const f = toSurface(e);
    off.x = 0;
    off.y = 0;
    speed = 600;
    last.x = f.x;
    last.y = f.y;
    last.t = e.timeStamp;
    setAim(f.x, f.y);                // 손가락이 닿은 곳으로 곧장 간다(절대 대응)
    armed = true;
    padRoot.classList.add('is-down');
    hap('light');
    if (e.cancelable) e.preventDefault();
    wake();
  }

  function onMove(e) {
    if (destroyed || e.pointerId !== pointerId) return;
    const f = toSurface(e);
    const dx = f.x - last.x;
    const dy = f.y - last.y;
    const dtMs = Math.max(1, e.timeStamp - last.t);
    const v = (Math.hypot(dx, dy) * platePx * 1000) / dtMs;
    speed = speed * 0.6 + v * 0.4;
    // 빠르게 움직이면 손가락 자리를 그대로 따르고, 천천히 끌면 절반쯤만 움직여 세밀하게 맞춘다.
    const fast = clamp((speed - 36) / 190, 0, 1);
    const gain = 0.5 + 0.5 * fast * fast * (3 - 2 * fast);
    off.x -= dx * (1 - gain);
    off.y -= dy * (1 - gain);
    off.x *= 1 - 0.3 * fast;
    off.y *= 1 - 0.3 * fast;
    const m = Math.hypot(off.x, off.y);
    if (m > 0.1) { off.x *= 0.1 / m; off.y *= 0.1 / m; }
    last.x = f.x;
    last.y = f.y;
    last.t = e.timeStamp;
    setAim(f.x + off.x, f.y + off.y);
    if (e.cancelable) e.preventDefault();
    wake();
  }

  function onUp(e) {
    if (e.pointerId !== pointerId) return;
    pointerId = null;
    try { padRoot.releasePointerCapture(e.pointerId); } catch (err) { /* 이미 놓였다 */ }
    padRoot.classList.remove('is-down');
    wake();                          // 마지막 자리에 머문다. 남은 미끄러짐과 판정을 마저 돌린다.
  }

  function onContext(e) { e.preventDefault(); }

  padRoot.addEventListener('pointerdown', onDown);
  padRoot.addEventListener('pointermove', onMove);
  padRoot.addEventListener('pointerup', onUp);
  padRoot.addEventListener('pointercancel', onUp);
  padRoot.addEventListener('lostpointercapture', onUp);
  padRoot.addEventListener('contextmenu', onContext);

  // ── 크기 변화(회전·주소창) ──────────────────────────────────────────────────────────────────
  function queueLayout() {
    if (destroyed || layoutRaf) return;
    layoutRaf = win.requestAnimationFrame(() => { layoutRaf = 0; layout(); });
  }
  let observer = null;
  if (typeof win.ResizeObserver === 'function') {
    observer = new win.ResizeObserver(queueLayout);
    observer.observe(pad);
    observer.observe(stage);
  }
  win.addEventListener('resize', queueLayout);

  layout();

  // ── 손잡이 ──────────────────────────────────────────────────────────────────────────────────
  function destroy() {
    if (destroyed) return;
    destroyed = true;
    if (raf) win.cancelAnimationFrame(raf);
    if (layoutRaf) win.cancelAnimationFrame(layoutRaf);
    if (holdTimer) win.clearTimeout(holdTimer);
    raf = 0;
    layoutRaf = 0;
    holdTimer = 0;
    if (observer) observer.disconnect();
    observer = null;
    win.removeEventListener('resize', queueLayout);
    padRoot.removeEventListener('pointerdown', onDown);
    padRoot.removeEventListener('pointermove', onMove);
    padRoot.removeEventListener('pointerup', onUp);
    padRoot.removeEventListener('pointercancel', onUp);
    padRoot.removeEventListener('lostpointercapture', onUp);
    padRoot.removeEventListener('contextmenu', onContext);
    if (pointerId !== null) {
      try { padRoot.releasePointerCapture(pointerId); } catch (err) { /* 이미 놓였다 */ }
      pointerId = null;
    }
    if (stageRoot.parentNode) stageRoot.parentNode.removeChild(stageRoot);
    if (padRoot.parentNode) padRoot.parentNode.removeChild(padRoot);
  }

  // 자동 플레이 QA용: 모든 흔적을 찾은 상태로 만들고 정상 성공 경로를 탄다(숨 고르기만 생략).
  function debugSolve() {
    if (destroyed || solved) return;
    targets.forEach((it) => { if (!destroyed && !it.found) markFound(it, true); });
    if (destroyed || solved) return;
    if (holdTimer) { win.clearTimeout(holdTimer); holdTimer = 0; }
    completing = true;
    finish();
  }

  return { destroy, debugSolve };
}
