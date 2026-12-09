// Zero-Asset Procedural WebAudio Martial-Arts SFX Synthesizer for Hajimi 3D Brawl
// Synthesizes crisp punch/kick sub-bass impacts, transient cracks, sword metallic rings, swing whooshes,
// hollow wood tree-smashes, and KO gongs with 0 external audio files!

export function createDojoSfx() {
  let ctx = null;
  let muted = false;
  let noiseBuf = null;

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
    if (!noiseBuf && ctx) {
      const len = Math.floor(ctx.sampleRate * 0.45);
      noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        d[i] = Math.random() * 2 - 1;
      }
    }
    return ctx;
  }

  function unlock() {
    ensureContext();
  }

  function playWhoosh(pitchMul = 1.0) {
    const c = ensureContext();
    if (!c || c.state !== 'running' || !noiseBuf) return;
    const now = c.currentTime;
    const src = c.createBufferSource();
    src.buffer = noiseBuf;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.setValueAtTime(2.2, now);
    bp.frequency.setValueAtTime(520 * pitchMul, now);
    bp.frequency.exponentialRampToValueAtTime(140 * pitchMul, now + 0.16);

    const g = c.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.11, now + 0.03);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.17);

    src.connect(bp).connect(g).connect(c.destination);
    src.start(now);
    src.stop(now + 0.18);
  }

  function playHit({ heavy = false, isBlade = false, isFinisher = false } = {}) {
    const c = ensureContext();
    if (!c || c.state !== 'running') return;
    const now = c.currentTime;

    // 1. Sub-bass chest/body impact thump (175Hz -> 36Hz pitch drop)
    const osc = c.createOscillator();
    osc.type = heavy || isFinisher ? 'triangle' : 'sine';
    const startHz = isFinisher ? 210 : heavy ? 175 : 150;
    const endHz = isFinisher ? 30 : 38;
    const dur = isFinisher ? 0.24 : heavy ? 0.17 : 0.12;
    osc.frequency.setValueAtTime(startHz, now);
    osc.frequency.exponentialRampToValueAtTime(endHz, now + dur);

    const og = c.createGain();
    og.gain.setValueAtTime(isFinisher ? 0.44 : heavy ? 0.34 : 0.24, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(og).connect(c.destination);
    osc.start(now);
    osc.stop(now + dur + 0.01);

    // 2. Crisp leather/slap transient crack (1.1kHz - 2.2kHz burst)
    if (noiseBuf) {
      const nSrc = c.createBufferSource();
      nSrc.buffer = noiseBuf;
      const hp = c.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.setValueAtTime(heavy ? 1250 : 1650, now);
      hp.Q.setValueAtTime(1.4, now);
      const ng = c.createGain();
      ng.gain.setValueAtTime(isFinisher ? 0.36 : heavy ? 0.27 : 0.19, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.085 : 0.055));
      nSrc.connect(hp).connect(ng).connect(c.destination);
      nSrc.start(now);
      nSrc.stop(now + 0.095);
    }

    // 3. Hardwood bokken / cyber-blade harmonic snap
    if (isBlade || isFinisher) {
      const bOsc = c.createOscillator();
      bOsc.type = 'sawtooth';
      bOsc.frequency.setValueAtTime(isFinisher ? 680 : 520, now);
      bOsc.frequency.exponentialRampToValueAtTime(190, now + 0.11);
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(2600, now);
      const bg = c.createGain();
      bg.gain.setValueAtTime(0.14, now);
      bg.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      bOsc.connect(lp).connect(bg).connect(c.destination);
      bOsc.start(now);
      bOsc.stop(now + 0.13);
    }
  }

  function playTreeHit() {
    const c = ensureContext();
    if (!c || c.state !== 'running') return;
    const now = c.currentTime;

    // Hollow wooden trunk resonance (210Hz + 335Hz) + rustling foliage
    for (const [hz, amp] of [[195, 0.28], [328, 0.14]]) {
      const o = c.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(hz, now);
      o.frequency.exponentialRampToValueAtTime(hz * 0.46, now + 0.16);
      const g = c.createGain();
      g.gain.setValueAtTime(amp, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.17);
      o.connect(g).connect(c.destination);
      o.start(now);
      o.stop(now + 0.18);
    }
    if (noiseBuf) {
      const ns = c.createBufferSource();
      ns.buffer = noiseBuf;
      const bp = c.createBiquadFilter();
      bp.type = 'highpass';
      bp.frequency.setValueAtTime(1900, now);
      const g = c.createGain();
      g.gain.setValueAtTime(0.11, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      ns.connect(bp).connect(g).connect(c.destination);
      ns.start(now);
      ns.stop(now + 0.3);
    }
  }

  function playKo() {
    const c = ensureContext();
    if (!c || c.state !== 'running') return;
    const now = c.currentTime;
    for (const [hz, gain, dur] of [[130.8, 0.32, 0.65], [196.0, 0.20, 0.55], [392.0, 0.12, 0.45]]) {
      const o = c.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(hz, now);
      o.frequency.exponentialRampToValueAtTime(hz * 0.96, now + dur);
      const g = c.createGain();
      g.gain.setValueAtTime(gain, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + dur);
      o.connect(g).connect(c.destination);
      o.start(now);
      o.stop(now + dur + 0.02);
    }
  }

  return {
    unlock,
    playWhoosh,
    playHit,
    playTreeHit,
    playKo,
    isMuted: () => muted,
    toggleMute() {
      muted = !muted;
      if (!muted) ensureContext();
      return muted;
    },
  };
}
