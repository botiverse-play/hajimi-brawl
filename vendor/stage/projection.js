import { u as TintModes } from "./types-CXsCvp1p.js";
// src/projection.ts
const TWO_PI = Math.PI * 2;
function shortestAngleDiff(from, to) {
	let d = (to - from) % TWO_PI;
	if (d > Math.PI) d -= TWO_PI;
	else if (d < -Math.PI) d += TWO_PI;
	return d;
}
var Camera25D = class {
	viewportWidth;
	viewportHeight;
	focusX;
	focusY;
	yaw;
	targetYaw;
	pitch;
	zoom;
	yawVel = 0;
	yawStiffness;
	followTarget = null;
	followLerp = .14;
	constructor(cfg) {
		this.viewportWidth = Math.max(1, cfg.viewportWidth);
		this.viewportHeight = Math.max(1, cfg.viewportHeight);
		this.focusX = cfg.focusX ?? 0;
		this.focusY = cfg.focusY ?? 0;
		this.yaw = cfg.yaw ?? 0;
		this.targetYaw = this.yaw;
		this.pitch = Math.max(.25, Math.min(Math.PI * .5, cfg.pitch ?? .82));
		this.zoom = Math.max(.05, cfg.zoom ?? 1);
		this.yawStiffness = cfg.yawStiffness ?? 210;
	}
	get sinPitch() {
		return Math.sin(this.pitch);
	}
	get cosPitch() {
		return Math.cos(this.pitch);
	}
	resize(width, height) {
		this.viewportWidth = Math.max(1, width);
		this.viewportHeight = Math.max(1, height);
		return this;
	}
	setFocus(wx, wy) {
		this.focusX = wx;
		this.focusY = wy;
		return this;
	}
	startFollow(target, lerp = .14) {
		this.followTarget = target;
		this.followLerp = Math.max(.01, Math.min(1, lerp));
		return this;
	}
	stopFollow() {
		this.followTarget = null;
		return this;
	}
	/** Rotate target yaw by `steps * stepAngleRad` (default 45° = `Math.PI / 4`, like pressing Q / E in *Don't Starve*). */
	rotateSteps(steps, stepAngleRad = Math.PI * .25) {
		this.targetYaw += steps * stepAngleRad;
		return this;
	}
	setYawImmediate(yawRad) {
		this.yaw = yawRad;
		this.targetYaw = yawRad;
		this.yawVel = 0;
		return this;
	}
	/** Step smooth critically-damped yaw rotation and focus follow deterministically on `deltaMs`. */
	step(deltaMs) {
		const dt = Math.min(.1, Math.max(0, deltaMs) * .001);
		if (dt <= 0) return this;
		const k = this.yawStiffness;
		const damp = 2 * Math.sqrt(k);
		const subSteps = 2;
		const h = dt / subSteps;
		for (let s = 0; s < subSteps; s++) {
			const acc = shortestAngleDiff(this.yaw, this.targetYaw) * k - this.yawVel * damp;
			this.yawVel += acc * h;
			this.yaw += this.yawVel * h;
		}
		if (Math.abs(shortestAngleDiff(this.yaw, this.targetYaw)) < 1e-4 && Math.abs(this.yawVel) < 1e-4) {
			this.yaw = this.targetYaw;
			this.yawVel = 0;
		}
		if (this.followTarget) {
			const alpha = 1 - Math.pow(1 - this.followLerp, dt * 60);
			this.focusX += (this.followTarget.x - this.focusX) * alpha;
			this.focusY += (this.followTarget.y - this.focusY) * alpha;
		}
		return this;
	}
	/** Project a 3D world point `(wx, wy, wz)` (`wz >= 0` height above ground) into 2.5D screen coordinates + depth key. */
	worldToScreen(wx, wy, wz = 0, out) {
		const dx = wx - this.focusX;
		const dy = wy - this.focusY;
		const c = Math.cos(this.yaw);
		const s = Math.sin(this.yaw);
		const rx = dx * c + dy * s;
		const ry = -dx * s + dy * c;
		const sx = this.viewportWidth * .5 + rx * this.zoom;
		const sy = this.viewportHeight * .5 + (ry * this.sinPitch - wz * this.cosPitch) * this.zoom;
		const target = out ?? {
			x: 0,
			y: 0,
			depth: 0,
			scale: 1
		};
		target.x = sx;
		target.y = sy;
		target.depth = ry;
		target.scale = this.zoom;
		return target;
	}
	/** Unproject a screen pixel `(sx, sy)` onto the horizontal ground plane `wz = planeZ` (exact inverse of `worldToScreen`). */
	screenToGround(sx, sy, planeZ = 0, out = {
		x: 0,
		y: 0
	}) {
		const sinP = Math.max(.05, this.sinPitch);
		const rx = (sx - this.viewportWidth * .5) / this.zoom;
		const ry = ((sy - this.viewportHeight * .5) / this.zoom + planeZ * this.cosPitch) / sinP;
		const c = Math.cos(this.yaw);
		const s = Math.sin(this.yaw);
		out.x = this.focusX + rx * c - ry * s;
		out.y = this.focusY + rx * s + ry * c;
		return out;
	}
	/** Convert camera-relative input `(rightInput, downInput)` into world-plane movement `(vx, vy)` respecting current `yaw`! */
	cameraInputToWorld(rightInput, downInput, out = {
		x: 0,
		y: 0
	}) {
		const c = Math.cos(this.yaw);
		const s = Math.sin(this.yaw);
		out.x = rightInput * c - downInput * s;
		out.y = rightInput * s + downInput * c;
		return out;
	}
	/** Compute axis-aligned world bounding box covering all 4 screen corners on the ground plane (for `ChunkedTilemap.syncViewport`). */
	getGroundViewportBounds(out = {
		left: 0,
		top: 0,
		width: 0,
		height: 0
	}) {
		const p0 = this.screenToGround(0, 0);
		const p1 = this.screenToGround(this.viewportWidth, 0);
		const p2 = this.screenToGround(this.viewportWidth, this.viewportHeight);
		const p3 = this.screenToGround(0, this.viewportHeight);
		const minX = Math.min(p0.x, p1.x, p2.x, p3.x);
		const maxX = Math.max(p0.x, p1.x, p2.x, p3.x);
		const minY = Math.min(p0.y, p1.y, p2.y, p3.y);
		const maxY = Math.max(p0.y, p1.y, p2.y, p3.y);
		out.left = minX;
		out.top = minY;
		out.width = maxX - minX;
		out.height = maxY - minY;
		return out;
	}
	/** Project a world-space sun direction `(sunAzimuthRad, sunElevationRad)` into screen-space oblique shadow vector. */
	computeSunShadowVector(sunAzimuthRad, sunElevationRad, heightPx = 32, out = {
		dx: 0,
		dy: 0,
		lengthRatio: 1
	}) {
		const lenRatio = Math.min(2.6, 1 / Math.tan(Math.max(.15, Math.min(Math.PI * .48, sunElevationRad))));
		const worldRayX = -Math.cos(sunAzimuthRad) * heightPx * lenRatio;
		const worldRayY = -Math.sin(sunAzimuthRad) * heightPx * lenRatio;
		const c = Math.cos(this.yaw);
		const s = Math.sin(this.yaw);
		out.dx = (worldRayX * c + worldRayY * s) * this.zoom;
		out.dy = (-worldRayX * s + worldRayY * c) * this.sinPitch * this.zoom;
		out.lengthRatio = lenRatio;
		return out;
	}
};
function syncImageCloneToSource(clone, src, shadowColor) {
	if (clone.texture !== src.texture || clone.frame !== src.frame) {
		clone.texture = src.texture;
		clone.frame = src.frame;
		clone.width = src.width;
		clone.height = src.height;
	}
	clone.customOrigin = src.customOrigin;
	clone._displayOriginX = src.displayOriginX;
	clone._displayOriginY = src.displayOriginY;
	clone.originX = src.originX;
	clone.originY = src.originY;
	clone.flipX = src.flipX;
	clone.flipY = src.flipY;
	clone.isCropped = src.isCropped;
	if (src.isCropped) {
		clone.cropX = src.cropX;
		clone.cropY = src.cropY;
		clone.cropW = src.cropW;
		clone.cropH = src.cropH;
	}
	clone.tint = shadowColor;
	clone.isTinted = true;
	clone.tintMode = TintModes.FILL;
}
/**
* Mount a complete *Don't Starve*-style 2.5D rotatable world rig onto a Stage `Scene`:
* - Attach any flat 2D map (`MountedChunkedTilemap.container`, ground decals, farm plots) into `groundWorld`
* - Register upright trees, tombstones, campfires, and `SpriteObject` / `Container` characters via `registerBillboard()`
* - Enable `{ shadows: true }` (or `rig.syncDayNight(state)`) for true oblique sun-cast silhouette shadows across WebGPU, WebGL2, Canvas2D & Headless!
*/
function mountStage25D(scene, camera, opts = {}) {
	const root = scene.add.container(0, 0);
	root.setScrollFactor(0, 0);
	if (opts.depth !== void 0) root.setDepth(opts.depth);
	if (opts.trackId) root.trackId = opts.trackId;
	const tiltStage = scene.make.container(camera.viewportWidth * .5, camera.viewportHeight * .5);
	tiltStage.zIndex = 0;
	const yawStage = scene.make.container(0, 0);
	const groundWorld = scene.make.container(-camera.focusX, -camera.focusY);
	yawStage.add(groundWorld);
	tiltStage.add(yawStage);
	root.add(tiltStage);
	const shadowLayer = scene.make.container(0, 0);
	shadowLayer.zIndex = 5;
	root.add(shadowLayer);
	const billboardLayer = scene.make.container(0, 0);
	billboardLayer.zIndex = 10;
	root.add(billboardLayer);
	const initialShadowCfg = typeof opts.shadows === "object" && opts.shadows !== null ? opts.shadows : { enabled: Boolean(opts.shadows) };
	const shadowState = {
		enabled: initialShadowCfg.enabled ?? Boolean(opts.shadows),
		sunAzimuthRad: initialShadowCfg.sunAzimuthRad ?? -Math.PI * .72,
		sunElevationRad: initialShadowCfg.sunElevationRad ?? .78,
		color: initialShadowCfg.color ?? 725024,
		alpha: initialShadowCfg.alpha ?? .32,
		darkness: initialShadowCfg.darkness ?? 0
	};
	shadowLayer.visible = shadowState.enabled;
	const entries = [];
	const shadowMap = /* @__PURE__ */ new Map();
	const projScratch = {
		x: 0,
		y: 0,
		depth: 0,
		scale: 1
	};
	const groundFootScratch = {
		x: 0,
		y: 0,
		depth: 0,
		scale: 1
	};
	const sunVecScratch = {
		dx: 0,
		dy: 0,
		lengthRatio: 1
	};
	const destroyShadowRecord = (entry) => {
		const rec = shadowMap.get(entry);
		if (!rec) return;
		shadowMap.delete(entry);
		rec.cancelDispose();
		rec.shadowNode.destroy();
		rec.childClones.length = 0;
	};
	const ensureShadowRecord = (entry) => {
		const existing = shadowMap.get(entry);
		if (existing) return existing;
		const t = entry.node.type;
		if (t === "Image" || t === "Sprite") {
			const srcImg = entry.node;
			const shImg = scene.make.image(0, 0, srcImg.texture.key, srcImg.frame.name);
			shadowLayer.add(shImg);
			const rec = {
				kind: "image",
				shadowNode: shImg,
				childClones: [],
				cancelDispose: entry.node.onDispose(() => destroyShadowRecord(entry))
			};
			shadowMap.set(entry, rec);
			return rec;
		}
		if (t === "Container") {
			const shCont = scene.make.container(0, 0);
			shadowLayer.add(shCont);
			const rec = {
				kind: "container",
				shadowNode: shCont,
				childClones: [],
				cancelDispose: entry.node.onDispose(() => destroyShadowRecord(entry))
			};
			shadowMap.set(entry, rec);
			return rec;
		}
		return null;
	};
	const sync = () => {
		tiltStage.x = camera.viewportWidth * .5;
		tiltStage.y = camera.viewportHeight * .5;
		tiltStage.scaleX = camera.zoom;
		tiltStage.scaleY = camera.zoom * camera.sinPitch;
		yawStage.rotation = -camera.yaw;
		groundWorld.x = -camera.focusX;
		groundWorld.y = -camera.focusY;
		const effShadowAlpha = shadowState.enabled ? shadowState.alpha * Math.max(0, 1 - shadowState.darkness / .85) : 0;
		const drawShadows = effShadowAlpha > .005;
		shadowLayer.visible = drawShadows;
		if (drawShadows) camera.computeSunShadowVector(shadowState.sunAzimuthRad, shadowState.sunElevationRad, 1, sunVecScratch);
		for (let i = entries.length - 1; i >= 0; i--) if (!entries[i].node.active) {
			destroyShadowRecord(entries[i]);
			entries.splice(i, 1);
		}
		for (let i = 0; i < entries.length; i++) {
			const e = entries[i];
			camera.worldToScreen(e.wx, e.wy, e.wz, projScratch);
			e.node.x = projScratch.x;
			e.node.y = projScratch.y;
			e.node.scaleX = e.baseScaleX * projScratch.scale;
			e.node.scaleY = e.baseScaleY * projScratch.scale;
			const zKey = Math.round((projScratch.depth + e.depthBias) * 100);
			e.node.zIndex = zKey;
			if (!drawShadows) continue;
			if (!e.castShadow || !e.node.visible || e.node.alpha <= 0 || e.shadowAlpha <= 0) {
				const rec = shadowMap.get(e);
				if (rec) rec.shadowNode.visible = false;
				continue;
			}
			const rec = ensureShadowRecord(e);
			if (!rec) continue;
			let footX = projScratch.x;
			let footY = projScratch.y;
			if (e.wz !== 0) {
				camera.worldToScreen(e.wx, e.wy, 0, groundFootScratch);
				footX = groundFootScratch.x + sunVecScratch.dx * e.wz;
				footY = groundFootScratch.y + sunVecScratch.dy * e.wz;
			}
			const cx = -sunVecScratch.dx * e.baseScaleY;
			const cy = -sunVecScratch.dy * e.baseScaleY;
			const lenY = Math.hypot(cx, cy);
			const shSkewX = lenY > 1e-5 ? Math.atan2(cx, cy) : 0;
			const shScaleX = e.baseScaleX * projScratch.scale;
			const nodeAlpha = Math.min(1, effShadowAlpha * e.shadowAlpha * e.node.alpha);
			if (rec.kind === "image") {
				const shImg = rec.shadowNode;
				const srcImg = e.node;
				if (srcImg.frame?.empty) {
					shImg.visible = false;
					continue;
				}
				syncImageCloneToSource(shImg, srcImg, shadowState.color);
				shImg.visible = true;
				shImg.x = footX;
				shImg.y = footY;
				shImg.scaleX = shScaleX;
				shImg.scaleY = lenY;
				shImg.rotation = 0;
				shImg.skewX = shSkewX;
				shImg.skewY = 0;
				shImg.alpha = nodeAlpha;
				shImg.zIndex = zKey;
			} else {
				const shCont = rec.shadowNode;
				const srcCont = e.node;
				shCont.visible = true;
				shCont.x = footX;
				shCont.y = footY;
				shCont.scaleX = shScaleX;
				shCont.scaleY = lenY;
				shCont.rotation = 0;
				shCont.skewX = shSkewX;
				shCont.skewY = 0;
				shCont.alpha = nodeAlpha;
				shCont.zIndex = zKey;
				const srcChildren = srcCont.list;
				let used = 0;
				for (let ci = 0; ci < srcChildren.length; ci++) {
					const child = srcChildren[ci];
					if (!child.active || !child.visible || child.alpha <= 0) continue;
					if (child.type !== "Image" && child.type !== "Sprite") continue;
					const srcChildImg = child;
					if (srcChildImg.frame?.empty) continue;
					let clone = rec.childClones[used];
					if (!clone) {
						clone = scene.make.image(0, 0, srcChildImg.texture.key, srcChildImg.frame.name);
						shCont.add(clone);
						rec.childClones.push(clone);
					}
					syncImageCloneToSource(clone, srcChildImg, shadowState.color);
					clone.visible = true;
					clone.x = srcChildImg.x;
					clone.y = srcChildImg.y;
					clone.scaleX = srcChildImg.scaleX;
					clone.scaleY = srcChildImg.scaleY;
					clone.rotation = srcChildImg.rotation;
					clone.skewX = srcChildImg.skewX;
					clone.skewY = srcChildImg.skewY;
					clone.alpha = srcChildImg.alpha;
					clone.zIndex = srcChildImg.zIndex;
					used++;
				}
				for (let extra = used; extra < rec.childClones.length; extra++) rec.childClones[extra].visible = false;
			}
		}
	};
	sync();
	const scaleBus = scene.scale;
	const onScaleResize = opts.autoResize !== false && scaleBus && typeof scaleBus.on === "function" ? (size) => {
		camera.resize(size.width, size.height);
		sync();
	} : null;
	if (onScaleResize && scaleBus?.on) scaleBus.on("resize", onScaleResize);
	return {
		camera,
		root,
		groundWorld,
		shadowLayer,
		billboardLayer,
		registerBillboard(node, wx, wy, bOpts = {}) {
			node.removeFromDisplayList();
			billboardLayer.add(node);
			const entry = {
				node,
				wx,
				wy,
				wz: bOpts.wz ?? 0,
				baseScaleX: bOpts.baseScaleX ?? node.scaleX,
				baseScaleY: bOpts.baseScaleY ?? node.scaleY,
				depthBias: bOpts.depthBias ?? 0,
				castShadow: bOpts.castShadow !== false,
				shadowAlpha: bOpts.shadowAlpha ?? 1
			};
			entries.push(entry);
			return entry;
		},
		removeBillboard(entryOrNode) {
			const idx = entries.findIndex((e) => e === entryOrNode || e.node === entryOrNode);
			if (idx >= 0) {
				const [removed] = entries.splice(idx, 1);
				destroyShadowRecord(removed);
				billboardLayer.remove(removed.node);
			}
		},
		setSunShadow(cfg) {
			shadowState.enabled = cfg.enabled ?? true;
			if (cfg.sunAzimuthRad !== void 0) shadowState.sunAzimuthRad = cfg.sunAzimuthRad;
			if (cfg.sunElevationRad !== void 0) shadowState.sunElevationRad = cfg.sunElevationRad;
			if (cfg.color !== void 0) shadowState.color = cfg.color;
			if (cfg.alpha !== void 0) shadowState.alpha = cfg.alpha;
			if (cfg.darkness !== void 0) shadowState.darkness = cfg.darkness;
			sync();
		},
		syncDayNight(state) {
			shadowState.enabled = true;
			shadowState.sunAzimuthRad = state.sunAzimuthRad;
			shadowState.sunElevationRad = state.sunElevationRad;
			shadowState.darkness = state.darkness;
			sync();
		},
		update(deltaMs = 0) {
			if (deltaMs > 0) camera.step(deltaMs);
			sync();
		},
		destroy() {
			if (onScaleResize && scaleBus?.off) scaleBus.off("resize", onScaleResize);
			for (let i = 0; i < entries.length; i++) destroyShadowRecord(entries[i]);
			entries.length = 0;
			shadowMap.clear();
			root.destroy();
		}
	};
}
export { Camera25D, mountStage25D };
