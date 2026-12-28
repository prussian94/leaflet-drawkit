// Cuts, joins and splits areas and lines. Like `screen.ts`, this knows nothing about Leaflet or the map.
//
// All of it works the same way. First, every line and ring gets a point wherever it meets another one. Then nothing crosses
// any more, and each edge has one answer to what's on its left and on its right. The edges with the result on one side only
// are its outline, and they're put together to rings.
import {isInside, segmentDistance, type XY} from './screen.ts';

/** Rings, where one inside another is a hole. With `isNonzero`, places where a ring overlaps itself are inside too. */
export interface Area {
	rings: readonly (readonly XY[])[];
	isNonzero?: boolean;
}

/** The outline of a polygon, and then its holes. */
export type Piece = XY[][];

/** A line or a ring on its way through the points where it meets others. */
interface Chain {
	points: XY[];
	closed: boolean;
	/** The area or line that it's a part of. */
	source: number;
}

/** What several chains have in common between two points. */
interface Edge {
	a: XY;
	b: XY;
	/** For each source, how many times it goes from `a` to `b` here, minus the times it goes back. */
	turns: number[];
	/** For each source, how many times it's here. */
	counts: number[];
	/** Whether this is inside of each source, on both sides of the edge. */
	left: boolean[];
	right: boolean[];
}

/** An edge in the direction that has the result on its left. */
interface Way {
	from: XY;
	to: XY;
	edge: Edge;
	angle: number;
}

/** After this many rounds, a few points may still be closer to an edge than they should. That doesn't happen in practice. */
const ROUNDS = 12;

/**
 * Two points become one from a bit further away than a point gets onto an edge. Otherwise, a point next to the end of an edge
 * could be on it, and then the end would be on the edge to that point, and so on.
 */
const MERGE = 1.5;

/** On which side of the line from `a` to `b` a point is. */
const side = (a: XY, b: XY, p: XY) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);

/** The area of a ring. It's less than 0 for one that goes the other way around. */
export function ringArea(ring: readonly XY[]): number {
	let sum = 0, last = ring[ring.length - 1];
	const {x, y} = ring[0]; // small rings far away from zero need that
	for (const p of ring) {
		sum += (last.x - x) * (p.y - y) - (p.x - x) * (last.y - y);
		last = p;
	}
	return sum / 2;
}

/** Sorts things by place, to find those that are close to each other. */
class Grid<T> {
	private readonly cells: T[][] = [];
	private readonly columns: number;
	private readonly size: number;
	private left = Infinity;
	private top = Infinity;

	/** For so many things that are somewhere between these points. Closer than `reach` counts as the same place. */
	constructor(points: Iterable<XY>, count: number, private readonly reach: number) {
		let right = -Infinity, bottom = -Infinity;
		for (const {x, y} of points) {
			this.left = Math.min(this.left, x);
			this.top = Math.min(this.top, y);
			right = Math.max(right, x);
			bottom = Math.max(bottom, y);
		}
		this.left -= reach;
		this.top -= reach;
		const width = right + reach - this.left, height = bottom + reach - this.top;
		this.size = Math.sqrt(width * height / count) || Math.max(width, height) / count || 1;
		this.size = Math.max(this.size, Math.max(width, height) / 1000); // for something that's long and thin
		this.columns = Math.floor(width / this.size) + 1;
	}

	/** Adds something that reaches from one place to another, and calls `fn` with what's in the same cells already. */
	add(item: T, a: XY, b: XY, fn: (other: T) => void): void {
		const {cells, columns, left, reach, size, top} = this;
		const [x0, x1] = [Math.min(a.x, b.x) - reach, Math.max(a.x, b.x) + reach].map(x => Math.floor((x - left) / size));
		const [y0, y1] = [Math.min(a.y, b.y) - reach, Math.max(a.y, b.y) + reach].map(y => Math.floor((y - top) / size));
		for (let y = y0; y <= y1; y++) {
			for (let x = x0; x <= x1; x++) {
				const cell = cells[y * columns + x] ??= [];
				for (const other of cell) { fn(other); }
				cell.push(item);
			}
		}
	}
}

/** Finds the point that's at a place already, so that points at almost the same place become one. */
class Points {
	private readonly cells = new Map<number, XY[]>();

	constructor(private readonly reach: number) {}

	/** The point there, or this one if there's none yet. */
	at(p: XY): XY {
		const {cells, reach} = this, size = 2 * reach, x = Math.round(p.x / size), y = Math.round(p.y / size);
		// a point within reach is in one of the four cells around the closest corner
		for (const column of [x - 1, x]) {
			for (const row of [y - 1, y]) {
				const found = cells.get(this.key(column, row))?.find(q => Math.hypot(p.x - q.x, p.y - q.y) < reach);
				if (found) { return found; }
			}
		}
		const key = this.key(Math.floor(p.x / size), Math.floor(p.y / size)), cell = cells.get(key);
		if (cell) { cell.push(p); } else { cells.set(key, [p]); }
		return p;
	}

	/** Two cells can have the same number. That's only a bit slower. */
	private key(x: number, y: number): number { return Math.imul(x % 2 ** 31, 73856093) ^ Math.imul(y % 2 ** 31, 19349663); }
}

/** Leaves out points that come again right after themselves. */
function withoutRepeats(points: XY[], closed: boolean): XY[] {
	return points.filter((p, i) => i ? p !== points[i - 1] : !closed || points.length < 2 || p !== points[points.length - 1]);
}

/**
 * Gives chains a point wherever they meet. A point that's closer to an edge than `reach` is on it. The points of the first
 * chains stay where they are.
 */
function connect(chains: Chain[], reach: number): void {
	const points = new Points(MERGE * reach);
	for (const chain of chains) { chain.points = withoutRepeats(chain.points.map(p => points.at(p)), chain.closed); }

	interface Part { a: XY; b: XY; at: XY[] }
	for (let round = 0; round < ROUNDS; round++) {
		const parts = chains.map(({closed, points: own}): Part[] =>
			own.flatMap((a, i) => i || closed && own.length > 1 ? [{a: own[(i || own.length) - 1], b: a, at: []}] : []));
		const all = parts.flat();
		if (!all.length) { return; }

		let isDone = true;
		const add = (part: Part, p: XY) => {
			if (p === part.a || p === part.b || part.at.includes(p)) { return; }
			part.at.push(p);
			isDone = false;
		};
		const grid = new Grid<Part>(chains.flatMap(chain => chain.points), all.length, reach);
		for (const part of all) {
			grid.add(part, part.a, part.b, other => {
				const {a, b} = part, {a: c, b: d} = other;
				if (Math.max(a.x, b.x) < Math.min(c.x, d.x) - reach || Math.max(c.x, d.x) < Math.min(a.x, b.x) - reach ||
					Math.max(a.y, b.y) < Math.min(c.y, d.y) - reach || Math.max(c.y, d.y) < Math.min(a.y, b.y) - reach) { return; }
				let touches = false;
				for (const [p, on] of [[a, other], [b, other], [c, part], [d, part]] as const) {
					if (p === on.a || p === on.b) {
						touches = true;
					} else if (segmentDistance(p, on.a, on.b) < reach) {
						touches = true;
						add(on, p);
					}
				}
				if (touches) { return; }
				const [e, f, g, h] = [side(a, b, c), side(a, b, d), side(c, d, a), side(c, d, b)];
				if (e > 0 === f > 0 || g > 0 === h > 0) { return; }
				const t = g / (g - h), p = points.at({x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y)});
				add(part, p);
				add(other, p);
			});
		}
		if (isDone) { return; }

		chains.forEach((chain, i) => {
			const isFirst = chain.closed || !parts[i].length;
			const next = parts[i].flatMap(({a, b, at}) => {
				const along = (p: XY) => (p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y);
				return [...at.sort((p, q) => along(p) - along(q)), b];
			});
			chain.points = withoutRepeats(isFirst ? next : [chain.points[0], ...next], chain.closed);
		});
	}
}

/** Every edge once, with what's on both sides of it. `areas` are the sources that have an inside. */
class Edges {
	private readonly byPoint = new Map<XY, Map<XY, Edge>>();
	readonly all: Edge[] = [];

	constructor(chains: readonly Chain[], areas: readonly Area[]) {
		const count = Math.max(...chains.map(({source}) => source)) + 1;
		for (const {closed, points, source} of chains) {
			points.forEach((b, i) => {
				if (!i && !(closed && points.length > 1)) { return; }
				const a = points[(i || points.length) - 1], edge = this.between(a, b) ?? this.add(a, b, count);
				edge.turns[source] += edge.a === a ? 1 : -1;
				edge.counts[source]++;
			});
		}
		this.look(areas);
	}

	between(a: XY, b: XY): Edge | undefined { return this.byPoint.get(a)?.get(b); }

	private add(a: XY, b: XY, count: number): Edge {
		const none = () => Array<number>(count).fill(0), edge = {a, b, turns: none(), counts: none(), left: [], right: []};
		for (const [p, q] of [[a, b], [b, a]]) {
			let from = this.byPoint.get(p);
			if (!from) { this.byPoint.set(p, from = new Map()); }
			from.set(q, edge);
		}
		this.all.push(edge);
		return edge;
	}

	/**
	 * Finds out what's on both sides. A straight line from the middle of an edge to far away crosses other edges, and those
	 * say how many times something is around that place. It goes up from flat edges, and to the right from steep ones.
	 */
	private look(areas: readonly Area[]): void {
		for (const isFlat of [true, false]) {
			const x = isFlat ? (p: XY) => p.x : (p: XY) => p.y, y = isFlat ? (p: XY) => p.y : (p: XY) => p.x;
			const mine = this.all.filter(({a, b}) => Math.abs(b.x - a.x) >= Math.abs(b.y - a.y) === isFlat);
			if (!mine.length) { continue; }

			// in slices, so that it only has to look at the edges above and below it
			let least = Infinity, most = -Infinity;
			for (const {a, b} of this.all) {
				least = Math.min(least, x(a), x(b));
				most = Math.max(most, x(a), x(b));
			}
			const count = Math.ceil(Math.sqrt(this.all.length) * 2), size = (most - least) / count || 1;
			const slices = Array.from({length: count + 1}, (): Edge[] => []), sliceOf = (at: number) => Math.floor((at - least) / size);
			for (const edge of this.all) {
				const [from, to] = [x(edge.a), x(edge.b)].sort((a, b) => a - b).map(sliceOf);
				for (let i = from; i <= to; i++) { slices[i].push(edge); }
			}

			for (const edge of mine) {
				const {a, b} = edge, at = (x(a) + x(b)) / 2, height = (y(a) + y(b)) / 2;
				const turns = areas.map(() => 0), counts = areas.map(() => 0);
				for (const other of slices[sliceOf(at)]) {
					const {a: c, b: d} = other, isForward = x(c) <= at && at < x(d);
					if (other === edge || !isForward && !(x(d) <= at && at < x(c))) { continue; }
					if (y(c) + (at - x(c)) / (x(d) - x(c)) * (y(d) - y(c)) <= height) { continue; }
					areas.forEach((_, i) => {
						turns[i] += isForward ? other.turns[i] : -other.turns[i];
						counts[i] += other.counts[i];
					});
				}
				// this is for the side where the line starts, and the edge itself is between that and the other side
				const isForward = x(a) < x(b), insideOf = (i: number, t: number, c: number) => areas[i].isNonzero ? t !== 0 : c % 2 > 0;
				const near = areas.map((_, i) => insideOf(i, turns[i], counts[i]));
				const far = areas.map((_, i) => insideOf(i, turns[i] + (isForward ? edge.turns[i] : -edge.turns[i]), counts[i] + edge.counts[i]));
				[edge.left, edge.right] = isForward === isFlat ? [near, far] : [far, near];
			}
		}
	}
}

/** The edges that go on from each point. */
type Ways = Map<XY, Way[]>;

/** The rings that have the result on their left. They're as short as possible, so each one goes around a single piece. */
function ringsOf(ways: Ways): Way[][] {
	for (const list of ways.values()) { list.sort((a, b) => b.angle - a.angle); }
	const used = new Set<Way>(), rings: Way[][] = [];
	for (const first of [...ways.values()].flat()) {
		if (used.has(first)) { continue; }
		const ring: Way[] = [];
		for (let way: Way | undefined = first; way && !used.has(way);) {
			used.add(way);
			ring.push(way);
			// the next one to the right of the way back
			const {from, to} = way, list: Way[] = ways.get(to) ?? [], back = Math.atan2(from.y - to.y, from.x - to.x);
			way = list.find(next => next.angle < back) ?? list[0];
		}
		rings.push(ring);
	}
	return rings;
}

/** Takes out edges that have the same piece on both sides: a line that splits something, but ends inside of it. */
function withoutDeadEnds(ways: Ways, isLine: (edge: Edge) => boolean): void {
	const remove = (edge: Edge) => {
		for (const p of [edge.a, edge.b]) {
			const left = (ways.get(p) ?? []).filter(way => way.edge !== edge);
			if (left.length) { ways.set(p, left); } else { ways.delete(p); }
		}
	};
	const ends = [...ways.keys()];
	for (let p = ends.pop(); p; p = ends.pop()) {
		const [way, other] = ways.get(p) ?? [];
		if (!way || other || !isLine(way.edge)) { continue; }
		remove(way.edge);
		ends.push(way.to);
	}
	for (let isDone = false; !isDone;) {
		isDone = true;
		for (const ring of ringsOf(ways)) {
			const seen = new Set<Edge>();
			for (const {edge} of ring) {
				if (seen.has(edge)) {
					remove(edge);
					isDone = false;
				}
				seen.add(edge);
			}
		}
	}
}

/** Cuts a ring apart where it comes back to one of its points. */
function loopsOf(ring: Way[]): Way[][] {
	const loops: Way[][] = [], open: Way[] = [], at = new Map<XY, number>();
	for (const way of ring) {
		at.set(way.from, open.length);
		open.push(way);
		const start = at.get(way.to);
		if (start === undefined) { continue; }
		const loop = open.splice(start);
		for (const {from} of loop) { at.delete(from); }
		loops.push(loop);
	}
	return loops;
}

/** Puts areas and lines together, and finds the pieces of what's left. */
class Overlay {
	private readonly chains: Chain[];
	private readonly edges: Edges;
	/** The points that each source had from the start. */
	private readonly own: Set<XY>[];

	/** `lines` have no inside. They come after the areas. */
	constructor(private readonly areas: readonly Area[], lines: readonly (readonly (readonly XY[])[])[], private readonly reach: number) {
		const chains = this.chains = [
			...areas.flatMap(({rings}, source) => rings.map((ring): Chain => ({points: [...ring], closed: true, source}))),
			...lines.flatMap((parts, i) => parts.map((line): Chain => ({points: [...line], closed: false, source: areas.length + i})))
		];
		// the points become the same ones as in the chains
		const before = chains.map(({points}) => points);
		connect(chains, reach);
		const all = new Points(MERGE * reach);
		for (const {points} of chains) { for (const p of points) { all.at(p); } }
		this.own = [...areas, ...lines].map(() => new Set<XY>());
		chains.forEach(({source}, i) => { for (const p of before[i]) { this.own[source].add(all.at(p)); } });
		this.edges = new Edges(chains, areas);
	}

	/** The pieces where `isIn` is true for the areas that a place is inside of, the largest one first. Lines cut them apart. */
	pieces(isIn: (inside: boolean[]) => boolean, withLines = true): Piece[] {
		const {areas, edges} = this, ways: Ways = new Map();
		const isLine = ({counts}: Edge) => withLines && counts.some((count, source) => count > 0 && source >= areas.length);
		const add = (from: XY, to: XY, edge: Edge) => {
			const way = {from, to, edge, angle: Math.atan2(to.y - from.y, to.x - from.x)}, list = ways.get(from);
			if (list) { list.push(way); } else { ways.set(from, [way]); }
		};
		let hasLines = false;
		for (const edge of edges.all) {
			const {a, b} = edge, left = isIn(edge.left), right = isIn(edge.right), isCut = left && right && isLine(edge);
			if (left && (!right || isCut)) { add(a, b, edge); }
			if (right && (!left || isCut)) { add(b, a, edge); }
			hasLines ||= isCut;
		}
		if (hasLines) { withoutDeadEnds(ways, edge => isLine(edge) && isIn(edge.left) && isIn(edge.right)); }

		const rings = ringsOf(ways).flatMap(loopsOf).flatMap(loop => {
			const ring = this.clean(loop.map(way => way.from), true), area = ring.length > 2 ? ringArea(ring) : 0;
			const length = ring.reduce((sum, p, i) => sum + Math.hypot(p.x - ring[(i || ring.length) - 1].x, p.y - ring[(i || ring.length) - 1].y), 0);
			return 2 * Math.abs(area) > this.reach * length ? [{ring, area}] : []; // others are too thin to be anything
		});
		const pieces = rings.filter(({area}) => area > 0).map(({ring, area}) => ({area, rings: [ring]})).sort((a, b) => a.area - b.area);
		for (const {ring, area} of rings) {
			if (area > 0) { continue; }
			// the smallest one around it. What fills the hole can have the same edge, but it isn't larger than the hole.
			const [a, b] = ring, middle = {x: (a.x + b.x) / 2, y: (a.y + b.y) / 2};
			pieces.find(piece => piece.area > -area * (1 + 1e-9) && isInside(middle, [piece.rings[0]]))?.rings.push(ring);
		}
		return pieces.reverse().map(piece => piece.rings);
	}

	/** The parts of the first line where `isIn` is true for its edges. It's cut apart where `isEnd` is true. */
	parts(isIn: (edge: Edge) => boolean, isEnd: (p: XY) => boolean = () => false): XY[][] {
		const parts: XY[][] = [];
		for (const {points} of this.chains.filter(({source}) => source === this.areas.length)) {
			let part: XY[] = [];
			points.forEach((b, i) => {
				const a = points[i - 1], edge = a && this.edges.between(a, b);
				if (!edge) { return; }
				if (!isIn(edge)) {
					part = [];
				} else if (part.length && !isEnd(a)) {
					part.push(b);
				} else {
					parts.push(part = [a, b]);
				}
			});
		}
		return parts.map(part => this.clean(part, false));
	}

	/** The points of the other line. The first one also has a point wherever they meet. */
	get others(): Set<XY> {
		return new Set(this.chains.filter(({source}) => source > this.areas.length).flatMap(chain => chain.points));
	}

	/** Leaves out points that are only there because something else was, if the edge goes on straight. */
	private clean(points: XY[], closed: boolean): XY[] {
		const {edges, own, reach} = this, {length} = points, at = (i: number) => points[(i + length) % length];
		const needs = points.map((p, i) => {
			if (!closed && (!i || i === length - 1)) { return true; }
			const first = edges.between(at(i - 1), p), second = edges.between(p, at(i + 1));
			return own.some((its, source) => its.has(p) && first?.counts[source] && second?.counts[source]);
		});
		const isCorner = (p: XY, before: XY, after: XY) => segmentDistance(p, before, after) >= reach;
		// one after the other: of two points right next to each other, each would say that the other one is enough
		const start = Math.max(0, points.findIndex((p, i) => needs[i] || isCorner(p, at(i - 1), at(i + 1)))), kept = [at(start)];
		for (let i = start + 1; i < start + length; i++) {
			if (needs[i % length] || isCorner(at(i), kept[kept.length - 1], at(i + 1))) { kept.push(at(i)); }
		}
		return kept;
	}
}

// Points closer to each other than `reach` are at the same place, and corners of the first area or line stay where they are.
// If there's nothing to do, these return `null`, and then a shape should stay exactly as it is.

/** What's left of an area without another one. The largest piece comes first. */
export function subtract(from: Area, area: Area, reach: number): Piece[] | null {
	const overlay = new Overlay([from, area], [], reach);
	return overlay.pieces(([a, b]) => a && b).length ? overlay.pieces(([a, b]) => a && !b) : null;
}

/** The pieces of an area on both sides of a line, which can have several parts. The largest piece comes first. */
export function divide(area: Area, line: readonly (readonly XY[])[], reach: number): Piece[] | null {
	const overlay = new Overlay([area], [line], reach), pieces = overlay.pieces(([a]) => a);
	return pieces.length > overlay.pieces(([a]) => a, false).length ? pieces : null;
}

/** Several areas as one. Those that don't touch each other are separate pieces. */
export function unite(areas: readonly Area[], reach: number): Piece[] {
	if (areas.length < 3) { return new Overlay(areas, [], reach).pieces(inside => inside.includes(true)); }
	// each edge has a number for every area, so with many of them it's faster to put two halves together
	const half = areas.length >> 1;
	return unite([areas.slice(0, half), areas.slice(half)].map(some => ({rings: unite(some, reach).flat()})), reach);
}

/** What's left of a line outside of an area. Where it's on the edge, it stays. */
export function subtractFromLine(line: readonly XY[], area: Area, reach: number): XY[][] | null {
	const overlay = new Overlay([area], [[line]], reach), isIn = ({left, right}: Edge) => left[0] && right[0];
	return overlay.parts(isIn).length ? overlay.parts(edge => !isIn(edge)) : null;
}

/** A line, cut apart where another one meets it. */
export function divideLine(line: readonly XY[], other: readonly (readonly XY[])[], reach: number): XY[][] | null {
	const overlay = new Overlay([], [[line], other], reach), {others} = overlay, parts = overlay.parts(() => true, p => others.has(p));
	return parts.length > 1 ? parts : null;
}

/** Several lines as one. It goes on from the first line, always with the one that's closest to one of its ends. */
export function joinLines([first, ...others]: readonly (readonly XY[])[], reach: number): XY[] {
	let line = [...first];
	const left = new Set(others), distance = (a: XY, b: XY) => Math.hypot(a.x - b.x, a.y - b.y);
	while (left.size) {
		let best = Infinity, next = others[0], isStart = false, isBack = false;
		for (const other of left) {
			const [a, b, c, d] = [line[0], line[line.length - 1], other[0], other[other.length - 1]];
			for (const [gap, atStart, isTurned] of [
				[distance(b, c), false, false], [distance(b, d), false, true], [distance(a, d), true, false], [distance(a, c), true, true]
			] as const) {
				if (gap < best) { [best, next, isStart, isBack] = [gap, other, atStart, isTurned]; }
			}
		}
		left.delete(next);
		const more = isBack ? [...next].reverse() : [...next];
		if (best < reach) { more.splice(isStart ? -1 : 0, 1); } // it's the same point
		line = isStart ? [...more, ...line] : [...line, ...more];
	}
	return line;
}
