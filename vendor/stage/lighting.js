import { m as createMatrix2D, o as FilterMode, r as BlendModes } from "./types-CXsCvp1p.js";
import { l as InstancedBatchObject } from "./display-CGMOB_Cl.js";
// src/lighting.ts
function lerpChannel(a, b, t) {
	return Math.round(a + (b - a) * t) & 255;
}
function lerpRgb(rgbA, rgbB, t) {
	const u = Math.max(0, Math.min(1, t));
	const r = lerpChannel(rgbA >> 16 & 255, rgbB >> 16 & 255, u);
	const g = lerpChannel(rgbA >> 8 & 255, rgbB >> 8 & 255, u);
	const b = lerpChannel(rgbA & 255, rgbB & 255, u);
	return r << 16 | g << 8 | b;
}
/** Deterministic *Don't Starve* / *Graveyard Keeper* Day -> Dusk -> Night clock controller. */
var DayNightCycle = class {
	dayLengthMs;
	dayRatio;
	duskRatio;
	time01;
	dayCount = 1;
	constructor(cfg = {}) {
		this.dayLengthMs = Math.max(1e3, cfg.dayLengthMs ?? 48e4);
		this.dayRatio = Math.max(.1, Math.min(.85, cfg.dayRatio ?? .5));
		this.duskRatio = Math.max(.05, Math.min(.85 - this.dayRatio, cfg.duskRatio ?? .25));
		this.time01 = ((cfg.initialTime01 ?? .15) % 1 + 1) % 1;
	}
	step(deltaMs) {
		if (deltaMs > 0) {
			const next = this.time01 + deltaMs / this.dayLengthMs;
			if (next >= 1) {
				this.dayCount += Math.floor(next);
				this.time01 = next % 1;
			} else this.time01 = next;
		}
		return this.sample();
	}
	setTime01(t) {
		this.time01 = (t % 1 + 1) % 1;
		return this.sample();
	}
	sample(out) {
		const t = this.time01;
		const duskStart = this.dayRatio;
		const nightStart = this.dayRatio + this.duskRatio;
		let phase;
		let ambientRgb;
		let darkness;
		let sunElevationRad;
		const DAY_COLOR = 0xfff8eb;
		const DUSK_COLOR = 0xc97a5b;
		const NIGHT_COLOR = 1449267;
		if (t < duskStart) {
			phase = "day";
			const u = t / duskStart;
			if (u < .15) {
				const w = u / .15;
				ambientRgb = lerpRgb(DUSK_COLOR, DAY_COLOR, w);
				darkness = .35 * (1 - w);
			} else if (u > .85) {
				const w = (u - .85) / .15;
				ambientRgb = lerpRgb(DAY_COLOR, 0xf6c28b, w);
				darkness = .12 * w;
			} else {
				ambientRgb = DAY_COLOR;
				darkness = 0;
			}
			sunElevationRad = .35 + Math.sin(u * Math.PI) * .95;
		} else if (t < nightStart) {
			phase = "dusk";
			const u = (t - duskStart) / Math.max(1e-4, this.duskRatio);
			ambientRgb = u < .5 ? lerpRgb(0xf6c28b, DUSK_COLOR, u * 2) : lerpRgb(DUSK_COLOR, NIGHT_COLOR, (u - .5) * 2);
			darkness = .12 + u * .74;
			sunElevationRad = .35 * (1 - u) + .18 * u;
		} else {
			phase = "night";
			const nightSpan = Math.max(1e-4, 1 - nightStart);
			const u = (t - nightStart) / nightSpan;
			if (u > .85) {
				const w = (u - .85) / .15;
				ambientRgb = lerpRgb(NIGHT_COLOR, DUSK_COLOR, w);
				darkness = .88 - w * .53;
			} else {
				ambientRgb = NIGHT_COLOR;
				darkness = .88;
			}
			sunElevationRad = .32 + Math.sin(u * Math.PI) * .45;
		}
		const sunAzimuthRad = -Math.PI * .75 + t * Math.PI * 2;
		const target = out ?? {
			time01: 0,
			dayCount: 1,
			phase: "day",
			ambientRgb: DAY_COLOR,
			darkness: 0,
			sunAzimuthRad: 0,
			sunElevationRad: 1
		};
		target.time01 = t;
		target.dayCount = this.dayCount;
		target.phase = phase;
		target.ambientRgb = ambientRgb;
		target.darkness = darkness;
		target.sunAzimuthRad = sunAzimuthRad;
		target.sunElevationRad = sunElevationRad;
		return target;
	}
};
/**
* Compute a tangent-space RGBA normal map (`R = nx*0.5+0.5`, `G = ny*0.5+0.5`, `B = nz*0.5+0.5`, `A = sourceAlpha`)
* from raw `Uint8ClampedArray` RGBA pixels using a 3x3 Sobel height gradient.
* Pure zero-DOM function usable in Node, Workers, and browsers!
*/
function computeNormalMapPixels(rgba, width, height, opts = {}) {
	const strength = opts.strength ?? 2.4;
	const lumW = opts.luminanceWeight ?? .35;
	const n = width * height;
	const hField = new Float32Array(n);
	for (let i = 0; i < n; i++) {
		const o = i * 4;
		const a = rgba[o + 3] / 255;
		const lum = (rgba[o] * .299 + rgba[o + 1] * .587 + rgba[o + 2] * .114) / 255;
		hField[i] = a * (1 - lumW + lum * lumW);
	}
	const smoothed = new Float32Array(n);
	for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
		let sum = 0;
		let cnt = 0;
		for (let dy = -2; dy <= 2; dy++) {
			const ny = Math.max(0, Math.min(height - 1, y + dy));
			for (let dx = -2; dx <= 2; dx++) {
				const nx = Math.max(0, Math.min(width - 1, x + dx));
				sum += hField[ny * width + nx];
				cnt++;
			}
		}
		smoothed[y * width + x] = hField[y * width + x] * .45 + sum / cnt * .55;
	}
	const out = new Uint8ClampedArray(n * 4);
	const sampleH = (x, y) => {
		const cx = Math.max(0, Math.min(width - 1, x));
		const cy = Math.max(0, Math.min(height - 1, y));
		return smoothed[cy * width + cx];
	};
	for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
		const idx = y * width + x;
		const srcAlpha = rgba[idx * 4 + 3];
		if (srcAlpha === 0) {
			out[idx * 4] = 128;
			out[idx * 4 + 1] = 128;
			out[idx * 4 + 2] = 255;
			out[idx * 4 + 3] = 0;
			continue;
		}
		const tl = sampleH(x - 1, y - 1);
		const tc = sampleH(x, y - 1);
		const tr = sampleH(x + 1, y - 1);
		const ml = sampleH(x - 1, y);
		const mr = sampleH(x + 1, y);
		const bl = sampleH(x - 1, y + 1);
		const bc = sampleH(x, y + 1);
		const br = sampleH(x + 1, y + 1);
		const dHx = tr + 2 * mr + br - (tl + 2 * ml + bl);
		const dHy = bl + 2 * bc + br - (tl + 2 * tc + tr);
		let nx = -dHx * strength;
		let ny = -dHy * strength;
		let nz = 1;
		const invLen = 1 / Math.hypot(nx, ny, nz);
		nx *= invLen;
		ny *= invLen;
		nz *= invLen;
		out[idx * 4] = Math.round((nx * .5 + .5) * 255);
		out[idx * 4 + 1] = Math.round((ny * .5 + .5) * 255);
		out[idx * 4 + 2] = Math.round((nz * .5 + .5) * 255);
		out[idx * 4 + 3] = srcAlpha;
	}
	return out;
}
/** Bake a tangent-space normal map `HTMLCanvasElement` directly from any 2D sprite/cutout atlas canvas! */
function bakeNormalMapCanvas(sourceCanvas, createCanvasFn, opts = {}) {
	const w = sourceCanvas.width;
	const h = sourceCanvas.height;
	const srcCtx = sourceCanvas.getContext("2d");
	if (!srcCtx) throw new Error("bakeNormalMapCanvas: source 2D context unavailable");
	const normalBytes = computeNormalMapPixels(srcCtx.getImageData(0, 0, w, h).data, w, h, opts);
	const dst = (createCanvasFn ?? ((cw, ch) => {
		const c = document.createElement("canvas");
		c.width = cw;
		c.height = ch;
		return c;
	}))(w, h);
	const dstCtx = dst.getContext("2d");
	if (!dstCtx) throw new Error("bakeNormalMapCanvas: destination 2D context unavailable");
	const dstImg = dstCtx.createImageData(w, h);
	dstImg.data.set(normalBytes);
	dstCtx.putImageData(dstImg, 0, 0);
	return dst;
}
/**
* Evaluate exact 2D normal-mapped Lambertian + specular lighting at pixel `(px, py)` for unit-testing & CPU reference parity.
*/
function evaluateNormalLitPixel(baseRgb, normalX, normalY, normalZ, px, py, ambientRgb, lights) {
	const br = (baseRgb >> 16 & 255) / 255;
	const bg = (baseRgb >> 8 & 255) / 255;
	const bb = (baseRgb & 255) / 255;
	let accR = (ambientRgb >> 16 & 255) / 255;
	let accG = (ambientRgb >> 8 & 255) / 255;
	let accB = (ambientRgb & 255) / 255;
	const nLen = Math.hypot(normalX, normalY, normalZ) || 1;
	const nx = normalX / nLen;
	const ny = normalY / nLen;
	const nz = normalZ / nLen;
	for (let i = 0; i < lights.length; i++) {
		const l = lights[i];
		if (l.enabled === false || l.intensity <= 0 || l.radius <= 0) continue;
		const dx = l.x - px;
		const dy = l.y - py;
		const dist2D = Math.hypot(dx, dy);
		if (dist2D >= l.radius) continue;
		const dz = l.z;
		const inv3D = 1 / (Math.hypot(dx, dy, dz) || 1);
		const lx = dx * inv3D;
		const ly = dy * inv3D;
		const lz = dz * inv3D;
		const ndotl = Math.max(0, nx * lx + ny * ly + nz * lz);
		const u = 1 - dist2D / l.radius;
		const atten = u * u * l.intensity;
		const hx = lx;
		const hy = ly;
		const hz = lz + 1;
		const invH = 1 / (Math.hypot(hx, hy, hz) || 1);
		const spec = Math.pow(Math.max(0, nx * hx * invH + ny * hy * invH + nz * hz * invH), 16) * .25;
		const lr = (l.color >> 16 & 255) / 255;
		const lg = (l.color >> 8 & 255) / 255;
		const lb = (l.color & 255) / 255;
		const factor = (ndotl + spec) * atten;
		accR += lr * factor;
		accG += lg * factor;
		accB += lb * factor;
	}
	const r = Math.min(255, Math.round(br * accR * 255));
	const g = Math.min(255, Math.round(bg * accG * 255));
	const b = Math.min(255, Math.round(bb * accB * 255));
	return r << 16 | g << 8 | b;
}
const RADIAL_GLOW_KEY = "__stage_radial_glow";
const RADIAL_GLOW_SIZE = 128;
function ensureRadialGlowTexture(textures) {
	if (textures.exists(RADIAL_GLOW_KEY)) return true;
	try {
		const raw = /* @__PURE__ */ new Uint8Array(65536);
		const half = 63.5;
		const invR = 1 / half;
		for (let y = 0; y < RADIAL_GLOW_SIZE; y++) for (let x = 0; x < RADIAL_GLOW_SIZE; x++) {
			const r = Math.hypot(x - half, y - half) * invR;
			const idx = (y * RADIAL_GLOW_SIZE + x) * 4;
			raw[idx] = 255;
			raw[idx + 1] = 255;
			raw[idx + 2] = 255;
			if (r >= 1) raw[idx + 3] = 0;
			else {
				const u = 1 - r;
				const falloff = u * u * (.78 + .22 * u * u);
				raw[idx + 3] = Math.round(falloff * 255);
			}
		}
		const ct = textures.createCanvas(RADIAL_GLOW_KEY, RADIAL_GLOW_SIZE, RADIAL_GLOW_SIZE);
		const ctx = ct?.canvas.getContext?.("2d");
		if (ct && ctx && typeof ctx.createImageData === "function" && typeof ctx.putImageData === "function") {
			const img = ctx.createImageData(RADIAL_GLOW_SIZE, RADIAL_GLOW_SIZE);
			img.data.set(raw);
			ctx.putImageData(img, 0, 0);
			ct.refresh();
			ct.source[0]?.setFilter(FilterMode.LINEAR);
			return true;
		}
		if (ct) textures.remove(RADIAL_GLOW_KEY);
		const dataTex = textures.addImage(RADIAL_GLOW_KEY, {
			width: RADIAL_GLOW_SIZE,
			height: RADIAL_GLOW_SIZE,
			data: raw
		}, { filterMode: FilterMode.LINEAR });
		return Boolean(dataTex);
	} catch {
		if (textures.exists(RADIAL_GLOW_KEY)) textures.remove(RADIAL_GLOW_KEY);
		return false;
	}
}
function decomposeMatrix2D(m, out) {
	out.x = m.tx;
	out.y = m.ty;
	const sx = Math.hypot(m.a, m.b);
	const sy = Math.hypot(m.c, m.d);
	out.scaleX = sx;
	out.scaleY = sy;
	const rotX = sx > 1e-6 ? Math.atan2(m.b, m.a) : 0;
	const rotMinusSkewX = sy > 1e-6 ? Math.atan2(-m.c, m.d) : 0;
	out.rotation = rotX;
	out.skewY = 0;
	out.skewX = rotX - rotMinusSkewX;
}
function computeNodeScreenMatrix(node, scene, out) {
	node.getWorldTransformMatrix(out);
	let sfX = node.scrollFactorX;
	let sfY = node.scrollFactorY;
	for (let cur = node.parentContainer; cur; cur = cur.parentContainer) if (cur.scrollFactorX === 0 && cur.scrollFactorY === 0) {
		sfX = 0;
		sfY = 0;
		break;
	}
	const cam = scene.cameras.main;
	const invDpr = cam.dpr > 0 && cam.dpr !== 1 ? 1 / cam.dpr : 1;
	if (sfX === 1 && sfY === 1) {
		cam.syncMetrics();
		const cm = cam.matrixCombined;
		const na = (cm.a * out.a + cm.c * out.b) * invDpr;
		const nb = (cm.b * out.a + cm.d * out.b) * invDpr;
		const nc = (cm.a * out.c + cm.c * out.d) * invDpr;
		const nd = (cm.b * out.c + cm.d * out.d) * invDpr;
		const ntx = (cm.a * out.tx + cm.c * out.ty + cm.tx) * invDpr;
		const nty = (cm.b * out.tx + cm.d * out.ty + cm.ty) * invDpr;
		out.a = na;
		out.b = nb;
		out.c = nc;
		out.d = nd;
		out.tx = ntx;
		out.ty = nty;
	} else if (sfX !== 0 || sfY !== 0) {
		const sm = createMatrix2D();
		cam.matrixForScrollFactor(sfX, sfY, sm);
		out.a = out.a * sm.a * invDpr;
		out.b = out.b * sm.d * invDpr;
		out.c = out.c * sm.a * invDpr;
		out.d = out.d * sm.d * invDpr;
		out.tx = (out.tx * sm.a + sm.tx) * invDpr;
		out.ty = (out.ty * sm.d + sm.ty) * invDpr;
	}
	out.scaleX = Math.hypot(out.a, out.b);
	out.scaleY = Math.hypot(out.c, out.d);
	return out;
}
var Lighting2DSystem = class {
	scene;
	cycle;
	overlayImage;
	/** Screen-space `BlendModes.ADD` container right above `overlayImage` so emissive flames/eyes shine crisp in pitch-black night! */
	emissiveLayer;
	renderTarget;
	baseRtKey;
	resizeSeq = 0;
	lightGraphics;
	glowBatch = null;
	glowCap = 128;
	glowX = /* @__PURE__ */ new Float32Array(128);
	glowY = /* @__PURE__ */ new Float32Array(128);
	glowScale = /* @__PURE__ */ new Float32Array(128);
	glowAlpha = /* @__PURE__ */ new Float32Array(128);
	glowTint = /* @__PURE__ */ new Uint32Array(128);
	lights = /* @__PURE__ */ new Map();
	emissives = /* @__PURE__ */ new Map();
	activeScreenLights = [];
	resScale;
	viewportW;
	viewportH;
	elapsedSec = 0;
	manualAmbientRgb = null;
	lastAmbientRgb = 0xfff8eb;
	nextEmissiveSeq = 1;
	matScratch = createMatrix2D();
	decompScratch = {
		x: 0,
		y: 0,
		scaleX: 1,
		scaleY: 1,
		rotation: 0,
		skewX: 0,
		skewY: 0
	};
	constructor(scene, opts) {
		this.scene = scene;
		this.cycle = opts.cycle ?? new DayNightCycle();
		this.resScale = Math.max(.125, Math.min(1, opts.resolutionScale ?? .5));
		this.viewportW = Math.max(1, Math.round(opts.width));
		this.viewportH = Math.max(1, Math.round(opts.height));
		const rtKey = opts.key ?? `__stage_lightmap_${Math.random().toString(36).slice(2, 8)}`;
		this.baseRtKey = rtKey;
		const rtW = Math.max(2, Math.round(this.viewportW * this.resScale));
		const rtH = Math.max(2, Math.round(this.viewportH * this.resScale));
		const rtHost = scene.renderer;
		this.renderTarget = rtHost.createRenderTarget(rtKey, rtW, rtH, scene.textures, FilterMode.LINEAR);
		this.lightGraphics = scene.make.graphics({ add: false });
		this.lightGraphics.blendMode = BlendModes.ADD;
		if (ensureRadialGlowTexture(scene.textures)) {
			this.glowBatch = new InstancedBatchObject(scene, RADIAL_GLOW_KEY, this.glowCap);
			this.glowBatch.blendMode = BlendModes.ADD;
		}
		const baseDepth = opts.depth ?? 5e5;
		this.overlayImage = scene.add.image(0, 0, rtKey);
		this.overlayImage.setOrigin(0, 0);
		this.overlayImage.setScrollFactor(0, 0);
		this.overlayImage.setDisplaySize(this.viewportW, this.viewportH);
		this.overlayImage.setBlendMode(BlendModes.MULTIPLY);
		this.overlayImage.setDepth(baseDepth);
		this.emissiveLayer = scene.add.container(0, 0);
		this.emissiveLayer.setScrollFactor(0, 0);
		this.emissiveLayer.setDepth(baseDepth + 1);
	}
	ensureGlowCapacity(needed) {
		if (needed <= this.glowCap) return;
		let next = this.glowCap;
		while (next < needed) next *= 2;
		this.glowCap = next;
		this.glowX = new Float32Array(next);
		this.glowY = new Float32Array(next);
		this.glowScale = new Float32Array(next);
		this.glowAlpha = new Float32Array(next);
		this.glowTint = new Uint32Array(next);
		if (this.glowBatch) this.glowBatch.maxCount = next;
	}
	addLight(light) {
		const copy = {
			enabled: true,
			flicker: 0,
			space: "world",
			...light
		};
		this.lights.set(copy.id, copy);
		return copy;
	}
	getLight(id) {
		return this.lights.get(id);
	}
	removeLight(id) {
		return this.lights.delete(id);
	}
	get lightCount() {
		return this.lights.size;
	}
	/** Latest ambient RGB evaluated during `update()` (handy for `createSceneNormalLitPass`). */
	get currentAmbientRgb() {
		return this.lastAmbientRgb;
	}
	/** Live flickering screen-space point lights from the latest `update()` pass. */
	get screenLights() {
		return this.activeScreenLights;
	}
	/**
	* Bind a sprite (`ImageObject` / `SpriteObject`) whose atlas carries `@holtjs/craft` `Frame.emissiveCenter`
	* and/or a sibling `${key}_emissive` self-lit texture:
	* - Automatically tracks `emissiveCenter` in screen space across animations, `flipX`, `rotation`, and `Camera25D` spins!
	* - Optionally drives a flickering `PointLight2D` (`opts.radius > 0`)
	* - Renders `${key}_emissive` in `emissiveLayer` (`BlendModes.ADD` above night darkness) so flames/embers/eyes never dim at night!
	*/
	bindEmissive(sprite, opts = {}) {
		const id = `__emissive_${this.nextEmissiveSeq++}`;
		const emissiveKey = opts.emissiveKey ?? `${sprite.texture.key}_emissive`;
		const radius = opts.radius ?? 0;
		const flicker = opts.flicker ?? .1;
		const baseIntensity = opts.intensity ?? 1;
		let light = null;
		if (radius > 0) light = this.addLight({
			id,
			x: 0,
			y: 0,
			z: opts.z ?? 36,
			radius,
			color: opts.color ?? 0xff9a2e,
			intensity: baseIntensity,
			flicker,
			space: "screen",
			screenScale: 1
		});
		let glowSprite = null;
		if (this.scene.textures.exists(emissiveKey)) {
			const frameName = this.scene.textures.get(emissiveKey).has(sprite.frame.name) ? sprite.frame.name : "__BASE";
			glowSprite = this.scene.make.image(0, 0, emissiveKey, frameName);
			glowSprite.setBlendMode(BlendModes.ADD);
			this.emissiveLayer.add(glowSprite);
		}
		const destroyRec = () => {
			const rec = this.emissives.get(id);
			if (!rec) return;
			this.emissives.delete(id);
			rec.cancelDispose();
			if (rec.light) this.lights.delete(rec.light.id);
			if (rec.glowSprite) rec.glowSprite.destroy();
		};
		const cancelDispose = sprite.onDispose(destroyRec);
		const rec = {
			id,
			sprite,
			emissiveKey,
			emissiveAlpha: opts.emissiveAlpha ?? .95,
			emissiveTint: opts.emissiveTint ?? 0xffffff,
			baseIntensity,
			flicker,
			light,
			glowSprite,
			cancelDispose
		};
		this.emissives.set(id, rec);
		return {
			id,
			sprite,
			light,
			glowSprite,
			destroy: destroyRec
		};
	}
	setAmbientOverride(rgb) {
		this.manualAmbientRgb = rgb;
	}
	resize(width, height) {
		const nextW = Math.max(1, Math.round(width));
		const nextH = Math.max(1, Math.round(height));
		this.viewportW = nextW;
		this.viewportH = nextH;
		const rtW = Math.max(2, Math.round(nextW * this.resScale));
		const rtH = Math.max(2, Math.round(nextH * this.resScale));
		if (rtW !== this.renderTarget.width || rtH !== this.renderTarget.height) {
			this.renderTarget.destroy();
			const newKey = `${this.baseRtKey}_r${++this.resizeSeq}`;
			const rtHost = this.scene.renderer;
			this.renderTarget = rtHost.createRenderTarget(newKey, rtW, rtH, this.scene.textures, FilterMode.LINEAR);
			this.overlayImage.setTexture(newKey);
		}
		this.overlayImage.setDisplaySize(nextW, nextH);
	}
	syncEmissiveBindings() {
		let idx = 0;
		for (const rec of this.emissives.values()) {
			idx++;
			const sp = rec.sprite;
			if (!sp.active) {
				rec.cancelDispose();
				if (rec.light) this.lights.delete(rec.light.id);
				if (rec.glowSprite) rec.glowSprite.destroy();
				this.emissives.delete(rec.id);
				continue;
			}
			let vis = sp.visible && sp.alpha > 0;
			for (let cur = sp.parentContainer; vis && cur; cur = cur.parentContainer) if (!cur.visible || cur.alpha <= 0) vis = false;
			if (!vis) {
				if (rec.light) rec.light.enabled = false;
				if (rec.glowSprite) rec.glowSprite.visible = false;
				continue;
			}
			const m = computeNodeScreenMatrix(sp, this.scene, this.matScratch);
			const fr = sp.frame;
			const ox = sp.displayOriginX;
			const oy = sp.displayOriginY;
			const pivotMirrored = fr.customPivot && !sp.customOrigin && !sp.isCropped;
			if (rec.light) {
				const ec = fr.emissiveCenter;
				const rawX = ec ? ec[0] : fr.width * .5;
				const rawY = ec ? ec[1] : fr.height * .5;
				const lx = sp.flipX ? pivotMirrored ? ox - rawX : sp.width - ox - rawX : rawX - ox;
				const ly = sp.flipY ? pivotMirrored ? oy - rawY : sp.height - oy - rawY : rawY - oy;
				rec.light.enabled = true;
				rec.light.x = m.a * lx + m.c * ly + m.tx;
				rec.light.y = m.b * lx + m.d * ly + m.ty;
				rec.light.screenScale = Math.max(.05, m.scaleX);
				const pwr = fr.emissivePower !== null && fr.emissivePower > 0 ? Math.min(2, Math.max(.35, fr.emissivePower)) : 1;
				rec.light.intensity = rec.baseIntensity * pwr;
			}
			if (!rec.glowSprite && this.scene.textures.exists(rec.emissiveKey)) {
				const frameName = this.scene.textures.get(rec.emissiveKey).has(fr.name) ? fr.name : "__BASE";
				rec.glowSprite = this.scene.make.image(0, 0, rec.emissiveKey, frameName);
				rec.glowSprite.setBlendMode(BlendModes.ADD);
				this.emissiveLayer.add(rec.glowSprite);
			}
			if (rec.glowSprite) {
				const gs = rec.glowSprite;
				if (gs.texture.has(fr.name)) {
					if (gs.frame.name !== fr.name) gs.setFrame(fr.name);
					gs.visible = true;
					gs.customOrigin = sp.customOrigin;
					gs._displayOriginX = ox;
					gs._displayOriginY = oy;
					gs.originX = sp.originX;
					gs.originY = sp.originY;
					gs.flipX = sp.flipX;
					gs.flipY = sp.flipY;
					decomposeMatrix2D(m, this.decompScratch);
					gs.x = this.decompScratch.x;
					gs.y = this.decompScratch.y;
					gs.scaleX = this.decompScratch.scaleX;
					gs.scaleY = this.decompScratch.scaleY;
					gs.rotation = this.decompScratch.rotation;
					gs.skewX = this.decompScratch.skewX;
					gs.skewY = this.decompScratch.skewY;
					const flick = rec.flicker ? 1 + Math.sin(this.elapsedSec * 9.7 + idx * 2.3) * rec.flicker * .5 + Math.sin(this.elapsedSec * 23.1 + idx * 5.1) * rec.flicker * .35 : 1;
					gs.alpha = Math.max(0, Math.min(1, rec.emissiveAlpha * sp.alpha * flick));
					if (rec.emissiveTint !== 0xffffff) {
						gs.tint = rec.emissiveTint;
						gs.isTinted = true;
					} else gs.isTinted = false;
				} else gs.visible = false;
			}
		}
	}
	/**
	* Step the day/night cycle + torch flicker, sync bound emissive sprites, and render the `MULTIPLY` lightmap FBO!
	* Pass `projectToScreen` when using `Camera25D`; otherwise defaults to `scene.cameras.main.worldToScreen`.
	*/
	update(deltaMs, projectToScreen) {
		this.elapsedSec += Math.max(0, deltaMs) * .001;
		const state = this.cycle.step(deltaMs);
		const amb = this.manualAmbientRgb ?? state.ambientRgb;
		this.lastAmbientRgb = amb;
		this.syncEmissiveBindings();
		const s = this.resScale;
		const pt = {
			x: 0,
			y: 0,
			scale: 1
		};
		this.activeScreenLights.length = 0;
		const useBatch = this.glowBatch !== null;
		if (useBatch) this.ensureGlowCapacity(Math.max(16, this.lights.size * 2));
		else this.lightGraphics.clear();
		let instCount = 0;
		let idx = 0;
		const invBaseSize = 2 / RADIAL_GLOW_SIZE;
		for (const l of this.lights.values()) {
			idx++;
			if (l.enabled === false || l.intensity <= 0 || l.radius <= 0) continue;
			if (l.space === "screen") {
				pt.x = l.x;
				pt.y = l.y;
				pt.scale = l.screenScale ?? 1;
			} else if (projectToScreen) projectToScreen(l.x, l.y, l.z, pt);
			else {
				const wpt = this.scene.cameras.main.worldToScreen(l.x, l.y);
				pt.x = wpt.x;
				pt.y = wpt.y;
				pt.scale = this.scene.cameras.main.zoom;
			}
			const flick = l.flicker ? 1 + Math.sin(this.elapsedSec * 9.7 + idx * 2.3) * l.flicker * .6 + Math.sin(this.elapsedSec * 23.1 + idx * 5.1) * l.flicker * .4 : 1;
			const screenRad = l.radius * pt.scale * flick;
			const effInt = l.intensity * flick;
			if (screenRad <= .5 || effInt <= .002) continue;
			this.activeScreenLights.push({
				screenX: pt.x,
				screenY: pt.y,
				z: l.z,
				radius: screenRad,
				color: l.color,
				intensity: effInt
			});
			const rad = screenRad * s;
			const sx = pt.x * s;
			const sy = pt.y * s;
			if (useBatch) {
				this.glowX[instCount] = sx;
				this.glowY[instCount] = sy;
				this.glowScale[instCount] = rad * invBaseSize;
				this.glowAlpha[instCount] = Math.min(1, effInt);
				this.glowTint[instCount] = l.color >>> 0;
				instCount++;
				if (effInt > 1.02) {
					this.glowX[instCount] = sx;
					this.glowY[instCount] = sy;
					this.glowScale[instCount] = rad * .48 * invBaseSize;
					this.glowAlpha[instCount] = Math.min(1, effInt - 1);
					this.glowTint[instCount] = l.color >>> 0;
					instCount++;
				}
			} else {
				const bands = 5;
				for (let b = bands; b >= 1; b--) {
					const frac = b / bands;
					const alpha = Math.min(1, effInt / bands * (1.25 - frac * .5));
					this.lightGraphics.fillStyle(l.color, alpha);
					this.lightGraphics.fillCircle(sx, sy, rad * frac);
				}
			}
		}
		const rtCam = this.renderTarget.camera;
		rtCam.setBackgroundColor(amb);
		let drawNode;
		if (useBatch && this.glowBatch) {
			this.glowBatch.setColumns({
				count: instCount,
				x: this.glowX,
				y: this.glowY,
				scaleX: this.glowScale,
				alpha: this.glowAlpha,
				tint: this.glowTint
			});
			drawNode = this.glowBatch;
		} else drawNode = this.lightGraphics;
		this.scene.renderer.renderToTarget(this.renderTarget, { sorted: () => instCount > 0 || !useBatch ? [drawNode] : [] }, rtCam);
		this.overlayImage.setDisplaySize(this.viewportW, this.viewportH);
		return state;
	}
	destroy() {
		for (const rec of this.emissives.values()) {
			rec.cancelDispose();
			if (rec.glowSprite) rec.glowSprite.destroy();
		}
		this.emissives.clear();
		this.emissiveLayer.destroy();
		this.overlayImage.destroy();
		this.lightGraphics.destroy();
		if (this.glowBatch) this.glowBatch.destroy();
		this.renderTarget.destroy();
		this.lights.clear();
		this.activeScreenLights.length = 0;
	}
};
const NL_FLOATS_PER_VERT = 8;
const NL_STRIDE_BYTES = 32;
const NORMAL_LIT_VS = `
attribute vec2 aScreenPos;
attribute vec2 aUv;
attribute vec4 aBasis;
uniform vec2 uRes;
varying vec2 vUv;
varying vec2 vScreenPos;
varying vec4 vBasis;
void main() {
  vScreenPos = aScreenPos;
  vUv = aUv;
  vBasis = aBasis;
  vec2 clip = (aScreenPos / uRes) * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}
`;
const NORMAL_LIT_FS = `
precision mediump float;
varying vec2 vUv;
varying vec2 vScreenPos;
varying vec4 vBasis;
uniform sampler2D uDiffuse;
uniform sampler2D uNormal;
uniform vec3 uAmbient;
uniform float uRimOnly;
uniform int uLightCount;
uniform vec4 uLightPosRad[8];
uniform vec4 uLightColInt[8];
void main() {
  vec4 base = texture2D(uDiffuse, vUv);
  if (base.a <= 0.004) discard;
  vec3 nSample = texture2D(uNormal, vUv).xyz * 2.0 - 1.0;
  vec2 nScreenXY = vBasis.xy * nSample.x + vBasis.zw * nSample.y;
  vec3 N = normalize(vec3(nScreenXY, nSample.z));
  vec3 directLight = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    if (i >= uLightCount) break;
    vec4 pr = uLightPosRad[i];
    vec4 ci = uLightColInt[i];
    vec2 d2 = pr.xy - vScreenPos;
    float dist2D = length(d2);
    if (dist2D < pr.w) {
      vec3 L = normalize(vec3(d2, pr.z));
      float ndotl = max(dot(N, L), 0.0);
      float u = 1.0 - dist2D / pr.w;
      float atten = u * u * ci.w;
      vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
      float spec = pow(max(dot(N, H), 0.0), 16.0) * 0.25;
      directLight += ci.rgb * ((ndotl + spec) * atten);
    }
  }
  if (uRimOnly > 0.0) {
    vec3 rimRgb = base.rgb * directLight * uRimOnly * base.a;
    gl_FragColor = vec4(rimRgb, 0.0);
  } else {
    vec3 rgb = base.rgb * (uAmbient + directLight);
    gl_FragColor = vec4(rgb, base.a);
  }
}
`;
function ensureNormalShader(gl) {
	const vs = gl.createShader(gl.VERTEX_SHADER);
	const fs = gl.createShader(gl.FRAGMENT_SHADER);
	if (!vs || !fs) return null;
	gl.shaderSource(vs, NORMAL_LIT_VS);
	gl.compileShader(vs);
	gl.shaderSource(fs, NORMAL_LIT_FS);
	gl.compileShader(fs);
	const prog = gl.createProgram();
	if (!prog) return null;
	gl.attachShader(prog, vs);
	gl.attachShader(prog, fs);
	gl.bindAttribLocation(prog, 0, "aScreenPos");
	gl.bindAttribLocation(prog, 1, "aUv");
	gl.bindAttribLocation(prog, 2, "aBasis");
	gl.linkProgram(prog);
	gl.deleteShader(vs);
	gl.deleteShader(fs);
	const vbo = gl.createBuffer();
	if (!vbo) return null;
	return {
		prog,
		vbo,
		uDiffuse: gl.getUniformLocation(prog, "uDiffuse"),
		uNormal: gl.getUniformLocation(prog, "uNormal"),
		uRes: gl.getUniformLocation(prog, "uRes"),
		uAmbient: gl.getUniformLocation(prog, "uAmbient"),
		uRimOnly: gl.getUniformLocation(prog, "uRimOnly"),
		uLightCount: gl.getUniformLocation(prog, "uLightCount"),
		uLightPosRad: gl.getUniformLocation(prog, "uLightPosRad[0]"),
		uLightColInt: gl.getUniformLocation(prog, "uLightColInt[0]")
	};
}
function writeLitQuadVerts(buf, vertOffset, a, b, c, d, tx, ty, x0, y0, x1, y1, u0, v0, u1, v1, flipX, flipY) {
	const lenA = Math.hypot(a, b) || 1;
	const lenC = Math.hypot(c, d) || 1;
	const sgnX = flipX ? -1 : 1;
	const sgnY = flipY ? -1 : 1;
	const btx = a / lenA * sgnX;
	const bty = b / lenA * sgnX;
	const bbx = c / lenC * sgnY;
	const bby = d / lenC * sgnY;
	const px00 = a * x0 + c * y0 + tx, py00 = b * x0 + d * y0 + ty;
	const px10 = a * x1 + c * y0 + tx, py10 = b * x1 + d * y0 + ty;
	const px11 = a * x1 + c * y1 + tx, py11 = b * x1 + d * y1 + ty;
	const px01 = a * x0 + c * y1 + tx, py01 = b * x0 + d * y1 + ty;
	const put = (o, sx, sy, u, v) => {
		buf[o] = sx;
		buf[o + 1] = sy;
		buf[o + 2] = u;
		buf[o + 3] = v;
		buf[o + 4] = btx;
		buf[o + 5] = bty;
		buf[o + 6] = bbx;
		buf[o + 7] = bby;
		return o + NL_FLOATS_PER_VERT;
	};
	let o = vertOffset;
	o = put(o, px00, py00, u0, v0);
	o = put(o, px10, py10, u1, v0);
	o = put(o, px11, py11, u1, v1);
	o = put(o, px00, py00, u0, v0);
	o = put(o, px11, py11, u1, v1);
	o = put(o, px01, py01, u0, v1);
	return o;
}
/**
* Create a state-isolated, single-draw batched WebGL2 `CustomPass` that renders normal-mapped 2D props/characters with per-pixel
* 3D tangent-space point lighting (`uDiffuse` + `uNormal`, supporting `rotation`, `flipX`, and `flipY`), gracefully no-oping on Canvas2D!
*/
function createNormalLitSpritePass(scene, diffuseKey, normalKey, getQuadsAndLights) {
	let shader = null;
	let vertBuf = new Float32Array(384 * NL_FLOATS_PER_VERT);
	const posRadArr = /* @__PURE__ */ new Float32Array(32);
	const colIntArr = /* @__PURE__ */ new Float32Array(32);
	return scene.add.customPass((_pass, renderer) => {
		const gl = renderer.gl;
		if (!gl) return;
		const diffTexObj = scene.textures.get(diffuseKey);
		const normTexObj = scene.textures.get(normalKey);
		if (!diffTexObj || !normTexObj) return;
		const glRenderer = renderer;
		const diffGl = glRenderer.ensureGlTexture(diffTexObj.source[0]);
		const normGl = glRenderer.ensureGlTexture(normTexObj.source[0]);
		if (!diffGl || !normGl) return;
		if (!shader) shader = ensureNormalShader(gl);
		if (!shader) return;
		const { ambientRgb, quads, lights } = getQuadsAndLights();
		if (!quads.length) return;
		const neededFloats = quads.length * 6 * NL_FLOATS_PER_VERT;
		if (vertBuf.length < neededFloats) vertBuf = new Float32Array(Math.max(neededFloats, vertBuf.length * 2));
		let vo = 0;
		for (let i = 0; i < quads.length; i++) {
			const q = quads[i];
			const ox = q.width * (q.originX ?? .5);
			const oy = q.height * (q.originY ?? 1);
			const rot = q.rotation ?? 0;
			const cs = rot === 0 ? 1 : Math.cos(rot);
			const sn = rot === 0 ? 0 : Math.sin(rot);
			const rawU0 = q.u0 ?? 0, rawV0 = q.v0 ?? 0, rawU1 = q.u1 ?? 1, rawV1 = q.v1 ?? 1;
			const flipX = Boolean(q.flipX);
			const flipY = Boolean(q.flipY);
			const u0 = flipX ? rawU1 : rawU0;
			const u1 = flipX ? rawU0 : rawU1;
			const v0 = flipY ? rawV1 : rawV0;
			const v1 = flipY ? rawV0 : rawV1;
			vo = writeLitQuadVerts(vertBuf, vo, cs, sn, -sn, cs, q.x, q.y, -ox, -oy, q.width - ox, q.height - oy, u0, v0, u1, v1, flipX, flipY);
		}
		gl.useProgram(shader.prog);
		glRenderer.bindTextureAt(0, diffGl);
		glRenderer.bindTextureAt(1, normGl);
		gl.uniform1i(shader.uDiffuse, 0);
		gl.uniform1i(shader.uNormal, 1);
		gl.uniform2f(shader.uRes, glRenderer.width, glRenderer.height);
		gl.uniform3f(shader.uAmbient, (ambientRgb >> 16 & 255) / 255, (ambientRgb >> 8 & 255) / 255, (ambientRgb & 255) / 255);
		gl.uniform1f(shader.uRimOnly, 0);
		const nL = Math.min(8, lights.length);
		for (let i = 0; i < nL; i++) {
			const l = lights[i];
			posRadArr[i * 4] = l.screenX;
			posRadArr[i * 4 + 1] = l.screenY;
			posRadArr[i * 4 + 2] = l.z;
			posRadArr[i * 4 + 3] = l.radius;
			colIntArr[i * 4] = (l.color >> 16 & 255) / 255;
			colIntArr[i * 4 + 1] = (l.color >> 8 & 255) / 255;
			colIntArr[i * 4 + 2] = (l.color & 255) / 255;
			colIntArr[i * 4 + 3] = l.intensity;
		}
		gl.uniform1i(shader.uLightCount, nL);
		gl.uniform4fv(shader.uLightPosRad, posRadArr);
		gl.uniform4fv(shader.uLightColInt, colIntArr);
		gl.bindBuffer(gl.ARRAY_BUFFER, shader.vbo);
		gl.bufferData(gl.ARRAY_BUFFER, vertBuf.subarray(0, vo), gl.STREAM_DRAW);
		gl.enableVertexAttribArray(0);
		gl.enableVertexAttribArray(1);
		gl.enableVertexAttribArray(2);
		gl.vertexAttribPointer(0, 2, gl.FLOAT, false, NL_STRIDE_BYTES, 0);
		gl.vertexAttribPointer(1, 2, gl.FLOAT, false, NL_STRIDE_BYTES, 8);
		gl.vertexAttribPointer(2, 4, gl.FLOAT, false, NL_STRIDE_BYTES, 16);
		gl.drawArrays(gl.TRIANGLES, 0, quads.length * 6);
		glRenderer.recordCustomDraw(1);
	}, { restoreState: true });
}
/**
* Scene-graph native 2D Normal-Map lighting pass: automatically traverses `source` (`stage25d.billboardLayer` or nested `Container`s),
* discovers matching `${texture.key}_normal` atlases registered by `@holtjs/craft`, transforms `customPivot` (`ax/ay`), `flipX`, `flipY`,
* `rotation`, and `skew` into tangent-space screen basis vectors, and batches consecutive same-atlas sprites into a single WebGL draw call!
*/
function createSceneNormalLitPass(scene, opts) {
	let shader = null;
	let vertBuf = new Float32Array(768 * NL_FLOATS_PER_VERT);
	const posRadArr = /* @__PURE__ */ new Float32Array(32);
	const colIntArr = /* @__PURE__ */ new Float32Array(32);
	const matScratch = createMatrix2D();
	const mode = opts.mode ?? "rim";
	const rimStrength = opts.rimStrength ?? .6;
	const pass = scene.add.customPass((_pass, renderer) => {
		const gl = renderer.gl;
		if (!gl) return;
		const lights = opts.lighting.screenLights;
		if (mode === "rim" && lights.length === 0) return;
		if (!shader) shader = ensureNormalShader(gl);
		if (!shader) return;
		const glRenderer = renderer;
		gl.useProgram(shader.prog);
		gl.uniform1i(shader.uDiffuse, 0);
		gl.uniform1i(shader.uNormal, 1);
		gl.uniform2f(shader.uRes, glRenderer.width, glRenderer.height);
		const amb = opts.lighting.currentAmbientRgb;
		gl.uniform3f(shader.uAmbient, (amb >> 16 & 255) / 255, (amb >> 8 & 255) / 255, (amb & 255) / 255);
		gl.uniform1f(shader.uRimOnly, mode === "rim" ? rimStrength : 0);
		const nL = Math.min(8, lights.length);
		for (let i = 0; i < nL; i++) {
			const l = lights[i];
			posRadArr[i * 4] = l.screenX;
			posRadArr[i * 4 + 1] = l.screenY;
			posRadArr[i * 4 + 2] = l.z;
			posRadArr[i * 4 + 3] = l.radius;
			colIntArr[i * 4] = (l.color >> 16 & 255) / 255;
			colIntArr[i * 4 + 1] = (l.color >> 8 & 255) / 255;
			colIntArr[i * 4 + 2] = (l.color & 255) / 255;
			colIntArr[i * 4 + 3] = l.intensity;
		}
		gl.uniform1i(shader.uLightCount, nL);
		gl.uniform4fv(shader.uLightPosRad, posRadArr);
		gl.uniform4fv(shader.uLightColInt, colIntArr);
		gl.enable(gl.BLEND);
		if (mode === "rim") gl.blendFunc(gl.ONE, gl.ONE);
		else gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
		gl.bindBuffer(gl.ARRAY_BUFFER, shader.vbo);
		gl.enableVertexAttribArray(0);
		gl.enableVertexAttribArray(1);
		gl.enableVertexAttribArray(2);
		gl.vertexAttribPointer(0, 2, gl.FLOAT, false, NL_STRIDE_BYTES, 0);
		gl.vertexAttribPointer(1, 2, gl.FLOAT, false, NL_STRIDE_BYTES, 8);
		gl.vertexAttribPointer(2, 4, gl.FLOAT, false, NL_STRIDE_BYTES, 16);
		let curDiffGl = null;
		let curNormGl = null;
		let vo = 0;
		let quadCount = 0;
		const flushBatch = () => {
			if (quadCount <= 0 || !curDiffGl || !curNormGl || !shader) return;
			glRenderer.bindTextureAt(0, curDiffGl);
			glRenderer.bindTextureAt(1, curNormGl);
			gl.bufferData(gl.ARRAY_BUFFER, vertBuf.subarray(0, vo), gl.STREAM_DRAW);
			gl.drawArrays(gl.TRIANGLES, 0, quadCount * 6);
			glRenderer.recordCustomDraw(1);
			vo = 0;
			quadCount = 0;
		};
		const visit = (node) => {
			if (!node.active || !node.visible || node.alpha <= 0) return;
			if (node.type === "Container") {
				const children = node.sortedChildren();
				for (let i = 0; i < children.length; i++) visit(children[i]);
				return;
			}
			if (node.type !== "Image" && node.type !== "Sprite") return;
			const img = node;
			const fr = img.frame;
			if (!fr || fr.width <= 0 || fr.height <= 0) return;
			const normKey = `${img.texture.key}_normal`;
			if (!scene.textures.exists(normKey)) return;
			const normTex = scene.textures.get(normKey);
			const diffGl = glRenderer.ensureGlTexture(fr.source);
			const normFrame = normTex.has(fr.name) ? normTex.get(fr.name) : null;
			const normSrc = normFrame ? normFrame.source : normTex.source[fr.sourceIndex] ?? normTex.source[0];
			if (!normSrc) return;
			const normGl = glRenderer.ensureGlTexture(normSrc);
			if (!diffGl || !normGl) return;
			if (diffGl !== curDiffGl || normGl !== curNormGl) {
				flushBatch();
				curDiffGl = diffGl;
				curNormGl = normGl;
			}
			const needed = vo + 48;
			if (vertBuf.length < needed) {
				const grown = new Float32Array(Math.max(needed, vertBuf.length * 2));
				grown.set(vertBuf.subarray(0, vo));
				vertBuf = grown;
			}
			const m = computeNodeScreenMatrix(img, scene, matScratch);
			const ox = img.displayOriginX;
			const oy = img.displayOriginY;
			const pivotMirrored = fr.customPivot && !img.customOrigin && !img.isCropped;
			const x0 = pivotMirrored && img.flipX ? ox - img.width : -ox;
			const y0 = pivotMirrored && img.flipY ? oy - img.height : -oy;
			const x1 = pivotMirrored && img.flipX ? ox : img.width - ox;
			const y1 = pivotMirrored && img.flipY ? oy : img.height - oy;
			const u0 = img.flipX ? fr.u1 : fr.u0;
			const u1 = img.flipX ? fr.u0 : fr.u1;
			const v0 = img.flipY ? fr.v1 : fr.v0;
			const v1 = img.flipY ? fr.v0 : fr.v1;
			vo = writeLitQuadVerts(vertBuf, vo, m.a, m.b, m.c, m.d, m.tx, m.ty, x0, y0, x1, y1, u0, v0, u1, v1, img.flipX, img.flipY);
			quadCount++;
		};
		if (Array.isArray(opts.source)) for (let i = 0; i < opts.source.length; i++) visit(opts.source[i]);
		else visit(opts.source);
		flushBatch();
	}, { restoreState: true });
	pass.setDepth(opts.depth ?? opts.lighting.overlayImage.depth - 1);
	return pass;
}
export { DayNightCycle, Lighting2DSystem, bakeNormalMapCanvas, computeNormalMapPixels, createNormalLitSpritePass, createSceneNormalLitPass, evaluateNormalLitPixel, lerpRgb };
