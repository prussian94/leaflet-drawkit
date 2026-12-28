import {everywhere, expect, PIXEL, test, type App, type XY} from './app.ts';

// Rectangles, circles and dots. Their handles are not the points that get saved.

/** 200 by 100 pixels, in the middle of the map. The handle for turning it is 24 pixels above its top. */
const rectangle = {type: 'Polygon', points: [[[300, 350], [300, 250], [500, 250], [500, 350], [300, 350]]], shape: {type: 'rectangle'}};
const corners = rectangle.points[0].slice(0, -1);
const turn: XY = [400, 226];
/** A radius of 100 pixels is 1,440.6 m here. */
const circle = {type: 'Point', points: [400, 300], shape: {type: 'circle', radius: 1440.6}};

/** The radius of the first circle, in pixels to the right. */
const radius = async (app: App) => (await app.size()).radius! / PIXEL;

everywhere(() => {
	test('a rectangle goes from one corner to the other, with a drag or two clicks', async ({app}) => {
		const wanted = [[200, 350], [200, 200], [400, 200], [400, 350]];
		await app.button('Rectangle').click();
		await app.drag([200, 200], [300, 220], [400, 350]);
		expect(await app.shapes()).toEqual([wanted]);
		expect(await app.events()).toBe('tool tool create select');

		await app.draw('Rectangle', [400, 350], [200, 200]); // backwards, and on top of the first one
		expect(await app.shapes()).toEqual([wanted, wanted]);
		expect(await app.saved()).toEqual([{type: 'rectangle'}, {type: 'rectangle'}]);
		expect(await app.drafts()).toBe(0); // the drafts are gone
	});

	test('a circle goes from its center outward, with a drag or two clicks', async ({app}) => {
		await app.button('Circle').click();
		await app.drag([400, 300], [450, 300], [500, 300]);
		expect(await app.shapes()).toEqual([[[400, 300]]]);
		expect(await radius(app)).toBeCloseTo(100, 1);
		expect(await app.events()).toBe('tool tool create select');
		await app.draw('Circle', [400, 300], [400, 200]);
		const [first, second] = await app.saved();
		expect(first).toEqual({type: 'circle', radius: expect.closeTo(1440.6, 0)});
		expect(second).toEqual({type: 'circle', radius: expect.closeTo(1440.6, -1)}); // upward, a pixel is a bit shorter
	});

	test('a tiny drag was meant as a click', async ({app}) => {
		await app.button('Rectangle').click();
		await app.drag([200, 200], [204, 203]);
		expect(await app.shapes()).toEqual([]);
		await app.click([400, 350]);
		expect(await app.shapes()).toEqual([[[200, 350], [200, 200], [400, 200], [400, 350]]]);
	});

	test('Escape and undo take back the first corner', async ({app}) => {
		await app.button('Rectangle').click();
		await app.page.mouse.move(200, 200);
		await app.page.mouse.down();
		await app.page.mouse.move(400, 350, {steps: 3});
		await app.press('Escape');
		await app.page.mouse.move(420, 370);
		await app.page.mouse.up();
		expect([await app.shapes(), await app.label()]).toEqual([[], []]);
		await app.page.mouse.move(430, 380); // it starts again
		expect(await app.label()).toEqual([expect.stringMatching(/^Position/)]);
		expect(await app.page.evaluate(() => draw.tool)).toBe('rectangle');

		await app.click([200, 200]);
		await app.press('Control+z', 'Control+z', 'Control+y');
		await app.click([400, 350]);
		expect(await app.shapes()).toEqual([[[200, 350], [200, 200], [400, 200], [400, 350]]]);

		await app.button('Circle').click();
		await app.click([600, 200]);
		await app.press('Escape');
		expect(await app.page.evaluate(() => draw.tool)).toBeNull();
		expect(await app.shapes()).toHaveLength(1);
	});

	test('Shift makes a square, also without moving the mouse', async ({app}) => {
		const label = async () => (await app.label()).slice(0, 2);
		await app.button('Rectangle').click();
		await app.click([200, 200]);
		await app.page.mouse.move(400, 300);
		expect(await label()).toEqual(['Width 2.88 km', 'Height 1.44 km']);
		await app.page.keyboard.down('Shift');
		expect(await label()).toEqual(['Width 2.88 km', 'Height 2.88 km']);
		await app.page.keyboard.up('Shift');
		expect(await label()).toEqual(['Width 2.88 km', 'Height 1.44 km']);
		await app.page.keyboard.down('Shift');
		await app.click([300, 400]);
		await app.page.keyboard.up('Shift');
		expect(await app.shapes()).toEqual([[[200, 400], [200, 200], [400, 200], [400, 400]]]);
	});

	test('the corners and sides of a rectangle can be dragged', async ({app}) => {
		await app.load(rectangle);
		await app.click([400, 300]);
		await app.drag([500, 250], [560, 200]);
		expect(await app.shapes()).toEqual([[[300, 350], [300, 200], [560, 200], [560, 350]]]);
		await app.drag([300, 275], [260, 400]); // the left side only goes left and right
		expect(await app.shapes()).toEqual([[[260, 350], [260, 200], [560, 200], [560, 350]]]);
		await app.drag([410, 350], [410, 100]); // the bottom, past the top
		expect(await app.shapes()).toEqual([[[260, 200], [260, 100], [560, 100], [560, 200]]]);
		await app.page.keyboard.down('Shift');
		await app.drag([560, 100], [410, 190]); // with the same proportions
		await app.page.keyboard.up('Shift');
		expect(await app.shapes()).toEqual([[[260, 200], [260, 150], [410, 150], [410, 200]]]);
		expect(await app.events()).toBe('select update update update update');

		await app.press('Control+z', 'Control+z', 'Control+z', 'Control+z');
		expect(await app.shapes()).toEqual([corners]);
		expect(await app.page.evaluate(() => draw.canUndo)).toBe(false);
	});

	test('a rectangle can be turned, and then its sides move at that angle', async ({app}) => {
		await app.load(rectangle);
		await app.click([400, 300]);
		await app.drag(turn, [480, 260], [500, 300]); // to the right of the center
		expect(await app.shapes()).toEqual([[[350, 200], [450, 200], [450, 400], [350, 400]]]);
		expect((await app.size()).rotation).toBeCloseTo(90, 6);
		await app.press('Control+z');
		expect(await app.shapes()).toEqual([corners]);

		await app.page.keyboard.down('Shift');
		await app.drag(turn, [450, 254]); // about 47 degrees, which Shift makes 45
		await app.page.keyboard.up('Shift');
		expect((await app.size()).rotation).toBeCloseTo(45, 6);
		const [[a, b, c, d]] = await app.shapes() as XY[][], off = Math.round(100 * Math.SQRT1_2);
		await app.drag([400 + off, 300 + off], [400 + 2 * off, 300 + 2 * off]); // the right side
		expect((await app.shapes())[0].slice(0, 2)).toEqual([a, b]);
		const near = ([x, y]: XY) => [expect.closeTo(x + off, -0.4), expect.closeTo(y + off, -0.4)];
		expect((await app.shapes())[0].slice(2)).toEqual([near(c), near(d)]);
		expect((await app.size()).rotation).toBeCloseTo(45, 4);
	});

	test('the center and the edge of a circle can be dragged', async ({app}) => {
		await app.load(circle);
		await app.click([350, 280]);
		expect(await Promise.all([[400, 300], [500, 300], [400, 400], [300, 300], [400, 200]].map(p => app.hasHandle(p as XY))))
			.toEqual([true, true, true, true, true]);
		await app.drag([500, 300], [550, 300]);
		expect(await radius(app)).toBeCloseTo(150, 1);
		await app.drag([400, 150], [400, 250]);
		expect(await radius(app)).toBeCloseTo(50, 0);
		await app.drag([400, 300], [300, 200]);
		expect(await app.shapes()).toEqual([[[300, 200]]]);
		await app.drag([320, 220], [520, 320]); // not on a handle, so this moves it too
		expect(await app.shapes()).toEqual([[[500, 300]]]);
		expect(await app.events()).toBe('select update update update update');
		await app.press('Control+z', 'Control+z', 'Control+z', 'Control+z');
		expect(await app.saved()).toEqual([circle.shape]);
	});

	test('Escape during a drag takes it back', async ({app}) => {
		const grips: XY[][] = [[[320, 270], [500, 250], [500, 300], turn], [[620, 280], [650, 400], [650, 300]]];
		await app.load(rectangle, {...circle, points: [650, 300]});
		for (const [inside, ...handles] of grips) {
			await app.press('Escape');
			await app.click(inside);
			for (const [x, y] of [inside, ...handles]) {
				await app.page.mouse.move(x, y);
				await app.page.mouse.down();
				await app.page.mouse.move(x + 60, y + 40, {steps: 3});
				await app.press('Escape');
				await app.page.mouse.up();
				expect(await app.shapes()).toEqual([corners, [[650, 300]]]);
				expect(await app.saved()).toEqual([rectangle.shape, circle.shape]);
			}
		}
		expect(await app.page.evaluate(() => draw.canUndo)).toBe(false);
	});

	test('dots can be placed, and dragged right away', async ({app}) => {
		await app.draw('Dot', [300, 300]);
		await app.press('Escape');
		expect([await app.selected(), await app.saved()]).toEqual([0, [{type: 'circleMarker'}]]);
		await app.drag([305, 296], [405, 396]); // it's grabbed off center
		expect(await app.shapes()).toEqual([[[400, 400]]]);
		expect(await app.selected()).toBe(1);
		await app.press('Escape');
		await app.click([414, 400]); // next to it
		expect(await app.selected()).toBe(1);
		await app.press('Escape');
		await app.click([420, 400]);
		expect(await app.selected()).toBe(0);
	});

	test('what is on top of a dot is not a way to drag it', async ({app}) => {
		const cover = {type: 'Polygon', points: [[[200, 200], [400, 200], [400, 400], [200, 400], [200, 200]]]};
		await app.load({type: 'Point', points: [300, 300], shape: {type: 'circleMarker'}}, cover);
		await app.drag([300, 300], [350, 350]);
		expect(await app.events()).toBe(''); // the map moved
		expect((await app.shapes())[0]).toEqual([[350, 350]]);
	});

	test('zooming between the two clicks keeps the first one in its place', async ({app}) => {
		await app.button('Rectangle').click();
		await app.click([300, 200]);
		await app.page.evaluate(() => { map.setZoom(14, {animate: false}); });
		expect(await app.hasHandle([200, 100])).toBe(true); // twice as far from the middle of the map
		await app.click([400, 300]);
		expect(await app.shapes()).toEqual([[[200, 300], [200, 100], [400, 100], [400, 300]]]);
	});
});

for (const leaflet of ['1', '2'] as const) {
	test.describe(`Leaflet ${leaflet}`, () => {
		test.use({leaflet});

		test('a shape keeps its size on the ground when it moves towards a pole', async ({app}) => {
			await app.page.evaluate(() => { map.setView([20, 0], 3, {animate: false}); });
			await app.load({...rectangle, points: [[[300, 450], [300, 400], [400, 400], [400, 450], [300, 450]]]});
			await app.click([350, 425]);
			await app.drag([350, 376], [380, 385]); // turned a little
			const before = await app.size(), [[a, , c]] = await app.shapes() as XY[][];
			await app.drag([360, 430], [460, 130]);
			const after = await app.size(), [[d, , f]] = await app.shapes() as XY[][];
			for (const name of ['width', 'height', 'rotation'] as const) { expect(after[name]! / before[name]!).toBeCloseTo(1, 5); }
			expect(Math.hypot(f[0] - d[0], f[1] - d[1]) / Math.hypot(c[0] - a[0], c[1] - a[1])).toBeGreaterThan(1.2); // on the map, it grew
		});

		test('the keyboard reaches every handle', async ({app}) => {
			await app.load(rectangle);
			await app.click([400, 300]);
			const names: (string | null)[] = [];
			for (let i = 0; i < 9; i++) {
				await app.press('Tab');
				names.push(await app.page.evaluate(() => document.activeElement!.getAttribute('aria-label')));
			}
			expect(names).toEqual([
				'Point 1 of 4', 'Point 2 of 4', 'Point 3 of 4', 'Point 4 of 4',
				'Side 1 of 4', 'Side 2 of 4', 'Side 3 of 4', 'Side 4 of 4', 'Rotate'
			]);
			await app.press('ArrowRight', 'Shift+ArrowUp', 'ArrowUp'); // a degree or ten at a time
			expect((await app.size()).rotation).toBeCloseTo(350, 6);
			await app.press('Shift+ArrowDown');
			expect(await app.shapes()).toEqual([corners]);
			await app.press('Shift+Tab', 'Shift+Tab', 'Shift+ArrowRight', 'ArrowUp'); // the right side
			expect(await app.shapes()).toEqual([[[300, 350], [300, 250], [510, 250], [510, 350]]]);
			await app.press('Tab', 'Tab', 'Tab');
			await expect(app.page.locator('.ldk-handle')).not.toBeFocused();

			await app.load(circle);
			await app.click([350, 300]);
			await app.press('Tab');
			await expect(app.button('Center')).toBeFocused();
			await app.press('Shift+ArrowLeft', 'Tab');
			await expect(app.button('Edge 1 of 4')).toBeFocused();
			await app.press('Shift+ArrowRight', 'Shift+ArrowRight');
			expect(await app.shapes()).toEqual([[[390, 300]]]);
			expect(await radius(app)).toBeCloseTo(120, 1);
		});

		test('their handles cannot be deleted, so Delete means the shape', async ({app}) => {
			await app.load(rectangle);
			await app.page.evaluate(() => {
				let count = 0;
				map.on('contextmenu', () => { count++; });
				Object.assign(window, {menus: () => count});
			});
			await app.click([400, 300]);
			await app.page.mouse.click(500, 250, {button: 'right'}); // the app can show a menu there
			expect([await app.shapes(), await app.page.evaluate('menus()')]).toEqual([[corners], 1]);
			await app.click([500, 250]);
			await expect(app.button('Point 3 of 4')).toBeFocused();
			await expect(app.button('Delete shape')).toBeVisible();
			await app.press('Delete');
			expect(await app.shapes()).toEqual([]);
			await app.press('Control+z');
			expect([await app.shapes(), await app.saved()]).toEqual([[corners], [rectangle.shape]]);
		});

		test('the cursor shows which way a handle goes', async ({app}) => {
			const cursors = async (...places: XY[]) => {
				const found: string[] = [];
				for (const [x, y] of places) {
					await app.page.mouse.move(x, y);
					found.push(await app.page.evaluate(([x, y]) => getComputedStyle(document.elementFromPoint(x, y)!).cursor, [x, y]));
				}
				return found;
			};
			await app.load(rectangle);
			await app.click([400, 300]);
			expect(await cursors([300, 350], [300, 250], [500, 250], [500, 350]))
				.toEqual(['nesw-resize', 'nwse-resize', 'nesw-resize', 'nwse-resize']);
			expect(await cursors([300, 300], [400, 250], turn, [420, 310])).toEqual(['ew-resize', 'ns-resize', 'grab', 'move']);
			await app.page.mouse.move(...turn);
			await app.page.mouse.down();
			const ours = () => app.page.evaluate(() => map.getContainer().dataset.ldkCursor);
			expect(await cursors([452, 248])).toEqual(['grabbing']); // 45 degrees
			await app.page.mouse.up();
			expect(await ours()).toBe('grab'); // before the mouse moves again
			await app.page.mouse.down();
			await app.page.mouse.move(500, 300, {steps: 3});
			await app.press('Escape');
			expect(await ours()).toBeUndefined();
			await app.page.mouse.up();
			expect(await cursors([400 + 71, 300 + 71])).toEqual(['nwse-resize']); // the right side
			await app.press('Escape');
			expect((await cursors([100, 500]))[0]).not.toMatch(/resize|move/);
		});

		test('drawing says what to do next, and has no Finish button', async ({app}) => {
			const steps = {
				Rectangle: ['Drag from corner to corner, or place the first corner', 'Place the opposite corner'],
				Circle: ['Drag from the center outward, or place the center', 'Place a point on the edge']
			};
			for (const [name, [first, second]] of Object.entries(steps)) {
				await app.button(name).click();
				await expect(app.page.getByText(first)).toBeVisible();
				await expect(app.button('Finish')).toBeHidden();
				await app.click([300, 300]);
				await expect(app.page.getByText(second)).toBeVisible();
				await expect(app.button('Finish')).toBeHidden();
				await app.press('Enter'); // nothing to finish
				await app.click([400, 400]);
				await app.press('Escape');
			}
			expect(await app.saved()).toMatchObject([{type: 'rectangle'}, {type: 'circle'}]);
		});

		test('a rectangle shows its width and height', async ({app}) => {
			await app.button('Rectangle').click();
			await app.page.mouse.move(200, 150);
			expect(await app.label()).toEqual(['Position 41.01941, 28.96563']);
			await app.click([200, 150]);
			await app.page.mouse.move(420, 270);
			const sizes = ['Width 3.17 km', 'Height 1.73 km', 'Rotation 0.0°', 'Perimeter 9.79 km', 'Area 5.48 km²'];
			expect(await app.label()).toEqual([...sizes.filter(size => !size.startsWith('Rotation')), 'Position 41.00387, 29.00339']);
			await app.click([420, 270]);
			expect([await app.label(), await app.bar()]).toEqual([[], sizes]);

			await app.page.mouse.move(310, 126);
			await app.page.mouse.down();
			await app.page.mouse.move(380, 150, {steps: 3});
			expect(await app.label()).toEqual(['Rotation 49.4°']);
			await app.page.mouse.up();
			expect(await app.bar()).toEqual([...sizes.slice(0, 2), 'Rotation 49.4°', ...sizes.slice(3)]);
		});

		test('a circle shows its radius', async ({app}) => {
			await app.button('Circle').click();
			await app.click([600, 350]);
			await app.page.mouse.move(690, 400);
			const sizes = ['Radius 1.48 km', 'Perimeter 9.32 km', 'Area 6.91 km²'];
			expect(await app.label()).toEqual(sizes);
			await app.click([690, 400]);
			expect(await app.bar()).toEqual(sizes);
			await app.page.mouse.move(600, 350);
			await app.page.mouse.down();
			await app.page.mouse.move(400, 300, {steps: 3});
			expect(await app.label()).toEqual(['Position 40.99998, 28.99996']);
			await app.page.mouse.up();
		});

		test('saved shapes are the same after loading', async ({app}) => {
			await app.draw('Rectangle', [200, 200], [400, 300]);
			await app.drag([300, 176], [340, 190]); // turned
			await app.draw('Circle', [500, 300], [560, 350]);
			await app.draw('Dot', [600, 200]);
			const result = await app.page.evaluate(() => {
				const {L} = window as any, before = JSON.stringify(draw.toGeoJSON());
				const leaflets = JSON.stringify(draw.shapes.toGeoJSON(7)); // what an app may use instead of ours
				const after = JSON.stringify(draw.load(JSON.parse(before)).toGeoJSON());
				const kinds = draw.shapes.getLayers().map(l => [L.Rectangle, L.Circle, L.CircleMarker].findIndex(type => l instanceof type));
				return {same: before === after, kinds, leaflets: JSON.parse(leaflets), ours: JSON.parse(before)};
			});
			expect(result.same).toBe(true);
			expect(result.kinds).toEqual([0, 1, 2]);
			expect(result.leaflets).toEqual(result.ours);
			expect(result.ours.features.map((f: any) => [f.geometry.type, f.properties.shape.type]))
				.toEqual([['Polygon', 'rectangle'], ['Point', 'circle'], ['Point', 'circleMarker']]);
		});

		test('data that was changed elsewhere loads as what it is now', async ({app}) => {
			const [a, b, c, d] = corners, polygon = (...ring: number[][]) => ({...rectangle, points: [[...ring, ring[0]]]});
			await app.load(
				polygon(a, d, c, b), // some programs turn rings around
				polygon(a, b, [c[0] + 1, c[1]], d), // about right
				polygon(a, b, [c[0] + 30, c[1]], d),
				polygon(a, b, c),
				{...rectangle, points: [...rectangle.points, [[350, 280], [450, 280], [400, 320], [350, 280]]]},
				{...circle, shape: {type: 'circle'}},
				{...circle, shape: {type: 'circle', radius: -5}},
				{...circle, shape: {type: 'spaceship'}}
			);
			expect(await app.saved()).toEqual([
				rectangle.shape, rectangle.shape, undefined, undefined, undefined, undefined, undefined, {type: 'spaceship'}
			]);
			expect((await app.shapes())[0]).toEqual(corners);
			await app.click([400, 340]); // a polygon has no handle for turning
			await app.press('Tab');
			await expect(app.button('Point 1 of 7')).toBeFocused();
		});

		test('an app can add its own rectangles and circles', async ({app}) => {
			const features = await app.page.evaluate(() => {
				const {L} = window as any, seen: unknown[] = [];
				draw.on('create', e => { seen.push([e.shape, e.feature.properties.shape]); });
				draw.add(new L.Rectangle([[41, 29], [41.01, 29.02]]));
				draw.add(new L.Circle([41, 29], {radius: 500}));
				draw.add(new L.CircleMarker([41, 29]));
				return seen;
			});
			expect(features).toEqual([
				['rectangle', {type: 'rectangle'}], ['circle', {type: 'circle', radius: 500}], ['circleMarker', {type: 'circleMarker'}]
			]);
		});

		test('they work on a flat map', async ({app}) => {
			await app.flatten();
			await app.draw('Rectangle', [200, 200], [400, 300]);
			expect(await app.bar()).toEqual(['Width 200', 'Height 100', 'Rotation 0.0°', 'Perimeter 600', 'Area 20,000']);
			await app.drag([300, 176], [360, 250]);
			expect(await app.shapes()).toEqual([[[250, 150], [350, 150], [350, 350], [250, 350]]]);
			expect(await app.bar()).toEqual(['Width 200', 'Height 100', 'Rotation 90.0°', 'Perimeter 600', 'Area 20,000']);
			await app.draw('Circle', [500, 300], [500, 200]);
			expect(await app.bar()).toEqual(['Radius 100', 'Perimeter 628', 'Area 31,416']);
			await app.drag([600, 300], [550, 300]);
			expect((await app.bar())[0]).toBe('Radius 50.0');
		});
	});
}
