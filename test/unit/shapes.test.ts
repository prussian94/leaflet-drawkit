import {LatLng} from 'leaflet';
import {describe, expect, test, vi} from 'vitest';
import {shortest} from '../../src/geo/angle.ts';
import {Ground} from '../../src/geo/ground.ts';
import {areaOf, lengthOf} from '../../src/geo/measure.ts';
import {Arc, Arrow, Corridor, defineShape, Ellipse, Orbit, Sector} from '../../src/shapes/index.ts';

vi.mock('leaflet', () => import('leaflet-v2')); // Leaflet 1.9 needs a browser

const ground = new Ground(), RADIUS = 6371000;
const distance = (a: LatLng, b: LatLng) => ground.distance(a, b);
/** The area of a round piece of the globe with this radius. */
const cap = (radius: number) => 4 * Math.PI * (RADIUS * Math.sin(radius / RADIUS / 2)) ** 2;

describe('sizes around the world', () => {
	// a mistake can look right in Istanbul and only show elsewhere
	const places: LatLng[] = [];
	for (let lat = -75; lat <= 75; lat += 15) {
		for (let lng = -165; lng <= 180; lng += 30) { places.push(new LatLng(lat, lng)); }
	}

	/** The largest difference between what a shape has and what it should have, over all places, as a share. */
	const worst = (check: (place: LatLng) => [is: number, should: number][]) =>
		Math.max(...places.flatMap(place => check(place).map(([is, should]) => Math.abs(is / should - 1))));

	const ringOf = (shape: {getLatLngs(): unknown}) => (shape.getLatLngs() as LatLng[][])[0];
	const MOST = 0.002;

	test.each([50, 1000, 100_000])('an ellipse of %d m', size => {
		expect(worst(center => [0, 35, 90, 200].flatMap((rotation): [number, number][] => {
			const ring = ringOf(new Ellipse(center, {radiusX: size, radiusY: size / 3, rotation}));
			const across = ground.destination(center, size, rotation + 90), along = ground.destination(center, size / 3, rotation);
			const nearest = (to: LatLng) => size + Math.min(...ring.map(p => distance(p, to)));
			return [[areaOf(ring, RADIUS), Math.PI * size * size / 3], [nearest(across), size], [nearest(along), size]];
		}))).toBeLessThan(MOST);
	});

	test.each([[0, 50], [0, 1000], [500, 1000], [95_000, 100_000], [0, 1_000_000], [300_000, 1_000_000]])('a sector from %d to %d m', (
		innerRadius, outerRadius
	) => {
		const around = (radius: number) => 2 * Math.PI * RADIUS * Math.sin(radius / RADIUS);
		expect(worst(center => [[0, 90], [300, 20], [10, 250], [40, 41]].flatMap(([start, end]): [number, number][] => {
			const ring = ringOf(new Sector(center, {innerRadius, outerRadius, start, end})), share = (end - start + 360) % 360 / 360;
			return [
				[areaOf(ring, RADIUS), (cap(outerRadius) - cap(innerRadius)) * share],
				[lengthOf(ring, true, distance), 2 * (outerRadius - innerRadius) + (around(outerRadius) + around(innerRadius)) * share]
			];
		}))).toBeLessThan(MOST);
	});

	test.each([50, 1000, 100_000])('an arc of %d m', radius => {
		expect(worst(center => [[0, 90], [300, 20], [10, 250]].flatMap(([start, end]): [number, number][] => {
			const line = new Arc(center, {radiusX: radius, radiusY: radius, start, end}).getLatLngs() as LatLng[];
			const length = 2 * Math.PI * RADIUS * Math.sin(radius / RADIUS) * ((end - start + 360) % 360) / 360;
			return [[lengthOf(line, false, distance), length], ...line.map((p): [number, number] => [distance(center, p), radius])];
		}))).toBeLessThan(MOST);
	});

	test.each([[2000, 500], [500, 2000], [100_000, 30_000]])('an orbit of %d by %d m', (length, width) => {
		expect(worst(a => [20, 90, 215].flatMap((direction): [number, number][] => {
			const b = ground.destination(a, length, direction), ring = ringOf(new Orbit([a, b], {width}));
			return [[areaOf(ring, RADIUS), length * width + Math.PI * width ** 2 / 4], [lengthOf(ring, true, distance), 2 * length + Math.PI * width]];
		}))).toBeLessThan(MOST);
	});

	test.each([[2000, 500], [50_000, 15_000]])('an orbit with bends, of %d by %d m', (length, width) => {
		const turns = [50, -110, 80], half = width / 2, bends = turns.map(turn => Math.abs(turn) * Math.PI / 180);
		// a round corner on the outside of each bend, but the inside is shorter
		const more = bends.reduce((sum, bend) => sum + bend - 2 * Math.tan(bend / 2), 0);
		expect(worst(a => [20, 215].flatMap((direction): [number, number][] => {
			const line = [a];
			for (const turn of [0, ...turns]) { line.push(ground.destination(line[line.length - 1], length, direction += turn)); }
			const ring = ringOf(new Orbit(line, {width}));
			return [
				[areaOf(ring, RADIUS), 4 * length * width + half ** 2 * (Math.PI + more / 2)],
				[lengthOf(ring, true, distance), 8 * length + half * (2 * Math.PI + more)]
			];
		}))).toBeLessThan(MOST);
	});

	test.each([[2000, 100], [50_000, 5000]])('an arrow of %d by %d m', (length, width) => {
		expect(worst(a => [20, 90, 215].flatMap((direction): [number, number][] => {
			const tip = ground.destination(a, length, direction), ring = ringOf(new Arrow([a, tip], {width}));
			const head = ring.indexOf(tip); // it ends at the last point
			// the shaft is as wide as it should be, and the head is twice as wide and 1.5 times that long
			return [
				[distance(ring[0], ring[ring.length - 1]), width], [distance(ring[head - 1], ring[head + 1]), 2 * width],
				[areaOf(ring, RADIUS), (length - 1.5 * width) * width + 1.5 * width * width]
			];
		}))).toBeLessThan(MOST);
	});

	test.each([[2000, 100], [50_000, 5000]])('a corridor of %d by %d m', (length, width) => {
		expect(worst(a => [20, 90, 215].map((direction): [number, number] => {
			const bend = ground.destination(a, length, direction), end = ground.destination(bend, length, direction + 50);
			return [areaOf(ringOf(new Corridor([a, bend, end], {width})), RADIUS), 2 * length * width];
		}))).toBeLessThan(MOST);
	});
});

describe('shapes with sizes', () => {
	const center = new LatLng(41, 29);

	test('keep their sizes out of the options, and take new ones', () => {
		const sector = new Sector([41, 29], {outerRadius: 500, color: 'red'});
		expect(sector.form).toEqual({points: [center], innerRadius: 0, outerRadius: 500, start: 0, end: 90});
		expect(sector.options).toMatchObject({color: 'red'});
		expect(sector.options).not.toHaveProperty('outerRadius');

		const before = sector.getLatLngs();
		expect(sector.setForm({innerRadius: 200, end: 180}).form)
			.toEqual({points: [center], innerRadius: 200, outerRadius: 500, start: 0, end: 180});
		expect(sector.getLatLngs()).not.toEqual(before);
		expect(sector.setForm({points: [42, 30]}).form.points).toEqual([new LatLng(42, 30)]);
	});

	test('save what GeoJSON has no place for in the properties', () => {
		const corridor = new Corridor([[41, 29], [41.1, 29.1]], {width: 1234.56789012});
		expect(corridor.toGeoJSON()).toEqual({
			type: 'Feature',
			geometry: {type: 'LineString', coordinates: [[29, 41], [29.1, 41.1]]},
			properties: {shape: {type: 'corridor', width: 1234.56789}}
		});
		expect(new Ellipse(center).toGeoJSON()).toMatchObject({
			geometry: {type: 'Point', coordinates: [29, 41]},
			properties: {shape: {type: 'ellipse', radiusX: 1000, radiusY: 500, rotation: 0}}
		});
	});

	test('a sector all the way around is a circle, or a ring with a hole', () => {
		const ringsOf = (innerRadius: number) =>
			(new Sector(center, {innerRadius, outerRadius: 1000, start: 40, end: 400}).getLatLngs() as LatLng[][])
				.map(ring => [ring.length, ...new Set(ring.map(p => Math.round(distance(center, p))))]);
		expect(ringsOf(0)).toEqual([[128, 1000]]);
		expect(ringsOf(300)).toEqual([[128, 1000], [128, 300]]);
	});

	test('a sector looks the same when an app mixes up its radii', () => {
		for (const end of [90, 360]) {
			const [a, b] = [[300, 800], [800, 300]].map(([innerRadius, outerRadius]) => new Sector(center, {innerRadius, outerRadius, end}));
			expect(a.getLatLngs()).toEqual(b.getLatLngs());
		}
	});

	test('nothing goes wrong without a size or with points at the same place', () => {
		const points = [center, center];
		for (const shape of [
			new Ellipse(center, {radiusX: 0, radiusY: 0}), new Sector(center, {outerRadius: 0}), new Arc(center, {radiusX: 0, radiusY: 0}),
			new Orbit(points), new Corridor(points), new Arrow(points), new Arrow(points, {width: 100}), new Corridor([center])
		]) {
			for (const p of (shape.getLatLngs() as LatLng[]).flat(2)) { expect(Number.isFinite(p.lat + p.lng)).toBe(true); }
		}
	});
});

test('an app can add its own shape', () => {
	const Star = defineShape({
		type: 'star',
		sizes: {radius: 100, corners: 5},
		outline: ({points: [middle], radius, corners}, ground) => Array.from({length: 2 * corners}, (_, i) =>
			ground.destination(middle, i % 2 ? radius / 2 : radius, i * 180 / corners))
	});
	const star = new Star([41, 29], {corners: 6}), [ring] = star.getLatLngs() as LatLng[][];
	expect(ring).toHaveLength(12);
	expect(star.toGeoJSON().properties).toEqual({shape: {type: 'star', radius: 100, corners: 6}});
	expect(Math.abs(shortest(ground.bearing(new LatLng(41, 29), ring[2]) - 60))).toBeLessThan(1e-6);
});
