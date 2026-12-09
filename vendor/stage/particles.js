// src/particles.ts
const PARTICLE_RECT = 0;
const PARTICLE_SPARKLE = 1;
const PARTICLE_BUBBLE = 2;
const PARTICLE_WAKE = 3;
/** Fade & envelope curves for pooled particles. */
const FADE_PUNCH = 0;
const FADE_SINE = 1;
const FADE_FLICKER = 2;
const FADE_EASE = 3;
const FADE_LINEAR = 4;
const FLAG_SIZE_POP = 1;
/**
* Fixed-capacity SoA TypedArray particle pool (zero GC allocations per spawn or frame).
* Supports 2.5D z-gravity bursts/sparks, 2D ground puffs/wakes, and ambient floating particles.
*/
var ParticlePool = class {
	capacity;
	overwriteOldest;
	px;
	py;
	pz;
	vx;
	vy;
	vz;
	drag;
	gravZ;
	gravY;
	wobbleAmp;
	wobbleFreq;
	phase;
	life;
	maxLife;
	col;
	size;
	alpha;
	grow;
	shape;
	fade;
	flags;
	#cursor = 0;
	#activeCount = 0;
	constructor(opts) {
		const cfg = typeof opts === "number" ? { capacity: opts } : opts;
		const n = Math.max(1, Math.floor(cfg.capacity));
		this.capacity = n;
		this.overwriteOldest = cfg.overwriteOldest !== false;
		this.px = new Float32Array(n);
		this.py = new Float32Array(n);
		this.pz = new Float32Array(n);
		this.vx = new Float32Array(n);
		this.vy = new Float32Array(n);
		this.vz = new Float32Array(n);
		this.drag = new Float32Array(n);
		this.gravZ = new Float32Array(n);
		this.gravY = new Float32Array(n);
		this.wobbleAmp = new Float32Array(n);
		this.wobbleFreq = new Float32Array(n);
		this.phase = new Float32Array(n);
		this.life = new Float32Array(n);
		this.maxLife = new Float32Array(n);
		this.col = new Uint32Array(n);
		this.size = new Float32Array(n);
		this.alpha = new Float32Array(n);
		this.grow = new Float32Array(n);
		this.shape = new Uint8Array(n);
		this.fade = new Uint8Array(n);
		this.flags = new Uint8Array(n);
	}
	get activeCount() {
		return this.#activeCount;
	}
	isAnimating() {
		return this.#activeCount > 0;
	}
	clear() {
		this.life.fill(0);
		this.#activeCount = 0;
		this.#cursor = 0;
	}
	allocSlot(cap) {
		const limit = Math.max(1, Math.min(this.capacity, Math.floor(cap)));
		if (this.overwriteOldest) {
			const idx = this.#cursor % limit;
			this.#cursor = (idx + 1) % limit;
			return idx;
		}
		for (let i = 0; i < limit; i++) {
			const idx = (this.#cursor + i) % limit;
			if (this.life[idx] <= 0) {
				this.#cursor = (idx + 1) % limit;
				return idx;
			}
		}
		return -1;
	}
	writeSlot(activeCap, x, y, z, vx, vy, vz, drag, gravityZ, gravityY, wobbleAmp, wobbleFreq, phase, life, color, size, alpha, grow, shape, fade, flags) {
		if (!(life > 0)) return -1;
		const i = this.allocSlot(activeCap);
		if (i < 0) return -1;
		const wasDead = this.life[i] <= 0;
		this.px[i] = x;
		this.py[i] = y;
		this.pz[i] = z;
		this.vx[i] = vx;
		this.vy[i] = vy;
		this.vz[i] = vz;
		this.drag[i] = drag;
		this.gravZ[i] = gravityZ;
		this.gravY[i] = gravityY;
		this.wobbleAmp[i] = wobbleAmp;
		this.wobbleFreq[i] = wobbleFreq;
		this.phase[i] = phase;
		this.life[i] = life;
		this.maxLife[i] = life;
		this.col[i] = color >>> 0;
		this.size[i] = size;
		this.alpha[i] = alpha;
		this.grow[i] = grow;
		this.shape[i] = shape;
		this.fade[i] = fade;
		this.flags[i] = flags;
		if (wasDead) this.#activeCount++;
		return i;
	}
	/** Spawn a single particle with full physics/rendering options. Returns slot index or -1 if dropped. */
	spawn(opts, activeCap = this.capacity) {
		return this.writeSlot(activeCap, opts.x, opts.y, opts.z ?? 0, opts.vx ?? 0, opts.vy ?? 0, opts.vz ?? 0, opts.drag ?? 0, opts.gravityZ ?? 0, opts.gravityY ?? 0, opts.wobbleAmp ?? 0, opts.wobbleFreq ?? 0, opts.phase ?? 0, opts.life, opts.color, opts.size ?? 2, opts.alpha ?? 1, opts.grow ?? 6.5, opts.shape ?? 0, opts.fade ?? 0, opts.flags ?? 0);
	}
	/** Radial 2.5D burst of pixel bits (enemy death pop, confetti, crate break, fireworks). */
	burst(x, y, opts, activeCap = this.capacity) {
		const scale = opts.liteScale ?? 1;
		const n = Math.max(1, Math.round(opts.count * scale));
		const col2 = opts.color2 ?? opts.color;
		const size = opts.size ?? 2;
		const life = opts.life ?? .35;
		const drag = opts.drag ?? 3;
		const gravityZ = opts.gravityZ ?? 260;
		const zMin = opts.zMin ?? 40;
		const zSpan = opts.zSpan ?? 70;
		const yScale = opts.yScale ?? .7;
		const shape = opts.shape ?? 0;
		for (let k = 0; k < n; k++) {
			const a = k / n * Math.PI * 2 + Math.random() * .6;
			const s = opts.speed * (.55 + Math.random() * .6);
			this.writeSlot(activeCap, x, y, 0, Math.cos(a) * s, Math.sin(a) * s * yScale, zMin + Math.random() * zSpan, drag, gravityZ, 0, 0, 0, 0, life * (.75 + Math.random() * .5), k % 2 ? col2 : opts.color, size, 1, 6.5, shape, 0, 1);
		}
	}
	/** Directional narrow-fan hit sparks flying away along `angle` (radians). */
	sparks(x, y, angle, opts, activeCap = this.capacity) {
		const scale = opts.liteScale ?? 1;
		const n = Math.max(1, Math.round(opts.count * scale));
		const speed = opts.speed ?? 110;
		const spread = opts.spread ?? 1.6;
		const size = opts.size ?? 1;
		const drag = opts.drag ?? 3;
		const gravityZ = opts.gravityZ ?? 260;
		const baseLife = opts.life ?? .18;
		for (let k = 0; k < n; k++) {
			const a = angle + (Math.random() - .5) * spread;
			const s = speed * (.6 + Math.random() * .7);
			this.writeSlot(activeCap, x, y, 0, Math.cos(a) * s, Math.sin(a) * s * .75, 20 + Math.random() * 50, drag, gravityZ, 0, 0, 0, 0, baseLife + Math.random() * .12, opts.color, size + (k === 0 ? 1 : 0), 1, 6.5, 0, 0, 1);
		}
	}
	/** Ground footstep dust puff or expanding elliptical water wake. */
	puff(x, y, opts, activeCap = this.capacity) {
		const shape = opts.shape ?? 0;
		return this.writeSlot(activeCap, x, y, 0, opts.vx ?? 0, opts.vy ?? 0, 0, 0, 0, opts.gravityY ?? (shape === 3 ? 0 : 12), 0, 0, 0, opts.life, opts.color, opts.size, opts.alpha ?? .75, opts.grow ?? 6.5, shape, shape === 3 ? 4 : 3, 0);
	}
	/** Advance all active particles by `dt` seconds. Returns current active count. */
	step(dt, nowMs = 0) {
		if (this.#activeCount === 0 || !(dt > 0)) return this.#activeCount;
		const clampedDt = Math.min(dt, .1);
		const L = this.life;
		const n = this.capacity;
		let alive = 0;
		const tSec = nowMs / 1e3;
		for (let i = 0; i < n; i++) {
			if (L[i] <= 0) continue;
			const rem = L[i] - clampedDt;
			L[i] = rem;
			if (rem <= 0) continue;
			alive++;
			const wobble = this.wobbleAmp[i] ? Math.sin(tSec * this.wobbleFreq[i] + this.phase[i]) * this.wobbleAmp[i] : 0;
			this.px[i] += (this.vx[i] + wobble) * clampedDt;
			this.py[i] += this.vy[i] * clampedDt;
			const gy = this.gravY[i];
			if (gy) this.vy[i] += gy * clampedDt;
			const d = this.drag[i];
			if (d) {
				const keep = Math.max(0, 1 - d * clampedDt);
				this.vx[i] *= keep;
				this.vy[i] *= keep;
			}
			const gz = this.gravZ[i];
			if (gz || this.vz[i] || this.pz[i]) {
				this.vz[i] -= gz * clampedDt;
				const nextZ = this.pz[i] + this.vz[i] * clampedDt;
				this.pz[i] = nextZ > 0 ? nextZ : 0;
			}
		}
		this.#activeCount = alive;
		return alive;
	}
};
/**
* Render all active particles in `pool` onto any Stage2D-compatible `Graphics` surface.
* Zero renderer import so lightweight headless or UI bundles never pull WebGL/Canvas2D renderers.
*/
function drawParticlePool(g, pool, nowMs = 0, worldView, cullPad = 16) {
	if (pool.activeCount === 0) return;
	const L = pool.life;
	const M = pool.maxLife;
	const n = pool.capacity;
	const minX = worldView ? worldView.x - cullPad : -1e400;
	const maxX = worldView ? worldView.right + cullPad : 1e400;
	const minY = worldView ? worldView.y - cullPad : -1e400;
	const maxY = worldView ? worldView.bottom + cullPad : 1e400;
	for (let i = 0; i < n; i++) {
		const rem = L[i];
		if (rem <= 0) continue;
		const x = pool.px[i];
		const y = pool.py[i] - pool.pz[i];
		if (x < minX || x > maxX || y < minY || y > maxY) continue;
		const k = rem / M[i];
		const age = 1 - k;
		const baseAlpha = pool.alpha[i];
		const fade = pool.fade[i];
		let a;
		if (fade === 0) a = baseAlpha * (k * 1.6 > 1 ? 1 : k * 1.6);
		else if (fade === 1) a = baseAlpha * Math.sin(age * Math.PI);
		else if (fade === 2) a = baseAlpha * Math.sin(age * Math.PI) * (.55 + .45 * Math.sin(nowMs / 180 + pool.phase[i]));
		else if (fade === 3) a = baseAlpha * k * (1 - age * .35);
		else a = baseAlpha * k;
		if (a <= .005) continue;
		const col = pool.col[i];
		const shape = pool.shape[i];
		const baseSize = pool.size[i];
		if (shape === 3) {
			const rx = baseSize + (1 - k * k) * pool.grow[i];
			const ry = rx * .45;
			g.lineStyle(1, col, a);
			g.strokeEllipse(x, y, rx * 2, ry * 2);
		} else if (shape === 2) {
			g.lineStyle(1, col, a);
			g.strokeCircle(x, y, baseSize);
		} else if (shape === 1) {
			const s = baseSize * (.6 + .4 * Math.sin(age * Math.PI));
			g.fillStyle(col, a);
			g.fillRect(x - s, y - .5, s * 2, 1);
			g.fillRect(x - .5, y - s, 1, s * 2);
		} else {
			const s = baseSize + (pool.flags[i] & 1 && k > .6 ? 1 : 0);
			g.fillStyle(col, a);
			g.fillRect(Math.round(x - s / 2), Math.round(y - s / 2), s, s);
		}
	}
}
const AMBIENT_DEFAULT_COLOR = {
	firefly: 0xffe484,
	petal: 0xffb7ce,
	sparkle: 0xfff6d6,
	ember: 0xff9347,
	bubble: 0xc2ecff
};
/**
* Viewport-culled continuous ambient emitter scheduler writing directly into a shared `ParticlePool`.
* Tracks `visibleActive` so DemandPacer sleeps when no emitter is in view.
*/
var AmbientEmitterPool = class {
	pool;
	#emitters = [];
	#carry = [];
	#visibleActive = false;
	#spawnOpts = {
		x: 0,
		y: 0,
		vx: 0,
		vy: 0,
		wobbleAmp: 0,
		wobbleFreq: 0,
		phase: 0,
		life: 1,
		color: 0,
		size: 2,
		alpha: 1,
		shape: 0,
		fade: 1
	};
	constructor(pool) {
		this.pool = pool;
	}
	get emitters() {
		return this.#emitters;
	}
	get visibleActive() {
		return this.#visibleActive;
	}
	setEmitters(next) {
		this.#emitters = [...next];
		this.#carry = this.#emitters.map(() => 0);
		if (!this.#emitters.length) this.#visibleActive = false;
	}
	isAnimating() {
		return this.#visibleActive || this.pool.isAnimating();
	}
	emitOne(em, scale) {
		const ang = Math.random() * Math.PI * 2;
		const rad = Math.sqrt(Math.random()) * em.radius * scale;
		const s = this.#spawnOpts;
		s.x = em.x * scale + Math.cos(ang) * rad;
		s.y = em.y * scale + Math.sin(ang) * rad * .72;
		s.phase = Math.random() * Math.PI * 2;
		s.color = em.color ?? AMBIENT_DEFAULT_COLOR[em.kind];
		if (em.kind === "firefly") {
			s.vx = (Math.random() - .5) * 7;
			s.vy = -2 - Math.random() * 4;
			s.wobbleAmp = 5;
			s.wobbleFreq = 1e3 / 260;
			s.life = 1.9 + Math.random() * 1.2;
			s.size = 2;
			s.alpha = 1;
			s.shape = 0;
			s.fade = 2;
		} else if (em.kind === "petal") {
			s.vx = 5 + Math.random() * 7;
			s.vy = 4 + Math.random() * 5;
			s.wobbleAmp = 5;
			s.wobbleFreq = 1e3 / 260;
			s.life = 2 + Math.random() * 1;
			s.size = 2;
			s.alpha = .85;
			s.shape = 0;
			s.fade = 1;
		} else if (em.kind === "ember") {
			s.vx = (Math.random() - .5) * 6;
			s.vy = -12 - Math.random() * 10;
			s.wobbleAmp = 0;
			s.wobbleFreq = 0;
			s.life = .95 + Math.random() * .65;
			s.size = 1.5;
			s.alpha = .85;
			s.shape = 0;
			s.fade = 1;
		} else if (em.kind === "bubble") {
			s.vx = (Math.random() - .5) * 3;
			s.vy = -7 - Math.random() * 6;
			s.wobbleAmp = 0;
			s.wobbleFreq = 0;
			s.life = 1.3 + Math.random() * .8;
			s.size = 2.5;
			s.alpha = .85;
			s.shape = 2;
			s.fade = 1;
		} else {
			s.vx = (Math.random() - .5) * 3;
			s.vy = -3 - Math.random() * 4;
			s.wobbleAmp = 0;
			s.wobbleFreq = 0;
			s.life = .75 + Math.random() * .45;
			s.size = 2;
			s.alpha = .85;
			s.shape = 1;
			s.fade = 1;
		}
		this.pool.spawn(s);
	}
	/** Advance emitters (spawning visible particles into `this.pool`) and step `this.pool`. */
	step(dt, nowMs, worldView, opts) {
		this.#visibleActive = false;
		const clampedDt = dt > 0 ? Math.min(dt, .1) : 0;
		const scale = opts?.coordScale ?? 16;
		const dusk = opts?.dusk ?? 0;
		if (!!!opts?.reducedMotion && worldView && this.#emitters.length) for (let i = 0; i < this.#emitters.length; i++) {
			const em = this.#emitters[i];
			if (em.duskOnly && dusk <= .04) continue;
			const rate = Number.isFinite(em.rate) && em.rate > 0 ? em.rate : 0;
			if (rate <= 0) continue;
			const ex = em.x * scale;
			const ey = em.y * scale;
			const pad = em.radius * scale + 32;
			if (ex + pad < worldView.x || ex - pad > worldView.right || ey + pad < worldView.y || ey - pad > worldView.bottom) continue;
			this.#visibleActive = true;
			if (clampedDt > 0) {
				this.#carry[i] = Math.min(8, (this.#carry[i] ?? 0) + rate * clampedDt);
				while (this.#carry[i] >= 1) {
					this.#carry[i] -= 1;
					this.emitOne(em, scale);
				}
			}
		}
		this.pool.step(clampedDt, nowMs);
		return this.isAnimating();
	}
};
/**
* Pure hit-feel controller combining capped hitstop (with smooth render lag catch-up) and
* squared-trauma screen shake. Zero DOM, zero renderer coupling — composable by any 2D action game or Mod.
*/
var JuiceController = class {
	level;
	stop = 0;
	lag = 0;
	lastStop = -1e9;
	trauma = 0;
	ox = 0;
	oy = 0;
	#hitstopMax;
	#hitstopGap;
	#lagMax;
	#shakePx;
	#traumaDecay;
	constructor(opts) {
		this.level = opts?.level ?? 2;
		this.#hitstopMax = opts?.hitstopMaxMs ?? 60;
		this.#hitstopGap = opts?.hitstopGapMs ?? 220;
		this.#lagMax = opts?.lagMaxMs ?? 120;
		this.#shakePx = opts?.shakePx ?? [
			0,
			2,
			4
		];
		this.#traumaDecay = opts?.traumaDecayPerSec ?? 1.8;
	}
	reset() {
		this.stop = 0;
		this.lag = 0;
		this.trauma = 0;
		this.ox = 0;
		this.oy = 0;
	}
	setLevel(v) {
		this.level = v;
		if (!v) {
			this.trauma = 0;
			this.ox = 0;
			this.oy = 0;
		}
	}
	/** Hold world simulation rendering still for `ms` on a heavy blow (rate-limited by `gapMs`). */
	hitstop(ms, nowMs, gapMs = this.#hitstopGap) {
		if (nowMs - this.lastStop < gapMs || this.stop > 0) return;
		this.lastStop = nowMs;
		this.stop = Math.min(this.#hitstopMax, ms);
	}
	/** Add camera trauma in `[0, 1]` (squared to compute pixel shake offset). */
	shake(weight) {
		if (this.level) this.trauma = Math.min(1, this.trauma + weight);
	}
	/**
	* Advance hitstop & screen shake for one frame.
	* Returns effective world particle delta in seconds (`0` while held in hitstop).
	*/
	tick(frameMs, nowMs, paused = false) {
		const safeMs = frameMs > 0 ? frameMs : 0;
		if (this.stop > 0) {
			const d = Math.min(safeMs, this.stop);
			this.stop -= d;
			this.lag = Math.min(this.#lagMax, this.lag + d);
		} else if (this.lag > 0) this.lag = Math.max(0, this.lag - safeMs * .5);
		if (paused) {
			this.trauma = 0;
			this.ox = 0;
			this.oy = 0;
		} else if (this.trauma > 0 && this.level) {
			this.trauma = Math.max(0, this.trauma - this.#traumaDecay * safeMs / 1e3);
			const a = (this.#shakePx[this.level] ?? this.#shakePx[2]) * this.trauma * this.trauma;
			const t = nowMs / 1e3;
			this.ox = Math.round(a * (Math.sin(t * 71) * .6 + Math.sin(t * 113 + 1.3) * .4));
			this.oy = Math.round(a * (Math.sin(t * 89 + 2.1) * .6 + Math.sin(t * 131 + .4) * .4));
		} else {
			this.ox = 0;
			this.oy = 0;
		}
		return this.stop > 0 ? 0 : safeMs / 1e3;
	}
};
/**
* Procedural character secondary-motion controller providing volume-preserving (`scaleX * scaleY = 1`)
* spring squash-and-stretch, sharp-turn anticipation squash, landing thud, stride bob, and velocity lean
* for any `SpriteObject`, `ImageObject`, or `Container` without baking extra animation frames.
*/
var LocomotionFeel = class {
	stretch = 0;
	stretchVel = 0;
	lean = 0;
	stridePhase = 0;
	prevDirX = 0;
	prevDirY = 0;
	hadPrevDir = false;
	prevWz = 0;
	prevVz = 0;
	stiffness;
	damping;
	maxLean;
	refSpeed;
	turnSquash;
	landScale;
	bobPx;
	bobFreq;
	out = {
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		offsetY: 0
	};
	constructor(opts = {}) {
		this.stiffness = Math.max(10, opts.stiffness ?? 260);
		const zeta = Math.max(.1, Math.min(2, opts.dampingRatio ?? .62));
		this.damping = 2 * zeta * Math.sqrt(this.stiffness);
		this.maxLean = Math.max(0, opts.maxLeanRad ?? .12);
		this.refSpeed = Math.max(1, opts.referenceSpeed ?? 180);
		this.turnSquash = opts.turnSquash ?? -.18;
		this.landScale = Math.max(0, opts.landSquashScale ?? .0014);
		this.bobPx = Math.max(0, opts.strideBobPx ?? 0);
		this.bobFreq = Math.max(.5, opts.strideFreqHz ?? 7.5);
	}
	/**
	* Inject an instantaneous squash (`amount < 0`, wide & short) or stretch (`amount > 0`, tall & narrow)
	* impulse — e.g. `-0.28` on melee hit/landing, `+0.25` on dash/jump launch.
	*/
	impulse(amount) {
		this.stretch = Math.max(-.55, Math.min(.55, this.stretch + amount));
		return this;
	}
	reset() {
		this.stretch = 0;
		this.stretchVel = 0;
		this.lean = 0;
		this.stridePhase = 0;
		this.hadPrevDir = false;
		this.prevWz = 0;
		this.prevVz = 0;
		this.out.scaleX = 1;
		this.out.scaleY = 1;
		this.out.rotation = 0;
		this.out.offsetY = 0;
		return this;
	}
	/** Advance procedural squash/stretch, turn anticipation, landing thud, and lean by `dtSec` seconds. */
	step(dtSec, input) {
		const dt = Math.min(.1, Math.max(0, dtSec));
		if (dt <= 0) return this.out;
		const { vx, vy } = input;
		const wz = Math.max(0, input.wz ?? 0);
		const speed = Math.hypot(vx, vy);
		if (speed > this.refSpeed * .2) {
			const dx = vx / speed;
			const dy = vy / speed;
			if (this.hadPrevDir) {
				const dot = dx * this.prevDirX + dy * this.prevDirY;
				if (dot < -.25 && this.turnSquash !== 0) this.impulse(this.turnSquash * Math.min(1, (-dot - .25) / .75));
			}
			this.prevDirX = dx;
			this.prevDirY = dy;
			this.hadPrevDir = true;
		} else if (speed < this.refSpeed * .05) this.hadPrevDir = false;
		const vz = (wz - this.prevWz) / dt;
		if (this.prevWz > .5 && wz <= .01) {
			const impactSpeed = Math.max(40, -Math.min(vz, this.prevVz));
			this.impulse(-Math.min(.42, impactSpeed * this.landScale));
		}
		this.prevWz = wz;
		this.prevVz = vz;
		const subSteps = 2;
		const h = dt / subSteps;
		for (let s = 0; s < subSteps; s++) {
			const acc = -this.stiffness * this.stretch - this.damping * this.stretchVel;
			this.stretchVel += acc * h;
			this.stretch += this.stretchVel * h;
		}
		if (Math.abs(this.stretch) < 1e-4 && Math.abs(this.stretchVel) < 1e-4) {
			this.stretch = 0;
			this.stretchVel = 0;
		}
		const targetLean = Math.max(-1, Math.min(1, vx / this.refSpeed)) * this.maxLean;
		const leanAlpha = 1 - Math.exp(-16 * dt);
		this.lean += (targetLean - this.lean) * leanAlpha;
		let offsetY = 0;
		if (this.bobPx > 0 && wz <= .05 && speed > this.refSpeed * .1) {
			const speedNorm = Math.min(1.25, speed / this.refSpeed);
			this.stridePhase = (this.stridePhase + dt * this.bobFreq * speedNorm * Math.PI * 2) % (Math.PI * 2);
			offsetY = -Math.abs(Math.sin(this.stridePhase)) * this.bobPx * speedNorm;
		} else this.stridePhase = 0;
		const clamped = Math.max(-.55, Math.min(.55, this.stretch));
		const sy = Math.exp(clamped);
		this.out.scaleX = 1 / sy;
		this.out.scaleY = sy;
		this.out.rotation = Math.abs(this.lean) < 1e-4 ? 0 : this.lean;
		this.out.offsetY = offsetY;
		return this.out;
	}
	get current() {
		return this.out;
	}
	/** Apply current `scaleX`, `scaleY`, and `rotation` multipliers onto a Stage `DisplayObject`. */
	applyTo(target, baseScaleX = 1, baseScaleY = 1) {
		target.scaleX = baseScaleX * this.out.scaleX;
		target.scaleY = baseScaleY * this.out.scaleY;
		target.rotation = this.out.rotation;
		return this.out;
	}
};
export { AmbientEmitterPool, FADE_EASE, FADE_FLICKER, FADE_LINEAR, FADE_PUNCH, FADE_SINE, FLAG_SIZE_POP, JuiceController, LocomotionFeel, PARTICLE_BUBBLE, PARTICLE_RECT, PARTICLE_SPARKLE, PARTICLE_WAKE, ParticlePool, drawParticlePool };
