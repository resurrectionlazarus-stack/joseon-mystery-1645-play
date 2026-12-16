// 엔진 보조 — 아래에서 올라오는 시트: 단서 궤짝, 수첩, 지나간 기록, 확인.
// 시트는 패널(하단 60%) 높이 안에서만 뜬다. 무대에는 조작 요소를 올리지 않는다.
import { el, clear, button, createScope } from './ui.js';
import { renderMarkup } from './gloss.js';
import { breakLines } from './linebreak.js';
import { sealSvg, ringSvg } from './seal.js';

const LINE_EMPTY_CHEST = '궤짝은 아직 비어 있다. 빈 궤짝에서는 오래된 나무 냄새가 난다.';
const LINE_EMPTY_LOG = '아직 적힌 것이 없다. 밤은 이제 시작이다.';
const SPEED_LABELS = ['느리게', '보통', '빠르게'];
const CREDIT = '《1645, 회화나무가 본 밤》';

export function installSheets(G, version) {
  const els = G.els;
  const S = () => G.store.data;
  let current = null;

  G.sheetOpen = false;

  const finishClose = (sheet) => {
    if (sheet.scrim.parentNode) sheet.scrim.parentNode.removeChild(sheet.scrim);
    if (sheet.box.parentNode) sheet.box.parentNode.removeChild(sheet.box);
  };

  G.closeSheet = (instant) => {
    if (!current) return false;
    const sheet = current;
    current = null;
    G.sheetOpen = false;
    els.sheets.classList.remove('on');
    sheet.box.classList.remove('on');
    sheet.scrim.classList.remove('on');
    sheet.scope.dispose(); // 시트의 귀와 타이머는 닫히는 순간 떨어진다(사라지는 0.3초 동안의 탭도 먹지 않는다)
    if (sheet.onClose) { try { sheet.onClose(); } catch (e) { G.warn('sheet close: ' + (e && e.message)); } }
    if (instant || G.turbo) finishClose(sheet);
    else G.life.timeout(() => finishClose(sheet), 320);
    return true;
  };

  // opts: { title, cls, build(body, api), onClose, closeLabel, noClose }
  // api.on(target, type, fn, opts) — 시트가 닫히면 함께 떨어지는 귀. build 안의 귀는 모두 이것으로 건다.
  G.openSheet = (opts) => {
    G.closeSheet(true);
    G.pop.close();
    const o = opts || {};
    const scrim = el('div', 'j-scrim');
    const box = el('div', 'j-sheet ' + (o.cls || ''));
    const head = el('div', 'j-sheet-head');
    const title = el('div', 'j-sheet-title', o.title || '');
    head.appendChild(title);
    const body = el('div', 'j-sheet-body');
    const foot = el('div', 'j-sheet-foot');
    box.appendChild(head);
    box.appendChild(body);
    box.appendChild(foot);
    els.sheets.appendChild(scrim);
    els.sheets.appendChild(box);
    const sheet = { scrim, box, scope: createScope(), onClose: o.onClose || null };
    current = sheet;
    G.sheetOpen = true;
    const api = {
      body, foot, title,
      on: sheet.scope.on,
      later: sheet.scope.timeout,
      close: () => { if (current === sheet) G.closeSheet(); },
      setTitle: (t) => { title.textContent = t; },
      resetFoot: () => {
        clear(foot);
        if (!o.noClose) {
          const c = button('j-btn j-quiet', o.closeLabel || '닫는다');
          api.on(c, 'click', api.close);
          foot.appendChild(c);
        }
      },
    };
    api.resetFoot();
    if (!o.noClose) api.on(scrim, 'click', api.close);
    if (o.build) o.build(body, api);
    els.sheets.classList.add('on');
    void box.offsetWidth;
    box.classList.add('on');
    scrim.classList.add('on');
    return api;
  };

  // ── '의심' 처음 한 번 · 놓치면 칸이 차는 6초 결단 처음 한 번 ──
  // 시트 카드를 띄우지 않는다. 화면이 어두워지고 '진짜' 계기 · 표시 붙은 손 · 심지만 등잔빛에 남는다. 둘레에 주필(朱筆) 붓 원,
  // 옆에 방주(旁註) — 한 줄에 한 뜻. 아무 데나 누르면 이어진다. 시트와 같은 current 로 등록해 G.sheetOpen(6초 결단 · 순찰 ·
  // 두려움 타이머 멈춤) · G.closeSheet · 디버그 step() 이 그대로 통한다.
  const KO_N = ['', '한', '두', '세'];
  const SVGNS = 'http://www.w3.org/2000/svg';
  let spotSeq = 0;
  const spotGeo = () => {
    const R = els.sheets.getBoundingClientRect();
    const rel = (n) => {
      if (!n) return null;
      const r = n.getBoundingClientRect();
      if (!r.width && !r.height) return null;
      return { x: r.left - R.left, y: r.top - R.top, w: r.width, h: r.height, b: r.bottom - R.top };
    };
    return { W: R.width, H: R.height, rel };
  };
  const HOLE = {
    meter: (m) => ({ x: m.x - 12, y: Math.max(0, m.y - 12), w: m.w + 24, h: m.h + 24, rx: 16 }),
    choice: (c) => ({ x: c.x - 5, y: c.y - 5, w: c.w + 10, h: c.h + 10, rx: 14 }),
    fuse: (f, W) => ({ x: 0, y: f.y - 8, w: W, h: f.h + 16, rx: 4 }),
    sec: (s) => ({ x: s.x - 14, y: s.y - 10, w: s.w + 28, h: s.h + 20, rx: 14 }),
  };
  // 어둠 한 장 + 번진 구멍들 + 계기 둘레의 옅은 등잔빛(lamp). 마스크 · 필터 id 는 펼칠 때마다 새로(겹쳐 열려도 섞이지 않게)
  const spotDim = (W, H, holes, lamp) => {
    const id = 'j-spot-' + ++spotSeq;
    const s = document.createElementNS(SVGNS, 'svg');
    s.setAttribute('class', 'j-spot-dim');
    s.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    s.setAttribute('preserveAspectRatio', 'none');
    s.setAttribute('aria-hidden', 'true');
    const hole = (h) => '<rect x="' + h.x + '" y="' + h.y + '" width="' + h.w + '" height="' + h.h + '" rx="' + h.rx + '" fill="#000"/>';
    s.innerHTML = '<defs><filter id="' + id + '-soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="7"/></filter>'
      + '<radialGradient id="' + id + '-lamp"><stop offset="0" stop-color="#D4A359" stop-opacity=".16"/><stop offset="1" stop-color="#D4A359" stop-opacity="0"/></radialGradient>'
      + '<mask id="' + id + '-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="' + W + '" height="' + H + '"><rect width="' + W + '" height="' + H + '" fill="#fff"/>'
      + '<g filter="url(#' + id + '-soft)">' + holes.map(hole).join('') + '</g></mask></defs>'
      + (lamp ? '<ellipse cx="' + (lamp.x + lamp.w / 2) + '" cy="' + (lamp.y + lamp.h / 2) + '" rx="' + lamp.w * 0.95 + '" ry="' + lamp.h * 2.1 + '" fill="url(#' + id + '-lamp)"/>' : '')
      + '<rect width="' + W + '" height="' + H + '" fill="rgb(5,5,7)" fill-opacity=".9" mask="url(#' + id + '-mask)"/>';
    return s;
  };
  const spotRing = (spot, kind, cls, x, y, w, h) => {
    const s = ringSvg(kind, 'j-spot-ring ' + cls);
    Object.assign(s.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
    spot.appendChild(s);
  };
  // 방주 한 줄: 글 · 노드 · '\n'(손으로 넣는 줄바꿈 — 뜻 마디)
  const spotLine = (parts) => {
    const p = el('p', 'j-spot-line');
    parts.forEach((x) => { if (x === '\n') p.appendChild(document.createElement('br')); else p.append(x); });
    return p;
  };
  // 방주 B 의 윗선이 limit(방주 A · 심지의 아랫선 + 틈)보다 올라가면 글을 한 단 줄이고(.j-spot-tight), 그래도 넘으면 limit 에 놓는다
  const fitNotes = (spot, bn, limit) => {
    const top = () => bn.getBoundingClientRect().top - els.sheets.getBoundingClientRect().top;
    if (top() >= limit) return;
    spot.classList.add('j-spot-tight');
    if (top() >= limit) return;
    bn.style.bottom = '';
    bn.style.top = limit + 'px';
  };
  const buildSusSpot = (spot, node) => {
    const q = !!(node && node.quick > 0 && node.timeoutSus > 0 && els.quick.classList.contains('on'));
    const risky = els.list.querySelector('.j-choice.j-risky');
    if (risky && risky.scrollIntoView) risky.scrollIntoView({ block: 'nearest' });
    const { W, H, rel } = spotGeo();
    const m = rel(els.eyes);
    if (!m) return;
    const c = rel(risky);
    const mark = risky ? rel(risky.querySelector('.j-choice-eye')) : null;
    const fuse = q ? rel(els.quick) : null;
    const sec = q ? rel(els.quickSec) : null;
    const listTop = els.list.children.length ? rel(els.list).y : H * 0.7;
    // ① 어둠 + 구멍(계기 · 표시 붙은 손 · 심지 · 남은 초)
    const holes = [HOLE.meter(m)];
    if (c) holes.push(HOLE.choice(c));
    if (fuse) holes.push(HOLE.fuse(fuse, W));
    if (sec) holes.push(HOLE.sec(sec));
    spot.appendChild(spotDim(W, H, holes, m));
    // ② 주필 붓 원: 계기 둘레(가로) · 표시와 이름 둘레 · 남은 초 둘레(둥근)
    const rt = Math.max(2, m.y - 9);
    spotRing(spot, 'wide', 'j-spot-ring-meter', m.x - 9, rt, m.w + 22, m.b + 9 - rt);
    if (mark) spotRing(spot, 'round', 'j-spot-ring-mark', mark.x - 12, mark.y - 13, mark.w + 24, mark.h + 24);
    if (sec) spotRing(spot, 'round', 'j-spot-ring-sec', sec.x - 12, sec.y - 10, sec.w + 24, sec.h + 20);
    // ③ 방주 A — 계기 바로 아래: 무엇이고, 차면 어떻게 되는가
    const a = el('div', 'j-spot-note j-spot-note-a');
    a.style.top = m.b + 24 + 'px';
    a.append(
      spotLine(['여기 세 칸이 나를 향한 의심이다.']),
      spotLine(['셋이 다 차면 ', el('em', '', '들킨다'), '.', '\n', '들킨 뒤엔 조금 전으로 돌아간다.']),
    );
    spot.appendChild(a);
    // ④ 방주 B — 표시 붙은 손 바로 위: 무엇이 한 칸을 채우는가(같은 꼴 '…, 한 칸.') · 누가 보는가
    const bn = el('div', 'j-spot-note j-spot-note-b');
    bn.append(spotLine([sealSvg('j-seal-inline'), ' 도장 붙은 손을 누가 보면, 한 칸.']));
    if (q) bn.append(spotLine(['심지가 다 타도록 고르지 못해도, ' + KO_N[Math.min(3, node.timeoutSus)] + ' 칸.']));
    if (mark) bn.append(spotLine(['도장 아래 이름이 볼 사람이다.']));
    bn.append(spotLine(['위험한 손일수록 더 많이 알게 된다.']), el('p', 'j-spot-tap', '아무 데나 누르면 이어진다'));
    spot.appendChild(bn);
    spot.querySelectorAll('.j-spot-line').forEach((p) => breakLines(p)); // 좁은 폭에서 접히면 뜻 마디에서
    if (c) bn.style.bottom = H - listTop + 16 + 'px';
    else bn.style.top = m.b + 24 + a.offsetHeight + 16 + 'px'; // 표시 붙은 손이 없을 때(놓친 6초만 걸린 노드)
    const aBottom = a.getBoundingClientRect().bottom - els.sheets.getBoundingClientRect().top;
    fitNotes(spot, bn, Math.max(aBottom, fuse ? fuse.b + 6 : 0) + 12);
    if (G.demoEyes) G.demoEyes(true);
  };
  const buildQuickSpot = (spot, n) => {
    const { W, H, rel } = spotGeo();
    const m = rel(els.eyes);
    const fuse = rel(els.quick);
    const sec = rel(els.quickSec);
    const holes = [];
    if (m) holes.push(HOLE.meter(m));
    if (fuse) holes.push(HOLE.fuse(fuse, W));
    if (sec) holes.push(HOLE.sec(sec));
    spot.appendChild(spotDim(W, H, holes, null));
    if (sec) spotRing(spot, 'round', 'j-spot-ring-sec', sec.x - 12, sec.y - 10, sec.w + 24, sec.h + 20);
    const qn = el('div', 'j-spot-note j-spot-note-q');
    qn.style.bottom = H - (fuse ? fuse.y : H * 0.4) + 64 + 'px';
    qn.append(spotLine(['심지가 다 타도록 고르지 못해도,', '\n', sealSvg('j-seal-inline'), ' ' + KO_N[n] + ' 칸.']), el('p', 'j-spot-tap', '아무 데나 누르면 심지가 다시 탄다'));
    spot.appendChild(qn);
  };
  const openSpot = (label, build, onClose) => {
    G.closeSheet(true);
    G.pop.close();
    const spot = el('div', 'j-spot');
    spot.setAttribute('role', 'dialog');
    spot.setAttribute('aria-modal', 'true');
    spot.setAttribute('aria-label', label);
    spot.tabIndex = -1;
    els.sheets.appendChild(spot);
    els.sheets.classList.add('on');
    let built = false;
    const rebuild = () => {
      while (spot.firstChild) spot.removeChild(spot.firstChild);
      spot.classList.remove('j-spot-tight');
      build(spot);
      built = true;
    };
    const onResize = () => { if (built && current === sheet) rebuild(); }; // 화면이 돌면 구멍 · 붓 원 · 방주를 다시 잰다
    const scope = createScope();
    const sheet = { scrim: spot, box: spot, scope, onClose };
    current = sheet;
    G.sheetOpen = true;
    scope.on(window, 'resize', onResize);
    let armed = false;
    const close = (e) => {
      if (e) { e.preventDefault(); e.stopPropagation(); }
      if (armed && current === sheet) G.closeSheet();
    };
    // 아무 데나 누르면 닫힌다. 펼쳐진 뒤 0.7초 전의 탭(글을 넘기던 손)은 삼킨다 — 밑의 선택지는 눌리지 않는다
    scope.on(spot, 'click', close);
    scope.on(spot, 'keydown', (e) => { if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') close(e); });
    // 선택지가 솟아오르는 동안(j-rise-in 0.38s + 70ms 간격) 자리가 흔들린다 — 다 선 뒤에 잰다
    const settle = G.turbo ? 0 : 420 + 70 * Math.max(0, els.list.children.length - 1);
    scope.timeout(() => {
      if (current !== sheet) return;
      rebuild();
      void spot.offsetWidth;
      spot.classList.add('on');
      try { spot.focus({ preventScroll: true }); } catch (err) { /* 포커스 없음 */ }
    }, settle);
    scope.timeout(() => { if (current === sheet) { armed = true; spot.classList.add('armed'); } }, settle + 700);
  };
  G.explainSus = (node) => openSpot('의심 — 아무 데나 누르면 이어진다', (spot) => buildSusSpot(spot, node), () => {
    if (G.demoEyes) G.demoEyes(false);
    if (G.thunkEyes) G.thunkEyes(); // 방금 본 것이 이 띠라는 손맛 — 진짜 띠가 한 번 눌린다
  });
  G.explainQuick = (node) => {
    const n = Math.max(1, Math.min(3, Number(node && node.timeoutSus) || 1));
    openSpot('6초 결단 — 아무 데나 누르면 심지가 다시 탄다', (spot) => buildQuickSpot(spot, n), null);
  };

  // ── 확인 시트(window.confirm 대신) ──
  G.askConfirm = (opts) => {
    const o = opts || {};
    G.openSheet({
      title: o.title || '',
      cls: 'j-sheet-confirm',
      noClose: true,
      build: (body, api) => {
        body.appendChild(el('p', 'j-confirm-text', o.text || ''));
        const yes = button('j-btn j-primary', o.yes || '그렇게 한다');
        const no = button('j-btn j-quiet', o.no || '그만둔다');
        api.on(yes, 'click', () => { api.close(); if (o.onYes) o.onYes(); });
        api.on(no, 'click', () => { api.close(); if (o.onNo) o.onNo(); });
        api.foot.appendChild(yes);
        api.foot.appendChild(no);
        G.confirmYes = () => yes.click();
      },
      onClose: () => { G.confirmYes = null; },
    });
  };

  // ── 단서 확대: 탭하면 두 배, 끌면 카드 안에서 움직인다 ──
  const zoomCard = (clueId, on) => {
    const card = el('div', 'j-zoom');
    const art = el('div', 'j-zoom-art');
    G.clueArt(art, clueId, false);
    card.appendChild(art);
    const hint = el('div', 'j-zoom-hint', '탭하면 가까이 본다');
    card.appendChild(hint);
    let zoomed = false;
    let tx = 0;
    let ty = 0;
    let drag = null;
    const apply = () => {
      art.style.transform = zoomed ? 'translate(' + tx.toFixed(1) + 'px, ' + ty.toFixed(1) + 'px) scale(2)' : 'translate(0px, 0px) scale(1)';
      card.classList.toggle('j-zoomed', zoomed);
      hint.textContent = zoomed ? '끌어서 살핀다 · 탭하면 물러난다' : '탭하면 가까이 본다';
    };
    const clampPan = () => {
      const mx = card.clientWidth / 2;
      const my = card.clientHeight / 2;
      tx = Math.max(-mx, Math.min(mx, tx));
      ty = Math.max(-my, Math.min(my, ty));
    };
    on(card, 'pointerdown', (e) => {
      drag = { x: e.clientX, y: e.clientY, tx, ty, moved: false, id: e.pointerId };
      try { card.setPointerCapture(e.pointerId); } catch (err) { /* 캡처 없이도 된다 */ }
    });
    on(card, 'pointermove', (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 6) drag.moved = true;
      if (zoomed && drag.moved) { tx = drag.tx + dx; ty = drag.ty + dy; clampPan(); art.classList.add('j-dragging'); apply(); }
    });
    const up = (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      const moved = drag.moved;
      drag = null;
      art.classList.remove('j-dragging');
      if (!moved) { zoomed = !zoomed; tx = 0; ty = 0; apply(); try { G.haptics.tick(); } catch (err) { /* 햅틱 없음 */ } }
    };
    on(card, 'pointerup', up);
    on(card, 'pointercancel', (e) => { if (drag && drag.id === e.pointerId) { drag = null; art.classList.remove('j-dragging'); } });
    return card;
  };

  // ── 단서 궤짝 ──
  G.openChest = (openId) => {
    G.openSheet({
      title: '궤짝',
      cls: 'j-sheet-chest',
      build: (body, api) => {
        const grid = () => {
          clear(body);
          body.classList.remove('j-detail');
          api.setTitle('궤짝');
          api.resetFoot();
          const owned = S().clues.filter((id) => !!G.clues[id]);
          if (!owned.length) { body.appendChild(el('p', 'j-empty', LINE_EMPTY_CHEST)); return; }
          const wrap = el('div', 'j-chest-grid');
          owned.forEach((id) => {
            const info = G.clues[id];
            const cell = button('j-chest-cell', '');
            const thumb = el('span', 'j-chest-thumb');
            G.clueArt(thumb, id, false);
            cell.appendChild(thumb);
            cell.appendChild(el('span', 'j-chest-name', info.name));
            api.on(cell, 'click', () => detail(id));
            wrap.appendChild(cell);
          });
          body.appendChild(wrap);
          body.scrollTop = 0;
        };
        const detail = (id) => {
          const info = G.clues[id];
          clear(body);
          body.classList.add('j-detail');
          api.setTitle(info.name);
          body.appendChild(zoomCard(id, api.on));
          const txt = el('div', 'j-clue-text');
          if (info.short) txt.appendChild(el('p', 'j-clue-short', info.short));
          const lines = Array.isArray(info.detail) ? info.detail : [info.detail || ''];
          lines.forEach((ln) => {
            const src = typeof ln === 'string' ? ln : (ln && ln.t) || '';
            if (!src) return;
            const p = el('p', 'j-clue-detail');
            renderMarkup(p, src, G.glossAny, { onUnknown: G.warnGloss });
            txt.appendChild(p);
          });
          body.appendChild(txt);
          body.scrollTop = 0;
          // 단서 글도 뜻 마디에서 줄을 바꾼다(시트가 올라온 뒤 폭이 정해지면)
          requestAnimationFrame(() => txt.querySelectorAll('p').forEach((p) => breakLines(p)));
          clear(api.foot);
          const back = button('j-btn j-primary', '궤짝으로');
          api.on(back, 'click', grid);
          const close = button('j-btn j-quiet', '닫는다');
          api.on(close, 'click', api.close);
          api.foot.appendChild(back);
          api.foot.appendChild(close);
        };
        if (openId && G.clues[openId]) detail(openId); else grid();
      },
    });
  };

  // ── 지나간 기록 ──
  G.openLog = () => {
    G.openSheet({
      title: '지나간 기록',
      cls: 'j-sheet-log',
      build: (body, api) => {
        const log = S().log;
        if (!log.length) { body.appendChild(el('p', 'j-empty', LINE_EMPTY_LOG)); return; }
        const wrap = el('div', 'j-log');
        log.forEach((e) => {
          const row = el('div', 'j-log-row j-log-' + e.k);
          if (e.k === 'd' || e.k === 'r') row.appendChild(el('div', 'j-log-who', e.s));
          row.appendChild(el('p', 'j-log-text', e.t));
          wrap.appendChild(row);
        });
        body.appendChild(wrap);
        api.later(() => { body.scrollTop = body.scrollHeight; }, 0);
      },
    });
  };

  // ── 수첩 ──
  G.openNotebook = () => {
    G.openSheet({
      title: '수첩',
      cls: 'j-sheet-book',
      build: (body, api) => {
        const row = (label, valueFn, onTap) => {
          const b = button('j-book-row', '');
          b.appendChild(el('span', 'j-book-label', label));
          const val = el('span', 'j-book-value', valueFn ? valueFn() : '');
          b.appendChild(val);
          api.on(b, 'click', () => { onTap(); if (valueFn) val.textContent = valueFn(); });
          body.appendChild(b);
          return b;
        };
        row('지나간 기록', () => S().log.length + '줄', () => G.openLog());
        row('소리', () => (S().settings.sound ? '켜 둠' : '꺼 둠'), () => {
          S().settings.sound = !S().settings.sound;
          G.applySettings();
          G.save();
          G.sfx('tick');
        });
        row('진동', () => (S().settings.haptics ? '켜 둠' : '꺼 둠'), () => {
          S().settings.haptics = !S().settings.haptics;
          G.applySettings();
          G.save();
          try { G.haptics.medium(); } catch (e) { /* 햅틱 없음 */ }
        });
        row('글 속도', () => SPEED_LABELS[S().settings.speed] || SPEED_LABELS[1], () => {
          S().settings.speed = (S().settings.speed + 1) % 3;
          G.save();
        });
        row('처음 화면으로', null, () => { api.close(); G.toTitle(); });
        body.appendChild(el('p', 'j-book-tip', G.store.storageOk
          ? '기록은 장면마다 저절로 남는다. 창을 닫아도 처음 화면의 [이어하기]로 멈춘 자리에 돌아온다. 지나간 글은 [지나간 기록]에서 다시 읽는다.'
          : '이 기기에서는 기록이 남지 않는다. 창을 닫으면 처음부터다.'));
        body.appendChild(el('p', 'j-credit', CREDIT + ' · v' + version + (G.store.storageOk ? '' : ' · 이 기기에서는 기록이 남지 않는다')));
      },
    });
  };

  els.btnChest.addEventListener('click', () => { if (!G.pop.close()) G.openChest(); }, { signal: G.signal });
  els.btnBook.addEventListener('click', () => { if (!G.pop.close()) G.openNotebook(); }, { signal: G.signal });
}
