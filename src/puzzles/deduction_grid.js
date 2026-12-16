// deduction_grid.js — 추리 퍼즐 3종: 알리바이 격자(grid) · 모순 격파(contradiction) · 배후 연결(links).
// 계약: docs/CONTRACT.md §6.6, §7.5. 들여오는 것은 순수 도우미뿐(소리·햅틱·그림은 ctx로 주입된다).
// 위쪽 절반은 Node에서도 도는 순수 함수(검증·판정), 아래쪽은 stage/pad 안에만 DOM을 만드는 조작부다.

import { isObj, isText as isStr, isNum, own, clamp, outside, charCount, hasGloss, showAny as show } from './validate.js';

export const TYPE = 'deduction';

const P = 'pz-deduction-';
const NUM = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
const SVGNS = 'http://www.w3.org/2000/svg';
const RULE_KINDS = ['is', 'not', 'oneOf', 'xor', 'iff', 'notBoth', 'order'];
const ORDER_OPS = ['<', '>', 'adjacent'];
const FACT_MAX = 48;   // contradiction facts: 증거 카드의 핵심 한 줄
const ASK_MAX = 26;    // contradiction statements[].ask: 그 말을 끌어낸 내 물음 한 줄
const CALM_MAX = 3;    // contradiction: 평정의 등잔불. 헛짚을 때마다 하나씩 꺼지고, 다 꺼지면 대치가 결렬된다
const CALM_BPM = [0, 112, 76, 0];   // 남은 불 수 → 심장 소리(셋이면 조용하다)
const BREAKOFF_MAX = 60;
// contradiction words: 상대가 사람이 아닐 때(내 수첩의 변명) 바꿔 부르는 화면의 말과 글자 수 상한. 낙인(stamp)은 꼭 두 글자
const WORD_MAX = { unit: 4, who: 12, askKey: 6, mini: 4, stamp: 2, next: 9, give: 6, admit: 6, inner: 8, regroup: 60 };

// ─────────────────────────────────────────────────────────────────────────────
// 순수 영역: 형식 검사 · 규칙 평가 · 정답 판정
// ─────────────────────────────────────────────────────────────────────────────

function asArray(v) { return Array.isArray(v) ? v : []; }

// { id, <textKey> } 객체 배열을 검사하고 id 목록을 돌려준다(잘못된 자리는 null). 배열이 아니면 null.
function readItems(list, path, textKey, errs) {
  if (!Array.isArray(list)) { errs.push(path + ': 배열이어야 한다.'); return null; }
  const seen = new Set();
  return list.map((item, i) => {
    const at = path + '[' + i + ']';
    if (!isObj(item)) { errs.push(at + ': 객체여야 한다.'); return null; }
    if (!isStr(item[textKey])) errs.push(at + '.' + textKey + ': 비어 있지 않은 문자열이어야 한다.');
    if (!isStr(item.id)) { errs.push(at + '.id: 비어 있지 않은 문자열이어야 한다.'); return null; }
    if (seen.has(item.id)) { errs.push(at + '.id: ' + show(item.id) + ' 가 중복된다.'); return null; }
    seen.add(item.id);
    return item.id;
  });
}

// 단서 id 문자열 배열을 검사한다. 등록 여부는 보지 않는다(엔진·QA의 몫).
function readIds(list, path, errs) {
  if (!Array.isArray(list)) { errs.push(path + ': 단서 id 배열이어야 한다.'); return null; }
  const seen = new Set();
  list.forEach((id, i) => {
    if (!isStr(id)) errs.push(path + '[' + i + ']: 비어 있지 않은 문자열이어야 한다.');
    else if (seen.has(id)) errs.push(path + '[' + i + ']: ' + show(id) + ' 가 중복된다.');
    else seen.add(id);
  });
  return seen;
}

function readLines(list, path, min, errs) {
  if (!Array.isArray(list)) { errs.push(path + ': 문자열 배열이어야 한다.'); return; }
  if (list.length < min) errs.push(path + ': ' + min + '줄 이상이어야 한다 (현재 ' + list.length + '줄).');
  list.forEach((line, i) => { if (!isStr(line)) errs.push(path + '[' + i + ']: 비어 있지 않은 문자열이어야 한다.'); });
}

// ── 격자: 규칙 언어 ──────────────────────────────────────────────────────────

function gridShape(config) {
  if (!isObj(config) || !Array.isArray(config.rows) || !Array.isArray(config.cols)) return null;
  const rowIds = config.rows.map((r) => (isObj(r) ? r.id : null));
  const colIds = config.cols.map((c) => (isObj(c) ? c.id : null));
  if (rowIds.length === 0 || rowIds.length > 7 || rowIds.length !== colIds.length) return null;
  if (!rowIds.every(isStr) || !colIds.every(isStr)) return null;
  if (new Set(rowIds).size !== rowIds.length || new Set(colIds).size !== colIds.length) return null;
  const colIndex = Object.create(null);
  colIds.forEach((id, i) => { colIndex[id] = i; });
  return { rowIds, colIds, colIndex };
}

function knownCell(cell, assign, colIndex) {
  return Array.isArray(cell) && cell.length === 2 &&
    typeof cell[0] === 'string' && cell[0] in assign &&
    typeof cell[1] === 'string' && cell[1] in colIndex;
}

// assign: 행 id → 열 id (모든 행이 채워진 1:1 배치). 형식이 깨진 규칙은 거짓으로 본다.
function evalRule(rule, assign, colIndex) {
  if (!isObj(rule)) return false;
  const kinds = Object.keys(rule);
  if (kinds.length !== 1) return false;
  const kind = kinds[0];
  const v = rule[kind];
  if (!Array.isArray(v)) return false;
  if (kind === 'is' || kind === 'not') {
    if (!knownCell(v, assign, colIndex)) return false;
    return (assign[v[0]] === v[1]) === (kind === 'is');
  }
  if (kind === 'oneOf') {
    if (v.length !== 2 || typeof v[0] !== 'string' || !(v[0] in assign) || !Array.isArray(v[1])) return false;
    return v[1].indexOf(assign[v[0]]) !== -1;
  }
  if (kind === 'xor' || kind === 'iff' || kind === 'notBoth') {
    if (v.length !== 2 || !knownCell(v[0], assign, colIndex) || !knownCell(v[1], assign, colIndex)) return false;
    const a = assign[v[0][0]] === v[0][1];
    const b = assign[v[1][0]] === v[1][1];
    if (kind === 'xor') return a !== b;
    if (kind === 'iff') return a === b;
    return !(a && b);
  }
  if (kind === 'order') {
    if (v.length !== 3 || typeof v[0] !== 'string' || typeof v[2] !== 'string') return false;
    if (!(v[0] in assign) || !(v[2] in assign)) return false;
    const ia = colIndex[assign[v[0]]];
    const ib = colIndex[assign[v[2]]];
    if (v[1] === '<') return ia < ib;
    if (v[1] === '>') return ia > ib;
    if (v[1] === 'adjacent') return Math.abs(ia - ib) === 1;
    return false;
  }
  return false;
}

function ruleProblems(rule, rowSet, colSet) {
  const out = [];
  if (!isObj(rule)) return ['규칙 객체가 없다.'];
  const kinds = Object.keys(rule);
  if (kinds.length !== 1) return ['규칙 키는 정확히 하나여야 한다 (현재 ' + show(kinds) + ').'];
  const kind = kinds[0];
  const v = rule[kind];
  if (RULE_KINDS.indexOf(kind) === -1) return ['알 수 없는 규칙 ' + show(kind) + ' (허용: ' + RULE_KINDS.join(', ') + ').'];
  if (!Array.isArray(v)) return [kind + ': 값이 배열이어야 한다.'];
  const row = (id, where) => { if (!rowSet.has(id)) out.push(kind + ': ' + where + ' ' + show(id) + ' 는 rows에 없는 id다.'); };
  const col = (id, where) => { if (!colSet.has(id)) out.push(kind + ': ' + where + ' ' + show(id) + ' 는 cols에 없는 id다.'); };
  const cell = (c, where) => {
    if (!Array.isArray(c) || c.length !== 2) { out.push(kind + ': ' + where + ' 은 [행 id, 열 id] 여야 한다.'); return; }
    row(c[0], where + '의 행'); col(c[1], where + '의 열');
  };
  if (kind === 'is' || kind === 'not') {
    cell(v, '값');
  } else if (kind === 'oneOf') {
    if (v.length !== 2 || !Array.isArray(v[1])) return [kind + ': [행 id, [열 id, 열 id, …]] 여야 한다.'];
    row(v[0], '행');
    if (v[1].length < 2) out.push(kind + ': 열 후보는 둘 이상이어야 한다.');
    if (new Set(v[1]).size !== v[1].length) out.push(kind + ': 열 후보가 중복된다.');
    v[1].forEach((id) => col(id, '열 후보'));
  } else if (kind === 'order') {
    if (v.length !== 3) return [kind + ': [행 id, 연산자, 행 id] 여야 한다.'];
    row(v[0], '앞 행'); row(v[2], '뒤 행');
    if (ORDER_OPS.indexOf(v[1]) === -1) out.push(kind + ': 연산자는 ' + ORDER_OPS.map(show).join(' | ') + ' 중 하나여야 한다 (현재 ' + show(v[1]) + ').');
    if (v[0] === v[2]) out.push(kind + ': 같은 행끼리는 비교할 수 없다.');
  } else {
    if (v.length !== 2) return [kind + ': [[행, 열], [행, 열]] 여야 한다.'];
    cell(v[0], '첫째 칸'); cell(v[1], '둘째 칸');
    if (Array.isArray(v[0]) && Array.isArray(v[1]) && v[0][0] === v[1][0] && v[0][1] === v[1][1]) out.push(kind + ': 두 칸이 같다.');
  }
  return out;
}

function eachAssignment(shape, visit) {
  const n = shape.rowIds.length;
  const used = new Array(n).fill(false);
  const assign = Object.create(null);
  const walk = (i) => {
    if (i === n) { visit(assign); return; }
    for (let c = 0; c < n; c += 1) {
      if (used[c]) continue;
      used[c] = true;
      assign[shape.rowIds[i]] = shape.colIds[c];
      walk(i + 1);
      used[c] = false;
    }
  };
  shape.rowIds.forEach((r) => { assign[r] = null; });
  walk(0);
}

function satisfiesAll(clues, assign, colIndex) {
  return clues.every((c) => isObj(c) && evalRule(c.rule, assign, colIndex));
}

// 모든 단서 규칙을 만족하는 1:1 배치의 수(전수 탐색). 형식이 깨진 설정은 0.
export function countGridSolutions(config) {
  const shape = gridShape(config);
  if (!shape || !Array.isArray(config.clues)) return 0;
  let count = 0;
  eachAssignment(shape, (assign) => { if (satisfiesAll(config.clues, assign, shape.colIndex)) count += 1; });
  return count;
}

function readAssignment(shape, attempt) {
  if (!isObj(attempt) || Object.keys(attempt).length !== shape.rowIds.length) return null;
  const assign = Object.create(null);
  const taken = new Set();
  for (let i = 0; i < shape.rowIds.length; i += 1) {
    const r = shape.rowIds[i];
    if (!own(attempt, r)) return null;
    const c = attempt[r];
    if (typeof c !== 'string' || !(c in shape.colIndex) || taken.has(c)) return null;
    taken.add(c);
    assign[r] = c;
  }
  return assign;
}

function checkGrid(config, attempt) {
  const shape = gridShape(config);
  if (!shape || !Array.isArray(config.clues)) return false;
  const assign = readAssignment(shape, attempt);
  const answer = readAssignment(shape, config.solution);
  if (!assign || !answer) return false;
  if (!shape.rowIds.every((r) => assign[r] === answer[r])) return false;
  return satisfiesAll(config.clues, assign, shape.colIndex);
}

// ── 모순 격파 · 배후 연결: 집합 비교 ─────────────────────────────────────────

function pairKey(statement, evidence) { return JSON.stringify([statement, evidence]); }
function linkKey(a, b, evidence) { return a < b ? JSON.stringify([a, b, evidence]) : JSON.stringify([b, a, evidence]); }
function duoKey(a, b) { return a < b ? JSON.stringify([a, b]) : JSON.stringify([b, a]); }

function wantedPairs(config) {
  if (!Array.isArray(config.pairs) || !Array.isArray(config.statements) || !Array.isArray(config.evidence)) return null;
  const statements = new Set(config.statements.map((s) => (isObj(s) ? s.id : undefined)));
  const evidence = new Set(config.evidence);
  const usedS = new Set();
  const usedE = new Set();
  const want = new Set();
  for (let i = 0; i < config.pairs.length; i += 1) {
    const p = config.pairs[i];
    if (!isObj(p) || !isStr(p.statement) || !isStr(p.evidence)) return null;
    if (!statements.has(p.statement) || !evidence.has(p.evidence)) return null;
    if (usedS.has(p.statement) || usedE.has(p.evidence)) return null;
    usedS.add(p.statement); usedE.add(p.evidence);
    want.add(pairKey(p.statement, p.evidence));
  }
  return want.size ? want : null;
}

function checkPairs(config, attempt) {
  const want = wantedPairs(config);
  if (!want || !isObj(attempt) || !Array.isArray(attempt.pairs)) return false;
  const got = new Set();
  for (let i = 0; i < attempt.pairs.length; i += 1) {
    const a = attempt.pairs[i];
    if (!Array.isArray(a) || a.length !== 2) return false;
    const key = pairKey(a[0], a[1]);
    if (!want.has(key) || got.has(key)) return false;
    got.add(key);
  }
  return got.size === want.size;
}

function wantedLinks(config) {
  if (!Array.isArray(config.links) || !Array.isArray(config.entities) || !Array.isArray(config.evidence)) return null;
  const entities = new Set(config.entities.map((e) => (isObj(e) ? e.id : undefined)));
  const evidence = new Set(config.evidence);
  const duos = new Set();
  const want = new Set();
  for (let i = 0; i < config.links.length; i += 1) {
    const l = config.links[i];
    if (!isObj(l) || !isStr(l.a) || !isStr(l.b) || !isStr(l.evidence)) return null;
    if (l.a === l.b || !entities.has(l.a) || !entities.has(l.b) || !evidence.has(l.evidence)) return null;
    const duo = duoKey(l.a, l.b);
    if (duos.has(duo)) return null;
    duos.add(duo);
    want.add(linkKey(l.a, l.b, l.evidence));
  }
  return want.size ? want : null;
}

function checkLinks(config, attempt) {
  const want = wantedLinks(config);
  if (!want || !isObj(attempt) || !Array.isArray(attempt.links)) return false;
  const got = new Set();
  for (let i = 0; i < attempt.links.length; i += 1) {
    const a = attempt.links[i];
    if (!Array.isArray(a) || a.length !== 3 || !isStr(a[0]) || !isStr(a[1])) return false;
    const key = linkKey(a[0], a[1], a[2]);
    if (!want.has(key) || got.has(key)) return false;
    got.add(key);
  }
  return got.size === want.size;
}

// ── 설정 검증 ────────────────────────────────────────────────────────────────

function validateGrid(cfg, errs) {
  const base = errs.length;
  const rowIds = readItems(cfg.rows, 'rows', 'label', errs);
  const colIds = readItems(cfg.cols, 'cols', 'label', errs);
  if (rowIds && (outside(rowIds.length, 3, 5))) errs.push('rows: 3~5개여야 한다 (현재 ' + rowIds.length + '개).');
  if (rowIds && colIds && rowIds.length !== colIds.length) {
    errs.push('cols: rows와 같은 수여야 한다 (rows ' + rowIds.length + '개 · cols ' + colIds.length + '개).');
  }
  const rowSet = new Set((rowIds || []).filter(isStr));
  const colSet = new Set((colIds || []).filter(isStr));
  rowSet.forEach((id) => { if (colSet.has(id)) errs.push('rows/cols: id ' + show(id) + ' 가 행과 열에 함께 쓰였다.'); });

  if (!Array.isArray(cfg.clues)) {
    errs.push('clues: 배열이어야 한다.');
  } else {
    if (cfg.clues.length < 3) errs.push('clues: 3개 이상이어야 한다 (현재 ' + cfg.clues.length + '개).');
    cfg.clues.forEach((clue, i) => {
      const at = 'clues[' + i + ']';
      if (!isObj(clue)) { errs.push(at + ': 객체여야 한다.'); return; }
      if (!isStr(clue.text)) errs.push(at + '.text: 비어 있지 않은 문자열이어야 한다.');
      ruleProblems(clue.rule, rowSet, colSet).forEach((msg) => errs.push(at + '.rule: ' + msg));
    });
  }

  const sol = cfg.solution;
  if (!isObj(sol)) {
    errs.push('solution: { 행 id: 열 id } 객체여야 한다.');
  } else if (rowIds && colIds) {
    const taken = new Set();
    rowSet.forEach((r) => {
      if (!own(sol, r)) { errs.push('solution: 행 ' + show(r) + ' 의 자리가 없다.'); return; }
      if (!colSet.has(sol[r])) { errs.push('solution.' + r + ': ' + show(sol[r]) + ' 는 cols에 없는 id다.'); return; }
      if (taken.has(sol[r])) errs.push('solution.' + r + ': 열 ' + show(sol[r]) + ' 가 두 행에 배정됐다.');
      taken.add(sol[r]);
    });
    Object.keys(sol).forEach((k) => { if (!rowSet.has(k)) errs.push('solution: ' + show(k) + ' 는 rows에 없는 id다.'); });
  }

  if (errs.length !== base) return;   // 구조가 깨졌으면 전수 탐색은 의미가 없다
  const shape = gridShape(cfg);
  const count = countGridSolutions(cfg);
  if (count !== 1) errs.push('clues: 모든 rule을 만족하는 1:1 배치는 정확히 하나여야 한다 (현재 ' + count + '개).');
  const answer = shape ? readAssignment(shape, sol) : null;
  if (!answer) { errs.push('solution: 1:1 배치가 아니다.'); return; }
  const broken = [];
  cfg.clues.forEach((clue, i) => { if (!evalRule(clue.rule, answer, shape.colIndex)) broken.push('#' + (i + 1)); });
  if (broken.length) errs.push('solution: 단서 ' + broken.join(', ') + ' 의 rule을 만족하지 않는다.');
}

function validateContradiction(cfg, errs) {
  const suspect = cfg.suspect;
  if (!isObj(suspect)) {
    errs.push('suspect: { name, role, asset } 객체여야 한다.');
  } else {
    ['name', 'role', 'asset'].forEach((k) => { if (!isStr(suspect[k])) errs.push('suspect.' + k + ': 비어 있지 않은 문자열이어야 한다.'); });
  }

  const stIds = readItems(cfg.statements, 'statements', 'text', errs);
  if (stIds) {
    if (outside(stIds.length, 3, 5)) errs.push('statements: 3~5개여야 한다 (현재 ' + stIds.length + '개).');
    cfg.statements.forEach((st, i) => {
      if (isObj(st) && st.speaker !== undefined && !isStr(st.speaker)) errs.push('statements[' + i + '].speaker: 쓰려면 비어 있지 않은 문자열이어야 한다.');
      if (isObj(st) && st.counter !== undefined && !isStr(st.counter)) errs.push('statements[' + i + '].counter: 쓰려면 비어 있지 않은 문자열이어야 한다(틀린 물증에 대한 상대의 반격 한 줄).');
      if (isObj(st) && st.ask !== undefined && (!isStr(st.ask) || charCount(st.ask) > ASK_MAX)) errs.push('statements[' + i + '].ask: 쓰려면 ' + ASK_MAX + '자 이하의 문자열이어야 한다(그 말을 끌어낸 내 물음 한 줄).');
    });
  }
  const stSet = new Set((stIds || []).filter(isStr));

  const evSet = readIds(cfg.evidence, 'evidence', errs);
  if (evSet && (outside(cfg.evidence.length, 3, 6))) errs.push('evidence: 3~6개여야 한다 (현재 ' + cfg.evidence.length + '개).');

  const want = new Set();
  const usedS = new Set();
  const usedE = new Set();
  if (!Array.isArray(cfg.pairs)) {
    errs.push('pairs: 배열이어야 한다.');
  } else {
    if (cfg.pairs.length < 2) errs.push('pairs: 2개 이상이어야 한다 (현재 ' + cfg.pairs.length + '개).');
    cfg.pairs.forEach((p, i) => {
      const at = 'pairs[' + i + ']';
      if (!isObj(p)) { errs.push(at + ': 객체여야 한다.'); return; }
      if (!isStr(p.statement) || !stSet.has(p.statement)) errs.push(at + '.statement: ' + show(p.statement) + ' 는 statements에 없는 id다.');
      else if (usedS.has(p.statement)) errs.push(at + '.statement: ' + show(p.statement) + ' 를 부수는 단서는 정확히 하나여야 한다(중복).');
      else usedS.add(p.statement);
      if (!isStr(p.evidence) || !evSet || !evSet.has(p.evidence)) errs.push(at + '.evidence: ' + show(p.evidence) + ' 는 evidence 목록에 없다.');
      else if (usedE.has(p.evidence)) errs.push(at + '.evidence: ' + show(p.evidence) + ' 가 두 쌍에 쓰였다.');
      else usedE.add(p.evidence);
      if (!isStr(p.breakText)) errs.push(at + '.breakText: 비어 있지 않은 문자열이어야 한다.');
      if (!isStr(p.reaction)) errs.push(at + '.reaction: 비어 있지 않은 문자열이어야 한다.');
      if (isStr(p.statement) && isStr(p.evidence)) want.add(pairKey(p.statement, p.evidence));
    });
    if (stIds && stSet.size > 0 && usedS.size >= stSet.size) errs.push('statements: 참인 문장(pairs에 없는 문장)이 1개 이상 있어야 한다.');
    if (evSet && evSet.size > 0 && usedE.size >= evSet.size) errs.push('evidence: 미끼 단서(어느 쌍에도 쓰이지 않는 단서)가 1개 이상 있어야 한다.');
  }

  readLines(cfg.wrong, 'wrong', 2, errs);
  if (cfg.denials !== undefined) readLines(cfg.denials, 'denials', 1, errs);
  if (cfg.facts !== undefined) {
    if (!isObj(cfg.facts)) errs.push('facts: { 단서 id: 핵심 한 줄 } 객체여야 한다.');
    else {
      Object.keys(cfg.facts).forEach((id) => {
        if (!evSet || !evSet.has(id)) errs.push('facts.' + id + ': evidence 목록에 없는 단서다.');
        const line = cfg.facts[id];
        if (!isStr(line)) errs.push('facts.' + id + ': 비어 있지 않은 문자열이어야 한다.');
        else if (charCount(line) > FACT_MAX) errs.push('facts.' + id + ': ' + FACT_MAX + '자 이하여야 한다(지금 ' + charCount(line) + '자).');
      });
    }
  }
  if (cfg.truthLine !== undefined && !isStr(cfg.truthLine)) errs.push('truthLine: 쓰려면 비어 있지 않은 문자열이어야 한다.');
  if (cfg.truthRule !== undefined && cfg.truthRule !== 'trap' && cfg.truthRule !== 'hold') errs.push('truthRule: "trap" | "hold" 중 하나여야 한다.');
  if (cfg.breakoff !== undefined && (!isStr(cfg.breakoff) || charCount(cfg.breakoff) > BREAKOFF_MAX)) errs.push('breakoff: 쓰려면 ' + BREAKOFF_MAX + '자 이하의 문자열이어야 한다.');

  if (cfg.words !== undefined) {
    if (!isObj(cfg.words)) errs.push('words: { 칸: 화면에 쓸 말 } 객체여야 한다.');
    else {
      Object.keys(cfg.words).forEach((k) => {
        const at = 'words.' + k + ': ';
        const word = cfg.words[k];
        if (!own(WORD_MAX, k)) { errs.push(at + '없는 칸이다(' + Object.keys(WORD_MAX).join(' · ') + ').'); return; }
        if (!isStr(word)) { errs.push(at + '비어 있지 않은 문자열이어야 한다.'); return; }
        const n = charCount(word);
        if (k === 'stamp' ? n !== WORD_MAX.stamp : n > WORD_MAX[k]) {
          errs.push(at + (k === 'stamp' ? '두 글자여야 한다' : WORD_MAX[k] + '자 이하여야 한다') + '(지금 ' + n + '자).');
        }
        if (hasGloss(word)) errs.push(at + '풀이 마크업([[ ]])을 쓸 수 없다.');
      });
    }
  }

  const sol = cfg.solution;
  if (!isObj(sol) || !Array.isArray(sol.pairs)) {
    errs.push('solution.pairs: [[문장 id, 단서 id], …] 배열이어야 한다.');
  } else {
    const got = new Set();
    sol.pairs.forEach((a, i) => {
      if (!Array.isArray(a) || a.length !== 2 || !isStr(a[0]) || !isStr(a[1])) { errs.push('solution.pairs[' + i + ']: [문장 id, 단서 id] 여야 한다.'); return; }
      const key = pairKey(a[0], a[1]);
      if (got.has(key)) errs.push('solution.pairs[' + i + ']: ' + show(a) + ' 가 중복된다.');
      else if (!want.has(key)) errs.push('solution.pairs[' + i + ']: ' + show(a) + ' 는 pairs에 없는 쌍이다.');
      got.add(key);
    });
    want.forEach((key) => { if (!got.has(key)) errs.push('solution.pairs: pairs의 ' + key + ' 가 빠졌다.'); });
  }
}

function validateLinks(cfg, errs) {
  const entIds = readItems(cfg.entities, 'entities', 'label', errs);
  if (entIds) {
    if (outside(entIds.length, 4, 7)) errs.push('entities: 4~7개여야 한다 (현재 ' + entIds.length + '개).');
    cfg.entities.forEach((e, i) => {
      if (!isObj(e)) return;
      ['x', 'y'].forEach((k) => {
        if (!isNum(e[k]) || outside(e[k], 0.08, 0.92)) errs.push('entities[' + i + '].' + k + ': 0.08~0.92 사이의 수여야 한다 (현재 ' + show(e[k]) + ').');
      });
      if (e.asset !== undefined && !isStr(e.asset)) errs.push('entities[' + i + '].asset: 쓰려면 비어 있지 않은 문자열이어야 한다.');
    });
    for (let i = 0; i < cfg.entities.length; i += 1) {
      for (let j = i + 1; j < cfg.entities.length; j += 1) {
        const a = cfg.entities[i];
        const b = cfg.entities[j];
        if (!isObj(a) || !isObj(b) || !isNum(a.x) || !isNum(a.y) || !isNum(b.x) || !isNum(b.y)) continue;
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d < 0.18 - 1e-9) errs.push('entities[' + i + ']·[' + j + ']: 너무 가깝다 (거리 ' + d.toFixed(3) + ' < 0.18).');
      }
    }
  }
  const entSet = new Set((entIds || []).filter(isStr));

  const evSet = readIds(cfg.evidence, 'evidence', errs);
  if (evSet && cfg.evidence.length < 1) errs.push('evidence: 단서가 1개 이상 있어야 한다.');

  const want = new Set();
  const duos = new Set();
  if (!Array.isArray(cfg.links)) {
    errs.push('links: 배열이어야 한다.');
  } else {
    if (outside(cfg.links.length, 3, 6)) errs.push('links: 3~6개여야 한다 (현재 ' + cfg.links.length + '개).');
    cfg.links.forEach((l, i) => {
      const at = 'links[' + i + ']';
      if (!isObj(l)) { errs.push(at + ': 객체여야 한다.'); return; }
      const okA = isStr(l.a) && entSet.has(l.a);
      const okB = isStr(l.b) && entSet.has(l.b);
      if (!okA) errs.push(at + '.a: ' + show(l.a) + ' 는 entities에 없는 id다.');
      if (!okB) errs.push(at + '.b: ' + show(l.b) + ' 는 entities에 없는 id다.');
      if (okA && okB) {
        if (l.a === l.b) errs.push(at + ': a와 b가 같다.');
        else if (duos.has(duoKey(l.a, l.b))) errs.push(at + ': ' + show(l.a) + '—' + show(l.b) + ' 연결이 중복된다.');
        else duos.add(duoKey(l.a, l.b));
      }
      const okE = isStr(l.evidence) && !!evSet && evSet.has(l.evidence);
      if (!okE) errs.push(at + '.evidence: ' + show(l.evidence) + ' 는 evidence 목록에 없다.');
      if (!isStr(l.label)) errs.push(at + '.label: 비어 있지 않은 문자열이어야 한다.');
      if (!isStr(l.text)) errs.push(at + '.text: 비어 있지 않은 문자열이어야 한다.');
      if (okA && okB && okE && l.a !== l.b) want.add(linkKey(l.a, l.b, l.evidence));
    });
  }

  readLines(cfg.wrong, 'wrong', 1, errs);

  const sol = cfg.solution;
  if (!isObj(sol) || !Array.isArray(sol.links)) {
    errs.push('solution.links: [[a, b, 단서 id], …] 배열이어야 한다.');
  } else {
    const got = new Set();
    sol.links.forEach((a, i) => {
      if (!Array.isArray(a) || a.length !== 3 || !a.every(isStr)) { errs.push('solution.links[' + i + ']: [a, b, 단서 id] 여야 한다.'); return; }
      const key = linkKey(a[0], a[1], a[2]);
      if (got.has(key)) errs.push('solution.links[' + i + ']: ' + show(a) + ' 가 중복된다.');
      else if (!want.has(key)) errs.push('solution.links[' + i + ']: ' + show(a) + ' 는 links에 없는 연결이다.');
      got.add(key);
    });
    want.forEach((key) => { if (!got.has(key)) errs.push('solution.links: links의 ' + key + ' 가 빠졌다.'); });
  }
}

export function validateConfig(config) {
  if (!isObj(config)) return ['deduction: 설정이 객체가 아니다.'];
  const errs = [];
  if (config.type !== TYPE) errs.push('type: ' + show(TYPE) + ' 이어야 한다 (현재 ' + show(config.type) + ').');
  if (config.mode === 'grid') validateGrid(config, errs);
  else if (config.mode === 'contradiction') validateContradiction(config, errs);
  else if (config.mode === 'links') validateLinks(config, errs);
  else errs.push('mode: "grid" | "contradiction" | "links" 중 하나여야 한다 (현재 ' + show(config.mode) + ').');
  return errs.map((msg) => 'deduction' + (isStr(config.mode) ? '/' + config.mode : '') + ' · ' + msg);
}

export function checkSolution(config, attempt = config && config.solution) {
  try {
    if (!isObj(config)) return false;
    if (config.mode === 'grid') return checkGrid(config, attempt);
    if (config.mode === 'contradiction') return checkPairs(config, attempt);
    if (config.mode === 'links') return checkLinks(config, attempt);
  } catch (e) {
    return false;   // 형식이 깨진 설정이나 시도는 오답이다
  }
  return false;
}

// ─────────────────────────────────────────────────────────────────────────────
// 조작부 공통 도구
// ─────────────────────────────────────────────────────────────────────────────

const LINES = {
  gridWrong: [
    '장부 어딘가와 어긋난다. 한 줄씩 다시 대조한다.',
    '이 배치라면 단서 하나가 거짓이 된다. 장부는 거짓말을 하지 않는다.',
    '아직 아니다. 서두를 까닭은 없다.',
  ],
  gridOpen: '자리가 정해지지 않은 사람이 남아 있다.',
  gridClash: '한 사람이 두 곳에 설 수는 없다. 한 자리에 두 사람이 설 수도 없다.',
  needStatement: '먼저 문장을 하나 고른다.',
  alreadyBroken: '이 문장은 이미 무너졌다. 무너진 것을 두 번 밀 필요는 없다.',
  needTwo: '실은 두 사람 사이에 건다. 두 사람을 고른다.',
  needThreadEvidence: '실을 걸 물증을 하나 집는다.',
  alreadyTied: '그 실은 이미 걸려 있다.',
  tieWrong: ['그 물증으로는 두 사람이 이어지지 않는다.'],
};

// 모순 격파의 화면 말 — 사람과 마주 선 대치의 기본 말. config.words 가 있는 칸만 바뀐다
const WORDS = {
  unit: '증언',
  who: '',                                    // 비면 '<이름>의 말'
  askKey: '내 물음',
  mini: '모순',
  stamp: '모순',
  next: '다음 말 듣기',
  give: '내민다',
  admit: '인정한다',
  inner: '나의 생각',
  regroup: '나는 물러났다. 식은 생강차를 한 모금 넘겼다. 처음부터 다시 묻는다.',
};
// 설정으로 정하지 않는 나머지 말. foe = 사람과의 대치 / own = 내가 적은 글과의 대치(words 를 쓸 때)
const TONE = {
  foe: {
    held: '쥔 물증',
    given: '내민 물증',
    needEvidence: '꽂을 물증을 하나 집는다.',
    spent: '그 물증은 이미 제자리에 꽂혔다.',
    holds: '이 문장은 무너지지 않는다. 사실이기 때문이다.',
    breakoff: '더는 들을 말이 없소. 물러가시오.',
    pinWrong: ['그 물증은 이 문장에 닿지 않는다.', '아니다. 물증을 다시 본다.'],
    denials: ['그것으로는 이 말이 흔들리지 않소.', '그것이 이 말과 무슨 상관이오.'],
    guide: '',                                // 첫 줄은 셸의 것을 그대로 둔다
    rest: '남은 말은 참이다. 아래 단추로 ',
  },
  own: {
    held: '고른 것',
    given: '대어 본 것',
    needEvidence: '먼저 본 것을 하나 고른다.',
    spent: '그것으로는 이미 한 줄을 그었다.',
    holds: '이 줄은 그어지지 않는다. 사실이기 때문이다.',
    breakoff: '그만 읽는다. 더 볼 것이 없다.',
    pinWrong: ['그것은 이 줄에 닿지 않는다.', '아니다. 본 것을 다시 본다.'],
    denials: ['그것은 이 줄과 상관이 없다.'],
    guide: '본 것을 고르고, 거짓인 줄에 ',
    rest: '남은 줄은 참이다. 아래 단추로 ',
  },
};

function px(v) { return (Math.round(v * 100) / 100) + 'px'; }

function h(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls.split(' ').map((c) => P + c).join(' ');
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

function btn(cls, text) {
  const node = h('button', 'btn ' + cls, text);
  node.type = 'button';
  return node;
}

function svgNode(tag, cls) {
  const node = document.createElementNS(SVGNS, tag);
  if (cls) node.setAttribute('class', cls.split(' ').map((c) => P + c).join(' '));
  return node;
}

// 수명 관리: 리스너·타이머·rAF·옵저버를 한곳에 모아 destroy()에서 남김없이 걷는다.
function makeKit(ctx) {
  const offs = [];
  const timers = new Set();
  const frames = new Set();
  const observers = [];
  let dead = false;
  let reduced = !!ctx.reducedMotion;
  try {
    if (!reduced && typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      reduced = !!window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }
  } catch (e) { reduced = !!ctx.reducedMotion; }

  const kit = {
    reduced,
    fast: false,     // debugSolve가 켠다: 연출 시간을 줄인다
    done: false,     // ctx.solved()를 이미 불렀는가
    on(target, type, fn, opts) {
      target.addEventListener(type, fn, opts);
      offs.push(() => target.removeEventListener(type, fn, opts));
    },
    t(ms) { return kit.fast ? Math.round(ms * 0.03) : ms; },
    later(fn, ms) {
      const id = setTimeout(() => { timers.delete(id); if (!dead) fn(); }, ms);
      timers.add(id);
      return id;
    },
    cancel(id) { if (id) { clearTimeout(id); timers.delete(id); } },
    frame(fn) {
      const id = requestAnimationFrame((time) => { frames.delete(id); if (!dead) fn(time); });
      frames.add(id);
      return id;
    },
    cancelFrame(id) { if (id) { cancelAnimationFrame(id); frames.delete(id); } },
    observe(target, fn) {
      if (typeof ResizeObserver === 'function') {
        const ro = new ResizeObserver(() => { if (!dead) fn(); });
        ro.observe(target);
        observers.push(ro);
      } else {
        kit.on(window, 'resize', fn);
      }
    },
    sfx(name) { try { if (ctx.audio && typeof ctx.audio.sfx === 'function') ctx.audio.sfx(name); } catch (e) { /* 소리는 없어도 된다 */ } },
    hap(kind) { try { if (ctx.haptics && typeof ctx.haptics[kind] === 'function') ctx.haptics[kind](); } catch (e) { /* 햅틱도 마찬가지 */ } },
    say(text) { try { if (typeof ctx.say === 'function') ctx.say(text); } catch (e) { /* 셸이 없을 때 */ } },
    mistake() { try { if (typeof ctx.mistake === 'function') ctx.mistake(); } catch (e) { /* 셸이 없을 때 */ } },
    // 심장 소리. 퍼즐이 켠 박동은 destroy()가 반드시 멎게 한다.
    heartOn: false,
    heart(bpm) {
      const n = Number(bpm) || 0;
      if (!n && !kit.heartOn) return;
      kit.heartOn = n > 0;
      try { if (ctx.audio && typeof ctx.audio.heartbeat === 'function') ctx.audio.heartbeat(n); } catch (e) { /* 소리 없음 */ }
    },
    finish() {
      if (kit.done || dead) return;
      kit.done = true;
      if (typeof ctx.solved === 'function') ctx.solved();
    },
    // 떼는 순간 손가락이 그 요소 위에 있으면 탭이다. 키보드(Enter/Space)도 받는다.
    tap(node, fn) {
      let pid = null;
      const release = () => { pid = null; node.classList.remove(P + 'press'); };
      kit.on(node, 'pointerdown', (e) => {
        if (pid !== null || (e.pointerType === 'mouse' && e.button !== 0)) return;
        pid = e.pointerId;
        node.classList.add(P + 'press');
        try { node.setPointerCapture(e.pointerId); } catch (err) { /* 캡처 실패는 무시 */ }
      });
      kit.on(node, 'pointerup', (e) => {
        if (e.pointerId !== pid) return;
        const r = node.getBoundingClientRect();
        const inside = e.clientX >= r.left - 8 && e.clientX <= r.right + 8 && e.clientY >= r.top - 8 && e.clientY <= r.bottom + 8;
        release();
        if (inside) fn(e);
      });
      kit.on(node, 'pointercancel', (e) => { if (e.pointerId === pid) release(); });
      kit.on(node, 'keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(e); }
      });
    },
    // 클래스를 뗐다 붙여 CSS 키프레임을 처음부터 다시 돌린다.
    replay(node, cls) {
      node.classList.remove(P + cls);
      void node.offsetWidth;
      node.classList.add(P + cls);
    },
    destroy() {
      kit.heart(0);
      dead = true;
      offs.splice(0).forEach((off) => off());
      timers.forEach((id) => clearTimeout(id));
      timers.clear();
      frames.forEach((id) => cancelAnimationFrame(id));
      frames.clear();
      observers.splice(0).forEach((ro) => ro.disconnect());
    },
  };
  return kit;
}

// 글이 상자에 들어갈 때까지 글자 크기를 줄인다(이분 탐색).
function fitText(node, box, maxPx, minPx) {
  const fits = () => node.offsetHeight <= box.clientHeight + 0.5 && node.scrollWidth <= box.clientWidth + 0.5;
  node.style.fontSize = px(maxPx);
  if (box.clientHeight <= 0 || fits()) return;
  let lo = minPx;
  let hi = maxPx;
  for (let i = 0; i < 7; i += 1) {
    const mid = (lo + hi) / 2;
    node.style.fontSize = px(mid);
    if (fits()) lo = mid; else hi = mid;
  }
  node.style.fontSize = px(Math.floor(lo * 2) / 2);
}

// 포인터로 끄는 스크롤 면(터치·마우스·휠). 네이티브 스크롤에 기대지 않으므로 셸이 touchmove를 막아도 돈다.
// 안의 [data-pzd-tap] 요소는 끌지 않고 뗐을 때 onTap(요소)로 전달된다.
function makeScroller(kit, view, inner, axis, onTap, onMove) {
  const horiz = axis === 'x';
  const st = { pos: 0, max: 0, pid: null, from: 0, cross: 0, fromPos: 0, drag: false, item: null, vel: 0, lastT: 0, lastP: 0, raf: 0, goal: null };
  view.classList.add(P + 'scroll', P + (horiz ? 'scroll-x' : 'scroll-y'));
  inner.classList.add(P + 'scroll-in');

  const limit = (p) => clamp(p, 0, st.max);
  function apply(p) {
    st.pos = p;
    inner.style.transform = horiz ? 'translate3d(' + px(-p) + ',0,0)' : 'translate3d(0,' + px(-p) + ',0)';
    view.classList.toggle(P + 'can-prev', p > 1.5);
    view.classList.toggle(P + 'can-next', p < st.max - 1.5);
    if (onMove) onMove(p);
  }
  function halt() {
    kit.cancelFrame(st.raf);
    st.raf = 0;
    st.goal = null;
    st.vel = 0;
  }
  function loop() {
    let last = 0;
    const step = (time) => {
      st.raf = 0;
      const dt = last ? Math.min(40, time - last) : 16;
      last = time;
      let p = st.pos;
      if (st.goal !== null) {
        p += (st.goal - p) * Math.min(1, dt / 80);
        if (Math.abs(st.goal - p) < 0.6) { apply(st.goal); st.goal = null; return; }
      } else {
        p += st.vel * dt;
        st.vel *= Math.pow(0.93, dt / 16);
        const edge = limit(p);
        if (edge !== p) { p += (edge - p) * Math.min(1, dt / 60); st.vel *= 0.5; }
        if (Math.abs(st.vel) < 0.03 && Math.abs(edge - p) < 0.6) { apply(edge); return; }
      }
      apply(p);
      st.raf = kit.frame(step);
    };
    kit.cancelFrame(st.raf);
    st.raf = kit.frame(step);
  }
  function refresh() {
    const viewSize = horiz ? view.clientWidth : view.clientHeight;
    const fullSize = horiz ? inner.offsetWidth : inner.offsetHeight;
    st.max = Math.max(0, Math.round(fullSize - viewSize));
    if (st.pid === null) { halt(); apply(limit(st.pos)); }
  }
  function reveal(child) {
    if (!child || st.pid !== null) return;
    const start = horiz ? child.offsetLeft : child.offsetTop;
    const size = horiz ? child.offsetWidth : child.offsetHeight;
    const viewSize = horiz ? view.clientWidth : view.clientHeight;
    let goal = st.pos;
    if (start - 10 < st.pos) goal = start - 10;
    else if (start + size + 10 > st.pos + viewSize) goal = start + size + 10 - viewSize;
    goal = limit(goal);
    if (Math.abs(goal - st.pos) < 1) return;
    halt();
    if (kit.reduced || kit.fast) { apply(goal); return; }
    st.goal = goal;
    loop();
  }
  const along = (e) => (horiz ? e.clientX : e.clientY);
  const across = (e) => (horiz ? e.clientY : e.clientX);
  function drop() {
    if (st.item) st.item.classList.remove(P + 'press');
    st.pid = null;
    st.item = null;
    st.drag = false;
  }

  kit.on(view, 'pointerdown', (e) => {
    if (st.pid !== null || (e.pointerType === 'mouse' && e.button !== 0)) return;
    halt();
    st.pid = e.pointerId;
    st.from = along(e);
    st.cross = across(e);
    st.fromPos = st.pos;
    st.drag = false;
    st.lastT = e.timeStamp;
    st.lastP = st.from;
    const hit = e.target && typeof e.target.closest === 'function' ? e.target.closest('[data-pzd-tap]') : null;
    st.item = hit && view.contains(hit) ? hit : null;
    if (st.item) st.item.classList.add(P + 'press');
    try { view.setPointerCapture(e.pointerId); } catch (err) { /* 캡처 실패는 무시 */ }
  });
  kit.on(view, 'pointermove', (e) => {
    if (e.pointerId !== st.pid) return;
    const d = along(e) - st.from;
    if (!st.drag && st.max > 0 && Math.abs(d) > 8 && Math.abs(d) >= Math.abs(across(e) - st.cross)) {
      st.drag = true;
      if (st.item) st.item.classList.remove(P + 'press');
    }
    if (!st.drag) return;
    let p = st.fromPos - d;
    if (p < 0) p *= 0.35;
    else if (p > st.max) p = st.max + (p - st.max) * 0.35;
    apply(p);
    const dt = e.timeStamp - st.lastT;
    if (dt > 0) {
      st.vel = st.vel * 0.4 + (-(along(e) - st.lastP) / dt) * 0.6;
      st.lastT = e.timeStamp;
      st.lastP = along(e);
    }
  });
  kit.on(view, 'pointerup', (e) => {
    if (e.pointerId !== st.pid) return;
    const item = st.item;
    const dragged = st.drag;
    const idle = e.timeStamp - st.lastT > 90;
    drop();
    if (dragged) {
      if (idle || kit.reduced) st.vel = 0;
      st.vel = clamp(st.vel, -2.4, 2.4);
      loop();
      return;
    }
    if (!item) return;
    const r = item.getBoundingClientRect();
    if (e.clientX >= r.left - 6 && e.clientX <= r.right + 6 && e.clientY >= r.top - 6 && e.clientY <= r.bottom + 6) onTap(item, e);
  });
  kit.on(view, 'pointercancel', (e) => {
    if (e.pointerId !== st.pid) return;
    const dragged = st.drag;
    drop();
    if (dragged) { st.vel = 0; loop(); }
  });
  kit.on(view, 'wheel', (e) => {
    if (st.max <= 0) return;
    e.preventDefault();
    halt();
    const delta = horiz && Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    apply(limit(st.pos + delta));
  }, { passive: false });
  kit.on(view, 'keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const hit = e.target && typeof e.target.closest === 'function' ? e.target.closest('[data-pzd-tap]') : null;
    if (hit && view.contains(hit)) { e.preventDefault(); onTap(hit, e); }
  });

  kit.observe(view, refresh);
  kit.observe(inner, refresh);
  apply(0);
  return { refresh, reveal };
}

function firstGlyph(text) {
  const s = String(text || '').trim();
  return s ? Array.from(s)[0] : '·';
}

// 그림 칸을 채운다. 에셋이 없거나 아트가 실패하면 첫 글자를 새긴 황동 원판으로 대신한다.
function fillArt(ctx, host, asset, fallbackLabel, opts) {
  let markup = '';
  if (asset && ctx.art && typeof ctx.art.svg === 'function') {
    try { markup = ctx.art.svg(asset, opts) || ''; } catch (e) { markup = ''; }
  }
  if (typeof markup === 'string' && markup.indexOf('<svg') !== -1) {
    host.innerHTML = markup;
  } else {
    host.classList.add(P + 'art-none');
    host.textContent = firstGlyph(fallbackLabel);
  }
}

function clueInfo(ctx, id) {
  let info = null;
  try { info = typeof ctx.clue === 'function' ? ctx.clue(id) : null; } catch (e) { info = null; }
  return {
    id,
    name: info && isStr(info.name) ? info.name : String(id),
    short: info && isStr(info.short) ? info.short : '',
    asset: info && isStr(info.asset) ? info.asset : null,
  };
}

// 물증 쟁반: 가로로 끄는 단서 칩 줄. 모순 격파와 배후 연결이 함께 쓴다.
function buildTray(kit, ctx, ids, onPick) {
  const view = h('div', 'tray');
  const inner = h('div', 'tray-in');
  const chips = new Map();
  ids.forEach((id) => {
    const info = clueInfo(ctx, id);
    const chip = btn('chip');
    chip.setAttribute('data-pzd-tap', '1');
    chip.setAttribute('data-id', id);
    chip.setAttribute('aria-label', info.name);
    const thumb = h('span', 'chip-thumb');
    fillArt(ctx, thumb, info.asset, info.name, { plain: true, label: false });
    chip.append(thumb, h('span', 'chip-name', info.name), h('span', 'chip-used'));
    inner.appendChild(chip);
    chips.set(id, { chip, info });
  });
  view.appendChild(inner);
  const scroller = makeScroller(kit, view, inner, 'x', (item) => onPick(item.getAttribute('data-id')));
  return {
    view,
    scroller,
    info(id) { const c = chips.get(id); return c ? c.info : clueInfo(ctx, id); },
    paint(selected, spent) {
      chips.forEach((c, id) => {
        c.chip.classList.toggle(P + 'is-on', id === selected);
        c.chip.classList.toggle(P + 'is-spent', spent.has(id));
        c.chip.setAttribute('aria-pressed', id === selected ? 'true' : 'false');
      });
    },
    reveal(id) { const c = chips.get(id); if (c) scroller.reveal(c.chip); },
  };
}

// 아래 줄: 왼쪽 두 줄 글(쪽지) + 오른쪽 실행 버튼.
function buildBar(kit, label, onCommit) {
  const bar = h('div', 'bar');
  const strip = h('div', 'strip');
  const head = h('div', 'strip-head');
  const body = h('div', 'strip-body');
  strip.append(head, body);
  const commit = btn('key commit', label);
  kit.tap(commit, onCommit);
  bar.append(strip, commit);
  return { bar, strip, head, body, commit };
}

function buildPips(count) {
  const box = h('div', 'pips');
  const pips = [];
  for (let i = 0; i < count; i += 1) { const pip = h('i', 'pip'); box.appendChild(pip); pips.push(pip); }
  return { box, paint(done) { pips.forEach((pip, i) => pip.classList.toggle(P + 'is-on', i < done)); } };
}

// ─────────────────────────────────────────────────────────────────────────────
// grid — 야간 통금 알리바이 격자
// ─────────────────────────────────────────────────────────────────────────────

function mountGrid(ctx, kit, stage, pad) {
  const cfg = ctx.config;
  const rows = asArray(cfg.rows);
  const cols = asArray(cfg.cols);
  const clues = asArray(cfg.clues);
  const n = rows.length;
  const m = cols.length;
  const marks = rows.map(() => cols.map(() => 0));   // 0 빈칸 · 1 ○ · 2 ✕
  const checked = clues.map(() => false);
  let clueIdx = 0;
  let locked = false;
  let wrongIdx = 0;

  // ── stage: 한지 쪽지 한 장에 단서 하나 ──
  stage.classList.add(P + 'g-stage');
  const slip = h('div', 'g-slip');
  const slipHead = h('div', 'g-slip-head');
  const slipNo = h('span', 'g-slip-no');
  const slipMark = h('span', 'g-slip-mark', '확인함');
  slipHead.append(slipNo, slipMark);
  const slipBody = h('div', 'g-slip-body');
  const slipText = h('p', 'g-slip-text');
  const result = h('div', 'g-result');
  const resultLines = rows.map((r) => {
    const line = h('div', 'g-result-line');
    const where = h('span', 'g-result-where');
    line.append(h('i', 'g-result-o'), h('span', 'g-result-who', r.label), h('i', 'g-result-dash'), where);
    result.appendChild(line);
    return { line, where };
  });
  slipBody.append(slipText, result);
  slip.append(slipHead, slipBody);
  const pipBox = h('div', 'g-pips');
  const pips = clues.map(() => { const pip = h('i', 'g-pip'); pipBox.appendChild(pip); return pip; });
  stage.append(slip, pipBox);

  // ── pad: 표 + 아래 줄 ──
  pad.classList.add(P + 'g-pad');
  const wrap = h('div', 'g-wrap');
  const table = h('div', 'g-table');
  table.appendChild(h('div', 'g-corner'));
  const colHeads = cols.map((c) => {
    const cell = h('div', 'g-ch');
    const label = h('span', 'g-ht', c.label);
    cell.appendChild(label);
    table.appendChild(cell);
    return { cell, label };
  });
  const rowHeads = [];
  const cells = rows.map((r, ri) => {
    const head = h('div', 'g-rh');
    const label = h('span', 'g-ht', r.label);
    head.appendChild(label);
    table.appendChild(head);
    rowHeads.push({ cell: head, label });
    return cols.map((c, ci) => {
      const cell = btn('g-cell');
      cell.setAttribute('data-m', '0');
      cell.append(h('i', 'g-o'), h('i', 'g-x'));
      kit.tap(cell, () => cycle(ri, ci));
      table.appendChild(cell);
      return cell;
    });
  });
  wrap.appendChild(table);
  const legend = h('div', 'g-legend');
  legend.append(h('i', 'g-legend-o'), h('span', '', '그 자리다'), h('i', 'g-legend-x'), h('span', '', '아니다'), h('span', 'g-legend-tip', '한 번 더 누르면 지워진다'));
  const bar = h('div', 'g-bar');
  const btnNext = btn('key g-next');
  const nextNo = h('span', 'g-next-no');
  btnNext.append(h('span', 'g-next-key', '단서'), nextNo, h('i', 'tri'));
  const btnCheck = btn('key g-check');
  btnCheck.append(h('i', 'g-check-box'), h('span', '', '확인함'));
  const btnCommit = btn('key commit', '결론 내리기');
  bar.append(btnNext, btnCheck, btnCommit);
  pad.append(wrap, legend, bar);

  const MARK_WORD = ['빈칸', '그 자리다', '아니다'];
  function paintCell(ri, ci) {
    const cell = cells[ri][ci];
    cell.setAttribute('data-m', String(marks[ri][ci]));
    cell.setAttribute('aria-label', rows[ri].label + ' · ' + cols[ci].label + ' — ' + MARK_WORD[marks[ri][ci]]);
  }
  function rowCount(ri) { return marks[ri].filter((v) => v === 1).length; }
  function colCount(ci) { return marks.filter((row) => row[ci] === 1).length; }
  function isComplete() {
    for (let i = 0; i < n; i += 1) if (rowCount(i) !== 1) return false;
    for (let j = 0; j < m; j += 1) if (colCount(j) !== 1) return false;
    return true;
  }
  function hasClash() {
    for (let i = 0; i < n; i += 1) if (rowCount(i) > 1) return true;
    for (let j = 0; j < m; j += 1) if (colCount(j) > 1) return true;
    return false;
  }
  function paintBoard() {
    for (let i = 0; i < n; i += 1) {
      for (let j = 0; j < m; j += 1) {
        cells[i][j].classList.toggle(P + 'is-clash', marks[i][j] === 1 && (rowCount(i) > 1 || colCount(j) > 1));
      }
    }
    btnCommit.classList.toggle(P + 'is-ready', isComplete());
  }
  function paintHot(ri, ci) {
    rowHeads.forEach((hd, i) => hd.cell.classList.toggle(P + 'is-hot', i === ri));
    colHeads.forEach((hd, j) => hd.cell.classList.toggle(P + 'is-hot', j === ci));
  }
  function cycle(ri, ci) {
    if (locked) return;
    marks[ri][ci] = (marks[ri][ci] + 1) % 3;
    paintCell(ri, ci);
    paintHot(ri, ci);
    paintBoard();
    kit.sfx('tick');
    kit.hap('tick');
  }

  function paintClue(animate) {
    const total = clues.length;
    const clue = clues[clueIdx] || { text: '' };
    slipNo.textContent = '단서 ' + (clueIdx + 1) + ' / ' + total;
    nextNo.textContent = (clueIdx + 1) + '/' + total;
    btnNext.setAttribute('aria-label', '단서 ' + (clueIdx + 1) + '/' + total + ' · 다음 단서 보기');
    slipText.textContent = clue.text;
    slip.classList.toggle(P + 'is-checked', !!checked[clueIdx]);
    btnCheck.classList.toggle(P + 'is-on', !!checked[clueIdx]);
    btnCheck.setAttribute('aria-pressed', checked[clueIdx] ? 'true' : 'false');
    pips.forEach((pip, i) => {
      pip.classList.toggle(P + 'is-now', i === clueIdx);
      pip.classList.toggle(P + 'is-checked', !!checked[i]);
    });
    fitSlip();
    if (animate && !kit.reduced) kit.replay(slipBody, 'turn');
  }
  function fitSlip() {
    if (stage.classList.contains(P + 'is-solved')) return;
    const fs = parseFloat(stage.style.fontSize) || 14;
    fitText(slipText, slipBody, fs * 1.42, Math.max(11.5, fs * 0.84));
  }

  kit.tap(btnNext, () => {
    if (locked || !clues.length) return;
    clueIdx = (clueIdx + 1) % clues.length;
    paintClue(true);
    kit.sfx('paper');
    kit.hap('light');
  });
  kit.tap(btnCheck, () => {
    if (locked || !clues.length) return;
    checked[clueIdx] = !checked[clueIdx];
    paintClue(false);
    kit.sfx('tock');
    kit.hap('light');
  });

  function attempt() {
    const out = {};
    rows.forEach((r, ri) => { const ci = marks[ri].indexOf(1); if (ci !== -1) out[r.id] = cols[ci].id; });
    return out;
  }
  function succeed() {
    if (locked) return;
    locked = true;
    pad.classList.add(P + 'is-locked');
    stage.classList.add(P + 'is-solved');
    slip.classList.remove(P + 'is-checked');
    slipNo.textContent = '결론';
    rows.forEach((r, ri) => {
      const ci = marks[ri].indexOf(1);
      resultLines[ri].where.textContent = ci === -1 ? '' : cols[ci].label;
      kit.later(() => {
        if (ci !== -1) cells[ri][ci].classList.add(P + 'is-proof');
        resultLines[ri].line.classList.add(P + 'is-on');
        kit.sfx('tick');
        kit.hap('tick');
      }, kit.t(220 + ri * 300));
    });
    const end = 220 + n * 300 + 260;
    kit.later(() => {
      table.classList.add(P + 'is-sealed');
      kit.sfx('unlock');
      kit.hap('success');
    }, kit.t(end));
    kit.later(() => kit.finish(), kit.t(end + 640));
  }
  function commit() {
    if (locked) return;
    if (!isComplete()) {
      kit.say(hasClash() ? LINES.gridClash : LINES.gridOpen);
      kit.sfx('knock');
      kit.hap('light');
      return;
    }
    if (checkSolution(cfg, attempt())) { succeed(); return; }
    kit.mistake();
    kit.say(LINES.gridWrong[wrongIdx % LINES.gridWrong.length]);
    wrongIdx += 1;
    kit.sfx('fail');
    kit.hap('error');
    if (!kit.reduced) kit.replay(table, 'shake');
  }
  kit.tap(btnCommit, commit);

  function fitHead(hd, basePx) {
    let size = basePx;
    hd.label.style.fontSize = px(size);
    while (size > 9.5 && (hd.label.scrollWidth > hd.cell.clientWidth - 4 || hd.label.offsetHeight > hd.cell.clientHeight - 2)) {
      size -= 0.5;
      hd.label.style.fontSize = px(size);
    }
  }
  function layoutPad() {
    const W = pad.clientWidth;
    const H = pad.clientHeight;
    if (W < 40 || H < 40) return;
    const fs = clamp(W / 25.5, 12.5, 16);
    pad.style.fontSize = px(fs);
    pad.classList.toggle(P + 'roomy', H >= 400);
    pad.classList.toggle(P + 'tight', H < 340);
    const aw = wrap.clientWidth;
    const ah = wrap.clientHeight;
    let headH = clamp(ah * 0.16, 28, 46);
    // 좁은 화면에서는 머리줄을 줄여서라도 칸 높이 44px(터치 타깃 하한)를 지킨다
    if ((ah - headH) / n < 44) headH = Math.max(22, ah - 44 * n);
    const cellH = clamp((ah - headH) / n, 30, 68);
    let rowW = clamp(aw * 0.2, 54, 86);
    const cellW = clamp((aw - rowW) / m, 36, 76);
    rowW = clamp(aw - cellW * m, rowW, 104);
    table.style.gridTemplateColumns = px(rowW) + ' repeat(' + m + ', ' + px(cellW) + ')';
    table.style.gridTemplateRows = px(headH) + ' repeat(' + n + ', ' + px(cellH) + ')';
    table.style.setProperty('--pzd-mark', px(clamp(Math.min(cellW, cellH) * 0.52, 18, 32)));
    colHeads.forEach((hd) => fitHead(hd, fs * 0.9));
    rowHeads.forEach((hd) => fitHead(hd, fs * 0.98));
  }
  function layoutStage() {
    const W = stage.clientWidth;
    const H = stage.clientHeight;
    if (W < 40 || H < 40) return;
    stage.style.fontSize = px(clamp(Math.min(W / 23, H / 15), 13, 17.5));
    fitSlip();
  }
  kit.observe(ctx.pad, layoutPad);
  kit.observe(ctx.stage, layoutStage);

  rows.forEach((r, ri) => cols.forEach((c, ci) => paintCell(ri, ci)));
  paintBoard();
  layoutPad();
  layoutStage();
  paintClue(false);

  return {
    debugSolve() {
      if (locked) return;
      kit.fast = true;
      rows.forEach((r, ri) => cols.forEach((c, ci) => {
        marks[ri][ci] = isObj(cfg.solution) && cfg.solution[r.id] === c.id ? 1 : 0;
        paintCell(ri, ci);
      }));
      paintBoard();
      succeed();
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// contradiction — 모순 격파(심문)
// ─────────────────────────────────────────────────────────────────────────────

function readTime(text) { return clamp(1300 + String(text || '').length * 52, 2200, 4800); }

function mountContradiction(ctx, kit, stage, pad) {
  const cfg = ctx.config;
  const suspect = isObj(cfg.suspect) ? cfg.suspect : {};
  const suspectName = isStr(suspect.name) ? suspect.name : '';
  const statements = asArray(cfg.statements).filter(isObj);
  const evidence = asArray(cfg.evidence).filter(isStr);
  const pairs = asArray(cfg.pairs).filter(isObj);
  const wrongLines = asArray(cfg.wrong).filter(isStr);
  const denials = asArray(cfg.denials).filter(isStr);
  const facts = isObj(cfg.facts) ? cfg.facts : {};
  const truthHolds = cfg.truthRule === 'hold';   // 참 문장에 꽂아도 실수가 아니다(차가운 독백만)
  const truthLine = isStr(cfg.truthLine) ? cfg.truthLine : '';
  const given = isObj(cfg.words) ? cfg.words : null;
  const W = {};
  Object.keys(WORDS).forEach((k) => { W[k] = given && isStr(given[k]) ? given[k] : WORDS[k]; });
  const tone = given ? TONE.own : TONE.foe;
  const guide = (text) => { try { if (typeof ctx.guide === 'function') ctx.guide(text); } catch (e) { /* 셸이 없을 때 */ } };
  const breakoffLine = isStr(cfg.breakoff) ? cfg.breakoff : tone.breakoff;
  let calm = CALM_MAX;        // 남은 평정의 등잔불
  const pairOf = new Map(pairs.map((p) => [p.statement, p]));
  const broken = new Map();   // 문장 id → 그것을 부순 쌍
  const spent = new Set();    // 이미 꽂힌 단서 id
  let sel = statements.length ? statements[0].id : null;   // 지금 듣고 있는 증언
  let ev = null;              // 쥔 물증
  let seq = null;             // 연출 { kind: 'strike' | 'retort', pair, phase, timer, at }
  let locked = false;
  let finishing = false;
  let wrongIdx = 0;
  let denyIdx = 0;
  let strikeTimer = 0;

  // ── stage: 상대의 흉상과 지금 공략하는 증언 한 문장 ──
  stage.classList.add(P + 'c-stage');
  const vignette = h('div', 'c-vignette');
  const figure = h('div', 'c-figure');
  const bust = h('div', 'c-bust');
  fillArt(ctx, bust, suspect.asset, suspectName, { label: false });
  // 얼굴 클로즈업: 3:4 인물 그림(200 정사각 안)에서 머리 · 어깨만 잘라 상자를 채운다
  const bustSvg = bust.querySelector('svg');
  if (bustSvg && /\bj-art-(?:cg|bg)\b/.test(bustSvg.getAttribute('class') || '')) {
    // 상대가 사람이 아니다(책상 위의 수첩): 9:16 그림을 통째로 세우고 아래쪽 책상을 상자 폭에 맞춘다.
    // 상자가 길면 그만큼 위아래가 더 보인다. 그림이 끊겨 다른 그림으로 바뀌면 원래의 자리로 되돌린다.
    bust.classList.add(P + 'is-scene');
    const im = bustSvg.querySelector('image');
    const frame = (box, fit) => { bustSvg.setAttribute('viewBox', box); bustSvg.setAttribute('preserveAspectRatio', 'xMidYMid ' + fit); };
    if (im) {
      const whole = bustSvg.getAttribute('viewBox');
      im.setAttribute('height', '711');         // 폭 400 의 9:16
      frame('37 270 356 240', 'meet');
      kit.on(im, 'error', () => frame(whole, 'slice'));
    }
  } else if (bustSvg) { bustSvg.setAttribute('viewBox', '52 10 96 140'); bustSvg.setAttribute('preserveAspectRatio', 'xMidYMin slice'); }
  figure.append(bust, h('div', 'c-name', suspectName), h('div', 'c-role', isStr(suspect.role) ? suspect.role : ''));
  // 평정의 등잔불 셋: 헛짚을 때마다 하나씩 꺼진다
  const flames = h('div', 'c-flames');
  flames.setAttribute('role', 'img');
  const flameEls = [];
  for (let i = 0; i < CALM_MAX; i += 1) {
    const f = h('span', 'c-flame');
    f.innerHTML = '<svg viewBox="0 0 12 18" aria-hidden="true"><path d="M6 1 C8.6 5 10.5 7.6 10.5 11.4 A4.5 4.5 0 0 1 1.5 11.4 C1.5 8.2 3.6 6.2 4.6 3.6 C5.4 5.6 6.2 6.4 6 1 Z"/></svg>';
    flames.appendChild(f);
    flameEls.push(f);
  }
  figure.appendChild(flames);
  const strain = h('div', 'c-strain');
  const speech = h('div', 'c-speech');
  const speaker = h('div', 'c-speaker');
  const speakerNo = h('span', 'c-speaker-no');
  const speakerWho = h('span', 'c-speaker-who');
  const speakerMini = h('span', 'c-mini', W.mini);
  speaker.append(speakerNo, speakerWho, speakerMini);
  const box = h('div', 'c-box');
  const layerQuote = h('div', 'c-layer c-layer-quote');
  const quote = h('p', 'c-quote');
  const stamp = h('div', 'c-stamp');
  Array.from(W.stamp).forEach((ch) => stamp.appendChild(h('span', '', ch)));
  layerQuote.append(quote, stamp);
  const layerLine = h('div', 'c-layer c-layer-line');
  const lineWho = h('div', 'c-line-who');
  const lineText = h('p', 'c-line');
  layerLine.append(lineWho, lineText);
  box.append(layerQuote);
  // 그 말을 끌어낸 내 물음(statements[].ask) — 말이 무엇에 대한 대답인지 보여야 물증과 맞대어 볼 수 있다
  const ask = h('p', 'c-ask');
  const askKey = h('span', 'c-ask-key', W.askKey);
  const askText = h('span', 'c-ask-text');
  ask.append(askKey, askText);
  speech.append(speaker, ask, box);
  const slot = h('div', 'c-slot');
  const slotKey = h('span', 'c-slot-key');
  const slotText = h('span', 'c-slot-text');
  slot.append(slotKey, slotText);
  const pips = buildPips(pairs.length);
  pips.box.classList.add(P + 'c-pips');
  stage.append(figure, speech, slot, pips.box, strain, vignette);

  // ── pad: 증거 카드(제목 + 핵심 한 줄) · [다음 말 듣기] · [내민다 / 인정한다] ──
  pad.classList.add(P + 'c-pad');
  const cardView = h('div', 'list');
  const cardIn = h('div', 'list-in');
  const cards = new Map();
  evidence.forEach((id) => {
    const info = clueInfo(ctx, id);
    const card = btn('evc');
    card.setAttribute('data-pzd-tap', '1');
    card.setAttribute('data-id', id);
    card.setAttribute('aria-label', info.name);
    const thumb = h('span', 'chip-thumb');
    fillArt(ctx, thumb, info.asset, info.name, { plain: true, label: false });
    const body = h('span', 'evc-body');
    body.append(h('b', 'evc-name', info.name), h('span', 'evc-fact', isStr(facts[id]) ? facts[id] : info.short));
    card.append(thumb, body, h('span', 'chip-used'));
    cardIn.appendChild(card);
    cards.set(id, { card, info });
  });
  // 접힌 아래에 카드가 남았으면 몇 장인지 적는다(낮은 화면에서는 마지막 물증이 통째로 가려진다)
  const more = h('div', 'c-more');
  let mids = [];       // 카드마다 가운데의 높이
  let viewH = 0;
  let below = -1;
  function measureCards() {
    viewH = cardView.clientHeight;
    mids = Array.from(cards.values(), (c) => c.card.offsetTop + c.card.offsetHeight / 2);
  }
  function countBelow(pos) {
    const n = mids.filter((y) => y > pos + viewH - 14).length;
    if (n === below) return;
    below = n;
    if (n) more.textContent = '아래에 ' + n + '장 더';
    more.classList.toggle(P + 'is-empty', !n);
  }
  cardView.append(cardIn, more);
  const cardList = makeScroller(kit, cardView, cardIn, 'y', (item) => pickEvidence(item.getAttribute('data-id')), countBelow);
  const bar = h('div', 'bar c-bar');
  const nextBtn = btn('key c-next', W.next);
  const commitBtn = btn('key commit', W.give);
  kit.tap(nextBtn, () => nextStatement());
  kit.tap(commitBtn, () => commit());
  bar.append(nextBtn, commitBtn);
  // 받아침 · 독백 · 결렬은 하단 가운데의 묵직한 대사 카드로 뜬다(위에는 얼굴과 공략 중인 증언이 남는다)
  const cover = h('div', 'c-cover');
  cover.append(layerLine, h('span', 'c-cover-hint', '두드리면 넘어간다'));
  kit.tap(cover, () => advance());
  pad.append(cardView, bar, cover);

  const statementById = (id) => statements.find((s) => s.id === id) || null;
  const speakerOf = (st) => (st && isStr(st.speaker) ? st.speaker : suspectName);
  const info = (id) => { const c = cards.get(id); return c ? c.info : clueInfo(ctx, id); };
  const liesLeft = () => pairs.length - broken.size;
  const admitting = () => !finishing && liesLeft() <= 0;   // 거짓을 다 부쉈다: 참 문장만 남았다

  function fitQuote() {
    const fs = parseFloat(stage.style.fontSize) || 14;
    fitText(quote, layerQuote, fs * 1.36, Math.max(11.5, fs * 0.86));
    const pfs = parseFloat(pad.style.fontSize) || 14;
    fitText(lineText, layerLine, pfs * 1.42, Math.max(12, pfs * 0.92));
  }
  function paintStage() {
    const st = statementById(sel);
    const idx = st ? statements.indexOf(st) : -1;
    const isBroken = !!st && broken.has(st.id);
    speakerNo.textContent = st ? W.unit + ' ' + (NUM[idx] || String(idx + 1)) : '';
    speakerWho.textContent = st ? (W.who || speakerOf(st) + '의 말') : '';
    speaker.classList.toggle(P + 'is-broken', isBroken);
    const asked = st && isStr(st.ask) ? st.ask : '';
    askText.textContent = asked;
    ask.classList.toggle(P + 'is-empty', !asked);
    quote.textContent = st ? '“' + st.text + '”' : '';
    layerQuote.classList.toggle(P + 'is-broken', isBroken);
    layerQuote.classList.toggle(P + 'is-struck', isBroken && !(seq && seq.kind === 'strike' && seq.phase === 'hit' && seq.pair.statement === st.id && !seq.struck));
    slotKey.textContent = tone.held;
    slotText.textContent = ev ? info(ev).name : '없음';
    slot.classList.toggle(P + 'is-empty', !ev);
    pips.paint(broken.size);
    flameEls.forEach((f, i) => f.classList.toggle(P + 'is-out', i >= calm));
    flames.setAttribute('aria-label', '평정 ' + calm + '/' + CALM_MAX);
    stage.classList.toggle(P + 'is-strain-1', calm === CALM_MAX - 1);
    stage.classList.toggle(P + 'is-strain-2', calm > 0 && calm <= CALM_MAX - 2);
    fitQuote();
  }
  function paintPad() {
    cards.forEach((c, id) => {
      c.card.classList.toggle(P + 'is-on', id === ev);
      c.card.classList.toggle(P + 'is-spent', spent.has(id));
      c.card.setAttribute('aria-pressed', id === ev ? 'true' : 'false');
    });
    const admit = admitting();
    commitBtn.textContent = admit || finishing ? W.admit : W.give;
    commitBtn.classList.toggle(P + 'is-admit', admit);
    commitBtn.classList.toggle(P + 'is-ready', !admit && !!sel && !!ev && !broken.has(sel));
    const open = statements.filter((s) => !broken.has(s.id)).length;
    nextBtn.classList.toggle(P + 'is-dim', open <= 1);
    pad.classList.toggle(P + 'is-admit', admit);
  }
  function paintAll() { paintStage(); paintPad(); }

  // 남은 증언을 원형으로 돌아가며 듣는다.
  function nextStatement() {
    if (locked || !statements.length) return;
    const from = Math.max(0, statements.findIndex((s) => s.id === sel));
    for (let k = 1; k <= statements.length; k += 1) {
      const next = statements[(from + k) % statements.length];
      if (!broken.has(next.id)) {
        if (next.id === sel) { kit.sfx('knock'); return; }
        sel = next.id;
        break;
      }
    }
    paintAll();
    if (!kit.reduced) kit.replay(layerQuote, 'turn');
    kit.sfx('paper');
    kit.hap('light');
  }
  function pickEvidence(id) {
    if (locked || !cards.has(id)) return;
    if (spent.has(id)) { kit.say(tone.spent); kit.sfx('knock'); return; }
    if (admitting()) {
      // 거짓은 다 무너졌다. 남은 참에 무엇을 대 보아도 같다.
      if (truthHolds) { retort('lucas', W.inner, truthLine || tone.holds); return; }
      kit.sfx('knock');
      return;
    }
    ev = ev === id ? null : id;
    paintAll();
    cardList.reveal(cards.get(id).card);
    kit.sfx('tick');
    kit.hap('tick');
  }

  function showLine(kind, who, text) {
    layerLine.classList.toggle(P + 'is-suspect', kind === 'suspect');
    lineWho.textContent = who;
    lineText.textContent = kind === 'suspect' ? '“' + text + '”' : text;
    fitQuote();
    if (!kit.reduced) kit.replay(layerLine, 'turn');
  }
  function enter(phase) {
    if (!seq) return;
    kit.cancel(seq.timer);
    seq.phase = phase;
    seq.at = Date.now();
    if (phase === 'break') {
      stage.classList.remove(P + 'is-hit');
      stage.classList.add(P + 'is-line');
      showLine('lucas', W.inner, seq.pair.breakText);
      seq.timer = kit.later(() => enter('react'), kit.t(readTime(seq.pair.breakText)));
    } else if (phase === 'react') {
      showLine('suspect', suspectName, seq.pair.reaction);
      kit.sfx('creak');
      kit.hap('light');
      seq.timer = kit.later(() => settle(), kit.t(readTime(seq.pair.reaction)));
    }
  }
  function advance() {
    if (!seq) return;
    if (seq.kind === 'retort') { if (Date.now() - seq.at > 260) back(); return; }
    if (seq.kind === 'collapse') {
      if (Date.now() - seq.at < 420) return;
      if (seq.phase === 'break') collapseStep('regroup');
      else restart();
      return;
    }
    if (seq.phase === 'hit') { if (Date.now() - seq.at > 500) enter('break'); return; }
    if (Date.now() - seq.at < 220) return;
    if (seq.phase === 'break') enter('react');
    else settle();
  }
  function clearSeq() {
    if (seq) kit.cancel(seq.timer);
    kit.cancel(strikeTimer);
    strikeTimer = 0;
    seq = null;
    stage.classList.remove(P + 'is-hit', P + 'is-line');
    pad.classList.remove(P + 'is-seq');
  }
  // 한 줄 받아침(상대의 반격 · 참 앞의 독백): 읽을 만큼 띄웠다가 같은 증언으로 돌아온다.
  function retort(kind, who, text) {
    clearSeq();
    locked = true;
    seq = { kind: 'retort', pair: null, phase: 'line', timer: 0, at: Date.now() };
    ev = null;
    paintAll();
    pad.classList.add(P + 'is-seq');
    stage.classList.add(P + 'is-line');
    showLine(kind, who, text);
    seq.timer = kit.later(() => back(), kit.t(readTime(text)));
  }
  function back() {
    clearSeq();
    locked = false;
    paintAll();
  }
  function settle() {
    clearSeq();
    locked = false;
    const from = Math.max(0, statements.findIndex((s) => s.id === sel));
    for (let k = 1; k <= statements.length; k += 1) {
      const next = statements[(from + k) % statements.length];
      if (!broken.has(next.id)) { sel = next.id; break; }
    }
    paintAll();
    if (admitting()) { kit.sfx('seal'); guide(tone.rest + W.admit); if (!kit.reduced) kit.replay(commitBtn, 'glow'); }
  }
  // 등잔불이 다 꺼졌다: 상대가 대치를 끊는다 → 물러났다가 → 이 설전을 처음부터 다시 연다.
  function collapse() {
    clearSeq();
    locked = true;
    ev = null;
    seq = { kind: 'collapse', pair: null, phase: 'break', timer: 0, at: Date.now() };
    paintAll();
    pad.classList.add(P + 'is-seq');
    stage.classList.add(P + 'is-line', P + 'is-collapse');
    pad.classList.add(P + 'is-collapse');
    kit.sfx('thud');
    kit.hap('heavy');
    kit.heart(124);
    showLine('suspect', suspectName, breakoffLine);
    seq.timer = kit.later(() => collapseStep('regroup'), kit.t(readTime(breakoffLine) + 600));
  }
  function collapseStep(phase) {
    if (!seq || seq.kind !== 'collapse') return;
    kit.cancel(seq.timer);
    seq.phase = phase;
    seq.at = Date.now();
    kit.heart(0);
    showLine('lucas', W.inner, W.regroup);
    seq.timer = kit.later(() => restart(), kit.t(readTime(W.regroup)));
  }
  function restart() {
    clearSeq();
    stage.classList.remove(P + 'is-collapse');
    pad.classList.remove(P + 'is-collapse');
    broken.clear();
    spent.clear();
    calm = CALM_MAX;
    sel = statements.length ? statements[0].id : null;
    ev = null;
    wrongIdx = 0;
    denyIdx = 0;
    locked = false;
    paintAll();
    kit.sfx('flame');
    flameEls.forEach((f) => f.classList.remove(P + 'snuff'));   // 꺼지던 움직임의 끝 모습이 남으면 되살린 불이 흐리다
    if (!kit.reduced) kit.replay(flames, 'glow');
  }
  function finale() {
    if (finishing) return;
    kit.heart(0);
    finishing = true;
    locked = true;
    ev = null;
    paintAll();
    stage.classList.add(P + 'is-quiet');
    pad.classList.add(P + 'is-locked');
    kit.later(() => kit.finish(), kit.t(900));   // 정적. 물증이 놓이고, 말이 멈춘다.
  }
  function strike(pair) {
    clearSeq();
    locked = true;
    broken.set(pair.statement, pair);
    spent.add(pair.evidence);
    ev = null;
    seq = { kind: 'strike', pair, phase: 'hit', timer: 0, at: Date.now(), struck: false };
    paintAll();
    // 낙인이 찍히는 동안 아래 카드에는 방금 내민 물증이 선다(앞 반박 · 빈 카드가 남지 않게)
    showLine('lucas', tone.given, info(pair.evidence).name);
    pad.classList.add(P + 'is-seq');
    kit.replay(stage, 'is-hit');
    kit.sfx('sting');
    kit.hap('heavy');
    strikeTimer = kit.later(() => {
      if (!seq) return;
      seq.struck = true;
      layerQuote.classList.add(P + 'is-struck');
      kit.sfx('seal');
    }, kit.t(kit.reduced ? 0 : 170));
    seq.timer = kit.later(() => enter('break'), kit.t(1250));
  }
  function miss(text, who, kind) {
    kit.mistake();
    kit.hap('error');
    calm = Math.max(0, calm - 1);
    kit.sfx('blow');                                  // 평정의 불 하나가 꺼진다
    const out = flameEls[calm];
    if (out && !kit.reduced) kit.replay(out, 'snuff');
    if (calm <= 0) { collapse(); return; }
    kit.heart(CALM_BPM[calm]);
    if (!kit.reduced) kit.replay(box, 'shake');
    retort(kind, who, text);
  }
  function deny(st) {
    if (!pairOf.has(st.id)) {
      // 참 문장. p17 은 차가운 독백만(실수 아님), 나머지는 상대가 받아친다(실수).
      if (truthHolds) { retort('lucas', W.inner, truthLine || tone.holds); return; }
      if (truthLine) miss(truthLine, suspectName, 'suspect');
      else miss(tone.holds, W.inner, 'lucas');
      return;
    }
    if (isStr(st.counter)) { miss(st.counter, suspectName, 'suspect'); return; }
    const pool = wrongLines.length ? wrongLines : tone.pinWrong;
    kit.say(pool[wrongIdx % pool.length]);
    wrongIdx += 1;
    const lines = denials.length ? denials : tone.denials;
    miss(lines[denyIdx % lines.length], suspectName, 'suspect');
    denyIdx += 1;
  }
  function commit() {
    if (locked) return;
    if (admitting()) { kit.sfx('seal'); kit.hap('success'); finale(); return; }
    const st = statementById(sel);
    if (!st) { kit.say(LINES.needStatement); kit.sfx('knock'); return; }
    if (broken.has(sel)) { kit.say(LINES.alreadyBroken); kit.sfx('knock'); return; }
    if (!ev) { kit.say(tone.needEvidence); kit.sfx('knock'); return; }
    const pair = pairOf.get(sel);
    if (pair && pair.evidence === ev) strike(pair);
    else deny(st);
  }

  function layoutPad() {
    const W = pad.clientWidth;
    const H = pad.clientHeight;
    if (W < 40 || H < 40) return;
    pad.style.fontSize = px(clamp(W / 25.5, 12.5, 16));
    pad.classList.toggle(P + 'roomy', H >= 400);
    pad.classList.toggle(P + 'tight', H < 340);
    measureCards();
    cardList.refresh();
  }
  function layoutStage() {
    const W = stage.clientWidth;
    const H = stage.clientHeight;
    if (W < 40 || H < 40) return;
    stage.style.fontSize = px(clamp(Math.min(W / 24, H / 16.5), 12.5, 17));
    fitQuote();
  }
  kit.observe(ctx.pad, layoutPad);
  kit.observe(ctx.stage, layoutStage);
  layoutPad();
  layoutStage();
  paintAll();
  if (tone.guide && !isStr(cfg.guide)) guide(tone.guide + W.give);

  return {
    debugSolve() {
      if (finishing) return;
      kit.fast = true;
      clearSeq();
      stage.classList.remove(P + 'is-collapse');
      pad.classList.remove(P + 'is-collapse');
      pairs.forEach((p) => {
        if (broken.has(p.statement)) return;
        broken.set(p.statement, p);
        spent.add(p.evidence);
      });
      locked = false;
      finale();
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// links — 배후 연결 보드
// ─────────────────────────────────────────────────────────────────────────────

function mountLinks(ctx, kit, stage, pad) {
  const cfg = ctx.config;
  const ents = asArray(cfg.entities).filter(isObj);
  const links = asArray(cfg.links).filter(isObj);
  const evidence = asArray(cfg.evidence).filter(isStr);
  const wrongLines = asArray(cfg.wrong).filter(isStr);
  const entById = new Map(ents.map((e) => [e.id, e]));
  const done = new Set();     // 걸린 실(links 인덱스)
  const geo = new Map();      // 인물 id → { x, y } (px)
  let radius = 20;
  let picks = [];
  let ev = null;
  let locked = false;
  let finishing = false;
  let wrongIdx = 0;

  // ── stage: 어두운 한지 판 위의 인물과 주홍 실 ──
  stage.classList.add(P + 'l-stage');
  const board = h('div', 'l-board');
  const ghost = svgNode('svg', 'l-ghost');
  const ghostLine = svgNode('line', 'l-ghost-line');
  ghost.appendChild(ghostLine);
  board.appendChild(ghost);
  const threads = links.map((l) => {
    const svg = svgNode('svg', 'l-thread');
    const path = svgNode('path', 'l-thread-path');
    const knotA = svgNode('circle', 'l-knot');
    const knotB = svgNode('circle', 'l-knot');
    svg.append(path, knotA, knotB);
    board.appendChild(svg);
    return { svg, path, knotA, knotB, start: { x: 0, y: 0 }, end: { x: 0, y: 0 } };
  });
  const nodes = new Map();
  ents.forEach((e) => {
    const node = h('div', 'l-node');
    const face = h('div', 'l-face');
    fillArt(ctx, face, e.asset, e.label, { plain: true, label: false });
    node.append(face, h('div', 'l-name', e.label));
    board.appendChild(node);
    nodes.set(e.id, node);
  });
  const tags = links.map((l) => {
    const tag = h('div', 'l-tag', l.label);
    board.appendChild(tag);
    return tag;
  });
  const pips = buildPips(links.length);
  pips.box.classList.add(P + 'l-pips');
  stage.append(board, pips.box);

  // ── pad: 인물 칩 · 물증 쟁반 · 실을 건다 ──
  pad.classList.add(P + 'l-pad');
  const entBox = h('div', 'l-ents');
  const colCount = ents.length <= 4 ? 2 : (ents.length <= 6 ? 3 : 4);
  entBox.style.gridTemplateColumns = 'repeat(' + colCount + ', minmax(0, 1fr))';
  // 판의 배치를 닮도록: 위에서 아래로 줄을 나누고, 줄 안에서는 왼쪽에서 오른쪽으로.
  const byY = ents.slice().sort((a, b) => (a.y - b.y) || (a.x - b.x));
  const ordered = [];
  for (let i = 0; i < byY.length; i += colCount) {
    byY.slice(i, i + colCount).sort((a, b) => a.x - b.x).forEach((e) => ordered.push(e));
  }
  const entBtns = new Map();
  ordered.forEach((e) => {
    const b = btn('l-ent');
    const face = h('span', 'l-ent-face');
    fillArt(ctx, face, e.asset, e.label, { plain: true, label: false });
    const order = h('span', 'l-ent-order');
    b.append(face, h('span', 'l-ent-name', e.label), order);
    kit.tap(b, () => pickEntity(e.id));
    entBox.appendChild(b);
    entBtns.set(e.id, { b, order });
  });
  const tray = buildTray(kit, ctx, evidence, (id) => pickEvidence(id));
  const bar = buildBar(kit, '실을 건다', () => commit());
  pad.append(entBox, tray.view, bar.bar);

  const labelOf = (id) => { const e = entById.get(id); return e ? e.label : String(id); };
  const samePair = (l, a, b) => (l.a === a && l.b === b) || (l.a === b && l.b === a);
  function spentSet() {
    const out = new Set();
    evidence.forEach((id) => {
      const uses = links.map((l, i) => (l.evidence === id ? i : -1)).filter((i) => i !== -1);
      if (uses.length && uses.every((i) => done.has(i))) out.add(id);
    });
    return out;
  }

  function paintGhost() {
    const a = geo.get(picks[0]);
    const b = geo.get(picks[1]);
    const show2 = picks.length === 2 && !!a && !!b && !links.some((l, i) => done.has(i) && samePair(l, picks[0], picks[1]));
    ghost.classList.toggle(P + 'is-on', show2);
    if (show2) {
      ghostLine.setAttribute('x1', a.x); ghostLine.setAttribute('y1', a.y);
      ghostLine.setAttribute('x2', b.x); ghostLine.setAttribute('y2', b.y);
    }
  }
  function paint() {
    nodes.forEach((node, id) => {
      node.classList.toggle(P + 'is-pick', picks.indexOf(id) !== -1);
    });
    entBtns.forEach((item, id) => {
      const k = picks.indexOf(id);
      item.b.classList.toggle(P + 'is-on', k !== -1);
      item.b.setAttribute('aria-pressed', k !== -1 ? 'true' : 'false');
      item.order.textContent = k === -1 ? '' : NUM[k];
    });
    tray.paint(ev, spentSet());
    paintGhost();
    pips.paint(done.size);
    if (picks.length === 2) bar.head.textContent = labelOf(picks[0]) + ' ─ ' + labelOf(picks[1]);
    else if (picks.length === 1) bar.head.textContent = labelOf(picks[0]) + ' ─ 누구';
    else bar.head.textContent = '두 사람을 고른다';
    if (ev) {
      const info = tray.info(ev);
      bar.body.textContent = info.name + (info.short ? ' · ' + info.short : '');
    } else {
      bar.body.textContent = '둘을 잇는 물증을 하나 집는다.';
    }
    bar.strip.classList.toggle(P + 'is-empty', !ev && picks.length === 0);
    bar.commit.classList.toggle(P + 'is-ready', picks.length === 2 && !!ev);
  }

  function pickEntity(id) {
    if (locked) return;
    const k = picks.indexOf(id);
    if (k !== -1) picks.splice(k, 1);
    else { if (picks.length === 2) picks.shift(); picks.push(id); }
    paint();
    kit.sfx('tick');
    kit.hap('tick');
  }
  function pickEvidence(id) {
    if (locked) return;
    ev = ev === id ? null : id;
    paint();
    tray.reveal(id);
    kit.sfx('paper');
    kit.hap('light');
  }

  function tie(i, fromId, quiet) {
    const l = links[i];
    const th = threads[i];
    done.add(i);
    const origin = fromId === l.b ? th.end : th.start;
    th.svg.style.transformOrigin = px(origin.x) + ' ' + px(origin.y);
    th.svg.classList.add(P + 'is-on');
    tags[i].classList.add(P + 'is-on');
    if (quiet || kit.reduced) { th.svg.classList.add(P + 'is-still'); tags[i].classList.add(P + 'is-still'); }
  }
  function finale() {
    if (finishing) return;
    finishing = true;
    locked = true;
    picks = [];
    ev = null;
    paint();
    pad.classList.add(P + 'is-locked');
    kit.later(() => {
      stage.classList.add(P + 'is-web');
      kit.sfx('chime');
      kit.hap('success');
    }, kit.t(520));
    kit.later(() => kit.finish(), kit.t(520 + 1150));
  }
  function commit() {
    if (locked) return;
    if (picks.length < 2) { kit.say(LINES.needTwo); kit.sfx('knock'); return; }
    const a = picks[0];
    const b = picks[1];
    if (links.some((l, i) => done.has(i) && samePair(l, a, b))) { kit.say(LINES.alreadyTied); kit.sfx('knock'); return; }
    if (!ev) { kit.say(LINES.needThreadEvidence); kit.sfx('knock'); return; }
    const i = links.findIndex((l, k) => !done.has(k) && samePair(l, a, b) && l.evidence === ev);
    if (i === -1) {
      kit.mistake();
      const pool = wrongLines.length ? wrongLines : LINES.tieWrong;
      kit.say(pool[wrongIdx % pool.length]);
      wrongIdx += 1;
      kit.sfx('thud');
      kit.hap('error');
      if (!kit.reduced) kit.replay(ghost, 'shake');
      return;
    }
    tie(i, a, false);
    picks = [];
    ev = null;
    paint();
    kit.sfx('scratch');
    kit.hap('medium');
    kit.later(() => { kit.sfx('seal'); kit.hap('tick'); }, kit.t(360));
    kit.say(links[i].text);
    if (done.size >= links.length) finale();
  }

  // 꼬리표 자리를 고른다: 실 위의 몇 지점 가운데 인물과 다른 꼬리표를 가장 덜 가리는 곳.
  function placeTags(fs) {
    const placed = [];
    const tagH = fs * 1.3;
    links.forEach((l, i) => {
      const th = threads[i];
      const tw = Math.max(fs * 1.6, String(l.label || '').length * fs * 0.78 + fs * 0.7);
      let best = null;
      [0.5, 0.4, 0.6, 0.32, 0.68, 0.25, 0.75].forEach((t, order) => {
        const u = 1 - t;
        const x = u * u * th.start.x + 2 * u * t * th.ctrl.x + t * t * th.end.x;
        const y = u * u * th.start.y + 2 * u * t * th.ctrl.y + t * t * th.end.y;
        let gap = Infinity;
        geo.forEach((p) => {
          const dx = Math.max(Math.abs(p.x - x) - tw / 2, 0);
          const dy = Math.max(Math.abs(p.y + radius * 0.3 - y) - tagH / 2, 0);
          gap = Math.min(gap, Math.hypot(dx, dy) - radius * 1.25);
        });
        placed.forEach((q) => {
          const dx = Math.abs(q.x - x) - (q.w + tw) / 2;
          const dy = Math.abs(q.y - y) - tagH;
          gap = Math.min(gap, Math.max(dx, dy));
        });
        const score = Math.min(gap, 6) - order * 0.4;
        if (!best || score > best.score) best = { x, y, w: tw, score };
      });
      placed.push(best);
      tags[i].style.left = px(best.x);
      tags[i].style.top = px(best.y);
    });
  }
  function layoutStage() {
    const W = stage.clientWidth;
    const H = stage.clientHeight;
    if (W < 40 || H < 40) return;
    const fs = clamp(Math.min(W / 26, H / 17), 11.5, 15);
    stage.style.fontSize = px(fs);
    const bw = board.clientWidth;
    const bh = board.clientHeight;
    radius = clamp(Math.min(bw, bh) * 0.092, 15, 27);
    const nameH = fs * 1.25;
    const x0 = radius + 8;
    const x1 = bw - radius - 8;
    const y0 = radius + 5;
    const y1 = bh - radius - nameH - 2;
    ents.forEach((e) => {
      const x = clamp(x0 + ((e.x - 0.08) / 0.84) * (x1 - x0), x0, x1);
      const y = clamp(y0 + ((e.y - 0.08) / 0.84) * (y1 - y0), y0, y1);
      geo.set(e.id, { x, y });
      const node = nodes.get(e.id);
      node.style.left = px(x);
      node.style.top = px(y);
      node.style.setProperty('--pzd-d', px(radius * 2));
    });
    const box = '0 0 ' + bw + ' ' + bh;
    ghost.setAttribute('viewBox', box);
    links.forEach((l, i) => {
      const a = geo.get(l.a);
      const b = geo.get(l.b);
      const th = threads[i];
      th.svg.setAttribute('viewBox', box);
      if (!a || !b) return;
      const dist = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const ux = (b.x - a.x) / dist;
      const uy = (b.y - a.y) / dist;
      th.start = { x: a.x + ux * radius, y: a.y + uy * radius };
      th.end = { x: b.x - ux * radius, y: b.y - uy * radius };
      const sag = clamp(dist * 0.1, 4, 20) * (0.45 + 0.55 * Math.abs(ux));
      th.ctrl = { x: (th.start.x + th.end.x) / 2, y: (th.start.y + th.end.y) / 2 + sag };
      th.path.setAttribute('d', 'M' + th.start.x.toFixed(1) + ' ' + th.start.y.toFixed(1) +
        ' Q' + th.ctrl.x.toFixed(1) + ' ' + th.ctrl.y.toFixed(1) + ' ' + th.end.x.toFixed(1) + ' ' + th.end.y.toFixed(1));
      th.knotA.setAttribute('cx', th.start.x.toFixed(1)); th.knotA.setAttribute('cy', th.start.y.toFixed(1)); th.knotA.setAttribute('r', '2.4');
      th.knotB.setAttribute('cx', th.end.x.toFixed(1)); th.knotB.setAttribute('cy', th.end.y.toFixed(1)); th.knotB.setAttribute('r', '2.4');
      if (done.has(i)) th.svg.style.transformOrigin = px(th.start.x) + ' ' + px(th.start.y);
    });
    placeTags(fs);
    paintGhost();
  }
  function layoutPad() {
    const W = pad.clientWidth;
    const H = pad.clientHeight;
    if (W < 40 || H < 40) return;
    pad.style.fontSize = px(clamp(W / 25.5, 12.5, 16));
    pad.classList.toggle(P + 'roomy', H >= 400);
    pad.classList.toggle(P + 'tight', H < 340);
    tray.scroller.refresh();
  }
  kit.observe(ctx.pad, layoutPad);
  kit.observe(ctx.stage, layoutStage);
  layoutPad();
  layoutStage();
  paint();

  return {
    debugSolve() {
      if (finishing) return;
      kit.fast = true;
      links.forEach((l, i) => { if (!done.has(i)) tie(i, l.a, true); });
      finale();
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// mount
// ─────────────────────────────────────────────────────────────────────────────

export function mount(ctx) {
  const config = isObj(ctx.config) ? ctx.config : {};
  const kit = makeKit(ctx);
  const stage = h('div', 'stage');
  const pad = h('div', 'pad');
  if (kit.reduced) { stage.classList.add(P + 'rm'); pad.classList.add(P + 'rm'); }
  ctx.stage.appendChild(stage);
  ctx.pad.appendChild(pad);

  let impl;
  if (config.mode === 'grid') impl = mountGrid(ctx, kit, stage, pad);
  else if (config.mode === 'contradiction') impl = mountContradiction(ctx, kit, stage, pad);
  else if (config.mode === 'links') impl = mountLinks(ctx, kit, stage, pad);
  else impl = { debugSolve() { kit.finish(); } };   // validateConfig가 걸러 내는 설정. 화면은 비워 둔다.

  let destroyed = false;
  return {
    destroy() {
      if (destroyed) return;
      destroyed = true;
      kit.destroy();
      if (stage.parentNode) stage.parentNode.removeChild(stage);
      if (pad.parentNode) pad.parentNode.removeChild(pad);
    },
    debugSolve() {
      if (destroyed || kit.done) return;
      impl.debugSolve();
    },
  };
}
