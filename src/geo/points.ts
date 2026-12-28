import type {LatLng} from 'leaflet';

/** What a shape is made of: one point, a line of points, or lines nested for holes and shapes with several parts. */
export type Points = LatLng | Points[];

/** The same structure, holding something else for each point. */
export type Nested<T> = T | Nested<T>[];

/** Everything that says where a shape is and how large: its points, and sizes such as the radius of a circle in meters. */
export interface Form {
	points: Points;
	[size: string]: any;
}

/** Decimals in saved coordinates. Seven are about a centimeter. */
export const DECIMALS = 7;

export function mapNested<T, U>(nested: Nested<T>, fn: (item: T) => U): Nested<U> {
	return Array.isArray(nested) ? nested.map(n => mapNested(n, fn)) : fn(nested);
}

/** A copy that shares nothing with the original. */
export function copyForm({points, ...sizes}: Form): Form {
	return {...sizes, points: mapNested<LatLng, LatLng>(points, p => p.clone())};
}

/** Whether two forms are the same once they're saved. Turning a shape and turning it back doesn't give the exact numbers. */
export function sameForm({points, ...sizes}: Form, {points: others, ...other}: Form): boolean {
	return JSON.stringify(roundSizes(sizes)) === JSON.stringify(roundSizes(other)) && samePoints(points, others);
}

function samePoints(a: Points, b: Points): boolean {
	const same = (m: number, n: number) => m === n || Math.round(m * 10 ** DECIMALS) === Math.round(n * 10 ** DECIMALS);
	return Array.isArray(a) ?
		Array.isArray(b) && a.length === b.length && a.every((p, i) => samePoints(p, b[i])) :
		!Array.isArray(b) && same(a.lat, b.lat) && same(a.lng, b.lng);
}

/** Rounds sizes for saving. Nine digits are less than a centimeter for a circle as large as a country. */
export function roundSizes(sizes: object): object {
	return Object.fromEntries(Object.entries(sizes).map(([name, size]) =>
		[name, typeof size === 'number' ? Number(size.toPrecision(9)) : size]));
}

/** Every line or ring in a shape. These are the arrays themselves, so changing one changes the shape. */
export function partsOf(points: Points): LatLng[][] {
	if (!Array.isArray(points)) { return [[points]]; }
	return Array.isArray(points[0]) ? points.flatMap(partsOf) : [points as LatLng[]];
}

/**
 * Removes a point. A hole or part that would get too short goes completely.
 * Returns `false` without changing anything if that would leave no shape.
 */
export function removePoint(
	points: Points, part: LatLng[], index: number, {closed, minPoints}: {closed: boolean; minPoints: number}
): boolean {
	if (part.length > minPoints) {
		part.splice(index, 1);
		return true;
	}
	if (!Array.isArray(points)) { return false; }

	// the shape itself, then each polygon of a shape with several
	for (const group of [points, ...points]) {
		const i = Array.isArray(group) ? group.indexOf(part) : -1;
		if (!Array.isArray(group) || i < 0) { continue; }

		if (i > 0 || (!closed && group.length > 1)) { // a hole, or one of several lines
			group.splice(i, 1);
			return true;
		}
		if (group !== points && points.length > 1) { // the outline of one polygon out of several: its holes go too
			points.splice(points.indexOf(group), 1);
			return true;
		}
	}
	return false;
}
