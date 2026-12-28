import type {LatLng} from 'leaflet';
import {inSteps, RADIANS, turned} from '../geo/angle.ts';
import type {Ground} from '../geo/ground.ts';
import {arcOf, type Ellipse} from '../geo/round.ts';
import {shapeFrom, type HandleDefinition, type ShapeForm, type Sizes} from './define.ts';

/** How far a place is from the center in a direction. That's less than 0 for a place on the other side. */
export const along = ([center]: readonly LatLng[], to: LatLng, direction: number, ground: Ground): number =>
	ground.distance(center, to) * Math.cos((ground.bearing(center, to) - direction) * RADIANS);

/**
 * The handle that turns a shape around its center. It's above a place on the edge, which turns with the shape. `names` are
 * the directions that change, and Shift rounds the first one.
 */
export function turnHandle<S extends Sizes>(
	names: readonly (keyof S & string)[], edge: (form: ShapeForm<S>, ground: Ground) => LatLng
): HandleDefinition<S> {
	const turn = (form: ShapeForm<S>, to: (now: number) => number) => {
		const now: number = form[names[0]], change = to(now) - now;
		return Object.fromEntries(names.map(name => [name, turned(form[name] + change)])) as Partial<S>;
	};
	return {
		name: 'rotate',
		kind: 'rotate',
		sets: names,
		at: edge,
		pull(form, to, ground, {lock}) {
			const {points: [center]} = form, change = ground.bearing(center, to) - ground.bearing(center, edge(form, ground));
			return turn(form, now => inSteps(now + change, lock));
		},
		step: (form, steps) => turn(form, now => Math.round(now) + steps)
	};
}

/** The handles on two opposite sides, which change one radius. With Shift, the other one keeps the proportions. */
const radiusHandles = (size: 'radiusX' | 'radiusY', other: 'radiusX' | 'radiusY', turn: number): HandleDefinition<Ellipse> => ({
	name: ['edge', 'edge'],
	sets: size,
	at: ({points: [center], rotation, [size]: radius}, ground) =>
		[turn, turn + 180].map(angle => ground.destination(center, radius, rotation + angle)),
	pull(form, to, ground, {lock}) {
		const radius = Math.max(Math.abs(along(form.points, to, form.rotation + turn, ground)), ground.pixel(to));
		return {[size]: radius, ...lock && {[other]: radius * form[other] / (form[size] || 1)}};
	}
});

export const ellipse = shapeFrom<Ellipse>({
	type: 'ellipse',
	sizes: {radiusX: 1000, radiusY: 500, rotation: 0},
	style: {smoothFactor: 0.2},
	outline: (form, ground) =>
		arcOf(form.points[0], {...form, start: form.rotation, end: form.rotation + 360}, ground).slice(1), // back at the start
	handles: [
		radiusHandles('radiusY', 'radiusX', 0),
		radiusHandles('radiusX', 'radiusY', 90),
		turnHandle(['rotation'], ({points: [center], radiusY, rotation}, ground) => ground.destination(center, radiusY, rotation))
	],
	steps: [{
		hint: 'setSize',
		kind: 'corner',
		sets: ['radiusX', 'radiusY'],
		fields: ['radiusX', 'radiusY', 'rotation'],
		pull({points, rotation}, to, ground, {lock}) {
			const [radiusX, radiusY] = [90, 0].map(turn =>
				Math.max(Math.abs(along(points, to, rotation + turn, ground)), ground.pixel(to)));
			const larger = Math.max(radiusX, radiusY);
			return lock ? {radiusX: larger, radiusY: larger} : {radiusX, radiusY};
		}
	}],
	measure: ({radiusX, radiusY, rotation}, _, outline) => ({radiusX, radiusY, rotation: turned(rotation), ...outline()})
});
