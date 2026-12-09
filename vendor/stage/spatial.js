// src/spatial.ts
const clampCell = (v, hi) => !(v > 0) ? 0 : v > hi ? hi : v;
/** Allocate plain, structuredClone-friendly TypedArray buffers for a uniform spatial hash. */
function createSpatialHashBuffers(opts) {
	const cellSize = Math.max(1e-6, opts.cellSize);
	const cols = Math.max(1, Math.ceil(opts.width / cellSize));
	const rows = Math.max(1, Math.ceil(opts.height / cellSize));
	const nCells = cols * rows;
	const maxItems = Math.max(1, Math.floor(opts.maxItems));
	return {
		cols,
		rows,
		cellSize,
		originX: opts.originX ?? 0,
		originY: opts.originY ?? 0,
		cellStart: new Int32Array(nCells + 1),
		cellItems: new Int32Array(maxItems),
		cellOf: new Int32Array(maxItems),
		cursor: new Int32Array(nCells)
	};
}
/**
* Rebuild a CSR uniform spatial hash in O(count + cols * rows) with zero heap allocations.
* Preserves deterministic ascending-index order inside each cell.
*/
function rebuildSpatialHash(cellStart, cellItems, cellOf, cursor, xs, ys, count, cellSize, cols, rows, originX = 0, originY = 0) {
	const nCells = cols * rows;
	cellStart.fill(0, 0, nCells + 1);
	const n = Math.max(0, Math.min(count | 0, cellItems.length, cellOf.length));
	const maxX = cols - 1;
	const maxY = rows - 1;
	for (let i = 0; i < n; i++) {
		const gx = clampCell(Math.floor((xs[i] - originX) / cellSize), maxX);
		const c = clampCell(Math.floor((ys[i] - originY) / cellSize), maxY) * cols + gx;
		cellOf[i] = c;
		cellStart[c + 1]++;
	}
	for (let c = 0; c < nCells; c++) cellStart[c + 1] += cellStart[c];
	cursor.set(cellStart.subarray(0, nCells));
	for (let i = 0; i < n; i++) cellItems[cursor[cellOf[i]]++] = i;
}
/**
* Visit every entity index in the `(2 * cellRadius + 1)^2` cells around `(x, y)`.
* Stops early as soon as `visitor(index)` returns `true`.
*/
function querySpatialNeighborhood(cellStart, cellItems, x, y, cellSize, cols, rows, visitor, cellRadius = 1, originX = 0, originY = 0) {
	const cx = Math.floor((x - originX) / cellSize);
	const cy = Math.floor((y - originY) / cellSize);
	const gy0 = Math.max(0, cy - cellRadius);
	const gy1 = Math.min(rows - 1, cy + cellRadius);
	const gx0 = Math.max(0, cx - cellRadius);
	const gx1 = Math.min(cols - 1, cx + cellRadius);
	for (let gy = gy0; gy <= gy1; gy++) for (let gx = gx0; gx <= gx1; gx++) {
		const c = gy * cols + gx;
		for (let k = cellStart[c], end = cellStart[c + 1]; k < end; k++) if (visitor(cellItems[k])) return;
	}
}
/**
* Visit every entity index within Euclidean `radius` of `(x, y)` using the spatial hash.
* Stops early when `visitor(index, distSq)` returns `true`.
*/
function querySpatialRadius(cellStart, cellItems, xs, ys, x, y, radius, cellSize, cols, rows, visitor, originX = 0, originY = 0) {
	if (!(radius >= 0)) return;
	const r2 = radius * radius;
	const gx0 = Math.max(0, Math.floor((x - radius - originX) / cellSize));
	const gx1 = Math.min(cols - 1, Math.floor((x + radius - originX) / cellSize));
	const gy0 = Math.max(0, Math.floor((y - radius - originY) / cellSize));
	const gy1 = Math.min(rows - 1, Math.floor((y + radius - originY) / cellSize));
	for (let gy = gy0; gy <= gy1; gy++) for (let gx = gx0; gx <= gx1; gx++) {
		const c = gy * cols + gx;
		for (let k = cellStart[c], end = cellStart[c + 1]; k < end; k++) {
			const j = cellItems[k];
			const dx = xs[j] - x;
			const dy = ys[j] - y;
			const q = dx * dx + dy * dy;
			if (q <= r2 && visitor(j, q)) return;
		}
	}
}
/**
* Visit every entity index whose cell overlaps the world-space rectangle `[minX, maxX] x [minY, maxY]`.
* Stops early when `visitor(index)` returns `true`.
*/
function querySpatialRect(cellStart, cellItems, minX, minY, maxX, maxY, cellSize, cols, rows, visitor, originX = 0, originY = 0) {
	const gx0 = Math.max(0, Math.floor((minX - originX) / cellSize));
	const gx1 = Math.min(cols - 1, Math.floor((maxX - originX) / cellSize));
	const gy0 = Math.max(0, Math.floor((minY - originY) / cellSize));
	const gy1 = Math.min(rows - 1, Math.floor((maxY - originY) / cellSize));
	for (let gy = gy0; gy <= gy1; gy++) for (let gx = gx0; gx <= gx1; gx++) {
		const c = gy * cols + gx;
		for (let k = cellStart[c], end = cellStart[c + 1]; k < end; k++) if (visitor(cellItems[k])) return;
	}
}
/**
* Accumulate deterministic pairwise neighbor separation vector for entity `selfIndex` at `(x, y)`
* against all neighbors closer than `minDist` in the surrounding `(2 * cellRadius + 1)^2` cells.
* Writes result into `out` with zero heap allocation.
*/
function accumulateSpatialSeparation(cellStart, cellItems, xs, ys, selfIndex, x, y, minDist, cellSize, cols, rows, out, cellRadius = 1, originX = 0, originY = 0) {
	let sx = 0;
	let sy = 0;
	const r2 = minDist * minDist;
	const cx = Math.floor((x - originX) / cellSize);
	const cy = Math.floor((y - originY) / cellSize);
	const gy0 = Math.max(0, cy - cellRadius);
	const gy1 = Math.min(rows - 1, cy + cellRadius);
	const gx0 = Math.max(0, cx - cellRadius);
	const gx1 = Math.min(cols - 1, cx + cellRadius);
	for (let gy = gy0; gy <= gy1; gy++) for (let gx = gx0; gx <= gx1; gx++) {
		const c = gy * cols + gx;
		for (let k = cellStart[c], end = cellStart[c + 1]; k < end; k++) {
			const j = cellItems[k];
			if (j === selfIndex) continue;
			const dx = x - xs[j];
			const dy = y - ys[j];
			const q = dx * dx + dy * dy;
			if (q < r2 && q > 1e-6) {
				const dd = Math.sqrt(q);
				const f = (minDist - dd) / dd;
				sx += dx * f;
				sy += dy * f;
			}
		}
	}
	out.x = sx;
	out.y = sy;
	return out;
}
/** Ergonomic stateful wrapper over `SpatialHashBuffers` for games, world plugins, and Mods. */
var SpatialHashGrid = class {
	buffers;
	constructor(opts) {
		this.buffers = createSpatialHashBuffers(opts);
	}
	get cols() {
		return this.buffers.cols;
	}
	get rows() {
		return this.buffers.rows;
	}
	get cellSize() {
		return this.buffers.cellSize;
	}
	rebuild(count, xs, ys) {
		const b = this.buffers;
		rebuildSpatialHash(b.cellStart, b.cellItems, b.cellOf, b.cursor, xs, ys, count, b.cellSize, b.cols, b.rows, b.originX, b.originY);
	}
	queryNeighborhood(x, y, visitor, cellRadius = 1) {
		const b = this.buffers;
		querySpatialNeighborhood(b.cellStart, b.cellItems, x, y, b.cellSize, b.cols, b.rows, visitor, cellRadius, b.originX, b.originY);
	}
	queryRadius(x, y, radius, xs, ys, visitor) {
		const b = this.buffers;
		querySpatialRadius(b.cellStart, b.cellItems, xs, ys, x, y, radius, b.cellSize, b.cols, b.rows, visitor, b.originX, b.originY);
	}
	queryRect(minX, minY, maxX, maxY, visitor) {
		const b = this.buffers;
		querySpatialRect(b.cellStart, b.cellItems, minX, minY, maxX, maxY, b.cellSize, b.cols, b.rows, visitor, b.originX, b.originY);
	}
	accumulateSeparation(selfIndex, x, y, minDist, xs, ys, out, cellRadius = 1) {
		const b = this.buffers;
		return accumulateSpatialSeparation(b.cellStart, b.cellItems, xs, ys, selfIndex, x, y, minDist, b.cellSize, b.cols, b.rows, out, cellRadius, b.originX, b.originY);
	}
};
export { SpatialHashGrid, accumulateSpatialSeparation, createSpatialHashBuffers, querySpatialNeighborhood, querySpatialRadius, querySpatialRect, rebuildSpatialHash };
