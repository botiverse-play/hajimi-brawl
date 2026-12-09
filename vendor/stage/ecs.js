import { SpatialHashGrid } from "./spatial.js";
// src/ecs.ts
const INDEX_BITS = 20;
const INDEX_MASK = (1 << INDEX_BITS) - 1;
const GEN_MASK = 2047;
const MAX_COMPONENTS = 32;
const CIURA_GAPS = [
	701,
	301,
	132,
	57,
	23,
	10,
	4,
	1
];
function nextPow2(n) {
	let c = 64;
	while (c < n) c <<= 1;
	return c;
}
function allocColumn(kind, capacity) {
	switch (kind) {
		case "f32": return new Float32Array(capacity);
		case "f64": return new Float64Array(capacity);
		case "i32": return new Int32Array(capacity);
		case "u32": return new Uint32Array(capacity);
		case "i16": return new Int16Array(capacity);
		case "u16": return new Uint16Array(capacity);
		case "i8": return new Int8Array(capacity);
		case "u8": return new Uint8Array(capacity);
	}
}
function growTypedArray(prev, nextCap) {
	const next = new prev.constructor(nextCap);
	next.set(prev);
	return next;
}
function growI32Filled(prev, nextCap, fill) {
	const next = new Int32Array(nextCap);
	next.set(prev);
	next.fill(fill, prev.length);
	return next;
}
/** Extract the stable internal handle index (0..1,048,575) from an `EntityId`. */
function entityIndex(entity) {
	return entity & INDEX_MASK;
}
/** Extract the 11-bit generation counter from an `EntityId`. */
function entityGeneration(entity) {
	return entity >>> INDEX_BITS & GEN_MASK;
}
/**
* Define a typed Structure-of-Arrays component schema.
*
* ```ts
* const Position = defineComponent('Position', { x: 'f32', y: 'f32' });
* const Velocity = defineComponent('Velocity', { vx: 'f32', vy: 'f32' });
* ```
*/
function defineComponent(name, schema) {
	const fields = Object.freeze(Object.keys(schema));
	return Object.freeze({
		name,
		schema: Object.freeze({ ...schema }),
		fields
	});
}
/**
* Define a zero-byte boolean tag component (`0` column arrays allocated; `1` bit in `world.masks`).
*
* ```ts
* const Burning = defineTag('Burning');
* const Frozen = defineTag('Frozen');
* world.add(mob, Burning);
* ```
*/
function defineTag(name) {
	return Object.freeze({
		name,
		schema: Object.freeze({}),
		fields: Object.freeze([]),
		isTag: true
	});
}
/**
* Define a typed Structure-of-Arrays per-frame event table schema for stateless inter-system communication.
*
* ```ts
* const DamageEvent = defineEvent('Damage', { target: 'u32', amount: 'f32', knockX: 'f32', knockY: 'f32' });
* ```
*/
function defineEvent(name, schema) {
	const fields = Object.freeze(Object.keys(schema));
	return Object.freeze({
		name,
		schema: Object.freeze({ ...schema }),
		fields
	});
}
var DenseEventTable = class {
	def;
	columns;
	count = 0;
	capacity;
	rawCols = {};
	constructor(def, initialCapacity = 64) {
		this.def = def;
		const cap = nextPow2(Math.max(16, initialCapacity | 0));
		this.capacity = cap;
		for (let i = 0; i < def.fields.length; i++) {
			const f = def.fields[i];
			this.rawCols[f] = allocColumn(def.schema[f], cap);
		}
		this.columns = this.rawCols;
	}
	ensureEventCapacity(needed) {
		if (needed <= this.capacity) return;
		const cap = nextPow2(needed);
		this.capacity = cap;
		for (let i = 0; i < this.def.fields.length; i++) {
			const f = this.def.fields[i];
			this.rawCols[f] = growTypedArray(this.rawCols[f], cap);
		}
	}
	pushSlot() {
		const idx = this.count;
		this.ensureEventCapacity(idx + 1);
		this.count = idx + 1;
		const fields = this.def.fields;
		for (let f = 0; f < fields.length; f++) this.rawCols[fields[f]][idx] = 0;
		return idx;
	}
	emit(init) {
		const idx = this.count;
		this.ensureEventCapacity(idx + 1);
		this.count = idx + 1;
		const fields = this.def.fields;
		if (init) for (let f = 0; f < fields.length; f++) {
			const key = fields[f];
			const v = init[key];
			this.rawCols[key][idx] = v !== void 0 ? v : 0;
		}
		else for (let f = 0; f < fields.length; f++) this.rawCols[fields[f]][idx] = 0;
		return idx;
	}
	each(fn) {
		const n = this.count;
		const cols = this.columns;
		for (let i = 0; i < n; i++) fn(i, cols);
	}
	clear() {
		this.count = 0;
	}
};
/**
* Dense-packed, zero-GC Structure-of-Arrays (SoA) ECS world.
*
* Live entities occupy contiguous dense slots `0 .. world.count - 1` so simulation loops,
* frustum culling, spatial indexing, and GPU instanced buffer uploads iterate straight over
* flat `TypedArray`s with zero per-frame allocations and zero dead-slot branches.
*/
var SoaWorld = class {
	/** Number of currently live entities (dense slots `0 .. count - 1`). */
	count = 0;
	/** Allocated dense slot capacity (always a power of two). */
	capacity;
	/** Per-dense-slot 32-bit component membership bitmask (`masks[slot]`). */
	masks;
	/** Dense slot -> live `EntityId` handle (`entities[slot]`). */
	entities;
	handleCapacity;
	nextHandle = 0;
	freeCount = 0;
	freeHandles;
	handleToSlot;
	handleGen;
	stores = [];
	defToStore = /* @__PURE__ */ new Map();
	eventTables = /* @__PURE__ */ new Map();
	eventTableList = [];
	/** Optional uniform CSR spatial hash grid synced over dense slots `0 .. count - 1`. */
	grid = null;
	gridOriginX = 0;
	gridOriginY = 0;
	gridWidth = 0;
	gridHeight = 0;
	gridCellSize = 4;
	gridMaxItems = 0;
	constructor(initialCapacity = 128) {
		const cap = nextPow2(Math.max(16, initialCapacity | 0));
		this.capacity = cap;
		this.handleCapacity = cap;
		this.masks = new Uint32Array(cap);
		this.entities = new Uint32Array(cap);
		this.freeHandles = new Int32Array(cap);
		this.handleToSlot = new Int32Array(cap).fill(-1);
		this.handleGen = new Uint16Array(cap);
	}
	/** Register a component definition and return its live SoA TypedArray column view. */
	register(def) {
		const existing = this.defToStore.get(def);
		if (existing) return existing.columns;
		if (this.stores.length >= MAX_COMPONENTS) throw new Error(`SoaWorld: maximum ${MAX_COMPONENTS} components per world exceeded`);
		const bit = 1 << this.stores.length >>> 0;
		const columns = {};
		for (let i = 0; i < def.fields.length; i++) {
			const f = def.fields[i];
			columns[f] = allocColumn(def.schema[f], this.capacity);
		}
		const store = {
			def,
			bit,
			columns
		};
		this.stores.push(store);
		this.defToStore.set(def, store);
		return columns;
	}
	/** Access the SoA TypedArray column view for `def` (auto-registers if not yet registered). */
	store(def) {
		const existing = this.defToStore.get(def);
		if (existing) return existing.columns;
		return this.register(def);
	}
	/** Bitmask bit for a single component definition (auto-registers if needed). */
	bitOf(def) {
		let s = this.defToStore.get(def);
		if (!s) {
			this.register(def);
			s = this.defToStore.get(def);
		}
		return s.bit;
	}
	/** Combined 32-bit component query bitmask for one or more component definitions. */
	maskOf(...defs) {
		let mask = 0;
		for (let i = 0; i < defs.length; i++) mask = (mask | this.bitOf(defs[i])) >>> 0;
		return mask;
	}
	/** Ensure dense slot capacity can hold at least `needed` live entities. */
	ensureCapacity(needed) {
		if (needed <= this.capacity) return;
		const cap = nextPow2(needed);
		this.capacity = cap;
		this.masks = growTypedArray(this.masks, cap);
		this.entities = growTypedArray(this.entities, cap);
		for (let i = 0; i < this.stores.length; i++) {
			const st = this.stores[i];
			const fields = st.def.fields;
			for (let f = 0; f < fields.length; f++) {
				const key = fields[f];
				st.columns[key] = growTypedArray(st.columns[key], cap);
			}
		}
	}
	ensureHandleCapacity(needed) {
		if (needed <= this.handleCapacity) return;
		const cap = nextPow2(needed);
		if (cap > 1048576) throw new Error("SoaWorld: maximum entity handle capacity (1,048,576) exceeded");
		this.handleCapacity = cap;
		this.freeHandles = growTypedArray(this.freeHandles, cap);
		this.handleToSlot = growI32Filled(this.handleToSlot, cap, -1);
		this.handleGen = growTypedArray(this.handleGen, cap);
	}
	/** Spawn a new entity at dense slot `world.count` (O(1), zero GC). */
	spawn() {
		const slot = this.count;
		this.ensureCapacity(slot + 1);
		let idx;
		if (this.freeCount > 0) idx = this.freeHandles[--this.freeCount];
		else {
			idx = this.nextHandle++;
			this.ensureHandleCapacity(idx + 1);
		}
		const entity = ((this.handleGen[idx] & GEN_MASK) << INDEX_BITS | idx) >>> 0;
		this.count = slot + 1;
		this.masks[slot] = 0;
		this.entities[slot] = entity;
		this.handleToSlot[idx] = slot;
		for (let i = 0; i < this.stores.length; i++) {
			const st = this.stores[i];
			const fields = st.def.fields;
			for (let f = 0; f < fields.length; f++) st.columns[fields[f]][slot] = 0;
		}
		return entity;
	}
	/** Returns true iff `entity` is currently alive (matches generation and live slot). */
	alive(entity) {
		const idx = entity & INDEX_MASK;
		if (idx >= this.nextHandle) return false;
		return this.handleToSlot[idx] >= 0 && this.handleGen[idx] === (entity >>> INDEX_BITS & GEN_MASK);
	}
	/** Return the current dense slot index (`0 .. count - 1`) for `entity`, or `-1` if dead. */
	slotOf(entity) {
		const idx = entity & INDEX_MASK;
		if (idx >= this.nextHandle) return -1;
		if (this.handleGen[idx] !== (entity >>> INDEX_BITS & GEN_MASK)) return -1;
		return this.handleToSlot[idx];
	}
	/** Return the live `EntityId` stored at dense `slot`. */
	entityAt(slot) {
		return this.entities[slot];
	}
	/**
	* Despawn `entity` in O(1) via dense swap-remove.
	* Note: the entity previously at `count - 1` moves into `slotOf(entity)`, keeping
	* dense arrays `0 .. count - 1` gap-free for hot iteration and GPU uploads.
	*/
	despawn(entity) {
		const idx = entity & INDEX_MASK;
		if (idx >= this.nextHandle) return false;
		if (this.handleGen[idx] !== (entity >>> INDEX_BITS & GEN_MASK)) return false;
		const slot = this.handleToSlot[idx];
		if (slot < 0) return false;
		const last = this.count - 1;
		if (slot !== last) {
			const movedEntity = this.entities[last];
			this.entities[slot] = movedEntity;
			this.masks[slot] = this.masks[last];
			this.handleToSlot[movedEntity & INDEX_MASK] = slot;
			for (let i = 0; i < this.stores.length; i++) {
				const st = this.stores[i];
				const fields = st.def.fields;
				for (let f = 0; f < fields.length; f++) {
					const col = st.columns[fields[f]];
					col[slot] = col[last];
				}
			}
		}
		this.count = last;
		this.masks[last] = 0;
		this.handleToSlot[idx] = -1;
		this.handleGen[idx] = this.handleGen[idx] + 1 & GEN_MASK;
		this.freeHandles[this.freeCount++] = idx;
		return true;
	}
	/** Attach component `def` to `entity` (optionally setting initial field values). Returns dense slot or `-1`. */
	add(entity, def, init) {
		const slot = this.slotOf(entity);
		if (slot < 0) return -1;
		let st = this.defToStore.get(def);
		if (!st) {
			this.register(def);
			st = this.defToStore.get(def);
		}
		this.masks[slot] = (this.masks[slot] | st.bit) >>> 0;
		const fields = st.def.fields;
		if (init) for (let f = 0; f < fields.length; f++) {
			const key = fields[f];
			const v = init[key];
			st.columns[key][slot] = v !== void 0 ? v : 0;
		}
		else for (let f = 0; f < fields.length; f++) st.columns[fields[f]][slot] = 0;
		return slot;
	}
	/** Detach component `def` from `entity`. */
	remove(entity, def) {
		const slot = this.slotOf(entity);
		if (slot < 0) return false;
		const st = this.defToStore.get(def);
		if (!st) return false;
		if ((this.masks[slot] & st.bit) === 0) return false;
		this.masks[slot] = (this.masks[slot] & ~st.bit) >>> 0;
		return true;
	}
	/** Returns true iff `entity` is alive and currently holds component `def`. */
	has(entity, def) {
		const slot = this.slotOf(entity);
		if (slot < 0) return false;
		const st = this.defToStore.get(def);
		return Boolean(st && (this.masks[slot] & st.bit) !== 0);
	}
	/** Access (or lazily create) the per-frame `EventTable` for `def`. */
	events(def) {
		let table = this.eventTables.get(def);
		if (!table) {
			table = new DenseEventTable(def, 64);
			this.eventTables.set(def, table);
			this.eventTableList.push(table);
		}
		return table;
	}
	/** Clear all per-frame `EventTable`s in O(numEventTables) at the end of a simulation tick (zero GC). */
	clearEvents() {
		for (let i = 0; i < this.eventTableList.length; i++) this.eventTableList[i].clear();
	}
	/**
	* Compile a declarative relational query (`read`, `write`, `with`, `without`).
	* Note: column references stay live even when `SoaWorld` grows capacity!
	*/
	select(spec) {
		const readDefs = spec.read ?? [];
		const writeDefs = spec.write ?? [];
		const withDefs = spec.with ?? [];
		const withoutDefs = spec.without ?? [];
		let inc = 0;
		for (let i = 0; i < readDefs.length; i++) inc = (inc | this.bitOf(readDefs[i])) >>> 0;
		for (let i = 0; i < writeDefs.length; i++) inc = (inc | this.bitOf(writeDefs[i])) >>> 0;
		for (let i = 0; i < withDefs.length; i++) inc = (inc | this.bitOf(withDefs[i])) >>> 0;
		let exc = 0;
		for (let i = 0; i < withoutDefs.length; i++) exc = (exc | this.bitOf(withoutDefs[i])) >>> 0;
		const colMap = {};
		for (let i = 0; i < readDefs.length; i++) {
			const d = readDefs[i];
			colMap[d.name] = this.defToStore.get(d).columns;
		}
		for (let i = 0; i < writeDefs.length; i++) {
			const d = writeDefs[i];
			colMap[d.name] = this.defToStore.get(d).columns;
		}
		const typedCols = colMap;
		let scratchSlots = new Int32Array(Math.max(64, this.capacity));
		return {
			includeMask: inc,
			excludeMask: exc,
			columns: typedCols,
			count: () => {
				const n = this.count;
				const masks = this.masks;
				let c = 0;
				for (let s = 0; s < n; s++) {
					const m = masks[s];
					if ((m & inc) === inc && (exc === 0 || (m & exc) === 0)) c++;
				}
				return c;
			},
			each: (fn) => {
				const n = this.count;
				const masks = this.masks;
				const entities = this.entities;
				for (let s = 0; s < n; s++) {
					const m = masks[s];
					if ((m & inc) === inc && (exc === 0 || (m & exc) === 0)) fn(s, entities[s], typedCols);
				}
			},
			collectSlots: (outSlots) => {
				let target = outSlots;
				if (!target) {
					if (scratchSlots.length < this.count) scratchSlots = new Int32Array(this.capacity);
					target = scratchSlots;
				}
				const matched = this.query(inc, target, exc);
				return {
					slots: target,
					count: matched,
					columns: typedCols
				};
			}
		};
	}
	query(maskOrSpec, outSlots, excludeMask = 0) {
		if (typeof maskOrSpec !== "number") return this.select(maskOrSpec);
		const includeMask = maskOrSpec;
		const dst = outSlots;
		const n = this.count;
		const masks = this.masks;
		const maxOut = dst.length;
		let written = 0;
		const inc = includeMask >>> 0;
		const exc = excludeMask >>> 0;
		for (let s = 0; s < n; s++) {
			const m = masks[s];
			if ((m & inc) === inc && (exc === 0 || (m & exc) === 0)) {
				if (written >= maxOut) break;
				dst[written++] = s;
			}
		}
		return written;
	}
	/** Zero-GC callback iteration over dense slots matching `includeMask` (and excluding `excludeMask`). */
	forEach(includeMask, fn, excludeMask = 0) {
		const n = this.count;
		const masks = this.masks;
		const entities = this.entities;
		const inc = includeMask >>> 0;
		const exc = excludeMask >>> 0;
		for (let s = 0; s < n; s++) {
			const m = masks[s];
			if ((m & inc) === inc && (exc === 0 || (m & exc) === 0)) fn(s, entities[s]);
		}
	}
	/**
	* Rebuild the uniform CSR `SpatialHashGrid` over dense slots `0 .. count - 1` using position columns.
	* Reuses grid buffers across frames unless map bounds or capacity grow.
	*/
	syncSpatial(xCol, yCol, opts) {
		const cs = Math.max(1, opts.cellSize);
		const needed = Math.max(128, this.capacity);
		if (!this.grid || this.gridOriginX !== opts.originX || this.gridOriginY !== opts.originY || this.gridWidth !== opts.width || this.gridHeight !== opts.height || this.gridCellSize !== cs || this.gridMaxItems < needed) {
			this.gridOriginX = opts.originX;
			this.gridOriginY = opts.originY;
			this.gridWidth = opts.width;
			this.gridHeight = opts.height;
			this.gridCellSize = cs;
			this.gridMaxItems = needed;
			this.grid = new SpatialHashGrid({
				originX: opts.originX,
				originY: opts.originY,
				width: opts.width,
				height: opts.height,
				cellSize: cs,
				maxItems: needed
			});
		}
		this.grid.rebuild(this.count, xCol, yCol);
		return this.grid;
	}
	/** Query dense slots within Euclidean `radius` of `(cx, cy)` using the synced spatial grid. */
	queryRadius(cx, cy, radius, xCol, yCol, outSlots, includeMask = 0) {
		if (!this.grid || this.count === 0) return 0;
		const inc = includeMask >>> 0;
		const masks = this.masks;
		const maxOut = outSlots.length;
		let written = 0;
		this.grid.queryRadius(cx, cy, radius, xCol, yCol, (slot) => {
			if (inc !== 0 && (masks[slot] & inc) !== inc) return;
			if (written >= maxOut) return true;
			outSlots[written++] = slot;
		});
		return written;
	}
	/** Query dense slots inside `[minX, maxX] x [minY, maxY]` using the synced spatial grid. */
	queryRect(minX, minY, maxX, maxY, xCol, yCol, outSlots, includeMask = 0) {
		if (!this.grid || this.count === 0) return 0;
		const inc = includeMask >>> 0;
		const masks = this.masks;
		const maxOut = outSlots.length;
		let written = 0;
		this.grid.queryRect(minX, minY, maxX, maxY, (slot) => {
			if (inc !== 0 && (masks[slot] & inc) !== inc) return;
			const x = xCol[slot];
			const y = yCol[slot];
			if (x < minX || x > maxX || y < minY || y > maxY) return;
			if (written >= maxOut) return true;
			outSlots[written++] = slot;
		});
		return written;
	}
	/** Despawn all live entities while keeping allocated TypedArray capacity and registered components. */
	clear() {
		for (let s = 0; s < this.count; s++) {
			const idx = this.entities[s] & INDEX_MASK;
			this.handleToSlot[idx] = -1;
			this.handleGen[idx] = this.handleGen[idx] + 1 & GEN_MASK;
			this.freeHandles[this.freeCount++] = idx;
			this.masks[s] = 0;
		}
		this.count = 0;
	}
	/** PII-free runtime statistics snapshot. */
	stats() {
		return {
			entities: this.count,
			capacity: this.capacity,
			components: this.stores.length,
			spatialCells: this.grid ? this.grid.cols * this.grid.rows : 0
		};
	}
	computeSchemaHash() {
		let h = 0x811c9dc5;
		for (let i = 0; i < this.stores.length; i++) {
			const def = this.stores[i].def;
			const sig = def.isTag ? `${def.name}:tag` : `${def.name}:${def.fields.map((f) => `${f}=${def.schema[f]}`).join(",")}`;
			for (let c = 0; c < sig.length; c++) {
				h ^= sig.charCodeAt(c);
				h = Math.imul(h, 16777619) >>> 0;
			}
		}
		return h >>> 0;
	}
	/** Compute exact byte length required to snapshot the current `SoaWorld` state (`'HSOA'` binary layout). */
	snapshotByteLength(count = this.count, nextHandle = this.nextHandle, freeCount = this.freeCount) {
		const align8 = (n) => n + 7 & -8;
		let off = 32;
		off = align8(off + count * 4);
		off = align8(off + count * 4);
		off = align8(off + freeCount * 4);
		off = align8(off + nextHandle * 4);
		off = align8(off + nextHandle * 2);
		for (let i = 0; i < this.stores.length; i++) {
			const st = this.stores[i];
			if (st.def.isTag) continue;
			const fields = st.def.fields;
			for (let f = 0; f < fields.length; f++) {
				const bpe = st.columns[fields[f]].BYTES_PER_ELEMENT;
				off = align8(off + count * bpe);
			}
		}
		return off;
	}
	/**
	* Capture a complete binary snapshot of all live entities, generational handle tables, and SoA component columns.
	* Pass a reusable `into` `Uint8Array` (`byteLength >= world.snapshotByteLength()`) for zero-GC sub-millisecond capture.
	*/
	snapshot(into) {
		const count = this.count;
		const nextHandle = this.nextHandle;
		const freeCount = this.freeCount;
		const totalBytes = this.snapshotByteLength(count, nextHandle, freeCount);
		const out = into && into.byteLength >= totalBytes ? into.subarray(0, totalBytes) : new Uint8Array(totalBytes);
		const dv = new DataView(out.buffer, out.byteOffset, totalBytes);
		dv.setUint32(0, 0x414f5348, true);
		dv.setUint32(4, 1, true);
		dv.setUint32(8, count, true);
		dv.setUint32(12, nextHandle, true);
		dv.setUint32(16, freeCount, true);
		dv.setUint32(20, this.stores.length, true);
		dv.setUint32(24, this.computeSchemaHash(), true);
		dv.setUint32(28, 0, true);
		let off = 32;
		const writeBytes = (arr, byteLen) => {
			if (byteLen > 0) out.set(new Uint8Array(arr.buffer, arr.byteOffset, byteLen), off);
			const nextOff = off + byteLen + 7 & -8;
			for (let p = off + byteLen; p < nextOff; p++) out[p] = 0;
			off = nextOff;
		};
		writeBytes(this.masks, count * 4);
		writeBytes(this.entities, count * 4);
		writeBytes(this.freeHandles, freeCount * 4);
		writeBytes(this.handleToSlot, nextHandle * 4);
		writeBytes(this.handleGen, nextHandle * 2);
		for (let i = 0; i < this.stores.length; i++) {
			const st = this.stores[i];
			if (st.def.isTag) continue;
			const fields = st.def.fields;
			for (let f = 0; f < fields.length; f++) {
				const col = st.columns[fields[f]];
				writeBytes(col, count * col.BYTES_PER_ELEMENT);
			}
		}
		return out;
	}
	/**
	* Restore `SoaWorld` in-place from a snapshot produced by `world.snapshot()`.
	* Preserves all compiled `world.select()` / `world.store()` column views and generational `EntityId` validity.
	*/
	restore(snapshot) {
		if (!snapshot || snapshot.byteLength < 32) throw new Error("SoaWorld.restore: invalid snapshot buffer (< 32 bytes)");
		const dv = new DataView(snapshot.buffer, snapshot.byteOffset, snapshot.byteLength);
		const magic = dv.getUint32(0, true);
		const version = dv.getUint32(4, true);
		if (magic !== 0x414f5348 || version !== 1) throw new Error("SoaWorld.restore: unrecognized HSOA snapshot header");
		const snapCount = dv.getUint32(8, true);
		const snapNextHandle = dv.getUint32(12, true);
		const snapFreeCount = dv.getUint32(16, true);
		const snapStores = dv.getUint32(20, true);
		const snapSchema = dv.getUint32(24, true);
		if (snapStores !== this.stores.length || snapSchema !== this.computeSchemaHash()) throw new Error("SoaWorld.restore: registered component schema does not match snapshot");
		const expectedBytes = this.snapshotByteLength(snapCount, snapNextHandle, snapFreeCount);
		if (snapshot.byteLength < expectedBytes) throw new Error(`SoaWorld.restore: truncated snapshot (${snapshot.byteLength} < ${expectedBytes})`);
		const prevCount = this.count;
		const prevNextHandle = this.nextHandle;
		this.ensureCapacity(Math.max(16, snapCount));
		this.ensureHandleCapacity(Math.max(16, snapNextHandle, snapFreeCount));
		let off = 32;
		const readBytes = (dst, byteLen) => {
			if (byteLen > 0) new Uint8Array(dst.buffer, dst.byteOffset, byteLen).set(snapshot.subarray(off, off + byteLen));
			off = off + byteLen + 7 & -8;
		};
		readBytes(this.masks, snapCount * 4);
		if (prevCount > snapCount) this.masks.fill(0, snapCount, prevCount);
		readBytes(this.entities, snapCount * 4);
		if (prevCount > snapCount) this.entities.fill(0, snapCount, prevCount);
		readBytes(this.freeHandles, snapFreeCount * 4);
		readBytes(this.handleToSlot, snapNextHandle * 4);
		this.handleToSlot.fill(-1, snapNextHandle);
		readBytes(this.handleGen, snapNextHandle * 2);
		if (prevNextHandle > snapNextHandle) this.handleGen.fill(0, snapNextHandle, prevNextHandle);
		for (let i = 0; i < this.stores.length; i++) {
			const st = this.stores[i];
			if (st.def.isTag) continue;
			const fields = st.def.fields;
			for (let f = 0; f < fields.length; f++) {
				const col = st.columns[fields[f]];
				readBytes(col, snapCount * col.BYTES_PER_ELEMENT);
			}
		}
		this.count = snapCount;
		this.nextHandle = snapNextHandle;
		this.freeCount = snapFreeCount;
		this.clearEvents();
	}
	/**
	* Compute a fast deterministic 32-bit FNV-1a checksum over all live entities, masks, and active component columns
	* (canonicalizing `-0.0` in float columns for rollback netcode & replay desync verification).
	*/
	checksum() {
		const count = this.count;
		let h = 0x811c9dc5;
		const mixByte = (b) => {
			h ^= b & 255;
			h = Math.imul(h, 16777619) >>> 0;
		};
		const mixU32 = (v) => {
			mixByte(v);
			mixByte(v >>> 8);
			mixByte(v >>> 16);
			mixByte(v >>> 24);
		};
		mixU32(count);
		for (let s = 0; s < count; s++) {
			mixU32(this.masks[s]);
			mixU32(this.entities[s]);
		}
		const fDv = /* @__PURE__ */ new DataView(/* @__PURE__ */ new ArrayBuffer(8));
		for (let i = 0; i < this.stores.length; i++) {
			const st = this.stores[i];
			if (st.def.isTag) continue;
			const fields = st.def.fields;
			for (let f = 0; f < fields.length; f++) {
				const fname = fields[f];
				const kind = st.def.schema[fname];
				const col = st.columns[fname];
				if (kind === "f32") for (let s = 0; s < count; s++) {
					const v = col[s];
					fDv.setFloat32(0, v === 0 ? 0 : Number.isNaN(v) ? 0 : v, true);
					mixU32(fDv.getUint32(0, true));
				}
				else if (kind === "f64") for (let s = 0; s < count; s++) {
					const v = col[s];
					fDv.setFloat64(0, v === 0 ? 0 : Number.isNaN(v) ? 0 : v, true);
					mixU32(fDv.getUint32(0, true));
					mixU32(fDv.getUint32(4, true));
				}
				else {
					const bytes = new Uint8Array(col.buffer, col.byteOffset, count * col.BYTES_PER_ELEMENT);
					for (let b = 0; b < bytes.length; b++) mixByte(bytes[b]);
				}
			}
		}
		return h >>> 0;
	}
};
/**
* In-place zero-GC insertion/Ciura-gap Shell sort of `slots[0..count - 1]` ordered ascending by
* `depthCol[slot]`, with optional secondary tie-break ascending by `tieCol[slot]` (e.g. primary
* texture or material ID to minimize GPU batch switches on equal-depth rows).
*/
function sortSlotsByDepth(slots, count, depthCol, tieCol) {
	if (count <= 1) return;
	if (!tieCol) {
		if (count <= 48) {
			for (let i = 1; i < count; i++) {
				const s = slots[i];
				const ds = depthCol[s];
				let j = i - 1;
				while (j >= 0 && depthCol[slots[j]] > ds) {
					slots[j + 1] = slots[j];
					j--;
				}
				slots[j + 1] = s;
			}
			return;
		}
		for (let g = 0; g < CIURA_GAPS.length; g++) {
			const gap = CIURA_GAPS[g];
			if (gap >= count) continue;
			for (let i = gap; i < count; i++) {
				const s = slots[i];
				const ds = depthCol[s];
				let j = i;
				while (j >= gap && depthCol[slots[j - gap]] > ds) {
					slots[j] = slots[j - gap];
					j -= gap;
				}
				slots[j] = s;
			}
		}
		return;
	}
	if (count <= 48) {
		for (let i = 1; i < count; i++) {
			const s = slots[i];
			const ds = depthCol[s];
			const ts = tieCol[s];
			let j = i - 1;
			while (j >= 0) {
				const sj = slots[j];
				const dj = depthCol[sj];
				if (dj < ds || dj === ds && tieCol[sj] <= ts) break;
				slots[j + 1] = sj;
				j--;
			}
			slots[j + 1] = s;
		}
		return;
	}
	for (let g = 0; g < CIURA_GAPS.length; g++) {
		const gap = CIURA_GAPS[g];
		if (gap >= count) continue;
		for (let i = gap; i < count; i++) {
			const s = slots[i];
			const ds = depthCol[s];
			const ts = tieCol[s];
			let j = i;
			while (j >= gap) {
				const sj = slots[j - gap];
				const dj = depthCol[sj];
				if (dj < ds || dj === ds && tieCol[sj] <= ts) break;
				slots[j] = sj;
				j -= gap;
			}
			slots[j] = s;
		}
	}
}
/**
* Cull entities within `[minX, maxX] x [minY, maxY]` (optionally filtered by `requiredMask`)
* into `outSlots` and sort them ascending by `depthCol[slot]` with zero allocations.
*/
function cullAndSortSlots(count, xCol, yCol, depthCol, minX, minY, maxX, maxY, outSlots, maskCol, requiredMask = 0, tieCol) {
	const maxOut = outSlots.length;
	const req = requiredMask >>> 0;
	let visible = 0;
	for (let s = 0; s < count; s++) {
		if (maskCol && req !== 0 && (maskCol[s] & req) !== req) continue;
		const x = xCol[s];
		if (x < minX || x > maxX) continue;
		const y = yCol[s];
		if (y < minY || y > maxY) continue;
		if (visible >= maxOut) break;
		outSlots[visible++] = s;
	}
	sortSlotsByDepth(outSlots, visible, depthCol, tieCol);
	return visible;
}
/**
* Partition depth-sorted entity slots (`sortedSlots[0..sortedCount - 1]`) into minimal
* painter's-order `DepthBand` spans strictly interleaved between static 2.5D blockers
* (`blockerDepths[0..blockerCount - 1]`, sorted ascending).
*
* Ideal for hardware-instanced 2.5D rendering: emits only as many instanced passes as there
* are distinct blocker intervals occupied by visible entities, while clamping open-edge bands
* to actual entity depths so un-blocked sprites preserve exact painter's order. Reuses objects
* in `outBands`.
*/
function partitionDepthBands(sortedSlots, sortedCount, depthCol, blockerDepths, blockerCount, outBands) {
	if (sortedCount === 0) return 0;
	let bands = 0;
	let bIdx = 0;
	let i = 0;
	let prevBlocker = -1e400;
	while (i < sortedCount) {
		const firstDepth = depthCol[sortedSlots[i]];
		while (bIdx < blockerCount && blockerDepths[bIdx] <= firstDepth) {
			prevBlocker = blockerDepths[bIdx];
			bIdx++;
		}
		const nextBlocker = bIdx < blockerCount ? blockerDepths[bIdx] : 1e400;
		const start = i;
		i++;
		while (i < sortedCount && depthCol[sortedSlots[i]] < nextBlocker) i++;
		const end = i;
		let depth;
		if (prevBlocker === -1e400 && nextBlocker === 1e400) depth = depthCol[sortedSlots[end - 1]];
		else if (prevBlocker === -1e400) depth = Math.min(depthCol[sortedSlots[end - 1]], nextBlocker - 1e-6);
		else if (nextBlocker === 1e400) depth = Math.max(depthCol[sortedSlots[start]], prevBlocker + 1e-6);
		else depth = prevBlocker + (nextBlocker - prevBlocker) * .5;
		let band = outBands[bands];
		if (!band) {
			band = {
				start,
				end,
				depth
			};
			outBands[bands] = band;
		} else {
			band.start = start;
			band.end = end;
			band.depth = depth;
		}
		bands++;
	}
	return bands;
}
export { SoaWorld, cullAndSortSlots, defineComponent, defineEvent, defineTag, entityGeneration, entityIndex, partitionDepthBands, sortSlotsByDepth };
