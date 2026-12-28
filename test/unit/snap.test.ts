import {describe, expect, test} from 'vitest';
import {crossing, guideTo, isSharp, onGuide, snap, Targets} from '../../src/geo/snap.ts';

const at = (x: number, y: number) => ({x, y});
/** A guide from left to right, and one from top to bottom. */
const level = (y: number, x = 0) => ({from: at(x, y), x: 1, y: 0}), upright = (x: number, y = 0) => ({from: at(x, y), x: 0, y: 1});

/** The corners of a square of 100 by 100, called a to d, and its edges. */
function square(targets = new Targets<string>(), x = 0): Targets<string> {
	const corners = [at(x, 0), at(x + 100, 0), at(x + 100, 100), at(x, 100)];
	corners.forEach((corner, i) => {
		targets.addCorner(corner, 'abcd'[i]);
		targets.addEdge(corners[(i || 4) - 1], corner, true);
	});
	return targets;
}

describe('guides', () => {
	test('the closest place and the crossing', () => {
		expect(onGuide(at(30, 7), level(0))).toEqual(at(30, 0));
		const slope = guideTo(at(0, 0), at(30, 40))!;
		expect(onGuide(at(0, 50), slope)).toEqual({x: expect.closeTo(24), y: expect.closeTo(32)});
		expect(crossing(level(10), upright(20))).toEqual(at(20, 10));
		expect(crossing(slope, level(20))).toEqual({x: expect.closeTo(15), y: expect.closeTo(20)});
	});

	test('there is none between two equal places, and no crossing of parallel ones', () => {
		expect(guideTo(at(5, 5), at(5, 5))).toBeUndefined();
		expect(crossing(level(10), level(20))).toBeUndefined();
		expect(crossing(level(10), guideTo(at(0, 0), at(100, 5))!)).toBeUndefined();
	});

	test('a corner turns, and a curve does not', () => {
		expect(isSharp(at(0, 0), at(10, 0), at(10, 10))).toBe(true);
		expect(isSharp(at(0, 0), at(10, 0), at(20, 1))).toBe(false);
		expect(isSharp(at(0, 0), at(10, 0), at(0, 0))).toBe(true);
		expect(isSharp(at(0, 0), at(0, 0), at(10, 0))).toBe(false);
	});
});

describe('snapping', () => {
	test('corners come before everything else', () => {
		expect(snap(at(7, 1), square(), [upright(7)], 10)).toEqual({x: 0, y: 0, item: 'a', guides: []});
		expect(snap(at(96, 97), square(), [], 10)).toMatchObject({item: 'c'});
	});

	test('then the middle of an edge, and then any place on it', () => {
		expect(snap(at(45, 6), square(), [], 10)).toEqual({x: 50, y: 0, guides: []});
		expect(snap(at(30, 6), square(), [], 10)).toEqual({x: 30, y: 0, guides: []});
		expect(snap(at(30, 11), square(), [], 10)).toBeUndefined();
	});

	test('short edges and curves have no middle', () => {
		const targets = new Targets<string>();
		targets.addEdge(at(0, 0), at(30, 0), true);
		targets.addEdge(at(0, 100), at(100, 100), false);
		expect(snap(at(13, 3), targets, [], 10)).toMatchObject(at(13, 0));
		expect(snap(at(48, 103), targets, [], 10)).toMatchObject(at(48, 100));
	});

	test('on an edge, a guide says where', () => {
		const guide = upright(33, 300);
		expect(snap(at(30, 6), square(), [guide], 10)).toEqual({x: 33, y: 0, guides: [guide]});
		expect(snap(at(30, 6), square(), [level(3)], 10)).toEqual({x: 30, y: 0, guides: []}); // it's parallel to the edge
		const targets = new Targets<string>();
		targets.addEdge(at(0, 0), at(30, 0), true);
		expect(snap(at(29, 5), targets, [upright(33)], 10)).toEqual({x: 29, y: 0, guides: []}); // beyond its end
	});

	test('one guide, or the crossing of two', () => {
		const a = level(200), b = upright(300), none = new Targets<string>();
		expect(snap(at(250, 204), none, [a, b], 10)).toEqual({x: 250, y: 200, guides: [a]});
		expect(snap(at(303, 204), none, [a, b], 10)).toEqual({x: 300, y: 200, guides: [b, a]});
		expect(snap(at(306, 206), none, [a, b], 10)).toBeUndefined();
	});

	test('one shape can be left out', () => {
		const targets = square();
		const without = {corners: [4, 8] as [number, number], edges: [4, 8] as [number, number]};
		square(targets, 200);
		square(targets, 400);
		expect(snap(at(201, 1), targets, [], 10, without)).toBeUndefined();
		expect(snap(at(1, 1), targets, [], 10, without)).toMatchObject(at(0, 0));
		expect(snap(at(401, 1), targets, [], 10, without)).toMatchObject(at(400, 0));
		expect(snap(at(401, 1), targets, [], 10, {corners: [0, 12], edges: [0, 12]})).toBeUndefined();
		expect(snap(at(1, 1), targets, [], 10, {corners: [0, 4], edges: [0, 4]})).toBeUndefined();
	});

	test('the corners around a point, from near to far', () => {
		const targets = new Targets<number>(), screen: [{x: number; y: number}, {x: number; y: number}] = [at(0, 0), at(1000, 10)];
		for (let i = 0; i < 100; i++) { targets.addCorner(at((i * 37) % 100 * 10, 5), i); }
		targets.addCorner(at(500, 11), -1); // off the screen
		const near = targets.around(at(502, 5), screen).map(({x}) => x);
		expect(near).toEqual([500, 510, 490, 520, 480, 530, 470, 540, 460, 550]);
	});
});
