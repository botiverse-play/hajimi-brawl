// src/tween.ts
const Easings = {
	linear: (t) => t,
	inQuad: (t) => t * t,
	outQuad: (t) => 1 - (1 - t) * (1 - t),
	inOutQuad: (t) => t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2,
	inCubic: (t) => t * t * t,
	outCubic: (t) => 1 - Math.pow(1 - t, 3),
	inOutCubic: (t) => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2,
	outQuart: (t) => 1 - Math.pow(1 - t, 4),
	inOutSine: (t) => -(Math.cos(Math.PI * t) - 1) / 2,
	outBack: (t) => {
		return 1 + 2.70158 * Math.pow(t - 1, 3) + 1.70158 * Math.pow(t - 1, 2);
	}
};
const MAX_FRAME_DELTA_MS = 100;
const MAX_SPRING_SUBSTEP_MS = 8;
function isOwnerDead(owner) {
	if (!owner) return false;
	return owner.destroyed === true || owner.active === false;
}
function resolveEasing(ease) {
	if (typeof ease === "function") return ease;
	if (ease && ease in Easings) return Easings[ease];
	return Easings.outCubic;
}
/**
* Scene-owned deterministic animation scheduler stepped strictly from `EngineClock.lastDeltaMs`.
* Supports duration-based eased tweens and damped harmonic springs with automatic `owner.onDispose()` cleanup.
*/
var TweenManager = class {
	entries = /* @__PURE__ */ new Set();
	_started = 0;
	_completed = 0;
	_cancelled = 0;
	_errors = 0;
	get hasActive() {
		return this.entries.size > 0;
	}
	get activeCount() {
		return this.entries.size;
	}
	stats() {
		return {
			active: this.entries.size,
			started: this._started,
			completed: this._completed,
			cancelled: this._cancelled,
			errors: this._errors
		};
	}
	safeCall(fn) {
		try {
			fn();
			return true;
		} catch (err) {
			this._errors++;
			console.error("Stage2D tween callback error", err);
			return false;
		}
	}
	/** Start a deterministic duration-based eased tween. */
	to(opts) {
		const from = Number.isFinite(opts.from) ? opts.from : 0;
		const to = Number.isFinite(opts.to) ? opts.to : from;
		const durationMs = Math.max(0, Number.isFinite(opts.durationMs) ? opts.durationMs : 0);
		let delayLeft = Math.max(0, Number.isFinite(opts.delayMs) ? opts.delayMs ?? 0 : 0);
		const ease = resolveEasing(opts.ease);
		const owner = opts.owner ?? null;
		if (isOwnerDead(owner)) return {
			get active() {
				return false;
			},
			get value() {
				return from;
			},
			cancel() {},
			finish() {}
		};
		let value = from;
		let elapsed = 0;
		let detachOwner = null;
		const detach = () => {
			if (detachOwner) {
				const fn = detachOwner;
				detachOwner = null;
				fn();
			}
		};
		const completeEntry = (entry) => {
			if (!entry.active) return;
			entry.active = false;
			this.entries.delete(entry);
			detach();
			this._completed++;
			value = to;
			if (this.safeCall(() => opts.onUpdate(to, 1)) && opts.onComplete) this.safeCall(() => opts.onComplete?.());
		};
		const entry = {
			kind: "tween",
			active: true,
			step: (dtMs) => {
				if (!entry.active) return false;
				if (isOwnerDead(owner)) {
					entry.cancel();
					return false;
				}
				let rem = dtMs;
				if (delayLeft > 0) {
					if (rem < delayLeft) {
						delayLeft -= rem;
						return true;
					}
					rem -= delayLeft;
					delayLeft = 0;
					if (rem === 0 && durationMs > 0) return true;
				}
				if (durationMs <= 0) {
					completeEntry(entry);
					return false;
				}
				elapsed += rem;
				const rawT = Math.min(1, elapsed / durationMs);
				if (rawT >= 1) {
					completeEntry(entry);
					return false;
				}
				const eased = ease(rawT);
				value = from + (to - from) * eased;
				if (!this.safeCall(() => opts.onUpdate(value, rawT))) {
					entry.cancel();
					return false;
				}
				return entry.active;
			},
			cancel: () => {
				if (!entry.active) return;
				entry.active = false;
				this.entries.delete(entry);
				detach();
				this._cancelled++;
			}
		};
		this._started++;
		if (durationMs <= 0 && delayLeft <= 0) completeEntry(entry);
		else {
			this.entries.add(entry);
			if (owner?.onDispose) detachOwner = owner.onDispose(() => entry.cancel());
		}
		return {
			get active() {
				return entry.active;
			},
			get value() {
				return value;
			},
			cancel() {
				entry.cancel();
			},
			finish() {
				completeEntry(entry);
			}
		};
	}
	/** Alias for `to(opts)` so Phaser/KAPLAY-style `tweens.add(...)` and `tweens.to(...)` both work seamlessly. */
	add(opts) {
		return this.to(opts);
	}
	/** Start a sub-stepped damped harmonic spring with smooth mid-flight retargeting. */
	spring(opts) {
		const stiffness = Math.max(.001, Number.isFinite(opts.stiffness) ? opts.stiffness ?? 280 : 280);
		const damping = Math.max(0, Number.isFinite(opts.damping) ? opts.damping ?? 26 : 26);
		const mass = Math.max(.001, Number.isFinite(opts.mass) ? opts.mass ?? 1 : 1);
		const precision = Math.max(1e-6, Number.isFinite(opts.precision) ? opts.precision ?? .01 : .01);
		const velocityPrecision = Math.max(1e-6, Number.isFinite(opts.velocityPrecision) ? opts.velocityPrecision ?? .05 : .05);
		const owner = opts.owner ?? null;
		let value = Number.isFinite(opts.from) ? opts.from : 0;
		let target = Number.isFinite(opts.to) ? opts.to : value;
		let velocity = Number.isFinite(opts.velocity) ? opts.velocity ?? 0 : 0;
		if (isOwnerDead(owner)) return {
			get active() {
				return false;
			},
			get value() {
				return value;
			},
			get velocity() {
				return 0;
			},
			get target() {
				return target;
			},
			setTarget() {},
			cancel() {},
			finish() {}
		};
		let disposed = false;
		let detachOwner = null;
		const detach = () => {
			if (detachOwner) {
				const fn = detachOwner;
				detachOwner = null;
				fn();
			}
		};
		const settleEntry = (entry) => {
			if (!entry.active) return;
			entry.active = false;
			this.entries.delete(entry);
			detach();
			this._completed++;
			value = target;
			velocity = 0;
			if (this.safeCall(() => opts.onUpdate(value, 0)) && opts.onComplete) this.safeCall(() => opts.onComplete?.());
		};
		const entry = {
			kind: "spring",
			active: false,
			step: (dtMs) => {
				if (!entry.active) return false;
				if (isOwnerDead(owner)) {
					entry.cancel();
					return false;
				}
				let rem = dtMs;
				while (rem > 0) {
					const hMs = rem > MAX_SPRING_SUBSTEP_MS ? MAX_SPRING_SUBSTEP_MS : rem;
					const hSec = hMs * .001;
					const accel = (-stiffness * (value - target) - damping * velocity) / mass;
					velocity += accel * hSec;
					value += velocity * hSec;
					rem -= hMs;
				}
				if (Math.abs(value - target) <= precision && Math.abs(velocity) <= velocityPrecision) {
					settleEntry(entry);
					return false;
				}
				if (!this.safeCall(() => opts.onUpdate(value, velocity))) {
					entry.cancel();
					return false;
				}
				return entry.active;
			},
			cancel: () => {
				disposed = true;
				if (!entry.active) return;
				entry.active = false;
				this.entries.delete(entry);
				detach();
				this._cancelled++;
			}
		};
		const arm = () => {
			if (disposed || isOwnerDead(owner)) return;
			if (Math.abs(value - target) <= precision && Math.abs(velocity) <= velocityPrecision) {
				this._started++;
				entry.active = true;
				settleEntry(entry);
				return;
			}
			if (!entry.active) {
				entry.active = true;
				this._started++;
				this.entries.add(entry);
				if (owner?.onDispose && !detachOwner) detachOwner = owner.onDispose(() => entry.cancel());
			}
		};
		arm();
		return {
			get active() {
				return entry.active;
			},
			get value() {
				return value;
			},
			get velocity() {
				return velocity;
			},
			get target() {
				return target;
			},
			setTarget(nextTo) {
				if (disposed || isOwnerDead(owner) || !Number.isFinite(nextTo)) return;
				target = nextTo;
				if (!entry.active) {
					if (Math.abs(value - target) > precision || Math.abs(velocity) > velocityPrecision) arm();
				}
			},
			cancel() {
				entry.cancel();
			},
			finish() {
				settleEntry(entry);
			}
		};
	}
	/** Advance all active tweens & springs by a clamped EngineClock delta in ms. */
	step(deltaMs) {
		if (this.entries.size === 0) return;
		const dt = Number.isFinite(deltaMs) && deltaMs > 0 ? Math.min(MAX_FRAME_DELTA_MS, deltaMs) : 0;
		if (dt <= 0) return;
		const list = Array.from(this.entries);
		for (let i = 0; i < list.length; i++) {
			const entry = list[i];
			if (entry.active) entry.step(dt);
		}
	}
	/** Cancel and clear all active tweens & springs (called during `Scene._destroy()`). */
	clear() {
		if (this.entries.size === 0) return;
		const list = Array.from(this.entries);
		for (let i = 0; i < list.length; i++) list[i].cancel();
		this.entries.clear();
	}
};
export { Easings, TweenManager };
