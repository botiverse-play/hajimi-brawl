// src/hit.ts
const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => v < lo ? lo : v > hi ? hi : v;
/**
* Continuous swept-circle intersection: returns the earliest fraction `t in [0, 1]` along the
* segment from `(ax, ay)` by `(sx, sy)` where a point touches circle `(cx, cy, radius)`
* (use `radius = moverRadius + targetRadius` for two circles). Returns `0` if already overlapping
* at the start, or `-1` if there is no contact. Prevents high-speed projectiles from tunneling.
*/
function sweptCircleHit(ax, ay, sx, sy, cx, cy, radius) {
	const fx = ax - cx;
	const fy = ay - cy;
	const c = fx * fx + fy * fy - radius * radius;
	if (c < 0) return 0;
	const a = sx * sx + sy * sy;
	if (a < 1e-9) return -1;
	const bq = fx * sx + fy * sy;
	if (bq >= 0) return -1;
	const disc = bq * bq - a * c;
	if (disc < 0) return -1;
	const t = (-bq - Math.sqrt(disc)) / a;
	return t <= 1 ? t : -1;
}
/**
* First contact fraction `f in [0, 1]` of a rotating radial melee blade (length `reach`, sweeping
* from `startAngle` across `arcSpan` in direction `dir` = `1` CW or `-1` CCW) against target circle
* `(targetX, targetY, targetRadius)`. Returns `-1` when missed, `0` when already overlapping at
* `startAngle` or within `closeSq` of the origin.
*/
function arcSweepFirstContact(originX, originY, reach, startAngle, arcSpan, dir, closeSq, targetX, targetY, targetRadius) {
	const dx = targetX - originX;
	const dy = targetY - originY;
	const q = dx * dx + dy * dy;
	if (!(reach > 0) || !(targetRadius >= 0)) return q < closeSq ? 0 : -1;
	const dist = Math.sqrt(q);
	if (dist >= reach + targetRadius) return -1;
	if (q < closeSq || dist <= targetRadius) return 0;
	const halfAngle = dist * dist - targetRadius * targetRadius <= reach * reach ? Math.asin(Math.min(1, targetRadius / dist)) : Math.acos(clamp((dist * dist + reach * reach - targetRadius * targetRadius) / (2 * dist * reach), -1, 1));
	let u = (Math.atan2(dy, dx) - startAngle) * dir;
	u -= Math.floor(u / TAU) * TAU;
	if (u >= TAU - halfAngle) return 0;
	if (!(arcSpan > 0)) return u <= halfAngle ? 0 : -1;
	if (u > arcSpan + halfAngle) return -1;
	return Math.max(0, Math.min(1, (u - halfAngle) / arcSpan));
}
/**
* True if target circle `(targetX, targetY, targetRadius)` intersects an angular melee slice
* `[startAngle, startAngle + dir * sliceWidth]` of radius `reach` around `(originX, originY)`
* (or lies inside `closeSq` close-range tolerance).
*/
function arcSweepTouches(originX, originY, reach, startAngle, sliceWidth, dir, closeSq, targetX, targetY, targetRadius) {
	const dx = targetX - originX;
	const dy = targetY - originY;
	const q = dx * dx + dy * dy;
	if (!(reach > 0) || !(targetRadius >= 0)) return q < closeSq;
	const maxReach = reach + targetRadius;
	if (q >= maxReach * maxReach) return false;
	const dist = Math.sqrt(q);
	if (q < closeSq || dist <= targetRadius) return true;
	const halfAngle = dist * dist - targetRadius * targetRadius <= reach * reach ? Math.asin(Math.min(1, targetRadius / dist)) : Math.acos(clamp((dist * dist + reach * reach - targetRadius * targetRadius) / (2 * dist * reach), -1, 1));
	let u = (Math.atan2(dy, dx) - startAngle) * dir;
	u -= Math.floor(u / TAU) * TAU;
	return u <= sliceWidth + halfAngle || u >= TAU - halfAngle;
}
/** True when two circles overlap (strictly closer than `ar + br`). */
function circleOverlapsCircle(ax, ay, ar, bx, by, br) {
	const dx = ax - bx;
	const dy = ay - by;
	const r = ar + br;
	return dx * dx + dy * dy < r * r;
}
/** True when two axis-aligned bounding boxes strictly overlap. */
function aabbOverlapsAabb(ax0, ay0, ax1, ay1, bx0, by0, bx1, by1) {
	return ax0 < bx1 && ax1 > bx0 && ay0 < by1 && ay1 > by0;
}
/** True when circle `(cx, cy, radius)` intersects AABB `[x0, x1] x [y0, y1]`. */
function circleOverlapsAabb(cx, cy, radius, x0, y0, x1, y1) {
	const nx = clamp(cx, x0, x1);
	const ny = clamp(cy, y0, y1);
	const dx = cx - nx;
	const dy = cy - ny;
	return dx * dx + dy * dy < radius * radius;
}
/** Squared distance from point `(px, py)` to line segment `(ax, ay) -> (bx, by)`. */
function pointToSegmentDistSq(px, py, ax, ay, bx, by) {
	const vx = bx - ax;
	const vy = by - ay;
	const lenSq = vx * vx + vy * vy;
	if (lenSq < 1e-12) {
		const dx = px - ax;
		const dy = py - ay;
		return dx * dx + dy * dy;
	}
	const t = clamp(((px - ax) * vx + (py - ay) * vy) / lenSq, 0, 1);
	const cx = ax + vx * t;
	const cy = ay + vy * t;
	const dx = px - cx;
	const dy = py - cy;
	return dx * dx + dy * dy;
}
/** True when line segment `(ax, ay) -> (bx, by)` intersects circle `(cx, cy, radius)`. */
function segmentHitsCircle(ax, ay, bx, by, cx, cy, radius) {
	return pointToSegmentDistSq(cx, cy, ax, ay, bx, by) < radius * radius;
}
/** True when capsule `(ax, ay) -> (bx, by)` with radius `capsuleRadius` hits circle `(cx, cy, targetRadius)`. */
function capsuleHitsCircle(ax, ay, bx, by, capsuleRadius, cx, cy, targetRadius) {
	const r = capsuleRadius + targetRadius;
	return pointToSegmentDistSq(cx, cy, ax, ay, bx, by) < r * r;
}
/**
* Push a circle `(pos.x, pos.y, radius)` out of static circle obstacles and optionally clamp inside `bounds`.
* Uses `Math.sqrt` deterministically so client prediction and server DO agree to the bit.
*/
function resolveCircleObstacles(pos, radius, obstacles, bounds, candidateIndices) {
	const n = candidateIndices ? candidateIndices.length : obstacles.length;
	for (let j = 0; j < n; j++) {
		const k = obstacles[candidateIndices ? candidateIndices[j] : j];
		if (!k) continue;
		const minR = k.r + radius;
		const dx = pos.x - k.x;
		const dy = pos.y - k.y;
		const d2 = dx * dx + dy * dy;
		if (d2 >= minR * minR) continue;
		const d = Math.sqrt(d2);
		if (d < 1e-6) {
			pos.x = k.x + minR;
			continue;
		}
		pos.x = k.x + dx / d * minR;
		pos.y = k.y + dy / d * minR;
	}
	if (bounds) {
		pos.x = clamp(pos.x, bounds.minX + radius, bounds.maxX - radius);
		pos.y = clamp(pos.y, bounds.minY + radius, bounds.maxY - radius);
	}
}
/**
* Push circle `(pos.x, pos.y, radius)` smoothly out of axis-aligned obstacle `[x0, x1] x [y0, y1]`.
* Returns `true` if a penetration was resolved.
*/
function resolveCircleAabb(pos, radius, x0, y0, x1, y1) {
	const nx = clamp(pos.x, x0, x1);
	const ny = clamp(pos.y, y0, y1);
	const dx = pos.x - nx;
	const dy = pos.y - ny;
	const d2 = dx * dx + dy * dy;
	if (d2 >= radius * radius) return false;
	if (d2 > 1e-12) {
		const d = Math.sqrt(d2);
		const push = radius - d;
		pos.x += dx / d * push;
		pos.y += dy / d * push;
		return true;
	}
	const dl = pos.x - x0;
	const dr = x1 - pos.x;
	const dt = pos.y - y0;
	const db = y1 - pos.y;
	const m = Math.min(dl, dr, dt, db);
	if (m === dl) pos.x = x0 - radius;
	else if (m === dr) pos.x = x1 + radius;
	else if (m === dt) pos.y = y0 - radius;
	else pos.y = y1 + radius;
	return true;
}
/** Exponential per-tick knockback decay factor (`exp(-dt / tau)`). */
function knockbackDecay(dt, tau = .07) {
	return Math.exp(-dt / Math.max(1e-6, tau));
}
/** Initial velocity (units/s) whose exponentially-decayed discrete steps sum to `distance`. */
function knockbackInitialSpeed(distance, dt, decay) {
	return distance * (1 - decay) / Math.max(1e-6, dt);
}
/** Advance knockback velocity one tick in-place and snap tiny residuals below `stopSq` to zero. */
function stepKnockback(vel, decay, stopSq = 4) {
	vel.x *= decay;
	vel.y *= decay;
	if (vel.x * vel.x + vel.y * vel.y < stopSq) {
		vel.x = 0;
		vel.y = 0;
		return false;
	}
	return true;
}
export { aabbOverlapsAabb, arcSweepFirstContact, arcSweepTouches, capsuleHitsCircle, circleOverlapsAabb, circleOverlapsCircle, knockbackDecay, knockbackInitialSpeed, pointToSegmentDistSq, resolveCircleAabb, resolveCircleObstacles, segmentHitsCircle, stepKnockback, sweptCircleHit };
