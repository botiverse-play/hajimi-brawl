import { Animator, MeshRenderer, NavMeshHelper3D, createNavMeshLineGeometry3D, detectHumanoidBoneMap, quatFromEulerXYZ, quatMultiply, quatNormalize } from "./entity.js";
import { deformGeometryByImpact3D, mat4Identity } from "./pbr3d.js";
// src/physics3d.ts
/**
* @holtjs/stage/physics3d — Zero-Dependency 3D Spatial Queries, Rigid-Body Solver & Optional Open-World Kits
*
* Strictly partitioned into two orthogonal tiers:
*   - Tier 1 (Engine Core Primitives): `PhysicsWorld3D` broadphase, `raycast`, `overlapSphere`,
*     Quake/Godot-style multi-plane `moveAndSlideCapsule` (walkable slopes, wall sliding, acute-corner crease guard,
*     curb/stair `stepOffset`, ground snap), and dynamic `RigidBody3D` impulse & friction resolution.
*   - Tier 2 (Optional Pluggable Framework Kits): Thin, replaceable controllers built strictly on Tier 1 primitives —
*     `CharacterMotor3D`, 4-wheel suspension `RaycastVehicle3D` (with anti-roll COM offset & handbrake drift slip),
*     and collision-aware `SpringArmCamera3D`.
*
* Zero runtime dependencies and zero static `node:*` imports (Browser, Bun, Node.js, Deno).
*/
function v3Dot(ax, ay, az, bx, by, bz) {
	return ax * bx + ay * by + az * bz;
}
function rotateVecByQuat(out, v, q) {
	const vx = v[0], vy = v[1], vz = v[2];
	const qx = q[0], qy = q[1], qz = q[2], qw = q[3];
	const tx = 2 * (qy * vz - qz * vy);
	const ty = 2 * (qz * vx - qx * vz);
	const tz = 2 * (qx * vy - qy * vx);
	out[0] = vx + qw * tx + (qy * tz - qz * ty);
	out[1] = vy + qw * ty + (qz * tx - qx * tz);
	out[2] = vz + qw * tz + (qx * ty - qy * tx);
	return out;
}
function invRotateVecByQuat(out, v, q) {
	return rotateVecByQuat(out, v, [
		-q[0],
		-q[1],
		-q[2],
		q[3]
	]);
}
function clamp(v, lo, hi) {
	return v < lo ? lo : v > hi ? hi : v;
}
/** Build a bilinearly interpolated `heightfield` `ColliderShape3D` from a regular `(rows x cols)` elevation grid. */
function createGridHeightfieldShape3D(opts) {
	const rows = Math.max(2, opts.rows | 0);
	const cols = Math.max(2, opts.cols | 0);
	const cs = Math.max(1e-4, opts.cellSize);
	const widthX = (cols - 1) * cs;
	const depthZ = (rows - 1) * cs;
	const cx = opts.centerX ?? 0;
	const cz = opts.centerZ ?? 0;
	const minX = cx - widthX * .5;
	const maxX = cx + widthX * .5;
	const minZ = cz - depthZ * .5;
	const maxZ = cz + depthZ * .5;
	const h = opts.heights;
	return {
		kind: "heightfield",
		minX,
		maxX,
		minZ,
		maxZ,
		sampleHeight(x, z) {
			const fx = Math.max(0, Math.min(cols - 1, (x - minX) / cs));
			const fz = Math.max(0, Math.min(rows - 1, (z - minZ) / cs));
			const c0 = Math.min(cols - 2, Math.floor(fx));
			const r0 = Math.min(rows - 2, Math.floor(fz));
			const tx = fx - c0;
			const tz = fz - r0;
			const h00 = h[r0 * cols + c0] ?? 0;
			const h10 = h[r0 * cols + c0 + 1] ?? 0;
			const h01 = h[(r0 + 1) * cols + c0] ?? 0;
			const h11 = h[(r0 + 1) * cols + c0 + 1] ?? 0;
			const top = h00 + (h10 - h00) * tx;
			return top + (h01 + (h11 - h01) * tx - top) * tz;
		}
	};
}
let _nextColliderSeq = 1;
var PhysicsCollider3D = class {
	id;
	shape;
	position;
	rotationQuaternion;
	layer;
	mask;
	isTrigger;
	friction;
	restitution;
	tag;
	entity;
	userData;
	enabled = true;
	/** Attached dynamic/kinematic rigid body when owned by a `RigidBody3D`. */
	body = null;
	aabb = {
		minX: 0,
		minY: 0,
		minZ: 0,
		maxX: 0,
		maxY: 0,
		maxZ: 0
	};
	constructor(opts) {
		this.id = opts.id ?? `col3d_${_nextColliderSeq++}`;
		this.shape = opts.shape;
		this.position = opts.position ? [
			opts.position[0],
			opts.position[1],
			opts.position[2]
		] : [
			0,
			0,
			0
		];
		const rq = opts.rotationQuaternion ?? opts.rotation;
		this.rotationQuaternion = rq ? [
			rq[0],
			rq[1],
			rq[2],
			rq[3]
		] : [
			0,
			0,
			0,
			1
		];
		this.layer = opts.layer ?? 1;
		this.mask = opts.mask ?? 0xffffffff;
		this.isTrigger = opts.isTrigger ?? false;
		this.friction = opts.friction ?? .6;
		this.restitution = opts.restitution ?? .15;
		this.tag = opts.tag ?? "";
		this.entity = opts.entity ?? null;
		this.userData = opts.userData;
		this.updateAabb();
	}
	setPosition(x, y, z) {
		this.position[0] = x;
		this.position[1] = y;
		this.position[2] = z;
		this.updateAabb();
		return this;
	}
	setRotationQuaternion(x, y, z, w) {
		quatNormalize(this.rotationQuaternion, [
			x,
			y,
			z,
			w
		]);
		this.updateAabb();
		return this;
	}
	updateAabb() {
		const px = this.position[0], py = this.position[1], pz = this.position[2];
		const s = this.shape;
		if (s.kind === "sphere") {
			const r = Math.max(0, s.radius);
			this.aabb.minX = px - r;
			this.aabb.minY = py - r;
			this.aabb.minZ = pz - r;
			this.aabb.maxX = px + r;
			this.aabb.maxY = py + r;
			this.aabb.maxZ = pz + r;
		} else if (s.kind === "capsule") {
			const r = Math.max(0, s.radius);
			const hh = Math.max(0, s.halfHeight);
			const axis = [
				0,
				0,
				0
			];
			rotateVecByQuat(axis, [
				0,
				hh,
				0
			], this.rotationQuaternion);
			const ex = Math.abs(axis[0]) + r;
			const ey = Math.abs(axis[1]) + r;
			const ez = Math.abs(axis[2]) + r;
			this.aabb.minX = px - ex;
			this.aabb.minY = py - ey;
			this.aabb.minZ = pz - ez;
			this.aabb.maxX = px + ex;
			this.aabb.maxY = py + ey;
			this.aabb.maxZ = pz + ez;
		} else if (s.kind === "box") {
			const hx = Math.max(0, s.halfExtents[0]);
			const hy = Math.max(0, s.halfExtents[1]);
			const hz = Math.max(0, s.halfExtents[2]);
			const axX = [
				0,
				0,
				0
			];
			const axY = [
				0,
				0,
				0
			];
			const axZ = [
				0,
				0,
				0
			];
			rotateVecByQuat(axX, [
				hx,
				0,
				0
			], this.rotationQuaternion);
			rotateVecByQuat(axY, [
				0,
				hy,
				0
			], this.rotationQuaternion);
			rotateVecByQuat(axZ, [
				0,
				0,
				hz
			], this.rotationQuaternion);
			const ex = Math.abs(axX[0]) + Math.abs(axY[0]) + Math.abs(axZ[0]);
			const ey = Math.abs(axX[1]) + Math.abs(axY[1]) + Math.abs(axZ[1]);
			const ez = Math.abs(axX[2]) + Math.abs(axY[2]) + Math.abs(axZ[2]);
			this.aabb.minX = px - ex;
			this.aabb.minY = py - ey;
			this.aabb.minZ = pz - ez;
			this.aabb.maxX = px + ex;
			this.aabb.maxY = py + ey;
			this.aabb.maxZ = pz + ez;
		} else {
			this.aabb.minX = s.minX;
			this.aabb.maxX = s.maxX;
			this.aabb.minZ = s.minZ;
			this.aabb.maxZ = s.maxZ;
			this.aabb.minY = -1e5;
			this.aabb.maxY = 1e5;
		}
	}
};
let _nextBodySeq = 1;
var RigidBody3D = class {
	id;
	collider;
	mass;
	invMass;
	/** Diagonal principal local inverse inertia `[ix, iy, iz]`. */
	invInertiaLocal;
	kinematic;
	freezeRotationXZ;
	position;
	rotationQuaternion;
	velocity;
	angularVelocity;
	linearDamping;
	angularDamping;
	gravityScale;
	_forceAccum = [
		0,
		0,
		0
	];
	_torqueAccum = [
		0,
		0,
		0
	];
	/** @internal */
	_collisionListeners = /* @__PURE__ */ new Set();
	constructor(opts) {
		this.id = opts.id ?? `rb3d_${_nextBodySeq++}`;
		this.kinematic = opts.kinematic ?? false;
		this.freezeRotationXZ = opts.freezeRotationXZ ?? false;
		const rawMass = opts.mass ?? 1;
		this.mass = this.kinematic || rawMass <= 0 ? 0 : rawMass;
		this.invMass = this.mass > 0 ? 1 / this.mass : 0;
		this.position = opts.position ? [
			opts.position[0],
			opts.position[1],
			opts.position[2]
		] : [
			0,
			0,
			0
		];
		const rq = opts.rotationQuaternion ?? opts.rotation;
		this.rotationQuaternion = rq ? [
			rq[0],
			rq[1],
			rq[2],
			rq[3]
		] : [
			0,
			0,
			0,
			1
		];
		quatNormalize(this.rotationQuaternion, this.rotationQuaternion);
		this.velocity = opts.velocity ? [
			opts.velocity[0],
			opts.velocity[1],
			opts.velocity[2]
		] : [
			0,
			0,
			0
		];
		this.angularVelocity = opts.angularVelocity ? [
			opts.angularVelocity[0],
			opts.angularVelocity[1],
			opts.angularVelocity[2]
		] : [
			0,
			0,
			0
		];
		this.linearDamping = opts.linearDamping ?? .08;
		this.angularDamping = opts.angularDamping ?? 1.8;
		this.gravityScale = opts.gravityScale ?? 1;
		this.invInertiaLocal = this._computeInvInertia(opts.shape, this.mass);
		this.collider = new PhysicsCollider3D({
			id: `${this.id}.col`,
			shape: opts.shape,
			position: this.position,
			rotationQuaternion: this.rotationQuaternion,
			layer: opts.layer,
			mask: opts.mask,
			friction: opts.friction ?? .5,
			restitution: opts.restitution ?? .2,
			tag: opts.tag,
			entity: opts.entity,
			userData: opts.userData
		});
		this.collider.body = this;
	}
	_computeInvInertia(shape, mass) {
		if (mass <= 0) return [
			0,
			0,
			0
		];
		if (shape.kind === "sphere") {
			const inv = 1 / (.4 * mass * Math.max(.05, shape.radius) ** 2);
			return this.freezeRotationXZ ? [
				0,
				inv,
				0
			] : [
				inv,
				inv,
				inv
			];
		}
		if (shape.kind === "capsule") {
			const r = Math.max(.05, shape.radius);
			const h = Math.max(.1, shape.halfHeight * 2 + r * 2);
			const ix = 1 / 12 * mass * (3 * r * r + h * h);
			const iy = .5 * mass * r * r;
			return this.freezeRotationXZ ? [
				0,
				1 / iy,
				0
			] : [
				1 / ix,
				1 / iy,
				1 / ix
			];
		}
		const wx = Math.max(.1, shape.halfExtents[0] * 2);
		const wy = Math.max(.1, shape.halfExtents[1] * 2);
		const wz = Math.max(.1, shape.halfExtents[2] * 2);
		const ix = 1 / 12 * mass * (wy * wy + wz * wz);
		const iy = 1 / 12 * mass * (wx * wx + wz * wz);
		const iz = 1 / 12 * mass * (wx * wx + wy * wy);
		return this.freezeRotationXZ ? [
			0,
			1 / iy,
			0
		] : [
			1 / ix,
			1 / iy,
			1 / iz
		];
	}
	setPosition(x, y, z) {
		this.position[0] = x;
		this.position[1] = y;
		this.position[2] = z;
		this.collider.setPosition(x, y, z);
		return this;
	}
	setRotationQuaternion(x, y, z, w) {
		quatNormalize(this.rotationQuaternion, [
			x,
			y,
			z,
			w
		]);
		this.collider.setRotationQuaternion(this.rotationQuaternion[0], this.rotationQuaternion[1], this.rotationQuaternion[2], this.rotationQuaternion[3]);
		return this;
	}
	/** Compute linear velocity `[vx, vy, vz]` of a world-space point attached to this body (`v + omega x r`). */
	getVelocityAtWorldPoint(worldPoint, out = [
		0,
		0,
		0
	]) {
		const rx = worldPoint[0] - this.position[0];
		const ry = worldPoint[1] - this.position[1];
		const rz = worldPoint[2] - this.position[2];
		const wx = this.angularVelocity[0], wy = this.angularVelocity[1], wz = this.angularVelocity[2];
		out[0] = this.velocity[0] + (wy * rz - wz * ry);
		out[1] = this.velocity[1] + (wz * rx - wx * rz);
		out[2] = this.velocity[2] + (wx * ry - wy * rx);
		return out;
	}
	applyForce(force) {
		if (this.invMass <= 0) return this;
		this._forceAccum[0] += force[0];
		this._forceAccum[1] += force[1];
		this._forceAccum[2] += force[2];
		return this;
	}
	applyForceAtPoint(force, worldPoint) {
		if (this.invMass <= 0) return this;
		this._forceAccum[0] += force[0];
		this._forceAccum[1] += force[1];
		this._forceAccum[2] += force[2];
		const rx = worldPoint[0] - this.position[0];
		const ry = worldPoint[1] - this.position[1];
		const rz = worldPoint[2] - this.position[2];
		this._torqueAccum[0] += ry * force[2] - rz * force[1];
		this._torqueAccum[1] += rz * force[0] - rx * force[2];
		this._torqueAccum[2] += rx * force[1] - ry * force[0];
		return this;
	}
	applyImpulse(impulse) {
		if (this.invMass <= 0) return this;
		this.velocity[0] += impulse[0] * this.invMass;
		this.velocity[1] += impulse[1] * this.invMass;
		this.velocity[2] += impulse[2] * this.invMass;
		return this;
	}
	/** Subscribe to impact contact events involving this rigid body (returns an unsubscribe cleanup function). */
	onCollision(listener) {
		this._collisionListeners.add(listener);
		return () => {
			this._collisionListeners.delete(listener);
		};
	}
	applyAngularImpulse(torqueImpulse) {
		if (this.invMass <= 0) return this;
		const localT = [
			0,
			0,
			0
		];
		invRotateVecByQuat(localT, torqueImpulse, this.rotationQuaternion);
		localT[0] *= this.invInertiaLocal[0];
		localT[1] *= this.invInertiaLocal[1];
		localT[2] *= this.invInertiaLocal[2];
		const worldDw = [
			0,
			0,
			0
		];
		rotateVecByQuat(worldDw, localT, this.rotationQuaternion);
		this.angularVelocity[0] += worldDw[0];
		this.angularVelocity[1] += worldDw[1];
		this.angularVelocity[2] += worldDw[2];
		if (this.freezeRotationXZ) {
			this.angularVelocity[0] = 0;
			this.angularVelocity[2] = 0;
		}
		return this;
	}
	applyImpulseAtPoint(impulse, worldPoint) {
		if (this.invMass <= 0) return this;
		this.velocity[0] += impulse[0] * this.invMass;
		this.velocity[1] += impulse[1] * this.invMass;
		this.velocity[2] += impulse[2] * this.invMass;
		const rx = worldPoint[0] - this.position[0];
		const ry = worldPoint[1] - this.position[1];
		const rz = worldPoint[2] - this.position[2];
		return this.applyAngularImpulse([
			ry * impulse[2] - rz * impulse[1],
			rz * impulse[0] - rx * impulse[2],
			rx * impulse[1] - ry * impulse[0]
		]);
	}
	/** @internal */
	_integrateForces(dt, gravity) {
		if (this.invMass <= 0) return;
		this.velocity[0] += (gravity[0] * this.gravityScale + this._forceAccum[0] * this.invMass) * dt;
		this.velocity[1] += (gravity[1] * this.gravityScale + this._forceAccum[1] * this.invMass) * dt;
		this.velocity[2] += (gravity[2] * this.gravityScale + this._forceAccum[2] * this.invMass) * dt;
		const localT = [
			0,
			0,
			0
		];
		invRotateVecByQuat(localT, this._torqueAccum, this.rotationQuaternion);
		localT[0] *= this.invInertiaLocal[0] * dt;
		localT[1] *= this.invInertiaLocal[1] * dt;
		localT[2] *= this.invInertiaLocal[2] * dt;
		const worldDw = [
			0,
			0,
			0
		];
		rotateVecByQuat(worldDw, localT, this.rotationQuaternion);
		this.angularVelocity[0] += worldDw[0];
		this.angularVelocity[1] += worldDw[1];
		this.angularVelocity[2] += worldDw[2];
		const linDecay = Math.exp(-Math.max(0, this.linearDamping) * dt);
		const angDecay = Math.exp(-Math.max(0, this.angularDamping) * dt);
		this.velocity[0] *= linDecay;
		this.velocity[1] *= linDecay;
		this.velocity[2] *= linDecay;
		this.angularVelocity[0] = this.freezeRotationXZ ? 0 : this.angularVelocity[0] * angDecay;
		this.angularVelocity[1] *= angDecay;
		this.angularVelocity[2] = this.freezeRotationXZ ? 0 : this.angularVelocity[2] * angDecay;
		this._forceAccum[0] = 0;
		this._forceAccum[1] = 0;
		this._forceAccum[2] = 0;
		this._torqueAccum[0] = 0;
		this._torqueAccum[1] = 0;
		this._torqueAccum[2] = 0;
	}
	/** @internal */
	_integrateVelocities(dt) {
		if (this.kinematic && this.invMass <= 0) {
			this.collider.setPosition(this.position[0], this.position[1], this.position[2]);
			this.collider.setRotationQuaternion(this.rotationQuaternion[0], this.rotationQuaternion[1], this.rotationQuaternion[2], this.rotationQuaternion[3]);
			return;
		}
		if (this.invMass <= 0) return;
		this.position[0] += this.velocity[0] * dt;
		this.position[1] += this.velocity[1] * dt;
		this.position[2] += this.velocity[2] * dt;
		const wx = this.angularVelocity[0], wy = this.angularVelocity[1], wz = this.angularVelocity[2];
		const wMag = Math.hypot(wx, wy, wz);
		if (wMag > 1e-7) {
			const halfAngle = .5 * wMag * dt;
			const s = Math.sin(halfAngle) / wMag;
			const dq = [
				wx * s,
				wy * s,
				wz * s,
				Math.cos(halfAngle)
			];
			const nextQ = [
				0,
				0,
				0,
				1
			];
			quatMultiply(nextQ, dq, this.rotationQuaternion);
			quatNormalize(this.rotationQuaternion, nextQ);
		}
		this.collider.setPosition(this.position[0], this.position[1], this.position[2]);
		this.collider.setRotationQuaternion(this.rotationQuaternion[0], this.rotationQuaternion[1], this.rotationQuaternion[2], this.rotationQuaternion[3]);
		if (this.collider.entity) {
			this.collider.entity.transform.setPosition(this.position[0], this.position[1], this.position[2]);
			this.collider.entity.transform.setRotationQuaternion(this.rotationQuaternion[0], this.rotationQuaternion[1], this.rotationQuaternion[2], this.rotationQuaternion[3]);
		}
	}
};
function rayIntersectAabb(ox, oy, oz, dx, dy, dz, minX, minY, minZ, maxX, maxY, maxZ, maxDist) {
	let tmin = 0;
	let tmax = maxDist;
	let hnx = 0, hny = 0, hnz = 0;
	const checkAxis = (o, d, lo, hi, ax, ay, az) => {
		if (Math.abs(d) < 1e-9) return o >= lo && o <= hi;
		const inv = 1 / d;
		let t1 = (lo - o) * inv;
		let t2 = (hi - o) * inv;
		let sgn = -1;
		if (t1 > t2) {
			const tmp = t1;
			t1 = t2;
			t2 = tmp;
			sgn = 1;
		}
		if (t1 > tmin) {
			tmin = t1;
			hnx = ax * sgn;
			hny = ay * sgn;
			hnz = az * sgn;
		}
		if (t2 < tmax) tmax = t2;
		return tmin <= tmax;
	};
	if (!checkAxis(ox, dx, minX, maxX, 1, 0, 0)) return null;
	if (!checkAxis(oy, dy, minY, maxY, 0, 1, 0)) return null;
	if (!checkAxis(oz, dz, minZ, maxZ, 0, 0, 1)) return null;
	if (tmin < 0 || tmin > maxDist) return null;
	if (hnx === 0 && hny === 0 && hnz === 0) {
		hnx = -dx;
		hny = -dy;
		hnz = -dz;
	}
	return {
		t: tmin,
		nx: hnx,
		ny: hny,
		nz: hnz
	};
}
function rayIntersectSphere(ox, oy, oz, dx, dy, dz, cx, cy, cz, r, maxDist) {
	const mx = ox - cx, my = oy - cy, mz = oz - cz;
	const b = mx * dx + my * dy + mz * dz;
	const c = mx * mx + my * my + mz * mz - r * r;
	if (c > 0 && b > 0) return null;
	const disc = b * b - c;
	if (disc < 0) return null;
	let t = -b - Math.sqrt(disc);
	if (t < 0) t = 0;
	if (t > maxDist) return null;
	const hx = ox + dx * t - cx;
	const hy = oy + dy * t - cy;
	const hz = oz + dz * t - cz;
	const hl = Math.hypot(hx, hy, hz) || 1;
	return {
		t,
		nx: hx / hl,
		ny: hy / hl,
		nz: hz / hl
	};
}
function rayIntersectVerticalLocalCapsule(ox, oy, oz, dx, dy, dz, r, hh, maxDist) {
	let best = null;
	const a = dx * dx + dz * dz;
	if (a > 1e-10) {
		const b = ox * dx + oz * dz;
		const c = ox * ox + oz * oz - r * r;
		const disc = b * b - a * c;
		if (disc >= 0) {
			let t = (-b - Math.sqrt(disc)) / a;
			if (t < 0) t = 0;
			if (t <= maxDist) {
				const yAt = oy + dy * t;
				if (Math.abs(yAt) <= hh) {
					const hx = ox + dx * t;
					const hz = oz + dz * t;
					const hl = Math.hypot(hx, hz) || 1;
					best = {
						t,
						nx: hx / hl,
						ny: 0,
						nz: hz / hl
					};
				}
			}
		}
	}
	const topCap = rayIntersectSphere(ox, oy, oz, dx, dy, dz, 0, hh, 0, r, best ? best.t : maxDist);
	if (topCap && (!best || topCap.t < best.t)) best = topCap;
	const botCap = rayIntersectSphere(ox, oy, oz, dx, dy, dz, 0, -hh, 0, r, best ? best.t : maxDist);
	if (botCap && (!best || botCap.t < best.t)) best = botCap;
	return best;
}
function rayIntersectCollider(col, ox, oy, oz, dx, dy, dz, maxDist) {
	const b = col.aabb;
	if (!rayIntersectAabb(ox, oy, oz, dx, dy, dz, b.minX, b.minY, b.minZ, b.maxX, b.maxY, b.maxZ, maxDist)) return null;
	const s = col.shape;
	if (s.kind === "sphere") {
		const hit = rayIntersectSphere(ox, oy, oz, dx, dy, dz, col.position[0], col.position[1], col.position[2], s.radius, maxDist);
		if (!hit) return null;
		return {
			collider: col,
			distance: hit.t,
			point: [
				ox + dx * hit.t,
				oy + dy * hit.t,
				oz + dz * hit.t
			],
			normal: [
				hit.nx,
				hit.ny,
				hit.nz
			]
		};
	}
	if (s.kind === "box") {
		const locO = [
			0,
			0,
			0
		];
		const locD = [
			0,
			0,
			0
		];
		invRotateVecByQuat(locO, [
			ox - col.position[0],
			oy - col.position[1],
			oz - col.position[2]
		], col.rotationQuaternion);
		invRotateVecByQuat(locD, [
			dx,
			dy,
			dz
		], col.rotationQuaternion);
		const hx = s.halfExtents[0], hy = s.halfExtents[1], hz = s.halfExtents[2];
		const hit = rayIntersectAabb(locO[0], locO[1], locO[2], locD[0], locD[1], locD[2], -hx, -hy, -hz, hx, hy, hz, maxDist);
		if (!hit) return null;
		const wn = [
			0,
			0,
			0
		];
		rotateVecByQuat(wn, [
			hit.nx,
			hit.ny,
			hit.nz
		], col.rotationQuaternion);
		return {
			collider: col,
			distance: hit.t,
			point: [
				ox + dx * hit.t,
				oy + dy * hit.t,
				oz + dz * hit.t
			],
			normal: wn
		};
	}
	if (s.kind === "capsule") {
		const locO = [
			0,
			0,
			0
		];
		const locD = [
			0,
			0,
			0
		];
		invRotateVecByQuat(locO, [
			ox - col.position[0],
			oy - col.position[1],
			oz - col.position[2]
		], col.rotationQuaternion);
		invRotateVecByQuat(locD, [
			dx,
			dy,
			dz
		], col.rotationQuaternion);
		const hit = rayIntersectVerticalLocalCapsule(locO[0], locO[1], locO[2], locD[0], locD[1], locD[2], s.radius, s.halfHeight, maxDist);
		if (!hit) return null;
		const wn = [
			0,
			0,
			0
		];
		rotateVecByQuat(wn, [
			hit.nx,
			hit.ny,
			hit.nz
		], col.rotationQuaternion);
		return {
			collider: col,
			distance: hit.t,
			point: [
				ox + dx * hit.t,
				oy + dy * hit.t,
				oz + dz * hit.t
			],
			normal: wn
		};
	}
	const steps = Math.min(256, Math.max(16, Math.ceil(maxDist / .5)));
	const dt = maxDist / steps;
	let prevT = 0;
	let prevAbove = oy - s.sampleHeight(ox, oz);
	for (let i = 1; i <= steps; i++) {
		const t = i * dt;
		const px = ox + dx * t;
		const py = oy + dy * t;
		const pz = oz + dz * t;
		if (px < s.minX || px > s.maxX || pz < s.minZ || pz > s.maxZ) {
			prevT = t;
			continue;
		}
		const above = py - s.sampleHeight(px, pz);
		if (above <= 0 && prevAbove >= 0) {
			let lo = prevT;
			let hi = t;
			for (let k = 0; k < 8; k++) {
				const mid = .5 * (lo + hi);
				const mx = ox + dx * mid, my = oy + dy * mid, mz = oz + dz * mid;
				if (my - s.sampleHeight(mx, mz) <= 0) hi = mid;
				else lo = mid;
			}
			const hitT = .5 * (lo + hi);
			const hx = ox + dx * hitT, hz = oz + dz * hitT;
			const hy = s.sampleHeight(hx, hz);
			const eps = .15;
			const hL = s.sampleHeight(hx - eps, hz);
			const hR = s.sampleHeight(hx + eps, hz);
			const hD = s.sampleHeight(hx, hz - eps);
			const hU = s.sampleHeight(hx, hz + eps);
			let nx = hL - hR;
			let ny = 2 * eps;
			let nz = hD - hU;
			const nl = Math.hypot(nx, ny, nz) || 1;
			return {
				collider: col,
				distance: hitT,
				point: [
					hx,
					hy,
					hz
				],
				normal: [
					nx / nl,
					ny / nl,
					nz / nl
				]
			};
		}
		prevT = t;
		prevAbove = above;
	}
	return null;
}
/** Closest point & outward penetration push vector for a sphere `(cx, cy, cz, r)` against `col`. */
function spherePenetrationAgainstCollider(cx, cy, cz, r, col) {
	const b = col.aabb;
	if (cx + r < b.minX || cx - r > b.maxX || cy + r < b.minY || cy - r > b.maxY || cz + r < b.minZ || cz - r > b.maxZ) return null;
	const s = col.shape;
	if (s.kind === "sphere") {
		const dx = cx - col.position[0];
		const dy = cy - col.position[1];
		const dz = cz - col.position[2];
		const dist = Math.hypot(dx, dy, dz);
		const sumR = r + s.radius;
		if (dist >= sumR) return null;
		const nx = dist > 1e-7 ? dx / dist : 0;
		const ny = dist > 1e-7 ? dy / dist : 1;
		const nz = dist > 1e-7 ? dz / dist : 0;
		return {
			depth: sumR - dist,
			nx,
			ny,
			nz,
			contact: [
				col.position[0] + nx * s.radius,
				col.position[1] + ny * s.radius,
				col.position[2] + nz * s.radius
			]
		};
	}
	if (s.kind === "box") {
		const loc = [
			0,
			0,
			0
		];
		invRotateVecByQuat(loc, [
			cx - col.position[0],
			cy - col.position[1],
			cz - col.position[2]
		], col.rotationQuaternion);
		const hx = s.halfExtents[0], hy = s.halfExtents[1], hz = s.halfExtents[2];
		const qx = clamp(loc[0], -hx, hx);
		const qy = clamp(loc[1], -hy, hy);
		const qz = clamp(loc[2], -hz, hz);
		const dx = loc[0] - qx;
		const dy = loc[1] - qy;
		const dz = loc[2] - qz;
		const dist2 = dx * dx + dy * dy + dz * dz;
		if (dist2 >= r * r) return null;
		let lnx = 0, lny = 1, lnz = 0;
		let depth = 0;
		let cLoc = [
			qx,
			qy,
			qz
		];
		if (dist2 > 1e-12) {
			const dist = Math.sqrt(dist2);
			lnx = dx / dist;
			lny = dy / dist;
			lnz = dz / dist;
			depth = r - dist;
		} else {
			const px = hx - Math.abs(loc[0]);
			const py = hy - Math.abs(loc[1]);
			const pz = hz - Math.abs(loc[2]);
			if (py <= px && py <= pz) {
				lnx = 0;
				lny = loc[1] >= 0 ? 1 : -1;
				lnz = 0;
				depth = py + r;
				cLoc = [
					loc[0],
					lny * hy,
					loc[2]
				];
			} else if (px <= pz) {
				lnx = loc[0] >= 0 ? 1 : -1;
				lny = 0;
				lnz = 0;
				depth = px + r;
				cLoc = [
					lnx * hx,
					loc[1],
					loc[2]
				];
			} else {
				lnx = 0;
				lny = 0;
				lnz = loc[2] >= 0 ? 1 : -1;
				depth = pz + r;
				cLoc = [
					loc[0],
					loc[1],
					lnz * hz
				];
			}
		}
		const wn = [
			0,
			0,
			0
		];
		const wc = [
			0,
			0,
			0
		];
		rotateVecByQuat(wn, [
			lnx,
			lny,
			lnz
		], col.rotationQuaternion);
		rotateVecByQuat(wc, cLoc, col.rotationQuaternion);
		wc[0] += col.position[0];
		wc[1] += col.position[1];
		wc[2] += col.position[2];
		return {
			depth,
			nx: wn[0],
			ny: wn[1],
			nz: wn[2],
			contact: wc
		};
	}
	if (s.kind === "capsule") {
		const loc = [
			0,
			0,
			0
		];
		invRotateVecByQuat(loc, [
			cx - col.position[0],
			cy - col.position[1],
			cz - col.position[2]
		], col.rotationQuaternion);
		const segY = clamp(loc[1], -s.halfHeight, s.halfHeight);
		const dx = loc[0];
		const dy = loc[1] - segY;
		const dz = loc[2];
		const dist = Math.hypot(dx, dy, dz);
		const sumR = r + s.radius;
		if (dist >= sumR) return null;
		const lnx = dist > 1e-7 ? dx / dist : 1;
		const lny = dist > 1e-7 ? dy / dist : 0;
		const lnz = dist > 1e-7 ? dz / dist : 0;
		const wn = [
			0,
			0,
			0
		];
		const wc = [
			0,
			0,
			0
		];
		rotateVecByQuat(wn, [
			lnx,
			lny,
			lnz
		], col.rotationQuaternion);
		rotateVecByQuat(wc, [
			lnx * s.radius,
			segY + lny * s.radius,
			lnz * s.radius
		], col.rotationQuaternion);
		wc[0] += col.position[0];
		wc[1] += col.position[1];
		wc[2] += col.position[2];
		return {
			depth: sumR - dist,
			nx: wn[0],
			ny: wn[1],
			nz: wn[2],
			contact: wc
		};
	}
	if (cx < s.minX || cx > s.maxX || cz < s.minZ || cz > s.maxZ) return null;
	const h = s.sampleHeight(cx, cz);
	if (cy - r >= h) return null;
	const eps = .15;
	const hL = s.sampleHeight(cx - eps, cz);
	const hR = s.sampleHeight(cx + eps, cz);
	const hD = s.sampleHeight(cx, cz - eps);
	const hU = s.sampleHeight(cx, cz + eps);
	let nx = hL - hR;
	let ny = 2 * eps;
	let nz = hD - hU;
	const nl = Math.hypot(nx, ny, nz) || 1;
	nx /= nl;
	ny /= nl;
	nz /= nl;
	const depth = (h - (cy - r)) * ny;
	if (depth <= 0) return null;
	return {
		depth,
		nx,
		ny,
		nz,
		contact: [
			cx,
			h,
			cz
		]
	};
}
/** Check upright capsule (`footPos = [fx, fy, fz]`, `radius`, `totalHeight`) penetration against `col`. */
function uprightCapsulePenetration(fx, fy, fz, radius, totalHeight, col) {
	const r = Math.max(.01, radius);
	const h = Math.max(r * 2, totalHeight);
	const botY = fy + r;
	const topY = fy + h - r;
	const midY = .5 * (botY + topY);
	const ySamples = topY - botY > 1e-4 ? [
		botY,
		midY,
		topY
	] : [botY];
	let best = null;
	for (let i = 0; i < ySamples.length; i++) {
		const pen = spherePenetrationAgainstCollider(fx, ySamples[i], fz, r, col);
		if (pen && (!best || pen.depth > best.depth)) best = {
			depth: pen.depth,
			nx: pen.nx,
			ny: pen.ny,
			nz: pen.nz
		};
	}
	return best;
}
let _nextJointSeq = 1;
/**
* 3D Point-to-Point Ball-and-Socket Joint with optional anatomical Swing-Cone Angular Limit (`@holtjs/stage/physics3d`).
* Solves the exact `3x3` coupled translational + rotational effective-mass impulse matrix plus Baumgarte & split-position stabilization.
*/
var BallSocketJoint3D = class {
	id;
	bodyA;
	bodyB;
	localAnchorA;
	localAnchorB;
	maxConeAngleRad;
	localAxisA;
	localAxisB;
	stiffness;
	collideConnected;
	enabled = true;
	constructor(opts) {
		this.id = opts.id ?? `joint3d_${_nextJointSeq++}`;
		this.bodyA = opts.bodyA;
		this.bodyB = opts.bodyB ?? null;
		this.localAnchorA = [
			opts.localAnchorA[0],
			opts.localAnchorA[1],
			opts.localAnchorA[2]
		];
		this.localAnchorB = [
			opts.localAnchorB[0],
			opts.localAnchorB[1],
			opts.localAnchorB[2]
		];
		this.maxConeAngleRad = opts.maxConeAngleRad != null ? Math.max(.02, Math.min(Math.PI, opts.maxConeAngleRad)) : null;
		const axA = opts.localAxisA ?? [
			0,
			1,
			0
		];
		const lA = Math.hypot(axA[0], axA[1], axA[2]) || 1;
		this.localAxisA = [
			axA[0] / lA,
			axA[1] / lA,
			axA[2] / lA
		];
		const axB = opts.localAxisB ?? [
			0,
			1,
			0
		];
		const lB = Math.hypot(axB[0], axB[1], axB[2]) || 1;
		this.localAxisB = [
			axB[0] / lB,
			axB[1] / lB,
			axB[2] / lB
		];
		this.stiffness = clamp(opts.stiffness ?? .24, .01, .9);
		this.collideConnected = opts.collideConnected ?? false;
	}
	getWorldAnchorA(out = [
		0,
		0,
		0
	]) {
		rotateVecByQuat(out, this.localAnchorA, this.bodyA.rotationQuaternion);
		out[0] += this.bodyA.position[0];
		out[1] += this.bodyA.position[1];
		out[2] += this.bodyA.position[2];
		return out;
	}
	getWorldAnchorB(out = [
		0,
		0,
		0
	]) {
		if (!this.bodyB) {
			out[0] = this.localAnchorB[0];
			out[1] = this.localAnchorB[1];
			out[2] = this.localAnchorB[2];
			return out;
		}
		rotateVecByQuat(out, this.localAnchorB, this.bodyB.rotationQuaternion);
		out[0] += this.bodyB.position[0];
		out[1] += this.bodyB.position[1];
		out[2] += this.bodyB.position[2];
		return out;
	}
	/** @internal Solve velocity + Baumgarte impulse constraint for one solver iteration. */
	_solveVelocity(subDt) {
		if (!this.enabled) return;
		const a = this.bodyA;
		const b = this.bodyB;
		const invMassB = b ? b.invMass : 0;
		if (a.invMass <= 0 && invMassB <= 0) return;
		const rA = [
			0,
			0,
			0
		];
		rotateVecByQuat(rA, this.localAnchorA, a.rotationQuaternion);
		const pA = [
			a.position[0] + rA[0],
			a.position[1] + rA[1],
			a.position[2] + rA[2]
		];
		const rB = [
			0,
			0,
			0
		];
		let pBx = this.localAnchorB[0], pBy = this.localAnchorB[1], pBz = this.localAnchorB[2];
		if (b) {
			rotateVecByQuat(rB, this.localAnchorB, b.rotationQuaternion);
			pBx = b.position[0] + rB[0];
			pBy = b.position[1] + rB[1];
			pBz = b.position[2] + rB[2];
		}
		const va = a.getVelocityAtWorldPoint(pA);
		const vb = b ? b.getVelocityAtWorldPoint([
			pBx,
			pBy,
			pBz
		]) : [
			0,
			0,
			0
		];
		const biasScale = this.stiffness / Math.max(1e-4, subDt);
		const rhsX = -(va[0] - vb[0] + (pA[0] - pBx) * biasScale);
		const rhsY = -(va[1] - vb[1] + (pA[1] - pBy) * biasScale);
		const rhsZ = -(va[2] - vb[2] + (pA[2] - pBz) * biasScale);
		const evalColumn = (ex, ey, ez, colOut) => {
			const invSum = a.invMass + invMassB;
			let dvx = invSum * ex;
			let dvy = invSum * ey;
			let dvz = invSum * ez;
			if (a.invMass > 0) {
				const tx = rA[1] * ez - rA[2] * ey;
				const ty = rA[2] * ex - rA[0] * ez;
				const tz = rA[0] * ey - rA[1] * ex;
				const locT = [
					0,
					0,
					0
				];
				invRotateVecByQuat(locT, [
					tx,
					ty,
					tz
				], a.rotationQuaternion);
				locT[0] *= a.invInertiaLocal[0];
				locT[1] *= a.invInertiaLocal[1];
				locT[2] *= a.invInertiaLocal[2];
				const dw = [
					0,
					0,
					0
				];
				rotateVecByQuat(dw, locT, a.rotationQuaternion);
				if (a.freezeRotationXZ) {
					dw[0] = 0;
					dw[2] = 0;
				}
				dvx += dw[1] * rA[2] - dw[2] * rA[1];
				dvy += dw[2] * rA[0] - dw[0] * rA[2];
				dvz += dw[0] * rA[1] - dw[1] * rA[0];
			}
			if (b && b.invMass > 0) {
				const tx = rB[1] * ez - rB[2] * ey;
				const ty = rB[2] * ex - rB[0] * ez;
				const tz = rB[0] * ey - rB[1] * ex;
				const locT = [
					0,
					0,
					0
				];
				invRotateVecByQuat(locT, [
					tx,
					ty,
					tz
				], b.rotationQuaternion);
				locT[0] *= b.invInertiaLocal[0];
				locT[1] *= b.invInertiaLocal[1];
				locT[2] *= b.invInertiaLocal[2];
				const dw = [
					0,
					0,
					0
				];
				rotateVecByQuat(dw, locT, b.rotationQuaternion);
				if (b.freezeRotationXZ) {
					dw[0] = 0;
					dw[2] = 0;
				}
				dvx += dw[1] * rB[2] - dw[2] * rB[1];
				dvy += dw[2] * rB[0] - dw[0] * rB[2];
				dvz += dw[0] * rB[1] - dw[1] * rB[0];
			}
			colOut[0] = dvx;
			colOut[1] = dvy;
			colOut[2] = dvz;
		};
		const c0 = [
			0,
			0,
			0
		];
		const c1 = [
			0,
			0,
			0
		];
		const c2 = [
			0,
			0,
			0
		];
		evalColumn(1, 0, 0, c0);
		evalColumn(0, 1, 0, c1);
		evalColumn(0, 0, 1, c2);
		c0[0] += 1e-6;
		c1[1] += 1e-6;
		c2[2] += 1e-6;
		const m00 = c0[0], m01 = c1[0], m02 = c2[0];
		const m10 = c0[1], m11 = c1[1], m12 = c2[1];
		const m20 = c0[2], m21 = c1[2], m22 = c2[2];
		const co00 = m11 * m22 - m12 * m21;
		const co01 = -(m10 * m22 - m12 * m20);
		const co02 = m10 * m21 - m11 * m20;
		const det = m00 * co00 + m01 * co01 + m02 * co02;
		if (Math.abs(det) > 1e-10) {
			const invDet = 1 / det;
			const co10 = -(m01 * m22 - m02 * m21);
			const co11 = m00 * m22 - m02 * m20;
			const co12 = -(m00 * m21 - m01 * m20);
			const co20 = m01 * m12 - m02 * m11;
			const co21 = -(m00 * m12 - m02 * m10);
			const co22 = m00 * m11 - m01 * m10;
			const jx = (co00 * rhsX + co10 * rhsY + co20 * rhsZ) * invDet;
			const jy = (co01 * rhsX + co11 * rhsY + co21 * rhsZ) * invDet;
			const jz = (co02 * rhsX + co12 * rhsY + co22 * rhsZ) * invDet;
			a.applyImpulseAtPoint([
				jx,
				jy,
				jz
			], pA);
			if (b) b.applyImpulseAtPoint([
				-jx,
				-jy,
				-jz
			], [
				pBx,
				pBy,
				pBz
			]);
		}
		if (this.maxConeAngleRad !== null) {
			const uA = [
				0,
				0,
				0
			];
			rotateVecByQuat(uA, this.localAxisA, a.rotationQuaternion);
			const uB = [
				0,
				0,
				0
			];
			if (b) rotateVecByQuat(uB, this.localAxisB, b.rotationQuaternion);
			else {
				uB[0] = this.localAxisB[0];
				uB[1] = this.localAxisB[1];
				uB[2] = this.localAxisB[2];
			}
			const cosTheta = clamp(v3Dot(uA[0], uA[1], uA[2], uB[0], uB[1], uB[2]), -1, 1);
			const theta = Math.acos(cosTheta);
			if (theta > this.maxConeAngleRad) {
				let ax = uA[1] * uB[2] - uA[2] * uB[1];
				let ay = uA[2] * uB[0] - uA[0] * uB[2];
				let az = uA[0] * uB[1] - uA[1] * uB[0];
				const al = Math.hypot(ax, ay, az);
				if (al > 1e-6) {
					ax /= al;
					ay /= al;
					az /= al;
					const angBias = (theta - this.maxConeAngleRad) * this.stiffness * .85 / Math.max(1e-4, subDt);
					const wAlong = v3Dot(a.angularVelocity[0] - (b ? b.angularVelocity[0] : 0), a.angularVelocity[1] - (b ? b.angularVelocity[1] : 0), a.angularVelocity[2] - (b ? b.angularVelocity[2] : 0), ax, ay, az);
					const targetW = angBias;
					if (wAlong < targetW) {
						const invI = (a.invMass > 0 ? (a.invInertiaLocal[0] + a.invInertiaLocal[1] + a.invInertiaLocal[2]) / 3 : 0) + (b && b.invMass > 0 ? (b.invInertiaLocal[0] + b.invInertiaLocal[1] + b.invInertiaLocal[2]) / 3 : 0);
						if (invI > 1e-8) {
							const jAng = (targetW - wAlong) / invI;
							a.applyAngularImpulse([
								ax * jAng,
								ay * jAng,
								az * jAng
							]);
							if (b) b.applyAngularImpulse([
								-ax * jAng,
								-ay * jAng,
								-az * jAng
							]);
						}
					}
				}
			}
		}
	}
	/** @internal Direct post-substep positional snap preventing high-speed impact stretching. */
	_solvePosition() {
		if (!this.enabled) return;
		const a = this.bodyA;
		const b = this.bodyB;
		const invSum = a.invMass + (b ? b.invMass : 0);
		if (invSum <= 1e-8) return;
		const pA = this.getWorldAnchorA();
		const pB = this.getWorldAnchorB();
		const errX = pB[0] - pA[0];
		const errY = pB[1] - pA[1];
		const errZ = pB[2] - pA[2];
		const errDist = Math.hypot(errX, errY, errZ);
		if (errDist > 1e-4) {
			const clampFactor = Math.min(.65, .45 / Math.max(.45, errDist));
			const wA = a.invMass / invSum * clampFactor;
			const wB = b ? b.invMass / invSum * clampFactor : 0;
			if (a.invMass > 0) a.setPosition(a.position[0] + errX * wA, a.position[1] + errY * wA, a.position[2] + errZ * wA);
			if (b && b.invMass > 0) b.setPosition(b.position[0] - errX * wB, b.position[1] - errY * wB, b.position[2] - errZ * wB);
		}
	}
};
var PhysicsWorld3D = class {
	gravity;
	substeps;
	solverIterations;
	minCollisionEventSpeed;
	_colliders = [];
	_bodies = [];
	_joints = [];
	_nonCollidingPairs = /* @__PURE__ */ new Set();
	_collisionListeners = /* @__PURE__ */ new Set();
	_stepContactEvents = /* @__PURE__ */ new Map();
	constructor(options = {}) {
		this.gravity = options.gravity ? [
			options.gravity[0],
			options.gravity[1],
			options.gravity[2]
		] : [
			0,
			-9.81,
			0
		];
		this.substeps = Math.max(1, options.substeps ?? 2);
		this.solverIterations = Math.max(1, options.solverIterations ?? 6);
		this.minCollisionEventSpeed = Math.max(0, options.minCollisionEventSpeed ?? .65);
	}
	get colliders() {
		return this._colliders;
	}
	get bodies() {
		return this._bodies;
	}
	get joints() {
		return this._joints;
	}
	/** Subscribe to world-wide rigid-body impact contact events (deduplicated per colliding pair per `step()`). */
	onCollision(listener) {
		this._collisionListeners.add(listener);
		return () => {
			this._collisionListeners.delete(listener);
		};
	}
	_pairKey(a, b) {
		return a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
	}
	_rebuildNonCollidingPairs() {
		this._nonCollidingPairs.clear();
		for (let i = 0; i < this._joints.length; i++) {
			const j = this._joints[i];
			if (j.enabled && j.bodyB && !j.collideConnected) this._nonCollidingPairs.add(this._pairKey(j.bodyA, j.bodyB));
		}
	}
	addJoint(jointOrOptions) {
		const j = jointOrOptions instanceof BallSocketJoint3D ? jointOrOptions : new BallSocketJoint3D(jointOrOptions);
		if (!this._joints.includes(j)) this._joints.push(j);
		this._rebuildNonCollidingPairs();
		return j;
	}
	removeJoint(joint) {
		const idx = this._joints.indexOf(joint);
		if (idx < 0) return false;
		this._joints.splice(idx, 1);
		this._rebuildNonCollidingPairs();
		return true;
	}
	addCollider(colliderOrOptions) {
		const col = colliderOrOptions instanceof PhysicsCollider3D ? colliderOrOptions : new PhysicsCollider3D(colliderOrOptions);
		if (!this._colliders.includes(col)) this._colliders.push(col);
		return col;
	}
	removeCollider(collider) {
		const idx = this._colliders.indexOf(collider);
		if (idx < 0) return false;
		this._colliders.splice(idx, 1);
		return true;
	}
	addRigidBody(bodyOrOptions) {
		const body = bodyOrOptions instanceof RigidBody3D ? bodyOrOptions : new RigidBody3D(bodyOrOptions);
		if (!this._bodies.includes(body)) this._bodies.push(body);
		this.addCollider(body.collider);
		return body;
	}
	removeRigidBody(body) {
		this.removeCollider(body.collider);
		const idx = this._bodies.indexOf(body);
		if (idx < 0) return false;
		this._bodies.splice(idx, 1);
		return true;
	}
	clear() {
		this._colliders.length = 0;
		this._bodies.length = 0;
		this._joints.length = 0;
		this._nonCollidingPairs.clear();
		this._stepContactEvents.clear();
	}
	_passesFilter(col, filter) {
		if (!col.enabled) return false;
		if (!filter?.includeTriggers && col.isTrigger) return false;
		if (filter?.ignoreCollider && col === filter.ignoreCollider) return false;
		if (filter?.ignoreBody && col.body === filter.ignoreBody) return false;
		const mask = filter?.mask ?? 0xffffffff;
		if ((col.layer & mask) === 0) return false;
		if (filter?.predicate && !filter.predicate(col)) return false;
		return true;
	}
	/** Cast a 3D ray from `origin` along `direction` up to `maxDistance`, returning the closest `RaycastHit3D`. */
	raycast(origin, direction, maxDistance = 1e3, filter) {
		const dl = Math.hypot(direction[0], direction[1], direction[2]);
		if (dl < 1e-9 || maxDistance <= 0) return null;
		const dx = direction[0] / dl, dy = direction[1] / dl, dz = direction[2] / dl;
		let best = null;
		let curMax = maxDistance;
		for (let i = 0; i < this._colliders.length; i++) {
			const col = this._colliders[i];
			if (!this._passesFilter(col, filter)) continue;
			const hit = rayIntersectCollider(col, origin[0], origin[1], origin[2], dx, dy, dz, curMax);
			if (hit && hit.distance < curMax) {
				best = hit;
				curMax = hit.distance;
			}
		}
		return best;
	}
	/** Return all active colliders intersecting a world-space sphere `(center, radius)`. */
	overlapSphere(center, radius, filter) {
		const out = [];
		const r = Math.max(0, radius);
		for (let i = 0; i < this._colliders.length; i++) {
			const col = this._colliders[i];
			if (!this._passesFilter(col, filter)) continue;
			if (spherePenetrationAgainstCollider(center[0], center[1], center[2], r, col)) out.push(col);
		}
		return out;
	}
	/**
	* Move an upright 3D capsule (`footPosition`, `radius`, `totalHeight`) by `displacement` with:
	* - Iterative depenetration & multi-plane Quake/Godot crease-safe sliding (`dot(n1, n2)` crease vector prevent corner jitter)
	* - Walkable slope projection (`maxSlopeDeg`) vs. steep wall horizontal blocking
	* - Automatic curb / stair stepping (`stepOffset`)
	* - Downward ramp ground adhesion (`groundSnap`)
	*/
	moveAndSlideCapsule(footPosition, radius, totalHeight, displacement, options = {}) {
		const r = Math.max(.02, radius);
		const h = Math.max(r * 2 + .02, totalHeight);
		const minGroundNy = Math.cos((options.maxSlopeDeg ?? 46) * Math.PI / 180);
		const stepOffset = Math.max(0, options.stepOffset ?? .38);
		const groundSnap = Math.max(0, options.groundSnap ?? .12);
		const skin = Math.max(1e-4, options.skinWidth ?? .004);
		const maxSlides = Math.max(1, options.maxSlides ?? 4);
		let px = footPosition[0];
		let py = footPosition[1];
		let pz = footPosition[2];
		let grounded = false;
		let groundNormal = [
			0,
			1,
			0
		];
		let groundCollider = null;
		let hitWall = false;
		let wallNormal = [
			0,
			0,
			0
		];
		let steppedUp = false;
		const depenetrateAt = (tx, ty, tz, recordHits) => {
			let x = tx, y = ty, z = tz;
			const planes = [];
			let wallCol = null;
			for (let pass = 0; pass < 3; pass++) {
				let moved = false;
				for (let i = 0; i < this._colliders.length; i++) {
					const col = this._colliders[i];
					if (!this._passesFilter(col, options)) continue;
					const pen = uprightCapsulePenetration(x, y, z, r, h, col);
					if (!pen || pen.depth <= 0) continue;
					moved = true;
					const push = pen.depth + skin * .25;
					x += pen.nx * push;
					y += pen.ny * push;
					z += pen.nz * push;
					if (recordHits) {
						if (pen.ny >= minGroundNy) {
							grounded = true;
							groundNormal = [
								pen.nx,
								pen.ny,
								pen.nz
							];
							groundCollider = col;
						} else {
							hitWall = true;
							wallNormal = [
								pen.nx,
								pen.ny,
								pen.nz
							];
							wallCol = col;
						}
						if (!planes.some((p) => v3Dot(p[0], p[1], p[2], pen.nx, pen.ny, pen.nz) > .98)) planes.push([
							pen.nx,
							pen.ny,
							pen.nz
						]);
					}
				}
				if (!moved) break;
			}
			return {
				x,
				y,
				z,
				planes,
				wallCol
			};
		};
		const isCollisionFree = (tx, ty, tz) => {
			for (let i = 0; i < this._colliders.length; i++) {
				const col = this._colliders[i];
				if (!this._passesFilter(col, options)) continue;
				const pen = uprightCapsulePenetration(tx, ty, tz, r - skin * .5, h, col);
				if (pen && pen.depth > skin) return false;
			}
			return true;
		};
		let remX = displacement[0];
		let remY = displacement[1];
		let remZ = displacement[2];
		const subSteps = Math.max(1, Math.min(8, Math.ceil(Math.hypot(remX, remY, remZ) / Math.max(.05, r * .6))));
		const sx = remX / subSteps;
		const sy = remY / subSteps;
		const sz = remZ / subSteps;
		let velDirX = sx, velDirY = sy, velDirZ = sz;
		const allPlanes = [];
		for (let s = 0; s < subSteps; s++) {
			const res = depenetrateAt(px + velDirX, py + velDirY, pz + velDirZ, true);
			const horizSpeed = Math.hypot(velDirX, velDirZ);
			if (res.wallCol && stepOffset > .01 && horizSpeed > 1e-4) {
				const upY = py + stepOffset;
				if (isCollisionFree(px, upY, pz) && isCollisionFree(px + velDirX, upY, pz + velDirZ)) {
					const downHit = this.raycast([
						px + velDirX,
						upY + r,
						pz + velDirZ
					], [
						0,
						-1,
						0
					], stepOffset + r + skin * 2, options);
					if (downHit && downHit.normal[1] >= minGroundNy) {
						const landY = downHit.point[1] + skin;
						if (landY > py + .005 && landY <= py + stepOffset + .02 && isCollisionFree(px + velDirX, landY, pz + velDirZ)) {
							px = px + velDirX;
							py = landY;
							pz = pz + velDirZ;
							grounded = true;
							groundNormal = [
								downHit.normal[0],
								downHit.normal[1],
								downHit.normal[2]
							];
							groundCollider = downHit.collider;
							hitWall = false;
							steppedUp = true;
							continue;
						}
					}
				}
			}
			px = res.x;
			py = res.y;
			pz = res.z;
			for (const pl of res.planes) if (allPlanes.length < maxSlides && !allPlanes.some((q) => v3Dot(q[0], q[1], q[2], pl[0], pl[1], pl[2]) > .98)) allPlanes.push(pl);
			if (allPlanes.length >= 2) {
				const n0 = allPlanes[allPlanes.length - 2];
				const n1 = allPlanes[allPlanes.length - 1];
				if (v3Dot(velDirX, velDirY, velDirZ, n0[0], n0[1], n0[2]) < 0 && v3Dot(velDirX, velDirY, velDirZ, n1[0], n1[1], n1[2]) < 0) {
					let cx = n0[1] * n1[2] - n0[2] * n1[1];
					let cy = n0[2] * n1[0] - n0[0] * n1[2];
					let cz = n0[0] * n1[1] - n0[1] * n1[0];
					const cl = Math.hypot(cx, cy, cz);
					if (cl > 1e-5) {
						cx /= cl;
						cy /= cl;
						cz /= cl;
						const proj = v3Dot(velDirX, velDirY, velDirZ, cx, cy, cz);
						velDirX = cx * proj;
						velDirY = cy * proj;
						velDirZ = cz * proj;
					} else {
						velDirX = 0;
						velDirY = 0;
						velDirZ = 0;
					}
				}
			} else if (allPlanes.length === 1) {
				const n0 = allPlanes[0];
				const vn = v3Dot(velDirX, velDirY, velDirZ, n0[0], n0[1], n0[2]);
				if (vn < 0) {
					velDirX -= n0[0] * vn;
					velDirY -= n0[1] * vn;
					velDirZ -= n0[2] * vn;
				}
			}
		}
		if (!grounded && groundSnap > 0 && displacement[1] <= .001) {
			const snapRay = this.raycast([
				px,
				py + r,
				pz
			], [
				0,
				-1,
				0
			], r + groundSnap, options);
			if (snapRay && snapRay.normal[1] >= minGroundNy) {
				const snapY = snapRay.point[1] + skin;
				if (isCollisionFree(px, snapY, pz)) {
					py = snapY;
					grounded = true;
					groundNormal = [
						snapRay.normal[0],
						snapRay.normal[1],
						snapRay.normal[2]
					];
					groundCollider = snapRay.collider;
				}
			}
		}
		return {
			position: [
				px,
				py,
				pz
			],
			grounded,
			groundNormal,
			groundCollider,
			hitWall,
			wallNormal,
			steppedUp
		};
	}
	/** Step dynamic rigid bodies & ball-socket/cone joints by `deltaSec` with substepping, sequential impulse resolution, and impact events. */
	step(deltaSec, preSubstep) {
		if (deltaSec <= 0) return;
		const subDt = Math.min(.05, deltaSec) / this.substeps;
		this._stepContactEvents.clear();
		if (this._joints.length > 0) this._rebuildNonCollidingPairs();
		for (let s = 0; s < this.substeps; s++) {
			if (preSubstep) preSubstep(subDt);
			for (let i = 0; i < this._bodies.length; i++) this._bodies[i]._integrateForces(subDt, this.gravity);
			for (let i = 0; i < this._bodies.length; i++) this._bodies[i]._integrateVelocities(subDt);
			for (let iter = 0; iter < this.solverIterations; iter++) {
				this._solveBodyContacts();
				for (let j = 0; j < this._joints.length; j++) this._joints[j]._solveVelocity(subDt);
			}
			for (let j = 0; j < this._joints.length; j++) this._joints[j]._solvePosition();
		}
		if (this._stepContactEvents.size > 0) {
			for (const ev of this._stepContactEvents.values()) {
				for (const fn of this._collisionListeners) fn(ev);
				for (const fn of ev.bodyA._collisionListeners) fn(ev);
				if (ev.bodyB) for (const fn of ev.bodyB._collisionListeners) fn(ev);
			}
			this._stepContactEvents.clear();
		}
	}
	_recordContactEvent(bodyA, bodyB, colliderA, colliderB, nx, ny, nz, contact, jn, relSpeed) {
		if (relSpeed < this.minCollisionEventSpeed || jn <= 1e-4) return;
		if (!(this._collisionListeners.size > 0 || bodyA._collisionListeners.size > 0 || bodyB !== null && bodyB._collisionListeners.size > 0)) return;
		const key = colliderA.id < colliderB.id ? `${colliderA.id}|${colliderB.id}` : `${colliderB.id}|${colliderA.id}`;
		const prev = this._stepContactEvents.get(key);
		if (!prev || jn > prev.impulse) this._stepContactEvents.set(key, {
			bodyA,
			bodyB,
			colliderA,
			colliderB,
			worldPoint: [
				contact[0],
				contact[1],
				contact[2]
			],
			worldNormal: [
				nx,
				ny,
				nz
			],
			impulse: jn,
			relativeSpeed: relSpeed
		});
	}
	_boundingSphereOfBody(b) {
		const sh = b.collider.shape;
		if (sh.kind === "sphere") return sh.radius;
		if (sh.kind === "capsule") return sh.radius + sh.halfHeight;
		if (sh.kind === "box") return Math.min(sh.halfExtents[0], sh.halfExtents[1], sh.halfExtents[2]);
		return .5;
	}
	_solveBodyContacts() {
		for (let i = 0; i < this._bodies.length; i++) {
			const a = this._bodies[i];
			if (!a.collider.enabled) continue;
			if (a.invMass > 0) {
				const approxR = this._boundingSphereOfBody(a);
				for (let j = 0; j < this._colliders.length; j++) {
					const col = this._colliders[j];
					if (!col.enabled || col.isTrigger || col.body !== null) continue;
					if ((a.collider.mask & col.layer) === 0 && (col.mask & a.collider.layer) === 0) continue;
					const sh = a.collider.shape;
					if (sh.kind === "box") {
						const hx = sh.halfExtents[0], hy = sh.halfExtents[1], hz = sh.halfExtents[2];
						const localPts = [
							[
								0,
								0,
								0
							],
							[
								-hx * .7,
								0,
								-hz * .7
							],
							[
								hx * .7,
								0,
								-hz * .7
							],
							[
								-hx * .7,
								0,
								hz * .7
							],
							[
								hx * .7,
								0,
								hz * .7
							]
						];
						const probeR = hy;
						const wp = [
							0,
							0,
							0
						];
						for (let p = 0; p < localPts.length; p++) {
							rotateVecByQuat(wp, localPts[p], a.rotationQuaternion);
							wp[0] += a.position[0];
							wp[1] += a.position[1];
							wp[2] += a.position[2];
							const pen = spherePenetrationAgainstCollider(wp[0], wp[1], wp[2], probeR, col);
							if (pen && pen.depth > 1e-4) this._resolveSingleBodyContact(a, col, pen.nx, pen.ny, pen.nz, pen.depth * .45, pen.contact);
						}
					} else {
						const pen = spherePenetrationAgainstCollider(a.position[0], a.position[1], a.position[2], approxR, col);
						if (pen && pen.depth > 1e-4) this._resolveSingleBodyContact(a, col, pen.nx, pen.ny, pen.nz, pen.depth, pen.contact);
					}
				}
			}
			for (let j = i + 1; j < this._bodies.length; j++) {
				const b = this._bodies[j];
				if (!b.collider.enabled) continue;
				if (a.invMass <= 0 && b.invMass <= 0) continue;
				if ((a.collider.mask & b.collider.layer) === 0 && (b.collider.mask & a.collider.layer) === 0) continue;
				if (this._nonCollidingPairs.size > 0 && this._nonCollidingPairs.has(this._pairKey(a, b))) continue;
				if (a.collider.shape.kind === "box" && b.collider.shape.kind !== "box") {
					const rB = this._boundingSphereOfBody(b);
					const penB = spherePenetrationAgainstCollider(b.position[0], b.position[1], b.position[2], rB, a.collider);
					if (penB && penB.depth > 1e-4) this._resolvePairContact(a, b, -penB.nx, -penB.ny, -penB.nz, penB.depth, penB.contact);
				} else {
					const rA = a.collider.shape.kind === "box" ? Math.hypot(a.collider.shape.halfExtents[0], a.collider.shape.halfExtents[2]) * .72 : this._boundingSphereOfBody(a);
					const pen = spherePenetrationAgainstCollider(a.position[0], a.position[1], a.position[2], rA, b.collider);
					if (pen && pen.depth > 1e-4) this._resolvePairContact(a, b, pen.nx, pen.ny, pen.nz, pen.depth, pen.contact);
				}
			}
		}
	}
	_resolveSingleBodyContact(body, staticCol, nx, ny, nz, depth, contact) {
		body.setPosition(body.position[0] + nx * depth, body.position[1] + ny * depth, body.position[2] + nz * depth);
		const vPt = body.getVelocityAtWorldPoint(contact);
		const vn = v3Dot(vPt[0], vPt[1], vPt[2], nx, ny, nz);
		if (vn >= 0) return;
		const jn = -(1 + Math.min(body.collider.restitution, staticCol.restitution)) * vn / Math.max(1e-6, body.invMass);
		body.applyImpulseAtPoint([
			nx * jn,
			ny * jn,
			nz * jn
		], contact);
		this._recordContactEvent(body, null, body.collider, staticCol, nx, ny, nz, contact, jn, -vn);
		const vAfter = body.getVelocityAtWorldPoint(contact);
		const vnAfter = v3Dot(vAfter[0], vAfter[1], vAfter[2], nx, ny, nz);
		let tx = vAfter[0] - nx * vnAfter;
		let ty = vAfter[1] - ny * vnAfter;
		let tz = vAfter[2] - nz * vnAfter;
		const tl = Math.hypot(tx, ty, tz);
		if (tl > 1e-5) {
			tx /= tl;
			ty /= tl;
			tz /= tl;
			const jtMax = Math.sqrt(body.collider.friction * staticCol.friction) * jn;
			const jt = clamp(tl / Math.max(1e-6, body.invMass), 0, jtMax);
			body.applyImpulseAtPoint([
				-tx * jt,
				-ty * jt,
				-tz * jt
			], contact);
		}
	}
	_resolvePairContact(a, b, nx, ny, nz, depth, contact) {
		const invSum = a.invMass + b.invMass;
		if (invSum <= 1e-8) return;
		const corrA = depth * (a.invMass / invSum);
		const corrB = depth * (b.invMass / invSum);
		if (a.invMass > 0) a.setPosition(a.position[0] + nx * corrA, a.position[1] + ny * corrA, a.position[2] + nz * corrA);
		if (b.invMass > 0) b.setPosition(b.position[0] - nx * corrB, b.position[1] - ny * corrB, b.position[2] - nz * corrB);
		const va = a.getVelocityAtWorldPoint(contact);
		const vb = b.getVelocityAtWorldPoint(contact);
		const vn = v3Dot(va[0] - vb[0], va[1] - vb[1], va[2] - vb[2], nx, ny, nz);
		if (vn >= 0) return;
		const jn = -(1 + Math.min(a.collider.restitution, b.collider.restitution)) * vn / invSum;
		const imp = [
			nx * jn,
			ny * jn,
			nz * jn
		];
		a.applyImpulseAtPoint(imp, contact);
		b.applyImpulseAtPoint([
			-imp[0],
			-imp[1],
			-imp[2]
		], contact);
		this._recordContactEvent(a, b, a.collider, b.collider, nx, ny, nz, contact, jn, -vn);
	}
};
/**
* Optional pluggable 3D Capsule Character Motor built atop `PhysicsWorld3D.moveAndSlideCapsule`.
* Handles ground locomotion, slope climbing, stair stepping, coyote-time jumping, and smooth heading alignment.
*/
var CharacterMotor3D = class {
	world;
	entity;
	position;
	velocity = [
		0,
		0,
		0
	];
	yawRad = 0;
	radius;
	height;
	moveSpeed;
	sprintMultiplier;
	jumpSpeed;
	gravity;
	maxSlopeDeg;
	stepOffset;
	coyoteTimeSec;
	turnSpeedRad;
	mask;
	grounded = false;
	groundNormal = [
		0,
		1,
		0
	];
	hitWall = false;
	enabled = true;
	_coyoteTimer = 0;
	_jumpQueued = false;
	constructor(opts) {
		this.world = opts.world;
		this.entity = opts.entity ?? null;
		const initPos = opts.position ?? (this.entity ? this.entity.transform.getWorldPosition() : [
			0,
			0,
			0
		]);
		this.position = [
			initPos[0],
			initPos[1],
			initPos[2]
		];
		this.radius = opts.radius ?? .35;
		this.height = opts.height ?? 1.75;
		this.moveSpeed = opts.moveSpeed ?? 5.4;
		this.sprintMultiplier = opts.sprintMultiplier ?? 1.55;
		this.jumpSpeed = opts.jumpSpeed ?? 6.2;
		this.gravity = opts.gravity ?? -18;
		this.maxSlopeDeg = opts.maxSlopeDeg ?? 46;
		this.stepOffset = opts.stepOffset ?? .38;
		this.coyoteTimeSec = opts.coyoteTimeSec ?? .12;
		this.turnSpeedRad = opts.turnSpeedRad ?? 12;
		this.mask = opts.mask ?? 0xffffffff;
	}
	queueJump() {
		this._jumpQueued = true;
		return this;
	}
	teleport(x, y, z) {
		this.position[0] = x;
		this.position[1] = y;
		this.position[2] = z;
		this.velocity[0] = 0;
		this.velocity[1] = 0;
		this.velocity[2] = 0;
		this._syncEntity();
		return this;
	}
	/** Advance character motor by `dt` given world-XZ wish direction `[wishX, wishZ]` (`-1..1`). */
	step(dt, wishXZ = [0, 0], sprinting = false) {
		if (!this.enabled || dt <= 0) return {
			position: [
				this.position[0],
				this.position[1],
				this.position[2]
			],
			grounded: this.grounded,
			groundNormal: this.groundNormal,
			groundCollider: null,
			hitWall: false,
			wallNormal: [
				0,
				0,
				0
			],
			steppedUp: false
		};
		let wx = wishXZ[0];
		let wz = wishXZ[1];
		const wl = Math.hypot(wx, wz);
		if (wl > 1) {
			wx /= wl;
			wz /= wl;
		}
		const speed = this.moveSpeed * (sprinting ? this.sprintMultiplier : 1);
		this.velocity[0] = wx * speed;
		this.velocity[2] = wz * speed;
		if (this.grounded) this._coyoteTimer = this.coyoteTimeSec;
		else this._coyoteTimer = Math.max(0, this._coyoteTimer - dt);
		let jumpedThisFrame = false;
		if (this._jumpQueued) {
			this._jumpQueued = false;
			if (this._coyoteTimer > 0) {
				this.velocity[1] = this.jumpSpeed;
				this._coyoteTimer = 0;
				this.grounded = false;
				jumpedThisFrame = true;
			}
		}
		if (!jumpedThisFrame) this.velocity[1] += this.gravity * dt;
		const slide = this.world.moveAndSlideCapsule(this.position, this.radius, this.height, [
			this.velocity[0] * dt,
			this.velocity[1] * dt,
			this.velocity[2] * dt
		], {
			maxSlopeDeg: this.maxSlopeDeg,
			stepOffset: this.stepOffset,
			groundSnap: jumpedThisFrame || this.velocity[1] > .05 ? 0 : .14,
			mask: this.mask
		});
		this.position[0] = slide.position[0];
		this.position[1] = slide.position[1];
		this.position[2] = slide.position[2];
		this.grounded = slide.grounded;
		this.groundNormal = slide.groundNormal;
		this.hitWall = slide.hitWall;
		if (this.grounded && this.velocity[1] < 0) this.velocity[1] = -.25;
		if (wl > .05) {
			let diff = Math.atan2(-wx, -wz) - this.yawRad;
			while (diff > Math.PI) diff -= Math.PI * 2;
			while (diff < -Math.PI) diff += Math.PI * 2;
			const maxTurn = this.turnSpeedRad * dt;
			this.yawRad += clamp(diff, -maxTurn, maxTurn);
		}
		this._syncEntity();
		return slide;
	}
	_syncEntity() {
		if (!this.entity) return;
		this.entity.transform.setPosition(this.position[0], this.position[1], this.position[2]);
		const q = [
			0,
			0,
			0,
			1
		];
		quatFromEulerXYZ(q, 0, this.yawRad, 0);
		this.entity.transform.setRotationQuaternion(q[0], q[1], q[2], q[3]);
	}
};
/**
* Optional pluggable 4-Wheel (or N-Wheel) Raycast Suspension Vehicle Chassis (`@holtjs/stage/physics3d`).
* Incorporates proven open-world web vehicle physics safeguards:
*   - Unilateral Hooke spring + asymmetric compression/rebound damper (never pulls vehicle downward into road)
*   - `rollInfluence` anti-roll lateral force application height (prevents arcade rollover on sharp turns)
*   - Speed-sensitive steering envelope + `handbrakeSlipMultiplier` rear drift control
*/
var RaycastVehicle3D = class {
	world;
	body;
	chassisEntity;
	wheels;
	suspensionStiffness;
	suspensionDampingCompression;
	suspensionDampingRelaxation;
	maxSuspensionForce;
	engineForce;
	reverseForce;
	brakeForce;
	handbrakeForce;
	maxSpeed;
	maxSteerRad;
	sideFrictionStiffness;
	handbrakeSlipMultiplier;
	rollInfluence;
	/** Controls updated per frame (`throttle` in `-1..1`, `steer` in `-1..1` where `+1` = steer right, `brake` `0..1`, `handbrake` boolean). */
	throttleInput = 0;
	steerInput = 0;
	brakeInput = 0;
	handbrakeInput = false;
	_currentSteerRad = 0;
	constructor(opts) {
		this.world = opts.world;
		this.chassisEntity = opts.chassisEntity ?? null;
		const halfExt = opts.chassisHalfExtents ?? [
			.92,
			.32,
			2.05
		];
		this.body = opts.chassisBody ?? this.world.addRigidBody({
			shape: {
				kind: "box",
				halfExtents: halfExt
			},
			mass: opts.mass ?? 1200,
			position: opts.position ?? [
				0,
				.9,
				0
			],
			linearDamping: .14,
			angularDamping: 2.8,
			friction: .25,
			restitution: .08,
			entity: this.chassisEntity
		});
		this.suspensionStiffness = opts.suspensionStiffness ?? 58;
		this.suspensionDampingCompression = opts.suspensionDampingCompression ?? 8.4;
		this.suspensionDampingRelaxation = opts.suspensionDampingRelaxation ?? 9.2;
		this.maxSuspensionForce = opts.maxSuspensionForce ?? 65e3;
		this.engineForce = opts.engineForce ?? 11500;
		this.reverseForce = opts.reverseForce ?? 7200;
		this.brakeForce = opts.brakeForce ?? 14e3;
		this.handbrakeForce = opts.handbrakeForce ?? 9e3;
		this.maxSpeed = opts.maxSpeed ?? 34;
		this.maxSteerRad = opts.maxSteerRad ?? .54;
		this.sideFrictionStiffness = opts.sideFrictionStiffness ?? 3.6;
		this.handbrakeSlipMultiplier = opts.handbrakeSlipMultiplier ?? .28;
		this.rollInfluence = clamp(opts.rollInfluence ?? .18, 0, 1);
		const wheelSpecs = opts.wheels && opts.wheels.length > 0 ? opts.wheels : [
			{
				connectionPointLocal: [
					-.84,
					-.12,
					-1.32
				],
				isFrontSteer: true,
				isDriven: true,
				hasHandbrake: false
			},
			{
				connectionPointLocal: [
					.84,
					-.12,
					-1.32
				],
				isFrontSteer: true,
				isDriven: true,
				hasHandbrake: false
			},
			{
				connectionPointLocal: [
					-.84,
					-.12,
					1.32
				],
				isFrontSteer: false,
				isDriven: true,
				hasHandbrake: true
			},
			{
				connectionPointLocal: [
					.84,
					-.12,
					1.32
				],
				isFrontSteer: false,
				isDriven: true,
				hasHandbrake: true
			}
		];
		this.wheels = wheelSpecs.map((w) => {
			const rest = w.restLength ?? .42;
			return {
				spec: {
					connectionPointLocal: [
						w.connectionPointLocal[0],
						w.connectionPointLocal[1],
						w.connectionPointLocal[2]
					],
					radius: w.radius ?? .36,
					restLength: rest,
					isFrontSteer: w.isFrontSteer ?? false,
					isDriven: w.isDriven ?? true,
					hasHandbrake: w.hasHandbrake ?? false,
					visualEntity: w.visualEntity ?? null
				},
				inContact: false,
				suspensionLength: rest,
				compression: 0,
				suspensionForce: 0,
				steerAngleRad: 0,
				spinAngleRad: 0,
				skidIntensity: 0,
				contactPoint: [
					0,
					0,
					0
				],
				contactNormal: [
					0,
					1,
					0
				]
			};
		});
	}
	/** Signed forward speed in m/s along the chassis `-Z` forward axis. */
	get forwardSpeed() {
		const fwd = [
			0,
			0,
			0
		];
		rotateVecByQuat(fwd, [
			0,
			0,
			-1
		], this.body.rotationQuaternion);
		return v3Dot(this.body.velocity[0], this.body.velocity[1], this.body.velocity[2], fwd[0], fwd[1], fwd[2]);
	}
	get groundedWheelCount() {
		let n = 0;
		for (let i = 0; i < this.wheels.length; i++) if (this.wheels[i].inContact) n++;
		return n;
	}
	setControls(controls) {
		if (controls.throttle !== void 0) this.throttleInput = clamp(controls.throttle, -1, 1);
		if (controls.steer !== void 0) this.steerInput = clamp(controls.steer, -1, 1);
		if (controls.brake !== void 0) this.brakeInput = clamp(controls.brake, 0, 1);
		if (controls.handbrake !== void 0) this.handbrakeInput = Boolean(controls.handbrake);
		return this;
	}
	/** Evaluate suspension rays, spring-damper forces, drive/brake impulses, and anti-roll tire grip for `dt` seconds. */
	updateSuspensionAndTires(dt) {
		if (dt <= 0 || this.body.invMass <= 0) return;
		const q = this.body.rotationQuaternion;
		const chassisUp = [
			0,
			0,
			0
		];
		const chassisDown = [
			0,
			0,
			0
		];
		const chassisRight = [
			0,
			0,
			0
		];
		const chassisFwd = [
			0,
			0,
			0
		];
		rotateVecByQuat(chassisUp, [
			0,
			1,
			0
		], q);
		chassisDown[0] = -chassisUp[0];
		chassisDown[1] = -chassisUp[1];
		chassisDown[2] = -chassisUp[2];
		rotateVecByQuat(chassisRight, [
			1,
			0,
			0
		], q);
		rotateVecByQuat(chassisFwd, [
			0,
			0,
			-1
		], q);
		const spdAbs = Math.abs(this.forwardSpeed);
		const speedAtten = 1 / (1 + spdAbs / Math.max(8, this.maxSpeed) * 1.15);
		const targetSteer = -this.steerInput * this.maxSteerRad * speedAtten;
		const steerRate = 6.5 * dt;
		this._currentSteerRad += clamp(targetSteer - this._currentSteerRad, -steerRate, steerRate);
		let groundedCount = 0;
		for (let i = 0; i < this.wheels.length; i++) {
			const w = this.wheels[i];
			const sp = w.spec;
			w.steerAngleRad = sp.isFrontSteer ? this._currentSteerRad : 0;
			const connOffset = [
				0,
				0,
				0
			];
			rotateVecByQuat(connOffset, sp.connectionPointLocal, q);
			const rayOrig = [
				this.body.position[0] + connOffset[0],
				this.body.position[1] + connOffset[1],
				this.body.position[2] + connOffset[2]
			];
			const maxRay = sp.restLength + sp.radius;
			const hit = this.world.raycast(rayOrig, chassisDown, maxRay, { ignoreBody: this.body });
			if (!hit || v3Dot(hit.normal[0], hit.normal[1], hit.normal[2], chassisUp[0], chassisUp[1], chassisUp[2]) < .45) {
				w.inContact = false;
				w.suspensionLength = sp.restLength;
				w.compression = 0;
				w.suspensionForce = 0;
				w.skidIntensity = 0;
				w.spinAngleRad += this.forwardSpeed / Math.max(.1, sp.radius) * dt;
				this._syncWheelVisual(w);
				continue;
			}
			groundedCount++;
			w.inContact = true;
			w.contactPoint[0] = hit.point[0];
			w.contactPoint[1] = hit.point[1];
			w.contactPoint[2] = hit.point[2];
			w.contactNormal[0] = hit.normal[0];
			w.contactNormal[1] = hit.normal[1];
			w.contactNormal[2] = hit.normal[2];
			const suspLen = clamp(hit.distance - sp.radius, 0, sp.restLength);
			w.suspensionLength = suspLen;
			const compression = sp.restLength - suspLen;
			w.compression = compression;
			const vConn = this.body.getVelocityAtWorldPoint(rayOrig);
			const vSupport = hit.collider.body ? hit.collider.body.getVelocityAtWorldPoint(hit.point) : [
				0,
				0,
				0
			];
			const compVel = -v3Dot(vConn[0] - vSupport[0], vConn[1] - vSupport[1], vConn[2] - vSupport[2], hit.normal[0], hit.normal[1], hit.normal[2]);
			const damp = compVel >= 0 ? this.suspensionDampingCompression : this.suspensionDampingRelaxation;
			const perWheelMass = this.body.mass / Math.max(1, this.wheels.length);
			let normalForce = perWheelMass * (this.suspensionStiffness * compression + damp * compVel);
			normalForce = clamp(normalForce, 0, this.maxSuspensionForce);
			w.suspensionForce = normalForce;
			this.body.applyForceAtPoint([
				hit.normal[0] * normalForce,
				hit.normal[1] * normalForce,
				hit.normal[2] * normalForce
			], rayOrig);
			const cs = Math.cos(w.steerAngleRad);
			const sn = Math.sin(w.steerAngleRad);
			let wFwdX = chassisFwd[0] * cs - chassisRight[0] * sn;
			let wFwdY = chassisFwd[1] * cs - chassisRight[1] * sn;
			let wFwdZ = chassisFwd[2] * cs - chassisRight[2] * sn;
			const fnDot = v3Dot(wFwdX, wFwdY, wFwdZ, hit.normal[0], hit.normal[1], hit.normal[2]);
			wFwdX -= hit.normal[0] * fnDot;
			wFwdY -= hit.normal[1] * fnDot;
			wFwdZ -= hit.normal[2] * fnDot;
			const fl = Math.hypot(wFwdX, wFwdY, wFwdZ) || 1;
			wFwdX /= fl;
			wFwdY /= fl;
			wFwdZ /= fl;
			let wRightX = wFwdY * hit.normal[2] - wFwdZ * hit.normal[1];
			let wRightY = wFwdZ * hit.normal[0] - wFwdX * hit.normal[2];
			let wRightZ = wFwdX * hit.normal[1] - wFwdY * hit.normal[0];
			const rl = Math.hypot(wRightX, wRightY, wRightZ) || 1;
			wRightX /= rl;
			wRightY /= rl;
			wRightZ /= rl;
			const vContact = this.body.getVelocityAtWorldPoint(hit.point);
			const vLong = v3Dot(vContact[0], vContact[1], vContact[2], wFwdX, wFwdY, wFwdZ);
			const vLat = v3Dot(vContact[0], vContact[1], vContact[2], wRightX, wRightY, wRightZ);
			const upShift = v3Dot(hit.point[0] - this.body.position[0], hit.point[1] - this.body.position[1], hit.point[2] - this.body.position[2], chassisUp[0], chassisUp[1], chassisUp[2]) * (1 - this.rollInfluence);
			const tireAppPt = [
				hit.point[0] - chassisUp[0] * upShift,
				hit.point[1] - chassisUp[1] * upShift,
				hit.point[2] - chassisUp[2] * upShift
			];
			let longForce = 0;
			if (sp.isDriven && Math.abs(this.throttleInput) > .001) {
				if (this.throttleInput > 0 && vLong < this.maxSpeed) {
					const topFade = Math.max(0, 1 - Math.max(0, vLong) / this.maxSpeed);
					longForce += this.throttleInput * this.engineForce * (.35 + .65 * topFade) / Math.max(1, this.wheels.length * .5);
				} else if (this.throttleInput < 0 && vLong > -this.maxSpeed * .45) longForce += this.throttleInput * this.reverseForce / Math.max(1, this.wheels.length * .5);
			}
			const hbActive = this.handbrakeInput && sp.hasHandbrake;
			const totalBrake = this.brakeInput * this.brakeForce + (hbActive ? this.handbrakeForce : 0);
			if (totalBrake > 0 && Math.abs(vLong) > .02) {
				const maxStopForce = perWheelMass * Math.abs(vLong) / dt;
				longForce -= Math.sign(vLong) * Math.min(maxStopForce, totalBrake / this.wheels.length);
			} else if (Math.abs(this.throttleInput) < .02 && Math.abs(vLong) > .01) longForce -= vLong * perWheelMass * .45;
			const slipMul = hbActive ? this.handbrakeSlipMultiplier : 1;
			const desiredLatForce = -vLat * perWheelMass * this.sideFrictionStiffness * 4 * slipMul;
			const maxFriction = Math.max(400, normalForce * 1.45) * slipMul;
			const latForce = clamp(desiredLatForce, -maxFriction, maxFriction);
			w.skidIntensity = clamp((Math.abs(vLat) - 1.5) / 6 + (hbActive && spdAbs > 2 ? .6 : 0), 0, 1);
			this.body.applyForceAtPoint([
				wFwdX * longForce + wRightX * latForce,
				wFwdY * longForce + wRightY * latForce,
				wFwdZ * longForce + wRightZ * latForce
			], tireAppPt);
			w.spinAngleRad += vLong / Math.max(.1, sp.radius) * dt;
			this._syncWheelVisual(w);
		}
		const swayK = this.body.mass / Math.max(1, this.wheels.length) * this.suspensionStiffness * (1 - this.rollInfluence) * 1.35;
		for (let pair = 0; pair + 1 < this.wheels.length; pair += 2) {
			const wL = this.wheels[pair];
			const wR = this.wheels[pair + 1];
			if (!wL.inContact && !wR.inContact) continue;
			const antiRollF = clamp((wL.compression - wR.compression) * swayK, -this.maxSuspensionForce * .5, this.maxSuspensionForce * .5);
			if (Math.abs(antiRollF) > .001) {
				const offL = [
					0,
					0,
					0
				];
				const offR = [
					0,
					0,
					0
				];
				rotateVecByQuat(offL, wL.spec.connectionPointLocal, q);
				rotateVecByQuat(offR, wR.spec.connectionPointLocal, q);
				const ptL = [
					this.body.position[0] + offL[0],
					this.body.position[1] + offL[1],
					this.body.position[2] + offL[2]
				];
				const ptR = [
					this.body.position[0] + offR[0],
					this.body.position[1] + offR[1],
					this.body.position[2] + offR[2]
				];
				this.body.applyForceAtPoint([
					chassisUp[0] * antiRollF,
					chassisUp[1] * antiRollF,
					chassisUp[2] * antiRollF
				], ptL);
				this.body.applyForceAtPoint([
					-chassisUp[0] * antiRollF,
					-chassisUp[1] * antiRollF,
					-chassisUp[2] * antiRollF
				], ptR);
			}
		}
		if (this.chassisEntity) {
			this.chassisEntity.transform.setPosition(this.body.position[0], this.body.position[1], this.body.position[2]);
			this.chassisEntity.transform.setRotationQuaternion(q[0], q[1], q[2], q[3]);
		}
	}
	_syncWheelVisual(w) {
		const vis = w.spec.visualEntity;
		if (!vis) return;
		vis.transform.setPosition(w.spec.connectionPointLocal[0], w.spec.connectionPointLocal[1] - w.suspensionLength, w.spec.connectionPointLocal[2]);
		const qSteer = [
			0,
			0,
			0,
			1
		];
		const qSpin = [
			0,
			0,
			0,
			1
		];
		const qComb = [
			0,
			0,
			0,
			1
		];
		quatFromEulerXYZ(qSteer, 0, w.steerAngleRad, 0);
		quatFromEulerXYZ(qSpin, -w.spinAngleRad, 0, 0);
		quatMultiply(qComb, qSteer, qSpin);
		vis.transform.setRotationQuaternion(qComb[0], qComb[1], qComb[2], qComb[3]);
	}
	/**
	* Automatically deform chassis visual `Geometry3D` / `MeshRenderer` / `Entity` hierarchy vertices inward
	* on high-speed collisions (`relativeSpeed >= minImpactSpeed`) without mutating the vehicle's physics OBB!
	* Returns an unsubscribe cleanup callback.
	*/
	bindImpactDeformation(target, options = {}) {
		const minSpeed = Math.max(.5, options.minImpactSpeed ?? 3);
		const radius = Math.max(.08, options.radius ?? .75);
		const depthPerSpeed = Math.max(1e-4, options.depthPerSpeed ?? .028);
		const maxSingleDepth = Math.max(.02, options.maxSingleDepth ?? .32);
		const maxCumulativeDisp = Math.max(.04, options.maxDisplacement ?? .42);
		const invWm = mat4Identity();
		return this.body.onCollision((ev) => {
			if (ev.relativeSpeed < minSpeed) return;
			const chassisUp = [
				0,
				0,
				0
			];
			rotateVecByQuat(chassisUp, [
				0,
				1,
				0
			], this.body.rotationQuaternion);
			const inwardSign = ev.bodyA === this.body ? 1 : -1;
			const pushWorld = [
				ev.worldNormal[0] * inwardSign,
				ev.worldNormal[1] * inwardSign,
				ev.worldNormal[2] * inwardSign
			];
			if (v3Dot(pushWorld[0], pushWorld[1], pushWorld[2], chassisUp[0], chassisUp[1], chassisUp[2]) > .78) return;
			const depth = clamp((ev.relativeSpeed - minSpeed) * depthPerSpeed, .01, maxSingleDepth);
			const deformWithMeshWorld = (geom, meshWorldMat) => {
				let localPt;
				let localDir;
				if (meshWorldMat && invertMat4Full(invWm, meshWorldMat)) {
					const wx = ev.worldPoint[0], wy = ev.worldPoint[1], wz = ev.worldPoint[2];
					localPt = [
						invWm[0] * wx + invWm[4] * wy + invWm[8] * wz + invWm[12],
						invWm[1] * wx + invWm[5] * wy + invWm[9] * wz + invWm[13],
						invWm[2] * wx + invWm[6] * wy + invWm[10] * wz + invWm[14]
					];
					localDir = [
						invWm[0] * pushWorld[0] + invWm[4] * pushWorld[1] + invWm[8] * pushWorld[2],
						invWm[1] * pushWorld[0] + invWm[5] * pushWorld[1] + invWm[9] * pushWorld[2],
						invWm[2] * pushWorld[0] + invWm[6] * pushWorld[1] + invWm[10] * pushWorld[2]
					];
				} else {
					localPt = [
						0,
						0,
						0
					];
					localDir = [
						0,
						0,
						0
					];
					invRotateVecByQuat(localPt, [
						ev.worldPoint[0] - this.body.position[0],
						ev.worldPoint[1] - this.body.position[1],
						ev.worldPoint[2] - this.body.position[2]
					], this.body.rotationQuaternion);
					invRotateVecByQuat(localDir, pushWorld, this.body.rotationQuaternion);
				}
				const affected = deformGeometryByImpact3D(geom, {
					localPoint: localPt,
					localDirection: localDir,
					radius,
					depth,
					maxDisplacement: maxCumulativeDisp
				});
				if (affected > 0 && options.onDeform) options.onDeform({
					event: ev,
					affectedVertices: affected,
					depth
				});
			};
			if (this.chassisEntity) {
				this.chassisEntity.transform.setPosition(this.body.position[0], this.body.position[1], this.body.position[2]);
				this.chassisEntity.transform.setRotationQuaternion(this.body.rotationQuaternion[0], this.body.rotationQuaternion[1], this.body.rotationQuaternion[2], this.body.rotationQuaternion[3]);
			}
			if ("vertices" in target && "indices" in target) deformWithMeshWorld(target, this.chassisEntity ? this.chassisEntity.transform.worldMatrix : null);
			else if (target instanceof MeshRenderer) {
				if (target.geometry) deformWithMeshWorld(target.geometry, target.transform.worldMatrix);
			} else {
				const mrs = target.getComponentsInChildren(MeshRenderer);
				for (let i = 0; i < mrs.length; i++) {
					const mr = mrs[i];
					if (mr.geometry) deformWithMeshWorld(mr.geometry, mr.transform.worldMatrix);
				}
			}
		});
	}
};
function invertMat4Full(out, a) {
	const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
	const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
	const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
	const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
	const b00 = a00 * a11 - a01 * a10;
	const b01 = a00 * a12 - a02 * a10;
	const b02 = a00 * a13 - a03 * a10;
	const b03 = a01 * a12 - a02 * a11;
	const b04 = a01 * a13 - a03 * a11;
	const b05 = a02 * a13 - a03 * a12;
	const b06 = a20 * a31 - a21 * a30;
	const b07 = a20 * a32 - a22 * a30;
	const b08 = a20 * a33 - a23 * a30;
	const b09 = a21 * a32 - a22 * a31;
	const b10 = a21 * a33 - a23 * a31;
	const b11 = a22 * a33 - a23 * a32;
	let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
	if (Math.abs(det) < 1e-12) return false;
	det = 1 / det;
	out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
	out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
	out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
	out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
	out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
	out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
	out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
	out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
	out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
	out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
	out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
	out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
	out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
	out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
	out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
	out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
	return true;
}
/**
* Optional pluggable Collision-Aware 3rd-Person Orbit / Chase Camera Arm (`@holtjs/stage/physics3d`).
* Casts a `PhysicsWorld3D.raycast` probe from pivot to desired camera eye:
*   - Pulls in immediately on wall/building occlusion (zero wall clipping!)
*   - Smoothly eases back to `targetDistance` once clear
*/
var SpringArmCamera3D = class {
	world;
	cameraEntity;
	cameraComponent;
	target;
	yawRad;
	pitchRad;
	targetDistance;
	minDistance;
	maxDistance;
	targetOffset;
	wallMargin;
	relaxSpeed;
	pivotFollowSpeed;
	collisionMask;
	ignoreBody;
	currentDistance;
	eyePosition = [
		0,
		2,
		6
	];
	lookAtPosition = [
		0,
		1.35,
		0
	];
	isOccluded = false;
	_initializedPivot = false;
	constructor(opts = {}) {
		this.world = opts.world ?? null;
		this.cameraEntity = opts.cameraEntity ?? null;
		this.cameraComponent = opts.cameraComponent ?? null;
		this.target = opts.target ?? null;
		this.yawRad = opts.yawRad ?? 0;
		this.pitchRad = clamp(opts.pitchRad ?? .32, -1.35, 1.42);
		this.minDistance = Math.max(.2, opts.minDistance ?? .65);
		this.maxDistance = Math.max(this.minDistance + .5, opts.maxDistance ?? 24);
		this.targetDistance = clamp(opts.targetDistance ?? 5.8, this.minDistance, this.maxDistance);
		this.currentDistance = this.targetDistance;
		this.targetOffset = opts.targetOffset ? [
			opts.targetOffset[0],
			opts.targetOffset[1],
			opts.targetOffset[2]
		] : [
			0,
			1.35,
			0
		];
		this.wallMargin = Math.max(.05, opts.wallMargin ?? .28);
		this.relaxSpeed = Math.max(.5, opts.relaxSpeed ?? 8);
		this.pivotFollowSpeed = Math.max(0, opts.pivotFollowSpeed ?? 16);
		this.collisionMask = opts.collisionMask ?? 0xffffffff;
		this.ignoreBody = opts.ignoreBody ?? null;
	}
	rotateOrbit(deltaYawRad, deltaPitchRad) {
		this.yawRad += deltaYawRad;
		this.pitchRad = clamp(this.pitchRad + deltaPitchRad, -1.35, 1.42);
		return this;
	}
	zoom(deltaDistance) {
		this.targetDistance = clamp(this.targetDistance + deltaDistance, this.minDistance, this.maxDistance);
		return this;
	}
	step(dt) {
		let rawTx = 0, rawTy = 0, rawTz = 0;
		if (this.target) {
			if (Array.isArray(this.target)) {
				rawTx = this.target[0];
				rawTy = this.target[1];
				rawTz = this.target[2];
			} else {
				const wp = this.target.transform.getWorldPosition();
				rawTx = wp[0];
				rawTy = wp[1];
				rawTz = wp[2];
			}
		}
		const goalX = rawTx + this.targetOffset[0];
		const goalY = rawTy + this.targetOffset[1];
		const goalZ = rawTz + this.targetOffset[2];
		if (!this._initializedPivot || this.pivotFollowSpeed <= 0 || dt <= 0) {
			this.lookAtPosition[0] = goalX;
			this.lookAtPosition[1] = goalY;
			this.lookAtPosition[2] = goalZ;
			this._initializedPivot = true;
		} else {
			const alpha = 1 - Math.exp(-this.pivotFollowSpeed * dt);
			this.lookAtPosition[0] += (goalX - this.lookAtPosition[0]) * alpha;
			this.lookAtPosition[1] += (goalY - this.lookAtPosition[1]) * alpha;
			this.lookAtPosition[2] += (goalZ - this.lookAtPosition[2]) * alpha;
		}
		const cp = Math.cos(this.pitchRad);
		const sp = Math.sin(this.pitchRad);
		const armDirX = Math.sin(this.yawRad) * cp;
		const armDirY = sp;
		const armDirZ = Math.cos(this.yawRad) * cp;
		let allowedDist = this.targetDistance;
		this.isOccluded = false;
		if (this.world) {
			const hit = this.world.raycast(this.lookAtPosition, [
				armDirX,
				armDirY,
				armDirZ
			], this.targetDistance + this.wallMargin, {
				mask: this.collisionMask,
				ignoreBody: this.ignoreBody
			});
			if (hit) {
				allowedDist = clamp(hit.distance - this.wallMargin, this.minDistance, this.targetDistance);
				this.isOccluded = true;
			}
		}
		if (allowedDist <= this.currentDistance || dt <= 0) this.currentDistance = allowedDist;
		else {
			const alpha = 1 - Math.exp(-this.relaxSpeed * dt);
			this.currentDistance += (allowedDist - this.currentDistance) * alpha;
		}
		this.eyePosition[0] = this.lookAtPosition[0] + armDirX * this.currentDistance;
		this.eyePosition[1] = this.lookAtPosition[1] + armDirY * this.currentDistance;
		this.eyePosition[2] = this.lookAtPosition[2] + armDirZ * this.currentDistance;
		if (this.cameraEntity) this.cameraEntity.transform.setPosition(this.eyePosition[0], this.eyePosition[1], this.eyePosition[2]);
		if (this.cameraComponent) this.cameraComponent.lookAtTarget = [
			this.lookAtPosition[0],
			this.lookAtPosition[1],
			this.lookAtPosition[2]
		];
		return {
			eye: [
				this.eyePosition[0],
				this.eyePosition[1],
				this.eyePosition[2]
			],
			lookAt: [
				this.lookAtPosition[0],
				this.lookAtPosition[1],
				this.lookAtPosition[2]
			],
			distance: this.currentDistance,
			occluded: this.isOccluded
		};
	}
};
function quatConj(q) {
	return [
		-q[0],
		-q[1],
		-q[2],
		q[3]
	];
}
function quatFromYAxisToDir(dir) {
	const l = Math.hypot(dir[0], dir[1], dir[2]);
	if (l < 1e-6) return [
		0,
		0,
		0,
		1
	];
	const dx = dir[0] / l, dy = dir[1] / l, dz = dir[2] / l;
	if (dy > .99999) return [
		0,
		0,
		0,
		1
	];
	if (dy < -.99999) return [
		1,
		0,
		0,
		0
	];
	return quatNormalize([
		0,
		0,
		0,
		1
	], [
		dz,
		0,
		-dx,
		1 + dy
	]);
}
/**
* Articulated multi-body humanoid `Ragdoll3D` coupled to a 3D `Entity` skeleton via `BallSocketJoint3D`s.
* Supports zero-pop mid-animation `activate()` on vehicle/explosion impact, per-frame `syncToSkeleton()`
* driving `SkinnedMeshRenderer` or hierarchical bone meshes, and clean `deactivate()` recovery back to `Animator`.
*/
var Ragdoll3D = class {
	world;
	rootEntity;
	boneMap;
	parts;
	partsById;
	joints;
	_active = false;
	_pausedAnimators = [];
	_invParentMat = mat4Identity();
	constructor(world, rootEntity, boneMap, parts, joints) {
		this.world = world;
		this.rootEntity = rootEntity;
		this.boneMap = boneMap;
		this.parts = parts;
		this.joints = joints;
		const byId = /* @__PURE__ */ new Map();
		for (const p of parts) byId.set(p.id, p);
		this.partsById = byId;
	}
	get isActive() {
		return this._active;
	}
	get pelvisBody() {
		return (this.partsById.get("pelvis") ?? this.parts[0]).body;
	}
	/**
	* Snap every articulated limb rigid body to the skeleton's current live world pose, pause `Animator`s,
	* enable physics bodies & joints in `world`, and optionally apply an impact impulse at `hitWorldPoint`.
	*/
	activate(options = {}) {
		if (!this._active) {
			this._pausedAnimators = [];
			const anims = this.rootEntity.getComponentsInChildren(Animator);
			for (const a of anims) if (a.enabled) {
				a.enabled = false;
				this._pausedAnimators.push(a);
			}
		}
		const v0 = options.initialVelocity ?? [
			0,
			0,
			0
		];
		const w0 = options.angularVelocity ?? [
			0,
			0,
			0
		];
		for (let i = 0; i < this.parts.length; i++) {
			const p = this.parts[i];
			const pJoint = p.bone.transform.getWorldPosition();
			const qBone = p.bone.transform.getWorldRotationQuaternion();
			const qOffsetInv = quatConj(p.bodyToBoneRotOffset);
			const qBody = [
				0,
				0,
				0,
				1
			];
			quatMultiply(qBody, qBone, qOffsetInv);
			quatNormalize(qBody, qBody);
			const pivWorld = [
				0,
				0,
				0
			];
			rotateVecByQuat(pivWorld, p.localPivotInBody, qBody);
			p.body.setRotationQuaternion(qBody[0], qBody[1], qBody[2], qBody[3]);
			p.body.setPosition(pJoint[0] - pivWorld[0], pJoint[1] - pivWorld[1], pJoint[2] - pivWorld[2]);
			p.body.velocity[0] = v0[0];
			p.body.velocity[1] = v0[1];
			p.body.velocity[2] = v0[2];
			p.body.angularVelocity[0] = w0[0];
			p.body.angularVelocity[1] = w0[1];
			p.body.angularVelocity[2] = w0[2];
			p.body.collider.enabled = true;
			this.world.addRigidBody(p.body);
		}
		for (let j = 0; j < this.joints.length; j++) {
			this.joints[j].enabled = true;
			this.world.addJoint(this.joints[j]);
		}
		if (options.hitImpulse) {
			let targetBody = this.pelvisBody;
			const hitPt = options.hitWorldPoint ?? targetBody.position;
			if (options.hitWorldPoint) {
				let bestD2 = 1e400;
				for (let i = 0; i < this.parts.length; i++) {
					const bp = this.parts[i].body.position;
					const dx = bp[0] - hitPt[0], dy = bp[1] - hitPt[1], dz = bp[2] - hitPt[2];
					const d2 = dx * dx + dy * dy + dz * dz;
					if (d2 < bestD2) {
						bestD2 = d2;
						targetBody = this.parts[i].body;
					}
				}
			}
			targetBody.applyImpulseAtPoint(options.hitImpulse, hitPt);
		}
		this._active = true;
		return this;
	}
	/** Write simulated ragdoll rigid-body poses back into the humanoid `Entity` bone hierarchy in parent-to-child order. */
	syncToSkeleton() {
		if (!this._active || this.parts.length === 0) return this;
		const pelvis = this.parts[0];
		const pivW = [
			0,
			0,
			0
		];
		rotateVecByQuat(pivW, pelvis.localPivotInBody, pelvis.body.rotationQuaternion);
		const wx = pelvis.body.position[0] + pivW[0];
		const wy = pelvis.body.position[1] + pivW[1];
		const wz = pelvis.body.position[2] + pivW[2];
		const pParent = pelvis.bone.parent;
		if (pParent && invertMat4Full(this._invParentMat, pParent.transform.worldMatrix)) {
			const m = this._invParentMat;
			pelvis.bone.transform.setPosition(m[0] * wx + m[4] * wy + m[8] * wz + m[12], m[1] * wx + m[5] * wy + m[9] * wz + m[13], m[2] * wx + m[6] * wy + m[10] * wz + m[14]);
		} else pelvis.bone.transform.setPosition(wx, wy, wz);
		const qBoneW = [
			0,
			0,
			0,
			1
		];
		const qLocal = [
			0,
			0,
			0,
			1
		];
		for (let i = 0; i < this.parts.length; i++) {
			const p = this.parts[i];
			quatMultiply(qBoneW, p.body.rotationQuaternion, p.bodyToBoneRotOffset);
			const par = p.bone.parent;
			if (par) {
				const qParInv = quatConj(par.transform.getWorldRotationQuaternion());
				quatMultiply(qLocal, qParInv, qBoneW);
			} else {
				qLocal[0] = qBoneW[0];
				qLocal[1] = qBoneW[1];
				qLocal[2] = qBoneW[2];
				qLocal[3] = qBoneW[3];
			}
			quatNormalize(qLocal, qLocal);
			p.bone.transform.setRotationQuaternion(qLocal[0], qLocal[1], qLocal[2], qLocal[3]);
		}
		return this;
	}
	/** Remove ragdoll bodies & joints from active simulation and optionally restore upright root & `Animator`. */
	deactivate(options = {}) {
		const pelvisPos = [
			this.pelvisBody.position[0],
			this.pelvisBody.position[1],
			this.pelvisBody.position[2]
		];
		for (let j = 0; j < this.joints.length; j++) {
			this.joints[j].enabled = false;
			this.world.removeJoint(this.joints[j]);
		}
		for (let i = 0; i < this.parts.length; i++) {
			this.parts[i].body.collider.enabled = false;
			this.world.removeRigidBody(this.parts[i].body);
		}
		this._active = false;
		if (options.snapRootToPelvisXZ !== false) {
			const gy = options.groundY ?? 0;
			this.rootEntity.transform.setPosition(pelvisPos[0], gy, pelvisPos[2]);
			const pelvis = this.parts[0];
			if (pelvis && pelvis.bone !== this.rootEntity) pelvis.bone.transform.setPosition(0, this.boneMap.hipsHeight, 0);
		}
		if (options.resumeAnimator !== false) {
			for (const a of this._pausedAnimators) if (!a.isDestroyed) a.enabled = true;
		}
		this._pausedAnimators = [];
		return this;
	}
	dispose() {
		this.deactivate({
			snapRootToPelvisXZ: false,
			resumeAnimator: false
		});
	}
};
/**
* Construct an articulated multi-limb `Ragdoll3D` from any 3D humanoid `Entity` skeleton (`detectHumanoidBoneMap`).
* Automatically sizes limb capsules between parent-child joints and links them via cone-limited `BallSocketJoint3D`s.
*/
function createHumanoidRagdoll3D(options) {
	const { world, rootEntity } = options;
	const boneMap = options.boneMap ?? detectHumanoidBoneMap(rootEntity);
	const totalMass = Math.max(5, options.totalMass ?? 72);
	const baseRadius = Math.max(.03, options.limbRadius ?? .085);
	const coneLimit = Math.max(.15, Math.min(Math.PI * .9, options.maxConeAngleRad ?? .88));
	const layer = options.layer ?? 2;
	const mask = options.mask ?? 0xffffffff;
	const b = boneMap.bones;
	const hipsBone = b.hips ?? rootEntity;
	const torsoBone = b.chest ?? b.spine ?? null;
	const headBone = b.head ?? b.neck ?? null;
	const activeSpecs = [
		{
			id: "pelvis",
			boneId: "hips",
			bone: hipsBone,
			tipBone: torsoBone,
			fallbackOffset: [
				0,
				.22,
				0
			],
			massFrac: .2,
			radiusMul: 1.45,
			parentId: null,
			cone: coneLimit * .65
		},
		torsoBone && torsoBone !== hipsBone ? {
			id: "torso",
			boneId: b.chest ? "chest" : "spine",
			bone: torsoBone,
			tipBone: headBone,
			fallbackOffset: [
				0,
				.34,
				0
			],
			massFrac: .26,
			radiusMul: 1.55,
			parentId: "pelvis",
			cone: coneLimit * .6
		} : null,
		headBone && headBone !== torsoBone && headBone !== hipsBone ? {
			id: "head",
			boneId: b.head ? "head" : "neck",
			bone: headBone,
			tipBone: null,
			fallbackOffset: [
				0,
				.22,
				0
			],
			massFrac: .08,
			radiusMul: 1.25,
			parentId: torsoBone && torsoBone !== hipsBone ? "torso" : "pelvis",
			cone: coneLimit * .55
		} : null,
		b.upper_arm_l ? {
			id: "upper_arm_l",
			boneId: "upper_arm_l",
			bone: b.upper_arm_l,
			tipBone: b.lower_arm_l ?? b.hand_l ?? null,
			fallbackOffset: [
				-.26,
				0,
				0
			],
			massFrac: .045,
			radiusMul: .85,
			parentId: torsoBone && torsoBone !== hipsBone ? "torso" : "pelvis",
			cone: coneLimit * 1.15
		} : null,
		b.lower_arm_l && b.upper_arm_l ? {
			id: "lower_arm_l",
			boneId: "lower_arm_l",
			bone: b.lower_arm_l,
			tipBone: b.hand_l ?? null,
			fallbackOffset: [
				-.24,
				0,
				0
			],
			massFrac: .035,
			radiusMul: .78,
			parentId: "upper_arm_l",
			cone: coneLimit
		} : null,
		b.upper_arm_r ? {
			id: "upper_arm_r",
			boneId: "upper_arm_r",
			bone: b.upper_arm_r,
			tipBone: b.lower_arm_r ?? b.hand_r ?? null,
			fallbackOffset: [
				.26,
				0,
				0
			],
			massFrac: .045,
			radiusMul: .85,
			parentId: torsoBone && torsoBone !== hipsBone ? "torso" : "pelvis",
			cone: coneLimit * 1.15
		} : null,
		b.lower_arm_r && b.upper_arm_r ? {
			id: "lower_arm_r",
			boneId: "lower_arm_r",
			bone: b.lower_arm_r,
			tipBone: b.hand_r ?? null,
			fallbackOffset: [
				.24,
				0,
				0
			],
			massFrac: .035,
			radiusMul: .78,
			parentId: "upper_arm_r",
			cone: coneLimit
		} : null,
		b.upper_leg_l ? {
			id: "upper_leg_l",
			boneId: "upper_leg_l",
			bone: b.upper_leg_l,
			tipBone: b.lower_leg_l ?? b.foot_l ?? null,
			fallbackOffset: [
				0,
				-.4,
				0
			],
			massFrac: .09,
			radiusMul: 1.08,
			parentId: "pelvis",
			cone: coneLimit
		} : null,
		b.lower_leg_l && b.upper_leg_l ? {
			id: "lower_leg_l",
			boneId: "lower_leg_l",
			bone: b.lower_leg_l,
			tipBone: b.foot_l ?? null,
			fallbackOffset: [
				0,
				-.38,
				0
			],
			massFrac: .06,
			radiusMul: .92,
			parentId: "upper_leg_l",
			cone: coneLimit * .9
		} : null,
		b.upper_leg_r ? {
			id: "upper_leg_r",
			boneId: "upper_leg_r",
			bone: b.upper_leg_r,
			tipBone: b.lower_leg_r ?? b.foot_r ?? null,
			fallbackOffset: [
				0,
				-.4,
				0
			],
			massFrac: .09,
			radiusMul: 1.08,
			parentId: "pelvis",
			cone: coneLimit
		} : null,
		b.lower_leg_r && b.upper_leg_r ? {
			id: "lower_leg_r",
			boneId: "lower_leg_r",
			bone: b.lower_leg_r,
			tipBone: b.foot_r ?? null,
			fallbackOffset: [
				0,
				-.38,
				0
			],
			massFrac: .06,
			radiusMul: .92,
			parentId: "upper_leg_r",
			cone: coneLimit * .9
		} : null
	].filter((s) => s !== null);
	let sumFrac = 0;
	for (const s of activeSpecs) sumFrac += s.massFrac;
	const massScale = totalMass / Math.max(.01, sumFrac);
	const parts = [];
	const partMap = /* @__PURE__ */ new Map();
	const joints = [];
	for (const sp of activeSpecs) {
		const p0 = sp.bone.transform.getWorldPosition();
		let p1;
		if (sp.tipBone) p1 = sp.tipBone.transform.getWorldPosition();
		else {
			const qB = sp.bone.transform.getWorldRotationQuaternion();
			const offW = [
				0,
				0,
				0
			];
			rotateVecByQuat(offW, sp.fallbackOffset, qB);
			p1 = [
				p0[0] + offW[0],
				p0[1] + offW[1],
				p0[2] + offW[2]
			];
		}
		let dx = p1[0] - p0[0], dy = p1[1] - p0[1], dz = p1[2] - p0[2];
		let segLen = Math.hypot(dx, dy, dz);
		if (segLen < .08) {
			dx = sp.fallbackOffset[0];
			dy = sp.fallbackOffset[1];
			dz = sp.fallbackOffset[2];
			segLen = Math.hypot(dx, dy, dz) || .24;
			p1 = [
				p0[0] + dx,
				p0[1] + dy,
				p0[2] + dz
			];
		}
		const mid = [
			.5 * (p0[0] + p1[0]),
			.5 * (p0[1] + p1[1]),
			.5 * (p0[2] + p1[2])
		];
		const qBodyBind = quatFromYAxisToDir([
			dx,
			dy,
			dz
		]);
		const qBoneBind = sp.bone.transform.getWorldRotationQuaternion();
		const bodyToBoneRotOffset = [
			0,
			0,
			0,
			1
		];
		quatMultiply(bodyToBoneRotOffset, quatConj(qBodyBind), qBoneBind);
		quatNormalize(bodyToBoneRotOffset, bodyToBoneRotOffset);
		const localPivotInBody = [
			0,
			0,
			0
		];
		invRotateVecByQuat(localPivotInBody, [
			p0[0] - mid[0],
			p0[1] - mid[1],
			p0[2] - mid[2]
		], qBodyBind);
		const rad = Math.min(baseRadius * sp.radiusMul, segLen * .42);
		const halfH = Math.max(.01, segLen * .5 - rad);
		const body = new RigidBody3D({
			id: `ragdoll_${rootEntity.id}_${sp.id}`,
			shape: sp.id === "head" ? {
				kind: "sphere",
				radius: Math.max(rad, segLen * .46)
			} : {
				kind: "capsule",
				radius: rad,
				halfHeight: halfH
			},
			mass: sp.massFrac * massScale,
			position: mid,
			rotationQuaternion: qBodyBind,
			linearDamping: .35,
			angularDamping: 3.4,
			friction: .7,
			restitution: .08,
			layer,
			mask,
			tag: `ragdoll:${sp.id}`
		});
		body.collider.enabled = false;
		const part = {
			id: sp.id,
			boneId: sp.boneId,
			bone: sp.bone,
			body,
			bodyToBoneRotOffset,
			localPivotInBody
		};
		parts.push(part);
		partMap.set(sp.id, part);
		if (sp.parentId) {
			const parentPart = partMap.get(sp.parentId);
			if (parentPart) {
				const anchorOnParent = [
					0,
					0,
					0
				];
				invRotateVecByQuat(anchorOnParent, [
					p0[0] - parentPart.body.position[0],
					p0[1] - parentPart.body.position[1],
					p0[2] - parentPart.body.position[2]
				], parentPart.body.rotationQuaternion);
				const worldSegDir = [
					dx / segLen,
					dy / segLen,
					dz / segLen
				];
				const axisInParent = [
					0,
					0,
					0
				];
				const axisInChild = [
					0,
					0,
					0
				];
				invRotateVecByQuat(axisInParent, worldSegDir, parentPart.body.rotationQuaternion);
				invRotateVecByQuat(axisInChild, worldSegDir, body.rotationQuaternion);
				const joint = new BallSocketJoint3D({
					id: `ragdoll_${rootEntity.id}_${sp.parentId}_to_${sp.id}`,
					bodyA: parentPart.body,
					bodyB: body,
					localAnchorA: anchorOnParent,
					localAnchorB: localPivotInBody,
					maxConeAngleRad: sp.cone,
					localAxisA: axisInParent,
					localAxisB: axisInChild,
					stiffness: .32,
					collideConnected: false
				});
				joint.enabled = false;
				joints.push(joint);
			}
		}
	}
	const ragdoll = new Ragdoll3D(world, rootEntity, boneMap, parts, joints);
	if (options.startActive) ragdoll.activate();
	return ragdoll;
}
function triArea2XZ(a, b, c) {
	return (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]);
}
function vEqualXZ(a, b, eps = 1e-5) {
	return Math.hypot(a[0] - b[0], a[2] - b[2]) <= eps;
}
function closestPointOnTriangle3D(px, py, pz, a, b, c) {
	const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
	const acx = c[0] - a[0], acy = c[1] - a[1], acz = c[2] - a[2];
	const apx = px - a[0], apy = py - a[1], apz = pz - a[2];
	const d1 = abx * apx + aby * apy + abz * apz;
	const d2 = acx * apx + acy * apy + acz * apz;
	if (d1 <= 0 && d2 <= 0) return [
		a[0],
		a[1],
		a[2]
	];
	const bpx = px - b[0], bpy = py - b[1], bpz = pz - b[2];
	const d3 = abx * bpx + aby * bpy + abz * bpz;
	const d4 = acx * bpx + acy * bpy + acz * bpz;
	if (d3 >= 0 && d4 <= d3) return [
		b[0],
		b[1],
		b[2]
	];
	const vc = d1 * d4 - d3 * d2;
	if (vc <= 0 && d1 >= 0 && d3 <= 0) {
		const v = d1 / Math.max(1e-12, d1 - d3);
		return [
			a[0] + abx * v,
			a[1] + aby * v,
			a[2] + abz * v
		];
	}
	const cpx = px - c[0], cpy = py - c[1], cpz = pz - c[2];
	const d5 = abx * cpx + aby * cpy + abz * cpz;
	const d6 = acx * cpx + acy * cpy + acz * cpz;
	if (d6 >= 0 && d5 <= d6) return [
		c[0],
		c[1],
		c[2]
	];
	const vb = d5 * d2 - d1 * d6;
	if (vb <= 0 && d2 >= 0 && d6 <= 0) {
		const w = d2 / Math.max(1e-12, d2 - d6);
		return [
			a[0] + acx * w,
			a[1] + acy * w,
			a[2] + acz * w
		];
	}
	const va = d3 * d6 - d5 * d4;
	if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
		const w = (d4 - d3) / Math.max(1e-12, d4 - d3 + (d5 - d6));
		return [
			b[0] + (c[0] - b[0]) * w,
			b[1] + (c[1] - b[1]) * w,
			b[2] + (c[2] - b[2]) * w
		];
	}
	const denom = 1 / Math.max(1e-12, va + vb + vc);
	const v = vb * denom;
	const w = vc * denom;
	return [
		a[0] + abx * v + acx * w,
		a[1] + aby * v + acy * w,
		a[2] + abz * v + acz * w
	];
}
function orientPortalFromCentroid(c, p0, p1) {
	if (triArea2XZ(c, p0, p1) >= 0) return {
		left: [
			p0[0],
			p0[1],
			p0[2]
		],
		right: [
			p1[0],
			p1[1],
			p1[2]
		]
	};
	return {
		left: [
			p1[0],
			p1[1],
			p1[2]
		],
		right: [
			p0[0],
			p0[1],
			p0[2]
		]
	};
}
/**
* Zero-WASM 3D Multi-Story Triangle Navigation Mesh (`@holtjs/stage/physics3d`).
*
* Supports multi-floor bridges, ramps, stairs, weighted terrain costs, exact 3D triangle snapping,
* A* corridor search, and Simple Stupid Funnel + 3D slope-break portal string-pulling!
*/
var NavMesh3D = class {
	triangles;
	constructor(triangles) {
		this.triangles = triangles;
	}
	get triangleCount() {
		return this.triangles.length;
	}
	get portalCount() {
		let n = 0;
		for (let i = 0; i < this.triangles.length; i++) n += this.triangles[i].portals.length;
		return n;
	}
	/** Project a 3D world point onto the nearest walkable `NavMesh3D` triangle within `maxDistance`. */
	findClosestPoint(point, maxDistance = 1e400) {
		const px = point[0], py = point[1], pz = point[2];
		let bestD2 = maxDistance < 1e400 ? maxDistance * maxDistance : 1e400;
		let bestTri = -1;
		let bestPt = [
			px,
			py,
			pz
		];
		for (let i = 0; i < this.triangles.length; i++) {
			const t = this.triangles[i];
			const q = closestPointOnTriangle3D(px, py, pz, t.a, t.b, t.c);
			const dx = q[0] - px, dy = q[1] - py, dz = q[2] - pz;
			const d2 = dx * dx + dy * dy + dz * dz;
			if (d2 < bestD2) {
				bestD2 = d2;
				bestTri = t.id;
				bestPt = q;
			}
		}
		if (bestTri < 0) return null;
		return {
			triangleId: bestTri,
			point: bestPt,
			distance: Math.sqrt(bestD2)
		};
	}
	/**
	* Compute the shortest 3D walkable surface path between `start` and `goal` via A* triangle-corridor
	* search + Simple Stupid Funnel portal string-pulling + 3D ramp/stair slope-break preservation.
	*/
	findPath(start, goal, options = {}) {
		const maxSnap = Math.max(.05, options.maxSnapDistance ?? 8);
		const radius = Math.max(0, options.agentRadius ?? 0);
		const slopeEps = Math.max(.002, options.slopeBreakEpsilon ?? .025);
		const sSample = this.findClosestPoint(start, maxSnap);
		const gSample = this.findClosestPoint(goal, maxSnap);
		if (!sSample || !gSample) return {
			found: false,
			waypoints: [],
			triangleCorridor: [],
			totalLength: 0
		};
		const startPt = sSample.point;
		const goalPt = gSample.point;
		if (sSample.triangleId === gSample.triangleId) {
			const len = Math.hypot(goalPt[0] - startPt[0], goalPt[1] - startPt[1], goalPt[2] - startPt[2]);
			return {
				found: true,
				waypoints: len < 1e-5 ? [startPt] : [startPt, goalPt],
				triangleCorridor: [sSample.triangleId],
				totalLength: len
			};
		}
		const nTris = this.triangles.length;
		const gScore = new Float64Array(nTris).fill(1e400);
		const fScore = new Float64Array(nTris).fill(1e400);
		const cameFrom = new Int32Array(nTris).fill(-1);
		const entryPos = new Array(nTris).fill(null);
		const closed = new Uint8Array(nTris);
		const startId = sSample.triangleId;
		const goalId = gSample.triangleId;
		gScore[startId] = 0;
		fScore[startId] = Math.hypot(goalPt[0] - startPt[0], goalPt[1] - startPt[1], goalPt[2] - startPt[2]);
		entryPos[startId] = startPt;
		const openHeap = [startId];
		const inOpen = new Uint8Array(nTris);
		inOpen[startId] = 1;
		const heapPush = (node) => {
			openHeap.push(node);
			let idx = openHeap.length - 1;
			while (idx > 0) {
				const p = idx - 1 >> 1;
				if (fScore[openHeap[p]] <= fScore[openHeap[idx]]) break;
				const tmp = openHeap[p];
				openHeap[p] = openHeap[idx];
				openHeap[idx] = tmp;
				idx = p;
			}
		};
		const heapPop = () => {
			const top = openHeap[0];
			const last = openHeap.pop();
			if (openHeap.length > 0) {
				openHeap[0] = last;
				let idx = 0;
				const n = openHeap.length;
				while (true) {
					let best = idx;
					const l = idx * 2 + 1;
					const r = l + 1;
					if (l < n && fScore[openHeap[l]] < fScore[openHeap[best]]) best = l;
					if (r < n && fScore[openHeap[r]] < fScore[openHeap[best]]) best = r;
					if (best === idx) break;
					const tmp = openHeap[idx];
					openHeap[idx] = openHeap[best];
					openHeap[best] = tmp;
					idx = best;
				}
			}
			return top;
		};
		let reached = false;
		while (openHeap.length > 0) {
			const cur = heapPop();
			inOpen[cur] = 0;
			if (closed[cur]) continue;
			if (cur === goalId) {
				reached = true;
				break;
			}
			closed[cur] = 1;
			const curTri = this.triangles[cur];
			const curAnchor = entryPos[cur] ?? curTri.centroid;
			for (let p = 0; p < curTri.portals.length; p++) {
				const portal = curTri.portals[p];
				const nb = portal.neighborId;
				if (closed[nb]) continue;
				if (radius > 0 && portal.width < radius * 1.85) continue;
				const nbTri = this.triangles[nb];
				const stepDist = Math.hypot(portal.midpoint[0] - curAnchor[0], portal.midpoint[1] - curAnchor[1], portal.midpoint[2] - curAnchor[2]);
				const avgCost = .5 * (curTri.areaCost + nbTri.areaCost);
				let tentativeG = gScore[cur] + stepDist * avgCost;
				if (nb === goalId) tentativeG += Math.hypot(goalPt[0] - portal.midpoint[0], goalPt[1] - portal.midpoint[1], goalPt[2] - portal.midpoint[2]) * nbTri.areaCost;
				if (tentativeG < gScore[nb]) {
					cameFrom[nb] = cur;
					entryPos[nb] = portal.midpoint;
					gScore[nb] = tentativeG;
					const h = nb === goalId ? 0 : Math.hypot(goalPt[0] - portal.midpoint[0], goalPt[1] - portal.midpoint[1], goalPt[2] - portal.midpoint[2]);
					fScore[nb] = tentativeG + h;
					if (!inOpen[nb]) {
						inOpen[nb] = 1;
						heapPush(nb);
					} else heapPush(nb);
				}
			}
		}
		if (!reached) return {
			found: false,
			waypoints: [],
			triangleCorridor: [],
			totalLength: 0
		};
		const corridor = [];
		let walk = goalId;
		while (walk !== -1) {
			corridor.push(walk);
			walk = cameFrom[walk];
		}
		corridor.reverse();
		const rawPortals = [];
		for (let i = 0; i + 1 < corridor.length; i++) {
			const tA = this.triangles[corridor[i]];
			const nextId = corridor[i + 1];
			const port = tA.portals.find((pt) => pt.neighborId === nextId);
			let L = [
				port.left[0],
				port.left[1],
				port.left[2]
			];
			let R = [
				port.right[0],
				port.right[1],
				port.right[2]
			];
			if (radius > 1e-4 && port.width > 1e-4) {
				const inset = Math.min(radius, port.width * .45) / port.width;
				const dx = R[0] - L[0], dy = R[1] - L[1], dz = R[2] - L[2];
				L = [
					L[0] + dx * inset,
					L[1] + dy * inset,
					L[2] + dz * inset
				];
				R = [
					R[0] - dx * inset,
					R[1] - dy * inset,
					R[2] - dz * inset
				];
			}
			rawPortals.push({
				left: L,
				right: R
			});
		}
		const funnelPortals = [
			{
				left: startPt,
				right: startPt
			},
			...rawPortals,
			{
				left: goalPt,
				right: goalPt
			}
		];
		const corners = [{
			pt: startPt,
			portalIdx: 0
		}];
		let portalApex = startPt;
		let portalLeft = startPt;
		let portalRight = startPt;
		let apexIndex = 0;
		let leftIndex = 0;
		let rightIndex = 0;
		for (let i = 1; i < funnelPortals.length && corners.length < funnelPortals.length + 16; i++) {
			const left = funnelPortals[i].left;
			const right = funnelPortals[i].right;
			if (triArea2XZ(portalApex, portalRight, right) <= 0) {
				if (vEqualXZ(portalApex, portalRight) || triArea2XZ(portalApex, portalLeft, right) > 0) {
					portalRight = right;
					rightIndex = i;
				} else {
					corners.push({
						pt: portalLeft,
						portalIdx: leftIndex
					});
					portalApex = portalLeft;
					apexIndex = leftIndex;
					portalLeft = portalApex;
					portalRight = portalApex;
					leftIndex = apexIndex;
					rightIndex = apexIndex;
					i = apexIndex;
					continue;
				}
			}
			if (triArea2XZ(portalApex, portalLeft, left) >= 0) {
				if (vEqualXZ(portalApex, portalLeft) || triArea2XZ(portalApex, portalRight, left) < 0) {
					portalLeft = left;
					leftIndex = i;
				} else {
					corners.push({
						pt: portalRight,
						portalIdx: rightIndex
					});
					portalApex = portalRight;
					apexIndex = rightIndex;
					portalLeft = portalApex;
					portalRight = portalApex;
					leftIndex = apexIndex;
					rightIndex = apexIndex;
					i = apexIndex;
					continue;
				}
			}
		}
		const lastCorner = corners[corners.length - 1];
		if (Math.hypot(lastCorner.pt[0] - goalPt[0], lastCorner.pt[1] - goalPt[1], lastCorner.pt[2] - goalPt[2]) > 1e-5) corners.push({
			pt: goalPt,
			portalIdx: funnelPortals.length - 1
		});
		const waypoints = [[
			corners[0].pt[0],
			corners[0].pt[1],
			corners[0].pt[2]
		]];
		for (let k = 0; k + 1 < corners.length; k++) {
			const A = corners[k];
			const B = corners[k + 1], ax = A.pt[0];
			A.pt[1];
			const az = A.pt[2];
			const bx = B.pt[0], by = B.pt[1], bz = B.pt[2];
			const cdx = bx - ax, cdz = bz - az;
			const chordLenXZ = Math.hypot(cdx, cdz);
			if (chordLenXZ > 1e-5 && B.portalIdx > A.portalIdx + 1) {
				let prevS = 0;
				const pending = [];
				for (let pi = A.portalIdx + 1; pi < B.portalIdx; pi++) {
					const L = funnelPortals[pi].left;
					const R = funnelPortals[pi].right;
					const pdx = R[0] - L[0], pdz = R[2] - L[2];
					const denom = cdx * pdz - cdz * pdx;
					let s = .5;
					let u = .5;
					if (Math.abs(denom) > 1e-8) {
						s = ((L[0] - ax) * pdz - (L[2] - az) * pdx) / denom;
						u = ((L[0] - ax) * cdz - (L[2] - az) * cdx) / denom;
					} else s = ((.5 * (L[0] + R[0]) - ax) * cdx + (.5 * (L[2] + R[2]) - az) * cdz) / (chordLenXZ * chordLenXZ);
					s = clamp(s, 0, 1);
					u = clamp(u, 0, 1);
					if (s <= prevS + 1e-4 || s >= .9999) continue;
					const surfX = ax + cdx * s;
					const surfZ = az + cdz * s;
					const surfY = L[1] + (R[1] - L[1]) * u;
					pending.push({
						s,
						pt: [
							surfX,
							surfY,
							surfZ
						]
					});
					prevS = s;
				}
				const emitSub = (idxLo, idxHi, pLo, sLo, pHi, sHi) => {
					let maxErr = 0;
					let splitIdx = -1;
					for (let m = idxLo; m <= idxHi; m++) {
						const frac = (pending[m].s - sLo) / Math.max(1e-6, sHi - sLo);
						const linY = pLo[1] + (pHi[1] - pLo[1]) * frac;
						const err = Math.abs(pending[m].pt[1] - linY);
						if (err > maxErr) {
							maxErr = err;
							splitIdx = m;
						}
					}
					if (splitIdx >= 0 && maxErr > slopeEps) {
						emitSub(idxLo, splitIdx - 1, pLo, sLo, pending[splitIdx].pt, pending[splitIdx].s);
						waypoints.push(pending[splitIdx].pt);
						emitSub(splitIdx + 1, idxHi, pending[splitIdx].pt, pending[splitIdx].s, pHi, sHi);
					}
				};
				if (pending.length > 0) emitSub(0, pending.length - 1, A.pt, 0, B.pt, 1);
			}
			const lastWp = waypoints[waypoints.length - 1];
			if (Math.hypot(lastWp[0] - bx, lastWp[1] - by, lastWp[2] - bz) > 1e-5) waypoints.push([
				bx,
				by,
				bz
			]);
		}
		let totalLength = 0;
		for (let i = 0; i + 1 < waypoints.length; i++) totalLength += Math.hypot(waypoints[i + 1][0] - waypoints[i][0], waypoints[i + 1][1] - waypoints[i][1], waypoints[i + 1][2] - waypoints[i][2]);
		return {
			found: true,
			waypoints,
			triangleCorridor: corridor,
			totalLength
		};
	}
};
/**
* Bake a walkable 3D `NavMesh3D` directly from an array of `Geometry3D` + `worldMatrix` meshes,
* automatically welding contiguous triangles in O(N) AND linking modular T-junction / stair-riser
* boundary edges across separate floor, ramp, stair, and bridge slabs!
*/
function bakeNavMeshFromGeometries3D(inputs, options = {}) {
	const maxSlopeDeg = clamp(options.maxSlopeDeg ?? 48, 1, 89);
	const minNormalY = Math.cos(maxSlopeDeg * Math.PI / 180);
	const invWeld = 1 / Math.max(1e-5, options.weldEpsilon ?? .005);
	const minArea = Math.max(1e-7, options.minTriangleArea ?? 1e-4);
	const edgeTol = Math.max(1e-4, options.edgeLinkTolerance ?? .08);
	const maxStep = Math.max(0, options.maxStepHeight ?? .38);
	const minPortalW = Math.max(.01, options.minPortalWidth ?? .15);
	const weldedPos = [];
	const weldMap = /* @__PURE__ */ new Map();
	const weldVertex = (x, y, z) => {
		const key = `${Math.round(x * invWeld)},${Math.round(y * invWeld)},${Math.round(z * invWeld)}`;
		const hit = weldMap.get(key);
		if (hit !== void 0) return hit;
		const id = weldedPos.length;
		weldedPos.push([
			x,
			y,
			z
		]);
		weldMap.set(key, id);
		return id;
	};
	const tris = [];
	const ident = mat4Identity();
	for (let m = 0; m < inputs.length; m++) {
		const item = inputs[m];
		const vArr = item.geometry.vertices;
		const iArr = item.geometry.indices;
		const wm = item.worldMatrix ?? ident;
		const cost = Math.max(.1, item.areaCost ?? 1);
		const xform = (vIdx) => {
			const o = vIdx * 8;
			const lx = vArr[o], ly = vArr[o + 1], lz = vArr[o + 2];
			return [
				wm[0] * lx + wm[4] * ly + wm[8] * lz + wm[12],
				wm[1] * lx + wm[5] * ly + wm[9] * lz + wm[13],
				wm[2] * lx + wm[6] * ly + wm[10] * lz + wm[14]
			];
		};
		for (let f = 0; f + 2 < iArr.length; f += 3) {
			const p0 = xform(iArr[f]);
			const p1 = xform(iArr[f + 1]);
			const p2 = xform(iArr[f + 2]);
			const e1x = p1[0] - p0[0], e1y = p1[1] - p0[1], e1z = p1[2] - p0[2];
			const e2x = p2[0] - p0[0], e2y = p2[1] - p0[1], e2z = p2[2] - p0[2];
			const nx = e1y * e2z - e1z * e2y;
			const ny = e1z * e2x - e1x * e2z;
			const nz = e1x * e2y - e1y * e2x;
			const crossLen = Math.hypot(nx, ny, nz);
			const area = crossLen * .5;
			if (area < minArea) continue;
			const invL = 1 / crossLen;
			const uny = ny * invL;
			if (uny < minNormalY) continue;
			const w0 = weldVertex(p0[0], p0[1], p0[2]);
			const w1 = weldVertex(p1[0], p1[1], p1[2]);
			const w2 = weldVertex(p2[0], p2[1], p2[2]);
			if (w0 === w1 || w1 === w2 || w2 === w0) continue;
			const a = weldedPos[w0];
			const b = weldedPos[w1];
			const c = weldedPos[w2];
			tris.push({
				id: tris.length,
				vi: [
					w0,
					w1,
					w2
				],
				a,
				b,
				c,
				centroid: [
					(a[0] + b[0] + c[0]) / 3,
					(a[1] + b[1] + c[1]) / 3,
					(a[2] + b[2] + c[2]) / 3
				],
				normal: [
					nx * invL,
					uny,
					nz * invL
				],
				area,
				areaCost: cost,
				portals: []
			});
		}
	}
	const edgeMap = /* @__PURE__ */ new Map();
	for (let i = 0; i < tris.length; i++) {
		const t = tris[i];
		const vs = t.vi;
		for (let e = 0; e < 3; e++) {
			const u = vs[e];
			const v = vs[(e + 1) % 3];
			const key = u < v ? `${u}:${v}` : `${v}:${u}`;
			let list = edgeMap.get(key);
			if (!list) {
				list = [];
				edgeMap.set(key, list);
			}
			list.push({
				triId: t.id,
				u,
				v
			});
		}
	}
	const addBidirectionalPortal = (tA, tB, p0, p1, stepH) => {
		if (tA.portals.some((p) => p.neighborId === tB.id)) return;
		const width = Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]);
		if (width < minPortalW) return;
		const mid = [
			(p0[0] + p1[0]) * .5,
			(p0[1] + p1[1]) * .5,
			(p0[2] + p1[2]) * .5
		];
		const oA = orientPortalFromCentroid(tA.centroid, p0, p1);
		const oB = orientPortalFromCentroid(tB.centroid, p0, p1);
		tA.portals.push({
			neighborId: tB.id,
			left: oA.left,
			right: oA.right,
			midpoint: mid,
			width,
			stepHeight: stepH
		});
		tB.portals.push({
			neighborId: tA.id,
			left: oB.left,
			right: oB.right,
			midpoint: mid,
			width,
			stepHeight: stepH
		});
	};
	const boundaryEdges = [];
	for (const list of edgeMap.values()) if (list.length === 1) {
		const only = list[0];
		const p0 = weldedPos[only.u];
		const p1 = weldedPos[only.v];
		boundaryEdges.push({
			triId: only.triId,
			p0,
			p1,
			minX: Math.min(p0[0], p1[0]),
			maxX: Math.max(p0[0], p1[0]),
			minY: Math.min(p0[1], p1[1]),
			maxY: Math.max(p0[1], p1[1]),
			minZ: Math.min(p0[2], p1[2]),
			maxZ: Math.max(p0[2], p1[2])
		});
	} else for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) addBidirectionalPortal(tris[list[i].triId], tris[list[j].triId], weldedPos[list[i].u], weldedPos[list[i].v], 0);
	for (let i = 0; i < boundaryEdges.length; i++) {
		const e1 = boundaryEdges[i];
		const dx1 = e1.p1[0] - e1.p0[0];
		const dz1 = e1.p1[2] - e1.p0[2];
		const len1XZ = Math.hypot(dx1, dz1);
		if (len1XZ < minPortalW) continue;
		const ux1 = dx1 / len1XZ;
		const uz1 = dz1 / len1XZ;
		for (let j = i + 1; j < boundaryEdges.length; j++) {
			const e2 = boundaryEdges[j];
			if (e1.triId === e2.triId) continue;
			if (e2.minX > e1.maxX + edgeTol || e2.maxX < e1.minX - edgeTol) continue;
			if (e2.minZ > e1.maxZ + edgeTol || e2.maxZ < e1.minZ - edgeTol) continue;
			if (e2.minY > e1.maxY + maxStep + 1e-4 || e2.maxY < e1.minY - maxStep - 1e-4) continue;
			const dx2 = e2.p1[0] - e2.p0[0];
			const dz2 = e2.p1[2] - e2.p0[2];
			const len2XZ = Math.hypot(dx2, dz2);
			if (len2XZ < minPortalW) continue;
			if (Math.abs(ux1 * (dz2 / len2XZ) - uz1 * (dx2 / len2XZ)) > .15) continue;
			const rel0X = e2.p0[0] - e1.p0[0], rel0Z = e2.p0[2] - e1.p0[2];
			const perp0 = Math.abs(rel0X * uz1 - rel0Z * ux1);
			const rel1X = e2.p1[0] - e1.p0[0], rel1Z = e2.p1[2] - e1.p0[2];
			const perp1 = Math.abs(rel1X * uz1 - rel1Z * ux1);
			if (Math.max(perp0, perp1) > edgeTol) continue;
			const t0 = rel0X * ux1 + rel0Z * uz1;
			const t1 = rel1X * ux1 + rel1Z * uz1;
			const tLo = Math.max(0, Math.min(t0, t1));
			const tHi = Math.min(len1XZ, Math.max(t0, t1));
			if (tHi - tLo < minPortalW) continue;
			const sLo1 = tLo / len1XZ;
			const sHi1 = tHi / len1XZ;
			const y1Lo = e1.p0[1] + (e1.p1[1] - e1.p0[1]) * sLo1;
			const y1Hi = e1.p0[1] + (e1.p1[1] - e1.p0[1]) * sHi1;
			const span2 = Math.abs(t1 - t0) > 1e-6 ? t1 - t0 : 1;
			const sLo2 = clamp((tLo - t0) / span2, 0, 1);
			const sHi2 = clamp((tHi - t0) / span2, 0, 1);
			const y2Lo = e2.p0[1] + (e2.p1[1] - e2.p0[1]) * sLo2;
			const y2Hi = e2.p0[1] + (e2.p1[1] - e2.p0[1]) * sHi2;
			const stepH = Math.max(Math.abs(y1Lo - y2Lo), Math.abs(y1Hi - y2Hi));
			if (stepH > maxStep + 1e-4) continue;
			const pStart = [
				e1.p0[0] + dx1 * sLo1,
				.5 * (y1Lo + y2Lo),
				e1.p0[2] + dz1 * sLo1
			];
			const pEnd = [
				e1.p0[0] + dx1 * sHi1,
				.5 * (y1Hi + y2Hi),
				e1.p0[2] + dz1 * sHi1
			];
			addBidirectionalPortal(tris[e1.triId], tris[e2.triId], pStart, pEnd, stepH);
		}
	}
	return new NavMesh3D(tris);
}
/** Bake a 3D `NavMesh3D` from all active walkable `MeshRenderer` surfaces in `scene` (excluding entities tagged `'no-navmesh'`). */
function bakeNavMeshFromScene3D(scene, options = {}) {
	scene.updateWorldMatrices();
	const inputs = [];
	scene.componentsManager.meshRenderers.forEach((mr) => {
		if (!mr._activeAndEnabled || mr.isDestroyed) return;
		if (mr.entity.tag === "no-navmesh") return;
		if (options.filter && !options.filter(mr.entity)) return;
		const g = mr.getEffectiveGeometry();
		if (g) inputs.push({
			geometry: g,
			worldMatrix: mr.transform.worldMatrix
		});
	});
	return bakeNavMeshFromGeometries3D(inputs, options);
}
/**
* Composable 3D Crowd / NPC Navigation Agent (`@holtjs/stage/physics3d`).
*
* Steers a 3D `Entity` (or pure `[x, y, z]` state) along `NavMesh3D` string-pulled multi-floor paths
* with smooth acceleration, yaw rotation, surface elevation tracking, and neighbor separation avoidance!
*/
var NavAgent3D = class {
	navMesh;
	entity;
	position;
	velocity = [
		0,
		0,
		0
	];
	yawRad = 0;
	radius;
	maxSpeed;
	acceleration;
	stoppingDistance;
	turnSpeedRad;
	_waypoints = [];
	_waypointIndex = 0;
	_hasGoal = false;
	constructor(options) {
		this.navMesh = options.navMesh;
		this.entity = options.entity ?? null;
		if (options.position) this.position = [
			options.position[0],
			options.position[1],
			options.position[2]
		];
		else if (this.entity) {
			const wp = this.entity.transform.getWorldPosition();
			this.position = [
				wp[0],
				wp[1],
				wp[2]
			];
		} else this.position = [
			0,
			0,
			0
		];
		this.radius = Math.max(.05, options.radius ?? .35);
		this.maxSpeed = Math.max(.1, options.maxSpeed ?? 4.2);
		this.acceleration = Math.max(.5, options.acceleration ?? 18);
		this.stoppingDistance = Math.max(.02, options.stoppingDistance ?? .15);
		this.turnSpeedRad = Math.max(.5, options.turnSpeedRad ?? 10);
	}
	get currentPath() {
		return this._waypoints;
	}
	get reachedDestination() {
		return !this._hasGoal;
	}
	/** Compute a `NavMesh3D` path from the agent's current position to `goal` and begin steering along it. */
	setDestination(goal, pathOptions = {}) {
		const res = this.navMesh.findPath(this.position, goal, {
			agentRadius: pathOptions.agentRadius ?? this.radius,
			maxSnapDistance: pathOptions.maxSnapDistance,
			slopeBreakEpsilon: pathOptions.slopeBreakEpsilon
		});
		if (res.found && res.waypoints.length > 0) {
			this._waypoints = res.waypoints.slice();
			this._waypointIndex = this._waypoints.length > 1 ? 1 : 0;
			this._hasGoal = true;
		} else {
			this._waypoints = [];
			this._waypointIndex = 0;
			this._hasGoal = false;
		}
		return res;
	}
	stop() {
		this._hasGoal = false;
		this._waypoints = [];
		this._waypointIndex = 0;
		this.velocity[0] = 0;
		this.velocity[1] = 0;
		this.velocity[2] = 0;
	}
	/** Advance agent steering, multi-floor surface snapping & neighbor separation by `dt` seconds. */
	step(dt, neighbors) {
		if (dt <= 0) return this.position;
		let desVx = 0, desVy = 0, desVz = 0;
		if (this._hasGoal && this._waypointIndex < this._waypoints.length) while (this._waypointIndex < this._waypoints.length) {
			const wp = this._waypoints[this._waypointIndex];
			const dx = wp[0] - this.position[0];
			const dy = wp[1] - this.position[1];
			const dz = wp[2] - this.position[2];
			const dist = Math.hypot(dx, dy, dz);
			if (dist <= (this._waypointIndex === this._waypoints.length - 1 ? this.stoppingDistance : Math.max(.12, this.radius * .65))) {
				this._waypointIndex++;
				if (this._waypointIndex >= this._waypoints.length) {
					this._hasGoal = false;
					break;
				}
				continue;
			}
			let spd = this.maxSpeed;
			if (this._waypointIndex === this._waypoints.length - 1 && dist < this.stoppingDistance * 4) spd *= clamp(dist / (this.stoppingDistance * 4), .15, 1);
			desVx = dx / dist * spd;
			desVy = dy / dist * spd;
			desVz = dz / dist * spd;
			break;
		}
		if (neighbors && neighbors.length > 0) {
			for (let i = 0; i < neighbors.length; i++) {
				const other = neighbors[i];
				if (other === this) continue;
				const sx = this.position[0] - other.position[0];
				const sz = this.position[2] - other.position[2];
				const minSep = (this.radius + other.radius) * 1.35;
				const dXZ = Math.hypot(sx, sz);
				const dY = Math.abs(this.position[1] - other.position[1]);
				if (dXZ > 1e-5 && dXZ < minSep && dY < 1.2) {
					const push = (minSep - dXZ) / minSep * this.maxSpeed * 1.15;
					desVx += sx / dXZ * push;
					desVz += sz / dXZ * push;
				}
			}
			const dMag = Math.hypot(desVx, desVy, desVz);
			if (dMag > this.maxSpeed) {
				const sc = this.maxSpeed / dMag;
				desVx *= sc;
				desVy *= sc;
				desVz *= sc;
			}
		}
		const maxDv = this.acceleration * dt;
		const dvx = desVx - this.velocity[0];
		const dvy = desVy - this.velocity[1];
		const dvz = desVz - this.velocity[2];
		const dvLen = Math.hypot(dvx, dvy, dvz);
		if (dvLen <= maxDv || dvLen < 1e-6) {
			this.velocity[0] = desVx;
			this.velocity[1] = desVy;
			this.velocity[2] = desVz;
		} else {
			const k = maxDv / dvLen;
			this.velocity[0] += dvx * k;
			this.velocity[1] += dvy * k;
			this.velocity[2] += dvz * k;
		}
		this.position[0] += this.velocity[0] * dt;
		this.position[1] += this.velocity[1] * dt;
		this.position[2] += this.velocity[2] * dt;
		const snap = this.navMesh.findClosestPoint(this.position, 2);
		if (snap) {
			this.position[0] = snap.point[0];
			this.position[1] = snap.point[1];
			this.position[2] = snap.point[2];
		}
		if (Math.hypot(this.velocity[0], this.velocity[2]) > .05) {
			let diff = Math.atan2(this.velocity[0], this.velocity[2]) - this.yawRad;
			while (diff > Math.PI) diff -= Math.PI * 2;
			while (diff < -Math.PI) diff += Math.PI * 2;
			const maxTurn = this.turnSpeedRad * dt;
			this.yawRad += clamp(diff, -maxTurn, maxTurn);
		}
		if (this.entity) {
			this.entity.transform.setPosition(this.position[0], this.position[1], this.position[2]);
			this.entity.transform.setRotationEuler(0, this.yawRad, 0);
		}
		return this.position;
	}
};
export { BallSocketJoint3D, CharacterMotor3D, NavAgent3D, NavMesh3D, NavMeshHelper3D, PhysicsCollider3D, PhysicsWorld3D, Ragdoll3D, RaycastVehicle3D, RigidBody3D, SpringArmCamera3D, bakeNavMeshFromGeometries3D, bakeNavMeshFromScene3D, createGridHeightfieldShape3D, createHumanoidRagdoll3D, createNavMeshLineGeometry3D };
