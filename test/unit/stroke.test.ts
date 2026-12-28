import {describe, expect, test} from 'vitest';
import {edgeDistance, type XY} from '../../src/geo/screen.ts';
import {pointsToKeep, weightsOf} from '../../src/geo/stroke.ts';
import {random} from '../random.ts';

describe('lines drawn by hand', () => {
	test('a straight one needs only its ends', () => {
		const line = Array.from({length: 50}, (_, i) => ({x: 3 * i, y: i}));
		expect(pointsToKeep(weightsOf(line), 1.5)).toEqual([0, 49]);
	});

	test('corners stay', () => {
		const line = [...Array.from({length: 20}, (_, i) => ({x: i, y: 0})), ...Array.from({length: 20}, (_, i) => ({x: 20, y: i}))];
		expect(pointsToKeep(weightsOf(line), 1.5)).toEqual([0, 20, 39]);
	});

	test('back at the start, the farthest point stays', () => {
		const line = Array.from({length: 41}, (_, i) => ({x: 20 - Math.abs(i - 20), y: 0}));
		expect(pointsToKeep(weightsOf(line), 1.5)).toEqual([0, 20, 40]);
	});

	test.each([1, 2, 3])('a wavy one is off by less than asked, line %i', seed => {
		const next = random(seed), line: XY[] = [{x: 0, y: 0}];
		for (let i = 0, angle = 0; i < 800; i++) {
			angle += next() - 0.5;
			line.push({x: line[i].x + 3 * Math.cos(angle), y: line[i].y + 3 * Math.sin(angle)});
		}
		for (const error of [0.5, 1.5, 5]) {
			const kept = pointsToKeep(weightsOf(line), error).map(i => line[i]);
			expect(Math.max(...line.map(p => edgeDistance(p, [kept], false)))).toBeLessThan(error);
			expect(kept.length).toBeLessThan(line.length / 2);
		}
	});

	test('with a limit, the most important points stay', () => {
		const line = [[0, 0], [5, 2], [10, 9], [15, 3], [20, 0]].map(([x, y]) => ({x, y})), weights = weightsOf(line);
		expect(pointsToKeep(weights, 0, 3)).toEqual([0, 2, 4]);
		expect(pointsToKeep(weights, 0, 2)).toEqual([0, 4]);
		expect(pointsToKeep(weights, 0, 1)).toEqual([4]);
	});

	test('short ones', () => {
		expect(weightsOf([])).toEqual([]);
		expect(weightsOf([{x: 0, y: 0}])).toEqual([Infinity]);
	});
});
