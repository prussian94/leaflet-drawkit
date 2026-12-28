import {expect, test, vi} from 'vitest';

vi.mock('leaflet', () => import('leaflet-v2'));

// Leaflet 2 can be imported there, so apps that render pages on a server import this there too.
test('can be imported where there is no browser', async () => {
	vi.stubGlobal('navigator', undefined); // Node 20 doesn't have one
	expect(Object.keys(await import('../../src/index.ts')).sort()).toEqual([
		'Arc', 'Arrow', 'Corridor', 'Draw', 'DrawToolbar', 'Ellipse', 'MultiPoint', 'Orbit', 'Sector', 'TextLabel', 'defineShape'
	]);
	expect(Object.keys(await import('../../src/compat/index.ts')).sort()).toEqual([
		'Draw', 'DrawControl', 'EditToolbar', 'GeometryUtil', 'default', 'drawLocal'
	]);
});
