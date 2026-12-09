import { _ as rgbToCss, a as EventEmitter, m as createMatrix2D, p as WHITE_RGB, r as BlendModes, s as HEX_MASK, u as TintModes } from "./types-CXsCvp1p.js";
// src/display.ts
var DisplayList = class {
	list = [];
	depthDirty = false;
	add(obj) {
		if (obj.parentContainer) obj.parentContainer.remove(obj);
		if (this.list.indexOf(obj) < 0) {
			this.list.push(obj);
			this.depthDirty = true;
		}
	}
	remove(obj) {
		const i = this.list.indexOf(obj);
		if (i >= 0) this.list.splice(i, 1);
	}
	markDepthDirty() {
		this.depthDirty = true;
	}
	sorted() {
		if (this.depthDirty) {
			this.depthDirty = false;
			this.list.sort((a, b) => a.depth - b.depth);
		}
		return this.list;
	}
	clear() {
		this.list.length = 0;
		this.depthDirty = false;
	}
};
var DisplayObject = class extends EventEmitter {
	scene;
	type;
	active = true;
	visible = true;
	x = 0;
	y = 0;
	scaleX = 1;
	scaleY = 1;
	rotation = 0;
	skewX = 0;
	skewY = 0;
	alpha = 1;
	depth = 0;
	_zIndex = 0;
	trackId = null;
	alt = null;
	role = null;
	surface = null;
	tooltip = null;
	cursor = null;
	button = null;
	interactionState = null;
	originX = .5;
	originY = .5;
	width = 0;
	height = 0;
	flipX = false;
	flipY = false;
	blendMode = BlendModes.NORMAL;
	scrollFactorX = 1;
	scrollFactorY = 1;
	parentContainer = null;
	customOrigin = false;
	_displayOriginX = 0;
	_displayOriginY = 0;
	disposers = null;
	constructor(scene, type) {
		super();
		this.scene = scene;
		this.type = type;
		scene._trackNodeCreated?.();
	}
	/** Number of pending LIFO teardown callbacks registered on this node via `onDispose()`. */
	get disposerCount() {
		return this.disposers ? this.disposers.length : 0;
	}
	/**
	* Register a cleanup callback (signal unsubscribe, timer/listener removal, texture ref release) that automatically
	* runs in strict LIFO order with error isolation when this node or any ancestor `Container` is destroyed.
	*/
	onDispose(fn) {
		if (!this.active) {
			try {
				fn();
			} catch (err) {
				this.scene._trackDisposerError?.(err);
			}
			return () => {};
		}
		(this.disposers ?? (this.disposers = [])).push(fn);
		let cancelled = false;
		return () => {
			if (cancelled || !this.disposers) return;
			cancelled = true;
			const idx = this.disposers.lastIndexOf(fn);
			if (idx >= 0) this.disposers.splice(idx, 1);
		};
	}
	get displayOriginX() {
		return this.customOrigin ? this._displayOriginX : this.width * this.originX;
	}
	get displayOriginY() {
		return this.customOrigin ? this._displayOriginY : this.height * this.originY;
	}
	get displayWidth() {
		return Math.abs(this.width * this.scaleX);
	}
	get displayHeight() {
		return Math.abs(this.height * this.scaleY);
	}
	setPosition(x, y = x) {
		this.x = x;
		this.y = y;
		return this;
	}
	setScale(sx, sy = sx) {
		this.scaleX = sx;
		this.scaleY = sy;
		return this;
	}
	setRotation(rad) {
		this.rotation = rad;
		return this;
	}
	setAngle(deg) {
		this.rotation = deg * Math.PI / 180;
		return this;
	}
	/** Set 2D angular shear in radians (`skewX` tilts the Y axis, `skewY` tilts the X axis; completes full 6-DOF affine `Matrix2D`). */
	setSkew(sx, sy = 0) {
		this.skewX = sx;
		this.skewY = sy;
		return this;
	}
	setAlpha(a) {
		this.alpha = a;
		return this;
	}
	setDepth(d) {
		if (this.depth !== d) {
			this.depth = d;
			if (!this.parentContainer) this.scene._displayList.markDepthDirty();
		}
		return this;
	}
	get zIndex() {
		return this._zIndex;
	}
	set zIndex(z) {
		if (this._zIndex !== z) {
			this._zIndex = z;
			if (this.parentContainer) this.parentContainer._markZDirty(z !== 0);
		}
	}
	/** Native container-local stacking order (0 by default; sorted stably when any sibling has non-zero zIndex). */
	setZIndex(z) {
		if (this._zIndex !== z) {
			this._zIndex = z;
			if (this.parentContainer) this.parentContainer._markZDirty(z !== 0);
			else this.setDepth(z);
		}
		return this;
	}
	/** Attach a stable, privacy-safe telemetry/automation identifier (never user text or PII). */
	setTrackId(id) {
		this.trackId = id;
		return this;
	}
	/** Attach a concise semantic description for accessibility mirrors and scene snapshots. */
	setAlt(alt) {
		this.alt = alt;
		return this;
	}
	/** Attach a semantic role token (e.g. `button`, `toggle`, `panel`, `tab`, `canvas-entity`). */
	setRole(role) {
		this.role = role;
		return this;
	}
	/** Attach an owning surface/panel identifier (e.g. `hud`, `settings`, `poker`). */
	setSurface(surface) {
		this.surface = surface;
		return this;
	}
	/**
	* Attach viewport-singleton hover/focus tooltip content (`string`, `TooltipCardSpec`, or `(ctx) => ...`)
	* managed automatically by the scene's singleton `TooltipLayer` (`scene.tooltips`).
	*/
	setTooltip(tooltip) {
		this.tooltip = tooltip;
		if (tooltip != null) this.scene?._ensureTooltips?.();
		return this;
	}
	/**
	* Assign a semantic hover cursor shape (`'pointer'`, `'crosshair'`, `'grab'`, `'not-allowed'`, or custom skin key)
	* picked up automatically by the scene's `CursorLayer` (`scene.cursor`).
	*/
	setCursor(cursor) {
		this.cursor = cursor;
		return this;
	}
	/**
	* Enable engine-managed `normal / hover / pressed / disabled` button states, click handling,
	* `CursorLayer` hover highlight ring, and `SceneDigest` `interactionState` observability on this node or `Container`.
	*/
	setButton(spec) {
		const il = this.scene?._interactionLayer;
		if (il && typeof il.resetNodeBaseline === "function") il.resetNodeBaseline(this);
		if (!spec) {
			this.button = null;
			this.interactionState = null;
			il?.sync?.();
			return this;
		}
		this.button = spec === true ? {} : spec;
		if (!this.role) this.role = "button";
		(this.scene?._ensureInteractions?.() ?? il)?.sync?.();
		return this;
	}
	/** Toggle `disabled` state on an interactive button node and immediately refresh its visual style & cursor. */
	setDisabled(disabled) {
		if (!this.button) {
			this.button = { disabled };
			if (!this.role) this.role = "button";
			(this.scene?._ensureInteractions?.())?.sync?.();
			return this;
		}
		this.button = {
			...this.button,
			disabled
		};
		this.scene?._interactionLayer?.sync?.();
		return this;
	}
	/** Re-snapshot this button's resting base colors/glint after programmatically changing its underlying panel style. */
	refreshButtonBase() {
		const il = this.scene?._interactionLayer;
		if (il && typeof il.resetNodeBaseline === "function") {
			il.resetNodeBaseline(this);
			il.sync?.();
		}
		return this;
	}
	/** Batch-assign semantic metadata (`trackId`, `alt`, `role`, `surface`, `tooltip`, `cursor`, `button`) on this scene-graph node. */
	setSemantics(s) {
		if (s.trackId !== void 0) this.trackId = s.trackId;
		if (s.alt !== void 0) this.alt = s.alt;
		if (s.role !== void 0) this.role = s.role;
		if (s.surface !== void 0) this.surface = s.surface;
		if (s.tooltip !== void 0) {
			this.tooltip = s.tooltip;
			if (s.tooltip != null) this.scene?._ensureTooltips?.();
		}
		if (s.cursor !== void 0) this.cursor = s.cursor;
		if (s.button !== void 0) this.setButton(s.button);
		return this;
	}
	setVisible(v) {
		this.visible = Boolean(v);
		return this;
	}
	setOrigin(ox = .5, oy = ox) {
		this.originX = ox;
		this.originY = oy;
		this.customOrigin = false;
		this._displayOriginX = this.width * ox;
		this._displayOriginY = this.height * oy;
		return this;
	}
	setDisplayOrigin(dx, dy = dx) {
		this.customOrigin = true;
		this._displayOriginX = dx;
		this._displayOriginY = dy;
		this.originX = this.width ? dx / this.width : 0;
		this.originY = this.height ? dy / this.height : 0;
		return this;
	}
	setDisplaySize(w, h) {
		this.scaleX = this.width ? w / this.width : 1;
		this.scaleY = this.height ? h / this.height : 1;
		return this;
	}
	setSize(w, h) {
		this.width = w;
		this.height = h;
		if (!this.customOrigin) {
			this._displayOriginX = w * this.originX;
			this._displayOriginY = h * this.originY;
		}
		return this;
	}
	setFlipX(b) {
		this.flipX = !!b;
		return this;
	}
	setFlipY(b) {
		this.flipY = !!b;
		return this;
	}
	setBlendMode(mode) {
		this.blendMode = mode;
		return this;
	}
	setScrollFactor(x, y = x) {
		this.scrollFactorX = x;
		this.scrollFactorY = y;
		return this;
	}
	removeFromDisplayList() {
		if (this.parentContainer) this.parentContainer.remove(this);
		else this.scene._displayList.remove(this);
		return this;
	}
	/** Compute world-space affine transform matrix (matching Phaser's `getWorldTransformMatrix`). */
	getWorldTransformMatrix(out = createMatrix2D(), _temp) {
		const chain = [];
		for (let cur = this; cur; cur = cur.parentContainer) chain.push(cur);
		let a = 1, b = 0, c = 0, d = 1, tx = 0, ty = 0;
		for (let i = chain.length - 1; i >= 0; i--) {
			const n = chain[i];
			const sx = n.scaleX, sy = n.scaleY, r = n.rotation, skx = n.skewX, sky = n.skewY;
			let la, lb, lc, ld;
			if (skx === 0 && sky === 0) {
				if (r === 0) {
					la = sx;
					lb = 0;
					lc = 0;
					ld = sy;
				} else {
					const cs = Math.cos(r), sn = Math.sin(r);
					la = cs * sx;
					lb = sn * sx;
					lc = -sn * sy;
					ld = cs * sy;
				}
			} else {
				la = Math.cos(r + sky) * sx;
				lb = Math.sin(r + sky) * sx;
				lc = -Math.sin(r - skx) * sy;
				ld = Math.cos(r - skx) * sy;
			}
			const na = a * la + c * lb;
			const nb = b * la + d * lb;
			const nc = a * lc + c * ld;
			const nd = b * lc + d * ld;
			const ntx = a * n.x + c * n.y + tx;
			const nty = b * n.x + d * n.y + ty;
			a = na;
			b = nb;
			c = nc;
			d = nd;
			tx = ntx;
			ty = nty;
		}
		out.a = a;
		out.b = b;
		out.c = c;
		out.d = d;
		out.tx = tx;
		out.ty = ty;
		out.scaleX = Math.hypot(a, b);
		out.scaleY = Math.hypot(c, d);
		return out;
	}
	/** World-space axis-aligned bounding box. */
	getBounds() {
		const m = this.getWorldTransformMatrix();
		const ox = this.displayOriginX, oy = this.displayOriginY;
		const x0 = -ox, y0 = -oy, x1 = this.width - ox, y1 = this.height - oy;
		const px0 = m.a * x0 + m.c * y0 + m.tx, py0 = m.b * x0 + m.d * y0 + m.ty;
		const px1 = m.a * x1 + m.c * y0 + m.tx, py1 = m.b * x1 + m.d * y0 + m.ty;
		const px2 = m.a * x1 + m.c * y1 + m.tx, py2 = m.b * x1 + m.d * y1 + m.ty;
		const px3 = m.a * x0 + m.c * y1 + m.tx, py3 = m.b * x0 + m.d * y1 + m.ty;
		const left = Math.min(px0, px1, px2, px3);
		const right = Math.max(px0, px1, px2, px3);
		const top = Math.min(py0, py1, py2, py3);
		const bottom = Math.max(py0, py1, py2, py3);
		return {
			x: left,
			y: top,
			width: right - left,
			height: bottom - top,
			left,
			right,
			top,
			bottom
		};
	}
	destroy(_fromScene) {
		if (!this.active) return;
		this.active = false;
		this.visible = false;
		const list = this.disposers;
		this.disposers = null;
		if (list && list.length > 0) {
			for (let i = list.length - 1; i >= 0; i--) try {
				list[i]();
				this.scene._trackDisposerRan?.();
			} catch (err) {
				this.scene._trackDisposerError?.(err);
			}
			list.length = 0;
		}
		this.scene._trackNodeDestroyed?.();
		this.emit("destroy", this);
		this.removeAllListeners();
		this.removeFromDisplayList();
	}
};
var ImageObject = class extends DisplayObject {
	texture;
	frame;
	tint = WHITE_RGB;
	isTinted = false;
	tintMode = TintModes.MULTIPLY;
	/** Enable GPU Sharp-Bilinear Pixel-Art AA (crisp square pixels at integer scales, uniform strokes at non-integer scales). */
	pixelAA = false;
	isCropped = false;
	cropX = 0;
	cropY = 0;
	cropW = 0;
	cropH = 0;
	customRenderNodes = {};
	constructor(scene, x, y, key, frame, nodeType = "Image") {
		super(scene, nodeType);
		this.x = x;
		this.y = y;
		this.texture = scene.textures.get(key);
		this.frame = this.texture.get(frame);
		this.width = this.frame.width;
		this.height = this.frame.height;
		this._syncFrameOrigin();
	}
	get displayOriginX() {
		if (!this.customOrigin && this.frame?.customPivot) return this.frame.pixelPivotX;
		return super.displayOriginX;
	}
	get displayOriginY() {
		if (!this.customOrigin && this.frame?.customPivot) return this.frame.pixelPivotY;
		return super.displayOriginY;
	}
	_syncFrameOrigin() {
		if (!this.customOrigin) {
			if (this.frame.customPivot) {
				this._displayOriginX = this.frame.pixelPivotX;
				this._displayOriginY = this.frame.pixelPivotY;
				this.originX = this.width > 0 ? this._displayOriginX / this.width : .5;
				this.originY = this.height > 0 ? this._displayOriginY / this.height : .5;
			} else {
				this._displayOriginX = this.width * this.originX;
				this._displayOriginY = this.height * this.originY;
			}
		}
	}
	/** Clear any manual `setOrigin()` override so per-frame baked pivots (`ax/ay` or `pivotX/pivotY`) drive alignment automatically. */
	useFramePivot() {
		this.customOrigin = false;
		this._syncFrameOrigin();
		return this;
	}
	setTexture(key, frame) {
		this.texture = this.scene.textures.get(key);
		return this.setFrame(frame ?? "__BASE");
	}
	setFrame(frame) {
		this.frame = this.texture.get(frame);
		this.width = this.frame.width;
		this.height = this.frame.height;
		this._syncFrameOrigin();
		return this;
	}
	/**
	* Compute the exact transformed coordinates of a named per-frame pixel socket (e.g. `'hand'`, `'head'`, `'emissive'`)
	* accounting for trimmed `displayOrigin`, `flipX`/`flipY`, `scaleX`/`scaleY`, `rotation`, and ancestor `Container`s.
	*/
	getAnchor(name, space = "parent", out = {
		x: 0,
		y: 0
	}) {
		const raw = this.frame?.getAnchor(name);
		if (!raw) return null;
		const ox = this._displayOriginX;
		const oy = this._displayOriginY;
		const pivotMirrored = this.frame.customPivot && !this.customOrigin && !this.isCropped;
		const lx = this.flipX ? pivotMirrored ? ox - raw[0] : this.width - ox - raw[0] : raw[0] - ox;
		const ly = this.flipY ? pivotMirrored ? oy - raw[1] : this.height - oy - raw[1] : raw[1] - oy;
		if (space === "local") {
			out.x = lx;
			out.y = ly;
			return out;
		}
		let px;
		let py;
		if (this.rotation === 0 && this.skewX === 0 && this.skewY === 0) {
			px = this.x + lx * this.scaleX;
			py = this.y + ly * this.scaleY;
		} else if (this.skewX === 0 && this.skewY === 0) {
			const sx = lx * this.scaleX;
			const sy = ly * this.scaleY;
			const c = Math.cos(this.rotation);
			const s = Math.sin(this.rotation);
			px = this.x + sx * c - sy * s;
			py = this.y + sx * s + sy * c;
		} else {
			const la = Math.cos(this.rotation + this.skewY) * this.scaleX;
			const lb = Math.sin(this.rotation + this.skewY) * this.scaleX;
			const lc = -Math.sin(this.rotation - this.skewX) * this.scaleY;
			const ld = Math.cos(this.rotation - this.skewX) * this.scaleY;
			px = this.x + la * lx + lc * ly;
			py = this.y + lb * lx + ld * ly;
		}
		if (space === "parent" || !this.parentContainer) {
			out.x = px;
			out.y = py;
			return out;
		}
		let cur = this.parentContainer;
		while (cur) {
			if (cur.rotation === 0 && cur.skewX === 0 && cur.skewY === 0) {
				px = cur.x + px * cur.scaleX;
				py = cur.y + py * cur.scaleY;
			} else if (cur.skewX === 0 && cur.skewY === 0) {
				const csx = px * cur.scaleX;
				const csy = py * cur.scaleY;
				const cc = Math.cos(cur.rotation);
				const cs = Math.sin(cur.rotation);
				px = cur.x + csx * cc - csy * cs;
				py = cur.y + csx * cs + csy * cc;
			} else {
				const la = Math.cos(cur.rotation + cur.skewY) * cur.scaleX;
				const lb = Math.sin(cur.rotation + cur.skewY) * cur.scaleX;
				const lc = -Math.sin(cur.rotation - cur.skewX) * cur.scaleY;
				const ld = Math.cos(cur.rotation - cur.skewX) * cur.scaleY;
				const nx = cur.x + la * px + lc * py;
				py = cur.y + lb * px + ld * py;
				px = nx;
			}
			cur = cur.parentContainer;
		}
		out.x = px;
		out.y = py;
		return out;
	}
	/**
	* Read the full transformed 2D pose (`x`, `y`, `rotation`, `zBias`, `hasAngle`, plus 2x2 projected basis `ux, uy, vx, vy`
	* when baked via `@holtjs/craft/three` `charKit.handBasisSocket`) transforming tangent/basis vectors through the exact
	* `flip -> scale -> rotate/skew -> parentContainer` Jacobian!
	*/
	getAnchorPose(name, space = "parent", out = {
		x: 0,
		y: 0,
		rotation: 0,
		zBias: 1,
		hasAngle: false
	}) {
		const raw = this.frame?.getAnchor(name);
		if (!raw) return null;
		this.getAnchor(name, space, out);
		const hasAngle = raw.length >= 3 && typeof raw[2] === "number" && Number.isFinite(raw[2]);
		const rawAngle = hasAngle ? raw[2] : 0;
		const zBias = raw.length >= 4 && typeof raw[3] === "number" ? raw[3] >= 0 ? 1 : -1 : 1;
		const hasBasis = raw.length >= 8 && typeof raw[4] === "number" && typeof raw[5] === "number" && typeof raw[6] === "number" && typeof raw[7] === "number";
		const mapVec = (vx0, vy0) => {
			let vx = this.flipX ? -vx0 : vx0;
			let vy = this.flipY ? -vy0 : vy0;
			if (space !== "local") {
				const applyLinear = (n) => {
					if (n.skewX === 0 && n.skewY === 0) {
						vx *= n.scaleX;
						vy *= n.scaleY;
						if (n.rotation !== 0) {
							const c = Math.cos(n.rotation);
							const s = Math.sin(n.rotation);
							const rx = vx * c - vy * s;
							vy = vx * s + vy * c;
							vx = rx;
						}
					} else {
						const la = Math.cos(n.rotation + n.skewY) * n.scaleX;
						const lb = Math.sin(n.rotation + n.skewY) * n.scaleX;
						const lc = -Math.sin(n.rotation - n.skewX) * n.scaleY;
						const ld = Math.cos(n.rotation - n.skewX) * n.scaleY;
						const rx = la * vx + lc * vy;
						vy = lb * vx + ld * vy;
						vx = rx;
					}
				};
				applyLinear(this);
				if (space === "world") {
					let cur = this.parentContainer;
					while (cur) {
						applyLinear(cur);
						cur = cur.parentContainer;
					}
				}
			}
			return [vx, vy];
		};
		if (hasBasis) {
			const [ux, uy] = mapVec(raw[4], raw[5]);
			const [vx, vy] = mapVec(raw[6], raw[7]);
			const uLen = Math.hypot(ux, uy);
			const [dx, dy] = uLen > 1e-6 ? [ux, uy] : mapVec(Math.cos(rawAngle), Math.sin(rawAngle));
			out.rotation = Math.atan2(dy, dx);
			out.zBias = zBias;
			out.hasAngle = true;
			out.hasBasis = true;
			out.ux = ux;
			out.uy = uy;
			out.vx = vx;
			out.vy = vy;
			out.foreshorten = uLen;
			return out;
		}
		const [dx, dy] = mapVec(Math.cos(rawAngle), Math.sin(rawAngle));
		out.rotation = Math.atan2(dy, dx);
		out.zBias = zBias;
		out.hasAngle = hasAngle;
		out.hasBasis = false;
		out.ux = void 0;
		out.uy = void 0;
		out.vx = void 0;
		out.vy = void 0;
		out.foreshorten = void 0;
		return out;
	}
	/**
	* Align an equipped weapon/tool `DisplayObject` (`axe`, `spear`, `torch`, `shield`) to a named socket (`'hand'`) in one call:
	* - When the socket provides a 2x2 projected 3D basis (`handBasisSocket`), solves the exact 6-DOF affine matrix
	*   (`scaleX`, `scaleY`, `rotation`, `skewY`) capturing shaft perspective foreshortening (`||u|| < 1`), `45°/30°`
	*   non-orthogonal isometric blade shear (`u · v != 0`), automatic chirality blade reflection, and per-clip wrist angles (`clipAngles`)!
	* - Falls back cleanly to rigid `rotation` + `O(2)` `mirrorBlade` when given a 4-tuple `[x, y, angleRad, zBias]`.
	* - Applies `zBias` (`+1` in front of body, `-1` behind body) via `child.setZIndex(baseZIndex + zBias)`.
	*/
	syncAttachment(child, anchorName, opts = {}) {
		const space = opts.space ?? "parent";
		const pose = this.getAnchorPose(anchorName, space);
		if (!pose) return false;
		child.x = pose.x;
		child.y = pose.y;
		let activeClip = opts.clip ?? this.frame?.clip ?? null;
		if (!activeClip && "currentAnimKey" in this) {
			const ak = this.currentAnimKey;
			if (ak) {
				const stripped = ak.replace(/\/d\d+$/i, "");
				const slash = stripped.lastIndexOf("/");
				activeClip = slash >= 0 ? stripped.slice(slash + 1) : stripped;
			}
		}
		const clipDelta = activeClip && opts.clipAngles && typeof opts.clipAngles[activeClip] === "number" ? opts.clipAngles[activeClip] : 0;
		const totalOffset = (opts.angleOffset ?? 0) + clipDelta;
		const bsx = Array.isArray(opts.baseScale) ? opts.baseScale[0] : typeof opts.baseScale === "number" ? opts.baseScale : 1;
		const bsy = Array.isArray(opts.baseScale) ? opts.baseScale[1] : typeof opts.baseScale === "number" ? opts.baseScale : 1;
		if (pose.hasBasis && opts.affineBasis !== false && pose.ux !== void 0 && pose.uy !== void 0 && pose.vx !== void 0 && pose.vy !== void 0) {
			const rest = opts.restAngle ?? -Math.PI * .5;
			let uxp = pose.ux;
			let uyp = pose.uy;
			let vxp = pose.vx;
			let vyp = pose.vy;
			if (totalOffset !== 0) {
				const cd = Math.cos(totalOffset);
				const sd = Math.sin(totalOffset);
				const nux = cd * uxp + sd * vxp;
				const nuy = cd * uyp + sd * vyp;
				vxp = -sd * uxp + cd * vxp;
				vyp = -sd * uyp + cd * vyp;
				uxp = nux;
				uyp = nuy;
			}
			const minLen = Math.max(.02, opts.minForeshorten ?? .22) * (space === "local" ? 1 : Math.max(1e-4, Math.hypot(this.scaleX, this.scaleY) * Math.SQRT1_2));
			const uLen = Math.hypot(uxp, uyp);
			if (uLen < minLen) {
				if (uLen > 1e-6) {
					const k = minLen / uLen;
					uxp *= k;
					uyp *= k;
				} else {
					uxp = Math.cos(pose.rotation) * minLen;
					uyp = Math.sin(pose.rotation) * minLen;
				}
			}
			const vLen = Math.hypot(vxp, vyp);
			if (vLen < minLen) {
				if (vLen > 1e-6) {
					const k = minLen / vLen;
					vxp *= k;
					vyp *= k;
				} else {
					const ua = Math.atan2(uyp, uxp) + Math.PI * .5;
					vxp = Math.cos(ua) * minLen;
					vyp = Math.sin(ua) * minLen;
				}
			}
			const uxS = uxp * bsy;
			const uyS = uyp * bsy;
			const vxS = vxp * bsx;
			const vyS = vyp * bsx;
			const s0x = Math.cos(rest);
			const s0y = Math.sin(rest);
			const b0x = -s0y;
			const b0y = s0x;
			const a = uxS * s0x + vxS * b0x;
			const b = uyS * s0x + vyS * b0x;
			const c = uxS * s0y + vxS * b0y;
			const d = uyS * s0y + vyS * b0y;
			const sx = Math.hypot(a, b);
			const len2 = Math.hypot(c, d);
			const det = a * d - b * c;
			const sy = det >= 0 ? len2 : -len2;
			const alpha1 = sx > 1e-8 ? Math.atan2(b, a) : 0;
			const beta = len2 > 1e-8 ? det >= 0 ? Math.atan2(-c, d) : Math.atan2(c, -d) : alpha1;
			if ("flipX" in child) child.flipX = false;
			if ("flipY" in child) child.flipY = false;
			child.scaleX = sx;
			child.scaleY = sy;
			child.rotation = beta;
			child.skewX = 0;
			child.skewY = Math.atan2(Math.sin(alpha1 - beta), Math.cos(alpha1 - beta));
		} else if (pose.hasAngle || opts.restAngle !== void 0 || opts.angleOffset !== void 0 || opts.clipAngles !== void 0) {
			const rest = opts.restAngle ?? -Math.PI * .5;
			const mirror = opts.mirrorBlade !== false;
			const aimLeft = Math.cos(pose.rotation) < -1e-4;
			if (mirror) {
				if (Math.abs(Math.sin(rest)) >= Math.abs(Math.cos(rest))) child.flipX = aimLeft;
				else child.flipY = aimLeft;
			}
			if (opts.baseScale !== void 0) {
				child.scaleX = bsx;
				child.scaleY = bsy;
			}
			child.skewX = 0;
			child.skewY = 0;
			child.rotation = pose.rotation - rest + (mirror && aimLeft ? -totalOffset : totalOffset);
		}
		if (opts.baseZIndex !== false) {
			const baseZ = opts.baseZIndex ?? this.zIndex;
			child.setZIndex(baseZ + pose.zBias);
		}
		return true;
	}
	setTint(color) {
		this.tint = color & HEX_MASK;
		this.isTinted = true;
		return this;
	}
	setTintMode(mode) {
		this.tintMode = mode;
		return this;
	}
	clearTint() {
		this.tint = WHITE_RGB;
		this.isTinted = false;
		this.tintMode = TintModes.MULTIPLY;
		return this;
	}
	setPixelAA(on = true) {
		this.pixelAA = Boolean(on);
		return this;
	}
	setCrop(x, y, w, h) {
		if (x === void 0 || y === void 0 || w === void 0 || h === void 0) {
			this.isCropped = false;
			this.cropX = this.cropY = this.cropW = this.cropH = 0;
		} else {
			this.isCropped = true;
			this.cropX = x;
			this.cropY = y;
			this.cropW = Math.max(0, w);
			this.cropH = Math.max(0, h);
		}
		return this;
	}
};
/**
* First-class animated 2D / 2.5D sprite (`scene.add.sprite(x, y, key, frame)`).
* - Automatically aligns per-frame trimmed pivots (`ax/ay`) & transforms named sockets (`getAnchor('hand')`)
* - Deterministic simulation-stepped clip playback (`play`, `playDirectional`, `stop`, `pause`, `resume`)
* - Phase-preserving 4/8-directional locomotion (`playDirectional`) aligned with `Camera25D` & `@holtjs/craft`
* - Exact frame-crossing event callbacks (`onAnimEvent` for `footstep`, `hit`, etc.)
*/
var SpriteObject = class extends ImageObject {
	_anim = null;
	_frameIdx = 0;
	_frameElapsedMs = 0;
	_forward = true;
	_repeatsLeft = 0;
	_playing = false;
	_paused = false;
	_timeScale = 1;
	_activeDirBase = null;
	_activeDirIndex = -1;
	_animListeners = /* @__PURE__ */ new Set();
	_equipmentBindings = /* @__PURE__ */ new Set();
	constructor(scene, x, y, key, frame) {
		super(scene, x, y, key, frame, "Sprite");
	}
	get currentAnim() {
		return this._anim;
	}
	get currentAnimKey() {
		return this._anim?.key ?? null;
	}
	get currentFrameIndex() {
		return this._frameIdx;
	}
	get currentDirection() {
		return this._activeDirIndex;
	}
	get isPlaying() {
		return this._playing && !this._paused;
	}
	get timeScale() {
		return this._timeScale;
	}
	setTimeScale(scale) {
		this._timeScale = Number.isFinite(scale) ? Math.max(0, scale) : 1;
		return this;
	}
	onAnimEvent(fn) {
		this._animListeners.add(fn);
		return () => {
			this._animListeners.delete(fn);
		};
	}
	/** Normalized progress `[0..1)` through the current forward pass of the active animation. */
	get cycleProgress() {
		const anim = this._anim;
		if (!anim || anim.totalDurationMs <= 0 || anim.frames.length === 0) return 0;
		const cf = anim.frames[this._frameIdx];
		if (!cf) return 0;
		return Math.max(0, Math.min(.999999, (cf.offsetMs + this._frameElapsedMs) / anim.totalDurationMs));
	}
	/** Play a registered animation clip by key (or `StageAnimation` object). Fails fast if `key` does not exist! */
	play(keyOrAnim, opts) {
		const options = typeof opts === "boolean" ? { ignoreIfPlaying: opts } : opts ?? {};
		const nextAnim = this.scene.anims.resolveOrThrow(keyOrAnim);
		if (options.timeScale !== void 0) this.setTimeScale(options.timeScale);
		if (options.ignoreIfPlaying && this._playing && this._anim === nextAnim) return this;
		const prevPhase = options.preservePhase && this._anim ? this.cycleProgress : null;
		this._activeDirBase = null;
		this._anim = nextAnim;
		this._playing = true;
		this._paused = false;
		this._forward = true;
		this._repeatsLeft = options.repeat !== void 0 ? options.repeat : nextAnim.repeat;
		if (prevPhase !== null && nextAnim.frames.length > 0) {
			const targetMs = prevPhase * nextAnim.totalDurationMs;
			let idx = 0;
			while (idx + 1 < nextAnim.frames.length && nextAnim.frames[idx + 1].offsetMs <= targetMs) idx++;
			this._frameIdx = idx;
			this._frameElapsedMs = Math.max(0, targetMs - nextAnim.frames[idx].offsetMs);
			this._applyAnimFrame(idx, false);
		} else {
			const startIdx = Math.max(0, Math.min(nextAnim.frames.length - 1, Math.floor(options.startFrame ?? 0)));
			this._frameIdx = startIdx;
			this._frameElapsedMs = 0;
			this._applyAnimFrame(startIdx, true);
		}
		this.scene._registerAnimatedSprite(this);
		return this;
	}
	/**
	* Play a 4- or 8-directional animation group (e.g. `'survivor/walk'` or `'zombie/attack'`) quantized by
	* world movement angle `headingRad = Math.atan2(vy, vx)` and optional `Camera25D.yaw`!
	*
	* Automatically preserves stride phase when turning between directions of the same clip (`walk/d0 -> walk/d1`)
	* so characters never freeze on frame 0 or stutter mid-step!
	*/
	playDirectional(baseKey, headingRad, opts = {}) {
		const grp = this.scene.anims.resolveDirectionalOrThrow(baseKey);
		const dirs = Math.max(1, grp.directions);
		const step = Math.PI * 2 / dirs;
		const camYaw = opts.cameraYaw ?? 0;
		const atlasYaw = opts.atlasYaw ?? grp.atlasYaw;
		const effective = (Number.isFinite(headingRad) ? headingRad : 0) - camYaw + atlasYaw;
		const dirIdx = (Math.round(effective / step) % dirs + dirs) % dirs;
		const targetAnim = grp.dirClips[dirIdx] ?? grp.dirClips[0];
		const sameBase = this._playing && this._activeDirBase === grp.baseKey;
		this._activeDirIndex = dirIdx;
		if (sameBase && this._anim === targetAnim && opts.startFrame === void 0) {
			if (opts.timeScale !== void 0) this.setTimeScale(opts.timeScale);
			this._activeDirBase = grp.baseKey;
			return this;
		}
		this.play(targetAnim, {
			ignoreIfPlaying: false,
			startFrame: opts.startFrame,
			preservePhase: opts.startFrame !== void 0 ? Boolean(opts.preservePhase) : sameBase ? opts.preservePhase !== false : Boolean(opts.preservePhase),
			timeScale: opts.timeScale,
			repeat: opts.repeat
		});
		this._activeDirBase = grp.baseKey;
		return this;
	}
	pause() {
		this._paused = true;
		return this;
	}
	resume() {
		this._paused = false;
		return this;
	}
	stop() {
		this._playing = false;
		this._paused = false;
		this._activeDirBase = null;
		this.scene._unregisterAnimatedSprite(this);
		return this;
	}
	/** Internal deterministic simulation step invoked by `Scene._stepAnimations(dt)`. */
	_stepAnim(deltaMs) {
		if (!this._playing || this._paused || !this._anim) return;
		const scaled = deltaMs * this._timeScale;
		if (scaled <= 0) return;
		const anim = this._anim;
		const frames = anim.frames;
		const n = frames.length;
		if (n === 0) return;
		this._frameElapsedMs += scaled;
		let safety = 0;
		while (this._playing && this._anim === anim && safety++ < 64) {
			const cur = frames[this._frameIdx];
			const dur = Math.max(.001, cur.durationMs);
			if (this._frameElapsedMs < dur) break;
			this._frameElapsedMs -= dur;
			if (n === 1) {
				if (this._repeatsLeft === 0) {
					this._finishAnim(anim);
					return;
				}
				if (this._repeatsLeft > 0) this._repeatsLeft--;
				this._applyAnimFrame(0, true);
				this.emit("animrepeat", anim.key, this);
				continue;
			}
			if (this._forward) {
				if (this._frameIdx + 1 < n) {
					this._frameIdx++;
					this._applyAnimFrame(this._frameIdx, true);
				} else if (anim.yoyo) {
					this._forward = false;
					this._frameIdx = n - 2;
					this._applyAnimFrame(this._frameIdx, true);
				} else if (this._repeatsLeft === 0) {
					this._finishAnim(anim);
					return;
				} else {
					if (this._repeatsLeft > 0) this._repeatsLeft--;
					this._frameIdx = 0;
					this._applyAnimFrame(0, true);
					this.emit("animrepeat", anim.key, this);
				}
			} else if (this._frameIdx - 1 >= 0) {
				this._frameIdx--;
				this._applyAnimFrame(this._frameIdx, true);
			} else if (this._repeatsLeft === 0) {
				this._finishAnim(anim);
				return;
			} else {
				if (this._repeatsLeft > 0) this._repeatsLeft--;
				this._forward = true;
				this._frameIdx = Math.min(1, n - 1);
				this._applyAnimFrame(this._frameIdx, true);
				this.emit("animrepeat", anim.key, this);
			}
		}
	}
	_applyAnimFrame(index, fireEvents) {
		const anim = this._anim;
		if (!anim) return;
		const cf = anim.frames[index];
		if (!cf) return;
		if (this.texture.key !== cf.textureKey) this.setTexture(cf.textureKey, cf.frameName);
		else this.setFrame(cf.frameName);
		if (fireEvents && cf.events.length > 0) for (let i = 0; i < cf.events.length; i++) {
			const ev = cf.events[i];
			for (const fn of this._animListeners) fn(ev, anim.key, index, cf.frameName);
			this.emit("animevent", ev, anim.key, index, cf.frameName);
		}
	}
	_finishAnim(anim) {
		this._frameElapsedMs = 0;
		this._playing = false;
		this._activeDirBase = null;
		this.scene._unregisterAnimatedSprite(this);
		this.emit("animcomplete", anim.key, this);
	}
	setFrame(frame) {
		super.setFrame(frame);
		if (this._equipmentBindings && this._equipmentBindings.size > 0) this._syncEquipment();
		return this;
	}
	/**
	* Bind a 3D depth-holdout equipment `ImageObject` / `SpriteObject` (baked via `@holtjs/craft/three` `baker.bakeEquipment`)
	* in exact lockstep with this character sprite:
	* - Automatically resolves `<prefix>/<clip>/d<dir>/f<frame>` on every animation frame & direction turn
	* - Aligns ground-origin `ax/ay` pivots (`useFramePivot()`), `x/y`, `flipX/flipY`, `scale`, `rotation`, `skew`, and `zIndex + zOffset`
	* - Automatically hides `1x1` fully-occluded frames (`0` wasted GPU/Canvas2D draw calls or stray 2.5D shadows!)
	* - Supports O(1) hot-swapping via `binding.setPrefix('equip/axe')` or `binding.setPrefix(null)` (unequip)
	*/
	bindEquipment(target, prefix, opts = {}) {
		let curPrefix = prefix;
		let curTexKey = opts.textureKey;
		const zOffset = opts.zOffset === void 0 ? 1 : opts.zOffset;
		const offsetX = opts.offsetX ?? 0;
		const offsetY = opts.offsetY ?? 0;
		const alphaMul = opts.alpha ?? 1;
		const resolveEquipFrame = (tex) => {
			if (!curPrefix) return null;
			const hf = this.frame;
			if (!hf) return null;
			if (hf.clip && hf.animFrameIndex !== null) {
				if (hf.dir !== null && hf.dir !== void 0) {
					const k1 = `${curPrefix}/${hf.clip}/d${hf.dir}/f${hf.animFrameIndex}`;
					if (tex.has(k1)) return k1;
					const k2 = `${curPrefix}/${hf.clip}/${hf.dir}/${hf.animFrameIndex}`;
					if (tex.has(k2)) return k2;
				} else {
					const k1 = `${curPrefix}/${hf.clip}/f${hf.animFrameIndex}`;
					if (tex.has(k1)) return k1;
					const k2 = `${curPrefix}/${hf.clip}/${hf.animFrameIndex}`;
					if (tex.has(k2)) return k2;
				}
			}
			const rawName = String(hf.name);
			if (hf.actor && rawName.startsWith(`${hf.actor}/`)) {
				const cand = `${curPrefix}${rawName.slice(hf.actor.length)}`;
				if (tex.has(cand)) return cand;
			}
			const m = /(?:^|\/)([^/]+\/(?:d\d+\/)?f?\d+)$/.exec(rawName);
			if (m) {
				const cand = `${curPrefix}/${m[1]}`;
				if (tex.has(cand)) return cand;
			}
			if (tex.has(curPrefix)) return curPrefix;
			return null;
		};
		const binding = {
			target,
			get prefix() {
				return curPrefix;
			},
			set prefix(v) {
				curPrefix = v;
				binding.sync();
			},
			enabled: true,
			setPrefix(nextPrefix, textureKey) {
				curPrefix = nextPrefix;
				if (textureKey !== void 0) curTexKey = textureKey;
				binding.sync();
				return binding;
			},
			sync: () => {
				if (!target.active || !this.active) return false;
				target.x = this.x + offsetX;
				target.y = this.y + offsetY;
				target.flipX = this.flipX;
				target.flipY = this.flipY;
				target.scaleX = this.scaleX;
				target.scaleY = this.scaleY;
				target.rotation = this.rotation;
				target.skewX = this.skewX;
				target.skewY = this.skewY;
				target.alpha = this.alpha * alphaMul;
				if (zOffset !== false) target.setZIndex(this.zIndex + zOffset);
				if (!binding.enabled || !curPrefix || !this.visible) {
					target.visible = false;
					return false;
				}
				const tex = curTexKey ? this.scene.textures.get(curTexKey) : target.texture;
				if (!tex) {
					target.visible = false;
					return false;
				}
				const frameKey = resolveEquipFrame(tex);
				if (!frameKey) {
					target.visible = false;
					return false;
				}
				if (target.texture !== tex) target.setTexture(tex.key, frameKey);
				else if (target.frame?.name !== frameKey) target.setFrame(frameKey);
				target.useFramePivot();
				if (target.frame.empty || target.frame.cutWidth <= 1 && target.frame.cutHeight <= 1) {
					target.visible = false;
					return false;
				}
				target.visible = true;
				return true;
			},
			destroy: () => {
				this._equipmentBindings.delete(binding);
				if (this._equipmentBindings.size === 0) this.scene._unregisterEquippedSprite(this);
			}
		};
		this._equipmentBindings.add(binding);
		this.scene._registerEquippedSprite(this);
		binding.sync();
		return binding;
	}
	/** Internal synchronization hook invoked on frame changes, post-update, and pre-render. */
	_syncEquipment() {
		for (const b of this._equipmentBindings) if (!b.target.active) this._equipmentBindings.delete(b);
		else b.sync();
		if (this._equipmentBindings.size === 0) this.scene._unregisterEquippedSprite(this);
	}
	destroy(fromScene) {
		this.scene._unregisterAnimatedSprite(this);
		this.scene._unregisterEquippedSprite(this);
		this._equipmentBindings.clear();
		this._animListeners.clear();
		this._anim = null;
		this._playing = false;
		super.destroy(fromScene);
	}
};
var NineSliceObject = class extends DisplayObject {
	texture;
	frame;
	leftWidth;
	rightWidth;
	topHeight;
	bottomHeight;
	constructor(scene, x, y, key, frame, width, height, left, right, top, bottom) {
		super(scene, "NineSlice");
		this.x = x;
		this.y = y;
		this.texture = scene.textures.get(key);
		this.frame = this.texture.get(frame);
		this.width = width;
		this.height = height;
		this.leftWidth = left;
		this.rightWidth = right;
		this.topHeight = top;
		this.bottomHeight = bottom;
	}
	setTexture(key, frame) {
		this.texture = this.scene.textures.get(key);
		this.frame = this.texture.get(frame);
		return this;
	}
	setFrame(frame) {
		this.frame = this.texture.get(frame);
		return this;
	}
	setSlices(width, height, left, right, top, bottom) {
		this.width = Math.max(0, width);
		this.height = Math.max(0, height);
		this.leftWidth = Math.max(0, left);
		this.rightWidth = Math.max(0, right);
		this.topHeight = Math.max(0, top);
		this.bottomHeight = Math.max(0, bottom);
		return this;
	}
};
var TileSpriteObject = class extends DisplayObject {
	texture;
	frame;
	tilePositionX = 0;
	tilePositionY = 0;
	tint = WHITE_RGB;
	isTinted = false;
	constructor(scene, x, y, width, height, key, frame) {
		super(scene, "TileSprite");
		this.x = x;
		this.y = y;
		this.width = Math.max(0, width);
		this.height = Math.max(0, height);
		this.texture = scene.textures.get(key);
		this.frame = this.texture.get(frame);
		if (this.frame?.source) this.frame.source.repeat = true;
	}
	setTexture(key, frame) {
		this.texture = this.scene.textures.get(key);
		this.frame = this.texture.get(frame);
		if (this.frame?.source) this.frame.source.repeat = true;
		return this;
	}
	setFrame(frame) {
		this.frame = this.texture.get(frame);
		if (this.frame?.source) this.frame.source.repeat = true;
		return this;
	}
	setTint(color) {
		this.tint = color & HEX_MASK;
		this.isTinted = true;
		return this;
	}
	clearTint() {
		this.tint = WHITE_RGB;
		this.isTinted = false;
		return this;
	}
};
var RectangleObject = class extends DisplayObject {
	fillColor;
	fillAlpha;
	constructor(scene, x, y, width, height, fillColor = 0, fillAlpha = 1) {
		super(scene, "Rectangle");
		this.x = x;
		this.y = y;
		this.width = width;
		this.height = height;
		this.fillColor = fillColor & HEX_MASK;
		this.fillAlpha = fillAlpha;
	}
	setFillStyle(color, alpha = 1) {
		this.fillColor = color & HEX_MASK;
		this.fillAlpha = alpha;
		return this;
	}
};
/**
* GPU Signed-Distance-Field (SDF) rounded-rect / border / pill / stepped-pixel panel primitive.
* Batched by `SdfPanelBatcher` on WebGL with zero texture uploads, and mirrored analytically on Canvas2D.
*/
var PanelObject = class extends DisplayObject {
	fillColor;
	fillAlpha;
	borderColor;
	borderAlpha;
	borderWidth;
	radiusTL;
	radiusTR;
	radiusBR;
	radiusBL;
	pixelStep;
	/** Encoded open seam side: `0` = closed, `1` = open left, `-1` = open right. */
	openSide = 0;
	topGlintColor;
	topGlintAlpha;
	topGlintHeight;
	constructor(scene, x, y, width, height, style = {}) {
		super(scene, "Panel");
		this.originX = 0;
		this.originY = 0;
		this.x = x;
		this.y = y;
		this.width = Math.max(0, width);
		this.height = Math.max(0, height);
		this.fillColor = (style.fillColor ?? 0xffffff) & HEX_MASK;
		this.fillAlpha = style.fillAlpha ?? 1;
		this.borderColor = (style.borderColor ?? 0) & HEX_MASK;
		this.borderAlpha = style.borderAlpha ?? 1;
		this.borderWidth = Math.max(0, style.borderWidth ?? 0);
		this.pixelStep = Math.max(0, style.pixelStep ?? 0);
		this.radiusTL = 0;
		this.radiusTR = 0;
		this.radiusBR = 0;
		this.radiusBL = 0;
		this.topGlintColor = (style.topGlintColor ?? 0xffffff) & HEX_MASK;
		this.topGlintAlpha = Math.max(0, Math.min(1, style.topGlintAlpha ?? 0));
		this.topGlintHeight = Math.max(0, style.topGlintHeight ?? 0);
		if (style.radius !== void 0) this.setRadius(style.radius);
		if (style.openSide !== void 0) this.setOpenSide(style.openSide);
	}
	setFillStyle(color, alpha = 1) {
		this.fillColor = color & HEX_MASK;
		this.fillAlpha = alpha;
		return this;
	}
	setBorderStyle(width, color = this.borderColor, alpha = 1) {
		this.borderWidth = Math.max(0, width);
		this.borderColor = color & HEX_MASK;
		this.borderAlpha = alpha;
		return this;
	}
	setRadius(radius) {
		if (typeof radius === "number") {
			const r = Math.max(0, radius);
			this.radiusTL = r;
			this.radiusTR = r;
			this.radiusBR = r;
			this.radiusBL = r;
		} else {
			this.radiusTL = Math.max(0, radius[0] ?? 0);
			this.radiusTR = Math.max(0, radius[1] ?? 0);
			this.radiusBR = Math.max(0, radius[2] ?? 0);
			this.radiusBL = Math.max(0, radius[3] ?? 0);
		}
		return this;
	}
	setPixelStep(step) {
		this.pixelStep = Math.max(0, step);
		return this;
	}
	setOpenSide(side) {
		this.openSide = side === "left" ? 1 : side === "right" ? -1 : 0;
		return this;
	}
	setTopGlint(height, color = this.topGlintColor, alpha = 1) {
		this.topGlintHeight = Math.max(0, height);
		this.topGlintColor = color & HEX_MASK;
		this.topGlintAlpha = Math.max(0, Math.min(1, alpha));
		return this;
	}
	setPanelStyle(style) {
		if (style.fillColor !== void 0) this.fillColor = style.fillColor & HEX_MASK;
		if (style.fillAlpha !== void 0) this.fillAlpha = style.fillAlpha;
		if (style.borderColor !== void 0) this.borderColor = style.borderColor & HEX_MASK;
		if (style.borderAlpha !== void 0) this.borderAlpha = style.borderAlpha;
		if (style.borderWidth !== void 0) this.borderWidth = Math.max(0, style.borderWidth);
		if (style.radius !== void 0) this.setRadius(style.radius);
		if (style.pixelStep !== void 0) this.pixelStep = Math.max(0, style.pixelStep);
		if (style.openSide !== void 0) this.setOpenSide(style.openSide);
		if (style.topGlintColor !== void 0) this.topGlintColor = style.topGlintColor & HEX_MASK;
		if (style.topGlintAlpha !== void 0) this.topGlintAlpha = Math.max(0, Math.min(1, style.topGlintAlpha));
		if (style.topGlintHeight !== void 0) this.topGlintHeight = Math.max(0, style.topGlintHeight);
		return this;
	}
};
/**
* GPU Multi-channel + True Signed Distance Field (MTSDF) vector icon display object.
* Batched by `MsdfIconBatcher` on WebGL with arbitrary tint + optional true-SDF outline, and mirrored via `Path2D`
* on Canvas2D. Resolution-independent from 10 px to 256 px across 1x/2x/3x DPR.
*/
var MsdfIconObject = class extends DisplayObject {
	texture;
	u0 = 0;
	v0 = 0;
	u1 = 1;
	v1 = 1;
	padRatio = 0;
	rangeUnits = 3.5;
	viewSize = 24;
	fillColor;
	fillAlpha;
	outlineColor;
	outlineAlpha;
	outlineWidth;
	svgPath;
	constructor(scene, x, y, size, config = {}) {
		super(scene, "MsdfIcon");
		this.originX = 0;
		this.originY = 0;
		this.x = x;
		this.y = y;
		const s = Math.max(0, size);
		this.width = s;
		this.height = s;
		this.texture = scene.textures.get(config.textureKey ?? "__DEFAULT");
		this.fillColor = (config.fillColor ?? 0) & HEX_MASK;
		this.fillAlpha = config.fillAlpha ?? 1;
		this.outlineColor = (config.outlineColor ?? 0xffffff) & HEX_MASK;
		this.outlineAlpha = config.outlineAlpha ?? 1;
		this.outlineWidth = Math.max(0, config.outlineWidth ?? 0);
		this.svgPath = config.svgPath ?? null;
		if (config.col !== void 0 && config.row !== void 0) this.setCell(config.col, config.row, config.cols ?? 8, config.rows ?? 4, config.cellSize ?? 32, config.viewSize ?? 24, config.margin ?? 2, config.pxRange ?? 4);
	}
	setTexture(key) {
		this.texture = this.scene.textures.get(key);
		return this;
	}
	/**
	* Bind an MTSDF atlas cell `(col, row)` with exact half-texel UV inset so bilinear sampling never bleeds from
	* neighboring cells, while expanding the quad symmetrically to cover the full padded SDF field.
	*/
	setCell(col, row, cols = 8, rows = 4, cellSize = 32, viewSize = 24, margin = 2, pxRange = 4) {
		const atlasW = Math.max(1, cols * cellSize);
		const atlasH = Math.max(1, rows * cellSize);
		this.u0 = (col * cellSize + .5) / atlasW;
		this.v0 = (row * cellSize + .5) / atlasH;
		this.u1 = ((col + 1) * cellSize - .5) / atlasW;
		this.v1 = ((row + 1) * cellSize - .5) / atlasH;
		const unitsPerTexel = (viewSize + margin * 2) / Math.max(1, cellSize);
		const insetMargin = Math.max(0, margin - .5 * unitsPerTexel);
		this.viewSize = Math.max(1, viewSize);
		this.padRatio = insetMargin / this.viewSize;
		this.rangeUnits = Math.max(.001, pxRange * unitsPerTexel);
		return this;
	}
	setColor(color, alpha = this.fillAlpha) {
		this.fillColor = color & HEX_MASK;
		this.fillAlpha = alpha;
		return this;
	}
	setOutline(width, color = this.outlineColor, alpha = this.outlineAlpha) {
		this.outlineWidth = Math.max(0, width);
		this.outlineColor = color & HEX_MASK;
		this.outlineAlpha = alpha;
		return this;
	}
	setSvgPath(path) {
		this.svgPath = path;
		return this;
	}
};
let sharedMeasureCtx = null;
function getMeasureCtx(doc) {
	if (!sharedMeasureCtx) sharedMeasureCtx = doc.createElement("canvas").getContext("2d");
	return sharedMeasureCtx;
}
var TextObject = class extends DisplayObject {
	text = "";
	style;
	lineSpacing = 0;
	isCropped = false;
	cropX = 0;
	cropY = 0;
	cropW = 0;
	cropH = 0;
	frame = {
		width: 1,
		height: 1,
		cutWidth: 1,
		cutHeight: 1,
		source: { resolution: 1 }
	};
	canvas = null;
	ctx = null;
	glTex = null;
	glTexAllocW = 0;
	glTexAllocH = 0;
	glDirty = true;
	dirty = true;
	lines = [];
	ascent = 12;
	lineH = 16;
	constructor(scene, x, y, text, style = {}) {
		super(scene, "Text");
		this.originX = 0;
		this.originY = 0;
		this.x = x;
		this.y = y;
		const pad = style.padding;
		this.style = {
			fontFamily: style.fontFamily ?? "system-ui, sans-serif",
			fontSize: typeof style.fontSize === "number" ? `${style.fontSize}px` : style.fontSize ?? "14px",
			fontStyle: style.fontStyle ?? "",
			color: style.color ?? rgbToCss(0, 1),
			stroke: style.stroke ?? "",
			strokeThickness: style.strokeThickness ?? 0,
			shadow: style.shadow ? {
				offsetX: style.shadow.offsetX ?? 0,
				offsetY: style.shadow.offsetY ?? 0,
				color: style.shadow.color ?? "rgba(0, 0, 0, 0.7)",
				blur: style.shadow.blur ?? 0,
				stroke: style.shadow.stroke ?? true,
				fill: style.shadow.fill ?? true
			} : null,
			backgroundColor: style.backgroundColor ?? null,
			padding: {
				left: pad?.left ?? pad?.x ?? 0,
				right: pad?.right ?? pad?.x ?? 0,
				top: pad?.top ?? pad?.y ?? 0,
				bottom: pad?.bottom ?? pad?.y ?? 0
			},
			align: style.align ?? "left",
			resolution: style.resolution ?? 1,
			metrics: style.metrics ?? null
		};
		this.lineSpacing = style.lineSpacing ?? 0;
		this.frame.source.resolution = this.style.resolution;
		this.setText(text);
	}
	cssFont() {
		const s = this.style;
		return `${s.fontStyle ? s.fontStyle + " " : ""}${s.fontSize} ${s.fontFamily}`;
	}
	recomputeMetrics() {
		const s = this.style;
		const res = s.resolution || 1;
		this.frame.source.resolution = res;
		if (!this.text) {
			this.lines = [];
			this.width = 0;
			this.height = 0;
			this.frame.width = this.frame.cutWidth = 1;
			this.frame.height = this.frame.cutHeight = 1;
			this.dirty = true;
			return;
		}
		const lines = this.text.split("\n");
		this.lines = lines;
		const mctx = getMeasureCtx(this.scene.doc);
		mctx.font = this.cssFont();
		let maxW = 0;
		for (let i = 0; i < lines.length; i++) {
			const w = mctx.measureText(lines[i]).width;
			if (w > maxW) maxW = w;
		}
		if (s.metrics) {
			this.ascent = s.metrics.ascent;
			this.lineH = s.metrics.fontSize;
		} else {
			const px = parseFloat(s.fontSize) || 14;
			mctx.textBaseline = "alphabetic";
			const tm = mctx.measureText("Mg中");
			const asc = Math.ceil(tm.fontBoundingBoxAscent ?? tm.actualBoundingBoxAscent ?? px * .85);
			const desc = Math.ceil(tm.fontBoundingBoxDescent ?? tm.actualBoundingBoxDescent ?? px * .25);
			this.ascent = asc;
			this.lineH = asc + desc;
		}
		const stroke = s.strokeThickness || 0;
		const sh = s.shadow;
		const shBlur = sh ? Math.max(0, sh.blur) : 0;
		const shOx = sh ? sh.offsetX : 0;
		const shOy = sh ? sh.offsetY : 0;
		const shLeft = sh ? Math.ceil(Math.max(0, shBlur - shOx)) : 0;
		const shRight = sh ? Math.ceil(Math.max(0, shBlur + shOx)) : 0;
		const shTop = sh ? Math.ceil(Math.max(0, shBlur - shOy)) : 0;
		const shBottom = sh ? Math.ceil(Math.max(0, shBlur + shOy)) : 0;
		const w = Math.ceil(maxW + stroke + s.padding.left + s.padding.right + shLeft + shRight);
		const h = Math.ceil(lines.length * this.lineH + Math.max(0, lines.length - 1) * this.lineSpacing + stroke + s.padding.top + s.padding.bottom + shTop + shBottom);
		this.width = w;
		this.height = h;
		this.frame.width = this.frame.cutWidth = Math.max(1, Math.ceil(w * res));
		this.frame.height = this.frame.cutHeight = Math.max(1, Math.ceil(h * res));
		if (!this.customOrigin) {
			this._displayOriginX = w * this.originX;
			this._displayOriginY = h * this.originY;
		}
		this.dirty = true;
	}
	setText(value) {
		const next = Array.isArray(value) ? value.join("\n") : String(value ?? "");
		if (next === this.text && !this.dirty) return this;
		this.text = next;
		this.recomputeMetrics();
		return this;
	}
	setStyle(style) {
		const s = this.style;
		if (style.fontFamily !== void 0) s.fontFamily = style.fontFamily;
		if (style.fontSize !== void 0) s.fontSize = typeof style.fontSize === "number" ? `${style.fontSize}px` : style.fontSize;
		if (style.fontStyle !== void 0) s.fontStyle = style.fontStyle;
		if (style.color !== void 0) s.color = style.color;
		if (style.stroke !== void 0) s.stroke = style.stroke;
		if (style.strokeThickness !== void 0) s.strokeThickness = style.strokeThickness;
		if (style.shadow !== void 0) s.shadow = style.shadow ? {
			offsetX: style.shadow.offsetX ?? 0,
			offsetY: style.shadow.offsetY ?? 0,
			color: style.shadow.color ?? "rgba(0, 0, 0, 0.7)",
			blur: style.shadow.blur ?? 0,
			stroke: style.shadow.stroke ?? true,
			fill: style.shadow.fill ?? true
		} : null;
		if (style.backgroundColor !== void 0) s.backgroundColor = style.backgroundColor;
		if (style.padding !== void 0) {
			s.padding.left = style.padding.left ?? style.padding.x ?? 0;
			s.padding.right = style.padding.right ?? style.padding.x ?? 0;
			s.padding.top = style.padding.top ?? style.padding.y ?? 0;
			s.padding.bottom = style.padding.bottom ?? style.padding.y ?? 0;
		}
		if (style.align !== void 0) s.align = style.align;
		if (style.resolution !== void 0) s.resolution = style.resolution;
		if (style.lineSpacing !== void 0) this.lineSpacing = style.lineSpacing;
		if (style.metrics !== void 0) s.metrics = style.metrics;
		else if (style.fontSize !== void 0 || style.fontFamily !== void 0 || style.fontStyle !== void 0) s.metrics = null;
		this.recomputeMetrics();
		return this;
	}
	setColor(color) {
		if (this.style.color !== color) {
			this.style.color = color;
			this.dirty = true;
		}
		return this;
	}
	setStroke(color, thickness) {
		this.style.stroke = color;
		this.style.strokeThickness = thickness;
		this.recomputeMetrics();
		return this;
	}
	setShadow(offsetX = 0, offsetY = 0, color = "rgba(0, 0, 0, 0.7)", blur = 0, shadowStroke = true, shadowFill = true) {
		if (!offsetX && !offsetY && !blur) this.style.shadow = null;
		else this.style.shadow = {
			offsetX,
			offsetY,
			color,
			blur,
			stroke: shadowStroke,
			fill: shadowFill
		};
		this.recomputeMetrics();
		return this;
	}
	setFontSize(size) {
		const next = typeof size === "number" ? `${size}px` : size;
		if (this.style.fontSize !== next) {
			this.style.fontSize = next;
			this.style.metrics = null;
			this.recomputeMetrics();
		}
		return this;
	}
	setLineSpacing(v) {
		if (this.lineSpacing !== v) {
			this.lineSpacing = v;
			this.recomputeMetrics();
		}
		return this;
	}
	setAlign(align) {
		if (this.style.align !== align) {
			this.style.align = align;
			this.dirty = true;
		}
		return this;
	}
	setResolution(res) {
		const r = res > 0 ? res : 1;
		if (this.style.resolution !== r) {
			this.style.resolution = r;
			this.recomputeMetrics();
		}
		return this;
	}
	setCrop(x, y, w, h) {
		if (x === void 0 || y === void 0 || w === void 0 || h === void 0) {
			this.isCropped = false;
			this.cropX = this.cropY = this.cropW = this.cropH = 0;
		} else {
			this.isCropped = true;
			this.cropX = x;
			this.cropY = y;
			this.cropW = Math.max(0, w);
			this.cropH = Math.max(0, h);
		}
		return this;
	}
	/** Lazily paint the 2D backing canvas only when visible & rendered. */
	ensureCanvas() {
		if (!this.text || this.width <= 0 || this.height <= 0) return null;
		if (!this.dirty && this.canvas) return this.canvas;
		this.dirty = false;
		const cw = this.frame.width;
		const ch = this.frame.height;
		if (!this.canvas) {
			this.canvas = this.scene.doc.createElement("canvas");
			this.ctx = this.canvas.getContext("2d", { willReadFrequently: true });
		}
		if (!this.ctx) return null;
		if (this.canvas.width !== cw || this.canvas.height !== ch) {
			this.canvas.width = cw;
			this.canvas.height = ch;
		} else this.ctx.clearRect(0, 0, cw, ch);
		const g = this.ctx;
		const s = this.style;
		const res = s.resolution || 1;
		const stroke = s.strokeThickness || 0;
		g.save();
		g.scale(res, res);
		if (s.backgroundColor) {
			g.fillStyle = s.backgroundColor;
			g.fillRect(0, 0, this.width, this.height);
		}
		g.font = this.cssFont();
		g.textBaseline = "alphabetic";
		g.textAlign = s.align;
		g.lineJoin = "round";
		g.lineCap = "round";
		g.miterLimit = 2;
		const sh = s.shadow;
		const shBlur = sh ? Math.max(0, sh.blur) : 0;
		const shOx = sh ? sh.offsetX : 0;
		const shOy = sh ? sh.offsetY : 0;
		const shLeft = sh ? Math.ceil(Math.max(0, shBlur - shOx)) : 0;
		const shRight = sh ? Math.ceil(Math.max(0, shBlur + shOx)) : 0;
		const shTop = sh ? Math.ceil(Math.max(0, shBlur - shOy)) : 0;
		const innerW = this.width - s.padding.left - s.padding.right - stroke - shLeft - shRight;
		const baseX = s.align === "center" ? shLeft + s.padding.left + stroke * .5 + innerW * .5 : s.align === "right" ? this.width - shRight - s.padding.right - stroke * .5 : shLeft + s.padding.left + stroke * .5;
		let baseY = shTop + s.padding.top + stroke * .5 + this.ascent;
		const stepY = this.lineH + this.lineSpacing;
		for (let i = 0; i < this.lines.length; i++) {
			const line = this.lines[i];
			if (stroke > 0 && s.stroke) {
				if (sh && sh.stroke) {
					g.shadowColor = sh.color;
					g.shadowBlur = shBlur * res;
					g.shadowOffsetX = shOx * res;
					g.shadowOffsetY = shOy * res;
				}
				g.strokeStyle = s.stroke;
				g.lineWidth = stroke;
				g.strokeText(line, baseX, baseY);
				if (sh) {
					g.shadowColor = "rgba(0, 0, 0, 0)";
					g.shadowBlur = 0;
					g.shadowOffsetX = 0;
					g.shadowOffsetY = 0;
				}
			}
			if (sh && sh.fill && !(stroke > 0 && s.stroke && sh.stroke)) {
				g.shadowColor = sh.color;
				g.shadowBlur = shBlur * res;
				g.shadowOffsetX = shOx * res;
				g.shadowOffsetY = shOy * res;
			}
			g.fillStyle = s.color;
			g.fillText(line, baseX, baseY);
			if (sh) {
				g.shadowColor = "rgba(0, 0, 0, 0)";
				g.shadowBlur = 0;
				g.shadowOffsetX = 0;
				g.shadowOffsetY = 0;
			}
			baseY += stepY;
		}
		g.restore();
		this.glDirty = true;
		return this.canvas;
	}
	/** Called by the WebGL2 renderer to obtain/update the cached WebGLTexture for this Text.
	*  Performs zero GL calls on clean frames; when uploading, binds via `onBindSlot0` so renderer state cache stays exact. */
	ensureGlTexture(gl, onBindSlot0) {
		const cv = this.ensureCanvas();
		if (!cv) return null;
		if (!this.glTex) {
			this.glTex = gl.createTexture();
			this.glTexAllocW = 0;
			this.glTexAllocH = 0;
			this.glDirty = true;
		}
		if (!this.glTex) return null;
		if (this.glDirty || this.glTexAllocW !== cv.width || this.glTexAllocH !== cv.height) {
			if (onBindSlot0) onBindSlot0(this.glTex);
			else {
				gl.activeTexture(gl.TEXTURE0);
				gl.bindTexture(gl.TEXTURE_2D, this.glTex);
			}
			gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
			gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
			if (this.glTexAllocW === cv.width && this.glTexAllocH === cv.height) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, cv);
			else {
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
				gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
				this.glTexAllocW = cv.width;
				this.glTexAllocH = cv.height;
			}
			gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
			this.glDirty = false;
		}
		return this.glTex;
	}
	invalidateGl() {
		this.glTex = null;
		this.glTexAllocW = 0;
		this.glTexAllocH = 0;
		this.glDirty = true;
	}
	destroy(fromScene) {
		if (this.glTex) {
			try {
				const gl = this.scene.renderer?.gl;
				if (gl && !this.scene.renderer.contextLost) gl.deleteTexture(this.glTex);
			} catch {}
			this.glTex = null;
		}
		this.canvas = null;
		this.ctx = null;
		super.destroy(fromScene);
	}
};
var Graphics = class extends DisplayObject {
	ops = /* @__PURE__ */ new Uint8Array(64);
	nums = /* @__PURE__ */ new Float64Array(256);
	opLen = 0;
	numLen = 0;
	/** Monotonic geometry revision bumped on every clear/draw op so WebGL can cache static tessellation meshes. */
	version = 0;
	/** True when curved SDF-capable primitives (`fillCircle`, `strokeCircle`, `fillRoundedRect`, `strokeRoundedRect`) are recorded. */
	_hasSdfShapes = false;
	/** True when arbitrary polygons, lines, arcs, or eccentric ellipses requiring polygon tessellation are recorded. */
	_hasNonSdfOps = false;
	/** Renderer-owned tessellated local-space mesh cache (opaque to user code). */
	_glCache = null;
	/** Canvas2D retained `Path2D` cache keyed by `version` (opaque to user code). */
	_c2dCache = null;
	/** Last filled rectangle bounds (used O(1) by `Pane` and `ScrollList` rect clip masks). */
	maskRect = null;
	constructor(scene) {
		super(scene, "Graphics");
		this.originX = 0;
		this.originY = 0;
	}
	pushOp(op, nCount) {
		if (this.opLen >= this.ops.length) {
			const next = new Uint8Array(this.ops.length * 2);
			next.set(this.ops);
			this.ops = next;
		}
		const base = this.numLen;
		if (base + nCount > this.nums.length) {
			let cap = this.nums.length * 2;
			while (cap < base + nCount) cap *= 2;
			const next = new Float64Array(cap);
			next.set(this.nums);
			this.nums = next;
		}
		this.ops[this.opLen++] = op;
		this.numLen = base + nCount;
		this.version++;
		return base;
	}
	clear() {
		if (this.opLen !== 0 || this.numLen !== 0 || this.maskRect !== null) {
			this.opLen = 0;
			this.numLen = 0;
			this._hasSdfShapes = false;
			this._hasNonSdfOps = false;
			this.maskRect = null;
			this.version++;
		}
		return this;
	}
	save() {
		this.pushOp(22, 0);
		return this;
	}
	restore() {
		this.pushOp(23, 0);
		return this;
	}
	fillStyle(color, alpha = 1) {
		const i = this.pushOp(1, 2);
		this.nums[i] = color & HEX_MASK;
		this.nums[i + 1] = alpha;
		return this;
	}
	lineStyle(lineWidth, color, alpha = 1) {
		const i = this.pushOp(2, 3);
		this.nums[i] = lineWidth;
		this.nums[i + 1] = color & HEX_MASK;
		this.nums[i + 2] = alpha;
		return this;
	}
	fillRect(x, y, w, h) {
		const i = this.pushOp(3, 4);
		this.nums[i] = x;
		this.nums[i + 1] = y;
		this.nums[i + 2] = w;
		this.nums[i + 3] = h;
		if (!this.maskRect) this.maskRect = {
			x,
			y,
			w,
			h
		};
		else {
			this.maskRect.x = x;
			this.maskRect.y = y;
			this.maskRect.w = w;
			this.maskRect.h = h;
		}
		return this;
	}
	strokeRect(x, y, w, h) {
		const i = this.pushOp(4, 4);
		this.nums[i] = x;
		this.nums[i + 1] = y;
		this.nums[i + 2] = w;
		this.nums[i + 3] = h;
		return this;
	}
	fillRoundedRect(x, y, w, h, radius = 8) {
		const r = typeof radius === "number" ? radius : radius.tl ?? radius.tr ?? 8;
		this._hasSdfShapes = true;
		const i = this.pushOp(5, 5);
		this.nums[i] = x;
		this.nums[i + 1] = y;
		this.nums[i + 2] = w;
		this.nums[i + 3] = h;
		this.nums[i + 4] = r;
		return this;
	}
	strokeRoundedRect(x, y, w, h, radius = 8) {
		const r = typeof radius === "number" ? radius : radius.tl ?? radius.tr ?? 8;
		this._hasSdfShapes = true;
		const i = this.pushOp(6, 5);
		this.nums[i] = x;
		this.nums[i + 1] = y;
		this.nums[i + 2] = w;
		this.nums[i + 3] = h;
		this.nums[i + 4] = r;
		return this;
	}
	fillCircle(x, y, r) {
		this._hasSdfShapes = true;
		const i = this.pushOp(7, 3);
		this.nums[i] = x;
		this.nums[i + 1] = y;
		this.nums[i + 2] = r;
		return this;
	}
	strokeCircle(x, y, r) {
		this._hasSdfShapes = true;
		const i = this.pushOp(8, 3);
		this.nums[i] = x;
		this.nums[i + 1] = y;
		this.nums[i + 2] = r;
		return this;
	}
	fillEllipse(x, y, width, height) {
		if (Math.abs(width - height) <= 1e-4) this._hasSdfShapes = true;
		else this._hasNonSdfOps = true;
		const i = this.pushOp(9, 4);
		this.nums[i] = x;
		this.nums[i + 1] = y;
		this.nums[i + 2] = width;
		this.nums[i + 3] = height;
		return this;
	}
	strokeEllipse(x, y, width, height) {
		if (Math.abs(width - height) <= 1e-4) this._hasSdfShapes = true;
		else this._hasNonSdfOps = true;
		const i = this.pushOp(10, 4);
		this.nums[i] = x;
		this.nums[i + 1] = y;
		this.nums[i + 2] = width;
		this.nums[i + 3] = height;
		return this;
	}
	fillTriangle(x0, y0, x1, y1, x2, y2) {
		this._hasNonSdfOps = true;
		const i = this.pushOp(11, 6);
		this.nums[i] = x0;
		this.nums[i + 1] = y0;
		this.nums[i + 2] = x1;
		this.nums[i + 3] = y1;
		this.nums[i + 4] = x2;
		this.nums[i + 5] = y2;
		return this;
	}
	strokeTriangle(x0, y0, x1, y1, x2, y2) {
		this._hasNonSdfOps = true;
		const i = this.pushOp(12, 6);
		this.nums[i] = x0;
		this.nums[i + 1] = y0;
		this.nums[i + 2] = x1;
		this.nums[i + 3] = y1;
		this.nums[i + 4] = x2;
		this.nums[i + 5] = y2;
		return this;
	}
	lineBetween(x1, y1, x2, y2) {
		this._hasNonSdfOps = true;
		const i = this.pushOp(13, 4);
		this.nums[i] = x1;
		this.nums[i + 1] = y1;
		this.nums[i + 2] = x2;
		this.nums[i + 3] = y2;
		return this;
	}
	beginPath() {
		this._hasNonSdfOps = true;
		this.pushOp(14, 0);
		return this;
	}
	moveTo(x, y) {
		this._hasNonSdfOps = true;
		const i = this.pushOp(15, 2);
		this.nums[i] = x;
		this.nums[i + 1] = y;
		return this;
	}
	lineTo(x, y) {
		this._hasNonSdfOps = true;
		const i = this.pushOp(16, 2);
		this.nums[i] = x;
		this.nums[i + 1] = y;
		return this;
	}
	arc(x, y, r, startAngle, endAngle, anticlockwise = false) {
		this._hasNonSdfOps = true;
		const i = this.pushOp(17, 6);
		this.nums[i] = x;
		this.nums[i + 1] = y;
		this.nums[i + 2] = r;
		this.nums[i + 3] = startAngle;
		this.nums[i + 4] = endAngle;
		this.nums[i + 5] = anticlockwise ? 1 : 0;
		return this;
	}
	slice(x, y, r, startAngle, endAngle, anticlockwise = false) {
		this._hasNonSdfOps = true;
		const i = this.pushOp(18, 6);
		this.nums[i] = x;
		this.nums[i + 1] = y;
		this.nums[i + 2] = r;
		this.nums[i + 3] = startAngle;
		this.nums[i + 4] = endAngle;
		this.nums[i + 5] = anticlockwise ? 1 : 0;
		return this;
	}
	closePath() {
		this.pushOp(19, 0);
		return this;
	}
	fillPath() {
		this.pushOp(20, 0);
		return this;
	}
	strokePath() {
		this.pushOp(21, 0);
		return this;
	}
	fill() {
		return this.fillPath();
	}
	stroke() {
		return this.strokePath();
	}
	fillPoints(points, closeShape = false, closePath = false) {
		if (points.length < 3) return this;
		this.beginPath();
		this.moveTo(points[0].x, points[0].y);
		for (let i = 1; i < points.length; i++) this.lineTo(points[i].x, points[i].y);
		if (closeShape || closePath) this.closePath();
		return this.fillPath();
	}
	strokePoints(points, closeShape = false, closePath = false) {
		if (points.length < 2) return this;
		this.beginPath();
		this.moveTo(points[0].x, points[0].y);
		for (let i = 1; i < points.length; i++) this.lineTo(points[i].x, points[i].y);
		if (closeShape || closePath) this.closePath();
		return this.strokePath();
	}
	createGeometryMask() {
		return {
			graphics: this,
			active: true
		};
	}
	destroy(fromScene) {
		this._glCache = null;
		this._c2dCache = null;
		super.destroy(fromScene);
	}
};
var BlitterObject = class extends DisplayObject {
	texture;
	children = { list: [] };
	constructor(scene, x, y, key) {
		super(scene, "Blitter");
		this.originX = 0;
		this.originY = 0;
		this.x = x;
		this.y = y;
		this.texture = scene.textures.get(key);
	}
	create(x, y, frame) {
		const bob = {
			x,
			y,
			visible: true,
			alpha: 1,
			frame: this.texture.get(frame)
		};
		this.children.list.push(bob);
		return bob;
	}
	destroy(fromScene) {
		this.children.list.length = 0;
		super.destroy(fromScene);
	}
};
var Container = class extends DisplayObject {
	list = [];
	clipMask = null;
	filters = null;
	hasZOrder = false;
	zDirty = false;
	sortedBuf = null;
	constructor(scene, x = 0, y = 0, children) {
		super(scene, "Container");
		this.originX = 0;
		this.originY = 0;
		this.x = x;
		this.y = y;
		if (children?.length) this.add(children);
	}
	_markZDirty(nonZero) {
		if (nonZero) this.hasZOrder = true;
		this.zDirty = true;
	}
	/** Children in render order: O(1) direct `list` when all zIndex === 0, else cached stable sort by `zIndex`. */
	sortedChildren() {
		if (!this.hasZOrder) return this.list;
		if (this.zDirty || !this.sortedBuf) {
			this.zDirty = false;
			const src = this.list;
			let anyNonZero = false;
			for (let i = 0; i < src.length; i++) if (src[i].zIndex !== 0) {
				anyNonZero = true;
				break;
			}
			if (!anyNonZero) {
				this.hasZOrder = false;
				this.sortedBuf = null;
				return src;
			}
			const buf = this.sortedBuf ?? (this.sortedBuf = []);
			buf.length = src.length;
			for (let i = 0; i < src.length; i++) buf[i] = src[i];
			buf.sort((a, b) => a.zIndex - b.zIndex);
		}
		return this.sortedBuf;
	}
	add(child) {
		if (Array.isArray(child)) for (let i = 0; i < child.length; i++) this.addOne(child[i]);
		else if (child) this.addOne(child);
		return this;
	}
	addOne(child) {
		if (child === this) return;
		if (child.parentContainer === this) return;
		if (child.parentContainer) child.parentContainer.remove(child);
		else this.scene._displayList.remove(child);
		child.parentContainer = this;
		this.list.push(child);
		if (child.zIndex !== 0) this.hasZOrder = true;
		if (this.hasZOrder) this.zDirty = true;
	}
	/** Insert `child` at `index` in `this.list` (clamped to `[0, list.length]`). Moves in-place if already in this container. */
	addAt(child, index) {
		if (!child || child === this) return this;
		const clamped = Math.max(0, Math.min(Math.round(index), this.list.length));
		if (child.parentContainer === this) return this.moveTo(child, Math.min(clamped, Math.max(0, this.list.length - 1)));
		if (child.parentContainer) child.parentContainer.remove(child);
		else this.scene._displayList.remove(child);
		child.parentContainer = this;
		this.list.splice(Math.min(clamped, this.list.length), 0, child);
		if (child.zIndex !== 0) this.hasZOrder = true;
		if (this.hasZOrder) this.zDirty = true;
		return this;
	}
	/** Move an existing child of this container to `index` in `this.list` (clamped to `[0, list.length - 1]`). */
	moveTo(child, index) {
		const cur = this.list.indexOf(child);
		if (cur < 0) return this;
		const target = Math.max(0, Math.min(Math.round(index), this.list.length - 1));
		if (cur === target) return this;
		this.list.splice(cur, 1);
		this.list.splice(target, 0, child);
		if (this.hasZOrder) this.zDirty = true;
		return this;
	}
	remove(child) {
		const i = this.list.indexOf(child);
		if (i >= 0) {
			this.list.splice(i, 1);
			child.parentContainer = null;
			if (this.hasZOrder) this.zDirty = true;
		}
		return this;
	}
	getIndex(child) {
		return this.list.indexOf(child);
	}
	sendToBack(child) {
		const i = this.list.indexOf(child);
		if (i > 0) {
			this.list.splice(i, 1);
			this.list.unshift(child);
			if (this.hasZOrder) this.zDirty = true;
		}
		return this;
	}
	bringToTop(child) {
		const i = this.list.indexOf(child);
		if (i >= 0 && i < this.list.length - 1) {
			this.list.splice(i, 1);
			this.list.push(child);
			if (this.hasZOrder) this.zDirty = true;
		}
		return this;
	}
	setMask(mask) {
		this.clipMask = mask;
		return this;
	}
	clearMask() {
		this.clipMask = null;
		return this;
	}
	/** Zero-FBO compatibility hook for `Pane` & `ScrollList` (clips via hardware `gl.SCISSOR_TEST`). */
	enableFilters() {
		if (!this.filters) this.filters = { external: { addMask: (maskG) => {
			const m = {
				graphics: maskG,
				active: true
			};
			this.clipMask = m;
			return m;
		} } };
		return this;
	}
	destroy(destroyChildren = true) {
		if (!this.active) return;
		if (destroyChildren) {
			const snap = this.list.slice();
			this.list.length = 0;
			for (let i = snap.length - 1; i >= 0; i--) {
				snap[i].parentContainer = null;
				snap[i].destroy(true);
			}
		} else {
			for (let i = 0; i < this.list.length; i++) this.list[i].parentContainer = null;
			this.list.length = 0;
		}
		this.clipMask = null;
		this.filters = null;
		this.sortedBuf = null;
		this.hasZOrder = false;
		this.zDirty = false;
		super.destroy(destroyChildren);
	}
};
var CustomPassObject = class extends DisplayObject {
	onRender;
	restoreState;
	constructor(scene, onRender, options) {
		super(scene, "CustomPass");
		this.onRender = onRender;
		this.restoreState = options?.restoreState !== false;
		this._isCrowdInstanced = true;
	}
};
/**
* High-throughput SoA instanced sprite/quad batch (`scene.add.instancedBatch(key, maxCount)`).
* Consumes `SoaWorld` `Float32Array` columns directly: renders via hardware `drawElementsInstanced`
* in WebGL2, instanced storage/vertex buffer in WebGPU, and zero-alloc loop in Canvas2D / Headless Node.
*/
var InstancedBatchObject = class extends DisplayObject {
	texture;
	defaultFrame;
	maxCount;
	columns = null;
	/** Renderer-owned GPU instance buffer cache (opaque to user code). */
	_gpuCache = null;
	constructor(scene, key, maxCount = 1024, frame) {
		super(scene, "InstancedBatch");
		this.maxCount = Math.max(1, Math.floor(maxCount));
		this.originX = .5;
		this.originY = .5;
		this.setTexture(key, frame);
	}
	setTexture(key, frame) {
		this.texture = this.scene.textures.get(key);
		this.defaultFrame = this.texture.get(frame);
		this.width = this.defaultFrame.width;
		this.height = this.defaultFrame.height;
		return this;
	}
	/** Bind or update the SoA column views read on each render pass (zero copying on caller side). */
	setColumns(columns) {
		this.columns = columns;
		return this;
	}
	destroy(fromScene) {
		if (this._gpuCache && typeof this._gpuCache.destroy === "function") try {
			this._gpuCache.destroy();
		} catch {}
		this._gpuCache = null;
		this.columns = null;
		super.destroy(fromScene);
	}
};
/**
* Zero-texture GPU analytical SDF shape batch (`scene.add.shapeBatch(maxCount, defaults?)`).
* Renders thousands of dynamic circles, rings, pills, capsules, shadows, health bars, or rounded rects
* directly from `SoaWorld` `Float32Array` / `Uint32Array` columns — 1 analytical SDF quad (2 tris) per shape
* on WebGL2 & WebGPU with zero sprite atlas baking and zero CPU polygon triangulation.
*/
var ShapeBatchObject = class extends DisplayObject {
	maxCount;
	defaultWidth;
	defaultHeight;
	defaultRadius;
	defaultFillColor;
	defaultFillAlpha;
	defaultBorderColor;
	defaultBorderAlpha;
	defaultBorderWidth;
	pixelStep;
	columns = null;
	constructor(scene, maxCount = 1024, defaults = {}) {
		super(scene, "ShapeBatch");
		this.maxCount = Math.max(1, Math.floor(maxCount));
		this.originX = .5;
		this.originY = .5;
		const w = defaults.width ?? 12;
		const h = defaults.height ?? w;
		this.defaultWidth = w;
		this.defaultHeight = h;
		this.defaultRadius = defaults.radius ?? Math.min(w, h) * .5;
		this.defaultFillColor = (defaults.fillColor ?? 0xffffff) & HEX_MASK;
		this.defaultFillAlpha = defaults.fillAlpha ?? 1;
		this.defaultBorderColor = (defaults.borderColor ?? 0) & HEX_MASK;
		this.defaultBorderAlpha = defaults.borderAlpha ?? 1;
		this.defaultBorderWidth = defaults.borderWidth ?? 0;
		this.pixelStep = defaults.pixelStep ?? 0;
	}
	/** Bind or update the SoA column views read on each render pass (zero copying on caller side). */
	setColumns(columns) {
		this.columns = columns;
		return this;
	}
	destroy(fromScene) {
		this.columns = null;
		super.destroy(fromScene);
	}
};
const STREAM_CIURA_GAPS = [
	701,
	301,
	132,
	57,
	23,
	10,
	4,
	1
];
/**
* Stateless per-frame immediate-mode sprite batch (`scene.drawStream(textureKey)` or `scene.add.drawStream(...)`).
* Submits thousands of transient drops, projectiles, grass tufts, or minimap markers in 1 GPU instanced draw call
* across WebGPU, WebGL2, and Canvas2D with zero retained `DisplayObject` allocations!
*/
var DrawStreamObject = class extends InstancedBatchObject {
	autoReset;
	depthSort;
	cap;
	curCount = 0;
	depthDirty = false;
	colX;
	colY;
	colSx;
	colSy;
	colRot;
	colAlpha;
	colTint;
	colFrame;
	colDepth;
	colOrder;
	liveColumns;
	detachEvents;
	constructor(scene, key, options = {}) {
		const initCap = Math.max(16, Math.floor(options.initialCapacity ?? 256));
		super(scene, key, initCap, options.defaultFrame);
		this.cap = initCap;
		this.autoReset = options.autoReset !== false;
		this.depthSort = Boolean(options.depthSort);
		if (options.depth !== void 0) this.setDepth(options.depth);
		if (options.blendMode !== void 0) this.setBlendMode(options.blendMode);
		if (options.scrollFactor !== void 0) this.setScrollFactor(options.scrollFactor, options.scrollFactor);
		this.colX = new Float32Array(initCap);
		this.colY = new Float32Array(initCap);
		this.colSx = new Float32Array(initCap);
		this.colSy = new Float32Array(initCap);
		this.colRot = new Float32Array(initCap);
		this.colAlpha = new Float32Array(initCap);
		this.colTint = new Uint32Array(initCap);
		this.colFrame = new Int32Array(initCap);
		this.colDepth = new Float32Array(initCap);
		this.colOrder = new Int32Array(initCap);
		this.liveColumns = {
			count: 0,
			x: this.colX,
			y: this.colY,
			scaleX: this.colSx,
			scaleY: this.colSy,
			rotation: this.colRot,
			alpha: this.colAlpha,
			tint: this.colTint,
			frameIndex: this.colFrame,
			order: null
		};
		this.setColumns(this.liveColumns);
		const ev = scene.events;
		if (ev) {
			const onPreUpdate = () => {
				if (this.autoReset) this.begin();
			};
			const onPreRender = () => {
				this.flushOrder();
			};
			ev.on("preupdate", onPreUpdate);
			ev.on("prerender", onPreRender);
			this.detachEvents = () => {
				ev.off("preupdate", onPreUpdate);
				ev.off("prerender", onPreRender);
			};
		} else this.detachEvents = null;
	}
	get count() {
		return this.curCount;
	}
	/** Reset write cursor to `0` for a fresh frame (zero memory freed or allocated). */
	begin() {
		this.curCount = 0;
		this.depthDirty = false;
		this.liveColumns.count = 0;
		this.liveColumns.order = null;
		return this;
	}
	ensureStreamCapacity(needed) {
		if (needed <= this.cap) return;
		let next = this.cap;
		while (next < needed) next *= 2;
		const growF32 = (src) => {
			const dst = new Float32Array(next);
			dst.set(src);
			return dst;
		};
		const growU32 = (src) => {
			const dst = new Uint32Array(next);
			dst.set(src);
			return dst;
		};
		const growI32 = (src) => {
			const dst = new Int32Array(next);
			dst.set(src);
			return dst;
		};
		this.colX = growF32(this.colX);
		this.colY = growF32(this.colY);
		this.colSx = growF32(this.colSx);
		this.colSy = growF32(this.colSy);
		this.colRot = growF32(this.colRot);
		this.colAlpha = growF32(this.colAlpha);
		this.colTint = growU32(this.colTint);
		this.colFrame = growI32(this.colFrame);
		this.colDepth = growF32(this.colDepth);
		this.colOrder = growI32(this.colOrder);
		this.cap = next;
		this.maxCount = next;
		this.liveColumns.x = this.colX;
		this.liveColumns.y = this.colY;
		this.liveColumns.scaleX = this.colSx;
		this.liveColumns.scaleY = this.colSy;
		this.liveColumns.rotation = this.colRot;
		this.liveColumns.alpha = this.colAlpha;
		this.liveColumns.tint = this.colTint;
		this.liveColumns.frameIndex = this.colFrame;
		if (this.liveColumns.order) this.liveColumns.order = this.colOrder;
	}
	/** Append a single sprite command in O(1) zero-GC typed-array writes; returns emitted instance index. */
	sprite(frame, x, y, opts) {
		const idx = this.curCount;
		this.ensureStreamCapacity(idx + 1);
		const sUniform = opts?.scale ?? 1;
		this.colX[idx] = x;
		this.colY[idx] = y;
		this.colSx[idx] = opts?.scaleX ?? sUniform;
		this.colSy[idx] = opts?.scaleY ?? sUniform;
		this.colRot[idx] = opts?.rotation ?? 0;
		this.colAlpha[idx] = opts?.alpha ?? 1;
		this.colTint[idx] = opts?.tint ?? 0xffffff;
		this.colFrame[idx] = this.texture.frameIdOf(frame);
		this.colDepth[idx] = opts?.depth ?? y;
		this.curCount = idx + 1;
		this.liveColumns.count = this.curCount;
		if (this.depthSort) this.depthDirty = true;
		return idx;
	}
	/** Reserve `count` contiguous instance slots for bulk SIMD / Worker `TypedArray.set()` fills! */
	writeBulk(count, writer) {
		const n = Math.max(0, Math.floor(count));
		if (n <= 0) return this.curCount;
		const offset = this.curCount;
		this.ensureStreamCapacity(offset + n);
		const defaultFid = this.texture.frameIdOf(this.defaultFrame.name);
		this.colSx.fill(1, offset, offset + n);
		this.colSy.fill(1, offset, offset + n);
		this.colRot.fill(0, offset, offset + n);
		this.colAlpha.fill(1, offset, offset + n);
		this.colTint.fill(WHITE_RGB, offset, offset + n);
		this.colFrame.fill(defaultFid, offset, offset + n);
		writer({
			x: this.colX,
			y: this.colY,
			scaleX: this.colSx,
			scaleY: this.colSy,
			rotation: this.colRot,
			alpha: this.colAlpha,
			tint: this.colTint,
			frameIndex: this.colFrame,
			depth: this.colDepth
		}, offset);
		this.curCount = offset + n;
		this.liveColumns.count = this.curCount;
		if (this.depthSort) this.depthDirty = true;
		return offset;
	}
	/** Materialize ascending `depth` painter's order in `columns.order` when `depthSort: true`. */
	flushOrder() {
		if (!this.depthSort) {
			this.liveColumns.order = null;
			return;
		}
		const n = this.curCount;
		if (n <= 1) {
			this.liveColumns.order = null;
			this.depthDirty = false;
			return;
		}
		if (!this.depthDirty && this.liveColumns.order === this.colOrder) return;
		const ord = this.colOrder;
		const dep = this.colDepth;
		for (let i = 0; i < n; i++) ord[i] = i;
		for (let gi = 0; gi < STREAM_CIURA_GAPS.length; gi++) {
			const gap = STREAM_CIURA_GAPS[gi];
			if (gap >= n) continue;
			for (let i = gap; i < n; i++) {
				const cur = ord[i];
				const curD = dep[cur];
				let j = i;
				while (j >= gap) {
					const prev = ord[j - gap];
					const prevD = dep[prev];
					if (prevD < curD || prevD === curD && prev < cur) break;
					ord[j] = prev;
					j -= gap;
				}
				ord[j] = cur;
			}
		}
		this.liveColumns.order = ord;
		this.depthDirty = false;
	}
	destroy(fromScene) {
		this.detachEvents?.();
		super.destroy(fromScene);
	}
};
export { TileSpriteObject as _, DisplayObject as a, ImageObject as c, NineSliceObject as d, PanelObject as f, TextObject as g, SpriteObject as h, DisplayList as i, InstancedBatchObject as l, ShapeBatchObject as m, Container as n, DrawStreamObject as o, RectangleObject as p, CustomPassObject as r, Graphics as s, BlitterObject as t, MsdfIconObject as u };
