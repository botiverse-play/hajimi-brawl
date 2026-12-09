import { _ as rgbToCss, a as EventEmitter, g as parseColor, m as createMatrix2D, o as FilterMode, p as WHITE_RGB, r as BlendModes, u as TintModes } from "./types-CXsCvp1p.js";
// src/camera.ts
var Camera = class {
	x = 0;
	y = 0;
	width;
	height;
	scrollX = 0;
	scrollY = 0;
	zoom = 1;
	/** Active device-pixel ratio applied via `configureHiDpi()` (`1` when unconfigured). */
	dpr = 1;
	alpha = 1;
	originX = .5;
	originY = .5;
	roundPixels = false;
	useBounds = false;
	boundsX = 0;
	boundsY = 0;
	boundsWidth = 0;
	boundsHeight = 0;
	backgroundColor;
	transparent;
	worldView = {
		x: 0,
		y: 0,
		width: 0,
		height: 0,
		right: 0,
		bottom: 0
	};
	matrixCombined = createMatrix2D();
	followTarget = null;
	followLerpX = 1;
	followLerpY = 1;
	followOffsetX = 0;
	followOffsetY = 0;
	deadzoneW = 0;
	deadzoneH = 0;
	constructor(width, height, transparent = false, backgroundColor) {
		this.width = Math.max(1, width);
		this.height = Math.max(1, height);
		this.transparent = transparent;
		this.backgroundColor = backgroundColor !== void 0 ? parseColor(backgroundColor, transparent ? 0 : 1) : {
			r: 0,
			g: 0,
			b: 0,
			a: transparent ? 0 : 1
		};
		this.syncMetrics();
	}
	get displayWidth() {
		return this.width / (this.zoom || 1);
	}
	get displayHeight() {
		return this.height / (this.zoom || 1);
	}
	setBackgroundColor(color) {
		this.backgroundColor = parseColor(color, 1);
		this.transparent = this.backgroundColor.a <= 0;
		return this;
	}
	setRoundPixels(v) {
		this.roundPixels = !!v;
		return this;
	}
	setOrigin(x = .5, y = x) {
		this.originX = x;
		this.originY = y;
		this.syncMetrics();
		return this;
	}
	setZoom(z) {
		this.zoom = z > 0 ? z : 1;
		if (this.useBounds) {
			this.scrollX = this.clampX(this.scrollX);
			this.scrollY = this.clampY(this.scrollY);
		}
		this.syncMetrics();
		return this;
	}
	setScroll(x, y) {
		this.scrollX = this.useBounds ? this.clampX(x) : x;
		this.scrollY = this.useBounds ? this.clampY(y) : y;
		this.syncMetrics();
		return this;
	}
	setViewport(x, y, width, height) {
		this.x = x;
		this.y = y;
		this.width = Math.max(1, width);
		this.height = Math.max(1, height);
		if (this.useBounds) {
			this.scrollX = this.clampX(this.scrollX);
			this.scrollY = this.clampY(this.scrollY);
		}
		this.syncMetrics();
		return this;
	}
	setSize(width, height) {
		this.width = Math.max(1, width);
		this.height = Math.max(1, height);
		if (this.useBounds) {
			this.scrollX = this.clampX(this.scrollX);
			this.scrollY = this.clampY(this.scrollY);
		}
		this.syncMetrics();
		return this;
	}
	setAlpha(a) {
		this.alpha = Math.max(0, Math.min(1, a));
		return this;
	}
	setBounds(x, y, width, height) {
		this.useBounds = true;
		this.boundsX = x;
		this.boundsY = y;
		this.boundsWidth = width;
		this.boundsHeight = height;
		this.scrollX = this.clampX(this.scrollX);
		this.scrollY = this.clampY(this.scrollY);
		this.syncMetrics();
		return this;
	}
	/** Disable world-bounds scroll clamping (`removeBounds()` alias included for Phaser familiarity). */
	clearBounds() {
		this.useBounds = false;
		return this;
	}
	removeBounds() {
		return this.clearBounds();
	}
	clampX(sx) {
		if (!this.useBounds || this.boundsWidth <= 0) return sx;
		const z = this.zoom || 1;
		const ox = this.width * this.originX;
		const dw = this.width / z;
		if (dw >= this.boundsWidth) return this.boundsX + this.boundsWidth * .5 - dw * .5 - ox + ox / z;
		const minSx = this.boundsX - ox + ox / z;
		const maxSx = this.boundsX + this.boundsWidth - dw - ox + ox / z;
		return sx < minSx ? minSx : sx > maxSx ? maxSx : sx;
	}
	clampY(sy) {
		if (!this.useBounds || this.boundsHeight <= 0) return sy;
		const z = this.zoom || 1;
		const oy = this.height * this.originY;
		const dh = this.height / z;
		if (dh >= this.boundsHeight) return this.boundsY + this.boundsHeight * .5 - dh * .5 - oy + oy / z;
		const minSy = this.boundsY - oy + oy / z;
		const maxSy = this.boundsY + this.boundsHeight - dh - oy + oy / z;
		return sy < minSy ? minSy : sy > maxSy ? maxSy : sy;
	}
	centerOn(x, y) {
		const z = this.zoom || 1;
		const ox = this.width * this.originX;
		const oy = this.height * this.originY;
		const dw = this.width / z;
		const dh = this.height / z;
		return this.setScroll(x - dw * .5 - ox + ox / z, y - dh * .5 - oy + oy / z);
	}
	/**
	* One-line HiDPI camera + backing-buffer configurator: maps logical `(0, 0)..(viewportW, viewportH)`
	* 1:1 onto crisp physical `viewportW * dpr` pixels without copy-pasting origin/scroll math.
	* Pass `{ fit: true }` (or configure `scale: { mode: Scale.FIT }`) for automatic aspect-preserving CSS letterboxing.
	* Returns the clamped `dpr` applied.
	*/
	configureHiDpi(scale, viewportWidth, viewportHeight, dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1, maxDpr = 2, options) {
		const safeDpr = Math.min(Math.max(1, maxDpr), Math.max(1, Number.isFinite(dpr) ? dpr : 1));
		const vw = Math.max(1, Math.round(viewportWidth));
		const vh = Math.max(1, Math.round(viewportHeight));
		this.dpr = safeDpr;
		scale.logicalWidth = vw;
		scale.logicalHeight = vh;
		scale.zoom = 1 / safeDpr;
		const hadBounds = this.useBounds;
		this.useBounds = false;
		scale.resize(Math.round(vw * safeDpr), Math.round(vh * safeDpr));
		if ((options?.fit || scale.mode === 1) && typeof scale.fitToContainer === "function") scale.fitToContainer(options?.containerWidth, options?.containerHeight);
		else if (scale.canvas?.style) {
			scale.canvas.style.width = `${vw}px`;
			scale.canvas.style.height = `${vh}px`;
		}
		const ox = this.width * this.originX;
		const oy = this.height * this.originY;
		this.zoom = safeDpr;
		this.useBounds = hadBounds;
		this.setScroll(ox / safeDpr - ox, oy / safeDpr - oy);
		return safeDpr;
	}
	/** Convert canvas/backing-buffer coordinates `(screenX, screenY)` into world coordinates. */
	screenToWorld(screenX, screenY, out = {
		x: 0,
		y: 0
	}) {
		const m = this.matrixCombined;
		out.x = (screenX - m.tx) / (m.a || 1);
		out.y = (screenY - m.ty) / (m.d || 1);
		return out;
	}
	/** Convert world coordinates `(worldX, worldY)` into canvas/backing-buffer coordinates. */
	worldToScreen(worldX, worldY, out = {
		x: 0,
		y: 0
	}) {
		const m = this.matrixCombined;
		out.x = worldX * m.a + m.tx;
		out.y = worldY * m.d + m.ty;
		return out;
	}
	/** Convert logical/CSS viewport coordinates `(0..viewportW, 0..viewportH)` into world coordinates (HiDPI-aware). */
	logicalToWorld(logicalX, logicalY, out = {
		x: 0,
		y: 0
	}) {
		return this.screenToWorld(logicalX * this.dpr, logicalY * this.dpr, out);
	}
	/** Convert world coordinates into logical/CSS viewport coordinates `(0..viewportW, 0..viewportH)` (HiDPI-aware). */
	worldToLogical(worldX, worldY, out = {
		x: 0,
		y: 0
	}) {
		this.worldToScreen(worldX, worldY, out);
		const inv = 1 / (this.dpr || 1);
		out.x *= inv;
		out.y *= inv;
		return out;
	}
	/** Convert raw DOM `MouseEvent`/`PointerEvent` `(clientX, clientY)` directly into world coordinates across HiDPI & `Scale.FIT`. */
	clientToWorld(clientX, clientY, canvas, out = {
		x: 0,
		y: 0
	}) {
		const rect = canvas.getBoundingClientRect();
		const sx = (clientX - rect.left) * canvas.width / (rect.width || 1);
		const sy = (clientY - rect.top) * canvas.height / (rect.height || 1);
		return this.screenToWorld(sx, sy, out);
	}
	/** Lock or smoothly follow any `{ x, y }` actor/point (frame-rate independent lerp + optional deadzone & bounds). */
	startFollow(target, options = {}) {
		this.followTarget = target;
		this.followLerpX = Math.max(.001, Math.min(1, options.lerpX ?? 1));
		this.followLerpY = Math.max(.001, Math.min(1, options.lerpY ?? this.followLerpX));
		this.followOffsetX = options.offsetX ?? 0;
		this.followOffsetY = options.offsetY ?? 0;
		this.deadzoneW = Math.max(0, options.deadzoneWidth ?? 0);
		this.deadzoneH = Math.max(0, options.deadzoneHeight ?? 0);
		if (options.bounds) this.setBounds(options.bounds.x, options.bounds.y, options.bounds.width, options.bounds.height);
		return this;
	}
	stopFollow() {
		this.followTarget = null;
		return this;
	}
	/** Internal per-step follow update invoked automatically by `Game.step()` before rendering. */
	stepFollow(deltaMs) {
		const target = this.followTarget;
		if (!target) return;
		const tx = target.x + this.followOffsetX;
		const ty = target.y + this.followOffsetY;
		const curCx = this.worldView.x + this.worldView.width * .5;
		const curCy = this.worldView.y + this.worldView.height * .5;
		let wantCx = curCx;
		let wantCy = curCy;
		const halfDzW = this.deadzoneW * .5;
		const halfDzH = this.deadzoneH * .5;
		if (tx < curCx - halfDzW) wantCx = tx + halfDzW;
		else if (tx > curCx + halfDzW) wantCx = tx - halfDzW;
		if (ty < curCy - halfDzH) wantCy = ty + halfDzH;
		else if (ty > curCy + halfDzH) wantCy = ty - halfDzH;
		const frames = Math.max(.1, deltaMs / (1e3 / 60));
		const ax = this.followLerpX >= 1 ? 1 : 1 - Math.pow(1 - this.followLerpX, frames);
		const ay = this.followLerpY >= 1 ? 1 : 1 - Math.pow(1 - this.followLerpY, frames);
		const nextCx = curCx + (wantCx - curCx) * ax;
		const nextCy = curCy + (wantCy - curCy) * ay;
		const ox = this.width * this.originX;
		const oy = this.height * this.originY;
		const z = this.zoom || 1;
		const nextSx = nextCx - this.worldView.width * .5 - ox + ox / z;
		const nextSy = nextCy - this.worldView.height * .5 - oy + oy / z;
		this.setScroll(nextSx, nextSy);
	}
	/** Recompute `worldView` and world->canvas `matrixCombined`. */
	syncMetrics() {
		const z = this.zoom || 1;
		const ox = this.width * this.originX;
		const oy = this.height * this.originY;
		const sx = this.roundPixels ? Math.round(this.scrollX) : this.scrollX;
		const sy = this.roundPixels ? Math.round(this.scrollY) : this.scrollY;
		const dw = this.width / z;
		const dh = this.height / z;
		const vx = sx + ox - ox / z;
		const vy = sy + oy - oy / z;
		this.worldView.x = vx;
		this.worldView.y = vy;
		this.worldView.width = dw;
		this.worldView.height = dh;
		this.worldView.right = vx + dw;
		this.worldView.bottom = vy + dh;
		const m = this.matrixCombined;
		m.a = z;
		m.b = 0;
		m.c = 0;
		m.d = z;
		m.tx = (-sx - ox) * z + ox + this.x;
		m.ty = (-sy - oy) * z + oy + this.y;
		m.scaleX = z;
		m.scaleY = z;
	}
	/**
	* Compute the world/HUD -> backing-canvas transform matrix for a root node with `(scrollFactorX, scrollFactorY)`,
	* honoring `configureHiDpi()` (`this.dpr`) so `scrollFactor = 0` HUDs, `mountStage25D.root`, and lightmap overlays
	* remain anchored at logical `(0, 0)..(viewportW, viewportH)` on 2x/3x Retina displays.
	*/
	matrixForScrollFactor(sfX, sfY, out) {
		const z = this.zoom || 1;
		const dpr = this.dpr > 0 ? this.dpr : 1;
		const ox = this.width * this.originX;
		const oy = this.height * this.originY;
		const sx = this.roundPixels ? Math.round(this.scrollX) : this.scrollX;
		const sy = this.roundPixels ? Math.round(this.scrollY) : this.scrollY;
		const sx0 = dpr !== 1 ? ox / dpr - ox : 0;
		const sy0 = dpr !== 1 ? oy / dpr - oy : 0;
		const effSx = (sx - sx0) * sfX + sx0;
		const effSy = (sy - sy0) * sfY + sy0;
		out.a = z;
		out.b = 0;
		out.c = 0;
		out.d = z;
		out.tx = (-effSx - ox) * z + ox + this.x;
		out.ty = (-effSy - oy) * z + oy + this.y;
		out.scaleX = z;
		out.scaleY = z;
		return out;
	}
};
// src/renderer-2d.ts
function addPerCornerRoundedRectSubpath(ctx, x, y, w, h, tl, tr, br, bl) {
	const maxR = Math.min(w, h) * .5;
	const rTL = Math.max(0, Math.min(tl, maxR));
	const rTR = Math.max(0, Math.min(tr, maxR));
	const rBR = Math.max(0, Math.min(br, maxR));
	const rBL = Math.max(0, Math.min(bl, maxR));
	ctx.moveTo(x + rTL, y);
	ctx.lineTo(x + w - rTR, y);
	if (rTR > 0) ctx.quadraticCurveTo(x + w, y, x + w, y + rTR);
	ctx.lineTo(x + w, y + h - rBR);
	if (rBR > 0) ctx.quadraticCurveTo(x + w, y + h, x + w - rBR, y + h);
	ctx.lineTo(x + rBL, y + h);
	if (rBL > 0) ctx.quadraticCurveTo(x, y + h, x, y + h - rBL);
	ctx.lineTo(x, y + rTL);
	if (rTL > 0) ctx.quadraticCurveTo(x, y, x + rTL, y);
	ctx.closePath();
}
function perCornerRoundedRectPath(ctx, x, y, w, h, tl, tr, br, bl) {
	ctx.beginPath();
	addPerCornerRoundedRectSubpath(ctx, x, y, w, h, tl, tr, br, bl);
}
function paintInnerTopGlint2D(ctx, ix, iy, iw, ih, p) {
	if (p.topGlintHeight <= 0 || p.topGlintAlpha <= 0 || p.fillAlpha <= 0 || iw <= 0 || ih <= 0) return;
	const gh = Math.min(p.topGlintHeight, ih);
	ctx.save();
	ctx.clip();
	ctx.fillStyle = rgbToCss(p.topGlintColor, p.topGlintAlpha * p.fillAlpha);
	ctx.fillRect(ix, iy, iw, gh);
	ctx.restore();
}
function roundedRectPath(ctx, x, y, w, h, radius) {
	const r = Math.max(0, Math.min(radius, w * .5, h * .5));
	ctx.beginPath();
	ctx.moveTo(x + r, y);
	ctx.lineTo(x + w - r, y);
	ctx.quadraticCurveTo(x + w, y, x + w, y + r);
	ctx.lineTo(x + w, y + h - r);
	ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
	ctx.lineTo(x + r, y + h);
	ctx.quadraticCurveTo(x, y + h, x, y + h - r);
	ctx.lineTo(x, y + r);
	ctx.quadraticCurveTo(x, y, x + r, y);
	ctx.closePath();
}
var Renderer2D = class Renderer2D extends EventEmitter {
	type = 1;
	canvas;
	ctx;
	gl = null;
	contextLost = false;
	maxTextures = 0;
	width;
	height;
	tintCanvas = null;
	tintCtx = null;
	tintCache = /* @__PURE__ */ new Map();
	static MAX_SLICE_BYTES = 67108864;
	sliceCache = /* @__PURE__ */ new Map();
	sliceBytes = 0;
	maskWorldMat = createMatrix2D();
	rootScrollMat = createMatrix2D();
	matPool = Array.from({ length: 16 }, () => createMatrix2D());
	pathCache = /* @__PURE__ */ new Map();
	curDrawCalls = 0;
	curFlushes = 0;
	curQuads = 0;
	curTris = 0;
	curCulled = 0;
	curSdfPanels = 0;
	curMsdfIcons = 0;
	lastStats = {
		drawCalls: 0,
		flushes: 0,
		quads: 0,
		tris: 0,
		culled: 0,
		texBinds: 0,
		batchMaxUnits: 0,
		sdfPanels: 0,
		sdfDraws: 0,
		msdfIcons: 0,
		msdfDraws: 0,
		pixelAaIcons: 0,
		pixelAaDraws: 0,
		frameSlices: 0
	};
	constructor(canvas, width, height, existingCtx) {
		super();
		this.canvas = canvas;
		this.width = Math.max(1, Math.round(width));
		this.height = Math.max(1, Math.round(height));
		const ctx = existingCtx ?? canvas.getContext("2d");
		if (!ctx) throw new Error("Stage2D: 2D canvas context unavailable");
		this.ctx = ctx;
	}
	stats() {
		return this.lastStats;
	}
	resize(width, height) {
		const w = Math.max(1, Math.round(width));
		const h = Math.max(1, Math.round(height));
		if (this.width === w && this.height === h && this.canvas.width === w && this.canvas.height === h) return;
		this.width = w;
		this.height = h;
		this.canvas.width = w;
		this.canvas.height = h;
	}
	getFrameSlice(frame) {
		const src = frame.source;
		if (!src || src.isRenderTarget) return null;
		const cw = frame.cutWidth;
		const ch = frame.cutHeight;
		const cx = frame.cutX;
		const cy = frame.cutY;
		if (cw <= 0 || ch <= 0 || cw > 1024 || ch > 1024) return null;
		if ((cx | 0) !== cx || (cy | 0) !== cy || (cw | 0) !== cw || (ch | 0) !== ch) return null;
		const atlasArea = src.width * src.height;
		const frameArea = cw * ch;
		if (atlasArea <= 262144 || atlasArea < frameArea * 4) return null;
		const hit = this.sliceCache.get(frame);
		if (hit && hit.ver === src.version && hit.cx === cx && hit.cy === cy && hit.cw === cw && hit.ch === ch) {
			if (this.sliceBytes > Renderer2D.MAX_SLICE_BYTES * .75) {
				this.sliceCache.delete(frame);
				this.sliceCache.set(frame, hit);
			}
			return hit.canvas;
		}
		const rawImg = src.image;
		if ("complete" in rawImg && !rawImg.complete) return null;
		const doc = this.canvas?.ownerDocument ?? (typeof document !== "undefined" ? document : null);
		if (!doc) return null;
		if (hit) {
			this.sliceBytes -= hit.bytes;
			this.sliceCache.delete(frame);
		}
		const bytes = frameArea * 4;
		while (this.sliceBytes + bytes > Renderer2D.MAX_SLICE_BYTES && this.sliceCache.size > 0) {
			const oldestKey = this.sliceCache.keys().next().value;
			if (oldestKey === void 0) break;
			const oldest = this.sliceCache.get(oldestKey);
			if (oldest) this.sliceBytes -= oldest.bytes;
			this.sliceCache.delete(oldestKey);
		}
		const slice = doc.createElement("canvas");
		slice.width = cw;
		slice.height = ch;
		const sctx = slice.getContext("2d");
		if (!sctx) return null;
		sctx.imageSmoothingEnabled = false;
		sctx.drawImage(rawImg, cx, cy, cw, ch, 0, 0, cw, ch);
		this.sliceCache.set(frame, {
			canvas: slice,
			ver: src.version,
			cx,
			cy,
			cw,
			ch,
			bytes
		});
		this.sliceBytes += bytes;
		return slice;
	}
	getTintedSource(img, sx, sy, sw, sh, rgb, fill, texSource, keySx = sx, keySy = sy) {
		const iw = Math.max(1, Math.ceil(sw));
		const ih = Math.max(1, Math.ceil(sh));
		const doc = this.canvas.ownerDocument ?? (typeof document !== "undefined" ? document : null);
		if (!doc) return null;
		if (texSource && !texSource.isRenderTarget && iw <= 512 && ih <= 512) {
			const cacheKey = `${texSource.id}:${texSource.version}:${keySx},${keySy},${sw},${sh}:${rgb}:${fill ? 1 : 0}`;
			const hit = this.tintCache.get(cacheKey);
			if (hit) {
				this.tintCache.delete(cacheKey);
				this.tintCache.set(cacheKey, hit);
				return hit;
			}
			const entry = doc.createElement("canvas");
			entry.width = iw;
			entry.height = ih;
			const eg = entry.getContext("2d");
			if (eg) {
				eg.globalCompositeOperation = "source-over";
				eg.drawImage(img, sx, sy, sw, sh, 0, 0, iw, ih);
				eg.globalCompositeOperation = fill ? "source-in" : "multiply";
				eg.fillStyle = rgbToCss(rgb, 1);
				eg.fillRect(0, 0, iw, ih);
				if (!fill) {
					eg.globalCompositeOperation = "destination-in";
					eg.drawImage(img, sx, sy, sw, sh, 0, 0, iw, ih);
				}
				if (this.tintCache.size >= 256) {
					const oldest = this.tintCache.keys().next().value;
					if (oldest !== void 0) this.tintCache.delete(oldest);
				}
				this.tintCache.set(cacheKey, entry);
				return entry;
			}
		}
		if (!this.tintCanvas) {
			this.tintCanvas = doc.createElement("canvas");
			this.tintCtx = this.tintCanvas.getContext("2d");
		}
		const tc = this.tintCanvas;
		const tg = this.tintCtx;
		if (!tc || !tg) return null;
		if (tc.width < iw || tc.height < ih) {
			tc.width = Math.max(tc.width, iw);
			tc.height = Math.max(tc.height, ih);
		}
		tg.save();
		tg.globalCompositeOperation = "source-over";
		tg.clearRect(0, 0, iw, ih);
		tg.drawImage(img, sx, sy, sw, sh, 0, 0, iw, ih);
		tg.globalCompositeOperation = fill ? "source-in" : "multiply";
		tg.fillStyle = rgbToCss(rgb, 1);
		tg.fillRect(0, 0, iw, ih);
		if (!fill) {
			tg.globalCompositeOperation = "destination-in";
			tg.drawImage(img, sx, sy, sw, sh, 0, 0, iw, ih);
		}
		tg.restore();
		return tc;
	}
	isOffscreen(m, x0, y0, x1, y1) {
		const a = m.a, b = m.b, c = m.c, d = m.d, tx = m.tx, ty = m.ty;
		const px0 = a * x0 + c * y0 + tx, py0 = b * x0 + d * y0 + ty;
		const px1 = a * x1 + c * y0 + tx, py1 = b * x1 + d * y0 + ty;
		const px2 = a * x1 + c * y1 + tx, py2 = b * x1 + d * y1 + ty;
		const px3 = a * x0 + c * y1 + tx, py3 = b * x0 + d * y1 + ty;
		if (px0 < 0 && px1 < 0 && px2 < 0 && px3 < 0) return true;
		if (py0 < 0 && py1 < 0 && py2 < 0 && py3 < 0) return true;
		const w = this.width, h = this.height;
		if (px0 > w && px1 > w && px2 > w && px3 > w) return true;
		if (py0 > h && py1 > h && py2 > h && py3 > h) return true;
		return false;
	}
	mulMat(parent, x, y, sx, sy, rot, out, skewX = 0, skewY = 0) {
		const pa = parent.a, pb = parent.b, pc = parent.c, pd = parent.d;
		out.tx = pa * x + pc * y + parent.tx;
		out.ty = pb * x + pd * y + parent.ty;
		if (skewX === 0 && skewY === 0) {
			if (rot === 0) {
				out.a = pa * sx;
				out.b = pb * sx;
				out.c = pc * sy;
				out.d = pd * sy;
			} else {
				const cos = Math.cos(rot), sin = Math.sin(rot);
				const la = cos * sx, lb = sin * sx, lc = -sin * sy, ld = cos * sy;
				out.a = pa * la + pc * lb;
				out.b = pb * la + pd * lb;
				out.c = pa * lc + pc * ld;
				out.d = pb * lc + pd * ld;
			}
		} else {
			const la = Math.cos(rot + skewY) * sx;
			const lb = Math.sin(rot + skewY) * sx;
			const lc = -Math.sin(rot - skewX) * sy;
			const ld = Math.cos(rot - skewX) * sy;
			out.a = pa * la + pc * lb;
			out.b = pb * la + pd * lb;
			out.c = pa * lc + pc * ld;
			out.d = pb * lc + pd * ld;
		}
		return out;
	}
	renderImage(img, ctx, m) {
		const frame = img.frame;
		if (!frame || frame.empty || frame.width <= 0 || frame.height <= 0) return;
		const sliced = this.getFrameSlice(frame);
		const srcImg = sliced ?? frame.source.image;
		const ox = img.displayOriginX, oy = img.displayOriginY;
		let sx = sliced ? 0 : frame.cutX;
		let sy = sliced ? 0 : frame.cutY;
		let keySx = frame.cutX;
		let keySy = frame.cutY;
		let sw = frame.cutWidth, sh = frame.cutHeight;
		let dx = -ox, dy = -oy, dw = img.width, dh = img.height;
		if (img.isCropped) {
			const rx = Math.max(0, Math.min(frame.width, img.cropX));
			const ry = Math.max(0, Math.min(frame.height, img.cropY));
			const rw = Math.max(0, Math.min(frame.width - rx, img.cropW));
			const rh = Math.max(0, Math.min(frame.height - ry, img.cropH));
			if (rw <= 0 || rh <= 0) return;
			sx += rx;
			sy += ry;
			keySx += rx;
			keySy += ry;
			sw = rw;
			sh = rh;
			dx = -ox + rx;
			dy = -oy + ry;
			dw = rw;
			dh = rh;
		}
		if (img.pixelAA) {
			const dispW = Math.hypot(m.a * dw, m.b * dw);
			const dispH = Math.hypot(m.c * dh, m.d * dh);
			const sxRatio = dispW / Math.max(1, sw);
			const syRatio = dispH / Math.max(1, sh);
			ctx.imageSmoothingEnabled = !(sxRatio >= .98 && syRatio >= .98 && Math.abs(sxRatio - Math.round(sxRatio)) <= .02 && Math.abs(syRatio - Math.round(syRatio)) <= .02);
		} else ctx.imageSmoothingEnabled = frame.source.filterMode !== FilterMode.NEAREST;
		if (img.flipX || img.flipY) {
			if (!(frame.customPivot && !img.customOrigin && !img.isCropped)) ctx.translate(img.flipX ? dx * 2 + dw : 0, img.flipY ? dy * 2 + dh : 0);
			ctx.scale(img.flipX ? -1 : 1, img.flipY ? -1 : 1);
		}
		if (img.isTinted && (img.tint !== 0xffffff || img.tintMode === TintModes.FILL)) {
			const tinted = this.getTintedSource(srcImg, sx, sy, sw, sh, img.tint, img.tintMode === TintModes.FILL, frame.source, keySx, keySy);
			if (tinted) {
				ctx.drawImage(tinted, 0, 0, Math.ceil(sw), Math.ceil(sh), dx, dy, dw, dh);
				this.curDrawCalls++;
				this.curQuads++;
				this.curTris += 2;
				return;
			}
		}
		ctx.drawImage(srcImg, sx, sy, sw, sh, dx, dy, dw, dh);
		this.curDrawCalls++;
		this.curQuads++;
		this.curTris += 2;
	}
	renderNineSlice(ns, ctx) {
		const frame = ns.frame;
		if (!frame || frame.empty || frame.width <= 0 || frame.height <= 0 || ns.width <= 0 || ns.height <= 0) return;
		const sliced = this.getFrameSlice(frame);
		const srcImg = sliced ?? frame.source.image;
		const baseX = sliced ? 0 : frame.cutX;
		const baseY = sliced ? 0 : frame.cutY;
		ctx.imageSmoothingEnabled = frame.source.filterMode !== FilterMode.NEAREST;
		const w = ns.width, h = ns.height;
		const ox = ns.displayOriginX, oy = ns.displayOriginY;
		let L = ns.leftWidth, R = ns.rightWidth, T = ns.topHeight, B = ns.bottomHeight;
		if (L + R > w && L + R > 0) {
			const s = w / (L + R);
			L *= s;
			R *= s;
		}
		if (T + B > h && T + B > 0) {
			const s = h / (T + B);
			T *= s;
			B *= s;
		}
		const sxs = [
			baseX,
			baseX + ns.leftWidth,
			baseX + frame.cutWidth - ns.rightWidth,
			baseX + frame.cutWidth
		];
		const sys = [
			baseY,
			baseY + ns.topHeight,
			baseY + frame.cutHeight - ns.bottomHeight,
			baseY + frame.cutHeight
		];
		const dxs = [
			-ox,
			-ox + L,
			-ox + w - R,
			-ox + w
		];
		const dys = [
			-oy,
			-oy + T,
			-oy + h - B,
			-oy + h
		];
		let patches = 0;
		for (let r = 0; r < 3; r++) {
			const sh = sys[r + 1] - sys[r], dh = dys[r + 1] - dys[r];
			if (sh <= 0 || dh <= 0) continue;
			for (let c = 0; c < 3; c++) {
				const sw = sxs[c + 1] - sxs[c], dw = dxs[c + 1] - dxs[c];
				if (sw <= 0 || dw <= 0) continue;
				ctx.drawImage(srcImg, sxs[c], sys[r], sw, sh, dxs[c], dys[r], dw, dh);
				patches++;
			}
		}
		if (patches > 0) {
			this.curDrawCalls++;
			this.curQuads += patches;
			this.curTris += patches * 2;
		}
	}
	renderTileSprite(ts, ctx) {
		const frame = ts.frame;
		if (!frame || frame.empty || frame.width <= 0 || frame.height <= 0 || ts.width <= 0 || ts.height <= 0) return;
		const sliced = this.getFrameSlice(frame);
		const srcImg = sliced ?? frame.source.image;
		ctx.imageSmoothingEnabled = frame.source.filterMode !== FilterMode.NEAREST;
		const ox = ts.displayOriginX, oy = ts.displayOriginY;
		const fw = frame.width, fh = frame.height;
		const offX = (ts.tilePositionX % fw + fw) % fw;
		const offY = (ts.tilePositionY % fh + fh) % fh;
		let drawSrc = srcImg;
		let baseSx = sliced ? 0 : frame.cutX;
		let baseSy = sliced ? 0 : frame.cutY;
		if (ts.isTinted && ts.tint !== 0xffffff) {
			const tinted = this.getTintedSource(srcImg, baseSx, baseSy, frame.cutWidth, frame.cutHeight, ts.tint, false, frame.source, frame.cutX, frame.cutY);
			if (tinted) {
				drawSrc = tinted;
				baseSx = 0;
				baseSy = 0;
			}
		}
		let tiles = 0;
		for (let y = 0; y < ts.height;) {
			const ty = (y + offY) % fh;
			const dh = Math.min(fh - ty, ts.height - y);
			for (let x = 0; x < ts.width;) {
				const tx = (x + offX) % fw;
				const dw = Math.min(fw - tx, ts.width - x);
				ctx.drawImage(drawSrc, baseSx + tx, baseSy + ty, dw, dh, -ox + x, -oy + y, dw, dh);
				tiles++;
				x += dw;
			}
			y += dh;
		}
		if (tiles > 0) {
			this.curDrawCalls++;
			this.curQuads += tiles;
			this.curTris += tiles * 2;
		}
	}
	renderRectangle(r, ctx) {
		if (r.fillAlpha <= 0 || r.width <= 0 || r.height <= 0) return;
		ctx.fillStyle = rgbToCss(r.fillColor, r.fillAlpha);
		ctx.fillRect(-r.displayOriginX, -r.displayOriginY, r.width, r.height);
		this.curDrawCalls++;
		this.curQuads++;
		this.curTris += 2;
	}
	renderPanel(p, ctx) {
		const w = p.width, h = p.height;
		if (w <= 0 || h <= 0) return;
		this.curDrawCalls++;
		this.curQuads++;
		this.curTris += 2;
		this.curSdfPanels++;
		const x = -p.displayOriginX, y = -p.displayOriginY;
		const bw = Math.max(0, Math.min(p.borderWidth, Math.min(w, h) * .5));
		if (bw > 0 && p.openSide !== 0) {
			if (p.borderAlpha > 0) {
				perCornerRoundedRectPath(ctx, x, y, w, h, p.radiusTL, p.radiusTR, p.radiusBR, p.radiusBL);
				ctx.fillStyle = rgbToCss(p.borderColor, p.borderAlpha);
				ctx.fill();
			}
			if (p.fillAlpha > 0) {
				const ix = p.openSide > 0 ? x : x + bw;
				const iw = Math.max(0, w - bw);
				const ih = Math.max(0, h - bw * 2);
				if (iw > 0 && ih > 0) {
					const irTL = p.openSide > 0 ? 0 : Math.max(0, p.radiusTL - bw);
					const irTR = p.openSide < 0 ? 0 : Math.max(0, p.radiusTR - bw);
					const irBR = p.openSide < 0 ? 0 : Math.max(0, p.radiusBR - bw);
					const irBL = p.openSide > 0 ? 0 : Math.max(0, p.radiusBL - bw);
					perCornerRoundedRectPath(ctx, ix, y + bw, iw, ih, irTL, irTR, irBR, irBL);
					ctx.fillStyle = rgbToCss(p.fillColor, p.fillAlpha);
					ctx.fill();
					paintInnerTopGlint2D(ctx, ix, y + bw, iw, ih, p);
				}
			}
			return;
		}
		if (p.fillAlpha > 0) {
			const iw = w - bw * 2, ih = h - bw * 2;
			if (iw > 0 && ih > 0) {
				const irTL = Math.max(0, p.radiusTL - bw);
				const irTR = Math.max(0, p.radiusTR - bw);
				const irBR = Math.max(0, p.radiusBR - bw);
				const irBL = Math.max(0, p.radiusBL - bw);
				perCornerRoundedRectPath(ctx, x + bw, y + bw, iw, ih, irTL, irTR, irBR, irBL);
				ctx.fillStyle = rgbToCss(p.fillColor, p.fillAlpha);
				ctx.fill();
				paintInnerTopGlint2D(ctx, x + bw, y + bw, iw, ih, p);
			}
		}
		if (bw > 0 && p.borderAlpha > 0) {
			const half = bw * .5;
			perCornerRoundedRectPath(ctx, x + half, y + half, Math.max(0, w - bw), Math.max(0, h - bw), Math.max(0, p.radiusTL - half), Math.max(0, p.radiusTR - half), Math.max(0, p.radiusBR - half), Math.max(0, p.radiusBL - half));
			ctx.lineWidth = bw;
			ctx.strokeStyle = rgbToCss(p.borderColor, p.borderAlpha);
			ctx.stroke();
		}
	}
	renderMsdfIcon(ic, ctx) {
		const w = ic.width, h = ic.height;
		if (w <= 0 || h <= 0 || !ic.svgPath || typeof Path2D !== "function") return;
		let p2d = this.pathCache.get(ic.svgPath);
		if (!p2d) {
			p2d = new Path2D(ic.svgPath);
			this.pathCache.set(ic.svgPath, p2d);
		}
		const view = Math.max(1, ic.viewSize);
		ctx.save();
		ctx.translate(-ic.displayOriginX, -ic.displayOriginY);
		ctx.scale(w / view, h / view);
		if (ic.outlineWidth > 0 && ic.outlineAlpha > 0) {
			ctx.lineJoin = "round";
			ctx.lineCap = "round";
			ctx.lineWidth = ic.outlineWidth * (view / Math.max(1, Math.min(w, h))) * 2;
			ctx.strokeStyle = rgbToCss(ic.outlineColor, ic.outlineAlpha);
			ctx.stroke(p2d);
		}
		if (ic.fillAlpha > 0) {
			ctx.fillStyle = rgbToCss(ic.fillColor, ic.fillAlpha);
			ctx.fill(p2d);
		}
		ctx.restore();
		this.curDrawCalls++;
		this.curQuads++;
		this.curTris += 2;
		this.curMsdfIcons++;
	}
	renderText(txt, ctx) {
		const cv = txt.ensureCanvas();
		if (!cv || txt.width <= 0 || txt.height <= 0) return;
		ctx.imageSmoothingEnabled = true;
		const ox = txt.displayOriginX, oy = txt.displayOriginY;
		if (!txt.isCropped) {
			ctx.drawImage(cv, 0, 0, cv.width, cv.height, -ox, -oy, txt.width, txt.height);
			this.curDrawCalls++;
			this.curQuads++;
			this.curTris += 2;
			return;
		}
		const fw = txt.frame.cutWidth || cv.width || 1;
		const fh = txt.frame.cutHeight || cv.height || 1;
		const rx = Math.max(0, Math.min(fw, txt.cropX));
		const ry = Math.max(0, Math.min(fh, txt.cropY));
		const rw = Math.max(0, Math.min(fw - rx, txt.cropW));
		const rh = Math.max(0, Math.min(fh - ry, txt.cropH));
		if (rw <= 0 || rh <= 0) return;
		const resX = fw / txt.width;
		const resY = fh / txt.height;
		ctx.drawImage(cv, rx, ry, rw, rh, -ox + rx / resX, -oy + ry / resY, rw / resX, rh / resY);
		this.curDrawCalls++;
		this.curQuads++;
		this.curTris += 2;
	}
	renderGraphics(g, ctx) {
		if (g.opLen === 0) return;
		this.curDrawCalls++;
		const cached = g._c2dCache;
		if (cached && cached.version === g.version) {
			for (let i = 0; i < cached.runs.length; i++) {
				const run = cached.runs[i];
				if (run.kind === "fill") {
					ctx.fillStyle = run.style;
					ctx.fill(run.path);
				} else {
					ctx.lineWidth = run.lw;
					ctx.strokeStyle = run.style;
					ctx.stroke(run.path);
				}
			}
			return;
		}
		if (g._c2dSeenVer === g.version && typeof Path2D === "function" && !g._hasNonSdfOps) {
			const runs = [];
			let curFillStyle = "";
			let curFillPath = null;
			let fillRgb = WHITE_RGB, fillA = 1;
			let lineW = 1, lineRgb = WHITE_RGB, lineA = 1;
			const stack = [];
			const ops = g.ops;
			const nums = g.nums;
			let ni = 0;
			const ensureFillRun = (style, canBatch) => {
				if (canBatch && curFillPath && curFillStyle === style) return curFillPath;
				const p = new Path2D();
				runs.push({
					kind: "fill",
					style,
					lw: 0,
					path: p
				});
				curFillPath = canBatch ? p : null;
				curFillStyle = canBatch ? style : "";
				return p;
			};
			const pushStrokeRun = (style, lw) => {
				curFillPath = null;
				curFillStyle = "";
				const p = new Path2D();
				runs.push({
					kind: "stroke",
					style,
					lw,
					path: p
				});
				return p;
			};
			const addRRectToPath = (p, x, y, w, h, radius) => {
				const r = Math.max(0, Math.min(radius, w * .5, h * .5));
				p.moveTo(x + r, y);
				p.lineTo(x + w - r, y);
				if (r > 0) p.quadraticCurveTo(x + w, y, x + w, y + r);
				p.lineTo(x + w, y + h - r);
				if (r > 0) p.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
				p.lineTo(x + r, y + h);
				if (r > 0) p.quadraticCurveTo(x, y + h, x, y + h - r);
				p.lineTo(x, y + r);
				if (r > 0) p.quadraticCurveTo(x, y, x + r, y);
				p.closePath();
			};
			for (let oi = 0; oi < g.opLen; oi++) switch (ops[oi]) {
				case 22:
					stack.push(fillRgb, fillA, lineW, lineRgb, lineA);
					break;
				case 23:
					if (stack.length >= 5) {
						lineA = stack.pop();
						lineRgb = stack.pop();
						lineW = stack.pop();
						fillA = stack.pop();
						fillRgb = stack.pop();
					}
					break;
				case 1:
					fillRgb = nums[ni++];
					fillA = nums[ni++];
					break;
				case 2:
					lineW = nums[ni++];
					lineRgb = nums[ni++];
					lineA = nums[ni++];
					break;
				case 3: {
					const x = nums[ni++], y = nums[ni++], w = nums[ni++], h = nums[ni++];
					if (fillA > 0) ensureFillRun(rgbToCss(fillRgb, fillA), fillA >= 1).rect(x, y, w, h);
					break;
				}
				case 4: {
					const x = nums[ni++], y = nums[ni++], w = nums[ni++], h = nums[ni++];
					if (lineA > 0 && lineW > 0) pushStrokeRun(rgbToCss(lineRgb, lineA), lineW).rect(x, y, w, h);
					break;
				}
				case 5: {
					const x = nums[ni++], y = nums[ni++], w = nums[ni++], h = nums[ni++], r = nums[ni++];
					if (fillA > 0 && w > 0 && h > 0) addRRectToPath(ensureFillRun(rgbToCss(fillRgb, fillA), fillA >= 1), x, y, w, h, r);
					break;
				}
				case 6: {
					const x = nums[ni++], y = nums[ni++], w = nums[ni++], h = nums[ni++], r = nums[ni++];
					if (lineA > 0 && lineW > 0 && w > 0 && h > 0) addRRectToPath(pushStrokeRun(rgbToCss(lineRgb, lineA), lineW), x, y, w, h, r);
					break;
				}
				case 7: {
					const cx = nums[ni++], cy = nums[ni++], r = nums[ni++];
					if (fillA > 0 && r > 0) {
						const p = ensureFillRun(rgbToCss(fillRgb, fillA), fillA >= 1);
						p.moveTo(cx + r, cy);
						p.arc(cx, cy, r, 0, Math.PI * 2);
					}
					break;
				}
				case 8: {
					const cx = nums[ni++], cy = nums[ni++], r = nums[ni++];
					if (lineA > 0 && lineW > 0 && r > 0) {
						const p = pushStrokeRun(rgbToCss(lineRgb, lineA), lineW);
						p.moveTo(cx + r, cy);
						p.arc(cx, cy, r, 0, Math.PI * 2);
					}
					break;
				}
				case 9: {
					const cx = nums[ni++], cy = nums[ni++], w = nums[ni++], h = nums[ni++];
					if (fillA > 0 && w > 0 && h > 0) {
						const p = ensureFillRun(rgbToCss(fillRgb, fillA), fillA >= 1);
						p.moveTo(cx + w * .5, cy);
						p.ellipse(cx, cy, w * .5, h * .5, 0, 0, Math.PI * 2);
					}
					break;
				}
				case 10: {
					const cx = nums[ni++], cy = nums[ni++], w = nums[ni++], h = nums[ni++];
					if (lineA > 0 && lineW > 0 && w > 0 && h > 0) {
						const p = pushStrokeRun(rgbToCss(lineRgb, lineA), lineW);
						p.moveTo(cx + w * .5, cy);
						p.ellipse(cx, cy, w * .5, h * .5, 0, 0, Math.PI * 2);
					}
					break;
				}
			}
			g._c2dCache = {
				version: g.version,
				runs
			};
			for (let i = 0; i < runs.length; i++) {
				const run = runs[i];
				if (run.kind === "fill") {
					ctx.fillStyle = run.style;
					ctx.fill(run.path);
				} else {
					ctx.lineWidth = run.lw;
					ctx.strokeStyle = run.style;
					ctx.stroke(run.path);
				}
			}
			return;
		}
		g._c2dSeenVer = g.version;
		let fillRgb = WHITE_RGB, fillA = 1;
		let lineW = 1, lineRgb = WHITE_RGB, lineA = 1;
		ctx.fillStyle = rgbToCss(fillRgb, fillA);
		ctx.lineWidth = lineW;
		ctx.strokeStyle = rgbToCss(lineRgb, lineA);
		let batchFillOpen = false;
		const flushBatchFill = () => {
			if (batchFillOpen) {
				ctx.fill();
				batchFillOpen = false;
			}
		};
		const ops = g.ops;
		const nums = g.nums;
		let ni = 0;
		for (let oi = 0; oi < g.opLen; oi++) switch (ops[oi]) {
			case 22:
				flushBatchFill();
				ctx.save();
				break;
			case 23:
				flushBatchFill();
				ctx.restore();
				break;
			case 1: {
				const nextRgb = nums[ni++];
				const nextA = nums[ni++];
				if (nextRgb !== fillRgb || nextA !== fillA) {
					flushBatchFill();
					fillRgb = nextRgb;
					fillA = nextA;
					ctx.fillStyle = rgbToCss(fillRgb, fillA);
				}
				break;
			}
			case 2:
				lineW = nums[ni++];
				lineRgb = nums[ni++];
				lineA = nums[ni++];
				ctx.lineWidth = lineW;
				ctx.strokeStyle = rgbToCss(lineRgb, lineA);
				break;
			case 3: {
				const x = nums[ni++], y = nums[ni++], w = nums[ni++], h = nums[ni++];
				if (fillA >= 1) {
					if (!batchFillOpen) {
						ctx.beginPath();
						batchFillOpen = true;
					}
					ctx.rect(x, y, w, h);
				} else if (fillA > 0) {
					flushBatchFill();
					ctx.fillRect(x, y, w, h);
				}
				break;
			}
			case 4: {
				const x = nums[ni++], y = nums[ni++], w = nums[ni++], h = nums[ni++];
				if (lineA > 0 && lineW > 0) {
					flushBatchFill();
					ctx.strokeRect(x, y, w, h);
				}
				break;
			}
			case 5: {
				const x = nums[ni++], y = nums[ni++], w = nums[ni++], h = nums[ni++], r = nums[ni++];
				if (fillA > 0 && w > 0 && h > 0) {
					flushBatchFill();
					roundedRectPath(ctx, x, y, w, h, r);
					ctx.fill();
				}
				break;
			}
			case 6: {
				const x = nums[ni++], y = nums[ni++], w = nums[ni++], h = nums[ni++], r = nums[ni++];
				if (lineA > 0 && lineW > 0 && w > 0 && h > 0) {
					flushBatchFill();
					roundedRectPath(ctx, x, y, w, h, r);
					ctx.stroke();
				}
				break;
			}
			case 7: {
				const cx = nums[ni++], cy = nums[ni++], r = nums[ni++];
				if (fillA >= 1 && r > 0) {
					if (!batchFillOpen) {
						ctx.beginPath();
						batchFillOpen = true;
					}
					ctx.moveTo(cx + r, cy);
					ctx.arc(cx, cy, r, 0, Math.PI * 2);
				} else if (fillA > 0 && r > 0) {
					flushBatchFill();
					ctx.beginPath();
					ctx.arc(cx, cy, r, 0, Math.PI * 2);
					ctx.fill();
				}
				break;
			}
			case 8: {
				const cx = nums[ni++], cy = nums[ni++], r = nums[ni++];
				if (lineA > 0 && lineW > 0 && r > 0) {
					flushBatchFill();
					ctx.beginPath();
					ctx.arc(cx, cy, r, 0, Math.PI * 2);
					ctx.stroke();
				}
				break;
			}
			case 9: {
				const cx = nums[ni++], cy = nums[ni++], w = nums[ni++], h = nums[ni++];
				if (fillA >= 1 && w > 0 && h > 0) {
					if (!batchFillOpen) {
						ctx.beginPath();
						batchFillOpen = true;
					}
					ctx.moveTo(cx + w * .5, cy);
					ctx.ellipse(cx, cy, w * .5, h * .5, 0, 0, Math.PI * 2);
				} else if (fillA > 0 && w > 0 && h > 0) {
					flushBatchFill();
					ctx.beginPath();
					ctx.ellipse(cx, cy, w * .5, h * .5, 0, 0, Math.PI * 2);
					ctx.fill();
				}
				break;
			}
			case 10: {
				const cx = nums[ni++], cy = nums[ni++], w = nums[ni++], h = nums[ni++];
				if (lineA > 0 && lineW > 0 && w > 0 && h > 0) {
					flushBatchFill();
					ctx.beginPath();
					ctx.ellipse(cx, cy, w * .5, h * .5, 0, 0, Math.PI * 2);
					ctx.stroke();
				}
				break;
			}
			case 11: {
				const x0 = nums[ni++], y0 = nums[ni++], x1 = nums[ni++], y1 = nums[ni++], x2 = nums[ni++], y2 = nums[ni++];
				if (fillA > 0) {
					flushBatchFill();
					ctx.beginPath();
					ctx.moveTo(x0, y0);
					ctx.lineTo(x1, y1);
					ctx.lineTo(x2, y2);
					ctx.closePath();
					ctx.fill();
				}
				break;
			}
			case 12: {
				const x0 = nums[ni++], y0 = nums[ni++], x1 = nums[ni++], y1 = nums[ni++], x2 = nums[ni++], y2 = nums[ni++];
				if (lineA > 0 && lineW > 0) {
					flushBatchFill();
					ctx.beginPath();
					ctx.moveTo(x0, y0);
					ctx.lineTo(x1, y1);
					ctx.lineTo(x2, y2);
					ctx.closePath();
					ctx.stroke();
				}
				break;
			}
			case 13: {
				const x0 = nums[ni++], y0 = nums[ni++], x1 = nums[ni++], y1 = nums[ni++];
				if (lineA > 0 && lineW > 0) {
					flushBatchFill();
					ctx.beginPath();
					ctx.moveTo(x0, y0);
					ctx.lineTo(x1, y1);
					ctx.stroke();
				}
				break;
			}
			case 14:
				flushBatchFill();
				ctx.beginPath();
				break;
			case 15:
				ctx.moveTo(nums[ni++], nums[ni++]);
				break;
			case 16:
				ctx.lineTo(nums[ni++], nums[ni++]);
				break;
			case 17: {
				const cx = nums[ni++], cy = nums[ni++], r = nums[ni++], a0 = nums[ni++], a1 = nums[ni++], ccw = nums[ni++] > .5;
				ctx.arc(cx, cy, r, a0, a1, ccw);
				break;
			}
			case 18: {
				const cx = nums[ni++], cy = nums[ni++], r = nums[ni++], a0 = nums[ni++], a1 = nums[ni++], ccw = nums[ni++] > .5;
				ctx.moveTo(cx, cy);
				ctx.arc(cx, cy, r, a0, a1, ccw);
				ctx.closePath();
				break;
			}
			case 19:
				ctx.closePath();
				break;
			case 20:
				if (fillA > 0) ctx.fill();
				break;
			case 21: if (lineA > 0 && lineW > 0) ctx.stroke();
		}
		flushBatchFill();
	}
	renderInstancedBatch(batch, ctx) {
		const cols = batch.columns;
		if (!cols || cols.count <= 0) return;
		const baseAlpha = ctx.globalAlpha;
		const n = Math.min(cols.count, batch.maxCount, cols.x.length, cols.y.length);
		let vis = 0;
		let lastTintSrcId = -1;
		let lastCutX = -1, lastCutY = -1, lastCutW = -1, lastCutH = -1, lastRgb = -1;
		let cachedTinted = null;
		for (let i = 0; i < n; i++) {
			const s = cols.order ? cols.order[i] : i;
			const a = baseAlpha * (cols.alpha ? cols.alpha[s] : 1);
			if (a <= 0) continue;
			const fr = cols.frameIndex ? batch.texture.get(cols.frameIndex[s]) : batch.defaultFrame;
			if (!fr || fr.empty || fr.width <= 0 || fr.height <= 0) continue;
			const sx = cols.scaleX ? cols.scaleX[s] : 1;
			const sy = cols.scaleY ? cols.scaleY[s] : sx;
			const rot = cols.rotation ? cols.rotation[s] : 0;
			const rgb = cols.tint ? cols.tint[s] ?? 0xffffff : WHITE_RGB;
			const px = cols.x[s];
			const py = cols.y[s];
			const dx = -fr.width * batch.originX;
			const dy = -fr.height * batch.originY;
			const sliced = this.getFrameSlice(fr);
			const srcImg = sliced ?? fr.source.image;
			const drawSx = sliced ? 0 : fr.cutX;
			const drawSy = sliced ? 0 : fr.cutY;
			ctx.save();
			ctx.globalAlpha = a;
			ctx.imageSmoothingEnabled = fr.source.filterMode !== FilterMode.NEAREST;
			ctx.translate(px, py);
			if (rot !== 0) ctx.rotate(rot);
			if (sx !== 1 || sy !== 1) ctx.scale(sx, sy);
			if (rgb !== 0xffffff && fr.cutWidth > 0 && fr.cutHeight > 0) {
				if (fr.source.id !== lastTintSrcId || fr.cutX !== lastCutX || fr.cutY !== lastCutY || fr.cutWidth !== lastCutW || fr.cutHeight !== lastCutH || rgb !== lastRgb) {
					cachedTinted = this.getTintedSource(srcImg, drawSx, drawSy, fr.cutWidth, fr.cutHeight, rgb, false, fr.source, fr.cutX, fr.cutY);
					lastTintSrcId = fr.source.id;
					lastCutX = fr.cutX;
					lastCutY = fr.cutY;
					lastCutW = fr.cutWidth;
					lastCutH = fr.cutHeight;
					lastRgb = rgb;
				}
				if (cachedTinted) {
					ctx.drawImage(cachedTinted, 0, 0, Math.ceil(fr.cutWidth), Math.ceil(fr.cutHeight), dx, dy, fr.width, fr.height);
					ctx.restore();
					vis++;
					continue;
				}
			}
			ctx.drawImage(srcImg, drawSx, drawSy, fr.cutWidth, fr.cutHeight, dx, dy, fr.width, fr.height);
			ctx.restore();
			vis++;
		}
		ctx.globalAlpha = baseAlpha;
		if (vis > 0) {
			this.curDrawCalls++;
			this.curFlushes++;
			this.curQuads += vis;
			this.curTris += vis * 2;
		}
	}
	renderShapeBatch(batch, ctx) {
		const cols = batch.columns;
		if (!cols || cols.count <= 0) return;
		const baseAlpha = ctx.globalAlpha;
		const n = Math.min(cols.count, batch.maxCount, cols.x.length, cols.y.length);
		const oxRatio = batch.originX;
		const oyRatio = batch.originY;
		const wCol = typeof cols.width === "object" && cols.width ? cols.width : null;
		const wDef = typeof cols.width === "number" ? cols.width : batch.defaultWidth;
		const hCol = typeof cols.height === "object" && cols.height ? cols.height : null;
		const hDef = typeof cols.height === "number" ? cols.height : typeof cols.width === "number" ? cols.width : batch.defaultHeight;
		const rCol = typeof cols.radius === "object" && cols.radius ? cols.radius : null;
		const rDef = typeof cols.radius === "number" ? cols.radius : batch.defaultRadius;
		const fcCol = typeof cols.fillColor === "object" && cols.fillColor ? cols.fillColor : null;
		const fcDef = typeof cols.fillColor === "number" ? cols.fillColor : batch.defaultFillColor;
		const faCol = typeof cols.fillAlpha === "object" && cols.fillAlpha ? cols.fillAlpha : null;
		const faDef = typeof cols.fillAlpha === "number" ? cols.fillAlpha : batch.defaultFillAlpha;
		const bcCol = typeof cols.borderColor === "object" && cols.borderColor ? cols.borderColor : null;
		const bcDef = typeof cols.borderColor === "number" ? cols.borderColor : batch.defaultBorderColor;
		const baCol = typeof cols.borderAlpha === "object" && cols.borderAlpha ? cols.borderAlpha : null;
		const baDef = typeof cols.borderAlpha === "number" ? cols.borderAlpha : batch.defaultBorderAlpha;
		const bwCol = typeof cols.borderWidth === "object" && cols.borderWidth ? cols.borderWidth : null;
		const bwDef = typeof cols.borderWidth === "number" ? cols.borderWidth : batch.defaultBorderWidth;
		const rotCol = cols.rotation ?? null;
		const ordCol = cols.order ?? null;
		let vis = 0;
		let lastFc = -1, lastFa = -1, fillCss = "";
		let lastBc = -1, lastBa = -1, borderCss = "";
		for (let i = 0; i < n; i++) {
			const s = ordCol ? ordCol[i] : i;
			const w = wCol ? wCol[s] : wDef;
			const h = hCol ? hCol[s] : wCol ? w : hDef;
			if (w <= 0 || h <= 0) continue;
			const fa = faCol ? faCol[s] : faDef;
			const bw = bwCol ? bwCol[s] : bwDef;
			const ba = bw > 0 ? baCol ? baCol[s] : baDef : 0;
			if (fa <= 0 && ba <= 0) continue;
			const rad = Math.max(0, Math.min(rCol ? rCol[s] : rDef, Math.min(w, h) * .5));
			const px = cols.x[s];
			const py = cols.y[s];
			const rot = rotCol ? rotCol[s] : 0;
			if (fa > 0) {
				const fc = fcCol ? fcCol[s] : fcDef;
				if (fc !== lastFc || fa !== lastFa) {
					lastFc = fc;
					lastFa = fa;
					fillCss = rgbToCss(fc, fa);
				}
			}
			if (ba > 0) {
				const bc = bcCol ? bcCol[s] : bcDef;
				if (bc !== lastBc || ba !== lastBa) {
					lastBc = bc;
					lastBa = ba;
					borderCss = rgbToCss(bc, ba);
				}
			}
			const rx = rot === 0 ? px - w * oxRatio : -w * oxRatio;
			const ry = rot === 0 ? py - h * oyRatio : -h * oyRatio;
			if (rot !== 0) {
				ctx.save();
				ctx.translate(px, py);
				ctx.rotate(rot);
			}
			if (rad <= 0 && bw <= 0) {
				ctx.fillStyle = fillCss;
				ctx.fillRect(rx, ry, w, h);
			} else if (Math.abs(w - h) <= 1e-4 && rad >= w * .5 - 1e-4) {
				ctx.beginPath();
				ctx.arc(rx + w * .5, ry + h * .5, Math.max(0, w * .5 - bw * .5), 0, Math.PI * 2);
				if (fa > 0) {
					ctx.fillStyle = fillCss;
					ctx.fill();
				}
				if (ba > 0 && bw > 0) {
					ctx.lineWidth = bw;
					ctx.strokeStyle = borderCss;
					ctx.stroke();
				}
			} else {
				roundedRectPath(ctx, rx + bw * .5, ry + bw * .5, Math.max(0, w - bw), Math.max(0, h - bw), Math.max(0, rad - bw * .5));
				if (fa > 0) {
					ctx.fillStyle = fillCss;
					ctx.fill();
				}
				if (ba > 0 && bw > 0) {
					ctx.lineWidth = bw;
					ctx.strokeStyle = borderCss;
					ctx.stroke();
				}
			}
			if (rot !== 0) ctx.restore();
			vis++;
		}
		ctx.globalAlpha = baseAlpha;
		if (vis > 0) {
			this.curDrawCalls++;
			this.curFlushes++;
			this.curQuads += vis;
			this.curTris += vis * 2;
			this.curSdfPanels += vis;
		}
	}
	/** Create an offscreen Canvas2D render target backed by a registered Stage `Texture` (`key`). */
	createRenderTarget(key, width, height, textures, filterMode = FilterMode.LINEAR) {
		const w = Math.max(1, Math.round(width));
		const h = Math.max(1, Math.round(height));
		const doc = this.canvas?.ownerDocument ?? (typeof document !== "undefined" ? document : void 0);
		if (!doc) throw new Error("Stage: ownerDocument unavailable for Canvas2D RenderTarget");
		const rtCanvas = doc.createElement("canvas");
		rtCanvas.width = w;
		rtCanvas.height = h;
		const tex = textures.addCanvas(key, rtCanvas);
		if (!tex) throw new Error("Stage: failed to register Canvas2D RenderTarget texture");
		tex.source[0]?.setFilter(filterMode);
		const rtCamera = new Camera(w, h, true);
		const rtRenderer = new Renderer2D(rtCanvas, w, h);
		return {
			key,
			width: w,
			height: h,
			texture: tex,
			camera: rtCamera,
			_rtRenderer: rtRenderer,
			readPixels: (out) => {
				const byteLen = w * h * 4;
				const dst = out && out.length >= byteLen ? out : new Uint8Array(byteLen);
				const img = rtRenderer.ctx.getImageData(0, 0, w, h);
				dst.set(img.data.subarray(0, byteLen));
				return dst;
			},
			destroy: () => {
				rtRenderer.destroy();
				textures.remove(key);
			}
		};
	}
	/** Render a `DisplayList` (or callback) into an offscreen `StageRenderTarget` in Canvas2D / Headless Node (`camera` defaults to `target.camera`). */
	renderToTarget(target, content, camera = target.camera) {
		const sub = target._rtRenderer;
		if (!sub) return;
		if (typeof content === "function") {
			camera.syncMetrics();
			content(sub, camera);
		} else sub.render(content, camera);
		const src = target.texture.source[0];
		if (src) {
			src.version++;
			src.dirty = true;
		}
	}
	renderBlitter(blitter, ctx, m) {
		const list = blitter.children.list;
		const baseAlpha = ctx.globalAlpha;
		let vis = 0;
		for (let i = 0; i < list.length; i++) {
			const bob = list[i];
			if (!bob.visible || bob.alpha <= 0) continue;
			const frame = bob.frame;
			if (!frame || frame.empty) continue;
			if (this.isOffscreen(m, bob.x, bob.y, bob.x + frame.width, bob.y + frame.height)) {
				this.curCulled++;
				continue;
			}
			const sliced = this.getFrameSlice(frame);
			ctx.imageSmoothingEnabled = frame.source.filterMode !== FilterMode.NEAREST;
			ctx.globalAlpha = baseAlpha * bob.alpha;
			ctx.drawImage(sliced ?? frame.source.image, sliced ? 0 : frame.cutX, sliced ? 0 : frame.cutY, frame.cutWidth, frame.cutHeight, bob.x, bob.y, frame.width, frame.height);
			vis++;
		}
		ctx.globalAlpha = baseAlpha;
		if (vis > 0) {
			this.curDrawCalls++;
			this.curQuads += vis;
			this.curTris += vis * 2;
		}
	}
	renderNode(obj, camera, ctx, parentMat, depth) {
		if (!obj.visible || obj.alpha <= 0) return;
		let baseMat;
		if (parentMat === null) {
			if (obj.scrollFactorX === 1 && obj.scrollFactorY === 1) baseMat = camera.matrixCombined;
			else baseMat = camera.matrixForScrollFactor(obj.scrollFactorX, obj.scrollFactorY, this.rootScrollMat);
		} else baseMat = parentMat;
		while (depth >= this.matPool.length) this.matPool.push(createMatrix2D());
		const m = this.mulMat(baseMat, obj.x, obj.y, obj.scaleX, obj.scaleY, obj.rotation, this.matPool[depth], obj.skewX, obj.skewY);
		const t = obj.type;
		if ((t === "Image" || t === "Sprite") && obj.frame?.empty) return;
		if (t === "Image" || t === "Sprite" || t === "NineSlice" || t === "TileSprite" || t === "Rectangle" || t === "Panel") {
			const ox = obj.displayOriginX;
			const oy = obj.displayOriginY;
			const w = obj.width;
			const h = obj.height;
			let x0 = -ox, y0 = -oy, x1 = w - ox, y1 = h - oy;
			if (t === "Image" || t === "Sprite") {
				const img = obj;
				if (img.frame?.customPivot && !img.customOrigin && !img.isCropped) {
					if (img.flipX) {
						x0 = ox - w;
						x1 = ox;
					}
					if (img.flipY) {
						y0 = oy - h;
						y1 = oy;
					}
				}
			}
			if (this.isOffscreen(m, x0, y0, x1, y1)) {
				this.curCulled++;
				return;
			}
		}
		ctx.save();
		if (t === "Container") {
			const mask = obj.clipMask;
			if (mask && mask.active && mask.graphics?.maskRect) {
				const mr = mask.graphics.maskRect;
				const mw = mask.graphics.getWorldTransformMatrix(this.maskWorldMat);
				const cm = camera.matrixCombined;
				const wx0 = mw.a * mr.x + mw.c * mr.y + mw.tx;
				const wy0 = mw.b * mr.x + mw.d * mr.y + mw.ty;
				const wx1 = mw.a * (mr.x + mr.w) + mw.c * (mr.y + mr.h) + mw.tx;
				const wy1 = mw.b * (mr.x + mr.w) + mw.d * (mr.y + mr.h) + mw.ty;
				const sx0 = cm.a * wx0 + cm.c * wy0 + cm.tx;
				const sy0 = cm.b * wx0 + cm.d * wy0 + cm.ty;
				const sx1 = cm.a * wx1 + cm.c * wy1 + cm.tx;
				const sy1 = cm.b * wx1 + cm.d * wy1 + cm.ty;
				ctx.setTransform(1, 0, 0, 1, 0, 0);
				ctx.beginPath();
				ctx.rect(Math.min(sx0, sx1), Math.min(sy0, sy1), Math.abs(sx1 - sx0), Math.abs(sy1 - sy0));
				ctx.clip();
			}
		}
		ctx.globalAlpha *= obj.alpha;
		if (obj.blendMode === BlendModes.ADD) ctx.globalCompositeOperation = "lighter";
		else if (obj.blendMode === BlendModes.MULTIPLY) ctx.globalCompositeOperation = "multiply";
		else if (obj.blendMode === BlendModes.SCREEN) ctx.globalCompositeOperation = "screen";
		ctx.setTransform(m.a, m.b, m.c, m.d, m.tx, m.ty);
		switch (t) {
			case "Image":
			case "Sprite":
				this.renderImage(obj, ctx, m);
				break;
			case "NineSlice":
				this.renderNineSlice(obj, ctx);
				break;
			case "TileSprite":
				this.renderTileSprite(obj, ctx);
				break;
			case "Rectangle":
				this.renderRectangle(obj, ctx);
				break;
			case "Panel":
				this.renderPanel(obj, ctx);
				break;
			case "MsdfIcon":
				this.renderMsdfIcon(obj, ctx);
				break;
			case "Text":
				this.renderText(obj, ctx);
				break;
			case "Graphics":
				this.renderGraphics(obj, ctx);
				break;
			case "Blitter":
				this.renderBlitter(obj, ctx, m);
				break;
			case "InstancedBatch":
				this.renderInstancedBatch(obj, ctx);
				break;
			case "ShapeBatch":
				this.renderShapeBatch(obj, ctx);
				break;
			case "Container": {
				const list = obj.sortedChildren();
				for (let i = 0; i < list.length; i++) this.renderNode(list[i], camera, ctx, m, depth + 1);
				break;
			}
		}
		ctx.restore();
	}
	render(displayList, camera) {
		this.curDrawCalls = 0;
		this.curFlushes = 0;
		this.curQuads = 0;
		this.curTris = 0;
		this.curCulled = 0;
		this.curSdfPanels = 0;
		this.curMsdfIcons = 0;
		camera.syncMetrics();
		const ctx = this.ctx;
		ctx.setTransform(1, 0, 0, 1, 0, 0);
		ctx.globalAlpha = 1;
		ctx.globalCompositeOperation = "source-over";
		if (camera.transparent) ctx.clearRect(0, 0, this.width, this.height);
		else {
			const bg = camera.backgroundColor;
			ctx.fillStyle = `rgba(${Math.round(bg.r * 255)},${Math.round(bg.g * 255)},${Math.round(bg.b * 255)},${bg.a})`;
			ctx.fillRect(0, 0, this.width, this.height);
		}
		ctx.globalAlpha = camera.alpha;
		const list = displayList.sorted();
		for (let i = 0; i < list.length; i++) this.renderNode(list[i], camera, ctx, null, 0);
		this.lastStats.drawCalls = this.curDrawCalls;
		this.lastStats.flushes = this.curFlushes;
		this.lastStats.quads = this.curQuads;
		this.lastStats.tris = this.curTris;
		this.lastStats.culled = this.curCulled;
		this.lastStats.sdfPanels = this.curSdfPanels;
		this.lastStats.sdfDraws = this.curSdfPanels > 0 ? 1 : 0;
		this.lastStats.msdfIcons = this.curMsdfIcons;
		this.lastStats.msdfDraws = this.curMsdfIcons > 0 ? 1 : 0;
		this.lastStats.frameSlices = this.sliceCache.size;
	}
	destroy() {
		this.removeAllListeners();
		this.tintCache.clear();
		this.sliceCache.clear();
		this.sliceBytes = 0;
		this.tintCanvas = null;
		this.tintCtx = null;
	}
};
// src/webgpu-registry.ts
let _factory = null;
function registerWebGpuRenderer(factory) {
	_factory = factory;
}
function getWebGpuRendererFactory() {
	return _factory;
}
export { Camera as i, registerWebGpuRenderer as n, Renderer2D as r, getWebGpuRendererFactory as t };
