import {everywhere, expect, test} from './app.ts';

everywhere(() => {
	test('draws a line, and Enter finishes it', async ({app}) => {
		await app.button('Line').click();
		await app.click([200, 200], [300, 250], [400, 200]);
		await app.press('Enter');
		expect(await app.shapes()).toEqual([[[200, 200], [300, 250], [400, 200]]]);
		expect(await app.events()).toBe('tool tool create select');
	});

	test('a double click finishes a line at that point', async ({app}) => {
		await app.button('Line').click();
		await app.click([200, 200], [300, 250]);
		const zoom = await app.page.evaluate(() => map.getZoom());
		await app.page.mouse.dblclick(400, 200);
		expect(await app.shapes()).toEqual([[[200, 200], [300, 250], [400, 200]]]);
		expect(await app.page.evaluate(() => map.getZoom())).toBe(zoom);
	});

	test('a double click on the first point adds it once', async ({app}) => {
		await app.button('Line').click();
		await app.page.mouse.dblclick(200, 200);
		await app.click([300, 250]);
		await app.press('Enter');
		expect(await app.shapes()).toEqual([[[200, 200], [300, 250]]]);
	});

	test('clicking the first point closes a polygon', async ({app}) => {
		await app.button('Polygon').click();
		await app.click([200, 200], [400, 200], [300, 400], [203, 198]);
		expect(await app.shapes()).toEqual([[[200, 200], [400, 200], [300, 400]]]);
		expect(await app.page.evaluate(() => draw.tool)).toBeNull();
	});

	test('a line can end where it started', async ({app}) => {
		await app.draw('Line', [200, 200], [400, 200], [300, 400], [200, 200]);
		expect(await app.shapes()).toEqual([[[200, 200], [400, 200], [300, 400], [200, 200]]]);
	});

	test('finishes only when there are enough points', async ({app}) => {
		await app.button('Polygon').click();
		await app.click([200, 200], [400, 200]);
		await expect(app.button('Finish')).toHaveAttribute('aria-disabled', 'true');
		await app.press('Enter');
		expect(await app.shapes()).toEqual([]);
		await app.click([200, 200]); // two points don't make a polygon, so this doesn't close it either
		expect(await app.page.evaluate(() => draw.tool)).toBe('polygon');

		await app.click([300, 400]);
		await app.button('Finish').click();
		expect(await app.shapes()).toEqual([[[200, 200], [400, 200], [300, 400]]]);
	});

	test('places a marker', async ({app}) => {
		await app.draw('Marker', [300, 300]);
		expect(await app.shapes()).toEqual([[[300, 300]]]);
		expect(await app.selected()).toBe(1);
		await expect(app.page.locator('.leaflet-marker-icon')).toHaveCount(1); // and no ghost
	});

	test('Escape drops the drawing', async ({app}) => {
		await app.button('Line').click();
		await app.click([200, 200], [300, 250]);
		await app.press('Escape');
		expect(await app.shapes()).toEqual([]);
		expect(await app.page.evaluate(() => draw.tool)).toBeNull();
		await app.click([400, 300]);
		expect(await app.shapes()).toEqual([]);
	});

	test('Backspace, undo and redo work on the points while drawing', async ({app}) => {
		await app.button('Line').click();
		await app.click([200, 200], [300, 250], [400, 200], [500, 300]);
		await app.press('Backspace', 'Control+z', 'Control+y');
		await app.press('Enter');
		expect(await app.shapes()).toEqual([[[200, 200], [300, 250], [400, 200]]]);
	});

	test('another tool keeps a drawing that is complete, and drops one that is not', async ({app}) => {
		await app.button('Line').click();
		await app.click([200, 200], [300, 250]);
		await app.button('Polygon').click();
		expect(await app.shapes()).toHaveLength(1);
		await app.click([200, 300], [300, 350]);
		await app.button('Marker').click();
		expect(await app.shapes()).toHaveLength(1);
	});

	test('dragging pans the map while drawing and adds no point', async ({app}) => {
		await app.button('Line').click();
		await app.click([200, 200]);
		await app.drag([400, 300], [500, 350]);
		await app.click([600, 400]);
		await app.press('Enter');
		await expect.poll(() => app.shapes()).toEqual([[[300, 250], [600, 400]]]);
	});

	test('the shape follows the mouse while drawing', async ({app}) => {
		await app.button('Line').click();
		await app.click([200, 200]);
		await app.page.mouse.move(500, 400);
		await app.page.mouse.move(500, 300);
		const painted = await app.page.evaluate(() => {
			const layers: any[] = [];
			map.eachLayer(layer => { if ('getLatLngs' in layer) { layers.push(layer); } });
			return layers.map(layer => layer.getLatLngs().map((p: any) => {
				const {x, y} = map.latLngToContainerPoint(p);
				return [Math.round(x), Math.round(y)];
			}));
		});
		expect(painted).toEqual([[[200, 200], [500, 300]]]);
	});

	test('a dot shows where the next point goes', async ({app}) => {
		const dot = app.page.locator('.ldk-next');
		const center = async () => { const box = (await dot.boundingBox())!; return [box.x + box.width / 2, box.y + box.height / 2]; };
		await app.button('Polygon').click();
		await expect(dot).toBeHidden();
		await app.page.mouse.move(200, 200);
		expect(await center()).toEqual([200, 200]);
		await app.click([200, 200]);
		await expect(dot).toBeHidden(); // it became the first point
		await app.click([400, 200], [300, 400]);
		await app.page.mouse.move(500, 300);
		expect(await center()).toEqual([500, 300]);
		await app.page.mouse.move(204, 203); // a click here closes the shape
		await expect(dot).toBeHidden();
		await app.page.mouse.move(500, 300);
		await app.page.mouse.move(900, 300);
		await expect(dot).toBeHidden();
		await app.press('Enter');
		await expect(dot).toHaveCount(0);
	});

	test('the first and last point always show, even with others close by', async ({app}) => {
		await app.button('Polygon').click();
		await app.click([300, 300], [312, 300], [324, 300]);
		await app.page.mouse.move(500, 500);
		expect(await Promise.all([300, 312, 324].map(x => app.hasHandle([x, 300])))).toEqual([true, false, true]);
	});

	test('clicks while drawing go to the tool, not to what is on the map', async ({app}) => {
		await app.load({type: 'Polygon', points: [[[100, 100], [700, 100], [700, 500], [100, 500], [100, 100]]]});
		await app.page.evaluate(() => {
			let clicks = 0;
			draw.shapes.getLayers()[0].on('click', () => { clicks++; });
			map.on('click', () => { clicks++; });
			Object.assign(window, {clicks: () => clicks});
		});
		await app.draw('Line', [200, 200], [300, 250]);
		expect(await app.shapes()).toHaveLength(2);
		expect(await app.page.evaluate('clicks()')).toBe(0);
		await app.click([400, 400]);
		expect(await app.page.evaluate('clicks()')).toBe(2);
	});

	test('draws again and again', async ({app}) => {
		for (let i = 0; i < 3; i++) { await app.draw('Polygon', [200 + i * 100, 200], [280 + i * 100, 200], [240 + i * 100, 300]); }
		expect(await app.shapes()).toHaveLength(3);
		// nothing is left of the drafts
		expect(await app.drafts()).toBe(0);
	});
});
