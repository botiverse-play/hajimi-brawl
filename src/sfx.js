// Zero-Asset Procedural Martial-Arts Foley & Spatial 3D Audio powered by `@holtjs/stage/audio`
// Uses `renderFoley`, `createVariantPicker`, `buildStepWoodFoley` & `computeSpatialAudio3D` for non-repeating
// Chamberlin-SVF + modal-resonance combat impacts and true 3D camera-relative stereo panning!

import {
  buildStepWoodFoley,
  computeSpatialAudio3D,
  createVariantPicker,
  renderFoley,
} from '@holtjs/stage/audio';

export function createDojoSfx() {
  let ctx = null;
  let muted = false;
  let bank = null;

  const lightHitPicker = createVariantPicker(4, 0x101);
  const heavyHitPicker = createVariantPicker(4, 0x202);
  const bladeHitPicker = createVariantPicker(4, 0x303);
  const whooshPicker = createVariantPicker(4, 0x404);
  const stepPicker = createVariantPicker(4, 0x505);

  function pcmToBuffer(c, samples, sr) {
    const buf = c.createBuffer(1, samples.length, sr);
    buf.getChannelData(0).set(samples);
    return buf;
  }

  function buildFoleyBank(c) {
    const sr = c.sampleRate;
    const lightHits = [];
    const heavyHits = [];
    const bladeHits = [];
    const whooshes = [];
    const steps = [];

    for (let v = 0; v < 4; v++) {
      const fShift = 1 + (v - 1.5) * 0.06;
      lightHits.push(
        pcmToBuffer(
          c,
          renderFoley(
            [
              { kind: 'modal', f: 162 * fShift, f1: 42, slide: 0.11, a: 0.002, d: 0.12, vol: 0.68, harm2: 0.22 },
              { kind: 'noise', color: 'pink', a: 0.001, h: 0.008, d: 0.055, bp: 1580 * fShift, bp1: 720, q: 1.35, vol: 0.52, seed: 110 + v },
            ],
            sr,
          ),
          sr,
        ),
      );
      heavyHits.push(
        pcmToBuffer(
          c,
          renderFoley(
            [
              { kind: 'modal', f: 198 * fShift, f1: 31, slide: 0.19, a: 0.002, d: 0.22, vol: 0.85, harm2: 0.35 },
              { kind: 'modal', f: 96 * fShift, f1: 28, slide: 0.22, a: 0.003, d: 0.24, vol: 0.65 },
              { kind: 'noise', color: 'white', a: 0.001, h: 0.012, d: 0.085, bp: 1280 * fShift, bp1: 420, q: 1.2, vol: 0.62, seed: 210 + v },
            ],
            sr,
          ),
          sr,
        ),
      );
      bladeHits.push(
        pcmToBuffer(
          c,
          renderFoley(
            [
              { kind: 'modal', f: 640 * fShift, f1: 215, slide: 0.12, a: 0.001, d: 0.16, vol: 0.56, harm2: 0.42 },
              { kind: 'modal', f: 1240 * fShift, f1: 880, slide: 0.09, a: 0.001, d: 0.14, vol: 0.34, harm2: 0.28 },
              { kind: 'modal', f: 175 * fShift, f1: 38, slide: 0.15, a: 0.002, d: 0.17, vol: 0.72 },
              { kind: 'noise', color: 'white', a: 0.001, h: 0.008, d: 0.07, bp: 2400 * fShift, bp1: 950, q: 1.8, vol: 0.48, seed: 310 + v },
            ],
            sr,
          ),
          sr,
        ),
      );
      whooshes.push(
        pcmToBuffer(
          c,
          renderFoley(
            [
              { kind: 'noise', color: 'pink', curve: 'cosine', a: 0.025, h: 0.02, d: 0.13, bp: 560 * fShift, bp1: 165, q: 2.1, lp: 2400, vol: 0.44, seed: 410 + v },
            ],
            sr,
          ),
          sr,
        ),
      );
      steps.push(pcmToBuffer(c, renderFoley(buildStepWoodFoley(v), sr), sr));
    }

    const treeHit = pcmToBuffer(
      c,
      renderFoley(
        [
          { kind: 'modal', f: 205, f1: 88, slide: 0.16, a: 0.002, d: 0.20, vol: 0.78, harm2: 0.32 },
          { kind: 'modal', f: 342, f1: 156, slide: 0.14, a: 0.002, d: 0.16, vol: 0.48 },
          { kind: 'noise', color: 'pink', a: 0.005, h: 0.04, d: 0.28, hp: 1650, lp: 6200, vol: 0.40, seed: 777 },
        ],
        sr,
      ),
      sr,
    );

    const koGong = pcmToBuffer(
      c,
      renderFoley(
        [
          { kind: 'modal', f: 130.8, f1: 124.0, slide: 0.65, a: 0.003, d: 0.68, vol: 0.80, harm2: 0.38 },
          { kind: 'modal', f: 196.0, f1: 190.0, slide: 0.55, a: 0.004, d: 0.56, vol: 0.52, harm2: 0.25 },
          { kind: 'modal', f: 392.0, f1: 382.0, slide: 0.42, a: 0.004, d: 0.44, vol: 0.34 },
        ],
        sr,
      ),
      sr,
    );

    const guardBlock = pcmToBuffer(
      c,
      renderFoley(
        [
          { kind: 'modal', f: 148, f1: 72, slide: 0.09, a: 0.001, d: 0.11, vol: 0.72, harm2: 0.18 },
          { kind: 'modal', f: 420, f1: 290, slide: 0.07, a: 0.001, d: 0.09, vol: 0.42 },
          { kind: 'noise', color: 'brown', a: 0.001, h: 0.012, d: 0.07, lp: 1200, vol: 0.48, seed: 808 },
        ],
        sr,
      ),
      sr,
    );

    const parryBell = pcmToBuffer(
      c,
      renderFoley(
        [
          { kind: 'modal', f: 1480, f1: 1460, slide: 0.28, a: 0.001, d: 0.34, vol: 0.68, harm2: 0.35 },
          { kind: 'modal', f: 2218, f1: 2190, slide: 0.24, a: 0.001, d: 0.28, vol: 0.52, harm2: 0.24 },
          { kind: 'modal', f: 2960, f1: 2920, slide: 0.18, a: 0.001, d: 0.20, vol: 0.36 },
          { kind: 'noise', color: 'white', a: 0.001, h: 0.005, d: 0.045, bp: 3600, q: 2.4, vol: 0.42, seed: 909 },
        ],
        sr,
      ),
      sr,
    );

    return { lightHits, heavyHits, bladeHits, whooshes, steps, treeHit, koGong, guardBlock, parryBell };
  }

  let bankBuilding = false;
  function ensureContext() {
    if (muted) return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!ctx) {
      try {
        ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    if (ctx && !bank && !bankBuilding) {
      bankBuilding = true;
      // Synthesize Foley buffers off the immediate input event tick so pointerdown never drops a frame
      setTimeout(() => {
        try {
          if (ctx && !bank) bank = buildFoleyBank(ctx);
        } finally {
          bankBuilding = false;
        }
      }, 0);
    }
    return ctx;
  }

  function playSpatialBuffer(buf, gainVal = 0.5, playbackRate = 1.0, spatial = null) {
    const c = ensureContext();
    if (!c || c.state !== 'running' || !buf) return;
    const src = c.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = playbackRate;

    let vol = gainVal;
    let pan = 0;
    if (spatial?.sourcePos && spatial?.listenerPos && spatial?.listenerFwd) {
      const mix = computeSpatialAudio3D(
        {
          position: spatial.listenerPos,
          forward: spatial.listenerFwd,
          up: [0, 1, 0],
        },
        {
          position: spatial.sourcePos,
          refDistance: 3.5,
          maxDistance: 24.0,
          rolloffFactor: 0.85,
        },
      );
      vol *= Math.max(0.28, mix.directGain);
      pan = Math.max(-0.85, Math.min(0.85, mix.pan));
    }

    const g = c.createGain();
    g.gain.value = vol;
    if (typeof c.createStereoPanner === 'function' && Math.abs(pan) > 0.01) {
      const p = c.createStereoPanner();
      p.pan.value = pan;
      src.connect(g).connect(p).connect(c.destination);
    } else {
      src.connect(g).connect(c.destination);
    }
    src.start();
  }

  return {
    unlock() {
      ensureContext();
    },
    playWhoosh(pitchMul = 1.0, spatial = null) {
      ensureContext();
      if (!bank) return;
      playSpatialBuffer(bank.whooshes[whooshPicker.next()], 0.28, pitchMul, spatial);
    },
    playFootstep(spatial = null) {
      ensureContext();
      if (!bank) return;
      playSpatialBuffer(bank.steps[stepPicker.next()], 0.18, 0.95 + Math.random() * 0.12, spatial);
    },
    playHit({ heavy = false, isBlade = false, isFinisher = false, spatial = null } = {}) {
      ensureContext();
      if (!bank) return;
      if (isBlade) {
        playSpatialBuffer(bank.bladeHits[bladeHitPicker.next()], isFinisher ? 0.72 : 0.56, isFinisher ? 0.92 : 1.0, spatial);
      } else if (heavy || isFinisher) {
        playSpatialBuffer(bank.heavyHits[heavyHitPicker.next()], isFinisher ? 0.76 : 0.58, isFinisher ? 0.88 : 1.0, spatial);
      } else {
        playSpatialBuffer(bank.lightHits[lightHitPicker.next()], 0.44, 1.0, spatial);
      }
    },
    playTreeHit(spatial = null) {
      ensureContext();
      if (!bank) return;
      playSpatialBuffer(bank.treeHit, 0.62, 0.96 + Math.random() * 0.08, spatial);
    },
    playKo(spatial = null) {
      ensureContext();
      if (!bank) return;
      playSpatialBuffer(bank.koGong, 0.68, 1.0, spatial);
    },
    playGuardBlock(spatial = null) {
      ensureContext();
      if (!bank) return;
      playSpatialBuffer(bank.guardBlock, 0.58, 0.96 + Math.random() * 0.08, spatial);
    },
    playParryBell(spatial = null) {
      ensureContext();
      if (!bank) return;
      playSpatialBuffer(bank.parryBell, 0.74, 1.0, spatial);
    },
    isMuted: () => muted,
    toggleMute() {
      muted = !muted;
      if (!muted) ensureContext();
      return muted;
    },
  };
}
