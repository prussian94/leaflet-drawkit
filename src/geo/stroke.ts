// Lines drawn by hand. Like `screen.ts`, this knows nothing about Leaflet or the map.
import {segmentDistance, type XY} from './screen.ts';

/**
 * How much each point of a line matters: without it and all that matter less, the line would be about this far off. The ends
 * matter most. (Douglas and Peucker's algorithm works this way too, but it needs to know first how far off a line can be.)
 */
export function weightsOf(line: readonly XY[]): number[] {
	const weights = line.map((_, i) => i && i < line.length - 1 ? 0 : Infinity), open: [number, number][] = [[0, line.length - 1]];
	for (let part = open.pop(); part; part = open.pop()) {
		const [from, to] = part;
		let farthest = 0, most = -1;
		for (let i = from + 1; i < to; i++) {
			const distance = segmentDistance(line[i], line[from], line[to]);
			if (distance > most) { farthest = i; most = distance; }
		}
		if (most < 0) { continue; }
		weights[farthest] = Math.min(most, weights[from], weights[to]); // a point never matters more than the ones it's between
		open.push([from, farthest], [farthest, to]);
	}
	return weights;
}

/** The positions of the points that a line needs, so that it's off by less than `tolerance`. There are at most `count`. */
export function pointsToKeep(weights: readonly number[], tolerance: number, count = Infinity): number[] {
	const all = weights.map((_, i) => i).filter(i => weights[i] >= tolerance);
	if (all.length <= count) { return all; }
	return all.sort((a, b) => weights[b] - weights[a] || b - a).slice(0, count).sort((a, b) => a - b); // the end before the start
}
