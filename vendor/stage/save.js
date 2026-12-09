// src/save.ts
const CRC32_TABLE = (() => {
	const table = /* @__PURE__ */ new Uint32Array(256);
	for (let i = 0; i < 256; i++) {
		let c = i;
		for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? (0xedb88320 ^ c >>> 1) >>> 0 : c >>> 1;
		table[i] = c >>> 0;
	}
	return table;
})();
const UTF8_ENCODER = new TextEncoder();
const UTF8_DECODER = new TextDecoder("utf-8", { fatal: false });
/** Compute unsigned 32-bit IEEE 802.3 CRC-32 checksum over a `Uint8Array`. */
function crc32Bytes(bytes, seed = 0) {
	let crc = (seed ^ 0xffffffff) >>> 0;
	for (let i = 0; i < bytes.length; i++) crc = (CRC32_TABLE[(crc ^ bytes[i]) & 255] ^ crc >>> 8) >>> 0;
	return (crc ^ 0xffffffff) >>> 0;
}
/** Compute unsigned 32-bit IEEE 802.3 CRC-32 checksum over a UTF-8 string. */
function crc32Text(text) {
	return crc32Bytes(UTF8_ENCODER.encode(text));
}
/** Format an unsigned 32-bit CRC integer as a lowercase 8-character hex digest (`"08af31c2"`). */
function formatCrc32Hex(crc) {
	return (crc >>> 0).toString(16).padStart(8, "0");
}
/**
* Compute a stable unsigned 32-bit FNV-1a hash from a symbolic content identifier
* (optionally scoped by `namespace`, hashed as `"${namespace}:${id}"`).
* Prevents save corruption caused by shifting integer indices when items or entities are inserted or removed.
*/
function hashContentId(id, namespace) {
	const scoped = namespace ? `${namespace}:${id}` : id;
	const bytes = UTF8_ENCODER.encode(scoped);
	let hash = 0x811c9dc5;
	for (let i = 0; i < bytes.length; i++) {
		hash ^= bytes[i];
		hash = Math.imul(hash, 16777619) >>> 0;
	}
	return hash >>> 0;
}
const B64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const B64_INV = (() => {
	const lut = (/* @__PURE__ */ new Int16Array(128)).fill(-1);
	for (let i = 0; i < 64; i++) lut[B64_ALPHABET.charCodeAt(i)] = i;
	lut["=".charCodeAt(0)] = -2;
	return lut;
})();
/** Encode a `Uint8Array` into standard RFC 4648 Base64 without Node `Buffer` or browser `btoa`. */
function encodeBase64Bytes(bytes) {
	const len = bytes.length;
	let out = "";
	let i = 0;
	for (; i + 2 < len; i += 3) {
		const n = bytes[i] << 16 | bytes[i + 1] << 8 | bytes[i + 2];
		out += B64_ALPHABET[n >>> 18 & 63] + B64_ALPHABET[n >>> 12 & 63] + B64_ALPHABET[n >>> 6 & 63] + B64_ALPHABET[n & 63];
	}
	const rem = len - i;
	if (rem === 1) {
		const n = bytes[i] << 16;
		out += B64_ALPHABET[n >>> 18 & 63] + B64_ALPHABET[n >>> 12 & 63] + "==";
	} else if (rem === 2) {
		const n = bytes[i] << 16 | bytes[i + 1] << 8;
		out += B64_ALPHABET[n >>> 18 & 63] + B64_ALPHABET[n >>> 12 & 63] + B64_ALPHABET[n >>> 6 & 63] + "=";
	}
	return out;
}
/** Decode a standard RFC 4648 Base64 string into a `Uint8Array` (throws on invalid characters or padding). */
function decodeBase64Bytes(b64) {
	const clean = b64.replace(/\s+/g, "");
	if (clean.length === 0) return /* @__PURE__ */ new Uint8Array(0);
	if (clean.length % 4 !== 0) throw new Error("decodeBase64Bytes: length must be a multiple of 4");
	const pad = clean.endsWith("==") ? 2 : clean.endsWith("=") ? 1 : 0;
	const out = new Uint8Array(clean.length * 3 / 4 - pad);
	let outIdx = 0;
	for (let i = 0; i < clean.length; i += 4) {
		const c0 = clean.charCodeAt(i);
		const c1 = clean.charCodeAt(i + 1);
		const c2 = clean.charCodeAt(i + 2);
		const c3 = clean.charCodeAt(i + 3);
		const v0 = c0 < 128 ? B64_INV[c0] : -1;
		const v1 = c1 < 128 ? B64_INV[c1] : -1;
		const v2 = c2 < 128 ? B64_INV[c2] : -1;
		const v3 = c3 < 128 ? B64_INV[c3] : -1;
		if (v0 < 0 || v1 < 0 || v2 === -1 || v3 === -1) throw new Error(`decodeBase64Bytes: invalid base64 quartet at offset ${i}`);
		if (v2 === -2 && (v3 !== -2 || i + 4 !== clean.length)) throw new Error(`decodeBase64Bytes: misplaced padding at offset ${i}`);
		if (v3 === -2 && i + 4 !== clean.length) throw new Error(`decodeBase64Bytes: misplaced padding at offset ${i}`);
		const triple = v0 << 18 | v1 << 12 | (v2 < 0 ? 0 : v2) << 6 | (v3 < 0 ? 0 : v3);
		out[outIdx++] = triple >>> 16 & 255;
		if (v2 >= 0) out[outIdx++] = triple >>> 8 & 255;
		if (v3 >= 0) out[outIdx++] = triple & 255;
	}
	return out;
}
const F64_VIEW = /* @__PURE__ */ new DataView(/* @__PURE__ */ new ArrayBuffer(8));
/**
* Format an IEEE-754 binary64 number as an exact hexadecimal floating-point literal (`0x1.921fb54442d18p+1`).
* Round-trips through `parseHexFloat` with zero ULP drift (preserving `-0`, subnormals, and extreme exponents).
*/
function formatHexFloat(value) {
	F64_VIEW.setFloat64(0, value, false);
	const bits = F64_VIEW.getBigUint64(0, false);
	const sign = bits >> 63n !== 0n ? "-" : "";
	const expBits = Number(bits >> 52n & 2047n);
	const fracBits = bits & 4503599627370495n;
	if (expBits === 2047) return fracBits !== 0n ? "NaN" : `${sign}Infinity`;
	if (expBits === 0) {
		if (fracBits === 0n) return `${sign}0x0p+0`;
		return `${sign}0x0.${fracBits.toString(16).padStart(13, "0").replace(/0+$/, "")}p-1022`;
	}
	const exp = expBits - 1023;
	const expStr = exp >= 0 ? `+${exp}` : `${exp}`;
	if (fracBits === 0n) return `${sign}0x1p${expStr}`;
	return `${sign}0x1.${fracBits.toString(16).padStart(13, "0").replace(/0+$/, "")}p${expStr}`;
}
function bitLengthBigInt(n) {
	if (n <= 0n) return 0;
	const hex = n.toString(16);
	const topNibble = parseInt(hex[0], 16);
	const leadBits = 32 - Math.clz32(topNibble);
	return (hex.length - 1) * 4 + leadBits;
}
function roundShiftRightEven(mantissa, shift) {
	if (shift <= 0) return shift === 0 ? mantissa : mantissa << BigInt(-shift);
	const s = BigInt(shift);
	const quotient = mantissa >> s;
	const half = 1n << s - 1n;
	const remainder = mantissa & (1n << s) - 1n;
	if (remainder > half || remainder === half && (quotient & 1n) === 1n) return quotient + 1n;
	return quotient;
}
const HEX_FLOAT_RE = /^([+-])?0[xX]([0-9a-fA-F]+)?(?:\.([0-9a-fA-F]*))?[pP]([+-]?\d+)$/;
/**
* Parse an IEEE-754 hexadecimal floating-point literal (`0x1.8p+2`, `-0x0.0000000000001p-1022`, `0x3.cp-4`)
* with exact IEEE-754 round-to-nearest-even semantics.
*/
function parseHexFloat(token) {
	const m = HEX_FLOAT_RE.exec(token.trim());
	if (!m) throw new Error(`parseHexFloat: invalid hex float literal "${token}"`);
	const signBit = m[1] === "-" ? 1n : 0n;
	const intHex = (m[2] ?? "").replace(/^0+/, "");
	const fracHexRaw = m[3] ?? "";
	if ((m[2] ?? "").length === 0 && fracHexRaw.length === 0) throw new Error(`parseHexFloat: missing significand digits in "${token}"`);
	const pExp = parseInt(m[4], 10);
	const combinedHex = (intHex + fracHexRaw).replace(/^0+/, "");
	if (combinedHex.length === 0) return signBit === 1n ? -0 : 0;
	const mantissa = BigInt(`0x${combinedHex}`);
	const binExp = pExp - fracHexRaw.length * 4;
	const bitLen = bitLengthBigInt(mantissa);
	let unbiasedExp = binExp + bitLen - 1;
	if (unbiasedExp > 1023) return signBit === 1n ? -1e400 : 1e400;
	if (unbiasedExp >= -1022) {
		let sig53 = roundShiftRightEven(mantissa, bitLen - 53);
		if (sig53 >= 1n << 53n) {
			sig53 >>= 1n;
			unbiasedExp += 1;
			if (unbiasedExp > 1023) return signBit === 1n ? -1e400 : 1e400;
		}
		const expBits = BigInt(unbiasedExp + 1023);
		const fracBits = sig53 & 4503599627370495n;
		F64_VIEW.setBigUint64(0, signBit << 63n | expBits << 52n | fracBits, false);
		return F64_VIEW.getFloat64(0, false);
	}
	const subSig = roundShiftRightEven(mantissa, -1074 - binExp);
	if (subSig <= 0n) return signBit === 1n ? -0 : 0;
	if (subSig >= 1n << 52n) {
		const fracBits = subSig & 4503599627370495n;
		F64_VIEW.setBigUint64(0, signBit << 63n | 1n << 52n | fracBits, false);
		return F64_VIEW.getFloat64(0, false);
	}
	F64_VIEW.setBigUint64(0, signBit << 63n | subSig, false);
	return F64_VIEW.getFloat64(0, false);
}
var DataSheetSyntaxError = class extends Error {
	line;
	column;
	constructor(message, line, column) {
		super(`DataSheet syntax error at ${line}:${column}: ${message}`);
		this.name = "DataSheetSyntaxError";
		this.line = line;
		this.column = column;
	}
};
function isWhitespaceChar(ch) {
	return ch === 32 || ch === 9 || ch === 13 || ch === 10;
}
function isDelimiterChar(ch) {
	return isWhitespaceChar(ch) || ch === 123 || ch === 125 || ch === 91 || ch === 93 || ch === 58 || ch === 44 || ch === 35 || ch === 34;
}
function decodeEscapedString(raw, line, column) {
	let out = "";
	for (let i = 0; i < raw.length; i++) {
		const c = raw[i];
		if (c !== "\\") {
			out += c;
			continue;
		}
		i++;
		if (i >= raw.length) throw new DataSheetSyntaxError("unterminated escape sequence", line, column);
		const esc = raw[i];
		switch (esc) {
			case "n":
				out += "\n";
				break;
			case "r":
				out += "\r";
				break;
			case "t":
				out += "	";
				break;
			case "\"":
				out += "\"";
				break;
			case "\\":
				out += "\\";
				break;
			case "/":
				out += "/";
				break;
			case "0":
				out += "\0";
				break;
			case "x": {
				const hex = raw.slice(i + 1, i + 3);
				if (!/^[0-9a-fA-F]{2}$/.test(hex)) throw new DataSheetSyntaxError(`invalid \\x escape "\\x${hex}"`, line, column);
				out += String.fromCharCode(parseInt(hex, 16));
				i += 2;
				break;
			}
			case "u":
				if (raw[i + 1] === "{") {
					const endBrace = raw.indexOf("}", i + 2);
					if (endBrace < 0) throw new DataSheetSyntaxError("unterminated \\u{...} escape", line, column);
					const hex = raw.slice(i + 2, endBrace);
					if (!/^[0-9a-fA-F]{1,6}$/.test(hex)) throw new DataSheetSyntaxError(`invalid \\u{${hex}} escape`, line, column);
					const cp = parseInt(hex, 16);
					if (cp > 1114111) throw new DataSheetSyntaxError(`code point out of range in \\u{${hex}}`, line, column);
					out += String.fromCodePoint(cp);
					i = endBrace;
				} else {
					const hex = raw.slice(i + 1, i + 5);
					if (!/^[0-9a-fA-F]{4}$/.test(hex)) throw new DataSheetSyntaxError(`invalid \\u escape "\\u${hex}"`, line, column);
					out += String.fromCharCode(parseInt(hex, 16));
					i += 4;
				}
				break;
			default: out += esc;
		}
	}
	return out;
}
function tokenizeDataSheet(source) {
	const tokens = [];
	const len = source.length;
	let pos = 0;
	if (len > 0 && source.charCodeAt(0) === 65279) pos = 1;
	let line = 1;
	let col = 1;
	let lineIndent = 0;
	let seenNonSpaceOnLine = false;
	while (pos < len) {
		const ch = source.charCodeAt(pos);
		if (ch === 10) {
			pos++;
			line++;
			col = 1;
			lineIndent = 0;
			seenNonSpaceOnLine = false;
			continue;
		}
		if (ch === 13) {
			pos++;
			continue;
		}
		if (ch === 32 || ch === 9) {
			const step = ch === 9 ? 2 : 1;
			if (!seenNonSpaceOnLine) lineIndent += step;
			pos++;
			col += step;
			continue;
		}
		if (ch === 35) {
			while (pos < len && source.charCodeAt(pos) !== 10) pos++;
			continue;
		}
		if (!seenNonSpaceOnLine) seenNonSpaceOnLine = true;
		const tokLine = line;
		const tokCol = col;
		const tokIndent = lineIndent;
		if (ch === 123) {
			tokens.push({
				kind: "LBRACE",
				value: "{",
				line: tokLine,
				column: tokCol,
				lineIndent: tokIndent
			});
			pos++;
			col++;
			continue;
		}
		if (ch === 125) {
			tokens.push({
				kind: "RBRACE",
				value: "}",
				line: tokLine,
				column: tokCol,
				lineIndent: tokIndent
			});
			pos++;
			col++;
			continue;
		}
		if (ch === 91) {
			tokens.push({
				kind: "LBRACKET",
				value: "[",
				line: tokLine,
				column: tokCol,
				lineIndent: tokIndent
			});
			pos++;
			col++;
			continue;
		}
		if (ch === 93) {
			tokens.push({
				kind: "RBRACKET",
				value: "]",
				line: tokLine,
				column: tokCol,
				lineIndent: tokIndent
			});
			pos++;
			col++;
			continue;
		}
		if (ch === 58) {
			tokens.push({
				kind: "COLON",
				value: ":",
				line: tokLine,
				column: tokCol,
				lineIndent: tokIndent
			});
			pos++;
			col++;
			continue;
		}
		if (ch === 44) {
			tokens.push({
				kind: "COMMA",
				value: ",",
				line: tokLine,
				column: tokCol,
				lineIndent: tokIndent
			});
			pos++;
			col++;
			continue;
		}
		if (ch === 64 && source.startsWith("@b64\"", pos)) {
			pos += 5;
			col += 5;
			const start = pos;
			while (pos < len && source.charCodeAt(pos) !== 34) {
				if (source.charCodeAt(pos) === 10) {
					line++;
					col = 1;
				} else col++;
				pos++;
			}
			if (pos >= len) throw new DataSheetSyntaxError("unterminated @b64\"...\" literal", tokLine, tokCol);
			const b64Body = source.slice(start, pos);
			pos++;
			col++;
			tokens.push({
				kind: "BYTES",
				value: b64Body,
				line: tokLine,
				column: tokCol,
				lineIndent: tokIndent
			});
			continue;
		}
		if (ch === 34) {
			if (source.startsWith("\"\"\"", pos)) {
				pos += 3;
				col += 3;
				if (source[pos] === "\r") pos++;
				if (source[pos] === "\n") {
					pos++;
					line++;
					col = 1;
				}
				const start = pos;
				while (pos < len && !source.startsWith("\"\"\"", pos)) {
					if (source.charCodeAt(pos) === 10) {
						line++;
						col = 1;
					} else col++;
					pos++;
				}
				if (pos >= len) throw new DataSheetSyntaxError("unterminated triple-quoted \"\"\" string", tokLine, tokCol);
				const body = source.slice(start, pos).replace(/\r\n/g, "\n");
				pos += 3;
				col += 3;
				tokens.push({
					kind: "STRING",
					value: body,
					line: tokLine,
					column: tokCol,
					lineIndent: tokIndent
				});
				continue;
			}
			pos++;
			col++;
			let raw = "";
			let closed = false;
			while (pos < len) {
				const c = source.charCodeAt(pos);
				if (c === 10 || c === 13) throw new DataSheetSyntaxError("unterminated string literal before end of line", tokLine, tokCol);
				if (c === 92) {
					if (pos + 1 >= len) throw new DataSheetSyntaxError("unterminated escape in string literal", tokLine, tokCol);
					raw += source[pos] + source[pos + 1];
					pos += 2;
					col += 2;
					continue;
				}
				if (c === 34) {
					pos++;
					col++;
					closed = true;
					break;
				}
				raw += source[pos];
				pos++;
				col++;
			}
			if (!closed) throw new DataSheetSyntaxError("unterminated string literal", tokLine, tokCol);
			const decoded = decodeEscapedString(raw, tokLine, tokCol);
			tokens.push({
				kind: "STRING",
				value: decoded,
				line: tokLine,
				column: tokCol,
				lineIndent: tokIndent
			});
			continue;
		}
		const start = pos;
		while (pos < len && !isDelimiterChar(source.charCodeAt(pos))) {
			pos++;
			col++;
		}
		const word = source.slice(start, pos);
		if (word === "---") tokens.push({
			kind: "SECTION",
			value: word,
			line: tokLine,
			column: tokCol,
			lineIndent: tokIndent
		});
		else if (word === "-") tokens.push({
			kind: "DASH",
			value: word,
			line: tokLine,
			column: tokCol,
			lineIndent: tokIndent
		});
		else if (word.length > 1 && word[0] === "&") tokens.push({
			kind: "ANCHOR",
			value: word.slice(1),
			line: tokLine,
			column: tokCol,
			lineIndent: tokIndent
		});
		else if (word.length > 1 && word[0] === "*") tokens.push({
			kind: "REF",
			value: word.slice(1),
			line: tokLine,
			column: tokCol,
			lineIndent: tokIndent
		});
		else tokens.push({
			kind: "WORD",
			value: word,
			line: tokLine,
			column: tokCol,
			lineIndent: tokIndent
		});
	}
	tokens.push({
		kind: "EOF",
		value: "",
		line,
		column: col,
		lineIndent: 0
	});
	return tokens;
}
const HEX_INT_RE = /^([+-])?0[xX]([0-9a-fA-F][0-9a-fA-F_]*)$/;
const DEC_NUM_RE = /^[+-]?(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?\d[\d_]*)?$/;
function coerceDataSheetWord(word, booleanAliases) {
	if (word === "true") return true;
	if (word === "false") return false;
	if (booleanAliases) {
		if (word === "yes" || word === "on") return true;
		if (word === "no" || word === "off") return false;
	}
	if (word === "null" || word === "nil") return null;
	if (word === "Infinity" || word === "+Infinity") return 1e400;
	if (word === "-Infinity") return -1e400;
	if (word === "NaN") return NaN;
	if (HEX_FLOAT_RE.test(word)) return parseHexFloat(word);
	const hexIntMatch = HEX_INT_RE.exec(word);
	if (hexIntMatch) {
		const cleanHex = hexIntMatch[2].replace(/_/g, "");
		const big = BigInt(`0x${cleanHex}`);
		const signed = hexIntMatch[1] === "-" ? -big : big;
		const asNum = Number(signed);
		if (Number.isSafeInteger(asNum)) return asNum;
		return word;
	}
	if (DEC_NUM_RE.test(word)) {
		const cleanDec = word.replace(/_/g, "");
		if (/^[+-]?0\d+$/.test(cleanDec)) return word;
		const n = Number(cleanDec);
		if (!Number.isNaN(n)) return n;
	}
	return word;
}
var DataSheetParser = class {
	tokens;
	idx = 0;
	booleanAliases;
	anchors = /* @__PURE__ */ new Map();
	constructor(tokens, opts) {
		this.tokens = tokens;
		this.booleanAliases = opts.booleanAliases ?? true;
	}
	peek(offset = 0) {
		const i = this.idx + offset;
		return i < this.tokens.length ? this.tokens[i] : this.tokens[this.tokens.length - 1];
	}
	next() {
		const tok = this.peek();
		if (tok.kind !== "EOF") this.idx++;
		return tok;
	}
	isKeyStartAt(offset = 0) {
		const k = this.peek(offset);
		const c = this.peek(offset + 1);
		return (k.kind === "WORD" || k.kind === "STRING") && c.kind === "COLON" && k.line === c.line;
	}
	parseDocument() {
		if (this.peek().kind === "EOF") return {};
		const value = this.parseBlock(0);
		const trailing = this.peek();
		if (trailing.kind !== "EOF") throw new DataSheetSyntaxError(`unexpected token "${trailing.value || trailing.kind}"`, trailing.line, trailing.column);
		return value;
	}
	registerAnchor(id, val, tok) {
		if (!id) return;
		if (this.anchors.has(id)) throw new DataSheetSyntaxError(`duplicate anchor "&${id}"`, tok.line, tok.column);
		this.anchors.set(id, val);
	}
	parseInlineValue() {
		let anchorId = null;
		let anchorTok = this.peek();
		if (anchorTok.kind === "ANCHOR") anchorId = this.next().value;
		const tok = this.peek();
		if (tok.kind === "REF") {
			this.next();
			if (!this.anchors.has(tok.value)) throw new DataSheetSyntaxError(`unresolved reference "*${tok.value}"`, tok.line, tok.column);
			const resolved = this.anchors.get(tok.value);
			this.registerAnchor(anchorId, resolved, anchorTok);
			return resolved;
		}
		if (tok.kind === "LBRACE") {
			const map = {};
			this.registerAnchor(anchorId, map, anchorTok);
			this.parseBraceMapInto(map);
			return map;
		}
		if (tok.kind === "LBRACKET") {
			const list = [];
			this.registerAnchor(anchorId, list, anchorTok);
			this.parseBracketListInto(list);
			return list;
		}
		if (tok.kind === "STRING") {
			this.next();
			this.registerAnchor(anchorId, tok.value, anchorTok);
			return tok.value;
		}
		if (tok.kind === "BYTES") {
			this.next();
			let decoded;
			try {
				decoded = decodeBase64Bytes(tok.value);
			} catch (err) {
				throw new DataSheetSyntaxError(err instanceof Error ? err.message : "invalid base64 payload", tok.line, tok.column);
			}
			this.registerAnchor(anchorId, decoded, anchorTok);
			return decoded;
		}
		if (tok.kind === "WORD") {
			this.next();
			const scalar = coerceDataSheetWord(tok.value, this.booleanAliases);
			this.registerAnchor(anchorId, scalar, anchorTok);
			return scalar;
		}
		throw new DataSheetSyntaxError(`expected value but found "${tok.value || tok.kind}"`, tok.line, tok.column);
	}
	parseBraceMapInto(out) {
		const open = this.next();
		while (this.peek().kind !== "RBRACE") {
			if (this.peek().kind === "EOF") throw new DataSheetSyntaxError("unclosed \"{\" map", open.line, open.column);
			if (this.peek().kind === "COMMA") {
				this.next();
				continue;
			}
			const keyTok = this.peek();
			if (keyTok.kind !== "WORD" && keyTok.kind !== "STRING") throw new DataSheetSyntaxError(`expected map key inside "{...}" but found "${keyTok.value || keyTok.kind}"`, keyTok.line, keyTok.column);
			this.next();
			const colon = this.peek();
			if (colon.kind !== "COLON") throw new DataSheetSyntaxError(`expected ":" after map key "${keyTok.value}"`, colon.line, colon.column);
			this.next();
			out[keyTok.value] = this.parseInlineValue();
			if (this.peek().kind === "COMMA") this.next();
		}
		this.next();
	}
	parseBracketListInto(out) {
		const open = this.next();
		while (this.peek().kind !== "RBRACKET") {
			if (this.peek().kind === "EOF") throw new DataSheetSyntaxError("unclosed \"[\" list", open.line, open.column);
			if (this.peek().kind === "COMMA") {
				this.next();
				continue;
			}
			out.push(this.parseInlineValue());
			if (this.peek().kind === "COMMA") this.next();
		}
		this.next();
	}
	isBlockBoundary(minIndent, stopAtSectionIndent) {
		const tok = this.peek();
		if (tok.kind === "EOF" || tok.kind === "RBRACE" || tok.kind === "RBRACKET") return true;
		if (tok.lineIndent < minIndent) return true;
		if (stopAtSectionIndent !== void 0 && tok.kind === "SECTION" && tok.lineIndent === stopAtSectionIndent) return true;
		return false;
	}
	parseBlock(minIndent, preAnchorId = null, preAnchorTok) {
		const first = this.peek();
		if (first.kind === "EOF") return null;
		const baseIndent = first.lineIndent;
		if (first.kind === "SECTION") {
			const sections = [];
			if (preAnchorId && preAnchorTok) this.registerAnchor(preAnchorId, sections, preAnchorTok);
			while (this.peek().kind === "SECTION" && this.peek().lineIndent === baseIndent) {
				const secTok = this.next();
				if (this.peek().kind === "EOF" || this.peek().lineIndent < baseIndent || this.peek().kind === "SECTION" && this.peek().lineIndent === baseIndent) {
					sections.push({});
					continue;
				}
				let secAnchor = null;
				let secAnchorTok;
				if (this.peek().kind === "ANCHOR" && this.peek().line === secTok.line) {
					secAnchorTok = this.peek();
					secAnchor = this.next().value;
				}
				sections.push(this.parseBlockNoOuterSection(baseIndent, baseIndent, secAnchor, secAnchorTok));
			}
			return sections;
		}
		const firstItem = this.parseBlockNoOuterSection(minIndent, baseIndent, preAnchorId, preAnchorTok);
		if (this.peek().kind === "SECTION" && this.peek().lineIndent === baseIndent) {
			const sections = [firstItem];
			while (this.peek().kind === "SECTION" && this.peek().lineIndent === baseIndent) {
				this.next();
				if (this.peek().kind === "EOF" || this.peek().lineIndent < baseIndent || this.peek().kind === "SECTION" && this.peek().lineIndent === baseIndent) {
					sections.push({});
					continue;
				}
				sections.push(this.parseBlockNoOuterSection(baseIndent, baseIndent));
			}
			return sections;
		}
		return firstItem;
	}
	parseBlockNoOuterSection(minIndent, stopSectionIndent, preAnchorId = null, preAnchorTok) {
		const first = this.peek();
		const baseIndent = first.lineIndent;
		if (baseIndent < minIndent) return null;
		if (first.kind === "DASH") {
			const list = [];
			if (preAnchorId && preAnchorTok) this.registerAnchor(preAnchorId, list, preAnchorTok);
			while (!this.isBlockBoundary(baseIndent, stopSectionIndent) && this.peek().kind === "DASH" && this.peek().lineIndent === baseIndent) {
				const dash = this.next();
				const childMinIndent = baseIndent + 1;
				let itemAnchor = null;
				let itemAnchorTok;
				if (this.peek().kind === "ANCHOR" && this.peek().line === dash.line) {
					itemAnchorTok = this.peek();
					itemAnchor = this.next().value;
				}
				if (this.peek().line === dash.line) {
					if (this.isKeyStartAt(0)) {
						const inlineKeyIndent = Math.max(childMinIndent, this.peek().column - 1);
						list.push(this.parseIndentedMap(inlineKeyIndent, stopSectionIndent, dash.line, itemAnchor, itemAnchorTok));
					} else {
						const lineItems = this.collectInlineLineValues(dash.line, itemAnchor, itemAnchorTok);
						list.push(lineItems);
					}
				} else if (!this.isBlockBoundary(childMinIndent, stopSectionIndent)) list.push(this.parseBlock(childMinIndent, itemAnchor, itemAnchorTok));
				else list.push(null);
			}
			return list;
		}
		if (this.isKeyStartAt(0)) return this.parseIndentedMap(baseIndent, stopSectionIndent, void 0, preAnchorId, preAnchorTok);
		const values = [];
		let registeredPreAnchor = false;
		while (!this.isBlockBoundary(baseIndent, stopSectionIndent)) {
			if (this.peek().kind === "COMMA") {
				this.next();
				continue;
			}
			if (this.isKeyStartAt(0)) break;
			if (!registeredPreAnchor && preAnchorId && preAnchorTok && this.peek().kind !== "ANCHOR") {
				const tok = this.peek();
				if (tok.kind === "LBRACE" || tok.kind === "LBRACKET") {
					const single = tok.kind === "LBRACE" ? (() => {
						const m = {};
						this.registerAnchor(preAnchorId, m, preAnchorTok);
						this.parseBraceMapInto(m);
						return m;
					})() : (() => {
						const l = [];
						this.registerAnchor(preAnchorId, l, preAnchorTok);
						this.parseBracketListInto(l);
						return l;
					})();
					registeredPreAnchor = true;
					values.push(single);
					continue;
				}
			}
			values.push(this.parseInlineValue());
		}
		if (values.length === 1) {
			if (!registeredPreAnchor && preAnchorId && preAnchorTok) this.registerAnchor(preAnchorId, values[0], preAnchorTok);
			return values[0];
		}
		if (!registeredPreAnchor && preAnchorId && preAnchorTok) this.registerAnchor(preAnchorId, values, preAnchorTok);
		return values;
	}
	collectInlineLineValues(line, preAnchorId, preAnchorTok) {
		const lineVals = [];
		while (this.peek().kind !== "EOF" && this.peek().kind !== "RBRACE" && this.peek().kind !== "RBRACKET" && this.peek().line === line) {
			if (this.peek().kind === "COMMA") {
				this.next();
				continue;
			}
			lineVals.push(this.parseInlineValue());
		}
		const res = lineVals.length === 1 ? lineVals[0] : lineVals;
		if (preAnchorId && preAnchorTok) this.registerAnchor(preAnchorId, res, preAnchorTok);
		return res;
	}
	parseIndentedMap(mapIndent, stopSectionIndent, firstEntrySameLine, preAnchorId = null, preAnchorTok) {
		const map = {};
		if (preAnchorId && preAnchorTok) this.registerAnchor(preAnchorId, map, preAnchorTok);
		let isFirst = firstEntrySameLine !== void 0;
		while (true) {
			if (!isFirst && this.isBlockBoundary(mapIndent, stopSectionIndent)) break;
			const keyTok = this.peek();
			if (!isFirst && keyTok.lineIndent !== mapIndent) {
				if (keyTok.lineIndent < mapIndent) break;
				throw new DataSheetSyntaxError(`unexpected indentation (${keyTok.lineIndent} vs expected ${mapIndent}) before "${keyTok.value || keyTok.kind}"`, keyTok.line, keyTok.column);
			}
			if (!this.isKeyStartAt(0)) {
				if (isFirst) break;
				throw new DataSheetSyntaxError(`expected "key : value" entry in map block, found "${keyTok.value || keyTok.kind}"`, keyTok.line, keyTok.column);
			}
			isFirst = false;
			this.next();
			const colonTok = this.next();
			let valAnchor = null;
			let valAnchorTok;
			if (this.peek().kind === "ANCHOR" && this.peek().line === colonTok.line && this.peek(1).line !== colonTok.line) {
				valAnchorTok = this.peek();
				valAnchor = this.next().value;
			}
			if (this.peek().kind !== "EOF" && this.peek().line === colonTok.line) map[keyTok.value] = this.collectInlineLineValues(colonTok.line, valAnchor, valAnchorTok);
			else {
				const nextTok = this.peek();
				const minChildIndent = firstEntrySameLine !== void 0 ? mapIndent : mapIndent + 1;
				if (nextTok.kind !== "EOF" && nextTok.lineIndent >= minChildIndent && !(nextTok.kind === "SECTION" && nextTok.lineIndent === stopSectionIndent) && (nextTok.lineIndent > mapIndent || firstEntrySameLine !== void 0)) map[keyTok.value] = this.parseBlock(nextTok.lineIndent, valAnchor, valAnchorTok);
				else {
					map[keyTok.value] = null;
					if (valAnchor && valAnchorTok) this.registerAnchor(valAnchor, null, valAnchorTok);
				}
			}
			firstEntrySameLine = void 0;
		}
		return map;
	}
};
/**
* Parse a structured `DataSheet` text document into plain JS maps, arrays, scalars, `Uint8Array` blobs,
* and resolved `&id` / `*id` object graphs in a single lexer + recursive-descent pass.
*/
function parseDataSheet(source, options = {}) {
	return new DataSheetParser(tokenizeDataSheet(source), options).parseDocument();
}
const SAFE_KEY_RE = /^[A-Za-z_][A-Za-z0-9_./-]*$/;
function escapeQuotedString(s) {
	let out = "\"";
	for (let i = 0; i < s.length; i++) {
		const code = s.charCodeAt(i);
		switch (code) {
			case 34:
				out += "\\\"";
				break;
			case 92:
				out += "\\\\";
				break;
			case 10:
				out += "\\n";
				break;
			case 13:
				out += "\\r";
				break;
			case 9:
				out += "\\t";
				break;
			case 0:
				out += "\\0";
				break;
			default: if (code < 32) out += `\\x${code.toString(16).padStart(2, "0")}`;
			else out += s[i];
		}
	}
	return out + "\"";
}
function formatKey(key) {
	return SAFE_KEY_RE.test(key) && key !== "---" ? key : escapeQuotedString(key);
}
function formatNumberScalar(n, exactFloats) {
	if (Object.is(n, -0)) return exactFloats ? "-0x0p+0" : "-0";
	if (!Number.isFinite(n)) return Number.isNaN(n) ? "NaN" : n > 0 ? "Infinity" : "-Infinity";
	if (Number.isSafeInteger(n)) return String(n);
	return exactFloats ? formatHexFloat(n) : String(n);
}
function isSimpleInlineScalar(v) {
	return v === null || typeof v === "boolean" || typeof v === "number" || typeof v === "string" && v.length <= 48 && !v.includes("\n") || v instanceof Uint8Array;
}
/**
* Serialize a plain JS value (or DAG / cyclic object graph) into deterministic, diff-friendly `DataSheet` text.
*/
function formatDataSheet(value, options = {}) {
	const indentStep = Math.max(1, options.indent ?? 2);
	const canonicalKeys = options.canonicalKeys ?? true;
	const exactFloats = options.exactFloats ?? false;
	const preserveSharedRefs = options.preserveSharedRefs ?? true;
	const visitCounts = /* @__PURE__ */ new Map();
	const anchorIds = /* @__PURE__ */ new Map();
	if (preserveSharedRefs) {
		const scan = (node, active = /* @__PURE__ */ new Set()) => {
			if (node === null || typeof node !== "object" || node instanceof Uint8Array) return;
			const prev = visitCounts.get(node) ?? 0;
			visitCounts.set(node, prev + 1);
			if (prev >= 1 || active.has(node)) return;
			active.add(node);
			if (Array.isArray(node)) for (let i = 0; i < node.length; i++) scan(node[i], active);
			else {
				const rec = node;
				const keys = canonicalKeys ? Object.keys(rec).sort() : Object.keys(rec);
				for (let i = 0; i < keys.length; i++) {
					const child = rec[keys[i]];
					if (child !== void 0) scan(child, active);
				}
			}
			active.delete(node);
		};
		scan(value);
		let nextId = 1;
		for (const [obj, count] of visitCounts.entries()) if (count > 1) anchorIds.set(obj, String(nextId++));
	}
	const emittedAnchors = /* @__PURE__ */ new Set();
	const emitInline = (node) => {
		if (node === null || node === void 0) return "null";
		if (typeof node === "boolean") return node ? "true" : "false";
		if (typeof node === "number") return formatNumberScalar(node, exactFloats);
		if (typeof node === "string") return escapeQuotedString(node);
		if (node instanceof Uint8Array) return `@b64"${encodeBase64Bytes(node)}"`;
		const id = anchorIds.get(node);
		if (id) {
			if (emittedAnchors.has(node)) return `*${id}`;
			emittedAnchors.add(node);
		}
		const prefix = id ? `&${id} ` : "";
		if (Array.isArray(node)) {
			if (node.length === 0) return `${prefix}[]`;
			return `${prefix}[ ${node.map((item) => emitInline(item)).join(", ")} ]`;
		}
		const rec = node;
		const rawKeys = Object.keys(rec).filter((k) => rec[k] !== void 0);
		const keys = canonicalKeys ? rawKeys.sort() : rawKeys;
		if (keys.length === 0) return `${prefix}{}`;
		return `${prefix}{ ${keys.map((k) => `${formatKey(k)} : ${emitInline(rec[k])}`).join(", ")} }`;
	};
	const canEmitShortArrayInline = (arr) => {
		if (arr.length === 0) return true;
		if (arr.length > 8) return false;
		let approxChars = 4;
		for (let i = 0; i < arr.length; i++) {
			const el = arr[i];
			if (!isSimpleInlineScalar(el)) return false;
			approxChars += typeof el === "string" ? el.length + 4 : 10;
			if (approxChars > 76) return false;
		}
		return true;
	};
	const emitBlock = (node, depth) => {
		const pad = " ".repeat(depth * indentStep);
		if (node === null || node === void 0 || typeof node !== "object" || node instanceof Uint8Array) return `${pad}${emitInline(node)}`;
		const id = anchorIds.get(node);
		if (id) {
			if (emittedAnchors.has(node)) return `${pad}*${id}`;
			emittedAnchors.add(node);
			if (Array.isArray(node) && canEmitShortArrayInline(node)) {
				const parts = node.map((item) => emitInline(item));
				return `${pad}&${id} ${node.length === 0 ? "[]" : `[ ${parts.join(", ")} ]`}`;
			}
			if (!Array.isArray(node) && Object.keys(node).length === 0) return `${pad}&${id} {}`;
			emittedAnchors.delete(node);
			return `${pad}${emitInline(node)}`;
		}
		if (Array.isArray(node)) {
			if (canEmitShortArrayInline(node)) return `${pad}${emitInline(node)}`;
			const lines = [];
			for (let i = 0; i < node.length; i++) {
				const item = node[i];
				const itemAnchor = item !== null && typeof item === "object" ? anchorIds.get(item) : void 0;
				if (isSimpleInlineScalar(item) || itemAnchor !== void 0 || Array.isArray(item) && canEmitShortArrayInline(item) || item !== null && typeof item === "object" && !Array.isArray(item) && Object.keys(item).length === 0) lines.push(`${pad}- ${emitInline(item)}`);
				else {
					lines.push(`${pad}-`);
					lines.push(emitBlock(item, depth + 1));
				}
			}
			return lines.join("\n");
		}
		const rec = node;
		const rawKeys = Object.keys(rec).filter((k) => rec[k] !== void 0);
		const keys = canonicalKeys ? rawKeys.sort() : rawKeys;
		if (keys.length === 0) return `${pad}{}`;
		const lines = [];
		for (let i = 0; i < keys.length; i++) {
			const k = keys[i];
			const v = rec[k];
			const keyStr = formatKey(k);
			const childAnchor = v !== null && typeof v === "object" ? anchorIds.get(v) : void 0;
			if (isSimpleInlineScalar(v) || childAnchor !== void 0 || Array.isArray(v) && canEmitShortArrayInline(v) || v !== null && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length === 0) lines.push(`${pad}${keyStr} : ${emitInline(v)}`);
			else {
				lines.push(`${pad}${keyStr} :`);
				lines.push(emitBlock(v, depth + 1));
			}
		}
		return lines.join("\n");
	};
	const headerLines = (options.headerComments ?? []).map((c) => `# ${c}`);
	const body = emitBlock(value, 0);
	return headerLines.length > 0 ? `${headerLines.join("\n")}\n${body}\n` : `${body}\n`;
}
/**
* Create a multi-hop content ID remapper for migrating renamed or retired item, structure, recipe,
* and entity identifiers across game updates without invalidating player saves.
*/
function createIdRemapper(aliases) {
	return {
		resolve(namespace, id) {
			const table = aliases[namespace];
			if (!table) return id;
			let cur = id;
			const visited = /* @__PURE__ */ new Set();
			while (cur !== null && Object.prototype.hasOwnProperty.call(table, cur)) {
				if (visited.has(cur)) throw new Error(`createIdRemapper: alias cycle detected in namespace "${namespace}" at "${cur}"`);
				visited.add(cur);
				cur = table[cur];
			}
			return cur;
		},
		hash(namespace, id) {
			const resolved = this.resolve(namespace, id);
			return resolved === null ? null : hashContentId(resolved, namespace);
		}
	};
}
function remapInventorySlots(slots, remapper) {
	return slots.map((slot) => {
		if (!slot || slot.count <= 0) return null;
		const nextId = remapper.resolve("item", slot.itemId);
		if (nextId === null) return null;
		return {
			...slot,
			itemId: nextId
		};
	});
}
function remapWorkstationJobs(jobs, remapper) {
	const out = [];
	for (let i = 0; i < jobs.length; i++) {
		const job = jobs[i];
		const nextRecipe = remapper.resolve("recipe", job.recipeId);
		if (nextRecipe === null) continue;
		out.push({
			...job,
			recipeId: nextRecipe
		});
	}
	return out;
}
/**
* Non-destructively upgrade a `WorldDeltaSnapshot` (`@holtjs/stage/world`) through a `ContentIdRemapper`,
* rewriting renamed `item`, `recipe`, and `entityKind` identifiers and stripping retired (`null`) entries.
*/
function remapWorldDeltaIds(snapshot, remapper) {
	const mapper = typeof remapper.resolve === "function" ? remapper : createIdRemapper(remapper);
	const entities = [];
	for (let i = 0; i < snapshot.spawnedOrModifiedEntities.length; i++) {
		const ent = snapshot.spawnedOrModifiedEntities[i];
		const nextKind = mapper.resolve("entityKind", ent.kind);
		if (nextKind === null) continue;
		entities.push({
			...ent,
			kind: nextKind,
			state: ent.state ? { ...ent.state } : void 0
		});
	}
	const workstations = snapshot.workstations.map((ws) => {
		const nextWsKind = mapper.resolve("workstationKind", ws.kind) ?? ws.kind;
		return {
			...ws,
			kind: nextWsKind,
			queue: remapWorkstationJobs(ws.queue, mapper),
			inputSlots: remapInventorySlots(ws.inputSlots, mapper),
			fuelSlots: remapInventorySlots(ws.fuelSlots, mapper),
			outputSlots: remapInventorySlots(ws.outputSlots, mapper)
		};
	});
	return {
		...snapshot,
		tileDeltas: snapshot.tileDeltas.map((t) => ({ ...t })),
		removedSeedEntityIds: [...snapshot.removedSeedEntityIds],
		spawnedOrModifiedEntities: entities,
		workstations,
		playerInventory: snapshot.playerInventory ? remapInventorySlots(snapshot.playerInventory, mapper) : void 0
	};
}
const SAVE_FORMAT_TAG = "stage-save";
const BINARY_MAGIC_0 = 83;
const BINARY_MAGIC_1 = 84;
const BINARY_MAGIC_2 = 71;
const BINARY_MAGIC_3 = 66;
const BINARY_WIRE_V1 = 1;
function canonicalJsonStringify(val) {
	if (val === null || val === void 0 || typeof val !== "object") return JSON.stringify(val);
	if (val instanceof Uint8Array) return JSON.stringify({ __b64: encodeBase64Bytes(val) });
	if (Array.isArray(val)) return `[${val.map((item) => canonicalJsonStringify(item)).join(",")}]`;
	const rec = val;
	return `{${Object.keys(rec).filter((k) => rec[k] !== void 0).sort().map((k) => `${JSON.stringify(k)}:${canonicalJsonStringify(rec[k])}`).join(",")}}`;
}
function reviveJsonBytes(val) {
	if (val === null || typeof val !== "object") return val;
	if (Array.isArray(val)) return val.map(reviveJsonBytes);
	const rec = val;
	if (Object.keys(rec).length === 1 && typeof rec.__b64 === "string") return decodeBase64Bytes(rec.__b64);
	const out = {};
	for (const [k, v] of Object.entries(rec)) out[k] = reviveJsonBytes(v);
	return out;
}
function computeEnvelopeChecksum(game, version, summary, rawPayload) {
	const summaryCanon = canonicalJsonStringify(summary ?? {});
	const crcPrefix = crc32Bytes(UTF8_ENCODER.encode(`${game}\0${version}\0${summaryCanon}\0`), 0);
	const payloadBytes = typeof rawPayload === "string" ? UTF8_ENCODER.encode(rawPayload) : rawPayload;
	let crc = (crcPrefix ^ 0xffffffff) >>> 0;
	for (let i = 0; i < payloadBytes.length; i++) crc = (CRC32_TABLE[(crc ^ payloadBytes[i]) & 255] ^ crc >>> 8) >>> 0;
	return formatCrc32Hex((crc ^ 0xffffffff) >>> 0);
}
function splitDataSheetEnvelopeSections(source) {
	const normalized = source.replace(/\r\n/g, "\n");
	const firstMatch = /^(?:\s*#[^\n]*\n|\s*\n)*---\s*(?:#[^\n]*)?\n/.exec(normalized);
	if (!firstMatch) return null;
	const afterFirst = firstMatch[0].length;
	const secondRe = /\n---\s*(?:#[^\n]*)?\n/g;
	secondRe.lastIndex = afterFirst - 1;
	const secondMatch = secondRe.exec(normalized);
	if (!secondMatch) return null;
	return {
		headerSection: normalized.slice(afterFirst, secondMatch.index),
		payloadSection: normalized.slice(secondMatch.index + secondMatch[0].length)
	};
}
/**
* Define a versioned, checksum-verified savegame codec supporting human-readable `DataSheet` text,
* canonical JSON, and compact binary (`STGB`) envelopes, O(header) slot inspection, sequential `v1 -> vN`
* schema migrations, and content ID alias remapping.
*/
function defineSaveCodec(spec) {
	if (!spec.gameId || typeof spec.gameId !== "string") throw new Error("defineSaveCodec: gameId must be a non-empty string");
	if (!Number.isInteger(spec.currentVersion) || spec.currentVersion < 1) throw new Error("defineSaveCodec: currentVersion must be an integer >= 1");
	const maxBytes = spec.maxBytes ?? 4194304;
	const defaultWireFormat = spec.wireFormat ?? "datasheet";
	const defaultExactFloats = spec.exactFloats ?? false;
	const migrations = spec.migrations ?? {};
	const remapper = createIdRemapper(spec.idAliases ?? {});
	let inferredMinVersion = spec.currentVersion;
	while (inferredMinVersion > 1 && typeof migrations[inferredMinVersion - 1] === "function") inferredMinVersion--;
	const minVersion = spec.minVersion ?? inferredMinVersion;
	const validateHeaderObj = (rawHeader, wireFormat) => {
		if (!rawHeader || typeof rawHeader !== "object" || Array.isArray(rawHeader)) return {
			ok: false,
			code: "not_a_save",
			message: "Document root is not a save envelope object."
		};
		const h = rawHeader;
		if (h.format !== SAVE_FORMAT_TAG) return {
			ok: false,
			code: "not_a_save",
			message: "Document does not carry the stage-save format tag."
		};
		if (typeof h.game !== "string" || h.game !== spec.gameId) return {
			ok: false,
			code: "wrong_game",
			message: `Save belongs to "${String(h.game ?? "unknown")}", expected "${spec.gameId}".`,
			foundGame: typeof h.game === "string" ? h.game : void 0
		};
		if (typeof h.version !== "number" || !Number.isInteger(h.version) || h.version < 1) return {
			ok: false,
			code: "unsupported_version",
			message: `Invalid save schema version "${String(h.version)}".`
		};
		if (h.version > spec.currentVersion) return {
			ok: false,
			code: "newer_version",
			message: `Save version ${h.version} is newer than supported version ${spec.currentVersion}.`,
			foundVersion: h.version
		};
		if (h.version < minVersion) return {
			ok: false,
			code: "unsupported_version",
			message: `Save version ${h.version} is older than minimum supported version ${minVersion}.`,
			foundVersion: h.version
		};
		for (let v = h.version; v < spec.currentVersion; v++) if (typeof migrations[v] !== "function") return {
			ok: false,
			code: "unsupported_version",
			message: `Missing migration step from version ${v} to ${v + 1}.`,
			foundVersion: h.version
		};
		if (typeof h.checksum !== "string" || !/^[0-9a-fA-F]{8}$/.test(h.checksum)) return {
			ok: false,
			code: "not_a_save",
			message: "Save envelope is missing a valid 8-hex-digit CRC-32 checksum."
		};
		const savedAt = typeof h.savedAt === "string" ? h.savedAt : (/* @__PURE__ */ new Date(0)).toISOString();
		const rawSummary = h.summary && typeof h.summary === "object" && !Array.isArray(h.summary) ? h.summary : {};
		return {
			ok: true,
			header: Object.freeze({
				format: SAVE_FORMAT_TAG,
				wireFormat,
				game: h.game,
				version: h.version,
				savedAt,
				checksum: h.checksum.toLowerCase()
			}),
			summary: rawSummary
		};
	};
	const parseEnvelope = (input, options = {}) => {
		if (input instanceof Uint8Array) {
			if (input.byteLength === 0) return {
				ok: false,
				code: "empty",
				message: "Save input is empty."
			};
			if (input.byteLength > maxBytes) return {
				ok: false,
				code: "too_large",
				message: `Save byte length (${input.byteLength}) exceeds maxBytes (${maxBytes}).`
			};
			if (input.byteLength >= 4 && input[0] === BINARY_MAGIC_0 && input[1] === BINARY_MAGIC_1 && input[2] === BINARY_MAGIC_2 && input[3] === BINARY_MAGIC_3) {
				if (input.byteLength < 13 || input[4] !== BINARY_WIRE_V1) return {
					ok: false,
					code: "unsupported_version",
					message: "Unsupported STGB binary wire version."
				};
				const dv = new DataView(input.buffer, input.byteOffset, input.byteLength);
				const headerLen = dv.getUint32(5, true);
				const payloadLen = dv.getUint32(9, true);
				if (13 + headerLen + payloadLen !== input.byteLength) return {
					ok: false,
					code: "syntax_error",
					message: "Truncated or malformed STGB binary frame."
				};
				let rawHeader;
				try {
					rawHeader = JSON.parse(UTF8_DECODER.decode(input.subarray(13, 13 + headerLen)));
				} catch {
					return {
						ok: false,
						code: "syntax_error",
						message: "Malformed STGB binary header JSON."
					};
				}
				const hv = validateHeaderObj(rawHeader, "binary");
				if (!hv.ok) return hv;
				const payloadBytes = input.subarray(13 + headerLen, 13 + headerLen + payloadLen);
				const expectedCrc = computeEnvelopeChecksum(hv.header.game, hv.header.version, hv.summary, payloadBytes);
				const warnings = [];
				if (expectedCrc !== hv.header.checksum) {
					if (!options.allowUnverifiedChecksum) return {
						ok: false,
						code: "checksum_mismatch",
						message: `Save CRC-32 mismatch (expected ${hv.header.checksum}, computed ${expectedCrc}).`
					};
					warnings.push("checksum_bypassed");
				}
				return {
					ok: true,
					env: {
						header: hv.header,
						summary: hv.summary,
						warnings,
						parsePayload: () => reviveJsonBytes(JSON.parse(UTF8_DECODER.decode(payloadBytes)))
					}
				};
			}
			return parseEnvelope(UTF8_DECODER.decode(input), options);
		}
		if (typeof input !== "string" || input.trim().length === 0) return {
			ok: false,
			code: "empty",
			message: "Save text is empty."
		};
		if (input.length > maxBytes) return {
			ok: false,
			code: "too_large",
			message: `Save length (${input.length}) exceeds maxBytes (${maxBytes}).`
		};
		if (input.trimStart().startsWith("{")) {
			let doc;
			try {
				doc = JSON.parse(input);
			} catch (err) {
				return {
					ok: false,
					code: "syntax_error",
					message: err instanceof Error ? err.message : "Invalid JSON syntax."
				};
			}
			const hv = validateHeaderObj(doc, "json");
			if (!hv.ok) return hv;
			const rec = doc;
			if (!Object.prototype.hasOwnProperty.call(rec, "payload")) return {
				ok: false,
				code: "not_a_save",
				message: "JSON save envelope is missing \"payload\"."
			};
			const canonicalPayload = canonicalJsonStringify(rec.payload);
			const expectedCrc = computeEnvelopeChecksum(hv.header.game, hv.header.version, hv.summary, canonicalPayload);
			const warnings = [];
			if (expectedCrc !== hv.header.checksum) {
				if (!options.allowUnverifiedChecksum) return {
					ok: false,
					code: "checksum_mismatch",
					message: `Save CRC-32 mismatch (expected ${hv.header.checksum}, computed ${expectedCrc}).`
				};
				warnings.push("checksum_bypassed");
			}
			return {
				ok: true,
				env: {
					header: hv.header,
					summary: hv.summary,
					warnings,
					parsePayload: () => reviveJsonBytes(rec.payload)
				}
			};
		}
		const split = splitDataSheetEnvelopeSections(input);
		if (!split) try {
			parseDataSheet(input);
			return {
				ok: false,
				code: "not_a_save",
				message: "DataSheet is not a two-section stage-save envelope."
			};
		} catch (err) {
			return {
				ok: false,
				code: "syntax_error",
				message: err instanceof Error ? err.message : "Invalid DataSheet syntax."
			};
		}
		let rawHeader;
		try {
			rawHeader = parseDataSheet(split.headerSection);
		} catch (err) {
			return {
				ok: false,
				code: "syntax_error",
				message: err instanceof Error ? err.message : "Invalid DataSheet save header."
			};
		}
		const hv = validateHeaderObj(rawHeader, "datasheet");
		if (!hv.ok) return hv;
		const canonicalPayloadSlice = split.payloadSection.trimEnd() + "\n";
		const expectedCrc = computeEnvelopeChecksum(hv.header.game, hv.header.version, hv.summary, canonicalPayloadSlice);
		const warnings = [];
		if (expectedCrc !== hv.header.checksum) {
			if (!options.allowUnverifiedChecksum) return {
				ok: false,
				code: "checksum_mismatch",
				message: `Save CRC-32 mismatch (expected ${hv.header.checksum}, computed ${expectedCrc}).`
			};
			warnings.push("checksum_bypassed");
		}
		return {
			ok: true,
			env: {
				header: hv.header,
				summary: hv.summary,
				warnings,
				parsePayload: () => parseDataSheet(canonicalPayloadSlice)
			}
		};
	};
	const prepareEnvelopeMeta = (data, options = {}) => {
		return {
			savedAt: options.savedAt instanceof Date ? options.savedAt.toISOString() : typeof options.savedAt === "string" ? options.savedAt : (/* @__PURE__ */ new Date()).toISOString(),
			summary: options.summary ?? (spec.summarize ? spec.summarize(data) : {})
		};
	};
	return {
		gameId: spec.gameId,
		currentVersion: spec.currentVersion,
		minVersion,
		remapper,
		encode(data, options = {}) {
			const wire = options.wireFormat ?? defaultWireFormat;
			if (wire === "binary") return encodeBase64Bytes(this.encodeBytes(data, options));
			const { savedAt, summary } = prepareEnvelopeMeta(data, options);
			if (wire === "json") {
				const jsonSafePayload = JSON.parse(canonicalJsonStringify(data));
				const checksum = computeEnvelopeChecksum(spec.gameId, spec.currentVersion, summary, canonicalJsonStringify(jsonSafePayload));
				return JSON.stringify({
					format: SAVE_FORMAT_TAG,
					game: spec.gameId,
					version: spec.currentVersion,
					savedAt,
					checksum,
					summary,
					payload: jsonSafePayload
				}, null, 2);
			}
			const canonicalPayload = formatDataSheet(data, {
				canonicalKeys: true,
				exactFloats: options.exactFloats ?? defaultExactFloats,
				preserveSharedRefs: true
			}).trimEnd() + "\n";
			const checksum = computeEnvelopeChecksum(spec.gameId, spec.currentVersion, summary, canonicalPayload);
			const headerText = formatDataSheet({
				format: SAVE_FORMAT_TAG,
				game: spec.gameId,
				version: spec.currentVersion,
				savedAt,
				checksum,
				summary
			}, {
				canonicalKeys: false,
				exactFloats: false,
				preserveSharedRefs: false
			});
			return `# stage-save (${spec.gameId} v${spec.currentVersion})\n---\n${headerText}---\n${canonicalPayload}`;
		},
		encodeBytes(data, options = {}) {
			const { savedAt, summary } = prepareEnvelopeMeta(data, options);
			const payloadJson = canonicalJsonStringify(data);
			const payloadBytes = UTF8_ENCODER.encode(payloadJson);
			const checksum = computeEnvelopeChecksum(spec.gameId, spec.currentVersion, summary, payloadBytes);
			const headerJson = JSON.stringify({
				format: SAVE_FORMAT_TAG,
				game: spec.gameId,
				version: spec.currentVersion,
				savedAt,
				checksum,
				summary
			});
			const headerBytes = UTF8_ENCODER.encode(headerJson);
			const out = new Uint8Array(13 + headerBytes.byteLength + payloadBytes.byteLength);
			out[0] = BINARY_MAGIC_0;
			out[1] = BINARY_MAGIC_1;
			out[2] = BINARY_MAGIC_2;
			out[3] = BINARY_MAGIC_3;
			out[4] = BINARY_WIRE_V1;
			const dv = new DataView(out.buffer);
			dv.setUint32(5, headerBytes.byteLength, true);
			dv.setUint32(9, payloadBytes.byteLength, true);
			out.set(headerBytes, 13);
			out.set(payloadBytes, 13 + headerBytes.byteLength);
			return out;
		},
		inspect(input, options = {}) {
			const parsed = parseEnvelope(input, options);
			if (!parsed.ok) return parsed;
			const { header, summary, warnings } = parsed.env;
			return {
				ok: true,
				header,
				summary,
				needsMigration: header.version < spec.currentVersion,
				warnings
			};
		},
		decode(input, options = {}) {
			const parsed = parseEnvelope(input, options);
			if (!parsed.ok) return parsed;
			const { header, summary, warnings, parsePayload } = parsed.env;
			let currentData;
			try {
				currentData = parsePayload();
			} catch (err) {
				return {
					ok: false,
					code: "syntax_error",
					message: err instanceof Error ? err.message : "Failed to parse save payload.",
					foundVersion: header.version
				};
			}
			let migratedFromVersion = null;
			if (header.version < spec.currentVersion) {
				migratedFromVersion = header.version;
				for (let v = header.version; v < spec.currentVersion; v++) {
					const step = migrations[v];
					if (typeof step !== "function") return {
						ok: false,
						code: "unsupported_version",
						message: `Missing migration step from version ${v} to ${v + 1}.`,
						foundVersion: header.version
					};
					try {
						currentData = step(currentData, {
							fromVersion: v,
							toVersion: v + 1,
							remapper
						});
					} catch (err) {
						return {
							ok: false,
							code: "migration_failed",
							message: err instanceof Error ? err.message : `Migration ${v} -> ${v + 1} failed.`,
							foundVersion: header.version
						};
					}
				}
				warnings.push("migrated");
			}
			if (spec.normalize) try {
				currentData = spec.normalize(currentData, remapper);
			} catch (err) {
				return {
					ok: false,
					code: "migration_failed",
					message: err instanceof Error ? err.message : "Save normalization failed.",
					foundVersion: header.version
				};
			}
			if (spec.validate) {
				let valid;
				try {
					valid = spec.validate(currentData);
				} catch (err) {
					return {
						ok: false,
						code: "validation_failed",
						message: err instanceof Error ? err.message : "Save validation threw an error.",
						foundVersion: header.version
					};
				}
				if (valid === false) return {
					ok: false,
					code: "validation_failed",
					message: "Save payload failed domain schema validation.",
					foundVersion: header.version
				};
				if (typeof valid === "object" && !valid.ok) return {
					ok: false,
					code: "validation_failed",
					message: valid.reason ?? "Save payload failed domain schema validation.",
					foundVersion: header.version
				};
			}
			return {
				ok: true,
				header,
				summary: migratedFromVersion !== null && spec.summarize ? spec.summarize(currentData) : summary,
				data: currentData,
				migratedFromVersion,
				warnings
			};
		}
	};
}
/**
* Capture a deterministic, pure-data `EcsWorldSnapshot` from a `SoaWorld` (`@holtjs/stage/ecs`),
* converting ephemeral generational `EntityId` handles into stable 1-based snapshot IDs.
*/
function captureEcsSnapshot(world, options) {
	const count = world.count;
	const entityToSnapId = /* @__PURE__ */ new Map();
	for (let slot = 0; slot < count; slot++) entityToSnapId.set(world.entityAt(slot), slot + 1);
	const defs = options.components;
	const bits = defs.map((d) => world.bitOf(d));
	const colsList = defs.map((d) => d.isTag ? null : world.store(d));
	const entityRefs = options.entityRefs ?? {};
	const records = [];
	for (let slot = 0; slot < count; slot++) {
		const mask = world.masks[slot];
		const tags = [];
		const components = {};
		let hasComps = false;
		for (let c = 0; c < defs.length; c++) {
			if ((mask & bits[c]) === 0) continue;
			const def = defs[c];
			if (def.isTag || def.fields.length === 0) {
				tags.push(def.name);
				continue;
			}
			const cols = colsList[c];
			const refFields = entityRefs[def.name];
			const refSet = refFields ? new Set(refFields) : null;
			const row = {};
			for (let f = 0; f < def.fields.length; f++) {
				const field = def.fields[f];
				const rawVal = cols[field][slot];
				if (refSet && refSet.has(field)) {
					const targetEntity = rawVal >>> 0;
					row[field] = rawVal > 0 && world.alive(targetEntity) ? entityToSnapId.get(targetEntity) ?? 0 : 0;
				} else row[field] = rawVal;
			}
			components[def.name] = row;
			hasComps = true;
		}
		const rec = {
			id: slot + 1,
			...tags.length > 0 ? { tags } : {},
			...hasComps ? { components } : {}
		};
		records.push(rec);
	}
	return {
		schemaVersion: 1,
		entityCount: count,
		entities: records
	};
}
/**
* Restore an `EcsWorldSnapshot` into `world`, spawning fresh generational `EntityId` handles,
* remapping cross-entity reference columns, and filling newly introduced component fields with defaults.
*/
function restoreEcsSnapshot(world, snapshot, options) {
	if (options.clearExisting !== false) while (world.count > 0) world.despawn(world.entityAt(world.count - 1));
	const defByName = /* @__PURE__ */ new Map();
	for (let i = 0; i < options.components.length; i++) defByName.set(options.components[i].name, options.components[i]);
	const snapIdToEntity = /* @__PURE__ */ new Map();
	for (let i = 0; i < snapshot.entities.length; i++) {
		const rec = snapshot.entities[i];
		const entity = world.spawn();
		snapIdToEntity.set(rec.id, entity);
	}
	const entityRefs = options.entityRefs ?? {};
	const defaults = options.defaults ?? {};
	const nullEntityValue = options.nullEntityValue ?? 0;
	for (let i = 0; i < snapshot.entities.length; i++) {
		const rec = snapshot.entities[i];
		const entity = snapIdToEntity.get(rec.id);
		if (rec.tags) for (let t = 0; t < rec.tags.length; t++) {
			const tagDef = defByName.get(rec.tags[t]);
			if (tagDef) world.add(entity, tagDef);
		}
		if (rec.components) for (const [compName, savedRow] of Object.entries(rec.components)) {
			const def = defByName.get(compName);
			if (!def) continue;
			const refFields = entityRefs[compName];
			const refSet = refFields ? new Set(refFields) : null;
			const compDefaults = defaults[compName];
			const init = {};
			for (let f = 0; f < def.fields.length; f++) {
				const field = def.fields[f];
				const rawVal = Object.prototype.hasOwnProperty.call(savedRow, field) ? savedRow[field] : compDefaults?.[field] ?? 0;
				if (refSet && refSet.has(field)) init[field] = rawVal > 0 && snapIdToEntity.has(rawVal) ? snapIdToEntity.get(rawVal) : nullEntityValue;
				else init[field] = rawVal;
			}
			world.add(entity, def, init);
		}
	}
	return {
		snapIdToEntity,
		restoredCount: snapshot.entities.length
	};
}
/** Create a zero-DOM in-memory `KeyValueSaveBackend` for headless simulations and tests. */
function createMemorySaveBackend(initial) {
	const map = new Map(initial ? Object.entries(initial) : void 0);
	return {
		getItem: (k) => map.get(k) ?? null,
		setItem: (k, v) => {
			map.set(k, v);
		},
		removeItem: (k) => {
			map.delete(k);
		},
		keys: () => map.keys()
	};
}
/** Wrap a browser `Storage` (`localStorage` / `sessionStorage`) safely as a `KeyValueSaveBackend`. */
function createWebStorageSaveBackend(storage) {
	const host = storage ?? (typeof globalThis !== "undefined" && "localStorage" in globalThis ? globalThis.localStorage ?? null : null);
	if (!host) return createMemorySaveBackend();
	return {
		getItem(k) {
			try {
				return host.getItem(k);
			} catch {
				return null;
			}
		},
		setItem(k, v) {
			host.setItem(k, v);
		},
		removeItem(k) {
			try {
				host.removeItem(k);
			} catch {}
		},
		keys() {
			const out = [];
			try {
				for (let i = 0; i < host.length; i++) {
					const k = host.key(i);
					if (k !== null) out.push(k);
				}
			} catch {}
			return out;
		}
	};
}
/**
* Create a rolling save slot manager that retains `maxBackups` verified previous snapshots per slot
* and automatically recovers from `.bak.1 .. .bak.N` if the primary slot is corrupted mid-write.
*/
function createSaveSlotStore(options) {
	const { codec } = options;
	const backend = options.backend ?? createWebStorageSaveBackend();
	const prefix = options.keyPrefix ?? `${codec.gameId}:save:`;
	const maxBackups = Math.max(0, Math.min(8, Math.trunc(options.maxBackups ?? 2)));
	const wireFormat = options.wireFormat ?? "datasheet";
	const primaryKey = (slotId) => `${prefix}${slotId}`;
	const backupKey = (slotId, index1) => `${prefix}${slotId}.bak.${index1}`;
	const rotateAndWrite = (slotId, nextEncoded) => {
		const curRaw = backend.getItem(primaryKey(slotId));
		if (curRaw !== null && maxBackups > 0 && codec.inspect(curRaw).ok) {
			for (let b = maxBackups; b >= 2; b--) {
				const prevBak = backend.getItem(backupKey(slotId, b - 1));
				if (prevBak !== null) backend.setItem(backupKey(slotId, b), prevBak);
			}
			backend.setItem(backupKey(slotId, 1), curRaw);
		}
		backend.setItem(primaryKey(slotId), nextEncoded);
	};
	return {
		save(slotId, data, encodeOpts = {}) {
			const encoded = codec.encode(data, {
				wireFormat,
				...encodeOpts
			});
			rotateAndWrite(slotId, encoded);
			return encoded;
		},
		load(slotId, decodeOpts = {}) {
			const rawPrimary = backend.getItem(primaryKey(slotId));
			let firstFailure = null;
			if (rawPrimary !== null) {
				const res = codec.decode(rawPrimary, decodeOpts);
				if (res.ok) return {
					...res,
					slotId,
					recoveredFromBackup: null
				};
				firstFailure = res;
			}
			for (let b = 1; b <= maxBackups; b++) {
				const bakRaw = backend.getItem(backupKey(slotId, b));
				if (bakRaw === null) continue;
				const bakRes = codec.decode(bakRaw, decodeOpts);
				if (bakRes.ok) return {
					...bakRes,
					slotId,
					recoveredFromBackup: b
				};
			}
			if (firstFailure) return {
				...firstFailure,
				slotId
			};
			return {
				ok: false,
				slotId,
				code: "empty",
				message: `Save slot "${slotId}" is empty.`
			};
		},
		inspect(slotId) {
			const rawPrimary = backend.getItem(primaryKey(slotId));
			if (rawPrimary !== null) {
				const info = codec.inspect(rawPrimary);
				if (info.ok) return {
					slotId,
					header: info.header,
					summary: info.summary,
					needsMigration: info.needsMigration,
					recoveredFromBackup: null
				};
			}
			for (let b = 1; b <= maxBackups; b++) {
				const bakRaw = backend.getItem(backupKey(slotId, b));
				if (bakRaw === null) continue;
				const info = codec.inspect(bakRaw);
				if (info.ok) return {
					slotId,
					header: info.header,
					summary: info.summary,
					needsMigration: info.needsMigration,
					recoveredFromBackup: b
				};
			}
			return null;
		},
		exportText(slotId) {
			const rawPrimary = backend.getItem(primaryKey(slotId));
			if (rawPrimary !== null && codec.inspect(rawPrimary).ok) return rawPrimary;
			for (let b = 1; b <= maxBackups; b++) {
				const bakRaw = backend.getItem(backupKey(slotId, b));
				if (bakRaw !== null && codec.inspect(bakRaw).ok) return bakRaw;
			}
			return null;
		},
		importText(slotId, rawText) {
			const decoded = codec.decode(rawText);
			if (!decoded.ok) return {
				...decoded,
				slotId
			};
			const canonical = codec.encode(decoded.data, {
				wireFormat,
				savedAt: decoded.header.savedAt,
				summary: decoded.summary
			});
			rotateAndWrite(slotId, canonical);
			return {
				...decoded,
				slotId,
				recoveredFromBackup: null
			};
		},
		clear(slotId) {
			backend.removeItem(primaryKey(slotId));
			for (let b = 1; b <= maxBackups; b++) backend.removeItem(backupKey(slotId, b));
		},
		listSlots(slotIds) {
			const candidates = /* @__PURE__ */ new Set();
			if (slotIds) for (let i = 0; i < slotIds.length; i++) candidates.add(slotIds[i]);
			else if (backend.keys) for (const k of backend.keys()) {
				if (!k.startsWith(prefix)) continue;
				const rest = k.slice(prefix.length);
				const bakIdx = rest.indexOf(".bak.");
				candidates.add(bakIdx >= 0 ? rest.slice(0, bakIdx) : rest);
			}
			const out = [];
			for (const id of candidates) {
				const info = this.inspect(id);
				if (info) out.push(info);
			}
			return out;
		}
	};
}
export { DataSheetSyntaxError, captureEcsSnapshot, crc32Bytes, crc32Text, createIdRemapper, createMemorySaveBackend, createSaveSlotStore, createWebStorageSaveBackend, decodeBase64Bytes, defineSaveCodec, encodeBase64Bytes, formatCrc32Hex, formatDataSheet, formatHexFloat, hashContentId, parseDataSheet, parseHexFloat, remapWorldDeltaIds, restoreEcsSnapshot };
