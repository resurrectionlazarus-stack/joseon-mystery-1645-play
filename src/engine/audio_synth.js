// 절차적 음향 합성 — docs/CONTRACT.md §7.1
// 외부 음원 파일 없이 Web Audio API 로 모든 소리를 그 자리에서 만든다.
//
// 신호 경로
//   [효과음 | 배경 | 심장] 버스 → 마스터 → 컴프레서 → 보정 게인 → 소프트 클립 → 출력
//   잔향(절차 생성 임펄스) 은 효과음에서 조금씩 덜어 마스터로 되돌린다.
//
// 지키는 것
//   · 모듈 최상위에서 window / AudioContext 를 만지지 않는다(Node 에서 불러도 안전).
//   · AudioContext 는 첫 터치의 unlock() 안에서 만든다. unlock() 은 몇 번을 불러도 된다.
//   · 모르는 이름, 잠금 해제 전 호출, AudioContext 가 없는 환경은 조용히 넘긴다. 예외를 밖으로 던지지 않는다.
//   · 조용한 밤의 음량. 어떤 조합에서도 출력은 1.0 을 넘지 않는다(끝단 소프트 클립이 0.88 에서 막는다).

export const AudioSynth = (() => {
  const SFX_NAMES = ['tick', 'tock', 'gear', 'paper', 'creak', 'lock', 'unlock', 'sting', 'thud', 'footstep',
    'cough', 'blow', 'drop', 'scratch', 'chime', 'rooster', 'success', 'fail', 'flame', 'glass', 'bell', 'seal',
    'water', 'knock', 'brush', 'press', 'blood'];
  const AMBIENT_NAMES = ['rain', 'night', 'clock', 'wind', 'dawn', 'room'];

  const TAU = Math.PI * 2;
  const LOOKAHEAD = 0.45;        // 초. 오디오 시계 기준으로 이만큼 앞까지 미리 예약한다
  const PUMP_MS = 80;            // 예약 펌프 주기
  const XFADE = 1.2;             // 배경 교차 페이드(초)
  const MAX_VOICES = 56;         // 동시 원샷 상한(과부하 방지)
  const COMP_TRIM = 0.62;        // 컴프레서 자동 메이크업을 되돌려 작은 소리의 이득을 1 로 맞춘다

  const noop = () => {};
  const rnd = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

  // 상태. '바라는 상태'(want*) 와 실제 재생을 나눠 둔다:
  // 잠금 해제 전이나 꺼진 동안 요청된 배경·심장 박동은 조건이 갖춰지는 즉시 시작된다.
  const S = {
    G: null, enabled: true, volume: 0.8, ducked: false,
    unlocked: false, unlockAt: 0, primed: false,
    wantAmbient: null, wantBpm: 0,
    bed: null, heart: null, patrols: [],
    timer: 0, warm: 0, last: {}, bufs: {},
  };

  // 녹음 효과음 — ./assets/audio/sfx/sfx_{name}.mp3. 음악 · 보이스처럼 <audio> 하나를 첫 터치(unlock)에서 만들어 깨워 두고
  // (iOS 는 터치 안에서 한 번 울린 <audio> 만 나중에 스스로 울 수 있다) G.sfx 에 묶는다 — 끄기 · 음량 · 압축기가 그대로 먹는다.
  // 아직 다 받지 못했거나 파일이 없으면(단일 파일 프리뷰 등) fallback 합성음이 대신 운다.
  // hushAmb: 울리는 순간 배경 소리(시계 · 비 …)를 끊었다가 그 초만큼 지나 천천히 되살린다 — 세상이 멎는 한 박자.
  const SFX_DIR = './assets/audio/sfx/sfx_';
  const CLIPS = {
    // 콜드 오픈 「검은 피」: 멀리서 닫히는 문의 먹먹한 쿵 · 찻잔이 반 바퀴 구른다 · 마지막 날숨 한 번(실제 녹음을 섞은 것)
    blood: { fallback: 'sting', gain: 0.8, hushAmb: 4.2 },
  };
  const CL = {};   // name → { el, g, ready, missing, blessed }

  // 배경 음악(BGM) — ./assets/audio/bgm/{id}.m4a. 효과음 · 배경 소리 위에 얹히는 한 겹.
  const BGM_DIR = './assets/audio/bgm/';
  const MUSIC_GAIN = 0.42;
  const M = { want: null, fade: 1.6, deck: [], cur: null, pos: {}, missing: {} };

  const hasWindow = () => typeof window !== 'undefined' && typeof document !== 'undefined';
  const isHidden = () => hasWindow() && document.hidden === true;
  const nowMs = () => Date.now();

  // ────────────────────────────────────────────────────────────────────────────
  // 버퍼(잡음 · 클릭 · 줄 · 잔향) — 샘플레이트별로 한 번만 만든다
  // ────────────────────────────────────────────────────────────────────────────

  function fadeTail(d, sr, sec) {
    const n = Math.min(d.length, Math.floor(sr * sec));
    for (let i = 0; i < n; i++) d[d.length - 1 - i] *= i / n;
  }

  function normalize(d, peakTo) {
    let p = 0;
    for (let i = 0; i < d.length; i++) { const a = d[i] < 0 ? -d[i] : d[i]; if (a > p) p = a; }
    if (p > 0) { const k = peakTo / p; for (let i = 0; i < d.length; i++) d[i] *= k; }
  }

  // 이음매 없는 루프: 끝을 넘어 이어지는 꼬리를 머리에 겹쳐 섞는다
  function seamless(gen, n, f) {
    const raw = gen(n + f), d = new Float32Array(n);
    for (let i = 0; i < n; i++) d[i] = raw[i];
    for (let i = 0; i < f; i++) { const x = i / f; d[i] = raw[i] * Math.sqrt(x) + raw[n + i] * Math.sqrt(1 - x); }
    return d;
  }

  function pinkArray(n) {
    const d = new Float32Array(n);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < n; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
      d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
    }
    return d;
  }

  // 짧은 금속성 클릭(시계 탈진기, 톱니 멈춤쇠, 자물쇠 걸쇠): 감쇠하는 모드 몇 개 + 아주 짧은 잡음
  function clickBuffer(G, spec) {
    const sr = G.sr, n = Math.ceil(spec.dur * sr), buf = G.ctx.createBuffer(1, n, sr), d = buf.getChannelData(0);
    const rise = Math.max(1, Math.floor(0.00025 * sr));
    for (const hit of spec.hits) {
      const i0 = Math.floor(hit.at * sr);
      for (const m of spec.modes) {
        const w = TAU * m[0] / sr, ph = Math.random() * TAU, tauN = m[2] * sr;
        for (let i = i0; i < n; i++) {
          const k = i - i0;
          d[i] += hit.amp * m[1] * Math.exp(-k / tauN) * Math.sin(w * k + ph) * (k < rise ? k / rise : 1);
        }
      }
      const nn = Math.min(n, i0 + Math.floor(0.012 * sr)), tauN = spec.noiseTau * sr;
      let prev = 0;
      for (let i = i0; i < nn; i++) {
        const w = Math.random() * 2 - 1;
        d[i] += hit.amp * spec.noise * (w - prev) * 0.5 * Math.exp(-(i - i0) / tauN);
        prev = w;
      }
    }
    normalize(d, 0.95);
    fadeTail(d, sr, 0.003);
    return buf;
  }

  // 뜯는 줄(확장 카플러스-스트롱): 술대로 내리친 굵은 명주실의 어둡고 긴 여음.
  // p.bend(t) 는 센트 단위 음높이 변화(농현·퇴성).
  function stringBuffer(G, f0, dur, p) {
    const sr = G.sr, n = Math.floor(dur * sr), buf = G.ctx.createBuffer(1, n, sr), out = buf.getChannelData(0);
    const N = sr / f0, L = Math.ceil(N * 1.12) + 8, line = new Float32Array(L);
    const Ni = Math.floor(N), exc = new Float32Array(Ni);
    let lp = 0, mean = 0;
    for (let i = 0; i < Ni; i++) { lp += p.bright * ((Math.random() * 2 - 1) - lp); exc[i] = lp; mean += lp; }
    mean /= Ni;
    const off = Math.max(1, Math.round(p.pos * Ni));           // 뜯는 자리(줄 길이에 대한 비)
    const shaped = new Float32Array(Ni);
    for (let i = 0; i < Ni; i++) shaped[i] = exc[i] - exc[(i - off + Ni) % Ni];
    const lag = (1 - p.damp) / p.damp;                          // 루프 필터의 지연만큼 줄을 줄여 음높이를 맞춘다
    let w = 0, s1 = 0;
    for (let i = 0; i < n; i++) {
      const d = N * Math.pow(2, -p.bend(i / sr) / 1200) - lag;
      let rp = w - d; if (rp < 0) rp += L;
      const i0 = Math.floor(rp), fr = rp - i0;
      const a = line[i0 % L], b = line[(i0 + 1) % L];
      s1 += p.damp * (a + (b - a) * fr - s1);
      const v = (i < Ni ? shaped[i] : 0) + s1 * p.rho;
      line[w] = v; w = w + 1 === L ? 0 : w + 1;
      out[i] = v;
    }
    normalize(out, 0.95);
    fadeTail(out, sr, 0.12);
    return buf;
  }

  const BUFGEN = {
    white(G) {
      const n = Math.floor(G.sr * 2), buf = G.ctx.createBuffer(1, n, G.sr), d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
      return buf;
    },
    pink(G) {
      const n = Math.floor(G.sr * 5), f = Math.floor(G.sr * 0.25), buf = G.ctx.createBuffer(2, n, G.sr);
      for (let c = 0; c < 2; c++) buf.getChannelData(c).set(seamless(pinkArray, n, f));
      return buf;
    },
    // 낱낱의 빗방울: 드문드문 흩어진 작은 충격들
    patter(G) {
      const n = Math.floor(G.sr * 4), buf = G.ctx.createBuffer(2, n, G.sr), rate = 85 / G.sr;
      for (let c = 0; c < 2; c++) {
        const d = buf.getChannelData(c);
        for (let i = 0; i < n - 4; i++) {
          if (Math.random() < rate) {
            const a = Math.pow(Math.random(), 3) * (Math.random() < 0.5 ? -1 : 1);
            d[i] += a; d[i + 1] -= a * 0.6; d[i + 2] += a * 0.25;
          }
        }
      }
      return buf;
    },
    // 잔향 임펄스: 마루와 흙벽의 짧고 어두운 울림
    ir(G) {
      const sr = G.sr, n = Math.floor(sr * 1.7), buf = G.ctx.createBuffer(2, n, sr), pre = Math.floor(sr * 0.012);
      for (let c = 0; c < 2; c++) {
        const d = buf.getChannelData(c);
        let lp = 0;
        for (let i = pre; i < n; i++) {
          const t = (i - pre) / sr;
          lp += (0.5 * Math.exp(-t / 0.45) + 0.05) * ((Math.random() * 2 - 1) - lp);
          d[i] = lp * Math.exp(-t / 0.3) * Math.min(1, t / 0.004);
        }
        fadeTail(d, sr, 0.1);
      }
      return buf;
    },
    tick: (G) => clickBuffer(G, { dur: 0.07, noise: 0.9, noiseTau: 0.0009,
      hits: [{ at: 0, amp: 0.4 }, { at: 0.0115, amp: 1 }],
      modes: [[3150, 1, 0.0042], [4630, 0.7, 0.003], [6480, 0.45, 0.002], [9100, 0.2, 0.0012]] }),
    tock: (G) => clickBuffer(G, { dur: 0.08, noise: 0.8, noiseTau: 0.001,
      hits: [{ at: 0, amp: 0.45 }, { at: 0.0135, amp: 1 }],
      modes: [[2380, 1, 0.0052], [3520, 0.65, 0.0036], [5150, 0.35, 0.0024], [1160, 0.35, 0.008]] }),
    pawl: (G) => clickBuffer(G, { dur: 0.09, noise: 1, noiseTau: 0.0012,
      hits: [{ at: 0, amp: 1 }],
      modes: [[1650, 1, 0.006], [2480, 0.7, 0.0045], [3900, 0.5, 0.003], [6100, 0.25, 0.0018], [540, 0.5, 0.01]] }),
    clack: (G) => clickBuffer(G, { dur: 0.24, noise: 1, noiseTau: 0.002,
      hits: [{ at: 0, amp: 1 }, { at: 0.006, amp: 0.5 }],
      modes: [[640, 0.9, 0.03], [1510, 1, 0.022], [2380, 0.7, 0.015], [3350, 0.5, 0.01], [4870, 0.3, 0.006], [172, 0.8, 0.028]] }),
    // 거문고의 낮은 두 줄. 증4도(C2 · F♯2) — 뒤집히는 순간의 불협화음
    strA: (G) => stringBuffer(G, 65.41, 4.4, { bright: 0.42, pos: 0.13, rho: 0.9745, damp: 0.52,
      bend: (t) => 16 * Math.exp(-t / 0.09) - 12 * (1 - Math.exp(-t / 1.6)) }),
    strB: (G) => stringBuffer(G, 92.5, 4.0, { bright: 0.5, pos: 0.11, rho: 0.977, damp: 0.55,
      bend: (t) => {
        const fadeIn = clamp((t - 0.25) / 0.65, 0, 1), fadeOut = Math.exp(-Math.max(0, t - 1) / 1.4);
        return 34 * Math.exp(-t / 0.12) + 24 * fadeIn * fadeOut * Math.sin(TAU * 4.7 * t);
      } }),
  };

  function getBuf(G, name) {
    const bank = S.bufs[G.sr] || (S.bufs[G.sr] = {});
    return bank[name] || (bank[name] = BUFGEN[name](G));
  }

  // ────────────────────────────────────────────────────────────────────────────
  // 그래프
  // ────────────────────────────────────────────────────────────────────────────

  function softClipCurve() {
    const n = 2049, c = new Float32Array(n), knee = 0.62, span = 0.3;
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1, a = Math.abs(x);
      const y = a <= knee ? a : knee + span * Math.tanh((a - knee) / span);
      c[i] = x < 0 ? -y : y;
    }
    return c;
  }

  function buildGraph(ctx) {
    const G = { ctx, sr: ctx.sampleRate, voices: new Set(), tap: null, tapData: null };
    const gain = (v) => { const g = ctx.createGain(); g.gain.value = v; return g; };
    G.sfx = gain(0.9); G.amb = gain(0.8); G.hb = gain(0.9);
    G.master = gain(1);
    G.comp = ctx.createDynamicsCompressor();
    G.comp.threshold.value = -16; G.comp.knee.value = 10; G.comp.ratio.value = 3.5;
    G.comp.attack.value = 0.006; G.comp.release.value = 0.24;
    G.trim = gain(COMP_TRIM);
    G.clip = ctx.createWaveShaper(); G.clip.curve = softClipCurve();
    G.mus = gain(MUSIC_GAIN);
    // 숏 보이스는 압축기를 거치지 않는다(납품 때 맞춘 음량 그대로). 켬/끔 · 음량 · 광고 숨죽임은 이 이득이 따른다.
    G.vo = gain(0); G.vo.connect(ctx.destination);
    // 대사가 나는 동안 음악 · 배경 소리를 낮추는 한 겹(hush 가 만지는 G.amb · G.mus 이득과 따로 논다)
    G.ambDuck = gain(1); G.musDuck = gain(1);
    G.amb.connect(G.ambDuck); G.ambDuck.connect(G.master); G.mus.connect(G.musDuck); G.musDuck.connect(G.master);
    G.sfx.connect(G.master); G.hb.connect(G.master);
    G.master.connect(G.comp); G.comp.connect(G.trim); G.trim.connect(G.clip); G.clip.connect(ctx.destination);
    G.revIn = gain(1); G.rev = ctx.createConvolver(); G.revOut = gain(0.5);
    G.rev.buffer = getBuf(G, 'ir');
    G.revIn.connect(G.rev); G.rev.connect(G.revOut); G.revOut.connect(G.master);
    return G;
  }

  // ────────────────────────────────────────────────────────────────────────────
  // 원샷 보이스 도구 — 모든 소스가 끝나면 노드를 끊어 정리한다
  // ────────────────────────────────────────────────────────────────────────────

  function voice(G, o, d) {
    const ctx = G.ctx, opt = o || {};
    const V = { G, ctx, nodes: [], srcs: [], live: 0, dead: false, out: ctx.createGain() };
    V.level = (d.gain == null ? 1 : d.gain) * (opt.gain == null ? 1 : opt.gain);
    V.out.gain.value = V.level;
    V.nodes.push(V.out);
    let tail = V.out;
    const lp = opt.lp || d.lp, hp = d.hp, pan = opt.pan != null ? opt.pan : d.pan, rev = opt.rev != null ? opt.rev : d.rev;
    if (lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; f.Q.value = 0.6; tail.connect(f); V.nodes.push(f); tail = f; }
    if (hp) { const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = hp; f.Q.value = 0.6; tail.connect(f); V.nodes.push(f); tail = f; }
    if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); tail.connect(p); V.nodes.push(p); tail = p; }
    tail.connect(opt.dest || G.sfx);
    if (rev > 0) { const s = ctx.createGain(); s.gain.value = rev; tail.connect(s); s.connect(G.revIn); V.nodes.push(s); }
    G.voices.add(V);
    return V;
  }

  function endVoice(V) {
    if (V.dead) return;
    V.dead = true;
    for (const n of V.nodes) { try { n.disconnect(); } catch (e) { /* 이미 끊김 */ } }
    V.nodes.length = 0; V.srcs.length = 0;
    V.G.voices.delete(V);
  }

  function killVoice(V, t) {
    if (V.dead) return;
    try { V.out.gain.cancelScheduledValues(t); V.out.gain.setTargetAtTime(0, t, 0.03); } catch (e) { /* 무시 */ }
    for (const s of V.srcs) { try { s.stop(t + 0.2); } catch (e) { /* 무시 */ } }
  }

  function startSrc(V, src, t0, t1, offset) {
    V.nodes.push(src); V.srcs.push(src); V.live += 1;
    src.onended = () => { V.live -= 1; if (V.live <= 0) endVoice(V); };
    if (offset != null) src.start(t0, offset); else src.start(t0);
    if (t1 != null) src.stop(t1);
    return src;
  }

  function vOsc(V, type, f, t0, t1) {
    const o = V.ctx.createOscillator(); o.type = type; o.frequency.value = f;
    return startSrc(V, o, t0, t1);
  }
  function vNoise(V, kind, t0, t1) {
    const s = V.ctx.createBufferSource(), b = getBuf(V.G, kind);
    s.buffer = b; s.loop = true;
    return startSrc(V, s, t0, t1, Math.random() * (b.duration - 0.1));
  }
  function vBuf(V, name, t0, rate) {
    const s = V.ctx.createBufferSource(); s.buffer = getBuf(V.G, name);
    if (rate) s.playbackRate.value = rate;
    return startSrc(V, s, t0, null);
  }
  function vGain(V, v) { const g = V.ctx.createGain(); g.gain.value = v; V.nodes.push(g); return g; }
  function vBq(V, type, f, q, db) {
    const b = V.ctx.createBiquadFilter(); b.type = type; b.frequency.value = f;
    if (q != null) b.Q.value = q;
    if (db != null) b.gain.value = db;
    V.nodes.push(b); return b;
  }
  function chain() {
    for (let i = 0; i < arguments.length - 1; i++) arguments[i].connect(arguments[i + 1]);
    return arguments[arguments.length - 1];
  }

  // 엔벌로프
  function envAD(p, t, peak, attack, tc) { p.setValueAtTime(0, t); p.linearRampToValueAtTime(peak, t + attack); p.setTargetAtTime(0, t + attack, tc); }
  function sweep(p, t, a, b, dur) { p.setValueAtTime(a, t); p.exponentialRampToValueAtTime(b, t + dur); }
  function line(p, t, pts) { p.setValueAtTime(pts[0][1], t + pts[0][0]); for (let i = 1; i < pts.length; i++) p.linearRampToValueAtTime(pts[i][1], t + pts[i][0]); }
  function jag(n, shape, rough) {     // 양 끝이 0 인 거친 곡선
    const c = new Float32Array(n);
    for (let i = 1; i < n - 1; i++) c[i] = shape(i / (n - 1)) * (1 - rough + rough * Math.random());
    return c;
  }
  function fadeEnd(V, tEnd, dur) { V.out.gain.setValueAtTime(V.level, tEnd - dur); V.out.gain.linearRampToValueAtTime(0, tEnd); }

  // 공용 조각: 음높이가 떨어지는 낮은 울림 / 걸러진 잡음 한 줌 / 감쇠하는 배음 하나
  function thump(V, t, f0, f1, dur, level, type) {
    const o = vOsc(V, type || 'sine', f0, t, t + dur * 1.5 + 0.03);
    sweep(o.frequency, t, f0, f1, dur * 0.7);
    const g = vGain(V, 0); envAD(g.gain, t, level, 0.004, dur / 4.5);
    chain(o, g, V.out);
  }
  function burst(V, t, dur, level, ftype, f, q, kind) {
    const n = vNoise(V, kind || 'white', t, t + dur * 1.5 + 0.02);
    const b = vBq(V, ftype, f, q), g = vGain(V, 0);
    envAD(g.gain, t, level, 0.0015, dur / 4.5);
    chain(n, b, g, V.out);
    return b;
  }
  function partial(V, t, f, level, tc, attack) {
    const o = vOsc(V, 'sine', f, t, t + tc * 7 + 0.05), g = vGain(V, 0);
    envAD(g.gain, t, level, attack || 0.002, tc);
    chain(o, g, V.out);
  }

  // ────────────────────────────────────────────────────────────────────────────
  // 효과음 26종 — fn(G, t, o)   o: { dest, gain, pan, rev, lp, … }
  // ────────────────────────────────────────────────────────────────────────────

  function escapement(G, t, o, name, level) {
    const V = voice(G, o, { gain: level * rnd(0.92, 1.05), rev: 0.05 });
    chain(vBuf(V, name, t, rnd(0.985, 1.015)), V.out);
  }

  function clack(V, t, rate, level) {
    const g = vGain(V, level);
    chain(vBuf(V, 'clack', t, rate), g, V.out);
    thump(V, t, 170 * rate, 95 * rate, 0.06, level * 0.5);
  }

  const VOICES = {
    // 황동 회중시계의 탈진기. 아주 짧은 두 겹 클릭. tock 이 조금 낮고 둥글다
    tick(G, t, o) { escapement(G, t, o, 'tick', 0.3); },
    tock(G, t, o) { escapement(G, t, o, 'tock', 0.27); },

    // 톱니 멈춤쇠가 이 네 개를 넘는다. 감길수록 조금씩 높아진다
    gear(G, t, o) {
      const V = voice(G, o, { gain: 0.34, rev: 0.06 });
      let w = t;
      for (let i = 0; i < 4; i++) {
        const g = vGain(V, 0.62 + i * 0.12);
        chain(vBuf(V, 'pawl', w, 0.96 + i * 0.045 + rnd(-0.01, 0.01)), g, V.out);
        w += 0.064 - i * 0.004 + rnd(-0.004, 0.004);
      }
      const n = vNoise(V, 'white', t, t + 0.3), bp = vBq(V, 'bandpass', 950, 1.4), g = vGain(V, 0);
      g.gain.setValueCurveAtTime(jag(12, (x) => Math.sin(Math.PI * x), 0.3), t, 0.27);
      chain(n, bp, vGain(V, 0.05), g, V.out);
    },

    // 한지 한 장을 넘긴다. 서양 종이보다 무르고 섬유질이다
    paper(G, t, o) {
      const V = voice(G, o, { gain: 1.25, rev: 0.06 });
      const dur = rnd(0.17, 0.21);
      const n = vNoise(V, 'pink', t, t + dur + 0.05), bp = vBq(V, 'bandpass', 900, 0.7), lp = vBq(V, 'lowpass', 5200, 0.5), g = vGain(V, 0);
      line(bp.frequency, t, [[0, 800], [dur * 0.45, 2900], [dur, 1500]]);
      g.gain.setValueCurveAtTime(jag(28, (x) => Math.pow(Math.sin(Math.PI * Math.pow(x, 0.8)), 1.2), 0.3), t, dur);
      chain(n, bp, lp, g, V.out);
      burst(V, t + dur * 0.72, 0.03, 0.035, 'highpass', 3200, 0.5);
    },

    // 마루가 삐걱인다. 붙었다 미끄러지는 마찰 — 느리게 흔들리는 톱니파를 좁은 공명에 통과시킨다
    creak(G, t, o) {
      const V = voice(G, o, { gain: 0.5, rev: 0.2 });
      const dur = rnd(0.52, 0.78), pts = 14, curve = new Float32Array(pts);
      let f = rnd(68, 86);
      for (let i = 0; i < pts; i++) { f = clamp(f * rnd(0.93, 1.13), 55, 150); curve[i] = f * (1 + 0.45 * i / (pts - 1)); }
      const osc = vOsc(V, 'sawtooth', curve[0], t, t + dur + 0.05);
      osc.frequency.setValueCurveAtTime(curve, t, dur);
      const g = vGain(V, 0);
      g.gain.setValueCurveAtTime(jag(22, (x) => Math.sin(Math.PI * Math.pow(x, 0.7)), 0.45), t, dur);
      chain(osc, vBq(V, 'bandpass', rnd(380, 470), 7), g);
      chain(osc, vBq(V, 'bandpass', rnd(980, 1250), 9), vGain(V, 0.6), g);
      chain(osc, vBq(V, 'bandpass', rnd(2100, 2600), 6), vGain(V, 0.2), g);
      g.connect(V.out);
    },

    // 자물쇠: 쇠가 두 번 맞물린다. 잠길 때는 둔하게 끝나고, 열릴 때는 작은 울림이 남는다
    lock(G, t, o) {
      const V = voice(G, o, { gain: 0.36, rev: 0.1 });
      clack(V, t, 1.07, 0.7);
      clack(V, t + 0.115, 0.84, 1);
    },
    unlock(G, t, o) {
      const V = voice(G, o, { gain: 0.36, rev: 0.14 });
      clack(V, t, 0.88, 0.9);
      clack(V, t + 0.095, 1.13, 0.75);
      partial(V, t + 0.1, 1975, 0.1, 0.05);
      partial(V, t + 0.1, 2790, 0.09, 0.045);
      partial(V, t + 0.1, 4441, 0.05, 0.035);
    },

    // 거문고 스팅. 술대가 복판을 치고, 낮은 두 줄이 증4도로 어긋난 채 길고 어둡게 남는다
    sting(G, t, o) {
      const V = voice(G, o, { gain: 0.5, rev: 0.32 });
      const body = vBq(V, 'peaking', 185, 1.1, 5), wood = vBq(V, 'peaking', 540, 1.4, 3.5), dark = vBq(V, 'lowpass', 3400, 0.5);
      dark.frequency.setValueAtTime(3400, t); dark.frequency.setTargetAtTime(950, t + 0.3, 1.1);
      chain(vBuf(V, 'strA', t), vGain(V, 0.9), body);
      chain(vBuf(V, 'strB', t + 0.085), vGain(V, 0.72), body);
      chain(body, wood, dark, V.out);
      burst(V, t, 0.014, 0.5, 'bandpass', 1700, 1.2);
      burst(V, t + 0.085, 0.012, 0.32, 'bandpass', 2100, 1.2);
      thump(V, t, 150, 62, 0.12, 0.6);
      // 단2도 그림자 — 낮은 곳에서 천천히 맥놀이친다
      const sg = vGain(V, 0);
      sg.gain.setValueAtTime(0, t); sg.gain.setTargetAtTime(0.2, t + 0.05, 0.22); sg.gain.setTargetAtTime(0, t + 1.1, 0.95);
      chain(vOsc(V, 'sine', 65.41, t, t + 4.6), sg);
      chain(vOsc(V, 'sine', 69.3, t, t + 4.6), sg);
      chain(vOsc(V, 'triangle', 130.81, t, t + 4.6), vGain(V, 0.35), sg);
      chain(vOsc(V, 'triangle', 138.59, t, t + 4.6), vGain(V, 0.3), sg);
      sg.connect(V.out);
      fadeEnd(V, t + 4.55, 0.35);
    },

    // 무거운 것이 마루에 떨어진다
    thud(G, t, o) {
      const V = voice(G, o, { gain: 0.6, rev: 0.2 });
      thump(V, t, 98, 40, 0.24, 1);
      thump(V, t, 190, 90, 0.08, 0.3, 'triangle');
      burst(V, t, 0.07, 2.2, 'lowpass', 320, 0.7, 'pink');
      burst(V, t, 0.015, 0.06, 'bandpass', 1200, 1);
    },

    // 무른 신발 한 걸음. 뒤꿈치의 낮은 울림, 흙 알갱이, 조금 늦은 앞꿈치
    footstep(G, t, o) {
      const k = o && o.alt ? 0.93 : 1;
      const V = voice(G, o, { gain: 0.42, rev: 0.16 });
      thump(V, t, 118 * k, 62 * k, 0.085, 0.9);
      burst(V, t, 0.05, 1.6, 'lowpass', 420, 0.7, 'pink');
      burst(V, t + 0.012, 0.04, 0.1, 'bandpass', rnd(2200, 3400), 0.9);
      thump(V, t + 0.07, 92 * k, 60 * k, 0.05, 0.22);
      burst(V, t + 0.07, 0.05, 0.05, 'bandpass', 1700, 0.8);
    },

    // 마른기침 두 번. 벽 너머에서 들린다
    cough(G, t, o) {
      const V = voice(G, o, { gain: 0.55, rev: 0.24, lp: 4200 });
      const hack = (t0, lvl, k) => {
        const dur = 0.17, n = vNoise(V, 'white', t0, t0 + dur + 0.04), g = vGain(V, 0);
        g.gain.setValueCurveAtTime(new Float32Array([0, lvl, lvl * 0.55, lvl * 0.3, lvl * 0.42, lvl * 0.2, lvl * 0.08, 0]), t0, dur);
        const f1 = vBq(V, 'bandpass', 700 * k, 2.4), f2 = vBq(V, 'bandpass', 1280 * k, 3), f3 = vBq(V, 'bandpass', 2550 * k, 3.5);
        sweep(f1.frequency, t0, 760 * k, 540 * k, dur);
        chain(n, f1, vGain(V, 0.9), g); chain(n, f2, g); chain(n, f3, vGain(V, 0.5), g);
        chain(n, vBq(V, 'highpass', 3600, 0.6), vGain(V, 0.06), g);
        const vo = vOsc(V, 'sawtooth', 138 * k, t0, t0 + 0.16), vg = vGain(V, 0);
        sweep(vo.frequency, t0, 138 * k, 92 * k, 0.13);
        line(vg.gain, t0, [[0, 0], [0.022, lvl * 0.16], [0.13, 0]]);
        chain(vo, vg, f1); vg.connect(f2);
        g.connect(V.out);
      };
      hack(t, 1, 1);
      hack(t + 0.23, 0.78, 0.93);
    },

    // 등잔을 불어 끈다. 입술의 짧은 바람, 부푸는 숨, 꺼지는 심지
    blow(G, t, o) {
      const V = voice(G, o, { gain: 0.9, rev: 0.05 });
      const n = vNoise(V, 'pink', t, t + 0.5), bp = vBq(V, 'bandpass', 750, 0.6), lp = vBq(V, 'lowpass', 5200, 0.5), g = vGain(V, 0);
      sweep(lp.frequency, t, 5200, 420, 0.43);
      g.gain.setValueCurveAtTime(new Float32Array([0, 0.7, 1, 0.85, 0.6, 0.38, 0.2, 0.08, 0]), t, 0.46);
      chain(n, bp, lp, g, V.out);
      const h = vNoise(V, 'white', t, t + 0.14), hg = vGain(V, 0);
      line(hg.gain, t, [[0, 0], [0.02, 0.05], [0.12, 0]]);
      chain(h, vBq(V, 'highpass', 3800, 0.6), hg, V.out);
      thump(V, t + 0.3, 92, 48, 0.07, 0.05);
    },

    // 물 위에 떨어진 한 방울(이야기의 '한 방울' · 퍼즐). 낮게 떨어지는 둥근 점, 그리고 잔물의 되튐은 잡음으로 —
    // 되튐을 높은 순음으로 내면 전자음처럼 '삑' 하고 들린다
    drop(G, t, o) {
      const f = rnd(560, 800);
      const V = voice(G, o, { gain: 0.26, rev: 0.25 });
      const a = vOsc(V, 'sine', f, t, t + 0.14), ag = vGain(V, 0);
      sweep(a.frequency, t, f, f * 0.5, 0.05);
      envAD(ag.gain, t, 0.7, 0.002, 0.014);
      chain(a, ag, V.out);
      burst(V, t, 0.03, 1.5, 'bandpass', 1500, 0.8);
      burst(V, t + rnd(0.055, 0.085), 0.035, 0.7, 'bandpass', rnd(2200, 3000), 1);
    },

    // 붓이 한지를 한 번 스친다(대사가 찍히는 동안). 순음은 쓰지 않는다 — 아주 작은 섬유질 잡음뿐
    brush(G, t, o) {
      // 빗소리와 같은 결이라 비가 오는 장면에서는 묻힌다 → 그때만 올린다
      const V = voice(G, o, { gain: (S.bed && S.bed.name === 'rain' ? 0.6 : 0.26) * rnd(0.7, 1), rev: 0.04 });
      const dur = rnd(0.08, 0.15), up = rnd(1700, 2500);
      const n = vNoise(V, 'pink', t, t + dur + 0.03), bp = vBq(V, 'bandpass', 1300, 0.7), g = vGain(V, 0);
      line(bp.frequency, t, [[0, 1200], [dur * 0.4, up], [dur, 1500]]);
      g.gain.setValueCurveAtTime(jag(22, (x) => Math.pow(Math.sin(Math.PI * Math.pow(x, 0.7)), 1.3), 0.35), t, dur);
      chain(n, vBq(V, 'highpass', 650, 0.5), bp, vBq(V, 'lowpass', 5200, 0.5), g, V.out);
    },

    // 손끝이 한지를 누른다(선택지를 고를 때). 종이 밑 나무 상의 둔한 소리가 조금 섞인다
    press(G, t, o) {
      const V = voice(G, o, { gain: 0.62, rev: 0.06 });
      burst(V, t, 0.05, 1.8, 'bandpass', 1500, 0.7, 'pink');
      thump(V, t + 0.004, 190, 120, 0.05, 0.3);
      const t2 = t + rnd(0.05, 0.07), n = vNoise(V, 'pink', t2, t2 + 0.09), g = vGain(V, 0);
      g.gain.setValueCurveAtTime(jag(16, (x) => 1.05 * Math.sin(Math.PI * Math.pow(x, 0.8)), 0.35), t2, 0.07);
      chain(n, vBq(V, 'bandpass', 2600, 0.8), g, V.out);
    },

    // 손톱으로 창호지를 두 번 긁는다
    scratch(G, t, o) {
      const V = voice(G, o, { gain: 0.3, rev: 0.08 });
      const scrape = (t0, dur, lvl) => {
        const n = vNoise(V, 'white', t0, t0 + dur + 0.03), hp = vBq(V, 'highpass', 1100, 0.6), bp = vBq(V, 'bandpass', 2100, 1.8), g = vGain(V, 0);
        line(bp.frequency, t0, [[0, 2050], [dur, 2950]]);
        g.gain.setValueCurveAtTime(jag(40, (x) => lvl * Math.pow(Math.sin(Math.PI * x), 0.6), 0.65), t0, dur);
        chain(n, hp, bp, g, V.out);
        chain(n, vBq(V, 'bandpass', 480, 4), vGain(V, 0.35), g);
      };
      scrape(t, 0.12, 1);
      scrape(t + 0.26, 0.1, 0.85);
    },

    // 자명종의 작은 종. 한 높이만 남으면 전자음이 된다 — 종의 어긋난 울림(밑울림 · 단삼도 · 오도 · 옥타브)을 함께 둔다
    chime(G, t, o) {
      const V = voice(G, o, { gain: 0.2, rev: 0.32 });
      const f = 1046;
      for (const p of [[0.5, 0.3, 0.6], [1, 0.5, 0.42], [1.006, 0.3, 0.4], [1.19, 0.5, 0.36], [1.51, 0.34, 0.26], [2.01, 0.55, 0.3], [2.66, 0.34, 0.17], [4.13, 0.22, 0.1], [5.9, 0.1, 0.05]]) {
        partial(V, t, f * p[0], p[1], p[2]);
      }
      burst(V, t, 0.006, 0.4, 'bandpass', 4200, 1);
    },

    // 먼 데서 첫닭이 운다. 세 마디 — 짧게, 짧게, 길게 끌다가 떨어진다
    rooster(G, t, o) {
      const V = voice(G, o, { gain: 0.3, rev: 0.6, lp: 3600, hp: 420, pan: -0.25 });
      const T = 1.62, tEnd = t + T + 0.08;
      const pitch = [[0, 420], [0.06, 560], [0.17, 510], [0.25, 520], [0.33, 700], [0.45, 640],
        [0.53, 590], [0.68, 770], [1.05, 745], [1.35, 640], [1.6, 400]];
      const o1 = vOsc(V, 'sawtooth', 420, t, tEnd), o2 = vOsc(V, 'sawtooth', 423, t, tEnd);
      line(o1.frequency, t, pitch);
      line(o2.frequency, t, pitch.map((p) => [p[0], p[1] * 1.007]));
      const lfo = vOsc(V, 'sine', 10.5, t, tEnd), depth = vGain(V, 0);
      line(depth.gain, t, [[0, 0], [0.72, 0], [1.0, 15], [1.6, 26]]);
      chain(lfo, depth, o1.frequency); depth.connect(o2.frequency);
      const src = vGain(V, 1); o1.connect(src); chain(o2, vGain(V, 0.5), src);
      const f1 = vBq(V, 'bandpass', 1050, 4), f2 = vBq(V, 'bandpass', 2500, 6), amp = vGain(V, 0), rasp = vGain(V, 1);
      line(f1.frequency, t, [[0, 900], [0.12, 1250], [0.25, 950], [0.4, 1300], [0.53, 1000], [0.75, 1350], [1.6, 950]]);
      line(amp.gain, t, [[0, 0], [0.025, 1], [0.15, 0.8], [0.19, 0], [0.25, 0], [0.28, 1], [0.42, 0.85], [0.47, 0],
        [0.53, 0], [0.58, 1], [1.2, 0.9], [T, 0]]);
      chain(src, f1, amp); chain(src, f2, vGain(V, 0.7), amp); chain(src, vBq(V, 'lowpass', 900, 0.6), vGain(V, 0.25), amp);
      chain(vOsc(V, 'sine', 71, t, tEnd), vGain(V, 0.18), rasp.gain);
      chain(amp, rasp, V.out);
    },

    // 풀렸다. 황동빛 빈 5도, 낮게
    success(G, t, o) {
      const V = voice(G, o, { gain: 0.1, rev: 0.4 });
      const note = (t0, f, lvl, len) => {
        const tEnd = t0 + len + 0.6, lp = vBq(V, 'lowpass', 380, 0.9), g = vGain(V, 0);
        lp.frequency.setValueAtTime(380, t0); lp.frequency.linearRampToValueAtTime(f * 3.4, t0 + 0.09); lp.frequency.setTargetAtTime(f * 1.6, t0 + 0.09, 0.3);
        g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(lvl, t0 + 0.055); g.gain.setTargetAtTime(0, t0 + len * 0.35, len * 0.28);
        chain(vOsc(V, 'sawtooth', f, t0, tEnd), lp); chain(vOsc(V, 'sawtooth', f * 1.004, t0, tEnd), lp);
        chain(vOsc(V, 'triangle', f, t0, tEnd), lp);
        chain(lp, g, V.out);
      };
      note(t, 293.66, 1, 1.1);
      note(t + 0.12, 440, 0.8, 1.1);
      note(t + 0.24, 587.33, 0.3, 1.0);
      partial(V, t + 0.12, 880, 0.5, 0.45, 0.01);
      fadeEnd(V, t + 1.9, 0.1);
    },

    // 틀렸다. 둔하고 낮은 나무 소리 하나, 그리고 더 작은 하나
    fail(G, t, o) {
      const V = voice(G, o, { gain: 0.5, rev: 0.1 });
      thump(V, t, 150, 88, 0.11, 1); thump(V, t, 300, 180, 0.05, 0.25, 'triangle');
      burst(V, t, 0.035, 0.5, 'bandpass', 380, 1.5);
      thump(V, t + 0.16, 118, 70, 0.13, 0.55);
      burst(V, t + 0.16, 0.03, 0.22, 'bandpass', 300, 1.5);
    },

    // 촛불이 흔들리며 탁탁 튄다
    flame(G, t, o) {
      const V = voice(G, o, { gain: 0.5, rev: 0.04 });
      const n = vNoise(V, 'pink', t, t + 0.76), g = vGain(V, 0);
      g.gain.setValueCurveAtTime(jag(14, (x) => Math.sin(Math.PI * Math.pow(x, 0.6)), 0.7), t, 0.72);
      chain(n, vBq(V, 'lowpass', 380, 0.7), vGain(V, 2.4), g, V.out);
      const h = vNoise(V, 'white', t, t + 0.72), hg = vGain(V, 0);
      line(hg.gain, t, [[0, 0], [0.2, 0.012], [0.7, 0]]);
      chain(h, vBq(V, 'bandpass', 2800, 0.7), hg, V.out);
      const pops = 5 + Math.floor(Math.random() * 4);
      for (let i = 0; i < pops; i++) burst(V, t + rnd(0.02, 0.6), rnd(0.004, 0.012), rnd(0.08, 0.3), 'highpass', rnd(2200, 4200), 0.7);
    },

    // 유리가 짧게 두 번 부딪는다. 한 높이로 길게 울리면 전자음이 된다 — 서로 어긋난 높이 다섯을 아주 짧게
    glass(G, t, o) {
      const V = voice(G, o, { gain: 0.2, rev: 0.12 });
      const hit = (w, a) => {
        for (const p of [[1730, 1, 0.02], [2610, 0.95, 0.018], [3540, 0.85, 0.016], [4790, 0.6, 0.012], [6310, 0.4, 0.009]]) {
          partial(V, w, p[0] * rnd(0.985, 1.015), p[1] * a, p[2], 0.001);
        }
        burst(V, w, 0.008, 1.6 * a, 'bandpass', 3200, 0.6);
      };
      hit(t, 0.6);
      hit(t + rnd(0.05, 0.07), 0.4);
    },

    // 먼 곳의 큰 종. 가까운 배음끼리 느리게 맥놀이친다
    bell(G, t, o) {
      const V = voice(G, o, { gain: 0.26, rev: 0.55, lp: 2400, pan: 0.2 });
      const P = [[84, 0.5, 2.4], [168, 1, 2.1], [168.7, 0.85, 2.1], [252.6, 0.35, 1.5], [357, 0.6, 1.4], [358.3, 0.5, 1.4],
        [474, 0.4, 0.9], [636, 0.22, 0.55], [811, 0.1, 0.35]];
      for (const p of P) {
        const osc = vOsc(V, 'sine', p[0], t, t + 8.6), g = vGain(V, 0);
        envAD(g.gain, t, p[1], 0.016, p[2]);
        chain(osc, g, V.out);
      }
      thump(V, t, 120, 70, 0.2, 0.5);
      burst(V, t, 0.03, 0.8, 'lowpass', 520, 0.7, 'pink');
      fadeEnd(V, t + 8.5, 0.8);
    },

    // 봉인을 누른다. 무른 밀랍이 눌리고, 인장이 바닥에 닿는다
    seal(G, t, o) {
      const V = voice(G, o, { gain: 0.5, rev: 0.08 });
      const n = vNoise(V, 'pink', t, t + 0.2), bp = vBq(V, 'bandpass', 1500, 2.2), g = vGain(V, 0);
      sweep(bp.frequency, t, 1500, 450, 0.14);
      g.gain.setValueCurveAtTime(jag(16, (x) => Math.sin(Math.PI * x), 0.55), t, 0.16);
      chain(n, bp, vGain(V, 2.2), g, V.out);
      thump(V, t + 0.13, 140, 72, 0.12, 0.9);
      burst(V, t + 0.13, 0.03, 1.2, 'lowpass', 600, 0.7, 'pink');
    },

    // 물을 조금 따른다. 물줄기는 잡음이 맡고, 낮은 거품 몇이 그 밑에서 올라온다
    water(G, t, o) {
      const V = voice(G, o, { gain: 0.22, rev: 0.15 });
      let w = t + 0.02;
      for (let i = 0; i < 9; i++) {
        const f = rnd(300, 720), d = rnd(0.03, 0.05), osc = vOsc(V, 'sine', f, w, w + d + 0.06), g = vGain(V, 0);
        sweep(osc.frequency, w, f, f * rnd(1.15, 1.35), d);
        envAD(g.gain, w, rnd(0.2, 0.55), 0.004, 0.012);
        chain(osc, g, V.out);
        w += rnd(0.035, 0.075);
      }
      const n = vNoise(V, 'pink', t, t + 0.68), g2 = vGain(V, 0);
      g2.gain.setValueCurveAtTime(jag(26, (x) => Math.sin(Math.PI * Math.pow(x, 0.7)), 0.6), t, 0.64);
      chain(n, vBq(V, 'bandpass', 1500, 0.6), vGain(V, 6), g2, V.out);
    },

    // 나무 문을 손마디로 두 번
    knock(G, t, o) {
      const V = voice(G, o, { gain: 0.5, rev: 0.18 });
      const one = (t0, lvl) => {
        thump(V, t0, 230, 165, 0.05, lvl);
        thump(V, t0, 430, 380, 0.035, lvl * 0.35, 'triangle');
        burst(V, t0, 0.02, lvl * 0.5, 'bandpass', 950, 3.5);
      };
      one(t, 1);
      one(t + 0.17, 0.82);
    },
  };

  // 처마 끝의 낙숫물 하나(배경 전용). 섬돌에 떨어져 흩어지는 '톡' — 잡음과 낮은 몸통(300Hz 아래)뿐, 높은 순음은 없다
  function eaveDrop(G, t, o) {
    const V = voice(G, o, { gain: 0.5, rev: 0.22 });
    const f = rnd(1300, 2300);
    burst(V, t, 0.022, 1, 'bandpass', f, 1.2);
    thump(V, t, 300, 170, 0.035, 0.22);
    burst(V, t + rnd(0.03, 0.06), 0.03, 0.3, 'bandpass', f * 1.5, 0.9);
  }

  // 잎새가 한 번 쓸린다(새벽 배경 전용). 담장 밖 회화나무에 남은 바람
  function leaves(G, t, o) {
    const V = voice(G, o, { gain: 0.7, rev: 0.12 });
    const dur = rnd(0.9, 1.8);
    const n = vNoise(V, 'pink', t, t + dur + 0.05), bp = vBq(V, 'bandpass', 2600, 0.6), g = vGain(V, 0);
    line(bp.frequency, t, [[0, 2200], [dur * 0.45, rnd(3000, 3900)], [dur, 2300]]);
    g.gain.setValueCurveAtTime(jag(48, (x) => Math.pow(Math.sin(Math.PI * Math.pow(x, 0.8)), 1.4), 0.5), t, dur);
    chain(n, vBq(V, 'highpass', 1400, 0.5), bp, g, V.out);
  }

  // 심장의 한 번(lub 또는 dub). 낮은 사인에 작은 스피커에서도 남는 윗소리를 얹는다
  function heartThump(G, t, dest, f0, f1, dur, level) {
    const V = voice(G, { dest }, { gain: level });
    const tEnd = t + dur * 2 + 0.05;
    const o1 = vOsc(V, 'sine', f0, t, tEnd), g1 = vGain(V, 0);
    sweep(o1.frequency, t, f0, f1, dur);
    g1.gain.setValueAtTime(0, t); g1.gain.linearRampToValueAtTime(1, t + 0.014); g1.gain.setTargetAtTime(0, t + 0.014, dur / 3.2);
    chain(o1, g1, V.out);
    const o2 = vOsc(V, 'sine', f0 * 3, t, tEnd), g2 = vGain(V, 0);
    sweep(o2.frequency, t, f0 * 3, f1 * 3, dur);
    g2.gain.setValueAtTime(0, t); g2.gain.linearRampToValueAtTime(0.2, t + 0.012); g2.gain.setTargetAtTime(0, t + 0.012, dur / 4.5);
    chain(o2, g2, V.out);
    burst(V, t, dur * 0.8, 1.1, 'lowpass', 260, 0.7, 'pink');
  }

  function heartBeat(G, t, dest, bpm) {
    const period = 60 / bpm, k = clamp((bpm - 50) / 90, 0, 1);
    heartThump(G, t, dest, 66, 44, 0.13, 0.5 + 0.12 * k);
    heartThump(G, t + 0.11 + 0.21 * period, dest, 78, 52, 0.09, 0.34 + 0.08 * k);
  }

  // ────────────────────────────────────────────────────────────────────────────
  // 배경(루프) — 이어지는 바닥 소리 + 오디오 시계로 예약하는 드문 사건
  // ────────────────────────────────────────────────────────────────────────────

  function bGain(B, v) { const g = B.G.ctx.createGain(); g.gain.value = v; B.nodes.push(g); return g; }
  function bBq(B, type, f, q) { const b = B.G.ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; B.nodes.push(b); return b; }
  function bNoise(B, kind, rate) {
    const s = B.G.ctx.createBufferSource(), buf = getBuf(B.G, kind);
    s.buffer = buf; s.loop = true;
    if (rate) s.playbackRate.value = rate;
    s.start(B.t0, Math.random() * (buf.duration - 0.1));
    B.nodes.push(s); B.srcs.push(s);
    return s;
  }
  function bLfo(B, f, depth, param) {
    const o = B.G.ctx.createOscillator(), g = bGain(B, depth);
    o.type = 'sine'; o.frequency.value = f;
    o.connect(g); g.connect(param); o.start(B.t0);
    B.nodes.push(o); B.srcs.push(o);
  }
  // 사건 예약기: key 의 다음 시각이 until 안에 들어오는 동안 fire(when) 을 부르고 간격을 더한다
  function every(B, key, until, gap, fire) {
    const now = B.G.ctx.currentTime;
    let guard = 0;
    while (B.ev[key] < until && guard++ < 64) {
      const when = B.ev[key] < now + 0.02 ? now + 0.02 : B.ev[key];
      fire(when);
      B.ev[key] = when + gap();
    }
  }

  const BEDS = {
    // 사월의 밤비. 가는 빗줄기, 낱낱의 방울, 그리고 불규칙한 처마 끝 낙숫물
    rain(B) {
      const g1 = bGain(B, 0.3), g2 = bGain(B, 0.5);
      chain(bNoise(B, 'pink'), bBq(B, 'highpass', 700, 0.5), bBq(B, 'lowpass', 6800, 0.4), g1, B.out);
      chain(bNoise(B, 'pink'), bBq(B, 'bandpass', 380, 0.6), g2, B.out);
      chain(bNoise(B, 'patter'), bBq(B, 'bandpass', 3400, 0.7), bGain(B, 0.55), B.out);
      chain(bNoise(B, 'patter', 0.81), bBq(B, 'bandpass', 2300, 0.8), bGain(B, 0.4), B.out);
      bLfo(B, 0.083, 0.06, g1.gain); bLfo(B, 0.127, 0.1, g2.gain);
      B.ev.drip = B.t0 + rnd(0.5, 1.3);
      B.sched = (until) => every(B, 'drip', until, () => rnd(0.6, 2.4), (when) => {
        const pan = rnd(-0.6, 0.6);
        eaveDrop(B.G, when, { dest: B.out, gain: rnd(0.5, 1), pan });
        if (Math.random() < 0.14) eaveDrop(B.G, when + rnd(0.1, 0.17), { dest: B.out, gain: 0.4, pan });
      });
    },
    // 아주 조용한 밤. 낮은 바람, 멀리서 드물게 떨어지는 물방울
    night(B) {
      const lp = bBq(B, 'lowpass', 300, 0.3), g = bGain(B, 1.1);
      chain(bNoise(B, 'pink'), lp, g, B.out);
      chain(bNoise(B, 'pink'), bBq(B, 'bandpass', 1800, 0.4), bGain(B, 0.035), B.out);
      bLfo(B, 0.05, 0.3, g.gain); bLfo(B, 0.031, 70, lp.frequency);
      B.ev.drip = B.t0 + rnd(2.5, 5);
      B.sched = (until) => every(B, 'drip', until, () => rnd(4, 9), (when) => {
        eaveDrop(B.G, when, { dest: B.out, gain: rnd(0.2, 0.34), pan: rnd(-0.7, 0.7), rev: 0.6 });
      });
    },
    // 시계. 일 초에 한 번, 틱과 톡이 번갈아
    clock(B) {
      chain(bNoise(B, 'pink'), bBq(B, 'lowpass', 200, 0.4), bGain(B, 0.35), B.out);
      B.ev.beat = B.t0 + 0.35; B.ev.n = 0;
      B.sched = (until) => every(B, 'beat', until, () => 1, (when) => {
        VOICES[B.ev.n % 2 ? 'tock' : 'tick'](B.G, when, { dest: B.out, gain: 0.55, rev: 0.1 });
        B.ev.n += 1;
      });
    },
    // 바람. 몰려왔다 잦아들고, 문틈에서 가늘게 운다
    wind(B) {
      const bp = bBq(B, 'bandpass', 420, 1.1), g = bGain(B, 0.5);
      const wf = bBq(B, 'bandpass', 780, 14), wg = bGain(B, 0);
      chain(bNoise(B, 'pink'), bp, g, B.out);
      chain(bNoise(B, 'pink'), wf, wg, B.out);
      chain(bNoise(B, 'pink'), bBq(B, 'lowpass', 160, 0.4), bGain(B, 0.9), B.out);
      B.ev.gust = B.t0 + rnd(0.6, 1.6);
      B.sched = (until) => every(B, 'gust', until, () => rnd(3.2, 7), (when) => {
        const peak = rnd(0.45, 1), rise = rnd(1.2, 2.4), fall = rnd(1.8, 3.2);
        g.gain.setTargetAtTime(0.5 + 1.3 * peak, when, rise / 3); g.gain.setTargetAtTime(0.5, when + rise, fall / 3);
        bp.frequency.setTargetAtTime(420 + 480 * peak, when, rise / 3); bp.frequency.setTargetAtTime(420, when + rise, fall / 3);
        wf.frequency.setTargetAtTime(700 + 520 * peak, when, rise / 2.5); wf.frequency.setTargetAtTime(760, when + rise, fall / 2.5);
        wg.gain.setTargetAtTime(0.5 * peak * peak, when + rise * 0.3, rise / 3); wg.gain.setTargetAtTime(0, when + rise, fall / 4);
      });
    },
    // 새벽. 얇은 공기, 드문드문 쓸리는 잎새
    dawn(B) {
      chain(bNoise(B, 'pink'), bBq(B, 'highpass', 1800, 0.5), bBq(B, 'lowpass', 7000, 0.4), bGain(B, 0.22), B.out);
      chain(bNoise(B, 'pink'), bBq(B, 'lowpass', 240, 0.4), bGain(B, 0.5), B.out);
      B.ev.leaf = B.t0 + rnd(0.8, 2);
      B.sched = (until) => every(B, 'leaf', until, () => rnd(3, 7), (when) => {
        leaves(B.G, when, { dest: B.out, gain: rnd(0.5, 1), pan: rnd(-0.6, 0.6) });
      });
    },
    // 방. 거의 아무 소리도 없다
    room(B) {
      chain(bNoise(B, 'pink'), bBq(B, 'lowpass', 150, 0.4), bGain(B, 0.5), B.out);
      chain(bNoise(B, 'pink'), bBq(B, 'highpass', 4000, 0.5), bGain(B, 0.02), B.out);
    },
  };

  function makeBed(G, name) {
    const B = { name, G, t0: G.ctx.currentTime, out: G.ctx.createGain(), nodes: [], srcs: [], ev: {}, sched: null, dying: false };
    B.out.gain.value = 0;
    B.out.connect(G.amb);
    BEDS[name](B);
    return B;
  }

  function killBed(B, dur) {
    if (B.dying) return;
    B.dying = true;
    const t = B.G.ctx.currentTime;
    try { B.out.gain.cancelScheduledValues(t); B.out.gain.setTargetAtTime(0, t, dur / 3.5); } catch (e) { /* 무시 */ }
    const done = () => {
      for (const n of B.nodes) { try { n.disconnect(); } catch (e) { /* 무시 */ } }
      try { B.out.disconnect(); } catch (e) { /* 무시 */ }
      B.nodes.length = 0; B.srcs.length = 0;
    };
    if (B.srcs.length) B.srcs[0].onended = done;
    for (const s of B.srcs) { try { s.stop(t + dur + 0.4); } catch (e) { /* 무시 */ } }
    if (!B.srcs.length) done();
  }

  // ────────────────────────────────────────────────────────────────────────────
  // 심장 박동 · 순라 발소리 — 미리보기 예약기가 오디오 시계로 박자를 놓는다
  // ────────────────────────────────────────────────────────────────────────────

  function makeHeart(G, bpm) {
    const H = { G, out: G.ctx.createGain(), from: bpm, to: bpm, g0: G.ctx.currentTime - 10, next: G.ctx.currentTime + 0.08 };
    H.out.gain.value = 0;
    H.out.connect(G.hb);
    return H;
  }
  // bpm 이 바뀌면 약 2초에 걸쳐 미끄러지듯 옮겨 간다
  function bpmAt(H, t) {
    const x = clamp((t - H.g0) / 2, 0, 1);
    return H.from + (H.to - H.from) * x * x * (3 - 2 * x);
  }
  function schedHeart(H, until) {
    const now = H.G.ctx.currentTime;
    let guard = 0;
    while (H.next < until && guard++ < 64) {
      if (H.next < now + 0.02) H.next = now + 0.02;
      const bpm = bpmAt(H, H.next);
      heartBeat(H.G, H.next, H.out, bpm);
      H.next += 60 / bpm;
    }
  }
  function killHeart(H) {
    const t = H.G.ctx.currentTime;
    try { H.out.gain.cancelScheduledValues(t); H.out.gain.setTargetAtTime(0, t, 0.07); } catch (e) { /* 무시 */ }
    later(() => { try { H.out.disconnect(); } catch (e) { /* 무시 */ } }, 1600);
  }

  function makePatrol(G, steps, interval, approach) {
    const P = { G, out: G.ctx.createGain(), i: 0, steps, interval, approach, next: G.ctx.currentTime + 0.06, done: false };
    P.out.connect(G.sfx);
    return P;
  }
  // 다가오면 걸음마다 크고 또렷해지고, 멀어지면 그 반대
  function schedPatrol(P, until) {
    const now = P.G.ctx.currentTime;
    while (!P.done && P.i < P.steps && P.next < until) {
      if (P.next < now + 0.02) P.next = now + 0.02;
      const k = P.steps > 1 ? P.i / (P.steps - 1) : 1, near = P.approach ? k : 1 - k;
      VOICES.footstep(P.G, P.next, {
        dest: P.out, alt: P.i % 2 === 1,
        gain: 0.1 + 0.9 * Math.pow(near, 1.5),
        lp: 380 * Math.pow(9.5, near),
        rev: 0.5 - 0.34 * near,
        pan: (P.i % 2 ? 0.08 : -0.08) + (1 - near) * 0.25,
      });
      P.i += 1;
      P.next += P.interval * rnd(0.96, 1.04);
    }
    if (P.i >= P.steps) endPatrol(P, false);
  }
  function endPatrol(P, cut) {
    if (P.done) return;
    P.done = true;
    const i = S.patrols.indexOf(P);
    if (i >= 0) S.patrols.splice(i, 1);
    if (cut) { const t = P.G.ctx.currentTime; try { P.out.gain.cancelScheduledValues(t); P.out.gain.setTargetAtTime(0, t, 0.05); } catch (e) { /* 무시 */ } }
    later(() => { try { P.out.disconnect(); } catch (e) { /* 무시 */ } }, cut ? 900 : 2500);
  }

  function later(fn, ms) { if (typeof setTimeout === 'function') setTimeout(fn, ms); }

  function pump() {
    const G = S.G;
    if (!G || isHidden()) return;
    try {
      const until = G.ctx.currentTime + LOOKAHEAD;
      if (S.bed && S.bed.sched) S.bed.sched(until);
      if (S.heart) schedHeart(S.heart, until);
      for (const P of S.patrols.slice()) schedPatrol(P, until);
    } catch (e) { /* 예약 실패는 다음 주기에 다시 시도한다 */ }
    if (!(S.bed && S.bed.sched) && !S.heart && !S.patrols.length) stopPump();
  }
  function startPump() { if (!S.timer && typeof setInterval === 'function') S.timer = setInterval(pump, PUMP_MS); }
  function stopPump() { if (S.timer) { clearInterval(S.timer); S.timer = 0; } }

  // ────────────────────────────────────────────────────────────────────────────
  // 잠금 해제 · 마스터 · 상태 적용
  // ────────────────────────────────────────────────────────────────────────────

  function masterTarget() { return S.enabled && !S.ducked ? Math.pow(S.volume, 1.5) : 0; }
  function voTarget() { return S.enabled && !S.ducked ? clamp(Math.pow(S.volume, 1.2), 0, 1) : 0; }
  function applyMaster(immediate) {
    const G = S.G;
    if (!G) return;
    try {
      if (immediate) { G.master.gain.value = masterTarget(); G.vo.gain.value = voTarget(); }
      else {
        G.master.gain.setTargetAtTime(masterTarget(), G.ctx.currentTime, 0.04);
        G.vo.gain.setTargetAtTime(voTarget(), G.ctx.currentTime, 0.04);
      }
    } catch (e) { /* 무시 */ }
  }

  // 지금 원샷을 예약해도 되는가. 컨텍스트가 멈춘 채로 소리를 쌓아 두면 재개되는 순간 한꺼번에 터진다
  function canPlay() {
    const G = S.G;
    if (!G || !S.enabled || !S.unlocked || isHidden()) return false;
    return G.ctx.state === 'running' || nowMs() - S.unlockAt < 1500;
  }

  function switchBed(name) {
    const G = S.G;
    if (S.bed && S.bed.name === name) return;
    if (S.bed) { killBed(S.bed, XFADE); S.bed = null; }
    if (name) {
      const B = makeBed(G, name), t = G.ctx.currentTime;
      B.out.gain.setValueAtTime(0, t); B.out.gain.setTargetAtTime(1, t, XFADE / 3);
      S.bed = B;
    }
  }

  function applyDesired() {
    const G = S.G;
    if (!G || !S.unlocked) return;
    try {
      if (!S.enabled) {
        if (S.bed) { killBed(S.bed, 0.3); S.bed = null; }
        if (S.heart) { killHeart(S.heart); S.heart = null; }
        return;
      }
      switchBed(S.wantAmbient);
      if (S.wantBpm > 0) {
        if (!S.heart) {
          S.heart = makeHeart(G, S.wantBpm);
          S.heart.out.gain.setTargetAtTime(1, G.ctx.currentTime, 0.05);
        } else if (S.heart.to !== S.wantBpm) {
          const t = G.ctx.currentTime, H = S.heart;
          H.from = bpmAt(H, t); H.to = S.wantBpm; H.g0 = t;
        }
      } else if (S.heart) { killHeart(S.heart); S.heart = null; }
      if ((S.bed && S.bed.sched) || S.heart || S.patrols.length) { startPump(); pump(); }
    } catch (e) { /* 무시 */ }
  }

  function onRunning() {
    S.unlocked = true;
    applyDesired();
    musicApply();
  }

  function prime(G) {
    // iOS: 제스처 안에서 무음 한 샘플을 재생해야 출력 경로가 열린다
    try {
      const s = G.ctx.createBufferSource();
      s.buffer = G.ctx.createBuffer(1, 1, G.sr);
      s.connect(G.ctx.destination);
      s.onended = () => { try { s.disconnect(); } catch (e) { /* 무시 */ } };
      s.start(0);
      S.primed = true;
    } catch (e) { /* 무시 */ }
  }

  function resume(G) {
    try {
      const p = G.ctx.resume();
      if (p && typeof p.then === 'function') p.then(() => { if (G.ctx.state === 'running') onRunning(); }, noop);
    } catch (e) { /* 무시 */ }
  }

  function onVisibility() {
    const G = S.G;
    if (!G) return;
    if (document.hidden) {
      // 화면이 가려지면 배경까지 통째로 멈춘다
      try { const p = G.ctx.suspend(); if (p && typeof p.catch === 'function') p.catch(noop); } catch (e) { /* 무시 */ }
      musicHalt();
    } else if (S.unlocked) {
      // 돌아오면 다시 깨운다. iOS 가 거절하면 다음 터치의 unlock() 이 마저 깨운다
      resume(G);
      if ((S.bed && S.bed.sched) || S.heart || S.patrols.length) startPump();
      musicApply();
    }
  }

  // 무거운 버퍼는 첫 터치 뒤 틈틈이 미리 만들어 둔다(스팅이 처음 울릴 때 끊기지 않게)
  function prewarm(G) {
    const todo = ['white', 'tick', 'tock', 'pink', 'patter', 'pawl', 'clack', 'strA', 'strB'];
    const step = () => {
      const name = todo.shift();
      if (!name || S.G !== G) return;
      try { getBuf(G, name); } catch (e) { /* 무시 */ }
      S.warm = setTimeout(step, 40);
    };
    S.warm = setTimeout(step, 120);
  }

  function unlock() {
    try {
      if (!hasWindow()) return false;
      let G = S.G;
      if (!G) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return false;
        let ctx;
        try { ctx = new AC({ latencyHint: 'interactive' }); } catch (e) { ctx = new AC(); }
        G = S.G = buildGraph(ctx);
        applyMaster(true);
        ctx.onstatechange = () => { if (ctx.state === 'running') onRunning(); };
        document.addEventListener('visibilitychange', onVisibility);
        prewarm(G);
      }
      const ctx = G.ctx;
      if (ctx.state === 'closed') return false;
      if (ctx.state !== 'running') {
        if (!isHidden()) resume(G);
        prime(G);
      } else if (!S.primed) prime(G);
      musicBless(G);
      voiceBless(G);
      clipsFetch(G);
      const ua = typeof navigator !== 'undefined' ? navigator.userActivation : null;
      if (ctx.state === 'running' || !ua || ua.isActive) {
        if (!S.unlocked || ctx.state !== 'running') S.unlockAt = nowMs();
        if (!S.unlocked) onRunning();
      }
      return true;
    } catch (e) { return false; }
  }

  // ────────────────────────────────────────────────────────────────────────────
  // 공개 API
  // ────────────────────────────────────────────────────────────────────────────

  function setEnabled(on) {
    S.enabled = !!on;
    try {
      const G = S.G;
      if (!S.enabled && G) {
        const t = G.ctx.currentTime;
        for (const P of S.patrols.slice()) endPatrol(P, true);
        for (const V of Array.from(G.voices)) killVoice(V, t);
      }
      if (!S.enabled) stopVoice();
      applyMaster(false);
      applyDesired();
      if (S.enabled) musicApply(); else musicHalt();
    } catch (e) { /* 무시 */ }
  }

  function setVolume(v) {
    const n = Number(v);
    if (!(n >= 0)) return;
    S.volume = clamp(n, 0, 1);
    applyMaster(false);
  }

  function clipsFetch(G) {
    if (typeof window.Audio !== 'function') return;
    Object.keys(CLIPS).forEach((name) => {
      try {
        let D = CL[name];
        if (!D) {
          const el = new window.Audio();
          D = CL[name] = { el, g: G.ctx.createGain(), ready: false, missing: false, blessed: false };
          el.preload = 'auto';
          D.g.gain.value = 0;
          try { G.ctx.createMediaElementSource(el).connect(D.g); D.g.connect(G.sfx); } catch (e) { D.missing = true; }
          el.addEventListener('canplaythrough', () => { D.ready = true; });
          el.addEventListener('error', () => { D.missing = true; });
          el.src = SFX_DIR + name + '.mp3';
          el.load();
        }
        if (D.blessed || D.missing) return;
        // 소리 없이(이득 0) 한 번 울렸다 멈춰 깨워 둔다
        const p = D.el.play();
        D.blessed = true;
        const stop = () => { try { D.el.pause(); D.el.currentTime = 0; } catch (e) { /* 무시 */ } };
        if (p && typeof p.then === 'function') p.then(stop, () => { D.blessed = false; }); else stop();
      } catch (e) { /* 무시 */ }
    });
  }

  function clip(G, name, t) {
    const c = CLIPS[name], D = CL[name];
    if (!D || !D.ready || D.missing || !D.blessed) { if (own(VOICES, c.fallback)) VOICES[c.fallback](G, t, null); return; }
    try {
      D.g.gain.cancelScheduledValues(t); D.g.gain.setValueAtTime(c.gain == null ? 1 : c.gain, t);
      D.el.currentTime = 0;
      const p = D.el.play();
      if (p && typeof p.catch === 'function') p.catch(() => { if (own(VOICES, c.fallback)) VOICES[c.fallback](G, G.ctx.currentTime, null); });
    } catch (e) { if (own(VOICES, c.fallback)) VOICES[c.fallback](G, t, null); return; }
    if (c.hushAmb > 0) {
      const a = G.amb.gain, keep = 0.8;
      a.cancelScheduledValues(t); a.setValueAtTime(a.value, t); a.linearRampToValueAtTime(0, t + 0.03);
      a.setTargetAtTime(keep, t + c.hushAmb, 0.7);
    }
  }

  function sfx(name) {
    try {
      if (typeof name !== 'string' || !(own(VOICES, name) || own(CLIPS, name)) || !canPlay()) return;
      const G = S.G, ms = nowMs();
      if (G.voices.size >= MAX_VOICES) return;
      if (S.last[name] && ms - S.last[name] < 28) return;      // 같은 소리가 한 프레임에 겹쳐 두 배로 커지는 것을 막는다
      S.last[name] = ms;
      const t = G.ctx.currentTime + 0.012;
      if (own(CLIPS, name)) clip(G, name, t);
      else VOICES[name](G, t, null);
    } catch (e) { /* 무시 */ }
  }

  // 숏 보이스 — ./assets/audio/vo/{id}.mp3 를 한 번 재생한다. 파일이 없거나 막히면 아무 소리 없이 지나간다.
  // 음악처럼 <audio> 하나(보이스 데크)를 첫 터치에서 깨워 두고 G.vo 이득에 묶는다. iOS 에서는 터치 안에서 한 번 울린
  // <audio> 만 나중에 스스로 울 수 있고, 그래프에 묶여야 광고 숨죽임 · 끄기 · 음량이 먹는다.
  // 데크를 만들지 못한 환경(WebAudio 없음)에서는 예전처럼 그때그때 새 Audio 로 울린다.
  const VO_DIR = './assets/audio/vo/';
  // 납품 녹음이 장면보다 들뜬 줄은 조금 낮고 느리게 튼다(높이와 빠르기가 함께 내려간다). 다시 녹음해 받으면 그 항목을 지운다.
  // vo_physician_threshold: 높이 중앙값 141Hz · 폭 108~192Hz 로 침의의 다른 줄(82~135Hz)보다 높고 출렁인다 → 0.86배(약 121Hz).
  // 늦춰 튼 소리도 어색하다는 감독관 검수로 다시 주문했다(dist/VOICE_REDO_05_PACKAGE.zip) — 새 파일을 넣는 커밋에서
  // 표를 빈 {} 로 비운다(아래에서 이 표를 읽으므로 선언은 남긴다).
  const VO_RATE = { vo_physician_threshold: 0.86 };
  const voMissing = {};
  const VD = { el: null, wired: false, blessed: false, id: null };
  let voNow = null;
  let voAsked = 0;   // 마지막으로 목소리를 부른 때(ms)
  let silentUrl = null;
  // 0.05초짜리 무음 WAV — 데크를 깨울 때만 쓴다(외부 파일 없음).
  function silence() {
    if (silentUrl) return silentUrl;
    try {
      const n = 400, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
      const str = (o, t) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
      str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
      v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
      v.setUint32(24, 8000, true); v.setUint32(28, 16000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
      str(36, 'data'); v.setUint32(40, n * 2, true);
      silentUrl = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
    } catch (e) { silentUrl = null; }
    return silentUrl;
  }
  function voiceBless(G) {
    try {
      if (typeof window.Audio !== 'function') return;
      if (!VD.el) {
        const el = new window.Audio();
        el.preload = 'auto';
        try {
          const src = G.ctx.createMediaElementSource(el);
          src.connect(G.vo);
          VD.wired = true;
        } catch (e) { VD.wired = false; }
        el.addEventListener('error', () => { if (VD.id) voMissing[VD.id] = true; });
        VD.el = el;
      }
      if (VD.blessed || !S.enabled) return;
      const url = silence();
      if (!url) return;
      VD.id = null;
      voPrimed = null;
      VD.el.src = url;
      const p = VD.el.play();
      VD.blessed = true;
      if (p && typeof p.then === 'function') p.then(() => setTimeout(primeLater, 200), () => { VD.blessed = false; });
    } catch (e) { /* 무시 */ }
  }
  // 숏 보이스가 나는 동안 음악은 약 -7dB, 배경 소리(비 · 시계)는 약 -3dB 로 비켜선다. 끝나면 천천히 돌아온다.
  // (녹음을 키우는 대신 둘레를 낮춘다 — 보이스는 압축기를 거치지 않아 봉우리가 -2dB 안팎이다)
  const VO_DUCK = { mus: 0.45, amb: 0.7 };
  let voTok = 0;
  function voDuck(on) {
    const G = S.G;
    if (!G || !G.musDuck) return;
    try {
      const t = G.ctx.currentTime;
      [[G.musDuck.gain, VO_DUCK.mus], [G.ambDuck.gain, VO_DUCK.amb]].forEach(([g, low]) => {
        g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.setTargetAtTime(on ? low : 1, t, on ? 0.06 : 0.4);
      });
    } catch (e) { /* 소리 없음 */ }
  }
  // 다음 목소리를 데크에 미리 실어 둔다(<audio preload=auto> — 음악처럼 미디어로 받는다, 네트워크 API 없이).
  // 노드에 들어선 뒤에야 받기 시작하면 폰 · 느린 망에서 한두 박자 늦게 나서 다른 사람의 대사 위에 겹친다.
  // 지금 목소리가 나는 동안에는 기다렸다가, 끝나거나 줄여 끈 뒤에 싣는다.
  let voPrimed = null;
  let voPending = null;
  function voicePrime(id) {
    try {
      if (typeof id !== 'string' || !/^vo_[a-z0-9_]+$/.test(id) || voMissing[id]) return;
      if (!hasWindow() || (window.location && window.location.protocol === 'file:')) return;   // 단일 파일 프리뷰 — 보이스 파일이 없다
      if (!VD.el || !VD.wired || !VD.blessed || voNow) { voPending = id; return; }
      voPending = null;
      if (voPrimed === id) return;
      voPrimed = id;
      VD.id = id;
      VD.el.preload = 'auto';
      VD.el.src = VO_DIR + id + '.mp3';
      VD.el.load();
    } catch (e) { /* 무시 */ }
  }
  function primeLater() { if (voPending) { const id = voPending; setTimeout(() => voicePrime(id), 0); } }
  // 늦게 시작한 목소리는 버린다 — 대사가 화면에서 지나간 뒤에 나는 목소리는 남의 대사 위에 얹힌다.
  const VO_LATE_MS = 900;
  function voiceClip(id) {
    try {
      if (typeof id !== 'string' || !/^vo_[a-z0-9_]+$/.test(id) || voMissing[id]) return;
      if (!S.enabled || !hasWindow() || typeof window.Audio !== 'function') return;
      if (voNow) { try { voNow.pause(); } catch (e) { /* 무시 */ } voNow = null; }
      let a;
      if (VD.el && VD.wired && S.G) {
        a = VD.el;
        a.volume = 1;
        VD.id = id;
      } else {
        a = new window.Audio();
        a.preload = 'auto';
        a.volume = voTarget();
        a.onerror = () => { voMissing[id] = true; };
      }
      // 앞 목소리를 줄이던 중이면 이득을 곧바로 되살린다(새 목소리가 묻히지 않게)
      try { if (VD.wired && S.G && S.G.vo) S.G.vo.gain.setTargetAtTime(voTarget(), S.G.ctx.currentTime, 0.01); } catch (e) { /* 무시 */ }
      if (a === VD.el && voPrimed === id) { try { a.currentTime = 0; } catch (e) { /* 무시 */ } }   // 미리 실어 둔 것 — 곧바로 운다
      else a.src = VO_DIR + id + '.mp3';
      voPrimed = null;
      if (voPending === id) voPending = null;
      const rate = VO_RATE[id] || 1;
      try {
        const keep = rate === 1;
        a.preservesPitch = keep; a.webkitPreservesPitch = keep; a.mozPreservesPitch = keep;
        a.defaultPlaybackRate = rate; a.playbackRate = rate;
      } catch (e) { /* 빠르기를 못 바꾸는 환경 — 그대로 운다 */ }
      voNow = a;
      const tok = ++voTok;
      const asked = voAsked = Date.now();
      const release = () => { if (tok === voTok) voDuck(false); };
      const done = () => { release(); if (tok === voTok && voNow === a) { voNow = null; primeLater(); } };
      a.addEventListener('playing', () => {
        if (tok !== voTok || Date.now() - asked <= VO_LATE_MS) return;
        try { a.pause(); } catch (e) { /* 무시 */ }
        done();
      }, { once: true });
      a.addEventListener('ended', done, { once: true });
      a.addEventListener('error', release, { once: true });
      setTimeout(release, 6500);
      voDuck(true);
      const p = a.play();
      if (p && typeof p.catch === 'function') p.catch(release);   // 파일 없음 · 자동 재생 거절 — 무음, 음악은 그대로
    } catch (e) { /* 무시 */ }
  }
  function stopVoice() { if (voNow) { try { voNow.pause(); } catch (e) { /* 무시 */ } voNow = null; } voTok += 1; voDuck(false); primeLater(); }
  // 장면을 떠나면 그 장면의 목소리를 짧게 줄여 끈다(다음 장면의 글 위에 앞 사람의 목소리가 남지 않게).
  function fadeVoice() {
    const a = voNow;
    if (!a) return;
    try { if (a.paused || a.ended) { stopVoice(); return; } } catch (e) { stopVoice(); return; }
    const tok = voTok;
    const G = S.G;
    if (VD.wired && G && G.vo && a === VD.el) {
      try {
        const t = G.ctx.currentTime;
        G.vo.gain.cancelScheduledValues(t); G.vo.gain.setValueAtTime(G.vo.gain.value, t); G.vo.gain.setTargetAtTime(0, t, 0.07);
        setTimeout(() => {
          if (tok === voTok) stopVoice();
          try { G.vo.gain.setTargetAtTime(voTarget(), G.ctx.currentTime, 0.02); } catch (e) { /* 무시 */ }
        }, 320);
        return;
      } catch (e) { /* 아래로 */ }
    }
    stopVoice();
  }
  // 목소리가 나고 있거나 막 나려는 참인가 — 그동안은 같은 대사의 붓 소리를 내지 않는다(파일이 없으면 false → 붓 소리가 난다).
  function voiceBusy() {
    try {
      if (!voNow || voNow.ended || voNow.error || voNow.paused) return false;
      return voNow.currentTime > 0 || Date.now() - voAsked < VO_LATE_MS;
    } catch (e) { return false; }
  }

  // ── 배경 음악 ──
  // 파일을 메모리에 풀지 않고 <audio> 로 흘려 듣는다(3분 곡을 통째로 풀면 한 곡에 60MB). 소리는 WebAudio 그래프(G.mus → master)로
  // 묶어서 iOS 에서도 음량 · 교차 페이드 · 끄기 · 광고 숨죽임이 먹는다. <audio> 두 개를 번갈아 쓴다(데크 A/B).
  // iOS 는 터치 안에서 한 번 재생된 <audio> 만 나중에 스스로 울 수 있으므로, 첫 터치(unlock)에서 두 데크를 깨워 둔다.
  // 파일이 없거나(단일 파일 프리뷰) 막히면 그 곡만 조용히 빠진다.
  const musicUrl = (id) => BGM_DIR + id + '.m4a';
  function musicBless(G) {
    try {
      if (typeof window.Audio !== 'function') return;
      while (M.deck.length < 2) {
        const el = new window.Audio();
        el.loop = true; el.preload = 'none';
        const d = { el, gain: null, id: null, tok: 0, blessed: false };
        try {
          const src = G.ctx.createMediaElementSource(el);
          d.gain = G.ctx.createGain(); d.gain.gain.value = 0;
          src.connect(d.gain); d.gain.connect(G.mus);
        } catch (e) { d.gain = null; el.volume = 0; }
        el.addEventListener('error', () => { if (d.id) M.missing[d.id] = true; if (M.cur === d) { M.cur = null; } });
        M.deck.push(d);
      }
      for (const d of M.deck) {
        if (d.blessed || !S.enabled) continue;
        if (!d.id) { d.el.preload = 'auto'; d.el.src = musicUrl(M.want || 'bgm_title'); d.id = M.want || 'bgm_title'; }
        const p = d.el.play();
        d.blessed = true;
        if (p && typeof p.then === 'function') p.then(() => { if (M.cur !== d) d.el.pause(); }, noop);
        else if (M.cur !== d) d.el.pause();
      }
      musicApply();
    } catch (e) { /* 무시 */ }
  }
  function deckLevel(d, v, secs) {
    const G = S.G;
    if (d.gain && G) {
      const t = G.ctx.currentTime, g = d.gain.gain;
      try { g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.setTargetAtTime(v, t, Math.max(0.02, secs / 3)); } catch (e) { g.value = v; }
    } else d.el.volume = clamp(v * MUSIC_GAIN * Math.pow(S.volume, 1.5), 0, 1);
  }
  function musicHalt() {
    for (const d of M.deck) { try { if (d.id && !d.el.paused) M.pos[d.id] = d.el.currentTime; d.el.pause(); } catch (e) { /* 무시 */ } deckLevel(d, 0, 0.02); }
    M.cur = null;
  }
  function musicApply() {
    try {
      const G = S.G;
      if (!G || !M.deck.length) return;
      const live = S.enabled && S.unlocked && !isHidden();
      const want = live && M.want && !M.missing[M.want] ? M.want : null;
      if (M.cur && M.cur.id === want) {
        if (M.cur.el.paused) { const p = M.cur.el.play(); if (p && p.catch) p.catch(noop); deckLevel(M.cur, 1, M.fade); }
        return;
      }
      const out = M.cur;
      if (out) {
        try { M.pos[out.id] = out.el.currentTime; } catch (e) { /* 무시 */ }
        const tok = ++out.tok, secs = Math.min(1.4, M.fade);
        deckLevel(out, 0, secs);
        setTimeout(() => { if (out.tok === tok && M.cur !== out) { try { out.el.pause(); } catch (e) { /* 무시 */ } } }, secs * 1000 + 250);
        M.cur = null;
      }
      if (!want) return;
      const d = M.deck.find((x) => x !== out && x.blessed) || M.deck.find((x) => x.blessed);
      if (!d) return;
      d.tok++;
      if (d.id !== want) {
        if (d.id && !d.el.paused) { try { M.pos[d.id] = d.el.currentTime; } catch (e) { /* 무시 */ } }
        d.id = want;
        d.el.preload = 'auto';
        d.el.src = musicUrl(want);
        const at = M.pos[want] || 0;
        if (at > 0) d.el.addEventListener('loadedmetadata', () => { try { if (d.id === want) d.el.currentTime = at % (d.el.duration || Infinity); } catch (e) { /* 무시 */ } }, { once: true });
      }
      deckLevel(d, 0, 0.02);
      const p = d.el.play();
      if (p && typeof p.catch === 'function') p.catch(noop);
      deckLevel(d, 1, M.fade);
      M.cur = d;
    } catch (e) { /* 무시 */ }
  }
  // id: 'bgm_…' | null(끄기). fade: 들어오는 데 걸리는 초(기본 1.6)
  function music(id, fade) {
    try {
      const want = id == null || id === '' || id === 'none' ? null : id;
      if (want !== null && (typeof want !== 'string' || !/^bgm_[a-z0-9_]+$/.test(want))) return;
      M.fade = clamp(Number(fade) || 1.6, 0.1, 6);
      if (want === M.want) return;
      M.want = want;
      musicApply();
    } catch (e) { /* 무시 */ }
  }

  function ambient(name) {
    try {
      const want = name == null || name === '' || name === 'none' ? null : name;
      if (want !== null && (typeof want !== 'string' || !own(BEDS, want))) return;
      S.wantAmbient = want;
      applyDesired();
    } catch (e) { /* 무시 */ }
  }

  function heartbeat(bpm) {
    try {
      const n = Number(bpm);
      S.wantBpm = n > 0 ? clamp(n, 30, 220) : 0;
      applyDesired();
    } catch (e) { /* 무시 */ }
  }

  function footsteps(opts) {
    try {
      const o = opts || {};
      if (!canPlay()) return noop;
      const steps = clamp(Math.round(Number(o.steps == null ? 8 : o.steps)) || 0, 0, 64);
      const interval = clamp(Number(o.interval == null ? 0.55 : o.interval) || 0.55, 0.18, 4);
      if (!steps) return noop;
      const P = makePatrol(S.G, steps, interval, o.approach !== false);
      S.patrols.push(P);
      startPump(); pump();
      return () => { try { endPatrol(P, true); } catch (e) { /* 무시 */ } };
    } catch (e) { return noop; }
  }

  function stopAll() {
    S.wantAmbient = null; S.wantBpm = 0;
    M.want = null; musicApply();
    try {
      const G = S.G;
      if (!G) return;
      const t = G.ctx.currentTime;
      if (S.bed) { killBed(S.bed, 0.4); S.bed = null; }
      if (S.heart) { killHeart(S.heart); S.heart = null; }
      for (const P of S.patrols.slice()) endPatrol(P, true);
      for (const V of Array.from(G.voices)) killVoice(V, t);
      stopPump();
      stopVoice();
    } catch (e) { /* 무시 */ }
  }

  // 네이티브 전면 화면이 소리를 낼 때(보상형 광고) 잠시 숨을 죽인다. 사용자의 켬/끔 설정은 건드리지 않는다
  function duck(on) { S.ducked = !!on; applyMaster(false); }

  // 정적 — 배경 소리와 음악을 0.03초 만에 끊었다가 sec 초 뒤 천천히 되살린다(절정 박자의 fx 'hush').
  function hush(sec) {
    const G = S.G;
    if (!G) return;
    try {
      const t = G.ctx.currentTime;
      const hold = clamp(Number(sec) || 4, 0.5, 12);
      [[G.amb.gain, 0.8], [G.mus.gain, MUSIC_GAIN]].forEach(([p, keep]) => {
        p.cancelScheduledValues(t); p.setValueAtTime(p.value, t); p.linearRampToValueAtTime(0, t + 0.03);
        p.setTargetAtTime(keep, t + hold, 0.7);
      });
    } catch (e) { /* 소리 없음 */ }
  }

  // ── 진단(실험실·자동 QA 용) ──
  function meter() {
    const G = S.G;
    if (!G) return { peak: 0, rms: 0, state: 'none', time: 0 };
    try {
      if (!G.tap) {
        G.tap = G.ctx.createAnalyser(); G.tap.fftSize = 2048; G.tap.smoothingTimeConstant = 0;
        G.clip.connect(G.tap); G.tapData = new Float32Array(G.tap.fftSize);
      }
      const d = G.tapData;
      G.tap.getFloatTimeDomainData(d);
      let peak = 0, sum = 0;
      for (let i = 0; i < d.length; i++) { const a = d[i] < 0 ? -d[i] : d[i]; if (a > peak) peak = a; sum += d[i] * d[i]; }
      return { peak, rms: Math.sqrt(sum / d.length), state: G.ctx.state, time: G.ctx.currentTime };
    } catch (e) { return { peak: 0, rms: 0, state: G.ctx.state, time: G.ctx.currentTime }; }
  }

  // 같은 합성 경로를 OfflineAudioContext 로 돌려 최댓값·실효값을 잰다.
  // spec: { sfx?: name | [name…], gap?: 초, ambient?: name, heartbeat?: bpm, footsteps?: {steps, interval, approach},
  //         seconds?: 3, bypass?: bool(컴프레서 앞 신호), samples?: bool(모노 합 샘플도 돌려준다) }
  function render(spec) {
    return new Promise((resolve, reject) => {
      try {
        const q = spec || {};
        const OAC = hasWindow() && (window.OfflineAudioContext || window.webkitOfflineAudioContext);
        if (!OAC) { reject(new Error('OfflineAudioContext 없음')); return; }
        const sr = (S.G && S.G.sr) || 44100, secs = clamp(Number(q.seconds) || 3, 0.2, 40);
        const ctx = new OAC(2, Math.ceil(sr * secs), sr), G = buildGraph(ctx);
        if (q.bypass) { G.master.disconnect(); G.master.connect(ctx.destination); }
        const names = q.sfx ? [].concat(q.sfx) : [];
        names.forEach((n, i) => { if (own(VOICES, n)) VOICES[n](G, 0.05 + i * (Number(q.gap) || 0), null); });
        if (q.ambient && own(BEDS, q.ambient)) {
          const B = makeBed(G, q.ambient);
          B.out.gain.value = 1;
          if (B.sched) B.sched(secs);
        }
        if (q.heartbeat > 0) {
          const H = makeHeart(G, clamp(Number(q.heartbeat), 30, 220));
          H.out.gain.value = 1;
          H.next = 0.05;
          let guard = 0;
          while (H.next < secs - 0.4 && guard++ < 400) schedHeart(H, secs - 0.4);
        }
        if (q.footsteps) {
          const f = q.footsteps, P = makePatrol(G, f.steps || 8, f.interval || 0.55, f.approach !== false);
          while (!P.done && P.i < P.steps && P.next < secs) schedPatrol(P, secs);
          P.done = true;
        }
        let settled = false;
        const finish = (buf) => {
          if (settled) return;
          settled = true;
          const n = buf.length, mono = q.samples ? new Float32Array(n) : null;
          let peak = 0, sum = 0;
          for (let c = 0; c < buf.numberOfChannels; c++) {
            const d = buf.getChannelData(c);
            for (let i = 0; i < n; i++) {
              const a = d[i] < 0 ? -d[i] : d[i];
              if (a > peak) peak = a;
              sum += d[i] * d[i];
              if (mono) mono[i] += d[i] / buf.numberOfChannels;
            }
          }
          resolve({ peak, rms: Math.sqrt(sum / (n * buf.numberOfChannels)), seconds: secs, sampleRate: sr, samples: mono });
        };
        ctx.oncomplete = (e) => finish(e.renderedBuffer);
        const p = ctx.startRendering();
        if (p && typeof p.then === 'function') p.then(finish, reject);
      } catch (e) { reject(e); }
    });
  }

  function state() {
    const G = S.G;
    return {
      context: G ? G.ctx.state : 'none', unlocked: S.unlocked, enabled: S.enabled, volume: S.volume,
      ambient: S.bed ? S.bed.name : null, wantAmbient: S.wantAmbient,
      music: M.cur ? M.cur.id : null, wantMusic: M.want, musicPaused: M.cur ? M.cur.el.paused : null, bpm: S.heart ? S.heart.to : 0, wantBpm: S.wantBpm,
      voices: G ? G.voices.size : 0, patrols: S.patrols.length, pumping: !!S.timer,
      clips: Object.keys(CLIPS).map((n) => n + ':' + (!CL[n] ? 'none' : CL[n].missing ? 'fallback' : CL[n].ready && CL[n].blessed ? 'ready' : 'loading')).join(' '),
      ambGain: G ? Math.round(G.amb.gain.value * 100) / 100 : null,
    };
  }

  return {
    unlock,
    get unlocked() { return S.unlocked; },
    setEnabled,
    isEnabled() { return S.enabled; },
    setVolume,
    sfx,
    voice: voiceClip,
    voicePrime,
    fadeVoice,
    stopVoice,
    voiceBusy,
    ambient,
    music,
    heartbeat,
    footsteps,
    stopAll,
    duck,
    hush,
    debug: { sfxNames: SFX_NAMES.slice(), ambientNames: AMBIENT_NAMES.slice(), state, meter, render },
  };
})();
