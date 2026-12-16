// 엔진 보조 — 처음 화면과 막 고르기.
import { el, clear, button, putSvg, createScope } from './ui.js';

// 공식 타이틀 《1645, 회화나무가 본 밤》 — 작은 줄은 연도, 큰 줄은 이름.
const TITLE_SMALL = '1645';
const TITLE_LARGE = '회화나무가 본 밤';
const LOCKED = '아직 열리지 않았다';
const ACT_NUM = ['', '제1막', '제2막', '제3막', '제4막', '제5막'];
const TITLE_ART = 'cg_title_key';
// 지어낸 이야기임을 밝히는 한 줄 — 처음 화면 맨 아래(UI 글씨, 느낌표 없음)
const FICTION_NOTE = '그 봄의 죽음과 실록의 몇 줄 말고는 지어낸 이야기입니다.';

export function installTitle(G) {
  const els = G.els;
  const S = () => G.store.data;

  const flavour = () => {
    const d = S();
    const run = G.store.hasRun() ? G.chapterMap[d.chapter] : null;
    if (d.epilogueSeen || d.finished.indexOf('ch5') >= 0) return '닭이 울었다. 회화나무는 아무 말도 하지 않았다. 찻잔은 오래전에 식어 있었다.';
    if (run) return ACT_NUM[run.act] + '의 밤이 등잔 아래 펼쳐진 채로 있다. 차는 그 사이에 식었다.';
    if (d.finished.length) return '밤 하나가 지나갔다. 다음 밤은 아직 접혀 있다.';
    return '사월의 밤은 습했다. 창 밖의 회화나무만이 그 사흘을 다 보았다.';
  };

  const fiveEndings = () => {
    const ch5 = G.chapterMap.ch5;
    if (!ch5) return null;
    const ids = [];
    Object.keys(ch5.nodes || {}).forEach((k) => {
      const n = ch5.nodes[k];
      if (n && n.type === 'ending' && !n.final && n.endingId && ids.indexOf(n.endingId) < 0) ids.push(n.endingId);
    });
    const total = Math.max(1, Math.min(3, ids.length) || 3);
    const seen = Math.min(total, ids.filter((e) => S().endings.indexOf(e) >= 0).length);
    return { seen, total };
  };

  // 지금 펼친 장(처음 메뉴 · 막 고르기)의 수명 — 다른 장을 펼치거나 처음 화면을 떠나면 그 장의 귀가 모두 떨어진다
  let page = null;
  const turnPage = () => {
    if (page) page.dispose();
    const scope = createScope();
    page = scope;
    G.scope.add(() => scope.dispose());
    clear(els.titlePanel);
    return (node, fn) => scope.on(node, 'click', fn);
  };

  const mainMenu = () => {
    const host = els.titlePanel;
    const onTap = turnPage();
    host.classList.remove('j-acts');
    const head = el('div', 'j-title-head');
    head.appendChild(el('div', 'j-title-small', TITLE_SMALL));
    head.appendChild(el('h1', 'j-title-large', TITLE_LARGE));
    head.appendChild(el('p', 'j-title-flavour', flavour()));
    host.appendChild(head);
    const menu = el('div', 'j-title-menu');
    const hasRun = G.store.hasRun() && !!G.chapterMap[S().chapter];
    // 한 번 끝까지 본 뒤: 5막의 마지막 선택(chapter.replayNode)으로 곧장 갈 수 있다
    const last = G.chapters[G.chapters.length - 1];
    const cleared = !!(S().epilogueSeen || (last && S().finished.indexOf(last.id) >= 0));
    const canReplay = !!(cleared && last && last.replayNode && last.nodes[last.replayNode]);
    // 멈춘 자리가 마지막 선택이거나 그 뒤(엔딩 · 에필로그)면 '이어하기'는 본 끝을 다시 펼칠 뿐이다 —
    // 그때(와 이어할 밤이 없을 때)는 '마지막 선택 다시 하기'가 첫 단추, '막 고르기'가 그다음이다
    const atEnd = hasRun && canReplay && S().chapter === last.id && G.pastLastChoice();
    const replayLead = canReplay && (!hasRun || atEnd);
    const fresh = button('j-btn ' + (hasRun || replayLead ? 'j-quiet' : 'j-primary'), '처음부터');
    const startFresh = () => { G.newGame(); };
    onTap(fresh, () => {
      if (!hasRun) { startFresh(); return; }
      G.askConfirm({
        title: '처음부터',
        text: '지금까지의 밤을 덮고 첫 밤으로 돌아간다. 모아 둔 단서와 풀어 둔 것들은 지워진다. 열어 둔 막은 그대로 남는다.',
        yes: '첫 밤으로 돌아간다',
        no: '그만둔다',
        onYes: startFresh,
      });
    });
    let cont = null;
    let again = null;
    if (replayLead) {
      again = button('j-btn j-primary', '마지막 선택 다시 하기');
      menu.appendChild(again);
    }
    if (hasRun && !atEnd) {
      cont = button('j-btn j-primary', '이어하기');
      const m = /^ch(\d)$/.exec(String(G.store.data.chapter || ''));
      if (m) { cont.classList.add('j-btn-stack'); cont.appendChild(el('span', 'j-btn-sub', m[1] + '막, 멈춘 자리에서')); }
      onTap(cont, () => G.resume());
      menu.appendChild(cont);
    }
    const acts = button('j-btn ' + (replayLead ? '' : 'j-quiet'), '막 고르기');
    onTap(acts, actMenu);
    if (replayLead) { menu.appendChild(acts); menu.appendChild(fresh); } else { menu.appendChild(fresh); menu.appendChild(acts); }
    if (canReplay) {
      if (!again) { again = button('j-btn j-quiet', '마지막 선택 다시 하기'); menu.appendChild(again); }
      const replay = () => G.startChapter(last.id, { at: last.replayNode });
      onTap(again, () => {
        // 새 판을 걷는 중이면 멈춘 자리가 사라진다 — 먼저 묻는다
        if (!hasRun || G.pastLastChoice()) { replay(); return; }
        G.askConfirm({
          title: '마지막 선택 다시 하기',
          text: '지금 멈춘 자리를 덮고 마지막 선택 앞으로 간다. 이어하던 밤은 막 고르기에서 막의 처음부터 다시 열 수 있다.',
          yes: '마지막 선택 앞으로',
          no: '그만둔다',
          onYes: replay,
        });
      });
    }
    host.appendChild(menu);
    // 끝까지 본 뒤: 몇 갈래의 끝을 보았는지 — 단추 아래 흐린 한 줄
    const e5 = cleared ? fiveEndings() : null;
    if (e5) host.appendChild(el('p', 'j-title-endings', '기록된 결말 ' + e5.seen + ' / ' + e5.total));
    host.appendChild(el('p', 'j-title-note', FICTION_NOTE));
    G.setStepper(() => {
      if (G.sheetOpen && G.confirmYes) { G.confirmYes(); return; }
      if (replayLead) again.click(); else if (cont) cont.click(); else fresh.click();
    });
  };

  const actMenu = () => {
    const host = els.titlePanel;
    const onTap = turnPage();
    host.classList.add('j-acts');
    host.appendChild(el('div', 'j-acts-head', '막 고르기'));
    const listEl = el('div', 'j-acts-list');
    G.chapters.forEach((ch) => {
      const open = S().unlocked.indexOf(ch.id) >= 0;
      const b = button('j-act' + (open ? '' : ' j-locked'), '');
      b.appendChild(el('span', 'j-act-num', ACT_NUM[ch.act] || ''));
      const mid = el('span', 'j-act-mid');
      mid.appendChild(el('span', 'j-act-title', open ? ch.title : LOCKED));
      mid.appendChild(el('span', 'j-act-sub', open ? ch.subtitle || '' : '앞의 밤이 끝나야 열린다'));
      b.appendChild(mid);
      b.appendChild(el('span', 'j-act-min', open ? '약 ' + (ch.estMinutes || 20) + '분' : ''));
      if (!open) b.setAttribute('aria-disabled', 'true');
      onTap(b, () => {
        if (!open) return;
        const go = () => G.startChapter(ch.id);
        const inThisAct = G.store.hasRun() && S().chapter === ch.id && S().node !== ch.start;
        if (!inThisAct) { go(); return; }
        G.askConfirm({
          title: ACT_NUM[ch.act] + ' · ' + ch.title,
          text: '이 막을 처음부터 다시 연다. 이 막에서 얻은 단서와 풀어 둔 것들은 지워진다.',
          yes: '이 막을 다시 연다',
          no: '그만둔다',
          onYes: go,
        });
      });
      listEl.appendChild(b);
    });
    host.appendChild(listEl);
    const foot = el('div', 'j-acts-foot');
    const e5 = fiveEndings();
    if (e5 && (S().finished.indexOf('ch5') >= 0 || S().epilogueSeen)) {
      foot.appendChild(el('span', 'j-acts-endings', '기록된 결말 ' + e5.seen + ' / ' + e5.total));
    }
    const back = button('j-btn j-quiet', '돌아간다');
    onTap(back, mainMenu);
    foot.appendChild(back);
    host.appendChild(foot);
    G.setStepper(() => back.click());
  };

  G.toTitle = () => {
    G.leaveNode();
    G.closeSheet(true);
    G.setMode('title');
    G.clearStory();
    G.showRecord(null);
    G.setShow(null);
    G.setBust(null);
    if (!G.lamp.on) G.setLamp(true, true);
    try { G.audio.heartbeat(0); G.audio.ambient('night'); } catch (e) { /* 소리 없음 */ }
    // 표제 그림이 납품되어 등록되면 그 그림 한 장, 아니면 어둠 위의 멈춘 자명종
    const keyArt = typeof G.art.hasReal === 'function' && G.art.hasReal(TITLE_ART);
    G.setScene(keyArt ? TITLE_ART : 'bg_darkness', true);
    clear(els.titleArt);
    if (!keyArt) {
      const glow = el('div', 'j-title-glow');
      const art = el('div', 'j-title-clock');
      putSvg(art, G.svg('obj_clock_stopped', { plain: true }), 'contain');
      els.titleArt.appendChild(glow);
      els.titleArt.appendChild(art);
    }
    mainMenu();
  };

  G.showActs = actMenu;
}
