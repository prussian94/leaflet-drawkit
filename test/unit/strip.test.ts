import {LatLng} from 'leaflet';
import {describe, expect, test, vi} from 'vitest';
import {RADIANS, shortest, turned} from '../../src/geo/angle.ts';
import {Ground} from '../../src/geo/ground.ts';
import {areaOf} from '../../src/geo/measure.ts';
import {edgeDistance, isInside} from '../../src/geo/screen.ts';
import {sidesOf} from '../../src/geo/strip.ts';
import {random} from '../random.ts';

vi.mock('leaflet', () => import('leaflet-v2')); // Leaflet 1.9 needs a browser

const at = (lat: number, lng: number) => new LatLng(lat, lng), ground = new Ground();

test('angles stay in their range', () => {
	expect([-90, 0, 360, 725, -1e-20].map(turned)).toEqual([270, 0, 0, 5, 0]);
	expect([0, 180, 181, -180, 359, -725].map(n => shortest(n) + 0)).toEqual([0, 180, -179, 180, -1, -5]);
});

test('a distance and a direction lead to a place, and back', () => {
	const next = random(11);
	for (let i = 0; i < 2000; i++) {
		const from = at(next() * 160 - 80, next() * 720 - 360), distance = 10 ** (next() * 6), bearing = next() * 360;
		const to = ground.destination(from, distance, bearing);
		expect(ground.distance(from, to) / distance).toBeCloseTo(1, 5);
		expect(Math.abs(shortest(ground.bearing(from, to) - bearing))).toBeLessThan(1e-5);
	}
});

describe('strips around the world', () => {
	// a mistake can look right in Istanbul and only show elsewhere
	const places: LatLng[] = [];
	for (let lat = -75; lat <= 75; lat += 15) {
		for (let lng = -165; lng <= 180; lng += 30) { places.push(at(lat, lng)); }
	}

	/** The shortest distance to a line, in meters. The line is as straight as a web map draws it. */
	function away(p: LatLng, line: LatLng[]): number {
		let best = Infinity;
		for (let i = 1; i < line.length; i++) {
			const to = (share: number) => ground.distance(p, ground.between(line[i - 1], line[i], share));
			let low = 0, high = 1;
			while (high - low > 1e-6) {
				const a = low + (high - low) * 0.45, b = high - (high - low) * 0.45;
				if (to(a) < to(b)) { high = b; } else { low = a; }
			}
			best = Math.min(best, to(low));
		}
		return best;
	}

	test.each([
		['a corridor', 1000, 10_000, [-100, -45, 30, 90], 0.001],
		['a path', 20, 200, [-100, 60], 0.0001],
		['an air route', 20_000, 900_000, [0], 0.0005] // near the poles, sharp bends of one that's this wide are up to 1% off
	] as const)('%s has the right width', (_name, width, length, turns, most) => {
		let worst = 0, count = 0;
		for (const start of places) {
			for (let direction = 0; direction < 360; direction += 60) {
				for (const turn of turns) {
					const bend = ground.destination(start, length, direction), end = ground.destination(bend, length, direction + turn);
					if (Math.abs(end.lat) > 80) { continue; }
					const line = [start, bend, end];
					count++;
					sidesOf(line, width, ground).forEach((side, j) => {
						// left is left everywhere on Earth
						expect(shortest(ground.bearing(start, side[0]) - ground.heading(start, bend))).toBeCloseTo(j ? 90 : -90, 1);
						// the middle of each piece is where a straight side is the furthest off
						for (let i = 1; i < side.length; i++) {
							const off = away(ground.between(side[i - 1], side[i], 0.5), line) / (width / 2) - 1;
							worst = Math.max(worst, Math.abs(off));
						}
					});
				}
			}
		}
		expect(count).toBeGreaterThan(700);
		expect(worst).toBeLessThan(most);
	});

	test('its area is its length times its width', () => {
		for (const start of places) {
			const line = [start, ground.destination(start, 5000, 40), ground.destination(start, 9000, 80)];
			const [left, right] = sidesOf(line, 300, ground), length = ground.distance(line[0], line[1]) + ground.distance(line[1], line[2]);
			expect(areaOf([...left, ...right.reverse()], ground.radius) / (length * 300)).toBeCloseTo(1, 3);
		}
	});
});

test('a sharp bend is cut off on the outside', () => {
	const bend = at(41, 29), start = ground.destination(bend, 5000, 270);
	const [left, right] = sidesOf([start, bend, ground.destination(bend, 5000, 280)], 1000, ground); // almost back again
	expect(Math.max(...[...left, ...right].map(p => ground.distance(p, start) - 5000))).toBeLessThan(1000);
	expect(left).toHaveLength(4);
});

test('short edges in a bend stay inside the strip', () => {
	const a = at(41, 29), b = ground.destination(a, 2000, 90), c = ground.destination(b, 50, 0), d = ground.destination(c, 2000, 270);
	const line = [a, b, c, d]; // turns back within 50 m, but it's 400 m wide
	for (const p of sidesOf(line, 400, ground).flat()) {
		const distance = Math.min(...[[a, b], [b, c], [c, d]].flatMap(([from, to]) =>
			Array.from({length: 101}, (_, i) => ground.distance(p, ground.between(from, to, i / 100)))));
		expect(distance).toBeLessThan(200 * Math.SQRT2 + 1);
	}
});

test('with round ends and bends, a strip is everything that isn\'t further from its line than half the width', () => {
	const next = random(3), start = at(41, 29), degree = ground.distance(start, at(42, 29));
	const inMeters = (p: LatLng) => ({x: (p.lng - 29) * degree * Math.cos(41 * RADIANS), y: (p.lat - 41) * degree});
	let inside = 0, outside = 0;
	for (let i = 0; i < 300; i++) {
		const line = [start], width = 20 + next() * 200;
		for (let j = 1 + next() * 6; j > 0; j--) { // many of these edges are shorter than the strip is wide
			line.push(ground.destination(line[line.length - 1], next() * (next() < 0.3 ? 40 : 300), next() * 360));
		}
		if (i % 5 === 0) { line.push(line[line.length - 2]); } // straight back
		const [left, right] = sidesOf(line, width, ground, true), ring = [...left, ...right.reverse()].map(inMeters);
		const points = line.map(inMeters), xs = points.map(p => p.x), ys = points.map(p => p.y);
		const placeIn = (values: number[]) => {
			const low = Math.min(...values) - width, high = Math.max(...values) + width;
			return low + (high - low) * next();
		};
		for (let j = 0; j < 100; j++) {
			const p = {x: placeIn(xs), y: placeIn(ys)}, away = edgeDistance(p, [points], false) / (width / 2);
			if (Math.abs(away - 1) < 0.01) { continue; }
			expect(isInside(p, [ring], true)).toBe(away < 1);
			if (away < 1) { inside++; } else { outside++; }
		}
	}
	expect(Math.min(inside, outside)).toBeGreaterThan(5000);
});

test('points at the same place change nothing', () => {
	const a = at(41, 29), b = at(41.1, 29.1), c = at(41, 29.3);
	expect(sidesOf([a, a, b, b, c, c], 500, ground)).toEqual(sidesOf([a, b, c], 500, ground));
	expect(sidesOf([a, a, b, b, c, c], 500, ground, true)).toEqual(sidesOf([a, b, c], 500, ground, true));
	expect(sidesOf([a, a], 500, ground, true).flat().every(p => Math.abs(ground.distance(p, a) - 250) < 0.001)).toBe(true);
	expect(sidesOf([a, a], 500, ground).flat().every(p => p.equals(ground.destination(a, 250, 270)) || p.equals(ground.destination(a, 250, 90)))).toBe(true);
});
