import {describe, expect, test} from 'vitest';
import {crosses, Declutter, edgeDistance, extentOf, isInside, segmentDistance, type XY} from '../../src/geo/screen.ts';
import {random} from '../random.ts';

const at = (x: number, y: number): XY => ({x, y});
const square = [at(0, 0), at(10, 0), at(10, 10), at(0, 10)];
const hole = [at(4, 4), at(6, 4), at(6, 6), at(4, 6)];

test('the distance to a segment is to its nearest point', () => {
	expect(segmentDistance(at(5, 3), at(0, 0), at(10, 0))).toBe(3);
	expect(segmentDistance(at(13, 4), at(0, 0), at(10, 0))).toBe(5); // past the end
	expect(segmentDistance(at(3, 4), at(0, 0), at(0, 0))).toBe(5); // both ends in one place
});

test('only closed shapes have an edge from the last point to the first', () => {
	expect(edgeDistance(at(-2, 5), [square], true)).toBe(2);
	expect(edgeDistance(at(-2, 5), [square], false)).toBeCloseTo(Math.hypot(2, 5));
	expect(edgeDistance(at(5, 5), [square, hole], true)).toBe(1);
	expect(edgeDistance(at(3, 4), [[at(0, 0)]], false)).toBe(5);
	expect(edgeDistance(at(3, 4), [], false)).toBe(Infinity);
});

test('a hole is outside', () => {
	expect(isInside(at(5, 5), [square])).toBe(true);
	expect(isInside(at(5, 5), [square, hole])).toBe(false);
	expect(isInside(at(2, 5), [square, hole])).toBe(true);
	expect(isInside(at(12, 5), [square, hole])).toBe(false);
});

test('the place where a ring overlaps itself is only inside with the rule nonzero', () => {
	const loop = [at(0, 0), at(10, 0), at(10, 10), at(4, 10), at(4, -5), at(6, -5), at(6, 8), at(0, 8)];
	const places = [at(5, 4), at(2, 4), at(20, 4)];
	expect(places.map(p => isInside(p, [loop]))).toEqual([false, true, false]);
	expect(places.map(p => isInside(p, [loop], true))).toEqual([true, true, false]);
});

test('the extent covers all parts', () => {
	expect(extentOf([square, [at(-5, 3), at(20, 4)]])).toEqual({x: 25, y: 10});
	expect(extentOf([[at(3, 4)]])).toEqual({x: 0, y: 0});
});

describe('crossing edges', () => {
	/** Which points have an edge that crosses another one. */
	const crossed = (line: XY[], closed: boolean) => line.map((_, i) => crosses([line], 0, i, closed));

	test('are found from each of their ends', () => {
		expect(crossed(square, true)).toEqual([false, false, false, false]);
		expect(crossed([at(0, 0), at(10, 10), at(10, 0), at(0, 10)], true)).toEqual([true, true, true, true]);
		expect(crossed([at(0, 0), at(10, 0), at(10, 10), at(5, -5), at(5, -9)], false)).toEqual([true, true, true, true, false]);
	});

	test('the edge back to the first point only counts in a closed shape', () => {
		const line = [at(5, 0), at(0, 10), at(10, 10), at(5, 20)];
		expect([crosses([line], 0, 3, false), crosses([line], 0, 3, true)]).toEqual([false, true]);
	});

	test('touching counts too', () => {
		expect(crosses([[at(0, 0), at(10, 0), at(10, 10), at(5, 0)]], 0, 3, false)).toBe(true); // ends on an edge
		expect(crosses([[at(0, 0), at(10, 0), at(10, 10), at(0, 0)]], 0, 3, false)).toBe(true); // ends on a point
		expect(crosses([[at(0, 0), at(10, 0), at(20, 10), at(20, 0), at(5, 0)]], 0, 4, false)).toBe(true); // lies on an edge
	});

	test('an edge can go on straight, but not back', () => {
		expect(crosses([[at(0, 0), at(10, 0), at(15, 0)]], 0, 2, false)).toBe(false);
		expect(crosses([[at(0, 0), at(10, 0), at(5, 0)]], 0, 2, false)).toBe(true);
		expect(crosses([[at(0, 0), at(10, 0), at(10, 10), at(10, 5)]], 0, 3, false)).toBe(true);
	});

	test('holes count as well', () => {
		const dented = [at(0, 0), at(10, 0), at(5, 5), at(0, 10)];
		expect([crosses([dented], 0, 2, true), crosses([dented, hole], 0, 2, true)]).toEqual([false, true]);
		expect(crosses([square, hole], 1, 0, true)).toBe(false);
		expect(crosses([square, [at(4, 4), at(16, 4), at(6, 6)]], 1, 1, true)).toBe(true);
	});

	test('are the same ones that the usual formula finds', () => {
		const next = random(8);
		let found = 0;
		for (let i = 0; i < 2000; i++) {
			const line = Array.from({length: 4 + i % 4}, () => at(next() * 100, next() * 100)), closed = i % 2 === 0, n = line.length;
			const edges = line.map((a, j) => [a, line[(j + 1) % n]]).slice(0, closed ? n : n - 1);
			const meet = ([a, b]: XY[], [c, d]: XY[]) => {
				const x = b.x - a.x, y = b.y - a.y, u = d.x - c.x, v = d.y - c.y, k = x * v - y * u;
				const s = ((c.x - a.x) * v - (c.y - a.y) * u) / k, t = ((c.x - a.x) * y - (c.y - a.y) * x) / k;
				return s >= 0 && s <= 1 && t >= 0 && t <= 1;
			};
			const expected = line.map((_, j) => edges.some((own, k) => (k === j || (k + 1) % n === j) && edges.some((other, m) =>
				m !== k && (m + 1) % n !== k && (k + 1) % n !== m && meet(own, other))));
			expect(crossed(line, closed)).toEqual(expected);
			if (expected.includes(true)) { found++; }
		}
		expect(found).toBeGreaterThan(500);
	});
});

describe('choosing which handles to show', () => {
	const gap = 12, size = at(300, 200), next = random(7);
	const points = Array.from({length: 3000}, () => at(next() * 324 - 12, next() * 224 - 12)); // up to a gap outside
	const distance = (a: XY, b: XY) => Math.hypot(a.x - b.x, a.y - b.y);
	const chosen = new Declutter<XY>(gap, size);
	const added = points.filter(p => chosen.add(p));

	test('none are too close to each other', () => {
		expect(chosen.shown).toEqual(added);
		expect(added.length).toBeGreaterThan(200);
		const tooClose = added.filter((a, i) => added.some((b, j) => j > i && distance(a, b) < gap));
		expect(tooClose).toEqual([]);
	});

	test('a point is only left out if one near it is shown', () => {
		const shown = new Set(added);
		expect(points.filter(p => !shown.has(p) && !added.some(q => distance(p, q) < gap))).toEqual([]);
	});

	test.each([5, 10, 22, 40])('finds the nearest one within %i pixels', reach => {
		const handicap = (p: XY) => p.x > 150 ? 4 : 0;
		for (let i = 0; i < 500; i++) {
			const p = at(next() * 300, next() * 200);
			const [best] = added.filter(q => distance(p, q) < reach)
				.sort((a, b) => distance(p, a) + handicap(a) - distance(p, b) - handicap(b));
			expect(chosen.nearest(p, reach, handicap)).toBe(best);
		}
	});

	test('takes a point that is far outside', () => {
		expect(chosen.add(at(-500, 50))).toBe(false);
		expect(chosen.add(at(NaN, 50))).toBe(false);
		expect(chosen.nearest(at(-500, 50), 20)).toBeUndefined();
	});
});
