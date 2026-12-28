import {describe, expect, test} from 'vitest';
import {boxOf, cornersOf, pointOf, resize, type Box} from '../../src/geo/box.ts';
import type {XY} from '../../src/geo/screen.ts';
import {random} from '../random.ts';

const box: Box = {center: {x: 100, y: 50}, width: 80, height: 40, angle: 0};
const quarter = Math.PI / 2;
const round = (points: XY[]) => points.map(({x, y}) => [Math.round(x * 1e6) / 1e6 + 0, Math.round(y * 1e6) / 1e6 + 0]);
const corners = (b: Box) => round(cornersOf(b));

test('the corners go from the bottom left to the bottom right, over the top', () => {
	expect(corners(box)).toEqual([[60, 70], [60, 30], [140, 30], [140, 70]]);
	expect(corners({...box, angle: quarter})).toEqual([[80, 10], [120, 10], [120, 90], [80, 90]]); // clockwise
});

test('a box can be read back from its corners', () => {
	const next = random(5);
	for (let i = 0; i < 500; i++) {
		const original: Box = {
			center: {x: next() * 200, y: next() * 200}, width: next() * 100 + 0.01, height: next() * 100 + 0.01,
			angle: next() * 2 * Math.PI - Math.PI
		};
		const {center, width, height, angle} = boxOf(cornersOf(original));
		expect([center.x, center.y, width, height].map(n => n.toFixed(8)))
			.toEqual([original.center.x, original.center.y, original.width, original.height].map(n => n.toFixed(8)));
		expect(Math.cos(angle - original.angle)).toBeCloseTo(1, 10);
	}
});

test('a point is a box without a size, and not turned', () => {
	const p = {x: 3, y: 4};
	expect(boxOf([p, p, p, p])).toEqual({center: p, width: 0, height: 0, angle: 0});
});

describe('resizing', () => {
	const pull = (what: 'corner' | 'side', index: number, x: number, y: number, ratio?: number) => {
		const result = resize(box, what, index, {x, y}, 1, ratio);
		return [corners(result.box), result.index];
	};

	test('a corner goes to the pointer, and the opposite one stays', () => {
		expect(pull('corner', 2, 160, 20)).toEqual([[[60, 70], [60, 20], [160, 20], [160, 70]], 2]);
		expect(pull('corner', 0, 50, 90)).toEqual([[[50, 90], [50, 30], [140, 30], [140, 90]], 0]);
	});

	test('a side moves in one direction only', () => {
		expect(pull('side', 2, 160, 999)).toEqual([[[60, 70], [60, 30], [160, 30], [160, 70]], 2]);
		expect(pull('side', 1, 999, 10)).toEqual([[[60, 70], [60, 10], [140, 10], [140, 70]], 1]);
	});

	test('past the opposite corner, the pointer has another one', () => {
		expect(pull('corner', 2, 20, 20)).toEqual([[[20, 70], [20, 20], [60, 20], [60, 70]], 1]);
		expect(pull('corner', 2, 20, 90)).toEqual([[[20, 90], [20, 70], [60, 70], [60, 90]], 0]);
		expect(pull('side', 0, 200, 50)).toEqual([[[140, 70], [140, 30], [200, 30], [200, 70]], 2]);
	});

	test('it never gets smaller than allowed', () => {
		expect(pull('corner', 2, 60, 70)).toEqual([[[60, 70], [60, 69], [61, 69], [61, 70]], 2]);
		expect(pull('side', 3, 0, 30)).toEqual([[[60, 31], [60, 30], [140, 30], [140, 31]], 3]);
	});

	test('with a ratio, the direction that was pulled further decides', () => {
		expect(pull('corner', 2, 220, 60, 2)).toEqual([[[60, 70], [60, -10], [220, -10], [220, 70]], 2]);
		expect(pull('corner', 2, 80, 10, 2)).toEqual([[[60, 70], [60, 10], [180, 10], [180, 70]], 2]);
		expect(pull('side', 2, 100, 0, 2)).toEqual([[[60, 60], [60, 40], [100, 40], [100, 60]], 2]); // both ways from the middle
	});

	test('a turned box keeps its angle, and stays the right way around', () => {
		const next = random(6);
		for (let i = 0; i < 500; i++) {
			const turned = {...box, angle: next() * 2 * Math.PI}, index = Math.floor(next() * 4), what = next() < 0.5 ? 'corner' : 'side';
			const to = {x: next() * 300 - 50, y: next() * 200 - 50}, result = resize(turned, what, index, to, 1);
			expect(result.box.angle).toBe(turned.angle);
			const [a, b, c] = cornersOf(result.box);
			expect((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)).toBeGreaterThan(0); // clockwise
			if (what === 'corner' && result.box.width > 1 && result.box.height > 1) {
				expect(round([cornersOf(result.box)[result.index]])).toEqual(round([to]));
				const opposite = pointOf(turned, ...[[1, 1], [1, -1], [-1, -1], [-1, 1]][index] as [number, number]);
				expect(corners(result.box)).toContainEqual(round([opposite])[0]);
			}
		}
	});
});
