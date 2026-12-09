import { _ as rgbToCss, o as FilterMode } from "./types-CXsCvp1p.js";
// src/tilemap.ts
/** Pack signed 16-bit chunk coordinates `[-32768..32767]` into a single 32-bit integer Map key (zero string allocation). */
function packChunkKey(cx, cy) {
	return cx & 65535 | (cy & 65535) << 16 | 0;
}
function unpackChunkX(key) {
	return key << 16 >> 16;
}
function unpackChunkY(key) {
	return key >> 16;
}
function floorDiv(a, b) {
	return Math.floor(a / b);
}
function positiveMod(a, b) {
	const r = a % b;
	return r < 0 ? r + b : r;
}
/**
* Compute the 4-bit **Dual-Grid** mask (`0..15`) for half-offset visual vertex `(vx, vy)`,
* which sits at world `(vx * tileSize - tileSize * 0.5, vy * tileSize - tileSize * 0.5)` and samples
* the 4 surrounding logical cells `(vx-1, vy-1)`, `(vx, vy-1)`, `(vx-1, vy)`, `(vx, vy)`.
*
* Bit layout: `TL (8) | TR (4) | BL (2) | BR (1)`.
* - `0` = completely empty (do not draw this overlay layer)
* - `15` = solid interior fill
* - `1..14` = 14 organic rounded corners, edges, and diagonal saddles (`6` and `9`)
*/
function computeDualGridMask(tl, tr, bl, br) {
	return (tl ? 8 : 0) | (tr ? 4 : 0) | (bl ? 2 : 0) | (br ? 1 : 0);
}
const BLOB47_CANONICAL_MASKS = [
	0,
	1,
	2,
	4,
	8,
	3,
	6,
	12,
	9,
	5,
	10,
	7,
	14,
	13,
	11,
	15,
	19,
	38,
	76,
	137,
	23,
	39,
	54,
	114,
	108,
	204,
	139,
	153,
	55,
	118,
	205,
	155,
	31,
	47,
	79,
	143,
	62,
	115,
	158,
	206,
	124,
	209,
	219,
	63,
	127,
	223,
	255
];
const BLOB47_LOOKUP = (() => {
	const lut = /* @__PURE__ */ new Uint8Array(256);
	for (let i = 0; i < BLOB47_CANONICAL_MASKS.length; i++) lut[BLOB47_CANONICAL_MASKS[i]] = i;
	return lut;
})();
/**
* Compute the canonical **47-tile Blob** index (`0..46`) from 8 neighbors (`n, ne, e, se, s, sw, w, nw`).
* Diagonal bits are automatically gated by their two adjacent cardinal neighbors so invalid corner combinations collapse cleanly.
*/
function computeBlob47Index(n, ne, e, se, s, sw, w, nw) {
	let mask = (n ? 1 : 0) | (e ? 2 : 0) | (s ? 4 : 0) | (w ? 8 : 0);
	if (n && e && ne) mask |= 16;
	if (s && e && se) mask |= 32;
	if (s && w && sw) mask |= 64;
	if (n && w && nw) mask |= 128;
	return BLOB47_LOOKUP[mask] ?? 0;
}
const TileCellFlags = {
	NONE: 0,
	SOLID: 1,
	WATER: 2,
	MODIFIED: 4
};
/**
* Sparse chunked 2D world grid supporting massive/infinite survival worlds (`+/-1,000,000` cells)
* with lazy procedural chunk creation, cross-border autotile dirty propagation, and O(1) nav collision queries.
*/
var ChunkedTilemap = class {
	chunkSize;
	tileSize;
	defaultGround;
	chunks = /* @__PURE__ */ new Map();
	generator;
	globalRevision = 1;
	constructor(opts = {}) {
		const cs = Math.max(4, Math.round(opts.chunkSize ?? 16));
		this.chunkSize = cs;
		this.tileSize = Math.max(1, Math.round(opts.tileSize ?? 32));
		this.defaultGround = opts.defaultGround ?? 0;
		this.generator = opts.generator;
	}
	get loadedChunkCount() {
		return this.chunks.size;
	}
	get revision() {
		return this.globalRevision;
	}
	setGenerator(gen) {
		this.generator = gen;
	}
	hasChunk(cx, cy) {
		return this.chunks.has(packChunkKey(cx, cy));
	}
	peekChunk(cx, cy) {
		return this.chunks.get(packChunkKey(cx, cy));
	}
	getOrCreateChunk(cx, cy) {
		const key = packChunkKey(cx, cy);
		let ch = this.chunks.get(key);
		if (ch) return ch;
		const len = this.chunkSize * this.chunkSize;
		const ground = new Uint16Array(len);
		if (this.defaultGround !== 0) ground.fill(this.defaultGround);
		ch = {
			cx,
			cy,
			size: this.chunkSize,
			ground,
			overlay: new Uint16Array(len),
			flags: new Uint8Array(len),
			version: 1,
			modified: false
		};
		this.chunks.set(key, ch);
		if (this.generator) {
			this.generator(cx, cy, ch);
			ch.modified = false;
		}
		return ch;
	}
	/** Iterate over all currently materialized chunks without copying. */
	forEachChunk(fn) {
		for (const ch of this.chunks.values()) fn(ch);
	}
	unloadChunk(cx, cy) {
		return this.chunks.delete(packChunkKey(cx, cy));
	}
	worldToTileX(wx) {
		return Math.floor(wx / this.tileSize);
	}
	worldToTileY(wy) {
		return Math.floor(wy / this.tileSize);
	}
	tileToWorldCenter(tx, ty, out = {
		x: 0,
		y: 0
	}) {
		out.x = (tx + .5) * this.tileSize;
		out.y = (ty + .5) * this.tileSize;
		return out;
	}
	getGround(tx, ty, createIfMissing = true) {
		const cx = floorDiv(tx, this.chunkSize);
		const cy = floorDiv(ty, this.chunkSize);
		const ch = createIfMissing ? this.getOrCreateChunk(cx, cy) : this.peekChunk(cx, cy);
		if (!ch) return this.defaultGround;
		const lx = positiveMod(tx, this.chunkSize);
		const ly = positiveMod(ty, this.chunkSize);
		return ch.ground[ly * this.chunkSize + lx];
	}
	setGround(tx, ty, turfId, markModified = true) {
		const cx = floorDiv(tx, this.chunkSize);
		const cy = floorDiv(ty, this.chunkSize);
		const ch = this.getOrCreateChunk(cx, cy);
		const lx = positiveMod(tx, this.chunkSize);
		const ly = positiveMod(ty, this.chunkSize);
		const idx = ly * this.chunkSize + lx;
		if (ch.ground[idx] === turfId && (!markModified || (ch.flags[idx] & TileCellFlags.MODIFIED) !== 0)) return;
		ch.ground[idx] = turfId;
		if (markModified) {
			ch.flags[idx] |= TileCellFlags.MODIFIED;
			ch.modified = true;
		}
		this.bumpChunkAndBorderNeighbors(ch, lx, ly);
	}
	getOverlay(tx, ty, createIfMissing = false) {
		const cx = floorDiv(tx, this.chunkSize);
		const cy = floorDiv(ty, this.chunkSize);
		const ch = createIfMissing ? this.getOrCreateChunk(cx, cy) : this.peekChunk(cx, cy);
		if (!ch) return 0;
		const lx = positiveMod(tx, this.chunkSize);
		const ly = positiveMod(ty, this.chunkSize);
		return ch.overlay[ly * this.chunkSize + lx];
	}
	setOverlay(tx, ty, overlayId, solid, markModified = true) {
		const cx = floorDiv(tx, this.chunkSize);
		const cy = floorDiv(ty, this.chunkSize);
		const ch = this.getOrCreateChunk(cx, cy);
		const lx = positiveMod(tx, this.chunkSize);
		const ly = positiveMod(ty, this.chunkSize);
		const idx = ly * this.chunkSize + lx;
		ch.overlay[idx] = overlayId;
		if (solid !== void 0) {
			if (solid) ch.flags[idx] |= TileCellFlags.SOLID;
			else ch.flags[idx] &= ~TileCellFlags.SOLID;
		}
		if (markModified) {
			ch.flags[idx] |= TileCellFlags.MODIFIED;
			ch.modified = true;
		}
		this.bumpChunkAndBorderNeighbors(ch, lx, ly);
	}
	getFlags(tx, ty, createIfMissing = false) {
		const cx = floorDiv(tx, this.chunkSize);
		const cy = floorDiv(ty, this.chunkSize);
		const ch = createIfMissing ? this.getOrCreateChunk(cx, cy) : this.peekChunk(cx, cy);
		if (!ch) return 0;
		const lx = positiveMod(tx, this.chunkSize);
		const ly = positiveMod(ty, this.chunkSize);
		return ch.flags[ly * this.chunkSize + lx];
	}
	setSolid(tx, ty, solid, markModified = true) {
		const cx = floorDiv(tx, this.chunkSize);
		const cy = floorDiv(ty, this.chunkSize);
		const ch = this.getOrCreateChunk(cx, cy);
		const lx = positiveMod(tx, this.chunkSize);
		const idx = positiveMod(ty, this.chunkSize) * this.chunkSize + lx;
		if (solid) ch.flags[idx] |= TileCellFlags.SOLID;
		else ch.flags[idx] &= ~TileCellFlags.SOLID;
		if (markModified) {
			ch.flags[idx] |= TileCellFlags.MODIFIED;
			ch.modified = true;
		}
		ch.version = ++this.globalRevision;
	}
	isWalkable(tx, ty, createIfMissing = true) {
		return (this.getFlags(tx, ty, createIfMissing) & (TileCellFlags.SOLID | TileCellFlags.WATER)) === 0;
	}
	/** Sample the 4-bit Dual-Grid mask (`0..15`) for visual vertex `(vx, vy)` matching `predicate(turfId)`. */
	sampleDualGridMask(vx, vy, predicate) {
		return computeDualGridMask(predicate(this.getGround(vx - 1, vy - 1, true)), predicate(this.getGround(vx, vy - 1, true)), predicate(this.getGround(vx - 1, vy, true)), predicate(this.getGround(vx, vy, true)));
	}
	/** Sample the canonical 47-tile Blob index (`0..46`) at `(tx, ty)` for wall/cliff `overlayId`. */
	sampleOverlayBlob47(tx, ty, predicate) {
		return computeBlob47Index(predicate(this.getOverlay(tx, ty - 1, false)), predicate(this.getOverlay(tx + 1, ty - 1, false)), predicate(this.getOverlay(tx + 1, ty, false)), predicate(this.getOverlay(tx + 1, ty + 1, false)), predicate(this.getOverlay(tx, ty + 1, false)), predicate(this.getOverlay(tx - 1, ty + 1, false)), predicate(this.getOverlay(tx - 1, ty, false)), predicate(this.getOverlay(tx - 1, ty - 1, false)));
	}
	/**
	* Extract a dense `Uint8Array` obstacle grid (`1 = blocked, 0 = walkable`) over `[originTx..originTx+cols-1, originTy..originTy+rows-1]`
	* ready to feed directly into `FlowFieldGrid` or `findGridPath` (`@holtjs/stage/nav`).
	*/
	extractObstacleGrid(originTx, originTy, cols, rows, out) {
		const buf = out && out.length >= cols * rows ? out : new Uint8Array(cols * rows);
		let k = 0;
		for (let r = 0; r < rows; r++) {
			const ty = originTy + r;
			for (let c = 0; c < cols; c++, k++) buf[k] = this.isWalkable(originTx + c, ty, true) ? 0 : 1;
		}
		return buf;
	}
	bumpChunkAndBorderNeighbors(ch, lx, ly) {
		const rev = ++this.globalRevision;
		ch.version = rev;
		const last = this.chunkSize - 1;
		const dx = lx <= 1 ? -1 : lx >= last - 1 ? 1 : 0;
		const dy = ly <= 1 ? -1 : ly >= last - 1 ? 1 : 0;
		if (dx !== 0) {
			const n = this.peekChunk(ch.cx + dx, ch.cy);
			if (n) n.version = rev;
		}
		if (dy !== 0) {
			const n = this.peekChunk(ch.cx, ch.cy + dy);
			if (n) n.version = rev;
		}
		if (dx !== 0 && dy !== 0) {
			const n = this.peekChunk(ch.cx + dx, ch.cy + dy);
			if (n) n.version = rev;
		}
	}
};
function hash2D(ix, iy, seed) {
	let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed | 0, 0x55fdc781) | 0;
	h = Math.imul(h ^ h >>> 13, 0x4bf19f61);
	return ((h ^ h >>> 16) >>> 0) / 4294967296;
}
function valueNoise2D(x, y, seed) {
	const ix = Math.floor(x);
	const iy = Math.floor(y);
	const fx = x - ix;
	const fy = y - iy;
	const ux = fx * fx * (3 - 2 * fx);
	const uy = fy * fy * (3 - 2 * fy);
	const a = hash2D(ix, iy, seed);
	const b = hash2D(ix + 1, iy, seed);
	const c = hash2D(ix, iy + 1, seed);
	const d = hash2D(ix + 1, iy + 1, seed);
	return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
function fbm2D(x, y, seed, octaves = 3) {
	let sum = 0;
	let amp = .5;
	let freq = 1;
	let norm = 0;
	for (let i = 0; i < octaves; i++) {
		sum += valueNoise2D(x * freq, y * freq, seed + i * 1013) * amp;
		norm += amp;
		amp *= .5;
		freq *= 2.03;
	}
	return sum / (norm || 1);
}
const SurvivalBiomes = {
	OCEAN: 0,
	BEACH: 1,
	MEADOW: 2,
	FOREST: 3,
	GRAVEYARD_STONE: 4,
	COBBLESTONE_ROAD: 5
};
/** Build a deterministic *Don't Starve* / *Graveyard Keeper* island chunk generator from a single integer seed. */
function createIslandBiomeGenerator(cfg) {
	const seed = cfg.seed | 0;
	const radius = Math.max(8, cfg.radiusTiles ?? 40);
	const scale = cfg.featureScale ?? .065;
	return (cx, cy, chunk) => {
		const cs = chunk.size;
		const baseTx = cx * cs;
		const baseTy = cy * cs;
		for (let ly = 0; ly < cs; ly++) {
			const ty = baseTy + ly;
			for (let lx = 0; lx < cs; lx++) {
				const tx = baseTx + lx;
				const idx = ly * cs + lx;
				const dist = Math.hypot(tx, ty) / radius;
				const elevation = fbm2D(tx * scale, ty * scale, seed, 3) - dist * dist * .62;
				const moisture = fbm2D((tx + 400) * scale * 1.3, (ty - 300) * scale * 1.3, seed ^ 0x5bd1e995, 2);
				const roadCenterY = Math.sin(tx * .11 + seed * .1) * 3.2;
				const onRoad = dist < .78 && elevation > .08 && Math.abs(ty - roadCenterY) <= 1.05;
				if (elevation < 0) {
					chunk.ground[idx] = SurvivalBiomes.OCEAN;
					chunk.flags[idx] = TileCellFlags.WATER;
				} else if (onRoad) {
					chunk.ground[idx] = SurvivalBiomes.COBBLESTONE_ROAD;
					chunk.flags[idx] = TileCellFlags.NONE;
				} else if (elevation < .065) {
					chunk.ground[idx] = SurvivalBiomes.BEACH;
					chunk.flags[idx] = TileCellFlags.NONE;
				} else if (moisture > .62 && elevation > .18) {
					chunk.ground[idx] = SurvivalBiomes.GRAVEYARD_STONE;
					chunk.flags[idx] = TileCellFlags.NONE;
				} else if (moisture > .42) {
					chunk.ground[idx] = SurvivalBiomes.FOREST;
					chunk.flags[idx] = TileCellFlags.NONE;
				} else {
					chunk.ground[idx] = SurvivalBiomes.MEADOW;
					chunk.flags[idx] = TileCellFlags.NONE;
				}
			}
		}
	};
}
/**
* Bake one or more 16-tile (`0..15`) organic Dual-Grid terrain layers onto a single crisp texture atlas!
* Uses smooth analytical quarter-circle / saddle SDF distance fields per pixel with edge-pixel extrusion
* (`extrude = 2` by default) so rotated 2.5D ground never bleeds neighbor cells under `FilterMode.LINEAR`.
*/
function bakeDualGridTileset(textureKey, tileSize, layers, createCanvasOrOpts, maybeOpts) {
	const createCanvasFn = typeof createCanvasOrOpts === "function" ? createCanvasOrOpts : maybeOpts?.createCanvas ?? createCanvasOrOpts?.createCanvas;
	const resolvedOpts = (typeof createCanvasOrOpts === "object" && createCanvasOrOpts !== null ? createCanvasOrOpts : maybeOpts) ?? {};
	const ts = Math.max(8, Math.round(tileSize));
	const extrude = Math.max(0, Math.round(resolvedOpts.extrude ?? 2));
	const filterMode = resolvedOpts.filterMode ?? FilterMode.NEAREST;
	const stride = ts + extrude * 2;
	const cols = 16;
	const rows = Math.max(1, layers.length);
	const w = cols * stride;
	const h = rows * stride;
	let canvas = null;
	let ctx = null;
	if (createCanvasFn) {
		canvas = createCanvasFn(w, h);
		ctx = canvas.getContext("2d");
	} else if (typeof document !== "undefined" && typeof document.createElement === "function") {
		const c = document.createElement("canvas");
		c.width = w;
		c.height = h;
		const c2d = c.getContext("2d");
		if (c2d) {
			canvas = c;
			ctx = c2d;
		}
	}
	const rgba = new Uint8ClampedArray(w * h * 4);
	for (let li = 0; li < layers.length; li++) {
		const layer = layers[li];
		const fr = layer.fillColor >> 16 & 255;
		const fg = layer.fillColor >> 8 & 255;
		const fb = layer.fillColor & 255;
		const er = layer.edgeColor >> 16 & 255;
		const eg = layer.edgeColor >> 8 & 255;
		const eb = layer.edgeColor & 255;
		const sp = layer.speckleColor ?? layer.edgeColor;
		const sr = sp >> 16 & 255;
		const sg = sp >> 8 & 255;
		const sb = sp & 255;
		for (let mask = 1; mask < 16; mask++) {
			const tl = mask & 8 ? 1 : 0;
			const tr = mask & 4 ? 1 : 0;
			const bl = mask & 2 ? 1 : 0;
			const br = mask & 1 ? 1 : 0;
			const ox = mask * stride + extrude;
			const oy = li * stride + extrude;
			for (let py = 0; py < ts; py++) {
				const v = (py + .5) / ts;
				for (let px = 0; px < ts; px++) {
					const u = (px + .5) / ts;
					const top = tl * (1 - u) + tr * u;
					const bot = bl * (1 - u) + br * u;
					let field = top * (1 - v) + bot * v;
					const borderSafeWobble = (hash2D(px + li * 31, py + mask * 17, 777) - .5) * .14 * (4 * u * (1 - u));
					field += borderSafeWobble * (4 * v * (1 - v));
					if (field < .46) continue;
					const pIdx = ((oy + py) * w + (ox + px)) * 4;
					const isEdge = mask !== 15 && field < .56;
					const grain = hash2D(px, py, li * 97 + mask * 13);
					if (isEdge) {
						rgba[pIdx] = er;
						rgba[pIdx + 1] = eg;
						rgba[pIdx + 2] = eb;
						rgba[pIdx + 3] = field < .5 ? 200 : 255;
					} else if (grain > .89) {
						rgba[pIdx] = sr;
						rgba[pIdx + 1] = sg;
						rgba[pIdx + 2] = sb;
						rgba[pIdx + 3] = 255;
					} else {
						rgba[pIdx] = fr;
						rgba[pIdx + 1] = fg;
						rgba[pIdx + 2] = fb;
						rgba[pIdx + 3] = 255;
					}
				}
			}
			if (extrude > 0) {
				const rowBytes = ts * 4;
				const topSrc = (oy * w + ox) * 4;
				const botSrc = ((oy + ts - 1) * w + ox) * 4;
				for (let e = 1; e <= extrude; e++) {
					rgba.set(rgba.subarray(topSrc, topSrc + rowBytes), ((oy - e) * w + ox) * 4);
					rgba.set(rgba.subarray(botSrc, botSrc + rowBytes), ((oy + ts - 1 + e) * w + ox) * 4);
				}
				for (let ry = oy - extrude; ry < oy + ts + extrude; ry++) {
					const leftSrc = (ry * w + ox) * 4;
					const rightSrc = (ry * w + ox + ts - 1) * 4;
					for (let e = 1; e <= extrude; e++) {
						const lDst = leftSrc - e * 4;
						rgba[lDst] = rgba[leftSrc];
						rgba[lDst + 1] = rgba[leftSrc + 1];
						rgba[lDst + 2] = rgba[leftSrc + 2];
						rgba[lDst + 3] = rgba[leftSrc + 3];
						const rDst = rightSrc + e * 4;
						rgba[rDst] = rgba[rightSrc];
						rgba[rDst + 1] = rgba[rightSrc + 1];
						rgba[rDst + 2] = rgba[rightSrc + 2];
						rgba[rDst + 3] = rgba[rightSrc + 3];
					}
				}
			}
		}
	}
	const has2dCanvas = Boolean(canvas && ctx);
	if (canvas && ctx) {
		ctx.clearRect(0, 0, w, h);
		const img = ctx.createImageData(w, h);
		img.data.set(rgba);
		ctx.putImageData(img, 0, 0);
	}
	const fallbackCanvas = canvas ?? {
		width: w,
		height: h,
		data: rgba,
		getContext: () => null
	};
	const frameRect = (layerIndex, mask) => ({
		x: (mask & 15) * stride + extrude,
		y: layerIndex * stride + extrude,
		width: ts,
		height: ts
	});
	return {
		textureKey,
		tileSize: ts,
		extrude,
		cellStride: stride,
		filterMode,
		width: w,
		height: h,
		rgba,
		canvas: fallbackCanvas,
		layers,
		frameName: (layerId, mask) => `${layerId}:${mask & 15}`,
		frameRect,
		registerOnScene(scene, opts) {
			const source = has2dCanvas ? fallbackCanvas : {
				width: w,
				height: h,
				data: rgba
			};
			const tex = scene.textures.addImage(textureKey, source, { filterMode: opts?.filterMode ?? filterMode });
			if (!tex) return;
			for (let li = 0; li < layers.length; li++) {
				const lid = layers[li].id;
				for (let mask = 0; mask < 16; mask++) {
					const r = frameRect(li, mask);
					tex.add(`${lid}:${mask}`, 0, r.x, r.y, r.width, r.height);
				}
			}
		}
	};
}
let nextTilemapMountSeq = 1;
/**
* Mount a `ChunkedTilemap` + `BakedDualGridAtlas` onto a Stage `Scene`.
* - By default (`chunkCache: true`) across WebGPU, WebGL2, and Canvas2D: pre-composites all Dual-Grid layers of each
*   chunk onto a cached chunk texture with a `2px` cross-chunk world-neighbor apron (`chunkApron: 2`), inheriting
*   `FilterMode.LINEAR` / `FilterMode.NEAREST` so rotated 2.5D ground has zero tile or chunk seams at ~12 quads/frame.
* - Pass `{ chunkCache: false }` to emit individual per-layer `BlitterObject` quads instead.
*/
function mountChunkedTilemap(scene, map, atlas, opts = {}) {
	const mountId = nextTilemapMountSeq++;
	const root = scene.add.container(0, 0);
	if (opts.depth !== void 0) root.setDepth(opts.depth);
	if (opts.trackId) root.trackId = opts.trackId;
	if (!scene.textures.exists(atlas.textureKey)) atlas.registerOnScene(scene, opts.filterMode !== void 0 ? { filterMode: opts.filterMode } : void 0);
	const resolvedTex = scene.textures.get(atlas.textureKey);
	if (!resolvedTex) throw new Error(`mountChunkedTilemap: missing atlas texture "${atlas.textureKey}"`);
	const layers = atlas.layers;
	const frameTable = layers.map((l) => {
		const arr = new Array(16);
		for (let m = 0; m < 16; m++) arr[m] = resolvedTex.get(`${l.id}:${m}`);
		return arr;
	});
	const doc = scene.doc ?? (typeof document !== "undefined" ? document : null);
	let canUseCanvas2d = false;
	if (doc && typeof doc.createElement === "function") {
		const probe = doc.createElement("canvas");
		canUseCanvas2d = Boolean(probe && typeof probe.getContext === "function" && probe.getContext("2d"));
	}
	const isCanvasRenderer = scene.renderer?.type === 1;
	const canCompositeRawRgba = !isCanvasRenderer && Boolean(atlas.rgba && atlas.width > 0 && atlas.height > 0);
	const useChunkCache = opts.chunkCache !== void 0 ? Boolean(opts.chunkCache && (canUseCanvas2d || canCompositeRawRgba)) : Boolean(canUseCanvas2d || canCompositeRawRgba);
	const chunkFilterMode = opts.filterMode ?? resolvedTex.source[0]?.filterMode ?? atlas.filterMode ?? FilterMode.NEAREST;
	const blitters = useChunkCache ? [] : layers.map((_, i) => {
		const b = scene.make.blitter(0, 0, atlas.textureKey);
		b.zIndex = i;
		root.add(b);
		return b;
	});
	const mountedChunks = /* @__PURE__ */ new Map();
	const margin = opts.marginChunks ?? 1;
	const ts = map.tileSize;
	const cs = map.chunkSize;
	const chunkPx = cs * ts;
	const halfTs = ts * .5;
	const apronPx = useChunkCache ? Math.max(0, Math.min(ts, Math.round(opts.chunkApron ?? 2))) : 0;
	const surfSize = chunkPx + apronPx * 2;
	const cutSize = isCanvasRenderer && apronPx >= 1 ? chunkPx + 1 : chunkPx;
	let totalBobs = 0;
	const tileSlices = useChunkCache && canUseCanvas2d ? layers.map(() => new Array(16)) : [];
	const getTileSlice = (li, mask, fr) => {
		const row = tileSlices[li];
		if (!row || !doc) return null;
		const cached = row[mask];
		if (cached !== void 0) return cached;
		const src = fr.source;
		const cw = fr.cutWidth;
		const ch = fr.cutHeight;
		if (!src || cw <= 0 || ch <= 0 || src.width * src.height <= Math.max(262144, cw * ch * 4)) {
			row[mask] = null;
			return null;
		}
		const sc = doc.createElement("canvas");
		sc.width = cw;
		sc.height = ch;
		const sctx = sc.getContext("2d");
		if (!sctx) {
			row[mask] = null;
			return null;
		}
		sctx.imageSmoothingEnabled = false;
		sctx.drawImage(src.image ?? atlas.canvas, fr.cutX, fr.cutY, cw, ch, 0, 0, cw, ch);
		row[mask] = sc;
		return sc;
	};
	const evictChunkEntry = (entry) => {
		if (entry.chunkImage) {
			entry.chunkImage.destroy();
			entry.chunkImage = void 0;
		}
		if (entry.chunkTexKey) {
			scene.textures.remove(entry.chunkTexKey);
			entry.chunkTexKey = void 0;
		}
		entry.chunkCanvas = void 0;
		entry.chunkRawSource = void 0;
	};
	const buildChunkBobs = (cx, cy, version, prev) => {
		const startVx = cx * cs;
		const startVy = cy * cs;
		if (useChunkCache) {
			const lyMin = apronPx > 0 ? -1 : 0;
			const lyMax = apronPx > 0 ? cs : cs - 1;
			const lxMin = apronPx > 0 ? -1 : 0;
			const lxMax = apronPx > 0 ? cs : cs - 1;
			let bobCount = 0;
			let chunkCanvas = prev?.chunkCanvas;
			let chunkRawSource = prev?.chunkRawSource;
			if (canUseCanvas2d && doc) {
				chunkCanvas = chunkCanvas ?? doc.createElement("canvas");
				if (chunkCanvas.width !== surfSize || chunkCanvas.height !== surfSize) {
					chunkCanvas.width = surfSize;
					chunkCanvas.height = surfSize;
				}
				const cctx = chunkCanvas.getContext("2d");
				if (cctx) {
					cctx.clearRect(0, 0, surfSize, surfSize);
					if (opts.baseColor !== void 0) {
						cctx.fillStyle = rgbToCss(opts.baseColor);
						cctx.fillRect(0, 0, surfSize, surfSize);
					}
					cctx.imageSmoothingEnabled = false;
					const fallbackSrcImg = resolvedTex.source[0]?.image ?? atlas.canvas;
					for (let ly = lyMin; ly <= lyMax; ly++) {
						const vy = startVy + ly;
						const dy = ly * ts + apronPx;
						for (let lx = lxMin; lx <= lxMax; lx++) {
							const vx = startVx + lx;
							const dx = lx * ts + apronPx;
							const isInterior = lx >= 0 && lx < cs && ly >= 0 && ly < cs;
							for (let li = 0; li < layers.length; li++) {
								const mask = map.sampleDualGridMask(vx, vy, layers[li].matches);
								if (mask === 0) continue;
								const fr = frameTable[li][mask];
								const tileSlice = getTileSlice(li, mask, fr);
								if (tileSlice) cctx.drawImage(tileSlice, 0, 0, fr.cutWidth, fr.cutHeight, dx, dy, ts, ts);
								else cctx.drawImage(fallbackSrcImg, fr.cutX, fr.cutY, fr.cutWidth, fr.cutHeight, dx, dy, ts, ts);
								if (isInterior) bobCount++;
							}
						}
					}
				}
			} else if (canCompositeRawRgba) {
				if (!chunkRawSource || chunkRawSource.width !== surfSize || chunkRawSource.height !== surfSize) chunkRawSource = {
					width: surfSize,
					height: surfSize,
					data: new Uint8Array(surfSize * surfSize * 4)
				};
				const dst = chunkRawSource.data;
				if (opts.baseColor !== void 0) {
					const br = opts.baseColor >> 16 & 255;
					const bg = opts.baseColor >> 8 & 255;
					const bb = opts.baseColor & 255;
					for (let p = 0; p < dst.length; p += 4) {
						dst[p] = br;
						dst[p + 1] = bg;
						dst[p + 2] = bb;
						dst[p + 3] = 255;
					}
				} else dst.fill(0);
				const srcData = atlas.rgba;
				const srcW = atlas.width;
				for (let ly = lyMin; ly <= lyMax; ly++) {
					const vy = startVy + ly;
					const dy = ly * ts + apronPx;
					const pyStart = dy < 0 ? -dy : 0;
					const pyEnd = dy + ts > surfSize ? surfSize - dy : ts;
					if (pyStart >= pyEnd) continue;
					for (let lx = lxMin; lx <= lxMax; lx++) {
						const vx = startVx + lx;
						const dx = lx * ts + apronPx;
						const pxStart = dx < 0 ? -dx : 0;
						const pxEnd = dx + ts > surfSize ? surfSize - dx : ts;
						if (pxStart >= pxEnd) continue;
						const isInterior = lx >= 0 && lx < cs && ly >= 0 && ly < cs;
						for (let li = 0; li < layers.length; li++) {
							const mask = map.sampleDualGridMask(vx, vy, layers[li].matches);
							if (mask === 0) continue;
							const fr = frameTable[li][mask];
							const cutX = fr.cutX | 0;
							const cutY = fr.cutY | 0;
							for (let py = pyStart; py < pyEnd; py++) {
								let sOff = ((cutY + py) * srcW + cutX + pxStart) * 4;
								let dOff = ((dy + py) * surfSize + dx + pxStart) * 4;
								for (let px = pxStart; px < pxEnd; px++, sOff += 4, dOff += 4) {
									const sa = srcData[sOff + 3];
									if (sa === 0) continue;
									if (sa === 255 || dst[dOff + 3] === 0) {
										dst[dOff] = srcData[sOff];
										dst[dOff + 1] = srcData[sOff + 1];
										dst[dOff + 2] = srcData[sOff + 2];
										dst[dOff + 3] = sa;
									} else {
										const inv = 255 - sa;
										dst[dOff] = (srcData[sOff] * sa + dst[dOff] * inv + 127) / 255;
										dst[dOff + 1] = (srcData[sOff + 1] * sa + dst[dOff + 1] * inv + 127) / 255;
										dst[dOff + 2] = (srcData[sOff + 2] * sa + dst[dOff + 2] * inv + 127) / 255;
										dst[dOff + 3] = sa + (dst[dOff + 3] * inv + 127) / 255;
									}
								}
							}
							if (isInterior) bobCount++;
						}
					}
				}
			}
			const texKey = prev?.chunkTexKey ?? `__stage_tchunk_${mountId}_${cx}_${cy}`;
			const texSource = chunkCanvas ?? chunkRawSource;
			let chunkImage = prev?.chunkImage;
			if (!prev?.chunkTexKey || !scene.textures.exists(texKey)) {
				const ctex = scene.textures.addImage(texKey, texSource, { filterMode: chunkFilterMode });
				if (ctex && apronPx > 0) ctex.add("interior", 0, apronPx, apronPx, cutSize, cutSize);
			} else scene.textures.get(texKey).source[0]?.update();
			if (!chunkImage) {
				chunkImage = scene.make.image(cx * chunkPx - halfTs, cy * chunkPx - halfTs, texKey, apronPx > 0 ? "interior" : void 0);
				chunkImage.setOrigin(0, 0);
				root.add(chunkImage);
			}
			chunkImage.visible = bobCount > 0 || opts.baseColor !== void 0;
			return {
				version,
				bobsByLayer: [],
				bobCount,
				chunkTexKey: texKey,
				chunkCanvas,
				chunkRawSource,
				chunkImage
			};
		}
		const bobsByLayer = layers.map(() => []);
		let bobCount = 0;
		for (let ly = 0; ly < cs; ly++) {
			const vy = startVy + ly;
			const wy = vy * ts - halfTs;
			for (let lx = 0; lx < cs; lx++) {
				const vx = startVx + lx;
				const wx = vx * ts - halfTs;
				for (let li = 0; li < layers.length; li++) {
					const mask = map.sampleDualGridMask(vx, vy, layers[li].matches);
					if (mask === 0) continue;
					bobsByLayer[li].push({
						x: wx,
						y: wy,
						visible: true,
						alpha: 1,
						frame: frameTable[li][mask]
					});
					bobCount++;
				}
			}
		}
		return {
			version,
			bobsByLayer,
			bobCount
		};
	};
	return {
		container: root,
		blitters,
		get activeChunkCount() {
			return mountedChunks.size;
		},
		get activeBobCount() {
			return totalBobs;
		},
		update(bounds) {
			this.syncViewport(bounds.left, bounds.top, bounds.width, bounds.height);
		},
		syncViewport(viewLeft, viewTop, viewWidth, viewHeight) {
			const minCx = Math.floor(viewLeft / chunkPx) - margin;
			const maxCx = Math.floor((viewLeft + viewWidth) / chunkPx) + margin;
			const minCy = Math.floor(viewTop / chunkPx) - margin;
			const maxCy = Math.floor((viewTop + viewHeight) / chunkPx) + margin;
			let changed = false;
			for (const [key, entry] of mountedChunks.entries()) {
				const cx = unpackChunkX(key);
				const cy = unpackChunkY(key);
				if (cx < minCx || cx > maxCx || cy < minCy || cy > maxCy) {
					evictChunkEntry(entry);
					mountedChunks.delete(key);
					changed = true;
				}
			}
			for (let cy = minCy; cy <= maxCy; cy++) for (let cx = minCx; cx <= maxCx; cx++) {
				const ch = map.getOrCreateChunk(cx, cy);
				const key = packChunkKey(cx, cy);
				const prev = mountedChunks.get(key);
				if (prev && prev.version === ch.version) continue;
				mountedChunks.set(key, buildChunkBobs(cx, cy, ch.version, prev));
				changed = true;
			}
			if (changed) {
				totalBobs = 0;
				if (useChunkCache) for (const entry of mountedChunks.values()) totalBobs += entry.bobCount;
				else for (let li = 0; li < layers.length; li++) {
					const dst = blitters[li].children.list;
					dst.length = 0;
					for (const entry of mountedChunks.values()) {
						const src = entry.bobsByLayer[li];
						for (let k = 0; k < src.length; k++) dst.push(src[k]);
						totalBobs += src.length;
					}
				}
			}
		},
		destroy() {
			for (const entry of mountedChunks.values()) evictChunkEntry(entry);
			mountedChunks.clear();
			totalBobs = 0;
			root.destroy();
		}
	};
}
export { ChunkedTilemap, SurvivalBiomes, TileCellFlags, bakeDualGridTileset, computeBlob47Index, computeDualGridMask, createIslandBiomeGenerator, fbm2D, floorDiv, hash2D, mountChunkedTilemap, packChunkKey, positiveMod, unpackChunkX, unpackChunkY, valueNoise2D };
