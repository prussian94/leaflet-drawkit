// Lengths and areas: in meters and square meters on Earth, and in the map's own units on a flat map.
import type {LatLng} from 'leaflet';
import {RADIANS} from './angle.ts';
import {partsOf, type Points} from './points.ts';

/** The length of all lines or rings together. `closed` adds the edge from the last point of each to its first. */
export function lengthOf(points: Points, closed: boolean, distance: (a: LatLng, b: LatLng) => number): number {
	let sum = 0;
	for (const part of partsOf(points)) {
		for (let i = closed ? 0 : 1; i < part.length; i++) { sum += distance(part[(i || part.length) - 1], part[i]); }
	}
	return sum;
}

/** The area of a ring, a polygon without its holes, or several polygons. Leave out Earth's radius for a flat map. */
export function areaOf(points: Points, radius?: number): number {
	if (!Array.isArray(points) || !points.length) { return 0; }
	const [first] = points;
	if (!Array.isArray(first)) { return ringArea(points as LatLng[], radius); }

	const areas = points.map(p => areaOf(p, radius)), several = Array.isArray(first[0]);
	// in a polygon, the first ring is the outline and the others are holes
	return Math.max(0, areas.reduce((sum, area) => several ? sum + area : sum - area));
}

/**
 * On Earth, this is the area of what people see: a shape with straight edges on a web map. The usual formula takes other
 * edges, and is 1% off for a shape of 100 km. With this one, adding a corner on an edge doesn't change the area, and
 * neither does cutting the shape in two.
 */
function ringArea(ring: LatLng[], radius?: number): number {
	const heightOf = radius ? mercator : (lat: number) => lat;
	const middle = radius ? meanSine : (a: number, b: number) => (a + b) / 2;
	let sum = 0, last = ring[ring.length - 1], lastHeight = heightOf(last.lat);
	for (const point of ring) {
		const height = heightOf(point.lat);
		sum += (point.lng - last.lng) * middle(lastHeight, height);
		last = point;
		lastHeight = height;
	}
	return Math.abs(sum) * (radius ? RADIANS * radius ** 2 : 1);
}

/** How far up a latitude is on a web map. The hyperbolic tangent of that is the sine of the latitude. */
function mercator(lat: number): number {
	return Math.asinh(Math.tan(lat * RADIANS));
}

/** The mean sine of the latitude along a straight edge on a web map, with Simpson's rule. */
function meanSine(a: number, b: number): number {
	return (Math.tanh(a) + 4 * Math.tanh((a + b) / 2) + Math.tanh(b)) / 6;
}
