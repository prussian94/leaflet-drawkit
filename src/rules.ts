import type {LatLng, Layer, Map as LeafletMap} from 'leaflet';
import {crosses, type XY} from './geo/screen.ts';
import type {Corner} from './shapes/index.ts';

/**
 * What a line, a polygon, an arrow or a corridor has to keep to, while it's drawn and when it's edited. These go with the
 * Leaflet options of a shape, and stay in there.
 */
export interface Rules {
	/** The most points in a line, or in each ring of a polygon. A drawing with this many is done with its points. */
	maxPoints?: number;
	/** Whether edges can cross each other. They can, unless this is `false`. */
	allowSelfIntersection?: boolean;
}

export const rulesOf = (layer: Layer): Rules => layer.options as Rules;

/** Whether the edges at one point cross any others. `closed` adds the edge from the last point of each part to its first. */
export function crossesAt(parts: LatLng[][], {part, index}: Corner, closed: boolean, map: LeafletMap): boolean {
	return crosses(parts.map(line => line.map(p => map.project(p, 0))), part, index, closed);
}

/** Whether the edges of a line cross any others, from the one that ends at this point on. */
export function crossesFrom(line: readonly LatLng[], start: number, map: LeafletMap): boolean {
	const all: XY[] = line.map(p => map.project(p, 0));
	return all.some((_, i) => i >= start && crosses([all.slice(0, i + 1)], 0, i, false));
}
