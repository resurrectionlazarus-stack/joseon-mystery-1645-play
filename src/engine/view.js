// 엔진 보조 — 화면 뼈대(#stage 40% / #panel 60%)와 무대 연출.
// installView(G) 가 G.els 와 무대 함수들을 단다.
import { el, clear, button, putSvg, whenReady, fitText, px } from './ui.js';
import { renderMarkup, createPopover } from './gloss.js';
import { breakLines } from './linebreak.js';
import { ensoSvg, sealSvg } from './seal.js';

const KO_N = ['', '한', '두', '세'];

// 도크 아이콘 — 무대 그림(art.js · art_items.js)과 같은 다섯 색, 면(fill)으로 그리고 먹 선으로 얕게 새긴다. 빛은 왼쪽 위.
const DOCK_SVG = (body) => '<svg viewBox="0 0 32 32" aria-hidden="true" focusable="false" class="j-dicon">' + body + '</svg>';
// 궤짝: 반닫이 약궤 — 위 뚜껑 · 양쪽 쇠띠와 못 · 가운데 둥근 앞바탕과 뻗침대 · 발
const ICON_CHEST = DOCK_SVG(
  '<rect x="3.5" y="8.5" width="25" height="17" rx="1.2" fill="#8A6A38"/>' +
  '<rect x="3.5" y="8.5" width="25" height="5.2" rx="1.2" fill="#D4A359" opacity=".42"/>' +
  '<path d="M3.5 13.7h25" stroke="#0A0A0C" stroke-opacity=".75" stroke-width=".9"/>' +
  '<path d="M7.4 18.2h5.6M19 18.2h5.6M7.4 22.4h17.2M8 10.9h16" stroke="#0A0A0C" stroke-opacity=".3" stroke-width=".5"/>' +
  '<path d="M3.5 8.5h3.1v17H3.5zM25.4 8.5h3.1v17h-3.1z" fill="#1C1C21" stroke="#8A6A38" stroke-width=".5"/>' +
  '<g fill="#D4A359" opacity=".85"><circle cx="5.05" cy="10.6" r=".55"/><circle cx="5.05" cy="17" r=".55"/><circle cx="5.05" cy="23.4" r=".55"/>' +
  '<circle cx="26.95" cy="10.6" r=".55"/><circle cx="26.95" cy="17" r=".55"/><circle cx="26.95" cy="23.4" r=".55"/></g>' +
  '<path d="M8.4 15.1h15.2v1.1H8.4z" fill="#D4A359" opacity=".8"/>' +
  '<path d="M15.35 18.4h1.3v5.6h-1.3z" fill="#D4A359" opacity=".9"/>' +
  '<circle cx="16" cy="15.6" r="3.7" fill="#D4A359"/>' +
  '<circle cx="16" cy="15.6" r="3.7" fill="none" stroke="#0A0A0C" stroke-opacity=".55" stroke-width=".5"/>' +
  '<circle cx="16" cy="15.6" r="2.6" fill="none" stroke="#0A0A0C" stroke-opacity=".3" stroke-width=".4"/>' +
  '<path d="M14.6 13.4a2.6 2.6 0 0 1 2.4-.4" stroke="#E8DFCE" stroke-opacity=".5" stroke-width=".5" fill="none"/>' +
  '<circle cx="16" cy="15.1" r=".75" fill="#0A0A0C"/><path d="M15.6 15.3h.8l.3 1.9h-1.4z" fill="#0A0A0C"/>' +
  '<path d="M5 25.5h3.4v2.3H5zM23.6 25.5H27v2.3h-3.4z" fill="#1C1C21" stroke="#8A6A38" stroke-width=".4"/>');
// 등잔: 납작한 놋쇠 기름 접시 · 무명 심지 · 받침 + 2겹 물방울 불꽃(art.js flame 곡선) · 끈 뒤의 잔불 · 한 가닥 연기
const ICON_LAMP = DOCK_SVG(
  '<path d="M13 23.4h6l1.7 3.4h-9.4z" fill="#8A6A38"/>' +
  '<ellipse cx="16" cy="27" rx="6.2" ry="1.1" fill="#D4A359" opacity=".75"/>' +
  '<path d="M4.4 19.6C6 24.7 26 24.7 27.6 19.6Z" fill="#D4A359"/>' +
  '<path d="M6.2 21.7C9.2 24.2 22.8 24.2 25.8 21.7 21.9 23 10.1 23 6.2 21.7Z" fill="#8A6A38" opacity=".75"/>' +
  '<path d="M7 20.8C8.6 22.1 11 22.6 13.2 22.8" stroke="#E8DFCE" stroke-opacity=".38" stroke-width=".6" fill="none"/>' +
  '<ellipse cx="16" cy="19.6" rx="11.6" ry="1.9" fill="#8A6A38"/>' +
  '<ellipse cx="16" cy="19.7" rx="9.7" ry="1.3" fill="#0A0A0C" opacity=".8"/>' +
  '<ellipse cx="16" cy="19.6" rx="11.6" ry="1.9" fill="none" stroke="#0A0A0C" stroke-opacity=".4" stroke-width=".4"/>' +
  '<path d="M15.3 19.8l.3-2.3h.8l.3 2.3z" fill="#B9AE99" opacity=".85"/>' +
  '<g class="j-flame"><path d="M16 17.6C11.13 16.35 12.25 11.35 16 5.1 19.75 11.35 20.88 16.35 16 17.6Z" fill="#D4A359"/>' +
  '<path d="M16 17.6C13.32 16.73 13.94 13.23 16 8.85 18.06 13.23 18.68 16.73 16 17.6Z" fill="#E8DFCE"/></g>' +
  '<circle class="j-ember" cx="16" cy="17.4" r=".95" fill="#C4403D"/>' +
  '<path class="j-smoke" d="M16 16.2c-1-1.5 1-3 0-4.5s.6-3 0-4.2" stroke="#B9AE99" stroke-width=".6" stroke-linecap="round" fill="none"/>');
// 수첩: 선장본 — 능화문 표지 · 왼쪽 위 제첨 · 오른쪽 다섯 구멍(오침안정)의 붉은 실매듭
const ICON_BOOK = DOCK_SVG(
  '<path d="M7.6 5.2h18.6v23H7.6z" fill="#E8DFCE" opacity=".5"/>' +
  '<rect x="6.2" y="4" width="19" height="23" rx=".5" fill="#D4A359" opacity=".66"/>' +
  '<path d="M13.2 8l4 4-4 4-4-4zM17.6 15.6l4 4-4 4-4-4zM13.2 19.6l3 3M19 7.4l2.4 2.4" stroke="#0A0A0C" stroke-opacity=".2" stroke-width=".45" fill="none"/>' +
  '<path d="M22.4 4h2.8v23h-2.8z" fill="#0A0A0C" opacity=".22"/>' +
  '<rect x="8.3" y="6" width="3.7" height="11.6" fill="#E8DFCE" stroke="#0A0A0C" stroke-opacity=".4" stroke-width=".4"/>' +
  '<path d="M9.6 8v7.6M10.8 8v5" stroke="#0A0A0C" stroke-opacity=".18" stroke-width=".5"/>' +
  '<path d="M23.6 3.3V27.7M23.6 6.4h1.9M23.6 11h1.9M23.6 15.5h1.9M23.6 20h1.9M23.6 24.6h1.9" stroke="#9E2A2B" stroke-width=".75" fill="none"/>' +
  '<g fill="#0A0A0C"><circle cx="23.6" cy="6.4" r=".55"/><circle cx="23.6" cy="11" r=".55"/><circle cx="23.6" cy="15.5" r=".55"/><circle cx="23.6" cy="20" r=".55"/><circle cx="23.6" cy="24.6" r=".55"/></g>' +
  '<path d="M6.6 4.5h14" stroke="#E8DFCE" stroke-opacity=".35" stroke-width=".5"/>');

export function installView(G) {
  const root = G.root;
  clear(root);
  root.classList.add('j-app');
  root.dataset.mode = 'title';
  root.dataset.lamp = 'on';

  // ── 무대(상단 40%) — 조작 요소 없음 ──
  const stage = el('div', 'j-stage');
  stage.id = 'stage';
  const inner = el('div', 'j-stage-inner');
  const bgA = el('div', 'j-bg');
  const bgB = el('div', 'j-bg');
  const shade = el('div', 'j-shade');
  const show = el('div', 'j-show');
  const bust = el('div', 'j-bust');
  const record = el('div', 'j-record');
  const titleArt = el('div', 'j-titleart');
  [bgA, bgB, shade, show, bust, record, titleArt].forEach((n) => inner.appendChild(n));
  const pzwrap = el('div', 'j-pzwrap');
  const pzstage = el('div', 'j-pzstage');
  pzwrap.appendChild(pzstage);
  const patrol = el('div', 'j-patrol');
  const fxVig = el('div', 'j-fx-vig');
  const fxBlood = el('div', 'j-fx-blood');
  const fxFlash = el('div', 'j-fx-flash');
  const fxBlack = el('div', 'j-fx-black');
  const say = el('div', 'j-say');
  // 무대 아래 한 줄은 읽어 주는 자리다(의심이 찰 때 · 들켜 돌아왔을 때 · 퍼즐의 한 줄)
  say.setAttribute('role', 'status');
  say.setAttribute('aria-live', 'polite');
  say.setAttribute('aria-atomic', 'true');
  // 의심(sus) — 무대 왼쪽 위, 찢어 붙인 묵은 한지 띠. 붓 원 셋, 찬 칸에는 주홍 낙관(見). 조작 요소가 아니라 표시다(셋이 차면 들킨다).
  const eyes = el('div', 'j-eyes');
  eyes.setAttribute('role', 'img');
  eyes.setAttribute('aria-hidden', 'true');
  eyes.setAttribute('aria-label', '의심 세 칸이 비어 있다');
  // '의심' 글자는 먹 · 짙은 주홍 두 겹 — 하나 남았을 때 opacity 로 바꿔 낀다(색 전환 애니메이션 없음)
  const eyesLabel = el('span', 'j-eyes-label');
  eyesLabel.appendChild(el('span', 'j-eyes-label-ink', '의심'));
  eyesLabel.appendChild(el('span', 'j-eyes-label-hot', '의심'));
  eyes.appendChild(eyesLabel);
  const eyeDots = [0, 1, 2].map((i) => {
    const d = el('span', 'j-eye');
    d.dataset.i = String(i);
    d.appendChild(ensoSvg(i));
    d.appendChild(sealSvg('j-eye-seal'));
    eyes.appendChild(d);
    return d;
  });
  // 들킨 장면 끝 · 되감기 직전에만 맞닿는 문짝 둘(fx-black 위, 계기 아래)
  const shut = el('div', 'j-shut');
  shut.setAttribute('aria-hidden', 'true');
  shut.appendChild(el('i', 'j-shut-l'));
  shut.appendChild(el('i', 'j-shut-r'));
  [inner, pzwrap, patrol, fxVig, fxBlood, fxFlash, fxBlack, shut, say, eyes].forEach((n) => stage.appendChild(n));

  // ── 패널(하단 60%) ──
  const panel = el('div', 'j-panel');
  panel.id = 'panel';
  const dawn = el('div', 'j-dawn');
  const dawnGold = el('div', 'j-dawn-gold');
  dawn.appendChild(dawnGold);
  // 6초 결단의 심지(choice.quick): 패널 위 가장자리에서 오른쪽부터 타 들어간다(transform 만)
  const quick = el('div', 'j-quick');
  const quickFuse = el('div', 'j-quick-fuse');
  const quickEmber = el('div', 'j-quick-ember'); // 타는 끝의 불씨 — 심지와 같은 폭의 상자를 translateX 로 민다
  const quickSec = el('div', 'j-quick-sec');
  quick.appendChild(quickFuse);
  quick.appendChild(quickEmber);
  quick.appendChild(quickSec);
  const story = el('div', 'j-story');
  const textbox = el('div', 'j-textbox');
  const speaker = el('div', 'j-speaker');
  const text = el('p', 'j-text');
  const caret = el('div', 'j-caret');
  // 같은 장면에서 앞서 읽은 박자들 — 지금 박자 위에 흐리게 남는다(소설 한 쪽처럼). 넘치면 오래된 줄부터 빠진다.
  const trail = el('div', 'j-trail');
  textbox.appendChild(trail);
  textbox.appendChild(speaker);
  textbox.appendChild(text);
  const extra = el('div', 'j-extra');
  const list = el('div', 'j-list');
  [textbox, extra, list, caret].forEach((n) => story.appendChild(n));
  const note = el('div', 'j-note');

  const pz = el('div', 'j-pz');
  const pzhead = el('div', 'j-pzhead');
  const pztitle = el('span', 'j-pztitle');
  const pzgoal = button('j-pzgoal', '');
  const pzhint = button('j-pzhint', '힌트');
  [pztitle, pzgoal, pzhint].forEach((n) => pzhead.appendChild(n));
  const padwrap = el('div', 'j-padwrap');
  const pad = el('div', 'j-pad');
  const pzsheet = el('div', 'j-pzsheet');
  padwrap.appendChild(pad);
  padwrap.appendChild(pzsheet);
  pz.appendChild(pzhead);
  pz.appendChild(padwrap);

  const titlePanel = el('div', 'j-titlepanel');

  const dock = el('div', 'j-dock');
  // 양옆 = 보조 도구(눌러 둔다), 가운데 = 등잔 메달리온(황동 고리 받침 · 광배 · 고리 맥박)
  const mkDock = (cls, icon, label, medal) => {
    const b = button('j-dock-btn ' + cls, '');
    const ico = el('span', medal ? 'j-medal' : 'j-dock-ico');
    if (medal) ico.appendChild(el('span', 'j-medal-halo'));
    const art = el('span', 'j-dock-art');
    art.innerHTML = icon;
    ico.appendChild(art);
    if (medal) { ico.appendChild(el('span', 'j-medal-press')); ico.appendChild(el('span', 'j-lamp-ring')); }
    b.appendChild(ico);
    b.appendChild(el('span', 'j-dock-label', label));
    return b;
  };
  const btnChest = mkDock('j-dock-chest', ICON_CHEST, '궤짝');
  const btnLamp = mkDock('j-dock-lamp', ICON_LAMP, '등잔', true);
  const btnBook = mkDock('j-dock-book', ICON_BOOK, '수첩');
  [btnChest, btnLamp, btnBook].forEach((n) => dock.appendChild(n));
  [dawn, quick, story, note, pz, titlePanel, dock].forEach((n) => panel.appendChild(n));

  const sheets = el('div', 'j-sheets');
  const veil = el('div', 'j-veil');
  [stage, panel, veil, sheets].forEach((n) => root.appendChild(n));

  G.els = {
    stage, inner, bgA, bgB, shade, show, bust, record, titleArt, pzwrap, pzstage, patrol, fxVig, fxFlash, fxBlack, shut, say, eyes, eyeDots,
    panel, dawn, dawnGold, quick, quickFuse, quickSec, quickEmber, story, textbox, trail, speaker, text, caret, extra, list, note,
    pz, pzhead, pztitle, pzgoal, pzhint, padwrap, pad, pzsheet, titlePanel,
    dock, btnChest, btnLamp, btnBook, lampLabel: btnLamp.querySelector('.j-dock-label'), sheets, veil,
  };
  G.pop = createPopover(root, () => (speaker.classList.contains('on') && !speaker.classList.contains('j-same') ? speaker.getBoundingClientRect() : null));

  G.setMode = (mode) => {
    G.mode = mode;
    root.dataset.mode = mode;
    if (typeof G.syncMusic === 'function') G.syncMusic();
  };

  // ── 배경: 두 겹을 번갈아 교차 페이드 ──
  // 새 그림이 다 풀린 뒤에 교차한다(whenReady) — 그 사이 다른 장면이 오면 앞의 것은 버린다(seq)
  let bgTop = bgA;
  let bgNow = null;
  let sceneSeq = 0;
  G.setScene = (assetId, instant) => {
    if (!assetId || assetId === bgNow) return;
    bgNow = assetId;
    const seq = ++sceneSeq;
    const next = bgTop === bgA ? bgB : bgA;
    putSvg(next, G.svg(assetId), 'cover');
    whenReady(next, () => {
      if (seq !== sceneSeq) return;
      if (instant) { bgTop.classList.add('j-snap'); next.classList.add('j-snap'); }
      next.classList.add('on');
      bgTop.classList.remove('on');
      if (instant) { void next.offsetWidth; bgTop.classList.remove('j-snap'); next.classList.remove('j-snap'); }
      bgTop = next;
    });
  };
  G.sceneNow = () => bgNow;

  // ── show: 물건·문서는 액자, 인물은 흉상 ──
  // 같은 사람(같은 ID, 또는 2차 표정 변형과 그 기준 그림)이 무대 인물과 말하는 흉상으로 동시에 서면
  // 한 사람이 둘로 보인다 — 흉상이 떠 있는 동안 무대 인물은 물러난다(다른 사람이면 둘 다 선다)
  const personOf = (id) => { const m = id ? G.assetMeta(id) : null; return m && m.kind === 'char' ? (m.base || id) : null; };
  const syncPair = () => { const p = personOf(showNow); show.classList.toggle('j-yield', !!p && p === personOf(bustNow)); };
  let showNow = null;
  let bustNow = null;
  G.setShow = (assetId) => {
    const id = assetId || null;
    if (id === showNow) return;
    showNow = id;
    show.classList.remove('on', 'j-show-por', 'j-rise');
    syncPair();
    if (!id) return;
    clear(show);
    const meta = G.assetMeta(id);
    const isPor = !!meta && meta.kind === 'char';
    const card = el('div', 'j-show-card');
    putSvg(card, G.svg(id, { label: !isPor }), 'contain');
    show.appendChild(card);
    show.classList.toggle('j-show-por', isPor);
    whenReady(card, () => {
      if (showNow !== id) return;
      void show.offsetWidth;
      show.classList.add('on');
    });
  };
  G.riseShow = () => { show.classList.remove('j-rise'); void show.offsetWidth; show.classList.add('j-rise'); };

  G.setBust = (assetId) => {
    const id = assetId || null;
    if (id === bustNow) return;
    bustNow = id;
    syncPair();
    if (!id) { bust.classList.remove('on'); return; }
    putSvg(bust, G.svg(id, { plain: true }), 'contain');
    whenReady(bust, () => {
      if (bustNow !== id) return;
      void bust.offsetWidth;
      bust.classList.add('on');
    });
  };

  // ── 사료 카드 / 엔딩 카드 ──
  G.showRecord = (card) => {
    record.classList.remove('on', 'j-record-ending');
    if (!card) return;
    clear(record);
    const sheet = el('div', 'j-record-sheet');
    // 사료 카드의 종이(4차 발주): 판본(실록 · 무원록) / 필사본(승정원일기 · 야사 · 고증 발췌). 납품 전에는 단색 한지.
    if (!card.ending && card.note && G.art && typeof G.art.realUrl === 'function') {
      const paper = G.art.realUrl(/실록|무원록/.test(String(card.note)) ? 'tex_record_print' : 'tex_record_manuscript');
      if (paper) { sheet.classList.add('j-record-paper'); sheet.style.backgroundImage = 'url("' + paper.replace(/"/g, '%22') + '")'; }
    }
    if (card.title) sheet.appendChild(el('div', 'j-record-title', card.title));
    if (card.title && (card.source || card.text)) sheet.appendChild(el('div', 'j-record-rule'));
    if (card.source) sheet.appendChild(el('div', 'j-record-source', card.source));
    if (card.original) sheet.appendChild(el('div', 'j-record-original', card.original));
    let recBody = null;
    if (card.text) {
      const body = el('div', 'j-record-text');
      recBody = body;
      const lines = Array.isArray(card.text) ? card.text : [card.text];
      lines.forEach((ln) => {
        const p = el('p');
        renderMarkup(p, typeof ln === 'string' ? ln : (ln && ln.t) || '', G.gloss, { onUnknown: G.warnGloss });
        body.appendChild(p);
      });
      sheet.appendChild(body);
    }
    if (card.note) sheet.appendChild(el('div', 'j-record-note', card.note));
    record.appendChild(sheet);
    record.classList.toggle('j-record-ending', !!card.ending);
    record.classList.add('on');
    const base = Math.round(px(getComputedStyle(root).getPropertyValue('--j-body-px'), 0)) || Math.round(px(getComputedStyle(text).fontSize, 16));
    let size = fitText(sheet, sheet, Math.max(13, base - 1), 9);
    // 사료 본문도 뜻 마디에서 줄을 바꾼다(엔딩 카드는 가운데라 줄 길이를 고르게). 줄이 늘어 넘치면 한 단계씩 작게.
    if (recBody) {
      const paras = Array.prototype.slice.call(recBody.children);
      const rebreak = () => paras.forEach((p) => breakLines(p, { balanced: !!card.ending }));
      rebreak();
      let guard = 0;
      while (guard++ < 3 && size > 9 && sheet.scrollHeight > sheet.clientHeight + 1) {
        size -= 1;
        sheet.style.fontSize = size + 'px';
        rebreak();
      }
    }
  };

  // ── 연출 ──
  const restart = (node, cls) => { node.classList.remove(cls); void node.offsetWidth; node.classList.add(cls); };
  let pulseStop = null;
  G.fx = (name) => {
    if (name === 'shake') {
      restart(inner, 'j-fx-shake');
    } else if (name === 'flash') {
      restart(fxFlash, 'on');
    } else if (name === 'dim') {
      inner.classList.add('j-fx-dim');
    } else if (name === 'pulse') {
      restart(inner, 'j-fx-pulse');
      try { pulseStop = G.haptics.heartbeat(72, 2000); } catch (e) { pulseStop = null; }
    } else if (name === 'sting') {
      G.sfx('sting');
      restart(fxVig, 'on');
      try { G.haptics.heavy(); } catch (e) { /* 햅틱 없음 */ }
    } else if (name === 'blood') {
      G.sfx('blood');                 // 녹음 효과음(없으면 sting 합성음) · 그 순간 배경 소리가 멎는다
      restart(fxBlood, 'on');
      try { G.haptics.heavy(); } catch (e) { /* 햅틱 없음 */ }
    } else if (name === 'blackout') {
      fxBlack.classList.add('on');
    } else if (name === 'hush') {
      // 정적: 배경 소리 · 음악이 뚝 끊겼다가 4초쯤 뒤 되살아난다. 타격음은 함께 적는 sting · blood · sfx 가 낸다.
      try { if (G.audio && typeof G.audio.hush === 'function') G.audio.hush(4.2); } catch (e) { /* 소리 없음 */ }
    }
  };
  // ── 의심 ── 계기(무대 왼쪽 위 한지 띠) · 날아가는 낙관 · 무대 아래 한 줄. 화면 규칙은 docs/CONTRACT.md '의심(눈)과 들킴'
  const SUS_LABEL = (k) => (k >= 3 ? '의심 세 칸이 다 찼다' : k > 0 ? '의심 세 칸 중 ' + KO_N[k] + ' 칸이 찼다' : '의심 세 칸이 비어 있다');
  const reduceMotion = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  let hotTimer = 0;
  let warnTimer = 0;
  let flight = null;
  const unwarn = () => { clearTimeout(warnTimer); eyes.classList.remove('j-warn'); };
  // 의심의 칸을 채운다. opts.show: 이 막이 의심을 쓰는가 · opts.bump: 새로 찬 칸마다 낙관이 찍힌다 ·
  // opts.at: 첫 새 칸이 찍힐 때까지 기다릴 ms(무대 아래 한 줄의 낙관이 날아와 닿는 때 — G.saySus 가 돌려준 값)
  G.setEyes = (n, opts) => {
    const o = opts || {};
    const k = Math.max(0, Math.min(eyeDots.length, Number(n) || 0));
    const had = eyeDots.filter((d) => d.classList.contains('on')).length;
    eyeDots.forEach((d, i) => {
      d.classList.toggle('on', i < k);
      d.classList.toggle('next', i === k);
      if (i >= k) d.classList.remove('stamp', 'flown', 'wait');
    });
    eyes.dataset.k = String(k);
    eyes.classList.toggle('full', k >= eyeDots.length);
    if (k !== eyeDots.length - 1) unwarn();
    if (o.show !== undefined) eyes.classList.toggle('show', !!o.show);
    const shown = eyes.classList.contains('show');
    eyes.setAttribute('aria-label', SUS_LABEL(k));
    eyes.setAttribute('aria-hidden', shown ? 'false' : 'true');
    root.classList.toggle('j-eyes-on', shown);
    root.classList.toggle('j-danger', k === eyeDots.length - 1 && shown);
    if (o.bump && k > had) {
      const at = Math.max(0, Number(o.at) || 0);
      for (let i = had; i < k; i++) {
        const d = eyeDots[i];
        // 낙관이 닿기 전까지 그 칸은 빈 원(.wait). 닿는 순간 찍힌다 — 두 칸이 한꺼번에 차면 0.12초 간격
        const go = () => {
          d.classList.remove('wait');
          if (!d.classList.contains('on')) return; // 그새 되감겼다
          d.classList.toggle('flown', at > 0 && i === had);
          restart(d, 'stamp');
        };
        const ms = at + (i - had) * 120;
        d.classList.remove('stamp', 'flown');
        if (ms > 0) { d.classList.add('wait'); setTimeout(go, ms); } else go();
      }
      eyes.style.setProperty('--thunk-delay', at + 'ms');
      restart(eyes, 'thunk');
      eyes.classList.add('j-hot');
      clearTimeout(hotTimer);
      hotTimer = setTimeout(() => eyes.classList.remove('j-hot'), at + 1600);
    }
  };
  // 처음 한 번의 설명 동안: 비어 있는 첫 칸에서 낙관이 옅게 찍혔다가 들려 나간다(실제 의심은 그대로) · 띠는 가장 밝게
  G.demoEyes = (on) => {
    const next = eyeDots.find((d) => !d.classList.contains('on'));
    eyeDots.forEach((d) => d.classList.toggle('demo', !!on && d === next));
    eyes.classList.toggle('j-lit', !!on);
  };
  // 설명을 닫을 때: 진짜 띠가 한 번 눌린다 — 방금 본 것이 이것이라는 손맛
  G.thunkEyes = () => {
    if (!eyes.classList.contains('show')) return;
    eyes.style.setProperty('--thunk-delay', '0ms');
    restart(eyes, 'thunk');
  };

  // 한 줄의 낙관(from = .j-say-seal)이 계기의 칸 i 로 날아간다. 그 칸이 찍힐 때까지의 ms 를 돌려준다 — 날지 않으면 0
  const FLY_DELAY = 380; // 한 줄의 낙관이 찍히고(0.46초) 거의 앉았을 때 떠난다
  const FLY_MS = 520;
  const flySeal = (from, i) => {
    const dot = eyeDots[i];
    if (flight) { try { flight.cancel(); } catch (e) { /* 이미 끝났다 */ } flight = null; }
    if (G.turbo || reduceMotion() || !dot || !eyes.classList.contains('show') || typeof from.animate !== 'function') return 0;
    // 출발점은 layout 값(offset)으로 잰다 — 한 줄이 아직 translateY(8px)에서 올라오는 중이라도 앉을 자리로
    const ax = say.offsetLeft + from.offsetLeft;
    const ay = say.offsetTop + from.offsetTop;
    const aw = from.offsetWidth;
    const S = stage.getBoundingClientRect();
    const b = dot.getBoundingClientRect();
    if (!aw || !b.width) return 0;
    const rot = parseFloat(getComputedStyle(dot).getPropertyValue('--rot')) || -7;
    const sc = (b.width * (19 / 26) * 1.95) / aw; // 칸의 찍힘 첫 장면(높이 든 낙관)의 크기
    const dx = b.left - S.left + b.width / 2 - (ax + aw / 2);
    const dy = b.top - S.top + b.height / 2 - 6 - (ay + aw / 2);
    const ghost = el('span', 'j-fly');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.appendChild(sealSvg());
    Object.assign(ghost.style, { left: ax + 'px', top: ay + 'px', width: aw + 'px', height: aw + 'px', opacity: '0' });
    stage.appendChild(ghost);
    const f = (v) => v.toFixed(1);
    flight = ghost.animate([
      { transform: 'translate(0px, 0px) scale(1) rotate(-7deg)', opacity: 1 },
      { transform: 'translate(' + f(dx * 0.45) + 'px, ' + f(dy * 0.62 - 18) + 'px) scale(' + (1 + (sc - 1) * 0.5 + 0.14).toFixed(3) + ') rotate(' + (rot - 16) + 'deg)', opacity: 0.95, offset: 0.55 },
      { transform: 'translate(' + f(dx) + 'px, ' + f(dy) + 'px) scale(' + sc.toFixed(3) + ') rotate(' + (rot - 12) + 'deg)', opacity: 0.75 },
    ], { duration: FLY_MS, delay: FLY_DELAY, easing: 'cubic-bezier(0.45, 0, 0.25, 1)', fill: 'forwards' });
    const done = () => { if (ghost.parentNode) ghost.parentNode.removeChild(ghost); };
    flight.onfinish = done;
    flight.oncancel = done;
    return FLY_DELAY + FLY_MS;
  };
  G.clearFx = () => {
    inner.classList.remove('j-fx-dim', 'j-fx-pulse', 'j-fx-shake');
    fxBlack.classList.remove('on');
    fxBlood.classList.remove('on');
    if (typeof pulseStop === 'function') { try { pulseStop(); } catch (e) { /* 이미 멎었다 */ } }
    pulseStop = null;
  };

  // ── 무대 아래 가장자리의 한 줄(퍼즐의 ctx.say · 의심이 찰 때 · 걷힐 때 · 들켜 되감긴 뒤) ──
  let sayTimer = 0;
  const showSay = (len) => {
    say.classList.add('on');
    clearTimeout(sayTimer);
    // 폰에서 끝까지 읽을 틈: 짧은 줄은 2.6초, 긴 줄은 글자 수만큼 더 머문다(최대 5초)
    const ms = Math.min(5000, Math.max(2600, 900 + len * 110));
    G.sayUntil = Date.now() + ms;
    sayTimer = setTimeout(() => { say.classList.remove('on'); unwarn(); }, ms);
  };
  G.say = (line) => {
    if (!line) return;
    say.classList.remove('j-say-sus', 'j-say-lift');
    say.textContent = String(line);
    showSay(String(line).length);
  };
  // 의심의 한 줄 — 무대 아래로 먹이 번지고, 그 위에 낙관과 그 눈의 주인.
  // o = { who, josa, k, from, first } | { lift: true, d, k } | { rewound: true, k }
  // 돌려주는 값: 계기의 첫 새 칸이 찍힐 때까지의 ms(G.setEyes 의 opts.at). 걷힐 때 · 되감긴 뒤 · 날지 않을 때는 0
  G.saySus = (o) => {
    clear(say);
    say.classList.add('j-say-sus');
    say.classList.toggle('j-say-lift', !!(o.lift || o.rewound));
    const seal = el('span', 'j-say-seal');
    seal.appendChild(sealSvg());
    const body = el('span', 'j-say-body');
    const main = el('span', 'j-say-main');
    const sub = el('span', 'j-say-sub');
    const k = Math.max(0, Math.min(eyeDots.length, Number(o.k) || 0));
    if (o.rewound) {
      main.textContent = '들켰다. 조금 전으로 돌아왔다.';
      if (k) sub.textContent = '의심 ' + KO_N[k] + ' 칸은 남았다.';
    } else if (o.lift) {
      main.textContent = '의심 ' + KO_N[Math.min(3, o.d)] + ' 칸이 걷혔다.';
    } else {
      if (o.who) {
        const w = el('b', 'j-say-who', o.who);
        w.dataset.who = o.who; // 이름표 · 선택지 · 본문 풀이 낱말과 같은 그 사람의 빛
        main.appendChild(w);
        main.appendChild(document.createTextNode(o.josa + ' 보았다.'));
      } else main.textContent = '누가 보았다.';
      sub.textContent = '의심 ' + KO_N[k] + ' 칸.';
      if (k === eyeDots.length - 1) {
        sub.appendChild(document.createTextNode(' '));
        sub.appendChild(el('b', '', '한 칸 더 차면 들킨다.'));
      } else if (o.first) sub.appendChild(document.createTextNode(' 셋이 차면 들킨다.'));
    }
    body.appendChild(main);
    if (sub.textContent) body.appendChild(sub);
    say.appendChild(seal);
    say.appendChild(body);
    say.classList.remove('on');
    void say.offsetWidth; // 낙관 찍힘을 다시 튼다
    showSay(say.textContent.length);
    unwarn();
    if (o.lift || o.rewound) return 0;
    const at = flySeal(seal, Math.max(0, Math.min(eyeDots.length - 1, Number(o.from) || 0)));
    // 하나 남았을 때: 이 한 줄이 떠 있는 동안만, 남은 칸 위에서 낙관이 떠서 망설인다(낙관이 닿은 뒤부터)
    if (k === eyeDots.length - 1) warnTimer = setTimeout(() => eyes.classList.add('j-warn'), at);
    return at;
  };
  G.hushSay = () => { clearTimeout(sayTimer); say.classList.remove('on'); unwarn(); };

  // ── 패널 위쪽의 낮은 한 줄(등잔 안내 등) ──
  let noteTimer = 0;
  G.note = (line, holdMs) => {
    clearTimeout(noteTimer);
    if (!line) { note.classList.remove('on'); return; }
    note.textContent = String(line);
    note.classList.add('on');
    if (holdMs !== 0) noteTimer = setTimeout(() => note.classList.remove('on'), holdMs || 2400);
  };

  G.pulseChest = () => restart(btnChest, 'j-pulse');
}
