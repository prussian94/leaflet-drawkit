import * as L from 'leaflet';
import type {LatLng, Map as LeafletMap, Point} from 'leaflet';
import {earthRadius, isWebMercator, projectionOf} from '../leaflet.ts';
import {RADIANS, turned} from './angle.ts';
import type {XY} from './screen.ts';

/** Web maps, for shapes that aren't on a map yet. */
const webMercator = {
	project: ({lat, lng}: LatLng): XY => ({x: lng * RADIANS, y: Math.asinh(Math.tan(lat * RADIANS))}),
	unproject: ({x, y}: XY) => new L.LatLng(Math.atan(Math.sinh(y)) / RADIANS, x / RADIANS)
};

/**
 * Distances and directions on the ground. Lengths are in meters. Directions are in degrees clockwise from north. On a
 * flat map, such as a floor plan, lengths are in the map's own units, and north is up.
 */
export class Ground {
	/** Whether something was measured in pixels. Then it's another length after the map zooms. @internal */
	hasPixels = false;
	/** The radius of the Earth. A flat map has none. @internal */
	readonly radius: number | undefined;
	private readonly projection: {project(latlng: LatLng): XY; unproject(point: Point): LatLng};

	constructor(private readonly map?: LeafletMap) {
		this.radius = map ? earthRadius(map) : 6371000;
		this.projection = map ? projectionOf(map) : webMercator;
	}

	distance(from: LatLng, to: LatLng): number {
		return this.map ? this.map.distance(from, to) : from.distanceTo(to);
	}

	/** The direction in which the shortest way to another place starts. */
	bearing(from: LatLng, to: LatLng): number {
		if (!this.radius) { return this.directionOnMap(from, to); }
		const lat = from.lat * RADIANS, up = to.lat * RADIANS, right = (to.lng - from.lng) * RADIANS;
		// this way to write the formula is exact for short distances too
		const x = Math.sin(right) * Math.cos(up);
		const y = Math.sin(up - lat) + 2 * Math.sin(lat) * Math.cos(up) * Math.sin(right / 2) ** 2;
		return turned(Math.atan2(x, y) / RADIANS);
	}

	/** The place that's this far away in a direction. */
	destination(from: LatLng, distance: number, bearing: number): LatLng {
		const direction = bearing * RADIANS;
		if (!this.radius) {
			const {x, y} = this.projection.project(from);
			return this.projection.unproject(new L.Point(x + distance * Math.sin(direction), y + distance * Math.cos(direction)));
		}
		const angle = distance / this.radius, lat = from.lat * RADIANS;
		const up = Math.asin(Math.sin(lat) * Math.cos(angle) + Math.cos(lat) * Math.sin(angle) * Math.cos(direction));
		const right = Math.atan2(
			Math.sin(direction) * Math.sin(angle) * Math.cos(lat), Math.cos(angle) - Math.sin(lat) * Math.sin(up));
		return new L.LatLng(up / RADIANS, from.lng + right / RADIANS);
	}

	/** How long a pixel on the screen is at a place. It's 0 while a shape isn't on a map. */
	pixel(at: LatLng): number {
		this.hasPixels = true;
		const {map} = this;
		return map?.getZoom() === undefined ? 0 : map.distance(at, map.unproject(map.project(at).add([1, 0])));
	}

	/** A place on the straight line that the map draws between two others: 0 is the first one, and 1 the second. @internal */
	between(from: LatLng, to: LatLng, share: number): LatLng {
		const a = this.projection.project(from), b = this.projection.project(to);
		return this.projection.unproject(new L.Point(a.x + (b.x - a.x) * share, a.y + (b.y - a.y) * share));
	}

	/** Whether directions on the map are the same as on the ground. Most maps do that, and then it's faster. */
	private get keepsAngles(): boolean { return !this.map || !this.radius || isWebMercator(this.map); }

	/** The direction in which that line starts. It isn't the shortest way. @internal */
	heading(from: LatLng, to: LatLng): number {
		return this.keepsAngles ? this.directionOnMap(from, to) : this.bearing(from, this.between(from, to, 1e-4));
	}

	/**
	 * A place on the straight line that goes in a direction on the map. `to` is how far away it is, or another place that it
	 * should be close to. Returns nothing if the map has no place that far away. @internal
	 */
	along(from: LatLng, heading: number, to: number | LatLng): LatLng | undefined {
		const {projection, radius} = this, start = projection.project(from), angle = heading * RADIANS;
		const near = this.keepsAngles ? null : projection.project(this.destination(from, radius ? 1 : 0, heading));
		const [x, y] = near ? [near.x - start.x, near.y - start.y] : [Math.sin(angle), Math.cos(angle)], unit = Math.hypot(x, y);
		const at = (length: number) => projection.unproject(new L.Point(start.x + x / unit * length, start.y + y / unit * length));
		const lengthTo = (p: XY) => ((p.x - start.x) * x + (p.y - start.y) * y) / unit;
		if (typeof to !== 'number') { return at(Math.abs(lengthTo(projection.project(to)))); }

		// a map isn't equally large everywhere, so this comes closer in a few rounds
		let length = lengthTo(projection.project(this.destination(from, to, heading))), place = at(length);
		for (let i = 0; i < 30; i++) {
			const distance = this.distance(from, place);
			if (Math.abs(distance - to) <= 1e-9 * to) { return place; }
			length *= to / distance;
			place = at(length);
		}
		return Math.abs(this.distance(from, place) - to) <= 1e-6 * to ? place : undefined;
	}

	private directionOnMap(from: LatLng, to: LatLng): number {
		const a = this.projection.project(from), b = this.projection.project(to);
		return turned(Math.atan2(b.x - a.x, b.y - a.y) / RADIANS);
	}

	/** The place on a line that's closest to another place. @internal */
	nearest(line: LatLng[], to: LatLng): LatLng {
		const {projection} = this, p = projection.project(to);
		let [best] = line, bestDistance = Infinity;
		line.slice(1).forEach((end, i) => {
			const a = projection.project(line[i]), b = projection.project(end), x = b.x - a.x, y = b.y - a.y;
			const share = ((p.x - a.x) * x + (p.y - a.y) * y) / (x * x + y * y) || 0;
			const place = this.between(line[i], end, Math.max(0, Math.min(1, share))), distance = this.distance(place, to);
			if (distance < bestDistance) { best = place; bestDistance = distance; }
		});
		return best;
	}
}
