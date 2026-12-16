// 퍼즐 모듈 여섯이 함께 쓰는 순수 도우미 — 설정 검사(validateConfig) · 정답 판정(checkSolution)의 잣대.
// DOM을 만지지 않는다(Node에서 그대로 돈다). 오류 문장은 모듈마다 다르므로 여기서는 참 · 거짓과 수만 돌려준다.

// ── 꼴 ──
export function isObj(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
export function isString(v) { return typeof v === 'string'; }
// 빈칸뿐인 문자열은 글로 치지 않는다
export function isText(v) { return typeof v === 'string' && v.trim().length > 0; }
export function isNum(v) { return typeof v === 'number' && Number.isFinite(v); }
export function isInt(v) { return typeof v === 'number' && Number.isInteger(v); }
export function isPosInt(v) { return isInt(v) && v > 0; }
export function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
// 필드가 있고 undefined가 아닌가(선택 필드)
export function has(o, k) { return own(o, k) && o[k] !== undefined; }

// ── 범위 ──
export function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
// lo~hi 밖인가. slack: 소수 오차로 봐줄 폭(없으면 0)
export function outside(v, lo, hi, slack) { const e = slack || 0; return v < lo - e || v > hi + e; }
// 0 이상 n 미만의 정수가 아닌가(칸 번호 · 기호 번호)
export function badIndex(v, n) { return !Number.isInteger(v) || v < 0 || v >= n; }

// ── 목록(id) ──
export function uniq(list) { return new Set(list).size === list.length; }
// 겹침 없는 두 목록이 차례와 상관없이 같은 것을 담았는가
export function sameSet(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || !uniq(a) || !uniq(b) || a.length !== b.length) return false;
  const set = new Set(b);
  return a.every((x) => set.has(x));
}

// ── 글 ──
export function chars(s) { return Array.from(String(s)); }
export function charCount(s) { return chars(s).length; }
// 앞뒤 빈칸을 뺀 글자 수(이름표 · 제목)
export function trimCount(s) { return chars(s.trim()).length; }
export function hasSpace(s) { return /\s/.test(s); }
// 빈칸 · 제어 문자 · 폭 없는 문자(U+200B~200D, U+FEFF)
export function hasBlank(s) { return /[\s\u0000-\u001f\u007f\u200b-\u200d\ufeff]/.test(s); }
export function hasBreak(s) { return /[\n\r\t]/.test(s); }
// 풀이 마크업([[용어]])이 들어 있는가 — 퍼즐 안의 글은 탭 풀이를 달지 않는다
export function hasGloss(s) { return /\[\[/.test(s); }
// 풀이 마크업이나 HTML 태그
export function hasMarkup(s) { return hasGloss(s) || /<\/?[A-Za-z]/.test(s); }

// ── 오류 문장에 적을 값 ──
export function show(v) { try { return JSON.stringify(v); } catch (e) { return String(v); } }
// JSON으로 적을 수 없는 값(undefined · 함수)도 글자로 돌려준다
export function showAny(v) { const s = show(v); return s === undefined ? String(v) : s; }
