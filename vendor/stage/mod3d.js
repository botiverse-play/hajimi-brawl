import { Entity, MeshRenderer, quatFromEulerXYZ, quatMultiply } from "./entity.js";
import { instantiateGltf } from "./gltf.js";
import { PhysicalMaterial3D, createBoxGeometry, createCapsuleGeometry, createPlaneGeometry, createSphereGeometry, mergeStaticMeshes3D } from "./pbr3d.js";
import { parseDataSheet } from "./save.js";
import "./physics3d.js";
// src/mod3d.ts
/**
* @holtjs/stage/mod3d — Composable 3D Prefab DataPacks, Proximity Prompts, Seats & Sandboxed Mod Kernel
*
* Brings Holt's 2D Mod-Kernel & pure-data `DataPack` philosophy natively to 3D:
*   1. Declarative `PrefabSpec3D` & `.dl` `DataSheet` compiler (`parsePrefabDataSheet3D`) — compose 3D creations
*      out of primitive geometries or `.glb` assets, PBR materials, `PhysicsWorld3D` colliders, attachment sockets,
*      `ProximityPromptSpec3D` interaction triggers, and `SeatSpec3D` occupant slots with zero-reset hot-reload!
*   2. Capability-sandboxed `ModHost3D` (`defineMod3D`, `mountMod`, `unmountMod`) — grants each 3D Mod a scoped
*      handle with isolated `mod:<id>` state persistence and deterministic LIFO teardown of all spawned entities,
*      colliders, prompts, seats, and idle GPU VRAM (`engine.gc(0)`).
*
* Zero runtime dependencies and zero static `node:*` imports (Browser, Bun, Node.js, Deno).
*/
function parseColorValue(v, fallback = 0xffffff) {
	if (typeof v === "number") return v;
	if (typeof v === "string") {
		const t = v.trim();
		if (t.startsWith("#")) return Number.parseInt(t.slice(1), 16) || 0;
		if (t.startsWith("0x") || t.startsWith("0X")) return Number.parseInt(t.slice(2), 16) || 0;
	}
	if (Array.isArray(v) && v.length >= 3) return [
		Number(v[0]) || 0,
		Number(v[1]) || 0,
		Number(v[2]) || 0
	];
	return fallback;
}
function toVec3(v, fallback = [
	0,
	0,
	0
]) {
	if (Array.isArray(v) && v.length >= 3) return [
		Number(v[0]) || 0,
		Number(v[1]) || 0,
		Number(v[2]) || 0
	];
	return [
		fallback[0],
		fallback[1],
		fallback[2]
	];
}
function toText(v, fallback = "") {
	if (v === void 0 || v === null) return fallback;
	if (Array.isArray(v)) return v.map(String).join(" ");
	return String(v);
}
function normalizePartFromRaw(raw, idx) {
	let shape;
	const rawKind = typeof raw.kind === "string" ? raw.kind : typeof raw.shape === "string" ? raw.shape : null;
	if (rawKind === "box") shape = {
		kind: "box",
		size: toVec3(raw.size, [
			1,
			1,
			1
		])
	};
	else if (rawKind === "sphere") shape = {
		kind: "sphere",
		radius: Number(raw.radius ?? .5)
	};
	else if (rawKind === "capsule") shape = {
		kind: "capsule",
		radius: Number(raw.radius ?? .35),
		length: Number(raw.length ?? 1)
	};
	else if (rawKind === "plane") shape = {
		kind: "plane",
		width: Number(raw.width ?? 1),
		height: Number(raw.height ?? 1)
	};
	else if (rawKind === "gltf" && typeof raw.assetKey === "string") shape = {
		kind: "gltf",
		assetKey: raw.assetKey
	};
	else if (rawKind === "geometry" && typeof raw.geometryKey === "string") shape = {
		kind: "geometry",
		geometryKey: raw.geometryKey
	};
	else if (raw.shape && typeof raw.shape === "object") shape = raw.shape;
	let material;
	const rm = raw.material ?? (raw.color !== void 0 ? raw : null);
	if (rm && typeof rm === "object") material = {
		color: rm.color !== void 0 ? parseColorValue(rm.color) : void 0,
		roughness: rm.roughness !== void 0 ? Number(rm.roughness) : void 0,
		metalness: rm.metalness !== void 0 ? Number(rm.metalness) : void 0,
		emissive: rm.emissive !== void 0 ? parseColorValue(rm.emissive, 0) : void 0,
		emissiveIntensity: rm.emissiveIntensity !== void 0 ? Number(rm.emissiveIntensity) : void 0,
		transmission: rm.transmission !== void 0 ? Number(rm.transmission) : void 0,
		ior: rm.ior !== void 0 ? Number(rm.ior) : void 0,
		opacity: rm.opacity !== void 0 ? Number(rm.opacity) : void 0,
		unlit: rm.unlit !== void 0 ? Boolean(rm.unlit) : void 0
	};
	return {
		name: typeof raw.name === "string" ? raw.name : `Part_${idx}`,
		shape,
		material,
		position: raw.position ? toVec3(raw.position) : void 0,
		rotationEuler: raw.rotationEuler ? toVec3(raw.rotationEuler) : void 0,
		scale: typeof raw.scale === "number" ? raw.scale : Array.isArray(raw.scale) ? toVec3(raw.scale, [
			1,
			1,
			1
		]) : void 0,
		castShadow: raw.castShadow !== void 0 ? Boolean(raw.castShadow) : void 0,
		receiveShadow: raw.receiveShadow !== void 0 ? Boolean(raw.receiveShadow) : void 0,
		children: Array.isArray(raw.children) ? raw.children.map((c, ci) => normalizePartFromRaw(c, ci)) : void 0
	};
}
function normalizePrefabFromRaw(raw) {
	if (!raw || typeof raw.id !== "string" || !raw.id.trim()) throw new Error("parsePrefabDataSheet3D: each prefab entry requires a non-empty string `id`.");
	const colliders = [];
	if (Array.isArray(raw.colliders)) for (const c of raw.colliders) {
		const k = c.kind ?? c.shape?.kind ?? "box";
		let cShape;
		if (k === "sphere") cShape = {
			kind: "sphere",
			radius: Number(c.radius ?? c.shape?.radius ?? .5)
		};
		else if (k === "capsule") cShape = {
			kind: "capsule",
			radius: Number(c.radius ?? c.shape?.radius ?? .35),
			halfHeight: Number(c.halfHeight ?? c.shape?.halfHeight ?? .5)
		};
		else cShape = {
			kind: "box",
			halfExtents: toVec3(c.halfExtents ?? c.shape?.halfExtents ?? (c.size ? [
				c.size[0] * .5,
				c.size[1] * .5,
				c.size[2] * .5
			] : [
				.5,
				.5,
				.5
			]), [
				.5,
				.5,
				.5
			])
		};
		colliders.push({
			id: typeof c.id === "string" ? c.id : void 0,
			shape: cShape,
			offset: c.offset ? toVec3(c.offset) : void 0,
			rotationEuler: c.rotationEuler ? toVec3(c.rotationEuler) : void 0,
			isTrigger: c.isTrigger !== void 0 ? Boolean(c.isTrigger) : void 0,
			layer: c.layer !== void 0 ? Number(c.layer) : void 0,
			mask: c.mask !== void 0 ? Number(c.mask) : void 0,
			tag: typeof c.tag === "string" ? c.tag : void 0
		});
	}
	return {
		id: raw.id.trim(),
		name: raw.name !== void 0 ? toText(raw.name) : raw.id.trim(),
		version: raw.version !== void 0 ? Number(raw.version) : 1,
		tags: Array.isArray(raw.tags) ? raw.tags.map(String) : void 0,
		parts: Array.isArray(raw.parts) ? raw.parts.map((p, i) => normalizePartFromRaw(p, i)) : void 0,
		colliders: colliders.length > 0 ? colliders : void 0,
		prompts: Array.isArray(raw.prompts) ? raw.prompts.map((pr, idx) => ({
			id: typeof pr.id === "string" ? pr.id : `prompt_${idx}`,
			actionText: toText(pr.actionText, "Interact"),
			objectText: pr.objectText !== void 0 ? toText(pr.objectText) : void 0,
			actionKey: pr.actionKey !== void 0 ? toText(pr.actionKey) : "interact",
			radius: pr.radius !== void 0 ? Number(pr.radius) : 2.4,
			offset: pr.offset ? toVec3(pr.offset) : void 0,
			holdDurationSec: pr.holdDurationSec !== void 0 ? Number(pr.holdDurationSec) : 0
		})) : void 0,
		seats: Array.isArray(raw.seats) ? raw.seats.map((st, idx) => ({
			id: typeof st.id === "string" ? st.id : `seat_${idx}`,
			role: st.role === "driver" || st.role === "passenger" ? st.role : "seat",
			offset: st.offset ? toVec3(st.offset) : [
				0,
				.5,
				0
			],
			exitOffset: st.exitOffset ? toVec3(st.exitOffset) : [
				-1.4,
				0,
				0
			]
		})) : void 0,
		sockets: Array.isArray(raw.sockets) ? raw.sockets.map((sk, idx) => ({
			id: typeof sk.id === "string" ? sk.id : `socket_${idx}`,
			parentPart: typeof sk.parentPart === "string" ? sk.parentPart : void 0,
			position: sk.position ? toVec3(sk.position) : void 0,
			rotationEuler: sk.rotationEuler ? toVec3(sk.rotationEuler) : void 0
		})) : void 0,
		metadata: raw.metadata && typeof raw.metadata === "object" ? raw.metadata : void 0
	};
}
/** Parse one or multiple `PrefabSpec3D` definitions from a `.dl` `DataSheet` text string! */
function parsePrefabDataSheet3D(sheetText) {
	const parsed = parseDataSheet(sheetText);
	if (!parsed || typeof parsed !== "object") return [];
	if (Array.isArray(parsed)) return parsed.map((item) => normalizePrefabFromRaw(item));
	if (Array.isArray(parsed.prefabs)) return parsed.prefabs.map((item) => normalizePrefabFromRaw(item));
	if (typeof parsed.id === "string") return [normalizePrefabFromRaw(parsed)];
	return [];
}
let _nextPrefabInstanceSeq = 1;
var PrefabRegistry3D = class {
	scene;
	physicsWorld;
	_specs = /* @__PURE__ */ new Map();
	_gltfAssets = /* @__PURE__ */ new Map();
	_geometries = /* @__PURE__ */ new Map();
	_liveInstances = /* @__PURE__ */ new Map();
	_allInstances = /* @__PURE__ */ new Map();
	_seatListeners = /* @__PURE__ */ new Set();
	constructor(options) {
		this.scene = options.scene;
		this.physicsWorld = options.physicsWorld ?? null;
	}
	registerGltfAsset(key, asset) {
		this._gltfAssets.set(key, asset);
		return this;
	}
	registerGeometry(key, geometry) {
		this._geometries.set(key, geometry);
		return this;
	}
	getSpec(prefabId) {
		return this._specs.get(prefabId);
	}
	listSpecs() {
		return Array.from(this._specs.values());
	}
	get instanceCount() {
		return this._allInstances.size;
	}
	listInstances() {
		return Array.from(this._allInstances.values());
	}
	onSeatChanged(listener) {
		this._seatListeners.add(listener);
		return () => this._seatListeners.delete(listener);
	}
	/**
	* Register (or zero-reset hot-reload!) a `PrefabSpec3D`.
	* If live instances of `spec.id` already exist and `hotReloadExisting !== false`, rebuilds their visual
	* parts, sockets, prompts, and colliders in-place without losing world transforms or active seat occupants!
	*/
	register(spec, hotReloadExisting = true) {
		const existed = this._specs.has(spec.id);
		this._specs.set(spec.id, spec);
		if (existed && hotReloadExisting) {
			const live = this._liveInstances.get(spec.id);
			if (live) for (const inst of live) inst.rebuildFromSpec(spec);
		}
		return this;
	}
	registerFromDataSheet(sheetText, hotReloadExisting = true) {
		const specs = parsePrefabDataSheet3D(sheetText);
		for (const s of specs) this.register(s, hotReloadExisting);
		return specs;
	}
	spawn(prefabId, options = {}) {
		const spec = this._specs.get(prefabId);
		if (!spec) throw new Error(`PrefabRegistry3D.spawn: unknown prefab "${prefabId}".`);
		const instanceId = `${prefabId}#${_nextPrefabInstanceSeq++}`;
		const root = new Entity(options.name ?? spec.name ?? spec.id);
		if (options.position) root.transform.setPosition(options.position[0], options.position[1], options.position[2]);
		if (options.rotationQuaternion) root.transform.setRotationQuaternion(options.rotationQuaternion[0], options.rotationQuaternion[1], options.rotationQuaternion[2], options.rotationQuaternion[3]);
		else if (options.rotationEuler) root.transform.setRotationEuler(options.rotationEuler[0], options.rotationEuler[1], options.rotationEuler[2]);
		if (options.scale !== void 0) {
			if (typeof options.scale === "number") root.transform.setScale(options.scale, options.scale, options.scale);
			else root.transform.setScale(options.scale[0], options.scale[1], options.scale[2]);
		}
		if (options.parent) options.parent.addChild(root);
		else this.scene.addRootEntity(root);
		const inst = new InternalPrefabInstance(instanceId, spec, root, this, (s) => this._buildGeometryForShape(s), (k) => this._gltfAssets.get(k), (ev) => {
			for (const fn of this._seatListeners) fn(ev);
		}, () => {
			this._allInstances.delete(instanceId);
			this._liveInstances.get(prefabId)?.delete(inst);
		});
		inst.rebuildFromSpec(spec);
		let set = this._liveInstances.get(prefabId);
		if (!set) {
			set = /* @__PURE__ */ new Set();
			this._liveInstances.set(prefabId, set);
		}
		set.add(inst);
		this._allInstances.set(instanceId, inst);
		return inst;
	}
	/** Query all nearby `ProximityPromptSpec3D` affordances within their activation radius around `actorWorldPos`, sorted nearest-first. */
	queryNearbyPrompts(actorWorldPos) {
		const hits = [];
		for (const inst of this._allInstances.values()) {
			if (!inst.root.isActiveInHierarchy) continue;
			for (const pr of inst.prompts) {
				const off = pr.offset ?? [
					0,
					0,
					0
				];
				const wp = inst.root.transform.localToWorld(off);
				const dist = Math.hypot(wp[0] - actorWorldPos[0], wp[1] - actorWorldPos[1], wp[2] - actorWorldPos[2]);
				if (dist <= (pr.radius ?? 2.4)) hits.push({
					instanceId: inst.instanceId,
					prefabId: inst.prefabId,
					instance: inst,
					spec: pr,
					worldPosition: wp,
					distance: dist
				});
			}
		}
		hits.sort((a, b) => a.distance - b.distance);
		return hits;
	}
	_buildGeometryForShape(shape) {
		if (shape.kind === "box") {
			const sz = shape.size ?? [
				1,
				1,
				1
			];
			return createBoxGeometry(sz[0], sz[1], sz[2]);
		}
		if (shape.kind === "sphere") return createSphereGeometry(shape.radius ?? .5, shape.widthSegments ?? 24, shape.heightSegments ?? 16);
		if (shape.kind === "capsule") return createCapsuleGeometry(shape.radius ?? .35, shape.length ?? 1, 10, 20);
		if (shape.kind === "plane") return createPlaneGeometry(shape.width ?? 1, shape.height ?? 1);
		if (shape.kind === "geometry") return this._geometries.get(shape.geometryKey) ?? null;
		return null;
	}
};
var InternalPrefabInstance = class {
	instanceId;
	prefabId;
	root;
	colliders = [];
	sockets = /* @__PURE__ */ new Map();
	seats = /* @__PURE__ */ new Map();
	prompts = [];
	_visualContainer = null;
	_colliderSpecs = [];
	_disposed = false;
	_registry;
	_buildGeom;
	_getGltf;
	_emitSeat;
	_onDispose;
	constructor(instanceId, spec, root, registry, buildGeom, getGltf, emitSeat, onDispose) {
		this.instanceId = instanceId;
		this.prefabId = spec.id;
		this.root = root;
		this._registry = registry;
		this._buildGeom = buildGeom;
		this._getGltf = getGltf;
		this._emitSeat = emitSeat;
		this._onDispose = onDispose;
	}
	rebuildFromSpec(spec) {
		if (this._disposed) return;
		const savedSeatOccupants = /* @__PURE__ */ new Map();
		for (const [sid, st] of this.seats) {
			if (st.occupant && !st.occupant.isDestroyed) {
				savedSeatOccupants.set(sid, st.occupant);
				st.seatEntity.removeChild(st.occupant);
			}
			st.seatEntity.destroy();
		}
		this.seats.clear();
		const savedSocketChildren = /* @__PURE__ */ new Map();
		for (const [skId, skEnt] of this.sockets) {
			const externalKids = skEnt.children.slice();
			for (const k of externalKids) skEnt.removeChild(k);
			if (externalKids.length > 0) savedSocketChildren.set(skId, externalKids);
		}
		this.sockets.clear();
		if (this._visualContainer) {
			this._visualContainer.destroy();
			this._visualContainer = null;
		}
		this._clearColliders();
		const visRoot = new Entity("__PrefabVisuals");
		this.root.addChild(visRoot);
		this._visualContainer = visRoot;
		const partsByName = /* @__PURE__ */ new Map();
		const buildPart = (pSpec, parent) => {
			const pEnt = new Entity(pSpec.name);
			if (pSpec.position) pEnt.transform.setPosition(pSpec.position[0], pSpec.position[1], pSpec.position[2]);
			if (pSpec.rotationEuler) pEnt.transform.setRotationEuler(pSpec.rotationEuler[0], pSpec.rotationEuler[1], pSpec.rotationEuler[2]);
			if (pSpec.scale !== void 0) {
				if (typeof pSpec.scale === "number") pEnt.transform.setScale(pSpec.scale, pSpec.scale, pSpec.scale);
				else pEnt.transform.setScale(pSpec.scale[0], pSpec.scale[1], pSpec.scale[2]);
			}
			parent.addChild(pEnt);
			partsByName.set(pSpec.name, pEnt);
			if (pSpec.shape) {
				if (pSpec.shape.kind === "gltf") {
					const gltfAsset = this._getGltf(pSpec.shape.assetKey);
					if (gltfAsset) {
						const inst = instantiateGltf(gltfAsset, { rootName: `${pSpec.name}_gltf` });
						pEnt.addChild(inst.root);
					}
				} else {
					const geom = this._buildGeom(pSpec.shape);
					if (geom) {
						const mr = pEnt.addComponent(MeshRenderer);
						mr.geometry = geom;
						const matOpts = { ...pSpec.material ?? {} };
						mr.material = new PhysicalMaterial3D(matOpts);
						if (pSpec.castShadow !== void 0) mr.castShadow = pSpec.castShadow;
						if (pSpec.receiveShadow !== void 0) mr.receiveShadow = pSpec.receiveShadow;
					}
				}
			}
			if (pSpec.children) for (const c of pSpec.children) buildPart(c, pEnt);
		};
		if (spec.parts) for (const p of spec.parts) buildPart(p, visRoot);
		if (spec.sockets) for (const sk of spec.sockets) {
			const host = sk.parentPart && partsByName.get(sk.parentPart) || visRoot;
			const skEnt = new Entity(`Socket_${sk.id}`);
			if (sk.position) skEnt.transform.setPosition(sk.position[0], sk.position[1], sk.position[2]);
			if (sk.rotationEuler) skEnt.transform.setRotationEuler(sk.rotationEuler[0], sk.rotationEuler[1], sk.rotationEuler[2]);
			host.addChild(skEnt);
			this.sockets.set(sk.id, skEnt);
			const prevKids = savedSocketChildren.get(sk.id);
			if (prevKids) for (const k of prevKids) skEnt.addChild(k);
		}
		if (spec.seats) for (const st of spec.seats) {
			const seatEnt = new Entity(`Seat_${st.id}`);
			const off = st.offset ?? [
				0,
				.5,
				0
			];
			seatEnt.transform.setPosition(off[0], off[1], off[2]);
			this.root.addChild(seatEnt);
			const state = {
				spec: st,
				seatEntity: seatEnt,
				occupant: null
			};
			this.seats.set(st.id, state);
			const prevOcc = savedSeatOccupants.get(st.id);
			if (prevOcc) {
				seatEnt.addChild(prevOcc);
				prevOcc.transform.setPosition(0, 0, 0);
				state.occupant = prevOcc;
			}
		}
		this.prompts = spec.prompts ? spec.prompts.slice() : [];
		this._colliderSpecs = spec.colliders ? spec.colliders.slice() : [];
		if (this._registry.physicsWorld && this._colliderSpecs.length > 0) {
			for (let i = 0; i < this._colliderSpecs.length; i++) {
				const cs = this._colliderSpecs[i];
				const col = this._registry.physicsWorld.addCollider({
					id: cs.id ? `${this.instanceId}.${cs.id}` : `${this.instanceId}.col_${i}`,
					shape: cs.shape,
					isTrigger: cs.isTrigger,
					layer: cs.layer,
					mask: cs.mask,
					tag: cs.tag ?? this.prefabId,
					entity: this.root,
					userData: {
						prefabId: this.prefabId,
						instanceId: this.instanceId
					}
				});
				this.colliders.push(col);
			}
			this.syncColliders();
		}
	}
	syncColliders() {
		const rootQ = this.root.transform.getWorldRotationQuaternion();
		const localQ = [
			0,
			0,
			0,
			1
		];
		const worldQ = [
			0,
			0,
			0,
			1
		];
		for (let i = 0; i < this.colliders.length; i++) {
			const col = this.colliders[i];
			const cs = this._colliderSpecs[i];
			const off = cs?.offset ?? [
				0,
				0,
				0
			];
			const wp = this.root.transform.localToWorld(off);
			col.setPosition(wp[0], wp[1], wp[2]);
			if (cs?.rotationEuler) {
				quatFromEulerXYZ(localQ, cs.rotationEuler[0], cs.rotationEuler[1], cs.rotationEuler[2]);
				quatMultiply(worldQ, rootQ, localQ);
				col.setRotationQuaternion(worldQ[0], worldQ[1], worldQ[2], worldQ[3]);
			} else col.setRotationQuaternion(rootQ[0], rootQ[1], rootQ[2], rootQ[3]);
		}
	}
	occupySeat(seatId, actor) {
		const st = this.seats.get(seatId);
		if (!st || st.occupant) return false;
		st.seatEntity.addChild(actor);
		actor.transform.setPosition(0, 0, 0);
		actor.transform.setRotationQuaternion(0, 0, 0, 1);
		st.occupant = actor;
		this._emitSeat({
			instance: this,
			seatId,
			occupant: actor,
			previousOccupant: null
		});
		return true;
	}
	vacateSeat(seatId) {
		const st = this.seats.get(seatId);
		if (!st || !st.occupant) return null;
		const occ = st.occupant;
		st.occupant = null;
		const exitOff = st.spec.exitOffset ?? [
			-1.4,
			0,
			0
		];
		const exitWorld = this.root.transform.localToWorld(exitOff);
		st.seatEntity.removeChild(occ);
		this._registry.scene.addRootEntity(occ);
		occ.transform.setPosition(exitWorld[0], exitWorld[1], exitWorld[2]);
		const rootQ = this.root.transform.getWorldRotationQuaternion();
		occ.transform.setRotationQuaternion(rootQ[0], rootQ[1], rootQ[2], rootQ[3]);
		this._emitSeat({
			instance: this,
			seatId,
			occupant: null,
			previousOccupant: occ
		});
		return {
			occupant: occ,
			exitPosition: exitWorld
		};
	}
	_clearColliders() {
		if (this._registry.physicsWorld) for (const c of this.colliders) this._registry.physicsWorld.removeCollider(c);
		this.colliders.length = 0;
	}
	dispose() {
		if (this._disposed) return;
		this._disposed = true;
		for (const [sid] of this.seats) this.vacateSeat(sid);
		this._clearColliders();
		if (!this.root.isDestroyed) this.root.destroy();
		this._onDispose();
	}
};
function defineMod3D(definition) {
	if (!definition.id || !definition.id.trim()) throw new Error("defineMod3D: `id` must be a non-empty string.");
	return definition;
}
var ModHost3D = class {
	scene;
	engine;
	physicsWorld;
	prefabs;
	_defaultPerms;
	_mounted = /* @__PURE__ */ new Map();
	_modStores = /* @__PURE__ */ new Map();
	constructor(options) {
		this.scene = options.scene;
		this.engine = options.engine ?? options.scene.engine ?? null;
		this.physicsWorld = options.physicsWorld ?? null;
		this.prefabs = options.prefabs ?? new PrefabRegistry3D({
			scene: this.scene,
			physicsWorld: this.physicsWorld
		});
		this._defaultPerms = options.defaultPermissions ?? [
			"prefabs",
			"entities",
			"physics",
			"prompts",
			"storage"
		];
	}
	get mountedModIds() {
		return Array.from(this._mounted.keys());
	}
	isMounted(modId) {
		return this._mounted.has(modId);
	}
	mountMod(mod) {
		if (this._mounted.has(mod.id)) this.unmountMod(mod.id);
		const perms = new Set(mod.permissions ?? this._defaultPerms);
		const requirePerm = (p) => {
			if (!perms.has(p)) throw new Error(`ModHost3D: mod "${mod.id}" lacks "${p}" permission.`);
		};
		let kv = this._modStores.get(mod.id);
		if (!kv) {
			kv = /* @__PURE__ */ new Map();
			this._modStores.set(mod.id, kv);
		}
		const cleanups = [];
		const tickHandlers = /* @__PURE__ */ new Set();
		const promptHandlers = /* @__PURE__ */ new Set();
		const ctx = {
			modId: mod.id,
			permissions: perms,
			storage: {
				get: (key, fallback) => {
					requirePerm("storage");
					return kv.has(key) ? kv.get(key) : fallback;
				},
				set: (key, value) => {
					requirePerm("storage");
					kv.set(key, structuredClone(value));
				},
				delete: (key) => {
					requirePerm("storage");
					return kv.delete(key);
				},
				clear: () => {
					requirePerm("storage");
					kv.clear();
				},
				snapshot: () => {
					requirePerm("storage");
					return Object.fromEntries(kv.entries());
				}
			},
			registerPrefab: (spec) => {
				requirePerm("prefabs");
				this.prefabs.register(spec);
			},
			registerPrefabsFromDataSheet: (sheetText) => {
				requirePerm("prefabs");
				return this.prefabs.registerFromDataSheet(sheetText);
			},
			spawnPrefab: (prefabId, opts) => {
				requirePerm("prefabs");
				const inst = this.prefabs.spawn(prefabId, opts);
				cleanups.push(() => inst.dispose());
				return inst;
			},
			createEntity: (name = "ModEntity", parent = null) => {
				requirePerm("entities");
				const ent = new Entity(name);
				if (parent) parent.addChild(ent);
				else this.scene.addRootEntity(ent);
				cleanups.push(() => {
					if (!ent.isDestroyed) ent.destroy();
				});
				return ent;
			},
			addCollider: (collider) => {
				requirePerm("physics");
				if (!this.physicsWorld) throw new Error(`ModHost3D: mod "${mod.id}" called addCollider without an attached PhysicsWorld3D.`);
				this.physicsWorld.addCollider(collider);
				cleanups.push(() => {
					this.physicsWorld?.removeCollider(collider);
				});
				return collider;
			},
			onTick: (fn) => {
				tickHandlers.add(fn);
				return () => tickHandlers.delete(fn);
			},
			onPromptTriggered: (fn) => {
				requirePerm("prompts");
				promptHandlers.add(fn);
				return () => promptHandlers.delete(fn);
			},
			onDispose: (fn) => {
				cleanups.push(fn);
			}
		};
		const record = {
			definition: mod,
			cleanups,
			tickHandlers,
			promptHandlers
		};
		this._mounted.set(mod.id, record);
		const teardownFn = mod.setup(ctx);
		if (typeof teardownFn === "function") cleanups.push(teardownFn);
		return this;
	}
	/**
	* Unmount `modId`, running every registered entity/prefab/collider/subscription cleanup in LIFO order
	* and optionally reclaiming idle GPU buffers via `engine.gc(0)`.
	*/
	unmountMod(modId, runGpuGc = true) {
		const rec = this._mounted.get(modId);
		if (!rec) return {
			freedBuffers: 0,
			freedTextures: 0
		};
		this._mounted.delete(modId);
		rec.tickHandlers.clear();
		rec.promptHandlers.clear();
		for (let i = rec.cleanups.length - 1; i >= 0; i--) try {
			rec.cleanups[i]();
		} catch {}
		rec.cleanups.length = 0;
		if (runGpuGc && this.engine) return this.engine.gc(0);
		return {
			freedBuffers: 0,
			freedTextures: 0
		};
	}
	/** Step all active mounted Mods' `onTick(dt)` callbacks. */
	step(dt) {
		for (const rec of this._mounted.values()) for (const fn of rec.tickHandlers) fn(dt);
	}
	/** Trigger the nearest proximity prompt (or an explicit `ProximityPromptHit3D`) for `actor`. */
	triggerPrompt(hit, actor) {
		const ev = {
			hit,
			actor
		};
		for (const rec of this._mounted.values()) for (const fn of rec.promptHandlers) fn(ev);
	}
	/** Export all mounted/stored `mod:<id>` namespaces into a plain object ready for `@holtjs/stage/save` envelopes! */
	exportModStorage() {
		const out = {};
		for (const [modId, kv] of this._modStores) if (kv.size > 0) out[`mod:${modId}`] = Object.fromEntries(kv.entries());
		return out;
	}
	/** Restore `mod:<id>` isolated namespaces from a loaded save payload. */
	importModStorage(data) {
		for (const [ns, entries] of Object.entries(data)) {
			if (!ns.startsWith("mod:") || !entries || typeof entries !== "object") continue;
			const modId = ns.slice(4);
			let kv = this._modStores.get(modId);
			if (!kv) {
				kv = /* @__PURE__ */ new Map();
				this._modStores.set(modId, kv);
			} else kv.clear();
			for (const [k, v] of Object.entries(entries)) kv.set(k, structuredClone(v));
		}
	}
};
/**
* Velocity-lookahead 3D open-world block streamer with two-tier `'active'` <-> `'hlod'` hysteresis
* and live single-block `invalidateChunk` / `markPositionDirty` hot-rebuilding for dynamic runtime model edits.
*/
var ChunkStreamer3D = class {
	scene;
	engine;
	physicsWorld;
	chunkSize;
	activeRadius;
	hlodRadius;
	unloadMargin;
	lookaheadSec;
	maxLookaheadDistance;
	autoGcIdleFrames;
	_loadActive;
	_loadHlod;
	_resident = /* @__PURE__ */ new Map();
	constructor(options) {
		this.scene = options.scene;
		this.engine = options.engine ?? options.scene.engine ?? null;
		this.physicsWorld = options.physicsWorld ?? null;
		this.chunkSize = Math.max(1, options.chunkSize ?? 64);
		this.activeRadius = Math.max(this.chunkSize * .5, options.activeRadius);
		const hasHlod = Boolean(options.loadHlodChunk);
		this.hlodRadius = hasHlod ? Math.max(this.activeRadius, options.hlodRadius ?? this.activeRadius * 2.5) : this.activeRadius;
		this.unloadMargin = Math.max(0, options.unloadMargin ?? this.chunkSize * .25);
		this.lookaheadSec = Math.max(0, options.lookaheadSec ?? .75);
		this.maxLookaheadDistance = Math.max(0, options.maxLookaheadDistance ?? this.chunkSize * 1.5);
		this.autoGcIdleFrames = options.autoGcIdleFrames === void 0 ? 2 : options.autoGcIdleFrames;
		this._loadActive = options.loadActiveChunk;
		this._loadHlod = options.loadHlodChunk ?? null;
	}
	get activeChunkCount() {
		let n = 0;
		for (const r of this._resident.values()) if (r.state === "active") n++;
		return n;
	}
	get hlodChunkCount() {
		let n = 0;
		for (const r of this._resident.values()) if (r.state === "hlod") n++;
		return n;
	}
	coordOf(cx, cz) {
		const ix = cx | 0;
		const iz = cz | 0;
		return {
			cx: ix,
			cz: iz,
			key: `${ix}:${iz}`,
			centerX: (ix + .5) * this.chunkSize,
			centerZ: (iz + .5) * this.chunkSize
		};
	}
	worldToChunk(x, z) {
		return this.coordOf(Math.floor(x / this.chunkSize), Math.floor(z / this.chunkSize));
	}
	getChunkState(cx, cz) {
		return this._resident.get(`${cx | 0}:${cz | 0}`)?.state ?? null;
	}
	getActivePayload(cx, cz) {
		const rec = this._resident.get(`${cx | 0}:${cz | 0}`);
		return rec && rec.state === "active" && rec.activePayload ? rec.activePayload : void 0;
	}
	_disposePayload(payload) {
		if (!payload) return;
		if (payload.colliders && this.physicsWorld) for (let i = 0; i < payload.colliders.length; i++) this.physicsWorld.removeCollider(payload.colliders[i]);
		if (payload.root && !payload.root.isDestroyed) payload.root.destroy();
		payload.dispose?.();
	}
	_attachRootIfUnparented(payload) {
		if (payload?.root && !payload.root.isDestroyed && !payload.root.parent && !payload.root.scene) this.scene.addRootEntity(payload.root);
		if (payload?.colliders && this.physicsWorld) for (let i = 0; i < payload.colliders.length; i++) this.physicsWorld.addCollider(payload.colliders[i]);
	}
	/**
	* Update resident `'active'` and `'hlod'` blocks around `focusPosition` with velocity-capsule lookahead
	* so high-speed vehicles pre-stream blocks ahead along their travel vector without dropping rear blocks early.
	*/
	update(focusPosition, velocity = [
		0,
		0,
		0
	]) {
		const fx = focusPosition[0];
		const fz = focusPosition[2];
		let lx = velocity[0] * this.lookaheadSec;
		let lz = velocity[2] * this.lookaheadSec;
		const lDist = Math.hypot(lx, lz);
		if (lDist > this.maxLookaheadDistance && lDist > 1e-6) {
			const k = this.maxLookaheadDistance / lDist;
			lx *= k;
			lz *= k;
		}
		const px = fx + lx;
		const pz = fz + lz;
		const hasHlod = this._loadHlod !== null && this.hlodRadius > this.activeRadius;
		const outerLoadR = hasHlod ? this.hlodRadius : this.activeRadius;
		const outerKeepR = outerLoadR + this.unloadMargin;
		const activeKeepR = this.activeRadius + this.unloadMargin;
		const minWorldX = Math.min(fx, px) - outerLoadR;
		const maxWorldX = Math.max(fx, px) + outerLoadR;
		const minWorldZ = Math.min(fz, pz) - outerLoadR;
		const maxWorldZ = Math.max(fz, pz) + outerLoadR;
		const minCx = Math.floor(minWorldX / this.chunkSize);
		const maxCx = Math.floor(maxWorldX / this.chunkSize);
		const minCz = Math.floor(minWorldZ / this.chunkSize);
		const maxCz = Math.floor(maxWorldZ / this.chunkSize);
		const effDist = (coord) => {
			const dCur = Math.hypot(coord.centerX - fx, coord.centerZ - fz);
			const dPred = Math.hypot(coord.centerX - px, coord.centerZ - pz);
			return Math.min(dCur, dPred);
		};
		let loadedActive = 0;
		let loadedHlod = 0;
		let unloaded = 0;
		for (const [key, rec] of Array.from(this._resident.entries())) {
			const d = effDist(rec.coord);
			if (rec.state === "active") {
				if (d <= activeKeepR) continue;
				this._disposePayload(rec.activePayload);
				rec.activePayload = null;
				if (hasHlod && d <= outerKeepR) {
					const hp = this._loadHlod(rec.coord);
					this._attachRootIfUnparented(hp);
					rec.state = "hlod";
					rec.hlodPayload = hp;
					loadedHlod++;
				} else {
					this._resident.delete(key);
					unloaded++;
				}
			} else if (d <= this.activeRadius) {
				this._disposePayload(rec.hlodPayload);
				rec.hlodPayload = null;
				const ap = this._loadActive(rec.coord);
				this._attachRootIfUnparented(ap);
				rec.state = "active";
				rec.activePayload = ap;
				loadedActive++;
			} else if (d > outerKeepR) {
				this._disposePayload(rec.hlodPayload);
				rec.hlodPayload = null;
				this._resident.delete(key);
				unloaded++;
			}
		}
		for (let cz = minCz; cz <= maxCz; cz++) for (let cx = minCx; cx <= maxCx; cx++) {
			const key = `${cx}:${cz}`;
			if (this._resident.has(key)) continue;
			const coord = this.coordOf(cx, cz);
			const d = effDist(coord);
			if (d <= this.activeRadius) {
				const ap = this._loadActive(coord);
				this._attachRootIfUnparented(ap);
				this._resident.set(key, {
					coord,
					state: "active",
					activePayload: ap,
					hlodPayload: null
				});
				loadedActive++;
			} else if (hasHlod && d <= this.hlodRadius) {
				const hp = this._loadHlod(coord);
				this._attachRootIfUnparented(hp);
				this._resident.set(key, {
					coord,
					state: "hlod",
					activePayload: null,
					hlodPayload: hp
				});
				loadedHlod++;
			}
		}
		let gcResult = null;
		if (unloaded > 0 && this.engine && this.autoGcIdleFrames !== null) gcResult = this.engine.gc(this.autoGcIdleFrames);
		return {
			activeCount: this.activeChunkCount,
			hlodCount: this.hlodChunkCount,
			loadedActive,
			loadedHlod,
			unloaded,
			gcResult
		};
	}
	/**
	* Hot-rebuild block `(cx, cz)` in-place at its current LOD tier (`'active'` or `'hlod'`) when models/prefabs
	* are dynamically added or edited inside a live running world without restarting or reloading adjacent blocks.
	*/
	invalidateChunk(cx, cz) {
		const rec = this._resident.get(`${cx | 0}:${cz | 0}`);
		if (!rec) return null;
		if (rec.state === "active") {
			this._disposePayload(rec.activePayload);
			const ap = this._loadActive(rec.coord);
			this._attachRootIfUnparented(ap);
			rec.activePayload = ap;
			return "active";
		}
		this._disposePayload(rec.hlodPayload);
		const hp = this._loadHlod ? this._loadHlod(rec.coord) : null;
		this._attachRootIfUnparented(hp);
		rec.hlodPayload = hp;
		return "hlod";
	}
	/** Convenience wrapper around `invalidateChunk` resolving world `(x, z)` coordinates to its owning block. */
	markPositionDirty(x, z) {
		const c = this.worldToChunk(x, z);
		return this.invalidateChunk(c.cx, c.cz);
	}
	/** Unload all resident `'active'` and `'hlod'` blocks and optionally reclaim GPU buffers. */
	clear(runGpuGc = true) {
		for (const rec of this._resident.values()) {
			this._disposePayload(rec.activePayload);
			this._disposePayload(rec.hlodPayload);
		}
		this._resident.clear();
		if (runGpuGc && this.engine) this.engine.gc(0);
	}
};
export { ChunkStreamer3D, ModHost3D, PrefabRegistry3D, defineMod3D, mergeStaticMeshes3D, parsePrefabDataSheet3D };
