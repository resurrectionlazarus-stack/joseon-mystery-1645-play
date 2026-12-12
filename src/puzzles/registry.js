// 퍼즐 레지스트리 — 공용. type 문자열 → 모듈.
import * as loupe from './loupe_inspect.js';
import * as dial from './clockwork_dial.js';
import * as scale from './alchemy_scale.js';
import * as optics from './optics_lens.js';
import * as candle from './candle_reveal.js';
import * as deduction from './deduction_grid.js';

export const PUZZLES = { loupe, dial, scale, optics, candle, deduction };

export const PUZZLE_FILES = {
  loupe: 'loupe_inspect.js',
  dial: 'clockwork_dial.js',
  scale: 'alchemy_scale.js',
  optics: 'optics_lens.js',
  candle: 'candle_reveal.js',
  deduction: 'deduction_grid.js',
};
