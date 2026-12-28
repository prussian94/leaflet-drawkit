import {everywhere, expect, test, type XY} from './app.ts';

const square = {type: 'Polygon', points: [[[300, 200], [500, 200], [500, 400], [300, 400], [300, 200]]]};
const corners = square.points[0].slice(0, -1);
const line = {type: 'LineString', points: [[200, 200], [400, 300], [600, 200]]};

everywhere(() => {
	test('a click selects a shape, and a click on the map deselects it', async ({app}) => {
		await app.load(square);
		await app.click([400, 300]);
		expect(await app.selected()).toBe(1);
		await app.click([100, 500]);
		expect(await app.selected()).toBe(0);
		expect(await app.events()).toBe('select select');
	});

	test('handles show on the selected shape, and move with it and with the map', async ({app}) => {
		await app.load(square, line);
		const handles = (...places: XY[]) => Promise.all(places.map(place => app.hasHandle(place)));
		expect(await handles([300, 200], [600, 200])).toEqual([false, false]);
		await app.click([400, 380]);
		expect(await handles([300, 200], [500, 400], [600, 200])).toEqual([true, true, false]);
		await app.drag([500, 400], [550, 450]);
		expect(await handles([300, 200], [500, 400], [550, 450])).toEqual([true, false, true]);
		await app.page.evaluate(() => { map.panBy([100, 50], {animate: false}); });
		expect(await handles([200, 150], [300, 200], [450, 400])).toEqual([true, false, true]);
		await app.press('Escape', 'Escape');
		expect(await handles([200, 150], [450, 400])).toEqual([false, false]);
	});

	test('a click that just misses a thin line still selects it', async ({app}) => {
		await app.load(line);
		await app.click([300, 255]); // the line is at 250 there, and 1.5 pixels to each side
		expect(await app.selected()).toBe(1);
		await app.click([300, 262]);
		expect(await app.selected()).toBe(0);
	});

	test('drags a corner, as one change', async ({app}) => {
		await app.load(square);
		await app.click([400, 300]);
		await app.drag([500, 200], [560, 180], [600, 150]);
		expect(await app.shapes()).toEqual([[[300, 200], [600, 150], [500, 400], [300, 400]]]);
		expect(await app.events()).toBe('select update');
		const changes = await app.page.evaluate(() => log.filter(([name]) => name === 'change').length);
		expect(changes).toBeGreaterThan(3);

		await app.press('Control+z');
		expect(await app.shapes()).toEqual([square.points[0].slice(0, -1)]);
		await app.press('Control+Shift+z');
		expect(await app.shapes()).toEqual([[[300, 200], [600, 150], [500, 400], [300, 400]]]);
		expect(await app.events()).toBe('select update update update');
	});

	test('grabbing a corner off center does not move it there', async ({app}) => {
		await app.load(square);
		await app.click([400, 300]);
		await app.drag([506, 196], [606, 146]);
		expect(await app.shapes()).toEqual([[[300, 200], [600, 150], [500, 400], [300, 400]]]);
	});

	test('dragging the middle of an edge adds a corner', async ({app}) => {
		await app.load(square);
		await app.click([400, 300]);
		await app.drag([400, 200], [400, 120]);
		expect(await app.shapes()).toEqual([[[300, 200], [400, 120], [500, 200], [500, 400], [300, 400]]]);
		// also on the edge between the last and the first corner
		await app.drag([300, 300], [220, 300]);
		expect(await app.shapes()).toEqual([[[300, 200], [400, 120], [500, 200], [500, 400], [300, 400], [220, 300]]]);
		await app.press('Control+z', 'Control+z');
		expect(await app.shapes()).toEqual([square.points[0].slice(0, -1)]);
	});

	test('drags a whole shape', async ({app}) => {
		await app.load(square, line);
		await app.click([450, 350]);
		await app.drag([450, 350], [500, 360], [550, 370]);
		expect(await app.shapes()).toEqual([[[400, 220], [600, 220], [600, 420], [400, 420]], line.points]);
		expect(await app.events()).toBe('select update');
	});

	test('only a selected shape can be dragged, otherwise the map pans', async ({app}) => {
		await app.load(square);
		await app.drag([400, 300], [450, 350]);
		expect(await app.shapes()).toEqual([[[350, 250], [550, 250], [550, 450], [350, 450]]]);
		expect(await app.events()).toBe(''); // the map moved, not the shape
	});

	test('a shape that is larger than the map does not get in the way of panning', async ({app}) => {
		await app.load({type: 'Polygon', points: [[[-200, -200], [1000, -200], [1000, 800], [-200, 800], [-200, -200]]]});
		await app.click([400, 300]);
		expect(await app.selected()).toBe(1);
		await app.drag([400, 300], [450, 350]);
		expect(await app.events()).toBe('select');
		expect(await app.shapes()).toEqual([[[-150, -150], [1050, -150], [1050, 850], [-150, 850]]]);
	});

	test('Escape during a drag takes it back', async ({app}) => {
		await app.load(square);
		await app.click([400, 300]);
		for (const [x, y] of [[500, 200], [400, 200], [400, 300]]) { // a corner, a middle and the whole shape
			await app.page.mouse.move(x, y);
			await app.page.mouse.down();
			await app.page.mouse.move(x + 50, y + 80, {steps: 3});
			await app.press('Escape');
			await app.page.mouse.move(x + 90, y + 90);
			await app.page.mouse.up();
			expect(await app.shapes()).toEqual([square.points[0].slice(0, -1)]);
		}
		expect(await app.selected()).toBe(1);
		expect(await app.events()).toBe('select');
		expect(await app.page.evaluate(() => draw.canUndo)).toBe(false);
	});

	test('Delete during a drag only takes back the drag', async ({app}) => {
		await app.load(square);
		await app.click([400, 300]);
		await app.page.mouse.move(300, 400); // the last corner
		await app.page.mouse.down();
		await app.page.mouse.move(250, 450, {steps: 3});
		await app.press('Delete');
		await app.page.mouse.move(200, 500, {steps: 3});
		await app.page.mouse.up();
		expect(await app.shapes()).toEqual([corners]);
		expect(await app.events()).toBe('select');
	});

	test('a shape that is deleted during a drag comes back as it was before', async ({app}) => {
		for (const way of ['remove', 'clear'] as const) {
			await app.load(square);
			await app.click([400, 300]);
			await app.page.mouse.move(500, 200);
			await app.page.mouse.down();
			await app.page.mouse.move(600, 150, {steps: 3});
			await app.page.evaluate(name => { draw[name](draw.selected[0]); }, way);
			await app.page.mouse.move(650, 100, {steps: 3});
			await app.page.mouse.up();
			expect(await app.shapes()).toEqual([]);
			await app.press('Control+z');
			expect(await app.shapes()).toEqual([corners]);
		}
	});

	test('a drag can end outside the window', async ({app}) => {
		await app.load(square);
		await app.click([400, 300]);
		await app.drag([500, 200], [550, -40]);
		const [shape] = await app.shapes();
		expect(shape).not.toEqual(corners);
		await app.page.mouse.move(300, 300, {steps: 3}); // it doesn't stick to the mouse
		expect(await app.shapes()).toEqual([shape]);
		expect(await app.events()).toBe('select update');
	});

	test('the map can be panned again after a drag', async ({app}) => {
		await app.load(square);
		await app.click([400, 300]);
		await app.drag([500, 200], [600, 150]);
		await app.drag([100, 500], [150, 450]);
		expect(await app.shapes()).toEqual([[[350, 150], [650, 100], [550, 350], [350, 350]]]);
		expect(await app.selected()).toBe(1);
	});

	test('dragging off the map and back keeps hold of the corner', async ({app}) => {
		await app.load(square);
		await app.click([400, 300]);
		await app.drag([500, 200], [900, 200], [900, 620], [600, 150]);
		expect(await app.shapes()).toEqual([[[300, 200], [600, 150], [500, 400], [300, 400]]]);
	});

	test('letting go outside the map ends the drag', async ({app}) => {
		await app.load(square);
		await app.click([400, 300]);
		await app.drag([500, 200], [900, 200]);
		await app.page.mouse.move(400, 100);
		expect(await app.shapes()).toEqual([[[300, 200], [900, 200], [500, 400], [300, 400]]]);
		expect(await app.events()).toBe('select update');
	});

	test('Delete removes the marked corner, and then the shape', async ({app}) => {
		await app.load(square);
		await app.click([400, 300], [500, 200]);
		await expect(app.button('Delete point')).toBeVisible();
		await app.press('Delete');
		expect(await app.shapes()).toEqual([[[300, 200], [500, 400], [300, 400]]]);
		await app.press('Delete'); // a polygon can't have two corners
		expect(await app.shapes()).toEqual([]);
		await app.press('Control+z', 'Control+z');
		expect(await app.shapes()).toEqual([square.points[0].slice(0, -1)]);
		expect(await app.events()).toBe('select update select remove create select update');
	});

	test('Delete removes the whole shape when no corner is marked', async ({app}) => {
		await app.load(square, line);
		await app.click([400, 380]);
		await app.press('Delete');
		expect(await app.shapes()).toEqual([line.points]);
		expect(await app.selected()).toBe(0);
	});

	test('a right click removes a corner', async ({app}) => {
		await app.load(square);
		await app.click([400, 300]);
		await app.page.mouse.click(500, 200, {button: 'right'});
		expect(await app.shapes()).toEqual([[[300, 200], [500, 400], [300, 400]]]);
		await app.page.mouse.click(300, 200, {button: 'right'});
		expect(await app.shapes()).toEqual([[[300, 200], [500, 400], [300, 400]]]);
	});

	test('a corner of a hole can be moved, and removing one from a triangle removes the hole', async ({app}) => {
		const hole = [[350, 250], [450, 250], [400, 350], [350, 250]];
		await app.load({type: 'Polygon', points: [square.points[0], hole]});
		await app.click([320, 380]);
		await app.drag([450, 250], [460, 280]);
		expect(await app.shapes()).toEqual([[...square.points[0].slice(0, -1), null, [350, 250], [460, 280], [400, 350]]]);
		await app.click([400, 350]);
		await app.press('Delete');
		expect(await app.shapes()).toEqual([square.points[0].slice(0, -1)]);
	});

	test('edits shapes with several parts', async ({app}) => {
		const [a, b] = [[[100, 200], [200, 200], [200, 300], [100, 200]], [[500, 200], [600, 200], [600, 300], [500, 200]]];
		await app.load({type: 'MultiPolygon', points: [[a], [b]]});
		await app.click([580, 230]);
		await app.drag([600, 300], [600, 400]);
		expect(await app.shapes()).toEqual([[...a.slice(0, -1), null, [500, 200], [600, 200], [600, 400]]] as unknown);
		expect(await app.page.evaluate(() => draw.toGeoJSON().features[0].geometry.type)).toBe('MultiPolygon');
	});

	test('a marker can be dragged right away with the mouse', async ({app}) => {
		await app.load({type: 'Point', points: [300, 300]}, square);
		await app.click([400, 390]);
		await app.drag([300, 285], [350, 250], [150, 185]);
		expect(await app.shapes()).toEqual([[[150, 200]], square.points[0].slice(0, -1)]);
		expect(await app.events()).toBe('select select update');
		await app.press('Escape');
		expect(await app.selected()).toBe(0);
	});

	test('shapes keep their order when one comes back', async ({app}) => {
		await app.load(square, {type: 'Polygon', points: [[[350, 250], [550, 250], [550, 450], [350, 450], [350, 250]]]});
		await app.click([320, 220]);
		await app.press('Delete', 'Control+z', 'Escape');
		await app.click([450, 350]); // both are here, and the second one is on top
		expect(await app.page.evaluate(() => draw.selected[0] === draw.get(2))).toBe(true);
	});

	test('popups still work', async ({app}) => {
		await app.load(square, {type: 'Point', points: [200, 200]});
		await app.page.evaluate(() => { draw.shapes.eachLayer(layer => { layer.bindPopup('Hello', {autoPan: false}); }); });
		const popup = app.page.locator('.leaflet-popup-content');
		await app.click([400, 300]);
		await expect(popup).toBeVisible();
		await app.drag([500, 200], [520, 200]); // no popup after a drag
		await app.press('Escape', 'Escape');
		await app.click([700, 500]);
		await expect(popup).toHaveCount(0);
		await app.click([200, 185]);
		await expect(popup).toBeVisible();
		expect(await app.selected()).toBe(1);
	});

	test('zooming while dragging keeps the corner under the pointer', async ({app}) => {
		await app.load(square);
		await app.click([400, 300]);
		await app.page.mouse.move(500, 200);
		await app.page.mouse.down();
		await app.page.mouse.move(480, 220, {steps: 3});
		await app.page.evaluate(() => { map.setZoom(map.getZoom() + 1, {animate: false}); });
		await app.page.mouse.up();
		expect((await app.shapes())[0][1]).toEqual([480, 220]);
	});
});
