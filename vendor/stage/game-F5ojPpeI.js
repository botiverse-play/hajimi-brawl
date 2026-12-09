import { _ as rgbToCss, a as EventEmitter, c as Scale, h as packColorAbgr, l as Scenes, m as createMatrix2D, o as FilterMode, p as WHITE_RGB, r as BlendModes, u as TintModes } from "./types-CXsCvp1p.js";
import { AnimationManager } from "./anims.js";
import { i as Camera, r as Renderer2D, t as getWebGpuRendererFactory } from "./webgpu-registry-OBhbAGY3.js";
import { _ as TileSpriteObject, c as ImageObject, d as NineSliceObject, f as PanelObject, g as TextObject, h as SpriteObject, i as DisplayList, l as InstancedBatchObject, m as ShapeBatchObject, n as Container, o as DrawStreamObject, p as RectangleObject, r as CustomPassObject, s as Graphics, t as BlitterObject, u as MsdfIconObject } from "./display-CGMOB_Cl.js";
import { TweenManager } from "./tween.js";
import { ScriptScheduler } from "./coroutine.js";
import { n as StageKernel } from "./kernel-core-C0SbmLlA.js";
import { mountTooltipLayer } from "./tooltip.js";
import { mountCursorLayer } from "./cursor.js";
import { mountInteractionLayer } from "./interaction.js";
// src/texture.ts
var TextureSource = class TextureSource {
	static nextId = 1;
	id = TextureSource.nextId++;
	version = 0;
	texture;
	image;
	width;
	height;
	resolution = 1;
	filterMode;
	premultiplyAlpha = true;
	glPremultiplyAlpha = true;
	repeat = false;
	glRepeat = false;
	glTexture = null;
	glWidth = 0;
	glHeight = 0;
	dirty = true;
	isRenderTarget;
	host;
	constructor(texture, image, filterMode, host, premultiplyAlpha = true, isRenderTarget = false) {
		this.texture = texture;
		this.image = image;
		this.width = sourceWidth(image);
		this.height = sourceHeight(image);
		this.filterMode = filterMode;
		this.premultiplyAlpha = premultiplyAlpha;
		this.glPremultiplyAlpha = premultiplyAlpha;
		this.isRenderTarget = isRenderTarget;
		this.host = host;
		if (!this.isRenderTarget && host?.gl && !host.contextLost && this.width > 0 && this.height > 0) host.uploadTextureSource(this);
	}
	setFilter(mode) {
		if (this.filterMode === mode) return;
		this.filterMode = mode;
		if (this.glTexture && this.host?.gl && !this.host.contextLost) this.host.setTextureFilter(this);
	}
	setPremultiplyAlpha(on) {
		const next = Boolean(on);
		if (this.premultiplyAlpha === next) return;
		this.premultiplyAlpha = next;
		this.dirty = true;
		if (this.glTexture && this.host?.gl && !this.host.contextLost && this.width > 0 && this.height > 0) this.host.uploadTextureSource(this);
	}
	update() {
		this.width = sourceWidth(this.image);
		this.height = sourceHeight(this.image);
		this.version++;
		this.dirty = true;
		if (this.host?.gl && !this.host.contextLost && this.width > 0 && this.height > 0) this.host.uploadTextureSource(this);
	}
	destroy() {
		if (this.glTexture && this.host) this.host.deleteTextureSource(this);
		this.glTexture = null;
		this.glWidth = 0;
		this.glHeight = 0;
		this.host = null;
	}
};
function sourceWidth(img) {
	if ("naturalWidth" in img && img.naturalWidth) return img.naturalWidth;
	return img.width || 0;
}
function sourceHeight(img) {
	if ("naturalHeight" in img && img.naturalHeight) return img.naturalHeight;
	return img.height || 0;
}
var Frame = class {
	texture;
	name;
	sourceIndex;
	source;
	/** Dense 0-based registration index inside `texture.frameList` (enables O(1) numeric IDs via `texture.frameIdOf(name)`). */
	index = 0;
	cutX = 0;
	cutY = 0;
	cutWidth = 0;
	cutHeight = 0;
	width = 0;
	height = 0;
	u0 = 0;
	v0 = 0;
	u1 = 1;
	v1 = 1;
	/** True when the atlas/baker specified an explicit per-frame pivot (`ax/ay` or `pivotX/pivotY`). */
	customPivot = false;
	pivotX = .5;
	pivotY = .5;
	pixelPivotX = 0;
	pixelPivotY = 0;
	/** Named frame-space pixel sockets relative to trimmed `(0, 0)`: `[x, y]` or oriented `[x, y, angleRad, zBias]`. */
	anchors = null;
	emissiveCenter = null;
	emissivePower = 0;
	actor = null;
	baseActor = null;
	clip = null;
	dir = null;
	animFrameIndex = null;
	animLoop = void 0;
	/** True when the frame contains zero visible pixels (`1x1` cell, `<=4x4` all-transparent placeholder, or explicit `empty: true`). */
	empty = false;
	constructor(texture, name, sourceIndex, x, y, w, h, meta) {
		this.texture = texture;
		this.name = name;
		this.sourceIndex = sourceIndex;
		this.source = texture.source[sourceIndex];
		this.setSize(w, h, x, y);
		if (meta) this.applyMeta(meta);
	}
	setSize(width, height, x = this.cutX, y = this.cutY) {
		this.cutX = x;
		this.cutY = y;
		this.cutWidth = width;
		this.cutHeight = height;
		this.width = width;
		this.height = height;
		if (width <= 0 || height <= 0) this.empty = true;
		if (!this.customPivot) {
			this.pixelPivotX = width * this.pivotX;
			this.pixelPivotY = height * this.pivotY;
		}
		this.updateUVs();
		return this;
	}
	/** Set normalized `[0..1]` per-frame pivot (marks `customPivot = true`). */
	setPivot(pivotX, pivotY) {
		this.customPivot = true;
		this.pivotX = pivotX;
		this.pivotY = pivotY;
		this.pixelPivotX = this.width * pivotX;
		this.pixelPivotY = this.height * pivotY;
		return this;
	}
	/** Set exact pixel pivot `(ax, ay)` from trimmed frame top-left `(0, 0)` (avoids float rounding drift). */
	setPixelPivot(ax, ay) {
		this.customPivot = true;
		this.pixelPivotX = ax;
		this.pixelPivotY = ay;
		this.pivotX = this.width > 0 ? ax / this.width : .5;
		this.pivotY = this.height > 0 ? ay / this.height : .5;
		return this;
	}
	/** Attach or update a named pixel socket `(x, y)` (with optional `angleRad`, `zBias`, and 2x2 projected basis `[ux, uy, vx, vy]`). */
	setAnchor(name, x, y, angleRad, zBias, ux, uy, vx, vy) {
		if (!this.anchors) this.anchors = Object.create(null);
		if (typeof angleRad === "number" && Number.isFinite(angleRad)) {
			const zb = typeof zBias === "number" && Number.isFinite(zBias) ? zBias >= 0 ? 1 : -1 : 1;
			if (typeof ux === "number" && Number.isFinite(ux) && typeof uy === "number" && Number.isFinite(uy) && typeof vx === "number" && Number.isFinite(vx) && typeof vy === "number" && Number.isFinite(vy)) this.anchors[name] = [
				x,
				y,
				angleRad,
				zb,
				ux,
				uy,
				vx,
				vy
			];
			else this.anchors[name] = [
				x,
				y,
				angleRad,
				zb
			];
		} else this.anchors[name] = [x, y];
		return this;
	}
	/** Read a named pixel socket `[x, y]` or `[x, y, angleRad, zBias]` (falls back to `emissiveCenter` when `name === 'emissive'`). */
	getAnchor(name) {
		if (this.anchors && Object.prototype.hasOwnProperty.call(this.anchors, name)) return this.anchors[name];
		if (name === "emissive" && this.emissiveCenter) return this.emissiveCenter;
		return null;
	}
	applyMeta(meta) {
		if (typeof meta.ax === "number" && typeof meta.ay === "number") this.setPixelPivot(meta.ax, meta.ay);
		else if (typeof meta.pivotX === "number" || typeof meta.pivotY === "number") this.setPivot(meta.pivotX ?? .5, meta.pivotY ?? .5);
		if (meta.anchors) {
			for (const [k, pt] of Object.entries(meta.anchors)) if (Array.isArray(pt) && pt.length >= 2) this.setAnchor(k, Number(pt[0]) || 0, Number(pt[1]) || 0, pt.length >= 3 && typeof pt[2] === "number" ? Number(pt[2]) : void 0, pt.length >= 4 && typeof pt[3] === "number" ? Number(pt[3]) : void 0, pt.length >= 8 && typeof pt[4] === "number" ? Number(pt[4]) : void 0, pt.length >= 8 && typeof pt[5] === "number" ? Number(pt[5]) : void 0, pt.length >= 8 && typeof pt[6] === "number" ? Number(pt[6]) : void 0, pt.length >= 8 && typeof pt[7] === "number" ? Number(pt[7]) : void 0);
		}
		if (Array.isArray(meta.emissiveCenter) && meta.emissiveCenter.length >= 2) this.emissiveCenter = [Number(meta.emissiveCenter[0]) || 0, Number(meta.emissiveCenter[1]) || 0];
		if (typeof meta.emissivePower === "number") this.emissivePower = meta.emissivePower;
		const actor = meta.actor ?? meta.char;
		if (typeof actor === "string" && actor.length > 0) this.actor = actor;
		const baseActor = meta.baseActor ?? meta.baseChar;
		if (typeof baseActor === "string" && baseActor.length > 0) this.baseActor = baseActor;
		if (typeof meta.clip === "string" && meta.clip.length > 0) this.clip = meta.clip;
		if (typeof meta.dir === "number" || typeof meta.dir === "string") this.dir = meta.dir;
		if (typeof meta.frame === "number" && Number.isFinite(meta.frame)) this.animFrameIndex = meta.frame;
		if (typeof meta.loop === "boolean") this.animLoop = meta.loop;
		if (typeof meta.empty === "boolean") this.empty = meta.empty;
		else if (this.cutWidth <= 1 && this.cutHeight <= 1) this.empty = true;
		return this;
	}
	updateUVs() {
		const sw = this.source.width || 1;
		const sh = this.source.height || 1;
		this.u0 = this.cutX / sw;
		this.v0 = this.cutY / sh;
		this.u1 = (this.cutX + this.cutWidth) / sw;
		this.v1 = (this.cutY + this.cutHeight) / sh;
	}
};
var Texture = class {
	manager;
	key;
	source;
	frames = Object.create(null);
	frameList = [];
	/** Optional isometric camera azimuth (`yaw` in radians, e.g. `Math.PI / 4` from `@holtjs/craft/three`) used by `SpriteObject.playDirectional()`. */
	atlasYaw = null;
	atlasPitch = null;
	atlasScale = null;
	hostRef;
	defaultPremultiply;
	constructor(manager, key, image, filterMode, host, premultiplyAlpha = true, isRenderTarget = false) {
		this.manager = manager;
		this.key = key;
		this.hostRef = host;
		this.defaultPremultiply = premultiplyAlpha;
		const images = Array.isArray(image) ? image : [image];
		this.source = images.map((img, i) => new TextureSource(this, img, filterMode, host, premultiplyAlpha, i === 0 ? isRenderTarget : false));
		const src0 = this.source[0];
		if (src0) this.add("__BASE", 0, 0, 0, src0.width, src0.height);
		if (this.source.length > 1) for (let i = 0; i < this.source.length; i++) {
			const s = this.source[i];
			this.add(`__PAGE_${i}`, i, 0, 0, s.width, s.height);
		}
	}
	/** Number of backing `TextureSource` pages attached to this logical texture (`1` for single-page atlases). */
	get pageCount() {
		return this.source.length;
	}
	/** Append an additional `TextureSource` page dynamically (returns the new `TextureSource` at `source.length - 1`). */
	addSource(image, filterMode, premultiplyAlpha) {
		const idx = this.source.length;
		const filter = filterMode ?? this.source[0]?.filterMode ?? FilterMode.LINEAR;
		const premul = premultiplyAlpha ?? this.defaultPremultiply;
		const src = new TextureSource(this, image, filter, this.hostRef, premul, false);
		this.source.push(src);
		if (idx === 1 && this.source[0] && !this.has("__PAGE_0")) this.add("__PAGE_0", 0, 0, 0, this.source[0].width, this.source[0].height);
		this.add(`__PAGE_${idx}`, idx, 0, 0, src.width, src.height);
		return src;
	}
	add(name, sourceIndex, x, y, width, height, meta) {
		const frame = new Frame(this, name, sourceIndex, x, y, width, height, meta);
		const key = String(name);
		const prev = this.frames[key];
		if (prev) {
			frame.index = prev.index;
			this.frameList[prev.index] = frame;
		} else {
			frame.index = this.frameList.length;
			this.frameList.push(frame);
		}
		this.frames[key] = frame;
		return frame;
	}
	/**
	* Resolve a stable negative integer frame handle (`-1 - frame.index`) usable directly in
	* `InstancedColumns.frameIndex` and `DrawStreamObject` across WebGL2, WebGPU, and Canvas2D!
	*/
	frameIdOf(name = "__BASE") {
		if (typeof name === "number" && name < 0) return name;
		return -1 - this.get(name).index;
	}
	has(name) {
		if (typeof name === "number" && name < 0) {
			const idx = -1 - name;
			return idx >= 0 && idx < this.frameList.length;
		}
		return Object.prototype.hasOwnProperty.call(this.frames, String(name));
	}
	get(name = "__BASE") {
		if (typeof name === "number" && name < 0) return this.frameList[-1 - name] ?? this.frames["__BASE"];
		const key = String(name);
		return this.frames[key] ?? this.frames["__BASE"];
	}
	remove(name) {
		const key = String(name);
		if (key === "__BASE" || !Object.prototype.hasOwnProperty.call(this.frames, key)) return false;
		delete this.frames[key];
		return true;
	}
	setFilter(mode) {
		for (let i = 0; i < this.source.length; i++) this.source[i].setFilter(mode);
		return this;
	}
	setPremultiplyAlpha(on) {
		for (let i = 0; i < this.source.length; i++) this.source[i].setPremultiplyAlpha(on);
		return this;
	}
	getSourceImage(sourceIndex = 0) {
		return this.source[sourceIndex].image;
	}
	destroy() {
		for (let i = 0; i < this.source.length; i++) this.source[i].destroy();
		for (const k of Object.keys(this.frames)) delete this.frames[k];
	}
};
var CanvasTexture = class extends Texture {
	canvas;
	context;
	constructor(manager, key, canvas, filterMode, host) {
		super(manager, key, canvas, filterMode, host);
		this.canvas = canvas;
		const ctx = canvas.getContext("2d", { willReadFrequently: true });
		if (!ctx) throw new Error(`Stage2D: failed to acquire 2d context for CanvasTexture "${key}"`);
		this.context = ctx;
	}
	getContext() {
		return this.context;
	}
	refresh() {
		const src = this.source[0];
		const resized = src.width !== this.canvas.width || src.height !== this.canvas.height;
		src.update();
		if (resized) {
			const base = this.frames["__BASE"];
			if (base) base.setSize(this.canvas.width, this.canvas.height, 0, 0);
			for (const k of Object.keys(this.frames)) if (k !== "__BASE") this.frames[k].updateUVs();
		}
		return this;
	}
};
var TextureManager = class {
	list = Object.create(null);
	defaultFilter;
	host;
	doc;
	constructor(pixelArt, host, doc) {
		this.defaultFilter = pixelArt ? FilterMode.NEAREST : FilterMode.LINEAR;
		this.host = host;
		this.doc = doc ?? (typeof document !== "undefined" ? document : null);
		this.initBuiltins();
	}
	initBuiltins() {
		const defCanvas = this.doc.createElement("canvas");
		defCanvas.width = 1;
		defCanvas.height = 1;
		if (defCanvas.getContext?.("2d", { willReadFrequently: true }) ?? null) this.addCanvas("__DEFAULT", defCanvas);
		else this.addImage("__DEFAULT", {
			width: 1,
			height: 1,
			data: /* @__PURE__ */ new Uint8Array(4)
		});
		const whiteCanvas = this.doc.createElement("canvas");
		whiteCanvas.width = 2;
		whiteCanvas.height = 2;
		const wg = whiteCanvas.getContext?.("2d", { willReadFrequently: true }) ?? null;
		if (wg) {
			wg.fillStyle = rgbToCss(WHITE_RGB, 1);
			wg.fillRect(0, 0, 2, 2);
			this.addCanvas("__WHITE", whiteCanvas);
		} else this.addImage("__WHITE", {
			width: 2,
			height: 2,
			data: (/* @__PURE__ */ new Uint8Array(16)).fill(255)
		});
	}
	exists(key) {
		return Object.prototype.hasOwnProperty.call(this.list, key);
	}
	get(key) {
		return this.list[key] ?? this.list["__DEFAULT"];
	}
	addImage(key, source, options) {
		if (!source || Array.isArray(source) && source.length === 0) return null;
		if (this.exists(key)) this.remove(key);
		const filter = options?.filterMode ?? this.defaultFilter;
		const premultiply = options?.premultiplyAlpha ?? true;
		const isRt = options?.isRenderTarget ?? false;
		const tex = new Texture(this, key, source, filter, this.host, premultiply, isRt);
		this.list[key] = tex;
		return tex;
	}
	addCanvas(key, canvas) {
		if (!canvas) return null;
		if (this.exists(key)) this.remove(key);
		const tex = new CanvasTexture(this, key, canvas, this.defaultFilter, this.host);
		this.list[key] = tex;
		return tex;
	}
	createCanvas(key, width, height) {
		const canvas = this.doc.createElement("canvas");
		canvas.width = Math.max(1, Math.round(width));
		canvas.height = Math.max(1, Math.round(height));
		return this.addCanvas(key, canvas);
	}
	addSpriteSheet(key, source, config) {
		const tex = this.addImage(key, source);
		if (!tex) return null;
		const fw = Math.max(1, Math.floor(config.frameWidth));
		const fh = Math.max(1, Math.floor(config.frameHeight));
		const margin = config.margin ?? 0;
		const spacing = config.spacing ?? 0;
		const sw = tex.source[0].width;
		const sh = tex.source[0].height;
		const strideX = fw + spacing;
		const strideY = fh + spacing;
		const cols = Math.floor((sw - margin * 2 + spacing) / strideX);
		const rows = Math.floor((sh - margin * 2 + spacing) / strideY);
		let idx = 0;
		for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) tex.add(idx++, 0, margin + c * strideX, margin + r * strideY, fw, fh);
		return tex;
	}
	/**
	* Register a single-page or multi-page sprite atlas (`@holtjs/craft/three`, `@holtjs/craft/atlas`, or TexturePacker / Aseprite JSON)
	* preserving per-frame trimmed pivots (`ax/ay` or `pivot`), named sockets (`anchors`), `emissiveCenter`, `atlasYaw`,
	* and per-frame `page` / `sourceIndex` across multiple `<= 4096x4096` GPU texture pages!
	*/
	addAtlas(key, source, atlasData, options) {
		const tex = this.addImage(key, source, options);
		if (!tex || !atlasData) return tex;
		const root = atlasData.json && typeof atlasData.json === "object" ? atlasData.json : atlasData;
		if (typeof root.yaw === "number" && Number.isFinite(root.yaw)) tex.atlasYaw = root.yaw;
		if (typeof root.pitch === "number" && Number.isFinite(root.pitch)) tex.atlasPitch = root.pitch;
		if (typeof root.scale === "number" && Number.isFinite(root.scale)) tex.atlasScale = root.scale;
		const maxPage = Math.max(0, tex.source.length - 1);
		const resolvePage = (rawPage, defaultPage) => {
			const n = typeof rawPage === "number" && Number.isFinite(rawPage) ? Math.floor(rawPage) : defaultPage;
			return n < 0 ? 0 : n > maxPage ? maxPage : n;
		};
		let probeCanvas = null;
		let probeCtx = null;
		const emptyRectCache = /* @__PURE__ */ new Map();
		const detectEmptyRect = (pageIdx, fx, fy, fw, fh, explicitEmpty) => {
			if (typeof explicitEmpty === "boolean") return explicitEmpty;
			if (fw <= 1 && fh <= 1) return true;
			if (fw > 64 || fh > 64) return false;
			const rectKey = `${pageIdx}:${fx},${fy},${fw},${fh}`;
			const cached = emptyRectCache.get(rectKey);
			if (cached !== void 0) return cached;
			let isEmpty = false;
			try {
				if (probeCtx === null) {
					if (this.doc && typeof this.doc.createElement === "function") {
						probeCanvas = this.doc.createElement("canvas");
						probeCanvas.width = 64;
						probeCanvas.height = 64;
						probeCtx = probeCanvas.getContext("2d", { willReadFrequently: true }) ?? false;
					} else probeCtx = false;
				}
				const pageImg = tex.source[pageIdx]?.image;
				if (probeCtx && pageImg) {
					probeCtx.clearRect(0, 0, fw, fh);
					probeCtx.drawImage(pageImg, fx, fy, fw, fh, 0, 0, fw, fh);
					const data = probeCtx.getImageData(0, 0, fw, fh).data;
					let allZero = true;
					for (let i = 3; i < data.length; i += 4) if (data[i] !== 0) {
						allZero = false;
						break;
					}
					isEmpty = allZero;
				}
			} catch {
				isEmpty = false;
			}
			emptyRectCache.set(rectKey, isEmpty);
			return isEmpty;
		};
		const addEntry = (frameName, entry, defaultPage) => {
			if (!entry || typeof entry !== "object") return;
			const pageIdx = resolvePage(entry.page ?? entry.sourceIndex, defaultPage);
			if (entry.frame && typeof entry.frame === "object" && typeof entry.frame.w === "number") {
				const fr = entry.frame;
				const fx = Number(fr.x) || 0;
				const fy = Number(fr.y) || 0;
				const fw = Number(fr.w) || 0;
				const fh = Number(fr.h) || 0;
				const meta = {
					baseChar: entry.baseChar,
					baseActor: entry.baseActor,
					empty: detectEmptyRect(pageIdx, fx, fy, fw, fh, entry.empty)
				};
				if (entry.pivot && typeof entry.pivot.x === "number" && typeof entry.pivot.y === "number") {
					const px = Number(entry.pivot.x);
					const py = Number(entry.pivot.y);
					if (entry.trimmed && entry.sourceSize && entry.spriteSourceSize && typeof entry.sourceSize.w === "number" && typeof entry.spriteSourceSize.x === "number") {
						meta.ax = entry.sourceSize.w * px - entry.spriteSourceSize.x;
						meta.ay = entry.sourceSize.h * py - entry.spriteSourceSize.y;
					} else {
						meta.pivotX = px;
						meta.pivotY = py;
					}
				}
				if (entry.anchors) meta.anchors = entry.anchors;
				tex.add(frameName, pageIdx, fx, fy, fw, fh, meta);
				return;
			}
			const fx = Number(entry.x) || 0;
			const fy = Number(entry.y) || 0;
			const fw = Number(entry.w ?? entry.width) || 0;
			const fh = Number(entry.h ?? entry.height) || 0;
			tex.add(frameName, pageIdx, fx, fy, fw, fh, {
				ax: typeof entry.ax === "number" ? entry.ax : void 0,
				ay: typeof entry.ay === "number" ? entry.ay : void 0,
				pivotX: typeof entry.pivotX === "number" ? entry.pivotX : void 0,
				pivotY: typeof entry.pivotY === "number" ? entry.pivotY : void 0,
				anchors: entry.anchors,
				emissiveCenter: entry.emissiveCenter,
				emissivePower: entry.emissivePower,
				char: entry.char,
				actor: entry.actor,
				baseChar: entry.baseChar,
				baseActor: entry.baseActor,
				clip: entry.clip,
				dir: entry.dir,
				frame: typeof entry.frame === "number" ? entry.frame : void 0,
				frames: entry.frames,
				loop: entry.loop,
				empty: detectEmptyRect(pageIdx, fx, fy, fw, fh, entry.empty)
			});
		};
		const ingestFrames = (framesNode, defaultPage) => {
			if (!framesNode) return;
			if (Array.isArray(framesNode)) for (let i = 0; i < framesNode.length; i++) {
				const item = framesNode[i];
				const name = String(item?.filename ?? item?.name ?? item?.key ?? i);
				addEntry(name, item, defaultPage);
			}
			else if (typeof framesNode === "object") for (const [name, item] of Object.entries(framesNode)) addEntry(name, item, defaultPage);
		};
		const multiPages = Array.isArray(root.textures) ? root.textures : Array.isArray(atlasData.textures) ? atlasData.textures : Array.isArray(root.pages) ? root.pages : Array.isArray(atlasData.pages) ? atlasData.pages : null;
		if (multiPages) for (let p = 0; p < multiPages.length; p++) {
			const pageObj = multiPages[p];
			if (pageObj && typeof pageObj === "object" && pageObj.frames) ingestFrames(pageObj.frames, p);
		}
		const rawFrames = root.frames ?? atlasData.frames;
		if (rawFrames) ingestFrames(rawFrames, 0);
		return tex;
	}
	remove(key) {
		if (!this.exists(key)) return false;
		const tex = this.list[key];
		delete this.list[key];
		try {
			tex.destroy();
		} catch {}
		return true;
	}
	invalidateAllGl() {
		for (const k of Object.keys(this.list)) {
			const tex = this.list[k];
			for (let i = 0; i < tex.source.length; i++) {
				tex.source[i].glTexture = null;
				tex.source[i].glWidth = 0;
				tex.source[i].glHeight = 0;
				tex.source[i].dirty = true;
			}
		}
	}
	destroy() {
		for (const k of Object.keys(this.list)) {
			try {
				this.list[k].destroy();
			} catch {}
			delete this.list[k];
		}
		this.host = null;
	}
};
const MAX_PANELS = 4096;
const MAX_VERTS$3 = MAX_PANELS * 4;
const VERT_FLOATS$3 = 18;
const VERT_STRIDE$3 = 72;
const SDF_VERT_SRC = [
	"precision highp float;",
	"uniform vec2 uResolution;",
	"attribute vec2 aPos;",
	"attribute vec2 aLocal;",
	"attribute vec3 aSizeGlint;",
	"attribute vec4 aRadii;",
	"attribute vec4 aParams;",
	"attribute vec4 aFill;",
	"attribute vec4 aBorder;",
	"attribute vec4 aGlint;",
	"varying vec2 vLocal;",
	"varying vec3 vSizeGlint;",
	"varying vec4 vRadii;",
	"varying vec4 vParams;",
	"varying vec4 vFill;",
	"varying vec4 vBorder;",
	"varying vec4 vGlint;",
	"void main() {",
	"  vec2 clip = (aPos / uResolution) * 2.0 - 1.0;",
	"  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);",
	"  vLocal = aLocal;",
	"  vSizeGlint = aSizeGlint;",
	"  vRadii = aRadii;",
	"  vParams = aParams;",
	"  vFill = aFill;",
	"  vBorder = aBorder;",
	"  vGlint = aGlint;",
	"}"
].join("\n");
const SDF_FRAG_SRC = [
	"precision highp float;",
	"varying vec2 vLocal;",
	"varying vec3 vSizeGlint;",
	"varying vec4 vRadii;",
	"varying vec4 vParams;",
	"varying vec4 vFill;",
	"varying vec4 vBorder;",
	"varying vec4 vGlint;",
	"float sdRoundedBox(vec2 p, vec2 b, vec4 r) {",
	"  vec2 rr = (p.x > 0.0) ? r.xy : r.zw;",
	"  float rad = (p.y > 0.0) ? rr.y : rr.x;",
	"  vec2 q = abs(p) - b + rad;",
	"  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - rad;",
	"}",
	"void main() {",
	"  vec2 halfSize = vSizeGlint.xy * 0.5;",
	"  float glintH = vSizeGlint.z;",
	"  float borderW = vParams.x;",
	"  float pixelStep = vParams.y;",
	"  float pxScale = max(vParams.z, 0.001);",
	"  float openSide = vParams.w;",
	"  vec2 samplePos = vLocal;",
	"  if (pixelStep > 0.0) {",
	"    samplePos = (floor(samplePos / pixelStep) + 0.5) * pixelStep;",
	"  }",
	"  vec2 p = samplePos - halfSize;",
	"  vec2 effHalf = halfSize;",
	"  if (openSide != 0.0) {",
	"    float ext = borderW + 2.0;",
	"    effHalf.x += ext * 0.5;",
	"    p.x += openSide * ext * 0.5;",
	"  }",
	"  float d = sdRoundedBox(p, effHalf, vRadii);",
	"  float aa = 0.5 / pxScale;",
	"  float outerCov;",
	"  float innerCov;",
	"  if (pixelStep > 0.0) {",
	"    outerCov = (d <= 0.0) ? 1.0 : 0.0;",
	"    innerCov = (borderW > 0.0) ? ((d <= -borderW) ? 1.0 : 0.0) : outerCov;",
	"  } else {",
	"    outerCov = 1.0 - smoothstep(-aa, aa, d);",
	"    innerCov = (borderW > 0.0) ? (1.0 - smoothstep(-aa, aa, d + borderW)) : outerCov;",
	"  }",
	"  if (outerCov <= 0.0) discard;",
	"  float fillCov = innerCov;",
	"  float borderCov = (borderW > 0.0) ? max(0.0, outerCov - innerCov) : 0.0;",
	"  vec4 fillColor = vFill;",
	"  if (glintH > 0.0 && vGlint.a > 0.0 && fillCov > 0.0) {",
	"    float glintBottom = -halfSize.y + borderW + glintH;",
	"    float glintCov = (pixelStep > 0.0) ? ((p.y <= glintBottom) ? 1.0 : 0.0) : (1.0 - smoothstep(-aa, aa, p.y - glintBottom));",
	"    fillColor.rgb = mix(fillColor.rgb, vGlint.rgb, vGlint.a * glintCov);",
	"  }",
	"  vec4 cFill = vec4(fillColor.rgb * fillColor.a, fillColor.a);",
	"  vec4 cBorder = vec4(vBorder.rgb * vBorder.a, vBorder.a);",
	"  vec4 outColor = cFill * fillCov + cBorder * borderCov;",
	"  if (outColor.a <= 0.0) discard;",
	"  gl_FragColor = outColor;",
	"}"
].join("\n");
function compileShader$3(gl, type, src) {
	const s = gl.createShader(type);
	if (!s) throw new Error("Stage2D SDF: createShader failed");
	gl.shaderSource(s, src);
	gl.compileShader(s);
	if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
		const log = gl.getShaderInfoLog(s) || "unknown";
		gl.deleteShader(s);
		throw new Error(`Stage2D SDF shader compile error: ${log}`);
	}
	return s;
}
var SdfPanelBatcher = class {
	gl;
	isWebGL2;
	program = null;
	uResolution = null;
	vbo = null;
	vao = null;
	quadIbo = null;
	vertBuf = new ArrayBuffer(MAX_VERTS$3 * VERT_STRIDE$3);
	vertF32 = new Float32Array(this.vertBuf);
	vertU32 = new Uint32Array(this.vertBuf);
	panelCount = 0;
	lastResW = -1;
	lastResH = -1;
	framePanels = 0;
	frameDraws = 0;
	constructor(gl, isWebGL2, sharedQuadIbo) {
		this.gl = gl;
		this.isWebGL2 = isWebGL2;
		this.initGl(sharedQuadIbo);
	}
	get pending() {
		return this.panelCount;
	}
	resetFrameStats() {
		this.framePanels = 0;
		this.frameDraws = 0;
	}
	initGl(sharedQuadIbo) {
		const gl = this.gl;
		this.quadIbo = sharedQuadIbo;
		const vs = compileShader$3(gl, gl.VERTEX_SHADER, SDF_VERT_SRC);
		const fs = compileShader$3(gl, gl.FRAGMENT_SHADER, SDF_FRAG_SRC);
		const prog = gl.createProgram();
		if (!prog) throw new Error("Stage2D SDF: createProgram failed");
		gl.attachShader(prog, vs);
		gl.attachShader(prog, fs);
		gl.bindAttribLocation(prog, 0, "aPos");
		gl.bindAttribLocation(prog, 1, "aLocal");
		gl.bindAttribLocation(prog, 2, "aSizeGlint");
		gl.bindAttribLocation(prog, 3, "aRadii");
		gl.bindAttribLocation(prog, 4, "aParams");
		gl.bindAttribLocation(prog, 5, "aFill");
		gl.bindAttribLocation(prog, 6, "aBorder");
		gl.bindAttribLocation(prog, 7, "aGlint");
		gl.linkProgram(prog);
		gl.deleteShader(vs);
		gl.deleteShader(fs);
		if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
			const log = gl.getProgramInfoLog(prog) || "unknown";
			gl.deleteProgram(prog);
			throw new Error(`Stage2D SDF program link error: ${log}`);
		}
		this.program = prog;
		this.uResolution = gl.getUniformLocation(prog, "uResolution");
		this.lastResW = -1;
		this.lastResH = -1;
		const vbo = gl.createBuffer();
		if (!vbo) throw new Error("Stage2D SDF: createBuffer failed");
		this.vbo = vbo;
		gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
		gl.bufferData(gl.ARRAY_BUFFER, this.vertBuf.byteLength, gl.STREAM_DRAW);
		if (this.isWebGL2) {
			const gl2 = gl;
			const vao = gl2.createVertexArray();
			this.vao = vao;
			gl2.bindVertexArray(vao);
			gl2.bindBuffer(gl.ARRAY_BUFFER, vbo);
			gl2.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, sharedQuadIbo);
			this.setupAttribs();
			gl2.bindVertexArray(null);
		}
	}
	setupAttribs() {
		const gl = this.gl;
		gl.enableVertexAttribArray(0);
		gl.vertexAttribPointer(0, 2, gl.FLOAT, false, VERT_STRIDE$3, 0);
		gl.enableVertexAttribArray(1);
		gl.vertexAttribPointer(1, 2, gl.FLOAT, false, VERT_STRIDE$3, 8);
		gl.enableVertexAttribArray(2);
		gl.vertexAttribPointer(2, 3, gl.FLOAT, false, VERT_STRIDE$3, 16);
		gl.enableVertexAttribArray(3);
		gl.vertexAttribPointer(3, 4, gl.FLOAT, false, VERT_STRIDE$3, 28);
		gl.enableVertexAttribArray(4);
		gl.vertexAttribPointer(4, 4, gl.FLOAT, false, VERT_STRIDE$3, 44);
		gl.enableVertexAttribArray(5);
		gl.vertexAttribPointer(5, 4, gl.UNSIGNED_BYTE, true, VERT_STRIDE$3, 60);
		gl.enableVertexAttribArray(6);
		gl.vertexAttribPointer(6, 4, gl.UNSIGNED_BYTE, true, VERT_STRIDE$3, 64);
		gl.enableVertexAttribArray(7);
		gl.vertexAttribPointer(7, 4, gl.UNSIGNED_BYTE, true, VERT_STRIDE$3, 68);
	}
	push(m, ox, oy, w, h, rTL, rTR, rBR, rBL, fillColor, fillAlpha, borderColor, borderAlpha, borderWidth, pixelStep, openSide, topGlintColor, topGlintAlpha, topGlintHeight, resW, resH) {
		if (this.panelCount >= MAX_PANELS) this.flush(resW, resH);
		const maxR = Math.min(w, h) * .5;
		const cTR = Math.max(0, Math.min(rTR, maxR));
		const cBR = Math.max(0, Math.min(rBR, maxR));
		const cTL = Math.max(0, Math.min(rTL, maxR));
		const cBL = Math.max(0, Math.min(rBL, maxR));
		const bw = Math.max(0, Math.min(borderWidth, maxR));
		const step = pixelStep > 0 ? pixelStep : 0;
		const gh = topGlintAlpha > 0 && topGlintHeight > 0 ? Math.max(0, Math.min(topGlintHeight, Math.max(0, h - bw * 2))) : 0;
		const sx = Math.hypot(m.a, m.b);
		const sy = Math.hypot(m.c, m.d);
		const pxScale = Math.max(.001, Math.min(sx, sy));
		const pad = step > 0 ? 0 : 1 / pxScale;
		const padL = openSide > 0 ? 0 : pad;
		const padR = openSide < 0 ? 0 : pad;
		const lx0 = -ox - padL, ly0 = -oy - pad;
		const lx1 = w - ox + padR, ly1 = h - oy + pad;
		const u0 = -padL, v0 = -pad, u1 = w + padR, v1 = h + pad;
		const a = m.a, b = m.b, c = m.c, d = m.d, tx = m.tx, ty = m.ty;
		const fillAbgr = packColorAbgr(fillColor, fillAlpha);
		const borderAbgr = packColorAbgr(borderColor, borderAlpha);
		const glintAbgr = gh > 0 ? packColorAbgr(topGlintColor, topGlintAlpha) : 0;
		const f32 = this.vertF32;
		const u32 = this.vertU32;
		let off = this.panelCount * 4 * VERT_FLOATS$3;
		f32[off] = a * lx0 + c * ly0 + tx;
		f32[off + 1] = b * lx0 + d * ly0 + ty;
		f32[off + 2] = u0;
		f32[off + 3] = v0;
		f32[off + 4] = w;
		f32[off + 5] = h;
		f32[off + 6] = gh;
		f32[off + 7] = cTR;
		f32[off + 8] = cBR;
		f32[off + 9] = cTL;
		f32[off + 10] = cBL;
		f32[off + 11] = bw;
		f32[off + 12] = step;
		f32[off + 13] = pxScale;
		f32[off + 14] = openSide;
		u32[off + 15] = fillAbgr;
		u32[off + 16] = borderAbgr;
		u32[off + 17] = glintAbgr;
		off += VERT_FLOATS$3;
		f32[off] = a * lx1 + c * ly0 + tx;
		f32[off + 1] = b * lx1 + d * ly0 + ty;
		f32[off + 2] = u1;
		f32[off + 3] = v0;
		f32[off + 4] = w;
		f32[off + 5] = h;
		f32[off + 6] = gh;
		f32[off + 7] = cTR;
		f32[off + 8] = cBR;
		f32[off + 9] = cTL;
		f32[off + 10] = cBL;
		f32[off + 11] = bw;
		f32[off + 12] = step;
		f32[off + 13] = pxScale;
		f32[off + 14] = openSide;
		u32[off + 15] = fillAbgr;
		u32[off + 16] = borderAbgr;
		u32[off + 17] = glintAbgr;
		off += VERT_FLOATS$3;
		f32[off] = a * lx1 + c * ly1 + tx;
		f32[off + 1] = b * lx1 + d * ly1 + ty;
		f32[off + 2] = u1;
		f32[off + 3] = v1;
		f32[off + 4] = w;
		f32[off + 5] = h;
		f32[off + 6] = gh;
		f32[off + 7] = cTR;
		f32[off + 8] = cBR;
		f32[off + 9] = cTL;
		f32[off + 10] = cBL;
		f32[off + 11] = bw;
		f32[off + 12] = step;
		f32[off + 13] = pxScale;
		f32[off + 14] = openSide;
		u32[off + 15] = fillAbgr;
		u32[off + 16] = borderAbgr;
		u32[off + 17] = glintAbgr;
		off += VERT_FLOATS$3;
		f32[off] = a * lx0 + c * ly1 + tx;
		f32[off + 1] = b * lx0 + d * ly1 + ty;
		f32[off + 2] = u0;
		f32[off + 3] = v1;
		f32[off + 4] = w;
		f32[off + 5] = h;
		f32[off + 6] = gh;
		f32[off + 7] = cTR;
		f32[off + 8] = cBR;
		f32[off + 9] = cTL;
		f32[off + 10] = cBL;
		f32[off + 11] = bw;
		f32[off + 12] = step;
		f32[off + 13] = pxScale;
		f32[off + 14] = openSide;
		u32[off + 15] = fillAbgr;
		u32[off + 16] = borderAbgr;
		u32[off + 17] = glintAbgr;
		this.panelCount++;
	}
	/**
	* Fast-path SDF quad emitter for symmetric-radius shapes (`Graphics` circles/rounded-rects & `ShapeBatchObject`)
	* with `pxScale` precomputed once per node/matrix. Caller ensures `pending < MAX_SDF_BATCH_QUADS` before calling.
	*/
	pushSimple(m, pxScale, rx, ry, w, h, radius, fillAbgr, borderAbgr, borderWidth, pixelStep = 0) {
		const maxR = Math.min(w, h) * .5;
		const rad = radius <= 0 ? 0 : radius >= maxR ? maxR : radius;
		const bw = borderWidth <= 0 ? 0 : borderWidth >= maxR ? maxR : borderWidth;
		const step = pixelStep > 0 ? pixelStep : 0;
		const pad = step > 0 ? 0 : 1 / pxScale;
		const lx0 = rx - pad, ly0 = ry - pad;
		const lx1 = rx + w + pad, ly1 = ry + h + pad;
		const u0 = -pad, v0 = -pad, u1 = w + pad, v1 = h + pad;
		const a = m.a, b = m.b, c = m.c, d = m.d, tx = m.tx, ty = m.ty;
		const f32 = this.vertF32;
		const u32 = this.vertU32;
		let off = this.panelCount * 4 * VERT_FLOATS$3;
		f32[off] = a * lx0 + c * ly0 + tx;
		f32[off + 1] = b * lx0 + d * ly0 + ty;
		f32[off + 2] = u0;
		f32[off + 3] = v0;
		f32[off + 4] = w;
		f32[off + 5] = h;
		f32[off + 6] = 0;
		f32[off + 7] = rad;
		f32[off + 8] = rad;
		f32[off + 9] = rad;
		f32[off + 10] = rad;
		f32[off + 11] = bw;
		f32[off + 12] = step;
		f32[off + 13] = pxScale;
		f32[off + 14] = 0;
		u32[off + 15] = fillAbgr;
		u32[off + 16] = borderAbgr;
		u32[off + 17] = 0;
		off += VERT_FLOATS$3;
		f32[off] = a * lx1 + c * ly0 + tx;
		f32[off + 1] = b * lx1 + d * ly0 + ty;
		f32[off + 2] = u1;
		f32[off + 3] = v0;
		f32[off + 4] = w;
		f32[off + 5] = h;
		f32[off + 6] = 0;
		f32[off + 7] = rad;
		f32[off + 8] = rad;
		f32[off + 9] = rad;
		f32[off + 10] = rad;
		f32[off + 11] = bw;
		f32[off + 12] = step;
		f32[off + 13] = pxScale;
		f32[off + 14] = 0;
		u32[off + 15] = fillAbgr;
		u32[off + 16] = borderAbgr;
		u32[off + 17] = 0;
		off += VERT_FLOATS$3;
		f32[off] = a * lx1 + c * ly1 + tx;
		f32[off + 1] = b * lx1 + d * ly1 + ty;
		f32[off + 2] = u1;
		f32[off + 3] = v1;
		f32[off + 4] = w;
		f32[off + 5] = h;
		f32[off + 6] = 0;
		f32[off + 7] = rad;
		f32[off + 8] = rad;
		f32[off + 9] = rad;
		f32[off + 10] = rad;
		f32[off + 11] = bw;
		f32[off + 12] = step;
		f32[off + 13] = pxScale;
		f32[off + 14] = 0;
		u32[off + 15] = fillAbgr;
		u32[off + 16] = borderAbgr;
		u32[off + 17] = 0;
		off += VERT_FLOATS$3;
		f32[off] = a * lx0 + c * ly1 + tx;
		f32[off + 1] = b * lx0 + d * ly1 + ty;
		f32[off + 2] = u0;
		f32[off + 3] = v1;
		f32[off + 4] = w;
		f32[off + 5] = h;
		f32[off + 6] = 0;
		f32[off + 7] = rad;
		f32[off + 8] = rad;
		f32[off + 9] = rad;
		f32[off + 10] = rad;
		f32[off + 11] = bw;
		f32[off + 12] = step;
		f32[off + 13] = pxScale;
		f32[off + 14] = 0;
		u32[off + 15] = fillAbgr;
		u32[off + 16] = borderAbgr;
		u32[off + 17] = 0;
		this.panelCount++;
	}
	flush(resW, resH) {
		const count = this.panelCount;
		if (count === 0 || !this.program || !this.vbo || !this.quadIbo) return false;
		const gl = this.gl;
		gl.useProgram(this.program);
		if (this.uResolution && (this.lastResW !== resW || this.lastResH !== resH)) {
			gl.uniform2f(this.uResolution, resW, resH);
			this.lastResW = resW;
			this.lastResH = resH;
		}
		if (this.isWebGL2 && this.vao) {
			gl.bindVertexArray(this.vao);
			gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
		} else {
			gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
			gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.quadIbo);
			this.setupAttribs();
		}
		gl.bufferData(gl.ARRAY_BUFFER, this.vertF32.subarray(0, count * 4 * VERT_FLOATS$3), gl.STREAM_DRAW);
		gl.drawElements(gl.TRIANGLES, count * 6, gl.UNSIGNED_SHORT, 0);
		this.framePanels += count;
		this.frameDraws++;
		this.panelCount = 0;
		return true;
	}
	onContextLost() {
		this.panelCount = 0;
		this.lastResW = -1;
		this.lastResH = -1;
		this.program = null;
		this.uResolution = null;
		this.vbo = null;
		this.vao = null;
		this.quadIbo = null;
	}
	destroy(contextLost) {
		this.panelCount = 0;
		if (!contextLost) try {
			const gl = this.gl;
			if (this.isWebGL2 && this.vao) gl.deleteVertexArray(this.vao);
			if (this.vbo) gl.deleteBuffer(this.vbo);
			if (this.program) gl.deleteProgram(this.program);
		} catch {}
		this.vao = null;
		this.vbo = null;
		this.program = null;
		this.uResolution = null;
		this.quadIbo = null;
	}
};
// src/msdf-batch.ts
const MAX_ICONS$1 = 2048;
const MAX_VERTS$2 = MAX_ICONS$1 * 4;
const VERT_FLOATS$2 = 9;
const VERT_STRIDE$2 = 36;
const MSDF_VERT_SRC = [
	"precision highp float;",
	"uniform vec2 uResolution;",
	"attribute vec2 aPos;",
	"attribute vec2 aUv;",
	"attribute vec3 aParams;",
	"attribute vec4 aFill;",
	"attribute vec4 aOutline;",
	"varying vec2 vUv;",
	"varying vec3 vParams;",
	"varying vec4 vFill;",
	"varying vec4 vOutline;",
	"void main() {",
	"  vec2 clip = (aPos / uResolution) * 2.0 - 1.0;",
	"  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);",
	"  vUv = aUv;",
	"  vParams = aParams;",
	"  vFill = aFill;",
	"  vOutline = aOutline;",
	"}"
].join("\n");
const MSDF_FRAG_SRC = [
	"precision highp float;",
	"uniform sampler2D uAtlas;",
	"varying vec2 vUv;",
	"varying vec3 vParams;",
	"varying vec4 vFill;",
	"varying vec4 vOutline;",
	"float median3(float r, float g, float b) {",
	"  return max(min(r, g), min(max(r, g), b));",
	"}",
	"void main() {",
	"  vec4 mtsdf = texture2D(uAtlas, vUv);",
	"  float screenPxRange = max(vParams.x, 1.0);",
	"  float outlinePx = vParams.y;",
	"  float edgeBias = vParams.z;",
	"  float msdfSd = (median3(mtsdf.r, mtsdf.g, mtsdf.b) - 0.5 + edgeBias) * screenPxRange;",
	"  float fillCov = clamp(msdfSd + 0.5, 0.0, 1.0);",
	"  vec4 cFill = vec4(vFill.rgb * vFill.a, vFill.a);",
	"  vec4 outColor;",
	"  if (outlinePx > 0.0 && vOutline.a > 0.0) {",
	"    float trueSd = (mtsdf.a - 0.5 + edgeBias) * screenPxRange;",
	"    float outerCov = clamp(trueSd + outlinePx + 0.5, 0.0, 1.0);",
	"    if (outerCov <= 0.0 && fillCov <= 0.0) discard;",
	"    float borderCov = max(0.0, outerCov - fillCov);",
	"    vec4 cOutline = vec4(vOutline.rgb * vOutline.a, vOutline.a);",
	"    outColor = cFill * fillCov + cOutline * borderCov;",
	"  } else {",
	"    if (fillCov <= 0.0) discard;",
	"    outColor = cFill * fillCov;",
	"  }",
	"  if (outColor.a <= 0.0) discard;",
	"  gl_FragColor = outColor;",
	"}"
].join("\n");
function compileShader$2(gl, type, src) {
	const s = gl.createShader(type);
	if (!s) throw new Error("Stage2D MSDF: createShader failed");
	gl.shaderSource(s, src);
	gl.compileShader(s);
	if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
		const log = gl.getShaderInfoLog(s) || "unknown";
		gl.deleteShader(s);
		throw new Error(`Stage2D MSDF shader compile error: ${log}`);
	}
	return s;
}
var MsdfIconBatcher = class {
	gl;
	isWebGL2;
	bindSlot0;
	program = null;
	uResolution = null;
	vbo = null;
	vao = null;
	quadIbo = null;
	vertBuf = new ArrayBuffer(MAX_VERTS$2 * VERT_STRIDE$2);
	vertF32 = new Float32Array(this.vertBuf);
	vertU32 = new Uint32Array(this.vertBuf);
	iconCount = 0;
	curTex = null;
	lastResW = -1;
	lastResH = -1;
	frameIcons = 0;
	frameDraws = 0;
	constructor(gl, isWebGL2, sharedQuadIbo, bindSlot0) {
		this.gl = gl;
		this.isWebGL2 = isWebGL2;
		this.bindSlot0 = bindSlot0;
		this.initGl(sharedQuadIbo);
	}
	get pending() {
		return this.iconCount;
	}
	resetFrameStats() {
		this.frameIcons = 0;
		this.frameDraws = 0;
	}
	initGl(sharedQuadIbo) {
		const gl = this.gl;
		this.quadIbo = sharedQuadIbo;
		const vs = compileShader$2(gl, gl.VERTEX_SHADER, MSDF_VERT_SRC);
		const fs = compileShader$2(gl, gl.FRAGMENT_SHADER, MSDF_FRAG_SRC);
		const prog = gl.createProgram();
		if (!prog) throw new Error("Stage2D MSDF: createProgram failed");
		gl.attachShader(prog, vs);
		gl.attachShader(prog, fs);
		gl.bindAttribLocation(prog, 0, "aPos");
		gl.bindAttribLocation(prog, 1, "aUv");
		gl.bindAttribLocation(prog, 2, "aParams");
		gl.bindAttribLocation(prog, 3, "aFill");
		gl.bindAttribLocation(prog, 4, "aOutline");
		gl.linkProgram(prog);
		gl.deleteShader(vs);
		gl.deleteShader(fs);
		if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
			const log = gl.getProgramInfoLog(prog) || "unknown";
			gl.deleteProgram(prog);
			throw new Error(`Stage2D MSDF program link error: ${log}`);
		}
		this.program = prog;
		this.uResolution = gl.getUniformLocation(prog, "uResolution");
		gl.useProgram(prog);
		const locAtlas = gl.getUniformLocation(prog, "uAtlas");
		if (locAtlas) gl.uniform1i(locAtlas, 0);
		this.lastResW = -1;
		this.lastResH = -1;
		const vbo = gl.createBuffer();
		if (!vbo) throw new Error("Stage2D MSDF: createBuffer failed");
		this.vbo = vbo;
		gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
		gl.bufferData(gl.ARRAY_BUFFER, this.vertBuf.byteLength, gl.STREAM_DRAW);
		if (this.isWebGL2) {
			const gl2 = gl;
			const vao = gl2.createVertexArray();
			this.vao = vao;
			gl2.bindVertexArray(vao);
			gl2.bindBuffer(gl.ARRAY_BUFFER, vbo);
			gl2.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, sharedQuadIbo);
			this.setupAttribs();
			gl2.bindVertexArray(null);
		}
	}
	setupAttribs() {
		const gl = this.gl;
		gl.enableVertexAttribArray(0);
		gl.vertexAttribPointer(0, 2, gl.FLOAT, false, VERT_STRIDE$2, 0);
		gl.enableVertexAttribArray(1);
		gl.vertexAttribPointer(1, 2, gl.FLOAT, false, VERT_STRIDE$2, 8);
		gl.enableVertexAttribArray(2);
		gl.vertexAttribPointer(2, 3, gl.FLOAT, false, VERT_STRIDE$2, 16);
		gl.enableVertexAttribArray(3);
		gl.vertexAttribPointer(3, 4, gl.UNSIGNED_BYTE, true, VERT_STRIDE$2, 28);
		gl.enableVertexAttribArray(4);
		gl.vertexAttribPointer(4, 4, gl.UNSIGNED_BYTE, true, VERT_STRIDE$2, 32);
	}
	push(tex, m, ox, oy, w, h, u0, v0, u1, v1, padRatio, rangeUnits, viewSize, fillColor, fillAlpha, outlineColor, outlineAlpha, outlineWidth, resW, resH) {
		let flushed = false;
		if (this.iconCount >= MAX_ICONS$1 || this.curTex !== null && this.curTex !== tex) flushed = this.flush(resW, resH);
		this.curTex = tex;
		const sx = Math.hypot(m.a, m.b);
		const sy = Math.hypot(m.c, m.d);
		const pxScale = Math.max(.001, Math.min(sx, sy));
		const renderedPx = Math.max(1, Math.min(w * sx, h * sy));
		const screenPxRange = Math.max(1, rangeUnits * (renderedPx / Math.max(1, viewSize)));
		const outlinePx = outlineWidth > 0 && outlineAlpha > 0 ? Math.min(outlineWidth * pxScale, screenPxRange * .45) : 0;
		const edgeBias = 0;
		const padX = w * padRatio;
		const padY = h * padRatio;
		const lx0 = -ox - padX;
		const ly0 = -oy - padY;
		const lx1 = w - ox + padX;
		const ly1 = h - oy + padY;
		const a = m.a, b = m.b, c = m.c, d = m.d, tx = m.tx, ty = m.ty;
		const fillAbgr = packColorAbgr(fillColor, fillAlpha);
		const outlineAbgr = packColorAbgr(outlineColor, outlineAlpha);
		const f32 = this.vertF32;
		const u32 = this.vertU32;
		let off = this.iconCount * 4 * VERT_FLOATS$2;
		f32[off] = a * lx0 + c * ly0 + tx;
		f32[off + 1] = b * lx0 + d * ly0 + ty;
		f32[off + 2] = u0;
		f32[off + 3] = v0;
		f32[off + 4] = screenPxRange;
		f32[off + 5] = outlinePx;
		f32[off + 6] = edgeBias;
		u32[off + 7] = fillAbgr;
		u32[off + 8] = outlineAbgr;
		off += VERT_FLOATS$2;
		f32[off] = a * lx1 + c * ly0 + tx;
		f32[off + 1] = b * lx1 + d * ly0 + ty;
		f32[off + 2] = u1;
		f32[off + 3] = v0;
		f32[off + 4] = screenPxRange;
		f32[off + 5] = outlinePx;
		f32[off + 6] = edgeBias;
		u32[off + 7] = fillAbgr;
		u32[off + 8] = outlineAbgr;
		off += VERT_FLOATS$2;
		f32[off] = a * lx1 + c * ly1 + tx;
		f32[off + 1] = b * lx1 + d * ly1 + ty;
		f32[off + 2] = u1;
		f32[off + 3] = v1;
		f32[off + 4] = screenPxRange;
		f32[off + 5] = outlinePx;
		f32[off + 6] = edgeBias;
		u32[off + 7] = fillAbgr;
		u32[off + 8] = outlineAbgr;
		off += VERT_FLOATS$2;
		f32[off] = a * lx0 + c * ly1 + tx;
		f32[off + 1] = b * lx0 + d * ly1 + ty;
		f32[off + 2] = u0;
		f32[off + 3] = v1;
		f32[off + 4] = screenPxRange;
		f32[off + 5] = outlinePx;
		f32[off + 6] = edgeBias;
		u32[off + 7] = fillAbgr;
		u32[off + 8] = outlineAbgr;
		this.iconCount++;
		return flushed;
	}
	flush(resW, resH) {
		const count = this.iconCount;
		const tex = this.curTex;
		if (count === 0 || !tex || !this.program || !this.vbo || !this.quadIbo) {
			this.iconCount = 0;
			this.curTex = null;
			return false;
		}
		const gl = this.gl;
		gl.useProgram(this.program);
		if (this.uResolution && (this.lastResW !== resW || this.lastResH !== resH)) {
			gl.uniform2f(this.uResolution, resW, resH);
			this.lastResW = resW;
			this.lastResH = resH;
		}
		this.bindSlot0(tex);
		if (this.isWebGL2 && this.vao) {
			gl.bindVertexArray(this.vao);
			gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
		} else {
			gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
			gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.quadIbo);
			this.setupAttribs();
		}
		gl.bufferData(gl.ARRAY_BUFFER, this.vertF32.subarray(0, count * 4 * VERT_FLOATS$2), gl.STREAM_DRAW);
		gl.drawElements(gl.TRIANGLES, count * 6, gl.UNSIGNED_SHORT, 0);
		this.frameIcons += count;
		this.frameDraws++;
		this.iconCount = 0;
		this.curTex = null;
		return true;
	}
	onContextLost() {
		this.iconCount = 0;
		this.curTex = null;
		this.lastResW = -1;
		this.lastResH = -1;
		this.program = null;
		this.uResolution = null;
		this.vbo = null;
		this.vao = null;
		this.quadIbo = null;
	}
	destroy(contextLost) {
		this.iconCount = 0;
		this.curTex = null;
		if (!contextLost) try {
			const gl = this.gl;
			if (this.isWebGL2 && this.vao) gl.deleteVertexArray(this.vao);
			if (this.vbo) gl.deleteBuffer(this.vbo);
			if (this.program) gl.deleteProgram(this.program);
		} catch {}
		this.vao = null;
		this.vbo = null;
		this.program = null;
		this.uResolution = null;
		this.quadIbo = null;
	}
};
// src/pixel-aa-batch.ts
const MAX_ICONS = 2048;
const MAX_VERTS$1 = MAX_ICONS * 4;
const VERT_FLOATS$1 = 13;
const VERT_STRIDE$1 = 52;
const PIXEL_AA_VERT_SRC = [
	"precision highp float;",
	"uniform vec2 uResolution;",
	"attribute vec2 aPos;",
	"attribute vec2 aTexel;",
	"attribute vec4 aFrameBounds;",
	"attribute vec4 aScaleAndInv;",
	"attribute vec4 aColor;",
	"varying vec2 vTexel;",
	"varying vec4 vFrameBounds;",
	"varying vec4 vScaleAndInv;",
	"varying vec4 vColor;",
	"void main() {",
	"  vec2 clip = (aPos / uResolution) * 2.0 - 1.0;",
	"  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);",
	"  vTexel = aTexel;",
	"  vFrameBounds = aFrameBounds;",
	"  vScaleAndInv = aScaleAndInv;",
	"  vColor = aColor;",
	"}"
].join("\n");
const PIXEL_AA_FRAG_GL2 = [
	"precision highp float;",
	"uniform sampler2D uSampler;",
	"varying vec2 vTexel;",
	"varying vec4 vFrameBounds;",
	"varying vec4 vScaleAndInv;",
	"varying vec4 vColor;",
	"void main() {",
	"  vec2 seam = floor(vTexel + 0.5);",
	"  vec2 delta = (vTexel - seam) * vScaleAndInv.xy;",
	"  vec2 clamped = clamp(seam + clamp(delta, -0.5, 0.5), vFrameBounds.xy, vFrameBounds.zw);",
	"  vec4 tex = texture2D(uSampler, clamped * vScaleAndInv.zw);",
	"  vec4 outColor = vec4(tex.rgb * vColor.rgb * vColor.a, tex.a * vColor.a);",
	"  if (outColor.a <= 0.0) discard;",
	"  gl_FragColor = outColor;",
	"}"
].join("\n");
const PIXEL_AA_FRAG_GL1 = [
	"precision highp float;",
	"uniform sampler2D uSampler;",
	"varying vec2 vTexel;",
	"varying vec4 vFrameBounds;",
	"varying vec4 vScaleAndInv;",
	"varying vec4 vColor;",
	"void main() {",
	"  vec2 seam = floor(vTexel + 0.5);",
	"  vec2 delta = (vTexel - seam) * vScaleAndInv.xy;",
	"  vec2 p = clamp(seam + clamp(delta, -0.5, 0.5), vFrameBounds.xy, vFrameBounds.zw) - 0.5;",
	"  vec2 p0 = floor(p);",
	"  vec2 f = p - p0;",
	"  vec2 inv = vScaleAndInv.zw;",
	"  vec2 c0 = clamp(p0 + 0.5, vFrameBounds.xy, vFrameBounds.zw) * inv;",
	"  vec2 c1 = clamp(p0 + 1.5, vFrameBounds.xy, vFrameBounds.zw) * inv;",
	"  vec4 t00 = texture2D(uSampler, vec2(c0.x, c0.y));",
	"  vec4 t10 = texture2D(uSampler, vec2(c1.x, c0.y));",
	"  vec4 t01 = texture2D(uSampler, vec2(c0.x, c1.y));",
	"  vec4 t11 = texture2D(uSampler, vec2(c1.x, c1.y));",
	"  vec4 tex = mix(mix(t00, t10, f.x), mix(t01, t11, f.x), f.y);",
	"  vec4 outColor = vec4(tex.rgb * vColor.rgb * vColor.a, tex.a * vColor.a);",
	"  if (outColor.a <= 0.0) discard;",
	"  gl_FragColor = outColor;",
	"}"
].join("\n");
function compileShader$1(gl, type, src) {
	const s = gl.createShader(type);
	if (!s) throw new Error("Stage2D PixelAA: createShader failed");
	gl.shaderSource(s, src);
	gl.compileShader(s);
	if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
		const log = gl.getShaderInfoLog(s) || "unknown";
		gl.deleteShader(s);
		throw new Error(`Stage2D PixelAA shader compile error: ${log}`);
	}
	return s;
}
var PixelAaBatcher = class {
	gl;
	isWebGL2;
	bindSlot0;
	program = null;
	uResolution = null;
	vbo = null;
	vao = null;
	linearSampler = null;
	quadIbo = null;
	vertBuf = new ArrayBuffer(MAX_VERTS$1 * VERT_STRIDE$1);
	vertF32 = new Float32Array(this.vertBuf);
	vertU32 = new Uint32Array(this.vertBuf);
	iconCount = 0;
	curTex = null;
	lastResW = -1;
	lastResH = -1;
	frameIcons = 0;
	frameDraws = 0;
	constructor(gl, isWebGL2, sharedQuadIbo, bindSlot0) {
		this.gl = gl;
		this.isWebGL2 = isWebGL2;
		this.bindSlot0 = bindSlot0;
		this.initGl(sharedQuadIbo);
	}
	get pending() {
		return this.iconCount;
	}
	resetFrameStats() {
		this.frameIcons = 0;
		this.frameDraws = 0;
	}
	initGl(sharedQuadIbo) {
		const gl = this.gl;
		this.quadIbo = sharedQuadIbo;
		const vs = compileShader$1(gl, gl.VERTEX_SHADER, PIXEL_AA_VERT_SRC);
		const fs = compileShader$1(gl, gl.FRAGMENT_SHADER, this.isWebGL2 ? PIXEL_AA_FRAG_GL2 : PIXEL_AA_FRAG_GL1);
		const prog = gl.createProgram();
		if (!prog) throw new Error("Stage2D PixelAA: createProgram failed");
		gl.attachShader(prog, vs);
		gl.attachShader(prog, fs);
		gl.bindAttribLocation(prog, 0, "aPos");
		gl.bindAttribLocation(prog, 1, "aTexel");
		gl.bindAttribLocation(prog, 2, "aFrameBounds");
		gl.bindAttribLocation(prog, 3, "aScaleAndInv");
		gl.bindAttribLocation(prog, 4, "aColor");
		gl.linkProgram(prog);
		gl.deleteShader(vs);
		gl.deleteShader(fs);
		if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
			const log = gl.getProgramInfoLog(prog) || "unknown";
			gl.deleteProgram(prog);
			throw new Error(`Stage2D PixelAA program link error: ${log}`);
		}
		this.program = prog;
		this.uResolution = gl.getUniformLocation(prog, "uResolution");
		gl.useProgram(prog);
		const locSampler = gl.getUniformLocation(prog, "uSampler");
		if (locSampler) gl.uniform1i(locSampler, 0);
		this.lastResW = -1;
		this.lastResH = -1;
		const vbo = gl.createBuffer();
		if (!vbo) throw new Error("Stage2D PixelAA: createBuffer failed");
		this.vbo = vbo;
		gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
		gl.bufferData(gl.ARRAY_BUFFER, this.vertBuf.byteLength, gl.STREAM_DRAW);
		if (this.isWebGL2) {
			const gl2 = gl;
			const vao = gl2.createVertexArray();
			this.vao = vao;
			gl2.bindVertexArray(vao);
			gl2.bindBuffer(gl.ARRAY_BUFFER, vbo);
			gl2.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, sharedQuadIbo);
			this.setupAttribs();
			gl2.bindVertexArray(null);
			const sampler = gl2.createSampler();
			this.linearSampler = sampler;
			if (sampler) {
				gl2.samplerParameteri(sampler, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
				gl2.samplerParameteri(sampler, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
				gl2.samplerParameteri(sampler, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
				gl2.samplerParameteri(sampler, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
			}
		}
	}
	setupAttribs() {
		const gl = this.gl;
		gl.enableVertexAttribArray(0);
		gl.vertexAttribPointer(0, 2, gl.FLOAT, false, VERT_STRIDE$1, 0);
		gl.enableVertexAttribArray(1);
		gl.vertexAttribPointer(1, 2, gl.FLOAT, false, VERT_STRIDE$1, 8);
		gl.enableVertexAttribArray(2);
		gl.vertexAttribPointer(2, 4, gl.FLOAT, false, VERT_STRIDE$1, 16);
		gl.enableVertexAttribArray(3);
		gl.vertexAttribPointer(3, 4, gl.FLOAT, false, VERT_STRIDE$1, 32);
		gl.enableVertexAttribArray(4);
		gl.vertexAttribPointer(4, 4, gl.UNSIGNED_BYTE, true, VERT_STRIDE$1, 48);
	}
	push(tex, m, x0, y0, x1, y1, cutX, cutY, cutW, cutH, texW, texH, flipX, flipY, tintColor, alpha, resW, resH) {
		let flushed = false;
		if (this.iconCount >= MAX_ICONS || this.curTex !== null && this.curTex !== tex) flushed = this.flush(resW, resH);
		this.curTex = tex;
		const a = m.a, b = m.b, c = m.c, d = m.d, tx = m.tx, ty = m.ty;
		const dx = Math.abs(x1 - x0);
		const dy = Math.abs(y1 - y0);
		const screenW = Math.hypot(a * dx, b * dx);
		const screenH = Math.hypot(c * dy, d * dy);
		const scaleX = Math.max(1, screenW / Math.max(1, cutW));
		const scaleY = Math.max(1, screenH / Math.max(1, cutH));
		const invW = 1 / Math.max(1, texW);
		const invH = 1 / Math.max(1, texH);
		const minX = cutX + .5;
		const minY = cutY + .5;
		const maxX = Math.max(minX, cutX + cutW - .5);
		const maxY = Math.max(minY, cutY + cutH - .5);
		const tx0 = flipX ? cutX + cutW : cutX;
		const tx1 = flipX ? cutX : cutX + cutW;
		const ty0 = flipY ? cutY + cutH : cutY;
		const ty1 = flipY ? cutY : cutY + cutH;
		const abgr = packColorAbgr(tintColor, alpha);
		const f32 = this.vertF32;
		const u32 = this.vertU32;
		let off = this.iconCount * 4 * VERT_FLOATS$1;
		f32[off] = a * x0 + c * y0 + tx;
		f32[off + 1] = b * x0 + d * y0 + ty;
		f32[off + 2] = tx0;
		f32[off + 3] = ty0;
		f32[off + 4] = minX;
		f32[off + 5] = minY;
		f32[off + 6] = maxX;
		f32[off + 7] = maxY;
		f32[off + 8] = scaleX;
		f32[off + 9] = scaleY;
		f32[off + 10] = invW;
		f32[off + 11] = invH;
		u32[off + 12] = abgr;
		off += VERT_FLOATS$1;
		f32[off] = a * x1 + c * y0 + tx;
		f32[off + 1] = b * x1 + d * y0 + ty;
		f32[off + 2] = tx1;
		f32[off + 3] = ty0;
		f32[off + 4] = minX;
		f32[off + 5] = minY;
		f32[off + 6] = maxX;
		f32[off + 7] = maxY;
		f32[off + 8] = scaleX;
		f32[off + 9] = scaleY;
		f32[off + 10] = invW;
		f32[off + 11] = invH;
		u32[off + 12] = abgr;
		off += VERT_FLOATS$1;
		f32[off] = a * x1 + c * y1 + tx;
		f32[off + 1] = b * x1 + d * y1 + ty;
		f32[off + 2] = tx1;
		f32[off + 3] = ty1;
		f32[off + 4] = minX;
		f32[off + 5] = minY;
		f32[off + 6] = maxX;
		f32[off + 7] = maxY;
		f32[off + 8] = scaleX;
		f32[off + 9] = scaleY;
		f32[off + 10] = invW;
		f32[off + 11] = invH;
		u32[off + 12] = abgr;
		off += VERT_FLOATS$1;
		f32[off] = a * x0 + c * y1 + tx;
		f32[off + 1] = b * x0 + d * y1 + ty;
		f32[off + 2] = tx0;
		f32[off + 3] = ty1;
		f32[off + 4] = minX;
		f32[off + 5] = minY;
		f32[off + 6] = maxX;
		f32[off + 7] = maxY;
		f32[off + 8] = scaleX;
		f32[off + 9] = scaleY;
		f32[off + 10] = invW;
		f32[off + 11] = invH;
		u32[off + 12] = abgr;
		this.iconCount++;
		return flushed;
	}
	flush(resW, resH) {
		const count = this.iconCount;
		const tex = this.curTex;
		if (count === 0 || !tex || !this.program || !this.vbo || !this.quadIbo) {
			this.iconCount = 0;
			this.curTex = null;
			return false;
		}
		const gl = this.gl;
		gl.useProgram(this.program);
		if (this.uResolution && (this.lastResW !== resW || this.lastResH !== resH)) {
			gl.uniform2f(this.uResolution, resW, resH);
			this.lastResW = resW;
			this.lastResH = resH;
		}
		this.bindSlot0(tex);
		if (this.isWebGL2 && this.linearSampler) gl.bindSampler(0, this.linearSampler);
		if (this.isWebGL2 && this.vao) {
			gl.bindVertexArray(this.vao);
			gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
		} else {
			gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
			gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.quadIbo);
			this.setupAttribs();
		}
		gl.bufferData(gl.ARRAY_BUFFER, this.vertF32.subarray(0, count * 4 * VERT_FLOATS$1), gl.STREAM_DRAW);
		gl.drawElements(gl.TRIANGLES, count * 6, gl.UNSIGNED_SHORT, 0);
		if (this.isWebGL2 && this.linearSampler) gl.bindSampler(0, null);
		this.frameIcons += count;
		this.frameDraws++;
		this.iconCount = 0;
		this.curTex = null;
		return true;
	}
	onContextLost() {
		this.iconCount = 0;
		this.curTex = null;
		this.lastResW = -1;
		this.lastResH = -1;
		this.program = null;
		this.uResolution = null;
		this.vbo = null;
		this.vao = null;
		this.linearSampler = null;
		this.quadIbo = null;
	}
	destroy(contextLost) {
		this.iconCount = 0;
		this.curTex = null;
		if (!contextLost) try {
			const gl = this.gl;
			if (this.isWebGL2) {
				const gl2 = gl;
				if (this.vao) gl2.deleteVertexArray(this.vao);
				if (this.linearSampler) gl2.deleteSampler(this.linearSampler);
			}
			if (this.vbo) gl.deleteBuffer(this.vbo);
			if (this.program) gl.deleteProgram(this.program);
		} catch {}
		this.vao = null;
		this.linearSampler = null;
		this.vbo = null;
		this.program = null;
		this.uResolution = null;
		this.quadIbo = null;
	}
};
// src/renderer-gl.ts
const MAX_VERTS = 16384;
const MAX_QUADS = 4096;
const MAX_INDICES = 32768;
const VERT_FLOATS = 7;
const VERT_STRIDE = 28;
const MODE_MULTIPLY = 0;
const MODE_FILL = 1;
const MODE_SOLID = 2;
const BATCH_MAX_UNITS = 8;
const INST_FLOATS = 11;
const INST_STRIDE = 44;
const INST_VERT_SRC = [
	"#version 300 es",
	"precision highp float;",
	"uniform vec2 uResolution;",
	"layout(location = 0) in vec2 aCorner;",
	"layout(location = 1) in vec4 aInstMat;",
	"layout(location = 2) in vec2 aInstTrans;",
	"layout(location = 3) in vec4 aInstUv;",
	"layout(location = 4) in vec4 aInstColor;",
	"out vec2 vUv;",
	"out vec4 vColor;",
	"void main() {",
	"  vec2 p = vec2(",
	"    aInstMat.x * aCorner.x + aInstMat.z * aCorner.y + aInstTrans.x,",
	"    aInstMat.y * aCorner.x + aInstMat.w * aCorner.y + aInstTrans.y",
	"  );",
	"  vec2 clip = (p / uResolution) * 2.0 - 1.0;",
	"  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);",
	"  vUv = mix(aInstUv.xy, aInstUv.zw, aCorner);",
	"  vColor = aInstColor;",
	"}"
].join("\n");
const INST_FRAG_SRC = [
	"#version 300 es",
	"precision mediump float;",
	"uniform sampler2D uSampler;",
	"in highp vec2 vUv;",
	"in vec4 vColor;",
	"out vec4 outColor;",
	"void main() {",
	"  vec4 tex = texture(uSampler, vUv);",
	"  outColor = vec4(tex.rgb * vColor.rgb * vColor.a, tex.a * vColor.a);",
	"}"
].join("\n");
function applyGlBlendMode(gl, mode) {
	if (mode === BlendModes.ADD) gl.blendFunc(gl.ONE, gl.ONE);
	else if (mode === BlendModes.MULTIPLY) gl.blendFunc(gl.DST_COLOR, gl.ONE_MINUS_SRC_ALPHA);
	else if (mode === BlendModes.SCREEN) gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR);
	else gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
}
const VERT_SRC = [
	"precision highp float;",
	"uniform vec2 uResolution;",
	"attribute vec2 aPos;",
	"attribute vec2 aUv;",
	"attribute vec4 aColor;",
	"attribute float aUnit;",
	"attribute float aMode;",
	"varying vec2 vUv;",
	"varying vec4 vColor;",
	"varying float vUnit;",
	"varying float vMode;",
	"void main() {",
	"  vec2 clip = (aPos / uResolution) * 2.0 - 1.0;",
	"  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);",
	"  vUv = aUv;",
	"  vColor = aColor;",
	"  vUnit = aUnit;",
	"  vMode = aMode;",
	"}"
].join("\n");
function buildSamplerTree(lo, hi, indent) {
	if (lo === hi) return [`${indent}return texture2D(uSamplers[${lo}], uv);`];
	const mid = lo + hi >> 1;
	return [
		`${indent}if (u < ${mid}.5) {`,
		...buildSamplerTree(lo, mid, indent + "  "),
		`${indent}} else {`,
		...buildSamplerTree(mid + 1, hi, indent + "  "),
		`${indent}}`
	];
}
const SINGLE_FRAG_SRC = [
	"precision mediump float;",
	"uniform sampler2D uSampler;",
	"varying highp vec2 vUv;",
	"varying vec4 vColor;",
	"varying float vMode;",
	"void main() {",
	"  if (vMode > 1.5) {",
	"    gl_FragColor = vec4(vColor.rgb * vColor.a, vColor.a);",
	"    return;",
	"  }",
	"  vec4 tex = texture2D(uSampler, vUv);",
	"  if (vMode > 0.5) {",
	"    float a = tex.a * vColor.a;",
	"    gl_FragColor = vec4(vColor.rgb * a, a);",
	"  } else {",
	"    gl_FragColor = vec4(tex.rgb * vColor.rgb * vColor.a, tex.a * vColor.a);",
	"  }",
	"}"
].join("\n");
function buildFragSrc(units) {
	return [
		"precision mediump float;",
		`uniform sampler2D uSamplers[${units}];`,
		"varying highp vec2 vUv;",
		"varying vec4 vColor;",
		"varying float vUnit;",
		"varying float vMode;",
		"vec4 sampleUnit(float u, highp vec2 uv) {",
		...buildSamplerTree(0, units - 1, "  "),
		"}",
		"void main() {",
		"  if (vMode > 1.5) {",
		"    gl_FragColor = vec4(vColor.rgb * vColor.a, vColor.a);",
		"    return;",
		"  }",
		"  vec4 tex = sampleUnit(vUnit, vUv);",
		"  if (vMode > 0.5) {",
		"    float a = tex.a * vColor.a;",
		"    gl_FragColor = vec4(vColor.rgb * a, a);",
		"  } else {",
		"    gl_FragColor = vec4(tex.rgb * vColor.rgb * vColor.a, tex.a * vColor.a);",
		"  }",
		"}"
	].join("\n");
}
function compileShader(gl, type, src) {
	const sh = gl.createShader(type);
	if (!sh) throw new Error("Stage2D: createShader failed");
	gl.shaderSource(sh, src);
	gl.compileShader(sh);
	if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
		const log = gl.getShaderInfoLog(sh) || "unknown";
		gl.deleteShader(sh);
		throw new Error(`Stage2D shader compile error: ${log}`);
	}
	return sh;
}
function isPow2(v) {
	return v > 0 && (v & v - 1) === 0;
}
function multiplyMat(parent, x, y, sx, sy, rot, out, skewX = 0, skewY = 0) {
	let la, lb, lc, ld;
	if (skewX === 0 && skewY === 0) {
		if (rot === 0) {
			la = sx;
			lb = 0;
			lc = 0;
			ld = sy;
		} else {
			const cs = Math.cos(rot), sn = Math.sin(rot);
			la = cs * sx;
			lb = sn * sx;
			lc = -sn * sy;
			ld = cs * sy;
		}
	} else {
		la = Math.cos(rot + skewY) * sx;
		lb = Math.sin(rot + skewY) * sx;
		lc = -Math.sin(rot - skewX) * sy;
		ld = Math.cos(rot - skewX) * sy;
	}
	out.a = parent.a * la + parent.c * lb;
	out.b = parent.b * la + parent.d * lb;
	out.c = parent.a * lc + parent.c * ld;
	out.d = parent.b * lc + parent.d * ld;
	out.tx = parent.a * x + parent.c * y + parent.tx;
	out.ty = parent.b * x + parent.d * y + parent.ty;
	return out;
}
const pathX = /* @__PURE__ */ new Float64Array(2048);
const pathY = /* @__PURE__ */ new Float64Array(2048);
const subStarts = /* @__PURE__ */ new Int32Array(256);
const subLens = /* @__PURE__ */ new Int32Array(256);
const subClosed = /* @__PURE__ */ new Uint8Array(256);
const earIdx = /* @__PURE__ */ new Int32Array(2048);
const gfxStateStack = [];
let buildXy = /* @__PURE__ */ new Float32Array(2048);
let buildRgb = /* @__PURE__ */ new Uint32Array(1024);
let buildAlphas = /* @__PURE__ */ new Float32Array(1024);
let buildAbgr1 = /* @__PURE__ */ new Uint32Array(1024);
let buildInds = /* @__PURE__ */ new Uint16Array(3072);
let buildV = 0;
let buildI = 0;
let buildPureQuads = true;
let buildHasScaleCurves = false;
let buildMinX = 1e400;
let buildMinY = 1e400;
let buildMaxX = -1e400;
let buildMaxY = -1e400;
function ensureBuildVerts(needed) {
	if (needed <= buildRgb.length) return;
	let cap = buildRgb.length;
	while (cap < needed) cap <<= 1;
	const nXy = new Float32Array(cap * 2);
	nXy.set(buildXy);
	buildXy = nXy;
	const nRgb = new Uint32Array(cap);
	nRgb.set(buildRgb);
	buildRgb = nRgb;
	const nA = new Float32Array(cap);
	nA.set(buildAlphas);
	buildAlphas = nA;
	const nAb = new Uint32Array(cap);
	nAb.set(buildAbgr1);
	buildAbgr1 = nAb;
}
function ensureBuildInds(needed) {
	if (needed <= buildInds.length) return;
	let cap = buildInds.length;
	while (cap < needed) cap <<= 1;
	const nI = new Uint16Array(cap);
	nI.set(buildInds);
	buildInds = nI;
}
function buildTrackBounds(x, y) {
	if (x < buildMinX) buildMinX = x;
	if (x > buildMaxX) buildMaxX = x;
	if (y < buildMinY) buildMinY = y;
	if (y > buildMaxY) buildMaxY = y;
}
function buildQuadPts(x0, y0, x1, y1, x2, y2, x3, y3, rgb, alpha) {
	if (buildV + 4 > 65535) return;
	ensureBuildVerts(buildV + 4);
	ensureBuildInds(buildI + 6);
	const baseV = buildV;
	const abgr = packColorAbgr(rgb, alpha);
	let xyI = baseV * 2;
	buildXy[xyI++] = x0;
	buildXy[xyI++] = y0;
	buildTrackBounds(x0, y0);
	buildXy[xyI++] = x1;
	buildXy[xyI++] = y1;
	buildTrackBounds(x1, y1);
	buildXy[xyI++] = x2;
	buildXy[xyI++] = y2;
	buildTrackBounds(x2, y2);
	buildXy[xyI++] = x3;
	buildXy[xyI++] = y3;
	buildTrackBounds(x3, y3);
	for (let k = 0; k < 4; k++) {
		buildRgb[baseV + k] = rgb;
		buildAlphas[baseV + k] = alpha;
		buildAbgr1[baseV + k] = abgr;
	}
	buildInds[buildI++] = baseV;
	buildInds[buildI++] = baseV + 1;
	buildInds[buildI++] = baseV + 2;
	buildInds[buildI++] = baseV;
	buildInds[buildI++] = baseV + 2;
	buildInds[buildI++] = baseV + 3;
	buildV = baseV + 4;
}
function buildRect(x, y, w, h, rgb, alpha) {
	buildQuadPts(x, y, x + w, y, x + w, y + h, x, y + h, rgb, alpha);
}
function buildTri(x0, y0, x1, y1, x2, y2, rgb, alpha) {
	if (buildV + 3 > 65535) return;
	buildPureQuads = false;
	ensureBuildVerts(buildV + 3);
	ensureBuildInds(buildI + 3);
	const baseV = buildV;
	const abgr = packColorAbgr(rgb, alpha);
	let xyI = baseV * 2;
	buildXy[xyI++] = x0;
	buildXy[xyI++] = y0;
	buildTrackBounds(x0, y0);
	buildXy[xyI++] = x1;
	buildXy[xyI++] = y1;
	buildTrackBounds(x1, y1);
	buildXy[xyI++] = x2;
	buildXy[xyI++] = y2;
	buildTrackBounds(x2, y2);
	for (let k = 0; k < 3; k++) {
		buildRgb[baseV + k] = rgb;
		buildAlphas[baseV + k] = alpha;
		buildAbgr1[baseV + k] = abgr;
	}
	buildInds[buildI++] = baseV;
	buildInds[buildI++] = baseV + 1;
	buildInds[buildI++] = baseV + 2;
	buildV = baseV + 3;
}
function buildLineSeg(x0, y0, x1, y1, halfW, rgb, alpha) {
	const dx = x1 - x0;
	const dy = y1 - y0;
	const len = Math.hypot(dx, dy);
	if (len < 1e-6) return;
	const nx = -dy / len * halfW;
	const ny = dx / len * halfW;
	buildQuadPts(x0 + nx, y0 + ny, x1 + nx, y1 + ny, x1 - nx, y1 - ny, x0 - nx, y0 - ny, rgb, alpha);
}
const UNIT_COS = [];
const UNIT_SIN = [];
for (let segs = 6; segs <= 64; segs++) {
	const cs = new Float32Array(segs);
	const sn = new Float32Array(segs);
	const step = Math.PI * 2 / segs;
	for (let i = 0; i < segs; i++) {
		cs[i] = Math.cos(i * step);
		sn[i] = Math.sin(i * step);
	}
	UNIT_COS[segs] = cs;
	UNIT_SIN[segs] = sn;
}
function buildEllipseFill(cx, cy, rx, ry, scale, rgb, alpha) {
	if (rx <= 0 || ry <= 0) return;
	buildHasScaleCurves = true;
	buildPureQuads = false;
	const segs = Math.max(12, Math.min(64, Math.ceil(Math.PI * 2 * Math.max(rx, ry) * scale / 3)));
	if (buildV + segs + 1 > 65535) return;
	ensureBuildVerts(buildV + segs + 1);
	ensureBuildInds(buildI + segs * 3);
	const baseV = buildV;
	const abgr = packColorAbgr(rgb, alpha);
	let xyI = baseV * 2;
	buildXy[xyI++] = cx;
	buildXy[xyI++] = cy;
	buildRgb[baseV] = rgb;
	buildAlphas[baseV] = alpha;
	buildAbgr1[baseV] = abgr;
	const csLut = UNIT_COS[segs];
	const snLut = UNIT_SIN[segs];
	for (let i = 0; i < segs; i++) {
		buildXy[xyI++] = cx + csLut[i] * rx;
		buildXy[xyI++] = cy + snLut[i] * ry;
		buildRgb[baseV + 1 + i] = rgb;
		buildAlphas[baseV + 1 + i] = alpha;
		buildAbgr1[baseV + 1 + i] = abgr;
	}
	buildTrackBounds(cx - rx, cy - ry);
	buildTrackBounds(cx + rx, cy + ry);
	for (let i = 0; i < segs; i++) {
		buildInds[buildI++] = baseV;
		buildInds[buildI++] = baseV + 1 + i;
		buildInds[buildI++] = baseV + 1 + (i + 1) % segs;
	}
	buildV = baseV + segs + 1;
}
function buildEllipseStroke(cx, cy, rx, ry, lw, scale, rgb, alpha) {
	if (rx <= 0 || ry <= 0 || lw <= 0) return;
	buildHasScaleCurves = true;
	buildPureQuads = false;
	const half = lw * .5;
	const segs = Math.max(12, Math.min(64, Math.ceil(Math.PI * 2 * Math.max(rx, ry) * scale / 3)));
	if (buildV + segs * 2 > 65535) return;
	const orx = rx + half, ory = ry + half;
	const irx = Math.max(0, rx - half), iry = Math.max(0, ry - half);
	ensureBuildVerts(buildV + segs * 2);
	ensureBuildInds(buildI + segs * 6);
	const baseV = buildV;
	const abgr = packColorAbgr(rgb, alpha);
	let xyI = baseV * 2;
	const csLut = UNIT_COS[segs];
	const snLut = UNIT_SIN[segs];
	for (let i = 0; i < segs; i++) {
		const cs = csLut[i], sn = snLut[i];
		const vi = baseV + i * 2;
		buildXy[xyI++] = cx + cs * orx;
		buildXy[xyI++] = cy + sn * ory;
		buildXy[xyI++] = cx + cs * irx;
		buildXy[xyI++] = cy + sn * iry;
		buildRgb[vi] = rgb;
		buildAlphas[vi] = alpha;
		buildAbgr1[vi] = abgr;
		buildRgb[vi + 1] = rgb;
		buildAlphas[vi + 1] = alpha;
		buildAbgr1[vi + 1] = abgr;
	}
	buildTrackBounds(cx - orx, cy - ory);
	buildTrackBounds(cx + orx, cy + ory);
	for (let i = 0; i < segs; i++) {
		const next = (i + 1) % segs;
		const o0 = baseV + i * 2, i0 = o0 + 1;
		const o1 = baseV + next * 2, i1 = o1 + 1;
		buildInds[buildI++] = o0;
		buildInds[buildI++] = o1;
		buildInds[buildI++] = i1;
		buildInds[buildI++] = o0;
		buildInds[buildI++] = i1;
		buildInds[buildI++] = i0;
	}
	buildV = baseV + segs * 2;
}
function buildRoundedRectPoly(x, y, w, h, radius) {
	const r = Math.max(0, Math.min(radius, w * .5, h * .5));
	if (r < .5) {
		pathX[0] = x;
		pathY[0] = y;
		pathX[1] = x + w;
		pathY[1] = y;
		pathX[2] = x + w;
		pathY[2] = y + h;
		pathX[3] = x;
		pathY[3] = y + h;
		return 4;
	}
	const seg = r <= 4 ? 3 : r <= 12 ? 5 : 8;
	let n = 0;
	const c0x = x + w - r, c0y = y + r;
	const c1x = x + w - r, c1y = y + h - r;
	const c2x = x + r, c2y = y + h - r;
	const c3x = x + r, c3y = y + r;
	const cxs = [
		c0x,
		c1x,
		c2x,
		c3x
	];
	const cys = [
		c0y,
		c1y,
		c2y,
		c3y
	];
	const a0s = [
		-Math.PI * .5,
		0,
		Math.PI * .5,
		Math.PI
	];
	for (let c = 0; c < 4; c++) {
		const cx = cxs[c], cy = cys[c], a0 = a0s[c];
		for (let s = 0; s <= seg; s++) {
			const ang = a0 + Math.PI * .5 * s / seg;
			pathX[n] = cx + Math.cos(ang) * r;
			pathY[n] = cy + Math.sin(ang) * r;
			n++;
		}
	}
	return n;
}
function buildConvexFan(start, count, rgb, alpha) {
	if (count < 3 || buildV + count + 1 > 65535) return;
	buildPureQuads = false;
	let cx = 0, cy = 0;
	for (let i = 0; i < count; i++) {
		cx += pathX[start + i];
		cy += pathY[start + i];
	}
	cx /= count;
	cy /= count;
	ensureBuildVerts(buildV + count + 1);
	ensureBuildInds(buildI + count * 3);
	const baseV = buildV;
	const abgr = packColorAbgr(rgb, alpha);
	let xyI = baseV * 2;
	buildXy[xyI++] = cx;
	buildXy[xyI++] = cy;
	buildRgb[baseV] = rgb;
	buildAlphas[baseV] = alpha;
	buildAbgr1[baseV] = abgr;
	for (let i = 0; i < count; i++) {
		const px = pathX[start + i], py = pathY[start + i];
		buildXy[xyI++] = px;
		buildXy[xyI++] = py;
		buildTrackBounds(px, py);
		buildRgb[baseV + 1 + i] = rgb;
		buildAlphas[baseV + 1 + i] = alpha;
		buildAbgr1[baseV + 1 + i] = abgr;
	}
	for (let i = 0; i < count; i++) {
		buildInds[buildI++] = baseV;
		buildInds[buildI++] = baseV + 1 + i;
		buildInds[buildI++] = baseV + 1 + (i + 1) % count;
	}
	buildV = baseV + count + 1;
}
function pointInTri(px, py, ax, ay, bx, by, cx, cy) {
	const v0x = cx - ax, v0y = cy - ay;
	const v1x = bx - ax, v1y = by - ay;
	const v2x = px - ax, v2y = py - ay;
	const dot00 = v0x * v0x + v0y * v0y;
	const dot01 = v0x * v1x + v0y * v1y;
	const dot02 = v0x * v2x + v0y * v2y;
	const dot11 = v1x * v1x + v1y * v1y;
	const dot12 = v1x * v2x + v1y * v2y;
	const denom = dot00 * dot11 - dot01 * dot01;
	if (Math.abs(denom) < 1e-12) return false;
	const inv = 1 / denom;
	const u = (dot11 * dot02 - dot01 * dot12) * inv;
	const v = (dot00 * dot12 - dot01 * dot02) * inv;
	return u >= 0 && v >= 0 && u + v <= 1;
}
function buildPolygonFill(start, rawCount, rgb, alpha) {
	let count = rawCount;
	if (count > 2) {
		const dx = pathX[start + count - 1] - pathX[start];
		const dy = pathY[start + count - 1] - pathY[start];
		if (dx * dx + dy * dy < 1e-8) count--;
	}
	if (count < 3) return;
	if (count === 3) {
		buildTri(pathX[start], pathY[start], pathX[start + 1], pathY[start + 1], pathX[start + 2], pathY[start + 2], rgb, alpha);
		return;
	}
	let area = 0;
	for (let i = 0; i < count; i++) {
		const j = (i + 1) % count;
		area += pathX[start + i] * pathY[start + j] - pathX[start + j] * pathY[start + i];
	}
	if (Math.abs(area) < 1e-8) return;
	const sign = area > 0 ? 1 : -1;
	let rem = Math.min(count, earIdx.length);
	for (let i = 0; i < rem; i++) earIdx[i] = start + i;
	let guard = rem * 4;
	let i = 0;
	while (rem > 3 && guard-- > 0) {
		const prev = earIdx[(i + rem - 1) % rem];
		const curr = earIdx[i % rem];
		const next = earIdx[(i + 1) % rem];
		const ax = pathX[prev], ay = pathY[prev];
		const bx = pathX[curr], by = pathY[curr];
		const cx = pathX[next], cy = pathY[next];
		if (((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) * sign > 1e-9) {
			let hasInside = false;
			for (let k = 0; k < rem; k++) {
				const p = earIdx[k];
				if (p === prev || p === curr || p === next) continue;
				if (pointInTri(pathX[p], pathY[p], ax, ay, bx, by, cx, cy)) {
					hasInside = true;
					break;
				}
			}
			if (!hasInside) {
				buildTri(ax, ay, bx, by, cx, cy, rgb, alpha);
				const pos = i % rem;
				for (let k = pos; k < rem - 1; k++) earIdx[k] = earIdx[k + 1];
				rem--;
				continue;
			}
		}
		i++;
	}
	if (rem === 3) buildTri(pathX[earIdx[0]], pathY[earIdx[0]], pathX[earIdx[1]], pathY[earIdx[1]], pathX[earIdx[2]], pathY[earIdx[2]], rgb, alpha);
	else if (rem > 3) {
		const root = earIdx[0];
		for (let k = 1; k < rem - 1; k++) buildTri(pathX[root], pathY[root], pathX[earIdx[k]], pathY[earIdx[k]], pathX[earIdx[k + 1]], pathY[earIdx[k + 1]], rgb, alpha);
	}
}
function buildPolylineStroke(start, count, closed, lw, rgb, alpha) {
	if (count < 2 || lw <= 0) return;
	const half = lw * .5;
	const segCount = closed ? count : count - 1;
	for (let i = 0; i < segCount; i++) {
		const a = start + i;
		const b = start + (i + 1) % count;
		buildLineSeg(pathX[a], pathY[a], pathX[b], pathY[b], half, rgb, alpha);
	}
}
function tessellateGraphics(g, scaleBucket) {
	buildV = 0;
	buildI = 0;
	buildPureQuads = true;
	buildHasScaleCurves = false;
	buildMinX = 1e400;
	buildMinY = 1e400;
	buildMaxX = -1e400;
	buildMaxY = -1e400;
	gfxStateStack.length = 0;
	let fillRgb = WHITE_RGB, fillA = 1;
	let lineW = 1, lineRgb = WHITE_RGB, lineA = 1;
	let pCount = 0;
	let subCount = 0;
	const tessScale = scaleBucket * .5;
	const startSub = (x, y) => {
		if (subCount >= subStarts.length || pCount >= pathX.length) return;
		subStarts[subCount] = pCount;
		subLens[subCount] = 1;
		subClosed[subCount] = 0;
		pathX[pCount] = x;
		pathY[pCount] = y;
		pCount++;
		subCount++;
	};
	const addPt = (x, y) => {
		if (pCount >= pathX.length) return;
		if (subCount === 0) {
			startSub(x, y);
			return;
		}
		pathX[pCount] = x;
		pathY[pCount] = y;
		pCount++;
		subLens[subCount - 1]++;
	};
	const ops = g.ops;
	const nums = g.nums;
	let ni = 0;
	for (let oi = 0; oi < g.opLen; oi++) {
		const op = ops[oi];
		switch (op) {
			case 22:
				gfxStateStack.push(fillRgb, fillA, lineW, lineRgb, lineA);
				break;
			case 23:
				if (gfxStateStack.length >= 5) {
					lineA = gfxStateStack.pop();
					lineRgb = gfxStateStack.pop();
					lineW = gfxStateStack.pop();
					fillA = gfxStateStack.pop();
					fillRgb = gfxStateStack.pop();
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
				if (fillA > 0 && w !== 0 && h !== 0) buildRect(x, y, w, h, fillRgb, fillA);
				break;
			}
			case 4: {
				const x = nums[ni++], y = nums[ni++], w = nums[ni++], h = nums[ni++];
				if (lineA > 0 && lineW > 0) {
					const hw = lineW * .5;
					buildRect(x - hw, y - hw, w + lineW, lineW, lineRgb, lineA);
					buildRect(x - hw, y + h - hw, w + lineW, lineW, lineRgb, lineA);
					buildRect(x - hw, y + hw, lineW, h - lineW, lineRgb, lineA);
					buildRect(x + w - hw, y + hw, lineW, h - lineW, lineRgb, lineA);
				}
				break;
			}
			case 5: {
				const x = nums[ni++], y = nums[ni++], w = nums[ni++], h = nums[ni++], r = nums[ni++];
				if (fillA > 0 && w > 0 && h > 0) buildConvexFan(0, buildRoundedRectPoly(x, y, w, h, r), fillRgb, fillA);
				break;
			}
			case 6: {
				const x = nums[ni++], y = nums[ni++], w = nums[ni++], h = nums[ni++], r = nums[ni++];
				if (lineA > 0 && lineW > 0 && w > 0 && h > 0) buildPolylineStroke(0, buildRoundedRectPoly(x, y, w, h, r), true, lineW, lineRgb, lineA);
				break;
			}
			case 7: {
				const cx = nums[ni++], cy = nums[ni++], r = nums[ni++];
				if (fillA > 0 && r > 0) buildEllipseFill(cx, cy, r, r, tessScale, fillRgb, fillA);
				break;
			}
			case 8: {
				const cx = nums[ni++], cy = nums[ni++], r = nums[ni++];
				if (lineA > 0 && lineW > 0 && r > 0) buildEllipseStroke(cx, cy, r, r, lineW, tessScale, lineRgb, lineA);
				break;
			}
			case 9: {
				const cx = nums[ni++], cy = nums[ni++], w = nums[ni++], h = nums[ni++];
				if (fillA > 0 && w > 0 && h > 0) buildEllipseFill(cx, cy, w * .5, h * .5, tessScale, fillRgb, fillA);
				break;
			}
			case 10: {
				const cx = nums[ni++], cy = nums[ni++], w = nums[ni++], h = nums[ni++];
				if (lineA > 0 && lineW > 0 && w > 0 && h > 0) buildEllipseStroke(cx, cy, w * .5, h * .5, lineW, tessScale, lineRgb, lineA);
				break;
			}
			case 11: {
				const x0 = nums[ni++], y0 = nums[ni++], x1 = nums[ni++], y1 = nums[ni++], x2 = nums[ni++], y2 = nums[ni++];
				if (fillA > 0) buildTri(x0, y0, x1, y1, x2, y2, fillRgb, fillA);
				break;
			}
			case 12: {
				const x0 = nums[ni++], y0 = nums[ni++], x1 = nums[ni++], y1 = nums[ni++], x2 = nums[ni++], y2 = nums[ni++];
				if (lineA > 0 && lineW > 0) {
					const hw = lineW * .5;
					buildLineSeg(x0, y0, x1, y1, hw, lineRgb, lineA);
					buildLineSeg(x1, y1, x2, y2, hw, lineRgb, lineA);
					buildLineSeg(x2, y2, x0, y0, hw, lineRgb, lineA);
				}
				break;
			}
			case 13: {
				const x0 = nums[ni++], y0 = nums[ni++], x1 = nums[ni++], y1 = nums[ni++];
				if (lineA > 0 && lineW > 0) buildLineSeg(x0, y0, x1, y1, lineW * .5, lineRgb, lineA);
				break;
			}
			case 14:
				pCount = 0;
				subCount = 0;
				break;
			case 15:
				startSub(nums[ni++], nums[ni++]);
				break;
			case 16:
				addPt(nums[ni++], nums[ni++]);
				break;
			case 17:
			case 18: {
				const cx = nums[ni++], cy = nums[ni++], r = nums[ni++];
				const a0 = nums[ni++], a1 = nums[ni++], ccw = nums[ni++] > .5;
				let delta = a1 - a0;
				if (ccw) {
					while (delta > 0) delta -= Math.PI * 2;
					if (delta === 0) delta = -Math.PI * 2;
				} else {
					while (delta < 0) delta += Math.PI * 2;
					if (delta === 0) delta = Math.PI * 2;
				}
				const segs = Math.max(6, Math.min(64, Math.ceil(Math.abs(delta) * r / 3)));
				if (op === 18) startSub(cx, cy);
				for (let s = 0; s <= segs; s++) {
					const ang = a0 + delta * s / segs;
					addPt(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r);
				}
				if (op === 18 && subCount > 0) subClosed[subCount - 1] = 1;
				break;
			}
			case 19:
				if (subCount > 0) subClosed[subCount - 1] = 1;
				break;
			case 20:
				if (fillA > 0) for (let s = 0; s < subCount; s++) buildPolygonFill(subStarts[s], subLens[s], fillRgb, fillA);
				break;
			case 21: if (lineA > 0 && lineW > 0) for (let s = 0; s < subCount; s++) buildPolylineStroke(subStarts[s], subLens[s], subClosed[s] === 1, lineW, lineRgb, lineA);
		}
	}
	const prev = g._glCache;
	if (prev && prev.rgb.length >= buildV && prev.indices.length >= buildI) {
		prev.version = g.version;
		prev.scaleBucket = scaleBucket;
		prev.hasScaleCurves = buildHasScaleCurves;
		prev.isPureQuads = buildPureQuads;
		prev.vertCount = buildV;
		prev.indexCount = buildI;
		prev.xy.set(buildXy.subarray(0, buildV * 2));
		prev.rgb.set(buildRgb.subarray(0, buildV));
		prev.alphas.set(buildAlphas.subarray(0, buildV));
		prev.abgr1.set(buildAbgr1.subarray(0, buildV));
		prev.indices.set(buildInds.subarray(0, buildI));
		prev.minX = buildMinX;
		prev.minY = buildMinY;
		prev.maxX = buildMaxX;
		prev.maxY = buildMaxY;
		return prev;
	}
	const cache = {
		version: g.version,
		scaleBucket,
		hasScaleCurves: buildHasScaleCurves,
		isPureQuads: buildPureQuads,
		vertCount: buildV,
		indexCount: buildI,
		xy: buildXy.slice(0, buildV * 2),
		rgb: buildRgb.slice(0, buildV),
		alphas: buildAlphas.slice(0, buildV),
		abgr1: buildAbgr1.slice(0, buildV),
		indices: buildInds.slice(0, buildI),
		minX: buildMinX,
		minY: buildMinY,
		maxX: buildMaxX,
		maxY: buildMaxY
	};
	g._glCache = cache;
	return cache;
}
var RendererGl = class extends EventEmitter {
	type = 2;
	canvas;
	gl;
	isWebGL2;
	maxTextures;
	batchMaxUnits;
	projectionMatrix = { val: /* @__PURE__ */ new Float32Array(16) };
	glTextureUnits;
	width;
	height;
	contextLost = false;
	frameId = 0;
	onContextLost = null;
	program = null;
	singleProgram = null;
	activeProgram = null;
	sdfBatcher = null;
	msdfBatcher = null;
	pixelAaBatcher = null;
	vbo = null;
	quadIbo = null;
	polyIbo = null;
	quadVao = null;
	polyVao = null;
	dummyTex = null;
	uResolution = null;
	uSingleResolution = null;
	locPos = -1;
	locUv = -1;
	locColor = -1;
	locUnit = -1;
	locMode = -1;
	vertBuf = new ArrayBuffer(MAX_VERTS * VERT_STRIDE);
	f32 = new Float32Array(this.vertBuf);
	u32 = new Uint32Array(this.vertBuf);
	indices = new Uint16Array(MAX_INDICES);
	vertCount = 0;
	indexCount = 0;
	batchIsPureQuads = true;
	batchTexs;
	batchTexCount = 0;
	curBlend = BlendModes.NORMAL;
	activeCustomHandler = null;
	boundTexCache;
	activeTexUnit = -1;
	batchStateBound = false;
	boundVao = null;
	boundArrayBuf = null;
	lastResW = -1;
	lastResH = -1;
	lastSingleResW = -1;
	lastSingleResH = -1;
	clipMinX = 0;
	clipMinY = 0;
	clipMaxX = 0;
	clipMaxY = 0;
	curDrawCalls = 0;
	curFlushes = 0;
	curQuads = 0;
	curTris = 0;
	curCulled = 0;
	curTexBinds = 0;
	lastStats = {
		drawCalls: 0,
		flushes: 0,
		quads: 0,
		tris: 0,
		culled: 0,
		texBinds: 0,
		batchMaxUnits: 8,
		sdfPanels: 0,
		sdfDraws: 0,
		msdfIcons: 0,
		msdfDraws: 0,
		pixelAaIcons: 0,
		pixelAaDraws: 0
	};
	scissorStack = [];
	matPool = [];
	sfMat = createMatrix2D();
	maskWorldMat = createMatrix2D();
	bindTextSlot0;
	activeFbo = null;
	activeFboTex = null;
	instProgram = null;
	instUres = null;
	instVao = null;
	instCornerVbo = null;
	instDataVbo = null;
	instStagingBuf = new ArrayBuffer(1024 * INST_STRIDE);
	instF32 = new Float32Array(this.instStagingBuf);
	instU32 = new Uint32Array(this.instStagingBuf);
	onLostDom;
	onRestoredDom;
	constructor(canvas, width, height, opts = {}) {
		super();
		this.canvas = canvas;
		this.width = Math.max(1, Math.round(width));
		this.height = Math.max(1, Math.round(height));
		const attrs = {
			alpha: opts.transparent ?? false,
			antialias: opts.antialias ?? false,
			depth: false,
			stencil: false,
			premultipliedAlpha: true,
			preserveDrawingBuffer: opts.preserveDrawingBuffer ?? false,
			powerPreference: opts.powerPreference ?? "high-performance"
		};
		const gl = opts.context ?? canvas.getContext("webgl2", attrs) ?? canvas.getContext("webgl", attrs);
		if (!gl) throw new Error("Stage2D: WebGL context unavailable");
		this.gl = gl;
		this.isWebGL2 = typeof gl.createVertexArray === "function" && typeof gl.bindVertexArray === "function" && typeof gl.createSampler === "function";
		const hwUnits = Number(gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS)) || 8;
		this.maxTextures = Math.max(1, Math.min(16, hwUnits));
		this.batchMaxUnits = Math.max(1, Math.min(BATCH_MAX_UNITS, this.maxTextures));
		this.lastStats.batchMaxUnits = this.batchMaxUnits;
		this.batchTexs = new Array(this.batchMaxUnits).fill(null);
		this.boundTexCache = new Array(this.maxTextures).fill(null);
		this.bindTextSlot0 = (tex) => this.bindTextureAt(0, tex);
		for (let i = 0; i < 32; i++) this.matPool.push(createMatrix2D());
		this.glTextureUnits = { bindUnits: (textures) => {
			for (let i = 0; i < textures.length; i++) {
				const t = textures[i];
				if (t === void 0) continue;
				this.bindTextureAt(i, t);
			}
		} };
		this.initGlResources();
		this.updateProjection();
		this.onLostDom = (e) => {
			e.preventDefault();
			this.contextLost = true;
			this.activeFbo = null;
			this.activeFboTex = null;
			this.boundTexCache.fill(null);
			this.activeTexUnit = -1;
			this.batchStateBound = false;
			this.activeProgram = null;
			this.boundVao = null;
			this.boundArrayBuf = null;
			this.lastResW = -1;
			this.lastResH = -1;
			this.lastSingleResW = -1;
			this.lastSingleResH = -1;
			this.sdfBatcher?.onContextLost();
			this.msdfBatcher?.onContextLost();
			this.pixelAaBatcher?.onContextLost();
			this.onContextLost?.();
			this.emit("contextlost");
		};
		this.onRestoredDom = () => {
			this.contextLost = false;
			this.initGlResources();
			this.updateProjection();
			this.emit("restored");
			this.emit("contextrestored");
		};
		canvas.addEventListener("webglcontextlost", this.onLostDom);
		canvas.addEventListener("webglcontextrestored", this.onRestoredDom);
	}
	stats() {
		return { ...this.lastStats };
	}
	recordCustomDraw(count = 1) {
		this.curDrawCalls += count;
	}
	/** State-cached texture binding shared across the Stage2D batcher and external CustomPass renderers. */
	bindTextureAt(unit, tex) {
		const target = tex ?? this.dummyTex;
		const gl = this.gl;
		if (this.activeTexUnit !== unit) {
			gl.activeTexture(gl.TEXTURE0 + unit);
			this.activeTexUnit = unit;
		}
		if (this.boundTexCache[unit] !== target) {
			gl.bindTexture(gl.TEXTURE_2D, target);
			this.boundTexCache[unit] = target;
			this.curTexBinds++;
		}
	}
	/** Ensure every texture unit `[0 .. count - 1]` holds a complete 2D texture (zero GL calls when already populated). */
	ensureTexUnitsValid(count) {
		const n = Math.min(count, this.boundTexCache.length);
		for (let i = 0; i < n; i++) if (this.boundTexCache[i] === null) this.bindTextureAt(i, this.dummyTex);
	}
	/** Mark program/VAO/VBO state dirty after an external CustomPass without wiping the shared texture-unit cache. */
	invalidateProgramState() {
		if (this.isWebGL2 && typeof this.gl.bindVertexArray === "function") this.gl.bindVertexArray(null);
		this.batchStateBound = false;
		this.activeProgram = null;
		this.boundVao = null;
		this.boundArrayBuf = null;
	}
	/** Ensure standard premultiplied alpha blending is active (no-op when already NORMAL). */
	ensureNormalBlend() {
		if (this.curBlend !== BlendModes.NORMAL) {
			this.curBlend = BlendModes.NORMAL;
			this.gl.blendFunc(this.gl.ONE, this.gl.ONE_MINUS_SRC_ALPHA);
		}
	}
	initGlResources() {
		const gl = this.gl;
		const linkBatchProg = (fragSrc) => {
			const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
			const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
			const prog = gl.createProgram();
			if (!prog) throw new Error("Stage2D: createProgram failed");
			gl.attachShader(prog, vs);
			gl.attachShader(prog, fs);
			gl.bindAttribLocation(prog, 0, "aPos");
			gl.bindAttribLocation(prog, 1, "aUv");
			gl.bindAttribLocation(prog, 2, "aColor");
			gl.bindAttribLocation(prog, 3, "aUnit");
			gl.bindAttribLocation(prog, 4, "aMode");
			gl.linkProgram(prog);
			gl.deleteShader(vs);
			gl.deleteShader(fs);
			if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
				const log = gl.getProgramInfoLog(prog) || "unknown";
				gl.deleteProgram(prog);
				throw new Error(`Stage2D program link error: ${log}`);
			}
			return prog;
		};
		const prog = linkBatchProg(buildFragSrc(this.batchMaxUnits));
		const singleProg = linkBatchProg(SINGLE_FRAG_SRC);
		this.program = prog;
		this.singleProgram = singleProg;
		this.uResolution = gl.getUniformLocation(prog, "uResolution");
		this.uSingleResolution = gl.getUniformLocation(singleProg, "uResolution");
		this.locPos = 0;
		this.locUv = 1;
		this.locColor = 2;
		this.locUnit = 3;
		this.locMode = 4;
		const vbo = gl.createBuffer();
		const quadIbo = gl.createBuffer();
		const polyIbo = gl.createBuffer();
		if (!vbo || !quadIbo || !polyIbo) throw new Error("Stage2D: createBuffer failed");
		this.vbo = vbo;
		this.quadIbo = quadIbo;
		this.polyIbo = polyIbo;
		const staticQuadIndices = new Uint16Array(MAX_QUADS * 6);
		for (let q = 0, v = 0, ii = 0; q < MAX_QUADS; q++, v += 4) {
			staticQuadIndices[ii++] = v;
			staticQuadIndices[ii++] = v + 1;
			staticQuadIndices[ii++] = v + 2;
			staticQuadIndices[ii++] = v;
			staticQuadIndices[ii++] = v + 2;
			staticQuadIndices[ii++] = v + 3;
		}
		gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
		gl.bufferData(gl.ARRAY_BUFFER, this.vertBuf.byteLength, gl.STREAM_DRAW);
		gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, quadIbo);
		gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, staticQuadIndices, gl.STATIC_DRAW);
		gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, polyIbo);
		gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, this.indices.byteLength, gl.STREAM_DRAW);
		if (this.isWebGL2) {
			const gl2 = gl;
			const quadVao = gl2.createVertexArray();
			this.quadVao = quadVao;
			gl2.bindVertexArray(quadVao);
			gl2.bindBuffer(gl.ARRAY_BUFFER, vbo);
			gl2.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, quadIbo);
			this.setupAttribs();
			const polyVao = gl2.createVertexArray();
			this.polyVao = polyVao;
			gl2.bindVertexArray(polyVao);
			gl2.bindBuffer(gl.ARRAY_BUFFER, vbo);
			gl2.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, polyIbo);
			this.setupAttribs();
			gl2.bindVertexArray(null);
		}
		const dummy = gl.createTexture();
		this.dummyTex = dummy;
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, dummy);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, /* @__PURE__ */ new Uint8Array(4));
		gl.useProgram(singleProg);
		if (this.uSingleResolution) {
			gl.uniform2f(this.uSingleResolution, this.width, this.height);
			this.lastSingleResW = this.width;
			this.lastSingleResH = this.height;
		} else {
			this.lastSingleResW = -1;
			this.lastSingleResH = -1;
		}
		const locSingleSampler = gl.getUniformLocation(singleProg, "uSampler");
		if (locSingleSampler) gl.uniform1i(locSingleSampler, 0);
		gl.useProgram(prog);
		if (this.uResolution) {
			gl.uniform2f(this.uResolution, this.width, this.height);
			this.lastResW = this.width;
			this.lastResH = this.height;
		} else {
			this.lastResW = -1;
			this.lastResH = -1;
		}
		const samplers = new Int32Array(this.batchMaxUnits);
		for (let i = 0; i < this.batchMaxUnits; i++) samplers[i] = i;
		for (let i = 0; i < this.maxTextures; i++) {
			gl.activeTexture(gl.TEXTURE0 + i);
			gl.bindTexture(gl.TEXTURE_2D, dummy);
			this.boundTexCache[i] = dummy;
		}
		this.activeTexUnit = this.maxTextures - 1;
		const locSamplers = gl.getUniformLocation(prog, "uSamplers[0]");
		if (locSamplers) gl.uniform1iv(locSamplers, samplers);
		gl.disable(gl.DEPTH_TEST);
		gl.disable(gl.CULL_FACE);
		gl.enable(gl.BLEND);
		gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
		if (this.sdfBatcher) this.sdfBatcher.initGl(quadIbo);
		else this.sdfBatcher = new SdfPanelBatcher(gl, this.isWebGL2, quadIbo);
		if (this.msdfBatcher) this.msdfBatcher.initGl(quadIbo);
		else this.msdfBatcher = new MsdfIconBatcher(gl, this.isWebGL2, quadIbo, this.bindTextSlot0);
		if (this.pixelAaBatcher) this.pixelAaBatcher.initGl(quadIbo);
		else this.pixelAaBatcher = new PixelAaBatcher(gl, this.isWebGL2, quadIbo, this.bindTextSlot0);
		this.curBlend = BlendModes.NORMAL;
		this.batchStateBound = false;
		this.activeProgram = null;
		this.boundVao = null;
		this.boundArrayBuf = null;
	}
	setupAttribs() {
		const gl = this.gl;
		if (this.locPos >= 0) {
			gl.enableVertexAttribArray(this.locPos);
			gl.vertexAttribPointer(this.locPos, 2, gl.FLOAT, false, VERT_STRIDE, 0);
		}
		if (this.locUv >= 0) {
			gl.enableVertexAttribArray(this.locUv);
			gl.vertexAttribPointer(this.locUv, 2, gl.FLOAT, false, VERT_STRIDE, 8);
		}
		if (this.locColor >= 0) {
			gl.enableVertexAttribArray(this.locColor);
			gl.vertexAttribPointer(this.locColor, 4, gl.UNSIGNED_BYTE, true, VERT_STRIDE, 16);
		}
		if (this.locUnit >= 0) {
			gl.enableVertexAttribArray(this.locUnit);
			gl.vertexAttribPointer(this.locUnit, 1, gl.FLOAT, false, VERT_STRIDE, 20);
		}
		if (this.locMode >= 0) {
			gl.enableVertexAttribArray(this.locMode);
			gl.vertexAttribPointer(this.locMode, 1, gl.FLOAT, false, VERT_STRIDE, 24);
		}
	}
	updateProjection() {
		const m = this.projectionMatrix.val;
		m.fill(0);
		m[0] = 2 / this.width;
		m[5] = -2 / this.height;
		m[10] = -1;
		m[12] = -1;
		m[13] = 1;
		m[15] = 1;
	}
	resize(width, height) {
		const w = Math.max(1, Math.round(width));
		const h = Math.max(1, Math.round(height));
		if (this.width === w && this.height === h && this.canvas.width === w && this.canvas.height === h) return;
		this.width = w;
		this.height = h;
		this.canvas.width = w;
		this.canvas.height = h;
		this.updateProjection();
	}
	uploadTextureSource(src) {
		if (this.contextLost) return;
		const gl = this.gl;
		const isNew = !src.glTexture;
		if (!src.glTexture) {
			src.glTexture = gl.createTexture();
			src.glWidth = 0;
			src.glHeight = 0;
		}
		if (!src.glTexture) return;
		this.bindTextureAt(0, src.glTexture);
		gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, src.premultiplyAlpha);
		gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
		const canRepeat = src.repeat && (this.isWebGL2 || isPow2(src.width) && isPow2(src.height));
		if (src.isRenderTarget) {
			const wrap = canRepeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
			const filt = src.filterMode === FilterMode.NEAREST ? gl.NEAREST : gl.LINEAR;
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filt);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filt);
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, src.width, src.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
			src.glWidth = src.width;
			src.glHeight = src.height;
			src.glRepeat = canRepeat;
			src.glPremultiplyAlpha = src.premultiplyAlpha;
			this.bindTextureAt(0, this.dummyTex);
		} else if (!isNew && src.glWidth === src.width && src.glHeight === src.height && src.glRepeat === canRepeat && src.glPremultiplyAlpha === src.premultiplyAlpha) {
			const rawBuf = src.image?.data;
			if (rawBuf instanceof Uint8Array || rawBuf instanceof Uint8ClampedArray) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, src.width, src.height, gl.RGBA, gl.UNSIGNED_BYTE, rawBuf);
			else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, src.image);
		} else {
			const wrap = canRepeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
			const filt = src.filterMode === FilterMode.NEAREST ? gl.NEAREST : gl.LINEAR;
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filt);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filt);
			const rawBuf = src.image?.data;
			if (rawBuf instanceof Uint8Array || rawBuf instanceof Uint8ClampedArray) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, src.width, src.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, rawBuf);
			else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src.image);
			src.glWidth = src.width;
			src.glHeight = src.height;
			src.glRepeat = canRepeat;
			src.glPremultiplyAlpha = src.premultiplyAlpha;
		}
		if (src.premultiplyAlpha) gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
		src.dirty = false;
	}
	setTextureFilter(src) {
		if (this.contextLost || !src.glTexture) return;
		const gl = this.gl;
		this.bindTextureAt(0, src.glTexture);
		const filt = src.filterMode === FilterMode.NEAREST ? gl.NEAREST : gl.LINEAR;
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filt);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filt);
	}
	deleteTextureSource(src) {
		if (!src.glTexture) return;
		for (let i = 0; i < this.boundTexCache.length; i++) if (this.boundTexCache[i] === src.glTexture) this.boundTexCache[i] = null;
		if (!this.contextLost) try {
			this.gl.deleteTexture(src.glTexture);
		} catch {}
		src.glTexture = null;
		src.glWidth = 0;
		src.glHeight = 0;
	}
	ensureGlTexture(src) {
		if (src.width <= 0 || src.height <= 0) return null;
		if (!src.glTexture || src.dirty) this.uploadTextureSource(src);
		return src.glTexture;
	}
	getDummyGlTexture() {
		return this.dummyTex;
	}
	ensureBatchState(singleTex = false) {
		const gl = this.gl;
		const wantProg = singleTex ? this.singleProgram : this.program;
		if (this.activeProgram !== wantProg) {
			gl.useProgram(wantProg);
			this.activeProgram = wantProg;
		}
		if (singleTex) {
			if (this.uSingleResolution && (this.lastSingleResW !== this.width || this.lastSingleResH !== this.height)) {
				gl.uniform2f(this.uSingleResolution, this.width, this.height);
				this.lastSingleResW = this.width;
				this.lastSingleResH = this.height;
			}
		} else if (this.uResolution && (this.lastResW !== this.width || this.lastResH !== this.height)) {
			gl.uniform2f(this.uResolution, this.width, this.height);
			this.lastResW = this.width;
			this.lastResH = this.height;
		}
		if (!this.batchStateBound) {
			applyGlBlendMode(gl, this.curBlend);
			this.batchStateBound = true;
		}
	}
	/** Full state restore for external callers that may have mutated viewport/blend/cull/depth/stencil/colorMask/textures/pixelStore/FBO directly. */
	restoreState() {
		const gl = this.gl;
		this.invalidateProgramState();
		this.boundTexCache.fill(null);
		this.activeTexUnit = -1;
		if (this.activeFboTex) this.evictTextureFromUnits(this.activeFboTex);
		if (typeof gl.bindFramebuffer === "function") gl.bindFramebuffer(gl.FRAMEBUFFER, this.activeFbo);
		if (typeof gl.pixelStorei === "function") {
			gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
			gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
			gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
			const gl2 = gl;
			if (gl2.UNPACK_ROW_LENGTH !== void 0) gl.pixelStorei(gl2.UNPACK_ROW_LENGTH, 0);
		}
		gl.viewport(0, 0, this.width, this.height);
		gl.disable(gl.DEPTH_TEST);
		if (gl.STENCIL_TEST !== void 0) gl.disable(gl.STENCIL_TEST);
		gl.disable(gl.CULL_FACE);
		if (typeof gl.depthMask === "function") gl.depthMask(true);
		if (typeof gl.frontFace === "function" && gl.CCW !== void 0) gl.frontFace(gl.CCW);
		if (typeof gl.colorMask === "function") gl.colorMask(true, true, true, true);
		gl.enable(gl.BLEND);
		if (typeof gl.blendEquation === "function" && gl.FUNC_ADD !== void 0) gl.blendEquation(gl.FUNC_ADD);
		this.ensureBatchState();
		this.applyCurrentScissor();
	}
	/** Evict `tex` (and populate any post-restore `null` slots with `dummyTex`) so binding its FBO never forms a GL feedback loop. */
	evictTextureFromUnits(tex) {
		for (let i = 0; i < this.boundTexCache.length; i++) if (this.boundTexCache[i] === tex || this.boundTexCache[i] === null) this.bindTextureAt(i, this.dummyTex);
	}
	setBlend(mode) {
		if (this.curBlend === mode) return;
		this.flushAll();
		this.curBlend = mode;
		if (this.batchStateBound) applyGlBlendMode(this.gl, mode);
	}
	assignTextureUnit(tex) {
		for (let i = 0; i < this.batchTexCount; i++) if (this.batchTexs[i] === tex) return i;
		if (this.batchTexCount >= this.batchMaxUnits) this.flush();
		const unit = this.batchTexCount++;
		this.batchTexs[unit] = tex;
		return unit;
	}
	reserve(verts, inds) {
		if (this.sdfBatcher?.pending) this.flushSdf();
		if (this.msdfBatcher?.pending) this.flushMsdf();
		if (this.pixelAaBatcher?.pending) this.flushPixelAa();
		if (this.vertCount + verts > MAX_VERTS || this.indexCount + inds > MAX_INDICES) this.flush();
	}
	ensureDynamicIndices() {
		if (!this.batchIsPureQuads) return;
		this.batchIsPureQuads = false;
		const ind = this.indices;
		for (let v = 0, ii = 0; v < this.vertCount; v += 4) {
			ind[ii++] = v;
			ind[ii++] = v + 1;
			ind[ii++] = v + 2;
			ind[ii++] = v;
			ind[ii++] = v + 2;
			ind[ii++] = v + 3;
		}
	}
	flushCustomHandler() {
		if (this.activeCustomHandler) {
			const h = this.activeCustomHandler;
			this.activeCustomHandler = null;
			h.flushStage2D?.(this);
			this.invalidateProgramState();
		}
	}
	flushSdf() {
		const sdf = this.sdfBatcher;
		if (!sdf || sdf.pending === 0 || this.contextLost) return;
		const count = sdf.pending;
		if (!this.batchStateBound) applyGlBlendMode(this.gl, this.curBlend);
		if (sdf.flush(this.width, this.height)) {
			this.curDrawCalls++;
			this.curFlushes++;
			this.curQuads += count;
			this.curTris += count * 2;
			this.invalidateProgramState();
		}
	}
	flushMsdf() {
		const msdf = this.msdfBatcher;
		if (!msdf || msdf.pending === 0 || this.contextLost) return;
		const count = msdf.pending;
		if (!this.batchStateBound) applyGlBlendMode(this.gl, this.curBlend);
		if (msdf.flush(this.width, this.height)) {
			this.curDrawCalls++;
			this.curFlushes++;
			this.curQuads += count;
			this.curTris += count * 2;
			this.invalidateProgramState();
		}
	}
	flushPixelAa() {
		const paa = this.pixelAaBatcher;
		if (!paa || paa.pending === 0 || this.contextLost) return;
		const count = paa.pending;
		if (!this.batchStateBound) applyGlBlendMode(this.gl, this.curBlend);
		if (paa.flush(this.width, this.height)) {
			this.curDrawCalls++;
			this.curFlushes++;
			this.curQuads += count;
			this.curTris += count * 2;
			this.invalidateProgramState();
		}
	}
	flushAll() {
		this.flushCustomHandler();
		this.flushSdf();
		this.flushMsdf();
		this.flushPixelAa();
		this.flush();
	}
	flush() {
		if (this.indexCount === 0 || this.contextLost) {
			this.vertCount = 0;
			this.indexCount = 0;
			this.batchTexCount = 0;
			this.batchIsPureQuads = true;
			return;
		}
		const gl = this.gl;
		const useSingle = this.batchTexCount <= 1;
		this.ensureBatchState(useSingle);
		for (let i = 0; i < this.batchTexCount; i++) this.bindTextureAt(i, this.batchTexs[i]);
		this.ensureTexUnitsValid(useSingle ? 1 : this.batchMaxUnits);
		const pureQuads = this.batchIsPureQuads;
		if (this.isWebGL2) {
			const targetVao = pureQuads ? this.quadVao : this.polyVao;
			if (this.boundVao !== targetVao) {
				gl.bindVertexArray(targetVao);
				this.boundVao = targetVao;
			}
			if (this.boundArrayBuf !== this.vbo) {
				gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
				this.boundArrayBuf = this.vbo;
			}
			gl.bufferData(gl.ARRAY_BUFFER, this.f32.subarray(0, this.vertCount * VERT_FLOATS), gl.STREAM_DRAW);
			if (!pureQuads) gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, this.indices.subarray(0, this.indexCount), gl.STREAM_DRAW);
		} else {
			gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
			this.boundArrayBuf = this.vbo;
			gl.bufferData(gl.ARRAY_BUFFER, this.f32.subarray(0, this.vertCount * VERT_FLOATS), gl.STREAM_DRAW);
			gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, pureQuads ? this.quadIbo : this.polyIbo);
			if (!pureQuads) gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, this.indices.subarray(0, this.indexCount), gl.STREAM_DRAW);
			this.setupAttribs();
		}
		gl.drawElements(gl.TRIANGLES, this.indexCount, gl.UNSIGNED_SHORT, 0);
		this.curFlushes++;
		this.curDrawCalls++;
		this.curTris += this.indexCount / 3 | 0;
		if (pureQuads) this.curQuads += this.vertCount >> 2;
		this.vertCount = 0;
		this.indexCount = 0;
		this.batchTexCount = 0;
		this.batchIsPureQuads = true;
	}
	/** Fast screen-space AABB frustum reject against active viewport/scissor clip bounds. */
	isOffscreen(m, x0, y0, x1, y1) {
		if (m.b === 0 && m.c === 0) {
			const sx0 = m.a * x0 + m.tx;
			const sx1 = m.a * x1 + m.tx;
			if (sx0 < sx1 ? sx1 <= this.clipMinX || sx0 >= this.clipMaxX : sx0 <= this.clipMinX || sx1 >= this.clipMaxX) return true;
			const sy0 = m.d * y0 + m.ty;
			const sy1 = m.d * y1 + m.ty;
			if (sy0 < sy1 ? sy1 <= this.clipMinY || sy0 >= this.clipMaxY : sy0 <= this.clipMinY || sy1 >= this.clipMaxY) return true;
			return false;
		}
		const a = m.a, b = m.b, c = m.c, d = m.d, tx = m.tx, ty = m.ty;
		const p0x = a * x0 + c * y0 + tx, p0y = b * x0 + d * y0 + ty;
		const p1x = a * x1 + c * y0 + tx, p1y = b * x1 + d * y0 + ty;
		const p2x = a * x1 + c * y1 + tx, p2y = b * x1 + d * y1 + ty;
		const p3x = a * x0 + c * y1 + tx, p3y = b * x0 + d * y1 + ty;
		const minX = Math.min(p0x, p1x, p2x, p3x);
		if (Math.max(p0x, p1x, p2x, p3x) <= this.clipMinX || minX >= this.clipMaxX) return true;
		const minY = Math.min(p0y, p1y, p2y, p3y);
		return Math.max(p0y, p1y, p2y, p3y) <= this.clipMinY || minY >= this.clipMaxY;
	}
	pushQuad(m, x0, y0, x1, y1, u0, v0, u1, v1, abgr, unit, mode) {
		this.reserve(4, 6);
		const baseV = this.vertCount;
		let fi = baseV * VERT_FLOATS;
		const f32 = this.f32;
		const u32 = this.u32;
		const a = m.a, b = m.b, c = m.c, d = m.d, tx = m.tx, ty = m.ty;
		f32[fi] = a * x0 + c * y0 + tx;
		f32[fi + 1] = b * x0 + d * y0 + ty;
		f32[fi + 2] = u0;
		f32[fi + 3] = v0;
		u32[fi + 4] = abgr;
		f32[fi + 5] = unit;
		f32[fi + 6] = mode;
		fi += VERT_FLOATS;
		f32[fi] = a * x1 + c * y0 + tx;
		f32[fi + 1] = b * x1 + d * y0 + ty;
		f32[fi + 2] = u1;
		f32[fi + 3] = v0;
		u32[fi + 4] = abgr;
		f32[fi + 5] = unit;
		f32[fi + 6] = mode;
		fi += VERT_FLOATS;
		f32[fi] = a * x1 + c * y1 + tx;
		f32[fi + 1] = b * x1 + d * y1 + ty;
		f32[fi + 2] = u1;
		f32[fi + 3] = v1;
		u32[fi + 4] = abgr;
		f32[fi + 5] = unit;
		f32[fi + 6] = mode;
		fi += VERT_FLOATS;
		f32[fi] = a * x0 + c * y1 + tx;
		f32[fi + 1] = b * x0 + d * y1 + ty;
		f32[fi + 2] = u0;
		f32[fi + 3] = v1;
		u32[fi + 4] = abgr;
		f32[fi + 5] = unit;
		f32[fi + 6] = mode;
		const ii = this.indexCount;
		if (!this.batchIsPureQuads) {
			const ind = this.indices;
			ind[ii] = baseV;
			ind[ii + 1] = baseV + 1;
			ind[ii + 2] = baseV + 2;
			ind[ii + 3] = baseV;
			ind[ii + 4] = baseV + 2;
			ind[ii + 5] = baseV + 3;
		}
		this.vertCount = baseV + 4;
		this.indexCount = ii + 6;
	}
	pushScreenAlignedQuad(sx0, sy0, sx1, sy1, u0, v0, u1, v1, abgr, unit, mode) {
		this.reserve(4, 6);
		const baseV = this.vertCount;
		let fi = baseV * VERT_FLOATS;
		const f32 = this.f32;
		const u32 = this.u32;
		f32[fi] = sx0;
		f32[fi + 1] = sy0;
		f32[fi + 2] = u0;
		f32[fi + 3] = v0;
		u32[fi + 4] = abgr;
		f32[fi + 5] = unit;
		f32[fi + 6] = mode;
		fi += VERT_FLOATS;
		f32[fi] = sx1;
		f32[fi + 1] = sy0;
		f32[fi + 2] = u1;
		f32[fi + 3] = v0;
		u32[fi + 4] = abgr;
		f32[fi + 5] = unit;
		f32[fi + 6] = mode;
		fi += VERT_FLOATS;
		f32[fi] = sx1;
		f32[fi + 1] = sy1;
		f32[fi + 2] = u1;
		f32[fi + 3] = v1;
		u32[fi + 4] = abgr;
		f32[fi + 5] = unit;
		f32[fi + 6] = mode;
		fi += VERT_FLOATS;
		f32[fi] = sx0;
		f32[fi + 1] = sy1;
		f32[fi + 2] = u0;
		f32[fi + 3] = v1;
		u32[fi + 4] = abgr;
		f32[fi + 5] = unit;
		f32[fi + 6] = mode;
		const ii = this.indexCount;
		if (!this.batchIsPureQuads) {
			const ind = this.indices;
			ind[ii] = baseV;
			ind[ii + 1] = baseV + 1;
			ind[ii + 2] = baseV + 2;
			ind[ii + 3] = baseV;
			ind[ii + 4] = baseV + 2;
			ind[ii + 5] = baseV + 3;
		}
		this.vertCount = baseV + 4;
		this.indexCount = ii + 6;
	}
	syncClipBounds() {
		if (this.scissorStack.length === 0) {
			this.clipMinX = 0;
			this.clipMinY = 0;
			this.clipMaxX = this.width;
			this.clipMaxY = this.height;
		} else {
			const r = this.scissorStack[this.scissorStack.length - 1];
			this.clipMinX = r.x;
			this.clipMinY = r.y;
			this.clipMaxX = r.x + r.w;
			this.clipMaxY = r.y + r.h;
		}
	}
	applyCurrentScissor() {
		const gl = this.gl;
		this.syncClipBounds();
		if (this.scissorStack.length === 0) gl.disable(gl.SCISSOR_TEST);
		else {
			const r = this.scissorStack[this.scissorStack.length - 1];
			gl.enable(gl.SCISSOR_TEST);
			const gy = this.height - (r.y + r.h);
			gl.scissor(r.x, gy, r.w, r.h);
		}
	}
	pushScissor(x0, y0, x1, y1) {
		this.flushAll();
		let l = Math.max(0, Math.floor(Math.min(x0, x1)));
		let t = Math.max(0, Math.floor(Math.min(y0, y1)));
		let r = Math.min(this.width, Math.ceil(Math.max(x0, x1)));
		let b = Math.min(this.height, Math.ceil(Math.max(y0, y1)));
		if (this.scissorStack.length > 0) {
			const prev = this.scissorStack[this.scissorStack.length - 1];
			l = Math.max(l, prev.x);
			t = Math.max(t, prev.y);
			r = Math.min(r, prev.x + prev.w);
			b = Math.min(b, prev.y + prev.h);
		}
		this.scissorStack.push({
			x: l,
			y: t,
			w: Math.max(0, r - l),
			h: Math.max(0, b - t)
		});
		this.applyCurrentScissor();
	}
	popScissor() {
		this.flushAll();
		this.scissorStack.pop();
		this.applyCurrentScissor();
	}
	renderImage(img, camera, m, alpha) {
		const frame = img.frame;
		if (!frame || frame.width <= 0 || frame.height <= 0) return;
		const ox = img.displayOriginX;
		const oy = img.displayOriginY;
		const pivotMirrored = frame.customPivot && !img.customOrigin && !img.isCropped;
		let x0 = pivotMirrored && img.flipX ? ox - img.width : -ox;
		let y0 = pivotMirrored && img.flipY ? oy - img.height : -oy;
		let x1 = pivotMirrored && img.flipX ? ox : img.width - ox;
		let y1 = pivotMirrored && img.flipY ? oy : img.height - oy;
		let u0 = frame.u0, v0 = frame.v0, u1 = frame.u1, v1 = frame.v1;
		if (img.isCropped) {
			const fw = frame.width || 1, fh = frame.height || 1;
			const rx = Math.max(0, Math.min(fw, img.cropX));
			const ry = Math.max(0, Math.min(fh, img.cropY));
			const rw = Math.max(0, Math.min(fw - rx, img.cropW));
			const rh = Math.max(0, Math.min(fh - ry, img.cropH));
			if (rw <= 0 || rh <= 0) return;
			const du = u1 - u0, dv = v1 - v0;
			u1 = u0 + (rx + rw) / fw * du;
			v1 = v0 + (ry + rh) / fh * dv;
			u0 = u0 + rx / fw * du;
			v0 = v0 + ry / fh * dv;
			x0 = -ox + rx;
			y0 = -oy + ry;
			x1 = x0 + rw;
			y1 = y0 + rh;
		}
		if (this.isOffscreen(m, x0, y0, x1, y1)) {
			this.curCulled++;
			return;
		}
		const custom = img.customRenderNodes?.BatchHandler;
		if (custom && typeof custom.renderStage2DImage === "function") {
			if (this.activeCustomHandler && this.activeCustomHandler !== custom) this.flushCustomHandler();
			if (this.sdfBatcher?.pending) this.flushSdf();
			if (this.msdfBatcher?.pending) this.flushMsdf();
			if (this.pixelAaBatcher?.pending) this.flushPixelAa();
			if (this.indexCount > 0) this.flush();
			this.activeCustomHandler = custom;
			custom.renderStage2DImage(this, img, camera, m, alpha);
			return;
		}
		if (this.activeCustomHandler) this.flushCustomHandler();
		const glTex = this.ensureGlTexture(frame.source);
		if (!glTex) return;
		this.setBlend(img.blendMode);
		if (img.pixelAA && !img.isCropped && (!img.isTinted || img.tintMode === TintModes.MULTIPLY)) {
			if (this.sdfBatcher?.pending) this.flushSdf();
			if (this.msdfBatcher?.pending) this.flushMsdf();
			if (this.indexCount > 0) this.flush();
			const paa = this.pixelAaBatcher;
			if (paa) {
				const prevPending = paa.pending;
				if (paa.push(glTex, m, x0, y0, x1, y1, frame.cutX, frame.cutY, frame.cutWidth, frame.cutHeight, frame.source.width, frame.source.height, img.flipX, img.flipY, img.isTinted ? img.tint : 0xffffff, alpha, this.width, this.height)) {
					this.curDrawCalls++;
					this.curFlushes++;
					this.curQuads += prevPending;
					this.curTris += prevPending * 2;
					this.invalidateProgramState();
				}
				return;
			}
		}
		const unit = this.assignTextureUnit(glTex);
		if (img.flipX) {
			const t = u0;
			u0 = u1;
			u1 = t;
		}
		if (img.flipY) {
			const t = v0;
			v0 = v1;
			v1 = t;
		}
		const rgb = img.isTinted ? img.tint : WHITE_RGB;
		const mode = img.isTinted && img.tintMode === TintModes.FILL ? MODE_FILL : MODE_MULTIPLY;
		const abgr = packColorAbgr(rgb, alpha);
		this.pushQuad(m, x0, y0, x1, y1, u0, v0, u1, v1, abgr, unit, mode);
	}
	renderNineSlice(ns, m, alpha) {
		const frame = ns.frame;
		if (!frame || frame.width <= 0 || frame.height <= 0 || ns.width <= 0 || ns.height <= 0) return;
		const w = ns.width, h = ns.height;
		const ox = ns.displayOriginX, oy = ns.displayOriginY;
		if (this.isOffscreen(m, -ox, -oy, w - ox, h - oy)) {
			this.curCulled++;
			return;
		}
		if (this.activeCustomHandler) this.flushCustomHandler();
		const glTex = this.ensureGlTexture(frame.source);
		if (!glTex) return;
		this.setBlend(ns.blendMode);
		const unit = this.assignTextureUnit(glTex);
		const abgr = packColorAbgr(WHITE_RGB, alpha);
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
		const du = frame.u1 - frame.u0;
		const dv = frame.v1 - frame.v0;
		const uL = frame.u0 + ns.leftWidth / frame.width * du;
		const uR = frame.u1 - ns.rightWidth / frame.width * du;
		const vT = frame.v0 + ns.topHeight / frame.height * dv;
		const vB = frame.v1 - ns.bottomHeight / frame.height * dv;
		const x0 = -ox, x1 = -ox + L, x2 = -ox + w - R, x3 = -ox + w;
		const y0 = -oy, y1 = -oy + T, y2 = -oy + h - B, y3 = -oy + h;
		const u0 = frame.u0, u3 = frame.u1;
		const v0 = frame.v0, v3 = frame.v1;
		if (y1 > y0) {
			if (x1 > x0) this.pushQuad(m, x0, y0, x1, y1, u0, v0, uL, vT, abgr, unit, MODE_MULTIPLY);
			if (x2 > x1) this.pushQuad(m, x1, y0, x2, y1, uL, v0, uR, vT, abgr, unit, MODE_MULTIPLY);
			if (x3 > x2) this.pushQuad(m, x2, y0, x3, y1, uR, v0, u3, vT, abgr, unit, MODE_MULTIPLY);
		}
		if (y2 > y1) {
			if (x1 > x0) this.pushQuad(m, x0, y1, x1, y2, u0, vT, uL, vB, abgr, unit, MODE_MULTIPLY);
			if (x2 > x1) this.pushQuad(m, x1, y1, x2, y2, uL, vT, uR, vB, abgr, unit, MODE_MULTIPLY);
			if (x3 > x2) this.pushQuad(m, x2, y1, x3, y2, uR, vT, u3, vB, abgr, unit, MODE_MULTIPLY);
		}
		if (y3 > y2) {
			if (x1 > x0) this.pushQuad(m, x0, y2, x1, y3, u0, vB, uL, v3, abgr, unit, MODE_MULTIPLY);
			if (x2 > x1) this.pushQuad(m, x1, y2, x2, y3, uL, vB, uR, v3, abgr, unit, MODE_MULTIPLY);
			if (x3 > x2) this.pushQuad(m, x2, y2, x3, y3, uR, vB, u3, v3, abgr, unit, MODE_MULTIPLY);
		}
	}
	renderTileSprite(ts, m, alpha) {
		const frame = ts.frame;
		if (!frame || frame.width <= 0 || frame.height <= 0 || ts.width <= 0 || ts.height <= 0) return;
		const ox = ts.displayOriginX, oy = ts.displayOriginY;
		if (this.isOffscreen(m, -ox, -oy, ts.width - ox, ts.height - oy)) {
			this.curCulled++;
			return;
		}
		if (this.activeCustomHandler) this.flushCustomHandler();
		const src = frame.source;
		if (!src.repeat) {
			src.repeat = true;
			src.dirty = true;
		}
		const glTex = this.ensureGlTexture(src);
		if (!glTex) return;
		this.setBlend(ts.blendMode);
		const unit = this.assignTextureUnit(glTex);
		const abgr = packColorAbgr(ts.isTinted ? ts.tint : WHITE_RGB, alpha);
		if (frame.cutX === 0 && frame.cutY === 0 && frame.cutWidth === src.width && frame.cutHeight === src.height && (this.isWebGL2 || isPow2(src.width) && isPow2(src.height))) {
			if (!src.glRepeat) {
				const gl = this.gl;
				this.bindTextureAt(0, glTex);
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
				src.glRepeat = true;
			}
			const u0 = ts.tilePositionX / frame.width;
			const v0 = ts.tilePositionY / frame.height;
			const u1 = u0 + ts.width / frame.width;
			const v1 = v0 + ts.height / frame.height;
			this.pushQuad(m, -ox, -oy, ts.width - ox, ts.height - oy, u0, v0, u1, v1, abgr, unit, MODE_MULTIPLY);
			return;
		}
		const fw = frame.width, fh = frame.height;
		const du = frame.u1 - frame.u0, dv = frame.v1 - frame.v0;
		const offX = (ts.tilePositionX % fw + fw) % fw;
		const offY = (ts.tilePositionY % fh + fh) % fh;
		for (let y = 0; y < ts.height;) {
			const ty = (y + offY) % fh;
			const dh = Math.min(fh - ty, ts.height - y);
			const qv0 = frame.v0 + ty / fh * dv;
			const qv1 = frame.v0 + (ty + dh) / fh * dv;
			for (let x = 0; x < ts.width;) {
				const tx = (x + offX) % fw;
				const dw = Math.min(fw - tx, ts.width - x);
				const qu0 = frame.u0 + tx / fw * du;
				const qu1 = frame.u0 + (tx + dw) / fw * du;
				this.pushQuad(m, -ox + x, -oy + y, -ox + x + dw, -oy + y + dh, qu0, qv0, qu1, qv1, abgr, unit, MODE_MULTIPLY);
				x += dw;
			}
			y += dh;
		}
	}
	renderRectangle(r, m, alpha) {
		const effA = alpha * r.fillAlpha;
		if (effA <= 0 || r.width <= 0 || r.height <= 0) return;
		const ox = r.displayOriginX, oy = r.displayOriginY;
		if (this.isOffscreen(m, -ox, -oy, r.width - ox, r.height - oy)) {
			this.curCulled++;
			return;
		}
		if (this.activeCustomHandler) this.flushCustomHandler();
		this.setBlend(r.blendMode);
		const abgr = packColorAbgr(r.fillColor, effA);
		this.pushQuad(m, -ox, -oy, r.width - ox, r.height - oy, 0, 0, 1, 1, abgr, 0, MODE_SOLID);
	}
	renderText(txt, m, alpha) {
		if (!txt.text || txt.width <= 0 || txt.height <= 0) return;
		const ox = txt.displayOriginX, oy = txt.displayOriginY;
		let x0 = -ox, y0 = -oy, x1 = txt.width - ox, y1 = txt.height - oy;
		let u0 = 0, v0 = 0, u1 = 1, v1 = 1;
		if (txt.isCropped) {
			const fw = txt.frame.cutWidth || 1;
			const fh = txt.frame.cutHeight || 1;
			const rx = Math.max(0, Math.min(fw, txt.cropX));
			const ry = Math.max(0, Math.min(fh, txt.cropY));
			const rw = Math.max(0, Math.min(fw - rx, txt.cropW));
			const rh = Math.max(0, Math.min(fh - ry, txt.cropH));
			if (rw <= 0 || rh <= 0) return;
			u0 = rx / fw;
			v0 = ry / fh;
			u1 = (rx + rw) / fw;
			v1 = (ry + rh) / fh;
			const resX = fw / txt.width;
			const resY = fh / txt.height;
			x0 = -ox + rx / resX;
			y0 = -oy + ry / resY;
			x1 = x0 + rw / resX;
			y1 = y0 + rh / resY;
		}
		if (this.isOffscreen(m, x0, y0, x1, y1)) {
			this.curCulled++;
			return;
		}
		if (this.activeCustomHandler) this.flushCustomHandler();
		const glTex = txt.ensureGlTexture(this.gl, this.bindTextSlot0);
		if (!glTex) return;
		this.setBlend(txt.blendMode);
		const unit = this.assignTextureUnit(glTex);
		const abgr = packColorAbgr(WHITE_RGB, alpha);
		if (m.b === 0 && m.c === 0) {
			const res = txt.style.resolution || 1;
			if (Math.abs(m.a - res) < .02 && Math.abs(m.d - res) < .02) {
				const sx0 = Math.round(m.a * x0 + m.tx);
				const sy0 = Math.round(m.d * y0 + m.ty);
				const sx1 = sx0 + Math.round((x1 - x0) * m.a);
				const sy1 = sy0 + Math.round((y1 - y0) * m.d);
				this.pushScreenAlignedQuad(sx0, sy0, sx1, sy1, u0, v0, u1, v1, abgr, unit, MODE_MULTIPLY);
				return;
			}
		}
		this.pushQuad(m, x0, y0, x1, y1, u0, v0, u1, v1, abgr, unit, MODE_MULTIPLY);
	}
	renderGraphics(g, m, alpha) {
		if (g.opLen === 0) return;
		if (g._hasSdfShapes && !g._hasNonSdfOps && this.sdfBatcher) {
			this.renderGraphicsSdf(g, m, alpha);
			return;
		}
		let cache = g._glCache;
		let scaleBucket = 2;
		if (!cache || cache.version !== g.version || cache.hasScaleCurves) {
			const scale = Math.max(Math.hypot(m.a, m.b), Math.hypot(m.c, m.d));
			scaleBucket = Math.max(1, Math.min(12, Math.round(scale * 2)));
		}
		if (!cache || cache.version !== g.version || cache.hasScaleCurves && cache.scaleBucket !== scaleBucket) cache = tessellateGraphics(g, scaleBucket);
		if (cache.indexCount === 0) return;
		if (this.isOffscreen(m, cache.minX, cache.minY, cache.maxX, cache.maxY)) {
			this.curCulled++;
			return;
		}
		if (this.activeCustomHandler) this.flushCustomHandler();
		if (this.sdfBatcher?.pending) this.flushSdf();
		if (this.msdfBatcher?.pending) this.flushMsdf();
		if (this.pixelAaBatcher?.pending) this.flushPixelAa();
		this.setBlend(g.blendMode);
		const a = m.a, b = m.b, c = m.c, d = m.d, tx = m.tx, ty = m.ty;
		const xy = cache.xy;
		const fullAlpha = alpha >= .999;
		const abgr1 = cache.abgr1;
		const rgb = cache.rgb;
		const alphas = cache.alphas;
		const vTotal = cache.vertCount;
		const iTotal = cache.indexCount;
		if (cache.isPureQuads) {
			let vOff = 0;
			while (vOff < vTotal) {
				const roomQuads = Math.min(MAX_VERTS - this.vertCount >> 2, Math.floor((MAX_INDICES - this.indexCount) / 6));
				if (roomQuads <= 0) {
					this.flush();
					continue;
				}
				const chunkVerts = Math.min(vTotal - vOff, roomQuads << 2);
				const chunkInds = (chunkVerts >> 2) * 6;
				const baseV = this.vertCount;
				let fi = baseV * VERT_FLOATS;
				const f32 = this.f32;
				const u32 = this.u32;
				for (let i = 0; i < chunkVerts; i++) {
					const vi = vOff + i;
					const lx = xy[vi * 2], ly = xy[vi * 2 + 1];
					f32[fi] = a * lx + c * ly + tx;
					f32[fi + 1] = b * lx + d * ly + ty;
					f32[fi + 2] = 0;
					f32[fi + 3] = 0;
					u32[fi + 4] = fullAlpha ? abgr1[vi] : packColorAbgr(rgb[vi], alphas[vi] * alpha);
					f32[fi + 5] = 0;
					f32[fi + 6] = MODE_SOLID;
					fi += VERT_FLOATS;
				}
				if (!this.batchIsPureQuads) {
					const ind = this.indices;
					let ii = this.indexCount;
					for (let qv = baseV; qv < baseV + chunkVerts; qv += 4) {
						ind[ii++] = qv;
						ind[ii++] = qv + 1;
						ind[ii++] = qv + 2;
						ind[ii++] = qv;
						ind[ii++] = qv + 2;
						ind[ii++] = qv + 3;
					}
				}
				this.vertCount = baseV + chunkVerts;
				this.indexCount += chunkInds;
				vOff += chunkVerts;
			}
			return;
		}
		const srcInds = cache.indices;
		if (vTotal <= MAX_VERTS && iTotal <= MAX_INDICES) {
			this.reserve(vTotal, iTotal);
			this.ensureDynamicIndices();
			const baseV = this.vertCount;
			let fi = baseV * VERT_FLOATS;
			const f32 = this.f32;
			const u32 = this.u32;
			for (let i = 0; i < vTotal; i++) {
				const lx = xy[i * 2], ly = xy[i * 2 + 1];
				f32[fi] = a * lx + c * ly + tx;
				f32[fi + 1] = b * lx + d * ly + ty;
				f32[fi + 2] = 0;
				f32[fi + 3] = 0;
				u32[fi + 4] = fullAlpha ? abgr1[i] : packColorAbgr(rgb[i], alphas[i] * alpha);
				f32[fi + 5] = 0;
				f32[fi + 6] = MODE_SOLID;
				fi += VERT_FLOATS;
			}
			const ind = this.indices;
			const ii = this.indexCount;
			for (let i = 0; i < iTotal; i++) ind[ii + i] = baseV + srcInds[i];
			this.vertCount = baseV + vTotal;
			this.indexCount = ii + iTotal;
			return;
		}
		for (let t = 0; t + 2 < iTotal; t += 3) {
			this.reserve(3, 3);
			this.ensureDynamicIndices();
			const baseV = this.vertCount;
			let fi = baseV * VERT_FLOATS;
			const f32 = this.f32;
			const u32 = this.u32;
			for (let k = 0; k < 3; k++) {
				const vi = srcInds[t + k];
				const lx = xy[vi * 2], ly = xy[vi * 2 + 1];
				f32[fi] = a * lx + c * ly + tx;
				f32[fi + 1] = b * lx + d * ly + ty;
				f32[fi + 2] = 0;
				f32[fi + 3] = 0;
				u32[fi + 4] = fullAlpha ? abgr1[vi] : packColorAbgr(rgb[vi], alphas[vi] * alpha);
				f32[fi + 5] = 0;
				f32[fi + 6] = MODE_SOLID;
				fi += VERT_FLOATS;
			}
			const ii = this.indexCount;
			this.indices[ii] = baseV;
			this.indices[ii + 1] = baseV + 1;
			this.indices[ii + 2] = baseV + 2;
			this.vertCount = baseV + 3;
			this.indexCount = ii + 3;
		}
	}
	renderPanel(panel, m, alpha) {
		const w = panel.width;
		const h = panel.height;
		if (w <= 0 || h <= 0) return;
		const fillAlpha = panel.fillAlpha * alpha;
		const borderAlpha = panel.borderAlpha * alpha;
		const borderW = panel.borderWidth;
		if (fillAlpha <= 0 && (borderW <= 0 || borderAlpha <= 0)) return;
		const ox = panel.displayOriginX;
		const oy = panel.displayOriginY;
		if (this.isOffscreen(m, -ox, -oy, w - ox, h - oy)) {
			this.curCulled++;
			return;
		}
		if (this.activeCustomHandler) this.flushCustomHandler();
		if (this.msdfBatcher?.pending) this.flushMsdf();
		if (this.pixelAaBatcher?.pending) this.flushPixelAa();
		if (this.indexCount > 0) this.flush();
		this.setBlend(panel.blendMode);
		if (this.sdfBatcher && this.sdfBatcher.pending >= 4096) this.flushSdf();
		this.sdfBatcher?.push(m, ox, oy, w, h, panel.radiusTL, panel.radiusTR, panel.radiusBR, panel.radiusBL, panel.fillColor, fillAlpha, panel.borderColor, borderAlpha, borderW, panel.pixelStep, panel.openSide, panel.topGlintColor, panel.topGlintAlpha, panel.topGlintHeight, this.width, this.height);
	}
	renderGraphicsSdf(g, m, alpha) {
		const sdf = this.sdfBatcher;
		if (!sdf) return;
		if (this.activeCustomHandler) this.flushCustomHandler();
		if (this.msdfBatcher?.pending) this.flushMsdf();
		if (this.pixelAaBatcher?.pending) this.flushPixelAa();
		if (this.indexCount > 0) this.flush();
		this.setBlend(g.blendMode);
		const sx = Math.hypot(m.a, m.b);
		const sy = Math.hypot(m.c, m.d);
		const pxScale = Math.max(.001, Math.min(sx, sy));
		gfxStateStack.length = 0;
		let fillRgb = WHITE_RGB, fillA = 1;
		let lineW = 1, lineRgb = WHITE_RGB, lineA = 1;
		let cachedFillRgb = -1, cachedFillA = -1, fillAbgr = 0;
		let cachedLineRgb = -1, cachedLineA = -1, lineAbgr = 0;
		const getFillAbgr = () => {
			const eff = fillA * alpha;
			if (fillRgb !== cachedFillRgb || eff !== cachedFillA) {
				cachedFillRgb = fillRgb;
				cachedFillA = eff;
				fillAbgr = packColorAbgr(fillRgb, eff);
			}
			return fillAbgr;
		};
		const getLineAbgr = () => {
			const eff = lineA * alpha;
			if (lineRgb !== cachedLineRgb || eff !== cachedLineA) {
				cachedLineRgb = lineRgb;
				cachedLineA = eff;
				lineAbgr = packColorAbgr(lineRgb, eff);
			}
			return lineAbgr;
		};
		const ops = g.ops;
		const nums = g.nums;
		let ni = 0;
		for (let oi = 0; oi < g.opLen; oi++) switch (ops[oi]) {
			case 22:
				gfxStateStack.push(fillRgb, fillA, lineW, lineRgb, lineA);
				break;
			case 23:
				if (gfxStateStack.length >= 5) {
					lineA = gfxStateStack.pop();
					lineRgb = gfxStateStack.pop();
					lineW = gfxStateStack.pop();
					fillA = gfxStateStack.pop();
					fillRgb = gfxStateStack.pop();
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
				if (fillA * alpha > 0 && w !== 0 && h !== 0) {
					const rx = w < 0 ? x + w : x, ry = h < 0 ? y + h : y;
					const rw = Math.abs(w), rh = Math.abs(h);
					if (!this.isOffscreen(m, rx, ry, rx + rw, ry + rh)) {
						if (sdf.pending >= 4096) this.flushSdf();
						sdf.pushSimple(m, pxScale, rx, ry, rw, rh, 0, getFillAbgr(), 0, 0);
					} else this.curCulled++;
				}
				break;
			}
			case 4: {
				const x = nums[ni++], y = nums[ni++], w = nums[ni++], h = nums[ni++];
				if (lineA * alpha > 0 && lineW > 0 && w !== 0 && h !== 0) {
					const hw = lineW * .5;
					const rx = (w < 0 ? x + w : x) - hw, ry = (h < 0 ? y + h : y) - hw;
					const rw = Math.abs(w) + lineW, rh = Math.abs(h) + lineW;
					if (!this.isOffscreen(m, rx, ry, rx + rw, ry + rh)) {
						if (sdf.pending >= 4096) this.flushSdf();
						sdf.pushSimple(m, pxScale, rx, ry, rw, rh, 0, 0, getLineAbgr(), lineW);
					} else this.curCulled++;
				}
				break;
			}
			case 5: {
				const x = nums[ni++], y = nums[ni++], w = nums[ni++], h = nums[ni++], r = nums[ni++];
				if (fillA * alpha > 0 && w > 0 && h > 0) {
					if (!this.isOffscreen(m, x, y, x + w, y + h)) {
						if (sdf.pending >= 4096) this.flushSdf();
						sdf.pushSimple(m, pxScale, x, y, w, h, r, getFillAbgr(), 0, 0);
					} else this.curCulled++;
				}
				break;
			}
			case 6: {
				const x = nums[ni++], y = nums[ni++], w = nums[ni++], h = nums[ni++], r = nums[ni++];
				if (lineA * alpha > 0 && lineW > 0 && w > 0 && h > 0) {
					const hw = lineW * .5;
					const rx = x - hw, ry = y - hw, rw = w + lineW, rh = h + lineW;
					if (!this.isOffscreen(m, rx, ry, rx + rw, ry + rh)) {
						if (sdf.pending >= 4096) this.flushSdf();
						sdf.pushSimple(m, pxScale, rx, ry, rw, rh, Math.max(0, r) + hw, 0, getLineAbgr(), lineW);
					} else this.curCulled++;
				}
				break;
			}
			case 7: {
				const cx = nums[ni++], cy = nums[ni++], r = nums[ni++];
				if (fillA * alpha > 0 && r > 0) {
					const d = r * 2, rx = cx - r, ry = cy - r;
					if (!this.isOffscreen(m, rx, ry, rx + d, ry + d)) {
						if (sdf.pending >= 4096) this.flushSdf();
						sdf.pushSimple(m, pxScale, rx, ry, d, d, r, getFillAbgr(), 0, 0);
					} else this.curCulled++;
				}
				break;
			}
			case 8: {
				const cx = nums[ni++], cy = nums[ni++], r = nums[ni++];
				if (lineA * alpha > 0 && lineW > 0 && r > 0) {
					const ro = r + lineW * .5, d = ro * 2, rx = cx - ro, ry = cy - ro;
					if (!this.isOffscreen(m, rx, ry, rx + d, ry + d)) {
						if (sdf.pending >= 4096) this.flushSdf();
						sdf.pushSimple(m, pxScale, rx, ry, d, d, ro, 0, getLineAbgr(), lineW);
					} else this.curCulled++;
				}
				break;
			}
			case 9: {
				const cx = nums[ni++], cy = nums[ni++], w = nums[ni++], h = nums[ni++];
				if (fillA * alpha > 0 && w > 0 && h > 0) {
					const rx = cx - w * .5, ry = cy - h * .5;
					if (!this.isOffscreen(m, rx, ry, rx + w, ry + h)) {
						if (sdf.pending >= 4096) this.flushSdf();
						sdf.pushSimple(m, pxScale, rx, ry, w, h, w * .5, getFillAbgr(), 0, 0);
					} else this.curCulled++;
				}
				break;
			}
			case 10: {
				const cx = nums[ni++], cy = nums[ni++], w = nums[ni++], h = nums[ni++];
				if (lineA * alpha > 0 && lineW > 0 && w > 0 && h > 0) {
					const rw = w + lineW, rh = h + lineW, rx = cx - rw * .5, ry = cy - rh * .5;
					if (!this.isOffscreen(m, rx, ry, rx + rw, ry + rh)) {
						if (sdf.pending >= 4096) this.flushSdf();
						sdf.pushSimple(m, pxScale, rx, ry, rw, rh, rw * .5, 0, getLineAbgr(), lineW);
					} else this.curCulled++;
				}
				break;
			}
		}
	}
	renderShapeBatch(batch, m, alpha) {
		const sdf = this.sdfBatcher;
		const cols = batch.columns;
		if (!sdf || !cols || cols.count <= 0) return;
		const n = Math.min(cols.count, batch.maxCount, cols.x.length, cols.y.length);
		if (n <= 0) return;
		if (this.activeCustomHandler) this.flushCustomHandler();
		if (this.msdfBatcher?.pending) this.flushMsdf();
		if (this.pixelAaBatcher?.pending) this.flushPixelAa();
		if (this.indexCount > 0) this.flush();
		this.setBlend(batch.blendMode);
		const sx = Math.hypot(m.a, m.b);
		const sy = Math.hypot(m.c, m.d);
		const basePxScale = Math.max(.001, Math.min(sx, sy));
		const oxRatio = batch.originX;
		const oyRatio = batch.originY;
		const step = batch.pixelStep;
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
		let lastFc = -1, lastFa = -1, fillAbgr = 0;
		let lastBc = -1, lastBa = -1, borderAbgr = 0;
		const rotMat = this.sfMat;
		for (let i = 0; i < n; i++) {
			const s = ordCol ? ordCol[i] : i;
			const w = wCol ? wCol[s] : wDef;
			const h = hCol ? hCol[s] : wCol ? w : hDef;
			if (w <= 0 || h <= 0) continue;
			const fa = (faCol ? faCol[s] : faDef) * alpha;
			const bw = bwCol ? bwCol[s] : bwDef;
			const ba = bw > 0 ? (baCol ? baCol[s] : baDef) * alpha : 0;
			if (fa <= 0 && ba <= 0) continue;
			const fc = fcCol ? fcCol[s] : fcDef;
			if (fc !== lastFc || fa !== lastFa) {
				lastFc = fc;
				lastFa = fa;
				fillAbgr = packColorAbgr(fc, fa);
			}
			if (bw > 0) {
				const bc = bcCol ? bcCol[s] : bcDef;
				if (bc !== lastBc || ba !== lastBa) {
					lastBc = bc;
					lastBa = ba;
					borderAbgr = packColorAbgr(bc, ba);
				}
			} else borderAbgr = 0;
			const rad = rCol ? rCol[s] : rDef;
			const px = cols.x[s];
			const py = cols.y[s];
			const rot = rotCol ? rotCol[s] : 0;
			if (rot === 0) {
				const rx = px - w * oxRatio;
				const ry = py - h * oyRatio;
				if (this.isOffscreen(m, rx, ry, rx + w, ry + h)) {
					this.curCulled++;
					continue;
				}
				if (sdf.pending >= 4096) this.flushSdf();
				sdf.pushSimple(m, basePxScale, rx, ry, w, h, rad, fillAbgr, borderAbgr, bw, step);
			} else {
				const cs = Math.cos(rot), sn = Math.sin(rot);
				rotMat.a = m.a * cs + m.c * sn;
				rotMat.b = m.b * cs + m.d * sn;
				rotMat.c = m.a * -sn + m.c * cs;
				rotMat.d = m.b * -sn + m.d * cs;
				rotMat.tx = m.a * px + m.c * py + m.tx;
				rotMat.ty = m.b * px + m.d * py + m.ty;
				const rx = -w * oxRatio, ry = -h * oyRatio;
				if (this.isOffscreen(rotMat, rx, ry, rx + w, ry + h)) {
					this.curCulled++;
					continue;
				}
				if (sdf.pending >= 4096) this.flushSdf();
				sdf.pushSimple(rotMat, basePxScale, rx, ry, w, h, rad, fillAbgr, borderAbgr, bw, step);
			}
		}
	}
	renderMsdfIcon(icon, m, alpha) {
		const w = icon.width;
		const h = icon.height;
		if (w <= 0 || h <= 0) return;
		const fillAlpha = icon.fillAlpha * alpha;
		const outlineAlpha = icon.outlineAlpha * alpha;
		const outlineW = icon.outlineWidth;
		if (fillAlpha <= 0 && (outlineW <= 0 || outlineAlpha <= 0)) return;
		const src = icon.frame?.source ?? icon.texture?.source?.[0];
		if (!src || src.width <= 1 || src.height <= 1) return;
		const ox = icon.displayOriginX;
		const oy = icon.displayOriginY;
		const padX = w * icon.padRatio;
		const padY = h * icon.padRatio;
		if (this.isOffscreen(m, -ox - padX, -oy - padY, w - ox + padX, h - oy + padY)) {
			this.curCulled++;
			return;
		}
		const glTex = this.ensureGlTexture(src);
		if (!glTex) return;
		if (this.activeCustomHandler) this.flushCustomHandler();
		if (this.sdfBatcher?.pending) this.flushSdf();
		if (this.pixelAaBatcher?.pending) this.flushPixelAa();
		if (this.indexCount > 0) this.flush();
		this.setBlend(icon.blendMode);
		const msdf = this.msdfBatcher;
		if (!msdf) return;
		const prevPending = msdf.pending;
		if (msdf.push(glTex, m, ox, oy, w, h, icon.u0, icon.v0, icon.u1, icon.v1, icon.padRatio, icon.rangeUnits, icon.viewSize, icon.fillColor, fillAlpha, icon.outlineColor, outlineAlpha, outlineW, this.width, this.height)) {
			this.curDrawCalls++;
			this.curFlushes++;
			this.curQuads += prevPending;
			this.curTris += prevPending * 2;
			this.invalidateProgramState();
		}
	}
	ensureInstancedResources() {
		if (!this.isWebGL2 || this.contextLost) return false;
		if (this.instProgram && this.instVao && this.instDataVbo) return true;
		const gl2 = this.gl;
		const vs = compileShader(gl2, gl2.VERTEX_SHADER, INST_VERT_SRC);
		const fs = compileShader(gl2, gl2.FRAGMENT_SHADER, INST_FRAG_SRC);
		const prog = gl2.createProgram();
		if (!prog) return false;
		gl2.attachShader(prog, vs);
		gl2.attachShader(prog, fs);
		gl2.linkProgram(prog);
		gl2.deleteShader(vs);
		gl2.deleteShader(fs);
		if (!gl2.getProgramParameter(prog, gl2.LINK_STATUS)) {
			gl2.deleteProgram(prog);
			return false;
		}
		gl2.useProgram(prog);
		const uSampler = gl2.getUniformLocation(prog, "uSampler");
		if (uSampler) gl2.uniform1i(uSampler, 0);
		this.instUres = gl2.getUniformLocation(prog, "uResolution");
		this.instProgram = prog;
		const cornerVbo = gl2.createBuffer();
		const dataVbo = gl2.createBuffer();
		const vao = gl2.createVertexArray();
		if (!cornerVbo || !dataVbo || !vao || !this.quadIbo) return false;
		this.instCornerVbo = cornerVbo;
		this.instDataVbo = dataVbo;
		this.instVao = vao;
		gl2.bindVertexArray(vao);
		gl2.bindBuffer(gl2.ARRAY_BUFFER, cornerVbo);
		gl2.bufferData(gl2.ARRAY_BUFFER, new Float32Array([
			0,
			0,
			1,
			0,
			1,
			1,
			0,
			1
		]), gl2.STATIC_DRAW);
		gl2.enableVertexAttribArray(0);
		gl2.vertexAttribPointer(0, 2, gl2.FLOAT, false, 8, 0);
		gl2.bindBuffer(gl2.ARRAY_BUFFER, dataVbo);
		gl2.enableVertexAttribArray(1);
		gl2.vertexAttribPointer(1, 4, gl2.FLOAT, false, INST_STRIDE, 0);
		gl2.vertexAttribDivisor(1, 1);
		gl2.enableVertexAttribArray(2);
		gl2.vertexAttribPointer(2, 2, gl2.FLOAT, false, INST_STRIDE, 16);
		gl2.vertexAttribDivisor(2, 1);
		gl2.enableVertexAttribArray(3);
		gl2.vertexAttribPointer(3, 4, gl2.FLOAT, false, INST_STRIDE, 24);
		gl2.vertexAttribDivisor(3, 1);
		gl2.enableVertexAttribArray(4);
		gl2.vertexAttribPointer(4, 4, gl2.UNSIGNED_BYTE, true, INST_STRIDE, 40);
		gl2.vertexAttribDivisor(4, 1);
		gl2.bindBuffer(gl2.ELEMENT_ARRAY_BUFFER, this.quadIbo);
		gl2.bindVertexArray(null);
		this.invalidateProgramState();
		return true;
	}
	renderInstancedBatch(batch, m, alpha) {
		const cols = batch.columns;
		if (!cols || cols.count <= 0 || !batch.texture) return;
		this.setBlend(batch.blendMode);
		const n = Math.min(cols.count, batch.maxCount, cols.x.length, cols.y.length);
		if (n <= 0) return;
		if (!this.ensureInstancedResources()) {
			let lastSrc = null;
			let lastGlTex = null;
			for (let i = 0; i < n; i++) {
				const s = cols.order ? cols.order[i] : i;
				const fr = cols.frameIndex ? batch.texture.get(cols.frameIndex[s]) : batch.defaultFrame;
				if (!fr || fr.empty || fr.width <= 0 || fr.height <= 0) continue;
				if (fr.source !== lastSrc) {
					lastSrc = fr.source;
					lastGlTex = this.ensureGlTexture(lastSrc);
				}
				if (!lastGlTex) continue;
				const unit = this.assignTextureUnit(lastGlTex);
				const sx = cols.scaleX ? cols.scaleX[s] : 1;
				const sy = cols.scaleY ? cols.scaleY[s] : sx;
				const a = alpha * (cols.alpha ? cols.alpha[s] : 1);
				if (a <= 0) continue;
				const rgb = cols.tint ? cols.tint[s] : WHITE_RGB;
				const abgr = packColorAbgr(rgb, a);
				const w = fr.width * sx;
				const h = fr.height * sy;
				const x0 = cols.x[s] - w * batch.originX;
				const y0 = cols.y[s] - h * batch.originY;
				this.pushQuad(m, x0, y0, x0 + w, y0 + h, fr.u0, fr.v0, fr.u1, fr.v1, abgr, unit, MODE_MULTIPLY);
			}
			return;
		}
		this.flushAll();
		if (this.instF32.length < n * INST_FLOATS) {
			let cap = Math.max(1024, this.instF32.length / INST_FLOATS);
			while (cap < n) cap <<= 1;
			this.instStagingBuf = new ArrayBuffer(cap * INST_STRIDE);
			this.instF32 = new Float32Array(this.instStagingBuf);
			this.instU32 = new Uint32Array(this.instStagingBuf);
		}
		const f32 = this.instF32;
		const u32 = this.instU32;
		const ma = m.a, mb = m.b, mc = m.c, md = m.d, mtx = m.tx, mty = m.ty;
		const oxRatio = batch.originX;
		const oyRatio = batch.originY;
		const gl2 = this.gl;
		let vis = 0;
		let curSrc = null;
		let curGlTex = null;
		let boundProg = false;
		const flushSubRun = () => {
			if (vis === 0 || !curGlTex) return;
			if (!boundProg) {
				gl2.useProgram(this.instProgram);
				if (this.instUres) gl2.uniform2f(this.instUres, this.width, this.height);
				applyGlBlendMode(gl2, this.curBlend);
				gl2.bindVertexArray(this.instVao);
				gl2.bindBuffer(gl2.ARRAY_BUFFER, this.instDataVbo);
				boundProg = true;
			}
			this.bindTextureAt(0, curGlTex);
			gl2.bufferData(gl2.ARRAY_BUFFER, f32.subarray(0, vis * INST_FLOATS), gl2.STREAM_DRAW);
			gl2.drawElementsInstanced(gl2.TRIANGLES, 6, gl2.UNSIGNED_SHORT, 0, vis);
			this.curDrawCalls++;
			this.curFlushes++;
			this.curQuads += vis;
			this.curTris += vis * 2;
			vis = 0;
		};
		for (let i = 0; i < n; i++) {
			const s = cols.order ? cols.order[i] : i;
			const instA = alpha * (cols.alpha ? cols.alpha[s] : 1);
			if (instA <= 0) continue;
			const fr = cols.frameIndex ? batch.texture.get(cols.frameIndex[s]) : batch.defaultFrame;
			if (!fr || fr.empty || fr.width <= 0 || fr.height <= 0) continue;
			if (fr.source !== curSrc) {
				flushSubRun();
				curSrc = fr.source;
				curGlTex = this.ensureGlTexture(curSrc);
			}
			if (!curGlTex) continue;
			const sx = (cols.scaleX ? cols.scaleX[s] : 1) * fr.width;
			const sy = (cols.scaleY ? cols.scaleY[s] : cols.scaleX ? cols.scaleX[s] : 1) * fr.height;
			const rot = cols.rotation ? cols.rotation[s] : 0;
			const px = cols.x[s];
			const py = cols.y[s];
			let la, lb, lc, ld;
			if (rot === 0) {
				la = sx;
				lb = 0;
				lc = 0;
				ld = sy;
			} else {
				const cs = Math.cos(rot), sn = Math.sin(rot);
				la = cs * sx;
				lb = sn * sx;
				lc = -sn * sy;
				ld = cs * sy;
			}
			const ltx = px - la * oxRatio - lc * oyRatio;
			const lty = py - lb * oxRatio - ld * oyRatio;
			const ga = ma * la + mc * lb;
			const gb = mb * la + md * lb;
			const gc = ma * lc + mc * ld;
			const gd = mb * lc + md * ld;
			const gtx = ma * ltx + mc * lty + mtx;
			const gty = mb * ltx + md * lty + mty;
			const rgb = cols.tint ? cols.tint[s] : WHITE_RGB;
			const base = vis * INST_FLOATS;
			f32[base] = ga;
			f32[base + 1] = gb;
			f32[base + 2] = gc;
			f32[base + 3] = gd;
			f32[base + 4] = gtx;
			f32[base + 5] = gty;
			f32[base + 6] = fr.u0;
			f32[base + 7] = fr.v0;
			f32[base + 8] = fr.u1;
			f32[base + 9] = fr.v1;
			u32[base + 10] = packColorAbgr(rgb, instA);
			vis++;
		}
		flushSubRun();
		if (boundProg) {
			gl2.bindVertexArray(null);
			this.invalidateProgramState();
		}
	}
	/** Create an offscreen WebGL framebuffer target backed by a registered Stage `Texture` (`key`). */
	createRenderTarget(key, width, height, textures, filterMode = FilterMode.LINEAR) {
		const w = Math.max(1, Math.round(width));
		const h = Math.max(1, Math.round(height));
		const gl = this.gl;
		const fbo = gl.createFramebuffer();
		const glTex = gl.createTexture();
		if (!fbo || !glTex) throw new Error("Stage: failed to allocate WebGL RenderTarget");
		this.bindTextureAt(0, glTex);
		const filt = filterMode === FilterMode.NEAREST ? gl.NEAREST : gl.LINEAR;
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filt);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filt);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
		this.bindTextureAt(0, this.dummyTex);
		gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
		gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, glTex, 0);
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.activeFbo);
		const dummyStub = {
			width: w,
			height: h
		};
		const tex = textures.addImage(key, dummyStub, {
			filterMode,
			isRenderTarget: true
		});
		if (!tex) throw new Error("Stage: failed to register WebGL RenderTarget texture");
		const src = tex.source[0];
		src.glTexture = glTex;
		src.glWidth = w;
		src.glHeight = h;
		src.dirty = false;
		const baseFrame = tex.get();
		baseFrame.v0 = 1;
		baseFrame.v1 = 0;
		return {
			key,
			width: w,
			height: h,
			texture: tex,
			camera: new Camera(w, h, true),
			_fbo: fbo,
			readPixels: (out) => {
				const byteLen = w * h * 4;
				const dst = out && out.length >= byteLen ? out : new Uint8Array(byteLen);
				if (this.contextLost) return dst;
				this.flushAll();
				const raw = new Uint8Array(byteLen);
				const prev = this.activeFbo;
				gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
				gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, raw);
				gl.bindFramebuffer(gl.FRAMEBUFFER, prev);
				const rowStride = w * 4;
				for (let y = 0; y < h; y++) {
					const srcOff = (h - 1 - y) * rowStride;
					dst.set(raw.subarray(srcOff, srcOff + rowStride), y * rowStride);
				}
				return dst;
			},
			destroy: () => {
				try {
					if (!this.contextLost) {
						gl.deleteFramebuffer(fbo);
						gl.deleteTexture(glTex);
					}
					src.glTexture = null;
					textures.remove(key);
				} catch {}
			}
		};
	}
	/** Render a `DisplayList` (or custom pass callback) into an offscreen `StageRenderTarget` FBO (`camera` defaults to `target.camera`). */
	renderToTarget(target, content, camera = target.camera) {
		if (this.contextLost) return;
		this.flushAll();
		const gl = this.gl;
		const src = target.texture.source[0];
		if (!src?.glTexture) return;
		this.evictTextureFromUnits(src.glTexture);
		let fbo = target._fbo;
		if (!fbo) {
			const created = gl.createFramebuffer();
			if (!created) return;
			gl.bindFramebuffer(gl.FRAMEBUFFER, created);
			gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, src.glTexture, 0);
			fbo = created;
			target._fbo = fbo;
		} else gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
		const prevFbo = this.activeFbo;
		const prevFboTex = this.activeFboTex;
		const prevW = this.width;
		const prevH = this.height;
		this.activeFbo = fbo;
		this.activeFboTex = src.glTexture;
		this.width = target.width;
		this.height = target.height;
		this.updateProjection();
		gl.viewport(0, 0, target.width, target.height);
		this.syncClipBounds();
		camera.syncMetrics();
		if (camera.transparent) gl.clearColor(0, 0, 0, 0);
		else {
			const bg = camera.backgroundColor;
			gl.clearColor(bg.r * bg.a, bg.g * bg.a, bg.b * bg.a, bg.a);
		}
		gl.clear(gl.COLOR_BUFFER_BIT);
		this.invalidateProgramState();
		if (typeof content === "function") content(this, camera);
		else {
			const list = content.sorted();
			const camAlpha = camera.alpha;
			for (let i = 0; i < list.length; i++) this.renderNode(list[i], camera, null, camAlpha, 0);
		}
		this.flushAll();
		if (prevFboTex) this.evictTextureFromUnits(prevFboTex);
		this.activeFbo = prevFbo;
		this.activeFboTex = prevFboTex;
		gl.bindFramebuffer(gl.FRAMEBUFFER, prevFbo);
		this.width = prevW;
		this.height = prevH;
		this.updateProjection();
		gl.viewport(0, 0, prevW, prevH);
		this.invalidateProgramState();
		this.applyCurrentScissor();
	}
	renderBlitter(blitter, m, alpha) {
		const list = blitter.children.list;
		if (!list.length) return;
		if (this.activeCustomHandler) this.flushCustomHandler();
		this.setBlend(blitter.blendMode);
		for (let i = 0; i < list.length; i++) {
			const bob = list[i];
			if (!bob.visible || bob.alpha <= 0) continue;
			const frame = bob.frame;
			if (this.isOffscreen(m, bob.x, bob.y, bob.x + frame.width, bob.y + frame.height)) {
				this.curCulled++;
				continue;
			}
			const glTex = this.ensureGlTexture(frame.source);
			if (!glTex) continue;
			const unit = this.assignTextureUnit(glTex);
			const abgr = packColorAbgr(WHITE_RGB, alpha * bob.alpha);
			this.pushQuad(m, bob.x, bob.y, bob.x + frame.width, bob.y + frame.height, frame.u0, frame.v0, frame.u1, frame.v1, abgr, unit, MODE_MULTIPLY);
		}
	}
	renderNode(obj, camera, parentMat, parentAlpha, depth) {
		if (!obj.visible || obj.alpha <= 0) return;
		const effAlpha = parentAlpha * obj.alpha;
		if (effAlpha <= 0) return;
		let baseMat = parentMat;
		if (!baseMat) {
			if (obj.scrollFactorX === 1 && obj.scrollFactorY === 1) baseMat = camera.matrixCombined;
			else baseMat = camera.matrixForScrollFactor(obj.scrollFactorX, obj.scrollFactorY, this.sfMat);
		}
		let m;
		if (obj.x === 0 && obj.y === 0 && obj.scaleX === 1 && obj.scaleY === 1 && obj.rotation === 0 && obj.skewX === 0 && obj.skewY === 0) m = baseMat;
		else {
			if (depth >= this.matPool.length) this.matPool.push(createMatrix2D());
			m = multiplyMat(baseMat, obj.x, obj.y, obj.scaleX, obj.scaleY, obj.rotation, this.matPool[depth], obj.skewX, obj.skewY);
		}
		switch (obj.type) {
			case "Image":
			case "Sprite":
				this.renderImage(obj, camera, m, effAlpha);
				break;
			case "NineSlice":
				this.renderNineSlice(obj, m, effAlpha);
				break;
			case "TileSprite":
				this.renderTileSprite(obj, m, effAlpha);
				break;
			case "Rectangle":
				this.renderRectangle(obj, m, effAlpha);
				break;
			case "Panel":
				this.renderPanel(obj, m, effAlpha);
				break;
			case "MsdfIcon":
				this.renderMsdfIcon(obj, m, effAlpha);
				break;
			case "Text":
				this.renderText(obj, m, effAlpha);
				break;
			case "Graphics":
				this.renderGraphics(obj, m, effAlpha);
				break;
			case "Blitter":
				this.renderBlitter(obj, m, effAlpha);
				break;
			case "InstancedBatch":
				this.renderInstancedBatch(obj, m, effAlpha);
				break;
			case "ShapeBatch":
				this.renderShapeBatch(obj, m, effAlpha);
				break;
			case "Container": {
				const cont = obj;
				const mask = cont.clipMask;
				let clipped = false;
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
					this.pushScissor(sx0, sy0, sx1, sy1);
					clipped = true;
				}
				if (this.clipMaxX > this.clipMinX && this.clipMaxY > this.clipMinY) {
					const children = cont.sortedChildren();
					for (let i = 0; i < children.length; i++) this.renderNode(children[i], camera, m, effAlpha, depth + 1);
				}
				if (clipped) this.popScissor();
				break;
			}
			case "CustomPass": {
				const pass = obj;
				this.flushAll();
				this.invalidateProgramState();
				pass.onRender(pass, this, camera);
				if (pass.restoreState) this.restoreState();
				else this.invalidateProgramState();
				break;
			}
		}
	}
	render(displayList, camera) {
		if (this.contextLost) return;
		this.frameId++;
		this.curDrawCalls = 0;
		this.curFlushes = 0;
		this.curQuads = 0;
		this.curTris = 0;
		this.curCulled = 0;
		this.curTexBinds = 0;
		this.sdfBatcher?.resetFrameStats();
		this.msdfBatcher?.resetFrameStats();
		this.pixelAaBatcher?.resetFrameStats();
		camera.syncMetrics();
		const gl = this.gl;
		gl.viewport(0, 0, this.width, this.height);
		if (this.scissorStack.length > 0) {
			this.scissorStack.length = 0;
			gl.disable(gl.SCISSOR_TEST);
		}
		this.syncClipBounds();
		if (camera.transparent) gl.clearColor(0, 0, 0, 0);
		else {
			const bg = camera.backgroundColor;
			gl.clearColor(bg.r * bg.a, bg.g * bg.a, bg.b * bg.a, bg.a);
		}
		gl.clear(gl.COLOR_BUFFER_BIT);
		this.invalidateProgramState();
		this.curBlend = BlendModes.NORMAL;
		gl.enable(gl.BLEND);
		gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
		const list = displayList.sorted();
		const camAlpha = camera.alpha;
		for (let i = 0; i < list.length; i++) this.renderNode(list[i], camera, null, camAlpha, 0);
		this.flushAll();
		this.lastStats.drawCalls = this.curDrawCalls;
		this.lastStats.flushes = this.curFlushes;
		this.lastStats.quads = this.curQuads;
		this.lastStats.tris = this.curTris;
		this.lastStats.culled = this.curCulled;
		this.lastStats.texBinds = this.curTexBinds;
		this.lastStats.sdfPanels = this.sdfBatcher?.framePanels ?? 0;
		this.lastStats.sdfDraws = this.sdfBatcher?.frameDraws ?? 0;
		this.lastStats.msdfIcons = this.msdfBatcher?.frameIcons ?? 0;
		this.lastStats.msdfDraws = this.msdfBatcher?.frameDraws ?? 0;
		this.lastStats.pixelAaIcons = this.pixelAaBatcher?.frameIcons ?? 0;
		this.lastStats.pixelAaDraws = this.pixelAaBatcher?.frameDraws ?? 0;
	}
	destroy() {
		this.canvas.removeEventListener("webglcontextlost", this.onLostDom);
		this.canvas.removeEventListener("webglcontextrestored", this.onRestoredDom);
		this.removeAllListeners();
		this.sdfBatcher?.destroy(this.contextLost);
		this.sdfBatcher = null;
		this.msdfBatcher?.destroy(this.contextLost);
		this.msdfBatcher = null;
		this.pixelAaBatcher?.destroy(this.contextLost);
		this.pixelAaBatcher = null;
		if (!this.contextLost) try {
			const gl = this.gl;
			if (this.isWebGL2) {
				const gl2 = gl;
				if (this.quadVao) gl2.deleteVertexArray(this.quadVao);
				if (this.polyVao) gl2.deleteVertexArray(this.polyVao);
				if (this.instVao) gl2.deleteVertexArray(this.instVao);
			}
			if (this.vbo) gl.deleteBuffer(this.vbo);
			if (this.quadIbo) gl.deleteBuffer(this.quadIbo);
			if (this.polyIbo) gl.deleteBuffer(this.polyIbo);
			if (this.instCornerVbo) gl.deleteBuffer(this.instCornerVbo);
			if (this.instDataVbo) gl.deleteBuffer(this.instDataVbo);
			if (this.dummyTex) gl.deleteTexture(this.dummyTex);
			if (this.program) gl.deleteProgram(this.program);
			if (this.singleProgram) gl.deleteProgram(this.singleProgram);
			if (this.instProgram) gl.deleteProgram(this.instProgram);
		} catch {}
		this.quadVao = null;
		this.polyVao = null;
		this.vbo = null;
		this.quadIbo = null;
		this.polyIbo = null;
		this.dummyTex = null;
		this.program = null;
		this.singleProgram = null;
		this.activeProgram = null;
		this.boundTexCache.fill(null);
		this.activeTexUnit = -1;
		this.batchStateBound = false;
		this.boundVao = null;
		this.boundArrayBuf = null;
	}
};
// src/input.ts
var Pointer = class {
	id;
	identifier = -1;
	x = 0;
	y = 0;
	worldX = 0;
	worldY = 0;
	isDown = false;
	wasTouch = false;
	button = 0;
	buttons = 0;
	deltaX = 0;
	deltaY = 0;
	deltaZ = 0;
	event = null;
	/**
	* Transient high-frequency sub-samples in game/canvas pixels from `PointerEvent.getCoalescedEvents()`.
	* Populated ONLY during `'pointermove'` emission when `> 1` samples are present, and cleared (`null`)
	* immediately afterward so stale samples never leak across events.
	*/
	coalesced = null;
	constructor(id) {
		this.id = id;
	}
	updateWorldPoint(camera) {
		if (!camera) {
			this.worldX = this.x;
			this.worldY = this.y;
			return;
		}
		const m = camera.matrixCombined;
		this.worldX = (this.x - m.tx) / (m.a || 1);
		this.worldY = (this.y - m.ty) / (m.d || 1);
	}
	positionToCamera(camera) {
		const m = camera.matrixCombined;
		return {
			x: (this.x - m.tx) / (m.a || 1),
			y: (this.y - m.ty) / (m.d || 1)
		};
	}
};
function normalizeKeyToken(codeOrKey) {
	const str = String(codeOrKey ?? "");
	if (str === " ") return "SPACE";
	const raw = str.trim();
	if (!raw) return "";
	const up = raw.toUpperCase();
	if (up.length === 1 && up >= "A" && up <= "Z") return `KEY${up}`;
	if (up.length === 1 && up >= "0" && up <= "9") return `DIGIT${up}`;
	return up;
}
var KeyboardPlugin = class extends EventEmitter {
	win;
	getFrameSeq;
	getWriteFrameSeq;
	downCodes = /* @__PURE__ */ new Set();
	pressedUntil = /* @__PURE__ */ new Map();
	releasedUntil = /* @__PURE__ */ new Map();
	onKeyDown;
	onKeyUp;
	onBlur;
	constructor(win, getFrameSeq = () => 0, getWriteFrameSeq = getFrameSeq) {
		super();
		this.win = win;
		this.getFrameSeq = getFrameSeq;
		this.getWriteFrameSeq = getWriteFrameSeq;
		this.onKeyDown = (e) => {
			const code = normalizeKeyToken(e.code || e.key);
			if (code) {
				if (!this.downCodes.has(code)) {
					this.downCodes.add(code);
					this.pressedUntil.set(code, this.getWriteFrameSeq());
				}
			}
			this.emit("keydown", e);
			if (code) this.emit(`keydown-${code}`, e);
		};
		this.onKeyUp = (e) => {
			const code = normalizeKeyToken(e.code || e.key);
			if (code && this.downCodes.delete(code)) this.releasedUntil.set(code, this.getWriteFrameSeq());
			this.emit("keyup", e);
			if (code) this.emit(`keyup-${code}`, e);
		};
		this.onBlur = () => {
			this.resetKeys();
		};
		win.addEventListener("keydown", this.onKeyDown);
		win.addEventListener("keyup", this.onKeyUp);
		win.addEventListener("blur", this.onBlur);
	}
	/** Returns `true` while `codeOrKey` (e.g. `'KeyW'`, `'W'`, `'ArrowLeft'`, `'Space'`, `' '`) is held down. */
	isDown(codeOrKey) {
		const code = normalizeKeyToken(codeOrKey);
		return code ? this.downCodes.has(code) : false;
	}
	/** Returns `true` only through the simulation frame during which `codeOrKey` transitioned up -> down. */
	justPressed(codeOrKey) {
		const code = normalizeKeyToken(codeOrKey);
		if (!code) return false;
		const until = this.pressedUntil.get(code);
		return until !== void 0 && this.getFrameSeq() <= until;
	}
	/** Returns `true` only through the simulation frame during which `codeOrKey` transitioned down -> up. */
	justReleased(codeOrKey) {
		const code = normalizeKeyToken(codeOrKey);
		if (!code) return false;
		const until = this.releasedUntil.get(code);
		return until !== void 0 && this.getFrameSeq() <= until;
	}
	/** Synthesize a deterministic key event from an `InputProvider` (headless timeline, replay, or Mod controller). */
	injectKey(type, codeOrKey, key) {
		const code = normalizeKeyToken(codeOrKey);
		if (!code) return;
		const synth = {
			type,
			code: codeOrKey,
			key: key ?? codeOrKey,
			repeat: type === "keydown" && this.downCodes.has(code),
			preventDefault() {}
		};
		if (type === "keydown") this.onKeyDown(synth);
		else this.onKeyUp(synth);
	}
	/** Release all currently held keys (called automatically on window blur). */
	resetKeys() {
		const f = this.getWriteFrameSeq();
		for (const c of this.downCodes) this.releasedUntil.set(c, f);
		this.downCodes.clear();
	}
	destroy() {
		this.win.removeEventListener("keydown", this.onKeyDown);
		this.win.removeEventListener("keyup", this.onKeyUp);
		this.win.removeEventListener("blur", this.onBlur);
		this.downCodes.clear();
		this.pressedUntil.clear();
		this.releasedUntil.clear();
		this.removeAllListeners();
	}
};
var InputPlugin = class extends EventEmitter {
	manager;
	keyboard;
	activePointer;
	enabled = true;
	canvas;
	win;
	getCamera;
	mousePointer;
	touchPointers;
	bound = [];
	coalescedPool = [];
	coalescedScratch = [];
	resizeObserver = null;
	lastTouchMs = -1e9;
	constructor(canvas, win, getCamera, config = {}, getFrameSeq = () => 0, getWriteFrameSeq = getFrameSeq) {
		super();
		this.canvas = canvas;
		this.win = win;
		this.getCamera = getCamera;
		const maxTouch = Math.max(2, (config.activePointers ?? 2) + 1);
		this.mousePointer = new Pointer(0);
		this.touchPointers = [];
		for (let i = 1; i <= maxTouch; i++) {
			const p = new Pointer(i);
			p.wasTouch = true;
			this.touchPointers.push(p);
		}
		this.activePointer = this.mousePointer;
		this.manager = {
			pointers: [this.mousePointer, ...this.touchPointers],
			canvas
		};
		this.keyboard = config.keyboard === false ? null : new KeyboardPlugin(win, getFrameSeq, getWriteFrameSeq);
		const preventDown = config.mouse?.preventDefaultDown ?? false;
		const preventMove = config.mouse?.preventDefaultMove ?? false;
		const preventUp = config.mouse?.preventDefaultUp ?? false;
		const preventWheel = config.mouse?.preventDefaultWheel ?? true;
		const RECT_TTL_MS = 250;
		let cachedRect = null;
		let cachedRectAt = -1e9;
		let lastCw = canvas.width;
		let lastCh = canvas.height;
		const refreshRect = (now = performance.now()) => {
			cachedRect = canvas.getBoundingClientRect();
			cachedRectAt = now;
			lastCw = canvas.width;
			lastCh = canvas.height;
			return cachedRect;
		};
		const invalidateRect = () => {
			cachedRect = null;
			cachedRectAt = -1e9;
		};
		const getRect = () => {
			const now = performance.now();
			if (!cachedRect || cachedRect.width === 0 || cachedRect.height === 0 || canvas.width !== lastCw || canvas.height !== lastCh || now - cachedRectAt > RECT_TTL_MS) return refreshRect(now);
			return cachedRect;
		};
		const toGamePoint = (clientX, clientY, p, rect = getRect()) => {
			const rw = rect.width || 1;
			const rh = rect.height || 1;
			p.x = (clientX - rect.left) * canvas.width / rw;
			p.y = (clientY - rect.top) * canvas.height / rh;
			p.updateWorldPoint(this.getCamera());
		};
		const fillCoalesced = (e, rect) => {
			if (typeof e.getCoalescedEvents !== "function") return null;
			const raw = e.getCoalescedEvents();
			const len = raw ? raw.length : 0;
			if (len <= 1) return null;
			const rw = rect.width || 1;
			const rh = rect.height || 1;
			const cw = canvas.width;
			const ch = canvas.height;
			const left = rect.left;
			const top = rect.top;
			const out = this.coalescedScratch;
			out.length = len;
			for (let i = 0; i < len; i++) {
				const ev = raw[i];
				let pt = this.coalescedPool[i];
				if (!pt) {
					pt = {
						x: 0,
						y: 0
					};
					this.coalescedPool[i] = pt;
				}
				pt.x = (ev.clientX - left) * cw / rw;
				pt.y = (ev.clientY - top) * ch / rh;
				out[i] = pt;
			}
			return out;
		};
		const emitPointerMove = (p, e, rect) => {
			const coalesced = fillCoalesced(e, rect);
			p.coalesced = coalesced;
			this.activePointer = p;
			try {
				this.emit("pointermove", p);
			} finally {
				p.coalesced = null;
				if (coalesced) this.coalescedScratch.length = 0;
			}
		};
		const blurNonFieldActiveElement = () => {
			const doc = canvas.ownerDocument;
			const ae = doc?.activeElement;
			if (ae && typeof ae.blur === "function" && ae !== canvas && ae !== doc?.body && !ae.hasAttribute?.("data-stage-keep-focus") && !ae.hasAttribute?.("data-stage2d-keep-focus") && (ae.tagName === "INPUT" || ae.tagName === "TEXTAREA" || ae.tagName === "SELECT" || ae.isContentEditable)) try {
				ae.blur();
			} catch {}
		};
		const isEmulatedMouse = () => performance.now() - this.lastTouchMs < 600;
		const on = (target, type, fn, opts) => {
			target.addEventListener(type, fn, opts);
			this.bound.push([
				target,
				type,
				fn,
				opts
			]);
		};
		on(win, "resize", invalidateRect, { passive: true });
		on(win, "scroll", invalidateRect, {
			passive: true,
			capture: true
		});
		on(win, "orientationchange", invalidateRect, { passive: true });
		const HostResizeObserver = win.ResizeObserver ?? (typeof ResizeObserver === "function" ? ResizeObserver : void 0);
		if (typeof HostResizeObserver === "function") {
			const ro = new HostResizeObserver(invalidateRect);
			ro.observe(canvas);
			this.resizeObserver = ro;
		}
		const findTouch = (id) => {
			for (let i = 0; i < this.touchPointers.length; i++) if (this.touchPointers[i].isDown && this.touchPointers[i].identifier === id) return this.touchPointers[i];
			return null;
		};
		const allocTouch = (id) => {
			const existing = findTouch(id);
			if (existing) return existing;
			for (let i = 0; i < this.touchPointers.length; i++) if (!this.touchPointers[i].isDown) {
				const p = this.touchPointers[i];
				p.identifier = id;
				p.isDown = true;
				p.wasTouch = true;
				return p;
			}
			return null;
		};
		const hasActiveTouch = () => {
			for (let i = 0; i < this.touchPointers.length; i++) if (this.touchPointers[i].isDown) return true;
			return false;
		};
		const reconcileTouches = (activeTouches, sourceEvent) => {
			if (!activeTouches) return;
			for (let i = 0; i < this.touchPointers.length; i++) {
				const p = this.touchPointers[i];
				if (!p.isDown) continue;
				let alive = false;
				for (let j = 0; j < activeTouches.length; j++) if (activeTouches[j].identifier === p.identifier) {
					alive = true;
					break;
				}
				if (alive) continue;
				p.isDown = false;
				p.identifier = -1;
				p.buttons = 0;
				p.event = {
					type: "touchcancel",
					timeStamp: sourceEvent?.timeStamp ?? performance.now()
				};
				this.activePointer = p;
				this.emit("pointerup", p);
			}
		};
		if (typeof win.PointerEvent === "function") {
			on(canvas, "pointerdown", ((e) => {
				if (!this.enabled) return;
				if (e.pointerType === "touch") {
					blurNonFieldActiveElement();
					const now = performance.now();
					this.lastTouchMs = now;
					const rect = refreshRect(now);
					const p = allocTouch(e.pointerId);
					if (!p) return;
					p.button = 0;
					p.buttons = e.buttons || 1;
					p.event = e;
					toGamePoint(e.clientX, e.clientY, p, rect);
					this.activePointer = p;
					this.emit("pointerdown", p);
					return;
				}
				if (preventDown) e.preventDefault();
				const rect = refreshRect();
				const p = this.mousePointer;
				p.wasTouch = false;
				p.identifier = e.pointerId;
				p.isDown = true;
				p.button = e.button;
				p.buttons = e.buttons;
				p.event = e;
				toGamePoint(e.clientX, e.clientY, p, rect);
				this.activePointer = p;
				this.emit("pointerdown", p);
			}));
			on(win, "pointermove", ((e) => {
				if (!this.enabled) return;
				if (e.pointerType === "touch") {
					this.lastTouchMs = performance.now();
					const p = findTouch(e.pointerId);
					if (!p) return;
					const rect = getRect();
					p.buttons = e.buttons || 1;
					p.event = e;
					toGamePoint(e.clientX, e.clientY, p, rect);
					emitPointerMove(p, e, rect);
					return;
				}
				const onCanvas = e.target === canvas;
				const p = this.mousePointer;
				if (!onCanvas && !p.isDown) return;
				if (p.isDown && p.identifier !== -1 && e.pointerId !== p.identifier) return;
				if (preventMove && onCanvas) e.preventDefault();
				const rect = getRect();
				p.wasTouch = false;
				p.buttons = e.buttons;
				p.event = e;
				toGamePoint(e.clientX, e.clientY, p, rect);
				emitPointerMove(p, e, rect);
			}));
			const onPointerEnd = (e) => {
				if (!this.enabled) return;
				if (e.pointerType === "touch") {
					this.lastTouchMs = performance.now();
					const p = findTouch(e.pointerId);
					if (!p) return;
					p.isDown = false;
					p.identifier = -1;
					p.buttons = 0;
					p.event = e;
					toGamePoint(e.clientX, e.clientY, p);
					this.activePointer = p;
					this.emit("pointerup", p);
					return;
				}
				const p = this.mousePointer;
				if (!p.isDown && e.target !== canvas) return;
				if (p.isDown && p.identifier !== -1 && e.pointerId !== p.identifier) return;
				if (preventUp && e.target === canvas) e.preventDefault();
				p.wasTouch = false;
				p.isDown = false;
				p.identifier = -1;
				p.button = e.button;
				p.buttons = e.buttons;
				p.event = e;
				toGamePoint(e.clientX, e.clientY, p);
				this.activePointer = p;
				this.emit(e.type === "pointercancel" || e.target === canvas ? "pointerup" : "pointerupoutside", p);
			};
			on(win, "pointerup", onPointerEnd);
			on(win, "pointercancel", onPointerEnd);
			on(canvas, "pointerleave", ((e) => {
				if (!this.enabled || e.pointerType === "touch") return;
				this.emit("gameout");
			}));
			on(canvas, "touchstart", ((e) => {
				if (!this.enabled) return;
				if (e.cancelable) e.preventDefault();
			}), { passive: false });
			on(win, "touchmove", ((e) => {
				if (!this.enabled) return;
				if (hasActiveTouch() && e.cancelable) e.preventDefault();
			}), { passive: false });
			const onTouchClean = (e) => {
				if (!this.enabled) return;
				if (e.touches && e.touches.length === 0 && hasActiveTouch()) {
					const cancelEvent = {
						type: "pointercancel",
						timeStamp: e.timeStamp ?? performance.now()
					};
					for (let i = 0; i < this.touchPointers.length; i++) {
						const p = this.touchPointers[i];
						if (!p.isDown) continue;
						p.isDown = false;
						p.identifier = -1;
						p.buttons = 0;
						p.event = cancelEvent;
						this.activePointer = p;
						this.emit("pointerup", p);
					}
				}
			};
			on(win, "touchend", onTouchClean, { passive: true });
			on(win, "touchcancel", onTouchClean, { passive: true });
		} else {
			on(canvas, "mousedown", ((e) => {
				if (!this.enabled || isEmulatedMouse()) return;
				if (preventDown) e.preventDefault();
				refreshRect();
				const p = this.mousePointer;
				p.wasTouch = false;
				p.isDown = true;
				p.button = e.button;
				p.buttons = e.buttons;
				p.event = e;
				toGamePoint(e.clientX, e.clientY, p);
				this.activePointer = p;
				this.emit("pointerdown", p);
			}));
			on(win, "mousemove", ((e) => {
				if (!this.enabled || isEmulatedMouse()) return;
				const onCanvas = e.target === canvas;
				if (!onCanvas && !this.mousePointer.isDown) return;
				if (preventMove && onCanvas) e.preventDefault();
				const p = this.mousePointer;
				p.wasTouch = false;
				p.buttons = e.buttons;
				p.event = e;
				toGamePoint(e.clientX, e.clientY, p);
				this.activePointer = p;
				this.emit("pointermove", p);
			}));
			on(win, "mouseup", ((e) => {
				if (!this.enabled || isEmulatedMouse()) return;
				const p = this.mousePointer;
				if (!p.isDown && e.target !== canvas) return;
				if (preventUp && e.target === canvas) e.preventDefault();
				p.wasTouch = false;
				p.isDown = false;
				p.button = e.button;
				p.buttons = e.buttons;
				p.event = e;
				toGamePoint(e.clientX, e.clientY, p);
				this.activePointer = p;
				this.emit(e.target === canvas ? "pointerup" : "pointerupoutside", p);
			}));
			on(canvas, "mouseleave", (() => {
				if (!this.enabled) return;
				this.emit("gameout");
			}));
			on(canvas, "touchstart", ((e) => {
				if (!this.enabled) return;
				blurNonFieldActiveElement();
				if (e.cancelable) e.preventDefault();
				const now = performance.now();
				this.lastTouchMs = now;
				refreshRect(now);
				reconcileTouches(e.touches, e);
				for (let i = 0; i < e.changedTouches.length; i++) {
					const t = e.changedTouches[i];
					const p = allocTouch(t.identifier);
					if (!p) continue;
					p.button = 0;
					p.buttons = 1;
					p.event = e;
					toGamePoint(t.clientX, t.clientY, p);
					this.activePointer = p;
					this.emit("pointerdown", p);
				}
			}), { passive: false });
			on(win, "touchmove", ((e) => {
				if (!this.enabled) return;
				this.lastTouchMs = performance.now();
				let matched = false;
				for (let i = 0; i < e.changedTouches.length; i++) {
					const t = e.changedTouches[i];
					const p = findTouch(t.identifier);
					if (!p) continue;
					if (!matched) {
						matched = true;
						if (e.cancelable) e.preventDefault();
					}
					p.event = e;
					toGamePoint(t.clientX, t.clientY, p);
					this.activePointer = p;
					this.emit("pointermove", p);
				}
			}), { passive: false });
			const onTouchEnd = (e) => {
				if (!this.enabled) return;
				this.lastTouchMs = performance.now();
				for (let i = 0; i < e.changedTouches.length; i++) {
					const t = e.changedTouches[i];
					const p = findTouch(t.identifier);
					if (!p) continue;
					p.isDown = false;
					p.identifier = -1;
					p.buttons = 0;
					p.event = e;
					toGamePoint(t.clientX, t.clientY, p);
					this.activePointer = p;
					this.emit("pointerup", p);
				}
				reconcileTouches(e.touches, e);
			};
			on(win, "touchend", onTouchEnd, { passive: true });
			on(win, "touchcancel", onTouchEnd, { passive: true });
		}
		on(win, "blur", (() => {
			if (!this.enabled) return;
			const cancelEvent = {
				type: "pointercancel",
				timeStamp: performance.now()
			};
			if (this.mousePointer.isDown) {
				const p = this.mousePointer;
				p.isDown = false;
				p.identifier = -1;
				p.buttons = 0;
				p.event = cancelEvent;
				this.activePointer = p;
				this.emit("pointerup", p);
			}
			for (let i = 0; i < this.touchPointers.length; i++) {
				const p = this.touchPointers[i];
				if (!p.isDown) continue;
				p.isDown = false;
				p.identifier = -1;
				p.buttons = 0;
				p.event = cancelEvent;
				this.activePointer = p;
				this.emit("pointerup", p);
			}
			this.emit("gameout");
		}));
		on(canvas, "wheel", ((e) => {
			if (!this.enabled) return;
			if (preventWheel) e.preventDefault();
			refreshRect();
			const p = this.mousePointer;
			p.wasTouch = false;
			p.deltaX = e.deltaX;
			p.deltaY = e.deltaY;
			p.deltaZ = e.deltaZ;
			p.event = e;
			toGamePoint(e.clientX, e.clientY, p);
			this.activePointer = p;
			this.emit("wheel", p, [], e.deltaX, e.deltaY, e.deltaZ);
		}), { passive: !preventWheel });
	}
	setPollAlways() {
		return this;
	}
	destroy() {
		this.resizeObserver?.disconnect();
		this.resizeObserver = null;
		this.mousePointer.coalesced = null;
		for (let i = 0; i < this.touchPointers.length; i++) this.touchPointers[i].coalesced = null;
		this.coalescedScratch.length = 0;
		this.coalescedPool.length = 0;
		for (const [target, type, fn, opts] of this.bound.splice(0)) target.removeEventListener(type, fn, opts);
		this.keyboard?.destroy();
		this.removeAllListeners();
	}
};
// src/game.ts
/** Monotonic, deterministic engine frame clock shared across scene updates, input hit-testing, and UX/perf tracing. */
var EngineClock = class {
	/** Monotonically increasing count of actually stepped frames (idle-skipped frames do not increment). */
	frameSeq = 0;
	/** Deterministic simulation clock in ms (advances only on stepped non-paused frames, clamped <= 100 ms/step). */
	simTimeMs = 0;
	/** Clamped delta ms of the most recent stepped frame. */
	lastDeltaMs = 0;
	/** High-res wall timestamp (`performance.now()`) of the most recent stepped frame. */
	wallTimeMs = 0;
	/** High-res wall timestamp when the engine instance was constructed. */
	startedAtMs;
	constructor(now = typeof performance !== "undefined" ? performance.now() : Date.now()) {
		this.startedAtMs = now;
		this.wallTimeMs = now;
	}
	advance(wallTimeMs, deltaMs) {
		const clamped = deltaMs > 0 ? Math.min(100, deltaMs) : 0;
		this.frameSeq++;
		this.simTimeMs += clamped;
		this.lastDeltaMs = clamped;
		this.wallTimeMs = wallTimeMs;
	}
	snapshot() {
		return {
			frameSeq: this.frameSeq,
			simTimeMs: Math.round(this.simTimeMs),
			lastDeltaMs: +this.lastDeltaMs.toFixed(2),
			wallTimeMs: Math.round(this.wallTimeMs),
			startedAtMs: Math.round(this.startedAtMs)
		};
	}
};
const LOADER_STALL_RETRY_MS = 6e3;
function retryAssetUrl(url) {
	if (!/^(?:https?:\/\/|\/)/i.test(url)) return url;
	const hashIdx = url.indexOf("#");
	const base = hashIdx >= 0 ? url.slice(0, hashIdx) : url;
	const hash = hashIdx >= 0 ? url.slice(hashIdx) : "";
	return `${base}${base.includes("?") ? "&" : "?"}r=1${hash}`;
}
var LoaderPlugin = class extends EventEmitter {
	textures;
	queue = [];
	pending = /* @__PURE__ */ new Set();
	activeTimers = /* @__PURE__ */ new Set();
	activeImages = /* @__PURE__ */ new Set();
	cors = "anonymous";
	loading = false;
	batchToken = 0;
	constructor(textures) {
		super();
		this.textures = textures;
	}
	setCORS(value) {
		this.cors = value;
		return this;
	}
	image(key, url, options) {
		this.queue.push({
			kind: "image",
			key,
			url,
			imageOpts: options
		});
		return this;
	}
	spritesheet(key, url, config) {
		this.queue.push({
			kind: "spritesheet",
			key,
			url,
			sheet: config
		});
		return this;
	}
	atlas(key, imageUrl, atlasData, options) {
		this.queue.push({
			kind: "atlas",
			key,
			url: imageUrl,
			atlas: atlasData,
			imageOpts: options
		});
		return this;
	}
	get hasQueued() {
		return this.queue.length > 0;
	}
	pendingKeys() {
		const out = [];
		for (const item of this.pending) out.push(item.key);
		return out;
	}
	cancel() {
		this.batchToken++;
		this.loading = false;
		this.queue.length = 0;
		this.pending.clear();
		for (const timer of this.activeTimers) clearTimeout(timer);
		this.activeTimers.clear();
		for (const img of this.activeImages) {
			img.onload = null;
			img.onerror = null;
		}
		this.activeImages.clear();
	}
	start() {
		if (this.loading) return;
		const batch = this.queue.splice(0);
		if (!batch.length) {
			this.emit("progress", 1);
			this.emit("complete", this, 0, 0);
			return;
		}
		this.loading = true;
		const token = ++this.batchToken;
		let done = 0;
		let failed = 0;
		const total = batch.length;
		this.pending.clear();
		for (let i = 0; i < batch.length; i++) this.pending.add(batch[i]);
		const isAborted = () => token !== this.batchToken;
		const finishOne = (item, ok) => {
			if (isAborted()) return;
			this.pending.delete(item);
			done++;
			if (!ok) failed++;
			this.emit("progress", done / total);
			if (isAborted()) return;
			if (ok) this.emit("filecomplete", item.key, item.kind);
			else this.emit("loaderror", item);
			if (isAborted()) return;
			if (done === total) {
				this.loading = false;
				for (const timer of this.activeTimers) clearTimeout(timer);
				this.activeTimers.clear();
				this.activeImages.clear();
				this.pending.clear();
				this.emit("complete", this, total - failed, failed);
			}
		};
		for (let i = 0; i < batch.length; i++) {
			const item = batch[i];
			const canRetry = /^(?:https?:\/\/|\/)/i.test(item.url);
			let settled = false;
			let retried = false;
			let activeImg = null;
			let stallTimer = null;
			const clearStallTimer = () => {
				if (stallTimer !== null) {
					clearTimeout(stallTimer);
					this.activeTimers.delete(stallTimer);
					stallTimer = null;
				}
			};
			const detachImg = (img) => {
				if (!img) return;
				img.onload = null;
				img.onerror = null;
				this.activeImages.delete(img);
			};
			const settle = (ok) => {
				if (settled || isAborted()) return;
				settled = true;
				clearStallTimer();
				detachImg(activeImg);
				activeImg = null;
				finishOne(item, ok);
			};
			const triggerRetry = () => {
				if (settled || isAborted() || retried || !canRetry) return;
				retried = true;
				clearStallTimer();
				detachImg(activeImg);
				activeImg = null;
				loadAttempt(retryAssetUrl(item.url));
			};
			const armStall = () => {
				clearStallTimer();
				if (settled || isAborted() || retried || !canRetry) return;
				const timer = setTimeout(() => {
					this.activeTimers.delete(timer);
					if (stallTimer === timer) stallTimer = null;
					if (settled || isAborted() || retried) return;
					if (typeof document !== "undefined" && document.hidden) {
						armStall();
						return;
					}
					triggerRetry();
				}, LOADER_STALL_RETRY_MS);
				stallTimer = timer;
				this.activeTimers.add(timer);
			};
			const loadAttempt = (src) => {
				if (settled || isAborted()) return;
				const img = new Image();
				activeImg = img;
				this.activeImages.add(img);
				if (this.cors && !src.startsWith("data:") && !src.startsWith("blob:")) img.crossOrigin = this.cors;
				img.onload = () => {
					if (settled || isAborted() || activeImg !== img) return;
					try {
						if (item.kind === "spritesheet" && item.sheet) this.textures.addSpriteSheet(item.key, img, item.sheet);
						else if (item.kind === "atlas" && item.atlas) this.textures.addAtlas(item.key, img, item.atlas, item.imageOpts);
						else this.textures.addImage(item.key, img, item.imageOpts);
						settle(true);
					} catch {
						settle(false);
					}
				};
				img.onerror = () => {
					if (settled || isAborted() || activeImg !== img) return;
					if (!retried && canRetry) {
						triggerRetry();
						return;
					}
					settle(false);
				};
				img.src = src;
				if (!retried) armStall();
			};
			loadAttempt(item.url);
		}
	}
};
var JsonCache = class {
	store = /* @__PURE__ */ new Map();
	add(key, data) {
		this.store.set(key, data);
		return this;
	}
	get(key) {
		return this.store.get(key);
	}
	exists(key) {
		return this.store.has(key);
	}
	remove(key) {
		return this.store.delete(key);
	}
	clear() {
		this.store.clear();
	}
};
var GameObjectFactory = class {
	scene;
	addToList;
	constructor(scene, addToList) {
		this.scene = scene;
		this.addToList = addToList;
	}
	register(obj, explicitAdd) {
		if (explicitAdd ?? this.addToList) this.scene._displayList.add(obj);
		return obj;
	}
	image(x, y, key, frame) {
		return this.register(new ImageObject(this.scene, x, y, key, frame));
	}
	sprite(x, y, key, frame) {
		return this.register(new SpriteObject(this.scene, x, y, key, frame));
	}
	nineslice(x, y, key, frame, width, height, left, right, top, bottom) {
		return this.register(new NineSliceObject(this.scene, x, y, key, frame, width, height, left, right, top, bottom));
	}
	tileSprite(x, y, width, height, key, frame) {
		return this.register(new TileSpriteObject(this.scene, x, y, width, height, key, frame));
	}
	rectangle(x, y, width, height, fillColor, fillAlpha) {
		return this.register(new RectangleObject(this.scene, x, y, width, height, fillColor, fillAlpha));
	}
	panel(x, y, width, height, style) {
		return this.register(new PanelObject(this.scene, x, y, width, height, style));
	}
	msdfIcon(x, y, size, config) {
		return this.register(new MsdfIconObject(this.scene, x, y, size, config));
	}
	text(x, y, text, style) {
		return this.register(new TextObject(this.scene, x, y, text, style));
	}
	graphics(config) {
		const g = new Graphics(this.scene);
		if (config?.x !== void 0) g.x = config.x;
		if (config?.y !== void 0) g.y = config.y;
		return this.register(g, config?.add);
	}
	blitter(x, y, key) {
		return this.register(new BlitterObject(this.scene, x, y, key));
	}
	instancedBatch(key, maxCount = 1024, frame) {
		return this.register(new InstancedBatchObject(this.scene, key, maxCount, frame));
	}
	/** Create an immediate-mode per-frame `DrawStreamObject` (`sprite()` / `writeBulk()`). */
	drawStream(key, options) {
		return this.register(new DrawStreamObject(this.scene, key, options));
	}
	/** Create a zero-texture GPU analytical SDF shape batch (`circles`, `rings`, `pills`, `rounded rects`). */
	shapeBatch(maxCount = 1024, defaults) {
		return this.register(new ShapeBatchObject(this.scene, maxCount, defaults));
	}
	container(x = 0, y = 0, children) {
		return this.register(new Container(this.scene, x, y, children));
	}
	customPass(onRender, options) {
		return this.register(new CustomPassObject(this.scene, onRender, options));
	}
};
var ScaleManager = class extends EventEmitter {
	canvas;
	renderer;
	width;
	height;
	logicalWidth;
	logicalHeight;
	zoom;
	mode;
	displayScale;
	constructor(canvas, renderer, width, height, zoom = 1, mode = Scale.NONE) {
		super();
		this.canvas = canvas;
		this.renderer = renderer;
		this.width = Math.max(1, Math.round(width));
		this.height = Math.max(1, Math.round(height));
		this.logicalWidth = this.width;
		this.logicalHeight = this.height;
		this.zoom = zoom > 0 ? zoom : 1;
		this.mode = mode;
		this.displayScale = {
			x: 1 / this.zoom,
			y: 1 / this.zoom
		};
	}
	resize(width, height) {
		const w = Math.max(1, Math.round(width));
		const h = Math.max(1, Math.round(height));
		this.width = w;
		this.height = h;
		this.displayScale.x = 1 / (this.zoom || 1);
		this.displayScale.y = 1 / (this.zoom || 1);
		this.renderer.resize(w, h);
		this.emit("resize", {
			width: w,
			height: h
		}, {
			width: w,
			height: h
		}, {
			width: w,
			height: h
		});
		return this;
	}
	/**
	* Proportionally fit `canvas.style.width/height` inside `availWidth × availHeight` (or `canvas.parentElement` / `window`)
	* preserving `logicalWidth : logicalHeight` aspect ratio (zero CSS matrix distortion; `InputPlugin` & `clientToWorld` stay exact).
	*/
	fitToContainer(availWidth, availHeight) {
		const parent = this.canvas?.parentElement;
		const win = this.canvas?.ownerDocument?.defaultView;
		const parentW = parent?.clientWidth ?? 0;
		const parentH = parent?.clientHeight ?? 0;
		const aw = Math.max(1, availWidth ?? (parentW > 0 ? parentW : void 0) ?? win?.innerWidth ?? this.logicalWidth);
		const ah = Math.max(1, availHeight ?? (parentH > 0 ? parentH : void 0) ?? win?.innerHeight ?? this.logicalHeight);
		const lw = Math.max(1, this.logicalWidth);
		const lh = Math.max(1, this.logicalHeight);
		const scale = Math.min(aw / lw, ah / lh);
		const cssWidth = Math.max(1, Math.round(lw * scale));
		const cssHeight = Math.max(1, Math.round(lh * scale));
		const offsetX = Math.floor((aw - cssWidth) * .5);
		const offsetY = Math.floor((ah - cssHeight) * .5);
		if (this.canvas?.style) {
			this.canvas.style.width = `${cssWidth}px`;
			this.canvas.style.height = `${cssHeight}px`;
		}
		this.displayScale.x = this.width / cssWidth;
		this.displayScale.y = this.height / cssHeight;
		return {
			scale,
			cssWidth,
			cssHeight,
			offsetX,
			offsetY
		};
	}
	/**
	* Resize the backing canvas and `logicalWidth/logicalHeight` to fill `availWidth × availHeight`
	* (or `canvas.parentElement` / `window`) 1:1 without letterboxing (`Scale.RESIZE`), emitting `'resize'`.
	*/
	fitToResizeContainer(availWidth, availHeight) {
		const parent = this.canvas?.parentElement;
		const win = this.canvas?.ownerDocument?.defaultView;
		const parentW = parent?.clientWidth ?? 0;
		const parentH = parent?.clientHeight ?? 0;
		const w = Math.max(1, Math.round(availWidth ?? (parentW > 0 ? parentW : void 0) ?? win?.innerWidth ?? this.width));
		const h = Math.max(1, Math.round(availHeight ?? (parentH > 0 ? parentH : void 0) ?? win?.innerHeight ?? this.height));
		if (this.canvas?.style) {
			this.canvas.style.width = `${w}px`;
			this.canvas.style.height = `${h}px`;
		}
		this.logicalWidth = w;
		this.logicalHeight = h;
		if (w !== this.width || h !== this.height) this.resize(w, h);
		else {
			this.displayScale.x = 1 / (this.zoom || 1);
			this.displayScale.y = 1 / (this.zoom || 1);
		}
		return {
			width: w,
			height: h
		};
	}
	refresh() {
		if (this.mode === Scale.FIT) {
			this.fitToContainer();
			return this;
		}
		if (this.mode === Scale.RESIZE) {
			this.fitToResizeContainer();
			return this;
		}
		this.displayScale.x = 1 / (this.zoom || 1);
		this.displayScale.y = 1 / (this.zoom || 1);
		return this;
	}
};
var Scene = class {
	_displayList = new DisplayList();
	children = this._displayList;
	events = new EventEmitter();
	/** Deterministic EngineClock-driven tween & spring manager (auto-stepped in `Game.step()`). */
	tweens = new TweenManager();
	/** Deterministic EngineClock-driven generator coroutine scheduler (`scene.script(function* (co) { ... })`). */
	scripts = new ScriptScheduler(this.tweens);
	_drawStreams = /* @__PURE__ */ new Map();
	_animatedSprites = /* @__PURE__ */ new Set();
	_equippedSprites = /* @__PURE__ */ new Set();
	/** @internal */
	_tooltipLayer = null;
	_pendingTooltipOptions = null;
	/** @internal */
	_cursorLayer = null;
	_pendingCursorOptions = null;
	/** @internal */
	_interactionLayer = null;
	_pendingInteractionOptions = null;
	_nodesCreated = 0;
	_nodesDestroyed = 0;
	_disposersRan = 0;
	_disposerErrors = 0;
	sys;
	game;
	clock;
	renderer;
	textures;
	anims;
	scale;
	input;
	load;
	cache;
	cameras;
	add;
	make;
	doc;
	constructor(config) {
		const key = typeof config === "string" ? config : config?.key ?? "default";
		this.sys = {
			settings: {
				key,
				status: Scenes.PENDING
			},
			displayList: this._displayList,
			events: this.events,
			renderer: void 0,
			isDestroyed: false,
			isActive: () => this.sys.settings.status === Scenes.RUNNING,
			isSleeping: () => this.sys.settings.status === Scenes.SLEEPING
		};
	}
	/** Internal wire-up performed by `SceneManager`. */
	_attach(game, key) {
		this.sys.settings.key = key;
		this.sys.renderer = game.renderer;
		this.game = game;
		this.clock = game.clock;
		this.renderer = game.renderer;
		this.textures = game.textures;
		this.anims = game.anims;
		this.scale = game.scale;
		this.input = game.input;
		this.load = new LoaderPlugin(game.textures);
		this.cache = game.cache;
		this.doc = game.doc;
		const cam = new Camera(game.scale.width, game.scale.height, game.transparent, game.backgroundColor);
		this.cameras = { main: cam };
		this.add = new GameObjectFactory(this, true);
		this.make = new GameObjectFactory(this, false);
		game.scale.on("resize", (size) => {
			cam.setSize(size.width, size.height);
		});
		if (this._pendingTooltipOptions) {
			const opts = this._pendingTooltipOptions;
			this._pendingTooltipOptions = null;
			mountTooltipLayer(this, opts);
		}
		if (this._pendingCursorOptions) {
			const opts = this._pendingCursorOptions;
			this._pendingCursorOptions = null;
			mountCursorLayer(this, opts);
		}
		if (this._pendingInteractionOptions) {
			const opts = this._pendingInteractionOptions;
			this._pendingInteractionOptions = null;
			mountInteractionLayer(this, opts);
		}
	}
	/** Lazily mounted viewport-singleton `TooltipLayer` for this scene. */
	get tooltips() {
		return mountTooltipLayer(this, this._pendingTooltipOptions ?? void 0);
	}
	/** Configure (and mount when attached) the scene's singleton `TooltipLayer`. */
	enableTooltips(options = {}) {
		if (!this.add) {
			this._pendingTooltipOptions = {
				...this._pendingTooltipOptions,
				...options
			};
			return null;
		}
		return mountTooltipLayer(this, options);
	}
	/** Lazily mounted unified custom game cursor & gamepad virtual pointer `CursorLayer` for this scene. */
	get cursor() {
		return mountCursorLayer(this, this._pendingCursorOptions ?? void 0);
	}
	/** Configure (and mount when attached) the scene's singleton `CursorLayer`. */
	enableCursor(options = {}) {
		if (!this.add) {
			this._pendingCursorOptions = {
				...this._pendingCursorOptions,
				...options
			};
			return null;
		}
		return mountCursorLayer(this, options);
	}
	/** Lazily mounted viewport-singleton `InteractionLayer` (`hover / pressed / disabled` button states) for this scene. */
	get interactions() {
		return mountInteractionLayer(this, this._pendingInteractionOptions ?? void 0);
	}
	/** Configure (and mount when attached) the scene's singleton `InteractionLayer`. */
	enableInteractions(options = {}) {
		if (!this.add) {
			this._pendingInteractionOptions = {
				...this._pendingInteractionOptions,
				...options
			};
			return null;
		}
		return mountInteractionLayer(this, options);
	}
	/** @internal Auto-called when any child `DisplayObject.setButton(...)` assigns interactive button states. */
	_ensureInteractions() {
		if (this.sys.isDestroyed) return null;
		if (!this.add) {
			if (!this._pendingInteractionOptions) this._pendingInteractionOptions = {};
			return null;
		}
		return this._interactionLayer ?? mountInteractionLayer(this, this._pendingInteractionOptions ?? void 0);
	}
	/** @internal Auto-called when any child `DisplayObject.setTooltip(...)` assigns non-null tooltip content. */
	_ensureTooltips() {
		if (this.sys.isDestroyed) return null;
		if (!this.add) {
			if (!this._pendingTooltipOptions) this._pendingTooltipOptions = {};
			return null;
		}
		return this._tooltipLayer ?? mountTooltipLayer(this, this._pendingTooltipOptions ?? void 0);
	}
	_trackNodeCreated() {
		this._nodesCreated++;
	}
	_trackNodeDestroyed() {
		this._nodesDestroyed++;
	}
	_trackDisposerRan() {
		this._disposersRan++;
	}
	_trackDisposerError(err) {
		this._disposerErrors++;
		console.error("Stage2D node disposer error", err);
	}
	/** Lightweight retained-node lifecycle counters for leak detection and `sceneDigest()`. */
	lifecycleStats() {
		return {
			created: this._nodesCreated,
			destroyed: this._nodesDestroyed,
			active: Math.max(0, this._nodesCreated - this._nodesDestroyed),
			disposersRan: this._disposersRan,
			disposerErrors: this._disposerErrors
		};
	}
	/** Lightweight active/completed/cancelled tween & spring counters for `sceneDigest()` and `perf()`. */
	tweenStats() {
		return this.tweens.stats();
	}
	/** Launch a deterministic EngineClock-driven generator coroutine (`function* (co) { yield* co.wait(0.35); ... }`). */
	script(fn, options) {
		return this.scripts.run(fn, options);
	}
	/** Lightweight active/completed/cancelled coroutine counters. */
	scriptStats() {
		return this.scripts.stats();
	}
	/**
	* Acquire (or lazily create) a memoized immediate-mode `DrawStreamObject` keyed by `(textureKey, opts?.streamId ?? 'default')`.
	* Safe to call directly inside `update()` or `preRender()` every frame with zero node allocation!
	*/
	drawStream(key, options) {
		const mapKey = `${key}::${options?.streamId ?? "default"}`;
		let stream = this._drawStreams.get(mapKey);
		if (!stream || !stream.active) {
			stream = this.add.drawStream(key, options);
			this._drawStreams.set(mapKey, stream);
		}
		return stream;
	}
	_registerAnimatedSprite(sprite) {
		this._animatedSprites.add(sprite);
	}
	_unregisterAnimatedSprite(sprite) {
		this._animatedSprites.delete(sprite);
	}
	_stepAnimations(deltaMs) {
		if (this._animatedSprites.size === 0 || deltaMs <= 0) return;
		for (const s of this._animatedSprites) if (s.active) s._stepAnim(deltaMs);
		else this._animatedSprites.delete(s);
	}
	_registerEquippedSprite(sprite) {
		this._equippedSprites.add(sprite);
	}
	_unregisterEquippedSprite(sprite) {
		this._equippedSprites.delete(sprite);
	}
	_syncEquipmentBindings() {
		if (this._equippedSprites.size === 0) return;
		for (const s of this._equippedSprites) if (s.active) s._syncEquipment();
		else this._equippedSprites.delete(s);
	}
	_invalidateTextGl() {
		const walk = (list) => {
			for (let i = 0; i < list.length; i++) {
				const o = list[i];
				if (o.type === "Text") o.invalidateGl();
				else if (o.type === "Container") walk(o.list);
			}
		};
		walk(this._displayList.list);
	}
	_destroy() {
		if (this.sys.isDestroyed) return;
		this.sys.isDestroyed = true;
		this.sys.settings.status = Scenes.DESTROYED;
		this.events.emit("shutdown", this);
		this.events.emit("destroy", this);
		this.events.removeAllListeners();
		this.load?.cancel();
		this.load?.removeAllListeners();
		if (this._tooltipLayer) {
			const tl = this._tooltipLayer;
			this._tooltipLayer = null;
			try {
				tl.destroy();
			} catch {}
		}
		if (this._cursorLayer) {
			const cl = this._cursorLayer;
			this._cursorLayer = null;
			try {
				cl.destroy();
			} catch {}
		}
		if (this._interactionLayer) {
			const il = this._interactionLayer;
			this._interactionLayer = null;
			try {
				il.destroy();
			} catch {}
		}
		const snap = this._displayList.list.slice();
		this._displayList.clear();
		for (let i = 0; i < snap.length; i++) try {
			snap[i].destroy(true);
		} catch {}
		this._animatedSprites.clear();
		this._equippedSprites.clear();
		this._drawStreams.clear();
		this.scripts.clear();
		this.tweens.clear();
	}
};
var SceneManager = class {
	scenes = [];
	byKey = /* @__PURE__ */ new Map();
	game;
	constructor(game) {
		this.game = game;
	}
	add(key, sceneInput, autoStart = false, data) {
		const inst = typeof sceneInput === "function" ? new sceneInput(key) : sceneInput;
		const finalKey = key || inst.sys.settings.key || `scene-${this.scenes.length}`;
		inst._attach(this.game, finalKey);
		this.scenes.push(inst);
		this.byKey.set(finalKey, inst);
		if (autoStart) this.start(finalKey, data);
		return inst;
	}
	getScene(key) {
		return this.byKey.get(key) ?? null;
	}
	start(key, data) {
		const sc = this.byKey.get(key);
		if (!sc || sc.sys.isDestroyed) return;
		sc.sys.settings.status = Scenes.INIT;
		try {
			sc.init?.(data);
		} catch (e) {
			console.error("Stage2D scene.init error", e);
			throw e;
		}
		sc.sys.settings.status = Scenes.LOADING;
		try {
			sc.preload?.();
		} catch (e) {
			console.error("Stage2D scene.preload error", e);
			throw e;
		}
		const finishCreate = () => {
			if (sc.sys.isDestroyed || this.game.pendingDestroy) return;
			sc.sys.settings.status = Scenes.CREATING;
			try {
				sc.create?.(data);
				if (!sc.sys.isDestroyed) {
					sc.sys.settings.status = Scenes.RUNNING;
					sc.events.emit("create", sc);
				}
			} catch (e) {
				console.error("Stage2D scene.create error", e);
			}
		};
		if (sc.load.hasQueued) {
			sc.load.once("complete", finishCreate);
			sc.load.start();
		} else {
			sc.load.emit("progress", 1);
			finishCreate();
		}
	}
	getPrimaryCamera() {
		for (let i = this.scenes.length - 1; i >= 0; i--) {
			const sc = this.scenes[i];
			if (!sc.sys.isDestroyed && sc.cameras?.main) return sc.cameras.main;
		}
		return null;
	}
	destroy() {
		const snap = this.scenes.slice();
		this.scenes.length = 0;
		this.byKey.clear();
		for (let i = 0; i < snap.length; i++) snap[i]._destroy();
	}
};
var GameLoop = class {
	started = false;
	running = false;
	frame = 0;
	now = 0;
	delta = 16.666;
	actualFps = 60;
	game;
	win;
	rafId = 0;
	lastTime = 0;
	constructor(game, win) {
		this.game = game;
		this.win = win;
	}
	start() {
		if (this.started) return;
		this.started = true;
		this.running = true;
		this.lastTime = performance.now();
		this.schedule();
	}
	schedule() {
		if (!this.running) return;
		this.rafId = this.win.requestAnimationFrame((t) => {
			this.rafId = 0;
			if (!this.running) return;
			this.step(t);
			if (this.running) this.schedule();
		});
	}
	step(time) {
		const dt = this.lastTime > 0 ? Math.max(0, Math.min(100, time - this.lastTime)) : 16.666;
		this.lastTime = time;
		this.frame++;
		this.now = time;
		this.delta = dt;
		if (dt > 0) this.actualFps = this.actualFps * .9 + 1e3 / dt * .1;
		this.game.step(time, dt);
	}
	sleep() {
		this.running = false;
		if (this.rafId) {
			this.win.cancelAnimationFrame(this.rafId);
			this.rafId = 0;
		}
	}
	wake() {
		if (!this.started || this.running) return;
		this.running = true;
		this.lastTime = performance.now();
		this.schedule();
	}
	destroy() {
		this.sleep();
		this.started = false;
	}
};
function resolveParentElement(docHint, parent) {
	if (!parent) return null;
	if (typeof parent !== "string") return parent;
	if (!docHint) return null;
	const trimmed = parent.trim();
	if (!trimmed) return null;
	if (typeof docHint.getElementById === "function") {
		const direct = docHint.getElementById(trimmed);
		if (direct) return direct;
		if (trimmed.startsWith("#") && !/[\s>+~.\[:]/.test(trimmed.slice(1))) {
			const byStrippedId = docHint.getElementById(trimmed.slice(1));
			if (byStrippedId) return byStrippedId;
		}
	}
	if (typeof docHint.querySelector === "function") try {
		return docHint.querySelector(trimmed) ?? null;
	} catch {
		return null;
	}
	return null;
}
var Game = class {
	/**
	* Asynchronously boot a `Game`, automatically creating/mounting `<canvas>` and negotiating
	* `WebGPU → WebGL2 → Canvas2D` without manual `requestWebGpuDevice` or `gpuDevice` boilerplate.
	*/
	static create(config = {}) {
		return createGame(config);
	}
	config;
	doc;
	win;
	canvas;
	renderer;
	textures;
	anims;
	scale;
	input;
	cache;
	events = new EventEmitter();
	clock = new EngineClock();
	kernel;
	scene;
	loop;
	transparent;
	backgroundColor;
	isPaused = false;
	pendingDestroy = false;
	destroyed = false;
	/** @internal */
	_ownedCanvas = false;
	inStep = false;
	onWindowResize = null;
	resizeObserver = null;
	constructor(config = {}) {
		this.config = config;
		const fallbackDoc = typeof document !== "undefined" ? document : void 0;
		const fallbackWin = typeof window !== "undefined" ? window : void 0;
		const parentEl = resolveParentElement(config.canvas?.ownerDocument ?? fallbackDoc, config.parent);
		this.doc = config.canvas?.ownerDocument ?? parentEl?.ownerDocument ?? fallbackDoc;
		this.win = this.doc?.defaultView ?? fallbackWin;
		const width = Math.max(1, Math.round(config.width ?? this.win.innerWidth ?? 800));
		const height = Math.max(1, Math.round(config.height ?? this.win.innerHeight ?? 600));
		const zoom = config.zoom && config.zoom > 0 ? config.zoom : 1;
		if (config.canvas) {
			this.canvas = config.canvas;
			this._ownedCanvas = false;
		} else {
			this.canvas = this.doc.createElement("canvas");
			this._ownedCanvas = true;
		}
		if (config.canvasStyle) this.canvas.style.cssText = config.canvasStyle;
		if (parentEl && !this.canvas.parentNode) parentEl.appendChild(this.canvas);
		this.doc = this.canvas.ownerDocument ?? this.doc;
		this.win = this.doc.defaultView ?? this.win;
		this.canvas.width = width;
		this.canvas.height = height;
		if (zoom !== 1) {
			this.canvas.style.width = `${Math.round(width * zoom)}px`;
			this.canvas.style.height = `${Math.round(height * zoom)}px`;
		}
		this.transparent = Boolean(config.transparent);
		this.backgroundColor = config.backgroundColor;
		const resolvedGpuDevice = config.gpu?.device ?? config.gpuDevice ?? null;
		const resolvedGpuContext = config.gpu?.context ?? config.gpuContext ?? null;
		const resolvedGpuFormat = config.gpu?.format ?? config.gpuFormat;
		const wantType = config.type ?? (resolvedGpuDevice ? 3 : 0);
		if (wantType === 1) this.renderer = new Renderer2D(this.canvas, width, height, config.context);
		else if ((wantType === 3 || wantType === 0) && resolvedGpuDevice) {
			const createWebGpu = getWebGpuRendererFactory();
			if (!createWebGpu) throw new Error("Game: import \"@holtjs/stage/webgpu\" (or boot via `await createGame(...)`) before passing a raw `gpuDevice` to synchronous `new Game()`.");
			this.renderer = createWebGpu(this.canvas, width, height, {
				device: resolvedGpuDevice,
				context: resolvedGpuContext,
				format: resolvedGpuFormat,
				transparent: this.transparent
			});
		} else try {
			this.renderer = new RendererGl(this.canvas, width, height, {
				transparent: this.transparent,
				antialias: config.antialias ?? !config.pixelArt,
				preserveDrawingBuffer: config.preserveDrawingBuffer ?? false,
				powerPreference: config.powerPreference,
				context: config.context
			});
		} catch (err) {
			if (wantType === 2) throw err;
			this.renderer = new Renderer2D(this.canvas, width, height);
		}
		const glHost = this.renderer.type === 2 ? this.renderer : null;
		this.textures = new TextureManager(Boolean(config.pixelArt), glHost, this.doc);
		this.anims = new AnimationManager(this.textures);
		if (glHost) glHost.onContextLost = () => {
			this.textures.invalidateAllGl();
			for (let i = 0; i < this.scene.scenes.length; i++) this.scene.scenes[i]._invalidateTextGl();
		};
		const scaleMode = config.scale?.mode ?? Scale.NONE;
		this.scale = new ScaleManager(this.canvas, this.renderer, width, height, zoom, scaleMode);
		if (scaleMode === Scale.FIT || scaleMode === Scale.RESIZE) {
			this.scale.refresh();
			this.onWindowResize = () => {
				if (!this.destroyed) this.scale.refresh();
			};
			if (this.win && typeof this.win.addEventListener === "function") {
				this.win.addEventListener("resize", this.onWindowResize);
				this.win.addEventListener("orientationchange", this.onWindowResize);
			}
			const observeEl = this.canvas?.parentElement;
			if (observeEl && typeof ResizeObserver === "function") {
				const ro = new ResizeObserver(() => {
					if (!this.destroyed) this.scale.refresh();
				});
				ro.observe(observeEl);
				this.resizeObserver = ro;
			}
		}
		this.cache = { json: new JsonCache() };
		this.scene = new SceneManager(this);
		this.input = new InputPlugin(this.canvas, this.win, () => this.scene.getPrimaryCamera(), config.input, () => this.clock.frameSeq, () => this.inStep ? this.clock.frameSeq : this.clock.frameSeq + 1);
		this.kernel = new StageKernel(this);
		if (config.plugins) for (let i = 0; i < config.plugins.length; i++) this.kernel.use(config.plugins[i]);
		this.loop = new GameLoop(this, this.win);
		config.callbacks?.preBoot?.(this);
		const initialScenes = config.scene ? Array.isArray(config.scene) ? config.scene : [config.scene] : [];
		config.callbacks?.postBoot?.(this);
		const autoStart = config.autoStart !== false;
		if (initialScenes.length) {
			if (autoStart) queueMicrotask(() => {
				if (this.pendingDestroy || this.destroyed) return;
				for (let i = 0; i < initialScenes.length; i++) this.scene.add("", initialScenes[i], i === 0);
			});
			else for (let i = 0; i < initialScenes.length; i++) this.scene.add("", initialScenes[i], i === 0);
		}
		if (autoStart) this.loop.start();
	}
	/** Advance simulation, tweens, kernel plugins, and camera follow by one deterministic tick WITHOUT rendering pixels. */
	stepSimOnly(time, delta) {
		if (this.pendingDestroy || this.destroyed || this.isPaused) return false;
		const prevInStep = this.inStep;
		this.inStep = true;
		try {
			this.clock.advance(time, delta);
			this.kernel._prestep(time, delta);
			this.events.emit("prestep", time, delta);
			const scenes = this.scene.scenes;
			for (let i = 0; i < scenes.length; i++) {
				const sc = scenes[i];
				if (sc.sys.settings.status === Scenes.RUNNING) {
					sc.events.emit("preupdate", time, delta);
					if (sc.tweens.hasActive) sc.tweens.step(this.clock.lastDeltaMs);
					if (sc.scripts.hasActive) sc.scripts.step(this.clock.lastDeltaMs);
					sc._stepAnimations(this.clock.lastDeltaMs);
					sc.update?.(time, delta);
					this.kernel._updateScene(sc, time, delta);
					sc.cameras.main.stepFollow(this.clock.lastDeltaMs);
					sc._syncEquipmentBindings();
					sc._interactionLayer?.step(this.clock.lastDeltaMs);
					sc._tooltipLayer?.step(this.clock.lastDeltaMs);
					sc._cursorLayer?.step(this.clock.lastDeltaMs);
					sc.events.emit("update", time, delta);
					sc.events.emit("postupdate", time, delta);
				}
			}
			return true;
		} finally {
			this.inStep = prevInStep;
		}
	}
	step(time, delta) {
		const prevInStep = this.inStep;
		this.inStep = true;
		try {
			if (!this.stepSimOnly(time, delta)) return;
			const scenes = this.scene.scenes;
			const lastDt = this.clock.lastDeltaMs;
			this.events.emit("prerender", this.renderer);
			for (let i = 0; i < scenes.length; i++) {
				const sc = scenes[i];
				if (sc.sys.settings.status === Scenes.RUNNING) {
					sc.preRender?.(time, lastDt);
					sc._syncEquipmentBindings();
					this.kernel._prerenderScene(sc, this.renderer, time, lastDt);
					sc.events.emit("prerender", this.renderer, time, lastDt);
					this.renderer.render(sc._displayList, sc.cameras.main);
				}
			}
			this.kernel._postrender(this.renderer);
			this.events.emit("postrender", this.renderer);
		} finally {
			this.inStep = prevInStep;
		}
	}
	destroy(removeCanvas = false) {
		if (this.destroyed) return;
		this.pendingDestroy = true;
		this.destroyed = true;
		this.loop.destroy();
		if (this.resizeObserver) {
			this.resizeObserver.disconnect();
			this.resizeObserver = null;
		}
		if (this.onWindowResize && this.win && typeof this.win.removeEventListener === "function") {
			this.win.removeEventListener("resize", this.onWindowResize);
			this.win.removeEventListener("orientationchange", this.onWindowResize);
			this.onWindowResize = null;
		}
		this.events.emit("destroy", this);
		this.kernel.dispose();
		this.scene.destroy();
		this.input.destroy();
		this.anims.clear();
		this.textures.destroy();
		this.cache.json.clear();
		this.renderer.destroy();
		this.scale.removeAllListeners();
		this.events.removeAllListeners();
		if (removeCanvas && this._ownedCanvas) this.canvas.remove();
		else if (removeCanvas) this.canvas.remove();
	}
};
/**
* Turnkey asynchronous `Game` bootstrapper that automatically creates/mounts `<canvas>` (into `parent: '#app'`
* or `HTMLElement`) and negotiates `WebGPU → WebGL2 → Canvas2D` without manual `gpuDevice` / `gpuContext` / `gpuFormat` wiring.
*/
async function createGame(config = {}) {
	const wantType = config.type ?? 0;
	const alreadyHasGpu = Boolean(config.gpu?.device || config.gpuDevice);
	if (wantType === 1 || wantType === 2 || alreadyHasGpu) return new Game(config);
	const fallbackDoc = typeof document !== "undefined" ? document : void 0;
	const fallbackWin = typeof window !== "undefined" ? window : void 0;
	const parentEl = resolveParentElement(config.canvas?.ownerDocument ?? fallbackDoc, config.parent);
	const doc = config.canvas?.ownerDocument ?? parentEl?.ownerDocument ?? fallbackDoc;
	if (!config.canvas && !doc) return new Game(config);
	const ownedCanvas = !config.canvas;
	const canvas = config.canvas ?? doc.createElement("canvas");
	const win = doc?.defaultView ?? fallbackWin;
	const width = Math.max(1, Math.round(config.width ?? win?.innerWidth ?? 800));
	const height = Math.max(1, Math.round(config.height ?? win?.innerHeight ?? 600));
	canvas.width = width;
	canvas.height = height;
	if (config.canvasStyle) canvas.style.cssText = config.canvasStyle;
	if (parentEl && !canvas.parentNode) parentEl.appendChild(canvas);
	const canProbeWebGpu = wantType === 3 || typeof navigator !== "undefined" && Boolean(navigator.gpu);
	let gpu = null;
	if (canProbeWebGpu) {
		const { requestWebGpuDevice } = await import("./renderer-webgpu.js");
		gpu = await requestWebGpuDevice(canvas, {
			powerPreference: config.powerPreference === "low-power" || config.powerPreference === "high-performance" ? config.powerPreference : "high-performance",
			transparent: Boolean(config.transparent),
			...config.gpuOptions
		});
	}
	if (!gpu && wantType === 3) {
		if (ownedCanvas && canvas.parentNode) canvas.parentNode.removeChild(canvas);
		throw new Error("createGame: WebGPU is unavailable in this environment (omit `type` or pass `type: AUTO` to fall back automatically to WebGL2 / Canvas2D).");
	}
	const game = new Game({
		...config,
		canvas,
		gpu,
		type: gpu ? 3 : wantType
	});
	game._ownedCanvas = ownedCanvas;
	return game;
}
export { TextureSource as S, SdfPanelBatcher as _, JsonCache as a, Texture as b, Scene as c, InputPlugin as d, KeyboardPlugin as f, MsdfIconBatcher as g, PixelAaBatcher as h, GameObjectFactory as i, SceneManager as l, RendererGl as m, Game as n, LoaderPlugin as o, Pointer as p, GameLoop as r, ScaleManager as s, EngineClock as t, createGame as u, CanvasTexture as v, TextureManager as x, Frame as y };
