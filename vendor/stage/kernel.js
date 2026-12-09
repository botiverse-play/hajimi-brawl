import { buildSceneDigest } from "./trace.js";
import { Easings } from "./tween.js";
import { a as normalizeGamepadBindingToken, i as formatGamepadTokenPrompt, n as StageKernel, r as detectGamepadGlyphProfile, t as ActionMap } from "./kernel-core-C0SbmLlA.js";
import { ScriptScheduler } from "./coroutine.js";
// src/kernel.ts
/**
* Programmable input choreography plugin & `InputProvider` for AI agents, automated gameplay tests,
* and 60 FPS product demo videos. Supports clicking directly by `trackId` (`timeline.click('shop.buy', { atMs: 400 })`)
* via `buildSceneDigest()` as well as coordinates, drags, key holds, typing, and optional visual cursor ripples!
*/
function createInputTimeline(options = {}) {
	const id = options.id ?? "stage.input-timeline";
	const actions = [];
	const cursor = {
		x: options.initialX ?? 64,
		y: options.initialY ?? 64,
		isDown: false
	};
	const ripples = [];
	let overlayGfx = null;
	let overlayScene = null;
	let firedClicks = 0;
	let firedKeys = 0;
	const resolveTarget = (kernel, spec) => {
		if (typeof spec !== "string") return {
			x: spec.x,
			y: spec.y
		};
		const sc = kernel.game.scene.scenes[0];
		if (!sc) return {
			x: cursor.x,
			y: cursor.y
		};
		const dg = buildSceneDigest(sc, options.digestOptions);
		for (let i = 0; i < dg.nodes.length; i++) {
			const n = dg.nodes[i];
			if (n.trackId === spec) {
				const [bx, by, bw, bh] = n.bounds;
				return {
					x: bx + bw * .5,
					y: by + bh * .5
				};
			}
		}
		return {
			x: cursor.x,
			y: cursor.y
		};
	};
	const plugin = {
		id,
		cursor,
		setup(kernel) {
			kernel.addInputProvider(plugin);
			return () => {
				kernel.removeInputProvider(id);
			};
		},
		poll(kernel, simTimeMs, deltaMs) {
			for (let i = 0; i < actions.length; i++) {
				const act = actions[i];
				if (act.finished || simTimeMs < act.startMs) continue;
				if (act.kind === "move") {
					if (!act.started) {
						act.started = true;
						const fromPt = act.fromTarget ? resolveTarget(kernel, act.fromTarget) : {
							x: cursor.x,
							y: cursor.y
						};
						const toPt = act.target ? resolveTarget(kernel, act.target) : fromPt;
						act.resolvedFromX = fromPt.x;
						act.resolvedFromY = fromPt.y;
						act.resolvedToX = toPt.x;
						act.resolvedToY = toPt.y;
					}
					const dur = Math.max(1, act.endMs - act.startMs);
					const rawT = Math.min(1, (simTimeMs - act.startMs) / dur);
					const e = Easings.inOutCubic(rawT);
					cursor.x = act.resolvedFromX + (act.resolvedToX - act.resolvedFromX) * e;
					cursor.y = act.resolvedFromY + (act.resolvedToY - act.resolvedFromY) * e;
					kernel.dispatchInput({
						kind: "pointermove",
						x: cursor.x,
						y: cursor.y,
						source: id
					});
					if (rawT >= 1) act.finished = true;
				} else if (act.kind === "down") {
					act.started = true;
					act.finished = true;
					if (act.target) {
						const pt = resolveTarget(kernel, act.target);
						cursor.x = pt.x;
						cursor.y = pt.y;
					}
					cursor.isDown = true;
					firedClicks++;
					ripples.push({
						x: cursor.x,
						y: cursor.y,
						ageMs: 0
					});
					options.onCue?.(simTimeMs, "click", typeof act.target === "string" ? act.target : `${Math.round(cursor.x)},${Math.round(cursor.y)}`);
					kernel.dispatchInput({
						kind: "pointerdown",
						x: cursor.x,
						y: cursor.y,
						button: act.button ?? 0,
						source: id
					});
				} else if (act.kind === "up") {
					act.started = true;
					act.finished = true;
					cursor.isDown = false;
					kernel.dispatchInput({
						kind: "pointerup",
						x: cursor.x,
						y: cursor.y,
						button: act.button ?? 0,
						source: id
					});
				} else if (act.kind === "key") {
					if (!act.started) {
						act.started = true;
						firedKeys++;
						options.onCue?.(simTimeMs, "key", act.code ?? "");
						kernel.dispatchInput({
							kind: "keydown",
							code: act.code ?? "",
							key: act.key,
							source: id
						});
					}
					if (simTimeMs >= act.endMs) {
						act.finished = true;
						kernel.dispatchInput({
							kind: "keyup",
							code: act.code ?? "",
							key: act.key,
							source: id
						});
					}
				}
			}
			for (let i = ripples.length - 1; i >= 0; i--) {
				ripples[i].ageMs += deltaMs;
				if (ripples[i].ageMs > 380) ripples.splice(i, 1);
			}
		},
		update(scene) {
			if (!options.showCursor) return;
			if (!overlayGfx || overlayScene !== scene || !overlayGfx.active) {
				overlayScene = scene;
				overlayGfx = scene.add.graphics();
				overlayGfx.setDepth(1e9);
				overlayGfx.setScrollFactor(0, 0);
				overlayGfx.trackId = "stage.virtual-cursor";
				overlayGfx.role = "presentation";
			}
			const g = overlayGfx;
			g.clear();
			for (let i = 0; i < ripples.length; i++) {
				const rp = ripples[i];
				const p = Math.min(1, rp.ageMs / 380);
				g.lineStyle(2.5, 0xb6ef48, 1 - p);
				g.strokeCircle(rp.x, rp.y, 8 + p * 26);
			}
			const r = cursor.isDown ? 6 : 8;
			g.fillStyle(1513761, .9);
			g.fillCircle(cursor.x, cursor.y, r + 2.5);
			g.fillStyle(cursor.isDown ? 0xfde047 : 0xb6ef48, 1);
			g.fillCircle(cursor.x, cursor.y, r);
		},
		digest() {
			return {
				scheduled: actions.length,
				clicks: firedClicks,
				keys: firedKeys,
				cursorX: Math.round(cursor.x),
				cursorY: Math.round(cursor.y),
				isDown: cursor.isDown
			};
		},
		dispose() {
			overlayGfx?.destroy();
			overlayGfx = null;
			overlayScene = null;
		},
		moveTo(target, moveOpts) {
			const start = Math.max(0, moveOpts.atMs);
			const dur = Math.max(1, moveOpts.durationMs ?? 180);
			actions.push({
				kind: "move",
				startMs: start,
				endMs: start + dur,
				target,
				started: false,
				finished: false,
				resolvedFromX: 0,
				resolvedFromY: 0,
				resolvedToX: 0,
				resolvedToY: 0
			});
			return plugin;
		},
		click(target, clickOpts) {
			const clickAt = Math.max(0, clickOpts.atMs);
			const moveDur = Math.max(0, clickOpts.moveDurationMs ?? 160);
			const holdMs = Math.max(16, clickOpts.holdMs ?? 50);
			if (moveDur > 0) actions.push({
				kind: "move",
				startMs: Math.max(0, clickAt - moveDur),
				endMs: clickAt,
				target,
				started: false,
				finished: false,
				resolvedFromX: 0,
				resolvedFromY: 0,
				resolvedToX: 0,
				resolvedToY: 0
			});
			actions.push({
				kind: "down",
				startMs: clickAt,
				endMs: clickAt,
				target,
				button: clickOpts.button ?? 0,
				started: false,
				finished: false,
				resolvedFromX: 0,
				resolvedFromY: 0,
				resolvedToX: 0,
				resolvedToY: 0
			});
			actions.push({
				kind: "up",
				startMs: clickAt + holdMs,
				endMs: clickAt + holdMs,
				button: clickOpts.button ?? 0,
				started: false,
				finished: false,
				resolvedFromX: 0,
				resolvedFromY: 0,
				resolvedToX: 0,
				resolvedToY: 0
			});
			return plugin;
		},
		drag(dragOpts) {
			const start = Math.max(0, dragOpts.atMs);
			const dur = Math.max(16, dragOpts.durationMs ?? 300);
			actions.push({
				kind: "down",
				startMs: start,
				endMs: start,
				target: dragOpts.from,
				button: dragOpts.button ?? 0,
				started: false,
				finished: false,
				resolvedFromX: 0,
				resolvedFromY: 0,
				resolvedToX: 0,
				resolvedToY: 0
			});
			actions.push({
				kind: "move",
				startMs: start,
				endMs: start + dur,
				fromTarget: dragOpts.from,
				target: dragOpts.to,
				started: false,
				finished: false,
				resolvedFromX: 0,
				resolvedFromY: 0,
				resolvedToX: 0,
				resolvedToY: 0
			});
			actions.push({
				kind: "up",
				startMs: start + dur,
				endMs: start + dur,
				button: dragOpts.button ?? 0,
				started: false,
				finished: false,
				resolvedFromX: 0,
				resolvedFromY: 0,
				resolvedToX: 0,
				resolvedToY: 0
			});
			return plugin;
		},
		pressKey(code, keyOpts) {
			const start = Math.max(0, keyOpts.atMs);
			const dur = Math.max(16, keyOpts.durationMs ?? 80);
			actions.push({
				kind: "key",
				startMs: start,
				endMs: start + dur,
				code,
				key: code,
				started: false,
				finished: false,
				resolvedFromX: 0,
				resolvedFromY: 0,
				resolvedToX: 0,
				resolvedToY: 0
			});
			return plugin;
		},
		typeText(text, typeOpts) {
			const interval = Math.max(16, typeOpts.intervalMs ?? 55);
			for (let i = 0; i < text.length; i++) {
				const ch = text[i];
				const code = ch === " " ? "Space" : ch.length === 1 && /[a-z]/i.test(ch) ? `Key${ch.toUpperCase()}` : ch;
				plugin.pressKey(code, {
					atMs: typeOpts.atMs + i * interval,
					durationMs: Math.min(32, interval * .6)
				});
			}
			return plugin;
		}
	};
	return plugin;
}
/** Records frame-stamped `StageInputEvent`s for deterministic headless replay or bug repro bundles. */
function createInputRecorder(id = "stage.input-recorder") {
	const entries = [];
	let unsub = null;
	return {
		id,
		entries,
		setup(kernel) {
			unsub = kernel.onInput((event, frameSeq, simTimeMs) => {
				entries.push({
					frameSeq,
					simTimeMs: Math.round(simTimeMs),
					event
				});
			});
			return () => {
				unsub?.();
				unsub = null;
			};
		},
		digest() {
			return { recordedEvents: entries.length };
		},
		clear() {
			entries.length = 0;
		},
		toJSON() {
			return entries.slice();
		}
	};
}
/** Replays a recorded `RecordedInputEntry[]` log deterministically on matching simulation timestamps. */
function createInputReplay(log, id = "stage.input-replay") {
	let cursorIdx = 0;
	const sorted = [...log].sort((a, b) => a.simTimeMs - b.simTimeMs || a.frameSeq - b.frameSeq);
	const replay = {
		id,
		setup(kernel) {
			cursorIdx = 0;
			kernel.addInputProvider(replay);
			return () => {
				kernel.removeInputProvider(id);
			};
		},
		poll(kernel, simTimeMs) {
			while (cursorIdx < sorted.length && sorted[cursorIdx].simTimeMs <= simTimeMs + .001) {
				const item = sorted[cursorIdx++];
				if (item.event.source === id) continue;
				kernel.dispatchInput({
					...item.event,
					source: id
				});
			}
		},
		digest() {
			return {
				total: sorted.length,
				replayed: cursorIdx
			};
		}
	};
	return replay;
}
function fnv1aBytes(buf) {
	let h = 0x811c9dc5;
	for (let i = 0; i < buf.length; i++) {
		h ^= buf[i];
		h = Math.imul(h, 16777619) >>> 0;
	}
	return h >>> 0;
}
/**
* Deterministic ring-buffered rollback netcode (GGPO-style prediction + authoritative correction)
* and interactive Time-Travel debugger with zero steady-state heap allocations.
*/
var RollbackSession = class RollbackSession {
	windowFrames;
	curFrame;
	minRecordedFrame;
	codec;
	stepFn;
	inputEq;
	ringFrames;
	ringBufs;
	ringLens;
	ringChecksums;
	ringInputs;
	rollbacks = 0;
	resimFrames = 0;
	maxDepth = 0;
	constructor(options) {
		this.windowFrames = Math.max(2, Math.floor(options.windowFrames ?? 120));
		this.curFrame = Math.max(0, Math.floor(options.initialFrame ?? 0));
		this.minRecordedFrame = this.curFrame;
		this.codec = options.codec;
		this.stepFn = options.step;
		this.inputEq = options.inputEquals ?? Object.is;
		this.ringFrames = new Int32Array(this.windowFrames).fill(-1);
		this.ringBufs = new Array(this.windowFrames);
		this.ringLens = new Uint32Array(this.windowFrames);
		this.ringChecksums = new Uint32Array(this.windowFrames);
		this.ringInputs = new Array(this.windowFrames);
	}
	/** Create a `RollbackSession` bound directly to a `SoaWorld` (`world.snapshot` / `world.restore` / `world.checksum`). */
	static fromSoaWorld(world, step, options = {}) {
		return new RollbackSession({
			...options,
			codec: {
				save: (into) => world.snapshot(into),
				load: (snap) => world.restore(snap),
				checksum: world.checksum ? () => world.checksum() : void 0
			},
			step
		});
	}
	get currentFrame() {
		return this.curFrame;
	}
	get oldestFrame() {
		return Math.max(this.minRecordedFrame, this.curFrame - this.windowFrames);
	}
	captureAtSlot(slot, frame) {
		let capBuf = this.ringBufs[slot];
		const snap = this.codec.save(capBuf);
		if (!capBuf || snap.buffer !== capBuf.buffer || capBuf.byteLength < snap.byteLength) {
			const nextCap = Math.max(256, snap.byteLength * 2);
			capBuf = new Uint8Array(nextCap);
			capBuf.set(snap, 0);
			this.ringBufs[slot] = capBuf;
		}
		this.ringLens[slot] = snap.byteLength;
		this.ringChecksums[slot] = this.codec.checksum ? this.codec.checksum() >>> 0 : fnv1aBytes(snap);
		this.ringFrames[slot] = frame;
	}
	/** Save pre-step state for `currentFrame`, execute `step(currentFrame, input)`, and advance `currentFrame`. */
	advance(input) {
		const f = this.curFrame;
		const slot = f % this.windowFrames;
		this.captureAtSlot(slot, f);
		this.ringInputs[slot] = input;
		this.stepFn(f, input);
		this.curFrame = f + 1;
		return this.curFrame;
	}
	/** Read the input applied at historical `frame` (within `[oldestFrame .. currentFrame - 1]`). */
	inputAt(frame) {
		if (frame < this.oldestFrame || frame >= this.curFrame) return void 0;
		const slot = frame % this.windowFrames;
		return this.ringFrames[slot] === frame ? this.ringInputs[slot] : void 0;
	}
	/** Compute current live state checksum. */
	currentChecksum() {
		if (this.codec.checksum) return this.codec.checksum() >>> 0;
		return fnv1aBytes(this.codec.save());
	}
	/** Compute checksum of the pre-step snapshot stored at historical `frame` (`null` if evicted). */
	checksumAt(frame) {
		if (frame === this.curFrame) return this.currentChecksum();
		if (frame < this.oldestFrame || frame > this.curFrame) return null;
		const slot = frame % this.windowFrames;
		if (this.ringFrames[slot] !== frame) return null;
		return this.ringChecksums[slot];
	}
	/**
	* Time-Travel rewind: restore live simulation state back to `targetFrame` (`oldestFrame <= targetFrame <= currentFrame`),
	* resetting `currentFrame = targetFrame` so subsequent `advance()` calls branch into a new timeline cleanly.
	*/
	rewindTo(targetFrame) {
		const tf = Math.floor(targetFrame);
		if (tf === this.curFrame) return;
		if (tf < this.oldestFrame || tf > this.curFrame) throw new RangeError(`RollbackSession.rewindTo: frame ${tf} outside retained window [${this.oldestFrame}..${this.curFrame}]`);
		const slot = tf % this.windowFrames;
		const buf = this.ringBufs[slot];
		if (this.ringFrames[slot] !== tf || !buf) throw new Error(`RollbackSession.rewindTo: missing snapshot for frame ${tf}`);
		this.codec.load(buf.subarray(0, this.ringLens[slot]));
		for (let f = tf + 1; f < this.curFrame; f++) this.ringFrames[f % this.windowFrames] = -1;
		this.curFrame = tf;
	}
	/**
	* Apply an authoritative remote/replay input for `targetFrame`.
	* If it matches the predicted input already simulated at `targetFrame`, returns immediately (`rolledBack: false`).
	* Otherwise restores `targetFrame`'s snapshot, updates the input at `targetFrame`, and re-simulates `[targetFrame .. currentFrame - 1]`.
	*/
	applyAuthoritativeInput(targetFrame, actualInput, equals) {
		const tf = Math.floor(targetFrame);
		if (tf < this.oldestFrame || tf >= this.curFrame) throw new RangeError(`RollbackSession.applyAuthoritativeInput: frame ${tf} outside active window [${this.oldestFrame}..${this.curFrame - 1}]`);
		const slot = tf % this.windowFrames;
		const buf = this.ringBufs[slot];
		if (this.ringFrames[slot] !== tf || !buf) throw new Error(`RollbackSession.applyAuthoritativeInput: missing snapshot at frame ${tf}`);
		if ((equals ?? this.inputEq)(this.ringInputs[slot], actualInput)) return {
			rolledBack: false,
			targetFrame: tf,
			framesResimulated: 0,
			checksum: this.currentChecksum()
		};
		const endFrame = this.curFrame;
		const depth = endFrame - tf;
		this.codec.load(buf.subarray(0, this.ringLens[slot]));
		this.ringInputs[slot] = actualInput;
		for (let f = tf; f < endFrame; f++) {
			const fSlot = f % this.windowFrames;
			if (f > tf) this.captureAtSlot(fSlot, f);
			this.stepFn(f, this.ringInputs[fSlot]);
		}
		this.rollbacks++;
		this.resimFrames += depth;
		if (depth > this.maxDepth) this.maxDepth = depth;
		return {
			rolledBack: true,
			targetFrame: tf,
			framesResimulated: depth,
			checksum: this.currentChecksum()
		};
	}
	stats() {
		return {
			currentFrame: this.curFrame,
			oldestFrame: this.oldestFrame,
			windowFrames: this.windowFrames,
			rollbackCount: this.rollbacks,
			resimulatedFrames: this.resimFrames,
			maxRollbackDepth: this.maxDepth
		};
	}
};
function createRollbackSession(options) {
	return new RollbackSession(options);
}
/**
* In-engine virtual camera choreography & spotlight framing plugin (`StagePlugin`) for product demos,
* scientific visualizations, and game cutscenes. Resolves targets either by world coordinates `{ x, y }`
* or live `trackId` across scene display nodes and `UiRoot` elements.
*/
function createCameraDirector(options = {}) {
	const id = options.id ?? "stage.camera-director";
	let hostKernel = null;
	const cuts = [];
	const pans = [];
	let followState = null;
	let spotState = null;
	let spotGfx = null;
	let spotScene = null;
	const resolveRect = (scene, spec) => {
		const cam = scene.cameras.main;
		const z = cam.zoom || 1;
		if (typeof spec !== "string") {
			const w = spec.w ?? 48;
			const h = spec.h ?? 48;
			const pt = cam.worldToScreen(spec.x, spec.y);
			return {
				wx: spec.x,
				wy: spec.y,
				sx: pt.x - w * z * .5,
				sy: pt.y - h * z * .5,
				sw: w * z,
				sh: h * z
			};
		}
		let foundNode = null;
		let foundWx = 0;
		let foundWy = 0;
		const walk = (list, px, py) => {
			for (let i = 0; i < list.length; i++) {
				const o = list[i];
				if (!o || !o.active) continue;
				const wx = px + (o.x || 0);
				const wy = py + (o.y || 0);
				if (o.trackId === spec) {
					foundNode = o;
					foundWx = wx;
					foundWy = wy;
					return true;
				}
				if (o.type === "Container" && Array.isArray(o.list)) {
					if (walk(o.list, wx, wy)) return true;
				}
			}
			return false;
		};
		if (walk(scene.children.list, 0, 0) && foundNode) {
			const dw = Math.max(8, Math.abs(foundNode.displayWidth || foundNode.width || 32));
			const dh = Math.max(8, Math.abs(foundNode.displayHeight || foundNode.height || 32));
			const ox = (foundNode.displayOriginX ?? 0) * Math.abs(foundNode.scaleX ?? 1);
			const oy = (foundNode.displayOriginY ?? 0) * Math.abs(foundNode.scaleY ?? 1);
			const left = foundWx - ox;
			const top = foundWy - oy;
			const cx = left + dw * .5;
			const cy = top + dh * .5;
			const sfx = foundNode.scrollFactorX ?? 1;
			const sfy = foundNode.scrollFactorY ?? 1;
			if (sfx === 0 && sfy === 0) {
				const worldPt = cam.screenToWorld(cx, cy);
				return {
					wx: worldPt.x,
					wy: worldPt.y,
					sx: left,
					sy: top,
					sw: dw,
					sh: dh
				};
			}
			const scrTl = cam.worldToScreen(left, top);
			return {
				wx: cx,
				wy: cy,
				sx: scrTl.x,
				sy: scrTl.y,
				sw: dw * z,
				sh: dh * z
			};
		}
		const dg = buildSceneDigest(scene, options.digestOptions);
		for (let i = 0; i < dg.nodes.length; i++) {
			const n = dg.nodes[i];
			if (n.trackId === spec) {
				const [bx, by, bw, bh] = n.bounds;
				const cx = bx + bw * .5;
				const cy = by + bh * .5;
				const tl = cam.worldToScreen(bx, by);
				return {
					wx: cx,
					wy: cy,
					sx: tl.x,
					sy: tl.y,
					sw: Math.max(8, bw * z),
					sh: Math.max(8, bh * z)
				};
			}
		}
		return null;
	};
	const applyInstantCut = (scene, target, zoom) => {
		const cam = scene.cameras.main;
		if (zoom !== void 0 && zoom > 0) cam.setZoom(zoom);
		const rect = resolveRect(scene, target);
		if (rect) cam.centerOn(rect.wx, rect.wy);
	};
	const director = {
		id,
		setup(kernel) {
			hostKernel = kernel;
			return () => {
				hostKernel = null;
			};
		},
		update(scene, _timeMs, deltaMs) {
			const simTimeMs = scene.game.clock.simTimeMs;
			const cam = scene.cameras.main;
			for (let i = 0; i < cuts.length; i++) {
				const c = cuts[i];
				if (!c.fired && simTimeMs >= c.atMs) {
					c.fired = true;
					followState = null;
					applyInstantCut(scene, c.target, c.zoom);
				}
			}
			for (let i = 0; i < pans.length; i++) {
				const p = pans[i];
				if (p.finished) continue;
				const startAt = p.startMs ?? simTimeMs;
				if (p.startMs === null) p.startMs = startAt;
				if (simTimeMs < startAt) continue;
				if (!p.started) {
					p.started = true;
					followState = null;
					cam.syncMetrics();
					p.fromX = cam.worldView.x + cam.worldView.width * .5;
					p.fromY = cam.worldView.y + cam.worldView.height * .5;
					p.fromZoom = cam.zoom || 1;
				}
				const rect = resolveRect(scene, p.target);
				const toX = rect ? rect.wx : p.fromX;
				const toY = rect ? rect.wy : p.fromY;
				const toZ = p.toZoom !== void 0 && p.toZoom > 0 ? p.toZoom : p.fromZoom;
				const rawT = p.durationMs <= 0 ? 1 : Math.min(1, (simTimeMs - startAt) / p.durationMs);
				const e = p.easing(rawT);
				cam.setZoom(p.fromZoom + (toZ - p.fromZoom) * e);
				cam.centerOn(p.fromX + (toX - p.fromX) * e, p.fromY + (toY - p.fromY) * e);
				if (rawT >= 1) p.finished = true;
			}
			if (followState) {
				const rect = resolveRect(scene, followState.target);
				if (rect) {
					if (followState.zoom !== void 0 && followState.zoom > 0) {
						const zAlpha = 1 - Math.pow(1 - followState.lerp, Math.max(1, deltaMs / 16.6667));
						cam.setZoom(cam.zoom + (followState.zoom - cam.zoom) * zAlpha);
					}
					cam.syncMetrics();
					const curX = cam.worldView.x + cam.worldView.width * .5;
					const curY = cam.worldView.y + cam.worldView.height * .5;
					const alpha = 1 - Math.pow(1 - followState.lerp, Math.max(1, deltaMs / 16.6667));
					cam.centerOn(curX + (rect.wx - curX) * alpha, curY + (rect.wy - curY) * alpha);
				}
			}
			const activeSpot = spotState && (spotState.startMs === null || simTimeMs >= spotState.startMs) && (spotState.endMs === null || simTimeMs < spotState.endMs) ? spotState : null;
			if (!activeSpot) {
				if (spotGfx && spotGfx.active) {
					spotGfx.clear();
					spotGfx.setVisible(false);
				}
				return;
			}
			const rect = resolveRect(scene, activeSpot.target);
			if (!rect) return;
			if (!spotGfx || spotScene !== scene || !spotGfx.active) {
				spotScene = scene;
				spotGfx = scene.add.graphics();
				spotGfx.setDepth(999999e3);
				spotGfx.setScrollFactor(0, 0);
				spotGfx.trackId = "stage.camera-spotlight";
				spotGfx.role = "presentation";
			}
			spotGfx.setVisible(true);
			spotGfx.clear();
			const vw = cam.width;
			const vh = cam.height;
			const pad = activeSpot.padding;
			const hx = Math.max(0, Math.round(rect.sx - pad));
			const hy = Math.max(0, Math.round(rect.sy - pad));
			const hr = Math.min(vw, Math.round(rect.sx + rect.sw + pad));
			const hb = Math.min(vh, Math.round(rect.sy + rect.sh + pad));
			const hw = Math.max(0, hr - hx);
			const hh = Math.max(0, hb - hy);
			spotGfx.fillStyle(activeSpot.dimColor, activeSpot.dimAlpha);
			if (hy > 0) spotGfx.fillRect(0, 0, vw, hy);
			if (hb < vh) spotGfx.fillRect(0, hb, vw, vh - hb);
			if (hx > 0 && hh > 0) spotGfx.fillRect(0, hy, hx, hh);
			if (hr < vw && hh > 0) spotGfx.fillRect(hr, hy, vw - hr, hh);
			if (activeSpot.borderWidth > 0 && hw > 0 && hh > 0) {
				spotGfx.lineStyle(activeSpot.borderWidth, activeSpot.borderColor, .95);
				spotGfx.strokeRect(hx, hy, hw, hh);
			}
		},
		digest() {
			const cam = (hostKernel?.game.scene.scenes[0])?.cameras.main;
			return {
				zoom: cam ? +cam.zoom.toFixed(3) : 1,
				scrollX: cam ? Math.round(cam.scrollX) : 0,
				scrollY: cam ? Math.round(cam.scrollY) : 0,
				following: Boolean(followState),
				spotlight: Boolean(spotState)
			};
		},
		dispose() {
			spotGfx?.destroy();
			spotGfx = null;
			spotScene = null;
			hostKernel = null;
		},
		cutTo(target, cutOpts = {}) {
			if (cutOpts.atMs !== void 0) cuts.push({
				target,
				atMs: Math.max(0, cutOpts.atMs),
				zoom: cutOpts.zoom,
				fired: false
			});
			else {
				followState = null;
				const sc = hostKernel?.game.scene.scenes[0];
				if (sc) applyInstantCut(sc, target, cutOpts.zoom);
			}
			return director;
		},
		panTo(target, panOpts = {}) {
			pans.push({
				target,
				startMs: panOpts.atMs !== void 0 ? Math.max(0, panOpts.atMs) : null,
				durationMs: Math.max(0, panOpts.durationMs ?? 450),
				toZoom: panOpts.zoom,
				easing: panOpts.easing ?? Easings.inOutCubic,
				started: false,
				finished: false,
				fromX: 0,
				fromY: 0,
				fromZoom: 1
			});
			return director;
		},
		follow(target, followOpts = {}) {
			followState = {
				target,
				lerp: Math.max(.01, Math.min(1, followOpts.lerp ?? .18)),
				zoom: followOpts.zoom
			};
			return director;
		},
		stopFollow() {
			followState = null;
			return director;
		},
		spotlight(target, spotOpts = {}) {
			const startMs = spotOpts.atMs !== void 0 ? Math.max(0, spotOpts.atMs) : null;
			const dur = spotOpts.durationMs && spotOpts.durationMs > 0 ? spotOpts.durationMs : null;
			const curNow = hostKernel?.game.clock.simTimeMs ?? 0;
			spotState = {
				target,
				padding: Math.max(0, spotOpts.padding ?? 14),
				dimColor: spotOpts.dimColor ?? 527122,
				dimAlpha: Math.max(0, Math.min(1, spotOpts.dimAlpha ?? .68)),
				borderColor: spotOpts.borderColor ?? 0xb6ef48,
				borderWidth: Math.max(0, spotOpts.borderWidth ?? 2.5),
				startMs,
				endMs: dur !== null ? (startMs ?? curNow) + dur : null
			};
			return director;
		},
		clearSpotlight() {
			spotState = null;
			if (spotGfx && spotGfx.active) {
				spotGfx.clear();
				spotGfx.setVisible(false);
			}
			return director;
		},
		reset() {
			cuts.length = 0;
			pans.length = 0;
			followState = null;
			director.clearSpotlight();
			const sc = hostKernel?.game.scene.scenes[0];
			if (sc) {
				const cam = sc.cameras.main;
				cam.setZoom(1);
				cam.setScroll(0, 0);
			}
			return director;
		}
	};
	return director;
}
export { ActionMap, RollbackSession, ScriptScheduler, StageKernel, createCameraDirector, createInputRecorder, createInputReplay, createInputTimeline, createRollbackSession, detectGamepadGlyphProfile, formatGamepadTokenPrompt, normalizeGamepadBindingToken };
