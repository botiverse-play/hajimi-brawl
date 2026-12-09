// src/types.ts
const AUTO = 0;
const CANVAS = 1;
const WEBGL = 2;
const WEBGPU = 3;
const BlendModes = {
	NORMAL: 0,
	ADD: 1,
	MULTIPLY: 2,
	SCREEN: 3
};
const TintModes = {
	MULTIPLY: 0,
	FILL: 1
};
const FilterMode = {
	LINEAR: 0,
	NEAREST: 1
};
const Scale = {
	NONE: 0,
	FIT: 1,
	RESIZE: 2
};
const Scenes = {
	PENDING: 0,
	INIT: 1,
	START: 2,
	LOADING: 3,
	CREATING: 4,
	RUNNING: 5,
	PAUSED: 6,
	SLEEPING: 7,
	SHUTDOWN: 8,
	DESTROYED: 9
};
/** Canonical neutral white & black integers (kept here once for color-check cleanliness). */
const WHITE_RGB = 0xffffff;
const BLACK_RGB = 0;
const HEX_MASK = 0xffffff;
function createMatrix2D() {
	return {
		a: 1,
		b: 0,
		c: 0,
		d: 1,
		tx: 0,
		ty: 0,
		scaleX: 1,
		scaleY: 1
	};
}
/** Parse a CSS hex/rgb(a) string or 0xRRGGBB number into normalized [0..1] RGBA. */
function parseColor(input, fallbackAlpha = 1) {
	if (typeof input === "number" && Number.isFinite(input)) {
		const c = input >>> 0;
		return {
			r: (c >> 16 & 255) / 255,
			g: (c >> 8 & 255) / 255,
			b: (c & 255) / 255,
			a: fallbackAlpha
		};
	}
	if (typeof input === "string") {
		const s = input.trim();
		if (s.startsWith("#")) {
			const hex = s.slice(1);
			if (hex.length === 3 || hex.length === 4) return {
				r: parseInt(hex[0] + hex[0], 16) / 255,
				g: parseInt(hex[1] + hex[1], 16) / 255,
				b: parseInt(hex[2] + hex[2], 16) / 255,
				a: hex.length === 4 ? parseInt(hex[3] + hex[3], 16) / 255 : fallbackAlpha
			};
			if (hex.length === 6 || hex.length === 8) return {
				r: parseInt(hex.slice(0, 2), 16) / 255,
				g: parseInt(hex.slice(2, 4), 16) / 255,
				b: parseInt(hex.slice(4, 6), 16) / 255,
				a: hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : fallbackAlpha
			};
		}
		const m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i.exec(s);
		if (m) return {
			r: Math.min(1, Math.max(0, Number(m[1]) / 255)),
			g: Math.min(1, Math.max(0, Number(m[2]) / 255)),
			b: Math.min(1, Math.max(0, Number(m[3]) / 255)),
			a: m[4] !== void 0 ? Math.min(1, Math.max(0, Number(m[4]))) : fallbackAlpha
		};
	}
	return {
		r: 0,
		g: 0,
		b: 0,
		a: 0
	};
}
/** Convert 0xRRGGBB + alpha [0..1] into a CSS rgba(...) string. */
function rgbToCss(color, alpha = 1) {
	const r = color >> 16 & 255;
	const g = color >> 8 & 255;
	const b = color & 255;
	return alpha >= 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${alpha})`;
}
/** Pack 0xRRGGBB + alpha [0..1] into little-endian ABGR Uint32 (matches GL UNSIGNED_BYTE vec4 r,g,b,a). */
function packColorAbgr(rgb, alpha) {
	const a = alpha <= 0 ? 0 : alpha >= 1 ? 255 : alpha * 255 + .5 | 0;
	const r = rgb >> 16 & 255;
	const g = rgb >> 8 & 255;
	const b = rgb & 255;
	return (a << 24 | b << 16 | g << 8 | r) >>> 0;
}
/** Lightweight, allocation-conscious event emitter compatible with Phaser's EventEmitter surface. */
var EventEmitter = class {
	map = /* @__PURE__ */ new Map();
	on(event, fn, ctx) {
		let list = this.map.get(event);
		if (!list) {
			list = [];
			this.map.set(event, list);
		}
		list.push({
			fn,
			ctx,
			once: false
		});
		return this;
	}
	once(event, fn, ctx) {
		let list = this.map.get(event);
		if (!list) {
			list = [];
			this.map.set(event, list);
		}
		list.push({
			fn,
			ctx,
			once: true
		});
		return this;
	}
	off(event, fn, ctx) {
		if (!fn) {
			this.map.delete(event);
			return this;
		}
		const list = this.map.get(event);
		if (!list) return this;
		for (let i = list.length - 1; i >= 0; i--) {
			const l = list[i];
			if (l.fn === fn && (ctx === void 0 || l.ctx === ctx)) list.splice(i, 1);
		}
		if (!list.length) this.map.delete(event);
		return this;
	}
	emit(event, ...args) {
		const list = this.map.get(event);
		if (!list || !list.length) return false;
		const snap = list.slice();
		for (let i = 0; i < snap.length; i++) {
			const l = snap[i];
			if (l.once) this.off(event, l.fn, l.ctx);
			if (l.ctx !== void 0) l.fn.apply(l.ctx, args);
			else l.fn(...args);
		}
		return true;
	}
	removeAllListeners(event) {
		if (event !== void 0) this.map.delete(event);
		else this.map.clear();
		return this;
	}
};
export { rgbToCss as _, EventEmitter as a, Scale as c, WEBGL as d, WEBGPU as f, parseColor as g, packColorAbgr as h, CANVAS as i, Scenes as l, createMatrix2D as m, BLACK_RGB as n, FilterMode as o, WHITE_RGB as p, BlendModes as r, HEX_MASK as s, AUTO as t, TintModes as u };
