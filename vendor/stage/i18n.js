import { parseDataSheet } from "./save.js";
// src/i18n.ts
/** Flatten a nested locale dictionary (or DataSheet map) into dotted ASCII keys (`"item.axe_iron"`). */
function flattenLocaleCatalog(input, prefix = "", out = {}) {
	for (const [k, v] of Object.entries(input)) {
		const fullKey = prefix ? `${prefix}.${k}` : k;
		if (typeof v === "string") out[fullKey] = v;
		else if (typeof v === "number" || typeof v === "boolean") out[fullKey] = String(v);
		else if (v !== null && typeof v === "object" && !Array.isArray(v) && !(v instanceof Uint8Array)) flattenLocaleCatalog(v, fullKey, out);
	}
	return out;
}
/**
* Parse a `DataSheet` (`.dl`) localization document into a flat dotted `Record<string, string>`.
* Supports `#` comments, nested blocks (`item :\n  axe : "Stone axe"`), and dotted keys (`item.axe : "Stone axe"`).
*/
function parseLocaleDataSheet(source) {
	const parsed = parseDataSheet(source, { booleanAliases: false });
	if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed) || parsed instanceof Uint8Array) throw new Error("parseLocaleDataSheet: root of localization DataSheet must be a key-value map");
	return flattenLocaleCatalog(parsed);
}
function matchAvailableLocale(candidate, available) {
	if (!candidate) return null;
	const norm = candidate.trim().replace(/_/g, "-");
	if (!norm) return null;
	const lower = norm.toLowerCase();
	for (let i = 0; i < available.length; i++) if (available[i].toLowerCase() === lower) return available[i];
	const base = lower.split("-")[0];
	for (let i = 0; i < available.length; i++) if (available[i].toLowerCase() === base) return available[i];
	for (let i = 0; i < available.length; i++) if (available[i].toLowerCase().split("-")[0] === base) return available[i];
	return null;
}
/** Pure zero-DOM locale negotiation helper (`querySearch` -> `savedLocale` -> `systemLocales` -> `defaultLocale`). */
function resolvePreferredLocale(options) {
	const available = options.availableLocales;
	const fallback = options.defaultLocale ?? available[0] ?? "en";
	if (available.length === 0) return fallback;
	if (options.querySearch) {
		const paramName = options.queryParam ?? "lang";
		const rawQuery = options.querySearch.startsWith("?") ? options.querySearch.slice(1) : options.querySearch;
		const hit = matchAvailableLocale(new URLSearchParams(rawQuery).get(paramName), available);
		if (hit) return hit;
	}
	const savedHit = matchAvailableLocale(options.savedLocale, available);
	if (savedHit) return savedHit;
	if (options.systemLocales) for (let i = 0; i < options.systemLocales.length; i++) {
		const sysHit = matchAvailableLocale(options.systemLocales[i], available);
		if (sysHit) return sysHit;
	}
	return matchAvailableLocale(fallback, available) ?? fallback;
}
const PLURAL_RULES_CACHE = /* @__PURE__ */ new Map();
function fallbackPluralCategory(locale, n) {
	const base = locale.toLowerCase().split(/[-_]/)[0];
	const abs = Math.abs(n);
	if (base === "zh" || base === "ja" || base === "ko" || base === "vi" || base === "th") return "other";
	if (base === "fr" || base === "pt") return abs === 0 || abs === 1 ? "one" : "other";
	if (base === "ru" || base === "uk" || base === "pl") {
		if (Number.isInteger(abs)) {
			const mod10 = abs % 10;
			const mod100 = abs % 100;
			if (mod10 === 1 && mod100 !== 11) return "one";
			if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return "few";
			return "many";
		}
		return "other";
	}
	return abs === 1 ? "one" : "other";
}
/** Resolve CLDR cardinal plural category (`"zero" | "one" | "two" | "few" | "many" | "other"`) for `count`. */
function resolvePluralCategory(locale, count) {
	if (!Number.isFinite(count)) return "other";
	let pr = PLURAL_RULES_CACHE.get(locale);
	if (pr === void 0) {
		try {
			pr = typeof Intl !== "undefined" && typeof Intl.PluralRules === "function" ? new Intl.PluralRules(locale, { type: "cardinal" }) : null;
		} catch {
			pr = null;
		}
		PLURAL_RULES_CACHE.set(locale, pr);
	}
	if (pr) return pr.select(count);
	return fallbackPluralCategory(locale, count);
}
const KNOWN_RICH_OPEN_RE = /^(action|key|icon|color):(.*)$|^b$/i;
/**
* Parse inline rich-text tokens (`[action:interact]`, `[key:Space]`, `[icon:items/log|Wood]`,
* `[color:#ffd166]...[/color]`, `[b]...[/b]`) into an array of `RichTextSegment`s.
* Unrecognized bracket expressions (such as `[1/3]` or `[Lv 5]`) remain literal text.
*/
function parseRichTextTokens(input, options = {}) {
	const locale = options.locale ?? "en";
	const defaultDevice = options.defaultDevice ?? "keyboard-mouse";
	const segments = [];
	const styleStack = [{}];
	let buf = "";
	const currentStyle = () => styleStack[styleStack.length - 1];
	const flushText = () => {
		if (!buf) return;
		const st = currentStyle();
		const prev = segments[segments.length - 1];
		if (prev && prev.kind === "text" && prev.color === st.color && prev.bold === st.bold) segments[segments.length - 1] = {
			...prev,
			text: prev.text + buf
		};
		else segments.push({
			kind: "text",
			text: buf,
			...st.color ? { color: st.color } : {},
			...st.bold ? { bold: true } : {}
		});
		buf = "";
	};
	const len = input.length;
	let i = 0;
	while (i < len) {
		const ch = input[i];
		if (ch === "\\" && i + 1 < len && (input[i + 1] === "[" || input[i + 1] === "]")) {
			buf += input[i + 1];
			i += 2;
			continue;
		}
		if (ch === "[") {
			const closeIdx = input.indexOf("]", i + 1);
			if (closeIdx > i + 1) {
				const tagBody = input.slice(i + 1, closeIdx).trim();
				const lowerTag = tagBody.toLowerCase();
				if (lowerTag === "/color" || lowerTag === "/b") {
					flushText();
					if (styleStack.length > 1) styleStack.pop();
					i = closeIdx + 1;
					continue;
				}
				const openMatch = KNOWN_RICH_OPEN_RE.exec(tagBody);
				if (openMatch) {
					if (lowerTag === "b") {
						flushText();
						const cur = currentStyle();
						styleStack.push({
							...cur,
							bold: true
						});
						i = closeIdx + 1;
						continue;
					}
					const tagKind = openMatch[1].toLowerCase();
					const arg = openMatch[2].trim();
					if (tagKind === "color") {
						flushText();
						const cur = currentStyle();
						styleStack.push({
							...cur,
							color: arg
						});
						i = closeIdx + 1;
						continue;
					}
					if (tagKind === "key") {
						flushText();
						segments.push({
							kind: "key",
							label: arg
						});
						i = closeIdx + 1;
						continue;
					}
					if (tagKind === "action") {
						flushText();
						const pipeIdx = arg.indexOf("|");
						const actionId = (pipeIdx >= 0 ? arg.slice(0, pipeIdx) : arg).trim();
						const fallbackLabel = pipeIdx >= 0 ? arg.slice(pipeIdx + 1).trim() : void 0;
						let label = fallbackLabel || actionId;
						let device = defaultDevice;
						if (options.actionPromptResolver) {
							const resolved = options.actionPromptResolver(actionId, locale, fallbackLabel);
							if (typeof resolved === "string") {
								if (resolved) label = resolved;
							} else if (resolved && resolved.label) {
								label = resolved.label;
								device = resolved.device;
							}
						}
						segments.push({
							kind: "action",
							actionId,
							label,
							device
						});
						i = closeIdx + 1;
						continue;
					}
					if (tagKind === "icon") {
						flushText();
						const pipeIdx = arg.indexOf("|");
						const frame = (pipeIdx >= 0 ? arg.slice(0, pipeIdx) : arg).trim();
						const rawAlt = pipeIdx >= 0 ? arg.slice(pipeIdx + 1).trim() : void 0;
						const alt = rawAlt?.startsWith("alt=") ? rawAlt.slice(4).trim() : rawAlt;
						segments.push({
							kind: "icon",
							frame,
							...alt ? { alt } : {}
						});
						i = closeIdx + 1;
						continue;
					}
				}
			}
		}
		buf += ch;
		i++;
	}
	flushText();
	return segments;
}
/** Flatten `RichTextSegment[]` into a readable plain string (substituting key/action prompts and icon alt text). */
function richSegmentsToPlainText(segments) {
	let out = "";
	for (let i = 0; i < segments.length; i++) {
		const seg = segments[i];
		switch (seg.kind) {
			case "text":
				out += seg.text;
				break;
			case "key":
			case "action":
				out += seg.label;
				break;
			case "icon": if (seg.alt) out += seg.alt;
		}
	}
	return out;
}
function drawRoundedPillPath(ctx, x, y, w, h, r) {
	const rad = Math.max(0, Math.min(r, w * .5, h * .5));
	ctx.beginPath();
	if (typeof ctx.roundRect === "function") {
		ctx.roundRect(x, y, w, h, rad);
		return;
	}
	ctx.moveTo(x + rad, y);
	ctx.lineTo(x + w - rad, y);
	ctx.arcTo(x + w, y, x + w, y + rad, rad);
	ctx.lineTo(x + w, y + h - rad);
	ctx.arcTo(x + w, y + h, x + w - rad, y + h, rad);
	ctx.lineTo(x + rad, y + h);
	ctx.arcTo(x, y + h, x, y + h - rad, rad);
	ctx.lineTo(x, y + rad);
	ctx.arcTo(x, y, x + rad, y, rad);
	ctx.closePath();
}
const DEFAULT_RICH_FONT_FAMILY = "system-ui, -apple-system, \"PingFang SC\", \"Noto Sans SC\", \"Microsoft YaHei\", sans-serif";
/** Measure horizontal layout boxes for a single line of `RichTextSegment`s on a Canvas2D context. */
function measureRichTextLine(ctx, segments, style = {}) {
	const fontSize = style.fontSize ?? 14;
	const fontFamily = style.fontFamily ?? DEFAULT_RICH_FONT_FAMILY;
	const keyPadX = style.keycapPaddingX ?? Math.round(fontSize * .45);
	const iconSize = style.iconSize ?? Math.round(fontSize * 1.15);
	const gap = style.gap ?? 3;
	const lineHeight = Math.max(Math.round(fontSize * 1.45), iconSize + 2);
	const boxes = [];
	let cursorX = 0;
	ctx.save();
	try {
		for (let i = 0; i < segments.length; i++) {
			const seg = segments[i];
			if (i > 0 && seg.kind !== "text" && segments[i - 1].kind !== "text") cursorX += gap;
			if (seg.kind === "text") {
				ctx.font = `${seg.bold ? "600 " : "400 "}${fontSize}px ${fontFamily}`;
				const w = ctx.measureText(seg.text).width;
				boxes.push({
					index: i,
					kind: seg.kind,
					x: cursorX,
					width: w
				});
				cursorX += w;
			} else if (seg.kind === "key" || seg.kind === "action") {
				ctx.font = `600 ${Math.max(10, Math.round(fontSize * .86))}px ${fontFamily}`;
				const labelW = ctx.measureText(seg.label).width;
				const pillW = Math.max(Math.round(fontSize * 1.35), Math.ceil(labelW + keyPadX * 2));
				boxes.push({
					index: i,
					kind: seg.kind,
					x: cursorX,
					width: pillW
				});
				cursorX += pillW;
			} else if (seg.kind === "icon") {
				boxes.push({
					index: i,
					kind: seg.kind,
					x: cursorX,
					width: iconSize
				});
				cursorX += iconSize;
			}
		}
	} finally {
		ctx.restore();
	}
	return {
		width: Math.ceil(cursorX),
		height: lineHeight,
		boxes
	};
}
/**
* Render a single rich-text line (`text`, rounded `[key:...]` / `[action:...]` pills, and `[icon:...]` sprites)
* onto a Canvas2D context (`y` is the top edge of the line box) and return its measured bounds.
*/
function drawRichTextLine(ctx, segments, x, y, style = {}) {
	const measured = measureRichTextLine(ctx, segments, style);
	const fontSize = style.fontSize ?? 14;
	const fontFamily = style.fontFamily ?? DEFAULT_RICH_FONT_FAMILY;
	const baseColor = style.color ?? "#f1f5f9";
	const keycapFill = style.keycapFill ?? "rgba(30, 41, 59, 0.92)";
	const keycapGamepadFill = style.keycapGamepadFill ?? "rgba(30, 58, 95, 0.94)";
	const keycapBorder = style.keycapBorder ?? "rgba(148, 163, 184, 0.55)";
	const keycapTextColor = style.keycapTextColor ?? "#f8fafc";
	const keycapRadius = style.keycapRadius ?? Math.max(4, Math.round(fontSize * .34));
	const iconSize = style.iconSize ?? Math.round(fontSize * 1.15);
	const centerY = y + measured.height * .5;
	ctx.save();
	try {
		ctx.textBaseline = "middle";
		for (let i = 0; i < segments.length; i++) {
			const seg = segments[i];
			const box = measured.boxes[i];
			const drawX = x + box.x;
			if (seg.kind === "text") {
				ctx.font = `${seg.bold ? "600 " : "400 "}${fontSize}px ${fontFamily}`;
				ctx.textAlign = "left";
				ctx.fillStyle = seg.color ?? baseColor;
				ctx.fillText(seg.text, drawX, centerY);
			} else if (seg.kind === "key" || seg.kind === "action") {
				const pillH = Math.max(16, Math.round(fontSize * 1.28));
				const pillY = Math.round(centerY - pillH * .5);
				const isGamepad = seg.kind === "action" && seg.device === "gamepad";
				drawRoundedPillPath(ctx, drawX, pillY, box.width, pillH, keycapRadius);
				ctx.fillStyle = isGamepad ? keycapGamepadFill : keycapFill;
				ctx.fill();
				ctx.lineWidth = 1;
				ctx.strokeStyle = keycapBorder;
				ctx.stroke();
				ctx.font = `600 ${Math.max(10, Math.round(fontSize * .86))}px ${fontFamily}`;
				ctx.textAlign = "center";
				ctx.fillStyle = keycapTextColor;
				ctx.fillText(seg.label, drawX + box.width * .5, centerY + .5);
			} else if (seg.kind === "icon") {
				const iconY = Math.round(centerY - iconSize * .5);
				if (style.drawIcon) style.drawIcon(ctx, seg.frame, drawX, iconY, iconSize);
				else {
					drawRoundedPillPath(ctx, drawX, iconY, iconSize, iconSize, Math.round(iconSize * .25));
					ctx.fillStyle = "rgba(245, 158, 11, 0.22)";
					ctx.fill();
					ctx.lineWidth = 1;
					ctx.strokeStyle = "rgba(251, 191, 36, 0.65)";
					ctx.stroke();
					const glyph = (seg.alt ?? seg.frame.split("/").pop() ?? "?").slice(0, 1).toUpperCase();
					ctx.font = `700 ${Math.max(9, Math.round(iconSize * .58))}px ${fontFamily}`;
					ctx.textAlign = "center";
					ctx.fillStyle = "#fde68a";
					ctx.fillText(glyph, drawX + iconSize * .5, centerY + .5);
				}
			}
		}
	} finally {
		ctx.restore();
	}
	return measured;
}
const DEFAULT_PIPE_FORMATTERS = {
	upper: (v) => String(v ?? "").toUpperCase(),
	lower: (v) => String(v ?? "").toLowerCase(),
	trim: (v) => String(v ?? "").trim(),
	cap: (v) => {
		const s = String(v ?? "");
		if (!s) return s;
		const firstCp = s.codePointAt(0);
		const firstChar = String.fromCodePoint(firstCp);
		return firstChar.toUpperCase() + s.slice(firstChar.length);
	},
	num: (v, locale) => {
		const n = Number(v);
		if (!Number.isFinite(n)) return String(v ?? "");
		try {
			return new Intl.NumberFormat(locale).format(n);
		} catch {
			return String(n);
		}
	},
	pct: (v, locale, arg) => {
		const n = Number(v);
		if (!Number.isFinite(n)) return String(v ?? "");
		const digits = arg !== void 0 ? Math.max(0, Math.min(4, parseInt(arg, 10) || 0)) : 0;
		const pctVal = Math.abs(n) <= 1 && arg !== "raw" ? n * 100 : n;
		try {
			return `${new Intl.NumberFormat(locale, {
				minimumFractionDigits: digits,
				maximumFractionDigits: digits
			}).format(pctVal)}%`;
		} catch {
			return `${pctVal.toFixed(digits)}%`;
		}
	}
};
function resolveParamPath(params, dottedPath) {
	if (!params) return void 0;
	if (Object.prototype.hasOwnProperty.call(params, dottedPath)) return params[dottedPath];
	const parts = dottedPath.split(".");
	let cur = params;
	for (let i = 0; i < parts.length; i++) {
		if (cur === null || cur === void 0 || typeof cur !== "object") return void 0;
		cur = cur[parts[i]];
	}
	return cur;
}
function findMatchingDelimiter(text, openIndex, openChar, closeChar) {
	let depth = 0;
	for (let i = openIndex; i < text.length; i++) {
		const ch = text[i];
		if (ch === "\\") {
			i++;
			continue;
		}
		if (ch === openChar) depth++;
		else if (ch === closeChar) {
			depth--;
			if (depth === 0) return i;
		}
	}
	return -1;
}
function splitTopLevelPipes(expr) {
	const parts = [];
	let depthParen = 0;
	let depthBrace = 0;
	let start = 0;
	for (let i = 0; i < expr.length; i++) {
		const ch = expr[i];
		if (ch === "\\") {
			i++;
			continue;
		}
		if (ch === "(") depthParen++;
		else if (ch === ")") depthParen = Math.max(0, depthParen - 1);
		else if (ch === "{") depthBrace++;
		else if (ch === "}") depthBrace = Math.max(0, depthBrace - 1);
		else if (ch === "|" && depthParen === 0 && depthBrace === 0) {
			parts.push(expr.slice(start, i).trim());
			start = i + 1;
		}
	}
	parts.push(expr.slice(start).trim());
	return parts;
}
function parseIcuHeader(body) {
	const c1 = body.indexOf(",");
	if (c1 <= 0) return null;
	const varPath = body.slice(0, c1).trim();
	if (!/^[A-Za-z0-9_.$]+$/.test(varPath)) return null;
	const c2 = body.indexOf(",", c1 + 1);
	if (c2 <= c1) return null;
	const kindRaw = body.slice(c1 + 1, c2).trim().toLowerCase();
	if (kindRaw !== "plural" && kindRaw !== "select") return null;
	return {
		varPath,
		kind: kindRaw,
		branchesSrc: body.slice(c2 + 1)
	};
}
function parseIcuBranches(src) {
	const map = /* @__PURE__ */ new Map();
	const len = src.length;
	let i = 0;
	while (i < len) {
		while (i < len && /\s/.test(src[i])) i++;
		if (i >= len) break;
		const selStart = i;
		while (i < len && !/\s/.test(src[i]) && src[i] !== "{") i++;
		const selector = src.slice(selStart, i).trim();
		while (i < len && /\s/.test(src[i])) i++;
		if (!selector || i >= len || src[i] !== "{") break;
		const closeBrace = findMatchingDelimiter(src, i, "{", "}");
		if (closeBrace < 0) break;
		map.set(selector, src.slice(i + 1, closeBrace));
		i = closeBrace + 1;
	}
	return map;
}
function expandTableFieldKey(pattern, rowId, rowObj) {
	return pattern.replace(/\{([A-Za-z0-9_.]+)\}/g, (_full, token) => {
		if (token === "id") return rowId;
		if (token.startsWith("row.") && rowObj) {
			const val = resolveParamPath(rowObj, token.slice(4));
			return val !== void 0 ? String(val) : "";
		}
		if (rowObj && Object.prototype.hasOwnProperty.call(rowObj, token)) return String(rowObj[token]);
		return `{${token}}`;
	});
}
function normalizeFieldTemplate(tpl) {
	return typeof tpl === "string" ? {
		key: tpl,
		optional: false
	} : {
		key: tpl.key,
		optional: Boolean(tpl.optional)
	};
}
/**
* Create a compositional game localization & field-translation runtime (`StageI18n`).
*/
function createI18n(options = {}) {
	const catalogs = /* @__PURE__ */ new Map();
	let defaultLocale = options.defaultLocale ?? "en";
	const ingestCatalog = (locale, input, merge) => {
		const flat = typeof input === "string" ? parseLocaleDataSheet(input) : flattenLocaleCatalog(input);
		let targetMap = catalogs.get(locale);
		if (!targetMap || !merge) {
			targetMap = /* @__PURE__ */ new Map();
			catalogs.set(locale, targetMap);
		}
		for (const [k, v] of Object.entries(flat)) targetMap.set(k, v);
	};
	if (options.catalogs) for (const [loc, cat] of Object.entries(options.catalogs)) ingestCatalog(loc, cat, true);
	if (catalogs.size > 0 && !catalogs.has(defaultLocale)) defaultLocale = catalogs.keys().next().value;
	let activeLocale = options.locale && (catalogs.size === 0 || matchAvailableLocale(options.locale, Array.from(catalogs.keys()))) ? matchAvailableLocale(options.locale, Array.from(catalogs.keys())) ?? options.locale : defaultLocale;
	const formatters = {
		...DEFAULT_PIPE_FORMATTERS,
		...options.formatters ?? {}
	};
	let promptResolver = options.actionPromptResolver;
	let activeDeviceGetter;
	const listeners = [];
	const registeredTables = [];
	let tableCounter = 0;
	const buildFallbackChain = (locale) => {
		const chain = [];
		const pushUnique = (loc) => {
			if (loc && !chain.includes(loc)) chain.push(loc);
		};
		const avail = Array.from(catalogs.keys());
		const exactOrMatched = matchAvailableLocale(locale, avail);
		pushUnique(locale);
		if (exactOrMatched) pushUnique(exactOrMatched);
		const baseMatch = matchAvailableLocale(locale.split(/[-_]/)[0], avail);
		if (baseMatch) pushUnique(baseMatch);
		pushUnique(defaultLocale);
		return chain;
	};
	const lookupRaw = (key, locale) => {
		const chain = buildFallbackChain(locale);
		for (let i = 0; i < chain.length; i++) {
			const val = catalogs.get(chain[i])?.get(key);
			if (val !== void 0) return {
				template: val,
				resolvedLocale: chain[i]
			};
		}
	};
	const applyPipes = (rawVal, pipes, locale) => {
		let cur = rawVal;
		for (let i = 0; i < pipes.length; i++) {
			const p = pipes[i];
			if (!p) continue;
			const colonIdx = p.indexOf(":");
			const name = (colonIdx >= 0 ? p.slice(0, colonIdx) : p).trim();
			const arg = colonIdx >= 0 ? p.slice(colonIdx + 1).trim() : void 0;
			const fn = formatters[name];
			if (fn) cur = fn(cur, locale, arg);
		}
		return String(cur ?? "");
	};
	const evaluateTemplate = (template, locale, params, visitedKeys, depth, pluralCount) => {
		if (depth > 16) return template;
		let out = "";
		const len = template.length;
		let i = 0;
		while (i < len) {
			const ch = template[i];
			if (ch === "\\" && i + 1 < len) {
				const next = template[i + 1];
				if (next === "$" || next === "{" || next === "}" || next === "#") {
					out += next;
					i += 2;
					continue;
				}
				if (next === "[" || next === "]") {
					out += "\\" + next;
					i += 2;
					continue;
				}
			}
			if (ch === "{" && template[i + 1] === "{") {
				out += "{";
				i += 2;
				continue;
			}
			if (ch === "}" && template[i + 1] === "}") {
				out += "}";
				i += 2;
				continue;
			}
			if (ch === "#" && pluralCount !== void 0) {
				const prevSlice = template.slice(Math.max(0, i - 7), i).toLowerCase();
				if (!(prevSlice.endsWith("color:") || prevSlice.endsWith(":") && /^[0-9a-fA-F]{3,8}\b/.test(template.slice(i + 1)))) {
					out += DEFAULT_PIPE_FORMATTERS.num(pluralCount, locale);
					i++;
					continue;
				}
			}
			if (ch === "$" && template[i + 1] === "(") {
				const closeParen = findMatchingDelimiter(template, i + 1, "(", ")");
				if (closeParen > i + 1) {
					const pipeParts = splitTopLevelPipes(template.slice(i + 2, closeParen));
					const targetKey = evaluateTemplate(pipeParts[0], locale, params, visitedKeys, depth + 1, pluralCount).trim();
					if (visitedKeys.has(targetKey)) out += `[cycle:${targetKey}]`;
					else {
						const hit = lookupRaw(targetKey, locale);
						let expandedRef;
						if (hit) {
							const nextVisited = new Set(visitedKeys);
							nextVisited.add(targetKey);
							expandedRef = evaluateTemplate(hit.template, hit.resolvedLocale, params, nextVisited, depth + 1);
						} else expandedRef = options.onMissingKey ? options.onMissingKey(targetKey, locale) : targetKey;
						out += pipeParts.length > 1 ? applyPipes(expandedRef, pipeParts.slice(1), locale) : expandedRef;
					}
					i = closeParen + 1;
					continue;
				}
			}
			if (ch === "$" && template[i + 1] === "{") {
				const closeBrace = findMatchingDelimiter(template, i + 1, "{", "}");
				if (closeBrace > i + 1) {
					const pipeParts = splitTopLevelPipes(template.slice(i + 2, closeBrace).trim());
					const varName = pipeParts[0];
					const val = resolveParamPath(params, varName);
					if (val === void 0) out += `\${${varName}}`;
					else out += pipeParts.length > 1 ? applyPipes(val, pipeParts.slice(1), locale) : String(val);
					i = closeBrace + 1;
					continue;
				}
			}
			if (ch === "{") {
				const closeBrace = findMatchingDelimiter(template, i, "{", "}");
				if (closeBrace > i + 1) {
					const inner = template.slice(i + 1, closeBrace).trim();
					const icu = parseIcuHeader(inner);
					if (icu) {
						const branches = parseIcuBranches(icu.branchesSrc);
						const rawVal = resolveParamPath(params, icu.varPath);
						if (icu.kind === "plural") {
							const numVal = Number(rawVal ?? 0);
							const exactKey = `=${numVal}`;
							const cat = resolvePluralCategory(locale, numVal);
							const chosen = branches.get(exactKey) ?? branches.get(cat) ?? branches.get("other") ?? "";
							out += evaluateTemplate(chosen, locale, params, visitedKeys, depth + 1, numVal);
						} else {
							const selKey = String(rawVal ?? "");
							const chosen = branches.get(selKey) ?? branches.get("other") ?? "";
							out += evaluateTemplate(chosen, locale, params, visitedKeys, depth + 1, pluralCount);
						}
						i = closeBrace + 1;
						continue;
					}
					const pipeParts = splitTopLevelPipes(inner);
					const varName = pipeParts[0];
					if (/^[A-Za-z0-9_.$]+$/.test(varName)) {
						const val = resolveParamPath(params, varName);
						if (val === void 0) out += `{${varName}}`;
						else out += pipeParts.length > 1 ? applyPipes(val, pipeParts.slice(1), locale) : String(val);
						i = closeBrace + 1;
						continue;
					}
				}
			}
			out += ch;
			i++;
		}
		return out;
	};
	const evaluateToSegments = (key, params, localeOverride) => {
		const loc = localeOverride ?? activeLocale;
		const hit = lookupRaw(key, loc);
		if (!hit) return [{
			kind: "text",
			text: options.onMissingKey ? options.onMissingKey(key, loc) : key
		}];
		const visited = /* @__PURE__ */ new Set([key]);
		return parseRichTextTokens(evaluateTemplate(hit.template, hit.resolvedLocale, params, visited, 0), {
			locale: loc,
			actionPromptResolver: promptResolver,
			defaultDevice: activeDeviceGetter ? activeDeviceGetter() : "keyboard-mouse"
		});
	};
	const syncAllBoundTables = () => {
		for (let i = 0; i < registeredTables.length; i++) registeredTables[i].sync?.();
	};
	const i18n = {
		get locale() {
			return activeLocale;
		},
		get defaultLocale() {
			return defaultLocale;
		},
		get availableLocales() {
			return Array.from(catalogs.keys());
		},
		setLocale(nextLocale) {
			const avail = Array.from(catalogs.keys());
			const resolved = avail.length > 0 ? matchAvailableLocale(nextLocale, avail) ?? defaultLocale : nextLocale;
			const prev = activeLocale;
			activeLocale = resolved;
			syncAllBoundTables();
			if (resolved !== prev) for (let i = 0; i < listeners.length; i++) listeners[i](resolved, prev);
			return activeLocale;
		},
		onLocaleChange(listener) {
			listeners.push(listener);
			return () => {
				const idx = listeners.indexOf(listener);
				if (idx >= 0) listeners.splice(idx, 1);
			};
		},
		addCatalog(locale, catalog, opts = {}) {
			ingestCatalog(locale, catalog, opts.merge ?? true);
			syncAllBoundTables();
			return i18n;
		},
		has(key, locale) {
			const loc = locale ?? activeLocale;
			if (catalogs.get(loc)?.has(key)) return true;
			return lookupRaw(key, loc) !== void 0;
		},
		raw(key, locale) {
			return lookupRaw(key, locale ?? activeLocale)?.template;
		},
		t(key, params, opts) {
			const loc = opts?.locale ?? activeLocale;
			const hit = lookupRaw(key, loc);
			if (!hit) return options.onMissingKey ? options.onMissingKey(key, loc) : key;
			const visited = /* @__PURE__ */ new Set([key]);
			const expanded = evaluateTemplate(hit.template, hit.resolvedLocale, params, visited, 0);
			if (!expanded.includes("[")) return expanded;
			return richSegmentsToPlainText(parseRichTextTokens(expanded, {
				locale: loc,
				actionPromptResolver: promptResolver,
				defaultDevice: activeDeviceGetter ? activeDeviceGetter() : "keyboard-mouse"
			}));
		},
		formatTemplate(template, params, opts) {
			const loc = opts?.locale ?? activeLocale;
			const expanded = evaluateTemplate(template, loc, params, /* @__PURE__ */ new Set(), 0);
			if (!expanded.includes("[")) return expanded;
			return richSegmentsToPlainText(parseRichTextTokens(expanded, {
				locale: loc,
				actionPromptResolver: promptResolver,
				defaultDevice: activeDeviceGetter ? activeDeviceGetter() : "keyboard-mouse"
			}));
		},
		formatRich(key, params, opts) {
			return evaluateToSegments(key, params, opts?.locale);
		},
		bindActionPrompts(actionMap, kernel, promptOptions) {
			const prevResolver = promptResolver;
			const prevDeviceGetter = activeDeviceGetter;
			activeDeviceGetter = () => kernel?.activeInputDevice ?? "keyboard-mouse";
			promptResolver = (actionId, _locale, fallbackLabel) => {
				const device = kernel?.activeInputDevice ?? "keyboard-mouse";
				return {
					label: actionMap.promptFor(actionId, {
						device,
						...kernel ? { profile: kernel.gamepadProfile } : {},
						...promptOptions?.style ? { style: promptOptions.style } : {}
					}) || fallbackLabel || actionId,
					device
				};
			};
			return () => {
				promptResolver = prevResolver;
				activeDeviceGetter = prevDeviceGetter;
			};
		},
		bindTable(target, spec) {
			const tableName = spec.name ?? `table_${++tableCounter}`;
			const sync = () => {
				if (spec.kind === "record") {
					const recMap = target;
					for (const [rowId, row] of Object.entries(recMap)) {
						if (!row || typeof row !== "object") continue;
						for (const [field, rawTpl] of Object.entries(spec.fields)) {
							const { key: pattern, optional } = normalizeFieldTemplate(rawTpl);
							const resolvedKey = expandTableFieldKey(pattern, rowId, row);
							if (optional && !i18n.has(resolvedKey)) continue;
							row[field] = i18n.t(resolvedKey);
						}
					}
				} else if (spec.kind === "array") {
					const idField = spec.idField ?? "id";
					const list = target;
					for (let i = 0; i < list.length; i++) {
						const row = list[i];
						if (!row || typeof row !== "object") continue;
						const rowId = String(row[idField] ?? i);
						for (const [field, rawTpl] of Object.entries(spec.fields)) {
							const { key: pattern, optional } = normalizeFieldTemplate(rawTpl);
							const resolvedKey = expandTableFieldKey(pattern, rowId, row);
							if (optional && !i18n.has(resolvedKey)) continue;
							row[field] = i18n.t(resolvedKey);
						}
					}
				} else if (spec.kind === "tuples") {
					const idIndex = spec.idIndex ?? 0;
					const tuples = target;
					for (let i = 0; i < tuples.length; i++) {
						const tup = tuples[i];
						if (!Array.isArray(tup)) continue;
						const rowId = String(tup[idIndex] ?? i);
						for (const [idxKey, rawTpl] of Object.entries(spec.fields)) {
							const elemIdx = Number(idxKey);
							if (!Number.isInteger(elemIdx) || elemIdx < 0) continue;
							const { key: pattern, optional } = normalizeFieldTemplate(rawTpl);
							const resolvedKey = expandTableFieldKey(pattern, rowId);
							if (optional && !i18n.has(resolvedKey)) continue;
							tup[elemIdx] = i18n.t(resolvedKey);
						}
					}
				}
			};
			const entry = {
				name: tableName,
				target,
				spec,
				sync
			};
			registeredTables.push(entry);
			sync();
			return {
				sync,
				unbind() {
					const idx = registeredTables.indexOf(entry);
					if (idx >= 0) registeredTables.splice(idx, 1);
				}
			};
		},
		viewTable(target, spec) {
			const tableName = spec.name ?? `view_${++tableCounter}`;
			registeredTables.push({
				name: tableName,
				target,
				spec
			});
			const wrapRow = (rowObj, rowId) => {
				const resolveProp = (prop) => {
					if (typeof prop === "string" && Object.prototype.hasOwnProperty.call(spec.fields, prop)) {
						const { key: pattern, optional } = normalizeFieldTemplate(spec.fields[prop]);
						const resolvedKey = expandTableFieldKey(pattern, rowId, rowObj);
						if (!optional || i18n.has(resolvedKey)) return i18n.t(resolvedKey);
					}
					return Reflect.get(rowObj, prop);
				};
				return new Proxy(Object.create(Object.getPrototypeOf(rowObj)), {
					get(_shell, prop) {
						return resolveProp(prop);
					},
					has(_shell, prop) {
						return typeof prop === "string" && Object.prototype.hasOwnProperty.call(spec.fields, prop) || Reflect.has(rowObj, prop);
					},
					ownKeys() {
						const keys = new Set(Reflect.ownKeys(rowObj));
						for (const f of Object.keys(spec.fields)) keys.add(f);
						return Array.from(keys);
					},
					getOwnPropertyDescriptor(_shell, prop) {
						if (typeof prop === "string" && Object.prototype.hasOwnProperty.call(spec.fields, prop) || Object.prototype.hasOwnProperty.call(rowObj, prop)) return {
							configurable: true,
							enumerable: true,
							writable: false,
							value: resolveProp(prop)
						};
					}
				});
			};
			if (spec.kind === "array" || Array.isArray(target)) {
				const arr = target;
				const idField = spec.kind === "array" ? spec.idField ?? "id" : "id";
				const rowCache = /* @__PURE__ */ new WeakMap();
				const resolveElem = (prop) => {
					if (typeof prop === "string" && /^\d+$/.test(prop)) {
						const idx = Number(prop);
						const val = arr[idx];
						if (val && typeof val === "object") {
							let cached = rowCache.get(val);
							if (!cached) {
								const rowRec = val;
								const rowId = String(rowRec[idField] ?? prop);
								cached = wrapRow(rowRec, rowId);
								rowCache.set(val, cached);
							}
							return cached;
						}
						return val;
					}
					const raw = Reflect.get(arr, prop);
					return typeof raw === "function" ? raw.bind(proxyArr) : raw;
				};
				const proxyArr = new Proxy([], {
					get(_shell, prop) {
						if (prop === "length") return arr.length;
						return resolveElem(prop);
					},
					has(_shell, prop) {
						return Reflect.has(arr, prop);
					},
					ownKeys() {
						return Reflect.ownKeys(arr);
					},
					getOwnPropertyDescriptor(_shell, prop) {
						if (prop === "length") return {
							configurable: false,
							enumerable: false,
							writable: true,
							value: arr.length
						};
						if (typeof prop === "string" && /^\d+$/.test(prop) && Number(prop) < arr.length) return {
							configurable: true,
							enumerable: true,
							writable: false,
							value: resolveElem(prop)
						};
						return Reflect.getOwnPropertyDescriptor(arr, prop);
					}
				});
				return proxyArr;
			}
			const recObj = target;
			const rowCache = /* @__PURE__ */ new Map();
			const resolveEntry = (prop) => {
				const val = Reflect.get(recObj, prop);
				if (typeof prop === "string" && val && typeof val === "object") {
					let cached = rowCache.get(prop);
					if (!cached) {
						cached = wrapRow(val, prop);
						rowCache.set(prop, cached);
					}
					return cached;
				}
				return val;
			};
			return new Proxy({}, {
				get(_shell, prop) {
					return resolveEntry(prop);
				},
				has(_shell, prop) {
					return Reflect.has(recObj, prop);
				},
				ownKeys() {
					return Reflect.ownKeys(recObj);
				},
				getOwnPropertyDescriptor(_shell, prop) {
					if (Object.prototype.hasOwnProperty.call(recObj, prop)) return {
						configurable: true,
						enumerable: true,
						writable: false,
						value: resolveEntry(prop)
					};
				}
			});
		},
		audit() {
			const locales = Array.from(catalogs.keys());
			const allKeys = /* @__PURE__ */ new Set();
			for (const map of catalogs.values()) for (const k of map.keys()) allKeys.add(k);
			const missingKeysByLocale = {};
			for (let i = 0; i < locales.length; i++) {
				const loc = locales[i];
				const map = catalogs.get(loc);
				const missing = [];
				for (const k of allKeys) if (!map.has(k)) missing.push(k);
				missing.sort();
				if (missing.length > 0) missingKeysByLocale[loc] = missing;
			}
			const extractPlaceholdersAndStaticRefs = (tpl) => {
				const vars = /* @__PURE__ */ new Set();
				const staticRefs = [];
				let i = 0;
				while (i < tpl.length) {
					const ch = tpl[i];
					if (ch === "\\") {
						i += 2;
						continue;
					}
					if (ch === "{" && tpl[i + 1] === "{") {
						i += 2;
						continue;
					}
					if (ch === "$" && tpl[i + 1] === "(") {
						const close = findMatchingDelimiter(tpl, i + 1, "(", ")");
						if (close > i + 1) {
							const inner = splitTopLevelPipes(tpl.slice(i + 2, close))[0];
							if (!inner.includes("{") && !inner.includes("$")) staticRefs.push(inner.trim());
							else {
								const sub = extractPlaceholdersAndStaticRefs(inner);
								for (const v of sub.vars) vars.add(v);
							}
							i = close + 1;
							continue;
						}
					}
					if (ch === "$" && tpl[i + 1] === "{") {
						const close = findMatchingDelimiter(tpl, i + 1, "{", "}");
						if (close > i + 1) {
							const vName = splitTopLevelPipes(tpl.slice(i + 2, close))[0];
							if (vName) vars.add(vName);
							i = close + 1;
							continue;
						}
					}
					if (ch === "{") {
						const close = findMatchingDelimiter(tpl, i, "{", "}");
						if (close > i + 1) {
							const inner = tpl.slice(i + 1, close).trim();
							const icu = parseIcuHeader(inner);
							if (icu) {
								vars.add(icu.varPath);
								const branches = parseIcuBranches(icu.branchesSrc);
								for (const branchBody of branches.values()) {
									const sub = extractPlaceholdersAndStaticRefs(branchBody);
									for (const v of sub.vars) vars.add(v);
									staticRefs.push(...sub.staticRefs);
								}
							} else {
								const vName = splitTopLevelPipes(inner)[0];
								if (/^[A-Za-z0-9_.$]+$/.test(vName)) vars.add(vName);
							}
							i = close + 1;
							continue;
						}
					}
					i++;
				}
				return {
					vars,
					staticRefs
				};
			};
			const placeholderMismatches = [];
			const brokenReferences = [];
			const cyclicSet = /* @__PURE__ */ new Set();
			const baseMap = catalogs.get(defaultLocale);
			if (baseMap) for (const [key, baseTpl] of baseMap.entries()) {
				const baseVars = Array.from(extractPlaceholdersAndStaticRefs(baseTpl).vars).sort();
				for (let l = 0; l < locales.length; l++) {
					const loc = locales[l];
					if (loc === defaultLocale) continue;
					const otherTpl = catalogs.get(loc)?.get(key);
					if (otherTpl === void 0) continue;
					const otherVars = Array.from(extractPlaceholdersAndStaticRefs(otherTpl).vars).sort();
					if (baseVars.join("\0") !== otherVars.join("\0")) placeholderMismatches.push({
						key,
						locale: loc,
						expected: baseVars,
						actual: otherVars
					});
				}
			}
			for (let l = 0; l < locales.length; l++) {
				const loc = locales[l];
				const map = catalogs.get(loc);
				const graph = /* @__PURE__ */ new Map();
				for (const [key, tpl] of map.entries()) {
					const { staticRefs } = extractPlaceholdersAndStaticRefs(tpl);
					graph.set(key, staticRefs);
					for (let r = 0; r < staticRefs.length; r++) {
						const target = staticRefs[r];
						if (!map.has(target) && !baseMap?.has(target)) brokenReferences.push({
							locale: loc,
							sourceKey: key,
							targetKey: target
						});
					}
				}
				const visiting = /* @__PURE__ */ new Set();
				const visited = /* @__PURE__ */ new Set();
				const dfs = (node, stack) => {
					if (visiting.has(node)) {
						const idx = stack.indexOf(node);
						const cyclePath = [...stack.slice(idx >= 0 ? idx : 0), node].join(" -> ");
						cyclicSet.add(`${loc}: ${cyclePath}`);
						return;
					}
					if (visited.has(node)) return;
					visiting.add(node);
					const edges = graph.get(node) ?? [];
					for (let e = 0; e < edges.length; e++) dfs(edges[e], [...stack, node]);
					visiting.delete(node);
					visited.add(node);
				};
				for (const k of graph.keys()) dfs(k, []);
			}
			const missingTableTranslations = [];
			const checkRowKey = (table, rowId, field, key, optional) => {
				if (optional) return;
				const missingLocs = [];
				for (let l = 0; l < locales.length; l++) if (!catalogs.get(locales[l])?.has(key)) missingLocs.push(locales[l]);
				if (missingLocs.length > 0) missingTableTranslations.push({
					table,
					rowId,
					field,
					key,
					missingInLocales: missingLocs
				});
			};
			for (let t = 0; t < registeredTables.length; t++) {
				const { spec, target, name } = registeredTables[t];
				if (spec.kind === "record") for (const [rowId, row] of Object.entries(target)) {
					if (!row || typeof row !== "object") continue;
					for (const [field, rawTpl] of Object.entries(spec.fields)) {
						const { key: pattern, optional } = normalizeFieldTemplate(rawTpl);
						checkRowKey(name, rowId, field, expandTableFieldKey(pattern, rowId, row), optional);
					}
				}
				else if (spec.kind === "array") {
					const idField = spec.idField ?? "id";
					const arr = target;
					for (let i = 0; i < arr.length; i++) {
						const row = arr[i];
						if (!row || typeof row !== "object") continue;
						const rowId = String(row[idField] ?? i);
						for (const [field, rawTpl] of Object.entries(spec.fields)) {
							const { key: pattern, optional } = normalizeFieldTemplate(rawTpl);
							checkRowKey(name, rowId, field, expandTableFieldKey(pattern, rowId, row), optional);
						}
					}
				} else if (spec.kind === "tuples") {
					const idIndex = spec.idIndex ?? 0;
					const tuples = target;
					for (let i = 0; i < tuples.length; i++) {
						const tup = tuples[i];
						if (!Array.isArray(tup)) continue;
						const rowId = String(tup[idIndex] ?? i);
						for (const [idxKey, rawTpl] of Object.entries(spec.fields)) {
							const { key: pattern, optional } = normalizeFieldTemplate(rawTpl);
							checkRowKey(name, rowId, `[${idxKey}]`, expandTableFieldKey(pattern, rowId), optional);
						}
					}
				}
			}
			const cyclicReferences = Array.from(cyclicSet).sort();
			return {
				ok: Object.keys(missingKeysByLocale).length === 0 && placeholderMismatches.length === 0 && brokenReferences.length === 0 && cyclicReferences.length === 0 && missingTableTranslations.length === 0,
				locales,
				missingKeysByLocale,
				placeholderMismatches,
				brokenReferences,
				cyclicReferences,
				missingTableTranslations
			};
		}
	};
	return i18n;
}
export { createI18n, drawRichTextLine, flattenLocaleCatalog, measureRichTextLine, parseLocaleDataSheet, parseRichTextTokens, resolvePluralCategory, resolvePreferredLocale, richSegmentsToPlainText };
