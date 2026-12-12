// 챕터 레지스트리 — 공용.
import { chapter as ch1 } from './ch1.js';
import { chapter as ch2 } from './ch2.js';
import { chapter as ch3 } from './ch3.js';
import { chapter as ch4 } from './ch4.js';
import { chapter as ch5 } from './ch5.js';

export const CHAPTERS = [ch1, ch2, ch3, ch4, ch5];

export function getChapter(id) {
  return CHAPTERS.find((c) => c.id === id) || null;
}
