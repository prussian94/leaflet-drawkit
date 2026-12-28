import type {LatLng, Layer} from 'leaflet';
import {expect, test} from 'vitest';
import {History, type Change} from '../../src/history.ts';

const layer = {} as Layer;
const change = (from: number | null, to: number | null): Change => {
	const at = (lat: number | null) => lat === null ? null : {points: {lat} as LatLng};
	return {layer, before: at(from), after: at(to)};
};

test('undoing turns changes around, last one first', () => {
	const history = new History(10);
	history.add([change(1, 2), change(null, 3)]);
	expect(history.undo()).toEqual([change(3, null), change(2, 1)]);
	expect([history.canUndo, history.canRedo]).toEqual([false, true]);
	expect(history.redo()).toEqual([change(1, 2), change(null, 3)]);
	expect([history.canUndo, history.canRedo]).toEqual([true, false]);
});

test('a new change ends redoing', () => {
	const history = new History(10);
	history.add([change(1, 2)]);
	history.undo();
	history.add([change(1, 3)]);
	expect(history.canRedo).toBe(false);
	expect(history.redo()).toBeUndefined();
	expect(history.undo()).toEqual([change(3, 1)]);
	expect(history.undo()).toBeUndefined();
});

test('it forgets the oldest changes', () => {
	const history = new History(3);
	for (let i = 0; i < 5; i++) { history.add([change(i, i + 1)]); }
	const steps = [];
	while (history.canUndo) { steps.push(history.undo()); }
	expect(steps).toEqual([[change(5, 4)], [change(4, 3)], [change(3, 2)]]);
});
