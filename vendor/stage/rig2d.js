import { _ as rgbToCss, r as BlendModes } from "./types-CXsCvp1p.js";
// src/rig2d.ts
const TWO_PI = Math.PI * 2;
/** Shortest signed angular delta in `[-PI, PI]`. */
function wrapAngleDelta(fromRad, toRad) {
	let d = (toRad - fromRad) % TWO_PI;
	if (d > Math.PI) d -= TWO_PI;
	else if (d < -Math.PI) d += TWO_PI;
	return d;
}
function evalRigCurve(t, kind = "linear") {
	const u = t <= 0 ? 0 : t >= 1 ? 1 : t;
	switch (kind) {
		case "step": return u < 1 ? 0 : 1;
		case "smoothstep": return u * u * (3 - 2 * u);
		case "outBack": {
			const c1 = 1.70158;
			const c3 = 2.70158;
			const m = u - 1;
			return 1 + c3 * m * m * m + c1 * m * m;
		}
		default: return u;
	}
}
/** Validate and topologically sort a 2D skeletal cutout rig definition (`parentIndex < boneIndex`). */
function defineRig2DSkeleton(def) {
	if (!def.bones.length) throw new Error(`Rig2D(${def.id}): skeleton requires at least 1 bone`);
	const rawByName = /* @__PURE__ */ new Map();
	for (const b of def.bones) {
		if (rawByName.has(b.name)) throw new Error(`Rig2D(${def.id}): duplicate bone "${b.name}"`);
		rawByName.set(b.name, b);
	}
	const ordered = [];
	const boneIndexByName = /* @__PURE__ */ new Map();
	const visiting = /* @__PURE__ */ new Set();
	const visit = (b) => {
		const existing = boneIndexByName.get(b.name);
		if (existing !== void 0) return existing;
		if (visiting.has(b.name)) throw new Error(`Rig2D(${def.id}): cycle detected in bone hierarchy at "${b.name}"`);
		visiting.add(b.name);
		let parentIndex = -1;
		if (b.parent) {
			const p = rawByName.get(b.parent);
			if (!p) throw new Error(`Rig2D(${def.id}): bone "${b.name}" references missing parent "${b.parent}"`);
			parentIndex = visit(p);
		}
		visiting.delete(b.name);
		const idx = ordered.length;
		ordered.push({
			index: idx,
			name: b.name,
			parentIndex,
			restX: b.x ?? 0,
			restY: b.y ?? 0,
			restRotation: b.rotation ?? 0,
			restScaleX: b.scaleX ?? 1,
			restScaleY: b.scaleY ?? 1,
			length: b.length ?? 0
		});
		boneIndexByName.set(b.name, idx);
		return idx;
	};
	for (const b of def.bones) visit(b);
	const slots = [];
	const slotIndexByName = /* @__PURE__ */ new Map();
	for (let i = 0; i < def.slots.length; i++) {
		const s = def.slots[i];
		if (slotIndexByName.has(s.name)) throw new Error(`Rig2D(${def.id}): duplicate slot "${s.name}"`);
		const bIdx = boneIndexByName.get(s.bone);
		if (bIdx === void 0) throw new Error(`Rig2D(${def.id}): slot "${s.name}" references unknown bone "${s.bone}"`);
		slots.push({
			index: i,
			name: s.name,
			boneIndex: bIdx,
			defaultAttachment: s.defaultAttachment ?? null,
			zOrder: s.zOrder ?? i,
			restTint: s.tint ?? 0xffffff,
			restAlpha: s.alpha ?? 1,
			blendMode: s.blendMode ?? BlendModes.NORMAL
		});
		slotIndexByName.set(s.name, i);
	}
	const attachments = /* @__PURE__ */ new Map();
	for (const [k, att] of Object.entries(def.attachments)) attachments.set(k, {
		...att,
		id: att.id || k
	});
	const skins = /* @__PURE__ */ new Map();
	if (def.skins) for (const [k, skin] of Object.entries(def.skins)) skins.set(k, { ...skin });
	const clips = /* @__PURE__ */ new Map();
	if (def.clips) for (const [k, clip] of Object.entries(def.clips)) {
		const sortedTracks = {};
		for (const [boneName, frames] of Object.entries(clip.tracks)) sortedTracks[boneName] = [...frames].sort((a, b) => a.timeMs - b.timeMs);
		const sortedEvents = clip.events ? [...clip.events].sort((a, b) => a.timeMs - b.timeMs) : void 0;
		clips.set(k, {
			...clip,
			name: clip.name || k,
			tracks: sortedTracks,
			events: sortedEvents
		});
	}
	return {
		id: def.id,
		bones: ordered,
		boneIndexByName,
		slots,
		slotIndexByName,
		attachments,
		skins,
		clips
	};
}
function sampleBoneTrack(frames, timeMs, out) {
	if (!frames || frames.length === 0) {
		out.dx = 0;
		out.dy = 0;
		out.drot = 0;
		out.sx = 1;
		out.sy = 1;
		return false;
	}
	if (frames.length === 1 || timeMs <= frames[0].timeMs) {
		const f = frames[0];
		out.dx = f.x ?? 0;
		out.dy = f.y ?? 0;
		out.drot = f.rotation ?? 0;
		out.sx = f.scaleX ?? 1;
		out.sy = f.scaleY ?? 1;
		return true;
	}
	const last = frames[frames.length - 1];
	if (timeMs >= last.timeMs) {
		out.dx = last.x ?? 0;
		out.dy = last.y ?? 0;
		out.drot = last.rotation ?? 0;
		out.sx = last.scaleX ?? 1;
		out.sy = last.scaleY ?? 1;
		return true;
	}
	let hi = 1;
	while (hi < frames.length - 1 && frames[hi].timeMs < timeMs) hi++;
	const a = frames[hi - 1];
	const b = frames[hi];
	const span = Math.max(1e-6, b.timeMs - a.timeMs);
	const u = evalRigCurve((timeMs - a.timeMs) / span, a.curve ?? "linear");
	const ax = a.x ?? 0, bx = b.x ?? ax;
	const ay = a.y ?? 0, by = b.y ?? ay;
	const ar = a.rotation ?? 0, br = b.rotation ?? ar;
	const asx = a.scaleX ?? 1, bsx = b.scaleX ?? asx;
	const asy = a.scaleY ?? 1, bsy = b.scaleY ?? asy;
	out.dx = ax + (bx - ax) * u;
	out.dy = ay + (by - ay) * u;
	out.drot = ar + wrapAngleDelta(ar, br) * u;
	out.sx = asx + (bsx - asx) * u;
	out.sy = asy + (bsy - asy) * u;
	return true;
}
/** Zero-GC runtime instance of a `Rig2DSkeleton` with FK solver, slot equipment table, and 2-layer clip mixer. */
var Rig2DInstance = class {
	skeleton;
	x = 0;
	y = 0;
	rotation = 0;
	scaleX = 1;
	scaleY = 1;
	flipX = false;
	flipY = false;
	boneLocalX;
	boneLocalY;
	boneLocalRot;
	boneLocalScaleX;
	boneLocalScaleY;
	boneManualX;
	boneManualY;
	boneManualRot;
	boneWorldMat;
	boneWorldRot;
	boneWorldScaleX;
	boneWorldScaleY;
	slotAttachments;
	slotTint;
	slotAlpha;
	slotZOrder;
	baseClip = null;
	baseTimeMs = 0;
	baseSpeed = 1;
	baseLoop = true;
	prevClip = null;
	prevTimeMs = 0;
	crossfadeElapsedMs = 0;
	crossfadeDurationMs = 0;
	overlayClip = null;
	overlayTimeMs = 0;
	overlaySpeed = 1;
	overlayLoop = false;
	overlayWeight = 1;
	overlayBlendInMs = 60;
	overlayBlendOutMs = 90;
	overlayMask;
	sampleA = {
		dx: 0,
		dy: 0,
		drot: 0,
		sx: 1,
		sy: 1
	};
	sampleB = {
		dx: 0,
		dy: 0,
		drot: 0,
		sx: 1,
		sy: 1
	};
	listeners = /* @__PURE__ */ new Set();
	worldDirty = true;
	constructor(skeleton) {
		this.skeleton = skeleton;
		const nB = skeleton.bones.length;
		this.boneLocalX = new Float32Array(nB);
		this.boneLocalY = new Float32Array(nB);
		this.boneLocalRot = new Float32Array(nB);
		this.boneLocalScaleX = new Float32Array(nB);
		this.boneLocalScaleY = new Float32Array(nB);
		this.boneManualX = new Float32Array(nB);
		this.boneManualY = new Float32Array(nB);
		this.boneManualRot = new Float32Array(nB);
		this.boneWorldMat = new Float32Array(nB * 6);
		this.boneWorldRot = new Float32Array(nB);
		this.boneWorldScaleX = new Float32Array(nB);
		this.boneWorldScaleY = new Float32Array(nB);
		this.overlayMask = new Uint8Array(nB);
		const nS = skeleton.slots.length;
		this.slotAttachments = new Array(nS);
		this.slotTint = new Uint32Array(nS);
		this.slotAlpha = new Float32Array(nS);
		this.slotZOrder = new Int32Array(nS);
		this.resetToSetupPose();
	}
	/** Reset all bones, slots, and attachments to the skeleton's rest setup pose. */
	resetToSetupPose() {
		const bones = this.skeleton.bones;
		for (let i = 0; i < bones.length; i++) {
			const b = bones[i];
			this.boneLocalX[i] = b.restX;
			this.boneLocalY[i] = b.restY;
			this.boneLocalRot[i] = b.restRotation;
			this.boneLocalScaleX[i] = b.restScaleX;
			this.boneLocalScaleY[i] = b.restScaleY;
			this.boneManualX[i] = 0;
			this.boneManualY[i] = 0;
			this.boneManualRot[i] = 0;
		}
		const slots = this.skeleton.slots;
		for (let i = 0; i < slots.length; i++) {
			const s = slots[i];
			this.slotAttachments[i] = s.defaultAttachment;
			this.slotTint[i] = s.restTint;
			this.slotAlpha[i] = s.restAlpha;
			this.slotZOrder[i] = s.zOrder;
		}
		this.worldDirty = true;
		return this;
	}
	setPosition(x, y) {
		this.x = x;
		this.y = y;
		this.worldDirty = true;
		return this;
	}
	setScale(sx, sy = sx) {
		this.scaleX = sx;
		this.scaleY = sy;
		this.worldDirty = true;
		return this;
	}
	setFlip(flipX, flipY = this.flipY) {
		this.flipX = flipX;
		this.flipY = flipY;
		this.worldDirty = true;
		return this;
	}
	/** Swap a single slot's equipped cutout part in O(1) (`null` hides/unequips the slot). */
	setAttachment(slotName, attachmentId) {
		const sIdx = this.skeleton.slotIndexByName.get(slotName);
		if (sIdx === void 0) throw new Error(`Rig2D(${this.skeleton.id}): unknown slot "${slotName}"`);
		if (attachmentId !== null && !this.skeleton.attachments.has(attachmentId)) throw new Error(`Rig2D(${this.skeleton.id}): unknown attachment "${attachmentId}"`);
		this.slotAttachments[sIdx] = attachmentId;
		return this;
	}
	getAttachment(slotName) {
		const sIdx = this.skeleton.slotIndexByName.get(slotName);
		return sIdx === void 0 ? null : this.slotAttachments[sIdx];
	}
	getSlotAttachmentByIndex(slotIndex) {
		const id = this.slotAttachments[slotIndex];
		return id ? this.skeleton.attachments.get(id) ?? null : null;
	}
	/** Apply a named skin from the skeleton or an explicit `{ slotName: attachmentId | null }` wardrobe map. */
	applySkin(skinNameOrMap) {
		const map = typeof skinNameOrMap === "string" ? this.skeleton.skins.get(skinNameOrMap) : skinNameOrMap;
		if (!map) throw new Error(`Rig2D(${this.skeleton.id}): unknown skin "${String(skinNameOrMap)}"`);
		for (const [slotName, attId] of Object.entries(map)) if (this.skeleton.slotIndexByName.has(slotName)) this.setAttachment(slotName, attId);
		return this;
	}
	setSlotTint(slotName, tintRgb, alpha) {
		const sIdx = this.skeleton.slotIndexByName.get(slotName);
		if (sIdx === void 0) return this;
		this.slotTint[sIdx] = tintRgb & 0xffffff;
		if (alpha !== void 0) this.slotAlpha[sIdx] = alpha;
		return this;
	}
	/** Apply an additive procedural bone offset (e.g. aiming arm or head tracking cursor). */
	setBoneManualOffset(boneName, dx = 0, dy = 0, drot = 0) {
		const bIdx = this.skeleton.boneIndexByName.get(boneName);
		if (bIdx === void 0) return this;
		this.boneManualX[bIdx] = dx;
		this.boneManualY[bIdx] = dy;
		this.boneManualRot[bIdx] = drot;
		this.worldDirty = true;
		return this;
	}
	onEvent(fn) {
		this.listeners.add(fn);
		return () => {
			this.listeners.delete(fn);
		};
	}
	get currentClipName() {
		return this.baseClip?.name ?? null;
	}
	get activeOverlayClipName() {
		return this.overlayClip?.name ?? null;
	}
	/** Start or crossfade to a base locomotion/idle animation clip. */
	play(clipOrName, opts = {}) {
		const clip = typeof clipOrName === "string" ? this.skeleton.clips.get(clipOrName) : clipOrName;
		if (!clip) throw new Error(`Rig2D(${this.skeleton.id}): unknown clip "${String(clipOrName)}"`);
		if (this.baseClip === clip && !opts.restart) {
			if (opts.speed !== void 0) this.baseSpeed = opts.speed;
			if (opts.loop !== void 0) this.baseLoop = opts.loop;
			return this;
		}
		const fade = Math.max(0, opts.crossfadeMs ?? 0);
		if (fade > 0 && this.baseClip) {
			this.prevClip = this.baseClip;
			this.prevTimeMs = this.baseTimeMs;
			this.crossfadeElapsedMs = 0;
			this.crossfadeDurationMs = fade;
		} else {
			this.prevClip = null;
			this.crossfadeDurationMs = 0;
		}
		this.baseClip = clip;
		this.baseTimeMs = 0;
		this.baseSpeed = opts.speed ?? 1;
		this.baseLoop = opts.loop ?? clip.loop !== false;
		this.evaluatePose();
		return this;
	}
	/** Play an action overlay clip (e.g. axe chop, pickaxe mine, lantern raise) masked onto specific bones. */
	playOverlay(clipOrName, opts = {}) {
		const clip = typeof clipOrName === "string" ? this.skeleton.clips.get(clipOrName) : clipOrName;
		if (!clip) throw new Error(`Rig2D(${this.skeleton.id}): unknown overlay clip "${String(clipOrName)}"`);
		this.overlayClip = clip;
		this.overlayTimeMs = 0;
		this.overlaySpeed = opts.speed ?? 1;
		this.overlayLoop = opts.loop ?? Boolean(clip.loop);
		this.overlayWeight = Math.max(0, Math.min(1, opts.weight ?? 1));
		this.overlayBlendInMs = Math.max(0, opts.blendInMs ?? 50);
		this.overlayBlendOutMs = Math.max(0, opts.blendOutMs ?? 80);
		this.overlayMask.fill(0);
		if (!opts.bones || opts.bones.length === 0) this.overlayMask.fill(1);
		else {
			const includeChildren = opts.includeChildren !== false;
			for (const name of opts.bones) {
				const idx = this.skeleton.boneIndexByName.get(name);
				if (idx !== void 0) this.overlayMask[idx] = 1;
			}
			if (includeChildren) {
				const bones = this.skeleton.bones;
				for (let i = 0; i < bones.length; i++) {
					const p = bones[i].parentIndex;
					if (p >= 0 && this.overlayMask[p]) this.overlayMask[i] = 1;
				}
			}
		}
		this.evaluatePose();
		return this;
	}
	clearOverlay() {
		this.overlayClip = null;
		this.evaluatePose();
		return this;
	}
	/** Deterministically advance animation tracks by `deltaMs` and fire any crossed keyframe events. */
	step(deltaMs) {
		const dt = Math.max(0, deltaMs);
		if (this.prevClip && this.crossfadeDurationMs > 0) {
			this.crossfadeElapsedMs += dt;
			this.prevTimeMs = this.advanceClipTime(this.prevClip, this.prevTimeMs, dt * this.baseSpeed, true, false);
			if (this.crossfadeElapsedMs >= this.crossfadeDurationMs) {
				this.prevClip = null;
				this.crossfadeDurationMs = 0;
			}
		}
		if (this.baseClip) this.baseTimeMs = this.advanceClipTime(this.baseClip, this.baseTimeMs, dt * this.baseSpeed, this.baseLoop, true);
		if (this.overlayClip) {
			const nextT = this.advanceClipTime(this.overlayClip, this.overlayTimeMs, dt * this.overlaySpeed, this.overlayLoop, true);
			this.overlayTimeMs = nextT;
			if (!this.overlayLoop && nextT >= this.overlayClip.durationMs) this.overlayClip = null;
		}
		this.evaluatePose();
		return this;
	}
	advanceClipTime(clip, prevTime, scaledDt, loop, fireEvents) {
		const dur = Math.max(.001, clip.durationMs);
		if (scaledDt <= 0) return prevTime;
		const rawNext = prevTime + scaledDt;
		if (!loop) {
			const clamped = Math.min(dur, rawNext);
			if (fireEvents && clip.events?.length) this.emitEventsInRange(clip, prevTime, clamped, true);
			return clamped;
		}
		const wrapped = rawNext % dur;
		if (fireEvents && clip.events?.length) {
			if (rawNext < dur) this.emitEventsInRange(clip, prevTime, rawNext, false);
			else {
				this.emitEventsInRange(clip, prevTime, dur, true);
				const fullLoops = Math.floor(rawNext / dur) - 1;
				for (let k = 0; k < Math.min(4, fullLoops); k++) this.emitEventsInRange(clip, -1, dur, true);
				this.emitEventsInRange(clip, -1, wrapped, false);
			}
		}
		return wrapped;
	}
	emitEventsInRange(clip, t0, t1, inclusiveEnd) {
		const evs = clip.events;
		if (!evs || this.listeners.size === 0) return;
		for (let i = 0; i < evs.length; i++) {
			const ev = evs[i];
			const afterStart = ev.timeMs > t0;
			const beforeEnd = inclusiveEnd ? ev.timeMs <= t1 : ev.timeMs < t1;
			if (afterStart && beforeEnd) for (const fn of this.listeners) fn(ev.name, clip.name, ev.timeMs);
		}
	}
	evaluatePose() {
		const bones = this.skeleton.bones;
		const fadeAlpha = this.prevClip && this.crossfadeDurationMs > 0 ? Math.min(1, this.crossfadeElapsedMs / this.crossfadeDurationMs) : 1;
		let overlayAlpha = 0;
		if (this.overlayClip) {
			let env = 1;
			if (this.overlayBlendInMs > 0 && this.overlayTimeMs < this.overlayBlendInMs) env = this.overlayTimeMs / this.overlayBlendInMs;
			else if (!this.overlayLoop && this.overlayBlendOutMs > 0 && this.overlayClip.durationMs - this.overlayTimeMs < this.overlayBlendOutMs) env = Math.max(0, (this.overlayClip.durationMs - this.overlayTimeMs) / this.overlayBlendOutMs);
			overlayAlpha = this.overlayWeight * env;
		}
		for (let i = 0; i < bones.length; i++) {
			const b = bones[i];
			let dx = 0, dy = 0, drot = 0, sx = 1, sy = 1;
			if (this.baseClip) {
				sampleBoneTrack(this.baseClip.tracks[b.name], this.baseTimeMs, this.sampleA);
				dx = this.sampleA.dx;
				dy = this.sampleA.dy;
				drot = this.sampleA.drot;
				sx = this.sampleA.sx;
				sy = this.sampleA.sy;
				if (this.prevClip && fadeAlpha < 1) {
					sampleBoneTrack(this.prevClip.tracks[b.name], this.prevTimeMs, this.sampleB);
					dx = this.sampleB.dx + (dx - this.sampleB.dx) * fadeAlpha;
					dy = this.sampleB.dy + (dy - this.sampleB.dy) * fadeAlpha;
					drot = this.sampleB.drot + wrapAngleDelta(this.sampleB.drot, drot) * fadeAlpha;
					sx = this.sampleB.sx + (sx - this.sampleB.sx) * fadeAlpha;
					sy = this.sampleB.sy + (sy - this.sampleB.sy) * fadeAlpha;
				}
			}
			if (this.overlayClip && overlayAlpha > 0 && this.overlayMask[i]) {
				if (sampleBoneTrack(this.overlayClip.tracks[b.name], this.overlayTimeMs, this.sampleB)) {
					dx = dx + (this.sampleB.dx - dx) * overlayAlpha;
					dy = dy + (this.sampleB.dy - dy) * overlayAlpha;
					drot = drot + wrapAngleDelta(drot, this.sampleB.drot) * overlayAlpha;
					sx = sx + (this.sampleB.sx - sx) * overlayAlpha;
					sy = sy + (this.sampleB.sy - sy) * overlayAlpha;
				}
			}
			this.boneLocalX[i] = b.restX + dx + this.boneManualX[i];
			this.boneLocalY[i] = b.restY + dy + this.boneManualY[i];
			this.boneLocalRot[i] = b.restRotation + drot + this.boneManualRot[i];
			this.boneLocalScaleX[i] = b.restScaleX * sx;
			this.boneLocalScaleY[i] = b.restScaleY * sy;
		}
		const applySlotTracks = (clip, t) => {
			if (!clip?.slotTracks) return;
			for (const [slotName, keys] of Object.entries(clip.slotTracks)) {
				const sIdx = this.skeleton.slotIndexByName.get(slotName);
				if (sIdx === void 0 || !keys.length) continue;
				let chosen;
				for (let k = 0; k < keys.length; k++) if (keys[k].timeMs <= t) chosen = keys[k].attachment;
				else break;
				if (chosen !== void 0) this.slotAttachments[sIdx] = chosen;
			}
		};
		applySlotTracks(this.baseClip, this.baseTimeMs);
		applySlotTracks(this.overlayClip, this.overlayTimeMs);
		this.worldDirty = true;
	}
	/** Solve hierarchical 2D Forward Kinematics across all bones in topological order (zero heap allocation). */
	solveWorldTransforms() {
		if (!this.worldDirty) return this;
		this.worldDirty = false;
		const rootSx = (this.flipX ? -1 : 1) * this.scaleX;
		const rootSy = (this.flipY ? -1 : 1) * this.scaleY;
		const rCos = Math.cos(this.rotation);
		const rSin = Math.sin(this.rotation);
		const ra = rCos * rootSx;
		const rb = rSin * rootSx;
		const rc = -rSin * rootSy;
		const rd = rCos * rootSy;
		const rtx = this.x;
		const rty = this.y;
		const bones = this.skeleton.bones;
		const mat = this.boneWorldMat;
		for (let i = 0; i < bones.length; i++) {
			const p = bones[i].parentIndex;
			const lx = this.boneLocalX[i];
			const ly = this.boneLocalY[i];
			const lr = this.boneLocalRot[i];
			const lsx = this.boneLocalScaleX[i];
			const lsy = this.boneLocalScaleY[i];
			const cs = Math.cos(lr);
			const sn = Math.sin(lr);
			const la = cs * lsx;
			const lb = sn * lsx;
			const lc = -sn * lsy;
			const ld = cs * lsy;
			let pa, pb, pc, pd, ptx, pty;
			if (p < 0) {
				pa = ra;
				pb = rb;
				pc = rc;
				pd = rd;
				ptx = rtx;
				pty = rty;
				this.boneWorldRot[i] = this.rotation + (this.flipX !== this.flipY ? -lr : lr);
				this.boneWorldScaleX[i] = rootSx * lsx;
				this.boneWorldScaleY[i] = rootSy * lsy;
			} else {
				const po = p * 6;
				pa = mat[po];
				pb = mat[po + 1];
				pc = mat[po + 2];
				pd = mat[po + 3];
				ptx = mat[po + 4];
				pty = mat[po + 5];
				this.boneWorldRot[i] = this.boneWorldRot[p] + (this.flipX !== this.flipY ? -lr : lr);
				this.boneWorldScaleX[i] = this.boneWorldScaleX[p] * lsx;
				this.boneWorldScaleY[i] = this.boneWorldScaleY[p] * lsy;
			}
			const o = i * 6;
			mat[o] = pa * la + pc * lb;
			mat[o + 1] = pb * la + pd * lb;
			mat[o + 2] = pa * lc + pc * ld;
			mat[o + 3] = pb * lc + pd * ld;
			mat[o + 4] = pa * lx + pc * ly + ptx;
			mat[o + 5] = pb * lx + pd * ly + pty;
		}
		return this;
	}
	/** Query a bone's solved world-space position & orientation (ideal for attaching torches, lights, particles, or hitboxes). */
	getBoneWorldTransform(boneName, localOffsetX = 0, localOffsetY = 0, out) {
		this.solveWorldTransforms();
		const idx = this.skeleton.boneIndexByName.get(boneName);
		if (idx === void 0) throw new Error(`Rig2D(${this.skeleton.id}): unknown bone "${boneName}"`);
		const o = idx * 6;
		const a = this.boneWorldMat[o];
		const b = this.boneWorldMat[o + 1];
		const c = this.boneWorldMat[o + 2];
		const d = this.boneWorldMat[o + 3];
		const tx = this.boneWorldMat[o + 4];
		const ty = this.boneWorldMat[o + 5];
		const wx = a * localOffsetX + c * localOffsetY + tx;
		const wy = b * localOffsetX + d * localOffsetY + ty;
		const target = out ?? {
			x: 0,
			y: 0,
			rotation: 0,
			scaleX: 1,
			scaleY: 1,
			a: 1,
			b: 0,
			c: 0,
			d: 1,
			tx: 0,
			ty: 0
		};
		target.x = wx;
		target.y = wy;
		target.rotation = this.boneWorldRot[idx];
		target.scaleX = this.boneWorldScaleX[idx];
		target.scaleY = this.boneWorldScaleY[idx];
		target.a = a;
		target.b = b;
		target.c = c;
		target.d = d;
		target.tx = tx;
		target.ty = ty;
		return target;
	}
};
/**
* Mount a `Rig2DInstance` onto a Stage `Scene` using nested `Container` + `ImageObject` nodes.
* Works identically across WebGL2 (single-batch when sharing a cutout atlas!), WebGPU, Canvas2D, and Node 60fps Headless.
*/
function mountRig2D(scene, instance, opts = {}) {
	const root = scene.add.container(instance.x, instance.y);
	if (opts.trackId) root.trackId = opts.trackId;
	if (opts.depth !== void 0) root.setDepth(opts.depth);
	let shadow = null;
	let shadowSkewX = 0;
	if (opts.contactShadow !== false) {
		const scfg = opts.contactShadow ?? {
			rx: 16,
			ry: 7,
			alpha: .28,
			color: 592656,
			offsetY: 2
		};
		shadow = scene.make.graphics({ add: false });
		shadow.zIndex = -9999;
		shadow.fillStyle(scfg.color ?? 592656, scfg.alpha ?? .28);
		shadow.fillEllipse(0, scfg.offsetY ?? 2, scfg.rx * 2, scfg.ry * 2);
		root.add(shadow);
	}
	const bodyContainer = scene.make.container(0, 0);
	bodyContainer.zIndex = 0;
	root.add(bodyContainer);
	const bones = instance.skeleton.bones;
	const boneContainers = new Array(bones.length);
	for (let i = 0; i < bones.length; i++) {
		const bc = scene.make.container(bones[i].restX, bones[i].restY);
		const p = bones[i].parentIndex;
		if (p < 0) bodyContainer.add(bc);
		else boneContainers[p].add(bc);
		boneContainers[i] = bc;
	}
	for (let i = 0; i < boneContainers.length; i++) boneContainers[i].destroy();
	const slots = instance.skeleton.slots;
	const slotImages = new Array(slots.length);
	const fallbackKey = instance.skeleton.attachments.values().next().value?.textureKey ?? "__WHITE";
	for (let i = 0; i < slots.length; i++) {
		const s = slots[i];
		const att = instance.getSlotAttachmentByIndex(i);
		const img = scene.make.image(0, 0, att?.textureKey ?? fallbackKey, att?.frame);
		img.zIndex = s.zOrder;
		img.blendMode = s.blendMode;
		bodyContainer.add(img);
		slotImages[i] = img;
	}
	const locMat = new Float32Array(bones.length * 6);
	const locRot = new Float32Array(bones.length);
	const locSx = new Float32Array(bones.length);
	const locSy = new Float32Array(bones.length);
	const sync = () => {
		root.x = instance.x;
		root.y = instance.y;
		root.rotation = instance.rotation;
		bodyContainer.scaleX = (instance.flipX ? -1 : 1) * instance.scaleX;
		bodyContainer.scaleY = (instance.flipY ? -1 : 1) * instance.scaleY;
		if (shadow) {
			shadow.scaleX = instance.scaleX + Math.abs(shadowSkewX) * .15;
			shadow.scaleY = instance.scaleY;
		}
		for (let i = 0; i < bones.length; i++) {
			const p = bones[i].parentIndex;
			const lx = instance.boneLocalX[i];
			const ly = instance.boneLocalY[i];
			const lr = instance.boneLocalRot[i];
			const lsx = instance.boneLocalScaleX[i];
			const lsy = instance.boneLocalScaleY[i];
			const cs = Math.cos(lr);
			const sn = Math.sin(lr);
			const la = cs * lsx, lb = sn * lsx, lc = -sn * lsy, ld = cs * lsy;
			const o = i * 6;
			if (p < 0) {
				locMat[o] = la;
				locMat[o + 1] = lb;
				locMat[o + 2] = lc;
				locMat[o + 3] = ld;
				locMat[o + 4] = lx;
				locMat[o + 5] = ly;
				locRot[i] = lr;
				locSx[i] = lsx;
				locSy[i] = lsy;
			} else {
				const po = p * 6;
				const pa = locMat[po], pb = locMat[po + 1], pc = locMat[po + 2], pd = locMat[po + 3];
				locMat[o] = pa * la + pc * lb;
				locMat[o + 1] = pb * la + pd * lb;
				locMat[o + 2] = pa * lc + pc * ld;
				locMat[o + 3] = pb * lc + pd * ld;
				locMat[o + 4] = pa * lx + pc * ly + locMat[po + 4];
				locMat[o + 5] = pb * lx + pd * ly + locMat[po + 5];
				locRot[i] = locRot[p] + lr;
				locSx[i] = locSx[p] * lsx;
				locSy[i] = locSy[p] * lsy;
			}
		}
		for (let i = 0; i < slots.length; i++) {
			const img = slotImages[i];
			const att = instance.getSlotAttachmentByIndex(i);
			if (!att || instance.slotAlpha[i] <= 0) {
				img.visible = false;
				continue;
			}
			img.visible = true;
			if (img.texture.key !== att.textureKey || att.frame !== void 0 && img.frame.name !== String(att.frame)) img.setTexture(att.textureKey, att.frame);
			img.setOrigin(att.originX ?? .5, att.originY ?? .5);
			img.zIndex = instance.slotZOrder[i];
			const bIdx = slots[i].boneIndex;
			const bo = bIdx * 6;
			const ax = att.x ?? 0;
			const ay = att.y ?? 0;
			img.x = locMat[bo] * ax + locMat[bo + 2] * ay + locMat[bo + 4];
			img.y = locMat[bo + 1] * ax + locMat[bo + 3] * ay + locMat[bo + 5];
			img.rotation = locRot[bIdx] + (att.rotation ?? 0);
			img.scaleX = locSx[bIdx] * (att.scaleX ?? 1);
			img.scaleY = locSy[bIdx] * (att.scaleY ?? 1);
			const slotTint = instance.slotTint[i];
			const attTint = att.tint ?? 0xffffff;
			const mergedTint = slotTint === 0xffffff ? attTint : attTint === 0xffffff ? slotTint : (slotTint >> 16 & 255) * (attTint >> 16 & 255) / 255 << 16 | (slotTint >> 8 & 255) * (attTint >> 8 & 255) / 255 << 8 | ((slotTint & 255) * (attTint & 255) / 255 | 0);
			img.setTint(mergedTint);
			img.alpha = instance.slotAlpha[i] * (att.alpha ?? 1);
		}
	};
	sync();
	return {
		container: root,
		instance,
		shadow,
		slotImages,
		update(deltaMs = 0) {
			if (deltaMs > 0) instance.step(deltaMs);
			sync();
		},
		sync,
		destroy() {
			root.destroy();
		}
	};
}
/**
* Pack procedural 2D cutout parts (heads, hats, robes, axes, pickaxes, torches, shields) onto a single padded atlas canvas
* with crisp hand-drawn outlines — zero external PNG files needed!
*/
function bakeCutoutAtlas(textureKey, parts, createCanvasFn, padding = 4) {
	const makeCanvas = createCanvasFn ?? ((w, h) => {
		if (typeof document === "undefined") throw new Error("bakeCutoutAtlas: pass createCanvasFn in headless Node environments");
		const c = document.createElement("canvas");
		c.width = w;
		c.height = h;
		return c;
	});
	const maxShelfW = 512;
	let curX = padding;
	let curY = padding;
	let rowH = 0;
	let usedW = 64;
	const placements = [];
	for (const spec of parts) {
		const pw = Math.ceil(spec.width);
		const ph = Math.ceil(spec.height);
		if (curX + pw + padding > maxShelfW && curX > padding) {
			curX = padding;
			curY += rowH + padding;
			rowH = 0;
		}
		placements.push({
			spec,
			x: curX,
			y: curY
		});
		curX += pw + padding;
		if (curX > usedW) usedW = curX;
		if (ph > rowH) rowH = ph;
	}
	const atlasW = Math.max(32, usedW);
	const atlasH = Math.max(32, curY + rowH + padding);
	const canvas = makeCanvas(atlasW, atlasH);
	const ctx = canvas.getContext("2d");
	if (!ctx) throw new Error("bakeCutoutAtlas: 2D context unavailable");
	ctx.clearRect(0, 0, atlasW, atlasH);
	ctx.lineJoin = "round";
	ctx.lineCap = "round";
	const frames = {};
	const attachments = {};
	for (const { spec, x, y } of placements) {
		ctx.save();
		ctx.translate(x, y);
		for (const op of spec.shapes) {
			ctx.beginPath();
			switch (op.kind) {
				case "roundRect": {
					const r = Math.min(op.r, op.w * .5, op.h * .5);
					ctx.moveTo(op.x + r, op.y);
					ctx.arcTo(op.x + op.w, op.y, op.x + op.w, op.y + op.h, r);
					ctx.arcTo(op.x + op.w, op.y + op.h, op.x, op.y + op.h, r);
					ctx.arcTo(op.x, op.y + op.h, op.x, op.y, r);
					ctx.arcTo(op.x, op.y, op.x + op.w, op.y, r);
					ctx.closePath();
					break;
				}
				case "ellipse":
					ctx.ellipse(op.cx, op.cy, op.rx, op.ry, 0, 0, TWO_PI);
					break;
				case "circle":
					ctx.arc(op.cx, op.cy, op.r, 0, TWO_PI);
					break;
				case "poly":
					if (op.points.length > 0) {
						ctx.moveTo(op.points[0][0], op.points[0][1]);
						for (let i = 1; i < op.points.length; i++) ctx.lineTo(op.points[i][0], op.points[i][1]);
						if (op.close !== false) ctx.closePath();
					}
					break;
				case "line":
					ctx.moveTo(op.x1, op.y1);
					ctx.lineTo(op.x2, op.y2);
			}
			if ("fill" in op && op.fill !== void 0) {
				ctx.fillStyle = rgbToCss(op.fill);
				ctx.fill();
			}
			if (op.stroke !== void 0) {
				ctx.strokeStyle = rgbToCss(op.stroke);
				ctx.lineWidth = op.lineWidth ?? 2;
				ctx.stroke();
			}
		}
		ctx.restore();
		frames[spec.id] = {
			x,
			y,
			w: spec.width,
			h: spec.height
		};
		attachments[spec.id] = {
			id: spec.id,
			textureKey,
			frame: spec.id,
			width: spec.width,
			height: spec.height,
			originX: spec.originX ?? .5,
			originY: spec.originY ?? .5,
			x: spec.offsetX ?? 0,
			y: spec.offsetY ?? 0,
			rotation: spec.rotation ?? 0
		};
	}
	return {
		textureKey,
		canvas,
		width: atlasW,
		height: atlasH,
		frames,
		attachments,
		registerOnScene(scene) {
			const tex = scene.textures.addImage(textureKey, canvas);
			if (!tex) return;
			for (const [frameId, rect] of Object.entries(frames)) tex.add(frameId, 0, rect.x, rect.y, rect.w, rect.h);
		}
	};
}
export { Rig2DInstance, bakeCutoutAtlas, defineRig2DSkeleton, evalRigCurve, mountRig2D, wrapAngleDelta };
