import { PhysicalMaterial3D, applyMorphTargets3D, colorToLinearRgb, computeVertexNormals, mat4ComposeQuaternionTRS, mat4Identity } from "./pbr3d.js";
import { Animator, Camera, DirectLight, Entity, InstancedMeshRenderer, LineRenderer, MeshRenderer, PointLight, SkinnedMeshRenderer, SpotLight, decomposeMat4TRS } from "./entity.js";
// src/gltf.ts
/**
* @holtjs/stage/gltf — Zero-Dependency Isomorphic glTF 2.0 & Binary `.glb` Loader / Encoder
*
* Directly parses and instantiates Blender-exported `.glb` & `.gltf` 2.0 assets into the unified
* `@holtjs/stage/entity` scene graph (`Entity` + `Transform` + `MeshRenderer` + `LineRenderer` +
* `Camera` + `DirectLight` + `PointLight` + `Animator`).
*
* Supported glTF 2.0 core & Blender extensions:
* - Binary `.glb` chunks (`JSON` + `BIN`), embedded `data:` base64 URIs, and external `.bin` / image files
* - Built-in pure-TypeScript RFC-2083 PNG decoder + encoder (plus `createImageBitmap` & `@napi-rs/canvas` fallbacks)
* - Accessors (`BYTE`, `UNSIGNED_BYTE`, `SHORT`, `UNSIGNED_SHORT`, `UNSIGNED_INT`, `FLOAT`, normalized & interleaved `byteStride`, `sparse`)
* - Multi-primitive meshes (`TRIANGLES`, `TRIANGLE_STRIP`, `TRIANGLE_FAN`, `LINES`, `LINE_LOOP`, `LINE_STRIP`),
*   auto-computed smooth normals when `NORMAL` is omitted, and `COLOR_0` linear vertex colors
* - Principled BSDF materials + `KHR_materials_transmission`, `KHR_materials_ior`, `KHR_materials_volume`,
*   `KHR_materials_clearcoat`, `KHR_materials_emissive_strength`, `KHR_materials_unlit`, `KHR_texture_transform`
* - `KHR_lights_punctual` (`directional`, `point`, `spot`), `cameras`, and `STEP`/`LINEAR`/`CUBICSPLINE` TRS animations
*
* Contains ZERO static `node:*` imports so it bundles cleanly in Browser, Vite, Cloudflare Workers, Bun, and Node 24+.
*/
const dynamicImportGltf = (specifier) => import(
	/* @vite-ignore */
	specifier
);
const GLB_MAGIC = 0x46546c67;
const GLB_CHUNK_JSON = 0x4e4f534a;
const GLB_CHUNK_BIN = 5130562;
function decodeBase64(b64) {
	const clean = b64.replace(/\s+/g, "");
	if (typeof atob === "function") {
		const bin = atob(clean);
		const out = new Uint8Array(bin.length);
		for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
		return out;
	}
	const Buf = globalThis.Buffer;
	if (Buf) return new Uint8Array(Buf.from(clean, "base64"));
	throw new Error("decodeBase64: no base64 decoder available in current runtime.");
}
function parseDataUri(uri) {
	if (!uri.startsWith("data:")) return null;
	const comma = uri.indexOf(",");
	if (comma < 0) throw new Error("Invalid glTF data URI (missing comma).");
	const meta = uri.slice(5, comma);
	const body = uri.slice(comma + 1);
	const semi = meta.indexOf(";");
	const mimeType = semi >= 0 ? meta.slice(0, semi) : meta || "application/octet-stream";
	if (meta.includes(";base64")) return {
		mimeType,
		bytes: decodeBase64(body)
	};
	return {
		mimeType,
		bytes: new TextEncoder().encode(decodeURIComponent(body))
	};
}
let _crcTable = null;
function crc32(bytes) {
	if (!_crcTable) {
		_crcTable = /* @__PURE__ */ new Uint32Array(256);
		for (let n = 0; n < 256; n++) {
			let c = n;
			for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? 0xedb88320 ^ c >>> 1 : c >>> 1;
			_crcTable[n] = c >>> 0;
		}
	}
	let c = 0xffffffff;
	for (let i = 0; i < bytes.length; i++) c = _crcTable[(c ^ bytes[i]) & 255] ^ c >>> 8;
	return (c ^ 0xffffffff) >>> 0;
}
function adler32(bytes) {
	let a = 1;
	let b = 0;
	const MOD = 65521;
	for (let i = 0; i < bytes.length; i++) {
		a = (a + bytes[i]) % MOD;
		b = (b + a) % MOD;
	}
	return (b << 16 | a) >>> 0;
}
/**
* Synchronous zero-dependency RGBA8 -> PNG encoder (valid RFC-2083 PNG with stored zlib blocks).
* Useful for embedding procedural textures into `.glb` binaries in Browser, Bun, and Node.js!
*/
function encodePngRgba8(width, height, rgba) {
	const w = Math.max(1, width | 0);
	const h = Math.max(1, height | 0);
	const rowBytes = w * 4;
	if (rgba.length < rowBytes * h) throw new Error(`encodePngRgba8: expected at least ${rowBytes * h} RGBA bytes, got ${rgba.length}.`);
	const rawLen = h * (1 + rowBytes);
	const raw = new Uint8Array(rawLen);
	for (let y = 0; y < h; y++) {
		const dstOff = y * (1 + rowBytes);
		raw[dstOff] = 0;
		const srcOff = y * rowBytes;
		for (let i = 0; i < rowBytes; i++) raw[dstOff + 1 + i] = rgba[srcOff + i];
	}
	const maxBlock = 65535;
	const numBlocks = Math.max(1, Math.ceil(rawLen / maxBlock));
	const zlibLen = 2 + numBlocks * 5 + rawLen + 4;
	const zlib = new Uint8Array(zlibLen);
	zlib[0] = 120;
	zlib[1] = 1;
	let zp = 2;
	let rp = 0;
	for (let bi = 0; bi < numBlocks; bi++) {
		const isFinal = bi === numBlocks - 1 ? 1 : 0;
		const chunkLen = Math.min(maxBlock, rawLen - rp);
		const nlen = ~chunkLen & 65535;
		zlib[zp++] = isFinal;
		zlib[zp++] = chunkLen & 255;
		zlib[zp++] = chunkLen >>> 8 & 255;
		zlib[zp++] = nlen & 255;
		zlib[zp++] = nlen >>> 8 & 255;
		zlib.set(raw.subarray(rp, rp + chunkLen), zp);
		zp += chunkLen;
		rp += chunkLen;
	}
	const adler = adler32(raw);
	zlib[zp++] = adler >>> 24 & 255;
	zlib[zp++] = adler >>> 16 & 255;
	zlib[zp++] = adler >>> 8 & 255;
	zlib[zp++] = adler & 255;
	const makeChunk = (type4, data) => {
		const chunk = new Uint8Array(12 + data.length);
		const dv = new DataView(chunk.buffer);
		dv.setUint32(0, data.length, false);
		for (let i = 0; i < 4; i++) chunk[4 + i] = type4.charCodeAt(i);
		chunk.set(data, 8);
		dv.setUint32(8 + data.length, crc32(chunk.subarray(4, 8 + data.length)), false);
		return chunk;
	};
	const ihdr = /* @__PURE__ */ new Uint8Array(13);
	const ihdrDv = new DataView(ihdr.buffer);
	ihdrDv.setUint32(0, w, false);
	ihdrDv.setUint32(4, h, false);
	ihdr[8] = 8;
	ihdr[9] = 6;
	ihdr[10] = 0;
	ihdr[11] = 0;
	ihdr[12] = 0;
	const sig = new Uint8Array([
		137,
		80,
		78,
		71,
		13,
		10,
		26,
		10
	]);
	const cIhdr = makeChunk("IHDR", ihdr);
	const cIdat = makeChunk("IDAT", zlib);
	const cIend = makeChunk("IEND", /* @__PURE__ */ new Uint8Array(0));
	const out = new Uint8Array(sig.length + cIhdr.length + cIdat.length + cIend.length);
	let p = 0;
	out.set(sig, p);
	p += sig.length;
	out.set(cIhdr, p);
	p += cIhdr.length;
	out.set(cIdat, p);
	p += cIdat.length;
	out.set(cIend, p);
	return out;
}
async function inflateZlibBytes(compressed) {
	if (typeof DecompressionStream !== "undefined") {
		const ds = new DecompressionStream("deflate");
		const writer = ds.writable.getWriter();
		writer.write(compressed);
		writer.close();
		const ab = await new Response(ds.readable).arrayBuffer();
		return new Uint8Array(ab);
	}
	const res = (await dynamicImportGltf("node:zlib")).inflateSync(compressed);
	return new Uint8Array(res.buffer, res.byteOffset, res.byteLength);
}
function paethPredictor(a, b, c) {
	const p = a + b - c;
	const pa = Math.abs(p - a);
	const pb = Math.abs(p - b);
	const pc = Math.abs(p - c);
	if (pa <= pb && pa <= pc) return a;
	if (pb <= pc) return b;
	return c;
}
/** Pure-TypeScript RFC-2083 PNG -> `RGBA8` decoder (supports Grayscale, RGB, Indexed Palette, Gray+Alpha, RGBA, 8/16-bit). */
async function decodePngRgba8(pngBytes) {
	if (pngBytes.length < 33 || pngBytes[0] !== 137 || pngBytes[1] !== 80 || pngBytes[2] !== 78 || pngBytes[3] !== 71) throw new Error("decodePngRgba8: invalid PNG signature.");
	const dv = new DataView(pngBytes.buffer, pngBytes.byteOffset, pngBytes.byteLength);
	let width = 0;
	let height = 0;
	let bitDepth = 8;
	let colorType = 6;
	let interlace = 0;
	let palette = null;
	let trns = null;
	const idatParts = [];
	let pos = 8;
	while (pos + 8 <= pngBytes.length) {
		const len = dv.getUint32(pos, false);
		const type = String.fromCharCode(pngBytes[pos + 4], pngBytes[pos + 5], pngBytes[pos + 6], pngBytes[pos + 7]);
		const dataStart = pos + 8;
		const dataEnd = dataStart + len;
		if (dataEnd > pngBytes.length) break;
		if (type === "IHDR") {
			width = dv.getUint32(dataStart, false);
			height = dv.getUint32(dataStart + 4, false);
			bitDepth = pngBytes[dataStart + 8];
			colorType = pngBytes[dataStart + 9];
			interlace = pngBytes[dataStart + 12];
		} else if (type === "PLTE") palette = pngBytes.subarray(dataStart, dataEnd);
		else if (type === "tRNS") trns = pngBytes.subarray(dataStart, dataEnd);
		else if (type === "IDAT") idatParts.push(pngBytes.subarray(dataStart, dataEnd));
		else if (type === "IEND") break;
		pos = dataEnd + 4;
	}
	if (width <= 0 || height <= 0) throw new Error("decodePngRgba8: missing IHDR dimensions.");
	if (interlace !== 0) throw new Error("decodePngRgba8: Adam7 interlaced PNG requires browser/canvas fallback.");
	if (bitDepth !== 8 && bitDepth !== 16) throw new Error(`decodePngRgba8: unsupported PNG bitDepth ${bitDepth}.`);
	let totalIdat = 0;
	for (let i = 0; i < idatParts.length; i++) totalIdat += idatParts[i].length;
	const idatCombined = new Uint8Array(totalIdat);
	let ip = 0;
	for (let i = 0; i < idatParts.length; i++) {
		idatCombined.set(idatParts[i], ip);
		ip += idatParts[i].length;
	}
	const inflated = await inflateZlibBytes(idatCombined);
	const channels = colorType === 0 ? 1 : colorType === 2 ? 3 : colorType === 3 ? 1 : colorType === 4 ? 2 : 4;
	const bytesPerSample = bitDepth === 16 ? 2 : 1;
	const bpp = channels * bytesPerSample;
	const stride = width * bpp;
	const currRow = new Uint8Array(stride);
	const prevRow = new Uint8Array(stride);
	const out = new Uint8Array(width * height * 4);
	let srcOff = 0;
	for (let y = 0; y < height; y++) {
		const filter = inflated[srcOff++];
		for (let x = 0; x < stride; x++) {
			const raw = inflated[srcOff++] ?? 0;
			const a = x >= bpp ? currRow[x - bpp] : 0;
			const b = prevRow[x];
			const c = x >= bpp ? prevRow[x - bpp] : 0;
			let recon = raw;
			if (filter === 1) recon = raw + a & 255;
			else if (filter === 2) recon = raw + b & 255;
			else if (filter === 3) recon = raw + (a + b >>> 1) & 255;
			else if (filter === 4) recon = raw + paethPredictor(a, b, c) & 255;
			currRow[x] = recon;
		}
		const rowOutBase = y * width * 4;
		for (let px = 0; px < width; px++) {
			const s = px * bpp;
			const d = rowOutBase + px * 4;
			if (colorType === 6) {
				out[d] = currRow[s];
				out[d + 1] = currRow[s + bytesPerSample];
				out[d + 2] = currRow[s + bytesPerSample * 2];
				out[d + 3] = currRow[s + bytesPerSample * 3];
			} else if (colorType === 2) {
				const r = currRow[s];
				const g = currRow[s + bytesPerSample];
				const b = currRow[s + bytesPerSample * 2];
				out[d] = r;
				out[d + 1] = g;
				out[d + 2] = b;
				out[d + 3] = trns && trns.length >= 6 && r === trns[1] && g === trns[3] && b === trns[5] ? 0 : 255;
			} else if (colorType === 0) {
				const lum = currRow[s];
				out[d] = lum;
				out[d + 1] = lum;
				out[d + 2] = lum;
				out[d + 3] = trns && trns.length >= 2 && lum === trns[1] ? 0 : 255;
			} else if (colorType === 4) {
				const lum = currRow[s];
				out[d] = lum;
				out[d + 1] = lum;
				out[d + 2] = lum;
				out[d + 3] = currRow[s + bytesPerSample];
			} else if (colorType === 3) {
				const idx = currRow[s];
				const pOff = idx * 3;
				out[d] = palette && pOff + 2 < palette.length ? palette[pOff] : 0;
				out[d + 1] = palette && pOff + 2 < palette.length ? palette[pOff + 1] : 0;
				out[d + 2] = palette && pOff + 2 < palette.length ? palette[pOff + 2] : 0;
				out[d + 3] = trns && idx < trns.length ? trns[idx] : 255;
			}
		}
		prevRow.set(currRow);
	}
	return {
		width,
		height,
		data: out
	};
}
/** Universal image-bytes (`PNG`, `JPEG`, `WebP`) -> `RGBA8` decoder across Browser, Bun, and Node.js. */
async function decodeImageBytesToRgba8(bytes, mimeType) {
	if (mimeType === "image/png" || bytes.length >= 8 && bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71) try {
		return await decodePngRgba8(bytes);
	} catch {}
	const g = globalThis;
	if (typeof g.createImageBitmap === "function" && typeof g.OffscreenCanvas === "function") {
		const blob = new Blob([bytes], { type: mimeType || "image/png" });
		const bmp = await g.createImageBitmap(blob);
		const ctx = new g.OffscreenCanvas(bmp.width, bmp.height).getContext("2d");
		ctx.drawImage(bmp, 0, 0);
		const imgData = ctx.getImageData(0, 0, bmp.width, bmp.height);
		bmp.close?.();
		return {
			width: bmp.width,
			height: bmp.height,
			data: new Uint8Array(imgData.data.buffer, imgData.data.byteOffset, imgData.data.byteLength)
		};
	}
	try {
		const napiCanvas = await dynamicImportGltf("@napi-rs/canvas");
		const img = await napiCanvas.loadImage(bytes);
		const w = Math.max(1, img.width | 0);
		const h = Math.max(1, img.height | 0);
		const ctx = napiCanvas.createCanvas(w, h).getContext("2d");
		ctx.drawImage(img, 0, 0, w, h);
		const imgData = ctx.getImageData(0, 0, w, h);
		return {
			width: w,
			height: h,
			data: new Uint8Array(imgData.data.buffer, imgData.data.byteOffset, imgData.data.byteLength)
		};
	} catch (err) {
		throw new Error(`decodeImageBytesToRgba8: unable to decode ${mimeType ?? "image"} (${err instanceof Error ? err.message : String(err)}).`);
	}
}
function isGlbBytes(bytes) {
	if (bytes.byteLength < 12) return false;
	return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0, true) === GLB_MAGIC;
}
function parseGlb(bytes) {
	if (bytes.byteLength < 20) throw new Error(`parseGlb: buffer too short (${bytes.byteLength} bytes).`);
	const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const magic = dv.getUint32(0, true);
	if (magic !== GLB_MAGIC) throw new Error(`parseGlb: invalid magic 0x${magic.toString(16)} (expected 'glTF' 0x46546c67).`);
	const version = dv.getUint32(4, true);
	if (version !== 2) throw new Error(`parseGlb: unsupported glTF binary version ${version} (expected 2).`);
	let json = null;
	let binChunk = null;
	let offset = 12;
	while (offset + 8 <= bytes.byteLength) {
		const chunkLength = dv.getUint32(offset, true);
		const chunkType = dv.getUint32(offset + 4, true);
		const dataStart = offset + 8;
		const dataEnd = Math.min(bytes.byteLength, dataStart + chunkLength);
		const slice = bytes.subarray(dataStart, dataEnd);
		if (chunkType === GLB_CHUNK_JSON) {
			const jsonText = new TextDecoder().decode(slice).replace(/\0+$/g, "");
			json = JSON.parse(jsonText);
		} else if (chunkType === GLB_CHUNK_BIN && !binChunk) binChunk = slice;
		offset = dataStart + (chunkLength + 3 & -4);
	}
	if (!json) throw new Error("parseGlb: missing JSON chunk in .glb container.");
	return {
		json,
		binChunk
	};
}
/** Pack a glTF 2.0 JSON object and optional binary buffer into a spec-compliant 4-byte-aligned `.glb` file. */
function encodeGlb(json, binChunk) {
	const jsonRaw = new TextEncoder().encode(JSON.stringify(json));
	const jsonPaddedLen = jsonRaw.byteLength + 3 & -4;
	const binPaddedLen = (binChunk ? binChunk.byteLength : 0) + 3 & -4;
	const totalLen = 20 + jsonPaddedLen + (binChunk ? 8 + binPaddedLen : 0);
	const out = new Uint8Array(totalLen);
	const dv = new DataView(out.buffer);
	dv.setUint32(0, GLB_MAGIC, true);
	dv.setUint32(4, 2, true);
	dv.setUint32(8, totalLen, true);
	dv.setUint32(12, jsonPaddedLen, true);
	dv.setUint32(16, GLB_CHUNK_JSON, true);
	out.set(jsonRaw, 20);
	for (let i = jsonRaw.byteLength; i < jsonPaddedLen; i++) out[20 + i] = 32;
	if (binChunk) {
		const binHeaderOff = 20 + jsonPaddedLen;
		dv.setUint32(binHeaderOff, binPaddedLen, true);
		dv.setUint32(binHeaderOff + 4, GLB_CHUNK_BIN, true);
		out.set(binChunk, binHeaderOff + 8);
	}
	return out;
}
const TYPE_COUNTS = {
	SCALAR: 1,
	VEC2: 2,
	VEC3: 3,
	VEC4: 4,
	MAT2: 4,
	MAT3: 9,
	MAT4: 16
};
function componentByteSize(componentType) {
	switch (componentType) {
		case 5120:
		case 5121: return 1;
		case 5122:
		case 5123: return 2;
		case 5125:
		case 5126: return 4;
		default: throw new Error(`Unsupported glTF accessor componentType ${componentType}.`);
	}
}
function readComponentAsFloat(dv, byteOffset, componentType, normalized) {
	switch (componentType) {
		case 5126: return dv.getFloat32(byteOffset, true);
		case 5121: {
			const v = dv.getUint8(byteOffset);
			return normalized ? v / 255 : v;
		}
		case 5120: {
			const v = dv.getInt8(byteOffset);
			return normalized ? Math.max(-1, v / 127) : v;
		}
		case 5123: {
			const v = dv.getUint16(byteOffset, true);
			return normalized ? v / 65535 : v;
		}
		case 5122: {
			const v = dv.getInt16(byteOffset, true);
			return normalized ? Math.max(-1, v / 32767) : v;
		}
		case 5125: {
			const v = dv.getUint32(byteOffset, true);
			return normalized ? v / 0xffffffff : v;
		}
		default: return 0;
	}
}
function readAccessorFloats(gltf, buffers, accessorIndex) {
	const acc = gltf.accessors?.[accessorIndex];
	if (!acc) throw new Error(`Missing glTF accessor ${accessorIndex}.`);
	const count = acc.count ?? 0;
	const numComponents = TYPE_COUNTS[acc.type] ?? 1;
	const compType = acc.componentType;
	const compSize = componentByteSize(compType);
	const normalized = Boolean(acc.normalized);
	const out = new Float32Array(count * numComponents);
	if (acc.bufferView !== void 0) {
		const bv = gltf.bufferViews?.[acc.bufferView];
		if (!bv) throw new Error(`Missing glTF bufferView ${acc.bufferView}.`);
		const buf = buffers[bv.buffer ?? 0];
		if (!buf) throw new Error(`Missing glTF buffer ${bv.buffer ?? 0}.`);
		const baseOffset = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
		const elemSize = numComponents * compSize;
		const stride = bv.byteStride && bv.byteStride > 0 ? bv.byteStride : elemSize;
		const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
		for (let i = 0; i < count; i++) {
			const elemOff = baseOffset + i * stride;
			const dstBase = i * numComponents;
			for (let c = 0; c < numComponents; c++) out[dstBase + c] = readComponentAsFloat(dv, elemOff + c * compSize, compType, normalized);
		}
	}
	if (acc.sparse && acc.sparse.count > 0) {
		const spCount = acc.sparse.count;
		const idxInfo = acc.sparse.indices;
		const valInfo = acc.sparse.values;
		const idxBv = gltf.bufferViews?.[idxInfo.bufferView];
		const valBv = gltf.bufferViews?.[valInfo.bufferView];
		if (idxBv && valBv) {
			const idxBuf = buffers[idxBv.buffer ?? 0];
			const valBuf = buffers[valBv.buffer ?? 0];
			const idxDv = new DataView(idxBuf.buffer, idxBuf.byteOffset, idxBuf.byteLength);
			const valDv = new DataView(valBuf.buffer, valBuf.byteOffset, valBuf.byteLength);
			const idxCompSize = componentByteSize(idxInfo.componentType);
			const idxBase = (idxBv.byteOffset ?? 0) + (idxInfo.byteOffset ?? 0);
			const valBase = (valBv.byteOffset ?? 0) + (valInfo.byteOffset ?? 0);
			const elemSize = numComponents * compSize;
			for (let s = 0; s < spCount; s++) {
				const targetIdx = Math.round(readComponentAsFloat(idxDv, idxBase + s * idxCompSize, idxInfo.componentType, false));
				if (targetIdx >= 0 && targetIdx < count) {
					const dstBase = targetIdx * numComponents;
					const srcBase = valBase + s * elemSize;
					for (let c = 0; c < numComponents; c++) out[dstBase + c] = readComponentAsFloat(valDv, srcBase + c * compSize, compType, normalized);
				}
			}
		}
	}
	return {
		data: out,
		count,
		numComponents
	};
}
function readAccessorIndices(gltf, buffers, accessorIndex) {
	const { data, count } = readAccessorFloats(gltf, buffers, accessorIndex);
	const out = new Uint32Array(count);
	for (let i = 0; i < count; i++) out[i] = data[i] >>> 0;
	return out;
}
function readBufferViewSlice(gltf, buffers, bufferViewIndex) {
	const bv = gltf.bufferViews?.[bufferViewIndex];
	if (!bv) throw new Error(`Missing glTF bufferView ${bufferViewIndex}.`);
	const buf = buffers[bv.buffer ?? 0];
	if (!buf) throw new Error(`Missing glTF buffer ${bv.buffer ?? 0}.`);
	const off = bv.byteOffset ?? 0;
	const len = bv.byteLength ?? 0;
	return buf.subarray(off, off + len);
}
function mapSamplerWrap(wrap) {
	return wrap === 33071 ? "clamp-to-edge" : "repeat";
}
function mapSamplerFilter(magFilter, minFilter) {
	if (magFilter === 9728 || minFilter === 9728 || minFilter === 9984 || minFilter === 9986) return "nearest";
	return "linear";
}
function buildGltfMaterial(matDef, textures, gltfTextures) {
	if (!matDef) return new PhysicalMaterial3D({
		color: 0xffffff,
		roughness: .5,
		metalness: 0,
		cullMode: "back"
	});
	const pbr = matDef.pbrMetallicRoughness ?? {};
	const bcf = pbr.baseColorFactor ?? [
		1,
		1,
		1,
		1
	];
	const baseColorLinear = [
		bcf[0] ?? 1,
		bcf[1] ?? 1,
		bcf[2] ?? 1
	];
	const baseAlpha = bcf[3] ?? 1;
	const hasPbrBlock = Boolean(matDef.pbrMetallicRoughness);
	const metalness = pbr.metallicFactor ?? (hasPbrBlock ? 1 : 0);
	const roughness = pbr.roughnessFactor ?? (hasPbrBlock ? 1 : .5);
	let map = null;
	let uvScale = [1, 1];
	let uvOffset = [0, 0];
	const baseTexInfo = pbr.baseColorTexture;
	if (baseTexInfo && typeof baseTexInfo.index === "number") {
		const rawTex = textures[baseTexInfo.index] ?? null;
		if (rawTex) map = rawTex.linear ? {
			...rawTex,
			linear: false
		} : rawTex;
		const xf = baseTexInfo.extensions?.KHR_texture_transform;
		if (xf) {
			if (Array.isArray(xf.scale)) uvScale = [xf.scale[0] ?? 1, xf.scale[1] ?? 1];
			if (Array.isArray(xf.offset)) uvOffset = [xf.offset[0] ?? 0, xf.offset[1] ?? 0];
		}
	}
	let metallicRoughnessMap = null;
	const mrTexInfo = pbr.metallicRoughnessTexture;
	if (mrTexInfo && typeof mrTexInfo.index === "number") {
		const rawMr = textures[mrTexInfo.index] ?? null;
		if (rawMr) metallicRoughnessMap = rawMr.linear ? rawMr : {
			...rawMr,
			linear: true
		};
	}
	let emissiveMap = null;
	const emTexInfo = matDef.emissiveTexture;
	if (emTexInfo && typeof emTexInfo.index === "number") {
		const rawEm = textures[emTexInfo.index] ?? null;
		if (rawEm) emissiveMap = rawEm.linear ? {
			...rawEm,
			linear: false
		} : rawEm;
	}
	let normalMap = null;
	let normalScale = 1;
	const normTexInfo = matDef.normalTexture;
	if (normTexInfo && typeof normTexInfo.index === "number") {
		const rawNorm = textures[normTexInfo.index] ?? null;
		if (rawNorm) normalMap = rawNorm.linear ? rawNorm : {
			...rawNorm,
			linear: true
		};
		if (typeof normTexInfo.scale === "number" && Number.isFinite(normTexInfo.scale)) normalScale = normTexInfo.scale;
	}
	let aoMap = null;
	let aoMapIntensity = 1;
	const occTexInfo = matDef.occlusionTexture;
	if (occTexInfo && typeof occTexInfo.index === "number") {
		const rawOcc = textures[occTexInfo.index] ?? null;
		if (rawOcc) aoMap = rawOcc.linear ? rawOcc : {
			...rawOcc,
			linear: true
		};
		if (typeof occTexInfo.strength === "number" && Number.isFinite(occTexInfo.strength)) aoMapIntensity = occTexInfo.strength;
	}
	const emf = matDef.emissiveFactor ?? [
		0,
		0,
		0
	];
	const hasEmissive = (emf[0] ?? 0) > 0 || (emf[1] ?? 0) > 0 || (emf[2] ?? 0) > 0 || Boolean(emissiveMap);
	const emStrength = matDef.extensions?.KHR_materials_emissive_strength?.emissiveStrength ?? 1;
	const ext = matDef.extensions ?? {};
	const transmission = ext.KHR_materials_transmission?.transmissionFactor ?? 0;
	const ior = ext.KHR_materials_ior?.ior ?? 1.5;
	const volExt = ext.KHR_materials_volume;
	const thickness = volExt?.thicknessFactor ?? .65;
	const attenuationDistance = volExt?.attenuationDistance !== void 0 && Number.isFinite(volExt.attenuationDistance) ? volExt.attenuationDistance : 3.5;
	const attColArr = volExt?.attenuationColor;
	const attenuationColor = attColArr ? [
		attColArr[0] ?? 1,
		attColArr[1] ?? 1,
		attColArr[2] ?? 1
	] : baseColorLinear;
	const ccExt = ext.KHR_materials_clearcoat;
	const clearcoat = ccExt?.clearcoatFactor;
	const clearcoatRoughness = ccExt?.clearcoatRoughnessFactor;
	const anisoExt = ext.KHR_materials_anisotropy;
	const anisotropy = typeof anisoExt?.anisotropyStrength === "number" && Number.isFinite(anisoExt.anisotropyStrength) ? anisoExt.anisotropyStrength : 0;
	const anisotropyRotation = typeof anisoExt?.anisotropyRotation === "number" && Number.isFinite(anisoExt.anisotropyRotation) ? anisoExt.anisotropyRotation : 0;
	const sheenExt = ext.KHR_materials_sheen;
	const sheen = sheenExt ? 1 : 0;
	const sheenRoughness = typeof sheenExt?.sheenRoughnessFactor === "number" && Number.isFinite(sheenExt.sheenRoughnessFactor) ? sheenExt.sheenRoughnessFactor : .5;
	const sheenColArr = sheenExt?.sheenColorFactor;
	const sheenColor = sheenColArr ? [
		sheenColArr[0] ?? 0,
		sheenColArr[1] ?? 0,
		sheenColArr[2] ?? 0
	] : [
		0,
		0,
		0
	];
	const iriExt = ext.KHR_materials_iridescence;
	const iridescence = typeof iriExt?.iridescenceFactor === "number" && Number.isFinite(iriExt.iridescenceFactor) ? iriExt.iridescenceFactor : 0;
	const iridescenceIor = typeof iriExt?.iridescenceIor === "number" && Number.isFinite(iriExt.iridescenceIor) ? iriExt.iridescenceIor : 1.3;
	const iriMin = typeof iriExt?.iridescenceThicknessMinimum === "number" && Number.isFinite(iriExt.iridescenceThicknessMinimum) ? iriExt.iridescenceThicknessMinimum : 100;
	const iriMax = typeof iriExt?.iridescenceThicknessMaximum === "number" && Number.isFinite(iriExt.iridescenceThicknessMaximum) ? iriExt.iridescenceThicknessMaximum : 400;
	const specExt = ext.KHR_materials_specular;
	const specularIntensity = typeof specExt?.specularFactor === "number" && Number.isFinite(specExt.specularFactor) ? Math.max(0, Math.min(1, specExt.specularFactor)) : 1;
	const specColArr = specExt?.specularColorFactor;
	const specularColor = specColArr ? [
		specColArr[0] ?? 1,
		specColArr[1] ?? 1,
		specColArr[2] ?? 1
	] : [
		1,
		1,
		1
	];
	const unlit = Boolean(ext.KHR_materials_unlit);
	const rawAlphaMode = String(matDef.alphaMode ?? "OPAQUE").toUpperCase();
	const alphaMode = rawAlphaMode === "MASK" ? "MASK" : rawAlphaMode === "BLEND" ? "BLEND" : "OPAQUE";
	const alphaCutoff = matDef.alphaCutoff ?? .5;
	const doubleSided = Boolean(matDef.doubleSided);
	return new PhysicalMaterial3D({
		color: baseColorLinear,
		opacity: baseAlpha,
		map,
		metallicRoughnessMap,
		emissiveMap,
		normalMap,
		normalScale,
		aoMap,
		aoMapIntensity,
		emissive: [
			emf[0] ?? 0,
			emf[1] ?? 0,
			emf[2] ?? 0
		],
		emissiveIntensity: hasEmissive ? emStrength : 0,
		roughness,
		metalness,
		transmission,
		ior,
		thickness,
		attenuationColor,
		attenuationDistance,
		clearcoat,
		clearcoatRoughness,
		anisotropy,
		anisotropyRotation,
		sheen: sheen > 0 && (sheenColor[0] > 0 || sheenColor[1] > 0 || sheenColor[2] > 0) ? sheen : 0,
		sheenRoughness,
		sheenColor,
		iridescence,
		iridescenceIor,
		iridescenceThicknessRange: [iriMin, iriMax],
		specularIntensity,
		specularColor,
		unlit,
		alphaMode,
		alphaCutoff,
		uvScale,
		uvOffset,
		cullMode: doubleSided ? "none" : transmission > 0 ? "back" : "back"
	});
}
function triangulateStripOrFan(rawIndices, mode) {
	if (rawIndices.length < 3) return /* @__PURE__ */ new Uint32Array(0);
	const triCount = rawIndices.length - 2;
	const out = new Uint32Array(triCount * 3);
	let p = 0;
	if (mode === 5) for (let i = 0; i < triCount; i++) if ((i & 1) === 0) {
		out[p++] = rawIndices[i];
		out[p++] = rawIndices[i + 1];
		out[p++] = rawIndices[i + 2];
	} else {
		out[p++] = rawIndices[i + 1];
		out[p++] = rawIndices[i];
		out[p++] = rawIndices[i + 2];
	}
	else {
		const root = rawIndices[0];
		for (let i = 0; i < triCount; i++) {
			out[p++] = root;
			out[p++] = rawIndices[i + 1];
			out[p++] = rawIndices[i + 2];
		}
	}
	return out;
}
function bakeLinearVertexColorMap(colors, colorComponents, vertexCount) {
	const c0r = colors[0] ?? 1;
	const c0g = colors[1] ?? 1;
	const c0b = colors[2] ?? 1;
	const c0a = colorComponents >= 4 ? colors[3] ?? 1 : 1;
	let allSame = true;
	for (let i = 1; i < vertexCount; i++) {
		const b = i * colorComponents;
		const ca = colorComponents >= 4 ? colors[b + 3] : 1;
		if (Math.abs(colors[b] - c0r) > .001 || Math.abs(colors[b + 1] - c0g) > .001 || Math.abs(colors[b + 2] - c0b) > .001 || Math.abs(ca - c0a) > .001) {
			allSame = false;
			break;
		}
	}
	const uvs = new Float32Array(vertexCount * 2);
	if (allSame) return {
		tex: {
			width: 1,
			height: 1,
			data: new Uint8Array([
				255,
				255,
				255,
				255
			]),
			linear: true
		},
		uvs,
		uniformColor: [
			c0r,
			c0g,
			c0b
		],
		uniformAlpha: c0a
	};
	const paletteMap = /* @__PURE__ */ new Map();
	const paletteRgba = [];
	const vertSwatch = new Uint16Array(vertexCount);
	let isDiscretePalette = true;
	for (let i = 0; i < vertexCount; i++) {
		const src = i * colorComponents;
		const r8 = Math.max(0, Math.min(255, Math.round((colors[src] ?? 1) * 255)));
		const g8 = Math.max(0, Math.min(255, Math.round((colors[src + 1] ?? 1) * 255)));
		const b8 = Math.max(0, Math.min(255, Math.round((colors[src + 2] ?? 1) * 255)));
		const a8 = Math.max(0, Math.min(255, Math.round((colorComponents >= 4 ? colors[src + 3] ?? 1 : 1) * 255)));
		const key = (r8 << 24 | g8 << 16 | b8 << 8 | a8) >>> 0;
		let idx = paletteMap.get(key);
		if (idx === void 0) {
			if (paletteMap.size >= 256) {
				isDiscretePalette = false;
				break;
			}
			idx = paletteMap.size;
			paletteMap.set(key, idx);
			paletteRgba.push(r8, g8, b8, a8);
		}
		vertSwatch[i] = idx;
	}
	if (isDiscretePalette && paletteMap.size > 0) {
		const gridCols = Math.max(1, Math.ceil(Math.sqrt(paletteMap.size)));
		const gridRows = Math.max(1, Math.ceil(paletteMap.size / gridCols));
		const cell = 4;
		const texW = gridCols * cell;
		const texH = gridRows * cell;
		const rgba = new Uint8Array(texW * texH * 4);
		for (let s = 0; s < paletteMap.size; s++) {
			const gx = s % gridCols;
			const gy = s / gridCols | 0;
			const r8 = paletteRgba[s * 4];
			const g8 = paletteRgba[s * 4 + 1];
			const b8 = paletteRgba[s * 4 + 2];
			const a8 = paletteRgba[s * 4 + 3];
			for (let dy = 0; dy < cell; dy++) for (let dx = 0; dx < cell; dx++) {
				const dst = ((gy * cell + dy) * texW + (gx * cell + dx)) * 4;
				rgba[dst] = r8;
				rgba[dst + 1] = g8;
				rgba[dst + 2] = b8;
				rgba[dst + 3] = a8;
			}
		}
		for (let i = 0; i < vertexCount; i++) {
			const s = vertSwatch[i];
			const gx = s % gridCols;
			const gy = s / gridCols | 0;
			uvs[i * 2] = (gx * cell + 2) / texW;
			uvs[i * 2 + 1] = (gy * cell + 2) / texH;
		}
		return {
			tex: {
				width: texW,
				height: texH,
				data: rgba,
				linear: true,
				filter: "nearest",
				addressModeU: "clamp-to-edge",
				addressModeV: "clamp-to-edge"
			},
			uvs,
			uniformColor: null,
			uniformAlpha: 1
		};
	}
	const texW = Math.max(1, Math.min(1024, Math.ceil(Math.sqrt(vertexCount))));
	const texH = Math.max(1, Math.ceil(vertexCount / texW));
	const rgba = new Uint8Array(texW * texH * 4);
	for (let i = 0; i < vertexCount; i++) {
		const ix = i % texW;
		const iy = i / texW | 0;
		const src = i * colorComponents;
		const dst = (iy * texW + ix) * 4;
		rgba[dst + 0] = Math.max(0, Math.min(255, Math.round(colors[src] * 255)));
		rgba[dst + 1] = Math.max(0, Math.min(255, Math.round(colors[src + 1] * 255)));
		rgba[dst + 2] = Math.max(0, Math.min(255, Math.round(colors[src + 2] * 255)));
		const a = colorComponents >= 4 ? colors[src + 3] : 1;
		rgba[dst + 3] = Math.max(0, Math.min(255, Math.round(a * 255)));
		uvs[i * 2] = (ix + .5) / texW;
		uvs[i * 2 + 1] = (iy + .5) / texH;
	}
	return {
		tex: {
			width: texW,
			height: texH,
			data: rgba,
			linear: true,
			filter: "nearest",
			addressModeU: "clamp-to-edge",
			addressModeV: "clamp-to-edge"
		},
		uvs,
		uniformColor: null,
		uniformAlpha: 1
	};
}
function buildPrimitiveAsset(gltf, buffers, prim, materials, meshDef) {
	const attrs = prim.attributes ?? {};
	if (attrs.POSITION === void 0) return null;
	const posAcc = readAccessorFloats(gltf, buffers, attrs.POSITION);
	const vCount = posAcc.count;
	if (vCount === 0) return null;
	const mode = prim.mode ?? 4;
	const normAcc = attrs.NORMAL !== void 0 ? readAccessorFloats(gltf, buffers, attrs.NORMAL) : null;
	const uvAcc = attrs.TEXCOORD_0 !== void 0 ? readAccessorFloats(gltf, buffers, attrs.TEXCOORD_0) : null;
	const colAcc = attrs.COLOR_0 !== void 0 ? readAccessorFloats(gltf, buffers, attrs.COLOR_0) : null;
	let rawIndices;
	if (prim.indices !== void 0) rawIndices = readAccessorIndices(gltf, buffers, prim.indices);
	else {
		rawIndices = new Uint32Array(vCount);
		for (let i = 0; i < vCount; i++) rawIndices[i] = i;
	}
	const baseMat = typeof prim.material === "number" && materials[prim.material] ? materials[prim.material] : new PhysicalMaterial3D({
		color: 0xffffff,
		roughness: .5,
		metalness: 0,
		cullMode: "back"
	});
	if (mode === 1 || mode === 2 || mode === 3) {
		const pairs = [];
		if (mode === 1) for (let i = 0; i + 1 < rawIndices.length; i += 2) pairs.push(rawIndices[i], rawIndices[i + 1]);
		else if (mode === 3) for (let i = 0; i + 1 < rawIndices.length; i++) pairs.push(rawIndices[i], rawIndices[i + 1]);
		else if (rawIndices.length >= 2) for (let i = 0; i < rawIndices.length; i++) pairs.push(rawIndices[i], rawIndices[(i + 1) % rawIndices.length]);
		const lineVerts = new Float32Array(pairs.length * 7);
		const matCol = typeof baseMat.color === "number" ? [
			Math.pow((baseMat.color >>> 16 & 255) / 255, 2.2),
			Math.pow((baseMat.color >>> 8 & 255) / 255, 2.2),
			Math.pow((baseMat.color & 255) / 255, 2.2)
		] : [
			baseMat.color[0],
			baseMat.color[1],
			baseMat.color[2]
		];
		for (let i = 0; i < pairs.length; i++) {
			const vi = pairs[i];
			const o = i * 7;
			lineVerts[o + 0] = posAcc.data[vi * 3];
			lineVerts[o + 1] = posAcc.data[vi * 3 + 1];
			lineVerts[o + 2] = posAcc.data[vi * 3 + 2];
			if (colAcc) {
				const cs = colAcc.numComponents;
				lineVerts[o + 3] = colAcc.data[vi * cs] * matCol[0];
				lineVerts[o + 4] = colAcc.data[vi * cs + 1] * matCol[1];
				lineVerts[o + 5] = colAcc.data[vi * cs + 2] * matCol[2];
				lineVerts[o + 6] = cs >= 4 ? colAcc.data[vi * cs + 3] : 1;
			} else {
				lineVerts[o + 3] = matCol[0];
				lineVerts[o + 4] = matCol[1];
				lineVerts[o + 5] = matCol[2];
				lineVerts[o + 6] = 1;
			}
		}
		return {
			kind: "lines",
			geometry: {
				vertices: lineVerts,
				version: 1
			},
			opacity: baseMat.opacity
		};
	}
	const indices = mode === 5 || mode === 6 ? triangulateStripOrFan(rawIndices, mode) : rawIndices;
	let mat = baseMat;
	let uvSource = uvAcc ? uvAcc.data : null;
	if (colAcc && !mat.map) {
		const baked = bakeLinearVertexColorMap(colAcc.data, colAcc.numComponents, vCount);
		const mCol = typeof mat.color === "number" ? [
			Math.pow((mat.color >>> 16 & 255) / 255, 2.2),
			Math.pow((mat.color >>> 8 & 255) / 255, 2.2),
			Math.pow((mat.color & 255) / 255, 2.2)
		] : [
			mat.color[0],
			mat.color[1],
			mat.color[2]
		];
		mat = new PhysicalMaterial3D({
			color: baked.uniformColor ? [
				mCol[0] * baked.uniformColor[0],
				mCol[1] * baked.uniformColor[1],
				mCol[2] * baked.uniformColor[2]
			] : mCol,
			opacity: mat.opacity * baked.uniformAlpha,
			map: baked.uniformColor ? null : baked.tex,
			metallicRoughnessMap: mat.metallicRoughnessMap,
			emissiveMap: mat.emissiveMap,
			normalMap: mat.normalMap,
			normalScale: mat.normalScale,
			aoMap: mat.aoMap,
			aoMapIntensity: mat.aoMapIntensity,
			emissive: mat.emissive,
			emissiveIntensity: mat.emissiveIntensity,
			roughness: mat.roughness,
			metalness: mat.metalness,
			transmission: mat.transmission,
			ior: mat.ior,
			thickness: mat.thickness,
			attenuationColor: mat.attenuationColor,
			attenuationDistance: mat.attenuationDistance,
			clearcoat: mat.clearcoat,
			clearcoatRoughness: mat.clearcoatRoughness,
			anisotropy: mat.anisotropy,
			anisotropyRotation: mat.anisotropyRotation,
			sheen: mat.sheen,
			sheenRoughness: mat.sheenRoughness,
			sheenColor: mat.sheenColor,
			iridescence: mat.iridescence,
			iridescenceIor: mat.iridescenceIor,
			iridescenceThicknessRange: mat.iridescenceThicknessRange,
			subsurface: mat.subsurface,
			subsurfaceColor: mat.subsurfaceColor,
			subsurfacePower: mat.subsurfacePower,
			specularIntensity: mat.specularIntensity,
			specularColor: mat.specularColor,
			envMapIntensity: mat.envMapIntensity,
			alphaMode: mat.alphaMode,
			alphaCutoff: mat.alphaCutoff,
			unlit: mat.unlit,
			receiveShadow: mat.receiveShadow,
			cullMode: mat.cullMode
		});
		if (!baked.uniformColor) uvSource = baked.uvs;
	}
	const vertices = new Float32Array(vCount * 8);
	for (let i = 0; i < vCount; i++) {
		const o = i * 8;
		vertices[o + 0] = posAcc.data[i * 3];
		vertices[o + 1] = posAcc.data[i * 3 + 1];
		vertices[o + 2] = posAcc.data[i * 3 + 2];
		if (normAcc) {
			const rnx = normAcc.data[i * 3];
			const rny = normAcc.data[i * 3 + 1];
			const rnz = normAcc.data[i * 3 + 2];
			const nl = Math.hypot(rnx, rny, rnz);
			if (nl > 1e-8) {
				vertices[o + 3] = rnx / nl;
				vertices[o + 4] = rny / nl;
				vertices[o + 5] = rnz / nl;
			} else {
				vertices[o + 3] = 0;
				vertices[o + 4] = 1;
				vertices[o + 5] = 0;
			}
		}
		if (uvSource) {
			vertices[o + 6] = uvSource[i * 2];
			vertices[o + 7] = uvSource[i * 2 + 1];
		}
	}
	let morphTargets;
	let morphTargetNames;
	let defaultMorphWeights;
	const targetDefs = Array.isArray(prim.targets) ? prim.targets : void 0;
	if (targetDefs && targetDefs.length > 0) {
		const rawNames = Array.isArray(meshDef?.extras?.targetNames) ? meshDef.extras.targetNames : Array.isArray(prim.extras?.targetNames) ? prim.extras.targetNames : void 0;
		morphTargets = [];
		morphTargetNames = [];
		for (let ti = 0; ti < targetDefs.length; ti++) {
			const tDef = targetDefs[ti] ?? {};
			const tName = typeof rawNames?.[ti] === "string" && rawNames[ti].length > 0 ? rawNames[ti] : `Target_${ti}`;
			const pDelta = tDef.POSITION !== void 0 ? readAccessorFloats(gltf, buffers, tDef.POSITION).data : new Float32Array(vCount * 3);
			const nDelta = tDef.NORMAL !== void 0 ? readAccessorFloats(gltf, buffers, tDef.NORMAL).data : null;
			morphTargets.push({
				name: tName,
				positionDeltas: pDelta.length === vCount * 3 ? pDelta : pDelta.subarray(0, vCount * 3),
				normalDeltas: nDelta && nDelta.length >= vCount * 3 ? nDelta.subarray(0, vCount * 3) : null
			});
			morphTargetNames.push(tName);
		}
		if (Array.isArray(meshDef?.weights)) defaultMorphWeights = meshDef.weights.slice(0, targetDefs.length).map((w) => typeof w === "number" ? w : 0);
		else defaultMorphWeights = new Array(targetDefs.length).fill(0);
	}
	const geometry = {
		vertices,
		indices,
		version: 1,
		morphTargets,
		morphTargetNames
	};
	if (!normAcc) computeVertexNormals(geometry);
	let joints = null;
	let weights = null;
	if (attrs.JOINTS_0 !== void 0 && attrs.WEIGHTS_0 !== void 0) {
		const jAcc = readAccessorFloats(gltf, buffers, attrs.JOINTS_0);
		const wAcc = readAccessorFloats(gltf, buffers, attrs.WEIGHTS_0);
		if (jAcc.count >= vCount && wAcc.count >= vCount) {
			joints = new Uint16Array(vCount * 4);
			weights = new Float32Array(vCount * 4);
			const jc = Math.min(4, jAcc.numComponents);
			const wc = Math.min(4, wAcc.numComponents);
			for (let i = 0; i < vCount; i++) {
				const dBase = i * 4;
				const jsBase = i * jAcc.numComponents;
				const wsBase = i * wAcc.numComponents;
				let wSum = 0;
				for (let k = 0; k < 4; k++) {
					joints[dBase + k] = k < jc ? Math.max(0, Math.round(jAcc.data[jsBase + k])) : 0;
					const wVal = k < wc ? Math.max(0, wAcc.data[wsBase + k]) : 0;
					weights[dBase + k] = wVal;
					wSum += wVal;
				}
				if (wSum > 1e-6) {
					const inv = 1 / wSum;
					weights[dBase] *= inv;
					weights[dBase + 1] *= inv;
					weights[dBase + 2] *= inv;
					weights[dBase + 3] *= inv;
				} else weights[dBase] = 1;
			}
		}
	}
	return {
		kind: "mesh",
		geometry,
		material: mat,
		joints,
		weights,
		defaultMorphWeights,
		morphTargetNames
	};
}
function computeUniqueNodeNames(nodes) {
	const names = nodes.map((n, idx) => {
		return typeof n?.name === "string" && n.name.trim().length > 0 ? n.name.trim().replace(/\//g, "_") : `Node_${idx}`;
	});
	const parentOf = new Int32Array(nodes.length).fill(-1);
	for (let i = 0; i < nodes.length; i++) {
		const kids = nodes[i]?.children;
		if (Array.isArray(kids)) for (let k = 0; k < kids.length; k++) parentOf[kids[k]] = i;
	}
	const groups = /* @__PURE__ */ new Map();
	for (let i = 0; i < nodes.length; i++) {
		const p = parentOf[i];
		let arr = groups.get(p);
		if (!arr) {
			arr = [];
			groups.set(p, arr);
		}
		arr.push(i);
	}
	for (const indices of groups.values()) {
		const seen = /* @__PURE__ */ new Map();
		for (const ni of indices) {
			const base = names[ni];
			const count = seen.get(base) ?? 0;
			seen.set(base, count + 1);
			if (count > 0) names[ni] = `${base}_${count}`;
		}
	}
	return names;
}
function buildAnimationClips(gltf, buffers, nodeNames) {
	const animDefs = gltf.animations ?? [];
	if (animDefs.length === 0) return [];
	const nodes = gltf.nodes ?? [];
	const parentOf = new Int32Array(nodes.length).fill(-1);
	for (let i = 0; i < nodes.length; i++) {
		const kids = nodes[i]?.children;
		if (Array.isArray(kids)) for (let k = 0; k < kids.length; k++) parentOf[kids[k]] = i;
	}
	const nodeRelPath = (nodeIdx) => {
		const segs = [];
		let cur = nodeIdx;
		let guard = 0;
		while (cur >= 0 && cur < nodeNames.length && guard++ < 512) {
			segs.push(nodeNames[cur]);
			cur = parentOf[cur];
		}
		segs.reverse();
		return segs.join("/");
	};
	const clips = [];
	for (let ai = 0; ai < animDefs.length; ai++) {
		const anim = animDefs[ai];
		const samplers = anim.samplers ?? [];
		const chDefs = anim.channels ?? [];
		const channels = [];
		let maxTime = 0;
		for (let ci = 0; ci < chDefs.length; ci++) {
			const ch = chDefs[ci];
			const target = ch.target;
			if (!target || typeof target.node !== "number") continue;
			const prop = target.path;
			if (prop !== "translation" && prop !== "rotation" && prop !== "scale" && prop !== "weights") continue;
			const samp = samplers[ch.sampler];
			if (!samp || typeof samp.input !== "number" || typeof samp.output !== "number") continue;
			const times = readAccessorFloats(gltf, buffers, samp.input).data;
			const values = readAccessorFloats(gltf, buffers, samp.output).data;
			if (times.length > 0 && times[times.length - 1] > maxTime) maxTime = times[times.length - 1];
			const rawInterp = String(samp.interpolation ?? "LINEAR").toUpperCase();
			const interpolation = rawInterp === "STEP" ? "STEP" : rawInterp === "CUBICSPLINE" ? "CUBICSPLINE" : "LINEAR";
			let morphTargetCount;
			if (prop === "weights") {
				const tNode = nodes[target.node];
				const mDef = typeof tNode?.mesh === "number" ? gltf.meshes?.[tNode.mesh] : void 0;
				const primTargetsLen = mDef?.primitives?.[0]?.targets?.length;
				const weightsLen = Array.isArray(mDef?.weights) ? mDef.weights.length : void 0;
				const perKeyFactor = interpolation === "CUBICSPLINE" ? 3 : 1;
				const inferred = times.length > 0 ? Math.max(1, Math.round(values.length / (times.length * perKeyFactor))) : 1;
				morphTargetCount = primTargetsLen ?? weightsLen ?? inferred;
			}
			channels.push({
				targetPath: nodeRelPath(target.node),
				path: prop,
				interpolation,
				times,
				values,
				morphTargetCount
			});
		}
		clips.push({
			name: typeof anim.name === "string" && anim.name.length > 0 ? anim.name : `Animation_${ai}`,
			duration: maxTime,
			channels
		});
	}
	return clips;
}
/**
* Parse a `.glb` binary or UTF-8 `.gltf` JSON byte buffer into a reusable `GltfAsset`
* (ready to be instantiated one or many times into `Entity` hierarchies via `instantiateGltf`).
*/
async function loadGltfFromBytes(bytes, options = {}) {
	let gltf;
	let binChunk = null;
	if (isGlbBytes(bytes)) {
		const parsed = parseGlb(bytes);
		gltf = parsed.json;
		binChunk = parsed.binChunk;
	} else gltf = JSON.parse(new TextDecoder().decode(bytes));
	if (!options.ignoreUnsupportedRequiredExtensions && Array.isArray(gltf.extensionsRequired)) {
		const SUPPORTED_REQUIRED = /* @__PURE__ */ new Set([
			"KHR_mesh_quantization",
			"EXT_mesh_gpu_instancing",
			"KHR_materials_unlit",
			"KHR_materials_transmission",
			"KHR_materials_ior",
			"KHR_materials_volume",
			"KHR_materials_clearcoat",
			"KHR_materials_anisotropy",
			"KHR_materials_sheen",
			"KHR_materials_iridescence",
			"KHR_materials_specular",
			"KHR_materials_emissive_strength",
			"KHR_texture_transform",
			"KHR_lights_punctual",
			"EXT_texture_webp"
		]);
		for (const reqExt of gltf.extensionsRequired) if (typeof reqExt === "string" && !SUPPORTED_REQUIRED.has(reqExt)) throw new Error(`loadGltfFromBytes: unsupported required glTF extension "${reqExt}".`);
	}
	const bufDefs = gltf.buffers ?? [];
	const buffers = [];
	for (let i = 0; i < bufDefs.length; i++) {
		const bDef = bufDefs[i];
		if (!bDef.uri) {
			if (i === 0 && binChunk) buffers.push(binChunk);
			else throw new Error(`glTF buffer[${i}] has no URI and no binary GLB chunk.`);
		} else {
			const inline = parseDataUri(bDef.uri);
			if (inline) buffers.push(inline.bytes);
			else if (options.resolveExternalUri) buffers.push(await options.resolveExternalUri(bDef.uri));
			else throw new Error(`glTF buffer[${i}] references external URI "${bDef.uri}" without options.resolveExternalUri.`);
		}
	}
	const decodeTextures = options.decodeTextures ?? true;
	const imgDefs = gltf.images ?? [];
	const decodedImages = [];
	if (decodeTextures) for (let i = 0; i < imgDefs.length; i++) {
		const imgDef = imgDefs[i];
		let imgBytes = null;
		let mimeType = imgDef.mimeType;
		if (typeof imgDef.bufferView === "number") imgBytes = readBufferViewSlice(gltf, buffers, imgDef.bufferView);
		else if (typeof imgDef.uri === "string") {
			const inline = parseDataUri(imgDef.uri);
			if (inline) {
				imgBytes = inline.bytes;
				mimeType = mimeType ?? inline.mimeType;
			} else if (options.resolveExternalUri) imgBytes = await options.resolveExternalUri(imgDef.uri);
		}
		if (imgBytes) decodedImages.push(await decodeImageBytesToRgba8(imgBytes, mimeType));
		else decodedImages.push(null);
	}
	const texDefs = gltf.textures ?? [];
	const samplerDefs = gltf.samplers ?? [];
	const textures = [];
	for (let i = 0; i < texDefs.length; i++) {
		const tDef = texDefs[i];
		const srcIdx = tDef.source ?? tDef.extensions?.KHR_texture_basisu?.source ?? tDef.extensions?.EXT_texture_webp?.source;
		const img = typeof srcIdx === "number" ? decodedImages[srcIdx] ?? null : null;
		if (!img) {
			textures.push(null);
			continue;
		}
		const samp = typeof tDef.sampler === "number" ? samplerDefs[tDef.sampler] : void 0;
		textures.push({
			width: img.width,
			height: img.height,
			data: img.data,
			addressModeU: mapSamplerWrap(samp?.wrapS),
			addressModeV: mapSamplerWrap(samp?.wrapT),
			filter: mapSamplerFilter(samp?.magFilter, samp?.minFilter),
			linear: false
		});
	}
	const materials = (gltf.materials ?? []).map((m) => buildGltfMaterial(m, textures, texDefs));
	const meshDefs = gltf.meshes ?? [];
	const meshes = [];
	for (let mi = 0; mi < meshDefs.length; mi++) {
		const mDef = meshDefs[mi];
		const primDefs = mDef?.primitives ?? [];
		const builtPrims = [];
		for (let pi = 0; pi < primDefs.length; pi++) {
			const built = buildPrimitiveAsset(gltf, buffers, primDefs[pi], materials, mDef);
			if (built) builtPrims.push(built);
		}
		meshes.push(builtPrims);
	}
	const skinDefs = gltf.skins ?? [];
	const skins = [];
	for (let si = 0; si < skinDefs.length; si++) {
		const sDef = skinDefs[si] ?? {};
		const jointNodeIndices = Array.isArray(sDef.joints) ? sDef.joints.filter((idx) => typeof idx === "number") : [];
		let ibm;
		if (typeof sDef.inverseBindMatrices === "number") ibm = readAccessorFloats(gltf, buffers, sDef.inverseBindMatrices).data;
		else {
			ibm = new Float32Array(jointNodeIndices.length * 16);
			const id16 = mat4Identity();
			for (let j = 0; j < jointNodeIndices.length; j++) ibm.set(id16, j * 16);
		}
		skins.push({
			name: typeof sDef.name === "string" ? sDef.name : `Skin_${si}`,
			jointNodeIndices,
			inverseBindMatrices: ibm,
			skeletonNodeIndex: typeof sDef.skeleton === "number" ? sDef.skeleton : null
		});
	}
	const rawNodeDefs = gltf.nodes ?? [];
	const nodeInstancing = new Array(rawNodeDefs.length).fill(null);
	for (let ni = 0; ni < rawNodeDefs.length; ni++) {
		const attrs = (rawNodeDefs[ni]?.extensions?.EXT_mesh_gpu_instancing)?.attributes;
		if (!attrs || typeof attrs !== "object") continue;
		const tAcc = typeof attrs.TRANSLATION === "number" ? readAccessorFloats(gltf, buffers, attrs.TRANSLATION) : null;
		const rAcc = typeof attrs.ROTATION === "number" ? readAccessorFloats(gltf, buffers, attrs.ROTATION) : null;
		const sAcc = typeof attrs.SCALE === "number" ? readAccessorFloats(gltf, buffers, attrs.SCALE) : null;
		const colAccIdx = typeof attrs._COLOR_0 === "number" ? attrs._COLOR_0 : typeof attrs.COLOR_0 === "number" ? attrs.COLOR_0 : null;
		const cAcc = colAccIdx !== null ? readAccessorFloats(gltf, buffers, colAccIdx) : null;
		const idAcc = typeof attrs._ID === "number" ? readAccessorIndices(gltf, buffers, attrs._ID) : null;
		const counts = [];
		if (tAcc) counts.push(tAcc.count);
		if (rAcc) counts.push(rAcc.count);
		if (sAcc) counts.push(sAcc.count);
		if (cAcc) counts.push(cAcc.count);
		if (idAcc) counts.push(idAcc.length);
		if (counts.length === 0) continue;
		const count = Math.min(...counts);
		if (count <= 0) continue;
		let rotations = null;
		if (rAcc) {
			rotations = new Float32Array(count * 4);
			const rc = Math.min(4, rAcc.numComponents);
			for (let i = 0; i < count; i++) {
				const sb = i * rAcc.numComponents;
				const db = i * 4;
				const qx = rc > 0 ? rAcc.data[sb] : 0;
				const qy = rc > 1 ? rAcc.data[sb + 1] : 0;
				const qz = rc > 2 ? rAcc.data[sb + 2] : 0;
				const qw = rc > 3 ? rAcc.data[sb + 3] : 1;
				const ql = Math.hypot(qx, qy, qz, qw);
				if (ql > 1e-8) {
					rotations[db] = qx / ql;
					rotations[db + 1] = qy / ql;
					rotations[db + 2] = qz / ql;
					rotations[db + 3] = qw / ql;
				} else rotations[db + 3] = 1;
			}
		}
		let translations = null;
		if (tAcc) {
			if (tAcc.numComponents === 3 && tAcc.count === count) translations = tAcc.data;
			else {
				translations = new Float32Array(count * 3);
				const tc = Math.min(3, tAcc.numComponents);
				for (let i = 0; i < count; i++) for (let k = 0; k < tc; k++) translations[i * 3 + k] = tAcc.data[i * tAcc.numComponents + k];
			}
		}
		let scales = null;
		if (sAcc) {
			if (sAcc.numComponents === 3 && sAcc.count === count) scales = sAcc.data;
			else {
				scales = new Float32Array(count * 3);
				scales.fill(1);
				const sc = Math.min(3, sAcc.numComponents);
				for (let i = 0; i < count; i++) for (let k = 0; k < sc; k++) scales[i * 3 + k] = sAcc.data[i * sAcc.numComponents + k];
			}
		}
		let colors = null;
		if (cAcc) {
			colors = new Float32Array(count * 4);
			const cc = cAcc.numComponents;
			for (let i = 0; i < count; i++) {
				const sb = i * cc;
				const db = i * 4;
				colors[db] = cc > 0 ? cAcc.data[sb] : 1;
				colors[db + 1] = cc > 1 ? cAcc.data[sb + 1] : 1;
				colors[db + 2] = cc > 2 ? cAcc.data[sb + 2] : 1;
				colors[db + 3] = cc >= 4 ? cAcc.data[sb + 3] : 1;
			}
		}
		nodeInstancing[ni] = {
			count,
			translations,
			rotations,
			scales,
			colors,
			ids: idAcc ? idAcc.length === count ? idAcc : idAcc.subarray(0, count) : null
		};
	}
	const nodeNames = computeUniqueNodeNames(rawNodeDefs);
	const animations = buildAnimationClips(gltf, buffers, nodeNames);
	return {
		json: gltf,
		textures,
		materials,
		meshes,
		animations,
		skins,
		nodeInstancing
	};
}
/** Load a `.glb` or `.gltf` file from the local filesystem (Bun & Node.js). */
async function loadGltfFile(filePath, options = {}) {
	const [fsPromises, pathMod] = await Promise.all([dynamicImportGltf("node:fs/promises"), dynamicImportGltf("node:path")]);
	const rawBuf = await fsPromises.readFile(filePath);
	const bytes = new Uint8Array(rawBuf.buffer, rawBuf.byteOffset, rawBuf.byteLength);
	const baseDir = pathMod.dirname(filePath);
	return loadGltfFromBytes(bytes, {
		...options,
		resolveExternalUri: options.resolveExternalUri ?? (async (uri) => {
			const resolved = pathMod.resolve(baseDir, decodeURIComponent(uri));
			const b = await fsPromises.readFile(resolved);
			return new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
		})
	});
}
/** Fetch and parse a `.glb` or `.gltf` asset over HTTP(S) (Browsers, Workers, Bun, and Node.js). */
async function loadGltfUrl(url, options = {}) {
	const res = await fetch(url);
	if (!res.ok) throw new Error(`loadGltfUrl: HTTP ${res.status} fetching "${url}".`);
	return loadGltfFromBytes(new Uint8Array(await res.arrayBuffer()), {
		...options,
		resolveExternalUri: options.resolveExternalUri ?? (async (uri) => {
			const subUrl = new URL(uri, url).toString();
			const subRes = await fetch(subUrl);
			if (!subRes.ok) throw new Error(`loadGltfUrl: HTTP ${subRes.status} fetching "${subUrl}".`);
			return new Uint8Array(await subRes.arrayBuffer());
		})
	});
}
/**
* Instantiate a parsed `GltfAsset` into a live `Entity` hierarchy with `Transform`,
* `MeshRenderer`, `LineRenderer`, `Camera`, `DirectLight` / `PointLight` (`KHR_lights_punctual`),
* and `Animator` components!
*/
function instantiateGltf(asset, options = {}) {
	const gltf = asset.json;
	const nodeDefs = gltf.nodes ?? [];
	const nodeNames = computeUniqueNodeNames(nodeDefs);
	const entitiesByNode = new Array(nodeDefs.length);
	const cameras = [];
	const punctualLights = gltf.extensions?.KHR_lights_punctual?.lights ?? [];
	const camDefs = gltf.cameras ?? [];
	const posTmp = [
		0,
		0,
		0
	];
	const quatTmp = [
		0,
		0,
		0,
		1
	];
	const scaleTmp = [
		1,
		1,
		1
	];
	const instancedRenderers = [];
	for (let ni = 0; ni < nodeDefs.length; ni++) {
		const nDef = nodeDefs[ni] ?? {};
		const ent = new Entity(nodeNames[ni]);
		entitiesByNode[ni] = ent;
		if (Array.isArray(nDef.matrix) && nDef.matrix.length === 16) {
			decomposeMat4TRS(nDef.matrix, posTmp, quatTmp, scaleTmp);
			ent.transform.setPosition(posTmp[0], posTmp[1], posTmp[2]);
			ent.transform.setRotationQuaternion(quatTmp[0], quatTmp[1], quatTmp[2], quatTmp[3]);
			ent.transform.setScale(scaleTmp[0], scaleTmp[1], scaleTmp[2]);
		} else {
			if (Array.isArray(nDef.translation)) ent.transform.setPosition(nDef.translation[0] ?? 0, nDef.translation[1] ?? 0, nDef.translation[2] ?? 0);
			if (Array.isArray(nDef.rotation)) ent.transform.setRotationQuaternion(nDef.rotation[0] ?? 0, nDef.rotation[1] ?? 0, nDef.rotation[2] ?? 0, nDef.rotation[3] ?? 1);
			if (Array.isArray(nDef.scale)) ent.transform.setScale(nDef.scale[0] ?? 1, nDef.scale[1] ?? 1, nDef.scale[2] ?? 1);
		}
		if (typeof nDef.mesh === "number" && typeof nDef.skin !== "number" && asset.meshes[nDef.mesh]) {
			const prims = asset.meshes[nDef.mesh];
			const nodeMorphWeights = Array.isArray(nDef.weights) ? nDef.weights.map((w) => typeof w === "number" ? w : 0) : null;
			const inst = asset.nodeInstancing?.[ni] ?? null;
			if (inst && inst.count > 0) for (let pi = 0; pi < prims.length; pi++) {
				const p = prims[pi];
				if (p.kind === "mesh") {
					let geom = p.geometry;
					const morphW = nodeMorphWeights ?? p.defaultMorphWeights;
					if (geom.morphTargets && geom.morphTargets.length > 0 && morphW && morphW.some((w) => Math.abs(w) > 1e-5)) geom = applyMorphTargets3D(geom, new Float32Array(morphW));
					const imr = ent.addComponent(InstancedMeshRenderer);
					imr.configure(geom, p.material, inst.count, inst.count);
					const mats = imr.instanceMatrices;
					const tr = inst.translations;
					const rot = inst.rotations;
					const sc = inst.scales;
					for (let i = 0; i < inst.count; i++) {
						if (tr) {
							posTmp[0] = tr[i * 3];
							posTmp[1] = tr[i * 3 + 1];
							posTmp[2] = tr[i * 3 + 2];
						} else {
							posTmp[0] = 0;
							posTmp[1] = 0;
							posTmp[2] = 0;
						}
						if (rot) {
							quatTmp[0] = rot[i * 4];
							quatTmp[1] = rot[i * 4 + 1];
							quatTmp[2] = rot[i * 4 + 2];
							quatTmp[3] = rot[i * 4 + 3];
						} else {
							quatTmp[0] = 0;
							quatTmp[1] = 0;
							quatTmp[2] = 0;
							quatTmp[3] = 1;
						}
						if (sc) {
							scaleTmp[0] = sc[i * 3];
							scaleTmp[1] = sc[i * 3 + 1];
							scaleTmp[2] = sc[i * 3 + 2];
						} else {
							scaleTmp[0] = 1;
							scaleTmp[1] = 1;
							scaleTmp[2] = 1;
						}
						mat4ComposeQuaternionTRS(mats.subarray(i * 16, i * 16 + 16), posTmp, quatTmp, scaleTmp);
					}
					if (inst.colors) imr.instanceColors.set(inst.colors.subarray(0, inst.count * 4));
					imr.count = inst.count;
					instancedRenderers.push(imr);
				} else {
					const lr = ent.addComponent(LineRenderer);
					lr.geometry = p.geometry;
					lr.opacity = p.opacity;
				}
			}
			else for (let pi = 0; pi < prims.length; pi++) {
				const p = prims[pi];
				if (p.kind === "mesh") {
					const mr = ent.addComponent(MeshRenderer);
					mr.geometry = p.geometry;
					mr.material = p.material;
					if (p.morphTargetNames) mr.morphTargetNames = p.morphTargetNames.slice();
					if (nodeMorphWeights) mr.morphWeights = nodeMorphWeights.slice();
					else if (p.defaultMorphWeights) mr.morphWeights = p.defaultMorphWeights.slice();
				} else {
					const lr = ent.addComponent(LineRenderer);
					lr.geometry = p.geometry;
					lr.opacity = p.opacity;
				}
			}
		}
		if (typeof nDef.camera === "number" && camDefs[nDef.camera]) {
			const cDef = camDefs[nDef.camera];
			const camComp = ent.addComponent(Camera);
			if (cDef.type === "perspective" && cDef.perspective) {
				camComp.fovDeg = (cDef.perspective.yfov ?? 35 * Math.PI / 180) * 180 / Math.PI;
				camComp.near = cDef.perspective.znear ?? .1;
				camComp.far = cDef.perspective.zfar ?? 120;
			}
			cameras.push(camComp);
		}
		const lightIdx = nDef.extensions?.KHR_lights_punctual?.light;
		if (typeof lightIdx === "number" && punctualLights[lightIdx]) {
			const lDef = punctualLights[lightIdx];
			const lColArr = lDef.color ?? [
				1,
				1,
				1
			];
			const lCol = [
				lColArr[0] ?? 1,
				lColArr[1] ?? 1,
				lColArr[2] ?? 1
			];
			const rawIntensity = lDef.intensity ?? 1;
			if (lDef.type === "directional") {
				const dl = ent.addComponent(DirectLight);
				dl.color = lCol;
				dl.intensity = rawIntensity > 25 ? Math.min(8, Math.log10(rawIntensity) * 1.4) : rawIntensity;
			} else if (lDef.type === "spot") {
				const sl = ent.addComponent(SpotLight);
				sl.color = lCol;
				sl.intensity = rawIntensity > 80 ? Math.min(24, Math.sqrt(rawIntensity) * .6) : rawIntensity;
				if (typeof lDef.range === "number" && lDef.range > 0) sl.range = lDef.range;
				const spotDef = lDef.spot ?? {};
				sl.innerConeAngle = typeof spotDef.innerConeAngle === "number" ? spotDef.innerConeAngle : 0;
				sl.outerConeAngle = typeof spotDef.outerConeAngle === "number" ? spotDef.outerConeAngle : Math.PI * .25;
			} else {
				const pl = ent.addComponent(PointLight);
				pl.color = lCol;
				pl.intensity = rawIntensity > 80 ? Math.min(20, Math.sqrt(rawIntensity) * .5) : rawIntensity;
				if (typeof lDef.range === "number" && lDef.range > 0) pl.range = lDef.range;
			}
		}
	}
	for (let ni = 0; ni < nodeDefs.length; ni++) {
		const kids = nodeDefs[ni]?.children;
		if (Array.isArray(kids)) for (let k = 0; k < kids.length; k++) {
			const childEnt = entitiesByNode[kids[k]];
			if (childEnt) entitiesByNode[ni].addChild(childEnt);
		}
	}
	const skins = (asset.skins ?? []).map((s) => ({
		name: s.name,
		joints: s.jointNodeIndices.map((jIdx) => entitiesByNode[jIdx]).filter((e) => Boolean(e)),
		inverseBindMatrices: s.inverseBindMatrices,
		skeletonRoot: s.skeletonNodeIndex != null && entitiesByNode[s.skeletonNodeIndex] ? entitiesByNode[s.skeletonNodeIndex] : null
	}));
	const skinnedRenderers = [];
	for (let ni = 0; ni < nodeDefs.length; ni++) {
		const nDef = nodeDefs[ni] ?? {};
		if (typeof nDef.mesh !== "number" || typeof nDef.skin !== "number") continue;
		const ent = entitiesByNode[ni];
		const skin = skins[nDef.skin];
		const prims = asset.meshes[nDef.mesh];
		if (!ent || !primCheck(prims)) continue;
		const nodeMorphWeights = Array.isArray(nDef.weights) ? nDef.weights.map((w) => typeof w === "number" ? w : 0) : null;
		for (let pi = 0; pi < prims.length; pi++) {
			const p = prims[pi];
			if (p.kind === "mesh") {
				if (skin && p.joints && p.weights) {
					const smr = ent.addComponent(SkinnedMeshRenderer);
					smr.bindGeometry = p.geometry;
					smr.jointIndices = p.joints;
					smr.jointWeights = p.weights;
					smr.skin = skin;
					smr.material = p.material;
					if (p.morphTargetNames) smr.morphTargetNames = p.morphTargetNames.slice();
					if (nodeMorphWeights) smr.morphWeights = nodeMorphWeights.slice();
					else if (p.defaultMorphWeights) smr.morphWeights = p.defaultMorphWeights.slice();
					skinnedRenderers.push(smr);
				} else {
					const mr = ent.addComponent(MeshRenderer);
					mr.geometry = p.geometry;
					mr.material = p.material;
					if (p.morphTargetNames) mr.morphTargetNames = p.morphTargetNames.slice();
					if (nodeMorphWeights) mr.morphWeights = nodeMorphWeights.slice();
					else if (p.defaultMorphWeights) mr.morphWeights = p.defaultMorphWeights.slice();
				}
			} else {
				const lr = ent.addComponent(LineRenderer);
				lr.geometry = p.geometry;
				lr.opacity = p.opacity;
			}
		}
	}
	function primCheck(p) {
		return Array.isArray(p) && p.length > 0;
	}
	const root = new Entity(options.rootName ?? "GltfScene");
	const sDef = (gltf.scenes ?? [])[options.sceneIndex ?? gltf.scene ?? 0];
	if (sDef && Array.isArray(sDef.nodes)) for (let i = 0; i < sDef.nodes.length; i++) {
		const e = entitiesByNode[sDef.nodes[i]];
		if (e) root.addChild(e);
	}
	else for (let i = 0; i < entitiesByNode.length; i++) if (!entitiesByNode[i].parent) root.addChild(entitiesByNode[i]);
	let animator = null;
	if (asset.animations.length > 0) {
		animator = root.addComponent(Animator);
		animator.clips = asset.animations.slice();
		if (options.autoPlayAnimation !== false) animator.play(asset.animations[0].name, true);
	}
	if (options.scene) options.scene.addRootEntity(root);
	return {
		root,
		entitiesByNode,
		animator,
		cameras,
		skins,
		skinnedRenderers,
		instancedRenderers,
		asset
	};
}
/** One-step convenience helper: load `.glb`/`.gltf` bytes and instantiate directly into `scene`. */
async function loadGltfIntoScene(scene, source, options = {}) {
	let asset;
	if (typeof source === "string") {
		if (/^https?:\/\//i.test(source) || source.startsWith("blob:") || source.startsWith("data:")) asset = await loadGltfUrl(source, options);
		else asset = await loadGltfFile(source, options);
	} else asset = await loadGltfFromBytes(source, options);
	return instantiateGltf(asset, {
		...options,
		scene
	});
}
/**
* Encode one or more `Geometry3D` meshes (including `morphTargets` BlendShapes and optional `KHR_mesh_quantization`
* 16-bit vertex compression) into a self-contained binary `.glb` buffer.
*/
function encodeMeshToGlb(items, options = {}) {
	const quantize = Boolean(options.quantize16Bit);
	const chunks = [];
	let byteLength = 0;
	const pushAligned = (bytes) => {
		const padBefore = 4 - (byteLength & 3) & 3;
		if (padBefore > 0) {
			chunks.push(new Uint8Array(padBefore));
			byteLength += padBefore;
		}
		const off = byteLength;
		chunks.push(bytes);
		byteLength += bytes.byteLength;
		return {
			byteOffset: off,
			byteLength: bytes.byteLength
		};
	};
	const bufferViews = [];
	const accessors = [];
	const materials = [];
	const meshes = [];
	const nodes = [];
	const rootNodeIndices = [];
	const extensionsUsedSet = /* @__PURE__ */ new Set();
	if (quantize) extensionsUsedSet.add("KHR_mesh_quantization");
	for (let mi = 0; mi < items.length; mi++) {
		const item = items[mi];
		const geom = item.geometry;
		const verts = geom.vertices;
		const vCount = verts.length / 8 | 0;
		const inds = geom.indices;
		const matIdx = materials.length;
		const pm = item.material;
		const matExts = {};
		let baseColFac = item.baseColorFactor ? Array.from(item.baseColorFactor) : [
			1,
			1,
			1,
			1
		];
		let metFac = item.metallicFactor ?? 0;
		let rghFac = item.roughnessFactor ?? .5;
		if (pm) {
			const cLin = colorToLinearRgb(pm.color);
			baseColFac = [
				cLin[0],
				cLin[1],
				cLin[2],
				pm.opacity
			];
			metFac = pm.metalness;
			rghFac = pm.roughness;
			if (pm.clearcoat > 1e-4) {
				matExts.KHR_materials_clearcoat = {
					clearcoatFactor: pm.clearcoat,
					clearcoatRoughnessFactor: pm.clearcoatRoughness
				};
				extensionsUsedSet.add("KHR_materials_clearcoat");
			}
			if (Math.abs(pm.anisotropy) > 1e-4) {
				matExts.KHR_materials_anisotropy = {
					anisotropyStrength: pm.anisotropy,
					anisotropyRotation: pm.anisotropyRotation
				};
				extensionsUsedSet.add("KHR_materials_anisotropy");
			}
			if (pm.sheen > 1e-4) {
				const sLin = colorToLinearRgb(pm.sheenColor);
				matExts.KHR_materials_sheen = {
					sheenColorFactor: [
						sLin[0] * pm.sheen,
						sLin[1] * pm.sheen,
						sLin[2] * pm.sheen
					],
					sheenRoughnessFactor: pm.sheenRoughness
				};
				extensionsUsedSet.add("KHR_materials_sheen");
			}
			if (pm.iridescence > 1e-4) {
				matExts.KHR_materials_iridescence = {
					iridescenceFactor: pm.iridescence,
					iridescenceIor: pm.iridescenceIor,
					iridescenceThicknessMinimum: pm.iridescenceThicknessRange[0],
					iridescenceThicknessMaximum: pm.iridescenceThicknessRange[1]
				};
				extensionsUsedSet.add("KHR_materials_iridescence");
			}
			const spLin = colorToLinearRgb(pm.specularColor);
			if (Math.abs(pm.specularIntensity - 1) > .001 || Math.abs(spLin[0] - 1) > .001 || Math.abs(spLin[1] - 1) > .001 || Math.abs(spLin[2] - 1) > .001) {
				matExts.KHR_materials_specular = {
					specularFactor: pm.specularIntensity,
					specularColorFactor: [
						spLin[0],
						spLin[1],
						spLin[2]
					]
				};
				extensionsUsedSet.add("KHR_materials_specular");
			}
			if (pm.transmission > 1e-4) {
				matExts.KHR_materials_transmission = { transmissionFactor: pm.transmission };
				matExts.KHR_materials_ior = { ior: pm.ior };
				const aLin = colorToLinearRgb(pm.attenuationColor);
				matExts.KHR_materials_volume = {
					thicknessFactor: pm.thickness,
					attenuationDistance: pm.attenuationDistance,
					attenuationColor: [
						aLin[0],
						aLin[1],
						aLin[2]
					]
				};
				extensionsUsedSet.add("KHR_materials_transmission");
				extensionsUsedSet.add("KHR_materials_ior");
				extensionsUsedSet.add("KHR_materials_volume");
			}
			if (pm.unlit) {
				matExts.KHR_materials_unlit = {};
				extensionsUsedSet.add("KHR_materials_unlit");
			}
		}
		materials.push({
			name: `${item.name ?? `Mesh_${mi}`}_Mat`,
			pbrMetallicRoughness: {
				baseColorFactor: baseColFac,
				metallicFactor: metFac,
				roughnessFactor: rghFac
			},
			...pm && pm.alphaMode !== "OPAQUE" ? {
				alphaMode: pm.alphaMode,
				...pm.alphaMode === "MASK" ? { alphaCutoff: pm.alphaCutoff } : {}
			} : {},
			...pm && pm.cullMode === "none" ? { doubleSided: true } : {},
			...Object.keys(matExts).length > 0 ? { extensions: matExts } : {}
		});
		let minX = 1e400, minY = 1e400, minZ = 1e400;
		let maxX = -1e400, maxY = -1e400, maxZ = -1e400;
		let minU = 1e400, minV = 1e400, maxU = -1e400, maxV = -1e400;
		for (let i = 0; i < vCount; i++) {
			const o = i * 8;
			const px = verts[o], py = verts[o + 1], pz = verts[o + 2];
			const u = verts[o + 6], v = verts[o + 7];
			if (px < minX) minX = px;
			if (px > maxX) maxX = px;
			if (py < minY) minY = py;
			if (py > maxY) maxY = py;
			if (pz < minZ) minZ = pz;
			if (pz > maxZ) maxZ = pz;
			if (u < minU) minU = u;
			if (u > maxU) maxU = u;
			if (v < minV) minV = v;
			if (v > maxV) maxV = v;
		}
		if (vCount === 0) {
			minX = minY = minZ = minU = minV = 0;
			maxX = maxY = maxZ = maxU = maxV = 0;
		}
		const canQuantizeUv = minU >= -1e-4 && maxU <= 1.0001 && minV >= -1e-4 && maxV <= 1.0001;
		const cx = .5 * (minX + maxX);
		const cy = .5 * (minY + maxY);
		const cz = .5 * (minZ + maxZ);
		const hMax = Math.max(1e-5, .5 * (maxX - minX), .5 * (maxY - minY), .5 * (maxZ - minZ));
		let posAccIdx;
		let normAccIdx;
		let uvAccIdx;
		if (quantize) {
			const posBytes = new Uint8Array(vCount * 8);
			const posDv = new DataView(posBytes.buffer);
			let qMinX = 1, qMinY = 1, qMinZ = 1;
			let qMaxX = -1, qMaxY = -1, qMaxZ = -1;
			for (let i = 0; i < vCount; i++) {
				const o = i * 8;
				const qx = Math.max(-32767, Math.min(32767, Math.round((verts[o] - cx) / hMax * 32767)));
				const qy = Math.max(-32767, Math.min(32767, Math.round((verts[o + 1] - cy) / hMax * 32767)));
				const qz = Math.max(-32767, Math.min(32767, Math.round((verts[o + 2] - cz) / hMax * 32767)));
				posDv.setInt16(i * 8 + 0, qx, true);
				posDv.setInt16(i * 8 + 2, qy, true);
				posDv.setInt16(i * 8 + 4, qz, true);
				const fx = qx / 32767, fy = qy / 32767, fz = qz / 32767;
				if (fx < qMinX) qMinX = fx;
				if (fx > qMaxX) qMaxX = fx;
				if (fy < qMinY) qMinY = fy;
				if (fy > qMaxY) qMaxY = fy;
				if (fz < qMinZ) qMinZ = fz;
				if (fz > qMaxZ) qMaxZ = fz;
			}
			const posSlice = pushAligned(posBytes);
			const posBv = bufferViews.length;
			bufferViews.push({
				buffer: 0,
				byteOffset: posSlice.byteOffset,
				byteLength: posSlice.byteLength,
				byteStride: 8,
				target: 34962
			});
			posAccIdx = accessors.length;
			accessors.push({
				bufferView: posBv,
				componentType: 5122,
				normalized: true,
				count: vCount,
				type: "VEC3",
				min: vCount > 0 ? [
					qMinX,
					qMinY,
					qMinZ
				] : [
					0,
					0,
					0
				],
				max: vCount > 0 ? [
					qMaxX,
					qMaxY,
					qMaxZ
				] : [
					0,
					0,
					0
				]
			});
			const normBytes = new Uint8Array(vCount * 4);
			const normDv = new DataView(normBytes.buffer);
			for (let i = 0; i < vCount; i++) {
				const o = i * 8;
				normDv.setInt8(i * 4 + 0, Math.max(-127, Math.min(127, Math.round(verts[o + 3] * 127))));
				normDv.setInt8(i * 4 + 1, Math.max(-127, Math.min(127, Math.round(verts[o + 4] * 127))));
				normDv.setInt8(i * 4 + 2, Math.max(-127, Math.min(127, Math.round(verts[o + 5] * 127))));
			}
			const normSlice = pushAligned(normBytes);
			const normBv = bufferViews.length;
			bufferViews.push({
				buffer: 0,
				byteOffset: normSlice.byteOffset,
				byteLength: normSlice.byteLength,
				byteStride: 4,
				target: 34962
			});
			normAccIdx = accessors.length;
			accessors.push({
				bufferView: normBv,
				componentType: 5120,
				normalized: true,
				count: vCount,
				type: "VEC3"
			});
			if (canQuantizeUv) {
				const uvBytes = new Uint8Array(vCount * 4);
				const uvDv = new DataView(uvBytes.buffer);
				for (let i = 0; i < vCount; i++) {
					const o = i * 8;
					uvDv.setUint16(i * 4 + 0, Math.max(0, Math.min(65535, Math.round(verts[o + 6] * 65535))), true);
					uvDv.setUint16(i * 4 + 2, Math.max(0, Math.min(65535, Math.round(verts[o + 7] * 65535))), true);
				}
				const uvSlice = pushAligned(uvBytes);
				const uvBv = bufferViews.length;
				bufferViews.push({
					buffer: 0,
					byteOffset: uvSlice.byteOffset,
					byteLength: uvSlice.byteLength,
					target: 34962
				});
				uvAccIdx = accessors.length;
				accessors.push({
					bufferView: uvBv,
					componentType: 5123,
					normalized: true,
					count: vCount,
					type: "VEC2"
				});
			} else {
				const uvF32 = new Float32Array(vCount * 2);
				for (let i = 0; i < vCount; i++) {
					uvF32[i * 2] = verts[i * 8 + 6];
					uvF32[i * 2 + 1] = verts[i * 8 + 7];
				}
				const uvSlice = pushAligned(new Uint8Array(uvF32.buffer));
				const uvBv = bufferViews.length;
				bufferViews.push({
					buffer: 0,
					byteOffset: uvSlice.byteOffset,
					byteLength: uvSlice.byteLength,
					target: 34962
				});
				uvAccIdx = accessors.length;
				accessors.push({
					bufferView: uvBv,
					componentType: 5126,
					count: vCount,
					type: "VEC2"
				});
			}
		} else {
			const posF32 = new Float32Array(vCount * 3);
			const normF32 = new Float32Array(vCount * 3);
			const uvF32 = new Float32Array(vCount * 2);
			for (let i = 0; i < vCount; i++) {
				const o = i * 8;
				posF32[i * 3] = verts[o];
				posF32[i * 3 + 1] = verts[o + 1];
				posF32[i * 3 + 2] = verts[o + 2];
				normF32[i * 3] = verts[o + 3];
				normF32[i * 3 + 1] = verts[o + 4];
				normF32[i * 3 + 2] = verts[o + 5];
				uvF32[i * 2] = verts[o + 6];
				uvF32[i * 2 + 1] = verts[o + 7];
			}
			const posSlice = pushAligned(new Uint8Array(posF32.buffer));
			const posBv = bufferViews.length;
			bufferViews.push({
				buffer: 0,
				byteOffset: posSlice.byteOffset,
				byteLength: posSlice.byteLength,
				target: 34962
			});
			posAccIdx = accessors.length;
			accessors.push({
				bufferView: posBv,
				componentType: 5126,
				count: vCount,
				type: "VEC3",
				min: [
					minX,
					minY,
					minZ
				],
				max: [
					maxX,
					maxY,
					maxZ
				]
			});
			const normSlice = pushAligned(new Uint8Array(normF32.buffer));
			const normBv = bufferViews.length;
			bufferViews.push({
				buffer: 0,
				byteOffset: normSlice.byteOffset,
				byteLength: normSlice.byteLength,
				target: 34962
			});
			normAccIdx = accessors.length;
			accessors.push({
				bufferView: normBv,
				componentType: 5126,
				count: vCount,
				type: "VEC3"
			});
			const uvSlice = pushAligned(new Uint8Array(uvF32.buffer));
			const uvBv = bufferViews.length;
			bufferViews.push({
				buffer: 0,
				byteOffset: uvSlice.byteOffset,
				byteLength: uvSlice.byteLength,
				target: 34962
			});
			uvAccIdx = accessors.length;
			accessors.push({
				bufferView: uvBv,
				componentType: 5126,
				count: vCount,
				type: "VEC2"
			});
		}
		let idxAccIdx;
		if (vCount <= 65535) {
			const idx16 = new Uint16Array(inds.length);
			for (let i = 0; i < inds.length; i++) idx16[i] = inds[i];
			const idxSlice = pushAligned(new Uint8Array(idx16.buffer));
			const idxBv = bufferViews.length;
			bufferViews.push({
				buffer: 0,
				byteOffset: idxSlice.byteOffset,
				byteLength: idxSlice.byteLength,
				target: 34963
			});
			idxAccIdx = accessors.length;
			accessors.push({
				bufferView: idxBv,
				componentType: 5123,
				count: inds.length,
				type: "SCALAR"
			});
		} else {
			const idx32 = new Uint32Array(inds);
			const idxSlice = pushAligned(new Uint8Array(idx32.buffer));
			const idxBv = bufferViews.length;
			bufferViews.push({
				buffer: 0,
				byteOffset: idxSlice.byteOffset,
				byteLength: idxSlice.byteLength,
				target: 34963
			});
			idxAccIdx = accessors.length;
			accessors.push({
				bufferView: idxBv,
				componentType: 5125,
				count: inds.length,
				type: "SCALAR"
			});
		}
		const targetsJson = [];
		const targetNames = [];
		if (geom.morphTargets && geom.morphTargets.length > 0) {
			const invScale = quantize ? 1 / hMax : 1;
			for (let ti = 0; ti < geom.morphTargets.length; ti++) {
				const mt = geom.morphTargets[ti];
				targetNames.push(mt.name ?? geom.morphTargetNames?.[ti] ?? `Target_${ti}`);
				const pDeltas = new Float32Array(vCount * 3);
				let dMinX = 1e400, dMinY = 1e400, dMinZ = 1e400;
				let dMaxX = -1e400, dMaxY = -1e400, dMaxZ = -1e400;
				for (let i = 0; i < vCount * 3; i += 3) {
					const dx = (mt.positionDeltas[i] ?? 0) * invScale;
					const dy = (mt.positionDeltas[i + 1] ?? 0) * invScale;
					const dz = (mt.positionDeltas[i + 2] ?? 0) * invScale;
					pDeltas[i] = dx;
					pDeltas[i + 1] = dy;
					pDeltas[i + 2] = dz;
					if (dx < dMinX) dMinX = dx;
					if (dx > dMaxX) dMaxX = dx;
					if (dy < dMinY) dMinY = dy;
					if (dy > dMaxY) dMaxY = dy;
					if (dz < dMinZ) dMinZ = dz;
					if (dz > dMaxZ) dMaxZ = dz;
				}
				const pdSlice = pushAligned(new Uint8Array(pDeltas.buffer));
				const pdBv = bufferViews.length;
				bufferViews.push({
					buffer: 0,
					byteOffset: pdSlice.byteOffset,
					byteLength: pdSlice.byteLength,
					target: 34962
				});
				const pdAcc = accessors.length;
				accessors.push({
					bufferView: pdBv,
					componentType: 5126,
					count: vCount,
					type: "VEC3",
					min: vCount > 0 ? [
						dMinX,
						dMinY,
						dMinZ
					] : [
						0,
						0,
						0
					],
					max: vCount > 0 ? [
						dMaxX,
						dMaxY,
						dMaxZ
					] : [
						0,
						0,
						0
					]
				});
				const tEntry = { POSITION: pdAcc };
				if (mt.normalDeltas && mt.normalDeltas.length >= vCount * 3) {
					const nDeltas = new Float32Array(mt.normalDeltas.subarray(0, vCount * 3));
					const ndSlice = pushAligned(new Uint8Array(nDeltas.buffer));
					const ndBv = bufferViews.length;
					bufferViews.push({
						buffer: 0,
						byteOffset: ndSlice.byteOffset,
						byteLength: ndSlice.byteLength,
						target: 34962
					});
					const ndAcc = accessors.length;
					accessors.push({
						bufferView: ndBv,
						componentType: 5126,
						count: vCount,
						type: "VEC3"
					});
					tEntry.NORMAL = ndAcc;
				}
				targetsJson.push(tEntry);
			}
		}
		const meshIdx = meshes.length;
		const meshObj = {
			name: item.name ?? `Mesh_${mi}`,
			primitives: [{
				attributes: {
					POSITION: posAccIdx,
					NORMAL: normAccIdx,
					TEXCOORD_0: uvAccIdx
				},
				indices: idxAccIdx,
				material: matIdx,
				...targetsJson.length > 0 ? { targets: targetsJson } : {}
			}]
		};
		if (targetsJson.length > 0) {
			meshObj.extras = { targetNames };
			meshObj.weights = item.morphWeights ? item.morphWeights.slice(0, targetsJson.length) : new Array(targetsJson.length).fill(0);
		}
		meshes.push(meshObj);
		const instSpec = item.instances;
		let instCount = 0;
		if (instSpec) {
			if (typeof instSpec.count === "number") instCount = Math.max(0, instSpec.count | 0);
			else if (instSpec.matrices) instCount = Math.floor(instSpec.matrices.length / 16);
			else if (instSpec.translations) instCount = Math.floor(instSpec.translations.length / 3);
			else if (instSpec.rotations) instCount = Math.floor(instSpec.rotations.length / 4);
			else if (instSpec.scales) instCount = Math.floor(instSpec.scales.length / 3);
			else if (instSpec.colors) instCount = Math.floor(instSpec.colors.length / 4);
		}
		if (instSpec && instCount > 0) {
			const trF32 = new Float32Array(instCount * 3);
			const rotF32 = new Float32Array(instCount * 4);
			const scF32 = new Float32Array(instCount * 3);
			const decP = [
				0,
				0,
				0
			];
			const decQ = [
				0,
				0,
				0,
				1
			];
			const decS = [
				1,
				1,
				1
			];
			const mat16Tmp = /* @__PURE__ */ new Float32Array(16);
			let tMinX = 1e400, tMinY = 1e400, tMinZ = 1e400;
			let tMaxX = -1e400, tMaxY = -1e400, tMaxZ = -1e400;
			let hasNonZeroTranslation = false;
			let hasNonIdentityRotation = false;
			let hasNonUnitScale = false;
			for (let i = 0; i < instCount; i++) {
				let tx = 0, ty = 0, tz = 0;
				let qx = 0, qy = 0, qz = 0, qw = 1;
				let sx = 1, sy = 1, sz = 1;
				if (instSpec.matrices && i * 16 + 16 <= instSpec.matrices.length) {
					for (let k = 0; k < 16; k++) mat16Tmp[k] = instSpec.matrices[i * 16 + k];
					decomposeMat4TRS(mat16Tmp, decP, decQ, decS);
					tx = decP[0];
					ty = decP[1];
					tz = decP[2];
					qx = decQ[0];
					qy = decQ[1];
					qz = decQ[2];
					qw = decQ[3];
					sx = decS[0];
					sy = decS[1];
					sz = decS[2];
				}
				if (instSpec.translations && i * 3 + 3 <= instSpec.translations.length) {
					tx = instSpec.translations[i * 3];
					ty = instSpec.translations[i * 3 + 1];
					tz = instSpec.translations[i * 3 + 2];
				}
				if (instSpec.rotations && i * 4 + 4 <= instSpec.rotations.length) {
					qx = instSpec.rotations[i * 4];
					qy = instSpec.rotations[i * 4 + 1];
					qz = instSpec.rotations[i * 4 + 2];
					qw = instSpec.rotations[i * 4 + 3];
				}
				if (instSpec.scales && i * 3 + 3 <= instSpec.scales.length) {
					sx = instSpec.scales[i * 3];
					sy = instSpec.scales[i * 3 + 1];
					sz = instSpec.scales[i * 3 + 2];
				}
				const ql = Math.hypot(qx, qy, qz, qw);
				if (ql > 1e-8) {
					qx /= ql;
					qy /= ql;
					qz /= ql;
					qw /= ql;
				} else {
					qx = 0;
					qy = 0;
					qz = 0;
					qw = 1;
				}
				if (quantize) {
					const scx = sx * cx;
					const scy = sy * cy;
					const scz = sz * cz;
					const tx2 = 2 * (qy * scz - qz * scy);
					const ty2 = 2 * (qz * scx - qx * scz);
					const tz2 = 2 * (qx * scy - qy * scx);
					tx += scx + qw * tx2 + (qy * tz2 - qz * ty2);
					ty += scy + qw * ty2 + (qz * tx2 - qx * tz2);
					tz += scz + qw * tz2 + (qx * ty2 - qy * tx2);
					sx *= hMax;
					sy *= hMax;
					sz *= hMax;
				}
				trF32[i * 3] = tx;
				trF32[i * 3 + 1] = ty;
				trF32[i * 3 + 2] = tz;
				rotF32[i * 4] = qx;
				rotF32[i * 4 + 1] = qy;
				rotF32[i * 4 + 2] = qz;
				rotF32[i * 4 + 3] = qw;
				scF32[i * 3] = sx;
				scF32[i * 3 + 1] = sy;
				scF32[i * 3 + 2] = sz;
				if (tx < tMinX) tMinX = tx;
				if (tx > tMaxX) tMaxX = tx;
				if (ty < tMinY) tMinY = ty;
				if (ty > tMaxY) tMaxY = ty;
				if (tz < tMinZ) tMinZ = tz;
				if (tz > tMaxZ) tMaxZ = tz;
				if (Math.abs(tx) > 1e-6 || Math.abs(ty) > 1e-6 || Math.abs(tz) > 1e-6) hasNonZeroTranslation = true;
				if (Math.abs(qx) > 1e-5 || Math.abs(qy) > 1e-5 || Math.abs(qz) > 1e-5 || Math.abs(Math.abs(qw) - 1) > 1e-5) hasNonIdentityRotation = true;
				if (Math.abs(sx - 1) > 1e-5 || Math.abs(sy - 1) > 1e-5 || Math.abs(sz - 1) > 1e-5) hasNonUnitScale = true;
			}
			const instAttrMap = {};
			if (hasNonZeroTranslation || !hasNonIdentityRotation && !hasNonUnitScale) {
				const trSlice = pushAligned(new Uint8Array(trF32.buffer));
				const trBv = bufferViews.length;
				bufferViews.push({
					buffer: 0,
					byteOffset: trSlice.byteOffset,
					byteLength: trSlice.byteLength
				});
				const trAcc = accessors.length;
				accessors.push({
					bufferView: trBv,
					componentType: 5126,
					count: instCount,
					type: "VEC3",
					min: [
						tMinX,
						tMinY,
						tMinZ
					],
					max: [
						tMaxX,
						tMaxY,
						tMaxZ
					]
				});
				instAttrMap.TRANSLATION = trAcc;
			}
			if (hasNonIdentityRotation) {
				if (instSpec.quantizeRotation16Bit ?? quantize) {
					const rotBytes = new Uint8Array(instCount * 8);
					const rotDv = new DataView(rotBytes.buffer);
					for (let i = 0; i < instCount * 4; i++) rotDv.setInt16(i * 2, Math.max(-32767, Math.min(32767, Math.round(rotF32[i] * 32767))), true);
					const rSlice = pushAligned(rotBytes);
					const rBv = bufferViews.length;
					bufferViews.push({
						buffer: 0,
						byteOffset: rSlice.byteOffset,
						byteLength: rSlice.byteLength
					});
					const rAcc = accessors.length;
					accessors.push({
						bufferView: rBv,
						componentType: 5122,
						normalized: true,
						count: instCount,
						type: "VEC4"
					});
					instAttrMap.ROTATION = rAcc;
				} else {
					const rSlice = pushAligned(new Uint8Array(rotF32.buffer));
					const rBv = bufferViews.length;
					bufferViews.push({
						buffer: 0,
						byteOffset: rSlice.byteOffset,
						byteLength: rSlice.byteLength
					});
					const rAcc = accessors.length;
					accessors.push({
						bufferView: rBv,
						componentType: 5126,
						count: instCount,
						type: "VEC4"
					});
					instAttrMap.ROTATION = rAcc;
				}
			}
			if (hasNonUnitScale) {
				const sSlice = pushAligned(new Uint8Array(scF32.buffer));
				const sBv = bufferViews.length;
				bufferViews.push({
					buffer: 0,
					byteOffset: sSlice.byteOffset,
					byteLength: sSlice.byteLength
				});
				const sAcc = accessors.length;
				accessors.push({
					bufferView: sBv,
					componentType: 5126,
					count: instCount,
					type: "VEC3"
				});
				instAttrMap.SCALE = sAcc;
			}
			if (instSpec.colors && instSpec.colors.length >= instCount * 3) {
				const cStride = instSpec.colors.length >= instCount * 4 ? 4 : 3;
				const colF32 = new Float32Array(instCount * 4);
				let hasNonWhite = false;
				for (let i = 0; i < instCount; i++) {
					const r = instSpec.colors[i * cStride];
					const g = instSpec.colors[i * cStride + 1];
					const b = instSpec.colors[i * cStride + 2];
					const a = cStride === 4 ? instSpec.colors[i * 4 + 3] : 1;
					colF32[i * 4] = r;
					colF32[i * 4 + 1] = g;
					colF32[i * 4 + 2] = b;
					colF32[i * 4 + 3] = a;
					if (Math.abs(r - 1) > 1e-4 || Math.abs(g - 1) > 1e-4 || Math.abs(b - 1) > 1e-4 || Math.abs(a - 1) > 1e-4) hasNonWhite = true;
				}
				if (hasNonWhite) {
					const cSlice = pushAligned(new Uint8Array(colF32.buffer));
					const cBv = bufferViews.length;
					bufferViews.push({
						buffer: 0,
						byteOffset: cSlice.byteOffset,
						byteLength: cSlice.byteLength
					});
					const cAcc = accessors.length;
					accessors.push({
						bufferView: cBv,
						componentType: 5126,
						count: instCount,
						type: "VEC4"
					});
					instAttrMap._COLOR_0 = cAcc;
				}
			}
			extensionsUsedSet.add("EXT_mesh_gpu_instancing");
			const nodeIdx = nodes.length;
			nodes.push({
				name: item.name ?? `Node_${mi}`,
				mesh: meshIdx,
				...item.translation ? { translation: Array.from(item.translation) } : {},
				...item.rotation ? { rotation: Array.from(item.rotation) } : {},
				...item.scale ? { scale: Array.from(item.scale) } : {},
				extensions: { EXT_mesh_gpu_instancing: { attributes: instAttrMap } }
			});
			rootNodeIndices.push(nodeIdx);
		} else if (quantize) {
			if (item.translation || item.rotation || item.scale) {
				const qChildIdx = nodes.length;
				nodes.push({
					name: `${item.name ?? `Mesh_${mi}`}_Quantized`,
					mesh: meshIdx,
					translation: [
						cx,
						cy,
						cz
					],
					scale: [
						hMax,
						hMax,
						hMax
					]
				});
				const parentIdx = nodes.length;
				nodes.push({
					name: item.name ?? `Node_${mi}`,
					children: [qChildIdx],
					...item.translation ? { translation: Array.from(item.translation) } : {},
					...item.rotation ? { rotation: Array.from(item.rotation) } : {},
					...item.scale ? { scale: Array.from(item.scale) } : {}
				});
				rootNodeIndices.push(parentIdx);
			} else {
				const nodeIdx = nodes.length;
				nodes.push({
					name: item.name ?? `Node_${mi}`,
					mesh: meshIdx,
					translation: [
						cx,
						cy,
						cz
					],
					scale: [
						hMax,
						hMax,
						hMax
					]
				});
				rootNodeIndices.push(nodeIdx);
			}
		} else {
			const nodeIdx = nodes.length;
			nodes.push({
				name: item.name ?? `Node_${mi}`,
				mesh: meshIdx,
				...item.translation ? { translation: Array.from(item.translation) } : {},
				...item.rotation ? { rotation: Array.from(item.rotation) } : {},
				...item.scale ? { scale: Array.from(item.scale) } : {}
			});
			rootNodeIndices.push(nodeIdx);
		}
	}
	const binChunk = new Uint8Array(byteLength);
	let cursor = 0;
	for (let i = 0; i < chunks.length; i++) {
		binChunk.set(chunks[i], cursor);
		cursor += chunks[i].byteLength;
	}
	return encodeGlb({
		asset: {
			version: "2.0",
			generator: "@holtjs/stage/gltf"
		},
		...extensionsUsedSet.size > 0 ? { extensionsUsed: Array.from(extensionsUsedSet) } : {},
		...quantize ? { extensionsRequired: ["KHR_mesh_quantization"] } : {},
		scene: 0,
		scenes: [{ nodes: rootNodeIndices }],
		nodes,
		meshes,
		materials,
		accessors,
		bufferViews,
		buffers: [{ byteLength }]
	}, binChunk);
}
/**
* Normalize an imported glTF / Auto-Rig 3D character hierarchy in-place:
* - Measures exact world-space vertex AABB across all `MeshRenderer` & `SkinnedMeshRenderer` descendants,
* - Scales uniformly to `targetHeight`, centers `XZ`, and grounds `minY = groundY` (`0`),
* - Optionally calibrates PBR materials to a warm stylized `'cozy-chibi'` or `'matte-clay'` finish!
*/
function normalizeCharacterEntity3D(root, options = {}) {
	if (root.scene) root.scene.updateWorldMatrices();
	let minX = 1e400, minY = 1e400, minZ = 1e400;
	let maxX = -1e400, maxY = -1e400, maxZ = -1e400;
	const visitedMats = /* @__PURE__ */ new Set();
	const measureGeom = (verts, wm) => {
		const n = verts.length / 8 | 0;
		for (let i = 0; i < n; i++) {
			const o = i * 8;
			const lx = verts[o], ly = verts[o + 1], lz = verts[o + 2];
			const wx = wm[0] * lx + wm[4] * ly + wm[8] * lz + wm[12];
			const wy = wm[1] * lx + wm[5] * ly + wm[9] * lz + wm[13];
			const wz = wm[2] * lx + wm[6] * ly + wm[10] * lz + wm[14];
			if (wx < minX) minX = wx;
			if (wy < minY) minY = wy;
			if (wz < minZ) minZ = wz;
			if (wx > maxX) maxX = wx;
			if (wy > maxY) maxY = wy;
			if (wz > maxZ) maxZ = wz;
		}
	};
	const walk = (ent) => {
		const mrs = ent.getComponents(MeshRenderer);
		for (let i = 0; i < mrs.length; i++) {
			const mr = mrs[i];
			const g = mr.getEffectiveGeometry();
			if (g && g.vertices.length >= 8) measureGeom(g.vertices, ent.transform.worldMatrix);
			if (mr.material && !mr.material.isShaderMaterial3D) visitedMats.add(mr.material);
		}
		const smrs = ent.getComponents(SkinnedMeshRenderer);
		for (let i = 0; i < smrs.length; i++) {
			const smr = smrs[i];
			const g = smr.updateSkinning();
			if (g && g.vertices.length >= 8) measureGeom(g.vertices, ent.transform.worldMatrix);
			if (smr.material && !smr.material.isShaderMaterial3D) visitedMats.add(smr.material);
		}
		for (let i = 0; i < ent.children.length; i++) walk(ent.children[i]);
	};
	walk(root);
	if (!Number.isFinite(minX)) {
		const wp = root.transform.getWorldPosition();
		minX = maxX = wp[0];
		minY = maxY = wp[1];
		minZ = maxZ = wp[2];
	}
	const origMin = [
		minX,
		minY,
		minZ
	];
	const origMax = [
		maxX,
		maxY,
		maxZ
	];
	const origSize = [
		maxX - minX,
		maxY - minY,
		maxZ - minZ
	];
	const rootPos = root.transform.getWorldPosition();
	const curScale = root.transform.scale;
	let scaleMul = 1;
	if (typeof options.targetHeight === "number" && options.targetHeight > 1e-4 && origSize[1] > 1e-5) {
		scaleMul = options.targetHeight / origSize[1];
		root.transform.setScale(curScale[0] * scaleMul, curScale[1] * scaleMul, curScale[2] * scaleMul);
	}
	const scaledMinX = rootPos[0] + (minX - rootPos[0]) * scaleMul;
	const scaledMaxX = rootPos[0] + (maxX - rootPos[0]) * scaleMul;
	const scaledMinY = rootPos[1] + (minY - rootPos[1]) * scaleMul;
	const scaledMaxY = rootPos[1] + (maxY - rootPos[1]) * scaleMul;
	const scaledMinZ = rootPos[2] + (minZ - rootPos[2]) * scaleMul;
	const scaledMaxZ = rootPos[2] + (maxZ - rootPos[2]) * scaleMul;
	const centerXZ = options.centerXZ !== false;
	const groundToY = options.groundToY !== false;
	const groundY = options.groundY ?? 0;
	const dx = centerXZ ? rootPos[0] - (scaledMinX + scaledMaxX) * .5 : 0;
	const dy = groundToY ? groundY - scaledMinY : 0;
	const dz = centerXZ ? rootPos[2] - (scaledMinZ + scaledMaxZ) * .5 : 0;
	const locP = root.transform.position;
	root.transform.setPosition(locP[0] + dx, locP[1] + dy, locP[2] + dz);
	if (root.scene) root.scene.updateWorldMatrices();
	let calibratedMaterials = 0;
	const preset = options.stylizedPreset ?? "none";
	if (preset === "cozy-chibi" || preset === "matte-clay") visitedMats.forEach((pm) => {
		pm.metalness = Math.min(pm.metalness, preset === "cozy-chibi" ? .1 : .05);
		pm.roughness = Math.max(preset === "cozy-chibi" ? .58 : .68, Math.min(.92, pm.roughness));
		pm.specularIntensity = Math.min(pm.specularIntensity, preset === "cozy-chibi" ? .42 : .3);
		if (preset === "cozy-chibi" && pm.subsurface <= 1e-4 && pm.transmission <= 1e-4) {
			pm.subsurface = .22;
			pm.subsurfaceColor = 0xff8c6b;
			pm.subsurfacePower = 2.5;
			pm.sheen = Math.max(pm.sheen, .18);
			pm.sheenRoughness = .65;
		}
		calibratedMaterials++;
	});
	return {
		originalMin: origMin,
		originalMax: origMax,
		originalSize: origSize,
		appliedScale: scaleMul,
		appliedOffset: [
			dx,
			dy,
			dz
		],
		normalizedMin: [
			scaledMinX + dx,
			scaledMinY + dy,
			scaledMinZ + dz
		],
		normalizedMax: [
			scaledMaxX + dx,
			scaledMaxY + dy,
			scaledMaxZ + dz
		],
		calibratedMaterials
	};
}
export { decodeImageBytesToRgba8, decodePngRgba8, encodeGlb, encodeMeshToGlb, encodePngRgba8, instantiateGltf, isGlbBytes, loadGltfFile, loadGltfFromBytes, loadGltfIntoScene, loadGltfUrl, normalizeCharacterEntity3D, parseGlb };
