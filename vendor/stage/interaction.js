// src/interaction.ts
/** Perceptually clean channel-wise RGB color interpolation (`t` clamped to `[0, 1]`). */
function mixRgbColor(rgbA, rgbB, t) {
	const k = t <= 0 ? 0 : t >= 1 ? 1 : t;
	const inv = 1 - k;
	const ar = rgbA >>> 16 & 255;
	const ag = rgbA >>> 8 & 255;
	const ab = rgbA & 255;
	const br = rgbB >>> 16 & 255;
	const bg = rgbB >>> 8 & 255;
	const bb = rgbB & 255;
	const r = Math.round(ar * inv + br * k) & 255;
	const g = Math.round(ag * inv + bg * k) & 255;
	const b = Math.round(ab * inv + bb * k) & 255;
	return r << 16 | g << 8 | b;
}
function isBackgroundCandidate(obj) {
	if (!obj || !obj.visible) return false;
	const tp = obj.type;
	return tp === "Panel" || tp === "Rectangle" || tp === "NineSlice" || tp === "Image" || tp === "Sprite";
}
/** Resolve the primary visual background object for a standalone node or composite `Container` button. */
function resolveButtonVisualTarget(node, explicitTarget) {
	if (explicitTarget) return explicitTarget;
	const anyNode = node;
	if (isBackgroundCandidate(anyNode)) return anyNode;
	if (anyNode.type === "Container" && Array.isArray(anyNode.list)) for (let i = 0; i < anyNode.list.length; i++) {
		const ch = anyNode.list[i];
		if (isBackgroundCandidate(ch) && (ch.width ?? 0) > 0 && (ch.height ?? 0) > 0) return ch;
	}
	return anyNode;
}
/** Compute local unscaled/origin-adjusted bounding box `{ x, y, width, height }` of a node or composite `Container`. */
function resolveNodeLocalBox(node, explicitTarget) {
	if (!node) return null;
	const w = node.width ?? 0;
	const h = node.height ?? 0;
	if (w > 0 && h > 0) {
		const ox = node.customOrigin ? node.displayOriginX ?? w * (node.originX ?? .5) : w * (node.originX ?? .5);
		const oy = node.customOrigin ? node.displayOriginY ?? h * (node.originY ?? .5) : h * (node.originY ?? .5);
		return {
			x: -ox,
			y: -oy,
			width: w,
			height: h
		};
	}
	const bg = resolveButtonVisualTarget(node, explicitTarget);
	if (bg && bg !== node && (bg.width ?? 0) > 0 && (bg.height ?? 0) > 0) {
		const bw = Math.abs((bg.width ?? 0) * (bg.scaleX ?? 1));
		const bh = Math.abs((bg.height ?? 0) * (bg.scaleY ?? 1));
		const ox = bg.originX ?? .5;
		const oy = bg.originY ?? .5;
		return {
			x: (bg.x ?? 0) - bw * ox,
			y: (bg.y ?? 0) - bh * oy,
			width: bw,
			height: bh
		};
	}
	if (node.type === "Container" && Array.isArray(node.list) && node.list.length > 0) {
		let minX = 1e400;
		let minY = 1e400;
		let maxX = -1e400;
		let maxY = -1e400;
		for (let i = 0; i < node.list.length; i++) {
			const ch = node.list[i];
			if (!ch || !ch.visible) continue;
			const cw = Math.abs((ch.width ?? 0) * (ch.scaleX ?? 1));
			const chH = Math.abs((ch.height ?? 0) * (ch.scaleY ?? 1));
			if (cw <= 0 || chH <= 0) continue;
			const lx = (ch.x ?? 0) - cw * (ch.originX ?? .5);
			const ly = (ch.y ?? 0) - chH * (ch.originY ?? .5);
			if (lx < minX) minX = lx;
			if (ly < minY) minY = ly;
			if (lx + cw > maxX) maxX = lx + cw;
			if (ly + chH > maxY) maxY = ly + chH;
		}
		if (minX < maxX && minY < maxY) return {
			x: minX,
			y: minY,
			width: maxX - minX,
			height: maxY - minY
		};
	}
	return null;
}
function captureBackgroundSnapshot(bg) {
	const hasFill = typeof bg?.fillColor === "number";
	const hasBorder = typeof bg?.borderColor === "number" && typeof bg?.borderWidth === "number";
	const hasTopGlint = typeof bg?.topGlintAlpha === "number" && typeof bg?.topGlintHeight === "number";
	const hasTint = typeof bg?.tintTopLeft === "number" || typeof bg?.setTint === "function";
	return {
		target: bg,
		hasFill,
		fillColor: hasFill ? bg.fillColor : 0xffffff,
		fillAlpha: typeof bg?.fillAlpha === "number" ? bg.fillAlpha : 1,
		hasBorder,
		borderColor: hasBorder ? bg.borderColor : 0,
		borderAlpha: typeof bg?.borderAlpha === "number" ? bg.borderAlpha : 1,
		borderWidth: hasBorder ? bg.borderWidth : 0,
		hasTopGlint,
		topGlintColor: typeof bg?.topGlintColor === "number" ? bg.topGlintColor : 0xffffff,
		topGlintAlpha: hasTopGlint ? bg.topGlintAlpha : 0,
		topGlintHeight: hasTopGlint ? bg.topGlintHeight : 0,
		hasTint,
		tint: typeof bg?.tintTopLeft === "number" ? bg.tintTopLeft : 0xffffff
	};
}
function collectTextTargets(node, companions) {
	const out = [];
	if (node?.type === "Text") out.push(node);
	if (node?.type === "Container" && Array.isArray(node.list)) {
		for (let i = 0; i < node.list.length; i++) if (node.list[i]?.type === "Text") out.push(node.list[i]);
	}
	if (companions) for (let i = 0; i < companions.length; i++) {
		const c = companions[i];
		if (c?.type === "Text" && out.indexOf(c) < 0) out.push(c);
	}
	return out;
}
/**
* Viewport-singleton interactive button & control state coordinator for a Stage `Scene`.
*/
var InteractionLayer = class {
	scene;
	enabled;
	triggerOn;
	gamepadSouthVisualPress;
	explicitSurfaces;
	records = /* @__PURE__ */ new WeakMap();
	activeNodes = /* @__PURE__ */ new Set();
	virtualTargets = /* @__PURE__ */ new Map();
	virtualStates = /* @__PURE__ */ new Map();
	pointerX = 0;
	pointerY = 0;
	pointerInside = false;
	pointerDown = false;
	pointerButton = 0;
	pointerShift = false;
	pointerSource = "mouse";
	pressCandidateId = null;
	rightPressCandidateId = null;
	_hoveredTrackId = null;
	_pressedTrackId = null;
	_hoveredBounds = null;
	_hoveredFocusRing = false;
	_hoveredCursor = null;
	_disposed = false;
	_tmpCamMat = {
		a: 1,
		b: 0,
		c: 0,
		d: 1,
		tx: 0,
		ty: 0,
		scaleX: 1,
		scaleY: 1
	};
	teardowns = [];
	constructor(scene, options = {}) {
		this.scene = scene;
		this.enabled = options.enabled ?? true;
		this.explicitSurfaces = options.surfaces;
		this.triggerOn = options.triggerOn ?? "up";
		this.gamepadSouthVisualPress = options.gamepadSouthVisualPress ?? true;
		const scAny = scene;
		scAny._interactionLayer = this;
		const kernel = scAny?.game?.kernel;
		if (kernel && typeof kernel.onInputDeviceChange === "function") this.teardowns.push(kernel.onInputDeviceChange(() => this.sync()));
		const inp = scAny?.input;
		if (inp && typeof inp.on === "function") {
			const classifySource = (p) => {
				if (p?.wasTouch || p?.event?.pointerType === "touch" || p?.event?.source === "touch") return "touch";
				if (p?.event?.pointerType === "gamepad" || p?.event?.source === "gamepad") return "gamepad";
				return "mouse";
			};
			const toLogical = (p) => {
				const { dpr } = this.resolveViewportMetrics();
				return {
					x: (p?.x ?? 0) / dpr,
					y: (p?.y ?? 0) / dpr
				};
			};
			const onMove = (p) => {
				if (this._disposed || !this.enabled) return;
				const src = classifySource(p);
				const pt = toLogical(p);
				this.pointerX = pt.x;
				this.pointerY = pt.y;
				this.pointerSource = src;
				this.pointerShift = Boolean(p?.event?.shiftKey);
				if (src === "touch") {
					if (!this.pointerDown) this.pointerInside = false;
				} else this.pointerInside = true;
				this.sync();
			};
			const onDown = (p) => {
				if (this._disposed || !this.enabled) return;
				const src = classifySource(p);
				const pt = toLogical(p);
				const btn = typeof p?.button === "number" ? p.button : typeof p?.event?.button === "number" ? p.event.button : 0;
				const shift = Boolean(p?.event?.shiftKey);
				this.handlePointerDown(pt.x, pt.y, btn, src, shift);
			};
			const onUp = (p) => {
				if (this._disposed) return;
				const src = classifySource(p);
				const pt = toLogical(p);
				const btn = typeof p?.button === "number" ? p.button : typeof p?.event?.button === "number" ? p.event.button : this.pointerButton;
				const shift = Boolean(p?.event?.shiftKey);
				this.handlePointerUp(pt.x, pt.y, btn, src, shift, false);
			};
			const onUpOutside = (p) => {
				if (this._disposed) return;
				const src = classifySource(p);
				const pt = toLogical(p);
				const btn = typeof p?.button === "number" ? p.button : typeof p?.event?.button === "number" ? p.event.button : this.pointerButton;
				const shift = Boolean(p?.event?.shiftKey);
				this.handlePointerUp(pt.x, pt.y, btn, src, shift, true);
			};
			const onOut = () => {
				if (this._disposed) return;
				this.pointerInside = false;
				this.pointerDown = false;
				this.pressCandidateId = null;
				this.rightPressCandidateId = null;
				this.sync();
			};
			inp.on("pointermove", onMove);
			inp.on("pointerdown", onDown);
			inp.on("pointerup", onUp);
			inp.on("pointerupoutside", onUpOutside);
			inp.on("gameout", onOut);
			this.teardowns.push(() => {
				inp.off?.("pointermove", onMove);
				inp.off?.("pointerdown", onDown);
				inp.off?.("pointerup", onUp);
				inp.off?.("pointerupoutside", onUpOutside);
				inp.off?.("gameout", onOut);
			});
		}
		this.sync();
	}
	/** Sanitized `trackId` (or `id`) of the currently hovered interactive button, or `null`. */
	get hoveredTrackId() {
		return this._hoveredTrackId;
	}
	/** Sanitized `trackId` (or `id`) of the currently pressed interactive button, or `null`. */
	get pressedTrackId() {
		return this._pressedTrackId;
	}
	/** Logical viewport rectangle `{ x, y, width, height }` of the currently hovered interactive button (resting slot, jitter-free). */
	get hoveredBounds() {
		return this._hoveredBounds;
	}
	/** True when the hovered button wants `CursorLayer` to draw its focus/hover highlight ring around `hoveredBounds`. */
	get hoveredWantsFocusRing() {
		return this._hoveredFocusRing;
	}
	/** Resolved semantic cursor shape (`'pointer'`, `'not-allowed'`, etc.) for the currently hovered interactive control, or `null`. */
	get hoveredCursor() {
		return this._hoveredCursor;
	}
	configure(options) {
		if (options.enabled !== void 0) this.enabled = options.enabled;
		if (options.surfaces !== void 0) this.explicitSurfaces = options.surfaces;
		if (options.triggerOn !== void 0) this.triggerOn = options.triggerOn;
		if (options.gamepadSouthVisualPress !== void 0) this.gamepadSouthVisualPress = options.gamepadSouthVisualPress;
		this.sync();
		return this;
	}
	/** Register a virtual interactive button region (e.g. HUD slot or procedural region). Returns an idempotent disposer. */
	registerTarget(target) {
		this.virtualTargets.set(target.id, target);
		this.virtualStates.set(target.id, target.disabled?.() ? "disabled" : "normal");
		this.sync();
		let disposed = false;
		return () => {
			if (disposed) return;
			disposed = true;
			if (this.virtualTargets.get(target.id) === target) {
				this.virtualTargets.delete(target.id);
				this.virtualStates.delete(target.id);
				if (this.pressCandidateId === target.id) this.pressCandidateId = null;
				if (this.rightPressCandidateId === target.id) this.rightPressCandidateId = null;
				this.sync();
			}
		};
	}
	/** Read the current `InteractionState` of a registered virtual target id. */
	getVirtualState(id) {
		return this.virtualStates.get(id) ?? null;
	}
	/** Programmatically move the logical pointer (for headless simulations, tests, and replays). */
	setPointer(x, y, source = "mouse") {
		this.pointerX = x;
		this.pointerY = y;
		this.pointerSource = source;
		this.pointerInside = source !== "touch" || this.pointerDown;
		this.sync();
		return this;
	}
	/** Clear pointer hover (e.g. leaving the viewport). */
	clearPointer() {
		this.pointerInside = false;
		this.pointerDown = false;
		this.pressCandidateId = null;
		this.rightPressCandidateId = null;
		this.sync();
		return this;
	}
	/** Programmatically begin a press at logical coordinates `(x, y)`. */
	pressAt(x, y, options = {}) {
		return this.handlePointerDown(x, y, options.button ?? 0, options.source ?? "mouse", Boolean(options.shiftKey));
	}
	/** Programmatically release a press at logical coordinates `(x, y)`. */
	releaseAt(x, y, options = {}) {
		return this.handlePointerUp(x, y, options.button ?? this.pointerButton, options.source ?? this.pointerSource, Boolean(options.shiftKey), false);
	}
	/** Programmatically perform a complete press + release tap/click at logical coordinates `(x, y)`. */
	clickAt(x, y, options = {}) {
		const downHit = this.pressAt(x, y, options);
		const upFired = this.releaseAt(x, y, options);
		return downHit || upFired;
	}
	/** Reset any applied visual state deltas on `node` and recapture its resting baseline on the next sync. */
	resetNodeBaseline(node) {
		const rec = this.records.get(node);
		if (rec) {
			this.applyVisualState(node, node.button, rec, "normal", true);
			rec.baseBg = null;
			rec.baseTextColors.clear();
		}
	}
	resolveViewportMetrics() {
		const sc = this.scene;
		const cam = sc?.cameras?.main;
		const scale = sc?.scale;
		let dpr = 1;
		if (typeof cam?.dpr === "number" && Number.isFinite(cam.dpr) && cam.dpr > 0) dpr = cam.dpr;
		else if (typeof scale?.logicalWidth === "number" && scale.logicalWidth > 0 && typeof scale?.width === "number" && scale.width > 0) dpr = scale.width / scale.logicalWidth;
		else if (typeof sc?.dpr === "number" && Number.isFinite(sc.dpr) && sc.dpr > 0) dpr = sc.dpr;
		const width = typeof scale?.logicalWidth === "number" && scale.logicalWidth > 0 ? scale.logicalWidth : typeof scale?.width === "number" && scale.width > 0 ? Math.round(scale.width / dpr) : 1280;
		const height = typeof scale?.logicalHeight === "number" && scale.logicalHeight > 0 ? scale.logicalHeight : typeof scale?.height === "number" && scale.height > 0 ? Math.round(scale.height / dpr) : 720;
		return {
			dpr,
			width: Math.max(1, width),
			height: Math.max(1, height)
		};
	}
	resolveSurfaces() {
		if (this.explicitSurfaces !== void 0) return this.explicitSurfaces;
		const scSurf = this.scene?.surfaces;
		if (scSurf && typeof scSurf.isBlocked === "function") return scSurf;
		return null;
	}
	isSurfaceAllowed(surfaceId, isWorldSpace) {
		const surfaces = this.resolveSurfaces();
		if (!surfaces) return true;
		if (surfaceId) return !surfaces.isBlocked(surfaceId);
		if (isWorldSpace && typeof surfaces.isWorldBlocked === "function") return !surfaces.isWorldBlocked();
		return true;
	}
	resolveGamepadPlugin() {
		return this.scene?.game?.kernel?.getPlugin?.("stage.gamepad") ?? null;
	}
	resolveActiveDevice() {
		return this.scene?.game?.kernel?.activeInputDevice ?? "keyboard-mouse";
	}
	collectCandidates() {
		const scAny = this.scene;
		const rootList = scAny?.children?.list;
		const cam = scAny?.cameras?.main;
		const { dpr } = this.resolveViewportMetrics();
		const invDpr = dpr > 0 ? 1 / dpr : 1;
		const candidates = [];
		let order = 0;
		if (rootList && rootList.length > 0) {
			const visit = (obj, parentX, parentY, parentSx, parentSy, effectiveDepth, inheritedSurface) => {
				if (!obj || !obj.active || !obj.visible || obj === scAny._cursorLayer?.container || obj === scAny._tooltipLayer?.container) return;
				const rec = this.records.get(obj);
				const ownScaleMul = rec ? rec.appliedScaleMul : 1;
				const rawScaleX = (obj.scaleX ?? 1) / (ownScaleMul || 1);
				const rawScaleY = (obj.scaleY ?? 1) / (ownScaleMul || 1);
				const rawObjX = (obj.x ?? 0) - (rec ? rec.appliedDx : 0);
				const rawObjY = (obj.y ?? 0) - (rec ? rec.appliedDy : 0);
				const sx = parentSx * rawScaleX;
				const sy = parentSy * rawScaleY;
				const lx = parentX + rawObjX * parentSx;
				const ly = parentY + rawObjY * parentSy;
				const surf = obj.surface ?? inheritedSurface;
				const spec = obj.button ?? null;
				if (spec) {
					const localBox = resolveNodeLocalBox(obj, spec.target);
					if (localBox && localBox.width > 0 && localBox.height > 0) {
						const sfx = obj.scrollFactorX ?? 1;
						const sfy = obj.scrollFactorY ?? 1;
						const isWorld = sfx !== 0 || sfy !== 0;
						const leftWorld = lx + localBox.x * sx;
						const topWorld = ly + localBox.y * sy;
						const widthWorld = localBox.width * Math.abs(sx);
						const heightWorld = localBox.height * Math.abs(sy);
						let bx = leftWorld;
						let by = topWorld;
						let bw = widthWorld;
						let bh = heightWorld;
						if (cam && typeof cam.matrixForScrollFactor === "function") {
							const m = cam.matrixForScrollFactor(sfx, sfy, this._tmpCamMat);
							bx = (leftWorld * m.a + m.tx) * invDpr;
							by = (topWorld * m.d + m.ty) * invDpr;
							bw = widthWorld * Math.abs(m.a) * invDpr;
							bh = heightWorld * Math.abs(m.d) * invDpr;
						}
						const disabled = typeof spec.disabled === "function" ? Boolean(spec.disabled()) : Boolean(spec.disabled);
						if (this.isSurfaceAllowed(surf, isWorld)) candidates.push({
							kind: "node",
							node: obj,
							virtual: null,
							spec,
							id: obj.trackId ?? null,
							trackId: obj.trackId ?? null,
							disabled,
							focusRing: spec.focusRing !== false,
							cursor: disabled ? spec.disabledCursor === void 0 ? "not-allowed" : spec.disabledCursor : spec.cursor === void 0 ? obj.cursor ?? "pointer" : spec.cursor,
							bounds: {
								x: bx,
								y: by,
								width: bw,
								height: bh
							},
							depth: effectiveDepth,
							order: ++order
						});
						else this.syncSingleNodeState(obj, spec, disabled ? "disabled" : "normal");
					}
				}
				if (obj.type === "Container" && Array.isArray(obj.list)) {
					const kids = obj.list;
					for (let i = 0; i < kids.length; i++) visit(kids[i], lx, ly, sx, sy, effectiveDepth, surf);
				}
			};
			for (let i = 0; i < rootList.length; i++) {
				const top = rootList[i];
				visit(top, 0, 0, 1, 1, top?.depth ?? 0, top?.surface ?? null);
			}
		}
		for (const vt of this.virtualTargets.values()) {
			if (vt.enabled && !vt.enabled()) continue;
			const b = vt.bounds();
			if (!b || b.width <= 0 || b.height <= 0) continue;
			const disabled = vt.disabled ? Boolean(vt.disabled()) : false;
			if (!this.isSurfaceAllowed(vt.surface ?? null, false)) {
				this.syncVirtualTargetState(vt, disabled ? "disabled" : "normal");
				continue;
			}
			candidates.push({
				kind: "virtual",
				node: null,
				virtual: vt,
				spec: null,
				id: vt.id,
				trackId: vt.trackId ?? vt.id,
				disabled,
				focusRing: vt.focusRing !== false,
				cursor: disabled ? vt.disabledCursor === void 0 ? "not-allowed" : vt.disabledCursor : vt.cursor === void 0 ? "pointer" : vt.cursor,
				bounds: b,
				depth: vt.depth ?? 1e6,
				order: ++order
			});
		}
		return candidates;
	}
	hitTestTopCandidate(candidates, px, py) {
		let best = null;
		for (let i = 0; i < candidates.length; i++) {
			const c = candidates[i];
			const b = c.bounds;
			if (px >= b.x && px <= b.x + b.width && py >= b.y && py <= b.y + b.height) {
				if (!best || c.depth > best.depth || c.depth === best.depth && c.order >= best.order) best = c;
			}
		}
		return best;
	}
	candidateKey(c) {
		return c.kind === "node" ? c.node : c.virtual.id;
	}
	resolveTriggerMode(c) {
		if (c.kind === "node") return c.spec?.triggerOn ?? this.triggerOn;
		return c.virtual?.triggerOn ?? this.triggerOn;
	}
	invokePrimaryClick(c, x, y, button, source, shiftKey) {
		const fn = c.kind === "node" ? c.spec?.onClick : c.virtual?.onClick;
		if (typeof fn !== "function") return false;
		fn({
			x,
			y,
			button,
			shiftKey,
			source,
			bounds: c.bounds,
			target: c.node,
			id: c.trackId
		});
		return true;
	}
	invokeRightClick(c, x, y, button, source, shiftKey) {
		const fn = c.kind === "node" ? c.spec?.onRightClick : c.virtual?.onRightClick;
		if (typeof fn !== "function") return false;
		fn({
			x,
			y,
			button,
			shiftKey,
			source,
			bounds: c.bounds,
			target: c.node,
			id: c.trackId
		});
		return true;
	}
	handlePointerDown(x, y, button, source, shiftKey) {
		this.pointerX = x;
		this.pointerY = y;
		this.pointerSource = source;
		this.pointerButton = button;
		this.pointerShift = shiftKey;
		this.pointerInside = true;
		if (button === 0) this.pointerDown = true;
		const kernel = this.scene?.game?.kernel;
		if (source === "touch" && typeof kernel?.notifyInputDevice === "function") kernel.notifyInputDevice("touch");
		else if (source === "mouse" && typeof kernel?.notifyInputDevice === "function" && kernel.activeInputDevice === "touch") kernel.notifyInputDevice("keyboard-mouse");
		this.pointerInside = true;
		const candidates = this.collectCandidates();
		const hit = this.hitTestTopCandidate(candidates, x, y);
		if (button === 2) {
			if (hit && !hit.disabled) {
				const key = this.candidateKey(hit);
				if (this.resolveTriggerMode(hit) === "down") {
					this.syncWithCandidates(candidates);
					const fired = this.invokeRightClick(hit, x, y, button, source, shiftKey);
					if (!this._disposed) this.sync();
					return fired;
				}
				this.rightPressCandidateId = key;
				this.syncWithCandidates(candidates);
				return true;
			}
			this.syncWithCandidates(candidates);
			return false;
		}
		if (button !== 0) {
			this.syncWithCandidates(candidates);
			return false;
		}
		this.pointerDown = true;
		if (hit && !hit.disabled) {
			this.pressCandidateId = this.candidateKey(hit);
			this.syncWithCandidates(candidates);
			if (this.resolveTriggerMode(hit) === "down") {
				this.invokePrimaryClick(hit, x, y, button, source, shiftKey);
				if (!this._disposed) this.sync();
			}
			return true;
		}
		this.pressCandidateId = null;
		this.syncWithCandidates(candidates);
		return false;
	}
	handlePointerUp(x, y, button, source, shiftKey, outside) {
		this.pointerX = x;
		this.pointerY = y;
		this.pointerSource = source;
		this.pointerShift = shiftKey;
		const prevPrimaryKey = this.pressCandidateId;
		const prevRightKey = this.rightPressCandidateId;
		if (button === 2) this.rightPressCandidateId = null;
		else {
			this.pointerDown = false;
			this.pressCandidateId = null;
		}
		if (source === "touch" || outside) this.pointerInside = false;
		const candidates = this.collectCandidates();
		const hit = outside ? null : this.hitTestTopCandidate(candidates, x, y);
		this.syncWithCandidates(candidates);
		let fired = false;
		if (button === 2 && prevRightKey !== null && hit && !hit.disabled && this.candidateKey(hit) === prevRightKey) {
			if (this.resolveTriggerMode(hit) !== "down") fired = this.invokeRightClick(hit, x, y, button, source, shiftKey);
		} else if (button === 0 && prevPrimaryKey !== null && hit && !hit.disabled && this.candidateKey(hit) === prevPrimaryKey) {
			if (this.resolveTriggerMode(hit) !== "down") fired = this.invokePrimaryClick(hit, x, y, button, source, shiftKey);
		}
		if (fired && !this._disposed) this.sync();
		return fired;
	}
	step(_deltaMs) {
		if (this._disposed) return;
		this.sync();
	}
	/** Synchronize all interactive controls, visual state deltas, `CursorLayer` hover ring metadata, and `SceneDigest` states. */
	sync() {
		if (this._disposed) return;
		if (!this.enabled) {
			for (const node of Array.from(this.activeNodes)) if (node.active && node.button) this.syncSingleNodeState(node, node.button, "normal");
			this._hoveredTrackId = null;
			this._pressedTrackId = null;
			this._hoveredBounds = null;
			this._hoveredFocusRing = false;
			this._hoveredCursor = null;
			return;
		}
		const activeDev = this.resolveActiveDevice();
		const pad = this.resolveGamepadPlugin();
		if (activeDev === "gamepad" && pad && pad.cursor.visible) {
			this.pointerX = pad.cursor.x;
			this.pointerY = pad.cursor.y;
			this.pointerInside = true;
			this.pointerSource = "gamepad";
		} else if (activeDev === "touch" && !this.pointerDown) this.pointerInside = false;
		const candidates = this.collectCandidates();
		this.syncWithCandidates(candidates);
	}
	syncWithCandidates(candidates) {
		const activeDev = this.resolveActiveDevice();
		const pad = this.resolveGamepadPlugin();
		const padSouthHeld = this.gamepadSouthVisualPress && activeDev === "gamepad" && Boolean(pad?.cursor.visible && pad.isDown("PAD_A"));
		const padTriggerHeld = activeDev === "gamepad" && Boolean(pad?.cursor.visible && pad.cursor.isDown);
		const hit = this.pointerInside ? this.hitTestTopCandidate(candidates, this.pointerX, this.pointerY) : null;
		let hoveredTrackId = null;
		let pressedTrackId = null;
		let hoveredBounds = null;
		let hoveredFocusRing = false;
		let hoveredCursor = null;
		const seenNodes = /* @__PURE__ */ new Set();
		for (let i = 0; i < candidates.length; i++) {
			const c = candidates[i];
			const key = this.candidateKey(c);
			const isHit = hit === c;
			let nextState = "normal";
			if (c.disabled) {
				nextState = "disabled";
				if (isHit && activeDev !== "touch") hoveredCursor = c.cursor;
			} else if (this.pointerDown && this.pressCandidateId !== null) {
				if (this.pressCandidateId === key && isHit) {
					nextState = "pressed";
					pressedTrackId = c.trackId;
					if (activeDev !== "touch") {
						hoveredTrackId = c.trackId;
						hoveredBounds = c.bounds;
						hoveredFocusRing = c.focusRing;
						hoveredCursor = c.cursor;
					}
				}
			} else if (isHit) {
				if (padSouthHeld || padTriggerHeld) {
					nextState = "pressed";
					pressedTrackId = c.trackId;
				} else if (activeDev !== "touch" && this.pointerSource !== "touch") nextState = "hover";
				if (activeDev !== "touch" && this.pointerSource !== "touch") {
					hoveredTrackId = c.trackId;
					hoveredBounds = c.bounds;
					hoveredFocusRing = c.focusRing;
					hoveredCursor = c.cursor;
				}
			}
			if (c.kind === "node" && c.node) {
				seenNodes.add(c.node);
				this.activeNodes.add(c.node);
				this.syncSingleNodeState(c.node, c.spec, nextState);
			} else if (c.kind === "virtual" && c.virtual) this.syncVirtualTargetState(c.virtual, nextState);
		}
		for (const node of Array.from(this.activeNodes)) if (!node.active || !node.button) {
			const rec = this.records.get(node);
			if (rec && node.active) this.applyVisualState(node, null, rec, "normal", true);
			node.interactionState = null;
			this.activeNodes.delete(node);
		} else if (!seenNodes.has(node)) {
			const spec = node.button;
			const disabled = typeof spec.disabled === "function" ? Boolean(spec.disabled()) : Boolean(spec.disabled);
			this.syncSingleNodeState(node, spec, disabled ? "disabled" : "normal");
		}
		this._hoveredTrackId = hoveredTrackId;
		this._pressedTrackId = pressedTrackId;
		this._hoveredBounds = hoveredBounds;
		this._hoveredFocusRing = hoveredFocusRing;
		this._hoveredCursor = hoveredCursor;
		const curLayer = this.scene?._cursorLayer;
		if (curLayer && typeof curLayer.sync === "function" && !curLayer._inInteractionSync) {
			curLayer._inInteractionSync = true;
			try {
				curLayer.sync();
			} finally {
				curLayer._inInteractionSync = false;
			}
		}
	}
	syncVirtualTargetState(vt, nextState) {
		const prev = this.virtualStates.get(vt.id) ?? "normal";
		if (prev !== nextState) {
			this.virtualStates.set(vt.id, nextState);
			vt.onStateChange?.(nextState, prev);
		}
	}
	syncSingleNodeState(node, spec, nextState) {
		let rec = this.records.get(node);
		if (!rec) {
			rec = {
				state: "normal",
				appliedDx: 0,
				appliedDy: 0,
				appliedScaleMul: 1,
				appliedAlphaMul: 1,
				baseBg: null,
				baseTextColors: /* @__PURE__ */ new Map(),
				companionDeltas: /* @__PURE__ */ new Map()
			};
			this.records.set(node, rec);
		}
		const prevState = rec.state;
		const firstBind = node.interactionState === null;
		if (prevState === nextState && !firstBind) return;
		const bg = resolveButtonVisualTarget(node, spec.target);
		if (!rec.baseBg || rec.baseBg.target !== bg || prevState === "normal") {
			rec.baseBg = captureBackgroundSnapshot(bg);
			rec.baseTextColors.clear();
			const texts = collectTextTargets(node, spec.companions);
			for (let i = 0; i < texts.length; i++) {
				const tx = texts[i];
				if (typeof tx?.style?.color === "string") rec.baseTextColors.set(tx, tx.style.color);
			}
		}
		this.applyVisualState(node, spec, rec, nextState, false);
		rec.state = nextState;
		node.interactionState = nextState;
		if (prevState !== nextState) spec.onStateChange?.(nextState, prevState, node);
	}
	resolveEffectiveStyle(spec, baseBg, state) {
		const bFill = baseBg?.fillColor ?? 0xffffff;
		const bFillA = baseBg?.fillAlpha ?? 1;
		const bBorder = baseBg?.borderColor ?? 0;
		const bBorderA = baseBg?.borderAlpha ?? 1;
		const bBorderW = baseBg?.borderWidth ?? 0;
		const bGlintC = baseBg?.topGlintColor ?? 0xffffff;
		const bGlintA = baseBg?.topGlintAlpha ?? 0;
		const bGlintH = baseBg?.topGlintHeight ?? 0;
		const bTint = baseBg?.tint ?? 0xffffff;
		if (!spec || state === "normal") return {
			fillColor: bFill,
			fillAlpha: bFillA,
			borderColor: bBorder,
			borderAlpha: bBorderA,
			borderWidth: bBorderW,
			topGlintColor: bGlintC,
			topGlintAlpha: bGlintA,
			topGlintHeight: bGlintH,
			tint: bTint,
			alpha: 1,
			scale: 1,
			offsetX: 0,
			offsetY: 0,
			textColor: null
		};
		const auto = spec.autoStyle !== false;
		const ov = state === "hover" ? spec.hover : state === "pressed" ? spec.pressed : spec.disabledStyle;
		if (state === "hover") return {
			fillColor: ov?.fillColor ?? (auto ? mixRgbColor(bFill, 0xffffff, .16) : bFill),
			fillAlpha: ov?.fillAlpha ?? bFillA,
			borderColor: ov?.borderColor ?? bBorder,
			borderAlpha: ov?.borderAlpha ?? bBorderA,
			borderWidth: ov?.borderWidth ?? bBorderW,
			topGlintColor: ov?.topGlintColor ?? bGlintC,
			topGlintAlpha: ov?.topGlintAlpha ?? (auto && bGlintH > 0 ? Math.min(1, bGlintA + .18) : bGlintA),
			topGlintHeight: ov?.topGlintHeight ?? bGlintH,
			tint: ov?.tint ?? (auto && !baseBg?.hasFill ? mixRgbColor(bTint, 0xffffff, .14) : bTint),
			alpha: ov?.alpha ?? 1,
			scale: ov?.scale ?? 1,
			offsetX: ov?.offsetX ?? 0,
			offsetY: ov?.offsetY ?? 0,
			textColor: ov?.textColor ?? null
		};
		if (state === "pressed") return {
			fillColor: ov?.fillColor ?? (auto ? mixRgbColor(bFill, 0, .14) : bFill),
			fillAlpha: ov?.fillAlpha ?? bFillA,
			borderColor: ov?.borderColor ?? bBorder,
			borderAlpha: ov?.borderAlpha ?? bBorderA,
			borderWidth: ov?.borderWidth ?? bBorderW,
			topGlintColor: ov?.topGlintColor ?? bGlintC,
			topGlintAlpha: ov?.topGlintAlpha ?? (auto ? bGlintA * .4 : bGlintA),
			topGlintHeight: ov?.topGlintHeight ?? bGlintH,
			tint: ov?.tint ?? (auto && !baseBg?.hasFill ? mixRgbColor(bTint, 0, .15) : bTint),
			alpha: ov?.alpha ?? 1,
			scale: ov?.scale ?? 1,
			offsetX: ov?.offsetX ?? 0,
			offsetY: ov?.offsetY ?? (auto ? 1.5 : 0),
			textColor: ov?.textColor ?? null
		};
		return {
			fillColor: ov?.fillColor ?? bFill,
			fillAlpha: ov?.fillAlpha ?? bFillA,
			borderColor: ov?.borderColor ?? bBorder,
			borderAlpha: ov?.borderAlpha ?? bBorderA,
			borderWidth: ov?.borderWidth ?? bBorderW,
			topGlintColor: ov?.topGlintColor ?? bGlintC,
			topGlintAlpha: ov?.topGlintAlpha ?? (auto ? bGlintA * .35 : bGlintA),
			topGlintHeight: ov?.topGlintHeight ?? bGlintH,
			tint: ov?.tint ?? bTint,
			alpha: ov?.alpha ?? (auto ? .58 : 1),
			scale: ov?.scale ?? 1,
			offsetX: ov?.offsetX ?? 0,
			offsetY: ov?.offsetY ?? 0,
			textColor: ov?.textColor ?? null
		};
	}
	applyVisualState(node, spec, rec, nextState, forceRestore) {
		const baseBg = rec.baseBg;
		const style = this.resolveEffectiveStyle(forceRestore ? null : spec, baseBg, nextState);
		if (baseBg && baseBg.target && baseBg.target.active !== false) {
			const bg = baseBg.target;
			if (baseBg.hasFill) {
				bg.fillColor = style.fillColor;
				bg.fillAlpha = style.fillAlpha;
			}
			if (baseBg.hasBorder) {
				bg.borderColor = style.borderColor;
				bg.borderAlpha = style.borderAlpha;
				bg.borderWidth = style.borderWidth;
			}
			if (baseBg.hasTopGlint) {
				bg.topGlintColor = style.topGlintColor;
				bg.topGlintAlpha = style.topGlintAlpha;
				bg.topGlintHeight = style.topGlintHeight;
			}
			if (baseBg.hasTint && typeof bg.setTint === "function" && !baseBg.hasFill) bg.setTint(style.tint);
		}
		const nextDx = style.offsetX;
		const nextDy = style.offsetY;
		if (nextDx !== rec.appliedDx) {
			node.x = (node.x ?? 0) + (nextDx - rec.appliedDx);
			rec.appliedDx = nextDx;
		}
		if (nextDy !== rec.appliedDy) {
			node.y = (node.y ?? 0) + (nextDy - rec.appliedDy);
			rec.appliedDy = nextDy;
		}
		const nextScale = style.scale > 0 ? style.scale : 1;
		if (nextScale !== rec.appliedScaleMul) {
			const ratio = nextScale / (rec.appliedScaleMul || 1);
			node.scaleX = (node.scaleX ?? 1) * ratio;
			node.scaleY = (node.scaleY ?? 1) * ratio;
			rec.appliedScaleMul = nextScale;
		}
		const nextAlpha = style.alpha >= 0 ? style.alpha : 1;
		if (nextAlpha !== rec.appliedAlphaMul) {
			const ratio = rec.appliedAlphaMul > 0 ? nextAlpha / rec.appliedAlphaMul : nextAlpha;
			node.alpha = (node.alpha ?? 1) * ratio;
			rec.appliedAlphaMul = nextAlpha;
		}
		const companions = spec?.companions;
		if (companions && companions.length > 0) for (let i = 0; i < companions.length; i++) {
			const comp = companions[i];
			if (!comp || comp.active === false) continue;
			let cd = rec.companionDeltas.get(comp);
			if (!cd) {
				cd = {
					dx: 0,
					dy: 0,
					alphaMul: 1
				};
				rec.companionDeltas.set(comp, cd);
			}
			if (nextDx !== cd.dx) {
				comp.x = (comp.x ?? 0) + (nextDx - cd.dx);
				cd.dx = nextDx;
			}
			if (nextDy !== cd.dy) {
				comp.y = (comp.y ?? 0) + (nextDy - cd.dy);
				cd.dy = nextDy;
			}
			if (nextAlpha !== cd.alphaMul) {
				const ratio = cd.alphaMul > 0 ? nextAlpha / cd.alphaMul : nextAlpha;
				comp.alpha = (comp.alpha ?? 1) * ratio;
				cd.alphaMul = nextAlpha;
			}
		}
		else if (rec.companionDeltas.size > 0) {
			for (const [comp, cd] of rec.companionDeltas) if (comp && comp.active !== false) {
				comp.x = (comp.x ?? 0) - cd.dx;
				comp.y = (comp.y ?? 0) - cd.dy;
				if (cd.alphaMul > 0) comp.alpha = (comp.alpha ?? 1) / cd.alphaMul;
			}
			rec.companionDeltas.clear();
		}
		if (rec.baseTextColors.size > 0) {
			for (const [tx, baseColor] of rec.baseTextColors) if (tx && tx.active !== false && typeof tx.setColor === "function") tx.setColor(style.textColor ?? baseColor);
		}
	}
	destroy() {
		if (this._disposed) return;
		this._disposed = true;
		for (let i = 0; i < this.teardowns.length; i++) try {
			this.teardowns[i]();
		} catch {}
		this.teardowns.length = 0;
		this.virtualTargets.clear();
		this.virtualStates.clear();
		this.activeNodes.clear();
		if (this.scene._interactionLayer === this) this.scene._interactionLayer = null;
	}
};
/**
* Mount (or return & reconfigure) the viewport-singleton `InteractionLayer` on a Stage `Scene`.
*/
function mountInteractionLayer(scene, options) {
	const existing = scene._interactionLayer;
	if (existing) {
		if (options) existing.configure(options);
		return existing;
	}
	return new InteractionLayer(scene, options);
}
export { InteractionLayer, mixRgbColor, mountInteractionLayer, resolveButtonVisualTarget, resolveNodeLocalBox };
