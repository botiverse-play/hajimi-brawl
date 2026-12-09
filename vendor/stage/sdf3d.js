// src/sdf3d.ts
const GPUShaderStage_FRAGMENT = 2;
const GPUMapMode_READ = 1;
const dynamicImportSdf3d = (specifier) => import(
	/* @vite-ignore */
	specifier
);
const SDF3D_MAX_ROPE_NODES = 65;
const SDF3D_MAX_ROPE_SEGMENTS = 64;
const SDF3D_ROPE_GROUP_SIZE = 8;
const SDF3D_ROPE_GROUP_COUNT = 8;
const SDF3D_UNIFORM_FLOATS = 332;
/** Exact Euclidean signed distance and analytical unit normal for a 3D sphere centered at origin. */
function evalSdfSphere(x, y, z, radius) {
	const len = Math.hypot(x, y, z);
	if (len < 1e-8) return {
		d: -radius,
		nx: 0,
		ny: 1,
		nz: 0
	};
	const inv = 1 / len;
	return {
		d: len - radius,
		nx: x * inv,
		ny: y * inv,
		nz: z * inv
	};
}
/** Exact Euclidean signed distance and analytical unit normal for a horizontal 3D torus in the XZ plane (central hole along Y axis). */
function evalSdfTorusXZ(x, y, z, majorRadius, tubeRadius) {
	const rXZ = Math.hypot(x, z);
	const cx = rXZ > 1e-8 ? x / rXZ : 1;
	const cz = rXZ > 1e-8 ? z / rXZ : 0;
	const qx = rXZ - majorRadius;
	const qy = y;
	const qLen = Math.hypot(qx, qy);
	if (qLen < 1e-8) return {
		d: -tubeRadius,
		nx: cx,
		ny: 0,
		nz: cz
	};
	const invQ = 1 / qLen;
	const radialN = qx * invQ;
	return {
		d: qLen - tubeRadius,
		nx: radialN * cx,
		ny: qy * invQ,
		nz: radialN * cz
	};
}
function wrapAngleRad(a, b) {
	let d = (a - b + Math.PI) % (Math.PI * 2);
	if (d < 0) d += Math.PI * 2;
	return d - Math.PI;
}
/** Smoothly deformable horizontal 3D torus with local elastic indentation groove around azimuthal angle `pinchPhi`. */
function evalSdfDeformedTorusXZ(x, y, z, majorRadius, tubeRadius, pinchPhi, pinchDepth, pinchWidth = .14) {
	if (pinchDepth <= 1e-6) return evalSdfTorusXZ(x, y, z, majorRadius, tubeRadius);
	const scalar = (px, py, pz) => {
		const dPhi = wrapAngleRad(Math.atan2(pz, px), pinchPhi);
		const groove = pinchDepth * Math.exp(-(dPhi * dPhi) / Math.max(pinchWidth * pinchWidth, 1e-5));
		const qx = Math.hypot(px, pz) - majorRadius;
		return Math.hypot(qx, py) - (tubeRadius - groove);
	};
	return finiteDifferenceSdfSample(scalar, x, y, z);
}
/** Lift any scalar 3D SDF `(x, y, z) => d` into a `ManifoldSdfSample` using a symmetric 4-point tetrahedral gradient stencil. */
function finiteDifferenceSdfSample(scalarSdf, x, y, z, eps = .001) {
	const d = scalarSdf(x, y, z);
	const d0 = scalarSdf(x + eps, y - eps, z - eps);
	const d1 = scalarSdf(x - eps, y - eps, z + eps);
	const d2 = scalarSdf(x - eps, y + eps, z - eps);
	const d3 = scalarSdf(x + eps, y + eps, z + eps);
	const gx = d0 - d1 - d2 + d3;
	const gy = -d0 - d1 + d2 + d3;
	const gz = -d0 + d1 - d2 + d3;
	const gLen = Math.hypot(gx, gy, gz);
	if (gLen < 1e-10) return {
		d,
		nx: 0,
		ny: 1,
		nz: 0
	};
	const inv = 1 / gLen;
	return {
		d,
		nx: gx * inv,
		ny: gy * inv,
		nz: gz * inv
	};
}
/**
* Create a deterministic, first-principles 3D XPBD soft-rope solver with unilateral
* Signed Distance Field contact (`φ(x) >= r`) and static/kinetic Coulomb friction cone.
*/
function createXpbdRopeSolver3D(options) {
	const maxNodes = Math.max(3, Math.min(65, Math.round(options.maxNodes ?? 65)));
	const ropeRadius = Math.max(.001, options.ropeRadius ?? .046);
	const contactDist = ropeRadius + Math.max(0, options.contactMargin ?? .004);
	const linearDensity = Math.max(.001, options.linearDensity ?? .35);
	const maxRopeLength = Math.max(.1, options.maxRopeLength ?? 10);
	const gravity = options.gravity ?? [
		0,
		-2.4,
		0
	];
	const manifoldGravity = options.manifoldGravity ?? 0;
	const stretchCompliance = Math.max(0, options.stretchCompliance ?? 15e-6);
	const bendCompliance = Math.max(0, options.bendCompliance ?? .18);
	const defaultMuS = Math.max(0, options.staticFriction ?? .42);
	const defaultMuK = Math.max(0, options.kineticFriction ?? .14);
	const airDrag = Math.max(0, options.airDrag ?? 1.6);
	const floorY = options.floorY;
	const substeps = Math.max(1, Math.round(options.substeps ?? 24));
	const iterations = Math.max(1, Math.round(options.iterations ?? 8));
	const pos = new Float32Array(maxNodes * 3);
	const prevSubPos = new Float32Array(maxNodes * 3);
	const vel = new Float32Array(maxNodes * 3);
	const matS = new Float32Array(maxNodes);
	const lambdaStretch = new Float32Array(maxNodes);
	const lambdaBend = new Float32Array(maxNodes);
	const normalImpulse = new Float32Array(maxNodes);
	let prevStart = [
		options.initialStart[0],
		options.initialStart[1],
		options.initialStart[2]
	];
	let prevEnd = [
		options.initialEnd[0],
		options.initialEnd[1],
		options.initialEnd[2]
	];
	let activeCount = 2;
	for (let i = 0; i < maxNodes; i++) {
		const u = i / (maxNodes - 1);
		pos[i * 3] = prevStart[0] + (prevEnd[0] - prevStart[0]) * u;
		pos[i * 3 + 1] = prevStart[1] + (prevEnd[1] - prevStart[1]) * u;
		pos[i * 3 + 2] = prevStart[2] + (prevEnd[2] - prevStart[2]) * u;
		matS[i] = u * maxRopeLength;
	}
	let lastTelemetry = {
		activeNodes: activeCount,
		activeSegments: activeCount - 1,
		restLength: Math.hypot(prevEnd[0] - prevStart[0], prevEnd[1] - prevStart[1], prevEnd[2] - prevStart[2]),
		actualLength: 0,
		meanTensionN: 0,
		maxTensionN: 0,
		stretchStrain: 0,
		normalImpulseSum: 0,
		contactCentroid: [
			0,
			0,
			0
		]
	};
	const gpuGlobalBound = /* @__PURE__ */ new Float32Array(4);
	const gpuGroupBounds = /* @__PURE__ */ new Float32Array(32);
	const gpuNodes = /* @__PURE__ */ new Float32Array(272);
	function step(input) {
		const dtFrame = Math.max(1e-5, Math.min(.1, input.dtSec));
		const targetActive = Math.max(2, Math.min(maxNodes, Math.round(input.activeNodes ?? maxNodes)));
		const pinStart = input.pinStart ?? true;
		const pinEnd = input.pinEnd ?? true;
		const muS = input.staticFriction ?? defaultMuS;
		const muK = input.kineticFriction ?? defaultMuK;
		const timeSec = input.timeSec ?? 0;
		if (targetActive > activeCount) {
			const tailIdx = (activeCount - 1) * 3;
			const tx = pos[tailIdx];
			const ty = pos[tailIdx + 1];
			const tz = pos[tailIdx + 2];
			const spanNew = targetActive - activeCount;
			for (let j = activeCount; j < targetActive; j++) {
				const alpha = (j - (activeCount - 1)) / spanNew;
				const j3 = j * 3;
				pos[j3] = tx + (input.endAnchor[0] - tx) * alpha;
				pos[j3 + 1] = ty + (input.endAnchor[1] - ty) * alpha;
				pos[j3 + 2] = tz + (input.endAnchor[2] - tz) * alpha;
				vel[j3] = (input.endAnchor[0] - prevEnd[0]) / dtFrame;
				vel[j3 + 1] = (input.endAnchor[1] - prevEnd[1]) / dtFrame;
				vel[j3 + 2] = (input.endAnchor[2] - prevEnd[2]) / dtFrame;
			}
			activeCount = targetActive;
		} else if (targetActive < activeCount) activeCount = targetActive;
		const segCount = activeCount - 1;
		const freeLen = Math.max(.001, input.freeLength);
		const segRestLen = freeLen / segCount;
		const invMassInterior = 1 / Math.max(1e-4, linearDensity * (maxRopeLength / (maxNodes - 1)));
		const hSub = dtFrame / substeps;
		const hSubSq = hSub * hSub;
		const alphaTildeStretch = stretchCompliance / hSubSq;
		const alphaTildeCompress = 40 / hSubSq;
		const alphaTildeBend = bendCompliance / hSubSq;
		const dragFactor = Math.exp(-airDrag * hSub);
		let stepTensionSum = 0;
		let stepTensionMax = 0;
		let stepNormalImpulseSum = 0;
		let contactWx = 0;
		let contactWy = 0;
		let contactWz = 0;
		for (let sub = 0; sub < substeps; sub++) {
			const frac = (sub + 1) / substeps;
			const sx = prevStart[0] + (input.startAnchor[0] - prevStart[0]) * frac;
			const sy = prevStart[1] + (input.startAnchor[1] - prevStart[1]) * frac;
			const sz = prevStart[2] + (input.startAnchor[2] - prevStart[2]) * frac;
			const ex = prevEnd[0] + (input.endAnchor[0] - prevEnd[0]) * frac;
			const ey = prevEnd[1] + (input.endAnchor[1] - prevEnd[1]) * frac;
			const ez = prevEnd[2] + (input.endAnchor[2] - prevEnd[2]) * frac;
			const manifold = input.manifold;
			const tSub = timeSec + frac * dtFrame;
			for (let i = 0; i < activeCount; i++) {
				const i3 = i * 3;
				prevSubPos[i3] = pos[i3];
				prevSubPos[i3 + 1] = pos[i3 + 1];
				prevSubPos[i3 + 2] = pos[i3 + 2];
				normalImpulse[i] = 0;
				lambdaStretch[i] = 0;
				lambdaBend[i] = 0;
				if (i === 0 && pinStart || i === activeCount - 1 && pinEnd) continue;
				let ax = gravity[0];
				let ay = gravity[1];
				let az = gravity[2];
				if (manifold && manifoldGravity !== 0) {
					const gSample = manifold(pos[i3], pos[i3 + 1], pos[i3 + 2], tSub);
					ax -= manifoldGravity * gSample.nx;
					ay -= manifoldGravity * gSample.ny;
					az -= manifoldGravity * gSample.nz;
				}
				const vx = (vel[i3] + ax * hSub) * dragFactor;
				const vy = (vel[i3 + 1] + ay * hSub) * dragFactor;
				const vz = (vel[i3 + 2] + az * hSub) * dragFactor;
				vel[i3] = vx;
				vel[i3 + 1] = vy;
				vel[i3 + 2] = vz;
				pos[i3] += vx * hSub;
				pos[i3 + 1] += vy * hSub;
				pos[i3 + 2] += vz * hSub;
			}
			if (pinStart) {
				pos[0] = sx;
				pos[1] = sy;
				pos[2] = sz;
			}
			if (pinEnd) {
				const e3 = (activeCount - 1) * 3;
				pos[e3] = ex;
				pos[e3 + 1] = ey;
				pos[e3 + 2] = ez;
			}
			for (let iter = 0; iter < iterations; iter++) {
				const forward = (iter & 1) === 0;
				for (let stepIdx = 0; stepIdx < segCount; stepIdx++) {
					const i = forward ? stepIdx : segCount - 1 - stepIdx;
					const j = i + 1;
					const w0 = i === 0 && pinStart ? 0 : invMassInterior;
					const w1 = j === activeCount - 1 && pinEnd ? 0 : invMassInterior;
					const wSum = w0 + w1;
					if (wSum <= 0) continue;
					const i3 = i * 3;
					const j3 = j * 3;
					const dx = pos[j3] - pos[i3];
					const dy = pos[j3 + 1] - pos[i3 + 1];
					const dz = pos[j3 + 2] - pos[i3 + 2];
					const len = Math.hypot(dx, dy, dz);
					if (len < 1e-9) continue;
					if (len > segRestLen) {
						const dLambda = (-(len - segRestLen) - alphaTildeStretch * lambdaStretch[i]) / (wSum + alphaTildeStretch);
						lambdaStretch[i] += dLambda;
						const scale = dLambda / len;
						pos[i3] -= w0 * dx * scale;
						pos[i3 + 1] -= w0 * dy * scale;
						pos[i3 + 2] -= w0 * dz * scale;
						pos[j3] += w1 * dx * scale;
						pos[j3 + 1] += w1 * dy * scale;
						pos[j3 + 2] += w1 * dz * scale;
					} else if (len < segRestLen * .62) {
						const scale = (len - segRestLen * .62) / (wSum + alphaTildeCompress) / len;
						pos[i3] += w0 * dx * scale;
						pos[i3 + 1] += w0 * dy * scale;
						pos[i3 + 2] += w0 * dz * scale;
						pos[j3] -= w1 * dx * scale;
						pos[j3 + 1] -= w1 * dy * scale;
						pos[j3 + 2] -= w1 * dz * scale;
					}
				}
				for (let i = 1; i < activeCount - 1; i++) {
					const wPrev = i - 1 === 0 && pinStart ? 0 : invMassInterior;
					const wMid = invMassInterior;
					const wNext = i + 1 === activeCount - 1 && pinEnd ? 0 : invMassInterior;
					const p3 = (i - 1) * 3;
					const m3 = i * 3;
					const n3 = (i + 1) * 3;
					const bx = pos[m3] - .5 * (pos[p3] + pos[n3]);
					const by = pos[m3 + 1] - .5 * (pos[p3 + 1] + pos[n3 + 1]);
					const bz = pos[m3 + 2] - .5 * (pos[p3 + 2] + pos[n3 + 2]);
					const bLen = Math.hypot(bx, by, bz);
					if (bLen < 1e-8) continue;
					const wEff = wMid + .25 * (wPrev + wNext);
					const dLambda = (-bLen - alphaTildeBend * lambdaBend[i]) / (wEff + alphaTildeBend);
					lambdaBend[i] += dLambda;
					const s = dLambda / bLen;
					pos[m3] += wMid * bx * s;
					pos[m3 + 1] += wMid * by * s;
					pos[m3 + 2] += wMid * bz * s;
					pos[p3] -= .5 * wPrev * bx * s;
					pos[p3 + 1] -= .5 * wPrev * by * s;
					pos[p3 + 2] -= .5 * wPrev * bz * s;
					pos[n3] -= .5 * wNext * bx * s;
					pos[n3 + 1] -= .5 * wNext * by * s;
					pos[n3 + 2] -= .5 * wNext * bz * s;
				}
				if (manifold || floorY !== void 0) {
					for (let i = 0; i < activeCount; i++) {
						if (i === 0 && pinStart || i === activeCount - 1 && pinEnd) continue;
						const i3 = i * 3;
						if (manifold) {
							const s = manifold(pos[i3], pos[i3 + 1], pos[i3 + 2], tSub);
							if (s.d < contactDist) {
								const pen = contactDist - s.d;
								pos[i3] += s.nx * pen;
								pos[i3 + 1] += s.ny * pen;
								pos[i3 + 2] += s.nz * pen;
								normalImpulse[i] += pen;
								const dispX = pos[i3] - prevSubPos[i3];
								const dispY = pos[i3 + 1] - prevSubPos[i3 + 1];
								const dispZ = pos[i3 + 2] - prevSubPos[i3 + 2];
								const vn = dispX * s.nx + dispY * s.ny + dispZ * s.nz;
								const tx = dispX - vn * s.nx;
								const ty = dispY - vn * s.ny;
								const tz = dispZ - vn * s.nz;
								const slip = Math.hypot(tx, ty, tz);
								if (slip > 1e-9) {
									const pN = normalImpulse[i];
									if (slip <= muS * pN) {
										pos[i3] -= tx;
										pos[i3 + 1] -= ty;
										pos[i3 + 2] -= tz;
									} else {
										const reduce = Math.min(1, muK * pN / slip);
										pos[i3] -= tx * reduce;
										pos[i3 + 1] -= ty * reduce;
										pos[i3 + 2] -= tz * reduce;
									}
								}
							}
						}
						if (floorY !== void 0 && pos[i3 + 1] < floorY + contactDist) {
							const penF = floorY + contactDist - pos[i3 + 1];
							pos[i3 + 1] += penF;
							const dxF = pos[i3] - prevSubPos[i3];
							const dzF = pos[i3 + 2] - prevSubPos[i3 + 2];
							const slipF = Math.hypot(dxF, dzF);
							if (slipF > 1e-9) {
								const redF = slipF <= muS * penF ? 1 : Math.min(1, muK * penF / slipF);
								pos[i3] -= dxF * redF;
								pos[i3 + 2] -= dzF * redF;
							}
						}
					}
					if (manifold) for (let sIdx = 0; sIdx < segCount; sIdx++) {
						const i3 = sIdx * 3;
						const j3 = (sIdx + 1) * 3;
						if (Math.hypot(pos[j3] - pos[i3], pos[j3 + 1] - pos[i3 + 1], pos[j3 + 2] - pos[i3 + 2]) <= ropeRadius * 2.2) continue;
						const ms = manifold(.5 * (pos[i3] + pos[j3]), .5 * (pos[i3 + 1] + pos[j3 + 1]), .5 * (pos[i3 + 2] + pos[j3 + 2]), tSub);
						if (ms.d < contactDist) {
							const penM = contactDist - ms.d;
							const free0 = !(sIdx === 0 && pinStart);
							const free1 = !(sIdx + 1 === activeCount - 1 && pinEnd);
							if (free0 && free1) {
								pos[i3] += ms.nx * penM;
								pos[i3 + 1] += ms.ny * penM;
								pos[i3 + 2] += ms.nz * penM;
								pos[j3] += ms.nx * penM;
								pos[j3 + 1] += ms.ny * penM;
								pos[j3 + 2] += ms.nz * penM;
							} else if (free0) {
								pos[i3] += ms.nx * penM * 1.8;
								pos[i3 + 1] += ms.ny * penM * 1.8;
								pos[i3 + 2] += ms.nz * penM * 1.8;
							} else if (free1) {
								pos[j3] += ms.nx * penM * 1.8;
								pos[j3 + 1] += ms.ny * penM * 1.8;
								pos[j3 + 2] += ms.nz * penM * 1.8;
							}
						}
					}
				}
			}
			const invH = 1 / hSub;
			for (let i = 0; i < activeCount; i++) {
				const i3 = i * 3;
				vel[i3] = (pos[i3] - prevSubPos[i3]) * invH;
				vel[i3 + 1] = (pos[i3 + 1] - prevSubPos[i3 + 1]) * invH;
				vel[i3 + 2] = (pos[i3 + 2] - prevSubPos[i3 + 2]) * invH;
			}
			if (sub === substeps - 1) {
				for (let i = 0; i < segCount; i++) {
					const tN = Math.abs(lambdaStretch[i]) / hSubSq;
					stepTensionSum += tN;
					if (tN > stepTensionMax) stepTensionMax = tN;
				}
				for (let i = 0; i < activeCount; i++) {
					const pN = normalImpulse[i];
					if (pN > 0) {
						stepNormalImpulseSum += pN;
						contactWx += pos[i * 3] * pN;
						contactWy += pos[i * 3 + 1] * pN;
						contactWz += pos[i * 3 + 2] * pN;
					}
				}
			}
		}
		prevStart = [
			input.startAnchor[0],
			input.startAnchor[1],
			input.startAnchor[2]
		];
		prevEnd = [
			input.endAnchor[0],
			input.endAnchor[1],
			input.endAnchor[2]
		];
		let actualLen = 0;
		matS[0] = 0;
		for (let i = 0; i < segCount; i++) {
			const i3 = i * 3;
			const j3 = (i + 1) * 3;
			const d = Math.hypot(pos[j3] - pos[i3], pos[j3 + 1] - pos[i3 + 1], pos[j3 + 2] - pos[i3 + 2]);
			actualLen += d;
			matS[i + 1] = (i + 1) / segCount * freeLen;
		}
		for (let i = activeCount; i < maxNodes; i++) {
			const e3 = (activeCount - 1) * 3;
			pos[i * 3] = pos[e3];
			pos[i * 3 + 1] = pos[e3 + 1];
			pos[i * 3 + 2] = pos[e3 + 2];
			matS[i] = freeLen;
		}
		const centroid = stepNormalImpulseSum > 1e-8 ? [
			contactWx / stepNormalImpulseSum,
			contactWy / stepNormalImpulseSum,
			contactWz / stepNormalImpulseSum
		] : [
			pos[0],
			pos[1],
			pos[2]
		];
		lastTelemetry = {
			activeNodes: activeCount,
			activeSegments: segCount,
			restLength: freeLen,
			actualLength: actualLen,
			meanTensionN: segCount > 0 ? stepTensionSum / segCount : 0,
			maxTensionN: stepTensionMax,
			stretchStrain: Math.max(0, (actualLen - freeLen) / Math.max(freeLen, .001)),
			normalImpulseSum: stepNormalImpulseSum,
			contactCentroid: centroid
		};
		return lastTelemetry;
	}
	function packGpuData(packOpts) {
		const segCount = Math.max(0, activeCount - 1);
		gpuGlobalBound.fill(0);
		gpuGroupBounds.fill(0);
		gpuNodes.fill(0);
		if (segCount <= 0) return {
			segmentCount: 0,
			ropeRadius,
			normalizedTension: 0,
			coilAmount: packOpts?.coilAmount ?? 0,
			globalBound: gpuGlobalBound,
			groupBounds: gpuGroupBounds,
			nodes: gpuNodes
		};
		let minX = 1e400;
		let minY = 1e400;
		let minZ = 1e400;
		let maxX = -1e400;
		let maxY = -1e400;
		let maxZ = -1e400;
		for (let i = 0; i < activeCount; i++) {
			const x = pos[i * 3];
			const y = pos[i * 3 + 1];
			const z = pos[i * 3 + 2];
			gpuNodes[i * 4] = x;
			gpuNodes[i * 4 + 1] = y;
			gpuNodes[i * 4 + 2] = z;
			gpuNodes[i * 4 + 3] = matS[i];
			if (x < minX) minX = x;
			if (y < minY) minY = y;
			if (z < minZ) minZ = z;
			if (x > maxX) maxX = x;
			if (y > maxY) maxY = y;
			if (z > maxZ) maxZ = z;
		}
		const gcx = .5 * (minX + maxX);
		const gcy = .5 * (minY + maxY);
		const gcz = .5 * (minZ + maxZ);
		let maxGlobalDist = 0;
		for (let i = 0; i < activeCount; i++) {
			const d = Math.hypot(pos[i * 3] - gcx, pos[i * 3 + 1] - gcy, pos[i * 3 + 2] - gcz);
			if (d > maxGlobalDist) maxGlobalDist = d;
		}
		gpuGlobalBound[0] = gcx;
		gpuGlobalBound[1] = gcy;
		gpuGlobalBound[2] = gcz;
		gpuGlobalBound[3] = maxGlobalDist + ropeRadius + .28;
		for (let g = 0; g < SDF3D_ROPE_GROUP_COUNT; g++) {
			const sStart = g * SDF3D_ROPE_GROUP_SIZE;
			if (sStart >= segCount) {
				gpuGroupBounds[g * 4 + 3] = -1;
				continue;
			}
			const nEnd = Math.min(activeCount - 1, sStart + SDF3D_ROPE_GROUP_SIZE);
			let bMinX = 1e400;
			let bMinY = 1e400;
			let bMinZ = 1e400;
			let bMaxX = -1e400;
			let bMaxY = -1e400;
			let bMaxZ = -1e400;
			for (let n = sStart; n <= nEnd; n++) {
				const x = pos[n * 3];
				const y = pos[n * 3 + 1];
				const z = pos[n * 3 + 2];
				if (x < bMinX) bMinX = x;
				if (y < bMinY) bMinY = y;
				if (z < bMinZ) bMinZ = z;
				if (x > bMaxX) bMaxX = x;
				if (y > bMaxY) bMaxY = y;
				if (z > bMaxZ) bMaxZ = z;
			}
			const cx = .5 * (bMinX + bMaxX);
			const cy = .5 * (bMinY + bMaxY);
			const cz = .5 * (bMinZ + bMaxZ);
			let rMax = 0;
			for (let n = sStart; n <= nEnd; n++) {
				const d = Math.hypot(pos[n * 3] - cx, pos[n * 3 + 1] - cy, pos[n * 3 + 2] - cz);
				if (d > rMax) rMax = d;
			}
			gpuGroupBounds[g * 4] = cx;
			gpuGroupBounds[g * 4 + 1] = cy;
			gpuGroupBounds[g * 4 + 2] = cz;
			gpuGroupBounds[g * 4 + 3] = rMax + ropeRadius + .04;
		}
		const normT = packOpts?.normalizedTension ?? Math.max(0, Math.min(1, lastTelemetry.meanTensionN / 35));
		return {
			segmentCount: segCount,
			ropeRadius,
			normalizedTension: normT,
			coilAmount: packOpts?.coilAmount ?? 0,
			globalBound: gpuGlobalBound,
			groupBounds: gpuGroupBounds,
			nodes: gpuNodes
		};
	}
	return {
		maxNodes,
		ropeRadius,
		positions: pos,
		velocities: vel,
		materialS: matS,
		step,
		getTelemetry: () => lastTelemetry,
		packGpuData
	};
}
const WGSL_SDF3D_STDLIB = `
const PI: f32 = 3.14159265359;
const TAU: f32 = 6.28318530718;

struct SdfHit {
  d: f32,
  matId: u32,
};

struct RopeRayHit {
  hit: bool,
  t: f32,
  pos: vec3<f32>,
  normal: vec3<f32>,
  tangent: vec3<f32>,
  sMat: f32,
  minDist: f32,
};

fn smin(a: f32, b: f32, k: f32) -> f32 {
  let h = clamp(0.5 + 0.5 * (b - a) / max(k, 1e-5), 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

fn sdSphere(p: vec3<f32>, r: f32) -> f32 {
  return length(p) - r;
}

fn sdCapsule(p: vec3<f32>, a: vec3<f32>, b: vec3<f32>, r: f32) -> f32 {
  let pa = p - a;
  let ba = b - a;
  let h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
  return length(pa - ba * h) - r;
}

fn sdRoundBox(p: vec3<f32>, b: vec3<f32>, r: f32) -> f32 {
  let q = abs(p) - b;
  return length(max(q, vec3<f32>(0.0))) + min(max(q.x, max(q.y, q.z)), 0.0) - r;
}

fn sdTorusXZ(p: vec3<f32>, majorR: f32, tubeR: f32) -> f32 {
  let q = vec2<f32>(length(p.xz) - majorR, p.y);
  return length(q) - tubeR;
}

fn wrapAngleDiff(a: f32, b: f32) -> f32 {
  var d = (a - b + PI) % TAU;
  if (d < 0.0) { d = d + TAU; }
  return d - PI;
}

fn sdDeformedTorusXZ(
  p: vec3<f32>,
  majorR: f32,
  tubeR: f32,
  collarPhi: f32,
  indentDepth: f32,
  indentWidth: f32,
) -> f32 {
  let phi = atan2(p.z, p.x);
  let dPhi = wrapAngleDiff(phi, collarPhi);
  let groove = indentDepth * exp(-(dPhi * dPhi) / max(indentWidth * indentWidth, 1e-4));
  let q = vec2<f32>(length(p.xz) - majorR, p.y);
  return length(q) - (tubeR - groove);
}

fn sdSphericalArcLoop(
  p: vec3<f32>,
  orbitR: f32,
  ropeR: f32,
  cDir: vec3<f32>,
  u1: vec3<f32>,
  u2: vec3<f32>,
  halfSpan: f32,
  maxPsi: f32,
) -> f32 {
  if (halfSpan < 0.004 || maxPsi < 0.004) {
    return 1e5;
  }
  let cosH = cos(halfSpan);
  let sinH = sin(halfSpan);
  let a = dot(p, u1);
  let b = dot(p, u2);
  var psiStar = atan2(b, a);
  if (psiStar < 0.0) { psiStar = psiStar + TAU; }

  var qBest: vec3<f32>;
  if (psiStar <= maxPsi) {
    let dirBest = cDir * cosH + (u1 * cos(psiStar) + u2 * sin(psiStar)) * sinH;
    qBest = dirBest * orbitR;
  } else {
    let q0 = (cDir * cosH + u1 * sinH) * orbitR;
    let qEnd = (cDir * cosH + (u1 * cos(maxPsi) + u2 * sin(maxPsi)) * sinH) * orbitR;
    let d0 = length(p - q0);
    let d1 = length(p - qEnd);
    qBest = select(qEnd, q0, d0 < d1);
  }
  return length(p - qBest) - ropeR;
}

fn rayHitsSphere(ro: vec3<f32>, rd: vec3<f32>, center: vec3<f32>, radius: f32) -> bool {
  if (radius <= 0.0) { return false; }
  let oc = ro - center;
  let b = dot(oc, rd);
  let c = dot(oc, oc) - radius * radius;
  if (c <= 0.0) { return true; }
  if (b > 0.0) { return false; }
  return (b * b - c) >= 0.0;
}

fn raySphereInterval(ro: vec3<f32>, rd: vec3<f32>, center: vec3<f32>, radius: f32) -> vec2<f32> {
  let oc = ro - center;
  let b = dot(oc, rd);
  let c = dot(oc, oc) - radius * radius;
  let disc = b * b - c;
  if (disc < 0.0) {
    return vec2<f32>(1e5, -1e5);
  }
  let s = sqrt(disc);
  return vec2<f32>(-b - s, -b + s);
}

fn ropeNodeTangent(idx: i32, nodeCount: i32) -> vec3<f32> {
  let i0 = max(0, idx - 1);
  let i1 = min(nodeCount - 1, idx + 1);
  let d = u.ropeNodes[i1].xyz - u.ropeNodes[i0].xyz;
  let l = length(d);
  if (l < 1e-6) { return vec3<f32>(0.0, 1.0, 0.0); }
  return d / l;
}

// Closed-form 2-level BVH + analytical ray-capsule intersection for the 64-segment XPBD soft rope
fn traceSoftRopeBvh(ro: vec3<f32>, rd: vec3<f32>, maxT: f32) -> RopeRayHit {
  let segCount = i32(u.ropeMeta.x + 0.5);
  let r = u.ropeMeta.y;
  var empty = RopeRayHit(false, 1e5, vec3<f32>(0.0), vec3<f32>(0.0, 1.0, 0.0), vec3<f32>(1.0, 0.0, 0.0), 0.0, 1e5);
  if (segCount <= 0 || r <= 0.0) {
    return empty;
  }

  if (!rayHitsSphere(ro, rd, u.ropeBound.xyz, u.ropeBound.w)) {
    return empty;
  }

  var bestT: f32 = maxT;
  var bestSeg: i32 = -1;
  var bestH: f32 = 0.0;
  var minDist: f32 = 1e5;

  for (var g: i32 = 0; g < 8; g = g + 1) {
    let gb = u.ropeGroups[g];
    if (gb.w <= 0.0) { continue; }
    // Expanded radius (+0.16) preserves continuous optical glow evaluation near group boundaries
    if (!rayHitsSphere(ro, rd, gb.xyz, gb.w + 0.16)) { continue; }

    let sStart = g * 8;
    let sEnd = min(segCount, sStart + 8);
    for (var s: i32 = sStart; s < sEnd; s = s + 1) {
      let a = u.ropeNodes[s].xyz;
      let b = u.ropeNodes[s + 1].xyz;
      let ba = b - a;
      let oa = ro - a;
      let baba = dot(ba, ba);
      let bard = dot(ba, rd);
      let baoa = dot(ba, oa);
      let rdoa = dot(rd, oa);
      let oaoa = dot(oa, oa);

      // Exact closest ray-to-segment distance for optical bloom
      let denom = max(baba - bard * bard, 1e-6);
      let uClamped = clamp((bard * rdoa - baoa) / denom, 0.0, 1.0);
      let tClosest = max(0.0, uClamped * bard - rdoa);
      let uRef = select(0.0, clamp((tClosest * bard + baoa) / baba, 0.0, 1.0), baba > 1e-7);
      let dVec = (oa + rd * tClosest) - ba * uRef;
      minDist = min(minDist, max(0.0, length(dVec) - r));

      // 1. Analytical cylinder body root
      let aQuad = baba - bard * bard;
      if (aQuad > 1e-7 && baba > 1e-7) {
        let bQuad = baba * rdoa - baoa * bard;
        let cQuad = baba * oaoa - baoa * baoa - r * r * baba;
        let hDisc = bQuad * bQuad - aQuad * cQuad;
        if (hDisc >= 0.0) {
          let tCyl = (-bQuad - sqrt(hDisc)) / aQuad;
          let yProj = baoa + tCyl * bard;
          if (yProj > 0.0 && yProj < baba && tCyl > 0.001 && tCyl < bestT) {
            bestT = tCyl;
            bestSeg = s;
            bestH = yProj / baba;
          }
        }
      }

      // 2. Analytical hemispherical endcaps at a and b (guarantees C1 seamless union across all bends!)
      let cCapA = oaoa - r * r;
      let dCapA = rdoa * rdoa - cCapA;
      if (dCapA >= 0.0) {
        let tA = -rdoa - sqrt(dCapA);
        if (tA > 0.001 && tA < bestT) {
          bestT = tA;
          bestSeg = s;
          bestH = 0.0;
        }
      }

      let ob = ro - b;
      let rdob = dot(rd, ob);
      let cCapB = dot(ob, ob) - r * r;
      let dCapB = rdob * rdob - cCapB;
      if (dCapB >= 0.0) {
        let tB = -rdob - sqrt(dCapB);
        if (tB > 0.001 && tB < bestT) {
          bestT = tB;
          bestSeg = s;
          bestH = 1.0;
        }
      }
    }
  }

  empty.minDist = minDist;
  if (bestSeg < 0) {
    return empty;
  }

  let aHit = u.ropeNodes[bestSeg].xyz;
  let bHit = u.ropeNodes[bestSeg + 1].xyz;
  let pHit = ro + rd * bestT;
  let spine = mix(aHit, bHit, bestH);
  let nOut = normalize(pHit - spine);
  let sMat = mix(u.ropeNodes[bestSeg].w, u.ropeNodes[bestSeg + 1].w, bestH);
  let nodeCount = segCount + 1;
  let t0 = ropeNodeTangent(bestSeg, nodeCount);
  let t1 = ropeNodeTangent(bestSeg + 1, nodeCount);
  let tang = normalize(mix(t0, t1, bestH));

  return RopeRayHit(true, bestT, pHit, nOut, tang, sMat, 0.0);
}

// Fast BVH point-to-rope distance for soft contact ambient occlusion on crystal / floor surfaces
fn evalSoftRopePointDist(p: vec3<f32>, maxRadius: f32) -> f32 {
  let segCount = i32(u.ropeMeta.x + 0.5);
  let r = u.ropeMeta.y;
  if (segCount <= 0) { return 1e5; }
  if (length(p - u.ropeBound.xyz) > u.ropeBound.w + maxRadius) { return 1e5; }

  var best: f32 = 1e5;
  for (var g: i32 = 0; g < 8; g = g + 1) {
    let gb = u.ropeGroups[g];
    if (gb.w <= 0.0) { continue; }
    if (length(p - gb.xyz) > gb.w + maxRadius) { continue; }
    let sStart = g * 8;
    let sEnd = min(segCount, sStart + 8);
    for (var s: i32 = sStart; s < sEnd; s = s + 1) {
      best = min(best, sdCapsule(p, u.ropeNodes[s].xyz, u.ropeNodes[s + 1].xyz, r));
    }
  }
  return best;
}

// Tactile 3-ply twisted braided cord shader anchored to physical rope material coordinate sMat
fn shadeBraidedSoftRope(
  hit: RopeRayHit,
  rd: vec3<f32>,
  surfUpRef: vec3<f32>,
  keyDir: vec3<f32>,
  fillDir: vec3<f32>,
  tension: f32,
) -> vec3<f32> {
  let tang = hit.tangent;
  var refUp = surfUpRef - tang * dot(surfUpRef, tang);
  if (length(refUp) < 1e-4) {
    refUp = vec3<f32>(0.0, 1.0, 0.0) - tang * tang.y;
  }
  let b1 = normalize(refUp);
  let b2 = cross(tang, b1);

  let nGeom = hit.normal;
  let alpha = atan2(dot(nGeom, b2), dot(nGeom, b1));
  // 3-ply helical twist locked to material coordinate sMat -> twists visibly travel into hands during tugging!
  let plyPhase = 3.0 * alpha + hit.sMat * 34.0;
  let plyWave = cos(plyPhase);
  let plyDeriv = -sin(plyPhase);
  let fineFiber = sin(18.0 * alpha - hit.sMat * 90.0) * 0.05;

  let radialTangent = -sin(alpha) * b1 + cos(alpha) * b2;
  let nBraid = normalize(
    nGeom + radialTangent * (plyDeriv * 0.24 + fineFiber) - tang * (plyDeriv * 0.16)
  );
  let grooveAO = 0.68 + 0.32 * (0.5 + 0.5 * plyWave);

  let warmHempGold = vec3<f32>(0.96, 0.72, 0.20);
  let strainCoral = vec3<f32>(1.0, 0.22, 0.30);
  let baseCol = mix(warmHempGold, strainCoral, clamp(tension, 0.0, 1.0)) * grooveAO;
  let glow = mix(vec3<f32>(0.26, 0.14, 0.02), vec3<f32>(0.68, 0.08, 0.14), clamp(tension, 0.0, 1.0));

  let v = -rd;
  let ndl = max(dot(nBraid, keyDir), 0.0);
  let fill = max(dot(nBraid, fillDir), 0.0);
  let wrap = max(0.0, (dot(nBraid, keyDir) + 0.4) / 1.4);
  let hVec = normalize(keyDir + v);
  // Soft woven silk/cotton sheen rather than metallic plastic highlight
  let spec = pow(max(dot(nBraid, hVec), 0.0), 26.0) * 0.36 * grooveAO;
  let rim = pow(1.0 - max(dot(nGeom, v), 0.0), 2.8) * 0.28;

  return baseCol * (0.22 + 0.86 * ndl + 0.28 * fill + 0.18 * wrap)
       + vec3<f32>(1.0, 0.95, 0.85) * spec
       + mix(warmHempGold, vec3<f32>(1.0, 0.85, 0.65), 0.5) * rim
       + glow;
}

// Canonical locked 3D toy mascot ("Astro-Sprout") with full two-handed rope-heaving pose
fn evalAstroSprout(
  pWorld: vec3<f32>,
  origin: vec3<f32>,
  right: vec3<f32>,
  up: vec3<f32>,
  fwd: vec3<f32>,
  scaleVal: f32,
  walkPhase: f32,
  pulling: f32,
  hop: f32,
) -> SdfHit {
  let rel = (pWorld - origin) / scaleVal;
  let lp = vec3<f32>(dot(rel, right), dot(rel, up), dot(rel, fwd));

  let bound = length(lp - vec3<f32>(0.0, 0.32, 0.0)) - 0.62;
  if (bound > 0.15) {
    return SdfHit(bound * scaleVal, 0u);
  }

  let pullClamped = clamp(pulling, 0.0, 1.0);
  // Strong Pixar backward brace during heave strokes!
  let leanZ = -0.15 * pullClamped;
  let bobY = abs(sin(walkPhase)) * 0.024 * (1.0 - pullClamped * 0.8) + hop * 0.12 - 0.02 * pullClamped;
  let q = lp - vec3<f32>(0.0, bobY, 0.0);

  let swing = sin(walkPhase) * 0.06 * (1.0 - pullClamped);

  // Torso tilts backward when heaving; both mittens converge in front on the exact rope grip point!
  let hipPos = vec3<f32>(0.0, 0.13, leanZ * 0.45);
  let shoulderPos = vec3<f32>(0.0, 0.25, leanZ);
  let dTorso = sdCapsule(q, hipPos, shoulderPos, 0.132);

  let handGripZ = 0.22 - 0.14 * pullClamped;
  let handL = select(
    vec3<f32>(-0.18, 0.17, swing),
    vec3<f32>(-0.036, 0.19, handGripZ),
    pullClamped > 0.08,
  );
  let handR = select(
    vec3<f32>(0.18, 0.17, -swing),
    vec3<f32>(0.036, 0.19, handGripZ),
    pullClamped > 0.08,
  );
  let dArmL = sdCapsule(q, shoulderPos + vec3<f32>(-0.125, -0.01, 0.0), handL, 0.040);
  let dArmR = sdCapsule(q, shoulderPos + vec3<f32>(0.125, -0.01, 0.0), handR, 0.040);
  let dSuit = smin(dTorso, min(dArmL, dArmR), 0.024);

  // Porcelain white helmet + backpack + wide braced boots
  let headPos = vec3<f32>(0.0, 0.42, leanZ * 1.15);
  let dHelmet = sdSphere((q - headPos) * vec3<f32>(0.94, 1.02, 0.98), 0.178);
  let dPack = sdRoundBox(q - (shoulderPos + vec3<f32>(0.0, -0.02, -0.125)), vec3<f32>(0.074, 0.074, 0.042), 0.024);
  let bootBraceZ = 0.085 * pullClamped;
  let bootSpreadX = 0.072 + 0.018 * pullClamped;
  let dBootL = sdCapsule(
    q,
    vec3<f32>(-bootSpreadX, 0.04, -swing + bootBraceZ),
    vec3<f32>(-bootSpreadX * 0.9, 0.10, -swing * 0.5 + bootBraceZ * 0.5),
    0.046,
  );
  let dBootR = sdCapsule(
    q,
    vec3<f32>(bootSpreadX, 0.04, swing + bootBraceZ),
    vec3<f32>(bootSpreadX * 0.9, 0.10, swing * 0.5 + bootBraceZ * 0.5),
    0.046,
  );
  let dWhite = min(min(dHelmet, dPack), min(dBootL, dBootR));

  // Glossy dark visor + glowing eyes + top sprout bulb
  let dVisor = sdSphere((q - (headPos + vec3<f32>(0.0, -0.005, 0.115))) * vec3<f32>(0.95, 1.32, 1.65), 0.132);
  let dEyeL = sdSphere(q - (headPos + vec3<f32>(-0.052, -0.005, 0.192)), 0.021);
  let dEyeR = sdSphere(q - (headPos + vec3<f32>(0.052, -0.005, 0.192)), 0.021);
  let dStem = sdCapsule(q, headPos + vec3<f32>(0.0, 0.16, 0.0), headPos + vec3<f32>(0.0, 0.23, -0.02 * pullClamped), 0.013);
  let dBulb = sdSphere(q - (headPos + vec3<f32>(0.0, 0.25, -0.02 * pullClamped)), 0.035);
  let dGlow = min(min(dEyeL, dEyeR), smin(dStem, dBulb, 0.015));

  var best = SdfHit(dSuit, 1u);
  if (dWhite < best.d) { best = SdfHit(dWhite, 2u); }
  if (dVisor < best.d) { best = SdfHit(dVisor, 3u); }
  if (dGlow < best.d) { best = SdfHit(dGlow, 4u); }
  best.d = best.d * scaleVal;
  return best;
}

fn evalBeaconStake(pWorld: vec3<f32>, basePos: vec3<f32>, upDir: vec3<f32>, scaleVal: f32) -> SdfHit {
  let topPos = basePos + upDir * (0.30 * scaleVal);
  let dPost = sdCapsule(pWorld, basePos, topPos, 0.034 * scaleVal);
  let dOrb = sdSphere(pWorld - (basePos + upDir * (0.33 * scaleVal)), 0.058 * scaleVal);
  return SdfHit(smin(dPost, dOrb, 0.02 * scaleVal), 5u);
}

fn acesFilm(x: vec3<f32>) -> vec3<f32> {
  let a = 2.51;
  let b = 0.03;
  let c = 2.43;
  let d = 0.59;
  let e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), vec3<f32>(0.0), vec3<f32>(1.0));
}
`;
async function createWebGpuSdfRenderer(options) {
	const width = Math.max(16, Math.round(options.width ?? 1280));
	const height = Math.max(16, Math.round(options.height ?? 720));
	let ownedHandle = null;
	let device = options.device ?? null;
	let format = options.format ?? "rgba8unorm";
	let backend = "custom-device";
	if (!device) {
		const { requestHeadlessWebGpu } = await import("./webgpu-headless-CWvTpQV6.js").then((n) => n.i);
		ownedHandle = await requestHeadlessWebGpu(options.gpu);
		if (!ownedHandle) throw new Error("createWebGpuSdfRenderer: no WebGPU device available (install wgpu-native, Dawn webgpu, or pass a browser GPUDevice).");
		device = ownedHandle.device;
		format = ownedHandle.format;
		backend = ownedHandle.backend;
	}
	const fullWgsl = `
struct Uniforms {
  frame: vec4<f32>,
  p0: vec4<f32>,
  p1: vec4<f32>,
  p2: vec4<f32>,
  p3: vec4<f32>,
  ropeMeta: vec4<f32>,
  ropeBound: vec4<f32>,
  ropeGroups: array<vec4<f32>, 8>,
  ropeNodes: array<vec4<f32>, 68>,
};
@group(0) @binding(0) var<uniform> u: Uniforms;

${WGSL_SDF3D_STDLIB}

${options.fragmentBodyWgsl}

@vertex
fn vsMain(@builtin(vertex_index) vid: u32) -> @builtin(position) vec4<f32> {
  var pos = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>( 3.0, -1.0),
    vec2<f32>(-1.0,  3.0),
  );
  return vec4<f32>(pos[vid], 0.0, 1.0);
}

@fragment
fn fsMain(@builtin(position) fragPos: vec4<f32>) -> @location(0) vec4<f32> {
  return renderPixel(fragPos.xy);
}
`;
	const uniformByteSize = SDF3D_UNIFORM_FLOATS * 4;
	const shaderModule = device.createShaderModule({ code: fullWgsl });
	const uniformBuffer = device.createBuffer({
		size: uniformByteSize,
		usage: 72
	});
	const indexBuffer = device.createBuffer({
		size: 8,
		usage: 24
	});
	device.queue.writeBuffer(indexBuffer, 0, new Uint16Array([
		0,
		1,
		2,
		0
	]));
	const bindGroupLayout = device.createBindGroupLayout({ entries: [{
		binding: 0,
		visibility: GPUShaderStage_FRAGMENT,
		buffer: { type: "uniform" }
	}] });
	const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [bindGroupLayout] });
	const pipeline = device.createRenderPipeline({
		layout: pipelineLayout,
		vertex: {
			module: shaderModule,
			entryPoint: "vsMain"
		},
		fragment: {
			module: shaderModule,
			entryPoint: "fsMain",
			targets: [{ format }]
		},
		primitive: { topology: "triangle-list" }
	});
	const bindGroup = device.createBindGroup({
		layout: bindGroupLayout,
		entries: [{
			binding: 0,
			resource: { buffer: uniformBuffer }
		}]
	});
	const targetTex = device.createTexture({
		size: [
			width,
			height,
			1
		],
		format,
		usage: 17
	});
	const targetView = targetTex.createView();
	const bytesPerRow = width * 4 + 255 & -256;
	const stagingSize = bytesPerRow * height;
	const stagingBuf = device.createBuffer({
		size: stagingSize,
		usage: 9
	});
	const stagingRaw = new Uint8Array(stagingSize);
	const uniformF32 = new Float32Array(SDF3D_UNIFORM_FLOATS);
	async function renderFrameAsync(state, out) {
		uniformF32.fill(0);
		uniformF32[0] = width;
		uniformF32[1] = height;
		uniformF32[2] = state.timeSec;
		uniformF32[3] = state.durationSec;
		const p = state.params ?? [];
		for (let i = 0; i < Math.min(16, p.length); i++) uniformF32[4 + i] = p[i];
		if (state.rope && state.rope.segmentCount > 0) {
			uniformF32[20] = state.rope.segmentCount;
			uniformF32[21] = state.rope.ropeRadius;
			uniformF32[22] = state.rope.normalizedTension;
			uniformF32[23] = state.rope.coilAmount;
			uniformF32.set(state.rope.globalBound, 24);
			uniformF32.set(state.rope.groupBounds, 28);
			uniformF32.set(state.rope.nodes, 60);
		}
		device.queue.writeBuffer(uniformBuffer, 0, uniformF32);
		const enc = device.createCommandEncoder();
		const pass = enc.beginRenderPass({ colorAttachments: [{
			view: targetView,
			loadOp: "clear",
			storeOp: "store",
			clearValue: {
				r: 0,
				g: 0,
				b: 0,
				a: 1
			}
		}] });
		pass.setPipeline(pipeline);
		pass.setBindGroup(0, bindGroup);
		pass.setIndexBuffer(indexBuffer, "uint16");
		pass.drawIndexed(3, 1, 0, 0, 0);
		pass.end();
		enc.copyTextureToBuffer({ texture: targetTex }, {
			buffer: stagingBuf,
			offset: 0,
			bytesPerRow,
			rowsPerImage: height
		}, [
			width,
			height,
			1
		]);
		device.queue.submit([enc.finish()]);
		const totalOut = width * height * 4;
		const dst = out && out.byteLength >= totalOut ? out : new Uint8Array(totalOut);
		if (typeof device._readBufferSync === "function") {
			if (bytesPerRow === width * 4 && format !== "bgra8unorm") {
				device._readBufferSync(stagingBuf, dst, totalOut);
				return dst;
			}
			device._readBufferSync(stagingBuf, stagingRaw, stagingSize);
		} else {
			await stagingBuf.mapAsync(GPUMapMode_READ, 0, stagingSize);
			try {
				stagingRaw.set(new Uint8Array(stagingBuf.getMappedRange(0, stagingSize)));
			} finally {
				stagingBuf.unmap();
			}
		}
		const rowBytes = width * 4;
		const isBgra = format === "bgra8unorm";
		for (let y = 0; y < height; y++) {
			const sOff = y * bytesPerRow;
			const dOff = y * rowBytes;
			if (!isBgra) dst.set(stagingRaw.subarray(sOff, sOff + rowBytes), dOff);
			else for (let x = 0; x < rowBytes; x += 4) {
				dst[dOff + x] = stagingRaw[sOff + x + 2];
				dst[dOff + x + 1] = stagingRaw[sOff + x + 1];
				dst[dOff + x + 2] = stagingRaw[sOff + x];
				dst[dOff + x + 3] = stagingRaw[sOff + x + 3];
			}
		}
		return dst;
	}
	return {
		width,
		height,
		backend,
		renderFrameAsync,
		destroy() {
			try {
				stagingBuf.destroy?.();
			} catch {}
			try {
				targetTex.destroy?.();
			} catch {}
			try {
				indexBuffer.destroy?.();
			} catch {}
			try {
				uniformBuffer.destroy?.();
			} catch {}
			ownedHandle?.destroy();
		}
	};
}
/**
* Stream deterministic native WebGPU 3D SDF frames directly into `ffmpeg` (`H.264 +faststart`)
* on Bun / Node.js with zero temporary PNG files and zero browser process.
*/
async function renderSdfSceneToMp4(options) {
	const [cp, fs, path] = await Promise.all([
		dynamicImportSdf3d("node:child_process"),
		dynamicImportSdf3d("node:fs"),
		dynamicImportSdf3d("node:path")
	]);
	const fps = options.fps ?? 60;
	const dtSec = 1 / fps;
	const totalFrames = Math.max(1, Math.round(options.durationSec * fps));
	const ffmpegBin = options.ffmpegPath ?? "ffmpeg";
	const outAbs = path.resolve(options.outputPath);
	fs.mkdirSync(path.dirname(outAbs), { recursive: true });
	const { width, height } = options.renderer;
	const frameBuf = new Uint8Array(width * height * 4);
	await new Promise((resolve, reject) => {
		const ff = cp.spawn(ffmpegBin, [
			"-y",
			"-f",
			"rawvideo",
			"-pix_fmt",
			"rgba",
			"-s",
			`${width}x${height}`,
			"-r",
			String(fps),
			"-i",
			"pipe:0",
			"-c:v",
			"libx264",
			"-preset",
			"fast",
			"-crf",
			String(options.crf ?? 18),
			"-pix_fmt",
			"yuv420p",
			"-movflags",
			"+faststart",
			outAbs
		], { stdio: [
			"pipe",
			"ignore",
			"pipe"
		] });
		let stderrTxt = "";
		ff.stderr.on("data", (d) => {
			stderrTxt += d.toString();
		});
		ff.on("error", reject);
		ff.on("close", (code) => {
			if (code === 0) resolve();
			else reject(/* @__PURE__ */ new Error(`ffmpeg exited ${code}: ${stderrTxt.slice(-300)}`));
		});
		(async () => {
			for (let f = 0; f < totalFrames; f++) {
				const tSec = f * dtSec;
				const built = options.buildFrame ? options.buildFrame(tSec, f, dtSec) : { params: options.buildParams ? options.buildParams(tSec, f) : void 0 };
				await options.renderer.renderFrameAsync({
					timeSec: tSec,
					durationSec: options.durationSec,
					params: built.params,
					rope: built.rope
				}, frameBuf);
				if (!ff.stdin.write(frameBuf)) await new Promise((r) => ff.stdin.once("drain", r));
			}
			ff.stdin.end();
		})().catch((err) => {
			ff.kill("SIGKILL");
			reject(err);
		});
	});
	return {
		totalFrames,
		outputPath: outAbs
	};
}
export { SDF3D_MAX_ROPE_NODES, SDF3D_MAX_ROPE_SEGMENTS, WGSL_SDF3D_STDLIB, createWebGpuSdfRenderer, createXpbdRopeSolver3D, evalSdfDeformedTorusXZ, evalSdfSphere, evalSdfTorusXZ, finiteDifferenceSdfSample, renderSdfSceneToMp4 };
