import "./types-CXsCvp1p.js";
import { n as Game } from "./game-F5ojPpeI.js";
import { unpremultiplyRgbaInPlace } from "./renderer-webgpu.js";
import { n as openWgpuNativeFfi, r as requestHeadlessWebGpu, t as openDawnWebGpu } from "./webgpu-headless-CWvTpQV6.js";
import { buildSceneDigest } from "./trace.js";
import { computeSceneEnvelope, computeShotTimingBudget, computeSubtitleCues, decodeWavMonoPcm, extractRmsEnvelope, measureSubtitleUnits, mountSubtitleOverlay, parseAnnotatedScript, resolveScriptAnchors, segmentSubtitleClauses, validateShotTimings } from "./subtitles.js";
// src/headless.ts
let pngCrcTable = null;
function getPngCrcTable() {
	if (pngCrcTable) return pngCrcTable;
	const table = /* @__PURE__ */ new Uint32Array(256);
	for (let n = 0; n < 256; n++) {
		let c = n;
		for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ c >>> 1 : c >>> 1;
		table[n] = c >>> 0;
	}
	pngCrcTable = table;
	return table;
}
function pngCrc32(buf, start, len) {
	const table = getPngCrcTable();
	let c = 0xffffffff;
	for (let i = 0; i < len; i++) c = table[(c ^ buf[start + i]) & 255] ^ c >>> 8;
	return (c ^ 0xffffffff) >>> 0;
}
/** Zero-dependency pure-TS RGBA8888 -> PNG encoder (used when running pure WebGPU/WebGL without `@napi-rs/canvas`). */
function encodeRgbaToPngFallback(rgba, width, height) {
	const rowStride = width * 4;
	const rawLen = height * (1 + rowStride);
	const raw = new Uint8Array(rawLen);
	let s1 = 1;
	let s2 = 0;
	let dstOff = 0;
	for (let y = 0; y < height; y++) {
		raw[dstOff++] = 0;
		s2 = (s2 + s1) % 65521;
		const srcRow = y * rowStride;
		for (let x = 0; x < rowStride; x++) {
			const b = rgba[srcRow + x];
			raw[dstOff++] = b;
			s1 = (s1 + b) % 65521;
			s2 = (s2 + s1) % 65521;
		}
	}
	const adler = (s2 << 16 | s1) >>> 0;
	const numBlocks = Math.max(1, Math.ceil(rawLen / 65535));
	const idatDataLen = 2 + rawLen + numBlocks * 5 + 4;
	const out = new Uint8Array(57 + idatDataLen);
	const dv = new DataView(out.buffer);
	out.set([
		137,
		80,
		78,
		71,
		13,
		10,
		26,
		10
	], 0);
	dv.setUint32(8, 13, false);
	out.set([
		73,
		72,
		68,
		82
	], 12);
	dv.setUint32(16, width, false);
	dv.setUint32(20, height, false);
	out[24] = 8;
	out[25] = 6;
	out[26] = 0;
	out[27] = 0;
	out[28] = 0;
	dv.setUint32(29, pngCrc32(out, 12, 17), false);
	dv.setUint32(33, idatDataLen, false);
	out.set([
		73,
		68,
		65,
		84
	], 37);
	let p = 41;
	out[p++] = 120;
	out[p++] = 1;
	let rem = rawLen;
	let rOff = 0;
	while (rem > 0 || rOff === 0) {
		const chunk = Math.min(65535, rem);
		const isFinal = rem - chunk <= 0 ? 1 : 0;
		out[p++] = isFinal;
		out[p++] = chunk & 255;
		out[p++] = chunk >>> 8 & 255;
		const nlen = ~chunk & 65535;
		out[p++] = nlen & 255;
		out[p++] = nlen >>> 8 & 255;
		if (chunk > 0) {
			out.set(raw.subarray(rOff, rOff + chunk), p);
			p += chunk;
			rOff += chunk;
			rem -= chunk;
		}
		if (isFinal) break;
	}
	dv.setUint32(p, adler, false);
	p += 4;
	dv.setUint32(p, pngCrc32(out, 37, 4 + idatDataLen), false);
	p += 4;
	dv.setUint32(p, 0, false);
	out.set([
		73,
		69,
		78,
		68
	], p + 4);
	dv.setUint32(p + 8, pngCrc32(out, p + 4, 4), false);
	return out;
}
function createGpuStubCanvas(width, height) {
	return {
		width,
		height,
		getContext() {
			return null;
		}
	};
}
function createVirtualDomHost(createCanvas, width, height) {
	const winStub = {
		innerWidth: width,
		innerHeight: height,
		devicePixelRatio: 1,
		addEventListener() {},
		removeEventListener() {},
		requestAnimationFrame() {
			return 0;
		},
		cancelAnimationFrame() {}
	};
	const docStub = {
		defaultView: winStub,
		hidden: false,
		activeElement: null,
		body: null,
		getElementById() {
			return null;
		},
		createElement(tag) {
			if (String(tag).toLowerCase() === "canvas") return decorateCanvas(createCanvas(1, 1));
			return {
				style: {},
				addEventListener() {},
				removeEventListener() {}
			};
		}
	};
	function decorateCanvas(raw) {
		const target = raw;
		if (!target.style) target.style = {};
		if (!("ownerDocument" in target)) Object.defineProperty(target, "ownerDocument", {
			value: docStub,
			configurable: true,
			enumerable: false
		});
		if (!("parentNode" in target)) target.parentNode = null;
		if (typeof target.addEventListener !== "function") target.addEventListener = () => {};
		if (typeof target.removeEventListener !== "function") target.removeEventListener = () => {};
		if (typeof target.remove !== "function") target.remove = () => {};
		if (typeof target.getBoundingClientRect !== "function") target.getBoundingClientRect = () => ({
			x: 0,
			y: 0,
			left: 0,
			top: 0,
			right: raw.width,
			bottom: raw.height,
			width: raw.width,
			height: raw.height,
			toJSON: () => ({})
		});
		return raw;
	}
	return {
		rootCanvas: decorateCanvas(createCanvas(width, height)),
		doc: docStub,
		win: winStub
	};
}
/**
* Create a deterministic, zero-browser Stage instance backed by any Canvas2D implementation
* (such as `@napi-rs/canvas` in Node) for AI-agent drawing, CI visual assertions, and 60 FPS video rendering.
*/
function createHeadlessStage(options) {
	const width = Math.max(1, Math.round(options.width ?? 1280));
	const height = Math.max(1, Math.round(options.height ?? 720));
	const fps = Math.max(1, Math.min(240, options.fps ?? 60));
	const dt = 1e3 / fps;
	if (!options.createCanvas && !options.gpuDevice && !options.glContext) throw new Error("createHeadlessStage: pass createCanvas (e.g. from @napi-rs/canvas) for Canvas2D, or use await createHeadlessStageAsync({ renderer: \"webgpu\" | \"auto\", ... })");
	if (options.Path2D && typeof globalThis.Path2D !== "function") globalThis.Path2D = options.Path2D;
	const { rootCanvas } = createVirtualDomHost(options.createCanvas ?? createGpuStubCanvas, width, height);
	const game = new Game({
		type: options.gpuDevice ? 3 : options.glContext ? 2 : 1,
		canvas: rootCanvas,
		context: options.glContext ?? void 0,
		gpuDevice: options.gpuDevice ?? void 0,
		gpuContext: null,
		gpuFormat: options.gpuFormat ?? "rgba8unorm",
		width,
		height,
		backgroundColor: options.backgroundColor ?? "#12161f",
		transparent: options.transparent ?? false,
		pixelArt: options.pixelArt ?? false,
		autoStart: false,
		input: { keyboard: true },
		plugins: options.plugins,
		scene: options.scene
	});
	const primaryScene = game.scene.scenes[0];
	if (!primaryScene) throw new Error("createHeadlessStage: scene failed to initialize");
	let simCursorMs = 0;
	game.renderer.render(primaryScene._displayList, primaryScene.cameras.main);
	const step = (frames = 1) => {
		const count = Math.max(0, Math.floor(frames));
		for (let i = 0; i < count; i++) {
			simCursorMs += dt;
			game.step(simCursorMs, dt);
		}
		return game.clock.snapshot();
	};
	const fastForward = (frames = 1) => {
		const count = Math.max(0, Math.floor(frames));
		for (let i = 0; i < count; i++) {
			simCursorMs += dt;
			game.stepSimOnly(simCursorMs, dt);
		}
		return game.clock.snapshot();
	};
	const stepToMs = (targetSimTimeMs) => {
		while (simCursorMs + dt * .5 <= targetSimTimeMs) {
			simCursorMs += dt;
			game.step(simCursorMs, dt);
		}
		return game.clock.snapshot();
	};
	const stepToFrame = (targetFrameSeq) => {
		const target = Math.max(0, Math.floor(targetFrameSeq));
		while (game.clock.frameSeq < target) {
			simCursorMs += dt;
			game.step(simCursorMs, dt);
		}
		return game.clock.snapshot();
	};
	const syncGpuPixelsToRootCanvas = (rgba) => {
		const cw = rootCanvas.width || width;
		const ch = rootCanvas.height || height;
		const ctx = rootCanvas.getContext("2d");
		if (!ctx) return;
		if (typeof ctx.createImageData === "function" && typeof ctx.putImageData === "function") {
			const imgData = ctx.createImageData(cw, ch);
			imgData.data.set(rgba.subarray(0, cw * ch * 4));
			ctx.putImageData(imgData, 0, 0);
		}
	};
	const toRgbaInto = (out) => {
		const cw = rootCanvas.width || width;
		const ch = rootCanvas.height || height;
		const byteLen = cw * ch * 4;
		const dst = out && out.byteLength >= byteLen ? out : new Uint8Array(byteLen);
		if (game.renderer.type === 3) return game.renderer.readPixelsSync(dst);
		if (game.renderer.type === 2 && game.renderer.gl) {
			const gl = game.renderer.gl;
			gl.readPixels(0, 0, cw, ch, gl.RGBA, gl.UNSIGNED_BYTE, dst);
			return game.transparent || primaryScene.cameras.main.transparent ? unpremultiplyRgbaInPlace(dst) : dst;
		}
		const ctx = rootCanvas.getContext("2d");
		if (!ctx) throw new Error("HeadlessStage.toRgbaInto: 2D context unavailable");
		const img = ctx.getImageData(0, 0, cw, ch);
		dst.set(img.data.subarray(0, byteLen));
		return dst;
	};
	const toRgba = () => {
		const cw = rootCanvas.width || width;
		const ch = rootCanvas.height || height;
		if (game.renderer.type === 3) return game.renderer.readPixelsSync();
		if (game.renderer.type === 2 && game.renderer.gl) {
			const gl = game.renderer.gl;
			const out = new Uint8Array(cw * ch * 4);
			gl.readPixels(0, 0, cw, ch, gl.RGBA, gl.UNSIGNED_BYTE, out);
			return game.transparent || primaryScene.cameras.main.transparent ? unpremultiplyRgbaInPlace(out) : out;
		}
		const ctx = rootCanvas.getContext("2d");
		if (!ctx) throw new Error("HeadlessStage.toRgba: 2D context unavailable");
		const img = ctx.getImageData(0, 0, cw, ch);
		return new Uint8Array(img.data.buffer, img.data.byteOffset, img.data.byteLength);
	};
	const toRgbaIntoAsync = async (out) => {
		if (game.renderer.type === 3) {
			const byteLen = (rootCanvas.width || width) * (rootCanvas.height || height) * 4;
			const dst = out && out.byteLength >= byteLen ? out : new Uint8Array(byteLen);
			return game.renderer.readPixelsAsync(dst);
		}
		return toRgbaInto(out);
	};
	const toRgbaAsync = async () => {
		if (game.renderer.type === 3) return game.renderer.readPixelsAsync();
		return toRgba();
	};
	const toPng = () => {
		const cw = rootCanvas.width || width;
		const ch = rootCanvas.height || height;
		const rgba = game.renderer.type !== 1 ? toRgba() : null;
		if (rgba) syncGpuPixelsToRootCanvas(rgba);
		if (typeof rootCanvas.toBuffer === "function") {
			const buf = rootCanvas.toBuffer("image/png");
			return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
		}
		if (rgba) return encodeRgbaToPngFallback(rgba, cw, ch);
		return encodeRgbaToPngFallback(toRgba(), cw, ch);
	};
	const toPngAsync = async () => {
		const cw = rootCanvas.width || width;
		const ch = rootCanvas.height || height;
		const rgba = game.renderer.type !== 1 ? await toRgbaAsync() : null;
		if (rgba) syncGpuPixelsToRootCanvas(rgba);
		if (typeof rootCanvas.toBuffer === "function") {
			const buf = rootCanvas.toBuffer("image/png");
			return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
		}
		if (rgba) return encodeRgbaToPngFallback(rgba, cw, ch);
		return encodeRgbaToPngFallback(await toRgbaAsync(), cw, ch);
	};
	const digest = (digestOpts) => buildSceneDigest(primaryScene, digestOpts);
	const recordFrames = async (recOpts) => {
		const totalFrames = recOpts.frames !== void 0 ? Math.max(1, Math.floor(recOpts.frames)) : Math.max(1, Math.round((recOpts.durationMs ?? 1e3) / 1e3 * fps));
		const digestEvery = Math.max(0, Math.floor(recOpts.digestEvery ?? 0));
		let sharedRgba = recOpts.reuseFrameBuffer ? new Uint8Array((rootCanvas.width || width) * (rootCanvas.height || height) * 4) : null;
		for (let i = 0; i < totalFrames; i++) {
			if (i > 0 || game.clock.frameSeq === 0) {
				simCursorMs += dt;
				game.step(simCursorMs, dt);
			}
			const snapDigest = digestEvery > 0 && i % digestEvery === 0 ? digest(recOpts.digestOptions) : void 0;
			let frameRgba;
			if (game.renderer.type === 3) {
				if (sharedRgba) {
					sharedRgba = await toRgbaIntoAsync(sharedRgba);
					frameRgba = sharedRgba;
				} else frameRgba = await toRgbaAsync();
			} else if (sharedRgba) {
				sharedRgba = toRgbaInto(sharedRgba);
				frameRgba = sharedRgba;
			} else frameRgba = toRgba();
			await recOpts.onFrame({
				index: i,
				frameSeq: game.clock.frameSeq,
				simTimeMs: Math.round(simCursorMs),
				rgba: frameRgba,
				digest: snapDigest
			});
		}
		return game.clock.snapshot();
	};
	const self = {
		game,
		scene: primaryScene,
		canvas: rootCanvas,
		backend: options.backend ?? (game.renderer.type === 3 ? "webgpu" : game.renderer.type === 2 ? "webgl" : "canvas2d"),
		width,
		height,
		fps,
		frameDurationMs: dt,
		step,
		fastForward,
		stepToMs,
		stepToFrame,
		pointerDown: (x, y, button = 0) => game.kernel.dispatchInput({
			kind: "pointerdown",
			x,
			y,
			button,
			source: "headless"
		}),
		pointerMove: (x, y) => game.kernel.dispatchInput({
			kind: "pointermove",
			x,
			y,
			source: "headless"
		}),
		pointerUp: (x, y, button = 0) => game.kernel.dispatchInput({
			kind: "pointerup",
			x,
			y,
			button,
			source: "headless"
		}),
		keyDown: (code, key) => game.kernel.dispatchInput({
			kind: "keydown",
			code,
			key,
			source: "headless"
		}),
		keyUp: (code, key) => game.kernel.dispatchInput({
			kind: "keyup",
			code,
			key,
			source: "headless"
		}),
		toRgba,
		toRgbaInto,
		toRgbaAsync,
		toRgbaIntoAsync,
		toPng,
		toPngAsync,
		digest,
		recordFrames,
		encodeVideo: (encOpts) => encodeVideoWithFfmpeg(self, encOpts),
		destroy: () => {
			game.destroy(false);
			options.onDestroy?.();
		}
	};
	return self;
}
const dynamicImportHeadless = (specifier) => import(
	/* @vite-ignore */
	specifier
);
async function tryAutoDiscoverCanvasFactory() {
	try {
		const mod = await dynamicImportHeadless("@napi-rs/canvas");
		if (mod && typeof mod.createCanvas === "function") return {
			createCanvas: mod.createCanvas,
			Path2D: mod.Path2D
		};
	} catch {}
	const proc = globalThis.process;
	if (!proc || typeof proc.cwd !== "function") return {};
	try {
		const [modNs, pathNs] = await Promise.all([dynamicImportHeadless("node:module"), dynamicImportHeadless("node:path")]);
		const mod = modNs.createRequire(pathNs.join(proc.cwd(), "__stage_canvas_resolve__.cjs"))("@napi-rs/canvas");
		if (mod && typeof mod.createCanvas === "function") return {
			createCanvas: mod.createCanvas,
			Path2D: mod.Path2D
		};
	} catch {}
	return {};
}
/**
* Turnkey async headless Stage initializer across **Bun**, **Node.js**, and **Deno**:
* - Automatically discovers native Headless WebGPU (`wgpu-native` FFI -> Dawn `webgpu` -> `navigator.gpu`) when `renderer` is `'auto'` (default) or `'webgpu'`
* - Automatically discovers `@napi-rs/canvas` (`createCanvas` & `Path2D`) if installed when `createCanvas` is omitted (and runs pure-GPU scenes with zero npm dependencies!)
* - Manages `GPUDevice` cleanup automatically inside `stage.destroy()` and exposes the active backend via `stage.backend`
*/
async function createHeadlessStageAsync(options) {
	const mode = options.renderer ?? "auto";
	let createCanvas = options.createCanvas;
	let path2DCtor = options.Path2D;
	if (!createCanvas) {
		const discovered = await tryAutoDiscoverCanvasFactory();
		createCanvas = discovered.createCanvas;
		if (!path2DCtor && discovered.Path2D) path2DCtor = discovered.Path2D;
	}
	let gpu = null;
	if (mode === "webgpu" || mode === "auto") {
		gpu = await requestHeadlessWebGpu(options.webgpu);
		if (!gpu && mode === "webgpu") throw new Error("createHeadlessStageAsync: WebGPU requested (renderer: \"webgpu\") but no native WebGPU backend was found. Set STAGE_WGPU_LIB=/path/to/libwgpu_native.{so,dylib,dll}, install the \"webgpu\" (Dawn) package, run on Deno with --unstable-webgpu, or pass renderer: \"auto\" to allow Canvas2D fallback.");
	}
	if (!gpu && !options.glContext && !createCanvas) throw new Error("createHeadlessStageAsync: neither a Headless WebGPU backend nor @napi-rs/canvas was found; install @napi-rs/canvas or configure WebGPU.");
	return createHeadlessStage({
		...options,
		createCanvas,
		Path2D: path2DCtor,
		gpuDevice: gpu?.device ?? null,
		gpuFormat: gpu?.format,
		backend: gpu ? gpu.backend : options.glContext ? "webgl" : "canvas2d",
		onDestroy: () => {
			options.onDestroy?.();
			gpu?.destroy();
		}
	});
}
/** Alias for `createHeadlessStageAsync` (`await openHeadlessStage({ renderer: 'webgpu', scene })`). */
const openHeadlessStage = createHeadlessStageAsync;
/**
* Step a `HeadlessStage` across target keyframes and composite a single multi-panel
* storyboard contact sheet + paired `SceneDigest` array so AI agents can visually and
* structurally inspect an entire 60 FPS animation in one shot.
*/
function renderStoryboard(stage, options) {
	const frames = [...options.frames].sort((a, b) => a - b);
	if (frames.length === 0) throw new Error("renderStoryboard: frames array must not be empty");
	const cols = Math.max(1, Math.min(frames.length, Math.floor(options.columns ?? 3)));
	const rows = Math.ceil(frames.length / cols);
	const scale = Math.max(.1, Math.min(2, options.tileScale ?? .5));
	const gap = Math.max(0, Math.round(options.gap ?? 12));
	const tileW = Math.max(1, Math.round(stage.width * scale));
	const tileH = Math.max(1, Math.round(stage.height * scale));
	const sheetW = cols * tileW + (cols + 1) * gap;
	const sheetH = rows * tileH + (rows + 1) * gap;
	const sheet = options.createCanvas(sheetW, sheetH);
	const ctx = sheet.getContext("2d");
	if (!ctx) throw new Error("renderStoryboard: 2D context unavailable");
	ctx.fillStyle = "#0d1017";
	ctx.fillRect(0, 0, sheetW, sheetH);
	const digests = [];
	for (let i = 0; i < frames.length; i++) {
		const targetFrame = frames[i];
		if (targetFrame > 0) stage.stepToFrame(targetFrame);
		digests.push(stage.digest(options.digestOptions));
		const col = i % cols;
		const row = Math.floor(i / cols);
		const tx = gap + col * (tileW + gap);
		const ty = gap + row * (tileH + gap);
		if (stage.game.renderer.type !== 1) {
			const c2d = stage.canvas.getContext("2d");
			if (c2d && typeof c2d.createImageData === "function" && typeof c2d.putImageData === "function") {
				const rgba = stage.toRgba();
				const imgData = c2d.createImageData(stage.width, stage.height);
				imgData.data.set(rgba.subarray(0, stage.width * stage.height * 4));
				c2d.putImageData(imgData, 0, 0);
			}
		}
		ctx.drawImage(stage.canvas, 0, 0, stage.width, stage.height, tx, ty, tileW, tileH);
		ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
		ctx.lineWidth = 1;
		ctx.strokeRect(tx + .5, ty + .5, tileW - 1, tileH - 1);
		if (options.labels !== false) {
			const snap = stage.game.clock.snapshot();
			const label = `#${String(snap.frameSeq).padStart(3, "0")} · ${snap.simTimeMs}ms`;
			ctx.fillStyle = "rgba(13, 16, 23, 0.82)";
			ctx.fillRect(tx + 8, ty + 8, 126, 22);
			ctx.fillStyle = "#e2e8f0";
			ctx.font = "bold 11px monospace";
			ctx.fillText(label, tx + 14, ty + 23);
		}
	}
	let png = null;
	if (typeof sheet.toBuffer === "function") {
		const raw = sheet.toBuffer("image/png");
		png = new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
	}
	return {
		width: sheetW,
		height: sheetH,
		canvas: sheet,
		png,
		digests
	};
}
/**
* Deterministic stereo audio timeline mixer for pairing `@holtjs/stage/audio` procedural foley &
* chiptune cues with 60 FPS headless video renders. Exports ready-to-mux stereo 16-bit `.wav` bytes.
*/
function createAudioTimeline(options = {}) {
	const sampleRate = Math.max(8e3, Math.round(options.sampleRate ?? 44100));
	const cues = [];
	const addAtMs = (timeMs, monoSamples, cueOpts = {}) => {
		if (!monoSamples || monoSamples.length === 0) return;
		const gain = Math.max(0, cueOpts.gain ?? .75);
		const angle = (Math.max(-1, Math.min(1, cueOpts.pan ?? 0)) + 1) * Math.PI / 4;
		cues.push({
			startSample: Math.max(0, Math.round(Math.max(0, timeMs) / 1e3 * sampleRate)),
			samples: monoSamples,
			gainL: Math.cos(angle) * gain,
			gainR: Math.sin(angle) * gain
		});
	};
	const addAtFrame = (frame, fps, monoSamples, cueOpts) => {
		addAtMs(Math.max(0, frame) / Math.max(1, fps) * 1e3, monoSamples, cueOpts);
	};
	const toStereoPcm16 = (durationMs) => {
		const totalFrames = Math.max(1, Math.ceil(Math.max(1, durationMs) / 1e3 * sampleRate));
		const mixL = new Float32Array(totalFrames);
		const mixR = new Float32Array(totalFrames);
		for (let c = 0; c < cues.length; c++) {
			const cue = cues[c];
			const src = cue.samples;
			const start = cue.startSample;
			if (start >= totalFrames) continue;
			const end = Math.min(totalFrames, start + src.length);
			const gL = cue.gainL;
			const gR = cue.gainR;
			for (let i = start, s = 0; i < end; i++, s++) {
				const v = src[s];
				mixL[i] += v * gL;
				mixR[i] += v * gR;
			}
		}
		const pcm = new Int16Array(totalFrames * 2);
		for (let i = 0; i < totalFrames; i++) {
			const l = Math.tanh(mixL[i]);
			const r = Math.tanh(mixR[i]);
			pcm[i * 2] = Math.max(-32768, Math.min(32767, Math.round(l * 32767)));
			pcm[i * 2 + 1] = Math.max(-32768, Math.min(32767, Math.round(r * 32767)));
		}
		return pcm;
	};
	const toWav = (durationMs) => {
		const pcm = toStereoPcm16(durationMs);
		const numChannels = 2;
		const bitsPerSample = 16;
		const byteRate = sampleRate * numChannels * bitsPerSample / 8;
		const blockAlign = 4;
		const dataBytes = pcm.byteLength;
		const buf = new ArrayBuffer(44 + dataBytes);
		const view = new DataView(buf);
		const writeAscii = (offset, str) => {
			for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
		};
		writeAscii(0, "RIFF");
		view.setUint32(4, 36 + dataBytes, true);
		writeAscii(8, "WAVE");
		writeAscii(12, "fmt ");
		view.setUint32(16, 16, true);
		view.setUint16(20, 1, true);
		view.setUint16(22, numChannels, true);
		view.setUint32(24, sampleRate, true);
		view.setUint32(28, byteRate, true);
		view.setUint16(32, blockAlign, true);
		view.setUint16(34, bitsPerSample, true);
		writeAscii(36, "data");
		view.setUint32(40, dataBytes, true);
		new Uint8Array(buf, 44).set(new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength));
		return new Uint8Array(buf);
	};
	return {
		sampleRate,
		addAtMs,
		addAtFrame,
		toStereoPcm16,
		toWav
	};
}
/**
* Build deterministic `ffmpeg` CLI arguments that consume `rawvideo` (`RGBA8888`), `mjpeg`, or `png` frames from `stdin` (`pipe:0`),
* adapting container flags automatically for MP4 (`libx264` + `+faststart`) and WebM (`libvpx-vp9`).
*/
function buildFfmpegRawVideoArgs(options) {
	const w = Math.max(1, Math.round(options.width));
	const h = Math.max(1, Math.round(options.height));
	const fps = Math.max(1, Math.round(options.fps));
	const inFmt = options.inputFormat ?? "rawvideo";
	const wantAlpha = Boolean(options.alpha);
	const isWebm = /\.webm$/i.test(options.outputPath);
	const isMov = /\.mov$/i.test(options.outputPath);
	const vCodec = options.videoCodec ?? (wantAlpha ? isMov ? "qtrle" : "libvpx-vp9" : isWebm ? "libvpx-vp9" : "libx264");
	const isVp9 = vCodec.includes("vp9") || vCodec.includes("vp8");
	const isQtrle = vCodec === "qtrle" || vCodec === "png";
	const isProres = vCodec.includes("prores");
	const args = ["-y"];
	if (inFmt === "mjpeg" || inFmt === "png") args.push("-f", "image2pipe", "-vcodec", inFmt, "-r", String(fps), "-i", "pipe:0");
	else args.push("-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${w}x${h}`, "-r", String(fps), "-i", "pipe:0");
	if (options.audioWavPath) args.push("-i", options.audioWavPath);
	args.push("-c:v", vCodec);
	if (isQtrle) args.push("-pix_fmt", options.outputPixelFormat ?? (vCodec === "png" ? "rgba" : "argb"));
	else if (isProres) args.push("-pix_fmt", options.outputPixelFormat ?? (wantAlpha ? "yuva444p10le" : "yuv422p10le"));
	else if (isVp9) {
		args.push("-b:v", "0", "-crf", String(options.crf ?? (wantAlpha ? 24 : 28)), "-deadline", "realtime", "-cpu-used", "8");
		if (wantAlpha) args.push("-auto-alt-ref", "0");
		args.push("-pix_fmt", options.outputPixelFormat ?? (wantAlpha ? "yuva420p" : "yuv420p"));
	} else {
		if (options.preset !== "") args.push("-preset", options.preset ?? "veryfast");
		args.push("-crf", String(options.crf ?? 19), "-pix_fmt", options.outputPixelFormat ?? "yuv420p");
	}
	if (options.audioWavPath) args.push("-c:a", options.audioCodec ?? (isWebm ? "libopus" : "aac"), "-b:a", options.audioBitrate ?? "160k", "-shortest");
	if (options.extraArgs && options.extraArgs.length > 0) args.push(...options.extraArgs);
	if (isWebm || isVp9 && !isMov) {
		if (isWebm) args.push("-f", "webm");
		args.push(options.outputPath);
	} else if (isMov || isQtrle || isProres) args.push(options.outputPath);
	else args.push("-movflags", "+faststart", options.outputPath);
	return args;
}
const JPEG_ZIGZAG = new Uint8Array([
	0,
	1,
	8,
	16,
	9,
	2,
	3,
	10,
	17,
	24,
	32,
	25,
	18,
	11,
	4,
	5,
	12,
	19,
	26,
	33,
	40,
	48,
	41,
	34,
	27,
	20,
	13,
	6,
	7,
	14,
	21,
	28,
	35,
	42,
	49,
	56,
	57,
	50,
	43,
	36,
	29,
	22,
	15,
	23,
	30,
	37,
	44,
	51,
	58,
	59,
	52,
	45,
	38,
	31,
	39,
	46,
	53,
	60,
	61,
	54,
	47,
	55,
	62,
	63
]);
const JPEG_STD_LUM_Q = new Uint8Array([
	16,
	11,
	10,
	16,
	24,
	40,
	51,
	61,
	12,
	12,
	14,
	19,
	26,
	58,
	60,
	55,
	14,
	13,
	16,
	24,
	40,
	57,
	69,
	56,
	14,
	17,
	22,
	29,
	51,
	87,
	80,
	62,
	18,
	22,
	37,
	56,
	68,
	109,
	103,
	77,
	24,
	35,
	55,
	64,
	81,
	104,
	113,
	92,
	49,
	64,
	78,
	87,
	103,
	121,
	120,
	101,
	72,
	92,
	95,
	98,
	112,
	100,
	103,
	99
]);
const JPEG_STD_CHR_Q = new Uint8Array([
	17,
	18,
	24,
	47,
	99,
	99,
	99,
	99,
	18,
	21,
	26,
	66,
	99,
	99,
	99,
	99,
	24,
	26,
	56,
	99,
	99,
	99,
	99,
	99,
	47,
	66,
	99,
	99,
	99,
	99,
	99,
	99,
	99,
	99,
	99,
	99,
	99,
	99,
	99,
	99,
	99,
	99,
	99,
	99,
	99,
	99,
	99,
	99,
	99,
	99,
	99,
	99,
	99,
	99,
	99,
	99,
	99,
	99,
	99,
	99,
	99,
	99,
	99,
	99
]);
const JPEG_DC_LUM_NRCODES = new Uint8Array([
	0,
	0,
	1,
	5,
	1,
	1,
	1,
	1,
	1,
	1,
	0,
	0,
	0,
	0,
	0,
	0,
	0
]);
const JPEG_DC_LUM_VALS = new Uint8Array([
	0,
	1,
	2,
	3,
	4,
	5,
	6,
	7,
	8,
	9,
	10,
	11
]);
const JPEG_DC_CHR_NRCODES = new Uint8Array([
	0,
	0,
	3,
	1,
	1,
	1,
	1,
	1,
	1,
	1,
	1,
	1,
	0,
	0,
	0,
	0,
	0
]);
const JPEG_DC_CHR_VALS = new Uint8Array([
	0,
	1,
	2,
	3,
	4,
	5,
	6,
	7,
	8,
	9,
	10,
	11
]);
const JPEG_AC_LUM_NRCODES = new Uint8Array([
	0,
	0,
	2,
	1,
	3,
	3,
	2,
	4,
	3,
	5,
	5,
	4,
	4,
	0,
	0,
	1,
	125
]);
const JPEG_AC_LUM_VALS = new Uint8Array([
	1,
	2,
	3,
	0,
	4,
	17,
	5,
	18,
	33,
	49,
	65,
	6,
	19,
	81,
	97,
	7,
	34,
	113,
	20,
	50,
	129,
	145,
	161,
	8,
	35,
	66,
	177,
	193,
	21,
	82,
	209,
	240,
	36,
	51,
	98,
	114,
	130,
	9,
	10,
	22,
	23,
	24,
	25,
	26,
	37,
	38,
	39,
	40,
	41,
	42,
	52,
	53,
	54,
	55,
	56,
	57,
	58,
	67,
	68,
	69,
	70,
	71,
	72,
	73,
	74,
	83,
	84,
	85,
	86,
	87,
	88,
	89,
	90,
	99,
	100,
	101,
	102,
	103,
	104,
	105,
	106,
	115,
	116,
	117,
	118,
	119,
	120,
	121,
	122,
	131,
	132,
	133,
	134,
	135,
	136,
	137,
	138,
	146,
	147,
	148,
	149,
	150,
	151,
	152,
	153,
	154,
	162,
	163,
	164,
	165,
	166,
	167,
	168,
	169,
	170,
	178,
	179,
	180,
	181,
	182,
	183,
	184,
	185,
	186,
	194,
	195,
	196,
	197,
	198,
	199,
	200,
	201,
	202,
	210,
	211,
	212,
	213,
	214,
	215,
	216,
	217,
	218,
	225,
	226,
	227,
	228,
	229,
	230,
	231,
	232,
	233,
	234,
	241,
	242,
	243,
	244,
	245,
	246,
	247,
	248,
	249,
	250
]);
const JPEG_AC_CHR_NRCODES = new Uint8Array([
	0,
	0,
	2,
	1,
	2,
	4,
	4,
	3,
	4,
	7,
	5,
	4,
	4,
	0,
	1,
	2,
	119
]);
const JPEG_AC_CHR_VALS = new Uint8Array([
	0,
	1,
	2,
	3,
	17,
	4,
	5,
	33,
	49,
	6,
	18,
	65,
	81,
	7,
	97,
	113,
	19,
	34,
	50,
	129,
	8,
	20,
	66,
	145,
	161,
	177,
	193,
	9,
	35,
	51,
	82,
	240,
	21,
	98,
	114,
	209,
	10,
	22,
	36,
	52,
	225,
	37,
	241,
	23,
	24,
	25,
	26,
	38,
	39,
	40,
	41,
	42,
	53,
	54,
	55,
	56,
	57,
	58,
	67,
	68,
	69,
	70,
	71,
	72,
	73,
	74,
	83,
	84,
	85,
	86,
	87,
	88,
	89,
	90,
	99,
	100,
	101,
	102,
	103,
	104,
	105,
	106,
	115,
	116,
	117,
	118,
	119,
	120,
	121,
	122,
	130,
	131,
	132,
	133,
	134,
	135,
	136,
	137,
	138,
	146,
	147,
	148,
	149,
	150,
	151,
	152,
	153,
	154,
	162,
	163,
	164,
	165,
	166,
	167,
	168,
	169,
	170,
	178,
	179,
	180,
	181,
	182,
	183,
	184,
	185,
	186,
	194,
	195,
	196,
	197,
	198,
	199,
	200,
	201,
	202,
	210,
	211,
	212,
	213,
	214,
	215,
	216,
	217,
	218,
	226,
	227,
	228,
	229,
	230,
	231,
	232,
	233,
	234,
	242,
	243,
	244,
	245,
	246,
	247,
	248,
	249,
	250
]);
function buildJpegHuffTable(nrcodes, vals) {
	const code = /* @__PURE__ */ new Uint16Array(256);
	const len = /* @__PURE__ */ new Uint8Array(256);
	let p = 0;
	let c = 0;
	for (let l = 1; l <= 16; l++) {
		for (let i = 0; i < nrcodes[l]; i++) {
			const sym = vals[p++];
			code[sym] = c++;
			len[sym] = l;
		}
		c <<= 1;
	}
	return {
		code,
		len
	};
}
let jpegTablesCache = null;
function getJpegStaticTables() {
	if (jpegTablesCache) return jpegTablesCache;
	const cos = /* @__PURE__ */ new Float32Array(64);
	for (let u = 0; u < 8; u++) {
		const cu = u === 0 ? 1 / Math.SQRT2 : 1;
		for (let x = 0; x < 8; x++) cos[u * 8 + x] = .5 * cu * Math.cos((2 * x + 1) * u * Math.PI / 16);
	}
	jpegTablesCache = {
		dcLum: buildJpegHuffTable(JPEG_DC_LUM_NRCODES, JPEG_DC_LUM_VALS),
		dcChr: buildJpegHuffTable(JPEG_DC_CHR_NRCODES, JPEG_DC_CHR_VALS),
		acLum: buildJpegHuffTable(JPEG_AC_LUM_NRCODES, JPEG_AC_LUM_VALS),
		acChr: buildJpegHuffTable(JPEG_AC_CHR_NRCODES, JPEG_AC_CHR_VALS),
		cos
	};
	return jpegTablesCache;
}
/** Zero-dependency pure-TS RGBA8888 -> Baseline 4:4:4 JFIF JPEG encoder (fallback when `@napi-rs/canvas` is absent). */
function encodeRgbaToJpegFallback(rgba, width, height, quality = 90) {
	const tables = getJpegStaticTables();
	const qClamped = Math.max(1, Math.min(100, Math.round(quality)));
	const scale = qClamped < 50 ? Math.floor(5e3 / qClamped) : 200 - qClamped * 2;
	const dqtLum = /* @__PURE__ */ new Uint8Array(64);
	const dqtChr = /* @__PURE__ */ new Uint8Array(64);
	const invLum = /* @__PURE__ */ new Float32Array(64);
	const invChr = /* @__PURE__ */ new Float32Array(64);
	for (let i = 0; i < 64; i++) {
		const ql = Math.max(1, Math.min(255, Math.floor((JPEG_STD_LUM_Q[i] * scale + 50) / 100)));
		const qc = Math.max(1, Math.min(255, Math.floor((JPEG_STD_CHR_Q[i] * scale + 50) / 100)));
		dqtLum[JPEG_ZIGZAG[i]] = ql;
		dqtChr[JPEG_ZIGZAG[i]] = qc;
		invLum[i] = 1 / ql;
		invChr[i] = 1 / qc;
	}
	let cap = Math.max(4096, width * height + 1024);
	let out = new Uint8Array(cap);
	let pos = 0;
	const ensure = (extra) => {
		if (pos + extra <= cap) return;
		while (pos + extra > cap) cap *= 2;
		const next = new Uint8Array(cap);
		next.set(out.subarray(0, pos));
		out = next;
	};
	const pushByte = (b) => {
		if (pos >= cap) ensure(64);
		out[pos++] = b & 255;
	};
	const pushU16 = (v) => {
		ensure(2);
		out[pos++] = v >>> 8 & 255;
		out[pos++] = v & 255;
	};
	const pushArr = (arr) => {
		ensure(arr.length);
		for (let i = 0; i < arr.length; i++) out[pos++] = arr[i];
	};
	pushArr([
		255,
		216,
		255,
		224,
		0,
		16,
		74,
		70,
		73,
		70,
		0,
		1,
		1,
		0,
		0,
		1,
		0,
		1,
		0,
		0
	]);
	pushArr([
		255,
		219,
		0,
		132,
		0
	]);
	pushArr(dqtLum);
	pushByte(1);
	pushArr(dqtChr);
	pushArr([
		255,
		192,
		0,
		17,
		8
	]);
	pushU16(height);
	pushU16(width);
	pushArr([
		3,
		1,
		17,
		0,
		2,
		17,
		1,
		3,
		17,
		1
	]);
	const dhtLen = 2 + (17 + JPEG_DC_LUM_VALS.length) + (17 + JPEG_AC_LUM_VALS.length) + (17 + JPEG_DC_CHR_VALS.length) + (17 + JPEG_AC_CHR_VALS.length);
	pushArr([255, 196]);
	pushU16(dhtLen);
	pushByte(0);
	pushArr(JPEG_DC_LUM_NRCODES.subarray(1));
	pushArr(JPEG_DC_LUM_VALS);
	pushByte(16);
	pushArr(JPEG_AC_LUM_NRCODES.subarray(1));
	pushArr(JPEG_AC_LUM_VALS);
	pushByte(1);
	pushArr(JPEG_DC_CHR_NRCODES.subarray(1));
	pushArr(JPEG_DC_CHR_VALS);
	pushByte(17);
	pushArr(JPEG_AC_CHR_NRCODES.subarray(1));
	pushArr(JPEG_AC_CHR_VALS);
	pushArr([
		255,
		218,
		0,
		12,
		3,
		1,
		0,
		2,
		17,
		3,
		17,
		0,
		63,
		0
	]);
	let bitBuf = 0;
	let bitCnt = 0;
	const writeBits = (val, nbits) => {
		bitBuf = bitBuf << nbits | val & (1 << nbits) - 1;
		bitCnt += nbits;
		while (bitCnt >= 8) {
			bitCnt -= 8;
			const b = bitBuf >>> bitCnt & 255;
			pushByte(b);
			if (b === 255) pushByte(0);
		}
	};
	const blkY = /* @__PURE__ */ new Float32Array(64);
	const blkCb = /* @__PURE__ */ new Float32Array(64);
	const blkCr = /* @__PURE__ */ new Float32Array(64);
	const tmp = /* @__PURE__ */ new Float32Array(64);
	const qzz = /* @__PURE__ */ new Int32Array(64);
	const cos = tables.cos;
	const encodeBlock = (blk, invQ, prevDc, dcT, acT) => {
		for (let r = 0; r < 8; r++) {
			const rOff = r * 8;
			for (let u = 0; u < 8; u++) {
				const uOff = u * 8;
				tmp[rOff + u] = blk[rOff] * cos[uOff] + blk[rOff + 1] * cos[uOff + 1] + blk[rOff + 2] * cos[uOff + 2] + blk[rOff + 3] * cos[uOff + 3] + blk[rOff + 4] * cos[uOff + 4] + blk[rOff + 5] * cos[uOff + 5] + blk[rOff + 6] * cos[uOff + 6] + blk[rOff + 7] * cos[uOff + 7];
			}
		}
		for (let u = 0; u < 8; u++) for (let v = 0; v < 8; v++) {
			const vOff = v * 8;
			const val = tmp[u] * cos[vOff] + tmp[8 + u] * cos[vOff + 1] + tmp[16 + u] * cos[vOff + 2] + tmp[24 + u] * cos[vOff + 3] + tmp[32 + u] * cos[vOff + 4] + tmp[40 + u] * cos[vOff + 5] + tmp[48 + u] * cos[vOff + 6] + tmp[56 + u] * cos[vOff + 7];
			const idx = v * 8 + u;
			qzz[JPEG_ZIGZAG[idx]] = Math.round(val * invQ[idx]);
		}
		const dc = qzz[0];
		const diff = dc - prevDc;
		if (diff === 0) writeBits(dcT.code[0], dcT.len[0]);
		else {
			const absD = diff < 0 ? -diff : diff;
			const cat = 32 - Math.clz32(absD);
			writeBits(dcT.code[cat], dcT.len[cat]);
			writeBits(diff < 0 ? diff - 1 : diff, cat);
		}
		let end0 = 63;
		while (end0 > 0 && qzz[end0] === 0) end0--;
		if (end0 === 0) {
			writeBits(acT.code[0], acT.len[0]);
			return dc;
		}
		let i = 1;
		while (i <= end0) {
			const start = i;
			while (qzz[i] === 0 && i <= end0) i++;
			let nrZeroes = i - start;
			while (nrZeroes >= 16) {
				writeBits(acT.code[240], acT.len[240]);
				nrZeroes -= 16;
			}
			const ac = qzz[i];
			const absAc = ac < 0 ? -ac : ac;
			const cat = 32 - Math.clz32(absAc);
			const sym = nrZeroes << 4 | cat;
			writeBits(acT.code[sym], acT.len[sym]);
			writeBits(ac < 0 ? ac - 1 : ac, cat);
			i++;
		}
		if (end0 < 63) writeBits(acT.code[0], acT.len[0]);
		return dc;
	};
	let dcY = 0;
	let dcCb = 0;
	let dcCr = 0;
	for (let by = 0; by < height; by += 8) for (let bx = 0; bx < width; bx += 8) {
		let k = 0;
		for (let py = 0; py < 8; py++) {
			const rowOff = (by + py < height ? by + py : height - 1) * width * 4;
			for (let px = 0; px < 8; px++, k++) {
				const off = rowOff + (bx + px < width ? bx + px : width - 1) * 4;
				const r = rgba[off];
				const g = rgba[off + 1];
				const b = rgba[off + 2];
				blkY[k] = .299 * r + .587 * g + .114 * b - 128;
				blkCb[k] = -.168736 * r - .331264 * g + .5 * b;
				blkCr[k] = .5 * r - .418688 * g - .081312 * b;
			}
		}
		dcY = encodeBlock(blkY, invLum, dcY, tables.dcLum, tables.acLum);
		dcCb = encodeBlock(blkCb, invChr, dcCb, tables.dcChr, tables.acChr);
		dcCr = encodeBlock(blkCr, invChr, dcCr, tables.dcChr, tables.acChr);
	}
	if (bitCnt > 0) writeBits((1 << 8 - bitCnt) - 1, 8 - bitCnt);
	pushArr([255, 217]);
	return out.subarray(0, pos);
}
const ffmpegCapsCache = /* @__PURE__ */ new Map();
function probeFfmpegCapabilities(cp, bin) {
	if (typeof cp.spawnSync !== "function") return null;
	if (/\.(?:m?js|cjs|ts|py)$/i.test(bin)) return null;
	const cached = ffmpegCapsCache.get(bin);
	if (cached) return cached;
	const demux = cp.spawnSync(bin, ["-hide_banner", "-demuxers"], {
		encoding: "utf8",
		timeout: 4e3
	});
	const dOut = demux.stdout ?? "";
	if (demux.error || demux.status !== 0 || !dOut.includes("Formats:")) {
		const miss = {
			found: false,
			rawvideo: false,
			image2pipe: false,
			mjpegDec: false,
			pngDec: false,
			libx264: false,
			libvpxVp9: false,
			aac: false,
			libopus: false
		};
		ffmpegCapsCache.set(bin, miss);
		return miss;
	}
	const enc = cp.spawnSync(bin, ["-hide_banner", "-encoders"], {
		encoding: "utf8",
		timeout: 4e3
	});
	const dec = cp.spawnSync(bin, ["-hide_banner", "-decoders"], {
		encoding: "utf8",
		timeout: 4e3
	});
	const eOut = enc.stdout ?? "";
	const cOut = dec.stdout ?? "";
	if (!eOut.includes("Encoders:")) return null;
	const caps = {
		found: true,
		rawvideo: /\brawvideo\b/.test(dOut),
		image2pipe: /\bimage2pipe\b/.test(dOut),
		mjpegDec: /\bmjpeg\b/.test(cOut),
		pngDec: /\bpng\b/.test(cOut),
		libx264: /\blibx264\b/.test(eOut),
		libvpxVp9: /\blibvpx-vp9\b/.test(eOut),
		aac: /\baac\b/.test(eOut),
		libopus: /\blibopus\b/.test(eOut)
	};
	ffmpegCapsCache.set(bin, caps);
	return caps;
}
function discoverPlaywrightFfmpeg(fs, os, path) {
	if (typeof fs.existsSync !== "function" || typeof fs.readdirSync !== "function") return null;
	const proc = globalThis.process;
	const home = typeof os.homedir === "function" ? os.homedir() : "";
	const roots = [
		proc?.env?.PLAYWRIGHT_BROWSERS_PATH,
		home ? path.join(home, ".cache", "ms-playwright") : "",
		home ? path.join(home, "Library", "Caches", "ms-playwright") : ""
	].filter((x) => Boolean(x));
	const binNames = proc?.platform === "darwin" ? ["ffmpeg-mac"] : proc?.platform === "win32" ? ["ffmpeg-win64.exe"] : ["ffmpeg-linux"];
	for (const root of roots) {
		if (!fs.existsSync(root)) continue;
		const dirs = fs.readdirSync(root).sort().reverse();
		for (const d of dirs) {
			if (!d.startsWith("ffmpeg-")) continue;
			for (const b of binNames) {
				const candidate = path.join(root, d, b);
				if (fs.existsSync(candidate)) return candidate;
			}
		}
	}
	return null;
}
const dynamicImportModule = (specifier) => import(
	/* @vite-ignore */
	specifier
);
/**
* Step a `HeadlessStage` in Node.js or Bun and stream frames into `ffmpeg` stdin with backpressure handling.
* Automatically uses zero-copy `rawvideo` (`RGBA8888`) on full `ffmpeg` builds and falls back seamlessly to
* `image2pipe` (`mjpeg` + `libvpx-vp9` WebM) when only Playwright's trimmed `ffmpeg` binary is available.
*/
async function encodeVideoWithFfmpeg(stage, options) {
	const [cp, fs, os, path] = await Promise.all([
		dynamicImportModule("node:child_process"),
		dynamicImportModule("node:fs"),
		dynamicImportModule("node:os"),
		dynamicImportModule("node:path")
	]);
	const totalFrames = options.frames !== void 0 ? Math.max(1, Math.floor(options.frames)) : Math.max(1, Math.round((options.durationMs ?? 1e3) / 1e3 * stage.fps));
	const durationMs = totalFrames / stage.fps * 1e3;
	const cw = stage.canvas.width || stage.width;
	const ch = stage.canvas.height || stage.height;
	let ffmpegBin = options.ffmpegPath ?? "ffmpeg";
	let caps = probeFfmpegCapabilities(cp, ffmpegBin);
	if (!options.ffmpegPath && caps && !caps.found) {
		const pwBin = discoverPlaywrightFfmpeg(fs, os, path);
		if (pwBin) {
			ffmpegBin = pwBin;
			caps = probeFfmpegCapabilities(cp, ffmpegBin);
		}
	}
	const isWebm = /\.webm$/i.test(options.outputPath);
	const isMov = /\.mov$/i.test(options.outputPath);
	const wantAlpha = options.alpha !== void 0 ? Boolean(options.alpha) : Boolean((stage.game.transparent || stage.scene.cameras.main.transparent) && (isWebm || isMov));
	const resolvedInputFormat = options.inputFormat && options.inputFormat !== "auto" ? options.inputFormat : caps && !caps.rawvideo && caps.image2pipe ? wantAlpha ? "png" : caps.mjpegDec ? "mjpeg" : "png" : "rawvideo";
	const resolvedVideoCodec = options.videoCodec ?? (wantAlpha ? isMov ? "qtrle" : "libvpx-vp9" : isWebm ? "libvpx-vp9" : caps?.found && !caps.libx264 && caps.libvpxVp9 ? "libvpx-vp9" : "libx264");
	const canMuxAudio = Boolean(options.audio) && (!caps?.found || Boolean(options.audioCodec) || caps.aac || caps.libopus);
	let tempWavPath = null;
	let audioWavPath;
	if (canMuxAudio) {
		if (typeof options.audio === "string") audioWavPath = options.audio;
		else if (options.audio) {
			const wavBytes = options.audio instanceof Uint8Array ? options.audio : options.audio.toWav(durationMs);
			tempWavPath = path.join(os.tmpdir(), `holt-stage-audio-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.wav`);
			fs.writeFileSync(tempWavPath, wavBytes);
			audioWavPath = tempWavPath;
		}
	}
	const resolvedAudioCodec = options.audioCodec ?? (isWebm || resolvedVideoCodec.includes("vp9") ? caps?.found && !caps.libopus && caps.aac ? "aac" : "libopus" : caps?.found && !caps.aac && caps.libopus ? "libopus" : "aac");
	const ffArgs = buildFfmpegRawVideoArgs({
		width: cw,
		height: ch,
		fps: stage.fps,
		outputPath: options.outputPath,
		alpha: wantAlpha,
		inputFormat: resolvedInputFormat,
		audioWavPath,
		videoCodec: resolvedVideoCodec,
		preset: options.preset,
		crf: options.crf,
		outputPixelFormat: options.outputPixelFormat,
		audioCodec: resolvedAudioCodec,
		audioBitrate: options.audioBitrate,
		extraArgs: options.extraArgs
	});
	const ff = cp.spawn(ffmpegBin, ffArgs, { stdio: [
		"pipe",
		"ignore",
		"pipe"
	] });
	let stderrLog = "";
	let spawnError = null;
	let stdinError = null;
	let closed = false;
	let closedCode = null;
	ff.stderr.on("data", (chunk) => {
		stderrLog += chunk.toString();
	});
	ff.on("error", (err) => {
		spawnError = err;
	});
	ff.stdin.on("error", (err) => {
		stdinError = err;
	});
	const closePromise = new Promise((resolve) => {
		ff.on("close", (code) => {
			closed = true;
			closedCode = code;
			resolve(code);
		});
		ff.on("error", () => {
			closed = true;
			resolve(null);
		});
	});
	const digests = [];
	try {
		await new Promise((resolve, reject) => {
			if (spawnError) {
				reject(spawnError);
				return;
			}
			const onSpawn = () => {
				ff.removeListener("error", onErr);
				resolve();
			};
			const onErr = (err) => {
				ff.removeListener("spawn", onSpawn);
				reject(err);
			};
			ff.once("spawn", onSpawn);
			ff.once("error", onErr);
		});
		const waitDrainOrExit = () => new Promise((resolve, reject) => {
			if (spawnError) {
				reject(spawnError);
				return;
			}
			if (stdinError) {
				reject(stdinError);
				return;
			}
			if (closed) {
				reject(/* @__PURE__ */ new Error(`encodeVideoWithFfmpeg: ffmpeg exited early with code ${String(closedCode)}:\n${stderrLog}`));
				return;
			}
			const cleanup = () => {
				ff.stdin.removeListener("drain", onDrain);
				ff.stdin.removeListener("error", onPipeErr);
				ff.removeListener("error", onProcErr);
				ff.removeListener("close", onProcClose);
			};
			const onDrain = () => {
				cleanup();
				resolve();
			};
			const onPipeErr = (err) => {
				cleanup();
				reject(err);
			};
			const onProcErr = (err) => {
				cleanup();
				reject(err);
			};
			const onProcClose = (code) => {
				cleanup();
				reject(/* @__PURE__ */ new Error(`encodeVideoWithFfmpeg: ffmpeg exited early with code ${String(code)}:\n${stderrLog}`));
			};
			ff.stdin.once("drain", onDrain);
			ff.stdin.on("error", onPipeErr);
			ff.once("error", onProcErr);
			ff.once("close", onProcClose);
		});
		const jpegQuality = Math.max(1, Math.min(100, Math.round(options.jpegQuality ?? 90)));
		const encodeFramePayload = (rgba) => {
			if (resolvedInputFormat === "rawvideo") return rgba;
			const rootCanvas = stage.canvas;
			if (typeof rootCanvas.toBuffer === "function") {
				if (stage.game.renderer.type !== 1) {
					const ctx2d = rootCanvas.getContext("2d");
					if (ctx2d && typeof ctx2d.createImageData === "function" && typeof ctx2d.putImageData === "function") {
						const imgData = ctx2d.createImageData(cw, ch);
						imgData.data.set(rgba.subarray(0, cw * ch * 4));
						ctx2d.putImageData(imgData, 0, 0);
					}
				}
				try {
					const buf = resolvedInputFormat === "mjpeg" ? rootCanvas.toBuffer("image/jpeg", jpegQuality) : rootCanvas.toBuffer("image/png");
					if (buf && buf.byteLength > 0) return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
				} catch {}
			}
			return resolvedInputFormat === "mjpeg" ? encodeRgbaToJpegFallback(rgba, cw, ch, jpegQuality) : encodeRgbaToPngFallback(rgba, cw, ch);
		};
		const clock = await stage.recordFrames({
			frames: totalFrames,
			digestEvery: options.digestEvery,
			digestOptions: options.digestOptions,
			reuseFrameBuffer: !options.onFrame,
			onFrame: async (frame) => {
				if (frame.digest) digests.push(frame.digest);
				if (options.onFrame) await options.onFrame(frame);
				if (spawnError) throw spawnError;
				if (stdinError) throw stdinError;
				if (closed) throw new Error(`encodeVideoWithFfmpeg: ffmpeg exited early with code ${String(closedCode)}:\n${stderrLog}`);
				const payload = encodeFramePayload(frame.rgba);
				if (!ff.stdin.write(payload)) await waitDrainOrExit();
			}
		});
		ff.stdin.end();
		const exitCode = await closePromise;
		if (spawnError) throw spawnError;
		if (exitCode !== 0) throw new Error(`encodeVideoWithFfmpeg: ffmpeg exited with code ${String(exitCode)}:\n${stderrLog}`);
		return {
			outputPath: options.outputPath,
			frames: totalFrames,
			width: cw,
			height: ch,
			fps: stage.fps,
			durationMs,
			clock,
			digests,
			inputFormat: resolvedInputFormat,
			videoCodec: resolvedVideoCodec
		};
	} finally {
		try {
			ff.stdin.end();
		} catch {}
		if (tempWavPath) try {
			fs.rmSync(tempWavPath, { force: true });
		} catch {}
	}
}
function summarizeValues(values) {
	if (values.length === 0) return {
		min: 0,
		max: 0,
		mean: 0,
		p50: 0,
		p95: 0,
		sum: 0
	};
	const sorted = [...values].sort((a, b) => a - b);
	let sum = 0;
	for (let i = 0; i < sorted.length; i++) sum += sorted[i];
	const n = sorted.length;
	const p50Idx = Math.min(n - 1, Math.floor((n - 1) * .5));
	const p95Idx = Math.min(n - 1, Math.ceil((n - 1) * .95));
	return {
		min: sorted[0],
		max: sorted[n - 1],
		mean: sum / n,
		p50: sorted[p50Idx],
		p95: sorted[p95Idx],
		sum
	};
}
const noop2dCtx = {
	canvas: {
		width: 1,
		height: 1
	},
	save() {},
	restore() {},
	scale() {},
	rotate() {},
	translate() {},
	transform() {},
	setTransform() {},
	resetTransform() {},
	clearRect() {},
	fillRect() {},
	strokeRect() {},
	beginPath() {},
	closePath() {},
	moveTo() {},
	lineTo() {},
	arc() {},
	arcTo() {},
	ellipse() {},
	rect() {},
	quadraticCurveTo() {},
	bezierCurveTo() {},
	fill() {},
	stroke() {},
	clip() {},
	drawImage() {},
	fillText() {},
	strokeText() {},
	measureText: (t) => ({ width: String(t).length * 8 }),
	createLinearGradient: () => ({ addColorStop() {} }),
	createRadialGradient: () => ({ addColorStop() {} }),
	createImageData: (w, h) => ({
		width: w,
		height: h,
		data: new Uint8ClampedArray(w * h * 4)
	}),
	getImageData: (_x, _y, w, h) => ({
		width: w,
		height: h,
		data: new Uint8ClampedArray(w * h * 4)
	}),
	putImageData() {}
};
function createZeroRasterCanvas(width, height) {
	return {
		width,
		height,
		getContext() {
			return noop2dCtx;
		}
	};
}
/**
* Execute `N` deterministic zero-rasterization headless game rollouts in a single Node.js, Bun, or Deno process
* (`stepSimOnly` / `fastForward` with a zero-overhead stub canvas — zero pixel rasterization or GPU driver required!),
* returning per-run results and aggregated `min / max / mean / p50 / p95 / sum` balance statistics.
*/
function runHeadlessRollouts(options) {
	const seeds = options.seeds;
	const runCount = Math.max(1, Math.floor(options.runs ?? seeds?.length ?? 16));
	const baseSeed = options.baseSeed ?? 1;
	const ticksPerRun = Math.max(1, Math.floor(options.ticksPerRun ?? 1800));
	const fps = Math.max(1, Math.min(240, options.fps ?? 60));
	const width = Math.max(1, Math.round(options.width ?? 1280));
	const height = Math.max(1, Math.round(options.height ?? 720));
	const t0 = performance.now();
	const results = [];
	const metricBuckets = /* @__PURE__ */ new Map();
	let totalTicks = 0;
	for (let r = 0; r < runCount; r++) {
		const seed = seeds && r < seeds.length ? seeds[r] : baseSeed + r;
		const stage = createHeadlessStage({
			createCanvas: createZeroRasterCanvas,
			width,
			height,
			fps,
			scene: options.createScene(r, seed)
		});
		let executedTicks = 0;
		try {
			if (options.onTick) for (let t = 0; t < ticksPerRun; t++) {
				if (options.onTick(stage, t, r, seed) === false) break;
				stage.fastForward(1);
				executedTicks++;
			}
			else {
				stage.fastForward(ticksPerRun);
				executedTicks = ticksPerRun;
			}
			totalTicks += executedTicks;
			const snap = stage.game.clock.snapshot();
			const metrics = options.extractMetrics(stage.scene, snap, r, seed);
			for (const key of Object.keys(metrics)) {
				let arr = metricBuckets.get(key);
				if (!arr) {
					arr = [];
					metricBuckets.set(key, arr);
				}
				arr.push(Number(metrics[key]) || 0);
			}
			results.push({
				runIndex: r,
				seed,
				ticks: executedTicks,
				simTimeMs: snap.simTimeMs,
				metrics
			});
		} finally {
			stage.destroy();
		}
	}
	const elapsedMs = Math.max(.001, performance.now() - t0);
	const summaryObj = {};
	for (const [key, vals] of metricBuckets.entries()) summaryObj[key] = summarizeValues(vals);
	return {
		runsCompleted: results.length,
		totalTicks,
		elapsedMs,
		ticksPerSecond: Math.round(totalTicks / elapsedMs * 1e3),
		summary: summaryObj,
		results
	};
}
/**
* Compile a declarative multi-cut + transparent Alpha Overlay + voiceover/BGM ducking specification
* into a deterministic single-pass `ffmpeg` `filter_complex` argument array.
*/
function buildFfmpegCompositeArgs(options) {
	if (!options.cuts || options.cuts.length === 0) throw new Error("buildFfmpegCompositeArgs: cuts array must contain at least one video cut");
	const w = Math.max(2, Math.round((options.width ?? 1280) / 2) * 2);
	const h = Math.max(2, Math.round((options.height ?? 720) / 2) * 2);
	const fps = Math.max(1, Math.round(options.fps ?? 60));
	const isWebm = /\.webm$/i.test(options.outputPath);
	const vCodec = options.videoCodec ?? (isWebm ? "libvpx-vp9" : "libx264");
	const isVp9 = vCodec.includes("vp9") || vCodec.includes("vp8");
	const args = ["-y"];
	const filters = [];
	let nextInputIdx = 0;
	const preserveTimings = options.preserveCutTimings !== false;
	const resolvedTransitions = [];
	let hasAnyTransition = false;
	for (let i = 0; i < options.cuts.length - 1; i++) {
		const rawTr = options.cuts[i].transition !== void 0 ? options.cuts[i].transition : options.defaultTransition;
		if (rawTr && (rawTr.durationSec ?? .45) > 0) {
			const curDur = options.cuts[i].durationSec;
			const nextDur = options.cuts[i + 1].durationSec;
			if (curDur === void 0 || curDur <= 0) throw new Error(`buildFfmpegCompositeArgs: cuts[${i}] requires a positive durationSec when transitioning via xfade`);
			const rawDur = rawTr.durationSec ?? .45;
			const maxByNext = nextDur !== void 0 && nextDur > 0 ? nextDur * .9 : rawDur;
			const maxByCur = preserveTimings ? rawDur : curDur * .9;
			const clampedDur = Math.max(.05, Math.min(rawDur, maxByNext, maxByCur));
			resolvedTransitions.push({
				type: rawTr.type,
				durationSec: clampedDur
			});
			hasAnyTransition = true;
		} else resolvedTransitions.push(null);
	}
	resolvedTransitions.push(null);
	if (hasAnyTransition) {
		let lastTransitionIdx = -1;
		for (let i = 0; i < resolvedTransitions.length; i++) if (resolvedTransitions[i]) lastTransitionIdx = i;
		for (let i = 0; i <= lastTransitionIdx; i++) if (options.cuts[i].durationSec === void 0 || options.cuts[i].durationSec <= 0) throw new Error(`buildFfmpegCompositeArgs: cuts[${i}] requires a positive durationSec before xfade boundary at cuts[${lastTransitionIdx}]`);
	}
	const cutLabels = [];
	for (let i = 0; i < options.cuts.length; i++) {
		const cut = options.cuts[i];
		const outTr = resolvedTransitions[i];
		const extraTailSec = hasAnyTransition && preserveTimings && outTr ? outTr.durationSec : 0;
		const readDurSec = cut.durationSec !== void 0 && cut.durationSec > 0 ? cut.durationSec + extraTailSec : void 0;
		if (cut.startSec !== void 0 && cut.startSec > 0) args.push("-ss", cut.startSec.toFixed(3));
		if (readDurSec !== void 0 && readDurSec > 0) args.push("-t", readDurSec.toFixed(3));
		if (/\.png$|\.jpg$|\.jpeg$|\.webp$/i.test(cut.path) && readDurSec) args.push("-loop", "1");
		args.push("-i", cut.path);
		const idx = nextInputIdx++;
		const z = Math.max(1, cut.zoom ?? 1);
		const cy = Math.max(0, Math.min(1, cut.cropY ?? .5));
		const sw = Math.max(w, Math.round(w * z / 2) * 2);
		const sh = Math.max(h, Math.round(h * z / 2) * 2);
		const cropExpr = z > 1.0001 ? `crop=${w}:${h}:(iw-${w})/2:(ih-${h})*${cy.toFixed(4)}` : `crop=${w}:${h}`;
		const lbl = `[vcut${i}]`;
		if (hasAnyTransition) {
			const padTrimExpr = extraTailSec > 0 && readDurSec !== void 0 ? `,tpad=stop_mode=clone:stop_duration=${extraTailSec.toFixed(3)},trim=duration=${readDurSec.toFixed(3)}` : "";
			filters.push(`[${idx}:v]scale=${sw}:${sh}:force_original_aspect_ratio=increase,${cropExpr},fps=${fps},setsar=1,format=yuv420p${padTrimExpr},setpts=PTS-STARTPTS,fps=${fps}${lbl}`);
		} else filters.push(`[${idx}:v]scale=${sw}:${sh}:force_original_aspect_ratio=increase,${cropExpr},fps=${fps},setsar=1,format=yuv420p,setpts=PTS-STARTPTS${lbl}`);
		cutLabels.push(lbl);
	}
	let curVideo = cutLabels[0];
	if (cutLabels.length > 1) {
		if (!hasAnyTransition) {
			filters.push(`${cutLabels.join("")}concat=n=${cutLabels.length}:v=1:a=0,fps=${fps}[vcat]`);
			curVideo = "[vcat]";
		} else {
			const runs = [];
			let runStart = 0;
			let runIdx = 0;
			for (let i = 0; i < options.cuts.length; i++) {
				if (!(i === options.cuts.length - 1 || resolvedTransitions[i] !== null)) continue;
				let nominalDurSec = 0;
				for (let k = runStart; k <= i; k++) nominalDurSec += options.cuts[k].durationSec ?? 0;
				let runLbl = cutLabels[runStart];
				if (i > runStart) {
					runLbl = `[vrun${runIdx++}]`;
					const sliceLabels = cutLabels.slice(runStart, i + 1).join("");
					filters.push(`${sliceLabels}concat=n=${i - runStart + 1}:v=1:a=0,fps=${fps}${runLbl}`);
				}
				runs.push({
					label: runLbl,
					nominalDurSec,
					outTransition: resolvedTransitions[i]
				});
				runStart = i + 1;
			}
			curVideo = runs[0].label;
			let accumOffsetSec = 0;
			for (let r = 0; r < runs.length - 1; r++) {
				const tr = runs[r].outTransition;
				const d = tr.durationSec;
				const offsetSec = preserveTimings ? accumOffsetSec + runs[r].nominalDurSec : Math.max(0, accumOffsetSec + runs[r].nominalDurSec - d);
				const outLbl = r === runs.length - 2 ? "[vcat]" : `[vxf${r}]`;
				filters.push(`${curVideo}${runs[r + 1].label}xfade=transition=${tr.type}:duration=${d.toFixed(3)}:offset=${offsetSec.toFixed(3)},fps=${fps}${outLbl}`);
				curVideo = outLbl;
				accumOffsetSec = offsetSec;
			}
		}
	}
	const overlays = options.overlays ?? [];
	for (let j = 0; j < overlays.length; j++) {
		const ov = overlays[j];
		const startSec = Math.max(0, ov.startSec ?? 0);
		if (startSec > 0) args.push("-itsoffset", startSec.toFixed(3));
		if (/\.webm$/i.test(ov.path)) args.push("-c:v", "libvpx-vp9");
		else if (/\.png$/i.test(ov.path)) args.push("-loop", "1");
		args.push("-i", ov.path);
		const idx = nextInputIdx++;
		const ox = Math.round(ov.x ?? 0);
		const oy = Math.round(ov.y ?? 0);
		let ovSrc = `[${idx}:v]`;
		if (ov.width !== void 0 || ov.height !== void 0) {
			const tw = ov.width !== void 0 ? Math.round(ov.width) : -1;
			const th = ov.height !== void 0 ? Math.round(ov.height) : -1;
			const scaledLbl = `[vovsc${j}]`;
			filters.push(`${ovSrc}scale=${tw}:${th}:flags=lanczos,format=rgba${scaledLbl}`);
			ovSrc = scaledLbl;
		} else if (ov.scale !== void 0 && Math.abs(ov.scale - 1) > 1e-4) {
			const s = ov.scale.toFixed(4);
			const scaledLbl = `[vovsc${j}]`;
			filters.push(`${ovSrc}scale=iw*${s}:ih*${s}:flags=lanczos,format=rgba${scaledLbl}`);
			ovSrc = scaledLbl;
		}
		let enableOpt = "";
		if (ov.startSec !== void 0 && ov.endSec !== void 0) enableOpt = `:enable='between(t,${ov.startSec.toFixed(3)},${ov.endSec.toFixed(3)})'`;
		else if (ov.startSec !== void 0 && ov.startSec > 0) enableOpt = `:enable='gte(t,${ov.startSec.toFixed(3)})'`;
		else if (ov.endSec !== void 0) enableOpt = `:enable='lte(t,${ov.endSec.toFixed(3)})'`;
		const nextLbl = `[vov${j}]`;
		filters.push(`${curVideo}${ovSrc}overlay=${ox}:${oy}:format=auto:eof_action=pass${enableOpt}${nextLbl}`);
		curVideo = nextLbl;
	}
	filters.push(`${curVideo}fps=${fps},format=yuv420p[vout]`);
	const voTrackLabels = [];
	if (options.voiceoverPath) {
		args.push("-i", options.voiceoverPath);
		const idx = nextInputIdx++;
		const gain = options.voiceoverGain ?? 1;
		filters.push(`[${idx}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${gain.toFixed(3)}[avofull]`);
		voTrackLabels.push("[avofull]");
	}
	const segs = options.voiceoverSegments ?? [];
	for (let k = 0; k < segs.length; k++) {
		const seg = segs[k];
		args.push("-i", seg.path);
		const idx = nextInputIdx++;
		const delayMs = Math.max(0, Math.round(seg.startSec * 1e3));
		const gain = seg.gain ?? 1;
		const lbl = `[aseg${k}]`;
		filters.push(`[${idx}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${gain.toFixed(3)},adelay=${delayMs}|${delayMs}${lbl}`);
		voTrackLabels.push(lbl);
	}
	let voBus = null;
	if (voTrackLabels.length === 1) {
		filters.push(`${voTrackLabels[0]}apad[avo]`);
		voBus = "[avo]";
	} else if (voTrackLabels.length > 1) {
		filters.push(`${voTrackLabels.join("")}amix=inputs=${voTrackLabels.length}:duration=longest:dropout_transition=0:normalize=0,apad[avo]`);
		voBus = "[avo]";
	}
	let audioOut = null;
	if (options.bgmPath) {
		args.push("-stream_loop", "-1", "-i", options.bgmPath);
		const bgmIdx = nextInputIdx++;
		const bgmVol = Math.max(0, options.bgmVolume ?? .16);
		filters.push(`[${bgmIdx}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${bgmVol.toFixed(3)}[abgm]`);
		if (voBus) {
			if (options.ducking !== false) filters.push(`${voBus}asplit=2[avomain][avosc]`, `[abgm][avosc]sidechaincompress=threshold=0.03:ratio=6:attack=25:release=320[abgmduck]`, `[avomain][abgmduck]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[aout]`);
			else filters.push(`${voBus}[abgm]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[aout]`);
			audioOut = "[aout]";
		} else audioOut = "[abgm]";
	} else if (voBus) audioOut = voBus;
	args.push("-filter_complex", filters.join(";"), "-map", "[vout]");
	if (audioOut) args.push("-map", audioOut);
	if (options.totalDurationSec !== void 0 && options.totalDurationSec > 0) args.push("-t", options.totalDurationSec.toFixed(3));
	args.push("-r", String(fps), "-c:v", vCodec);
	if (isVp9) args.push("-b:v", "0", "-crf", String(options.crf ?? 28), "-deadline", "good", "-cpu-used", "4", "-pix_fmt", "yuv420p");
	else {
		if (options.preset !== "") args.push("-preset", options.preset ?? "veryfast");
		args.push("-crf", String(options.crf ?? 19), "-pix_fmt", "yuv420p");
	}
	if (audioOut) args.push("-c:a", isWebm ? "libopus" : "aac", "-b:a", options.audioBitrate ?? "192k", "-shortest");
	if (options.extraArgs && options.extraArgs.length > 0) args.push(...options.extraArgs);
	if (isWebm || isVp9) {
		if (isWebm) args.push("-f", "webm");
		args.push(options.outputPath);
	} else args.push("-movflags", "+faststart", options.outputPath);
	return args;
}
/**
* Execute a single-pass `ffmpeg` layer composite combining external video cuts, transparent `@holtjs/stage`
* Alpha Overlays (`yuva420p` WebM / `qtrle` MOV / PNG), sample-accurate voiceover segments, and auto-ducked BGM.
*/
async function composeVideoLayers(options) {
	const cp = await dynamicImportHeadless("node:child_process");
	const fs = await dynamicImportHeadless("node:fs");
	const os = await dynamicImportHeadless("node:os");
	const path = await dynamicImportHeadless("node:path");
	let ffmpegBin = options.ffmpegPath ?? "ffmpeg";
	if (!options.ffmpegPath) {
		const caps = probeFfmpegCapabilities(cp, ffmpegBin);
		if (caps && !caps.found) {
			const pwBin = discoverPlaywrightFfmpeg(fs, os, path);
			if (pwBin) ffmpegBin = pwBin;
		}
	}
	const ffArgs = buildFfmpegCompositeArgs(options);
	const w = Math.max(2, Math.round((options.width ?? 1280) / 2) * 2);
	const h = Math.max(2, Math.round((options.height ?? 720) / 2) * 2);
	const fps = Math.max(1, Math.round(options.fps ?? 60));
	await new Promise((resolve, reject) => {
		const proc = cp.spawn(ffmpegBin, ffArgs, { stdio: [
			"ignore",
			"ignore",
			"pipe"
		] });
		let stderr = "";
		proc.stderr.on("data", (chunk) => {
			stderr += chunk.toString();
		});
		proc.on("error", reject);
		proc.on("close", (code) => {
			if (code === 0) resolve();
			else reject(/* @__PURE__ */ new Error(`composeVideoLayers: ffmpeg exited with code ${String(code)}:\n${stderr}`));
		});
	});
	return {
		outputPath: options.outputPath,
		width: w,
		height: h,
		fps,
		cutsCount: options.cuts.length,
		overlaysCount: (options.overlays ?? []).length,
		ffmpegArgs: ffArgs
	};
}
/**
* Decode narration audio files (`.mp3`, `.wav`, `.m4a`, `.ogg`) to mono PCM and compute
* single-row `SubtitleCue`s aligned to real acoustic breath/pause valleys in the waveform.
*/
async function computeSubtitleCuesFromAudioFiles(segments, options = {}) {
	const cp = await dynamicImportHeadless("node:child_process");
	const fs = await dynamicImportHeadless("node:fs");
	const os = await dynamicImportHeadless("node:os");
	const path = await dynamicImportHeadless("node:path");
	const targetSr = Math.max(8e3, Math.round(options.sampleRate ?? 16e3));
	let ffmpegBin = options.ffmpegPath ?? "ffmpeg";
	if (!options.ffmpegPath) {
		const caps = probeFfmpegCapabilities(cp, ffmpegBin);
		if (caps && !caps.found) {
			const homeLocal = path.join(os.homedir(), ".local", "bin", "ffmpeg");
			if (fs.existsSync(homeLocal)) ffmpegBin = homeLocal;
			else {
				const pwBin = discoverPlaywrightFfmpeg(fs, os, path);
				if (pwBin) ffmpegBin = pwBin;
			}
		}
	}
	const decoded = [];
	for (const seg of segments) {
		if (/\.wav$/i.test(seg.path) && fs.existsSync(seg.path)) try {
			const bytes = fs.readFileSync(seg.path);
			const wav = decodeWavMonoPcm(bytes);
			decoded.push({
				text: seg.text,
				startSec: seg.startSec,
				durationSec: wav.pcm.length / wav.sampleRate,
				pcm: wav.pcm,
				sampleRate: wav.sampleRate,
				evidenceWords: seg.evidenceWords,
				evidenceIsGlobal: seg.evidenceIsGlobal
			});
			continue;
		} catch {}
		let pcm;
		try {
			const res = cp.spawnSync(ffmpegBin, [
				"-v",
				"error",
				"-i",
				seg.path,
				"-ac",
				"1",
				"-ar",
				String(targetSr),
				"-f",
				"s16le",
				"pipe:1"
			], { maxBuffer: 67108864 });
			if (res && res.status === 0 && res.stdout && res.stdout.byteLength >= 2) {
				const buf = res.stdout;
				pcm = buf.byteOffset % 2 === 0 ? new Int16Array(buf.buffer, buf.byteOffset, Math.floor(buf.byteLength / 2)) : new Int16Array(buf.slice().buffer, 0, Math.floor(buf.byteLength / 2));
			}
		} catch {
			pcm = void 0;
		}
		decoded.push({
			text: seg.text,
			startSec: seg.startSec,
			durationSec: pcm ? pcm.length / targetSr : seg.durationSec,
			pcm,
			sampleRate: pcm ? targetSr : void 0,
			evidenceWords: seg.evidenceWords,
			evidenceIsGlobal: seg.evidenceIsGlobal
		});
	}
	return computeSubtitleCues(decoded, options);
}
function resolveFfmpegBinSync(cp, fs, os, path, explicitPath) {
	if (explicitPath) return explicitPath;
	let ffmpegBin = "ffmpeg";
	const caps = probeFfmpegCapabilities(cp, ffmpegBin);
	if (caps && !caps.found) {
		const homeLocal = path.join(os.homedir(), ".local", "bin", "ffmpeg");
		if (fs.existsSync(homeLocal)) ffmpegBin = homeLocal;
		else {
			const pwBin = discoverPlaywrightFfmpeg(fs, os, path);
			if (pwBin) ffmpegBin = pwBin;
		}
	}
	return ffmpegBin;
}
/**
* Decode narration audio (`.wav`, `.mp3`, `.m4a`, `.ogg`) and resolve inline `@{...}` anchors + `<Display | spoken>`
* tokens from an annotated script string or `ParsedAnnotatedScript`.
*/
async function resolveScriptAnchorsFromAudioFile(scriptOrParsed, audioPath, options = {}) {
	const parsed = typeof scriptOrParsed === "string" ? parseAnnotatedScript(scriptOrParsed) : scriptOrParsed;
	const cp = await dynamicImportHeadless("node:child_process");
	const fs = await dynamicImportHeadless("node:fs");
	const os = await dynamicImportHeadless("node:os");
	const path = await dynamicImportHeadless("node:path");
	const targetSr = Math.max(8e3, Math.round(options.decodeSampleRate ?? 16e3));
	let pcm = options.pcm;
	let sampleRate = options.sampleRate;
	if (!pcm && fs.existsSync(audioPath)) {
		if (/\.wav$/i.test(audioPath)) try {
			const wav = decodeWavMonoPcm(fs.readFileSync(audioPath));
			pcm = wav.pcm;
			sampleRate = wav.sampleRate;
		} catch {}
		if (!pcm) {
			const ffmpegBin = resolveFfmpegBinSync(cp, fs, os, path, options.ffmpegPath);
			try {
				const res = cp.spawnSync(ffmpegBin, [
					"-v",
					"error",
					"-i",
					audioPath,
					"-ac",
					"1",
					"-ar",
					String(targetSr),
					"-f",
					"s16le",
					"pipe:1"
				], { maxBuffer: 67108864 });
				if (res && res.status === 0 && res.stdout && res.stdout.byteLength >= 2) {
					const buf = res.stdout;
					pcm = buf.byteOffset % 2 === 0 ? new Int16Array(buf.buffer, buf.byteOffset, Math.floor(buf.byteLength / 2)) : new Int16Array(buf.slice().buffer, 0, Math.floor(buf.byteLength / 2));
					sampleRate = targetSr;
				}
			} catch {
				pcm = void 0;
			}
		}
	}
	return {
		parsed,
		anchors: resolveScriptAnchors(parsed, {
			...options,
			pcm,
			sampleRate
		})
	};
}
/**
* Stream downsampled `32×32` `rgb24` frames in memory via FFmpeg to mechanically detect internal hard cuts,
* whip-montages, and strobe flashes inside external footage or reference videos in milliseconds.
*/
async function detectVideoCutBoundaries(videoPath, options = {}) {
	const cp = await dynamicImportHeadless("node:child_process");
	const ffmpegBin = resolveFfmpegBinSync(cp, await dynamicImportHeadless("node:fs"), await dynamicImportHeadless("node:os"), await dynamicImportHeadless("node:path"), options.ffmpegPath);
	const startSec = Math.max(0, options.startSec ?? 0);
	const sampleFps = Math.max(2, Math.min(60, options.sampleFps ?? 12));
	const threshold = Math.max(.02, options.threshold ?? .14);
	const flashLumaDelta = Math.max(.05, options.flashLumaDelta ?? .22);
	const minGapSec = Math.max(0, options.minGapSec ?? .15);
	const args = ["-v", "error"];
	if (startSec > 0) args.push("-ss", startSec.toFixed(3));
	if (options.durationSec !== void 0 && options.durationSec > 0) args.push("-t", options.durationSec.toFixed(3));
	args.push("-i", videoPath, "-vf", `fps=${sampleFps},scale=32:32:flags=area,format=rgb24`, "-f", "rawvideo", "pipe:1");
	const res = cp.spawnSync(ffmpegBin, args, { maxBuffer: 0x6000000 });
	if (!res || res.status !== 0 || !res.stdout) {
		const errMsg = res?.stderr ? new TextDecoder().decode(res.stderr).trim() : "unknown ffmpeg error";
		throw new Error(`detectVideoCutBoundaries failed on "${videoPath}": ${errMsg}`);
	}
	const buf = res.stdout;
	const frameBytes = 3072;
	const numFrames = Math.floor(buf.byteLength / frameBytes);
	const scannedDurationSec = +(numFrames / sampleFps).toFixed(3);
	const rawCandidates = [];
	let prevMeanLuma = 0;
	for (let f = 0; f < numFrames; f++) {
		const off = f * frameBytes;
		let lumaSum = 0;
		for (let p = 0; p < frameBytes; p += 3) lumaSum += .2126 * buf[off + p] + .7152 * buf[off + p + 1] + .0722 * buf[off + p + 2];
		const meanLuma = lumaSum / 261120;
		if (f > 0) {
			const prevOff = (f - 1) * frameBytes;
			let diffSum = 0;
			for (let b = 0; b < frameBytes; b++) diffSum += Math.abs(buf[off + b] - buf[prevOff + b]);
			const l1Score = diffSum / (frameBytes * 255);
			const lumaDelta = Math.abs(meanLuma - prevMeanLuma);
			if (l1Score >= threshold || lumaDelta >= flashLumaDelta) rawCandidates.push({
				frameIndex: f,
				timeSec: +(startSec + f / sampleFps).toFixed(3),
				score: +l1Score.toFixed(4),
				lumaDelta: +lumaDelta.toFixed(4),
				kind: lumaDelta >= flashLumaDelta ? "flash" : "cut"
			});
		}
		prevMeanLuma = meanLuma;
	}
	const boundaries = [];
	for (const cand of rawCandidates) {
		const prev = boundaries.length > 0 ? boundaries[boundaries.length - 1] : null;
		if (prev && cand.timeSec - prev.timeSec < minGapSec) {
			if (cand.score > prev.score) boundaries[boundaries.length - 1] = cand;
		} else boundaries.push(cand);
	}
	let minSegmentSec = scannedDurationSec;
	if (boundaries.length > 0) {
		const pts = [
			startSec,
			...boundaries.map((b) => b.timeSec),
			startSec + scannedDurationSec
		];
		for (let i = 1; i < pts.length; i++) {
			const seg = +(pts[i] - pts[i - 1]).toFixed(3);
			if (seg < minSegmentSec) minSegmentSec = seg;
		}
	}
	return {
		videoPath,
		startSec,
		scannedDurationSec,
		sampledFrames: numFrames,
		boundaries,
		minSegmentSec
	};
}
/**
* Pre-encode quality gate that scans every video trim window in `cuts` (including `xfade` tail handles)
* and flags hidden jump cuts, end-card flashes, or sub-second montage bursts before compositing.
*/
async function auditVideoCuts(cuts, options = {}) {
	const preserve = options.preserveCutTimings !== false;
	const minSub = options.minSubSegmentSec ?? 2;
	const issues = [];
	for (let i = 0; i < cuts.length; i++) {
		const c = cuts[i];
		if (/\.(png|jpe?g|webp|bmp)$/i.test(c.path)) continue;
		const startSec = Math.max(0, c.startSec ?? 0);
		const transHandle = preserve && c.transition ? Math.max(0, c.transition.durationSec ?? .45) : 0;
		const scanDur = (c.durationSec ?? 0) > 0 ? (c.durationSec ?? 0) + transHandle : void 0;
		const rep = await detectVideoCutBoundaries(c.path, {
			...options,
			startSec,
			durationSec: scanDur
		});
		if (rep.boundaries.length > 0) {
			const code = rep.boundaries.some((b) => b.kind === "flash") || rep.minSegmentSec < minSub ? "RAPID_FLASH_MONTAGE" : "INTERNAL_CUT_DETECTED";
			const times = rep.boundaries.map((b) => `${b.timeSec.toFixed(2)}s(${b.kind}:${b.score.toFixed(2)})`).join(", ");
			issues.push({
				cutIndex: i,
				path: c.path,
				windowStartSec: startSec,
				windowEndSec: +(startSec + rep.scannedDurationSec).toFixed(3),
				code,
				boundaries: rep.boundaries,
				minSegmentSec: rep.minSegmentSec,
				message: `Cut #${i} (${c.path} [${startSec.toFixed(2)}s..${(startSec + rep.scannedDurationSec).toFixed(2)}s]) contains ${rep.boundaries.length} internal cut/flash boundary(s) at [${times}] (minSegmentSec=${rep.minSegmentSec.toFixed(2)}s)`
			});
		}
	}
	if (options.throwOnError && issues.length > 0) throw new Error(`auditVideoCuts failed with ${issues.length} issue(s):\n` + issues.map((x) => `  - ${x.message}`).join("\n"));
	return issues;
}
function formatHmsMillis(sec) {
	const s = Math.max(0, sec);
	const hh = Math.floor(s / 3600);
	const mm = Math.floor(s % 3600 / 60);
	const ss = Math.floor(s % 60);
	const ms = Math.round((s - Math.floor(s)) * 1e3);
	const pad2 = (v) => String(v).padStart(2, "0");
	const pad3 = (v) => String(Math.min(999, v)).padStart(3, "0");
	return hh > 0 ? `${pad2(hh)}:${pad2(mm)}:${pad2(ss)}.${pad3(ms)}` : `${pad2(mm)}:${pad2(ss)}.${pad3(ms)}`;
}
/**
* Render a reference-deconstruction or QA contact sheet with an external metadata gutter *below* each video cell
* (preserving 100% of in-frame captions/HUD) showing exact `MM:SS.mmm`, cut badges, and active spoken words.
*/
async function renderVideoContactSheet(videoPath, options = {}) {
	const cp = await dynamicImportHeadless("node:child_process");
	const fs = await dynamicImportHeadless("node:fs");
	const os = await dynamicImportHeadless("node:os");
	const path = await dynamicImportHeadless("node:path");
	let createCanvas = options.createCanvas;
	if (!createCanvas) createCanvas = (await tryAutoDiscoverCanvasFactory()).createCanvas;
	if (!createCanvas) throw new Error("renderVideoContactSheet: createCanvas factory (@napi-rs/canvas) is required");
	const ffmpegBin = resolveFfmpegBinSync(cp, fs, os, path, options.ffmpegPath);
	const words = options.transcriptWords ?? [];
	let timestamps = [];
	if (options.timestampsSec && options.timestampsSec.length > 0) timestamps = [...options.timestampsSec].map((t) => Math.max(0, +t.toFixed(3)));
	else {
		let winStart = Math.max(0, options.startSec ?? 0);
		let winEnd = options.endSec ?? winStart + 10;
		if (options.aroundPhrase && words.length > 0) {
			const needle = options.aroundPhrase.toLowerCase().replace(/\s+/g, "");
			let concat = "";
			const charWordIdx = [];
			for (let wi = 0; wi < words.length; wi++) {
				const clean = words[wi].text.toLowerCase().replace(/\s+/g, "");
				for (let c = 0; c < clean.length; c++) {
					concat += clean[c];
					charWordIdx.push(wi);
				}
			}
			const hit = concat.indexOf(needle);
			if (hit >= 0) {
				const w0 = charWordIdx[hit];
				const w1 = charWordIdx[Math.min(charWordIdx.length - 1, hit + needle.length - 1)];
				const pad = options.paddingSec ?? 1;
				winStart = Math.max(0, words[w0].startSec - pad);
				winEnd = Math.max(winStart + .2, words[w1].endSec + pad);
			}
		}
		const step = Math.max(.04, options.everySec ?? .5);
		for (let t = winStart; t <= winEnd + 1e-6 && timestamps.length < 120; t += step) timestamps.push(+t.toFixed(3));
	}
	if (timestamps.length === 0) timestamps = [0];
	const cellW = Math.max(96, Math.round(options.cellWidth ?? 320));
	const cellH = Math.max(54, Math.round(options.cellHeight ?? 180));
	const gutterH = words.length > 0 ? 48 : 28;
	const gap = 10;
	const cols = Math.max(1, Math.min(timestamps.length, Math.round(options.columns ?? 4)));
	const rows = Math.ceil(timestamps.length / cols);
	const sheetW = cols * cellW + (cols + 1) * gap;
	const sheetH = rows * (cellH + gutterH) + (rows + 1) * gap;
	const sheet = createCanvas(sheetW, sheetH);
	const ctx = sheet.getContext("2d");
	if (!ctx) throw new Error("renderVideoContactSheet: 2D context unavailable");
	ctx.fillStyle = "#070b14";
	ctx.fillRect(0, 0, sheetW, sheetH);
	const frameCanvas = createCanvas(cellW, cellH);
	const fctx = frameCanvas.getContext("2d");
	const boundaries = options.boundaries ?? [];
	const halfStep = timestamps.length > 1 ? Math.max(.05, (timestamps[1] - timestamps[0]) * .55) : .2;
	for (let i = 0; i < timestamps.length; i++) {
		const t = timestamps[i];
		const col = i % cols;
		const row = Math.floor(i / cols);
		const tx = gap + col * (cellW + gap);
		const ty = gap + row * (cellH + gutterH + gap);
		const args = [
			"-v",
			"error",
			"-ss",
			t.toFixed(3),
			"-i",
			videoPath,
			"-frames:v",
			"1",
			"-vf",
			`scale=${cellW}:${cellH}:force_original_aspect_ratio=decrease,pad=${cellW}:${cellH}:(ow-iw)/2:(oh-ih)/2:color=#0b1120,format=rgba`,
			"-f",
			"rawvideo",
			"pipe:1"
		];
		const res = cp.spawnSync(ffmpegBin, args, { maxBuffer: 16777216 });
		if (res && res.status === 0 && res.stdout && res.stdout.byteLength >= cellW * cellH * 4 && typeof fctx.createImageData === "function") {
			const imgData = fctx.createImageData(cellW, cellH);
			imgData.data.set(res.stdout.subarray(0, cellW * cellH * 4));
			fctx.putImageData(imgData, 0, 0);
			ctx.drawImage(frameCanvas, tx, ty);
		} else {
			ctx.fillStyle = "#111827";
			ctx.fillRect(tx, ty, cellW, cellH);
		}
		const gy = ty + cellH;
		ctx.fillStyle = "#0f172a";
		ctx.fillRect(tx, gy, cellW, gutterH);
		const nearCut = boundaries.find((b) => Math.abs(b.timeSec - t) <= halfStep);
		ctx.strokeStyle = nearCut ? "#f43f5e" : "rgba(148, 163, 184, 0.22)";
		ctx.lineWidth = nearCut ? 2 : 1;
		ctx.strokeRect(tx + .5, ty + .5, cellW - 1, cellH + gutterH - 1);
		ctx.font = "bold 12px monospace";
		ctx.fillStyle = "#94a3b8";
		ctx.textAlign = "left";
		ctx.textBaseline = "middle";
		ctx.fillText(`#${String(i + 1).padStart(2, "0")}  ${formatHmsMillis(t)}`, tx + 8, gy + 13);
		if (nearCut) {
			ctx.fillStyle = "#fb7185";
			ctx.textAlign = "right";
			ctx.fillText(`${nearCut.kind.toUpperCase()} ${nearCut.score.toFixed(2)}`, tx + cellW - 8, gy + 13);
			ctx.textAlign = "left";
		}
		if (words.length > 0) {
			let centerIdx = -1;
			for (let wi = 0; wi < words.length; wi++) {
				if (t >= words[wi].startSec - .06 && t <= words[wi].endSec + .06) {
					centerIdx = wi;
					break;
				}
				if (words[wi].startSec <= t) centerIdx = wi;
			}
			if (centerIdx >= 0) {
				const w0 = Math.max(0, centerIdx - 3);
				const w1 = Math.min(words.length - 1, centerIdx + 4);
				ctx.font = "bold 12px sans-serif";
				let cx = tx + 8;
				const cy = gy + 34;
				for (let wi = w0; wi <= w1; wi++) {
					const w = words[wi];
					const isActive = t >= w.startSec - .05 && t <= w.endSec + .05;
					const tokenStr = w.text + (/[A-Za-z0-9]$/.test(w.text) ? " " : "");
					const tw = ctx.measureText(tokenStr).width;
					if (cx + tw > tx + cellW - 8) break;
					ctx.fillStyle = isActive ? "#fde047" : "#64748b";
					ctx.fillText(tokenStr, cx, cy);
					cx += tw;
				}
			}
		}
	}
	let png;
	if (typeof sheet.toBuffer === "function") {
		const buf = sheet.toBuffer("image/png");
		png = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
	} else {
		const img = ctx.getImageData(0, 0, sheetW, sheetH);
		png = encodeRgbaToPngFallback(new Uint8Array(img.data.buffer, img.data.byteOffset, img.data.byteLength), sheetW, sheetH);
	}
	return {
		width: sheetW,
		height: sheetH,
		timestampsSec: timestamps,
		png
	};
}
/**
* Step `stage` across candidate `frames` (via zero-raster `fastForward` by default) and verify that visible
* `Text`, `Panel`, `Image`, and `Sprite` bounds never overflow the viewport, intrude into the bottom subtitle
* safe zone, collide with HUD badges, or overlap sibling `Text` labels.
*/
function validateStageLayout(stage, options) {
	const frames = [...options.frames].sort((a, b) => a - b);
	const vw = stage.width;
	const vh = stage.height;
	const marginPx = options.viewportMarginPx ?? 8;
	const subSafePx = options.subtitleSafeBottomPx !== void 0 ? options.subtitleSafeBottomPx : Math.round(vh * 92 / 720);
	const strictSafe = options.strictSafeZone !== false;
	const checkOverlap = options.checkTextOverlap !== false;
	const tol = Math.max(0, options.tolerancePx ?? 3);
	const minAlpha = options.minAlpha ?? .08;
	const ignoreSet = new Set(options.ignoreTrackIds ?? []);
	const useFastForward = options.fastForward !== false;
	const hudRects = options.hudSafeRects ?? [];
	const issues = [];
	for (const targetFrame of frames) {
		const curSeq = stage.game.clock.frameSeq;
		if (targetFrame > curSeq) {
			const delta = targetFrame - curSeq;
			if (useFastForward) stage.fastForward(delta);
			else stage.stepToFrame(targetFrame);
		}
		const timeSec = +(stage.game.clock.simTimeMs / 1e3).toFixed(3);
		const boxes = [];
		const hudNodes = [];
		let subtitleActive = false;
		const walk = (list, parentVis, parentAlpha, px, py) => {
			for (let i = 0; i < list.length; i++) {
				const o = list[i];
				if (!o || !o.active) continue;
				const vis = parentVis && Boolean(o.visible);
				const alpha = parentAlpha * (typeof o.alpha === "number" ? o.alpha : 1);
				const wx = px + (o.x || 0);
				const wy = py + (o.y || 0);
				if (vis && alpha >= minAlpha) {
					const trackId = o.trackId ?? null;
					const role = o.role ?? null;
					if (!trackId || !ignoreSet.has(trackId)) {
						const t = o.type ?? "";
						if (t === "Text" || t === "Panel" || t === "Image" || t === "Sprite") {
							const sx = Math.abs(typeof o.scaleX === "number" ? o.scaleX : 1);
							const sy = Math.abs(typeof o.scaleY === "number" ? o.scaleY : 1);
							const w = typeof o.displayWidth === "number" ? o.displayWidth : (o.width || 0) * sx;
							const h = typeof o.displayHeight === "number" ? o.displayHeight : (o.height || 0) * sy;
							const ox = typeof o.displayOriginX === "number" ? o.displayOriginX * sx : (o.originX || 0) * w;
							const oy = typeof o.displayOriginY === "number" ? o.displayOriginY * sy : (o.originY || 0) * h;
							if (w > 1 && h > 1) {
								const left = wx - ox;
								const top = wy - oy;
								const right = left + w;
								const bottom = top + h;
								const isFullBleed = w >= vw * .95 && h >= vh * .95;
								if (role === "subtitle" || trackId === "stage.subtitle") {
									if (t !== "Text" || String(o.text ?? "").trim().length > 0) subtitleActive = true;
									if (left < marginPx - tol || right > vw - marginPx + tol) {
										const preview = t === "Text" ? `"${String(o.text ?? "").slice(0, 28)}"` : "subtitle";
										issues.push({
											frame: targetFrame,
											timeSec,
											code: "VIEWPORT_OVERFLOW",
											nodeDesc: `Subtitle(${preview})`,
											bounds: [
												Math.round(left),
												Math.round(top),
												Math.round(w),
												Math.round(h)
											],
											message: `[Frame ${targetFrame} / ${timeSec}s] Subtitle(${preview}) bounds [${Math.round(left)}, ${Math.round(top)}, ${Math.round(w)}x${Math.round(h)}] overflows horizontal viewport [0..${vw}]`
										});
									}
								} else if (!isFullBleed) {
									if (t === "Text" && String(o.text ?? "").trim().length === 0) {} else {
										const box = {
											desc: t === "Text" ? `Text("${String(o.text ?? "").replace(/\s+/g, " ").slice(0, 24)}")` : `${t}(${trackId ?? o.frame?.name ?? `depth=${o.depth ?? 0}`})`,
											type: t,
											trackId,
											role,
											depth: o.depth ?? 0,
											left,
											top,
											right,
											bottom,
											w,
											h
										};
										if (role === "hud-badge" || (o.depth ?? 0) >= 1e9) hudNodes.push(box);
										else boxes.push(box);
									}
								}
							}
						}
					}
				}
				if (o.type === "Container" && Array.isArray(o.list)) walk(o.list, vis, alpha, wx, wy);
			}
		};
		walk(stage.scene.children.list, true, 1, 0, 0);
		const enforceSubZone = subSafePx > 0 && (strictSafe || subtitleActive);
		const safeY = vh - subSafePx;
		for (const b of boxes) {
			if (b.left < marginPx - tol || b.right > vw - marginPx + tol || b.top < marginPx - tol || b.bottom > vh - marginPx + tol) issues.push({
				frame: targetFrame,
				timeSec,
				code: "VIEWPORT_OVERFLOW",
				nodeDesc: b.desc,
				bounds: [
					Math.round(b.left),
					Math.round(b.top),
					Math.round(b.w),
					Math.round(b.h)
				],
				message: `[Frame ${targetFrame} / ${timeSec}s] ${b.desc} [${Math.round(b.left)}, ${Math.round(b.top)}, ${Math.round(b.w)}x${Math.round(b.h)}] overflows safe viewport [${marginPx}..${vw - marginPx}, ${marginPx}..${vh - marginPx}]`
			});
			else if (enforceSubZone && b.bottom > safeY + tol) issues.push({
				frame: targetFrame,
				timeSec,
				code: "SUBTITLE_SAFE_ZONE",
				nodeDesc: b.desc,
				bounds: [
					Math.round(b.left),
					Math.round(b.top),
					Math.round(b.w),
					Math.round(b.h)
				],
				message: `[Frame ${targetFrame} / ${timeSec}s] ${b.desc} bottom=${Math.round(b.bottom)}px intrudes into subtitle safe zone (y > ${safeY}px)`
			});
			for (const h of hudNodes) if (h.type === "Panel") {
				const ix = Math.min(b.right, h.right) - Math.max(b.left, h.left);
				const iy = Math.min(b.bottom, h.bottom) - Math.max(b.top, h.top);
				if (ix > tol && iy > tol) issues.push({
					frame: targetFrame,
					timeSec,
					code: "HUD_OVERLAP",
					nodeDesc: b.desc,
					bounds: [
						Math.round(b.left),
						Math.round(b.top),
						Math.round(b.w),
						Math.round(b.h)
					],
					otherNodeDesc: h.desc,
					otherBounds: [
						Math.round(h.left),
						Math.round(h.top),
						Math.round(h.w),
						Math.round(h.h)
					],
					message: `[Frame ${targetFrame} / ${timeSec}s] ${b.desc} overlaps HUD badge ${h.desc} by ${Math.round(ix)}x${Math.round(iy)}px`
				});
			}
			for (const hr of hudRects) {
				const ix = Math.min(b.right, hr.x + hr.w) - Math.max(b.left, hr.x);
				const iy = Math.min(b.bottom, hr.y + hr.h) - Math.max(b.top, hr.y);
				if (ix > tol && iy > tol) issues.push({
					frame: targetFrame,
					timeSec,
					code: "HUD_OVERLAP",
					nodeDesc: b.desc,
					bounds: [
						Math.round(b.left),
						Math.round(b.top),
						Math.round(b.w),
						Math.round(b.h)
					],
					otherNodeDesc: hr.id ?? "hudSafeRect",
					otherBounds: [
						Math.round(hr.x),
						Math.round(hr.y),
						Math.round(hr.w),
						Math.round(hr.h)
					],
					message: `[Frame ${targetFrame} / ${timeSec}s] ${b.desc} overlaps HUD safe rect "${hr.id ?? "hudSafeRect"}" by ${Math.round(ix)}x${Math.round(iy)}px`
				});
			}
		}
		if (checkOverlap) {
			const textBoxes = boxes.filter((b) => b.type === "Text");
			for (let i = 0; i < textBoxes.length; i++) for (let j = i + 1; j < textBoxes.length; j++) {
				const a = textBoxes[i];
				const b = textBoxes[j];
				const ix = Math.min(a.right, b.right) - Math.max(a.left, b.left);
				const iy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
				if (ix > tol && iy > tol) issues.push({
					frame: targetFrame,
					timeSec,
					code: "TEXT_OVERLAP",
					nodeDesc: a.desc,
					bounds: [
						Math.round(a.left),
						Math.round(a.top),
						Math.round(a.w),
						Math.round(a.h)
					],
					otherNodeDesc: b.desc,
					otherBounds: [
						Math.round(b.left),
						Math.round(b.top),
						Math.round(b.w),
						Math.round(b.h)
					],
					message: `[Frame ${targetFrame} / ${timeSec}s] ${a.desc} overlaps ${b.desc} by ${Math.round(ix)}x${Math.round(iy)}px`
				});
			}
		}
	}
	if (options.throwOnError && issues.length > 0) throw new Error(`validateStageLayout found ${issues.length} layout violation(s):\n` + issues.map((x) => `  - ${x.message}`).join("\n"));
	return {
		ok: issues.length === 0,
		checkedFrames: frames.length,
		issues
	};
}
export { auditVideoCuts, buildFfmpegCompositeArgs, buildFfmpegRawVideoArgs, composeVideoLayers, computeSceneEnvelope, computeShotTimingBudget, computeSubtitleCues, computeSubtitleCuesFromAudioFiles, createAudioTimeline, createHeadlessStage, createHeadlessStageAsync, decodeWavMonoPcm, detectVideoCutBoundaries, encodeVideoWithFfmpeg, extractRmsEnvelope, measureSubtitleUnits, mountSubtitleOverlay, openDawnWebGpu, openHeadlessStage, openWgpuNativeFfi, parseAnnotatedScript, renderStoryboard, renderVideoContactSheet, requestHeadlessWebGpu, resolveScriptAnchors, resolveScriptAnchorsFromAudioFile, runHeadlessRollouts, segmentSubtitleClauses, unpremultiplyRgbaInPlace, validateShotTimings, validateStageLayout };
