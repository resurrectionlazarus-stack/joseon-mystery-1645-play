// 엔진 보조 — TEXT 정규화, [[용어]] 풀이 · {{강조}} 복선 마크업 파싱, 풀이 말풍선.
// 데이터 문자열은 언제나 textContent 로만 넣는다(innerHTML 금지).
import { el, clear } from './ui.js';
import { breakLines } from './linebreak.js';

// 박자 하나에 붙일 수 있는 연출 필드(계약 4.1)
export const BEAT_CUES = Object.freeze(['sfx', 'fx', 'haptic', 'bpm', 'scene', 'show']);

// TEXT → [{ s, t, p, …연출 }] (s 가 없으면 루카스의 내레이션)
export function beatsOf(text) {
  if (text === undefined || text === null) return [];
  const list = Array.isArray(text) ? text : [text];
  const out = [];
  for (const b of list) {
    if (typeof b === 'string') {
      if (b.length) out.push({ s: '', t: b, p: '' });
    } else if (b && typeof b === 'object' && typeof b.t === 'string') {
      const o = { s: typeof b.s === 'string' ? b.s : '', t: b.t, p: typeof b.p === 'string' ? b.p : '' };
      // 박자 연출(계약 4.1): 이 박자가 찍히는 순간 실행한다. s 가 없으면 내레이션 박자다.
      for (const k of BEAT_CUES) if (b[k] !== undefined) o[k] = b[k];
      // 박자의 눈(계약 4.1): 이 박자가 처음 찍히는 순간 누가 나를 본다
      if (typeof b.sus === 'number') { o.sus = b.sus; if (typeof b.who === 'string') o.who = b.who; }
      // 대사 뒤 서술(계약 4.1): 같은 탭에서 대사가 다 찍힌 뒤 한 줄 아래에 이어진다
      if (o.s && typeof b.after === 'string' && b.after.length) o.after = b.after;
      out.push(o);
    }
  }
  return out;
}

// '앞 [[표시|키]] 뒤' → [{ k:'', v:'앞 ' }, { k:'키', v:'표시' }, { k:'', v:' 뒤' }]
// '{{신시 첫머리}}' → [{ k:'', v:'신시 첫머리', em:true }] — 나중에 쓰일 단서를 살짝 굵게(풀이 없음)
export function parseMarkup(text) {
  const src = String(text === undefined || text === null ? '' : text);
  const out = [];
  let i = 0;
  while (i < src.length) {
    const g = src.indexOf('[[', i);
    const e = src.indexOf('{{', i);
    if (e >= 0 && (g < 0 || e < g)) {
      const eClose = src.indexOf('}}', e + 2);
      if (eClose < 0) { out.push({ k: '', v: src.slice(i) }); break; }
      if (e > i) out.push({ k: '', v: src.slice(i, e) });
      const shownEm = src.slice(e + 2, eClose);
      if (shownEm.length) out.push({ k: '', v: shownEm, em: true });
      i = eClose + 2;
      continue;
    }
    const open = g;
    if (open < 0) { out.push({ k: '', v: src.slice(i) }); break; }
    const close = src.indexOf(']]', open + 2);
    if (close < 0) { out.push({ k: '', v: src.slice(i) }); break; }
    if (open > i) out.push({ k: '', v: src.slice(i, open) });
    const inner = src.slice(open + 2, close);
    const bar = inner.indexOf('|');
    const shown = bar >= 0 ? inner.slice(0, bar) : inner;
    const key = (bar >= 0 ? inner.slice(bar + 1) : inner).trim();
    if (shown.length) out.push({ k: key, v: shown });
    i = close + 2;
  }
  return out;
}

export function plainText(text) {
  return parseMarkup(text).map((seg) => seg.v).join('');
}

export function plainBeats(text) {
  return beatsOf(text).map((b) => plainText(b.t)).join('\n');
}

// host 에 마크업을 그린다. perChar 면 글자마다 span.j-ch (타자기용)로 싼다.
// lookup(key) 가 풀이를 돌려주면 탭할 수 있는 span.j-gloss, 아니면 평문.
export function renderMarkup(host, text, lookup, opts) {
  const o = opts || {};
  const chars = [];
  const pushText = (parent, value) => {
    const parts = String(value).split('\n');
    parts.forEach((part, idx) => {
      if (idx > 0) {
        const br = el('span', 'j-ch j-br');
        br.dataset.br = '1';
        br.appendChild(document.createElement('br'));
        parent.appendChild(br);
        if (o.perChar) chars.push(br); else br.classList.add('on');
      }
      if (!part.length) return;
      if (o.perChar) {
        for (const ch of Array.from(part)) {
          const span = el('span', /[A-Za-z]/.test(ch) ? 'j-ch j-lat' : 'j-ch', ch);
          parent.appendChild(span);
          chars.push(span);
        }
      } else {
        parent.appendChild(document.createTextNode(part));
      }
    });
  };
  for (const seg of parseMarkup(text)) {
    if (seg.em) {
      const em = el('span', 'j-em');
      pushText(em, seg.v);
      host.appendChild(em);
      continue;
    }
    if (seg.k) {
      const body = lookup ? lookup(seg.k) : null;
      if (body) {
        const g = el('span', o.perChar ? 'j-gloss j-gloss-typed' : 'j-gloss');
        g.dataset.term = seg.k;
        g.setAttribute('role', 'button');
        pushText(g, seg.v);
        host.appendChild(g);
        continue;
      }
      if (o.onUnknown) o.onUnknown(seg.k);
    }
    pushText(host, seg.v);
  }
  return chars;
}

// 풀이 말풍선. 프레임 안에서만 뜨고, 잘리지 않게 자리를 잡는다. avoid() 가 돌려주는 자리(말하는 사람의 이름표)는 덮지 않는다.
export function createPopover(frame, avoid) {
  const box = el('div', 'j-pop');
  box.setAttribute('role', 'tooltip');
  const term = el('div', 'j-pop-term');
  const body = el('div', 'j-pop-body');
  box.appendChild(term);
  box.appendChild(body);
  frame.appendChild(box);
  let open = false;
  let anchor = null;
  const api = {
    get isOpen() { return open; },
    get anchor() { return anchor; },
    open(target, key, text) {
      term.textContent = key;
      clear(body);
      body.textContent = text;
      box.classList.remove('on', 'below');
      box.style.transform = 'translate(0px, 0px)';
      breakLines(body);
      const fr = frame.getBoundingClientRect();
      const ar = target.getBoundingClientRect();
      const bw = box.offsetWidth;
      const bh = box.offsetHeight;
      const margin = 10;
      let x = ar.left + ar.width / 2 - fr.left - bw / 2;
      x = Math.max(margin, Math.min(fr.width - bw - margin, x));
      let y = ar.top - fr.top - bh - 10;
      let below = false;
      let keep = null;
      try { keep = typeof avoid === 'function' ? avoid() : null; } catch (e) { keep = null; }
      const hidesKeep = keep && keep.height > 0 && y < keep.bottom - fr.top && y + bh > keep.top - fr.top
        && x < keep.right - fr.left && x + bw > keep.left - fr.left;
      if (y < margin || hidesKeep) { y = ar.bottom - fr.top + 10; below = true; }
      if (y + bh > fr.height - margin) y = Math.max(margin, fr.height - bh - margin);
      box.style.transform = 'translate(' + Math.round(x) + 'px, ' + Math.round(y) + 'px)';
      box.classList.toggle('below', below);
      box.classList.add('on');
      if (anchor) anchor.classList.remove('open');
      anchor = target;
      anchor.classList.add('open');
      open = true;
    },
    close() {
      if (!open) return false;
      open = false;
      box.classList.remove('on');
      if (anchor) anchor.classList.remove('open');
      anchor = null;
      return true;
    },
  };
  return api;
}
