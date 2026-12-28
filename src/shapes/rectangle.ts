import * as L from 'leaflet';
import type {LatLng, Map as LeafletMap} from 'leaflet';
import {inSteps, RADIANS, turned} from '../geo/angle.ts';
import {boxOf, CORNERS, cornersOf, pointOf, resize, type Box} from '../geo/box.ts';
import type {Form} from '../geo/points.ts';
import {layerPoint} from '../leaflet.ts';
import {sizeFrom} from './define.ts';
import {polygon} from './path.ts';
import {above, type ShapeType, type Values} from './shape.ts';

/** The groups of handles after the corners. */
const SIDES = 1, ROTATE = 2;
/** How far the corners in saved data can be off, compared to the size of the rectangle. */
const TOLERANCE = 0.01;
/** The same in degrees, because saving rounds them. */
const ROUNDING = 3e-7;
/** The smallest width and height, in meters. */
const LEAST = 1e-6;

const ringOf = (form: Form) => (form.points as LatLng[][])[0];

/** The rectangle in pixels at zoom 0. It has right angles on the map, so that it looks like a rectangle. */
function boxIn(form: Form, map: LeafletMap): Box {
	return boxOf(ringOf(form).map(p => map.project(p, 0)));
}

/** Moves the corners to where a box is. */
function withBox(form: Form, box: Box, map: LeafletMap): Form {
	const ring = ringOf(form);
	return {points: [cornersOf(box).map(({x, y}, i) => {
		const {lat, lng} = map.unproject([x, y], 0);
		return new L.LatLng(lat, lng, ring[i].alt);
	})]};
}

/** The width and the height in meters. They're measured through the middle, as a web map stretches the side closer to a pole. */
function sizeOf(box: Box, map: LeafletMap): [width: number, height: number] {
	const at = (x: number, y: number) => {
		const p = pointOf(box, x, y);
		return map.unproject([p.x, p.y], 0);
	};
	const center = at(0, 0);
	return [
		map.distance(at(-1, 0), center) + map.distance(center, at(1, 0)),
		map.distance(at(0, -1), center) + map.distance(center, at(0, 1))
	];
}

/**
 * Gives a box a size in meters, or only a width or a height. That's almost right after one round, and a few more make it exact. `x` and `y` say which of its points stays where it
 * is, like the corners in `box.ts`. By default, that's its center.
 */
function withSize(box: Box, {width, height}: Partial<Values>, map: LeafletMap, x = 0, y = 0): Box {
	const fixed = pointOf(box, x, y), change = (to: number | undefined, now: number) => to === undefined ? 1 : Math.max(to, LEAST) / now;
	for (let i = 0; i < 20; i++) { // for a rectangle as large as a country, it takes more than a few
		const now = sizeOf(box, map), changes = [change(width, now[0]), change(height, now[1])];
		box = {...box, width: box.width * changes[0], height: box.height * changes[1]};
		box.center = pointOf({...box, center: fixed}, -x, -y);
		if (changes.every(by => Math.abs(by - 1) < 1e-9)) { break; }
	}
	return box;
}

/** Gives a box that was moved or turned the size in meters that it had before. */
function keepSize(box: Box, before: Box, map: LeafletMap): Box {
	const [width, height] = sizeOf(before, map);
	return withSize(box, {width, height}, map);
}

/** A pixel on the screen, at zoom 0. */
const pixelOf = (map: LeafletMap) => 1 / map.getZoomScale(map.getZoom(), 0);

/** An angle in degrees, from 0 to 360. Without rounding, a tiny bit less than 0 would be almost 360. */
const degrees = (angle: number) => turned(Math.round(angle / RADIANS * 1e6) / 1e6);

export const rectangle: ShapeType = {
	...polygon,
	type: 'rectangle',
	tool: 'drag',
	hint: 'rectangleStart',
	edges: false,
	minPoints: 4,
	maxPoints: 4,
	handles: [['side', 'side', 'side', 'side'], ['rotate']],
	sizes: ['width', 'height', 'rotation'],
	steps: [{
		hint: 'rectangleEnd',
		kind: 'corner',
		sets: ['width', 'height'],
		fields: ['width', 'height', 'rotation'],
		pull(form, to, map, lock, _last, {rotation = 0, ...size}) {
			const start = {center: map.project(ringOf(form)[0], 0), width: 0, height: 0, angle: rotation * RADIANS};
			const {box, index} = resize(start, 'corner', 2, map.project(to, 0), pixelOf(map), lock ? 1 : undefined);
			const [x, y] = CORNERS[index]; // the opposite corner stays
			return withBox(form, withSize(box, size, map, -x, -y), map);
		}
	}],

	/** With both sizes, it's around the point. */
	start([p], sizes, map) {
		const form = {points: [[p, p, p, p]]}, {width, height, rotation = 0} = sizes as Values, pixel = pixelOf(map);
		if (!width || !height) { return form; }
		const box = {center: map.project(p, 0), width: pixel, height: pixel, angle: rotation * RADIANS};
		return withBox(form, withSize(box, {width, height}, map), map);
	},

	is: layer => layer instanceof L.Rectangle,

	create: ({points}, options) => {
		const corners = points as LatLng[][];
		return new L.Rectangle(new L.LatLngBounds(corners[0]), options).setLatLngs(corners);
	},

	fields(form, map) {
		const size = rectangle.measure(form, map);
		return (['width', 'height', 'rotation'] as const).map(name =>
			({name, group: name, unit: name === 'rotation' ? 'angle' : 'length', value: size[name] ?? 0}));
	},

	enter(form, name, value, map) {
		const sizes = sizeFrom(name, value);
		return sizes && rectangle.resize?.(form, sizes, map);
	},

	/** Its center stays where it is. */
	resize(form, sizes, map) {
		const box = boxIn(form, map), [width, height] = sizeOf(box, map), {rotation} = sizes as Values;
		const angle = rotation === undefined ? box.angle : rotation * RADIANS;
		return withBox(form, withSize({...box, angle}, {width, height, ...sizes}, map), map);
	},

	measure(form, map) {
		const box = boxIn(form, map), [width, height] = sizeOf(box, map);
		return {width, height, rotation: degrees(box.angle), ...polygon.measure(form, map)};
	},

	onScreen(layer, map) {
		const corners = ringOf(rectangle.getForm(layer)).map(p => layerPoint(map, p)), box = boxOf(corners), angle = degrees(box.angle);
		const [left, top, right, bottom] = [pointOf(box, -1, 0), pointOf(box, 0, 1), pointOf(box, 1, 0), pointOf(box, 0, -1)];
		return {
			outline: [corners],
			closed: true,
			handles: [
				corners.map(({x, y}, i) => ({x, y, angle: angle + 135 + 90 * i})),
				[left, top, right, bottom].map((p, i) => ({...p, kind: 'side', angle: angle + 180 + 90 * i})),
				[above(top, box.center)]
			]
		};
	},

	move(form, {part, index}, to, map, lock) {
		const box = boxIn(form, map), {center, width, height} = box, at = map.project(to, 0);
		if (part === ROTATE) { // the handle is above the center when the rectangle isn't turned
			const angle = inSteps(Math.atan2(at.x - center.x, center.y - at.y) / RADIANS, !!lock) * RADIANS;
			return {form: withBox(form, keepSize({...box, angle}, box, map), map), corner: {part, index}};
		}
		// Shift keeps the proportions, and gives a square while drawing
		const ratio = lock ? width && height ? width / height : 1 : undefined;
		const pulled = resize(box, part === SIDES ? 'side' : 'corner', index, at, pixelOf(map), ratio);
		return {form: withBox(form, pulled.box, map), corner: {part, index: pulled.index}};
	},

	shift(form, way, map) {
		const box = boxIn(form, map), {center} = box;
		return withBox(form, keepSize({...box, center: {x: center.x + way.x, y: center.y + way.y}}, box, map), map);
	},

	step(form, {part}, steps, map) {
		if (part !== ROTATE) { return undefined; }
		const box = boxIn(form, map), angle = (Math.round(box.angle / RADIANS) + steps) * RADIANS;
		return withBox(form, keepSize({...box, angle}, box, map), map);
	},

	save: () => ({}),

	/** If the data was changed somewhere else, so that it's no rectangle any more, it's a polygon. */
	read(geometry, points, saved, map) {
		if (geometry !== 'Polygon' || saved?.type !== 'rectangle') { return undefined; }
		const rings = points as LatLng[][];
		if (rings.length !== 1 || rings[0].length !== 5) { return undefined; }

		let corners = rings[0].slice(0, 4);
		const [a, b, c] = corners.map(p => map.project(p, 0));
		// some programs turn all rings the other way around
		if ((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) < 0) { corners = [corners[0], corners[3], corners[2], corners[1]]; }

		const form = {points: [corners]}, box = boxIn(form, map), {lat, lng} = corners[0];
		const rounding = map.project(new L.LatLng(lat + ROUNDING, lng + ROUNDING), 0).distanceTo(map.project(corners[0], 0));
		const most = rounding + TOLERANCE * (box.width + box.height);
		return cornersOf(box).every(({x, y}, i) => map.project(corners[i], 0).distanceTo([x, y]) <= most) ? form : undefined;
	}
};
