// 아트 — 에셋 ID 하나를 완결된 <svg> 한 장으로. 실제 그림(assets_real.js)이 있으면 그 그림을 담고,
// 없거나 받지 못했으면 손그림(art_fallback.js)을 그때 불러 그린다 — 첫 화면은 손그림 코드를 받지 않는다.
//   Art.register(assetsMap)   { assetId: { kind, motif, label } } 병합 등록
//   Art.meta(assetId)         → { kind, motif, label, base? } | null
//   Art.svg(assetId, opts)    → 완결된 '<svg …>…</svg>' 문자열. opts = { label?: boolean, plain?: boolean }
//                               손그림이 아직 없으면 이름만 적은 먹 바탕(data-art-wait)을 곧바로 준다
//   Art.loadFallback()        → Promise. 손그림을 불러온다. 다 오면 같은 ID 를 다시 svg() 해서 자리를 바꾼다(engine.js)
//   Art.fail(url)             받지 못한 그림 경로를 적어 둔다 — 그 뒤의 svg() 는 기준 그림 · 손그림으로 물러난다
// 배경(bg)·장면(cg)은 400×340 slice, 인물(char)·물건(obj)·문서(doc)는 200×200 meet.
// DOM을 만지지 않는 순수 문자열 모듈이다. 같은 assetId는 언제나 같은 그림이 된다(<defs> id의 번호만 다르다).
import { REAL_ASSETS } from '../data/assets_real.js';

const BG_MOTIFS = [
  'storehouse', 'corridor', 'courtyard', 'bedchamber', 'pharmacy', 'archive', 'sewing_room', 'shroud_room', 'office',
  'vault', 'duty_room', 'observatory', 'garden', 'roof', 'window', 'gate', 'wall', 'throne', 'beijing', 'dawn', 'rain', 'darkness',
];
// bg(배경) · cg(사건 일러스트, 배경 모티프로 그린다) · char(인물) · obj · doc.
// 주인공의 얼굴은 그리지 않는다(1인칭 시점). 그래서 인물 목록에 주인공이 없다.
export const MOTIFS = {
  bg: BG_MOTIFS,
  cg: BG_MOTIFS,
  char: ['prince', 'iseo', 'eunuch', 'physician', 'court_lady', 'consort', 'historian', 'royal_kin', 'guard', 'princess', 'official'],
  obj: [
    'chest', 'clock', 'pocketwatch', 'loupe', 'scale', 'prism', 'telescope', 'wax_seal', 'hairpin', 'pill',
    'pillbox', 'needle', 'drawer', 'book', 'scroll', 'letter', 'blank_paper', 'burnt_paper', 'inkstone', 'shard',
    'shroud', 'thread', 'key', 'lock', 'candle', 'lamp', 'globe', 'cross', 'cup', 'bowl',
    'brush', 'seal_stamp', 'safe', 'lantern', 'cat', 'rooster', 'beacon', 'coffin', 'bell', 'tag', 'vial', 'sophora',
  ],
  doc: ['sillok', 'ilgi', 'muwonrok', 'prescription', 'memo', 'sacho', 'latin_letter', 'petition', 'ledger', 'diagram'],
};

// ── 팔레트 (src/css/tokens.css와 같은 값) ─────────────────────────────────────────────────────────
const PAL = {
  ink: '#0A0A0C', ink2: '#131316', ink3: '#1C1C21', hanji: '#E8DFCE', hanjiDim: '#B9AE99',
  vermilion: '#9E2A2B', vermilionBright: '#C4403D', brass: '#D4A359', brassDim: '#8A6A38',
  teal: '#1E2D2F', tealLight: '#35504F',
};
const INK = PAL.ink, INK2 = PAL.ink2, HAND = PAL.hanjiDim;
const BRA = PAL.brass, BRAD = PAL.brassDim, TEAL = PAL.teal;

const KINDS = ['bg', 'cg', 'char', 'obj', 'doc'];
const KIND_LABEL = { bg: '현장', cg: '장면', char: '인물', obj: '물건', doc: '문서' };
const BOX = { bg: [400, 340], cg: [400, 340], char: [200, 200], obj: [200, 200], doc: [200, 200] };

// 여러 막이 같은 ID로 쓰는 공용 에셋(DESIGN_BIBLE.md §6). register() 전에도 그려진다.
const SHARED = {
  bg_palace_rain: ['bg', 'rain', '창경궁의 비 오는 밤'],
  bg_sickroom: ['bg', 'bedchamber', '동궁 침전'],
  bg_pharmacy: ['bg', 'pharmacy', '동궁전 약방'],
  bg_corridor_night: ['bg', 'corridor', '자시의 행각 복도'],
  bg_hoehwa_tree: ['bg', 'garden', '회화나무 아래'],
  bg_observatory: ['bg', 'observatory', '후원의 관측대'],
  bg_inner_quarters: ['bg', 'courtyard', '안채의 담 너머'],
  bg_threshold_storm: ['bg', 'gate', '폭우 속 침전 문턱'],
  bg_archive: ['bg', 'archive', '승정원 기록고'],
  bg_duty_room: ['bg', 'duty_room', '사관의 숙직실'],
  bg_vault: ['bg', 'vault', '사초궤가 든 금고'],
  bg_beijing_memory: ['bg', 'beijing', '베이징 남당의 기억'],
  bg_dawn_wall: ['bg', 'dawn', '새벽의 담장'],
  bg_darkness: ['bg', 'darkness', '어둠'],
  bg_window_eaves: ['bg', 'window', '침전 창과 처마'],
  cg_act1_bloodletting: ['cg', 'bedchamber', '사혈하는 침의의 손'],
  cg_act1_window_tree: ['cg', 'window', '창밖 회화나무를 보는 저하'],
  cg_act1_first_dose: ['cg', 'bedchamber', '생강차에 떨어지는 첫 방울'],
  cg_act2_telescope_tryst: ['cg', 'observatory', '천리경 속 안채의 밀회'],
  cg_act2_iseo_spoon: ['cg', 'pharmacy', '두 번째 잔을 든 이서의 손'],
  cg_act3_threshold: ['cg', 'gate', '문턱의 침의'],
  cg_act3_black_blood: ['cg', 'bedchamber', '흰 요 위의 검은 피'],
  cg_act4_teacup: ['cg', 'darkness', '식은 찻잔 위의 얼굴'],
  cg_act4_confession_tree: ['cg', 'garden', '회화나무 아래 꿇은 침의'],
  cg_act5_latin_gear: ['cg', 'darkness', '톱니 사이의 라틴어'],
  cg_ending_beacon: ['cg', 'dawn', '새벽 봉화'],
  cg_ending_silence: ['cg', 'archive', '실록의 한 줄'],
  cg_ending_forgery: ['cg', 'duty_room', '위조된 밀서'],
  char_prince_fragile: ['char', 'prince', '저하'],
  char_iseo: ['char', 'iseo', '약방 나인 이서'],
  char_needle_physician: ['char', 'physician', '침의'],
  char_eunuch_kim: ['char', 'eunuch', '김 내관'],
  char_consort_shadow: ['char', 'consort', '안채의 여인'],
  char_historian: ['char', 'historian', '사관 한수묵'],
  char_princess_screen: ['char', 'princess', '빈궁'],
  char_guard: ['char', 'guard', '순라군'],
  obj_pocketwatch: ['obj', 'pocketwatch', '황동 회중시계'],
  obj_prince_clock: ['obj', 'clock', '저하의 자명종'],
  obj_vial_a: ['obj', 'vial', '장미 이슬 병'],
  obj_vial_b: ['obj', 'vial', '나무껍질 물약 병'],
  obj_silver_hairpin: ['obj', 'hairpin', '이서의 은비녀'],
  obj_black_decoction: ['obj', 'bowl', '검은 탕약'],
  obj_ginger_tea: ['obj', 'cup', '식어가는 생강차'],
  obj_needles: ['obj', 'needle', '사혈 침'],
  obj_blood_cloth: ['obj', 'shroud', '검은 피가 밴 무명'],
  obj_loupe: ['obj', 'loupe', '황동 루페'],
  obj_scale: ['obj', 'scale', '청나라 천칭'],
  obj_prism: ['obj', 'prism', '서양 프리즘'],
  obj_telescope: ['obj', 'telescope', '천리경'],
  obj_lamp: ['obj', 'lamp', '등잔'],
  obj_lantern: ['obj', 'lantern', '순라의 등롱'],
  obj_medicine_chest: ['obj', 'drawer', '침의의 약장'],
  obj_sophora: ['obj', 'sophora', '괴화 꽃봉오리'],
  obj_cat: ['obj', 'cat', '담장 위 얼룩 고양이'],
  obj_rooster: ['obj', 'rooster', '새벽닭'],
  obj_beacon: ['obj', 'beacon', '관측대의 봉화'],
  obj_gear_strip: ['obj', 'letter', '톱니 사이의 종이 띠'],
  obj_key: ['obj', 'key', '약장 열쇠'],
  obj_vial_box: ['obj', 'chest', '물약 병 아홉 개가 든 함'],
  obj_medicine_packet: ['obj', 'blank_paper', '젖은 약봉지'],
  doc_beijing_instruction: ['doc', 'latin_letter', '베이징에서 온 투약 지시서'],
  doc_rx_ledger: ['doc', 'ledger', '약방 장부'],
  doc_guard_roster: ['doc', 'ledger', '순라 장부'],
  doc_sacho_censored: ['doc', 'sacho', '먹칠된 사초'],
  doc_burnt_confession: ['doc', 'petition', '불탄 자복서'],
  doc_latin_message: ['doc', 'latin_letter', '저하가 옮겨 적은 라틴어'],
  doc_sillok: ['doc', 'sillok', '《■■실록》'],
  doc_ilgi: ['doc', 'ilgi', '《승정원일기》'],
  doc_muwonrok: ['doc', 'muwonrok', '《신주무원록》'],
};

const REG = new Map();
let SEQ = 0;      // <defs> id 접두사용. 한 문서에 여러 SVG가 들어가도 id가 겹치지 않는다.

// ── 수·문자열 ─────────────────────────────────────────────────────────────────────────────────
const n = (x) => { const q = Math.round(x * 10) / 10; return q === 0 ? '0' : String(q); };
const n2 = (x) => { const q = Math.round(x * 100) / 100; return q === 0 ? '0' : String(q); };
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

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

// ── SVG 조각 ──────────────────────────────────────────────────────────────────────────────────
const at = (o) => (o === undefined || o >= 1 ? '' : ' opacity="' + n2(o) + '"');
const P = (d, fill, o, x) => '<path d="' + d + '" fill="' + fill + '"' + at(o) + (x || '') + '/>';
const S = (d, col, w, o, x) => '<path d="' + d + '" fill="none" stroke="' + col + '" stroke-width="' + n(w) + '"' + at(o) + (x || '') + '/>';
const R = (x, y, w, h, fill, o, x2) => '<rect x="' + n(x) + '" y="' + n(y) + '" width="' + n(w) + '" height="' + n(h) + '" fill="' + fill + '"' + at(o) + (x2 || '') + '/>';
const C = (cx, cy, r, fill, o, x) => '<circle cx="' + n(cx) + '" cy="' + n(cy) + '" r="' + n(r) + '" fill="' + fill + '"' + at(o) + (x || '') + '/>';
const E = (cx, cy, rx, ry, fill, o, x) => '<ellipse cx="' + n(cx) + '" cy="' + n(cy) + '" rx="' + n(rx) + '" ry="' + n(ry) + '" fill="' + fill + '"' + at(o) + (x || '') + '/>';
const stop = (off, col, o) => '<stop offset="' + n2(off) + '" stop-color="' + col + '"' + (o === undefined || o >= 1 ? '' : ' stop-opacity="' + n2(o) + '"') + '/>';
// 손그림(art_fallback.js)이 같은 붓을 쓴다
export const BRUSH = Object.freeze({ PAL, n, n2, at, P, S, R, C, E, stop });

// 에셋 하나를 그리는 동안 쓰는 도구 묶음: 결정적 난수, 변주, 겹치지 않는 그라디언트 id.
function makeKit(assetId) {
  const h = hash(String(assetId));
  const pre = 'ja' + (SEQ++).toString(36) + '-';
  let gi = 0;
  const defs = [];
  const add = (tag, attrs, stops) => {
    const id = pre + (gi++);
    defs.push('<' + tag + ' id="' + id + '" gradientUnits="userSpaceOnUse" ' + attrs + '>' + stops + '</' + tag + '>');
    return 'url(#' + id + ')';
  };
  return {
    r: rng(h ^ 0x9E3779B9),
    v: { seed: (h >>> 8) / 16777216, flip: (h & 1) === 1, tilt: ((h >>> 1) % 121) / 10 - 6, wear: ((h >>> 3) % 101) / 100 },
    defs,
    lx: 200, ly: 150, vin: 0.34, dark: 0.9, wash: true,     // 가장자리 먹의 중심·안쪽 반지름·세기
    rad: (cx, cy, rr, stops) => add('radialGradient', 'cx="' + n(cx) + '" cy="' + n(cy) + '" r="' + n(rr) + '"', stops),
    lin: (x1, y1, x2, y2, stops) => add('linearGradient', 'x1="' + n(x1) + '" y1="' + n(y1) + '" x2="' + n(x2) + '" y2="' + n(y2) + '"', stops),
  };
}

// ── 캡션 ──────────────────────────────────────────────────────────────────────────────────────
function caption(k, kind, label, plain) {
  const big = kind === 'bg' || kind === 'cg', len = Math.max(1, Array.from(label).length);
  const w = big ? 400 : 200, h = big ? 340 : 200;
  const item = kind === 'obj' || kind === 'doc';
  const fs = big ? Math.max(9, Math.min(13, 300 / len - 2)) : Math.max(6.5, Math.min(10, (item ? 150 : 172) / len - 1));
  const base = big ? 301 : item ? 180.5 : 190, rule = big ? 12 : 8;
  let s = '';
  if (big) s += R(0, 250, 400, 90, k.lin(0, 250, 0, 340, stop(0, INK, 0) + stop(0.36, INK, 0.82) + stop(1, INK, 0.96)));
  else if (kind === 'char' && !plain) s += R(0, 144, 200, 56, k.lin(0, 144, 0, 200, stop(0, INK, 0) + stop(0.7, INK, 0.86) + stop(1, INK, 0.94)));
  // 진짜 그림(obj · doc) 위의 이름표: 아래쪽에 먹빛을 깔아 그림 속 글자와 겹쳐도 읽히게
  else if (item && plain) s += R(0, 150, 200, 50, k.lin(0, 150, 0, 200, stop(0, INK, 0) + stop(0.55, INK, 0.8) + stop(1, INK, 0.94)));
  s += S('M' + n(w / 2 - rule) + ' ' + n(base - fs - 5) + 'h' + n(rule * 2), BRA, big ? 1 : 0.8, 0.85);
  s += '<text x="' + n(w / 2) + '" y="' + n(base) + '" text-anchor="middle" font-size="' + n(fs) + '" letter-spacing="' + n(fs * 0.14) + '" fill="' + HAND +
    '" style="font-family:var(--font-title,serif)">' + esc(label) + '</text>';
  return s;
}

// ── 등록부 ────────────────────────────────────────────────────────────────────────────────────
function kindOfId(id) {
  const m = /^(bg|cg|char|obj|doc)_/.exec(id);
  return m ? m[1] : null;
}
// id에 들어 있는 모티프 이름을 찾는다(긴 이름 우선). 'obj_clock_x' → clock
function motifInId(id, kind) {
  const body = '_' + id.replace(/^(bg|cg|char|obj|doc)_/, '') + '_';
  let best = null;
  for (const name of MOTIFS[kind]) {
    if (body.indexOf('_' + name + '_') >= 0 && (!best || name.length > best.length)) best = name;
  }
  if (best) return best;
  for (const name of MOTIFS[kind]) {
    if (name.length >= 4 && body.indexOf(name) >= 0 && (!best || name.length > best.length)) best = name;
  }
  return best;
}
function resolve(assetId) {
  const id = String(assetId === undefined || assetId === null ? '' : assetId);
  const m = REG.get(id);
  if (m) return { id, kind: m.kind, motif: m.motif, label: m.label, base: m.base };
  const sh = Object.prototype.hasOwnProperty.call(SHARED, id) ? SHARED[id] : null;
  if (sh) return { id, kind: sh[0], motif: sh[1], label: sh[2] };
  let kind = kindOfId(id), motif = null;
  if (kind) motif = motifInId(id, kind);
  else {
    for (const kk of KINDS) { motif = motifInId(id, kk); if (motif) { kind = kk; break; } }
    if (!kind) kind = 'obj';
  }
  return { id, kind, motif, label: KIND_LABEL[kind] };
}

const realOf = (id) => (id && Object.prototype.hasOwnProperty.call(REAL_ASSETS, id) && typeof REAL_ASSETS[id] === 'string' ? REAL_ASSETS[id] : '');

// ── 받지 못한 그림 ─────────────────────────────────────────────────────────────────────────────
// 한 번 끊긴 그림은 잠시 뒤의 svg() 에서 한 번만 더 믿어 보고, 두 번째도 끊기면 그 판이 끝날 때까지 부르지 않는다(되풀이 요청 없음).
const REST_MS = 20000, SAME_MS = 2500;
const broken = new Map();   // 경로 → { n, at }
const alive = (url) => {
  const b = url ? broken.get(url) : null;
  return !url || (b && (b.n > 1 || Date.now() - b.at < REST_MS)) ? '' : url;
};
// 지금 그릴 그림 경로. 2차 발주 그림(base 가 있는 것)은 납품 전까지, 또 받지 못했을 때 기준 그림(1차 납품)을 대신 쓴다
const pictureOf = (a) => alive(realOf(a.id)) || (a.base ? alive(realOf(a.base)) : '');

// ── 손그림(art_fallback.js) — 그릴 그림이 하나라도 없을 때만 받는다 ──────────────────────────────────
let drawers = null, pending = null;
const getDrawers = () => import('./art_fallback.js');
const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });

// 손그림을 기다리는 자리: 물에 푼 먹 자국 하나. 인물(plain)은 바탕 없이 흐린 먹빛만 둔다.
function inkWash(k, kind, plain) {
  const big = kind === 'bg' || kind === 'cg', w = big ? 400 : 200, h = big ? 340 : 200;
  const blot = (x, y, r, o) => C(x, y, r, k.rad(x, y, r, stop(0, TEAL, o) + stop(0.55, TEAL, o * 0.45) + stop(1, TEAL, 0)));
  const dx = (k.v.seed - 0.5) * w * 0.2;
  return (plain ? '' : R(0, 0, w, h, big ? INK : INK2)) +
    blot(w / 2 + dx, h * 0.46, h * 0.44, plain ? 0.4 : 0.7) + blot(w / 2 - dx * 1.6, h * 0.58, h * 0.3, plain ? 0.3 : 0.5);
}

function render(assetId, opts) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const a = resolve(assetId);
  const kind = a.kind, box = BOX[kind];
  const label = typeof a.label === 'string' && a.label ? a.label : KIND_LABEL[kind];
  const k = makeKit(a.id);
  const plain = !!o.plain, labelled = !!o.label;
  const real = pictureOf(a), waiting = !real && !drawers;
  let body;
  if (real) {
    body = '<image href="' + esc(real) + '" x="0" y="0" width="' + box[0] + '" height="' + box[1] + '" preserveAspectRatio="xMidYMid ' + (kind === 'bg' || kind === 'cg' ? 'slice' : 'meet') + '"/>';
  } else if (waiting) body = inkWash(k, kind, plain);
  else body = drawers.drawArt(k, { id: a.id, kind, motif: a.motif, plain, labelled });
  if (labelled || (waiting && !plain)) body += caption(k, kind, label, plain || (real && kind !== 'bg'));
  // data-art · data-art-o: 그림을 받지 못했거나 손그림이 뒤늦게 왔을 때 같은 자리를 다시 그리는 표지(engine.js redraw)
  return '<svg xmlns="http://www.w3.org/2000/svg" class="j-art j-art-' + kind + '" data-art="' + esc(a.id) + '" data-art-o="' + (labelled ? 'l' : '') + (plain ? 'p' : '') + '"' +
    (waiting ? ' data-art-wait="1"' : '') + ' width="100%" height="100%" viewBox="0 0 ' + box[0] + ' ' + box[1] +
    '" preserveAspectRatio="xMidYMid ' + (kind === 'bg' || kind === 'cg' ? 'slice' : 'meet') + '" role="img" aria-label="' + esc(label) + '">' +
    (k.defs.length ? '<defs>' + k.defs.join('') + '</defs>' : '') + body + '</svg>';
}

// ══ 공개 API ══
export const Art = {
  // { assetId: { kind, motif, label } } 병합 등록. 모양이 틀린 항목은 조용히 건너뛴다.
  register(assetsMap) {
    if (!assetsMap || typeof assetsMap !== 'object') return Art;
    for (const id of Object.keys(assetsMap)) {
      const a = assetsMap[id];
      if (!a || typeof a !== 'object') continue;
      const kind = KINDS.indexOf(a.kind) >= 0 ? a.kind : (kindOfId(id) || 'obj');
      REG.set(id, { kind, motif: typeof a.motif === 'string' ? a.motif : null, label: typeof a.label === 'string' && a.label ? a.label : KIND_LABEL[kind],
        base: typeof a.base === 'string' && a.base !== id ? a.base : null });
    }
    return Art;
  },
  // 그 ID 자신의 실제 그림이 등록되어 있는가(기준 그림 대체는 치지 않는다)
  hasReal(assetId) { return !!realOf(String(assetId)); },
  // 그 ID 자신의 실제 그림 경로(없거나 받지 못했으면 ''). 챕터 밖 화면 재료(순찰 그림자 · 사료 카드 종이)가 쓴다.
  realUrl(assetId) { return alive(realOf(String(assetId))); },
  // 화면에 실제로 그릴 그림 경로 — 그 ID 의 그림, 없으면 기준 그림(base)의 것(없으면 ''). 그림 미리 받기(engine.js)가 쓴다.
  imageUrl(assetId) { return pictureOf(resolve(assetId)); },
  // 받지 못한 그림을 적는다. 같은 그림이 화면 여러 자리에서 함께 끊긴 것은 한 번으로 센다.
  fail(url) {
    const b = broken.get(url);
    if (b && Date.now() - b.at < SAME_MS) return;
    broken.set(url, { n: b ? b.n + 1 : 1, at: Date.now() });
  },
  // 손그림을 불러 둔다(한 번만). 끊기면 조용히 한 번 더, 그래도 안 되면 거절 — 다음에 부르면 다시 받는다.
  loadFallback() {
    if (drawers) return Promise.resolve();
    if (!pending) {
      pending = getDrawers()
        .catch(() => wait(600).then(getDrawers))
        .then((m) => { drawers = m; })
        .finally(() => { pending = null; });
    }
    return pending;
  },
  meta(assetId) {
    const id = String(assetId);
    const m = REG.get(id);
    if (m) return m.base ? { kind: m.kind, motif: m.motif, label: m.label, base: m.base } : { kind: m.kind, motif: m.motif, label: m.label };
    const sh = Object.prototype.hasOwnProperty.call(SHARED, id) ? SHARED[id] : null;
    return sh ? { kind: sh[0], motif: sh[1], label: sh[2] } : null;
  },
  // 완결된 <svg> 문자열. 절대 던지지 않는다.
  svg(assetId, opts) {
    try { return render(assetId, opts); } catch (e) {
      return '<svg xmlns="http://www.w3.org/2000/svg" class="j-art j-art-obj" width="100%" height="100%" viewBox="0 0 200 200" preserveAspectRatio="xMidYMid meet" role="img" aria-label="' +
        KIND_LABEL.obj + '"><rect width="200" height="200" fill="' + INK2 + '"/><circle cx="100" cy="100" r="40" fill="none" stroke="' + BRAD + '"/></svg>';
    }
  },
};
