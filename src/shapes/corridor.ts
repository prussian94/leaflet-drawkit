import type {LatLng} from 'leaflet';
import {shortest} from '../geo/angle.ts';
import type {Ground} from '../geo/ground.ts';
import {lengthOf} from '../geo/measure.ts';
import {sidesOf} from '../geo/strip.ts';
import {shapeFrom, type HandleDefinition, type ShapeForm} from './define.ts';

type Strip = {width: number};

/** How wide a strip is until people set that, in pixels. */
const START = 40;

/** A round number that isn't larger: 1, 2 or 5, with zeros after it or in front of it. */
function rounded(size: number): number {
	const unit = 10 ** Math.floor(Math.log10(size));
	return unit * (size < 2 * unit ? 1 : size < 5 * unit ? 2 : 5);
}

/** A handle on a side of the longest edge. It isn't in the middle, because that's where the handle for adding a point is. */
export const widthHandle: HandleDefinition<Strip> = {
	name: 'width',
	kind: 'side',
	sets: 'width',
	hint: 'setWidth',
	at({points, width}, ground) {
		const lengths = points.slice(1).map((p, i) => ground.distance(points[i], p));
		const longest = lengths.indexOf(Math.max(...lengths)), start = points[longest], end = points[longest + 1];
		const place = ground.between(start, end, 1 / 4), before = points[longest - 1];
		// on the outside of the bend, because the inside of a wide strip has a corner there
		const turnsRight = before && shortest(ground.heading(start, end) - ground.heading(start, before) + 180) > 0;
		return ground.destination(place, width / 2, ground.heading(place, end) + (turnsRight ? -90 : 90));
	},
	pull: ({points}, to, ground) =>
		({width: Math.max(2 * ground.distance(ground.nearest([...points], to), to), ground.pixel(to))})
};

/** What corridors, arrows and orbits have in common: a line with any number of points, and a width. */
export const strip = {
	minPoints: 2,
	maxPoints: Infinity,
	sizes: {width: 1000},
	style: {fillRule: 'nonzero'}, // otherwise there would be holes where it crosses itself
	handles: [widthHandle],
	guides: ({points}: ShapeForm<Strip>) => [points],
	start: ([point]: readonly LatLng[], ground: Ground): Strip => ({width: rounded(START * ground.pixel(point))}),
	/** The length of the line in the middle, and the width. */
	measure({points, width}: ShapeForm<Strip>, ground: Ground) {
		const length = lengthOf([...points], false, (a, b) => ground.distance(a, b));
		return width ? {length, width, area: length * width} : {length};
	}
} as const;

export const corridor = shapeFrom({
	...strip,
	type: 'corridor',
	outline({points, width}, ground) {
		const [left, right] = sidesOf(points, width, ground);
		return left.length > 1 ? [...left, ...right.reverse()] : [];
	}
});
