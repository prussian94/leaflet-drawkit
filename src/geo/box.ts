// Math on rectangles that can be turned. As on screen, y goes down, and angles go clockwise. They're in radians.
import type {XY} from './screen.ts';

export interface Box {
	center: XY;
	width: number;
	height: number;
	angle: number;
}

/**
 * Where the corners are, seen from the center: 1 is right or up, -1 is left or down. They're in Leaflet's order for a
 * rectangle: bottom left, top left, top right, bottom right.
 */
export const CORNERS = [[-1, -1], [-1, 1], [1, 1], [1, -1]];
/** The same for the sides: left, top, right, bottom. */
const SIDES = [[-1, 0], [0, 1], [1, 0], [0, -1]];

/** A point of a box, given like the corners above. */
export function pointOf({center, width, height, angle}: Box, x: number, y: number): XY {
	const right = x * width / 2, up = y * height / 2, cos = Math.cos(angle), sin = Math.sin(angle);
	return {x: center.x + right * cos + up * sin, y: center.y + right * sin - up * cos};
}

export function cornersOf(box: Box): XY[] {
	return CORNERS.map(([x, y]) => pointOf(box, x, y));
}

/** The box with these corners. If they're only almost a rectangle, it's the one in between. */
export function boxOf([a, b, c, d]: XY[]): Box {
	const right = {x: (c.x + d.x - a.x - b.x) / 2, y: (c.y + d.y - a.y - b.y) / 2};
	const up = {x: (b.x + c.x - a.x - d.x) / 2, y: (b.y + c.y - a.y - d.y) / 2};
	const width = Math.hypot(right.x, right.y), height = Math.hypot(up.x, up.y);
	return {
		center: {x: (a.x + b.x + c.x + d.x) / 4, y: (a.y + b.y + c.y + d.y) / 4},
		width,
		height,
		// the longer one says it more precisely
		angle: width > height ? Math.atan2(right.y, right.x) : height ? Math.atan2(up.x, -up.y) : 0
	};
}

/**
 * Pulls a corner or a side to a point, while the opposite one stays where it is. When it's pulled past that one, the
 * box is on the other side of it, and what the pointer has hold of is another corner or side. `index` says which.
 *
 * No side gets shorter than `least`. With a `ratio`, the width stays that many times the height.
 */
export function resize(
	box: Box, what: 'corner' | 'side', index: number, to: XY, least: number, ratio?: number
): {box: Box; index: number} {
	const places = what === 'corner' ? CORNERS : SIDES, [x, y] = places[index], fixed = pointOf(box, -x, -y);
	const dx = to.x - fixed.x, dy = to.y - fixed.y, cos = Math.cos(box.angle), sin = Math.sin(box.angle);
	const right = dx * cos + dy * sin, up = dx * sin - dy * cos;

	let width = x ? Math.max(Math.abs(right), least) : box.width, height = y ? Math.max(Math.abs(up), least) : box.height;
	if (ratio) { // the direction that was pulled further decides about both
		if (!y || x && width > height * ratio) { height = width / ratio; } else { width = height * ratio; }
	}
	const signX = x && (Math.sign(right) || x), signY = y && (Math.sign(up) || y); // it only changes when it's past the other one
	return {
		box: {...box, width, height, center: pointOf({...box, width, height, center: fixed}, signX, signY)},
		index: places.findIndex(place => place[0] === signX && place[1] === signY)
	};
}
