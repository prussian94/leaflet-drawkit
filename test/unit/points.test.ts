import type {LatLng} from 'leaflet';
import {expect, test} from 'vitest';
import {copyForm, partsOf, removePoint, sameForm, type Points} from '../../src/geo/points.ts';

/** Leaflet's `LatLng` needs a browser. This has the parts that are used here. */
const at = (lat: number, lng = 0): LatLng => ({lat, lng, clone: () => at(lat, lng)}) as LatLng;
const ring = (...lats: number[]) => lats.map(lat => at(lat));
/** The latitudes, which stand for the points. */
const lats = (points: Points): unknown => Array.isArray(points) ? points.map(lats) : points.lat;

const line = {closed: false, minPoints: 2}, polygon = {closed: true, minPoints: 3};

test('a copy shares nothing', () => {
	const points = [[ring(1, 2, 3)], [ring(4, 5, 6), ring(7, 8, 9)]], copy = copyForm({points, radius: 5});
	expect(sameForm({points, radius: 5}, copy)).toBe(true);
	const copied = copy.points as LatLng[][][];
	copied[1][0][0].lat = 40;
	copied[0].push(ring(1));
	expect(lats(points)).toEqual([[[1, 2, 3]], [[4, 5, 6], [7, 8, 9]]]);
	expect(sameForm({points, radius: 5}, copy)).toBe(false);
});

test('comparing goes by place, order, structure and size', () => {
	const same = (a: Points, b: Points, radius?: number, other = radius) => sameForm({points: a, radius}, {points: b, radius: other});
	expect(same(at(1, 2), at(1, 2))).toBe(true);
	expect(same(at(1, 2), at(1, 3))).toBe(false);
	expect(same(ring(1, 2), ring(2, 1))).toBe(false);
	expect(same(ring(1, 2), ring(1, 2, 3))).toBe(false);
	expect(same(ring(1), at(1))).toBe(false);
	expect(same(at(1), ring(1))).toBe(false);
	expect(same(at(1), at(1), 5)).toBe(true);
	expect(same(at(1), at(1), 5, 6)).toBe(false);
	expect(sameForm({points: at(1)}, {points: at(1), radius: 5})).toBe(false);
});

test('differences that are too small to be saved do not count', () => {
	expect(sameForm({points: at(41.1), radius: 500}, {points: at(41.1 + 1e-12), radius: 500 + 1e-9})).toBe(true);
	expect(sameForm({points: at(41.1)}, {points: at(41.1 + 1e-7)})).toBe(false);
	expect(sameForm({points: at(1), radius: 500}, {points: at(1), radius: 500.00001})).toBe(false);
});

test('the parts are the arrays of the shape itself', () => {
	const a = ring(1, 2, 3), b = ring(4, 5, 6), c = ring(7, 8, 9), point = at(1);
	expect(partsOf(a)).toEqual([a]);
	expect(partsOf([[a, b], [c]])[2]).toBe(c);
	expect(partsOf(point)[0][0]).toBe(point);
});

test.each([
	['a point of a line', ring(1, 2, 3), line, 0, 1, [1, 3]],
	['a line that would get too short', ring(1, 2), line, 0, 1, null],
	['a single point', at(1), {closed: false, minPoints: 1}, 0, 0, null],
	['one of several lines', [ring(1, 2), ring(3, 4)], line, 0, 0, [[3, 4]]],
	['the last of several lines', [ring(1, 2)], line, 0, 0, null],
	['a corner of a polygon', [ring(1, 2, 3, 4)], polygon, 0, 3, [[1, 2, 3]]],
	['a triangle', [ring(1, 2, 3)], polygon, 0, 0, null],
	['a triangle with a hole', [ring(1, 2, 3), ring(4, 5, 6)], polygon, 0, 0, null],
	['a triangular hole', [ring(1, 2, 3), ring(4, 5, 6)], polygon, 1, 0, [[1, 2, 3]]],
	['one polygon of several, with its hole', [[ring(1, 2, 3), ring(4, 5, 6)], [ring(7, 8, 9)]], polygon, 0, 0, [[[7, 8, 9]]]],
	['a hole of one polygon of several', [[ring(7, 8, 9)], [ring(1, 2, 3), ring(4, 5, 6)]], polygon, 2, 0, [[[7, 8, 9]], [[1, 2, 3]]]],
	['the last of several polygons', [[ring(1, 2, 3)]], polygon, 0, 0, null]
] as [string, Points, typeof line, number, number, unknown][])('removing from %s', (_name, points, type, part, index, left) => {
	const before = lats(points);
	expect(removePoint(points, partsOf(points)[part], index, type)).toBe(left !== null);
	expect(lats(points)).toEqual(left ?? before);
});
