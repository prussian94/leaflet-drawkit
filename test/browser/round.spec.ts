import {everywhere, expect, PIXEL, test, type App, type XY} from './app.ts';

// Ellipses, sectors and arcs: a center, one or two radii, and angles. Directions are clockwise from north.

/** The radius of all these is 100 pixels, or 50 for the shorter one of the ellipse and the inner one of the sector. Their center is at [400, 300]. */
const round = (type: string, sizes: object) => ({type: 'Point', points: [400, 300], shape: {type, ...sizes}});
const ellipse = round('ellipse', {radiusX: 1440.6, radiusY: 720.3, rotation: 0});
const sector = round('sector', {innerRadius: 720.3, outerRadius: 1440.6, start: 0, end: 90});
const arc = round('arc', {radiusX: 1440.6, radiusY: 1440.6, rotation: 0, start: 0, end: 90});

/** This many pixels in meters. That can be one more or less, because the mouse is on whole pixels. */
const pixels = (count: number) => expect.closeTo(count * PIXEL, -Math.log10(2 * PIXEL));
/** Going right on a web map isn't exactly east. */
const degrees = (angle: number) => expect.closeTo(angle, 0);

/** The names of all handles, in the order of the Tab key. */
async function names(app: App): Promise<string[]> {
	const found: string[] = [];
	for (;;) {
		await app.press('Tab');
		const name = await app.page.evaluate(() => document.querySelector('.ldk-handle:focus')?.getAttribute('aria-label'));
		if (!name) { return found; }
		found.push(name);
	}
}

everywhere(() => {
	test('an ellipse goes from its center outward, with a drag or two clicks', async ({app}) => {
		await app.button('Ellipse').click();
		await app.drag([400, 300], [450, 310], [500, 350]);
		expect(await app.shapes()).toEqual([[[400, 300]]]);
		expect(await app.saved()).toEqual([{type: 'ellipse', radiusX: pixels(100), radiusY: pixels(50), rotation: 0}]);
		expect(await app.events()).toBe('tool tool create select');
		for (const place of [[400, 300], [500, 300], [300, 300], [400, 250], [400, 350], [400, 226]] as XY[]) {
			expect([place, await app.hasHandle(place)]).toEqual([place, true]);
		}

		await app.button('Ellipse').click();
		await app.click([400, 300]);
		await app.page.keyboard.down('Shift');
		await app.click([320, 260]); // Shift makes a circle
		await app.page.keyboard.up('Shift');
		expect((await app.saved())[1]).toEqual({type: 'ellipse', radiusX: pixels(80), radiusY: pixels(80), rotation: 0});
		expect(await app.drafts()).toBe(0); // the drafts are gone
	});

	test('the handles of an ellipse change one radius, or both with Shift', async ({app}) => {
		await app.load(ellipse);
		await app.click([440, 310]);
		await app.drag([500, 300], [550, 340]);
		expect(await app.saved()).toEqual([{...ellipse.shape, radiusX: pixels(150)}]);
		await app.page.keyboard.down('Shift');
		await app.drag([400, 250], [400, 200]);
		await app.page.keyboard.up('Shift');
		expect(await app.saved()).toEqual([{...ellipse.shape, radiusX: pixels(300), radiusY: pixels(100)}]);
		await app.drag([400, 400], [410, 240]); // past the center
		expect(await app.saved()).toEqual([{...ellipse.shape, radiusX: pixels(300), radiusY: pixels(60)}]);
		await app.press('Control+z', 'Control+z', 'Control+z');
		expect(await app.saved()).toEqual([ellipse.shape]);

		await app.drag([400, 226], [480, 260], [520, 300]);
		expect(await app.saved()).toEqual([{...ellipse.shape, rotation: degrees(90)}]);
		await app.drag([450, 300], [470, 300]); // what was the top
		expect(await app.saved()).toEqual([{...ellipse.shape, radiusY: pixels(70), rotation: degrees(90)}]);
		await app.page.keyboard.down('Shift');
		await app.drag([494, 300], [470, 250]);
		await app.page.keyboard.up('Shift');
		expect((await app.saved())[0].rotation).toBe(60);
	});

	test('a sector gets its center, then its inner radius and start, then its outer radius and end', async ({app}) => {
		await app.button('Sector').click();
		await app.click([400, 300]);
		await expect(app.page.getByText('Set the inner radius and the start')).toBeVisible();
		await app.page.mouse.move(400, 250);
		expect(await app.label()).toEqual(['Radius 720 m', 'Direction 0.0°']);
		await app.click([400, 250]);
		await expect(app.page.getByText('Set the outer radius and the end')).toBeVisible();
		await app.page.mouse.move(500, 300, {steps: 4});
		expect(await app.label()).toEqual([
			'Radius 720 m · 1.44 km', 'Angle 90.0°', 'Direction 0.0° · 90.0°', 'Perimeter 4.83 km', 'Area 1.22 km²'
		]);
		await app.page.mouse.move(400, 400, {steps: 4});
		await app.page.mouse.move(300, 300, {steps: 4});
		await app.click([300, 300]);
		expect(await app.shapes()).toEqual([[[400, 300]]]);
		expect(await app.saved()).toEqual([
			{type: 'sector', innerRadius: pixels(50), outerRadius: pixels(100), start: 0, end: degrees(270)}
		]);
		expect(await app.events()).toBe('tool tool create select');

		await app.press('Escape');
		for (const place of [[350, 250], [420, 280], [400, 310]] as XY[]) { // the part that's missing, and inside of the ring
			await app.click(place);
			expect([place, await app.selected()]).toEqual([place, 0]);
		}
		await app.click([450, 250]);
		expect(await app.selected()).toBe(1);
	});

	test('close to its center, a sector has no inner radius', async ({app}) => {
		await app.draw('Sector', [400, 300], [400, 290], [500, 300]);
		expect(await app.saved()).toEqual([{type: 'sector', innerRadius: 0, outerRadius: pixels(100), start: 0, end: degrees(90)}]);
		expect((await app.bar()).slice(0, 1)).toEqual(['Radius 0 m · 1.44 km']);
		await app.press('Escape');
		await app.click([408, 292]);
		expect(await app.selected()).toBe(1);

		const at = (radius: number): XY => [400 + radius * Math.SQRT1_2, 300 - radius * Math.SQRT1_2];
		await app.drag(at(16), at(40)); // its handle is next to the one of the center
		expect((await app.saved())[0].innerRadius).toEqual(pixels(40));
		await app.drag(at(40), at(20), at(5));
		expect((await app.saved())[0].innerRadius).toBe(0);
		await app.drag(at(100), at(60), at(10)); // that's the outer one, which always stays
		expect(await app.saved()).toEqual([{type: 'sector', innerRadius: 0, outerRadius: pixels(10), start: 0, end: degrees(90)}]);
	});

	test('a sector all the way around is a ring', async ({app}) => {
		await app.load({...sector, shape: {...sector.shape, end: 360}});
		await app.click([400, 270]);
		expect(await app.selected()).toBe(0);
		await app.click([330, 300]);
		expect(await app.selected()).toBe(1);
		expect(await app.bar()).toEqual([
			'Radius 720 m · 1.44 km', 'Angle 360.0°', 'Direction 0.0° · 0.0°', 'Perimeter 13.6 km', 'Area 4.89 km²'
		]);
		expect(await app.page.evaluate(() => (draw.toGeoJSON({outline: true}).features[0].geometry as any).coordinates.length)).toBe(2);
	});

	test('an arc is a line, which can also be part of an ellipse', async ({app}) => {
		await app.button('Arc').click();
		await app.drag([400, 300], [400, 200]); // the center and the start in one go
		await app.page.mouse.move(470, 230, {steps: 4});
		await app.click([500, 300]);
		const {type, radiusX, start, end} = (await app.saved())[0];
		expect([type, radiusX, start, end]).toEqual(['arc', pixels(100), 0, degrees(90)]);
		expect(await app.bar()).toEqual(['Length 2.26 km', 'Radius 1.44 km', 'Angle 90.0°', 'Direction 0.0° · 90.0°']);
		await app.press('Escape');
		await app.click([430, 270]); // inside
		expect(await app.selected()).toBe(0);
		await app.click([471, 229]);
		expect(await app.selected()).toBe(1);

		await app.drag([471, 371], [506, 406]); // the radius across, away from the center
		expect(await app.saved()).toEqual([{
			type: 'arc', radiusX: pixels(150), radiusY: pixels(100), rotation: degrees(45), start: 0, end: degrees(90)
		}]);
		await app.drag([506, 406], [473, 373]); // almost a circle again
		const shape = (await app.saved())[0];
		expect(shape.radiusX).toBe(shape.radiusY);
	});
});

for (const leaflet of ['1', '2'] as const) {
	test.describe(`Leaflet ${leaflet}`, () => {
		test.use({leaflet});

		test('the handles of a sector', async ({app}) => {
			await app.load(sector);
			await app.click([453, 247]);
			await app.drag([475, 300], [480, 390], [400, 400]); // its end, in the middle of the side
			expect(await app.saved()).toEqual([{...sector.shape, end: degrees(180)}]);
			await app.drag([450, 300], [440, 310], [430, 300]); // the inner radius, now in the middle of the arc
			expect(await app.saved()).toEqual([{...sector.shape, innerRadius: pixels(30), end: degrees(180)}]);
			await app.drag([500, 300], [480, 300]); // the outer one
			expect(await app.saved()).toEqual([{...sector.shape, innerRadius: pixels(30), outerRadius: pixels(80), end: degrees(180)}]);
			await app.drag([430, 300], [470, 300], [520, 300]); // past the outer one
			let now = {...sector.shape, innerRadius: pixels(80), outerRadius: pixels(120)};
			expect(await app.saved()).toEqual([{...now, end: degrees(180)}]);
			await app.drag([544, 300], [460, 380], [400, 400]); // turned a quarter
			expect(await app.saved()).toEqual([{...now, start: degrees(90), end: degrees(270)}]);
			await app.page.keyboard.down('Shift');
			await app.drag([500, 300], [500, 230]); // its start, in steps of 15 degrees
			await app.page.keyboard.up('Shift');
			const {start, end} = (await app.saved())[0];
			expect(end - start).toBeCloseTo(210, 6);
			expect(start).toBeCloseTo(60, 1);
			expect(await app.events()).toBe('select update update update update update update');
			for (let i = 0; i < 6; i++) { await app.press('Control+z'); }
			expect(await app.saved()).toEqual([sector.shape]);
		});

		test('undo takes back one step after the other', async ({app}) => {
			const says = (text: string) => expect(app.page.getByText(text)).toBeVisible();
			await app.button('Arc').click();
			await says('Place the center');
			await app.click([400, 300], [400, 200]);
			await app.press('Control+z');
			await says('Place the start of the arc');
			await app.press('Control+z');
			await says('Place the center');
			await app.press('Control+y', 'Control+y');
			await says('Place the end of the arc');
			await app.page.mouse.move(470, 230, {steps: 4});
			await app.click([500, 300]);
			expect(await app.saved()).toEqual([expect.objectContaining({type: 'arc', start: 0, end: degrees(90)})]);
		});

		test('sizes that an app gives are not asked for', async ({app}) => {
			await app.page.evaluate(() => { draw.start('sector', {innerRadius: 200, outerRadius: 1000, start: 10, end: 60}); });
			await expect(app.page.getByText('Place it on the map')).toBeVisible();
			await app.page.mouse.move(300, 300);
			expect(await app.page.evaluate(() => map.getPane('drawkit')!.querySelectorAll('path, canvas').length)).toBeGreaterThan(1);
			await app.click([300, 300]);
			await app.page.evaluate(() => { draw.start('sector', {innerRadius: 0, outerRadius: 1000}); });
			await app.click([500, 300], [500, 100]);
			await app.page.mouse.move(600, 200, {steps: 3});
			await app.click([700, 300]);
			expect(await app.saved()).toEqual([
				{type: 'sector', innerRadius: 200, outerRadius: 1000, start: 10, end: 60},
				{type: 'sector', innerRadius: 0, outerRadius: 1000, start: 0, end: degrees(90)}
			]);
		});

		test('the keyboard reaches every handle', async ({app}) => {
			for (const [shape, ...wanted] of [
				[ellipse, 'Center', 'Edge 1 of 4', 'Edge 2 of 4', 'Edge 3 of 4', 'Edge 4 of 4', 'Rotate'],
				[arc, 'Center', 'Start', 'End', 'Radius', 'Radius across', 'Rotate'],
				[sector, 'Center', 'Start', 'End', 'Outer radius', 'Inner radius', 'Rotate']
			] as const) {
				await app.load(shape);
				await app.click(shape === arc ? [471, 229] : shape === sector ? [440, 245] : [430, 275]);
				expect(await names(app)).toEqual(wanted);
			}

			await app.load(sector);
			await app.click([440, 245]);
			await app.press('Tab', 'Tab', 'ArrowRight', 'Tab', 'Shift+ArrowDown', 'Tab', 'Tab', 'Tab', 'ArrowLeft', 'ArrowLeft'); // degrees
			expect(await app.saved()).toEqual([{...sector.shape, start: 359, end: 98}]);
			await app.press('Shift+Tab', 'Shift+ArrowRight', 'ArrowRight'); // the inner radius goes by pixels
			expect((await app.saved())[0]).toEqual({...sector.shape, innerRadius: pixels(59), start: 359, end: 98});
		});

		test('they keep their size on the ground when they move towards a pole', async ({app}) => {
			await app.page.evaluate(() => { map.setView([20, 0], 3, {animate: false}); });
			const shape = {...ellipse, points: [350, 420], shape: {type: 'ellipse', radiusX: 9e5, radiusY: 6e5, rotation: 30}};
			await app.load(shape);
			await app.click([360, 430]);
			await app.drag([360, 430], [460, 130]);
			expect(await app.saved()).toEqual([shape.shape]);
			expect(await app.shapes()).toEqual([[[450, 120]]]);
		});

		test('they are the same after saving and loading, also with Leaflet\'s own method', async ({app}) => {
			await app.draw('Ellipse', [200, 200], [260, 230]);
			await app.drag([200, 146], [230, 150]);
			await app.draw('Sector', [500, 200], [530, 190], [530, 260]);
			await app.draw('Arc', [400, 420], [330, 400], [450, 370]);
			const result = await app.page.evaluate(() => {
				const before = draw.toGeoJSON(), leaflets = draw.shapes.toGeoJSON(7);
				return {before, leaflets, after: draw.load(JSON.parse(JSON.stringify(before))).toGeoJSON()};
			});
			expect(result.after).toEqual(result.before);
			expect(result.leaflets).toEqual(result.before);
			expect(result.before.features.map(({geometry, properties}) => [geometry.type, properties.shape.type]))
				.toEqual([['Point', 'ellipse'], ['Point', 'sector'], ['Point', 'arc']]);
		});

		test('for other programs, they can be saved the way they look', async ({app}) => {
			await app.load(ellipse, sector, arc, round('circle', {radius: 1440.6}));
			const outlines = await app.page.evaluate(() => draw.toGeoJSON({outline: true}).features.map(({geometry, properties}) => {
				const {type, coordinates} = geometry as any, line: number[][] = type === 'Polygon' ? coordinates[0] : coordinates;
				const places = line.map(([lng, lat]) => map.latLngToContainerPoint([lat, lng]));
				const xs = places.map(p => p.x), ys = places.map(p => p.y);
				const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map(Math.round);
				return [type, line.length, box, properties];
			}));
			const properties = (id: number) => ({name: `Shape ${id}`});
			expect(outlines).toEqual([
				['Polygon', 129, [300, 250, 500, 350], properties(1)],
				['Polygon', 67, [400, 200, 500, 300], properties(2)],
				['LineString', 33, [400, 200, 500, 300], properties(3)],
				['Polygon', 129, [300, 200, 500, 400], properties(4)]
			]);
		});

		test('an app can make them without drawing, and change their sizes', async ({app}) => {
			const seen = await app.page.evaluate(() => {
				const {L} = window as any, {Arc, Ellipse, Sector} = Drawkit, seen: unknown[] = [];
				draw.on('create', e => { seen.push([e.shape, e.feature.properties.shape]); });
				const sector = new Sector([41, 29], {outerRadius: 500, start: 20, end: 50, color: 'red'});
				draw.add(sector);
				draw.add(new Ellipse([41, 29], {radiusX: 300}));
				const arc = new Arc([41, 29]).addTo(map); // it doesn't need our toolbar
				sector.setForm({innerRadius: 600, outerRadius: 700, points: [[41.01, 29]]});
				const {innerRadius, outerRadius, points: [{lat}]} = sector.form, measured = draw.measure(sector);
				return {
					seen, radii: [innerRadius, outerRadius], lat, color: sector.options.color, isPolygon: sector instanceof L.Polygon,
					arc: [arc instanceof L.Polygon, arc.toGeoJSON().properties], measured: [measured.innerRadius, measured.outerRadius]
				};
			});
			expect(seen).toEqual({
				seen: [
					['sector', {type: 'sector', innerRadius: 0, outerRadius: 500, start: 20, end: 50}],
					['ellipse', {type: 'ellipse', radiusX: 300, radiusY: 500, rotation: 0}]
				],
				radii: [600, 700], lat: 41.01, color: 'red', isPolygon: true, measured: [600, 700],
				arc: [false, {shape: {type: 'arc', radiusX: 1000, radiusY: 1000, rotation: 0, start: 0, end: 90}}]
			});
		});

		test('on a flat map, north is up and sizes are in its own units', async ({app}) => {
			await app.flatten();
			await app.draw('Ellipse', [400, 300], [500, 250]);
			expect((await app.bar()).slice(0, 1)).toEqual(['Radius 100 · 50.0']);
			await app.button('Sector').click();
			await app.click([600, 300], [600, 250]);
			await app.page.mouse.move(670, 230, {steps: 3});
			await app.click([700, 300]);
			expect(await app.bar()).toEqual([
				'Radius 50.0 · 100', 'Angle 90.0°', 'Direction 0.0° · 90.0°', 'Perimeter 336', 'Area 5,888'
			]);
			expect((await app.saved())[1]).toEqual({type: 'sector', innerRadius: 50, outerRadius: 100, start: 0, end: degrees(90)});
		});

		test('every handle of every shape can be dragged, and that can be taken back', async ({app}) => {
			test.setTimeout(60_000);
			const line = {type: 'LineString', points: [[250, 260], [450, 300], [560, 420]]};
			const all = [
				ellipse, sector, arc, round('circle', {radius: 1440.6}), round('text', {text: 'Gate 5', rotation: 20}),
				{...line, shape: {type: 'corridor', width: 40 * PIXEL}}, {...line, shape: {type: 'arrow', width: 0}},
				{...line, shape: {type: 'arrow', width: 30 * PIXEL}}, {...line, shape: {type: 'orbit', width: 600}},
				{type: 'MultiPoint', points: line.points}
			];
			const data = () => app.page.evaluate(() => JSON.stringify(draw.toGeoJSON()));
			const counts: number[] = [];
			for (const shape of all) {
				await app.load(shape);
				await app.page.evaluate(() => {
					draw.select(draw.shapes.getLayers()[0]);
					map.getContainer().focus();
				});
				const before = await data();
				let count = 0;
				for (;; count++) {
					await app.press('Tab');
					const box = await app.page.evaluate(() => {
						const {x, y} = document.querySelector('.ldk-handle:focus')?.getBoundingClientRect() ?? {x: 0, y: 0};
						return [x + 11, y + 11];
					});
					if (box[0] === 11) { break; }
					const [x, y] = box, text = (await app.saved())[0]?.type === 'text';
					if (text && !count) { continue; } // the middle of a text has no handle for the mouse
					await app.page.mouse.move(x, y);
					await app.page.mouse.down();
					await app.page.mouse.move(x + 37, y + 23, {steps: 2});
					expect(await data()).not.toBe(before);
					await app.press('Escape');
					await app.page.mouse.up();
					expect(await data()).toBe(before);
					await app.drag([x, y], [x + 37, y + 23]);
					expect(await data()).not.toBe(before);
					await app.press('Control+z');
					expect(await data()).toBe(before);
				}
				counts.push(count);
			}
			expect(counts).toEqual([6, 6, 6, 5, 2, 4, 4, 4, 4, 3]);
		});
	});
}

test.describe('with a finger', () => {
	test.use({touch: true});

	test('a sector takes three taps', async ({app}) => {
		await app.button('Sector').tap();
		await app.tap([400, 300], [400, 250]);
		expect(await app.bar()).toEqual(['Radius 720 m', 'Direction 0.0°']);
		await app.tap([500, 300]);
		const radii = {innerRadius: pixels(50), outerRadius: pixels(100)};
		expect(await app.saved()).toEqual([{type: 'sector', ...radii, start: 0, end: degrees(90)}]);
		await app.swipe([400 + 136 * Math.SQRT1_2, 300 - 136 * Math.SQRT1_2], [500, 300]); // the handle for turning it
		expect(await app.saved()).toEqual([{type: 'sector', ...radii, start: degrees(45), end: degrees(135)}]);
	});
});
