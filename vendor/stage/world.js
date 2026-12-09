import { TileCellFlags } from "./tilemap.js";
// src/world.ts
var ItemRegistry = class {
	defs = /* @__PURE__ */ new Map();
	register(def) {
		this.defs.set(def.id, {
			maxStack: 20,
			...def
		});
		return this;
	}
	registerAll(list) {
		for (const d of list) this.register(d);
		return this;
	}
	/** Replace all registered item definitions in-place (preserving `ItemRegistry` identity for live `InventoryContainer`s!). */
	replaceAll(list) {
		this.defs.clear();
		return this.registerAll(list);
	}
	get size() {
		return this.defs.size;
	}
	ids() {
		return Array.from(this.defs.keys());
	}
	get(itemId) {
		return this.defs.get(itemId);
	}
	maxStackOf(itemId) {
		return this.defs.get(itemId)?.maxStack ?? 20;
	}
};
var InventoryContainer = class {
	capacity;
	registry;
	/** Spoilage rate multiplier (`1.0` normal backpack, `0.25` icebox, `0` preserved). */
	spoilMultiplier;
	slots;
	constructor(registry, capacity = 12, spoilMultiplier = 1) {
		this.registry = registry;
		this.capacity = Math.max(1, Math.round(capacity));
		this.spoilMultiplier = Math.max(0, spoilMultiplier);
		this.slots = new Array(this.capacity).fill(null);
	}
	countItem(itemId) {
		let total = 0;
		for (let i = 0; i < this.slots.length; i++) {
			const s = this.slots[i];
			if (s && s.itemId === itemId) total += s.count;
		}
		return total;
	}
	hasItems(reqs) {
		for (let i = 0; i < reqs.length; i++) if (this.countItem(reqs[i].itemId) < reqs[i].count) return false;
		return true;
	}
	/** Add items, merging weighted freshness into existing partial stacks first; returns leftover count that did not fit. */
	addItem(itemId, count = 1, freshness01 = 1, durability01 = 1) {
		let rem = Math.max(0, Math.round(count));
		if (rem === 0) return 0;
		const maxStack = this.registry.maxStackOf(itemId);
		for (let i = 0; i < this.slots.length && rem > 0; i++) {
			const s = this.slots[i];
			if (!s || s.itemId !== itemId || s.count >= maxStack) continue;
			const space = maxStack - s.count;
			const take = Math.min(space, rem);
			s.freshness01 = (s.freshness01 * s.count + freshness01 * take) / (s.count + take);
			s.count += take;
			rem -= take;
		}
		for (let i = 0; i < this.slots.length && rem > 0; i++) {
			if (this.slots[i] !== null) continue;
			const take = Math.min(maxStack, rem);
			this.slots[i] = {
				itemId,
				count: take,
				freshness01,
				durability01
			};
			rem -= take;
		}
		return rem;
	}
	/** Consume up to `count` of `itemId`; returns true if the full requested amount was removed. */
	removeItem(itemId, count = 1) {
		const want = Math.max(0, Math.round(count));
		if (want === 0) return true;
		if (this.countItem(itemId) < want) return false;
		let rem = want;
		for (let i = 0; i < this.slots.length && rem > 0; i++) {
			const s = this.slots[i];
			if (!s || s.itemId !== itemId) continue;
			const take = Math.min(s.count, rem);
			s.count -= take;
			rem -= take;
			if (s.count <= 0) this.slots[i] = null;
		}
		return true;
	}
	/** Advance perishable spoilage across all slots; converts fully spoiled stacks into `spoiledItemId` (`'rot'`). */
	stepSpoilage(deltaMs) {
		if (deltaMs <= 0 || this.spoilMultiplier <= 0) return 0;
		const effDt = deltaMs * this.spoilMultiplier;
		let rottedStacks = 0;
		for (let i = 0; i < this.slots.length; i++) {
			const s = this.slots[i];
			if (!s) continue;
			const def = this.registry.get(s.itemId);
			if (!def?.spoilDurationMs || def.spoilDurationMs <= 0) continue;
			s.freshness01 = Math.max(0, s.freshness01 - effDt / def.spoilDurationMs);
			if (s.freshness01 <= 0) {
				const rotId = def.spoiledItemId ?? "rot";
				this.slots[i] = {
					itemId: rotId,
					count: s.count,
					freshness01: 1,
					durability01: 1
				};
				rottedStacks++;
			}
		}
		return rottedStacks;
	}
	toJSON() {
		return this.slots.map((s) => s ? { ...s } : null);
	}
	loadJSON(data) {
		this.slots.fill(null);
		const n = Math.min(this.capacity, data.length);
		for (let i = 0; i < n; i++) {
			const s = data[i];
			if (s && s.count > 0) this.slots[i] = { ...s };
		}
	}
};
var RecipeRegistry = class {
	recipes = /* @__PURE__ */ new Map();
	register(recipe) {
		this.recipes.set(recipe.id, recipe);
		return this;
	}
	registerAll(list) {
		for (const r of list) this.register(r);
		return this;
	}
	/** Replace all registered crafting recipes in-place (preserving `RecipeRegistry` identity for live `WorkstationScheduler`s!). */
	replaceAll(list) {
		this.recipes.clear();
		return this.registerAll(list);
	}
	get size() {
		return this.recipes.size;
	}
	ids() {
		return Array.from(this.recipes.keys());
	}
	get(recipeId) {
		return this.recipes.get(recipeId);
	}
	canCraft(recipeId, inventory, availableStationKinds) {
		const r = this.recipes.get(recipeId);
		if (!r) return false;
		if (r.stationKind && (!availableStationKinds || !availableStationKinds.has(r.stationKind))) return false;
		return inventory.hasItems(r.inputs);
	}
	/** Perform an instant craft directly from/into `inventory`. */
	craftInstant(recipeId, inventory, availableStationKinds) {
		const r = this.recipes.get(recipeId);
		if (!r || !this.canCraft(recipeId, inventory, availableStationKinds)) return false;
		for (const inp of r.inputs) inventory.removeItem(inp.itemId, inp.count);
		for (const out of r.outputs) inventory.addItem(out.itemId, out.count);
		return true;
	}
};
var WorkstationInstance = class {
	id;
	kind;
	wx;
	wy;
	fuelRemainingMs = 0;
	maxFuelMs;
	inputInv;
	fuelInv;
	outputInv;
	queue = [];
	constructor(id, kind, itemRegistry, opts = {}) {
		this.id = id;
		this.kind = kind;
		this.wx = opts.wx ?? 0;
		this.wy = opts.wy ?? 0;
		this.maxFuelMs = opts.maxFuelMs ?? 12e4;
		this.inputInv = new InventoryContainer(itemRegistry, 4);
		this.fuelInv = new InventoryContainer(itemRegistry, 2, 0);
		this.outputInv = new InventoryContainer(itemRegistry, 4);
	}
	get isBurning() {
		return this.fuelRemainingMs > 0 && this.queue.length > 0;
	}
	get activeProgress01() {
		return this.activeProgressRatio;
	}
	activeProgressRatio = 0;
	enqueue(recipe, batches = 1) {
		const n = Math.max(1, Math.round(batches));
		let started = 0;
		for (let i = 0; i < n; i++) {
			if (!this.inputInv.hasItems(recipe.inputs)) break;
			for (const inp of recipe.inputs) this.inputInv.removeItem(inp.itemId, inp.count);
			started++;
		}
		if (started === 0) return false;
		const existing = this.queue[this.queue.length - 1];
		if (existing && existing.recipeId === recipe.id) existing.batchesRemaining += started;
		else this.queue.push({
			recipeId: recipe.id,
			batchesRemaining: started,
			progressMs: 0
		});
		return true;
	}
	tryAutoRefuel() {
		for (let i = 0; i < this.fuelInv.slots.length; i++) {
			const stack = this.fuelInv.slots[i];
			if (!stack) continue;
			const def = this.fuelInv.registry.get(stack.itemId);
			if (!def?.fuelValueMs || def.fuelValueMs <= 0) continue;
			if (this.fuelRemainingMs + def.fuelValueMs > this.maxFuelMs && this.fuelRemainingMs > 0) continue;
			this.fuelInv.removeItem(stack.itemId, 1);
			this.fuelRemainingMs = Math.min(this.maxFuelMs, this.fuelRemainingMs + def.fuelValueMs);
			return true;
		}
		return false;
	}
	/**
	* Deterministically advance smelting/crafting + fuel burn + slot spoilage over arbitrarily small or huge `deltaMs`
	* (supports multi-minute offline chunk catch-up in exact analytical sub-steps!).
	*/
	step(deltaMs, recipes) {
		let remMs = Math.max(0, deltaMs);
		this.inputInv.stepSpoilage(remMs);
		this.outputInv.stepSpoilage(remMs);
		let completedBatches = 0;
		while (remMs > 0 && this.queue.length > 0) {
			const job = this.queue[0];
			const r = recipes.get(job.recipeId);
			if (!r) {
				this.queue.shift();
				continue;
			}
			const dur = Math.max(1, r.durationMs ?? 1e3);
			if (r.requiresFuel && this.fuelRemainingMs <= 0) {
				if (!this.tryAutoRefuel()) {
					this.activeProgressRatio = Math.min(1, job.progressMs / dur);
					return completedBatches;
				}
			}
			const neededForBatch = Math.max(0, dur - job.progressMs);
			const stepSlice = r.requiresFuel ? Math.min(remMs, neededForBatch, this.fuelRemainingMs) : Math.min(remMs, neededForBatch);
			if (stepSlice <= 0) break;
			job.progressMs += stepSlice;
			remMs -= stepSlice;
			if (r.requiresFuel) this.fuelRemainingMs = Math.max(0, this.fuelRemainingMs - stepSlice);
			if (job.progressMs + 1e-6 >= dur) {
				for (const out of r.outputs) this.outputInv.addItem(out.itemId, out.count);
				completedBatches++;
				job.batchesRemaining--;
				job.progressMs = 0;
				if (job.batchesRemaining <= 0) this.queue.shift();
			}
		}
		if (remMs > 0 && this.queue.length === 0 && this.fuelRemainingMs > 0) this.fuelRemainingMs = Math.max(0, this.fuelRemainingMs - remMs * .25);
		const head = this.queue[0];
		const headRec = head ? recipes.get(head.recipeId) : void 0;
		this.activeProgressRatio = head && headRec ? Math.min(1, head.progressMs / Math.max(1, headRec.durationMs ?? 1e3)) : 0;
		return completedBatches;
	}
	toSnapshot() {
		return {
			id: this.id,
			kind: this.kind,
			wx: this.wx,
			wy: this.wy,
			fuelRemainingMs: this.fuelRemainingMs,
			maxFuelMs: this.maxFuelMs,
			queue: this.queue.map((j) => ({ ...j })),
			inputSlots: this.inputInv.toJSON(),
			fuelSlots: this.fuelInv.toJSON(),
			outputSlots: this.outputInv.toJSON()
		};
	}
	loadSnapshot(snap) {
		this.wx = snap.wx;
		this.wy = snap.wy;
		this.fuelRemainingMs = snap.fuelRemainingMs;
		this.queue.length = 0;
		for (const j of snap.queue) this.queue.push({ ...j });
		this.inputInv.loadJSON(snap.inputSlots);
		this.fuelInv.loadJSON(snap.fuelSlots);
		this.outputInv.loadJSON(snap.outputSlots);
	}
};
var WorkstationScheduler = class {
	items;
	recipes;
	stations = /* @__PURE__ */ new Map();
	constructor(items, recipes) {
		this.items = items;
		this.recipes = recipes;
	}
	addStation(station) {
		this.stations.set(station.id, station);
		return station;
	}
	getStation(id) {
		return this.stations.get(id);
	}
	removeStation(id) {
		return this.stations.delete(id);
	}
	stepAll(deltaMs) {
		let totalCompleted = 0;
		for (const st of this.stations.values()) totalCompleted += st.step(deltaMs, this.recipes);
		return totalCompleted;
	}
	/** Return set of station `kind`s within `radiusPx` of `(wx, wy)` for proximity-gated crafting menus. */
	nearbyStationKinds(wx, wy, radiusPx = 96) {
		const r2 = radiusPx * radiusPx;
		const out = /* @__PURE__ */ new Set();
		for (const st of this.stations.values()) {
			const dx = st.wx - wx;
			const dy = st.wy - wy;
			if (dx * dx + dy * dy <= r2) out.add(st.kind);
		}
		return out;
	}
	toJSON() {
		const arr = [];
		for (const st of this.stations.values()) arr.push(st.toSnapshot());
		return arr;
	}
	loadJSON(snaps) {
		this.stations.clear();
		for (const s of snaps) {
			const st = new WorkstationInstance(s.id, s.kind, this.items, {
				wx: s.wx,
				wy: s.wy,
				maxFuelMs: s.maxFuelMs
			});
			st.loadSnapshot(s);
			this.stations.set(st.id, st);
		}
	}
};
/**
* Capture ONLY player/simulation-modified tiles (`TileCellFlags.MODIFIED`) from a `ChunkedTilemap`
* plus entity deltas and workstation states into a tiny `WorldDeltaSnapshot`.
*/
function captureWorldDelta(opts) {
	const tileDeltas = [];
	const cs = opts.tilemap.chunkSize;
	opts.tilemap.forEachChunk((ch) => {
		if (!ch.modified) return;
		const baseTx = ch.cx * cs;
		const baseTy = ch.cy * cs;
		for (let ly = 0; ly < cs; ly++) for (let lx = 0; lx < cs; lx++) {
			const idx = ly * cs + lx;
			if ((ch.flags[idx] & TileCellFlags.MODIFIED) === 0) continue;
			tileDeltas.push({
				tx: baseTx + lx,
				ty: baseTy + ly,
				ground: ch.ground[idx],
				overlay: ch.overlay[idx],
				flags: ch.flags[idx]
			});
		}
	});
	return {
		schemaVersion: 1,
		seed: opts.seed | 0,
		dayCount: opts.dayCount ?? 1,
		time01: opts.time01 ?? 0,
		tileDeltas,
		spawnedOrModifiedEntities: opts.spawnedOrModifiedEntities ? opts.spawnedOrModifiedEntities.map((e) => ({
			...e,
			state: e.state ? { ...e.state } : void 0
		})) : [],
		removedSeedEntityIds: opts.removedSeedEntityIds ? Array.from(opts.removedSeedEntityIds) : [],
		workstations: opts.scheduler ? opts.scheduler.toJSON() : [],
		playerInventory: opts.playerInventory ? opts.playerInventory.toJSON() : void 0
	};
}
/** Replay a `WorldDeltaSnapshot` onto a freshly seeded `ChunkedTilemap` + `WorkstationScheduler` + `InventoryContainer`. */
function applyWorldDelta(snapshot, targets) {
	const { tilemap } = targets;
	for (let i = 0; i < snapshot.tileDeltas.length; i++) {
		const d = snapshot.tileDeltas[i];
		tilemap.setGround(d.tx, d.ty, d.ground, true);
		const solid = (d.flags & TileCellFlags.SOLID) !== 0;
		tilemap.setOverlay(d.tx, d.ty, d.overlay, solid, true);
	}
	if (targets.scheduler && snapshot.workstations) targets.scheduler.loadJSON(snapshot.workstations);
	if (targets.playerInventory && snapshot.playerInventory) targets.playerInventory.loadJSON(snapshot.playerInventory);
}
/** Compact UTF-8 binary framing (`HWLD` magic + version + JSON payload) for tiny file / IndexedDB / network storage. */
function encodeWorldDeltaBytes(snapshot) {
	const jsonBytes = new TextEncoder().encode(JSON.stringify(snapshot));
	const out = new Uint8Array(5 + jsonBytes.length);
	out[0] = 72;
	out[1] = 87;
	out[2] = 76;
	out[3] = 68;
	out[4] = 1;
	out.set(jsonBytes, 5);
	return out;
}
function decodeWorldDeltaBytes(bytes) {
	if (bytes.length < 7 || bytes[0] !== 72 || bytes[1] !== 87 || bytes[2] !== 76 || bytes[3] !== 68 || bytes[4] !== 1) throw new Error("decodeWorldDeltaBytes: invalid HWLD v1 header");
	const json = new TextDecoder().decode(bytes.subarray(5));
	return JSON.parse(json);
}
function cloneAndFreezePureData(value, seen = /* @__PURE__ */ new Set(), path = "catalog") {
	if (value === null || value === void 0) return value;
	const kind = typeof value;
	if (kind === "number" || kind === "string" || kind === "boolean") return value;
	if (kind === "function" || kind === "symbol" || kind === "bigint") throw new Error(`defineWorldCatalog: non-data ${kind} at "${path}" (catalog must be pure JSON-serializable data)`);
	const obj = value;
	if (seen.has(obj)) throw new Error(`defineWorldCatalog: cyclic reference detected at "${path}"`);
	seen.add(obj);
	try {
		if (Array.isArray(value)) {
			const arr = value.map((item, idx) => cloneAndFreezePureData(item, seen, `${path}[${idx}]`));
			return Object.freeze(arr);
		}
		const proto = Object.getPrototypeOf(obj);
		if (proto !== Object.prototype && proto !== null) throw new Error(`defineWorldCatalog: class instance at "${path}" (use plain object literals)`);
		const out = {};
		for (const [k, v] of Object.entries(obj)) if (v !== void 0) out[k] = cloneAndFreezePureData(v, seen, `${path}.${k}`);
		return Object.freeze(out);
	} finally {
		seen.delete(obj);
	}
}
/**
* Validate, deep-clone, and deep-freeze a pure acyclic `WorldCatalogSpec` (rejecting functions,
* class instances, and cycles so static rules stay 100% decoupled from mutable runtime state).
*/
function defineWorldCatalog(spec) {
	const items = cloneAndFreezePureData(spec.items ?? [], /* @__PURE__ */ new Set(), "catalog.items");
	const recipes = cloneAndFreezePureData(spec.recipes ?? [], /* @__PURE__ */ new Set(), "catalog.recipes");
	const rules = cloneAndFreezePureData(spec.rules ?? {}, /* @__PURE__ */ new Set(), "catalog.rules");
	return Object.freeze({
		version: spec.version ?? 1,
		items,
		recipes,
		rules
	});
}
function diffById(prevList, nextList) {
	const prevMap = /* @__PURE__ */ new Map();
	for (let i = 0; i < prevList.length; i++) prevMap.set(prevList[i].id, JSON.stringify(prevList[i]));
	const nextIds = /* @__PURE__ */ new Set();
	const added = [];
	const updated = [];
	for (let i = 0; i < nextList.length; i++) {
		const it = nextList[i];
		nextIds.add(it.id);
		const prevJson = prevMap.get(it.id);
		if (prevJson === void 0) added.push(it.id);
		else if (prevJson !== JSON.stringify(it)) updated.push(it.id);
	}
	const removed = [];
	for (const id of prevMap.keys()) if (!nextIds.has(id)) removed.push(id);
	return {
		added,
		updated,
		removed
	};
}
/**
* Create a hot-reloadable catalog runtime backed by live `ItemRegistry` and `RecipeRegistry` instances.
* Calling `runtime.reload(nextCatalog)` swaps item/recipe/balance definitions in-place while preserving
* all active `InventoryContainer` stacks, `WorkstationInstance` progress, and `ChunkedTilemap` state!
*/
function createWorldCatalogRuntime(initial, opts = {}) {
	let current = defineWorldCatalog(initial);
	const items = opts.items ?? new ItemRegistry();
	const recipes = opts.recipes ?? new RecipeRegistry();
	items.replaceAll(current.items);
	recipes.replaceAll(current.recipes);
	let seq = 0;
	const listeners = [];
	const reload = (nextInput) => {
		const next = defineWorldCatalog(nextInput);
		const itemDiff = diffById(current.items, next.items);
		const recipeDiff = diffById(current.recipes, next.recipes);
		const ruleKeys = /* @__PURE__ */ new Set([...Object.keys(current.rules), ...Object.keys(next.rules)]);
		const changedRules = [];
		for (const k of ruleKeys) if (JSON.stringify(current.rules[k]) !== JSON.stringify(next.rules[k])) changedRules.push(k);
		current = next;
		items.replaceAll(next.items);
		recipes.replaceAll(next.recipes);
		seq++;
		const diff = Object.freeze({
			reloadSeq: seq,
			addedItems: Object.freeze(itemDiff.added),
			updatedItems: Object.freeze(itemDiff.updated),
			removedItems: Object.freeze(itemDiff.removed),
			addedRecipes: Object.freeze(recipeDiff.added),
			updatedRecipes: Object.freeze(recipeDiff.updated),
			removedRecipes: Object.freeze(recipeDiff.removed),
			changedRules: Object.freeze(changedRules)
		});
		for (let i = 0; i < listeners.length; i++) listeners[i](diff, current);
		return diff;
	};
	return {
		items,
		recipes,
		get catalog() {
			return current;
		},
		get rules() {
			return current.rules;
		},
		get reloadSeq() {
			return seq;
		},
		reload,
		onReload: (fn) => {
			listeners.push(fn);
			return () => {
				const idx = listeners.indexOf(fn);
				if (idx >= 0) listeners.splice(idx, 1);
			};
		}
	};
}
export { InventoryContainer, ItemRegistry, RecipeRegistry, WorkstationInstance, WorkstationScheduler, applyWorldDelta, captureWorldDelta, createWorldCatalogRuntime, decodeWorldDeltaBytes, defineWorldCatalog, encodeWorldDeltaBytes };
