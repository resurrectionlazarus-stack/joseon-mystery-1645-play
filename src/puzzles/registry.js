// 퍼즐 레지스트리 — 공용. type 문자열 → 모듈. 퍼즐 모듈(여섯 개, 약 430KB)은 첫 화면과 함께 받지 않고 처음 쓰일 때 받는다.
export const PUZZLE_FILES = {
  loupe: 'loupe_inspect.js',
  dial: 'clockwork_dial.js',
  scale: 'alchemy_scale.js',
  optics: 'optics_lens.js',
  candle: 'candle_reveal.js',
  deduction: 'deduction_grid.js',
};
export const PUZZLE_TYPES = Object.keys(PUZZLE_FILES);

// 빌드(build_standalone.py)가 이 줄들을 읽어 단일 파일에 함께 담는다 — 파일 이름을 변수로 만들지 않는다.
const LOADERS = {
  loupe: () => import('./loupe_inspect.js'),
  dial: () => import('./clockwork_dial.js'),
  scale: () => import('./alchemy_scale.js'),
  optics: () => import('./optics_lens.js'),
  candle: () => import('./candle_reveal.js'),
  deduction: () => import('./deduction_grid.js'),
};
const RETRY_MS = 500;
const ready = {};    // type → 다 받은 모듈
const pending = {};  // type → 받는 중인 Promise(여럿이 불러도 한 번만 받는다)
const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });

// 이미 받아 둔 모듈, 없으면 null
export function loadedPuzzle(type) {
  return Object.prototype.hasOwnProperty.call(ready, type) ? ready[type] : null;
}

// 모듈을 받는다. 한 번 끊기면 조용히 한 번 더 받아 보고, 그래도 안 되면 거절한다 — 다음에 부르면 처음부터 다시 받는다.
export async function loadPuzzle(type) {
  if (!Object.prototype.hasOwnProperty.call(LOADERS, type)) throw Object.assign(new Error('모르는 퍼즐 타입 ' + type), { unknown: true });
  if (loadedPuzzle(type)) return ready[type];
  if (!pending[type]) {
    const get = LOADERS[type];
    pending[type] = get()
      .catch(() => wait(RETRY_MS).then(get))
      .then((mod) => { ready[type] = mod; return mod; })
      .finally(() => { delete pending[type]; });
  }
  return pending[type];
}
