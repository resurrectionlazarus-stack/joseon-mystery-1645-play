// 한글 뜻 마디 줄바꿈 — 계약 docs/CONTRACT.md §2 '읽기'.
// 브라우저의 keep-all 은 띄어쓰기마다 아무 데서나 끊는다('턱이 딱딱 / 맞부딪쳤다', '그 / 병을'). 여기서는 문단마다
// 끊을 수 있는 자리를 모두 재고, 문장 끝 > 쉼표 · 줄표 > 이음 어미 > 어절 사이 순으로 끊되, 꼭 붙어야 할 말
// (두 채 · 안 보였다 · 할 수 있다 · 딱딱 맞부딪쳤다 · 붉지 않았다)은 떼지 않고, 줄 길이가 고른 조합을 고른다
// (최소 비용 줄 나누기). 고른 자리에 <br class="j-lb"> 를 넣는다. 글자는 미리 다 놓여 있으므로 타자 중에 줄이 튀지 않는다.

const SYL = /^[가-힣]+$/;
const LEAD = /^[“"‘'(「『[]+/;
const TRAIL = /[”"’')」』\].,?!…:;—–\-·]+$/;
const core = (w) => w.replace(LEAD, '').replace(TRAIL, '');
const jong = (syl) => { const c = syl.charCodeAt(0) - 0xAC00; return c >= 0 && c < 11172 ? c % 28 : -1; };

// 숫자 · 수 관형사 + 단위 명사
const NUM = /^([0-9]+|하나|둘|셋|넷|다섯|여섯|일곱|여덟|아홉|열|스물|서른|마흔|쉰|백|천|만|한|두|세|네|몇|여러|반|첫|열두|열세|스무)$/;
const COUNTER = /^(채|잔|알|그릇|개|번|명|사람|병|칸|장|바퀴|마디|모금|숟가락|방울|걸음|각|초|날|밤|해|달|첩|냥|근|돈|푼|자|치|리|줄기|가지|군데|시진|대|켤레|쌍|벌|권|통|점|줄|겹|때|살)/;
// 앞말에 매인 말(의존 명사)
const BOUND = /^(수|것|줄|듯|뿐|척|체|채|리|만큼|대로|터|때문|바|김|참|지경|모양|법|턱|탓|양|무렵|동안|순간)(?:[가-힣]{0,3})$/;
// 짧은 의존 명사(버리는 걸 · 마신 적이 · 떠난 지) — '지금 · 적었다 · 걸었다' 같은 다른 낱말과 헷갈리지 않게 조사 하나까지만
const BOUND_SHORT = /^(거|걸|건|게|데|적|지)(이|가|은|는|을|를|도|만|다|야|요|에|로|이다|였다|이오|요\.)?$/;
// 수 관형사 — 다음 낱말 무엇에나 붙는다(일곱 구멍 · 다섯 사람)
const NUM_DET = /^([0-9]+|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열|열한|열두|열세|열네|스무|스물|서른|마흔|몇|여러|반|첫|백|천)$/;
// 보조 용언 — 앞말이 -고/-지/-어/-게 따위로 끝날 때
const AUX = /^(있|없|않|못하|못했|못한|못할|버리|버렸|버린|버릴|두었|두고|둔|주었|주시|주십|주오|준|드리|드렸|드린|보았|보고|본다|봤|싶|말았|말고|놓았|놓고|놓은|내었|냈|하였|했|한다|하오|하게|하시|되었|됐|된다|지고|졌|계시|계셨)/;
const AUX_PREV = /(고|지|어|아|여|게|워|와|해|서|러|려|도록|겨|져|쳐|켜|혀|봐|줘|둬|놔)$/;
// 다음 말을 꾸미는 부사(이것 뒤에서 끊으면 꾸밈이 앞 줄에 홀로 남는다)
const ADVERB = new Set(['다시', '이미', '아직', '곧장', '먼저', '모두', '오래', '똑바로', '가만', '아주', '너무', '가장', '제일', '바로',
  '함께', '같이', '많이', '깊이', '몰래', '어서', '도로', '벌써', '겨우', '제대로', '그대로', '이렇게', '그렇게', '저렇게', '어떻게',
  '어찌', '차마', '감히', '비로소', '마침내', '드디어', '결코', '전혀', '부디', '혹시', '아마', '반드시', '도무지', '슬며시', '살며시',
  '천천히', '조용히', '가만히', '똑똑히', '분명히', '단단히', '한참', '잠깐', '잠시', '금방', '방금', '오직', '단지', '그저', '정말',
  '참으로', '몹시', '매우', '조금', '조금씩', '하나씩', '한꺼번에', '도저히', '얼른', '냉큼', '흠뻑', '푹', '꽉', '툭', '탁', '훨씬']);
// 다음 명사를 꾸미는 관형형(-던/-ㄹ) — 은/는/을/를 은 조사이기도 해서 넣지 않는다
const ADNOM = /^[가-힣]+(던|할|될|갈|올|볼|칠|쓸|들일|드릴|넣을|마실|먹을|버릴|숨길|감출|볼|알|살|잘|팔)$/;
// 이음 어미 — 절이 끝나는 자리(끊어도 좋은 자리)
const CONNECT = /(고|며|면서|어서|아서|여서|해서|워서|와서|져서|쳐서|면|니|니까|지만|는데|은데|인데|던데|데|다가|도록|려고|러|자|더니|자마자|거든|으나|느라|듯이|듯)$/;
// 인용 + 말하다(찾으라 하셨다, 온다 했다)
const QUOTE_V = /^(하|했|하셨|하시|하오|한다|하더|합니|해|하였|일렀|이르)/;
const QUOTE_P = /(라|다|자|냐|래|란|라고|다고|자고|냐고)$/;
const SENT_END = /[.?!…][”"’」』)]*$/;
// 관형사(그 병 · 어떤 소리 · 모든 문) · 호칭(침의 영감 · 노가사 나리 · 김 내관)
const DET = new Set(['이', '그', '저', '이런', '그런', '저런', '이러한', '그러한', '어느', '무슨', '어떤', '온', '모든', '온갖', '새', '헌', '옛',
  '딴', '웬', '각', '매', '여러', '갖은', '아무', '다른', '이딴', '그딴']);
const TITLE = /^(내관|영감|나리|나으리|마마|마님|상궁|대감|저하|전하|부인|아씨|도령|서방|선생|수사|의원|어른|대군|빈궁|나인)/;
// 조사 · 어미로 끝나 홀로 서는 어절(이 뒤에서 끊는 것은 자연스럽다)
const FREE = ['에서는', '에게서', '으로는', '에서', '에게', '께서', '한테', '으로', '까지', '부터', '마다', '처럼', '보다', '조차', '마저', '밖에', '이나',
  '지만', '는데', '은데', '다가', '려고', '도록', '듯이', '면서', '어도', '아도', '라도', '거나', '든지', '니까', '므로', '어서', '아서', '여서', '해서',
  '라서', '더니', '거든', '자마자', '로', '를', '에', '께', '도', '만', '와', '과', '고', '며', '면', '서', '니', '데', '자', '러', '나', '요', '가', '이'];
const endsFree = (c) => FREE.some((s) => c.length > s.length && c.endsWith(s));
// 맨 명사(조사 · 어미 없이 끝난 어절: 약방 장부 · 남색 도포) — 다음 명사와 한 덩이다
const isBare = (c) => /[가-힣]$/.test(c) && !endsFree(c) && !/[은는을의다소오요지네까]$/.test(c);
// -아/-어 꼴(깨어 · 남아 · 보여 · 들떠): 받침 없이 ㅏ ㅓ ㅕ ㅘ ㅝ ㅐ 로 끝난다
const jung = (s) => { const c = s.charCodeAt(0) - 0xAC00; return c >= 0 && c < 11172 ? Math.floor((c % 588) / 28) : -1; };
const isAeo = (c) => { const l = c.charAt(c.length - 1); return c.length >= 2 && jong(l) === 0 && [0, 1, 4, 6, 9, 14].indexOf(jung(l)) >= 0 && !/[가와나마바자라다야까하사아처]/.test(l); };
// 자리를 가리키는 매인 명사 — 앞 명사에 붙는다
const POS = /^(위|아래|밑|앞|뒤|옆|곁|안|속|너머|사이|가운데|끝|쪽|틈)(?:[가-힣]{0,2})$/;
// 부사어 · 주어를 맺는 조사 — 구가 끝나는 자리(어절 사이보다 조금 낫다). 은/는 · 을/를 은 관형형과 겹쳐 넣지 않는다
const PHRASE = /(으로|로서|로써|에서|에게|에게서|께서|까지|부터|처럼|보다|마저|조차|에는|에도|에서는|으로는|께서는|에게는|이|가|께)$/;

// 어절 k 뒤에서 끊는 값(작을수록 좋다). w 는 어절 문자열, next 는 다음 어절.
export function breakPenalty(w, next) {
  const c = core(w);
  const n = next ? core(next) : '';
  let p;
  if (/[.?!][”"’」』)]*$/.test(w) || /[.?!]…$/.test(w)) p = 0;
  else if (/…[”"’」』)]*$/.test(w)) p = 4;
  else if (/[,，、:;][”"’」』)]*$/.test(w) || /[—–]$/.test(w)) p = 10;
  else if (c.length >= 2 && CONNECT.test(c)) p = 24;
  else if (c.length >= 2 && PHRASE.test(c)) p = 32;
  else p = 40;
  const tail = /[.?!…,，、:;—–][”"’」』)]*$/.test(w);   // 어절이 문장 부호로 끝나면 붙임 규칙은 쓰지 않는다
  if (!tail && c) {
    const last = c.charAt(c.length - 1);
    if (c.length === 1 && SYL.test(c)) p += 150;                                  // 두 채, 안 보였다, 그 병을, 김 내관
    else if (DET.has(c)) p += 150;                                                 // 어떤 소리, 모든 문
    else if (SYL.test(c) && ((c.length === 2 && c[0] === c[1]) || (c.length === 4 && c.slice(0, 2) === c.slice(2)))) p += 120; // 딱딱 맞부딪쳤다
    else if (ADVERB.has(c)) p += 45;
    else if (/히$/.test(c)) p += 35;                                               // 천천히 · 고요히
    else if (ADNOM.test(c)) p += 60;
    else if (!endsFree(c) && (jong(last) === 4 || jong(last) === 8 || last === '던') && !/[은는을를]$/.test(c)) p += 30; // 풀려난 / 저하
    else if (isBare(c)) p += 20;                                                   // 약방 / 장부
    if (n && TITLE.test(n) && (isBare(c) || /의$/.test(c))) p += 150;              // 침의 영감, 노가사 나리
    if (n && isAeo(c) && /^(있|계시|계셨|보|봤|본|볼|봐|주|줬|준|드리|드렸|드린|버리|버렸|버린|두|뒀|둔|놓|놨|내|냈|낸|오|왔|온|가|갔|간|대|댔)/.test(n)) p += 120; // 남아 있었다, 보여 주었다
    if (n && /야$/.test(c) && /^(하|했|한|할|된|됐|겠)/.test(n)) p += 120;           // 드려야 하오
    if (n && /게$/.test(c) && /^(되|됐|된|될|하|했|한|할|만들)/.test(n)) p += 100;   // 보이게 했다
    if (NUM.test(c) && COUNTER.test(n)) p += 150;
    else if (n && NUM_DET.test(c)) p += 150;
    if (n && (BOUND.test(n) || (BOUND_SHORT.test(n) && !/를$/.test(c))) && SYL.test(c)) { const j = jong(c[c.length - 1]); if (j === 8 || j === 4 || /[던할될]$/.test(c)) p += 150; }
    if (n && AUX.test(n) && AUX_PREV.test(c)) p += 120;                            // 붉지 않았다, 기다리고 있었다
    if (n && QUOTE_V.test(n) && QUOTE_P.test(c)) p += 100;                         // 찾으라 하셨습니다
    if (/의$/.test(c) && c.length >= 2) p += 45;                                   // 그의 / 눈이
    if (n && POS.test(n)) p += 60;                                                 // 내 무릎 / 위에, 프리즘 / 사이에
  }
  if (next && /^[—–]/.test(next)) p += 60;                                         // 줄표로 시작하는 줄
  if (next && /^[“"‘「『]/.test(next)) p -= 6;                                      // 인용 앞은 끊기 좋다
  return Math.max(0, p);
}

// 순수 계산: 어절마다 { w(문자열), x0, x1 }(한 줄로 늘어놓았을 때의 왼 · 오른쪽 끝) → 끊을 어절 번호(그 뒤에서 끊는다).
// opts.balanced: 마지막 줄에도 남는 폭 값을 매겨 줄 길이를 고르게(가운데 정렬된 시네마틱 한 줄).
export function planBreaks(words, width, opts) {
  const n = words.length;
  if (n < 2 || !(width > 0)) return [];
  const balanced = !!(opts && opts.balanced);
  // 괄호 안('나라(지금의 / 독일)의' · '해시(밤 / 9시~11시)')에서는 끊지 않는다 — 어절 k 뒤에 괄호가 열린 채면 큰 값
  let depth = 0;
  const inParen = words.map((wd) => {
    for (const ch of wd.w) { if (ch === '(' || ch === '（') depth++; else if ((ch === ')' || ch === '）') && depth > 0) depth--; }
    return depth > 0;
  });
  // 풀이 낱말 안의 띄어쓰기([[장미 이슬]])에서는 끊지 않는다 — 밑줄 낱말 하나가 두 줄로 갈라지지 않게
  const pen = words.map((wd, k) => (k < n - 1 ? breakPenalty(wd.w, words[k + 1].w) + (wd.noBreak ? 400 : 0) + (inParen[k] ? 300 : 0) : 0));
  // 문장의 처음 · 끝 어절 번호 — 문장 머리나 꼬리의 짧은 토막을 다른 줄에 홀로 두지 않는다
  const sStart = new Array(n);
  const sEnd = new Array(n);
  for (let k = 0; k < n; k++) sStart[k] = k > 0 && !SENT_END.test(words[k - 1].w) ? sStart[k - 1] : k;
  for (let k = n - 1; k >= 0; k--) sEnd[k] = k < n - 1 && !SENT_END.test(words[k].w) ? sEnd[k + 1] : k;
  const FRAG = width * 0.38;
  const best = new Array(n + 1).fill(Infinity);
  const from = new Array(n + 1).fill(-1);
  best[0] = 0;
  const LINE = 5;
  for (let b = 1; b <= n; b++) {
    for (let a = b - 1; a >= 0; a--) {
      const w = words[b - 1].x1 - words[a].x0;
      if (w > width + 0.5 && b - 1 > a) break;          // 두 어절 이상이 넘치면 더 긴 줄은 볼 것도 없다
      let cost = LINE;
      if (w > width + 0.5) cost += 1000;                  // 한 어절이 줄보다 길다 — 브라우저가 쪼갠다
      if (b < n) {
        const r = Math.max(0, (width - w) / width);
        // 문장이 끝나는 줄은 짧아도 괜찮다(한국어 산문은 한 줄에 한 문장이 잘 읽힌다)
        cost += (SENT_END.test(words[b - 1].w) ? 30 : 50) * r * r + pen[b - 1];
        const k = b - 1;
        if (!SENT_END.test(words[k].w)) {
          if (sStart[k] > a && words[k].x1 - words[sStart[k]].x0 < FRAG) cost += 35;   // 다녀갔소. 저하의 / 병세를…
          if (words[sEnd[k]].x1 - words[k + 1].x0 < FRAG) cost += 35;                // …깎을 / 손이 없다.
          if (w < width * 0.36) cost += 40;                                            // 문장 도중의 짧은 줄(들창 / 밖으로…)
        }
      } else if (balanced && a > 0) {
        const r = Math.max(0, (width - w) / width);
        cost += 50 * r * r;
      } else if (a > 0 && w < width * 0.22 && pen[a - 1] > 4) {
        cost += 30;                                       // 마지막 줄에 짧은 말이 홀로(문장이 통째로 내려온 것은 괜찮다)
      }
      if (best[a] + cost < best[b]) { best[b] = best[a] + cost; from[b] = a; }
    }
  }
  if (!isFinite(best[n])) return [];
  const cuts = [];
  for (let b = n; b > 0; b = from[b]) { const a = from[b]; if (a > 0) cuts.push(a - 1); if (a < 0) return []; }
  return cuts.reverse();
}

export function unbreakLines(root) {
  if (!root || !root.querySelectorAll) return;
  const brs = root.querySelectorAll('br.j-lb');
  if (!brs.length) return;
  brs.forEach((b) => b.parentNode && b.parentNode.removeChild(b));
  try { root.normalize(); } catch (e) { /* 무시 */ }
}

// root 안의 글을 문단마다 뜻 마디로 나눈다. 돌려주는 값은 넣은 줄바꿈 수. opts.balanced 는 planBreaks 와 같다.
export function breakLines(root, opts) {
  try {
    if (!root || typeof document === 'undefined' || !root.firstChild) return 0;
    unbreakLines(root);
    const cs = getComputedStyle(root);
    const width = root.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0) - 1;
    if (!(width > 40)) return 0;
    const fs = parseFloat(cs.fontSize) || 16;
    // 글자마다 자리를 두 번 잰다 — 브라우저가 지금 놓은 자리(이미 한 줄에 드는 문단은 건드리지 않으려고),
    // 그리고 한 줄로 늘어놓은 자리(낱말 폭). 줄바꿈 \n · 블록은 그대로 새 줄이 된다.
    const range = document.createRange();
    const each = (fn) => {
      const walk = document.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
      let node;
      let k = 0;
      while ((node = walk.nextNode())) {
        const s = node.nodeValue || '';
        for (let i = 0; i < s.length; i++) {
          range.setStart(node, i);
          range.setEnd(node, i + 1);
          fn(node, i, s[i], range.getBoundingClientRect(), k++);
        }
      }
    };
    const tops = [];
    each((node, i, ch, r) => { tops.push(r.width > 0 ? r.top : null); });
    const keep = root.style.whiteSpace;
    root.style.whiteSpace = 'nowrap';
    const chars = [];
    each((node, i, ch, r, k) => { chars.push({ node, i, ch, l: r.left, r: r.right, t: r.top, w: r.width, t0: tops[k] }); });
    root.style.whiteSpace = keep;
    if (range.detach) range.detach();
    // 문단: 한 줄로 늘였는데도 윗자리가 바뀌면 새 문단(\n 또는 블록)
    const paras = [];
    let cur = null;
    let lastT = null;
    chars.forEach((c) => {
      if (!(c.w > 0) && c.ch !== ' ') return;
      if (lastT === null || (c.w > 0 && Math.abs(c.t - lastT) > fs * 0.5)) { cur = []; paras.push(cur); }
      if (c.w > 0) lastT = c.t;
      cur.push(c);
    });
    const cuts = [];
    paras.forEach((p) => {
      const words = [];
      let wd = null;
      p.forEach((c) => {
        if (c.ch === ' ' || c.ch === '　') {
          if (wd) {
            wd.gap = c;
            const host = c.node.parentNode;
            wd.noBreak = !!(host && host.closest && host.closest('.j-gloss'));
            words.push(wd);
            wd = null;
          }
          return;
        }
        if (!wd) wd = { w: '', x0: c.l, x1: c.r, gap: null };
        wd.w += c.ch;
        wd.x1 = Math.max(wd.x1, c.r);
      });
      if (wd) words.push(wd);
      // 브라우저가 이미 한 줄에 놓은 문단은 그대로(내용 폭에 맞춰 줄어든 상자 — 말풍선 · 선택지 — 에서 반올림 1px 로 끊지 않게)
      let lo = Infinity;
      let hi = -Infinity;
      p.forEach((c) => { if (c.t0 !== null && c.t0 !== undefined) { lo = Math.min(lo, c.t0); hi = Math.max(hi, c.t0); } });
      if (hi - lo < fs * 0.5) return;
      planBreaks(words, width, opts).forEach((k) => { if (words[k].gap) cuts.push(words[k].gap); });
    });
    // 뒤에서부터 넣어야 앞 글자의 자리(텍스트 노드 · 오프셋)가 그대로다
    for (let k = cuts.length - 1; k >= 0; k--) {
      const g = cuts[k];
      const br = document.createElement('br');
      br.className = 'j-lb';
      const host = g.node.parentNode;
      if (!host) continue;
      if (g.node.nodeValue.length === 1 && host !== root && host.classList && host.classList.contains('j-ch')) {
        host.parentNode.insertBefore(br, host.nextSibling);
      } else {
        const rest = g.node.splitText(g.i + 1);
        host.insertBefore(br, rest);
      }
    }
    return cuts.length;
  } catch (e) {
    try { unbreakLines(root); } catch (e2) { /* 무시 */ }
    return 0;
  }
}

// 글이 스스로 바뀌는 곳(퍼즐 무대 · 조작부 · 풀린 뒤의 독백): roots 안의 글 덩이를 뜻 마디로 나누고, 글이 바뀌거나
// 화면이 돌면 그 덩이만 다시 나눈다. 글 덩이 = 한글 글자를 품은 가장 가까운 블록 상자(인라인 · SVG 는 건너뛴다).
// 한 줄에 드는 덩이는 재지 않는다. 가운데 정렬된 덩이는 줄 길이를 고르게(balanced). 돌려주는 값: 그만 지켜보는 함수.
const HANGUL = /[가-힣]/;
export function autoBreak(roots) {
  if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return () => {};
  const list = (roots || []).filter(Boolean);
  if (!list.length) return () => {};
  const inRoots = (e) => list.some((r) => r === e || r.contains(e));
  const blockOf = (n) => {
    for (let e = n && (n.nodeType === 1 ? n : n.parentElement); e && inRoots(e); e = e.parentElement) {
      if (!(e instanceof HTMLElement)) return null; // SVG 글자
      const d = getComputedStyle(e).display;
      if (d !== 'inline' && d !== 'contents') return d === 'none' ? null : e;
    }
    return null;
  };
  const dirty = new Set();
  const collect = (n) => {
    if (!n) return;
    if (n.nodeType === 3) { if (HANGUL.test(n.nodeValue || '')) { const b = blockOf(n); if (b) dirty.add(b); } return; }
    if (n.nodeType !== 1) return;
    const walk = document.createTreeWalker(n, 4);
    let t;
    while ((t = walk.nextNode())) if (HANGUL.test(t.nodeValue || '')) { const b = blockOf(t); if (b) dirty.add(b); }
  };
  let raf = 0;
  let obs = null;
  const run = () => {
    raf = 0;
    const todo = Array.from(dirty);
    dirty.clear();
    todo.forEach((b) => {
      if (!b.isConnected) return;
      const text = b.textContent || '';
      if (!HANGUL.test(text) || !/\S\s+\S/.test(text)) return;
      const cs = getComputedStyle(b);
      const fs = parseFloat(cs.fontSize) || 16;
      // 한 줄에 드는 덩이(우리가 넣은 줄바꿈이 없는)는 재지 않는다 — 끌어 움직이는 동안 숫자 칸이 바뀌어도 가볍게
      if (!b.querySelector('br.j-lb') && b.offsetHeight < fs * 2.1) return;
      breakLines(b, { balanced: cs.textAlign === 'center' });
    });
    if (obs) obs.takeRecords(); // 방금 넣은 <br> 은 다시 보지 않는다
  };
  const kick = () => { if (!raf) raf = requestAnimationFrame(run); };
  obs = new MutationObserver((recs) => {
    recs.forEach((r) => {
      if (r.type === 'characterData') collect(r.target);
      else {
        let mine = true;
        r.addedNodes.forEach((n) => { if (!(n.nodeType === 1 && n.classList && n.classList.contains('j-lb'))) { mine = false; collect(n); } });
        r.removedNodes.forEach((n) => { if (!(n.nodeType === 1 && n.classList && n.classList.contains('j-lb'))) mine = false; });
        if (!mine) collect(r.target);
      }
    });
    if (dirty.size) kick();
  });
  list.forEach((r) => obs.observe(r, { childList: true, subtree: true, characterData: true }));
  const all = () => { list.forEach(collect); kick(); };
  window.addEventListener('resize', all);
  all();
  return () => {
    if (obs) { obs.disconnect(); obs = null; }
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    dirty.clear();
    window.removeEventListener('resize', all);
  };
}
