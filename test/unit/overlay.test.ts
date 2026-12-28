import {describe, expect, test} from 'vitest';
import {
	divide, divideLine, joinLines, ringArea, subtract, subtractFromLine, unite, type Area, type Piece
} from '../../src/geo/overlay.ts';
import {edgeDistance, isInside, type XY} from '../../src/geo/screen.ts';
import {random} from '../random.ts';

const REACH = 1.5e-7;

const at = (...places: [number, number][]): XY[] => places.map(([x, y]) => ({x, y}));
const box = (x: number, y: number, width: number, height = width): XY[] =>
	at([x, y], [x + width, y], [x + width, y + height], [x, y + height]);
const area = (...rings: XY[][]): Area => ({rings});
const areaOf = (pieces: readonly Piece[] | null) => (pieces ?? []).flat().reduce((sum, ring) => sum + ringArea(ring), 0);
const lengthOf = (lines: readonly XY[][] | null) => (lines ?? []).reduce((sum, line) =>
	sum + line.reduce((all, p, i) => i ? all + Math.hypot(p.x - line[i - 1].x, p.y - line[i - 1].y) : 0, 0), 0);
const corners = (pieces: readonly Piece[] | null) => pieces?.map(rings => rings.map(ring => ring.length));

describe('cutting', () => {
	const square = area(box(0, 0, 10));

	test('takes a corner, a side or the middle out of a square', () => {
		const corner = subtract(square, area(box(5, 5, 10)), REACH);
		expect([areaOf(corner), corners(corner)]).toEqual([75, [[6]]]);
		const side = subtract(square, area(box(5, 2, 10, 2)), REACH);
		expect([areaOf(side), corners(side)]).toEqual([90, [[8]]]);
		const hole = subtract(square, area(box(2, 2, 2)), REACH);
		expect([areaOf(hole), corners(hole)]).toEqual([96, [[4, 4]]]);
	});

	test('leaves several pieces, the largest one first', () => {
		const pieces = subtract(square, area(box(6, -1, 1, 12)), REACH);
		expect(pieces?.map(piece => areaOf([piece]))).toEqual([60, 30]);
	});

	test('leaves nothing of a square that is covered', () => {
		expect(subtract(square, area(box(-1, -1, 12)), REACH)).toEqual([]);
		expect(subtract(square, square, REACH)).toEqual([]);
	});

	test('says when there is nothing to do', () => {
		expect(subtract(square, area(box(20, 0, 5)), REACH)).toBeNull();
		expect(subtract(square, area(box(10, 0, 5)), REACH), 'they share an edge').toBeNull();
		expect(subtract(square, area(box(10 - 1e-7, 0, 5)), REACH), 'and that is not exact').toBeNull();
		expect(subtract(area(box(0, 0, 10), box(2, 2, 5)), area(box(3, 3, 1)), REACH), 'in a hole').toBeNull();
	});

	test('keeps the corners that are still there', () => {
		const ring = box(0, 0, 10), [[outline]] = subtract(area(ring), area(box(5, 5, 10)), REACH)!;
		expect(outline.filter(p => ring.includes(p))).toHaveLength(3);
	});

	test('a place where a ring overlaps itself is a hole, or not', () => {
		const twice = [...box(0, 0, 10), ...at([0, 0]), ...box(2, 2, 2), ...at([2, 2])]; // it goes around the small box again
		expect(areaOf(subtract({rings: [twice]}, area(box(0, 0, 5)), REACH))).toBeCloseTo(75);
		expect(areaOf(subtract({rings: [twice], isNonzero: true}, area(box(0, 0, 1)), REACH))).toBeCloseTo(99);
	});

	test('cuts lines', () => {
		const line = at([-5, 5], [15, 5]);
		expect(subtractFromLine(line, square, REACH)).toEqual([at([-5, 5], [0, 5]), at([10, 5], [15, 5])]);
		expect(subtractFromLine(at([2, 5], [8, 5]), square, REACH)).toEqual([]);
		expect(subtractFromLine(at([-5, 0], [15, 0]), square, REACH), 'along an edge').toBeNull();
		expect(subtractFromLine(at([-5, 20], [15, 20]), square, REACH)).toBeNull();
	});
});

describe('splitting', () => {
	const square = area(box(0, 0, 10));

	test('divides a square', () => {
		const pieces = divide(square, [at([3, -1], [3, 11])], REACH);
		expect(pieces?.map(piece => areaOf([piece]))).toEqual([70, 30]);
	});

	test('divides it with a line that crosses it several times', () => {
		expect(divide(square, [at([3, -1], [3, 11], [6, 11], [6, -1])], REACH)).toHaveLength(3);
		expect(divide(square, [at([3, -1], [3, 11]), at([6, 11], [6, -1])], REACH)).toHaveLength(3);
		expect(divide(square, [at([-1, 2], [5, 2], [5, 8], [3, 8], [3, -1])], REACH)).toHaveLength(3);
	});

	test('the line has to go all the way through', () => {
		for (const line of [at([3, -1], [3, 9]), at([3, 2], [3, 8]), at([0, 0], [10, 0]), at([20, 0], [20, 10])]) {
			expect(divide(square, [line], REACH)).toBeNull();
		}
	});

	test('goes through holes', () => {
		const ring = area(box(0, 0, 10), box(4, 4, 2));
		expect(divide(ring, [at([5, -1], [5, 5])], REACH), 'from the outside to the hole').toBeNull();
		const halves = divide(ring, [at([5, -1], [5, 11])], REACH);
		expect([areaOf(halves), corners(halves)]).toEqual([96, [[8], [8]]]);
	});

	test('divides lines', () => {
		const line = at([0, 0], [10, 0]);
		expect(divideLine(line, [at([3, -1], [3, 1], [6, 1], [6, -1])], REACH)).toEqual(
			[at([0, 0], [3, 0]), at([3, 0], [6, 0]), at([6, 0], [10, 0])]);
		expect(divideLine(line, [at([0, -1], [0, 1])], REACH), 'at its end').toBeNull();
		expect(divideLine(line, [at([3, 1], [6, 1])], REACH)).toBeNull();
	});
});

describe('joining', () => {
	test('areas that overlap or touch become one piece', () => {
		expect(corners(unite([area(box(0, 0, 10)), area(box(5, 5, 10))], REACH))).toEqual([[8]]);
		expect(corners(unite([area(box(0, 0, 10)), area(box(10, 0, 10))], REACH)), 'no corners in the middle of an edge').toEqual([[4]]);
		expect(corners(unite([area(box(0, 0, 10)), area(box(10 + 1e-7, 0, 10))], REACH)), 'not exact').toEqual([[4]]);
	});

	test('others are several pieces', () => {
		expect(corners(unite([area(box(0, 0, 10)), area(box(20, 0, 5))], REACH))).toEqual([[4], [4]]);
	});

	test('many areas at once', () => {
		const boxes = Array.from({length: 400}, (_, i) => area(box(i % 20 * 2, Math.floor(i / 20) * 2, 2)));
		expect(corners(unite(boxes, REACH))).toEqual([[4]]);
		expect(unite(boxes.filter((_, i) => (i + Math.floor(i / 20)) % 2), REACH)).toHaveLength(200); // like a chessboard
	});

	test('lines are connected at the ends that are closest to each other', () => {
		const line = at([0, 0], [10, 0]);
		expect(joinLines([line, at([10, 0], [20, 0])], REACH)).toEqual(at([0, 0], [10, 0], [20, 0]));
		expect(joinLines([line, at([20, 0], [10, 1e-8])], REACH)).toEqual(at([0, 0], [10, 0], [20, 0]));
		expect(joinLines([line, at([-9, 0], [-1, 0])], REACH)).toEqual(at([-9, 0], [-1, 0], [0, 0], [10, 0]));
		expect(joinLines([line, at([-1, 0], [-9, 0])], REACH)).toEqual(at([-9, 0], [-1, 0], [0, 0], [10, 0]));
		expect(joinLines([line, at([40, 0], [30, 0]), at([12, 0], [28, 0])], REACH)).toEqual(
			at([0, 0], [10, 0], [12, 0], [28, 0], [30, 0], [40, 0]));
	});
});

// Whether the areas add up, and whether places are inside of the right piece.
describe('thousands of random shapes', () => {
	const kinds = {
		'corners on a grid': (next: () => number) => ({x: Math.floor(9 * next()), y: Math.floor(9 * next())}),
		// what's at the same place isn't exactly there, because saved coordinates are rounded
		'corners almost on a grid': (next: () => number) =>
			({x: Math.floor(9 * next()) + (next() - 0.5) * 1e-7, y: Math.floor(9 * next()) + (next() - 0.5) * 1e-7}),
		'corners on a tiny grid': (next: () => number) => ({x: Math.floor(4 * next()), y: Math.floor(4 * next())}),
		'corners anywhere': (next: () => number) => ({x: 8 * next(), y: 8 * next()})
	};

	test.each(Object.entries(kinds))('%s', (_, place) => {
		for (let seed = 1; seed <= 1000; seed++) {
			const next = random(seed * 7919), count = (from: number, to: number) => from + Math.floor(next() * (to - from + 1));
			const points = (from: number, to: number) => Array.from({length: count(from, to)}, () => place(next));
			const any = (): Area => ({rings: Array.from({length: next() < 0.3 ? 2 : 1}, () => points(3, 9)), isNonzero: next() < 0.3});
			const a = any(), b = any(), line = points(2, 6), other = points(2, 5), where = `shapes ${seed}`;

			const alone = unite([a], REACH), both = unite([a, b], REACH), cut = subtract(a, b, REACH) ?? alone;
			const split = divide(a, [line], REACH) ?? alone, one = areaOf(alone);
			expect(Math.abs(areaOf(cut) + areaOf(unite([b], REACH)) - areaOf(both)), where).toBeLessThan(2e-5);
			expect(Math.abs(areaOf(split) - one), where).toBeLessThan(2e-5);

			for (let i = 0; i < 20; i++) {
				const p = {x: 8.4 * next() - 0.2, y: 8.4 * next() - 0.2}, isIn = ({rings, isNonzero}: Area) => isInside(p, rings as XY[][], isNonzero);
				if (edgeDistance(p, [...a.rings, ...b.rings] as XY[][], true) < 1e-5) { continue; }
				const around = (pieces: Piece[]) => pieces.filter(rings => isInside(p, rings)).length;
				expect([alone, both, cut].map(around), where).toEqual([isIn(a), isIn(a) || isIn(b), isIn(a) && !isIn(b)].map(Number));
				if (edgeDistance(p, [line], false) > 1e-5) { expect(around(split), where).toBe(Number(isIn(a))); }
			}
			for (const ring of [...cut, ...both, ...split].flat()) { expect(new Set(ring).size, where).toBe(ring.length); }

			const parts = divideLine(line, [other], REACH) ?? [line], rest = subtractFromLine(line, a, REACH) ?? [line];
			expect(Math.abs(lengthOf(parts) - lengthOf([line])), where).toBeLessThan(1e-5);
			expect(lengthOf(rest), where).toBeLessThan(lengthOf([line]) + 1e-5);
		}
	});
});
