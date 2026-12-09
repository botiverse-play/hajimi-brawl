// src/cursor.ts
/** Deterministic zero-DOM cursor host for Node/Bun headless rendering and unit tests. */
function createHeadlessCursorHostBackend() {
	let sysVisible = true;
	let editable = false;
	const listeners = [];
	return {
		id: "headless-cursor-host",
		get systemCursorVisible() {
			return sysVisible;
		},
		get editableFocused() {
			return editable;
		},
		setSystemCursorVisible(visible) {
			sysVisible = Boolean(visible);
		},
		isEditableFocused() {
			return editable;
		},
		setEditableFocused(focused) {
			if (editable === focused) return;
			editable = focused;
			for (let i = 0; i < listeners.length; i++) listeners[i]();
		},
		onStateChange(listener) {
			listeners.push(listener);
			return () => {
				const idx = listeners.indexOf(listener);
				if (idx >= 0) listeners.splice(idx, 1);
			};
		},
		dispose() {
			sysVisible = true;
			listeners.length = 0;
		}
	};
}
function isEditableElement(el) {
	if (!el || typeof el !== "object") return false;
	if (typeof el.hasAttribute === "function" && el.hasAttribute("data-stage-custom-cursor")) return false;
	const tag = typeof el.tagName === "string" ? el.tagName.toUpperCase() : "";
	if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
	return Boolean(el.isContentEditable);
}
/** Browser Canvas cursor host managing `canvas.style.cursor = 'none'` and automatic restore on editable focus / blur. */
function createBrowserCursorHostBackend(canvas, win) {
	if (!canvas || !canvas.style) return createHeadlessCursorHostBackend();
	const doc = canvas.ownerDocument ?? (typeof document !== "undefined" ? document : null);
	const hostWin = win ?? doc?.defaultView ?? (typeof window !== "undefined" ? window : null);
	const savedCursor = canvas.style.cursor ?? "";
	let systemVisible = true;
	const listeners = [];
	const cleanups = [];
	const notify = () => {
		for (let i = 0; i < listeners.length; i++) listeners[i]();
	};
	if (doc && typeof doc.addEventListener === "function") {
		doc.addEventListener("focusin", notify, true);
		doc.addEventListener("focusout", notify, true);
		cleanups.push(() => {
			doc.removeEventListener("focusin", notify, true);
			doc.removeEventListener("focusout", notify, true);
		});
	}
	if (hostWin && typeof hostWin.addEventListener === "function") {
		hostWin.addEventListener("blur", notify);
		cleanups.push(() => {
			hostWin.removeEventListener("blur", notify);
		});
	}
	return {
		id: "browser-canvas-cursor-host",
		setSystemCursorVisible(visible) {
			if (!canvas.style) return;
			if (visible) {
				if (!systemVisible) {
					systemVisible = true;
					canvas.style.cursor = savedCursor;
				}
			} else if (systemVisible) {
				systemVisible = false;
				canvas.style.cursor = "none";
			}
		},
		isEditableFocused() {
			return isEditableElement(doc?.activeElement);
		},
		onStateChange(listener) {
			listeners.push(listener);
			return () => {
				const idx = listeners.indexOf(listener);
				if (idx >= 0) listeners.splice(idx, 1);
			};
		},
		dispose() {
			for (let i = 0; i < cleanups.length; i++) try {
				cleanups[i]();
			} catch {}
			cleanups.length = 0;
			listeners.length = 0;
			if (canvas.style) canvas.style.cursor = savedCursor;
			systemVisible = true;
		}
	};
}
const DEFAULT_ARROW_VERTS = [
	[0, 0],
	[0, 17],
	[4.2, 13.2],
	[7.4, 20],
	[10.4, 18.6],
	[7.4, 12],
	[13, 12]
];
const POINTER_HAND_VERTS = [
	[0, 0],
	[0, 14.5],
	[4.4, 11.4],
	[8.6, 17.5],
	[11.6, 15.6],
	[7.6, 9.6],
	[13.4, 9.2]
];
/**
* Unified top-level custom cursor, gamepad virtual pointer, and UI focus ring layer for a Stage `Scene`.
*/
var CursorLayer = class {
	scene;
	container;
	gfx;
	host;
	enabled;
	scale;
	fillColor;
	outlineColor;
	accentColor;
	focusRingColor;
	focusRingRadius;
	showHoverRing;
	autoHoverScene;
	clickRipples;
	surfaces;
	baseShape;
	overrideShape = null;
	hoveredShape = null;
	hoveredButtonRect = null;
	explicitGamepad;
	explicitFocusBounds = null;
	skins = /* @__PURE__ */ new Map();
	skinSprite = null;
	mouseX = 0;
	mouseY = 0;
	mouseInside = false;
	mouseDown = false;
	renderX = 0;
	renderY = 0;
	renderDown = false;
	resolvedShape = "default";
	_isVisible = false;
	_disposed = false;
	ripples = [];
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
		this.baseShape = options.shape ?? "default";
		this.scale = Math.max(.25, options.scale ?? 1.45);
		this.fillColor = options.fillColor ?? 0xffffff;
		this.outlineColor = options.outlineColor ?? 1976635;
		this.accentColor = options.accentColor ?? 3718648;
		this.focusRingColor = options.focusRingColor ?? 0xffe066;
		this.focusRingRadius = options.focusRingRadius ?? 12;
		this.showHoverRing = options.showHoverRing ?? true;
		this.autoHoverScene = options.autoHoverScene ?? true;
		this.clickRipples = options.clickRipples ?? false;
		this.surfaces = options.surfaces;
		this.explicitGamepad = options.gamepad ?? null;
		if (options.skins) for (const [k, v] of Object.entries(options.skins)) this.skins.set(k, v);
		const scAny = scene;
		this.host = options.host ?? createBrowserCursorHostBackend(scAny?.game?.canvas ?? scAny?.input?.manager?.canvas, scAny?.game?.win);
		this.container = scene.add.container(0, 0);
		this.container.setScrollFactor(0, 0);
		this.container.setDepth(options.depth ?? 18e5);
		this.container.role = "presentation";
		this.container.trackId = options.trackId ?? "ui:cursor";
		this.container.visible = false;
		this.gfx = scene.make.graphics({
			x: 0,
			y: 0
		});
		this.container.add(this.gfx);
		scAny._cursorLayer = this;
		if (typeof this.host.onStateChange === "function") this.teardowns.push(this.host.onStateChange(() => this.sync()));
		const kernel = scAny?.game?.kernel;
		if (kernel && typeof kernel.onInputDeviceChange === "function") this.teardowns.push(kernel.onInputDeviceChange(() => this.sync()));
		const inp = scAny?.input;
		if (inp && typeof inp.on === "function") {
			const isGamepadPtr = (p) => p?.event?.pointerType === "gamepad" || p?.event?.source === "gamepad";
			const isTouchPtr = (p) => Boolean(p?.wasTouch || p?.event?.pointerType === "touch" || p?.event?.source === "touch");
			const onMove = (p) => {
				if (isTouchPtr(p)) return;
				if (isGamepadPtr(p)) {
					this.sync();
					return;
				}
				const { dpr } = this.resolveViewportMetrics();
				this.mouseX = (p?.x ?? 0) / dpr;
				this.mouseY = (p?.y ?? 0) / dpr;
				this.mouseInside = true;
				this.mouseDown = Boolean(p?.isDown);
				this.sync();
			};
			const onDown = (p) => {
				if (isTouchPtr(p)) {
					this.sync();
					return;
				}
				const { dpr } = this.resolveViewportMetrics();
				const lx = (p?.x ?? 0) / dpr;
				const ly = (p?.y ?? 0) / dpr;
				if (!isGamepadPtr(p)) {
					this.mouseX = lx;
					this.mouseY = ly;
					this.mouseInside = true;
					this.mouseDown = true;
				}
				if (this.clickRipples && this.enabled) this.ripples.push({
					x: lx,
					y: ly,
					ageMs: 0
				});
				this.sync();
			};
			const onUp = (p) => {
				if (!isGamepadPtr(p) && !isTouchPtr(p)) this.mouseDown = false;
				this.sync();
			};
			const onOut = () => {
				this.mouseInside = false;
				this.mouseDown = false;
				this.sync();
			};
			inp.on("pointermove", onMove);
			inp.on("pointerdown", onDown);
			inp.on("pointerup", onUp);
			inp.on("pointerupoutside", onUp);
			inp.on("gameout", onOut);
			this.teardowns.push(() => {
				inp.off?.("pointermove", onMove);
				inp.off?.("pointerdown", onDown);
				inp.off?.("pointerup", onUp);
				inp.off?.("pointerupoutside", onUp);
				inp.off?.("gameout", onOut);
			});
		}
		this.sync();
	}
	/** True when the custom in-game cursor or gamepad virtual pointer is currently visible on screen. */
	get isVisible() {
		return this._isVisible;
	}
	/** Currently rendered semantic cursor shape (`'default'`, `'pointer'`, `'crosshair'`, etc.). */
	get currentShape() {
		return this.resolvedShape;
	}
	/** Logical viewport bounds of the currently hovered or focused UI button ring, or `null` when none is highlighted. */
	get hoveredBounds() {
		return this.hoveredButtonRect;
	}
	/** Current logical viewport coordinates `{ x, y, isDown }` of the active pointer. */
	get position() {
		return {
			x: this.renderX,
			y: this.renderY,
			isDown: this.renderDown
		};
	}
	configure(options) {
		if (options.enabled !== void 0) this.enabled = options.enabled;
		if (options.shape !== void 0) this.baseShape = options.shape;
		if (options.scale !== void 0) this.scale = Math.max(.25, options.scale);
		if (options.fillColor !== void 0) this.fillColor = options.fillColor;
		if (options.outlineColor !== void 0) this.outlineColor = options.outlineColor;
		if (options.accentColor !== void 0) this.accentColor = options.accentColor;
		if (options.focusRingColor !== void 0) this.focusRingColor = options.focusRingColor;
		if (options.focusRingRadius !== void 0) this.focusRingRadius = options.focusRingRadius;
		if (options.showHoverRing !== void 0) this.showHoverRing = options.showHoverRing;
		if (options.autoHoverScene !== void 0) this.autoHoverScene = options.autoHoverScene;
		if (options.clickRipples !== void 0) this.clickRipples = options.clickRipples;
		if (options.surfaces !== void 0) this.surfaces = options.surfaces;
		if (options.gamepad !== void 0) this.explicitGamepad = options.gamepad;
		if (options.depth !== void 0) this.container.setDepth(options.depth);
		if (options.trackId !== void 0) this.container.trackId = options.trackId;
		if (options.skins) for (const [k, v] of Object.entries(options.skins)) this.skins.set(k, v);
		this.sync();
		return this;
	}
	/** Set the base cursor shape used when no override or hover node applies (`'default'`, `'crosshair'`, etc.). */
	setShape(shape) {
		this.baseShape = shape;
		this.sync();
		return this;
	}
	/** Force a high-priority cursor shape override (e.g. `'grabbing'` during drag, or `null` to release). */
	setOverride(shape) {
		this.overrideShape = shape;
		this.sync();
		return this;
	}
	/** Register or update a custom texture/atlas skin with exact hotspot offset for a named cursor shape. */
	defineSkin(shape, skin) {
		this.skins.set(shape, skin);
		this.sync();
		return this;
	}
	removeSkin(shape) {
		const removed = this.skins.delete(shape);
		if (removed) this.sync();
		return removed;
	}
	/** Programmatically update mouse logical coordinates (useful in headless rendering & tests). */
	setMousePosition(x, y, isDown = this.mouseDown) {
		this.mouseX = x;
		this.mouseY = y;
		this.mouseInside = true;
		this.mouseDown = isDown;
		this.sync();
		return this;
	}
	/** Explicitly highlight a focused UI button rectangle (or pass `null` to fall back to `GamepadPlugin.cursor.focusedBounds`). */
	setFocusBounds(bounds) {
		this.explicitFocusBounds = bounds;
		this.sync();
		return this;
	}
	resolveViewportMetrics() {
		const sc = this.scene;
		const cam = sc?.cameras?.main;
		const scale = sc?.scale;
		let dpr = 1;
		if (typeof cam?.dpr === "number" && Number.isFinite(cam.dpr) && cam.dpr > 0) dpr = cam.dpr;
		else if (typeof scale?.logicalWidth === "number" && scale.logicalWidth > 0 && typeof scale?.width === "number" && scale.width > 0) dpr = scale.width / scale.logicalWidth;
		else if (typeof sc?.dpr === "number" && Number.isFinite(sc.dpr) && sc.dpr > 0) dpr = sc.dpr;
		const width = typeof scale?.logicalWidth === "number" && scale.logicalWidth > 0 ? scale.logicalWidth : typeof scale?.width === "number" && scale.width > 0 ? Math.round(scale.width / dpr) : typeof cam?.width === "number" && cam.width > 0 ? Math.round(cam.width / dpr) : 1280;
		const height = typeof scale?.logicalHeight === "number" && scale.logicalHeight > 0 ? scale.logicalHeight : typeof scale?.height === "number" && scale.height > 0 ? Math.round(scale.height / dpr) : typeof cam?.height === "number" && cam.height > 0 ? Math.round(cam.height / dpr) : 720;
		return {
			dpr,
			width: Math.max(1, width),
			height: Math.max(1, height)
		};
	}
	resolveGamepadPlugin() {
		if (this.explicitGamepad) return this.explicitGamepad;
		return this.scene?.game?.kernel?.getPlugin?.("stage.gamepad") ?? null;
	}
	resolveActiveDevice() {
		return this.scene?.game?.kernel?.activeInputDevice ?? "keyboard-mouse";
	}
	resolveSurfaces() {
		if (this.surfaces !== void 0) return this.surfaces;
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
	resolveLocalHitBox(obj) {
		const w = obj.width ?? 0;
		const h = obj.height ?? 0;
		if (w > 0 && h > 0) {
			const ox = obj.originX ?? .5;
			const oy = obj.originY ?? .5;
			return {
				x: -w * ox,
				y: -h * oy,
				width: w,
				height: h
			};
		}
		if (obj.type === "Container" && Array.isArray(obj.list)) for (let i = 0; i < obj.list.length; i++) {
			const ch = obj.list[i];
			if (!ch || !ch.visible) continue;
			const cw = Math.abs((ch.width ?? 0) * (ch.scaleX ?? 1));
			const chH = Math.abs((ch.height ?? 0) * (ch.scaleY ?? 1));
			if (cw > 0 && chH > 0 && (ch.type === "Panel" || ch.type === "Rectangle" || ch.type === "NineSlice" || ch.type === "Image" || ch.type === "Sprite")) return {
				x: (ch.x ?? 0) - cw * (ch.originX ?? .5),
				y: (ch.y ?? 0) - chH * (ch.originY ?? .5),
				width: cw,
				height: chH
			};
		}
		return null;
	}
	resolveHoveredSceneHit(px, py) {
		if (!this.autoHoverScene) return {
			shape: null,
			buttonRect: null
		};
		const scAny = this.scene;
		const il = scAny?._interactionLayer;
		if (il && il.enabled) {
			const hb = il.hoveredBounds;
			if (hb && px >= hb.x && px <= hb.x + hb.width && py >= hb.y && py <= hb.y + hb.height) return {
				shape: il.hoveredCursor ?? "pointer",
				buttonRect: this.showHoverRing && il.hoveredWantsFocusRing ? hb : null
			};
			if (il.hoveredCursor) return {
				shape: il.hoveredCursor,
				buttonRect: null
			};
		}
		const rootList = scAny?.children?.list;
		if (!rootList || rootList.length === 0) return {
			shape: null,
			buttonRect: null
		};
		const cam = scAny?.cameras?.main;
		const { dpr } = this.resolveViewportMetrics();
		const invDpr = dpr > 0 ? 1 / dpr : 1;
		let bestShape = null;
		let bestRect = null;
		let bestDepth = -1e400;
		let bestOrder = -1;
		let order = 0;
		const visit = (obj, parentX, parentY, parentSx, parentSy, effectiveDepth, inheritedSurface) => {
			if (!obj || !obj.visible || obj === this.container || obj === scAny._tooltipLayer?.container) return;
			const isButtonRole = obj.role === "button" || Boolean(obj.button);
			if (obj.alpha !== void 0 && obj.alpha <= 0 && !obj.cursor && !isButtonRole && obj.type !== "Container") return;
			const sx = parentSx * (obj.scaleX ?? 1);
			const sy = parentSy * (obj.scaleY ?? 1);
			const lx = parentX + (obj.x ?? 0) * parentSx;
			const ly = parentY + (obj.y ?? 0) * parentSy;
			const surf = obj.surface ?? inheritedSurface;
			if (obj.type === "Container" && Array.isArray(obj.list)) {
				const kids = obj.list;
				for (let i = 0; i < kids.length; i++) visit(kids[i], lx, ly, sx, sy, effectiveDepth, surf);
			}
			const isDisabled = obj.interactionState === "disabled" || (typeof obj.button?.disabled === "function" ? Boolean(obj.button.disabled()) : Boolean(obj.button?.disabled));
			const nodeCursor = isDisabled ? obj.button?.disabledCursor === void 0 ? "not-allowed" : obj.button.disabledCursor : obj.cursor ?? (isButtonRole ? "pointer" : null);
			if (!nodeCursor && !isButtonRole) return;
			const localBox = this.resolveLocalHitBox(obj);
			if (!localBox || localBox.width <= 0 || localBox.height <= 0) return;
			const sfx = obj.scrollFactorX ?? 1;
			const sfy = obj.scrollFactorY ?? 1;
			const isWorld = sfx !== 0 || sfy !== 0;
			if (!this.isSurfaceAllowed(surf, isWorld)) return;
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
			const seq = ++order;
			if (px >= bx && px <= bx + bw && py >= by && py <= by + bh) {
				if (effectiveDepth > bestDepth || effectiveDepth === bestDepth && seq >= bestOrder) {
					bestDepth = effectiveDepth;
					bestOrder = seq;
					bestShape = nodeCursor;
					bestRect = this.showHoverRing && isButtonRole && !isDisabled && obj.button?.focusRing !== false ? {
						x: bx,
						y: by,
						width: bw,
						height: bh
					} : null;
				}
			}
		};
		for (let i = 0; i < rootList.length; i++) {
			const top = rootList[i];
			visit(top, 0, 0, 1, 1, top?.depth ?? 0, top?.surface ?? null);
		}
		return {
			shape: bestShape,
			buttonRect: bestRect
		};
	}
	/** Step ripple animations and keep gamepad virtual pointer & hover shapes synchronized each frame. */
	step(deltaMs) {
		if (this._disposed) return;
		if (this.ripples.length > 0 && deltaMs > 0) for (let i = this.ripples.length - 1; i >= 0; i--) {
			this.ripples[i].ageMs += deltaMs;
			if (this.ripples[i].ageMs >= 320) this.ripples.splice(i, 1);
		}
		this.sync();
	}
	/** Synchronize OS cursor hiding and redraw the top-level vector/skin cursor & focus ring. */
	sync() {
		if (this._disposed) return;
		if (!this.enabled) {
			this._isVisible = false;
			this.hoveredButtonRect = null;
			this.container.visible = false;
			this.gfx.clear();
			if (this.skinSprite) this.skinSprite.visible = false;
			this.host.setSystemCursorVisible(true);
			return;
		}
		const activeDevice = this.resolveActiveDevice();
		const editableFocused = this.host.isEditableFocused?.() ?? false;
		const pad = this.resolveGamepadPlugin();
		if (activeDevice === "touch" || editableFocused) {
			this._isVisible = false;
			this.hoveredButtonRect = null;
			this.container.visible = false;
			this.gfx.clear();
			if (this.skinSprite) this.skinSprite.visible = false;
			this.host.setSystemCursorVisible(true);
			return;
		}
		let showPointer = false;
		let focusRect = this.explicitFocusBounds;
		if (activeDevice === "gamepad") {
			if (pad && pad.cursor.visible) {
				this.renderX = pad.cursor.x;
				this.renderY = pad.cursor.y;
				this.renderDown = pad.cursor.isDown;
				if (!focusRect && pad.cursor.focusedBounds) focusRect = pad.cursor.focusedBounds;
				showPointer = true;
			}
			this.host.setSystemCursorVisible(!this.mouseInside);
		} else if (this.mouseInside) {
			this.renderX = this.mouseX;
			this.renderY = this.mouseY;
			this.renderDown = this.mouseDown;
			showPointer = true;
			this.host.setSystemCursorVisible(false);
		} else this.host.setSystemCursorVisible(true);
		if (!showPointer && this.ripples.length === 0 && !focusRect) {
			this._isVisible = false;
			this.hoveredButtonRect = null;
			this.container.visible = false;
			this.gfx.clear();
			if (this.skinSprite) this.skinSprite.visible = false;
			return;
		}
		if (showPointer) {
			const hit = this.resolveHoveredSceneHit(this.renderX, this.renderY);
			this.hoveredShape = hit.shape;
			if (!focusRect && hit.buttonRect) focusRect = hit.buttonRect;
		} else this.hoveredShape = null;
		this.hoveredButtonRect = focusRect;
		const effectiveShape = this.overrideShape ?? this.hoveredShape ?? this.baseShape;
		this.resolvedShape = effectiveShape;
		if (effectiveShape === "hidden") showPointer = false;
		this._isVisible = showPointer;
		this.container.visible = showPointer || this.ripples.length > 0 || focusRect !== null;
		this.drawLayer(showPointer, effectiveShape, focusRect);
	}
	drawLayer(showPointer, shape, focusRect) {
		const g = this.gfx;
		g.clear();
		if (focusRect && focusRect.width > 0 && focusRect.height > 0) {
			g.lineStyle(3.5, this.focusRingColor, 1);
			g.strokeRoundedRect(focusRect.x - 4, focusRect.y - 4, focusRect.width + 8, focusRect.height + 8, this.focusRingRadius);
		}
		for (let i = 0; i < this.ripples.length; i++) {
			const rp = this.ripples[i];
			const t = Math.min(1, rp.ageMs / 320);
			g.lineStyle(2, this.accentColor, (1 - t) * .85);
			g.strokeCircle(rp.x, rp.y, 5 + t * 20);
		}
		if (!showPointer) {
			if (this.skinSprite) this.skinSprite.visible = false;
			return;
		}
		const pressScale = this.renderDown ? .88 : 1;
		const skin = this.skins.get(shape);
		if (skin) {
			if (!this.skinSprite) {
				this.skinSprite = this.scene.make.image(0, 0, skin.texture, skin.frame);
				this.skinSprite.setOrigin(0, 0);
				this.container.add(this.skinSprite);
			} else this.skinSprite.setTexture(skin.texture, skin.frame);
			const sp = this.skinSprite;
			const sk = (skin.scale ?? 1) * pressScale;
			sp.visible = true;
			if (skin.width !== void 0 && skin.height !== void 0) sp.setDisplaySize(skin.width * pressScale, skin.height * pressScale);
			else sp.setScale(sk, sk);
			if (skin.tint !== void 0) sp.setTint(skin.tint);
			sp.x = this.renderX - (skin.hotspotX ?? 0) * sk;
			sp.y = this.renderY - (skin.hotspotY ?? 0) * sk;
			return;
		}
		if (this.skinSprite) this.skinSprite.visible = false;
		const k = this.scale * pressScale;
		const px = this.renderX;
		const py = this.renderY;
		switch (shape) {
			case "crosshair": {
				const gap = 4 * k;
				const arm = 10 * k;
				g.lineStyle(4, this.outlineColor, .85);
				g.lineBetween(px - gap - arm, py, px - gap, py);
				g.lineBetween(px + gap, py, px + gap + arm, py);
				g.lineBetween(px, py - gap - arm, px, py - gap);
				g.lineBetween(px, py + gap, px, py + gap + arm);
				g.lineStyle(2, this.fillColor, 1);
				g.lineBetween(px - gap - arm, py, px - gap, py);
				g.lineBetween(px + gap, py, px + gap + arm, py);
				g.lineBetween(px, py - gap - arm, px, py - gap);
				g.lineBetween(px, py + gap, px, py + gap + arm);
				g.fillStyle(this.accentColor, 1);
				g.fillCircle(px, py, 2 * k);
				break;
			}
			case "grab":
			case "grabbing": {
				const r = (shape === "grabbing" ? 6.5 : 8) * k;
				g.fillStyle(0, .3);
				g.fillCircle(px + 1.5, py + 2.5, r);
				g.fillStyle(this.fillColor, 1);
				g.fillCircle(px, py, r);
				g.lineStyle(2.2, this.outlineColor, 1);
				g.strokeCircle(px, py, r);
				g.fillStyle(this.accentColor, 1);
				g.fillCircle(px, py, 2.4 * k);
				break;
			}
			case "not-allowed": {
				const r = 8.5 * k;
				g.fillStyle(988970, .65);
				g.fillCircle(px, py, r);
				g.lineStyle(2.6, 0xef4444, 1);
				g.strokeCircle(px, py, r);
				const d = r * .68;
				g.lineBetween(px - d, py - d, px + d, py + d);
				break;
			}
			case "pointer": {
				const pts = POINTER_HAND_VERTS.map(([ax, ay]) => ({
					x: px + ax * k,
					y: py + ay * k
				}));
				g.fillStyle(0, .35);
				g.fillPoints(pts.map((q) => ({
					x: q.x + 2,
					y: q.y + 3
				})), true);
				g.fillStyle(this.fillColor, 1);
				g.fillPoints(pts, true);
				g.lineStyle(2.4, this.outlineColor, 1);
				g.strokePoints(pts, true);
				g.fillStyle(this.accentColor, 1);
				g.fillCircle(px + 10.5 * k, py + 4.2 * k, 2.4 * k);
				break;
			}
			default: {
				const pts = DEFAULT_ARROW_VERTS.map(([ax, ay]) => ({
					x: px + ax * k,
					y: py + ay * k
				}));
				g.fillStyle(0, .35);
				g.fillPoints(pts.map((q) => ({
					x: q.x + 2,
					y: q.y + 3
				})), true);
				g.fillStyle(this.fillColor, 1);
				g.fillPoints(pts, true);
				g.lineStyle(2.5, this.outlineColor, 1);
				g.strokePoints(pts, true);
				break;
			}
		}
	}
	destroy() {
		if (this._disposed) return;
		this._disposed = true;
		for (let i = 0; i < this.teardowns.length; i++) try {
			this.teardowns[i]();
		} catch {}
		this.teardowns.length = 0;
		this.host.setSystemCursorVisible(true);
		this.host.dispose?.();
		if (this.scene._cursorLayer === this) this.scene._cursorLayer = null;
		this.container.destroy(true);
		this.skinSprite = null;
	}
};
/**
* Mount (or return & reconfigure) the viewport singleton `CursorLayer` on a Stage `Scene`.
*/
function mountCursorLayer(scene, options) {
	const existing = scene._cursorLayer;
	if (existing) {
		if (options) existing.configure(options);
		return existing;
	}
	return new CursorLayer(scene, options);
}
export { CursorLayer, createBrowserCursorHostBackend, createHeadlessCursorHostBackend, mountCursorLayer };
