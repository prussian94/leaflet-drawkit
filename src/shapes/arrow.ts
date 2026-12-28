import type {LatLng} from 'leaflet';
import type {Ground} from '../geo/ground.ts';
import {sidesOf} from '../geo/strip.ts';
import {strip, widthHandle} from './corridor.ts';
import {fieldFor, shapeFrom} from './define.ts';

/** The head of an arrow without a width: the length of its two lines in pixels, and their angle. */
const LINES = {length: 15, angle: 30};
/** The head of a wide arrow, compared to the width of its shaft. */
const HEAD = {width: 2, length: 1.5};
/** Closer to the line than this many pixels, the pointer takes the width away. */
const NO_WIDTH = 5;

/** Separate lines, each with two points. */
function plainArrow(points: readonly LatLng[], ground: Ground): LatLng[][] {
	const [before, tip] = points.slice(-2), back = ground.heading(tip, before), length = LINES.length * ground.pixel(tip);
	return [
		...points.slice(1).map((p, i) => [points[i], p]),
		...[-LINES.angle, LINES.angle].map(angle => [tip, ground.destination(tip, length, back + angle)])
	];
}

export const arrow = shapeFrom({
	...strip,
	type: 'arrow',
	sizes: {width: 0},
	start: undefined, // it's thin until people pull it wider
	outline({points, width}, ground) {
		const line = points.filter((p, i) => !i || !p.equals(points[i - 1])), [before, tip] = line.slice(-2);
		if (!tip) { return []; }
		if (!width) { return plainArrow(line, ground); }

		// the head ends at the last point, and it's never longer than the last edge
		const share = Math.min(1, HEAD.length * width / ground.distance(before, tip)), neck = ground.between(tip, before, share);
		const [left, right] = sidesOf([...line.slice(0, -1), neck], width, ground), forward = ground.heading(neck, tip);
		const [a, b] = [-90, 90].map(side => ground.destination(neck, HEAD.width * width / 2, forward + side));
		return [...left, a, tip, b, ...right.reverse()];
	},
	handles: [{
		...widthHandle,
		pull(form, to, ground, drag) {
			const wide = widthHandle.pull(form, to, ground, drag);
			return Number(wide.width) < 2 * NO_WIDTH * ground.pixel(to) ? {width: 0} : wide;
		}
	}],
	guides: ({points, width}) => width ? [points] : [],
	fields: [{...fieldFor<{width: number}>('width'), set: (_, width) => width < 0 ? undefined : {width}}]
});
