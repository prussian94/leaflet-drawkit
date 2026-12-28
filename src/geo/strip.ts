import type {LatLng} from 'leaflet';
import {RADIANS, shortest} from './angle.ts';
import type {Ground} from './ground.ts';

/** Where a bend is so sharp that its corner would be more than this many times as far out as the side, it's cut off. */
const LONGEST_CORNER = 2;

/** The largest angle between two corners of a round bend, in degrees. */
const ROUND = 180 / 32;

/** The longest piece of a side, compared to the radius of the Earth. At the equator, that's 400 km. */
const PIECE = 1 / 16;

/**
 * Adds points on long edges. What's straight on a web map gets wider on the ground toward the equator, so a side in one
 * piece would be too far out in the middle. With these pieces, it's off by less than 0.05%.
 */
function inPieces(line: readonly LatLng[], ground: Ground): LatLng[] {
	const {radius = Infinity} = ground;
	return line.flatMap((b, i) => {
		if (!i) { return [b]; }
		const a = line[i - 1], lat = Math.min(85, Math.max(Math.abs(a.lat), Math.abs(b.lat)));
		const length = ground.distance(a, b), longest = radius * PIECE * Math.cos(lat * RADIANS);
		// a point at the same place as the last one is left out, because there's no direction between them
		const count = a.equals(b) ? 0 : Math.ceil(length / longest) || 1;
		return Array.from({length: count}, (_, j) => j < count - 1 ? ground.between(a, b, (j + 1) / count) : b);
	});
}

/**
 * The two sides of a strip around a line: left and right of it, in the direction of the line. If it's round, its bends are
 * round on the outside. Then its ends are half circles: the one at the end is part of the left side, and the other one of
 * the right side.
 */
export function sidesOf(
	line: readonly LatLng[], width: number, ground: Ground, isRound = false
): [left: LatLng[], right: LatLng[]] {
	const points = inPieces(line, ground), half = width / 2, left: LatLng[] = [], right: LatLng[] = [];
	const lengths = points.slice(1).map((p, i) => ground.distance(points[i], p));
	/** From one direction, this many degrees further around a point. */
	const arc = (p: LatLng, from: number, turn: number) => {
		const count = Math.ceil(Math.abs(turn) / ROUND);
		return Array.from({length: count + 1}, (_, i) => ground.destination(p, half, from + turn * i / count));
	};
	points.forEach((p, i) => {
		const before = points[i - 1], after = points[i + 1];
		const start = after && ground.heading(p, after), end = before && ground.heading(p, before) + 180;
		const from = end ?? start ?? 0, to = start ?? from, turn = shortest(to - from), bend = Math.abs(turn) / 2 * RADIANS;
		const room = before && after ? Math.min(lengths[i - 1], lengths[i]) : Infinity;
		if (isRound && !(before && after)) {
			if (!after) { left.push(...arc(p, from - 90, 180)); }
			if (!before) { right.push(...arc(p, to - 90, -180)); }
			return;
		}

		for (const side of [left, right]) {
			const way = side === left ? -90 : 90, isInside = turn * way > 0;
			// On the inside of a bend, the sides meet before they get there. If an edge is too short for that, they cross, and
			// what's between them is inside the strip anyway.
			const isCut = isInside ? half * Math.tan(bend) > room : Math.cos(bend) * LONGEST_CORNER < 1;
			if (isRound && !isInside && Math.abs(turn) > ROUND) {
				side.push(...arc(p, from + way, turn));
			} else {
				side.push(...isCut ?
					[from, to].map(direction => ground.destination(p, half, direction + way)) :
					[ground.destination(p, half / Math.cos(bend), from + turn / 2 + way)]);
			}
		}
	});
	return [left, right];
}
