// src/surfaces.ts
const SURFACE_BAND = {
	/** Base world / canvas input (movement, interaction, camera zoom). */
	world: 100,
	/** Passive non-blocking HUD cards & contextual hints. */
	hud: 200,
	/** Active workspaces, docked editors & fullscreen modes. */
	workspace: 400,
	/** Guided coach-mark tours (map-scoped or global). */
	tour: 500,
	/** Blocking dialogs, modals, drawers & floating windows. */
	modal: 600,
	/** Non-modal floating popovers, panels & sheets. */
	popover: 700,
	/** Transient menus, dropdowns, select lists & inline pickers. */
	menu: 800,
	/** Blocking confirmation dialogs & critical alerts. */
	confirm: 900,
	/** Full-screen opaque loading, transition & connection-failure covers. */
	cover: 950,
	/** Raw key capture (e.g. keybinding recorder). */
	capture: 1e3
};
function resolveSurfacePriority(band) {
	if (typeof band === "number") return Number.isFinite(band) ? band : SURFACE_BAND.modal;
	return SURFACE_BAND[band] ?? SURFACE_BAND.modal;
}
/**
* Canonical pure mapping from `SURFACE_BAND` priority to base root-DOM `z-index`.
* Allocates strictly disjoint z-index ranges across bands so DOM companions and overlays
* never interleave across semantic priority boundaries.
*/
function surfacePriorityToDomZ(priority) {
	if (priority < SURFACE_BAND.hud) return 10;
	if (priority < SURFACE_BAND.workspace) return 20;
	if (priority < SURFACE_BAND.tour) {
		if (priority < SURFACE_BAND.workspace + 10) return 40 + (priority - SURFACE_BAND.workspace);
		if (priority < SURFACE_BAND.workspace + 50) return 50;
		if (priority < SURFACE_BAND.workspace + 60) return 59;
		if (priority < SURFACE_BAND.workspace + 70) return 60;
		return 62;
	}
	if (priority < SURFACE_BAND.modal) return 72;
	if (priority < SURFACE_BAND.popover) {
		const off = priority - SURFACE_BAND.modal;
		if (off <= 0) return 78;
		if (off === 1) return 80;
		if (off === 2) return 82;
		if (off === 3) return 85;
		if (off < 10) return 90;
		return 100;
	}
	if (priority < SURFACE_BAND.confirm) return 200;
	if (priority < SURFACE_BAND.cover) return 250;
	return 2e3;
}
function domZBucketCap(priority) {
	if (priority < SURFACE_BAND.hud) return 14;
	if (priority < SURFACE_BAND.workspace) return 24;
	if (priority < SURFACE_BAND.workspace + 10) return 49;
	if (priority < SURFACE_BAND.workspace + 50) return 50;
	if (priority < SURFACE_BAND.tour) return 69;
	if (priority < SURFACE_BAND.modal) return 77;
	if (priority < SURFACE_BAND.popover) {
		const off = priority - SURFACE_BAND.modal;
		if (off <= 3) return 87;
		if (off < 10) return 94;
		return 199;
	}
	if (priority < SURFACE_BAND.confirm) return 249;
	if (priority < SURFACE_BAND.cover) return 295;
	return 2099;
}
/**
* Compute strictly monotonic root-DOM `z-index` assignments for active surfaces from their
* `(priority, seq)` order (ascending = back to front). Ties within the same band advance
* by the previous surface's `span` (clamped within `[base, cap]` so cross-band monotonicity holds).
*/
function computeSurfaceDomZ(entries) {
	const out = /* @__PURE__ */ new Map();
	if (!entries.length) return out;
	const sorted = [...entries].sort((a, b) => {
		if (a.priority !== b.priority) return a.priority - b.priority;
		if (a.seq !== b.seq) return a.seq - b.seq;
		return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
	});
	let prevEnd = -1e400;
	let prevCap = -1e400;
	for (let i = 0; i < sorted.length; i++) {
		const item = sorted[i];
		const span = Math.max(1, Math.floor(item.span ?? 1));
		const base = surfacePriorityToDomZ(item.priority);
		const cap = domZBucketCap(item.priority);
		const candidate = cap === prevCap ? Math.max(base, prevEnd) : base;
		const maxStart = Math.max(base, cap - (span - 1));
		const z = Math.min(maxStart, candidate);
		out.set(item.id, z);
		prevEnd = z + span;
		prevCap = cap;
	}
	return out;
}
function compareDesc(a, b) {
	if (a.priority !== b.priority) return b.priority - a.priority;
	return b.seq - a.seq;
}
function createSurfaceTree(opts) {
	const nodes = /* @__PURE__ */ new Map();
	const listeners = /* @__PURE__ */ new Set();
	const evaluating = /* @__PURE__ */ new Set();
	const evaluatingBarrier = /* @__PURE__ */ new Set();
	let nextSeq = 1;
	let nextAutoId = 1;
	let nextToken = 1;
	function notify() {
		if (!listeners.size) return;
		for (const fn of [...listeners]) try {
			fn();
		} catch (err) {
			opts?.onError?.("subscribe", err);
		}
	}
	function resolveBarrier(entry) {
		if (typeof entry.barrier !== "function") return entry.barrier;
		if (evaluatingBarrier.has(entry.id)) return "none";
		evaluatingBarrier.add(entry.id);
		try {
			const b = entry.barrier();
			return b === "modal" || b === "fullscreen" ? b : "none";
		} catch (err) {
			opts?.onError?.(entry.id, err);
			return "none";
		} finally {
			evaluatingBarrier.delete(entry.id);
		}
	}
	function isOwnAndParentEnabled(entry) {
		if (evaluating.has(entry.id)) return false;
		evaluating.add(entry.id);
		try {
			if (entry.parent) {
				const p = nodes.get(entry.parent);
				if (!p || !isOwnAndParentEnabled(p)) return false;
			}
			if (entry.enabled) try {
				if (!entry.enabled()) return false;
			} catch (err) {
				opts?.onError?.(entry.id, err);
				return false;
			}
			return true;
		} finally {
			evaluating.delete(entry.id);
		}
	}
	function hasMapScopeInChain(entry) {
		const seen = /* @__PURE__ */ new Set();
		let cur = entry;
		while (cur && !seen.has(cur.id)) {
			if (cur.scope === "map") return true;
			seen.add(cur.id);
			cur = cur.parent ? nodes.get(cur.parent) : void 0;
		}
		return false;
	}
	function hasActiveGlobalFullscreen() {
		for (const entry of nodes.values()) {
			if (entry.scope !== "global") continue;
			if (resolveBarrier(entry) !== "fullscreen") continue;
			if (hasMapScopeInChain(entry)) continue;
			if (isOwnAndParentEnabled(entry)) return true;
		}
		return false;
	}
	function getGlobalFullscreen(cache) {
		if (cache.value === null) cache.value = hasActiveGlobalFullscreen();
		return cache.value;
	}
	function isEntryActive(entry, globalFsCache) {
		if (evaluating.has(entry.id)) return false;
		evaluating.add(entry.id);
		try {
			if (entry.parent) {
				const p = nodes.get(entry.parent);
				if (!p || !isEntryActive(p, globalFsCache)) return false;
			}
			if (entry.enabled) try {
				if (!entry.enabled()) return false;
			} catch (err) {
				opts?.onError?.(entry.id, err);
				return false;
			}
			if (entry.scope === "map") {
				if (globalFsCache) {
					if (globalFsCache.value === null) globalFsCache.value = hasActiveGlobalFullscreen();
					if (globalFsCache.value) return false;
				} else if (hasActiveGlobalFullscreen()) return false;
			}
			return true;
		} finally {
			evaluating.delete(entry.id);
		}
	}
	function isAbove(candidate, ref) {
		if (candidate.priority !== ref.priority) return candidate.priority > ref.priority;
		return candidate.seq > ref.seq;
	}
	function sortedSnapshot() {
		return [...nodes.values()].sort(compareDesc);
	}
	function toInfo(entry, barrier) {
		return {
			id: entry.id,
			priority: entry.priority,
			seq: entry.seq,
			scope: entry.scope,
			barrier: barrier ?? resolveBarrier(entry),
			parent: entry.parent
		};
	}
	return {
		register(input) {
			const id = input.id && input.id.length > 0 ? input.id : `surf#${nextAutoId++}`;
			const priority = resolveSurfacePriority(input.band);
			const token = nextToken++;
			const entry = {
				id,
				token,
				priority,
				seq: nextSeq++,
				scope: input.scope ?? "global",
				parent: input.parent ?? null,
				barrier: input.barrier ?? "none",
				enabled: input.enabled,
				onCancel: input.onCancel,
				onKey: input.onKey,
				onFocusCycle: input.onFocusCycle,
				allowCancelInEditable: input.allowCancelInEditable ?? priority >= SURFACE_BAND.menu,
				allowCancelModifiers: input.allowCancelModifiers ?? false,
				allowKeyInEditable: input.allowKeyInEditable ?? false,
				passthroughKey: input.passthroughKey
			};
			nodes.set(id, entry);
			notify();
			return () => {
				const cur = nodes.get(id);
				if (cur && cur.token === token) {
					nodes.delete(id);
					notify();
				}
			};
		},
		unregister(id) {
			const existed = nodes.delete(id);
			if (existed) notify();
			return existed;
		},
		raise(id) {
			const cur = nodes.get(id);
			if (!cur) return false;
			cur.seq = nextSeq++;
			notify();
			return true;
		},
		has(id) {
			return nodes.has(id);
		},
		isActive(id) {
			const cur = nodes.get(id);
			return cur ? isEntryActive(cur) : false;
		},
		entries() {
			return sortedSnapshot().map((entry) => toInfo(entry));
		},
		active() {
			const list = sortedSnapshot();
			const gfs = { value: null };
			const out = [];
			for (let i = 0; i < list.length; i++) {
				const entry = list[i];
				if (isEntryActive(entry, gfs)) out.push(toInfo(entry));
			}
			return out;
		},
		topBarrier(filter) {
			const list = sortedSnapshot();
			const gfs = { value: null };
			for (let i = 0; i < list.length; i++) {
				const entry = list[i];
				if (filter?.scope && entry.scope !== filter.scope) continue;
				const b = resolveBarrier(entry);
				if (filter?.fullscreenOnly ? b !== "fullscreen" : b === "none") continue;
				if (!isEntryActive(entry, gfs)) continue;
				return toInfo(entry, b);
			}
			return null;
		},
		isBlocked(id) {
			const ref = nodes.get(id);
			const gfs = { value: null };
			if (!ref) {
				for (const entry of nodes.values()) {
					if (resolveBarrier(entry) === "none") continue;
					if (isEntryActive(entry, gfs)) return true;
				}
				return false;
			}
			if (ref.scope === "map" && getGlobalFullscreen(gfs)) return true;
			for (const entry of nodes.values()) {
				if (entry.id === ref.id) continue;
				if (!isAbove(entry, ref)) continue;
				if (resolveBarrier(entry) === "none") continue;
				if (isEntryActive(entry, gfs)) return true;
			}
			return false;
		},
		isOccluded(id) {
			const gfs = { value: null };
			const ref = id ? nodes.get(id) : void 0;
			if (!ref) {
				for (const entry of nodes.values()) {
					if (resolveBarrier(entry) !== "fullscreen") continue;
					if (isEntryActive(entry, gfs)) return true;
				}
				return false;
			}
			if (ref.scope === "map" && getGlobalFullscreen(gfs)) return true;
			for (const entry of nodes.values()) {
				if (entry.id === ref.id) continue;
				if (!isAbove(entry, ref)) continue;
				if (resolveBarrier(entry) !== "fullscreen") continue;
				if (isEntryActive(entry, gfs)) return true;
			}
			return false;
		},
		isWorldBlocked() {
			const gfs = { value: null };
			for (const entry of nodes.values()) {
				if (entry.priority <= SURFACE_BAND.world) continue;
				if (resolveBarrier(entry) === "none") continue;
				if (isEntryActive(entry, gfs)) return true;
			}
			return false;
		},
		hasHigherSurface(id, query) {
			const ref = nodes.get(id);
			if (!ref) return false;
			const minPrio = query?.minBand !== void 0 ? resolveSurfacePriority(query.minBand) : -1e400;
			const gfs = { value: null };
			for (const entry of nodes.values()) {
				if (entry.id === ref.id) continue;
				if (entry.priority < minPrio) continue;
				const barrier = resolveBarrier(entry);
				if (query?.barriersOnly && barrier === "none") continue;
				if (!(ref.scope === "map" && entry.scope === "global" && barrier === "fullscreen") && !isAbove(entry, ref)) continue;
				if (isEntryActive(entry, gfs)) return true;
			}
			return false;
		},
		hasEligibleCancel(ctx) {
			const list = sortedSnapshot();
			const gfs = { value: null };
			for (let i = 0; i < list.length; i++) {
				const candidate = list[i];
				const live = nodes.get(candidate.id);
				if (!live || live.token !== candidate.token) continue;
				if (!isEntryActive(live, gfs)) continue;
				const barrier = resolveBarrier(live);
				if (!live.onCancel && barrier === "none") continue;
				if (ctx.hasModifier && !live.allowCancelModifiers) {
					if (barrier !== "none") return false;
					continue;
				}
				if (ctx.inEditable && !live.allowCancelInEditable) return false;
				if (live.onCancel) return true;
				if (barrier !== "none") return false;
			}
			return false;
		},
		dispatchCancel(ctx) {
			if (ctx.repeat) return {
				handled: false,
				id: null,
				blockedBy: null
			};
			const list = sortedSnapshot();
			for (let i = 0; i < list.length; i++) {
				const candidate = list[i];
				const live = nodes.get(candidate.id);
				if (!live || live.token !== candidate.token) continue;
				if (!isEntryActive(live)) continue;
				const barrier = resolveBarrier(live);
				if (!live.onCancel && barrier === "none") continue;
				if (ctx.hasModifier && !live.allowCancelModifiers) {
					if (barrier !== "none") return {
						handled: false,
						id: null,
						blockedBy: live.id
					};
					continue;
				}
				if (ctx.inEditable && !live.allowCancelInEditable) return {
					handled: false,
					id: null,
					blockedBy: live.id
				};
				if (live.onCancel) try {
					const result = live.onCancel(ctx);
					if (result === "yield") return {
						handled: false,
						id: null,
						blockedBy: live.id
					};
					if (result !== false) return {
						handled: true,
						id: live.id,
						blockedBy: null
					};
				} catch (err) {
					opts?.onError?.(live.id, err);
					return {
						handled: true,
						id: live.id,
						blockedBy: null
					};
				}
				if (barrier !== "none") return {
					handled: false,
					id: null,
					blockedBy: live.id
				};
			}
			return {
				handled: false,
				id: null,
				blockedBy: null
			};
		},
		dispatchKey(ctx) {
			const list = sortedSnapshot();
			for (let i = 0; i < list.length; i++) {
				const candidate = list[i];
				const live = nodes.get(candidate.id);
				if (!live || live.token !== candidate.token) continue;
				if (!isEntryActive(live)) continue;
				const barrier = resolveBarrier(live);
				let allowPass = false;
				if (barrier !== "none" && !ctx.inEditable && ctx.event && live.passthroughKey) try {
					allowPass = Boolean(live.passthroughKey(ctx.event));
				} catch (err) {
					opts?.onError?.(live.id, err);
					allowPass = false;
				}
				if (live.onKey && !allowPass) {
					if (ctx.inEditable && !live.allowKeyInEditable) {
						if (barrier !== "none") return {
							handled: false,
							preventDefault: false,
							id: null,
							blockedBy: live.id
						};
						continue;
					}
					try {
						const result = live.onKey(ctx);
						if (result === "yield") return {
							handled: false,
							preventDefault: false,
							id: null,
							blockedBy: live.id
						};
						if (result === "stop") return {
							handled: true,
							preventDefault: false,
							id: live.id,
							blockedBy: null
						};
						if (result !== false) return {
							handled: true,
							preventDefault: true,
							id: live.id,
							blockedBy: null
						};
					} catch (err) {
						opts?.onError?.(live.id, err);
						return {
							handled: true,
							preventDefault: true,
							id: live.id,
							blockedBy: null
						};
					}
				}
				if (barrier !== "none" && !allowPass) return {
					handled: false,
					preventDefault: false,
					id: null,
					blockedBy: live.id
				};
			}
			return {
				handled: false,
				preventDefault: false,
				id: null,
				blockedBy: null
			};
		},
		dispatchFocus(ctx) {
			if (ctx.hasModifier) return {
				handled: false,
				id: null,
				blockedBy: null
			};
			const list = sortedSnapshot();
			for (let i = 0; i < list.length; i++) {
				const candidate = list[i];
				const live = nodes.get(candidate.id);
				if (!live || live.token !== candidate.token) continue;
				if (!isEntryActive(live)) continue;
				const barrier = resolveBarrier(live);
				if (!live.onFocusCycle && barrier === "none") continue;
				if (live.onFocusCycle) try {
					const result = live.onFocusCycle(ctx);
					if (result === "yield") return {
						handled: false,
						id: null,
						blockedBy: live.id
					};
					if (result !== false) return {
						handled: true,
						id: live.id,
						blockedBy: null
					};
				} catch (err) {
					opts?.onError?.(live.id, err);
					return {
						handled: true,
						id: live.id,
						blockedBy: null
					};
				}
				if (barrier !== "none") return {
					handled: false,
					id: null,
					blockedBy: live.id
				};
			}
			return {
				handled: false,
				id: null,
				blockedBy: null
			};
		},
		subscribe(fn) {
			listeners.add(fn);
			return () => {
				listeners.delete(fn);
			};
		},
		clear() {
			if (!nodes.size) return;
			nodes.clear();
			notify();
		}
	};
}
export { SURFACE_BAND, computeSurfaceDomZ, createSurfaceTree, resolveSurfacePriority, surfacePriorityToDomZ };
