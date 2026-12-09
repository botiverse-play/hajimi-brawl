// src/flex.ts
/** Normalize uniform, [v, h], or [top, right, bottom, left] padding into `[top, right, bottom, left]`. */
function resolvePadding(padding) {
	if (padding == null) return [
		0,
		0,
		0,
		0
	];
	if (typeof padding === "number") {
		const p = Number.isFinite(padding) ? padding : 0;
		return [
			p,
			p,
			p,
			p
		];
	}
	if (padding.length === 2) {
		const v = Number.isFinite(padding[0]) ? padding[0] : 0;
		const h = Number.isFinite(padding[1]) ? padding[1] : 0;
		return [
			v,
			h,
			v,
			h
		];
	}
	return [
		Number.isFinite(padding[0]) ? padding[0] : 0,
		Number.isFinite(padding[1]) ? padding[1] : 0,
		Number.isFinite(padding[2]) ? padding[2] : 0,
		Number.isFinite(padding[3]) ? padding[3] : 0
	];
}
function clampSize(val, minVal, maxVal) {
	let out = Number.isFinite(val) ? Math.max(0, val) : 0;
	if (minVal !== void 0 && Number.isFinite(minVal)) out = Math.max(Math.max(0, minVal), out);
	if (maxVal !== void 0 && Number.isFinite(maxVal)) out = Math.min(Math.max(0, maxVal), out);
	return out;
}
/**
* Solve a single-axis flex container (`row` or `col`) with optional grow/shrink, min/max clamping,
* cross-axis alignment/stretch, and main-axis justification.
*/
function computeFlexLayout(container, items) {
	const isRow = (container.dir ?? "row") === "row";
	const gap = Math.max(0, Number.isFinite(container.gap) ? container.gap ?? 0 : 0);
	const [padT, padR, padB, padL] = resolvePadding(container.padding);
	const align = container.align ?? "start";
	const justify = container.justify ?? "start";
	const snap = container.round !== false ? Math.round : (v) => v;
	const fixedW = container.w != null && Number.isFinite(container.w) ? Math.max(0, container.w) : null;
	const fixedH = container.h != null && Number.isFinite(container.h) ? Math.max(0, container.h) : null;
	const fixedMain = isRow ? fixedW : fixedH;
	const fixedCross = isRow ? fixedH : fixedW;
	const padMainStart = isRow ? padL : padT;
	const padMainEnd = isRow ? padR : padB;
	const padCrossStart = isRow ? padT : padL;
	const padCrossEnd = isRow ? padB : padR;
	const rects = new Array(items.length);
	const activeIdx = [];
	for (let i = 0; i < items.length; i++) if (items[i].visible === false) rects[i] = {
		x: 0,
		y: 0,
		w: 0,
		h: 0,
		visible: false
	};
	else activeIdx.push(i);
	const count = activeIdx.length;
	if (count === 0) return {
		w: snap(fixedW ?? padL + padR),
		h: snap(fixedH ?? padT + padB),
		contentW: 0,
		contentH: 0,
		rects
	};
	const innerMain = fixedMain != null ? Math.max(0, fixedMain - padMainStart - padMainEnd) : null;
	const innerCross = fixedCross != null ? Math.max(0, fixedCross - padCrossStart - padCrossEnd) : null;
	const gapTotal = gap * (count - 1);
	const mainSizes = new Float64Array(count);
	const minMains = new Float64Array(count);
	const maxMains = new Float64Array(count);
	const weights = new Float64Array(count);
	const frozen = new Uint8Array(count);
	let baseMainSum = 0;
	let naturalCrossMax = 0;
	for (let k = 0; k < count; k++) {
		const it = items[activeIdx[k]];
		const minM = isRow ? it.minW ?? 0 : it.minH ?? 0;
		const maxM = isRow ? it.maxW ?? 1e400 : it.maxH ?? 1e400;
		const base = clampSize(it.basis != null && Number.isFinite(it.basis) ? it.basis : isRow ? it.w : it.h, minM, maxM);
		mainSizes[k] = base;
		minMains[k] = Math.max(0, minM);
		maxMains[k] = maxM;
		baseMainSum += base;
		const clampedCross = clampSize(isRow ? it.h : it.w, isRow ? it.minH : it.minW, isRow ? it.maxH : it.maxW);
		if (clampedCross > naturalCrossMax) naturalCrossMax = clampedCross;
	}
	if (innerMain != null) {
		const initialFree = innerMain - (baseMainSum + gapTotal);
		if (initialFree > 1e-6) {
			let unfrozen = 0;
			for (let k = 0; k < count; k++) {
				const g = items[activeIdx[k]].grow ?? 0;
				if (g > 0 && mainSizes[k] < maxMains[k]) {
					weights[k] = g;
					unfrozen++;
				} else frozen[k] = 1;
			}
			let remaining = initialFree;
			for (let pass = 0; pass < count && unfrozen > 0 && remaining > 1e-6; pass++) {
				let weightSum = 0;
				for (let k = 0; k < count; k++) if (!frozen[k]) weightSum += weights[k];
				if (weightSum <= 0) break;
				let clampedAny = false;
				let consumed = 0;
				for (let k = 0; k < count; k++) {
					if (frozen[k]) continue;
					const share = remaining * weights[k] / weightSum;
					if (mainSizes[k] + share >= maxMains[k]) {
						consumed += maxMains[k] - mainSizes[k];
						mainSizes[k] = maxMains[k];
						frozen[k] = 1;
						unfrozen--;
						clampedAny = true;
					}
				}
				if (clampedAny) remaining = Math.max(0, remaining - consumed);
				else {
					for (let k = 0; k < count; k++) if (!frozen[k]) mainSizes[k] += remaining * weights[k] / weightSum;
					remaining = 0;
					break;
				}
			}
		} else if (initialFree < -1e-6) {
			let unfrozen = 0;
			for (let k = 0; k < count; k++) {
				const s = items[activeIdx[k]].shrink ?? 0;
				if (s > 0 && mainSizes[k] > minMains[k]) {
					weights[k] = s * Math.max(1, mainSizes[k]);
					unfrozen++;
				} else frozen[k] = 1;
			}
			let deficit = -initialFree;
			for (let pass = 0; pass < count && unfrozen > 0 && deficit > 1e-6; pass++) {
				let weightSum = 0;
				for (let k = 0; k < count; k++) if (!frozen[k]) weightSum += weights[k];
				if (weightSum <= 0) break;
				let clampedAny = false;
				let reclaimed = 0;
				for (let k = 0; k < count; k++) {
					if (frozen[k]) continue;
					const cut = deficit * weights[k] / weightSum;
					if (mainSizes[k] - cut <= minMains[k]) {
						reclaimed += mainSizes[k] - minMains[k];
						mainSizes[k] = minMains[k];
						frozen[k] = 1;
						unfrozen--;
						clampedAny = true;
					}
				}
				if (clampedAny) deficit = Math.max(0, deficit - reclaimed);
				else {
					for (let k = 0; k < count; k++) if (!frozen[k]) mainSizes[k] = Math.max(minMains[k], mainSizes[k] - deficit * weights[k] / weightSum);
					deficit = 0;
					break;
				}
			}
		}
	}
	let usedMain = gapTotal;
	for (let k = 0; k < count; k++) usedMain += mainSizes[k];
	const resolvedInnerMain = innerMain ?? usedMain;
	const resolvedInnerCross = innerCross ?? naturalCrossMax;
	const surplusMain = Math.max(0, resolvedInnerMain - usedMain);
	let mainCursor = padMainStart;
	let stepGap = gap;
	if (surplusMain > 0) {
		if (justify === "center") mainCursor += surplusMain * .5;
		else if (justify === "end") mainCursor += surplusMain;
		else if (justify === "between" && count > 1) stepGap = gap + surplusMain / (count - 1);
		else if (justify === "around") {
			const slot = surplusMain / count;
			mainCursor += slot * .5;
			stepGap = gap + slot;
		} else if (justify === "evenly") {
			const slot = surplusMain / (count + 1);
			mainCursor += slot;
			stepGap = gap + slot;
		}
	}
	for (let k = 0; k < count; k++) {
		const idx = activeIdx[k];
		const it = items[idx];
		const itemAlign = it.alignSelf ?? align;
		const minC = isRow ? it.minH : it.minW;
		const maxC = isRow ? it.maxH : it.maxW;
		const rawC = isRow ? it.h : it.w;
		const crossSize = itemAlign === "stretch" ? clampSize(resolvedInnerCross, minC, maxC) : clampSize(rawC, minC, maxC);
		let crossPos = padCrossStart;
		if (itemAlign === "center") crossPos += (resolvedInnerCross - crossSize) * .5;
		else if (itemAlign === "end") crossPos += resolvedInnerCross - crossSize;
		const mPos = mainCursor;
		const mSize = mainSizes[k];
		mainCursor += mSize + stepGap;
		const mStart = snap(mPos);
		const mLen = Math.max(0, snap(mPos + mSize) - mStart);
		const cStart = snap(crossPos);
		const cLen = Math.max(0, snap(crossPos + crossSize) - cStart);
		if (isRow) rects[idx] = {
			x: mStart,
			y: cStart,
			w: mLen,
			h: cLen,
			visible: true
		};
		else rects[idx] = {
			x: cStart,
			y: mStart,
			w: cLen,
			h: mLen,
			visible: true
		};
	}
	const contentW = isRow ? usedMain : naturalCrossMax;
	const contentH = isRow ? naturalCrossMax : usedMain;
	const outW = fixedW ?? contentW + padL + padR;
	const outH = fixedH ?? contentH + padT + padB;
	return {
		w: snap(outW),
		h: snap(outH),
		contentW: snap(contentW),
		contentH: snap(contentH),
		rects
	};
}
/**
* Solve a multi-line wrapping flow (`columns` omitted) or fixed-column grid (`columns >= 1`)
* with crisp integer pixel snapping and `(row, col)` coordinates for 2D keyboard navigation.
*/
function computeWrapLayout(container, items) {
	const baseGap = Math.max(0, Number.isFinite(container.gap) ? container.gap ?? 0 : 0);
	const colGap = Math.max(0, Number.isFinite(container.colGap) ? container.colGap ?? baseGap : baseGap);
	const rowGap = Math.max(0, Number.isFinite(container.rowGap) ? container.rowGap ?? baseGap : baseGap);
	const [padT, padR, padB, padL] = resolvePadding(container.padding);
	const align = container.align ?? "start";
	const justify = container.justify ?? "start";
	const cellAlign = container.cellAlign ?? "stretch";
	const snap = container.round !== false ? Math.round : (v) => v;
	const fixedW = container.w != null && Number.isFinite(container.w) ? Math.max(0, container.w) : null;
	const fixedH = container.h != null && Number.isFinite(container.h) ? Math.max(0, container.h) : null;
	const cols = container.columns != null && Number.isFinite(container.columns) && container.columns >= 1 ? Math.floor(container.columns) : null;
	const cellW = container.cellW != null && Number.isFinite(container.cellW) ? Math.max(0, container.cellW) : null;
	const cellH = container.cellH != null && Number.isFinite(container.cellH) ? Math.max(0, container.cellH) : null;
	const innerW = fixedW != null ? Math.max(0, fixedW - padL - padR) : null;
	const rects = new Array(items.length);
	const activeIdx = [];
	for (let i = 0; i < items.length; i++) if (items[i].visible === false) rects[i] = {
		x: 0,
		y: 0,
		w: 0,
		h: 0,
		row: -1,
		col: -1,
		visible: false
	};
	else activeIdx.push(i);
	if (activeIdx.length === 0) return {
		w: snap(fixedW ?? padL + padR),
		h: snap(fixedH ?? padT + padB),
		contentW: 0,
		contentH: 0,
		rows: 0,
		colsPerRow: [],
		rects
	};
	const rows = [];
	let rowWidths = [];
	let rowHeights = [];
	if (cols !== null) {
		let unitW = cellW;
		if (unitW == null) {
			if (innerW != null) unitW = Math.max(0, (innerW - colGap * (cols - 1)) / cols);
			else {
				let maxUnit = 0;
				for (const idx of activeIdx) {
					const it = items[idx];
					const span = it.fullRow ? cols : Math.max(1, Math.min(cols, Math.floor(it.colSpan ?? 1)));
					const candidate = (Math.max(0, Number.isFinite(it.w) ? it.w : 0) - colGap * (span - 1)) / span;
					if (candidate > maxUnit) maxUnit = candidate;
				}
				unitW = maxUnit;
			}
		}
		let curRow = [];
		let colCursor = 0;
		const flushGridRow = () => {
			if (curRow.length === 0) return;
			let maxH = cellH ?? 0;
			let usedW = 0;
			for (let k = 0; k < curRow.length; k++) {
				usedW += curRow[k].slotW + (k > 0 ? colGap : 0);
				if (curRow[k].h > maxH) maxH = curRow[k].h;
			}
			rows.push(curRow);
			rowWidths.push(usedW);
			rowHeights.push(maxH);
			curRow = [];
			colCursor = 0;
		};
		for (const idx of activeIdx) {
			const it = items[idx];
			const span = it.fullRow ? cols : Math.max(1, Math.min(cols, Math.floor(it.colSpan ?? 1)));
			if (curRow.length > 0 && (it.fullRow || colCursor + span > cols)) flushGridRow();
			const slotW = Math.max(0, unitW * span + colGap * (span - 1));
			const natW = Math.max(0, Number.isFinite(it.w) ? it.w : 0);
			const w = cellAlign === "stretch" || cellW != null ? slotW : Math.min(slotW, natW);
			const h = cellH ?? Math.max(0, Number.isFinite(it.h) ? it.h : 0);
			curRow.push({
				idx,
				col: colCursor,
				w,
				h,
				slotW
			});
			colCursor += span;
			if (it.fullRow || colCursor >= cols) flushGridRow();
		}
		flushGridRow();
	} else {
		let curRow = [];
		let curW = 0;
		let curH = 0;
		const flushFlowRow = () => {
			if (curRow.length === 0) return;
			rows.push(curRow);
			rowWidths.push(curW);
			rowHeights.push(curH);
			curRow = [];
			curW = 0;
			curH = 0;
		};
		for (const idx of activeIdx) {
			const it = items[idx];
			const itemW = it.fullRow && innerW != null ? innerW : cellW ?? Math.max(0, Number.isFinite(it.w) ? it.w : 0);
			const itemH = cellH ?? Math.max(0, Number.isFinite(it.h) ? it.h : 0);
			const nextW = curRow.length === 0 ? itemW : curW + colGap + itemW;
			if (curRow.length > 0 && (it.fullRow || innerW != null && nextW > innerW + 1e-6)) flushFlowRow();
			curRow.push({
				idx,
				col: curRow.length,
				w: itemW,
				h: itemH,
				slotW: itemW
			});
			curW = curRow.length === 1 ? itemW : curW + colGap + itemW;
			if (itemH > curH) curH = itemH;
			if (it.fullRow) flushFlowRow();
		}
		flushFlowRow();
	}
	let contentW = 0;
	let contentH = 0;
	for (let r = 0; r < rows.length; r++) {
		if (rowWidths[r] > contentW) contentW = rowWidths[r];
		contentH += rowHeights[r] + (r > 0 ? rowGap : 0);
	}
	const resolvedInnerW = innerW ?? contentW;
	const colsPerRow = new Array(rows.length);
	let yCursor = padT;
	for (let r = 0; r < rows.length; r++) {
		const rowEntries = rows[r];
		const rowW = rowWidths[r];
		const rowH = rowHeights[r];
		colsPerRow[r] = rowEntries.length;
		const surplus = Math.max(0, resolvedInnerW - rowW);
		let xCursor = padL;
		let stepGap = colGap;
		if (surplus > 0) {
			if (justify === "center") xCursor += surplus * .5;
			else if (justify === "end") xCursor += surplus;
			else if (justify === "between" && rowEntries.length > 1) stepGap = colGap + surplus / (rowEntries.length - 1);
		}
		for (let k = 0; k < rowEntries.length; k++) {
			const entry = rowEntries[k];
			const itemH = align === "stretch" ? rowH : entry.h;
			let itemY = yCursor;
			if (align === "center") itemY += (rowH - itemH) * .5;
			else if (align === "end") itemY += rowH - itemH;
			let itemX = xCursor;
			if (entry.slotW > entry.w) {
				if (cellAlign === "center") itemX += (entry.slotW - entry.w) * .5;
				else if (cellAlign === "end") itemX += entry.slotW - entry.w;
			}
			const x0 = snap(itemX);
			const y0 = snap(itemY);
			const w0 = Math.max(0, snap(itemX + entry.w) - x0);
			const h0 = Math.max(0, snap(itemY + itemH) - y0);
			rects[entry.idx] = {
				x: x0,
				y: y0,
				w: w0,
				h: h0,
				row: r,
				col: k,
				visible: true
			};
			xCursor += entry.slotW + stepGap;
		}
		yCursor += rowH + rowGap;
	}
	const outW = fixedW ?? contentW + padL + padR;
	const outH = fixedH ?? contentH + padT + padB;
	return {
		w: snap(outW),
		h: snap(outH),
		contentW: snap(contentW),
		contentH: snap(contentH),
		rows: rows.length,
		colsPerRow,
		rects
	};
}
function mixFlexRgb(rgbA, rgbB, t) {
	const k = t <= 0 ? 0 : t >= 1 ? 1 : t;
	const inv = 1 - k;
	const r = Math.round((rgbA >>> 16 & 255) * inv + (rgbB >>> 16 & 255) * k) & 255;
	const g = Math.round((rgbA >>> 8 & 255) * inv + (rgbB >>> 8 & 255) * k) & 255;
	const b = Math.round((rgbA & 255) * inv + (rgbB & 255) * k) & 255;
	return r << 16 | g << 8 | b;
}
/**
* Solve an arbitrarily nested declarative `FlexNodeSpec` tree (2-pass bottom-up intrinsic sizing +
* top-down stretch/grow propagation) and flatten it into absolute `(x, y, w, h)` screen rectangles.
*/
function flattenFlexTree(root, originX = 0, originY = 0) {
	const intrinsicSizes = /* @__PURE__ */ new Map();
	const measure = (node) => {
		if (node.visible === false) {
			const zero = {
				w: 0,
				h: 0
			};
			intrinsicSizes.set(node, zero);
			return zero;
		}
		const children = node.children;
		let natW = node.w != null && Number.isFinite(node.w) ? Math.max(0, node.w) : 0;
		let natH = node.h != null && Number.isFinite(node.h) ? Math.max(0, node.h) : 0;
		if (children && children.length > 0) {
			const childItems = new Array(children.length);
			for (let i = 0; i < children.length; i++) {
				const ch = children[i];
				const m = measure(ch);
				childItems[i] = {
					w: m.w,
					h: m.h,
					basis: ch.basis,
					grow: ch.grow,
					shrink: ch.shrink,
					minW: ch.minW,
					maxW: ch.maxW,
					minH: ch.minH,
					maxH: ch.maxH,
					alignSelf: ch.alignSelf,
					visible: ch.visible
				};
			}
			const solved = computeFlexLayout({
				dir: node.dir,
				w: node.w,
				h: node.h,
				gap: node.gap,
				padding: node.padding,
				align: node.align,
				justify: node.justify,
				round: node.round
			}, childItems);
			natW = solved.w;
			natH = solved.h;
		} else if (node.w == null || node.h == null) {
			const [padT, padR, padB, padL] = resolvePadding(node.padding);
			let contentW = 0;
			let contentH = 0;
			if (node.icon) {
				contentW = Math.max(contentW, node.icon.w ?? 24);
				contentH = Math.max(contentH, node.icon.h ?? 24);
			}
			if (node.text != null) {
				const str = typeof node.text === "string" ? node.text : node.text.content;
				contentW = Math.max(contentW, str.length * 8);
				contentH = Math.max(contentH, 16);
			}
			if (node.w == null) natW = contentW + padL + padR;
			if (node.h == null) natH = contentH + padT + padB;
		}
		const res = {
			w: clampSize(natW, node.minW, node.maxW),
			h: clampSize(natH, node.minH, node.maxH)
		};
		intrinsicSizes.set(node, res);
		return res;
	};
	const rootMeas = measure(root);
	const nodes = [];
	const byId = /* @__PURE__ */ new Map();
	const emitAndLayout = (node, x, y, w, h, depth) => {
		if (node.visible === false) return;
		const flat = {
			id: node.id ?? null,
			trackId: node.trackId ?? node.id ?? null,
			x,
			y,
			w,
			h,
			depth,
			visible: true,
			spec: node
		};
		nodes.push(flat);
		if (flat.id) byId.set(flat.id, flat);
		const children = node.children;
		if (!children || children.length === 0) return;
		const childItems = new Array(children.length);
		for (let i = 0; i < children.length; i++) {
			const ch = children[i];
			const m = intrinsicSizes.get(ch) ?? {
				w: 0,
				h: 0
			};
			childItems[i] = {
				w: m.w,
				h: m.h,
				basis: ch.basis,
				grow: ch.grow,
				shrink: ch.shrink,
				minW: ch.minW,
				maxW: ch.maxW,
				minH: ch.minH,
				maxH: ch.maxH,
				alignSelf: ch.alignSelf,
				visible: ch.visible
			};
		}
		const solved = computeFlexLayout({
			dir: node.dir,
			w,
			h,
			gap: node.gap,
			padding: node.padding,
			align: node.align,
			justify: node.justify,
			round: node.round
		}, childItems);
		for (let i = 0; i < children.length; i++) {
			const ch = children[i];
			const r = solved.rects[i];
			if (!r || !r.visible) continue;
			emitAndLayout(ch, x + r.x, y + r.y, r.w, r.h, depth + 1);
		}
	};
	emitAndLayout(root, originX, originY, rootMeas.w, rootMeas.h, 0);
	return {
		width: rootMeas.w,
		height: rootMeas.h,
		nodes,
		byId
	};
}
/**
* Flatten a nested `FlexNodeSpec` tree into a single GPU-instanced `ShapeBatch` for all panel
* backgrounds/borders + pooled `TextObject`s / `ImageObject`s + `trackId` hit regions!
*/
function mountFlexUi(scene, initialRoot, options = {}) {
	let rootSpec = initialRoot;
	let origX = options.x ?? 0;
	let origY = options.y ?? 0;
	const container = scene.add.container(0, 0);
	const sf = options.scrollFactor ?? 0;
	container.setScrollFactor(sf, sf);
	container.setDepth(options.depth ?? 6e5);
	if (options.trackId) container.trackId = options.trackId;
	const shapeBatch = scene.make.shapeBatch(32);
	shapeBatch.setOrigin(0, 0);
	shapeBatch.zIndex = 0;
	container.add(shapeBatch);
	let cap = 32;
	let pX = new Float32Array(cap);
	let pY = new Float32Array(cap);
	let pW = new Float32Array(cap);
	let pH = new Float32Array(cap);
	let pR = new Float32Array(cap);
	let pFc = new Uint32Array(cap);
	let pFa = new Float32Array(cap);
	let pBc = new Uint32Array(cap);
	let pBa = new Float32Array(cap);
	let pBw = new Float32Array(cap);
	const textPool = [];
	const iconPool = [];
	const trackPool = [];
	let currentTree = {
		width: 0,
		height: 0,
		nodes: [],
		byId: /* @__PURE__ */ new Map()
	};
	const ensurePanelCap = (needed) => {
		if (needed <= cap) return;
		while (cap < needed) cap *= 2;
		pX = new Float32Array(cap);
		pY = new Float32Array(cap);
		pW = new Float32Array(cap);
		pH = new Float32Array(cap);
		pR = new Float32Array(cap);
		pFc = new Uint32Array(cap);
		pFa = new Float32Array(cap);
		pBc = new Uint32Array(cap);
		pBa = new Float32Array(cap);
		pBw = new Float32Array(cap);
		shapeBatch.maxCount = cap;
	};
	let pointerX = 0;
	let pointerY = 0;
	let pointerInside = false;
	let pointerDown = false;
	let pointerSource = "mouse";
	let pressCaptureKey = null;
	let hoveredKey = null;
	let pressedKey = null;
	const nodeStates = /* @__PURE__ */ new Map();
	const isInteractiveNode = (sp) => sp.role === "button" || typeof sp.onClick === "function" || sp.states !== void 0 || sp.disabled !== void 0;
	const keyOfNode = (n, idx) => n.id ?? n.trackId ?? `__flex_${idx}`;
	const isAllowedBySurface = (surfaceId) => {
		if (options.canInteract && !options.canInteract()) return false;
		const scSurf = scene?.surfaces;
		if (scSurf && typeof scSurf.isBlocked === "function") {
			if (surfaceId) return !scSurf.isBlocked(surfaceId);
			if (sf !== 0 && typeof scSurf.isWorldBlocked === "function") return !scSurf.isWorldBlocked();
		}
		return true;
	};
	const resolveStateForNode = (n, idx, hitNode) => {
		const sp = n.spec;
		if (!isInteractiveNode(sp)) return null;
		if (sp.disabled) return "disabled";
		if (!isAllowedBySurface(sp.surface)) return "normal";
		const key = keyOfNode(n, idx);
		const isHit = hitNode === n;
		if (pointerDown && pressCaptureKey !== null) {
			if (pressCaptureKey === key && isHit) return "pressed";
			return "normal";
		}
		if (isHit && pointerSource !== "touch") return "hover";
		return "normal";
	};
	const hitTestInteractive = (x, y) => {
		if (!container.visible) return null;
		const nodes = currentTree.nodes;
		for (let i = nodes.length - 1; i >= 0; i--) {
			const n = nodes[i];
			if (!n.visible || n.w <= 0 || n.h <= 0) continue;
			if (!isInteractiveNode(n.spec)) continue;
			if (!isAllowedBySurface(n.spec.surface)) continue;
			if (x >= n.x && x <= n.x + n.w && y >= n.y && y <= n.y + n.h) return n;
		}
		return null;
	};
	const applyTree = (tree) => {
		currentTree = tree;
		const nodes = tree.nodes;
		let panelCount = 0;
		for (let i = 0; i < nodes.length; i++) if (nodes[i].spec.panel) panelCount++;
		ensurePanelCap(Math.max(1, panelCount));
		const hitNode = pointerInside ? hitTestInteractive(pointerX, pointerY) : null;
		let nextHoveredId = null;
		let nextPressedId = null;
		let pi = 0;
		let ti = 0;
		let ii = 0;
		let ki = 0;
		for (let i = 0; i < nodes.length; i++) {
			const n = nodes[i];
			const sp = n.spec;
			const key = keyOfNode(n, i);
			const state = resolveStateForNode(n, i, hitNode);
			if (state !== null) {
				const prev = nodeStates.get(key) ?? "normal";
				if (prev !== state) {
					nodeStates.set(key, state);
					sp.onStateChange?.(state, prev, n);
				} else if (!nodeStates.has(key)) nodeStates.set(key, state);
				const pubId = n.id ?? n.trackId;
				if (state === "pressed") {
					nextPressedId = pubId;
					if (pointerSource !== "touch") nextHoveredId = pubId;
				} else if (state === "hover") nextHoveredId = pubId;
			}
			const auto = sp.autoStyle !== false && isInteractiveNode(sp);
			const ov = state === "hover" ? sp.states?.hover : state === "pressed" ? sp.states?.pressed : state === "disabled" ? sp.states?.disabled : void 0;
			const dx = ov?.offsetX ?? 0;
			const dy = ov?.offsetY ?? (state === "pressed" && auto ? 1.5 : 0);
			if (sp.panel && n.w > 0 && n.h > 0) {
				const pnl = sp.panel;
				const baseFill = pnl.fillColor ?? 1976635;
				const baseFillA = pnl.fillAlpha ?? 1;
				const baseBorderC = pnl.borderColor ?? 0xffffff;
				const baseBorderW = pnl.borderWidth ?? 0;
				const baseBorderA = pnl.borderAlpha ?? (baseBorderW ? 1 : 0);
				let effFill = ov?.fillColor ?? baseFill;
				let effFillA = ov?.fillAlpha ?? baseFillA;
				if (ov?.fillColor === void 0 && auto) {
					if (state === "hover") effFill = mixFlexRgb(baseFill, 0xffffff, .16);
					else if (state === "pressed") effFill = mixFlexRgb(baseFill, 0, .14);
				}
				if (ov?.fillAlpha === void 0 && auto && state === "disabled") effFillA = baseFillA * .58;
				const effBorderW = ov?.borderWidth ?? baseBorderW;
				const effBorderC = ov?.borderColor ?? baseBorderC;
				const effBorderA = ov?.borderAlpha ?? (state === "disabled" && auto ? baseBorderA * .58 : ov?.borderWidth !== void 0 && pnl.borderAlpha === void 0 ? effBorderW > 0 ? 1 : 0 : baseBorderA);
				pX[pi] = n.x + dx;
				pY[pi] = n.y + dy;
				pW[pi] = n.w;
				pH[pi] = n.h;
				pR[pi] = ov?.radius ?? pnl.radius ?? 0;
				pFc[pi] = effFill;
				pFa[pi] = effFillA;
				pBc[pi] = effBorderC;
				pBa[pi] = effBorderA;
				pBw[pi] = effBorderW;
				pi++;
			}
			if (sp.icon && n.w > 0 && n.h > 0) {
				const ic = sp.icon;
				let img = iconPool[ii];
				if (!img) {
					img = scene.make.image(0, 0, ic.texture, ic.frame);
					img.zIndex = 1;
					container.add(img);
					iconPool.push(img);
				} else img.setTexture(ic.texture, ic.frame);
				const iw = ic.w ?? n.w;
				const ih = ic.h ?? n.h;
				img.visible = true;
				const baseIconA = ic.alpha ?? 1;
				img.alpha = ov?.iconAlpha ?? (state === "disabled" && auto ? baseIconA * .58 : baseIconA);
				img.setOrigin(.5, .5);
				img.setDisplaySize(iw, ih);
				const effTint = ov?.iconTint ?? ic.tint;
				if (effTint !== void 0) img.setTint(effTint);
				img.x = n.x + n.w * .5 + dx;
				img.y = n.y + n.h * .5 + dy;
				img.trackId = null;
				ii++;
			}
			if (sp.text != null && n.w > 0 && n.h > 0) {
				const tSpec = typeof sp.text === "string" ? { content: sp.text } : sp.text;
				const mergedStyle = ov?.textColor !== void 0 ? {
					...tSpec.style ?? {},
					color: ov.textColor
				} : tSpec.style;
				let txt = textPool[ti];
				if (!txt) {
					txt = scene.make.text(0, 0, tSpec.content, mergedStyle);
					txt.zIndex = 2;
					container.add(txt);
					textPool.push(txt);
				} else {
					if (mergedStyle && typeof txt.setStyle === "function") txt.setStyle(mergedStyle);
					txt.setText(tSpec.content);
				}
				txt.visible = true;
				txt.alpha = state === "disabled" && auto ? .58 : 1;
				const hAlign = tSpec.align ?? "center";
				const vAlign = tSpec.vAlign ?? "center";
				const ox = hAlign === "left" ? 0 : hAlign === "right" ? 1 : .5;
				const oy = vAlign === "top" ? 0 : vAlign === "bottom" ? 1 : .5;
				txt.setOrigin(ox, oy);
				const [padT, padR, padB, padL] = resolvePadding(sp.padding);
				const baseX = hAlign === "left" ? n.x + padL : hAlign === "right" ? n.x + n.w - padR : n.x + n.w * .5;
				const baseY = vAlign === "top" ? n.y + padT : vAlign === "bottom" ? n.y + n.h - padB : n.y + n.h * .5;
				txt.x = Math.round(baseX + (tSpec.offsetX ?? 0) + dx);
				txt.y = Math.round(baseY + (tSpec.offsetY ?? 0) + dy);
				txt.trackId = null;
				ti++;
			}
			const isBtn = isInteractiveNode(sp);
			const resolvedRole = sp.role ?? (isBtn ? "button" : null);
			const resolvedCursor = sp.disabled ? sp.cursor ?? "not-allowed" : sp.cursor ?? (isBtn ? "pointer" : null);
			if ((n.trackId || resolvedRole || sp.alt || sp.tooltip != null || resolvedCursor != null) && typeof scene.make.rectangle === "function" && n.w > 0 && n.h > 0) {
				let hit = trackPool[ki];
				if (!hit) {
					hit = scene.make.rectangle(n.x, n.y, n.w, n.h, 0, 0);
					hit.setOrigin(0, 0);
					container.add(hit);
					trackPool.push(hit);
				}
				hit.visible = true;
				hit.x = n.x;
				hit.y = n.y;
				hit.width = n.w;
				hit.height = n.h;
				hit.trackId = n.trackId;
				hit.role = resolvedRole;
				hit.alt = sp.alt ?? null;
				hit.surface = sp.surface ?? null;
				hit.cursor = resolvedCursor;
				hit.interactionState = state;
				hit.button = isBtn ? {
					disabled: Boolean(sp.disabled),
					focusRing: sp.focusRing !== false
				} : null;
				if (typeof hit.setTooltip === "function") hit.setTooltip(sp.tooltip ?? null);
				else hit.tooltip = sp.tooltip ?? null;
				ki++;
			}
		}
		hoveredKey = nextHoveredId;
		pressedKey = nextPressedId;
		for (let j = ti; j < textPool.length; j++) textPool[j].visible = false;
		for (let j = ii; j < iconPool.length; j++) iconPool[j].visible = false;
		for (let j = ki; j < trackPool.length; j++) {
			trackPool[j].visible = false;
			trackPool[j].trackId = null;
			trackPool[j].role = null;
			trackPool[j].alt = null;
			trackPool[j].surface = null;
			trackPool[j].tooltip = null;
			trackPool[j].cursor = null;
			trackPool[j].interactionState = null;
			trackPool[j].button = null;
		}
		shapeBatch.setColumns({
			count: pi,
			x: pX,
			y: pY,
			width: pW,
			height: pH,
			radius: pR,
			fillColor: pFc,
			fillAlpha: pFa,
			borderColor: pBc,
			borderAlpha: pBa,
			borderWidth: pBw
		});
		const curLayer = scene?._cursorLayer;
		if (curLayer && typeof curLayer.sync === "function") curLayer.sync();
	};
	const hitTest = (x, y, interactiveOnly = false) => {
		if (!container.visible) return null;
		const nodes = currentTree.nodes;
		for (let i = nodes.length - 1; i >= 0; i--) {
			const n = nodes[i];
			if (!n.visible || n.w <= 0 || n.h <= 0) continue;
			if (interactiveOnly && (typeof n.spec.onClick !== "function" || n.spec.disabled)) continue;
			if (x >= n.x && x <= n.x + n.w && y >= n.y && y <= n.y + n.h) return n;
		}
		return null;
	};
	const dispatchClick = (x, y, button = 0) => {
		if (!container.visible) return false;
		if (options.canInteract && !options.canInteract()) return false;
		const hit = hitTest(x, y, true);
		if (!hit || hit.spec.disabled || typeof hit.spec.onClick !== "function") return false;
		if (!isAllowedBySurface(hit.spec.surface)) return false;
		hit.spec.onClick(hit, {
			x,
			y,
			button
		});
		return true;
	};
	const toLogical = (p) => {
		const sc = scene;
		const cam = sc?.cameras?.main;
		const scale = sc?.scale;
		const rx = p?.x ?? 0;
		const ry = p?.y ?? 0;
		if (sf !== 0 && cam && typeof cam.screenToWorld === "function") {
			const wpt = cam.screenToWorld(rx, ry);
			return {
				x: wpt.x,
				y: wpt.y
			};
		}
		const dpr = typeof cam?.dpr === "number" && Number.isFinite(cam.dpr) && cam.dpr > 0 ? cam.dpr : typeof scale?.logicalWidth === "number" && scale.logicalWidth > 0 && typeof scale?.width === "number" && scale.width > 0 ? scale.width / scale.logicalWidth : typeof sc?.dpr === "number" && Number.isFinite(sc.dpr) && sc.dpr > 0 ? sc.dpr : 1;
		return {
			x: rx / dpr,
			y: ry / dpr
		};
	};
	const classifyPointerSource = (p) => {
		if (p?.wasTouch || p?.event?.pointerType === "touch" || p?.event?.source === "touch") return "touch";
		if (p?.event?.pointerType === "gamepad" || p?.event?.source === "gamepad") return "gamepad";
		return "mouse";
	};
	const clickTrigger = options.clickTrigger ?? "down";
	const onPointerMove = (p) => {
		const src = classifyPointerSource(p);
		const pt = toLogical(p);
		pointerX = pt.x;
		pointerY = pt.y;
		pointerSource = src;
		pointerInside = src !== "touch" || pointerDown;
		applyTree(currentTree);
	};
	const onPointerDown = (p) => {
		const src = classifyPointerSource(p);
		const pt = toLogical(p);
		const btn = p?.button ?? p?.event?.button ?? 0;
		pointerX = pt.x;
		pointerY = pt.y;
		pointerSource = src;
		pointerInside = true;
		if (btn !== 0) return;
		pointerDown = true;
		const hit = hitTestInteractive(pt.x, pt.y);
		if (hit && !hit.spec.disabled) {
			const idx = currentTree.nodes.indexOf(hit);
			pressCaptureKey = keyOfNode(hit, idx >= 0 ? idx : 0);
		} else pressCaptureKey = null;
		applyTree(currentTree);
		if (clickTrigger === "down" && hit && !hit.spec.disabled) dispatchClick(pt.x, pt.y, btn);
	};
	const handlePointerRelease = (p, outside) => {
		const src = classifyPointerSource(p);
		const pt = toLogical(p);
		const btn = p?.button ?? p?.event?.button ?? 0;
		pointerX = pt.x;
		pointerY = pt.y;
		pointerSource = src;
		const captured = pressCaptureKey;
		pointerDown = false;
		pressCaptureKey = null;
		if (src === "touch" || outside) pointerInside = false;
		const hit = outside ? null : hitTestInteractive(pt.x, pt.y);
		applyTree(currentTree);
		if (btn === 0 && clickTrigger !== "down" && captured !== null && hit && !hit.spec.disabled) {
			const idx = currentTree.nodes.indexOf(hit);
			if (keyOfNode(hit, idx >= 0 ? idx : 0) === captured && typeof hit.spec.onClick === "function") hit.spec.onClick(hit, {
				x: pt.x,
				y: pt.y,
				button: btn
			});
		}
	};
	const onPointerUp = (p) => handlePointerRelease(p, false);
	const onPointerUpOutside = (p) => handlePointerRelease(p, true);
	const onGameOut = () => {
		pointerInside = false;
		pointerDown = false;
		pressCaptureKey = null;
		applyTree(currentTree);
	};
	if (options.interactive !== false && scene.input) {
		scene.input.on("pointermove", onPointerMove);
		scene.input.on("pointerdown", onPointerDown);
		scene.input.on("pointerup", onPointerUp);
		scene.input.on("pointerupoutside", onPointerUpOutside);
		scene.input.on("gameout", onGameOut);
	}
	const relayout = (nextRoot = rootSpec, nextX = origX, nextY = origY) => {
		rootSpec = nextRoot;
		origX = nextX;
		origY = nextY;
		const tree = flattenFlexTree(rootSpec, origX, origY);
		applyTree(tree);
		return tree;
	};
	relayout(initialRoot, origX, origY);
	return {
		container,
		get tree() {
			return currentTree;
		},
		get hoveredId() {
			return hoveredKey;
		},
		get pressedId() {
			return pressedKey;
		},
		rectOf: (id) => currentTree.byId.get(id),
		stateOf: (id) => {
			if (nodeStates.has(id)) return nodeStates.get(id);
			const nodes = currentTree.nodes;
			for (let i = 0; i < nodes.length; i++) {
				const n = nodes[i];
				if (n.id === id || n.trackId === id) return nodeStates.get(keyOfNode(n, i)) ?? null;
			}
			return null;
		},
		hitTest,
		setPointer: (x, y, source = "mouse") => {
			pointerX = x;
			pointerY = y;
			pointerSource = source;
			pointerInside = source !== "touch" || pointerDown;
			applyTree(currentTree);
		},
		clearPointer: () => {
			pointerInside = false;
			pointerDown = false;
			pressCaptureKey = null;
			applyTree(currentTree);
		},
		dispatchClick,
		relayout,
		destroy: () => {
			if (options.interactive !== false && scene.input) {
				scene.input.off("pointermove", onPointerMove);
				scene.input.off("pointerdown", onPointerDown);
				scene.input.off("pointerup", onPointerUp);
				scene.input.off("pointerupoutside", onPointerUpOutside);
				scene.input.off("gameout", onGameOut);
			}
			container.destroy(true);
		}
	};
}
export { computeFlexLayout, computeWrapLayout, flattenFlexTree, mountFlexUi, resolvePadding };
