// 천리경 · 프리즘 — type 'optics' (docs/CONTRACT.md §6.4, §7.5).
// 베이징에서 온 천리경(둥근 접안 시야의 초점 · 거울 각)과 서양 프리즘(먹칠한 사초 위의 빛띠)을 황동 손잡이로 맞춘다.
// stage(위)는 보기만 하는 화면이고, 손이 닿는 것은 전부 pad(아래)에 있다.
// 들여오는 것은 순수 도우미(validate.js)뿐: 소리 · 진동 · 그림은 ctx로 받는다. Node에서 불러와도 안전하다(최상위에서 DOM을 만지지 않는다).

import { isObj, isText, isNum, own, clamp, outside, charCount, trimCount, hasSpace, hasBreak, hasGloss } from './validate.js';

export const TYPE = 'optics';

const MODES = ['telescope', 'prism'];
// 손잡이가 상(像)에 주는 효과. 지정하지 않으면 손잡이 순서대로 배정한다.
const EFFECTS = {
  telescope: ['focus', 'shift', 'rotate'],   // 흐림+겹상 / 시야 밖으로 미끄러짐+어두워짐 / 상의 회전
  prism: ['shift', 'spread', 'tilt'],        // 빛띠의 자리 / 빛띠의 너비(거리) / 빛띠의 기울기
};
const CONTROL_MIN = 2;
const CONTROL_MAX = 3;
const STAGE_MIN = 1;
const STAGE_MAX = 3;
const CARD_MIN = 1;
const CARD_MAX = 4;
const STEPS_MIN = 4;             // 손잡이 한 줄의 눈금 수(걸음 수) 하한
const STEPS_MAX = 400;           // 상한(이보다 잘면 엄지로 맞출 수 없다)
const CONTROL_LABEL_MAX = 8;
const UNIT_MAX = 3;
const STAGE_LABEL_MAX = 14;
const REVEAL_LINES_MAX = 3;
const REVEAL_LINE_UNITS = 28;    // 드러나는 글 한 줄의 폭(전각 글자 수 기준)
const CAPTION_MAX = 90;
const CARD_TITLE_MAX = 16;
const CARD_LINES_MAX = 8;
const CARD_LINE_MAX = 60;
const CARD_ROW_UNITS = 23;       // 가장 작은 stage(320×227)에서 카드 한 줄에 들어가는 전각 글자 수
const CARD_ROWS_MAX = 9;         // 같은 화면에서 카드 한 장에 들어가는 줄 수
const START_FACTOR = 3;          // 첫 단계: start는 target에서 tolerance의 3배 이상
const TOL_SPAN = 6;              // tolerance는 손잡이 전체 폭의 1/6 이하
const EPS = 1e-6;
const LOCK_MS = 800;             // 모든 손잡이가 tolerance 안에 머물러야 하는 시간

const NUDGE = {
  telescope: '상이 아직 흐리다. 표의 숫자를 다시 읽는 편이 빠르다.',
  prism: '붉은 끝이 아직 먹 위에 있지 않다. 수첩의 숫자를 다시 본다.',
};
const DEFAULT_CAPTION = {
  telescope: '상이 섰다. 유리 너머의 것은 거짓말을 하지 않는다.',
  prism: '먹 아래의 획이 섰다.',
};

// 겨눌 자리 [x, y]: 시야 그림(가운데에 놓인 정사각) 안의 비율. 맞추면 이 자리가 십자선 가운데에 온다.
function isAim(v) { return Array.isArray(v) && v.length === 2 && v.every((n) => isNum(n) && n >= 0.05 && n <= 0.95); }
function tidy(v) { return Number(v.toFixed(6)); }

// 전각(한글 · 한자) 1, 반각(라틴 · 숫자 · 문장부호) 0.55, 빈칸 0.3
function textUnits(s) {
  let u = 0;
  for (const ch of String(s)) {
    if (ch === ' ') u += 0.3;
    else if (ch.codePointAt(0) < 0x2E80) u += 0.55;
    else u += 1;
  }
  return u;
}

// v가 min에서 step의 정수 배만큼 떨어져 있는가
function onStep(v, min, step) {
  const k = (v - min) / step;
  return Math.abs(k - Math.round(k)) < 1e-6 * Math.max(1, Math.abs(k));
}

// 눈금 값을 적는 데 필요한 소수 자릿수(0~4)
function decimalsFor(step, min) {
  for (let d = 0; d <= 4; d += 1) {
    const p = Math.pow(10, d);
    if (Math.abs(step * p - Math.round(step * p)) < 1e-6 && Math.abs(min * p - Math.round(min * p)) < 1e-6) return d;
  }
  return 4;
}

function numText(v) { return String(tidy(v)); }

// 한 단계가 맞았는가: 모든 손잡이가 범위 안이고 target에서 tolerance 안
function stageHit(controls, stage, values) {
  if (!isObj(stage) || !isObj(stage.target) || !isObj(stage.tolerance) || !isObj(values)) return false;
  for (const c of controls) {
    if (!isObj(c) || !isText(c.id)) return false;
    const v = own(values, c.id) ? values[c.id] : undefined;
    const t = stage.target[c.id];
    const tol = stage.tolerance[c.id];
    if (!isNum(v) || !isNum(t) || !isNum(tol) || tol <= 0) return false;
    if (isNum(c.min) && v < c.min - EPS) return false;
    if (isNum(c.max) && v > c.max + EPS) return false;
    if (Math.abs(v - t) > tol + EPS) return false;
  }
  return true;
}

/* ══════════════════════════════════════════════════════════════════════════════════════════════
 * 검증 (순수 함수)
 * ══════════════════════════════════════════════════════════════════════════════════════════════ */

export function validateConfig(config) {
  const errs = [];
  if (!isObj(config)) return ['optics: 퍼즐 설정이 객체가 아니다.'];
  if (config.type !== undefined && config.type !== TYPE) {
    errs.push("type: 'optics'여야 한다(지금 '" + String(config.type) + "').");
  }
  const mode = config.mode;
  const modeOk = MODES.indexOf(mode) >= 0;
  if (!modeOk) errs.push("mode: 'telescope' 또는 'prism'이어야 한다(지금 '" + String(mode) + "').");

  // ── controls ──
  const ctl = {};            // 유효한 손잡이 id → { min, max, step, start }
  const ctlIds = [];
  const controls = config.controls;
  if (!Array.isArray(controls)) {
    errs.push('controls: 손잡이 배열이 없다.');
  } else {
    if (outside(controls.length, CONTROL_MIN, CONTROL_MAX)) {
      errs.push('controls: 손잡이는 ' + CONTROL_MIN + '~' + CONTROL_MAX + '개여야 한다(지금 ' + controls.length + '개).');
    }
    const seen = new Set();
    const seenEffect = new Set();
    controls.forEach((c, i) => {
      const at = 'controls[' + i + ']';
      if (!isObj(c)) { errs.push(at + ': 손잡이가 객체가 아니다.'); return; }

      let idOk = false;
      if (!isText(c.id)) errs.push(at + '.id: 비어 있지 않은 문자열이어야 한다.');
      else if (hasSpace(c.id)) errs.push(at + ".id: 빈칸을 넣을 수 없다('" + c.id + "').");
      else if (seen.has(c.id)) errs.push(at + ".id: '" + c.id + "'가 다른 손잡이와 겹친다.");
      else { seen.add(c.id); idOk = true; }

      if (!isText(c.label)) errs.push(at + '.label: 손잡이 이름(문자열)이 없다.');
      else if (trimCount(c.label) > CONTROL_LABEL_MAX) {
        errs.push(at + '.label: ' + CONTROL_LABEL_MAX + '자 이하여야 한다(지금 ' + trimCount(c.label) + '자).');
      } else if (hasGloss(c.label)) errs.push(at + '.label: 풀이 마크업([[ ]])을 쓸 수 없다.');

      if (typeof c.unit !== 'string') errs.push(at + ".unit: 단위(문자열)가 없다(단위가 없으면 '').");
      else if (trimCount(c.unit) > UNIT_MAX) errs.push(at + '.unit: ' + UNIT_MAX + "자 이하여야 한다('" + c.unit + "').");

      let rangeOk = false;
      if (!isNum(c.min) || !isNum(c.max)) errs.push(at + ': min과 max는 유한한 수여야 한다.');
      else if (!(c.min < c.max)) errs.push(at + ': min < max 여야 한다(min ' + numText(c.min) + ', max ' + numText(c.max) + ').');
      else rangeOk = true;

      let stepOk = false;
      if (!isNum(c.step) || !(c.step > 0)) errs.push(at + '.step: 0보다 큰 수여야 한다.');
      else if (rangeOk) {
        const n = (c.max - c.min) / c.step;
        if (!onStep(c.max, c.min, c.step)) {
          errs.push(at + '.step: max − min이 step의 배수여야 한다(' + numText(c.max - c.min) + ' ÷ ' + numText(c.step) + ').');
        } else if (outside(n, STEPS_MIN, STEPS_MAX, EPS)) {
          errs.push(at + '.step: 눈금 수는 ' + STEPS_MIN + '~' + STEPS_MAX + '걸음이어야 한다(지금 ' + Math.round(n) + '걸음).');
        } else stepOk = true;
      }

      let startOk = false;
      if (!isNum(c.start)) errs.push(at + '.start: 시작 값(수)이 없다.');
      else if (rangeOk && outside(c.start, c.min, c.max, EPS)) {
        errs.push(at + '.start: ' + numText(c.min) + '~' + numText(c.max) + ' 범위여야 한다(지금 ' + numText(c.start) + ').');
      } else if (rangeOk && stepOk && !onStep(c.start, c.min, c.step)) {
        errs.push(at + '.start: 눈금(step ' + numText(c.step) + ') 위의 값이어야 한다(지금 ' + numText(c.start) + ').');
      } else startOk = rangeOk && stepOk;

      if (c.effect !== undefined) {
        const pool = modeOk ? EFFECTS[mode] : EFFECTS.telescope.concat(EFFECTS.prism);
        if (typeof c.effect !== 'string' || pool.indexOf(c.effect) < 0) {
          errs.push(at + '.effect: ' + pool.map((e) => "'" + e + "'").join(' | ') + ' 중 하나여야 한다(쓰지 않으려면 필드를 뺀다).');
        } else if (seenEffect.has(c.effect)) {
          errs.push(at + ".effect: '" + c.effect + "'를 두 손잡이가 함께 쓸 수 없다.");
        } else seenEffect.add(c.effect);
      }

      if (idOk && rangeOk && stepOk) {
        ctlIds.push(c.id);
        ctl[c.id] = { min: c.min, max: c.max, step: c.step, start: startOk ? c.start : null };
      }
    });
  }

  // ── stages ──
  const stageOk = {};        // 유효한 단계 id → { target, tolerance } (모든 손잡이 값이 온전할 때만)
  const stageIds = [];
  const stageOrder = [];     // 검증을 통과한 단계(차례대로)
  const stages = config.stages;
  if (!Array.isArray(stages)) {
    errs.push('stages: 단계 배열이 없다.');
  } else {
    if (outside(stages.length, STAGE_MIN, STAGE_MAX)) {
      errs.push('stages: 단계는 ' + STAGE_MIN + '~' + STAGE_MAX + '개여야 한다(지금 ' + stages.length + '개).');
    }
    const seen = new Set();
    stages.forEach((st, i) => {
      const at = 'stages[' + i + ']';
      if (!isObj(st)) { errs.push(at + ': 단계가 객체가 아니다.'); return; }

      let idOk = false;
      if (!isText(st.id)) errs.push(at + '.id: 비어 있지 않은 문자열이어야 한다.');
      else if (hasSpace(st.id)) errs.push(at + ".id: 빈칸을 넣을 수 없다('" + st.id + "').");
      else if (seen.has(st.id)) errs.push(at + ".id: '" + st.id + "'가 다른 단계와 겹친다.");
      else { seen.add(st.id); idOk = true; stageIds.push(st.id); }

      if (!isText(st.label)) errs.push(at + '.label: 단계 이름(문자열)이 없다.');
      else if (trimCount(st.label) > STAGE_LABEL_MAX) {
        errs.push(at + '.label: ' + STAGE_LABEL_MAX + '자 이하여야 한다(지금 ' + trimCount(st.label) + '자).');
      } else if (hasGloss(st.label)) errs.push(at + '.label: 풀이 마크업([[ ]])을 쓸 수 없다.');

      // tolerance
      let whole = true;
      const tol = st.tolerance;
      if (!isObj(tol)) { errs.push(at + '.tolerance: 손잡이 id → 허용 오차 객체가 없다.'); whole = false; }
      else {
        Object.keys(tol).forEach((k) => {
          if (Array.isArray(controls) && !controls.some((c) => isObj(c) && c.id === k)) {
            errs.push(at + ".tolerance: 모르는 손잡이 '" + k + "'.");
          }
        });
        ctlIds.forEach((id) => {
          const c = ctl[id];
          if (!own(tol, id) || !isNum(tol[id])) { errs.push(at + '.tolerance.' + id + ': 허용 오차(수)가 없다.'); whole = false; return; }
          if (!(tol[id] > 0)) { errs.push(at + '.tolerance.' + id + ': 0보다 커야 한다.'); whole = false; return; }
          if (tol[id] < c.step / 2 - EPS) {
            errs.push(at + '.tolerance.' + id + ': step의 절반(' + numText(c.step / 2) + ') 이상이어야 한다(지금 ' + numText(tol[id]) + ').');
            whole = false;
          } else if (tol[id] > (c.max - c.min) / TOL_SPAN + EPS) {
            errs.push(at + '.tolerance.' + id + ': 손잡이 폭의 1/' + TOL_SPAN + '(' + numText((c.max - c.min) / TOL_SPAN) + ') 이하여야 한다(지금 ' + numText(tol[id]) + ').');
            whole = false;
          }
        });
      }

      // target
      const tgt = st.target;
      if (!isObj(tgt)) { errs.push(at + '.target: 손잡이 id → 정답 값 객체가 없다.'); whole = false; }
      else {
        Object.keys(tgt).forEach((k) => {
          if (Array.isArray(controls) && !controls.some((c) => isObj(c) && c.id === k)) {
            errs.push(at + ".target: 모르는 손잡이 '" + k + "'.");
          }
        });
        ctlIds.forEach((id) => {
          const c = ctl[id];
          if (!own(tgt, id) || !isNum(tgt[id])) { errs.push(at + '.target.' + id + ': 정답 값(수)이 없다.'); whole = false; return; }
          if (!onStep(tgt[id], c.min, c.step)) {
            errs.push(at + '.target.' + id + ': 눈금(step ' + numText(c.step) + ') 위의 값이어야 한다(지금 ' + numText(tgt[id]) + ').');
            whole = false;
          }
          const t = isObj(tol) && isNum(tol[id]) && tol[id] > 0 ? tol[id] : 0;
          if (outside(tgt[id], c.min + t, c.max - t, EPS)) {
            errs.push(at + '.target.' + id + ': min+tolerance ~ max−tolerance(' + numText(c.min + t) + '~' + numText(c.max - t) +
              ') 안이어야 한다(지금 ' + numText(tgt[id]) + ').');
            whole = false;
          }
        });
      }

      // reveal
      const rv = st.reveal;
      if (!isObj(rv)) errs.push(at + '.reveal: 드러날 것(객체)이 없다.');
      else {
        if (rv.kind === 'scene') {
          if (mode === 'prism') errs.push(at + ".reveal.kind: prism 모드에서는 'text'여야 한다(먹 아래의 글을 읽는 화면이다).");
          if (!isText(rv.asset)) errs.push(at + '.reveal.asset: 에셋 ID(문자열)가 없다.');
          else if (!/^(bg|cg|char|obj|doc)_[A-Za-z0-9_]+$/.test(rv.asset)) {
            errs.push(at + ".reveal.asset: 에셋 ID는 bg_/cg_/char_/obj_/doc_ 로 시작해야 한다('" + rv.asset + "').");
          }
          if (rv.aim !== undefined && !isAim(rv.aim)) {
            errs.push(at + '.reveal.aim: [x, y] — 시야 그림 안의 자리(0.05~0.95)여야 한다(쓰지 않으려면 필드를 뺀다).');
          }
        } else if (rv.kind === 'text') {
          if (rv.aim !== undefined) errs.push(at + ".reveal.aim: kind 'scene'에서만 쓴다.");
          if (!Array.isArray(rv.lines)) errs.push(at + '.reveal.lines: 글 배열이 없다.');
          else {
            if (outside(rv.lines.length, 1, REVEAL_LINES_MAX)) {
              errs.push(at + '.reveal.lines: 1~' + REVEAL_LINES_MAX + '줄이어야 한다(지금 ' + rv.lines.length + '줄).');
            }
            rv.lines.forEach((ln, j) => {
              const lat = at + '.reveal.lines[' + j + ']';
              if (!isText(ln)) { errs.push(lat + ': 비어 있지 않은 문자열이어야 한다.'); return; }
              if (hasBreak(ln)) errs.push(lat + ': 줄바꿈이나 탭을 넣을 수 없다.');
              if (hasGloss(ln)) errs.push(lat + ': 풀이 마크업([[ ]])을 쓸 수 없다.');
              if (textUnits(ln.trim()) > REVEAL_LINE_UNITS + EPS) {
                errs.push(lat + ': 너무 길다(전각 ' + REVEAL_LINE_UNITS + '자 폭 이하, 지금 ' + numText(Math.round(textUnits(ln.trim()) * 10) / 10) + ').');
              }
            });
          }
        } else {
          errs.push(at + ".reveal.kind: 'scene' 또는 'text'여야 한다(지금 '" + String(rv.kind) + "').");
        }
        if (rv.caption !== undefined) {
          if (!isText(rv.caption)) errs.push(at + '.reveal.caption: 비어 있지 않은 문자열이어야 한다(쓰지 않으려면 필드를 뺀다).');
          else if (charCount(rv.caption) > CAPTION_MAX) errs.push(at + '.reveal.caption: ' + CAPTION_MAX + '자 이하여야 한다.');
          else if (hasGloss(rv.caption)) errs.push(at + '.reveal.caption: 풀이 마크업([[ ]])을 쓸 수 없다.');
        }
      }

      if (idOk && whole && ctlIds.length > 0) {
        stageOk[st.id] = { target: tgt, tolerance: tol };
        stageOrder.push({ id: st.id, at, target: tgt, tolerance: tol });
      }
    });
  }

  // ── 시작 상태와 단계 사이의 거리 ──
  if (Array.isArray(stages) && isObj(stages[0]) && own(stageOk, stages[0].id)) {
    const first = stageOk[stages[0].id];
    const withStart = ctlIds.filter((id) => ctl[id].start !== null);
    if (withStart.length === ctlIds.length && ctlIds.length > 0) {
      const far = ctlIds.some((id) => Math.abs(ctl[id].start - first.target[id]) >= START_FACTOR * first.tolerance[id] - EPS);
      if (!far) {
        errs.push('controls.start: 첫 단계에서 적어도 한 손잡이는 target에서 tolerance의 ' + START_FACTOR + '배 이상 떨어져 시작해야 한다.');
      }
    }
  }
  for (let i = 1; i < stageOrder.length; i += 1) {
    const a = stageOrder[i - 1];
    const b = stageOrder[i];
    const apart = ctlIds.some((id) => Math.abs(a.target[id] - b.target[id]) > a.tolerance[id] + b.tolerance[id] + EPS);
    if (!apart) {
      errs.push(b.at + '.target: 앞 단계의 정답과 겹친다(손잡이를 그대로 두어도 풀려 버린다). 한 손잡이는 두 tolerance의 합보다 멀어야 한다.');
    }
  }

  // ── reference ──
  const ref = config.reference;
  if (!Array.isArray(ref)) {
    errs.push('reference: 참고 카드 배열이 없다.');
  } else {
    if (outside(ref.length, CARD_MIN, CARD_MAX)) {
      errs.push('reference: 카드는 ' + CARD_MIN + '~' + CARD_MAX + '장이어야 한다(지금 ' + ref.length + '장).');
    }
    ref.forEach((card, i) => {
      const at = 'reference[' + i + ']';
      if (!isObj(card)) { errs.push(at + ': 카드가 객체가 아니다.'); return; }
      if (!isText(card.title)) errs.push(at + '.title: 카드 제목(문자열)이 없다.');
      else if (trimCount(card.title) > CARD_TITLE_MAX) {
        errs.push(at + '.title: ' + CARD_TITLE_MAX + '자 이하여야 한다(지금 ' + trimCount(card.title) + '자).');
      } else if (hasGloss(card.title)) errs.push(at + '.title: 풀이 마크업([[ ]])을 쓸 수 없다.');
      if (!Array.isArray(card.lines)) { errs.push(at + '.lines: 줄 배열이 없다.'); return; }
      if (outside(card.lines.length, 1, CARD_LINES_MAX)) {
        errs.push(at + '.lines: 1~' + CARD_LINES_MAX + '줄이어야 한다(지금 ' + card.lines.length + '줄).');
      }
      let rows = 0;
      card.lines.forEach((ln, j) => {
        const lat = at + '.lines[' + j + ']';
        if (!isText(ln)) { errs.push(lat + ': 비어 있지 않은 문자열이어야 한다.'); return; }
        if (hasBreak(ln)) errs.push(lat + ': 줄바꿈이나 탭을 넣을 수 없다(줄을 나눈다).');
        if (hasGloss(ln)) errs.push(lat + ': 풀이 마크업([[ ]])을 쓸 수 없다.');
        if (trimCount(ln) > CARD_LINE_MAX) errs.push(lat + ': ' + CARD_LINE_MAX + '자 이하여야 한다(지금 ' + trimCount(ln) + '자).');
        rows += Math.max(1, Math.ceil(textUnits(ln.trim()) / CARD_ROW_UNITS - EPS));
      });
      if (rows > CARD_ROWS_MAX) {
        errs.push(at + '.lines: 가장 작은 화면에서 ' + CARD_ROWS_MAX + '줄을 넘는다(어림 ' + rows + '줄). 카드를 나눈다.');
      }
    });
  }

  // ── solution ──
  const sol = config.solution;
  if (!isObj(sol)) {
    errs.push('solution: 단계 id → 손잡이 값 객체가 없다.');
  } else {
    Object.keys(sol).forEach((k) => {
      if (stageIds.indexOf(k) < 0) errs.push("solution: 모르는 단계 '" + k + "'.");
    });
    stageIds.forEach((sid) => {
      const at = 'solution.' + sid;
      const a = sol[sid];
      if (!isObj(a)) { errs.push(at + ': 이 단계의 손잡이 값 객체가 없다.'); return; }
      Object.keys(a).forEach((k) => {
        if (Array.isArray(controls) && !controls.some((c) => isObj(c) && c.id === k)) errs.push(at + ": 모르는 손잡이 '" + k + "'.");
      });
      ctlIds.forEach((id) => {
        const c = ctl[id];
        if (!own(a, id) || !isNum(a[id])) { errs.push(at + '.' + id + ': 값(수)이 없다.'); return; }
        if (outside(a[id], c.min, c.max, EPS)) {
          errs.push(at + '.' + id + ': ' + numText(c.min) + '~' + numText(c.max) + ' 범위여야 한다(지금 ' + numText(a[id]) + ').');
        } else if (!onStep(a[id], c.min, c.step)) {
          errs.push(at + '.' + id + ': 눈금(step ' + numText(c.step) + ') 위의 값이어야 한다(지금 ' + numText(a[id]) + ').');
        }
        if (own(stageOk, sid)) {
          const s = stageOk[sid];
          if (Math.abs(a[id] - s.target[id]) > s.tolerance[id] + EPS) {
            errs.push(at + '.' + id + ': target ' + numText(s.target[id]) + ' ± ' + numText(s.tolerance[id]) + ' 안이어야 한다(지금 ' + numText(a[id]) + ').');
          }
        }
      });
    });
  }

  if (errs.length === 0 && !checkSolution(config)) {
    errs.push('solution: checkSolution()이 받아들이지 않는다(단계마다 모든 손잡이가 tolerance 안이어야 한다).');
  }
  return errs;
}

export function checkSolution(config, attempt = config ? config.solution : undefined) {
  if (!isObj(config) || !isObj(attempt)) return false;
  const controls = Array.isArray(config.controls) ? config.controls : null;
  const stages = Array.isArray(config.stages) ? config.stages : null;
  if (!controls || !stages || controls.length === 0 || stages.length === 0) return false;
  for (const st of stages) {
    if (!isObj(st) || !isText(st.id)) return false;
    const a = own(attempt, st.id) ? attempt[st.id] : undefined;
    if (!stageHit(controls, st, a)) return false;
  }
  return true;
}

/* ══════════════════════════════════════════════════════════════════════════════════════════════
 * 위젯
 * ══════════════════════════════════════════════════════════════════════════════════════════════ */

const SVG_NS = 'http://www.w3.org/2000/svg';
const BAND_BASE = 100;       // 빛띠 요소의 기준 높이(px). scaleY로 늘이고 줄인다
const RED_PART = 0.44;       // 빛띠에서 붉은 끝이 차지하는 비율
const TAU_FAST = 55;         // 손잡이를 따라가는 상의 시정수(ms)
const TAU_GLIDE = 230;       // 다음 줄로 빛띠가 옮겨 갈 때
const NUDGE_MS = 10000;
const NEAR_TOP = 0.84;       // ctx.near 의 상한: 셸의 마지막 문턱(0.85) 바로 아래
const SHOWN_EPS = { f: 4e-4, s: 4e-4, r: 4e-4, y: 0.05, hh: 0.05, tr: 0.02 };

function f1(v) { return String(Math.round(v * 10) / 10); }
function f2(v) { return String(Math.round(v * 100) / 100); }
function plain(s) { return String(s == null ? '' : s).replace(/\[\[([^\]|]*)(?:\|[^\]]*)?\]\]/g, '$1').replace(/\s+/g, ' ').trim(); }

function modelControls(config, mode) {
  const raw = (Array.isArray(config.controls) ? config.controls : [])
    .filter((c) => isObj(c) && isText(c.id) && isNum(c.min) && isNum(c.max) && c.max > c.min)
    .slice(0, CONTROL_MAX);
  const list = raw.map((c, i) => {
    const step = isNum(c.step) && c.step > 0 ? c.step : (c.max - c.min) / 100;
    const n = Math.max(1, Math.round((c.max - c.min) / step));
    const start = isNum(c.start) ? c.start : c.min;
    return {
      i, id: c.id, label: plain(c.label), unit: typeof c.unit === 'string' ? c.unit.trim() : '',
      min: c.min, max: c.max, step, n, dec: decimalsFor(step, c.min),
      k: clamp(Math.round((start - c.min) / step), 0, n),      // 지금 눈금 번호(0..n)
      effect: null,
      rail: null, thumb: null, ticks: null, readNum: null, minus: null, plus: null,
      railW: -1, railH: -1, thumbW: 48, travel: 1,
    };
  });
  const pool = EFFECTS[mode].slice();
  list.forEach((m, i) => {
    const want = raw[i].effect;
    const at = pool.indexOf(want);
    if (at >= 0) { m.effect = want; pool.splice(at, 1); }
  });
  list.forEach((m) => { if (!m.effect) m.effect = pool.length ? pool.shift() : 'none'; });
  return list;
}

function modelStages(config, controls, mode) {
  return (Array.isArray(config.stages) ? config.stages : [])
    .filter((st) => isObj(st) && isObj(st.target))
    .slice(0, STAGE_MAX)
    .map((st, i) => {
      const target = {};
      const tolerance = {};
      controls.forEach((c) => {
        target[c.id] = isNum(st.target[c.id]) ? st.target[c.id] : c.min;
        const t = isObj(st.tolerance) ? st.tolerance[c.id] : undefined;
        tolerance[c.id] = isNum(t) && t > 0 ? t : c.step;
      });
      const rv = isObj(st.reveal) ? st.reveal : {};
      const label = plain(st.label) || String(i + 1);
      let lines = Array.isArray(rv.lines) ? rv.lines.filter(isText).slice(0, REVEAL_LINES_MAX).map(plain) : [];
      const scene = rv.kind === 'scene' && isText(rv.asset) && mode === 'telescope';
      if (!scene && lines.length === 0) lines = [label];
      return {
        i, id: String(st.id), label, target, tolerance,
        kind: scene ? 'scene' : 'text', asset: scene ? rv.asset : '', lines,
        aim: scene && isAim(rv.aim) ? [rv.aim[0], rv.aim[1]] : null,
        caption: isText(rv.caption) ? plain(rv.caption) : '',
      };
    });
}

function modelCards(config) {
  return (Array.isArray(config.reference) ? config.reference : [])
    .filter((c) => isObj(c) && Array.isArray(c.lines))
    .slice(0, CARD_MAX)
    .map((c) => ({ title: plain(c.title), lines: c.lines.filter(isText).map(plain) }));
}

// 붓으로 한 번 그은 먹칠의 윤곽: 위아래가 고르지 않고 끝이 마른다
function inkClip(seed) {
  let a = ((seed + 3) * 7919) % 2147483647;
  const rnd = () => { a = (a * 48271) % 2147483647; return a / 2147483647; };
  const pts = [];
  for (let x = 0; x <= 100; x += 10) pts.push(f1(x === 0 ? 1.2 : (x === 100 ? 99 : x)) + '% ' + f1(rnd() * 9) + '%');
  pts.push('100% ' + f1(24 + rnd() * 10) + '%', '98.6% ' + f1(46 + rnd() * 10) + '%', '100% ' + f1(70 + rnd() * 10) + '%');
  for (let x = 100; x >= 0; x -= 10) pts.push(f1(x === 0 ? 0.8 : (x === 100 ? 99.2 : x)) + '% ' + f1(100 - rnd() * 9) + '%');
  pts.push('0% ' + f1(66 + rnd() * 10) + '%', '1.4% ' + f1(44 + rnd() * 10) + '%', '0% ' + f1(22 + rnd() * 10) + '%');
  return 'polygon(' + pts.join(',') + ')';
}

export function mount(ctx) {
  const stage = ctx.stage;
  const pad = ctx.pad;
  const doc = pad.ownerDocument;
  const win = doc.defaultView;
  const config = isObj(ctx.config) ? ctx.config : {};
  const mode = config.mode === 'prism' ? 'prism' : 'telescope';
  const controls = modelControls(config, mode);
  const stages = modelStages(config, controls, mode);
  const cards = modelCards(config);

  /* ── 상태 ── */
  let dead = false;
  let phase = stages.length > 0 && controls.length > 0 ? 'tune' : 'idle';   // 'tune' | 'hold' | 'swap' | 'done' | 'idle'
  let finished = false;      // ctx.solved()를 불렀다
  let fast = false;          // debugSolve: 연출을 줄인다
  let si = 0;                // 지금 단계
  let cardIndex = -1;        // 펼친 참고 카드(-1이면 접혀 있다)
  let lastCard = 0;
  let drag = null;
  let holdTimer = 0;
  let holdBtn = null;
  let lockTimer = 0;
  let lockAt = 0;
  let lastCueAt = -1e9;
  let lastTickAt = -1e9;
  let raf = 0;
  let lastFrame = 0;
  let layoutRaf = 0;
  let tau = TAU_FAST;
  let nudged = false;
  let nudgeTimer = 0;
  let ghostTimer = 0;
  let blurShown = -1;
  let nearLive = false;      // 이 단계에서 손잡이를 만졌다(가까움을 셸에 알린다)
  let nearShown = 0;
  // 겨눌 자리: 그림을 옮겨 그 자리를 십자선 가운데에 두고, 시야 원이 그림 밖으로 나가지 않을 만큼만 당겨 본다
  let aimMove = '';
  let aimZoom = '';
  function setAim(aim) {
    if (!aim) {
      aimMove = ''; aimZoom = '';
      imgMain.style.transformOrigin = ''; imgGhost.style.transformOrigin = '';
      return;
    }
    const [ax, ay] = aim;
    const IMG = 1.14;   // .pz-optics-img 은 시야의 114%
    const near = Math.min(ax, 1 - ax, ay, 1 - ay);
    const k = Math.max(1, 0.52 / (IMG * near));
    aimMove = ' translate(' + f2((0.5 - ax) * 100) + '%,' + f2((0.5 - ay) * 100) + '%)';
    aimZoom = k > 1.001 ? ' scale(' + k.toFixed(3) + ')' : '';
    const origin = f2(ax * 100) + '% ' + f2(ay * 100) + '%';
    imgMain.style.transformOrigin = origin; imgGhost.style.transformOrigin = origin;
  }
  const geo = { d: 0, pw: 0, ph: 0 };
  const shown = {};
  const want = {};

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
  const now = () => (win.performance && typeof win.performance.now === 'function' ? win.performance.now() : Date.now());

  let motionQuery = null;
  try { motionQuery = win.matchMedia ? win.matchMedia('(prefers-reduced-motion: reduce)') : null; } catch (e) { motionQuery = null; }
  const calm = () => !!ctx.reducedMotion || !!(motionQuery && motionQuery.matches);

  const sfx = (name) => { try { if (ctx.audio && typeof ctx.audio.sfx === 'function') ctx.audio.sfx(name); } catch (e) { /* 소리는 없어도 된다 */ } };
  const hap = (kind) => { try { if (ctx.haptics && typeof ctx.haptics[kind] === 'function') ctx.haptics[kind](); } catch (e) { /* 진동은 없어도 된다 */ } };
  const say = (text) => { if (text && typeof ctx.say === 'function') ctx.say(text); };
  const guide = (text) => { try { if (typeof ctx.guide === 'function') ctx.guide(text); } catch (e) { /* 셸의 몫 */ } };

  /* ── DOM 도우미 ── */
  function h(tag, cls, text) {
    const el = doc.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  }
  function sv(tag, attrs) {
    const el = doc.createElementNS(SVG_NS, tag);
    if (attrs) Object.keys(attrs).forEach((k) => el.setAttribute(k, String(attrs[k])));
    return el;
  }
  const valueOf = (c) => tidy(c.min + c.k * c.step);
  const valueText = (c) => valueOf(c).toFixed(c.dec);
  function currentValues() {
    const v = {};
    controls.forEach((c) => { v[c.id] = valueOf(c); });
    return v;
  }
  // 효과별 오차(손잡이 폭에 대한 비율, 부호 있음). tolerance의 절반까지는 0으로 친다.
  function effErr(effect) {
    const st = stages[si];
    for (let i = 0; i < controls.length; i += 1) {
      const c = controls[i];
      if (c.effect !== effect) continue;
      const span = c.max - c.min;
      const e = (valueOf(c) - st.target[c.id]) / span;
      const dead0 = 0.5 * st.tolerance[c.id] / span;
      return e < 0 ? -Math.max(0, -e - dead0) : Math.max(0, e - dead0);
    }
    return 0;
  }

  /* ══════════════ stage: 보기만 하는 화면 ══════════════ */
  const stageRoot = h('div', 'pz-optics-stage pz-optics-m-' + mode);
  const padRoot = h('div', 'pz-optics-pad pz-optics-m-' + mode);
  if (calm()) { stageRoot.classList.add('pz-optics-calm'); padRoot.classList.add('pz-optics-calm'); }

  // ── 천리경: 둥근 접안 시야 ──
  let scope = null;
  let swapEl = null;
  let view = null;
  let imgMain = null;
  let imgGhost = null;
  let lockEl = null;
  let arcR = null;
  let arcL = null;

  function buildTelescope() {
    scope = h('div', 'pz-optics-scope');
    const field = h('div', 'pz-optics-field');
    swapEl = h('div', 'pz-optics-swap');
    view = h('div', 'pz-optics-view');
    imgGhost = h('div', 'pz-optics-img is-ghost');
    imgMain = h('div', 'pz-optics-img is-main');
    view.append(imgGhost, imgMain);
    swapEl.append(view);

    const ret = sv('svg', { class: 'pz-optics-reticle', viewBox: '0 0 200 200', 'aria-hidden': 'true' });
    let marks = '';
    for (let v = 16; v <= 184; v += 12) {
      if (Math.abs(v - 100) < 14) continue;
      marks += 'M' + v + ' 98.2V101.8M98.2 ' + v + 'H101.8';
    }
    ret.append(
      sv('path', { class: 'pz-optics-reticle-line', d: 'M100 4V88M100 112V196M4 100H88M112 100H196' }),
      sv('path', { class: 'pz-optics-reticle-mark', d: marks }),
      sv('circle', { class: 'pz-optics-reticle-ring', cx: 100, cy: 100, r: 12 })
    );
    field.append(swapEl, h('div', 'pz-optics-vig'), ret);

    const bezel = sv('svg', { class: 'pz-optics-bezel', viewBox: '0 0 200 200', 'aria-hidden': 'true' });
    let minor = '';
    let major = '';
    for (let i = 0; i < 60; i += 1) {
      const a = (i * 6 - 90) * Math.PI / 180;
      const big = i % 5 === 0;
      const r1 = big ? 93.6 : 95.4;
      const seg = 'M' + f2(100 + r1 * Math.cos(a)) + ' ' + f2(100 + r1 * Math.sin(a)) + 'L' + f2(100 + 98 * Math.cos(a)) + ' ' + f2(100 + 98 * Math.sin(a));
      if (big) major += seg; else minor += seg;
    }
    bezel.append(
      sv('circle', { class: 'pz-optics-bezel-band', cx: 100, cy: 100, r: 95.7 }),
      sv('circle', { class: 'pz-optics-bezel-out', cx: 100, cy: 100, r: 99.2 }),
      sv('path', { class: 'pz-optics-bezel-minor', d: minor }),
      sv('path', { class: 'pz-optics-bezel-major', d: major }),
      sv('circle', { class: 'pz-optics-bezel-in', cx: 100, cy: 100, r: 92.4 })
    );

    lockEl = h('div', 'pz-optics-lock');
    const halfR = h('div', 'pz-optics-lock-half is-r');
    const halfL = h('div', 'pz-optics-lock-half is-l');
    arcR = h('div', 'pz-optics-lock-arc');
    arcL = h('div', 'pz-optics-lock-arc');
    halfR.append(arcR);
    halfL.append(arcL);
    lockEl.append(halfR, halfL);
    scope.append(field, bezel, lockEl, h('div', 'pz-optics-flash'));
    stageRoot.append(scope);
  }

  function makePlate(st, blank) {
    const plate = h('div', 'pz-optics-plate' + (blank ? ' is-blank' : ''));
    plate.append(h('div', 'pz-optics-plate-ring'));
    if (!blank) {
      const box = h('div', 'pz-optics-plate-lines');
      st.lines.forEach((ln, j) => box.append(h('p', 'pz-optics-plate-line' + (j === 0 ? ' is-first' : ''), ln)));
      plate.append(box);
    }
    return plate;
  }

  function fillView(st) {
    imgMain.textContent = '';
    imgGhost.textContent = '';
    setAim(st.kind === 'scene' ? st.aim : null);
    if (st.kind === 'scene') {
      let markup = '';
      try { markup = ctx.art && typeof ctx.art.svg === 'function' ? String(ctx.art.svg(st.asset, { label: false }) || '') : ''; } catch (e) { markup = ''; }
      if (markup.indexOf('<svg') >= 0) {
        imgMain.innerHTML = markup;
        const el = imgMain.querySelector('svg');
        if (el) {
          el.setAttribute('width', '100%');
          el.setAttribute('height', '100%');
          el.setAttribute('preserveAspectRatio', 'xMidYMid slice');
          el.setAttribute('aria-hidden', 'true');
          el.style.display = 'block';
        }
        imgGhost.innerHTML = imgMain.innerHTML;
        return;
      }
      imgMain.append(makePlate(st, true));
      imgGhost.append(makePlate(st, true));
      return;
    }
    imgMain.append(makePlate(st, false));
    imgGhost.append(makePlate(st, false));
  }

  // 둥근 판 안의 글을 시야에 맞춘다
  function fitPlates() {
    if (!scope || !geo.d) return;
    [imgMain, imgGhost].forEach((img) => {
      const plate = img.querySelector('.pz-optics-plate');
      const box = img.querySelector('.pz-optics-plate-lines');
      if (!plate || !box) return;
      const maxH = geo.d * 0.6;
      let k = 1;
      plate.style.setProperty('--pz-optics-fit', '1');
      while (k > 0.56 && (box.offsetHeight > maxH || box.scrollWidth > box.clientWidth + 1)) {
        k -= 0.06;
        plate.style.setProperty('--pz-optics-fit', k.toFixed(2));
      }
    });
  }

  // ── 프리즘: 먹칠한 사초 한 장 ──
  let page = null;
  let band = null;
  let winEl = null;
  let winIn = null;
  let winPage = null;
  let liveFace = null;
  let liveText = null;
  const bars = [];

  function makeFace(st) {
    const face = h('div', 'pz-optics-face');
    const box = h('div', 'pz-optics-face-lines');
    st.lines.forEach((ln, j) => box.append(h('p', 'pz-optics-face-line' + (j === 0 ? ' is-first' : ''), ln)));
    face.append(box);
    return face;
  }
  function setClip(el, clip) {
    el.style.clipPath = clip;
    el.style.webkitClipPath = clip;
  }

  function buildPrism() {
    page = h('div', 'pz-optics-page');
    band = h('div', 'pz-optics-band');
    page.append(h('div', 'pz-optics-page-rule'), band);
    stages.forEach((st, i) => {
      const el = h('div', 'pz-optics-bar');
      const clip = inkClip(i);
      const ink = h('div', 'pz-optics-ink');
      const face = makeFace(st);
      setClip(ink, clip);
      setClip(face, clip);
      const edges = ['t', 'r', 'b', 'l'].map((k) => h('i', 'pz-optics-edge is-' + k));
      el.append(ink, face, h('i', 'pz-optics-frame'));
      edges.forEach((e) => el.append(e));
      page.append(el);
      bars.push({ el, face, edges, clip, x: 0, w: 0, top: 0, h: 1, cy: 0 });
    });
    winEl = h('div', 'pz-optics-win');
    winIn = h('div', 'pz-optics-win-in');
    winPage = h('div', 'pz-optics-win-page');
    winIn.append(winPage);
    winEl.append(winIn);
    page.append(winEl, h('i', 'pz-optics-stamp'));
    stageRoot.append(page);
  }

  // 빛띠의 붉은 창 안에서만 보이는, 지금 줄의 글
  function setLive() {
    winPage.textContent = '';
    liveFace = makeFace(stages[si]);
    liveFace.classList.add('is-live');
    liveText = liveFace.querySelector('.pz-optics-face-lines');
    setClip(liveFace, bars[si].clip);
    winPage.append(liveFace);
    placeLive();
    bars.forEach((b, i) => b.el.classList.toggle('is-cur', i === si && phase !== 'done'));
  }
  function placeLive() {
    if (!liveFace || !bars[si]) return;
    const b = bars[si];
    liveFace.style.left = b.x + 'px';
    liveFace.style.top = b.top + 'px';
    liveFace.style.width = b.w + 'px';
    liveFace.style.height = b.h + 'px';
    fitFace(liveFace);
  }
  function fitFace(face) {
    const box = face.querySelector('.pz-optics-face-lines');
    if (!box) return;
    Array.prototype.forEach.call(box.children, (p) => {
      p.style.fontSize = '';
      const room = p.clientWidth;
      const need = p.scrollWidth;
      if (!room) return;
      if (need > room + 0.5) {
        const base = parseFloat(win.getComputedStyle(p).fontSize) || 12;
        p.style.fontSize = f2(Math.max(8.5, base * (room / need) * 0.985)) + 'px';
      }
    });
  }

  function layoutPrism() {
    const pw = page.clientWidth;
    const ph = page.clientHeight;
    if (!pw || !ph) return;
    geo.pw = pw;
    geo.ph = ph;
    const n = bars.length;
    const total = stages.reduce((a, st) => a + st.lines.length, 0);
    const padV = clamp(Math.round(ph * 0.05), 8, 20);
    const gapMin = clamp(Math.round(ph * 0.055), 8, 22);
    const inner = 5;
    const lh = clamp((ph - padV * 2 - gapMin * (n - 1) - inner * 2 * n) / total, 13, 30);
    const hs = stages.map((st) => Math.round(st.lines.length * lh + inner * 2));
    const sum = hs.reduce((a, b) => a + b, 0);
    const spare = Math.max(0, ph - padV * 2 - sum - gapMin * (n - 1));
    const gap = n > 1 ? Math.min(40, gapMin + spare / (n + 1)) : 0;
    const x = clamp(Math.round(pw * 0.045), 10, 18);
    let y = Math.max(padV, (ph - sum - gap * (n - 1)) / 2);
    bars.forEach((b, i) => {
      b.x = x;
      b.w = pw - x * 2;
      b.top = Math.round(y);
      b.h = hs[i];
      b.cy = b.top + b.h / 2;
      b.el.style.left = b.x + 'px';
      b.el.style.top = b.top + 'px';
      b.el.style.width = b.w + 'px';
      b.el.style.height = b.h + 'px';
      y += hs[i] + gap;
    });
    page.style.setProperty('--pz-optics-lh', f1(lh) + 'px');
    page.style.setProperty('--pz-optics-face', f1(clamp(lh / 1.42, 9.5, 20)) + 'px');
    winPage.style.width = pw + 'px';
    winPage.style.height = ph + 'px';
    bars.forEach((b) => fitFace(b.face));
    placeLive();
  }

  // ── 참고 카드: 접으면 모서리의 서표(書標), 펴면 stage 가득 ──
  const slip = h('div', 'pz-optics-slip');
  const slipText = h('span', 'pz-optics-slip-text');
  slip.append(h('i', 'pz-optics-slip-mark'), slipText);
  const cardEl = h('div', 'pz-optics-card');
  const cardTitle = h('span', 'pz-optics-card-title');
  const cardPage = h('span', 'pz-optics-card-page');
  const cardLines = h('div', 'pz-optics-card-lines');
  const cardHead = h('div', 'pz-optics-card-head');
  cardHead.append(h('i', 'pz-optics-card-mark'), cardTitle, cardPage);
  cardEl.append(cardHead, cardLines);

  function fitCard() {
    if (cardIndex < 0) return;
    let size = 15.5;
    cardLines.style.fontSize = size + 'px';
    while (size > 9.5 && cardLines.scrollHeight > cardLines.clientHeight + 1) {
      size -= 0.5;
      cardLines.style.fontSize = size + 'px';
    }
  }
  function paintCard() {
    const open = cardIndex >= 0 && cards.length > 0;
    if (open) {
      const card = cards[cardIndex];
      lastCard = cardIndex;
      cardTitle.textContent = card.title;
      cardPage.textContent = (cardIndex + 1) + '/' + cards.length;
      cardLines.textContent = '';
      card.lines.forEach((ln) => cardLines.append(h('p', 'pz-optics-card-line', ln)));
    }
    cardEl.classList.toggle('is-open', open);
    stageRoot.classList.toggle('is-reading', open);
    if (cards.length > 0) slipText.textContent = cards[clamp(lastCard, 0, cards.length - 1)].title.replace(/\s*[·:]\s*/g, ' ');
    if (refBtn) {
      refBtn.classList.toggle('is-open', open);
      refCount.textContent = open ? (cardIndex + 1) + '/' + cards.length : cards.length + '장';
      refSub.textContent = !open ? '펴 보기' : (cardIndex + 1 < cards.length ? '다음 장' : '접기');
      refBtn.setAttribute('aria-label', open ? '참고 ' + (cardIndex + 1) + '/' + cards.length : '참고 펴 보기');
    }
    if (open) fitCard();
  }
  function cycleCard() {
    if (dead || cards.length === 0) return;
    cardIndex = cardIndex + 1 >= cards.length ? -1 : cardIndex + 1;
    cardEl.classList.remove('is-ghost');
    unlater(ghostTimer);
    ghostTimer = 0;
    sfx('paper');
    hap('light');
    paintCard();
  }
  function closeCard() {
    if (cardIndex < 0) return;
    cardIndex = -1;
    paintCard();
  }
  // 손잡이를 만지는 동안에는 펼친 카드가 비켜서 시야를 가리지 않는다
  function ghost(active) {
    unlater(ghostTimer);
    ghostTimer = 0;
    if (active) { if (cardIndex >= 0) cardEl.classList.add('is-ghost'); return; }
    ghostTimer = later(() => { ghostTimer = 0; cardEl.classList.remove('is-ghost'); }, 1300);
  }

  /* ══════════════ pad: 황동 손잡이 ══════════════ */
  let refBtn = null;
  let refCount = null;
  let refSub = null;
  const dots = [];
  const progLabel = h('span', 'pz-optics-prog-label');

  function tickCue() {
    const t = now();
    if (t - lastTickAt < 38) return;
    lastTickAt = t;
    sfx('tick');
    hap('tick');
  }
  function paintControl(c) {
    const x = (c.k / c.n) * c.travel;
    c.thumb.style.transform = 'translate3d(' + f2(x) + 'px,0,0)';
    const text = valueText(c);
    if (c.readNum.textContent !== text) c.readNum.textContent = text;
    c.rail.setAttribute('aria-valuenow', text);
    c.rail.setAttribute('aria-valuetext', text + c.unit);
    c.minus.classList.toggle('is-end', c.k <= 0);
    c.plus.classList.toggle('is-end', c.k >= c.n);
  }
  function setK(c, k, cue) {
    const next = clamp(Math.round(k), 0, c.n);
    if (next === c.k) return false;
    c.k = next;
    paintControl(c);
    if (cue) tickCue();
    tau = TAU_FAST;
    nearLive = true;
    computeWant();
    evaluate();
    kick();
    return true;
  }
  // 손잡이들이 맞는 자리에 얼마나 가까운가(0~1, 손잡이마다 고르게 친다). 다 맞은 순간의 소리는 이 모듈의 '물림'이 내므로
  // 여기서는 셸의 마지막 문턱 아래까지만 올린다(한 번에 소리가 둘 나지 않게).
  function closeness() {
    if (phase !== 'tune') return 0;
    const st = stages[si];
    let sum = 0;
    controls.forEach((c) => {
      const off = Math.max(0, Math.abs(valueOf(c) - st.target[c.id]) - st.tolerance[c.id]);
      sum += clamp(1 - off / (0.35 * (c.max - c.min)), 0, 1);
    });
    return NEAR_TOP * sum / Math.max(1, controls.length);
  }
  // 눈금의 똑딱과 겹치지 않게 조금 늦게 따라간다. 물리는 동안에는 멈춰 있다
  function followNear(dt) {
    const goal = closeness();
    if (!nearLive || (lockTimer && goal > nearShown)) return false;
    const d = goal - nearShown;
    if (Math.abs(d) < 0.01) { nearShown = goal; if (!goal) nearLive = false; } else nearShown += d * (1 - Math.exp(-dt / 130));
    try { if (typeof ctx.near === 'function') ctx.near(nearShown); } catch (e) { /* 셸의 몫 */ }
    return nearShown !== goal;
  }
  function touched() {
    if (nudged || nudgeTimer || phase !== 'tune') return;
    nudgeTimer = later(checkNudge, NUDGE_MS);
  }
  function checkNudge() {
    nudgeTimer = 0;
    if (nudged || phase !== 'tune') return;
    const st = stages[si];
    const near = controls.every((c) => Math.abs(valueOf(c) - st.target[c.id]) <= 3 * st.tolerance[c.id] + EPS);
    if (near) { nudgeTimer = later(checkNudge, NUDGE_MS); return; }
    nudged = true;
    say(NUDGE[mode]);
  }

  function drawTicks(c) {
    const w = c.railW;
    const hgt = c.railH;
    c.ticks.setAttribute('viewBox', '0 0 ' + w + ' ' + hgt);
    c.ticks.setAttribute('width', w);
    c.ticks.setAttribute('height', hgt);
    let stride = 1;
    const strides = [1, 2, 4, 5, 10, 20, 25, 50, 100, 200];
    for (let i = 0; i < strides.length; i += 1) { stride = strides[i]; if ((c.travel / c.n) * stride >= 4.5) break; }
    const span = c.max - c.min;
    let major = span;
    const units = [0.25, 0.5, 1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000];
    for (let i = 0; i < units.length; i += 1) {
      if (units[i] >= c.step * stride - EPS && span / units[i] <= 13) { major = units[i]; break; }
    }
    const half = c.thumbW / 2;
    let dMinor = '';
    let dMajor = '';
    for (let k = 0; k <= c.n; k += 1) {
      const v = c.min + k * c.step;
      const big = k === 0 || k === c.n || Math.abs(v / major - Math.round(v / major)) < 1e-6;
      if (!big && k % stride !== 0) continue;
      const x = f1(half + (k / c.n) * c.travel);
      const len = big ? 8 : 4;
      const seg = 'M' + x + ' 2v' + len + 'M' + x + ' ' + (hgt - 2) + 'v-' + len;
      if (big) dMajor += seg; else dMinor += seg;
    }
    c.ticks.textContent = '';
    c.ticks.append(sv('path', { class: 'pz-optics-tick', d: dMinor }), sv('path', { class: 'pz-optics-tick is-major', d: dMajor }));
  }

  function endDrag() {
    if (!drag) return;
    const d = drag;
    drag = null;
    d.c.rail.classList.remove('is-drag');
    try { d.c.rail.releasePointerCapture(d.id); } catch (e) { /* 이미 풀렸다 */ }
    ghost(false);
  }
  function moveDrag(ev) {
    const c = drag.c;
    const px = (ev.clientX - drag.left) / drag.sc - drag.grab - c.thumbW / 2;
    setK(c, (px / Math.max(1, c.travel)) * c.n, true);
  }
  function stopHold() {
    unlater(holdTimer);
    holdTimer = 0;
    if (holdBtn) { holdBtn.classList.remove('is-down'); holdBtn = null; ghost(false); }
  }
  function stepBy(c, dir) {
    if (dead || phase !== 'tune') return false;
    touched();
    return setK(c, c.k + dir, true);
  }

  function stepButton(c, dir) {
    const btn = h('button', 'pz-optics-step ' + (dir < 0 ? 'is-minus' : 'is-plus'));
    btn.type = 'button';
    btn.setAttribute('aria-label', c.label + (dir < 0 ? ' 한 눈금 줄이기' : ' 한 눈금 늘리기'));
    const glyph = sv('svg', { class: 'pz-optics-step-glyph', viewBox: '0 0 16 16', width: 16, height: 16, 'aria-hidden': 'true' });
    glyph.append(sv('path', { d: dir < 0 ? 'M3 8H13' : 'M3 8H13M8 3V13' }));
    btn.append(glyph);
    on(btn, 'pointerdown', (ev) => {
      if (dead || phase !== 'tune') return;
      if (ev.pointerType === 'mouse' && ev.button !== 0) return;
      ev.preventDefault();
      stopHold();
      holdBtn = btn;
      btn.classList.add('is-down');
      try { btn.setPointerCapture(ev.pointerId); } catch (e) { /* 캡처가 없어도 된다 */ }
      ghost(true);
      stepBy(c, dir);
      const repeat = () => {
        if (!stepBy(c, dir)) { holdTimer = 0; return; }
        holdTimer = later(repeat, 85);
      };
      holdTimer = later(repeat, 380);
    });
    const up = () => { if (holdBtn === btn) stopHold(); };
    on(btn, 'pointerup', up);
    on(btn, 'pointercancel', up);
    on(btn, 'lostpointercapture', up);
    on(btn, 'contextmenu', (ev) => ev.preventDefault());
    on(btn, 'keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); stepBy(c, dir); }
    });
    return btn;
  }

  function wireRail(c) {
    on(c.rail, 'pointerdown', (ev) => {
      if (dead || phase !== 'tune' || drag) return;
      if (ev.pointerType === 'mouse' && ev.button !== 0) return;
      ev.preventDefault();
      const r = c.rail.getBoundingClientRect();
      const sc = r.width > 0 && c.rail.offsetWidth > 0 ? r.width / c.rail.offsetWidth : 1;
      const px = (ev.clientX - r.left) / sc;
      let grab = px - ((c.k / c.n) * c.travel + c.thumbW / 2);
      if (Math.abs(grab) > c.thumbW / 2 + 6) grab = 0;     // 손잡이 밖을 짚으면 손잡이가 그 자리로 온다
      drag = { c, id: ev.pointerId, grab, sc, left: r.left };
      try { c.rail.setPointerCapture(ev.pointerId); } catch (e) { /* 캡처가 없어도 된다 */ }
      c.rail.classList.add('is-drag');
      ghost(true);
      touched();
      hap('light');
      moveDrag(ev);
    });
    on(c.rail, 'pointermove', (ev) => {
      if (!drag || drag.c !== c || ev.pointerId !== drag.id || phase !== 'tune') return;
      ev.preventDefault();
      moveDrag(ev);
    });
    const up = (ev) => { if (drag && drag.c === c && ev.pointerId === drag.id) endDrag(); };
    on(c.rail, 'pointerup', up);
    on(c.rail, 'pointercancel', up);
    on(c.rail, 'lostpointercapture', up);
    on(c.rail, 'contextmenu', (ev) => ev.preventDefault());
    on(c.rail, 'keydown', (ev) => {
      let d = 0;
      if (ev.key === 'ArrowLeft' || ev.key === 'ArrowDown') d = -1;
      else if (ev.key === 'ArrowRight' || ev.key === 'ArrowUp') d = 1;
      else if (ev.key === 'PageDown') d = -Math.max(1, Math.round(c.n / 10));
      else if (ev.key === 'PageUp') d = Math.max(1, Math.round(c.n / 10));
      else if (ev.key === 'Home') d = -c.n;
      else if (ev.key === 'End') d = c.n;
      if (!d) return;
      ev.preventDefault();
      stepBy(c, d);
    });
  }

  function buildPad() {
    const box = h('div', 'pz-optics-ctls');
    controls.forEach((c) => {
      const item = h('div', 'pz-optics-ctl');
      const head = h('div', 'pz-optics-ctl-head');
      const read = h('span', 'pz-optics-ctl-read');
      c.readNum = h('span', 'pz-optics-ctl-num');
      read.append(c.readNum, h('span', 'pz-optics-ctl-unit', c.unit));
      head.append(h('span', 'pz-optics-ctl-label', c.label), h('i', 'pz-optics-ctl-rule'), read);

      const row = h('div', 'pz-optics-ctl-row');
      c.minus = stepButton(c, -1);
      c.plus = stepButton(c, 1);
      c.rail = h('div', 'pz-optics-rail');
      c.rail.setAttribute('role', 'slider');
      c.rail.setAttribute('tabindex', '0');
      c.rail.setAttribute('aria-label', c.label);
      c.rail.setAttribute('aria-valuemin', numText(c.min));
      c.rail.setAttribute('aria-valuemax', numText(c.max));
      c.ticks = sv('svg', { class: 'pz-optics-ticks', 'aria-hidden': 'true' });
      c.thumb = h('div', 'pz-optics-thumb');
      c.thumb.append(h('i', 'pz-optics-thumb-index'));
      const ends = h('div', 'pz-optics-ends');
      ends.append(h('span', 'pz-optics-end', numText(c.min)), h('span', 'pz-optics-end', numText(c.max)));
      c.rail.append(c.ticks, h('i', 'pz-optics-groove'), ends, c.thumb);
      row.append(c.minus, c.rail, c.plus);
      item.append(head, row);
      box.append(item);
      wireRail(c);
    });

    const foot = h('div', 'pz-optics-foot');
    refBtn = h('button', 'pz-optics-ref');
    refBtn.type = 'button';
    refCount = h('span', 'pz-optics-ref-count');
    refSub = h('span', 'pz-optics-ref-sub');
    const refTop = h('span', 'pz-optics-ref-top');
    refTop.append(h('span', 'pz-optics-ref-word', '참고'), refCount);
    refBtn.append(refTop, refSub);
    if (cards.length === 0) refBtn.disabled = true;
    on(refBtn, 'click', cycleCard);

    const prog = h('div', 'pz-optics-prog');
    const dotBox = h('div', 'pz-optics-dots');
    stages.forEach(() => { const d = h('i', 'pz-optics-dot'); dots.push(d); dotBox.append(d); });
    prog.append(dotBox, progLabel);
    foot.append(refBtn, prog);
    padRoot.append(box, foot);
    padRoot.classList.add('pz-optics-n' + controls.length);
  }

  function paintProgress() {
    dots.forEach((d, i) => {
      d.classList.toggle('is-done', phase === 'done' || i < si || (i === si && phase === 'hold'));
      d.classList.toggle('is-cur', i === si && phase !== 'done');
    });
    const st = stages[Math.min(si, stages.length - 1)];
    progLabel.textContent = st ? st.label : '';
    if (mode === 'prism') bars.forEach((b, i) => b.el.classList.toggle('is-cur', i === si && phase !== 'done'));
  }

  /* ══════════════ 상(像): 오차 → 그림 ══════════════ */
  function computeWant() {
    if (phase === 'idle') return;
    const tuning = phase === 'tune';
    if (mode === 'telescope') {
      want.f = tuning ? effErr('focus') : 0;
      want.s = tuning ? effErr('shift') : 0;
      want.r = tuning ? effErr('rotate') : 0;
      return;
    }
    const b = bars[Math.min(si, bars.length - 1)];
    if (!tuning) { want.y = b.cy; want.hh = b.h; want.tr = 0; return; }
    want.y = clamp(b.cy + geo.ph * 1.3 * effErr('shift'), -geo.ph * 0.12, geo.ph * 1.08);
    want.hh = b.h * clamp(Math.exp(2.1 * effErr('spread')), 0.18, 3.2);
    want.tr = clamp(effErr('tilt') * 60, -42, 42);
  }
  function snapShown() {
    Object.keys(want).forEach((k) => { shown[k] = want[k]; });
  }

  function apply() {
    if (phase === 'idle') return;
    if (mode === 'telescope') {
      const d = geo.d || 240;
      const ef = shown.f || 0;
      const es = shown.s || 0;
      const er = shown.r || 0;
      const af = Math.abs(ef);
      const blur = Math.round(Math.min(16, 30 * Math.pow(af, 0.85)) * (d / 300) * 4) / 4;
      const gx = (ef < 0 ? -1 : 1) * d * Math.min(0.16, af * 0.5);
      const ty = d * 0.95 * Math.tanh(1.9 * es);
      const rot = er * 140;
      const dim = 1 - 0.7 * Math.min(1, Math.abs(es) * 2);
      const tail = aimMove + ' rotate(' + f2(rot) + 'deg)' + aimZoom;
      imgMain.style.transform = 'translate3d(0,' + f2(ty) + 'px,0)' + tail;
      imgGhost.style.transform = 'translate3d(' + f2(gx) + 'px,' + f2(ty) + 'px,0)' + tail;
      imgGhost.style.opacity = f2(Math.min(0.45, af * 3));
      view.style.opacity = f2(dim);
      if (blur !== blurShown) {
        blurShown = blur;
        view.style.filter = blur > 0 ? 'blur(' + blur + 'px)' : 'none';
      }
      return;
    }
    const b = bars[Math.min(si, bars.length - 1)];
    if (!b || !geo.pw) return;
    const y = shown.y;
    const hh = Math.max(3, shown.hh);
    const tr = shown.tr || 0;
    const k = hh / b.h;
    const turn = ' rotate(' + f2(tr) + 'deg) ';
    band.style.transform = 'translate3d(0,' + f2(y - BAND_BASE * RED_PART / 2) + 'px,0)' + turn + 'scaleY(' + (hh / RED_PART / BAND_BASE).toFixed(4) + ')';
    band.style.opacity = f2(clamp(0.8 / Math.sqrt(Math.max(k, 0.4)), 0.36, 0.88));
    winEl.style.transform = 'translate3d(0,' + f2(y - BAND_BASE / 2) + 'px,0)' + turn + 'scaleY(' + (hh / BAND_BASE).toFixed(4) + ')';
    winIn.style.transform = 'scaleY(' + (BAND_BASE / hh).toFixed(4) + ') rotate(' + f2(-tr) + 'deg)';
    winPage.style.transform = 'translate3d(' + f2(-geo.pw / 2) + 'px,' + f2(-y) + 'px,0)';
    if (liveFace && liveText) {
      // 멀면 빛이 엷게 퍼져 획이 뭉개지고, 가까우면 또렷하되 좁은 틈으로만 보인다
      const wide = Math.max(0, k - 1);
      const lean = Math.abs(tr);
      const blur = Math.round(clamp(wide * 3.6 + lean * 0.04, 0, 5) * 4) / 4;
      liveText.style.opacity = f2(clamp(1 - wide / 1.1, 0, 1) * clamp(1 - lean / 46, 0.2, 1));
      liveFace.style.opacity = f2(clamp(1 - wide * 0.3, 0.4, 1));
      if (blur !== blurShown) {
        blurShown = blur;
        liveText.style.filter = blur > 0 ? 'blur(' + blur + 'px)' : 'none';
      }
    }
  }

  // 맞춤 고리: 0 → 1로 닫힌다
  function drawLock(p) {
    const still = calm();
    if (mode === 'telescope') {
      const a = still ? (p > 0 ? 360 : 0) : p * 360;
      arcR.style.transform = 'rotate(' + f1(45 + clamp(a, 0, 180)) + 'deg)';
      arcL.style.transform = 'rotate(' + f1(45 + clamp(a - 180, 0, 180)) + 'deg)';
      lockEl.style.opacity = p > 0 ? (still ? f2(0.25 + 0.75 * p) : '1') : '0';
      return;
    }
    const b = bars[Math.min(si, bars.length - 1)];
    if (!b) return;
    const q = still ? (p > 0 ? 4 : 0) : p * 4;
    b.edges[0].style.transform = 'scaleX(' + f2(clamp(q, 0, 1)) + ')';
    b.edges[1].style.transform = 'scaleY(' + f2(clamp(q - 1, 0, 1)) + ')';
    b.edges[2].style.transform = 'scaleX(' + f2(clamp(q - 2, 0, 1)) + ')';
    b.edges[3].style.transform = 'scaleY(' + f2(clamp(q - 3, 0, 1)) + ')';
    b.edges.forEach((e) => { e.style.opacity = p > 0 ? (still ? f2(0.25 + 0.75 * p) : '1') : '0'; });
  }

  function frame() {
    raf = 0;
    if (dead) return;
    const t = now();
    const dt = lastFrame ? Math.min(64, Math.max(1, t - lastFrame)) : 16;
    lastFrame = t;
    const a = calm() || fast ? 1 : 1 - Math.exp(-dt / tau);
    let moving = false;
    Object.keys(want).forEach((k) => {
      if (!(k in shown)) shown[k] = want[k];
      const d = want[k] - shown[k];
      if (Math.abs(d) <= (SHOWN_EPS[k] || 1e-3)) { shown[k] = want[k]; return; }
      shown[k] += d * a;
      moving = true;
    });
    apply();
    if (lockAt) {
      const p = clamp((t - lockAt) / LOCK_MS, 0, 1);
      drawLock(Math.max(p, 0.02));
      if (p < 1) moving = true;
    }
    if (followNear(dt)) moving = true;
    if (moving) kick(); else lastFrame = 0;
  }
  function kick() {
    if (!raf && !dead) raf = win.requestAnimationFrame(frame);
  }

  /* ══════════════ 판정 ══════════════ */
  function cancelLock(keepRing) {
    unlater(lockTimer);
    lockTimer = 0;
    lockAt = 0;
    stageRoot.classList.remove('is-locking');
    if (!keepRing) drawLock(0);
  }
  function evaluate() {
    if (dead || phase !== 'tune') return;
    const hit = stageHit(controls, stages[si], currentValues());
    if (hit && !lockTimer) {
      lockAt = now();
      lockTimer = later(() => { lockTimer = 0; completeStage(); }, LOCK_MS);
      stageRoot.classList.add('is-locking');
      if (lockAt - lastCueAt > 500) { lastCueAt = lockAt; sfx('tock'); hap('light'); }
      kick();
    } else if (!hit && lockTimer) {
      cancelLock(false);
    }
  }

  function completeStage() {
    if (dead || phase !== 'tune') return;
    cancelLock(true);
    endDrag();
    stopHold();
    unlater(nudgeTimer);
    nudgeTimer = 0;
    phase = 'hold';
    const st = stages[si];
    drawLock(1);
    stageRoot.classList.add('is-locked');
    padRoot.classList.add('is-hold');
    if (mode === 'prism') bars[si].el.classList.add('is-solved');
    paintProgress();
    closeCard();
    cardEl.classList.remove('is-ghost');
    sfx('glass');
    if (fast) sfx('chime'); else later(() => sfx('chime'), 150);
    hap('success');
    tau = TAU_FAST;
    computeWant();
    kick();
    say(st.caption || DEFAULT_CAPTION[mode]);
    later(afterHold, fast ? 30 : (calm() ? 1000 : 1500));
  }
  function afterHold() {
    if (si >= stages.length - 1) finish(); else nextStage();
  }
  function finish() {
    if (finished) return;
    finished = true;
    phase = 'done';
    padRoot.classList.remove('is-hold');
    padRoot.classList.add('is-done');
    stageRoot.classList.add('is-done');
    paintProgress();
    ctx.solved();
  }
  function nextStage() {
    const go = () => {
      si += 1;
      phase = 'tune';
      stageRoot.classList.remove('is-locked');
      padRoot.classList.remove('is-hold');
      blurShown = -1;
      if (mode === 'telescope') {
        drawLock(0);
        fillView(stages[si]);
        fitPlates();
        computeWant();
        snapShown();
        apply();
        swapEl.classList.remove('is-out');
      } else {
        setLive();
        drawLock(0);
        tau = TAU_GLIDE;
        computeWant();
      }
      paintProgress();
      guide(mode === 'prism' ? '다음 먹이다. 빛의 붉은 끝을 다시 댄다' : '다음 자리가 흐리다. 손잡이를 다시 맞춘다');
      evaluate();
      kick();
    };
    if (mode === 'telescope' && !fast && !calm()) {
      phase = 'swap';
      swapEl.classList.add('is-out');
      later(go, 260);
    } else go();
  }

  /* ══════════════ 배치 ══════════════ */
  function layout() {
    if (dead) return;
    const sw = stage.clientWidth;
    const sh = stage.clientHeight;
    if (sw > 0 && sh > 0) {
      stageRoot.classList.toggle('pz-optics-roomy', sh >= 300 && sw >= 360);
      if (mode === 'telescope' && scope) {
        const d = Math.max(96, Math.floor(Math.min(sw - 60, sh - 14)));
        if (d !== geo.d) {
          geo.d = d;
          scope.style.width = d + 'px';
          scope.style.height = d + 'px';
          scope.style.setProperty('--pz-optics-d', d + 'px');
        }
        fitPlates();
      } else if (mode === 'prism' && page) {
        layoutPrism();
      }
      fitCard();
    }
    const pw = pad.clientWidth;
    const ph = pad.clientHeight;
    if (pw > 0 && ph > 0) {
      const n = controls.length;
      padRoot.classList.toggle('pz-optics-roomy', pw >= 350 && ph >= (n >= 3 ? 400 : 330));
      padRoot.classList.toggle('pz-optics-tight', ph < (n >= 3 ? 300 : 240));
      controls.forEach((c) => {
        const rw = c.rail.clientWidth;
        const rh = c.rail.clientHeight;
        c.thumbW = c.thumb.offsetWidth || 48;
        c.travel = Math.max(1, rw - c.thumbW);
        if (rw !== c.railW || rh !== c.railH) { c.railW = rw; c.railH = rh; drawTicks(c); }
        paintControl(c);
      });
    }
    if (phase !== 'idle') {
      computeWant();
      snapShown();
      blurShown = -1;
      apply();
    }
  }
  function scheduleLayout() {
    if (dead || layoutRaf) return;
    layoutRaf = win.requestAnimationFrame(() => { layoutRaf = 0; layout(); });
  }

  /* ══════════════ 조립 ══════════════ */
  if (mode === 'telescope') buildTelescope(); else buildPrism();
  stageRoot.append(slip, cardEl);
  if (cards.length === 0) slip.classList.add('is-none');
  buildPad();
  stage.append(stageRoot);
  pad.append(padRoot);
  if (phase !== 'idle') {
    if (mode === 'telescope') fillView(stages[0]); else setLive();
  }
  paintProgress();
  paintCard();
  layout();

  let ro = null;
  if (typeof win.ResizeObserver === 'function') {
    ro = new win.ResizeObserver(scheduleLayout);
    ro.observe(pad);
    ro.observe(stage);
  }
  on(win, 'resize', scheduleLayout);
  on(win, 'orientationchange', scheduleLayout);
  if (motionQuery && typeof motionQuery.addEventListener === 'function') {
    on(motionQuery, 'change', () => {
      stageRoot.classList.toggle('pz-optics-calm', calm());
      padRoot.classList.toggle('pz-optics-calm', calm());
    });
  }
  evaluate();

  /* ══════════════ 바깥에 내주는 것 ══════════════ */
  function debugSolve() {
    if (dead || finished) return;
    fast = true;
    const step = () => {
      if (dead || finished) return;
      if (phase === 'idle') { finish(); return; }
      if (phase === 'tune') {
        const st = stages[si];
        const sol = isObj(config.solution) && isObj(config.solution[st.id]) ? config.solution[st.id] : st.target;
        cancelLock(false);
        endDrag();
        stopHold();
        controls.forEach((c) => {
          const v = isNum(sol[c.id]) ? sol[c.id] : st.target[c.id];
          c.k = clamp(Math.round((v - c.min) / c.step), 0, c.n);
          paintControl(c);
        });
        if (!stageHit(controls, st, currentValues())) {
          controls.forEach((c) => { c.k = clamp(Math.round((st.target[c.id] - c.min) / c.step), 0, c.n); paintControl(c); });
        }
        computeWant();
        completeStage();
      }
      later(step, 20);
    };
    step();
  }

  function destroy() {
    if (dead) return;
    dead = true;
    if (raf) win.cancelAnimationFrame(raf);
    if (layoutRaf) win.cancelAnimationFrame(layoutRaf);
    raf = 0;
    layoutRaf = 0;
    timers.forEach((id) => win.clearTimeout(id));
    timers.clear();
    if (ro) ro.disconnect();
    if (drag) { try { drag.c.rail.releasePointerCapture(drag.id); } catch (e) { /* 이미 풀렸다 */ } drag = null; }
    offs.forEach((off) => off());
    offs.length = 0;
    if (stageRoot.parentNode) stageRoot.parentNode.removeChild(stageRoot);
    if (padRoot.parentNode) padRoot.parentNode.removeChild(padRoot);
  }

  return { destroy, debugSolve };
}
