// 물건(obj)·문서(doc) 모티프의 절차적 SVG 그림.
// 비트맵 없이 먹·고한지·황동·주홍만으로 그린다. 빛은 왼쪽 위의 촛불 하나.
// src/engine/art.js가 이 모듈을 가져다 액자·배경·캡션을 씌운다. DOM을 만지지 않는 순수 문자열 모듈이다.
//
//   ITEM_MOTIFS[name](c, v) → 200×200 상자 안에 그린 SVG 안쪽 마크업(문자열)
//     c  팔레트 { ink, ink2, ink3, hanji, hanjiDim, vermilion, vermilionBright, brass, brassDim, teal, tealLight }
//     v  변주 { seed:[0,1), flip:boolean, tilt:-6..6(도), wear:0..1 }  — 같은 v면 같은 문자열
//   <svg> 래퍼, <defs>, id, 필터, 외부 참조를 쓰지 않는다. 음영은 반투명 겹침과 선으로만 만든다.

export const ITEM_MOTIF_NAMES = {
  obj: [
    'chest', 'clock', 'pocketwatch', 'loupe', 'scale', 'prism', 'telescope', 'wax_seal', 'hairpin', 'pill',
    'pillbox', 'needle', 'drawer', 'book', 'scroll', 'letter', 'blank_paper', 'burnt_paper', 'inkstone', 'shard',
    'shroud', 'thread', 'key', 'lock', 'candle', 'lamp', 'globe', 'cross', 'cup', 'bowl',
    'brush', 'seal_stamp', 'safe', 'lantern', 'cat', 'rooster', 'beacon', 'coffin', 'bell', 'tag', 'vial', 'sophora',
  ],
  doc: ['sillok', 'ilgi', 'muwonrok', 'prescription', 'memo', 'sacho', 'latin_letter', 'petition', 'ledger', 'diagram'],
};

export const ITEM_MOTIFS = (() => {
  const PAL = {
    ink: '#0A0A0C', ink2: '#131316', ink3: '#1C1C21', hanji: '#E8DFCE', hanjiDim: '#B9AE99',
    vermilion: '#9E2A2B', vermilionBright: '#C4403D', brass: '#D4A359', brassDim: '#8A6A38',
    teal: '#1E2D2F', tealLight: '#35504F',
  };
  const DEG = Math.PI / 180;

  // ── 수와 난수 ─────────────────────────────────────────────────────────────────────────────────
  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  const numOr = (x, d) => (typeof x === 'number' && isFinite(x) ? x : d);
  const n = (x) => { const q = Math.round(x * 10) / 10; return q === 0 ? '0' : String(q); };
  const n2 = (x) => { const q = Math.round(x * 100) / 100; return q === 0 ? '0' : String(q); };

  function hash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  // 모티프 하나를 그릴 때 쓰는 도구 묶음: 팔레트, 결정적 난수, 변주 값.
  function kit(c, v, name) {
    const o = v || {};
    const seed = clamp(numOr(o.seed, 0.5), 0, 0.999999);
    return {
      c: Object.assign({}, PAL, c || {}),
      r: rng((Math.floor(seed * 4294967296) ^ hash(name)) >>> 0),
      seed,
      flip: !!o.flip,
      tilt: clamp(numOr(o.tilt, 0), -6, 6),
      wear: clamp(numOr(o.wear, 0.4), 0, 1),
    };
  }

  // ── SVG 조각 ──────────────────────────────────────────────────────────────────────────────────
  // fill·stroke는 '#색' 또는 ['#색', 불투명도].
  function paint(fill, stroke, sw) {
    let s = '';
    if (fill) s += typeof fill === 'string' ? ' fill="' + fill + '"' : ' fill="' + fill[0] + '" fill-opacity="' + n2(fill[1]) + '"';
    if (stroke) {
      s += typeof stroke === 'string' ? ' stroke="' + stroke + '"' : ' stroke="' + stroke[0] + '" stroke-opacity="' + n2(stroke[1]) + '"';
      s += ' stroke-width="' + n2(sw === undefined ? 1.5 : sw) + '"';
    }
    return s;
  }
  const tail = (x) => (x ? ' ' + x : '') + '/>';
  const P = (d, fill, stroke, sw, x) => '<path d="' + d + '"' + paint(fill, stroke, sw) + tail(x);
  const R = (x, y, w, h, rx, fill, stroke, sw, ex) => '<rect x="' + n(x) + '" y="' + n(y) + '" width="' + n(w) + '" height="' + n(h) + '"' +
    (rx ? ' rx="' + n(rx) + '"' : '') + paint(fill, stroke, sw) + tail(ex);
  const C = (cx, cy, rad, fill, stroke, sw, ex) => '<circle cx="' + n(cx) + '" cy="' + n(cy) + '" r="' + n(rad) + '"' + paint(fill, stroke, sw) + tail(ex);
  const E = (cx, cy, rx, ry, fill, stroke, sw, ex) => '<ellipse cx="' + n(cx) + '" cy="' + n(cy) + '" rx="' + n(rx) + '" ry="' + n(ry) + '"' +
    paint(fill, stroke, sw) + tail(ex);
  const L = (x1, y1, x2, y2, stroke, sw, ex) => P('M' + n(x1) + ' ' + n(y1) + 'L' + n(x2) + ' ' + n(y2), null, stroke, sw, ex);
  const G = (tr, s) => '<g transform="' + tr + '">' + s + '</g>';
  const F = (d, base, over, stroke, sw) => P(d, base) + P(d, over, stroke, sw);     // 바탕색 + 반투명 덧칠 + 윤곽
  const rot = (a, x, y) => 'transform="rotate(' + n(a) + ' ' + n(x) + ' ' + n(y) + ')"';
  const BUTT = 'stroke-linecap="butt"';

  const poly = (pts) => pts.map((q, i) => (i ? 'L' : 'M') + n(q[0]) + ' ' + n(q[1])).join('') + 'Z';
  // 점들을 부드럽게 잇는 닫힌 곡선
  function smooth(pts) {
    const m = pts.length;
    const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const s0 = mid(pts[m - 1], pts[0]);
    let d = 'M' + n(s0[0]) + ' ' + n(s0[1]);
    for (let i = 0; i < m; i++) {
      const e = mid(pts[i], pts[(i + 1) % m]);
      d += 'Q' + n(pts[i][0]) + ' ' + n(pts[i][1]) + ' ' + n(e[0]) + ' ' + n(e[1]);
    }
    return d + 'Z';
  }
  // 울퉁불퉁한 덩어리(밀랍, 얼룩, 찌꺼기)
  function blob(cx, cy, rx, ry, r, count, jit) {
    const pts = [];
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2, q = 1 + (r() - 0.5) * 2 * jit;
      pts.push([cx + Math.cos(a) * rx * q, cy + Math.sin(a) * ry * q]);
    }
    return smooth(pts);
  }
  // 손으로 뜬 종이의 가장자리
  function deckle(pts, r, amp, step) {
    let d = '';
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
      const m = Math.max(1, Math.round(len / step));
      d += (i ? 'L' : 'M') + n(a[0]) + ' ' + n(a[1]);
      for (let j = 1; j < m; j++) {
        const t = j / m, q = (r() - 0.5) * 2 * amp;
        d += 'L' + n(a[0] + dx * t - (dy / len) * q) + ' ' + n(a[1] + dy * t + (dx / len) * q);
      }
    }
    return d + 'Z';
  }
  function fibres(p, r, x, y, w, h, count) {
    let d = '';
    for (let i = 0; i < count; i++) {
      const a = r() * Math.PI, len = 2 + r() * 4;
      d += 'M' + n(x + r() * w) + ' ' + n(y + r() * h) + 'l' + n(Math.cos(a) * len) + ' ' + n(Math.sin(a) * len);
    }
    return d ? P(d, null, [p.hanjiDim, 0.6], 0.6) : '';
  }
  function scuffs(p, r, x, y, w, h, count) {
    let d = '';
    for (let i = 0; i < count; i++) {
      const len = 3 + r() * 7;
      d += 'M' + n(x + r() * w) + ' ' + n(y + r() * h) + 'l' + n(len) + ' ' + n(-len * (0.3 + r() * 0.5));
    }
    return d ? P(d, null, [p.hanji, 0.2], 0.6) : '';
  }
  function specks(r, x, y, w, h, count, fill, size) {
    let s = '';
    for (let i = 0; i < count; i++) s += C(x + r() * w, y + r() * h, (size || 0.8) * (0.6 + r() * 0.8), fill);
    return s;
  }
  const shadowE = (p, cx, cy, rx, ry) => E(cx, cy, rx, ry, [p.ink, 0.5]) + E(cx, cy, rx * 0.66, ry * 0.6, [p.ink, 0.45]);

  // 한자를 닮은 짧은 획 묶음 하나(가운데 x, 위 y, 크기 s)
  function glyph(x, y, s, r) {
    const h = s / 2;
    let d = '';
    if (r() < 0.8) d += 'M' + n(x - h * (0.6 + r() * 0.4)) + ' ' + n(y + s * 0.12 * r()) + 'h' + n(s * (0.6 + r() * 0.4));
    if (r() < 0.75) d += 'M' + n(x + (r() - 0.5) * h) + ' ' + n(y) + 'v' + n(s * (0.7 + r() * 0.3));
    if (r() < 0.6) d += 'M' + n(x - h * 0.8) + ' ' + n(y + s * (0.42 + r() * 0.16)) + 'h' + n(s * 0.8);
    if (r() < 0.45) d += 'M' + n(x - h * 0.1) + ' ' + n(y + s * 0.4) + 'l' + n(-h * 0.9) + ' ' + n(s * 0.55);
    if (r() < 0.45) d += 'M' + n(x + h * 0.1) + ' ' + n(y + s * 0.4) + 'l' + n(h * 0.9) + ' ' + n(s * 0.55);
    if (r() < 0.35) d += 'M' + n(x - h) + ' ' + n(y + s * 0.96) + 'h' + n(s);
    if (!d) d = 'M' + n(x - h * 0.5) + ' ' + n(y + h) + 'h' + n(h);
    return d;
  }
  // 세로쓰기 한 줄
  function column(x, y0, y1, s, r) {
    let d = '';
    for (let y = y0; y + s <= y1 + 0.01; y += s * 1.32) d += glyph(x, y, s, r);
    return d;
  }
  // 흘려 쓴 세로 한 줄(초서)
  function cursive(x, y0, y1, r, amp) {
    let d = 'M' + n(x) + ' ' + n(y0), y = y0, side = 1;
    while (y < y1) {
      if (r() < 0.16) { y += 2.5; d += 'M' + n(x + (r() - 0.5) * amp) + ' ' + n(y); }
      const dy = 2.4 + r() * 3.8, ex = x + (r() - 0.5) * amp * 0.7;
      d += 'Q' + n(x + side * amp * (0.5 + r())) + ' ' + n(y + dy * 0.5) + ' ' + n(ex) + ' ' + n(y + dy);
      y += dy; side = -side;
    }
    return d;
  }
  // 가로로 흘려 쓴 서양 글씨 한 줄
  function scrawl(x0, x1, y, r, amp) {
    let d = '', x = x0;
    while (x < x1 - 5) {
      const end = Math.min(x1, x + 6 + r() * 15);
      let up = true;
      d += 'M' + n(x) + ' ' + n(y);
      while (x < end) {
        const dx = 1.6 + r() * 1.5, tall = r() < 0.15;
        d += 'q' + n(dx * 0.5) + ' ' + n((up ? -1 : 0.7) * amp * (tall ? 2.6 : 0.6 + r() * 0.6)) + ' ' + n(dx) + ' 0';
        x += dx; up = !up;
      }
      x += 2.6 + r() * 2.4;
    }
    return d;
  }

  // 불꽃과 빛무리
  function flame(p, x, y, h, lean) {
    const tear = (s, hh) => {
      const w = h * 0.3 * s, tx = x + lean * (hh / h);
      return 'M' + n(x) + ' ' + n(y) + 'C' + n(x - w * 1.3) + ' ' + n(y - hh * 0.1) + ' ' + n(x - w) + ' ' + n(y - hh * 0.52) + ' ' + n(tx) + ' ' + n(y - hh) +
        'C' + n(x + w) + ' ' + n(y - hh * 0.52) + ' ' + n(x + w * 1.3) + ' ' + n(y - hh * 0.1) + ' ' + n(x) + ' ' + n(y) + 'Z';
    };
    return P(tear(1, h), [p.brass, 0.95]) + P(tear(0.6, h * 0.72), p.hanji) + E(x, y - h * 0.06, h * 0.11, h * 0.05, [p.tealLight, 0.85]);
  }
  function glow(p, x, y, rad) {
    return C(x, y, rad, [p.brass, 0.05]) + C(x, y, rad * 0.74, [p.brass, 0.06]) + C(x, y, rad * 0.5, [p.brass, 0.09]) + C(x, y, rad * 0.28, [p.hanji, 0.12]);
  }

  // 종이 한 장: 그림자 + 바탕 + 세월 + 섬유
  function sheet(k, x, y, w, h, o) {
    const q = o || {}, p = k.c;
    const d = deckle([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], k.r, 0.7, 9);
    let s = G('translate(4 5)', P(d, [p.ink, 0.5]));
    s += P(d, [p.hanji, q.op || 0.9], [p.hanjiDim, 0.9], 0.8);
    s += R(x + 3, y + 3, w - 6, h - 6, 2, null, [p.brassDim, 0.1 + k.wear * 0.08], 5);
    s += fibres(p, k.r, x + 5, y + 5, w - 10, h - 10, q.fib === undefined ? 10 : q.fib);
    return s;
  }

  // 마무리: 기울임·뒤집기·바닥 그림자를 씌운다.
  //   o.rot 기본 회전(도), o.tilt v.tilt에 곱할 비율(서 있는 물건은 작게), o.px·o.py 회전축, o.flip 뒤집기를 허용하는가
  function done(k, shadow, body, o) {
    const q = o || {};
    const a = (q.rot || 0) + k.tilt * (q.tilt === undefined ? 1 : q.tilt);
    let s = Math.abs(a) > 0.05 ? G('rotate(' + n(a) + ' ' + n(q.px === undefined ? 100 : q.px) + ' ' + n(q.py === undefined ? 100 : q.py) + ')', body) : body;
    s = (shadow || '') + s;
    if (q.flip && k.flip) s = G('translate(200 0) scale(-1 1)', s);
    return '<g fill="none" stroke-linecap="round" stroke-linejoin="round">' + s + '</g>';
  }

  const M = {};

  // ══════════════════════════════════════════ 물건 ══════════════════════════════════════════

  // 쇠띠를 두른 나무 궤짝. 황동 앞바탕과 뻗침대, 이음매에 붙인 봉인 종이.
  M.chest = (c, v) => {
    const k = kit(c, v, 'chest'), p = k.c, r = k.r;
    let s = F('M36 78L54 62H170L152 78Z', p.ink3, [p.hanji, 0.15], p.brass, 1.6);
    s += P('M152 78L170 62V130L152 146Z', p.ink2, p.brassDim, 1.6) + L(152, 95, 170, 79, p.brassDim, 1.1);
    s += R(36, 78, 116, 68, 1.5, p.ink3, p.brass, 2) + R(37, 79, 114, 66, 1, [p.brassDim, 0.3]);
    let g = '';
    for (let i = 0; i < 5; i++) g += 'M' + n(40 + r() * 24) + ' ' + n(102 + i * 9 + r() * 3) + 'h' + n(28 + r() * 54);
    s += P(g, null, [p.brassDim, 0.5], 0.9);
    s += R(36, 95, 116, 3.5, 0, [p.ink, 0.45]) + L(36, 95, 152, 95, p.brass, 1.4);
    [54, 124].forEach((x) => {
      s += P('M' + x + ' 78L' + (x + 18) + ' 62h10L' + (x + 10) + ' 78Z', p.teal, p.tealLight, 1.1);
      s += R(x, 78, 10, 68, 0, p.teal, p.tealLight, 1.2);
      [85, 103, 121, 138].forEach((y) => { s += C(x + 5, y, 1.5, [p.hanjiDim, 0.85]); });
    });
    s += P('M36 78h13l-13 13ZM152 78h-13l13 13ZM36 146h13l-13 -13ZM152 146h-13l13 -13Z', [p.brass, 0.7], p.brass, 1);
    s += C(94, 116, 13, p.ink3, p.brass, 1.6) + C(94, 116, 12.2, [p.brass, 0.5]) + C(94, 116, 9.5, null, [p.brassDim, 0.9], 0.8);
    s += R(89.5, 82, 9, 31, 2.5, p.brassDim, p.brass, 1.4) + R(91.6, 102, 4.8, 7, 1.5, p.ink) + C(94, 105.5, 2.6, null, p.brass, 1.3);
    s += C(94, 120.5, 2, p.ink) + P('M94 120.5l-1.6 5h3.2Z', p.ink);
    const sx = 105 + r() * 7;
    s += G('rotate(' + n(-7 + r() * 14) + ' ' + n(sx + 5) + ' 95)',
      R(sx, 85, 10, 21, 0.5, [p.hanji, 0.88]) + R(sx + 2, 91.5, 6, 6, 0.5, [p.vermilion, 0.95]) + L(sx + 1.5, 95.2, sx + 8.5, 95.2, [p.ink, 0.35], 0.6));
    s += P('M158 103q7 5 0 15', null, p.brassDim, 1.8);
    s += L(38, 79.2, 150, 79.2, [p.hanji, 0.45], 1) + L(37.6, 81, 37.6, 143, [p.hanji, 0.28], 1) + L(57, 63.2, 167, 63.2, [p.hanji, 0.3], 0.8);
    s += R(36, 134, 116, 12, 0, [p.ink, 0.28]);
    s += scuffs(p, r, 40, 100, 100, 40, Math.round(k.wear * 6));
    s += R(40, 146, 13, 5, 1, p.ink2, p.brassDim, 1) + R(135, 146, 13, 5, 1, p.ink2, p.brassDim, 1);
    return done(k, shadowE(p, 104, 153, 76, 7), s, { tilt: 0.25, py: 150 });
  };

  // 17세기 서양 황동 자명종(랜턴 시계). 바늘은 하나, 머리에 종. 유리에 금, 모서리에 피.
  M.clock = (c, v) => {
    const k = kit(c, v, 'clock'), p = k.c, r = k.r;
    const cx = 100, cy = 110;
    let s = P('M63 60Q78 26 100 29Q122 26 137 60', null, p.brassDim, 1.6);
    s += F('M73 66C73 37 127 37 127 66Z', p.ink3, [p.brass, 0.4], p.brass, 1.8);
    s += P('M79 60C80 48 88 42 97 41', null, [p.hanji, 0.6], 1.4) + P('M111 43C121 47 125 56 125.5 65H113C114 56 114 50 111 43Z', [p.ink, 0.35]);
    s += L(100, 38, 100, 31, p.brass, 2) + C(100, 27.5, 3.2, p.brassDim, p.brass, 1.2);
    s += R(66, 70, 68, 80, 1, p.ink3, p.brass, 1.8) + R(67, 71, 66, 78, 0.5, [p.brassDim, 0.34]);
    s += R(60, 65, 80, 6, 1.5, p.brassDim, p.brass, 1.4) + R(60, 148, 80, 6, 1.5, p.brassDim, p.brass, 1.4);
    [63, 137].forEach((x) => {
      s += R(x - 3, 71, 6, 77, 1, p.ink3, p.brass, 1.3) + R(x - 3, 71, 6, 77, 1, [p.brass, 0.42]);
      s += P('M' + (x - 3.5) + ' 65q3.5 -11 7 0Z', p.brassDim, p.brass, 1.2) + C(x, 54.5, 2.2, p.brass);
      s += P('M' + (x - 4) + ' 154h8l-1.5 6h-5Z', p.brassDim, p.brass, 1.2);
    });
    s += L(61.2, 73, 61.2, 146, [p.hanji, 0.45], 0.9);
    // 문자반
    s += C(cx, cy, 30, p.ink2, p.brass, 2) + C(cx, cy, 29, [p.brass, 0.17]) + C(cx, cy, 21.5, null, p.brassDim, 1) + C(cx, cy, 9, null, [p.brassDim, 0.9], 0.8);
    const marks = [3, 1, 2, 3, 2, 1, 2, 3, 3, 2, 1, 2];
    let t = '';
    for (let i = 0; i < 12; i++) {
      for (let j = 0; j < marks[i]; j++) {
        const a = (i * 30 - 90 + (j - (marks[i] - 1) / 2) * 4.6) * DEG;
        t += 'M' + n(cx + Math.cos(a) * 23.6) + ' ' + n(cy + Math.sin(a) * 23.6) + 'L' + n(cx + Math.cos(a) * 28) + ' ' + n(cy + Math.sin(a) * 28);
      }
    }
    s += P(t, null, [p.hanji, 0.8], 1);
    let petals = '';
    for (let i = 0; i < 6; i++) { const a = i * 60 * DEG; petals += 'M' + cx + ' ' + cy + 'L' + n(cx + Math.cos(a) * 8) + ' ' + n(cy + Math.sin(a) * 8); }
    s += P(petals, null, [p.brassDim, 0.9], 0.8);
    // 하나뿐인 바늘: II와 III 사이, 사분의 삼 자리
    const ha = (82.5 - 90) * DEG, hx = Math.cos(ha), hy = Math.sin(ha);
    s += L(cx - hx * 7, cy - hy * 7, cx + hx * 19, cy + hy * 19, p.hanji, 1.9);
    s += P('M' + n(cx + hx * 22.5) + ' ' + n(cy + hy * 22.5) + 'L' + n(cx + hx * 16 - hy * 3) + ' ' + n(cy + hy * 16 + hx * 3) + 'L' + n(cx + hx * 16 + hy * 3) + ' ' + n(cy + hy * 16 - hx * 3) + 'Z', p.hanji);
    s += C(cx, cy, 2.8, p.brass, p.ink, 0.8);
    // 유리의 금
    const kx = 84 + r() * 8, ky = 90 + r() * 6;
    s += P('M' + n(kx) + ' ' + n(ky) + 'l' + n(7 + r() * 3) + ' ' + n(9 + r() * 3) + 'l' + n(-2 + r() * 2) + ' ' + n(7) + 'l' + n(8 + r() * 4) + ' ' + n(10 + r() * 4) +
      'M' + n(kx + 8) + ' ' + n(ky + 10.5) + 'l' + n(9 + r() * 4) + ' ' + n(-3 - r() * 3), null, [p.hanji, 0.5], 0.7);
    s += P('M80 96A26 26 0 0 1 96 85', null, [p.hanji, 0.32], 1.6);
    // 모서리의 피
    s += P(blob(70.5, 145, 5.5 + k.wear * 2, 4.4, r, 9, 0.25), [p.vermilion, 0.92]) + P('M68.5 148q-1.2 6 0.6 11', null, [p.vermilion, 0.85], 1.5) + C(76, 140.5, 1, [p.vermilion, 0.8]);
    return done(k, shadowE(p, 100, 161, 48, 6), s, { tilt: 0.3, py: 158 });
  };

  // 황동 북 모양 회중시계와 사슬.
  M.pocketwatch = (c, v) => {
    const k = kit(c, v, 'pocketwatch'), p = k.c, r = k.r;
    const cx = 92, cy = 108, rx = 44, ry = 36;
    const bez = (a, b, c2, d, t) => { const u = 1 - t; return [u * u * u * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * c2[0] + t * t * t * d[0], u * u * u * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * c2[1] + t * t * t * d[1]]; };
    const segs = [
      [[cx + 6, 54], [130 + r() * 8, 34 + r() * 6], [172, 62 + r() * 8], [158, 98]],
      [[158, 98], [148, 124 + r() * 8], [174, 134], [164 + r() * 4, 160]],
    ];
    let s = '';
    segs.forEach((g) => {
      for (let i = 1; i <= 11; i++) {
        const a = bez(g[0], g[1], g[2], g[3], i / 11), b = bez(g[0], g[1], g[2], g[3], Math.min(1, i / 11 + 0.02));
        const ang = Math.atan2(b[1] - a[1], b[0] - a[0]) / DEG;
        s += i % 2 ? E(a[0], a[1], 3.3, 1.9, null, p.brass, 1.1, rot(ang, a[0], a[1])) : E(a[0], a[1], 2.6, 0.7, p.brassDim, p.brassDim, 0.8, rot(ang, a[0], a[1]));
      }
    });
    // 옆벽
    const wall = 'M' + (cx - rx) + ' ' + cy + 'v13a' + rx + ' ' + ry + ' 0 0 0 ' + (rx * 2) + ' 0v-13a' + rx + ' ' + ry + ' 0 0 1 ' + (-rx * 2) + ' 0Z';
    s += F(wall, p.ink3, [p.brassDim, 0.5], p.brass, 1.8);
    let hatch = '';
    for (let a = 18; a <= 162; a += 9) hatch += 'M' + n(cx + Math.cos(a * DEG) * rx) + ' ' + n(cy + Math.sin(a * DEG) * ry + 3.5) + 'v6.5';
    s += P(hatch, null, [p.brass, 0.55], 0.9);
    s += P('M' + (cx + 8) + ' ' + (cy + ry + 13) + 'a' + rx + ' ' + ry + ' 0 0 0 ' + (rx - 8) + ' ' + (-ry) + 'v-10a' + rx + ' ' + ry + ' 0 0 1 ' + (-rx + 8) + ' ' + (ry - 3) + 'Z', [p.ink, 0.3]);
    // 고리
    s += R(cx - 5, cy - ry - 9, 10, 10, 2, p.brassDim, p.brass, 1.4) + C(cx, cy - ry - 16, 7.5, null, p.brass, 2.4);
    // 윗면과 문자반
    s += E(cx, cy, rx, ry, p.ink3, p.brass, 2) + E(cx, cy, rx - 1, ry - 1, [p.brass, 0.42]);
    s += E(cx, cy, 37, 30, null, p.brass, 1.2) + E(cx, cy, 33.5, 27, p.ink2, p.brassDim, 0.9) + E(cx, cy, 33.5, 27, [p.hanji, 0.1]);
    let t = '';
    for (let i = 0; i < 12; i++) {
      const a = (i * 30 - 90) * DEG, q = i % 3 === 0 ? 0.74 : 0.82;
      t += 'M' + n(cx + Math.cos(a) * 31 * q) + ' ' + n(cy + Math.sin(a) * 25 * q) + 'L' + n(cx + Math.cos(a) * 31) + ' ' + n(cy + Math.sin(a) * 25);
    }
    s += P(t, null, [p.hanji, 0.8], 1.1) + E(cx, cy, 16, 13, null, [p.brassDim, 0.9], 0.8);
    const ha = (30 + r() * 300 - 90) * DEG;
    s += L(cx - Math.cos(ha) * 6, cy - Math.sin(ha) * 5, cx + Math.cos(ha) * 22, cy + Math.sin(ha) * 17.5, p.hanji, 1.8) + C(cx, cy, 2.8, p.brass, p.ink, 0.8);
    s += P('M' + (cx - 38) + ' ' + (cy - 14) + 'A' + rx + ' ' + ry + ' 0 0 1 ' + (cx - 6) + ' ' + (cy - ry + 1.2), null, [p.hanji, 0.65], 1.3);
    s += scuffs(p, r, cx - 30, cy - 4, 50, 24, Math.round(k.wear * 4));
    return done(k, shadowE(p, cx + 6, 161, 50, 6.5), s, { tilt: 0.6 });
  };

  // 접이식 황동 테 확대경.
  M.loupe = (c, v) => {
    const k = kit(c, v, 'loupe'), p = k.c, r = k.r;
    let s = C(88, 92, 37, [p.ink, 0.45]) + C(138, 142, 28, [p.ink, 0.45]);
    // 덮개(집)
    s += C(134, 136, 27, p.ink3, p.brass, 2) + C(134, 136, 26, [p.brassDim, 0.42]) + C(134, 136, 20.5, null, [p.brassDim, 0.95], 1);
    let star = '';
    for (let i = 0; i < 8; i++) { const a = (i * 45 + 22) * DEG; star += 'M' + n(134 + Math.cos(a) * 5) + ' ' + n(136 + Math.sin(a) * 5) + 'L' + n(134 + Math.cos(a) * 15) + ' ' + n(136 + Math.sin(a) * 15); }
    s += P(star, null, [p.brassDim, 0.9], 0.9) + C(134, 136, 4.2, null, p.brassDim, 0.9);
    s += P('M152 155A27 27 0 0 0 160 128A32 32 0 0 1 152 155Z', [p.ink, 0.45]) + P('M112 124A27 27 0 0 1 124 111', null, [p.hanji, 0.4], 1.2);
    // 축
    s += C(113, 115, 8.5, p.brassDim, p.brass, 1.5);
    // 알
    s += C(84, 86, 31, [p.tealLight, 0.26]);
    s += P('M62 100l14 -9M70 108l20 -13M84 110l16 -10', null, [p.hanji, 0.16], 2.6);
    s += C(84, 86, 34, null, p.brassDim, 5.4) + C(84, 86, 36.6, null, p.brass, 1.3) + C(84, 86, 31.4, null, p.brass, 1.1);
    s += P('M61.5 78A24 24 0 0 1 77 63', null, [p.hanji, 0.85], 2.2) + P('M98 107A24 24 0 0 0 107 95', null, [p.hanji, 0.3], 1.4);
    s += P('M52 76A34 34 0 0 1 74 53.5', null, [p.hanji, 0.55], 1.2) + P('M104 113.5A34 34 0 0 0 116.5 97', null, [p.ink, 0.4], 4);
    s += C(113, 115, 3.2, p.brass, p.ink, 0.8) + L(111.2, 115, 114.8, 115, p.ink, 0.8);
    s += scuffs(p, r, 118, 122, 30, 28, Math.round(k.wear * 5));
    return done(k, '', s, { tilt: 1, px: 104, py: 106 });
  };

  // 비단 끈에 접시 둘을 매단 천칭. 한쪽에는 붉은 환, 다른 쪽에는 황동 추.
  M.scale = (c, v) => {
    const k = kit(c, v, 'scale'), p = k.c, r = k.r;
    const b = (r() - 0.5) * 7, ex = Math.cos(b * DEG) * 56, ey = Math.sin(b * DEG) * 56;
    const cord = [p.hanjiDim, 0.85];
    const pan = (x, y0, load) => {
      const py = y0 + 60;
      let q = L(x, y0 + 2, x - 20, py, cord, 0.9) + L(x, y0 + 2, x + 20, py, cord, 0.9) + L(x, y0 + 2, x + 3, py + 3, [p.hanjiDim, 0.5], 0.9);
      q += F('M' + n(x - 22) + ' ' + n(py) + 'a22 11 0 0 0 44 0Z', p.ink3, [p.brass, 0.38], p.brass, 1.6);
      q += E(x, py, 22, 4.2, p.ink2, p.brass, 1.3) + P('M' + n(x - 17) + ' ' + n(py + 4.5) + 'q4 4.5 11 5.5', null, [p.hanji, 0.5], 1);
      return q + load(x, py);
    };
    let s = F('M70 160h60l-7 -9h-46Z', p.ink3, [p.brassDim, 0.5], p.brass, 1.8) + R(85, 145.5, 30, 6, 1.5, p.brassDim, p.brass, 1.4);
    s += R(97, 66, 6, 80, 1, p.ink3, p.brass, 1.4) + R(97.6, 66, 4.8, 80, 1, [p.brass, 0.5]) + L(98.4, 70, 98.4, 142, [p.hanji, 0.45], 0.8);
    s += E(100, 88, 5.5, 2.4, p.brassDim, p.brass, 1.1) + E(100, 132, 6, 2.6, p.brassDim, p.brass, 1.1);
    s += P('M90 84Q100 89 110 84', null, p.brassDim, 1) + P('M92 84.8v2.4M96 86v2.4M100 86.5v2.6M104 86v2.4M108 84.8v2.4', null, p.brassDim, 0.7);
    s += pan(100 - ex, 60 - ey, (x, y) => C(x - 2, y - 4.6, 5.6, p.vermilion) + C(x - 3.8, y - 6.6, 1.8, [p.vermilionBright, 0.95]) + C(x - 4.3, y - 7.2, 0.7, [p.hanji, 0.8]));
    s += pan(100 + ex, 60 + ey, (x, y) => F('M' + n(x - 11) + ' ' + n(y) + 'l1.6 -9h7.4l1.6 9Z', p.ink3, [p.brass, 0.7], p.brass, 1.1) +
      F('M' + n(x + 2) + ' ' + n(y + 0.6) + 'l1.3 -6.5h5.4l1.3 6.5Z', p.ink3, [p.brass, 0.7], p.brass, 1.1));
    s += G('rotate(' + n(b) + ' 100 60)', P('M44 60Q100 51 156 60', null, p.brass, 2.8) + P('M52 58.2Q100 50.5 148 58.2', null, [p.hanji, 0.45], 0.8) +
      C(44, 60, 2.8, p.brassDim, p.brass, 1.2) + C(156, 60, 2.8, p.brassDim, p.brass, 1.2) + P('M100 56V80l-2.4 -6h4.8Z', p.brass, p.brass, 1.2));
    s += P('M95 60L100 49L105 60Z', p.brassDim, p.brass, 1.4) + C(100, 44.5, 4.6, null, p.brass, 1.8) + C(100, 57.5, 2.2, p.brass, p.ink, 0.7);
    return done(k, shadowE(p, 100, 161, 44, 5) + E(100 - ex, 152, 18, 3, [p.ink, 0.35]) + E(100 + ex, 152, 18, 3, [p.ink, 0.35]), s, { tilt: 0.2, py: 158 });
  };

  // 세모난 유리 프리즘. 가는 빛 한 줄이 들어가 부챗살로 갈라져 나온다.
  M.prism = (c, v) => {
    const k = kit(c, v, 'prism'), p = k.c, r = k.r;
    const iy = 124 - r() * 8;
    let s = L(20, iy + 4, 81, 100, [p.hanji, 0.95], 1.5) + L(20, iy + 4, 81, 100, [p.hanji, 0.2], 4);
    // 뒤로 물러난 면
    s += P('M100 62L112 55L150 129L138 136Z', [p.tealLight, 0.5], [p.hanjiDim, 0.6], 1);
    s += P('M62 136L74 129', null, [p.hanjiDim, 0.3], 0.8) + P('M74 129L112 55', null, [p.hanjiDim, 0.22], 0.8);
    // 앞면
    s += P('M62 136L100 62L138 136Z', [p.tealLight, 0.3], [p.hanji, 0.9], 1.7);
    s += P('M100 62L138 136H118Z', [p.hanji, 0.1]) + P('M73 130L100 77L127 130Z', null, [p.hanji, 0.28], 0.8);
    s += P('M70 124L96 73', null, [p.hanji, 0.75], 1.6) + P('M66 136H134', null, [p.ink, 0.35], 2);
    // 유리 속을 지나는 빛
    s += P('M81 100L119 99L120 106Z', [p.hanji, 0.4]);
    // 갈라져 나온 빛띠: 주홍 · 황동 · 한지 · 청록
    const rays = [[p.vermilionBright, 0.95], [p.brass, 0.95], [p.hanji, 0.95], [p.hanjiDim, 0.85], [p.tealLight, 1]];
    rays.forEach((q, i) => {
      const y0 = 99 + i * 1.6, y1 = 98 + i * 10.5;
      s += P('M119.5 ' + n(y0) + 'L180 ' + n(y1) + 'V' + n(y1 + 5.2) + 'L119.5 ' + n(y0 + 1.6) + 'Z', [q[0], q[1] * 0.3]) + L(119.5, y0 + 0.8, 180, y1 + 2.6, q, 1.3);
    });
    s += scuffs(p, r, 84, 108, 30, 20, Math.round(k.wear * 3));
    return done(k, shadowE(p, 104, 142, 50, 5), s, { tilt: 0.4, py: 136 });
  };

  // 세 마디로 뽑는 황동 굴절 망원경(천리경).
  M.telescope = (c, v) => {
    const k = kit(c, v, 'telescope'), p = k.c, r = k.r;
    let s = G('translate(3 9)', P('M21 90H56V88H96V85H174V115H96V112H56V110H21Z', [p.ink, 0.5]));
    const tube = (x, w, hh, base, over) => R(x, 100 - hh, w, hh * 2, 0, base, p.brass, 1.5) + R(x, 100 - hh, w, hh * 2, 0, over) +
      R(x, 100 - hh + 1.6, w, hh * 0.34, 0, [p.hanji, 0.3]) + R(x, 100 + hh * 0.3, w, hh * 0.7, 0, [p.ink, 0.38]);
    const ring = (x, w, hh) => R(x, 100 - hh, w, hh * 2, 1.6, p.brassDim, p.brass, 1.4) + R(x + 1, 100 - hh + 1.4, w - 2, hh * 0.36, 0.8, [p.hanji, 0.5]) +
      R(x + 0.8, 100 + hh * 0.36, w - 1.6, hh * 0.56, 0.8, [p.ink, 0.35]);
    s += tube(29, 28, 7.2, p.ink3, [p.brass, 0.62]) + tube(58, 40, 10, p.ink3, [p.brass, 0.5]) + tube(98, 68, 13, p.teal, [p.tealLight, 0.35]);
    let grain = '';
    for (let i = 0; i < 7; i++) grain += 'M' + n(103 + i * 8.4 + r() * 3) + ' ' + n(91 + r() * 4) + 'v' + n(8 + r() * 9);
    s += P(grain, null, [p.ink, 0.4], 0.8);
    s += ring(21, 9, 9.5) + ring(53.5, 6, 11.6) + ring(93, 7.5, 14.6) + ring(160, 11, 15);
    s += L(165.5, 86, 165.5, 114, [p.ink, 0.5], 0.8) + L(96.8, 86.5, 96.8, 113.5, [p.ink, 0.45], 0.7);
    s += E(172.5, 100, 3.6, 13.2, p.teal, p.brass, 1.2) + E(172.5, 100, 2.4, 11, [p.tealLight, 0.9]) + P('M171.6 91q-1.4 5 -0.4 10', null, [p.hanji, 0.85], 1);
    s += scuffs(p, r, 60, 94, 96, 10, Math.round(k.wear * 5));
    return done(k, '', s, { rot: -24, tilt: 1, flip: true });
  };

  // 끈 위에 눌러 붙인 둥근 밀랍 봉인. 어긋나게 두 번 눌린 자국.
  M.wax_seal = (c, v) => {
    const k = kit(c, v, 'wax_seal'), p = k.c, r = k.r;
    let s = '';
    [0, 5].forEach((dy) => {
      const d = 'M18 ' + (58 + dy) + 'C62 ' + (80 + dy) + ' 138 ' + (116 + dy) + ' 184 ' + (136 + dy);
      s += P(d, null, p.brassDim, 3.6) + P(d, null, [p.hanji, 0.5], 1, 'stroke-dasharray="1.6 3.4" ' + BUTT);
    });
    const pts = [];
    for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2, q = 1 + (r() - 0.5) * 0.17; pts.push([100 + Math.cos(a) * 54 * q, 100 + Math.sin(a) * 51 * q]); }
    const edge = smooth(pts);
    s += G('translate(4 6)', P(edge, [p.ink, 0.5]));
    s += P(edge, p.vermilion, [p.ink, 0.55], 1.2);
    s += G('translate(100 100) scale(0.9) translate(-104 -105)', P(edge, [p.vermilionBright, 0.4]));
    // 덧부은 누런 밀랍
    const ya = (20 + r() * 50) * DEG;
    s += P(blob(100 + Math.cos(ya) * 40, 100 + Math.sin(ya) * 37, 17, 13, r, 9, 0.22), [p.brass, 0.34 + k.wear * 0.12]);
    // 눌린 자리
    s += C(100, 100, 36, [p.ink, 0.26]) + P('M70 120A36 36 0 0 0 135 108', null, [p.vermilionBright, 0.9], 1.6) + P('M65 92A36 36 0 0 1 118 69', null, [p.ink, 0.55], 1.6);
    const stamp = (op) => {
      const ink = [p.ink, op];
      return C(100, 100, 29, null, ink, 1.8) + R(84, 84, 32, 32, 1, null, ink, 1.6) +
        P('M90 89v22M90 89h8v9h-8M104 89h7M107.5 89v10M103 99h9M103 105h9v6h-9ZM96 103v8', null, ink, 1.5);
    };
    const off = 4 + r() * 3, oa = (200 + r() * 120) * DEG;
    s += G('translate(' + n(Math.cos(oa) * off) + ' ' + n(Math.sin(oa) * off) + ') rotate(' + n(6 + r() * 8) + ' 100 100)', stamp(0.3));
    s += stamp(0.68);
    s += P('M66 78C70 68 78 61 88 57', null, [p.hanji, 0.5], 2.2) + C(62, 88, 1.3, [p.hanji, 0.45]);
    s += P('M126 136C134 131 140 124 143 115', null, [p.ink, 0.35], 3);
    return done(k, '', s, { tilt: 1.5 });
  };

  // 길고 가는 은비녀. 끝이 검게 죽었다.
  M.hairpin = (c, v) => {
    const k = kit(c, v, 'hairpin'), p = k.c, r = k.r;
    const dark = 62 + k.wear * 26;
    let s = G('translate(3 8)', P('M24 100L60 96.2H152V103.8H60Z', [p.ink, 0.5]) + E(169, 100, 13, 10.5, [p.ink, 0.5]));
    s += P('M22 100L60 96.2H152V103.8H60Z', p.hanjiDim, [p.hanji, 0.8], 0.8) + P('M22 100L60 96.2H152V98.6H60Z', [p.hanji, 0.95]);
    s += P('M22 100L60 103.8H152V101.6H60Z', [p.tealLight, 0.7]);
    // 검게 죽은 끝
    s += P('M22 100L60 96.2H' + n(dark) + 'V103.8H60Z', [p.ink, 0.86]) + P('M26 99.6L60 97.2H' + n(dark - 6), null, [p.tealLight, 0.95], 0.9);
    s += P('M' + n(dark) + ' 96.2h9q-5 3.6 1.5 7.6h-10.5Z', [p.ink, 0.62]) + P('M' + n(dark + 9) + ' 96.2h8q-3 2.4 -1 4.4q-5 1 -7.5 -1.4Z', [p.ink, 0.32]);
    s += specks(r, dark + 10, 97, 22, 6, 5, [p.ink, 0.5], 1.1) + specks(r, dark + 30, 97.4, 26, 5, 3, [p.ink, 0.3], 0.9);
    // 머리
    s += R(148.5, 94.6, 4.2, 10.8, 1.2, p.hanji, p.hanjiDim, 0.8) + R(154, 93.6, 3.2, 12.8, 1.2, p.hanjiDim, [p.hanji, 0.8], 0.8);
    s += P('M157.5 92C168 86.5 182 91.5 182 100C182 108.5 168 113.5 157.5 108Z', p.hanjiDim, p.hanji, 1.1);
    s += P('M159 93.2C167 89.4 176 91 180 96C172 93.6 165 94.2 159 96.6Z', [p.hanji, 0.95]) + P('M159 104C166 108.6 176 108.4 180.6 103C174 106 166 105.6 159 102.6Z', [p.tealLight, 0.75]);
    s += C(170.5, 100, 3.6, p.tealLight, [p.ink, 0.5], 0.8) + C(169.6, 99, 1, [p.hanji, 0.8]);
    s += P('M162 96.5q-2 3.5 0 7M177 97q1.6 3 0 6', null, [p.ink, 0.4], 0.7);
    return done(k, '', s, { rot: -33, tilt: 1, flip: true });
  };

  // 붉은 환약 한 알. 약 싸던 종이 위에.
  M.pill = (c, v) => {
    const k = kit(c, v, 'pill'), p = k.c, r = k.r;
    const pts = [[100, 46], [162, 104], [103, 162], [38, 107]];
    const d = deckle(pts, r, 0.8, 10);
    let s = G('translate(4 5)', P(d, [p.ink, 0.5])) + P(d, [p.hanji, 0.84], [p.hanjiDim, 0.9], 0.8);
    s += P('M100 46L101 104L162 104Z', [p.hanjiDim, 0.3]) + P('M101 104L103 162L162 104Z', [p.hanjiDim, 0.5]) + P('M38 107L101 104L103 162Z', [p.hanjiDim, 0.18]);
    s += P('M100 46L103 162M38 107L162 104', null, [p.hanjiDim, 0.95], 0.8) + P('M100.8 48L103.6 160', null, [p.hanji, 0.8], 0.6);
    s += specks(r, 60, 82, 80, 50, 5, [p.vermilion, 0.5], 0.7);
    s += E(109, 122, 27, 10, [p.ink, 0.5]) + E(106, 122, 20, 7, [p.ink, 0.4]);
    s += C(100, 101, 25, p.vermilion, [p.ink, 0.5], 1);
    s += P('M119.2 84.9A25 25 0 0 1 83.9 120.2A34 34 0 0 0 119.2 84.9Z', [p.ink, 0.42]) + P('M112 121A25 25 0 0 0 124.5 106', null, [p.vermilionBright, 0.6], 1.2);
    s += E(90.5, 91, 9.5, 6, [p.vermilionBright, 0.92], null, 0, rot(-38, 90.5, 91)) + E(88.6, 89, 3.2, 1.8, [p.hanji, 0.8], null, 0, rot(-38, 88.6, 89));
    s += specks(r, 86, 96, 26, 22, 4 + Math.round(k.wear * 6), [p.ink, 0.28], 0.8);
    return done(k, '', s, { tilt: 1.5 });
  };

  // 뚜껑을 비켜 놓은 작은 둥근 약합과 붉은 환 여러 알.
  M.pillbox = (c, v) => {
    const k = kit(c, v, 'pillbox'), p = k.c, r = k.r;
    const cx = 90, cy = 106;
    const ball = (x, y, q) => C(x, y, q, p.vermilion, [p.ink, 0.45], 0.8) + C(x - q * 0.32, y - q * 0.36, q * 0.36, [p.vermilionBright, 0.95]) +
      P('M' + n(x + q * 0.8) + ' ' + n(y - q * 0.5) + 'A' + n(q) + ' ' + n(q) + ' 0 0 1 ' + n(x - q * 0.5) + ' ' + n(y + q * 0.84) + 'A' + n(q * 1.4) + ' ' + n(q * 1.4) + ' 0 0 0 ' + n(x + q * 0.8) + ' ' + n(y - q * 0.5) + 'Z', [p.ink, 0.38]);
    // 뚜껑(뒤에 기대어 놓임)
    let lid = F('M106 86v8a34 13 0 0 0 68 0v-8Z', p.ink3, [p.brassDim, 0.5], p.brass, 1.6);
    lid += E(140, 86, 34, 13, p.ink3, p.brass, 1.8) + E(140, 86, 33, 12.2, [p.brass, 0.32]) + E(140, 86, 25, 9, null, [p.brassDim, 0.95], 0.9);
    lid += E(140, 84.5, 6, 2.8, p.brassDim, p.brass, 1.1) + P('M112 82A34 13 0 0 1 134 73.4', null, [p.hanji, 0.55], 1.1);
    let s = G('rotate(-16 140 92)', lid);
    // 몸통
    s += F('M' + (cx - 44) + ' ' + cy + 'v26a44 17 0 0 0 88 0v-26Z', p.ink3, [p.brassDim, 0.42], p.brass, 2);
    s += P('M' + (cx - 44) + ' ' + (cy + 9) + 'a44 17 0 0 0 88 0M' + (cx - 44) + ' ' + (cy + 20) + 'a44 17 0 0 0 88 0', null, [p.brass, 0.75], 1);
    let dots = '';
    for (let a = 25; a <= 155; a += 13) dots += C(cx + Math.cos(a * DEG) * 44, cy + 14.5 + Math.sin(a * DEG) * 17, 1.1, [p.brass, 0.85]);
    s += dots;
    s += P('M' + (cx + 14) + ' ' + (cy + 42.6) + 'a44 17 0 0 0 30 -16.6v-26a44 17 0 0 1 -30 16.6Z', [p.ink, 0.34]);
    s += P('M' + (cx - 41) + ' ' + (cy + 8) + 'v22', null, [p.hanji, 0.4], 1.2);
    // 아가리와 속
    s += E(cx, cy, 44, 17, p.ink2, p.brass, 2) + E(cx, cy + 1, 38.5, 13.6, p.ink);
    const spots = [[-20, -3], [-4, -6], [13, -4], [24, 2], [-12, 4], [5, 4.5]];
    spots.forEach((q) => { s += ball(cx + q[0] + (r() - 0.5) * 3, cy + q[1] + (r() - 0.5) * 1.6, 7.6); });
    s += F('M' + (cx - 44) + ' ' + cy + 'a44 17 0 0 0 88 0l-5.5 1a38.5 13.6 0 0 1 -77 0Z', p.ink3, [p.brass, 0.5], p.brass, 1.1);
    s += P('M' + (cx - 40) + ' ' + (cy - 7) + 'A44 17 0 0 1 ' + (cx - 8) + ' ' + (cy - 16.7), null, [p.hanji, 0.5], 1.1);
    // 굴러 나온 한 알
    s += E(152, 151, 9, 3, [p.ink, 0.5]) + ball(150, 144, 7);
    return done(k, shadowE(p, 92, 150, 50, 7), s, { tilt: 0.4, py: 148 });
  };

  // 침통과 부챗살로 펼친 침.
  M.needle = (c, v) => {
    const k = kit(c, v, 'needle'), p = k.c, r = k.r;
    const px = 100, py = 134;
    let s = '';
    for (let i = 0; i < 5; i++) {
      const a = (-44 + i * 22 + (r() - 0.5) * 7) * DEG, dx = Math.sin(a), dy = -Math.cos(a), len = 86 + r() * 9;
      const at = (q) => [px + dx * q, py + dy * q];
      const h0 = at(8), h1 = at(31), tip = at(len), eye = at(4.6);
      s += L(h1[0], h1[1], tip[0], tip[1], [p.hanji, 0.95], 1) + L(at(len - 12)[0], at(len - 12)[1], tip[0], tip[1], p.hanji, 0.6);
      s += L(h0[0], h0[1], h1[0], h1[1], p.brassDim, 3.4, BUTT) + L(h0[0], h0[1], h1[0], h1[1], p.brass, 3.4, 'stroke-dasharray="1.1 1.6" ' + BUTT);
      s += C(eye[0], eye[1], 2.4, null, p.brass, 1.2) + C(tip[0], tip[1], 0.9, p.hanji);
    }
    // 침통
    s += F('M46 148h82v17h-82a8.5 8.5 0 0 1 0 -17Z', p.ink3, [p.brassDim, 0.5], p.brass, 1.8);
    s += E(128, 156.5, 3.4, 8.5, p.ink, p.brass, 1.3);
    s += P('M58 148v17M62 148v17M112 148v17M116 148v17', null, [p.brass, 0.8], 1) + L(44, 151.6, 124, 151.6, [p.hanji, 0.4], 1.1) + R(44, 159.5, 84, 5.5, 2.5, [p.ink, 0.35]);
    s += P('M70 153l5 3.5l-5 3.5l-5 -3.5ZM86 153l5 3.5l-5 3.5l-5 -3.5ZM102 153l5 3.5l-5 3.5l-5 -3.5Z', null, [p.brassDim, 0.95], 0.9);
    // 뚜껑
    s += G('rotate(' + n(8 + r() * 10) + ' 152 158)', F('M140 149h16a8.5 8.5 0 0 1 0 17h-16Z', p.ink3, [p.brassDim, 0.5], p.brass, 1.8) + E(140, 157.5, 3.2, 8.5, p.ink2, p.brass, 1.2) +
      P('M147 149v17', null, [p.brass, 0.8], 1) + L(144, 152.4, 158, 152.4, [p.hanji, 0.4], 1.1));
    return done(k, shadowE(p, 102, 170, 62, 4.5), s, { tilt: 0.5, py: 150 });
  };

  // 약장의 서랍들. 작은 이름표마다 먹 자국, 서랍 하나가 열려 있다.
  M.drawer = (c, v) => {
    const k = kit(c, v, 'drawer'), p = k.c, r = k.r;
    const open = [[1, 1], [2, 1], [1, 0], [0, 1]][Math.floor(r() * 4)];
    let s = R(34, 40, 132, 118, 2, p.ink3, p.brass, 2) + R(35, 41, 130, 116, 1.5, [p.brassDim, 0.26]);
    s += R(29, 34, 142, 7.5, 1.5, p.brassDim, p.brass, 1.4) + L(31, 35.6, 169, 35.6, [p.hanji, 0.5], 0.9);
    s += R(38, 158, 9, 8, 1, p.ink2, p.brassDim, 1.2) + R(153, 158, 9, 8, 1, p.ink2, p.brassDim, 1.2);
    const front = (x, y, red, lit) => {
      let q = R(x, y, 38, 33, 1, p.ink2, p.brassDim, 1.2) + R(x + 0.8, y + 0.8, 36.4, 31.4, 0.5, [p.brassDim, lit ? 0.42 : 0.2]);
      q += R(x + 13, y + 4, 12, 11.5, 0.5, [p.hanji, lit ? 0.92 : 0.8]) + P(glyph(x + 19, y + 6, 7, r), null, red ? p.vermilion : [p.ink, 0.85], red ? 1.4 : 1.1);
      q += C(x + 19, y + 20, 1.2, p.brass) + C(x + 19, y + 24.4, 3.3, null, p.brass, 1.4);
      q += L(x + 1.5, y + 1.4, x + 36.5, y + 1.4, [p.hanji, lit ? 0.5 : 0.2], 0.8);
      return q;
    };
    for (let j = 0; j < 3; j++) {
      for (let i = 0; i < 3; i++) {
        const x = 40 + i * 42, y = 48 + j * 37;
        if (i === open[0] && j === open[1]) s += R(x, y, 38, 33, 1, p.ink, p.brassDim, 1.2);
        else s += front(x, y, false, false);
      }
    }
    s += R(34, 132, 132, 26, 0, [p.ink, 0.25]);
    // 열린 서랍
    const ox = 40 + open[0] * 42, oy = 48 + open[1] * 37, dx = -8, dy = 13;
    s += P('M' + (ox + 38) + ' ' + oy + 'v33l' + dx + ' ' + dy + 'v-33Z', p.ink3, p.brassDim, 1.1);
    s += P('M' + ox + ' ' + oy + 'h38l' + dx + ' ' + dy + 'h-38Z', p.ink, p.brassDim, 1.1);
    s += C(ox + 12, oy + 7.5, 3, p.vermilion) + C(ox + 20.5, oy + 6.5, 3, p.vermilion) + C(ox + 16.5, oy + 9.6, 3, [p.vermilionBright, 0.95]) +
      P('M' + (ox + 23) + ' ' + (oy + 4) + 'l9 1l-2 6l-8 -1Z', [p.hanji, 0.75]);
    s += G('translate(' + dx + ' ' + dy + ')', front(ox, oy, true, true));
    s += P('M' + (ox + dx) + ' ' + (oy + dy + 33) + 'h38l5 4h-38Z', [p.ink, 0.5]);
    return done(k, shadowE(p, 100, 167, 70, 5), s, { tilt: 0.2, py: 164 });
  };

  // 다섯 구멍을 뚫어 붉은 실로 묶은 책(오침안정).
  M.book = (c, v) => {
    const k = kit(c, v, 'book'), p = k.c, r = k.r;
    let s = R(63, 49, 86, 116, 1, [p.ink, 0.5]);
    s += R(54, 46, 86, 115, 1, [p.hanji, 0.86], p.hanjiDim, 0.8) + P('M55 150.5h84M55 153.5h84M55 156.5h84M57.4 48v110', null, [p.hanjiDim, 0.9], 0.7);
    s += R(58, 41, 84, 114, 1, p.ink3, p.brass, 1.8) + R(59, 42, 82, 112, 0.5, [p.brassDim, 0.62]);
    let lat = '';
    for (let i = -4; i < 8; i++) {
      const x0 = 60 + i * 14;
      lat += 'M' + n(clamp(x0, 60, 128)) + ' ' + n(43 + clamp(60 - x0, 0, 200)) + 'L' + n(clamp(x0 + 110, 60, 128)) + ' ' + n(43 + clamp(128 - x0, 0, 110));
      lat += 'M' + n(clamp(x0 + 110, 60, 128)) + ' ' + n(43 + clamp(x0 + 110 - 128, 0, 110)) + 'L' + n(clamp(x0, 60, 128)) + ' ' + n(43 + clamp(x0 + 110 - 60, 0, 110));
    }
    s += P(lat, null, [p.brass, 0.16], 0.8);
    s += L(128, 42, 128, 154, [p.ink, 0.4], 1);
    // 제첨
    s += R(65, 49, 17, 64, 0.5, [p.hanji, 0.92], p.hanjiDim, 0.8) + P(column(73.5, 54, 108, 9.5, r), null, [p.ink, 0.85], 1.4);
    // 붉은 실
    const ys = [49, 73.5, 98, 122.5, 147];
    let th = 'M133 41V155';
    ys.forEach((y) => { th += 'M133 ' + y + 'H142'; });
    s += P(th, null, p.vermilion, 1.7) + P('M133.6 41V155', null, [p.vermilionBright, 0.8], 0.6);
    ys.forEach((y) => { s += C(133, y, 1.5, p.ink, p.vermilionBright, 0.8); });
    s += L(60, 42.4, 140, 42.4, [p.hanji, 0.5], 0.9) + L(59.4, 44, 59.4, 153, [p.hanji, 0.3], 0.9) + R(58, 143, 84, 12, 0, [p.ink, 0.25]);
    s += scuffs(p, r, 64, 116, 56, 34, Math.round(k.wear * 6)) + P('M58 147l8 8', null, [p.brassDim, 0.9], 0.9);
    return done(k, '', s, { rot: -7, tilt: 1 });
  };

  // 반쯤 펼친 두루마리.
  M.scroll = (c, v) => {
    const k = kit(c, v, 'scroll'), p = k.c, r = k.r;
    let s = R(46, 66, 104, 84, 2, [p.ink, 0.5]);
    s += R(46, 60, 92, 82, 0, [p.hanji, 0.9], p.hanjiDim, 0.8);
    s += R(46, 60, 92, 6.5, 0, p.teal, p.brassDim, 0.8) + R(46, 135.5, 92, 6.5, 0, p.teal, p.brassDim, 0.8);
    for (let i = 0; i < 7; i++) {
      const x = 126 - i * 10.6, y1 = i === 6 ? 96 + r() * 12 : 129;
      s += P(column(x, 72, y1, 6.4, r), null, [p.ink, 0.82], 1.1);
    }
    s += R(57, 114, 9.5, 9.5, 0.6, [p.vermilion, 0.92]) + P('M59.5 116.5h4.5v4.5h-4.5ZM61.7 116.5v4.5', null, [p.hanji, 0.7], 0.7);
    s += R(126, 66.5, 12, 69, 0, [p.hanjiDim, 0.4]);
    // 왼쪽 끝의 말림
    s += R(35, 58.5, 12, 85, 6, [p.hanji, 0.92], p.hanjiDim, 0.9) + R(41.5, 60, 5, 82, 2.5, [p.hanjiDim, 0.6]) + L(38, 62, 38, 140, [p.hanji, 0.9], 1);
    // 오른쪽 두루마리 몸
    s += R(144, 42, 8, 118, 2, p.brassDim, p.brass, 1.2) + R(145, 43, 2.4, 116, 1, [p.hanji, 0.4]);
    s += R(136, 54, 24, 94, 10, p.hanjiDim) + R(136, 54, 24, 94, 10, [p.hanji, 0.55], p.hanjiDim, 0.9);
    s += R(138.6, 57, 6, 88, 3, [p.hanji, 0.85]) + R(151, 56, 8, 90, 4, [p.ink, 0.26]) + P('M148 55v92M154.5 57v88', null, [p.hanjiDim, 0.8], 0.6);
    s += R(136, 60, 24, 6.5, 0, [p.teal, 0.9]) + R(136, 135.5, 24, 6.5, 0, [p.teal, 0.9]);
    // 묶는 끈
    s += P('M160 98c13 3 15 20 6 31c-7 9 -3 18 6 21', null, p.tealLight, 1.8) + P('M160 102c8 6 6 18 0 27c-5 8 -7 15 -3 22', null, [p.tealLight, 0.8], 1.4);
    s += fibres(p, r, 52, 70, 70, 60, 6);
    return done(k, shadowE(p, 100, 156, 64, 5), s, { tilt: 0.7 });
  };

  // 접어서 봉한 편지. 봉투(피봉)와 붉은 봉함인.
  M.letter = (c, v) => {
    const k = kit(c, v, 'letter'), p = k.c, r = k.r;
    let s = R(73, 39, 64, 132, 1, [p.ink, 0.5]);
    // 삐져나온 속지(접힌 편지)
    s += R(72, 27, 56, 30, 0.5, [p.hanji, 0.8], p.hanjiDim, 0.8);
    for (let i = 1; i < 5; i++) s += R(72 + i * 11.2, 27, 5.6, 30, 0, [p.hanjiDim, 0.32]) + L(72 + i * 11.2, 27, 72 + i * 11.2, 46, [p.hanjiDim, 0.9], 0.6);
    s += P(column(121, 30, 44, 4.4, r) + column(110, 30, 44, 4.4, r) + column(99, 30, 44, 4.4, r), null, [p.ink, 0.6], 0.8);
    // 봉투
    const d = deckle([[68, 44], [132, 44], [132, 166], [68, 166]], r, 0.6, 10);
    s += P(d, [p.hanji, 0.92], p.hanjiDim, 0.9);
    s += P('M68 44H132L100 80Z', [p.hanjiDim, 0.4], [p.hanjiDim, 0.95], 0.9) + P('M68 166L100 146L132 166', null, [p.hanjiDim, 0.8], 0.8) + P('M68 166L100 146L132 166Z', [p.hanjiDim, 0.18]);
    s += P('M69 45.2H131', null, [p.hanji, 1], 1);
    s += P(column(100, 96, 142, 10, r), null, [p.ink, 0.86], 1.6) + P(column(119, 118, 150, 5, r), null, [p.ink, 0.7], 0.9);
    // 봉함인
    s += G('rotate(' + n(-5 + r() * 10) + ' 100 80)', R(91, 71, 18, 18, 1.5, [p.vermilion, 0.94]) + P('M94.5 74.5h11v11h-11ZM100 74.5v11M94.5 80h11', null, [p.hanji, 0.75], 0.9));
    s += fibres(p, r, 72, 90, 56, 70, 7) + R(71, 47, 58, 116, 1, null, [p.brassDim, 0.08 + k.wear * 0.08], 5);
    return done(k, '', s, { rot: 6, tilt: 1 });
  };

  // 아무것도 적히지 않은 한지 한 장. 한쪽 귀가 말려 있다.
  M.blank_paper = (c, v) => {
    const k = kit(c, v, 'blank_paper'), p = k.c, r = k.r;
    const cur = 34 + r() * 8;
    const pts = [[48, 36], [152, 36], [152, 164 - cur], [152 - cur, 164], [48, 164]];
    const d = deckle(pts, r, 0.7, 9);
    let s = G('translate(5 6)', P(d, [p.ink, 0.5]));
    s += P(d, [p.hanji, 0.92], [p.hanjiDim, 0.9], 0.8);
    s += R(51, 39, 98, 122 - cur, 2, null, [p.brassDim, 0.09 + k.wear * 0.07], 5);
    let laid = '';
    for (let x = 58; x < 150; x += 9) laid += 'M' + x + ' 40V' + n(x > 152 - cur ? 164 - cur - (152 - x) * 0 - 6 : 160);
    s += P(laid, null, [p.hanjiDim, 0.22], 0.6);
    s += fibres(p, r, 54, 42, 92, 80, 16) + fibres(p, r, 54, 122, 60, 36, 5);
    s += P('M49 ' + n(92 + r() * 14) + 'Q100 ' + n(96 + r() * 8) + ' 151 ' + n(90 + r() * 14), null, [p.hanjiDim, 0.5], 0.7);
    // 말린 귀
    const ax = 152, ay = 164 - cur, bx = 152 - cur, by = 164, mx = 152 - cur * 0.72, my = 164 - cur * 0.72;
    s += P('M' + n(ax) + ' ' + n(ay) + 'Q' + n(mx - 9) + ' ' + n(my - 9) + ' ' + n(bx) + ' ' + n(by) + 'L' + n(bx + 6) + ' ' + n(by - 2) + 'Q' + n(mx) + ' ' + n(my) + ' ' + n(ax - 1) + ' ' + n(ay + 5) + 'Z', [p.ink, 0.2]);
    s += P('M' + n(ax) + ' ' + n(ay) + 'Q' + n(mx - 3) + ' ' + n(my - 3) + ' ' + n(bx) + ' ' + n(by) + 'Q' + n(mx + 9) + ' ' + n(my + 3) + ' ' + n(ax) + ' ' + n(ay) + 'Z', p.hanjiDim, [p.hanjiDim, 1], 0.8);
    s += P('M' + n(ax) + ' ' + n(ay) + 'Q' + n(mx - 3) + ' ' + n(my - 3) + ' ' + n(bx) + ' ' + n(by), null, [p.hanji, 0.95], 1.4);
    s += P('M' + n(ax - 2) + ' ' + n(ay + 5) + 'Q' + n(mx + 5) + ' ' + n(my + 3) + ' ' + n(bx + 6) + ' ' + n(by - 3), null, [p.ink, 0.22], 2);
    return done(k, '', s, { rot: -5, tilt: 1 });
  };

  // 타다 남은 종이. 한쪽 귀가 먹혀 들어갔고 가운데에 구멍이 났다.
  M.burnt_paper = (c, v) => {
    const k = kit(c, v, 'burnt_paper'), p = k.c, r = k.r;
    const bx = 160, by = 34, br = 50 + k.wear * 8, steps = 13;
    const edge = [], band = [], wide = [];
    for (let i = 0; i <= steps; i++) {
      const a = (178 - i * (86 / steps)) * DEG, q = br * (1 + (r() - 0.5) * 0.24), w = 8 + r() * 5;
      edge.push([bx + Math.cos(a) * q, by + Math.sin(a) * q]);
      band.push([bx + Math.cos(a) * (q + w), by + Math.sin(a) * (q + w)]);
      wide.push([bx + Math.cos(a) * (q + w + 13), by + Math.sin(a) * (q + w + 13)]);
    }
    edge[0][1] = 38; edge[steps][0] = 154; band[0][1] = 38; band[steps][0] = 154; wide[0][1] = 38; wide[steps][0] = 154;
    const line = (pts) => pts.map((q) => 'L' + n(q[0]) + ' ' + n(q[1])).join('');
    const hx = 82 + r() * 14, hy = 116 + r() * 12, hr = 8 + k.wear * 4;
    const hole = blob(hx, hy, hr, hr * 0.8, r, 9, 0.3), halo = blob(hx, hy, hr + 6, hr * 0.8 + 6, r, 9, 0.2);
    const outer = 'M46 38' + line(edge) + 'L154 162L121 161L113 154L104 163L46 160Z';
    let s = G('translate(4 5)', P(outer, [p.ink, 0.5]));
    s += P(outer + hole, [p.hanji, 0.88], [p.hanjiDim, 0.9], 0.8, 'fill-rule="evenodd"');
    s += P('M' + n(edge[0][0]) + ' ' + n(edge[0][1]) + line(edge.slice(1)) + line(wide.slice().reverse()) + 'Z', [p.brassDim, 0.26]);
    s += P('M' + n(edge[0][0]) + ' ' + n(edge[0][1]) + line(edge.slice(1)) + line(band.slice().reverse()) + 'Z', [p.brassDim, 0.7]);
    s += P('M' + n(edge[0][0]) + ' ' + n(edge[0][1]) + line(edge.slice(1)), null, p.ink, 3.2) + P('M' + n(band[1][0]) + ' ' + n(band[1][1]) + line(band.slice(2, steps)), null, [p.ink, 0.35], 2.4, 'stroke-dasharray="3 5"');
    s += P(halo + hole, [p.brassDim, 0.6], null, 0, 'fill-rule="evenodd"') + P(hole, null, p.ink, 2.2);
    // 살아남은 글줄
    let t = '';
    for (let i = 0; i < 8; i++) {
      const x = 142 - i * 12.6, dxb = Math.abs(bx - x), lim = br + 24;
      const y0 = dxb < lim ? Math.max(49, by + Math.sqrt(lim * lim - dxb * dxb) + 3) : 49;
      for (let y = y0; y < 148 - (i === 7 ? 30 : 0); y += 9.4) {
        if (Math.hypot(x - hx, y + 3.5 - hy) < hr + 9) { r(); continue; }
        if (y > 140 && x > 100 && x < 124) continue;
        t += glyph(x, y, 7, r);
      }
    }
    s += P(t, null, [p.ink, 0.8], 1.15);
    // 떨어져 나간 조각과 재
    const fx = 150 + r() * 6, fy = 58 + r() * 8;
    s += P(blob(fx, fy, 7, 5, r, 7, 0.35), [p.hanji, 0.78], p.ink, 1.8) + P(blob(fx + 1, fy, 5, 3.4, r, 7, 0.3), [p.brassDim, 0.6]);
    s += specks(r, 130, 44, 30, 40, 6, [p.hanjiDim, 0.4], 1) + specks(r, 124, 40, 40, 50, 5, [p.ink3, 1], 1.4);
    s += fibres(p, r, 52, 60, 70, 90, 6);
    return done(k, '', s, { rot: -4, tilt: 1 });
  };

  // 네모난 벼루. 위쪽에 용무늬와 연지, 아래에 먹 가는 자리.
  M.inkstone = (c, v) => {
    const k = kit(c, v, 'inkstone'), p = k.c, r = k.r;
    let s = R(53, 47, 104, 118, 5, [p.ink, 0.5]);
    s += R(46, 46, 108, 114, 5, p.ink2, p.tealLight, 1.6);
    s += R(46, 38, 108, 114, 5, p.teal, p.tealLight, 1.8) + R(47.5, 39.5, 105, 111, 4, [p.hanji, 0.05]);
    s += R(53, 45, 94, 100, 3, null, [p.tealLight, 0.95], 1.1);
    // 먹 가는 자리와 연지
    s += R(57, 84, 86, 57, 3, p.ink, [p.tealLight, 0.8], 1) + P('M62 136L96 90M74 138L112 88M92 138L126 92', null, [p.hanji, 0.09], 3);
    s += P('M57 100Q100 92 143 100V87a3 3 0 0 0 -3 -3H60a3 3 0 0 0 -3 3Z', [p.ink3, 0.9]);
    s += E(100, 66, 15, 10.5, p.ink, [p.tealLight, 0.9], 1.1) + P('M90 63.5Q98 58 108 61', null, [p.hanji, 0.6], 1.3) + E(104, 70, 4, 1.6, [p.hanji, 0.14]);
    // 용
    const gold = [p.brass, 0.8];
    s += P('M60 74C66 58 76 52 84 56C90 59 86 68 80 66C76 65 77 60 81 60', null, gold, 1.5);
    s += P('M119 60C124 50 136 50 140 58C143 66 136 74 128 72', null, gold, 1.5) + P('M140 58l5 -4l-0.5 5.5l4.5 1.5l-5 2.5', null, gold, 1.2);
    s += P('M142 52q4 -5 9 -3M144.5 63q5 3 4.5 9', null, [p.brass, 0.6], 0.8) + C(141.5, 57.6, 0.9, p.hanji);
    s += P('M63 70l4 2M66 64l4 3M71 58.5l3 3.5M123 56l3 3M129 53.5l1.5 4M135 55l-0.5 4M134 70l-2 -3.5', null, [p.brass, 0.6], 0.9);
    s += P('M84 78q-3 5 -9 4M116 78q4 5 10 3', null, [p.brass, 0.55], 1) + P('M73 81l-3 2M75 82.5l-1.5 3M127 81l3 2M125 82.5l1.5 3', null, [p.brass, 0.55], 0.8);
    s += L(49, 41, 151, 41, [p.hanji, 0.3], 0.9) + L(48.4, 42, 48.4, 148, [p.hanji, 0.2], 0.9) + R(46, 152, 108, 8, 0, [p.ink, 0.25]);
    s += specks(r, 54, 46, 90, 30, 6 + Math.round(k.wear * 8), [p.hanjiDim, 0.3], 0.6);
    return done(k, '', s, { rot: 4, tilt: 1 });
  };

  // 깨진 벼루 조각. 날 선 모서리에 마른 피.
  M.shard = (c, v) => {
    const k = kit(c, v, 'shard'), p = k.c, r = k.r;
    const j = (q) => q + (r() - 0.5) * 5;
    const T = [[50, j(88)], [j(88), 56], [142, j(60)], [158, j(92)], [j(128), 104], [110, 140], [j(84), 112]];
    const D = 13;
    let s = '';
    // 깨진 단면(아래쪽을 향한 면)
    for (let i = 3; i < 7; i++) {
      const a = T[i], b = T[(i + 1) % 7];
      s += P(poly([a, b, [b[0], b[1] + D], [a[0], a[1] + D]]), i % 2 ? p.ink2 : p.ink3, p.tealLight, 1.2);
    }
    let fr = '';
    for (let i = 0; i < 9; i++) { const x = 60 + r() * 86, y = 104 + r() * 30; fr += 'M' + n(x) + ' ' + n(y) + 'q' + n(2 + r() * 3) + ' ' + n(3 + r() * 3) + ' ' + n(-1 + r() * 2) + ' ' + n(7); }
    s += G('translate(0 3)', P(fr, null, [p.tealLight, 0.55], 0.8));
    // 윗면
    s += P(poly(T), p.teal, p.tealLight, 1.8) + P(poly(T), [p.hanji, 0.05]);
    s += P(poly([[T[0][0] + 9, T[0][1] + 1], [T[1][0] + 2, T[1][1] + 8], [T[2][0] - 4, T[2][1] + 8], [T[3][0] - 10, T[3][1] + 1], [T[4][0] - 2, T[4][1] - 7], [104, 122], [T[6][0] + 4, T[6][1] - 6]]), p.ink, [p.tealLight, 0.8], 1);
    s += P('M70 96L104 70M84 104L122 76', null, [p.hanji, 0.09], 3);
    // 남은 용 비늘
    s += P('M96 62q5 5 11 1q5 5 11 1q5 5 11 1M102 68q5 5 11 1q5 5 11 1', null, [p.brass, 0.75], 1.1);
    // 날 선 모서리
    s += L(T[4][0], T[4][1], T[5][0], T[5][1], [p.hanji, 0.85], 1.3) + L(T[5][0], T[5][1], T[6][0], T[6][1], [p.hanji, 0.4], 1);
    s += L(T[0][0] + 1, T[0][1] - 1, T[1][0], T[1][1] + 0.6, [p.hanji, 0.4], 1);
    // 마른 피
    s += P(blob(111, 128, 9 + k.wear * 3, 11, r, 9, 0.3), [p.vermilion, 0.85]) + P(blob(112, 132, 5, 7, r, 7, 0.3), [p.ink, 0.42]);
    s += P('M110 140v' + n(8 + k.wear * 4), null, [p.vermilion, 0.85], 2.2) + C(121, 118, 1.5, [p.vermilion, 0.8]) + C(102, 119, 1.1, [p.vermilion, 0.7]) + C(124, 125, 0.9, [p.vermilion, 0.7]);
    // 부스러기
    s += P('M150 132l7 -3l4 5l-6 4ZM64 138l5 -4l5 4l-4 4ZM138 146l4 -2l3 3l-4 2Z', p.teal, p.tealLight, 1);
    return done(k, shadowE(p, 106, 152, 58, 7), s, { tilt: 1 });
  };

  // 개어 놓은 수의 한 조각. 깃과 고름, 검붉은 얼룩.
  M.shroud = (c, v) => {
    const k = kit(c, v, 'shroud'), p = k.c, r = k.r;
    const top = [[36, 92], [122, 60], [168, 88], [80, 124]];
    let s = P('M36 106L80 140L172 102L168 92L80 128Z', [p.ink, 0.5], null, 0, 'transform="translate(3 12)"');
    // 접힌 두께
    s += P('M36 92L80 124V140L36 108Z', p.hanjiDim, [p.hanji, 0.8], 0.9) + P('M80 124L168 88V104L80 140Z', p.hanjiDim, [p.hanji, 0.8], 0.9);
    s += P('M80 124L168 88V104L80 140Z', [p.ink, 0.22]) + P('M36 97.5L80 129.5L168 93.5M36 103L80 135L168 99', null, [p.ink, 0.35], 0.8);
    // 윗면
    s += P(poly(top), p.hanjiDim, null, 0) + P(poly(top), [p.hanji, 0.62], p.hanji, 1.1);
    let wv = '';
    for (let i = 1; i < 11; i++) { const t = i / 11; wv += 'M' + n(36 + 86 * t) + ' ' + n(92 - 32 * t) + 'l44 32'; }
    for (let i = 1; i < 6; i++) { const t = i / 6; wv += 'M' + n(36 + 44 * t) + ' ' + n(92 + 32 * t) + 'l86 -32'; }
    s += P(wv, null, [p.ink, 0.11], 0.7);
    // 깃과 동정
    s += P('M96 69.7L112 63.7L150 110.4L134 117Z', [p.hanji, 0.5], [p.ink, 0.4], 0.9) + P('M106 66L112 63.7L150 110.4L144 112.8Z', [p.hanji, 0.95]);
    // 고름
    s += P('M134 117C138 128 132 140 138 152L146 150C140 138 146 126 142 113.6Z', [p.hanji, 0.85], [p.hanjiDim, 1], 0.9) + P('M138 122C140 132 137 141 141 150', null, [p.ink, 0.25], 0.8);
    // 얼룩
    const bx = 78 + r() * 10, by = 92 + r() * 6;
    s += P(blob(bx, by, 14 + k.wear * 4, 9, r, 10, 0.3), [p.vermilion, 0.62]) + P(blob(bx + 1, by + 0.6, 9, 5.5, r, 9, 0.3), [p.ink, 0.5]);
    s += P(blob(bx + 30, by - 14, 6, 4, r, 8, 0.3), [p.vermilion, 0.55]) + P(blob(bx - 20, by + 2, 4, 3, r, 7, 0.3), [p.ink, 0.42]);
    s += C(bx + 18, by + 12, 1.6, [p.vermilion, 0.6]) + C(bx + 24, by + 6, 1.1, [p.ink, 0.45]) + C(bx - 8, by - 12, 1.2, [p.vermilion, 0.5]);
    s += P('M60 108.6v' + n(8 + r() * 5), null, [p.vermilion, 0.55], 2);
    s += P('M38 92L122 61', null, [p.hanji, 0.9], 1.2);
    return done(k, shadowE(p, 104, 150, 70, 7), s, { tilt: 0.8 });
  };

  // 실패에 감은 붉은 명주실과 바늘 하나.
  M.thread = (c, v) => {
    const k = kit(c, v, 'thread'), p = k.c, r = k.r;
    const board = 'M64 46h72q4 0 3.4 4q-7 50 0 100q0.6 4 -3.4 4h-72q-4 0 -3.4 -4q7 -50 0 -100q-0.6 -4 3.4 -4Z';
    let s = G('translate(5 7)', P(board, [p.ink, 0.5]));
    s += F(board, p.ink3, [p.brassDim, 0.6], p.brass, 1.8);
    s += P('M68 54h64M70 60h60M70 140h60M68 146h64', null, [p.brass, 0.6], 0.9) + P('M100 49l4 4l-4 4l-4 -4ZM100 143l4 4l-4 4l-4 -4Z', null, [p.brass, 0.8], 0.9);
    s += L(63.5, 50, 66, 70, [p.hanji, 0.4], 1);
    // 감긴 실
    const wrap = 'M58 74Q100 66 142 74Q146 100 142 126Q100 134 58 126Q54 100 58 74Z';
    s += P(wrap, p.vermilion, [p.ink, 0.5], 1);
    let th = '';
    for (let i = 0; i < 13; i++) { const y = 76 + i * 3.9 + r() * 1.2, b = (r() - 0.5) * 4; th += 'M' + n(57.5 - (i > 2 && i < 10 ? 1 : 0)) + ' ' + n(y) + 'Q100 ' + n(y - 8 + b) + ' ' + n(142.5 + (i > 2 && i < 10 ? 1 : 0)) + ' ' + n(y + b * 0.3); }
    s += P(th, null, [p.vermilionBright, 0.75], 0.9) + P('M58 90Q100 81 142 91M58 108Q100 101 142 107', null, [p.ink, 0.3], 0.8);
    s += P('M60 76Q100 68 124 71.5Q100 71 62 84Z', [p.hanji, 0.16]) + P('M126 73Q142 76 142 76Q146 100 142 126Q134 128 126 129Q132 100 126 73Z', [p.ink, 0.3]);
    // 풀린 실과 바늘
    s += P('M142 112C164 110 176 126 160 138C146 148 128 138 138 150C146 160 160 158 168 152', null, p.vermilionBright, 1.4);
    s += G('rotate(' + n(-28 + r() * 16) + ' 168 152)', L(150, 152, 186, 152, p.hanji, 1.5) + P('M150 152l-9 0', null, p.hanji, 0.8) + E(182.5, 152, 2.4, 0.9, p.ink, p.hanji, 0.7));
    return done(k, '', s, { rot: -14, tilt: 1, px: 104, py: 102 });
  };

  // 작은 황동 열쇠.
  M.key = (c, v) => {
    const k = kit(c, v, 'key'), p = k.c, r = k.r;
    const bow = 'M27 100a21 21 0 1 0 42 0a21 21 0 1 0 -42 0ZM39 100a9 9 0 1 0 18 0a9 9 0 1 0 -18 0Z';
    const bit = 'M132 104h24v' + n(18 + r() * 3) + 'h-7v-8h-4.5v' + n(5 + r() * 3) + 'h-5.5v-6h-7Z';
    const shape = P(bow, null, null, 0) + '';
    let s = G('translate(4 9)', P(bow, [p.ink, 0.5], null, 0, 'fill-rule="evenodd"') + R(68, 96.4, 96, 7.2, 3, [p.ink, 0.5]) + P(bit, [p.ink, 0.5]));
    s += shape;
    s += P(bit, p.ink3, p.brass, 1.5) + P(bit, [p.brass, 0.6]) + P('M134 119h20', null, [p.ink, 0.35], 2);
    s += R(74, 96.2, 88, 7.6, 2, p.ink3, p.brass, 1.5) + R(74.6, 96.8, 86.8, 6.4, 1.6, [p.brass, 0.72]);
    s += L(76, 98.2, 160, 98.2, [p.hanji, 0.65], 1) + L(76, 102.4, 160, 102.4, [p.ink, 0.35], 1.2) + C(163, 100, 4.4, p.brassDim, p.brass, 1.4);
    s += R(68.5, 93.6, 6, 12.8, 1.6, p.brassDim, p.brass, 1.3) + R(77, 94.8, 3.6, 10.4, 1.2, p.brassDim, p.brass, 1.2) + R(124, 95, 3.6, 10, 1.2, p.brassDim, p.brass, 1.2);
    s += P(bow, p.ink3, null, 0, 'fill-rule="evenodd"') + P(bow, [p.brass, 0.72], p.brass, 1.6, 'fill-rule="evenodd"');
    s += C(48, 100, 15, null, [p.brassDim, 0.95], 0.9) + P('M48 79.6v3M48 117.4v3M27.6 100h3M65.4 100h3', null, [p.ink, 0.5], 1);
    s += P('M31 91A21 21 0 0 1 58 81.6', null, [p.hanji, 0.7], 1.3) + P('M61 116.5A21 21 0 0 1 36 117.5', null, [p.ink, 0.4], 2.4);
    s += scuffs(p, r, 84, 97, 60, 5, Math.round(k.wear * 4));
    return done(k, '', s, { rot: -36, tilt: 1, flip: true, px: 98, py: 104 });
  };

  // ㄷ자 조선 자물쇠. 몸통 위로 긴 빗장이 지나간다.
  M.lock = (c, v) => {
    const k = kit(c, v, 'lock'), p = k.c, r = k.r;
    let s = R(36, 66.5, 132, 9, 4.5, p.ink3, p.brass, 1.5) + R(37, 67.3, 130, 7.4, 3.7, [p.brass, 0.66]) + L(40, 69, 164, 69, [p.hanji, 0.6], 1);
    s += C(36, 71, 6.4, p.brassDim, p.brass, 1.5) + C(34.6, 69.4, 1.6, [p.hanji, 0.7]);
    [46, 140].forEach((x) => {
      s += F('M' + x + ' 100V66a7 7 0 0 1 14 0V100Z', p.ink3, [p.brass, 0.55], p.brass, 1.8);
      s += C(x + 7, 71, 5.4, null, [p.brassDim, 0.95], 1) + L(x + 2.2, 66, x + 2.2, 98, [p.hanji, 0.45], 0.9);
    });
    s += R(36, 71 - 4.5, 0, 0, 0, null);
    s += R(40, 97, 120, 40, 5, p.ink3, p.brass, 2) + R(41, 98, 118, 38, 4, [p.brass, 0.48]);
    s += R(48, 104, 92, 26, 3, null, [p.brassDim, 0.95], 1);
    // 새김
    const flower = (x, y, q) => {
      let f = C(x, y, q * 0.34, null, [p.ink, 0.55], 0.9);
      for (let i = 0; i < 6; i++) { const a = (i * 60 + 30) * DEG; f += C(x + Math.cos(a) * q * 0.7, y + Math.sin(a) * q * 0.7, q * 0.3, null, [p.ink, 0.5], 0.8); }
      return f;
    };
    s += flower(68, 117, 8) + flower(94, 117, 9.5) + flower(120, 117, 8);
    s += specks(r, 50, 106, 88, 22, 4, [p.ink, 0.3], 0.7);
    // 열쇠 구멍 쪽 마구리
    s += R(144, 97, 16, 40, 4, [p.brassDim, 0.75], p.brass, 1.4) + R(150.4, 108, 3.6, 13, 1.8, p.ink) + C(152.2, 108.6, 3, p.ink);
    s += C(45, 102, 1.3, p.hanjiDim) + C(45, 132, 1.3, p.hanjiDim) + C(140, 102, 1.3, [p.hanjiDim, 0.8]) + C(140, 132, 1.3, [p.hanjiDim, 0.8]);
    s += L(44, 98.6, 156, 98.6, [p.hanji, 0.6], 1.1) + R(41, 128, 118, 8.5, 4, [p.ink, 0.3]);
    s += scuffs(p, r, 50, 104, 86, 22, Math.round(k.wear * 5));
    return done(k, shadowE(p, 102, 143, 66, 6.5), s, { tilt: 0.8, flip: true, py: 104 });
  };

  // 촛대에 꽂힌 초 한 자루. 불꽃이 가장 밝다.
  M.candle = (c, v) => {
    const k = kit(c, v, 'candle'), p = k.c, r = k.r;
    const top = 66 + k.wear * 18, lean = (r() - 0.5) * 5;
    let s = glow(p, 100, top - 18, 46);
    // 초
    s += R(89.5, top, 21, 116 - top, 2, p.hanjiDim) + R(89.5, top, 21, 116 - top, 2, [p.hanji, 0.42], [p.hanjiDim, 1], 0.8);
    s += R(89.5, top, 21, 15, 2, [p.brass, 0.3]) + R(91, top + 2, 4, 110 - top, 2, [p.hanji, 0.75]) + R(102.5, top + 1, 8, 114 - top, 2, [p.ink, 0.2]);
    s += E(100, top, 10.5, 3, p.hanji, p.hanjiDim, 0.8);
    const d1 = 12 + r() * 14, d2 = 8 + r() * 10;
    s += P('M90 ' + n(top) + 'c-2.4 4 0.6 ' + n(d1 * 0.5) + ' -0.6 ' + n(d1) + 'c0 3.4 4.4 3.4 4 0c-0.6 -5 0.8 -9 0 -' + n(d1) + 'Z', p.hanji, p.hanjiDim, 0.7);
    s += P('M106 ' + n(top) + 'c1.6 3 -0.4 ' + n(d2 * 0.5) + ' 0.4 ' + n(d2) + 'c0.2 3 3.6 3 3.4 0c-0.4 -4 0.6 -6 0.2 -' + n(d2) + 'Z', p.hanji, p.hanjiDim, 0.7);
    s += P('M100 ' + n(top + 0.5) + 'q' + n(lean * 0.2) + ' -4 ' + n(lean * 0.3) + ' -7', null, p.ink, 1.6);
    s += flame(p, 100 + lean * 0.3, top - 4.5, 34, lean);
    // 촛대
    s += E(100, 118, 28, 6.6, p.ink3, p.brass, 1.8) + E(100, 117.4, 22, 4.2, [p.brass, 0.4]) + P('M73 119.5a28 6.6 0 0 0 54 0l-3 5h-48Z', p.ink3, p.brass, 1.4) + P('M76 124h48l-3 -5q-21 6 -42 0Z', [p.brassDim, 0.6]);
    s += F('M94 125Q101 132 96 139Q89 146 95 152H105Q111 146 104 139Q99 132 106 125Z', p.ink3, [p.brass, 0.55], p.brass, 1.6);
    s += P('M95.6 127Q101 133 97 139.6Q92 146 96.4 151', null, [p.hanji, 0.5], 1) + E(100, 139.3, 6, 2, null, p.brass, 1);
    s += F('M70 161Q75 152 95 152H105Q125 152 130 161Z', p.ink3, [p.brass, 0.5], p.brass, 1.6) + E(100, 161, 30, 4.6, p.ink3, p.brass, 1.6) + E(100, 161, 29, 3.8, [p.brassDim, 0.6]);
    s += P('M76 158Q80 154 94 153.6', null, [p.hanji, 0.5], 1) + P('M79 113.6A28 6.6 0 0 1 96 111.5', null, [p.hanji, 0.6], 1);
    return done(k, shadowE(p, 100, 165, 40, 4.5), s, { tilt: 0.2, py: 162 });
  };

  // 등경에 올린 기름 등잔. 심지 끝에 불.
  M.lamp = (c, v) => {
    const k = kit(c, v, 'lamp'), p = k.c, r = k.r;
    const lean = (r() - 0.5) * 4, fx = 81, fy = 62;
    let s = glow(p, fx, fy - 14, 44);
    // 받침과 기둥
    s += F('M68 160Q74 148 96 147H104Q126 148 132 160Z', p.ink3, [p.brassDim, 0.55], p.brass, 1.6) + E(100, 160, 32, 5, p.ink3, p.brass, 1.6) + E(100, 160, 31, 4.2, [p.brassDim, 0.5]);
    s += R(96.4, 82, 7.2, 66, 1, p.ink3, p.brass, 1.4) + R(97, 82, 6, 66, 1, [p.brassDim, 0.6]) + L(98, 84, 98, 146, [p.hanji, 0.45], 0.8);
    s += E(100, 112, 7.5, 4.6, p.brassDim, p.brass, 1.3) + P('M94.6 110.6Q98 107.8 102 108.2', null, [p.hanji, 0.6], 0.9);
    s += P('M103.6 96h9v3.4h-9ZM103.6 126h7v3.4h-7Z', p.brassDim, p.brass, 1);
    // 기름받이 접시
    s += E(100, 82.5, 23, 4.6, p.ink3, p.brass, 1.5) + P('M77 82.5a23 4.6 0 0 0 46 0l-8 5.5h-30Z', p.ink3, p.brass, 1.3) + P('M79 84.6q21 6 42 0l-6 3.4h-30Z', [p.brassDim, 0.6]);
    // 등잔
    s += P('M80 68Q82 80.5 100 80.5Q118 80.5 120 68Z', p.hanjiDim, [p.hanji, 0.9], 1) + P('M80 68Q82 80.5 100 80.5Q94 78 91 68Z', [p.hanji, 0.8]) + P('M108 68Q107 78 100 80.5Q118 80.5 120 68Z', [p.ink, 0.22]);
    s += E(100, 68, 20, 4.4, p.hanji, p.hanjiDim, 1) + E(100, 68.4, 16.6, 3, p.brassDim) + P('M88 68Q96 66.4 106 67', null, [p.hanji, 0.5], 0.8);
    s += P('M98 68.4Q88 67.4 82.4 63.2', null, p.hanji, 1.8) + L(82.8, 63.5, fx, fy, p.ink, 1.8);
    s += flame(p, fx, fy - 0.5, 27, lean);
    s += P('M74 156Q79 150.6 94 149', null, [p.hanji, 0.5], 1);
    return done(k, shadowE(p, 100, 164, 42, 4.5), s, { tilt: 0.2, py: 162 });
  };

  // 받침대 위의 혼상(천구의). 별 점과 황도 고리.
  M.globe = (c, v) => {
    const k = kit(c, v, 'globe'), p = k.c, r = k.r;
    const cx = 100, cy = 88, R0 = 38;
    let s = F('M72 162Q78 151 97 150H103Q122 151 128 162Z', p.ink3, [p.brassDim, 0.55], p.brass, 1.6) + E(100, 162, 28, 4.4, p.ink3, p.brass, 1.6) + E(100, 162, 27, 3.6, [p.brassDim, 0.5]);
    s += R(96.6, 132, 6.8, 19, 1, p.ink3, p.brass, 1.4) + R(97.2, 132, 5.6, 19, 1, [p.brass, 0.5]) + E(100, 140, 6, 2.4, p.brassDim, p.brass, 1.1);
    s += P('M56 ' + cy + 'A44 44 0 0 0 144 ' + cy, null, p.brassDim, 4.6) + P('M56 ' + cy + 'A44 44 0 0 0 144 ' + cy, null, p.brass, 1.2, 'transform="translate(0 -1.6)"');
    // 지평환(뒤쪽 반)
    s += P('M52 ' + cy + 'A48 12 0 0 1 148 ' + cy, null, p.brassDim, 2.2);
    s += L(cx, cy - R0, cx, cy - R0 - 8, p.brass, 1.8) + C(cx, cy - R0 - 10, 2.6, p.brassDim, p.brass, 1.1);
    // 구
    s += C(cx, cy, R0, p.teal, p.brass, 1.6) + C(cx - 10, cy - 11, 25, [p.tealLight, 0.34]) + C(cx - 14, cy - 15, 13, [p.tealLight, 0.3]);
    s += P('M' + (cx + 27) + ' ' + (cy - 27) + 'A38 38 0 0 1 ' + (cx - 27) + ' ' + (cy + 27) + 'A50 50 0 0 0 ' + (cx + 27) + ' ' + (cy - 27) + 'Z', [p.ink, 0.42]);
    s += P('M' + cx + ' ' + (cy - R0) + 'A17 38 0 0 0 ' + cx + ' ' + (cy + R0) + 'M' + cx + ' ' + (cy - R0) + 'A17 38 0 0 1 ' + cx + ' ' + (cy + R0), null, [p.brassDim, 0.8], 0.8);
    s += P('M' + (cx - R0) + ' ' + cy + 'A38 10 0 0 0 ' + (cx + R0) + ' ' + cy, null, [p.brass, 0.85], 1);
    // 황도
    let ec = P('M' + (cx - R0) + ' ' + cy + 'A38 11 0 0 0 ' + (cx + R0) + ' ' + cy, null, p.brass, 1.5), tk = '';
    for (let a = 15; a <= 165; a += 15) tk += 'M' + n(cx + Math.cos(a * DEG) * 38) + ' ' + n(cy + Math.sin(a * DEG) * 11) + 'v2.6';
    ec += P(tk, null, p.brass, 0.8);
    s += G('rotate(-23.5 ' + cx + ' ' + cy + ')', ec);
    // 별
    const stars = [];
    for (let i = 0; i < 26; i++) {
      const a = r() * Math.PI * 2, q = Math.sqrt(r()) * 33, x = cx + Math.cos(a) * q, y = cy + Math.sin(a) * q;
      stars.push([x, y]);
      s += C(x, y, 0.6 + r() * r() * 1.3, [p.hanji, 0.55 + r() * 0.4]);
    }
    s += P('M' + stars.slice(0, 4).map((q) => n(q[0]) + ' ' + n(q[1])).join('L') + 'M' + stars.slice(8, 11).map((q) => n(q[0]) + ' ' + n(q[1])).join('L'), null, [p.hanji, 0.35], 0.6);
    s += P('M72 71A34 34 0 0 1 91 56', null, [p.hanji, 0.55], 1.4);
    // 지평환(앞쪽 반)
    s += P('M52 ' + cy + 'A48 12 0 0 0 148 ' + cy, null, p.brassDim, 4) + P('M52 ' + (cy - 1.2) + 'A48 12 0 0 0 148 ' + (cy - 1.2), null, p.brass, 1.2);
    let hk = '';
    for (let a = 20; a <= 160; a += 14) hk += 'M' + n(cx + Math.cos(a * DEG) * 48) + ' ' + n(cy + Math.sin(a * DEG) * 12 - 0.4) + 'v2.4';
    s += P(hk, null, [p.ink, 0.6], 0.8) + C(52, cy, 2.4, p.brassDim, p.brass, 1) + C(148, cy, 2.4, p.brassDim, p.brass, 1);
    return done(k, shadowE(p, 100, 166, 38, 4), s, { tilt: 0.3, py: 164 });
  };

  // 작은 십자가와 묵주.
  M.cross = (c, v) => {
    const k = kit(c, v, 'cross'), p = k.c, r = k.r;
    const cx = 100, cy = 50, rx = 37, ry = 21, tiltLoop = -6 + r() * 12;
    let loop = E(cx, cy, rx, ry, null, [p.brassDim, 0.9], 0.9);
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2 + Math.PI / 2, big = i % 6 === 3;
      const x = cx + Math.cos(a) * rx, y = cy + Math.sin(a) * ry;
      if (i === 0) continue;
      loop += C(x, y, big ? 3.9 : 2.8, big ? p.brass : p.brassDim, big ? p.brassDim : p.brass, 0.8) + C(x - 0.9, y - 0.9, 0.7, [p.hanji, 0.75]);
    }
    let s = G('translate(3 6)', E(cx, cy, rx, ry, null, [p.ink, 0.5], 4, rot(tiltLoop, cx, cy + ry)));
    s += G('rotate(' + n(tiltLoop) + ' ' + cx + ' ' + (cy + ry) + ')', loop);
    // 이음 패와 세 알
    s += L(100, 74, 100, 96, [p.brassDim, 0.9], 0.9);
    s += E(100, 75, 5, 6, p.brassDim, p.brass, 1.2) + P('M100 71.6v6.8M97.4 74.4h5.2', null, [p.ink, 0.6], 0.9);
    s += C(100, 85, 2.8, p.brassDim, p.brass, 0.8) + C(100, 91.6, 2.8, p.brassDim, p.brass, 0.8);
    // 십자가
    const body = 'M95 96h10l1 15h17l2 -1.5v13l-2 -1.5h-17l1.4 40l1.6 2h-13l1.6 -2l1.4 -40h-17l-2 1.5v-13l2 1.5h17Z';
    s += G('translate(3.5 6)', P(body, [p.ink, 0.5]));
    s += F(body, p.ink3, [p.brassDim, 0.75], p.brass, 1.7);
    s += P('M98.6 100l-0.4 11M96.6 125l-1.2 34M82 113.4h13', null, [p.hanji, 0.5], 0.9) + P('M103.6 124l1.2 35M105 119.6h16', null, [p.ink, 0.4], 1.4);
    s += C(100, 116, 4.6, p.ink3, p.brass, 1.1);
    let rays = '';
    for (let i = 0; i < 8; i++) { const a = i * 45 * DEG; rays += 'M' + n(100 + Math.cos(a) * 6) + ' ' + n(116 + Math.sin(a) * 6) + 'L' + n(100 + Math.cos(a) * 8.6) + ' ' + n(116 + Math.sin(a) * 8.6); }
    s += P(rays, null, p.brass, 0.9) + C(100, 116, 1.4, p.brass);
    s += scuffs(p, r, 94, 126, 10, 30, Math.round(k.wear * 3));
    return done(k, '', s, { tilt: 1 });
  };

  // 백자 찻잔. 가는 김이 끊기며 사라진다.
  M.cup = (c, v) => {
    const k = kit(c, v, 'cup'), p = k.c, r = k.r;
    const sway = (r() - 0.5) * 6;
    let s = '';
    // 김: 올라갈수록 끊기고 옅어진다
    s += P('M92 94C86 86 98 80 92 71', null, [p.hanji, 0.42], 1.4) + P('M' + n(93 + sway * 0.3) + ' 64C' + n(88 + sway) + ' 57 ' + n(98 + sway) + ' 53 ' + n(94 + sway) + ' 46', null, [p.hanji, 0.22], 1.1);
    s += P('M' + n(95 + sway) + ' 39C' + n(92 + sway * 1.5) + ' 35 ' + n(98 + sway * 1.5) + ' 32 ' + n(96 + sway * 1.5) + ' 28', null, [p.hanji, 0.1], 0.8);
    s += P('M109 92C115 86 105 81 110 74', null, [p.hanji, 0.28], 1.1) + P('M' + n(110 - sway * 0.4) + ' 67C' + n(113 - sway) + ' 62 ' + n(107 - sway) + ' 59 ' + n(110 - sway) + ' 54', null, [p.hanji, 0.12], 0.8);
    // 잔
    const body = 'M64 104C64 126 76 144 88 147H112C124 144 136 126 136 104Z';
    s += P(body, p.hanjiDim) + P(body, [p.hanji, 0.68], [p.hanjiDim, 1], 1.1);
    s += P('M116 104C116 126 110 141 103 147H112C124 144 136 126 136 104Z', [p.tealLight, 0.34]) + P('M126 104C126 124 118 140 110 147H112C124 144 136 126 136 104Z', [p.ink, 0.14]);
    s += P('M69.6 109C70.6 124 77 136 85.6 142.6', null, p.hanji, 1.8);
    s += P('M65.4 113Q100 124 134.6 113M66.6 117Q100 128 133.4 117', null, [p.tealLight, 0.85], 0.9);
    s += P('M86 147h28l-1.4 5.6h-25.2Z', p.hanjiDim, [p.hanjiDim, 1], 1) + P('M86 147h10l-1 5.6h-7.6Z', [p.hanji, 0.7]) + P('M104 147h10l-1.4 5.6h-8Z', [p.ink, 0.18]);
    s += E(100, 104, 36, 9, p.hanji, p.hanjiDim, 1.2) + E(100, 105, 32.4, 7.2, [p.hanjiDim, 0.75]) + E(100, 106.6, 28.6, 5.4, p.brassDim) + E(100, 106.6, 28.6, 5.4, [p.ink, 0.25]);
    s += P('M80 105.6Q92 102.6 106 103.6', null, [p.hanji, 0.45], 0.9);
    // 찻잔의 금
    const gx = 116 + r() * 12;
    s += P('M' + n(gx) + ' ' + n(111.6) + 'l' + n(-2 + r()) + ' 8l' + n(2.4 + r()) + ' 6l' + n(-2.4 - r()) + ' ' + n(6 + k.wear * 8), null, [p.ink, 0.6], 0.7);
    return done(k, shadowE(p, 100, 154, 40, 5), s, { tilt: 0.3, py: 152 });
  };

  // 코르크로 막은 작은 유리병. 라벨에 라틴 글자 하나. 병마다 해시로 빛깔이 조금씩 다르다.
  M.vial = (c, v) => {
    const k = kit(c, v, 'vial'), p = k.c, r = k.r;
    const warm = r() < 0.5;
    const liquid = warm ? [p.vermilionBright, 0.42] : [p.brass, 0.5];
    let s = '';
    const glass = 'M86 70h28v14c0 4 18 10 18 30v34c0 8-6 12-14 12H82c-8 0-14-4-14-12v-34c0-20 18-26 18-30Z';
    s += P(glass, [p.ink3, 0.9]) + P(glass, [p.tealLight, 0.22], [p.hanjiDim, 0.85], 1.2);
    s += P('M70 122c10 4 50 4 60 0v26c0 8-6 12-14 12H84c-8 0-14-4-14-12Z', liquid);
    s += P('M70 122c10 4 50 4 60 0', null, [p.hanji, 0.5], 0.8);
    s += R(84, 52, 32, 20, 4, p.brassDim, [p.ink, 0.6], 1) + R(86, 54, 10, 16, 3, [p.brass, 0.5]);
    s += R(80, 104, 40, 22, 2, [p.hanji, 0.86], [p.hanjiDim, 1], 0.8);
    s += P('M78 98C76 112 76 136 80 150', null, [p.hanji, 0.55], 1.6);
    s += specks(r, 100, 115, 14, 6, 3 + Math.round(k.wear * 4), [p.ink, 0.35], 0.6);
    return done(k, shadowE(p, 100, 162, 36, 5), s, { tilt: 1, py: 160 });
  };

  // 종이 위에 쏟아 놓은 마른 괴화(회화나무 꽃봉오리). 피를 멎게 하는 약재.
  M.sophora = (c, v) => {
    const k = kit(c, v, 'sophora'), p = k.c, r = k.r;
    const sheet = [[38, 64], [164, 58], [170, 150], [34, 156]];
    let s = G('translate(4 5)', P(deckle(sheet, r, 0.8, 10), [p.ink, 0.45])) + P(deckle(sheet, r, 0.8, 10), [p.hanji, 0.82], [p.hanjiDim, 0.9], 0.8);
    for (let i = 0; i < 26; i++) {
      const x = 70 + r() * 64, y = 84 + r() * 52, rx = 3.4 + r() * 2.4, a = r() * 180;
      s += E(x, y, rx, rx * 0.62, [p.brass, 0.75 + r() * 0.2], [p.brassDim, 0.9], 0.6, rot(a, x, y));
    }
    s += P('M60 132C82 118 100 120 124 98', null, [p.tealLight, 0.9], 1.4) + P('M96 116l-6-10M110 107l2-11', null, [p.tealLight, 0.8], 1.1);
    return done(k, '', s, { tilt: 0.8 });
  };

  // 약사발. 바닥에 검은 찌꺼기가 말라붙었다.
  M.bowl = (c, v) => {
    const k = kit(c, v, 'bowl'), p = k.c, r = k.r;
    const body = 'M44 96C46 122 68 142 86 145H114C132 142 154 122 156 96Z';
    let s = P(body, p.hanjiDim) + P(body, [p.hanji, 0.62], [p.hanjiDim, 1], 1.1);
    s += P('M122 96C122 120 114 138 106 145H114C132 142 154 122 156 96Z', [p.tealLight, 0.34]) + P('M138 96C138 118 126 138 112 145.4Q146 138 156 96Z', [p.ink, 0.16]);
    s += P('M49.6 104C53 120 64 132 78 139.6', null, p.hanji, 1.8);
    s += P('M84 145h32l-2 6.4h-28Z', p.hanjiDim, [p.hanjiDim, 1], 1) + P('M84 145h10l-0.6 6.4h-7.4Z', [p.hanji, 0.7]) + P('M106 145h10l-2 6.4h-8.6Z', [p.ink, 0.2]);
    // 아가리와 속
    s += E(100, 96, 56, 21, p.hanji, p.hanjiDim, 1.3) + E(100, 97.6, 51.4, 17.6, p.hanjiDim) + E(100, 97.6, 51.4, 17.6, [p.tealLight, 0.22]);
    s += P('M49 98A51.4 17.6 0 0 1 100 80Q64 86 58 104Z', [p.ink, 0.2]) + P('M151 99A51.4 17.6 0 0 1 104 115Q140 111 146 96Z', [p.hanji, 0.5]);
    // 물이 줄어든 자리와 찌꺼기
    s += E(100, 101, 42, 13, null, [p.brassDim, 0.8], 1) + E(100, 102.6, 35, 10.4, [p.brassDim, 0.3], [p.brassDim, 0.6], 0.8);
    s += P(blob(100 + r() * 4, 104.4, 27, 7.4, r, 12, 0.22), p.ink) + P(blob(96, 104, 17, 4, r, 10, 0.3), [p.brassDim, 0.34]) + P('M84 102.6Q94 100.4 106 101.4', null, [p.hanji, 0.3], 0.8);
    s += specks(r, 66, 97, 68, 13, 9, [p.ink, 0.6], 1) + specks(r, 82, 100, 36, 8, 4 + Math.round(k.wear * 4), [p.vermilionBright, 0.9], 0.9);
    s += P('M46.4 104Q100 126 153.6 104', null, [p.tealLight, 0.7], 0.9);
    return done(k, shadowE(p, 100, 153, 54, 6), s, { tilt: 0.3, py: 150 });
  };

  // 붓걸이에 걸쳐 둔 붓. 끝에 먹이 배어 있다.
  M.brush = (c, v) => {
    const k = kit(c, v, 'brush'), p = k.c, r = k.r;
    // 붓걸이(산 모양)
    let rest = F('M70 134Q74 106 84 118Q92 90 102 116Q110 104 116 134Z', p.hanjiDim, [p.hanji, 0.5], [p.hanji, 0.9], 1.1);
    rest += P('M96 110Q102 100 104 124H98Z', [p.ink, 0.16]) + P('M74 130Q77 113 83 119', null, p.hanji, 1.3) + P('M70 134Q93 140 116 134', null, [p.tealLight, 0.9], 1);
    rest += R(66, 134, 54, 6, 2, p.hanjiDim, [p.hanji, 0.9], 1) + R(66, 137.6, 54, 2.4, 1, [p.ink, 0.22]);
    // 붓(가로로 그린 뒤 기울인다)
    let b = R(70, 96.4, 100, 7.2, 2.4, p.ink3, p.brass, 1.3) + R(70.6, 97, 98.8, 6, 2, [p.brass, 0.75]);
    b += L(72, 98.4, 168, 98.4, [p.hanji, 0.6], 1) + L(72, 102.4, 168, 102.4, [p.ink, 0.35], 1.2);
    b += P('M100 96.4v7.2M102.4 96.4v7.2M136 96.4v7.2M138.4 96.4v7.2', null, [p.ink, 0.55], 0.9);
    b += P('M170 100q7 -7 10 0q-3 7 -10 0', null, p.tealLight, 1.3);
    b += R(60, 95.4, 11, 9.2, 1.6, p.ink2, p.brassDim, 1.2) + L(62, 97.2, 69, 97.2, [p.hanji, 0.35], 0.8);
    const tuft = 'M60 95.6C50 93.6 38 96.8 25 101C38 104 50 105.6 60 104.6Z';
    b += P(tuft, p.hanjiDim, [p.hanji, 0.8], 0.9) + P('M60 95.6C50 93.6 40 96.2 30 99.4C40 98.4 50 98.2 60 99Z', [p.hanji, 0.8]);
    b += P('M46 95.9C38 97.2 31 99.2 25 101C31 102.6 38 104 46 104.9Q42 100.4 46 95.9Z', p.ink) + P('M52 95C48 98.4 48 102 52 105.2Q46 104.6 44 104.6Q40 100.4 44 96.2Z', [p.ink, 0.5]);
    b += P('M58 97.6L36 100.4M58 102.6L36 101.6', null, [p.ink, 0.3], 0.6) + P('M43 97.6L29 100.6', null, [p.tealLight, 0.9], 0.8);
    let s = rest + G('rotate(-13 92 112)', G('translate(0 9)', b));
    s += C(31, 140, 2.6, p.ink) + C(30.2, 139.2, 0.8, [p.tealLight, 1]) + C(37.5, 142.5, 1, p.ink);
    s += scuffs(p, r, 100, 86, 50, 8, Math.round(k.wear * 3));
    return done(k, shadowE(p, 96, 142, 68, 5.5) + E(60, 141, 40, 3, [p.ink, 0.3]), s, { tilt: 0.6, flip: true, py: 120 });
  };

  // 거북 손잡이가 달린 네모난 어보. 바닥에 인주, 붉은 끈과 술.
  M.seal_stamp = (c, v) => {
    const k = kit(c, v, 'seal_stamp'), p = k.c, r = k.r;
    // 끈과 술(뒤)
    let s = P('M112 84C134 72 160 86 158 116', null, p.vermilion, 2.4) + P('M112 84C134 72 160 86 158 116', null, [p.vermilionBright, 0.7], 0.8);
    const tx = 158, ty = 118, sw = (r() - 0.5) * 6;
    s += P('M' + (tx - 3) + ' ' + ty + 'l' + n(-4 + sw) + ' 27h' + n(14) + 'l' + n(-4 - sw) + ' -27Z', p.vermilion, [p.ink, 0.4], 0.8);
    s += P('M' + (tx - 1) + ' ' + (ty + 4) + 'l' + n(-1.6 + sw * 0.6) + ' 22M' + (tx + 1.4) + ' ' + (ty + 4) + 'l' + n(1 + sw * 0.4) + ' 22M' + (tx + 3) + ' ' + (ty + 5) + 'l' + n(2.4 + sw * 0.3) + ' 20', null, [p.vermilionBright, 0.8], 0.7);
    s += C(tx, ty, 4, p.vermilion, [p.ink, 0.4], 0.8) + C(tx - 1.2, ty - 1.2, 1.2, [p.vermilionBright, 0.9]);
    // 인신(몸)
    s += F('M134 112L150 98V136L134 150Z', p.ink3, [p.brassDim, 0.6], p.brassDim, 1.6);
    s += F('M58 112L74 98H150L134 112Z', p.ink3, [p.brass, 0.62], p.brass, 1.6);
    s += R(58, 112, 76, 38, 1.5, p.ink3, p.brass, 2) + R(59, 113, 74, 36, 1, [p.brass, 0.46]);
    s += R(64.5, 118, 63, 20, 1, null, [p.brassDim, 0.95], 0.9) + P('M72 124h12v8h-12ZM90 123v10M96 124h10M101 124v9M112 123h8v10h-8ZM112 128h8', null, [p.ink, 0.5], 1.1);
    s += R(58, 143, 76, 7, 1, [p.vermilion, 0.9]) + P('M134 143L150 129V136L134 150Z', [p.vermilion, 0.7]) + P('M60 143q8 -3 14 0q10 -4 20 -0.6q12 -3.4 22 0q8 -2 16 0.6', null, [p.vermilion, 0.9], 1.6);
    s += L(60, 113.2, 132, 113.2, [p.hanji, 0.6], 1) + L(59.4, 115, 59.4, 141, [p.hanji, 0.35], 0.9) + L(76, 99.2, 148, 99.2, [p.hanji, 0.35], 0.8);
    // 거북 손잡이
    s += F('M84 100C76 100 67 95 68 87C69 80 79 80 84 86Z', p.ink3, [p.brass, 0.66], p.brass, 1.5) + C(73.6, 87.4, 1.1, p.ink) + P('M68.6 90.4q3 1.6 6 0.6', null, [p.ink, 0.6], 0.8);
    s += P('M124 99q9 -1 11 -7', null, p.brass, 2) + E(88, 103.5, 6, 2.6, p.brassDim, p.brass, 1.1) + E(120, 103.5, 6, 2.6, p.brassDim, p.brass, 1.1);
    s += F('M78 103C78 72 128 72 128 103Z', p.ink3, [p.brass, 0.62], p.brass, 1.8);
    s += P('M95 81l8 -3.4l8 3.4v8.6l-8 3.6l-8 -3.6ZM95 81l-9 -1M111 81l9 -1M95 89.6l-12 4M111 89.6l12 4M103 93.2v9.6M103 77.6v-3', null, [p.ink, 0.5], 1);
    s += P('M83 96C84 84 92 77 101 76', null, [p.hanji, 0.65], 1.3) + P('M114 78C122 82 126 92 126.6 102H116C117 92 117 84 114 78Z', [p.ink, 0.3]);
    s += scuffs(p, r, 64, 116, 60, 22, Math.round(k.wear * 4));
    return done(k, shadowE(p, 106, 155, 56, 6.5), s, { tilt: 0.3, py: 152 });
  };

  // 쇠띠를 두른 문서 금고. 가운데에 세 겹 다이얼.
  M.safe = (c, v) => {
    const k = kit(c, v, 'safe'), p = k.c, r = k.r;
    const cx = 96, cy = 102;
    let s = F('M40 48L50 39H166L156 48Z', p.teal, [p.hanji, 0.1], p.tealLight, 1.5);
    s += P('M156 48L166 39V148L156 158Z', p.ink2, p.tealLight, 1.5);
    s += R(40, 48, 116, 110, 2, p.teal, p.tealLight, 2) + R(41, 49, 114, 108, 1.5, [p.ink, 0.18]);
    s += R(47, 55, 102, 96, 1.5, null, [p.tealLight, 0.95], 1.1);
    [58, 138].forEach((y) => {
      s += R(40, y, 116, 9, 0, p.ink3, p.tealLight, 1) + P('M156 ' + y + 'l10 -9v9l-10 9Z', p.ink2, p.tealLight, 0.9);
      for (let x = 48; x <= 150; x += 14.5) s += C(x, y + 4.5, 1.6, [p.hanjiDim, 0.85]);
    });
    for (let y = 76; y <= 130; y += 18) s += C(44, y, 1.4, [p.hanjiDim, 0.7]) + C(152, y, 1.4, [p.hanjiDim, 0.55]);
    s += R(40, 80, 8.5, 15, 1.5, p.brassDim, p.brass, 1.1) + R(40, 112, 8.5, 15, 1.5, p.brassDim, p.brass, 1.1);
    // 다이얼
    s += C(cx + 2, cy + 3, 29, [p.ink, 0.45]);
    s += C(cx, cy, 28, p.ink2, p.brass, 2) + C(cx, cy, 27, [p.brass, 0.2]) + C(cx, cy, 20.5, [p.brass, 0.12], p.brassDim, 1.1) + C(cx, cy, 13, [p.brass, 0.16], p.brass, 1.2);
    const off = [r() * 30, r() * 30, r() * 45];
    let t1 = '', t2 = '', t3 = '';
    for (let i = 0; i < 12; i++) {
      const a = (i * 30 + off[0]) * DEG, b = (i * 30 + off[1]) * DEG;
      t1 += 'M' + n(cx + Math.cos(a) * 22.6) + ' ' + n(cy + Math.sin(a) * 22.6) + 'L' + n(cx + Math.cos(a) * 26) + ' ' + n(cy + Math.sin(a) * 26);
      t2 += 'M' + n(cx + Math.cos(b) * 15) + ' ' + n(cy + Math.sin(b) * 15) + 'L' + n(cx + Math.cos(b) * 18.6) + ' ' + n(cy + Math.sin(b) * 18.6);
    }
    for (let i = 0; i < 8; i++) { const a = (i * 45 + off[2]) * DEG; t3 += 'M' + n(cx + Math.cos(a) * 8.4) + ' ' + n(cy + Math.sin(a) * 8.4) + 'L' + n(cx + Math.cos(a) * 11) + ' ' + n(cy + Math.sin(a) * 11); }
    s += P(t1, null, [p.hanji, 0.8], 1.1) + P(t2, null, [p.hanji, 0.65], 1) + P(t3, null, [p.hanji, 0.6], 0.9);
    s += P('M' + cx + ' ' + (cy - 35) + 'l4 -6h-8Z', p.brass, p.brass, 1) + C(cx, cy, 5.4, p.brassDim, p.brass, 1.3) + C(cx - 1.4, cy - 1.4, 1.4, [p.hanji, 0.7]);
    s += P('M' + (cx - 24) + ' ' + (cy - 11) + 'A28 28 0 0 1 ' + (cx - 9) + ' ' + (cy - 26), null, [p.hanji, 0.5], 1.2);
    // 손잡이
    s += R(131, 98, 16, 7, 3.5, p.brassDim, p.brass, 1.3) + C(133.5, 101.5, 5, p.brassDim, p.brass, 1.3) + C(132.4, 100.4, 1.2, [p.hanji, 0.7]);
    s += L(42, 49.4, 154, 49.4, [p.hanji, 0.4], 0.9) + L(41.6, 51, 41.6, 155, [p.hanji, 0.22], 0.9) + R(40, 147, 116, 11, 0, [p.ink, 0.22]);
    s += R(45, 158, 12, 5, 1, p.ink2, p.tealLight, 1) + R(139, 158, 12, 5, 1, p.ink2, p.tealLight, 1);
    s += scuffs(p, r, 50, 70, 30, 60, Math.round(k.wear * 4));
    return done(k, shadowE(p, 104, 164, 66, 5.5), s, { tilt: 0.15, py: 160 });
  };

  // 막대 끝에 매단 궁궐의 사초롱. 속에서 빛이 배어 나온다.
  M.lantern = (c, v) => {
    const k = kit(c, v, 'lantern'), p = k.c, r = k.r;
    const sw = (r() - 0.5) * 5;
    let s = C(100, 104, 58, [p.brass, 0.05]) + C(100, 104, 45, [p.brass, 0.06]) + C(100, 104, 33, [p.brass, 0.08]);
    // 막대와 끈
    s += L(166, 28, 98, 42, p.brassDim, 3.4) + L(164, 27.4, 100, 40.6, [p.hanji, 0.4], 0.8) + L(100, 42, 100, 58, [p.hanjiDim, 0.9], 1) + C(100, 42, 2, p.brassDim, p.brass, 0.9);
    // 지붕
    s += F('M74 68L84 58H116L126 68Z', p.ink3, [p.brassDim, 0.4], p.brass, 1.5) + L(86, 59.4, 114, 59.4, [p.hanji, 0.4], 0.8);
    // 몸
    const body = 'M76 68H124Q131 104 122 140H78Q69 104 76 68Z';
    s += P(body, p.brassDim) + P(body, [p.brass, 0.75]);
    s += P('M76 68H124Q127.4 80 127.6 92H72.4Q72.6 80 76 68Z', [p.vermilion, 0.6]) + P('M73 118H127Q125.6 130 122 140H78Q74.4 130 73 118Z', [p.tealLight, 0.6]);
    s += E(100, 104, 20, 30, [p.hanji, 0.34]) + E(100, 106, 12, 19, [p.hanji, 0.42]) + E(100, 108, 5.6, 9, [p.hanji, 0.6]);
    s += P('M92 68Q86 104 91 140M108 68Q114 104 109 140M73 92H127M73 118H127', null, [p.ink3, 0.85], 1.3);
    s += P(body, null, p.brass, 1.6) + P('M79 72Q74 104 80 136', null, [p.hanji, 0.5], 1);
    // 밑받침과 술
    s += F('M78 140H122L117 149H83Z', p.ink3, [p.brassDim, 0.4], p.brass, 1.5);
    s += L(100, 149, 100, 154, p.vermilion, 1.4) + C(100, 155.6, 2.8, p.vermilion) +
      P('M98 158l' + n(-3 + sw) + ' 15h' + n(10) + 'l' + n(-3 - sw) + ' -15Z', p.vermilion) + P('M99.6 160l' + n(-1 + sw * 0.6) + ' 12M101.4 160l' + n(1.4 + sw * 0.4) + ' 12', null, [p.vermilionBright, 0.8], 0.7);
    return done(k, '', s, { tilt: 0.6, px: 100, py: 42 });
  };

  // 기와 담장 위에 앉은 얼룩 고양이. 옆모습, 꼬리는 아래로, 눈 두 점.
  M.cat = (c, v) => {
    const k = kit(c, v, 'cat'), p = k.c, r = k.r;
    const fur = p.tealLight, rim = [p.hanjiDim, 0.9], stripe = [p.ink, 0.62];
    // 담장
    let w = R(26, 145, 148, 27, 0, [p.teal, 0.85]) + P('M26 158h148M60 146v12M104 146v12M146 146v12M40 158v14M82 158v14M126 158v14M164 158v14', null, [p.ink, 0.5], 0.9);
    w += R(26, 145, 148, 5, 0, [p.ink, 0.4]);
    w += R(20, 132, 160, 7.5, 2.5, p.ink3, p.brassDim, 1.3) + L(23, 133.6, 177, 133.6, [p.hanjiDim, 0.5], 0.8);
    for (let x = 28; x <= 172; x += 12) w += P('M' + (x - 5) + ' 139.5a5 5 0 0 0 10 0Z', p.ink3, p.brassDim, 1) + C(x, 141, 1.1, [p.brassDim, 0.9]);
    // 꼬리
    const tailD = 'M128 126C140 131 144 147 140 159C138 166 131 166 132.5 160';
    let s = P(tailD, null, rim, 9) + P(tailD, null, fur, 7.2) + P('M138 136l5 -1.6M139.6 145l5.4 0.4M137.6 154l5 2', null, stripe, 2);
    // 몸
    const body = 'M79 132.5C72 116 75 101 86 91L101 86C122 92 138 112 134 132.5Z';
    s += P(body, fur, rim, 1.5);
    s += P('M80 130C77 118 79 105 87 96C85 108 86 120 89 132Z', [p.hanji, 0.3]);
    s += P('M106 90C103 96 103 102 105 108M114.6 95C112 101 112 107 114 113M122.4 102.6C120 108 120 113 121.6 118M129 112C127.4 116 127.4 120 128.4 124', null, stripe, 2.3);
    s += P('M111 132.5C107 117 119 106 131 112.6', null, [p.ink, 0.4], 1.2) + P('M90 132.5C88 121 90 110 94.6 102', null, [p.ink, 0.35], 1);
    s += P('M79.6 132.5q3.6 -4.6 8 0M88.4 132.5q3.6 -4.6 8 0', null, rim, 1.1);
    // 머리
    s += P('M72.6 66L70 45L85.6 57Z', fur, rim, 1.5) + P('M92 56.6L105.6 44L106 65Z', fur, rim, 1.5);
    s += P('M74.6 60L73.4 50.6L80.6 56.6Z', [p.ink, 0.45]) + P('M96.6 57L103.4 50.4L103.6 60.6Z', [p.ink, 0.45]);
    s += E(88.5, 72, 19, 15.6, fur, rim, 1.5);
    s += P('M84.4 58.6v5.4M88.5 57.6v6.6M92.6 58.6v5.4M71.6 73.4h5M72.4 77.6h4.4M105.4 73.4h-5M104.6 77.6h-4.4', null, stripe, 1.5);
    s += P('M82 79.6Q88.5 88 95 79.6Q88.5 83 82 79.6Z', [p.hanji, 0.28]);
    [81.4, 95.6].forEach((x) => { s += E(x, 71.6, 3.5, 3.9, p.brass, p.ink, 0.7) + E(x, 71.6, 1, 3, p.ink) + C(x - 1, 70.2, 0.7, [p.hanji, 0.95]); });
    s += P('M87.2 77.8h2.6l-1.3 1.7Z', p.hanjiDim) + P('M88.5 79.5q-1.6 2.2 -3.6 1.2M88.5 79.5q1.6 2.2 3.6 1.2', null, [p.ink, 0.6], 0.8);
    s += P('M79 79l-12 -1.6M79 81l-11 2.4M98 79l12 -1.6M98 81l11 2.4', null, [p.hanji, 0.5], 0.6);
    s += P('M73 63Q78 57.4 86 56.6', null, [p.hanji, 0.5], 1) + P('M102 87Q118 92 127 104', null, [p.hanji, 0.4], 1);
    return done(k, w, s, { tilt: 0, flip: true });
  };

  // 목을 뽑고 우는 수탉의 옆모습.
  M.rooster = (c, v) => {
    const k = kit(c, v, 'rooster'), p = k.c, r = k.r;
    const fur = p.teal, edge = p.brass;
    // 횃대
    let w = R(50, 154, 104, 6.5, 3, p.ink3, p.brassDim, 1.3) + L(54, 155.6, 150, 155.6, [p.hanjiDim, 0.4], 0.8) + P('M70 160.5v12M132 160.5v12', null, p.brassDim, 3);
    // 꼬리 깃
    let s = F('M120 98C118 62 142 38 170 50C152 52 138 72 136 102Z', fur, [p.tealLight, 0.5], edge, 1.4);
    s += F('M127 100C132 72 154 58 174 72C160 72 148 86 142 106Z', fur, [p.tealLight, 0.3], edge, 1.3);
    s += F('M130 104C142 88 162 84 174 98C162 96 152 102 144 113Z', fur, [p.tealLight, 0.15], edge, 1.2);
    s += P('M126 92C128 70 144 52 160 50M133 98C140 80 154 70 166 70M138 106C148 96 158 93 168 96', null, [p.hanji, 0.3], 0.8);
    // 다리
    s += P('M98 126L95 151M110 127L111 151', null, edge, 2) + P('M95 151l-8 4M95 151l-1 6M95 151l7 4M95 148l5 -2M111 151l-8 4M111 151l0 6M111 151l8 4M111 148l5 -2', null, edge, 1.5);
    // 몸
    const body = 'M78 106C70 92 69 74 73 58C74 46 88 44 91 54C93 70 98 84 114 88C124 90 130 96 131 104C132 118 122 128 108 130C94 132 82 122 78 106Z';
    s += P(body, fur, edge, 1.6) + P('M80 104C74 92 73 78 76 62C80 76 82 92 90 104Z', [p.brass, 0.3]);
    s += P('M78 64C77 78 79 90 84 100M83 62C82 74 84 86 89 96M88 64C88 74 91 84 96 92', null, [p.brass, 0.75], 1);
    // 날개
    s += F('M92 98C104 93 122 98 126 108C116 118 100 118 90 108Z', fur, [p.tealLight, 0.55], edge, 1.3) + P('M98 102C106 100 114 102 120 107M96 107C104 106 112 108 117 112', null, [p.hanji, 0.35], 0.8);
    s += P('M110 126C120 122 127 114 129 104C131 116 124 127 110 126Z', [p.ink, 0.4]);
    // 볏과 턱볏
    s += P('M73 50C69 41 75 37 78 44C77 34 85 33 85 42C87 35 94 37 91 45C94 43 97 47 92 53Z', p.vermilion, [p.vermilionBright, 0.9], 0.8);
    s += P('M73 60C68 65 70 74 75 72C79 70 78 63 75.6 60Z', p.vermilion, [p.vermilionBright, 0.9], 0.8);
    // 벌린 부리
    s += P('M73.6 52L57 38L76 47Z', p.brass, edge, 1) + P('M73 56L60 49L75 53.6Z', p.brassDim, edge, 1);
    s += C(80.4, 53.4, 1.7, p.hanji) + C(80.4, 53.4, 0.7, p.ink);
    // 울음
    const q = r() * 3;
    s += P('M50 34l-7 -6M46 44l-9 -1M56 27l-3 -8', null, [p.hanji, 0.4 + q * 0.03], 1.1);
    s += P('M90 54C92 70 98 84 113 88', null, [p.hanji, 0.3], 1);
    return done(k, w, s, { tilt: 0, flip: true });
  };

  // 돌로 쌓은 봉수대의 연조. 불이 올랐다.
  M.beacon = (c, v) => {
    const k = kit(c, v, 'beacon'), p = k.c, r = k.r;
    let s = glow(p, 100, 58, 48) + C(100, 60, 22, [p.vermilionBright, 0.1]);
    s += P('M110 34C102 26 116 20 110 10', null, [p.hanjiDim, 0.22], 2.4) + P('M96 30C90 22 100 18 96 10', null, [p.hanjiDim, 0.14], 1.8);
    // 돌탑
    const lx = (y) => 74 - (y - 86) * (18 / 76), rx = (y) => 126 + (y - 86) * (18 / 76);
    s += F('M56 162L74 86H126L144 162Z', p.teal, [p.hanji, 0.05], p.tealLight, 1.8);
    s += P('M118 86H126L144 162H124C124 130 122 106 118 86Z', [p.ink, 0.32]);
    let cr = '', jt = '';
    const ys = [86, 98, 110, 122, 135, 148, 162];
    for (let i = 1; i < ys.length - 1; i++) cr += 'M' + n(lx(ys[i])) + ' ' + ys[i] + 'H' + n(rx(ys[i]));
    for (let i = 0; i < ys.length - 1; i++) {
      const y0 = ys[i], y1 = ys[i + 1], a = lx(y0) + 6, b = rx(y0) - 6, m = 3 + (i % 2);
      for (let j = 0; j < m; j++) { const x = a + ((j + (i % 2 ? 0.5 : 0.9)) / m) * (b - a) + (r() - 0.5) * 4; if (i >= 4 && x > 86 && x < 114) continue; jt += 'M' + n(x) + ' ' + y0 + 'V' + y1; }
    }
    s += P(cr, null, [p.tealLight, 0.9], 1) + P(jt, null, [p.tealLight, 0.75], 0.9);
    s += P('M57.6 160L75.4 88', null, [p.hanji, 0.3], 1.2) + specks(r, 70, 92, 60, 64, 7, [p.hanjiDim, 0.22], 0.9);
    // 아궁이
    s += P('M89 162V146a11 11 0 0 1 22 0V162Z', p.ink, p.tealLight, 1.2) + E(100, 158, 7, 3, [p.vermilionBright, 0.5]) + E(100, 159, 3.6, 1.6, [p.brass, 0.7]);
    // 굴뚝 테
    s += R(69, 79, 62, 8, 2.5, p.teal, p.tealLight, 1.6) + L(71, 80.6, 129, 80.6, [p.hanji, 0.3], 0.9) + R(100, 80, 31, 7, 2.5, [p.ink, 0.3]);
    // 불
    const l1 = (r() - 0.5) * 6;
    s += P('M80 80C72 66 84 62 82 50C90 58 90 66 88 80Z', [p.vermilionBright, 0.9]) + P('M112 80C118 70 126 66 122 52C116 60 110 68 110 80Z', [p.vermilionBright, 0.9]);
    s += P('M84 80C76 62 94 58 ' + n(94 + l1) + ' 36C102 50 114 52 ' + n(108 + l1) + ' 32C122 50 126 66 116 80Z', [p.brass, 0.96]);
    s += P('M92 80C87 68 99 62 ' + n(100 + l1 * 0.6) + ' 50C106 60 111 70 107 80Z', p.hanji);
    s += specks(r, 82, 18, 40, 26, 6, [p.brass, 0.9], 0.9) + C(120 + r() * 8, 34 + r() * 8, 1, p.vermilionBright);
    return done(k, shadowE(p, 100, 164, 64, 5.5), s, { tilt: 0.15, py: 162 });
  };

  // 소박한 나무 관. 비스듬히 본 천판 위에 흰 천.
  M.coffin = (c, v) => {
    const k = kit(c, v, 'coffin'), p = k.c, r = k.r;
    let s = P('M30 140L74 166L178 110L172 100Z', [p.ink, 0.5]);
    s += F('M28 110L72 134V158L28 134Z', p.ink3, [p.brassDim, 0.62], p.brass, 1.6);
    s += F('M72 134L170 80V104L72 158Z', p.ink3, [p.brassDim, 0.42], p.brass, 1.6);
    s += P('M32 119l36 20M32 127l36 20M78 138.6L166 90M78 148L166 99', null, [p.ink, 0.35], 0.9);
    s += F('M28 110L126 58L170 80L72 134Z', p.ink3, [p.brassDim, 0.8], p.brass, 1.8) + P('M28 110L126 58L170 80L72 134Z', [p.hanji, 0.07]);
    s += P('M28 115L72 139L170 85', null, [p.brassDim, 0.95], 1);
    // 널 이음과 나비장
    s += P('M50 122L148 69', null, [p.ink, 0.55], 1.1);
    [0.16, 0.84].forEach((t) => {
      const x = 50 + 98 * t, y = 122 - 53 * t;
      s += P('M' + n(x - 7) + ' ' + n(y - 1) + 'l6 2l6 -9l5 6l-6 2l-6 9Z', p.ink, [p.brass, 0.6], 0.8);
    });
    let g = '';
    for (let i = 0; i < 6; i++) { const t = 0.08 + r() * 0.7, u = 0.12 + r() * 0.76, x = 28 + 98 * t + 44 * u, y = 110 - 52 * t + 24 * u; g += 'M' + n(x) + ' ' + n(y) + 'l' + n(12 + r() * 10) + ' ' + n(-6.4 - r() * 5); }
    s += P(g, null, [p.ink, 0.32], 0.8);
    s += P('M30 110L126 59.2', null, [p.hanji, 0.5], 1);
    // 흰 천
    const t1 = 0.34 + r() * 0.06, t2 = t1 + 0.25;
    const a = [28 + 98 * t1, 110 - 52 * t1], b = [28 + 98 * t2, 110 - 52 * t2], c2 = [72 + 98 * t2, 134 - 54 * t2], d = [72 + 98 * t1, 134 - 54 * t1];
    const hang = 'M' + n(d[0]) + ' ' + n(d[1]) + 'L' + n(c2[0]) + ' ' + n(c2[1]) + 'L' + n(c2[0] + 1) + ' ' + n(c2[1] + 30) + 'q-5 5 -9 1q-4 6 -8 2q-5 5 -8.6 -0.4L' + n(d[0] - 1) + ' ' + n(d[1] + 33) + 'Z';
    s += P(hang, p.hanjiDim, [p.hanjiDim, 1], 0.8) + P(hang, [p.hanji, 0.4]);
    s += P('M' + n(d[0] + 8) + ' ' + n(d[1] - 2) + 'l-1 30M' + n(d[0] + 17) + ' ' + n(d[1] - 7) + 'l1 31', null, [p.ink, 0.25], 0.9);
    s += P('M' + n(a[0] - 3) + ' ' + n(a[1] - 1.6) + 'L' + n(b[0] - 3) + ' ' + n(b[1] - 1.6) + 'L' + n(c2[0]) + ' ' + n(c2[1]) + 'L' + n(d[0]) + ' ' + n(d[1]) + 'Z', p.hanji, [p.hanjiDim, 1], 0.8);
    s += P('M' + n((a[0] + b[0]) / 2 - 3) + ' ' + n((a[1] + b[1]) / 2 - 1.6) + 'L' + n((c2[0] + d[0]) / 2) + ' ' + n((c2[1] + d[1]) / 2) + 'M' + n(a[0] * 0.75 + b[0] * 0.25 - 3) + ' ' + n(a[1] * 0.75 + b[1] * 0.25 - 1) + 'l30 16', null, [p.hanjiDim, 0.85], 0.8);
    s += P('M' + n(a[0] - 3) + ' ' + n(a[1] - 1.6) + 'l-6 6l3 -7Z', p.hanjiDim);
    return done(k, '', s, { tilt: 0.6 });
  };

  // 청동 종. 용뉴, 유곽, 당좌.
  M.bell = (c, v) => {
    const k = kit(c, v, 'bell'), p = k.c, r = k.r;
    const body = 'M72 60Q100 50 128 60C137 86 143 114 139 154H61C57 114 63 86 72 60Z';
    // 용뉴와 들보
    let s = R(46, 26, 108, 8, 2, p.ink3, p.brassDim, 1.3) + L(49, 27.6, 151, 27.6, [p.hanjiDim, 0.4], 0.8);
    s += P('M88 56C84 36 116 36 112 56', null, p.brassDim, 5.6) + P('M88 56C84 36 116 36 112 56', null, p.brass, 1.4, 'transform="translate(-1 -1.4)"');
    s += P('M86 52l-5 -3M114 52l5 -3', null, p.brass, 1.6);
    s += P(body, p.teal, p.brass, 2) + P(body, [p.tealLight, 0.26]);
    s += P('M116 55C126 82 132 112 128 154H139C143 114 137 86 128 60Z', [p.ink, 0.36]);
    s += P('M71 63Q100 53 129 63L131.4 71Q100 61 68.6 71Z', [p.brass, 0.4], p.brass, 1) + P('M60.6 141H139.4L139 154H61Z', [p.brass, 0.4], p.brass, 1);
    s += P('M74 66.6q3 -3.4 6 0q3 -3.4 6 -1q3 -3.6 6 -1.4q3 -3.4 6 -0.8q3 -2.8 6 0.2q3 -3 6 0.8q3 -2.4 6 1.4q3 -2 6 1.8M64 147.5q4 -4 8 0q4 -4 8 0q4 -4 8 0q4 -4 8 0q4 -4 8 0q4 -4 8 0q4 -4 8 0q4 -4 8 0q4 -4 8 0', null, [p.brass, 0.8], 0.8);
    // 유곽 두 자리
    [74, 106].forEach((x) => {
      s += R(x, 77, 20, 20, 1, [p.ink, 0.25], p.brass, 1);
      for (let i = 0; i < 9; i++) s += C(x + 4.4 + (i % 3) * 5.6, 81.4 + Math.floor(i / 3) * 5.6, 1.3, [p.brass, 0.9]);
    });
    // 당좌
    s += C(100, 121, 10, [p.ink, 0.25], p.brass, 1.2) + C(100, 121, 4, null, p.brass, 1);
    for (let i = 0; i < 8; i++) { const a = i * 45 * DEG; s += C(100 + Math.cos(a) * 7, 121 + Math.sin(a) * 7, 1.1, [p.brass, 0.9]); }
    s += P('M71 72C64 98 62 124 64 140', null, [p.hanji, 0.4], 2) + P('M75 64Q88 58 100 57', null, [p.hanji, 0.45], 1);
    s += specks(r, 68, 100, 60, 38, 5 + Math.round(k.wear * 10), [p.tealLight, 0.9], 1.2);
    return done(k, shadowE(p, 100, 165, 46, 4.5), s, { tilt: 0.5, px: 100, py: 30 });
  };

  // 끈에 꿴 나무 호패.
  M.tag = (c, v) => {
    const k = kit(c, v, 'tag'), p = k.c, r = k.r;
    const slab = 'M76 58L84 48H116L124 58V160H76Z';
    const cordD = 'M100 60C90 44 96 26 112 26C128 26 132 44 122 52C114 58 120 66 134 64C146 62 152 52 160 58';
    let s = P(cordD, null, [p.ink, 0.5], 3, 'transform="translate(3 5)"') + G('translate(5 6)', P(slab, [p.ink, 0.5]));
    s += P(cordD, null, p.tealLight, 2.6) + P(cordD, null, [p.hanji, 0.4], 0.8, 'stroke-dasharray="1.4 2.6" ' + BUTT);
    s += C(160, 58, 3, p.tealLight, [p.ink, 0.4], 0.8) + P('M160 60l-4 16M161 60l0 17M162 60l4 16M163 59l7 14', null, p.tealLight, 1.3);
    s += F(slab, p.ink3, [p.brassDim, 0.85], p.brass, 1.9);
    let g = '';
    for (let i = 0; i < 6; i++) { const x = 81 + i * 7.6 + r() * 2; g += 'M' + n(x) + ' ' + n(62 + r() * 20) + 'q' + n(-1 + r() * 2) + ' ' + n(30) + ' ' + n(-1 + r() * 2) + ' ' + n(50 + r() * 30); }
    s += P(g, null, [p.ink, 0.25], 0.8);
    s += C(100, 59.5, 4.2, p.ink, p.brassDim, 1.1);
    s += P(cordD.slice(0, cordD.indexOf('C112')), null, p.tealLight, 2.6);
    // 새긴 글
    const col = column(100, 72, 132, 13, r);
    s += G('translate(0.8 0.8)', P(col, null, [p.hanji, 0.3], 1.8)) + P(col, null, [p.ink, 0.9], 2);
    s += P(column(115, 96, 132, 5.4, r), null, [p.ink, 0.75], 1);
    // 낙인
    s += R(90, 140, 20, 13, 1, [p.ink, 0.3], [p.ink, 0.85], 1.6) + P('M94 143.4v6.4M94 143.4h5v6.4M103 143.4h4M105 143.4v6.4M102 146.6h6', null, [p.ink, 0.85], 1.1);
    s += L(77.6, 60, 77.6, 158, [p.hanji, 0.45], 1) + L(85, 49.4, 115, 49.4, [p.hanji, 0.5], 0.9) + R(76, 150, 48, 10, 0, [p.ink, 0.22]);
    s += scuffs(p, r, 80, 70, 36, 70, Math.round(k.wear * 6));
    return done(k, '', s, { rot: 8, tilt: 1, px: 104, py: 100 });
  };

  // ══════════════════════════════════════════ 문서 ══════════════════════════════════════════

  // 실로 묶은 실록. 세로줄이 그어진 면을 펼쳤고, 한 줄이 주홍으로 짚여 있다.
  M.sillok = (c, v) => {
    const k = kit(c, v, 'sillok'), p = k.c, r = k.r;
    const qb = (a, m, b, t) => (1 - t) * (1 - t) * a + 2 * t * (1 - t) * m + t * t * b;
    const topY = (x) => { const t = x < 100 ? (x - 32) / 68 : (x - 100) / 68; return qb(56, 48, 56, t); };
    const botY = (x) => (x < 100 ? qb(148, 142, 150, (x - 32) / 68) : qb(150, 142, 148, (x - 100) / 68));
    // 밑에 깔린 다른 권(묶은 등이 위로 보인다)
    let under = R(52, 22, 112, 60, 1, p.teal, p.brassDim, 1.2) + R(52, 22, 112, 60, 1, [p.tealLight, 0.25]);
    let th = 'M52 30H164';
    [64, 86, 108, 130, 152].forEach((x) => { th += 'M' + x + ' 30V22'; under += C(x, 30, 1.3, p.ink, p.hanjiDim, 0.7); });
    under += P(th, null, p.hanjiDim, 1.2) + R(60, 36, 34, 10, 0.5, [p.hanji, 0.85]) + P('M64 41h4M71 39v4M76 41h5M84 39v4M88 41h3', null, [p.ink, 0.7], 0.9);
    let s = G('rotate(' + n(4 + r() * 5) + ' 108 52)', under);
    // 펼친 책: 표지, 책장 더미, 두 면
    s += P('M27 55Q64 45 100 55Q136 45 173 55V152Q136 145 100 154.6Q64 145 27 152Z', p.teal, p.brassDim, 1.3);
    s += P('M32 150.6Q66 144.6 100 152.6Q134 144.6 168 150.6', null, [p.hanjiDim, 0.9], 0.9);
    s += P('M32 56Q66 48 100 56V150Q66 142 32 148Z', p.hanjiDim) + P('M32 56Q66 48 100 56V150Q66 142 32 148Z', [p.hanji, 0.72], [p.hanjiDim, 1], 0.8);
    s += P('M100 56Q134 48 168 56V148Q134 142 100 150Z', p.hanjiDim) + P('M100 56Q134 48 168 56V148Q134 142 100 150Z', [p.hanji, 0.82], [p.hanjiDim, 1], 0.8);
    s += P('M92 54.4Q96 55 100 56V150Q96 149 92 148.2Z', [p.ink, 0.2]) + P('M100 56Q104 55 108 54.4V148.2Q104 149 100 150Z', [p.ink, 0.1]);
    const hi = 1 + Math.floor(r() * 4);
    const page = (x0, right) => {
      let rule = '', frame = '', text = '', red = '', band = '';
      const xs = [];
      for (let i = 0; i <= 6; i++) xs.push(x0 + i * (56 / 6));
      xs.forEach((x, i) => { rule += 'M' + n(x) + ' ' + n(topY(x) + 6) + 'V' + n(botY(x) - 6); frame += (i ? 'L' : 'M') + n(x) + ' ' + n(topY(x) + 6); });
      xs.slice().reverse().forEach((x) => { frame += 'L' + n(x) + ' ' + n(botY(x) - 6); });
      for (let i = 0; i < 6; i++) {
        const x = (xs[i] + xs[i + 1]) / 2, y0 = topY(x) + 9, y1 = botY(x) - 8 - (r() < 0.25 ? r() * 30 : 0);
        const col = column(x, y0, y1, 5.6, r);
        if (right && i === 6 - 1 - hi) {
          red = col;
          band = P('M' + n(xs[i] + 0.6) + ' ' + n(topY(xs[i]) + 6.6) + 'L' + n(xs[i + 1] - 0.6) + ' ' + n(topY(xs[i + 1]) + 6.6) + 'V' + n(botY(xs[i + 1]) - 6.6) + 'L' + n(xs[i] + 0.6) + ' ' + n(botY(xs[i]) - 6.6) + 'Z', [p.vermilion, 0.2]);
        } else text += col;
      }
      return band + P(rule, null, [p.ink, 0.3], 0.6) + P(frame + 'Z', null, [p.ink, 0.65], 1) + P(text, null, [p.ink, 0.82], 1) + (red ? P(red, null, p.vermilion, 1.3) : '');
    };
    s += page(37, false) + page(107, true);
    s += L(100, 56, 100, 150, [p.ink, 0.5], 1.4);
    s += fibres(p, r, 38, 62, 124, 78, 6);
    return done(k, shadowE(p, 100, 157, 76, 6), s, { tilt: 0.6 });
  };

  // 승정원일기. 날마다의 기사가 ○표로 시작해 길이가 제각각 이어진다.
  M.ilgi = (c, v) => {
    const k = kit(c, v, 'ilgi'), p = k.c, r = k.r;
    let s = R(55, 40, 104, 130, 1, [p.ink, 0.5]);
    // 두꺼운 책장 더미
    for (let i = 4; i >= 1; i--) s += R(46 + i * 1.3, 34 + i * 1.7, 104, 130, 1, p.hanjiDim, [p.ink, 0.35], 0.6);
    const d = deckle([[46, 34], [150, 34], [150, 164], [46, 164]], r, 0.5, 10);
    s += P(d, p.hanjiDim) + P(d, [p.hanji, 0.8], [p.hanjiDim, 1], 0.8);
    // 묶은 자리
    s += R(139, 34.5, 11, 129, 0, [p.hanjiDim, 0.55]) + L(139, 35, 139, 163, [p.ink, 0.3], 0.8);
    const ys = [42, 70.5, 99, 127.5, 156];
    let th = 'M144 34V164';
    ys.forEach((y) => { th += 'M144 ' + y + 'H150'; });
    s += P(th, null, p.tealLight, 1.5);
    ys.forEach((y) => { s += C(144, y, 1.3, p.ink, p.tealLight, 0.7); });
    // 날짜 머리글
    s += P(column(130.5, 41, 92, 8, r), null, [p.ink, 0.88], 1.4);
    // 기사들
    let text = '', marks = '';
    for (let i = 0; i < 7; i++) {
      const x = 119.5 - i * 10.4, head = r() < 0.72 || i === 0;
      if (head) { marks += C(x, 44.5, 2.1, null, [p.ink, 0.85], 1); text += column(x, 50, 96 + r() * 62, 5.6, r); } else text += column(x, 56, 80 + r() * 78, 5.6, r);
    }
    s += marks + P(text, null, [p.ink, 0.8], 1);
    // 찌(표시 쪽지)
    const mx = 60 + Math.floor(r() * 5) * 10.4;
    s += R(mx - 3.4, 25, 6.8, 20, 0.5, [p.vermilion, 0.92]) + L(mx - 3.4, 34.4, mx + 3.4, 34.4, [p.ink, 0.3], 0.6);
    s += R(49, 37, 88, 124, 2, null, [p.brassDim, 0.09 + k.wear * 0.08], 5) + fibres(p, r, 52, 44, 80, 110, 7);
    return done(k, '', s, { rot: -5, tilt: 1 });
  };

  // 신주무원록. 사람 몸 그림(시형도)에 점을 찍고 풀이를 달았다.
  M.muwonrok = (c, v) => {
    const k = kit(c, v, 'muwonrok'), p = k.c, r = k.r;
    let s = '';
    for (let i = 3; i >= 1; i--) s += R(42 - i * 1.4, 34 + i * 1.6, 114, 132, 1, p.hanjiDim, [p.ink, 0.35], 0.6);
    s += sheet(k, 42, 34, 114, 132, { fib: 8 });
    s += R(49, 41, 100, 118, 0, null, [p.ink, 0.7], 1.2) + R(51.4, 43.4, 95.2, 113.2, 0, null, [p.ink, 0.4], 0.6);
    s += L(134, 43.4, 134, 156.6, [p.ink, 0.45], 0.7) + P(column(141.4, 48, 122, 8.6, r), null, [p.ink, 0.88], 1.4);
    // 몸 그림
    const fig = 'M92 51c5 0 8 4 8 9s-3 8 -5 9c6 1 10 3 12 8l6 26l-5 2l-6 -20l-1 22l3 40h-7l-4 -34h-2l-4 34h-7l3 -40l-1 -22l-6 20l-5 -2l6 -26c2 -5 6 -7 12 -8c-2 -1 -5 -4 -5 -9s3 -9 8 -9Z';
    s += P(fig, [p.hanjiDim, 0.4], [p.ink, 0.85], 1.2) + P('M92 72v38', null, [p.ink, 0.4], 0.7, 'stroke-dasharray="2 2.4"') + P('M86 84q6 3 12 0M87 96q5 2 10 0', null, [p.ink, 0.4], 0.7);
    // 짚은 자리와 풀이
    const pts = [[89, 59, 62, 52], [95, 59, 122, 50], [92, 64.4, 122, 70], [92, 86, 62, 80], [80, 100, 60, 112], [103, 100, 122, 100], [92, 104, 124, 128]];
    let lead = '', note = '';
    pts.forEach((q) => {
      lead += 'M' + q[0] + ' ' + q[1] + 'L' + q[2] + ' ' + q[3];
      note += column(q[2] + (q[2] < 92 ? -3.4 : 3.4), q[3] - 3, q[3] + 13 + r() * 12, 4.6, r);
    });
    s += P(lead, null, [p.ink, 0.5], 0.6) + P(note, null, [p.ink, 0.8], 0.9);
    pts.forEach((q, i) => { s += C(q[0], q[1], i < 3 ? 1.5 : 1.3, i < 3 || i === 3 ? p.vermilion : [p.ink, 0.85]); });
    s += P(column(60, 134, 154, 4.6, r) + column(68, 138, 154, 4.6, r), null, [p.ink, 0.7], 0.9);
    return done(k, '', s, { rot: 4, tilt: 1 });
  };

  // 약방문 한 장. 약재 이름과 분량이 세로로 늘어서고, 끝에 의원의 수결.
  M.prescription = (c, v) => {
    const k = kit(c, v, 'prescription'), p = k.c, r = k.r;
    let s = sheet(k, 60, 30, 80, 140, { fib: 8 });
    s += R(60.6, 77, 78.8, 46, 0, [p.hanjiDim, 0.24]) + P('M60 77H140M60 123H140', null, [p.hanjiDim, 0.95], 0.8) + P('M60 78H140M60 124H140', null, [p.hanji, 0.9], 0.6);
    // 머리글
    s += P(column(130, 38, 72, 8.4, r), null, [p.ink, 0.88], 1.5);
    // 약재와 분량
    let herb = '', dose = '';
    [115.6, 100.2, 84.8].forEach((x, ci) => {
      let y = 40 + ci * 3;
      for (let i = 0; i < 4; i++) {
        herb += glyph(x, y, 6.8, r) + glyph(x, y + 8.6, 6.8, r);
        if (r() < 0.4) { herb += glyph(x, y + 17.2, 6.8, r); y += 8.6; }
        dose += glyph(x + 3.4, y + 18.2, 3.6, r) + glyph(x + 3.4, y + 23, 3.6, r);
        y += 30;
        if (y > 128) break;
      }
    });
    s += P(herb, null, [p.ink, 0.84], 1.15) + P(dose, null, [p.ink, 0.7], 0.8);
    // 수결과 도장
    s += P('M66 150C71 140 80 152 77 158C74 164 66 159 71 153C78 145 89 154 95 149', null, [p.ink, 0.9], 1.9) + P('M70 163q10 3 22 -1', null, [p.ink, 0.7], 1);
    s += G('rotate(' + n(-6 + r() * 12) + ' 106 151)', R(99.5, 144.5, 13, 13, 1, [p.vermilion, 0.9]) + P('M102.4 147.4h7.2v7.2h-7.2ZM106 147.4v7.2', null, [p.hanji, 0.75], 0.8));
    return done(k, '', s, { rot: -6, tilt: 1 });
  };

  // 작게 접었던 쪽지. 불기운에 드러난 듯 누르스름한 글줄이 흐리게 떠 있다.
  M.memo = (c, v) => {
    const k = kit(c, v, 'memo'), p = k.c, r = k.r;
    const d = deckle([[54, 50], [146, 50], [146, 152], [54, 152]], r, 0.8, 9);
    let s = G('translate(4 6)', P(d, [p.ink, 0.5]));
    s += P(d, [p.hanji, 0.9], [p.hanjiDim, 0.9], 0.8);
    // 접었던 자국
    s += P('M100 50V152H146V50Z', [p.hanjiDim, 0.16]) + P('M54 101H146V152H54Z', [p.hanjiDim, 0.2]);
    s += P('M100 50V152M54 101H146', null, [p.hanjiDim, 1], 0.9) + P('M101 50V152M54 102H146', null, [p.hanji, 0.95], 0.6);
    s += P('M146 152l-10 -1.6l8 -8Z', [p.hanjiDim, 0.7]) + P('M54 50l9 1.4l-7.4 7Z', [p.hanjiDim, 0.5]);
    // 불에 쬔 자리
    s += P(blob(100, 100, 37, 40, r, 11, 0.16), [p.brassDim, 0.16]) + P(blob(98, 98, 25, 30, r, 10, 0.2), [p.brassDim, 0.14]);
    // 드러난 글줄
    const ops = [0.95, 0.72, 0.5, 0.34];
    [124, 108, 92, 76].forEach((x, i) => {
      const y1 = i === 3 ? 96 + r() * 20 : 138 - r() * 16;
      s += P(column(x, 62, y1, 7.4, r), null, [p.brassDim, ops[i] - k.wear * 0.1], 1.4);
    });
    s += specks(r, 66, 62, 68, 80, 8, [p.brassDim, 0.4], 0.8) + P(blob(134 + r() * 4, 138, 5, 4, r, 7, 0.3), [p.brassDim, 0.42]);
    s += fibres(p, r, 60, 56, 80, 90, 8);
    return done(k, '', s, { rot: 8, tilt: 1 });
  };

  // 사초. 흘려 쓴 초고에서 세 줄이 굵은 먹으로 덮였다.
  M.sacho = (c, v) => {
    const k = kit(c, v, 'sacho'), p = k.c, r = k.r;
    let s = sheet(k, 40, 34, 120, 132, { fib: 9 });
    s += P('M40 ' + n(78 + r() * 20) + 'L160 ' + n(70 + r() * 30), null, [p.hanjiDim, 0.7], 0.7) + P('M' + n(70 + r() * 30) + ' 34L' + n(60 + r() * 40) + ' 166', null, [p.hanjiDim, 0.5], 0.7);
    const xs = [149, 134.5, 120, 105.5, 91, 76.5, 62, 49];
    const first = 2 + Math.floor(r() * 2);
    let text = '';
    xs.forEach((x, i) => {
      const y1 = i === 7 ? 92 + r() * 30 : 156 - r() * 8;
      const d = cursive(x, 44, y1, r, 4.6);
      if (i >= first && i < first + 3) return;
      text += d;
    });
    s += P(text, null, [p.ink, 0.8], 1.25);
    // 먹칠
    for (let i = first; i < first + 3; i++) {
      const x = xs[i], y0 = 41 + r() * 4, y1 = 148 + r() * 10, hw = 5.4 + r() * 0.8, pts = [];
      for (let y = y0; y <= y1; y += 9) pts.push([x - hw + (r() - 0.5) * 1.6, y]);
      pts.push([x - hw * 0.4, y1 + 3], [x + hw * 0.5, y1 + 1]);
      for (let y = y1; y >= y0; y -= 9) pts.push([x + hw + (r() - 0.5) * 1.6, y]);
      pts.push([x + 1, y0 - 2.4]);
      s += P(poly(pts), p.ink, p.ink, 1.2);
      s += L(x - hw * 0.45, y0 + 6, x - hw * 0.45, y1 - 14, [p.tealLight, 0.55], 0.9);
      s += P('M' + n(x - 2.4) + ' ' + n(y1) + 'v' + n(5 + r() * 5) + 'M' + n(x + 0.6) + ' ' + n(y1) + 'v' + n(7 + r() * 7) + 'M' + n(x + 3) + ' ' + n(y1 - 2) + 'v' + n(4 + r() * 5), null, [p.ink, 0.85], 0.9);
    }
    s += specks(r, xs[first + 2] - 14, 60, 60, 90, 7, p.ink, 1) + C(xs[first] + 10, 150 + r() * 6, 1.8, p.ink);
    return done(k, '', s, { rot: -4, tilt: 1 });
  };

  // 라틴어 편지. 가로로 흘려 쓴 줄, 밀랍 봉인, 깃펜의 서명 장식.
  M.latin_letter = (c, v) => {
    const k = kit(c, v, 'latin_letter'), p = k.c, r = k.r;
    let s = sheet(k, 36, 38, 114, 126, { fib: 8 });
    s += R(36.6, 80, 112.8, 42, 0, [p.hanjiDim, 0.2]) + P('M36 80H150M36 122H150', null, [p.hanjiDim, 0.95], 0.8) + P('M36 81H150M36 123H150', null, [p.hanji, 0.9], 0.6);
    // 머리의 작은 십자와 인사말
    s += P('M93 44v8M90 46.6h6', null, [p.ink, 0.85], 1.1) + P(scrawl(46, 92, 60, r, 3), null, [p.ink, 0.88], 1.3);
    let body = '';
    for (let i = 0; i < 8; i++) body += scrawl(46 + (i === 0 ? 8 : 0), i === 7 ? 96 + r() * 20 : 141 - r() * 9, 70.5 + i * 8.6, r, 2.2);
    s += P(body, null, [p.ink, 0.8], 1);
    // 서명 장식
    s += P('M92 146c6 -9 15 -8 13 -1s-11 6 -6 -3s20 -8 31 -3c-13 6 -36 10 -48 8c16 1 40 -1 58 -6', null, [p.ink, 0.88], 1.25);
    // 밀랍 봉인
    const wx = 58 + r() * 6, wy = 144;
    s += P(blob(wx + 1.5, wy + 2, 12, 11.4, r, 10, 0.14), [p.ink, 0.4]) + P(blob(wx, wy, 12, 11.4, r, 10, 0.14), p.vermilion, [p.ink, 0.5], 0.8);
    s += C(wx, wy, 7.4, [p.ink, 0.2], [p.ink, 0.5], 1) + P('M' + n(wx) + ' ' + n(wy - 4) + 'v8M' + n(wx - 3) + ' ' + n(wy - 1.4) + 'h6', null, [p.ink, 0.6], 1.1) + P('M' + n(wx - 8) + ' ' + n(wy - 5) + 'q2 -4 6 -5.4', null, [p.vermilionBright, 0.95], 1.4);
    // 깃펜
    let q = P('M0 0C-10 -22 -9 -52 4 -84C15 -56 13 -22 4 0Z', p.hanjiDim, [p.hanji, 0.9], 0.8) + P('M0 0C-8 -22 -7 -50 4 -84C6 -54 5 -24 2 0Z', [p.hanji, 0.9]);
    q += P('M-5 -22l7 6M-6.4 -36l8.6 8M-5.6 -50l8.4 8M-3 -64l6.6 7M5.6 -70l3.4 -5M6.6 -52l5 -6M6.6 -34l5 -6M5 -18l4.4 -5', null, [p.ink, 0.3], 0.7);
    q += P('M4 -84L1.6 20', null, p.brassDim, 1.3) + P('M1.6 20l-1 9l2.4 -8.6Z', p.ink, p.ink, 0.8);
    s += G('translate(151 134) rotate(' + n(16 + r() * 8) + ')', q);
    return done(k, '', s, { rot: 4, tilt: 1, px: 96, py: 100 });
  };

  // 병풍처럼 접은 긴 상소문. 한쪽 귀가 그을렸다.
  M.petition = (c, v) => {
    const k = kit(c, v, 'petition'), p = k.c, r = k.r;
    const X = [32, 59.5, 87, 114.5, 142, 169.5], up = 48, dn = 58, H = 100;
    const ty = (i) => (i % 2 ? up : dn);
    const bx = 174, by = 42, br = 30 + k.wear * 8;
    let s = '';
    // 그림자
    let sh = 'M' + X[0] + ' ' + (ty(0) + H);
    for (let i = 1; i < 6; i++) sh += 'L' + X[i] + ' ' + (ty(i) + H);
    s += P(sh + 'L' + (X[5] + 4) + ' ' + (ty(5) + H + 8) + 'L' + (X[0] + 6) + ' ' + (dn + H + 9) + 'Z', [p.ink, 0.5]);
    for (let i = 0; i < 5; i++) {
      const x0 = X[i], x1 = X[i + 1], y0 = ty(i), y1 = ty(i + 1);
      let d;
      if (i === 4) {
        // 그을려 먹힌 귀
        const edge = [], steps = 7;
        for (let j = 0; j <= steps; j++) {
          const a = (172 - j * (78 / steps)) * DEG, q = br * (1 + (r() - 0.5) * 0.26);
          edge.push([bx + Math.cos(a) * q, by + Math.sin(a) * q]);
        }
        const fx = clamp(edge[0][0], x0 + 3, x1 - 6);
        edge[0] = [fx, y0 + (y1 - y0) * ((fx - x0) / (x1 - x0))];
        edge[steps][0] = x1;
        const ln = edge.map((q) => 'L' + n(q[0]) + ' ' + n(q[1])).join('');
        d = 'M' + x0 + ' ' + y0 + ln + 'L' + x1 + ' ' + (y1 + H) + 'L' + x0 + ' ' + (y0 + H) + 'Z';
        s += P(d, p.hanjiDim) + P(d, [p.hanji, 0.5], [p.hanjiDim, 1], 0.8);
        const inner = edge.map((q) => { const a = Math.atan2(q[1] - by, q[0] - bx); return [q[0] + Math.cos(a) * 9, q[1] + Math.sin(a) * 9]; });
        const far = edge.map((q) => { const a = Math.atan2(q[1] - by, q[0] - bx); return [q[0] + Math.cos(a) * 19, q[1] + Math.sin(a) * 19]; });
        inner[steps][0] = x1; far[steps][0] = x1;
        const back = (arr) => arr.slice().reverse().map((q) => 'L' + n(Math.max(q[0], x0 + 1)) + ' ' + n(q[1])).join('');
        s += P('M' + n(edge[0][0]) + ' ' + n(edge[0][1]) + ln.slice(ln.indexOf('L', 1)) + back(far) + 'Z', [p.brassDim, 0.3]);
        s += P('M' + n(edge[0][0]) + ' ' + n(edge[0][1]) + ln.slice(ln.indexOf('L', 1)) + back(inner) + 'Z', [p.brassDim, 0.72]);
        s += P('M' + n(edge[0][0]) + ' ' + n(edge[0][1]) + ln.slice(ln.indexOf('L', 1)), null, p.ink, 3);
      } else {
        d = 'M' + x0 + ' ' + y0 + 'L' + x1 + ' ' + y1 + 'L' + x1 + ' ' + (y1 + H) + 'L' + x0 + ' ' + (y0 + H) + 'Z';
        s += P(d, p.hanjiDim) + P(d, [p.hanji, i % 2 ? 0.82 : 0.5], [p.hanjiDim, 1], 0.8);
      }
      // 글줄(면의 기울기를 따라간다)
      let t = '';
      [0.28, 0.72].forEach((f) => {
        const x = x0 + (x1 - x0) * f, yo = y0 + (y1 - y0) * f;
        let ys = yo + 9;
        if (i === 4) { const dx = Math.abs(bx - x), lim = br + 22; if (dx < lim) ys = Math.max(ys, by + Math.sqrt(lim * lim - dx * dx) + 2); }
        t += column(x, ys, yo + H - 8 - (i === 0 && f < 0.5 ? 30 + r() * 20 : 0), 6.6, r);
      });
      s += P(t, null, [p.ink, 0.82], 1.1);
    }
    for (let i = 1; i < 5; i++) s += L(X[i], ty(i), X[i], ty(i) + H, i % 2 ? [p.hanji, 0.95] : [p.ink, 0.35], i % 2 ? 1 : 0.9);
    s += specks(r, 146, 30, 30, 30, 5, [p.hanjiDim, 0.4], 1) + fibres(p, r, 38, 64, 100, 80, 6);
    return done(k, '', s, { tilt: 0.7 });
  };

  // 사람 이름과 표시를 칸칸이 적은 장부.
  M.ledger = (c, v) => {
    const k = kit(c, v, 'ledger'), p = k.c, r = k.r;
    let s = sheet(k, 36, 36, 128, 128, { fib: 9 });
    const x0 = 46, x1 = 154, y0 = 46, y1 = 154, head = 30, lab = 25;
    const cw = (x1 - x0 - lab) / 4, rh = (y1 - y0 - head) / 4;
    let grid = '';
    for (let i = 1; i <= 4; i++) grid += 'M' + n(x0 + cw * i) + ' ' + y0 + 'V' + y1;
    for (let j = 1; j < 4; j++) grid += 'M' + x0 + ' ' + n(y0 + head + rh * j) + 'H' + x1;
    s += P(grid, null, [p.ink, 0.6], 0.8) + R(x0, y0, x1 - x0, y1 - y0, 0, null, [p.ink, 0.85], 1.4);
    s += P('M' + x0 + ' ' + (y0 + head) + 'H' + x1 + 'M' + x0 + ' ' + (y0 + head + 2) + 'H' + x1, null, [p.ink, 0.8], 0.9) + R(x0 + cw * 4, y0, lab, y1 - y0, 0, [p.hanjiDim, 0.25]);
    // 이름(머리줄)과 자리(오른쪽 줄)
    let names = '', labels = '';
    for (let i = 0; i < 4; i++) names += column(x0 + cw * (i + 0.5), y0 + 4, y0 + head - 3, 7.6, r);
    for (let j = 0; j < 4; j++) { const y = y0 + head + rh * (j + 0.5); labels += glyph(x1 - lab * 0.72, y - 3.4, 6.6, r) + glyph(x1 - lab * 0.3, y - 3.4, 6.6, r); }
    s += P(names, null, [p.ink, 0.88], 1.3) + P(labels, null, [p.ink, 0.85], 1.1) + P(column(x1 - lab / 2, y0 + 5, y0 + head - 4, 7, r), null, [p.ink, 0.6], 1);
    // 칸마다의 표시: 한 줄에 동그라미 하나
    const perm = [0, 1, 2, 3];
    for (let i = 3; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const t = perm[i]; perm[i] = perm[j]; perm[j] = t; }
    const hot = Math.floor(r() * 4);
    let crosses = '';
    for (let j = 0; j < 4; j++) {
      for (let i = 0; i < 4; i++) {
        const x = x0 + cw * (i + 0.5), y = y0 + head + rh * (j + 0.5);
        if (perm[j] === i) s += j === hot ? C(x, y, 5.6, [p.vermilion, 0.14], p.vermilion, 1.8) : C(x, y, 5, null, [p.ink, 0.85], 1.3);
        else if (r() < 0.62) crosses += 'M' + n(x - 3.4) + ' ' + n(y - 3.4) + 'l6.8 6.8M' + n(x + 3.4) + ' ' + n(y - 3.4) + 'l-6.8 6.8';
      }
    }
    s += P(crosses, null, [p.ink, 0.7], 1);
    return done(k, '', s, { rot: -3, tilt: 1 });
  };

  // 연단술·천문 도해. 원과 세모, 눈금, 한 줄의 주홍 시선.
  M.diagram = (c, v) => {
    const k = kit(c, v, 'diagram'), p = k.c, r = k.r;
    const cx = 96, cy = 104, R1 = 40;
    const ink = [p.ink, 0.82];
    let s = sheet(k, 36, 36, 128, 128, { fib: 9 });
    s += C(cx, cy, R1, null, ink, 1.3) + C(cx, cy, R1 - 5, null, [p.ink, 0.45], 0.6) + C(cx, cy, 23, null, [p.ink, 0.75], 1);
    let tk = '';
    for (let a = 0; a < 360; a += 10) { const q = a % 90 === 0 ? 7 : a % 30 === 0 ? 5 : 2.6; tk += 'M' + n(cx + Math.cos(a * DEG) * R1) + ' ' + n(cy + Math.sin(a * DEG) * R1) + 'L' + n(cx + Math.cos(a * DEG) * (R1 - q)) + ' ' + n(cy + Math.sin(a * DEG) * (R1 - q)); }
    s += P(tk, null, [p.ink, 0.7], 0.8);
    // 내접 세모와 중심선
    const tri = [-90, 30, 150].map((a) => [cx + Math.cos(a * DEG) * R1, cy + Math.sin(a * DEG) * R1]);
    s += P(poly(tri), [p.hanjiDim, 0.22], ink, 1.2) + P('M' + cx + ' ' + (cy - R1 - 6) + 'V' + (cy + R1 + 6) + 'M' + (cx - R1 - 6) + ' ' + cy + 'H' + (cx + R1 + 6), null, [p.ink, 0.4], 0.6, 'stroke-dasharray="3 2.4"');
    // 주홍 시선과 각
    const sa = (-58 + r() * 22) * DEG, ex = cx + Math.cos(sa) * 66, ey = cy + Math.sin(sa) * 66;
    s += L(cx, cy, ex, ey, p.vermilion, 1.4) + P('M' + cx + ' ' + (cy - 14) + 'A14 14 0 0 1 ' + n(cx + Math.cos(sa) * 14) + ' ' + n(cy + Math.sin(sa) * 14), null, p.vermilion, 1.1);
    s += C(ex, ey, 3.4, [p.hanji, 1], p.vermilion, 1.2) + P('M' + n(ex - 6) + ' ' + n(ey) + 'h12M' + n(ex) + ' ' + n(ey - 6) + 'v12', null, [p.vermilion, 0.9], 0.7);
    // 천체와 중심
    s += C(cx, cy, 3.6, p.hanji, ink, 1.1) + C(cx, cy, 1, p.ink);
    const pa = (20 + r() * 40) * DEG;
    s += C(cx + Math.cos(pa) * 23, cy + Math.sin(pa) * 23, 3.2, p.ink) + C(cx - Math.cos(pa) * 23, cy + Math.sin(pa) * 23, 2.6, p.hanji, ink, 1);
    // 연단 부호와 잣대
    s += P('M46 52l6 -10l6 10ZM48.4 48.6h7.2', null, ink, 1) + C(68, 46, 3.6, null, ink, 1) + P('M68 49.6v6M65.4 52.8h5.2', null, ink, 1) + P('M79 42h8l-8 10h8', null, ink, 1);
    s += P('M112 154H156M112 151.4v5.2M123 152.4v3.2M134 151.4v5.2M145 152.4v3.2M156 151.4v5.2', null, ink, 0.9);
    s += P(column(154, 86, 132, 5.4, r), null, [p.ink, 0.75], 0.9) + P(scrawl(44, 84, 153, r, 1.8) + scrawl(44, 70, 159, r, 1.8), null, [p.ink, 0.7], 0.8);
    return done(k, '', s, { rot: 5, tilt: 1 });
  };

  return Object.freeze(M);
})();
