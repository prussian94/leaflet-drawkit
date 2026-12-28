import {everywhere, expect, test, type App, type XY} from './app.ts';

// Drawing lines by hand, by holding the mouse button down or with a finger.

const pencil = (app: App) => app.button('Draw by hand');
const message = ({page}: App) => page.locator('.ldk-message').textContent();
/** Places on a circle, as people would draw it. */
const round = (x: number, y: number, r: number, turn = 360): XY[] => Array.from({length: 25}, (_, i) => {
	const angle = turn * i / 24 * Math.PI / 180;
	return [Math.round(x + r * Math.cos(angle)), Math.round(y + r * Math.sin(angle))];
});
const start = async (app: App, tool: string) => {
	await app.button(tool).click();
	if (await pencil(app).getAttribute('aria-pressed') === 'false') { await pencil(app).click(); }
};

everywhere(() => {
	test('a line is done when the button goes up', async ({app}) => {
		await start(app, 'Line');
		expect(await message(app)).toBe('Hold down and draw');
		await app.drag([200, 300], [300, 200], [400, 300]);
		const [line] = await app.shapes();
		expect(line).toHaveLength(3); // it only needs its corner
		expect([line[0], line[2]]).toEqual([[200, 300], [400, 300]]);
		expect(Math.hypot(line[1]![0] - 300, line[1]![1] - 200)).toBeLessThan(3);
		expect([await app.selected(), await app.drafts()]).toEqual([1, 0]);
		expect(await app.page.evaluate(() => map.getCenter().lat)).toBeCloseTo(41); // the map didn't move
	});

	test('a polygon closes where it started', async ({app}) => {
		await start(app, 'Polygon');
		await app.drag(...round(300, 300, 100) as [XY, ...XY[]]);
		const [ring] = await app.shapes();
		expect(ring.length).toBeGreaterThan(8);
		expect(ring.length).toBeLessThan(30);
		for (const p of ring) { expect(Math.abs(Math.hypot(p![0] - 300, p![1] - 300) - 100)).toBeLessThan(4); }
		expect(ring.slice(1).every(p => Math.hypot(p![0] - ring[0]![0], p![1] - ring[0]![1]) > 8)).toBe(true);
	});
});

for (const leaflet of ['1', '2'] as const) {
	test.describe(`Leaflet ${leaflet}`, () => {
		test.use({leaflet});

		test('clicks and strokes go together, and undo takes back a whole stroke', async ({app}) => {
			await start(app, 'Line');
			await app.click([100, 100], [200, 100]);
			await app.drag([200, 100], [300, 200], [400, 100]);
			const points = () => app.page.evaluate(() => draw.drawing!.form.points as unknown[]).then(all => all.length);
			expect(await points()).toBe(4);
			await app.click([500, 100]);
			expect(await points()).toBe(5);
			await app.press('Control+z', 'Control+z');
			expect(await points()).toBe(2);
			await app.press('Control+y');
			expect(await points()).toBe(4);
			await app.press('Enter');
			expect((await app.shapes())[0]).toHaveLength(4);
		});

		test('a corridor asks for its width, and undo goes back to the stroke', async ({app}) => {
			await start(app, 'Corridor');
			await app.drag([200, 300], [300, 200], [400, 300]);
			expect(await message(app)).toBe('Move away from the line to set the width');
			await app.press('Control+z');
			expect(await app.page.evaluate(() => (draw.drawing!.form.points as unknown[]).length)).toBe(3);
			await app.press('Control+z');
			expect(await app.page.evaluate(() => (draw.drawing!.form.points as unknown[]).length)).toBe(0);
			await app.press('Control+y', 'Enter', 'Enter');
			expect((await app.shapes())[0]).toHaveLength(3);
		});

		test('Escape drops a stroke, and then the drawing', async ({app}) => {
			await start(app, 'Line');
			await app.page.mouse.move(200, 300);
			await app.page.mouse.down();
			await app.page.mouse.move(400, 300, {steps: 5});
			expect(await app.label()).toEqual([expect.stringMatching(/^Length 2\.\d+ km$/), expect.stringMatching(/^Position /)]);
			await app.press('Escape');
			await app.page.mouse.up();
			expect(await app.shapes()).toEqual([]);
			expect(await message(app)).toBe('Hold down and draw');
			await app.press('Escape');
			expect(await app.page.evaluate(() => draw.tool)).toBeNull();
			expect(await app.drafts()).toBe(0);
		});

		test('it stays on for the next shape, and without it the map moves', async ({app}) => {
			await start(app, 'Line');
			await app.drag([200, 300], [400, 300]);
			await app.button('Polygon').click();
			await expect(pencil(app)).toHaveAttribute('aria-pressed', 'true');
			await pencil(app).click();
			expect(await message(app)).toBe('Place the first point');
			await app.drag([400, 300], [500, 300]);
			expect(await app.page.evaluate(() => map.getCenter().lng)).toBeLessThan(29);
			await app.button('Circle').click();
			await expect(pencil(app)).toBeHidden();
			await app.button('Marker group').click();
			await expect(pencil(app)).toBeHidden();
		});

		test('ends snap to other shapes', async ({app}) => {
			await app.page.evaluate(() => { draw.snap = true; });
			await app.load({type: 'LineString', points: [[200, 100], [200, 400]]}, {type: 'LineString', points: [[500, 100], [500, 400]]});
			await start(app, 'Line');
			await app.drag([206, 104], [300, 200], [494, 396]);
			const line = (await app.shapes())[2];
			expect([line[0], line.at(-1)]).toEqual([[200, 100], [500, 400]]);
		});

		test('no more points than allowed', async ({app}) => {
			await app.restart({freehand: true, shapeOptions: {polygon: {maxPoints: 5}}});
			await app.button('Polygon').click();
			await app.drag(...round(300, 300, 100) as [XY, ...XY[]]);
			expect((await app.shapes())[0]).toHaveLength(5);
		});

		test('edges that are not allowed to cross', async ({app}) => {
			await app.restart({freehand: true, shapeOptions: {line: {allowSelfIntersection: false}}});
			await app.button('Line').click();
			await app.page.mouse.move(200, 300);
			await app.page.mouse.down();
			for (const [x, y] of [[400, 300], [300, 200], [300, 400]]) { await app.page.mouse.move(x, y, {steps: 8}); }
			expect(await app.label()).toEqual(['Edges can\'t cross']);
			await app.page.mouse.up();
			expect(await app.bar()).toEqual(['Edges can\'t cross']);
			expect(await app.shapes()).toEqual([]);
			await app.drag([200, 300], [400, 300], [300, 200]);
			expect((await app.shapes())[0]).toHaveLength(3);
		});

		test('cuts and splits by hand', async ({app}) => {
			const square = [[200, 200], [400, 200], [400, 400], [200, 400], [200, 200]];
			await app.load({type: 'Polygon', points: [square]});
			await start(app, 'Cut out');
			expect(await message(app)).toBe('Draw around what to cut out');
			await app.drag(...round(300, 300, 50) as [XY, ...XY[]]);
			expect((await app.shapes())[0].filter(p => !p)).toHaveLength(1);
			await app.button('Split').click();
			await app.drag([300, 150], [300, 450]);
			expect(await app.shapes()).toHaveLength(2);
			await app.press('Control+z', 'Control+z');
			expect(await app.shapes()).toEqual([square.slice(0, 4)]);
		});

		test('apps can turn it on, and hear about each stroke once', async ({app}) => {
			await app.page.evaluate(() => {
				draw.freehand = true;
				draw.on('point', ({points, shape}) => { log.push(['point', `${shape} ${points.length}`]); });
			});
			await app.button('Line').click();
			await app.drag([200, 300], [300, 200], [400, 300]);
			expect(await app.page.evaluate(() => log.filter(([name]) => name === 'point'))).toEqual([['point', 'line 3']]);
		});
	});
}

test.describe('with a finger', () => {
	test.use({touch: true});

	test('one finger draws', async ({app}) => {
		await app.button('Polygon').tap();
		await pencil(app).tap();
		await app.swipe([200, 200], [400, 200], [400, 400], [205, 395], [203, 210]);
		expect((await app.shapes())[0].length).toBeGreaterThanOrEqual(4);
		expect(await app.selected()).toBe(1);
	});

	test('two fingers move the map, and drop the stroke', async ({app, browserName}) => {
		test.skip(browserName !== 'chromium', 'only Chromium can press with several fingers');
		await app.button('Line').tap();
		await pencil(app).tap();
		await app.fingers([[[300, 300]], [[320, 300]], [[340, 300], [500, 300]], [[340, 350], [500, 350]], [[340, 400], [500, 400]]]);
		expect(await app.shapes()).toEqual([]);
		expect(await app.page.evaluate(() => draw.drawing!.canUndo)).toBe(false);
	});
});
