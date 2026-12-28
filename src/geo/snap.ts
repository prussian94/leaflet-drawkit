// Finds what a point can snap to. Like `screen.ts`, this knows nothing about Leaflet or the map.
import type {XY} from './screen.ts';

/** A straight line through a place. `x` and `y` are its direction, and together one pixel long. */
export interface Guide {
	from: XY;
	x: number;
	y: number;
}

/** Where a point snaps to, and why. */
export interface Hit<T> extends XY {
	/** The corner that's there. */
	item?: T;
	/** The guides that it's on. */
	guides: Guide[];
}

/** Which corners and edges belong to one shape: the first ones, and where they end. */
export interface Range {
	corners: [number, number];
	edges: [number, number];
}

/** Edges have a middle to snap to if they're at least this long, in pixels. */
const MIN_EDGE = 32;
/** So many corners around the pointer have guides through them. */
const AROUND = 10;
/** Guides that meet at a smaller angle than this have no clear crossing. It's the sine of the angle. */
const FLAT = 0.2;

const distance = (a: XY, b: XY) => Math.hypot(a.x - b.x, a.y - b.y);

/** The guide from one place to another, or nothing if they're the same. */
export function guideTo(from: XY, to: XY): Guide | undefined {
	const length = distance(from, to);
	return length ? {from, x: (to.x - from.x) / length, y: (to.y - from.y) / length} : undefined;
}

/** The place on a guide that's closest to a point. */
export function onGuide(p: XY, {from, x, y}: Guide): XY {
	const along = (p.x - from.x) * x + (p.y - from.y) * y;
	return {x: from.x + along * x, y: from.y + along * y};
}

/** Where two guides meet, unless they're almost parallel. */
export function crossing(a: Guide, b: Guide): XY | undefined {
	const sine = a.x * b.y - a.y * b.x;
	if (Math.abs(sine) < FLAT) { return undefined; }
	const along = ((b.from.x - a.from.x) * b.y - (b.from.y - a.from.y) * b.x) / sine;
	return {x: a.from.x + along * a.x, y: a.from.y + along * a.y};
}

/**
 * The corners and edges of a drawing. They're in plain lists of numbers, so that looking at each one of them is fast
 * enough, also with many thousands.
 */
export class Targets<T> {
	/** `x` and `y` of each corner. */
	private readonly corners: number[] = [];
	private readonly items: T[] = [];
	/** `x` and `y` of both ends of each edge. */
	private readonly edges: number[] = [];
	/** Whether it has a middle to snap to. */
	private readonly middles: boolean[] = [];

	/** How many there are. */
	get count(): {corners: number; edges: number} { return {corners: this.items.length, edges: this.middles.length}; }

	addCorner({x, y}: XY, item: T): void {
		this.corners.push(x, y);
		this.items.push(item);
	}

	addEdge(a: XY, b: XY, hasMiddle: boolean): void {
		this.edges.push(a.x, a.y, b.x, b.y);
		this.middles.push(hasMiddle);
	}

	/** Calls `fn` for each corner, except for those of one shape. */
	private eachCorner(without: Range | undefined, fn: (x: number, y: number, i: number) => void): void {
		const {corners, items: {length}} = this, [start, end] = without?.corners ?? [0, 0];
		for (let i = start ? 0 : end; i < length; i = i + 1 === start ? end : i + 1) { fn(corners[2 * i], corners[2 * i + 1], i); }
	}

	/** The closest corner that's not further away than `reach`. */
	corner(p: XY, reach: number, without?: Range): Hit<T> | undefined {
		let best = -1, least = reach * reach;
		this.eachCorner(without, (x, y, i) => {
			const d = (x - p.x) ** 2 + (y - p.y) ** 2;
			if (d <= least) { best = i; least = d; }
		});
		return best < 0 ? undefined : {x: this.corners[2 * best], y: this.corners[2 * best + 1], item: this.items[best], guides: []};
	}

	/** The corners around a point that are on the screen, the closest one first. */
	around(p: XY, [min, max]: [XY, XY], without?: Range): XY[] {
		const found: (XY & {d: number})[] = [];
		this.eachCorner(without, (x, y) => {
			const d = (x - p.x) ** 2 + (y - p.y) ** 2;
			if (found.length === AROUND && d >= found[AROUND - 1].d || x < min.x || y < min.y || x > max.x || y > max.y) { return; }
			let i = Math.min(found.length, AROUND - 1);
			for (; i && found[i - 1].d > d; i--) { found[i] = found[i - 1]; }
			found[i] = {x, y, d};
		});
		return found;
	}

	/** The closest middle of an edge within reach, or else the closest place on one, with the direction of that edge. */
	edge(p: XY, reach: number, without?: Range): {at: XY; line: Guide | null; ends: [XY, XY]} | undefined {
		const {edges, middles, middles: {length}} = this, [start, end] = without?.edges ?? [0, 0];
		let best = -1, bestMiddle = -1, least = reach * reach, leastMiddle = least, share = 0;
		for (let i = start ? 0 : end; i < length; i = i + 1 === start ? end : i + 1) {
			const ax = edges[4 * i], ay = edges[4 * i + 1], dx = edges[4 * i + 2] - ax, dy = edges[4 * i + 3] - ay;
			const length2 = dx * dx + dy * dy, t = length2 ? Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.y - ay) * dy) / length2)) : 0;
			const d = (ax + t * dx - p.x) ** 2 + (ay + t * dy - p.y) ** 2;
			if (d > reach * reach) { continue; }
			if (d <= least) { best = i; least = d; share = t; }
			if (middles[i] && length2 >= MIN_EDGE ** 2) {
				const dm = (ax + dx / 2 - p.x) ** 2 + (ay + dy / 2 - p.y) ** 2;
				if (dm <= leastMiddle) { bestMiddle = i; leastMiddle = dm; }
			}
		}
		const i = bestMiddle < 0 ? best : bestMiddle, t = bestMiddle < 0 ? share : 0.5;
		if (i < 0) { return undefined; }
		const a = {x: edges[4 * i], y: edges[4 * i + 1]}, b = {x: edges[4 * i + 2], y: edges[4 * i + 3]};
		return {
			at: {x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t}, line: bestMiddle < 0 ? guideTo(a, b) ?? null : null, ends: [a, b]
		};
	}
}

/**
 * Where a point goes: to a corner, to the middle of an edge, to an edge, to where two guides meet or to a guide, in this
 * order. `reach` is how far away corners and edges can be, and guides have half of that.
 */
export function snap<T>(p: XY, targets: Targets<T>, guides: Guide[], reach: number, without?: Range): Hit<T> | undefined {
	const corner = targets.corner(p, reach, without);
	if (corner) { return corner; }

	const near = guides.map(guide => ({guide, d: distance(p, onGuide(p, guide))}))
		.filter(({d}) => d <= reach / 2).sort((a, b) => a.d - b.d).map(({guide}) => guide);
	const edge = targets.edge(p, reach, without);
	if (edge) {
		const {at, ends: [a, b], line} = edge;
		for (const guide of line ? near : []) { // a place that's on the edge and on a guide is even better
			const both = line && crossing(guide, line);
			if (both && distance(both, p) <= reach && (both.x - a.x) * (both.x - b.x) + (both.y - a.y) * (both.y - b.y) <= 0) {
				return {...both, guides: [guide]};
			}
		}
		return {...at, guides: []};
	}

	const [first, ...others] = near;
	if (!first) { return undefined; }
	for (const other of others) {
		const both = crossing(first, other);
		if (both && distance(both, p) <= reach) { return {...both, guides: [first, other]}; }
	}
	return {...onGuide(p, first), guides: [first]};
}

/** Whether a line turns at a point, and doesn't only follow a curve there. */
export function isSharp(before: XY, at: XY, after: XY): boolean {
	const a = guideTo(before, at), b = guideTo(at, after);
	return !!a && !!b && a.x * b.x + a.y * b.y < 0.94; // about 20 degrees
}
