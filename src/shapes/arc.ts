import {turned} from '../geo/angle.ts';
import type {Ground} from '../geo/ground.ts';
import {arcOf, radiusAt, type Ellipse, type Ends} from '../geo/round.ts';
import {fieldFor, shapeFrom, type FieldDefinition, type ShapeForm} from './define.ts';
import {along, turnHandle} from './ellipse.ts';
import {endAt, endFields, endHandles, measureArc, middleOf, radiusTo, startAt} from './sector.ts';

type Arc = Ellipse & Ends;

/** When both radii are closer than this many pixels, they get the same length. Otherwise it would be hard to get a circle back. */
const SNAP = 5;

const edge = (form: ShapeForm<Arc>, direction: number, ground: Ground) =>
	ground.destination(form.points[0], radiusAt(form, direction), direction);

const middle = (form: ShapeForm<Arc>, ground: Ground) => edge(form, middleOf(form), ground);

const isRound = ({radiusX, radiusY}: ShapeForm<Arc>) => radiusX === radiusY;

/** The direction of `radiusY`. As long as both radii are the same, any direction is right, and the middle looks best. */
const axisOf = (form: ShapeForm<Arc>) => isRound(form) ? middleOf(form) : form.rotation;

/** One radius, or two if they aren't the same. */
const radiusFields: FieldDefinition<Arc>[] = [
	{
		...fieldFor<Arc>('radiusX'),
		name: 'radius',
		get: form => isRound(form) ? form.radiusX : undefined,
		set: (_, radius) => radius > 0 ? {radiusX: radius, radiusY: radius} : undefined
	},
	...(['radiusX', 'radiusY'] as const).map(size =>
		({...fieldFor<Arc>(size), get: (form: ShapeForm<Arc>) => isRound(form) ? undefined : form[size]}))
];

/** A curved line. It's part of a circle, or of an ellipse if its radii aren't the same. */
export const arc = shapeFrom<Arc>({
	type: 'arc',
	closed: false,
	sizes: {radiusX: 1000, radiusY: 1000, rotation: 0, start: 0, end: 90},
	style: {smoothFactor: 0.2},
	outline: (form, ground) => arcOf(form.points[0], form, ground),
	handles: [
		endHandles(edge),
		{
			name: 'radius',
			sets: ['radiusX', 'radiusY'],
			at: middle,
			pull(form, to, ground) {
				const {points, radiusX, radiusY} = form, before = radiusAt(form, ground.bearing(points[0], to)) || 1;
				const change = radiusTo(points, to, ground) / before;
				return {radiusX: radiusX * change, radiusY: radiusY * change};
			}
		},
		{
			name: 'radiusX',
			sets: 'radiusX',
			at: (form, ground) => ground.destination(form.points[0], form.radiusX, axisOf(form) + 90),
			stem: ({points: [center]}) => center,
			pull(form, to, ground) {
				const {points, radiusY} = form, axis = axisOf(form), pixel = ground.pixel(to);
				const radius = Math.max(along(points, to, axis + 90, ground), pixel);
				return {radiusX: Math.abs(radius - radiusY) < SNAP * pixel ? radiusY : radius, rotation: turned(axis)};
			}
		},
		turnHandle(['start', 'end', 'rotation'], middle)
	],
	guides: (form, ground) => [[edge(form, form.start, ground), form.points[0], edge(form, form.end, ground)]],
	fields: [...radiusFields, ...endFields<Arc>()],
	steps: [{
		hint: 'setStart',
		sets: ['radiusX', 'radiusY', 'start'],
		fields: ['radius', 'start'],
		pull({points}, to, ground, {lock}) {
			const radius = radiusTo(points, to, ground);
			return {radiusX: radius, radiusY: radius, ...startAt(points, to, ground, lock)};
		}
	}, {hint: 'setEnd', sets: 'end', fields: ['angle', 'end'], pull: endAt}],
	measure: (form, _, outline) => measureArc(form, {radiusX: form.radiusX, radiusY: form.radiusY}, outline)
});
