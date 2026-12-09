import { a as EventEmitter, h as packColorAbgr, m as createMatrix2D, o as FilterMode, p as WHITE_RGB, r as BlendModes, u as TintModes } from "./types-CXsCvp1p.js";
import { i as Camera, n as registerWebGpuRenderer, r as Renderer2D } from "./webgpu-registry-OBhbAGY3.js";
// src/renderer-webgpu.ts
const GPUShaderStage_VERTEX = 1;
const GPUShaderStage_FRAGMENT = 2;
const GPUMapMode_READ = 1;
/**
* Asynchronously acquire a browser `GPUDevice` + configured `GPUCanvasContext` ready for `new Game({ gpu, canvas })`.
* Most callers should simply call `await createGame({ parent: '#app', width, height, scene })` instead.
* Returns `null` cleanly when WebGPU is unsupported on the current browser/OS.
*/
async function requestWebGpuDevice(canvas, options = {}) {
	const nav = typeof navigator !== "undefined" ? navigator : null;
	if (!nav?.gpu || typeof nav.gpu.requestAdapter !== "function") return null;
	try {
		const adapter = await nav.gpu.requestAdapter({ powerPreference: options.powerPreference ?? "high-performance" });
		if (!adapter) return null;
		const device = await adapter.requestDevice();
		const ctx = canvas.getContext("webgpu");
		if (!ctx) return null;
		const format = typeof nav.gpu.getPreferredCanvasFormat === "function" ? nav.gpu.getPreferredCanvasFormat() : "bgra8unorm";
		ctx.configure({
			device,
			format,
			alphaMode: options.transparent ? "premultiplied" : "opaque"
		});
		return {
			device,
			context: ctx,
			format
		};
	} catch {
		return null;
	}
}
const UNPREMUL_RECIP_LUT = /* @__PURE__ */ (() => {
	const lut = /* @__PURE__ */ new Uint32Array(256);
	for (let a = 1; a < 256; a++) lut[a] = Math.round(0xff0000 / a);
	return lut;
})();
/**
* Convert premultiplied-alpha `RGBA8888` pixels (`rgb = straight * a / 255`) into W3C straight-alpha `RGBA8888`
* in place using a 16.16 fixed-point reciprocal LUT, preventing `alpha^2` dark-halo fringing when exporting
* transparent WebGPU / WebGL2 frames to PNG, `yuva420p` WebM, or `ffmpeg` `overlay` pipelines.
*/
function unpremultiplyRgbaInPlace(rgba) {
	const len = rgba.length & -4;
	for (let i = 0; i < len; i += 4) {
		const a = rgba[i + 3];
		if (a === 255) continue;
		if (a === 0) {
			rgba[i] = 0;
			rgba[i + 1] = 0;
			rgba[i + 2] = 0;
			continue;
		}
		const inv = UNPREMUL_RECIP_LUT[a];
		const r = rgba[i] * inv + 32768 >>> 16;
		const g = rgba[i + 1] * inv + 32768 >>> 16;
		const b = rgba[i + 2] * inv + 32768 >>> 16;
		rgba[i] = r > 255 ? 255 : r;
		rgba[i + 1] = g > 255 ? 255 : g;
		rgba[i + 2] = b > 255 ? 255 : b;
	}
	return rgba;
}
const INITIAL_VERTS = 65536;
const INITIAL_INDICES = 98304;
const VERT_FLOATS = 6;
const VERT_STRIDE = 24;
const INITIAL_SDF_PANELS = 16384;
const SDF_FLOATS = 16;
const SDF_STRIDE = 64;
const WGSL_BATCH_SRC = `
struct Globals {
  resolution: vec2<f32>,
  _pad: vec2<f32>,
};
@group(0) @binding(0) var<uniform> uGlobals: Globals;
@group(0) @binding(1) var uSampler: sampler;
@group(0) @binding(2) var uTex: texture_2d<f32>;

struct VsIn {
  @location(0) pos: vec2<f32>,
  @location(1) uv: vec2<f32>,
  @location(2) color: u32,
  @location(3) mode: f32,
};

struct VsOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) uv: vec2<f32>,
  @location(1) color: vec4<f32>,
  @location(2) mode: f32,
};

fn unpackAbgr(c: u32) -> vec4<f32> {
  return vec4<f32>(
    f32(c & 255u) / 255.0,
    f32((c >> 8u) & 255u) / 255.0,
    f32((c >> 16u) & 255u) / 255.0,
    f32((c >> 24u) & 255u) / 255.0,
  );
}

@vertex
fn vsMain(in: VsIn) -> VsOut {
  var out: VsOut;
  let clip = (in.pos / uGlobals.resolution) * 2.0 - 1.0;
  out.pos = vec4<f32>(clip.x, -clip.y, 0.0, 1.0);
  out.uv = in.uv;
  out.color = unpackAbgr(in.color);
  out.mode = in.mode;
  return out;
}

@fragment
fn fsMain(in: VsOut) -> @location(0) vec4<f32> {
  let tex = textureSample(uTex, uSampler, in.uv);
  if (in.mode > 1.5) {
    return vec4<f32>(in.color.rgb * in.color.a, in.color.a);
  }
  if (in.mode > 0.5) {
    let a = tex.a * in.color.a;
    return vec4<f32>(in.color.rgb * a, a);
  }
  return vec4<f32>(tex.rgb * in.color.rgb * in.color.a, tex.a * in.color.a);
}
`;
const WGSL_SDF_SRC = `
struct Globals {
  resolution: vec2<f32>,
  _pad: vec2<f32>,
};
@group(0) @binding(0) var<uniform> uGlobals: Globals;

struct SdfIn {
  @location(0) corner: vec2<f32>,
  @location(1) mat: vec4<f32>,
  @location(2) transSize: vec4<f32>,
  @location(3) radii: vec4<f32>,
  @location(4) style: vec4<f32>, // borderW, pixelStep, fillAbgrBits, borderAbgrBits
};

struct SdfOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) localPos: vec2<f32>,
  @location(1) halfSize: vec2<f32>,
  @location(2) radii: vec4<f32>,
  @location(3) borderW: f32,
  @location(4) pixelStep: f32,
  @location(5) fillCol: vec4<f32>,
  @location(6) borderCol: vec4<f32>,
};

fn unpackAbgrBits(bits: f32) -> vec4<f32> {
  let c = bitcast<u32>(bits);
  return vec4<f32>(
    f32(c & 255u) / 255.0,
    f32((c >> 8u) & 255u) / 255.0,
    f32((c >> 16u) & 255u) / 255.0,
    f32((c >> 24u) & 255u) / 255.0,
  );
}

@vertex
fn vsSdf(in: SdfIn) -> SdfOut {
  var out: SdfOut;
  let w = in.transSize.z;
  let h = in.transSize.w;
  let lx = in.corner.x * w;
  let ly = in.corner.y * h;
  let sx = in.mat.x * lx + in.mat.z * ly + in.transSize.x;
  let sy = in.mat.y * lx + in.mat.w * ly + in.transSize.y;
  let clip = (vec2<f32>(sx, sy) / uGlobals.resolution) * 2.0 - 1.0;
  out.pos = vec4<f32>(clip.x, -clip.y, 0.0, 1.0);
  out.halfSize = vec2<f32>(w * 0.5, h * 0.5);
  out.localPos = vec2<f32>(lx, ly) - out.halfSize;
  out.radii = in.radii;
  out.borderW = in.style.x;
  out.pixelStep = in.style.y;
  out.fillCol = unpackAbgrBits(in.style.z);
  out.borderCol = unpackAbgrBits(in.style.w);
  return out;
}

fn sdRoundBox(p: vec2<f32>, b: vec2<f32>, r: vec4<f32>) -> f32 {
  var rx: f32;
  if (p.x > 0.0) {
    rx = select(r.y, r.z, p.y > 0.0); // tr (y<0), br (y>0)
  } else {
    rx = select(r.x, r.w, p.y > 0.0); // tl (y<0), bl (y>0)
  }
  let q = abs(p) - b + vec2<f32>(rx, rx);
  return min(max(q.x, q.y), 0.0) + length(max(q, vec2<f32>(0.0, 0.0))) - rx;
}

@fragment
fn fsSdf(in: SdfOut) -> @location(0) vec4<f32> {
  var p = in.localPos;
  let stepPx = in.pixelStep;
  if (stepPx >= 1.0) {
    p = (floor((p + in.halfSize) / stepPx) + 0.5) * stepPx - in.halfSize;
  }
  let d = sdRoundBox(p, in.halfSize, in.radii);
  let aa = select(0.75, 0.02, stepPx >= 1.0);
  let outerMask = 1.0 - smoothstep(-aa, aa, d);
  if (outerMask <= 0.001) {
    discard;
  }
  if (in.borderW > 0.0 && in.borderCol.a > 0.0) {
    let innerMask = 1.0 - smoothstep(-aa, aa, d + in.borderW);
    let bFactor = clamp(outerMask - innerMask, 0.0, 1.0);
    let fCol = vec4<f32>(in.fillCol.rgb * in.fillCol.a, in.fillCol.a) * innerMask;
    let bCol = vec4<f32>(in.borderCol.rgb * in.borderCol.a, in.borderCol.a) * bFactor;
    return fCol + bCol;
  }
  let a = in.fillCol.a * outerMask;
  return vec4<f32>(in.fillCol.rgb * a, a);
}
`;
function blendTargetState(format, mode) {
	if (mode === BlendModes.ADD) return {
		format,
		blend: {
			color: {
				srcFactor: "one",
				dstFactor: "one",
				operation: "add"
			},
			alpha: {
				srcFactor: "one",
				dstFactor: "one",
				operation: "add"
			}
		}
	};
	if (mode === BlendModes.MULTIPLY) return {
		format,
		blend: {
			color: {
				srcFactor: "dst",
				dstFactor: "one-minus-src-alpha",
				operation: "add"
			},
			alpha: {
				srcFactor: "one",
				dstFactor: "one-minus-src-alpha",
				operation: "add"
			}
		}
	};
	if (mode === BlendModes.SCREEN) return {
		format,
		blend: {
			color: {
				srcFactor: "one",
				dstFactor: "one-minus-src",
				operation: "add"
			},
			alpha: {
				srcFactor: "one",
				dstFactor: "one-minus-src-alpha",
				operation: "add"
			}
		}
	};
	return {
		format,
		blend: {
			color: {
				srcFactor: "one",
				dstFactor: "one-minus-src-alpha",
				operation: "add"
			},
			alpha: {
				srcFactor: "one",
				dstFactor: "one-minus-src-alpha",
				operation: "add"
			}
		}
	};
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
var RendererWebGpu = class extends EventEmitter {
	type = 3;
	isWebGL2 = false;
	isWebGPU = true;
	gl = null;
	contextLost = false;
	maxTextures = 16;
	canvas;
	device;
	gpuContext;
	format;
	transparent;
	width;
	height;
	lastPassTransparent = false;
	offscreenTex = null;
	offscreenView = null;
	offscreenW = 0;
	offscreenH = 0;
	readbackBuf = null;
	readbackCap = 0;
	readbackBytesPerRow = 0;
	uploadStaging = /* @__PURE__ */ new Uint8Array(0);
	uploadScratchCanvas = null;
	uploadScratchCtx = null;
	globalsBuf;
	vbo;
	ibo;
	sdfCornerVbo;
	sdfInstVbo;
	sdfQuadIbo;
	samplerLinear;
	samplerNearest;
	samplerLinearRepeat;
	samplerNearestRepeat;
	batchBgl;
	sdfBgl;
	sdfBindGroup;
	batchMod;
	batchLayout;
	sdfMod;
	sdfLayout;
	batchPipelines = /* @__PURE__ */ new Map();
	sdfPipelines = /* @__PURE__ */ new Map();
	texCache = /* @__PURE__ */ new WeakMap();
	dummyEntry;
	vertCap = INITIAL_VERTS;
	indexCap = INITIAL_INDICES;
	vertRaw = new ArrayBuffer(INITIAL_VERTS * VERT_STRIDE);
	f32 = new Float32Array(this.vertRaw);
	u32 = new Uint32Array(this.vertRaw);
	indices = new Uint32Array(INITIAL_INDICES);
	sdfCap = INITIAL_SDF_PANELS;
	sdfRaw = new ArrayBuffer(INITIAL_SDF_PANELS * SDF_STRIDE);
	sdfF32 = new Float32Array(this.sdfRaw);
	sdfU32 = new Uint32Array(this.sdfRaw);
	vertCount = 0;
	indexCount = 0;
	cmdStartIndex = 0;
	sdfCount = 0;
	sdfCmdStart = 0;
	curTargetW = 1;
	curTargetH = 1;
	curBlend = BlendModes.NORMAL;
	curBindGroup = null;
	cmds = [];
	scissorStack = [];
	matPool = [];
	sfMat = createMatrix2D();
	maskWorldMat = createMatrix2D();
	lastStats = {
		drawCalls: 0,
		flushes: 0,
		quads: 0,
		tris: 0,
		culled: 0,
		texBinds: 0,
		batchMaxUnits: 1,
		sdfPanels: 0,
		sdfDraws: 0,
		msdfIcons: 0,
		msdfDraws: 0,
		pixelAaIcons: 0,
		pixelAaDraws: 0
	};
	constructor(canvas, width, height, opts) {
		super();
		this.canvas = canvas;
		this.width = Math.max(1, Math.round(width));
		this.height = Math.max(1, Math.round(height));
		this.device = opts.device;
		const ctx = opts.context !== void 0 ? opts.context : canvas?.getContext?.("webgpu") ?? null;
		const format = opts.format ?? (ctx ? "bgra8unorm" : "rgba8unorm");
		this.format = format;
		this.transparent = Boolean(opts.transparent);
		this.lastPassTransparent = this.transparent;
		this.gpuContext = ctx;
		if (ctx) ctx.configure({
			device: this.device,
			format,
			alphaMode: opts.transparent ? "premultiplied" : "opaque"
		});
		for (let i = 0; i < 32; i++) this.matPool.push(createMatrix2D());
		const dev = this.device;
		this.globalsBuf = dev.createBuffer({
			size: 16,
			usage: 72
		});
		this.vbo = dev.createBuffer({
			size: this.vertRaw.byteLength,
			usage: 40
		});
		this.ibo = dev.createBuffer({
			size: this.indices.byteLength,
			usage: 24
		});
		this.sdfCornerVbo = dev.createBuffer({
			size: 32,
			usage: 40
		});
		dev.queue.writeBuffer(this.sdfCornerVbo, 0, new Float32Array([
			0,
			0,
			1,
			0,
			1,
			1,
			0,
			1
		]));
		this.sdfQuadIbo = dev.createBuffer({
			size: 16,
			usage: 24
		});
		dev.queue.writeBuffer(this.sdfQuadIbo, 0, new Uint16Array([
			0,
			1,
			2,
			0,
			2,
			3,
			0,
			0
		]));
		this.sdfInstVbo = dev.createBuffer({
			size: this.sdfRaw.byteLength,
			usage: 40
		});
		this.samplerLinear = dev.createSampler({
			magFilter: "linear",
			minFilter: "linear"
		});
		this.samplerNearest = dev.createSampler({
			magFilter: "nearest",
			minFilter: "nearest"
		});
		this.samplerLinearRepeat = dev.createSampler({
			magFilter: "linear",
			minFilter: "linear",
			addressModeU: "repeat",
			addressModeV: "repeat"
		});
		this.samplerNearestRepeat = dev.createSampler({
			magFilter: "nearest",
			minFilter: "nearest",
			addressModeU: "repeat",
			addressModeV: "repeat"
		});
		this.batchBgl = dev.createBindGroupLayout({ entries: [
			{
				binding: 0,
				visibility: GPUShaderStage_VERTEX,
				buffer: { type: "uniform" }
			},
			{
				binding: 1,
				visibility: GPUShaderStage_FRAGMENT,
				sampler: { type: "filtering" }
			},
			{
				binding: 2,
				visibility: GPUShaderStage_FRAGMENT,
				texture: { sampleType: "float" }
			}
		] });
		this.sdfBgl = dev.createBindGroupLayout({ entries: [{
			binding: 0,
			visibility: GPUShaderStage_VERTEX,
			buffer: { type: "uniform" }
		}] });
		this.sdfBindGroup = dev.createBindGroup({
			layout: this.sdfBgl,
			entries: [{
				binding: 0,
				resource: { buffer: this.globalsBuf }
			}]
		});
		this.batchMod = dev.createShaderModule({ code: WGSL_BATCH_SRC });
		this.batchLayout = dev.createPipelineLayout({ bindGroupLayouts: [this.batchBgl] });
		this.sdfMod = dev.createShaderModule({ code: WGSL_SDF_SRC });
		this.sdfLayout = dev.createPipelineLayout({ bindGroupLayouts: [this.sdfBgl] });
		for (const mode of [
			BlendModes.NORMAL,
			BlendModes.ADD,
			BlendModes.MULTIPLY,
			BlendModes.SCREEN
		]) {
			this.getBatchPipeline(format, mode);
			this.getSdfPipeline(format, mode);
		}
		const dummyTex = dev.createTexture({
			size: [
				1,
				1,
				1
			],
			format: "rgba8unorm",
			usage: 6
		});
		if (typeof dev.queue.writeTexture === "function") dev.queue.writeTexture({ texture: dummyTex }, new Uint8Array([
			255,
			255,
			255,
			255
		]), {
			offset: 0,
			bytesPerRow: 4,
			rowsPerImage: 1
		}, [
			1,
			1,
			1
		]);
		const dummyView = dummyTex.createView();
		this.dummyEntry = {
			tex: dummyTex,
			view: dummyView,
			width: 1,
			height: 1,
			bindGroupLinear: this.makeBatchBindGroup(dummyView, this.samplerLinear),
			bindGroupNearest: this.makeBatchBindGroup(dummyView, this.samplerNearest)
		};
	}
	getBatchPipeline(targetFormat, mode) {
		const key = `${targetFormat}:${mode}`;
		let p = this.batchPipelines.get(key);
		if (p) return p;
		p = this.device.createRenderPipeline({
			layout: this.batchLayout,
			vertex: {
				module: this.batchMod,
				entryPoint: "vsMain",
				buffers: [{
					arrayStride: VERT_STRIDE,
					attributes: [
						{
							shaderLocation: 0,
							offset: 0,
							format: "float32x2"
						},
						{
							shaderLocation: 1,
							offset: 8,
							format: "float32x2"
						},
						{
							shaderLocation: 2,
							offset: 16,
							format: "uint32"
						},
						{
							shaderLocation: 3,
							offset: 20,
							format: "float32"
						}
					]
				}]
			},
			fragment: {
				module: this.batchMod,
				entryPoint: "fsMain",
				targets: [blendTargetState(targetFormat, mode)]
			},
			primitive: { topology: "triangle-list" }
		});
		this.batchPipelines.set(key, p);
		return p;
	}
	getSdfPipeline(targetFormat, mode) {
		const key = `${targetFormat}:${mode}`;
		let p = this.sdfPipelines.get(key);
		if (p) return p;
		p = this.device.createRenderPipeline({
			layout: this.sdfLayout,
			vertex: {
				module: this.sdfMod,
				entryPoint: "vsSdf",
				buffers: [{
					arrayStride: 8,
					stepMode: "vertex",
					attributes: [{
						shaderLocation: 0,
						offset: 0,
						format: "float32x2"
					}]
				}, {
					arrayStride: SDF_STRIDE,
					stepMode: "instance",
					attributes: [
						{
							shaderLocation: 1,
							offset: 0,
							format: "float32x4"
						},
						{
							shaderLocation: 2,
							offset: 16,
							format: "float32x4"
						},
						{
							shaderLocation: 3,
							offset: 32,
							format: "float32x4"
						},
						{
							shaderLocation: 4,
							offset: 48,
							format: "float32x4"
						}
					]
				}]
			},
			fragment: {
				module: this.sdfMod,
				entryPoint: "fsSdf",
				targets: [blendTargetState(targetFormat, mode)]
			},
			primitive: { topology: "triangle-list" }
		});
		this.sdfPipelines.set(key, p);
		return p;
	}
	ensureBatchCapacity(extraVerts, extraIndices) {
		if (this.vertCount + extraVerts > this.vertCap) {
			let nextCap = this.vertCap;
			while (nextCap < this.vertCount + extraVerts) nextCap *= 2;
			const nextRaw = new ArrayBuffer(nextCap * VERT_STRIDE);
			const nextF32 = new Float32Array(nextRaw);
			nextF32.set(this.f32.subarray(0, this.vertCount * VERT_FLOATS));
			this.vertCap = nextCap;
			this.vertRaw = nextRaw;
			this.f32 = nextF32;
			this.u32 = new Uint32Array(nextRaw);
			try {
				this.vbo?.destroy?.();
			} catch {}
			this.vbo = this.device.createBuffer({
				size: nextRaw.byteLength,
				usage: 40
			});
		}
		if (this.indexCount + extraIndices > this.indexCap) {
			let nextCap = this.indexCap;
			while (nextCap < this.indexCount + extraIndices) nextCap *= 2;
			const nextInd = new Uint32Array(nextCap);
			nextInd.set(this.indices.subarray(0, this.indexCount));
			this.indexCap = nextCap;
			this.indices = nextInd;
			try {
				this.ibo?.destroy?.();
			} catch {}
			this.ibo = this.device.createBuffer({
				size: nextInd.byteLength,
				usage: 24
			});
		}
	}
	ensureSdfCapacity(extraInstances) {
		if (this.sdfCount + extraInstances <= this.sdfCap) return;
		let nextCap = this.sdfCap;
		while (nextCap < this.sdfCount + extraInstances) nextCap *= 2;
		const nextRaw = new ArrayBuffer(nextCap * SDF_STRIDE);
		const nextF32 = new Float32Array(nextRaw);
		nextF32.set(this.sdfF32.subarray(0, this.sdfCount * SDF_FLOATS));
		this.sdfCap = nextCap;
		this.sdfRaw = nextRaw;
		this.sdfF32 = nextF32;
		this.sdfU32 = new Uint32Array(nextRaw);
		try {
			this.sdfInstVbo?.destroy?.();
		} catch {}
		this.sdfInstVbo = this.device.createBuffer({
			size: nextRaw.byteLength,
			usage: 40
		});
	}
	makeBatchBindGroup(view, sampler) {
		return this.device.createBindGroup({
			layout: this.batchBgl,
			entries: [
				{
					binding: 0,
					resource: { buffer: this.globalsBuf }
				},
				{
					binding: 1,
					resource: sampler
				},
				{
					binding: 2,
					resource: view
				}
			]
		});
	}
	stats() {
		return { ...this.lastStats };
	}
	resize(width, height) {
		const w = Math.max(1, Math.round(width));
		const h = Math.max(1, Math.round(height));
		this.width = w;
		this.height = h;
		if (this.canvas) {
			this.canvas.width = w;
			this.canvas.height = h;
		}
	}
	ensureOffscreenTarget() {
		if (this.offscreenTex && this.offscreenW === this.width && this.offscreenH === this.height) return this.offscreenView;
		try {
			this.offscreenTex?.destroy?.();
		} catch {}
		this.offscreenW = this.width;
		this.offscreenH = this.height;
		this.offscreenTex = this.device.createTexture({
			size: [
				this.width,
				this.height,
				1
			],
			format: this.format,
			usage: 21
		});
		this.offscreenView = this.offscreenTex.createView();
		return this.offscreenView;
	}
	extractAndUploadTexture(tex, image, w, h, premultiply = true) {
		if (this.gpuContext !== null && typeof this.device.queue.copyExternalImageToTexture === "function") try {
			this.device.queue.copyExternalImageToTexture({ source: image }, {
				texture: tex,
				premultipliedAlpha: premultiply
			}, [w, h]);
			return;
		} catch {}
		if (typeof this.device.queue.writeTexture !== "function") {
			if (typeof this.device.queue.copyExternalImageToTexture === "function") this.device.queue.copyExternalImageToTexture({ source: image }, {
				texture: tex,
				premultipliedAlpha: premultiply
			}, [w, h]);
			return;
		}
		let rawPixels = null;
		if (image.data && (image.data instanceof Uint8Array || image.data instanceof Uint8ClampedArray)) rawPixels = image.data;
		else if (typeof image.getContext === "function") {
			const c2d = image.getContext("2d");
			if (c2d && typeof c2d.getImageData === "function") rawPixels = c2d.getImageData(0, 0, w, h).data;
		}
		if (!rawPixels) {
			const doc = this.canvas?.ownerDocument ?? (typeof document !== "undefined" ? document : null);
			if (doc) {
				if (!this.uploadScratchCanvas) {
					this.uploadScratchCanvas = doc.createElement("canvas");
					this.uploadScratchCtx = this.uploadScratchCanvas.getContext("2d");
				}
				if (this.uploadScratchCanvas && this.uploadScratchCtx) {
					if (this.uploadScratchCanvas.width < w || this.uploadScratchCanvas.height < h) {
						this.uploadScratchCanvas.width = Math.max(this.uploadScratchCanvas.width, w);
						this.uploadScratchCanvas.height = Math.max(this.uploadScratchCanvas.height, h);
					}
					this.uploadScratchCtx.clearRect(0, 0, w, h);
					this.uploadScratchCtx.drawImage(image, 0, 0, w, h);
					rawPixels = this.uploadScratchCtx.getImageData(0, 0, w, h).data;
				}
			}
		}
		if (!rawPixels) return;
		const rowBytes = w * 4;
		const alignedRow = rowBytes + 255 & -256;
		const totalBytes = alignedRow * h;
		if (this.uploadStaging.byteLength < totalBytes) this.uploadStaging = new Uint8Array(totalBytes);
		const dst = this.uploadStaging;
		for (let y = 0; y < h; y++) {
			const srcRowOff = y * rowBytes;
			const dstRowOff = y * alignedRow;
			if (premultiply) for (let x = 0; x < rowBytes; x += 4) {
				const s = srcRowOff + x;
				const d = dstRowOff + x;
				const a = rawPixels[s + 3];
				if (a === 255) {
					dst[d] = rawPixels[s];
					dst[d + 1] = rawPixels[s + 1];
					dst[d + 2] = rawPixels[s + 2];
					dst[d + 3] = 255;
				} else if (a === 0) {
					dst[d] = 0;
					dst[d + 1] = 0;
					dst[d + 2] = 0;
					dst[d + 3] = 0;
				} else {
					dst[d] = (rawPixels[s] * a + 127) / 255 | 0;
					dst[d + 1] = (rawPixels[s + 1] * a + 127) / 255 | 0;
					dst[d + 2] = (rawPixels[s + 2] * a + 127) / 255 | 0;
					dst[d + 3] = a;
				}
			}
			else dst.set(rawPixels.subarray(srcRowOff, srcRowOff + rowBytes), dstRowOff);
		}
		this.device.queue.writeTexture({ texture: tex }, dst.subarray(0, totalBytes), {
			offset: 0,
			bytesPerRow: alignedRow,
			rowsPerImage: h
		}, [
			w,
			h,
			1
		]);
	}
	ensureGpuTexture(keyObj, image, w, h, nearest, dirty, premultiply = true, isRenderTarget = false) {
		if (w <= 0 || h <= 0 || !image && !isRenderTarget) return null;
		let entry = this.texCache.get(keyObj);
		if (!entry || entry.width !== w || entry.height !== h) {
			try {
				entry?.tex?.destroy?.();
			} catch {}
			const tex = this.device.createTexture({
				size: [
					w,
					h,
					1
				],
				format: "rgba8unorm",
				usage: 23
			});
			const view = tex.createView();
			entry = {
				tex,
				view,
				width: w,
				height: h,
				bindGroupLinear: this.makeBatchBindGroup(view, this.samplerLinear),
				bindGroupNearest: this.makeBatchBindGroup(view, this.samplerNearest)
			};
			this.texCache.set(keyObj, entry);
			dirty = !isRenderTarget;
		}
		if (dirty && entry && !isRenderTarget) this.extractAndUploadTexture(entry.tex, image, w, h, premultiply);
		return nearest ? entry.bindGroupNearest : entry.bindGroupLinear;
	}
	ensureSourceBindGroup(src, repeat = false) {
		const nearest = src.filterMode === FilterMode.NEAREST;
		const bg = this.ensureGpuTexture(src, src.image, src.width, src.height, nearest, src.dirty, src.premultiplyAlpha, src.isRenderTarget);
		src.dirty = false;
		if (!repeat || !bg) return bg;
		const entry = this.texCache.get(src);
		if (!entry) return bg;
		if (nearest) {
			if (!entry.bindGroupNearestRepeat) entry.bindGroupNearestRepeat = this.makeBatchBindGroup(entry.view, this.samplerNearestRepeat);
			return entry.bindGroupNearestRepeat;
		}
		if (!entry.bindGroupLinearRepeat) entry.bindGroupLinearRepeat = this.makeBatchBindGroup(entry.view, this.samplerLinearRepeat);
		return entry.bindGroupLinearRepeat;
	}
	currentScissor() {
		return this.scissorStack.length > 0 ? { ...this.scissorStack[this.scissorStack.length - 1] } : null;
	}
	flushPendingBatch() {
		const count = this.indexCount - this.cmdStartIndex;
		if (count <= 0) return;
		this.cmds.push({
			kind: "batch",
			blend: this.curBlend,
			bindGroup: this.curBindGroup ?? this.dummyEntry.bindGroupLinear,
			firstIndex: this.cmdStartIndex,
			indexCount: count,
			scissor: this.currentScissor()
		});
		this.cmdStartIndex = this.indexCount;
	}
	flushPendingSdf() {
		const count = this.sdfCount - this.sdfCmdStart;
		if (count <= 0) return;
		this.cmds.push({
			kind: "sdf",
			blend: this.curBlend,
			firstInstance: this.sdfCmdStart,
			instanceCount: count,
			scissor: this.currentScissor()
		});
		this.sdfCmdStart = this.sdfCount;
	}
	flushAllPending() {
		this.flushPendingBatch();
		this.flushPendingSdf();
	}
	bindBatch(blend, bindGroup) {
		if (this.sdfCount > this.sdfCmdStart) this.flushPendingSdf();
		if (this.curBlend !== blend || this.curBindGroup !== bindGroup && this.indexCount > this.cmdStartIndex) this.flushPendingBatch();
		this.curBlend = blend;
		this.curBindGroup = bindGroup;
	}
	pushQuad(m, x0, y0, x1, y1, u0, v0, u1, v1, abgr, mode, blend, bindGroup) {
		const a = m.a, b = m.b, c = m.c, d = m.d, tx = m.tx, ty = m.ty;
		const sx0 = a * x0 + c * y0 + tx, sy0 = b * x0 + d * y0 + ty;
		const sx1 = a * x1 + c * y0 + tx, sy1 = b * x1 + d * y0 + ty;
		const sx2 = a * x1 + c * y1 + tx, sy2 = b * x1 + d * y1 + ty;
		const sx3 = a * x0 + c * y1 + tx, sy3 = b * x0 + d * y1 + ty;
		const tw = this.curTargetW, th = this.curTargetH;
		if (sx0 < 0 && sx1 < 0 && sx2 < 0 && sx3 < 0 || sx0 > tw && sx1 > tw && sx2 > tw && sx3 > tw || sy0 < 0 && sy1 < 0 && sy2 < 0 && sy3 < 0 || sy0 > th && sy1 > th && sy2 > th && sy3 > th) {
			this.lastStats.culled++;
			return;
		}
		this.ensureBatchCapacity(4, 6);
		this.bindBatch(blend, bindGroup);
		const bv = this.vertCount;
		let fi = bv * VERT_FLOATS;
		const f32 = this.f32;
		const u32 = this.u32;
		f32[fi] = sx0;
		f32[fi + 1] = sy0;
		f32[fi + 2] = u0;
		f32[fi + 3] = v0;
		u32[fi + 4] = abgr;
		f32[fi + 5] = mode;
		fi += VERT_FLOATS;
		f32[fi] = sx1;
		f32[fi + 1] = sy1;
		f32[fi + 2] = u1;
		f32[fi + 3] = v0;
		u32[fi + 4] = abgr;
		f32[fi + 5] = mode;
		fi += VERT_FLOATS;
		f32[fi] = sx2;
		f32[fi + 1] = sy2;
		f32[fi + 2] = u1;
		f32[fi + 3] = v1;
		u32[fi + 4] = abgr;
		f32[fi + 5] = mode;
		fi += VERT_FLOATS;
		f32[fi] = sx3;
		f32[fi + 1] = sy3;
		f32[fi + 2] = u0;
		f32[fi + 3] = v1;
		u32[fi + 4] = abgr;
		f32[fi + 5] = mode;
		const ii = this.indexCount;
		const ind = this.indices;
		ind[ii] = bv;
		ind[ii + 1] = bv + 1;
		ind[ii + 2] = bv + 2;
		ind[ii + 3] = bv;
		ind[ii + 4] = bv + 2;
		ind[ii + 5] = bv + 3;
		this.vertCount = bv + 4;
		this.indexCount = ii + 6;
	}
	pushTri(m, x0, y0, x1, y1, x2, y2, abgr, blend) {
		const a = m.a, b = m.b, c = m.c, d = m.d, tx = m.tx, ty = m.ty;
		const sx0 = a * x0 + c * y0 + tx, sy0 = b * x0 + d * y0 + ty;
		const sx1 = a * x1 + c * y1 + tx, sy1 = b * x1 + d * y1 + ty;
		const sx2 = a * x2 + c * y2 + tx, sy2 = b * x2 + d * y2 + ty;
		const tw = this.curTargetW, th = this.curTargetH;
		if (sx0 < 0 && sx1 < 0 && sx2 < 0 || sx0 > tw && sx1 > tw && sx2 > tw || sy0 < 0 && sy1 < 0 && sy2 < 0 || sy0 > th && sy1 > th && sy2 > th) {
			this.lastStats.culled++;
			return;
		}
		this.ensureBatchCapacity(3, 3);
		this.bindBatch(blend, this.dummyEntry.bindGroupLinear);
		const bv = this.vertCount;
		let fi = bv * VERT_FLOATS;
		const f32 = this.f32;
		const u32 = this.u32;
		f32[fi] = sx0;
		f32[fi + 1] = sy0;
		f32[fi + 2] = 0;
		f32[fi + 3] = 0;
		u32[fi + 4] = abgr;
		f32[fi + 5] = 2;
		fi += VERT_FLOATS;
		f32[fi] = sx1;
		f32[fi + 1] = sy1;
		f32[fi + 2] = 0;
		f32[fi + 3] = 0;
		u32[fi + 4] = abgr;
		f32[fi + 5] = 2;
		fi += VERT_FLOATS;
		f32[fi] = sx2;
		f32[fi + 1] = sy2;
		f32[fi + 2] = 0;
		f32[fi + 3] = 0;
		u32[fi + 4] = abgr;
		f32[fi + 5] = 2;
		const ii = this.indexCount;
		this.indices[ii] = bv;
		this.indices[ii + 1] = bv + 1;
		this.indices[ii + 2] = bv + 2;
		this.vertCount = bv + 3;
		this.indexCount = ii + 3;
	}
	pushSdfInstance(m, rx, ry, w, h, rTL, rTR, rBR, rBL, borderW, pixelStep, fillAbgr, borderAbgr, blend) {
		if (w <= 0 || h <= 0) return;
		const tx = m.a * rx + m.c * ry + m.tx;
		const ty = m.b * rx + m.d * ry + m.ty;
		const sx1 = tx + m.a * w, sy1 = ty + m.b * w;
		const sx2 = sx1 + m.c * h, sy2 = sy1 + m.d * h;
		const sx3 = tx + m.c * h, sy3 = ty + m.d * h;
		const tw = this.curTargetW, th = this.curTargetH;
		if (tx < 0 && sx1 < 0 && sx2 < 0 && sx3 < 0 || tx > tw && sx1 > tw && sx2 > tw && sx3 > tw || ty < 0 && sy1 < 0 && sy2 < 0 && sy3 < 0 || ty > th && sy1 > th && sy2 > th && sy3 > th) {
			this.lastStats.culled++;
			return;
		}
		this.ensureSdfCapacity(1);
		if (this.indexCount > this.cmdStartIndex) this.flushPendingBatch();
		if (this.curBlend !== blend && this.sdfCount > this.sdfCmdStart) this.flushPendingSdf();
		this.curBlend = blend;
		const maxR = Math.min(w, h) * .5;
		const base = this.sdfCount * SDF_FLOATS;
		const f = this.sdfF32;
		const u = this.sdfU32;
		f[base] = m.a;
		f[base + 1] = m.b;
		f[base + 2] = m.c;
		f[base + 3] = m.d;
		f[base + 4] = tx;
		f[base + 5] = ty;
		f[base + 6] = w;
		f[base + 7] = h;
		f[base + 8] = Math.max(0, Math.min(maxR, rTL));
		f[base + 9] = Math.max(0, Math.min(maxR, rTR));
		f[base + 10] = Math.max(0, Math.min(maxR, rBR));
		f[base + 11] = Math.max(0, Math.min(maxR, rBL));
		f[base + 12] = Math.max(0, Math.min(maxR, borderW));
		f[base + 13] = pixelStep;
		u[base + 14] = fillAbgr;
		u[base + 15] = borderAbgr;
		this.sdfCount++;
	}
	renderPanel(panel, m, alpha) {
		const w = panel.width;
		const h = panel.height;
		if (w <= 0 || h <= 0) return;
		this.pushSdfInstance(m, -panel.displayOriginX, -panel.displayOriginY, w, h, panel.radiusTL, panel.radiusTR, panel.radiusBR, panel.radiusBL, panel.borderWidth, panel.pixelStep, packColorAbgr(panel.fillColor, panel.fillAlpha * alpha), packColorAbgr(panel.borderColor, panel.borderAlpha * alpha), panel.blendMode);
	}
	renderGraphics(g, m, alpha) {
		const ops = g.ops;
		const nums = g.nums;
		let ni = 0;
		let fillRgb = WHITE_RGB, fillA = 1;
		let lineW = 1, lineRgb = WHITE_RGB, lineA = 1;
		const stateStack = [];
		let px = [];
		let py = [];
		const lineSeg = (x0, y0, x1, y1, abgr) => {
			const dx = x1 - x0, dy = y1 - y0;
			const len = Math.hypot(dx, dy);
			if (len < 1e-5) return;
			const nx = -dy / len * lineW * .5;
			const ny = dx / len * lineW * .5;
			this.pushTri(m, x0 + nx, y0 + ny, x1 + nx, y1 + ny, x1 - nx, y1 - ny, abgr, g.blendMode);
			this.pushTri(m, x0 + nx, y0 + ny, x1 - nx, y1 - ny, x0 - nx, y0 - ny, abgr, g.blendMode);
		};
		for (let oi = 0; oi < g.opLen; oi++) {
			const op = ops[oi];
			switch (op) {
				case 22:
					stateStack.push(fillRgb, fillA, lineW, lineRgb, lineA);
					break;
				case 23:
					if (stateStack.length >= 5) {
						lineA = stateStack.pop();
						lineRgb = stateStack.pop();
						lineW = stateStack.pop();
						fillA = stateStack.pop();
						fillRgb = stateStack.pop();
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
					if (fillA * alpha > 0) this.pushQuad(m, x, y, x + w, y + h, 0, 0, 1, 1, packColorAbgr(fillRgb, fillA * alpha), 2, g.blendMode, this.dummyEntry.bindGroupLinear);
					break;
				}
				case 5: {
					const x = nums[ni++], y = nums[ni++], w = nums[ni++], h = nums[ni++], r = nums[ni++];
					if (fillA * alpha > 0 && w > 0 && h > 0) this.pushSdfInstance(m, x, y, w, h, r, r, r, r, 0, 0, packColorAbgr(fillRgb, fillA * alpha), 0, g.blendMode);
					break;
				}
				case 4: {
					const x = nums[ni++], y = nums[ni++], w = nums[ni++], h = nums[ni++];
					if (lineA * alpha > 0 && lineW > 0) {
						const abgr = packColorAbgr(lineRgb, lineA * alpha);
						lineSeg(x, y, x + w, y, abgr);
						lineSeg(x + w, y, x + w, y + h, abgr);
						lineSeg(x + w, y + h, x, y + h, abgr);
						lineSeg(x, y + h, x, y, abgr);
					}
					break;
				}
				case 6: {
					const x = nums[ni++], y = nums[ni++], w = nums[ni++], h = nums[ni++], r = nums[ni++];
					if (lineA * alpha > 0 && lineW > 0 && w > 0 && h > 0) {
						const hw = lineW * .5, rad = Math.max(0, r) + hw;
						this.pushSdfInstance(m, x - hw, y - hw, w + lineW, h + lineW, rad, rad, rad, rad, lineW, 0, 0, packColorAbgr(lineRgb, lineA * alpha), g.blendMode);
					}
					break;
				}
				case 7: {
					const cx = nums[ni++], cy = nums[ni++], r = nums[ni++];
					if (fillA * alpha > 0 && r > 0) this.pushSdfInstance(m, cx - r, cy - r, r * 2, r * 2, r, r, r, r, 0, 0, packColorAbgr(fillRgb, fillA * alpha), 0, g.blendMode);
					break;
				}
				case 9: {
					const cx = nums[ni++], cy = nums[ni++], w = nums[ni++], h = nums[ni++];
					const rx = w * .5, ry = h * .5;
					if (fillA * alpha > 0 && rx > 0 && ry > 0) {
						if (Math.abs(w - h) <= 1e-4) this.pushSdfInstance(m, cx - rx, cy - ry, w, h, rx, rx, rx, rx, 0, 0, packColorAbgr(fillRgb, fillA * alpha), 0, g.blendMode);
						else {
							const segs = Math.max(12, Math.min(48, Math.ceil(Math.max(rx, ry) * 1.4)));
							const abgr = packColorAbgr(fillRgb, fillA * alpha);
							for (let s = 0; s < segs; s++) {
								const a0 = s / segs * Math.PI * 2;
								const a1 = (s + 1) / segs * Math.PI * 2;
								this.pushTri(m, cx, cy, cx + Math.cos(a0) * rx, cy + Math.sin(a0) * ry, cx + Math.cos(a1) * rx, cy + Math.sin(a1) * ry, abgr, g.blendMode);
							}
						}
					}
					break;
				}
				case 8: {
					const cx = nums[ni++], cy = nums[ni++], r = nums[ni++];
					if (lineA * alpha > 0 && lineW > 0 && r > 0) {
						const ro = r + lineW * .5;
						this.pushSdfInstance(m, cx - ro, cy - ro, ro * 2, ro * 2, ro, ro, ro, ro, lineW, 0, 0, packColorAbgr(lineRgb, lineA * alpha), g.blendMode);
					}
					break;
				}
				case 10: {
					const cx = nums[ni++], cy = nums[ni++], w = nums[ni++], h = nums[ni++];
					const rx = w * .5, ry = h * .5;
					if (lineA * alpha > 0 && lineW > 0 && rx > 0 && ry > 0) {
						if (Math.abs(w - h) <= 1e-4) {
							const ro = rx + lineW * .5;
							this.pushSdfInstance(m, cx - ro, cy - ro, ro * 2, ro * 2, ro, ro, ro, ro, lineW, 0, 0, packColorAbgr(lineRgb, lineA * alpha), g.blendMode);
						} else {
							const segs = Math.max(12, Math.min(48, Math.ceil(Math.max(rx, ry) * 1.4)));
							const abgr = packColorAbgr(lineRgb, lineA * alpha);
							for (let s = 0; s < segs; s++) {
								const a0 = s / segs * Math.PI * 2;
								const a1 = (s + 1) / segs * Math.PI * 2;
								lineSeg(cx + Math.cos(a0) * rx, cy + Math.sin(a0) * ry, cx + Math.cos(a1) * rx, cy + Math.sin(a1) * ry, abgr);
							}
						}
					}
					break;
				}
				case 11: {
					const x0 = nums[ni++], y0 = nums[ni++], x1 = nums[ni++], y1 = nums[ni++], x2 = nums[ni++], y2 = nums[ni++];
					if (fillA * alpha > 0) this.pushTri(m, x0, y0, x1, y1, x2, y2, packColorAbgr(fillRgb, fillA * alpha), g.blendMode);
					break;
				}
				case 12: {
					const x0 = nums[ni++], y0 = nums[ni++], x1 = nums[ni++], y1 = nums[ni++], x2 = nums[ni++], y2 = nums[ni++];
					if (lineA * alpha > 0 && lineW > 0) {
						const abgr = packColorAbgr(lineRgb, lineA * alpha);
						lineSeg(x0, y0, x1, y1, abgr);
						lineSeg(x1, y1, x2, y2, abgr);
						lineSeg(x2, y2, x0, y0, abgr);
					}
					break;
				}
				case 13: {
					const x0 = nums[ni++], y0 = nums[ni++], x1 = nums[ni++], y1 = nums[ni++];
					if (lineA * alpha > 0 && lineW > 0) lineSeg(x0, y0, x1, y1, packColorAbgr(lineRgb, lineA * alpha));
					break;
				}
				case 14:
					px = [];
					py = [];
					break;
				case 15:
				case 16:
					px.push(nums[ni++]);
					py.push(nums[ni++]);
					break;
				case 17:
				case 18: {
					const cx = nums[ni++], cy = nums[ni++], r = nums[ni++], a0 = nums[ni++], a1 = nums[ni++];
					ni++;
					if (op === 18) {
						px.push(cx);
						py.push(cy);
					}
					const segs = 16;
					for (let s = 0; s <= segs; s++) {
						const a = a0 + (a1 - a0) * s / segs;
						px.push(cx + Math.cos(a) * r);
						py.push(cy + Math.sin(a) * r);
					}
					break;
				}
				case 19:
					if (px.length > 1) {
						px.push(px[0]);
						py.push(py[0]);
					}
					break;
				case 20:
					if (fillA * alpha > 0 && px.length >= 3) {
						const abgr = packColorAbgr(fillRgb, fillA * alpha);
						for (let i = 1; i < px.length - 1; i++) this.pushTri(m, px[0], py[0], px[i], py[i], px[i + 1], py[i + 1], abgr, g.blendMode);
					}
					break;
				case 21: if (lineA * alpha > 0 && lineW > 0 && px.length >= 2) {
					const abgr = packColorAbgr(lineRgb, lineA * alpha);
					for (let i = 0; i < px.length - 1; i++) lineSeg(px[i], py[i], px[i + 1], py[i + 1], abgr);
				}
			}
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
			case "Sprite": {
				const img = obj;
				const fr = img.frame;
				if (!fr || fr.empty || fr.width <= 0 || fr.height <= 0) break;
				const bg = this.ensureSourceBindGroup(fr.source);
				if (!bg) break;
				const ox = img.displayOriginX, oy = img.displayOriginY;
				const pivotMirrored = fr.customPivot && !img.customOrigin && !img.isCropped;
				const x0 = pivotMirrored && img.flipX ? ox - img.width : -ox;
				const y0 = pivotMirrored && img.flipY ? oy - img.height : -oy;
				const x1 = pivotMirrored && img.flipX ? ox : img.width - ox;
				const y1 = pivotMirrored && img.flipY ? oy : img.height - oy;
				const u0 = img.flipX ? fr.u1 : fr.u0, u1 = img.flipX ? fr.u0 : fr.u1;
				const v0 = img.flipY ? fr.v1 : fr.v0, v1 = img.flipY ? fr.v0 : fr.v1;
				const rgb = img.isTinted ? img.tint : WHITE_RGB;
				const mode = img.isTinted && img.tintMode === TintModes.FILL ? 1 : 0;
				this.pushQuad(m, x0, y0, x1, y1, u0, v0, u1, v1, packColorAbgr(rgb, effAlpha), mode, img.blendMode, bg);
				break;
			}
			case "Rectangle": {
				const r = obj;
				if (r.width > 0 && r.height > 0 && r.fillAlpha * effAlpha > 0) {
					const ox = r.displayOriginX, oy = r.displayOriginY;
					this.pushQuad(m, -ox, -oy, r.width - ox, r.height - oy, 0, 0, 1, 1, packColorAbgr(r.fillColor, r.fillAlpha * effAlpha), 2, r.blendMode, this.dummyEntry.bindGroupLinear);
				}
				break;
			}
			case "Panel":
				this.renderPanel(obj, m, effAlpha);
				break;
			case "Text": {
				const txt = obj;
				const cv = txt.ensureCanvas();
				if (!cv || cv.width <= 0 || cv.height <= 0) break;
				const dirty = Boolean(txt.glDirty);
				const bg = this.ensureGpuTexture(txt, cv, cv.width, cv.height, false, dirty);
				txt.glDirty = false;
				if (!bg) break;
				const ox = txt.displayOriginX, oy = txt.displayOriginY;
				const rgb = txt.isTinted ? txt.tint : WHITE_RGB;
				if (txt.isCropped && txt.width > 0 && txt.height > 0) {
					const cx0 = Math.max(0, Math.min(txt.width, txt.cropX));
					const cy0 = Math.max(0, Math.min(txt.height, txt.cropY));
					const cx1 = Math.max(cx0, Math.min(txt.width, txt.cropX + txt.cropW));
					const cy1 = Math.max(cy0, Math.min(txt.height, txt.cropY + txt.cropH));
					if (cx1 > cx0 && cy1 > cy0) this.pushQuad(m, cx0 - ox, cy0 - oy, cx1 - ox, cy1 - oy, cx0 / txt.width, cy0 / txt.height, cx1 / txt.width, cy1 / txt.height, packColorAbgr(rgb, effAlpha), 0, txt.blendMode, bg);
				} else this.pushQuad(m, -ox, -oy, txt.width - ox, txt.height - oy, 0, 0, 1, 1, packColorAbgr(rgb, effAlpha), 0, txt.blendMode, bg);
				break;
			}
			case "NineSlice": {
				const ns = obj;
				const fr = ns.frame;
				if (!fr || ns.width <= 0 || ns.height <= 0) break;
				const bg = this.ensureSourceBindGroup(fr.source);
				if (!bg) break;
				const ox = ns.displayOriginX, oy = ns.displayOriginY;
				const abgr = packColorAbgr(ns.isTinted ? ns.tint : WHITE_RGB, effAlpha);
				const sw = fr.cutWidth, sh = fr.cutHeight;
				const lw = Math.min(ns.leftWidth, ns.width * .5, sw);
				const rw = Math.min(ns.rightWidth, ns.width * .5, sw - lw);
				const th = Math.min(ns.topHeight, ns.height * .5, sh);
				const bh = Math.min(ns.bottomHeight, ns.height * .5, sh - th);
				const xs = [
					-ox,
					lw - ox,
					ns.width - rw - ox,
					ns.width - ox
				];
				const ys = [
					-oy,
					th - oy,
					ns.height - bh - oy,
					ns.height - oy
				];
				const du = fr.u1 - fr.u0, dv = fr.v1 - fr.v0;
				const us = [
					fr.u0,
					fr.u0 + lw / sw * du,
					fr.u1 - rw / sw * du,
					fr.u1
				];
				const vs = [
					fr.v0,
					fr.v0 + th / sh * dv,
					fr.v1 - bh / sh * dv,
					fr.v1
				];
				for (let ry = 0; ry < 3; ry++) {
					if (ys[ry + 1] <= ys[ry]) continue;
					for (let rx = 0; rx < 3; rx++) {
						if (xs[rx + 1] <= xs[rx]) continue;
						this.pushQuad(m, xs[rx], ys[ry], xs[rx + 1], ys[ry + 1], us[rx], vs[ry], us[rx + 1], vs[ry + 1], abgr, 0, ns.blendMode, bg);
					}
				}
				break;
			}
			case "TileSprite": {
				const ts = obj;
				const fr = ts.frame;
				if (!fr || ts.width <= 0 || ts.height <= 0) break;
				const isFullTex = fr.cutX === 0 && fr.cutY === 0 && fr.cutWidth === fr.source.width && fr.cutHeight === fr.source.height;
				const bg = this.ensureSourceBindGroup(fr.source, isFullTex);
				if (!bg) break;
				const ox = ts.displayOriginX, oy = ts.displayOriginY;
				const abgr = packColorAbgr(ts.isTinted ? ts.tint : WHITE_RGB, effAlpha);
				if (isFullTex) {
					const sx = Math.max(1e-4, ts.tileScaleX);
					const sy = Math.max(1e-4, ts.tileScaleY);
					const u0 = ts.tilePositionX / fr.width;
					const v0 = ts.tilePositionY / fr.height;
					const u1 = u0 + ts.width / (fr.width * sx);
					const v1 = v0 + ts.height / (fr.height * sy);
					this.pushQuad(m, -ox, -oy, ts.width - ox, ts.height - oy, u0, v0, u1, v1, abgr, 0, ts.blendMode, bg);
				} else this.pushQuad(m, -ox, -oy, ts.width - ox, ts.height - oy, fr.u0, fr.v0, fr.u1, fr.v1, abgr, 0, ts.blendMode, bg);
				break;
			}
			case "Graphics":
				this.renderGraphics(obj, m, effAlpha);
				break;
			case "Blitter": {
				const blitter = obj;
				const list = blitter.children.list;
				for (let i = 0; i < list.length; i++) {
					const bob = list[i];
					if (!bob.visible || bob.alpha <= 0) continue;
					const fr = bob.frame;
					const bg = this.ensureSourceBindGroup(fr.source);
					if (!bg) continue;
					this.pushQuad(m, bob.x, bob.y, bob.x + fr.width, bob.y + fr.height, fr.u0, fr.v0, fr.u1, fr.v1, packColorAbgr(WHITE_RGB, effAlpha * bob.alpha), 0, blitter.blendMode, bg);
				}
				break;
			}
			case "InstancedBatch": {
				const batch = obj;
				const cols = batch.columns;
				if (!cols || cols.count <= 0 || !batch.texture) break;
				const n = Math.min(cols.count, batch.maxCount, cols.x.length, cols.y.length);
				let lastSrc = null;
				let lastBg = null;
				for (let i = 0; i < n; i++) {
					const s = cols.order ? cols.order[i] : i;
					const a = effAlpha * (cols.alpha ? cols.alpha[s] : 1);
					if (a <= 0) continue;
					const fr = cols.frameIndex ? batch.texture.get(cols.frameIndex[s]) : batch.defaultFrame;
					if (!fr || fr.empty || fr.width <= 0 || fr.height <= 0) continue;
					if (fr.source !== lastSrc) {
						lastSrc = fr.source;
						lastBg = this.ensureSourceBindGroup(lastSrc);
					}
					if (!lastBg) continue;
					const sx = cols.scaleX ? cols.scaleX[s] : 1;
					const sy = cols.scaleY ? cols.scaleY[s] : sx;
					const rot = cols.rotation ? cols.rotation[s] : 0;
					const im = depth + 1 >= this.matPool.length ? createMatrix2D() : this.matPool[depth + 1];
					multiplyMat(m, cols.x[s], cols.y[s], sx, sy, rot, im);
					const ox = fr.width * batch.originX, oy = fr.height * batch.originY;
					const rgb = cols.tint ? cols.tint[s] : WHITE_RGB;
					this.pushQuad(im, -ox, -oy, fr.width - ox, fr.height - oy, fr.u0, fr.v0, fr.u1, fr.v1, packColorAbgr(rgb, a), 0, batch.blendMode, lastBg);
				}
				break;
			}
			case "ShapeBatch": {
				const batch = obj;
				const cols = batch.columns;
				if (!cols || cols.count <= 0) break;
				const n = Math.min(cols.count, batch.maxCount, cols.x.length, cols.y.length);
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
				for (let i = 0; i < n; i++) {
					const s = ordCol ? ordCol[i] : i;
					const w = wCol ? wCol[s] : wDef;
					const h = hCol ? hCol[s] : wCol ? w : hDef;
					if (w <= 0 || h <= 0) continue;
					const fa = (faCol ? faCol[s] : faDef) * effAlpha;
					const bw = bwCol ? bwCol[s] : bwDef;
					const ba = bw > 0 ? (baCol ? baCol[s] : baDef) * effAlpha : 0;
					if (fa <= 0 && ba <= 0) continue;
					const rad = rCol ? rCol[s] : rDef;
					const fc = fcCol ? fcCol[s] : fcDef;
					const bc = bcCol ? bcCol[s] : bcDef;
					const rot = rotCol ? rotCol[s] : 0;
					const im = depth + 1 >= this.matPool.length ? createMatrix2D() : this.matPool[depth + 1];
					multiplyMat(m, cols.x[s], cols.y[s], 1, 1, rot, im);
					this.pushSdfInstance(im, -w * batch.originX, -h * batch.originY, w, h, rad, rad, rad, rad, bw, batch.pixelStep, packColorAbgr(fc, fa), bw > 0 ? packColorAbgr(bc, ba) : 0, batch.blendMode);
				}
				break;
			}
			case "Container": {
				const cont = obj;
				const mask = cont.clipMask;
				let clipped = false;
				if (mask && mask.active && mask.graphics?.maskRect) {
					this.flushAllPending();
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
					const l = Math.max(0, Math.floor(Math.min(sx0, sx1)));
					const t = Math.max(0, Math.floor(Math.min(sy0, sy1)));
					const r = Math.min(this.curTargetW, Math.ceil(Math.max(sx0, sx1)));
					const b = Math.min(this.curTargetH, Math.ceil(Math.max(sy0, sy1)));
					this.scissorStack.push({
						x: l,
						y: t,
						w: Math.max(0, r - l),
						h: Math.max(0, b - t)
					});
					clipped = true;
				}
				const children = cont.sortedChildren();
				for (let i = 0; i < children.length; i++) this.renderNode(children[i], camera, m, effAlpha, depth + 1);
				if (clipped) {
					this.flushAllPending();
					this.scissorStack.pop();
				}
				break;
			}
			case "CustomPass": {
				this.flushAllPending();
				const pass = obj;
				pass.onRender(pass, this, camera);
				break;
			}
		}
	}
	executePass(targetView, targetFormat, targetW, targetH, displayList, camera, recordMainStats) {
		const savedState = this.cmds.length > 0 || this.vertCount > 0 || this.sdfCount > 0 ? {
			vertCount: this.vertCount,
			indexCount: this.indexCount,
			cmdStartIndex: this.cmdStartIndex,
			sdfCount: this.sdfCount,
			sdfCmdStart: this.sdfCmdStart,
			curTargetW: this.curTargetW,
			curTargetH: this.curTargetH,
			curBlend: this.curBlend,
			curBindGroup: this.curBindGroup,
			cmds: this.cmds,
			scissorStack: this.scissorStack,
			vertSnap: this.vertCount > 0 ? this.f32.slice(0, this.vertCount * VERT_FLOATS) : null,
			idxSnap: this.indexCount > 0 ? this.indices.slice(0, this.indexCount) : null,
			sdfSnap: this.sdfCount > 0 ? this.sdfF32.slice(0, this.sdfCount * SDF_FLOATS) : null
		} : null;
		if (savedState) {
			this.cmds = [];
			this.scissorStack = [];
		}
		camera.syncMetrics();
		this.vertCount = 0;
		this.indexCount = 0;
		this.cmdStartIndex = 0;
		this.sdfCount = 0;
		this.sdfCmdStart = 0;
		this.curTargetW = targetW;
		this.curTargetH = targetH;
		this.cmds.length = 0;
		this.scissorStack.length = 0;
		this.curBlend = BlendModes.NORMAL;
		this.curBindGroup = null;
		if (recordMainStats) this.lastStats.culled = 0;
		const list = displayList.sorted();
		const camAlpha = camera.alpha;
		for (let i = 0; i < list.length; i++) this.renderNode(list[i], camera, null, camAlpha, 0);
		this.flushAllPending();
		this.device.queue.writeBuffer(this.globalsBuf, 0, new Float32Array([
			targetW,
			targetH,
			0,
			0
		]));
		if (this.vertCount > 0) {
			this.device.queue.writeBuffer(this.vbo, 0, this.f32.subarray(0, this.vertCount * VERT_FLOATS));
			this.device.queue.writeBuffer(this.ibo, 0, this.indices.subarray(0, this.indexCount));
		}
		if (this.sdfCount > 0) this.device.queue.writeBuffer(this.sdfInstVbo, 0, this.sdfF32.subarray(0, this.sdfCount * SDF_FLOATS));
		const bg = camera.backgroundColor;
		const isTrans = Boolean(this.transparent || camera.transparent);
		if (recordMainStats) this.lastPassTransparent = isTrans;
		const clearColor = isTrans ? {
			r: 0,
			g: 0,
			b: 0,
			a: 0
		} : {
			r: bg.r * bg.a,
			g: bg.g * bg.a,
			b: bg.b * bg.a,
			a: bg.a
		};
		const encoder = this.device.createCommandEncoder();
		const pass = encoder.beginRenderPass({ colorAttachments: [{
			view: targetView,
			clearValue: clearColor,
			loadOp: "clear",
			storeOp: "store"
		}] });
		let sdfDraws = 0;
		for (let i = 0; i < this.cmds.length; i++) {
			const cmd = this.cmds[i];
			if (cmd.scissor) {
				if (cmd.scissor.w <= 0 || cmd.scissor.h <= 0) continue;
				pass.setScissorRect(cmd.scissor.x, cmd.scissor.y, cmd.scissor.w, cmd.scissor.h);
			} else pass.setScissorRect(0, 0, targetW, targetH);
			if (cmd.kind === "batch") {
				pass.setPipeline(this.getBatchPipeline(targetFormat, cmd.blend));
				pass.setBindGroup(0, cmd.bindGroup);
				pass.setVertexBuffer(0, this.vbo);
				pass.setIndexBuffer(this.ibo, "uint32");
				pass.drawIndexed(cmd.indexCount, 1, cmd.firstIndex, 0, 0);
			} else {
				sdfDraws++;
				pass.setPipeline(this.getSdfPipeline(targetFormat, cmd.blend));
				pass.setBindGroup(0, this.sdfBindGroup);
				pass.setVertexBuffer(0, this.sdfCornerVbo);
				pass.setVertexBuffer(1, this.sdfInstVbo);
				pass.setIndexBuffer(this.sdfQuadIbo, "uint16");
				pass.drawIndexed(6, cmd.instanceCount, 0, 0, cmd.firstInstance);
			}
		}
		pass.end();
		this.device.queue.submit([encoder.finish()]);
		if (recordMainStats) {
			this.lastStats.drawCalls = this.cmds.length;
			this.lastStats.flushes = this.cmds.length;
			this.lastStats.tris = (this.indexCount / 3 | 0) + this.sdfCount * 2;
			this.lastStats.quads = (this.vertCount >> 2) + this.sdfCount;
			this.lastStats.sdfPanels = this.sdfCount;
			this.lastStats.sdfDraws = sdfDraws;
		}
		if (savedState) {
			this.ensureBatchCapacity(savedState.vertCount, savedState.indexCount);
			this.ensureSdfCapacity(savedState.sdfCount);
			if (savedState.vertSnap) this.f32.set(savedState.vertSnap, 0);
			if (savedState.idxSnap) this.indices.set(savedState.idxSnap, 0);
			if (savedState.sdfSnap) this.sdfF32.set(savedState.sdfSnap, 0);
			this.vertCount = savedState.vertCount;
			this.indexCount = savedState.indexCount;
			this.cmdStartIndex = savedState.cmdStartIndex;
			this.sdfCount = savedState.sdfCount;
			this.sdfCmdStart = savedState.sdfCmdStart;
			this.curTargetW = savedState.curTargetW;
			this.curTargetH = savedState.curTargetH;
			this.curBlend = savedState.curBlend;
			this.curBindGroup = savedState.curBindGroup;
			this.cmds = savedState.cmds;
			this.scissorStack = savedState.scissorStack;
		}
	}
	render(displayList, camera) {
		const view = this.gpuContext ? this.gpuContext.getCurrentTexture().createView() : this.ensureOffscreenTarget();
		this.executePass(view, this.format, this.width, this.height, displayList, camera, true);
	}
	encodeCopyToStaging() {
		if (!this.offscreenTex) this.ensureOffscreenTarget();
		const w = this.width;
		const h = this.height;
		const bytesPerRow = w * 4 + 255 & -256;
		const byteLen = bytesPerRow * h;
		if (!this.readbackBuf || this.readbackCap < byteLen) {
			try {
				this.readbackBuf?.destroy?.();
			} catch {}
			this.readbackBuf = this.device.createBuffer({
				size: byteLen,
				usage: 9
			});
			this.readbackCap = byteLen;
		}
		this.readbackBytesPerRow = bytesPerRow;
		const enc = this.device.createCommandEncoder();
		enc.copyTextureToBuffer({ texture: this.offscreenTex }, {
			buffer: this.readbackBuf,
			offset: 0,
			bytesPerRow,
			rowsPerImage: h
		}, [
			w,
			h,
			1
		]);
		this.device.queue.submit([enc.finish()]);
		return {
			buf: this.readbackBuf,
			w,
			h,
			bytesPerRow,
			byteLen
		};
	}
	unpackStagingBytes(mapped, w, h, bytesPerRow, out) {
		const rowBytes = w * 4;
		const totalOut = rowBytes * h;
		const dst = out && out.byteLength >= totalOut ? out : new Uint8Array(totalOut);
		if (bytesPerRow === rowBytes && this.format !== "bgra8unorm") {
			dst.set(mapped.subarray(0, totalOut));
			return dst;
		}
		const isBgra = this.format === "bgra8unorm";
		for (let y = 0; y < h; y++) {
			const sOff = y * bytesPerRow;
			const dOff = y * rowBytes;
			if (!isBgra) dst.set(mapped.subarray(sOff, sOff + rowBytes), dOff);
			else for (let x = 0; x < rowBytes; x += 4) {
				dst[dOff + x] = mapped[sOff + x + 2];
				dst[dOff + x + 1] = mapped[sOff + x + 1];
				dst[dOff + x + 2] = mapped[sOff + x];
				dst[dOff + x + 3] = mapped[sOff + x + 3];
			}
		}
		return dst;
	}
	/**
	* Synchronously read rendered W3C `RGBA8888` pixels when backed by a synchronous native WebGPU device
	* (`wgpu-native` C FFI via `bun:ffi` or Node `koffi`).
	*/
	readPixelsSync(out) {
		if (typeof this.device._readBufferSync !== "function") throw new Error("RendererWebGpu.readPixelsSync: current GPUDevice only supports async mapAsync(); use await stage.toRgbaAsync() or stage.recordFrames() / stage.encodeVideo()");
		const { buf, w, h, bytesPerRow, byteLen } = this.encodeCopyToStaging();
		let res;
		if (bytesPerRow === w * 4 && this.format !== "bgra8unorm") {
			const totalOut = w * h * 4;
			const dst = out && out.byteLength >= totalOut ? out : new Uint8Array(totalOut);
			this.device._readBufferSync(buf, dst, totalOut);
			res = dst;
		} else {
			const raw = new Uint8Array(byteLen);
			this.device._readBufferSync(buf, raw, byteLen);
			res = this.unpackStagingBytes(raw, w, h, bytesPerRow, out);
		}
		return this.lastPassTransparent ? unpremultiplyRgbaInPlace(res) : res;
	}
	/**
	* Asynchronously read rendered W3C `RGBA8888` pixels across ALL WebGPU backends
	* (`wgpu-native` FFI, Google Dawn `webgpu`, Deno `navigator.gpu`, and Browser WebGPU).
	*/
	async readPixelsAsync(out) {
		if (typeof this.device._readBufferSync === "function") return this.readPixelsSync(out);
		const { buf, w, h, bytesPerRow, byteLen } = this.encodeCopyToStaging();
		await buf.mapAsync(GPUMapMode_READ, 0, byteLen);
		try {
			const mapped = new Uint8Array(buf.getMappedRange(0, byteLen));
			const res = this.unpackStagingBytes(mapped, w, h, bytesPerRow, out);
			return this.lastPassTransparent ? unpremultiplyRgbaInPlace(res) : res;
		} finally {
			buf.unmap();
		}
	}
	/** Create an offscreen GPU render target backed by a registered Stage `Texture` (`key`) for WebGPU passes (e.g. `Lighting2DSystem`). */
	createRenderTarget(key, width, height, textures, filterMode = FilterMode.LINEAR) {
		const w = Math.max(1, Math.round(width));
		const h = Math.max(1, Math.round(height));
		const tex = textures.addImage(key, {
			width: w,
			height: h
		}, {
			filterMode,
			isRenderTarget: true
		});
		if (!tex) throw new Error("Stage: failed to register WebGPU RenderTarget texture");
		const src = tex.source[0];
		this.ensureSourceBindGroup(src);
		const gpuEntry = this.texCache.get(src);
		const rtCamera = new Camera(w, h, true);
		let lazy2D = null;
		let lazyCanvas = null;
		let lastUsed2D = false;
		return {
			key,
			width: w,
			height: h,
			texture: tex,
			camera: rtCamera,
			_gpuEntry: gpuEntry,
			_markGpuRendered: () => {
				lastUsed2D = false;
			},
			_render2DCallback: (cb, cam) => {
				if (!lazy2D || !lazyCanvas) {
					const doc = this.canvas?.ownerDocument ?? (typeof document !== "undefined" ? document : void 0);
					if (!doc) throw new Error("Stage: ownerDocument unavailable for 2D callback RenderTarget");
					lazyCanvas = doc.createElement("canvas");
					lazyCanvas.width = w;
					lazyCanvas.height = h;
					lazy2D = new Renderer2D(lazyCanvas, w, h);
				}
				cam.syncMetrics();
				cb(lazy2D, cam);
				this.extractAndUploadTexture(gpuEntry.tex, lazyCanvas, w, h, true);
				lastUsed2D = true;
			},
			readPixels: (out) => {
				const byteLen = w * h * 4;
				const dst = out && out.length >= byteLen ? out : new Uint8Array(byteLen);
				if (lastUsed2D && lazy2D) {
					const img = lazy2D.ctx.getImageData(0, 0, w, h);
					dst.set(img.data.subarray(0, byteLen));
					return dst;
				}
				if (typeof this.device._readBufferSync === "function") {
					const bytesPerRow = w * 4 + 255 & -256;
					const totalBuf = bytesPerRow * h;
					const tmpBuf = this.device.createBuffer({
						size: totalBuf,
						usage: 9
					});
					const enc = this.device.createCommandEncoder();
					enc.copyTextureToBuffer({ texture: gpuEntry.tex }, {
						buffer: tmpBuf,
						offset: 0,
						bytesPerRow,
						rowsPerImage: h
					}, [
						w,
						h,
						1
					]);
					this.device.queue.submit([enc.finish()]);
					if (bytesPerRow === w * 4) this.device._readBufferSync(tmpBuf, dst, byteLen);
					else {
						const raw = new Uint8Array(totalBuf);
						this.device._readBufferSync(tmpBuf, raw, totalBuf);
						for (let y = 0; y < h; y++) dst.set(raw.subarray(y * bytesPerRow, y * bytesPerRow + w * 4), y * w * 4);
					}
					try {
						tmpBuf.destroy?.();
					} catch {}
					return dst;
				}
				return dst;
			},
			destroy: () => {
				lazy2D?.destroy();
				try {
					gpuEntry.tex?.destroy?.();
				} catch {}
				textures.remove(key);
			}
		};
	}
	/** Render a `DisplayList` natively on the GPU into an offscreen `StageRenderTarget` (zero CPU Canvas2D copy!). */
	renderToTarget(target, content, camera = target.camera) {
		const ext = target;
		if (typeof content === "function") {
			ext._render2DCallback?.(content, camera);
			return;
		}
		const entry = ext._gpuEntry ?? this.texCache.get(target.texture.source[0]);
		if (!entry) return;
		ext._markGpuRendered?.();
		this.executePass(entry.view, "rgba8unorm", target.width, target.height, content, camera, false);
	}
	destroy() {
		this.removeAllListeners();
		try {
			this.globalsBuf?.destroy?.();
			this.vbo?.destroy?.();
			this.ibo?.destroy?.();
			this.sdfCornerVbo?.destroy?.();
			this.sdfInstVbo?.destroy?.();
			this.sdfQuadIbo?.destroy?.();
			this.dummyEntry?.tex?.destroy?.();
			this.offscreenTex?.destroy?.();
			this.readbackBuf?.destroy?.();
		} catch {}
	}
};
registerWebGpuRenderer((canvas, width, height, opts) => new RendererWebGpu(canvas, width, height, opts));
export { RendererWebGpu, requestWebGpuDevice, unpremultiplyRgbaInPlace };
