import {LatLng} from 'leaflet';
import {describe, expect, test, vi} from 'vitest';
import {shortest, turned} from '../../src/geo/angle.ts';
import {Ground} from '../../src/geo/ground.ts';
import {arcOf, radiusAt, sweepOf, swing, type Ends} from '../../src/geo/round.ts';
import {random} from '../random.ts';

vi.mock('leaflet', () => import('leaflet-v2')); // Leaflet 1.9 needs a browser

const ground = new Ground();

test('the angle of an arc is clockwise, and never 0', () => {
	const angles = [[0, 90], [90, 0], [350, 20], [30, 30], [0, 360], [12.3, 372.3], [-90, 450], [10, 10 - 1e-9]];
	expect(angles.map(([start, end]) => sweepOf({start, end}))).toEqual([90, 270, 30, 360, 360, 360, 180, 360]);
});

test('an arc runs along an ellipse, from one direction clockwise to the other', () => {
	const next = random(5);
	for (let i = 0; i < 500; i++) {
		const center = new LatLng(next() * 140 - 70, next() * 360 - 180), start = next() * 360, sweep = 1 + next() * 359;
		const form = {radiusX: 10 ** (2 + next() * 2), radiusY: 10 ** (2 + next() * 2), rotation: next() * 360, start, end: start + sweep};
		const points = arcOf(center, form, ground), directions = points.map(p => ground.bearing(center, p));
		expect(Math.abs(shortest(directions[0] - start))).toBeLessThan(1e-3);
		expect(Math.abs(shortest(directions[directions.length - 1] - start - sweep))).toBeLessThan(1e-3);

		let total = 0;
		points.forEach((p, j) => {
			expect(ground.distance(center, p) / radiusAt(form, directions[j])).toBeCloseTo(1, 4);
			if (j) {
				const step = shortest(directions[j] - directions[j - 1]);
				expect(step).toBeGreaterThan(0);
				total += step;
			}
		});
		expect(total).toBeCloseTo(sweep, 2);
	}
});

describe('moving one end of an arc', () => {
	/** Moves an end through these directions, as a pointer does. */
	const swung = (from: Ends, isEnd: boolean, directions: number[], lock = false) => {
		const fixed = isEnd ? from.start : from.end;
		return directions.reduce((last, direction) => swing(fixed, turned(direction), last, isEnd, lock), from);
	};

	test('follows the pointer past 180 degrees', () => {
		expect(swung({start: 0, end: 90}, true, [150, 220, 300, 350])).toEqual({start: 0, end: 350});
		expect(swung({start: 0, end: 90}, false, [-60, -140, -220])).toEqual({start: 140, end: 90});
	});

	test('goes to the other side of the end that stays', () => {
		expect(swung({start: 100, end: 130}, true, [110, 95, 60])).toEqual({start: 60, end: 100});
		expect(swung({start: 100, end: 130}, true, [110, 95, 60, 105, 200])).toEqual({start: 100, end: 200}); // and back again
		expect(swung({start: 100, end: 130}, false, [125, 140])).toEqual({start: 130, end: 140});
	});

	test('starts again after a whole turn', () => {
		expect(swung({start: 10, end: 350}, true, [5, 40])).toEqual({start: 10, end: 40});
		expect(swung({start: 10, end: 350}, false, [355, 330])).toEqual({start: 330, end: 350});
	});

	test('goes in steps of 15 degrees with Shift, and can make a whole circle', () => {
		expect(swung({start: 7, end: 50}, true, [100], true)).toEqual({start: 7, end: 97});
		expect(swung({start: 7, end: 50}, true, [100, 200, 300, 5], true)).toEqual({start: 7, end: 7});
		expect(swung({start: 7, end: 50}, true, [100, 200, 300, 5, 300], true)).toEqual({start: 7, end: 307}); // back again
		expect(swung({start: 7, end: 50}, true, [9], true)).toEqual({start: 7, end: 22}); // 15 at least
	});

	test('never leaves an arc without an angle', () => {
		const {start, end} = swung({start: 40, end: 80}, true, [40]);
		expect(sweepOf({start, end})).toBeLessThan(0.01);
		expect(sweepOf(swing(40, 90, {start, end}, true, false))).toBeCloseTo(50, 6);
	});
});
