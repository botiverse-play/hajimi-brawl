// src/anims.ts
const LOOP_CLIP_RE = /^(?:idle|walk|run|move|jog|sprint|fly|swim|hover|burn|burning|loop|breathe|patrol)$/i;
const CARDINAL_DIR_INDEX = {
	e: {
		idx4: 0,
		idx8: 0
	},
	east: {
		idx4: 0,
		idx8: 0
	},
	right: {
		idx4: 0,
		idx8: 0
	},
	se: { idx8: 1 },
	southeast: { idx8: 1 },
	s: {
		idx4: 1,
		idx8: 2
	},
	south: {
		idx4: 1,
		idx8: 2
	},
	down: {
		idx4: 1,
		idx8: 2
	},
	front: {
		idx4: 1,
		idx8: 2
	},
	sw: { idx8: 3 },
	southwest: { idx8: 3 },
	w: {
		idx4: 2,
		idx8: 4
	},
	west: {
		idx4: 2,
		idx8: 4
	},
	left: {
		idx4: 2,
		idx8: 4
	},
	nw: { idx8: 5 },
	northwest: { idx8: 5 },
	n: {
		idx4: 3,
		idx8: 6
	},
	north: {
		idx4: 3,
		idx8: 6
	},
	up: {
		idx4: 3,
		idx8: 6
	},
	back: {
		idx4: 3,
		idx8: 6
	},
	ne: { idx8: 7 },
	northeast: { idx8: 7 }
};
function normalizeEvents(raw) {
	if (!raw) return [];
	return typeof raw === "string" ? [raw] : [...raw];
}
function actorBasename(actor) {
	const slash = actor.lastIndexOf("/");
	return slash >= 0 ? actor.slice(slash + 1) : actor;
}
function matchInheritActor(actor, inheritFrom) {
	if (!actor || !inheritFrom) return null;
	if (Object.prototype.hasOwnProperty.call(inheritFrom, actor)) return inheritFrom[actor];
	const bare = actorBasename(actor);
	if (bare !== actor && Object.prototype.hasOwnProperty.call(inheritFrom, bare)) return inheritFrom[bare];
	let bestTarget = null;
	let bestLen = -1;
	for (const [pattern, target] of Object.entries(inheritFrom)) {
		if (!pattern.endsWith("*")) continue;
		const prefix = pattern.slice(0, -1);
		if (actor.startsWith(prefix) && prefix.length > bestLen) {
			bestLen = prefix.length;
			bestTarget = target;
		}
	}
	return bestTarget;
}
function parseFrameConvention(frame) {
	const name = String(frame.name);
	if (name === "__BASE") return null;
	if (frame.clip && frame.animFrameIndex !== null) return {
		frameName: name,
		actor: frame.actor ?? "",
		baseActor: frame.baseActor,
		clip: frame.clip,
		dir: frame.dir,
		frameIdx: frame.animFrameIndex,
		loop: frame.animLoop
	};
	const slashDir = /^(.+)\/([^/]+)\/d?(\d+|east|south|west|north|down|up|left|right|front|back|se|sw|ne|nw)\/f?(\d+)$/i.exec(name);
	if (slashDir) {
		const rawDir = slashDir[3];
		const dir = /^\d+$/.test(rawDir) ? Number(rawDir) : rawDir.toLowerCase();
		return {
			frameName: name,
			actor: slashDir[1],
			baseActor: frame.baseActor,
			clip: slashDir[2],
			dir,
			frameIdx: Number(slashDir[4])
		};
	}
	const slashFlat = /^(.+)\/([^/]+)\/f?(\d+)$/i.exec(name);
	if (slashFlat) return {
		frameName: name,
		actor: slashFlat[1],
		baseActor: frame.baseActor,
		clip: slashFlat[2],
		dir: null,
		frameIdx: Number(slashFlat[3])
	};
	const underDir = /^(.+?)_([a-zA-Z0-9]+)_d?(\d+|east|south|west|north|down|up|left|right|front|back|se|sw|ne|nw)_f?(\d+)$/i.exec(name);
	if (underDir) {
		const rawDir = underDir[3];
		const dir = /^\d+$/.test(rawDir) ? Number(rawDir) : rawDir.toLowerCase();
		return {
			frameName: name,
			actor: underDir[1],
			baseActor: frame.baseActor,
			clip: underDir[2],
			dir,
			frameIdx: Number(underDir[4])
		};
	}
	const underTwo = /^(.+?)_([a-zA-Z]+)_f?(\d+)$/.exec(name);
	if (underTwo) return {
		frameName: name,
		actor: underTwo[1],
		baseActor: frame.baseActor,
		clip: underTwo[2],
		dir: null,
		frameIdx: Number(underTwo[3])
	};
	const underOne = /^([a-zA-Z0-9/-]+)[_/-]f?(\d+)$/.exec(name);
	if (underOne) return {
		frameName: name,
		actor: "",
		baseActor: frame.baseActor,
		clip: underOne[1],
		dir: null,
		frameIdx: Number(underOne[2])
	};
	return null;
}
var AnimationManager = class {
	textures;
	anims = /* @__PURE__ */ new Map();
	aliases = /* @__PURE__ */ new Map();
	dirGroups = /* @__PURE__ */ new Map();
	constructor(textures) {
		this.textures = textures;
	}
	exists(key) {
		return this.anims.has(key) || this.aliases.has(key);
	}
	get(key) {
		return this.anims.get(key) ?? this.aliases.get(key) ?? null;
	}
	/** Resolve an animation by key or throw a fail-fast diagnostic listing valid animations. */
	resolveOrThrow(key) {
		if (typeof key !== "string") return key;
		const found = this.get(key);
		if (found) return found;
		const sample = this.listKeys().slice(0, 12).join(", ");
		throw new Error(`Stage anims: unknown animation "${key}"${sample ? ` (registered: ${sample}${this.anims.size > 12 ? ", ..." : ""})` : " (no animations registered)"}`);
	}
	getDirectionalGroup(baseKey) {
		return this.dirGroups.get(baseKey) ?? null;
	}
	/** Resolve a directional clip group (`'survivor/walk'` or `'survivor_walk'`) or throw a fail-fast diagnostic. */
	resolveDirectionalOrThrow(baseKey) {
		const found = this.dirGroups.get(baseKey);
		if (found) return found;
		const sample = this.listDirectionalGroups().slice(0, 12).join(", ");
		throw new Error(`Stage anims: unknown directional clip group "${baseKey}"${sample ? ` (registered groups: ${sample}${this.dirGroups.size > 12 ? ", ..." : ""})` : " (call scene.anims.createFromAtlas(textureKey) first)"}`);
	}
	listKeys() {
		return Array.from(this.anims.keys());
	}
	listDirectionalGroups() {
		const seen = /* @__PURE__ */ new Set();
		const out = [];
		for (const [k, grp] of this.dirGroups.entries()) if (k === grp.baseKey && !seen.has(grp)) {
			seen.add(grp);
			out.push(k);
		}
		return out;
	}
	create(config) {
		return this._createInternal(config, false);
	}
	_createInternal(config, suppressCollisionWarn) {
		if (!config.frames || config.frames.length === 0) throw new Error(`Stage anims.create("${config.key}"): frames array must not be empty`);
		if (!suppressCollisionWarn && !config.overwrite && this.anims.has(config.key)) {
			const prevTex = this.anims.get(config.key).frames[0]?.textureKey ?? "unknown";
			const nextTex = config.frames[0]?.key ?? config.defaultTextureKey ?? "unknown";
			console.warn(`Stage anims.create("${config.key}"): overwriting existing clip from texture "${prevTex}" with "${nextTex}" (pass { overwrite: true } to silence)`);
		}
		const count = config.frames.length;
		const frameRate = config.frameRate !== void 0 && config.frameRate > 0 ? config.frameRate : config.duration !== void 0 && config.duration > 0 ? count * 1e3 / config.duration : 10;
		const baseMsPerFrame = 1e3 / frameRate;
		const compiled = new Array(count);
		let offsetMs = 0;
		for (let i = 0; i < count; i++) {
			const f = config.frames[i];
			const texKey = f.key ?? config.defaultTextureKey;
			if (!texKey) throw new Error(`Stage anims.create("${config.key}"): frame ${i} missing texture key`);
			const dur = f.duration !== void 0 && f.duration > 0 ? f.duration : baseMsPerFrame;
			const evs = [...normalizeEvents(config.events?.[i]), ...normalizeEvents(f.events)];
			compiled[i] = {
				index: i,
				textureKey: texKey,
				frameName: f.frame,
				durationMs: dur,
				offsetMs,
				events: evs
			};
			offsetMs += dur;
		}
		const anim = {
			key: config.key,
			frames: compiled,
			frameRate,
			msPerFrame: baseMsPerFrame,
			totalDurationMs: Math.max(.001, offsetMs),
			repeat: config.repeat ?? 0,
			yoyo: Boolean(config.yoyo)
		};
		this.anims.set(config.key, anim);
		return anim;
	}
	/** Register an alias key pointing to an existing `StageAnimation` (does not overwrite explicit primary keys). */
	registerAlias(aliasKey, target) {
		if (!this.anims.has(aliasKey)) this.aliases.set(aliasKey, target);
	}
	/** Register a directional animation group (and optional alias keys such as bare `'survivor/walk'` & `'survivor_walk'`). */
	registerDirectionalGroup(group, aliases = []) {
		const prevGroup = this.dirGroups.get(group.baseKey);
		this.dirGroups.set(group.baseKey, group);
		for (const a of aliases) {
			const existing = this.dirGroups.get(a);
			if (!existing || existing === prevGroup) this.dirGroups.set(a, group);
		}
	}
	remove(key) {
		this.aliases.delete(key);
		return this.anims.delete(key);
	}
	clear() {
		this.anims.clear();
		this.aliases.clear();
		this.dirGroups.clear();
	}
	generateFrameNames(textureKey, config = {}) {
		const out = [];
		const prefix = config.prefix ?? "";
		const suffix = config.suffix ?? "";
		const pad = config.zeroPad ?? 0;
		if (config.frames) {
			for (const f of config.frames) {
				const token = typeof f === "number" && pad > 0 ? String(f).padStart(pad, "0") : String(f);
				out.push({
					key: textureKey,
					frame: `${prefix}${token}${suffix}`
				});
			}
			return out;
		}
		const start = config.start ?? 0;
		const end = config.end ?? start;
		const step = start <= end ? 1 : -1;
		for (let i = start; step > 0 ? i <= end : i >= end; i += step) {
			const token = pad > 0 ? String(i).padStart(pad, "0") : String(i);
			out.push({
				key: textureKey,
				frame: `${prefix}${token}${suffix}`
			});
		}
		return out;
	}
	generateFrameNumbers(textureKey, config = {}) {
		if (config.frames) return config.frames.map((f) => ({
			key: textureKey,
			frame: f
		}));
		const tex = this.textures.get(textureKey);
		const numericMax = Object.keys(tex.frames).filter((k) => /^\d+$/.test(k)).reduce((m, k) => Math.max(m, Number(k)), -1);
		const start = config.start ?? 0;
		const end = config.end ?? Math.max(start, numericMax);
		const out = [];
		for (let i = start; i <= end; i++) out.push({
			key: textureKey,
			frame: i
		});
		return out;
	}
	/**
	* Auto-discover and compile all animations (both 4/8-directional character clips and non-directional prop strips)
	* directly from an atlas texture registered via `textures.addAtlas` or `registerThreeAtlasOnStage`!
	*
	* Automatically registers bare actor aliases (e.g. `chars/survivor` -> `survivor/walk` AND `survivor_walk`)
	* whenever the basename is unambiguous across the atlas, eliminating manual frame-table indexing bugs.
	*/
	createFromAtlas(textureKey, options = {}) {
		const tex = this.textures.get(textureKey);
		const defaultFps = options.defaultFrameRate ?? 10;
		const rules = options.clips ?? {};
		const parsed = [];
		for (const frame of Object.values(tex.frames)) {
			const p = parseFrameConvention(frame);
			if (p) parsed.push(p);
		}
		const actorsByBase = /* @__PURE__ */ new Map();
		for (const p of parsed) {
			if (!p.actor) continue;
			const base = actorBasename(p.actor);
			let set = actorsByBase.get(base);
			if (!set) {
				set = /* @__PURE__ */ new Set();
				actorsByBase.set(base, set);
			}
			set.add(p.actor);
		}
		const lookupActorRule = (act, clip) => {
			if (!act) return void 0;
			const bare = actorBasename(act);
			const direct = rules[`${act}/${clip}`] ?? rules[`${act}_${clip}`] ?? (bare && bare !== act ? rules[`${bare}/${clip}`] ?? rules[`${bare}_${clip}`] : void 0);
			if (direct) return direct;
			const fullSet = actorsByBase.get(bare);
			if (fullSet && fullSet.size === 1) {
				const fullAct = Array.from(fullSet)[0];
				if (fullAct !== act) return rules[`${fullAct}/${clip}`] ?? rules[`${fullAct}_${clip}`];
			}
		};
		const resolveRule = (actor, clip, baseActorHint) => {
			const own = lookupActorRule(actor, clip);
			if (own) return own;
			const parentActor = matchInheritActor(actor, options.inheritFrom) ?? baseActorHint;
			if (parentActor && parentActor !== actor) {
				const inherited = lookupActorRule(parentActor, clip);
				if (inherited) return inherited;
			}
			return rules[clip];
		};
		const buckets = /* @__PURE__ */ new Map();
		for (const p of parsed) {
			const bKey = `${p.actor}\u0000${p.clip}`;
			let b = buckets.get(bKey);
			if (!b) {
				b = {
					actor: p.actor,
					baseActor: p.baseActor,
					clip: p.clip,
					byDir: /* @__PURE__ */ new Map(),
					loopHint: p.loop
				};
				buckets.set(bKey, b);
			} else {
				if (b.loopHint === void 0 && p.loop !== void 0) b.loopHint = p.loop;
				if (b.baseActor === null && p.baseActor !== null) b.baseActor = p.baseActor;
			}
			let arr = b.byDir.get(p.dir);
			if (!arr) {
				arr = [];
				b.byDir.set(p.dir, arr);
			}
			arr.push(p);
		}
		const created = [];
		const atlasYaw = tex.atlasYaw ?? 0;
		const nsPrefix = options.prefix ? options.prefix.replace(/\/+$/, "") : "";
		const withNs = (k) => nsPrefix ? `${nsPrefix}/${k}` : k;
		const overwrittenKeys = [];
		let overwrittenFromTex = null;
		const createClip = (cfg) => {
			const existing = this.anims.get(cfg.key);
			if (existing && !options.overwrite) {
				overwrittenKeys.push(cfg.key);
				if (!overwrittenFromTex) overwrittenFromTex = existing.frames[0]?.textureKey ?? "unknown";
			}
			const anim = this._createInternal(cfg, true);
			if (existing) {
				for (const [ak, target] of this.aliases.entries()) if (target === existing) this.aliases.set(ak, anim);
			}
			return anim;
		};
		for (const b of buckets.values()) {
			const rule = resolveRule(b.actor, b.clip, b.baseActor);
			const repeat = rule?.repeat !== void 0 ? rule.repeat : options.defaultRepeat !== void 0 ? options.defaultRepeat : b.loopHint !== void 0 ? b.loopHint ? -1 : 0 : LOOP_CLIP_RE.test(b.clip) ? -1 : 0;
			const fps = rule?.frameRate ?? defaultFps;
			const bare = b.actor ? actorBasename(b.actor) : "";
			const canBareAlias = Boolean(bare && bare !== b.actor && (actorsByBase.get(bare)?.size ?? 0) === 1);
			if (b.byDir.size === 1 && b.byDir.has(null)) {
				const seq = b.byDir.get(null).sort((a, c) => a.frameIdx - c.frameIdx);
				const anim = createClip({
					key: withNs(b.actor ? `${b.actor}/${b.clip}` : b.clip),
					defaultTextureKey: textureKey,
					frames: seq.map((s) => ({
						key: textureKey,
						frame: s.frameName
					})),
					frameRate: fps,
					duration: rule?.duration,
					repeat,
					yoyo: rule?.yoyo,
					events: rule?.events,
					overwrite: options.overwrite
				});
				created.push(anim);
				if (b.actor) this.registerAlias(withNs(`${b.actor}_${b.clip}`), anim);
				if (canBareAlias) {
					this.registerAlias(withNs(`${bare}/${b.clip}`), anim);
					this.registerAlias(withNs(`${bare}_${b.clip}`), anim);
				}
				continue;
			}
			const dirEntries = Array.from(b.byDir.entries()).filter(([d]) => d !== null);
			const isCardinal8 = dirEntries.length > 4 && dirEntries.every(([d]) => typeof d === "string" && CARDINAL_DIR_INDEX[d]?.idx8 !== void 0);
			const isCardinal4 = !isCardinal8 && dirEntries.every(([d]) => typeof d === "string" && CARDINAL_DIR_INDEX[d]?.idx4 !== void 0);
			const indexedDirs = dirEntries.map(([d, list]) => {
				const sorted = list.sort((a, c) => a.frameIdx - c.frameIdx);
				if (typeof d === "number") return {
					dirIdx: d,
					label: `d${d}`,
					frames: sorted
				};
				const entry = CARDINAL_DIR_INDEX[d];
				return {
					dirIdx: isCardinal8 ? entry?.idx8 ?? 0 : isCardinal4 ? entry?.idx4 ?? 0 : 0,
					label: String(d),
					frames: sorted
				};
			});
			indexedDirs.sort((a, c) => a.dirIdx - c.dirIdx);
			const dirClips = [];
			for (const item of indexedDirs) {
				const prefixSlash = withNs(b.actor ? `${b.actor}/${b.clip}` : b.clip);
				const prefixUnder = withNs(b.actor ? `${b.actor}_${b.clip}` : b.clip);
				const anim = createClip({
					key: `${prefixSlash}/d${item.dirIdx}`,
					defaultTextureKey: textureKey,
					frames: item.frames.map((s) => ({
						key: textureKey,
						frame: s.frameName
					})),
					frameRate: fps,
					duration: rule?.duration,
					repeat,
					yoyo: rule?.yoyo,
					events: rule?.events,
					overwrite: options.overwrite
				});
				created.push(anim);
				dirClips.push(anim);
				this.registerAlias(`${prefixSlash}/${item.dirIdx}`, anim);
				this.registerAlias(`${prefixUnder}_${item.dirIdx}`, anim);
				if (item.label !== `d${item.dirIdx}`) {
					this.registerAlias(`${prefixSlash}/${item.label}`, anim);
					this.registerAlias(`${prefixUnder}_${item.label}`, anim);
				}
				if (canBareAlias) {
					this.registerAlias(withNs(`${bare}/${b.clip}/d${item.dirIdx}`), anim);
					this.registerAlias(withNs(`${bare}/${b.clip}/${item.dirIdx}`), anim);
					this.registerAlias(withNs(`${bare}_${b.clip}_${item.dirIdx}`), anim);
				}
			}
			if (dirClips.length > 0) {
				const baseSlash = withNs(b.actor ? `${b.actor}/${b.clip}` : b.clip);
				const baseUnder = withNs(b.actor ? `${b.actor}_${b.clip}` : b.clip);
				const aliases = [baseUnder];
				if (canBareAlias) aliases.push(withNs(`${bare}/${b.clip}`), withNs(`${bare}_${b.clip}`));
				this.registerAlias(baseSlash, dirClips[0]);
				this.registerAlias(baseUnder, dirClips[0]);
				if (canBareAlias) {
					this.registerAlias(withNs(`${bare}/${b.clip}`), dirClips[0]);
					this.registerAlias(withNs(`${bare}_${b.clip}`), dirClips[0]);
				}
				this.registerDirectionalGroup({
					baseKey: baseSlash,
					actor: b.actor,
					clip: b.clip,
					textureKey,
					dirClips,
					directions: dirClips.length,
					atlasYaw
				}, aliases);
			}
		}
		if (overwrittenKeys.length > 0 && !options.overwrite) {
			const sample = overwrittenKeys.slice(0, 3).join(", ");
			console.warn(`Stage anims.createFromAtlas("${textureKey}"): overwrote ${overwrittenKeys.length} existing animation key(s) from "${overwrittenFromTex ?? "unknown"}" (${sample}${overwrittenKeys.length > 3 ? ", ..." : ""}); pass { prefix } to namespace or { overwrite: true } to silence.`);
		}
		return created;
	}
};
export { AnimationManager };
