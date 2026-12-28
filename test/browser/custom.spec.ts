import {everywhere, expect, PIXEL, test, type App} from './app.ts';

// Shapes that an app adds with `defineShape`.

/** Two kinds: a star has a center and sizes, and a zigzag has a line of points and a width. */
async function define(app: App): Promise<void> {
	await app.page.evaluate(() => {
		const {defineShape, Draw, DrawToolbar} = Drawkit;
		const Star = defineShape({
			type: 'star',
			label: 'Star',
			icon: '<path d="m12 3 3 6 6 1-4 5 1 6-6-3-6 3 1-6-4-5 6-1z"/>',
			sizes: {radius: 1000, tips: 5, rotation: 0},
			style: {color: 'red'},
			outline: ({points: [center], radius, rotation, tips}, ground) => Array.from({length: 2 * tips}, (_, i) =>
				ground.destination(center, i % 2 ? radius / 2 : radius, rotation + i * 180 / tips)),
			handles: [{
				name: 'Tip',
				sets: ['radius', 'rotation'],
				hint: 'Drag the tip outward',
				at: ({points: [center], radius, rotation}, ground) => ground.destination(center, radius, rotation),
				pull: ({points: [center]}, to, ground, {lock}) => ({
					radius: ground.distance(center, to),
					rotation: lock ? 0 : ground.bearing(center, to)
				})
			}]
		});
		const Zigzag = defineShape({
			type: 'zigzag',
			minPoints: 2,
			maxPoints: Infinity,
			closed: false,
			sizes: {height: 200},
			outline: ({points, height}, ground) => points.flatMap((p, i) => i ? [ground.destination(points[i - 1], height, 0), p] : [p])
		});
		buttons.remove();
		draw.destroy();
		const again = new Draw(map);
		Object.assign(window, {Star, Zigzag, draw: again, buttons: new DrawToolbar(again).addTo(map)});
	});
}

everywhere(() => {
	test('a custom shape has a button, and is drawn like the others', async ({app}) => {
		await define(app);
		await app.button('Star').click();
		await expect(app.page.getByText('Place the center')).toBeVisible();
		await app.click([400, 300]);
		await expect(app.page.getByText('Drag the tip outward')).toBeVisible();
		await app.click([400, 200]);
		expect(await app.shapes()).toEqual([[[400, 300]]]);
		expect(await app.saved()).toEqual([{type: 'star', radius: expect.closeTo(100 * PIXEL, -1), tips: 5, rotation: 0}]);
		expect(await app.bar()).toEqual(['Radius 1.44 km', 'Rotation 0.0°', 'Perimeter 9.57 km', 'Area 3.05 km²', 'Tips 5']);
		await app.drag([400, 200], [500, 300]);
		expect((await app.saved())[0].rotation).toBeCloseTo(90, 1);
		await app.press('Escape', 'Escape');
		await app.click([350, 300]); // between two tips there's only half of the radius
		expect(await app.selected()).toBe(1);
	});

	test('one with a line of points is drawn like a line', async ({app}) => {
		await define(app);
		await app.button('zigzag').click(); // without a label, that's its type
		await app.click([200, 300], [300, 300], [400, 300]);
		await app.press('Enter');
		expect(await app.shapes()).toEqual([[[200, 300], [300, 300], [400, 300]]]);
		expect(await app.saved()).toEqual([{type: 'zigzag', height: 200}]);
		await app.drag([350, 300], [350, 400]); // the middle of an edge
		expect((await app.shapes())[0]).toHaveLength(4);
	});
});

for (const leaflet of ['1', '2'] as const) {
	test.describe(`Leaflet ${leaflet}`, () => {
		test.use({leaflet});

		test('it can be saved, loaded, made by the app and have its own options', async ({app}) => {
			await define(app);
			const result = await app.page.evaluate(() => {
				const {L, Star} = window as any;
				draw.add(new Star([41, 29], {radius: 500, weight: 7}));
				(draw.shapeOptions as any).star = {radius: 700, rotation: 10, fillOpacity: 1};
				(draw as any).start('star').addPoint(new L.LatLng(41.01, 29));
				const before = draw.toGeoJSON(), options = draw.shapes.getLayers().map(({options}: any) => [options.color, options.weight, options.fillOpacity]);
				const after = draw.load(JSON.parse(JSON.stringify(before))).toGeoJSON();
				return {before, after, options, outline: draw.toGeoJSON({outline: true}).features.map(f => f.geometry.type)};
			});
			expect(result.after).toEqual(result.before);
			expect(result.before.features.map(f => f.properties.shape)).toEqual([
				{type: 'star', radius: 500, tips: 5, rotation: 0}, {type: 'star', radius: 700, tips: 5, rotation: 10}
			]);
			expect(result.options).toEqual([['red', 7, 0.2], ['red', 3, 1]]);
			expect(result.outline).toEqual(['Polygon', 'Polygon']);
		});

		test('defining a shape again replaces it', async ({app}) => {
			await define(app);
			await define(app);
			expect(await app.button('Star').count()).toBe(1);
			expect(await app.page.evaluate(() => {
				const {Star} = window as any;
				return draw.add(new Star([41, 29])) instanceof Star;
			})).toBe(true);
		});

		test('a toolbar can have only some tools, and an unknown one is an error', async ({app}) => {
			await define(app);
			await app.restart({}, {tools: ['star', 'line'] as any});
			expect(await app.page.locator('.ldk-group').first().getByRole('button').evaluateAll(all => all.map(b => b.getAttribute('aria-label'))))
				.toEqual(['Select', 'Star', 'Line']);
			expect(await app.page.evaluate(() => {
				try { return draw.start('spaceship' as any); } catch (error) { return (error as Error).message; }
			})).toMatch(/^Unknown shape "spaceship"\. Known shapes: line, .*text, star, zigzag\.$/);
		});
	});
}
