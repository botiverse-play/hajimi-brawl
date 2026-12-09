// src/subtitles.ts
function isCjk(ch) {
	const code = ch.charCodeAt(0);
	return code >= 12288 && code <= 40959 || code >= 63744 && code <= 64255 || code >= 65280 && code <= 65519;
}
function isAsciiAtomChar(ch) {
	return /[A-Za-z0-9.,%+-]/.test(ch);
}
/**
* Compute visual single-row width in CJK units (`1.0` per CJK char, `0.55` per ASCII char).
*/
function measureSubtitleUnits(str) {
	let u = 0;
	for (let i = 0; i < str.length; i++) {
		const ch = str[i];
		if (/\s/.test(ch)) u += .32;
		else if (isCjk(ch)) u += 1;
		else u += .55;
	}
	return +u.toFixed(2);
}
function computeSpokenWeight(str) {
	let w = 0;
	let i = 0;
	while (i < str.length) {
		const ch = str[i];
		if (/\s/.test(ch)) {
			i++;
			continue;
		}
		if (isCjk(ch)) {
			w += 1;
			i++;
		} else if (/[0-9]/.test(ch)) {
			w += .9;
			i++;
		} else if (/[A-Za-z]/.test(ch)) {
			let wordLen = 0;
			while (i < str.length && /[A-Za-z]/.test(str[i])) {
				wordLen++;
				i++;
			}
			w += Math.max(1, wordLen * .34);
		} else {
			w += .25;
			i++;
		}
	}
	return Math.max(.5, +w.toFixed(3));
}
function punctuationPauseWeight(punct) {
	if (!punct) return .08;
	if (/[。！？!?]/.test(punct)) return .52;
	if (/[；：;:]|——|--|—/.test(punct)) return .42;
	if (/[，、,]/.test(punct)) return .28;
	return .14;
}
const STRIP_SIMPLE_EDGE_PUNCT_RE = /^[\s，。！？；：、,.!?;:—\-]+|[\s，。！？；：、,.!?;:—\-]+$/g;
const QUOTE_PAIRS = [
	["“", "”"],
	["‘", "’"],
	["「", "」"],
	["『", "』"],
	["《", "》"],
	["（", "）"],
	["(", ")"],
	["【", "】"]
];
function countChar(s, ch) {
	let n = 0;
	for (let i = 0; i < s.length; i++) if (s[i] === ch) n++;
	return n;
}
/**
* Strip leading/trailing prosodic punctuation while strictly preserving balanced paired quotes/brackets
* (e.g. keeping trailing `”` on `这就叫“光滑庞加莱猜想”` and `“我们证伪了四维光滑庞加莱猜想”`, while stripping
* an unmatched orphan quote left behind when a multi-clause quotation splits across two cues).
*/
function stripClauseEdgePunct(raw) {
	let s = raw.replace(STRIP_SIMPLE_EDGE_PUNCT_RE, "").trim();
	let changed = true;
	while (changed && s.length > 0) {
		changed = false;
		const next = s.replace(STRIP_SIMPLE_EDGE_PUNCT_RE, "").trim();
		if (next !== s) {
			s = next;
			changed = true;
			if (!s) break;
		}
		for (const [openCh, closeCh] of QUOTE_PAIRS) {
			if (s.startsWith(openCh) && countChar(s, openCh) > countChar(s, closeCh)) {
				s = s.slice(openCh.length).trim();
				changed = true;
				break;
			}
			if (s.endsWith(closeCh) && countChar(s, closeCh) > countChar(s, openCh)) {
				s = s.slice(0, s.length - closeCh.length).trim();
				changed = true;
				break;
			}
		}
		for (const sym of ["\"", "'"]) if ((s.startsWith(sym) || s.endsWith(sym)) && countChar(s, sym) % 2 === 1) {
			if (s.startsWith(sym)) s = s.slice(1).trim();
			else s = s.slice(0, -1).trim();
			changed = true;
			break;
		}
	}
	return s;
}
const SPLIT_AFTER_CHARS = /* @__PURE__ */ new Set([
	"的",
	"了",
	"着",
	"过",
	"时",
	"后",
	"里",
	"上",
	"下",
	"中",
	"前",
	"外",
	"内"
]);
const SPLIT_BEFORE_CHARS = /* @__PURE__ */ new Set([
	"在",
	"把",
	"被",
	"向",
	"往",
	"从",
	"由",
	"只",
	"但",
	"却",
	"而",
	"并",
	"和",
	"与",
	"或",
	"就",
	"便",
	"都",
	"也",
	"既",
	"更",
	"再",
	"去",
	"来",
	"用",
	"让",
	"对",
	"每"
]);
const CJK_NUMERAL_CHARS = /* @__PURE__ */ new Set([
	"零",
	"一",
	"二",
	"三",
	"四",
	"五",
	"六",
	"七",
	"八",
	"九",
	"十",
	"百",
	"千",
	"万",
	"亿",
	"两"
]);
const CJK_MEASURE_CHARS = /* @__PURE__ */ new Set([
	"个",
	"颗",
	"束",
	"列",
	"台",
	"道",
	"条",
	"对",
	"种",
	"次",
	"秒",
	"拍",
	"步",
	"层",
	"倍",
	"位",
	"处"
]);
const PROTECTED_BIGRAMS = /* @__PURE__ */ new Set([
	"事实",
	"不只",
	"只是",
	"从来",
	"如果",
	"日常",
	"直觉",
	"应该",
	"等于",
	"加上",
	"真实",
	"宇宙",
	"答案",
	"不会",
	"增加",
	"精准",
	"锁定",
	"每秒",
	"公里",
	"线索",
	"世纪",
	"方程",
	"推导",
	"一种",
	"电磁",
	"传播",
	"速度",
	"真空",
	"常数",
	"决定",
	"公式",
	"压根",
	"没有",
	"光源",
	"位置",
	"为了",
	"寻找",
	"假想",
	"绝对",
	"介质",
	"以太",
	"精密",
	"干涉",
	"对比",
	"地球",
	"公转",
	"垂直",
	"结果",
	"条纹",
	"偏移",
	"无论",
	"哪个",
	"方向",
	"狂奔",
	"分毫",
	"不差",
	"直接",
	"升格",
	"公理",
	"不是",
	"测量",
	"而是",
	"时间",
	"空间",
	"本身",
	"妥协",
	"上下",
	"反射",
	"光钟",
	"飞船",
	"高速",
	"前进",
	"地面",
	"看到",
	"斜向",
	"光路",
	"变长",
	"既然",
	"光速",
	"恒定",
	"不变",
	"必然",
	"变慢",
	"所以",
	"性质",
	"四维",
	"时空",
	"用来",
	"守护",
	"因果",
	"终极",
	"标尺",
	"上万",
	"成千",
	"千万",
	"立为",
	"成为",
	"化为",
	"视为",
	"定为",
	"观测",
	"双星",
	"脉冲",
	"超车"
]);
function splitOversizedClause(text, maxUnits, minUnits) {
	const clean = text.trim();
	const totalU = measureSubtitleUnits(clean);
	if (totalU <= maxUnits) return clean ? [clean] : [];
	const targetU = totalU * .5;
	let cumU = 0;
	let bestIdx = -1;
	let bestScore = -1e9;
	for (let i = 1; i < clean.length; i++) {
		const prev = clean[i - 1];
		cumU += /\s/.test(prev) ? .32 : isCjk(prev) ? 1 : .55;
		const remU = totalU - cumU;
		if (cumU < minUnits || remU < minUnits) continue;
		const cur = clean[i];
		if (isAsciiAtomChar(prev) && isAsciiAtomChar(cur)) continue;
		const inCjkNum = CJK_NUMERAL_CHARS.has(prev) && CJK_NUMERAL_CHARS.has(cur);
		const inBigram = PROTECTED_BIGRAMS.has(prev + cur);
		const inMeasurePhrase = CJK_NUMERAL_CHARS.has(prev) && CJK_MEASURE_CHARS.has(cur) || i >= 2 && CJK_NUMERAL_CHARS.has(clean[i - 2]) && CJK_MEASURE_CHARS.has(prev);
		const distPenalty = Math.abs(cumU - targetU) * 1.15;
		let bonus = 0;
		if (inCjkNum) bonus -= 8;
		if (inBigram) bonus -= 6.5;
		if (inMeasurePhrase) bonus -= 5.5;
		if (/\s/.test(prev) || /\s/.test(cur)) bonus += 4;
		if (SPLIT_AFTER_CHARS.has(prev) && !inBigram && !inMeasurePhrase) bonus += 2.8;
		if (SPLIT_BEFORE_CHARS.has(cur) && !inBigram && !inMeasurePhrase) bonus += 2.6;
		if (SPLIT_AFTER_CHARS.has(cur)) bonus -= 2.4;
		const score = bonus - distPenalty;
		if (score > bestScore) {
			bestScore = score;
			bestIdx = i;
		}
	}
	if (bestIdx < 0) bestIdx = Math.max(1, Math.floor(clean.length / 2));
	const left = stripClauseEdgePunct(clean.slice(0, bestIdx));
	const right = stripClauseEdgePunct(clean.slice(bestIdx));
	return [...left ? splitOversizedClause(left, maxUnits, minUnits) : [], ...right ? splitOversizedClause(right, maxUnits, minUnits) : []];
}
/**
* Split a narration sentence or paragraph into concise, single-row broadcast subtitle clauses
* (`<= maxUnits`, trailing punctuation stripped, preserving prosodic pause weights and balanced quotes).
*/
function segmentSubtitleClauses(text, options = {}) {
	const maxUnits = Math.max(6, options.maxUnits ?? 14.5);
	const minUnits = Math.max(2, Math.min(maxUnits * .4, options.minUnits ?? 3.5));
	const rawParts = [];
	let buf = "";
	let i = 0;
	while (i < text.length) {
		if (text.startsWith("——", i) || text.startsWith("--", i)) {
			rawParts.push({
				body: buf,
				punct: text.slice(i, i + 2)
			});
			buf = "";
			i += 2;
			continue;
		}
		const ch = text[i];
		if (!((ch === "," || ch === ".") && i > 0 && i + 1 < text.length && /[0-9]/.test(text[i - 1]) && /[0-9]/.test(text[i + 1])) && /[，。！？；：、,!?;:—|\n]/.test(ch)) {
			let punct = ch === "|" ? "" : ch;
			i++;
			while (i < text.length && /[，。！？；：、,!?;:—”’"'」』》）)]/.test(text[i])) {
				const nextCh = text[i];
				const pair = QUOTE_PAIRS.find(([, c]) => c === nextCh);
				if (pair && countChar(buf, pair[0]) > countChar(buf, pair[1])) {
					buf += nextCh;
					i++;
					continue;
				}
				if ((nextCh === "\"" || nextCh === "'") && countChar(buf, nextCh) % 2 === 1) {
					buf += nextCh;
					i++;
					continue;
				}
				punct += nextCh;
				i++;
			}
			rawParts.push({
				body: buf,
				punct
			});
			buf = "";
			continue;
		}
		buf += ch;
		i++;
	}
	if (buf.trim()) rawParts.push({
		body: buf,
		punct: ""
	});
	const cleanedParts = [];
	for (const part of rawParts) {
		const clean = stripClauseEdgePunct(part.body.replace(/\s+/g, " "));
		if (!clean) continue;
		const pw = punctuationPauseWeight(part.punct);
		const prev = cleanedParts[cleanedParts.length - 1];
		if (prev && prev.pauseWeight <= .3 && (measureSubtitleUnits(clean) < minUnits || measureSubtitleUnits(prev.text) < minUnits) && measureSubtitleUnits(`${prev.text} ${clean}`) <= maxUnits) {
			const joiner = isCjk(prev.text[prev.text.length - 1]) && isCjk(clean[0]) ? " " : " ";
			cleanedParts[cleanedParts.length - 1] = {
				text: `${prev.text}${joiner}${clean}`.trim(),
				pauseWeight: pw
			};
		} else cleanedParts.push({
			text: clean,
			pauseWeight: pw
		});
	}
	const out = [];
	for (const item of cleanedParts) {
		const pieces = splitOversizedClause(item.text, maxUnits, minUnits);
		for (let k = 0; k < pieces.length; k++) {
			const pText = pieces[k].replace(/\n+/g, " ").trim();
			if (!pText) continue;
			const isLast = k === pieces.length - 1;
			out.push({
				text: pText,
				units: measureSubtitleUnits(pText),
				spokenWeight: computeSpokenWeight(pText),
				pauseAfterWeight: isLast ? item.pauseWeight : .07,
				hardBreak: isLast
			});
		}
	}
	return out;
}
/**
* Decode a standard 16-bit PCM RIFF/WAVE byte buffer into mono `Float32Array` samples + `sampleRate`.
*/
function decodeWavMonoPcm(wavBytes) {
	const dv = new DataView(wavBytes.buffer, wavBytes.byteOffset, wavBytes.byteLength);
	if (wavBytes.byteLength < 44 || dv.getUint32(0, false) !== 0x52494646) throw new Error("decodeWavMonoPcm: invalid RIFF header");
	let offset = 12;
	let channels = 1;
	let sampleRate = 44100;
	let bitsPerSample = 16;
	let dataStart = -1;
	let dataLen = 0;
	while (offset + 8 <= wavBytes.byteLength) {
		const chunkId = dv.getUint32(offset, false);
		const chunkSize = dv.getUint32(offset + 4, true);
		if (chunkId === 0x666d7420) {
			channels = Math.max(1, dv.getUint16(offset + 10, true));
			sampleRate = dv.getUint32(offset + 12, true);
			bitsPerSample = dv.getUint16(offset + 22, true);
		} else if (chunkId === 0x64617461) {
			dataStart = offset + 8;
			dataLen = Math.min(chunkSize, wavBytes.byteLength - dataStart);
			break;
		}
		offset += 8 + chunkSize + (chunkSize & 1);
	}
	if (dataStart < 0 || bitsPerSample !== 16) throw new Error("decodeWavMonoPcm: unsupported WAV chunk layout (expected 16-bit PCM)");
	const bytesPerFrame = channels * 2;
	const frames = Math.floor(dataLen / bytesPerFrame);
	const out = new Float32Array(frames);
	for (let i = 0; i < frames; i++) {
		let sum = 0;
		const base = dataStart + i * bytesPerFrame;
		for (let c = 0; c < channels; c++) sum += dv.getInt16(base + c * 2, true) / 32768;
		out[i] = sum / channels;
	}
	return {
		pcm: out,
		sampleRate
	};
}
/**
* Compute a `hopSec` (`default = 0.01s`) RMS amplitude envelope, smoothed 5-tap envelope,
* and adaptive speech onset/offset timestamps from mono PCM samples.
*/
function extractRmsEnvelope(pcm, sampleRate, hopSec = .01) {
	const sr = Math.max(1e3, sampleRate);
	const hopSamples = Math.max(1, Math.round(sr * hopSec));
	const frames = Math.max(1, Math.ceil(pcm.length / hopSamples));
	const scale = pcm instanceof Int16Array ? 1 / 32768 : 1;
	const raw = new Float32Array(frames);
	for (let f = 0; f < frames; f++) {
		const start = f * hopSamples;
		const end = Math.min(pcm.length, start + hopSamples);
		let sumSq = 0;
		for (let i = start; i < end; i++) {
			const s = pcm[i] * scale;
			sumSq += s * s;
		}
		raw[f] = Math.sqrt(sumSq / Math.max(1, end - start));
	}
	const smoothed = new Float32Array(frames);
	for (let f = 0; f < frames; f++) {
		let acc = 0;
		let cnt = 0;
		for (let d = -2; d <= 2; d++) {
			const idx = f + d;
			if (idx >= 0 && idx < frames) {
				acc += raw[idx];
				cnt++;
			}
		}
		smoothed[f] = acc / cnt;
	}
	const sorted = Float32Array.from(smoothed).sort();
	const p10 = sorted[Math.floor((frames - 1) * .1)] ?? 0;
	const p90 = sorted[Math.floor((frames - 1) * .9)] ?? 0;
	const gate = Math.max(p10 * 2.4, p90 * .06, 1e-4);
	let firstVoiced = 0;
	while (firstVoiced < frames - 1 && smoothed[firstVoiced] < gate) firstVoiced++;
	let lastVoiced = frames - 1;
	while (lastVoiced > firstVoiced && smoothed[lastVoiced] < gate) lastVoiced--;
	const voicedVals = [];
	for (let f = firstVoiced; f <= lastVoiced; f++) if (smoothed[f] >= gate) voicedVals.push(smoothed[f]);
	voicedVals.sort((a, b) => a - b);
	const medianVoicedRms = voicedVals.length > 0 ? voicedVals[Math.floor(voicedVals.length * .5)] : Math.max(p90 * .5, .001);
	const totalSec = pcm.length / sr;
	const onsetSec = Math.max(0, firstVoiced * hopSec - .025);
	const offsetSec = Math.min(totalSec, (lastVoiced + 1) * hopSec + .065);
	return {
		hopSec,
		raw,
		smoothed,
		onsetSec,
		offsetSec: Math.max(onsetSec + .05, offsetSec),
		medianVoicedRms
	};
}
/**
* Compute non-overlapping, single-row `SubtitleCue`s across one or more voiceover segments.
* When `pcm` + `sampleRate` are supplied, trims leading/trailing silence and snaps inter-clause
* splits to real acoustic energy valleys (breath/comma pauses).
*/
function computeSubtitleCues(segments, options = {}) {
	const minCueSec = Math.max(.2, options.minCueSec ?? .83);
	const hardSearch = Math.max(.04, options.hardBreakSearchSec ?? .38);
	const softSearch = Math.max(.02, options.softBreakSearchSec ?? .16);
	const breathGapSec = Math.max(0, options.breathGapSec ?? .06);
	const allCues = [];
	for (let segIdx = 0; segIdx < segments.length; segIdx++) {
		const seg = segments[segIdx];
		const clauses = segmentSubtitleClauses(seg.text.includes("@{") || seg.text.includes("<") && seg.text.includes("|") ? parseAnnotatedScript(seg.text).subtitleInputText : seg.text, options);
		if (clauses.length === 0) continue;
		if (seg.evidenceWords && seg.evidenceWords.length > 0) {
			const resolved = resolveScriptAnchors(parseAnnotatedScript(clauses.map((c, idx) => `@{__cue_${idx}}${c.text.replaceAll("@{", "@ {")}{/__cue_${idx}}`.replace("{/__cue_", "@{/__cue_")).join("，")), {
				startSec: seg.startSec,
				durationSec: seg.durationSec,
				evidenceWords: seg.evidenceWords,
				evidenceIsGlobal: seg.evidenceIsGlobal
			});
			for (let cIdx = 0; cIdx < clauses.length; cIdx++) {
				const win = resolved.window(`__cue_${cIdx}`);
				const s0 = win.startSec;
				const e0 = Math.max(s0 + .18, win.endSec);
				allCues.push({
					index: allCues.length,
					segmentIndex: segIdx,
					text: clauses[cIdx].text,
					startSec: +s0.toFixed(3),
					endSec: +e0.toFixed(3),
					units: clauses[cIdx].units
				});
			}
			continue;
		}
		const hasWave = Boolean(seg.pcm && seg.pcm.length > 0 && seg.sampleRate && seg.sampleRate > 0);
		const env = hasWave ? extractRmsEnvelope(seg.pcm, seg.sampleRate, .01) : null;
		const rawDur = seg.durationSec ?? (hasWave ? seg.pcm.length / seg.sampleRate : Math.max(1.2, clauses.reduce((s, c) => s + c.spokenWeight * .22, 0)));
		const localStart = env ? env.onsetSec : 0;
		const localEnd = env ? Math.min(rawDur, env.offsetSec) : rawDur;
		const activeSpan = Math.max(.25, localEnd - localStart);
		if (clauses.length === 1) {
			allCues.push({
				index: allCues.length,
				segmentIndex: segIdx,
				text: clauses[0].text,
				startSec: +(seg.startSec + localStart).toFixed(3),
				endSec: +(seg.startSec + localEnd).toFixed(3),
				units: clauses[0].units
			});
			continue;
		}
		const totalWeight = clauses.reduce((acc, c, idx) => acc + c.spokenWeight + (idx < clauses.length - 1 ? c.pauseAfterWeight * 1.6 : 0), 0);
		let cumActivity = null;
		let startFrame = 0;
		let endFrame = 0;
		if (env) {
			startFrame = Math.max(0, Math.min(env.smoothed.length - 1, Math.floor(localStart / env.hopSec)));
			endFrame = Math.max(startFrame + 1, Math.min(env.smoothed.length, Math.ceil(localEnd / env.hopSec)));
			const len = endFrame - startFrame;
			cumActivity = new Float32Array(len + 1);
			for (let k = 0; k < len; k++) {
				const normE = Math.min(1.6, env.smoothed[startFrame + k] / Math.max(1e-5, env.medianVoicedRms));
				cumActivity[k + 1] = cumActivity[k] + (.35 + .65 * normE);
			}
		}
		const boundaryTimes = [localStart];
		const boundaryIsBreath = [false];
		let accumW = 0;
		for (let cIdx = 0; cIdx < clauses.length - 1; cIdx++) {
			const c = clauses[cIdx];
			accumW += c.spokenWeight + c.pauseAfterWeight * .8;
			const frac = Math.max(.02, Math.min(.98, accumW / Math.max(1e-6, totalWeight)));
			accumW += c.pauseAfterWeight * .8;
			let tEst = localStart + activeSpan * frac;
			if (env && cumActivity) {
				const targetAct = cumActivity[cumActivity.length - 1] * frac;
				let lo = 0;
				let hi = cumActivity.length - 1;
				while (lo < hi) {
					const mid = lo + hi >> 1;
					if (cumActivity[mid] < targetAct) lo = mid + 1;
					else hi = mid;
				}
				tEst = (startFrame + lo) * env.hopSec;
			}
			const prevBoundary = boundaryTimes[boundaryTimes.length - 1];
			const remainingCues = clauses.length - 1 - cIdx;
			const minAllowed = Math.min(localEnd - .1, prevBoundary + Math.min(minCueSec, activeSpan / (clauses.length + .5)));
			const maxAllowed = Math.max(minAllowed, localEnd - remainingCues * Math.min(minCueSec, activeSpan / (clauses.length + .5)));
			let chosenSec = Math.max(minAllowed, Math.min(maxAllowed, tEst));
			let isRealPause = c.hardBreak && c.pauseAfterWeight >= .25;
			if (env) {
				const radius = c.hardBreak ? hardSearch : softSearch;
				const searchLo = Math.max(minAllowed, chosenSec - radius);
				const searchHi = Math.min(maxAllowed, chosenSec + radius);
				const fLo = Math.max(0, Math.floor(searchLo / env.hopSec));
				const fHi = Math.min(env.smoothed.length - 1, Math.ceil(searchHi / env.hopSec));
				if (fHi >= fLo) {
					let bestF = Math.round(chosenSec / env.hopSec);
					let bestCost = 1e9;
					for (let f = fLo; f <= fHi; f++) {
						const tCand = f * env.hopSec;
						const distNorm = Math.abs(tCand - chosenSec) / Math.max(.05, radius);
						const cost = env.smoothed[f] / Math.max(1e-5, env.medianVoicedRms) + distNorm * .22;
						if (cost < bestCost) {
							bestCost = cost;
							bestF = f;
						}
					}
					chosenSec = Math.max(minAllowed, Math.min(maxAllowed, bestF * env.hopSec));
					isRealPause = env.smoothed[bestF] < env.medianVoicedRms * .38;
				}
			}
			boundaryTimes.push(chosenSec);
			boundaryIsBreath.push(isRealPause);
		}
		boundaryTimes.push(localEnd);
		boundaryIsBreath.push(false);
		for (let cIdx = 0; cIdx < clauses.length; cIdx++) {
			const gapBefore = cIdx > 0 && boundaryIsBreath[cIdx] ? breathGapSec * .5 : 0;
			const gapAfter = cIdx < clauses.length - 1 && boundaryIsBreath[cIdx + 1] ? breathGapSec * .5 : 0;
			const s0 = boundaryTimes[cIdx] + gapBefore;
			const e0 = Math.max(s0 + .18, boundaryTimes[cIdx + 1] - gapAfter);
			allCues.push({
				index: allCues.length,
				segmentIndex: segIdx,
				text: clauses[cIdx].text,
				startSec: +(seg.startSec + s0).toFixed(3),
				endSec: +(seg.startSec + e0).toFixed(3),
				units: clauses[cIdx].units
			});
		}
	}
	for (let i = 0; i < allCues.length - 1; i++) if (allCues[i].endSec > allCues[i + 1].startSec) allCues[i].endSec = allCues[i + 1].startSec;
	return allCues;
}
/**
* Mount a clean, single-row, zero-background-box cinema subtitle `TextObject` onto `scene`
* with rounded outer stroke, soft drop shadow, and smooth opacity fade transitions.
*/
function mountSubtitleOverlay(scene, cues, options = {}) {
	const vw = options.width ?? (scene.scale?.width || 1280);
	const vh = options.height ?? (scene.scale?.height || 720);
	const bottomMargin = options.bottomMargin ?? 34;
	const baseY = options.y ?? vh - bottomMargin;
	const fadeSec = Math.max(.01, options.fadeSec ?? .075);
	const textObj = scene.add.text(vw * .5, baseY, "", {
		fontFamily: options.fontFamily ?? "\"Noto Sans SC\", \"NotoSansSC\", system-ui, sans-serif",
		fontSize: options.fontSize ?? 24,
		fontStyle: options.fontStyle ?? "bold",
		color: options.color ?? "#ffffff",
		stroke: options.stroke ?? "#090d16",
		strokeThickness: options.strokeThickness ?? 5.5,
		shadow: options.shadow !== void 0 ? options.shadow : {
			offsetX: 0,
			offsetY: 2,
			blur: 6,
			color: "rgba(0, 0, 0, 0.72)",
			stroke: true,
			fill: false
		},
		align: "center",
		resolution: options.resolution ?? 2
	});
	textObj.setOrigin(.5, 1);
	textObj.setDepth(options.depth ?? 0x3b9aca64);
	textObj.trackId = "stage.subtitle";
	textObj.role = "subtitle";
	textObj.setVisible(false);
	let activeIdx = -1;
	return {
		textObject: textObj,
		cues,
		update(timeMs) {
			const t = timeMs / 1e3;
			let foundIdx = -1;
			for (let i = 0; i < cues.length; i++) if (t >= cues[i].startSec && t <= cues[i].endSec) {
				foundIdx = i;
				break;
			}
			if (foundIdx < 0) {
				if (activeIdx !== -1) {
					activeIdx = -1;
					textObj.setVisible(false);
				}
				return null;
			}
			const cue = cues[foundIdx];
			if (foundIdx !== activeIdx) {
				activeIdx = foundIdx;
				textObj.setText(cue.text);
				textObj.setVisible(true);
			}
			const fadeIn = Math.min(1, (t - cue.startSec) / fadeSec);
			const fadeOut = Math.min(1, (cue.endSec - t) / fadeSec);
			textObj.setAlpha(Math.max(0, Math.min(1, fadeIn, fadeOut)));
			return cue;
		},
		destroy() {
			textObj.destroy();
		}
	};
}
/**
* Compute quantitative broadcast & explainer shot-duration bounds from spoken copy + visual density:
* - **B-Roll cutaway**: `>= 3.0s` minimum floor (`<= 8.0s` static ceiling before internal motion/cut is required)
* - **Callout / single formula card**: `>= 3.5s` floor (`>= 1.0s` post-speech hold)
* - **Diagram**: `1.0s` eye-locate + `2.2s * steps`, minimum `4.5s`
* - **Equation derivation**: `1.0s` eye-locate + `2.8s * steps` + `2.0s` final static hold (`>= 6.0s` floor)
*/
function computeShotTimingBudget(input) {
	const kind = input.kind ?? "b-roll";
	const steps = Math.max(1, Math.round(input.steps ?? 1));
	const rate = Math.max(.5, Math.min(2, input.speechRate ?? 1));
	const estSpoken = input.text && input.text.trim().length > 0 ? computeSpokenWeight(input.text.replace(/\|/g, "")) / (4 * rate) : 0;
	const spokenSec = +(input.audioDurationSec ?? estSpoken).toFixed(3);
	const leadInSec = +(input.leadInSec ?? (kind === "chapter-card" ? .2 : .25)).toFixed(3);
	let minVisualSec = 3;
	let maxStaticSec = 8;
	let defaultHold = .45;
	if (kind === "b-roll") {
		minVisualSec = 3;
		maxStaticSec = 8;
		defaultHold = .4;
	} else if (kind === "b-roll-callout") {
		minVisualSec = Math.max(3.5, 1 + steps * 1.8 + 1);
		maxStaticSec = 10;
		defaultHold = .85;
	} else if (kind === "diagram") {
		minVisualSec = Math.max(4.5, 1 + steps * 2.2 + 1.2);
		maxStaticSec = 16;
		defaultHold = 1;
	} else if (kind === "equation-derivation") {
		minVisualSec = Math.max(6, 1 + steps * 2.8 + 2);
		maxStaticSec = 22;
		defaultHold = 1.5;
	} else if (kind === "chapter-card") {
		minVisualSec = 2.5;
		maxStaticSec = 4.5;
		defaultHold = .6;
	}
	const postHoldSec = +(input.postHoldSec ?? defaultHold).toFixed(3);
	const recommendedSec = +Math.max(minVisualSec, leadInSec + spokenSec + postHoldSec).toFixed(3);
	return {
		spokenSec,
		minVisualSec: +minVisualSec.toFixed(3),
		maxStaticSec: +maxStaticSec.toFixed(3),
		leadInSec,
		postHoldSec,
		recommendedSec
	};
}
/**
* Audit an ordered list of storyboard shots or video cuts against cognitive duration floors and hold margins.
*/
function validateShotTimings(shots) {
	const warnings = [];
	for (let i = 0; i < shots.length; i++) {
		const s = shots[i];
		const id = s.id ?? i + 1;
		const budget = computeShotTimingBudget({
			kind: s.kind ?? "b-roll",
			steps: s.steps,
			audioDurationSec: s.audioDurationSec ?? 0
		});
		if (s.durationSec < budget.minVisualSec - .001) warnings.push({
			index: i,
			id,
			code: "BELOW_MIN_DURATION",
			durationSec: s.durationSec,
			thresholdSec: budget.minVisualSec,
			message: `Shot ${String(id)} (${s.kind ?? "b-roll"}) duration ${s.durationSec.toFixed(2)}s is below cognitive minimum ${budget.minVisualSec.toFixed(2)}s`
		});
		if (s.audioDurationSec !== void 0 && s.audioDurationSec > 0 && s.durationSec - s.audioDurationSec < .35) warnings.push({
			index: i,
			id,
			code: "INSUFFICIENT_POST_HOLD",
			durationSec: +(s.durationSec - s.audioDurationSec).toFixed(3),
			thresholdSec: .35,
			message: `Shot ${String(id)} leaves only ${(s.durationSec - s.audioDurationSec).toFixed(2)}s breathing/transition margin around ${s.audioDurationSec.toFixed(2)}s narration`
		});
		if ((s.kind ?? "b-roll") === "b-roll" && s.durationSec > budget.maxStaticSec + .001) warnings.push({
			index: i,
			id,
			code: "STATIC_SHOT_TOO_LONG",
			durationSec: s.durationSec,
			thresholdSec: budget.maxStaticSec,
			message: `Shot ${String(id)} single B-roll cut (${s.durationSec.toFixed(2)}s) exceeds ${budget.maxStaticSec.toFixed(1)}s static attention ceiling; split into 2 angles or add camera motion`
		});
	}
	return warnings;
}
/**
* Smooth cubic-Hermite (`smoothstep`) `[0 -> 1 -> 1 -> 0]` scene/element visibility envelope so Stage
* cards and diagrams animate in cleanly and fade out before an outgoing cut transition (`0` single-frame pops).
*/
function computeSceneEnvelope(localSec, durationSec, options = {}) {
	if (durationSec <= 0 || localSec <= 0 || localSec >= durationSec) return 0;
	const enterSec = Math.max(.01, Math.min(durationSec * .45, options.enterSec ?? .35));
	const exitSec = Math.max(.01, Math.min(durationSec * .45, options.exitSec ?? .3));
	let a = 1;
	if (localSec < enterSec) {
		const p = localSec / enterSec;
		a = p * p * (3 - 2 * p);
	} else if (localSec > durationSec - exitSec) {
		const p = (durationSec - localSec) / exitSec;
		a = p * p * (3 - 2 * p);
	}
	return Math.max(0, Math.min(1, a));
}
const ANCHOR_ID_RE = /^[A-Za-z0-9_.:-]+$/;
function tokenPunctPauseWeight(ch) {
	if ("。！？!?".includes(ch)) return .48;
	if ("；;：:".includes(ch)) return .32;
	if ("，,".includes(ch)) return .22;
	if ("、".includes(ch)) return .12;
	return 0;
}
/**
* Parse inline semantic timing anchors (`@{id!}`, `@{id}...{/id}`) and dual display/speech notation
* (`<Display | spoken>`, `< | filler>`, `<Atomic|>`, `<VisualOnly | _>`) from prose narration script.
*/
function parseAnnotatedScript(script) {
	const tokens = [];
	const anchors = [];
	const openSpans = /* @__PURE__ */ new Map();
	const anchorOrder = [];
	let seqOrder = 0;
	let speechOut = "";
	let displayOut = "";
	let subOut = "";
	const n = script.length;
	let i = 0;
	while (i < n) {
		if (script[i] === "@" && script[i + 1] === "{") {
			const closeIdx = script.indexOf("}", i + 2);
			if (closeIdx < 0) throw new Error(`parseAnnotatedScript: unclosed "@{" at index ${i}`);
			const rawTag = script.slice(i + 2, closeIdx).trim();
			if (!rawTag) throw new Error(`parseAnnotatedScript: empty "@{}" tag at index ${i}`);
			if (rawTag.startsWith("/")) {
				const id = rawTag.slice(1).trim();
				if (!ANCHOR_ID_RE.test(id)) throw new Error(`parseAnnotatedScript: invalid closing anchor id "${id}" at index ${i}`);
				const stack = openSpans.get(id);
				if (!stack || stack.length === 0) throw new Error(`parseAnnotatedScript: unmatched closing anchor "@{/${id}}" at index ${i}`);
				const opened = stack.shift();
				if (stack.length === 0) openSpans.delete(id);
				anchorOrder.push({
					id,
					kind: "span",
					startTokenIndex: opened.startTokenIndex,
					endTokenIndex: tokens.length,
					order: opened.order
				});
			} else if (rawTag.endsWith("!")) {
				const id = rawTag.slice(0, -1).trim();
				if (!ANCHOR_ID_RE.test(id)) throw new Error(`parseAnnotatedScript: invalid moment anchor id "${id}" at index ${i}`);
				anchorOrder.push({
					id,
					kind: "moment",
					startTokenIndex: tokens.length,
					endTokenIndex: tokens.length,
					order: seqOrder++
				});
			} else {
				const id = rawTag;
				if (!ANCHOR_ID_RE.test(id)) throw new Error(`parseAnnotatedScript: invalid span anchor id "${id}" at index ${i}`);
				let stack = openSpans.get(id);
				if (!stack) {
					stack = [];
					openSpans.set(id, stack);
				}
				stack.push({
					startTokenIndex: tokens.length,
					order: seqOrder++
				});
			}
			i = closeIdx + 1;
			continue;
		}
		if (script[i] === "<") {
			const closeAngle = script.indexOf(">", i + 1);
			if (closeAngle > i + 1 && closeAngle - i <= 160) {
				const inner = script.slice(i + 1, closeAngle);
				const pipeIdx = inner.indexOf("|");
				if (pipeIdx >= 0 && !inner.includes("\n") && !inner.includes("<")) {
					const rawLeft = inner.slice(0, pipeIdx).trim();
					const rawRight = inner.slice(pipeIdx + 1).trim();
					let display = rawLeft;
					let spoken = rawRight;
					if (rawRight === "" && rawLeft !== "") spoken = rawLeft;
					else if (rawRight === "_") spoken = "";
					if (display.length > 0 || spoken.length > 0) {
						const needSpaceSpeech = spoken.length > 0 && speechOut.length > 0 && /[A-Za-z0-9]$/.test(speechOut) && /^[A-Za-z0-9]/.test(spoken);
						const needSpaceDisp = display.length > 0 && displayOut.length > 0 && /[A-Za-z0-9]$/.test(displayOut) && /^[A-Za-z0-9]/.test(display);
						if (spoken.length > 0) {
							if (needSpaceSpeech) speechOut += " ";
							speechOut += spoken;
						}
						if (display.length > 0) {
							if (needSpaceDisp) {
								displayOut += " ";
								subOut += " ";
							}
							displayOut += display;
							subOut += display;
						}
						tokens.push({
							index: tokens.length,
							display,
							spoken,
							spokenWeight: spoken.length > 0 ? Math.max(.35, computeSpokenWeight(spoken)) : 0,
							pauseAfterWeight: 0,
							atomic: true
						});
					}
					i = closeAngle + 1;
					continue;
				}
			}
		}
		const ch = script[i];
		if (ch === "|") {
			subOut += "|";
			i++;
			continue;
		}
		if (/\s/.test(ch)) {
			let ws = "";
			while (i < n && /\s/.test(script[i])) {
				ws += script[i];
				i++;
			}
			const normWs = ws.includes("\n") ? " " : " ";
			if (speechOut.length > 0 && !/\s$/.test(speechOut)) speechOut += normWs;
			if (displayOut.length > 0 && !/\s$/.test(displayOut)) displayOut += normWs;
			if (subOut.length > 0 && !/[\s|]$/.test(subOut)) subOut += normWs;
			continue;
		}
		if (isCjk(ch) && tokenPunctPauseWeight(ch) === 0 && !"“”‘’（）《》【】「」『』—…·".includes(ch)) {
			speechOut += ch;
			displayOut += ch;
			subOut += ch;
			tokens.push({
				index: tokens.length,
				display: ch,
				spoken: ch,
				spokenWeight: 1,
				pauseAfterWeight: 0,
				atomic: false
			});
			i++;
			continue;
		}
		if (/[A-Za-z0-9]/.test(ch)) {
			let word = "";
			while (i < n && /[A-Za-z0-9]/.test(script[i])) {
				word += script[i];
				i++;
			}
			speechOut += word;
			displayOut += word;
			subOut += word;
			tokens.push({
				index: tokens.length,
				display: word,
				spoken: word,
				spokenWeight: Math.max(.5, computeSpokenWeight(word)),
				pauseAfterWeight: 0,
				atomic: false
			});
			continue;
		}
		const pw = tokenPunctPauseWeight(ch);
		if (pw > 0 && tokens.length > 0) tokens[tokens.length - 1].pauseAfterWeight = Math.max(tokens[tokens.length - 1].pauseAfterWeight, pw);
		speechOut += ch;
		displayOut += ch;
		subOut += ch;
		i++;
	}
	if (openSpans.size > 0) {
		const firstUnclosed = openSpans.keys().next().value;
		throw new Error(`parseAnnotatedScript: unclosed span anchor "@{${String(firstUnclosed)}}"`);
	}
	anchorOrder.sort((a, b) => a.order - b.order);
	for (const a of anchorOrder) anchors.push({
		id: a.id,
		kind: a.kind,
		startTokenIndex: a.startTokenIndex,
		endTokenIndex: a.endTokenIndex
	});
	return {
		speechText: speechOut.replace(/\s+/g, " ").trim(),
		displayText: displayOut.replace(/\s+/g, " ").trim(),
		subtitleInputText: subOut.replace(/[ \t]+/g, " ").trim(),
		tokens,
		anchors
	};
}
const CJK_DIGIT_MAP = {
	零: "0",
	〇: "0",
	一: "1",
	二: "2",
	两: "2",
	三: "3",
	四: "4",
	五: "5",
	六: "6",
	七: "7",
	八: "8",
	九: "9"
};
function normalizeAlignToken(raw) {
	let out = "";
	for (let i = 0; i < raw.length; i++) {
		const ch = raw[i];
		if (CJK_DIGIT_MAP[ch] !== void 0) out += CJK_DIGIT_MAP[ch];
		else if (/[A-Za-z0-9]/.test(ch)) out += ch.toLowerCase();
		else if (isCjk(ch) && tokenPunctPauseWeight(ch) === 0 && !"十百千万“”‘’（）《》【】「」『』—…·".includes(ch)) out += ch;
	}
	return out;
}
function lcsLength(a, b) {
	const m = a.length;
	const n = b.length;
	if (m === 0 || n === 0) return 0;
	const prev = new Uint16Array(n + 1);
	const curr = new Uint16Array(n + 1);
	for (let i = 1; i <= m; i++) {
		const ca = a.charCodeAt(i - 1);
		for (let j = 1; j <= n; j++) curr[j] = ca === b.charCodeAt(j - 1) ? prev[j - 1] + 1 : Math.max(prev[j], curr[j - 1]);
		prev.set(curr);
		curr.fill(0);
	}
	return prev[n];
}
/**
* Resolve every token and `@{...}` anchor in `parsed` onto exact timeline timestamps (and frames),
* using DP N:M fuzzy word-group alignment when `evidenceWords` is provided, or zero-ASR cumulative
* voiced-energy waveform mapping when `pcm`/`rmsEnvelope` (or `durationSec`) is provided.
*/
function resolveScriptAnchors(parsed, options = {}) {
	const baseOffset = options.startSec ?? 0;
	const tokens = parsed.tokens;
	const N = tokens.length;
	const evRaw = options.evidenceWords;
	const hasEvidence = Boolean(evRaw && evRaw.length > 0);
	const evShift = options.evidenceIsGlobal ? 0 : baseOffset;
	let clipStart = baseOffset;
	let clipEnd = baseOffset + Math.max(.05, options.durationSec ?? 1);
	if (options.durationSec === void 0) {
		if (options.pcm && options.sampleRate && options.sampleRate > 0) clipEnd = baseOffset + options.pcm.length / options.sampleRate;
		else if (options.rmsEnvelope) clipEnd = baseOffset + options.rmsEnvelope.smoothed.length * options.rmsEnvelope.hopSec;
		else if (hasEvidence && evRaw.length > 0) clipEnd = Math.max(clipStart + .05, evRaw[evRaw.length - 1].endSec + evShift);
	}
	const startSecs = new Float64Array(N).fill(-1);
	const endSecs = new Float64Array(N).fill(-1);
	const matchedFlags = new Uint8Array(N);
	const spokenIndices = [];
	for (let i = 0; i < N; i++) if (tokens[i].spoken.length > 0 && tokens[i].spokenWeight > 0) spokenIndices.push(i);
	const M = spokenIndices.length;
	if (M > 0 && hasEvidence) {
		const ev = evRaw.map((w) => ({
			norm: normalizeAlignToken(w.text),
			startSec: w.startSec + evShift,
			endSec: Math.max(w.startSec + evShift, w.endSec + evShift),
			conf: w.confidence ?? 1
		}));
		const K = ev.length;
		const tokNorm = spokenIndices.map((ti) => normalizeAlignToken(tokens[ti].spoken));
		const stride = K + 1;
		const dp = new Float64Array((M + 1) * stride).fill(-1e9);
		const actP = new Uint8Array((M + 1) * stride);
		const actQ = new Uint8Array((M + 1) * stride);
		dp[0] = 0;
		const SKIP_PENALTY = .34;
		const MAX_P = 14;
		const MAX_Q = 4;
		for (let i = 0; i <= M; i++) for (let j = 0; j <= K; j++) {
			const cur = dp[i * stride + j];
			if (cur <= -1e8) continue;
			if (i < M) {
				const ni = (i + 1) * stride + j;
				const cand = cur - SKIP_PENALTY;
				if (cand > dp[ni]) {
					dp[ni] = cand;
					actP[ni] = 1;
					actQ[ni] = 0;
				}
			}
			if (j < K) {
				const nj = i * stride + (j + 1);
				const cand = cur - SKIP_PENALTY;
				if (cand > dp[nj]) {
					dp[nj] = cand;
					actP[nj] = 0;
					actQ[nj] = 1;
				}
			}
			const maxP = Math.min(MAX_P, M - i);
			const maxQ = Math.min(MAX_Q, K - j);
			let catTok = "";
			for (let p = 1; p <= maxP; p++) {
				const tPiece = tokNorm[i + p - 1];
				if (!tPiece) break;
				catTok += tPiece;
				let catEv = "";
				for (let q = 1; q <= maxQ; q++) {
					if (p > 1 && q > 1 && !(p === 2 && q === 2)) continue;
					const ePiece = ev[j + q - 1].norm;
					if (!ePiece) break;
					catEv += ePiece;
					let allOverlap = true;
					for (let tp = 0; tp < p; tp++) if (lcsLength(tokNorm[i + tp], catEv) === 0) {
						allOverlap = false;
						break;
					}
					if (!allOverlap) continue;
					for (let eq = 0; eq < q; eq++) if (lcsLength(catTok, ev[j + eq].norm) === 0) {
						allOverlap = false;
						break;
					}
					if (!allOverlap) continue;
					const sim = 2 * lcsLength(catTok, catEv) / (catTok.length + catEv.length);
					if (sim >= .42) {
						const conf = ev[j + q - 1].conf;
						const gain = (p + q) * .5 * (sim - .18) * (.85 + .15 * conf) - .02 * (p - 1 + (q - 1));
						const dst = (i + p) * stride + (j + q);
						const cand = cur + gain;
						if (cand > dp[dst]) {
							dp[dst] = cand;
							actP[dst] = p;
							actQ[dst] = q;
						}
					}
				}
			}
		}
		const groups = [];
		let ci = M;
		let cj = K;
		while (ci > 0 || cj > 0) {
			const idx = ci * stride + cj;
			const p = actP[idx];
			const q = actQ[idx];
			if (p === 0 && q === 0) break;
			if (p > 0 && q > 0) groups.push({
				si0: ci - p,
				si1: ci,
				t0: ev[cj - q].startSec,
				t1: ev[cj - 1].endSec
			});
			ci -= p;
			cj -= q;
		}
		groups.reverse();
		for (const g of groups) {
			let wSum = 0;
			for (let k = g.si0; k < g.si1; k++) wSum += tokens[spokenIndices[k]].spokenWeight;
			wSum = Math.max(1e-6, wSum);
			let curT = g.t0;
			const spanDur = Math.max(0, g.t1 - g.t0);
			for (let k = g.si0; k < g.si1; k++) {
				const ti = spokenIndices[k];
				const frac = tokens[ti].spokenWeight / wSum;
				const nextT = k === g.si1 - 1 ? g.t1 : curT + spanDur * frac;
				startSecs[ti] = curT;
				endSecs[ti] = nextT;
				matchedFlags[ti] = 1;
				curT = nextT;
			}
		}
		let sIdx = 0;
		while (sIdx < M) {
			if (matchedFlags[spokenIndices[sIdx]]) {
				sIdx++;
				continue;
			}
			const gapStart = sIdx;
			while (sIdx < M && !matchedFlags[spokenIndices[sIdx]]) sIdx++;
			const gapEnd = sIdx;
			const leftT = gapStart > 0 ? endSecs[spokenIndices[gapStart - 1]] : clipStart;
			const rightT = gapEnd < M ? startSecs[spokenIndices[gapEnd]] : Math.max(leftT + .02, clipEnd);
			const availDur = Math.max(0, rightT - leftT);
			let wSum = 0;
			for (let k = gapStart; k < gapEnd; k++) {
				const tok = tokens[spokenIndices[k]];
				wSum += tok.spokenWeight + tok.pauseAfterWeight;
			}
			wSum = Math.max(1e-6, wSum);
			let curT = leftT;
			for (let k = gapStart; k < gapEnd; k++) {
				const ti = spokenIndices[k];
				const tok = tokens[ti];
				const speechDur = availDur * (tok.spokenWeight / wSum);
				const fullDur = availDur * ((tok.spokenWeight + tok.pauseAfterWeight) / wSum);
				startSecs[ti] = curT;
				endSecs[ti] = curT + speechDur;
				curT += fullDur;
			}
		}
	} else if (M > 0) {
		const env = options.rmsEnvelope ?? (options.pcm && options.sampleRate ? extractRmsEnvelope(options.pcm, options.sampleRate) : null);
		let totalW = 0;
		for (let k = 0; k < M; k++) {
			const tok = tokens[spokenIndices[k]];
			totalW += tok.spokenWeight + tok.pauseAfterWeight;
		}
		totalW = Math.max(1e-6, totalW);
		if (env && env.smoothed.length >= 4) {
			const onsetIdx = Math.max(0, Math.min(env.smoothed.length - 2, Math.floor(env.onsetSec / env.hopSec)));
			const len = Math.max(onsetIdx + 1, Math.min(env.smoothed.length - 1, Math.ceil(env.offsetSec / env.hopSec))) - onsetIdx + 1;
			const cumE = new Float64Array(len + 1);
			const floor = env.medianVoicedRms * .28;
			for (let f = 0; f < len; f++) {
				const v = Math.max(0, env.smoothed[onsetIdx + f] - floor);
				cumE[f + 1] = cumE[f] + Math.pow(v, .65) + .04;
			}
			const maxE = Math.max(1e-6, cumE[len]);
			const fracToSec = (frac01) => {
				const target = Math.max(0, Math.min(1, frac01)) * maxE;
				let lo = 0;
				let hi = len;
				while (lo < hi) {
					const mid = lo + hi >>> 1;
					if (cumE[mid] < target) lo = mid + 1;
					else hi = mid;
				}
				const idx = Math.max(1, lo);
				const e0 = cumE[idx - 1];
				const e1 = cumE[idx];
				const sub = e1 > e0 ? (target - e0) / (e1 - e0) : 0;
				return baseOffset + (onsetIdx + idx - 1 + sub) * env.hopSec;
			};
			let accW = 0;
			for (let k = 0; k < M; k++) {
				const ti = spokenIndices[k];
				const tok = tokens[ti];
				const f0 = accW / totalW;
				const f1 = (accW + tok.spokenWeight) / totalW;
				startSecs[ti] = fracToSec(f0);
				endSecs[ti] = Math.max(startSecs[ti], fracToSec(f1));
				accW += tok.spokenWeight + tok.pauseAfterWeight;
			}
		} else {
			const span = Math.max(.01, clipEnd - clipStart);
			let accW = 0;
			for (let k = 0; k < M; k++) {
				const ti = spokenIndices[k];
				const tok = tokens[ti];
				startSecs[ti] = clipStart + accW / totalW * span;
				endSecs[ti] = clipStart + (accW + tok.spokenWeight) / totalW * span;
				accW += tok.spokenWeight + tok.pauseAfterWeight;
			}
		}
	}
	for (let i = 0; i < N; i++) {
		if (startSecs[i] >= 0) continue;
		let prevEnd = clipStart;
		for (let p = i - 1; p >= 0; p--) if (endSecs[p] >= 0) {
			prevEnd = endSecs[p];
			break;
		}
		startSecs[i] = prevEnd;
		endSecs[i] = prevEnd;
	}
	const timedTokens = tokens.map((tok, idx) => ({
		...tok,
		startSec: +startSecs[idx].toFixed(4),
		endSec: +endSecs[idx].toFixed(4),
		matched: matchedFlags[idx] === 1
	}));
	const anchorMap = {};
	const resolvedList = [];
	for (const a of parsed.anchors) {
		let sSec = clipStart;
		let eSec = clipStart;
		if (N === 0) {
			sSec = clipStart;
			eSec = clipStart;
		} else if (a.kind === "moment") {
			if (a.startTokenIndex < N) sSec = timedTokens[a.startTokenIndex].startSec;
			else sSec = timedTokens[N - 1].endSec;
			eSec = sSec;
		} else if (a.startTokenIndex >= N) {
			sSec = timedTokens[N - 1].endSec;
			eSec = sSec;
		} else if (a.endTokenIndex <= a.startTokenIndex) {
			sSec = timedTokens[a.startTokenIndex].startSec;
			eSec = sSec;
		} else {
			const lastIdx = Math.min(N - 1, a.endTokenIndex - 1);
			sSec = timedTokens[a.startTokenIndex].startSec;
			eSec = Math.max(sSec, timedTokens[lastIdx].endSec);
		}
		const entry = {
			id: a.id,
			kind: a.kind,
			startSec: +sSec.toFixed(4),
			endSec: +eSec.toFixed(4),
			durationSec: +Math.max(0, eSec - sSec).toFixed(4),
			startTokenIndex: a.startTokenIndex,
			endTokenIndex: a.endTokenIndex
		};
		anchorMap[a.id] = entry;
		resolvedList.push(entry);
	}
	const getAnchor = (id) => {
		const found = anchorMap[id];
		if (!found) throw new Error(`ResolvedScriptAnchors: unknown anchor "${id}"`);
		return found;
	};
	return {
		startSec: +clipStart.toFixed(4),
		endSec: +clipEnd.toFixed(4),
		tokens: timedTokens,
		anchors: anchorMap,
		list: resolvedList,
		has: (id) => Object.prototype.hasOwnProperty.call(anchorMap, id),
		get: getAnchor,
		sec: (id) => getAnchor(id).startSec,
		endSecOf: (id) => getAnchor(id).endSec,
		frame: (id, fps = 60) => Math.round(getAnchor(id).startSec * fps),
		window: (id) => {
			const a = getAnchor(id);
			return {
				startSec: a.startSec,
				endSec: a.endSec,
				durationSec: a.durationSec
			};
		},
		progress: (id, timeSec) => {
			const a = getAnchor(id);
			if (a.durationSec <= 1e-6) return timeSec >= a.startSec ? 1 : 0;
			return Math.max(0, Math.min(1, (timeSec - a.startSec) / a.durationSec));
		},
		envelope: (id, timeSec, envOpts = {}) => {
			const a = getAnchor(id);
			const leadIn = Math.max(0, envOpts.leadInSec ?? 0);
			const defaultHold = a.kind === "moment" ? 1.2 : 0;
			const holdAfter = Math.max(0, envOpts.holdAfterSec ?? defaultHold);
			const winStart = a.startSec - leadIn;
			const winDur = Math.max(.05, a.durationSec + leadIn + holdAfter);
			return computeSceneEnvelope(timeSec - winStart, winDur, {
				enterSec: envOpts.enterSec ?? .28,
				exitSec: envOpts.exitSec ?? .28
			});
		}
	};
}
export { computeSceneEnvelope, computeShotTimingBudget, computeSubtitleCues, decodeWavMonoPcm, extractRmsEnvelope, measureSubtitleUnits, mountSubtitleOverlay, parseAnnotatedScript, resolveScriptAnchors, segmentSubtitleClauses, validateShotTimings };
