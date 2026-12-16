// 엔진 보조 — 저장 상태. localStorage 가 없거나 막혀 있으면 메모리로만 돈다.

export const SAVE_KEY = 'j1645.save.v1';
export const SAVE_VERSION = 1;
export const LOG_CAP = 300;
// 눈(의심)의 칸 수. 이만큼 차면 들킨다(engine.js G.addSus).
export const SUS_MAX = 3;

export function defaultSave() {
  return {
    v: SAVE_VERSION,
    chapter: null,
    node: null,
    flags: {},
    clues: [],
    hubs: {},
    solved: [],
    clean: [],
    unlocked: ['ch1'],
    finished: [],
    endings: [],
    epilogueSeen: false,
    settings: { sound: true, haptics: true, speed: 1 },
    log: [],
    lastSafe: null,
    scene: null,
    ambient: null,
    music: null,
    hints: {},
    timeouts: {},
    snaps: {},
    marks: null,     // 마지막 선택 앞에 섰을 때의 { f: 플래그, c: 단서 } — 처음 화면의 '마지막 선택 다시 하기'가 쓴다
    sus: 0,          // 눈(의심) — 막마다 0에서 시작, SUS_MAX 에 닿으면 들킨다
  };
}

const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const strList = (x) => (Array.isArray(x) ? x.filter((s) => typeof s === 'string') : []);
const uniq = (list) => Array.from(new Set(list));

// 어떤 모양의 값이 들어와도 온전한 저장 객체를 돌려준다(빠진 필드는 기본값).
export function normalizeSave(raw) {
  const d = defaultSave();
  if (!isObj(raw)) return d;
  if (typeof raw.chapter === 'string') d.chapter = raw.chapter;
  if (typeof raw.node === 'string') d.node = raw.node;
  if (isObj(raw.flags)) for (const k of Object.keys(raw.flags)) if (raw.flags[k]) d.flags[k] = true;
  d.clues = uniq(strList(raw.clues));
  if (isObj(raw.hubs)) for (const k of Object.keys(raw.hubs)) d.hubs[k] = uniq(strList(raw.hubs[k]));
  d.solved = uniq(strList(raw.solved));
  d.clean = uniq(strList(raw.clean));
  d.unlocked = uniq(['ch1'].concat(strList(raw.unlocked)));
  d.finished = uniq(strList(raw.finished));
  d.endings = uniq(strList(raw.endings));
  d.epilogueSeen = !!raw.epilogueSeen;
  if (isObj(raw.settings)) {
    d.settings.sound = raw.settings.sound !== false;
    d.settings.haptics = raw.settings.haptics !== false;
    const sp = Number(raw.settings.speed);
    d.settings.speed = sp === 0 || sp === 1 || sp === 2 ? sp : 1;
  }
  if (Array.isArray(raw.log)) {
    d.log = raw.log.filter((e) => isObj(e) && typeof e.t === 'string').slice(-LOG_CAP)
      .map((e) => ({ k: typeof e.k === 'string' ? e.k : 'n', s: typeof e.s === 'string' ? e.s : '', t: e.t }));
  }
  if (typeof raw.lastSafe === 'string') d.lastSafe = raw.lastSafe;
  if (typeof raw.scene === 'string') d.scene = raw.scene;
  if (typeof raw.ambient === 'string') d.ambient = raw.ambient;
  if (typeof raw.music === 'string') d.music = raw.music;
  if (isObj(raw.hints)) for (const k of Object.keys(raw.hints)) if (raw.hints[k]) d.hints[k] = true;
  if (isObj(raw.timeouts)) for (const k of Object.keys(raw.timeouts)) d.timeouts[k] = Math.max(0, Math.min(8, Number(raw.timeouts[k]) || 0));
  if (isObj(raw.snaps)) {
    for (const k of Object.keys(raw.snaps)) {
      const s = raw.snaps[k];
      if (!isObj(s)) continue;
      const hubs = {};
      if (isObj(s.h)) for (const hk of Object.keys(s.h)) hubs[hk] = uniq(strList(s.h[hk]));
      d.snaps[k] = { f: uniq(strList(s.f)), h: hubs, s: Math.max(0, Math.min(SUS_MAX, Math.round(Number(s.s) || 0))) };
    }
  }
  if (isObj(raw.marks)) d.marks = { f: uniq(strList(raw.marks.f)), c: uniq(strList(raw.marks.c)) };
  d.sus = Math.max(0, Math.min(SUS_MAX, Math.round(Number(raw.sus) || 0)));
  return d;
}

export function createStore() {
  let memory = null;
  let storageOk = true;
  const read = () => {
    try {
      const raw = window.localStorage.getItem(SAVE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      storageOk = false;
      return memory ? JSON.parse(memory) : null;
    }
  };
  const store = {
    data: defaultSave(),
    get storageOk() { return storageOk; },
    load() {
      let raw = null;
      try { raw = read(); } catch (e) { raw = null; }
      store.data = normalizeSave(raw);
      return store.data;
    },
    save() {
      let json = '';
      try { json = JSON.stringify(store.data); } catch (e) { return false; }
      memory = json;
      try {
        window.localStorage.setItem(SAVE_KEY, json);
        return true;
      } catch (e) {
        storageOk = false;
        return false;
      }
    },
    copy() {
      try { return JSON.parse(JSON.stringify(store.data)); } catch (e) { return defaultSave(); }
    },
    hasRun() {
      return typeof store.data.chapter === 'string' && typeof store.data.node === 'string';
    },
  };
  return store;
}

// COND = { flags?, notFlags?, any?, clues? }
export function testCond(cond, data) {
  if (!cond || typeof cond !== 'object') return true;
  const flags = data.flags || {};
  const clues = data.clues || [];
  if (Array.isArray(cond.flags) && !cond.flags.every((f) => !!flags[f])) return false;
  if (Array.isArray(cond.notFlags) && cond.notFlags.some((f) => !!flags[f])) return false;
  if (Array.isArray(cond.any) && cond.any.length && !cond.any.some((f) => !!flags[f])) return false;
  if (Array.isArray(cond.clues) && !cond.clues.every((c) => clues.indexOf(c) >= 0)) return false;
  return true;
}

// 한 막이 켜는 플래그 전부(노드 set, 선택지 set, setIfClean, 퍼즐 보상).
export function chapterFlags(chapter) {
  const out = new Set();
  const add = (list) => { if (Array.isArray(list)) list.forEach((f) => { if (typeof f === 'string') out.add(f); }); };
  const nodes = (chapter && chapter.nodes) || {};
  for (const id of Object.keys(nodes)) {
    const n = nodes[id] || {};
    add(n.set); add(n.setIfClean);
    if (Array.isArray(n.choices)) n.choices.forEach((c) => add(c && c.set));
  }
  const puzzles = (chapter && chapter.puzzles) || {};
  for (const id of Object.keys(puzzles)) {
    const r = puzzles[id] && puzzles[id].reward;
    if (r) add(r.flags);
  }
  return out;
}
