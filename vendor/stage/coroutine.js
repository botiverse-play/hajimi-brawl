import { Easings } from "./tween.js";
// src/coroutine.ts
function safeCloseGenerator(gen) {
	try {
		gen.return(void 0);
	} catch {}
}
var ScriptScheduler = class {
	/** Scene-wide coroutine speed multiplier (`0` pauses all coroutines during hitstop!). */
	timeScale = 1;
	tweens;
	tasks = [];
	nextId = 1;
	completedTotal = 0;
	cancelledTotal = 0;
	constructor(tweens = null) {
		this.tweens = tweens;
	}
	get hasActive() {
		return this.tasks.length > 0;
	}
	get activeCount() {
		return this.tasks.length;
	}
	stats() {
		return {
			active: this.tasks.length,
			completed: this.completedTotal,
			cancelled: this.cancelledTotal
		};
	}
	/**
	* Launch a deterministic generator coroutine stepped on every simulation tick.
	* Note: advances up to the first `yield` immediately on `run()` so synchronous setup executes at frame-0!
	*/
	run(fn, options = {}) {
		const id = this.nextId++;
		this.tweens;
		const task = {
			id,
			gen: null,
			tag: options.tag ?? null,
			onComplete: options.onComplete,
			detachDispose: null,
			active: true,
			completed: false,
			cancelled: false,
			timeScale: options.timeScale !== void 0 ? Math.max(0, options.timeScale) : 1,
			elapsedMs: 0,
			currentDt: 0,
			carryMs: 0
		};
		const co = {
			get elapsedMs() {
				return task.elapsedMs;
			},
			get deltaMs() {
				return task.currentDt;
			},
			*waitMs(durationMs) {
				const target = Math.max(0, durationMs);
				if (target <= 0) return;
				let acc = task.carryMs;
				task.carryMs = 0;
				while (acc + 1e-6 < target) {
					const dt = yield;
					acc += dt;
				}
				task.carryMs = Math.max(0, acc - target);
			},
			*wait(seconds) {
				yield* co.waitMs(Math.max(0, seconds) * 1e3);
			},
			*frames(count = 1) {
				task.carryMs = 0;
				const n = Math.max(0, Math.floor(count));
				for (let i = 0; i < n; i++) yield;
			},
			*until(predicate, timeoutMs) {
				task.carryMs = 0;
				if (predicate()) return true;
				const limit = timeoutMs !== void 0 && timeoutMs >= 0 ? timeoutMs : 1e400;
				let waited = 0;
				while (!predicate()) {
					if (waited >= limit) return false;
					const dt = yield;
					waited += dt;
				}
				return true;
			},
			*tween(target, props, durationSeconds, easeInput = Easings.outQuad) {
				const durMs = Math.max(0, durationSeconds * 1e3);
				const easeFn = typeof easeInput === "function" ? easeInput : Easings[easeInput] ?? Easings.outQuad;
				const keys = Object.keys(props);
				const rec = target;
				const starts = new Float64Array(keys.length);
				const ends = new Float64Array(keys.length);
				for (let i = 0; i < keys.length; i++) {
					const k = keys[i];
					starts[i] = Number(rec[k]) || 0;
					ends[i] = Number(props[k]) || 0;
				}
				if (durMs <= 0) {
					for (let i = 0; i < keys.length; i++) rec[keys[i]] = ends[i];
					return;
				}
				let acc = task.carryMs;
				task.carryMs = 0;
				while (acc + 1e-6 < durMs) {
					if (acc > 0) {
						const t = easeFn(Math.min(1, acc / durMs));
						for (let i = 0; i < keys.length; i++) rec[keys[i]] = starts[i] + (ends[i] - starts[i]) * t;
					}
					const dt = yield;
					acc += dt;
				}
				for (let i = 0; i < keys.length; i++) rec[keys[i]] = ends[i];
				task.carryMs = Math.max(0, acc - durMs);
			},
			*all(...children) {
				task.carryMs = 0;
				const n = children.length;
				const results = new Array(n);
				const finished = new Uint8Array(n);
				let rem = n;
				for (let i = 0; i < n; i++) {
					const r = children[i].next(0);
					if (r.done) {
						finished[i] = 1;
						results[i] = r.value;
						rem--;
					}
				}
				try {
					while (rem > 0) {
						const dt = yield;
						for (let i = 0; i < n; i++) {
							if (finished[i]) continue;
							const r = children[i].next(dt);
							if (r.done) {
								finished[i] = 1;
								results[i] = r.value;
								rem--;
							}
						}
					}
					return results;
				} finally {
					for (let i = 0; i < n; i++) if (!finished[i]) safeCloseGenerator(children[i]);
				}
			},
			*race(...children) {
				task.carryMs = 0;
				const n = children.length;
				if (n === 0) return -1;
				const finished = new Uint8Array(n);
				let winner = -1;
				for (let i = 0; i < n; i++) if (children[i].next(0).done) {
					finished[i] = 1;
					if (winner < 0) winner = i;
				}
				try {
					while (winner < 0) {
						const dt = yield;
						for (let i = 0; i < n; i++) {
							if (finished[i]) continue;
							if (children[i].next(dt).done) {
								finished[i] = 1;
								if (winner < 0) winner = i;
							}
						}
					}
					return winner;
				} finally {
					for (let i = 0; i < n; i++) if (!finished[i]) safeCloseGenerator(children[i]);
				}
			}
		};
		const cancelTask = () => {
			if (!task.active) return;
			task.active = false;
			task.cancelled = true;
			this.cancelledTotal++;
			if (task.detachDispose) {
				const d = task.detachDispose;
				task.detachDispose = null;
				try {
					d();
				} catch {}
			}
			safeCloseGenerator(task.gen);
		};
		if (options.owner && typeof options.owner.onDispose === "function") {
			const unsub = options.owner.onDispose(cancelTask);
			if (typeof unsub === "function") task.detachDispose = unsub;
		}
		const gen = fn(co);
		task.gen = gen;
		const first = gen.next(0);
		if (first.done) {
			if (task.active) {
				task.active = false;
				task.completed = true;
				this.completedTotal++;
				if (task.detachDispose) {
					const d = task.detachDispose;
					task.detachDispose = null;
					try {
						d();
					} catch {}
				}
				task.onComplete?.(first.value);
			}
		} else if (task.active) this.tasks.push(task);
		return {
			id,
			tag: task.tag,
			get active() {
				return task.active;
			},
			get completed() {
				return task.completed;
			},
			get cancelled() {
				return task.cancelled;
			},
			get timeScale() {
				return task.timeScale;
			},
			set timeScale(v) {
				task.timeScale = Math.max(0, v);
			},
			cancel: cancelTask
		};
	}
	/** Advance all active coroutines by `deltaMs` of simulation clock time. */
	step(deltaMs) {
		if (this.tasks.length === 0 || deltaMs <= 0 || this.timeScale <= 0) return;
		const globalScale = this.timeScale;
		let writeIdx = 0;
		const initialLen = this.tasks.length;
		for (let i = 0; i < initialLen; i++) {
			const t = this.tasks[i];
			if (!t.active) continue;
			if (t.timeScale <= 0) {
				this.tasks[writeIdx++] = t;
				continue;
			}
			const dt = deltaMs * globalScale * t.timeScale;
			t.currentDt = dt;
			t.elapsedMs += dt;
			const stepRes = t.gen.next(dt);
			if (!t.active) continue;
			if (stepRes.done) {
				t.active = false;
				t.completed = true;
				this.completedTotal++;
				if (t.detachDispose) {
					const d = t.detachDispose;
					t.detachDispose = null;
					try {
						d();
					} catch {}
				}
				t.onComplete?.(stepRes.value);
			} else this.tasks[writeIdx++] = t;
		}
		for (let i = initialLen; i < this.tasks.length; i++) {
			const t = this.tasks[i];
			if (t.active) this.tasks[writeIdx++] = t;
		}
		this.tasks.length = writeIdx;
	}
	/** Cancel all active coroutines matching `tag`; returns number of cancelled tasks. */
	cancelByTag(tag) {
		let count = 0;
		for (let i = 0; i < this.tasks.length; i++) {
			const t = this.tasks[i];
			if (t.active && t.tag === tag) {
				t.active = false;
				t.cancelled = true;
				this.cancelledTotal++;
				if (t.detachDispose) {
					const d = t.detachDispose;
					t.detachDispose = null;
					try {
						d();
					} catch {}
				}
				safeCloseGenerator(t.gen);
				count++;
			}
		}
		this.compactInactive();
		return count;
	}
	/** Cancel and clear all active coroutines (executing `finally` blocks cleanly). */
	clear() {
		for (let i = 0; i < this.tasks.length; i++) {
			const t = this.tasks[i];
			if (!t.active) continue;
			t.active = false;
			t.cancelled = true;
			this.cancelledTotal++;
			if (t.detachDispose) {
				const d = t.detachDispose;
				t.detachDispose = null;
				try {
					d();
				} catch {}
			}
			safeCloseGenerator(t.gen);
		}
		this.tasks.length = 0;
	}
	compactInactive() {
		let w = 0;
		for (let i = 0; i < this.tasks.length; i++) if (this.tasks[i].active) this.tasks[w++] = this.tasks[i];
		this.tasks.length = w;
	}
};
export { ScriptScheduler };
