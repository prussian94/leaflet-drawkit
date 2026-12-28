import {sidesOf} from '../geo/strip.ts';
import {strip} from './corridor.ts';
import {shapeFrom} from './define.ts';

/** Everything that isn't further away from a line than half the width. With two points, that's a racetrack. */
export const orbit = shapeFrom({
	...strip,
	type: 'orbit',
	style: {...strip.style, smoothFactor: 0.2}, // Leaflet leaves out so many points that round ends would have corners
	outline({points, width}, ground) {
		const [left, right] = sidesOf(points, width, ground, true);
		return points.length > 1 ? [...left, ...right.reverse()] : [];
	},
	measure: (form, ground, outline) => ({...strip.measure(form, ground), ...outline()})
});
