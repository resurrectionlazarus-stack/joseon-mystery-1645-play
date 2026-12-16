// 연단술 천칭 · 은비녀 시약 — type 'scale' (docs/CONTRACT.md §6.3, §7.5)
// 단계는 reagent → mix → balance → oddball 순서로, 설정에 있는 것만 차례로 진행한다.
// mix(두 물 섞기): 내 손으로 병을 한 사발에 붓고 은수저를 담근다. 홀로는 희고, 둘이 만나면 은이 죽는다.
// 들여오는 것은 순수 도우미(validate.js)뿐이다. 소리·햅틱·그림은 ctx로 받는다. 모듈 최상위에서는 DOM을 만지지 않는다.

import { isObj, isText, isInt, isPosInt, has, uniq, sameSet, outside, charCount, show } from './validate.js';

export const TYPE = 'scale';

const PHASE_ORDER = ['reagent', 'mix', 'balance', 'oddball'];
const TINTS = ['clear', 'rose', 'amber'];
const REACTIONS = ['none', 'black', 'yellow', 'red'];
// 시료의 물빛(선택): 종지 · 무대의 물이 그 빛깔로 보인다
const LIQ_TINTS = ['dark', 'rose', 'amber', 'rust'];
const ASSET_ID = /^(bg|cg|char|obj|doc)_[a-z0-9_]+$/;
const SVGNS = 'http://www.w3.org/2000/svg';

// 화면에 들어가는 글자 수의 한계(좁은 화면 320px 기준으로 잰 값)
const LIMIT = { unit: 4, prompt: 64, sourceLabel: 10, toolLabel: 10, sampleLabel: 16, note: 90, subjectLabel: 14, weightLabel: 6, itemLabel: 8 };

// ─────────────────────────────────────────────────────────────────────────────
// 순수 도우미 (Node 안전)
// ─────────────────────────────────────────────────────────────────────────────

function phasesOf(config) { return isObj(config) ? PHASE_ORDER.filter((p) => isObj(config[p])) : []; }

// ── balance ──

// 해답 { left:[추 id], right:[추 id] }이 균형을 잡는지 본다. 문제가 있으면 그 까닭을, 없으면 ''.
function balanceError(balance, attempt) {
  if (!isObj(attempt)) return '{ left:[…], right:[…] } 꼴이어야 한다';
  const left = attempt.left;
  const right = attempt.right;
  if (!Array.isArray(left) || !Array.isArray(right)) return 'left와 right는 추 id의 배열이어야 한다';
  const value = new Map();
  balance.weights.forEach((w) => value.set(w.id, w.value));
  const all = left.concat(right);
  for (let i = 0; i < all.length; i += 1) {
    if (!value.has(all[i])) return '모르는 추 id ' + show(all[i]);
  }
  if (!uniq(all)) return '같은 추를 두 번 올렸다';
  if (left.length && balance.bothPans !== true) return 'bothPans가 true가 아니면 왼쪽 접시에 추를 올릴 수 없다';
  const sum = (ids) => ids.reduce((acc, id) => acc + value.get(id), 0);
  const l = balance.subject.weight + sum(left);
  const r = sum(right);
  if (l !== r) return '균형이 맞지 않는다 (왼쪽 ' + l + ', 오른쪽 ' + r + ')';
  return '';
}

// 주어진 추로 균형을 잡는 배치를 전수 탐색한다(3^n 또는 2^n). 추를 가장 적게 쓰는 배치 하나를 돌려준다.
function solveBalance(balance) {
  const ws = balance.weights;
  const base = balance.bothPans === true ? 3 : 2;
  const total = Math.pow(base, ws.length);
  let best = null;
  for (let code = 1; code < total; code += 1) {
    let c = code;
    let l = balance.subject.weight;
    let r = 0;
    const left = [];
    const right = [];
    for (let i = 0; i < ws.length; i += 1) {
      const d = c % base;
      c = (c - d) / base;
      if (d === 1) { r += ws[i].value; right.push(ws[i].id); } else if (d === 2) { l += ws[i].value; left.push(ws[i].id); }
    }
    if (l === r && (!best || left.length + right.length < best.left.length + best.right.length)) best = { left, right };
  }
  return best;
}

// ── oddball ──

// 적대적 판정. 세 결과 가운데 살아남는 후보가 가장 많은 쪽을 고른다(같으면 수평, 그다음 왼쪽이 가라앉는 쪽).
// sign: -1 왼쪽 접시가 가라앉는다 · 0 수평 · 1 오른쪽 접시가 가라앉는다
function oddOutcome(cands, left, right, odd) {
  const inL = cands.filter((n) => left.indexOf(n) >= 0);
  const inR = cands.filter((n) => right.indexOf(n) >= 0);
  const rest = cands.filter((n) => left.indexOf(n) < 0 && right.indexOf(n) < 0);
  const heavy = odd !== 'light';
  const options = [
    { sign: 0, cands: rest },
    { sign: -1, cands: heavy ? inL : inR },
    { sign: 1, cands: heavy ? inR : inL },
  ];
  let best = options[0];
  for (let i = 1; i < options.length; i += 1) {
    if (options[i].cands.length > best.cands.length) best = options[i];
  }
  return best;
}

function allItems(n) {
  const out = [];
  for (let i = 1; i <= n; i += 1) out.push(i);
  return out;
}

// 저울질 한 번이 규칙에 맞는지. 맞으면 ''.
function weighingError(oddball, w) {
  if (!isObj(w) || !Array.isArray(w.left) || !Array.isArray(w.right)) return '{ left:[번호], right:[번호] } 꼴이어야 한다';
  const all = w.left.concat(w.right);
  if (!all.every((n) => isInt(n) && n >= 1 && n <= oddball.items)) return '번호는 1~' + oddball.items + ' 사이의 정수여야 한다';
  if (!uniq(all)) return '같은 것을 두 번 올렸다';
  if (!w.left.length || w.left.length !== w.right.length) return '양쪽 접시에 같은 수(1개 이상)를 올려야 한다';
  return '';
}

// 저울질 기록을 위젯과 똑같이(적대적으로) 따라가 본다.
function runWeighings(oddball, weighings) {
  if (!Array.isArray(weighings)) return { error: 'weighings는 배열이어야 한다', cands: [] };
  if (weighings.length > oddball.maxWeighings) return { error: '저울질이 ' + oddball.maxWeighings + '번을 넘는다', cands: [] };
  let cands = allItems(oddball.items);
  for (let i = 0; i < weighings.length; i += 1) {
    const err = weighingError(oddball, weighings[i]);
    if (err) return { error: (i + 1) + '번째 저울질: ' + err, cands };
    cands = oddOutcome(cands, weighings[i].left, weighings[i].right, oddball.odd).cands;
  }
  return { error: '', cands };
}

// plan: 저울질마다 후보를 "왼쪽-오른쪽-남김"으로 가른 수. 예 '3-3-3', '4-4-4 / 1-1-2 / 1-1-0'.
function parsePlan(plan) {
  if (!isText(plan)) return null;
  const stages = plan.match(/\d+-\d+-\d+/g);
  const rest = plan.replace(/\d+-\d+-\d+/g, '').replace(/[\s/,;|>·→]+/g, '');
  if (!stages || rest.length) return null;
  return stages.map((s) => s.split('-').map(Number));
}

// plan이 적대적 판정 아래에서도 통하는지. 통하면 ''.
function planError(oddball, plan) {
  const stages = parsePlan(plan);
  if (!stages) return '"왼쪽-오른쪽-남김" 꼴이어야 한다 (예: "3-3-3")';
  if (stages.length > oddball.maxWeighings) return '저울질 ' + stages.length + '번은 maxWeighings(' + oddball.maxWeighings + ')를 넘는다';
  let c = oddball.items;
  for (let i = 0; i < stages.length; i += 1) {
    const l = stages[i][0];
    const r = stages[i][1];
    const a = stages[i][2];
    if (l + r + a !== c) return (i + 1) + '번째 저울질의 합 ' + (l + r + a) + '이 그때 남은 후보 수 ' + c + '와 다르다';
    if (l + r === 0) return (i + 1) + '번째 저울질의 접시가 비어 있다';
    // 후보가 아닌 것(이미 가려낸 것)으로만 모자란 쪽을 채울 수 있다
    if (Math.abs(l - r) > oddball.items - c) return (i + 1) + '번째 저울질은 양쪽 접시의 수를 같게 맞출 수 없다';
    c = Math.max(l, r, a);
  }
  const remain = oddball.maxWeighings - stages.length;
  if (c > Math.pow(3, remain)) return '이렇게 달면 후보가 ' + c + '개 남는데, 남은 저울질 ' + remain + '번으로는 하나로 좁힐 수 없다';
  return '';
}

function oddballSolved(oddball, attempt) {
  if (!isObj(attempt)) return false;
  const hasPlan = has(attempt, 'plan');
  const hasRun = has(attempt, 'weighings') || has(attempt, 'pick');
  if (!hasPlan && !hasRun) return false;
  if (hasPlan && planError(oddball, attempt.plan)) return false;
  if (hasRun) {
    const run = runWeighings(oddball, attempt.weighings);
    if (run.error) return false;
    if (run.cands.length !== 1 || run.cands[0] !== attempt.pick) return false;
  }
  return true;
}

// ─────────────────────────────────────────────────────────────────────────────
// validateConfig
// ─────────────────────────────────────────────────────────────────────────────

function needText(errs, value, path, max) {
  if (!isText(value)) { errs.push(path + ': 비어 있지 않은 문자열이어야 한다 (현재 ' + show(value) + ')'); return false; }
  if (max && value.length > max) { errs.push(path + ': ' + max + '자를 넘으면 화면에 들어가지 않는다 (현재 ' + value.length + '자)'); return false; }
  return true;
}

function validateReagent(r, errs) {
  if (!isObj(r)) { errs.push('reagent: 객체여야 한다'); return false; }
  let ok = true;
  ok = needText(errs, r.prompt, 'reagent.prompt', LIMIT.prompt) && ok;
  if (has(r, 'mark') && (!isText(r.mark) || charCount(r.mark) > 2)) {
    errs.push('reagent.mark: 표시 도장의 글자(1~2자)여야 한다 (현재 ' + show(r.mark) + ')');
    ok = false;
  }
  if (!isObj(r.tool)) { errs.push('reagent.tool: { label, asset } 객체여야 한다'); ok = false; } else {
    ok = needText(errs, r.tool.label, 'reagent.tool.label', LIMIT.toolLabel) && ok;
    if (!isText(r.tool.asset) || !ASSET_ID.test(r.tool.asset)) { errs.push('reagent.tool.asset: 에셋 ID여야 한다 (예: "obj_silver_hairpin", 현재 ' + show(r.tool.asset) + ')'); ok = false; }
  }
  if (has(r, 'answerReaction') && (REACTIONS.indexOf(r.answerReaction) < 1)) {
    errs.push('reagent.answerReaction: black|yellow|red 가운데 하나여야 한다 (현재 ' + show(r.answerReaction) + ')');
    ok = false;
  }
  if (!Array.isArray(r.samples)) { errs.push('reagent.samples: 배열이어야 한다'); return false; }
  if (outside(r.samples.length, 3, 4)) { errs.push('reagent.samples: 3~4개여야 한다 (현재 ' + r.samples.length + '개)'); ok = false; }
  const ids = [];
  let samplesOk = true;
  r.samples.forEach((s, i) => {
    const at = 'reagent.samples[' + i + ']';
    if (!isObj(s)) { errs.push(at + ': 객체여야 한다'); samplesOk = false; return; }
    if (!isText(s.id)) { errs.push(at + '.id: 비어 있지 않은 문자열이어야 한다'); samplesOk = false; } else if (ids.indexOf(s.id) >= 0) { errs.push(at + '.id: ' + show(s.id) + '가 겹친다'); samplesOk = false; } else ids.push(s.id);
    samplesOk = needText(errs, s.label, at + '.label', LIMIT.sampleLabel) && samplesOk;
    if (REACTIONS.indexOf(s.reaction) < 0) { errs.push(at + '.reaction: none|black|yellow|red 가운데 하나여야 한다 (현재 ' + show(s.reaction) + ')'); samplesOk = false; }
    if (has(s, 'tint') && LIQ_TINTS.indexOf(s.tint) < 0) { errs.push(at + '.tint: dark|rose|amber|rust 가운데 하나여야 한다 (현재 ' + show(s.tint) + ')'); samplesOk = false; }
    samplesOk = needText(errs, s.note, at + '.note', LIMIT.note) && samplesOk;
  });
  ok = ok && samplesOk;
  if (!Array.isArray(r.answer) || !r.answer.length) { errs.push('reagent.answer: 시료 id가 하나 이상 든 배열이어야 한다'); return false; }
  if (!uniq(r.answer)) { errs.push('reagent.answer: 같은 id가 두 번 들어 있다'); ok = false; }
  r.answer.forEach((id) => { if (ids.indexOf(id) < 0) { errs.push('reagent.answer: ' + show(id) + '는 samples에 없는 id다'); ok = false; } });
  if (samplesOk && ok) {
    const target = has(r, 'answerReaction') ? r.answerReaction : 'black';
    const expected = r.samples.filter((s) => s.reaction === target).map((s) => s.id);
    if (!expected.length) { errs.push('reagent.samples: reaction이 "' + target + '"인 시료가 하나도 없다'); ok = false; } else if (!sameSet(r.answer, expected)) {
      errs.push('reagent.answer: reaction이 "' + target + '"인 시료 전부(' + expected.join(', ') + ')와 같아야 한다 (현재 ' + r.answer.join(', ') + ')');
      ok = false;
    }
    if (expected.length === r.samples.length) { errs.push('reagent.samples: 견주어 볼 다른 그릇이 하나는 있어야 한다(모든 시료가 정답이다)'); ok = false; }
  }
  return ok;
}

function validateMix(m, errs) {
  if (!isObj(m)) { errs.push('mix: 객체여야 한다'); return false; }
  let ok = true;
  ok = needText(errs, m.prompt, 'mix.prompt', LIMIT.prompt) && ok;
  if (!isObj(m.tool)) { errs.push('mix.tool: { label, asset } 객체여야 한다'); ok = false; } else {
    ok = needText(errs, m.tool.label, 'mix.tool.label', LIMIT.toolLabel) && ok;
    if (!isText(m.tool.asset) || !ASSET_ID.test(m.tool.asset)) { errs.push('mix.tool.asset: 에셋 ID여야 한다 (현재 ' + show(m.tool.asset) + ')'); ok = false; }
  }
  if (has(m, 'reaction') && REACTIONS.indexOf(m.reaction) < 1) { errs.push('mix.reaction: black|yellow|red 가운데 하나여야 한다 (현재 ' + show(m.reaction) + ')'); ok = false; }
  ok = needText(errs, m.aloneNote, 'mix.aloneNote', LIMIT.note) && ok;
  ok = needText(errs, m.deadNote, 'mix.deadNote', LIMIT.note) && ok;
  if (has(m, 'deadCaption')) ok = needText(errs, m.deadCaption, 'mix.deadCaption', 18) && ok;
  if (!Array.isArray(m.sources)) { errs.push('mix.sources: 배열이어야 한다'); return false; }
  if (outside(m.sources.length, 2, 3)) { errs.push('mix.sources: 2~3개여야 한다 (현재 ' + m.sources.length + '개)'); ok = false; }
  const ids = [];
  m.sources.forEach((x, i) => {
    const at = 'mix.sources[' + i + ']';
    if (!isObj(x)) { errs.push(at + ': 객체여야 한다'); ok = false; return; }
    if (!isText(x.id)) { errs.push(at + '.id: 비어 있지 않은 문자열이어야 한다'); ok = false; } else if (ids.indexOf(x.id) >= 0) { errs.push(at + '.id: ' + show(x.id) + '가 겹친다'); ok = false; } else ids.push(x.id);
    ok = needText(errs, x.label, at + '.label', LIMIT.sourceLabel) && ok;
    ok = needText(errs, x.note, at + '.note', LIMIT.note) && ok;
    if (has(x, 'tint') && TINTS.indexOf(x.tint) < 0) { errs.push(at + '.tint: clear|rose|amber 가운데 하나여야 한다 (현재 ' + show(x.tint) + ')'); ok = false; }
  });
  if (!Array.isArray(m.answer) || m.answer.length < 2) { errs.push('mix.answer: 함께 부어야 은이 죽는 병 id 둘 이상의 배열이어야 한다'); return false; }
  if (!uniq(m.answer)) { errs.push('mix.answer: 같은 id가 두 번 들어 있다'); ok = false; }
  m.answer.forEach((id) => { if (ids.indexOf(id) < 0) { errs.push('mix.answer: ' + show(id) + '는 sources에 없는 id다'); ok = false; } });
  return ok;
}

function validateBalance(b, errs) {
  if (!isObj(b)) { errs.push('balance: 객체여야 한다'); return false; }
  let ok = true;
  if (!isObj(b.subject)) { errs.push('balance.subject: { label, weight } 객체여야 한다'); ok = false; } else {
    ok = needText(errs, b.subject.label, 'balance.subject.label', LIMIT.subjectLabel) && ok;
    if (!isPosInt(b.subject.weight)) { errs.push('balance.subject.weight: 양의 정수여야 한다 (현재 ' + show(b.subject.weight) + ')'); ok = false; }
  }
  if (has(b, 'bothPans') && typeof b.bothPans !== 'boolean') { errs.push('balance.bothPans: true 또는 false여야 한다 (현재 ' + show(b.bothPans) + ')'); ok = false; }
  if (!Array.isArray(b.weights)) { errs.push('balance.weights: 배열이어야 한다'); return false; }
  if (outside(b.weights.length, 2, 6)) { errs.push('balance.weights: 2~6개여야 한다 (현재 ' + b.weights.length + '개)'); ok = false; }
  const ids = [];
  b.weights.forEach((w, i) => {
    const at = 'balance.weights[' + i + ']';
    if (!isObj(w)) { errs.push(at + ': 객체여야 한다'); ok = false; return; }
    if (!isText(w.id)) { errs.push(at + '.id: 비어 있지 않은 문자열이어야 한다'); ok = false; } else if (ids.indexOf(w.id) >= 0) { errs.push(at + '.id: ' + show(w.id) + '가 겹친다'); ok = false; } else ids.push(w.id);
    ok = needText(errs, w.label, at + '.label', LIMIT.weightLabel) && ok;
    if (!isPosInt(w.value)) { errs.push(at + '.value: 양의 정수여야 한다 (현재 ' + show(w.value) + ')'); ok = false; }
  });
  if (ok && !solveBalance(b)) {
    errs.push('balance: 주어진 추로는 ' + b.subject.label + '(' + b.subject.weight + ')의 균형을 잡을 수 없다' + (b.bothPans === true ? '' : ' (bothPans가 아니어서 오른쪽 접시에만 올린다)'));
    ok = false;
  }
  return ok;
}

function validateOddball(o, errs) {
  if (!isObj(o)) { errs.push('oddball: 객체여야 한다'); return false; }
  let ok = true;
  if (!isInt(o.items) || outside(o.items, 3, 27)) { errs.push('oddball.items: 3~27 사이의 정수여야 한다 (현재 ' + show(o.items) + ')'); ok = false; }
  ok = needText(errs, o.itemLabel, 'oddball.itemLabel', LIMIT.itemLabel) && ok;
  if (o.odd !== 'heavy' && o.odd !== 'light') { errs.push('oddball.odd: heavy|light 가운데 하나여야 한다 (현재 ' + show(o.odd) + ')'); ok = false; }
  if (!isInt(o.maxWeighings) || outside(o.maxWeighings, 1, 3)) { errs.push('oddball.maxWeighings: 1~3 사이의 정수여야 한다 (현재 ' + show(o.maxWeighings) + ')'); ok = false; }
  if (ok && Math.pow(3, o.maxWeighings) < o.items) {
    errs.push('oddball: 저울질 ' + o.maxWeighings + '번으로는 ' + o.items + '개를 가릴 수 없다 (3^maxWeighings >= items 여야 한다)');
    ok = false;
  }
  return ok;
}

export function validateConfig(config) {
  const errs = [];
  if (!isObj(config)) return ['퍼즐 설정이 객체가 아니다'];
  if (config.type !== TYPE) errs.push('type: "scale"이어야 한다 (현재 ' + show(config.type) + ')');

  const present = PHASE_ORDER.filter((p) => has(config, p));
  if (!present.length) errs.push('reagent · mix · balance · oddball 가운데 하나 이상이 있어야 한다');
  const sound = {};
  if (present.indexOf('reagent') >= 0) sound.reagent = validateReagent(config.reagent, errs);
  if (present.indexOf('mix') >= 0) sound.mix = validateMix(config.mix, errs);
  if (present.indexOf('balance') >= 0) sound.balance = validateBalance(config.balance, errs);
  if (present.indexOf('oddball') >= 0) sound.oddball = validateOddball(config.oddball, errs);

  if (present.indexOf('balance') >= 0) needText(errs, config.unit, 'unit', LIMIT.unit);
  else if (has(config, 'unit')) needText(errs, config.unit, 'unit', LIMIT.unit);

  const sol = config.solution;
  if (!isObj(sol)) {
    errs.push('solution: 객체여야 한다');
    return errs;
  }
  PHASE_ORDER.forEach((p) => {
    if (present.indexOf(p) < 0) {
      if (has(sol, p)) errs.push('solution.' + p + ': ' + p + ' 단계가 없는데 해답이 있다');
      return;
    }
    if (!has(sol, p)) { errs.push('solution.' + p + ': ' + p + ' 단계의 해답이 없다'); return; }
    if (!sound[p]) return;
    if (p === 'reagent') {
      if (!Array.isArray(sol.reagent)) errs.push('solution.reagent: 시료 id의 배열이어야 한다');
      else if (!sameSet(sol.reagent, config.reagent.answer)) errs.push('solution.reagent: reagent.answer(' + config.reagent.answer.join(', ') + ')와 같아야 한다 (현재 ' + sol.reagent.join(', ') + ')');
    } else if (p === 'mix') {
      if (!Array.isArray(sol.mix)) errs.push('solution.mix: 사발에 부을 병 id의 배열이어야 한다');
      else if (!sameSet(sol.mix, config.mix.answer)) errs.push('solution.mix: mix.answer(' + config.mix.answer.join(', ') + ')와 같아야 한다 (현재 ' + sol.mix.join(', ') + ')');
    } else if (p === 'balance') {
      const err = balanceError(config.balance, sol.balance);
      if (err) errs.push('solution.balance: ' + err);
    } else {
      if (!isObj(sol.oddball)) { errs.push('solution.oddball: { plan:"3-3-3" } 꼴의 객체여야 한다'); return; }
      if (!has(sol.oddball, 'plan')) errs.push('solution.oddball.plan: 첫 저울질을 가르는 수가 있어야 한다 (예: "3-3-3")');
      else {
        const err = planError(config.oddball, sol.oddball.plan);
        if (err) errs.push('solution.oddball.plan: ' + err);
      }
      if (has(sol.oddball, 'weighings') || has(sol.oddball, 'pick')) {
        const run = runWeighings(config.oddball, sol.oddball.weighings);
        if (run.error) errs.push('solution.oddball.weighings: ' + run.error);
        else if (run.cands.length !== 1) errs.push('solution.oddball.weighings: 이렇게 달면 후보가 ' + run.cands.length + '개 남는다');
        else if (run.cands[0] !== sol.oddball.pick) errs.push('solution.oddball.pick: 저울이 남긴 것은 ' + run.cands[0] + '번이다 (현재 ' + show(sol.oddball.pick) + ')');
      }
    }
  });
  return errs;
}

// ─────────────────────────────────────────────────────────────────────────────
// checkSolution — 위젯이 판정하는 그대로
//   reagent : 표시한 그릇의 집합이 reagent.answer와 같다
//   mix     : 은수저를 담글 때 사발에 부은 병의 집합이 mix.answer와 같다(모자라면 은은 희고, 엉뚱한 병이 섞이면 실수)
//   balance : subject.weight + Σleft == Σright (추는 한 번씩, bothPans 규칙)
//   oddball : { plan } 적대적 판정 아래에서도 통하는 가름수 / { weighings, pick } 실제 저울질 기록
// ─────────────────────────────────────────────────────────────────────────────

export function checkSolution(config, attempt = config ? config.solution : undefined) {
  try {
    if (!isObj(config) || !isObj(attempt)) return false;
    const phases = phasesOf(config);
    if (!phases.length) return false;
    for (let i = 0; i < phases.length; i += 1) {
      const p = phases[i];
      if (p === 'reagent') {
        if (!Array.isArray(config.reagent.answer) || !config.reagent.answer.length) return false;
        if (!sameSet(attempt.reagent, config.reagent.answer)) return false;
      } else if (p === 'mix') {
        if (!Array.isArray(config.mix.answer) || config.mix.answer.length < 2) return false;
        if (!sameSet(attempt.mix, config.mix.answer)) return false;
      } else if (p === 'balance') {
        if (balanceError(config.balance, attempt.balance)) return false;
      } else if (!oddballSolved(config.oddball, attempt.oddball)) return false;
    }
    return true;
  } catch (e) {
    return false;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 글 도우미
// ─────────────────────────────────────────────────────────────────────────────

function hasBatchim(word) {
  const s = String(word).trim();
  if (!s) return false;
  const c = s.charCodeAt(s.length - 1);
  if (c >= 0xAC00 && c <= 0xD7A3) return (c - 0xAC00) % 28 !== 0;
  return '013678'.indexOf(s[s.length - 1]) >= 0;
}
function josa(word, withBatchim, without) { return String(word) + (hasBatchim(word) ? withBatchim : without); }

const ONES = ['', '하나', '둘', '셋', '넷', '다섯', '여섯', '일곱', '여덟', '아홉'];
function countWord(n) {
  if (!isInt(n) || n < 1 || n > 29) return String(n);
  const tens = Math.floor(n / 10);
  return (tens === 2 ? '스물' : tens === 1 ? '열' : '') + ONES[n % 10];
}
const TIMES = ['', '한 번', '두 번', '세 번'];
const CIRCLED = ['①', '②', '③'];
const DEAD = { black: '은이 검게 죽은', yellow: '은이 누렇게 뜬', red: '은이 붉게 물든' };
const DEAD_END = { black: '검게 죽었다', yellow: '누렇게 떴다', red: '붉게 물들었다' };

// 1·2·3 … 넷 이상 이어지면 1–4로 줄인다
function listText(nums) {
  const out = [];
  let i = 0;
  while (i < nums.length) {
    let j = i;
    while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j += 1;
    if (j - i >= 3) out.push(nums[i] + '–' + nums[j]);
    else for (let k = i; k <= j; k += 1) out.push(String(nums[k]));
    i = j + 1;
  }
  return out.join('·');
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function f(n) { return String(Math.round(n * 100) / 100); }
// 글줄의 너비 어림(em)
function emWidth(text) {
  let w = 0;
  const s = String(text);
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    w += c === 32 ? 0.3 : c > 0x2E80 ? 1 : 0.58;
  }
  return w;
}
// 이름표를 두 줄로 가른다(가운데에 가까운 빈칸에서)
function twoLines(label) {
  const s = String(label).trim();
  if (emWidth(s) <= 6.6) return [s];
  let cut = -1;
  for (let i = 1; i < s.length - 1; i += 1) {
    if (s[i] === ' ' && (cut < 0 || Math.abs(i - s.length / 2) < Math.abs(cut - s.length / 2))) cut = i;
  }
  if (cut < 0) cut = Math.ceil(s.length / 2);
  return [s.slice(0, cut).trim(), s.slice(cut).trim()];
}

// ─────────────────────────────────────────────────────────────────────────────
// 그림 (SVG 마크업 — 색은 전부 CSS 클래스가 토큰으로 칠한다)
// ─────────────────────────────────────────────────────────────────────────────

// ── 도구 누끼(미술 6차, 투명 PNG 1024×1024) ──
// 그림이 등록되면(ctx.art.prop(id) 가 경로를 주면) 코드가 그린 선 그림 대신 쓴다. 한 묶음(PROP_SETS)이 다 있어야 그 장면이 바뀐다.
// 정사각 캔버스 전체가 box = [x, y, 변] 에 놓인다 — 좌표는 무대 SVG(viewBox 0 0 320 200), 접시는 고리 기준, 토큰은 접시 바닥 기준.
// marks 는 캔버스 안에서 지켜야 할 자리(box 상자 · pt 점 · ell 타원 · y 가로줄). tools/gen_asset_manifest.mjs 가 읽어
// 발주서(docs/ART_ORDER_06.md)의 '캔버스 안 자리'와 크롭 가이드를 만든다 — 이 표가 단일 출처다.
const LIQ = [160, 140, 50, 6.6];   // 종지에 차는 물(게임이 그린다): cx cy rx ry
export const PROP_RIG = {
  prop_bowl: { box: [96, 92, 128], marks: [
    ['box', '종지 전체(굽까지)', 100, 128, 220, 183.5],
    ['ell', '아가리 바깥 테두리', 160, 138, 60, 10],
    ['ell', '물이 차는 자리 — 게임이 그린다, 안쪽은 맑게 비워 둔다', LIQ[0], LIQ[1], LIQ[2], LIQ[3]],
    ['y', '굽 바닥', 183.5],
  ] },
  prop_hairpin: { box: [96, 0, 128], marks: [
    ['box', '비녀 전체', 148, 5, 172, 120.5],
    ['pt', '매화 머리의 가운데', 160, 19.4],
    ['y', '비녀 끝', 120.5],
  ] },
  prop_hairpin_black: { box: [96, 0, 128], marks: [
    ['box', '비녀 전체(prop_hairpin 과 똑같은 자리)', 148, 5, 172, 120.5],
    ['pt', '매화 머리의 가운데', 160, 19.4],
    ['y', '검은 기운이 번지기 시작하는 곳(여기서 끝까지 검다)', 86],
    ['y', '비녀 끝', 120.5],
  ] },
  prop_scale_stand: { box: [60, 0, 200], marks: [
    ['box', '기둥 · 눈금판 · 받침 전체(저울대 · 접시는 빼고)', 104, 24, 216, 190.4],
    ['pt', '받침점 — 저울대가 걸리는 축', 160, 46],
    ['pt', '영점 — 게임이 붉은 눈금을 긋는다', 160, 83],
    ['y', '받침 바닥', 190.4],
  ] },
  prop_scale_beam: { box: [50, -64, 220], marks: [
    ['box', '저울대 전체(바늘까지)', 58, 37.6, 262, 83.4],
    ['pt', '가운데 축 구멍', 160, 46],
    ['pt', '왼쪽 접시 고리', 60, 46],
    ['pt', '오른쪽 접시 고리', 260, 46],
  ] },
  prop_scale_pan: { box: [-50, -6, 100], marks: [
    ['pt', '고리 — 저울대 끝에 걸리는 점', 0, 0],
    ['box', '끈과 접시 전체', -40, 0, 40, 75.4],
    ['ell', '접시 아가리', 0, 60, 40, 5.5],
    ['y', '물건이 놓이는 접시 바닥', 64],
    ['box', '비워 둘 곳 — 게임이 접시 이름을 쓴다', -30, 82, 30, 94],
  ] },
  prop_weight: { box: [-14, 37, 28], marks: [
    ['box', '추 전체(꼭지까지, 가장 무거운 추의 크기)', -8, 37.7, 8, 64],
    ['box', '앞면 — 게임이 무게(1푼 · 3푼 · 9푼)를 쓴다, 무늬 없이', -6, 48, 6, 60],
    ['y', '추 바닥', 64],
  ] },
  prop_beans: { box: [-14, 40, 28], marks: [
    ['box', '콩 무더기 전체', -10, 50, 10, 64],
    ['y', '무더기 바닥', 64],
  ] },
  prop_vial: { box: [-11, -11, 22], marks: [
    ['box', '누운 병 전체(마개 · 밀랍까지)', -10.5, -6, 10.5, 6],
    ['box', '번호 자리 — 게임이 숫자를 쓴다, 라벨 없이 맑게', -4, -4.5, 4, 4.5],
  ] },
};
// 함께 바뀌는 묶음 — 시약(종지 · 비녀 둘) · 저울(기둥 · 저울대 · 접시 · 추) · 콩 · 병
export const PROP_SETS = {
  reagent: ['prop_bowl', 'prop_hairpin', 'prop_hairpin_black'],
  balance: ['prop_scale_stand', 'prop_scale_beam', 'prop_scale_pan', 'prop_weight'],
  beans: ['prop_beans'],
  vial: ['prop_vial'],
};
function propImage(url, x, y, size, cls) {
  return '<image' + (cls ? ' class="' + cls + '"' : '') + ' href="' + esc(url) + '" x="' + f(x) + '" y="' + f(y) + '" width="' + f(size) + '" height="' + f(size) + '" preserveAspectRatio="xMidYMid meet"/>';
}
const rigImage = (A, id, cls) => { const b = PROP_RIG[id].box; return propImage(A[id], b[0], b[1], b[2], cls); };
function liquidArt() {
  return '<ellipse class="pz-scale-liquid pz-scale-liquid-art" cx="' + LIQ[0] + '" cy="' + LIQ[1] + '" rx="' + LIQ[2] + '" ry="' + LIQ[3] + '"/>' +
    '<path class="pz-scale-liquid-glint" d="M' + f(LIQ[0] - LIQ[2] * 0.62) + ' ' + f(LIQ[1] - LIQ[3] * 0.18) + 'Q' + f(LIQ[0] - LIQ[2] * 0.2) + ' ' + f(LIQ[1] - LIQ[3] * 0.62) + ' ' + f(LIQ[0] + LIQ[2] * 0.18) + ' ' + f(LIQ[1] - LIQ[3] * 0.5) + '"/>';
}

const PIVOT_X = 160;
const PIVOT_Y = 46;
const ARM = 100;      // 받침점에서 접시 고리까지
const FLOOR = 64;     // 접시 바닥(접시 그룹 좌표)

function reagentMarkup(A) {
  if (A) return reagentArt(A);
  return '<g class="pz-scale-scene" data-scene="reagent">' +
    '<path class="pz-scale-ln pz-scale-faint" d="M34 184.5H286"/>' +
    '<ellipse class="pz-scale-shadow" cx="160" cy="185" rx="74" ry="4.2"/>' +
    '<ellipse class="pz-scale-porc-in" cx="160" cy="138" rx="60" ry="10"/>' +
    '<ellipse class="pz-scale-liquid" cx="160" cy="140.5" rx="52" ry="7.6"/>' +
    '<g class="pz-scale-pin"><g transform="translate(160 0) scale(1.4 1) translate(-160 0)">' +
      '<circle class="pz-scale-silver" cx="160" cy="7.6" r="2.6"/>' +
      '<ellipse class="pz-scale-silver" cx="160" cy="19.4" rx="8.6" ry="9.6"/>' +
      '<path class="pz-scale-cut" d="M152.2 16.4Q160 20 167.8 16.4M152 21.6Q160 25.2 168 21.6"/>' +
      '<path class="pz-scale-silver" d="M155.4 28.4H164.6V32.6H155.4Z"/>' +
      '<path class="pz-scale-silver" d="M156.4 32.6H163.6L162 114Q162 120.5 160 120.5Q158 120.5 158 114Z"/>' +
      '<path class="pz-scale-shine" d="M158.1 36V110"/>' +
      '<path class="pz-scale-tint pz-scale-tint-soft" d="M157.41 84H162.59L162.43 92H157.57Z"/>' +
      '<path class="pz-scale-tint" d="M157.57 92H162.43L162 114Q162 120.5 160 120.5Q158 120.5 158 114Z"/>' +
    '</g></g>' +
    '<path class="pz-scale-liquid pz-scale-liquid-front" d="M108 140.5A52 7.6 0 0 0 212 140.5Z"/>' +
    '<ellipse class="pz-scale-ripple" cx="160" cy="140.5" rx="20" ry="3"/>' +
    '<path class="pz-scale-porc" d="M100 138A60 10 0 0 0 220 138C218 160 205 174 187 178H133C115 174 102 160 100 138Z"/>' +
    '<path class="pz-scale-porc-band" d="M106.5 155Q160 170 213.5 155"/>' +
    '<path class="pz-scale-porc" d="M133 178H187L185 183.5H135Z"/>' +
    '<g class="pz-scale-slip" transform="rotate(-3 268 162)">' +
      '<rect class="pz-scale-paper" x="230" y="145" width="76" height="34" rx="1.2"/>' +
      '<path class="pz-scale-paper-rule" d="M233.5 148.4H302.5M233.5 175.6H302.5"/>' +
      '<text class="pz-scale-slip-text" x="268" y="165.4"></text>' +
    '</g>' +
    '</g>';
}

// 그린 종지 · 비녀: 비녀는 물 표면(LIQ 의 가운데 줄) 위만 보이게 잘라서, 담그면 물속으로 들어가는 것처럼 보인다
function reagentArt(A) {
  return '<g class="pz-scale-scene" data-scene="reagent" data-art="">' +
    '<defs><clipPath id="pz-scale-surface"><rect x="0" y="-60" width="320" height="' + f(60 + LIQ[1]) + '"/></clipPath></defs>' +
    '<path class="pz-scale-ln pz-scale-faint" d="M34 184.5H286"/>' +
    '<ellipse class="pz-scale-shadow" cx="160" cy="185" rx="70" ry="3.6"/>' +
    rigImage(A, 'prop_bowl') +
    liquidArt() +
    '<g clip-path="url(#pz-scale-surface)"><g class="pz-scale-pin">' +
      rigImage(A, 'prop_hairpin') + rigImage(A, 'prop_hairpin_black', 'pz-scale-tint-art') +
    '</g></g>' +
    '<ellipse class="pz-scale-ripple" cx="' + LIQ[0] + '" cy="' + LIQ[1] + '" rx="20" ry="3"/>' +
    '<g class="pz-scale-slip" transform="rotate(-3 268 162)">' +
      '<rect class="pz-scale-paper" x="230" y="145" width="76" height="34" rx="1.2"/>' +
      '<path class="pz-scale-paper-rule" d="M233.5 148.4H302.5M233.5 175.6H302.5"/>' +
      '<text class="pz-scale-slip-text" x="268" y="165.4"></text>' +
    '</g>' +
    '</g>';
}

// 두 물 섞기: 빈 사발 · 붓는 물줄기 · 은수저(코드가 그린 은). 사발은 도구 누끼가 있으면 그 그림을 쓴다.
function mixMarkup(A) {
  const bowl = A ? rigImage(A, 'prop_bowl') :
    '<ellipse class="pz-scale-porc-in" cx="160" cy="138" rx="60" ry="10"/>';
  const front = A ? '' :
    '<path class="pz-scale-porc" d="M100 138A60 10 0 0 0 220 138C218 160 205 174 187 178H133C115 174 102 160 100 138Z"/>' +
    '<path class="pz-scale-porc-band" d="M106.5 155Q160 170 213.5 155"/>' +
    '<path class="pz-scale-porc" d="M133 178H187L185 183.5H135Z"/>';
  return '<g class="pz-scale-scene" data-scene="mix">' +
    '<defs><clipPath id="pz-scale-mix-surface"><rect x="0" y="-60" width="320" height="' + f(60 + LIQ[1]) + '"/></clipPath></defs>' +
    '<path class="pz-scale-ln pz-scale-faint" d="M34 184.5H286"/>' +
    '<ellipse class="pz-scale-shadow" cx="160" cy="185" rx="70" ry="3.6"/>' +
    bowl +
    '<path class="pz-scale-stream" d="M200 6Q190 74 178 ' + f(LIQ[1]) + '"/>' +
    '<g class="pz-scale-mixliq"><ellipse class="pz-scale-mixliq-body" cx="' + LIQ[0] + '" cy="' + LIQ[1] + '" rx="' + LIQ[2] + '" ry="' + LIQ[3] + '"/>' +
      '<g class="pz-scale-silt"><ellipse cx="160" cy="142" rx="38" ry="2.6"/></g></g>' +
    '<g clip-path="url(#pz-scale-mix-surface)"><g class="pz-scale-spoon">' +
      '<path class="pz-scale-silver" d="M157.7 6H162.3L161.3 88Q161 95 160 97.5Q159 95 158.7 88Z"/>' +
      '<ellipse class="pz-scale-silver" cx="160" cy="110" rx="8.8" ry="12.6"/>' +
      '<path class="pz-scale-shine" d="M158.9 10V84M155.6 104Q155 111 157.4 118"/>' +
      '<ellipse class="pz-scale-spoon-tint" cx="160" cy="110" rx="8.8" ry="12.6"/>' +
      '<path class="pz-scale-spoon-tint pz-scale-tint-soft" d="M158.9 80H161.1L161 88Q161 95 160 97.5Q159 95 159 88Z"/>' +
    '</g></g>' +
    '<ellipse class="pz-scale-ripple" cx="' + LIQ[0] + '" cy="' + LIQ[1] + '" rx="20" ry="3"/>' +
    front +
    '<g class="pz-scale-slip" transform="rotate(-3 268 162)">' +
      '<rect class="pz-scale-paper" x="230" y="145" width="76" height="34" rx="1.2"/>' +
      '<path class="pz-scale-paper-rule" d="M233.5 148.4H302.5M233.5 175.6H302.5"/>' +
      '<text class="pz-scale-slip-text" x="268" y="165.4"></text>' +
    '</g>' +
    '</g>';
}

// 조작부의 병(붓기 전 · 부은 뒤)
function padFlaskSvg() {
  return '<svg class="pz-scale-flask" viewBox="0 0 40 52" aria-hidden="true">' +
    '<path class="pz-scale-flask-glass" d="M15 4H25V14Q36 20 36 33Q36 48 20 48Q4 48 4 33Q4 20 15 14Z"/>' +
    '<path class="pz-scale-flask-fill" d="M6.2 30H33.8Q34.6 46 20 46Q5.4 46 6.2 30Z"/>' +
    '<rect class="pz-scale-flask-wax" x="13.6" y="1" width="12.8" height="5" rx="1"/>' +
    '<path class="pz-scale-shine" d="M9 27Q8.4 36 12 42"/>' +
    '</svg>';
}

// 그린 저울: 기둥(고정) · 접시 둘(고리에 매달림) · 저울대(받침점에서 돈다). 영점의 붉은 눈금만 코드가 긋는다.
function balanceArt(A) {
  const pan = (side) =>
    '<g class="pz-scale-pan" data-side="' + side + '">' + rigImage(A, 'prop_scale_pan') +
      '<g class="pz-scale-load"></g><text class="pz-scale-pan-label" x="0" y="90"></text></g>';
  return '<g class="pz-scale-scene" data-scene="balance" data-art="">' +
    '<g class="pz-scale-frame">' + rigImage(A, 'prop_scale_stand') +
      '<path class="pz-scale-zero" d="M160 79V87.4"/>' +
    '</g>' +
    pan('left') + pan('right') +
    '<g class="pz-scale-beam">' + rigImage(A, 'prop_scale_beam') + '</g>' +
    '</g>';
}

function balanceMarkup(A) {
  if (A) return balanceArt(A);
  const P = (r, d) => {
    const a = d * Math.PI / 180;
    return f(PIVOT_X + r * Math.sin(a)) + ' ' + f(PIVOT_Y + r * Math.cos(a));
  };
  let ticks = '';
  for (let d = -12; d <= 12; d += 4) { if (d !== 0) ticks += 'M' + P(37.5, d) + 'L' + P(42, d); }
  let cuts = '';
  for (let x = 70; x <= 250; x += 10) { if (Math.abs(x - 160) > 24) cuts += 'M' + x + ' 44.8V47.2'; }
  const pan = (side) =>
    '<g class="pz-scale-pan" data-side="' + side + '">' +
      '<path class="pz-scale-ln" d="M0 0V6.4"/><circle class="pz-scale-ln" cx="0" cy="8.2" r="1.9"/>' +
      '<path class="pz-scale-cord pz-scale-faint" d="M0 10V55"/>' +
      '<path class="pz-scale-cord" d="M0 10L-37.5 60M0 10L37.5 60"/>' +
      '<path class="pz-scale-ln pz-scale-dimln" d="M-40 60A40 5.5 0 0 1 40 60"/>' +
      '<g class="pz-scale-load"></g>' +
      '<path class="pz-scale-dish" d="M-40 60A40 5.5 0 0 0 40 60C36.5 69.5 21 74 0 74C-21 74 -36.5 69.5 -40 60Z"/>' +
      '<path class="pz-scale-ln" d="M-40 60A40 5.5 0 0 0 40 60"/>' +
      '<circle class="pz-scale-brassfill" cx="0" cy="75.4" r="1.5"/>' +
      '<text class="pz-scale-pan-label" x="0" y="90"></text>' +
    '</g>';
  return '<g class="pz-scale-scene" data-scene="balance">' +
    '<g class="pz-scale-frame">' +
      '<circle class="pz-scale-ln" cx="160" cy="29.6" r="3.2"/><path class="pz-scale-ln" d="M160 24.2V26.4M160 32.8V37"/>' +
      '<path class="pz-scale-body" d="M157.4 52V96Q151.5 100 151.5 106Q151.5 112.5 157 115.5L156 150Q149.5 156 149.5 163Q149.5 169.5 154 172H166Q170.5 169.5 170.5 163Q170.5 156 164 150L163 115.5Q168.5 112.5 168.5 106Q168.5 100 162.6 96V52Z"/>' +
      '<path class="pz-scale-ln pz-scale-dimln" d="M154.4 97.5H165.6M153.6 114.5H166.4M152 151.5H168"/>' +
      '<path class="pz-scale-body" d="M134 172H186L190 180H130Z"/>' +
      '<path class="pz-scale-body" d="M112 180H208V187H112Z"/>' +
      '<path class="pz-scale-brassfill" d="M104 187H216V190.4H104Z"/>' +
      '<path class="pz-scale-plate" d="M' + P(29, -17) + 'L' + P(43.6, -17) + 'A43.6 43.6 0 0 0 ' + P(43.6, 17) + 'L' + P(29, 17) + 'A29 29 0 0 1 ' + P(29, -17) + 'Z"/>' +
      '<path class="pz-scale-ln pz-scale-dimln" d="' + ticks + '"/>' +
      '<path class="pz-scale-zero" d="M' + P(33, 0) + 'L' + P(42, 0) + '"/>' +
      '<path class="pz-scale-brassfill" d="M152.6 37H167.4L165.6 42H154.4Z"/>' +
    '</g>' +
    pan('left') + pan('right') +
    '<g class="pz-scale-beam">' +
      '<path class="pz-scale-brassfill" d="M58 46L62 44.2L118 43C134 42.6 146 41.4 152 39.6L160 37.6L168 39.6C174 41.4 186 42.6 202 43L258 44.2L262 46L258 47.8L202 49C186 49.4 174 50.6 168 52.4L160 54.4L152 52.4C146 50.6 134 49.4 118 49L62 47.8Z"/>' +
      '<path class="pz-scale-cut" d="' + cuts + '"/>' +
      '<path class="pz-scale-needle" d="M158.9 50L160 80.2L161.1 50Z"/>' +
      '<path class="pz-scale-needle" d="M160 83.4l-2-3.6l2-2.6l2 2.6z"/>' +
      '<circle class="pz-scale-brassfill" cx="160" cy="46" r="5.2"/><circle class="pz-scale-hub" cx="160" cy="46" r="1.9"/>' +
    '</g>' +
    '</g>';
}

function rowXs(k, step) {
  const xs = [];
  for (let i = 0; i < k; i += 1) xs.push((i - (k - 1) / 2) * step);
  return xs;
}

// ── 접시 위의 것들 ──
// 한 번 만든 노드를 계속 쓴다: 올리고 내릴 때는 속성(자리)만 고치고 접시 사이로 옮겨 단다.
function setAttrs(node, attrs) {
  Object.keys(attrs).forEach((k) => { if (attrs[k] === null) node.removeAttribute(k); else node.setAttribute(k, attrs[k]); });
}
function svgEl(doc, tag, attrs, kids) {
  const node = doc.createElementNS(SVGNS, tag);
  setAttrs(node, attrs);
  (kids || []).forEach((kid) => node.appendChild(kid));
  return node;
}
const imageEl = (doc, url) => svgEl(doc, 'image', { href: url, preserveAspectRatio: 'xMidYMid meet' });
const placeImage = (node, x, y, size) => setAttrs(node, { x: f(x), y: f(y), width: f(size), height: f(size) });
// 글자가 자리보다 길면 좁혀 쓴다
const squeeze = (wide, room) => (wide > room ? { textLength: f(room), lengthAdjust: 'spacingAndGlyphs' } : { textLength: null, lengthAdjust: null });

// 황동 추. t: 0(가장 가벼운 추) ~ 1(가장 무거운 추). url: 그린 추(가장 무거운 추 크기로 그린 것을 줄여 쓴다)
function weightToken(doc, label, t, url) {
  const hgt = 11 + 8 * t;
  const text = svgEl(doc, 'text', { class: 'pz-scale-tok-text' + (url ? ' pz-scale-tok-text-art' : '') });
  text.textContent = label;
  if (url) {
    const k = (hgt + 7.3) / 26.3;
    const b = PROP_RIG.prop_weight.box;
    const img = imageEl(doc, url);
    setAttrs(text, Object.assign({ y: f(FLOOR - 10 * k + 2.4) }, squeeze(emWidth(label) * 6.6, 12 * k)));
    return {
      node: svgEl(doc, 'g', { class: 'pz-scale-tok' }, [img, text]),
      move(x) {
        placeImage(img, x + b[0] * k, FLOOR - (FLOOR - b[1]) * k, b[2] * k);
        text.setAttribute('x', f(x));
      },
    };
  }
  const top = FLOOR - hgt;
  const neck = svgEl(doc, 'path', { class: 'pz-scale-brassfill' });
  const knob = svgEl(doc, 'circle', { class: 'pz-scale-brassfill', cy: f(top - 4.6), r: '2.7' });
  const body = svgEl(doc, 'path', { class: 'pz-scale-brassfill' });
  setAttrs(text, Object.assign({ y: f(FLOOR - hgt / 2 + 2.4) }, squeeze(emWidth(label) * 6.6, 13.4)));
  return {
    node: svgEl(doc, 'g', { class: 'pz-scale-tok' }, [neck, knob, body, text]),
    move(x) {
      neck.setAttribute('d', 'M' + f(x - 2) + ' ' + f(top) + 'v-3.2h4v3.2z');
      knob.setAttribute('cx', f(x));
      body.setAttribute('d', 'M' + f(x - 8) + ' ' + FLOOR + 'L' + f(x - 7) + ' ' + f(top + 2.5) + 'Q' + f(x - 7) + ' ' + f(top) + ' ' + f(x - 4.5) + ' ' + f(top) +
        'H' + f(x + 4.5) + 'Q' + f(x + 7) + ' ' + f(top) + ' ' + f(x + 7) + ' ' + f(top + 2.5) + 'L' + f(x + 8) + ' ' + FLOOR + 'Z');
      text.setAttribute('x', f(x));
    },
  };
}

// 잴 것(붉은 환, 그림이 있으면 검은콩 무더기)
function subjectToken(doc, url) {
  if (url) {
    const b = PROP_RIG.prop_beans.box;
    const img = imageEl(doc, url);
    return { node: svgEl(doc, 'g', { class: 'pz-scale-tok' }, [img]), move(x) { placeImage(img, x + b[0], b[1], b[2]); } };
  }
  const ball = svgEl(doc, 'circle', { class: 'pz-scale-pillred', cy: f(FLOOR - 7.4), r: '7.4' });
  const shine = svgEl(doc, 'path', { class: 'pz-scale-pillshine' });
  return {
    node: svgEl(doc, 'g', { class: 'pz-scale-tok' }, [ball, shine]),
    move(x) {
      ball.setAttribute('cx', f(x));
      shine.setAttribute('d', 'M' + f(x - 4.6) + ' ' + f(FLOOR - 9.4) + 'A5.4 5.4 0 0 1 ' + f(x - 0.8) + ' ' + f(FLOOR - 12.6));
    },
  };
}

// 한 접시의 추를 올린 순서대로 늘어놓는다. 옮겨 단 노드는 떠오르는 움직임(pz-scale-tok-in)을 다시 탄다.
function layTokens(host, tokens) {
  const k = tokens.length;
  const xs = rowXs(k, k <= 4 ? 17.5 : 60 / (k - 1));
  tokens.forEach((tk, i) => { tk.move(xs[i]); host.appendChild(tk.node); });
}

// 번호 붙은 알 k개를 접시에 쌓는 자리. vial: 그린 병(6차)은 누운 병이라 둥근 환보다 납작하다 —
// 병 너비를 환 지름의 1.5배로 잡고, 한 줄에 셋씩 쌓는다
function pillHeap(k, vial) {
  const r = k <= 4 ? 7.2 : k <= 9 ? 6.3 : 5.5;
  const vs = vial ? (3 * r) / 0.95 : 0;           // 병 캔버스 한 변(병 너비 ≈ 캔버스의 95%)
  const vh = vs * 0.4;                            // 병의 높이(캔버스의 약 40%)
  const step = vial ? vs * 0.95 + 0.8 : 2 * r + 0.8;
  const spots = [];
  let width = Math.max(1, Math.floor(70 / step));
  for (let row = 0; spots.length < k; row += 1) {
    const y = vial ? FLOOR - vh / 2 - row * vh * 0.92 : FLOOR - r - row * r * 1.74;
    rowXs(Math.min(width, k - spots.length), step).forEach((x) => spots.push([x, y]));
    width = Math.max(1, width - 1);
  }
  return { r, vs, vh, spots };
}

// 번호 붙은 알(그림이 있으면 누운 병)
function pillToken(doc, num, url) {
  const text = svgEl(doc, 'text', { class: 'pz-scale-pill-num' + (url ? ' pz-scale-pill-num-art' : '') });
  text.textContent = String(num);
  const body = url ? imageEl(doc, url) : svgEl(doc, 'circle', { class: 'pz-scale-pillplain' });
  const node = svgEl(doc, 'g', { class: 'pz-scale-tok' }, [body, text]);
  const b = PROP_RIG.prop_vial.box;
  let ring = null;
  return {
    node,
    // red: 가려낸 하나(붉게, 그린 병은 붉은 테를 두른다)
    move(x, y, heap, red) {
      if (url) {
        const k = heap.vs / b[2];
        placeImage(body, x + b[0] * k, y + b[1] * k, b[2] * k);
        if (red && !ring) ring = node.insertBefore(svgEl(doc, 'ellipse', { class: 'pz-scale-pickring' }), body);
        if (ring) setAttrs(ring, { cx: f(x), cy: f(y), rx: f(heap.vs * 0.55), ry: f(heap.vh * 0.75) });
      } else setAttrs(body, { class: red ? 'pz-scale-pillred' : 'pz-scale-pillplain', cx: f(x), cy: f(y), r: f(heap.r) });
      setAttrs(text, { x: f(x), y: f(y + heap.r * 0.36), 'font-size': f(heap.r * 1.04) });
    },
  };
}

// 이름표(무대 오른쪽 종이쪽지)의 글 한두 줄. spans: 미리 만들어 둔 tspan 둘
function writeSlip(spans, label) {
  const lines = twoLines(label);
  const size = lines.length > 1 ? 9 : 10;
  spans.forEach((span, i) => {
    const line = lines[i] || '';
    span.textContent = line;
    setAttrs(span, Object.assign({ x: '268', y: lines.length > 1 ? (i === 0 ? '159.6' : '171.4') : '165.6', 'font-size': String(size) }, squeeze(emWidth(line) * size, 68)));
  });
}

// 조작부의 황동 추(그림이 있으면 그린 추를 무게만큼 줄여서)
function padWeightSvg(t, A) {
  if (A && A.prop_weight) {
    const size = 40 * (0.72 + 0.28 * t);
    const b = PROP_RIG.prop_weight.box;
    return '<svg class="pz-scale-weight-art" viewBox="0 0 40 40" aria-hidden="true">' +
      propImage(A.prop_weight, 20 - size / 2, 38.5 - size * (FLOOR - b[1]) / b[2], size) + '</svg>';
  }
  const hgt = 13 + 13 * t;
  const top = 37 - hgt;
  return '<svg class="pz-scale-weight-art" viewBox="0 0 40 40" aria-hidden="true">' +
    '<circle class="pz-scale-brassfill" cx="20" cy="' + f(top - 6.4) + '" r="3.8"/>' +
    '<path class="pz-scale-brassfill" d="M17.2 ' + f(top) + 'v-4h5.6v4z"/>' +
    '<path class="pz-scale-brassfill" d="M6.5 37L8 ' + f(top + 4) + 'Q8 ' + f(top) + ' 12 ' + f(top) + 'H28Q32 ' + f(top) + ' 32 ' + f(top + 4) + 'L33.5 37Z"/>' +
    '<path class="pz-scale-cut" d="M9 ' + f(top + 5.5) + 'H31M7.6 33.6H32.4"/>' +
    '</svg>';
}

// 조작부의 시료 그릇(그림이 있으면 무대와 같은 종지 · 같은 물)
function padBowlSvg(A) {
  if (A) return '<svg class="pz-scale-bowl-art" data-art="" viewBox="98 122 124 66" aria-hidden="true">' + rigImage(A, 'prop_bowl') + liquidArt() + '</svg>';
  return '<svg class="pz-scale-bowl-art" viewBox="0 0 64 44" aria-hidden="true">' +
    '<ellipse class="pz-scale-porc-in" cx="32" cy="13" rx="27" ry="6.4"/>' +
    '<ellipse class="pz-scale-liquid" cx="32" cy="14.4" rx="22.5" ry="4.5"/>' +
    '<path class="pz-scale-porc" d="M5 13A27 6.4 0 0 0 59 13C58 27 51 36 42 39H22C13 36 6 27 5 13Z"/>' +
    '<path class="pz-scale-porc-band" d="M9.6 22Q32 30 54.4 22"/>' +
    '<path class="pz-scale-porc" d="M22 39H42L41 42.5H23Z"/>' +
    '</svg>';
}

// 담가 본 비녀의 빛(그릇마다 남는 작은 기록)
function padProbeSvg() {
  return '<svg class="pz-scale-probe" viewBox="0 0 56 10" aria-hidden="true">' +
    '<circle class="pz-scale-silver" cx="5" cy="5" r="3.8"/>' +
    '<path class="pz-scale-silver" d="M8.4 3.2L52 4.2Q54.4 5 52 5.8L8.4 6.8Z"/>' +
    '<path class="pz-scale-tint" d="M33 3.76L52 4.2Q54.4 5 52 5.8L33 6.24Z"/>' +
    '</svg>';
}

// ─────────────────────────────────────────────────────────────────────────────
// mount
// ─────────────────────────────────────────────────────────────────────────────

export function mount(ctx) {
  const config = isObj(ctx.config) ? ctx.config : {};
  const stageHost = ctx.stage;
  const padHost = ctx.pad;
  const doc = stageHost.ownerDocument;
  const win = doc.defaultView;
  const phases = phasesOf(config);
  const unit = isText(config.unit) ? config.unit : '';
  const reduced = !!ctx.reducedMotion || !!(win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)').matches);

  // idx: 지금 단계 · done: 이 단계의 조작이 끝남 · closing: 마지막 단계 뒤의 0.6초 · solved: ctx.solved() 호출됨
  const S = { idx: -1, done: false, closing: false, solved: false, dead: false, fast: false };
  const timers = new Set();
  const anims = new Set();
  const offs = [];
  let raf = 0;
  let observer = null;
  let phaseApi = null;

  // ── 공용 도우미 ──
  const sfx = (name) => { try { if (ctx.audio && typeof ctx.audio.sfx === 'function') ctx.audio.sfx(name); } catch (e) { /* 소리는 없어도 된다 */ } };
  const hap = (kind) => { try { if (ctx.haptics && typeof ctx.haptics[kind] === 'function') ctx.haptics[kind](); } catch (e) { /* 떨림은 없어도 된다 */ } };
  const say = (text) => { try { if (text && typeof ctx.say === 'function') ctx.say(text); } catch (e) { /* 독백 영역이 없어도 된다 */ } };
  // 머리줄의 '손이 할 일' 한 줄(셸이 받아 준다 — 없어도 된다). 손놀림이 바뀔 때만 보낸다. 첫 줄은 설정의 guide 가 앞선다.
  let guided = '';
  const guide = (text) => {
    if (text === guided) return;
    const first = !guided;
    guided = text;
    if (ctx.guide && !(first && isText(config.guide))) ctx.guide(text);
  };
  const still = () => reduced || S.fast;

  function later(fn, ms) {
    if (S.dead) return 0;
    if (S.fast) { fn(); return 0; }
    const id = win.setTimeout(() => {
      timers.delete(id);
      if (!S.dead) fn();
    }, ms);
    timers.add(id);
    return id;
  }
  function dropTimers() {
    timers.forEach((id) => win.clearTimeout(id));
    timers.clear();
  }
  function frame(now) {
    raf = 0;
    if (S.dead) return;
    anims.forEach((step) => { if (step(now) === false) anims.delete(step); });
    if (anims.size && !raf) raf = win.requestAnimationFrame(frame);
  }
  function animate(step) {
    anims.add(step);
    if (!raf) raf = win.requestAnimationFrame(frame);
  }
  function on(target, type, fn, opts) {
    target.addEventListener(type, fn, opts);
    offs.push(() => target.removeEventListener(type, fn, opts));
  }
  function h(tag, cls, text) {
    const node = doc.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }
  // 달라진 것만 쓴다 — 같은 값을 다시 쓰면 브라우저가 스타일을 또 잰다
  function flag(node, name, value) {
    const next = value === false || value === null || value === undefined || value === '' ? null : value === true ? '1' : String(value);
    if (node.getAttribute(name) === next) return;
    if (next === null) node.removeAttribute(name);
    else node.setAttribute(name, next);
  }
  function setText(node, text) { if (node.textContent !== text) node.textContent = text; }
  // 켜져 있던 움직임을 처음부터 다시 돌린다(꺼져 있었으면 강제로 다시 재지 않는다)
  function replay(node, name) {
    if (node.hasAttribute(name)) {
      node.removeAttribute(name);
      void node.getBoundingClientRect();
    }
    node.setAttribute(name, '1');
  }
  // 그림 마크업 → 노드. 짓는 순간(mount · 단계가 열릴 때)에만 쓴다. 그 뒤로는 만든 노드의 글자 · 속성 · transform만 고친다.
  function stamp(markup) {
    const tpl = doc.createElement('template');
    tpl.innerHTML = markup;
    return doc.importNode(tpl.content, true);
  }
  // 누름 → 뗌이 같은 자리에서 끝났을 때만 fn. 포인터를 붙잡아 손가락이 미끄러져도 놓치지 않는다.
  function tap(node, fn) {
    let pid = null;
    on(node, 'pointerdown', (e) => {
      if (pid !== null || (e.pointerType === 'mouse' && e.button > 0)) return;
      pid = e.pointerId;
      try { node.setPointerCapture(pid); } catch (err) { /* 붙잡지 못해도 진행 */ }
      flag(node, 'data-press', true);
      e.preventDefault();
    });
    const end = (e, fire) => {
      if (pid === null || e.pointerId !== pid) return;
      try { node.releasePointerCapture(pid); } catch (err) { /* 이미 놓였다 */ }
      pid = null;
      flag(node, 'data-press', false);
      if (!fire || S.dead) return;
      const r = node.getBoundingClientRect();
      const slop = 12;
      if (e.clientX >= r.left - slop && e.clientX <= r.right + slop && e.clientY >= r.top - slop && e.clientY <= r.bottom + slop) fn();
    };
    on(node, 'pointerup', (e) => end(e, true));
    on(node, 'pointercancel', (e) => end(e, false));
    on(node, 'keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (!S.dead) fn(); }
    });
  }
  function button(label, kind) {
    const b = h('button', 'pz-scale-btn');
    b.type = 'button';
    flag(b, 'data-kind', kind || 'main');
    b.appendChild(h('span', 'pz-scale-btn-text', label));
    return b;
  }
  function shake(node) {
    if (still()) return;
    replay(node, 'data-shake');
    later(() => flag(node, 'data-shake', false), 460);
  }
  // 자리를 옮긴 노드들을 옛 자리에서 새 자리로 미끄러뜨린다(FLIP, transform만). 읽기와 쓰기를 모아 한 번씩만 재게 한다.
  function glide(firsts) {
    firsts.forEach((first, node) => { node.style.transition = 'none'; node.style.transform = ''; });
    if (!still()) {
      const moves = [];
      firsts.forEach((first, node) => {
        const last = node.getBoundingClientRect();
        const dx = first.left + first.width / 2 - (last.left + last.width / 2);
        const dy = first.top + first.height / 2 - (last.top + last.height / 2);
        if (Math.abs(dx) >= 0.5 || Math.abs(dy) >= 0.5) moves.push([node, dx, dy]);
      });
      moves.forEach((m) => { m[0].style.transform = 'translate(' + f(m[1]) + 'px,' + f(m[2]) + 'px)'; });
      if (moves.length) void moves[0][0].offsetWidth;
      moves.forEach((m) => { m[0].style.transition = ''; m[0].style.transform = ''; });
    }
    firsts.forEach((first, node) => { node.style.transition = ''; });
  }

  // ── stage (보는 화면) ──
  const stageRoot = h('div', 'pz-scale-stage');
  flag(stageRoot, 'data-still', reduced);
  const capEl = h('div', 'pz-scale-cap');
  const capText = h('span', 'pz-scale-cap-text');
  const pipsEl = h('div', 'pz-scale-pips');
  capEl.appendChild(capText);
  capEl.appendChild(pipsEl);
  const viewEl = h('div', 'pz-scale-view');
  // 도구 누끼(6차): 묶음의 그림이 다 등록되어 있으면 그 장면을 그림으로 그린다. 시약은 은이 검게 죽는 반응만 그림이 있다.
  const propUrl = (id) => { try { return ctx.art && typeof ctx.art.prop === 'function' ? String(ctx.art.prop(id) || '') : ''; } catch (e) { return ''; } };
  const PROPS = {};
  Object.keys(PROP_RIG).forEach((id) => { PROPS[id] = propUrl(id); });
  const setOn = (name) => PROP_SETS[name].every((id) => !!PROPS[id]);
  const reagentCfg = isObj(config.reagent) && Array.isArray(config.reagent.samples) ? config.reagent.samples : [];
  const ART = {
    reagent: setOn('reagent') && reagentCfg.every((x) => x && (x.reaction === 'none' || x.reaction === 'black')) ? PROPS : null,
    balance: setOn('balance') ? PROPS : null,
    tokens: { prop_weight: setOn('balance') ? PROPS.prop_weight : '', prop_beans: setOn('beans') ? PROPS.prop_beans : '', prop_vial: setOn('vial') ? PROPS.prop_vial : '' },
  };
  const hasMix = isObj(config.mix);
  viewEl.appendChild(stamp('<svg class="pz-scale-svg" viewBox="0 0 320 200" preserveAspectRatio="xMidYMid meet" aria-hidden="true">' +
    reagentMarkup(ART.reagent) + (hasMix ? mixMarkup(setOn('reagent') ? PROPS : null) : '') + balanceMarkup(ART.balance) + '</svg>'));
  const svg = viewEl.firstChild;
  const vignette = h('div', 'pz-scale-vignette');
  stageRoot.appendChild(capEl);
  stageRoot.appendChild(viewEl);
  stageRoot.appendChild(vignette);
  stageHost.appendChild(stageRoot);

  const sceneEls = { reagent: svg.querySelector('[data-scene="reagent"]'), mix: svg.querySelector('[data-scene="mix"]'), balance: svg.querySelector('[data-scene="balance"]') };
  const pinEl = svg.querySelector('.pz-scale-pin');
  const tintEls = svg.querySelectorAll('.pz-scale-pin .pz-scale-tint, .pz-scale-pin .pz-scale-tint-art');
  const rippleEl = svg.querySelector('.pz-scale-ripple');
  const slipEl = svg.querySelector('.pz-scale-slip');
  const slipLines = tspans(svg.querySelector('.pz-scale-slip-text'));
  const stageLiq = svg.querySelector('[data-scene="reagent"] .pz-scale-liquid-art');
  const beamEl = svg.querySelector('.pz-scale-beam');
  const zeroEl = svg.querySelector('.pz-scale-zero');
  const panEls = { left: svg.querySelector('.pz-scale-pan[data-side="left"]'), right: svg.querySelector('.pz-scale-pan[data-side="right"]') };
  const loadEls = { left: panEls.left.querySelector('.pz-scale-load'), right: panEls.right.querySelector('.pz-scale-load') };
  const panLabels = { left: panEls.left.querySelector('.pz-scale-pan-label'), right: panEls.right.querySelector('.pz-scale-pan-label') };

  // 이름표의 두 줄
  function tspans(text) {
    return [0, 1].map(() => text.appendChild(doc.createElementNS(SVGNS, 'tspan')));
  }

  phases.forEach(() => pipsEl.appendChild(h('i', 'pz-scale-pip')));
  flag(pipsEl, 'data-single', phases.length < 2);

  function showScene(name) {
    flag(sceneEls.reagent, 'data-on', name === 'reagent');
    if (sceneEls.mix) flag(sceneEls.mix, 'data-on', name === 'mix');
    flag(sceneEls.balance, 'data-on', name === 'balance');
  }
  // 앞 단계가 접시에 남긴 것을 걷는다
  function clearLoads() { loadEls.left.textContent = ''; loadEls.right.textContent = ''; }
  function setCaption(text, engraved) {
    setText(capText, text);
    flag(capEl, 'data-engraved', !!engraved);
    replay(capEl, 'data-in');
  }
  function setPips() {
    Array.prototype.forEach.call(pipsEl.children, (pip, i) => {
      flag(pip, 'data-state', i < S.idx || (i === S.idx && S.done) ? 'done' : i === S.idx ? 'now' : 'todo');
    });
  }

  // 저울대: 각도(도). 양수면 오른쪽 접시가 내려간다. 접시는 늘 수평을 지킨다.
  const beam = { a: 0, v: 0, target: 0, last: 0, running: false };
  function drawBeam() {
    const rad = beam.a * Math.PI / 180;
    const dx = ARM * Math.cos(rad);
    const dy = ARM * Math.sin(rad);
    beamEl.setAttribute('transform', 'rotate(' + f(beam.a) + ' ' + PIVOT_X + ' ' + PIVOT_Y + ')');
    panEls.left.setAttribute('transform', 'translate(' + f(PIVOT_X - dx) + ' ' + f(PIVOT_Y - dy) + ')');
    panEls.right.setAttribute('transform', 'translate(' + f(PIVOT_X + dx) + ' ' + f(PIVOT_Y + dy) + ')');
  }
  function beamStep(now) {
    if (!beam.last) beam.last = now;
    const dt = Math.min(0.048, Math.max(0, (now - beam.last) / 1000)) / 3;
    beam.last = now;
    for (let i = 0; i < 3; i += 1) {
      beam.v += (-38 * (beam.a - beam.target) - 3.1 * beam.v) * dt;
      beam.a += beam.v * dt;
    }
    if (Math.abs(beam.a - beam.target) < 0.03 && Math.abs(beam.v) < 0.08) {
      beam.a = beam.target;
      beam.v = 0;
      beam.running = false;
      drawBeam();
      return false;
    }
    drawBeam();
    return true;
  }
  function setBeam(target, kick) {
    beam.target = target;
    if (still()) {
      beam.a = target;
      beam.v = 0;
      beam.running = false;
      anims.delete(beamStep);
      drawBeam();
      return;
    }
    if (kick) beam.v += kick;
    if (!beam.running) {
      beam.running = true;
      beam.last = 0;
      animate(beamStep);
    }
  }
  drawBeam();

  // ── pad (조작부) ──
  const padRoot = h('div', 'pz-scale-pad');
  flag(padRoot, 'data-still', reduced);
  padHost.appendChild(padRoot);

  function layout() {
    if (S.dead) return;
    const r = padHost.getBoundingClientRect();
    const w = r.width || 320;
    const hgt = r.height || 290;
    const u = Math.max(0.94, Math.min(1.34, Math.min(w / 320, hgt / 292)));
    padRoot.style.setProperty('--pz-scale-u', f(u));
    flag(padRoot, 'data-short', hgt < 330);
    if (phaseApi && phaseApi.layout) phaseApi.layout();
  }

  // ─────────────────────────────────────────────────────────────────────────
  // (가) reagent — 은비녀를 그릇마다 담가 본다
  // ─────────────────────────────────────────────────────────────────────────
  function mountReagent(wrap) {
    const R = config.reagent;
    const samples = (Array.isArray(R.samples) ? R.samples : []).filter(isObj).slice(0, 4);
    const answer = new Set(Array.isArray(R.answer) ? R.answer : []);
    const toolLabel = isObj(R.tool) && isText(R.tool.label) ? R.tool.label : '은비녀';
    const target = has(R, 'answerReaction') && DEAD[R.answerReaction] ? R.answerReaction : 'black';
    const st = { dipped: new Set(), marked: new Set(), current: '', dipping: false, queued: '', wrong: 0 };
    const WRONG = ['표시가 은의 빛과 맞지 않는다. 은은 거짓말을 하지 않는다.', '틀린 것은 은이 아니라 내 표시다. 비녀 끝을 다시 본다.'];
    const nodes = new Map();
    const bowlArt = stamp(padBowlSvg(ART.reagent) + padProbeSvg());

    showScene('reagent');
    guide('그릇을 하나씩 눌러 ' + josa(toolLabel, '을', '를') + ' 담근다');
    setCaption(josa(toolLabel, '을', '를') + ' 그릇마다 담가 본다.', false);

    wrap.appendChild(h('p', 'pz-scale-prompt', isText(R.prompt) ? R.prompt : ''));
    // 표시 도장의 글자: 기본 '독'. 독이 '든' 것이 아닌 것(피)을 가릴 때는 본 대로 적는다(예: '검다').
    const markText = isText(R.mark) ? R.mark.trim() : '독';
    const bowls = h('div', 'pz-scale-bowls');
    bowls.style.setProperty('--pz-scale-n', String(Math.max(1, samples.length)));
    samples.forEach((s) => {
      const cell = h('div', 'pz-scale-sample');
      flag(cell, 'data-tint', isText(s.tint) ? s.tint : false);
      const bowl = h('button', 'pz-scale-bowl');
      bowl.type = 'button';
      bowl.setAttribute('aria-label', josa(s.label, '에', '에') + ' ' + josa(toolLabel, '을', '를') + ' 담근다');
      bowl.appendChild(bowlArt.cloneNode(true));
      const name = h('span', 'pz-scale-sample-label', s.label);
      const poison = h('button', 'pz-scale-poison');
      poison.type = 'button';
      poison.setAttribute('aria-label', s.label + ' — ' + (markText === '독' ? '독이 든 그릇으로 표시' : '‘' + markText + '’로 표시'));
      poison.setAttribute('aria-pressed', 'false');
      const seal = h('span', 'pz-scale-seal', markText);
      if (Array.from(markText).length > 1) seal.setAttribute('data-wide', '');
      poison.appendChild(seal);
      cell.appendChild(bowl);
      cell.appendChild(name);
      cell.appendChild(poison);
      bowls.appendChild(cell);
      nodes.set(s.id, { cell, poison, probeTint: bowl.querySelector('.pz-scale-tint') });
      tap(bowl, () => dipTap(s));
      tap(poison, () => toggle(s));
    });
    wrap.appendChild(bowls);
    const actions = h('div', 'pz-scale-actions');
    const commitBtn = button('가려냈다');
    actions.appendChild(commitBtn);
    wrap.appendChild(actions);
    tap(commitBtn, commit);

    function sync() {
      samples.forEach((s) => {
        const n = nodes.get(s.id);
        const dipped = st.dipped.has(s.id);
        flag(n.cell, 'data-dipped', dipped);
        flag(n.cell, 'data-marked', st.marked.has(s.id));
        flag(n.cell, 'data-current', st.current === s.id);
        flag(n.probeTint, 'data-reaction', dipped ? s.reaction : false);
        n.poison.setAttribute('aria-pressed', st.marked.has(s.id) ? 'true' : 'false');
      });
    }
    function setTint(reaction) {
      Array.prototype.forEach.call(tintEls, (node) => flag(node, 'data-reaction', reaction && reaction !== 'none' ? reaction : false));
    }
    function stageSample(s) {
      if (stageLiq) flag(stageLiq, 'data-tint', isText(s.tint) ? s.tint : false);
      writeSlip(slipLines, s.label);
      flag(slipEl, 'data-on', true);
    }
    function pinDown(down) { flag(pinEl, 'data-down', down && !still()); }
    function ripple() {
      if (!still()) replay(rippleEl, 'data-on');
    }

    function dipTap(s) {
      if (S.done) return;
      if (st.dipping) { st.queued = s.id; hap('tick'); return; }
      startDip(s);
    }
    function startDip(s) {
      st.dipping = true;
      st.current = s.id;
      sync();
      setTint('none');
      stageSample(s);
      hap('light');
      sfx('tick');
      pinDown(true);
      later(() => {
        sfx('water');
        ripple();
        later(() => {
          setTint(s.reaction);
          pinDown(false);
          later(() => finishDip(s), 430);
        }, 300);
      }, 340);
    }
    function finishDip(s) {
      if (s.reaction !== 'none') { sfx('glass'); hap('medium'); }
      say(s.note);
      st.dipped.add(s.id);
      st.dipping = false;
      if (st.dipped.size >= samples.length) guide('변한 그릇에 표시하고 아래 단추를 누른다');
      sync();
      const next = st.queued;
      st.queued = '';
      if (next && next !== s.id && !S.done) {
        const q = samples.filter((x) => x.id === next)[0];
        if (q) startDip(q);
      }
    }
    function toggle(s) {
      if (S.done) return;
      if (!st.dipped.has(s.id)) { say('담가 보기 전에는 알 수 없다.'); hap('tick'); return; }
      if (st.marked.has(s.id)) { st.marked.delete(s.id); sfx('tick'); hap('tick'); } else { st.marked.add(s.id); sfx('seal'); hap('light'); }
      sync();
    }
    function commit() {
      if (S.done) return;
      if (st.dipped.size < samples.length) { say('아직 담가 보지 않은 그릇이 있다.'); hap('tick'); sfx('tick'); return; }
      if (!st.marked.size) { say('표시한 그릇이 없다. ' + DEAD[target] + ' 그릇에 표시를 남긴다.'); hap('tick'); sfx('tick'); return; }
      const right = st.marked.size === answer.size && Array.from(st.marked).every((id) => answer.has(id));
      if (!right) {
        if (typeof ctx.mistake === 'function') ctx.mistake();
        sfx('fail');
        hap('error');
        shake(bowls);
        say(WRONG[st.wrong % WRONG.length]);
        st.wrong += 1;
        return;
      }
      sfx('success');
      hap('success');
      flag(wrap, 'data-solved', true);
      setCaption(DEAD[target] + ' 그릇은 ' + josa(countWord(answer.size), '이다', '다'), true);
      say('은의 빛과 내 표시가 같다.');
      completePhase();
    }
    function solve() {
      st.dipping = false;
      st.queued = '';
      samples.forEach((s) => st.dipped.add(s.id));
      st.marked = new Set(answer);
      const shown = samples.filter((s) => answer.has(s.id)).pop() || samples[samples.length - 1];
      if (shown) {
        st.current = shown.id;
        stageSample(shown);
        setTint(shown.reaction);
      }
      pinDown(false);
      sync();
      commit();
    }
    sync();
    return { solve };
  }

  // ─────────────────────────────────────────────────────────────────────────
  // (가-2) mix — 병을 한 사발에 붓고 은수저를 담근다
  // ─────────────────────────────────────────────────────────────────────────
  function mountMix(wrap) {
    const M = config.mix;
    const sources = (Array.isArray(M.sources) ? M.sources : []).filter(isObj).slice(0, 3);
    const answer = new Set(Array.isArray(M.answer) ? M.answer : []);
    const toolLabel = isObj(M.tool) && isText(M.tool.label) ? M.tool.label : '은수저';
    const target = has(M, 'reaction') && DEAD[M.reaction] ? M.reaction : 'black';
    const sc = sceneEls.mix;
    const spoon = sc.querySelector('.pz-scale-spoon');
    const tints = sc.querySelectorAll('.pz-scale-spoon-tint');
    const liq = sc.querySelector('.pz-scale-mixliq');
    const stream = sc.querySelector('.pz-scale-stream');
    const rip = sc.querySelector('.pz-scale-ripple');
    const slip = sc.querySelector('.pz-scale-slip');
    const slipLns = tspans(sc.querySelector('.pz-scale-slip-text'));
    const st = { poured: [], dipping: false, pouring: false, tries: 0 };
    const nodes = new Map();
    const flaskArt = stamp(padFlaskSvg());

    showScene('mix');
    guide('병을 눌러 사발에 붓고, 아래 단추로 담근다');
    setCaption('병을 사발에 붓고 ' + josa(toolLabel, '을', '를') + ' 담근다.', false);
    wrap.appendChild(h('p', 'pz-scale-prompt', isText(M.prompt) ? M.prompt : ''));
    const row = h('div', 'pz-scale-bowls pz-scale-flasks');
    row.style.setProperty('--pz-scale-n', String(Math.max(1, sources.length)));
    sources.forEach((x) => {
      const cell = h('div', 'pz-scale-sample');
      flag(cell, 'data-tint', TINTS.indexOf(x.tint) >= 0 ? x.tint : 'clear');
      // 병 그림과 그 아래 이름이 한 단추다 — 이름을 눌러도 붓는다
      const b = h('button', 'pz-scale-bowl');
      b.type = 'button';
      b.setAttribute('aria-label', josa(x.label, '을', '를') + ' 사발에 붓는다');
      const shelf = h('span', 'pz-scale-flask-shelf');
      shelf.appendChild(flaskArt.cloneNode(true));
      b.appendChild(shelf);
      b.appendChild(h('span', 'pz-scale-sample-label', x.label));
      cell.appendChild(b);
      row.appendChild(cell);
      nodes.set(x.id, { cell, b });
      tap(b, () => pour(x));
    });
    wrap.appendChild(row);
    const actions = h('div', 'pz-scale-actions');
    const dipBtn = button(josa(toolLabel, '을', '를') + ' 담근다');
    actions.appendChild(dipBtn);
    tap(dipBtn, dip);
    let emptyBtn = null;
    if (sources.length > answer.size) {
      emptyBtn = button('사발을 비운다', 'ghost');
      actions.insertBefore(emptyBtn, dipBtn);
      tap(emptyBtn, () => { if (!S.done && !st.dipping && !st.pouring && st.poured.length) { empty(); sfx('water'); hap('tick'); } });
    }
    wrap.appendChild(actions);

    function mixTint() {
      if (!st.poured.length) return '';
      const ts = st.poured.map((id) => { const x = sources.filter((y) => y.id === id)[0]; return x && TINTS.indexOf(x.tint) >= 0 ? x.tint : 'clear'; });
      return ts.length > 1 ? 'blend' : ts[0];
    }
    function sync() {
      sources.forEach((x) => flag(nodes.get(x.id).cell, 'data-poured', st.poured.indexOf(x.id) >= 0));
      flag(liq, 'data-tint', mixTint());
      flag(dipBtn, 'data-dim', !st.poured.length);
      if (emptyBtn) flag(emptyBtn, 'data-dim', !st.poured.length);
    }
    function label(text) {
      writeSlip(slipLns, text);
      flag(slip, 'data-on', true);
    }
    function ripple() {
      if (!still()) replay(rip, 'data-on');
    }
    function setSpoon(reaction) { Array.prototype.forEach.call(tints, (n) => flag(n, 'data-reaction', reaction && reaction !== 'none' ? reaction : false)); }
    function empty() {
      st.poured = [];
      flag(liq, 'data-silt', false);
      setSpoon('none');
      flag(slip, 'data-on', false);
      sync();
    }
    function pour(x) {
      if (S.done || st.dipping || st.pouring) return;
      if (st.poured.indexOf(x.id) >= 0) { say('그 병은 이미 부었다.'); hap('tick'); return; }
      st.pouring = true;
      setSpoon('none');
      flag(stream, 'data-tint', TINTS.indexOf(x.tint) >= 0 ? x.tint : 'clear');
      flag(stream, 'data-on', !still());
      sfx('water');
      hap('light');
      later(() => {
        st.poured.push(x.id);
        flag(stream, 'data-on', false);
        ripple();
        label(st.poured.length > 1 ? '섞은 물' : x.label);
        sync();
        say(x.note);
        st.pouring = false;
      }, 620);
    }
    function dip() {
      if (S.done || st.dipping || st.pouring) return;
      if (!st.poured.length) { say('사발이 비어 있다. 먼저 병을 붓는다.'); hap('tick'); sfx('tick'); return; }
      st.dipping = true;
      setSpoon('none');
      flag(spoon, 'data-down', !still());
      hap('light');
      sfx('tick');
      later(() => { sfx('water'); ripple(); say('하나. 둘. 셋.'); }, 340);
      later(() => {
        const extra = st.poured.some((id) => !answer.has(id));
        const full = Array.from(answer).every((id) => st.poured.indexOf(id) >= 0);
        const dead = full && !extra;
        setSpoon(dead ? target : 'none');
        flag(spoon, 'data-down', false);
        later(() => {
          st.dipping = false;
          if (dead) { death(); return; }
          if (extra) {
            if (typeof ctx.mistake === 'function') ctx.mistake();
            sfx('fail');
            hap('error');
            shake(row);
            say('엉뚱한 병이 섞였다. 사발을 비운다.');
            empty();
            return;
          }
          st.tries += 1;
          sfx('glass');
          hap('tick');
          say(M.aloneNote);
        }, 560);
      }, 1700);
    }
    function death() {
      flag(liq, 'data-silt', true);
      flag(liq, 'data-tint', 'ash');
      flag(stageRoot, 'data-dead', !still() ? 'on' : 'still');
      try { if (ctx.audio && typeof ctx.audio.hush === 'function') ctx.audio.hush(4.2); } catch (e) { /* 소리 없음 */ }
      sfx('sting');
      hap('heavy');
      flag(wrap, 'data-solved', true);
      setCaption(isText(M.deadCaption) ? M.deadCaption : josa(toolLabel, '이', '가') + ' ' + DEAD_END[target], true);
      say(M.deadNote);
      completePhase(2400);
    }
    function solve() {
      st.dipping = false;
      st.pouring = false;
      st.poured = sources.filter((x) => answer.has(x.id)).map((x) => x.id);
      label('섞은 물');
      sync();
      setSpoon(target);
      flag(spoon, 'data-down', false);
      death();
    }
    empty();
    return { solve };
  }

  // ─────────────────────────────────────────────────────────────────────────
  // (나) balance — 추를 올려 수평을 잡는다
  // ─────────────────────────────────────────────────────────────────────────
  function mountBalance(wrap) {
    const B = config.balance;
    const subject = isObj(B.subject) ? B.subject : { label: '', weight: 0 };
    const both = B.bothPans === true;
    const weights = (Array.isArray(B.weights) ? B.weights : []).filter(isObj).slice(0, 6);
    const byId = new Map();
    weights.forEach((w) => byId.set(w.id, w));
    const sorted = weights.map((w) => w.value).sort((a, b) => a - b);
    const lo = sorted[0] || 0;
    const hi = sorted[sorted.length - 1] || 1;
    const tall = (w) => (hi > lo ? (w.value - lo) / (hi - lo) : 0.5);
    const order = { left: [], right: [] };     // 접시에 올린 순서
    const place = new Map();                   // 추 id → 'tray' | 'left' | 'right'
    const tokens = new Map();                  // 추 id → 조작부의 추
    const onPan = new Map();                   // 추 id → 무대 접시 위의 추
    const slots = new Map();
    let lastSign = 0;
    let rects = null;                          // 끄는 동안의 접시 · 상자 자리(한 번만 잰다)
    let overAt = '';

    showScene('balance');
    clearLoads();
    guide('추를 끌어 접시에 올려 수평을 잡는다');
    setCaption(subject.label + '의 무게를 단다.', false);
    panLabels.left.textContent = subject.label;
    if (emWidth(subject.label) * 8.6 > 100) { panLabels.left.setAttribute('textLength', '100'); panLabels.left.setAttribute('lengthAdjust', 'spacingAndGlyphs'); } else panLabels.left.removeAttribute('textLength');
    panLabels.right.textContent = '';

    wrap.appendChild(h('p', 'pz-scale-prompt', both ? '추를 짚으면 접시로 옮겨 간다. 양쪽 어디에나 올릴 수 있다.' : '추를 짚으면 오른쪽 접시로 옮겨 간다. 왼쪽은 잴 것의 자리다.'));
    const pans = h('div', 'pz-scale-pans');
    const zones = {};
    const zoneSlots = {};
    ['left', 'right'].forEach((side) => {
      const zone = h('div', 'pz-scale-zone');
      flag(zone, 'data-side', side);
      flag(zone, 'data-closed', side === 'left' && !both);
      zone.appendChild(h('span', 'pz-scale-zone-name', side === 'left' ? '왼쪽 접시 · ' + subject.label : '오른쪽 접시'));
      const inner = h('div', 'pz-scale-zone-slots');
      zone.appendChild(inner);
      pans.appendChild(zone);
      zones[side] = zone;
      zoneSlots[side] = inner;
    });
    const subjectEl = h('div', 'pz-scale-subject');
    const subjectPill = h('span', 'pz-scale-subject-pill');
    if (ART.tokens.prop_beans) { subjectPill.style.backgroundImage = 'url("' + ART.tokens.prop_beans.replace(/"/g, '%22') + '")'; flag(subjectPill, 'data-art', true); }
    subjectEl.appendChild(subjectPill);
    const subjectMark = h('span', 'pz-scale-subject-mark', '?');
    subjectEl.appendChild(subjectMark);
    zoneSlots.left.appendChild(subjectEl);
    wrap.appendChild(pans);

    const tray = h('div', 'pz-scale-tray');
    weights.forEach((w) => {
      const slot = h('div', 'pz-scale-slot');
      const tok = h('button', 'pz-scale-weight');
      tok.type = 'button';
      tok.setAttribute('aria-label', '추 ' + w.label);
      tok.appendChild(stamp(padWeightSvg(tall(w), ART.tokens)));
      tok.appendChild(h('span', 'pz-scale-weight-label', w.label));
      flag(tok, 'data-place', 'tray');
      slot.appendChild(tok);
      tray.appendChild(slot);
      place.set(w.id, 'tray');
      tokens.set(w.id, tok);
      slots.set(w.id, slot);
      onPan.set(w.id, weightToken(doc, w.label, tall(w), ART.tokens.prop_weight));
      bindToken(tok, w.id);
    });
    const subjectTok = subjectToken(doc, ART.tokens.prop_beans);
    wrap.appendChild(tray);
    const actions = h('div', 'pz-scale-actions');
    const readBtn = button('저울을 읽는다');
    actions.appendChild(readBtn);
    wrap.appendChild(actions);
    tap(readBtn, read);

    const sumOf = (ids) => ids.reduce((acc, id) => acc + byId.get(id).value, 0);
    const diff = () => subject.weight + sumOf(order.left) - sumOf(order.right);   // 양수면 왼쪽이 무겁다

    function refreshStage(kick) {
      onPan.forEach((tk, id) => { if (place.get(id) === 'tray') tk.node.remove(); });
      layTokens(loadEls.left, [subjectTok].concat(order.left.map((id) => onPan.get(id))));
      layTokens(loadEls.right, order.right.map((id) => onPan.get(id)));
      const d = diff();
      const sign = d > 0 ? -1 : d < 0 ? 1 : 0;
      const lean = d === 0 ? 0 : 5 + 6 * Math.min(1, Math.abs(d) / Math.max(1, subject.weight));
      setBeam(sign * lean, kick || 0);
      if (sign !== lastSign && lastSign !== 0 && sign !== 0) sfx('tock');
      lastSign = sign;
      pack();
    }
    // 접시 띠의 너비를 올린 것의 수대로 나누고, 그래도 좁으면 추를 조금씩 겹친다(가운데는 늘 드러난다).
    function pack() {
      const sides = ['left', 'right'];
      sides.forEach((side) => { zones[side].style.flexGrow = String(2 + zoneSlots[side].children.length); });
      const laps = sides.map((side) => {
        const kids = zoneSlots[side].children;
        let need = 0;
        for (let i = 0; i < kids.length; i += 1) need += kids[i].offsetWidth;
        const room = zoneSlots[side].clientWidth;
        return kids.length > 1 && room > 0 ? Math.min(4, (room - need) / (kids.length - 1)) : 0;
      });
      sides.forEach((side, i) => zoneSlots[side].style.setProperty('--pz-scale-lap', f(laps[i]) + 'px'));
      rects = null;
    }

    function setPlace(id, dest) {
      const from = place.get(id);
      const tok = tokens.get(id);
      if (from === dest) { tok.style.transform = ''; return; }
      const firsts = new Map();
      tokens.forEach((node) => firsts.set(node, node.getBoundingClientRect()));
      firsts.set(subjectEl, subjectEl.getBoundingClientRect());
      if (from !== 'tray') order[from].splice(order[from].indexOf(id), 1);
      if (dest !== 'tray') order[dest].push(id);
      place.set(id, dest);
      (dest === 'tray' ? slots.get(id) : zoneSlots[dest]).appendChild(tok);
      flag(tok, 'data-place', dest);
      refreshStage(dest === 'tray' ? 0 : (dest === 'left' ? -14 : 14));
      glide(firsts);
      if (dest === 'tray') { sfx('tick'); hap('tick'); } else { sfx('drop'); hap('light'); }
    }
    function cycle(id) {
      const cur = place.get(id);
      setPlace(id, cur === 'tray' ? 'right' : cur === 'right' && both ? 'left' : 'tray');
    }
    function zoneAt(x, y) {
      if (!rects) {
        const l = zones.left.getBoundingClientRect();
        const r = zones.right.getBoundingClientRect();
        rects = { p: pans.getBoundingClientRect(), t: tray.getBoundingClientRect(), mid: (l.right + r.left) / 2 };
      }
      const p = rects.p;
      const t = rects.t;
      if (x >= p.left - 8 && x <= p.right + 8 && y >= p.top - 16 && y <= p.bottom + 6) return x < rects.mid ? 'left' : 'right';
      if (x >= t.left - 8 && x <= t.right + 8 && y > p.bottom + 6 && y <= t.bottom + 16) return 'tray';
      return '';
    }
    function hover(dest) {
      if (dest === overAt) return;
      overAt = dest;
      flag(zones.left, 'data-over', dest === 'left');
      flag(zones.right, 'data-over', dest === 'right');
      flag(tray, 'data-over', dest === 'tray');
    }
    function bindToken(tok, id) {
      let pid = null;
      let sx = 0;
      let sy = 0;
      let mx = 0;
      let my = 0;
      let drag = false;
      // 손가락이 한 프레임에 여러 번 움직여도 화면은 한 번만 고친다
      const follow = () => {
        if (drag) {
          tok.style.transform = 'translate(' + f(mx - sx) + 'px,' + f(my - sy) + 'px)';
          hover(zoneAt(mx, my));
        }
        return false;
      };
      on(tok, 'pointerdown', (e) => {
        if (S.done || pid !== null || (e.pointerType === 'mouse' && e.button > 0)) return;
        pid = e.pointerId;
        sx = e.clientX;
        sy = e.clientY;
        drag = false;
        rects = null;
        try { tok.setPointerCapture(pid); } catch (err) { /* 붙잡지 못해도 진행 */ }
        flag(tok, 'data-press', true);
        e.preventDefault();
      });
      on(tok, 'pointermove', (e) => {
        if (pid === null || e.pointerId !== pid) return;
        mx = e.clientX;
        my = e.clientY;
        if (!drag && (mx - sx) * (mx - sx) + (my - sy) * (my - sy) > 81) {
          drag = true;
          flag(tok, 'data-drag', true);
          hap('tick');
        }
        if (drag) animate(follow);
      });
      const finish = (e, cancelled) => {
        if (pid === null || e.pointerId !== pid) return;
        try { tok.releasePointerCapture(pid); } catch (err) { /* 이미 놓였다 */ }
        pid = null;
        const wasDrag = drag;
        if (anims.delete(follow)) follow();      // 아직 그리지 않은 마지막 자리까지 옮겨 놓고 뗀다
        drag = false;
        flag(tok, 'data-press', false);
        flag(tok, 'data-drag', false);
        hover('');
        if (S.dead) return;
        if (S.done || cancelled) { tok.style.transform = ''; return; }
        if (!wasDrag) { cycle(id); return; }
        const dest = zoneAt(e.clientX, e.clientY);
        if (!dest) { tok.style.transform = ''; return; }
        if (dest === 'left' && !both) {
          tok.style.transform = '';
          say('왼쪽 접시는 ' + subject.label + '의 자리다. 추는 오른쪽에 올린다.');
          sfx('knock');
          hap('warning');
          return;
        }
        setPlace(id, dest);
      };
      on(tok, 'pointerup', (e) => finish(e, false));
      on(tok, 'pointercancel', (e) => finish(e, true));
      on(tok, 'keydown', (e) => {
        if ((e.key === 'Enter' || e.key === ' ') && !S.done && !S.dead) { e.preventDefault(); cycle(id); }
      });
    }

    function read() {
      if (S.done) return;
      const d = diff();
      if (!order.left.length && !order.right.length) {
        say('추를 올리지 않은 저울은 아무 말도 하지 않는다.');
        hap('tick');
        sfx('tick');
        return;
      }
      if (d !== 0) {
        if (typeof ctx.mistake === 'function') ctx.mistake();
        sfx('fail');
        hap('error');
        shake(pans);
        setBeam(beam.target, d > 0 ? -22 : 22);
        say(d > 0 ? '왼쪽 접시가 가라앉는다. 바늘은 아직 한가운데가 아니다.' : '오른쪽 접시가 가라앉는다. 추가 지나치다.');
        return;
      }
      sfx('chime');
      hap('success');
      flag(wrap, 'data-solved', true);
      flag(zeroEl, 'data-lit', true);
      subjectMark.textContent = subject.weight + unit;
      setCaption(subject.label + ' = ' + subject.weight + unit, true);
      say('바늘이 한가운데에 선다. 저울은 더 할 말이 없다.');
      completePhase();
    }
    function solve() {
      const wanted = isObj(config.solution) && !balanceError(B, config.solution.balance) ? config.solution.balance : solveBalance(B) || { left: [], right: [] };
      order.left = [];
      order.right = [];
      weights.forEach((w) => {
        const dest = wanted.left.indexOf(w.id) >= 0 ? 'left' : wanted.right.indexOf(w.id) >= 0 ? 'right' : 'tray';
        const tok = tokens.get(w.id);
        place.set(w.id, dest);
        if (dest !== 'tray') order[dest].push(w.id);
        tok.style.transform = '';
        flag(tok, 'data-drag', false);
        flag(tok, 'data-place', dest);
        (dest === 'tray' ? slots.get(w.id) : zoneSlots[dest]).appendChild(tok);
      });
      hover('');
      refreshStage(0);
      read();
    }
    flag(zeroEl, 'data-lit', false);
    refreshStage(0);
    return { solve, layout: pack };
  }

  // ─────────────────────────────────────────────────────────────────────────
  // (다) oddball — 정해진 횟수 안에 무게가 다른 하나를 가려낸다
  // ─────────────────────────────────────────────────────────────────────────
  function mountOddball(wrap) {
    const O = config.oddball;
    const N = Math.max(3, Math.min(27, isInt(O.items) ? O.items : 3));
    const max = Math.max(1, Math.min(3, isInt(O.maxWeighings) ? O.maxWeighings : 1));
    const heavy = O.odd !== 'light';
    const itemLabel = isText(O.itemLabel) ? O.itemLabel : '알';
    const rule = { items: N, maxWeighings: max, odd: heavy ? 'heavy' : 'light' };
    const st = { place: [], cands: allItems(N), used: 0, history: [], weighed: false, pick: false, sel: 0, busy: false };
    for (let i = 0; i <= N; i += 1) st.place.push('tray');
    const PROMPT_WEIGH = '누르면 왼쪽, 한 번 더 누르면 오른쪽 접시로. 양쪽에 같은 수를 올린다. 저울질은 ' + TIMES[max] + '뿐이다.';
    const PROMPT_PICK = (heavy ? '무거운 ' : '가벼운 ') + itemLabel + ' 하나를 짚는다.';

    showScene('balance');
    clearLoads();
    flag(zeroEl, 'data-lit', false);
    setCaption(itemLabel + ' ' + countWord(N) + ' 가운데 ' + (heavy ? '무거운' : '가벼운') + ' 하나.', false);
    panLabels.left.removeAttribute('textLength');
    panLabels.left.textContent = '왼쪽';
    panLabels.right.textContent = '오른쪽';

    const prompt = h('p', 'pz-scale-prompt', PROMPT_WEIGH);
    wrap.appendChild(prompt);
    const log = h('div', 'pz-scale-log');
    const tally = h('div', 'pz-scale-tally');
    tally.appendChild(h('span', 'pz-scale-tally-name', '남은 저울질'));
    const marks = h('span', 'pz-scale-tally-marks');
    for (let i = 0; i < max; i += 1) marks.appendChild(h('i', 'pz-scale-tally-mark'));
    tally.appendChild(marks);
    const history = h('ol', 'pz-scale-history');
    history.style.setProperty('--pz-scale-lines', String(max));
    flag(wrap, 'data-many', N > 18);
    log.appendChild(tally);
    log.appendChild(history);
    wrap.appendChild(log);

    const box = h('div', 'pz-scale-pillbox');
    const grid = h('div', 'pz-scale-pills');
    const pills = [null];                      // 번호 → 약합의 단추
    const onPan = [null];                      // 번호 → 무대 접시 위의 알
    for (let n = 1; n <= N; n += 1) {
      onPan.push(pillToken(doc, n, ART.tokens.prop_vial));
      const pill = h('button', 'pz-scale-pill');
      pill.type = 'button';
      pill.setAttribute('aria-label', n + '번 ' + itemLabel);
      pill.appendChild(h('span', 'pz-scale-pill-disc', String(n)));
      pill.appendChild(h('span', 'pz-scale-pill-side', ''));
      grid.appendChild(pill);
      pills.push(pill);
      tap(pill, () => tapPill(n));
    }
    box.appendChild(grid);
    wrap.appendChild(box);

    const actions = h('div', 'pz-scale-actions');
    flag(actions, 'data-three', true);
    // 접시 비우기: 양쪽 접시의 병을 한 번에 약합으로 — 하나씩 세 번 눌러 돌려보내지 않게(저울질 셈에는 들지 않는다)
    const btnC = button('접시 비우기', 'ghost');
    btnC.setAttribute('data-narrow', '');
    const btnA = button('저울질');
    const btnB = button('하나를 짚는다', 'ghost');
    actions.appendChild(btnC);
    actions.appendChild(btnA);
    actions.appendChild(btnB);
    wrap.appendChild(actions);
    tap(btnC, emptyPans);
    tap(btnA, () => (st.pick ? leavePick() : weigh()));
    tap(btnB, () => (st.pick ? nameIt() : enterPick(false)));

    const on_ = (side) => {
      const out = [];
      for (let n = 1; n <= N; n += 1) if (st.place[n] === side) out.push(n);
      return out;
    };

    function sync() {
      flag(wrap, 'data-mode', st.pick ? 'pick' : 'weigh');
      guide(st.pick ? '가려낸 하나를 누르고 [이것이다]를 누른다' : '눌러서 양쪽에 같은 수를 올리고 저울질한다');
      setText(prompt, st.pick ? PROMPT_PICK : PROMPT_WEIGH);
      for (let n = 1; n <= N; n += 1) {
        const pill = pills[n];
        flag(pill, 'data-place', st.place[n] === 'tray' ? false : st.place[n]);
        flag(pill, 'data-stale', st.weighed && st.place[n] !== 'tray');
        flag(pill, 'data-sel', st.pick && st.sel === n);
        setText(pill.lastChild, st.place[n] === 'left' ? '왼쪽' : st.place[n] === 'right' ? '오른쪽' : '');
      }
      Array.prototype.forEach.call(marks.children, (mark, i) => flag(mark, 'data-used', i >= max - st.used));
      tally.setAttribute('aria-label', '남은 저울질 ' + (max - st.used) + '번');
      while (history.children.length > st.history.length) history.removeChild(history.lastChild);
      for (let i = history.children.length; i < st.history.length; i += 1) {
        const rec = st.history[i];
        const li = h('li', 'pz-scale-history-line');
        li.appendChild(h('span', 'pz-scale-history-no', CIRCLED[i] || String(i + 1)));
        li.appendChild(h('span', 'pz-scale-history-side', listText(rec.left)));
        li.appendChild(h('span', 'pz-scale-history-sign', rec.sign < 0 ? '＞' : rec.sign > 0 ? '＜' : '＝'));
        li.appendChild(h('span', 'pz-scale-history-side', listText(rec.right)));
        history.appendChild(li);
      }
      flag(history, 'data-empty', st.history.length ? false : '아직 단 것이 없다.');
      setText(btnA.firstChild, st.pick ? '저울로 돌아간다' : '저울질');
      flag(btnA, 'data-kind', st.pick ? 'ghost' : 'main');
      flag(btnA, 'data-dim', st.pick ? st.used >= max : st.used >= max);
      setText(btnB.firstChild, st.pick ? '이것이다' : '하나를 짚는다');
      flag(btnB, 'data-kind', st.pick ? 'seal' : 'ghost');
      flag(btnB, 'data-dim', st.pick && !st.sel);
      btnC.hidden = st.pick;
      flag(btnC, 'data-dim', !on_('left').length && !on_('right').length);
    }
    // red: 가려낸 하나의 번호(없으면 0)
    function heap(side, nums, red) {
      const at = pillHeap(nums.length, !!ART.tokens.prop_vial);
      nums.forEach((n, i) => {
        onPan[n].move(at.spots[i][0], at.spots[i][1], at, n === red);
        loadEls[side].appendChild(onPan[n].node);
      });
    }
    function refreshStage() {
      for (let n = 1; n <= N; n += 1) if (st.place[n] === 'tray') onPan[n].node.remove();
      heap('left', on_('left'), 0);
      heap('right', on_('right'), 0);
    }
    function clearPans() {
      for (let n = 1; n <= N; n += 1) st.place[n] = 'tray';
      st.weighed = false;
    }
    function emptyPans() {
      if (S.done || st.busy || st.pick) return;
      if (!on_('left').length && !on_('right').length) { say('접시는 이미 비어 있다.'); hap('tick'); return; }
      clearPans();
      sfx('tick');
      hap('light');
      sync();
      refreshStage();
      setBeam(0, 0);
    }

    function tapPill(n) {
      if (S.done || st.busy) return;
      if (st.pick) {
        st.sel = st.sel === n ? 0 : n;
        sfx('tick');
        hap('light');
        sync();
        return;
      }
      if (st.weighed) clearPans();      // 다 단 것은 첫 손길에 약합으로 돌아간다
      const cur = st.place[n];
      st.place[n] = cur === 'tray' ? 'left' : cur === 'left' ? 'right' : 'tray';
      if (st.place[n] === 'tray') { sfx('tick'); hap('tick'); } else { sfx('drop'); hap('light'); }
      sync();
      refreshStage();
      setBeam(0, st.place[n] === 'left' ? -5 : st.place[n] === 'right' ? 5 : 0);
    }
    function weigh() {
      if (S.done || st.busy) return;
      if (st.used >= max) { say('저울질은 끝났다. 이제 하나를 짚어야 한다.'); hap('tick'); enterPick(true); return; }
      const left = on_('left');
      const right = on_('right');
      if (!left.length && !right.length) { say('접시가 비어 있다. 빈 저울은 기울지 않는다.'); hap('tick'); sfx('tick'); return; }
      if (left.length !== right.length) { say('양쪽에 같은 수를 올려야 저울이 말을 한다. 한 번 더 누르면 오른쪽 접시로 간다.'); hap('tick'); sfx('tick'); return; }
      if (st.weighed) { say('같은 것을 다시 달아도 저울은 같은 말을 한다.'); hap('tick'); return; }
      const out = oddOutcome(st.cands, left, right, rule.odd);
      st.cands = out.cands;
      st.used += 1;
      st.weighed = true;
      st.busy = true;
      sfx('creak');
      hap('medium');
      setBeam(out.sign * 9, out.sign === 0 ? 16 : out.sign * 10);
      later(() => {
        st.busy = false;
        st.history.push({ left, right, sign: out.sign });
        sync();
        sfx(out.sign === 0 ? 'tock' : 'thud');
        hap(out.sign === 0 ? 'light' : 'medium');
        say(out.sign < 0 ? '왼쪽 접시가 가라앉는다.' : out.sign > 0 ? '오른쪽 접시가 가라앉는다.' : '저울은 움직이지 않는다.');
        if (st.used >= max) later(() => { if (!S.done && !st.pick) enterPick(true); }, 1100);
      }, 760);
    }
    function enterPick(quiet) {
      if (S.done || st.busy || st.pick) return;
      st.pick = true;
      st.sel = 0;
      if (!quiet) { sfx('tick'); hap('light'); }
      sync();
    }
    function leavePick() {
      if (S.done || st.busy) return;
      if (st.used >= max) { say('저울질은 끝났다. 이제 하나를 짚어야 한다.'); hap('tick'); return; }
      st.pick = false;
      st.sel = 0;
      sfx('tick');
      hap('light');
      sync();
    }
    function reset() {
      clearPans();
      st.cands = allItems(N);
      st.used = 0;
      st.history = [];
      st.pick = false;
      st.sel = 0;
      st.busy = false;
      sync();
      refreshStage();
      setBeam(0, 0);
    }
    function nameIt() {
      if (S.done || st.busy) return;
      if (!st.sel) { say('하나를 짚어야 한다.'); hap('tick'); return; }
      const sel = st.sel;
      if (!(st.cands.length === 1 && st.cands[0] === sel)) {
        const narrowed = st.cands.length === 1;
        if (typeof ctx.mistake === 'function') ctx.mistake();
        sfx('fail');
        hap('error');
        shake(grid);
        say(narrowed ? '저울이 가리킨 것은 그것이 아니다. 처음부터 다시 단다.' : '아직 하나로 좁혀지지 않았다. 짐작은 물증이 아니다. 처음부터 다시 단다.');
        reset();
        return;
      }
      sfx('success');
      hap('success');
      clearPans();
      refreshStage();
      heap('left', [sel], sel);
      heap('right', [sel === 1 ? 2 : 1], 0);
      setBeam(heavy ? -3.5 : 3.5, heavy ? -5 : 5);   // '아주 조금' — 풀린 뒤의 기울기는 얕게
      flag(wrap, 'data-solved', true);
      sync();
      flag(pills[sel], 'data-true', true);
      setCaption(sel + '번 ' + josa(itemLabel, '이', '가') + ' ' + (heavy ? '무겁다' : '가볍다'), true);
      say('저울이 남긴 것은 이것 하나뿐이다.');
      completePhase();
    }
    // 화면 크기에 맞춰 알의 칸 수·크기·틈을 정한다. 칸은 44px 아래로 내려가지 않는다(모자라면 약합을 위아래로 민다).
    function fit() {
      const w = box.clientWidth;
      const hgt = box.clientHeight;
      if (!w || !hgt) return;
      let best = null;
      const gaps = [6, 4, 2, 0];
      for (let g = 0; g < gaps.length && !best; g += 1) {
        const gap = gaps[g];
        for (let cols = Math.min(N, 9); cols >= 1; cols -= 1) {
          const rows = Math.ceil(N / cols);
          const cell = Math.min(74, Math.floor(Math.min((w + gap) / cols - gap, (hgt + gap) / rows - gap)));
          if (cell < 44) continue;
          if (!best || cell > best.cell || (cell === best.cell && Math.abs(cols - rows) < Math.abs(best.cols - best.rows))) best = { cols, rows, cell, gap };
        }
      }
      flag(box, 'data-scroll', !best);
      if (!best) best = { cols: Math.max(1, Math.min(N, Math.floor((w + 2) / 46))), cell: 44, gap: 2 };
      grid.style.setProperty('--pz-scale-cols', String(best.cols));
      grid.style.setProperty('--pz-scale-cell', best.cell + 'px');
      grid.style.setProperty('--pz-scale-gap', best.gap + 'px');
    }
    function solve() {
      st.busy = false;
      if (st.cands.length > Math.pow(3, max - st.used)) reset();
      let guard = 0;
      while (st.cands.length > 1 && st.used < max && guard < 4) {
        guard += 1;
        const third = Math.ceil(st.cands.length / 3);
        const c = st.cands.slice();
        clearPans();
        st.pick = false;
        c.slice(0, third).forEach((n) => { st.place[n] = 'left'; });
        c.slice(third, third * 2).forEach((n) => { st.place[n] = 'right'; });
        refreshStage();
        weigh();
      }
      st.busy = false;
      st.pick = true;
      st.sel = st.cands[0];
      sync();
      nameIt();
    }
    sync();
    refreshStage();
    setBeam(0, 0);
    return { solve, layout: fit };
  }

  // ─────────────────────────────────────────────────────────────────────────
  // 단계 진행
  // ─────────────────────────────────────────────────────────────────────────
  function openPhase(i) {
    S.idx = i;
    S.done = false;
    padRoot.textContent = '';
    flag(padRoot, 'data-locked', false);
    const name = phases[i];
    const wrap = h('div', 'pz-scale-phase');
    flag(wrap, 'data-phase', name);
    padRoot.appendChild(wrap);
    if (i > 0) sfx('paper');
    phaseApi = name === 'reagent' ? mountReagent(wrap) : name === 'mix' ? mountMix(wrap) : name === 'balance' ? mountBalance(wrap) : mountOddball(wrap);
    setPips();
    layout();
  }
  // hold: 이 단계의 마지막 장면을 붙잡아 둘 시간(ms). 은이 죽는 순간처럼 숨을 고를 박자가 필요할 때.
  function completePhase(hold) {
    if (S.done || S.dead) return;
    S.done = true;
    flag(padRoot, 'data-locked', true);
    setPips();
    if (S.idx >= phases.length - 1) {
      S.closing = true;
      later(finish, hold || 600);
    } else later(advance, hold || 1100);
  }
  function advance() {
    if (S.dead || S.solved) return;
    if (S.idx >= phases.length - 1) { finish(); return; }
    openPhase(S.idx + 1);
  }
  function finish() {
    if (S.dead || S.solved) return;
    S.solved = true;
    S.closing = false;
    ctx.solved();
  }

  if (phases.length) openPhase(0);
  else {
    showScene('balance');
    setCaption('저울 위에 올릴 것이 없다.', false);
  }
  if (typeof win.ResizeObserver === 'function') {
    observer = new win.ResizeObserver(() => layout());
    observer.observe(padHost);
  } else on(win, 'resize', layout);

  return {
    destroy() {
      if (S.dead) return;
      S.dead = true;
      dropTimers();
      if (raf) win.cancelAnimationFrame(raf);
      raf = 0;
      anims.clear();
      if (observer) observer.disconnect();
      observer = null;
      offs.splice(0).forEach((off) => { try { off(); } catch (e) { /* 이미 사라진 노드 */ } });
      phaseApi = null;
      if (stageRoot.parentNode) stageRoot.parentNode.removeChild(stageRoot);
      if (padRoot.parentNode) padRoot.parentNode.removeChild(padRoot);
    },
    // 자동 플레이 QA용: 남은 단계를 차례로 정답 상태로 만들고 정상 성공 경로를 탄다(기다림 없이).
    debugSolve() {
      if (S.solved || S.dead) return;
      S.fast = true;
      dropTimers();
      flag(stageRoot, 'data-still', true);
      flag(padRoot, 'data-still', true);
      let guard = 0;
      while (!S.solved && !S.dead && guard < 12) {
        guard += 1;
        if (S.closing || !phaseApi) { finish(); break; }
        if (S.done) { advance(); continue; }
        phaseApi.solve();
      }
    },
  };
}
