import type {LatLng} from 'leaflet';
import {inSteps, turned} from '../geo/angle.ts';
import type {Ground} from '../geo/ground.ts';
import {arcOf, NO_ANGLE, sweepOf, swing, type Ends} from '../geo/round.ts';
import {isCoarse} from '../input.ts';
import {fieldFor, shapeFrom, type Drag, type FieldDefinition, type HandleDefinition, type ShapeForm} from './define.ts';
import {turnHandle} from './ellipse.ts';
import type {Measurements} from './shape.ts';

/** How many meters of a side can be straight on the map. Longer sides get more points. */
const STRAIGHT = 10000;

/**
 * Closer to the center than this many pixels, there's no inner radius. The handle for it stays that far away, because
 * the center has one too.
 */
const CENTER = {mouse: 16, touch: 24};

/** The place on the edge of a shape in a direction. */
type Edge<S> = (form: ShapeForm<S>, direction: number, ground: Ground) => LatLng;

/** The direction of the middle of an arc. */
export const middleOf = (ends: Ends): number => ends.start + sweepOf(ends) / 2;

/** The radius when the pointer is at a place. It's a pixel at least. */
export const radiusTo = ([center]: readonly LatLng[], to: LatLng, ground: Ground): number =>
	Math.max(ground.distance(center, to), ground.pixel(to));

/** The first step of drawing an arc says where it starts, and it has no angle yet. */
export function startAt([center]: readonly LatLng[], to: LatLng, ground: Ground, lock: boolean): Ends {
	const start = turned(inSteps(ground.bearing(center, to), lock));
	return {start, end: start + NO_ANGLE};
}

/** The second step says where it ends, unless people have typed that. */
export const endAt = (
	{points: [center], start, end}: ShapeForm<Ends>, to: LatLng, ground: Ground, {fixed, last, lock}: Drag<Ends>
): Ends => 'angle' in fixed || 'end' in fixed ? {start, end} : swing(start, ground.bearing(center, to), last, true, lock);

/** The handles at both ends of an arc. */
export const endHandles = <S extends Ends>(edge: Edge<S>): HandleDefinition<S> => ({
	name: ['start', 'end'],
	sets: ['start', 'end'],
	at: (form, ground) => [form.start, form.end].map(direction => edge(form, direction, ground)),
	pull: ({points: [center], start, end}, to, ground, {index, last, lock}) =>
		swing(index ? start : end, ground.bearing(center, to), last, index > 0, lock) as Partial<S>,
	step(form, steps, index) {
		const {start, end} = form as Ends, moved = index ? end : start, turn = Math.round(moved) + steps - moved;
		const angle = Math.max(1, Math.min(360, sweepOf(form) + (index ? turn : -turn)));
		return (index ? {end: turned(start + angle)} : {start: turned(end - angle)}) as Partial<S>;
	}
});

/** The angle of an arc, and the directions of both ends. */
export const endFields = <S extends Ends>(): FieldDefinition<S>[] => [
	{
		name: 'angle',
		unit: 'angle',
		get: sweepOf,
		set: ({start}, angle) => (angle > 0 && angle <= 360 ? {end: turned(start + angle)} : undefined) as Partial<S> | undefined
	},
	{
		...fieldFor<S>('start'),
		// while drawing, it has no angle yet
		set: (form, start) => ({start: turned(start), ...sweepOf(form) > NO_ANGLE ? {} : {end: turned(start) + NO_ANGLE}}) as Partial<S>
	},
	fieldFor<S>('end')
];

/** What there is to measure besides the outline. Without an angle, that's only the radius and the direction. */
export function measureArc(ends: Ends, radii: Measurements, outline: () => Measurements): Measurements {
	const angle = sweepOf(ends), start = turned(ends.start);
	return angle > NO_ANGLE ? {...radii, angle, direction: [start, turned(ends.end)], ...outline()} : {...radii, direction: [start]};
}

type Radii = {innerRadius: number; outerRadius: number};
type Sector = Radii & Ends;

/** The radii, the smaller one first. An app could have mixed them up. */
const radiiOf = ({innerRadius: a, outerRadius: b}: Radii): [inner: number, outer: number] => a < b ? [a, b] : [b, a];

/** That distance on this device. */
const centerSize = () => isCoarse() ? CENTER.touch : CENTER.mouse;

/** The inner radius when the pointer is at a place. */
function innerTo(points: readonly LatLng[], to: LatLng, ground: Ground): number {
	const radius = radiusTo(points, to, ground);
	return radius < centerSize() * ground.pixel(to) ? 0 : radius;
}

/** Both radii when the pointer has hold of one of them. The other one is `fixed`, and past that, they change places. */
function radiiTo(points: readonly LatLng[], fixed: number, to: LatLng, ground: Ground): Radii {
	const innerRadius = Math.min(fixed, innerTo(points, to, ground));
	return {innerRadius, outerRadius: Math.max(fixed, radiusTo(points, to, ground), innerRadius + ground.pixel(to))};
}

const radiusFields: FieldDefinition<Sector>[] = [
	{
		...fieldFor<Sector>('innerRadius'),
		set(form, innerRadius) {
			const [, outer] = radiiOf(form), isStart = sweepOf(form) <= NO_ANGLE; // then the outer radius comes later
			return innerRadius >= 0 && (isStart || innerRadius < outer) ?
				{innerRadius, outerRadius: Math.max(innerRadius, outer)} : undefined;
		}
	},
	{
		...fieldFor<Sector>('outerRadius'),
		set(form, outerRadius) {
			const [innerRadius] = radiiOf(form);
			return outerRadius > innerRadius ? {innerRadius, outerRadius} : undefined;
		}
	}
];

/** The middle of the outer edge. */
const top = (form: ShapeForm<Sector>, ground: Ground) => ground.destination(form.points[0], radiiOf(form)[1], middleOf(form));

/** A slice of a ring. Without an inner radius, it's a slice of a pie. */
export const sector = shapeFrom<Sector>({
	type: 'sector',
	sizes: {innerRadius: 0, outerRadius: 1000, start: 0, end: 90},
	style: {smoothFactor: 0.2},
	outline(form, ground) {
		const {points: [center], start, end} = form, [inner, outer] = radiiOf(form);
		const arc = (radius: number) => arcOf(center, {radiusX: radius, radiusY: radius, rotation: 0, start, end}, ground);
		if (sweepOf(form) === 360) { return (inner ? [outer, inner] : [outer]).map(radius => arc(radius).slice(1)); }
		// The shortest way on the ground isn't straight on a web map. With these points, the area is right for large sectors too.
		const pieces = Math.ceil(Math.sqrt((outer - inner) / STRAIGHT)) || 1;
		const side = (direction: number) => Array.from({length: pieces - 1}, (_, i) =>
			ground.destination(center, inner + (outer - inner) * (i + 1) / pieces, direction));
		return [...side(start), ...arc(outer), ...side(end).reverse(), ...inner ? arc(inner).reverse() : [center]];
	},
	handles: [
		endHandles((form, direction, ground) =>
			ground.destination(form.points[0], (form.innerRadius + form.outerRadius) / 2, direction)),
		{
			name: ['outerRadius', 'innerRadius'],
			sets: ['outerRadius', 'innerRadius'],
			at(form, ground) {
				const {points: [center]} = form, [inner] = radiiOf(form);
				return [top(form, ground), ground.destination(center, Math.max(inner, centerSize() * ground.pixel(center)), middleOf(form))];
			},
			pull(form, to, ground, {index}) {
				const [inner, outer] = radiiOf(form);
				return radiiTo(form.points, index ? outer : inner, to, ground);
			}
		},
		turnHandle(['start', 'end'], top)
	],
	guides(form, ground) {
		const {points: [center], start, end} = form, [inner] = radiiOf(form);
		const [a, b] = [start, end].map(direction => ground.destination(center, inner, direction));
		return inner ? [[a, center, b]] : [];
	},
	fields: [...radiusFields, ...endFields<Sector>()],
	steps: [{
		hint: 'setInner',
		sets: ['innerRadius', 'start'],
		pull({points}, to, ground, {fixed: {outerRadius: most = Infinity}, lock}) { // an app can say how large it is
			const innerRadius = Math.max(0, Math.min(innerTo(points, to, ground), most - ground.pixel(to)));
			return {innerRadius, outerRadius: radiusTo(points, to, ground), ...startAt(points, to, ground, lock)};
		}
	}, {
		hint: 'setOuter',
		sets: ['outerRadius', 'end'],
		fields: ['outerRadius', 'angle', 'end'],
		pull: (form, to, ground, drag) => ({
			...'outerRadius' in drag.fixed ? {} : radiiTo(form.points, form.innerRadius, to, ground), ...endAt(form, to, ground, drag)
		})
	}],
	measure(form, _, outline) {
		const [innerRadius, outerRadius] = radiiOf(form);
		return measureArc(form, sweepOf(form) > NO_ANGLE ? {innerRadius, outerRadius} : {innerRadius}, outline);
	}
});
