// Math on screen points. Nothing here knows about Leaflet or the map.

export interface XY {
	x: number;
	y: number;
}

/** Distance from `p` to the straight line between `a` and `b`. */
export function segmentDistance(p: XY, a: XY, b: XY): number {
	const dx = b.x - a.x, dy = b.y - a.y;
	const length2 = dx * dx + dy * dy;
	const t = length2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length2)) : 0;
	return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

/** Distance from `p` to the nearest edge. `closed` adds the edge from the last point of each part to its first. */
export function edgeDistance(p: XY, parts: XY[][], closed: boolean): number {
	let best = Infinity;
	for (const part of parts) {
		if (part.length === 1) { best = Math.min(best, Math.hypot(p.x - part[0].x, p.y - part[0].y)); }
		for (let i = closed ? 0 : 1; i < part.length; i++) {
			best = Math.min(best, segmentDistance(p, part[(i || part.length) - 1], part[i]));
		}
	}
	return best;
}

/**
 * Whether `p` is inside the rings. A ring inside another one is a hole, and so is the place where a ring overlaps itself.
 * With SVG's fill rule `nonzero`, that place is inside.
 */
export function isInside(p: XY, rings: XY[][], isNonzero = false): boolean {
	let crossings = 0, turns = 0;
	for (const ring of rings) {
		for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
			const a = ring[i], b = ring[j];
			if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) {
				crossings++;
				turns += a.y > b.y ? 1 : -1;
			}
		}
	}
	return isNonzero ? turns !== 0 : crossings % 2 === 1;
}

/** The width and the height of some lines or rings together. */
export function extentOf(parts: XY[][]): XY {
	let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
	for (const part of parts) {
		for (const {x, y} of part) {
			left = Math.min(left, x);
			right = Math.max(right, x);
			top = Math.min(top, y);
			bottom = Math.max(bottom, y);
		}
	}
	return {x: right - left, y: bottom - top};
}

/**
 * Whether the edges at one point cross or touch any other edge. `closed` adds the edge from the last point of each part
 * to its first.
 */
export function crosses(parts: XY[][], part: number, index: number, closed: boolean): boolean {
	const own = parts[part], last = own.length - 1, at = own[index];
	const neighbors = [index ? index - 1 : last, index < last ? index + 1 : 0];
	return neighbors.some((n, i) => (closed || (i ? index < last : index > 0)) && parts.some((other, k) => other.some((b, j) => {
		if (!j && !closed) { return false; }
		const before = j ? j - 1 : other.length - 1, a = other[before]; // this edge goes from a to b
		if (k === part) {
			// edges next to each other always share a point, but they can also lie on each other
			const isAt = j === index || before === index, isNeighbor = j === n || before === n;
			if (isAt && isNeighbor) { return false; }
			if (isAt) { return folds(at, own[n], j === index ? a : b); }
			if (isNeighbor) { return folds(own[n], at, j === n ? a : b); }
		}
		return meets(at, own[n], a, b);
	})));
}

/** On which side of the line from `a` to `b` a point is: 1, -1, or 0 if it's on the line. */
function side(a: XY, b: XY, p: XY): number {
	return Math.sign((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x));
}

/** Whether the edges from `p` to `a` and to `b` lie on each other. */
function folds(p: XY, a: XY, b: XY): boolean {
	return !side(p, a, b) && (a.x - p.x) * (b.x - p.x) + (a.y - p.y) * (b.y - p.y) > 0;
}

/** Whether the edges from `a` to `b` and from `c` to `d` cross or touch. */
function meets(a: XY, b: XY, c: XY, d: XY): boolean {
	const [e, f, g, h] = [side(a, b, c), side(a, b, d), side(c, d, a), side(c, d, b)];
	if (e || f || g || h) { return e !== f && g !== h; }
	// all on one line
	const overlap = (m: number, n: number, o: number, p: number) =>
		Math.max(m, n) >= Math.min(o, p) && Math.max(o, p) >= Math.min(m, n);
	return overlap(a.x, b.x, c.x, d.x) && overlap(a.y, b.y, c.y, d.y);
}

/** Squares around the area, for points that are less than one gap outside it. */
const MARGIN = 2;

/**
 * Picks which points to show so that none are closer than `gap` pixels, and finds the shown point nearest to the
 * pointer. Points added first win, and points further than one gap outside the given size are left out.
 */
export class Declutter<T extends XY> {
	readonly shown: T[] = [];
	/** The size of the squares that sort the points by place. Two points in the same one are closer than `gap`. */
	private readonly side: number;
	private readonly columns: number;
	private readonly rows: number;
	/** For each square, the position in `shown` of the point in it, plus one. */
	private readonly squares: Int32Array;

	constructor(private readonly gap: number, size: XY) {
		this.side = gap / Math.SQRT2;
		this.columns = Math.ceil(size.x / this.side) + 2 * MARGIN;
		this.rows = Math.ceil(size.y / this.side) + 2 * MARGIN;
		this.squares = new Int32Array(this.columns * this.rows);
	}

	add(point: T): boolean {
		const column = Math.floor(point.x / this.side) + MARGIN, row = Math.floor(point.y / this.side) + MARGIN;
		if (!(column >= 0 && row >= 0 && column < this.columns && row < this.rows)) { return false; }
		const square = row * this.columns + column;
		if (this.squares[square] || this.nearest(point, this.gap)) { return false; }
		this.squares[square] = this.shown.push(point);
		return true;
	}

	/** The nearest shown point less than `reach` pixels away. `handicap` makes a point count as further away. */
	nearest(p: XY, reach: number, handicap?: (point: T) => number): T | undefined {
		const {side, columns, rows, squares, shown} = this;
		const column = Math.floor(p.x / side) + MARGIN, row = Math.floor(p.y / side) + MARGIN, r = Math.ceil(reach / side);
		let best: T | undefined, bestDistance = Infinity;
		for (let y = Math.max(0, row - r); y <= Math.min(rows - 1, row + r); y++) {
			for (let x = Math.max(0, column - r); x <= Math.min(columns - 1, column + r); x++) {
				const i = squares[y * columns + x];
				if (!i) { continue; }
				const q = shown[i - 1], distance = Math.hypot(q.x - p.x, q.y - p.y);
				if (distance >= reach) { continue; }
				const counted = distance + (handicap?.(q) ?? 0);
				if (counted < bestDistance) { best = q; bestDistance = counted; }
			}
		}
		return best;
	}
}
