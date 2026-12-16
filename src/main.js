// 부트 — 정적 호스팅 진입점. 챕터 데이터와 서비스를 엔진에 꽂는다.
import { CHAPTERS } from './chapters/index.js';
import { GLOSSARY } from './data/glossary.js';
import { loadPuzzle, loadedPuzzle } from './puzzles/registry.js';
import { AudioSynth } from './engine/audio_synth.js';
import { Haptics } from './engine/haptics_bridge.js';
import { AdBridge } from './engine/ad_bridge.js';
import { Art } from './engine/art.js';
import { createGame } from './engine/engine.js';

function boot() {
  const root = document.getElementById('app');
  if (!root || root.dataset.booted) return;
  root.dataset.booted = '1';
  createGame({
    root,
    chapters: CHAPTERS,
    glossary: GLOSSARY,
    loadPuzzle,
    loadedPuzzle,
    audio: AudioSynth,
    haptics: Haptics,
    ads: AdBridge,
    art: Art,
  });
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
}
