// Ellipses and parts of them. Directions are in degrees clockwise from north.
import type {LatLng} from 'leaflet';
import {inSteps, RADIANS, shortest, STEP, turned} from './angle.ts';
import type {Ground} from './ground.ts';

/** Corners of a whole circle. That makes its area 0.04% smaller than the real one. */
export const CORNERS = 128;

/** The angle of an arc that only has a start yet, in degrees. */
export const NO_ANGLE = 0.001;

// These are types and not interfaces, because an interface can't be used where any names are fine, as with `Sizes`.

/** Both radii of an ellipse. `radiusY` is the one in the direction of `rotation`, and `radiusX` is at a right angle to it. */
export type Ellipse = {radiusX: number; radiusY: number; rotation: number};

/** The directions of both ends of an arc, which goes clockwise from one to the other. */
export type Ends = {start: number; end: number};

/** The angle of an arc: more than 0 degrees, and 360 for the whole way around. */
export function sweepOf({start, end}: Ends): number {
	return turned(Math.round((end - start) * 1e6) / 1e6) || 360;
}

/**
 * Moves one end of an arc in a direction, while the other end stays at `fixed`. Of all angles in that direction, it's the
 * one closest to what the arc was a moment ago, so the angle can grow past 180 degrees. Past the fixed end, the arc is on
 * the other side of it, and past the whole way around it starts again. `isEnd` says which one moves, if that isn't clear.
 */
export function swing(fixed: number, direction: number, last: Ends, isEnd: boolean, lock: boolean): Ends {
	const sweep = sweepOf(last), isAhead = sweep < 360 ? Math.abs(shortest(last.start - fixed)) < 1e-6 : isEnd;
	// how far it is from the fixed end: clockwise, or less than 0 for the other way
	const turn = isAhead ? sweep + shortest(direction - last.end) : -sweep + shortest(direction - last.start);
	const angle = inSteps(Math.abs(turn) > 360 ? Math.abs(turn) - 360 : Math.abs(turn), lock) || (lock ? STEP : NO_ANGLE);
	const [here, there] = [turned(fixed), turned(fixed + (turn < 0 ? -angle : angle))];
	return turn < 0 ? {start: there, end: here} : {start: here, end: there};
}

/** How far the edge of an ellipse is from its center in a direction. */
export function radiusAt({radiusX, radiusY, rotation}: Ellipse, direction: number): number {
	const angle = (direction - rotation) * RADIANS;
	return radiusX * radiusY / Math.hypot(radiusY * Math.sin(angle), radiusX * Math.cos(angle)) || 0;
}

/** The part of an ellipse from one direction clockwise to another. */
export function arcOf(center: LatLng, {radiusX, radiusY, rotation, start, end}: Ellipse & Ends, ground: Ground): LatLng[] {
	// An ellipse is a circle that was stretched. This is where a direction was before that.
	const onCircle = (direction: number) => {
		const angle = (direction - rotation) * RADIANS;
		return Math.atan2(radiusY * Math.sin(angle), radiusX * Math.cos(angle)) / RADIANS;
	};
	const from = onCircle(start), sweep = sweepOf({start, end}) < 360 ? turned(onCircle(end) - from) : 360;
	const pieces = Math.ceil(sweep / 360 * CORNERS) || 1;
	return Array.from({length: pieces + 1}, (_, i) => {
		const angle = (from + sweep * i / pieces) * RADIANS, x = radiusX * Math.sin(angle), y = radiusY * Math.cos(angle);
		return ground.destination(center, Math.hypot(x, y), rotation + Math.atan2(x, y) / RADIANS);
	});
}
