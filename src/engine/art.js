// 절차적 SVG 아트 — 비트맵 없이 먹·고한지·황동·주홍·청록만으로 그린다. 빛은 언제나 촛불 하나.
//   Art.register(assetsMap)   { assetId: { kind, motif, label } } 병합 등록
//   Art.meta(assetId)         → { kind, motif, label, base? } | null
//   Art.svg(assetId, opts)    → 완결된 '<svg …>…</svg>' 문자열. opts = { label?: boolean, plain?: boolean }
// 배경(bg)·장면(cg)은 400×340 slice, 인물(char)·물건(obj)·문서(doc)는 200×200 meet.
// 물건·문서의 그림은 art_items.js가 그리고, 이 모듈은 바탕·액자·캡션을 씌운다.
// DOM을 만지지 않는 순수 문자열 모듈이다. 같은 assetId는 언제나 같은 그림이 된다(<defs> id의 번호만 다르다).
import { ITEM_MOTIFS } from './art_items.js';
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
const INK = PAL.ink, INK2 = PAL.ink2, INK3 = PAL.ink3, HAN = PAL.hanji, HAND = PAL.hanjiDim;
const VER = PAL.vermilion, VERB = PAL.vermilionBright, BRA = PAL.brass, BRAD = PAL.brassDim;
const TEAL = PAL.teal, TEALL = PAL.tealLight;
const EYE = '#8FB6CF';    // 루카스의 벽안. 팔레트 밖의 색은 이것 하나뿐이다.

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
const ROUND = ' stroke-linecap="round"';
const DOTS = ' stroke-linecap="round" stroke-dasharray="0.1 ';   // + 간격 + '"' → 구슬 줄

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

// ── 공통 붓질 ─────────────────────────────────────────────────────────────────────────────────
// 빛무리: 한 점에서 번지는 빛
function glow(k, x, y, rr, o, col) {
  const cc = col || BRA;
  return C(x, y, rr, k.rad(x, y, rr, stop(0, cc, o) + stop(0.4, cc, o * 0.36) + stop(1, cc, 0)));
}
// 불꽃: (x, y) = 심지 끝, h = 높이
function flame(x, y, h) {
  const w = h * 0.3;
  const tear = (s, hh) => 'M' + n(x) + ' ' + n(y) + 'C' + n(x - w * s * 1.3) + ' ' + n(y - hh * 0.1) + ' ' + n(x - w * s) + ' ' + n(y - hh * 0.5) + ' ' + n(x) + ' ' + n(y - hh) +
    'C' + n(x + w * s) + ' ' + n(y - hh * 0.5) + ' ' + n(x + w * s * 1.3) + ' ' + n(y - hh * 0.1) + ' ' + n(x) + ' ' + n(y) + 'Z';
  return P(tear(1, h), BRA) + P(tear(0.55, h * 0.7), HAN);
}
// 가장자리 먹: 빛에서 먼 곳을 먹으로 덮는다
function vignette(k, w, h) {
  const rr = Math.max(w, h) * 0.8;
  return R(0, 0, w, h, k.rad(k.lx, k.ly, rr, stop(k.vin, INK, 0) + stop(1, INK, k.dark)));
}
// 한지 섬유: 짧은 선 몇 가닥(필터 없이 종이 결을 낸다)
function fibres(k, w, h, count, o) {
  let d = '';
  for (let i = 0; i < count; i++) {
    const x = k.r() * w, y = k.r() * h, l = 6 + k.r() * 16, a = (k.r() - 0.5) * 0.9;
    d += 'M' + n(x) + ' ' + n(y) + 'l' + n(Math.cos(a) * l) + ' ' + n(Math.sin(a) * l);
  }
  return S(d, HAN, 0.6, o);
}
// 먹 번짐: 넓고 옅은 붓 자국 몇 개
function wash(k, w, h) {
  let s = '';
  for (let i = 0; i < 3; i++) {
    const x = k.r() * w, y = k.r() * h, a = (k.r() - 0.5) * 24;
    s += E(x, y, w * (0.28 + k.r() * 0.24), h * (0.05 + k.r() * 0.06), i === 1 ? HAN : INK, i === 1 ? 0.022 : 0.15, ' transform="rotate(' + n(a) + ' ' + n(x) + ' ' + n(y) + ')"');
  }
  return s;
}
// 격자 살
function gridD(x, y, w, h, nx, ny) {
  let d = '';
  for (let i = 0; i <= nx; i++) d += 'M' + n(x + w * i / nx) + ' ' + n(y) + 'v' + n(h);
  for (let j = 0; j <= ny; j++) d += 'M' + n(x) + ' ' + n(y + h * j / ny) + 'h' + n(w);
  return d;
}
// 가로줄 (발, 선반, 널)
function rowsD(x, y, w, h, step) {
  let d = '';
  for (let yy = y; yy <= y + h + 0.01; yy += step) d += 'M' + n(x) + ' ' + n(yy) + 'h' + n(w);
  return d;
}
// 팔작지붕 실루엣: (x, y) = 처마 가운데 아래, w = 처마 너비, h = 용마루까지의 높이
function roofD(x, y, w, h) {
  const a = w / 2, t = h * 0.24;
  return 'M' + n(x - a) + ' ' + n(y - t) + 'C' + n(x - a * 0.5) + ' ' + n(y) + ' ' + n(x + a * 0.5) + ' ' + n(y) + ' ' + n(x + a) + ' ' + n(y - t) +
    'Q' + n(x + a * 0.6) + ' ' + n(y - h * 0.4) + ' ' + n(x + a * 0.46) + ' ' + n(y - h * 0.92) + 'l' + n(a * 0.03) + ' ' + n(-h * 0.12) + 'l' + n(-a * 0.06) + ' ' + n(h * 0.05) +
    'H' + n(x - a * 0.43) + 'l' + n(-a * 0.06) + ' ' + n(-h * 0.05) + 'l' + n(a * 0.03) + ' ' + n(h * 0.12) + 'Q' + n(x - a * 0.6) + ' ' + n(y - h * 0.4) + ' ' + n(x - a) + ' ' + n(y - t) + 'Z';
}
// 빗줄기
function rainD(k, x0, x1, y0, y1, count, len, slant) {
  let d = '';
  for (let i = 0; i < count; i++) {
    const x = x0 + k.r() * (x1 - x0), y = y0 + k.r() * (y1 - y0), l = len * (0.5 + k.r());
    d += 'M' + n(x) + ' ' + n(y) + 'l' + n(slant * l) + ' ' + n(l);
  }
  return d;
}
// 서 있는 사람의 먹 그림자: (x, y) = 발, h = 키
function figure(x, y, h, fill, o) {
  const w = h * 0.19;
  return P('M' + n(x - w) + ' ' + n(y) + 'Q' + n(x - w * 1.15) + ' ' + n(y - h * 0.55) + ' ' + n(x - w * 0.6) + ' ' + n(y - h * 0.78) + 'Q' + n(x) + ' ' + n(y - h * 0.86) + ' ' + n(x + w * 0.6) + ' ' + n(y - h * 0.78) +
    'Q' + n(x + w * 1.15) + ' ' + n(y - h * 0.55) + ' ' + n(x + w) + ' ' + n(y) + 'Z', fill, o) + E(x, y - h * 0.89, h * 0.075, h * 0.09, fill, o);
}
// 바닥에 놓인 등잔: (x, y) = 받침 바닥. 불꽃 끝은 y - 22쯤.
function lampAt(k, x, y, rr, o) {
  return glow(k, x, y - 16, rr, o) + S('M' + n(x) + ' ' + n(y) + 'v-10', BRAD, 2) + P('M' + n(x - 7) + ' ' + n(y) + 'h14l-2 -3h-10Z', BRAD) +
    P('M' + n(x - 6) + ' ' + n(y - 12) + 'q6 5 12 0Z', BRAD) + flame(x, y - 12, 11) + C(x, y - 16, 9, HAN, 0.16);
}

// ── 배경 22종 ─────────────────────────────────────────────────────────────────────────────────
const BG = {};

// 모르는 배경: 빈 방에 등잔 하나
function bgGeneric(k) {
  k.lx = 200; k.ly = 214;
  return R(0, 0, 400, 240, INK2) + R(0, 240, 400, 100, k.lin(0, 240, 0, 340, stop(0, INK3) + stop(1, INK))) +
    R(150, 70, 100, 96, TEAL, 0.5) + S(gridD(150, 70, 100, 96, 4, 3), INK, 3) + lampAt(k, 200, 252, 150, 0.34);
}

// 동궁전 창고: 선반과 쌓인 궤짝, 문틈으로 새어 든 등불 한 줄기
BG.storehouse = (k) => {
  const r = k.r;
  k.lx = 300; k.ly = 190;
  let s = R(0, 0, 400, 252, INK2) + R(0, 252, 400, 88, k.lin(0, 252, 0, 340, stop(0, INK3) + stop(1, INK)));
  s += S('M26 40V252M132 40V252M238 40V252' + rowsD(26, 86, 212, 92, 46), INK, 6);
  let d1 = '', d2 = '';
  for (let row = 0; row < 3; row++) {
    for (let bay = 0; bay < 2; bay++) {
      let x = 34 + bay * 106;
      const end = x + 92;
      while (x < end - 16) {
        const w = Math.min(end - x, 20 + r() * 30), h = 14 + r() * 24, y = 83 + row * 46 - h;
        const q = 'M' + n(x) + ' ' + n(y) + 'h' + n(w) + 'v' + n(h) + 'h' + n(-w) + 'Z';
        if (r() < 0.55) d1 += q; else d2 += q;
        x += w + 4 + r() * 8;
      }
    }
  }
  s += P(d1, INK3) + P(d2, TEAL, 0.85);
  // 문과 문틈
  s += R(290, 40, 84, 212, INK) + S('M290 40V252M374 40V252M290 40H374', INK3, 5) + R(326, 46, 6, 206, k.lin(0, 46, 0, 252, stop(0, BRA, 0.55) + stop(1, HAN, 0.95)));
  s += P('M326 252h6L262 340H84Z', k.lin(329, 252, 190, 340, stop(0, BRA, 0.55) + stop(1, BRA, 0.04)));
  // 쌓인 궤짝
  s += P('M58 300l6 -86h66l4 86Z', INK) + S('M64 236h68', BRAD, 1, 0.4);
  s += E(190, 304, 86, 8, INK, 0.8) + R(124, 222, 124, 78, INK3) + P('M124 222l10 -14h104l10 14Z', TEAL) + S('M152 208v92M220 208v92', BRAD, 3.4, 0.55) +
    R(180, 236, 12, 16, BRA, 0.6) + S('M248 224v76', BRA, 1.6, 0.7) + S('M238 208l10 14', BRA, 1.2, 0.6) + R(136, 180, 84, 28, INK) + S('M220 182v26', BRA, 1.2, 0.45);
  return s + glow(k, 329, 170, 200, 0.26);
};

// 자시의 궁궐 복도: 한 점으로 모이는 기둥과 살문, 젖은 마루에 비친 등불
BG.corridor = (k) => {
  const vx = 200, vy = 150, T = [0, 0.36, 0.6, 0.76, 0.87, 0.94];
  const top = (t) => (vy - 52) * t, bot = (t) => 340 - (150 - vy + 150) * t;
  k.lx = vx; k.ly = vy + 20; k.vin = 0.24;
  let s = R(0, 0, 400, 340, INK2) + P('M0 0H400L234 98H166Z', INK);
  s += P('M0 340H400L234 190H166Z', k.lin(0, 190, 0, 340, stop(0, TEAL) + stop(0.5, INK3) + stop(1, INK)));
  s += R(166, 98, 68, 92, INK) + R(183, 118, 34, 72, k.lin(0, 118, 0, 190, stop(0, BRA, 0.6) + stop(1, HAN, 0.7))) + S(gridD(183, 118, 34, 72, 4, 6), INK, 1.4);
  for (let sgn = -1; sgn <= 1; sgn += 2) {
    for (let i = 4; i >= 0; i--) {
      const t0 = T[i], t1 = T[i + 1];
      const xa = vx + sgn * (200 - 166 * t0), xb = vx + sgn * (200 - 166 * t1);
      const ya = top(t0), yb = top(t1), fa = bot(t0), fb = bot(t1);
      const ma = ya + (fa - ya) * 0.3, mb = yb + (fb - yb) * 0.3;
      // 살문 한 칸
      s += P('M' + n(xa) + ' ' + n(ma) + 'L' + n(xb) + ' ' + n(mb) + 'V' + n(fb) + 'L' + n(xa) + ' ' + n(fa) + 'Z', sgn < 0 ? TEAL : INK3, 0.5 + i * 0.1);
      let d = '';
      for (let j = 1; j < 4; j++) d += 'M' + n(xa) + ' ' + n(ma + (fa - ma) * j / 4) + 'L' + n(xb) + ' ' + n(mb + (fb - mb) * j / 4);
      for (let j = 1; j < 3 - (i > 2 ? 1 : 0); j++) { const xx = xa + (xb - xa) * j / 3, u = j / 3; d += 'M' + n(xx) + ' ' + n(ma + (mb - ma) * u) + 'V' + n(fa + (fb - fa) * u); }
      if (i < 4) s += S(d, INK, 1.6 - i * 0.2, 0.8);
      // 기둥
      const pw = 20 * (1 - t0) + 4;
      s += R(sgn < 0 ? xa - pw * 0.3 : xa - pw * 0.7, ya, pw, fa - ya, INK) + S('M' + n(xa + sgn * -pw * 0.3) + ' ' + n(ya + 6) + 'V' + n(fa), BRA, 1.2, 0.12 + i * 0.07);
    }
  }
  // 젖은 마루: 널 이음과 비친 불빛
  let d = '';
  for (let i = 1; i < 6; i++) { const y = bot(T[i]), hw = 200 - 166 * T[i]; d += 'M' + n(vx - hw) + ' ' + n(y) + 'h' + n(hw * 2); }
  s += S(d, INK, 1.4, 0.7) + P('M184 190h32l22 150h-76Z', k.lin(0, 190, 0, 340, stop(0, BRA, 0.5) + stop(0.6, BRA, 0.12) + stop(1, BRA, 0)));
  s += S('M190 214h20M186 240h28M192 268h16M182 300h36', HAN, 1.2, 0.2);
  return s + glow(k, vx, vy + 4, 150, 0.32);
};

// 창경궁의 밤: 구름 낀 달 아래 전각의 지붕
BG.courtyard = (k) => {
  const mx = 248 + k.v.seed * 60, my = 66 + k.v.wear * 14, wx = k.v.flip ? 238 : 146;
  k.lx = 200; k.ly = 150; k.vin = 0.3;
  let s = R(0, 0, 400, 340, k.lin(0, 0, 0, 300, stop(0, TEAL) + stop(0.7, INK2) + stop(1, INK)));
  s += glow(k, mx, my, 130, 0.3, HAND) + C(mx, my, 16, HAN, 0.8) + C(mx - 5, my - 3, 5, HAND, 0.3);
  s += E(mx - 26, my + 7, 78, 8, INK2, 0.92) + E(mx + 40, my - 10, 56, 5, TEAL, 0.9) + E(mx - 70, my + 30, 96, 7, INK2, 0.75) + E(mx + 10, my + 46, 120, 6, INK2, 0.5);
  s += P(roofD(62, 204, 176, 44), INK3) + R(0, 196, 126, 80, INK3) + P(roofD(350, 210, 160, 40), INK3) + R(292, 204, 108, 80, INK3);
  s += P(roofD(200, 216, 308, 80), INK) + R(82, 204, 236, 72, INK) + S('M136 137H264', HAND, 1, 0.24) + S('M47 196C124 214 276 214 353 196', HAND, 0.8, 0.14);
  s += P('M56 274H344l16 14H40Z', INK2) + R(0, 288, 400, 52, INK) + S('M40 288H360', HAND, 0.8, 0.12);
  s += S('M108 214V274M146 214V274M184 214V274M222 214V274M260 214V274M298 214V274', INK3, 4);
  s += R(wx, 226, 16, 46, k.lin(0, 226, 0, 272, stop(0, BRA, 0.8) + stop(1, BRAD, 0.7))) + S(gridD(wx, 226, 16, 46, 2, 5), INK, 1);
  s += glow(k, wx + 8, 250, 70, 0.34) + P('M' + n(wx) + ' 288h16l10 40h-36Z', BRA, 0.07);
  return s;
};

// 동궁의 침전: 병풍, 낮은 이부자리, 자명종의 그림자, 내린 발
BG.bedchamber = (k) => {
  const r = k.r;
  k.lx = 126; k.ly = 214;
  let s = R(0, 0, 400, 236, INK2) + R(0, 236, 400, 104, k.lin(0, 236, 0, 340, stop(0, INK3) + stop(1, INK)));
  // 병풍 여덟 폭
  for (let i = 0; i < 8; i++) {
    const x = 104 + i * 31, y = 64 + (i % 2) * 5;
    s += R(x, y, 30, 152, i % 2 ? TEAL : INK3, 0.95);
    s += S('M' + n(x + 3) + ' ' + n(y + 104 - r() * 24) + 'q' + n(8 + r() * 4) + ' ' + n(-18 - r() * 26) + ' 24 ' + n(-4 + r() * 8), HAND, 0.9, 0.13);
  }
  s += S('M104 64V216M352 64V216', INK, 2);
  // 내린 발
  s += R(14, 18, 70, 200, INK) + S(rowsD(16, 22, 66, 192, 6), HAND, 0.9, 0.16) + S('M34 18V218M64 18V218', INK, 1.4, 0.8) + S('M49 218v16', VER, 1.6, 0.6);
  // 자명종이 놓인 낮은 탁자
  s += R(296, 214, 66, 6, INK) + S('M302 220v18M356 220v18', INK, 4) + P('M312 214V176q0 -14 17 -14q17 0 17 14V214Z', INK) + C(329, 180, 11, BRAD, 0.5) + C(329, 180, 9, INK2) +
    S('M329 180V173M329 180l5 3', BRA, 1.2, 0.8) + S('M312 176q0 -14 17 -14', BRA, 1, 0.4);
  // 이부자리
  s += P('M150 286Q146 254 178 250H336Q362 252 360 276V288H150Z', INK3) + P('M150 286Q146 254 178 250H250Q200 262 150 286Z', HAND, 0.12) +
    S('M196 252Q260 268 358 264M168 268Q250 282 360 280', INK, 1.4, 0.7) + S('M152 280Q148 256 178 251H240', HAN, 1, 0.3) + P('M154 252q4 -12 22 -12h20q10 2 8 12Z', HAND, 0.3) + R(140, 288, 230, 5, INK);
  // 촛대
  s += lampAt(k, 118, 262, 170, 0.36) + E(118, 264, 24, 3, INK, 0.7);
  return s;
};

// 내의원 약방: 약장 서랍의 벽, 매달린 약초, 약절구
BG.pharmacy = (k) => {
  const r = k.r;
  k.lx = 104; k.ly = 210;
  let s = R(0, 0, 400, 340, INK2) + R(60, 54, 288, 186, INK);
  let d1 = '', d2 = '', knobs = '', slips = '';
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 9; col++) {
      const x = 65 + col * 31, y = 60 + row * 35.4;
      const q = 'M' + n(x) + ' ' + n(y) + 'h28v32h-28Z';
      if (r() < 0.6) d1 += q; else d2 += q;
      knobs += 'M' + n(x + 14) + ' ' + n(y + 22) + 'h0.1';
      slips += 'M' + n(x + 14) + ' ' + n(y + 5) + 'v9';
    }
  }
  s += P(d1, INK3) + P(d2, TEAL, 0.8) + S(slips, HAND, 7, 0.14) + S(knobs, BRA, 3.4, 0.55, ROUND);
  // 들보에 매단 약초
  s += R(0, 18, 400, 9, INK);
  for (let i = 0; i < 6; i++) {
    const x = 34 + i * 66 + r() * 22, len = 30 + r() * 26, w = 9 + r() * 6;
    s += S('M' + n(x) + ' 26v12', BRAD, 1, 0.6) + P('M' + n(x) + ' 36q' + n(-w) + ' ' + n(len * 0.5) + ' ' + n(-w * 0.7) + ' ' + n(len) + 'q' + n(w * 0.7) + ' 6 ' + n(w * 1.4) + ' 0q' + n(w * 0.3) + ' ' + n(-len * 0.5) + ' ' + n(-w * 0.7) + ' ' + n(-len) + 'Z', i % 2 ? INK : TEAL) +
      S('M' + n(x - 1) + ' 44v' + n(len - 12) + 'M' + n(x + 3) + ' 46v' + n(len - 16), INK3, 1, 0.9);
  }
  // 약 짓는 대(臺)와 절구
  s += R(0, 254, 400, 86, INK) + S('M0 254H400', BRAD, 1.2, 0.45);
  s += P('M276 254q-4 -30 6 -34h52q10 4 6 34Z', INK3) + E(308, 220, 26, 5, INK) + S('M282 222q26 9 52 0', BRA, 1, 0.3) + S('M314 220L340 170', INK3, 7, 1, ROUND) + S('M316 216L340 170', HAND, 1, 0.2) +
    P('M196 254l4 -12h30l4 12Z', INK3) + S('M224 236h22', BRAD, 2, 0.6);
  return s + lampAt(k, 104, 254, 190, 0.4);
};

// 춘추관 서고: 눕혀 쌓은 책과 두루마리 함, 통로 끝의 불빛
BG.archive = (k) => {
  const r = k.r;
  k.lx = 200; k.ly = 196; k.vin = 0.2;
  let s = R(0, 0, 400, 340, INK2) + R(170, 40, 60, 236, INK) + glow(k, 200, 214, 110, 0.5) + P('M170 276H230L324 340H76Z', k.lin(0, 276, 0, 340, stop(0, BRAD, 0.4) + stop(1, INK3, 0.6)));
  s += figureLamp(200, 250);
  for (let side = 0; side < 2; side++) {
    const x0 = side ? 232 : 12, w = 156;
    s += R(x0, 30, w, 252, INK);
    let books = '', edges = '', boxes = '', ends = '';
    for (let row = 0; row < 4; row++) {
      const base = 88 + row * 62;
      let x = x0 + 8;
      while (x < x0 + w - 26) {
        const bw = 24 + r() * 12;
        if (r() < 0.26) {
          boxes += 'M' + n(x) + ' ' + n(base - 26) + 'h' + n(bw) + 'v26h' + n(-bw) + 'Z';
          ends += 'M' + n(x + bw * 0.3) + ' ' + n(base - 13) + 'h0.1M' + n(x + bw * 0.7) + ' ' + n(base - 13) + 'h0.1';
        } else {
          const cnt = 2 + Math.floor(r() * 6), near = 1 - Math.abs(x + bw / 2 - 200) / 200;
          books += '<path d="M' + n(x) + ' ' + n(base - cnt * 6) + 'h' + n(bw) + 'v' + n(cnt * 6) + 'h' + n(-bw) + 'Z" opacity="' + n2(0.1 + near * near * 0.5) + '"/>';
          edges += rowsD(x, base - cnt * 6, bw, cnt * 6 - 6, 6) + 'M' + n(x + (side ? 4 : bw - 4)) + ' ' + n(base - cnt * 6) + 'v' + n(cnt * 6);
        }
        x += bw + 5 + r() * 6;
      }
    }
    s += '<g fill="' + HAND + '">' + books + '</g>' + S(edges, INK, 1.2, 0.85) + P(boxes, INK3) + S(ends, BRAD, 6, 0.5, ROUND);
    s += S(rowsD(x0, 90, w, 190, 62) + 'M' + n(x0 + 2) + ' 30V282M' + n(x0 + w - 2) + ' 30V282', INK3, 4);
    s += S('M' + n(side ? x0 + 1 : x0 + w - 1) + ' 34V280', BRA, 1.4, 0.4);
  }
  return s;
};
// 통로 끝 바닥에 내려놓은 작은 등
function figureLamp(x, y) {
  return P('M' + n(x - 6) + ' ' + n(y) + 'h12v-14h-12Z', HAN, 0.85) + S('M' + n(x - 7) + ' ' + n(y) + 'h14M' + n(x - 7) + ' ' + n(y - 14) + 'h14M' + n(x) + ' ' + n(y - 14) + 'v-6', BRAD, 1.6) + E(x, y + 4, 18, 3, BRA, 0.25);
}

// 침방: 필로 쌓인 옷감, 창백한 혼처럼 걸린 옷, 반짇고리
BG.sewing_room = (k) => {
  const r = k.r;
  k.lx = 250; k.ly = 232;
  let s = R(0, 0, 400, 254, INK2) + R(0, 254, 400, 86, k.lin(0, 254, 0, 340, stop(0, INK3) + stop(1, INK)));
  s += S('M10 58H390', INK, 5) + S('M10 56H390', BRAD, 0.8, 0.3);
  const xs = [84, 196, 306];
  for (let i = 0; i < 3; i++) {
    const x = xs[i] + (r() - 0.5) * 10, w = 44 + r() * 8, len = 128 + r() * 34, sw = (r() - 0.5) * 8, op = 0.13 + (i === 1 ? 0.09 : r() * 0.05);
    s += P('M' + n(x - w) + ' 60H' + n(x + w) + 'l4 36H' + n(x + w * 0.4) + 'Q' + n(x + w * 0.56 + sw) + ' ' + n(60 + len * 0.6) + ' ' + n(x + w * 0.7 + sw) + ' ' + n(60 + len) +
      'Q' + n(x + sw) + ' ' + n(68 + len) + ' ' + n(x - w * 0.7 + sw) + ' ' + n(60 + len) + 'Q' + n(x - w * 0.56 + sw) + ' ' + n(60 + len * 0.6) + ' ' + n(x - w * 0.4) + ' 96H' + n(x - w - 4) + 'Z',
      k.lin(0, 60, 0, 60 + len, stop(0, HAN, op + 0.1) + stop(1, HAN, op * 0.4)));
    s += S('M' + n(x - 9) + ' 60L' + n(x + 1) + ' 84L' + n(x + 10) + ' 60', HAN, 2, 0.3) + S('M' + n(x + 2) + ' 86q-5 20 -9 44M' + n(x + 3) + ' 86q3 16 0 34', i === 1 ? VER : HAND, 1.4, 0.4) +
      S('M' + n(x - w * 0.2) + ' 104Q' + n(x - w * 0.3 + sw) + ' ' + n(60 + len * 0.7) + ' ' + n(x - w * 0.34 + sw) + ' ' + n(56 + len) + 'M' + n(x + w * 0.24) + ' 110Q' + n(x + w * 0.3 + sw) + ' ' + n(60 + len * 0.7) + ' ' + n(x + w * 0.3 + sw) + ' ' + n(58 + len), INK, 1.2, 0.5);
  }
  // 필로 쌓인 옷감
  const tones = [TEAL, INK3, VER, TEALL, INK3];
  for (let i = 0; i < 5; i++) {
    const y = 282 - i * 15, x = 22 + (i % 2) * 8 + r() * 6;
    s += R(x, y, 92, 14, tones[i], i === 2 ? 0.5 : 0.95, ' rx="7"') + E(x + 88, y + 7, 4, 6.4, INK, 0.7) + S('M' + n(x + 8) + ' ' + n(y + 3) + 'h66', HAN, 0.8, 0.12);
  }
  // 반짇고리와 실패
  s += R(292, 272, 70, 26, INK) + S('M292 272h70M292 280h70', BRAD, 1, 0.5) + P('M292 272l-8 -22h70l8 22Z', INK3) + S('M284 250h70', BRA, 1, 0.35) +
    R(304, 262, 9, 10, HAND, 0.4) + R(318, 262, 9, 10, VER, 0.7) + R(332, 262, 9, 10, TEALL, 0.9) + S('M352 262l10 -30', HAN, 0.8, 0.5);
  return s + lampAt(k, 250, 290, 170, 0.36) + E(250, 292, 22, 3, INK, 0.7);
};

// 염습하는 방: 높은 살창 너머로 멀리 보이는 덮인 시신과 사람 그림자
BG.shroud_room = (k) => {
  k.lx = 252; k.ly = 196; k.vin = 0.26;
  let s = R(0, 0, 400, 340, INK) + R(56, 44, 288, 248, INK2) + R(56, 238, 288, 54, k.lin(0, 238, 0, 292, stop(0, INK3) + stop(1, INK)));
  s += glow(k, 286, 196, 150, 0.46);
  // 사람 그림자 셋
  s += figure(112, 250, 92, INK) + figure(152, 244, 78, INK, 0.9) + figure(324, 254, 98, INK);
  // 낮은 상과 덮인 몸
  s += R(150, 240, 150, 7, INK) + S('M158 247v16M292 247v16', INK, 5) +
    P('M152 240Q154 222 172 218Q190 210 206 220Q250 226 276 222Q294 222 298 240Z', HAN, 0.62) + P('M206 220Q250 226 276 222Q294 222 298 240H222Q216 228 206 220Z', INK, 0.3) +
    S('M176 220Q182 232 178 240M214 224Q226 232 224 240M262 224Q268 232 266 240', INK, 1, 0.35) + S('M152 240Q154 222 172 218Q190 210 206 220', HAN, 1, 0.5);
  // 머리맡의 촛불
  s += S('M286 240V206', BRAD, 2) + P('M280 206h12l-2 4h-8Z', BRAD) + flame(286, 205, 12) + C(286, 200, 9, HAN, 0.18);
  // 살창
  s += S(gridD(56, 44, 288, 248, 6, 4), INK, 9) + S('M57 45V291M105 45V291M153 45V291M201 45V291M249 45V291M297 45V291', BRA, 0.8, 0.14);
  s += '<rect x="50" y="38" width="300" height="260" fill="none" stroke="' + INK + '" stroke-width="14"/>';
  return s;
};

// 승정원: 낮은 서안과 벼루, 쌓인 일기
BG.office = (k) => {
  const r = k.r;
  k.lx = 200; k.ly = 214;
  let s = R(0, 0, 400, 240, INK2) + R(0, 240, 400, 100, k.lin(0, 240, 0, 340, stop(0, INK3) + stop(1, INK)));
  // 뒷벽 시렁의 일기 더미
  s += R(58, 52, 284, 112, INK);
  let piles = '', edges = '';
  for (let row = 0; row < 2; row++) {
    let x = 66;
    while (x < 312) {
      const w = 26 + r() * 14, cnt = 2 + Math.floor(r() * 5), base = 104 + row * 56, near = 1 - Math.abs(x + w / 2 - 200) / 150;
      piles += '<path d="M' + n(x) + ' ' + n(base - cnt * 6) + 'h' + n(w) + 'v' + n(cnt * 6) + 'h' + n(-w) + 'Z" opacity="' + n2(0.1 + Math.max(0, near) * 0.26) + '"/>';
      edges += rowsD(x, base - cnt * 6, w, cnt * 6 - 6, 6);
      x += w + 6 + r() * 8;
    }
  }
  s += '<g fill="' + HAND + '">' + piles + '</g>' + S(edges, INK, 1.2, 0.85) + S('M58 106H342M58 162H342M58 52V164M342 52V164', INK3, 4);
  s += R(20, 0, 20, 262, INK) + R(360, 0, 20, 262, INK) + S('M40 8V258', BRA, 1.2, 0.2) + S('M360 8V258', BRA, 1.2, 0.2);
  // 서안 셋
  const desk = (x, y, w) => R(x - w / 2, y, w, 7, INK) + R(x - w / 2 + 5, y + 7, w - 10, 16, INK3) + S('M' + n(x - w / 2 + 5) + ' ' + n(y + 7) + 'v22M' + n(x + w / 2 - 5) + ' ' + n(y + 7) + 'v22', INK, 4) +
    S('M' + n(x - w / 2) + ' ' + n(y) + 'h' + n(w), BRA, 1, 0.3);
  s += desk(78, 256, 96) + R(48, 238, 34, 18, HAND, 0.22) + S(rowsD(48, 244, 34, 8, 6), INK, 1.1, 0.8) + R(92, 249, 22, 7, INK3) + S('M94 250h18', TEALL, 1, 0.6);
  s += desk(326, 256, 96) + R(330, 232, 32, 24, HAND, 0.2) + S(rowsD(330, 238, 32, 14, 6), INK, 1.1, 0.8) + R(292, 249, 22, 7, INK3) + S('M310 246l14 -22', BRAD, 1.4, 0.7);
  s += desk(200, 272, 132) + P('M218 272l4 -10h34l4 10Z', HAN, 0.34) + S('M226 268h28M228 265h24', INK, 0.8, 0.6) + R(150, 264, 24, 8, INK3) + S('M152 265h20', TEALL, 1, 0.7) +
    S('M168 262l18 -26', BRAD, 1.6, 0.8) + S('M186 236l3 -5', HAN, 1.6, 0.6);
  s += lampAt(k, 200, 272, 190, 0.4);
  return s;
};

// 금고: 돌벽 속의 쇠띠 문과 다이얼
BG.vault = (k) => {
  const r = k.r;
  k.lx = 150; k.ly = 220;
  let s = R(0, 0, 400, 340, INK2);
  let d = rowsD(0, 44, 400, 260, 43);
  for (let row = 0; row < 8; row++) {
    for (let x = (row % 2) * 34 + r() * 20; x < 400; x += 58 + r() * 26) d += 'M' + n(x) + ' ' + n(1 + row * 43) + 'v43';
  }
  s += S(d, INK, 2, 0.9) + S(rowsD(0, 46, 400, 260, 43), HAND, 0.8, 0.07);
  s += R(112, 40, 176, 262, INK) + R(124, 52, 152, 250, INK3) + R(124, 52, 152, 250, k.lin(124, 0, 276, 0, stop(0, BRA, 0.14) + stop(0.5, BRA, 0) + stop(1, INK, 0.5)));
  let rivets = '';
  for (let i = 0; i < 4; i++) {
    const y = 70 + i * 62 + (i > 1 ? 26 : 0);
    s += R(124, y, 152, 14, TEAL) + S('M124 ' + n(y) + 'h152', TEALL, 1, 0.7);
    for (let x = 136; x < 272; x += 22) rivets += 'M' + n(x) + ' ' + n(y + 7) + 'h0.1';
  }
  s += S(rivets, BRAD, 4, 0.8, ROUND);
  // 다이얼
  s += C(200, 176, 36, INK) + '<circle cx="200" cy="176" r="31" fill="none" stroke="' + BRA + '" stroke-width="6" opacity="0.7" stroke-dasharray="1.2 6.9"/>' +
    '<circle cx="200" cy="176" r="24" fill="none" stroke="' + BRAD + '" stroke-width="1.4"/><circle cx="200" cy="176" r="15" fill="' + INK3 + '" stroke="' + BRA + '" stroke-width="1.2" opacity="0.9"/>' +
    S('M200 176L' + n(200 + Math.cos(k.v.seed * 6.28) * 13) + ' ' + n(176 + Math.sin(k.v.seed * 6.28) * 13), BRA, 2, 0.9, ROUND) + C(200, 176, 3, BRA) + P('M196 136h8l-4 7Z', VERB, 0.9);
  s += R(0, 302, 400, 38, INK) + S('M112 302H288', BRAD, 1, 0.3);
  // 바닥에 내려놓은 초롱
  s += glow(k, 92, 268, 190, 0.38) + P('M82 302v-26q10 -8 20 0v26Z', HAN, 0.8) + S('M82 302h20M82 276q10 -8 20 0M92 271v-8M87 276v26M97 276v26', BRAD, 1.4) + E(92, 304, 26, 3, BRA, 0.2);
  return s;
};

// 숙직방: 서안 하나, 등잔 하나, 찻주전자 하나
BG.duty_room = (k) => {
  k.lx = 168; k.ly = 214;
  let s = R(0, 0, 400, 244, INK2) + R(0, 244, 400, 96, k.lin(0, 244, 0, 340, stop(0, INK3) + stop(1, INK)));
  s += R(236, 56, 112, 124, TEAL, 0.75) + S(gridD(236, 56, 112, 124, 4, 3), INK, 3) + S(gridD(236, 56, 112, 124, 8, 6), INK, 1, 0.7) + '<rect x="234" y="54" width="116" height="128" fill="none" stroke="' + INK + '" stroke-width="6"/>';
  // 못에 건 갓과 두루마기
  s += S('M52 62h20', BRAD, 2, 0.6) + E(62, 74, 30, 5, INK) + P('M50 74l3 -22h18l3 22Z', INK) + P('M40 96q22 -12 44 0l8 96q-30 8 -60 0Z', INK) + S('M62 90v100', INK3, 1.4) + S('M92 74q-12 4 -30 4', HAND, 0.8, 0.2);
  // 서안
  s += R(96, 250, 208, 8, INK) + R(104, 258, 192, 20, INK3) + S('M104 258v30M296 258v30', INK, 5) + S('M96 250h208', BRA, 1, 0.35) + S('M150 268h100', INK, 1.2);
  // 펼친 장부, 찻주전자, 식어가는 잔
  s += P('M186 250l4 -9h36l4 9Z', HAN, 0.3) + S('M208 241v9', INK, 0.8, 0.6);
  s += E(254, 238, 17, 12, INK) + P('M240 244h28v6h-28Z', INK) + S('M270 236q12 -2 14 -12', INK, 4, 1, ROUND) + S('M244 228q10 -16 20 0', INK, 2.4) + C(254, 225, 2.6, BRAD) + S('M243 234q3 -7 9 -8', BRA, 1.2, 0.5);
  s += P('M284 250q-2 -9 0 -10h12q2 1 0 10Z', HAND, 0.5) + S('M290 236q-4 -8 1 -14q4 -7 -1 -14', HAN, 1.2, 0.1);
  s += lampAt(k, 140, 250, 190, 0.42);
  return s;
};

// 후원의 버려진 관측대: 열린 하늘, 무너진 돌단, 삼각대
BG.observatory = (k) => {
  const r = k.r;
  k.lx = 220; k.ly = 150; k.vin = 0.3;
  let s = R(0, 0, 400, 340, k.lin(0, 0, 0, 320, stop(0, TEAL) + stop(0.75, INK2) + stop(1, INK)));
  s += E(210, 90, 250, 26, HAN, 0.035, ' transform="rotate(-24 210 90)"');
  let st = '', st2 = '';
  for (let i = 0; i < 46; i++) { const q = 'M' + n(r() * 400) + ' ' + n(r() * 190) + 'h0.1'; if (i % 5) st += q; else st2 += q; }
  s += S(st, HAN, 1.3, 0.5, ROUND) + S(st2, HAN, 2.2, 0.75, ROUND);
  // 돌단과 계단
  s += P('M112 304L132 182H186V174H300L308 196H322L340 304Z', INK) + S('M124 232H330M118 268H336M132 196H322' + 'M160 196v36M214 196v36M270 196v36M186 232v36M246 232v36M300 232v36M150 268v36M210 268v36M276 268v36', INK3, 1.6) +
    P('M40 304L112 304L132 182L116 182L112 206L98 206L94 230L80 230L76 254L62 254L58 280L44 280Z', INK3) + S('M132 182H116M112 206H98M94 230H80M76 254H62M58 280H44', HAND, 1, 0.2);
  s += S('M186 174H300', HAND, 1, 0.22) + P('M312 304l10 -30l14 6l12 24Z', INK) + P('M70 304l8 -14l16 4l6 10Z', INK);
  // 삼각대와 경통
  s += S('M238 124L218 174M238 124L262 174M238 124L242 174', INK, 3.4, 1, ROUND) + S('M212 112L264 96', INK, 8, 1, ROUND) + S('M214 111L262 96.6', BRA, 1, 0.4) + S('M254 99l3 8', BRA, 2, 0.6);
  // 발치의 초롱
  s += glow(k, 204, 164, 110, 0.4) + P('M198 174v-12h12v12Z', HAN, 0.85) + S('M197 174h14M197 162h14M204 162v-5', BRAD, 1.4);
  // 잡초
  let w = '';
  for (let i = 0; i < 26; i++) { const x = 20 + r() * 360, hh = 10 + r() * 22; w += 'M' + n(x) + ' 306q' + n((r() - 0.5) * 8) + ' ' + n(-hh * 0.6) + ' ' + n((r() - 0.5) * 16) + ' ' + n(-hh); }
  s += R(0, 304, 400, 36, INK) + S(w, INK, 1.6) + S('M146 182q-4 -10 2 -16M150 182q4 -8 8 -10M284 174q2 -10 -2 -14', INK, 1.4);
  return s;
};

// 후원: 늙은 소나무와 못의 물빛
BG.garden = (k) => {
  const r = k.r;
  k.lx = 236; k.ly = 226; k.vin = 0.26;
  let s = R(0, 0, 400, 340, k.lin(0, 0, 0, 300, stop(0, TEAL) + stop(0.7, INK2) + stop(1, INK)));
  s += P('M0 214Q40 188 86 204Q130 176 180 200Q230 184 270 202Q320 182 400 208V250H0Z', INK3);
  // 못
  s += E(220, 276, 176, 30, TEAL) + E(220, 276, 176, 30, k.lin(0, 246, 0, 306, stop(0, TEALL, 0.5) + stop(1, INK, 0.6)));
  let g = '';
  for (let i = 0; i < 16; i++) { const y = 254 + r() * 44, x = 80 + r() * 260; g += 'M' + n(x) + ' ' + n(y) + 'h' + n(8 + r() * 26); }
  s += S(g, HAN, 1, 0.16);
  // 건너편 석등과 물에 비친 불빛
  s += P('M260 246v-18h-5l8 -9l8 9h-5v18Z', INK) + R(260.5, 231, 5, 6, BRA, 0.95) + glow(k, 263, 234, 84, 0.42) +
    R(259, 252, 8, 44, k.lin(0, 252, 0, 296, stop(0, BRA, 0.6) + stop(1, BRA, 0))) + S('M255 262h16M257 274h12M258 286h9', HAN, 1.2, 0.3);
  // 소나무
  const pine = (x, y, sc, fl) => {
    const q = (dx, dy) => n(x + dx * sc * fl) + ' ' + n(y + dy * sc);
    let t = S('M' + q(0, 0) + 'Q' + q(16, -70) + ' ' + q(-8, -120) + 'Q' + q(-22, -160) + ' ' + q(14, -200) + 'M' + q(-6, -112) + 'Q' + q(30, -130) + ' ' + q(58, -122) + 'M' + q(-12, -150) + 'Q' + q(-40, -160) + ' ' + q(-56, -150), INK, 11 * sc, 1, ROUND);
    const tufts = [[14, -206, 58, 13], [-36, -186, 44, 10], [60, -128, 46, 11], [-58, -154, 38, 9], [30, -176, 40, 9]];
    for (const u of tufts) t += E(x + u[0] * sc * fl, y + u[1] * sc, u[2] * sc, u[3] * sc, INK) + S('M' + q(u[0] - u[2] * 0.8, u[1] - u[3] * 0.5) + 'q' + n(u[2] * sc * fl * 0.8) + ' ' + n(-u[3] * sc * 0.9) + ' ' + n(u[2] * sc * fl * 1.6) + ' 0', TEALL, 1, 0.35);
    return t;
  };
  s += pine(64, 344, 1.1, 1) + pine(366, 330, 0.74, -1);
  s += P('M0 340V300Q60 290 130 310Q150 330 150 340Z', INK) + P('M400 340V310Q350 300 300 322L290 340Z', INK);
  return s;
};

// 비 내리는 지붕: 가까이서 본 기와골과 막새
BG.roof = (k) => {
  k.lx = 286; k.ly = 276; k.vin = 0.2;
  const ry = (x) => 92 - x * 0.07;
  let s = R(0, 0, 400, 340, k.lin(0, 0, 0, 340, stop(0, TEAL) + stop(1, INK2)));
  s += glow(k, 300, 330, 200, 0.4);
  s += P('M-10 ' + n(ry(-10)) + 'L410 ' + n(ry(410)) + 'L410 262L-10 250Z', INK3);
  let rows = '', hi = '', ends = '', rim = '';
  for (let i = 0; i < 15; i++) {
    const xt = 4 + i * 29, xb = -26 + i * 32.6, yt = ry(xt) + 8, yb = 251 + i * 0.8;
    const q = 'M' + n(xt) + ' ' + n(yt) + 'Q' + n(xt - 9) + ' ' + n((yt + yb) / 2 + 14) + ' ' + n(xb) + ' ' + n(yb);
    rows += q;
    hi += 'M' + n(xt + 3) + ' ' + n(yt) + 'Q' + n(xt - 6) + ' ' + n((yt + yb) / 2 + 14) + ' ' + n(xb + 3) + ' ' + n(yb - 4);
    ends += 'M' + n(xb) + ' ' + n(yb + 3) + 'h0.1';
    rim += 'M' + n(xb - 7) + ' ' + n(yb + 5) + 'a7.4 7.4 0 0 0 14 0';
  }
  s += S(rows, INK, 9, 1, ROUND) + S(hi, TEALL, 1, 0.5) + S(ends, INK, 17, 1, ROUND) + S(ends, INK3, 9, 1, ROUND) + S(rim, BRA, 1.2, 0.5);
  // 용마루
  s += S('M-10 ' + n(ry(-10)) + 'L410 ' + n(ry(410)), INK, 22) + S('M-10 ' + n(ry(-10) - 9) + 'L410 ' + n(ry(410) - 9), TEALL, 1, 0.5) + S('M-10 ' + n(ry(-10) + 3) + 'L410 ' + n(ry(410) + 3), INK3, 1.4);
  s += P('M-10 262L410 274V340H-10Z', INK, 0.82);
  s += S(rainD(k, -10, 420, -30, 330, 60, 30, -0.16), HAN, 0.9, 0.16) + S(rainD(k, -10, 420, -30, 330, 16, 44, -0.16), HAN, 1.4, 0.2);
  let drip = '';
  for (let i = 1; i < 15; i += 2) drip += 'M' + n(-26 + i * 32.6) + ' ' + n(268 + ((i * 7) % 5) * 9) + 'v' + n(6 + (i % 3) * 3);
  return s + S(drip, HAN, 1.6, 0.4, ROUND);
};

// 창호: 뒤에서 불이 비치는 살창. 스쳐 가는 그림자의 자리이기도 하다.
BG.window = (k) => {
  const sx = k.v.flip ? 262 : 138;
  k.lx = 200; k.ly = 164; k.vin = 0.3; k.dark = 0.94;
  let s = R(0, 0, 400, 340, INK2) + glow(k, 200, 164, 240, 0.24);
  s += R(84, 44, 232, 240, k.rad(200 + (k.v.seed - 0.5) * 60, 176, 170, stop(0, HAN, 0.74) + stop(0.5, BRA, 0.52) + stop(1, BRAD, 0.4)));
  // 종이에 어린 그림자
  s += P('M' + n(sx - 34) + ' 284Q' + n(sx - 36) + ' 196 ' + n(sx - 13) + ' 186Q' + n(sx - 20) + ' 150 ' + n(sx) + ' 148Q' + n(sx + 20) + ' 150 ' + n(sx + 13) + ' 186Q' + n(sx + 36) + ' 196 ' + n(sx + 34) + ' 284Z', INK, 0.2) +
    P('M' + n(sx - 28) + ' 284Q' + n(sx - 30) + ' 200 ' + n(sx - 10) + ' 190Q' + n(sx - 15) + ' 154 ' + n(sx) + ' 153Q' + n(sx + 15) + ' 154 ' + n(sx + 10) + ' 190Q' + n(sx + 30) + ' 200 ' + n(sx + 28) + ' 284Z', INK, 0.18);
  // 띠살
  let d = '';
  for (let x = 113; x < 316; x += 29) d += 'M' + n(x) + ' 44v240';
  for (const y of [70, 78, 86, 156, 164, 172, 242, 250, 258]) d += 'M84 ' + y + 'h232';
  s += S(d, INK, 3.2) + '<rect x="80" y="40" width="240" height="248" fill="none" stroke="' + INK + '" stroke-width="12"/>' + S('M74 34H326V294H74Z', INK3, 3) + R(64, 294, 272, 10, INK);
  return s;
};

// 협문: 담에 난 작은 문이 조금 열려 있고, 문턱이 보인다
BG.gate = (k) => {
  k.lx = 212; k.ly = 226;
  let s = R(0, 0, 400, 340, k.lin(0, 0, 0, 160, stop(0, TEAL) + stop(1, INK2)));
  // 담
  s += R(0, 132, 400, 146, INK2) + R(0, 236, 400, 42, INK3) + S('M0 236H400M0 257H400M40 236v21M110 236v21M300 236v21M370 236v21M74 257v21M330 257v21', INK, 1.6, 0.9);
  let cap = '';
  for (let x = 6; x < 400; x += 17) cap += 'M' + n(x) + ' 133h0.1';
  s += P('M0 112H400V132H0Z', INK) + S(cap, INK, 13, 1, ROUND) + S('M0 112H400', TEALL, 1, 0.35);
  // 문
  s += P(roofD(200, 104, 196, 42), INK) + S('M102 94C151 104 249 104 298 94', TEALL, 0.9, 0.3) + R(128, 98, 144, 12, INK) + R(128, 98, 13, 180, INK) + R(259, 98, 13, 180, INK);
  s += R(141, 110, 118, 168, INK);
  s += R(204, 110, 13, 168, k.lin(0, 110, 0, 278, stop(0, BRA, 0.6) + stop(1, HAN, 0.92)));
  s += R(141, 110, 63, 168, INK3) + S('M162 110v168M183 110v168', INK, 1.6) + S('M141 150h63M141 240h63', TEAL, 5) + C(194, 196, 4.4, 'none', 1, ' stroke="' + BRA + '" stroke-width="1.6" opacity="0.7"') + S('M204 112v164', BRA, 1.4, 0.7);
  s += P('M217 112L259 108V280L217 277Z', INK3) + S('M238 110v168', INK, 1.6) + S('M217 151l42 -2M217 240l42 2', TEAL, 5) + S('M217 113v163', BRA, 1.2, 0.55);
  // 문턱과 바닥의 빛
  s += R(0, 278, 400, 62, INK) + R(132, 274, 136, 9, INK3) + S('M132 274h136', HAND, 0.8, 0.2) + S('M204 274h13', HAN, 1.6, 0.7);
  s += P('M204 283h13L266 340H136Z', k.lin(210, 283, 200, 340, stop(0, BRA, 0.5) + stop(1, BRA, 0.03)));
  return s + glow(k, 210, 210, 150, 0.26);
};

// 담장: 길게 이어진 기와 담. 고양이가 앉는 자리.
BG.wall = (k, id) => {
  const r = k.r, top = (x) => 204 - x * 0.15;
  const mx = 96 + k.v.seed * 80;
  k.lx = 230; k.ly = 160; k.vin = 0.3;
  let s = R(0, 0, 400, 340, k.lin(0, 0, 0, 300, stop(0, TEAL) + stop(0.8, INK2) + stop(1, INK)));
  s += glow(k, mx, 66, 120, 0.2, HAND) + E(mx + 10, 62, 92, 9, INK2, 0.8) + E(mx - 50, 84, 110, 7, INK2, 0.6) + E(mx + 90, 44, 70, 5, TEAL, 0.8);
  // 담 너머의 나뭇가지와 먼 불빛
  s += S('M400 60Q340 70 318 110M352 78Q340 56 316 52M334 92Q312 86 300 96M372 68Q366 44 350 34', INK, 3, 0.9, ROUND) + glow(k, 356, 150, 90, 0.3);
  // 담 몸통
  s += P('M0 ' + n(top(0) + 22) + 'L400 ' + n(top(400) + 16) + 'V340H0Z', INK2);
  let j = rowsD(0, 262, 400, 60, 30);
  for (let row = 0; row < 3; row++) for (let x = r() * 40; x < 400; x += 48 + r() * 30) j += 'M' + n(x) + ' ' + n(262 + row * 30) + 'v30';
  s += P('M0 262H400V340H0Z', INK3, 0.8) + S(j, INK, 1.6, 0.9);
  // 기와 지붕
  let ends = '', rim = '', ribs = '';
  for (let i = 0; i < 20; i++) {
    const x = 6 + i * 21.5, y = top(x) + 20;
    ends += 'M' + n(x) + ' ' + n(y) + 'h0.1';
    rim += 'M' + n(x - 6) + ' ' + n(y - 2) + 'a6.4 6.4 0 0 1 12 -1.6';
    ribs += 'M' + n(x) + ' ' + n(y - 4) + 'l5 -15';
  }
  s += P('M0 ' + n(top(0)) + 'L400 ' + n(top(400)) + 'v18L0 ' + n(top(0) + 22) + 'Z', INK) + S(ribs, INK3, 6, 1, ROUND) + S(ends, INK, 15, 1, ROUND) + S(rim, HAND, 0.9, 0.22) +
    S('M0 ' + n(top(0) - 3) + 'L400 ' + n(top(400) - 3), INK, 9) + S('M0 ' + n(top(0) - 7) + 'L400 ' + n(top(400) - 7), HAND, 1, 0.3);
  // 고양이
  if (String(id).indexOf('cat') >= 0) {
    const cx = 236, cy = top(236) - 7;
    s += P('M' + n(cx - 13) + ' ' + n(cy) + 'q-3 -18 5 -25q-4 -4 -3 -12l5 5q4 -2 8 0l5 -5q1 8 -3 12q11 6 10 25q12 1 16 -6q3 0 1 4q-7 9 -20 6Z', INK) +
      S('M' + n(cx - 9) + ' ' + n(cy - 21) + 'q-3 -4 -2 -10', HAND, 0.9, 0.35) + S('M' + n(cx - 2.6) + ' ' + n(cy - 26) + 'h0.1M' + n(cx + 3.6) + ' ' + n(cy - 26) + 'h0.1', BRA, 1.6, 0.85, ROUND);
  }
  return s;
};

// 편전: 해와 달과 다섯 봉우리의 병풍, 빈 자리
BG.throne = (k) => {
  k.lx = 126; k.ly = 196;
  let s = R(0, 0, 400, 340, INK2) + R(0, 268, 400, 72, k.lin(0, 268, 0, 340, stop(0, INK3) + stop(1, INK)));
  s += R(22, 0, 26, 280, INK) + R(22, 0, 26, 280, VER, 0.4) + R(352, 0, 26, 280, INK) + R(352, 0, 26, 280, VER, 0.22) + S('M48 0V280', BRA, 1.2, 0.3);
  // 일월오봉 병풍
  s += R(92, 36, 216, 164, INK) + R(98, 42, 204, 152, TEAL) + R(98, 42, 204, 152, k.lin(98, 0, 302, 0, stop(0, TEALL, 0.5) + stop(1, INK, 0.4)));
  s += C(150, 74, 11, HAN, 0.6) + C(250, 74, 11, VER, 0.85);
  s += P('M98 194V150Q112 112 126 150Q140 96 158 150Q176 66 200 62Q224 66 242 150Q260 96 274 150Q288 112 302 150V194Z', INK3) +
    S('M126 150Q140 96 158 150M158 150Q176 66 200 62Q224 66 242 150M242 150Q260 96 274 150', TEALL, 1.2, 0.7) + S('M200 62Q196 110 204 150M140 120Q142 136 138 150M260 120Q258 136 262 150', TEALL, 0.9, 0.4);
  s += S('M98 168q8 -6 17 0t17 0t17 0t17 0t17 0t17 0t17 0t17 0t17 0t17 0t17 0t17 0M98 180q8 -6 17 0t17 0t17 0t17 0t17 0t17 0t17 0t17 0t17 0t17 0t17 0t17 0', HAND, 0.9, 0.22) +
    S('M98 42H302V194H98Z', BRAD, 1.2, 0.6);
  // 단과 빈 어좌
  s += P('M66 270H334l18 22H48Z', INK3) + R(82, 254, 236, 16, INK) + S('M82 254H318', BRA, 1, 0.3) + S('M66 270H334', HAND, 0.8, 0.14);
  s += P('M162 232V186Q162 166 200 164Q238 166 238 186V232Z', INK) + S('M170 228V188Q170 174 200 172Q230 174 230 188V228', VER, 1.4, 0.5) + R(150, 226, 100, 28, INK) +
    R(158, 228, 84, 7, VER, 0.4) + S('M150 226V206h12M250 226V206h-12', INK, 6) + S('M150 206V226', BRA, 1, 0.4) + S('M162 186Q162 166 200 164', BRA, 1, 0.35);
  // 촛대
  s += S('M116 270V196', BRAD, 2.4) + P('M106 270h20l-4 -6h-12Z', BRAD) + P('M108 196h16l-3 5h-10Z', BRAD) + R(113, 182, 6, 14, HAND, 0.8) + flame(116, 181, 13) + C(116, 176, 10, HAN, 0.16);
  return s + glow(k, 116, 178, 200, 0.4);
};

// 베이징 남당의 기억: 서양식 박공과 아치, 중국 지붕. 조선의 밤보다 따뜻하고 먼지가 많다.
BG.beijing = (k) => {
  const sx = 282 + k.v.seed * 22;
  k.lx = 214; k.ly = 200; k.vin = 0.3; k.dark = 0.9; k.wash = false;
  let s = R(0, 0, 400, 340, k.lin(0, 0, 0, 310, stop(0, INK2) + stop(0.45, VER, 0.2) + stop(0.8, BRAD, 0.44) + stop(1, BRAD, 0.56)));
  s += glow(k, sx, 206, 150, 0.46) + C(sx, 206, 22, HAN, 0.5) + E(200, 250, 260, 16, BRA, 0.07) + E(150, 196, 220, 8, HAN, 0.05) + E(260, 150, 200, 6, VER, 0.1);
  // 좌우의 중국 지붕
  s += P(roofD(52, 232, 170, 54), INK2) + R(0, 222, 140, 90, INK2) + P(roofD(52, 196, 110, 34), INK2) + R(22, 186, 60, 40, INK2);
  s += P(roofD(352, 244, 160, 48), INK2) + R(260, 236, 140, 80, INK2) + S('M-33 219C10 232 94 232 137 219M272 232.5C312 244 392 244 432 232.5', BRA, 0.9, 0.22);
  // 성당의 박공
  s += P('M132 310V190Q132 172 150 172Q162 172 162 158V120Q162 104 176 104Q184 104 184 92Q184 68 200 62Q216 68 216 92Q216 104 224 104Q238 104 238 120V158Q238 172 250 172Q268 172 268 190V310Z', INK);
  s += S('M200 62V34M190 44h20', INK, 4) + S('M132 190H268M162 120H238', INK3, 2.4) + S('M148 190V310M252 190V310M176 120V172M224 120V172', INK3, 1.6) +
    C(200, 142, 13, BRA, 0.3) + S('M200 129v26M187 142h26', INK, 1.6) + C(200, 142, 13, 'none', 1, ' stroke="' + INK3 + '" stroke-width="2"');
  s += P('M180 310V258a20 20 0 0 1 40 0V310Z', k.lin(0, 238, 0, 310, stop(0, BRA, 0.4) + stop(1, INK, 0.9))) + S('M180 310V258a20 20 0 0 1 40 0V310M200 238V310', INK3, 2) +
    P('M156 250v-22a8 8 0 0 1 16 0v22ZM228 250v-22a8 8 0 0 1 16 0v22Z', INK2);
  s += S('M132 190Q132 172 150 172Q162 172 162 158V120Q162 104 176 104Q184 104 184 92Q184 68 200 62', BRA, 1, 0.3);
  // 땅과 먼지
  s += R(0, 308, 400, 32, INK) + E(200, 308, 240, 10, BRAD, 0.18) + R(0, 200, 400, 110, k.lin(0, 200, 0, 310, stop(0, BRAD, 0) + stop(1, BRAD, 0.16)));
  let dust = '';
  for (let i = 0; i < 30; i++) dust += 'M' + n(k.r() * 400) + ' ' + n(80 + k.r() * 220) + 'h0.1';
  return s + S(dust, HAN, 1.6, 0.2, ROUND);
};

// 새벽: 지붕 너머로 희어지는 동쪽 하늘, 남은 별 하나
BG.dawn = (k) => {
  const sx = 90 + k.v.seed * 220, sy = 52 + k.v.wear * 40;
  k.lx = 200; k.ly = 240; k.vin = 0.46; k.dark = 0.84; k.wash = false;
  let s = R(0, 0, 400, 340, k.lin(0, 0, 0, 280, stop(0, INK) + stop(0.4, TEAL) + stop(0.7, TEALL) + stop(0.9, HAND, 0.6) + stop(1, BRA, 0.36)));
  s += E(220, 214, 230, 5, INK2, 0.45) + E(120, 236, 180, 4, INK2, 0.4) + E(300, 190, 150, 3, TEAL, 0.6);
  s += C(sx, sy, 1.7, HAN, 0.95) + S('M' + n(sx - 6) + ' ' + n(sy) + 'h12M' + n(sx) + ' ' + n(sy - 6) + 'v12', HAN, 0.6, 0.5) + C(sx, sy, 9, HAN, 0.06);
  s += P(roofD(336, 264, 190, 44), INK3) + R(262, 256, 150, 90, INK3);
  s += P(roofD(120, 284, 250, 62), INK) + R(24, 274, 192, 70, INK) + P(roofD(292, 306, 170, 40), INK) + R(226, 298, 132, 50, INK) + R(0, 278, 400, 62, INK);
  s += S('M67 222.6H173', HAN, 0.9, 0.3) + S('M-5 269C58 284 182 284 245 269', HAND, 0.8, 0.2);
  return s;
};

// 처마 끝의 비: 일정한 간격으로 맺힌 빗방울
BG.rain = (k) => {
  const edge = (x) => { const t = x / 400; return (1 - t) * (1 - t) * 64 + 2 * t * (1 - t) * 96 + t * t * 72; };
  k.lx = 256; k.ly = 220; k.vin = 0.3;
  let s = R(0, 0, 400, 340, k.lin(0, 0, 0, 340, stop(0, TEAL) + stop(0.8, INK2) + stop(1, INK)));
  // 빗속의 먼 전각과 등불
  s += P(roofD(250, 232, 260, 56), INK2) + R(150, 224, 200, 70, INK2) + glow(k, 256, 252, 96, 0.42) + R(252, 244, 8, 14, BRA, 0.8) + E(256, 300, 60, 4, BRA, 0.12);
  s += S(rainD(k, 0, 400, 70, 320, 46, 32, -0.06), HAN, 0.9, 0.18) + S(rainD(k, 0, 400, 70, 320, 12, 50, -0.06), HAN, 1.5, 0.2);
  // 처마
  s += P('M0 0H400V72Q200 120 0 64Z', INK);
  let raf = '', ends = '', rim = '', drops = '', fall = '';
  for (let i = 0; i < 10; i++) {
    const x = 20 + i * 40, y = edge(x);
    raf += 'M' + n(x) + ' ' + n(y - 12) + 'h0.1';
    ends += 'M' + n(x) + ' ' + n(y - 1) + 'h0.1';
    rim += 'M' + n(x - 8) + ' ' + n(y) + 'a8.4 8.4 0 0 0 16 0';
    drops += 'M' + n(x) + ' ' + n(y + 8) + 'q-3.4 6 0 8.4q3.4 -2.4 0 -8.4Z';
    fall += 'M' + n(x) + ' ' + n(y + 34 + ((i * 37) % 9) * 22) + 'v' + n(7 + (i % 3) * 3);
  }
  s += S('M0 52Q200 104 400 58', INK3, 2) + S(raf, INK3, 11, 1, ROUND) + S(ends, INK, 19, 1, ROUND) + S(ends, INK3, 10, 1, ROUND) + S(rim, HAND, 1, 0.3);
  s += P(drops, HAN, 0.7) + S(fall, HAN, 1.6, 0.42, ROUND);
  // 댓돌과 물무늬
  s += R(0, 302, 400, 38, INK) + S('M0 302H400', HAND, 0.8, 0.16);
  for (let i = 0; i < 5; i++) { const x = 40 + i * 80 + k.r() * 30; s += E(x, 314 + (i % 2) * 8, 13, 2.6, 'none', 0.2, ' stroke="' + HAN + '" stroke-width="0.9"'); }
  return s;
};

// 어둠: 꺼진 등잔 심지의 잔상
BG.darkness = (k) => {
  const x = 172 + k.v.seed * 56, y = 178;
  k.lx = x; k.ly = y; k.vin = 0.08; k.dark = 0.96; k.wash = false;
  return glow(k, x, y - 4, 84, 0.2, TEAL) + glow(k, x, y, 30, 0.2, BRAD) + E(x, y, 1.5, 2.4, VERB, 0.6) + C(x, y - 0.8, 0.8, BRA, 0.7) +
    S('M' + n(x) + ' ' + n(y - 5) + 'q-6 -14 2 -28q7 -13 -2 -28', HAN, 1.4, 0.07, ROUND) + S('M' + n(x - 9) + ' ' + n(y + 10) + 'h18', HAND, 1, 0.1);
};

// ══ 배경 끝 ══

// ── 인물 14종 ─────────────────────────────────────────────────────────────────────────────────
const POR = {};

// 몸통 조각(fill 없는 요소 문자열). 세 번 겹쳐 칠해 가장자리 빛·먹·반쪽 빛을 만든다.
const pe = (cx, cy, rx, ry, rot) => '<ellipse cx="' + n(cx) + '" cy="' + n(cy) + '" rx="' + n(rx) + '" ry="' + n(ry) + '"' +
  (rot ? ' transform="rotate(' + n(rot) + ' ' + n(cx) + ' ' + n(cy) + ')"' : '') + '/>';
const pp = (d) => '<path d="' + d + '"/>';
// 어깨: w = 반너비, y = 어깨 높이
const shoulders = (w, y0) => {
  const y = y0 - 8;
  return pp('M' + n(100 - w) + ' 200Q' + n(100 - w) + ' ' + n(y + 14) + ' ' + n(100 - w * 0.42) + ' ' + n(y) + 'Q100 ' + n(y - 8) + ' ' + n(100 + w * 0.42) + ' ' + n(y) +
    'Q' + n(100 + w) + ' ' + n(y + 14) + ' ' + n(100 + w) + ' 200Z');
};
const neck = (y) => pp('M88 ' + n(y) + 'h24l4 24h-32Z');

// 모르는 인물: 이름 없는 그림자
function porGeneric() {
  return { parts: shoulders(62, 132) + neck(100) + pe(100, 86, 19, 24) };
}

const ring = (cx, cy, r, col, w, o) => '<circle cx="' + n(cx) + '" cy="' + n(cy) + '" r="' + n(r) + '" fill="none" stroke="' + col + '" stroke-width="' + n(w) + '"' + at(o) + '/>';
const collar = (y, o) => S('M85 ' + n(y - 9) + 'L101 ' + n(y + 12) + 'L117 ' + n(y - 11), HAN, 2.4, o || 0.4);
const WINGCAP = pp('M80 80Q78 54 100 53Q122 54 120 80Q100 72 80 80Z') + pp('M85 60Q86 38 100 37Q114 38 115 60Z');   // 관모의 앞턱과 뒤턱

// 저하(동궁의 주인): 익선관. 열에 젖은 듯 옅어진다.
POR.prince = (k) => ({
  fade: 0.6,
  parts: shoulders(62, 134) + neck(104) + pe(100, 90, 17.5, 23) + WINGCAP + pe(92.5, 35, 5, 8.6, -16) + pe(107.5, 35, 5, 8.6, 16),
  over: S('M83 137Q100 150 117 137', HAND, 1.8, 0.4) + ring(100, 174, 19, BRA, 1.2, 0.4) + S('M88 176q6 -12 12 -4q6 -10 12 2M92 184q8 -5 16 0', BRA, 1, 0.3),
  front: R(0, 96, 200, 104, k.lin(0, 110, 0, 200, stop(0, INK2, 0) + stop(1, INK2, 0.92))) + E(76, 150, 86, 7, HAN, 0.05) + E(130, 172, 80, 6, HAN, 0.04),
});

// 이서: 약방 나인. 땋아 내린 머리와 단정한 댕기.
POR.iseo = () => ({
  parts: shoulders(52, 140) + neck(108) + pe(100, 94, 16.5, 21) + pp('M82.6 94Q79 68 100 67.6Q121 68 117.4 94Q113 79 100 77Q87 79 82.6 94Z') +
    pe(83, 120, 6, 9.4, 14) + pe(79.6, 135, 6, 9.4, 8) + pe(77.6, 150, 5.8, 9.4, 4) + pe(76.6, 165, 5.4, 9.4, 1) + pe(76.4, 179, 4.8, 8.4, 0),
  over: P('M70.6 184l11.4 1.4l2.6 14.6h-15Z', VER, 0.92) + S('M72 186l9 1', VERB, 1, 0.8) + S('M100 68.6V78', HAND, 0.8, 0.3) + collar(140, 0.45) + S('M102 160q-5 14 -9 30M103.4 160q6 12 5 24', HAND, 1.5, 0.3),
});

// 김 내관: 관모를 쓴 내시. 조금 굽은 어깨, 소매 속에 모은 손.
POR.eunuch = () => ({
  parts: pp('M24 200Q26 150 58 134Q92 120 134 128Q172 140 178 200Z') + pp('M79 110h25l3 22h-30Z') + pe(91, 98, 19.5, 23, -8) + pp('M70.6 93Q67 69 90 67Q113 67 112 90Q91 82 70.6 93Z') + pp('M80 74Q80 47 96 47Q112 49 111 76Z'),
  over: S('M72 90Q91 80 111 87.6', BRAD, 1.3, 0.6) + S('M81 72Q95 65 110.6 73', BRAD, 1, 0.4) + S('M74 136Q94 150 120 133', HAND, 1.6, 0.32) + S('M50 194Q100 164 152 194', BRAD, 1.6, 0.5) + S('M76 181Q100 197 128 181', HAND, 1, 0.22),
});

// 침의: 갓 쓴 내의원 침의. 손에 가죽 침통.
POR.physician = () => ({
  parts: shoulders(62, 134) + neck(105) + pe(100, 91, 18, 23) + pe(100, 70, 57, 7.6) + pp('M84 70L87 33H113L116 70Z') + pp('M93 110q7 10 14 0q-2 15 -7 18q-5 -3 -7 -18Z'),
  over: '<ellipse cx="100" cy="70" rx="57" ry="7.6" fill="none" stroke="' + HAND + '" stroke-width="0.8" opacity="0.3"/>' + S('M84.4 66Q100 72 115.6 66', BRAD, 1.2, 0.5) + collar(137, 0.36) +
    E(120, 181, 18, 7, INK3) + R(102, 164, 36, 13, BRAD, 0.9, ' rx="2"') + S('M102 169h36M114 164v13', INK, 1, 0.7) + S('M108 164v-12M118 164v-16M126 164v-10M133 164v-14', HAN, 0.8, 0.8, ROUND),
});

// 상궁·나인: 큰 어여머리.
POR.court_lady = () => {
  const wig = 'M45 76Q42 45 75 40Q100 29 125 40Q158 45 155 76Q155 98 135 98Q124 98 120 85Q113 67 100 67Q87 67 80 85Q76 98 65 98Q45 98 45 76Z';
  return {
    parts: shoulders(58, 138) + neck(107) + pe(100, 93, 17, 21.5) + pp(wig),
    over: S('M52 74Q58 50 78 46M148 74Q142 50 122 46M72 43Q100 33 128 43M58 86Q66 62 84 58M142 86Q134 62 116 58', HAND, 1, 0.22) + C(100, 45, 3.8, BRA, 0.88) + C(69, 54, 2.4, BRA, 0.6) + C(131, 54, 2.4, BRA, 0.45) +
      S('M100 49v7', BRA, 1, 0.6) + collar(139, 0.42),
  };
};

// 안채의 여인: 주렴 뒤의 후궁. 구슬 줄이 그림자를 가로지른다.
POR.consort = (k) => {
  let d = '';
  for (let x = 9; x < 200; x += 13) d += 'M' + n(x) + ' ' + n(8 + ((x * 7) % 5)) + 'V200';
  return {
    parts: shoulders(60, 136) + neck(105) + pe(100, 91, 16, 21) + pe(100, 63, 31, 19) + pe(73, 81, 9, 14, 8) + pe(127, 81, 9, 14, -8),
    over: S('M58 59H84', BRA, 2.2, 0.75, ROUND) + C(58, 59, 3.2, BRA, 0.85) + collar(137, 0.4),
    front: S(d, k.lin(0, 0, 200, 0, stop(0, BRA, 0.85) + stop(0.5, HAND, 0.42) + stop(1, HAND, 0.2)), 2.8, 1, DOTS + '5.8"') + R(0, 0, 200, 8, INK) + S('M0 8H200', BRAD, 1, 0.6),
  };
};

// 사관 한수묵: 젊은 사관. 귀 뒤에 꽂은 붓, 손에 든 두루마리.
POR.historian = () => ({
  parts: shoulders(54, 138) + neck(106) + pe(100, 92, 17, 22) + pp('M82 86Q80 62 100 61Q120 62 118 86Q100 78 82 86Z') + pp('M87 66Q88 46 100 45Q112 46 113 66Z') + pe(72, 64, 11, 3.4, -6) + pe(128, 64, 11, 3.4, 6),
  over: S('M119 99L135 60', BRAD, 2.8, 0.95, ROUND) + P('M132.6 60.4l4.8 2l2.2 -15Z', HAN, 0.85) + collar(139, 0.4) +
    '<g transform="rotate(-13 108 170)">' + R(76, 163, 66, 14, HAND, 0.6, ' rx="7"') + R(104, 163, 5, 14, VER, 0.85) + E(142, 170, 3, 7, BRAD) + E(76, 170, 3, 7, BRAD, 0.7) + S('M82 166h18M112 166h24', HAN, 0.8, 0.4) + '</g>',
});

// 종친: 늙은 종친. 넓은 갓과 수염, 구슬 갓끈.
POR.royal_kin = () => {
  const beard = 'M84 101Q100 113 116 101Q117 138 100 154Q83 138 84 101Z';
  return {
    parts: shoulders(78, 130) + neck(103) + pe(100, 89, 19, 23.5) + pe(100, 67, 74, 9) + pp('M82 67L85 28H115L118 67Z') + pp(beard),
    over: P(beard, HAND, 0.2) + S('M90 110Q91 132 98 148M100 113V151M110 110Q109 132 102 148', HAN, 0.9, 0.32) +
      '<ellipse cx="100" cy="67" rx="74" ry="9" fill="none" stroke="' + HAND + '" stroke-width="0.8" opacity="0.3"/>' + S('M82.4 63Q100 69 117.6 63', BRAD, 1.4, 0.6) +
      S('M38 71Q100 172 162 71', BRA, 2.6, 0.75, DOTS + '5.2"'),
  };
};

// 순라군: 벙거지와 장대 초롱. 빛은 초롱에서 온다.
POR.guard = (k) => ({
  side: 1,
  back: glow(k, 164, 54, 92, 0.55),
  parts: shoulders(70, 132) + neck(103) + pe(100, 89, 19, 23) + pe(100, 69, 45, 7.6) + pp('M78 69Q78 41 100 40Q122 41 122 69Z') + pp('M96 41h8v-7h-8Z'),
  over: S('M100 35q-10 4 -15 21', VER, 2.2, 0.85, ROUND) + C(100, 34.6, 3, VERB, 0.9) + S('M78.4 65Q100 73 121.6 65', BRAD, 1.4, 0.55) + S('M70 134L100 168L130 134', HAND, 1.4, 0.2) +
    S('M144 200L151 26', BRAD, 3, 0.95, ROUND) + S('M151 27Q160 18 166 28V38', BRAD, 1.6) + P('M156 38h20l3 28h-26Z', k.lin(0, 38, 0, 66, stop(0, HAN, 0.95) + stop(1, BRA, 0.85))) +
    S('M156 38h20M153 66h26M166 38v28', INK, 1.3, 0.7) + S('M161 66v9M171 66v9', VER, 1.5, 0.75),
});

// 빈궁: 예장한 머리와 긴 비녀 하나. 비녀만 밝다.
POR.princess = () => ({
  parts: shoulders(66, 136) + neck(105) + pe(100, 91, 16, 21) + pp('M68 84Q61 51 82 45Q100 37 118 45Q139 51 132 84Q128 71 116 69Q100 63 84 69Q72 71 68 84Z') + pe(100, 40, 21, 12),
  over: S('M38 56H166', BRA, 3.6, 1, ROUND) + S('M46 55H156', HAN, 1.1, 0.8) + C(37, 56, 5.4, BRA) + C(37, 56, 2.2, VER) + P('M166 54.2l11 1.8l-11 1.8Z', BRA) + C(100, 30, 3, BRA, 0.8) +
    collar(137, 0.42) + S('M52 158Q100 142 148 158', BRA, 1, 0.3) + S('M62 176h0.1M82 170h0.1M100 168h0.1M118 170h0.1M138 176h0.1', BRA, 2.4, 0.4, ROUND),
});

// 도승지: 사모와 흉배의 고관. 낮게 든 초롱.
POR.official = (k) => ({
  lit: [18, 200, 112, 104],
  back: glow(k, 42, 178, 104, 0.5),
  parts: shoulders(80, 128) + neck(102) + pe(100, 88, 20, 24) + WINGCAP + pe(59, 60, 23, 4.4, -4) + pe(141, 60, 23, 4.4, 4) + pp('M92 110q8 8 16 0q-2 17 -8 21q-6 -4 -8 -21Z'),
  over: R(80, 150, 42, 42, TEAL, 0.95) + '<rect x="80" y="150" width="42" height="42" fill="none" stroke="' + BRA + '" stroke-width="1.2" opacity="0.65"/>' +
    S('M88 180q13 -24 26 0M93 164q8 -7 16 0M101 157v6', HAN, 1, 0.42) + S('M84 139Q101 152 118 139', HAND, 1.8, 0.36) +
    S('M42 162v-12', BRAD, 1.6) + P('M31 162h22l3 30h-28Z', k.lin(0, 162, 0, 192, stop(0, HAN, 0.95) + stop(1, BRA, 0.85))) + S('M31 162h22M28 192h28M42 162v30', INK, 1.3, 0.7),
});

// ══ 인물 끝 ══

// o = { parts, over?, back?, side?(-1 왼쪽 빛, 1 오른쪽 빛, 0 역광), fade?(0..1), lit?[x1,y1,x2,y2] }
function drawPor(k, motif, plain) {
  let o;
  try { o = (POR[motif] || porGeneric)(k); } catch (e) { o = porGeneric(k); }
  const side = o.side === undefined ? -1 : o.side;
  const lx = 100 + (side || -1) * 62, ly = 74 + k.v.wear * 16;
  let s = plain ? '' : R(0, 0, 200, 200, INK2);
  s += glow(k, 100 - (side || -1) * 44, 70, 130, 0.62, TEAL) + glow(k, lx, ly, 124, 0.3 + k.v.seed * 0.06) + glow(k, lx, ly + 30, 90, 0.05 + k.v.seed * 0.05, VER);
  s += o.back || '';
  let fig = '';
  if (side) fig += '<g fill="' + BRA + '" opacity="0.8" transform="translate(' + n(side * 2) + ' -0.8)">' + o.parts + '</g>';
  fig += '<g fill="' + INK + '">' + o.parts + '</g>';
  if (side) {
    const g = o.lit || [100 + side * 52, 0, 100 + side * 4, 0];
    fig += '<g fill="' + k.lin(g[0], g[1], g[2], g[3], stop(0, BRA, 0.42) + stop(0.5, BRAD, 0.16) + stop(1, BRAD, 0)) + '">' + o.parts + '</g>';
  }
  fig += o.over || '';
  s += '<g transform="translate(100 200) scale(1.08) translate(-100 -200)"' + (o.fade ? ' opacity="' + n2(o.fade) + '"' : '') + '>' + fig + '</g>';
  s += o.front || '';
  if (!plain) {
    k.lx = lx; k.ly = ly + 20; k.vin = 0.42; k.dark = 0.78;
    s += vignette(k, 200, 200) + fibres(k, 200, 200, 10, 0.05);
  }
  return s;
}

// ── 물건·문서: 어두운 한지 바탕 + 촛불 빛무리 + 황동 겹실선 액자 ────────────────────────────────────
function itemGeneric(kind) {
  if (kind === 'doc') {
    return P('M62 44H138V156H62Z', HAN, 0.86) + S(rowsD(72, 60, 56, 80, 10), INK, 1.2, 0.5) + P('M124 136h10v10h-10Z', VER, 0.8);
  }
  // 보자기에 싼 꾸러미
  return E(100, 161, 56, 6, INK, 0.6) + P('M50 152Q48 110 58 96Q100 86 142 96Q152 110 150 152Q100 166 50 152Z', TEAL) +
    P('M50 152Q48 110 58 96Q100 86 142 96Q112 100 90 118Q66 138 50 152Z', HAN, 0.08) + S('M54 150Q84 128 100 96Q116 128 146 150M58 98Q84 104 100 96Q116 104 142 98', INK, 1.3, 0.6) +
    P('M100 97Q72 88 68 68Q88 70 100 90Q112 70 132 68Q128 88 100 97Z', TEALL) + S('M100 96Q84 78 70 70M100 96Q116 78 130 70', INK, 1, 0.5) + E(100, 95, 7, 5, BRAD) + S('M96 94q4 -2 8 0', HAN, 0.8, 0.5);
}
function drawItem(k, kind, motif, plain, labelled) {
  let s = '';
  if (!plain) {
    s += R(0, 0, 200, 200, INK2) + E(94, 96, 96, 84, k.rad(94, 96, 96, stop(0, BRA, 0.2 + k.v.seed * 0.05) + stop(0.55, BRAD, 0.07) + stop(1, BRAD, 0))) + fibres(k, 200, 200, 12, 0.05);
    s += '<rect x="6.5" y="6.5" width="187" height="187" fill="none" stroke="' + BRAD + '" stroke-width="0.8" opacity="0.75"/>' +
      '<rect x="10" y="10" width="180" height="180" fill="none" stroke="' + BRA + '" stroke-width="0.5" opacity="0.4"/>' +
      S('M14 22V14H22M178 14H186V22M186 178V186H178M22 186H14V178', BRA, 1.1, 0.8);
  }
  let body;
  try {
    const fn = ITEM_MOTIFS[motif];
    body = typeof fn === 'function' && MOTIFS[kind].indexOf(motif) >= 0 ? fn(PAL, { seed: k.v.seed, flip: k.v.flip, tilt: k.v.tilt, wear: k.v.wear }) : itemGeneric(kind);
  } catch (e) { body = itemGeneric(kind); }
  // 캡션이 붙으면 그림을 조금 줄여 위로 올린다(글자가 물건을 덮지 않는다)
  return s + (labelled ? '<g transform="translate(100 87) scale(0.82) translate(-100 -100)">' + body + '</g>' : body);
}

// 캡션이 붙으면 장면을 조금 올려 아래에 글자 자리를 낸다(등잔이나 서안을 글자가 덮지 않는다)
function drawBg(k, motif, assetId, labelled) {
  let body;
  try { body = (BG[motif] || bgGeneric)(k, assetId); } catch (e) { k.defs.length = 0; body = bgGeneric(k); }
  body += (k.wash ? wash(k, 400, 340) : '') + vignette(k, 400, 340);
  return R(0, 0, 400, 340, INK) + (labelled ? '<g transform="translate(0 -20)">' + body + '</g>' : body) + fibres(k, 400, 340, 20, 0.045);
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

function render(assetId, opts) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const a = resolve(assetId);
  const kind = a.kind, box = BOX[kind];
  const label = typeof a.label === 'string' && a.label ? a.label : KIND_LABEL[kind];
  const k = makeKit(a.id);
  const plain = !!o.plain, labelled = !!o.label;
  // 2차 발주 그림(base 가 있는 것)은 납품 전까지 기준 그림(1차 납품)을 대신 쓴다
  const real = realOf(a.id) || (a.base ? realOf(a.base) : '');
  let body;
  if (real) {
    body = '<image href="' + esc(real) + '" x="0" y="0" width="' + box[0] + '" height="' + box[1] + '" preserveAspectRatio="xMidYMid ' + (kind === 'bg' || kind === 'cg' ? 'slice' : 'meet') + '"/>';
  } else if (kind === 'bg' || kind === 'cg') body = drawBg(k, a.motif, a.id, labelled);
  else if (kind === 'char') body = drawPor(k, a.motif, plain);
  else body = drawItem(k, kind, a.motif, plain, labelled);
  if (labelled) body += caption(k, kind, label, plain || (real && kind !== 'bg'));
  return '<svg xmlns="http://www.w3.org/2000/svg" class="j-art j-art-' + kind + '" width="100%" height="100%" viewBox="0 0 ' + box[0] + ' ' + box[1] +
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
  // 그 ID 자신의 실제 그림 경로(없으면 ''). 챕터 밖 화면 재료(순찰 그림자 · 사료 카드 종이)가 쓴다.
  realUrl(assetId) { return realOf(String(assetId)); },
  // 화면에 실제로 그릴 그림 경로 — 그 ID 의 그림, 없으면 기준 그림(base)의 것(없으면 ''). 그림 미리 받기(engine.js)가 쓴다.
  imageUrl(assetId) { const a = resolve(assetId); return realOf(a.id) || (a.base ? realOf(a.base) : ''); },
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
