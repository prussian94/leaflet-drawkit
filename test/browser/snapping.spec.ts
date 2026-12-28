import {everywhere, expect, PIXEL, test, type App, type XY} from './app.ts';

const triangle = {type: 'Polygon', points: [[[200, 200], [400, 200], [300, 400], [200, 200]]]};

/** The marks on the map: the ring, and how many guides. */
const marks = (app: App) => app.page.evaluate(() => {
	const ring = document.querySelector('.ldk-snap')!.getBoundingClientRect();
	const guides = [...document.querySelectorAll('.ldk-guide')].filter(guide => !(guide as HTMLElement).hidden).length;
	return ring.width ? [Math.round(ring.x + ring.width / 2), Math.round(ring.y + ring.height / 2), guides] : null;
});

/** Whether two shapes share exactly this corner of the first one. */
const shares = (app: App, index: number) => app.page.evaluate(i => {
	const [a, b] = draw.toGeoJSON().features.map(({geometry}) => (geometry as any).coordinates.flat(2).join().replace(/(-?[\d.]+,-?[\d.]+),/g, '$1 ').split(' '));
	return b.includes(a[i]);
}, index);

const snapping = async (app: App) => { await app.page.evaluate(() => { draw.snap = true; }); };

everywhere(() => {
	test.beforeEach(({app}) => snapping(app));

	test('a new point goes to a corner that is close', async ({app}) => {
		await app.load(triangle);
		await app.button('Line').click();
		await app.page.mouse.move(406, 205);
		expect(await marks(app)).toEqual([400, 200, 0]);
		await app.click([406, 205], [600, 300]);
		expect(await marks(app)).toBeNull();
		await app.press('Enter');
		expect((await app.shapes())[1]).toEqual([[400, 200], [600, 300]]);
		expect(await shares(app, 1)).toBe(true); // not even a rounding error between them
	});

	test('the middle of an edge, and any place on it', async ({app}) => {
		await app.load(triangle);
		await app.button('Line').click();
		await app.click([305, 206], [250, 192], [500, 450]);
		await app.press('Enter');
		expect((await app.shapes())[1]).toEqual([[300, 200], [250, 200], [500, 450]]);
	});

	test('shapes with sizes: their center, their edge and their corners', async ({app}) => {
		await app.load(
			{type: 'Point', points: [200, 300], shape: {type: 'circle', radius: 100 * PIXEL}},
			{type: 'LineString', points: [[400, 300], [600, 300]], shape: {type: 'corridor', width: 100 * PIXEL}}
		);
		await app.button('Marker group').click();
		await app.click([205, 304], [306, 300], [404, 256], [394, 304], [270, 380]);
		await app.press('Enter');
		const [center, edge, corner, end, on] = (await app.shapes())[2] as XY[];
		expect([center, edge, corner, end]).toEqual([[200, 300], [300, 300], [400, 250], [400, 300]]);
		expect(Math.hypot(on[0] - 200, on[1] - 300)).toBeCloseTo(100, -0.5);
	});

	test('points line up with corners that are further away', async ({app}) => {
		await app.load(triangle);
		await app.button('Marker').click();
		await app.page.mouse.move(600, 203);
		expect(await marks(app)).toEqual([600, 200, 1]);
		await app.page.mouse.move(600, 207); // too far away
		expect(await marks(app)).toBeNull();
		await app.page.mouse.move(403, 397); // below one corner, and to the right of another one
		expect(await marks(app)).toEqual([400, 400, 2]);
		await app.click([403, 397]);
		expect((await app.shapes())[1]).toEqual([[400, 400]]);
		expect(await marks(app)).toBeNull();
	});

	test('right angles to the last edge, and to the first one', async ({app}) => {
		await app.button('Polygon').click();
		await app.click([300, 300], [400, 250]); // two to the right, one up
		await app.page.mouse.move(452, 352); // square to that would be 450, 350
		expect((await marks(app))!.slice(2)).toEqual([1]);
		const place = async (...[x, y]: XY) => {
			await app.click([x, y]);
			return (await app.page.evaluate(() => { // the exact place of the last point
				const [ring] = (draw as any).drawing.form.points.length ? [(draw as any).drawing.form.points] : [[]];
				const {x, y} = map.latLngToContainerPoint(ring[ring.length - 1]);
				return [x, y];
			})) as XY;
		};
		const third = await place(452, 352);
		expect((third[0] - 400) * 100 + (third[1] - 250) * -50).toBeLessThan(100); // the angle, within a pixel
		await app.page.mouse.move(353, 398); // the last corner of a square that's turned
		expect((await marks(app))!.slice(2)).toEqual([2]);
		await app.press('Escape');
	});

	test('Alt turns it off for a moment, and an app can turn it off for good', async ({app}) => {
		await app.load(triangle);
		await app.button('Marker').click();
		await app.page.mouse.move(404, 204);
		expect(await marks(app)).toEqual([400, 200, 0]);
		await app.page.keyboard.down('Alt');
		expect([await marks(app), await app.label()]).toEqual([null, ['Position 41.01242, 29.00064']]);
		await app.page.keyboard.up('Alt');
		expect(await marks(app)).toEqual([400, 200, 0]);
		await app.page.keyboard.down('Alt');
		await app.click([404, 204]);
		await app.page.keyboard.up('Alt');
		expect((await app.shapes())[1]).toEqual([[404, 204]]);

		await app.page.evaluate(() => { draw.snap = false; });
		await app.draw('Marker', [204, 204]);
		expect((await app.shapes())[2]).toEqual([[204, 204]]);
	});

	test('a corner of a rectangle snaps, and the edge of a circle does', async ({app}) => {
		await app.load(triangle);
		await app.button('Rectangle').click();
		await app.drag([500, 500], [450, 300], [394, 206]);
		expect((await app.shapes())[1]).toEqual([[400, 500], [400, 200], [500, 200], [500, 500]]);
		await app.button('Circle').click();
		await app.drag([600, 200], [500, 200], [406, 203]);
		expect((await app.saved())[2].radius).toBeCloseTo(200 * PIXEL, -1);
		await app.press('Escape');
	});

	test('a corner that is dragged snaps to other shapes, but not to its own', async ({app}) => {
		await app.load({type: 'Polygon', points: [[[500, 200], [700, 200], [700, 400], [500, 200]]]}, triangle);
		await app.click([680, 300], [500, 200]);
		await app.drag([500, 200], [450, 220], [405, 206]);
		expect((await app.shapes())[0]).toEqual([[400, 200], [700, 200], [700, 400]]);
		expect([await shares(app, 0), await marks(app)]).toEqual([true, null]);
		await app.drag([400, 200], [500, 300], [650, 204]);
		expect((await app.shapes())[0]).toEqual([[650, 200], [700, 200], [700, 400]]); // only in line with it
		await app.press('Control+z', 'Control+z');
		expect((await app.shapes())[0]).toEqual([[500, 200], [700, 200], [700, 400]]);
	});

	test('a whole shape goes where one of its corners fits', async ({app}) => {
		await app.load(triangle, {type: 'Polygon', points: [[[500, 450], [500, 350], [600, 350], [600, 450], [500, 450]]], shape: {type: 'rectangle'}});
		const before = await app.page.evaluate(() => draw.measure(draw.shapes.getLayers()[1]));
		await app.click([550, 400]);
		await app.page.mouse.move(550, 400);
		await app.page.mouse.down();
		await app.page.mouse.move(456, 243, {steps: 4});
		expect(await marks(app)).toEqual([400, 200, 0]);
		await app.page.mouse.up();
		expect((await app.shapes())[1]).toEqual([[400, 300], [400, 200], [500, 200], [500, 300]]);
		expect(await marks(app)).toBeNull();
		const after = await app.page.evaluate(() => draw.measure(draw.shapes.getLayers()[1]));
		expect([after.width, after.height]).toEqual([expect.closeTo(before.width!, 5), expect.closeTo(before.height!, 5)]);
	});

	test('a marker that is dragged snaps too', async ({app}) => {
		await app.load(triangle, {type: 'Point', points: [600, 400]});
		await app.drag([600, 380], [500, 300], [305, 385]);
		expect((await app.shapes())[1]).toEqual([[300, 400]]);
		expect(await shares(app, 2)).toBe(true);
	});

	test('other layers of the map', async ({app}) => {
		await app.page.evaluate(() => {
			const {L} = window as any, at = (x: number, y: number) => map.containerPointToLatLng([x, y]);
			const roads = new L.LayerGroup([new L.Polyline([at(100, 100), at(300, 100)]), new L.LayerGroup([new L.Marker(at(500, 100))])]).addTo(map);
			const hidden = new L.Marker(at(100, 500));
			draw.snapTo = [roads, hidden];
		});
		await app.draw('Line', [106, 104], [205, 93], [493, 106], [107, 506]);
		expect(await app.shapes()).toEqual([[[100, 100], [200, 100], [500, 100], [107, 506]]]); // the last one isn't on the map
	});

	test('it knows about changes at once', async ({app}) => {
		await app.load(triangle);
		await app.page.evaluate(() => { map.setZoom(12, {animate: false}); });
		await app.draw('Marker', [404, 254]); // the corner is there now
		expect(await app.page.evaluate(() => {
			const [a, b] = draw.shapes.getLayers() as any[];
			return a.getLatLngs()[0][1].equals(b.getLatLng(), 0);
		})).toBe(true);
		await app.press('Control+z');
		await app.page.evaluate(() => { draw.clear(); });
		await app.draw('Marker', [404, 254]);
		expect(await app.shapes()).toEqual([[[404, 254]]]);
	});

	test('a double click next to a corner makes one point', async ({app}) => {
		await app.load(triangle);
		await app.button('Line').click();
		await app.click([600, 300]);
		await app.page.mouse.move(409, 200);
		await app.page.mouse.dblclick(409, 200);
		expect((await app.shapes())[1]).toEqual([[600, 300], [400, 200]]);
	});

	test('Shift gives round directions, and nothing snaps then', async ({app}) => {
		await app.load(triangle);
		await app.button('Line').click();
		await app.click([500, 400]);
		await app.page.keyboard.down('Shift');
		await app.page.mouse.move(404, 208);
		expect([await marks(app), (await app.label())[1]]).toEqual([null, 'Direction 330.0°']);
		await app.click([404, 208]);
		await app.page.keyboard.up('Shift');
		await app.press('Enter');
		const [, [[x1, y1], [x2, y2]]] = await app.shapes() as XY[][];
		expect(Math.atan2(x1 - x2, y1 - y2) * 180 / Math.PI).toBeCloseTo(30, 0);
	});

	test('a button on the toolbar', async ({app}) => {
		await app.restart({snap: true}, {actions: ['snap', 'undo']});
		const button = app.button('Snapping');
		await expect(button).toHaveAttribute('aria-pressed', 'true');
		await button.click();
		await expect(button).toHaveAttribute('aria-pressed', 'false');
		expect(await app.page.evaluate(() => draw.snap)).toBe(false);
	});

	test.describe('with a finger', () => {
		test.use({touch: true});

		test('it reaches further, and leaves no marks', async ({app}) => {
			await app.load(triangle);
			await app.button('Line').tap();
			await app.tap([412, 212], [600, 300]);
			expect(await marks(app)).toBeNull();
			await app.button('Finish').tap();
			expect((await app.shapes())[1]).toEqual([[400, 200], [600, 300]]);
			await app.swipe([600, 300], [500, 350], [313, 410]);
			expect((await app.shapes())[1]).toEqual([[400, 200], [300, 400]]);
			expect(await marks(app)).toBeNull();
		});
	});
});
