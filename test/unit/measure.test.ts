import type {LatLng} from 'leaflet';
import {describe, expect, test} from 'vitest';
import {areaOf, lengthOf} from '../../src/geo/measure.ts';
import {random} from '../random.ts';

const at = (lat: number, lng: number) => ({lat, lng}) as LatLng;
const EARTH = 6371000, RADIANS = Math.PI / 180;
const flat = (a: LatLng, b: LatLng) => Math.hypot(a.lat - b.lat, a.lng - b.lng);

const square = [at(0, 0), at(0, 10), at(10, 10), at(10, 0)];
const hole = [at(2, 2), at(2, 4), at(4, 4), at(4, 2)];

/** The point halfway an edge, as drawn on a web map. */
function halfway(a: LatLng, b: LatLng): LatLng {
	const y = (p: LatLng) => Math.asinh(Math.tan(p.lat * RADIANS));
	return at(Math.atan(Math.sinh((y(a) + y(b)) / 2)) / RADIANS, (a.lng + b.lng) / 2);
}

test('lengths add up over all parts', () => {
	expect(lengthOf(square, false, flat)).toBe(30);
	expect(lengthOf(square, true, flat)).toBe(40);
	expect(lengthOf([[square, hole], [hole]], true, flat)).toBe(56);
	expect(lengthOf([at(1, 1)], false, flat)).toBe(0);
	expect(lengthOf([], true, flat)).toBe(0);
	expect(lengthOf(at(1, 1), false, flat)).toBe(0);
});

describe('area on a flat map', () => {
	test('leaves out holes', () => {
		expect(areaOf(square)).toBe(100);
		expect(areaOf([square, hole])).toBe(96);
		expect(areaOf([[square, hole], [hole]])).toBe(100);
	});

	test('does not depend on the direction', () => {
		expect(areaOf([[...square].reverse(), hole])).toBe(96);
	});

	test('is 0 without a shape, and never less', () => {
		expect([areaOf([]), areaOf([[]]), areaOf(at(1, 1)), areaOf([at(1, 1), at(2, 2)])]).toEqual([0, 0, 0, 0]);
		expect(areaOf([hole, square])).toBe(0); // while a corner is dragged, a hole can get larger than its outline
	});
});

describe('area on Earth', () => {
	test('is right for shapes with a known area', () => {
		// between two latitudes and two longitudes
		const exact = (south: number, north: number, width: number) =>
			EARTH ** 2 * width * RADIANS * (Math.sin(north * RADIANS) - Math.sin(south * RADIANS));
		const box = (south: number, north: number, width: number) =>
			areaOf([at(south, 0), at(north, 0), at(north, width), at(south, width)], EARTH);
		for (const [south, north, width] of [[41, 41.00001, 0.00001], [41, 41.1, 0.1], [-60, -20, 90], [-90, 90, 360]]) {
			expect(box(south, north, width) / exact(south, north, width)).toBeCloseTo(1, 7);
		}
	});

	const next = random(3);
	test.each([0.0001, 0.01, 1, 5])('a new corner on an edge changes nothing, for shapes of %d degrees', size => {
		for (let i = 0; i < 200; i++) {
			const lat = next() * 120 - 60, lng = next() * 360 - 180;
			const ring = Array.from({length: 3}, () => at(lat + next() * size, lng + next() * size));
			const more = ring.flatMap((p, j) => [p, halfway(p, ring[(j + 1) % 3])]);
			const area = areaOf(ring, EARTH);
			expect(Math.abs(areaOf(more, EARTH) - area)).toBeLessThan((111_000 * size) ** 2 * 1e-6);
		}
	});

	test('cutting a shape in two gives the same area', () => {
		const [a, b, c, d] = [at(40, 28), at(44, 29), at(43, 35), at(38, 33)], cut = halfway(a, b), other = halfway(c, d);
		const whole = areaOf([a, b, c, d], EARTH), halves = areaOf([a, cut, other, d], EARTH) + areaOf([cut, b, c, other], EARTH);
		expect(Math.abs(halves / whole - 1)).toBeLessThan(1e-6);
	});
});
